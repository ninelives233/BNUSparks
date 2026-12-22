"""
BNU Sparks · 木铎星火 — 课程树辅助（存在性收敛、壳节点去重、preload 缓存、树构建/遍历）
"""

import threading

from django.db.models import F, Value
from django.db.models.functions import Replace, Upper

from ..models import Course, CourseCategory, Material


def _normalize_course_code(value):
    """课程代码统一口径：忽略大小写、连字符和历史通配符。"""
    return str(value or "").strip().upper().replace("*", "").replace("-", "")


def _normalized_course_code_expression(field_name="code"):
    """返回可用于数据库查询的课程代码归一化表达式。"""
    return Upper(
        Replace(
            Replace(F(field_name), Value("*"), Value("")),
            Value("-"), Value(""),
        )
    )

# ── 课程存在性收敛 / 壳节点去重（v=165） ──
# 同一课程代码在历史种子中可能有多条 Course 行（每学院一条）。文件按 code
# 全局解析 → 同码课程本质共享同一目录。凡「新建课程」类操作（申请批准 /
# 管理模式建课程文件夹）都应收敛复用既有 Course，而非对多行同码硬报错。
# 放本模块避免 course_requests → operations 循环依赖。

def _find_existing_course(code, college_id=None):
    """确定性收敛同码 Course：① 学院匹配 → ② 有已审资料（最早）→ ③ 最早。找不到返回 None。

    同名合并别名课程跟随到主课程（资料目录统一归属主课程）。
    """
    normalized_code = _normalize_course_code(code)
    if not normalized_code:
        return None
    qs = Course.objects.annotate(
        _normalized_code=_normalized_course_code_expression()
    ).filter(_normalized_code=normalized_code)
    if college_id:
        hit = qs.filter(college_id=college_id).first()
        if hit:
            return _follow_merge(hit)
    hit = qs.filter(materials__is_approved=True).order_by("id").first()
    if hit:
        return _follow_merge(hit)
    return _follow_merge(qs.order_by("id").first())


def _follow_merge(course):
    """跟随同名合并链到主课程（别名课程的资料目录/文件列表跟随主课程）。带环保护。"""
    seen = set()
    while course is not None and course.merged_into_id and course.id not in seen:
        seen.add(course.id)
        if course.merged_into_id in seen:
            break
        course = course.merged_into
    return course


def _merged_codes_map(courses=None):
    """{主课程 id: [(别名 id, 别名代码)]} —— 同名同位合并显示用。

    跟随多跳 merged_into 链到最终主课程（带 seen 防环）。
    别名带 id 供隐藏同层别名叶子等场景使用；v271 起主课程叶子在
    任何位置都标注全部别名代码（资料目录/上传/搜索本就全局跟随主课程，
    v165 自动合并只建别名 Course 不建别名叶子，同层共现判断永远不成立）。
    """
    out = {}
    if courses is not None:
        iter_courses = list(courses)
        parent_map = {c.id: c.merged_into_id for c in iter_courses if c.merged_into_id}
    else:
        iter_courses = list(Course.objects.filter(merged_into__isnull=False))
        parent_map = {c.id: c.merged_into_id for c in iter_courses}
    for c in iter_courses:
        if not c.merged_into_id:
            continue
        seen = {c.id}
        root_id = c.merged_into_id
        while root_id and root_id in parent_map and root_id not in seen:
            seen.add(root_id)
            next_id = parent_map[root_id]
            if not next_id or next_id in seen:
                break
            root_id = next_id
        if root_id and root_id != c.id:
            out.setdefault(root_id, []).append((c.id, c.code))
    return out


def _find_leaf_under_parent(parent, course):
    """父节点下是否已有指向该 Course 的叶子（壳节点去重用）。"""
    if parent is None or course is None:
        return None
    return CourseCategory.objects.filter(parent=parent, course=course).first()


# ── Category/Course batch preload (request-scoped) ──
_thread_local = threading.local()


