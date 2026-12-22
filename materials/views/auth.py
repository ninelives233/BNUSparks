"""
BNU Sparks · 木铎星火 — 认证 API

register, resend-verification, verify-email, login, me, change-password,
forgot-password, reset-password
"""

import hashlib
import json
import logging
import secrets
import smtplib
import time

from django.views.decorators.csrf import csrf_exempt
from django.contrib.auth import authenticate
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.models import User
from django.contrib.auth.tokens import default_token_generator
from django.conf import settings
from django.core.cache import cache
from django.core import signing
from django.core.exceptions import ValidationError
from django.core.mail import EmailMultiAlternatives, send_mail
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.utils.html import escape

from .utils import (
    _err, _ok, _jwt_encode, _get_user, _get_or_create_profile,
    _default_view_for_profile, _identity_can_edit, _mobile_nav_for_profile,
    _normalize_identity,
    _request_client_ip,
    require_login, UserProfile,
    DAILY_DOWNLOAD_LIMIT,
)
from ..services.course_visibility import (
    _has_graduate_directory, browse_mode_for_profile, education_for_user,
)
from ..monitoring_events import record_login_outcome, record_monitoring_event, record_request_event
from ..models import MonitoringEvent, Notification


# ═══════════════════════════════════════════════════════════════
# 注册 & 登录
# ═══════════════════════════════════════════════════════════════

logger = logging.getLogger(__name__)

