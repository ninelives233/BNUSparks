# Frontend audit collector summary

Generated: 2026-12-06 17:56:20

Raw combinations collected: 540

## Horizontal overflow

Pages with document horizontal overflow: **82**

| count | selector path | examples | combos |
|---|---|---|---|
| 82 | `main#mainContent.main-content > div#adminView.view-section > div.admin-panel > div.admin-tabs > button.admin-tab` | 举报记录 | 82 combos; first: admin-custom-confirm|390|dark; admin-custom-confirm|390|warm; admin-manage-deletions|390|dark |
| 80 | `main#mainContent.main-content > div#adminView.view-section > div.admin-panel > div.admin-tabs > button#adminPlaceholdersTab.admin-tab` | 占位码治理 | 80 combos; first: admin-manage-deletions|768|dark; admin-manage-deletions|768|warm; admin-manage-history|768|dark |
| 78 | `section#compactTopPanel.h8-top > div.h8-notices.compact-announcement-block > div#compactAnnouncement.compact-announcement-content > div.h8-carousel > div.h8-carousel-track` | 反馈问卷 意见反馈 一分钟填完，问题和建议都会被认真看到。 2026-12-06 前端审计 | 78 combos; first: guest-file-pdf|1280|dark; guest-file-pdf|1280|warm; guest-file-pdf|390|dark |
| 10 | `div.admin-panel > div#adminContent > div.admin-table-card > div.admin-table-wrap > table.admin-table` | 资料 课程 上传者 审核人 结果 备注 审核时间 操作 被驳回资料 审计学导论 审计同学  | 10 combos; first: admin-manage-history|390|dark; admin-manage-history|390|warm; admin-manage-qa-records|390|dark |
| 8 | `html > body.home-layout-compact.footer-pushed > header#siteHeader.site-header` | → 总 | 8 combos; first: admin-custom-confirm|768|dark; admin-custom-confirm|768|warm; admin-manage-placeholders|768|dark |
| 8 | `html > body.home-layout-compact.footer-pushed > div.page-layout` | 概览 待审核 审核历史 删除记录 操作记录 举报记录 论坛记录 用户管理 占位码治理 关键 | 8 combos; first: admin-custom-confirm|768|dark; admin-custom-confirm|768|warm; admin-manage-placeholders|768|dark |
| 6 | `main#mainContent.main-content > div#adminView.view-section > div.admin-panel > div.admin-tabs > button#adminQaTab.admin-tab` | 论坛记录 | 6 combos; first: admin-manage-operations|390|dark; admin-manage-operations|390|warm; mod-manage-operations|390|dark |
| 6 | `main#mainContent.main-content > div#adminView.view-section > div.admin-panel > div.admin-tabs > button#adminUsersTab.admin-tab` | 用户管理 | 6 combos; first: admin-manage-report-history|390|dark; admin-manage-report-history|390|warm; mod-manage-report-history|390|dark |
| 4 | `div#adminContent > div#adminUserSectionContent.admin-user-section-content > div.admin-table-card.admin-users-table-card > div.admin-table-wrap > table.admin-table.admin-users-table.admin-users-table-super` | 昵称 邮箱 角色 管辖板块 自动托管 资料数 下载数 预览数 注册时间 小 小版主审计 本 | admin-manage-users-users|390|dark; admin-manage-users-users|390|warm; admin-manage-users-users|768|dark; admin-manage-users-users|768|warm |

## Touch targets below 40px

