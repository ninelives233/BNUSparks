"""排行榜和最近上传的资料必须跳向被点击的文件。"""
import importlib.util
import os
import unittest
from datetime import timedelta

from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.core.cache import cache
from django.utils import timezone

from materials.models import DownloadRecord, Favorite, Material

from .helpers import _make_jwt, create_category, create_college, create_course, create_user


@unittest.skipUnless(os.environ.get('BNU_BROWSER_TESTS') == '1' and importlib.util.find_spec('playwright'),
                     '设置 BNU_BROWSER_TESTS=1 并安装 Playwright 后运行浏览器验收')
class RankingsNavigationBrowserTest(StaticLiveServerTestCase):
    def setUp(self):
        from playwright.sync_api import sync_playwright

        cache.clear()
        self.user = create_user('2099ranking_nav', first_name='榜单上传者')
        self.undergrad_user = create_user('2099ranking_undergrad')
        self.fallback_user = create_user('2099ranking_fallback')
        self.fallback_user.profile.identity_education = '硕士'
        self.fallback_user.profile.identity_college = '法学院'
        self.fallback_user.profile.identity_major = '法学'
        self.fallback_user.profile.save()
        self.user.profile.identity_education = '硕士'
        self.user.profile.identity_college = '测试学院'
        self.user.profile.save()
        college = create_college('测试学院', 'ranking-nav')
        root = create_category('专业课')
        college_node = create_category('测试学院', parent=root)
        undergrad = create_category('本科专业', parent=college_node)
        master = create_category('硕士', parent=college_node)
        master.education_level = '硕士'
        master.save()
        self.grad_major = create_category('研究生专业', parent=master)
        law = create_college('法学院', 'ranking-nav-law')
        law_cat = create_category('法学院', parent=root)
        law_major = create_category('法学', parent=law_cat)
        if self._testMethodName == 'test_graduate_bottom_peek_undergrad_and_public_course_labels':
            law_grad = create_category('法律', parent=law_cat)
            law_grad.education_level = '硕士'
            law_grad.save()
        law_course = create_course('RANKLAW', '法学课程', college=law)
        create_category(law_course.name, parent=law_major, course=law_course)
        if self._testMethodName == 'test_graduate_bottom_peek_undergrad_and_public_course_labels':
            gen_root = create_category('通识课')
            create_category('大学外语类', parent=gen_root)
            grad_gen = create_category('思想政治理论课', parent=gen_root)
            grad_gen.education_level = '研究生'
            grad_gen.save()
            grad_gen2 = create_category('外语', parent=gen_root)
            grad_gen2.education_level = '研究生'
            grad_gen2.save()
        self.files = []
        for i in range(2):
            course = create_course('RANKNAV' + str(i), '本科课程' + str(i), college=college)
            create_category(course.name, parent=undergrad, course=course)
            material = Material.objects.create(course=course, uploader=self.user, title='排行资料' + str(i),
                file_name='test.pdf', file_path='test.pdf', file_size=1024, review_status='approved',
                is_approved=True, download_count=10 + i)
            self.files.append(material)
        self.files.append(Material.objects.create(
            course=self.files[0].course, uploader=self.user, title='同课另一份资料',
            file_name='another.pdf', file_path='another.pdf', file_size=1024,
            review_status='approved', is_approved=True, download_count=20))
        Favorite.objects.create(user=self.undergrad_user, material=self.files[1])
        if self._testMethodName == 'test_trending_controls_urls_and_mobile_geometry':
            other = create_user('trending_browser_other')
            for user in (self.undergrad_user, other):
                DownloadRecord.objects.create(user=user, material=self.files[0], activity_type='download')
                DownloadRecord.objects.create(user=user, material=self.files[1], activity_type='preview')
            old = DownloadRecord.objects.create(user=other, material=self.files[1], activity_type='download')
            DownloadRecord.objects.filter(id=old.id).update(created_at=timezone.now() - timedelta(days=12))
        token = _make_jwt(self.user.id)
        self.pw = sync_playwright().start()
        self.addCleanup(self.pw.stop)
        self.browser = getattr(self.pw, os.environ.get('BNU_BROWSER_ENGINE', 'chromium')).launch()
        self.addCleanup(self.browser.close)
        self.context = self.browser.new_context(viewport={'width': 1280, 'height': 800})
        self.page = self.context.new_page()
        self.page.set_default_timeout(10000)
        self.page.add_init_script('sessionStorage.setItem("token", ' + repr(token) + ');')
        self.page.route('**/api/auth/tutorial/**', lambda route: route.fulfill(json={'ok': True, 'data': {'eligible': False}}))

    def test_graduate_opens_actual_material_from_rankings_and_recent(self):
        self.page.goto(self.live_server_url + '/rankings')
        self.page.wait_for_function('window._bnusparksReady === true && currentUser')
        self.page.wait_for_selector('#rankingsContent .rankings-item')
        self.assertIn('榜单上传者', self.page.locator('#rankingsContent .ri-meta').first.inner_text())
        for material in self.files:
            self.page.locator('#rankingsContent .rankings-item').filter(has=self.page.get_by_text(material.title, exact=True)).click()
            self.page.wait_for_url('**/file/' + str(material.id))
            self.page.wait_for_function('(title) => document.querySelector("#fdTitle").textContent.includes(title)', arg=material.title)
            self.page.go_back()
            self.page.wait_for_url('**/rankings')
            self.page.wait_for_selector('#rankingsContent .rankings-item')
        self.page.evaluate('showRecentAll()')
        self.page.wait_for_selector('#recentAllContent .ranking-paper .rankings-item')
        recent_row = self.page.locator('#recentAllContent .ranking-paper .rankings-item', has_text=self.files[0].title)
        self.assertEqual(recent_row.locator('.bnu-file-mark').count(), 1)
        self.assertEqual(recent_row.locator('.ri-stat small').inner_text(), '次下载')
        self.assertIn('榜单上传者', recent_row.locator('.ri-meta').inner_text())
        self.assertEqual(recent_row.evaluate("el => getComputedStyle(el).borderRadius"), '0px')
        recent_row.click()
        self.page.wait_for_url('**/file/' + str(self.files[0].id))
        self.page.wait_for_function('(title) => document.querySelector("#fdTitle").textContent.includes(title)', arg=self.files[0].title)

    def test_trending_controls_urls_and_mobile_geometry(self):
        page = self.page
        page.set_viewport_size({'width': 390, 'height': 844})
        page.emulate_media(reduced_motion='reduce', color_scheme='dark')
        page.goto(self.live_server_url + '/rankings?type=trending')
        page.wait_for_selector('#rankingsContent .rankings-item')
        page.evaluate("document.documentElement.dataset.bnuTheme = 'dark'")
        self.assertEqual(page.locator('#rankingsContent .ri-stat small').first.inner_text(), '热度指数')
        for metric, material, value, label in (
            ('downloads', self.files[0], '2', '近7天下载'),
            ('favorites', self.files[1], '1', '近7天收藏'),
            ('previews', self.files[1], '2', '近7天预览'),
        ):
            page.locator('[data-trending-metric="' + metric + '"]').click()
            page.wait_for_function('(metric) => location.search.includes("metric=" + metric)', arg=metric)
            page.wait_for_function('(label) => document.querySelector("#rankingsContent .ri-stat small")?.textContent === label', arg=label)
            first = page.locator('#rankingsContent .rankings-item').first
            self.assertIn(material.title, first.inner_text())
            self.assertEqual(first.locator('.ri-stat b').inner_text(), value)
        page.locator('[data-trending-days="30"]').click()
        page.wait_for_function('() => location.search.includes("days=30") && document.querySelector("#rankingsContent .ri-stat small")?.textContent === "近30天预览"')
        url = page.url
        page.reload()
        page.wait_for_function('() => document.querySelector("#rankingsContent .ri-stat small")?.textContent === "近30天预览"')
        self.assertEqual(page.url, url)
        page.locator('[data-trending-metric="downloads"]').click()
        page.wait_for_function('() => document.querySelector("#rankingsContent .ri-stat small")?.textContent === "近30天下载"')
        second = page.locator('#rankingsContent .rankings-item', has_text=self.files[1].title)
        self.assertEqual(second.locator('.ri-stat b').inner_text(), '1')
        geometry = page.evaluate('''() => ({width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
          metas: [...document.querySelectorAll('#rankingsContent .ri-meta')].map(e => ({height:e.getBoundingClientRect().height, line:parseFloat(getComputedStyle(e).lineHeight), white:getComputedStyle(e).whiteSpace}))})''')
        self.assertLessEqual(geometry['scroll'], geometry['width'])
        for meta in geometry['metas']:
            self.assertEqual(meta['white'], 'nowrap')
            if meta['line'] == meta['line']:
                self.assertLessEqual(meta['height'], meta['line'] + 1)

    def test_visible_course_opens_exact_material_for_undergraduate(self):
        context = self.browser.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
        self.addCleanup(context.close)
        page = context.new_page()
        page.add_init_script('sessionStorage.setItem("token", ' + repr(_make_jwt(self.undergrad_user.id)) + ');')
        page.set_default_timeout(10000)
        page.goto(self.live_server_url + '/rankings')
        page.wait_for_function('window._bnusparksReady === true && currentUser')
        for material in (self.files[0], self.files[2]):
            item = page.locator('#rankingsContent .rankings-item').filter(has=page.get_by_text(material.title, exact=True))
            self.assertIn('榜单上传者', item.locator('.ri-meta').inner_text())
            geometry = item.evaluate('''el => {
              const meta = el.querySelector('.ri-meta');
              const rank = el.querySelector('.ri-rank').getBoundingClientRect();
              const stat = el.querySelector('.ri-stat').getBoundingClientRect();
              const rect = meta.getBoundingClientRect();
              return {left: rect.left, right: rect.right, rankRight: rank.right, statLeft: stat.left,
                whiteSpace: getComputedStyle(meta).whiteSpace};
            }''')
            self.assertGreaterEqual(geometry['left'], geometry['rankRight'])
            self.assertLessEqual(geometry['right'], geometry['statLeft'])
            self.assertEqual(geometry['whiteSpace'], 'nowrap')
            item.focus()
            item.press('Enter')
            page.wait_for_url('**/file/' + str(material.id))
            page.wait_for_function('(title) => document.querySelector("#fdTitle").textContent === title', arg=material.title)
            page.go_back()
            page.wait_for_url('**/rankings')
        page.locator('#rankingsModeTabs [data-ranking-type="favorite"]').click()
        item = page.locator('#rankingsContent .rankings-item').filter(has=page.get_by_text(self.files[1].title, exact=True))
        item.click()
        page.wait_for_url('**/file/' + str(self.files[1].id))
        page.wait_for_function('(title) => document.querySelector("#fdTitle").textContent === title', arg=self.files[1].title)

    def test_guest_is_prompted_to_log_in(self):
        context = self.browser.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
        self.addCleanup(context.close)
        page = context.new_page()
        page.goto(self.live_server_url + '/rankings')
        page.wait_for_function('window._bnusparksReady === true && currentUser === null')
        page.locator('#rankingsContent .rankings-item', has_text=self.files[0].title).click()
        page.wait_for_selector('#loginModal', state='visible')
        self.assertEqual(page.evaluate('location.pathname'), '/rankings')

    def test_master_without_own_directory_browses_undergraduate_scope(self):
        context = self.browser.new_context(viewport={'width': 390, 'height': 844},
                                           color_scheme='dark', reduced_motion='reduce')
        self.addCleanup(context.close)
        page = context.new_page()
        page.set_default_timeout(10000)
        page.add_init_script('sessionStorage.setItem("token", ' + repr(_make_jwt(self.fallback_user.id)) + ');')
        page.goto(self.live_server_url + '/')
        page.wait_for_function('window._bnusparksReady === true && currentUser')
        page.wait_for_selector('#timetableView.active')
        self.assertEqual(page.evaluate('currentUser.identity_education'), '硕士')
        self.assertEqual(page.evaluate('currentUser.course_navigation_education'), '本科')
        self.assertEqual(page.evaluate('currentUser.material_browse_mode'), 'plaza')
        page.evaluate("setLastCourseRange('专业课'); showAllCourses()")
        page.wait_for_selector('#plazaView.active #plazaBreadcrumb .bc-current')
        crumb_path = page.evaluate("Array.from(document.querySelectorAll('#plazaBreadcrumb .plaza-crumb-link, #plazaBreadcrumb .bc-current')).map(el => el.textContent)")
        self.assertEqual(crumb_path, ['专业课', '法学院', '法学'])
        self.assertNotIn('测试学院', crumb_path)
        page.locator('#plazaBrowseBar .browse-mode-link').click()
        page.wait_for_function("typeof expPath !== 'undefined' && expPath.includes('法学院')")
        self.assertNotIn('测试学院', page.evaluate('expPath'))
        self.assertFalse(page.evaluate('_isGraduateIdentity()'))
        page.evaluate('showTopDownloaded()')
        page.locator('#rankingsContent .rankings-item', has_text=self.files[0].title).click()
        page.wait_for_url('**/file/' + str(self.files[0].id))
        page.wait_for_function('(title) => document.querySelector("#fdTitle").textContent === title', arg=self.files[0].title)

    def test_wide_home_rank_and_recent_open_exact_material(self):
        context = self.browser.new_context(viewport={'width': 1280, 'height': 800})
        self.addCleanup(context.close)
        page = context.new_page()
        page.set_default_timeout(10000)
        page.add_init_script('sessionStorage.setItem("token", ' + repr(_make_jwt(self.undergrad_user.id)) + ');')
        page.goto(self.live_server_url + '/')
        page.wait_for_function('window._bnusparksReady === true && currentUser && document.querySelector("#homeView.active")')
        page.evaluate('''async () => {
          document.body.classList.remove('home-layout-compact');
          document.body.dataset.homeLayout = 'loose';
          await loadStats();
        }''')
        page.locator('#topDownloadedList .hc-item').filter(
            has=page.get_by_text(self.files[0].title, exact=True)).click()
        page.wait_for_url('**/file/' + str(self.files[0].id))
        page.wait_for_function('(title) => document.querySelector("#fdTitle").textContent === title',
                               arg=self.files[0].title)
        page.go_back()
        page.wait_for_url(self.live_server_url + '/')
        page.locator('#recentUploadsList .hc-item').filter(
            has=page.get_by_text(self.files[2].title, exact=True)).click()
        page.wait_for_url('**/file/' + str(self.files[2].id))
        page.wait_for_function('(title) => document.querySelector("#fdTitle").textContent === title',
                               arg=self.files[2].title)

    def test_graduate_cross_level_course_breadcrumb_and_nav(self):
        self.page.goto(self.live_server_url + '/rankings')
        self.page.wait_for_function('window._bnusparksReady === true && currentUser')
        self.page.wait_for_selector('#rankingsContent .rankings-item')
        self.page.locator('#rankingsContent .rankings-item').filter(
            has=self.page.get_by_text(self.files[0].title, exact=True)).click()
        self.page.wait_for_url('**/file/' + str(self.files[0].id))
        self.page.wait_for_selector('#fileDetailView.active #fdBreadcrumb a')
        # 点击详情面包屑中的跨层次课程名，应进入该课程资料列表而非硕士默认目录
        self.page.locator('#fdBreadcrumb a', has_text='本科课程0').click()
        self.page.wait_for_selector('#explorerView.active #fileTableBody tr[data-file-id]')
        self.assertIn('本科课程0', self.page.locator('#explorerView .file-area-header h1').inner_text())
        self.assertIn(self.files[0].title, self.page.locator('#fileTableBody').inner_text())
        self.assertNotIn('研究生专业', self.page.locator('#explorerContent').inner_text())
        # 刷新直达课程链接仍保留在目标课程列表
        self.page.reload()
        self.page.wait_for_function('window._bnusparksReady === true')
        self.page.wait_for_selector('#explorerView.active #fileTableBody tr[data-file-id]')
        self.assertIn('本科课程0', self.page.locator('#explorerView .file-area-header h1').inner_text())
        # 从个人中心等直接调用 navToCourse（无 highlightFileId）也应直达跨层次课程
        self.page.evaluate("navToCourse('专业课', 'RANKNAV1', '本科课程1')")
        self.page.wait_for_function("document.querySelector('#explorerView .file-area-header h1')?.textContent.includes('本科课程1')")
        self.page.wait_for_selector('#explorerView.active #fileTableBody tr[data-file-id]')
        self.assertIn(self.files[1].title, self.page.locator('#fileTableBody').inner_text())

    def test_graduate_bottom_peek_undergrad_and_public_course_labels(self):
        self.page.goto(self.live_server_url + '/plaza')
        self.page.wait_for_function('window._bnusparksReady === true && currentUser')
        self.page.wait_for_selector('#plazaView.active #plazaBreadcrumb .bc-current')
        self.page.wait_for_selector('#plazaView.active #plazaEduPeekBottom .edu-peek-btn')
        self.assertIn('公共课', self.page.locator('#plazaBreadcrumb').inner_text())
        self.assertIn('去看看本科板块', self.page.locator('#plazaEduPeekBottom').inner_text())

        self.page.locator('#plazaEduPeekBottom .edu-peek-btn').click()
        self.page.wait_for_selector('#plazaEduPeekTop .edu-peek-bar')
        self.page.wait_for_selector('#plazaBreadcrumb .bc-current')
        self.assertIn('通识课', self.page.locator('#plazaBreadcrumb').inner_text())
        self.assertIn('返回硕士板块', self.page.locator('#plazaEduPeekTop').inner_text())
        self.assertEqual(self.page.locator('#plazaEduPeekBottom').inner_text().strip(), '')

        self.page.locator('#plazaBrowseBar .browse-mode-link').click()
        self.page.wait_for_selector('#explorerView.active #explorerEduPeekTop .edu-peek-btn')
        self.assertIn('返回硕士板块', self.page.locator('#explorerEduPeekTop').inner_text())
        self.assertEqual(self.page.locator('#explorerEduPeekBottom').inner_text().strip(), '')

        self.page.locator('#explorerEduPeekTop .edu-peek-btn').click()
        self.page.wait_for_selector('#explorerEduPeekBottom .edu-peek-bar:not(.is-peeking)')
        self.assertEqual(self.page.locator('#explorerEduPeekTop').inner_text().strip(), '')
        self.assertIn('去看看本科板块', self.page.locator('#explorerEduPeekBottom').inner_text())
        self.assertIn('公共课', self.page.locator('#breadcrumb').inner_text())

        # 直接刷新/直达专业课目录页也必须在底部保留跨层次浏览提示
        self.page.goto(self.live_server_url + '/explorer/%E4%B8%93%E4%B8%9A%E8%AF%BE')
        self.page.wait_for_function('window._bnusparksReady === true && currentUser')
        self.page.wait_for_selector('#explorerView.active #explorerEduPeekBottom .edu-peek-btn')
        self.assertIn('去看看本科板块', self.page.locator('#explorerEduPeekBottom').inner_text())

        # 进入学院子目录与广场子目录（非具体课程页）仍展示底部跨层次提示条，方便硕博用户切换本科视角
        self.page.evaluate("showExplorerPath(['专业课', '测试学院'])")
        self.page.wait_for_function("Array.isArray(expPath) && expPath.length > 1 && expPath[1] === '测试学院'")
        self.assertIn('去看看本科板块', self.page.locator('#explorerEduPeekBottom').inner_text())
        self.page.goto(f'{self.live_server_url}/plaza?category_id={self.grad_major.id}')
        self.page.wait_for_selector('#plazaView.active #plazaBreadcrumb .bc-current')
        self.assertIn('去看看本科板块', self.page.locator('#plazaEduPeekBottom').inner_text())
