"""
BNU Sparks · 木铎星火 — views 包

直通重导出所有 api_xxx 函数，使 urls.py 的 `from . import views` 保持兼容。
"""

# 认证
from .auth import (
    api_register, api_resend_verification, api_verify_email,
    api_verify_email_code, api_login, api_me,
    api_change_password, api_forgot_password, api_reset_password,
)

# 使用教程（新手引导进度）
from .tutorial import api_tutorial

# 通知
from .notifications import api_notifications, api_notification_read

# 意见反馈
from .feedback import api_feedback

# 个人资料 / 用户
from .profile import (
    api_profile, api_avatar_upload,
    api_my_uploads, api_my_deletions, api_my_downloads,
    api_user_rankings, api_user_public,
)

# 课程 / 搜索 / 统计
from .courses import (
    api_courses, api_course_files, api_course_tree, api_course_timetable_summary, api_course_adopt_code,
    api_search, api_stats, api_colleges, api_trending_rankings,
)

# 资料广场（目录范围资料列表 + 课程导航）
from .plaza import api_plaza_materials, api_course_navigation

# 文件操作
from .files import (
    api_file_upload, api_file_upload_text,
    api_download_token, api_file_download, api_file_delete, api_file_withdraw,
    api_file_detail, api_file_view, api_zip_structure,
)

# 校内文件加速站（公网票据 / 内部授权 / 公网→校内镜像任务）
from .accelerator import (
    api_accelerator_config, api_accelerate_ticket,
    api_internal_authorize_download,
    api_internal_sync_tasks, api_internal_sync_task_start,
    api_internal_sync_task_progress, api_internal_sync_task_complete,
    api_internal_manifest, api_internal_repair,
    api_internal_sync_file_source,
)

# 举报
from .reports import (
    api_file_report, api_file_report_status,
    api_qa_report, api_qa_report_status,
    api_report_pending, api_report_handle,
    api_report_finish, api_report_history,
)

# 收藏
from .favorites import (
    api_favorite_toggle, api_favorite_status, api_my_favorites,
    api_course_favorite_toggle, api_my_course_favorites,
)

# 我的课表（跨设备同步）
from .user_timetable import api_user_timetable, api_user_timetable_parse_pdf

# 审核
from .moderation import (
    api_moderation_pending, api_moderation_batch_approve,
    api_moderation_approve, api_moderation_reject,
    api_moderation_reassign, api_moderation_assignable,
    api_review_comments, api_moderation_history, api_moderation_stats,
    api_deletion_records, api_auto_approve_toggle_self,
)

# 文件管理 / 文件夹 / 操作
from .operations import (
    api_file_update, api_file_pin, api_folder_create, api_folder_delete,
    api_folder_rename, api_folder_set_course,
    api_operations, api_folder_restore,
    api_restore_deletion, api_my_deletion_restore,
    api_file_batch_delete, api_file_batch_edit,
)

# 新建课程申请
from .course_requests import (
    api_course_request_create, api_course_request_check, api_course_request_status,
    api_course_request_upload_file,
    api_course_request_delete,
    api_moderation_course_requests,
    api_moderation_course_request_approve, api_moderation_course_request_reject,
    api_moderation_course_requests_batch_approve,
)

# 管理员
from .admin_placeholders import (
    api_admin_placeholder_courses, api_admin_placeholder_adopt, api_admin_placeholder_merge,
)
from .admin import (
    api_admin_users, api_admin_set_role,
    api_admin_sections, api_admin_auto_approve_toggle,
)
from .admin_monitoring import (
    api_admin_monitoring, api_admin_user_downloads, api_admin_user_timetable,
)

# 行为事件批量采集（匿名可写入；仅保存每日 HMAC 摘要）
from ..monitoring_events import api_monitoring_events

# 公告
from .announcements import api_announcements, api_announcement_delete

# 校园快捷入口
from .campus_links import (
    api_campus_links, api_campus_link_create,
    api_campus_link_update, api_campus_links_reorder,
    api_campus_links_preferences,
)

# 用户交流群二维码
from .group_qr import api_admin_group_qr, api_group_qr, api_group_qr_image

# 可解释资料推荐
from .recommendations import api_recommendations

# 问答区（新生指南，Phase 1 + Phase 2 v183）
from .qa import (
    api_qa_tags, api_qa_questions, api_qa_question_detail,
    api_qa_question_view, api_qa_question_favorite,
    api_qa_answer_favorite, api_qa_answer_like, api_qa_user_favorites,
    api_qa_guest_verify, api_qa_ask_click,
    api_qa_search, api_qa_user_upload_image,
    api_qa_config, api_qa_admin_config_toggle,
    api_qa_question_create_user, api_qa_question_edit_user,
    api_qa_answer_create_user, api_qa_answer_edit_user, api_qa_answer_accept,
    api_qa_admin_question_create, api_qa_admin_question_update,
    api_qa_admin_question_delete, api_qa_admin_question_history,
    api_qa_admin_question_rollback, api_qa_admin_answer_create,
    api_qa_admin_answer_update, api_qa_admin_answer_delete,
    api_qa_admin_answer_history, api_qa_admin_answer_rollback,
    api_qa_admin_records, api_qa_admin_pending, api_qa_admin_upload_image,
    api_qa_admin_question_approve, api_qa_admin_question_reject,
    api_qa_admin_answer_approve, api_qa_admin_answer_reject,
    api_qa_admin_delete_requests,
    api_qa_admin_delete_request_approve, api_qa_admin_delete_request_reject,
)

# ── 内部辅助函数（供测试套件引用）──
from .utils import (
    _review_candidates,
    _check_auto_approve,
    _check_download_quota,
    _check_report_quota,
    _report_candidates,
    _get_courses_in_category,
)

# ── 专业目录（v259 身份标签三级联动数据源）──
from .majors import api_majors

# [废案禁用] Public classroom queries
# from .classrooms import api_classroom_context, api_classroom_catalog, api_classroom_query
