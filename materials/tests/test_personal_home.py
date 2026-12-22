"""个人外观、校园入口、首页统计与推荐契约。"""

from datetime import timedelta

from django.utils import timezone
from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext

from .helpers import (
    BnuTestCase, create_category, create_college, create_course,
    create_material, create_user,
)
from ..models import CampusLink, DownloadRecord, Favorite, Material, UserProfile, UserTimetable


class TrendingRankingTest(BnuTestCase):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.course = create_course(code="TREND101", name="原课程名")
        root = create_category(name="根")
        create_category(name="导航课程名", parent=root, course=self.course)
        self.users = [create_user("trend_user_" + str(i)) for i in range(6)]
        self.hot = create_material(self.course, self.user, review_status="approved")
        self.stale = create_material(self.course, self.user, review_status="approved")
        self.download = create_material(self.course, self.user, review_status="approved")
        self.preview = create_material(self.course, self.user, review_status="approved")
        Material.objects.filter(id=self.stale.id).update(download_count=1000, created_at=timezone.now() - timedelta(days=200))

    def activity(self, material, user, kind, age=0):
        record = DownloadRecord.objects.create(material=material, user=user, activity_type=kind)
        if age:
            DownloadRecord.objects.filter(id=record.id).update(created_at=timezone.now() - timedelta(days=age))

    def favorite(self, material, user, age=0):
        record = Favorite.objects.create(material=material, user=user)
        if age:
            Favorite.objects.filter(id=record.id).update(created_at=timezone.now() - timedelta(days=age))

    def test_stats_prioritizes_multi_signal_over_stale_totals(self):
        self.activity(self.hot, self.users[0], "download")
        self.activity(self.hot, self.users[0], "preview")
        self.favorite(self.hot, self.users[1])
        self.favorite(self.hot, self.users[2])
        rows = self.client.get_json('/api/stats/').json()['data']['top_trending']
        self.assertEqual(rows[0]['id'], self.hot.id)
        self.assertEqual(rows[0]['course_name'], '导航课程名')
        self.assertGreater(rows[0]['trend_score'], 0)
        self.assertEqual(next(row for row in rows if row['id'] == self.stale.id)['trend_score'], 0)

    def test_metric_windows_exclusions_deduplication_and_cache(self):
        for u in self.users[:3]:
            self.activity(self.download, u, 'download')
            self.activity(self.preview, u, 'preview')
        self.activity(self.download, self.users[0], 'legacy')
        self.favorite(self.hot, self.users[0])
        self.favorite(self.hot, self.users[1])
        self.favorite(self.hot, self.users[2])
        self.activity(self.hot, self.users[0], 'preview')
        self.activity(self.hot, self.users[1], 'preview')
        self.activity(self.hot, self.users[2], 'download', age=10)
        self.activity(self.hot, self.user, 'download')
        self.favorite(self.hot, self.user)
        excluded_user = create_user('trend_test_account')
        excluded_user.email = 'demo@TEST.COM'
        excluded_user.save()
        self.activity(self.hot, excluded_user, 'preview')
        self.favorite(self.hot, excluded_user)
        orphan = Material.objects.create(course=self.course, title='孤儿资料', review_status='approved', uploader=None)
        self.activity(orphan, self.users[0], 'download')
        self.favorite(orphan, self.users[1])
        self.activity(orphan, excluded_user, 'preview')
        for metric, expected in [('downloads', self.download), ('favorites', self.hot), ('previews', self.preview), ('hybrid', self.hot)]:
            data = self.client.get_json('/api/rankings/trending/', {'metric': metric, 'days': 7}).json()['data']
            self.assertEqual(data['items'][0]['id'], expected.id, metric)
        data = self.client.get_json('/api/rankings/trending/', {'days': 7}).json()['data']
        rows = {row['id']: row for row in data['items']}
        self.assertEqual(rows[self.download.id]['recent_downloads'], 3)
        self.assertEqual((rows[self.hot.id]['recent_downloads'], rows[self.hot.id]['recent_favorites'], rows[self.hot.id]['recent_previews']), (0, 3, 2))
        self.assertEqual((rows[orphan.id]['recent_downloads'], rows[orphan.id]['recent_favorites'], rows[orphan.id]['recent_previews']), (1, 1, 0))
        self.assertEqual(rows[self.hot.id]['favorite_count'], 5)
        month = self.client.get_json('/api/rankings/trending/', {'days': 30}).json()['data']
        self.assertEqual(next(row for row in month['items'] if row['id'] == self.hot.id)['recent_downloads'], 1)
        for params in ({'metric': 'invalid'}, {'days': '8'}, {'days': 'abc'}):
            self.assertEqual(self.client.get_json('/api/rankings/trending/', params).status_code, 400)
        from ..models import invalidate_stats_cache
        self.activity(orphan, self.users[2], 'download')
        invalidate_stats_cache()
        fresh = self.client.get_json('/api/rankings/trending/', {'days': 7}).json()['data']['items']
        self.assertEqual(next(row for row in fresh if row['id'] == orphan.id)['recent_downloads'], 2)

    def test_query_count_is_independent_of_active_material_count(self):
        from ..services.trending_ranking import get_trending_materials
        self.activity(self.hot, self.users[0], 'download')
        with CaptureQueriesContext(connection) as one:
            get_trending_materials(limit=100)
        for material in (self.download, self.preview):
            self.activity(material, self.users[0], 'download')
        with CaptureQueriesContext(connection) as several:
            get_trending_materials(limit=100)
        self.assertEqual(len(one), len(several))
        self.assertLessEqual(len(several), 5)

    def test_burst_breaks_equal_download_counts_and_limit_is_clamped(self):
        self.activity(self.hot, self.users[0], 'download', age=4)
        self.activity(self.download, self.users[0], 'download')
        data = self.client.get_json('/api/rankings/trending/', {'metric': 'downloads', 'limit': 0}).json()['data']
        self.assertEqual(len(data['items']), 1)
        self.assertEqual(data['items'][0]['id'], self.download.id)