| count | size | selector path | label | combos |
|---|---|---|---|---|
| 540 | 418×17 | `header#siteHeader.site-header > div.header-inner > div.search-hero-wrap > div.search-box > input` | 搜索课程、资料或课程代码 | 540 combos; first: admin-custom-confirm|1280|dark; admin-custom-confirm|1280|warm; admin-custom-confirm|390|dark |
| 540 | 34×34 | `header#siteHeader.site-header > div.header-inner > div.search-hero-wrap > div.search-box > button` | 搜索 | 540 combos; first: admin-custom-confirm|1280|dark; admin-custom-confirm|1280|warm; admin-custom-confirm|390|dark |
| 354 | 36×36 | `body.home-layout-compact.footer-pushed > header#siteHeader.site-header > div.header-inner > div#headerLogin.header-login > button#userAvatarTrigger.user-avatar-trigger` | 总 | 354 combos; first: admin-custom-confirm|1280|dark; admin-custom-confirm|1280|warm; admin-custom-confirm|390|dark |
| 312 | 20×10 | `div.h8-notices.compact-announcement-block > div#compactAnnouncement.compact-announcement-content > div.h8-carousel > div.h8-carousel-ticks > button` | 切换到：最新公告 | 78 combos; first: guest-file-pdf|1280|dark; guest-file-pdf|1280|warm; guest-file-pdf|390|dark |
| 288 | 42×23 | `table.admin-table > tbody > tr > td > button.admin-btn.admin-btn-secondary.admin-btn-sm` | 查看 | 12 combos; first: admin-manage-qa-records|1280|dark; admin-manage-qa-records|1280|warm; admin-manage-qa-records|768|dark |
| 264 | 72×19.2 | `section.h8-recommend > div#compactRecommendations.h8-cards > article.h8-card.compact-material-card > div.h8-card-head > a` | 分页测试课程 | 72 combos; first: guest-file-pdf|1280|dark; guest-file-pdf|1280|warm; guest-file-pdf|390|dark |
| 220 | 102.5×36 | `main#mainContent.main-content > div#adminView.view-section > div.admin-panel > div.admin-tabs > button.admin-tab` | 举报记录 | 82 combos; first: admin-custom-confirm|390|dark; admin-custom-confirm|390|warm; admin-manage-deletions|390|dark |
| 210 | 80.5×30 | `div.admin-panel > div#adminContent > div.pc-type-bar.admin-user-monitor-nav > div.pc-seg > button.pc-seg-btn` | 活动趋势 | 42 combos; first: admin-manage-users-downloads|1280|dark; admin-manage-users-downloads|1280|warm; admin-manage-users-downloads|390|dark |
| 204 | 234.3×28 | `div.container.compact-home-container.home-eight > section.h8-recommend > div#compactRecommendations.h8-cards > article.h8-card.compact-material-card > a.h8-card-title` | 分页压力测试资料第 120 号 | 72 combos; first: guest-file-pdf|1280|dark; guest-file-pdf|1280|warm; guest-file-pdf|390|dark |
| 198 | 123.6×30 | `div.admin-panel > div#adminContent > div.pc-type-bar > div.pc-seg > button.pc-seg-btn` | 文件上传 2 | 60 combos; first: admin-manage-pending-course|1280|dark; admin-manage-pending-course|1280|warm; admin-manage-pending-course|390|dark |
| 154 | 200×30 | `html > body.home-layout-compact.footer-pushed > header#siteHeader.site-header > div.header-inner > a.header-logo-area` | 木铎星火 · BNU Sparks | 154 combos; first: admin-custom-confirm|1280|dark; admin-custom-confirm|1280|warm; admin-manage-deletions|1280|dark |
| 108 | 45.7×34 | `html > body.home-layout-compact.footer-pushed > header#siteHeader.site-header > div.header-inner > button#guestAppearanceTrigger.guest-appearance-trigger` | 外观 | 108 combos; first: guest-about|1280|dark; guest-about|1280|warm; guest-about|390|dark |
| 108 | 85.2×36 | `body.home-layout-compact.footer-pushed > header#siteHeader.site-header > div.header-inner > div#headerLogin.header-login > a.login-btn` | 登录 | 108 combos; first: guest-about|1280|dark; guest-about|1280|warm; guest-about|390|dark |
| 96 | 42×23 | `table.admin-table > tbody > tr > td > button.admin-btn.admin-btn-reject.admin-btn-sm` | 删除 | 12 combos; first: admin-manage-qa-records|1280|dark; admin-manage-qa-records|1280|warm; admin-manage-qa-records|768|dark |
| 78 | 94×34 | `div.container.compact-home-container.home-eight > header.h8-heading > div.h8-heading-tools > div.h8-actions > button.h8-upload-btn` | 上传文件 | 78 combos; first: guest-file-pdf|1280|dark; guest-file-pdf|1280|warm; guest-file-pdf|390|dark |
| 78 | 94×34 | `div.container.compact-home-container.home-eight > header.h8-heading > div.h8-heading-tools > div.h8-actions > button.h8-newcourse-btn` | 新建课程（提交课程申请） | 78 combos; first: guest-file-pdf|1280|dark; guest-file-pdf|1280|warm; guest-file-pdf|390|dark |
| 78 | 62.3×15 | `section#compactHomeLayout.home-compact-layout > div.container.compact-home-container.home-eight > section.h8-recommend > div.h8-recommend-more > a#compactRecommendationMore.text-btn.compact-recommend-more` | 查看更多 → | 78 combos; first: guest-file-pdf|1280|dark; guest-file-pdf|1280|warm; guest-file-pdf|390|dark |
| 68 | 55.4×29 | `div#explorerView.view-section.active > div.explorer-view > nav.page-navigation.explorer-top-row > div#breadcrumb.breadcrumb > a.bc-mid` | 专业课 | 24 combos; first: guest-course-direct|1280|dark; guest-course-direct|1280|warm; guest-course-direct|768|dark |
| 60 | 123.6×30 | `div.admin-panel > div#adminContent > div.pc-type-bar > div.pc-seg > button.pc-seg-btn.active` | 课程创建 1 | 60 combos; first: admin-manage-pending-course|1280|dark; admin-manage-pending-course|1280|warm; admin-manage-pending-course|390|dark |
| 60 | 27.2×16 | `div#loginModal.modal-overlay > div.modal-card > form#loginForm > p.mf-switch > a` | 注册 | 30 combos; first: guest-login-modal|1280|dark; guest-login-modal|1280|warm; guest-login-modal|390|dark |
| 54 | 84.8×30 | `div#adminContent > div#adminUserSectionContent.admin-user-section-content > div.monitor-section-head > div.pc-seg.monitor-period-seg.identity-period-seg > button.pc-seg-btn` | 近 24 小时 | 18 combos; first: admin-manage-users-identity|1280|dark; admin-manage-users-identity|1280|warm; admin-manage-users-identity|390|dark |
| 54 | 143.5×37 | `div.qa-compose-card > div.qc-tag-section > div.qc-tag-block > div#qcTagL2Row.qa-compose-l2 > button.qa-theme-card` | 日常学习 | 6 combos; first: user-qa-compose|1280|dark; user-qa-compose|1280|warm; user-qa-compose|390|dark |
| 52 | 36×54.4 | `section > div.h8-section-head > div.h8-head-actions > div.h8-rank-tabs > button.is-active` | 下载榜 | 52 combos; first: guest-file-pdf|1280|dark; guest-file-pdf|1280|warm; guest-file-pdf|768|dark |
| 52 | 36×54.4 | `section > div.h8-section-head > div.h8-head-actions > div.h8-rank-tabs > button` | 收藏榜 | 52 combos; first: guest-file-pdf|1280|dark; guest-file-pdf|1280|warm; guest-file-pdf|768|dark |
| 50 | 102.5×36 | `main#mainContent.main-content > div#adminView.view-section > div.admin-panel > div.admin-tabs > button.admin-tab.active` | 删除记录 | 50 combos; first: admin-manage-deletions|390|dark; admin-manage-deletions|390|warm; admin-manage-history|390|dark |
| 48 | 14×14 | `div#adminContent > div.pc-type-bar > span.pc-seg-right > label.pc-toolbar-toggle > input` | on | 24 combos; first: admin-manage-pending-course|1280|dark; admin-manage-pending-course|1280|warm; admin-manage-pending-course|390|dark |
| 48 | 38.3×54.4 | `div.container.compact-home-container.home-eight > div.h8-bottom.motion-reveal > section > div.h8-section-head > a.text-btn` | 更多 → | 48 combos; first: guest-file-pdf|1280|dark; guest-file-pdf|1280|warm; guest-file-pdf|768|dark |
| 42 | 80.5×30 | `div.admin-panel > div#adminContent > div.pc-type-bar.admin-user-monitor-nav > div.pc-seg > button.pc-seg-btn.active` | 访问记录 | 42 combos; first: admin-manage-users-downloads|1280|dark; admin-manage-users-downloads|1280|warm; admin-manage-users-downloads|390|dark |
| 42 | 42.3×29 | `div#explorerView.view-section.active > div.explorer-view > nav.page-navigation.explorer-top-row > div#breadcrumb.breadcrumb > a` | 首页 | 42 combos; first: guest-course-direct|1280|dark; guest-course-direct|1280|warm; guest-course-direct|390|dark |
| 42 | 67.4×30 | `tbody#fileTableBody > tr > td.ft-download > span.dl-normal > a.dl-link` | 下载 | 8 combos; first: guest-course-direct|1280|dark; guest-course-direct|1280|warm; guest-course|1280|dark |

## Text contrast below threshold

