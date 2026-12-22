"""
BNU Sparks · 木铎星火 — 文件夹操作记录 / 撤销恢复 API
"""

import json
import shutil
from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.contrib.auth.models import User
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt

from ..models import (
    Material, Course, CourseCategory, DeletionRecord, FolderOperation,
    Notification, UserProfile,
)
from .utils import (
    _err, _ok, _get_or_create_profile, _create_notification,
    _safe_int, _safe_dir_name, _get_visible_deletion_records,
    _get_category_preload,
    _purge_expired_trash, TRASH_RETENTION, require_role, require_login,
)
from .operations_helpers import _managed_college_subtree_ids
from ..services.accelerator import queue_public_to_campus

@require_role(UserProfile.Role.SUB_MODERATOR, UserProfile.Role.MODERATOR, UserProfile.Role.SUPER_ADMIN)
def api_operations(request):
    """GET /api/operations/ — 文件夹操作记录"""
    profile = _get_or_create_profile(request.user)
    qs = FolderOperation.objects.all().select_related("user")
    if profile.role == UserProfile.Role.SUPER_ADMIN:
        pass
    else:
        preload = _get_category_preload()
        child_map = preload['child_map']

        def _expand_subtree(root_ids):
            visited = set()
            stack = list(root_ids)
            while stack:
                cid = stack.pop()
                if cid in visited:
                    continue
                visited.add(cid)
                for child in child_map.get(cid, []):
                    if child.id not in visited:
                        stack.append(child.id)
            return visited

        visible_cat_ids = _expand_subtree(
            profile.moderated_sections.values_list("id", flat=True)
        )
        if profile.role == UserProfile.Role.MODERATOR:
            college_ids = list(profile.managed_majors.values_list("id", flat=True))
            visible_cat_ids |= _managed_college_subtree_ids(college_ids)
            if profile.can_moderate_general:
                general_roots = [
                    c.id for c in child_map.get(None, [])
                    if c.name == "通识课"
                ]
                visible_cat_ids |= _expand_subtree(general_roots)
        if visible_cat_ids:
            qs = qs.filter(category_id__in=visible_cat_ids)
        else:
            qs = qs.none()

    page = _safe_int(request.GET.get("page"), 1, lo=1)
    per_page = min(_safe_int(request.GET.get("per_page"), 20, lo=1), 100)
    total = qs.count()
    total_pages = (total + per_page - 1) // per_page if total > 0 else 1
    start = (page - 1) * per_page
    records = qs[start:start + per_page]

    now = timezone.now()

    def _serialize(op):
        can_restore = False
        if not op.is_restored:
            age = now - op.created_at
            if age.total_seconds() < 48 * 3600:
                p = _get_or_create_profile(request.user)
                if p.role == UserProfile.Role.SUPER_ADMIN or op.user_id == request.user.id:
                    can_restore = True
        return {
            "id": op.id, "user_id": op.user_id,
            "user_name": op.user.first_name or op.user.username if op.user else "未知",
            "action": op.action, "action_label": op.get_action_display(),
            "category_id": op.category_id, "category_name": op.category_name,
            "parent_path": op.parent_path, "folder_type": op.folder_type,
            "reason": op.reason or "", "is_restored": op.is_restored,
            "can_restore": can_restore,
            "created_at": op.created_at.strftime("%Y-%m-%d %H:%M") if op.created_at else "",
        }

    return _ok({
        "items": [_serialize(r) for r in records],
        "total": total, "page": page, "per_page": per_page, "total_pages": total_pages,
    })


def _folder_has_materials(cat):
    """该文件夹（含通配代码匹配的课程）下是否已有资料——决定能否撤销创建"""
    if cat.course_id and Material.objects.filter(course_id=cat.course_id).exists():
        return True
    if cat.course_text:
        prefix = cat.course_text.replace("*", "")
        if prefix and Material.objects.filter(course__code__startswith=prefix).exists():
            return True
    return False


