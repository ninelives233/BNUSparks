"""可解释资料推荐。

推荐先召回与用户课程/收藏/近期可靠行为相关的课程，再合并少量热门候选；
所有分数都来自现有课程、收藏、预览和下载记录，不引入新的埋点或模型服务。
"""

import math
from datetime import timedelta

from django.db.models import Count, F, Q
from django.utils import timezone

from .utils import _ok, _get_user, _get_or_create_profile, course_display_names
from ..services.course_visibility import education_for_user, visible_category_ids
from ..models import (
    Course, CourseCategory, CourseFavorite, DeletionRecord, DownloadRecord, Favorite,
    Material, UserProfile, UserTimetable,
)


RECOMMENDATION_CONFIG = {
    "course_weights": {
        "timetable": 1.00,
        "favorite": 0.85,
        "browse": 0.65,
        "college_practical": 0.50,
        "major": 0.35,
        "fallback": 0.10,
    },
    "score_weights": {"relevance": 0.55, "quality": 0.20, "freshness": 0.15, "type_preference": 0.10},
    "freshness_half_life_days": 60,
    "browse_window_days": 30,
    "type_preference_min_actions": 5,
    "desktop_limit": 4,
    "mobile_limit": 3,
    "page_limit": 13,
    "candidate_limit": 500,
}


def _test_account_q():
    """仅排除项目明确使用的脚本账号域名，避免凭昵称猜测真实用户。"""
    return Q(uploader__email__iendswith="@test.com")


def _resolve_root_id(course_id, merged_map):
    """沿 merged_into 映射多跳解析主课程 ID，带环保护。"""
    seen = set()
    cur = course_id
    while cur and cur in merged_map and cur not in seen:
        seen.add(cur)
        nxt = merged_map.get(cur)
        if not nxt or nxt in seen:
            break
        cur = nxt
    return cur


def _root_id(course, merged_map=None):
    """返回合并链的主课程 ID；多跳跟随并保留环保护。"""
    if course is None:
        return None
    if merged_map is not None:
        return _resolve_root_id(course.id, merged_map)
    seen = set()
    while course is not None and course.merged_into_id and course.id not in seen:
        seen.add(course.id)
        course = course.merged_into
    return course.id if course is not None else None


def _root_course_ids(courses):
    roots = set()
    for course in courses:
        root = _root_id(course)
        if root:
            roots.add(root)
    return roots


def _course_filter(root_ids):
    """按主课程或其别名召回，避免只匹配一条 Course 行。"""
    return Q(course_id__in=root_ids) | Q(course__merged_into_id__in=root_ids)


def _course_catalog():
    """一次性加载课程代码和合并关系，供课表/课程树语义复用。"""
    return list(Course.objects.select_related("merged_into").only("id", "code", "merged_into_id"))


def _resolve_course_codes(codes, courses):
    """按精确代码优先、课程树已有前缀语义兜底解析课表代码。"""
    resolved = []
    for raw in codes:
        code = str(raw or "").strip()
        if not code:
            continue
        exact = [course for course in courses if course.code == code]
        matches = exact
        if not matches:
            prefix = code.replace("*", "").replace("-", "")
            if prefix:
                matches = [course for course in courses if course.code.startswith(prefix)]
        resolved.extend(matches)
    return resolved


def _visible_categories(categories, education):
    rows = list(categories)
    if education == "本科" and not any(c.education_level for c in rows):
        return rows
    allowed = visible_category_ids(
        ({"id": c.id, "parent_id": c.parent_id, "name": c.name,
          "education_level": c.education_level} for c in rows),
        education,
    )
    return [c for c in rows if c.id in allowed]


def _category_course_roots(profile, courses, categories=None, education="本科"):
    """从明确的学院+专业身份递归取课程树节点，不按学院名称猜专业。"""
    if not profile.identity_college or not profile.identity_major:
        return set()
    if categories is None:
        categories = list(CourseCategory.objects.only(
            "id", "parent_id", "name", "is_divider", "course_id", "course_text", "education_level"
        ))
    categories = _visible_categories(categories, education)
    category_by_id = {category.id: category for category in categories}
    by_parent = {}
    for category in categories:
        by_parent.setdefault(category.parent_id, []).append(category)

    college_nodes = []
    for category in categories:
        if category.is_divider or category.name != profile.identity_college:
            continue
        parent = category_by_id.get(category.parent_id)
        if parent and parent.parent_id is None and parent.name == "专业课":
            college_nodes.append(category)

    majors = []
    queue = list(college_nodes)
    seen_nodes = set()
    while queue:
        node = queue.pop(0)
        if node.id in seen_nodes or node.is_divider:
            continue
        seen_nodes.add(node.id)
        if node.name == profile.identity_major and node.id not in {c.id for c in college_nodes}:
            majors.append(node)
            continue
        queue.extend(by_parent.get(node.id, []))
    if not majors:
        return set()

    roots = set()
    pending = list(majors)
    visited = set()
    while pending:
        category = pending.pop()
        if category.id in visited:
            continue
        visited.add(category.id)
        if category.course_id:
            course = next((item for item in courses if item.id == category.course_id), None)
            if course:
                roots.add(_root_id(course))
        if category.course_text:
            prefix = category.course_text.replace("*", "").replace("-", "")
            if prefix:
                roots.update(_root_id(course) for course in courses if course.code.startswith(prefix))
        pending.extend(by_parent.get(category.id, []))
    return {root for root in roots if root}


