"""
BNU Sparks · 木铎星火 — 课程 & 搜索 & 统计 API

courses list, course-tree, course-files, search, stats, colleges
"""

import json
import hashlib
import logging

from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import csrf_exempt
from django.db.models import Count, Max, Q, Sum
from django.contrib.auth.models import User
from django.utils import timezone
from django.core.cache import cache
from django.http import JsonResponse, HttpResponse, HttpResponseNotModified
from django.utils.cache import patch_vary_headers

logger = logging.getLogger(__name__)

from .utils import (
    _err, _ok, _get_user, _get_or_create_profile, require_login,
    _build_tree_node, _get_courses_in_category,
    _create_notification, _user_can_edit_material,
    _follow_merge, _merged_codes_map,
    _normalize_course_code, _normalized_course_code_expression,
    course_display_names,
    UserProfile, Course, College, CourseCategory, Material,
    Notification, DownloadRecord, Favorite,
)
from ..models import COURSE_TREE_CACHE_KEY, get_course_tree_version, get_stats_cache_key, get_stats_cache_version
from ..services.trending_ranking import get_trending_materials, VALID_TRENDING_DAYS, VALID_TRENDING_METRICS
from ..services.course_visibility import education_for_user, visible_category_ids
from ..services.course_codes import adopt_course_code, is_placeholder


@csrf_exempt
@require_login
def api_course_adopt_code(request):
    if request.method != "POST":
        return _err("仅支持 POST", 405)
    try:
        body = json.loads(request.body)
    except (ValueError, UnicodeDecodeError):
        return _err("请求格式错误")
    if not isinstance(body, dict):
        return _err("请求格式错误")
    placeholder = body.get("placeholder_code") or body.get("course_code")
    teaching = body.get("teaching_code")
    if not isinstance(placeholder, str) or not isinstance(teaching, str):
        return _err("请填写课程代码")
    placeholder = placeholder.strip().upper()
    teaching = teaching.strip().upper()
    if not is_placeholder(placeholder) or not teaching:
        return _err("请填写有效的占位课程代码和教务课程代码")
    course = Course.objects.filter(code=placeholder).first()
    if not course:
        return _err("课程不存在", 404)
    if course.merged_into_id:
        return _err("课程代码已更新，请刷新后重试")
    categories = list(CourseCategory.objects.values("id", "parent_id", "name", "education_level"))
    visible = visible_category_ids(categories, education_for_user(request.user, request))
    if not CourseCategory.objects.filter(course=course, id__in=visible, children__isnull=True).exists():
        return _err("课程不存在", 404)
    try:
        course = adopt_course_code(course, teaching)
    except ValueError as exc:
        return _err(str(exc), 409 if str(exc) == "该课程代码已有课程，请联系管理员核对后关联" else 400)
    return _ok({"code": course.code, "name": course.name, "course_id": course.id, "placeholder_code": placeholder})


def _tree_cache_payload(tree):
    """把树序列化成 {body(bytes), etag} 一次并缓存——热命中不再重编码整棵树（F12）。"""
    resp = JsonResponse({"ok": True, "data": tree})
    return {
        "body": resp.content,
        "etag": '"' + hashlib.md5(resp.content).hexdigest() + '"',
        "v": 2,
    }


def _tree_response_from_cache(request, payload):
    """从缓存的 bytes+ETag 构造响应；命中 If-None-Match 在编码之前返回 304。"""
    etag = payload["etag"]
    if request.headers.get("If-None-Match") == etag:
        resp = HttpResponseNotModified(headers={"ETag": etag, "Cache-Control": "private, no-cache"})
        patch_vary_headers(resp, ["Authorization", "Cookie"])
        return resp
    resp = HttpResponse(payload["body"], content_type="application/json")
    resp["ETag"] = etag
    resp["Cache-Control"] = "private, no-cache"
    patch_vary_headers(resp, ["Authorization", "Cookie"])
    return resp


