"""新建课程申请 API 测试：创建/路由/批准/驳回/卡片消失规则/分段批量"""
import json
from django.core.files.uploadedfile import SimpleUploadedFile

from .helpers import (
    BnuTestCase, create_user, create_college, create_course,
    create_category, create_material,
)
from ..models import (
    Course, CourseCategory, CourseCreationRequest, FolderOperation, Material,
)


def _build_general_tree():
    """通识课 → 大学外语类 → 通用英语进阶"""
    root = create_category(name="通识课")
    gen = create_category(name="大学外语类", parent=root)
    leaf = create_category(name="通用英语进阶", parent=gen,
                           course=create_course(code="GEN02122", name="通用英语进阶", course_type="general"))
    return root, gen, leaf


def _build_major_tree():
    """专业课 → 学院 → 专业 → 专业必修课"""
    college = create_college("物理学", "wlx")
    root = create_category(name="专业课")
    col_node = create_category(name="物理学", parent=root)
    major = create_category(name="物理学专业", parent=col_node)
    req_cat = create_category(name="专业必修课", parent=major)
    return college, root, col_node, major, req_cat


class CourseRequestCreateTest(BnuTestCase):
    def test_general_request_routes_to_general_moderator(self):
        root, gen, leaf = _build_general_tree()
        self.mod.profile.can_moderate_general = True
        self.mod.profile.save()

        self.client.set_token(self.user)
        resp = self.client.post_json("/api/courses/request/", {
            "course_type": "general",
            "course_name": "学术英语写作",
            "course_code": "GEN02199",
            "general_category_id": gen.id,
        })
        self.assertEqual(resp.status_code, 200)
        req = CourseCreationRequest.objects.get(id=resp.json()["data"]["id"])
        self.assertEqual(req.assigned_moderator_id, self.mod.id)
        self.assertEqual(req.status, "pending")

    def test_major_request_routes_to_sub_moderator(self):
        college, root, col_node, major, req_cat = _build_major_tree()
        self.sub_mod.profile.moderated_sections.add(req_cat)
        self.mod.profile.managed_majors.add(college)

        self.client.set_token(self.user)
        resp = self.client.post_json("/api/courses/request/", {
            "course_type": "major",
            "course_name": "理论力学",
            "course_code": "PHY210",
            "college_id": college.id,
            "target_category_id": req_cat.id,
        })
        self.assertEqual(resp.status_code, 200)
        req = CourseCreationRequest.objects.get(id=resp.json()["data"]["id"])
        self.assertEqual(req.assigned_moderator_id, self.sub_mod.id)

    def test_validation(self):
        self.client.set_token(self.user)
        # 缺课程名称
        resp = self.client.post_json("/api/courses/request/", {
            "course_type": "general", "course_name": "", "course_code": "G1",
            "general_category_id": 1,
        })
        self.assertEqual(resp.status_code, 400)
        # 专业课缺目标层级
        resp = self.client.post_json("/api/courses/request/", {
            "course_type": "major", "course_name": "力学", "course_code": "PHY1",
        })
        self.assertEqual(resp.status_code, 400)
        # 代码中 * / - 被剥离后存储
        root, gen, leaf = _build_general_tree()
        resp = self.client.post_json("/api/courses/request/", {
            "course_type": "general", "course_name": "x", "course_code": "GEN02***",
            "general_category_id": gen.id,
        })
        self.assertEqual(resp.status_code, 200)
        req = CourseCreationRequest.objects.get(id=resp.json()["data"]["id"])
        self.assertEqual(req.course_code, "GEN02")


