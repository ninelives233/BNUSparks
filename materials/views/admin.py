"""
BNU Sparks · 木铎星火 — 管理员 API

admin-users, set-role, sections, auto-approve-toggle
"""

import json

from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import csrf_exempt
from django.contrib.auth.models import User
from django.db import connection
from django.db.models import Q, Count

from .utils import (
    _err, _ok, _get_or_create_profile, _safe_int,
    require_login, require_role, UserProfile, CourseCategory, College, DownloadRecord, Material,
)


def _coerce_int_list(values):
    """把请求体里的 id 列表安全转为 int 列表（丢弃非数值项，防 500）"""
    out = []
    for v in values or []:
        try:
            out.append(int(v))
        except (TypeError, ValueError):
            continue
    return out


@require_role(UserProfile.Role.SUPER_ADMIN)
def api_admin_users(request):
    """GET /api/admin/users/ — 用户列表（仅 super_admin）"""
    # 先筛选和分页，再对当前页的用户做三次小范围聚合。
    # 旧实现把 uploads 与 download_records 同时 JOIN 后再 COUNT(DISTINCT)，
    # 用户上传/访问记录较多时会产生巨大的中间结果，拖慢整个列表查询。
    qs = User.objects.filter(is_active=True).order_by("-date_joined")
    search = request.GET.get("search", "").strip()
    if search:
        qs = qs.filter(
            Q(first_name__icontains=search) |
            Q(email__icontains=search) |
            Q(username__icontains=search)
        )
    # 角色分类：admin = 管理员（版主/小版主/总管理员），user = 普通用户
    role_filter = request.GET.get("role", "").strip()
    if role_filter == "admin":
        qs = qs.filter(profile__role__in=[
            UserProfile.Role.SUB_MODERATOR, UserProfile.Role.MODERATOR, UserProfile.Role.SUPER_ADMIN,
        ])
    elif role_filter == "user":
        qs = qs.filter(profile__role=UserProfile.Role.USER)
    education_filter = request.GET.get("education", "").strip()
    if education_filter:
        qs = qs.filter(profile__identity_education=education_filter)
    college_filter = request.GET.get("college", "").strip()
    if college_filter:
        qs = qs.filter(profile__identity_college=college_filter)
    page = _safe_int(request.GET.get("page"), 1, lo=1)
    per_page = 20
    total = qs.count()
    total_pages = max(1, (total + per_page - 1) // per_page)
    page = max(1, min(page, total_pages))
    offset = (page - 1) * per_page

    def _profile_of(u):
        try:
            return u.profile
        except Exception:
            return None  # 极少数无 profile 的用户，安全兜底

    page_users = list(qs[offset:offset + per_page].select_related(
        'profile'
    ).prefetch_related(
        'profile__managed_majors', 'profile__moderated_sections'
    ))
    user_ids = [u.id for u in page_users]
    material_counts = dict(
        Material.objects.filter(uploader_id__in=user_ids)
        .values('uploader_id').annotate(count=Count('id'))
        .values_list('uploader_id', 'count')
    )
    download_counts = dict(
        DownloadRecord.objects.filter(
            user_id__in=user_ids,
            activity_type__in=(
                DownloadRecord.ActivityType.LEGACY,
                DownloadRecord.ActivityType.DOWNLOAD,
            ),
        ).values('user_id').annotate(count=Count('id'))
        .values_list('user_id', 'count')
    )
    preview_counts = dict(
        DownloadRecord.objects.filter(
            user_id__in=user_ids,
            activity_type=DownloadRecord.ActivityType.PREVIEW,
        ).values('user_id').annotate(count=Count('id'))
        .values_list('user_id', 'count')
    )

    def _serialize_user(u):
        p = _profile_of(u)
        return {
            "id": u.id,
            "nickname": u.first_name or u.username,
            "email": u.email,
            "avatar_url": p.avatar.url if p and p.avatar else "",
            "role": p.role if p else UserProfile.Role.USER,
            "date_joined": u.date_joined.strftime("%Y-%m-%d"),
            # 与访问流水使用同一组字段，方便名单在昵称下直接展示身份副行。
            "education": p.identity_education if p else "",
            "college": p.identity_college if p else "",
            "major": p.identity_major if p else "",
            "material_count": material_counts.get(u.id, 0),
            "download_count": download_counts.get(u.id, 0),
            "preview_count": preview_counts.get(u.id, 0),
            "auto_approve": p.auto_approve if p else False,
            "can_auto_approve": p.can_auto_approve if p else False,
            "can_moderate_general": p.can_moderate_general if p else False,
            "can_moderate_qa": p.can_moderate_qa if p else False,
            "managed_majors_info": [
                {"id": c.id, "name": c.name} for c in p.managed_majors.all()
            ] if p else [],
            "moderated_sections_info": [
                {"id": cat.id, "name": cat.name, "parent_id": cat.parent_id}
                for cat in p.moderated_sections.all()
            ] if p else [],
        }

    return _ok({
        "users": [_serialize_user(u) for u in page_users],
        "total": total,
        "page": page,
        "total_pages": total_pages,
    })


@csrf_exempt
@require_role(UserProfile.Role.SUPER_ADMIN)
def api_admin_set_role(request, uid):
    """POST /api/admin/users/<uid>/role/ — 设置用户角色"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    try:
        body = json.loads(request.body)
    except json.JSONDecodeError:
        return _err("请求格式错误")

    new_role = body.get("role", "").strip()
    valid_roles = {UserProfile.Role.USER, UserProfile.Role.SUB_MODERATOR,
                   UserProfile.Role.MODERATOR, UserProfile.Role.SUPER_ADMIN}
    if new_role not in valid_roles:
        return _err("无效的角色")

    target_user = get_object_or_404(User, id=uid)
    profile = _get_or_create_profile(target_user)

    # 清理旧权限
    profile.moderated_sections.clear()
    profile.managed_majors.clear()
    profile.can_moderate_general = False
    profile.can_moderate_qa = False
    profile.auto_approve = False

    profile.role = new_role
    profile.save()

    # 设置新权限（前端在弹窗中提交的管辖范围数据）
    # 先过滤出真实存在的 id 再 set，避免无效 id 触发 M2M ValueError 500
    if new_role == UserProfile.Role.MODERATOR:
        managed_majors = body.get("managed_majors", [])
        if managed_majors:
            valid = list(College.objects.filter(
                id__in=_coerce_int_list(managed_majors)
            ).values_list("id", flat=True))
            profile.managed_majors.set(valid)
        moderated_sections = body.get("moderated_sections", [])
        if moderated_sections:
            valid = list(CourseCategory.objects.filter(
                id__in=_coerce_int_list(moderated_sections)
            ).values_list("id", flat=True))
            profile.moderated_sections.set(valid)
        if body.get("can_moderate_general", False):
            profile.can_moderate_general = True
        if body.get("can_moderate_qa", False):
            profile.can_moderate_qa = True
        profile.save()

    elif new_role == UserProfile.Role.SUB_MODERATOR:
        moderated_sections = body.get("moderated_sections", [])
        if moderated_sections:
            valid = list(CourseCategory.objects.filter(
                id__in=_coerce_int_list(moderated_sections)
            ).values_list("id", flat=True))
            profile.moderated_sections.set(valid)
        if body.get("can_moderate_qa", False):
            profile.can_moderate_qa = True
        profile.save()

    return _ok({"message": f"已设置 {target_user.first_name or target_user.username} 为 {new_role}"})


@require_role(UserProfile.Role.SUPER_ADMIN)
def api_admin_sections(request):
    """GET /api/admin/sections/ — 板块列表（含管辖分配数据，内存组装版）"""
    # 一次性加载所有节点，在内存中按 parent_id 组装
    all_nodes = CourseCategory.objects.all().order_by('order')
    child_map = {}
    for n in all_nodes:
        pid = n.parent_id if n.parent_id else None
        child_map.setdefault(pid, []).append(n)

    def build_tree(parent_id=None, depth=0):
        result = []
        for cat in child_map.get(parent_id, []):
            node = {
                "id": cat.id,
                "name": cat.name or "(未命名)",
                "icon": cat.icon_class or "",
                "is_divider": cat.is_divider,
                "education_level": cat.education_level or "",
                "order": cat.order,
                "depth": depth,
            }
            if cat.is_divider:
                node["type"] = "divider"
            else:
                node["type"] = "folder"
            children = child_map.get(cat.id)
            if children:
                node["children"] = build_tree(cat.id, depth + 1)
            result.append(node)
        return result

    all_mods = UserProfile.objects.filter(
        role__in=[UserProfile.Role.MODERATOR, UserProfile.Role.SUB_MODERATOR]
    ).select_related("user")

    return _ok({
        "tree": build_tree(None),
        "moderators": [
            {
                "id": pu.id,
                "user_id": pu.user.id,
                "name": pu.user.first_name or pu.user.username,
                "role": pu.role,
            }
            for pu in all_mods
        ],
    })


@csrf_exempt
@require_role(UserProfile.Role.SUPER_ADMIN)
def api_admin_auto_approve_toggle(request, uid):
    """POST /api/admin/users/<uid>/auto-approve/ — 授予/回收「自行开启自动托管」权（仅总管理员）

    权限模型：超管授权 + 版主自开。
    body.can_auto_approve:
      true  → can_auto_approve=True（授权，被授权者可在待审页经 /api/moderation/auto-approve/
              自行开关 auto_approve）
      false → can_auto_approve=False 且强制 auto_approve=False（回收即停用）
    响应返回 {can_auto_approve, auto_approve} 两个字段。
    """
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    try:
        body = json.loads(request.body)
    except json.JSONDecodeError:
        body = {}

    target = get_object_or_404(User, id=uid)
    target_profile = _get_or_create_profile(target)

    # 非管理员角色不能开启自动托管
    if target_profile.role not in (UserProfile.Role.MODERATOR, UserProfile.Role.SUB_MODERATOR):
        return _err("仅版主/小版主可开启自动托管", 400)

    new_gate = bool(body.get("can_auto_approve", False))
    target_profile.can_auto_approve = new_gate
    if not new_gate:
        target_profile.auto_approve = False
    target_profile.save(update_fields=["can_auto_approve", "auto_approve"])
    return _ok({
        "can_auto_approve": target_profile.can_auto_approve,
        "auto_approve": target_profile.auto_approve,
    })
