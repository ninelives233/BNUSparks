"""BNU Sparks — 用户交流群二维码。

真码含真人头像且每周过期，不进仓库也不进静态目录：运维把图片和有效期放在
``settings.GROUP_QR_DIR``（默认 ``data/group-qr/``），换码不需要改代码或发布。
缓存键取自图片修改时间；有效期缺失、格式错误或已过期时一律视为不可用，
前端隐藏二维码并提示通过邮箱或 GitHub 索取新码。
"""

from datetime import datetime
from pathlib import Path

from django.conf import settings
from django.http import FileResponse, Http404, HttpResponse
from django.views.decorators.http import require_GET

from .utils_auth import _ok


IMAGE_NAME = "group-qr.png"
EXPIRES_NAME = "expires.txt"
_EXPIRES_FORMATS = ("%Y-%m-%d %H:%M", "%Y-%m-%d")
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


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


@require_GET
def api_group_qr(request):
    """GET /api/group-qr/ — 公开；只返回是否可展示、图片地址与有效期说明。"""
    qr = current_group_qr()
    if qr is None:
        return _ok({"available": False})
    return _ok({
        "available": True,
        "image_url": f"/api/group-qr/image/?v={qr['version']}",
        "expires_label": _expires_label(qr["expires_at"]),
    })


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