| count | ratio | fg / rgb bg | size | selector path | sample |
|---|---|---|---|---|---|
| 12 | 1.25 | `oklch(0.58 0.012 80)` / `107,107,107` | 15 | `header.health-console-head > div.health-console-head-tools > div.health-console-controls > div.health-console-periods > button.health-console-period` | 近 24 小时 |
| 240 | 1.4 | `oklch(0.86 0.012 65)` / `247,245,241` | 10 | `div#compactRecommendations.h8-cards > article.h8-card.compact-material-card > div.h8-card-bottom > span.h8-card-meta > span.h8-meta-sep` | · |
| 72 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `div#explorerView.view-section.active > div.explorer-view > nav.page-navigation.explorer-top-row > div#breadcrumb.breadcrumb > span.bc-sep` | / |
| 44 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `div#explorerView.view-section.active > div.explorer-view > nav.page-navigation.explorer-top-row > div#breadcrumb.breadcrumb > span.bc-sep.bc-mid` | / |
| 30 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `div.plaza-view > nav.page-navigation.plaza-top-row > div#plazaNavCluster.plaza-nav-cluster > div#plazaBreadcrumb.breadcrumb.plaza-breadcrumb > span.bc-sep` | / |
| 18 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `main#mainContent.main-content > div#profileView.view-section.active > nav.page-navigation > div.breadcrumb > span.bc-sep` | / |
| 18 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `main#mainContent.main-content > div#userPublicView.view-section.active > nav.page-navigation > div.breadcrumb > span.bc-sep` | / |
| 18 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `div.about-page.search-page > div.container > nav.page-navigation > div.breadcrumb > span.bc-sep` | / |
| 12 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `main#mainContent.main-content > div#qaComposeView.view-section.active > nav.page-navigation > div.breadcrumb > span.bc-sep` | / |
| 6 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `main#mainContent.main-content > div#announcementsView.view-section.active > nav.page-navigation > div.breadcrumb > span.bc-sep` | / |
| 6 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `main#mainContent.main-content > div#leaderboardView.view-section.active > nav.page-navigation > div.breadcrumb > span.bc-sep` | / |
| 6 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `main#mainContent.main-content > div#qaView.view-section.active > nav.page-navigation > div.breadcrumb > span.bc-sep` | / |
| 6 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `main#mainContent.main-content > div#rankingsView.view-section.active > nav.page-navigation > div.breadcrumb > span.bc-sep` | / |
| 6 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `main#mainContent.main-content > div#recentAllView.view-section.active > nav.page-navigation > div.breadcrumb > span.bc-sep` | / |
| 6 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `main#mainContent.main-content > div#myDownloadsView.view-section.active > nav.page-navigation > div.breadcrumb > span.bc-sep` | / |
| 6 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `main#mainContent.main-content > div#myFavoritesView.view-section.active > nav.page-navigation > div.breadcrumb > span.bc-sep` | / |
| 6 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `main#mainContent.main-content > div#newCourseView.view-section.active > nav.page-navigation > div#ncBreadcrumb.breadcrumb > span.bc-sep` | / |
| 6 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `main#mainContent.main-content > div#notifView.view-section.active > nav.page-navigation > div.breadcrumb > span.bc-sep` | / |
| 6 | 1.4 | `oklch(0.86 0.012 65)` / `247,245,241` | 11.2 | `main#mainContent.main-content > div#uploadView.view-section.active > nav.page-navigation > div#uploadBreadcrumb.breadcrumb > span.bc-sep` | / |
| 6 | 1.4 | `oklch(0.86 0.012 65)` / `248,244,242` | 11.2 | `main#mainContent.main-content > div#myUploadsView.view-section.active > nav.page-navigation > div#muBreadcrumb.breadcrumb > span.bc-sep` | / |
| 8 | 1.49 | `oklch(0.36 0.018 250)` / `27,33,40` | 11 | `div#compactRecentList.h8-rank-list > article.h8-rank-row.compact-rank-row > div > small > span.h8-meta-sep` | · |
| 4 | 1.49 | `oklch(0.36 0.018 250)` / `27,33,40` | 11.2 | `div#compactDiscoveryList.compact-discovery-list > button.compact-discovery-item > span.compact-discovery-info > small > span.h8-meta-sep` | · |
| 3 | 2.2 | `rgb(255, 255, 255)` / `229,161,75` | 14.4 | `div#newCourseView.view-section.active > div.container > div.nc-card > div.nc-seg > button.nc-seg-btn.active` | 通识课 |
| 25 | 2.4 | `oklch(0.45 0.01 55)` / `18,24,29` | 10.56 | `div#myUploadsView.view-section.active > div.container > div#myUploadsPageList.pc-list > div.pc-item > span.pc-glyph.pc-glyph-other` | TXT |
| 15 | 2.4 | `oklch(0.45 0.01 55)` / `18,24,29` | 10.56 | `div#userPublicContent > div#userPublicActivityContent > div.pc-list.user-public-files > div.pc-item > span.pc-glyph.pc-glyph-other` | TXT |
| 3 | 2.4 | `oklch(0.45 0.01 55)` / `18,24,29` | 10.56 | `div#myDownloadsView.view-section.active > div.container > div#myDownloadsPageList.pc-list > div.pc-item > span.pc-glyph.pc-glyph-other` | TXT |
| 6 | 2.41 | `oklch(0.52 0.13 45 / 0.55)` / `255,255,255` | 21.6 | `div.container > div.nc-card > div#ncGeneralPane.nc-pane > div.nc-step > span.nc-step-no` | 01 |
| 10 | 2.46 | `rgb(255, 255, 255)` / `103,170,237` | 13.6 | `div.container > div#explorerContent.explorer-content > div.file-area-main > div.mf-head > button.mf-upload-btn` | ＋ 上传资料 |
| 3 | 2.46 | `rgb(255, 255, 255)` / `103,170,237` | 13.6 | `body.home-layout-compact.footer-pushed > div.ap-confirm-overlay > div.ap-confirm-dialog > div.ap-confirm-actions > button.admin-btn.admin-btn-primary.ap-confirm-submit` | 确认 |
| 3 | 2.46 | `rgb(255, 255, 255)` / `103,170,237` | 13.6 | `div.admin-panel > div#adminContent > div#adminUserSectionContent.admin-user-section-content > div.admin-search-box > button` | 搜索 |

Contrast unknown because background image/gradient/backdrop filter was present: 3746 element observations; distinct paths: 135.

## Focus visibility: no measured change

Focused elements pressed: 12024 observations across pages.