def _visible_tree_response(request, payload, education, cache_key):
    rows = list(CourseCategory.objects.values("id", "parent_id", "name", "education_level"))
    if education == "本科" and not any(row["education_level"] for row in rows):
        cache.set(cache_key, payload, 600)
        return _tree_response_from_cache(request, payload)
    allowed = visible_category_ids(rows, education)
    tree = json.loads(payload["body"].decode("utf-8"))["data"]

    def prune(nodes):
        result = []
        for node in nodes:
            if node.get("divider"):
                if education == "本科":
                    result.append(node)
                continue
            if node.get("id") not in allowed:
                continue
            if "children" in node:
                node["children"] = prune(node["children"])
            result.append(node)
        return result

    for root in tree.values():
        root["children"] = prune(root.get("children", []))
    scoped_payload = _tree_cache_payload(tree)
    cache.set(cache_key, scoped_payload, 600)
    return _tree_response_from_cache(request, scoped_payload)


# ═══════════════════════════════════════════════════════════════
# 课程列表
# ═══════════════════════════════════════════════════════════════

def api_courses(request):
    """GET /api/courses/ — 课程列表（支持 ?type=general|major&search=&college=）"""
    qs = Course.objects.select_related('college').annotate(
        _material_count=Count('materials', filter=Q(materials__review_status='approved'), distinct=True)
    )
    # v=147：只返回仍挂在课程树（有 CourseCategory 引用）的课程，
    # 文件夹被删除后残留的孤儿 Course 不再出现在列表里；同时排除合并别名行。
    qs = qs.filter(coursecategory__isnull=False, merged_into__isnull=True)
    from .plaza import _visible_course_ids
    user = _get_user(request)
    education = education_for_user(user, request)
    visible_ids = _visible_course_ids(user, request=request)
    if visible_ids is not None:
        qs = qs.filter(id__in=visible_ids)
    t = request.GET.get("type")
    s = request.GET.get("search", "").strip()
    college_id = request.GET.get("college")

    if t in ("general", "major"):
        qs = qs.filter(course_type=t)
    if college_id:
        qs = qs.filter(college_id=college_id)
    if s:
        qs = qs.filter(
            Q(code__icontains=s) | Q(name__icontains=s)
            | Q(merged_courses__code__icontains=s)
        )
    qs = qs.distinct().order_by("code")[:100]
    course_list = list(qs)
    # 课程名与导航树一致：重命名目录只改 CourseCategory.name，不同步 Course.name
    tree_names = course_display_names({c.id for c in course_list}, education=education)
    return _ok([{
        "code": c.code,
        "name": tree_names.get(c.id) or c.name,
        "course_type": c.course_type,
        "college_name": c.college.short_name if c.college_id else "",
        "material_count": c._material_count,
    } for c in course_list])


# ═══════════════════════════════════════════════════════════════
# 课程文件列表
# ═══════════════════════════════════════════════════════════════