def _college_practical_context(profile, courses, categories=None, education="本科"):
    """返回用户所在学院「实用资料」目录的课程根和展示名称（按可见培养层次隔离）。"""
    if not profile:
        return set(), {}
    college_name = (profile.identity_college or "").strip()
    if not college_name:
        return set(), {}

    course_by_id = {course.id: course for course in courses}
    if categories is None:
        categories = list(CourseCategory.objects.only(
            "id", "parent_id", "name", "is_divider", "course_id", "course_text", "education_level"
        ))
    categories = _visible_categories(categories, education)
    category_by_id = {category.id: category for category in categories}
    child_map = {}
    for category in categories:
        child_map.setdefault(category.parent_id, []).append(category)

    college_nodes = []
    for category in categories:
        if category.is_divider or category.name != college_name:
            continue
        parent = category_by_id.get(category.parent_id)
        # 只认「专业课」直属学院，避免通识分类或同名中间节点误召回。
        if parent and parent.parent_id is None and parent.name == "专业课":
            college_nodes.append(category)
    if not college_nodes:
        return set(), {}

    roots = set()
    display_names = {}
    practical_markers = ("实用", "使用材料")

    def add_course(course, folder_name):
        if course is None:
            return
        root_id = _root_id(course)
        if not root_id:
            return
        roots.add(root_id)
        if folder_name and root_id not in display_names:
            display_names[root_id] = folder_name

    def add_course_text(course_text, folder_name):
        prefix = (course_text or "").replace("*", "").replace("-", "")
        if not prefix:
            return
        for course in courses:
            if (course.code or "").startswith(prefix):
                add_course(course, folder_name)

    def collect(node, folder_name):
        if node.is_divider:
            return
        folder_name = folder_name or (node.name or "").strip()
        if node.course_id:
            add_course(course_by_id.get(node.course_id), folder_name)
        if node.course_text:
            add_course_text(node.course_text, folder_name)
        for child in child_map.get(node.id, []):
            collect(child, folder_name)

    def _check_practical_node(node):
        if node.is_divider:
            return
        course = course_by_id.get(node.course_id)
        is_custom_course = bool(course and (course.code or "").upper().startswith("UNB"))
        is_named_practical = any(marker in (node.name or "") for marker in practical_markers)
        if is_custom_course or is_named_practical:
            collect(node, (node.name or "").strip())

    for college_node in college_nodes:
        for folder in child_map.get(college_node.id, []):
            if folder.is_divider:
                continue
            _check_practical_node(folder)
            folder_name = (folder.name or "").strip()
            folder_level = (folder.education_level or "").strip()
            if folder_name in ("硕士", "博士", "研究生") or (
                folder_level in ("硕士", "博士", "研究生")
                and not folder.course_id and not folder.course_text
            ):
                for sub_folder in child_map.get(folder.id, []):
                    _check_practical_node(sub_folder)

    return {root for root in roots if root}, display_names


