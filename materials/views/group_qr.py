"""BNU Sparks — 用户交流群二维码。

真码含真人头像且每周过期，不进仓库也不进静态目录：
总管理员在「管理后台 → 概览」上传新码、调整有效期或撤下二维码，
以版本化 PNG 文件 + 原子替换的 ``meta.json`` 存入 ``settings.GROUP_QR_DIR``
（默认 ``data/group-qr/``），换码无需改代码、登录服务器或发布。
"""

import fcntl
import hashlib
import json
import os
import tempfile
from contextlib import contextmanager
from datetime import datetime
from io import BytesIO
from pathlib import Path

from django.conf import settings
from django.http import FileResponse, Http404, HttpResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET

from ..models import UserProfile
from .utils_auth import _err, _ok, require_role


META_NAME = "meta.json"
LOCK_NAME = ".lock"
_EXPIRES_FORMATS = ("%Y-%m-%d %H:%M", "%Y-%m-%d")
MAX_IMAGE_BYTES = 2 * 1024 * 1024
MIN_IMAGE_DIMENSION = 16
_ACCEPTED_FORMATS = {"PNG", "JPEG", "WEBP"}


def _qr_dir():
    return Path(settings.GROUP_QR_DIR)


@contextmanager
def _qr_lock(folder):
    """串行化多 worker 对二维码目录的写/删操作，避免并发交错覆盖。"""
    folder.mkdir(parents=True, exist_ok=True)
    lock_path = folder / LOCK_NAME
    with open(lock_path, "a+", encoding="utf-8") as fh:
        fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)


def parse_expires(text):
    """解析有效期字符串：
    - ``YYYY-MM-DD`` 表示当天 0 点起失效（与微信「X 月 X 日前有效」一致）
    - ``YYYY-MM-DD HH:MM`` 表示精确失效时刻
    无法解析时返回 None。
    """
    value = (text or "").strip()
    if not value:
        return None
    for fmt in _EXPIRES_FORMATS:
        try:
            return datetime.strptime(value, fmt)
        except ValueError:
            continue
    return None


def _format_expires(expires_at):
    fmt = "%Y-%m-%d %H:%M" if (expires_at.hour or expires_at.minute) else "%Y-%m-%d"
    return expires_at.strftime(fmt)


def _expires_label(expires_at):
    label = f"{expires_at.month} 月 {expires_at.day} 日"
    if expires_at.hour or expires_at.minute:
        label += f" {expires_at:%H:%M}"
    return label


def _atomic_write_bytes(folder, name, data):
    """先写同目录临时文件再 os.replace，保证读者只看到完整文件。"""
    fd, tmp = tempfile.mkstemp(dir=folder, prefix=f".{name}.", suffix=".part")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.chmod(tmp, 0o644)
        os.replace(tmp, folder / name)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def _read_meta(folder):
    meta_path = folder / META_NAME
    try:
        raw = meta_path.read_text(encoding="utf-8")
        data = json.loads(raw)
    except (OSError, json.JSONDecodeError, TypeError):
        return None
    if not isinstance(data, dict):
        return None
    filename = data.get("filename")
    if not isinstance(filename, str) or not filename or Path(filename).name != filename:
        return None
    if not filename.endswith(".png"):
        return None
    image_path = folder / filename
    if not image_path.is_file():
        return None
    expires_at = parse_expires(data.get("expires"))
    if expires_at is None:
        return None
    version = str(data.get("version") or "").strip()
    if not version:
        return None
    return {
        "filename": filename,
        "path": image_path,
        "version": version,
        "expires": _format_expires(expires_at),
        "expires_at": expires_at,
        "expires_label": _expires_label(expires_at),
        "updated_at": str(data.get("updated_at") or ""),
        "updated_by": str(data.get("updated_by") or ""),
    }


def read_group_qr_state(now=None):
    """读取当前二维码完整状态（empty / expired / active）。"""
    folder = _qr_dir()
    meta = _read_meta(folder)
    if meta is None:
        return {
            "status": "empty",
            "available": False,
            "path": None,
            "version": "",
            "expires": "",
            "expires_label": "",
            "updated_at": "",
            "updated_by": "",
        }
    current_now = now or datetime.now()
    status = "expired" if current_now >= meta["expires_at"] else "active"
    return {
        "status": status,
        "available": status == "active",
        "path": meta["path"],
        "version": meta["version"],
        "expires": meta["expires"],
        "expires_label": meta["expires_label"],
        "updated_at": meta["updated_at"],
        "updated_by": meta["updated_by"],
    }


def current_group_qr(now=None):
    """返回当前可展示的二维码信息；不可展示时返回 None。"""
    state = read_group_qr_state(now=now)
    return state if state["available"] else None


def _public_payload(state):
    if not state or not state.get("available"):
        return {"available": False}
    return {
        "available": True,
        "image_url": f"/api/group-qr/image/?v={state['version']}",
        "expires_label": state["expires_label"],
    }


def _admin_payload(state):
    return {
        "status": state["status"],
        "available": state["available"],
        "image_url": f"/api/group-qr/image/?v={state['version']}" if state["available"] else None,
        "expires": state["expires"],
        "expires_label": state["expires_label"],
        "updated_at": state["updated_at"],
        "updated_by": state["updated_by"],
    }


