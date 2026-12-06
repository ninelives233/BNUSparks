# 审查面矩阵（A3）

来源：`public/index.html` 的 27 个 `view-section`、`utils.js` 的 `VIEW_ROUTES`/`routeToPath`/`parseRoute`、`feature-loader.js` 的懒加载表，以及 `static_audit.py` 3b 节列出的 JS 浮层入口。
状态列：**实测** = 已被 `collect.py` 指标采集或截图覆盖；**待测** = 阶段 B 必须实测；**低** = 风险低，抽查即可。

## 1. 视图 × 维度

角色：G 游客 / U 本科用户 / M 硕士用户 / S 小版主 / Mo 版主 / A 总管理员。数据：空 / 1 条 / 正常 / 超多 / 超长 / 加载中 / 出错 / 无权限。

| 视图（路由） | 懒加载 | 关键角色 | 高风险组合（必须实测） | 理由 | 阶段 A |
|---|---|---|---|---|---|
| 首页 `/` | 否 | G U M newbie | U×390×dark；loose/compact 两种布局；newbie 首登导览 | 全站门面；两套布局 + 教程浮窗叠放 | 实测 |
| 推荐 `/recommendations` | 否 | U | 空推荐 | 冷启动用户最常见 | 待测 |
| 课程目录 `/explorer/...` 各层 | course.css | G U M | 超长课程名、长英文词、120 条分页、硕士过滤、`?course=` 直达 | 面包屑 + 列表行最易溢出；本/硕范围不同 | 实测 |
| 资料广场 `/plaza` | plaza.css | G U M | 390 下筛选 sheet；favorites=1 空态；M 与 U 范围差 | 主要找资料入口；移动端 sheet 与遮罩 | 实测 |
| 资料详情/预览 `/file/<id>` | 否 | G U | txt/pdf/zip/图片；G 下载被登录墙打断；超长文件名 | 核心任务终点；预览区写死颜色最多（files.css） | 实测 |
| 搜索 `/search` | search.css | G U | 0 结果浮层、分组一快一慢、深链刷新 | 已有浏览器测试覆盖逻辑，视觉未覆盖 | 实测 |
| 上传工作台 `/upload` + 上传弹窗 | upload.css | U | 失败/超限/重复、课件风险 confirm、390 | 原生 confirm 嵌在流程中；表单状态多 | 实测（视觉）/ 待测（失败流） |
| 新建课程 `/new-course` | 否 | U | 校验错误、提交中 | 5 处 alert | 待测 |
| 问答列表/详情 `/qa`、`/qa/questions/<id>` | qa.css | G U | 0 回答、超长正文、图片、举报弹窗 | qa.css 自成一套视觉规范（2026-10 重构） | 实测 |
| 问答编辑 `/qa/compose/...` | qa.css | U | 草稿、离开确认、图片上传弹窗 | 数据丢失风险 = P0 候选 | 待测 |
| 通知 `/notifications` + 通知抽屉 | 否 | U | 空、超多、未读确认 confirm | 抽屉与整页两套实现 | 实测 |
| 个人中心 `/profile`、`/uploads`、`/downloads`、`/favorites` | 否 | U emoji longname | 被驳回上传 + 重传弹窗；改密浮层；超长昵称 | user.css 写死色第二多 | 实测 |
| 外观设置（抽屉） | 否 | U | 四主题切换即时生效、system 跟随、移动导航切换 | 主题补丁是否完整的直接检验点 | 实测 |
| 公开用户页 `/user/<id>`、他人课表 `/timetable/user/<id>` | timetable.css | G U | 隐私字段关闭、emoji 昵称、缺失头像 | 头像 / 昵称边界 | 实测（用户页）/ 待测（他人课表） |
| 我的课程/课表 `/timetable` | timetable.css | U M | 空课表、导入失败、导入结果 toast、390 网格 | emoji 与字符符号最多的模块（15 / 128），自有 modal + toast | 实测 |
| 公告 `/announcements`（含编辑器） | 否 | G A | 无公告；A 编辑器 | 编辑器仅 A 可见 | 实测（列表）/ 待测（编辑器） |
| 排行 `/rankings`、`/leaderboard`、`/recent`、`/broad` | 否 | G | 0 条、大计数 123456 | 数字排版与列表行 | 实测 |
| 教程 `/tutorial` + 首登导览浮窗 | tutorial.css + 4 个模块样式 | newbie | reduced-motion、390、与其他浮层叠放 | 动效最多；加载 5 份 CSS | 实测（静态）/ 待测（动效） |
| 关于 `/about` | 否 | G | — | 低风险 | 低 |
| 登录/注册/找回/重置 | 否 | G | 登录后回到原位并续上操作；错误提示 | 登录墙续接是 B1 核心路径 | 实测（视觉）/ 待测（续接） |
| 管理后台 `/manage` 12 个 tab | admin.css | S Mo A | S 只见管辖范围；待审核超多；驳回/改派/恢复对话框 | 原生 alert 最集中（admin-* 共 38 处）；写死色最多 | 实测（各 tab 静态） / 待测（对话框流） |
| 其他 `otherView` | 否 | — | 未知路径 / 404 | 深链容错 | 待测 |