def api_course_files(request, course_code):
    """GET /api/courses/<code>/files — 课程文件列表（含自动托管延迟隐藏逻辑）"""
    try:
        course = Course.objects.get(code=course_code)
    except Course.DoesNotExist:
        ci_exact = Course.objects.filter(code__iexact=course_code).order_by("id")
        if ci_exact.count() == 1:
            course = ci_exact.first()
        elif ci_exact.count() > 1:
            with_files = ci_exact.filter(materials__is_approved=True).distinct()
            if with_files.count() == 1:
                course = with_files.first()
            elif with_files.count() > 1:
                return _err("课程代码不明确")
            else:
                course = ci_exact.first()
        else:
            cleaned = course_code.replace("*", "").replace("-", "")
            matched = Course.objects.filter(code__startswith=cleaned)
            if matched.count() == 1:
                course = matched.first()
            elif matched.count() > 1:
                return _err("课程代码不明确")
            else:
                return _err("课程不存在", 404)
    except Course.MultipleObjectsReturned:
        courses = Course.objects.filter(code=course_code).order_by("id")
        with_files = courses.filter(materials__is_approved=True).distinct()
        if with_files.count() == 1:
            course = with_files.first()
        elif with_files.count() > 1:
            return _err("课程代码不明确")
        else:
            course = courses.first()
    # 同名合并别名课程：资料目录跟随主课程
    course = _follow_merge(course)

    user = _get_user(request)

    # 列表内全部资料同属此课程；课程名与导航树一致（重命名目录不同步 Course.name）
    tree_course_name = course_display_names(
        [course.id], education=education_for_user(user, request)
    ).get(course.id) or course.name
    from .files_delete import _detail_course_navigation
    course_type, category_id = _detail_course_navigation(user, request, course)

    q_filter = Q(course=course, is_approved=True)
    if user is not None:
        q_filter |= Q(course=course, uploader=user, review_status__in=["pending", "approved"])

    materials = Material.objects.filter(q_filter).select_related(
        "material_type", "course", "uploader", "uploader__profile"
    ).order_by("-is_pinned", "-created_at")

    # 注释收藏数
    from django.db.models import Count
    materials = materials.annotate(
        favorite_count=Count("favorited_by")
    )

    from datetime import timedelta
    delay_boundary = timezone.now() - timedelta(minutes=1)
    # v=175.2：补发「已通过审核」通知仅限 48h 内被批准的近期资料——老种子资料
    # （入库直置 approved、从未走过审批流）reviewed_at 已远超窗口或为空，一律不
    # 补发，根治「清空通知→再浏览→又补一遍」的循环轰炸。
    backfill_boundary = timezone.now() - timedelta(hours=48)
    user_id = user.id if user is not None else None

    def _is_backfill_candidate(m):
        return (m.review_status == "approved"
                and user is not None
                and m.uploader_id == user.id
                and m.reviewed_by_id is not None
                and m.reviewed_by_id != user.id
                and m.uploader_id != m.reviewed_by_id
                and m.reviewed_at is not None
                and m.reviewed_at >= backfill_boundary)

    # 批量对账替代逐条 exists()（F08）：先收集候选，一次查出已补发的
    # 资料集合，再对缺口补发。跨进程并发补发由 Notification 的
    # uniq_notif_approved_per_material 部分唯一约束兜底（迁移 0055）。
    file_list = list(materials)
    candidates = [m for m in file_list if _is_backfill_candidate(m)]
    if candidates:
        notified_ids = set(Notification.objects.filter(
            recipient=user, material_id__in=[m.id for m in candidates],
            type=Notification.Type.APPROVED,
        ).values_list("material_id", flat=True))
        for m in candidates:
            if m.id in notified_ids:
                continue
            try:
                _create_notification(
                    recipient=user, type=Notification.Type.APPROVED,
                    title="你的资料已通过审核",
                    message=f"你的资料「{m.title}」已通过审核，现在可以下载了。",
                    material=m,
                )
                notified_ids.add(m.id)
            except Exception:
                logger.warning("补发审核通过通知失败 material=%s", m.id, exc_info=True)
                notified_ids.add(m.id)  # 失败也不在本次请求内重试轰炸

    def _serialize_file(m):
        rs = m.review_status
        if (rs == "approved"
                and user is not None
                and m.uploader_id == user.id
                and m.reviewed_by_id is not None
                and m.reviewed_by_id != user.id
                and m.uploader_id != m.reviewed_by_id
              and m.created_at > delay_boundary):
            rs = "pending"
        uploader_profile = getattr(m.uploader, 'profile', None) if m.uploader else None
        return {
            "id": m.id, "title": m.title,
            "file_name": m.file_name, "file_size": m.file_size,
            "file_type": m.material_type.name if m.material_type else (m.file_type or "其他"),
            "user_material_type": m.material_type.name if m.material_type else "",
            "uploader": (m.uploader.first_name if m.uploader else m.uploader_name) or "匿名",
            "uploader_id": m.uploader_id or 0,
            "uploader_avatar": uploader_profile.avatar.url if uploader_profile and uploader_profile.avatar else "",
            "teacher": m.teacher, "description": m.description or "",
            "course_name": tree_course_name,
            "course_code": m.course.code if m.course else "",
            "course_type": course_type,
            "category_id": category_id,
            "download_count": m.download_count,
            "favorite_count": getattr(m, "favorite_count", 0),
            "created_at": m.created_at.strftime("%Y-%m-%d"),
            "review_status": rs,
            "is_uploader": user is not None and m.uploader_id == user.id,
            "is_admin_uploaded": user is not None and m.uploader_id == user.id and _get_or_create_profile(user).role in (
                UserProfile.Role.SUPER_ADMIN, UserProfile.Role.MODERATOR, UserProfile.Role.SUB_MODERATOR
            ),
            "can_download": m.is_approved or (user is not None and m.uploader_id == user.id),
            "can_delete": user is not None and _user_can_edit_material(user, m),
            "is_pinned": m.is_pinned,
        }

    return _ok([_serialize_file(m) for m in file_list])


