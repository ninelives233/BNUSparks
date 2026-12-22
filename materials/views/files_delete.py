"""
BNU Sparks · 木铎星火 — 文件删除 / 详情 API

delete, detail
"""

import json

from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import csrf_exempt
from django.contrib.auth.models import User
from django.db.models import Count, F
from django.db import transaction

from ..models import Course, CourseCategory
from ..services.course_visibility import education_for_user, visible_category_ids
from ..services.accelerator import latest_task, sync_payload
from .utils_course_tree import _follow_merge, _get_category_preload, _get_courses_in_category
from .utils import (
    _err, _ok, _get_or_create_profile,
    _check_moderator_access, _user_can_edit_material,
    _perform_soft_delete, _perform_hard_cleanup, _safe_delete_media_file, _purge_expired_trash, TrashStageError,
    _create_notification,
    require_login,
    UserProfile, Material, Notification, course_display_names,
)


def _detail_course_navigation(user, request, course):
    if not course:
        return '', None
    course = _follow_merge(course)
    rows = list(CourseCategory.objects.order_by('order', 'id').values(
        'id', 'parent_id', 'name', 'education_level', 'course_id', 'course_text', 'is_divider',
    ))
    visible = visible_category_ids(rows, education_for_user(user, request))
    by_id = {row['id']: row for row in rows}
    parents = {row['parent_id'] for row in rows if row['id'] in visible}
    merged = dict(Course.objects.values_list('id', 'merged_into_id'))

    def canonical_id(course_id):
        seen = set()
        while merged.get(course_id) and merged[course_id] not in seen:
            seen.add(course_id)
            course_id = merged[course_id]
        return course_id

    profile = getattr(user, 'profile', None)
    major = getattr(profile, 'identity_major', '')
    college = getattr(profile, 'identity_college', '')
    course_code_upper = (course.code or '').upper()
    matches = []
    for row in rows:
        if row['id'] not in visible or row['id'] in parents or row['is_divider']:
            continue
        fk_match = bool(row['course_id'] and canonical_id(row['course_id']) == course.id)
        text_match = False
        if not row['course_id'] and row['course_text']:
            raw_text = row['course_text'].strip().upper()
            prefix = raw_text.replace('*', '').replace('-', '')
            text_match = bool(
                course_code_upper and (
                    course_code_upper == raw_text
                    or (prefix and course_code_upper.startswith(prefix))
                )
            )
        if not (fk_match or text_match):
            continue
        path = [row]
        while path[-1]['parent_id'] in by_id:
            path.append(by_id[path[-1]['parent_id']])
        path.reverse()
        root = path[0]['name']
        if root not in ('通识课', '专业课'):
            continue
        names = [node['name'] for node in path[1:-1]]
        rank = 0 if root == '专业课' and major and major in names[1:] else (
            1 if root == '专业课' and college and names and names[0] == college else 2
        )
        matches.append((rank, row['id'], root))
    if not matches:
        return course.course_type, None
    rank, category_id, root = min(matches, key=lambda match: (match[0], match[1]))
    return ('general' if root == '通识课' else 'major'), category_id


def _scope_matched_moderators(material, actor, include_super_admin=False):
    """删除资料时应通知的版主/小版主（按资料所属学院匹配管辖范围，与
    管理后台「删除记录」的可见范围一致）。include_super_admin 时总管理员始终包含。
    不含 actor，去重返回 User 列表。"""
    college_id = material.course.college_id if material.course else None
    course = material.course
    preload = _get_category_preload() if course else None
    cat_by_id = preload['cat_by_id'] if preload else {}

    def _in_moderated_sections(profile):
        if course is None:
            return False
        for cat_id in profile.moderated_sections.values_list("id", flat=True):
            cat = cat_by_id.get(cat_id)
            if cat is not None and course in _get_courses_in_category(cat):
                return True
        return False

    roles = [UserProfile.Role.MODERATOR, UserProfile.Role.SUB_MODERATOR]
    if include_super_admin:
        roles.append(UserProfile.Role.SUPER_ADMIN)
    qs = User.objects.filter(
        profile__role__in=roles
    ).exclude(id=actor.id).distinct()
    recipients = []
    seen = set()
    for u in qs:
        p = _get_or_create_profile(u)
        in_scope = False
        if p.role == UserProfile.Role.SUPER_ADMIN:
            in_scope = True  # 总管理员全局可见，始终通知
        elif p.role == UserProfile.Role.MODERATOR:
            if college_id and p.managed_majors.filter(id=college_id).exists():
                in_scope = True
            if p.can_moderate_general and course and course.course_type == 'general':
                in_scope = True
            if not in_scope and _in_moderated_sections(p):
                in_scope = True
        else:  # SUB_MODERATOR
            if _in_moderated_sections(p):
                in_scope = True
        if in_scope and u.id not in seen:
            seen.add(u.id)
            recipients.append(u)
    return recipients


