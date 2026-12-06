"""交流群二维码前端契约：关于页与首页轮播都从运行时接口取码，不硬编码缓存键。"""
import re
from pathlib import Path

from django.conf import settings
from django.test import SimpleTestCase


class GroupQrRefContractTest(SimpleTestCase):
    def test_placeholder_asset_is_a_png(self):
        # 真码含真人头像且定期过期，不入库；仓库只保留占位符，部署机自行替换
        qr = Path(settings.BASE_DIR) / "public/group-qr.placeholder.png"
        self.assertGreater(qr.stat().st_size, 10000)
        self.assertTrue(qr.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"))

    def test_frontend_reads_qr_from_runtime_api(self):
        root = Path(settings.BASE_DIR)
        views = (root / "public/js/views.js").read_text(encoding="utf-8")
        home = (root / "public/js/home.js").read_text(encoding="utf-8")

        # 换码不再改代码：前端不得硬编码静态二维码地址、缓存键或有效期
        for source in (views, home):
            self.assertNotIn("group-qr.png", source)
            self.assertIn("/api/group-qr/", source)
            self.assertIsNone(re.search(r"\d+ 月 \d+ 日前有效", source))
