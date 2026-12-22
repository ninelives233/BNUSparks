// ── 未登录权限收紧（v=164）────────────────────────────
// 未登录用户仅能观看网站外壳：tab 栏 / 登录按钮与认证弹窗 / 移动底栏 / Footer 备案外链 /
// Logo / 首页卡片（教程·公告·关于）与「更多 →」直达可点；其余任何点击都唤起登录弹窗。
// 登录用户（currentUser 非空）完全不受影响。capture 阶段拦截，优先于各视图的冒泡 handler。
document.addEventListener('click', function(e) {
  if (currentUser) return;
  var authWallOpen = ['loginModal', 'registerModal', 'zhuhaiSiteModal', 'forgotPwdModal', 'resetPwdModal'].some(function(id) {
    var el = document.getElementById(id);
    return el && el.style.display === 'flex';
  });
  if (authWallOpen) return; // 认证门禁墙已开：不重复拦截其交互
  var t = e.target;
  if (t.closest('.side-nav a, .login-btn, '
      + '#loginModal, #registerModal, #zhuhaiSiteModal, #forgotPwdModal, #resetPwdModal, .site-footer a, '
      + '.header-logo-area, .hl-burger, #navDrawer, .home-nav-card, .hc-more, #qaView, #plazaView, .plaza-overlay, .plaza-switch-bar, .explorer-plaza-link, #courseNavBar, #mobileBottomNav, #otherView, #notifDrawer, .appearance-panel, '
      + '.guest-tutorial, .guest-tabs button, [data-guest-course], #guestCatalogStack, .campus-more-overlay, #compactTopPanel, .guest-appearance-trigger, .compact-campus-link, .compact-campus-more, .compact-announcement-link, '
      + '.compact-recommend-more, .recommendations-page, .h8-carousel, .h8-carousel-ticks button, '
      + '.tutorial-overlay, .tutorial-dialog, .announcement-popup-overlay')) return; // v324：教程浮窗内部交互（暂停/翻页/关闭）不触发登录；去试试的权限由动作路由处理
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
  showLoginModal();
}, true);

// ── Header scroll shadow ──
var header = document.getElementById('siteHeader');
var ticking = false;
window.addEventListener('scroll', () => {
  if (!ticking) {
    requestAnimationFrame(() => {
      header.classList.toggle('scrolled', window.scrollY > 10);
      ticking = false;
    });
    ticking = true;
  }
});

// ── 动效编排（v306）：滚动 reveal / 视图入场 / 容器 swap / 数字 count-up ──
// 契约：只动 transform 与 opacity；reduced-motion 下全部退化为直接呈现。
var _motionReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
var _motionIO = 'IntersectionObserver' in window
  ? new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        _revealElement(entry.target);
        _motionIO.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -28px' })
  : null;

function _revealElement(el) {
  el.classList.add('is-visible');
  if (_motionReduced.matches) return;
  // 播完即摘除动画类：元素回到自然静态，视图隐藏再显示不会重播
  el.addEventListener('animationend', function () {
    el.classList.remove('motion-reveal', 'is-visible');
    el.classList.remove('motion-delay-1', 'motion-delay-2', 'motion-delay-3', 'motion-delay-4', 'motion-delay-5');
    el.style.removeProperty('--motion-delay');
  }, { once: true });
}

// 兜底：元素已在视口内但 IO 迟迟未回调（后台标签节流/扩展干扰等）时
// 直接呈现，内容永不卡在隐藏态；视口外（等待滚动 reveal）的不动。
function _revealSafetyCheck(el) {
  if (!el.isConnected || !el.classList.contains('motion-reveal') || el.classList.contains('is-visible')) return;
  var r = el.getBoundingClientRect();
  var h = window.innerHeight || document.documentElement.clientHeight;
  var w = window.innerWidth || document.documentElement.clientWidth;
  if (r.bottom > 0 && r.top < h - 28 && r.right > 0 && r.left < w) {
    el.classList.remove('motion-reveal');
    el.classList.remove('motion-delay-1', 'motion-delay-2', 'motion-delay-3', 'motion-delay-4', 'motion-delay-5');
    el.style.removeProperty('--motion-delay');
  }
}

// 数据就绪前扣住首页区块（data-motion-hold）：只隐藏、不进 IO。
// home.js 渲染完成后调 releaseHeldReveals() 统一放行级联；数据慢/失败时由
// 1.2s 兜底放行，骨架照常入场（此后数据到货走零动画瞬时替换）。
var _heldReveals = [];

// 静态编排入口：绑定 [data-motion-reveal]（首页区块 / hero 子元素）。
// data-motion-delay="N" 指定区块间步进（ms）；data-motion-hold 表示等数据
// 就绪再入场；列表项 stagger 由调用方按需处理。
function registerReveals(root) {
  if (!_motionIO || _motionReduced.matches) return; // 不加动画类 = 内容保持可见
  var scope = root || document;
  scope.querySelectorAll('[data-motion-reveal]').forEach(function (el) {
    if (el.dataset.motionBound) return;
    el.dataset.motionBound = '1';
    var delay = parseInt(el.getAttribute('data-motion-delay') || '0', 10);
    if (delay > 0) el.style.setProperty('--motion-delay', delay + 'ms');
    if (el.hasAttribute('data-motion-hold')) {
      el.classList.add('motion-hold');
      _heldReveals.push(el);
      return;
    }
    el.classList.add('motion-reveal');
    _motionIO.observe(el);
    window.setTimeout(function () { _revealSafetyCheck(el); }, 3000);
  });
  if (_heldReveals.length) window.setTimeout(releaseHeldReveals, 1200);
}