def _course_signals(user, now, request=None):
    """返回课程相关度、理由、信号名称及学院实用目录的展示名称。"""
    courses = _course_catalog()
    merged_map = {c.id: c.merged_into_id for c in courses if c.merged_into_id}
    source_by_course = {}
    signal_names = []

    def add_signal(root_id, relevance, reason):
        if not root_id:
            return
        current = source_by_course.get(root_id)
        if not current or current[0] < relevance:
            source_by_course[root_id] = (relevance, reason)

    timetable_codes = set()
    timetable = UserTimetable.objects.filter(user=user).values_list("data", flat=True).first()
    if isinstance(timetable, dict):
        for item in timetable.get("courses", []):
            if isinstance(item, dict) and item.get("code"):
                timetable_codes.add(str(item["code"]).strip())
    timetable_roots = {
        _resolve_root_id(course.id, merged_map)
        for course in _resolve_course_codes(timetable_codes, courses)
    }
    timetable_roots.discard(None)
    if timetable_roots:
        signal_names.append("课程表")
        for root_id in timetable_roots:
            add_signal(root_id, RECOMMENDATION_CONFIG["course_weights"]["timetable"], "来自你的课程表。")

    favored_ids = list(CourseFavorite.objects.filter(user=user).values_list("course_id", flat=True))
    favorite_roots = {_resolve_root_id(cid, merged_map) for cid in favored_ids if cid}
    favorite_roots.discard(None)
    if favorite_roots:
        signal_names.append("收藏课程")
        for root_id in favorite_roots:
            add_signal(root_id, RECOMMENDATION_CONFIG["course_weights"]["favorite"], "来自你收藏的课程。")

    browse_boundary = now - timedelta(days=RECOMMENDATION_CONFIG["browse_window_days"])
    recent_browsed = DownloadRecord.objects.filter(
        user=user,
        activity_type=DownloadRecord.ActivityType.PREVIEW,
        created_at__gte=browse_boundary,
        material__course__isnull=False,
    ).order_by("-created_at", "-id").values_list(
        "material__course_id", "created_at",
    )[:50]
    browsed_roots = set()
    for course_id, created_at in recent_browsed:
        root_id = _resolve_root_id(course_id, merged_map)
        if not root_id or root_id in browsed_roots:
            continue
        browsed_roots.add(root_id)
        age_days = max(0.0, (now - created_at).total_seconds() / 86400) if created_at else 30.0
        decay = 0.5 ** (age_days / RECOMMENDATION_CONFIG["browse_window_days"])
        add_signal(
            root_id,
            max(0.10, RECOMMENDATION_CONFIG["course_weights"]["browse"] * decay),
            "来自你最近浏览的课程。",
        )
    if browsed_roots:
        signal_names.append("最近浏览")

    profile = _get_or_create_profile(user)
    education = education_for_user(user, request)
    category_snapshot = None
    if profile.identity_college and (
        profile.identity_major
        or profile.identity_education == UserProfile.EducationLevel.UNDERGRADUATE
        or education in ("硕士", "博士")
    ):
        category_snapshot = list(CourseCategory.objects.only(
            "id", "parent_id", "name", "is_divider", "course_id", "course_text", "education_level"
        ))
    major_roots = _category_course_roots(profile, courses, category_snapshot, education=education)
    if major_roots:
        signal_names.append("专业相关")
        for root_id in major_roots:
            add_signal(root_id, RECOMMENDATION_CONFIG["course_weights"]["major"], "与你的专业相关。")

    practical_roots, practical_names = _college_practical_context(
        profile, courses, category_snapshot, education=education
    )
    if practical_roots:
        signal_names.append("学院实用资料")
        for root_id in practical_roots:
            add_signal(
                root_id,
                RECOMMENDATION_CONFIG["course_weights"]["college_practical"],
                "来自你所在学院的实用资料。",
            )

    return source_by_course, list(dict.fromkeys(signal_names)), practical_names


def _interaction_counts(material_ids):
    """统计推荐质量使用的有效互动，不改公开累计数。"""
    if not material_ids:
        return {}, {}
    excluded_users = Q(user__email__iendswith="@test.com")
    valid_downloads = DownloadRecord.objects.filter(
        material_id__in=material_ids,
        activity_type__in=(DownloadRecord.ActivityType.LEGACY, DownloadRecord.ActivityType.DOWNLOAD),
    ).exclude(excluded_users).exclude(user_id=F("material__uploader_id"))
    download_counts = {
        row["material_id"]: row["count"]
        for row in valid_downloads.values("material_id").annotate(count=Count("id"))
    }
    valid_favorites = Favorite.objects.filter(material_id__in=material_ids).exclude(excluded_users).exclude(
        user_id=F("material__uploader_id")
    )
    favorite_counts = {
        row["material_id"]: row["count"]
        for row in valid_favorites.values("material_id").annotate(count=Count("id"))
    }
    return download_counts, favorite_counts


