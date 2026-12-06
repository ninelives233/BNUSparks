# BNU Sparks 任务索引

这是项目的轻量导航，不是发布日志。开始任务时先读本页，再只打开对应源码。
详细架构见 [`docs/PROJECT_MAP.md`](docs/PROJECT_MAP.md)，排障见
[`docs/BUG_TROUBLESHOOTING.md`](docs/BUG_TROUBLESHOOTING.md)。

## 入口

| 任务 | 主要文件 |
|---|---|
| Django 配置、启动、安全头 | `bnusparks/settings.py`、`bnusparks/settings_prod.py`、`bnusparks/urls.py` |
| 模型与约束 | `materials/models.py`、`materials/migrations/` |
| API 路由 | `materials/urls.py` |
| 认证、令牌、个人资料 | `materials/views/auth.py`、`utils_auth.py`、`profile.py` |
| 权限、审核、举报 | `utils_moderation.py`、`moderation.py`、`reports.py` |
| 课程树、课程申请、推荐 | `courses.py`、`utils_course_tree.py`、`course_requests.py`、`recommendations.py`；培养层次与占位代码：`services/course_visibility.py`、`services/course_codes.py` |
| 研究生板块开发与调查接续 | [开发入口](docs/GRADUATE_DEVELOPMENT.md)：产品约定、源码、验收及本地调查索引 |
| 资料广场（目录范围卡片/智能排序/课程导航） | `materials/views/plaza.py`、`materials/services/plaza_ranking.py`、`public/js/materials-plaza.js`、`public/css/plaza.css` |
| 搜索（v2 独立结果页） | `materials/views/search.py`（`/api/search/?v=2`、`/api/qa/search/?v=2` 版本分发在 `courses.py`/`qa_public.py` 入口内）、`public/js/search.js`、`public/css/search.css`；入口 `views.js showSearch` |
| 上传、下载、预览、删除 | `files_*.py`、`utils_upload.py`、`utils_security.py`、`utils_trash.py` |
| 校内文件加速站（下载镜像，公网侧） | `services/accelerator.py`、`views/accelerator.py`、`docs/ACCELERATOR.md`；校内节点代码见 `JingHT-BNU/bnusparks_accelerator` |
| 文件与目录管理 | `operations_*.py` |
| 通知、公告、收藏、反馈 | `notifications.py`、`announcements.py`、`favorites.py`、`feedback.py`；交流群二维码：`views/group_qr.py`（后台换码入口在 `admin-core.js` 概览） |
| 问答区 | `qa_*.py`、`qa_helpers.py`、`qa_tasks.py` |
| 教室查询（我的课程，废案已禁用） | `materials/views/classrooms.py`、`materials/services/classrooms.py`、`public/js/classrooms.js`、`public/css/classrooms.css`（路由与入口已注释停用） |
| 我的课程/课表 | `user_timetable.py`、`public/js/timetable.js`、`public/css/timetable.css` |
| 监测与管理员状态 | `monitoring_events.py`、`admin_monitoring.py`、`public/js/admin-*.js` |
| 前端启动与路由 | `public/index.html`、`public/js/app.js`、`views.js`、`feature-loader.js`；favicon 与顶栏图标共享透明轮廓，横版 logo 使用 `public/bnusparks-wordmark.png`；顶栏标记浅色统一红、暗色统一白 |
| 动画使用教程（浮窗、五组目录、首次登录核心导览） | `public/js/tutorial-entry.js`（静态入口）、`tutorial-data/scenes/player.js`（懒加载）、`public/css/tutorial.css`、`materials/views/tutorial.py` |
| 前端 API、认证与共用工具 | `public/js/utils.js`、`auth.js`、`profile.js`、`notifications.js` |
| 课程浏览和资料详情 | `public/js/explorer-*.js`、`public/css/course.css`、`files.css` |
| 资料广场与浏览方式 | `public/js/materials-plaza.js`、`plaza.css`、`appearance.js` |
| 首页、外观和推荐 | `public/js/home.js`、`appearance.js`、`public/css/base.css`、`tokens.css` |
| 测试 | `materials/tests/`、`materials/tests/run_tests.sh` |
| 部署、备份和回滚 | `docs/OPERATIONS.md`、`deploy.sh.template`、`deploy/nginx/`、`scripts/deploy_verify.sh` |

## 关键契约

- `materials/views/__init__.py` 是后端 facade；拆分模块时保持既有导入路径兼容。
- `materials/urls.py` 是 API 地址的唯一事实源。
- 资料广场的范围由 `materials/views/plaza.py` 按课程目录解析；前端不按身份或 `course.college` 自行拼范围，分类 ID 仅作筛选。
- 带培养层次标记的课程树按有效浏览层次过滤；本学院未开通硕士目录时按本科范围浏览。研究生无代码课程使用学院与课程名生成站内代码，补码保留旧代码别名和既有文件路径。
- 教程分镜白名单以后端 `materials/views/tutorial.py` 的 `LESSON_REVISIONS` 与前端 `public/js/tutorial-data.js` 双向一致为准（`materials/tests/test_tutorial.py` 守门）；改分镜 ID/revision 必须两侧同步。分镜状态以 `tutorial-scenes.js` 的持久场景为准；解说、对象动作、镜头与结果停留由 `tutorial-data.js` 的绝对时间线声明，`tutorial-player.js` 的同一虚拟时钟管理队列、暂停与手势。`tools/check_tutorial_scenes.js` 验证状态、时间线和队列行为。
- `public/index.html` 决定静态脚本基础加载顺序，并声明标签页、Apple touch 图标和含宋体中文品牌名/横版英文标记的顶栏入口；按视图模块由 `feature-loader.js` 加载。
- 前端使用跨文件全局函数和内联事件；改名或删除前必须全仓搜索。
- SPA 导航必须通过现有 history/state 封装，不能只切换 DOM。
- 文件下载、预览、配额和令牌逻辑必须共用既有认证与路径边界。
- 审核、举报和管理员查询必须复用统一作用域，不能只检查角色名。
- 模型写入和文件移动需要分别处理失败补偿。
- 生产数据位于各服务器本地，不属于代码仓库，也不用于普通开发测试。

## 按需文档

- 当前架构和调用链：`docs/PROJECT_MAP.md`
- 校内文件加速站：`docs/ACCELERATOR.md`
- 故障定位：`docs/BUG_TROUBLESHOOTING.md`
- 部署与恢复：`docs/OPERATIONS.md`
- 贡献流程：`CONTRIBUTING.md`
- 安全披露：`SECURITY.md`

版本历史、部署证明和阶段性审查应从 Git、PR、Release 或专项档案读取，不进入本索引。