// 放行被扣住的区块：加入滚动 reveal，IO 立即触发，级联从此刻起播。
function releaseHeldReveals() {
  if (!_heldReveals.length || _motionReduced.matches || !_motionIO) { _heldReveals = []; return; }
  var batch = _heldReveals;
  _heldReveals = [];
  batch.forEach(function (el) {
    el.classList.remove('motion-hold');
    el.classList.add('motion-reveal');
    _motionIO.observe(el);
    window.setTimeout(function () { _revealSafetyCheck(el); }, 3000);
  });
}

// 异步列表数据到达时的宿主动画决策（isInitialLoad 由调用方在替换 innerHTML
// 「之前」探测——替换后骨架已不在 DOM，事后检测永远为 false）：
// - isInitialLoad=true（宿主原是骨架/loading，数据首到）→ 直接呈现，不加任何
//   动画。swap 的 opacity:0 起始帧会把整块区域闪成空白，数据到货越晚（生产
//   接口慢于入场编排时）闪烁越明显；骨架→内容的瞬时替换没有任何空白帧。
// - isInitialLoad=false（宿主已是真实内容：tab 切换 / 入口展开 / 刷新，用户
//   主动触发）→ 整块 0.2s swap，作为状态变化的轻量反馈。
// 调用方仍需先用「生成的 HTML 与当前 innerHTML 是否一致」过滤同数据重渲染。
function revealListItems(host, isInitialLoad) {
  if (!host || !host.children.length) return;
  host.removeAttribute('aria-busy');
  if (!isInitialLoad) replayClass(host, 'motion-swap', 320);
}

// 一次性动画类重放：先摘再强制 reflow 再挂，播完自动清理。
function replayClass(el, className, duration) {
  if (!el || _motionReduced.matches) return;
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
  window.setTimeout(function () { el.classList.remove(className); }, duration || 500);
}

// 视图切换入场：switchView 前进导航新激活视图时挂 .view-enter，播完即摘。
function armViewEnter(el) {
  if (!el || _motionReduced.matches) return;
  replayClass(el, 'view-enter', 400);
}