# ═══════════════════════════════════════════════════════════════
# 课程树
# ═══════════════════════════════════════════════════════════════

def api_course_tree(request):
    """GET /api/courses/tree — 课程导航树（预加载优化版，4次查询代替400次，缓存10min，变更时信号清缓存）

    F12：缓存直接存序列化好的 bytes + ETag——热命中不再把整棵树重新
    JSON 编码再哈希；304 在编码之前返回。滚动过渡期兼容旧格式（裸 tree）。
    """
    education = education_for_user(_get_user(request), request)
    version = get_course_tree_version()
    cache_key = f"{COURSE_TREE_CACHE_KEY}_{version}_{education}"
    cached = cache.get(cache_key)
    if isinstance(cached, dict) and cached.get("v") == 2:
        return _tree_response_from_cache(request, cached)
    raw_key = f"{COURSE_TREE_CACHE_KEY}_{version}_raw"
    cached = cache.get(raw_key)
    if cached is not None:
        if isinstance(cached, dict) and cached.get("v") == 2:
            return _visible_tree_response(request, cached, education, cache_key)
        payload = _tree_cache_payload(cached)
        cache.set(raw_key, payload, 600)
        return _visible_tree_response(request, payload, education, cache_key)

    # 1. 一次性加载所有 CourseCategory（避免 FK N+1；merged_into 供同名合并展示）
    all_cats = CourseCategory.objects.select_related('course', 'course__merged_into').all()
    child_map = {}
    for c in all_cats:
        pid = c.parent_id if c.parent_id else None
        child_map.setdefault(pid, []).append(c)

    # 2. 预聚合每个课程的已审核资料数
    count_qs = Material.objects.filter(is_approved=True).values('course__code').annotate(count=Count('id'))
    material_counts = {item['course__code']: item['count'] for item in count_qs}

    # 3. 预加载所有 Course（含 college FK，用于 course_text 前缀匹配）
    all_courses = list(Course.objects.select_related('college').all())
    course_by_code = {c.code: c for c in all_courses}

    preload = {
        'child_map': child_map,
        'course_by_code': course_by_code,
        'course_by_id': {c.id: c for c in all_courses},
        'material_counts': material_counts,
        'merged_codes': _merged_codes_map(all_courses),
    }

    roots = child_map.get(None, [])
    roots.sort(key=lambda c: c.order)
    tree = {}
    for root in roots:
        children = child_map.get(root.id, [])
        if children:
            tree[root.name] = {
                "children": _build_tree_node(
                    children,
                    preload=preload,
                    parent_path=(root.name,),
                )
            }

    payload = _tree_cache_payload(tree)
    cache.set(raw_key, payload, 600)
    return _visible_tree_response(request, payload, education, cache_key)


# ═══════════════════════════════════════════════════════════════
# 课表资料数量
# ═══════════════════════════════════════════════════════════════

