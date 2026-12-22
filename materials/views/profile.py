"""
BNU Sparks · 木铎星火 — 个人资料 API

profile, avatar, my-uploads, my-downloads, user-rankings, user-public
"""

import json
import os
from uuid import uuid4
from pathlib import Path
from datetime import date, timedelta

from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import csrf_exempt
from django.contrib.auth.models import User
from django.conf import settings
from django.core.cache import cache
from django.db.models import Count, Q, Sum
from django.utils import timezone
from ..services.course_visibility import (
    _has_graduate_directory, browse_mode_for_profile, education_for_user,
)

from .utils import (
    _err, _ok, _get_user, _get_or_create_profile, _identity_can_edit,
    _default_view_for_profile, _mobile_nav_for_profile, _normalize_identity,
    _strip_exif, _safe_int,
    require_login, Notification,
    UserProfile, Material, DownloadRecord, DeletionRecord, ReviewComment,
    Course, CourseCategory, F, Favorite, _bump_user_public_gen,
    DAILY_DOWNLOAD_LIMIT, course_display_names, TRASH_RETENTION, _purge_expired_trash,
)


def _appearance_payload(profile):
    """序列化外观偏好；空值回退默认，同时保留是否主动设置的事实。"""
    return {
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
    }


# ═══════════════════════════════════════════════════════════════
# 个人资料
# ═══════════════════════════════════════════════════════════════

def _approved_materials_for_user(user):
    """返回用户已通过审核且排除幽灵 DeletionRecord 的资料查询集。"""
    ghost_ids = DeletionRecord.objects.values_list("material_id", flat=True)
    return Material.objects.filter(
        uploader=user,
        review_status="approved",
    ).exclude(id__in=ghost_ids), ghost_ids


def _user_approved_material_stats(user):
    """统计用户已通过审核、非幽灵资料的上传数 / 被下载次数 / 被收藏次数。"""
    approved_qs, ghost_ids = _approved_materials_for_user(user)
    upload_count = approved_qs.count()
    download_count = approved_qs.aggregate(total=Sum("download_count"))["total"] or 0
    collection_count = Favorite.objects.filter(
        material__uploader=user,
        material__review_status="approved",
    ).exclude(material_id__in=ghost_ids).count()
    return upload_count, download_count, collection_count, approved_qs


def _profile_payload(request, profile):
    """序列化当前用户完整资料（GET/PATCH 共用，保证字段一致）"""
    today = date.today()
    upload_count, received_download_count, collection_count, _ = _user_approved_material_stats(request.user)
    # 限额只对普通用户生效：其余角色限量为 -1（前端显示「不限」）
    if profile.role == UserProfile.Role.USER:
        if profile.last_download_date == today:
            remaining = max(0, DAILY_DOWNLOAD_LIMIT - profile.daily_download_count)
        else:
            remaining = DAILY_DOWNLOAD_LIMIT
        daily_download_used = profile.daily_download_count if profile.last_download_date == today else 0
        daily_download_limit = DAILY_DOWNLOAD_LIMIT
    else:
        remaining = -1
        daily_download_used = 0
        daily_download_limit = -1
    sections_display = []
    if profile.role in (UserProfile.Role.MODERATOR, UserProfile.Role.SUB_MODERATOR):
        from .utils import _get_managed_sections_display
        sections_display = _get_managed_sections_display(profile)
    role_labels = {
        UserProfile.Role.SUPER_ADMIN: "总管理员",
        UserProfile.Role.MODERATOR: "版主",
        UserProfile.Role.SUB_MODERATOR: "小版主",
        UserProfile.Role.USER: "用户",
    }
    return {
        "id": request.user.id,
        "username": request.user.username,
        "nickname": request.user.first_name or request.user.username,
        "email": request.user.email,
        "role": profile.role,
        "role_label": role_labels.get(profile.role, "用户"),
        "date_joined": request.user.date_joined.strftime("%Y-%m-%d") if request.user.date_joined else "",
        "daily_download_limit": daily_download_limit,
        "daily_download_remaining": remaining,
        "daily_download_used": daily_download_used,
        "moderated_sections": list(profile.moderated_sections.values_list("id", flat=True)),
        "managed_majors": list(profile.managed_majors.values_list("id", flat=True)),
        "avatar_url": profile.avatar.url if profile.avatar else "",
        "daily_download_count": profile.daily_download_count,
        "last_download_date": str(profile.last_download_date) if profile.last_download_date else "",
        "auto_approve": profile.auto_approve,
        "can_auto_approve": profile.can_auto_approve,
        "can_moderate_general": profile.can_moderate_general,
        "can_moderate_qa": profile.can_moderate_qa,
        "contact_email": profile.contact_email or "",
        "contact_way": profile.contact_way or "",
        "bio": profile.bio or "",
        "identity_education": profile.identity_education or "",
        "course_navigation_education": education_for_user(request.user),
        "has_graduate_directory": _has_graduate_directory(profile),
        "identity_college": profile.identity_college or "",
        "identity_major": profile.identity_major or "",
        "show_education_public": profile.show_education_public,
        "show_college_public": profile.show_college_public,
        "show_major_public": profile.show_major_public,
        "identity_can_edit": _identity_can_edit(profile),
        **_appearance_payload(profile),
        "sections_display": sections_display,
        "upload_count": upload_count,
        # 个人中心展示的是「被下载次数」，不是该用户主动下载资料的次数。
        "download_count": received_download_count,
        "collection_count": collection_count,
    }