class PersonalHomeApiTest(BnuTestCase):
    def setUp(self):
        super().setUp()
        self.client.set_token(self.user)

    def test_appearance_defaults_and_patch_are_account_scoped(self):
        response = self.client.get_json("/api/auth/profile/")
        data = response.json()["data"]
        self.assertEqual(data["home_layout"], "compact")
        self.assertEqual(data["color_theme"], "warm")
        self.assertEqual(data["mobile_nav"], "burger")
        self.assertEqual(data["default_view"], "home")
        self.assertEqual(data["timetable_text_align"], "left")
        self.assertFalse(data["appearance_configured"])

        response = self.client.patch_json("/api/auth/profile/", {
            "home_layout": "compact", "color_theme": "dark", "mobile_nav": "bottom",
            "default_view": "timetable", "timetable_text_align": "right",
        })
        self.assertEqual(response.status_code, 200)
        data = response.json()["data"]
        self.assertEqual(data["home_layout"], "compact")
        self.assertEqual(data["color_theme"], "dark")
        self.assertEqual(data["mobile_nav"], "bottom")
        self.assertEqual(data["default_view"], "timetable")
        self.assertEqual(data["timetable_text_align"], "right")
        self.assertTrue(data["appearance_configured"])
        self.user.profile.refresh_from_db()
        self.assertEqual(self.user.profile.home_layout, "compact")
        self.assertEqual(self.user.profile.color_theme, "dark")
        self.assertEqual(self.user.profile.default_view, "timetable")
        self.assertEqual(self.user.profile.timetable_text_align, "right")

        response = self.client.patch_json("/api/auth/profile/", {"color_theme": "system"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["data"]["color_theme"], "system")
        self.user.profile.refresh_from_db()
        self.assertEqual(self.user.profile.color_theme, "system")

        other = create_user("student2", first_name="学生乙")
        other_client = self.client.__class__()
        other_client.set_token(other)
        other_data = other_client.get_json("/api/auth/profile/").json()["data"]
        self.assertEqual(other_data["home_layout"], "compact")
        self.assertEqual(other_data["color_theme"], "warm")
        self.assertEqual(other_data["mobile_nav"], "burger")
        self.assertEqual(other_data["default_view"], "home")
        self.assertEqual(other_data["timetable_text_align"], "left")

    def test_profile_download_count_means_downloads_received_by_approved_uploads(self):
        """个人中心的「被下载次数」不应误用本人主动下载记录数。"""
        course = create_course(code="GEN9900", name="学习科学")
        approved = create_material(course, self.user, review_status="approved")
        pending = create_material(course, self.user, review_status="pending")
        Material.objects.filter(id=approved.id).update(download_count=7)
        Material.objects.filter(id=pending.id).update(download_count=11)

        other = create_user("profile_download_owner")
        other_material = create_material(course, other, review_status="approved")
        for _ in range(3):
            DownloadRecord.objects.create(
                user=self.user,
                material=other_material,
                activity_type=DownloadRecord.ActivityType.DOWNLOAD,
                course_code=course.code,
                course_name=course.name,
                material_title=other_material.title,
                file_name=other_material.file_name,
            )

        response = self.client.get_json("/api/auth/profile/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["data"]["download_count"], 7)

    def test_my_downloads_show_renamed_tree_node_name(self):
        """我的下载应显示重命名后的树节点名，而非 Course.name 旧快照。"""
        course = create_course(code="GEN9901", name="旧课程名")
        material = create_material(course, self.user, review_status="approved")
        DownloadRecord.objects.create(
            user=self.user, material=material,
            activity_type=DownloadRecord.ActivityType.DOWNLOAD,
            course_code=course.code, course_name=course.name,
            material_title=material.title, file_name=material.file_name,
        )

        response = self.client.get_json("/api/user/downloads/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["data"][0]["course_name"], "旧课程名")

        root = create_category(name="根")
        create_category(name="新目录名", parent=root, course=course)
        response = self.client.get_json("/api/user/downloads/")
        self.assertEqual(response.json()["data"][0]["course_name"], "新目录名")

    def test_appearance_rejects_unknown_enum(self):
        response = self.client.patch_json("/api/auth/profile/", {"color_theme": "neon"})
        self.assertEqual(response.status_code, 400)
        self.user.profile.refresh_from_db()
        self.assertEqual(self.user.profile.color_theme, "")
        response = self.client.patch_json("/api/auth/profile/", {"default_view": "dashboard"})
        self.assertEqual(response.status_code, 400)
        self.user.profile.refresh_from_db()
        self.assertEqual(self.user.profile.default_view, "")
        response = self.client.patch_json("/api/auth/profile/", {"timetable_text_align": "justify"})
        self.assertEqual(response.status_code, 400)
        self.user.profile.refresh_from_db()
        self.assertEqual(self.user.profile.timetable_text_align, "")

    def test_graduate_default_landing_is_timetable_but_explicit_home_wins(self):
        for username, education in (("masterstudent", UserProfile.EducationLevel.MASTER),
                                    ("doctorstudent", UserProfile.EducationLevel.DOCTOR)):
            student = create_user(username)
            student.profile.identity_education = education
            student.profile.save(update_fields=["identity_education"])
            client = self.client.__class__()
            client.set_token(student)

            profile_data = client.get_json("/api/auth/profile/").json()["data"]
            self.assertEqual(profile_data["default_view"], "timetable")
            self.assertEqual(profile_data["timetable_text_align"], "left")
            self.assertFalse(profile_data["appearance_configured"])
            me_data = client.get_json("/api/auth/me/").json()["data"]
            self.assertEqual(me_data["default_view"], "timetable")
            self.assertEqual(me_data["timetable_text_align"], "left")

            response = client.patch_json("/api/auth/profile/", {"default_view": "home"})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["data"]["default_view"], "home")

    def test_campus_links_are_public_only_when_enabled_and_admin_managed(self):
        CampusLink.objects.create(name="教务系统", url="https://jw.example.edu.cn", is_enabled=True)
        CampusLink.objects.create(name="停用入口", url="https://off.example.edu.cn", is_enabled=False)
        response = self.client.get_json("/api/campus-links/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["name"] for row in response.json()["data"]["items"]], ["教务系统"])
        self.assertTrue(response.json()["data"]["can_manage"])
        self.assertFalse(response.json()["data"]["can_manage_featured"])

        self.client.set_token(self.admin)
        response = self.client.post_json("/api/campus-links/create/", {"name": "错误入口", "url": "javascript:alert(1)"})
        self.assertEqual(response.status_code, 400)
        response = self.client.post_json("/api/campus-links/create/", {"name": "图书馆", "url": "https://lib.example.edu.cn"})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(CampusLink.objects.count(), 3)
        created_id = response.json()["data"]["id"]
        response = self.client.patch_json("/api/campus-links/%s/" % created_id, {"is_enabled": False})
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["data"]["is_enabled"])

    def test_stats_expose_real_favorite_ranking(self):
        course = create_course(code="GEN9901", name="学习方法")
        material = create_material(course, self.user, review_status="approved")
        Favorite.objects.create(user=self.user, material=material)
        response = self.client.get_json("/api/stats/?limit=4")
        self.assertEqual(response.status_code, 200)
        data = response.json()["data"]
        favorite_rows = data["top_favorited"]
        self.assertEqual(favorite_rows[0]["id"], material.id)
        self.assertEqual(favorite_rows[0]["favorite_count"], 1)
        self.assertTrue(any(c["code"] == "GEN9901" and c["name"] == "学习方法" for c in data["featured_courses"]))
        self.assertIsInstance(data["material_type_counts"], dict)

    def test_stats_report_real_contributors_and_file_metadata(self):
        course = create_course(code="HOMEFILE1", name="资料统计")
        approved = create_material(course, self.user, review_status="approved")
        Material.objects.filter(pk=approved.pk).update(file_name="lecture.PDF", file_size=2048)
        create_material(course, self.admin, review_status="pending")
        data = self.client.get_json("/api/stats/?limit=4").json()["data"]
        self.assertEqual(data["total_contributors"], 1)
        for key in ("top_downloaded", "top_favorited", "recent_uploads"):
            row = next(row for row in data[key] if row["id"] == approved.id)
            self.assertEqual(row["file_extension"], "pdf")
            self.assertEqual(row["file_size"], 2048)
            self.assertIn("download_count", row)
            self.assertEqual(row["uploader_name"], self.user.first_name)

    def test_stats_use_saved_uploader_name_for_deleted_user(self):
        course = create_course(code="ORPHAN1", name="旧资料")
        material = create_material(course, self.user, review_status="approved")
        Material.objects.filter(pk=material.pk).update(uploader=None, uploader_name="原上传者")
        data = self.client.get_json("/api/stats/?limit=4").json()["data"]
        for key in ("top_downloaded", "top_favorited", "recent_uploads"):
            row = next(row for row in data[key] if row["id"] == material.id)
            self.assertEqual(row["uploader_name"], "原上传者")

    def test_campus_reorder_requires_complete_unique_integer_set(self):
        first = CampusLink.objects.create(name="教务系统", url="https://jw.example.edu.cn", order=0)
        second = CampusLink.objects.create(name="图书馆", url="https://lib.example.edu.cn", order=1)
        self.client.set_token(self.admin)

        for payload in ({"ids": [first.id]}, {"ids": [first.id, first.id]}, {"ids": [first.id, second.id, 999999]}):
            response = self.client.post_json("/api/campus-links/reorder/", payload)
            self.assertEqual(response.status_code, 400)
        response = self.client.post(
            "/api/campus-links/reorder/", data="[]", content_type="application/json", **self.client.defaults
        )
        self.assertEqual(response.status_code, 400)
        response = self.client.post_json("/api/campus-links/reorder/", {"ids": [second.id, first.id]})
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["id"] for row in response.json()["data"]["items"]], [second.id, first.id])

    def test_campus_write_rejects_non_object_json_without_500(self):
        self.client.set_token(self.admin)
        response = self.client.post(
            "/api/campus-links/create/", data="[]", content_type="application/json", **self.client.defaults
        )
        self.assertEqual(response.status_code, 400)
        response = self.client.post_json("/api/campus-links/create/", {"name": [], "url": "https://example.edu.cn"})
        self.assertEqual(response.status_code, 400)


