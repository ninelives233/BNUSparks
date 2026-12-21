"""待审核文件账册的真实页面与 API 回归（需 BNU_BROWSER_TESTS=1）。"""

import importlib.util
import json
import os
import tempfile
import unittest
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from django.conf import settings
from django.contrib.staticfiles.testing import StaticLiveServerTestCase
from django.core.cache import cache
from django.utils import timezone

from ..models import Material, MaterialType, UserProfile
from .helpers import _make_jwt, create_category, create_college, create_course, create_material, create_user


@unittest.skipUnless(os.environ.get('BNU_BROWSER_TESTS') == '1' and importlib.util.find_spec('playwright'),
                     '设置 BNU_BROWSER_TESTS=1 并安装 Playwright 后运行浏览器验收')
class AdminPendingBrowserTest(StaticLiveServerTestCase):
    def setUp(self):
        from playwright.sync_api import sync_playwright
        cache.clear()
        self.admin = create_user('pending_admin', role=UserProfile.Role.SUPER_ADMIN)
        self.mod = create_user('pending_mod', role=UserProfile.Role.MODERATOR, first_name='审核员甲')
        self.uploader = create_user('pending_student', first_name='上传者')
        college = create_college('地理科学学部', 'geobrowser')
        self.mod.profile.managed_majors.add(college)
        course = create_course('GEO101', '原课程名', college, 'major')
        root = create_category('专业课')
        department = create_category('地理科学学部', root)
        create_category('地质学基础', department, course)
        note = MaterialType.objects.create(name='笔记', slug='pending-note')
        summary = MaterialType.objects.create(name='汇总', slug='pending-summary')
        create_material(course, self.uploader, review_status='approved')
        self.pdf = create_material(course, self.uploader, assigned_moderator=self.mod)
        self.doc = create_material(course, self.uploader)
        self.txt = create_material(course, self.uploader)
        first_course = create_course('GEO102', '新课程', college, 'major')
        self.zip = create_material(first_course, self.uploader)
        peer_course = create_course('GEO103', '同僚课程', college, 'major')
        self.peer = create_material(peer_course, self.uploader, review_status='approved')
        self.temp = tempfile.TemporaryDirectory(dir=settings.MEDIA_ROOT)
        self.addCleanup(self.temp.cleanup)
        folder = Path(self.temp.name)
        (folder / 'review.pdf').write_bytes(b'%PDF-1.4\n%%EOF')
        (folder / 'review.txt').write_text('预览正文', encoding='utf-8')
        with zipfile.ZipFile(folder / 'review.zip', 'w') as archive:
            archive.writestr('讲义/目录.txt', '资料内容')
        Material.objects.filter(pk=self.pdf.pk).update(
            title='地质复习', file_name='（已压缩）地质学基础.pdf',
            file_path=str((folder / 'review.pdf').relative_to(settings.MEDIA_ROOT)),
            file_size=14155776, material_type=note, teacher='谭利华、鲁瑞洁',
            description='期末复习说明\n适用于地质学基础', file_sync_status='error',
            file_sync_direction='public_to_campus',
        )
        Material.objects.filter(pk=self.doc.pk).update(
            title='课程汇总', file_name='复习.docx', material_type=summary,
            teacher='略', description='',
        )
        Material.objects.filter(pk=self.txt.pk).update(
            title='文本测试', file_name='review', file_type='txt', teacher='',
            description='文本说明 <img src=x onerror=alert(1)>',
            file_path=str((folder / 'review.txt').relative_to(settings.MEDIA_ROOT)),
        )
        Material.objects.filter(pk=self.zip.pk).update(
            title='压缩资料', file_name='review.zip',
            file_path=str((folder / 'review.zip').relative_to(settings.MEDIA_ROOT)),
        )
        Material.objects.filter(pk=self.peer.pk).update(
            title='同僚通过', file_name='review.txt', reviewed_by=self.mod, reviewed_at=timezone.now(),
            file_path=str((folder / 'review.txt').relative_to(settings.MEDIA_ROOT)),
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

    def enter(self, user):
        if self.context:
            self.context.close()
        self.context = self.browser.new_context(viewport={'width': 1280, 'height': 800})
        values = json.dumps({'token': _make_jwt(user.id), 'id': str(user.id)})
        self.context.add_init_script('''(() => {
            const v = %s;
            localStorage.setItem('token', v.token);
            localStorage.setItem('bnusparks_user_id', v.id);
            sessionStorage.setItem('bnusparks_admin_tab', 'pending');
            sessionStorage.setItem('bnusparks_admin_pending_type', 'file');
            sessionStorage.setItem('bnusparks_view', JSON.stringify({view:'admin', adminTab:'pending', pendingType:'file'}));
        })();''' % values)
        self.page = self.context.new_page()
        self.page.set_default_timeout(10000)
        self.page.route('**/api/auth/tutorial/**', lambda route: route.fulfill(
            json={'ok': True, 'data': {'eligible': False, 'claimed': False}}))
        self.page.on('pageerror', lambda error: self.errors.append(str(error)))
        self.page.goto(self.live_server_url + '/manage')
        self.page.wait_for_selector(f'#pc-{self.pdf.id} .pc-facts')

    def test_layout_content_and_direct_preview_for_both_roles(self):
        for user in (self.admin, self.mod):
            with self.subTest(role=user.profile.role):
                self.enter(user)
                pdf = self.page.locator(f'#pc-{self.pdf.id}')
                doc = self.page.locator(f'#pc-{self.doc.id}')
                txt = self.page.locator(f'#pc-{self.txt.id}')
                zipped = self.page.locator(f'#pc-{self.zip.id}')
                for text in ('PDF', '笔记', '专业课 / 地理科学学部', '地质学基础',
                             '（已压缩）地质学基础.pdf', '13.5 MB', '谭利华、鲁瑞洁',
                             '期末复习说明', '已有 1 份', '同步失败'):
                    self.assertIn(text, pdf.inner_text())
                self.assertIn('指派给我' if user == self.mod else '指派 · 审核员甲', pdf.inner_text())
                for text in ('DOC', '汇总', '复习.docx', '略（待核对）', '未填写简介 / 适用范围说明'):
                    self.assertIn(text, doc.inner_text())
                self.assertIn('未填', txt.locator('.is-missing').inner_text())
                self.assertIn('TXT', txt.inner_text())
                self.assertIn('<img src=x onerror=alert(1)>', txt.locator('.pc-desc').inner_text())
                self.assertEqual(txt.locator('.pc-desc img').count(), 0)
                self.assertIn('课程首份', zipped.inner_text())
                self.assertEqual(doc.get_by_role('button', name='预览', exact=True).count(), 0)
                for width, height in ((1280, 800), (390, 844)):
                    for theme in ('warm', 'dark'):
                        self.page.set_viewport_size({'width': width, 'height': height})
                        self.page.emulate_media(reduced_motion='reduce')
                        self.page.evaluate("theme => { document.documentElement.dataset.bnuTheme = theme; return document.fonts.ready; }", theme)
                        self.page.evaluate('() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
                        self.assertTrue(self.page.evaluate('document.documentElement.scrollWidth <= innerWidth'))
                        self.assertTrue(pdf.evaluate('(el) => el.scrollWidth <= el.clientWidth'))
                        self.assertTrue(pdf.locator('.pc-actions').evaluate(
                            "el => [...el.querySelectorAll('button')].every(b => b.scrollWidth <= b.clientWidth)"))
                        screenshot_dir = os.environ.get('BNU_BROWSER_SCREENSHOT_DIR')
                        if screenshot_dir:
                            Path(screenshot_dir).mkdir(parents=True, exist_ok=True)
                            self.page.screenshot(path=str(Path(screenshot_dir) / f'pending-{user.profile.role}-{width}-{theme}.png'), full_page=True)
                self.page.set_viewport_size({'width': 1280, 'height': 800})
                pdf.get_by_role('button', name='预览', exact=True).focus()
                self.assertNotEqual(pdf.get_by_role('button', name='预览', exact=True).evaluate(
                    "el => getComputedStyle(el).outlineStyle"), 'none')
                pdf.get_by_role('button', name='预览', exact=True).press('Enter')
                self.page.wait_for_selector('.preview-overlay iframe')
                self.assertEqual(self.page.locator('.file-info-overlay').count(), 0)
                self.page.locator('.preview-close').click()
                txt.get_by_role('button', name='预览', exact=True).click()
                self.page.wait_for_selector('.preview-overlay .pv-text')
                self.page.wait_for_function("document.querySelector('#pvTextContent')?.textContent.includes('预览正文')")
                self.page.locator('.preview-close').click()
                zipped.get_by_role('button', name='看目录', exact=True).click()
                self.page.wait_for_selector('.preview-overlay')
                self.page.wait_for_function("document.querySelector('#previewBody')?.textContent.includes('目录.txt')")
                self.page.locator('.preview-close').click()
                pdf.get_by_role('button', name='详情', exact=True).click()
                self.page.wait_for_selector('.file-info-overlay')
                self.assertIn('谭利华', self.page.locator('.file-info-overlay').inner_text())
                self.page.locator('.file-info-overlay .modal-close').click()
                if user == self.admin:
                    self.page.get_by_label('显示同僚已通过').check()
                    peer = self.page.locator(f'#pc-{self.peer.id}')
                    peer.wait_for()
                    self.assertIn('已被 审核员甲', peer.inner_text())
                    self.assertTrue(peer.get_by_role('button', name='提出异议').is_visible())
                    self.assertTrue(peer.get_by_role('button', name='预览', exact=True).is_visible())

    def test_approve_and_reject_use_existing_workflows(self):
        self.enter(self.admin)
        self.page.locator(f'#pc-{self.pdf.id}').get_by_role('button', name='✓ 通过').click()
        self.page.wait_for_function('(id) => !document.getElementById(`pc-${id}`)', arg=self.pdf.id)
        self.page.locator(f'#pc-{self.doc.id}').get_by_role('button', name='✗ 驳回').click()
        self.page.locator('#rejectNotes').fill('请补充教师信息')
        self.page.get_by_role('button', name='确认驳回').click()
        self.page.wait_for_function('(id) => !document.getElementById(`pc-${id}`)', arg=self.doc.id)
        # Playwright 的事件循环所在主线程不能直接同步访问 Django ORM。
        with ThreadPoolExecutor(max_workers=1) as executor:
            states = executor.submit(lambda: dict(Material.objects.filter(
                pk__in=[self.pdf.id, self.doc.id],
            ).values_list('pk', 'review_status'))).result()
            notes = executor.submit(lambda: Material.objects.get(pk=self.doc.id).review_notes).result()
        self.assertEqual(states[self.pdf.id], 'approved')
        self.assertEqual(states[self.doc.id], 'rejected')
        self.assertEqual(notes, '请补充教师信息')