def api_course_timetable_summary(request):
    """GET /api/courses/timetable-summary/?codes=... — 批量返回课表课程摘要。

    课表只需要课程是否存在、课程类型和已审核资料数，不应为此等待整棵课程树。
    课程树仍由 explorer 在真正进入课程目录时按需加载。
    """
    raw_codes = request.GET.get("codes", "")
    codes = list(dict.fromkeys(
        code.strip() for code in raw_codes.split(",") if code.strip()
    ))[:200]
    summary = {
        code: {"exists": False, "course_type": "", "file_count": 0}
        for code in codes
    }
    if not codes:
        return _ok(summary)

    raw_by_normalized = {}
    for raw_code in codes:
        normalized = _normalize_course_code(raw_code)
        if normalized:
            raw_by_normalized.setdefault(normalized, []).append(raw_code)

    from .plaza import _visible_course_ids
    user = _get_user(request)
    visible_ids = _visible_course_ids(user, request=request)

    matched = list(
        Course.objects.select_related("merged_into").annotate(
            _normalized_code=_normalized_course_code_expression(),
        ).filter(_normalized_code__in=set(raw_by_normalized))
    )
    if not matched:
        return _ok(summary)

    primary_by_normalized = {}
    primary_map = {}
    for course in matched:
        primary = _follow_merge(course)
        if primary is None:
            continue
        primary_map[primary.id] = primary
        primary_by_normalized.setdefault(course._normalized_code, []).append(primary)

    primary_ids = set(primary_map)
    if visible_ids is not None:
        linked_ids = primary_ids & visible_ids
    else:
        linked_ids = set(
            CourseCategory.objects.filter(course_id__in=primary_ids).values_list("course_id", flat=True)
        )
        remaining = primary_ids - linked_ids
        if remaining:
            patterns = [
                _normalize_course_code(text)
                for text in CourseCategory.objects.filter(
                    course_id__isnull=True,
                ).exclude(course_text="").values_list("course_text", flat=True)
            ]
            patterns = [p for p in patterns if p]
            for pid in remaining:
                code_norm = _normalize_course_code(primary_map[pid].code)
                if code_norm and any(code_norm.startswith(p) for p in patterns):
                    linked_ids.add(pid)

    approved_counts = dict(
        Material.objects.filter(course_id__in=linked_ids, is_approved=True)
        .values("course_id")
        .annotate(count=Count("id"))
        .values_list("course_id", "count")
    )
    for normalized, primaries in primary_by_normalized.items():
        for primary in primaries:
            if primary.id not in linked_ids:
                continue
            count = approved_counts.get(primary.id, 0)
            for raw_code in raw_by_normalized.get(normalized, []):
                item = summary[raw_code]
                item["exists"] = True
                item["course_type"] = primary.course_type
                item["file_count"] = max(item["file_count"], count)

    return _ok(summary)


# ═══════════════════════════════════════════════════════════════
# 搜索
# ═══════════════════════════════════════════════════════════════

