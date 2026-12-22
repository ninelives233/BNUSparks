"""注册表单选择珠海校区学院与专业时自动弹出珠海站点提示的浏览器回归。"""
import importlib.util
import os
import unittest
from io import StringIO

from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.core.cache import cache
from django.core.management import call_command

from ..models import College, CourseCategory


@unittest.skipUnless(
    os.environ.get("BNU_BROWSER_TESTS") == "1" and importlib.util.find_spec("playwright"),
    "设置 BNU_BROWSER_TESTS=1 并安装 Playwright 后运行浏览器验收",
)
class RegisterZhuhaiNoticeBrowserTest(StaticLiveServerTestCase):
    def setUp(self):
        from playwright.sync_api import sync_playwright

        cache.clear()
        College.objects.get_or_create(name="文学院", defaults={"slug": "lit", "campus": College.Campus.BEIJING})
        root, _ = CourseCategory.objects.get_or_create(name="专业课")
        col, _ = CourseCategory.objects.get_or_create(name="文学院", parent=root)
        maj, _ = CourseCategory.objects.get_or_create(name="汉语言文学", parent=col)
        CourseCategory.objects.get_or_create(name="现代汉语", parent=maj)
        call_command("seed_majors", "--apply", stdout=StringIO())

        self.pw = sync_playwright().start()
        self.addCleanup(self.pw.stop)
        self.browser = getattr(self.pw, os.environ.get("BNU_BROWSER_ENGINE", "chromium")).launch()
        self.addCleanup(self.browser.close)

    def _open_register(self, *, viewport=None, dark=False):
        context = self.browser.new_context(viewport=viewport or {"width": 1280, "height": 800})
        self.addCleanup(context.close)
        page = context.new_page()
        if dark:
            page.add_init_script("localStorage.setItem('bnusparks_theme', 'dark');")
        page.goto(self.live_server_url + "/")
        page.wait_for_function("window._bnusparksReady === true")
        page.evaluate("showRegister()")
        page.locator("#regCollege option[value='文理学院']").wait_for(state="attached")
        return page

    def test_zhuhai_college_and_major_triggers_notice_and_keyboard_escape(self):
        page = self._open_register()

        # 1. 北京学院 + 同名专业不弹窗
        page.locator("#regEducation").select_option("本科")
        page.locator("#regCollege").select_option("文学院")
        page.locator("#regMajor option[value='汉语言文学']").wait_for(state="attached")
        page.locator("#regMajor").select_option("汉语言文学")
        self.assertEqual(page.locator("#zhuhaiSiteModal").evaluate("el => el.style.display"), "none")

        # 2. 切换为珠海学院但尚未选专业时不弹窗
        page.locator("#regCollege").select_option("文理学院")
        page.locator("#regMajor option[value='汉语言文学']").wait_for(state="attached")
        self.assertEqual(page.locator("#regMajor").input_value(), "")
        self.assertEqual(page.locator("#zhuhaiSiteModal").evaluate("el => el.style.display"), "none")

        # 3. 选择专业后自动弹出提示，文案与链接精确匹配
        page.locator("#regMajor").select_option("汉语言文学")
        notice = page.locator("#zhuhaiSiteModal")
        notice.wait_for(state="visible")
        desc = page.locator("#zhuhaiSiteModalDesc")
        self.assertEqual(desc.inner_text().strip(), "珠海站点为zh.bnusparks.cn，正在建设中，请多支持。")
        self.assertEqual(
            desc.locator("a").get_attribute("href"),
            "https://zh.bnusparks.cn",
        )

        # 4. Escape 只关闭提示弹窗，保留注册窗并把焦点还原回 #regMajor
        page.wait_for_function("_activeDialog && _activeDialog.id === 'zhuhaiSiteModal'")
        page.keyboard.press("Escape")
        notice.wait_for(state="hidden")
        self.assertEqual(page.locator("#registerModal").evaluate("el => el.style.display"), "flex")
        page.wait_for_function("document.activeElement && document.activeElement.id === 'regMajor'")

        # 5. 同在珠海内更换专业不重复打扰
        page.locator("#regMajor").select_option("心理学")
        self.assertEqual(notice.evaluate("el => el.style.display"), "none")

        # 6. 切回北京再切回珠海（含硕士层次）后再次提示
        page.locator("#regEducation").select_option("硕士")
        page.locator("#regCollege option[value='未来教育学院']").wait_for(state="attached")
        page.locator("#regCollege").select_option("未来教育学院")
        page.locator("#regMajor option[value='教育学']").wait_for(state="attached")
        page.locator("#regMajor").select_option("教育学")
        notice.wait_for(state="visible")

    def test_zhuhai_notice_narrow_dark_layout_has_no_overflow(self):
        page = self._open_register(viewport={"width": 390, "height": 844}, dark=True)
        page.locator("#regEducation").select_option("本科")
        page.locator("#regCollege").select_option("湾区国际商学院")
        page.locator("#regMajor option[value='金融科技']").wait_for(state="attached")
        page.locator("#regMajor").select_option("金融科技")

        notice = page.locator("#zhuhaiSiteModal")
        notice.wait_for(state="visible")
        box = page.locator("#zhuhaiSiteModal .zhuhai-notice-card").bounding_box()
        self.assertIsNotNone(box)
        self.assertGreaterEqual(box["x"], 0)
        self.assertLessEqual(box["x"] + box["width"], 390)

        page.locator("#zhuhaiSiteModal .zhuhai-notice-confirm").click()
        notice.wait_for(state="hidden")
        self.assertEqual(page.locator("#loginModal").evaluate("el => el.style.display"), "none")
