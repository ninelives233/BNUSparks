"""用户交流群二维码：后台查看/上传/改期/撤下、EXIF 处理、原子替换、缓存与权限。"""
import hashlib
import json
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
from ..views import group_qr
from .helpers import _make_jwt


def image_bytes(fmt="PNG", size=(40, 40), color="white"):
    buf = BytesIO()
    Image.new("RGB", size, color).save(buf, format=fmt)
    return buf.getvalue()


def jpeg_with_exif_orientation(size=(40, 20), orientation=6):
    """生成带 EXIF Orientation=6（顺时针旋转 90° 显示）与自定义 EXIF 字段的 JPEG。"""
    img = Image.new("RGB", size, "white")
    exif = Image.Exif()
    exif[274] = orientation  # Orientation
    exif[270] = "secret-camera-info"  # ImageDescription
    buf = BytesIO()
    img.save(buf, format="JPEG", exif=exif)
    return buf.getvalue()


class GroupQrSetupMixin:
    def setUp(self):
        self.data_root = Path(tempfile.mkdtemp(prefix="bnusparks_qr_"))
        self.qr_dir = self.data_root / "group-qr"
        self.override = override_settings(
            GROUP_QR_DIR=self.qr_dir,
            MEDIA_ROOT=self.data_root / "materials",
        )
        self.override.enable()

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.data_root, ignore_errors=True)

    def install(self, expires, image=None, updated_by="root"):
        self.qr_dir.mkdir(parents=True, exist_ok=True)
        raw = image_bytes() if image is None else image
        version = hashlib.sha256(raw).hexdigest()[:12]
        filename = f"qr-{version}.png"
        (self.qr_dir / filename).write_bytes(raw)
        meta = {
            "filename": filename,
            "version": version,
            "expires": expires,
            "updated_at": "2026-12-06 10:00",
            "updated_by": updated_by,
        }
        (self.qr_dir / group_qr.META_NAME).write_text(
            json.dumps(meta, ensure_ascii=False), encoding="utf-8"
        )
        return raw, filename, version

    @staticmethod
    def future(days=3):
        return (datetime.now() + timedelta(days=days)).strftime("%Y-%m-%d")


