---
status: current
audience: collaborator
purpose: current architecture and risk map
---

# BNU Sparks 架构地图

本文件记录当前稳定结构和跨模块关系。它不记录发布历史、行数、缓存版本、commit、
部署快照或临时工作区状态。路径和行为若与源码冲突，以源码、迁移和测试为准。

## 1. 总体结构

```text
Browser
  └─ public/index.html + public/js/*.js + public/css/*.css
       └─ /api/*
            └─ bnusparks/urls.py
                 └─ materials/urls.py
                      └─ materials/views/*
                           ├─ materials/models.py
                           ├─ SQLite
                           ├─ data/materials/  用户上传
                           └─ data/trash/      删除暂存
```

- Django 提供 API、认证、管理后台接口和静态入口。
- 前端是无框架 SPA；基础模块静态加载，较大功能按视图懒加载。
- 生产由 Nginx 终止 HTTPS、提供静态文件，并通过 internal 路径发送受保护文件。
- 各校区使用同一代码版本，但环境、数据库、上传文件、域名和密钥独立。

## 2. 配置与入口

| 路径 | 职责 |
|---|---|
| [`../manage.py`](../manage.py) | Django 命令入口 |
| [`../bnusparks/settings.py`](../bnusparks/settings.py) | 通用配置、开发数据库、缓存、上传和邮件基线 |
| [`../bnusparks/settings_test.py`](../bnusparks/settings_test.py) | 测试加速配置 |
| [`../bnusparks/settings_prod.py`](../bnusparks/settings_prod.py) | 无密钥生产配置模板 |
| [`../bnusparks/urls.py`](../bnusparks/urls.py) | 顶层 URL 和 SPA fallback |
| [`../materials/urls.py`](../materials/urls.py) | API 路由唯一事实源 |
| [`../public/index.html`](../public/index.html) | SPA 骨架、基础资源与图标入口；`base.css` 将 favicon/横版 PNG 轮廓统一着色：浅色红、暗色白 |
| [`OPERATIONS.md`](OPERATIONS.md) | 部署、备份、恢复事实源 |

## 3. 数据域

模型定义以 [`../materials/models.py`](../materials/models.py) 为准，迁移以
`materials/migrations/` 为准。

| 数据域 | 主要对象 | 关键风险 |
|---|---|---|
| 用户与权限 | UserProfile、角色、管理范围 | 停用账号、token 失效、作用域越权 |
| 课程目录 | College、Major、Course、CourseCategory | 同名课程、别名合并、层级与学院归属 |
| 资料 | Material（含同步字段）、收藏、下载记录、删除记录、MaterialSyncTask | 路径穿越、配额、数据库与文件系统一致性、任务重复/失联、单向副本 |
| 审核与举报 | ReviewComment、Report、课程申请 | 管辖范围、并发状态、通知幂等 |
| 问答 | Question、Answer、点赞、收藏、编辑历史、删除申请 | 富文本净化、可见范围、计数一致性 |
| 课表 | UserTimetable | revision 冲突、旧客户端写入、跨设备覆盖 |
| 监测 | MonitoringEvent、MonitoringAggregate | 隐私、幂等、保留期和查询成本 |
| 内容运营 | Announcement、CampusLink、Notification | 管理权限、排序和缓存失效 |
| 教程进度 | UserTutorialState、UserTutorialLesson | 迁移把存量用户建为 exempt、claim 条件更新、revision 白名单 |

## 4. 后端模块

`materials/views/__init__.py` 作为兼容 facade 重导出视图符号。新增实现优先放入职责明确的
子模块，不要重新堆回 facade。

