# 静态盘点摘要（public/，脚本自动生成）

## 1. 主题补丁：按文件统计 data-bnu-theme 选择器与写死颜色

| 文件 | dark 规则 | cool 规则 | warm 规则 | 写死颜色字面量（非主题规则内） | prefers-color-scheme |
|---|---|---|---|---|---|
| admin.css | 26 | 0 | 0 | 5 | 0 |
| announcement.css | 2 | 0 | 0 | 2 | 0 |
| base.css | 5 | 2 | 2 | 18 | 0 |
| classrooms.css | 0 | 0 | 0 | 1 | 0 |
| components.css | 9 | 0 | 0 | 1 | 0 |
| course.css | 2 | 0 | 0 | 4 | 0 |
| files.css | 15 | 0 | 0 | 37 | 0 |
| plaza.css | 6 | 0 | 0 | 1 | 0 |
| qa.css | 0 | 0 | 0 | 1 | 0 |
| search.css | 0 | 0 | 0 | 0 | 0 |
| timetable.css | 2 | 0 | 0 | 0 | 0 |
| tokens.css | 4 | 2 | 1 | 0 | 0 |
| tutorial.css | 0 | 0 | 0 | 0 | 0 |
| upload.css | 3 | 0 | 0 | 0 | 0 |
| user.css | 17 | 0 | 0 | 7 | 0 |

## 1b. 写死颜色最多的选择器 Top 25（这些在暗色下最可能不跟随）

| 次数 | 文件 | 选择器 |
|---|---|---|
| 2 | files.css | `.mgmt-type-select` |
| 2 | files.css | `.mgmt-new-btn` |
| 2 | files.css | `.fd-preview-header` |
| 2 | files.css | `.fd-preview-area` |
| 1 | user.css | `.profile-edit-dialog` |
| 1 | user.css | `.ppc-save-btn` |
| 1 | user.css | `.notif-drawer` |
| 1 | user.css | `.leaderboard-pagination button.active` |
| 1 | user.css | `.home-upload-btn` |
| 1 | user.css | `.dm-badge` |
| 1 | user.css | `.dm-avatar` |
| 1 | qa.css | `.qa-l1-chip.on` |
| 1 | plaza.css | `.plaza-stack-backdrop` |
| 1 | files.css | `.report-option.selected .ro-cb::after` |
| 1 | files.css | `.pzd-meta` |
| 1 | files.css | `.pzd-children` |
| 1 | files.css | `.pzd-arrow` |
| 1 | files.css | `.pv-zip-stats` |
| 1 | files.css | `.pv-zip-loading` |
| 1 | files.css | `.pv-zip-header` |
| 1 | files.css | `.pv-zip-fsize` |
| 1 | files.css | `.pv-zip-footer` |
| 1 | files.css | `.pv-zip-fname` |
| 1 | files.css | `.pv-zip-empty` |
| 1 | files.css | `.pv-zip-dir > summary` |

## 2. 同一选择器在多个 CSS 文件中定义（Top 40，按文件数）

跨文件重复的选择器共 74 个。