def _quality_scores(materials, download_counts, favorite_counts):
    """log 压缩后按候选池基准归一化，并对低样本使用 0.5 中性先验。"""
    max_download = max((math.log1p(download_counts.get(m.id, 0)) for m in materials), default=0.0)
    max_favorite = max((math.log1p(favorite_counts.get(m.id, 0)) for m in materials), default=0.0)
    result = {}
    for material in materials:
        downloads = math.log1p(download_counts.get(material.id, 0))
        favorites = math.log1p(favorite_counts.get(material.id, 0))
        raw = 0.5 if not max_download and not max_favorite else (
            0.7 * (downloads / max_download if max_download else 0.0)
            + 0.3 * (favorites / max_favorite if max_favorite else 0.0)
        )
        evidence = download_counts.get(material.id, 0) + favorite_counts.get(material.id, 0)
        evidence_weight = min(1.0, evidence / 5.0)
        result[material.id] = 0.5 * (1.0 - evidence_weight) + raw * evidence_weight
    return result


def _type_preference_scores(user):
    """有至少五份不同资料的可靠行为时才启用类型偏好，否则返回 None。"""
    download_ids = set(DownloadRecord.objects.filter(
        user=user,
        activity_type__in=(DownloadRecord.ActivityType.LEGACY, DownloadRecord.ActivityType.DOWNLOAD),
        material_id__isnull=False,
    ).values_list("material_id", flat=True))
    favorite_ids = set(Favorite.objects.filter(user=user).values_list("material_id", flat=True))
    material_ids = download_ids | favorite_ids
    if len(material_ids) < RECOMMENDATION_CONFIG["type_preference_min_actions"]:
        return None
    type_counts = {}
    for type_id, file_type in Material.objects.filter(id__in=material_ids).values_list("material_type_id", "file_type"):
        key = type_id or file_type or "other"
        type_counts[key] = type_counts.get(key, 0) + 1
    if not type_counts:
        return None
    maximum = max(type_counts.values())
    return {key: 0.5 + 0.5 * (count / maximum) for key, count in type_counts.items()}


def _freshness(created_at, now):
    if not created_at:
        return 0.0
    age_days = max(0.0, (now - created_at).total_seconds() / 86400)
    return 0.5 ** (age_days / RECOMMENDATION_CONFIG["freshness_half_life_days"])


def _serialize_candidate(
    material, score, relevance, reason, is_exploration, is_favorited,
    display_name="",
):
    course = material.course
    return {
        "id": material.id,
        "title": material.title,
        "course_code": course.code if course else "",
        "course_name": display_name or (course.name if course else ""),
        "uploader_name": (material.uploader.first_name if material.uploader else material.uploader_name) or "",
        "course_type": course.course_type if course else "",
        "file_type": material.material_type.name if material.material_type else (material.file_type or "其他"),
        "file_extension": (material.file_name or "").rsplit(".", 1)[-1].lower() if "." in (material.file_name or "") else "",
        "file_size": material.file_size,
        "teacher": material.teacher or "",
        "description": material.description or "",
        "created_at": material.created_at.strftime("%Y-%m-%d") if material.created_at else "",
        "download_count": material.download_count or 0,
        "favorite_count": material.favorite_count or 0,
        "is_favorited": is_favorited,
        "score": round(score, 6),
        "relevance": round(relevance, 6),
        "reason": reason,
        "is_exploration": is_exploration,
    }


