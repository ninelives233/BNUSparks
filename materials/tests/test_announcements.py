import json

from django.test import TestCase
from django.utils import timezone

from ..models import Announcement, Notification, UserProfile
from .helpers import _make_jwt, create_user


class AnnouncementApiTest(TestCase):
    def setUp(self):
        self.admin = create_user('ann_admin', role=UserProfile.Role.SUPER_ADMIN)
        self.mod = create_user('ann_mod', role=UserProfile.Role.MODERATOR)
        self.user = create_user('ann_user', role=UserProfile.Role.USER)
        self.url = '/api/announcements/'

    def headers(self, user):
        return {'HTTP_AUTHORIZATION': 'Bearer ' + _make_jwt(user.id)} if user else {}

    def write(self, method, user, data, aid=None):
        return getattr(self.client, method)(self.url + (str(aid) + '/' if aid else ''),
            data=json.dumps(data), content_type='application/json', **self.headers(user))

    def test_get_latest_popup_independent_of_limit_and_published(self):
        old = Announcement.objects.create(title='popup', content='old', publisher=self.admin, is_popup=True)
        newer = Announcement.objects.create(title='normal', content='new', publisher=self.admin)
        Announcement.objects.create(title='hidden', content='x', publisher=self.admin, is_popup=True, is_published=False)
        data = self.client.get(self.url + '?limit=1').json()['data']
        self.assertEqual([x['id'] for x in data['items']], [newer.id])
        self.assertEqual(data['popup']['id'], old.id)
        self.assertEqual(data['popup']['popup_action'], 'announcements')
        self.assertFalse(data['is_admin'])
        only = self.client.get(self.url + '?popup_only=1', **self.headers(self.mod)).json()['data']
        self.assertEqual(set(only), {'popup', 'is_admin'})
        self.assertTrue(only['is_admin'])
        old.is_popup = False
        old.save()
        self.assertIsNone(self.client.get(self.url).json()['data']['popup'])

    def test_same_time_popup_order_by_id(self):
        a = Announcement.objects.create(title='a', content='x', publisher=self.admin, is_popup=True)
        b = Announcement.objects.create(title='b', content='x', publisher=self.admin, is_popup=True)
        Announcement.objects.filter(pk__in=[a.pk, b.pk]).update(created_at=timezone.now())
        self.assertEqual(self.client.get(self.url).json()['data']['popup']['id'], b.id)

    def test_post_patch_and_delete_without_duplicate_notifications(self):
        payload = {'title': ' title ', 'content': ' body ', 'is_popup': True,
                   'popup_summary': 'summary', 'popup_action': 'upload', 'external_url': 'https://example.com/path'}
        self.assertEqual(self.write('post', self.mod, payload).status_code, 200)
        a = Announcement.objects.get()
        self.assertEqual((a.title, a.popup_action, a.external_url), ('title', 'upload', 'https://example.com/path'))
        notifications = Notification.objects.count()
        self.assertEqual(notifications, 2)
        response = self.write('patch', self.admin, {'title': 'changed', 'is_popup': False, 'external_url': ''}, a.id)
        self.assertEqual(response.status_code, 200)
        a.refresh_from_db()
        self.assertEqual((a.title, a.is_popup, a.external_url), ('changed', False, ''))
        self.assertEqual(Notification.objects.count(), notifications)
        self.assertEqual(self.client.delete(self.url + str(a.id) + '/', **self.headers(self.mod)).status_code, 200)
        self.assertFalse(Announcement.objects.exists())

    def test_invalid_inputs_are_atomic(self):
        a = Announcement.objects.create(title='original', content='x', publisher=self.admin)
        for value in ['javascript:alert(1)', 'data:text/html,x', '/relative', 'https://', 'https://example.com/' + 'x' * 500, 'https://example.com/ bad', 'https://example.com\\@evil.com']:
            with self.subTest(value=value):
                self.assertEqual(self.write('post', self.admin, {'title': 'x', 'content': 'x', 'external_url': value}).status_code, 400)
                self.assertEqual(self.write('patch', self.admin, {'title': 'changed', 'external_url': value}, a.id).status_code, 400)
        for fields in [{'popup_action': 'bad'}, {'is_popup': 'false'}, {'title': ''}, {'content': None}]:
            self.assertEqual(self.write('patch', self.admin, fields, a.id).status_code, 400)
        a.refresh_from_db()
        self.assertEqual(a.title, 'original')
        self.assertEqual(Announcement.objects.count(), 1)

    def test_defaults_and_malformed_payloads(self):
        self.assertEqual(self.write('post', self.admin, {'title': 'default', 'content': 'body'}).status_code, 200)
        a = Announcement.objects.get()
        self.assertEqual((a.is_popup, a.popup_summary, a.popup_action, a.external_url),
                         (False, '', 'announcements', ''))
        for raw in ('{', '[]', 'null'):
            self.assertEqual(self.client.post(self.url, data=raw, content_type='application/json', **self.headers(self.admin)).status_code, 400)
        self.assertEqual(self.write('patch', self.mod, {'popup_action': 'upload', 'popup_summary': 'short', 'external_url': 'http://example.org'}, a.id).status_code, 200)
        a.refresh_from_db()
        self.assertEqual((a.popup_action, a.popup_summary, a.external_url), ('upload', 'short', 'http://example.org'))

    def test_permissions_and_methods(self):
        a = Announcement.objects.create(title='a', content='x', publisher=self.admin)
        for user, status in [(None, 401), (self.user, 403)]:
            self.assertEqual(self.write('post', user, {'title': 'x', 'content': 'x'}).status_code, status)
            self.assertEqual(self.write('patch', user, {'is_popup': True}, a.id).status_code, status)
            self.assertEqual(self.client.delete(self.url + str(a.id) + '/', **self.headers(user)).status_code, status)
        self.assertEqual(self.client.put(self.url, **self.headers(self.admin)).status_code, 405)
        self.assertEqual(self.client.put(self.url + str(a.id) + '/', **self.headers(self.admin)).status_code, 405)