def _reencode_qr_png(upload):
    """校验上传图片并重编码为无元数据 PNG；返回 (png_bytes, error_msg)。"""
    reported_size = getattr(upload, "size", None)
    if reported_size is not None and reported_size > MAX_IMAGE_BYTES:
        return None, "图片不能超过 2MB"
    raw = upload.read(MAX_IMAGE_BYTES + 1)
    if len(raw) > MAX_IMAGE_BYTES:
        return None, "图片不能超过 2MB"
    if not raw:
        return None, "图片内容为空"

    from PIL import Image, ImageOps

    try:
        with Image.open(BytesIO(raw)) as img:
            if img.format not in _ACCEPTED_FORMATS:
                return None, "仅支持 PNG/JPG/WebP 图片"
            img.load()
            if img.width < MIN_IMAGE_DIMENSION or img.height < MIN_IMAGE_DIMENSION:
                return None, "图片尺寸过小，请上传清晰的群二维码"
            img = ImageOps.exif_transpose(img)
            if img.mode in ("P", "PA") and "transparency" in img.info:
                img = img.convert("RGBA")
            elif img.mode == "LA":
                img = img.convert("RGBA")
            elif img.mode not in ("RGB", "RGBA", "L"):
                img = img.convert("RGB")
            buf = BytesIO()
            img.save(buf, format="PNG", optimize=True)
    except Exception:
        return None, "图片无法识别，请上传 PNG/JPG/WebP 图片"
    return buf.getvalue(), None


def _cleanup_stale_images(folder, keep_filename=None):
    for item in folder.glob("qr-*.png"):
        if keep_filename and item.name == keep_filename:
            continue
        try:
            item.unlink(missing_ok=True)
        except OSError:
            pass


def install_group_qr(upload, expires_text, updated_by="", now=None):
    """校验并原子安装/更新交流群二维码；成功返回 None，失败返回错误文案。

    - 提供 ``upload`` 时会重编码为无元数据 PNG 并以内容哈希命名；
    - 省略 ``upload`` 时仅更新现有图片的有效期（若当前无可用底图则报错）。
    """
    current_now = now or datetime.now()
    expires_at = parse_expires(expires_text)
    if expires_at is None:
        return "有效期格式应为 YYYY-MM-DD"
    if expires_at <= current_now:
        return "有效期已经过去，请填写新码上的日期"

    png_bytes = None
    if upload is not None:
        png_bytes, error = _reencode_qr_png(upload)
        if error:
            return error

    folder = _qr_dir()
    with _qr_lock(folder):
        existing = _read_meta(folder)
        if png_bytes is None:
            if existing is None:
                return "请先选择二维码图片"
            filename = existing["filename"]
            version = existing["version"]
            created_new_file = False
        else:
            version = hashlib.sha256(png_bytes).hexdigest()[:12]
            filename = f"qr-{version}.png"
            target = folder / filename
            created_new_file = not target.exists()
            _atomic_write_bytes(folder, filename, png_bytes)

        meta = {
            "filename": filename,
            "version": version,
            "expires": _format_expires(expires_at),
            "updated_at": current_now.strftime("%Y-%m-%d %H:%M"),
            "updated_by": str(updated_by or "").strip(),
        }
        meta_bytes = (json.dumps(meta, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        try:
            _atomic_write_bytes(folder, META_NAME, meta_bytes)
        except BaseException:
            if created_new_file and (existing is None or existing["filename"] != filename):
                (folder / filename).unlink(missing_ok=True)
            raise

        _cleanup_stale_images(folder, keep_filename=filename)
    return None


def clear_group_qr():
    """撤下当前交流群二维码并清理目录中的图片文件。"""
    folder = _qr_dir()
    if not folder.exists():
        return
    with _qr_lock(folder):
        (folder / META_NAME).unlink(missing_ok=True)
        _cleanup_stale_images(folder, keep_filename=None)


@require_GET
def api_group_qr(request):
    """GET /api/group-qr/ — 公开；仅在有效期内返回图片地址与有效期说明。"""
    return _ok(_public_payload(current_group_qr()))


@csrf_exempt
@require_role(UserProfile.Role.SUPER_ADMIN)
def api_admin_group_qr(request):
    """GET/POST/DELETE /api/admin/group-qr/ — 总管理员查看、更换或撤下群二维码。"""
    if request.method == "GET":
        return _ok(_admin_payload(read_group_qr_state()))

    if request.method == "POST":
        upload = request.FILES.get("image")
        actor = request.user.first_name or request.user.username
        error = install_group_qr(upload, request.POST.get("expires", ""), updated_by=actor)
        if error:
            return _err(error, 400)
        return _ok(_admin_payload(read_group_qr_state()))

    if request.method == "DELETE":
        clear_group_qr()
        return _ok(_admin_payload(read_group_qr_state()))

    return _err("仅支持 GET/POST/DELETE", 405)


@require_GET
def api_group_qr_image(request):
    """GET /api/group-qr/image/?v=<版本> — 过期或缺失时返回 404，不外发失效码。"""
    qr = current_group_qr()
    if qr is None:
        raise Http404("group qr unavailable")

    if request.GET.get("v") == qr["version"]:
        cache_control = "public, max-age=604800, immutable"
    else:
        cache_control = "no-cache"

    data_root = Path(settings.MEDIA_ROOT).parent.resolve()
    image = qr["path"].resolve()
    if getattr(settings, "USE_X_ACCEL", False) and image.is_relative_to(data_root):
        resp = HttpResponse()
        resp["X-Accel-Redirect"] = "/protected-preview/" + image.relative_to(data_root).as_posix()
    else:
        resp = FileResponse(open(image, "rb"))
    resp["Content-Type"] = "image/png"
    resp["Cache-Control"] = cache_control
    resp["X-Content-Type-Options"] = "nosniff"
    return resp