| 文件数 | 选择器 | 文件 |
|---|---|---|
| 6 | `to` | base.css, files.css, plaza.css, timetable.css, tutorial.css, user.css |
| 6 | `from` | base.css, files.css, plaza.css, timetable.css, tutorial.css, user.css |
| 3 | `100%` | base.css, qa.css, tutorial.css |
| 3 | `0%` | base.css, qa.css, tutorial.css |
| 2 | `html` | qa.css, tokens.css |
| 2 | `body` | base.css, tokens.css |
| 2 | `:root` | base.css, tokens.css |
| 2 | `.user-stats-row` | announcement.css, user.css |
| 2 | `.up-avatar` | components.css, user.css |
| 2 | `.up-actions` | upload.css, user.css |
| 2 | `.tree-children` | admin.css, course.css |
| 2 | `.so-new-btn` | base.css, components.css |
| 2 | `.search-overlay-close` | base.css, components.css |
| 2 | `.review-badge-rejected` | components.css, user.css |
| 2 | `.review-badge-pending` | components.css, user.css |
| 2 | `.review-badge-approved` | components.css, user.css |
| 2 | `.reupload-btn` | components.css, user.css |
| 2 | `.pv-dl-btn` | components.css, files.css |
| 2 | `.profile-edit-btn` | components.css, user.css |
| 2 | `.profile-action-btn` | components.css, user.css |
| 2 | `.ppc-save-btn` | components.css, user.css |
| 2 | `.plaza-switch-bar .browse-switcher` | components.css, plaza.css |
| 2 | `.plaza-switch-bar` | components.css, plaza.css |
| 2 | `.pc-btn-detail` | admin.css, components.css |
| 2 | `.notif-mark-btn` | components.css, user.css |
| 2 | `.notif-mark-all-btn` | components.css, user.css |
| 2 | `.notif-drawer-close` | components.css, user.css |
| 2 | `.nc-level-btn` | components.css, course.css |
| 2 | `.nc-btn-secondary` | components.css, course.css |
| 2 | `.nc-btn-primary` | components.css, course.css |
| 2 | `.ms-copy-btn` | base.css, components.css |
| 2 | `.mgmt-new-btn` | components.css, files.css |
| 2 | `.mf-email-wrap` | base.css, components.css |
| 2 | `.mf-btn` | base.css, components.css |
| 2 | `.lb-stat .lb-metric` | announcement.css, user.css |
| 2 | `.lb-row` | announcement.css, user.css |
| 2 | `.lb-rank-seal` | announcement.css, user.css |
| 2 | `.lb-avatar-placeholder` | components.css, user.css |
| 2 | `.lb-avatar` | components.css, user.css |
| 2 | `.hc-tag-general` | base.css, components.css |

## 2b. 补丁层：!important 与版本号注释

| 文件 | !important | `v=NNN`/`vNNN` 注释 | `覆盖`/`兜底`/`修复`/`hotfix` 注释 |
|---|---|---|---|
| admin.css | 7 | 0 | 1 |
| announcement.css | 0 | 0 | 0 |
| base.css | 14 | 0 | 0 |
| classrooms.css | 8 | 0 | 0 |
| components.css | 15 | 0 | 5 |
| course.css | 0 | 0 | 0 |
| files.css | 0 | 0 | 0 |
| plaza.css | 0 | 0 | 0 |
| qa.css | 0 | 0 | 0 |
| search.css | 0 | 0 | 2 |
| timetable.css | 5 | 0 | 4 |
| tokens.css | 0 | 0 | 2 |
| tutorial.css | 9 | 0 | 3 |
| upload.css | 0 | 0 | 0 |
| user.css | 0 | 0 | 2 |

## 3. 组件家族：按类名前缀统计不同实现（类名来自 CSS 定义）

**弹窗/浮层**：82 个类，前缀根 26 种 —— `mf`×14，`plaza`×8，`modal`×7，`tutorial`×7，`notif`×6，`campus`×4，`search`×4，`nav`×3，`report`×3，`tt`×3，`admin`×2，`announcement`×2，`ap`×2，`course`×2，`preview`×2，`profile`×2，`up`×2，`dialogactions`×1

**确认/提示**：55 个类，前缀根 23 种 —— `nc`×10，`h8`×5，`mf`×4，`so`×4，`tt`×4，`ap`×3，`health`×3，`qa`×3，`ms`×2，`plaza`×2，`rd`×2，`up`×2，`at`×1，`campus`×1，`dlg`×1，`lp`×1，`notif`×1，`pc`×1

**空状态**：59 个类，前缀根 24 种 —— `sr`×7，`pc`×6，`qa`×6，`tt`×6，`nf`×4，`so`×4，`tutorial`×4，`up`×3，`admin`×2，`behavior`×2，`health`×2，`ap`×1，`compact`×1，`empty`×1，`hc`×1，`is`×1，`mf`×1，`monitor`×1

