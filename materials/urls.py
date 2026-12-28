"""
BNU Sparks — API 路由（/api/ 前缀）
"""

from django.urls import path
from . import views

urlpatterns = [
    # [废案禁用] 教室查询已全域停用
    # path("classrooms/context/", views.api_classroom_context, name="api_classroom_context"),
    # path("classrooms/catalog/", views.api_classroom_catalog, name="api_classroom_catalog"),
    # path("classrooms/query/", views.api_classroom_query, name="api_classroom_query"),
    # 认证
    path("auth/register/", views.api_register, name="api_register"),
    path("auth/resend-verification/", views.api_resend_verification, name="api_resend_verification"),
    path("auth/login/", views.api_login, name="api_login"),
    path("auth/me/", views.api_me, name="api_me"),
    path("auth/change-password/", views.api_change_password, name="api_change_password"),
    path("auth/forgot-password/", views.api_forgot_password, name="api_forgot_password"),
    path("auth/reset-password/", views.api_reset_password, name="api_reset_password"),
    path("auth/verify-email/", views.api_verify_email, name="api_verify_email"),
    path("auth/verify-email-code/", views.api_verify_email_code, name="api_verify_email_code"),
    path("auth/tutorial/", views.api_tutorial, name="api_tutorial"),

    # 课程
    path("courses/", views.api_courses, name="api_courses"),
    path("courses/adopt-code/", views.api_course_adopt_code, name="api_course_adopt_code"),
    path("courses/tree/", views.api_course_tree, name="api_course_tree"),
    path("courses/navigation/", views.api_course_navigation, name="api_course_navigation"),
    path("courses/timetable-summary/", views.api_course_timetable_summary, name="api_course_timetable_summary"),
    path("courses/request/", views.api_course_request_create, name="api_course_request_create"),
    path("courses/request/check/", views.api_course_request_check, name="api_course_request_check"),
    path("courses/request/status/", views.api_course_request_status, name="api_course_request_status"),
    path("courses/request/<int:request_id>/files/", views.api_course_request_upload_file, name="api_course_request_upload_file"),
    path("courses/request/<int:request_id>/", views.api_course_request_delete, name="api_course_request_delete"),
    path("courses/<str:course_code>/files/", views.api_course_files, name="api_course_files"),
    path("courses/<str:course_code>/favorite/", views.api_course_favorite_toggle, name="api_course_favorite_toggle"),

    # 文件
    path("materials/", views.api_plaza_materials, name="api_plaza_materials"),
    path("files/upload/", views.api_file_upload, name="api_file_upload"),
    path("files/upload-text/", views.api_file_upload_text, name="api_file_upload_text"),
    path("files/<int:file_id>/download/", views.api_file_download, name="api_file_download"),
    path("files/<int:file_id>/download-token/", views.api_download_token, name="api_download_token"),
    # 校内文件加速站：公网票据 + 内部接口（Nginx 应仅允许校内/WireGuard 来源）
    path("accelerator/config/", views.api_accelerator_config, name="api_accelerator_config"),
    path("files/<int:file_id>/accelerate-ticket/", views.api_accelerate_ticket, name="api_accelerate_ticket"),
    path("internal/accelerator/authorize/", views.api_internal_authorize_download, name="api_internal_accelerator_authorize"),
    path("internal/accelerator/tasks/", views.api_internal_sync_tasks, name="api_internal_accelerator_tasks"),
    path("internal/accelerator/tasks/<int:task_id>/start/", views.api_internal_sync_task_start, name="api_internal_accelerator_task_start"),
    path("internal/accelerator/tasks/<int:task_id>/progress/", views.api_internal_sync_task_progress, name="api_internal_accelerator_task_progress"),
    path("internal/accelerator/tasks/<int:task_id>/complete/", views.api_internal_sync_task_complete, name="api_internal_accelerator_task_complete"),
    path("internal/accelerator/manifest/", views.api_internal_manifest, name="api_internal_accelerator_manifest"),
    path("internal/accelerator/repair/", views.api_internal_repair, name="api_internal_accelerator_repair"),
    path("internal/accelerator/files/<int:material_id>/source/", views.api_internal_sync_file_source, name="api_internal_accelerator_file_source"),
    path("files/<int:file_id>/withdraw/", views.api_file_withdraw, name="api_file_withdraw"),
    path("files/<int:file_id>/delete/", views.api_file_delete, name="api_file_delete"),
    path("files/<int:file_id>/update/", views.api_file_update, name="api_file_update"),
    path("files/<int:file_id>/pin/", views.api_file_pin, name="api_file_pin"),
    path("files/batch-delete/", views.api_file_batch_delete, name="api_file_batch_delete"),
    path("files/batch-edit/", views.api_file_batch_edit, name="api_file_batch_edit"),
    path("files/<int:file_id>/report/", views.api_file_report, name="api_file_report"),
    path("files/<int:file_id>/report-status/", views.api_file_report_status, name="api_file_report_status"),

    # 收藏
    path("files/<int:file_id>/", views.api_file_detail, name="api_file_detail"),
    path("files/<int:file_id>/view/", views.api_file_view, name="api_file_view"),
    path("files/<int:file_id>/favorite/", views.api_favorite_toggle, name="api_favorite_toggle"),
    path("files/<int:file_id>/zip-structure/", views.api_zip_structure, name="api_zip_structure"),
    path("files/<int:file_id>/favorite-status/", views.api_favorite_status, name="api_favorite_status"),
    path("user/favorites/", views.api_my_favorites, name="api_my_favorites"),
    path("user/course-favorites/", views.api_my_course_favorites, name="api_my_course_favorites"),

    # 文件夹管理（管理模式编辑）
    path("folders/create/", views.api_folder_create, name="api_folder_create"),
    path("folders/<int:folder_id>/delete/", views.api_folder_delete, name="api_folder_delete"),
    path("folders/<int:folder_id>/rename/", views.api_folder_rename, name="api_folder_rename"),
    path("folders/<int:folder_id>/set-course/", views.api_folder_set_course, name="api_folder_set_course"),

    # 操作记录（Iter 6）
    path("operations/", views.api_operations, name="api_operations"),
    path("operations/<int:operation_id>/restore/", views.api_folder_restore, name="api_folder_restore"),

    # 通知 & 个人资料
    path("auth/notifications/", views.api_notifications, name="api_notifications"),
    path("auth/notifications/<int:nid>/read/", views.api_notification_read, name="api_notification_read"),
    path("auth/profile/", views.api_profile, name="api_profile"),
    path("auth/avatar/", views.api_avatar_upload, name="api_avatar_upload"),
    path("user/deletions/", views.api_my_deletions, name="api_my_deletions"),
    path("user/deletions/<int:deletion_id>/restore/", views.api_my_deletion_restore, name="api_my_deletion_restore"),
    path("user/uploads/", views.api_my_uploads, name="api_my_uploads"),
    path("user/downloads/", views.api_my_downloads, name="api_my_downloads"),
    path("user/timetable/", views.api_user_timetable, name="api_user_timetable"),
    path("user/timetable/parse-pdf/", views.api_user_timetable_parse_pdf, name="api_user_timetable_parse_pdf"),
    path("user/rankings/", views.api_user_rankings, name="api_user_rankings"),
    path("user/public/<int:uid>/", views.api_user_public, name="api_user_public"),

    # 意见反馈（直达总管理员消息中心）
    path("feedback/", views.api_feedback, name="api_feedback"),

    # 公告（Iter 7）
    path("announcements/", views.api_announcements, name="api_announcements"),
    path("announcements/<int:aid>/", views.api_announcement_delete, name="api_announcement_delete"),

    # 校园快捷入口：精选公开；个人入口和显示模式按账号隔离
    path("campus-links/", views.api_campus_links, name="api_campus_links"),
    path("campus-links/create/", views.api_campus_link_create, name="api_campus_link_create"),
    path("campus-links/preferences/", views.api_campus_links_preferences, name="api_campus_links_preferences"),
    path("campus-links/<int:link_id>/", views.api_campus_link_update, name="api_campus_link_update"),
    path("campus-links/reorder/", views.api_campus_links_reorder, name="api_campus_links_reorder"),

    # 用户交流群二维码：总管理员在后台管理，无需改代码或发布
    path("group-qr/", views.api_group_qr, name="api_group_qr"),
    path("group-qr/image/", views.api_group_qr_image, name="api_group_qr_image"),
    path("admin/group-qr/", views.api_admin_group_qr, name="api_admin_group_qr"),

    # 首页资料推荐（候选和理由均由服务端真实数据计算）
    path("recommendations/", views.api_recommendations, name="api_recommendations"),

    # 搜索 & 统计
    path("search/", views.api_search, name="api_search"),
    path("stats/", views.api_stats, name="api_stats"),
    path("rankings/trending/", views.api_trending_rankings, name="api_trending_rankings"),
    path("colleges/", views.api_colleges, name="api_colleges"),
    path("monitoring/events/", views.api_monitoring_events, name="api_monitoring_events"),

    # 专业目录（身份标签三级联动：层次→学院→学硕/专硕；v259）
    path("majors/", views.api_majors, name="api_majors"),

    # 审核（Iter 3）
    path("moderation/pending/", views.api_moderation_pending, name="api_moderation_pending"),
    path("moderation/batch-approve/", views.api_moderation_batch_approve, name="api_moderation_batch_approve"),
    path("moderation/course-requests/", views.api_moderation_course_requests, name="api_moderation_course_requests"),
    path("moderation/course-requests/batch-approve/", views.api_moderation_course_requests_batch_approve, name="api_moderation_course_requests_batch_approve"),
    path("moderation/course-requests/<int:request_id>/approve/", views.api_moderation_course_request_approve, name="api_moderation_course_request_approve"),
    path("moderation/course-requests/<int:request_id>/reject/", views.api_moderation_course_request_reject, name="api_moderation_course_request_reject"),
    path("moderation/<int:file_id>/approve/", views.api_moderation_approve, name="api_moderation_approve"),
    path("moderation/<int:file_id>/reject/", views.api_moderation_reject, name="api_moderation_reject"),
    path("moderation/<int:file_id>/reassign/", views.api_moderation_reassign, name="api_moderation_reassign"),
    path("moderation/<int:file_id>/assignable/", views.api_moderation_assignable, name="api_moderation_assignable"),
    path("moderation/<int:file_id>/comments/", views.api_review_comments, name="api_review_comments"),
    path("moderation/history/", views.api_moderation_history, name="api_moderation_history"),
    path("moderation/auto-approve/", views.api_auto_approve_toggle_self, name="api_auto_approve_toggle_self"),
    path("moderation/deletions/", views.api_deletion_records, name="api_deletion_records"),
    path("moderation/deletions/<int:deletion_id>/restore/", views.api_restore_deletion, name="api_restore_deletion"),
    path("moderation/stats/", views.api_moderation_stats, name="api_moderation_stats"),
    path("moderation/reports/pending/", views.api_report_pending, name="api_report_pending"),
    path("moderation/reports/history/", views.api_report_history, name="api_report_history"),
    path("moderation/reports/<int:report_id>/handle/", views.api_report_handle, name="api_report_handle"),
    path("moderation/reports/<int:report_id>/finish/", views.api_report_finish, name="api_report_finish"),

    # 问答区（新生指南，Phase 1 + Phase 2 v183）
    path("qa/tags/", views.api_qa_tags, name="api_qa_tags"),
    path("qa/config/", views.api_qa_config, name="api_qa_config"),
    path("qa/questions/", views.api_qa_questions, name="api_qa_questions"),
    path("qa/questions/<int:qid>/", views.api_qa_question_detail, name="api_qa_question_detail"),
    path("qa/search/", views.api_qa_search, name="api_qa_search"),
    path("qa/upload-image/", views.api_qa_user_upload_image, name="api_qa_user_upload_image"),
    path("qa/questions/<int:qid>/view/", views.api_qa_question_view, name="api_qa_question_view"),
    path("qa/questions/<int:qid>/favorite/", views.api_qa_question_favorite, name="api_qa_question_favorite"),
    path("qa/questions/<int:qid>/answers/", views.api_qa_answer_create_user, name="api_qa_answer_create_user"),
    path("qa/questions/<int:target_id>/report/", views.api_qa_report, {"kind": "questions"}, name="api_qa_question_report"),
    path("qa/questions/<int:target_id>/report-status/", views.api_qa_report_status, {"kind": "questions"}, name="api_qa_question_report_status"),
    path("qa/answers/<int:aid>/", views.api_qa_answer_edit_user, name="api_qa_answer_edit_user"),
    path("qa/answers/<int:aid>/accept/", views.api_qa_answer_accept, name="api_qa_answer_accept"),
    path("qa/answers/<int:target_id>/report/", views.api_qa_report, {"kind": "answers"}, name="api_qa_answer_report"),
    path("qa/answers/<int:target_id>/report-status/", views.api_qa_report_status, {"kind": "answers"}, name="api_qa_answer_report_status"),
    path("qa/answers/<int:aid>/favorite/", views.api_qa_answer_favorite, name="api_qa_answer_favorite"),
    path("qa/answers/<int:aid>/like/", views.api_qa_answer_like, name="api_qa_answer_like"),
    path("qa/user/favorites/", views.api_qa_user_favorites, name="api_qa_user_favorites"),
    path("qa/guest/verify/", views.api_qa_guest_verify, name="api_qa_guest_verify"),
    path("qa/ask-click/", views.api_qa_ask_click, name="api_qa_ask_click"),

    # 问答区管理（问答区版主 / 超管，Phase 1 + Phase 2 v183）
    path("admin/qa/config/", views.api_qa_admin_config_toggle, name="api_qa_admin_config_toggle"),
    path("admin/qa/delete-requests/", views.api_qa_admin_delete_requests, name="api_qa_admin_delete_requests"),
    path("admin/qa/delete-requests/<int:req_id>/approve/", views.api_qa_admin_delete_request_approve, name="api_qa_admin_delete_request_approve"),
    path("admin/qa/delete-requests/<int:req_id>/reject/", views.api_qa_admin_delete_request_reject, name="api_qa_admin_delete_request_reject"),
    path("admin/qa/questions/", views.api_qa_admin_question_create, name="api_qa_admin_question_create"),
    path("admin/qa/questions/<int:qid>/", views.api_qa_admin_question_update, name="api_qa_admin_question_update"),
    path("admin/qa/questions/<int:qid>/delete/", views.api_qa_admin_question_delete, name="api_qa_admin_question_delete"),
    path("admin/qa/questions/<int:qid>/history/", views.api_qa_admin_question_history, name="api_qa_admin_question_history"),
    path("admin/qa/questions/<int:qid>/rollback/", views.api_qa_admin_question_rollback, name="api_qa_admin_question_rollback"),
    path("admin/qa/questions/<int:qid>/answers/", views.api_qa_admin_answer_create, name="api_qa_admin_answer_create"),
    path("admin/qa/answers/<int:aid>/", views.api_qa_admin_answer_update, name="api_qa_admin_answer_update"),
    path("admin/qa/answers/<int:aid>/delete/", views.api_qa_admin_answer_delete, name="api_qa_admin_answer_delete"),
    path("admin/qa/answers/<int:aid>/history/", views.api_qa_admin_answer_history, name="api_qa_admin_answer_history"),
    path("admin/qa/answers/<int:aid>/rollback/", views.api_qa_admin_answer_rollback, name="api_qa_admin_answer_rollback"),
    path("admin/qa/records/", views.api_qa_admin_records, name="api_qa_admin_records"),
    path("admin/qa/pending/", views.api_qa_admin_pending, name="api_qa_admin_pending"),
    path("admin/qa/questions/<int:qid>/approve/", views.api_qa_admin_question_approve, name="api_qa_admin_question_approve"),
    path("admin/qa/questions/<int:qid>/reject/", views.api_qa_admin_question_reject, name="api_qa_admin_question_reject"),
    path("admin/qa/answers/<int:aid>/approve/", views.api_qa_admin_answer_approve, name="api_qa_admin_answer_approve"),
    path("admin/qa/answers/<int:aid>/reject/", views.api_qa_admin_answer_reject, name="api_qa_admin_answer_reject"),
    path("admin/qa/upload-image/", views.api_qa_admin_upload_image, name="api_qa_admin_upload_image"),

    # 用户管理：身份汇总对全体管理员开放，其余功能仅 super_admin。
    path("admin/placeholder-courses/", views.api_admin_placeholder_courses, name="api_admin_placeholder_courses"),
    path("admin/placeholder-courses/<int:course_id>/adopt/", views.api_admin_placeholder_adopt, name="api_admin_placeholder_adopt"),
    path("admin/placeholder-courses/<int:course_id>/merge-into/", views.api_admin_placeholder_merge, name="api_admin_placeholder_merge"),
    path("admin/users/", views.api_admin_users, name="api_admin_users"),
    path("admin/monitoring/", views.api_admin_monitoring, name="api_admin_monitoring"),
    path("admin/users/<int:uid>/downloads/", views.api_admin_user_downloads, name="api_admin_user_downloads"),
    path("admin/users/<int:uid>/timetable/", views.api_admin_user_timetable, name="api_admin_user_timetable"),
    path("admin/users/<int:uid>/role/", views.api_admin_set_role, name="api_admin_set_role"),
    path("admin/sections/", views.api_admin_sections, name="api_admin_sections"),
    path("admin/users/<int:uid>/auto-approve/", views.api_admin_auto_approve_toggle, name="api_admin_auto_approve_toggle"),
]
