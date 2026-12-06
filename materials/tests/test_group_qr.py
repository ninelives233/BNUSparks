"""用户交流群二维码：后台换码即生效、过期即隐藏、缓存键随图片变化。"""
import os
import shutil
import tempfile
from datetime import datetime, timedelta
from io import BytesIO
from pathlib import Path
from unittest import mock

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase, override_settings
from PIL import Image

from ..models import UserProfile
from ..views.group_qr import parse_expires
from .helpers import _make_jwt


PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


class GroupQrSetupMixin:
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


class GroupQrTestBase(GroupQrSetupMixin, SimpleTestCase):
    pass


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


def image_bytes(fmt="PNG", size=(40, 40)):
    buf = BytesIO()
    Image.new("RGB", size, "white").save(buf, format=fmt)
    return buf.getvalue()


class AdminGroupQrUploadTest(GroupQrSetupMixin, TestCase):
    URL = "/api/admin/group-qr/"

    def setUp(self):
        super().setUp()
        self.admin = self.make_user("root", UserProfile.Role.SUPER_ADMIN)
        self.moderator = self.make_user("mod", UserProfile.Role.MODERATOR)

    @staticmethod
    def make_user(name, role):
        user = User.objects.create_user(username=name, email=f"{name}@example.com", password="x")
        UserProfile.objects.create(user=user, role=role)
        return user

    def upload(self, user=None, data=None, name="qr.png", expires=None):
        payload = {
            "image": SimpleUploadedFile(name, image_bytes() if data is None else data),
            "expires": self.future(7) if expires is None else expires,
        }
        headers = {"HTTP_AUTHORIZATION": f"Bearer {_make_jwt(user.id)}"} if user else {}
        return self.client.post(self.URL, payload, **headers)

    def test_super_admin_upload_goes_live(self):
        expires = self.future(7)
        resp = self.upload(self.admin, expires=expires)
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertTrue(resp.json()["data"]["available"])
        self.assertEqual((self.qr_dir / "expires.txt").read_text(encoding="utf-8").strip(), expires)
        self.assertEqual(list(self.qr_dir.glob("*.part")), [])
        public = self.client.get("/api/group-qr/").json()["data"]
        self.assertEqual(public["image_url"], resp.json()["data"]["image_url"])

    def test_jpeg_is_reencoded_as_png(self):
        resp = self.upload(self.admin, data=image_bytes("JPEG"), name="qr.jpg")
        self.assertEqual(resp.status_code, 200, resp.content)
        with Image.open(self.qr_dir / "group-qr.png") as img:
            self.assertEqual(img.format, "PNG")

    def test_only_super_admin_can_upload(self):
        self.assertEqual(self.upload().status_code, 401)
        self.assertEqual(self.upload(self.moderator).status_code, 403)
        self.assertFalse(self.qr_dir.exists())

    def test_rejects_invalid_uploads_without_touching_current_qr(self):
        self.install(self.future(), image=image_bytes())
        before = (self.qr_dir / "group-qr.png").read_bytes()
        cases = [
            {"data": b"<svg xmlns='http://www.w3.org/2000/svg'/>", "name": "qr.png"},
            {"data": image_bytes("GIF"), "name": "qr.gif"},
            {"data": image_bytes() + b"\0" * (2 * 1024 * 1024), "name": "big.png"},
            {"expires": "2020-01-01"},
            {"expires": "12月19日"},
        ]
        for case in cases:
            with self.subTest(case=case.get("name") or case.get("expires")):
                self.assertEqual(self.upload(self.admin, **case).status_code, 400)
        self.assertEqual((self.qr_dir / "group-qr.png").read_bytes(), before)

    def test_missing_image_and_wrong_method(self):
        headers = {"HTTP_AUTHORIZATION": f"Bearer {_make_jwt(self.admin.id)}"}
        self.assertEqual(self.client.post(self.URL, {"expires": self.future()}, **headers).status_code, 400)
        self.assertEqual(self.client.get(self.URL, **headers).status_code, 405)

    def test_failed_expiry_write_restores_previous_image(self):
        self.install(self.future(), image=image_bytes())
        before_image = (self.qr_dir / "group-qr.png").read_bytes()
        before_expires = (self.qr_dir / "expires.txt").read_text(encoding="utf-8")
        from ..views import group_qr

        real_write = group_qr._atomic_write

        def flaky(folder, name, data):
            if name == group_qr.EXPIRES_NAME:
                raise OSError("disk full")
            return real_write(folder, name, data)

        with mock.patch.object(group_qr, "_atomic_write", side_effect=flaky):
            with self.assertRaises(OSError):
                group_qr.install_group_qr(
                    SimpleUploadedFile("qr.png", image_bytes(size=(60, 60))), self.future(9)
                )
        self.assertEqual((self.qr_dir / "group-qr.png").read_bytes(), before_image)
        self.assertEqual((self.qr_dir / "expires.txt").read_text(encoding="utf-8"), before_expires)
        self.assertEqual(list(self.qr_dir.glob("*.part")), [])