@csrf_exempt
@require_login
def api_file_delete(request, file_id):
    """DELETE /api/files/<id>/delete/ — 删除文件（软删除：物理文件移入暂存，48h 内可恢复）"""
    if request.method != "DELETE":
        return _err("仅支持 DELETE", 405)

    _purge_expired_trash()  # 顺带清理超期暂存文件

    material = get_object_or_404(Material, id=file_id)
    profile = _get_or_create_profile(request.user)

    # 自己上传的文件始终可删
    is_self_delete = material.uploader_id == request.user.id

    if profile.role == UserProfile.Role.SUPER_ADMIN:
        pass
    elif material.uploader_id == request.user.id:
        pass  # 自己上传的始终允许
    elif profile.role in (UserProfile.Role.MODERATOR, UserProfile.Role.SUB_MODERATOR):
        try:
            _check_moderator_access(request.user, material)
        except Exception:
            return _err("无权删除该资料", 403)
    else:
        return _err("无权删除该资料", 403)

    try:
        body = json.loads(request.body) if request.body else {}
    except Exception:
        body = {}
    delete_reason = body.get("reason", "")

    if material.review_status != "approved":
        try:
            _perform_hard_cleanup(material)
        except Exception:
            return _err("删除失败，资料与文件均已保留", 500)
        return _ok({"message": "文件已删除"})

    # 删除前保存通知所需对象和文本；Material.delete() 后不能再依赖 ORM 关系查询。
    course = material.course
    uploader = material.uploader
    snapshot = {
        "title": material.title,
        "course_code": course.code if course else "",
        "course_name": course.name if course else "未知课程",
        "uploader_name": material.uploader_name or request.user.username,
    }
    moderator_recipients = (
        _scope_matched_moderators(material, request.user)
        if not is_self_delete and course else []
    )
    self_delete_admins = (
        _scope_matched_moderators(material, request.user, include_super_admin=True)
        if is_self_delete else []
    )

    try:
        _perform_soft_delete(material, request.user, delete_reason=delete_reason)
    except TrashStageError:
        return _err("文件暂存失败，资料未删除；请稍后重试", 500)
    except Exception:
        return _err("删除失败，资料与文件均已保留", 500)

    # 通知为 best-effort：material 行已删，不再带 material FK（删后 FK 悬空无意义），
    # 用快照的 course_code/course_name 落库；通知失败不回滚删除、不产生幽灵。
    try:
        # 非自删时通知辖区的版主/小版主（按资料所属学院匹配管辖范围）
        if not is_self_delete and course:
            for u in moderator_recipients:
                _create_notification(
                    recipient=u,
                    type=Notification.Type.FILE_DELETED,
                    title="辖区内的资料被删除",
                    message=f"管理员{request.user.first_name or request.user.username}删除了你辖区内的资料「{snapshot['title']}」（{snapshot['course_name']}）。",
                    course_code=snapshot["course_code"],
                    course_name=snapshot["course_name"],
                    triggered_by=request.user,
                )

        if not is_self_delete and delete_reason and uploader and uploader.id != request.user.id:
            _create_notification(
                recipient=uploader,
                type=Notification.Type.FILE_DELETED,
                title="你的资料被管理员删除",
                message=f"管理员{request.user.first_name or request.user.username}删除了你的资料「{snapshot['title']}」（{snapshot['course_name']}）。\n删除理由：{delete_reason}\n你可以在此课程目录下重新上传。",
                course_code=snapshot["course_code"],
                course_name=snapshot["course_name"],
                triggered_by=request.user,
            )

        if is_self_delete:
            _create_notification(
                recipient=request.user,
                type=Notification.Type.FILE_DELETED,
                title="你删除了资料",
                message=f"你已删除资料「{snapshot['title']}」（{snapshot['course_name']}）。",
                course_code=snapshot["course_code"],
                course_name=snapshot["course_name"],
            )
            for admin in self_delete_admins:
                _create_notification(
                    recipient=admin,
                    type=Notification.Type.FILE_DELETED,
                    title="用户自行删除资料",
                    message=f"用户 {snapshot['uploader_name']} 删除了资料「{snapshot['title']}」（{snapshot['course_name']}）。",
                    course_code=snapshot["course_code"],
                    course_name=snapshot["course_name"],
                    triggered_by=request.user,
                )
    except Exception:
        pass

    return _ok({"message": "文件已删除"})


