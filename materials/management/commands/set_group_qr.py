"""替换用户交流群二维码（无需改代码或发布）。

图片与有效期写入 settings.GROUP_QR_DIR，先写临时文件再原子改名；前端缓存键取自
图片修改时间，换码后新访客立即拿到新码。有效期按微信码上的日期填写。

用法：python3 manage.py set_group_qr /path/to/new.png --expires 2026-12-19
      （也可写精确时刻：--expires "2026-12-19 13:00"）
"""

import os
import tempfile
from datetime import datetime
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from ...views.group_qr import EXPIRES_NAME, IMAGE_NAME, PNG_MAGIC, parse_expires


MAX_IMAGE_BYTES = 2 * 1024 * 1024


def _atomic_write(folder, name, data):
    fd, tmp = tempfile.mkstemp(dir=folder, prefix=f".{name}.", suffix=".part")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.chmod(tmp, 0o644)
        os.replace(tmp, folder / name)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


class Command(BaseCommand):
    help = "替换用户交流群二维码图片与有效期"

    def add_arguments(self, parser):
        parser.add_argument("image", help="新的群二维码 PNG 图片路径")
        parser.add_argument(
            "--expires", required=True,
            help="失效日期 YYYY-MM-DD（当天 0 点起隐藏）或精确时刻 \"YYYY-MM-DD HH:MM\"",
        )

    def handle(self, *args, **options):
        expires_text = options["expires"].strip()
        expires_at = parse_expires(expires_text)
        if expires_at is None:
            raise CommandError("--expires 格式应为 YYYY-MM-DD 或 \"YYYY-MM-DD HH:MM\"")
        if expires_at <= datetime.now():
            raise CommandError("--expires 已经过去，请填写新码上的有效期")

        source = Path(options["image"])
        try:
            data = source.read_bytes()
        except OSError as exc:
            raise CommandError(f"无法读取图片：{exc}") from exc
        if not data.startswith(PNG_MAGIC):
            raise CommandError("图片必须是 PNG")
        if len(data) > MAX_IMAGE_BYTES:
            raise CommandError("图片超过 2 MB，请压缩后再上传")

        folder = Path(settings.GROUP_QR_DIR)
        folder.mkdir(parents=True, exist_ok=True)
        _atomic_write(folder, IMAGE_NAME, data)
        _atomic_write(folder, EXPIRES_NAME, (expires_text + "\n").encode("utf-8"))
        self.stdout.write(self.style.SUCCESS(
            f"群二维码已更新：{folder / IMAGE_NAME}，{expires_at:%Y-%m-%d %H:%M} 起失效"
        ))
