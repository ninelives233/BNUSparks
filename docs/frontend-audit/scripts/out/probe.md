# Phase-B behaviour probes

Generated: 2026-12-06 18:51:39

## P-B5 overlays

| overlay | opener | focus in | trap escapes | Esc closes | backdrop closes | focus return | back closes / URL+view | scroll lock | ARIA | status |
|---|---|---|---|---|---|---|---|---|---|---|
| login-modal | `#headerLogin a` | ✓ | ✗ | ✓ | ✗ | ✗ | ✓ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| register | `#loginModal a[onclick*=showRegister]` | ✓ | ✗ | ✓ | ✗ | ✗ | ✓ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| forgot-password | `#loginModal a[onclick*=showForgotPassword]` | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| upload-modal-course | `.fa-upload-btn` | ✓ | ✗ | ✓ | ✗ | ✗ | ✓ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| file-report-modal | `#fdRepBtn` | ✗ | ✓ (html > body.home-layout-compact > a) | ✓ | ✓ | ✗ | ✗ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| preview-modal-course | `.pv-link` | ✗ | ✓ (html > body.home-layout-compact.foo) | ✗ | ✓ | ✗ | ✓ / ✓ | ✓ | role=—; modal=—; name=no | probed |
| explorer-new-folder | `function:showNewFolderDialog` | ✓ | ✓ (html > body.home-layout-compact.foo) | ✗ | ✓ | ✗ | ✓ / ✗ | ✓ | role=—; modal=—; name=yes | probed |
| explorer-rename | — | — | — | — | — | — | — | — | — | unreachable: rename uses native window.prompt(), not a custom overlay |
| explorer-delete-folder | `function:_showDeleteDialog` | ✗ | ✓ (html > body.home-layout-compact.foo) | ✗ | ✓ | ✗ | ✓ / ✗ | ✓ | role=—; modal=—; name=yes | probed |
| batch-edit-dialog | `#batchEditBtn` | ✗ | ✓ (html > body.home-layout-compact.foo) | ✗ | ✗ | ✗ | ✓ / ✗ | ✓ | role=—; modal=—; name=yes | probed |
| mobile-course-filter-sheet | `#mobileFilterBtn` | ✓ | ✗ | ✓ | ✓ | ✗ | ✓ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| plaza-filter-sheet | `#plazaMobileFilter` | ✓ | ✗ | ✓ | ✓ | ✗ | ✓ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| nav-drawer | `#hlBurger` | ✓ | ✗ | ✓ | ✗ | ✗ | ✓ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| notification-drawer | `#headerLogin button[onclick*="toggleNotifDrawer"` | ✗ | ✓ (html > body.home-layout-compact > a) | ✗ | ✓ | ✗ | ✓ / ✓ | ✓ | role=—; modal=—; name=yes | probed |
| appearance-drawer | `#headerLogin button + .dm-item外观调整` | ✓ | ✗ | ✓ | ✓ | ✗ | ✓ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| change-password | `button[onclick*="showChangePwdOverlay"]` | ✗ | ✓ (html > body.home-layout-compact.foo) | ✗ | ✗ | ✗ | ✓ / ✗ | ✓ | role=—; modal=—; name=yes | probed |
| reupload-dialog | `.reupload-btn` | ✓ | ✗ | ✓ | ✗ | ✗ | ✓ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| qa-report-modal | `button[onclick*="openQaReportModal"]` | ✓ | ✗ | ✓ | ✓ | ✗ | ✗ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| qa-edit-history | `button[onclick*="showQaEditHistory"]` | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| qa-image-modal | `function:qa-image-modal` | ✗ | ✓ (html > body.home-layout-compact.foo) | ✓ | ✗ | ✗ | ✗ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| timetable-course-modal | `#ttAddCourseBtn` | ✗ | ✓ (html > body.home-layout-compact.foo) | ✗ | ✓ | ✗ | ✓ / ✗ | ✓ | role=dialog; modal=true; name=yes | probed |
| timetable-import-confirm | — | — | — | — | — | — | — | — | — | unreachable: requires an XLSX import parse result; no clickable synthetic-file import path is available in the seeded UI probe |
| admin-reject-dialog | `button[onclick*="showRejectDialog"]` | ✓ | ✓ (html > body.home-layout-compact.foo) | ✗ | ✓ | ✗ | ✓ / ✗ | ✓ | role=—; modal=—; name=yes | probed |
| admin-reassign-dialog | `button[onclick*="showReassignDialog"]` | ✗ | ✓ (html > body.home-layout-compact.foo) | ✗ | ✓ | ✗ | ✓ / ✗ | ✓ | role=—; modal=—; name=yes | probed |
| admin-restore-reason | `function:showRestoreReasonDialog` | ✗ | ✓ (html > body.home-layout-compact.foo) | ✗ | ✓ | ✗ | ✓ / ✗ | ✓ | role=—; modal=—; name=yes | probed |
| admin-custom-confirm | `function:adminPlaceholderConfirm` | ✓ | ✗ | ✓ | ✓ | ✗ | ✓ / ✗ | ✗ | role=dialog; modal=true; name=yes | probed |
| report-handle-dialog | `button[onclick*="openReportHandleDialog"]` | ✗ | ✓ (html > body.home-layout-compact.foo) | ✗ | ✓ | ✗ | ✓ / ✗ | ✓ | role=—; modal=—; name=yes | probed |
| upload-workspace-locate | `#upLocateIdleBtn` | ✓ | ✗ | ✓ | ✓ | ✗ | ✓ / ✗ | ✓ | role=dialog; modal=true; name=yes | probed |
| tutorial-overlay | `function:BnuTutorial.open` | ✓ | ✗ | ✓ | ✗ | ✗ | ✓ / ✓ | ✓ | role=dialog; modal=true; name=yes | probed |
| search-no-results-overlay | — | — | — | — | — | — | — | — | — | unreachable: no overlay found/specified for zero search results; the route renders an in-page empty state |