@csrf_exempt
@require_role(UserProfile.Role.SUB_MODERATOR, UserProfile.Role.MODERATOR, UserProfile.Role.SUPER_ADMIN)
def api_folder_restore(request, operation_id):
    """POST /api/operations/<id>/restore/ — 撤销文件夹操作"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    op = get_object_or_404(FolderOperation, id=operation_id)
    if op.is_restored:
        return _err("该操作已撤销", 400)
    # 作用域校验：与列表端 can_restore 规则一致——仅超管或操作者本人可撤销
    profile = _get_or_create_profile(request.user)
    if profile.role != UserProfile.Role.SUPER_ADMIN and op.user_id != request.user.id:
        return _err("无权撤销该操作", 403)
    if timezone.now() - op.created_at > timedelta(hours=48):
        return _err("已超过48小时，无法撤销", 400)
    try:
        body = json.loads(request.body) if request.body else {}
    except Exception:
        body = {}
    reason = body.get("reason", "")

    if op.action == FolderOperation.Action.CREATE:
        cat = CourseCategory.objects.filter(id=op.category_id).first()
        if cat is not None:
            # v=147：以「是否有资料」替代「是否绑课程」作撤销判据——
            # 课程申请批准建的文件夹必绑 Course，旧逻辑导致空文件夹也永远撤不掉。
            if _folder_has_materials(cat):
                return _err("该文件夹内已有资料，请先删除资料再撤销", 400)
            course = cat.course
            cat.delete()
            # 连带删除未被其他节点引用且无资料的孤儿 Course，彻底清掉搜索残留
            if course and not CourseCategory.objects.filter(course=course).exists() \
               and not Material.objects.filter(course=course).exists():
                course.delete()
        # cat 已不存在（此前被手动删除）：搜索残留由 api_search 的
        # coursecategory_set__isnull=False 过滤兜底，这里仅标记已撤销。
    elif op.action == FolderOperation.Action.DELETE:
        CourseCategory.objects.create(name=op.category_name, parent=None, order=0)

    op.is_restored = True
    op.restored_at = timezone.now()
    op.restored_by = request.user
    op.reason = reason
    op.save(update_fields=["is_restored", "restored_at", "restored_by", "reason"])

    if reason and op.user and op.user_id != request.user.id:
        _create_notification(
            recipient=op.user, type=Notification.Type.OPERATION,
            title="你的文件夹操作已被撤销",
            message=f"{request.user.first_name or request.user.username} 撤销了你的文件夹「{op.category_name}」的「{op.get_action_display()}」操作。\n撤销理由：{reason}",
            triggered_by=request.user,
        )

    return _ok({"message": "操作已撤销"})


def _execute_deletion_restore(dr, actor):
    """抢占恢复记录并在数据库失败时补偿移动的文件。返回 (material, error)。"""
    if dr.original_review_status != "approved":
        return None, _err("仅已发布资料支持恢复", 400)
    if dr.is_restored:
        return None, _err("该文件已恢复", 400)
    if timezone.now() - dr.deleted_at > TRASH_RETENTION:
        return None, _err("已超过48小时，无法恢复", 400)
    course = Course.objects.filter(code=dr.course_code).first()
    if not course:
        return None, _err("原课程已不存在，无法恢复", 400)
    root = Path(settings.MEDIA_ROOT).resolve()
    staged = (root / dr.trash_path).resolve() if dr.trash_path else root
    if staged == root or not staged.is_relative_to(root) or not staged.is_file():
        return None, _err("原文件已被物理清除，无法恢复", 400)
    course_dir = _safe_dir_name(course.code)
    dest = (root / course_dir / staged.name).resolve()
    if not dest.is_relative_to(root):
        return None, _err("恢复路径无效", 400)
    if dest.exists():
        return None, _err("恢复目标已存在同名文件，请联系管理员处理", 409)
    rel_path = f"{course_dir}/{staged.name}"
    moved = False
    try:
        with transaction.atomic():
            claimed = DeletionRecord.objects.filter(id=dr.id, is_restored=False).update(
                is_restored=True, restored_at=timezone.now(), restored_by=actor)
            if not claimed:
                return None, _err("该文件已恢复", 400)
            dest.parent.mkdir(parents=True, exist_ok=True)
            # 不覆盖已有文件：独占创建后移动，失败时清理占位。
            with dest.open("xb"):
                pass
            try:
                shutil.move(str(staged), str(dest))
                moved = True
            except Exception:
                dest.unlink(missing_ok=True)
                raise
            uploader = dr.uploader or User.objects.filter(username=dr.uploader_name).first()
            material = Material.objects.create(
                course=course, title=dr.title, file_name=dr.file_name,
                file_size=dr.file_size, file_path=rel_path,
                uploader=uploader, uploader_name=dr.uploader_name,
                teacher=dr.teacher, description=dr.description,
                material_type=dr.material_type, file_type=dr.file_type,
                review_status="approved", is_approved=True, reviewed_by=dr.deleted_by,
            )
            def after_commit():
                try:
                    from git_storage import commit_file
                    commit_file(rel_path)
                except Exception:
                    pass
                try:
                    queue_public_to_campus(material)
                except Exception:
                    pass
            transaction.on_commit(after_commit)
    except Exception as exc:
        try:
            if moved and dest.is_file():
                staged.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(str(dest), str(staged))
        except OSError:
            pass
        if isinstance(exc, FileExistsError) and not moved:
            return None, _err("恢复目标已存在同名文件，请联系管理员处理", 409)
        return None, _err("恢复失败，暂存文件与删除记录已保留", 500)
    return material, None


@csrf_exempt
@require_login
def api_my_deletion_restore(request, deletion_id):
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    _purge_expired_trash()
    dr = get_object_or_404(DeletionRecord, id=deletion_id)
    user = request.user
    if dr.uploader_id is not None:
        allowed = dr.uploader_id == user.id
    else:
        profile = _get_or_create_profile(user)
        allowed = dr.deleted_by_id == user.id and (
            profile.role == UserProfile.Role.USER or dr.uploader_name in {user.username, user.first_name})
    if not allowed:
        return _err("无权恢复该记录", 403)
    if dr.deleted_by_id != user.id:
        return _err("由管理员删除的资料不支持自行恢复", 403)
    material, error = _execute_deletion_restore(dr, user)
    if error:
        return error
    return _ok({"message": "文件已恢复", "material_id": material.id})


@csrf_exempt
@require_role(UserProfile.Role.SUB_MODERATOR, UserProfile.Role.MODERATOR, UserProfile.Role.SUPER_ADMIN)
def api_restore_deletion(request, deletion_id):
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    _purge_expired_trash()
    dr = get_object_or_404(DeletionRecord, id=deletion_id)
    profile = _get_or_create_profile(request.user)
    if profile.role != UserProfile.Role.SUPER_ADMIN:
        if not _get_visible_deletion_records(request.user).filter(id=dr.id).exists():
            return _err("无权恢复该记录", 403)
    try:
        body = json.loads(request.body) if request.body else {}
    except Exception:
        body = {}
    reason = body.get("reason", "")
    material, error = _execute_deletion_restore(dr, request.user)
    if error:
        return error

    original_uploader = dr.uploader or User.objects.filter(username=dr.uploader_name).first()
    try:
        if original_uploader and original_uploader != request.user:
            _create_notification(
                recipient=original_uploader, type=Notification.Type.OPERATION,
                title="你的资料已被恢复",
                message=f"管理员恢复了你的资料「{dr.title}」，现在可以查看和下载了。",
                material=material, triggered_by=request.user,
            )

        if reason and dr.deleted_by and dr.deleted_by_id != request.user.id:
            _create_notification(
                recipient=dr.deleted_by, type=Notification.Type.OPERATION,
                title="你的删除操作已被撤销",
                message=f"管理员撤销了你对资料「{dr.title}」的删除操作。撤销理由：{reason}",
                material=material, course_code=dr.course_code,
                course_name=dr.course_name, triggered_by=request.user,
            )
    except Exception:
        pass

    return _ok({"message": "文件已恢复", "material_id": material.id})
