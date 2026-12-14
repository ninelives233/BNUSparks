"""资料组在真实 SPA 中的预览、导航和键盘交互。"""
import importlib.util
import json
import os
import unittest

from django.contrib.staticfiles.testing import StaticLiveServerTestCase

from materials.models import CourseCategory, Material, MaterialType, UserTimetable
from .helpers import AuthClient, _make_jwt, create_course, create_user


@unittest.skipUnless(os.environ.get('BNU_BROWSER_TESTS') == '1' and importlib.util.find_spec('playwright'), '需要 Playwright')
class PlazaGroupBrowserTest(StaticLiveServerTestCase):
    def setUp(self):
        from playwright.sync_api import sync_playwright
        root = CourseCategory.objects.create(name='通识课')
        if self._testMethodName == 'test_mobile_navigation_controls_do_not_overlap_and_remain_usable':
            self.major = CourseCategory.objects.create(name='专业课')
            CourseCategory.objects.create(name='专业课程目录', parent=self.major)
        self.folder = CourseCategory.objects.create(name='测试目录', parent=root)
        CourseCategory.objects.create(name='另一目录', parent=root)
        course_name = ('微观经济学原理与金融市场分析' * 3
                       if self._testMethodName == 'test_long_course_names_stay_on_one_line' else '测试课程')
        code = 'GEN00001' if self._testMethodName == 'test_timetable_course_respects_browse_mode' else 'PLAZA001'
        course = create_course(code, course_name)
        self.leaf = CourseCategory.objects.create(name=course_name, parent=self.folder, course=course)
        CourseCategory.objects.create(name='其他课程', parent=self.folder)
        kind = MaterialType.objects.create(name='笔记', slug='browser-notes')
        for title in ('第一份笔记', '第二份笔记', '第三份笔记', '第四份笔记', '第五份笔记'):
            Material.objects.create(course=course, teacher='张老师', title=title, material_type=kind, file_type='pdf')
        if self._testMethodName == 'test_long_course_names_stay_on_one_line':
            exam = MaterialType.objects.create(name='真题', slug='browser-long-course-exam')
            Material.objects.create(course=course, teacher='张老师', title='置顶试卷',
                                    material_type=exam, file_type='pdf', is_pinned=True)
        if self._testMethodName == 'test_timetable_course_respects_browse_mode':
            self.user = create_user('209911900094')
            self.user.profile.identity_education = '本科'
            self.user.profile.save(update_fields=['identity_education'])
            UserTimetable.objects.create(user=self.user, data={
                'meta': {'semester': '2026-2027学年秋季学期'}, 'start': '2026-09-07',
                'importedAt': 1793160000000, 'courses': [
                    {'id': 'course', 'code': code, 'name': course_name, 'meetings': [
                        {'ws': 1, 'we': 16, 'parity': 0, 'day': 3, 'ps': 5, 'pe': 6, 'room': '七206'}]}]})
            client = AuthClient()
            client.set_token(self.user)
            client.post_json('/api/auth/tutorial/', {'action': 'dismiss_offer'})
        if self._testMethodName == 'test_grid_cards_keep_equal_height_across_rows':
            exam = MaterialType.objects.create(name='真题', slug='browser-exams')
            for index in range(7):
                Material.objects.create(course=course, teacher='张老师',
                                        title=('很长的资料标题' * 15 if index == 0 else f'试卷 {index}'),
                                        description=('很长的资料简介' * 30 if index == 0 else ''),
                                        material_type=exam, file_type='pdf')
        if self._testMethodName == 'test_other_colleges_group_search_and_navigation':
            major = CourseCategory.objects.create(name='专业课')
            self.other_test_own = CourseCategory.objects.create(name='本学院', parent=major)
            self.other_test_other = CourseCategory.objects.create(name='外学院', parent=major)
            self.other_test_own_child = CourseCategory.objects.create(name='本专业', parent=self.other_test_own)
            self.other_test_other_child = CourseCategory.objects.create(name='外院专业', parent=self.other_test_other)
            CourseCategory.objects.create(name='另一外院专业', parent=self.other_test_other)
            CourseCategory.objects.create(name='另一本专业', parent=self.other_test_own)
            self.other_test_user = create_user('209911900095')
            self.other_test_user.profile.identity_college = '本学院'
            self.other_test_user.profile.save(update_fields=['identity_college'])
            client = AuthClient()
            client.set_token(self.other_test_user)
            client.post_json('/api/auth/tutorial/', {'action': 'dismiss_offer'})
        self.pw = sync_playwright().start()
        self.addCleanup(self.pw.stop)
        self.browser = self.pw.chromium.launch()
        self.addCleanup(self.browser.close)

    def test_mode_switch_and_breadcrumb_remain_aligned(self):
        page = self.browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        plaza = page.locator('#plazaBrowseBar .browse-mode-link')
        plaza.wait_for()
        for width in (1440, 768, 390, 320):
            with self.subTest(width=width):
                page.set_viewport_size({'width': width, 'height': 900})
                theme = 'dark' if width in (768, 320) else 'warm'
                page.evaluate("""theme => {
                  if (typeof setAppearance === 'function') setAppearance('theme', theme);
                  else document.documentElement.dataset.bnuTheme = theme;
                }""", theme)
                page.mouse.move(0, 0)
                page.evaluate('window.scrollTo(0, 0)')
                page.evaluate('async () => { await document.fonts.ready; await new Promise(requestAnimationFrame); }')
                bc = page.locator('#plazaBreadcrumb').bounding_box()
                style = plaza.evaluate('''el => {const s=getComputedStyle(el); return [s.height,s.minHeight,s.padding,s.borderRadius,s.borderWidth,s.backgroundColor,s.color,s.fontSize,s.fontWeight]}''')
                plaza.click()
                page.wait_for_selector('#explorerView.active')
                directory = page.locator('#explorerTopActions .browse-mode-link')
                directory.wait_for()
                page.mouse.move(0, 0)
                page.evaluate('async () => { if (document.activeElement) document.activeElement.blur(); await document.fonts.ready; await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); }')
                self.assertEqual(directory.inner_text().strip(), '资料广场')
                other_bc = page.locator('#breadcrumb').bounding_box()
                other_style = directory.evaluate('''el => {const s=getComputedStyle(el); return [s.height,s.minHeight,s.padding,s.borderRadius,s.borderWidth,s.backgroundColor,s.color,s.fontSize,s.fontWeight]}''')
                directory.click()
                page.wait_for_selector('#plazaView.active')
                plaza.wait_for()
                self.assertEqual(style, other_style)
                self.assertAlmostEqual(bc['x'], other_bc['x'], delta=0.1)
                self.assertAlmostEqual(bc['y'], other_bc['y'], delta=0.1)

    def test_other_colleges_group_search_and_navigation(self):
        own_child = self.other_test_own_child
        other = self.other_test_other
        other_child = self.other_test_other_child
        user = self.other_test_user
        context = self.browser.new_context(viewport={'width': 1440, 'height': 900})
        self.addCleanup(context.close)
        context.add_init_script('''(() => { const s = %s; sessionStorage.setItem('token', s.token); localStorage.setItem('bnusparks_user_id', String(s.uid)); })();''' % json.dumps({'uid': user.id, 'token': _make_jwt(user.id)}))
        page = context.new_page()
        page.goto(self.live_server_url + '/plaza?category_id=' + str(own_child.id))
        toggle = page.locator('[data-side-other-toggle]')
        toggle.wait_for()
        self.assertEqual(toggle.get_attribute('aria-expanded'), 'false')
        self.assertEqual(page.locator('#plazaSidebar [data-side-id]').first.inner_text(), '本学院')
        self.assertEqual(page.locator('#plazaSidebar [data-side-id="%d"]' % other.id).count(), 0)
        self.assertIn('1 个学院', toggle.inner_text())
        toggle.click()
        self.assertEqual(toggle.get_attribute('aria-expanded'), 'true')
        toggle.click()
        search = page.locator('#plazaSidebar input[type=search]')
        search.fill('外院专业')
        self.assertTrue(page.locator('#plazaSidebar [data-side-id="%d"]' % other_child.id).is_visible())
        search.fill('')
        self.assertEqual(toggle.get_attribute('aria-expanded'), 'false')
        toggle.click()
        page.locator('#plazaSidebar [data-side-id="%d"]' % other.id).click()
        page.locator('#plazaSidebar .plaza-side-row.is-current [data-side-id="%d"]' % other.id).wait_for()
        self.assertEqual(toggle.get_attribute('aria-expanded'), 'true')
        toggle.click()
        self.assertEqual(toggle.get_attribute('aria-expanded'), 'false')
        page.goto(self.live_server_url + '/plaza?category_id=' + str(other_child.id))
        page.locator('#plazaSidebar .plaza-side-row.is-current [data-side-id="%d"]' % other_child.id).wait_for()
        self.assertEqual(page.locator('[data-side-other-toggle]').get_attribute('aria-expanded'), 'true')

    def test_desktop_columns_scroll_independently_and_close_preview(self):
        page = self.browser.new_page(viewport={'width': 1440, 'height': 700}, reduced_motion='reduce')
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        page.locator('.plaza-stack-trigger').wait_for()
        state = page.evaluate('''() => {
          const left = document.querySelector('.plaza-side-list'), right = document.querySelector('#plazaContent');
          for (const el of [left, right]) { const filler = document.createElement('div'); filler.style.height = '1800px'; el.appendChild(filler); }
          const nav = document.querySelector('.plaza-top-row').getBoundingClientRect().top;
          left.scrollTop = 200;
          return {left: left.scrollTop, right: right.scrollTop, nav, leftOverflow: getComputedStyle(left).overflowY, rightOverflow: getComputedStyle(right).overflowY};
        }''')
        self.assertGreater(state['left'], 0)
        self.assertEqual(state['right'], 0)
        self.assertEqual((state['leftOverflow'], state['rightOverflow']), ('auto', 'auto'))
        page.evaluate('''async () => { await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); }''')
        page.locator('.plaza-stack-trigger').focus()
        page.locator('.plaza-stack.is-open').wait_for()
        page.evaluate("document.querySelector('#plazaContent').scrollTop = 200")
        page.locator('.plaza-stack.is-open').wait_for(state='hidden')
        after = page.evaluate('''() => ({left:document.querySelector('.plaza-side-list').scrollTop, right:document.querySelector('#plazaContent').scrollTop, nav:document.querySelector('.plaza-top-row').getBoundingClientRect().top})''')
        self.assertEqual(after['left'], state['left'])
        self.assertGreater(after['right'], 0)
        self.assertAlmostEqual(after['nav'], state['nav'], delta=1)

    def test_timetable_course_respects_browse_mode(self):
        context = self.browser.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
        self.addCleanup(context.close)
        page = context.new_page()
        page.add_init_script("""(() => {
          const s = %s;
          sessionStorage.setItem('token', s.token);
          localStorage.setItem('bnusparks_user_id', String(s.uid));
          localStorage.setItem('bnusparks_timetable_view_u' + s.uid, 'list');
        })();""" % json.dumps({'uid': self.user.id, 'token': _make_jwt(self.user.id)}))
        page.goto(self.live_server_url + '/timetable')
        page.wait_for_function('typeof ttSetView === "function" && ttState.data && currentUser')
        row = page.locator('.tt-lrow[data-code="GEN00001"]')
        row.wait_for()
        page.wait_for_function("ttState.links['GEN00001'] && ttState.links['GEN00001'].state === 'linked'")
        row.click()
        page.wait_for_selector('#explorerView.active')
        page.wait_for_selector('#explorerTopActions .explorer-plaza-link:visible')
        self.assertEqual(page.evaluate('expPath[expPath.length - 1]'), '测试课程')
        page.locator('#explorerTopActions .explorer-plaza-link').click()
        page.wait_for_selector('#plazaView.active')
        page.wait_for_selector('#plazaGrid .plaza-card[data-id]')
        self.assertIn('category_id=' + str(self.leaf.id), page.url)
        page.set_viewport_size({'width': 1440, 'height': 900})
        page.evaluate("saveScopePosition('plaza', '通识课', {categoryId: %d, q: '不匹配的旧筛选', page: 3})" % self.folder.id)
        page.evaluate('ttNavTimetable()')
        row.wait_for()
        row.click()
        page.wait_for_selector('#plazaView.active')
        page.wait_for_selector('#plazaGrid .plaza-card[data-id]')
        self.assertIn('category_id=' + str(self.leaf.id), page.url)
        self.assertNotIn('q=', page.url)
        self.assertTrue(page.locator('#plazaBrowseBar .browse-mode-link').is_visible())
        page.go_back()
        page.wait_for_selector('#timetableView.active')
        page.go_forward()
        page.wait_for_selector('#plazaView.active')
        page.locator('#plazaBrowseBar .browse-mode-link').click()
        page.wait_for_selector('#explorerView.active')
        self.assertEqual(page.evaluate('expPath[expPath.length - 1]'), '测试课程')
        page.reload()
        page.wait_for_selector('#explorerView.active')
        page.go_back()
        page.wait_for_selector('#plazaView.active')
        page.wait_for_selector('#plazaGrid .plaza-card[data-id]')
        self.assertTrue(page.locator('#plazaBrowseBar .browse-mode-link').is_visible())

    def test_course_code_entry_respects_selected_mode(self):
        page = self.browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        page.locator('#plazaBrowseBar .browse-mode-link').click()
        page.wait_for_selector('#explorerTopActions .explorer-plaza-link:visible')
        page.locator('#explorerTopActions .explorer-plaza-link').click()
        page.wait_for_selector('#plazaGrid')
        page.evaluate("showHome(); navToCourse('通识课', 'PLAZA001')")
        page.wait_for_function("history.state.view === 'plaza' && history.state.categoryId === %d" % self.leaf.id)
        page.wait_for_selector('#plazaGrid .plaza-card[data-id]')
        self.assertTrue(page.locator('#plazaBrowseBar .browse-mode-link').is_visible())

    def test_long_course_names_stay_on_one_line(self):
        page = self.browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        page.locator('#plazaGrid > .plaza-card .pc-pin').wait_for()
        for width in (1440, 768, 390):
            with self.subTest(width=width):
                page.set_viewport_size({'width': width, 'height': 900})
                page.evaluate("document.documentElement.dataset.bnuTheme = 'dark'")
                for selector in ('#plazaGrid > .plaza-card .pc-course', '.plaza-stack-front .pc-course'):
                    info = page.locator(selector).evaluate("""el => {
                      const course = el.querySelector('.pc-course-btn, .pc-course-name');
                      const teacher = el.querySelector('.pc-teacher');
                      const c = course.getBoundingClientRect(), t = teacher.getBoundingClientRect();
                      return {wrap: getComputedStyle(el).flexWrap, ellipsis: getComputedStyle(course).textOverflow,
                              overflow: course.scrollWidth > course.clientWidth,
                              courseTop: c.top, teacherTop: t.top, courseRight: c.right,
                              teacherLeft: t.left, teacherWidth: t.width, teacherScroll: teacher.scrollWidth};
                    }""")
                    self.assertEqual(info['wrap'], 'nowrap')
                    self.assertEqual(info['ellipsis'], 'ellipsis')
                    self.assertTrue(info['overflow'])
                    self.assertAlmostEqual(info['courseTop'], info['teacherTop'], delta=2)
                    self.assertLessEqual(info['courseRight'], info['teacherLeft'])
                    self.assertGreaterEqual(info['teacherWidth'] + 1, info['teacherScroll'])
        page.locator('#plazaGrid > .plaza-card .pc-course-btn').focus()
        self.assertTrue(page.locator('#plazaGrid > .plaza-card .pc-course-btn').evaluate('el => el === document.activeElement'))

    def test_preview_and_filtered_leaf(self):
        page = self.browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        trigger = page.locator('[data-plaza-group-open]')
        trigger.wait_for()
        trigger.hover()
        page.locator('.plaza-stack-cards .plaza-card').first.wait_for(state='visible')
        self.assertEqual(page.locator('.plaza-stack-cards .plaza-card').count(), 5)
        title = page.locator('.plaza-stack-cards .plaza-card').first.locator('.pc-title').bounding_box()
        more = page.locator('.plaza-stack-more').bounding_box()
        self.assertGreater(title['height'], 15)
        self.assertLessEqual(title['y'] + title['height'], more['y'] + 1)
        bounds = page.locator('.plaza-stack-cards .plaza-card').evaluate_all(
            "els => els.map(el => {const r = el.getBoundingClientRect(); return [r.left, r.right]})")
        self.assertTrue(all(left >= -2 and right <= 1442 for left, right in bounds))
        page.keyboard.press('Escape')
        page.locator('.plaza-stack-cards .plaza-card').first.wait_for(state='hidden')
        trigger.focus()
        page.locator('.plaza-stack-cards .plaza-card').first.wait_for(state='visible')
        page.locator('.plaza-stack-more').click()
        page.wait_for_function("location.search.includes('teacher=')")
        page.wait_for_selector('#plazaGrid .plaza-card[data-id]')
        self.assertEqual(page.locator('#plazaGrid .plaza-card[data-id]').count(), 5)
        self.assertEqual(page.locator('.plaza-stack').count(), 0)
        self.assertIn('教师：张老师', page.locator('#plazaFilterChips').inner_text())

    def test_collapsed_view_all_navigates_without_opening_preview(self):
        page = self.browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        button = page.locator('.plaza-stack-hint')
        button.wait_for()
        self.assertEqual(button.inner_text(), '查看全部 ›')
        button.hover()
        page.wait_for_timeout(800)
        self.assertEqual(page.locator('.plaza-stack.is-open').count(), 0)
        button.focus()
        page.keyboard.press('Enter')
        page.wait_for_function("location.search.includes('teacher=')")
        page.wait_for_selector('#plazaGrid .plaza-card[data-id]')
        self.assertEqual(page.locator('#plazaGrid .plaza-card[data-id]').count(), 5)
        self.assertIn('教师：张老师', page.locator('#plazaFilterChips').inner_text())
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        page.locator('.plaza-stack-hint').click()
        page.wait_for_function("location.search.includes('teacher=')")
        page.wait_for_selector('#plazaGrid .plaza-card[data-id]')
        self.assertEqual(page.locator('#plazaGrid .plaza-card[data-id]').count(), 5)

    def test_touch_preview_in_dark_mode(self):
        context = self.browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, reduced_motion='reduce')
        self.addCleanup(context.close)
        page = context.new_page()
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        page.locator('[data-plaza-group-open]').wait_for()
        page.evaluate("document.documentElement.dataset.bnuTheme = 'dark'")
        page.locator('[data-plaza-group-open]').tap()
        page.locator('.plaza-stack-cards .plaza-card').first.wait_for(state='visible')
        self.assertFalse(page.evaluate('document.documentElement.scrollWidth > window.innerWidth'))
        if os.environ.get('BNU_BROWSER_SCREENSHOTS'):
            page.screenshot(path=os.path.join(os.environ['BNU_BROWSER_SCREENSHOTS'], 'plaza-fan-mobile.png'))
        page.locator('.plaza-stack-more').tap()
        page.wait_for_selector('#plazaGrid .plaza-card[data-id]')
        self.assertEqual(page.locator('#plazaGrid .plaza-card[data-id]').count(), 5)
        page.reload()
        page.wait_for_selector('#plazaGrid .plaza-card[data-id]')
        self.assertIn('教师：张老师', page.locator('#plazaFilterChips').inner_text())

    def test_grid_cards_keep_equal_height_across_rows(self):
        page = self.browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        items = page.locator('#plazaGrid > .plaza-card[data-id], #plazaGrid > .plaza-stack')
        items.first.wait_for()
        self.assertEqual(items.count(), 8)
        colors = page.evaluate("""() => {
          const color = selector => getComputedStyle(document.querySelector(selector)).color;
          return [color('#plazaGrid > .plaza-card .pc-course-btn'), color('.plaza-stack-front .pc-course-name'),
                  color('#plazaGrid > .plaza-card .pc-teacher'), color('.plaza-stack-front .pc-teacher')];
        }""")
        self.assertEqual(colors[0], colors[1])
        self.assertEqual(colors[2], colors[3])
        self.assertNotEqual(colors[0], colors[2])
        for width in (1440, 1220, 768, 390):
            with self.subTest(width=width):
                page.set_viewport_size({'width': width, 'height': 900})
                sizes = items.evaluate_all("els => els.map(el => {const r=el.getBoundingClientRect(); return [r.width,r.height]})")
                self.assertLess(max(s[1] for s in sizes) - min(s[1] for s in sizes), 1)
                self.assertLess(max(s[0] for s in sizes) - min(s[0] for s in sizes), 1)
                self.assertGreaterEqual(min(s[0] for s in sizes), 248)
                self.assertTrue(page.locator('#plazaGrid > .plaza-card .pc-actions').first.is_visible())
                self.assertTrue(page.locator('#plazaGrid > .plaza-card[data-id]').evaluate_all('''els => els.every(el => {
                  const title = el.querySelector('.pc-title');
                  const date = el.querySelector('.pc-date');
                  const uploader = el.querySelector('.pc-uploader');
                  return getComputedStyle(title).whiteSpace === 'normal' &&
                    title.scrollWidth <= title.clientWidth + 1 && title.scrollHeight <= title.clientHeight + 1 &&
                    date.scrollWidth <= date.clientWidth + 1 && uploader.scrollWidth <= uploader.clientWidth + 1;
                })'''))
                self.assertTrue(page.locator('#plazaGrid > .plaza-card[data-id]').evaluate_all(
                    "els => els.every(el => el.querySelector('.pc-actions').getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 1)"))
                if os.environ.get('BNU_BROWSER_SCREENSHOTS') and width in (1440, 1220, 390):
                    page.screenshot(path=os.path.join(os.environ['BNU_BROWSER_SCREENSHOTS'], f'plaza-grid-{width}.png'))

    def test_lightweight_switch_works_in_both_views(self):
        page = self.browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        to_directory = page.locator('#plazaBrowseBar .browse-mode-link')
        to_directory.wait_for()
        for width in (1440, 390):
            page.set_viewport_size({'width': width, 'height': 900})
            self.assertTrue(to_directory.is_visible())
        page.evaluate("document.documentElement.dataset.bnuTheme = 'dark'")
        to_directory.focus()
        page.keyboard.press('Enter')
        page.wait_for_selector('#explorerView.active')
        to_plaza = page.locator('#explorerTopActions .browse-mode-link')
        to_plaza.wait_for(state='visible')
        self.assertEqual(to_plaza.inner_text().strip(), '资料广场')
        to_plaza.click()
        page.wait_for_selector('#plazaView.active')
        self.assertTrue(page.locator('#plazaBrowseBar .browse-mode-link').is_visible())

    def test_mobile_navigation_controls_do_not_overlap_and_remain_usable(self):
        context = self.browser.new_context(viewport={'width': 320, 'height': 760}, has_touch=True,
                                           color_scheme='dark', reduced_motion='reduce')
        self.addCleanup(context.close)
        page = context.new_page()
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        page.wait_for_selector('.plaza-tree-btn:visible')
        page.wait_for_selector('#plazaGrid .plaza-stack')
        page.evaluate("document.documentElement.dataset.bnuTheme = 'dark'")
        for width in (320, 375, 414):
            with self.subTest(width=width):
                page.set_viewport_size({'width': width, 'height': 760})
                result = page.evaluate('''async () => {
                  await new Promise(requestAnimationFrame);
                  const sels = ['.plaza-breadcrumb', '.plaza-tree-btn', '#plazaBrowseBar .browse-mode-link',
                                '.plaza-search', '#plazaUploadBtn'];
                  const rects = sels.map(s => document.querySelector(s).getBoundingClientRect());
                  const overlaps = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 &&
                    a.top < b.bottom - 1 && b.top < a.bottom - 1;
                  return {overflow: document.documentElement.scrollWidth > innerWidth,
                    inView: rects.every(r => r.left >= 0 && r.right <= innerWidth && r.width > 0),
                    overlap: rects.some((a, i) => rects.slice(i + 1).some(b => overlaps(a, b))),
                    filterHeight: document.querySelector('#plazaMobileFilter').getBoundingClientRect().height,
                    offenders: Array.from(document.querySelectorAll('body *')).filter(el => {
                      const r = el.getBoundingClientRect(); return r.right > innerWidth + 1 && r.width > 0;
                    }).map(el => el.id || String(el.className)).slice(0, 15)};
                }''')
                self.assertFalse(result['overflow'], result['offenders'])
                self.assertTrue(result['inView'])
                self.assertFalse(result['overlap'])
                self.assertGreaterEqual(result['filterHeight'], 40)
        page.locator('#plazaMobileFilter').tap()
        page.locator('#plazaSheetSort').select_option('latest')
        page.locator('[data-sheet-apply]').tap()
        self.assertEqual(page.locator('#plazaSortSelect').input_value(), 'latest')
        tree = page.locator('.plaza-tree-btn')
        self.assertEqual(tree.inner_text().strip(), '树形定位')
        self.assertTrue(page.locator('#plazaNavCluster #plazaTreeBtn').is_visible())
        tree.focus()
        page.keyboard.press('Enter')
        page.locator('#plazaSidebar.is-drawer-open').wait_for()
        page.locator('#plazaSidebar [data-side-close]').click()
        page.locator('#plazaBrowseBar .browse-mode-link').tap()
        page.wait_for_selector('#explorerView.active')
        page.locator('#explorerTopActions .browse-mode-link').tap()
        page.wait_for_selector('#plazaView.active')
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.parent_id))
        page.locator('#plazaTreeBtn').click()
        major_button = page.locator('#plazaSidebar [data-browse-range="专业课"]')
        major_button.wait_for(state='visible')
        major_button.tap()
        page.wait_for_function("history.state && history.state.view === 'plaza' && history.state.categoryId === %d" % self.major.id)

    def test_plaza_kind_chips_filter_real_results(self):
        page = self.browser.new_page(viewport={'width': 1440, 'height': 900})
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        notes = page.locator('#plazaKinds button', has_text='笔记')
        notes.wait_for()
        notes.click()
        page.wait_for_function("document.querySelector('#plazaTypeSelect').value !== ''")
        self.assertEqual(notes.get_attribute('aria-pressed'), 'true')
        self.assertTrue(page.locator('#plazaBrowseBar [data-browse-mode="directory"]').is_visible())
        self.assertTrue(page.locator('#plazaSidebar').is_visible())
        self.assertTrue(page.locator('#plazaSidebar [data-browse-range="通识课"]').is_visible())

    def test_scope_tree_and_guest_favorites(self):
        page = self.browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        page.locator('#plazaSidebar [data-side-id="%d"]' % self.folder.id).wait_for()
        self.assertIn('is-current', page.locator('#plazaSidebar [data-side-id="%d"]' % self.folder.id).locator('..').get_attribute('class'))
        search = page.locator('#plazaSidebar input[type=search]')
        search.fill('其他课程')
        page.locator('#plazaSidebar [data-side-id]', has_text='其他课程').click()
        page.wait_for_function("history.state.categoryId !== %d" % self.folder.id)
        page.locator('#plazaSidebar [data-side-close]').click()
        self.assertTrue(page.locator('#plazaTreeBtn').is_visible())
        page.reload()
        self.assertTrue(page.locator('#plazaTreeBtn').is_visible())
        page.locator('#plazaTreeBtn').click()
        self.assertTrue(page.locator('#plazaSidebar').is_visible())
        page.locator('#plazaFavoritesOnly').click()
        self.assertTrue(page.locator('#loginModal').is_visible())
        self.assertNotIn('favorites=1', page.url)

    def test_fan_animates_from_stack_without_centered_panel(self):
        page = self.browser.new_page(viewport={'width': 1440, 'height': 900})
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        trigger = page.locator('[data-plaza-group-open]')
        trigger.wait_for()
        page.evaluate("""() => {
            const grid = document.querySelector('#plazaGrid');
            grid.style.gridTemplateColumns = 'repeat(3, 300px)';
            grid.querySelector('.plaza-stack').style.gridColumn = '2';
        }""")
        page.wait_for_timeout(500)
        trigger.hover()
        page.wait_for_timeout(800)
        if os.environ.get('BNU_BROWSER_SCREENSHOTS'):
            page.screenshot(path=os.path.join(os.environ['BNU_BROWSER_SCREENSHOTS'], 'plaza-fan-debug.png'))
        page.locator('.plaza-stack.is-open').wait_for(timeout=3000)
        cards = page.locator('.plaza-stack-cards .plaza-card')
        self.assertNotEqual(cards.first.evaluate("el => getComputedStyle(el).transitionDuration"), '0s')
        page.wait_for_timeout(1000)
        positions = cards.evaluate_all("els => els.map(el => { const r = el.getBoundingClientRect(); return {x:r.x, y:r.y, right:r.right, bottom:r.bottom}; })")
        geometry = cards.evaluate_all("""els => els.map(el => {
            const card = el.getBoundingClientRect();
            const title = el.querySelector('.pc-title').getBoundingClientRect();
            const box = r => ({left:r.left, top:r.top, right:r.right, bottom:r.bottom});
            return {card:box(card), title:box(title), z:Number(getComputedStyle(el).zIndex)};
        })""")
        for index, item in enumerate(geometry):
            for other_index, other in enumerate(geometry):
                if index == other_index or other['z'] <= item['z']:
                    continue
                title, card = item['title'], other['card']
                overlaps = (title['left'] < card['right'] and title['right'] > card['left']
                            and title['top'] < card['bottom'] and title['bottom'] > card['top'])
                self.assertFalse(overlaps, (index, other_index, geometry))
        original = trigger.bounding_box()
        first_center = (positions[0]['x'] + positions[0]['right']) / 2
        self.assertAlmostEqual(first_center, original['x'] + original['width'] / 2, delta=2)
        self.assertAlmostEqual((positions[0]['y'] + positions[0]['bottom']) / 2, original['y'] + original['height'] / 2, delta=2)
        first_y = (positions[0]['y'] + positions[0]['bottom']) / 2
        self.assertLess(min((p['y'] + p['bottom']) / 2 for p in positions), first_y - 40)
        self.assertGreater(max((p['y'] + p['bottom']) / 2 for p in positions), first_y + 40)
        self.assertEqual(sum((p['y'] + p['bottom']) / 2 < first_y - 40 for p in positions), 2)
        self.assertEqual(sum((p['y'] + p['bottom']) / 2 > first_y + 40 for p in positions), 2)
        self.assertGreater(max(abs((p['x'] + p['right']) / 2 - first_center) for p in positions), 40)
        self.assertGreater(max(p['y'] for p in positions) - min(p['y'] for p in positions), 40)
        offsets = sorted((abs((p['y'] + p['bottom']) / 2 - first_y),
                          abs((p['x'] + p['right']) / 2 - first_center)) for p in positions[1:])
        self.assertGreater(offsets[-1][1], offsets[0][1] + 35)
        self.assertEqual(page.locator('.plaza-stack-panel').count(), 0)
        if os.environ.get('BNU_BROWSER_SCREENSHOTS'):
            page.screenshot(path=os.path.join(os.environ['BNU_BROWSER_SCREENSHOTS'], 'plaza-fan.png'))
        page.mouse.move(1400, 850)
        page.locator('.plaza-stack.is-open').wait_for(state='hidden', timeout=700)

    def test_hover_requires_stationary_pointer(self):
        page = self.browser.new_page(viewport={'width': 1440, 'height': 900})
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        trigger = page.locator('[data-plaza-group-open]')
        trigger.wait_for()
        page.wait_for_timeout(500)
        box = trigger.bounding_box()
        page.mouse.move(box['x'] + 40, box['y'] + 60)
        page.wait_for_timeout(350)
        page.mouse.move(box['x'] + 65, box['y'] + 60)
        page.wait_for_timeout(400)
        self.assertEqual(page.locator('.plaza-stack.is-open').count(), 0)
        page.locator('.plaza-stack.is-open').wait_for(timeout=1000)
        page.mouse.move(1400, 850)
        page.locator('.plaza-stack.is-open').wait_for(state='hidden', timeout=700)

    def test_fan_fits_middle_and_edges(self):
        page = self.browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        page.goto(self.live_server_url + '/plaza?category_id=' + str(self.folder.id))
        trigger = page.locator('[data-plaza-group-open]')
        trigger.wait_for()
        page.wait_for_timeout(500)
        for x, y in ((30, 80), (570, 80), (1100, 80), (30, 340), (570, 340),
                     (1100, 340), (30, 650), (570, 650), (1100, 650)):
            with self.subTest(x=x, y=y):
                page.evaluate("""([x, y]) => {
                  const el = document.querySelector('.plaza-stack');
                  Object.assign(el.style, {position:'fixed', left:x+'px', top:y+'px', width:'300px', height:'208px'});
                }""", [x, y])
                page.wait_for_timeout(80)
                self.assertAlmostEqual(trigger.bounding_box()['x'], x, delta=2)
                trigger.evaluate("el => el.click()")
                page.locator('.plaza-stack.is-open').wait_for(timeout=2000)
                positions = page.locator('.plaza-stack-cards .plaza-card').evaluate_all(
                    "els => els.map(el => {const r=el.getBoundingClientRect(); return [r.left,r.top,r.right,r.bottom]})")
                self.assertTrue(all(left >= -1 and top >= -1 and right <= 1441 and bottom <= 901
                                    for left, top, right, bottom in positions), positions)
                center = (positions[0][1] + positions[0][3]) / 2
                if y == 340:
                    self.assertLess(min((p[1] + p[3]) / 2 for p in positions[1:]), center - 50)
                    self.assertGreater(max((p[1] + p[3]) / 2 for p in positions[1:]), center + 50)
                page.locator('.plaza-stack-backdrop').evaluate('el => el.click()')
                page.locator('.plaza-stack.is-open').wait_for(state='hidden', timeout=1000)
