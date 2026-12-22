  // 新标签页只在首次打开时继承共享登录；之后登录和退出都属于该标签页。
  // 复制标签页会复制 sessionStorage，也因此继承独立的当前账号。
  if (!sessionStorage.getItem('bnusparks_auth_initialized')) {
    var initialToken = sessionStorage.getItem('token') || localStorage.getItem('token');
    if (initialToken) {
      sessionStorage.setItem('token', initialToken);
      if (initialToken === localStorage.getItem('token') && localStorage.getItem('bnusparks_user_id')) {
        sessionStorage.setItem('bnusparks_user_id', localStorage.getItem('bnusparks_user_id'));
      }
    }
    sessionStorage.setItem('bnusparks_auth_initialized', '1');
  }

  function getAuthToken() {
    return sessionStorage.getItem('token');
  }

  // ── Token 缓存 + API 内存缓存 ──
  let _cachedToken = null;
  // F06：缓存身份 = pathname + 规范化后的完整查询参数（不同关键词/页码互不串用）；
  // 缓存政策按 pathname 匹配；只有政策 TTL>0 的 GET 才入缓存，条目数量有界。
  const _apiCache = new Map();
  const _apiInflight = new Map();   // 同键进行中的 GET 合并，TTL 内只发一次
  const API_CACHE_MAX_ENTRIES = 60;
  const API_CACHE_TTL = {
    '/api/courses/tree/': 600000,
    '/api/stats/': 120000,
    '/api/colleges/': 300000,
    '/api/group-qr/': 300000,
    '/api/search/': 30000,
    '/api/user/rankings/': 30000,
  };

  function _apiCachePolicy(pathname, url) {
    // 搜索 v2（独立结果页）豁免内存缓存与在途合并：旧 pathname TTL 会覆盖
    // 新版本，旧共享在途请求也不是搜索模块可独占取消的；账号代次隔离由
    // 搜索模块自行负责。v1 政策保持不变。
    if (pathname === '/api/search/' && url) {
      try {
        if (new URL(url, location.origin).searchParams.get('v') === '2') return 0;
      } catch (e) { /* URL 解析失败按旧政策 */ }
    }
    for (const p in API_CACHE_TTL) {
      if (pathname === p || pathname.indexOf(p) === 0) return API_CACHE_TTL[p];
    }
    return 0;
  }

  function _apiCacheKey(url) {
    // 完整 URL 决定缓存身份：参数按名排序、去重同名参数合并为规范形式
    try {
      const u = new URL(url, location.origin);
      const params = u.search ? Array.from(u.searchParams.entries()) : [];
      params.sort(function (a, b) {
        return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
      });
      const qs = params.map(function (kv) { return kv[0] + '=' + kv[1]; }).join('&');
      return u.pathname + (qs ? '?' + qs : '');
    } catch (e) {
      return url;
    }
  }

  // 条目记录写入时的账号：读取时校验，换账号后旧账号的私有响应不回用
  function _apiCacheUid() {
    try {
      if (typeof currentUser !== 'undefined' && currentUser && currentUser.id) return currentUser.id;
    } catch (e) { /* currentUser 未声明（脚本加载早期） */ }
    return sessionStorage.getItem('bnusparks_user_id') || '';
  }

  function _apiCacheSet(key, data, ttl) {
    const now = Date.now();
    _apiCache.forEach(function (entry, k) {
      if (!entry.ttl || now - entry.ts >= entry.ttl) _apiCache.delete(k);
    });
    if (_apiCache.size >= API_CACHE_MAX_ENTRIES) {
      const overflow = _apiCache.size - API_CACHE_MAX_ENTRIES + 1;
      const iter = _apiCache.keys();
      for (let i = 0; i < overflow; i++) {
        const step = iter.next();
        if (step.done) break;
        _apiCache.delete(step.value);
      }
    }
    _apiCache.set(key, { data: data, ts: now, ttl: ttl, uid: _apiCacheUid() });
  }

  // 清除 GET 内存缓存中 url 以 prefix 开头的项（上传/删除/审核等变更后调用，
  // 保证课程树 fileCount / 排行榜等数据即时刷新，无需硬刷新）。
  // 不带 prefix 时清空全部缓存（登出/换账号）。
  function clearApiCache(prefix) {
    if (!prefix) { _apiCache.clear(); _apiInflight.clear(); return; }
    const doomed = [];
    _apiCache.forEach(function (entry, url) {
      if (url.indexOf(prefix) === 0) doomed.push(url);
    });
    doomed.forEach(function (url) { _apiCache.delete(url); });
  }

  function setAuthTokenCache(token) {
    _cachedToken = token || null;
  }

  function clearAuthToken() {
    if (window.BnuClassrooms) window.BnuClassrooms.destroy();
    var token = getAuthToken();
    _cachedToken = null;
    _apiCache.clear();
    _apiInflight.clear();
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('bnusparks_user_id');
    sessionStorage.removeItem('bnusparks_peek_undergrad');
    sessionStorage.setItem('bnusparks_auth_initialized', '1');
    // 其他标签页可能已经写入了另一个账号，不能清除其共享登录。
    if (token && token === localStorage.getItem('token')) {
      localStorage.removeItem('token');
      localStorage.removeItem('_loginTime');
      localStorage.removeItem('_loginRemember');
      localStorage.removeItem('bnusparks_user_id');
    }
  }

  async function _apiRequest(url, opts) {
    // Token 缓存（避免每次读取 storage）
    if (!_cachedToken) {
      _cachedToken = getAuthToken();
    }
    const headers = { ...opts.headers };
    if (!(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json';
    if (_cachedToken) headers['Authorization'] = 'Bearer ' + _cachedToken;
    // 事件采集使用每日轮换的匿名标识；服务端只在监测事件接口对其做 HMAC，
    // 其它业务接口不会保存该 header。
    if (window.BnuMonitoring && typeof window.BnuMonitoring.visitorId === 'function') {
      headers['X-BNU-Visitor'] = window.BnuMonitoring.visitorId();
    }
    if (opts.body && !(opts.body instanceof FormData)) opts.body = JSON.stringify(opts.body);

    // 超时控制（默认 10 秒）：同时覆盖响应头与响应体读取（F14）；
    // 外部 signal 合并进内置 controller——任一来源中止都会终止整个请求。
    const controller = new AbortController();
    const external = opts.signal;
    if (external) {
      if (external.aborted) controller.abort();
      else external.addEventListener('abort', function () { controller.abort(); }, { once: true });
    }
    const timeout = setTimeout(() => controller.abort(), opts.timeout || 10000);

    let resp;
    try {
      resp = await fetch(url, { ...opts, signal: controller.signal, headers });
    } catch (err) {
      clearTimeout(timeout);
      if (err.name === 'AbortError') {
        throw new Error((external && external.aborted) ? '请求已取消' : '请求超时');
      }
      throw err;
    }

    let data;
    try {
      data = await resp.json();
    } catch (err) {
      clearTimeout(timeout);
      if (err.name === 'AbortError') {
        throw new Error((external && external.aborted) ? '请求已取消' : '请求超时');
      }
      // 非 JSON 响应（Django 500 HTML / nginx 网关页）：给出可读错误，
      // 避免前端暴露 "Unexpected token '<' ... is not valid JSON"
      throw new Error('服务器返回异常（HTTP ' + resp.status + '），请稍后重试');
    }
    clearTimeout(timeout);
    if (!data.ok) {
      var apiError = new Error(data.error || '请求失败');
      apiError.status = resp.status;
      apiError.data = data;
      throw apiError;
    }
    return data.data;
  }

  async function api(url, opts = {}) {
    const isGet = !opts.method || opts.method === 'GET';
    let pathname = url;
    try { pathname = new URL(url, location.origin).pathname; } catch (e) { /* 相对路径兜底 */ }
    const ttl = isGet ? _apiCachePolicy(pathname, url) : 0;
    const cacheKey = isGet ? _apiCacheKey(url) : null;

    if (cacheKey && ttl > 0) {
      const uid = _apiCacheUid();
      const entry = _apiCache.get(cacheKey);
      if (entry && entry.uid === uid && Date.now() - entry.ts < entry.ttl) {
        // 命中刷新插入序（近似 LRU）
        _apiCache.delete(cacheKey);
        _apiCache.set(cacheKey, entry);
        return entry.data;
      }
      const inflight = _apiInflight.get(cacheKey);
      if (inflight) return inflight;
    }

    const request = _apiRequest(url, opts);
    if (cacheKey && ttl > 0) {
      _apiInflight.set(cacheKey, request);
      request.then(function () {
        _apiInflight.delete(cacheKey);
      }, function () {
        _apiInflight.delete(cacheKey);
      });
      return request.then(function (data) {
        _apiCacheSet(cacheKey, data, ttl);
        return data;
      });
    }
    return request;
  }

  function formatSize(bytes) {
    if (!bytes) return '未知';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024*1024) return (bytes/1024).toFixed(1) + ' KB';
    return (bytes/1024/1024).toFixed(1) + ' MB';
  }

  // 跨页面共享：文件扩展名徽章不能依赖 explorer 管理模块。
  function extLabel(fileName) {
    if (!fileName) return '';
    const ext = fileName.split('.').pop().toLowerCase();
    return {pdf:'PDF', ppt:'PPT', pptx:'PPT', doc:'DOC', docx:'DOC', xls:'XLS', xlsx:'XLS',
            jpg:'IMG', jpeg:'IMG', png:'IMG', gif:'IMG', webp:'IMG', md:'MD', txt:'TXT',
            zip:'ZIP', rar:'RAR', py:'PY', js:'JS', html:'HTML', css:'CSS'}[ext] || ext.toUpperCase().slice(0,4);
  }

  function extBadge(fileName) {
    if (!fileName) return '';
    if (typeof window.bnuFileMarkHtml === 'function') {
      return window.bnuFileMarkHtml(fileName, 'bnu-file-mark--sm');
    }
    const label = extLabel(fileName);
    var safeLabel = typeof esc === 'function'
      ? esc(label)
      : String(label).replace(/[&<>"'`]/g, function(ch) {
          return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[ch];
        });
    return '<span class="ext-badge">' + safeLabel + '</span>';
  }

  // 文件列表和问答区共用分页按钮；必须在静态 utils 中提供。
  function getPageNumbers(current, total) {
    const pages = [];
    if (total <= 5) {
      for (let i = 1; i <= total; i++) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (current - 1 > 2) pages.push('…');
    var start = Math.max(2, current - 1);
    var end = Math.min(total - 1, current + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (current + 1 < total - 1) pages.push('…');
    pages.push(total);
    return pages;
  }

  // 筛选胶囊工厂：课程目录与资料广场共用同一结构（外观见 components.css .filter-pill）
  function filterPillHtml(cfg) {
    cfg = cfg || {};
    return '<label class="filter-pill' + (cfg.block ? ' filter-pill--block' : '') + '">' +
      '<span class="filter-pill-label">' + esc(cfg.label || '') + '</span>' +
      '<span class="filter-pill-value">' + esc(cfg.value || '全部') + '</span>' +
      '<select' + (cfg.id ? ' id="' + esc(cfg.id) + '"' : '') +
        ' aria-label="' + esc(cfg.aria || cfg.label || '筛选') + '"' +
        (cfg.attrs ? ' ' + cfg.attrs : '') + '>' + (cfg.options || '') + '</select>' +
      '<span class="filter-pill-caret" aria-hidden="true"></span></label>';
  }

  // 筛选胶囊：把原生 select 的当前选项文本同步到胶囊显示层。
  // 选项可带 data-pill（不含计数的短标签），没有则用选项自身文本。
  function syncSelectPill(select) {
    if (!select || !select.closest) return;
    const pill = select.closest('.filter-pill');
    if (!pill) return;
    const value = pill.querySelector('.filter-pill-value');
    const option = select.options[select.selectedIndex];
    if (value) value.textContent = option ? (option.getAttribute('data-pill') || option.textContent) : '';
  }

  // ── 弹窗滚动锁定 ──
  let _scrollPos = 0;
  let _scrollLockCount = 0;

  function lockScroll() {
    if (_scrollLockCount === 0) {
      _scrollPos = window.pageYOffset;
      document.body.style.overflow = 'hidden';
      document.body.style.position = 'fixed';
      document.body.style.top = -_scrollPos + 'px';
      document.body.style.width = '100%';
    }
    _scrollLockCount++;
  }

  function unlockScroll() {
    if (_scrollLockCount > 0) _scrollLockCount--;
    if (_scrollLockCount === 0) {
      document.body.style.removeProperty('overflow');
      document.body.style.removeProperty('position');
      document.body.style.removeProperty('top');
      document.body.style.removeProperty('width');
      window.scrollTo(0, _scrollPos);
    }
  }

  // ── 模态框 history 管理 ──
  var _activeDialog = null;
  var _dialogOpener = null;

  // 不做「滚动时把 scrollY 同步进当前历史条目」的补写（D1 的早期补充，v=343 移除）：
  // X5 类移动内核把 history 变更当导航处理，滚动期间节流再细的 replaceState
  // 也会让顶部假加载条反复出现。滚动恢复完全由 pushViewState 的离开补写覆盖
  // （滚动后点走时写入当前条目）；「滚完原地返回」的场景恢复到最后一次写入
  // 的位置。新增滚动相关逻辑时不得写 history。

  // ── 即时滚动（历史恢复/落位机制专用）──
  // tokens.css 给 html 设了 scroll-behavior: smooth，任何不带 behavior 的
  // scrollTo 都是异步动画：恢复位置会被迟到帧覆盖，动画中途的 scrollY 会
  // 被 pushViewState 当作当前位置写进历史条目（实测捕获过最大滚动值）。
  // behavior:'instant' 在不认识的旧内核是非法枚举值会抛 TypeError，退回
  // 双参形式（旧内核本就不实现平滑滚动）。
  function scrollToInstant(top) {
    try {
      window.scrollTo({ top: top, behavior: 'instant' });
    } catch (e) {
      window.scrollTo(0, top);
    }
  }
  window.scrollToInstant = scrollToInstant;

  function _dialogFocusable(dialog) {
    return Array.from(dialog.querySelectorAll(
      'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
    )).filter(function(el) { return el.offsetParent !== null; });
  }

  function activateDialog(dialog) {
    if (!dialog) {
      var visible = Array.from(document.querySelectorAll('[role="dialog"],.modal-overlay,.report-overlay'))
        .filter(function(el) { return el.isConnected && getComputedStyle(el).display !== 'none'; });
      dialog = visible[visible.length - 1];
    }
    if (!dialog) return;
    if (!_activeDialog) _dialogOpener = document.activeElement;
    _activeDialog = dialog;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    if (!dialog.hasAttribute('aria-labelledby') && !dialog.hasAttribute('aria-label')) {
      var title = dialog.querySelector('.modal-title,.rd-title,h1,h2,h3');
      if (title && title.textContent.trim()) dialog.setAttribute('aria-label', title.textContent.trim());
    }
    requestAnimationFrame(function() {
      // 等待首帧时，用户可能已切到密码框或关闭了登录弹窗。
      if (dialog.id === 'loginModal' && (_activeDialog !== dialog || dialog.contains(document.activeElement))) return;
      var focusables = _dialogFocusable(dialog);
      var target = dialog.querySelector('[autofocus],input:not([type="hidden"]):not([disabled]),select:not([disabled]),textarea:not([disabled])') || focusables[0];
      if (!target) {
        dialog.setAttribute('tabindex', '-1');
        target = dialog;
      }
      target.focus();
    });
  }

  function deactivateDialog(dialog) {
    if (dialog && _activeDialog && dialog !== _activeDialog) return;
    _activeDialog = null;
    var opener = _dialogOpener;
    _dialogOpener = null;
    if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
  }

  document.addEventListener('keydown', function(event) {
    var dialog = _activeDialog;
    if (!dialog || !dialog.isConnected || getComputedStyle(dialog).display === 'none') return;
    if (event.key === 'Escape') {
      // .tutorial-close,.plaza-close：教程浮窗复用同一套 Escape 关闭链（v324）
      var close = dialog.querySelector('.modal-close,.rd-close,.search-overlay-close,.campus-manager-close,.course-switch-close,.campus-more-close,.notif-drawer-close,.tutorial-close,.plaza-close,.mf-sheet-close,.announcement-popup-close');
      if (close) { event.preventDefault(); close.click(); }
      return;
    }
    if (event.key !== 'Tab') return;
    var focusables = _dialogFocusable(dialog);
    if (!focusables.length) { event.preventDefault(); dialog.focus(); return; }
    var first = focusables[0], last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault(); first.focus();
    }
  });

  function _pushModalHistory(dialog) {
    activateDialog(dialog);
    var currentState = history.state;
    if (currentState && currentState._modal) {
      history.replaceState({ _bnusparks: true, _modal: true }, '');
    } else {
      history.pushState({ _bnusparks: true, _modal: true }, '');
    }
  }
  function _popModalHistory(dialog) {
    deactivateDialog(dialog);
    if (history.state && history.state._modal) {
      history.back();
    }
  }

  function showToast(msg) {
    var toast = document.createElement('div');
    toast.className = 'up-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.textContent = msg;
    document.body.appendChild(toast);
    requestAnimationFrame(function() { toast.classList.add('show'); });
    setTimeout(function() { toast.remove(); }, 3500);
  }
  window.showToast = showToast;

  function _finishFileRemoval(fileId, btn, tab, message) {
    if (window._fileLookup) delete window._fileLookup[fileId];
    if (typeof clearUserPublicCache === 'function') clearUserPublicCache();
    if (typeof refreshCourseTree === 'function') refreshCourseTree();
    var detail = document.getElementById('fileDetailView');
    if (detail && detail.classList.contains('active') &&
        ((typeof _currentDetailFile !== 'undefined' && _currentDetailFile && _currentDetailFile.id === fileId) || (btn && btn.closest('#fileDetailView')))) {
      var prevDetail = typeof _currentDetailFile !== 'undefined' ? _currentDetailFile : null;
      if (typeof _currentDetailFile !== 'undefined') _currentDetailFile = null;
      showToast(message);
      if (prevDetail && !prevDetail.is_uploader && prevDetail.course_code && typeof navToCourse === 'function') {
        var ctype = prevDetail.course_type === 'general' ? '通识课' : '专业课';
        navToCourse(ctype, prevDetail.course_code, prevDetail.course_name || '');
      } else if (typeof showMyUploadsPage === 'function') {
        showMyUploadsPage(tab);
      } else if (typeof showHome === 'function') {
        showHome();
      }
    }
  }

  function withdrawFileConfirm(fileId, btn) {
    if (!confirm('确认撤回此待审核文件？撤回后将从审核队列移除，如需提交请重新上传。')) return;
    if (btn) btn.disabled = true;
    api('/api/files/' + fileId + '/withdraw/', { method: 'POST' }).then(function() {
      var overlay = btn && btn.closest('.file-info-overlay');
      if (overlay && typeof closeFileInfoModal === 'function') closeFileInfoModal();
      var row = btn && btn.closest('tr, .mf-row');
      if (row) row.remove();
      _finishFileRemoval(fileId, btn, 'pending', '已撤回上传');
    }).catch(function(err) {
      alert(err.message || '撤回失败');
      if (btn) btn.disabled = false;
      var detail = document.getElementById('fileDetailView');
      if (detail && detail.classList.contains('active') && typeof showFileDetail === 'function') {
        if (window._fileLookup) delete window._fileLookup[fileId];
        showFileDetail({id: fileId});
      }
    });
  }
  window.withdrawFileConfirm = withdrawFileConfirm;

  // 跨页面共享：课程浏览器和管理后台都能生成删除按钮，不能放在 admin-pending。
  function deleteFileConfirm(fileId, btn) {
    if (!confirm('确认删除此文件？删除后 48 小时内可在「我的上传 → 已删除」中撤销恢复。')) return;
    if (btn) btn.disabled = true;
    var overlay = btn && btn.closest('.file-info-overlay');
    api('/api/files/' + fileId + '/delete/', { method: 'DELETE' }).then(function() {
      if (overlay && typeof closeFileInfoModal === 'function') closeFileInfoModal();
      _finishFileRemoval(fileId, btn, 'approved', '文件已删除，48 小时内可在「我的上传 → 已删除」中恢复');
      var tbody = document.getElementById('fileTableBody');
      if (tbody) {
        var row = tbody.querySelector('tr[data-file-id="' + fileId + '"]');
        if (row) row.remove();
        var fc = document.getElementById('fileCount');
        if (fc) {
          var fm = fc.textContent.match(/(\d+)/);
          if (fm) fc.textContent = (parseInt(fm[1]) - 1) + ' 个文件';
        }
        if (!tbody.querySelector('tr[data-file-id]')) {
          tbody.innerHTML = '<tr><td colspan="7" class="admin-empty admin-empty--sm">暂无资料</td></tr>';
          var pag = document.getElementById('filePagination');
          if (pag) pag.style.display = 'none';
        }
      }
      // 移动端资料行布局：同步移除对应行并更新计数
      var mlist = document.getElementById('mfFileList');
      if (mlist) {
        var mrow = mlist.querySelector('.mf-row[data-file-id="' + fileId + '"]');
        if (mrow) mrow.remove();
        var mfc = document.getElementById('fileCount');
        var mRemaining = 0;
        if (mfc) {
          var mfm = mfc.textContent.match(/(\d+)/);
          if (mfm) {
            mRemaining = Math.max(0, parseInt(mfm[1], 10) - 1);
            mfc.textContent = mRemaining + ' 份资料';
          }
        }
        var mfEnd = document.getElementById('mfListEnd');
        if (mfEnd) mfEnd.textContent = '共 ' + mRemaining + ' 份资料，已全部显示';
        if (!mlist.querySelector('.mf-row')) {
          mlist.innerHTML = '<div class="mf-empty">暂无资料，欢迎上传</div>';
          var mpag = document.getElementById('filePagination');
          if (mpag) mpag.style.display = 'none';
          var mppc = document.getElementById('perPageControl');
          if (mppc) mppc.style.display = 'none';
          if (mfEnd) mfEnd.textContent = '';
        }
      }
    }).catch(function(err) {
      alert('删除失败：' + err.message);
      if (btn) btn.disabled = false;
    });
  }

  // 跨页面/懒加载模块共用的浮层清理；必须由首屏 utils 提供，不能放在 admin 模块。
  function _removeOverlay(el) {
    if (el) { el.remove(); unlockScroll(); _popModalHistory(); }
  }
  window._removeOverlay = _removeOverlay;

  // ── 上传表单选择「课件」类型的风险提示（上传弹窗与新建课程表单共用）──
  // 必须由首屏 utils 提供；课件按名称识别而非写死 id（MATERIAL_TYPES 的 id 取决于各校区数据库）。
  var COURSEWARE_WARN_MSG = '课件是风险较高且效益较低的资料类型，请在上传前确定该课件为可达性较强的公开资源，或确保已征求任课教师同意。\n\n点击「确定」继续上传，点击「取消」重新选择类型。';

  function warnIfCoursewareType(sel) {
    if (!sel || !sel.value || typeof MATERIAL_TYPES === 'undefined') return true;
    var picked = null;
    for (var i = 0; i < MATERIAL_TYPES.length; i++) {
      if (String(MATERIAL_TYPES[i].id) === String(sel.value)) { picked = MATERIAL_TYPES[i]; break; }
    }
    if (!picked || picked.name !== '课件') return true;
    if (confirm(COURSEWARE_WARN_MSG)) return true;
    sel.value = '';
    return false;
  }
  window.warnIfCoursewareType = warnIfCoursewareType;

  // ── SPA 干净 URL 路由（v=171）：每个视图对应一个可分享/可刷新/可返回的路径 ──
  // 静态视图名 → 路径；explorer/userPublic/fileDetail 是动态路径，在 routeToPath 里单独处理；
  // drawer 是叠在当前视图上的浮层，不占 URL。
  var VIEW_ROUTES = { home: '/', about: '/about', tutorial: '/tutorial',
    announcements: '/announcements', broad: '/broad', rankings: '/rankings',
    recentAll: '/recent', recommendations: '/recommendations', leaderboard: '/leaderboard', profile: '/profile',
    myuploads: '/uploads', mydownloads: '/downloads', myfavorites: '/favorites',
    admin: '/manage', notif: '/notifications', newCourse: '/new-course', qa: '/qa',
    qaCompose: '/qa/compose', timetable: '/timetable', search: '/search', upload: '/upload' };

  // state = { view, expPath, userId, fileId, ... } → 路径字符串；返回 null 表示保持当前 URL
  function _appendEduQuery(url) {
    if (!url || typeof isPeekingUndergrad !== 'function' || !isPeekingUndergrad()) return url;
    if (/[?&]edu=undergrad(?:&|$)/.test(url)) return url;
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'edu=undergrad';
  }

  function routeToPath(view, state) {
    if (view === 'explorer') {
      var p = (state && state.expPath) || [];
      var ep = p.length ? '/explorer/' + p.map(encodeURIComponent).join('/') : '/explorer';
      if (state && state.directCourse && state.directCourse.code) {
        ep = ep + '?course=' + encodeURIComponent(state.directCourse.code);
      }
      return _appendEduQuery(ep);
    }
    // 资料广场：目录范围与筛选/分页全部进 URL，刷新、分享和返回可恢复。
    if (view === 'plaza') {
      var pp = '/plaza';
      var pq = [];
      if (state && state.categoryId) pq.push('category_id=' + parseInt(state.categoryId, 10));
      if (state && state.q) pq.push('q=' + encodeURIComponent(String(state.q).slice(0, 200)));
      if (state && state.materialType) pq.push('material_type=' + parseInt(state.materialType, 10));
      if (state && state.teacher) pq.push('teacher=' + encodeURIComponent(state.teacher));
      if (state && state.format) pq.push('format=' + encodeURIComponent(state.format));
      if (state && state.favorites) pq.push('favorites=1');
      if (state && state.sort && state.sort !== 'smart') pq.push('sort=' + encodeURIComponent(state.sort));
      if (state && state.page && state.page > 1) pq.push('page=' + parseInt(state.page, 10));
      return _appendEduQuery(pq.length ? pp + '?' + pq.join('&') : pp);
    }
    if (view === 'userPublic') return state && state.userId ? '/user/' + state.userId : null;
    if (view === 'timetable' && state && state.userId) return '/timetable/user/' + state.userId;
    if (view === 'fileDetail') return state && state.fileId ? '/file/' + state.fileId : null;
    if (view === 'drawer') return null;
    // qaCompose 动态子路径：/qa/compose[/<type>[/<action>[/<id>]]]，可分享/可刷新（v175）
    // S01：回答创建路径携带所属问题 qid（/qa/compose/answer/create/<qid>），编辑才用 aid
    if (view === 'qaCompose') {
      var qp = '/qa/compose';
      if (state && state.type) {
        qp += '/' + state.type;
        if (state.action) {
          qp += '/' + state.action;
          var qpid = 0;
          if (state.type === 'answer') {
            qpid = state.action === 'edit' ? (state.aid || 0) : (state.qid || 0);
          } else {
            qpid = state.qid || 0;
          }
          if (qpid) qp += '/' + qpid;
        }
      }
      return qp;
    }
    // F05：问题详情独立地址 /qa/questions/{id}（可分享/刷新/新标签）；
    // 回答命中带 #answer-{aid} 锚点；列表条件放查询参数（F02）
    if (view === 'qa') {
      if (state && state.qaId) {
        var qdp = '/qa/questions/' + state.qaId;
        if (state.answerId) qdp += '#answer-' + state.answerId;
        return qdp;
      }
      var qlist = '/qa';
      var qparams = [];
      if (state && state.tagL1) qparams.push('scope=' + encodeURIComponent(state.tagL1));
      if (state && state.tagL2) qparams.push('topic=' + encodeURIComponent(state.tagL2));
      if (state && state.qaStatus && state.qaStatus !== 'all') qparams.push('status=' + encodeURIComponent(state.qaStatus));
      if (state && state.sort && state.sort !== 'default') qparams.push('sort=' + encodeURIComponent(state.sort));
      if (state && state.page && state.page > 1) qparams.push('page=' + state.page);
      if (qparams.length) qlist += '?' + qparams.join('&');
      return qlist;
    }
    if (view === 'rankings' && state && state.rankingType === 'favorite') return '/rankings?type=favorite';
    if (view === 'rankings' && state && state.rankingType === 'trending') {
      var rp = '/rankings?type=trending';
      if (['downloads', 'favorites', 'previews'].indexOf(state.trendingMetric) !== -1) rp += '&metric=' + state.trendingMetric;
      if (Number(state.trendingDays) === 30) rp += '&days=30';
      return rp;
    }
    // 独立搜索结果页（v=350）：/search?q=&type=&筛选=&page=&sort=，缺省参数省略，
    // 序列化顺序固定；全部页只保留 q/type
    if (view === 'search') {
      var sp = '/search';
      var sq = [];
      var qRaw = state && state.searchQuery ? String(state.searchQuery) : '';
      if (qRaw) sq.push('q=' + encodeURIComponent(qRaw));
      var sType = (state && state.searchType) || 'all';
      if (sType !== 'all') sq.push('type=' + encodeURIComponent(sType));
      var sf = (state && state.searchFilters) || {};
      if (sType === 'course' || sType === 'material') {
        if (sf.course_type) sq.push('course_type=' + encodeURIComponent(sf.course_type));
        if (sf.college) sq.push('college=' + parseInt(sf.college, 10));
      }
      if (sType === 'material') {
        if (sf.material_type) sq.push('material_type=' + parseInt(sf.material_type, 10));
        if (sf.format) sq.push('format=' + encodeURIComponent(sf.format));
      }
      if (sType === 'qa') {
        if (sf.tag_l1) sq.push('tag_l1=' + parseInt(sf.tag_l1, 10));
        if (sf.tag_l2) sq.push('tag_l2=' + parseInt(sf.tag_l2, 10));
      }
      if (sType !== 'all') {
        var sSort = state && state.searchSort;
        if (sSort && !(sType === 'course' && sSort === 'relevance') &&
            !(sType === 'material' && sSort === 'relevance') &&
            !(sType === 'qa' && sSort === 'default')) {
          sq.push('sort=' + encodeURIComponent(sSort));
        }
      }
      if (state && state.searchPage && state.searchPage > 1) sq.push('page=' + state.searchPage);
      if (sq.length) sp += '?' + sq.join('&');
      return _appendEduQuery(sp);
    }
    return VIEW_ROUTES[view] || null;
  }

  // pathname → { view, expPath?/userId?/fileId? }；不认识的路径返回 null
  function parseRoute(path) {
    if (!path) path = location.pathname;
    try {
      var rootSp = new URLSearchParams(location.search);
      if (rootSp.get('edu') === 'undergrad') {
        if (typeof currentUser !== 'undefined' && currentUser) {
          if (isGraduateIdentity()) setPeekingUndergrad(true);
        } else {
          window._bnuPendingPeekEdu = true;
        }
      }
    } catch (e) { /* URLSearchParams 不可用时忽略 */ }
    if (path === '/') return { view: 'home' };
    var segs = path.split('/').filter(Boolean).map(decodeURIComponent);
    var head = segs[0];
    if (head === 'explorer') {
      var expSegs = segs.slice(1);
      if (expSegs[0] === '公共课') expSegs[0] = '通识课';
      var expRoute = { view: 'explorer', expPath: expSegs };
      try {
        var esp = new URLSearchParams(location.search);
        var dCode = (esp.get('course') || '').trim();
        if (dCode) {
          expRoute.directCourse = {
            code: dCode,
            name: segs[segs.length - 1] || dCode,
            type: expSegs[0] === '通识课' ? '通识课' : '专业课',
          };
        }
      } catch (e) { /* URLSearchParams 不可用时保留普通目录路由 */ }
      return expRoute;
    }
    if (head === 'plaza') {
      var plazaRoute = {
        view: 'plaza', categoryId: null, q: '',
        materialType: null, teacher: '', format: '', favorites: false,
        sort: 'smart', page: 1,
      };
      try {
        var psp = new URLSearchParams(location.search);
        var pcid = parseInt(psp.get('category_id'), 10);
        if (pcid >= 1) plazaRoute.categoryId = pcid;
        var pqRaw = (psp.get('q') || '').trim();
        if (pqRaw) plazaRoute.q = pqRaw.slice(0, 200);
        var pmt = parseInt(psp.get('material_type'), 10);
        if (pmt >= 1) plazaRoute.materialType = pmt;
        plazaRoute.teacher = (psp.get('teacher') || '').trim().slice(0, 100);
        var pfmt = (psp.get('format') || '').toLowerCase().replace(/^\./, '').trim().slice(0, 20);
        if (pfmt) plazaRoute.format = pfmt;
        plazaRoute.favorites = psp.get('favorites') === '1' || psp.get('favorites') === 'true';
        var pSort = psp.get('sort') || '';
        if (pSort === 'smart' || pSort === 'downloads' || pSort === 'favorites' || pSort === 'latest') plazaRoute.sort = pSort;
        var pPage = parseInt(psp.get('page'), 10);
        if (pPage >= 1) plazaRoute.page = pPage;
      } catch (e) { /* URLSearchParams 不可用时保持缺省 */ }
      return plazaRoute;
    }
    if (head === 'user') {
      var uid = parseInt(segs[1], 10);
      return uid ? { view: 'userPublic', userId: uid } : null;
    }
    if (head === 'file') {
      var fid = parseInt(segs[1], 10);
      return fid ? { view: 'fileDetail', fileId: fid } : null;
    }
    if (head === 'timetable' && segs[1] === 'user') {
      var timetableUid = parseInt(segs[2], 10);
      return timetableUid ? { view: 'timetable', userId: timetableUid } : null;
    }
    // /qa 深链必须在通用 VIEW_ROUTES 查找前处理，否则被 /qa 吃掉（v175）
    if (head === 'qa') {
      // F05：问题详情独立地址 /qa/questions/{id}
      if (segs[1] === 'questions') {
        var qdetailId = parseInt(segs[2], 10);
        return { view: 'qa', qaId: qdetailId || undefined };
      }
      if (segs[1] === 'compose') {
        var cm = { view: 'qaCompose' };
        if (segs[2]) cm.type = segs[2];
        if (segs[3]) cm.action = segs[3];
        if (segs[3] && segs[4]) {
          var cmid = parseInt(segs[4], 10);
          if (cmid) {
            // S01：回答编辑路径的 id 是 aid；回答创建路径的 id 是所属问题 qid
            if (segs[2] === 'answer') cm[segs[3] === 'edit' ? 'aid' : 'qid'] = cmid;
            else cm.qid = cmid;
          }
        }
        return cm;
      }
      // F02：/qa 列表查询参数恢复筛选条件（scope/topic/sort/page）
      var qroute = { view: 'qa' };
      try {
        var qsp = new URLSearchParams(location.search);
        var scope = qsp.get('scope');
        var topic = qsp.get('topic');
        var sort = qsp.get('sort');
        var page = qsp.get('page');
        if (scope) qroute.tagL1 = scope;
        if (topic) qroute.tagL2 = topic;
        if (['open', 'done'].indexOf(qsp.get('status')) >= 0) qroute.qaStatus = qsp.get('status');
        if (sort) qroute.sort = sort;
        if (page) qroute.page = parseInt(page, 10) || 1;
      } catch (e) { /* URLSearchParams 不可用时忽略查询参数 */ }
      return qroute;
    }
    // /search 独立搜索结果页：URL 给出完整缺省状态（动态路由，URL 优先，
    // session 同名字段不覆盖缺省值）；非法枚举/数字/不适用筛选回缺省值
    if (head === 'search') {
      var searchRoute = {
        view: 'search',
        searchQuery: '',
        searchType: 'all',
        searchPage: 1,
        searchSort: 'relevance',
        searchFilters: {
          course_type: '', college: null,
          material_type: null, format: '',
          tag_l1: null, tag_l2: null,
        },
      };
      try {
        var ssp = new URLSearchParams(location.search);
        var srq = (ssp.get('q') || '').trim();
        if (srq) searchRoute.searchQuery = srq.slice(0, 200);
        var srType = ssp.get('type') || 'all';
        if (['all', 'course', 'material', 'qa'].indexOf(srType) === -1) srType = 'all';
        searchRoute.searchType = srType;
        var srPage = parseInt(ssp.get('page'), 10);
        if (srPage >= 1) searchRoute.searchPage = srPage;
        var sf = searchRoute.searchFilters;
        var srCourseType = ssp.get('course_type') || '';
        if (srCourseType === 'major' || srCourseType === 'general') sf.course_type = srCourseType;
        var srCollege = parseInt(ssp.get('college'), 10);
        if (srCollege >= 1) sf.college = srCollege;
        var srMt = parseInt(ssp.get('material_type'), 10);
        if (srMt >= 1) sf.material_type = srMt;
        var srFmt = (ssp.get('format') || '').toLowerCase().replace(/^\./, '');
        if (srFmt) sf.format = srFmt;
        var srL1 = parseInt(ssp.get('tag_l1'), 10);
        if (srL1 >= 1) sf.tag_l1 = srL1;
        var srL2 = parseInt(ssp.get('tag_l2'), 10);
        if (srL2 >= 1) sf.tag_l2 = srL2;
        var srSort = ssp.get('sort') || '';
        var sortOk = (srType === 'course' && (srSort === '' || srSort === 'relevance' || srSort === 'name')) ||
          (srType === 'material' && (srSort === '' || ['relevance', 'latest', 'downloads'].indexOf(srSort) >= 0)) ||
          (srType === 'qa' && (srSort === '' || srSort === 'default' || srSort === 'latest'));
        searchRoute.searchSort = sortOk && srSort ? srSort : (srType === 'qa' ? 'default' : 'relevance');
        // 不适用筛选回缺省：全部页不保留类型筛选
        if (srType === 'all') {
          searchRoute.searchFilters = {
            course_type: '', college: null,
            material_type: null, format: '',
            tag_l1: null, tag_l2: null,
          };
          searchRoute.searchSort = 'relevance';
          searchRoute.searchPage = 1;
        }
      } catch (e) { /* URLSearchParams 不可用时保持缺省 */ }
      return searchRoute;
    }
    var v = Object.keys(VIEW_ROUTES).find(function(k) { return VIEW_ROUTES[k] === '/' + head; });
    return v ? { view: v } : null;
  }

  // ── 校内文件加速站（不新增按钮；可用时只替换下载目标） ──
  var _accelConfig = null;
  var _accelConfigPromise = null;
  var _accelBase = '';
  var _accelAvailable = false;
  var _accelLastOkAt = 0;
  var _accelQuickProbePromise = null;
  var _accelPermissionBlocked = false;
  var _ACCEL_OK_CACHE_TTL = 2 * 60 * 1000;
  var _ACCEL_FAILURE_CACHE_TTL = 60 * 1000;
  var _ACCEL_FRESH_MS = 15 * 1000;

  // Chrome Private Network Access 要求发起方为安全上下文（HTTPS 或 localhost）。
  // 从 http://<公网域名> 探测私网地址会被浏览器直接拦截，因此直接视为不可用，
  // 静默回退公网下载，避免控制台报错和无意义的预检请求。
  function _accelSecureContext() {
    return typeof window === 'undefined' || window.isSecureContext !== false;
  }

  function _accelCached() {
    try {
      var raw = sessionStorage.getItem('bnusparks_accel_ok');
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || typeof data.ok !== 'boolean' || !data.base) return null;
      var ttl = data.ok ? _ACCEL_OK_CACHE_TTL : _ACCEL_FAILURE_CACHE_TTL;
      if (Date.now() - (data.at || 0) > ttl) return null;
      return data;
    } catch (e) { return null; }
  }

  function _saveAccelCache(ok) {
    var now = Date.now();
    _accelAvailable = !!ok;
    _accelLastOkAt = ok ? now : 0;
    try {
      sessionStorage.setItem('bnusparks_accel_ok', JSON.stringify({
        ok: _accelAvailable, base: _accelBase, at: now,
      }));
    } catch (e) {}
    return _accelAvailable;
  }

  function _probeHealthzQuick(timeoutMs) {
    if (!_accelBase || !_accelSecureContext()) return Promise.resolve(false);
    var controller = new AbortController();
    var timer = setTimeout(function() { controller.abort(); }, timeoutMs || 1500);
    return fetch(_accelBase + '/healthz', {
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal,
      // Chrome 142+ / Edge 143+ 的 Local Network Access：公网域名解析到私网
      // 地址时必须显式声明目标地址空间，否则会被当作 unknown 地址空间直接
      // 拒绝，而且不会弹出授权提示。其它浏览器会忽略这个非标准选项。
      targetAddressSpace: 'local',
    }).then(function(resp) {
      if (!resp.ok) return false;
      // 校园网未认证时 Captive Portal 会用 200 HTML 冒充成功，
      // 必须校验固定 JSON 标识后才认为加速站可用。
      return resp.json().then(function(data) {
        return !!(data && data.ok === true && data.service === 'bnusparks-accelerator');
      });
    }).catch(function() {
      return false;
    }).then(function(ok) {
      clearTimeout(timer);
      return !!ok;
    });
  }

  function loadAcceleratorConfig() {
    if (_accelConfigPromise) return _accelConfigPromise;
    _accelConfigPromise = fetch('/api/accelerator/config/', { cache: 'no-store' })
      .then(function(resp) { return resp.json(); })
      .then(function(payload) {
        var data = (payload && payload.ok && payload.data) || {};
        _accelConfig = data;
        _accelBase = (data.base_url || '').replace(/\/+$/, '');
        return data;
      })
      .catch(function() {
        _accelConfig = { enabled: false, base_url: '' };
        _accelBase = '';
        return _accelConfig;
      });
    return _accelConfigPromise;
  }

  function probeAccelerator(force) {
    return loadAcceleratorConfig().then(function(config) {
      if (!config || !config.enabled || !_accelBase || !_accelSecureContext()) {
        _accelAvailable = false;
        _accelLastOkAt = 0;
        return false;
      }
      var cached = !force && _accelCached();
      if (cached && cached.base === _accelBase) {
        _accelAvailable = !!cached.ok;
        _accelLastOkAt = cached.ok ? (cached.at || 0) : 0;
        return _accelAvailable;
      }
      return _accelLocalNetworkState().then(function(state) {
        // 没有用户手势时不在 LNA 浏览器里探测：既不会弹授权，也会污染失败缓存。
        if (state === 'prompt' || state === 'denied') return false;
        return _probeHealthzQuick(1500).then(function(ok) {
          return _saveAccelCache(ok);
        });
      });
    });
  }

  // 本地网络访问授权状态：Chrome 145+ 使用 local-network；旧版合并名
  // local-network-access 在部分版本查询会导致渲染进程崩溃，不能使用。
  function _accelLocalNetworkState() {
    if (typeof navigator === 'undefined' || !navigator.permissions ||
        typeof navigator.permissions.query !== 'function') {
      _accelPermissionBlocked = false;
      return Promise.resolve('unsupported');
    }
    try {
      return navigator.permissions.query({ name: 'local-network' }).then(function(status) {
        var state = (status && status.state) || 'unsupported';
        _accelPermissionBlocked = state === 'denied';
        return state;
      }).catch(function() {
        _accelPermissionBlocked = false;
        return 'unsupported';
      });
    } catch (e) {
      _accelPermissionBlocked = false;
      return Promise.resolve('unsupported');
    }
  }

  function _ensureAcceleratorFresh() {
    if (!_accelBase || !_accelSecureContext()) {
      _accelPermissionBlocked = false;
      return Promise.resolve(false);
    }
    if (_accelQuickProbePromise) return _accelQuickProbePromise;
    _accelQuickProbePromise = _accelLocalNetworkState().then(function(state) {
      _accelPermissionBlocked = state === 'denied';
      if (state === 'denied') return false;
      if (isAcceleratorAvailable() && _accelLastOkAt &&
          Date.now() - _accelLastOkAt < _ACCEL_FRESH_MS) {
        return true;
      }
      if (state !== 'granted') {
        var cachedFail = !isAcceleratorAvailable() ? _accelCached() : null;
        if (cachedFail && cachedFail.base === _accelBase && !cachedFail.ok) {
          return false;
        }
      }
      // 首次点击下载会带上用户手势，浏览器可以弹出本地网络授权提示；
      // 已授权或不支持 LNA 的浏览器沿用快速探活。prompt 态只等 5 秒：
      // 授权框就在屏幕上，愿意批准的用户 1~3 秒内就会点；等太久只会让
      // 首次下载长时间无反馈。超时先走公网把文件给到，授权持久生效，
      // 下次点击（哪怕 60 秒失败缓存内）会以 granted 态快速探活并走加速。
      return _probeHealthzQuick(state === 'prompt' ? 5000 : 800).then(function(ok) {
        if (ok) return true;
        // 用户刚在授权弹窗里点“拒绝”时，重新读取状态，本次就弹出说明。
        return _accelLocalNetworkState().then(function(latest) {
          _accelPermissionBlocked = latest === 'denied';
          return false;
        });
      });
    }).then(function(ok) {
      _accelQuickProbePromise = null;
      return _saveAccelCache(!!ok);
    }, function() {
      _accelQuickProbePromise = null;
      return _saveAccelCache(false);
    });
    return _accelQuickProbePromise;
  }

  function initAccelerator() {
    var cached = _accelSecureContext() ? _accelCached() : null;
    if (cached && cached.base) {
      _accelBase = cached.base;
      _accelAvailable = !!cached.ok;
      _accelLastOkAt = cached.ok ? (cached.at || 0) : 0;
    }
    // 页面加载时没有用户手势，Chrome/Edge 的本地网络授权会被静默拒绝；
    // 这里只加载配置，首次点击下载时再探活（见 _ensureAcceleratorFresh）。
    return loadAcceleratorConfig().then(function() {
      return _accelAvailable;
    }, function() {
      return false;
    });
  }

  function isAcceleratorAvailable() {
    return !!_accelAvailable;
  }

  function forgetAccelerator() {
    _accelAvailable = false;
    _accelLastOkAt = 0;
    try { sessionStorage.removeItem('bnusparks_accel_ok'); } catch (e) {}
  }

  window.BnuAccelerator = {
    init: initAccelerator,
    refresh: function() { return probeAccelerator(true); },
    isAvailable: isAcceleratorAvailable,
    forget: forgetAccelerator,
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('online', function() { _accelLastOkAt = 0; probeAccelerator(true); });
    if (typeof navigator !== 'undefined' && navigator.connection && typeof navigator.connection.addEventListener === 'function') {
      navigator.connection.addEventListener('change', function() { _accelLastOkAt = 0; probeAccelerator(true); });
    }
  }

  function _triggerDownloadUrl(url, fileName) {
    var a = document.createElement('a');
    a.href = url;
    a.download = fileName || '';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function _extractGateTargetFromTrigger(event, fallbackEl) {
    var anchor = event && event.currentTarget
      ? event.currentTarget
      : (event && event.target && event.target.closest ? event.target.closest('.rankings-item, .home-material, a') : null);
    if (!anchor && fallbackEl && fallbackEl.closest) {
      anchor = fallbackEl.closest('.rankings-item, .home-material, tr, .course-card');
    }
    if (!anchor) return '';
    var labelEl = anchor.querySelector('.ri-title, strong, .home-material-main a') || anchor;
    return (labelEl.textContent || '').trim();
  }

  // ── 下载处理（含限额梯度提醒） ──
  function handleDownloadClick(fileId, el, event) {
    event.preventDefault();
    event.stopPropagation();

    // 未登录：非单纯浏览操作 → 弹登录弹窗
    if (!currentUser) {
      var targetTitle = _extractGateTargetFromTrigger(event, el);
      showLoginModal(targetTitle ? { targetLabel: targetTitle } : undefined);
      return;
    }

    // 限额梯度提醒（limit 从后端实时读；limit<0 表示不限量角色，跳过提醒）
    if (currentUser.daily_download_remaining !== undefined && currentUser.daily_download_limit >= 0) {
      var limit = currentUser.daily_download_limit || 15;
      var used = limit - currentUser.daily_download_remaining;
      if (used >= Math.min(10, limit)) {
        if (!confirm('温馨提醒：今日已下载 ' + used + ' 次，接近当日上限。请考虑一下平台的维护成本，珍惜每一次下载。\n\n点击「确定」继续下载。')) {
          return;
        }
      }
    }

    // 乐观递增前端下载计数（仅在文件表格内有效）
    var tr = el.closest('tr');
    if (tr) { var c = tr.querySelector('.ft-dlcount'); if (c) { var m = c.textContent.match(/(\d+)/); if (m) { c.textContent = parseInt(m[1]) + 1; } } }

    // 即时反馈：按钮显示加载状态。加速站开启时首次点击要等探活（最长 5 秒），
    // 反馈时长盖过探测窗口，避免等待中按钮恢复可点、诱发重复点击。
    _showDownloadFeedback(el, (_accelBase && _accelConfig && _accelConfig.enabled) ? 6000 : 3000);

    // 直接触发浏览器原生下载（流式写入磁盘，无 fetch+blob 内存问题）
    doDirectDownload(fileId);
  }

  // ── 下载按钮即时反馈 ──
  function _showDownloadFeedback(el, holdMs) {
    if (!el) return;
    var originalHtml = el.innerHTML;
    setIconText(el, 'clock', '');
    el.style.pointerEvents = 'none';
    setTimeout(function() {
      el.innerHTML = originalHtml;
      el.style.pointerEvents = '';
    }, holdMs || 3000);
  }

  // ── 直接下载（短时令牌替代 JWT 放入 URL，避免 JWT 泄露到日志） ──
  async function doDirectDownload(fileId, fileName) {
    var token = getAuthToken();
    if (!token) { showLoginModal(); return; }

    // 校内已启用时并发验证 /healthz 与取票（首次点击会触发本地网络授权）；
    // 探活失败时复用同一 ticket 的 public_url 走主站下载，零额外往返。
    if (_accelBase && _accelConfig && _accelConfig.enabled) {
      try {
        var ticketPromise = api('/api/files/' + fileId + '/accelerate-ticket/', { method: 'POST' });
        var healthPromise = _ensureAcceleratorFresh();
        var ticket = await ticketPromise;
        var accelOk = await healthPromise;
        if (ticket && ticket.url && accelOk) {
          _triggerDownloadUrl(ticket.url, fileName);
          return;
        }
        if (ticket && ticket.public_url) {
          _triggerDownloadUrl(ticket.public_url, fileName);
          return;
        }
      } catch (ticketErr) {
        if (ticketErr && ticketErr.status === 401) { showLoginModal(); return; }
        if (ticketErr && (ticketErr.status === 403 || ticketErr.status === 409)) {
          alert(ticketErr.message || '该文件暂不可下载，请稍后重试');
          return;
        }
        // 网络错误/加速站异常：清掉可用缓存，继续走公网普通下载。
        forgetAccelerator();
      }
    }

    try {
      var resp = await fetch('/api/files/' + fileId + '/download-token/', {
        headers: { 'Authorization': 'Bearer ' + token }
      });
      var data = await resp.json();
      if (!data.ok) throw new Error(data.error || '获取下载令牌失败');
      var dtoken = data.data.token;
      var url = '/api/files/' + fileId + '/download/?dtoken=' + encodeURIComponent(dtoken);
      _triggerDownloadUrl(url, fileName);
    } catch (err) {
      alert('下载失败：' + err.message);
    }
  }

  // ── 批量下载辅助 ──
  var _selectedIds = {};

  function updateBatchDlBar() {
    var count = Object.keys(_selectedIds).length;
    var countEl = document.getElementById('selectedCount');
    if (countEl) countEl.textContent = '已选 ' + count + ' 个';
    var btn = document.getElementById('batchDlBtn');
    if (btn) btn.disabled = count === 0;
    // 更新表头计数（已选 X / 总可见）
    var headCount = document.getElementById('selectedCountHead');
    if (headCount) {
      var tbody = document.getElementById('fileTableBody');
      var total = tbody ? tbody.querySelectorAll('.dl-chk').length : 0;
      headCount.textContent = count + '/' + total;
    }
    // 移动端资料行布局：同步「已选 N 份」、底部「下载所选（N）」与全选框
    var mfCount = document.getElementById('mfSelectedCount');
    if (mfCount) mfCount.textContent = '已选 ' + count + ' 份';
    var mfBtn = document.getElementById('mfBatchDlBtn');
    if (mfBtn) {
      mfBtn.disabled = count === 0;
      mfBtn.innerHTML = iconSvg('arrow-down') + '下载所选（' + count + '）';
    }
    var mfAll = document.getElementById('mfSelectAllChk');
    if (mfAll) {
      var mlist = document.getElementById('mfFileList');
      if (mlist) {
        var chks = mlist.querySelectorAll('.dl-chk');
        var on = 0;
        chks.forEach(function (c) { if (c.checked) on++; });
        mfAll.checked = chks.length > 0 && on === chks.length;
      }
    }
  }

  function toggleSelectAll(source) {
    var checked = source.checked;
    var tbody = document.getElementById('fileTableBody');
    tbody.querySelectorAll('.dl-chk').forEach(function(c) {
      c.checked = checked;
      var fid = parseInt(c.getAttribute('data-fid'));
      if (fid) {
        if (checked) _selectedIds[fid] = true;
        else delete _selectedIds[fid];
      }
    });
    updateBatchDlBar();
  }

  function onDlChkChange(el) {
    var fid = parseInt(el.getAttribute('data-fid'));
    if (fid) {
      if (el.checked) _selectedIds[fid] = true;
      else delete _selectedIds[fid];
    }
    updateBatchDlBar();
  }

  function batchDownloadSelected() {
    var selected = Object.keys(_selectedIds).map(Number);
    if (!selected.length) { alert('请先选择文件'); return; }
    // 移动端底部主按钮与桌面批量工具条共用同一流程
    var btn = document.getElementById('batchDlBtn') || document.getElementById('mfBatchDlBtn');
    var doneLabel = document.getElementById('mfBatchDlBtn') ? '下载所选' : '下载选中';
    if (btn) { setIconText(btn, 'clock', '下载中 0/' + selected.length); btn.disabled = true; }
    var done = 0;
    selected.reduce(function(promise, fid, idx) {
      return promise.then(function() {
        return new Promise(function(resolve) {
          doDirectDownload(fid);
          done++;
          if (btn) setIconText(btn, 'clock', '下载中 ' + done + '/' + selected.length);
          // 每个文件下载间隔 500ms，避免浏览器拦截
          setTimeout(resolve, 500);
        });
      });
    }, Promise.resolve()).then(function() {
      if (btn) { setIconText(btn, 'arrow-down', doneLabel); btn.disabled = false; }
    }).catch(function() {
      if (btn) { setIconText(btn, 'arrow-down', doneLabel); btn.disabled = false; }
    });
  }

  // ── 批量删除（管理模式） ──
  function batchDeleteSelected() {
    var selected = Object.keys(_selectedIds).map(Number);
    if (!selected.length) { alert('请先选择文件'); return; }
    var reason = '';
    // 非本人操作需填理由
    if (!confirm('确定删除选中的 ' + selected.length + ' 个文件？')) return;
    var btn = document.getElementById('batchDeleteBtn');
    if (btn) { btn.disabled = true; setIconText(btn, 'clock', '处理中…'); }
    api('/api/files/batch-delete/', { method: 'POST', body: { file_ids: selected, reason: reason } }).then(function(result) {
      alert('已删除 ' + (result.deleted || 0) + ' 个文件' + (result.errors && result.errors.length ? '，' + result.errors.length + ' 个失败' : ''));
      // 刷新当前视图（课程树 fileCount 同步更新）
      if (typeof clearUserPublicCache === 'function') clearUserPublicCache();
      if (typeof refreshCourseTree === 'function') refreshCourseTree();
      renderExplorer();
    }).catch(function(err) {
      alert('批量删除失败：' + err.message);
      if (btn) { btn.disabled = false; setIconText(btn, 'trash', '删除选中'); }
    });
  }

  // ── 批量编辑（管理模式） ──
  function showBatchEditDialog() {
    var selected = Object.keys(_selectedIds).map(Number);
    if (!selected.length) { alert('请先选择文件'); return; }
    var overlay = document.createElement('div');
    overlay.className = 'admin-reject-overlay';
    overlay.innerHTML =
      '<div class="admin-reject-dialog" style="max-width:420px">' +
        '<h3>' + iconSvg('edit') + ' 批量编辑选中文件</h3>' +
        '<p style="font-size:0.8rem;color:var(--text-muted);margin:4px 0 12px">将统一应用到选中的 ' + selected.length + ' 个文件</p>' +
        '<div style="margin-bottom:10px"><label style="font-size:0.85rem;display:block;margin-bottom:4px">任课教师</label>' +
          '<input type="text" id="batchEditTeacher" placeholder="留空不修改" style="width:100%;padding:8px;border-radius:6px;border:1px solid var(--border-light);font-size:0.85rem;box-sizing:border-box"></div>' +
        '<div style="margin-bottom:10px"><label style="font-size:0.85rem;display:block;margin-bottom:4px">文件简介</label>' +
          '<textarea id="batchEditDesc" rows="3" placeholder="留空不修改" style="width:100%;padding:8px;border-radius:6px;border:1px solid var(--border-light);font-size:0.85rem;box-sizing:border-box;resize:vertical"></textarea></div>' +
        '<div style="margin-bottom:10px"><label style="font-size:0.85rem;display:block;margin-bottom:4px">资料类型</label>' +
        '<select id="batchEditType" style="width:100%;padding:8px;border-radius:6px;border:1px solid var(--border-light);font-size:0.85rem;box-sizing:border-box">' +
        '<option value="">留空不修改</option>' +
        (typeof MATERIAL_TYPES !== 'undefined' ? MATERIAL_TYPES.map(function(t){ return '<option value="' + t.id + '">' + t.name + '</option>'; }).join('') : '') +
        '</select></div>' +
        '<div class="ar-actions">' +
          '<button class="admin-btn admin-btn-primary" onclick="confirmBatchEdit(\'' + selected.join(',') + '\')">确认修改</button>' +
          '<button class="admin-btn admin-btn-secondary" onclick="_removeOverlay(this.closest(\'.admin-reject-overlay\'))">取消</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    overlay.onclick = function(e) { if (e.target === overlay) _removeOverlay(overlay); };
    lockScroll();
  }

  function confirmBatchEdit(fileIdsStr) {
    var teacher = document.getElementById('batchEditTeacher').value.trim();
    var description = document.getElementById('batchEditDesc').value.trim();
    var batchType = (document.getElementById('batchEditType') || {}).value || '';
    if (!teacher && !description && !batchType) { alert('请至少填写一项修改内容'); return; }
    var body = { file_ids: fileIdsStr.split(',').map(Number) };
    if (teacher) body.teacher = teacher;
    if (description) body.description = description;
    if (batchType) body.material_type_id = parseInt(batchType);
    var overlay = document.querySelector('.admin-reject-overlay');
    api('/api/files/batch-edit/', { method: 'POST', body: body }).then(function(result) {
      _removeOverlay(overlay);
      alert('已更新 ' + (result.updated || 0) + ' 个文件');
      renderExplorer();
    }).catch(function(err) {
      alert('批量编辑失败：' + err.message);
    });
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/`/g, '&#96;');
  }

  // JS 字符串字面量转义：用于内联 onclick 属性里单引号包裹的 JS 字符串参数。
  // 注意：HTML 实体转义（&#39;）在 onclick 场景会被浏览器解码回 '，仍可注入
  // （…' + esc(x) + '… → …');alert(1)…），所以此处必须用 JS 反斜杠转义：
  //   '  → \'  （保持 JS 字符串闭合）
  //   \  → \\  （防止攻击者用 \ 抵消我们的转义）
  //   "  → &quot;  （HTML 属性安全，解码为 " 在 JS 单引号串内无害）
  //   &  → &amp;  （同上）
  function escJs(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n');
  }

  function formatFileSize(bytes) {
    if (!bytes) return '未知';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }

  /* ═══════════════════════════════════════════════════════════
     搜索（v=350：顶栏搜索进入独立结果页 /search，不再弹结果浮层。
     上传选课的课程选择浮层（views.js openCourseSearchUpload）与本入口
     无关，继续使用旧 /api/search/ v1 接口。）
     ═══════════════════════════════════════════════════════════ */

  function setupSearch() {
    const input = document.querySelector('.search-box input');
    const btn = document.querySelector('.search-box button');
    if (!input) return;
    if (input.maxLength > 0) input.maxLength = 200;
    function go() {
      // 中文输入法确认文字的 Enter 不触发搜索
      if (go._composing) return;
      const q = input.value.trim();
      if (!q) return;
      // 未登录保留旧政策：先登录，不开放访客搜索
      if (!currentUser) {
        showLoginModal({ targetLabel: '搜索：' + q });
        return;
      }
      // 问答区视图内提交默认搜问答类型；其余进入全部聚合
      var type = (typeof isQaViewActive === 'function' && isQaViewActive()) ? 'qa' : 'all';
      if (typeof showSearch === 'function') {
        showSearch({ q: q, type: type });
      }
    }
    input.addEventListener('compositionstart', function () { go._composing = true; });
    input.addEventListener('compositionend', function () { go._composing = false; });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing) go();
    });
    if (btn) btn.addEventListener('click', go);
  }

  /* ═══════════════════════════════════════════════════════════
     统计
     ═══════════════════════════════════════════════════════════ */

  var _statsPromise = null;

  // 首页、排行榜和最近上传的每一行都是具体资料，始终按文件 ID 打开。
  function openListedMaterial(event, fileId) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (!currentUser) {
      var targetTitle = _extractGateTargetFromTrigger(event);
      showLoginModal(targetTitle ? { targetLabel: targetTitle } : undefined);
      return;
    }
    if (!Number.isSafeInteger(fileId) || fileId <= 0) return;
    highlightFileId = null;
    returnState = null;
    showFileDetail({ id: fileId });
  }

  // 同一页面内只允许一个统计请求；首页切换/重复初始化时复用进行中的请求。
  function loadStats() {
    if (_statsPromise) return _statsPromise;
    var promise = _loadStats();
    _statsPromise = promise;
    promise.then(function() {
      if (_statsPromise === promise) _statsPromise = null;
    }, function() {
      if (_statsPromise === promise) _statsPromise = null;
    });
    return promise;
  }

  async function _loadStats() {
    if (typeof syncGeneralRootLabels === 'function') syncGeneralRootLabels();
    try {
      const s = await api('/api/stats/');
      const homeRankingLimit = 10;
      // v306：统计数字 count-up（reduced-motion 或同值时由 animateCount 直接落定）
      [['statColleges', s.college_with_data_count],
       ['statGeneral', s.general_with_data_count],
       ['statMajor', s.major_with_data_count]].forEach(function (pair) {
        var el = document.getElementById(pair[0]);
        if (!el) return;
        if (typeof animateCount === 'function' && typeof pair[1] === 'number') animateCount(el, pair[1]);
        else el.textContent = pair[1];
      });
      const pills = document.querySelectorAll('.stat-pill');
      if (pills.length >= 3) {
        pills[0].style.cursor = 'pointer';
        pills[0].onclick = function(e) { showAllCourses('专业课'); };
        pills[1].style.cursor = 'pointer';
        pills[1].onclick = function(e) { showAllCourses('通识课'); };
        pills[2].style.cursor = 'pointer';
        pills[2].onclick = function(e) { showAllCourses('专业课'); };
      }
      // 下载最多（左列）
      const topEl = document.getElementById('topDownloadedList');
      const homeTopDownloaded = (s.top_downloaded || []).slice(0, homeRankingLimit);
      if (topEl && homeTopDownloaded.length) {
        topEl.innerHTML = homeTopDownloaded.map(m =>
          '<a href="/file/' + Number(m.id) + '" class="hc-item" onclick="openListedMaterial(event,' + Number(m.id) + ')">' +
            '<div class="hc-item-left"><div class="hc-item-name">' + esc(m.title) + '</div><div class="hc-item-meta">' + esc(m.course_name || '') + (m.uploader_name ? ' · ' + esc(m.uploader_name) : '') + '</div></div>' +
            '<span class="hc-item-count">' + m.download_count + ' 次</span>' +
          '</a>'
        ).join('');
      } else {
        topEl.innerHTML = '<div class="hc-empty">暂无热门资料，做第一个上传者吧！</div>';
      }
      // 最近上传（右列）
      const recentEl = document.getElementById('recentUploadsList');
      const homeRecentUploads = (s.recent_uploads || []).slice(0, homeRankingLimit);
      if (recentEl && homeRecentUploads.length) {
        recentEl.innerHTML = homeRecentUploads.map(function(m) {
          var badge = '';
          if (m.review_status && m.review_status !== 'approved') {
            badge = '<span class="review-badge review-badge-' + m.review_status + '" style="margin-left:6px;font-size:0.7rem">' + (m.review_status === 'pending' ? '审核中' : '已驳回') + '</span>';
          }
          return '<a href="/file/' + Number(m.id) + '" class="hc-item" onclick="openListedMaterial(event,' + Number(m.id) + ')">' +
            '<div class="hc-item-left"><div class="hc-item-name">' + esc(m.title) + badge + '</div><div class="hc-item-meta">' + m.created_at + ' · ' + esc(m.course_name) + '</div></div>' +
            '<span class="hc-item-count">' + esc(m.uploader_name) + '</span>' +
          '</a>';
        }).join('');
      } else {
        recentEl.innerHTML = '<div class="hc-empty">暂无上传记录，快来上传第一份资料！</div>';
      }
    // Iter 7: 首页文件总数
      var totalCountEls = document.querySelectorAll('.total-material-count');
      totalCountEls.forEach(function(el){
        var total = s.material_count || 0;
        if (typeof animateCount === 'function' && typeof total === 'number') animateCount(el, total);
        else el.textContent = total;
      });
    } catch(e) {}
  }

  // ── v160 Phase3 · 共享图标集 ICONS ──
  // 统一 24×24 viewBox、stroke-width 1.6、currentColor；
  // SVG 本身不带 width/height，尺寸交给 CSS（.ico-nav / .login-icon svg / .es-icon svg 等）。
  window.ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><line x1="12" y1="4" x2="12" y2="20"/><path d="M8 8h3M8 11h3"/></svg>',
    building: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><rect x="5" y="4" width="6" height="17" rx="1"/><rect x="13" y="4" width="6" height="17" rx="1"/></svg>',
    trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v6a5 5 0 0 1-10 0V4z"/><path d="M7 5H4v2a3 3 0 0 0 3 3"/><path d="M17 5h3v2a3 3 0 0 1-3 3"/><path d="M12 15v5"/><path d="M8.5 21h7"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="7.5" r="3.5"/><path d="M5 21c1-3.5 4-5 7-5s6 1.5 7 5"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6"/><path d="M10 21a2 2 0 0 0 4 0"/></svg>',
    inbox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6l3.5-7z"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v11"/><path d="M6 11l6 6 6-6"/><path d="M4 20h16"/></svg>',
    upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V5"/><path d="M6 11l6-6 6 6"/><path d="M4 20h16"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polygon points="12,2 15.5,8.5 22,9.5 17,14 18.5,21 12,17.5 5.5,21 7,14 2,9.5 8.5,8.5"/></svg>',
    starFilled: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polygon points="12,2 15.5,8.5 22,9.5 17,14 18.5,21 12,17.5 5.5,21 7,14 2,9.5 8.5,8.5"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.5" y2="16.5"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h7l2 3h9v11H3V5z"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>'
  };

  // Shared flat icon sprite for controls and status labels across lazily loaded views.
  var UI_ICON_NAMES = 'alert archive arrow-down bell book bolt building calendar camera check check-circle clock close code comment document edit filter flag folder folder-open globe handshake help image info layers link lock mail megaphone mobile package pause pin question search shield sparkle star trash upload user users chart clipboard chevron-left chevron-right reply save refresh'.split(' ');

  function iconSvg(name, className) {
    if (UI_ICON_NAMES.indexOf(name) < 0) return '';
    var extraClasses = String(className || '').split(/\s+/).filter(function(token) {
      return /^[a-zA-Z0-9_-]+$/.test(token);
    });
    var classes = ['ui-icon'].concat(extraClasses).join(' ');
    return '<svg class="' + classes + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="#ui-icon-' + name + '"></use></svg>';
  }

  function setIconText(element, name, label) {
    if (!element) return;
    var template = document.createElement('template');
    template.innerHTML = iconSvg(name);
    element.replaceChildren(template.content.firstElementChild, document.createTextNode(String(label || '')));
  }

  var PEEK_UNDERGRAD_KEY = 'bnusparks_peek_undergrad';

  function isPlaceholderCourseCode(code) {
    return /^BNUX[0-9A-F]{16,}$/i.test(String(code || '').trim());
  }

  function formatDisplayCourseCode(code, fallback) {
    var value = String(code || '').trim();
    if (!value || isPlaceholderCourseCode(value)) return fallback || '';
    return value;
  }

  window.isPlaceholderCourseCode = isPlaceholderCourseCode;
  window.formatDisplayCourseCode = formatDisplayCourseCode;

  function isGraduateIdentity() {
    if (typeof currentUser === 'undefined' || !currentUser) return false;
    var level = currentUser.identity_education;
    if (level !== '硕士' && level !== '博士') return false;
    if (currentUser.course_navigation_education === '本科') return false;
    return true;
  }

  function isPeekingUndergrad() {
    if (!isGraduateIdentity()) {
      try { sessionStorage.removeItem(PEEK_UNDERGRAD_KEY); } catch (e) {}
      return false;
    }
    try { return sessionStorage.getItem(PEEK_UNDERGRAD_KEY) === '1'; }
    catch (e) { return false; }
  }

  function setPeekingUndergrad(enabled) {
    try {
      if (enabled && isGraduateIdentity()) sessionStorage.setItem(PEEK_UNDERGRAD_KEY, '1');
      else sessionStorage.removeItem(PEEK_UNDERGRAD_KEY);
    } catch (e) {}
  }

  function getEffectiveEducation() {
    if (!isGraduateIdentity() || isPeekingUndergrad()) return '本科';
    return currentUser.identity_education;
  }

  function getGeneralRootLabel() {
    return getEffectiveEducation() === '本科' ? '通识课' : '公共课';
  }

  function displayCategoryLabel(name) {
    return name === '通识课' ? getGeneralRootLabel() : (name || '');
  }

  function appendPeekEduParam(url) {
    if (!url || !isPeekingUndergrad()) return url;
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'edu=undergrad';
  }

  var _PEEK_ARROW_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>';

  function eduPeekBarHtml(mode) {
    if (!isGraduateIdentity() || isPeekingUndergrad()) return '';
    var level = currentUser.identity_education;
    var safeEsc = typeof esc === 'function' ? esc : escapeHtml;
    return '<div class="edu-peek-bar" role="region" aria-label="跨培养层次浏览提示">' +
      '<div class="edu-peek-info">' +
        '<span class="edu-peek-badge">提示</span>' +
        '<span class="edu-peek-text">' + safeEsc(level) + '板块仍在持续建设中，可先浏览本科目录寻找公共课或基础课资料</span>' +
      '</div>' +
      '<button type="button" class="edu-peek-btn" onclick="togglePeekUndergrad(true,\'' + safeEsc(mode || '') + '\')"><span>去看看本科板块</span>' + _PEEK_ARROW_SVG + '</button>' +
    '</div>';
  }

  function eduPeekTopBarHtml(mode) {
    if (!isGraduateIdentity() || !isPeekingUndergrad()) return '';
    var level = currentUser.identity_education;
    var safeEsc = typeof esc === 'function' ? esc : escapeHtml;
    return '<div class="edu-peek-bar edu-peek-bar--top is-peeking" role="status">' +
      '<div class="edu-peek-info">' +
        '<span class="edu-peek-badge is-active">本科视角</span>' +
        '<span class="edu-peek-text">正在临时浏览本科板块，未更改你的' + safeEsc(level) + '身份</span>' +
      '</div>' +
      '<button type="button" class="edu-peek-btn" onclick="togglePeekUndergrad(false,\'' + safeEsc(mode || '') + '\')"><span>返回' + safeEsc(level) + '板块</span>' + _PEEK_ARROW_SVG + '</button>' +
    '</div>';
  }

  function syncGeneralRootLabels() {
    var rootLabel = getGeneralRootLabel();
    var catLabel = rootLabel === '公共课' ? '公共分类' : '通识分类';
    document.querySelectorAll('[data-general-root-label]').forEach(function (el) { el.textContent = rootLabel; });
    document.querySelectorAll('[data-general-cat-label]').forEach(function (el) { el.textContent = catLabel; });
  }

  window.addEventListener('bnuauthchange', function () {
    if (!isGraduateIdentity()) {
      window._bnuPendingPeekEdu = false;
      setPeekingUndergrad(false);
    } else if (window._bnuPendingPeekEdu) {
      window._bnuPendingPeekEdu = false;
      setPeekingUndergrad(true);
    }
    syncGeneralRootLabels();
  });

  async function togglePeekUndergrad(enable, context) {
    setPeekingUndergrad(!!enable);
    if (typeof syncGeneralRootLabels === 'function') syncGeneralRootLabels();
    if (typeof clearApiCache === 'function') {
      clearApiCache('/api/courses/');
      clearApiCache('/api/materials/');
    }
    try { sessionStorage.removeItem('bnusparks_course_positions'); } catch (e) {}
    if (typeof clearApiCache === 'function') clearApiCache('/api/courses/tree/');
    if (typeof courseTree !== 'undefined') courseTree = null;
    if (typeof loadCourseTree === 'function') {
      await loadCourseTree();
    } else if (typeof refreshCourseTree === 'function') {
      await refreshCourseTree();
    }
    if (typeof syncGeneralRootLabels === 'function') syncGeneralRootLabels();
    var plazaActive = document.getElementById('plazaView') && document.getElementById('plazaView').classList.contains('active');
    var explorerActive = document.getElementById('explorerView') && document.getElementById('explorerView').classList.contains('active');
    var searchActive = document.getElementById('searchView') && document.getElementById('searchView').classList.contains('active');
    var uploadActive = document.getElementById('uploadView') && document.getElementById('uploadView').classList.contains('active');
    var newCourseActive = document.getElementById('newCourseView') && document.getElementById('newCourseView').classList.contains('active');
    var recActive = document.getElementById('recommendationsView') && document.getElementById('recommendationsView').classList.contains('active');
    var homeActive = document.getElementById('homeView') && document.getElementById('homeView').classList.contains('active');
    if (plazaActive && window.BnuPlaza && typeof window.BnuPlaza.show === 'function') {
      var range = window.BnuPlaza.getRange ? window.BnuPlaza.getRange() : '通识课';
      window.BnuPlaza.show({ courseType: range, resetFilters: true, replace: true });
      if (typeof scrollToInstant === 'function') scrollToInstant(0);
      return;
    }
    if (explorerActive && typeof showExplorerPath === 'function') {
      var root = (typeof expPath !== 'undefined' && expPath && expPath[0] === '专业课') ? '专业课' : '通识课';
      if (!enable && root === '专业课' && typeof navigateDirectoryToRange === 'function') {
        navigateDirectoryToRange('专业课');
      } else {
        showExplorerPath([root]);
      }
      if (typeof scrollToInstant === 'function') scrollToInstant(0);
      return;
    }
    if (searchActive && window.BnuSearch && typeof window.BnuSearch.reload === 'function') {
      var curSearchUrl = routeToPath('search', history.state || {});
      if (curSearchUrl) history.replaceState(Object.assign({}, history.state || {}), '', curSearchUrl);
      window.BnuSearch.reload();
      return;
    }
    if (uploadActive && window.BnuUploadWorkspace && typeof window.BnuUploadWorkspace.open === 'function') {
      window.BnuUploadWorkspace.open({ fromHistory: true });
      return;
    }
    if (newCourseActive && typeof switchNewCourseType === 'function') {
      var activeSeg = document.querySelector('#newCourseView .nc-seg-btn.active');
      var ncType = activeSeg && activeSeg.getAttribute('data-nc-type') === 'major' ? 'major' : 'general';
      switchNewCourseType(ncType);
      if (ncType === 'major' && typeof _populateMajors === 'function') _populateMajors();
      return;
    }
    if (recActive && typeof loadRecommendationsPage === 'function') {
      loadRecommendationsPage(true);
      return;
    }
    if (homeActive && typeof loadCompactHome === 'function') {
      loadCompactHome();
    }
  }

// 文件格式只接受已知扩展名，调用方传入文件名或扩展名均可。
window.bnuFileMarkHtml = function (extOrFilename, extraClass) {
  var value = String(extOrFilename || '').trim().split(/[?#]/)[0];
  var cnAliases = { '课件': 'PPT', '文档': 'DOC', '图片': 'IMG', '表格': 'XLS', '音频': 'AUD', '视频': 'VID', '其他': 'FILE' };
  var ext = cnAliases[value] || (value.indexOf('.') >= 0 ? value.split('.').pop() : value);
  ext = ext.toUpperCase();
  var aliases = {
    DOCX: 'DOC', PPTX: 'PPT', XLSX: 'XLS', CSV: 'XLS',
    JPEG: 'IMG', JPG: 'IMG', PNG: 'IMG', GIF: 'IMG', WEBP: 'IMG', SVG: 'IMG', BMP: 'IMG', HEIC: 'IMG', TIFF: 'IMG',
    RAR: 'ZIP', '7Z': 'ZIP', TAR: 'ZIP', GZ: 'ZIP',
    MP3: 'AUD', WAV: 'AUD', FLAC: 'AUD', M4A: 'AUD', AAC: 'AUD',
    MP4: 'VID', MOV: 'VID', AVI: 'VID', MKV: 'VID', WMV: 'VID', WEBM: 'VID',
    MD: 'MD'
  };
  ext = aliases[ext] || ext;
  if (['PDF', 'DOC', 'PPT', 'XLS', 'ZIP', 'IMG', 'TXT', 'MD', 'AUD', 'VID'].indexOf(ext) < 0) ext = 'FILE';
  var classes = String(extraClass || '').split(/\s+/).filter(function (name) { return /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(name); }).join(' ');
  return '<span class="bnu-file-mark' + (classes ? ' ' + classes : '') + '" data-type="' + ext + '" aria-hidden="true">' + ext + '</span>';
};