def _log_login_ip(request, username):
    """开学季临时统计：登录成功时追加 IP 留痕（JSONL），仅用于推断用户校区分布。

    记录仅含时间/用户名/客户端 IP，落盘在 data/logs/ 下不进库；统计结束后
    可直接删除文件停用。写入失败不影响登录流程。
    """
    try:
        from datetime import datetime, timezone as _tz
        from pathlib import Path as _Path
        log_dir = _Path(settings.MEDIA_ROOT).parent / "logs"
        log_dir.mkdir(parents=True, exist_ok=True)
        entry = {
            "t": datetime.now(_tz.utc).isoformat(timespec="seconds"),
            "username": username,
            "ip": _request_ip(request),
        }
        log_file = log_dir / "login_ips.jsonl"
        with open(log_file, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
    except Exception:
        logger.warning("login ip log failed", exc_info=True)


VERIFICATION_RESEND_COOLDOWN = 60
VERIFICATION_FAILURE_COOLDOWN = 15
VERIFICATION_TOKEN_SALT = "bnusparks.email-verification.v1"
VERIFICATION_CODE_MAX_ATTEMPTS = 5
AUTH_RATE_LIMITS = {
    "register_ip": (10, 3600),
    "register_account": (4, 3600),
    "resend_ip": (20, 3600),
    "resend_account": (8, 3600),
    "login_ip": (30, 300),
    "login_account": (10, 300),
    "forgot_ip": (8, 3600),
    "forgot_account": (3, 3600),
}


def _request_ip(request):
    """认证限流沿用共享的可信客户端 IP 解析。"""
    return _request_client_ip(request)


def _rate_limit_cache_key(request, scope, identifier=""):
    subject = _request_ip(request) if scope.endswith("_ip") else identifier.strip().lower()
    raw = f"{scope}:{subject}"
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return f"auth_rate:{digest}"


def _rate_limit_hit(request, scope, identifier=""):
    """跨进程缓存计数限流；缓存异常时 fail-open，避免认证服务整体不可用。"""
    limit, window = AUTH_RATE_LIMITS[scope]
    key = _rate_limit_cache_key(request, scope, identifier)
    try:
        if cache.add(key, 1, window):
            return False
        return cache.incr(key) > limit
    except Exception:
        return False


def _release_rate_limit(request, scope, identifier=""):
    """邮件基础设施失败时归还本次限流计数，短冷却仍负责防止紧密重试。"""
    key = _rate_limit_cache_key(request, scope, identifier)
    try:
        remaining = cache.decr(key)
        if remaining <= 0:
            cache.delete(key)
    except ValueError:
        pass
    except Exception:
        logger.warning("failed to release auth rate-limit scope=%s", scope, exc_info=True)


def _rate_limit_error(scope):
    _limit, window = AUTH_RATE_LIMITS[scope]
    response = _err("请求过于频繁，请稍后再试", 429)
    response["Retry-After"] = str(window)
    return response


def _make_verification_token(user):
    """生成与密码重置令牌隔离的邮箱验证签名。"""
    return signing.dumps(
        {"uid": user.pk, "email": user.email},
        salt=VERIFICATION_TOKEN_SALT,
        compress=True,
    )


def _check_verification_token(user, token):
    try:
        payload = signing.loads(
            token,
            salt=VERIFICATION_TOKEN_SALT,
            max_age=getattr(settings, "EMAIL_VERIFICATION_TIMEOUT", 1800),
        )
    except (signing.BadSignature, TypeError, ValueError):
        return False
    return payload == {"uid": user.pk, "email": user.email}


def _verification_code_cache_key(email):
    digest = hashlib.sha256(email.strip().lower().encode("utf-8")).hexdigest()
    return f"email_verify_code:{digest}"


def _verification_code_attempts_key(email):
    digest = hashlib.sha256(email.strip().lower().encode("utf-8")).hexdigest()
    return f"email_verify_code_attempts:{digest}"


def _send_verification_code_email(request, user):
    """为未激活用户发送 6 位邮箱验证码，并把哈希码写入缓存等待校验。

    码值以 Django 密码哈希落缓存（防缓存表泄露后离线爆破 6 位空间），
    尝试计数独立成键，验证侧用原子 incr 限 5 次错误。先写缓存再发信：
    发信失败时残留的码要么随未激活账号一起作废（注册路径会删号），
    要么被下次重发覆盖。
    """
    code = f"{secrets.randbelow(1000000):06d}"
    timeout = getattr(settings, "EMAIL_VERIFICATION_TIMEOUT", 1800)
    code_key = _verification_code_cache_key(user.email)
    attempts_key = _verification_code_attempts_key(user.email)
    # 覆盖旧码（以最新一封邮件为准）并重置尝试计数。
    cache.set(code_key, {"uid": user.pk, "code": make_password(code)}, timeout)
    cache.delete(attempts_key)

    display_name = escape(user.first_name or user.username)
    text_body = (
        f"你好 {user.first_name or user.username}，\n\n"
        f"感谢注册 BNU Sparks（木铎星火）课程资料共享平台！\n\n"
        f"你的邮箱验证码是：{code}（30 分钟内有效）。\n\n"
        f"请回到注册窗口输入该验证码完成验证。验证码等同于账号凭证，请勿泄露给任何人；"
        f"如果这不是你本人操作，请忽略此邮件。\n\n"
        f"BNU Sparks · 木铎星火\nhttps://bnusparks.cn"
    )
    html_body = f"""<!doctype html>
<html lang="zh-CN">
  <body style="margin:0;background:#f5f6f8;color:#1f2937;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif;line-height:1.7;">
    <div style="max-width:560px;margin:32px auto;padding:0 16px;">
      <div style="background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;padding:32px 28px;">
        <p style="margin:0 0 20px;color:#203a70;font-size:18px;font-weight:700;">BNU Sparks · 木铎星火</p>
        <p style="margin:0 0 12px;">你好，{display_name}：</p>
        <p style="margin:0 0 14px;">感谢注册课程资料共享平台。你的邮箱验证码为（30 分钟内有效）：</p>
        <p style="margin:0 0 22px;text-align:center;">
          <span style="display:inline-block;padding:12px 28px;background:#f0f4fb;border:1px solid #d7e0ef;border-radius:8px;color:#203a70;font-size:30px;font-weight:700;letter-spacing:12px;">{code}</span>
        </p>
        <p style="margin:0 0 20px;">请回到注册窗口输入该验证码完成验证。</p>
        <p style="margin:0;color:#9ca3af;font-size:12px;">验证码等同于账号凭证，请勿泄露给任何人；如果这不是你本人操作，请忽略此邮件。</p>
      </div>
    </div>
  </body>
</html>"""
    message = EmailMultiAlternatives(
        "BNU Sparks — 邮箱验证码",
        text_body,
        "bnusparks@163.com",
        [user.email],
    )
    message.attach_alternative(html_body, "text/html")
    sent = message.send(fail_silently=False)
    if sent != 1:
        raise RuntimeError(f"verification code email backend returned sent={sent}")


def _recipient_was_rejected(exc):
    """仅识别 SMTP 明确返回的永久收件人错误；异步退信需另行处理。"""
    if isinstance(exc, smtplib.SMTPRecipientsRefused):
        return any(
            int(code) in {550, 551, 553}
            for code, _message in exc.recipients.values()
        )
    if isinstance(exc, smtplib.SMTPResponseException):
        raw = exc.smtp_error
        message = raw.decode("utf-8", "ignore") if isinstance(raw, bytes) else str(raw)
        markers = ("user unknown", "no such user", "mailbox unavailable", "recipient address rejected", "不存在")
        return int(exc.smtp_code) in {550, 551, 553} and any(marker in message.lower() for marker in markers)
    return False


def _mail_failure_response(exc, retry_after=VERIFICATION_FAILURE_COOLDOWN):
    if _recipient_was_rejected(exc):
        return _err("目标校园邮箱不存在或拒绝收信，请检查学号和邮箱后缀后重新注册")
    response = _err("邮件服务暂时不可用，请稍后重新提交", 503)
    response["Retry-After"] = str(retry_after)
    return response


def _verification_resend_cache_key(email):
    digest = hashlib.sha256(email.encode("utf-8")).hexdigest()
    return f"verification_resend:{digest}"


def _verification_failure_cache_key(request, email):
    raw = f"{_request_ip(request)}:{email}"
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return f"verification_failure:{digest}"


def _verification_failure_limited(request, email):
    try:
        if cache.get(_verification_failure_cache_key(request, email)):
            response = _err(
                f"邮件发送刚刚失败，请稍候 {VERIFICATION_FAILURE_COOLDOWN} 秒后再试",
                429,
            )
            response["Retry-After"] = str(VERIFICATION_FAILURE_COOLDOWN)
            return response
    except Exception:
        logger.warning("verification failure cooldown cache unavailable", exc_info=True)
    return None


def _set_verification_failure_cooldown(request, email):
    try:
        cache.set(
            _verification_failure_cache_key(request, email),
            True,
            VERIFICATION_FAILURE_COOLDOWN,
        )
    except Exception:
        logger.warning("failed to set verification failure cooldown", exc_info=True)


@csrf_exempt
def api_register(request):
    """POST /api/auth/register — email + password + nickname，发送验证邮件"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    try:
        body = json.loads(request.body)
    except json.JSONDecodeError:
        return _err("请求格式错误")

    email = (body.get("email") or "").strip().lower()
    nickname = (body.get("nickname") or "").strip()
    password = (body.get("password") or "").strip()
    education = (body.get("education") or "").strip()
    college = (body.get("college") or "").strip()
    major = (body.get("major") or "").strip()

    if not email:
        return _err("邮箱不能为空")
    if not nickname:
        return _err("昵称不能为空")
    if not password:
        return _err("密码不能为空")
    if len(password) < 8:
        return _err("密码长度至少 8 位")
    if not education or not college or not major:
        return _err("培养层次、学院和专业均为必选项")
    if education not in UserProfile.EducationLevel.values:
        return _err("培养层次选项无效")
    try:
        validate_email(email)
    except ValidationError:
        return _err("邮箱格式无效")
    if not (email.endswith("@bnu.edu.cn") or email.endswith("@mail.bnu.edu.cn")):
        return _err("请使用北师大校内邮箱（@bnu.edu.cn / @mail.bnu.edu.cn）")

    existing = User.objects.filter(username=email).first()
    if existing:
        if existing.is_active:
            return _err("该邮箱已注册，请直接登录")
        else:
            return _err("该邮箱已注册但未验证，可重新获取验证码完成验证（可能需要检查垃圾邮件箱）")

    failure_response = _verification_failure_limited(request, email)
    if failure_response is not None:
        return failure_response

    if _rate_limit_hit(request, "register_ip"):
        return _rate_limit_error("register_ip")
    if _rate_limit_hit(request, "register_account", email):
        return _rate_limit_error("register_account")

    try:
        with transaction.atomic():
            user = User.objects.create_user(
                username=email, password=password, email=email,
                first_name=nickname, is_active=False,
            )
            profile = _get_or_create_profile(user)
            # 三项身份标签注册必填；初始设置不占用每日一次修改额度。
            profile.identity_education = education
            profile.identity_college = _normalize_identity(college)
            profile.identity_major = _normalize_identity(major)
            profile.save(update_fields=["identity_education", "identity_college", "identity_major"])
    except IntegrityError:
        _release_rate_limit(request, "register_ip")
        _release_rate_limit(request, "register_account", email)
        existing = User.objects.filter(username=email).first()
        if existing and existing.is_active:
            return _err("该邮箱已注册，请直接登录")
        if existing:
            return _err("该邮箱已注册但未验证，请重新获取验证码")
        logger.exception("registration database integrity failure email_domain=%s", email.partition("@")[2])
        return _err("注册信息保存失败，请稍后重试", 500)
    except Exception:
        _release_rate_limit(request, "register_ip")
        _release_rate_limit(request, "register_account", email)
        logger.exception("registration record creation failed email_domain=%s", email.partition("@")[2])
        return _err("注册信息保存失败，请稍后重试", 500)

    try:
        _send_verification_code_email(request, user)
    except Exception as exc:
        logger.exception(
            "verification code email send failed user_id=%s email_domain=%s",
            user.id,
            email.partition("@")[2],
        )
        try:
            User.objects.filter(pk=user.pk, is_active=False).delete()
        except Exception:
            logger.exception("failed to clean up unverified user_id=%s", user.id)
        _release_rate_limit(request, "register_ip")
        _release_rate_limit(request, "register_account", email)
        _set_verification_failure_cooldown(request, email)
        return _mail_failure_response(exc)

    return _ok({"message": "注册成功！验证码已发送至你的校园邮箱（30 分钟内有效），请在注册窗口输入验证码完成验证。"})


@csrf_exempt
def api_resend_verification(request):
    """POST /api/auth/resend-verification/ — 为未激活账号重发验证码"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    try:
        body = json.loads(request.body)
    except json.JSONDecodeError:
        return _err("请求格式错误")

    email = (body.get("email") or "").strip().lower()
    if not email:
        return _err("邮箱不能为空")
    try:
        validate_email(email)
    except ValidationError:
        return _err("邮箱格式无效")
    if not (email.endswith("@bnu.edu.cn") or email.endswith("@mail.bnu.edu.cn")):
        return _err("请使用北师大校内邮箱（@bnu.edu.cn / @mail.bnu.edu.cn）")

    user = User.objects.filter(username=email).first()
    if user is None:
        return _err("未找到待验证的注册记录，请重新注册")
    if user.is_active:
        return _err("该邮箱已验证，请直接登录")

    failure_response = _verification_failure_limited(request, email)
    if failure_response is not None:
        return failure_response

    cache_key = _verification_resend_cache_key(email)
    try:
        if not cache.add(cache_key, True, VERIFICATION_RESEND_COOLDOWN):
            response = _err(f"验证码刚刚发送过，请稍候 {VERIFICATION_RESEND_COOLDOWN} 秒后再试", 429)
            response["Retry-After"] = str(VERIFICATION_RESEND_COOLDOWN)
            return response
    except Exception:
        logger.warning("verification resend cooldown cache unavailable", exc_info=True)

    if _rate_limit_hit(request, "resend_ip"):
        cache.delete(cache_key)
        return _rate_limit_error("resend_ip")
    if _rate_limit_hit(request, "resend_account", email):
        cache.delete(cache_key)
        return _rate_limit_error("resend_account")

    try:
        _send_verification_code_email(request, user)
    except Exception as exc:
        logger.exception(
            "verification code resend failed user_id=%s email_domain=%s",
            user.id,
            email.partition("@")[2],
        )
        _release_rate_limit(request, "resend_ip")
        _release_rate_limit(request, "resend_account", email)
        _set_verification_failure_cooldown(request, email)
        try:
            if _recipient_was_rejected(exc):
                User.objects.filter(pk=user.pk, is_active=False).delete()
                cache.delete(cache_key)
            else:
                cache.set(cache_key, True, VERIFICATION_FAILURE_COOLDOWN)
        except Exception:
            logger.exception("failed to finalize verification resend failure user_id=%s", user.id)
        return _mail_failure_response(exc)

    return _ok({
        "message": "验证码已重新发送，请查收最新邮件（可能需要检查垃圾邮件箱）。",
        "cooldown_seconds": VERIFICATION_RESEND_COOLDOWN,
    })


def _send_registration_thanks_email(user):
    """注册完成（邮箱验证通过）后发送感谢邮件，失败不影响注册结果。"""
    try:
        send_mail(
            "BNU Sparks — 感谢您的注册",
            f"你好 {user.first_name or user.username}，\n\n"
            f"感谢您的注册！\n\n"
            f"建议添加微信 Rsun1949，以直接反馈任何遇到的问题。\n\n"
            f"这能够让我们以更快的速度和更高的质量来完善网站的功能。\n\n"
            f"BNU Sparks · 木铎星火\nhttps://bnusparks.cn",
            "bnusparks@163.com",
            [user.email],
            fail_silently=True,
        )
    except Exception:
        pass


def _auth_user_payload(user):
    """激活成功后签发 7 天 JWT 并返回与登录接口同构的完整用户信息。"""
    profile = _get_or_create_profile(user)
    jwt_token = _jwt_encode({
        "user_id": user.id,
        "exp": time.time() + 7 * 86400,
    })
    return {
        "token": jwt_token,
        "user": {
            "id": user.id,
            "username": user.username,
            "nickname": user.first_name or user.username,
            "email": user.email,
            "role": profile.role,
            "avatar_url": profile.avatar.url if profile.avatar else "",
            "identity_education": profile.identity_education or "",
            "course_navigation_education": education_for_user(user),
            "has_graduate_directory": _has_graduate_directory(profile),
            "identity_college": profile.identity_college or "",
            "identity_major": profile.identity_major or "",
            "identity_can_edit": _identity_can_edit(profile),
            "home_layout": profile.home_layout or UserProfile.HomeLayout.COMPACT,
            "color_theme": profile.color_theme or UserProfile.ColorTheme.WARM,
            "mobile_nav": _mobile_nav_for_profile(profile),
            "default_view": _default_view_for_profile(profile),
            "material_browse_mode": browse_mode_for_profile(profile),
            "timetable_text_align": profile.timetable_text_align or UserProfile.TimetableTextAlign.LEFT,
            "appearance_configured": bool(
                profile.home_layout or profile.color_theme or profile.mobile_nav or profile.default_view or
                profile.material_browse_mode or profile.timetable_text_align
            ),
        },
    }


@csrf_exempt
def api_verify_email(request):
    """POST /api/auth/verify-email/ — 旧邮件链接验证（兼容在途旧邮件）"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    try:
        body = json.loads(request.body)
    except json.JSONDecodeError:
        return _err("请求格式错误")

    uid = body.get("uid")
    token = body.get("vtoken", "")

    if not uid or not token:
        return _err("参数不完整")

    try:
        user = User.objects.get(id=uid)
    except User.DoesNotExist:
        return _err("无效的验证链接")

    if not _check_verification_token(user, token):
        return _err("验证链接已过期或无效，请重新发送验证邮件")

    if user.is_active:
        return _err("该邮箱已完成验证，请直接登录")

    # 条件更新保证同一个验证链接只能有一个并发请求成功激活并换取 JWT。
    activated = User.objects.filter(pk=user.pk, is_active=False).update(is_active=True)
    if not activated:
        return _err("该邮箱已完成验证，请直接登录")
    user.is_active = True

    _send_registration_thanks_email(user)
    return _ok({
        "message": "邮箱验证成功！",
        **_auth_user_payload(user),
    })


@csrf_exempt
def api_verify_email_code(request):
    """POST /api/auth/verify-email-code/ — 校验 6 位邮箱验证码并激活账号"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    try:
        body = json.loads(request.body)
    except json.JSONDecodeError:
        return _err("请求格式错误")

    email = (body.get("email") or "").strip().lower()
    code = (body.get("code") or "").replace(" ", "").strip()

    if not email or not code:
        return _err("参数不完整")

    code_key = _verification_code_cache_key(email)
    attempts_key = _verification_code_attempts_key(email)
    try:
        entry = cache.get(code_key)
    except Exception:
        logger.warning("verification code cache unavailable", exc_info=True)
        return _err("验证服务暂时不可用，请稍后重试", 503)
    if not entry or not isinstance(entry, dict):
        return _err("验证码已过期或未发送，请重新获取")

    stored_uid = entry.get("uid")
    stored_hash = entry.get("code") or ""
    if not (code.isdigit() and len(code) == 6) or not check_password(code, stored_hash):
        try:
            if cache.add(attempts_key, 1, getattr(settings, "EMAIL_VERIFICATION_TIMEOUT", 1800)):
                attempts = 1
            else:
                attempts = cache.incr(attempts_key)
        except ValueError:
            # add 与 incr 竞争间隙计数键被删（过期/重发）：按首次错误起算。
            attempts = 1
        except Exception:
            # 计数暂不可用时按单次错误处理；取码本身仍走缓存，不影响可用性。
            logger.warning("verification code attempt counter unavailable", exc_info=True)
            attempts = 0
        if attempts and attempts >= VERIFICATION_CODE_MAX_ATTEMPTS:
            cache.delete(code_key)
            cache.delete(attempts_key)
            return _err("错误次数过多，验证码已作废，请重新获取")
        return _err("验证码错误，请重试")

    # 条件更新保证同一个验证码只能有一个并发请求成功激活并换取 JWT。
    activated = User.objects.filter(
        pk=stored_uid, is_active=False, username__iexact=email,
    ).update(is_active=True)
    if not activated:
        existing = User.objects.filter(pk=stored_uid).first()
        if existing is not None and existing.is_active and existing.username.lower() == email:
            return _err("该邮箱已完成验证，请直接登录")
        return _err("验证码已过期或未发送，请重新获取")
    cache.delete(code_key)
    cache.delete(attempts_key)
    user = User.objects.get(pk=stored_uid)
    user.is_active = True

    _send_registration_thanks_email(user)
    return _ok({
        "message": "邮箱验证成功！",
        **_auth_user_payload(user),
    })


@csrf_exempt
@record_login_outcome
def api_login(request):
    """POST /api/auth/login — 支持邮箱或用户名登录"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    try:
        body = json.loads(request.body)
    except json.JSONDecodeError:
        return _err("请求格式错误")

    username = (body.get("username") or "").strip()
    password = (body.get("password") or "").strip()
    remember = body.get("remember", False)

    if not username or not password:
        return _err("邮箱和密码不能为空")

    if _rate_limit_hit(request, "login_ip"):
        return _rate_limit_error("login_ip")
    if _rate_limit_hit(request, "login_account", username):
        return _rate_limit_error("login_account")

    # 支持两种师大邮箱后缀：输入纯学号（如 2024xxxxxx）时依次尝试
    # @mail.bnu.edu.cn 与 @bnu.edu.cn，保证任一后缀注册的用户都能登录
    if "@" not in username:
        candidates = [username, f"{username}@mail.bnu.edu.cn", f"{username}@bnu.edu.cn"]
    else:
        candidates = [username]

    user = None
    for cand in candidates:
        user = authenticate(username=cand, password=password)
        if user is None:
            try:
                user_obj = User.objects.get(email__iexact=cand)
                user = authenticate(username=user_obj.username, password=password)
            except User.DoesNotExist:
                pass
        if user is not None:
            username = cand
            break

    def _unverified_response():
        # 未验证邮箱单独成事件，密码错误的 LOGIN_FAILURE 不再被混入；
        # 主体是匿名访客（未验证用户没有登录态），匿名标识从请求头提取。
        record_request_event(request, MonitoringEvent.EventName.LOGIN_UNVERIFIED)
        request._monitor_login_recorded = True
        return _err("请先验证邮箱后再登录；可在注册窗口重新获取验证码。")

    if user is None:
        for cand in candidates:
            try:
                inactive_user = User.objects.get(username=cand)
                if inactive_user.check_password(password) and not inactive_user.is_active:
                    return _unverified_response()
            except User.DoesNotExist:
                pass
            try:
                inactive_user = User.objects.get(email__iexact=cand)
                if inactive_user.check_password(password) and not inactive_user.is_active:
                    return _unverified_response()
            except User.DoesNotExist:
                pass
        return _err("邮箱或密码错误。新注册账号需先完成邮箱验证。")

    if not user.is_active:
        return _unverified_response()

    _log_login_ip(request, user.username)

    token_expiry = 30 * 86400 if remember else 7 * 86400
    token = _jwt_encode({
        "user_id": user.id,
        "exp": time.time() + token_expiry,
    })
    profile = _get_or_create_profile(user)
    # 登录事件只关联内部 user_id，不把用户名/邮箱/IP 带入行为账本。
    record_monitoring_event(MonitoringEvent.EventName.LOGIN_SUCCESS, user=user)
    request._monitor_login_recorded = True
    return _ok({
        "token": token,
        "user": {
            "id": user.id,
            "username": user.username,
            "nickname": user.first_name or user.username,
            "email": user.email,
            "role": profile.role,
            "avatar_url": profile.avatar.url if profile.avatar else "",
            "identity_education": profile.identity_education or "",
            "course_navigation_education": education_for_user(user),
            "has_graduate_directory": _has_graduate_directory(profile),
            "identity_college": profile.identity_college or "",
            "identity_major": profile.identity_major or "",
            "identity_can_edit": _identity_can_edit(profile),
            "home_layout": profile.home_layout or UserProfile.HomeLayout.COMPACT,
            "color_theme": profile.color_theme or UserProfile.ColorTheme.WARM,
            "mobile_nav": _mobile_nav_for_profile(profile),
            "default_view": _default_view_for_profile(profile),
            "material_browse_mode": browse_mode_for_profile(profile),
            "timetable_text_align": profile.timetable_text_align or UserProfile.TimetableTextAlign.LEFT,
            "appearance_configured": bool(
                profile.home_layout or profile.color_theme or profile.mobile_nav or profile.default_view or
                profile.material_browse_mode or profile.timetable_text_align
            ),
        },
    })


def api_me(request):
    """GET /api/auth/me"""
    user = _get_user(request)
    if user is None:
        return _err("请先登录", 401)
    profile = _get_or_create_profile(user)

    from datetime import date
    today = date.today()
    # 限额只对普通用户生效：其余角色限量为 -1（不限）
    if profile.role == UserProfile.Role.USER:
        if profile.last_download_date == today:
            remaining = max(0, DAILY_DOWNLOAD_LIMIT - profile.daily_download_count)
        else:
            remaining = DAILY_DOWNLOAD_LIMIT
        daily_download_limit = DAILY_DOWNLOAD_LIMIT
    else:
        remaining = -1
        daily_download_limit = -1

    return _ok({
        "id": user.id,
        "username": user.username,
        "nickname": user.first_name or user.username,
        "email": user.email,
        "role": profile.role,
        # F05：登录/刷新随 me 附带权威未读数，前端首拉徽章不再单独发请求
        "unread_count": Notification.objects.filter(
            recipient=user, is_read=False).count(),
        "moderated_sections": list(profile.moderated_sections.values_list("id", flat=True)),
        "managed_majors": list(profile.managed_majors.values_list("id", flat=True)),
        "can_moderate_general": profile.can_moderate_general if profile else False,
        "can_moderate_qa": profile.can_moderate_qa if profile else False,
        "daily_download_limit": daily_download_limit,
        "daily_download_remaining": remaining,
        "is_staff": user.is_staff,
        "avatar_url": profile.avatar.url if profile.avatar else "",
        "identity_education": profile.identity_education or "",
        "course_navigation_education": education_for_user(user),
        "has_graduate_directory": _has_graduate_directory(profile),
        "identity_college": profile.identity_college or "",
        "identity_major": profile.identity_major or "",
        "show_education_public": profile.show_education_public,
        "show_college_public": profile.show_college_public,
        "show_major_public": profile.show_major_public,
        "identity_can_edit": _identity_can_edit(profile),
        "home_layout": profile.home_layout or UserProfile.HomeLayout.COMPACT,
        "color_theme": profile.color_theme or UserProfile.ColorTheme.WARM,
        "mobile_nav": _mobile_nav_for_profile(profile),
        "default_view": _default_view_for_profile(profile),
        "material_browse_mode": browse_mode_for_profile(profile),
        "timetable_text_align": profile.timetable_text_align or UserProfile.TimetableTextAlign.LEFT,
        "appearance_configured": bool(
            profile.home_layout or profile.color_theme or profile.mobile_nav or profile.default_view or
            profile.material_browse_mode or profile.timetable_text_align
        ),
    })


# ═══════════════════════════════════════════════════════════════
# 密码管理
# ═══════════════════════════════════════════════════════════════

@csrf_exempt
@require_login
def api_change_password(request):
    """POST /api/auth/change-password/"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    try:
        body = json.loads(request.body)
    except json.JSONDecodeError:
        return _err("请求格式错误")

    old_password = body.get("old_password", "")
    new_password = body.get("new_password", "")

    if not old_password or not new_password:
        return _err("旧密码和新密码不能为空")
    if len(new_password) < 8:
        return _err("新密码长度至少 8 位")

    if not request.user.check_password(old_password):
        return _err("当前密码错误")

    request.user.set_password(new_password)
    request.user.save()
    # 改密后作废旧 JWT（P2.5）
    profile = _get_or_create_profile(request.user)
    profile.token_version = (profile.token_version or 0) + 1
    profile.save(update_fields=["token_version"])
    return _ok({"message": "密码已修改，请重新登录"})


@csrf_exempt
def api_forgot_password(request):
    """POST /api/auth/forgot-password/ 发送重置链接到邮箱"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    try:
        body = json.loads(request.body)
    except json.JSONDecodeError:
        return _err("请求格式错误")

    email = (body.get("email") or "").strip().lower()
    if not email:
        return _err("邮箱不能为空")

    if _rate_limit_hit(request, "forgot_ip"):
        return _rate_limit_error("forgot_ip")
    if _rate_limit_hit(request, "forgot_account", email):
        return _rate_limit_error("forgot_account")

    # 支持两种师大邮箱后缀：输入纯学号时依次尝试 @mail.bnu.edu.cn 与 @bnu.edu.cn
    if "@" not in email:
        candidates = [f"{email}@mail.bnu.edu.cn", f"{email}@bnu.edu.cn"]
    else:
        candidates = [email]

    user = None
    for cand in candidates:
        try:
            user = User.objects.get(email=cand)
            email = cand
            break
        except User.DoesNotExist:
            continue
    if user is None:
        return _ok({"message": "如果该邮箱已注册，重置链接已发送到你的邮箱"})

    token = default_token_generator.make_token(user)
    link = request.build_absolute_uri(f'/reset-password/?uid={user.id}&token={token}')

    try:
        send_mail(
            "BNU Sparks — 密码重置",
            f"你好 {user.first_name or user.username}，\n\n"
            f"请点击以下链接重置你的密码（30 分钟内有效）：\n{link}\n\n"
            f"如果这不是你本人操作，请忽略此邮件。\n\nBNU Sparks · 木铎星火",
            "bnusparks@163.com",
            [email],
            fail_silently=False,
        )
    except Exception:
        return _err("邮件发送失败，请稍后重试", 500)

    return _ok({"message": "重置链接已发送到你的邮箱"})


@csrf_exempt
def api_reset_password(request):
    """POST /api/auth/reset-password/ 通过 token 重置密码"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    try:
        body = json.loads(request.body)
    except json.JSONDecodeError:
        return _err("请求格式错误")

    uid = body.get("uid")
    token = body.get("token", "")
    new_password = body.get("new_password", "")

    if not uid or not token or not new_password:
        return _err("参数不完整")
    if len(new_password) < 8:
        return _err("密码长度至少 8 位")

    try:
        user = User.objects.get(id=uid)
    except User.DoesNotExist:
        return _err("无效的请求")

    if not default_token_generator.check_token(user, token):
        return _err("链接已过期或无效")

    user.set_password(new_password)
    user.save()
    # 重置后作废旧 JWT（P2.5）
    profile = _get_or_create_profile(user)
    profile.token_version = (profile.token_version or 0) + 1
    profile.save(update_fields=["token_version"])
    return _ok({"message": "密码已重置，请使用新密码登录"})
