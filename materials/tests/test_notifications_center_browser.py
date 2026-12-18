"""通知中心真实页面及 API 回归：BNU_BROWSER_TESTS=1 运行。"""
import importlib.util
import json
import os
from pathlib import Path
import unittest

from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from materials.models import Notification
from .helpers import AuthClient, _make_jwt, create_user


@unittest.skipUnless(os.environ.get('BNU_BROWSER_TESTS') == '1' and importlib.util.find_spec('playwright'),
                     '设置 BNU_BROWSER_TESTS=1 并安装 Playwright 后运行浏览器验收')
class NotificationCenterBrowserTest(StaticLiveServerTestCase):
    def setUp(self):
        from playwright.sync_api import sync_playwright
        self.user = create_user('209911900311')
        self.qa = Notification.objects.create(recipient=self.user, type='operation', title='问答互动', message='第一行\n第二行')
        self.review = Notification.objects.create(recipient=self.user, type='approved', title='资料审核完成', message='审核通过')
        self.system = Notification.objects.create(recipient=self.user, type='announcement', title='公告更新', message='公告内容', is_read=True)
        self.client_auth = AuthClient()
        self.client_auth.set_token(self.user)
        self.client_auth.post_json('/api/auth/tutorial/', {'action': 'dismiss_offer'})
        if self._testMethodName == 'test_all_types_drawer_and_keyboard':
            for index, kind in enumerate(Notification.Type.values):
                Notification.objects.create(recipient=self.user, type=kind, title='类型测试 %02d' % index, is_read=True)
        if self._testMethodName == 'test_delete_last_page_and_clear_empty_state':
            for index in range(18):
                Notification.objects.create(recipient=self.user, type='operation', title='分页测试 %02d' % index, is_read=True)
        self.pw = sync_playwright().start()
        self.addCleanup(self.pw.stop)
        self.browser = getattr(self.pw, os.environ.get('BNU_BROWSER_ENGINE', 'chromium')).launch()
        self.addCleanup(self.browser.close)
        self.context = self.browser.new_context(viewport={'width': 1280, 'height': 800}, reduced_motion='reduce')
        self.context.add_init_script('''(() => { const state = %s;
          sessionStorage.setItem('token', state.token);
          localStorage.setItem('bnusparks_user_id', String(state.uid)); })();''' % json.dumps({'uid': self.user.id, 'token': _make_jwt(self.user.id)}))
        self.page = self.context.new_page()
        self.page.set_default_timeout(10000)
        self.errors = []
        self.page.on('pageerror', lambda error: self.errors.append(str(error)))
        self.page.on('dialog', lambda dialog: dialog.accept())
        self.page.goto(self.live_server_url + '/notifications')
        self.page.wait_for_selector('#notifView.active .notif-tab')

    def tab(self, label):
        self.page.get_by_role('button', name=label, exact=True).click()
        self.page.wait_for_selector('.notif-tab.is-active:has-text("' + label + '")')

    def test_layout_filters_and_actions(self):
        from playwright.sync_api import expect
        for width, height in ((1280, 800), (2000, 800), (390, 844)):
            self.page.set_viewport_size({'width': width, 'height': height})
            for theme in ('warm', 'dark'):
                self.page.evaluate('(theme) => document.documentElement.dataset.bnuTheme = theme', theme)
                self.page.evaluate('() => new Promise(requestAnimationFrame)')
                self.assertEqual(self.page.evaluate('document.documentElement.scrollWidth - innerWidth'), 0)
                output = os.environ.get('BNU_BROWSER_SCREENSHOTS')
                if output:
                    Path(output).mkdir(parents=True, exist_ok=True)
                    self.page.screenshot(path=str(Path(output) / ('notifications-%s-%s.png' % (width, theme))))
                content = self.page.locator('#notifView').inner_text()
                for value in Notification.Type.values:
                    self.assertNotIn(value, content)
                self.assertEqual(self.page.locator('.notif-tab').count(), 5)
                nav = self.page.locator('#notifView .breadcrumb').bounding_box()
                title = self.page.locator('#notifView .notif-page-title').bounding_box()
                self.assertAlmostEqual(nav['x'], title['x'], delta=1)
                self.assertEqual(self.page.locator('.notif-msg-chev').first.evaluate('el => getComputedStyle(el).transitionDuration'), '0s')
        for label, expected in [('问答互动', '问答互动'), ('资料审核', '资料审核完成'), ('系统', '公告更新')]:
            self.tab(label)
            expect(self.page.locator('.notif-msg')).to_have_count(1)
            self.assertIn(expected, self.page.locator('.notif-msg-title').inner_text())
        self.tab('未读')
        expect(self.page.locator('.notif-msg')).to_have_count(2)
        item = self.page.locator('.notif-msg', has_text='问答互动')
        item.locator('.notif-msg-head').click()
        expect(item.locator('.notif-msg-body')).to_be_visible()
        expect(item).not_to_have_class('is-unread')
        self.assertEqual(self.page.locator('.notif-msg').count(), 2)
        title = item.locator('.notif-msg-title').bounding_box()
        body = item.locator('.notif-msg-full').bounding_box()
        self.assertAlmostEqual(title['x'], body['x'], delta=1)
        self.assertEqual(item.locator('.notif-msg-full').inner_text(), '第一行\n第二行')
        expect(self.page.locator('#notifFullCount')).to_contain_text('1 条未读')
        expect(self.page.locator('#notifBadge')).to_have_text('1')
        self.page.get_by_role('button', name='全部标为已读').click()
        expect(self.page.get_by_role('button', name='全部标为已读')).to_be_disabled()
        self.tab('全部')
        expect(self.page.locator('.notif-msg')).to_have_count(3)
        item = self.page.locator('.notif-msg', has_text='公告更新')
        item.locator('.notif-msg-head').click()
        item.get_by_role('button', name='删除该通知').click()
        expect(self.page.locator('.notif-msg')).to_have_count(2)
        expect(self.page.locator('#notifFullCount')).to_contain_text('共 2 条通知')
        self.assertEqual(self.errors, [])

    def test_all_types_drawer_and_keyboard(self):
        from playwright.sync_api import expect
        labels = ['审核通过', '审核驳回', '审核异议', '举报处理', '资料清理', '系统通知',
                  '系统公告', '待审核提醒', '举报处理', '举报处理', '举报处理', '举报处理',
                  '课程整理', '意见反馈']
        self.page.reload()
        self.page.wait_for_selector('#notifView.active .notif-msg')
        text = self.page.locator('#notifView').inner_text()
        for label in labels:
            self.assertIn(label, text)
        for kind in Notification.Type.values:
            self.assertNotIn(kind, text)
        head = self.page.locator('.notif-msg-head').first
        head.focus()
        self.page.keyboard.press('Enter')
        expect(head).to_have_attribute('aria-expanded', 'true')
        self.assertEqual(head.evaluate('el => getComputedStyle(el).outlineStyle'), 'solid')
        self.page.evaluate('toggleNotifDrawer(); showDrawerNotif()')
        self.page.wait_for_selector('#notifList .notif-item')
        self.assertEqual(self.page.locator('#notifDrawer .notif-footer').count(), 0)
        mark_box = self.page.locator('#notifDrawer .notif-mark-all-btn').bounding_box()
        clear_box = self.page.locator('#notifDrawer .notif-clear-btn').bounding_box()
        view_all = self.page.locator('#notifDrawerViewAll')
        view_box = view_all.bounding_box()
        self.assertIsNotNone(mark_box)
        self.assertIsNotNone(clear_box)
        self.assertIsNotNone(view_box)
        self.assertLess(clear_box['x'] - (mark_box['x'] + mark_box['width']), 20)
        self.assertGreater(view_box['x'], clear_box['x'] + clear_box['width'])
        self.assertAlmostEqual(mark_box['y'], view_box['y'], delta=6)
        drawer_text = self.page.locator('#notifDrawer').inner_text()
        for kind in Notification.Type.values:
            self.assertNotIn(kind, drawer_text)
        view_all.click()
        self.page.wait_for_selector('#notifView.active')
        self.assertEqual(self.errors, [])

    def test_delete_last_page_and_clear_empty_state(self):
        from playwright.sync_api import expect
        expect(self.page.locator('.notif-pager button', has_text='2')).to_be_visible()
        self.page.locator('.notif-pager button', has_text='2').click()
        expect(self.page.locator('.notif-msg')).to_have_count(1)
        self.page.locator('.notif-msg-head').click()
        self.page.get_by_role('button', name='删除该通知').click()
        expect(self.page.locator('.notif-msg')).to_have_count(20)
        expect(self.page.locator('#notifFullCount')).to_contain_text('共 20 条通知')
        self.page.get_by_role('button', name='清空通知').click()
        expect(self.page.locator('.notif-empty-state')).to_contain_text('这里暂时没有通知')
        expect(self.page.get_by_role('button', name='清空通知')).to_be_disabled()
        expect(self.page.get_by_role('button', name='全部标为已读')).to_be_disabled()
        self.tab('未读')
        expect(self.page.locator('.notif-empty-state')).to_contain_text('未读通知已全部处理')
        self.assertEqual(self.errors, [])