def api_search(request):
    """GET /api/search/?q=&type=course|material

    无 v 或 v=1 保持旧返回结构与调用语义（上传选课/旧测试依赖）；
    v=2 分发到独立搜索页实现（materials/views/search.py）；其他显式版本 400。
    """
    version = request.GET.get("v")
    if version not in (None, "", "1"):
        if version != "2":
            return _err("不支持的搜索版本", 400)
        from .search import api_search_v2
        return api_search_v2(request)

    query = request.GET.get("q", "").strip()
    search_type = request.GET.get("type", "all")

    if not query:
        return _err("搜索关键词不能为空")

    results = {"courses": [], "materials": []}
    from .plaza import _visible_course_ids
    user = _get_user(request)
    education = education_for_user(user, request)
    visible_ids = _visible_course_ids(user, request=request)

    if search_type in ("all", "course"):
        # 同名合并：别名课程代码也命中主课程（merged_courses 反向联表），
        # 别名行本身不单独返回，由主课程行携带全代码列表展示
        # F10：候选量下推到数据库——别名/去重仍留在 Python 层保证结果
        # 数量语义不变，但普通迭代不再拉取全部匹配行（候选上限 200，
        # 远大于展示的 20 条；即使前 200 行全是别名行的极端情况，也只是
        # 少返回部分课程，不会出错）。
        courses_qs = Course.objects.select_related('college').filter(
            Q(code__icontains=query) | Q(name__icontains=query)
            | Q(merged_courses__code__icontains=query),
            # v=147：排除已删除文件夹的孤儿 Course，避免搜索结果残留
            coursecategory__isnull=False,
        )
        if visible_ids is not None:
            courses_qs = courses_qs.filter(id__in=visible_ids)
        courses_qs = courses_qs.order_by("code").distinct()[:200]
        seen = set()
        results["courses"] = []
        merged_codes_all = _merged_codes_map()
        kept_courses = []
        for c in courses_qs:
            if c.merged_into_id:
                continue
            if c.code not in seen:
                seen.add(c.code)
                kept_courses.append(c)
                codes = [c.code]
                for _alias_id, alias_code in merged_codes_all.get(c.id, []):
                    if alias_code not in codes:
                        codes.append(alias_code)
                results["courses"].append({
                    "code": c.code,
                    "codes": codes,
                    "name": c.name,
                    "course_type": c.course_type,
                    "college_name": c.college.short_name if c.college_id else "",
                })
                if len(results["courses"]) >= 20:
                    break
        # 课程名与导航树一致（重命名目录只改 CourseCategory.name）
        course_tree_names = course_display_names({c.id for c in kept_courses}, education=education)
        for row, c in zip(results["courses"], kept_courses):
            row["name"] = course_tree_names.get(c.id) or row["name"]

    if search_type in ("all", "material"):
        q = Q(title__icontains=query) | Q(teacher__icontains=query) | Q(description__icontains=query)
        materials_qs = Material.objects.filter(q, review_status="approved")
        if visible_ids is not None:
            materials_qs = materials_qs.filter(course_id__in=visible_ids)
        materials_qs = materials_qs.select_related("course")[:50]
        material_list = list(materials_qs)
        material_tree_names = course_display_names({
            m.course_id for m in material_list if m.course_id
        }, education=education)
        results["materials"] = [{
            "id": m.id,
            "title": m.title,
            "course_code": m.course.code if m.course_id else "",
            "course_name": (
                material_tree_names.get(m.course_id) or m.course.name
            ) if m.course_id else "",
            "file_type": m.file_type,
        } for m in material_list]

    return _ok(results)


# ═══════════════════════════════════════════════════════════════
# 统计
# ═══════════════════════════════════════════════════════════════