def _get_category_preload():
    """惰性加载全部 CourseCategory + Course 到线程局部存储。

    首次调用执行 2 次查询（全部 cat + 全部 course），
    后续同请求内直接返回缓存数据。
    """
    if hasattr(_thread_local, 'cat_preload'):
        return _thread_local.cat_preload

    all_cats = list(CourseCategory.objects.select_related('course', 'course__merged_into').all())
    child_map = {}
    cat_by_id = {}
    for c in all_cats:
        cat_by_id[c.id] = c
        child_map.setdefault(c.parent_id, []).append(c)

    all_courses = list(Course.objects.all())
    course_by_code = {c.code: c for c in all_courses}
    course_by_id = {c.id: c for c in all_courses}

    _thread_local.cat_preload = {
        'child_map': child_map,
        'cat_by_id': cat_by_id,
        'course_by_code': course_by_code,
        'course_by_id': course_by_id,
        'merged_codes': _merged_codes_map(all_courses),
    }
    return _thread_local.cat_preload


def _clear_category_preload():
    """清除线程局部预加载数据（主要用于测试隔离）"""
    if hasattr(_thread_local, 'cat_preload'):
        del _thread_local.cat_preload


def _get_courses_in_category_preloaded(cat, preload):
    """纯内存递归遍历分类树 — 0 次 SQL。

    使用 preload 中的 child_map/cat_by_id/course_by_code
    替代所有 DB 查询。cat_by_id 确保 FK 安全的课程访问。
    """
    child_map = preload['child_map']
    cat_by_id = preload['cat_by_id']
    course_by_code = preload['course_by_code']

    courses = []

    if cat.course_id:
        preloaded_cat = cat_by_id.get(cat.id)
        if preloaded_cat and preloaded_cat.course_id:
            courses.append(preloaded_cat.course)

    if cat.course_text:
        code = cat.course_text.replace("*", "").replace("-", "")
        if code:
            courses.extend(
                c for c in course_by_code.values()
                if c.code.startswith(code)
            )

    for child in child_map.get(cat.id, []):
        courses.extend(_get_courses_in_category_preloaded(child, preload))

    return courses


# ═══════════════════════════════════════════════════════════════
# 课程树
# ═══════════════════════════════════════════════════════════════

