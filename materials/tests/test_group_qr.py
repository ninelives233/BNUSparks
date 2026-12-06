"""用户交流群二维码：运维替换即生效、过期即隐藏、缓存键随图片变化。"""
import os
import shutil
import tempfile
from datetime import datetime, timedelta
from io import StringIO
from pathlib import Path

from django.core.management import CommandError, call_command
from django.test import SimpleTestCase, override_settings

from ..views.group_qr import parse_expires


PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


class GroupQrTestBase(SimpleTestCase):
    def setUp(self):
        self.data_root = Path(tempfile.mkdtemp(prefix="bnusparks_qr_"))
        self.qr_dir = self.data_root / "group-qr"
        self.override = override_settings(
            GROUP_QR_DIR=self.qr_dir, MEDIA_ROOT=self.data_root / "materials",
        )
        self.override.enable()

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.data_root, ignore_errors=True)

    def install(self, expires, image=PNG_BYTES):
        self.qr_dir.mkdir(parents=True, exist_ok=True)
        (self.qr_dir / "group-qr.png").write_bytes(image)
        (self.qr_dir / "expires.txt").write_text(expires + "\n", encoding="utf-8")

    @staticmethod
    def future(days=3):
        return (datetime.now() + timedelta(days=days)).strftime("%Y-%m-%d")


class GroupQrApiTest(GroupQrTestBase):
    def test_missing_image_is_unavailable(self):
        resp = self.client.get("/api/group-qr/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["data"], {"available": False})
        self.assertEqual(self.client.get("/api/group-qr/image/").status_code, 404)

    def test_valid_qr_exposes_versioned_url_and_label(self):
        expires = self.future()
        self.install(expires)
        data = self.client.get("/api/group-qr/").json()["data"]
        self.assertTrue(data["available"])
        self.assertRegex(data["image_url"], r"^/api/group-qr/image/\?v=[0-9a-f]+$")
        expected = datetime.strptime(expires, "%Y-%m-%d")
        self.assertEqual(data["expires_label"], f"{expected.month} 月 {expected.day} 日")

        resp = self.client.get(data["image_url"])
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(b"".join(resp.streaming_content), PNG_BYTES)
        self.assertEqual(resp["Content-Type"], "image/png")
        self.assertIn("immutable", resp["Cache-Control"])
        # 旧版本或无版本请求不做长缓存，避免浏览器把旧码粘住
        stale = self.client.get("/api/group-qr/image/?v=old")
        self.assertEqual(stale["Cache-Control"], "no-cache")

    def test_expired_date_hides_qr_from_midnight(self):
        self.install(datetime.now().strftime("%Y-%m-%d"))
        self.assertFalse(self.client.get("/api/group-qr/").json()["data"]["available"])
        self.assertEqual(self.client.get("/api/group-qr/image/").status_code, 404)

    def test_exact_time_expiry(self):
        soon = datetime.now() + timedelta(hours=2)
        self.install(soon.strftime("%Y-%m-%d %H:%M"))
        data = self.client.get("/api/group-qr/").json()["data"]
        self.assertTrue(data["available"])
        self.assertIn(soon.strftime("%H:%M"), data["expires_label"])
        past = datetime.now() - timedelta(minutes=5)
        self.install(past.strftime("%Y-%m-%d %H:%M"))
        self.assertFalse(self.client.get("/api/group-qr/").json()["data"]["available"])

    def test_missing_or_invalid_expiry_fails_closed(self):
        self.install("next week")
        self.assertFalse(self.client.get("/api/group-qr/").json()["data"]["available"])
        (self.qr_dir / "expires.txt").unlink()
        self.assertFalse(self.client.get("/api/group-qr/").json()["data"]["available"])

    def test_replacing_image_changes_version(self):
        self.install(self.future())
        first = self.client.get("/api/group-qr/").json()["data"]["image_url"]
        image = self.qr_dir / "group-qr.png"
        stat = image.stat()
        os.utime(image, ns=(stat.st_atime_ns, stat.st_mtime_ns + 10**9))
        second = self.client.get("/api/group-qr/").json()["data"]["image_url"]
        self.assertNotEqual(first, second)

    def test_x_accel_uses_existing_data_location(self):
        self.install(self.future())
        with override_settings(USE_X_ACCEL=True):
            resp = self.client.get("/api/group-qr/image/")
        self.assertEqual(resp["X-Accel-Redirect"], "/protected-preview/group-qr/group-qr.png")
        self.assertEqual(resp["Content-Type"], "image/png")

    def test_write_methods_rejected(self):
        self.assertEqual(self.client.post("/api/group-qr/").status_code, 405)

    def test_parse_expires_formats(self):
        self.assertEqual(parse_expires("2026-12-12"), datetime(2026, 12, 12))
        self.assertEqual(parse_expires(" 2026-12-12 13:05 "), datetime(2026, 12, 12, 13, 5))
        self.assertIsNone(parse_expires("12/12"))


class SetGroupQrCommandTest(GroupQrTestBase):
    def write_source(self, data=PNG_BYTES):
        source = self.data_root / "new.png"
        source.write_bytes(data)
        return source

    def test_command_installs_image_and_expiry(self):
        expires = self.future(7)
        out = StringIO()
        call_command("set_group_qr", str(self.write_source()), expires=expires, stdout=out)
        self.assertEqual((self.qr_dir / "group-qr.png").read_bytes(), PNG_BYTES)
        self.assertEqual((self.qr_dir / "expires.txt").read_text(encoding="utf-8").strip(), expires)
        self.assertEqual(list(self.qr_dir.glob("*.part")), [])
        self.assertTrue(self.client.get("/api/group-qr/").json()["data"]["available"])

    def test_command_rejects_non_png(self):
        with self.assertRaises(CommandError):
            call_command("set_group_qr", str(self.write_source(b"GIF89a")), expires=self.future())
        self.assertFalse((self.qr_dir / "group-qr.png").exists())

    def test_command_rejects_past_or_malformed_expiry(self):
        source = str(self.write_source())
        with self.assertRaises(CommandError):
            call_command("set_group_qr", source, expires="2020-01-01")
        with self.assertRaises(CommandError):
            call_command("set_group_qr", source, expires="12月19日")
        self.assertFalse(self.qr_dir.exists())
