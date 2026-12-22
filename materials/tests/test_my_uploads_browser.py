"""我的上传及详情页的撤回、删除和恢复交互。"""
import importlib.util
import os
import shutil
import tempfile
import unittest
from pathlib import Path

from django.conf import settings
from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.test import override_settings

from .helpers import _make_jwt, create_course, create_material, create_user


@unittest.skipUnless(os.environ.get('BNU_BROWSER_TESTS') == '1' and importlib.util.find_spec('playwright'),
                     '设置 BNU_BROWSER_TESTS=1 并安装 Playwright 后运行浏览器验收')
class MyUploadsBrowserTest(StaticLiveServerTestCase):
    def setUp(self):
        from playwright.sync_api import sync_playwright
        self.media_dir = tempfile.mkdtemp(prefix='bnu-myuploads-browser-')
        self.addCleanup(shutil.rmtree, self.media_dir, True)
        media_override = override_settings(MEDIA_ROOT=self.media_dir)
        media_override.enable()
        self.addCleanup(media_override.disable)

        self.user = create_user('browser_upload_owner')
        self.course = create_course('BROWSER-UP', '浏览测试课程')
        self.pending = create_material(self.course, self.user, 'pending')
        self.pending.title = '待审核资料'
        self.pending.file_path = 'BROWSER-UP/pending.txt'
        self.pending.file_name = 'pending.txt'
        self.pending.save()
        self.approved = create_material(self.course, self.user, 'approved')
        self.approved.title = '已发布资料'
        self.approved.file_path = 'BROWSER-UP/approved.txt'
        self.approved.file_name = 'approved.txt'
        self.approved.save()
        for m in (self.pending, self.approved):
            path = Path(settings.MEDIA_ROOT) / m.file_path
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('hello')
        self.pw = sync_playwright().start()
        self.addCleanup(self.pw.stop)
        self.browser = self.pw.chromium.launch()
        self.addCleanup(self.browser.close)
        self.page = self.browser.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
        self.page.set_default_timeout(10000)
        self.errors = []
        self.page.on('pageerror', lambda err: self.errors.append(str(err)))
        self.page.add_init_script('sessionStorage.setItem("token", ' + repr(_make_jwt(self.user.id)) + ');')
        self.page.route('**/api/auth/tutorial/**', lambda route: route.fulfill(json={'ok': True, 'data': {'eligible': False}}))
        self.page.on('dialog', lambda dialog: dialog.accept())

    def test_delete_restore_and_detail_withdraw(self):
        page = self.page
        uploads_view = page.locator('#myUploadsView')
        page.goto(self.live_server_url + '/')
        page.wait_for_function('window._bnusparksReady === true && currentUser')
        page.evaluate("document.documentElement.dataset.bnuTheme = 'dark'; showMyUploadsPage('approved')")
        approved_item = uploads_view.locator('.pc-item').filter(has_text='已发布资料')
        approved_item.wait_for()
        delete = approved_item.get_by_role('button', name='删除', exact=True)
        delete.focus()
        self.assertTrue(delete.evaluate('(el) => el.matches(":focus-visible")'))
        delete.click()
        page.get_by_text('文件已删除，48 小时内可在「已删除」中撤销恢复').wait_for()
        page.evaluate("switchMyUploadsTab('deleted')")
        uploads_view.locator('.pc-item').filter(has_text='已发布资料').get_by_role('button', name='撤销删除').click()
        page.get_by_text('文件已恢复', exact=True).wait_for()
        page.evaluate("switchMyUploadsTab('pending')")
        pending_item = uploads_view.locator('.pc-item').filter(has_text='待审核资料')
        pending_item.wait_for()
        pending_item.click()
        page.wait_for_url('**/file/' + str(self.pending.id))
        page.locator('#fdTitle').get_by_text('审核中').wait_for()
        page.locator('#fdActions').get_by_role('button', name='撤回上传').click()
        page.get_by_text('已撤回上传', exact=True).wait_for()
        self.assertTrue(uploads_view.evaluate("el => el.classList.contains('active')"))
        self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'), page.evaluate('document.documentElement.clientWidth'))
        # 桌面端与浅色主题：验证删除最后一份已发布资料后仍可切到「已删除」恢复
        page.set_viewport_size({'width': 1280, 'height': 800})
        page.evaluate("document.documentElement.dataset.bnuTheme = 'warm'; showMyUploadsPage('approved')")
        approved_item.wait_for()
        approved_item.get_by_role('button', name='删除', exact=True).click()
        page.get_by_text('文件已删除，48 小时内可在「已删除」中撤销恢复').wait_for()
        page.evaluate("switchMyUploadsTab('deleted')")
        uploads_view.locator('.pc-item').filter(has_text='已发布资料').get_by_role('button', name='撤销删除').wait_for()
        self.assertEqual(self.errors, [])