| count | selector path | label | combos |
|---|---|---|---|
| 228 | `header#siteHeader.site-header > div.header-inner > div.search-hero-wrap > div.search-box > input` | 搜索课程、资料或课程代码 | 228 combos; first: admin-manage-deletions|1280|dark; admin-manage-deletions|390|dark; admin-manage-deletions|768|dark |
| 30 | `div.modal-card > form#loginForm > div.mf-group > div.mf-pwd-wrap > input#loginPassword.mf-input.mf-pwd-input` | 输入密码 | 30 combos; first: guest-login-modal|1280|dark; guest-login-modal|1280|warm; guest-login-modal|390|dark |
| 18 | `div.admin-panel > div#adminContent > form.ap-toolbar > label > input.ap-query` |  | 18 combos; first: admin-manage-placeholders|1280|dark; admin-manage-placeholders|1280|warm; admin-manage-placeholders|390|dark |
| 18 | `div.about-page > div.container > div.profile-public-card > div.ppc-field > input#pubContactEmail` | 不填写则视为不可见 | 18 combos; first: emoji-profile|1280|dark; emoji-profile|1280|warm; emoji-profile|390|dark |
| 18 | `div.about-page > div.container > div.profile-public-card > div.ppc-field > input#pubContactWay` | 不填写则视为不可见 | 18 combos; first: emoji-profile|1280|dark; emoji-profile|1280|warm; emoji-profile|390|dark |
| 18 | `div.about-page > div.container > div.profile-public-card > div.ppc-field > textarea#pubBio` | frontend audit synthetic profile for emoji | 18 combos; first: emoji-profile|1280|dark; emoji-profile|1280|warm; emoji-profile|390|dark |
| 12 | `div.gqr-admin-body > form.gqr-admin-form > div.gqr-field > div.gqr-date-row > input` | 二维码有效期 | 12 combos; first: admin-manage-overview|1280|dark; admin-manage-overview|1280|warm; admin-manage-overview|390|dark |
| 6 | `div#registerModal.modal-overlay > div.modal-card > form#registerForm > div.mf-group > input#regNickname.mf-input` | 如：木铎新生 | 6 combos; first: guest-register|1280|dark; guest-register|1280|warm; guest-register|390|dark |
| 6 | `div.modal-card > form#registerForm > div.mf-group > div.mf-pwd-wrap > input#regPassword.mf-input.mf-pwd-input` | 设置你的登录密码 | 6 combos; first: guest-register|1280|dark; guest-register|1280|warm; guest-register|390|dark |
| 6 | `div.modal-card > form#registerForm > div.mf-group > div.mf-pwd-wrap > input#regPasswordConfirm.mf-input.mf-pwd-input` | 再次输入密码 | 6 combos; first: guest-register|1280|dark; guest-register|1280|warm; guest-register|390|dark |
| 6 | `div.tutorial-root > div.tutorial-body > div.tutorial-catalog > div.tutorial-groups > button.tutorial-group-card` | 找到合适的资料，6 个操作，约 1 分钟，已看 0 / 6 | 6 combos; first: guest-tutorial|1280|dark; guest-tutorial|1280|warm; guest-tutorial|390|dark |
| 6 | `main#mainContent.main-content > div#navDrawer.nav-drawer-overlay > nav.nav-drawer > div.notif-drawer-header > button.notif-drawer-close` | 关闭导航菜单 | 6 combos; first: mobile-nav-burger|1280|dark; mobile-nav-burger|1280|warm; mobile-nav-burger|390|dark |
| 6 | `div#notifDrawer.notif-drawer-overlay > div.notif-drawer > div#drawerAppearance > div.notif-drawer-header > button.notif-nav-back` | ← 返回 | 6 combos; first: user-appearance|1280|dark; user-appearance|1280|warm; user-appearance|390|dark |
| 6 | `div.container > div.nc-card > div#ncGeneralPane.nc-pane > div.mf-group > input#ncGeneralName.mf-input` | 如：学术英语写作 | 6 combos; first: user-new-course|1280|dark; user-new-course|1280|warm; user-new-course|390|dark |
| 6 | `div.container > div.nc-card > div#ncGeneralPane.nc-pane > div.mf-group > input#ncGeneralCode.mf-input` | 如：GEN02201 | 6 combos; first: user-new-course|1280|dark; user-new-course|1280|warm; user-new-course|390|dark |
| 6 | `div.nc-card > div#ncGeneralPane.nc-pane > div.nc-upload > div.mf-group > input#ncGTitle.mf-input` | 留空则自动使用文件名 | 6 combos; first: user-new-course|1280|dark; user-new-course|1280|warm; user-new-course|390|dark |
| 6 | `div.nc-card > div#ncGeneralPane.nc-pane > div.nc-upload > div.mf-group > input#ncGTeacher.mf-input` | 如：张老师 | 6 combos; first: user-new-course|1280|dark; user-new-course|1280|warm; user-new-course|390|dark |
| 6 | `div.nc-card > div#ncGeneralPane.nc-pane > div.nc-upload > div.mf-group > textarea#ncGDesc.mf-input.mf-textarea` | 简述资料内容... | 6 combos; first: user-new-course|1280|dark; user-new-course|1280|warm; user-new-course|390|dark |
| 6 | `div#qaComposeContent > div.qa-compose-page > div.qa-compose-card > div.mf-group > input#qcTitle.mf-input` | 例如：新生报到需要准备哪些材料？ | 6 combos; first: user-qa-compose|1280|dark; user-qa-compose|1280|warm; user-qa-compose|390|dark |
| 3 | `div.admin-panel > div#adminContent > div#adminUserSectionContent.admin-user-section-content > div.admin-search-box > input#adminUserSearch` | 搜索昵称 / 邮箱… | admin-manage-users-users|1280|dark; admin-manage-users-users|390|dark; admin-manage-users-users|768|dark |

## Component signatures

Distinct computed-style signatures observed per component class. Counts are element observations.


### button