@csrf_exempt
@require_login
def api_profile(request):
    """GET/PATCH /api/auth/profile/"""
    if request.method == "GET":
        profile = _get_or_create_profile(request.user)
        return _ok(_profile_payload(request, profile))

    elif request.method == "PATCH":
        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return _err("请求格式错误")

        profile = _get_or_create_profile(request.user)
        changed = []
        allowed_fields = {"contact_email", "contact_way", "bio"}

        # 外观偏好与个人资料同属当前用户资源；严格白名单、校验枚举，
        # 不接受任意 profile 字段写入。
        appearance_values = {
            "home_layout": set(UserProfile.HomeLayout.values),
            "color_theme": set(UserProfile.ColorTheme.values),
            "mobile_nav": set(UserProfile.MobileNav.values),
            "default_view": set(UserProfile.DefaultView.values),
            "material_browse_mode": set(UserProfile.MaterialBrowseMode.values),
            "timetable_text_align": set(UserProfile.TimetableTextAlign.values),
        }
        for field, valid_values in appearance_values.items():
            if field in body:
                value = body.get(field)
                if value not in valid_values:
                    return _err("外观设置无效", 400)
                if value != getattr(profile, field):
                    setattr(profile, field, value)
                    changed.append(field)

        if "nickname" in body and isinstance(body["nickname"], str):
            val = body["nickname"].strip()
            if val and val != request.user.first_name:
                request.user.first_name = val
                request.user.save(update_fields=["first_name"])
                # 同步冗余的上传者昵称，保证文件列表/详情页/审核记录显示新昵称
                Material.objects.filter(uploader=request.user).update(uploader_name=val)
                # 递增公开页代际计数，让公开页缓存的旧昵称即时失效
                _bump_user_public_gen(request.user.id)
                changed.append("nickname")

        # 身份标签必须成组完整提交；老用户可保持空，但主动编辑时需补齐三项。
        identity_fields = ("identity_education", "identity_college", "identity_major")
        identity_dirty = False
        if any(field in body for field in identity_fields):
            proposed = {field: getattr(profile, field, "") for field in identity_fields}
            for field in identity_fields:
                if field in body and isinstance(body[field], str):
                    proposed[field] = _normalize_identity(body[field], 10 if field == "identity_education" else 100)
            if not all(proposed.values()):
                return _err("培养层次、学院和专业均为必选项", 400)
            if proposed["identity_education"] not in UserProfile.EducationLevel.values:
                return _err("培养层次选项无效", 400)
            dirty_fields = [field for field in identity_fields if proposed[field] != getattr(profile, field, "")]
            if dirty_fields and not _identity_can_edit(profile):
                return _err("身份标签一天仅可更改一次，请明天再试", 400)
            for field in dirty_fields:
                setattr(profile, field, proposed[field])
                identity_dirty = True
                changed.append(field)
        if identity_dirty:
            profile.identity_updated_at = timezone.now()
            changed.append("identity_updated_at")

        # 公开资料开关（布尔，不限次；兼容 JSON 布尔与字符串态）
        for field in ("show_education_public", "show_college_public", "show_major_public"):
            if field in body:
                raw = body.get(field)
                val = raw.strip().lower() in ("true", "1", "yes", "on") if isinstance(raw, str) else bool(raw)
                if val != getattr(profile, field):
                    setattr(profile, field, val)
                    changed.append(field)

        for field in allowed_fields:
            if field in body and isinstance(body[field], str):
                val = body[field].strip()
                if val != getattr(profile, field, ""):
                    setattr(profile, field, val)
                    changed.append(field)

        if changed:
            # nickname 落在 request.user.first_name 上，Profile.save 需过滤掉
            profile_fields = [f for f in changed if f != "nickname"]
            if profile_fields:
                profile.save(update_fields=profile_fields)
            # v184：身份/公开开关变化 → 公开页缓存代际 +1，即时生效（否则 60s 内返回旧资料）
            if any(f in changed for f in (
                "identity_education", "identity_college", "identity_major",
                "show_education_public", "show_college_public", "show_major_public",
            )):
                _bump_user_public_gen(request.user.id)
        # 返回完整资料，前端可直接用 data.nickname 等字段即时刷新，无需 reload
        payload = _profile_payload(request, profile)
        payload["message"] = "已更新" if changed else "无变化"
        payload["changed"] = changed
        return _ok(payload)

    return _err("仅支持 GET/PATCH", 405)