| 模块族 | 职责 |
|---|---|
| `auth.py`、`utils_auth.py` | 注册、登录、验证、JWT、账号有效性、下载令牌 |
| `profile.py`、`majors.py` | 个人资料、身份选项、专业目录 |
| `courses.py`、`utils_course_tree.py`、`plaza.py` | 课程树/资料、别名解析缓存、广场范围与导航 |
| `search.py` | 搜索 v2（独立结果页）：课程/资料聚合与问答 v2；旧入口在 `courses.py`/`qa_public.py` 内按 `v` 参数分发，无 `v` 或 `v=1` 保持旧结构 |
| `course_requests.py` | 新课程申请、状态和合并 |
| `recommendations.py` | 首页及独立页的个性化推荐 |
| `files_upload.py`、`utils_upload.py` | 上传校验、落盘和失败补偿 |
| `files_download.py`、`utils_quota.py`、`accelerator.py`、`services/accelerator.py` | 浏览/下载、令牌、配额、X-Accel；校内下载镜像票据、内部鉴权、公网→校内任务与 manifest（校内节点代码在独立仓库） |
| `files_delete.py`、`utils_trash.py` | 软删除、恢复和物理清理 |
| `operations_*.py` | 管理员目录、批量操作和记录查询 |
| `utils_moderation.py`、`moderation.py` | 审核作用域、分配、批准与驳回 |
| `reports.py` | 资料和问答举报、候选处理人和限额 |
| `qa_*.py` | 问答公开接口、用户操作、管理操作和任务 |
| `classrooms.py`、`services/classrooms.py` | （废案已全域禁用）原教室目录与空闲查询模块，路由与前端入口均已停用 |
| `user_timetable.py` | 课表同步、revision 仲裁和权限 |
| `admin_monitoring.py`、`monitoring_events.py` | 健康状态、活动聚合和隐私化事件 |

## 5. 前端结构

基础链路由 `public/index.html` 声明，启动和路由集中在：

- `utils.js`：API、缓存、转义、弹窗和共用工具；
- `auth.js`：认证状态和账号入口；
- `views.js`：视图切换、静态页面和 history state；
- `feature-loader.js`：按功能加载 JS/CSS；
- `app.js`：启动、全局事件、移动导航和返回处理。

按功能模块：

| 模块 | 主要文件 |
|---|---|
| 首页与推荐 | `home.js`、`appearance.js`、`base.css` |
| 课程与资料 | `explorer-*.js`、`materials-plaza.js`、`course.css`、`files.css`、`plaza.css` |
| 个人中心 | `profile.js`、`user.css` |
| 后台管理 | `admin-*.js`、`admin.css` |
| 问答 | `qa*.js`、`qa.css` |
| 搜索结果页 | `search.js`、`search.css`；静态入口 `views.js showSearch`，路由 `/search`（`utils.js` 编解码），详情返回经 `returnSearch` 历史状态 |
| 我的课程 | `timetable.js`、`timetable.css`（教室查询子视图 `classrooms.js`/`classrooms.css` 已废案停用） |
| 公告 | `announcement.css` 和对应视图逻辑 |
| 设计令牌与组件 | `tokens.css`、`components.css` |
| 动画使用教程 | `tutorial-entry.js`（静态入口/首次调度）、`tutorial-data/scenes/player.js`（懒加载）、`tutorial.css`；状态接口 `materials/views/tutorial.py` |

前端没有模块打包器，跨文件公共函数是运行时契约。修改函数名、加载顺序、全局状态或缓存
策略时，必须同时检查 HTML 入口、懒加载器、内联事件和所有调用方。

## 6. 关键调用链

### 认证

```text
auth.js → /api/auth/* → auth.py → utils_auth.py → User/UserProfile
```

注册验证走 6 位邮箱验证码：register/resend-verification 发码（缓存哈希、错 5 次作废），verify-email-code 校验激活换 JWT，旧链接端点仅兼容在途旧邮件；登录监控区分 failure/unverified，429 不计失败。停用账号、密码变化和令牌版本必须通过统一账号有效性检查。

### 上传和下载

```text
explorer-upload.js → files_upload.py → 校验 → 临时/正式文件 → Material
explorer-file.js   → files_download.py → 身份/令牌/配额 → Django 或 Nginx
```

用户通过「我的上传」或资料详情撤回自己的待审核资料（`POST /api/files/<id>/withdraw/`）；未发布资料删除后在事务提交时清理文件，不生成删除记录。已发布资料进入 48 小时暂存，`GET /api/user/deletions/` 只列本人上传的删除记录，`POST /api/user/deletions/<id>/restore/` 只允许上传者恢复本人删除的资料。管理员恢复继续使用审核作用域；两者共用条件更新抢占和文件移动补偿。历史记录缺少上传者外键时，自助入口按删除人及角色限制兼容。