| count | class examples | font | height | padding | radius | transition | example route |
|---|---|---|---|---|---|---|---|
| 328 | `admin-tab` | 15.2px / 400 | 64 | `10px 22px` | `0px` | `0.2s, 0.2s` | admin-custom-confirm|1280|dark |
| 328 | `admin-tab` | 15.2px / 400 | 64 | `10px 22px` | `0px` | `0.2s, 0.2s` | admin-custom-confirm|1280|warm |
| 328 | `admin-tab` | 15.2px / 400 | 127 | `10px 22px` | `0px` | `0.2s, 0.2s` | admin-custom-confirm|768|dark |
| 328 | `admin-tab` | 15.2px / 400 | 127 | `10px 22px` | `0px` | `0.2s, 0.2s` | admin-custom-confirm|768|warm |
| 251 | `admin-btn.admin-btn-sm.admin-btn-primary` | 12px / 500 | 23 | `2px 8px` | `6px` | `0.12s, 0.12s, 0.12s, 0.1` | admin-custom-confirm|1280|dark |
| 251 | `admin-btn.admin-btn-sm.admin-btn-primary` | 12px / 500 | 23 | `2px 8px` | `6px` | `0.12s, 0.12s, 0.12s, 0.1` | admin-custom-confirm|1280|warm |
| 206 | `pc-seg-btn` | 13.12px / 500 | 30 | `6px 14px` | `6px` | `0.15s, 0.15s` | admin-manage-pending-course|1280|dark |
| 206 | `pc-seg-btn` | 13.12px / 500 | 30 | `6px 14px` | `6px` | `0.15s, 0.15s` | admin-manage-pending-course|1280|warm |
| 180 | `header#siteHeader.site-header > div.header-inner >` | 13.6px / 400 | 34 | `0px` | `50%` | `0.18s, 0.18s` | admin-custom-confirm|1280|dark |
| 180 | `header#siteHeader.site-header > div.header-inner >` | 13.6px / 400 | 34 | `0px` | `50%` | `0.18s, 0.18s` | admin-custom-confirm|1280|warm |
| 179 | `hl-burger` | 13.3333px / 400 | 64 | `0px` | `0px` | `0s` | admin-custom-confirm|390|dark |
| 179 | `hl-burger` | 13.3333px / 400 | 64 | `0px` | `0px` | `0s` | admin-custom-confirm|390|warm |
| 151 | `admin-tab` | 13.12px / 400 | 36 | `8px 14px` | `0px` | `0.2s, 0.2s` | admin-custom-confirm|390|dark |
| 151 | `admin-tab` | 13.12px / 400 | 36 | `8px 14px` | `0px` | `0.2s, 0.2s` | admin-custom-confirm|390|warm |
| 132 | `user-avatar-trigger` | 13.3333px / 400 | 32 | `0px` | `50%` | `0.18s` | admin-custom-confirm|390|dark |
| 132 | `user-avatar-trigger` | 13.3333px / 400 | 32 | `0px` | `50%` | `0.18s` | admin-custom-confirm|390|warm |
| 104 | `div.h8-notices.compact-announcement-block > div#co` | 13.3333px / 400 | 10 | `0px` | `0px` | `0s` | guest-file-pdf|1280|dark |
| 104 | `div.h8-notices.compact-announcement-block > div#co` | 13.3333px / 400 | 10 | `0px` | `0px` | `0s` | guest-file-pdf|1280|warm |
| 96 | `icon-btn.bookmark.compact-material-favorite` | 13.3333px / 400 | 44 | `0px` | `0px` | `0.16s, 0.16s` | guest-file-pdf|1280|dark |
| 96 | `icon-btn.bookmark.compact-material-favorite` | 13.3333px / 400 | 44 | `0px` | `0px` | `0.16s, 0.16s` | guest-file-pdf|1280|warm |
| 90 | `header#siteHeader.site-header > div.header-inner >` | 12.8px / 400 | 30 | `0px` | `50%` | `0.18s, 0.18s` | admin-custom-confirm|390|dark |
| 90 | `header#siteHeader.site-header > div.header-inner >` | 12.8px / 400 | 30 | `0px` | `50%` | `0.18s, 0.18s` | admin-custom-confirm|390|warm |
| 72 | `guest-appearance-trigger` | 11.84px / 400 | 34 | `0px 10px` | `999px` | `0s` | guest-about|1280|dark |
| 72 | `guest-appearance-trigger` | 11.84px / 400 | 34 | `0px 10px` | `999px` | `0s` | guest-about|1280|warm |
| 66 | `user-avatar-trigger` | 13.3333px / 400 | 36 | `0px` | `50%` | `0.18s` | admin-custom-confirm|1280|dark |
| 66 | `user-avatar-trigger` | 13.3333px / 400 | 36 | `0px` | `50%` | `0.18s` | admin-custom-confirm|1280|warm |
| 54 | `pc-seg-btn` | 13.12px / 500 | 30 | `6px 11px` | `6px` | `0.15s, 0.15s` | admin-manage-users-identity|1280|dark |
| 54 | `pc-seg-btn` | 13.12px / 500 | 30 | `6px 11px` | `6px` | `0.15s, 0.15s` | admin-manage-users-identity|1280|warm |
| 53 | `pc-seg-btn.active` | 13.12px / 600 | 30 | `6px 14px` | `6px` | `0.15s, 0.15s` | admin-manage-pending-course|1280|dark |
| 53 | `pc-seg-btn.active` | 13.12px / 600 | 30 | `6px 14px` | `6px` | `0.15s, 0.15s` | admin-manage-pending-course|1280|warm |

### dialog-overlay

| count | class examples | font | height | padding | radius | transition | example route |
|---|---|---|---|---|---|---|---|
| 18 | `modal-close` | 16.8px / 400 | 44 | `0px` | `50%` | `0.12s, 0.12s, 0.12s` | guest-login-modal|1280|dark |
| 18 | `modal-title` | 20.8px / 700 | 33.3 | `0px 36px 0px 0px` | `0px` | `0s` | guest-login-modal|1280|dark |
| 18 | `modal-close` | 16.8px / 400 | 44 | `0px` | `50%` | `0.12s, 0.12s, 0.12s` | guest-login-modal|1280|warm |
| 18 | `modal-title` | 20.8px / 700 | 33.3 | `0px 36px 0px 0px` | `0px` | `0s` | guest-login-modal|1280|warm |
| 15 | `modal-card` | 15px / 400 | 431.3 | `32px 48px` | `18px` | `0s` | guest-login-modal|1280|dark |
| 15 | `modal-card` | 15px / 400 | 431.3 | `32px 48px` | `18px` | `0s` | guest-login-modal|1280|warm |
| 9 | `notif-drawer-close` | 19.2px / 400 | 27.2 | `4px` | `0px` | `0.12s, 0.12s, 0.12s` | mobile-nav-burger|1280|dark |
| 9 | `notif-drawer-close` | 19.2px / 400 | 27.2 | `4px` | `0px` | `0.12s, 0.12s, 0.12s` | mobile-nav-burger|1280|warm |
| 6 | `modal-overlay` | 15px / 400 | 800 | `20px` | `0px` | `0s` | guest-login-modal|1280|dark |
| 6 | `modal-overlay` | 15px / 400 | 800 | `20px` | `0px` | `0s` | guest-login-modal|1280|warm |
| 6 | `modal-overlay` | 15px / 400 | 844 | `20px` | `0px` | `0s` | guest-login-modal|390|dark |
| 6 | `modal-overlay` | 15px / 400 | 844 | `20px` | `0px` | `0s` | guest-login-modal|390|warm |
| 6 | `modal-overlay` | 15px / 400 | 1024 | `20px` | `0px` | `0s` | guest-login-modal|768|dark |
| 6 | `modal-overlay` | 15px / 400 | 1024 | `20px` | `0px` | `0s` | guest-login-modal|768|warm |
| 6 | `notif-drawer-header` | 15px / 400 | 69.1 | `20px 32px` | `0px` | `0s` | user-appearance|1280|dark |
| 6 | `notif-drawer-header` | 15px / 400 | 69.1 | `20px 32px` | `0px` | `0s` | user-appearance|1280|warm |
| 3 | `ap-confirm-dialog` | 15px / 400 | 169.1 | `24px` | `6px` | `0s` | admin-custom-confirm|1280|dark |
| 3 | `ap-confirm-dialog` | 15px / 400 | 169.1 | `24px` | `6px` | `0s` | admin-custom-confirm|1280|warm |
| 3 | `notif-drawer-header` | 15px / 400 | 68.2 | `20px 32px` | `0px` | `0s` | mobile-nav-burger|1280|dark |
| 3 | `notif-drawer-header` | 15px / 400 | 68.2 | `20px 32px` | `0px` | `0s` | mobile-nav-burger|1280|warm |
| 3 | `notif-drawer-actions` | 15px / 400 | 57 | `12px 32px` | `0px` | `0s` | user-notification-drawer|1280|dark |
| 3 | `notif-drawer-actions` | 15px / 400 | 57 | `12px 32px` | `0px` | `0s` | user-notification-drawer|1280|warm |
| 2 | `tutorial-dialog` | 15px / 400 | 532 | `0px` | `24px` | `0s` | guest-tutorial|1280|dark |
| 2 | `tutorial-dialog` | 15px / 400 | 532 | `0px` | `24px` | `0s` | guest-tutorial|1280|warm |
| 2 | `notif-drawer-overlay` | 15px / 400 | 800 | `0px` | `0px` | `0s` | user-appearance|1280|dark |
| 2 | `notif-drawer` | 15px / 400 | 800 | `0px` | `18px 0px 0px 18px` | `0s` | user-appearance|1280|dark |
| 2 | `notif-drawer-overlay` | 15px / 400 | 800 | `0px` | `0px` | `0s` | user-appearance|1280|warm |
| 2 | `notif-drawer` | 15px / 400 | 800 | `0px` | `18px 0px 0px 18px` | `0s` | user-appearance|1280|warm |
| 2 | `notif-drawer-overlay` | 15px / 400 | 844 | `0px` | `0px` | `0s` | user-appearance|390|dark |
| 2 | `notif-drawer` | 15px / 400 | 844 | `0px` | `18px 0px 0px 18px` | `0s` | user-appearance|390|dark |