class RecommendationApiTest(BnuTestCase):
    def setUp(self):
        super().setUp()
        college = create_college("教育学院", "edu")
        self.timetable_course = create_course("EDU1001", "教育学原理", college=college, course_type="major")
        self.other_course = create_course("GEN1001", "大学语文", course_type="general")
        self.timetable_material = create_material(self.timetable_course, self.user, review_status="approved")
        self.fallback_material = create_material(self.other_course, self.user, review_status="approved")
        UserTimetable.objects.create(user=self.user, data={"courses": [{"code": "EDU1001"}]})
        self.client.set_token(self.user)

    def test_recommendation_has_reason_and_prioritizes_timetable_course(self):
        response = self.client.get_json("/api/recommendations/?limit=4")
        self.assertEqual(response.status_code, 200)
        data = response.json()["data"]
        self.assertEqual(data["mode"], "personalized")
        self.assertEqual(data["items"][0]["id"], self.timetable_material.id)
        self.assertEqual(data["items"][0]["relevance"], 1.0)
        self.assertTrue(data["items"][0]["reason"])

    def test_recommendation_exposes_file_format_and_size(self):
        Material.objects.filter(pk=self.timetable_material.pk).update(file_name="slides.pptx", file_size=4096)
        data = self.client.get_json("/api/recommendations/?limit=4").json()["data"]
        row = next(item for item in data["items"] if item["id"] == self.timetable_material.id)
        self.assertEqual(row["file_extension"], "pptx")
        self.assertEqual(row["file_size"], 4096)
        self.assertEqual(row["uploader_name"], self.user.first_name)

    def test_recommendation_uses_saved_uploader_name_for_deleted_user(self):
        Material.objects.filter(pk=self.timetable_material.pk).update(uploader=None, uploader_name="原上传者")
        data = self.client.get_json("/api/recommendations/?limit=4").json()["data"]
        row = next(item for item in data["items"] if item["id"] == self.timetable_material.id)
        self.assertEqual(row["uploader_name"], "原上传者")

    def test_recommendation_page_can_fill_thirteen_item_grid(self):
        extra_courses = [
            create_course("GEN110%d" % index, "额外课程%d" % index)
            for index in range(1, 12)
        ]
        for course in extra_courses:
            create_material(course, self.user, review_status="approved")
        response = self.client.get_json("/api/recommendations/?limit=99")
        data = response.json()["data"]
        self.assertEqual(data["config"]["page_limit"], 13)
        self.assertEqual(len(data["items"]), 13)

    def test_recommendation_refresh_switches_candidate_window(self):
        extra_courses = [
            create_course("GEN120%d" % index, "刷新候选课程%d" % index)
            for index in range(1, 8)
        ]
        for course in extra_courses:
            create_material(course, self.user, review_status="approved")

        first = self.client.get_json("/api/recommendations/?limit=4&refresh=1")
        second = self.client.get_json("/api/recommendations/?limit=4&refresh=2")
        first_ids = [item["id"] for item in first.json()["data"]["items"]]
        second_ids = [item["id"] for item in second.json()["data"]["items"]]
        self.assertNotEqual(first_ids, second_ids)

    def test_acquired_material_is_not_recommended(self):
        Favorite.objects.create(user=self.user, material=self.timetable_material)
        response = self.client.get_json("/api/recommendations/")
        ids = [item["id"] for item in response.json()["data"]["items"]]
        self.assertNotIn(self.timetable_material.id, ids)

    def test_recent_preview_is_a_bounded_explainable_signal(self):
        DownloadRecord.objects.create(
            user=self.user, material=self.fallback_material,
            activity_type=DownloadRecord.ActivityType.PREVIEW,
        )
        response = self.client.get_json("/api/recommendations/")
        row = next(item for item in response.json()["data"]["items"] if item["id"] == self.fallback_material.id)
        self.assertEqual(row["relevance"], 0.65)
        self.assertEqual(row["reason"], "来自你最近浏览的课程。")

    def test_old_preview_does_not_create_recent_reason(self):
        DownloadRecord.objects.create(
            user=self.user, material=self.fallback_material,
            activity_type=DownloadRecord.ActivityType.PREVIEW,
        )
        DownloadRecord.objects.filter(user=self.user, material=self.fallback_material).update(
            created_at=timezone.now() - timedelta(days=31)
        )
        response = self.client.get_json("/api/recommendations/")
        row = next(item for item in response.json()["data"]["items"] if item["id"] == self.fallback_material.id)
        self.assertNotEqual(row["reason"], "来自你最近浏览的课程。")
        self.assertNotIn("最近浏览", response.json()["data"]["signals"])

    def test_related_recall_precedes_large_unrelated_new_pool(self):
        old_related = create_material(self.timetable_course, self.user, review_status="approved")
        old_related.title = "较早但相关的资料"
        old_related.created_at = timezone.now() - timedelta(days=180)
        old_related.save(update_fields=["title", "created_at"])
        for index in range(505):
            create_material(self.other_course, self.user, review_status="approved")
        response = self.client.get_json("/api/recommendations/?limit=4")
        ids = [item["id"] for item in response.json()["data"]["items"]]
        self.assertIn(old_related.id, ids)

    def test_merged_alias_is_recalled_and_acquired_related_is_exhausted(self):
        alias = create_course("EDU1001-2026", "教育学原理", college=self.timetable_course.college, course_type="major")
        alias.merged_into = self.timetable_course
        alias.save(update_fields=["merged_into"])
        alias_material = create_material(alias, self.user, review_status="approved")
        response = self.client.get_json("/api/recommendations/")
        self.assertIn(alias_material.id, [item["id"] for item in response.json()["data"]["items"]])
        Favorite.objects.create(user=self.user, material=self.timetable_material)
        Favorite.objects.create(user=self.user, material=alias_material)
        response = self.client.get_json("/api/recommendations/")
        data = response.json()["data"]
        self.assertTrue(data["related_exhausted"])
        self.assertNotIn(alias_material.id, [item["id"] for item in data["items"]])

    def test_type_preference_stays_neutral_until_five_materials(self):
        response = self.client.get_json("/api/recommendations/")
        self.assertFalse(response.json()["data"]["type_preference_applied"])

    def test_multihop_merge_and_graduate_practical_nested_folder_and_peek(self):
        from ..models import CourseFavorite, DownloadRecord

        # 多跳 merged_into 解析（recent browse + favorite）
        mid = create_course("EDU1001MID", "教育学中继", college=self.timetable_course.college, course_type="major")
        mid.merged_into = self.timetable_course
        mid.save(update_fields=["merged_into"])
        old = create_course("EDU1001OLD", "教育学旧", college=self.timetable_course.college, course_type="major")
        old.merged_into = mid
        old.save(update_fields=["merged_into"])
        old_mat = create_material(old, self.user, review_status="approved")
        DownloadRecord.objects.create(
            user=self.user, material=old_mat, activity_type=DownloadRecord.ActivityType.PREVIEW,
        )
        CourseFavorite.objects.create(user=self.user, course=old)
        resp = self.client.get_json("/api/recommendations/?limit=10").json()["data"]
        self.assertIn("收藏课程", resp["signals"])
        self.assertIn("最近浏览", resp["signals"])

        # 专业课 / 学院 / 硕士 / 实用资料 二级结构召回
        major_root = create_category(name="专业课")
        col = create_college("测试推荐学院", "rec-grad-col")
        col_node = create_category(name=col.name, parent=major_root)
        master_node = create_category(name="硕士", parent=col_node)
        master_node.education_level = "硕士"
        master_node.save(update_fields=["education_level"])
        practical_dir = create_category(name="实用资料", parent=master_node)
        prac_course = create_course("UNB90001", "研究生实用指南", college=col, course_type="major")
        create_category(name="研究生实用指南", parent=practical_dir, course=prac_course)
        prac_mat = create_material(prac_course, self.user, review_status="approved")

        ug_dir = create_category(name="本科专业", parent=col_node)
        ug_course = create_course("RECUG101", "本科专属课", college=col, course_type="major")
        create_category(name="本科专属课", parent=ug_dir, course=ug_course)
        ug_mat = create_material(ug_course, self.user, review_status="approved")

        grad = create_user("rec_grad_user")
        grad.profile.identity_education = "硕士"
        grad.profile.identity_college = col.name
        grad.profile.identity_major = ""
        grad.profile.save()
        grad_client = self.client.__class__()
        grad_client.set_token(grad)

        grad_data = grad_client.get_json("/api/recommendations/?limit=13").json()["data"]
        self.assertIn("学院实用资料", grad_data["signals"])
        self.assertIn(prac_mat.id, [item["id"] for item in grad_data["items"]])
        self.assertNotIn(ug_mat.id, [item["id"] for item in grad_data["items"]])

        peek_data = grad_client.get_json("/api/recommendations/?limit=13&edu=undergrad").json()["data"]
        self.assertIn(ug_mat.id, [item["id"] for item in peek_data["items"]])
        self.assertNotIn(prac_mat.id, [item["id"] for item in peek_data["items"]])
