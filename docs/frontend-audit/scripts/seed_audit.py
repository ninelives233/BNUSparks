#!/usr/bin/env python3
"""Seed the isolated frontend-audit database with synthetic data.

Run from the repository root:
  PYTHONPATH=docs/frontend-audit/scripts DJANGO_SETTINGS_MODULE=settings_audit \
    python3 docs/frontend-audit/scripts/seed_audit.py

The script is idempotent. Every username is prefixed 2099audit_; no production
or repository data directory is touched.
"""

import base64
import json
import os
import time
from pathlib import Path

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "settings_audit")

import django  # noqa: E402

django.setup()

from django.conf import settings  # noqa: E402
from django.contrib.auth.models import User  # noqa: E402
from django.core.management import call_command  # noqa: E402
from django.db import connection  # noqa: E402
from django.utils import timezone  # noqa: E402

from materials.views.utils_auth import _jwt_encode  # noqa: E402
from materials.models import (  # noqa: E402
    Announcement,
    College,
    Course,
    CourseCategory,
    CourseCreationRequest,
    CourseFavorite,
    DownloadRecord,
    Favorite,
    Major,
    Material,
    MaterialType,
    Notification,
    QaAnswer,
    QaConfig,
    QaQuestion,
    QaTag,
    Report,
    UserProfile,
    UserTimetable,
)

PASSWORD = "audit-only-pass"
PREFIX = "2099audit_"
ROOT = Path(__file__).resolve().parent
MEDIA = Path(settings.MEDIA_ROOT)
MEDIA.mkdir(parents=True, exist_ok=True)


def assert_isolated():
    values = {
        "DATABASES.default.NAME": settings.DATABASES["default"]["NAME"],
        "MEDIA_ROOT": settings.MEDIA_ROOT,
        "STATIC_ROOT": settings.STATIC_ROOT,
        "GROUP_QR_DIR": settings.GROUP_QR_DIR,
    }
    for label, value in values.items():
        text = str(value)
        if not text.startswith("/tmp/bnusparks_audit/") and text != "/tmp/bnusparks_audit":
            raise RuntimeError(f"{label} is not isolated: {text}")
    print("isolated paths:")
    for label, value in values.items():
        print(f"  {label}={value}")


def user(key, nickname, role=UserProfile.Role.USER, education="本科", college="审计学院", major="审计学专业", **profile_extra):
    username = PREFIX + key
    obj, _ = User.objects.update_or_create(
        username=username,
        defaults={"first_name": nickname, "email": f"{username}@mail.bnu.edu.cn", "is_active": True},
    )
    obj.set_password(PASSWORD)
    obj.save(update_fields=["password"])
    defaults = {
        "role": role,
        "identity_education": education,
        "identity_college": college,
        "identity_major": major,
        "bio": f"frontend audit synthetic profile for {key}"[:200],
    }
    defaults.update(profile_extra)
    profile, _ = UserProfile.objects.update_or_create(user=obj, defaults=defaults)
    return obj, profile


def png_bytes():
    # 1x1 transparent PNG.
    return base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    )


def pdf_bytes(title):
    stream = f"BT /F1 18 Tf 72 720 Td ({title}) Tj ET".encode("latin-1", "replace")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for i, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects)+1}\n0000000000 65535 f \n".encode()
    for pos in offsets[1:]:
        out += f"{pos:010d} 00000 n \n".encode()
    out += f"trailer << /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


def write_file(rel, content):
    path = MEDIA / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(content, str):
        path.write_text(content, encoding="utf-8")
        return path.stat().st_size
    path.write_bytes(content)
    return path.stat().st_size


def category(name, parent=None, course=None, education_level="", order=0):
    obj, _ = CourseCategory.objects.update_or_create(
        name=name,
        parent=parent,
        defaults={
            "course": course,
            "education_level": education_level,
            "order": order,
            "is_divider": False,
            "is_math_card": False,
            "is_third_row": False,
        },
    )
    return obj