class CourseRequestStatusResolutionTest(BnuTestCase):
    """驳回申请后管理员手动建课：用户端应收敛为已建立，不再要求重申。"""

    def setUp(self):
        super().setUp()
        self.root, self.gen, self.leaf = _build_general_tree()
        self.mod.profile.can_moderate_general = True
        self.mod.profile.save()

    def _reject_request(self, code="GEN02999"):
        self.client.set_token(self.user)
        resp = self.client.post_json("/api/courses/request/", {
            "course_type": "general",
            "course_name": "自动收敛测试课",
            "course_code": code,
            "general_category_id": self.gen.id,
        })
        request_id = resp.json()["data"]["id"]
        self.client.set_token(self.mod)
        self.client.post_json(
            f"/api/moderation/course-requests/{request_id}/reject/",
            {"notes": "请调整到正确位置"},
        )
        return request_id

    def test_rejected_request_resolves_after_manual_course_folder_create(self):
        request_id = self._reject_request("GEN02-999")

        # 模拟总管理员在正确的通识分类下手动建立课程，且故意使用小写代码。
        self.client.set_token(self.admin)
        resp = self.client.post_json("/api/folders/create/", {
            "folder_type": "course",
            "parent_id": self.gen.id,
            "name": "自动收敛测试课",
            "course_code": "gen02999",
            "course_name": "自动收敛测试课",
        })
        self.assertEqual(resp.status_code, 200, resp.content)

        self.client.set_token(self.user)
        status = self.client.get_json(
            "/api/courses/request/status/?codes=GEN02999"
        )
        self.assertEqual(status.status_code, 200)
        item = status.json()["data"]["items"]["GEN02999"]
        self.assertEqual(item["status"], "resolved")
        self.assertEqual(item["request_status"], "rejected")
        self.assertTrue(item["resolved"])
        self.assertEqual(item["review_notes"], "")
        self.assertEqual(item["file_count"], 0)

        # 历史审核记录保留，只有用户端有效状态自动收敛，不篡改驳回审计信息。
        request_row = CourseCreationRequest.objects.get(id=request_id)
        self.assertEqual(request_row.status, CourseCreationRequest.Status.REJECTED)
        self.assertEqual(request_row.review_notes, "请调整到正确位置")

    def test_course_without_tree_entry_does_not_resolve_rejected_request(self):
        self._reject_request("GEN02998")
        Course.objects.create(
            code="GEN02998", name="孤立课程", course_type="general"
        )

        self.client.set_token(self.user)
        status = self.client.get_json(
            "/api/courses/request/status/?codes=GEN02998"
        )
        item = status.json()["data"]["items"]["GEN02998"]
        self.assertEqual(item["status"], CourseCreationRequest.Status.REJECTED)
        self.assertEqual(item["review_notes"], "请调整到正确位置")


