"""BNU Sparks — 用户交流群二维码。

真码含真人头像且每周过期，不进仓库也不进静态目录：总管理员在管理后台上传新码
并填写有效期，写入 ``settings.GROUP_QR_DIR``（默认 ``data/group-qr/``），
换码不需要改代码、登录服务器或发布。
缓存键取自图片修改时间；有效期缺失、格式错误或已过期时一律视为不可用，
前端隐藏二维码并提示通过邮箱或 GitHub 索取新码。
"""

import os
import tempfile
from datetime import datetime
from io import BytesIO
from pathlib import Path

from django.conf import settings
from django.http import FileResponse, Http404, HttpResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET

from ..models import UserProfile
from .utils_auth import _err, _ok, require_role


IMAGE_NAME = "group-qr.png"
EXPIRES_NAME = "expires.txt"
_EXPIRES_FORMATS = ("%Y-%m-%d %H:%M", "%Y-%m-%d")
MAX_IMAGE_BYTES = 2 * 1024 * 1024
_ACCEPTED_FORMATS = {"PNG", "JPEG", "WEBP"}


def _qr_dir():
    return Path(settings.GROUP_QR_DIR)


def parse_expires(text):
    """``YYYY-MM-DD`` 表示当天 0 点起失效（与微信「X 月 X 日前有效」一致）；
    ``YYYY-MM-DD HH:MM`` 表示精确失效时刻。无法解析时返回 None。"""
    value = (text or "").strip()
    for fmt in _EXPIRES_FORMATS:
        try:
            return datetime.strptime(value, fmt)
        except ValueError:
            continue
    return None


def current_group_qr(now=None):
    """返回当前可展示的二维码信息；不可展示时返回 None。"""
    folder = _qr_dir()
    image = folder / IMAGE_NAME
    try:
        stat = image.stat()
        expires_text = (folder / EXPIRES_NAME).read_text(encoding="utf-8")
    except OSError:
        return None
    expires_at = parse_expires(expires_text)
    if expires_at is None or (now or datetime.now()) >= expires_at:
        return None
    return {
        "path": image,
        "version": f"{stat.st_mtime_ns:x}",
        "expires_at": expires_at,
    }


def _expires_label(expires_at):
    label = f"{expires_at.month} 月 {expires_at.day} 日"
    if expires_at.hour or expires_at.minute:
        label += f" {expires_at:%H:%M}"
    return label


def _public_payload(qr):
    if qr is None:
        return {"available": False}
    return {
        "available": True,
        "image_url": f"/api/group-qr/image/?v={qr['version']}",
        "expires_label": _expires_label(qr["expires_at"]),
    }


def _atomic_write(folder, name, data):
    """先写临时文件再改名，读者永远看不到写了一半的图片。"""
    fd, tmp = tempfile.mkstemp(dir=folder, prefix=f".{name}.", suffix=".part")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.chmod(tmp, 0o644)
        os.replace(tmp, folder / name)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def install_group_qr(upload, expires_text, now=None):
    """校验并安装新二维码；成功返回 None，失败返回错误文案。

    图片经 Pillow 解码后统一重编码为 PNG（去掉 EXIF 等元数据），
    有效期必须晚于当前时刻，避免装上即过期的码。
    """
    expires_at = parse_expires(expires_text)
    if expires_at is None:
        return "有效期格式应为 YYYY-MM-DD"
    if expires_at <= (now or datetime.now()):
        return "有效期已经过去，请填写新码上的日期"
    if upload.size > MAX_IMAGE_BYTES:
        return "图片不能超过 2MB"
    from PIL import Image

    try:
        img = Image.open(upload)
        if img.format not in _ACCEPTED_FORMATS:
            return "仅支持 PNG/JPG/WebP 图片"
        img.load()
        if img.mode not in ("RGB", "RGBA", "L", "P"):
            img = img.convert("RGB")
        buf = BytesIO()
        img.save(buf, format="PNG")
    except Exception:
        return "图片无法识别，请上传 PNG/JPG/WebP 图片"

    folder = _qr_dir()
    folder.mkdir(parents=True, exist_ok=True)
    fmt = "%Y-%m-%d %H:%M" if (expires_at.hour or expires_at.minute) else "%Y-%m-%d"
    image_path = folder / IMAGE_NAME
    previous = image_path.read_bytes() if image_path.exists() else None
    _atomic_write(folder, IMAGE_NAME, buf.getvalue())
    try:
        _atomic_write(folder, EXPIRES_NAME, (expires_at.strftime(fmt) + "\n").encode("utf-8"))
    except BaseException:
        # 有效期没写成就把旧图放回去，避免新图配旧日期
        if previous is None:
            image_path.unlink(missing_ok=True)
        else:
            _atomic_write(folder, IMAGE_NAME, previous)
        raise
    return None


@require_GET
def api_group_qr(request):
    """GET /api/group-qr/ — 公开；只返回是否可展示、图片地址与有效期说明。"""
    return _ok(_public_payload(current_group_qr()))


@csrf_exempt
@require_role(UserProfile.Role.SUPER_ADMIN)
def api_admin_group_qr(request):
    """POST /api/admin/group-qr/ — 总管理员上传新码（multipart：image + expires）。"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    upload = request.FILES.get("image")
    if upload is None:
        return _err("未接收到图片", 400)
    error = install_group_qr(upload, request.POST.get("expires", ""))
    if error:
        return _err(error, 400)
    return _ok(_public_payload(current_group_qr()))


@require_GET
def api_group_qr_image(request):
    """GET /api/group-qr/image/?v=<版本> — 过期或缺失时 404，不外发失效码。"""
    qr = current_group_qr()
    if qr is None:
        raise Http404("group qr unavailable")
    # 版本匹配时可长缓存（换码即换 URL）；其余请求每次回源校验。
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