**加载**：18 个类，前缀根 14 种 —— `behavior`×2，`h8`×2，`health`×2，`pc`×2，`admin`×1，`compact`×1，`is`×1，`plaza`×1，`pv`×1，`qa`×1，`search`×1，`skeletonroom`×1，`tutorial`×1，`user`×1

**按钮**：107 个类，前缀根 46 种 —— `qa`×11，`up`×8，`admin`×6，`fd`×6，`mf`×6，`fa`×4，`nc`×4，`notif`×4，`tutorial`×4，`cr`×3，`ms`×3，`pc`×3，`pv`×3，`tt`×3，`fi`×2，`h8`×2，`home`×2，`nf`×2

**标签/徽章/胶囊**：82 个类，前缀根 32 种 —— `cr`×9，`qa`×9，`sr`×6，`filter`×5，`report`×5，`qc`×4，`review`×4，`tt`×4，`tutorial`×4，`hc`×3，`plaza`×3，`up`×3，`gqr`×2，`pc`×2，`stat`×2，`admin`×1，`detailbadge`×1，`dm`×1

**卡片**：71 个类，前缀根 32 种 —— `h8`×8，`qa`×6，`admin`×4，`monitor`×4，`nc`×4，`tt`×4，`ap`×3，`health`×3，`home`×3，`plaza`×3，`college`×2，`cr`×2，`fc`×2，`fd`×2，`file`×2，`modal`×2，`profile`×2，`campus`×1

**页面标题区**：38 个类，前缀根 29 种 —— `hero`×7，`notif`×3，`sg`×2，`about`×1，`ai`×1，`ap`×1，`behavior`×1，`campus`×1，`explorer`×1，`fd`×1，`file`×1，`filter`×1，`fm`×1，`h8`×1，`hc`×1，`health`×1，`home`×1，`monitor`×1

**列表行**：77 个类，前缀根 45 种 —— `plaza`×7，`qa`×6，`up`×6，`campus`×3，`fd`×3，`h8`×3，`dm`×2，`fi`×2，`hc`×2，`health`×2，`mf`×2，`nc`×2，`notif`×2，`pc`×2，`td`×2，`tutorial`×2，`announcement`×1，`behavior`×1


## 3b. JS 中自建浮层 / 确认 / toast 的实现入口