def make_material(course, mtype, uploader, idx, title=None, ext="txt", status="approved", downloads=0, filename=None):
    title = title or f"审计测试资料 {idx:03d}"
    filename = filename or f"audit-{idx:03d}.{ext}"
    rel = f"audit/{course.code}/{filename}"
    if ext == "pdf":
        size = write_file(rel, pdf_bytes("BNU Sparks audit PDF"))
    elif ext == "png":
        size = write_file(rel, png_bytes())
    else:
        size = write_file(rel, f"{title}\n这是用于前端审计的合成文本内容。\n" * 3)
    obj, _ = Material.objects.update_or_create(
        course=course,
        file_path=rel,
        defaults={
            "title": title,
            "teacher": "审计教师" if idx % 3 else "姓名特别特别长的审计课程任课教师",
            "material_type": mtype,
            "description": "合成描述：用于排版、溢出、分页、对比度与焦点可见性审计。",
            "file_name": filename,
            "file_size": size,
            "file_type": ext,
            "uploader": uploader,
            "uploader_name": uploader.first_name or uploader.username,
            "download_count": downloads,
            "view_count": downloads // 2,
            "review_status": status,
            "is_approved": status == "approved",
            "review_notes": "审核意见：文件名或版权范围需要补充说明。" if status == "rejected" else "",
            "reviewed_by": uploader if status != "pending" else None,
            "reviewed_at": timezone.now() if status != "pending" else None,
        },
    )
    return obj