// 数字 count-up：0 → target，500ms 三次方缓出；同值不重播（回首页数字不重转）。
function animateCount(el, target, shouldAnimate) {
  if (!el) return;
  if (typeof target !== 'number' || !isFinite(target)) { el.textContent = '—'; return; }
  var finalText = String(target);
  if (shouldAnimate === false || _motionReduced.matches || el.dataset.countValue === finalText) {
    el.dataset.countValue = finalText;
    el.textContent = finalText;
    return;
  }
  el.dataset.countValue = finalText;
  var start = null;
  var step = function (ts) {
    if (start === null) start = ts;
    var p = Math.min((ts - start) / 500, 1);
    el.textContent = String(Math.round(target * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ── 浏览器前进/后退 ──
window.addEventListener('popstate', async function(e) {
  const state = e.state;

  // ── 动画教程浮窗（v324）：教程路由自身是唯一历史项，不占 _modal 条目 ──
  if (window.BnuTutorial && window.BnuTutorial.isOpen()) {
    if (state && state.view === 'tutorial') {
      // 前进/刷新恢复到教程条目：始终恢复主题目录，不自动续播
      window.BnuTutorial.open({ mode: 'catalog', fromHistory: true });
      return;
    }
    // 后退离开教程：先清理（停时间轴、解锁滚动、还原焦点），再继续正常目的视图恢复
    window.BnuTutorial.close({ fromPopstate: true });
  }

  // ── 如果有浮层/弹窗打开，先关闭它 ──
  // 预览弹窗（最上层：可能叠在文件详情浮层之上，优先关闭）
  var pvOverlay = document.querySelector('.preview-overlay');
  if (pvOverlay) {
    closePreview();
    return;
  }
  // 文件详情弹窗
  var fiOverlay = document.querySelector('.file-info-overlay');
  if (fiOverlay) {
    closeFileInfoModal(null);
    return;
  }
  // 上传弹窗
  var uploadEl = document.getElementById('uploadModal');
  if (uploadEl && uploadEl.style.display === 'flex') {
    closeUploadModal();
    return;
  }
  // 资料广场浮层：同级菜单 / 课程树 / 筛选 / 分享选课
  var plazaOverlay = document.querySelector('.plaza-overlay');
  if (plazaOverlay) {
    if (typeof closePlazaOverlay === 'function') closePlazaOverlay(true);
    return;
  }
  var announcementPopup = document.querySelector('.announcement-popup-overlay');
  if (announcementPopup) {
    announcementPopup._closeAnnouncementPopup(null, false, true);
    return;
  }
  // 课程树精准定位弹窗（上传工作台）
  var upLocateOverlay = document.getElementById('upTreeLocateOverlay');
  if (upLocateOverlay) {
    if (window.BnuUploadWorkspace && typeof window.BnuUploadWorkspace.closeLocateOverlay === 'function') {
      window.BnuUploadWorkspace.closeLocateOverlay(true);
    } else {
      upLocateOverlay.remove();
      unlockScroll();
      if (typeof deactivateDialog === 'function') deactivateDialog(upLocateOverlay);
    }
    return;
  }
  // 新建课程层级选择弹窗
  var ncLevelPicker = document.getElementById('ncLevelPicker');
  if (ncLevelPicker) {
    if (typeof _closeLevelPicker === 'function') _closeLevelPicker(true);
    else {
      ncLevelPicker.remove();
      unlockScroll();
      if (typeof deactivateDialog === 'function') deactivateDialog(ncLevelPicker);
    }
    return;
  }
  // 课表浮层
  var ttOverlayEl = document.querySelector('.tt-overlay');
  if (ttOverlayEl) {
    if (typeof ttCloseModal === 'function') ttCloseModal(ttOverlayEl);
    else { ttOverlayEl.remove(); unlockScroll(); }
    return;
  }
  // 搜索覆层 / 驳回覆层 / 公告编辑器 / 移动端底部面板
  var dynOverlay = document.querySelector('.search-overlay, .admin-reject-overlay, .announcement-editor-overlay, .course-switch-overlay, .campus-manager-overlay, .campus-more-overlay, .mf-sheet-overlay');
  if (dynOverlay) {
    if (dynOverlay.classList.contains('course-switch-overlay') && typeof closeCourseSwitchPanel === 'function') closeCourseSwitchPanel();
    else if (dynOverlay.classList.contains('campus-manager-overlay') && typeof closeCampusManager === 'function') closeCampusManager();
    else if (dynOverlay.classList.contains('campus-more-overlay') && typeof closeCampusLinksPanel === 'function') closeCampusLinksPanel();
    else if (dynOverlay.classList.contains('mf-sheet-overlay') && typeof closeMobileFilterSheet === 'function') closeMobileFilterSheet();
    else _removeOverlay(dynOverlay);
    return;
  }
  // 登录/注册/忘记密码/重置密码弹窗
  var authIds = ['loginModal', 'registerModal', 'forgotPwdModal', 'resetPwdModal'];
  var openAuth = authIds.find(function(id) {
    var el = document.getElementById(id);
    return el && el.style.display === 'flex';
  });
  if (openAuth) {
    if (openAuth === 'forgotPwdModal' && typeof closeForgotPwdModal === 'function') closeForgotPwdModal();
    else if (openAuth === 'resetPwdModal' && typeof closeResetPwdModal === 'function') closeResetPwdModal();
    else closeAuthModal();
    return;
  }

  // ── 遇到残留的 _modal 状态，回退跳过 ──
  if (state && state._modal) {
    history.back();
    return;
  }

  // ── 汉堡导航抽屉：开启状态下后退先关抽屉；回到该状态则重开 ──
  var _nv = document.getElementById('navDrawer');
  if (_nv && _nv.style.display === 'flex' && (!state || state.view !== 'navDrawer')) {
    closeNavDrawer();
    return;
  }
  if (state && state.view === 'navDrawer') {
    if (_nv && _nv.style.display !== 'flex') {
      // popstate 内重开不能走 openNavDrawer（其会 push 新历史条目）
      switchView('home');
      updateSidebar('home');
      renderNavDrawer();
      _nv.style.display = 'flex';
      _nv.setAttribute('aria-hidden', 'false');
      lockScroll();
      var _nb = document.getElementById('hlBurger');
      if (_nb) _nb.setAttribute('aria-expanded', 'true');
      if (typeof activateDialog === 'function') activateDialog(_nv);
    } else {
      closeNavDrawer();
    }
    return;
  }

  // ── 抽屉状态：智能判断层级 ──
  if (state && state.view === 'drawer') {
    var _dc = document.getElementById('notifDrawer');
    var _ne = document.getElementById('drawerNotif');
    var _ae = document.getElementById('drawerAppearance');

    // 抽屉已关闭（从二级页面返回）→ 打开抽屉回到首页
    if (_dc && _dc.style.display !== 'flex') {
      switchView('home');
      updateSidebar('home');
      _dc.style.display = 'flex';
      showDrawerMenu();
      renderDrawerMenu();
      if (typeof refreshCurrentUser === 'function' && currentUser) refreshCurrentUser();
      lockScroll();
      return;
    }

    // 抽屉处于通知/外观子视图 → 回到菜单
    if (_ne && getComputedStyle(_ne).display !== 'none') {
      showDrawerMenu();
      return;
    }
    if (_ae && getComputedStyle(_ae).display !== 'none') {
      showDrawerMenu();
      return;
    }

    // 抽屉菜单层级 → 关闭抽屉
    closeNotifDrawer();
    return;
  }

  // ── 导航到非抽屉状态时，关闭打开的抽屉 ──
  var _dc2 = document.getElementById('notifDrawer');
  if (_dc2 && _dc2.style.display === 'flex') closeNotifDrawer();
  var _nd2 = document.getElementById('navDrawer');
  if (_nd2 && _nd2.style.display === 'flex') closeNavDrawer();

  // ── 正常视图切换 + 恢复内部状态 ──
  if (state && state.view && typeof switchView === 'function') {
    var _previousActiveView = document.querySelector('.view-section.active');
    // v335：教程条目自身没有前景页面——背景保持当前真实页面（来源页），
    // 不 switchView('tutorial') 显示空教程页；浮窗由下方 v324 分支重开
    if (state.view !== 'tutorial') {
      switchView(state.view, true);
    }
    // 管理后台懒加载兜底：popstate 可能落在本会话从未初始化过后台的历史条目上
    // （跨刷新边界的旧条目、启动期被守卫拦下的条目），此时 admin.css 未加载、
    // adminContent 为空、Tab 未绑定，只切视图会得到空壳。走完整入口补齐渲染，
    // 用 _suppressingPushState 压掉其内部 pushViewState，避免返回时又压入新条目。
    if (state.view === 'admin') {
      var _adminAllowed = currentUser &&
        (currentUser.role === 'moderator' || currentUser.role === 'super_admin' || currentUser.role === 'sub_moderator');
      var _adminBody = document.getElementById('adminContent');
      var _adminReady = _adminAllowed && _adminBody && _adminBody.innerHTML.trim() &&
        window._bnusparksFeatureReady && window._bnusparksFeatureReady.admin;
      if (_adminAllowed && !_adminReady && typeof showAdminPanel === 'function') {
        _suppressingPushState = true;
        try { showAdminPanel(); } finally { _suppressingPushState = false; }
      } else if (!_adminAllowed) {
        // 未登录/无权限：把毒化条目原地改写为首页，避免下次返回再次进入空壳
        pushViewState('home', {}, true);
        switchView('home', true);
        if (typeof updateSidebar === 'function') updateSidebar('home');
      }
    }
    if (state.view === 'rankings' && typeof renderTopDownloaded === 'function') renderTopDownloaded(state.scrollY, state.rankingType, state.trendingMetric, state.trendingDays);
    if (state.view === 'recentAll' && typeof renderRecentAll === 'function') renderRecentAll(state.scrollY);
    if (state.view === 'recommendations' && typeof loadRecommendationsPage === 'function') loadRecommendationsPage();
    // 课程浏览器：恢复导航路径
    if (state.view === 'explorer' && state.expPath && Array.isArray(state.expPath)) {
      // 关闭上传等弹窗后 popstate 回到同一视图：expPath 未变且视图已激活 → 跳过冗余重渲染
      // （避免文件列表重新拉取 + 侧边栏高亮丢失）
      var _curDirect = typeof _directCourse !== 'undefined' ? _directCourse : null;
      var _sameDirect = (!_curDirect && !state.directCourse) ||
        (_curDirect && state.directCourse && _curDirect.code === state.directCourse.code);
      var _samePath = _sameDirect && expPath.length === state.expPath.length &&
        expPath.every(function(p, i) { return p === state.expPath[i]; });
      var _expEl = document.getElementById('explorerView');
      var _expActive = _expEl && _previousActiveView === _expEl;
      if (!(_samePath && _expActive)) {
        if (typeof _directCourse !== 'undefined') {
          _directCourse = state.directCourse
            ? { code: state.directCourse.code, name: state.directCourse.name, type: state.directCourse.type }
            : null;
        }
        expPath = state.expPath.slice();
        renderExplorer();
      }
      // 恢复侧边栏高亮：侧边栏无 data-view="explorer"，需映射到 通识课/专业课
      if (typeof updateSidebar === 'function') {
        updateSidebar('allCourses');
      }
      if (state.scrollY) requestAnimationFrame(function(){ scrollToInstant(state.scrollY); });
    }
    // 文件详情页：重新加载（优先缓存，否则 API）；搜索来源随条目透传
    if (state.view === 'fileDetail' && state.fileId) {
      // 遍历路径不得再入栈：showFileDetail 内部的 pushViewState 会复制一条
      // 详情条目（历史栈每次前进/后退都在增长，下一次返回落在复制品上而非
      // 列表）。与下方 D5 静态视图重入同款压栈处理。
      _suppressingPushState = true;
      try {
        var _fdOptions = {};
        if (state.returnSearch) _fdOptions.returnSearch = state.returnSearch;
        if (state.returnPlaza) _fdOptions.returnPlaza = state.returnPlaza;
        // 尝试从文件缓存恢复
        if (window._fileLookup && window._fileLookup[state.fileId]) {
          showFileDetail(window._fileLookup[state.fileId], _fdOptions);
        } else {
          showFileDetail({ id: state.fileId, title: '' }, _fdOptions);
        }
      } finally { _suppressingPushState = false; }
      if (state.scrollY) requestAnimationFrame(function(){ scrollToInstant(state.scrollY); });
    }
    // 新建课程页：重渲染面包屑与表单；newcourse.js 属懒加载模块，跨刷新边界的
    // 旧条目可能尚未加载，先补齐 explorer 模块再渲染，避免留下空壳视图。
    if (state.view === 'newCourse') {
      var _renderNewCourse = function () {
        if (typeof renderNewCourseView !== 'function') return;
        renderNewCourseView();
        if (state.scrollY) requestAnimationFrame(function(){ scrollToInstant(state.scrollY); });
      };
      if (typeof renderNewCourseView === 'function') _renderNewCourse();
      else if (typeof ensureFeature === 'function') ensureFeature('explorer').then(_renderNewCourse).catch(function() {});
    }
    if (state.view === 'upload') {
      var _renderUpload = function () {
        if (!window.BnuUploadWorkspace || typeof window.BnuUploadWorkspace.open !== 'function') return;
        window.BnuUploadWorkspace.open({ fromHistory: true });
        if (state.scrollY) requestAnimationFrame(function(){ scrollToInstant(state.scrollY); });
      };
      if (window.BnuUploadWorkspace && typeof window.BnuUploadWorkspace.open === 'function') _renderUpload();
      else if (typeof ensureFeature === 'function') ensureFeature('upload').then(_renderUpload).catch(function() {});
    }
    // 个人中心三视图：返回时重新渲染（数据可能已变化，且 popstate 路径此前未恢复）
    if (state.view === 'myuploads' && typeof renderMyUploadsPage === 'function') renderMyUploadsPage();
    if (state.view === 'mydownloads' && typeof renderMyDownloadsPage === 'function') renderMyDownloadsPage();
    if (state.view === 'myfavorites' && typeof renderMyFavoritesPage === 'function') renderMyFavoritesPage();
    // 问答区：返回时重新渲染；qa.js 未加载（跨刷新边界的旧条目）时走 showQa
    // 完整入口补齐（内部自带懒加载与失败提示），并压掉其 pushViewState 防止返回时入栈。
    // F05：详情条目带 qaId 直达详情（含回答锚点）；列表条目恢复筛选/页码/滚动位置。
    if (state.view === 'qa') {
      if (typeof renderQaView === 'function') {
        if (typeof _qaApplyListState === 'function') _qaApplyListState(state);
        if (state.qaId) renderQaDetail(state.qaId, { answerId: state.answerId, scrollY: state.scrollY });
        else renderQaView(state.qaId ? 0 : state.scrollY);
      } else if (typeof showQa === 'function') {
        _suppressingPushState = true;
        try { showQa(state.qaId, state); } finally { _suppressingPushState = false; }
      }
    }
    // 资料广场：历史条目自带目录/筛选/页码，恢复时只渲染不 push
    if (state.view === 'plaza') {
      var restorePlaza = function () {
        if (!history.state || history.state.view !== 'plaza') return;
        if (window.BnuPlaza && typeof window.BnuPlaza.show === 'function') {
          window.BnuPlaza.show({ fromHistory: true });
        }
      };
      if (window.BnuPlaza) restorePlaza();
      else if (typeof ensureFeature === 'function') ensureFeature('plaza').then(restorePlaza).catch(function () {});
      if (typeof updateSidebar === 'function') updateSidebar('plaza');
      return;
    }
    // 独立搜索结果页：历史恢复只渲染，绝不额外 push（showSearch fromHistory）
    if (state.view === 'search') {
      _suppressingPushState = true;
      try { showSearch({ fromHistory: true }); } finally { _suppressingPushState = false; }
      // 滚动/焦点由 BnuSearch 在数据就绪后恢复；无关键词时立即回顶
      if (!state.searchQuery) requestAnimationFrame(function () { scrollToInstant(state.scrollY || 0); });
      if (typeof updateSidebar === 'function') updateSidebar('search');
      return;
    }
    // 问答区发布/编辑：从历史状态恢复 mode 后重渲染（v175）；qa-compose.js 未加载时
    // 走 showQaCompose 完整入口补齐（压掉其 pushViewState）。
    if (state.view === 'qaCompose') {
      if (typeof renderQaCompose === 'function') {
        if (typeof _qaComposeMode !== 'undefined') {
          _qaComposeMode = { type: state.type || 'question', action: state.action || 'create', qid: state.qid, aid: state.aid };
        }
        renderQaCompose();
      } else if (typeof showQaCompose === 'function') {
        _suppressingPushState = true;
        try {
          showQaCompose({ type: state.type || 'question', action: state.action || 'create', qid: state.qid, aid: state.aid });
        } finally { _suppressingPushState = false; }
      }
      if (state.scrollY) requestAnimationFrame(function(){ scrollToInstant(state.scrollY); });
    }
    if (state.view === 'timetable' && typeof ttNavTimetable === 'function') {
      ttNavTimetable(state.userId || null, true);
    }
    // D5：跨刷新边界兜底——about/announcements/broad/leaderboard/other/
    // profile/notif/userPublic 没有专属恢复分支，只 switchView 会留下空壳
    // （刷新后前进/后退到这些条目时正文空白）。统一走完整入口重渲染，
    // 其内部 pushViewState 被 _suppressingPushState 压掉，不会新增历史条目。
    var _staticReentry = null;
    if (state.view === 'about') _staticReentry = function () { showAbout(state.aboutSection || 'introduction'); };
    else if (state.view === 'announcements') _staticReentry = function () { showAnnouncements(state.announcementId); };
    else if (state.view === 'broad') _staticReentry = function () { showBroad(); };
    else if (state.view === 'leaderboard') _staticReentry = function () { showLeaderboard(state.leaderboardType); };
    else if (state.view === 'other') _staticReentry = function () { showOther(); };
    else if (state.view === 'profile') _staticReentry = function () { showProfile(); };
    else if (state.view === 'notif') _staticReentry = function () { showNotifFull(); };
    else if (state.view === 'userPublic') _staticReentry = function () { if (state.userId) showUserPublic(state.userId); };
    if (_staticReentry && typeof showAbout === 'function') {
      _suppressingPushState = true;
      try { _staticReentry(); } finally { _suppressingPushState = false; }
      if (state.scrollY) requestAnimationFrame(function(){ scrollToInstant(state.scrollY); });
    }
    // D1/D5：返回/前进到首页时恢复离开时的滚动位置；跨刷新边界到达时
    // 紧凑首页数据尚未渲染，补一次加载（内部有请求合并与 API 缓存）。
    if (state.view === 'home') {
      if (state.scrollY) requestAnimationFrame(function(){ scrollToInstant(state.scrollY); });
      var _hotList = document.getElementById('compactHotList');
      if (typeof loadCompactHome === 'function' && (!_hotList || !_hotList.childElementCount)) loadCompactHome();
    }
    // 更新侧栏高亮
    if (state.view === 'fileDetail' && state.prevView) {
      if (typeof updateSidebar === 'function') updateSidebar(state.prevView);
    } else if (state.view !== 'tutorial' && typeof updateSidebar === 'function') {
      // 教程条目不改变背景视图，侧栏高亮保持来源页原状
      updateSidebar(state.view);
    }
    // v324：前进/刷新落到 /tutorial 条目且教程未开 → 恢复主题目录（不自动续播）
    if (state.view === 'tutorial' && window.BnuTutorial && !window.BnuTutorial.isOpen()) {
      window.BnuTutorial.open({ mode: 'catalog', fromHistory: true });
    }
    return;
  }
  if (typeof showHome === 'function') showHome(true);
});

// ── 启动 ──
document.addEventListener('DOMContentLoaded', () => {
  // 关闭浏览器原生滚动恢复，滚动位置完全由 JS 显式控制，
  // 避免其与视图切换的平滑滚动竞争导致刷新后页面自动下滑
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  // 先确定要恢复的视图。公共页面不再等待认证、统计或课程树。
  var saved = null;
  var stored = null;
  try { stored = JSON.parse(sessionStorage.getItem('bnusparks_view')); } catch(e) {}
  var route = parseRoute(location.pathname);
  if (route && route.view === 'rankings') {
    var rankingParams = new URLSearchParams(location.search);
    var routeType = rankingParams.get('type');
    var routeMetric = rankingParams.get('metric');
    route.rankingType = ['favorite', 'trending'].indexOf(routeType) >= 0 ? routeType : 'download';
    route.trendingMetric = ['downloads', 'favorites', 'previews'].indexOf(routeMetric) >= 0 ? routeMetric : 'hybrid';
    route.trendingDays = rankingParams.get('days') === '30' ? 30 : 7;
  }
  if (route) {
    // URL 决定视图层级；同一路由下的 session 状态补充内部 Tab/筛选器。
    // 动态路由的参数不能被旧 session 覆盖（尤其 qaCompose 的 type/action/qid/aid
    // 与 search 的 q/type/page/筛选——搜索的完整缺省状态由 parseRoute 给出）。
    saved = Object.assign({ _bnusparks: true }, route);
    var dynamicRouteViews = ['explorer', 'plaza', 'userPublic', 'fileDetail', 'timetable', 'qaCompose', 'search'];
    if (stored && stored._bnusparks && stored.view === route.view && dynamicRouteViews.indexOf(route.view) === -1) {
      saved = Object.assign({}, stored, route);
    }
    // 资料详情刷新：仅从路由目标一致的 session 快照恢复 returnSearch
    //（owner 一致性由按钮渲染与 BnuSearch 校验，URL 的 fileId 永远优先）
    if (route.view === 'fileDetail' && stored && stored._bnusparks &&
        stored.view === 'fileDetail' && stored.fileId === route.fileId) {
      if (stored.returnSearch) saved.returnSearch = stored.returnSearch;
      if (stored.returnPlaza) saved.returnPlaza = stored.returnPlaza;
    }
  } else {
    saved = stored;
  }
  var initialView = saved && saved._bnusparks ? saved.view : 'home';
  var authViews = ['profile', 'notif', 'admin', 'myuploads', 'mydownloads', 'myfavorites', 'newCourse', 'upload', 'qaCompose', 'timetable'];
  var needsAuth = authViews.indexOf(initialView) !== -1;
  // 搜索页、资料广场与问答区不是传统个人页，但渲染依赖登录态；
  // 有会话时必须等认证完成再首渲，避免模块先就绪而把已登录用户误判为未登录。
  var needsAuthWait = needsAuth || initialView === 'search' || initialView === 'plaza' || initialView === 'qa';
  var isRootLanding = location.pathname === '/';
  var hasToken = getAuthToken();
  // 根路径是“打开网站”的默认入口；有会话时等认证完成，才能按账号偏好决定首页或我的课程。
  var needsLandingAuth = isRootLanding && !!hasToken;

  var viewFeaturePromise = Promise.resolve();
  if (initialView === 'explorer' || initialView === 'newCourse' || initialView === 'fileDetail') {
    viewFeaturePromise = ensureFeature('explorer');
  } else if (initialView === 'plaza') {
    viewFeaturePromise = ensureFeature('plaza');
  } else if (initialView === 'qa' || initialView === 'qaCompose') {
    viewFeaturePromise = ensureFeature('qa');
  } else if (initialView === 'admin') {
    viewFeaturePromise = ensureFeature('admin');
  } else if (initialView === 'timetable') {
    viewFeaturePromise = ensureFeature('timetable');
  } else if (initialView === 'search') {
    viewFeaturePromise = ensureFeature('search');
  } else if (initialView === 'upload') {
    viewFeaturePromise = ensureFeature('upload');
  }

  // 刷新课表时先保留目标视图，避免认证/懒加载期间短暂显示首页，
  // 也避免模块请求失败时被兜底逻辑带回首页。
  if (initialView === 'timetable' && typeof switchView === 'function') {
    switchView('timetable', true);
    if (typeof updateSidebar === 'function') updateSidebar('timetable');
  }

  // 课程树只在首次视图确实需要时加载；进入 explorer 时 renderExplorer 会兜底按需加载。
  const needsCourseTree = initialView === 'explorer' || initialView === 'newCourse' || initialView === 'upload';
  const treePromise = needsCourseTree
    ? viewFeaturePromise.then(() => loadCourseTree()).then(() => buildSameNameMap())
    : viewFeaturePromise;
  const authPromise = checkAuth().then(() => {
    if (currentUser) loadNotifCount();
    if (typeof isMgmtActive === 'function') document.body.classList.toggle('mgmt-active', isMgmtActive());
    // 课程树先到时可能以访客状态渲染；认证完成后补一次权限/身份相关渲染。
    if (initialView === 'explorer') {
      if (currentUser && typeof loadCourseFavorites === 'function') {
        loadCourseFavorites().then(function() {
          var loadedExplorer = document.getElementById('explorerView');
          if (loadedExplorer && loadedExplorer.classList.contains('active')) renderExplorer();
        });
      }
      var explorer = document.getElementById('explorerView');
      if (explorer && explorer.classList.contains('active')) renderExplorer();
    }
  });
  // 受保护视图入口（尤其移动端底栏）可能早于认证请求完成；
  // 暴露同一条认证 Promise，让入口等待“认证中”而不是误判为未登录。
  window._bnusparksAuthReady = authPromise;

  // 有 token 时先显示两个受保护入口，避免认证请求完成前侧栏没有响应；
  // 最终的管理员角色判断仍由 updateAuthUI 完成。
  if (hasToken) {
    document.querySelectorAll('#sideAdminLink').forEach(function(link) {
      link.style.display = '';
    });
    document.querySelectorAll('#sideTimetableLink').forEach(function(link) {
      link.style.display = '';
    });
  }

  // 邮箱验证链接检查（不阻塞其他加载，用 then/catch 非阻塞）
  try {
    (function() {
      var params = new URLSearchParams(window.location.search);
      var uid = params.get('uid');
      var vtoken = params.get('vtoken');
      if (uid && vtoken) {
        _suppressingPushState = true;
        api('/api/auth/verify-email/', { method: 'POST', body: { uid: parseInt(uid), vtoken: vtoken } })
          .then(function(data) {
            if (data.token) {
              _persistToken(data.token, false, data.user && data.user.id);
              if (typeof setAuthenticatedUser === 'function') setAuthenticatedUser(data.user);
              else currentUser = data.user;
            }
            history.replaceState(null, '', '/');
            alert(data.message || '邮箱验证成功！');
            showHome();
            updateAuthUI();
          })
          .catch(function(err) {
            history.replaceState(null, '', '/');
            showHome();
            updateAuthUI();
            var verifyMessage = err.message || '验证失败';
            if (/已完成验证|直接登录/.test(verifyMessage)) {
              alert(verifyMessage);
              showLoginModal();
            } else if (/过期|无效/.test(verifyMessage) && typeof showVerificationResend === 'function') {
              showVerificationResend(verifyMessage + '。填写学号后可直接重新发送，无需重填其他注册信息。');
            } else {
              alert('验证失败：' + verifyMessage + '\n请稍后重试或联系管理员。');
            }
          });
      }
    })();
  } catch(e) {}

  setupSearch();

  // 校内文件加速站：不新增 UI，仅在可达时接管正式下载目标。
  if (window.BnuAccelerator && typeof window.BnuAccelerator.init === 'function') {
    window.BnuAccelerator.init();
  }

  // 首页区块 / hero 子元素的滚动 reveal 绑定（v306）。display:none 中的元素
  // 不会误触发 IntersectionObserver，切换布局或视图后首次可见时才播放。
  if (typeof registerReveals === 'function') registerReveals(document);

  function renderInitialView() {
    // 根路径本身只能说明“当前地址是首页”，不能覆盖用户刚刚明确选择的首页。
    // 只有没有可恢复的首页状态时，才应用账号的默认打开页。
    var hasRestoredHomeState = !!(isRootLanding && stored && stored._bnusparks && stored.view === 'home');
    function showDefaultLanding(restoreScrollY) {
      var appearance = typeof getBnuAppearance === 'function' ? getBnuAppearance() : null;
      if (isRootLanding && !hasRestoredHomeState && currentUser && appearance && appearance.default_view === 'timetable' &&
          typeof ttNavTimetable === 'function') {
        return ttNavTimetable();
      }
      return showHome(restoreScrollY);
    }

    // 恢复刷新前的视图：URL 路由优先（可分享深链直达），sessionStorage 兜底（旧逻辑）
    if (saved && saved._bnusparks) {
      _suppressingPushState = true;
      // 管理后台入口带硬守卫：未登录/非管理员时静默 early-return，不渲染任何视图。
      // 若先把历史条目 replaceState 成 admin 再被守卫拦下，会留下一条“返回即空壳
      // 后台”的毒化条目。这里先做同款守卫检查，不满足则整条降级为首页，
      // 保证历史条目与实际渲染一致。
      if (saved.view === 'admin' &&
          !(currentUser && (currentUser.role === 'moderator' || currentUser.role === 'super_admin' || currentUser.role === 'sub_moderator'))) {
        saved = { _bnusparks: true, view: 'home', scrollY: 0 };
      }
      // 兜底恢复时顺带把地址栏写成对应路径，让 URL 与视图一致
      history.replaceState(saved, '', routeToPath(saved.view, saved) || '');
      switch (saved.view) {
        case 'home': showDefaultLanding(saved.scrollY); break;
        case 'explorer':
          if (typeof _directCourse !== 'undefined') {
            _directCourse = saved.directCourse
              ? { code: saved.directCourse.code, name: saved.directCourse.name, type: saved.directCourse.type }
              : null;
          }
          expPath = saved.expPath || ['专业课'];
          renderExplorer();
          switchView('explorer', true);
          updateSidebar('allCourses');
          if (saved.scrollY) requestAnimationFrame(function(){ scrollToInstant(saved.scrollY); });
          break;
        case 'plaza':
          if (window.BnuPlaza) window.BnuPlaza.show({ fromHistory: true });
          else showHome();
          break;
        // rankings/recentAll 不恢复 scrollY：刷新时停在顶部，
        // 避免恢复成首页点击「更多」时的滚动位置导致自动下滑
        case 'rankings': showTopDownloaded(undefined, saved.rankingType, saved.trendingMetric, saved.trendingDays); break;
        // F02：初始恢复携带筛选/页码状态（/qa?scope=&topic=&sort=&page= 深链）
        case 'qa': showQa(saved.qaId, saved); break;
        case 'qaCompose': if (typeof showQaCompose === 'function') showQaCompose(saved); else showQa(); break;
        // 独立搜索结果页：只渲染/replace 初始化，绝不额外 push
        case 'search': showSearch({ fromHistory: true }); break;
        case 'leaderboard': showLeaderboard(saved.leaderboardType); break;
        case 'other': showOther(); break;
        case 'recentAll': showRecentAll(); break;
        case 'recommendations': showRecommendations(); break;
        case 'profile': showProfile(); break;
        case 'notif': showNotifFull(); break;
        case 'admin': showAdminPanel(); break;
        case 'about': showAbout(saved.aboutSection || 'introduction'); break;
        case 'tutorial':
          // v335：/tutorial 直达或刷新——教程条目自身没有前景页面，
          // 先渲染真实首页作背景，再在其上打开教程浮窗（不压新条目）
          if (window.BnuTutorial && typeof window.BnuTutorial.open === 'function') {
            showHome();
            window.BnuTutorial.open({ mode: 'catalog', fromHistory: true, silent: true });
          } else {
            showTutorial();
          }
          break;
        case 'announcements': showAnnouncements(saved.announcementId); break;
        case 'broad': showBroad(); break;
        case 'myuploads': showMyUploadsPage(saved.myUploadTab); break;
        case 'mydownloads': showMyDownloadsPage(); break;
        case 'myfavorites': showMyFavoritesPage(saved.myFavoriteTab); break;
        case 'fileDetail':
          // 尝试从文件缓存恢复，否则从 API 获取；搜索来源随条目透传
          var _fdRestoreOptions = {};
          if (saved.returnSearch) _fdRestoreOptions.returnSearch = saved.returnSearch;
          if (saved.returnPlaza) _fdRestoreOptions.returnPlaza = saved.returnPlaza;
          if (window._fileLookup && saved.fileId && window._fileLookup[saved.fileId]) {
            showFileDetail(window._fileLookup[saved.fileId], _fdRestoreOptions);
          } else if (saved.fileId) {
            showFileDetail({ id: saved.fileId, title: '' }, _fdRestoreOptions);
          } else {
            showHome();
          }
          break;
        case 'userPublic': showUserPublic(saved.userId); break;
        case 'newCourse': renderNewCourseView(); break;
        case 'upload':
          if (window.BnuUploadWorkspace && typeof window.BnuUploadWorkspace.open === 'function') {
            window.BnuUploadWorkspace.open({ fromHistory: true });
          } else {
            showHome();
          }
          break;
        case 'timetable': ttNavTimetable(saved.userId || null); break;
        default: showHome();
      }
      _suppressingPushState = false;
      // v324：初始路由恢复完成标记（教程首次展示调度等待此标记）
      window._bnusparksReady = true;
      return;
    }
    // 未知路径深链：既无路由也无保存视图 → 地址栏对齐根路径再显示首页
    if (location.pathname !== '/' && !/^\/(verify-email|reset-password)\//.test(location.pathname)) {
      history.replaceState(null, '', '/');
    }
    // 默认首页
    showDefaultLanding();
    window._bnusparksReady = true;
  }

  // 只有课程树或受保护视图需要等待；首页/静态页在此之前即可交互。
  Promise.all([treePromise, (needsAuthWait || needsLandingAuth) ? authPromise : Promise.resolve()])
    .then(renderInitialView)
    .catch(function() { renderInitialView(); });

  // 通知徽章轮询（F05：20s→60s，后台标签页暂停常规轮询；切回页面/聚焦
  // 时立即刷新补齐时效）。轮询请求走服务端 count-only 分支。
  setInterval(function() {
    if (!document.hidden && currentUser) loadNotifCount();
  }, 60000);
  document.addEventListener('visibilitychange', function() {
    if (!document.hidden && currentUser) loadNotifCount();
  });
  window.addEventListener('focus', function() {
    if (currentUser) loadNotifCount();
  });
});

// ── 汉堡导航抽屉：栏目与桌面侧边栏保持同一份事实源（可见性/高亮随侧栏联动） ──
var _navDrawerOpener = null;

function renderNavDrawer() {
  var body = document.getElementById('navDrawerBody');
  if (!body) return;
  body.innerHTML = '';
  document.querySelectorAll('.side-nav a').forEach(function (a) {
    var view = a.getAttribute('data-view');
    if (!view) return;
    // 隐藏的侧栏入口（未登录的「我的课程」/非管理员的「管理后台」）不同步进抽屉
    if (a.style.display === 'none' || getComputedStyle(a).display === 'none') return;
    var use = a.querySelector('use');
    // 复用 dm-item 类：与用户抽屉条目在任意设备上渲染完全一致
    var item = document.createElement('a');
    item.href = 'javascript:void(0)';
    item.className = 'dm-item' + (a.classList.contains('active') ? ' is-active' : '');
    item.setAttribute('data-view', view);
    item.innerHTML = '<span class="dm-ico"><svg class="sn-icon sidebar-icon" aria-hidden="true"><use href="' +
      (use ? use.getAttribute('href') : '') + '"></use></svg></span><span>' + a.textContent.trim() + '</span>';
    item.addEventListener('click', function () {
      closeNavDrawerAndGo();
      if (view === 'home') showHome();
      else if (view === 'allCourses') showAllCourses();
      else if (view === 'qa') showQa();
      else if (view === 'about') showAbout('introduction');
      else if (view === 'admin') showAdminPanel();
      else if (view === 'leaderboard') showLeaderboard();
      else if (view === 'timetable') ttNavTimetable();
    });
    body.appendChild(item);
  });
}

function openNavDrawer() {
  var drawer = document.getElementById('navDrawer');
  if (!drawer || drawer.style.display === 'flex') return;
  _navDrawerOpener = document.activeElement;
  renderNavDrawer();
  drawer.style.display = 'flex';
  drawer.setAttribute('aria-hidden', 'false');
  lockScroll();
  var burger = document.getElementById('hlBurger');
  if (burger) burger.setAttribute('aria-expanded', 'true');
  if (typeof activateDialog === 'function') activateDialog(drawer);
  if (typeof pushViewState === 'function') pushViewState('navDrawer', {});
}

function closeNavDrawer(e) {
  if (e && e.target !== e.currentTarget) return;
  var drawer = document.getElementById('navDrawer');
  // D4：幂等守卫——popstate 收尾路径会再次调用本函数，此时抽屉已隐藏，
  // 不得重复解锁滚动或再次回退历史。
  if (!drawer || drawer.style.display !== 'flex') return;
  drawer.style.display = 'none';
  drawer.setAttribute('aria-hidden', 'true');
  unlockScroll();
  var burger = document.getElementById('hlBurger');
  if (burger) burger.setAttribute('aria-expanded', 'false');
  if (typeof deactivateDialog === 'function') deactivateDialog(drawer);
  if (_navDrawerOpener && _navDrawerOpener.isConnected && typeof _navDrawerOpener.focus === 'function' && document.activeElement !== _navDrawerOpener) {
    _navDrawerOpener.focus();
  }
  _navDrawerOpener = null;
  // D4：✕/遮罩/菜单项关闭属于「用户关抽屉」，交还本次打开压入的历史条目；
  // 系统返回触发的关闭走到此处时 history.state 已是目的地条目，不再回退。
  // 若调用方已置 _replaceNextPush（关抽屉并立即导航），则交由随后的
  // pushViewState 以 replace 复用本条目，不走异步回退（避免吞掉 push）。
  var st = history.state;
  if (st && st._bnusparks && st.view === 'navDrawer' && !_replaceNextPush) history.back();
}

// D4：导航抽屉菜单项「关抽屉并进入目标页」。抽屉未打开时不置标志，避免误
// 把下一条 push 变成 replace。语义与 closeNotifDrawerAndGo 一致。
function closeNavDrawerAndGo() {
  var drawer = document.getElementById('navDrawer');
  var wasOpen = !!(drawer && drawer.style.display === 'flex') &&
    !!(history.state && history.state._bnusparks && history.state.view === 'navDrawer');
  if (wasOpen && typeof _replaceNextPush !== 'undefined') _replaceNextPush = true;
  closeNavDrawer();
}