### empty-state

| count | class examples | font | height | padding | radius | transition | example route |
|---|---|---|---|---|---|---|---|
| 36 | `admin-empty` | 14.4px / 400 | 119 | `48px 20px` | `0px` | `0s` | admin-manage-deletions|1280|dark |
| 36 | `admin-empty` | 14.4px / 400 | 119 | `48px 20px` | `0px` | `0s` | admin-manage-deletions|1280|warm |
| 12 | `ap-empty` | 12.8px / 400 | 20.5 | `0px` | `0px` | `0s` | admin-custom-confirm|1280|dark |
| 12 | `ap-empty` | 12.8px / 400 | 20.5 | `0px` | `0px` | `0s` | admin-custom-confirm|1280|warm |
| 9 | `sr-empty-title` | 16px / 400 | 25.6 | `0px` | `0px` | `0s` | guest-search-empty|1280|dark |
| 9 | `sr-empty-desc` | 13px / 400 | 20.8 | `0px` | `0px` | `0s` | guest-search-empty|1280|dark |
| 9 | `sr-empty-title` | 16px / 400 | 25.6 | `0px` | `0px` | `0s` | guest-search-empty|1280|warm |
| 9 | `sr-empty-desc` | 13px / 400 | 20.8 | `0px` | `0px` | `0s` | guest-search-empty|1280|warm |
| 6 | `gqr-status-badge.gqr-status-empty` | 11.52px / 600 | 24.4 | `2px 9px` | `999px` | `0s` | admin-manage-overview|1280|dark |
| 6 | `gqr-status-badge.gqr-status-empty` | 11.52px / 600 | 24.4 | `2px 9px` | `999px` | `0s` | admin-manage-overview|1280|warm |
| 6 | `pc-empty` | 15px / 400 | 216.8 | `56px 20px 48px` | `0px` | `0s` | emoji-user-public|1280|dark |
| 6 | `pc-empty-crate` | 15px / 400 | 44 | `0px` | `0px` | `0s` | emoji-user-public|1280|dark |
| 6 | `pc-empty-title` | 14.72px / 600 | 23.5 | `0px` | `0px` | `0s` | emoji-user-public|1280|dark |
| 6 | `pc-empty-hint` | 12.48px / 400 | 21.2 | `0px` | `0px` | `0s` | emoji-user-public|1280|dark |
| 6 | `pc-empty` | 15px / 400 | 216.8 | `56px 20px 48px` | `0px` | `0s` | emoji-user-public|1280|warm |
| 6 | `pc-empty-crate` | 15px / 400 | 44 | `0px` | `0px` | `0s` | emoji-user-public|1280|warm |
| 6 | `pc-empty-title` | 14.72px / 600 | 23.5 | `0px` | `0px` | `0s` | emoji-user-public|1280|warm |
| 6 | `pc-empty-hint` | 12.48px / 400 | 21.2 | `0px` | `0px` | `0s` | emoji-user-public|1280|warm |
| 4 | `qa-answers-empty` | 14px / 400 | 71.4 | `24px 32px` | `0px` | `0s` | guest-qa-long|1280|dark |
| 4 | `qa-answers-empty` | 14px / 400 | 71.4 | `24px 32px` | `0px` | `0s` | guest-qa-long|1280|warm |
| 3 | `sr-empty.sr-empty--auth` | 15px / 400 | 272.4 | `56px 20px` | `0px` | `0s` | guest-search-empty|1280|dark |
| 3 | `sr-empty-icon` | 15px / 400 | 48 | `0px` | `0px` | `0s` | guest-search-empty|1280|dark |
| 3 | `sr-empty.sr-empty--auth` | 15px / 400 | 272.4 | `56px 20px` | `0px` | `0s` | guest-search-empty|1280|warm |
| 3 | `sr-empty-icon` | 15px / 400 | 48 | `0px` | `0px` | `0s` | guest-search-empty|1280|warm |
| 3 | `sr-empty.sr-empty--auth` | 15px / 400 | 368.4 | `56px 20px` | `0px` | `0s` | guest-search-empty|390|dark |
| 3 | `sr-empty-icon` | 15px / 400 | 144 | `0px` | `0px` | `0s` | guest-search-empty|390|dark |
| 3 | `sr-empty.sr-empty--auth` | 15px / 400 | 368.4 | `56px 20px` | `0px` | `0s` | guest-search-empty|390|warm |
| 3 | `sr-empty-icon` | 15px / 400 | 144 | `0px` | `0px` | `0s` | guest-search-empty|390|warm |
| 3 | `sr-empty.sr-empty--auth` | 15px / 400 | 296.4 | `56px 20px` | `0px` | `0s` | guest-search-empty|768|dark |
| 3 | `sr-empty-icon` | 15px / 400 | 72 | `0px` | `0px` | `0s` | guest-search-empty|768|dark |

### list-row-item