| 文件 | 函数 |
|---|---|
| admin-pending.js | confirmCourseRequestReject, confirmReject, showRejectDialog |
| admin-placeholders.js | adminPlaceholderConfirm |
| admin-records.js | confirmRestoreWithReason, openReportHandleDialog, showRestoreReasonDialog |
| admin-users.js | confirmModeratorRole, confirmReassign, confirmSubModeratorRole, setupOverlayClose, showObjectionDialog, showReassignDialog |
| app.js | closeNavDrawer, closeNavDrawerAndGo, openNavDrawer, renderNavDrawer |
| appearance.js | showDrawerAppearance |
| auth.js | closeAuthModal, closeForgotPwdModal, closeResetPwdModal, showLoginModal |
| classrooms.js | confirmedEnd, modalOpen |
| explorer-file.js | _renderReportModal, closeFileInfoModal, closeReportModal, openReportModal, showFileInfoModal |
| explorer-mgmt.js | _showDeleteDialog, _showRenameDialog, _showSetCourseDialog, confirmNewFolder, showNewFolderDialog |
| explorer-render.js | _mfRefreshSheetOptions, _mfSheetOptionsHtml, closeMobileFilterSheet, mfSheetApply, mfSheetReset, openMobileFilterSheet, showJumpPopup |
| explorer-upload.js | closeUploadModal, showUploadModal |
| materials-plaza.js | closeOverlay, openFilterSheet, openOverlay |
| notifications.js | _confirmAllReadNotifs, _confirmReadNotif, _getUnconfirmedReadCount, closeNotifDrawer, closeNotifDrawerAndGo, renderDrawerMenu, showDrawerDownloads, showDrawerMenu, showDrawerNotif, toggleNotifDrawer |
| profile.js | _openReUploadDialog, closeChangePwdOverlay, showChangePwdOverlay, showReUploadDialog |
| qa-admin.js | _renderQaReviewModal, openQaPublishModal |
| qa-editor.js | openQaImageModal |
| qa.js | _renderQaHistoryModal, _renderQaReportModal, openQaReportModal, qaConfirmDelete |
| timetable.js | ttCloseModal, ttCollectRequestFromModal, ttModalOverlay, ttRenderConfirmModal, ttRenderCourseModal, ttSheetGrid, ttShowAdoptPlaceholderModal, ttShowConfirmModal, ttShowFeedbackModal, ttShowReapplyConfirm, ttToast, ttToastImportResult |
| tutorial-entry.js | cleanupOverlay |
| tutorial-scenes.js | drawer, previewOverlay, sheet, ttConfirmModal, ttEditModal, uploadModal |
| upload-workspace.js | _closeLocateOverlay, _openLocateOverlay |
| utils.js | _dialogFocusable, _popModalHistory, _pushModalHistory, _removeOverlay, activateDialog, confirmBatchEdit, deactivateDialog, deleteFileConfirm, showBatchEditDialog |
| views.js | _upToast |