def api_stats(request):
    """GET /api/stats/ — 首页统计（缓存120s）"""
    try:
        limit = max(1, min(int(request.GET.get("limit", 10)), 100))
    except (TypeError, ValueError):
        limit = 10
    CACHE_KEY = get_stats_cache_key(limit)
    cached = cache.get(CACHE_KEY)
    if cached is not None:
        return _ok(cached)

    total_courses = Course.objects.count()
    total_materials = Material.objects.filter(review_status="approved").count()
    total_users = User.objects.filter(is_active=True).count()
    total_contributors = Material.objects.filter(review_status="approved", uploader__isnull=False).values("uploader_id").distinct().count()

    # 前向兼容旧字段名
    college_with_data_count = College.objects.filter(
        course__materials__review_status="approved"
    ).distinct().count()
    general_with_data_count = Course.objects.filter(
        course_type="general", materials__review_status="approved"
    ).distinct().count()
    major_with_data_count = Course.objects.filter(
        course_type="major", materials__review_status="approved"
    ).distinct().count()

    popular = list(Material.objects.filter(review_status="approved") \
        .annotate(favorite_count=Count("favorited_by", distinct=True)) \
        .order_by("-download_count", "-created_at", "id") \
        .select_related("course", "course__college", "uploader")[:limit])

    favorited = list(Material.objects.filter(review_status="approved") \
        .annotate(favorite_count=Count("favorited_by", distinct=True)) \
        .order_by("-favorite_count", "-download_count", "-created_at", "id") \
        .select_related("course", "course__college", "uploader")[:limit])

    recent = list(Material.objects.filter(review_status="approved") \
        .order_by("-created_at") \
        .select_related("course", "course__college", "uploader")[:limit])

    # 首页课程名应与详情页面包屑一致。CourseCategory.name 是实际显示在
    # 导航树中的名称；管理员重命名目录不会同步改 Course.name。
    course_ids = {
        material.course_id
        for material in popular + favorited + recent
        if material.course_id
    }
    course_name_by_id = course_display_names(course_ids)

    def displayed_course_name(material):
        if not material.course_id:
            return ""
        return course_name_by_id.get(material.course_id) or material.course.name or ""

    top_downloaded = [{
        "id": m.id,
        "title": m.title,
        "course_code": m.course.code if m.course_id else "",
        "course_name": displayed_course_name(m),
        "uploader_name": (m.uploader.first_name if m.uploader else m.uploader_name) or "",
        "course_type": m.course.course_type if m.course_id else "",
        "college": m.course.college.short_name if m.course_id and m.course.college_id else "",
        "download_count": m.download_count,
        "favorite_count": m.favorite_count,
        "file_type": m.file_type,
        "file_extension": (m.file_name or "").rsplit(".", 1)[-1].lower() if "." in (m.file_name or "") else "",
        "file_size": m.file_size,
    } for m in popular]

    top_favorited = [{
        "id": m.id,
        "title": m.title,
        "course_code": m.course.code if m.course_id else "",
        "course_name": displayed_course_name(m),
        "uploader_name": (m.uploader.first_name if m.uploader else m.uploader_name) or "",
        "course_type": m.course.course_type if m.course_id else "",
        "college": m.course.college.short_name if m.course_id and m.course.college_id else "",
        "download_count": m.download_count,
        "favorite_count": m.favorite_count,
        "file_type": m.file_type,
        "file_extension": (m.file_name or "").rsplit(".", 1)[-1].lower() if "." in (m.file_name or "") else "",
        "file_size": m.file_size,
    } for m in favorited]

    recent_uploads = [{
        "id": m.id,
        "title": m.title,
        "course_code": m.course.code if m.course_id else "",
        "course_name": displayed_course_name(m),
        "course_type": m.course.course_type if m.course_id else "",
        "college": m.course.college.short_name if m.course_id and m.course.college_id else "",
        "file_type": m.file_type,
        "file_extension": (m.file_name or "").rsplit(".", 1)[-1].lower() if "." in (m.file_name or "") else "",
        "file_size": m.file_size,
        "download_count": m.download_count,
        "uploader_name": (m.uploader.first_name if m.uploader else m.uploader_name) or "",
        "created_at": m.created_at.strftime("%Y-%m-%d %H:%M") if m.created_at else "",
    } for m in recent]

    # 堆叠目录卡与类型入口使用的真实聚合统计（已审核资料，优先非占位课程代码）。
    type_counts_qs = Material.objects.filter(
        review_status="approved", material_type__isnull=False,
    ).values("material_type__name").annotate(count=Count("id"))
    material_type_counts = {
        row["material_type__name"]: row["count"]
        for row in type_counts_qs if row["material_type__name"]
    }

    base_featured_qs = (
        Course.objects.filter(merged_into__isnull=True, materials__review_status="approved")
        .annotate(
            approved_count=Count("materials", filter=Q(materials__review_status="approved"), distinct=True),
            total_dl=Sum("materials__download_count", filter=Q(materials__review_status="approved")),
            last_at=Max("materials__created_at", filter=Q(materials__review_status="approved")),
        )
        .select_related("college")
    )
    featured_objs = list(
        base_featured_qs.exclude(code__startswith="BNUX")
        .order_by("-total_dl", "-approved_count", "id")[:6]
    )
    if len(featured_objs) < 6:
        seen_featured_ids = {c.id for c in featured_objs}
        extra = list(
            base_featured_qs.exclude(id__in=seen_featured_ids)
            .order_by("-total_dl", "-approved_count", "id")[: 6 - len(featured_objs)]
        )
        featured_objs.extend(extra)

    featured_ids = [c.id for c in featured_objs]
    featured_names = course_display_names(featured_ids)
    featured_type_map = {cid: {} for cid in featured_ids}
    featured_uploaders = {cid: set() for cid in featured_ids}
    if featured_ids:
        for row in Material.objects.filter(
            course_id__in=featured_ids, review_status="approved",
        ).values("course_id", "material_type__name", "uploader_id", "uploader_name"):
            cid = row["course_id"]
            tname = row["material_type__name"] or "其他"
            featured_type_map[cid][tname] = featured_type_map[cid].get(tname, 0) + 1
            if row["uploader_id"]:
                featured_uploaders[cid].add(("u", row["uploader_id"]))
            elif row["uploader_name"]:
                featured_uploaders[cid].add(("n", row["uploader_name"].strip()))

    featured_courses = []
    for c in featured_objs:
        tmap = featured_type_map.get(c.id, {})
        ordered_types = [
            {"name": name, "count": count}
            for name, count in sorted(tmap.items(), key=lambda kv: (-kv[1], kv[0]))[:4]
        ]
        featured_courses.append({
            "id": c.id,
            "code": c.code or f"CRS-{c.id}",
            "name": featured_names.get(c.id) or c.name,
            "course_type": c.course_type,
            "course_type_label": "通识课" if c.course_type == "general" else "专业课",
            "college": c.college.name if c.college_id else "通识课程",
            "material_count": c.approved_count,
            "total_downloads": int(c.total_dl or 0),
            "contributors": len(featured_uploaders.get(c.id, ())),
            "last_updated": c.last_at.strftime("%Y-%m-%d") if c.last_at else "",
            "type_counts": ordered_types,
        })

    result = {
        "total_courses": total_courses,
        "total_files": total_materials,
        "total_users": total_users,
        "total_contributors": total_contributors,
        "college_with_data_count": college_with_data_count,
        "general_with_data_count": general_with_data_count,
        "major_with_data_count": major_with_data_count,
        "material_count": total_materials,
        "material_type_counts": material_type_counts,
        "featured_courses": featured_courses,
        "top_downloaded": top_downloaded,
        "top_favorited": top_favorited,
        "top_trending": get_trending_materials(limit=limit, metric="hybrid", days=7),
        "recent_uploads": recent_uploads,
    }
    cache.set(CACHE_KEY, result, 120)
    return _ok(result)


