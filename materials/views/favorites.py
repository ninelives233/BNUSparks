"""
BNU Sparks · 木铎星火 — 收藏 API

favorite toggle, list favorites (资料收藏 + 课程收藏)
"""

from django.views.decorators.csrf import csrf_exempt
from django.contrib.auth.models import User
from django.db import IntegrityError

from .utils import (
    _err, _ok, _get_or_create_profile, require_login, _safe_int,
    _check_moderator_access, _follow_merge,
    Favorite, Material, _bump_user_public_gen, course_display_names,
)
from ..models import Course, CourseFavorite
from ..services.course_visibility import education_for_user


@csrf_exempt
@require_login
def api_favorite_toggle(request, file_id):
    """POST /api/files/<id>/favorite/ — 切换收藏状态"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)

    material = Material.objects.filter(id=file_id, review_status="approved").first()
    if not material:
        return _err("资料不存在", 404)

    fav = Favorite.objects.filter(user=request.user, material=material)
    deleted, _ = fav.delete()
    if deleted:
        _bump_user_public_gen(material.uploader_id)
        return _ok({"favorited": False})

    try:
        Favorite.objects.create(user=request.user, material=material)
    except IntegrityError:
        # 另一个并发请求已经创建；唯一约束保证最终仍只有一条。
        pass
    _bump_user_public_gen(material.uploader_id)
    return _ok({"favorited": True})


@require_login
def api_favorite_status(request, file_id):
    """GET /api/files/<id>/favorite/ — 查看收藏状态"""
    if request.method != "GET":
        return _err("仅支持 GET", 405)

    material = Material.objects.filter(id=file_id).first()
    if not material:
        return _err("资料不存在", 404)
    if material.review_status != "approved":
        can_view = material.uploader_id == request.user.id
        if not can_view:
            try:
                _check_moderator_access(request.user, material)
                can_view = True
            except Exception:
                can_view = False
        if not can_view:
            return _err("资料不存在", 404)

    is_favorited = Favorite.objects.filter(
        user=request.user, material=material
    ).exists()
    fav_count = Favorite.objects.filter(material=material).count()
    return _ok({
        "favorited": is_favorited,
        "favorite_count": fav_count,
    })


@require_login
def api_my_favorites(request):
    """GET /api/user/favorites/ — 我的收藏列表"""
    if request.method != "GET":
        return _err("仅支持 GET", 405)

    page = _safe_int(request.GET.get("page"), 1, lo=1)
    # F09：page_size 安全解析 + 上限。旧实现裸 int()——非数字直接 500，
    # 0 触发除零，巨大值等同无上限一次性拉全表。
    page_size = _safe_int(request.GET.get("page_size"), 20, lo=1, hi=100)
    offset = (page - 1) * page_size

    favorites = Favorite.objects.filter(
        user=request.user
    ).select_related(
        "material", "material__course"
    ).order_by("-created_at")

    total = favorites.count()
    item_list = list(favorites[offset:offset + page_size])
    # 课程名与导航树一致（重命名目录只改 CourseCategory.name，不同步 Course.name）
    tree_names = course_display_names(
        {fav.material.course_id for fav in item_list if fav.material.course_id},
        education=education_for_user(request.user, request),
    )

    total_pages = max(1, (total + page_size - 1) // page_size)

    return _ok({
        "total": total,
        "page": page,
        "total_pages": total_pages,
        "items": [{
            "id": fav.material.id,
            "title": fav.material.title,
            "file_name": fav.material.file_name,
            "course_code": fav.material.course.code if fav.material.course else "",
            "course_name": (
                tree_names.get(fav.material.course_id) or fav.material.course.name
            ) if fav.material.course else "",
            "created_at": fav.material.created_at.strftime("%Y-%m-%d"),
            "favorited_at": fav.created_at.strftime("%Y-%m-%d"),
        } for fav in item_list],
    })


# ═══════════════════════════════════════════════════════════════
# 课程收藏（收藏课程 = 叶子课程节点）
# ═══════════════════════════════════════════════════════════════

def _resolve_course_by_code(code):
    """课程代码解析：精确唯一→通配前缀唯一→歧义/无 → None（合并链归并到主课程）"""
    course = None
    try:
        course = Course.objects.get(code=code)
    except Course.DoesNotExist:
        cleaned = code.replace("*", "").replace("-", "")
        matched = Course.objects.filter(code__startswith=cleaned)
        if matched.count() == 1:
            course = matched.first()
    except Course.MultipleObjectsReturned:
        courses = list(Course.objects.filter(code=code).order_by("id"))
        if courses:
            with_files = [c for c in courses if c.materials.filter(is_approved=True).exists()]
            course = (with_files or courses)[0]
    return _follow_merge(course) if course is not None else None


@csrf_exempt
@require_login
def api_course_favorite_toggle(request, course_code):
    """POST /api/courses/<code>/favorite/ — 切换课程收藏状态"""
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    if "*" in course_code:
        return _err("无效的课程代码", 400)
    course = _resolve_course_by_code(course_code)
    if course is None:
        return _err("课程不存在", 404)
    course = _follow_merge(course)

    fav = CourseFavorite.objects.filter(user=request.user, course=course)
    deleted, _ = fav.delete()
    if deleted:
        return _ok({"favorited": False})
    try:
        CourseFavorite.objects.create(user=request.user, course=course)
    except IntegrityError:
        # 并发创建合并为“已收藏”，不把唯一键冲突暴露成 500。
        pass
    return _ok({"favorited": True})


@require_login
def api_my_course_favorites(request):
    """GET /api/user/course-favorites/ — 我收藏的课程（按主课程 code 去重，合并链归并）"""
    if request.method != "GET":
        return _err("仅支持 GET", 405)
    favs = CourseFavorite.objects.filter(
        user=request.user
    ).select_related("course", "course__college", "course__merged_into").order_by("-created_at")

    seen = {}
    kept = {}
    for fav in favs:
        primary = _follow_merge(fav.course)
        if primary is None or not primary.code or primary.code in seen:
            continue
        seen[primary.code] = {
            "course_code": primary.code,
            "course_name": primary.name,
            "course_type": primary.course_type,
            "college_name": primary.college.name if primary.college_id else "",
            "favorited_at": fav.created_at.strftime("%Y-%m-%d"),
        }
        kept[primary.code] = primary
    # 课程名与导航树一致（重命名目录只改 CourseCategory.name，不同步 Course.name）
    tree_names = course_display_names(
        {c.id for c in kept.values()},
        education=education_for_user(request.user, request),
    )
    for code, row in seen.items():
        row["course_name"] = tree_names.get(kept[code].id) or row["course_name"]
    return _ok({"items": list(seen.values())})