## P-B1 login-wall continuation

| scenario | before URL/view | wall | post-login URL/view | action resumed | dismissal |
|---|---|---|---|---|---|
| b1-course-download | `/explorer/%E4%B8%93%E4%B8%9A%E8%AF%BE/%E5%AE%A1%E8%AE%A1%E5%AD%A6%E9%99%A2/%E5%AE%A1%E8%AE%A1%E5%AD%A6%E4%B8%93%E4%B8%9A/%E5%AE%A1%E8%AE%A1%E5%AD%A6%E5%AF%BC%E8%AE%BA?course=AUDIT101` / `explorerView` | modal:loginModal | `/explorer/%E4%B8%93%E4%B8%9A%E8%AF%BE/%E5%AE%A1%E8%AE%A1%E5%AD%A6%E9%99%A2/%E5%AE%A1%E8%AE%A1%E5%AD%A6%E4%B8%93%E4%B8%9A/%E5%AE%A1%E8%AE%A1%E5%AD%A6%E5%AF%BC%E8%AE%BA?course=AUDIT101` / `explorerView` | ✗ |  |
| b1-file-deep-link | `/` / `homeView` | redirect | `/` / `homeView` | ✗ |  |
| b1-home-favorite | `/` / `homeView` | modal:loginModal | `/` / `homeView` | ✗ |  |
| b1-home-new-course | `/` / `homeView` | modal:loginModal | `/` / `homeView` | ✗ |  |
| b1-home-upload | `/` / `homeView` | modal:loginModal | `/` / `homeView` | ✗ |  |
| b1-qa-answer-report | `/qa/questions/1` / `qaView` | modal:loginModal | `/qa/questions/1` / `qaView` | ✗ |  |
| b1-qa-wall | `/qa` / `qaView` | modal:loginModal | `/qa` / `qaView` | ✓ | Esc→/qa:qaView/none-or-inline; close→/qa:qaView/none-or-inline |
| b1-qa-write-answer | `/qa/compose/answer/create/1` / `qaComposeView` | modal:loginModal | `/qa/compose/answer/create/1` / `qaComposeView` | ✓ |  |
| b1-search-wall | `/search?q=%E5%AE%A1%E8%AE%A1` / `searchView` | modal:loginModal | `/search?q=%E5%AE%A1%E8%AE%A1` / `searchView` | ✓ | Esc→/search?q=%E5%AE%A1%E8%AE%A1:searchView/none-or-inline; close→/search?q=%E5%AE%A1%E8%AE%A1:searchView/none-or-inline |