def _build_tree_node(qs, *, preload=None, parent_path=()):
    """递归构建课程树节点

    当提供 preload 参数时，使用预加载数据避免 N+1 查询。
    preload = {
        'child_map': {parent_id: [CourseCategory]},
        'course_by_code': {code: Course},
        'material_counts': {code: int},
        'merged_codes': {主课程id: [(别名id, 别名代码)]},
    }
    """
    result = []
    child_map = preload.get('child_map') if preload else None
    course_by_code = preload.get('course_by_code') if preload else None
    course_by_id = preload.get('course_by_id') if preload else None
    material_counts = preload.get('material_counts') if preload else None
    merged_codes = preload.get('merged_codes') if preload is not None else None
    if merged_codes is None:
        merged_codes = _merged_codes_map()

    def _resolve_primary(course_obj):
        if course_by_id:
            cur = course_obj
            seen = set()
            while cur is not None and cur.merged_into_id and cur.id not in seen:
                seen.add(cur.id)
                nxt = course_by_id.get(cur.merged_into_id)
                if nxt is None or nxt.id in seen:
                    break
                cur = nxt
            return cur
        return _follow_merge(course_obj)

    # 本层已有的课程 id 集合：别名叶子若其主课程叶子也在本层 → 并入主叶子显示
    course_ids_here = {c.course_id for c in qs if c.course_id}

    for cat in qs:
        if cat.is_divider:
            result.append({"divider": True})
            continue

        node = {}
        node["id"] = cat.id
        if cat.name:
            node["name"] = cat.name
        if cat.education_level:
            node["educationLevel"] = cat.education_level
        if cat.icon_class:
            node["iconClass"] = cat.icon_class
        if cat.is_math_card:
            node["mathCard"] = True
        if cat.is_third_row:
            node["thirdRow"] = True
        # 学院 ID（用于前端权限匹配）
        if cat.course_id and cat.course.college_id:
            node["collegeId"] = cat.course.college_id

        if child_map is not None:
            children = child_map.get(cat.id, [])
        else:
            children = list(cat.children.all())

        if children:
            built = _build_tree_node(
                children,
                preload=preload,
                parent_path=(*parent_path, cat.name),
            )
            node["children"] = built
            # 从子节点传播 collegeId 向上
            if "collegeId" not in node:
                for child in built:
                    cid = child.get("collegeId")
                    if cid:
                        node["collegeId"] = cid
                        break
        elif cat.course_id:
            course = cat.course
            primary = _resolve_primary(course)
            if course.merged_into_id and primary is not None and primary.id != course.id and primary.id in course_ids_here:
                # 同名同位不同码合并：主课程叶子在本层，别名叶子不再单独出现
                continue
            if course.merged_into_id and primary is not None and primary.id != course.id:
                # 别名叶子单独出现（主课程叶子不在本层）：只显示自己的单码，
                # 资料目录仍跟随主课程（files/上传接口会 _follow_merge）。
                node["courseId"] = course.code
            else:
                node["courseId"] = course.code
                # v271 起主叶子标注全部别名代码（不再要求别名叶子同层共现）：
                # v165 自动合并只建别名 Course 不建别名叶子，同层判断永远不
                # 成立；资料/上传/搜索均全局跟随主课程，标注内容不会失真。
                alias_codes = [
                    a_code for _a_id, a_code in merged_codes.get(course.id, [])
                    if a_code and a_code != course.code
                ]
                if alias_codes:
                    node["courseCodes"] = list(dict.fromkeys([course.code] + alias_codes))
            count_code = primary.code if primary is not None else course.code
            if material_counts is not None:
                node["fileCount"] = material_counts.get(count_code, 0)
            else:
                node["fileCount"] = Material.objects.filter(
                    course__code=count_code, is_approved=True
                ).count()
        elif cat.course_text:
            code = cat.course_text.replace("*", "").replace("-", "")
            if code:
                if "*" not in cat.course_text and material_counts is not None:
                    # 通过 preload 数据匹配课程
                    matched = []
                    for cc in course_by_code.values():
                        if cc.code.startswith(code):
                            matched.append(cc)
                    if len(matched) == 1:
                        node["courseId"] = matched[0].code
                        if matched[0].college_id:
                            node["collegeId"] = matched[0].college_id
                    else:
                        node["courseId"] = cat.course_text
                    node["fileCount"] = sum(
                        material_counts.get(c.code, 0) for c in matched
                    )
                elif "*" not in cat.course_text:
                    real = Course.objects.filter(code__startswith=code)
                    if real.count() == 1:
                        node["courseId"] = real[0].code
                        if real[0].college_id:
                            node["collegeId"] = real[0].college_id
                    else:
                        node["courseId"] = cat.course_text
                    node["fileCount"] = Material.objects.filter(
                        course__code__startswith=code, is_approved=True
                    ).count()
                else:
                    node["courseId"] = cat.course_text
                    if material_counts is not None:
                        matched = []
                        for cc in course_by_code.values():
                            if cc.code.startswith(code):
                                matched.append(cc)
                        node["fileCount"] = sum(
                            material_counts.get(c.code, 0) for c in matched
                        )
                    else:
                        node["fileCount"] = Material.objects.filter(
                            course__code__startswith=code, is_approved=True
                        ).count()

        result.append(node)

    # 显示次序：中间文件夹与空分类目录按原 order 显示，真正的课程叶子（含 courseId）置后。
    # 空分类目录（无 children、无 courseId 的命名分类）也是结构节点——如尚未导入课程的
    # 通识课大类（艺术鉴赏与审美体验/经典研读与文化传承），不应被当叶子排到末尾。
    # 课程文件夹按既有 order 排列；纯课程列表通常按资料数/名称整理，
    # 但生物科学专业拓展课需要保留培养方案表中的顺序。
    if result and any("children" in r for r in result):
        result.sort(key=lambda r: 1 if ("courseId" in r and "children" not in r) else 0)
    elif result and parent_path != (
        "专业课", "生命科学学院", "生物科学", "分流培养课程",
        "拔尖创新人才模块", "专业选修课Ⅱ", "专业拓展课",
    ):
        result.sort(key=lambda r: (0 if r.get("fileCount", 0) else 1, r.get("name", "")))

    return result