# ═══════════════════════════════════════════════════════════════
# 头像上传
# ═══════════════════════════════════════════════════════════════

from PIL import Image as PILImage


@csrf_exempt
@require_login
def api_avatar_upload(request):
    """POST /api/auth/avatar/ — 上传头像"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)

    if "avatar" not in request.FILES:
        return _err("未选择头像文件")

    avatar_file = request.FILES["avatar"]
    ext = Path(avatar_file.name).suffix.lower()
    if ext not in ('.jpg', '.jpeg', '.png', '.webp'):
        return _err("仅支持 JPG/PNG/WebP 格式")

    # 缩放至 200×200
    try:
        img = PILImage.open(avatar_file)
        img.thumbnail((200, 200), PILImage.LANCZOS)
        fmt = {'jpg': 'JPEG', 'jpeg': 'JPEG', 'png': 'PNG', 'webp': 'WEBP'}.get(ext.lstrip('.'), 'JPEG')
        filename = f"avatar_{request.user.id}_{uuid4().hex[:8]}{ext}"
        save_path = Path(settings.MEDIA_ROOT) / "avatars" / filename
        save_path.parent.mkdir(parents=True, exist_ok=True)
        save_kwargs = {"format": fmt}
        if fmt == "JPEG":
            save_kwargs["quality"] = 85
        img.save(save_path, **save_kwargs)
    except Exception:
        return _err("头像处理失败", 500)

    profile = _get_or_create_profile(request.user)
    if profile.avatar:
        try:
            old_path = Path(profile.avatar.path)
            if old_path.exists():
                old_path.unlink()
        except Exception:
            pass
    profile.avatar.name = f"avatars/{filename}"
    profile.save(update_fields=["avatar"])
    _bump_user_public_gen(request.user.id)
    return _ok({
        "avatar_url": profile.avatar.url,
        "message": "头像已更新",
    })


# ═══════════════════════════════════════════════════════════════
# 我的上传
# ═══════════════════════════════════════════════════════════════

@require_login
def api_my_uploads(request):
    """GET /api/user/uploads/ — 我的上传（全部记录，前端按 tab 过滤）"""
    user = request.user
    qs = Material.objects.filter(uploader=user).select_related(
        "course", "material_type", "creation_request",
    ).order_by("-created_at")
    uploads = list(qs)
    # 课程名与导航树一致（重命名目录只改 CourseCategory.name，不同步 Course.name）
    tree_names = course_display_names(
        {m.course_id for m in uploads if m.course_id},
        education=education_for_user(request.user, request),
    )

    return _ok([{
        "id": m.id,
        "title": m.title,
        "course_id": m.course_id,
        "creation_request_id": m.creation_request_id,
        "creation_request_status": m.creation_request.status if m.creation_request_id else "",
        "course_code": m.course.code if m.course_id else (
            m.creation_request.course_code if m.creation_request_id else ""
        ),
        "course_name": (
            tree_names.get(m.course_id) or m.course.name
        ) if m.course_id else (
            m.creation_request.course_name if m.creation_request_id else ""
        ),
        "course_type": m.course.course_type if m.course_id else (
            m.creation_request.course_type if m.creation_request_id else ""
        ),
        "file_type": m.file_type,
        "file_name": m.file_name,
        "file_size": m.file_size,
        "teacher": m.teacher or "",
        "review_status": m.review_status,
        "review_notes": (m.review_notes or "") if m.review_status == "rejected" else "",
        "download_count": m.download_count,
        "created_at": m.created_at.strftime("%Y-%m-%d %H:%M") if m.created_at else "",
    } for m in uploads])


# ═══════════════════════════════════════════════════════════════
# 我的下载
# ═══════════════════════════════════════════════════════════════

@require_login
def api_my_deletions(request):
    if request.method != "GET":
        return _err("仅支持 GET", 405)
    _purge_expired_trash()
    user = request.user
    profile = _get_or_create_profile(user)
    q = Q(uploader=user)
    names = {n for n in (user.username, user.first_name) if n}
    if profile.role == UserProfile.Role.USER:
        q |= Q(uploader__isnull=True, deleted_by=user)
    elif names:
        q |= Q(uploader__isnull=True, deleted_by=user, uploader_name__in=names)
    qs = DeletionRecord.objects.filter(q).select_related("deleted_by").order_by("-deleted_at")
    page = _safe_int(request.GET.get("page"), 1, lo=1)
    per_page = min(_safe_int(request.GET.get("per_page"), 50, lo=1), 100)
    total = qs.count()
    now = timezone.now()
    items = []
    for r in qs[(page - 1) * per_page:page * per_page]:
        root = Path(settings.MEDIA_ROOT).resolve()
        path = (root / r.trash_path).resolve() if r.trash_path else root
        available = path != root and path.is_relative_to(root) and path.is_file()
        items.append({
            "id": r.id, "material_id": r.material_id, "title": r.title,
            "file_name": r.file_name, "file_size": r.file_size,
            "course_code": r.course_code, "course_name": r.course_name,
            "delete_reason": r.delete_reason,
            "deleted_by_name": (r.deleted_by.first_name or r.deleted_by.username) if r.deleted_by else "未知",
            "deleted_by_admin": r.deleted_by_id != user.id,
            "deleted_at": r.deleted_at.strftime("%Y-%m-%d %H:%M"),
            "expires_at": (r.deleted_at + TRASH_RETENTION).strftime("%Y-%m-%d %H:%M"),
            "is_restored": r.is_restored,
            "can_restore": not r.is_restored and r.deleted_by_id == user.id and r.original_review_status == "approved" and now - r.deleted_at <= TRASH_RETENTION and available,
        })
    return _ok({"items": items, "total": total, "page": page, "per_page": per_page,
                "total_pages": max(1, (total + per_page - 1) // per_page)})


@require_login
def api_my_downloads(request):
    """GET /api/user/downloads/ — 我的下载记录"""
    qs = DownloadRecord.objects.filter(
        user=request.user,
        activity_type__in=(DownloadRecord.ActivityType.LEGACY, DownloadRecord.ActivityType.DOWNLOAD),
    ).order_by("-created_at")
    records = list(qs.select_related("material", "material__course"))

    # course_name 是写入时的 Course.name 快照；管理员重命名目录只改树节点名。
    # 课程代码与快照一致时以树节点名展示，否则保留原快照以免混淆历史归属。
    tree_names = course_display_names({
        record.material.course_id
        for record in records
        if record.material_id
        and record.material.course_id
        and record.material.course.code == record.course_code
    }, education=education_for_user(request.user, request))

    def _display_name(record):
        if (record.material_id and record.material.course_id
                and record.material.course.code == record.course_code):
            return tree_names.get(record.material.course_id) or record.course_name
        return record.course_name

    return _ok([{
        "id": r.id,
        "material_id": r.material_id,
        "can_open": r.material_id is not None,
        "material_title": r.material_title,
        "file_name": r.file_name,
        "course_code": r.course_code,
        "course_name": _display_name(r),
        "created_at": r.created_at.strftime("%Y-%m-%d %H:%M") if r.created_at else "",
    } for r in records])


# ═══════════════════════════════════════════════════════════════
# 用户排行榜
# ═══════════════════════════════════════════════════════════════

def api_user_rankings(request):
    """GET /api/user/rankings/?type=upload|download|collection（缓存60s）"""
    rank_type = request.GET.get("type", "upload")
    CACHE_KEY = f"user_rankings_{rank_type}"
    cached = cache.get(CACHE_KEY)
    if cached is not None:
        return _ok(cached)

    # v=182：三个榜单统一只算「已通过审核」且非幽灵（有 DeletionRecord 但行残留）的资料，
    # 与公开主页口径统一。
    ghost_ids = DeletionRecord.objects.values_list("material_id", flat=True)
    approved_non_ghost = Q(uploads__review_status="approved") & ~Q(uploads__id__in=ghost_ids)
    if rank_type == "upload":
        qs = User.objects.filter(is_active=True, uploads__isnull=False) \
            .select_related('profile') \
            .annotate(count=Count("uploads", filter=approved_non_ghost)) \
            .filter(count__gt=0) \
            .order_by("-count")[:50]
    elif rank_type == "collection":
        qs = User.objects.filter(is_active=True, uploads__favorited_by__isnull=False) \
            .select_related('profile') \
            .annotate(count=Count(
                "uploads__favorited_by",
                filter=approved_non_ghost,
                distinct=True,
            )) \
            .filter(count__gt=0) \
            .order_by("-count")[:50]
    else:
        # download: 按用户上传资料的总下载次数降序
        qs = User.objects.filter(is_active=True, uploads__download_count__gt=0) \
            .select_related('profile') \
            .annotate(count=Sum("uploads__download_count", filter=approved_non_ghost)) \
            .filter(count__gt=0) \
            .order_by("-count")[:50]

    top = []
    rank = 0
    pos = 0
    prev = None
    for u in qs:
        profile = _get_or_create_profile(u)
        nickname = u.first_name or u.username
        pos += 1
        if u.count != prev:
            rank = pos
        prev = u.count
        top.append({
            "rank": rank,
            "user_id": u.id,
            "nickname": nickname,
            "count": u.count,
            "avatar_url": profile.avatar.url if profile.avatar else "",
        })

    result = {
        "items": top,
        "total_pages": 1,
        "page": 1,
        "total": len(top),
    }
    cache.set(CACHE_KEY, result, 60)
    return _ok(result)


# ═══════════════════════════════════════════════════════════════
# 用户公开页
# ═══════════════════════════════════════════════════════════════

def api_user_public(request, uid):
    """GET /api/user/public/{uid}/ — 用户公开页（含上传的文件列表，缓存60s）"""
    page = _safe_int(request.GET.get("page"), 1, lo=1)
    # 缓存键含上传者公开页「代际」：资料增删/审核状态/昵称变化时递增，
    # 旧键 60s TTL 自然过期，保证公开页删除自传后不再残留显示
    gen = cache.get(f"user_public_gen_{uid}") or 0
    CACHE_KEY = f"user_public_{uid}_{gen}_{page}"
    cached = cache.get(CACHE_KEY)
    if cached is not None:
        return _ok(cached)

    user = get_object_or_404(User, id=uid, is_active=True)
    profile = _get_or_create_profile(user)
    # v=182：幽灵排除——存在 DeletionRecord 但 Material 行残留，与个人中心共享同一统计口径。
    upload_count, download_count, collection_count, approved_qs = _user_approved_material_stats(user)
    contact_email = profile.contact_email if profile.contact_email and profile.role != UserProfile.Role.USER else ""

    # 分页查询该用户上传的文件
    per_page = 20
    materials_qs = approved_qs.select_related("course").order_by("-created_at")
    total = materials_qs.count()
    total_pages = max(1, (total + per_page - 1) // per_page)
    page = max(1, min(page, total_pages))
    offset = (page - 1) * per_page

    materials_list = []
    page_items = list(materials_qs[offset:offset + per_page])
    # 课程名与导航树一致（重命名目录只改 CourseCategory.name，不同步 Course.name）
    viewer = _get_user(request)
    tree_names = course_display_names(
        {m.course_id for m in page_items if m.course_id},
        education=education_for_user(viewer, request),
    )
    for m in page_items:
        materials_list.append({
            "id": m.id,
            "title": m.title,
            "course_code": m.course.code if m.course_id else "",
            "course_name": (
                tree_names.get(m.course_id) or m.course.name
            ) if m.course_id else "",
            "course_type": m.course.course_type if m.course_id else "",
            "file_type": m.file_type,
            # v=164.1：补 file_name——file_type 是脏值（中文类别名/大写/空），
            # 前端文件图标需从真实文件名推导扩展名
            "file_name": m.file_name,
            "download_count": m.download_count,
            "created_at": m.created_at.strftime("%Y-%m-%d") if m.created_at else "",
        })

    # 身份标签：跟随用户各自的公开开关，未开启或未填写则为空。
    identity_education = profile.identity_education if (
        profile.identity_education and profile.show_education_public
    ) else ""
    identity_college = profile.identity_college if (
        profile.identity_college and profile.show_college_public
    ) else ""
    identity_major = profile.identity_major if (
        profile.identity_major and profile.show_major_public
    ) else ""

    result = {
        "user": {
            "nickname": user.first_name or user.username,
            "avatar_url": profile.avatar.url if profile.avatar else "",
            "bio": profile.bio or "",
            "contact_email": contact_email,
            "contact_way": profile.contact_way or "",
            "education": identity_education,
            "college": identity_college,
            "major": identity_major,
            "upload_count": upload_count,
            "download_count": download_count,
            "collection_count": collection_count,
            "member_since": user.date_joined.strftime("%Y-%m"),
        },
        "materials": materials_list,
        "total_pages": total_pages,
        "page": page,
        "total": total,
    }
    cache.set(CACHE_KEY, result, 60)
    return _ok(result)