| count | class examples | font | height | padding | radius | transition | example route |
|---|---|---|---|---|---|---|---|
| 43 | `pc-item-meta` | 11.52px / 400 | 18.4 | `0px` | `0px` | `0s` | guest-user-public|1280|dark |
| 43 | `pc-item-meta` | 11.52px / 400 | 18.4 | `0px` | `0px` | `0s` | guest-user-public|1280|warm |
| 39 | `pc-item-side` | 11.84px / 400 | 18.9 | `0px` | `0px` | `0s` | guest-user-public|1280|dark |
| 39 | `pc-item-side` | 11.84px / 400 | 18.9 | `0px` | `0px` | `0s` | guest-user-public|1280|warm |
| 37 | `pc-item-body` | 15px / 400 | 43.9 | `0px` | `0px` | `0s` | guest-user-public|1280|dark |
| 37 | `pc-item-title` | 15.52px / 600 | 22.5 | `0px` | `0px` | `0s` | guest-user-public|1280|dark |
| 37 | `pc-item-body` | 15px / 400 | 43.9 | `0px` | `0px` | `0s` | guest-user-public|1280|warm |
| 37 | `pc-item-title` | 15.52px / 600 | 22.5 | `0px` | `0px` | `0s` | guest-user-public|1280|warm |
| 34 | `pc-item` | 15px / 400 | 72.9 | `14px 16px` | `0px` | `0.15s` | guest-user-public|1280|dark |
| 34 | `pc-item` | 15px / 400 | 72.9 | `14px 16px` | `0px` | `0.15s` | guest-user-public|1280|warm |
| 33 | `mf-row` | 15px / 400 | 69 | `12px` | `0px` | `0s` | guest-course-direct|390|dark |
| 33 | `mf-row` | 15px / 400 | 69 | `12px` | `0px` | `0s` | guest-course-direct|390|warm |
| 26 | `rankings-item` | 15px / 400 | 85.7 | `20px 32px` | `12px` | `0.15s` | guest-rankings|1280|dark |
| 26 | `rankings-item` | 15px / 400 | 85.7 | `20px 32px` | `12px` | `0.15s` | guest-rankings|1280|warm |
| 24 | `profile-row` | 15px / 400 | 42.6 | `8px 0px` | `0px` | `0s` | emoji-profile|1280|dark |
| 24 | `profile-row` | 15px / 400 | 42.6 | `8px 0px` | `0px` | `0s` | emoji-profile|1280|warm |
| 21 | `up-meta-item` | 12.48px / 400 | 20 | `0px` | `0px` | `0s` | emoji-user-public|1280|dark |
| 21 | `up-meta-item` | 12.48px / 400 | 20 | `0px` | `0px` | `0s` | emoji-user-public|1280|warm |
| 18 | `explorer-plaza-link.browse-mode-link` | 13px / 400 | 34 | `6px 10px` | `8px` | `0s` | guest-course|1280|dark |
| 18 | `explorer-plaza-link.browse-mode-link` | 13px / 400 | 34 | `6px 10px` | `8px` | `0s` | guest-course|1280|warm |
| 15 | `page-navigation.explorer-top-row` | 15px / 400 | 80 | `24px 32px 16px` | `0px` | `0s` | guest-course-direct|1280|dark |
| 15 | `page-navigation.explorer-top-row` | 15px / 400 | 80 | `24px 32px 16px` | `0px` | `0s` | guest-course-direct|1280|warm |
| 15 | `tutorial-group-arrow` | 15px / 400 | 24 | `0px` | `0px` | `0s` | guest-tutorial|1280|dark |
| 15 | `tutorial-group-arrow` | 15px / 400 | 24 | `0px` | `0px` | `0s` | guest-tutorial|1280|warm |
| 15 | `up-row-arrow` | 11.84px / 400 | 16 | `0px` | `0px` | `0s` | guest-user-public|1280|dark |
| 15 | `up-row-arrow` | 11.84px / 400 | 16 | `0px` | `0px` | `0s` | guest-user-public|1280|warm |
| 15 | `dm-item` | 14.08px / 400 | 46.5 | `12px` | `6px` | `0.15s, 0.15s, 0.15s, 0.1` | mobile-nav-burger|1280|dark |
| 15 | `dm-item` | 14.08px / 400 | 46.5 | `12px` | `6px` | `0.15s, 0.15s, 0.15s, 0.1` | mobile-nav-burger|1280|warm |
| 12 | `h8-rank-row.compact-rank-row` | 15px / 400 | 67.6 | `10px 0px` | `0px` | `0.16s` | master-home|1280|dark |
| 12 | `h8-rank-row.compact-rank-row` | 15px / 400 | 67.6 | `10px 0px` | `0px` | `0.16s` | master-home|1280|warm |

### title-header

| count | class examples | font | height | padding | radius | transition | example route |
|---|---|---|---|---|---|---|---|
| 270 | `site-header` | 15px / 400 | 65 | `0px` | `0px` | `0.2s` | admin-custom-confirm|1280|dark |
| 270 | `header-inner` | 15px / 400 | 64 | `0px` | `0px` | `0s` | admin-custom-confirm|1280|dark |
| 270 | `site-header` | 15px / 400 | 65 | `0px` | `0px` | `0.2s` | admin-custom-confirm|1280|warm |
| 270 | `header-inner` | 15px / 400 | 64 | `0px` | `0px` | `0s` | admin-custom-confirm|1280|warm |
| 144 | `div.container.compact-home-container.home-eight > ` | 19px / 650 | 30.4 | `0px` | `0px` | `0s` | guest-file-pdf|1280|dark |
| 144 | `div.container.compact-home-container.home-eight > ` | 19px / 650 | 30.4 | `0px` | `0px` | `0s` | guest-file-pdf|1280|warm |
| 142 | `header-login` | 15px / 400 | 32 | `0px` | `0px` | `0s` | admin-custom-confirm|390|dark |
| 142 | `header-login` | 15px / 400 | 32 | `0px` | `0px` | `0s` | admin-custom-confirm|390|warm |
| 90 | `header-logo-area` | 15px / 400 | 30 | `0px 0px 0px 20px` | `0px` | `0s` | admin-custom-confirm|1280|dark |
| 90 | `header-login` | 15px / 400 | 36 | `0px 20px 0px 0px` | `0px` | `0s` | admin-custom-confirm|1280|dark |
| 90 | `header-logo-area` | 15px / 400 | 30 | `0px 0px 0px 20px` | `0px` | `0s` | admin-custom-confirm|1280|warm |
| 90 | `header-login` | 15px / 400 | 36 | `0px 20px 0px 0px` | `0px` | `0s` | admin-custom-confirm|1280|warm |
| 60 | `h8-card-title` | 17px / 600 | 28 | `0px` | `0px` | `0s` | guest-file-pdf|1280|dark |
| 60 | `h8-card-title` | 17px / 600 | 28 | `0px` | `0px` | `0s` | guest-file-pdf|1280|warm |
| 48 | `header-login` | 15px / 400 | 34 | `0px` | `0px` | `0s` | guest-about|390|dark |
| 48 | `header-login` | 15px / 400 | 34 | `0px` | `0px` | `0s` | guest-about|390|warm |
| 38 | `mf-title` | 14.72px / 600 | 22.1 | `0px` | `0px` | `0s` | guest-course-direct|390|dark |
| 38 | `mf-title` | 14.72px / 600 | 22.1 | `0px` | `0px` | `0s` | guest-course-direct|390|warm |
| 37 | `pc-item-title` | 15.52px / 600 | 22.5 | `0px` | `0px` | `0s` | guest-user-public|1280|dark |
| 37 | `pc-item-title` | 15.52px / 600 | 22.5 | `0px` | `0px` | `0s` | guest-user-public|1280|warm |
| 30 | `h8-card-title` | 18px / 600 | 28 | `0px` | `0px` | `0s` | guest-file-pdf|390|dark |
| 30 | `h8-card-title` | 18px / 600 | 28 | `0px` | `0px` | `0s` | guest-file-pdf|390|warm |
| 26 | `section#compactHomeLayout.home-compact-layout > di` | 30px / 650 | 40.5 | `0px` | `0px` | `0s` | guest-file-pdf|1280|dark |
| 26 | `section#compactHomeLayout.home-compact-layout > di` | 30px / 650 | 40.5 | `0px` | `0px` | `0s` | guest-file-pdf|1280|warm |
| 26 | `div.container.compact-home-container.home-eight > ` | 16px / 650 | 25.6 | `0px` | `0px` | `0s` | guest-file-pdf|390|dark |
| 26 | `div.container.compact-home-container.home-eight > ` | 16px / 650 | 25.6 | `0px` | `0px` | `0s` | guest-file-pdf|390|warm |
| 24 | `h8-card-title` | 17px / 600 | 52.7 | `0px` | `0px` | `0s` | guest-file-pdf|1280|dark |
| 24 | `h8-card-title` | 17px / 600 | 52.7 | `0px` | `0px` | `0s` | guest-file-pdf|1280|warm |
| 20 | `pc-title` | 16px / 600 | 25.6 | `0px` | `0px` | `0s` | admin-manage-pending-file|1280|dark |
| 20 | `pc-title` | 16px / 600 | 25.6 | `0px` | `0px` | `0s` | admin-manage-pending-file|1280|warm |