## P-B4 slow / error / offline

| view | vp/theme | slow@600ms | error result | offline feedback |
|---|---|---|---|---|
| course | 1280/warm | 正在读取最新公告… | 暂无资料，欢迎上传; 暂无资料 | content/no explicit error marker |
| file | 1280/warm | 加载中… | 公告暂时无法读取。 重试 | content/no explicit error marker; dialog: 操作失败：Failed to fetch |
| home | 1280/warm | 正在读取最新公告… | 公告暂时无法读取。 重试 | content/no explicit error marker; dialog: 上传页面加载失败，请刷新重试。 |
| manage | 1280/warm | 正在读取最新公告… | 加载失败：probe; 加载失败 | 管理模块加载失败，请刷新重试。; 加载失败 |
| notifications | 1280/warm | 正在读取最新公告… | 加载失败 | content/no explicit error marker |
| plaza | 1280/warm | 正在读取最新公告… | 资料加载失败：probe 重试; 加载失败：probe | content/no explicit error marker |
| qa | 1280/warm | 正在读取最新公告… | 加载失败 网络似乎不太顺畅 重试; 加载失败 | content/no explicit error marker |
| qa-question | 1280/warm | 正在读取最新公告… | 加载失败 网络似乎不太顺畅 重试; 加载失败 | 教程暂时没加载出来，可以重试，或先看文字使用说明。 重试文字使用说明关闭 |
| search | 1280/warm | 正在读取最新公告… | 加载失败 | 暂无资料 |
| uploads | 1280/warm | 正在读取最新公告… | 加载失败 请检查网络后重试。; 加载失败 | content/no explicit error marker |
| course | 390/dark | 正在读取最新公告… | 暂无资料，欢迎上传; 暂无资料 | content/no explicit error marker |
| file | 390/dark | 加载中… | 公告暂时无法读取。 重试 | content/no explicit error marker; dialog: 操作失败：Failed to fetch |
| home | 390/dark | 正在读取最新公告… | 公告暂时无法读取。 重试 | content/no explicit error marker; dialog: 上传页面加载失败，请刷新重试。 |
| manage | 390/dark | 正在读取最新公告… | 加载失败：probe; 加载失败 | 管理模块加载失败，请刷新重试。; 加载失败 |
| notifications | 390/dark | 正在读取最新公告… | 加载失败 | content/no explicit error marker |
| plaza | 390/dark | 正在读取最新公告… | 资料加载失败：probe 重试; 加载失败：probe | content/no explicit error marker |
| qa | 390/dark | 正在读取最新公告… | 加载失败 网络似乎不太顺畅 重试; 加载失败 | content/no explicit error marker |
| qa-question | 390/dark | 正在读取最新公告… | 加载失败 网络似乎不太顺畅 重试; 加载失败 | 教程暂时没加载出来，可以重试，或先看文字使用说明。 重试文字使用说明关闭 |
| search | 390/dark | 正在读取最新公告… | 加载失败 | 暂无资料 |
| uploads | 390/dark | 正在读取最新公告… | 加载失败 请检查网络后重试。; 加载失败 | content/no explicit error marker |

## Raw files

`docs/frontend-audit/scripts/out/probe/`