def _get_courses_in_category(cat):
    """递归获取分类节点下所有 Course 实例（自动使用预加载数据，若可用）"""
    preload = getattr(_thread_local, 'cat_preload', None)
    if preload is not None:
        return _get_courses_in_category_preloaded(cat, preload)

    courses = []
    if cat.course_id:
        courses.append(cat.course)
    if cat.course_text:
        code = cat.course_text.replace("*", "").replace("-", "")
        if code:
            courses.extend(Course.objects.filter(code__startswith=code))
    for child in cat.children.all():
        courses.extend(_get_courses_in_category(child))
    return courses


def _node_contains_course(node, course):
    """分类节点是否包含该课程（叶子 FK 或 course_text 前缀命中）"""
    if course is None or node is None:
        return False
    if node.course_id == course.id:
        return True
    pattern = (node.course_text or "").replace("*", "").replace("-", "")
    return bool(pattern) and (course.code or "").startswith(pattern)


def _college_node_of(cat):
    """返回 cat 所属的一级节点（根的直属子节点 = 学院/通识大类；cat 是根时返回 None）"""
    if cat is None:
        return None
    chain = []
    p = cat
    while p:
        chain.append(p)
        p = p.parent
    return chain[-2] if len(chain) >= 2 else None


def _node_under(cat, ancestor):
    """cat 是否等于 ancestor 或是其后代"""
    p = cat
    while p:
        if p.pk == ancestor.pk:
            return True
        p = p.parent
    return False


def _find_nodes_containing_course(root, course):
    """在 root 子树内找出所有包含 course 的分类节点（叶子 FK 或 course_text 前缀）"""
    found = []
    if _node_contains_course(root, course):
        found.append(root)
    stack = list(root.children.all())
    while stack:
        n = stack.pop()
        if _node_contains_course(n, course):
            found.append(n)
        stack.extend(n.children.all())
    return found


def course_display_meta(course_ids, education=None):
    """course_id → 导航树叶子名及其祖先分类路径。

    管理员重命名目录只改 CourseCategory.name，不同步 Course.name；
    展示端（首页、访问记录等）统一以树节点名为准，与面包屑一致。
    同一课程被多个叶子引用时取树序（order, id）第一个；查不到的
    course_id 不在返回映射中，调用方自行回退到 Course.name / 快照。
    """
    wanted = {cid for cid in course_ids if cid}
    if not wanted:
        return {}
    meta = {}
    categories = list(CourseCategory.objects.only(
        "id", "parent_id", "order", "name", "course_id", "is_divider", "education_level"
    ).order_by("order", "id"))
    if education is not None:
        from ..services.course_visibility import visible_category_ids
        allowed = visible_category_ids(
            ({"id": c.id, "parent_id": c.parent_id, "name": c.name,
              "education_level": c.education_level} for c in categories),
            education,
        )
        categories = [c for c in categories if c.id in allowed]
    children_by_parent = {}
    for category in categories:
        children_by_parent.setdefault(category.parent_id, []).append(category)

    def collect(nodes, ancestors):
        for category in nodes:
            children = children_by_parent.get(category.id, [])
            if (not category.is_divider and not children
                    and category.course_id in wanted and category.name):
                meta.setdefault(category.course_id, {
                    "name": category.name, "section_path": " / ".join(ancestors),
                })
            if children:
                collect(children, ancestors + ([category.name] if category.name else []))

    for root in children_by_parent.get(None, []):
        # 根板块不作为课程叶子，但属于叶子的祖先路径。
        collect(children_by_parent.get(root.id, []), [root.name] if root.name else [])
    return meta


def course_display_names(course_ids, education=None):
    """沿用树序和培养层次规则，仅返回课程显示名称。"""
    return {cid: item["name"] for cid, item in course_display_meta(course_ids, education).items()}


# ═══════════════════════════════════════════════════════════════
# 管辖范围显示
# ═══════════════════════════════════════════════════════════════

def _unique_college_names(colleges):
    """College 列表按全称去重"""
    seen = set()
    result = []
    for c in colleges:
        if c.name not in seen:
            seen.add(c.name)
            result.append({"id": c.id, "name": c.short_name or c.name})
    return result
