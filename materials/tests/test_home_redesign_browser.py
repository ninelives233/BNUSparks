"""首页游客/登录切换、课表和窄屏排版的浏览器回归。"""
import importlib.util
import os
import unittest

from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.core.cache import cache

from materials.models import UserTimetable
from .helpers import _make_jwt, create_category, create_college, create_course, create_material, create_user


@unittest.skipUnless(os.environ.get('BNU_BROWSER_TESTS') == '1' and importlib.util.find_spec('playwright'),
                     '设置 BNU_BROWSER_TESTS=1 并安装 Playwright 后运行浏览器验收')
class HomeRedesignBrowserTest(StaticLiveServerTestCase):
    def setUp(self):
        from playwright.sync_api import sync_playwright
        cache.clear()
        self.user = create_user('home_redesign_user', first_name='首页上传者')
        college = create_college('首页测试学院', 'home-redesign')
        self.course = create_course('HOME101', '首页测试课程', college=college, course_type='major')
        root = create_category('专业课')
        college_node = create_category('首页测试学院', parent=root)
        create_category(self.course.name, parent=college_node, course=self.course)
        create_material(self.course, self.user, review_status='approved')
        if self._testMethodName == 'test_desktop_course_stacks_spread_without_height_shift':
            courses = [self.course] + [
                create_course('HOME10' + str(index + 1), '课程 ' + str(index), college=college, course_type='major')
                for index in range(1, 6)
            ]
            UserTimetable.objects.create(user=self.user, data={'courses': [{'code': course.code, 'name': course.name} for course in courses]})
        elif self._testMethodName == 'test_mobile_course_stack_tap_spreads_then_opens':
            other = create_course('HOME102', '第二门课程', college=college, course_type='major')
            UserTimetable.objects.create(user=self.user, data={'courses': [{'code': course.code, 'name': course.name} for course in (self.course, other)]})
        else:
            UserTimetable.objects.create(user=self.user, data={'courses': [{'code': self.course.code, 'name': self.course.name}]})
        if self._testMethodName == 'test_guest_stack_swipe_and_cycle':
            for index in range(2, 4):
                extra = create_course('HOME10' + str(index), '游客课程 ' + str(index), college=college, course_type='major')
                create_material(extra, self.user, review_status='approved')
        self.no_tt_user = create_user('no_timetable_user')
        self.pw = sync_playwright().start()
        self.addCleanup(self.pw.stop)
        self.browser = getattr(self.pw, os.environ.get('BNU_BROWSER_ENGINE', 'chromium')).launch()
        self.addCleanup(self.browser.close)
        self.context = self.browser.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
        self.addCleanup(self.context.close)
        self.page = self.context.new_page()
        self.page.set_default_timeout(10000)
        self.errors = []
        self.page.on('pageerror', lambda error: self.errors.append(str(error)))
        self.page.route('**/api/auth/tutorial/**', lambda route: route.fulfill(json={'ok': True, 'data': {'eligible': False}}))
        self.addCleanup(lambda: self.assertEqual(self.errors, []))

    def test_guest_tabs_and_auth_switch_preserve_single_announcement(self):
        page = self.page
        page.goto(self.live_server_url + '/')
        page.wait_for_function('window._bnusparksReady === true')
        page.wait_for_selector('#guestRailSlot #compactAnnouncement [data-tick-label="用户群"]')
        page.wait_for_function('() => document.querySelector("#guestCatalogStack")?.innerText.includes("HOME101")')
        self.assertIn('首页测试课程', page.locator('#guestCatalogStack').inner_text())
        self.assertIn('首页测试课程', page.locator('#guestHotCourses').inner_text())
        page.wait_for_selector('#guestMaterials .guest-material small')
        self.assertIn('首页上传者', page.locator('#guestMaterials .guest-material small').first.inner_text())
        self.assertEqual(page.locator('#compactAnnouncement').count(), 1)
        page.click('[data-guest-sort="recent_uploads"]')
        self.assertEqual(page.locator('[data-guest-sort="recent_uploads"]').get_attribute('aria-selected'), 'true')
        page.click('[data-guest-sort="top_trending"]')
        self.assertEqual(page.locator('[data-guest-sort="top_trending"]').get_attribute('aria-selected'), 'true')
        self.assertGreater(page.locator('#guestMaterials .guest-material').count(), 0)
        self.assertFalse(page.locator('#loginModal').is_visible())
        page.click('#guestHotCourses [data-guest-course="0"]')
        page.wait_for_selector('#loginModal', state='visible')
        token = _make_jwt(self.user.id)
        page.evaluate('''([token, id]) => {
          sessionStorage.setItem('token', token);
          setAuthenticatedUser({id, username:'home_redesign_user', nickname:'首页用户', role:'user'});
        }''', [token, self.user.id])
        page.wait_for_selector('#explorerView.active')
        page.evaluate('closeAuthModal(); showHome();')
        page.wait_for_selector('#homeView.active')
        page.wait_for_selector('#userRailSlot #compactAnnouncement [data-tick-label="用户群"]')
        page.wait_for_selector('#homeCourseGrid [data-home-course]')
        self.assertEqual(page.locator('#compactAnnouncement').count(), 1)
        self.assertIn('HOME101', page.locator('#homeCourseGrid').inner_text())
        page.evaluate('clearAuthToken(); setAuthenticatedUser(null)')
        page.wait_for_selector('#guestRailSlot #compactAnnouncement [data-tick-label="用户群"]')
        self.assertEqual(page.locator('#compactAnnouncement').count(), 1)

    def test_guest_auth_modals_fit_mobile_viewport(self):
        page = self.page
        for theme in ('warm', 'cool', 'dark'):
            for action, modal, close in (
                ('showLogin()', '#loginModal', 'closeAuthModal()'),
                ('showRegister()', '#registerModal', 'closeAuthModal()'),
                ('showForgotPassword()', '#forgotPwdModal', 'closeForgotPwdModal()'),
            ):
                with self.subTest(theme=theme, modal=modal):
                    page.goto(self.live_server_url + '/')
                    page.wait_for_function('window._bnusparksReady === true')
                    page.wait_for_function('() => document.querySelector("#guestCatalogStack")?.innerText.includes("HOME101")')
                    page.evaluate('(theme) => document.documentElement.dataset.bnuTheme = theme', theme)
                    page.evaluate('showLoginModal()')
                    page.evaluate(action)
                    page.wait_for_selector(modal, state='visible')
                    geometry = page.evaluate('''selector => {
                      const modal = document.querySelector(selector);
                      const card = modal.querySelector('.modal-card');
                      const bounds = card.getBoundingClientRect();
                      const controls = [...modal.querySelectorAll('.mf-email-wrap, .mf-ident-row, .mf-ident-row select')]
                        .filter(el => el.getClientRects().length).map(el => {
                          const rect = el.getBoundingClientRect();
                          return {left: rect.left, right: rect.right, scroll: el.scrollWidth, width: el.clientWidth};
                        });
                      return {scroll: document.documentElement.scrollWidth, width: innerWidth,
                        left: bounds.left, right: bounds.right, controls};
                    }''', modal)
                    self.assertEqual(geometry['scroll'], geometry['width'])
                    self.assertGreaterEqual(geometry['left'], 0)
                    self.assertLessEqual(geometry['right'], geometry['width'])
                    for control in geometry['controls']:
                        self.assertGreaterEqual(control['left'], geometry['left'])
                        self.assertLessEqual(control['right'], geometry['right'])
                        self.assertLessEqual(control['scroll'], control['width'])
                    page.evaluate(close)
                    self.assertEqual(page.evaluate('document.documentElement.scrollWidth'), page.evaluate('innerWidth'))

    def test_mobile_summary_and_course_navigation_in_each_theme(self):
        page = self.page
        page.add_init_script('sessionStorage.setItem("token", ' + repr(_make_jwt(self.user.id)) + ');')
        page.goto(self.live_server_url + '/')
        page.wait_for_function('window._bnusparksReady === true && currentUser')
        page.wait_for_selector('#homeCourseGrid [data-home-course]')
        for theme in ('warm', 'cool', 'dark'):
            page.evaluate('(theme) => document.documentElement.dataset.bnuTheme = theme', theme)
            geometry = page.evaluate('''() => {
              const summary = document.querySelector('.home-summary');
              const parts = [...summary.children].map(el => el.getBoundingClientRect());
              const campus = document.querySelector('.compact-campus-block').getBoundingClientRect();
              const feed = document.querySelector('.h8-recommend').getBoundingClientRect();
              const shelf = document.querySelector('.home-shelf').getBoundingClientRect();
              const notice = document.querySelector('.compact-announcement-block').getBoundingClientRect();
              const title = document.querySelector('#compactHomeTitle').getBoundingClientRect();
              const actions = document.querySelector('.h8-actions').getBoundingClientRect();
              const summaryRect = summary.getBoundingClientRect();
              return {scroll:document.documentElement.scrollWidth, width:document.documentElement.clientWidth,
                summaryScroll:summary.scrollWidth, summaryWidth:summary.clientWidth,
                overlap:parts.some((a,i) => parts.slice(i+1).some(b => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)),
                campusTop:campus.top, feedTop:feed.top, shelfTop:shelf.top, noticeTop:notice.top,
                headerFits: title.left >= 0 && actions.right <= innerWidth && summaryRect.right <= innerWidth,
                headerOverlap: title.right > actions.left && title.left < actions.right && title.top < actions.bottom && title.bottom > actions.top || summaryRect.top < Math.max(title.bottom, actions.bottom)};
            }''')
            self.assertLessEqual(geometry['scroll'], geometry['width'])
            self.assertLessEqual(geometry['summaryScroll'], geometry['summaryWidth'])
            self.assertFalse(geometry['overlap'])
            self.assertTrue(geometry['headerFits'])
            self.assertFalse(geometry['headerOverlap'])
            self.assertLess(geometry['campusTop'], geometry['feedTop'])
            self.assertLess(geometry['feedTop'], geometry['shelfTop'])
            self.assertLess(geometry['shelfTop'], geometry['noticeTop'])
        page.locator('#homeCourseGrid [data-home-course]').focus()
        page.keyboard.press('Enter')
        page.wait_for_selector('#explorerView.active')

    def test_material_ledger_and_carousel_controls(self):
        page = self.page
        page.add_init_script('sessionStorage.setItem("token", ' + repr(_make_jwt(self.user.id)) + ');')
        page.goto(self.live_server_url + '/')
        page.wait_for_function('window._bnusparksReady === true && currentUser')
        page.wait_for_selector('#compactRecommendations .home-material')
        page.wait_for_selector('#compactDiscoveryList .home-material', state='attached')
        self.assertIn('首页上传者', page.locator('#compactRecommendations .home-material small').first.inner_text())
        self.assertIn('首页上传者', page.locator('#compactDiscoveryList .home-material small').first.text_content())
        self.assertEqual(page.locator('#compactRecommendations .home-material .bnu-file-mark').count(), 1)
        self.assertTrue(page.locator('#compactRecommendations [data-favorite-id]').first.is_visible())
        self.assertTrue(page.locator('#compactRecommendations [data-download-id]').first.is_visible())
        self.assertIn('bnu-tone-amber', page.locator('#homeCourseGrid [data-home-course]').first.get_attribute('class'))
        course_font = page.locator('#homeCourseGrid .hc-index-body strong').first.evaluate('el => getComputedStyle(el).fontFamily')
        self.assertNotIn('BNU Serif', course_font)
        counter = page.locator('#compactAnnouncement .h8-carousel-counter')
        before = counter.inner_text()
        page.locator('#compactAnnouncement [data-carousel-step="1"]').click()
        self.assertNotEqual(counter.inner_text(), before)
        self.assertEqual(page.evaluate("bnuFileMarkHtml('report.DOCX').includes('data-type=\"DOC\"')"), True)
        self.assertEqual(page.evaluate("bnuFileMarkHtml('x\" onmouseover=\"x').includes('onmouseover')"), False)

    def test_mobile_feed_tabs_and_desktop_resize(self):
        page = self.page
        page.add_init_script('sessionStorage.setItem("token", ' + repr(_make_jwt(self.user.id)) + ');')
        page.goto(self.live_server_url + '/')
        page.wait_for_function('window._bnusparksReady === true && currentUser')
        page.wait_for_selector('#compactRecommendations .home-material')
        page.wait_for_selector('#compactFeedFavoriteList .home-material', state='attached')
        for kind, panel, href, note in (
            ('recommend', 'compactRecommendations', '/recommendations', '结合你的在修课程与近期浏览推荐'),
            ('recent', 'compactRecentList', '/recent', '全站已审核资料 · 按上传日期'),
            ('download', 'compactFeedDownloadList', '/rankings', '按累计下载量排序'),
            ('favorite', 'compactFeedFavoriteList', '/rankings', '按累计收藏量排序'),
            ('trending', 'compactFeedTrendingList', '/rankings?type=trending', '按近期热度排序'),
        ):
            with self.subTest(kind=kind):
                page.locator('#compactFeedTab-' + kind).click()
                self.assertEqual(page.locator('#compactFeedTab-' + kind).get_attribute('aria-selected'), 'true')
                self.assertTrue(page.locator('#' + panel).is_visible())
                subtitle = page.locator('#' + panel + ' .home-material small').first.inner_text()
                self.assertIn('首页上传者', subtitle)
                self.assertLessEqual(len(subtitle.split(' · ')), 3)
                self.assertIn('次收藏' if kind == 'favorite' else '次下载', subtitle)
                self.assertEqual(page.locator('#compactFeedMore').get_attribute('href'), href)
                self.assertEqual(page.locator('#compactFeedNote').text_content(), note)
                if kind in ('download', 'favorite', 'trending'):
                    self.assertEqual(page.locator('#compactFeedMore').get_attribute('data-ranking-type'), kind)
                    self.assertGreater(page.locator('#' + panel + ' .home-material').count(), 0)
                    page.locator('#compactFeedMore').click()
                    page.wait_for_selector('#rankingsView.active')
                    self.assertEqual(page.locator('#rankingsModeTabs [data-ranking-type="' + kind + '"]').get_attribute('aria-selected'), 'true')
                    page.evaluate('showHome()')
                    page.wait_for_selector('#homeView.active')
        page.set_viewport_size({'width': 1280, 'height': 840})
        self.assertEqual(page.locator('#compactFeedTab-recommend').get_attribute('aria-selected'), 'true')
        self.assertTrue(page.locator('#compactRecommendations').is_visible())

    def test_desktop_trending_tab_links_to_full_ranking(self):
        page = self.page
        page.set_viewport_size({'width': 1280, 'height': 840})
        page.add_init_script('sessionStorage.setItem("token", ' + repr(_make_jwt(self.user.id)) + ');')
        page.goto(self.live_server_url + '/')
        page.wait_for_function('window._bnusparksReady === true && currentUser')
        page.wait_for_selector('#compactHotList .home-material')
        page.locator('[data-hot="trending"]').click()
        self.assertEqual(page.locator('[data-hot="trending"]').get_attribute('aria-selected'), 'true')
        self.assertGreater(page.locator('#compactHotList .home-material').count(), 0)
        self.assertEqual(page.locator('#compactHotMore').get_attribute('href'), '/rankings?type=trending')
        page.locator('#compactHotMore').click()
        page.wait_for_url('**/rankings?type=trending')
        self.assertTrue(page.locator('#rankingsTrendingControls').is_visible())

    def test_desktop_course_stacks_spread_without_height_shift(self):
        page = self.page
        page.set_viewport_size({'width': 1280, 'height': 840})
        page.add_init_script('sessionStorage.setItem("token", ' + repr(_make_jwt(self.user.id)) + ');')
        page.goto(self.live_server_url + '/')
        page.wait_for_function('window._bnusparksReady === true && currentUser')
        page.wait_for_selector('#homeCourseGrid [data-home-course="5"]', state='attached')
        self.assertEqual(page.locator('#homeCourseGrid .course-stack-group').count(), 3)
        shelf = page.locator('#compactHomeLayout .home-shelf')
        before = shelf.bounding_box()['height']
        self.assertFalse(page.locator('#compactHomeLayout .course-stack-toggle').is_visible())
        first_group = page.locator('#homeCourseGrid .course-stack-group').nth(0)
        second_group = page.locator('#homeCourseGrid .course-stack-group').nth(1)
        resting_w = first_group.bounding_box()['width']
        first_group.hover()
        page.wait_for_selector('#homeCourseGrid.has-active-stack')
        self.assertTrue(first_group.evaluate('(el) => el.classList.contains("is-active-stack")'))
        self.assertFalse(second_group.evaluate('(el) => el.classList.contains("is-active-stack")'))
        self.assertLessEqual(abs(shelf.bounding_box()['height'] - before), 2)
        spread_w = page.locator('#homeCourseGrid [data-home-course="0"]').bounding_box()['width']
        self.assertLessEqual(abs(spread_w - resting_w), 2)
        second_card_of_group0 = page.locator('#homeCourseGrid [data-home-course="3"]')
        second_card_of_group0.hover()
        page.wait_for_timeout(180)
        self.assertTrue(first_group.evaluate('(el) => el.classList.contains("is-active-stack")'))
        page.evaluate('document.querySelector("#homeCourseGrid").scrollLeft = document.querySelector("#homeCourseGrid").scrollWidth')
        second_group.hover()
        page.wait_for_function('document.querySelectorAll("#homeCourseGrid .course-stack-group")[1].classList.contains("is-active-stack")')
        self.assertTrue(first_group.evaluate('(el) => el.classList.contains("is-active-stack")'))
        self.assertTrue(second_group.evaluate('(el) => el.classList.contains("is-active-stack")'))
        page.mouse.move(0, 0)
        page.wait_for_function('!document.querySelector("#homeCourseGrid").classList.contains("has-active-stack")')
        self.assertLessEqual(abs(shelf.bounding_box()['height'] - before), 2)
        page.locator('#homeCourseGrid [data-home-course="0"]').focus()
        page.wait_for_selector('#homeCourseGrid.has-active-stack')
        page.locator('#homeCourseGrid [data-home-course="0"]').click()
        page.wait_for_selector('#explorerView.active')

    def test_mobile_course_stack_tap_spreads_then_opens(self):
        page = self.page
        page.add_init_script('sessionStorage.setItem("token", ' + repr(_make_jwt(self.user.id)) + ');')
        page.goto(self.live_server_url + '/')
        page.wait_for_function('window._bnusparksReady === true && currentUser')
        page.wait_for_selector('#homeCourseGrid [data-home-course="0"]')
        shelf = page.locator('#compactHomeLayout .home-shelf')
        before = shelf.bounding_box()['height']
        page.locator('#homeCourseGrid [data-home-course="0"]').click()
        self.assertTrue(page.locator('#homeCourseGrid').evaluate('(el) => el.classList.contains("is-spread")'))
        self.assertLessEqual(abs(shelf.bounding_box()['height'] - before), 2)
        page.locator('#homeCourseGrid [data-home-course="0"]').click()
        page.wait_for_selector('#explorerView.active')

    def test_missing_timetable_non_personalized_defaults_to_recent_uploads(self):
        token = _make_jwt(self.no_tt_user.id)
        page = self.page
        page.set_viewport_size({'width': 1280, 'height': 840})
        page.add_init_script('sessionStorage.setItem("token", ' + repr(token) + ');')
        page.goto(self.live_server_url + '/')
        page.wait_for_function('window._bnusparksReady === true && currentUser')
        page.wait_for_selector('#compactRecentList .home-material')
        self.assertEqual(page.locator('#compactFeedTab-recent').get_attribute('aria-selected'), 'true')
        self.assertEqual(page.locator('#compactFeedTab-recommend').get_attribute('aria-selected'), 'false')
        self.assertTrue(page.locator('#compactRecentList').is_visible())
        self.assertFalse(page.locator('#compactRecommendations').is_visible())
        self.assertEqual(page.locator('#compactFeedMore').get_attribute('href'), '/recent')
        page.click('#compactFeedTab-recommend')
        self.assertEqual(page.locator('#compactFeedTab-recommend').get_attribute('aria-selected'), 'true')
        self.assertTrue(page.locator('#compactRecommendations').is_visible())

    def test_guest_stack_swipe_and_cycle(self):
        page = self.page
        page.set_viewport_size({'width': 1280, 'height': 840})
        page.goto(self.live_server_url + '/')
        page.wait_for_function('window._bnusparksReady === true')
        page.wait_for_selector('#guestCatalogStack .index-card[data-stack-pos="2"]')
        self.assertFalse(page.locator('#guestCatalogStack .guest-stack-controls').is_visible())
        page.locator('#guestCatalogStack .index-card[data-stack-pos="0"]').click()
        page.wait_for_function('document.getElementById("loginModal").style.display === "flex"')
        page.locator('#loginModal .modal-close').click()
        page.set_viewport_size({'width': 390, 'height': 844})
        page.wait_for_selector('#guestCatalogStack [data-guest-stack-step="1"]')
        first_front = page.locator('#guestCatalogStack .index-card[data-stack-pos="0"]').get_attribute('data-guest-stack-idx')
        page.locator('[data-guest-stack-step="1"]').click()
        second_front = page.locator('#guestCatalogStack .index-card[data-stack-pos="0"]').get_attribute('data-guest-stack-idx')
        self.assertNotEqual(first_front, second_front)
        self.assertEqual(page.locator('#guestCatalogStack .index-card[data-stack-pos="2"]').get_attribute('data-guest-stack-idx'), first_front)
        self.assertEqual(page.locator('#guestCatalogStack .guest-stack-pos').inner_text(), '2')
