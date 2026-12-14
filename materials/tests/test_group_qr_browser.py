"""交流群二维码浏览器端到端验收：后台卡片、本地预览、上传/撤下、首页轮播、关于页、暗色与窄屏。

BNU_BROWSER_TESTS=1 python3 manage.py test --settings=bnusparks.settings_test \
    materials.tests.test_group_qr_browser
"""

import importlib.util
import json
import os
import shutil
import tempfile
import unittest
from io import BytesIO
from pathlib import Path

from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.core.cache import cache
from django.test import override_settings
from PIL import Image

from ..models import UserProfile
from .helpers import _make_jwt, create_user


def _png_bytes(color="white", size=(80, 80)):
    buf = BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


@unittest.skipUnless(
    os.environ.get("BNU_BROWSER_TESTS") == "1" and importlib.util.find_spec("playwright"),
    "设置 BNU_BROWSER_TESTS=1 并安装 Playwright 后运行浏览器验收",
)
class GroupQrBrowserTest(StaticLiveServerTestCase):
    def setUp(self):
        from playwright.sync_api import sync_playwright

        cache.clear()
        self.tmp_dir = Path(tempfile.mkdtemp(prefix="bnusparks_qr_browser_"))
        self.qr_dir = self.tmp_dir / "group-qr"
        self.override = override_settings(GROUP_QR_DIR=self.qr_dir)
        self.override.enable()

        self.sample_png = self.tmp_dir / "sample-qr.png"
        self.sample_png.write_bytes(_png_bytes(color="navy"))

        self.super_admin = create_user("gqr_root", role=UserProfile.Role.SUPER_ADMIN)
        self.dark_admin = create_user("gqr_dark_root", role=UserProfile.Role.SUPER_ADMIN)
        self.dark_admin.profile.color_theme = "dark"
        self.dark_admin.profile.save(update_fields=["color_theme"])
        self.moderator = create_user("gqr_mod", role=UserProfile.Role.MODERATOR)

        self.pw = sync_playwright().start()
        self.browser = getattr(self.pw, os.environ.get("BNU_BROWSER_ENGINE", "chromium")).launch()
        self.context = None
        self.errors = []

    def tearDown(self):
        if self.context:
            self.context.close()
        self.browser.close()
        self.pw.stop()
        self.override.disable()
        shutil.rmtree(self.tmp_dir, ignore_errors=True)
        self.assertEqual(self.errors, [])

    def _new_page(self, user=None, width=1280, height=900, theme="warm", reduced_motion="no-preference"):
        if self.context:
            self.context.close()
        self.context = self.browser.new_context(
            viewport={"width": width, "height": height},
            reduced_motion=reduced_motion,
        )
        appearance = json.dumps({"color_theme": theme, "home_layout": "compact", "mobile_nav": "burger"})
        if user is not None:
            payload = json.dumps({"token": _make_jwt(user.id), "id": str(user.id), "appearance": appearance})
            self.context.add_init_script("""(() => {
                const v = %s;
                localStorage.setItem('token', v.token);
                localStorage.setItem('bnusparks_user_id', v.id);
                localStorage.setItem('bnusparks_appearance_user_' + v.id, v.appearance);
                if (!sessionStorage.getItem('gqr_seeded')) {
                    sessionStorage.setItem('gqr_seeded', '1');
                    sessionStorage.setItem('bnusparks_admin_tab', 'overview');
                }
            })();""" % payload)
        else:
            self.context.add_init_script("""(() => {
                localStorage.setItem('bnusparks_appearance_guest', %s);
            })();""" % json.dumps(appearance))
        page = self.context.new_page()
        page.set_default_timeout(10000)
        page.route("**/api/auth/tutorial/**", lambda route: route.fulfill(
            json={"ok": True, "data": {"eligible": False, "claimed": False}},
        ))
        page.on("pageerror", lambda err: self.errors.append(str(err)))
        return page

    def test_end_to_end_admin_upload_public_display_withdraw_and_responsive_ui(self):
        # 1. 未配置时：首页轮播与关于页均隐藏二维码并给出提示
        guest = self._new_page()
        guest.goto(self.live_server_url + "/")
        guest.wait_for_selector('#compactAnnouncement [data-tick-label="用户群"]')
        self.assertEqual(guest.locator('#compactAnnouncement .h8-carousel-qr').count(), 0)
        self.assertIn("群二维码正在更新", guest.locator('#compactAnnouncement [data-tick-label="用户群"]').inner_text())

        # 访客通过首页轮播卡片进入「关于 → 联系我们」
        guest.evaluate("() => { const link = document.querySelector('#compactAnnouncement [data-tick-label=\"用户群\"] .h8-carousel-body-link'); if (link) link.click(); }")
        guest.wait_for_function("() => { const s = document.querySelector('[data-group-qr-slot]'); return s && s.textContent.includes('群二维码正在更新'); }")
        self.assertEqual(guest.locator('[data-group-qr-slot] img').count(), 0)

        # 2. 非总管理员（版主）进入概览，看不到换码卡片
        mod_page = self._new_page(user=self.moderator)
        mod_page.goto(self.live_server_url + "/manage")
        mod_page.wait_for_selector("#adminContent .admin-stats-grid")
        self.assertEqual(mod_page.locator("#groupQrAdminCard").count(), 0)

        # 3. 总管理员进入概览：本地预览 -> 快捷日期 -> 上传生效
        admin_page = self._new_page(user=self.super_admin)
        admin_page.goto(self.live_server_url + "/manage")
        admin_page.wait_for_selector("#groupQrAdminCard .gqr-status-empty")
        file_input = admin_page.locator('#groupQrAdminCard input[name="image"]')
        file_input.focus()
        self.assertTrue(file_input.evaluate("el => document.activeElement === el"))
        self.assertEqual(admin_page.locator("#groupQrAdminCard .gqr-file-name").inner_text(), "未选择图片")

        admin_page.set_input_files('#groupQrAdminCard input[name="image"]', str(self.sample_png))
        self.assertEqual(admin_page.locator("#groupQrAdminCard .gqr-file-name").inner_text(), "sample-qr.png")
        admin_page.wait_for_selector("#groupQrAdminCard .gqr-admin-preview-tag")
        self.assertEqual(admin_page.locator("#groupQrAdminCard .gqr-admin-preview-tag").inner_text(), "待上传预览")

        admin_page.click('#groupQrAdminCard [data-gqr-days="14"]')
        admin_page.click('#groupQrAdminCard button[type="submit"]')
        admin_page.wait_for_selector("#groupQrAdminCard .gqr-status-active")
        admin_page.wait_for_function("() => { const img = document.querySelector('#groupQrAdminCard .gqr-admin-preview img'); return img && img.complete && img.naturalWidth > 0; }")

        # 4. 暗色 + 窄屏（390px）+ reduced-motion + 键盘焦点检查
        mobile_dark = self._new_page(
            user=self.dark_admin, width=390, height=844, theme="dark", reduced_motion="reduce",
        )
        mobile_dark.goto(self.live_server_url + "/manage")
        mobile_dark.wait_for_selector("#groupQrAdminCard .gqr-status-active")
        self.assertEqual(mobile_dark.evaluate("() => document.documentElement.dataset.bnuTheme"), "dark")
        self.assertEqual(mobile_dark.locator(".admin-tabs").evaluate("el => getComputedStyle(el).flexWrap"), "nowrap")
        overflow = mobile_dark.evaluate("() => document.documentElement.scrollWidth > document.documentElement.clientWidth")
        self.assertFalse(overflow)
        mobile_dark.locator('#groupQrAdminCard button[type="submit"]').focus()
        focused = mobile_dark.evaluate("() => document.activeElement && document.activeElement.closest('#groupQrAdminCard') !== null")
        self.assertTrue(focused)

        # 5. 前台首页轮播与关于页即时展示有效二维码（分别覆盖访客跳转与登录用户切标签）
        guest_after = self._new_page()
        guest_after.goto(self.live_server_url + "/")
        guest_after.wait_for_selector('#compactAnnouncement .h8-carousel-qr')
        guest_after.wait_for_function("() => { const img = document.querySelector('#compactAnnouncement .h8-carousel-qr'); return img && img.complete && img.naturalWidth > 0; }")

        guest_after.evaluate("() => { const link = document.querySelector('#compactAnnouncement [data-tick-label=\"用户群\"] .h8-carousel-body-link'); if (link) link.click(); }")
        guest_after.wait_for_selector('[data-group-qr-slot] img.qr-thumb')
        guest_after.wait_for_function("() => { const img = document.querySelector('[data-group-qr-slot] img.qr-thumb'); return img && img.complete && img.naturalWidth > 0; }")

        mod_about = self._new_page(user=self.moderator)
        mod_about.goto(self.live_server_url + "/about")
        mod_about.wait_for_selector("#aboutSectionContent .about-section")
        mod_about.click('.about-tab[onclick*="contact"]')
        mod_about.wait_for_selector('[data-group-qr-slot] img.qr-thumb')

        # 6. 总管理员撤下二维码后，前台回到更新提示
        admin_clear = self._new_page(user=self.super_admin)
        admin_clear.goto(self.live_server_url + "/manage")
        admin_clear.wait_for_selector("#groupQrAdminCard .gqr-status-active")
        admin_clear.once("dialog", lambda dialog: dialog.accept())
        admin_clear.click("#groupQrAdminCard [data-gqr-clear]")
        admin_clear.wait_for_selector("#groupQrAdminCard .gqr-status-empty")

        guest_cleared = self._new_page()
        guest_cleared.goto(self.live_server_url + "/")
        guest_cleared.wait_for_selector('#compactAnnouncement [data-tick-label="用户群"]')
        self.assertEqual(guest_cleared.locator('#compactAnnouncement .h8-carousel-qr').count(), 0)