| 文件 | alert( | confirm( | prompt( | `<dialog` / showModal | createElement('div') + overlay 类 |
|---|---|---|---|---|---|
| admin-core.js | 1 | 1 | 0 | 0 | 0 |
| admin-pending.js | 10 | 0 | 0 | 0 | 2 |
| admin-placeholders.js | 0 | 0 | 0 | 0 | 1 |
| admin-records.js | 10 | 3 | 0 | 0 | 2 |
| admin-users.js | 17 | 1 | 0 | 0 | 4 |
| app.js | 3 | 0 | 0 | 0 | 0 |
| auth.js | 1 | 0 | 0 | 0 | 0 |
| classrooms.js | 0 | 0 | 0 | 12 | 0 |
| explorer-core.js | 1 | 0 | 0 | 0 | 1 |
| explorer-file.js | 11 | 0 | 1 | 0 | 2 |
| explorer-mgmt.js | 14 | 0 | 1 | 0 | 4 |
| explorer-preview.js | 1 | 0 | 0 | 0 | 1 |
| explorer-render.js | 0 | 0 | 0 | 0 | 1 |
| home.js | 0 | 0 | 0 | 0 | 1 |
| materials-plaza.js | 1 | 0 | 0 | 0 | 1 |
| newcourse.js | 5 | 0 | 0 | 0 | 1 |
| notifications.js | 2 | 2 | 0 | 0 | 0 |
| profile.js | 14 | 1 | 0 | 0 | 0 |
| qa-admin.js | 14 | 3 | 2 | 0 | 2 |
| qa-compose.js | 5 | 1 | 0 | 0 | 0 |
| qa-editor.js | 0 | 0 | 0 | 0 | 1 |
| qa.js | 14 | 0 | 0 | 0 | 3 |
| timetable.js | 2 | 0 | 0 | 0 | 3 |
| tutorial-entry.js | 1 | 0 | 0 | 0 | 2 |
| upload-workspace.js | 0 | 0 | 0 | 0 | 1 |
| utils.js | 12 | 4 | 0 | 0 | 1 |
| views.js | 3 | 1 | 0 | 0 | 1 |
| index.html | 1 | 1 | 0 | 0 | 0 |

## 4. 图标体系混用（JS + index.html）

| 文件 | 内联 `<svg` | emoji | 字符符号 | `<img` |
|---|---|---|---|---|
| admin-core.js | 0 | 0 | 8 | 1 |
| admin-events.js | 0 | 0 | 8 | 0 |
| admin-health.js | 1 | 1 | 12 | 0 |
| admin-pending.js | 0 | 11 | 17 | 1 |
| admin-placeholders.js | 0 | 0 | 1 | 0 |
| admin-records.js | 0 | 0 | 13 | 0 |
| admin-users.js | 5 | 0 | 40 | 2 |
| app.js | 1 | 1 | 15 | 0 |
| appearance.js | 1 | 0 | 10 | 0 |
| auth.js | 0 | 0 | 6 | 1 |
| classrooms.js | 3 | 2 | 74 | 0 |
| explorer-core.js | 39 | 1 | 20 | 0 |
| explorer-file.js | 0 | 2 | 14 | 2 |
| explorer-mgmt.js | 0 | 0 | 9 | 0 |
| explorer-preview.js | 0 | 1 | 7 | 1 |
| explorer-render.js | 0 | 0 | 18 | 0 |
| explorer-upload.js | 0 | 0 | 6 | 0 |
| feature-loader.js | 0 | 0 | 10 | 0 |
| home.js | 1 | 2 | 42 | 1 |
| materials-plaza.js | 1 | 0 | 14 | 1 |
| monitoring-events.js | 0 | 0 | 1 | 0 |
| newcourse.js | 0 | 2 | 17 | 0 |
| notifications.js | 20 | 2 | 28 | 1 |
| profile.js | 2 | 1 | 17 | 2 |
| qa-admin.js | 0 | 1 | 14 | 0 |
| qa-compose.js | 0 | 0 | 6 | 0 |
| qa-editor.js | 0 | 1 | 4 | 1 |
| qa.js | 5 | 3 | 34 | 1 |
| search.js | 0 | 2 | 21 | 0 |
| timetable.js | 0 | 15 | 128 | 1 |
| tutorial-data.js | 0 | 0 | 11 | 0 |
| tutorial-entry.js | 0 | 1 | 8 | 0 |
| tutorial-player.js | 1 | 0 | 9 | 0 |
| tutorial-scenes.js | 16 | 8 | 166 | 0 |
| upload-workspace.js | 0 | 2 | 24 | 0 |
| utils.js | 21 | 0 | 19 | 0 |
| views.js | 4 | 1 | 27 | 5 |
| index.html | 63 | 14 | 64 | 1 |

emoji 频次：✕×40 ✓×23 ✗×5 ✦×2 ⚠×1 🔒×1 ☰×1 ♥×1

字符符号频次：·×303 →×301 …×196 ✕×40 ✓×23 ××18 ▾×16 ▸×14 ⋯×11 ←×11 ↻×5 ▴×1 ▶×1 •×1 ♥×1

## 5. 尺度：token 使用率 vs 写死值

- `font-size`：1392 处，用 token 212 处（15%）
- `border-radius`：668 处，用 token 386 处（57%）
- `box-shadow`：216 处，用 token 81 处（37%）
- `z-index`：64 处，用 token 0 处（0%）
- `transition`：230 处，用 token 52 处（22%）

断点：max 320×1，max 350×2，max 359×1，max 360×3，max 380×1，max 390×2，max 400×1，max 420×1，max 460×2，max 480×4，max 500×2，max 520×3，max 600×5，min 601×1，max 640×35，min 641×2，max 700×16，min 701×2，max 720×13，min 721×2，max 760×3，max 767×5，max 768×9，min 769×2，max 850×2，max 900×4，max 1000×2，min 1001×1，max 1080×1，max 1100×4，min 1180×1，max 1199×1，max 1200×1，min 1201×1，min 1280×1，max 1340×1，min 2000×1

`prefers-reduced-motion` 块 22 个；`animation:` 声明 54 处；`backdrop-filter` 24 处；`linear-gradient`/`radial-gradient` 10 处