def api_trending_rankings(request):
    if request.method != "GET":
        return _err("仅支持 GET", 405)
    metric = request.GET.get("metric", "hybrid")
    if metric not in VALID_TRENDING_METRICS:
        return _err("无效的趋势榜指标", 400)
    try:
        days = int(request.GET.get("days", 7))
    except (TypeError, ValueError):
        return _err("无效的统计周期", 400)
    if days not in VALID_TRENDING_DAYS:
        return _err("无效的统计周期", 400)
    try:
        limit = max(1, min(int(request.GET.get("limit", 100)), 100))
    except (TypeError, ValueError):
        limit = 100
    key = f"api_trending_{get_stats_cache_version()}_{metric}_{days}_{limit}"
    result = cache.get(key)
    if result is None:
        result = {"items": get_trending_materials(limit=limit, metric=metric, days=days), "metric": metric, "days": days}
        cache.set(key, result, 120)
    return _ok(result)


# ═══════════════════════════════════════════════════════════════
# 学院
# ═══════════════════════════════════════════════════════════════

def api_colleges(request):
    """GET /api/colleges/ — 学院列表（缓存600s）"""
    CACHE_KEY = 'api_colleges_data'
    cached = cache.get(CACHE_KEY)
    if cached is not None:
        return _ok(cached)

    colleges = College.objects.order_by("order", "id")
    result = [{
        "id": c.id,
        "name": c.name,
        "short_name": c.short_name,
        "slug": c.slug,
        "campus": c.campus,
    } for c in colleges]
    cache.set(CACHE_KEY, result, 600)
    return _ok(result)