class CourseRequestApproveTest(BnuTestCase):
    def setUp(self):
        super().setUp()
        self.root, self.gen, self.leaf = _build_general_tree()
        self.mod.profile.can_moderate_general = True
        self.mod.profile.save()

    def _create_request(self, **kw):
        data = {
            "course_type": "general",
            "course_name": "学术英语写作",
            "course_code": "GEN02199",
            "general_category_id": self.gen.id,
        }
        data.update(kw)
        self.client.set_token(self.user)
        resp = self.client.post_json("/api/courses/request/", data)
        return resp.json()["data"]["id"]

    def test_non_gen_code_as_general_deep_category(self):
        """非 GEN 编码的公共选修课按通识课申请：通识树深层分类可直接作为归入位置
        （课表导入「学院→通识课」手动归位的后端契约）"""
        deeper = create_category(name="公共选修课", parent=self.gen)
        req_id = self._create_request(
            course_name="书法鉴赏", course_code="ART12003",
            general_category_id=deeper.id,
        )
        req = CourseCreationRequest.objects.get(id=req_id)
        self.assertEqual(req.assigned_moderator_id, self.mod.id)  # 仍路由通识版主

        self.client.set_token(self.mod)
        resp = self.client.post_json(f"/api/moderation/course-requests/{req_id}/approve/")
        self.assertEqual(resp.status_code, 200)
        new_leaf = CourseCategory.objects.get(name="书法鉴赏", parent=deeper)
        self.assertEqual(new_leaf.course.code, "ART12003")
        self.assertEqual(new_leaf.course.course_type, "general")

    def test_approve_creates_course_category_and_operation(self):
        req_id = self._create_request()
        req = CourseCreationRequest.objects.get(id=req_id)

        self.client.set_token(self.mod)
        resp = self.client.post_json(f"/api/moderation/course-requests/{req_id}/approve/")
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.json()["ok"])

        req.refresh_from_db()
        self.assertEqual(req.status, "approved")
        # 课程创建
        course = Course.objects.get(code="GEN02199")
        self.assertEqual(course.course_type, "general")
        # 叶子节点创建（order = max+1，parent = 通识分类）
        leaf = CourseCategory.objects.get(parent=self.gen, course=course)
        self.assertEqual(leaf.name, "学术英语写作")
        # 操作记录写入（进操作记录而非审核记录）
        op = FolderOperation.objects.filter(category_id=leaf.id, action="create").first()
        self.assertIsNotNone(op)
        self.assertEqual(op.reason, "新建课程申请")

    def test_approve_reuses_existing_code(self):
        create_course(code="GEN02199", name="已存在", course_type="general")
        req_id = self._create_request()

        self.client.set_token(self.mod)
        self.client.post_json(f"/api/moderation/course-requests/{req_id}/approve/")
        self.assertEqual(Course.objects.filter(code="GEN02199").count(), 1)

    def test_approve_prefix_code_does_not_reuse(self):
        """v=147：申请代码是已有课程的前缀时不再复用该课程（testfix 事故回归）。

        已有 GEN02199，申请 GEN0219 → 必须新建 GEN0219，而不是共享 GEN02199。
        """
        create_course(code="GEN02199", name="已存在", course_type="general")
        req_id = self._create_request(course_code="GEN0219")

        self.client.set_token(self.mod)
        resp = self.client.post_json(f"/api/moderation/course-requests/{req_id}/approve/")
        self.assertEqual(resp.status_code, 200)

        created = Course.objects.filter(code="GEN0219")
        self.assertEqual(created.count(), 1, "前缀代码必须新建独立 Course，不得复用 GEN02199")
        # 原课程不被复用
        leaf = CourseCategory.objects.filter(course=created.first()).first()
        self.assertIsNotNone(leaf)
        self.assertNotEqual(created.first().id, Course.objects.get(code="GEN02199").id)

    def test_request_delete_cancels_pending(self):
        """v=147：上传失败清理半成品申请——DELETE 取消自己未审核的申请并删随附文件"""
        req_id = self._create_request()
        self.client.set_token(self.user)
        file = SimpleUploadedFile("del.pdf", b"x", content_type="application/pdf")
        resp = self.client.post(
            f"/api/courses/request/{req_id}/files/",
            {"file": file, "title": "要取消的文件"},
            **self.client.defaults,
        )
        mat_id = resp.json()["data"]["id"]

        # 他人无权删除
        self.client.set_token(self.mod)
        resp = self.client.delete_json(f"/api/courses/request/{req_id}/")
        self.assertEqual(resp.status_code, 404)

        # 本人可删
        self.client.set_token(self.user)
        resp = self.client.delete_json(f"/api/courses/request/{req_id}/")
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(CourseCreationRequest.objects.filter(id=req_id).exists())
        self.assertFalse(Material.objects.filter(id=mat_id).exists())

        # 已处理（批准过）的申请不可取消
        req_id2 = self._create_request()
        self.client.set_token(self.mod)
        self.client.post_json(f"/api/moderation/course-requests/{req_id2}/approve/")
        self.client.set_token(self.user)
        resp = self.client.delete_json(f"/api/courses/request/{req_id2}/")
        self.assertEqual(resp.status_code, 400)

    def test_approve_converges_multiple_same_code(self):
        """v=165：多行同码（含均有已通过资料）不再 400「不明确」，确定性收敛复用最早一条。"""
        c1 = create_course(code="GEN0199", name="a", course_type="major")
        c2 = create_course(code="GEN0199", name="b", course_type="major")
        create_material(c1, self.user, review_status="approved")
        create_material(c2, self.user, review_status="approved")
        req_id = self._create_request(course_code="GEN0199")

        self.client.set_token(self.mod)
        resp = self.client.post_json(f"/api/moderation/course-requests/{req_id}/approve/")
        self.assertEqual(resp.status_code, 200)
        # 收敛到最早一条（有资料者中 id 升序第一），不再新建 Course
        self.assertEqual(Course.objects.filter(code="GEN0199").count(), 2)
        req = CourseCreationRequest.objects.get(id=req_id)
        leaf = CourseCategory.objects.get(parent=self.gen, course=c1)
        self.assertEqual(leaf.course_id, c1.id)

    def test_attached_file_flow(self):
        req_id = self._create_request()
        # 上传随附文件
        self.client.set_token(self.user)
        file = SimpleUploadedFile("notes.pdf", b"pdf-content", content_type="application/pdf")
        resp = self.client.post(
            f"/api/courses/request/{req_id}/files/",
            {"file": file, "title": "随附笔记", "teacher": "张老师"},
            **self.client.defaults,
        )
        self.assertEqual(resp.status_code, 200)
        mat_id = resp.json()["data"]["id"]

        mat = Material.objects.get(id=mat_id)
        self.assertIsNone(mat.course_id)
        self.assertEqual(mat.creation_request_id, req_id)
        self.assertEqual(mat.assigned_moderator_id, self.mod.id)
        self.assertEqual(mat.review_status, "pending")

        # 批准申请 → 随附材料归位到课程
        self.client.set_token(self.mod)
        self.client.post_json(f"/api/moderation/course-requests/{req_id}/approve/")
        mat.refresh_from_db()
        self.assertEqual(mat.course.code, "GEN02199")
        self.assertTrue(mat.file_path.startswith("GEN02199/"))
        self.assertEqual(mat.review_status, "pending", "文件仍待审，需单独批准")

        # v=147：随附文件不再出现在「文件上传」待审核队列（只在课程卡片内审核），
        # 避免被单独批准成无文件夹的野鬼文件
        resp = self.client.get_json("/api/moderation/pending/")
        self.assertTrue(not any(m["id"] == mat_id for m in resp.json()["data"]))

        # 但批准申请后，随附文件已带 course，可从卡片内正常批准
        self.client.post_json(f"/api/moderation/{mat_id}/approve/")
        mat.refresh_from_db()
        self.assertEqual(mat.review_status, "approved")

    def test_attached_file_access_matrix(self):
        """未指派版主不可经通用作用域触碰 null-course 随附文件"""
        req_id = self._create_request()
        self.client.set_token(self.user)
        file = SimpleUploadedFile("a.pdf", b"x", content_type="application/pdf")
        resp = self.client.post(
            f"/api/courses/request/{req_id}/files/",
            {"file": file, "title": "t"},
            **self.client.defaults,
        )
        mat_id = resp.json()["data"]["id"]

        # 另一个 can_moderate_general 版主不得访问（_check_moderator_access 守卫）
        other_mod = create_user("mod2", role="moderator", first_name="版主乙")
        other_mod.profile.can_moderate_general = True
        other_mod.profile.save()
        self.client.set_token(other_mod)
        resp = self.client.post_json(f"/api/moderation/{mat_id}/approve/")
        self.assertEqual(resp.status_code, 404)

    def test_reject_cascades(self):
        req_id = self._create_request()
        self.client.set_token(self.user)
        file = SimpleUploadedFile("b.pdf", b"y", content_type="application/pdf")
        resp = self.client.post(
            f"/api/courses/request/{req_id}/files/",
            {"file": file, "title": "t2"},
            **self.client.defaults,
        )
        mat_id = resp.json()["data"]["id"]

        self.client.set_token(self.mod)
        resp = self.client.post_json(f"/api/moderation/course-requests/{req_id}/reject/", {"notes": "代码重复"})
        self.assertEqual(resp.status_code, 200)
        req = CourseCreationRequest.objects.get(id=req_id)
        self.assertEqual(req.status, "rejected")
        self.assertEqual(req.review_notes, "代码重复")
        mat = Material.objects.get(id=mat_id)
        self.assertEqual(mat.review_status, "rejected")
        self.assertFalse(mat.is_approved)

    def test_file_approve_blocked_until_request_approved(self):
        """v=147：申请批准前随附文件（course 为 NULL）禁止单独批准，防止野鬼文件。

        必须先批准课程创建申请 → 文件夹与 course 建立 → 随附文件才能过审。
        """
        req_id = self._create_request()
        self.client.set_token(self.user)
        file = SimpleUploadedFile("early.pdf", b"e", content_type="application/pdf")
        resp = self.client.post(
            f"/api/courses/request/{req_id}/files/",
            {"file": file, "title": "先批准的文件"},
            **self.client.defaults,
        )
        mat_id = resp.json()["data"]["id"]
        mat = Material.objects.get(id=mat_id)
        self.assertIsNone(mat.course_id)

        # 指派版主在申请批准前尝试单独批准随附文件 → 400 拦截
        self.client.set_token(self.mod)
        resp = self.client.post_json(f"/api/moderation/{mat_id}/approve/")
        self.assertEqual(resp.status_code, 400)
        self.assertIn("请先批准该课程创建申请", resp.json()["error"])
        mat.refresh_from_db()
        self.assertEqual(mat.review_status, "pending")

        # 批准申请 → 文件归位到课程
        self.client.post_json(f"/api/moderation/course-requests/{req_id}/approve/")
        mat.refresh_from_db()
        self.assertEqual(mat.course.code, "GEN02199")
        self.assertTrue(mat.file_path.startswith("GEN02199/"))
        self.assertEqual(mat.review_status, "pending")

        # 申请批准后随附文件可正常过审
        resp = self.client.post_json(f"/api/moderation/{mat_id}/approve/")
        self.assertEqual(resp.status_code, 200)
        mat.refresh_from_db()
        self.assertEqual(mat.review_status, "approved")

    def test_card_disappears_after_files_resolved(self):
        req_id = self._create_request()
        self.client.set_token(self.user)
        file = SimpleUploadedFile("c.pdf", b"z", content_type="application/pdf")
        self.client.post(
            f"/api/courses/request/{req_id}/files/",
            {"file": file, "title": "t3"},
            **self.client.defaults,
        )

        self.client.set_token(self.mod)
        # 批准申请后卡片仍在（等待文件）
        self.client.post_json(f"/api/moderation/course-requests/{req_id}/approve/")
        resp = self.client.get_json("/api/moderation/course-requests/")
        items = resp.json()["data"]
        self.assertTrue(any(i["id"] == req_id for i in items))
        req_item = [i for i in items if i["id"] == req_id][0]
        self.assertTrue(req_item["is_waiting_files"])

        # 批准随附文件 → 卡片消失
        mat = Material.objects.get(creation_request_id=req_id, review_status="pending")
        self.client.post_json(f"/api/moderation/{mat.id}/approve/")
        resp = self.client.get_json("/api/moderation/course-requests/")
        self.assertFalse(any(i["id"] == req_id for i in resp.json()["data"]))

    def test_approved_no_files_disappears_immediately(self):
        req_id = self._create_request()
        self.client.set_token(self.mod)
        self.client.post_json(f"/api/moderation/course-requests/{req_id}/approve/")
        resp = self.client.get_json("/api/moderation/course-requests/")
        self.assertFalse(any(i["id"] == req_id for i in resp.json()["data"]))

    def test_unassigned_visible_only_to_super_admin(self):
        # 无 can_moderate_general 版主 → 申请未指派
        self.mod.profile.can_moderate_general = False
        self.mod.profile.save()
        req_id = self._create_request()
        req = CourseCreationRequest.objects.get(id=req_id)
        self.assertIsNone(req.assigned_moderator_id)

        # 普通版主看不到
        self.client.set_token(self.mod)
        resp = self.client.get_json("/api/moderation/course-requests/")
        self.assertFalse(any(i["id"] == req_id for i in resp.json()["data"]))

        # 总管理员看得到
        self.client.set_token(self.admin)
        resp = self.client.get_json("/api/moderation/course-requests/")
        self.assertTrue(any(i["id"] == req_id for i in resp.json()["data"]))

    def test_batch_approve_scoping(self):
        req_id_1 = self._create_request(course_name="甲课", course_code="GEN02901")
        req_id_2 = self._create_request(course_name="乙课", course_code="GEN02902")
        # 驳回一个，让它不进批量
        self.client.set_token(self.mod)
        self.client.post_json(f"/api/moderation/course-requests/{req_id_1}/reject/", {"notes": "x"})

        resp = self.client.post_json("/api/moderation/course-requests/batch-approve/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["data"]["approved_count"], 1)
        self.assertEqual(
            CourseCreationRequest.objects.get(id=req_id_2).status, "approved"
        )
        self.assertEqual(
            CourseCreationRequest.objects.get(id=req_id_1).status, "rejected"
        )

    def test_approve_reject_state_guards_and_batch_include_subordinate(self):
        req_id = self._create_request(course_name="守卫课", course_code="GEN02910")
        self.client.set_token(self.mod)
        self.assertEqual(
            self.client.post_json(f"/api/moderation/course-requests/{req_id}/reject/", {"notes": "驳回"}).status_code,
            200,
        )
        # 已驳回不能再通过或再驳回
        self.assertEqual(
            self.client.post_json(f"/api/moderation/course-requests/{req_id}/approve/").status_code,
            409,
        )
        self.assertEqual(
            self.client.post_json(f"/api/moderation/course-requests/{req_id}/reject/", {"notes": "重复"}).status_code,
            409,
        )

        # 已通过不能再通过或驳回
        req_id2 = self._create_request(course_name="守卫课2", course_code="GEN02911")
        self.client.set_token(self.mod)
        self.assertEqual(
            self.client.post_json(f"/api/moderation/course-requests/{req_id2}/approve/").status_code,
            200,
        )
        self.assertEqual(
            self.client.post_json(f"/api/moderation/course-requests/{req_id2}/approve/").status_code,
            409,
        )
        self.assertEqual(
            self.client.post_json(f"/api/moderation/course-requests/{req_id2}/reject/", {"notes": "晚了"}).status_code,
            409,
        )

        # batch-approve 默认跳过小版主辖区申请，include_subordinate=1 时才包含
        self.sub_mod.profile.moderated_sections.add(self.gen)
        req_sub = self._create_request(course_name="下级课", course_code="GEN02912")
        self.client.set_token(self.mod)
        r_skip = self.client.post_json("/api/moderation/course-requests/batch-approve/")
        self.assertEqual(r_skip.status_code, 200)
        self.assertEqual(r_skip.json()["data"]["approved_count"], 0)
        self.assertEqual(CourseCreationRequest.objects.get(id=req_sub).status, "pending")

        r_inc = self.client.post_json("/api/moderation/course-requests/batch-approve/?include_subordinate=1")
        self.assertEqual(r_inc.status_code, 200)
        self.assertEqual(r_inc.json()["data"]["approved_count"], 1)
        self.assertEqual(CourseCreationRequest.objects.get(id=req_sub).status, "approved")

    def test_create_validates_category_and_college_and_resolves_alias_and_peek(self):
        from ..models import CourseFavorite

        # 非法 / 分隔线 / 课程叶子 / 不存在学院
        self.client.set_token(self.user)
        self.assertEqual(self.client.post_json("/api/courses/request/", {
            "course_type": "general", "course_name": "坏分类", "course_code": "BAD1",
            "general_category_id": 999999,
        }).status_code, 400)
        divider = create_category(name="---", parent=self.gen)
        divider.is_divider = True
        divider.save(update_fields=["is_divider"])
        self.assertEqual(self.client.post_json("/api/courses/request/", {
            "course_type": "general", "course_name": "分隔线", "course_code": "BAD2",
            "general_category_id": divider.id,
        }).status_code, 400)
        self.assertEqual(self.client.post_json("/api/courses/request/", {
            "course_type": "general", "course_name": "叶子", "course_code": "BAD3",
            "general_category_id": self.leaf.id,
        }).status_code, 400)
        self.assertEqual(self.client.post_json("/api/courses/request/", {
            "course_type": "general", "course_name": "假学院", "course_code": "BAD4",
            "general_category_id": self.gen.id, "college_id": 999999,
        }).status_code, 400)

        # 同名合并既有独立别名课程时迁移 Material 与 CourseFavorite（模拟并发/未先命中 _find_existing_course 的路径）
        from unittest.mock import patch
        primary = create_course(code="GEN02801", name="同名主课", course_type="general")
        create_category(name="同名主课", parent=self.gen, course=primary)
        alias = create_course(code="GEN02802", name="同名主课", course_type="general")
        alias_mat = create_material(alias, self.user, review_status="approved")
        other_user = create_user("alias_fav_user")
        CourseFavorite.objects.create(user=self.user, course=primary)
        CourseFavorite.objects.create(user=self.user, course=alias)
        CourseFavorite.objects.create(user=other_user, course=alias)
        with patch("materials.views.course_requests._find_existing_course", return_value=None):
            resp = self.client.post_json("/api/courses/request/", {
                "course_type": "general", "course_name": "同名主课", "course_code": "GEN02802",
                "general_category_id": self.gen.id,
            })
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertTrue(resp.json()["data"]["merged"])
        alias_mat.refresh_from_db()
        self.assertEqual(alias_mat.course_id, primary.id)
        self.assertTrue(CourseFavorite.objects.filter(user=other_user, course=primary).exists())
        self.assertFalse(CourseFavorite.objects.filter(course=alias).exists())

        # _linked_course_code_details 跟随 merged_into 使旧码申请收敛为 resolved
        old_req = CourseCreationRequest.objects.create(
            user=self.user, course_type="general", course_name="旧码课",
            course_code="GEN02802", general_category=self.gen,
            status=CourseCreationRequest.Status.REJECTED, review_notes="已合并",
        )
        status_data = self.client.get_json("/api/courses/request/status/?codes=GEN02802").json()["data"]["items"]
        self.assertEqual(status_data["GEN02802"]["status"], "resolved")
        self.assertEqual(old_req.id, status_data["GEN02802"]["id"])

        # ?edu=undergrad 临时浏览本科时查重不误报 cross_level
        grad_gen = create_category(name="研公共课", parent=self.root)
        grad_gen.education_level = "研究生"
        grad_gen.save(update_fields=["education_level"])
        major_root = create_category(name="专业课")
        col = create_college("教育学部", "edu-peek-req")
        col_node = create_category(name=col.name, parent=major_root)
        grad_major = create_category(name="教育学硕", parent=col_node)
        grad_major.education_level = "硕士"
        grad_major.save(update_fields=["education_level"])
        grad_user = create_user("grad_peek_check")
        grad_user.profile.identity_education = "硕士"
        grad_user.profile.identity_college = col.name
        grad_user.profile.identity_major = grad_major.name
        grad_user.profile.save()
        self.client.set_token(grad_user)
        # 硕士默认看不到本科通识课，会报 cross_level=True
        check_grad = self.client.get_json("/api/courses/request/check/", {
            "course_code": "GEN02122", "general_category_id": self.gen.id,
        }).json()["data"]
        self.assertTrue(check_grad["cross_level"])
        # 带 ?edu=undergrad 时可见本科通识树，不误报 cross_level
        check_peek = self.client.get_json("/api/courses/request/check/", {
            "course_code": "GEN02122", "general_category_id": self.gen.id, "edu": "undergrad",
        }).json()["data"]
        self.assertFalse(check_peek["cross_level"])
        self.assertTrue(check_peek["in_target"])
        # 不可见分类下直接提交申请被 403 拒绝
        self.assertEqual(self.client.post_json("/api/courses/request/", {
            "course_type": "general", "course_name": "越层课", "course_code": "GEN02997",
            "general_category_id": self.gen.id,
        }).status_code, 403)


class CourseRequestSelfReviewAndAutoRetryTest(BnuTestCase):
    """总管理员/辖区内管理员的自审权限与 SQLite 瞬态锁自动建课重试。"""

    def setUp(self):
        super().setUp()
        self.root, self.gen, self.leaf = _build_general_tree()

    def test_super_admin_can_self_approve_own_pending_course_request(self):
        req = CourseCreationRequest.objects.create(
            user=self.admin,
            course_type=CourseCreationRequest.Type.GENERAL,
            course_name="天体欣赏",
            course_code="GEN04538",
            general_category=self.gen,
            status=CourseCreationRequest.Status.PENDING,
            auto_approved=False,
        )
        self.client.set_token(self.admin)
        items = self.client.get_json("/api/moderation/course-requests/").json()["data"]
        item = next(r for r in items if r["id"] == req.id)
        self.assertTrue(item["is_own"])
        self.assertTrue(item["can_self_review"])

        resp = self.client.post_json(f"/api/moderation/course-requests/{req.id}/approve/")
        self.assertEqual(resp.status_code, 200)
        req.refresh_from_db()
        self.assertEqual(req.status, CourseCreationRequest.Status.APPROVED)
        self.assertTrue(CourseCategory.objects.filter(parent=self.gen, course__code="GEN04538").exists())

    def test_moderator_outside_create_scope_cannot_self_approve(self):
        req = CourseCreationRequest.objects.create(
            user=self.mod,
            course_type=CourseCreationRequest.Type.GENERAL,
            course_name="越权自审课",
            course_code="GEN04539",
            general_category=self.gen,
            assigned_moderator=self.mod,
            status=CourseCreationRequest.Status.PENDING,
        )
        self.client.set_token(self.mod)
        items = self.client.get_json("/api/moderation/course-requests/").json()["data"]
        item = next(r for r in items if r["id"] == req.id)
        self.assertTrue(item["is_own"])
        self.assertFalse(item["can_self_review"])

        resp = self.client.post_json(f"/api/moderation/course-requests/{req.id}/approve/")
        self.assertEqual(resp.status_code, 403)
        batch = self.client.post_json("/api/moderation/course-requests/batch-approve/").json()["data"]
        self.assertEqual(batch["approved_count"], 0)

    def test_auto_approve_retries_transient_sqlite_operational_error(self):
        from unittest.mock import patch
        from django.db import OperationalError
        from ..views import course_requests as cr

        real_approve = cr._approve_request
        calls = {"n": 0}

        def flaky_approve(req, reviewer):
            calls["n"] += 1
            if calls["n"] == 1:
                raise OperationalError("database is locked")
            return real_approve(req, reviewer)

        self.client.set_token(self.admin)
        with patch.object(cr, "_approve_request", side_effect=flaky_approve), \
             patch.object(cr.time, "sleep"):
            resp = self.client.post_json("/api/courses/request/", {
                "course_type": "general",
                "course_name": "天体欣赏重演",
                "course_code": "GEN04540",
                "general_category_id": self.gen.id,
            })
        self.assertEqual(resp.status_code, 200)
        data = resp.json()["data"]
        self.assertTrue(data["auto_approved"])
        self.assertEqual(calls["n"], 2)
        req = CourseCreationRequest.objects.get(id=data["id"])
        self.assertEqual(req.status, CourseCreationRequest.Status.APPROVED)


class CourseCodeValidationAndPracticalFilesTest(BnuTestCase):
    """课程代码合法性校验与「通识课 / 实用文件」留空自动分配 UNBxxxxx。"""

    def setUp(self):
        super().setUp()
        self.root, self.gen, self.leaf = _build_general_tree()
        self.practical = create_category(name="实用文件", parent=self.root)

    def test_rejects_non_alnum_course_code_across_categories(self):
        self.client.set_token(self.user)
        for bad_code in ("无", "西方哲学史", "GEN 01", "../etc", "AI@2026"):
            for cat in (self.gen, self.practical):
                resp = self.client.post_json("/api/courses/request/", {
                    "course_type": "general",
                    "course_name": "期末周测试",
                    "course_code": bad_code,
                    "general_category_id": cat.id,
                })
                self.assertEqual(resp.status_code, 400, (bad_code, cat.name))
                self.assertIn("字母和数字", resp.json().get("error", ""))

    def test_regular_general_category_still_requires_course_code(self):
        self.client.set_token(self.user)
        resp = self.client.post_json("/api/courses/request/", {
            "course_type": "general",
            "course_name": "无代码通识课",
            "course_code": "",
            "general_category_id": self.gen.id,
        })
        self.assertEqual(resp.status_code, 400)
        self.assertIn("课程代码", resp.json().get("error", ""))

    def test_practical_files_allows_empty_code_and_allocates_unique_unb_on_approve(self):
        # 已有 UNB00005 以及一条非数字后缀 UNBABC（验证 _next_custom_code 不崩溃）
        create_course("UNB00005", "通用实用文件", course_type="general")
        create_course("UNBABC", "非数字测试", course_type="general")

        self.client.set_token(self.user)
        r1 = self.client.post_json("/api/courses/request/", {
            "course_type": "general",
            "course_name": "实用指南一",
            "course_code": "",
            "general_category_id": self.practical.id,
        })
        r2 = self.client.post_json("/api/courses/request/", {
            "course_type": "general",
            "course_name": "实用指南二",
            "course_code": "   ",
            "general_category_id": self.practical.id,
        })
        self.assertEqual(r1.status_code, 200, r1.content)
        self.assertEqual(r2.status_code, 200, r2.content)
        req1_id = r1.json()["data"]["id"]
        req2_id = r2.json()["data"]["id"]

        # 上传随附文件到第一条申请
        up = self.client.post(
            f"/api/courses/request/{req1_id}/files/",
            {"title": "指南正文", "file": SimpleUploadedFile("guide.txt", b"hello")},
        )
        self.assertEqual(up.status_code, 200, up.content)

        # 管理员依次审批：应分配 UNB00006 与 UNB00007，不撞码
        self.client.set_token(self.admin)
        a1 = self.client.post_json(f"/api/moderation/course-requests/{req1_id}/approve/")
        a2 = self.client.post_json(f"/api/moderation/course-requests/{req2_id}/approve/")
        self.assertEqual(a1.status_code, 200, a1.content)
        self.assertEqual(a2.status_code, 200, a2.content)

        req1 = CourseCreationRequest.objects.get(id=req1_id)
        req2 = CourseCreationRequest.objects.get(id=req2_id)
        self.assertEqual(req1.course_code, "UNB00006")
        self.assertEqual(req2.course_code, "UNB00007")
        self.assertTrue(CourseCategory.objects.filter(parent=self.practical, course__code="UNB00006").exists())
        self.assertTrue(CourseCategory.objects.filter(parent=self.practical, course__code="UNB00007").exists())

        mat = Material.objects.get(creation_request=req1)
        self.assertEqual(mat.course.code, "UNB00006")
        self.assertTrue(mat.file_path.startswith("UNB00006/"))

    def test_practical_files_auto_approve_allocates_unb_and_accepts_attached_upload(self):
        self.client.set_token(self.admin)
        resp = self.client.post_json("/api/courses/request/", {
            "course_type": "general",
            "course_name": "管理员自建实用目录",
            "course_code": "",
            "general_category_id": self.practical.id,
        })
        self.assertEqual(resp.status_code, 200, resp.content)
        data = resp.json()["data"]
        self.assertTrue(data["auto_approved"])
        self.assertEqual(data["course_code"], "UNB00001")

        up = self.client.post(
            f"/api/courses/request/{data['id']}/files/",
            {"title": "管理员随附", "file": SimpleUploadedFile("adm.txt", b"ok")},
        )
        self.assertEqual(up.status_code, 200, up.content)
        mat = Material.objects.get(id=up.json()["data"]["id"])
        self.assertEqual(mat.course.code, "UNB00001")
        self.assertTrue(mat.file_path.startswith("UNB00001/"))

    def test_approve_rejects_legacy_invalid_course_code_request(self):
        legacy = CourseCreationRequest.objects.create(
            user=self.user,
            course_type=CourseCreationRequest.Type.GENERAL,
            course_name="历史异常代码课",
            course_code="无",
            general_category=self.practical,
            status=CourseCreationRequest.Status.PENDING,
        )
        self.client.set_token(self.admin)
        resp = self.client.post_json(f"/api/moderation/course-requests/{legacy.id}/approve/")
        self.assertEqual(resp.status_code, 400)
        legacy.refresh_from_db()
        self.assertEqual(legacy.status, CourseCreationRequest.Status.PENDING)
        self.assertFalse(Course.objects.filter(code="无").exists())