def api_recommendations(request):
    """GET /api/recommendations/ — 返回结构化理由，并支持刷新时切换候选窗口。"""
    user = _get_user(request)
    requested_limit = request.GET.get("limit", "4")
    try:
        limit = max(1, min(int(requested_limit), RECOMMENDATION_CONFIG["page_limit"]))
    except (TypeError, ValueError):
        limit = RECOMMENDATION_CONFIG["desktop_limit"]
    try:
        refresh_index = max(0, int(request.GET.get("refresh", "0")))
    except (TypeError, ValueError):
        refresh_index = 0

    now = timezone.now()
    source_by_course, signal_names, practical_names = (
        _course_signals(user, now, request=request) if user else ({}, [], {})
    )
    ghost_ids = DeletionRecord.objects.values_list("material_id", flat=True)
    base = Material.objects.filter(
        review_status="approved", course__isnull=False,
    ).exclude(id__in=ghost_ids).exclude(_test_account_q()).select_related(
        "course", "course__merged_into", "material_type", "uploader",
    ).annotate(favorite_count=Count("favorited_by", distinct=True))
    from .plaza import _visible_course_ids
    visible_ids = _visible_course_ids(user, request=request)
    if visible_ids is not None:
        base = base.filter(course_id__in=visible_ids)

    if source_by_course:
        related_filter = _course_filter(set(source_by_course))
        related = list(base.filter(related_filter).order_by("-created_at", "id")[:400])
        fallback_limit = max(0, RECOMMENDATION_CONFIG["candidate_limit"] - len(related))
        fallback = list(base.exclude(related_filter).order_by("-download_count", "-created_at", "id")[:fallback_limit])
        candidates = related + fallback
    else:
        candidates = list(base.order_by("-download_count", "-created_at", "id")[:RECOMMENDATION_CONFIG["candidate_limit"]])

    if not candidates:
        return _ok({
            "items": [], "mode": "empty", "signals": [], "has_unacquired_related": False,
            "related_exhausted": False, "type_preference_applied": False, "config": RECOMMENDATION_CONFIG,
        })

    acquired_ids = set()
    favorite_ids = set()
    type_preferences = None
    if user:
        favorite_ids = set(Favorite.objects.filter(user=user).values_list("material_id", flat=True))
        acquired_ids |= favorite_ids
        acquired_ids |= set(DownloadRecord.objects.filter(
            user=user,
            activity_type__in=(DownloadRecord.ActivityType.LEGACY, DownloadRecord.ActivityType.DOWNLOAD),
            material_id__isnull=False,
        ).values_list("material_id", flat=True))
        type_preferences = _type_preference_scores(user)

    merged_map = {
        cid: mid for cid, mid in Course.objects.filter(
            merged_into__isnull=False
        ).values_list("id", "merged_into_id")
    }
    download_counts, favorite_counts = _interaction_counts([material.id for material in candidates])
    quality = _quality_scores(candidates, download_counts, favorite_counts)
    scored = []
    for material in candidates:
        root_id = _resolve_root_id(material.course_id, merged_map)
        relevance, reason = source_by_course.get(root_id, (
            RECOMMENDATION_CONFIG["course_weights"]["fallback"], "热门资料。"
        ))
        if user and material.id in acquired_ids:
            continue
        type_key = material.material_type_id or material.file_type or "other"
        type_preference = type_preferences.get(type_key, 0.5) if type_preferences else 0.5
        fresh = _freshness(material.created_at, now)
        is_exploration = bool(
            user and relevance >= 0.85 and
            material.created_at and (now - material.created_at) <= timedelta(days=30) and
            download_counts.get(material.id, 0) + favorite_counts.get(material.id, 0) <= 2
        )
        score = (
            RECOMMENDATION_CONFIG["score_weights"]["relevance"] * relevance
            + RECOMMENDATION_CONFIG["score_weights"]["quality"] * quality[material.id]
            + RECOMMENDATION_CONFIG["score_weights"]["freshness"] * fresh
            + RECOMMENDATION_CONFIG["score_weights"]["type_preference"] * type_preference
        )
        scored.append((score, material, relevance, reason, is_exploration))

    scored.sort(key=lambda row: (
        -row[0], -row[2],
        -(row[1].created_at.timestamp() if row[1].created_at else 0), row[1].id,
    ))
    if user and len(scored) > 2:
        explore = next((row for row in scored if row[4]), None)
        if explore and explore is not scored[min(2, len(scored) - 1)]:
            scored.remove(explore)
            scored.insert(min(2, len(scored)), explore)

    has_unacquired_related = any(row[2] >= 0.35 for row in scored)
    # 默认请求保持稳定排序；点击刷新时从排序后的候选池切换起点，保留推荐分数
    # 的总体优先级，同时让有足够候选的页面真正展示下一批资料。
    if refresh_index and len(scored) > 1:
        offset = refresh_index % len(scored)
        scored = scored[offset:] + scored[:offset]
    selected = []
    course_counts = {}
    for row in scored:
        root_id = _resolve_root_id(row[1].course_id, merged_map)
        if course_counts.get(root_id, 0) >= 2:
            continue
        selected.append(row)
        course_counts[root_id] = course_counts.get(root_id, 0) + 1
        if len(selected) >= limit:
            break

    education = education_for_user(user, request)
    tree_names = course_display_names(
        {m.course_id for _, m, _, _, _ in selected if m.course_id}
        | {_resolve_root_id(m.course_id, merged_map) for _, m, _, _, _ in selected if m.course_id},
        education=education,
    )
    mode = "personalized" if source_by_course else "popular"
    items = [_serialize_candidate(
        material, score, relevance, reason, is_exploration, material.id in favorite_ids,
        practical_names.get(_resolve_root_id(material.course_id, merged_map))
        or tree_names.get(_resolve_root_id(material.course_id, merged_map))
        or tree_names.get(material.course_id)
        or "",
    )
             for score, material, relevance, reason, is_exploration in selected]
    return _ok({
        "items": items,
        "mode": mode,
        "signals": signal_names,
        "has_unacquired_related": has_unacquired_related,
        "related_exhausted": bool(source_by_course) and not has_unacquired_related,
        "type_preference_applied": bool(type_preferences),
        "config": RECOMMENDATION_CONFIG,
    })