## Console and page errors

| count | message | combos |
|---|---|---|
| 12 | `Failed to load resource: the server responded with a status of 401 (Unauthorized)` | 12 combos; first: guest-file-pdf|1280|dark; guest-file-pdf|1280|warm; guest-file-pdf|390|dark |

## Failed same-origin requests (non-2xx or request failure)

| count | request | combos |
|---|---|---|
| 511 | `FAILED POST http://127.0.0.1:8765/api/monitoring/events/ net::ERR_ABORTED` | 511 combos; first: admin-custom-confirm|1280|dark; admin-custom-confirm|1280|warm; admin-custom-confirm|390|dark |
| 6 | `401 GET http://127.0.0.1:8765/api/files/2/` | 6 combos; first: guest-file-pdf|1280|dark; guest-file-pdf|1280|warm; guest-file-pdf|390|dark |
| 6 | `401 GET http://127.0.0.1:8765/api/files/1/` | 6 combos; first: guest-file-txt|1280|dark; guest-file-txt|1280|warm; guest-file-txt|390|dark |

## Icon usage per route (warm/1280 representative values; max across combos)

| route | inline svg | small img | emoji | symbolic glyphs | examples |
|---|---|---|---|---|---|
| admin-manage-history | 26 | 0 | 1 | 20 | © → ✓ |
| user-notification-drawer | 18 | 0 | 3 | 14 | ▶ ♥ © → ▶ ← ✕ ▾ ♥ |
| guest-tutorial | 17 | 0 | 3 | 13 | ▶ ♥ © → ▶ ♥ |
| guest-register | 13 | 0 | 3 | 10 | ▶ ♥ © → ▶ ♥ ✕ |
| user-appearance | 14 | 0 | 3 | 10 | ▶ ♥ © → ▶ ← ✕ ♥ |
| guest-login-modal | 12 | 0 | 3 | 9 | ▶ ♥ © → ▶ ♥ ✕ |
| mobile-nav-burger | 18 | 0 | 3 | 9 | ▶ ♥ © → ▶ ✕ ♥ |
| guest-file-pdf | 11 | 0 | 3 | 8 | ▶ ♥ © → ▶ ♥ |
| guest-file-txt | 11 | 0 | 3 | 8 | ▶ ♥ © → ▶ ♥ |
| guest-home | 11 | 0 | 3 | 8 | ▶ ♥ © → ▶ ♥ |
| master-home | 8 | 0 | 3 | 8 | ▶ ♥ © → ▶ ♥ |
| newbie-home-first-login | 12 | 0 | 3 | 8 | ▶ ♥ © → ▶ ♥ |
| mobile-nav-bottom | 12 | 0 | 3 | 8 | ▶ ♥ © → ▶ ♥ |
| user-home | 12 | 0 | 3 | 8 | ▶ ♥ © → ▶ ♥ |
| user-notifications | 12 | 0 | 1 | 6 | © → ▾ |
| admin-manage-users-health | 16 | 0 | 1 | 5 | © → ✓ |
| admin-manage-pending-file | 33 | 0 | 1 | 3 | © → ✓ |
| admin-manage-pending | 33 | 0 | 1 | 3 | © → ✓ |
| admin-manage-overview | 25 | 0 | 1 | 2 | © → |
| admin-manage-pending-course | 24 | 0 | 1 | 2 | © → ✓ |
| admin-manage | 25 | 0 | 1 | 2 | © → |
| guest-course-direct | 7 | 0 | 1 | 2 | © → ▾ |
| guest-course | 8 | 0 | 1 | 2 | © → ▾ |
| guest-qa-answers | 11 | 0 | 1 | 2 | © → ← |
| guest-qa-long | 6 | 0 | 1 | 2 | © → ← |
| guest-qa-zero | 6 | 0 | 1 | 2 | © → ← |
| guest-qa | 7 | 0 | 1 | 2 | © → ✕ |
| guest-search-empty | 6 | 0 | 1 | 2 | © → ✕ |
| guest-search-material | 6 | 0 | 1 | 2 | © → ✕ |
| guest-search | 6 | 0 | 1 | 2 | © → ✕ |

## Env notes

- contact sheets written: 3
- deep-link fallback: guest guest-file-pdf /file/2 rendered final path / in 6 observation(s) (1280/dark, 1280/warm, 390/dark, 390/warm, 768/dark, 768/warm)
- deep-link fallback: guest guest-file-txt /file/1 rendered final path / in 6 observation(s) (1280/dark, 1280/warm, 390/dark, 390/warm, 768/dark, 768/warm)
- login modal visible: guest guest-qa /qa included a visible login modal in 6 observation(s) (1280/dark, 1280/warm, 390/dark, 390/warm, 768/dark, 768/warm)
- login modal visible: guest guest-search /search?q=审计 included a visible login modal in 6 observation(s) (1280/dark, 1280/warm, 390/dark, 390/warm, 768/dark, 768/warm)
- login modal visible: guest guest-search-empty /search?q=zzzz-no-results included a visible login modal in 6 observation(s) (1280/dark, 1280/warm, 390/dark, 390/warm, 768/dark, 768/warm)
- login modal visible: guest guest-search-material /search?q=审计&type=material included a visible login modal in 6 observation(s) (1280/dark, 1280/warm, 390/dark, 390/warm, 768/dark, 768/warm)
- 511 failed-request entries were POST /api/monitoring/events/ net::ERR_ABORTED during rapid route-to-route navigation