数据库事务不会撤销文件移动；所有异常路径都要检查磁盘补偿和幽灵记录。

### 审核与举报

```text
admin-pending.js → moderation.py → utils_moderation.py → 状态/通知
qa 或资料页面  → reports.py    → 统一可见作用域 → 候选处理人
```

新增管理入口必须复用作用域查询，不能只判断用户角色。

### 课程树与跳转

```text
explorer-core.js → /api/courses/tree/ → courses.py → utils_course_tree.py
```

课程别名和合并最终跟随主课程；外部入口应复用统一导航，避免异步渲染覆盖。`CourseCategory.education_level` 标注培养层次入口，目录、广场和搜索按身份选择可见子树；未标注的旧学院课程为本科范围。研究生无代码课程由 `course_codes.py` 生成学院与课程名对应的站内代码；上传时补入真实代码保留旧代码别名，历史资料路径不变，冲突交管理员处理。

资料广场复用目录范围，前端路由 `/plaza`；`plaza_ranking.py` 按累计下载、有效收藏、近期去重热度和新资料/实用目录加权提供公共智能排序（`sort=smart`），不读取个人课表。非课程叶子范围内，有可定位叶子且教师非空的课件和笔记按课程、教师、类型聚合，排序和筛选后按展示单元分页；课程叶子逐文件展示。组内预览操作仍针对单份资料，进入叶子时携带教师和类型筛选。

趋势榜 `/api/rankings/trending/` 由 `services/trending_ranking.py` 聚合近期去重下载、收藏和预览；首页统计复用其七日综合榜。

### 独立搜索结果页

```text
setupSearch → showSearch(views.js) → /search → BnuSearch(search.js)
  → /api/search/?v=2（课程/资料） + /api/qa/search/?v=2（问答；只接受显式 v=2，旧结构兼容）
课程 → navToCoursePath；资料 → showFileDetail(returnSearch)；问答 → qaOpenDetail(returnSearch)
```

搜索快照按账号代次隔离；`/api/search/?v=2` 豁免前端 api() 缓存；教程搜索场景用
`.td-search-page` 纯 DOM 演示，不发真实搜索 API。

### 课表同步

```text
timetable.js → /api/user/timetable/ → user_timetable.py → UserTimetable.revision
```

本学院未开通硕士目录时按本科目录与搜索范围浏览；用户身份不变。课表写入请求须携带当前课表所属 `owner_id`，服务端核对其与令牌用户一致；旧页面需要刷新后才能继续同步；服务端通过 revision 条件更新仲裁并发写入；SQLite 上不能假定行锁能解决并发覆盖。

教室查询功能已作为废案全域禁用：后端路由与前端入口已注释停用，相关模块仅保留作存档。

## 7. 权限原则

- 普通用户只能操作自己的资料、收藏、课表和问答内容。
- 版主能力受学院、课程类型、板块或问答授权范围约束。用户管理的汇总看板对所有管理员开放，仅返回全站用户总数、注册增长、培养层次、学院分布和查看者本院占比（身份学院、全站有效用户口径）；专业、账号、校区、年级、身份完整度及其他用户监测/管理功能仅限总管理员，接口按角色执行字段白名单与分区鉴权。
- 总管理员能力也必须通过统一认证入口，不能绕过停用账号检查。
- 用户主页和管理员内嵌视图要区分“查看者”和“被查看者”的身份数据。
- 所有用户内容输出到 HTML 时必须明确区分纯文本与已净化富文本。

## 8. 测试与维护

- 公开 CI 负责 Django system check、迁移完整性、静态收集和上下文文档校验。
- 完整测试在 `materials/tests/` 中随源码维护，通过 `run_tests.sh` 统一运行。
- 改模型、权限、审核、文件生命周期、令牌或并发逻辑时必须补相应回归。
- 普通功能修复不更新本地图；只有本文件所描述的结构或契约改变时才更新。
