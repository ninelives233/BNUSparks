  /* BNU Sparks · admin-pending.js —— 待审核+审核历史：renderAdminPending/_userPill/quickApprove/renderAdminHistory 等。定义全局符号见本文件内函数名（跨文件公共契约勿改名） */

  // ── 待审核 ──
  var _pendingIncludeSub = false;
  var _pendingHidePeerApproved = true;
  var _highlightDisputeMaterialId = null;
  var _pendingItems = {}; // {id: 原始待审核项} — 详情弹窗直接取原始数据（file_size 为字节）
  var _pendingTypes = ['file', 'course', 'forum', 'report'];
  var _pendingType = 'file'; // 审核类型分段控制器：'file' 文件上传 | 'course' 课程创建 | 'forum' 论坛管理 | 'report' 举报受理
  (function() {
    var state = typeof getPersistedViewState === 'function' ? getPersistedViewState() : null;
    var fromState = state && state.view === 'admin' ? state.pendingType : null;
    var fromStorage = sessionStorage.getItem('bnusparks_admin_pending_type');
    var remembered = _pendingTypes.indexOf(fromState) !== -1 ? fromState : fromStorage;
    if (_pendingTypes.indexOf(remembered) !== -1) _pendingType = remembered;
  })();
  var _pendingPage = { file: 1, course: 1 }; // 客户端分页（每类独立页码）

  // 待审核卡片「上传者 pill」：26px 头像 + 名字，点击跳用户主页
  function _userPill(name, avatar, uid) {
    var av = avatar
      ? '<img src="' + esc(avatar) + '" class="cr-pill-avatar" alt="">'
      : '<span class="cr-pill-avatar cr-pill-avatar-ph">' + esc((name || '?').charAt(0).toUpperCase()) + '</span>';
    var click = uid ? ' onclick="showUserPublic(' + uid + ')" title="查看用户主页"' : '';
    return '<span class="cr-user-pill"' + click + '>' + av + '<span class="cr-pill-name">' + esc(name || '匿名') + '</span></span>';
  }

  function _isDirectlyPreviewable(fileName) {
    return typeof _isPreviewableExt === 'function' &&
      ['pdf', 'image', 'text', 'zip'].indexOf(_isPreviewableExt(fileName)) !== -1;
  }

  function previewPendingFile(id) {
    var item = _pendingItems[id];
    window._fileLookup = window._fileLookup || {};
    if (item) {
      var cached = Object.assign({}, window._fileLookup[id] || {}, item);
      window._fileLookup[id] = cached;
      // 无扩展名的原始文件仍可使用服务端返回的 file_type 识别预览器。
      if (item.file_extension && !(item.file_name || '').includes('.')) {
        window._fileLookup[id] = Object.assign({}, cached, {
          file_name: (item.file_name ? item.file_name + '.' : '') + item.file_extension
        });
        try { showPreview(id); } finally { window._fileLookup[id] = cached; }
        return;
      }
    }
    showPreview(id);
  }

  function _pendingFileCardHtml(m, isMod, isPeerApproved) {
    var fileHint = m.file_name && m.file_name.indexOf('.') !== -1 ? m.file_name : (m.file_extension || m.file_name || m.file_type || '');
    var ext = (m.file_extension || fileHint.split('.').pop()).toLowerCase();
    var badges = '<span class="pc-badge pc-badge-type">' + esc(m.material_type || m.file_type || '未分类') + '</span>';
    if (m.course_id) {
      badges += '<span class="pc-badge ' + (m.course_material_count === 0 ? 'pc-badge-first' : 'pc-badge-count') + '">' +
        (m.course_material_count === 0 ? '课程首份' : '已有 ' + Number(m.course_material_count || 0) + ' 份') + '</span>';
    }
    if (m.assigned_moderator_name) badges += '<span class="pc-badge pc-badge-assigned">' + esc(m.is_assigned_to_me ? '指派给我' : '指派 · ' + m.assigned_moderator_name) + '</span>';
    if (m.file_sync_status && m.file_sync_status !== 'synced') {
      var syncLabels = { pending: '待同步', transferring: '正在同步', verifying: '同步校验中', error: '同步失败' };
      badges += '<span class="pc-badge ' + (m.file_sync_status === 'error' ? 'pc-badge-error' : 'pc-badge-assigned') + '">' + esc(syncLabels[m.file_sync_status] || m.file_sync_status) + '</span>';
    }
    if (isPeerApproved) badges += '<span class="pc-badge pc-badge-first">已被 ' + esc(m.approved_by_name || '') + ' 于 ' + esc(m.approved_at || '') + ' 审核通过</span>';
    var course = [m.course_section, m.course_name].filter(Boolean).map(esc).join(' › ');
    if (m.course_code) course += ' (' + esc(m.course_code) + ')';
    var teacher = (m.teacher || '').trim();
    var missing = !teacher || ['略', '无', '-', '暂无'].indexOf(teacher) !== -1;
    var teacherText = !teacher ? '未填' : (missing ? teacher + '（待核对）' : teacher);
    var facts = '<dl class="pc-facts">' +
      '<div class="pc-fact"><dt>所属课程</dt><dd class="pc-fact-val">' + (course || '未关联课程') + '</dd></div>' +
      '<div class="pc-fact"><dt>原始文件名</dt><dd class="pc-fact-val" title="' + esc(m.file_name || '') + '">' + esc(m.file_name || '未提供') + ' <span class="pc-file-size">' + esc(formatFileSize(m.file_size)) + '</span></dd></div>' +
      '<div class="pc-fact"><dt>任课教师</dt><dd class="pc-fact-val' + (missing ? ' is-missing' : '') + '">' + esc(teacherText) + '</dd></div>' +
      '<div class="pc-fact"><dt>上传信息</dt><dd class="pc-fact-val pc-upload">' + _userPill(m.uploader_name, m.uploader_avatar, m.uploader_id) + '<span>' + esc(m.created_at || '') + '</span></dd></div></dl>';
    var desc = m.description ? '<div class="pc-desc" title="' + esc(m.description) + '">' + esc(m.description) + '</div>' : '<div class="pc-desc is-empty">未填写简介 / 适用范围说明</div>';
    var actions = '<div class="pc-actions">';
    if (_isDirectlyPreviewable(fileHint)) actions += '<button class="admin-btn admin-btn-secondary" onclick="previewPendingFile(' + m.id + ')">' + (ext === 'zip' ? '看目录' : '预览') + '</button>';
    actions += '<button class="admin-btn admin-btn-secondary pc-btn-detail" onclick="showPendingFileDetail(' + m.id + ')">详情</button>' +
      '<button class="admin-btn admin-btn-secondary" onclick="doDirectDownload(' + m.id + ')">' + iconSvg('arrow-down') + (isPeerApproved ? ' 下载查看' : ' 下载') + '</button>';
    if (isPeerApproved) {
      actions += '<button class="admin-btn admin-btn-sm" onclick="showObjectionDialog(' + m.id + ', \'' + escJs(m.title) + '\')">' + iconSvg('comment') + ' 提出异议</button>';
    } else if (m.is_own) {
      actions += '<span class="pc-own">你的上传，等待其他审核员处理</span>';
    } else {
      actions += '<button class="admin-btn admin-btn-approve" onclick="quickApprove(' + m.id + ', this)">✓ 通过</button>' +
        '<button class="admin-btn admin-btn-reject" onclick="showRejectDialog(' + m.id + ')">✗ 驳回</button>' +
        (isMod ? '<button class="admin-btn admin-btn-secondary" onclick="showReassignDialog(' + m.id + ')">' + iconSvg('user') + ' 指派</button>' : '');
    }
    actions += '</div>';
    return '<div class="admin-pending-card pc-file-card' + (isPeerApproved ? ' pc-peer-approved' : '') + (m.is_subordinate_handled ? ' pc-sub-handled' : '') + '" id="pc-' + m.id + '">' +
      '<div class="pc-file-main"><div class="pc-file-mark">' + (typeof window.bnuFileMarkHtml === 'function' ? window.bnuFileMarkHtml(fileHint) : '') + '</div>' +
      '<div class="pc-file-content"><div class="pc-head"><div class="pc-title">' + esc(m.title || '未命名资料') + '</div><div class="pc-badges">' + badges + '</div></div>' + facts + desc + '</div></div>' + actions + '</div>';
  }

  // 待审核分页控件（复用 .file-pagination 样式）
  function _pendingPagination(totalPages, current, type) {
    if (totalPages <= 1) return '';
    var h = '<div class="file-pagination">';
    h += '<button class="fp-btn' + (current <= 1 ? ' fp-disabled' : '') + '"' + (current <= 1 ? ' disabled' : '') + ' onclick="pendingGoPage(\'' + type + '\',' + (current - 1) + ')">‹</button>';
    for (var p = 1; p <= totalPages; p++) {
      if (p === 1 || p === totalPages || Math.abs(p - current) <= 1) {
        h += '<button class="fp-btn' + (p === current ? ' fp-active' : '') + '" onclick="pendingGoPage(\'' + type + '\',' + p + ')">' + p + '</button>';
      } else if (Math.abs(p - current) === 2) {
        h += '<span class="fp-btn fp-ellipsis">…</span>';
      }
    }
    h += '<button class="fp-btn' + (current >= totalPages ? ' fp-disabled' : '') + '"' + (current >= totalPages ? ' disabled' : '') + ' onclick="pendingGoPage(\'' + type + '\',' + (current + 1) + ')">›</button>';
    h += '</div>';
    return h;
  }

  function pendingGoPage(type, page) {
    _pendingPage[type] = page || 1;
    renderAdminPending(document.getElementById('adminContent'));
  }

  function switchPendingType(type) {
    if (_pendingTypes.indexOf(type) === -1) type = 'file';
    _pendingType = type;
    sessionStorage.setItem('bnusparks_admin_pending_type', type);
    if (typeof patchViewState === 'function') patchViewState({ adminTab: 'pending', pendingType: type });
    renderAdminPending(document.getElementById('adminContent'));
  }

  function renderAdminPending(content) {
    content.innerHTML = '<div class="admin-loading">加载中…</div>';
    // v=XXX：小版主不参与「显示下级板块/同僚已通过」开关，强制复位为默认值，
    // 避免版主勾选后登出、小版主登入仍残留 hide_peer_approved=1 且无控件取消。
    if (!(currentUser && (currentUser.role === 'moderator' || currentUser.role === 'super_admin'))) {
      _pendingIncludeSub = false;
      _pendingHidePeerApproved = true;
    }
    var url = '/api/moderation/pending/';
    var params = [];
    if (_pendingIncludeSub) params.push('include_subordinate=1');
    if (_pendingHidePeerApproved) params.push('hide_peer_approved=1');
    if (params.length) url += '?' + params.join('&');
    // v=153：课程创建申请同样受「显示下级板块」开关控制（下级版主区域默认隐藏）
    var reqUrl = '/api/moderation/course-requests/';
    if (_pendingIncludeSub) reqUrl += '?include_subordinate=1';
    // 论坛管理待审仅问答区版主/超管拉取（非问答区版主访问该端点会 403，故不加入请求）
    var canQA = currentUser && (currentUser.role === 'super_admin' || currentUser.can_moderate_qa);
    if (!canQA && _pendingType === 'forum') {
      _pendingType = 'file';
      sessionStorage.setItem('bnusparks_admin_pending_type', _pendingType);
      if (typeof patchViewState === 'function') patchViewState({ pendingType: _pendingType });
    }
    // 论坛分段才需要问答管理脚本；普通文件/课程审核不应为此阻塞首屏。
    if (canQA && _pendingType === 'forum' && typeof ensureFeature === 'function' &&
        !(window._bnusparksFeatureReady && window._bnusparksFeatureReady['admin-qa'])) {
      content.innerHTML = '<div class="admin-loading">论坛审核模块加载中…</div>';
      ensureFeature('admin-qa').then(function() {
        var activeTab = document.querySelector('.admin-tab.active');
        if (activeTab && activeTab.getAttribute('data-tab') === 'pending' && _pendingType === 'forum') {
          renderAdminPending(content);
        }
      }).catch(function() {
        content.innerHTML = '<div class="admin-empty">论坛审核模块加载失败，请刷新重试。</div>';
      });
      return;
    }
    var forumIdx = -1;
    var configIdx = -1;
    var requests = [
      api(url),
      api('/api/auth/profile/'),
      api(reqUrl),
      api('/api/moderation/reports/pending/')
    ];
    if (canQA) {
      forumIdx = requests.length;
      requests.push(api('/api/admin/qa/pending/'));
      // v183：论坛管理 seg 顺带拉站点开关，保证总管理员开关状态准确（未进问答区也正确）
      configIdx = requests.length;
      requests.push(api('/api/qa/config/'));
    }
    Promise.all(requests).then(function(results) {
      var list = results[0];
      var profile = results[1];
      var courseRequests = results[2] || [];
      var reportData = results[3] || {};
      if (configIdx >= 0) window._qaUserOpen = !!((results[configIdx] || {}).user_open);
      var forumData = forumIdx >= 0 ? (results[forumIdx] || {}) : {};
      var forumItems = forumData.items || [];
      var forumDelReqs = forumData.delete_requests || [];
      var reportGroups = (reportData.material_groups || []).concat(reportData.user_groups || []).concat(reportData.qa_groups || []);
      _pendingItems = {};
      window._fileLookup = window._fileLookup || {};
      (list || []).forEach(function(m) {
        _pendingItems[m.id] = m;
        window._fileLookup[m.id] = Object.assign({}, window._fileLookup[m.id] || {}, m);
      });

      var html = '';

      // 自动托管开关（仅版主/小版主有 can_auto_approve 时显示；举报受理/论坛管理视图不显示）
      if (profile.can_auto_approve && _pendingType !== 'report' && _pendingType !== 'forum') {
        var isOn = profile.auto_approve;
        html += '<div class="admin-auto-toggle">' +
          '<span><strong>' + iconSvg('shield') + ' 自动托管审核</strong><br><span class="at-hint">开启后自动通过管辖板块内所有新上传的资料</span></span>' +
          '<button class="admin-btn ' + (isOn ? 'admin-btn-approve' : 'admin-btn-secondary') + '" onclick="toggleAutoApprove(this)">' + iconSvg(isOn ? 'check-circle' : 'pause') + (isOn ? ' 已开启' : ' 已关闭') + '</button>' +
        '</div>';
      }

      // 审核类型分段控制器（文件上传 / 课程创建 / 举报受理）
      var isMod = currentUser && (currentUser.role === 'moderator' || currentUser.role === 'super_admin');
      var fileCount = (list || []).length;
      html += '<div class="pc-type-bar">' +
        '<span class="pc-type-label">审核类型</span>' +
        '<div class="pc-seg" role="tablist">' +
          '<button class="pc-seg-btn' + (_pendingType === 'file' ? ' active' : '') + '" data-type="file" onclick="switchPendingType(\'file\')">' + iconSvg('document') + ' 文件上传<span class="pc-seg-count">' + fileCount + '</span></button>' +
          '<button class="pc-seg-btn' + (_pendingType === 'course' ? ' active' : '') + '" data-type="course" onclick="switchPendingType(\'course\')">' + iconSvg('edit') + ' 课程创建<span class="pc-seg-count">' + courseRequests.length + '</span></button>' +
          (canQA ? '<button class="pc-seg-btn' + (_pendingType === 'forum' ? ' active' : '') + '" data-type="forum" onclick="switchPendingType(\'forum\')">' + iconSvg('comment') + ' 论坛管理<span class="pc-seg-count">' + (forumItems.length + forumDelReqs.length) + '</span></button>' : '') +
          '<button class="pc-seg-btn' + (_pendingType === 'report' ? ' active' : '') + '" data-type="report" onclick="switchPendingType(\'report\')">' + iconSvg('alert') + ' 举报受理<span class="pc-seg-count">' + reportGroups.length + '</span></button>' +
        '</div>';
      if (isMod && _pendingType !== 'report' && _pendingType !== 'forum') {
        html += '<span class="pc-seg-right">' +
          '<label class="pc-toolbar-toggle" title="启用后显示下级版主管辖板块的待审核资料">' +
            '<input type="checkbox" ' + (_pendingIncludeSub ? 'checked' : '') + ' onchange="togglePendingIncludeSub(this.checked)"> 显示下级板块' +
          '</label>' +
          '<label class="pc-toolbar-toggle" title="默认隐藏同僚已通过的记录，勾选后显示">' +
            '<input type="checkbox" ' + (!_pendingHidePeerApproved ? 'checked' : '') + ' onchange="togglePendingHidePeerApproved(!this.checked)"> 显示同僚已通过' +
          '</label>' +
        '</span>';
      }
      html += '</div>';

      // ── 举报受理视图（v173：作为待审核第 3 个 seg，与文件上传/课程创建并列）──
      if (_pendingType === 'report') {
        if (!reportGroups.length) {
          html += '<div class="admin-empty">' + iconSvg('check-circle') + ' 没有待处理的举报</div>';
        } else {
          _reportGroups = {};
          var mg = reportData.material_groups || [];
          var ug = reportData.user_groups || [];
          var qg = reportData.qa_groups || [];
          mg.forEach(function(g) { _reportGroups[g.group_key] = g; });
          ug.forEach(function(g) { _reportGroups[g.group_key] = g; });
          qg.forEach(function(g) { _reportGroups[g.group_key] = g; });
          if (mg.length) {
            html += '<div class="pc-section-label">' + iconSvg('alert') + ' 待处理资料举报</div><div class="admin-pending-list">';
            mg.forEach(function(g) { html += _reportCardHtml(g); });
            html += '</div>';
          }
          if (ug.length) {
            if (mg.length) html += '<div class="pc-section-divider"></div>';
            html += '<div class="pc-section-label">' + iconSvg('alert') + ' 待处理连带举报</div><div class="admin-pending-list">';
            ug.forEach(function(g) { html += _reportCardHtml(g); });
            html += '</div>';
          }
          if (qg.length) {
            if (mg.length || ug.length) html += '<div class="pc-section-divider"></div>';
            html += '<div class="pc-section-label">' + iconSvg('alert') + ' 待处理问答区举报</div><div class="admin-pending-list">';
            qg.forEach(function(g) { html += _reportCardHtml(g); });
            html += '</div>';
          }
        }
        content.innerHTML = html;
        return;
      }

      // ── 课程创建审核视图 ──
      if (_pendingType === 'course') {
        if (courseRequests.length) {
          html += _courseRequestsSectionHtml(courseRequests);
        } else {
          html += '<div class="admin-empty">' + iconSvg('check-circle') + ' 没有待审核的课程创建申请</div>';
        }
        content.innerHTML = html;
        return;
      }

      // ── 论坛管理视图（问答区文字内容审核，仅问答区版主可见；Phase 1 管理员直发 → 恒空）──
      if (_pendingType === 'forum') {
        // v183：总管理员开关（普通用户提问/回答开放状态；关闭时普通用户只能浏览）
        if (currentUser && currentUser.role === 'super_admin') {
          var userOpen = !!window._qaUserOpen;
          html += '<div class="admin-auto-toggle">' +
            '<span><strong>' + iconSvg('users') + ' 普通用户提问/回答</strong><br><span class="at-hint">开启后普通用户可以提问、回答；提交内容需审核后公开，删除需留痕</span></span>' +
            '<button class="admin-btn ' + (userOpen ? 'admin-btn-approve' : 'admin-btn-secondary') + '" onclick="toggleQaUserOpen(this)">' + iconSvg(userOpen ? 'check-circle' : 'pause') + (userOpen ? ' 已开放' : ' 已关闭') + '</button>' +
          '</div>';
        }
        if (forumItems.length) {
          html += '<div class="pc-section-label">' + iconSvg('comment') + ' 待审核的问答区内容</div><div class="admin-pending-list">';
          forumItems.forEach(function(item) { html += _qaForumPendingCardHtml(item); });
          html += '</div>';
        } else {
          html += '<div class="admin-empty">' + iconSvg('check-circle') + ' 没有待审核的问答区内容</div>';
        }
        // v183：用户提交的删除申请（有互动的内容删除需管理员批准）
        if (forumDelReqs.length) {
          html += '<div class="pc-section-divider"></div>';
          html += '<div class="pc-section-label">' + iconSvg('trash') + ' 待批准的删除申请</div><div class="admin-pending-list">';
          forumDelReqs.forEach(function(req) { html += _qaDeleteRequestCardHtml(req); });
          html += '</div>';
        }
        content.innerHTML = html;
        return;
      }

      // ── 文件上传审核视图 ──
      // 一键过审（仅当有待审核且非自己的上传时显示）
      var hasApprovable = list && list.some(function(m) { return !m.is_peer_approved && !m.is_own; });
      if (hasApprovable) {
        html += '<div class="pc-toolbar"><button class="admin-btn admin-btn-approve" onclick="batchApprovePending(this)">' + iconSvg('bolt') + ' 一键通过全部</button></div>';
      }

      if (!list || list.length === 0) {
        html += '<div class="admin-empty">' + iconSvg('check-circle') + ' 没有待审核的资料</div>';
        content.innerHTML = html;
        return;
      }

      // 客户端分页
      var _PER_PAGE = 10;
      var _fileTotalPages = Math.max(1, Math.ceil((list || []).length / _PER_PAGE));
      _pendingPage.file = Math.max(1, Math.min(_pendingPage.file, _fileTotalPages));
      var pageList = (list || []).slice((_pendingPage.file - 1) * _PER_PAGE, _pendingPage.file * _PER_PAGE);

      html += '<div class="admin-pending-list">';

      var hasPeerApproved = pageList.some(function(m) { return m.is_peer_approved; });
      var hasMyPending = pageList.some(function(m) { return !m.is_peer_approved; });

      // ─── 所有待审核（含下级版主分流内容，上级可越级操作） ───
      if (hasMyPending) {
        if (hasPeerApproved) html += '<div class="pc-section-label">' + iconSvg('clock') + ' 待审核</div>';
        pageList.forEach(function(m) {
          if (m.is_peer_approved) return;
          html += _pendingFileCardHtml(m, isMod, false);
        });
      }

      // ─── 同僚已通过（24h 内可提出异议） ───
      if (hasPeerApproved && !_pendingHidePeerApproved) {
        if (hasMyPending) html += '<div class="pc-section-divider"></div>';
        html += '<div class="pc-section-label">' + iconSvg('check-circle') + ' 同僚已通过（24h 内可提出异议）</div>';
        pageList.forEach(function(m) {
          if (!m.is_peer_approved) return;
          html += _pendingFileCardHtml(m, isMod, true);
        });
      }

      html += '</div>';
      html += _pendingPagination(_fileTotalPages, _pendingPage.file, 'file');
      content.innerHTML = html;
    }).catch(function(err) {
      content.innerHTML = '<div class="admin-empty">加载失败：' + esc(err.message) + '</div>';
    });
  }

  // ── 新建课程申请（v=142，v=145 改版：分段控制器「课程创建」分类下展示）──
  // 卡片随后端「卡片消失规则」：pending 一直显示；approved 且随附文件仍在待审 → 等待态
  function _courseRequestsSectionHtml(requests) {
    var approvable = requests.filter(function(r) { return r.status === 'pending' && (!r.is_own || r.can_self_review); });
    var html = '';
    if (approvable.length) {
      html += '<div class="cr-batch-bar"><button class="admin-btn admin-btn-approve" onclick="batchApproveCourseRequests(this)">' + iconSvg('bolt') + ' 一键通过全部申请</button></div>';
    }
    // 课程创建卡片较大，每页 8 条客户端分页
    var _courseTotal = Math.max(1, Math.ceil((requests || []).length / 8));
    _pendingPage.course = Math.max(1, Math.min(_pendingPage.course, _courseTotal));
    var _pageReqs = (requests || []).slice((_pendingPage.course - 1) * 8, _pendingPage.course * 8);
    html += '<div class="admin-pending-list">';
    _pageReqs.forEach(function(r) { html += _courseRequestCardHtml(r); });
    html += '</div>';
    html += _pendingPagination(_courseTotal, _pendingPage.course, 'course');
    return html;
  }

  function _courseRequestCardHtml(req) {
    var isGeneral = req.course_type === 'general';
    var mats = req.materials || [];
    var files = mats.map(function(m) {
      var stCls = m.review_status === 'approved' ? 'cr-st-approved'
        : m.review_status === 'rejected' ? 'cr-st-rejected' : 'cr-st-pending';
      var stLabel = m.review_status === 'approved' ? '已通过'
        : m.review_status === 'rejected' ? '已驳回' : '待审';
      var size = m.file_size ? formatFileSize(m.file_size) : '';
      // 每行固定：状态 + 详情 + 下载；申请已批准（等待随附文件）且该文件待审时，
      // 追加 通过/驳回（随附文件只在卡片上下文审核，不单独出现在文件上传列表）。
      var rowBtns = '<button class="cr-file-btn cr-file-btn-detail" onclick="event.stopPropagation();showPendingFileDetail(' + m.id + ')" title="查看文件详情">详情</button>' +
        '<button class="cr-file-btn cr-file-btn-dl" onclick="event.stopPropagation();doDirectDownload(' + m.id + ')" title="下载文件">下载</button>';
      if (req.is_waiting_files && m.review_status === 'pending') {
        rowBtns += '<button class="cr-file-btn cr-file-btn-approve" onclick="quickApprove(' + m.id + ', this)">✓ 通过</button>' +
          '<button class="cr-file-btn cr-file-btn-reject" onclick="showRejectDialog(' + m.id + ')">✗ 驳回</button>';
      }
      return '<div class="cr-file" data-material-id="' + m.id + '">' +
        '<span class="cr-file-icon">' + (typeof _fileGlyph === 'function' ? _fileGlyph(m.file_name) : '<span class="pc-glyph pc-glyph-other">FILE</span>') + '</span>' +
        '<span class="cr-file-name">' + esc(m.title) + (size ? ' <span class="cr-file-size">' + size + '</span>' : '') + '</span>' +
        '<span class="cr-file-actions">' +
          '<span class="cr-file-status ' + stCls + '">' + stLabel + '</span>' +
          rowBtns +
        '</span>' +
      '</div>';
    }).join('');

    var meta = _userPill(req.uploader_name, req.uploader_avatar, req.uploader_id) +
      '<span>' + iconSvg('calendar') + ' ' + esc(req.created_at) + '</span>';
    if (req.college_name) meta += '<span>' + iconSvg('building') + ' ' + esc(req.college_name) + '</span>';
    if (req.assigned_moderator_name) meta += '<span>' + iconSvg('user') + ' ' + esc(req.assigned_moderator_name) + '</span>';

    var body = '<div class="cr-path">' + iconSvg('folder-open') + ' <span>' + esc(req.target_path || '（目标位置缺失）') + '</span></div>';
    if (files) {
      body += '<div class="cr-files">' +
        '<div class="cr-files-label">随附文件（' + mats.length + '）</div>' +
        '<div class="cr-files-list">' + files + '</div>' +
      '</div>';
    }

    var actions = '';
    if (req.is_own && !req.can_self_review) {
      actions = '<div class="pc-own">你的申请，等待其他审核员处理</div>';
    } else if (req.status === 'pending') {
      // v=165：will_link → 批准后为壳节点（链接到既有课程），按钮文案同步
      actions = '<div class="pc-actions">' +
        '<button class="admin-btn admin-btn-approve" onclick="approveCourseRequest(' + req.id + ', this)">' + (req.will_link ? '✓ 批准（链接到既有课程）' : '✓ 批准并创建文件夹') + '</button>' +
        '<button class="admin-btn admin-btn-reject" onclick="showCourseRequestReject(' + req.id + ')">✗ 驳回</button>' +
      '</div>';
    } else if (req.is_waiting_files) {
      actions = '<div class="cr-waiting">' + iconSvg('clock') + ' 申请已批准，课程文件夹已创建；待随附文件全部审核通过后本申请自动消失</div>';
    }

    var waitingTag = req.is_waiting_files ? '<span class="cr-waiting-tag">' + iconSvg('clock') + ' 等待随附文件</span>' : '';
    var linkTag = req.will_link
      ? '<span class="cr-link-tag" title="批准后不会新建独立文件夹，树节点将指向既有课程目录">' + iconSvg('link') + ' 将链接到既有课程「' + esc(req.existing_course_name || '') + '」</span>'
      : '';

    var generalLabel = (req.education_level && req.education_level !== '本科') || /公共课|硕士|博士|研究生/.test(req.target_path || '')
      ? '公共课' : '通识课';

    return '<div class="admin-pending-card cr-card' + (req.is_waiting_files ? ' cr-waiting-card' : '') + '" data-request-id="' + req.id + '">' +
      '<div class="cr-head">' +
        '<span class="cr-tag ' + (isGeneral ? 'cr-tag-general' : 'cr-tag-major') + '">' + (isGeneral ? generalLabel : '专业课') + '</span>' +
        '<span class="cr-title">' + esc(req.course_name) + '</span>' +
        '<span class="cr-code">' + esc(req.course_code || '审批后自动编号') + '</span>' +
        waitingTag +
        linkTag +
      '</div>' +
      '<div class="cr-meta">' + meta + '</div>' +
      body +
      actions +
    '</div>';
  }

  function _setPendingActionProcessing(btn, label) {
    if (!btn) return;
    if (!btn.dataset.originalHtml) btn.dataset.originalHtml = btn.innerHTML;
    btn.disabled = true;
    setIconText(btn, 'clock', label || '处理中…');
  }

  function _restorePendingAction(btn) {
    if (!btn) return;
    btn.disabled = false;
    if (btn.dataset.originalHtml) {
      btn.innerHTML = btn.dataset.originalHtml;
      delete btn.dataset.originalHtml;
    }
  }

  function _updatePendingSegmentCount(type, deltaOrCount, isAbsolute) {
    var button = document.querySelector('.pc-seg-btn[data-type="' + type + '"] .pc-seg-count');
    if (!button) return;
    var current = parseInt(button.textContent, 10) || 0;
    var next = isAbsolute ? Number(deltaOrCount) : current + Number(deltaOrCount);
    button.textContent = String(Math.max(0, next));
  }

  function _removePendingCard(card, type) {
    if (!card) return;
    var materialId = card.id && card.id.indexOf('pc-') === 0 ? card.id.slice(3) : null;
    if (type === 'file' && materialId && _pendingItems[materialId]) delete _pendingItems[materialId];
    var list = card.parentElement;
    card.remove();
    if (type === 'file') {
      _updatePendingSegmentCount('file', Object.keys(_pendingItems).length, true);
    } else if (type === 'course') {
      _updatePendingSegmentCount('course', -1, false);
    }
    if (list && list.classList.contains('admin-pending-list') && !list.querySelector('.admin-pending-card')) {
      list.innerHTML = '<div class="admin-empty">' + iconSvg('check-circle') + ' 没有待审核的内容</div>';
    }
  }

  function _applyApprovedMaterial(id, button) {
    var row = button && button.closest ? button.closest('.cr-file[data-material-id]') : null;
    if (row) {
      var status = row.querySelector('.cr-file-status');
      if (status) {
        status.classList.remove('cr-st-pending', 'cr-st-rejected');
        status.classList.add('cr-st-approved');
        status.textContent = '已通过';
      }
      row.querySelectorAll('.cr-file-btn-approve, .cr-file-btn-reject').forEach(function(action) { action.remove(); });
      var requestCard = row.closest('.cr-card');
      if (requestCard && !requestCard.querySelector('.cr-file-status.cr-st-pending')) {
        _removePendingCard(requestCard, 'course');
      }
      return;
    }
    _removePendingCard(document.getElementById('pc-' + id), 'file');
  }

  function _addWaitingFileActions(card) {
    if (!card) return;
    card.querySelectorAll('.cr-file[data-material-id]').forEach(function(row) {
      var status = row.querySelector('.cr-file-status.cr-st-pending');
      var actions = row.querySelector('.cr-file-actions');
      if (!status || !actions || actions.querySelector('.cr-file-btn-approve')) return;
      var id = row.getAttribute('data-material-id');
      actions.insertAdjacentHTML('beforeend',
        '<button class="cr-file-btn cr-file-btn-approve" onclick="quickApprove(' + id + ', this)">✓ 通过</button>' +
        '<button class="cr-file-btn cr-file-btn-reject" onclick="showRejectDialog(' + id + ')">✗ 驳回</button>');
    });
  }

  function _applyRejectedMaterial(id) {
    var row = document.querySelector('.cr-file[data-material-id="' + id + '"]');
    if (row) {
      var status = row.querySelector('.cr-file-status');
      if (status) {
        status.classList.remove('cr-st-pending', 'cr-st-approved');
        status.classList.add('cr-st-rejected');
        status.textContent = '已驳回';
      }
      row.querySelectorAll('.cr-file-btn-approve, .cr-file-btn-reject').forEach(function(action) { action.remove(); });
      var requestCard = row.closest('.cr-card');
      if (requestCard && !requestCard.querySelector('.cr-file-status.cr-st-pending')) {
        _removePendingCard(requestCard, 'course');
      }
      return;
    }
    _removePendingCard(document.getElementById('pc-' + id), 'file');
  }

  function _applyApprovedCourseRequest(card) {
    if (!card) return;
    if (card.querySelector('.cr-file-status.cr-st-pending')) {
      card.classList.add('cr-waiting-card');
      _addWaitingFileActions(card);
      var actions = card.querySelector('.pc-actions');
      if (actions) {
        actions.className = 'cr-waiting';
        setIconText(actions, 'clock', '申请已批准，课程文件夹已创建；待随附文件全部审核通过后本申请自动消失');
      }
      return;
    }
    _removePendingCard(card, 'course');
  }

  function approveCourseRequest(id, btn) {
    _setPendingActionProcessing(btn);
    var card = btn && btn.closest ? btn.closest('.cr-card') : document.querySelector('.cr-card[data-request-id="' + id + '"]');
    api('/api/moderation/course-requests/' + id + '/approve/', { method: 'POST' }).then(function() {
      _applyApprovedCourseRequest(card);
      if (typeof refreshCourseTree === 'function') refreshCourseTree();
    }).catch(function(err) {
      _restorePendingAction(btn);
      alert('操作失败：' + (err && err.message));
    });
  }

  function showCourseRequestReject(id) {
    var old = document.querySelector('.admin-reject-overlay');
    if (old) old.remove();
    var overlay = document.createElement('div');
    overlay.className = 'admin-reject-overlay';
    overlay.innerHTML =
      '<div class="admin-reject-dialog">' +
        '<h3>驳回新建课程申请</h3>' +
        '<textarea id="rejectNotes" placeholder="请填写驳回理由（必填）"></textarea>' +
        '<div class="ar-error" id="rejectError">驳回理由不能为空</div>' +
        '<div class="ar-actions">' +
          '<button class="admin-btn admin-btn-reject" onclick="confirmCourseRequestReject(' + id + ')">确认驳回</button>' +
          '<button class="admin-btn admin-btn-secondary" onclick="_removeOverlay(this.closest(\'.admin-reject-overlay\'))">取消</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    overlay.onclick = function(e) { if (e.target === overlay) _removeOverlay(overlay); };
    lockScroll();
    setTimeout(function() { document.getElementById('rejectNotes').focus(); }, 100);
  }

  function confirmCourseRequestReject(id) {
    var notes = document.getElementById('rejectNotes').value.trim();
    var errEl = document.getElementById('rejectError');
    if (!notes) { if (errEl) errEl.style.display = 'block'; return; }
    if (errEl) errEl.style.display = 'none';
    api('/api/moderation/course-requests/' + id + '/reject/', { method: 'POST', body: { notes: notes } }).then(function() {
      var overlay = document.querySelector('.admin-reject-overlay');
      _removeOverlay(overlay);
      _removePendingCard(document.querySelector('.cr-card[data-request-id="' + id + '"]'), 'course');
    }).catch(function(err) {
      alert('操作失败：' + err.message);
    });
  }

  function batchApproveCourseRequests(btn) {
    _setPendingActionProcessing(btn, '处理中…');
    var cards = Array.from(document.querySelectorAll('#adminContent .cr-card')).filter(function(card) {
      return !!card.querySelector('.pc-actions .admin-btn-approve');
    });
    api('/api/moderation/course-requests/batch-approve/', { method: 'POST' }).then(function() {
      cards.forEach(_applyApprovedCourseRequest);
      var batchBar = btn && btn.closest ? btn.closest('.cr-batch-bar') : null;
      if (batchBar) batchBar.remove();
      if (typeof refreshCourseTree === 'function') refreshCourseTree();
    }).catch(function(err) {
      _restorePendingAction(btn);
      alert('批量过审失败：' + err.message);
    });
  }

  function togglePendingIncludeSub(checked) {
    _pendingIncludeSub = checked;
    renderAdminPending(document.getElementById('adminContent'));
  }

  function togglePendingHidePeerApproved(checked) {
    _pendingHidePeerApproved = checked;
    renderAdminPending(document.getElementById('adminContent'));
  }

  function batchApprovePending(btn) {
    _setPendingActionProcessing(btn, '处理中…');
    api('/api/moderation/batch-approve/', { method: 'POST' }).then(function(result) {
      Object.keys(_pendingItems).forEach(function(id) {
        if (!_pendingItems[id].is_peer_approved) delete _pendingItems[id];
      });
      document.querySelectorAll('#adminContent .admin-pending-card:not(.pc-peer-approved)').forEach(function(card) {
        card.remove();
      });
      _updatePendingSegmentCount('file', Object.keys(_pendingItems).length, true);
      var list = document.querySelector('#adminContent .admin-pending-list');
      if (list && !list.querySelector('.admin-pending-card')) {
        list.innerHTML = '<div class="admin-empty">' + iconSvg('check-circle') + ' 没有待审核的内容</div>';
      }
      var toolbar = btn && btn.closest ? btn.closest('.pc-toolbar') : null;
      if (toolbar) toolbar.remove();
      if (typeof refreshCourseTree === 'function') refreshCourseTree();
    }).catch(function(err) {
      _restorePendingAction(btn);
      alert('批量过审失败：' + err.message);
    });
  }

  function quickApprove(id, btn) {
    _setPendingActionProcessing(btn);
    api('/api/moderation/' + id + '/approve/', { method: 'POST', body: {} }).then(function() {
      _applyApprovedMaterial(id, btn);
      if (typeof refreshCourseTree === 'function') refreshCourseTree();
    }).catch(function(err) {
      _restorePendingAction(btn);
      alert('操作失败：' + err.message);
    });
  }

  function toggleAutoApprove(btn) {
    // v=XXX：版主/小版主自服务开关（需超管先授权 can_auto_approve），
    // 不再调用 super_admin 专属的 admin/users 接口。
    api('/api/moderation/auto-approve/', {
      method: 'POST'
    }).then(function() {
      // 重渲染当前 tab（概览/待审页均有此开关）
      var content = document.getElementById('adminContent');
      var active = document.querySelector('.admin-tab.active');
      var tab = active ? active.getAttribute('data-tab') : 'pending';
      switchAdminTab(tab);
    }).catch(function(err) {
      if (btn && btn.isConnected) btn.disabled = false;
      alert('操作失败：' + err.message);
    });
  }

  // v183：总管理员切换「普通用户提问/回答」开放状态（论坛管理 seg）
  function toggleQaUserOpen(btn) {
    api('/api/admin/qa/config/', { method: 'POST' }).then(function(data) {
      window._qaUserOpen = !!data.user_open;
      renderAdminPending(document.getElementById('adminContent'));
    }).catch(function(err) {
      alert('操作失败：' + ((err && err.message) || '请稍后再试'));
    });
  }

  function showRejectDialog(id) {
    // 移除已有弹窗
    var old = document.querySelector('.admin-reject-overlay');
    if (old) old.remove();
    var overlay = document.createElement('div');
    overlay.className = 'admin-reject-overlay';
    overlay.innerHTML =
      '<div class="admin-reject-dialog">' +
        '<h3>驳回原因</h3>' +
        '<textarea id="rejectNotes" placeholder="请填写驳回原因（必填）"></textarea>' +
        '<div class="ar-error" id="rejectError">驳回原因不能为空</div>' +
        '<div class="ar-actions">' +
          '<button class="admin-btn admin-btn-reject" onclick="confirmReject(' + id + ')">确认驳回</button>' +
          '<button class="admin-btn admin-btn-secondary" onclick="_removeOverlay(this.closest(\'.admin-reject-overlay\'))">取消</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    overlay.onclick = function(e) { if (e.target === overlay) _removeOverlay(overlay); };
    lockScroll();
    // 自动聚焦
    setTimeout(function() { document.getElementById('rejectNotes').focus(); }, 100);
  }

  function confirmReject(id) {
    var notes = document.getElementById('rejectNotes').value.trim();
    var errEl = document.getElementById('rejectError');
    if (!notes) {
      if (errEl) errEl.style.display = 'block';
      return;
    }
    if (errEl) errEl.style.display = 'none';
    api('/api/moderation/' + id + '/reject/', { method: 'POST', body: { notes: notes } }).then(function() {
      var overlay = document.querySelector('.admin-reject-overlay');
      _removeOverlay(overlay);
      if (typeof refreshCourseTree === 'function') refreshCourseTree();
      _applyRejectedMaterial(id);
    }).catch(function(err) {
      alert('操作失败：' + err.message);
    });
  }

  // ── 审核界面查看待审资料详情 ──
  function showPendingFileDetail(materialId) {
    // 从 /api/files/<id>/ 拉取完整数据：file_size 为原始字节、file_name 为真实文件名，
    // 修复此前 DOM 抓取 + parseInt("3.5 MB") 导致的错误大小与无法预览
    api('/api/files/' + materialId + '/').then(function(full) {
      if (window._fileLookup) window._fileLookup[full.id] = full; // 供 showPreview 识别真实扩展名
      if (typeof full.can_delete !== 'boolean') full.can_delete = true; // 审核员可删
      showFileInfoModal(full);
    }).catch(function() {
      // 降级：用待审核列表原始项（file_size 为字节，非格式化文本）
      var item = _pendingItems[materialId];
      if (!item) { alert('无法加载文件详情'); return; }
      var fileObj = {
        id: item.id,
        title: item.title,
        course_name: item.course_name,
        course_code: item.course_code,
        file_name: item.file_name || item.title,
        file_size: item.file_size,
        file_type: item.file_type || '未知',
        uploader: item.uploader_name || '匿名',
        teacher: item.teacher || '',
        description: item.description || '',
        download_count: 0,
        created_at: item.created_at || '',
        is_uploader: false,
        can_delete: currentUser && (currentUser.role === 'super_admin' || currentUser.role === 'moderator' || currentUser.role === 'sub_moderator'),
        is_admin_uploaded: false,
      };
      showFileInfoModal(fileObj);
    });
  }

  // ── 审核历史 ──
  function renderAdminHistory(content, page) {
    content.innerHTML = '<div class="admin-loading">加载中…</div>';
    api('/api/moderation/history/?page=' + page + '&per_page=20').then(function(data) {
      if (!data.items || data.items.length === 0) {
        content.innerHTML = '<div class="admin-empty">暂无审核历史</div>';
        return;
      }
      var html = '<div class="admin-section-label">' + iconSvg('clipboard') + ' 审核历史<span class="admin-section-count">共 ' + (data.total || 0) + ' 条</span></div>' +
        '<div class="admin-table-card"><div class="admin-table-wrap"><table class="admin-table">' +
        '<thead><tr><th>资料</th><th>课程</th><th>上传者</th><th>审核人</th><th>结果</th><th>备注</th><th>审核时间</th><th>操作</th></tr></thead><tbody>';
      data.items.forEach(function(m) {
        var statusClass = m.review_status === 'approved' ? 'status-approved' : 'status-rejected';
        var statusText = m.review_status === 'approved' ? '✓ 通过' : '✗ 驳回';
        var adminBadge = m.is_admin_uploaded ? '<span class="admin-uploaded-badge">' + iconSvg('shield') + ' 管理员自传</span>' : '';
        var reviewerName = m.is_admin_uploaded ? escapeHtml(m.uploader_name) + ' (自传)' : escapeHtml(m.reviewed_by_name);
        var objHtml = '';
        if (m.can_object && m.review_status === 'approved') {
          objHtml = '<button class="admin-btn admin-btn-sm" onclick="showObjectionDialog(' + m.id + ', \'' + escJs(m.title) + '\')">' + iconSvg('comment') + ' 异议</button>';
        } else {
          objHtml = '<button class="admin-btn admin-btn-sm admin-btn-secondary" onclick="toggleComments(' + m.id + ', this, true)" title="查看异议记录">' + iconSvg('comment') + ' 查看异议</button>';
        }
        html += '<tr>' +
          '<td>' + escapeHtml(m.title) + adminBadge + '</td>' +
          '<td>' + escapeHtml(m.course_name) + '</td>' +
          '<td>' + escapeHtml(m.uploader_name) + '</td>' +
          '<td>' + reviewerName + '</td>' +
          '<td><span class="status-tag ' + statusClass + '">' + statusText + '</span></td>' +
          '<td>' + escapeHtml(m.review_notes || '') + '</td>' +
          '<td>' + (m.is_admin_uploaded ? m.created_at : m.reviewed_at) + '</td>' +
          '<td>' + objHtml + '</td>' +
        '</tr>' +
        '<tr class="hc-comments-row" id="hc-comments-row-' + m.id + '" style="display:none"><td colspan="8"><div class="pc-comments" id="hc-comments-' + m.id + '"></div></td></tr>';
      });
      html += '</tbody></table></div></div>';
      html += adminNumericPager(page, data.total_pages,
        "renderAdminHistory(document.getElementById('adminContent'), ", ")");
      content.innerHTML = html;
      // 自动展开指定的异议高亮
      if (_highlightDisputeMaterialId) {
        var targetId = _highlightDisputeMaterialId;
        _highlightDisputeMaterialId = null; // 只触发一次
        var targetRow = document.getElementById('hc-comments-row-' + targetId);
        if (targetRow) {
          targetRow.style.display = 'table-row';
          var div = document.getElementById('hc-comments-' + targetId);
          if (div) {
            toggleComments(targetId, null, true);
            setTimeout(function() {
              targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 200);
          }
        } else {
          if (data.total_pages > 1) {
            alert('高亮异议未在当前页找到，请手动翻页查找');
          }
        }
      }
    }).catch(function(err) {
      content.innerHTML = '<div class="admin-empty">加载失败：' + esc(err.message) + '</div>';
    });
  }
