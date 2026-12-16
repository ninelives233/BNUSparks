"""Public announcements and moderator management."""

import json
from urllib.parse import urlsplit

from django.contrib.auth.models import User
from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import csrf_exempt

from .utils import (
    _err, _ok, _get_user, _get_or_create_profile,
    require_login, UserProfile, Announcement, Notification,
)


def _serialize_announcement(a):
    profile = getattr(a.publisher, 'profile', None) if a.publisher else None
    return {
        'id': a.id, 'title': a.title, 'content': a.content,
        'publisher_name': (a.publisher.first_name or a.publisher.username) if a.publisher else '管理员',
        'publisher_id': a.publisher_id,
        'publisher_avatar': profile.avatar.url if profile and profile.avatar else None,
        'created_at': a.created_at.strftime('%Y-%m-%d %H:%M') if a.created_at else '',
        'is_published': a.is_published, 'is_popup': a.is_popup,
        'popup_summary': a.popup_summary, 'popup_action': a.popup_action,
        'external_url': a.external_url,
    }


def _validate_external_url(raw_url):
    if not isinstance(raw_url, str) or len(raw_url) > 500:
        return False
    if not raw_url:
        return True
    if any(c.isspace() or ord(c) < 32 for c in raw_url) or '\\' in raw_url:
        return False
    try:
        parsed = urlsplit(raw_url)
        return parsed.scheme.lower() in ('http', 'https') and bool(parsed.netloc) and bool(parsed.hostname)
    except ValueError:
        return False


def _parse_fields(request, partial=False):
    try:
        body = json.loads(request.body)
    except (ValueError, UnicodeDecodeError):
        return None, _err('请求格式错误')
    if not isinstance(body, dict):
        return None, _err('请求格式错误')
    fields = {}
    for name in ('title', 'content', 'popup_summary', 'popup_action', 'external_url'):
        if name not in body:
            continue
        if not isinstance(body[name], str):
            return None, _err('字段格式错误')
        fields[name] = body[name].strip()
    if not partial and (not fields.get('title') or not fields.get('content')):
        return None, _err('标题和内容不能为空')
    if any(name in fields and not fields[name] for name in ('title', 'content')):
        return None, _err('标题和内容不能为空')
    if len(fields.get('title', '')) > 200:
        return None, _err('标题过长')
    if fields.get('popup_action', 'announcements') not in ('announcements', 'upload'):
        return None, _err('弹窗主操作无效')
    if not _validate_external_url(fields.get('external_url', '')):
        return None, _err('关联链接无效')
    if 'is_popup' in body:
        if not isinstance(body['is_popup'], bool):
            return None, _err('弹窗展示状态无效')
        fields['is_popup'] = body['is_popup']
    return fields, None


def _is_moderator(user):
    return bool(user and _get_or_create_profile(user).role in (
        UserProfile.Role.MODERATOR, UserProfile.Role.SUPER_ADMIN,
    ))


@csrf_exempt
def api_announcements(request):
    if request.method == 'GET':
        qs = Announcement.objects.filter(is_published=True).select_related(
            'publisher', 'publisher__profile',
        ).order_by('-created_at', '-id')
        popup = qs.filter(is_popup=True).first()
        result = {'popup': _serialize_announcement(popup) if popup else None,
                  'is_admin': _is_moderator(_get_user(request))}
        if request.GET.get('popup_only') != '1':
            raw_limit = request.GET.get('limit')
            if raw_limit:
                try:
                    qs = qs[:max(1, min(int(raw_limit), 100))]
                except (TypeError, ValueError):
                    pass
            result['items'] = [_serialize_announcement(a) for a in qs]
        return _ok(result)
    if request.method == 'POST':
        user = _get_user(request)
        if user is None:
            return _err('请先登录', 401)
        if not _is_moderator(user):
            return _err('权限不足', 403)
        fields, error = _parse_fields(request)
        if error:
            return error
        announcement = Announcement.objects.create(publisher=user, is_published=True, **fields)
        active_users = User.objects.filter(is_active=True).exclude(id=user.id)
        notifications = [Notification(recipient=u, type='announcement', title=announcement.title,
                                      message=announcement.content[:200], triggered_by=user)
                         for u in active_users]
        if notifications:
            Notification.objects.bulk_create(notifications)
        return _ok({'message': '公告已发布'})
    return _err('仅支持 GET/POST', 405)


@csrf_exempt
@require_login
def api_announcement_delete(request, aid):
    """Keep the original route and import name for DELETE and PATCH."""
    if request.method not in ('DELETE', 'PATCH'):
        return _err('仅支持 DELETE/PATCH', 405)
    if not _is_moderator(request.user):
        return _err('权限不足', 403)
    announcement = get_object_or_404(Announcement, id=aid)
    if request.method == 'DELETE':
        announcement.delete()
        return _ok({'message': '公告已删除'})
    fields, error = _parse_fields(request, partial=True)
    if error:
        return error
    if fields:
        Announcement.objects.filter(pk=aid).update(**fields)
        announcement.refresh_from_db()
    return _ok({'message': '公告已更新', 'announcement': _serialize_announcement(announcement)})