@csrf_exempt
@require_login
def api_file_withdraw(request, file_id):
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    material = get_object_or_404(Material, id=file_id)
    if material.uploader_id != request.user.id:
        return _err("无权撤回该资料", 403)
    with transaction.atomic():
        file_path = material.file_path
        deleted_count, _ = Material.objects.filter(
            id=material.id, uploader_id=request.user.id, review_status="pending"
        ).delete()
        if not deleted_count:
            current = Material.objects.filter(id=file_id).first()
            if current and current.review_status == "approved":
                return _err("该资料已通过审核，刷新后可在「已发布」中删除", 409)
            if current and current.review_status == "rejected":
                return _err("该资料已被驳回，请在「已驳回」中处理", 409)
            return _err("文件不存在", 404)
        transaction.on_commit(lambda: _safe_delete_media_file(file_path))
    return _ok({"message": "已撤回上传"})


@require_login
def api_file_detail(request, file_id):
    """GET /api/files/<id>/ — 返回单个文件的完整信息"""
    if request.method != "GET":
        return _err("仅支持 GET", 405)
    material = get_object_or_404(
        Material.objects.select_related("material_type", "course", "uploader", "creation_request").annotate(
            favorite_count=Count("favorited_by")
        ),
        id=file_id,
    )
    user = request.user
    # v=XXX：未批准资料（pending/rejected）仅上传者本人 / 辖区管理员可见，
    # 其他登录用户一律 404，防元数据被枚举（标题/教师/描述等）。
    if material.review_status != "approved":
        can_view = user.is_authenticated and material.uploader_id == user.id
        if not can_view and user.is_authenticated:
            try:
                _check_moderator_access(user, material)
                can_view = True
            except Exception:
                can_view = False
        if not can_view:
            return _err("文件不存在", 404)
    from ..models import Favorite
    is_favorited = Favorite.objects.filter(user=user, material=material).exists() if user.is_authenticated else False
    rs = material.review_status
    uploader_profile = getattr(material.uploader, 'profile', None) if material.uploader else None
    # 课程名与导航树一致（重命名目录只改 CourseCategory.name，不同步 Course.name）
    tree_course_name = (
        course_display_names(
            [material.course_id], education=education_for_user(user, request)
        ).get(material.course_id)
        if material.course_id else None
    )
    course_type, category_id = _detail_course_navigation(user, request, material.course)
    return _ok({
        "id": material.id,
        "title": material.title,
        "file_name": material.file_name,
        "file_size": material.file_size,
        "file_type": material.material_type.name if material.material_type else (material.file_type or "其他"),
        "user_material_type": material.material_type.name if material.material_type else "",
        "uploader": (material.uploader.first_name if material.uploader else material.uploader_name) or "匿名",
        "uploader_id": material.uploader_id or 0,
        "uploader_avatar": uploader_profile.avatar.url if uploader_profile and uploader_profile.avatar else "",
        "teacher": material.teacher,
        "description": material.description or "",
        "course_name": tree_course_name or (material.course.name if material.course else ""),
        "course_code": material.course.code if material.course else "",
        "course_type": course_type,
        "category_id": category_id,
        "view_count": material.view_count,
        "download_count": material.download_count,
        "favorite_count": getattr(material, "favorite_count", 0),
        "is_favorited": is_favorited,
        "created_at": material.created_at.strftime("%Y-%m-%d") if material.created_at else "",
        "review_status": rs,
        "creation_request_id": material.creation_request_id,
        "creation_request_status": material.creation_request.status if material.creation_request_id else "",
        "is_uploader": user.is_authenticated and material.uploader_id == user.id,
        "can_download": material.is_approved or (user.is_authenticated and material.uploader_id == user.id),
        "can_delete": user.is_authenticated and _user_can_edit_material(user, material),
        "is_approved": material.is_approved,
        "is_pinned": material.is_pinned,
        **sync_payload(material, task=latest_task(material)),
    })


@csrf_exempt
@require_login
def api_file_view(request, file_id):
    """POST /api/files/<id>/view/ — 记录一次已审核资料详情页浏览。"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)

    material = Material.objects.filter(
        id=file_id, review_status="approved",
    ).first()
    if not material:
        return _err("文件不存在", 404)

    # 资料浏览量采用 PV 口径：每次成功打开详情页计一次；F() 保证并发打开不丢计数。
    Material.objects.filter(id=material.id).update(view_count=F("view_count") + 1)
    material.refresh_from_db(fields=["view_count"])
    return _ok({"view_count": material.view_count})
