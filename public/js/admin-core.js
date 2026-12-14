/* BNU Sparks · admin-core.js —— 管理后台框架：showAdminPanel/loadAdminPanel/switchAdminTab + 概览 renderAdminOverview。定义全局符号见本文件内函数名（跨文件公共契约勿改名） */
  // ── 管理后台（Iter 3） ──
  function adminFeatureForTab(tab) {
    if (tab === 'users') return 'admin-users';
    if (tab === 'placeholders') return 'admin-placeholders';
    if (tab === 'pending' || tab === 'history') return 'admin-pending';
    if (tab === 'deletions' || tab === 'operations' || tab === 'report-history') return 'admin-records';
    if (tab === 'qa-records') return 'admin-qa';
    return null;
  }

  function showAdminPanel() {
    if (!currentUser || (currentUser.role !== 'moderator' && currentUser.role !== 'super_admin' && currentUser.role !== 'sub_moderator')) {
      if (currentUser) alert('权限不足');
      return;
    }
    // 直接操作 display 避免 CSS 类冲突
    document.querySelectorAll('.view-section').forEach(function(v) {
      v.style.display = 'none';
    });
    var av = document.getElementById('adminView');
    if (av) av.style.display = 'block';
    updateSidebar('admin');
    window.scrollTo({ top: 0 });
    var persisted = typeof getPersistedViewState === 'function' ? getPersistedViewState() : null;
    var rememberedTab = (persisted && persisted.view === 'admin' && persisted.adminTab) ||
      sessionStorage.getItem('bnusparks_admin_tab') || 'overview';
    var adminState = { adminTab: rememberedTab };
    // 进入后台时不要只重写顶层 Tab，把当前后台的内层分区/筛选一起带上；
    // 否则从后台离开再返回，或启动阶段重写路由时，会抹掉可恢复的子状态。
    if (persisted && persisted.view === 'admin') {
      ['adminUserSection', 'pendingType', 'adminMonitorPeriod', 'adminIdentityPeriod',
        'adminIdentityEducation', 'adminTimetablePeriod', 'adminDownloadActivity',
        'adminHealthPeriod', 'adminHealthAutoRefresh', 'adminEventsPeriod', 'adminEventsDate'].forEach(function(key) {
        if (Object.prototype.hasOwnProperty.call(persisted, key)) adminState[key] = persisted[key];
      });
    }
    pushViewState('admin', adminState);
    _updateFooterVisibility('admin');
    if (window.BnuMonitoring && typeof window.BnuMonitoring.track === 'function') {
      window.BnuMonitoring.track('view.open', { view_name: 'admin' });
    }
    // 从首页首次进入后台时，先补齐后台公共样式，再加载当前 Tab 的脚本。
    if (typeof ensureFeature === 'function' &&
        !(window._bnusparksFeatureReady && window._bnusparksFeatureReady.admin)) {
      var adminContent = document.getElementById('adminContent');
      if (adminContent) adminContent.innerHTML = '<div class="admin-loading">管理后台加载中…</div>';
      ensureFeature('admin').then(loadAdminPanel).catch(function() {
        if (adminContent) adminContent.innerHTML = '<div class="admin-empty">管理后台加载失败，请刷新重试。</div>';
      });
      return;
    }
    loadAdminPanel();
  }

  function loadAdminPanel() {
    var content = document.getElementById('adminContent');
    if (!content) return;
    // 所有管理员可进入用户管理；内部按角色开放汇总看板或完整功能。
    var usersTab = document.getElementById('adminUsersTab');
    if (usersTab) {
      usersTab.style.display = currentUser && ['super_admin', 'moderator', 'sub_moderator'].indexOf(currentUser.role) !== -1 ? '' : 'none';
    }
    var placeholdersTab = document.getElementById('adminPlaceholdersTab');
    if (placeholdersTab) {
      placeholdersTab.style.display = currentUser && ['super_admin', 'moderator', 'sub_moderator'].indexOf(currentUser.role) !== -1 ? '' : 'none';
    }
    // 显示操作记录 tab（所有管理员可见）
    var opTab = document.querySelector('.admin-tab[data-tab="operations"]');
    if (opTab) opTab.style.display = '';
    // 举报记录 tab（所有管理员可见，可见性原则与操作记录一致）
    var repHistTab = document.querySelector('.admin-tab[data-tab="report-history"]');
    if (repHistTab) repHistTab.style.display = '';
    // 论坛记录 tab（仅问答区版主 / 超管可见）
    var qaTab = document.getElementById('adminQaTab');
    if (qaTab) {
      qaTab.style.display = currentUser && (currentUser.role === 'super_admin' || currentUser.can_moderate_qa) ? '' : 'none';
    }
    // 绑定 tab 切换（保存 tab 状态到 sessionStorage）
    document.querySelectorAll('.admin-tab').forEach(function(tab) {
      tab.onclick = function() {
        document.querySelectorAll('.admin-tab').forEach(function(t) { t.classList.remove('active'); });
        tab.classList.add('active');
        var tabName = tab.getAttribute('data-tab');
        sessionStorage.setItem('bnusparks_admin_tab', tabName);
        if (typeof patchViewState === 'function') patchViewState({ adminTab: tabName });
        switchAdminTab(tabName);
      };
    });
    // 从 sessionStorage 恢复上次的 tab
    var persistedState = typeof getPersistedViewState === 'function' ? getPersistedViewState() : null;
    var savedTab = (persistedState && persistedState.view === 'admin' && persistedState.adminTab) ||
      sessionStorage.getItem('bnusparks_admin_tab') || 'overview';
    var validTabs = ['overview', 'pending', 'history', 'deletions', 'operations', 'report-history', 'qa-records', 'users', 'placeholders'];
    if (validTabs.indexOf(savedTab) === -1) savedTab = 'overview';
    document.querySelectorAll('.admin-tab').forEach(function(t) { t.classList.remove('active'); });
    var tabBtn = document.querySelector('.admin-tab[data-tab="' + savedTab + '"]');
    if (!tabBtn || tabBtn.style.display === 'none') savedTab = 'overview';
    tabBtn = document.querySelector('.admin-tab[data-tab="' + savedTab + '"]');
    if (tabBtn) tabBtn.classList.add('active');
    sessionStorage.setItem('bnusparks_admin_tab', savedTab);
    if (typeof patchViewState === 'function') patchViewState({ adminTab: savedTab });
    switchAdminTab(savedTab);
  }

  function switchAdminTab(tab) {
    var content = document.getElementById('adminContent');
    if (!content) return;
    // 管理端按 Tab 加载模块；用户管理不再等待待审/问答/记录脚本。
    var feature = adminFeatureForTab(tab);
    if (feature && typeof ensureFeature === 'function' &&
        !(window._bnusparksFeatureReady && window._bnusparksFeatureReady[feature])) {
      content.innerHTML = '<div class="admin-loading">管理模块加载中…</div>';
      ensureFeature(feature).then(function() {
        switchAdminTab(tab);
      }).catch(function() {
        content.innerHTML = '<div class="admin-empty">管理模块加载失败，请刷新重试。</div>';
      });
      return;
    }
    if (tab === 'overview') renderAdminOverview(content);
    else if (tab === 'pending') renderAdminPending(content);
    else if (tab === 'history') renderAdminHistory(content, 1);
    else if (tab === 'deletions') renderAdminDeletions(content, 1);
    else if (tab === 'users') renderAdminUsers(content, '', 1);
    else if (tab === 'placeholders') renderAdminPlaceholders(content, 1);
    else if (tab === 'operations') renderAdminOperations(content);
    else if (tab === 'report-history') renderAdminReportHistory(content, 1);
    else if (tab === 'qa-records') renderAdminQaRecords(content, 1);
  }


  // ── 概览 ──
  function renderAdminOverview(content) {
    content.innerHTML = '<div class="admin-loading">加载中…</div>';
    Promise.all([
      api('/api/moderation/stats/'),
      api('/api/auth/profile/')
    ]).then(function(results) {
      var stats = results[0];
      var profile = results[1];
      var html = '<div class="admin-stats-grid">' +
        '<div class="admin-stat-card stat-card--lead"><div class="stat-label">' + iconSvg('clock') + ' 待审核</div><div class="stat-number">' + (stats.pending_count || 0) + '</div>' + (stats.pending_count ? '<button class="admin-stat-link" onclick="document.querySelector(\'[data-tab=pending]\').click()">去审核 →</button>' : '') + '</div>' +
        '<div class="admin-stat-card"><div class="stat-label">' + iconSvg('check-circle') + ' 已通过</div><div class="stat-number">' + (stats.total_approved || 0) + '</div></div>' +
        '<div class="admin-stat-card"><div class="stat-label">' + iconSvg('chart') + ' 今日通过</div><div class="stat-number">' + (stats.approved_today || 0) + '</div></div>' +
        '<div class="admin-stat-card"><div class="stat-label">' + iconSvg('archive') + ' 管辖范围总数</div><div class="stat-number">' + (stats.total_materials || 0) + '</div></div>' +
        '</div>';
      var hasTools = true;
      var hasGroupQr = currentUser && currentUser.role === 'super_admin';
      if (hasTools || hasGroupQr) html += '<div class="admin-overview-desk' + (hasTools && hasGroupQr ? ' has-two-columns' : '') + '">';
      if (hasTools) html += '<div class="admin-overview-tools">';
      // 待审核快速入口
      if (stats.pending_count > 0) {
        html += '<div class="ov-tool-card"><div class="pc-title">待审核快速预览</div><div class="admin-quick-list">加载中…</div>' +
          '<button class="admin-quick-more" onclick="document.querySelector(\'[data-tab=pending]\').click()">查看全部待审核 →</button></div>';
      } else {
        html += '<div class="ov-tool-card"><div class="pc-title">待审核快速预览</div><div class="admin-quick-empty">暂无待审核资料</div></div>';
      }
      // 自动托管开关（仅版主/小版主有 can_auto_approve 时显示，v180 收进卡片容器）
      if (profile.can_auto_approve) {
        var isOn = profile.auto_approve;
        html += '<div class="ov-tool-card"><div class="admin-auto-toggle">' +
          '<span><strong>' + iconSvg('shield') + ' 自动托管审核</strong><br><span class="at-hint">开启后自动通过管辖板块内所有新上传的资料</span></span>' +
          '<button type="button" class="admin-auto-switch' + (isOn ? ' is-on' : '') + '" aria-label="自动托管审核" aria-pressed="' + (isOn ? 'true' : 'false') + '" onclick="overviewToggleAutoApprove(this)"><span></span></button>' +
        '</div></div>';
      }
      if (hasTools) html += '</div>';
      if (hasGroupQr) {
        html += '<div class="ov-tool-card gqr-admin-card" id="groupQrAdminCard"></div>';
      }
      if (hasTools || hasGroupQr) html += '</div>';
      content.innerHTML = html;
      renderGroupQrAdminCard(document.getElementById('groupQrAdminCard'));
      var quick = content.querySelector('.admin-quick-list');
      if (quick) api('/api/moderation/pending/?page=1&limit=3&hide_peer_approved=1').then(function(items) {
        if (!quick.isConnected) return;
        quick.innerHTML = items.slice(0, 3).map(function(item) {
          var mark = typeof window.bnuFileMarkHtml === 'function' ? window.bnuFileMarkHtml(item.file_extension || item.file_type || '', 'bnu-file-mark--sm') : '';
          return '<button class="admin-quick-row" onclick="document.querySelector(\'[data-tab=pending]\').click()">' + mark + '<span>' + esc(item.title || '未命名资料') + '</span><span aria-hidden="true">→</span></button>';
        }).join('') || '<div class="admin-quick-empty">暂无待审核资料</div>';
      }).catch(function() { if (quick.isConnected) quick.textContent = '预览加载失败，请进入待审核查看'; });
    }).catch(function(err) {
      content.innerHTML = '<div class="admin-empty">加载失败：' + esc(err.message) + '</div>';
    });
  }

  function overviewToggleAutoApprove(btn) {
    if (btn.disabled) return;
    btn.disabled = true;
    var ready = typeof ensureFeature === 'function' ? ensureFeature('admin-pending') : Promise.resolve();
    ready.then(function() {
      if (!btn.isConnected) return;
      if (typeof toggleAutoApprove !== 'function') throw new Error('审核模块未就绪');
      toggleAutoApprove(btn);
    }).catch(function() {
      if (btn.isConnected) btn.disabled = false;
      alert('审核模块加载失败，请刷新重试。');
    });
  }

  // ── 用户交流群二维码（仅总管理员）：查看状态、本地预览换码、调整有效期或撤下 ──
  function _localDateValue(offsetDays) {
    var d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function _revokeGroupQrPreview(host) {
    if (host && host._gqrObjectUrl) {
      try { URL.revokeObjectURL(host._gqrObjectUrl); } catch (e) {}
      host._gqrObjectUrl = null;
    }
  }

  function _renderGroupQrPreviewBox(box, url, tagText) {
    if (!box) return;
    if (url) {
      box.innerHTML = '<a href="' + esc(url) + '" target="_blank" rel="noopener" aria-label="查看大图"><img src="' + esc(url) + '" width="112" height="112" alt="用户交流群二维码预览"></a>' +
        (tagText ? '<span class="gqr-admin-preview-tag">' + esc(tagText) + '</span>' : '');
    } else {
      box.innerHTML = '<div class="gqr-admin-placeholder">' + iconSvg('image') + '<span>暂无生效二维码</span></div>';
    }
  }

  function renderGroupQrAdminCard(host, notice, isErrorNotice) {
    if (!host) return;
    _revokeGroupQrPreview(host);
    host.innerHTML = '<div class="gqr-admin-head"><div class="pc-title">' + iconSvg('users') + ' 用户交流群二维码</div></div><div class="gqr-admin-meta">正在读取当前二维码状态…</div>';
    api('/api/admin/group-qr/').then(function(state) {
      if (!host.isConnected) return;
      var statusMap = {
        active: '生效中',
        expired: '已过期',
        empty: '未配置'
      };
      var statusLabel = statusMap[state.status] || '未配置';
      var metaText = state.status === 'active'
        ? '当前二维码 ' + state.expires_label + '前有效（到期当日 0 点起自动隐藏）。'
        : state.status === 'expired'
          ? '上一张二维码已于 ' + state.expires_label + ' 过期，前台已自动隐藏并提示索取新码。'
          : '尚未上传交流群二维码，首页与关于页当前显示“群二维码正在更新”。';
      if (state.updated_at) {
        metaText += ' 由 ' + (state.updated_by || '管理员') + ' 更新于 ' + state.updated_at + '。';
      }
      var hasStored = state.status !== 'empty';
      var minDate = _localDateValue(1);
      var existingDate = (state.expires || '').slice(0, 10);
      var defaultDate = (state.status === 'active' && existingDate >= minDate) ? existingDate : _localDateValue(7);

      host.innerHTML =
        '<div class="gqr-admin-head">' +
          '<div class="pc-title">' + iconSvg('users') + ' 用户交流群二维码</div>' +
          '<span class="gqr-status-badge gqr-status-' + esc(state.status) + '">' + esc(statusLabel) + '</span>' +
        '</div>' +
        '<div class="gqr-admin-meta">' + esc(metaText) + '</div>' +
        '<div class="gqr-admin-body">' +
          '<div class="gqr-admin-preview"></div>' +
          '<form class="gqr-admin-form">' +
            '<div class="gqr-field">' +
              '<span>' + (hasStored ? '新二维码图片（不选则仅修改有效期，PNG/JPG/WebP ≤ 2MB）' : '选择二维码图片（PNG/JPG/WebP ≤ 2MB）') + '</span>' +
              '<div class="gqr-file-row"><label class="gqr-file-picker"><input type="file" name="image" accept="image/png,image/jpeg,image/webp" aria-label="选择二维码图片"' + (hasStored ? '' : ' required') + '><span>选择图片</span></label>' +
              '<span class="gqr-file-name" aria-live="polite">未选择图片</span></div>' +
            '</div>' +
            '<div class="gqr-field">' +
              '<span>码上有效期（到期当日 0 点起失效）</span>' +
              '<div class="gqr-date-row">' +
                '<input type="date" name="expires" required min="' + minDate + '" value="' + esc(defaultDate) + '" aria-label="二维码有效期">' +
                '<button type="button" class="admin-btn admin-btn-secondary admin-btn-sm" data-gqr-days="7">+7 天</button>' +
                '<button type="button" class="admin-btn admin-btn-secondary admin-btn-sm" data-gqr-days="14">+14 天</button>' +
              '</div>' +
            '</div>' +
            '<div class="gqr-actions">' +
              '<button type="submit" class="admin-btn admin-btn-primary">' + iconSvg('upload') + (hasStored ? ' 保存更新' : ' 上传并生效') + '</button>' +
              (hasStored ? '<button type="button" class="admin-btn admin-btn-reject" data-gqr-clear>' + iconSvg('trash') + ' 撤下二维码</button>' : '') +
            '</div>' +
            '<div class="gqr-status-msg' + (isErrorNotice ? ' is-error' : '') + '" role="status" aria-live="polite">' + esc(notice || '') + '</div>' +
          '</form>' +
        '</div>';

      var previewBox = host.querySelector('.gqr-admin-preview');
      _renderGroupQrPreviewBox(previewBox, state.available ? state.image_url : '', '');

      var form = host.querySelector('.gqr-admin-form');
      var fileInput = form.elements.image;
      var fileName = form.querySelector('.gqr-file-name');
      var statusEl = form.querySelector('.gqr-status-msg');
      var submitBtn = form.querySelector('button[type="submit"]');
      var clearBtn = form.querySelector('[data-gqr-clear]');

      var setStatus = function(text, isErr) {
        statusEl.textContent = text || '';
        statusEl.classList.toggle('is-error', !!isErr);
      };

      fileInput.addEventListener('change', function() {
        _revokeGroupQrPreview(host);
        var file = fileInput.files && fileInput.files[0];
        fileName.textContent = file ? file.name : '未选择图片';
        if (!file) {
          _renderGroupQrPreviewBox(previewBox, state.available ? state.image_url : '', '');
          setStatus('', false);
          return;
        }
        if (file.size > 2 * 1024 * 1024) {
          setStatus('图片不能超过 2MB', true);
          fileInput.value = '';
          fileName.textContent = '未选择图片';
          _renderGroupQrPreviewBox(previewBox, state.available ? state.image_url : '', '');
          return;
        }
        var objUrl = URL.createObjectURL(file);
        host._gqrObjectUrl = objUrl;
        _renderGroupQrPreviewBox(previewBox, objUrl, '待上传预览');
        var img = previewBox.querySelector('img');
        if (img) {
          img.addEventListener('error', function() {
            _revokeGroupQrPreview(host);
            _renderGroupQrPreviewBox(previewBox, state.available ? state.image_url : '', '');
            setStatus('所选文件无法作为图片预览，请确认格式为 PNG/JPG/WebP', true);
          }, { once: true });
        }
        setStatus('已选择新图片，确认有效期后点击保存即可生效', false);
      });

      Array.prototype.forEach.call(form.querySelectorAll('[data-gqr-days]'), function(btn) {
        btn.addEventListener('click', function() {
          var days = Number(btn.getAttribute('data-gqr-days')) || 7;
          form.elements.expires.value = _localDateValue(days);
          setStatus('有效期已设为 ' + form.elements.expires.value, false);
        });
      });

      form.onsubmit = function(e) {
        e.preventDefault();
        var file = fileInput.files && fileInput.files[0];
        if (!file && !hasStored) {
          setStatus('请先选择二维码图片', true);
          fileInput.focus();
          return;
        }
        if (file && file.size > 2 * 1024 * 1024) {
          setStatus('图片不能超过 2MB', true);
          return;
        }
        var fd = new FormData();
        if (file) fd.append('image', file);
        fd.append('expires', form.elements.expires.value);
        submitBtn.disabled = true;
        if (clearBtn) clearBtn.disabled = true;
        setStatus('正在保存…', false);
        api('/api/admin/group-qr/', { method: 'POST', body: fd, timeout: 30000 }).then(function() {
          if (typeof clearApiCache === 'function') clearApiCache('/api/group-qr/');
          renderGroupQrAdminCard(host, '已保存，首页轮播和关于页即时生效');
        }).catch(function(err) {
          submitBtn.disabled = false;
          if (clearBtn) clearBtn.disabled = false;
          setStatus('保存失败：' + err.message, true);
        });
      };

      if (clearBtn) {
        clearBtn.addEventListener('click', function() {
          if (!confirm('确认撤下当前交流群二维码？撤下后首页和关于页将隐藏二维码，提示用户通过邮箱或 GitHub 索取。')) return;
          submitBtn.disabled = true;
          clearBtn.disabled = true;
          setStatus('正在撤下…', false);
          api('/api/admin/group-qr/', { method: 'DELETE' }).then(function() {
            if (typeof clearApiCache === 'function') clearApiCache('/api/group-qr/');
            renderGroupQrAdminCard(host, '已撤下当前交流群二维码');
          }).catch(function(err) {
            submitBtn.disabled = false;
            clearBtn.disabled = false;
            setStatus('撤下失败：' + err.message, true);
          });
        });
      }
    }).catch(function(err) {
      if (host.isConnected) host.innerHTML = '<div class="admin-empty">二维码状态加载失败：' + esc(err.message) + '</div>';
    });
  }
