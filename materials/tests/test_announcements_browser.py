"""Homepage announcement browser coverage; enable with BNU_BROWSER_TESTS=1."""
import importlib.util
import json
import os
import unittest

from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.core.cache import cache

from ..models import Announcement
from .helpers import create_user


@unittest.skipUnless(os.environ.get('BNU_BROWSER_TESTS') == '1' and importlib.util.find_spec('playwright'),
                     '设置 BNU_BROWSER_TESTS=1 并安装 Playwright 后运行浏览器验收')
class AnnouncementPopupBrowserTest(StaticLiveServerTestCase):
    def setUp(self):
        from playwright.sync_api import sync_playwright
        cache.clear()
        publisher = create_user('popup_publisher')
        self.announcement = Announcement.objects.create(
            publisher=publisher, title='测试公告', content='正文（https://example.com/?a=1&b=2）。',
            is_popup=True, popup_summary='摘要 <script>alert(1)</script>',
        )
        self.pw = sync_playwright().start()
        self.browser = getattr(self.pw, os.environ.get('BNU_BROWSER_ENGINE', 'chromium')).launch()
        self.context = None
        self.errors = []

    def tearDown(self):
        if self.context:
            self.context.close()
        self.browser.close()
        self.pw.stop()
        self.assertEqual(self.errors, [])

    def page(self, layout='compact', theme='warm', width=1280, height=900):
        self.context = self.browser.new_context(viewport={'width': width, 'height': height}, reduced_motion='reduce')
        appearance = json.dumps({'color_theme': theme, 'home_layout': layout, 'mobile_nav': 'burger'})
        self.context.add_init_script("localStorage.setItem('bnusparks_appearance_guest', %s);" % json.dumps(appearance))
        page = self.context.new_page()
        page.set_default_timeout(12000)
        page.route('**/api/auth/tutorial/**', lambda route: route.fulfill(json={'ok': True, 'data': {'eligible': False, 'claimed': False}}))
        page.on('pageerror', lambda err: self.errors.append(str(err)))
        return page

    def test_compact_navigation_and_back(self):
        page = self.page()
        requests = []
        page.on('request', lambda req: requests.append(req.url) if '/api/announcements/' in req.url else None)
        page.goto(self.live_server_url + '/')
        popup = page.locator('.announcement-popup-overlay')
        popup.wait_for()
        self.assertEqual(popup.locator('script').count(), 0)
        self.assertIn('<script>', popup.locator('.announcement-popup-body').inner_text())
        self.assertEqual(len(requests), 1)
        popup.get_by_role('button', name='查看完整公告').click()
        page.wait_for_url('**/announcements')
        page.locator('#announcement-' + str(self.announcement.id)).wait_for()
        self.assertEqual(page.locator('#announcement-' + str(self.announcement.id) + ' .ai-content a').count(), 1)
        self.assertEqual(
            page.locator('#announcement-' + str(self.announcement.id) + ' .ai-content a').get_attribute('href'),
            'https://example.com/?a=1&b=2',
        )
        page.go_back()
        page.wait_for_url(self.live_server_url + '/')
        self.assertEqual(page.locator('.announcement-popup-overlay').count(), 0)

    def test_mute_persists_across_reload(self):
        page = self.page()
        page.goto(self.live_server_url + '/')
        page.locator('.announcement-popup-overlay').wait_for()
        page.get_by_role('button', name='不再提醒').click()
        with page.expect_response(lambda response: '/api/announcements/' in response.url):
            page.reload()
        page.wait_for_function('() => window._bnusparksReady')
        page.wait_for_timeout(700)
        self.assertEqual(page.locator('.announcement-popup-overlay').count(), 0)
        self.assertEqual(page.evaluate("id => localStorage.getItem('bnusparks_popup_muted_' + id)", self.announcement.id), '1')

    def test_escape_and_session_dismissal(self):
        page = self.page(layout='loose')
        page.goto(self.live_server_url + '/')
        page.locator('.announcement-popup-overlay').wait_for()
        page.keyboard.press('Escape')
        page.locator('.announcement-popup-overlay').wait_for(state='detached')
        with page.expect_response(lambda response: '/api/announcements/' in response.url):
            page.reload()
        page.wait_for_function('() => window._bnusparksReady')
        page.wait_for_timeout(700)
        self.assertEqual(page.locator('.announcement-popup-overlay').count(), 0)
        self.assertEqual(page.evaluate("id => sessionStorage.getItem('bnusparks_popup_closed_' + id)", self.announcement.id), '1')

    def test_dark_mobile_no_overflow(self):
        page = self.page(theme='dark', width=390, height=844)
        page.goto(self.live_server_url + '/')
        page.locator('.announcement-popup-overlay').wait_for()
        self.assertEqual(page.evaluate('() => document.documentElement.dataset.bnuTheme'), 'dark')
        self.assertFalse(page.evaluate('() => document.documentElement.scrollWidth > document.documentElement.clientWidth'))
        self.assertFalse(page.locator('.announcement-popup').evaluate('(el) => el.scrollWidth > el.clientWidth'))
        self.assertEqual(page.locator('[role=dialog][aria-labelledby=announcementPopupTitle]').count(), 1)