## 2. 浮层 × 交互行为（B5 必测，阶段 A 只列清单）

| 浮层 | 实现位置 | Esc | 点遮罩 | 焦点圈定 / 归还 | 后退键 | 备注 |
|---|---|---|---|---|---|---|
| 登录/注册/找回/重置 modal | auth.js | 待测 | 待测 | 待测 | 待测 | 登录墙入口 |
| 上传弹窗 | explorer-upload.js | 待测 | 待测 | 待测 | 待测 | 有 `_pushModalHistory` |
| 文件信息 / 举报 modal | explorer-file.js | 待测 | 待测 | 待测 | 待测 | |
| 预览 modal | explorer-preview.js | 待测 | 待测 | 待测 | 待测 | |
| 新建文件夹 / 改名 / 删除 / 设课程 | explorer-mgmt.js | 待测 | 待测 | 待测 | 待测 | 4 套 dialog + 14 处 alert |
| 批量编辑 / 删除确认 | utils.js | 待测 | 待测 | 待测 | 待测 | `activateDialog` 是唯一的共用焦点管理，需查谁在用 |
| 移动端筛选 sheet ×2 | explorer-render.js、materials-plaza.js | 待测 | 待测 | 待测 | 待测 | 两套 sheet 实现 |
| 导航抽屉 / 通知抽屉 / 外观抽屉 | app.js、notifications.js、appearance.js | 待测 | 待测 | 待测 | 待测 | popstate 有专门重开逻辑 |
| 改密 / 重传 | profile.js | 待测 | 待测 | 待测 | 待测 | |
| 问答举报 / 历史 / 审核 / 图片 | qa.js、qa-admin.js、qa-editor.js | 待测 | 待测 | 待测 | 待测 | |
| 课表 modal 族 + toast | timetable.js | 待测 | 待测 | 待测 | 待测 | 自带 `ttToast`、`ttShowConfirmModal`，是站内唯一成形的 toast/confirm |
| 后台驳回 / 改派 / 恢复 / 举报处理 / 异议 | admin-*.js | 待测 | 待测 | 待测 | 待测 | |
| 上传定位浮层 | upload-workspace.js | 待测 | 待测 | 待测 | 待测 | |
| 教程浮窗 | tutorial-entry.js | 待测 | 待测 | 待测 | 待测 | 与其他浮层叠放（z-index 8888/9999/20000） |
| 原生 `alert`/`confirm`/`prompt` | 21 个 JS 文件 | — | — | — | — | 微信内置浏览器会显示域名标题，阶段 B 要截取一次 |

## 3. 环境维度

| 维度 | 取值 | 阶段 A | 理由 |
|---|---|---|---|
| 视口 | 390 / 768 / 1280 | 脚本全覆盖 | 题目要求 |
| 主题 | warm / dark（cool、system 抽查） | 脚本全覆盖 warm/dark | cool 只换色相；system 需要验证跟随与切换闪烁 |
| 缩放 200%、reduced-motion、慢网/离线/接口报错 | — | 待测 | 阶段 B4 |
| 微信 / QQ 内置浏览器、iOS 安全区 | — | 待确认 | 本机无法真实复现；需维护者提供真机截图，或只做源码推断 |

## 4. 阶段 A 实测覆盖情况

见 `scripts/routes.json` 与 `scripts/out/summary.md` 的 env notes；无法到达的路由会在 HANDOFF.md 中列出。
