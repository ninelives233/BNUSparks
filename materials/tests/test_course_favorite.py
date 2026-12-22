"""课程收藏 API 测试"""
from .helpers import BnuTestCase, create_user, create_course, create_college, create_category, create_material
from ..models import CourseFavorite, Favorite


class CourseFavoriteTest(BnuTestCase):
    def setUp(self):
        super().setUp()
        self.course = create_course(code="GEN02122", name="通用英语进阶", course_type="general")

    def test_toggle_on_off(self):
        self.client.set_token(self.user)
        resp = self.client.post_json("/api/courses/GEN02122/favorite/")
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.json()["data"]["favorited"])
        self.assertEqual(CourseFavorite.objects.filter(user=self.user).count(), 1)

        resp = self.client.post_json("/api/courses/GEN02122/favorite/")
        self.assertFalse(resp.json()["data"]["favorited"])
        self.assertEqual(CourseFavorite.objects.filter(user=self.user).count(), 0)

    def test_unique_together(self):
        CourseFavorite.objects.create(user=self.user, course=self.course)
        self.client.set_token(self.user)
        resp = self.client.post_json("/api/courses/GEN02122/favorite/")
        # 已是收藏 → toggle 后取消，不报错
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(resp.json()["data"]["favorited"])

    def test_wildcard_code_rejected(self):
        self.client.set_token(self.user)
        resp = self.client.post_json("/api/courses/GEN02***/favorite/")
        self.assertEqual(resp.status_code, 400)

    def test_nonexistent_code_404(self):
        self.client.set_token(self.user)
        resp = self.client.post_json("/api/courses/GEN99999/favorite/")
        self.assertEqual(resp.status_code, 404)

    def test_my_course_favorites_list(self):
        CourseFavorite.objects.create(user=self.user, course=self.course)
        self.client.set_token(self.user)
        resp = self.client.get_json("/api/user/course-favorites/")
        self.assertEqual(resp.status_code, 200)
        items = resp.json()["data"]["items"]
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["course_code"], "GEN02122")
        self.assertEqual(items[0]["course_name"], "通用英语进阶")

    def test_same_code_merged(self):
        """同名分拆课程（同 code 多 College）按 code 去重"""
        college_a = create_college("文学院", "wenxy")
        college_b = create_college("历史学院", "lishi")
        c2 = create_course(code="GEN9999", name="同课A", college=college_a, course_type="general")
        c3 = create_course(code="GEN9999", name="同课B", college=college_b, course_type="general")
        CourseFavorite.objects.create(user=self.user, course=c2)
        CourseFavorite.objects.create(user=self.user, course=c3)
        self.client.set_token(self.user)
        resp = self.client.get_json("/api/user/course-favorites/")
        items = resp.json()["data"]["items"]
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["course_code"], "GEN9999")

    def test_requires_login(self):
        resp = self.client.post_json("/api/courses/GEN02122/favorite/")
        self.assertEqual(resp.status_code, 401)

    def test_course_favorite_follows_multihop_merge_and_dedups(self):
        college = create_college("文学院", "wenxy-merge")
        primary = create_course(code="MERG100", name="主课原名", college=college, course_type="major")
        mid = create_course(code="MERG100B", name="中继别名", college=college, course_type="major")
        mid.merged_into = primary
        mid.save(update_fields=["merged_into"])
        leaf = create_course(code="MERG100C", name="旧占位码", college=college, course_type="major")
        leaf.merged_into = mid
        leaf.save(update_fields=["merged_into"])

        root = create_category("专业课")
        col_node = create_category(college.name, parent=root)
        ug_dir = create_category("汉语言文学", parent=col_node)
        grad_dir = create_category("中国语言文学", parent=col_node)
        grad_dir.education_level = "硕士"
        grad_dir.save(update_fields=["education_level"])
        create_category("本科显示名", parent=ug_dir, course=primary)
        create_category("硕士显示名", parent=grad_dir, course=primary)

        # 通过 2 跳别名码收藏 → 落在主课程上
        self.client.set_token(self.user)
        toggled = self.client.post_json("/api/courses/MERG100C/favorite/")
        self.assertEqual(toggled.status_code, 200)
        self.assertTrue(toggled.json()["data"]["favorited"])
        self.assertTrue(CourseFavorite.objects.filter(user=self.user, course=primary).exists())
        self.assertFalse(CourseFavorite.objects.filter(user=self.user, course=leaf).exists())

        # 同时存在历史别名收藏和主课程收藏 → 列表按主课程去重
        CourseFavorite.objects.create(user=self.user, course=leaf)
        grad_user = create_user("grad_fav_user")
        grad_user.profile.identity_education = "硕士"
        grad_user.profile.identity_college = college.name
        grad_user.profile.identity_major = grad_dir.name
        grad_user.profile.save()
        CourseFavorite.objects.create(user=grad_user, course=primary)
        CourseFavorite.objects.create(user=grad_user, course=leaf)

        self.client.set_token(self.user)
        ug_items = self.client.get_json("/api/user/course-favorites/").json()["data"]["items"]
        self.assertEqual(len(ug_items), 1)
        self.assertEqual(ug_items[0]["course_code"], "MERG100")
        self.assertEqual(ug_items[0]["course_name"], "本科显示名")

        self.client.set_token(grad_user)
        grad_items = self.client.get_json("/api/user/course-favorites/").json()["data"]["items"]
        self.assertEqual(len(grad_items), 1)
        self.assertEqual(grad_items[0]["course_code"], "MERG100")
        self.assertEqual(grad_items[0]["course_name"], "硕士显示名")

        # 资料收藏列表同样按当前用户培养层次展示课程名
        mat = create_material(primary, self.admin, review_status="approved")
        Favorite.objects.create(user=grad_user, material=mat)
        fav_items = self.client.get_json("/api/user/favorites/").json()["data"]["items"]
        self.assertEqual(fav_items[0]["course_name"], "硕士显示名")

    def test_material_favorite_toggle_and_status_gate_unapproved(self):
        college = create_college("法学院", "law-fav-gate")
        course = create_course(code="LAW101", name="民法学", college=college, course_type="major")
        self.mod.profile.managed_majors.add(college)
        other = create_user("fav_other", role="user")

        for status in ("pending", "rejected"):
            mat = create_material(course, self.user, review_status=status)

            # toggle 对未过审资料一律 404（包括上传者本人与路人）
            for actor in (other, self.user, self.mod, self.admin):
                self.client.set_token(actor)
                res = self.client.post_json(f"/api/files/{mat.id}/favorite/")
                self.assertEqual(res.status_code, 404)
                self.assertEqual(res.json()["error"], "资料不存在")

            # status 对无权路人返回 404
            self.client.set_token(other)
            self.assertEqual(self.client.get_json(f"/api/files/{mat.id}/favorite-status/").status_code, 404)

            # status 对上传者、辖区版主、超管返回 200
            for actor in (self.user, self.mod, self.admin):
                self.client.set_token(actor)
                self.assertEqual(self.client.get_json(f"/api/files/{mat.id}/favorite-status/").status_code, 200)