class GroupQrApiTest(GroupQrSetupMixin, SimpleTestCase):
    def test_missing_meta_is_unavailable(self):
        resp = self.client.get("/api/group-qr/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["data"], {"available": False})
        self.assertEqual(self.client.get("/api/group-qr/image/").status_code, 404)

    def test_valid_qr_exposes_versioned_url_and_cache_headers(self):
        expires = self.future()
        raw, _, version = self.install(expires)
        data = self.client.get("/api/group-qr/").json()["data"]
        self.assertTrue(data["available"])
        self.assertEqual(data["image_url"], f"/api/group-qr/image/?v={version}")
        expected = datetime.strptime(expires, "%Y-%m-%d")
        self.assertEqual(data["expires_label"], f"{expected.month} 月 {expected.day} 日")

        resp = self.client.get(data["image_url"])
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(b"".join(resp.streaming_content), raw)
        self.assertEqual(resp["Content-Type"], "image/png")
        self.assertEqual(resp["X-Content-Type-Options"], "nosniff")
        self.assertIn("immutable", resp["Cache-Control"])

        stale = self.client.get("/api/group-qr/image/?v=old")
        self.assertEqual(stale.status_code, 200)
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

    def test_corrupt_meta_or_traversal_filename_fails_closed(self):
        self.qr_dir.mkdir(parents=True, exist_ok=True)
        (self.qr_dir / group_qr.META_NAME).write_text("{bad json", encoding="utf-8")
        self.assertFalse(self.client.get("/api/group-qr/").json()["data"]["available"])

        outside = self.data_root / "secret.png"
        outside.write_bytes(image_bytes())
        (self.qr_dir / group_qr.META_NAME).write_text(
            json.dumps({
                "filename": "../secret.png",
                "version": "abc",
                "expires": self.future(),
            }),
            encoding="utf-8",
        )
        self.assertFalse(self.client.get("/api/group-qr/").json()["data"]["available"])
        self.assertEqual(self.client.get("/api/group-qr/image/").status_code, 404)

    def test_x_accel_uses_existing_data_location(self):
        _, filename, _ = self.install(self.future())
        with override_settings(USE_X_ACCEL=True):
            resp = self.client.get("/api/group-qr/image/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp["X-Accel-Redirect"], f"/protected-preview/group-qr/{filename}")
        self.assertEqual(resp["Content-Type"], "image/png")

    def test_public_write_methods_rejected(self):
        self.assertEqual(self.client.post("/api/group-qr/").status_code, 405)
        self.assertEqual(self.client.delete("/api/group-qr/image/").status_code, 405)

    def test_parse_expires_formats(self):
        self.assertEqual(group_qr.parse_expires("2026-12-12"), datetime(2026, 12, 12))
        self.assertEqual(group_qr.parse_expires(" 2026-12-12 13:05 "), datetime(2026, 12, 12, 13, 5))
        self.assertIsNone(group_qr.parse_expires("12/12"))


class AdminGroupQrManageTest(GroupQrSetupMixin, TestCase):
    URL = "/api/admin/group-qr/"

    def setUp(self):
        super().setUp()
        self.admin = self.make_user("root", UserProfile.Role.SUPER_ADMIN, nickname="总管")
        self.moderator = self.make_user("mod", UserProfile.Role.MODERATOR)
        self.sub_mod = self.make_user("sub", UserProfile.Role.SUB_MODERATOR)
        self.user = self.make_user("stu", UserProfile.Role.USER)

    @staticmethod
    def make_user(name, role, nickname=""):
        user = User.objects.create_user(
            username=name, email=f"{name}@example.com", password="x", first_name=nickname,
        )
        UserProfile.objects.create(user=user, role=role)
        return user

    def headers_for(self, user):
        return {"HTTP_AUTHORIZATION": f"Bearer {_make_jwt(user.id)}"} if user else {}

    def upload(self, user=None, data=None, name="qr.png", expires=None, include_image=True):
        payload = {"expires": self.future(7) if expires is None else expires}
        if include_image:
            payload["image"] = SimpleUploadedFile(name, image_bytes() if data is None else data)
        return self.client.post(self.URL, payload, **self.headers_for(user))

    def test_only_super_admin_can_access_admin_endpoint(self):
        for method in ("get", "post", "delete"):
            self.assertEqual(getattr(self.client, method)(self.URL).status_code, 401)
            for non_super in (self.user, self.sub_mod, self.moderator):
                resp = getattr(self.client, method)(self.URL, **self.headers_for(non_super))
                self.assertEqual(resp.status_code, 403)
        self.assertFalse(self.qr_dir.exists())

    def test_super_admin_upload_goes_live_and_cleans_old_file(self):
        expires = self.future(7)
        first = self.upload(self.admin, data=image_bytes(color="white"), expires=expires)
        self.assertEqual(first.status_code, 200, first.content)
        first_data = first.json()["data"]
        self.assertEqual(first_data["status"], "active")
        self.assertTrue(first_data["available"])
        self.assertEqual(first_data["updated_by"], "总管")
        self.assertEqual(len(list(self.qr_dir.glob("qr-*.png"))), 1)

        # 上传另一张图片后旧 png 文件被自动清理
        second = self.upload(self.admin, data=image_bytes(color="black"), expires=self.future(14))
        self.assertEqual(second.status_code, 200, second.content)
        second_data = second.json()["data"]
        self.assertNotEqual(first_data["image_url"], second_data["image_url"])
        self.assertEqual(len(list(self.qr_dir.glob("qr-*.png"))), 1)
        self.assertEqual(list(self.qr_dir.glob("*.part")), [])

        public = self.client.get("/api/group-qr/").json()["data"]
        self.assertEqual(public["image_url"], second_data["image_url"])

    def test_jpeg_and_webp_reencoded_as_png_with_exif_transposed_and_stripped(self):
        jpg_raw = jpeg_with_exif_orientation(size=(40, 20), orientation=6)
        resp = self.upload(self.admin, data=jpg_raw, name="qr.jpg")
        self.assertEqual(resp.status_code, 200, resp.content)
        files = list(self.qr_dir.glob("qr-*.png"))
        self.assertEqual(len(files), 1)
        with Image.open(files[0]) as img:
            self.assertEqual(img.format, "PNG")
            # Orientation=6（顺时针 90°）转正后 40x20 变为 20x40，且 EXIF 已剥离
            self.assertEqual(img.size, (20, 40))
            self.assertEqual(len(img.getexif()), 0)

        webp_resp = self.upload(self.admin, data=image_bytes("WEBP", size=(48, 48)), name="qr.webp")
        self.assertEqual(webp_resp.status_code, 200, webp_resp.content)

    def test_update_expiry_without_reuploaded_image(self):
        self.upload(self.admin, data=image_bytes(color="blue"), expires=self.future(5))
        before_url = self.client.get("/api/group-qr/").json()["data"]["image_url"]

        new_expires = self.future(10)
        resp = self.upload(self.admin, expires=new_expires, include_image=False)
        self.assertEqual(resp.status_code, 200, resp.content)
        data = resp.json()["data"]
        self.assertEqual(data["expires"], new_expires)
        self.assertEqual(data["image_url"], before_url)

    def test_missing_image_on_empty_state_rejected(self):
        resp = self.upload(self.admin, expires=self.future(7), include_image=False)
        self.assertEqual(resp.status_code, 400)

    def test_rejects_invalid_uploads_without_touching_current_qr(self):
        raw, filename, _ = self.install(self.future(), image=image_bytes())
        cases = [
            {"data": b"<svg xmlns='http://www.w3.org/2000/svg'/>", "name": "qr.png"},
            {"data": image_bytes("GIF"), "name": "qr.gif"},
            {"data": image_bytes(size=(8, 8)), "name": "tiny.png"},
            {"data": image_bytes() + b"\0" * (2 * 1024 * 1024), "name": "big.png"},
            {"expires": "2020-01-01"},
            {"expires": datetime.now().strftime("%Y-%m-%d")},
            {"expires": "12月19日"},
        ]
        for case in cases:
            with self.subTest(case=case.get("name") or case.get("expires")):
                self.assertEqual(self.upload(self.admin, **case).status_code, 400)
        self.assertEqual((self.qr_dir / filename).read_bytes(), raw)

    def test_admin_get_distinguishes_empty_expired_and_active(self):
        empty = self.client.get(self.URL, **self.headers_for(self.admin)).json()["data"]
        self.assertEqual(empty["status"], "empty")
        self.assertFalse(empty["available"])

        past = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d")
        self.install(past, updated_by="前任总管")
        expired = self.client.get(self.URL, **self.headers_for(self.admin)).json()["data"]
        self.assertEqual(expired["status"], "expired")
        self.assertFalse(expired["available"])
        self.assertIsNone(expired["image_url"])
        self.assertEqual(expired["expires"], past)
        self.assertEqual(expired["updated_by"], "前任总管")

    def test_delete_withdraws_qr_and_cleans_files(self):
        self.upload(self.admin, expires=self.future(7))
        self.assertTrue(self.client.get("/api/group-qr/").json()["data"]["available"])

        resp = self.client.delete(self.URL, **self.headers_for(self.admin))
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["data"]["status"], "empty")
        self.assertFalse((self.qr_dir / group_qr.META_NAME).exists())
        self.assertEqual(list(self.qr_dir.glob("qr-*.png")), [])
        self.assertFalse(self.client.get("/api/group-qr/").json()["data"]["available"])
        self.assertEqual(self.client.get("/api/group-qr/image/").status_code, 404)

    def test_failed_meta_write_cleans_new_image_and_preserves_previous(self):
        old_raw, old_filename, _ = self.install(self.future(), image=image_bytes(color="white"))
        old_meta = (self.qr_dir / group_qr.META_NAME).read_text(encoding="utf-8")

        real_write = group_qr._atomic_write_bytes

        def flaky(folder, name, data):
            if name == group_qr.META_NAME:
                raise OSError("disk full")
            return real_write(folder, name, data)

        with mock.patch.object(group_qr, "_atomic_write_bytes", side_effect=flaky):
            with self.assertRaises(OSError):
                group_qr.install_group_qr(
                    SimpleUploadedFile("qr.png", image_bytes(color="red", size=(60, 60))),
                    self.future(9),
                    updated_by="总管",
                )

        self.assertEqual((self.qr_dir / old_filename).read_bytes(), old_raw)
        self.assertEqual((self.qr_dir / group_qr.META_NAME).read_text(encoding="utf-8"), old_meta)
        self.assertEqual([p.name for p in self.qr_dir.glob("qr-*.png")], [old_filename])
        self.assertEqual(list(self.qr_dir.glob("*.part")), [])

    def test_wrong_method_returns_405(self):
        resp = self.client.put(self.URL, **self.headers_for(self.admin))
        self.assertEqual(resp.status_code, 405)
