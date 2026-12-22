"""BNU Sparks · 木铎星火 — 通知 API"""

from django.views.decorators.csrf import csrf_exempt
from django.db.models import Q

from django.shortcuts import get_object_or_404

from ..models import Course, CourseCreationRequest
from .utils import (
    _err, _ok, _follow_merge, _normalize_course_code,
    _normalized_course_code_expression, require_login, Notification,
)


def _resolve_notification_course_types(items):
    """批量解析通知对应课程的 course_type，供前端区分公共课/专业课。"""
    unresolved_codes = set()
    for n in items:
        if n.material_id and n.material.course_id:
            continue
        code = _normalize_course_code(n.course_code)
        if code:
            unresolved_codes.add(code)
    code_type_map = {}
    if unresolved_codes:
        matched_courses = list(
            Course.objects.select_related("merged_into").annotate(
                _norm_code=_normalized_course_code_expression()
            ).filter(_norm_code__in=unresolved_codes).order_by("id")
        )
        for c in matched_courses:
            primary = _follow_merge(c) or c
            code_type_map.setdefault(c._norm_code, primary.course_type or "")
        remaining = unresolved_codes - set(code_type_map)
        if remaining:
            for req in CourseCreationRequest.objects.annotate(
                _norm_code=_normalized_course_code_expression("course_code")
            ).filter(_norm_code__in=remaining).order_by("-created_at", "-id"):
                code_type_map.setdefault(req._norm_code, req.course_type or "")
    result = {}
    for n in items:
        if n.material_id and n.material.course_id:
            result[n.id] = n.material.course.course_type or ""
        else:
            norm = _normalize_course_code(n.course_code)
            result[n.id] = code_type_map.get(norm, "") if norm else ""
    return result


@csrf_exempt
@require_login
def api_notifications(request):
    """GET /auth/notifications/ — 通知列表（返回 {list, unread_count}）
       POST /auth/notifications/ — 全部标为已读
       DELETE /auth/notifications/ — 清空所有通知"""
    if request.method == "GET":
        # 徽章轮询的 count-only 分支（?count_only=1）：只查权威未读数，
        # 不取列表、不分页——省掉徽章请求里多余的两条 count 和列表查询。
        if request.GET.get("count_only") == "1":
            unread = Notification.objects.filter(
                recipient=request.user, is_read=False).count()
            return _ok({
                "unread_count": unread,
                "total": unread,
                "page": 1,
                "total_pages": 1,
                "list": [],
            })
        all_notifs = Notification.objects.filter(recipient=request.user)
        global_total = all_notifs.count()
        unread = all_notifs.filter(is_read=False).count()
        notifs = all_notifs.order_by("-created_at")
        qa = Q()
        for word in ("问答", "回答", "提问", "论坛", "删除的问题", "申请删除的问题", "删除的回答", "申请删除的回答"):
            qa |= Q(title__contains=word) | Q(message__contains=word)
        tab = request.GET.get("tab", "all")
        if tab == "unread":
            notifs = notifs.filter(is_read=False)
        elif tab == "qa":
            notifs = notifs.filter(qa)
        elif tab == "review":
            notifs = notifs.filter(type__in=["approved", "rejected", "disagree", "new_pending", "file_deleted"]).exclude(qa)
        elif tab == "system":
            notifs = notifs.filter(type__in=["announcement", "feedback", "merge_alert", "report", "report_alert", "report_result", "report_escalated", "report_malicious", "operation"]).exclude(qa)

        # 徽标轮询只取未读，减少负载（?unread_only=1）
        if request.GET.get("unread_only") == "1":
            notifs = notifs.filter(is_read=False)
        # v=164.1：分页（每页 20）。抽屉仍取第 1 页，但用 total/unread_count 保证总数正确
        try:
            page = int(request.GET.get("page", "1"))
        except (TypeError, ValueError):
            page = 1
        per_page = 20
        total = notifs.count()
        total_pages = max(1, (total + per_page - 1) // per_page)
        page = max(1, min(page, total_pages))
        start = (page - 1) * per_page
        page_items = list(
            notifs[start:start + per_page].select_related("material", "material__course")
        )
        course_types = _resolve_notification_course_types(page_items)
        return _ok({
            "unread_count": unread,
            "global_total": global_total,
            "total": total,
            "page": page,
            "total_pages": total_pages,
            "list": [{
                "id": n.id,
                "type": n.type,
                "title": n.title,
                "message": n.message,
                "is_read": n.is_read,
                "material_id": n.material_id,
                "course_code": n.course_code,
                "course_name": n.course_name,
                "course_type": course_types.get(n.id, ""),
                "created_at": n.created_at.strftime("%Y-%m-%d %H:%M"),
            } for n in page_items],
        })

    elif request.method == "POST":
        Notification.objects.filter(recipient=request.user, is_read=False).update(is_read=True)
        return _ok({"message": "全部已读"})

    elif request.method == "DELETE":
        Notification.objects.filter(recipient=request.user).delete()
        return _ok({"message": "已清空"})

    return _err("不支持的操作", 405)


@csrf_exempt
@require_login
def api_notification_read(request, nid):
    """POST /auth/notifications/{nid}/read/ — 单条标记已读
       DELETE /auth/notifications/{nid}/read/ — 单条删除"""
    notif = get_object_or_404(Notification, id=nid, recipient=request.user)
    if request.method == "POST":
        notif.is_read = True
        notif.save(update_fields=["is_read"])
        return _ok({"message": "已读"})
    elif request.method == "DELETE":
        notif.delete()
        return _ok({"message": "已删除"})
    return _err("不支持的操作", 405)