def main():
    assert_isolated()
    if "django_cache" not in connection.introspection.table_names():
        call_command("createcachetable", verbosity=0)

    users = {}
    users["user"], _ = user("user", "审计同学")
    users["master"], _ = user("master", "硕士同学", education="硕士", major="审计硕士")
    users["newbie"], _ = user("newbie", "新同学", education="", college="", major="")
    users["emoji"], _ = user("emoji", "🌟🌟🌟🌟")
    users["longname"], _ = user(
        "longname", "前端审计专用超长昵称" + "长" * 30
    )
    users["mod"], _ = user("mod", "版主审计", role=UserProfile.Role.MODERATOR, can_moderate_qa=True)
    users["admin"], _ = user("admin", "总管理审计", role=UserProfile.Role.SUPER_ADMIN, can_moderate_qa=True)
    users["admin"].is_staff = True
    users["admin"].is_superuser = True
    users["admin"].save(update_fields=["is_staff", "is_superuser"])

    college_a, _ = College.objects.update_or_create(
        slug="audit-college", defaults={"name": "审计学院", "short_name": "审计", "order": 1, "description": "合成学院"}
    )
    college_b, _ = College.objects.update_or_create(
        slug="audit-long-college", defaults={"name": "名字特别长的交叉学科与未来发展审计学院", "short_name": "长学院", "order": 2}
    )
    college_c, _ = College.objects.update_or_create(
        slug="audit-empty-college", defaults={"name": "空数据学院", "short_name": "空院", "order": 3}
    )
    for college in (college_a, college_b, college_c):
        Major.objects.update_or_create(
            college=college, name="审计学专业", level="本科", defaults={"order": 1, "is_active": True}
        )
    Major.objects.update_or_create(
        college=college_a, name="审计硕士", level="硕士", defaults={"order": 2, "is_active": True, "track": "academic"}
    )

    users["submod"], submod_profile = user(
        "submod", "小版主审计", role=UserProfile.Role.SUB_MODERATOR, can_moderate_qa=True
    )
    submod_profile.managed_majors.set([college_a])
    submod_profile.can_moderate_qa = True
    submod_profile.save(update_fields=["can_moderate_qa"])

    # Course tree: undergraduate major branch, general branch, and master branch.
    major_root = category("专业课", order=1)
    general_root = category("通识课", order=2)
    college_node = category(college_a.name, major_root, order=1)
    ug_node = category("审计学专业", college_node, order=1)
    master_node = category("硕士", college_node, education_level="硕士", order=2)
    long_college_node = category(college_b.name, major_root, order=2)
    long_major_node = category("长名称专业", long_college_node, order=1)
    general_cat = category("合成通识分类", general_root, order=1)

    def course(code, name, college=college_a, ctype="major"):
        obj, _ = Course.objects.update_or_create(
            code=code,
            defaults={"name": name, "college": college, "course_type": ctype, "description": "合成课程简介"},
        )
        return obj

    normal = course("AUDIT101", "审计学导论")
    long_course = course("AUDITLONG", "超长名称审计课程" + "长" * 37)
    unbroken = course("AUDITENG", "Pneumonoultramicroscopicsilicovolcanoconiosis Studies")
    empty_course = course("AUDITEMPTY", "零资料课程")
    one_course = course("AUDITONE", "单资料课程")
    many_course = course("AUDITMANY", "分页测试课程")
    master_course = course("AUDITM501", "硕士审计研究方法")
    general_course = course("AUDITGEN", "大学审计通识", college=None, ctype="general")

    for c, parent in [
        (normal, ug_node), (long_course, long_major_node), (unbroken, ug_node),
        (empty_course, ug_node), (one_course, ug_node), (many_course, ug_node),
        (master_course, master_node), (general_course, general_cat),
    ]:
        category(c.name, parent, course=c)

    # Deterministically replace audit materials for these courses so counts stay exact.
    # Remove prior synthetic reports first: their material FK is SET_NULL, so
    # deleting materials before reports would make reruns accumulate rows.
    Report.objects.filter(reporter__username__startswith=PREFIX).delete()
    Notification.objects.filter(recipient__username__startswith=PREFIX).delete()
    Material.objects.filter(course__code__startswith="AUDIT").delete()
    # Frontend upload/filter code has the production type IDs 1–7 hard-coded;
    # mirror those IDs and names so forms and type-dependent warnings render as they do in production.
    mtypes = {}
    for type_id, slug, name in [
        (1, "textbook", "课本"), (2, "exercises", "习题"), (3, "past-papers", "真题"),
        (4, "courseware", "课件"), (5, "notes", "笔记"), (6, "collections", "汇总"), (7, "other", "其他"),
    ]:
        mtypes[slug], _ = MaterialType.objects.update_or_create(id=type_id, defaults={"name": name, "slug": slug})
    type_cycle = [mtypes["notes"], mtypes["courseware"], mtypes["past-papers"], mtypes["other"]]

    txt = make_material(normal, type_cycle[0], users["user"], 1, "普通文本资料", "txt", downloads=123456)
    pdf = make_material(normal, type_cycle[1], users["user"], 2, "可预览 PDF 资料", "pdf", downloads=2048)
    png = make_material(normal, type_cycle[2], users["master"], 3, "图片资料", "png", downloads=88)
    make_material(
        normal, type_cycle[3], users["user"], 4,
        "超长中文文件名资料", "txt", downloads=7,
        filename="这是一份用于验证资料文件名换行截断与下载按钮布局表现的超长中文文件名.txt",
    )
    make_material(
        normal, type_cycle[0], users["master"], 5,
        "Unbroken English filename", "txt", downloads=12345,
        filename="Pneumonoultramicroscopicsilicovolcanoconiosiswithoutanybreaksinthefilename.txt",
    )
    make_material(one_course, type_cycle[0], users["user"], 6, "唯一的一份资料", "txt", downloads=1)
    for idx in range(100, 220):
        make_material(
            many_course, type_cycle[idx % len(type_cycle)], users["user" if idx % 2 else "master"], idx,
            title=f"分页压力测试资料第 {idx-99:03d} 号", ext="txt", downloads=(idx * 37) % 1000,
        )
    pending_a = make_material(normal, type_cycle[0], users["user"], 300, "待审核资料甲", "txt", status="pending")
    pending_b = make_material(master_course, type_cycle[1], users["master"], 301, "硕士待审核资料", "pdf", status="pending")
    rejected = make_material(normal, type_cycle[2], users["user"], 302, "被驳回资料", "txt", status="rejected")

    for c in (normal, long_course, unbroken, empty_course, one_course, many_course, master_course, general_course):
        c.material_count = c.materials.filter(review_status="approved").count()
        c.save(update_fields=["material_count"])

    # Reports, course creation request, QA, notifications, favorites, announcement.
    Report.objects.update_or_create(
        reporter=users["emoji"], material=txt, kind=Report.Kind.MATERIAL,
        defaults={
            "material_pk": txt.pk, "reporter_name": users["emoji"].first_name,
            "reasons": ["copyright", "wrong-course"], "detail": "合成举报：版权与课程归属均待核查。",
            "material_title": txt.title, "course_code": normal.code, "course_name": normal.name,
            "status": Report.Status.PENDING,
        },
    )
    Report.objects.update_or_create(
        reporter=users["longname"], target_user=users["user"], kind=Report.Kind.USER,
        defaults={
            "reporter_name": users["longname"].first_name, "reasons": ["spam"],
            "detail": "合成连带用户举报。", "target_user_name": users["user"].first_name,
            "status": Report.Status.PENDING,
        },
    )
    CourseCreationRequest.objects.update_or_create(
        user=users["user"], course_name="合成新建课程申请",
        defaults={
            "course_type": "major", "course_code": "AUDITNEW", "college": college_a,
            "target_category": ug_node, "status": "pending",
        },
    )

    tag_l1, _ = QaTag.objects.update_or_create(name="审计学部", level=1, defaults={"sort_order": 1})
    tag_l2, _ = QaTag.objects.update_or_create(name="课程学习", level=2, defaults={"sort_order": 1, "description": "课程与学习方法"})
    QaConfig.objects.update_or_create(pk=1, defaults={"user_open": True, "updated_by": users["admin"]})
    q_answers, _ = QaQuestion.objects.update_or_create(
        title="审计学导论怎么复习？",
        defaults={
            "content": "<p>期末考试临近，想知道怎样安排复习顺序。</p>",
            "author": users["master"], "tag_l1": tag_l1, "tag_l2": tag_l2, "view_count": 321,
        },
    )
    q_zero, _ = QaQuestion.objects.update_or_create(
        title="零回答问题是怎样展示的？",
        defaults={
            "content": "<p>这是一个暂时没有回答的问题。</p>",
            "author": users["user"], "tag_l1": tag_l1, "tag_l2": tag_l2, "view_count": 12,
        },
    )
    q_long, _ = QaQuestion.objects.update_or_create(
        title="这是一个标题特别长的问题用于验证问答列表和详情页在窄屏下是否会溢出或遮挡重要操作按钮",
        defaults={
            "content": "<p>" + "长正文内容用于验证段落间距、文本换行、中文标点挤压以及阅读宽度。" * 12 + "</p>",
            "author": users["longname"], "tag_l1": tag_l1, "tag_l2": tag_l2, "view_count": 999,
        },
    )
    q_pending, _ = QaQuestion.objects.update_or_create(
        title="待审核回答的母问题",
        defaults={
            "content": "<p>这个问题下保留一条待审核回答。</p>",
            "author": users["admin"], "tag_l1": tag_l1, "tag_l2": tag_l2,
        },
    )
    QaAnswer.objects.update_or_create(
        question=q_pending, author=users["user"], status="pending",
        defaults={"content": "<p>这是一条待审核回答，用于论坛管理分段。</p>"},
    )
    QaAnswer.objects.filter(question=q_answers).delete()
    for idx, text in enumerate([
        "先按章节整理错题，再回看讲义。",
        "可以把历年试卷按题型归类，最后两天集中复盘。",
        "建议结合课程笔记做思维导图；这个回答包含更多文本，用来观察回答卡片的高度、间距与操作按钮排布。" * 2,
    ], 1):
        QaAnswer.objects.create(
            question=q_answers, author=users["user" if idx != 2 else "master"],
            content=f"<p>{text}</p>", like_count=idx * 3, is_accepted=(idx == 1),
        )

    Favorite.objects.get_or_create(user=users["user"], material=txt)
    DownloadRecord.objects.filter(user__username__startswith=PREFIX).delete()
    DownloadRecord.objects.create(
        user=users["user"], material=txt, course_code=normal.code, course_name=normal.name,
        material_title=txt.title, file_name=txt.file_name, activity_type="download",
    )
    DownloadRecord.objects.create(
        user=users["user"], material=pdf, course_code=normal.code, course_name=normal.name,
        material_title=pdf.title, file_name=pdf.file_name, activity_type="preview",
    )
    CourseFavorite.objects.get_or_create(user=users["user"], course=normal)
    CourseFavorite.objects.get_or_create(user=users["user"], course=many_course)
    Notification.objects.get_or_create(
        recipient=users["user"], type="approved", material=txt,
        defaults={"title": "资料审核通过", "message": "你的资料已通过审核。", "course_code": normal.code, "course_name": normal.name},
    )
    Notification.objects.get_or_create(
        recipient=users["user"], type="rejected", material=rejected,
        defaults={"title": "资料审核驳回", "message": rejected.review_notes, "course_code": normal.code, "course_name": normal.name},
    )
    Notification.objects.get_or_create(
        recipient=users["user"], type="operation", material=None,
        defaults={"title": "问答有新回答", "message": "你关注的问题收到了新的回答。"},
    )
    Notification.objects.get_or_create(
        recipient=users["user"], type="report_result", material=None,
        defaults={"title": "举报处理结果", "message": "你提交的举报已经处理完成。"},
    )
    Announcement.objects.update_or_create(
        title="前端审计合成公告",
        defaults={"content": "这是一条处于发布状态的系统公告，仅用于本地界面审计。", "publisher": users["admin"], "is_published": True},
    )

    timetable_data = {
        "meta": {"semester": "2026-2027学年秋季学期"},
        "start": "2026-09-07",
        "importedAt": 1793160000000,
        "courses": [
            {"id": "audit-1", "code": "AUDIT101", "name": "审计学导论", "meetings": [
                {"ws": 1, "we": 16, "parity": 0, "day": 1, "ps": 1, "pe": 2, "room": "审101"},
                {"ws": 1, "we": 16, "parity": 0, "day": 3, "ps": 5, "pe": 6, "room": "审206"},
            ]},
            {"id": "audit-2", "code": "AUDITMANY", "name": "分页测试课程", "meetings": [
                {"ws": 1, "we": 16, "parity": 0, "day": 5, "ps": 7, "pe": 8, "room": "审305"},
            ]},
        ],
    }
    UserTimetable.objects.update_or_create(user=users["user"], defaults={"data": timetable_data})

    ids = {
        "users": {key: obj.pk for key, obj in users.items()},
        "college": college_a.pk,
        "courses": {
            "normal": normal.pk, "long": long_course.pk, "unbroken": unbroken.pk,
            "empty": empty_course.pk, "one": one_course.pk, "many": many_course.pk,
            "master": master_course.pk, "general": general_course.pk,
        },
        "materials": {"txt": txt.pk, "pdf": pdf.pk, "png": png.pk, "pending": pending_a.pk, "pending_master": pending_b.pk, "rejected": rejected.pk},
        "qa": {"answers": q_answers.pk, "zero": q_zero.pk, "long": q_long.pk},
        "categories": {
            "major_root": major_root.pk, "college": college_node.pk, "ug": ug_node.pk,
            "master": master_node.pk, "normal_leaf": None,
        },
    }
    # Category IDs are written without relying on a reverse relation name.
    ids["categories"]["normal_leaf"] = CourseCategory.objects.get(course=normal).pk

    from urllib.parse import quote
    normal_path = "/explorer/" + "/".join(quote(x) for x in ["专业课", college_a.name, "审计学专业", normal.name])
    long_path = "/explorer/" + "/".join(quote(x) for x in ["专业课", college_b.name, "长名称专业", long_course.name])
    many_path = "/explorer/" + "/".join(quote(x) for x in ["专业课", college_a.name, "审计学专业", many_course.name])
    college_path = "/explorer/" + "/".join(quote(x) for x in ["专业课", college_a.name])
    master_path = "/explorer/" + "/".join(quote(x) for x in ["专业课", college_a.name, "硕士", master_course.name])

    routes = build_routes(ids, normal_path, long_path, many_path, college_path, master_path)
    payload = {
        "base_url": "http://127.0.0.1:8765",
        "password": PASSWORD,
        "accounts": {
            key: {
                "username": PREFIX + key,
                "id": obj.pk,
                "role": obj.profile.role,
                "nickname": obj.first_name,
                "token": _jwt_encode({"user_id": obj.pk, "exp": int(time.time()) + 30 * 86400}),
            }
            for key, obj in users.items()
        },
        "ids": ids,
        "routes": routes,
    }
    (ROOT / "routes.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"seeded; routes written to {ROOT / 'routes.json'}")
    print(json.dumps(ids, ensure_ascii=False, indent=2))


def build_routes(ids, normal_path, long_path, many_path, college_path, master_path):
    uid = ids["users"]
    mid = ids["materials"]
    qid = ids["qa"]
    guest = [
        ("guest-home", "/"), ("guest-plaza", "/plaza"), ("guest-explorer", "/explorer"),
        ("guest-explorer-college", college_path), ("guest-course", normal_path),
        ("guest-course-direct", normal_path + "?course=AUDIT101"),
        ("guest-file-txt", f"/file/{mid['txt']}"), ("guest-file-pdf", f"/file/{mid['pdf']}"),
        ("guest-search", "/search?q=审计"), ("guest-search-material", "/search?q=审计&type=material"),
        ("guest-search-empty", "/search?q=zzzz-no-results"),
        ("guest-qa", "/qa"), ("guest-qa-answers", f"/qa/questions/{qid['answers']}"),
        ("guest-qa-zero", f"/qa/questions/{qid['zero']}"), ("guest-qa-long", f"/qa/questions/{qid['long']}"),
        ("guest-about", "/about"), ("guest-tutorial", "/tutorial"), ("guest-announcements", "/announcements"),
        ("guest-rankings", "/rankings"), ("guest-leaderboard", "/leaderboard"), ("guest-recent", "/recent"),
        ("guest-user-public", f"/user/{uid['user']}"),
        ("guest-login-modal", "/", "login_modal"), ("guest-register", "/", "register_modal"),
    ]
    user = [
        ("user-home", "/"), ("user-plaza", "/plaza"), ("user-profile", "/profile"),
        ("user-uploads", "/uploads"), ("user-downloads", "/downloads"), ("user-favorites", "/favorites"),
        ("user-notifications", "/notifications"), ("user-timetable", "/timetable"), ("user-upload", "/upload"),
        ("user-new-course", "/new-course"), ("user-qa-compose", "/qa/compose/question/create"),
        ("user-appearance", "/", "appearance_drawer"), ("user-long-course", long_path), ("user-many-course", many_path),
        ("user-notification-drawer", "/", "notification_drawer"),
        ("mobile-nav-bottom", "/", "mobile_nav_bottom"), ("mobile-nav-burger", "/", "mobile_nav_burger"),
    ]
    master = [("master-home", "/"), ("master-plaza", "/plaza")]
    newbie = [("newbie-home-first-login", "/")]
    emoji = [("emoji-user-public", f"/user/{uid['emoji']}"), ("emoji-profile", "/profile")]
    longname = [("longname-user-public", f"/user/{uid['longname']}"), ("longname-profile", "/profile")]
    admin_tabs = ["overview", "pending", "history", "deletions", "operations", "report-history", "qa-records", "users", "placeholders"]
    privileged = []
    for role in ("submod", "mod", "admin"):
        privileged.append((f"{role}-manage", "/manage"))
        for tab in admin_tabs:
            privileged.append((f"{role}-manage-{tab}", "/manage", {"click": f".admin-tab[data-tab='{tab}']"}))
    for pending_type in ("file", "course", "forum", "report"):
        privileged.append((
            f"admin-manage-pending-{pending_type}", "/manage",
            {"click": ".admin-tab[data-tab='pending']", "script": f"switchPendingType('{pending_type}')"},
        ))
    for section in ("trend", "identity", "timetable", "downloads", "health", "users"):
        privileged.append((
            f"admin-manage-users-{section}", "/manage",
            {"click": ".admin-tab[data-tab='users']", "script": f"switchAdminUserSection('{section}')"},
        ))
    privileged.append(("admin-custom-confirm", "/manage", {"click": ".admin-tab[data-tab='placeholders']", "action": "custom_confirm"}))
    masterspecial = [("master-course-page", master_path)]

    def pack(items, role):
        out = []
        for item in items:
            name, path = item[0], item[1]
            action = item[2] if len(item) > 2 else None
            row = {"name": name, "role": role, "path": path}
            if isinstance(action, str):
                row["action"] = action
            elif isinstance(action, dict):
                row.update(action)
            out.append(row)
        return out

    routes = []
    routes += pack(guest, "guest")
    routes += pack(user, "user")
    routes += pack(master, "master")
    routes += pack(newbie, "newbie")
    routes += pack(emoji, "emoji")
    routes += pack(longname, "longname")
    routes += pack(privileged, "ROLE")  # replaced below because each privileged item embeds its role in name
    fixed = []
    for row in routes:
        if row["role"] == "ROLE":
            row["role"] = row["name"].split("-", 1)[0]
        fixed.append(row)
    fixed += pack(masterspecial, "master")
    return fixed


if __name__ == "__main__":
    main()
