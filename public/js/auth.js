  var currentUser = null;
  // 认证代次用于隔离登录、退出和账号切换期间仍在途的请求。
  var _bnuAuthGeneration = Number(window._bnuAuthGeneration || 0);
  window._bnuAuthGeneration = _bnuAuthGeneration;
  var _pendingVerificationEmail = '';
  var _verificationResendTimer = null;

  function setAuthenticatedUser(user, options) {
    options = options || {};
    var previousId = currentUser && currentUser.id ? String(currentUser.id) : null;
    var nextId = user && user.id ? String(user.id) : null;
    var identityChanged = previousId !== nextId;
    if (!options.preserveGeneration && identityChanged) {
      _bnuAuthGeneration += 1;
      window._bnuAuthGeneration = _bnuAuthGeneration;
    }
    currentUser = user || null;
    if (!options.suppressEvent && identityChanged) {
      window.dispatchEvent(new CustomEvent('bnuauthchange', {
        detail: { userId: nextId, generation: _bnuAuthGeneration }
      }));
    }
    updateAuthUI();
    return currentUser;
  }
  window.setAuthenticatedUser = setAuthenticatedUser;

  function updateAuthUI() {
    const container = document.getElementById('headerLogin');
    if (!container) return;
    if (currentUser) {
      const roleLabel = currentUser.role === 'super_admin' ? ' 总管理' : currentUser.role === 'moderator' ? ' 版主' : currentUser.role === 'sub_moderator' ? ' 小版主' : '';
      var initial = (currentUser.nickname || currentUser.username).charAt(0).toUpperCase();
      var avatarHtml = currentUser.avatar_url
        ? '<img src="' + esc(currentUser.avatar_url) + '" class="user-avatar-img" alt="" style="width:34px;height:34px;border-radius:50%;object-fit:cover">'
        : '<span class="user-avatar-circle" id="userAvatarCircle">' + esc(initial) + '</span>';
      container.innerHTML =
        '<button class="user-avatar-trigger" id="userAvatarTrigger" onclick="toggleNotifDrawer()" title="通知 / 个人中心">' +
          avatarHtml +
          '<span class="notif-badge" id="notifBadge" style="display:none">0</span>' +
        '</button>';
    } else {
      container.innerHTML =
        '<a href="#" class="login-btn" aria-label="登录" onclick="event.preventDefault();showLoginModal()">' +
          '<span class="login-icon gi gi-login"></span><span class="login-text">登录</span>' +
        '</a>';
    }
    var guestAppearance = document.getElementById('guestAppearanceTrigger');
    if (guestAppearance) guestAppearance.style.display = currentUser ? 'none' : '';
    // 管理后台受角色与平民模式控制；我的课程对所有已登录用户开放。
    var showAdmin = currentUser && currentUser.role !== 'user' && !_civilianMode;
    var showTimetable = !!currentUser;
    document.querySelectorAll('#sideAdminLink').forEach(function(link) {
      link.style.display = showAdmin ? '' : 'none';
    });
    document.querySelectorAll('#sideTimetableLink').forEach(function(link) {
      link.style.display = showTimetable ? '' : 'none';
    });
  }


  // 静默刷新当前用户信息（不阻塞 UI）
  var _refreshing = false;
  async function refreshCurrentUser() {
    if (_refreshing || !currentUser) return;
    _refreshing = true;
    var token = getAuthToken();
    try {
      var fresh = await api('/api/auth/me/');
      if (!fresh || token !== getAuthToken() || !currentUser) return;
      var roleChanged = fresh.role !== currentUser.role;
      setAuthenticatedUser(fresh, { preserveGeneration: true });
      if (roleChanged) {
        updateAuthUI();
        // 角色变化时刷新头像首字母
        var circle = document.getElementById('userAvatarCircle');
        if (circle) circle.textContent = (currentUser.nickname || currentUser.username).charAt(0).toUpperCase();
      }
      // 更新头像（即使角色没变，昵称可能变了）
      var circle = document.getElementById('userAvatarCircle');
      if (circle) circle.textContent = (currentUser.nickname || currentUser.username).charAt(0).toUpperCase();
    } catch(e) { /* 静默失败，沿用缓存 */ }
    finally { _refreshing = false; }
  }

  // 点击页面其他地方关闭抽屉
  document.addEventListener('click', function(e) {
    if (e.target.closest('#notifDrawer') || e.target.closest('#userAvatarTrigger') || e.target.closest('#guestAppearanceTrigger')) return;
    var drawer = document.getElementById('notifDrawer');
    if (drawer && drawer.style.display === 'flex') closeNotifDrawer();
  });

  function togglePwdVisibility(inputId, btn) {
    const inp = document.getElementById(inputId);
    if (!inp) return;
    const isVisible = inp.type === 'password';
    inp.type = isVisible ? 'text' : 'password';
    if (btn) {
      btn.classList.toggle('is-visible', isVisible);
      btn.setAttribute('aria-label', isVisible ? '隐藏密码' : '显示密码');
      btn.setAttribute('aria-pressed', String(isVisible));
    }
  }
  // 认证表单仍有内联控件入口；显式暴露，避免脚本加载方式变化时按钮找不到函数。
  window.togglePwdVisibility = togglePwdVisibility;

  // 认证弹窗不刷新页面，上次手选的后缀会残留在 DOM 里；
  // 每次弹窗出现时恢复默认后缀，用户不手动切换就不能变。
  var EMAIL_SUFFIX_DEFAULT = '@mail.bnu.edu.cn';
  function _resetEmailSuffixDefaults() {
    ['loginEmailSuffix', 'regEmailSuffix', 'forgotSuffix'].forEach(function(id) {
      var el = document.getElementById(id);
      if (el) el.value = EMAIL_SUFFIX_DEFAULT;
    });
  }

  function _syncAuthWallBodyState() {
    var ids = ['loginModal', 'registerModal', 'forgotPwdModal', 'resetPwdModal'];
    var open = ids.some(function(id) {
      var el = document.getElementById(id);
      return el && el.style.display === 'flex';
    });
    if (document.body) {
      document.body.classList.toggle('bnu-auth-wall-open', open);
    }
    return open;
  }

  function _resolveGateTargetLabel(explicitTarget) {
    var explicit = typeof explicitTarget === 'string'
      ? explicitTarget
      : (explicitTarget && typeof explicitTarget === 'object' && explicitTarget.targetLabel ? String(explicitTarget.targetLabel) : '');
    if (explicit.trim()) return explicit.trim();
    var active = document.querySelector('.view-section.active');
    var vid = active ? active.id : '';
    if (vid === 'qaView') {
      if (active.classList.contains('qa-detail-mode')) {
        var qt = document.querySelector('#qaContent .qa-detail-title');
        if (qt && qt.textContent.trim()) return qt.textContent.trim();
        return '问答详情';
      }
      return '问答区';
    }
    if (vid === 'searchView') {
      var q = history.state && history.state.searchQuery ? String(history.state.searchQuery).trim() : '';
      return q ? ('搜索：' + q) : '搜索结果';
    }
    if (vid === 'rankingsView') {
      var rt = document.getElementById('rankingsTitle');
      return (rt && rt.textContent.trim()) || '下载排行榜';
    }
    if (vid === 'leaderboardView') return '社区排行榜';
    if (vid === 'plazaView') return '全部课程 · 资料广场';
    if (vid === 'explorerView') {
      var h1 = active.querySelector('.file-area-header h1');
      if (h1 && h1.textContent.trim()) return h1.textContent.trim();
      return '全部课程';
    }
    if (vid === 'fileDetailView') {
      var fd = document.getElementById('fdTitle');
      if (fd && fd.textContent.trim()) return fd.textContent.trim();
      return '资料详情';
    }
    if (vid === 'timetableView') return '我的课程';
    if (vid === 'profileView' || vid === 'myuploadsView' || vid === 'mydownloadsView' || vid === 'myfavoritesView') return '个人中心';
    if (vid === 'notifView') return '我的通知';
    if (vid === 'newCourseView') return '新建课程';
    if (vid === 'uploadView') return '上传资料';
    if (vid === 'userPublicView') return '用户主页';
    return '全部课程与资料';
  }

  function _updateGateDestination(explicitTarget) {
    var targetEl = document.getElementById('gateTargetName');
    if (targetEl) targetEl.textContent = _resolveGateTargetLabel(explicitTarget);
  }

  function _splitBnuEmailInput(inputEl, suffixEl) {
    if (!inputEl || !suffixEl) return;
    var val = inputEl.value.trim();
    var match = val.match(/^([^@\s]+)(@(?:mail\.)?bnu\.edu\.cn)$/i);
    if (match) {
      inputEl.value = match[1];
      suffixEl.value = match[2].toLowerCase();
    }
  }

  function _syncWallEmailHints() {
    [
      ['loginSid', 'loginEmailSuffix', 'loginEmailHint', '学生邮箱通常使用 @mail.bnu.edu.cn，支持粘贴完整邮箱', '教职工邮箱后缀为 @bnu.edu.cn，请确认后缀'],
      ['regSid', 'regEmailSuffix', 'regEmailHint', '学生邮箱通常使用 @mail.bnu.edu.cn，可粘贴完整邮箱（可在数字京师首页进入）', '请确认邮箱后缀为 @bnu.edu.cn（可在数字京师首页进入）'],
      ['forgotSid', 'forgotSuffix', 'forgotEmailHint', '学生邮箱通常使用 @mail.bnu.edu.cn，支持直接粘贴完整邮箱', '教职工邮箱后缀为 @bnu.edu.cn，请确认后缀']
    ].forEach(function(item) {
      var suffixEl = document.getElementById(item[1]);
      var hintEl = document.getElementById(item[2]);
      if (suffixEl && hintEl) {
        hintEl.textContent = suffixEl.value === '@bnu.edu.cn' ? item[4] : item[3];
      }
    });
  }

  (function _bindWallEmailHelpers() {
    var pairs = [
      ['loginSid', 'loginEmailSuffix'],
      ['regSid', 'regEmailSuffix'],
      ['forgotSid', 'forgotSuffix']
    ];
    function bind() {
      pairs.forEach(function(pair) {
        var inp = document.getElementById(pair[0]);
        var sel = document.getElementById(pair[1]);
        if (!inp || !sel || inp.dataset.wallEmailBound) return;
        inp.dataset.wallEmailBound = '1';
        inp.addEventListener('input', function() {
          _splitBnuEmailInput(inp, sel);
          _syncWallEmailHints();
        });
        sel.addEventListener('change', _syncWallEmailHints);
      });
      _syncWallEmailHints();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();
  })();

  function showLoginModal(options) {
    var modal = document.getElementById('loginModal');
    modal.style.display = 'flex';
    _resetEmailSuffixDefaults();
    _syncWallEmailHints();
    _updateGateDestination(options);
    _hideLoginResendAction();
    _syncAuthWallBodyState();
    lockScroll();
    _pushModalHistory(modal);
  }
  function showRegister(options) {
    options = options || {};
    document.getElementById('loginModal').style.display = 'none';
    _hideZhuhaiSiteModal();
    _zhuhaiNoticeShown = false;
    var modal = document.getElementById('registerModal');
    modal.style.display = 'flex';
    _resetEmailSuffixDefaults();
    _syncWallEmailHints();
    if (options.showResend) {
      _showVerificationResendAction(options.message);
    } else {
      _hideVerificationResendAction();
    }
    _syncAuthWallBodyState();
    activateDialog(modal);
    populateIdentitySelects('regCollege', 'regMajor', {}, 'regEducation').then(syncRegisterIdentityHint);
  }
  function showVerificationResend(message) {
    showRegister({ showResend: true, message: message });
    document.getElementById('registerForm').style.display = 'block';
    document.getElementById('registerSuccess').style.display = 'none';
    document.getElementById('registerError').style.display = 'none';
    _clearVerifyCodeState();
    document.querySelectorAll('.register-resend-status').forEach(function(status) {
      status.textContent = message || '填写上方学号并选择邮箱后缀，然后重新发送验证码。';
    });
    var sidInput = document.getElementById('regSid');
    if (sidInput) setTimeout(function() { sidInput.focus(); }, 80);
  }
  function showLogin(options) {
    document.getElementById('registerModal').style.display = 'none';
    _hideZhuhaiSiteModal();
    _zhuhaiNoticeShown = false;
    var modal = document.getElementById('loginModal');
    modal.style.display = 'flex';
    _resetEmailSuffixDefaults();
    _syncWallEmailHints();
    _updateGateDestination(options);
    _hideLoginResendAction();
    _syncAuthWallBodyState();
    activateDialog(modal);
  }

  function onRegisterEmailSuffixChange() {
    _syncWallEmailHints();
    var suffix = document.getElementById('regEmailSuffix');
    if (suffix && suffix.value === '@bnu.edu.cn') {
      alert('学生邮箱的后缀为@mail.bnu.edu.cn，请核实后再注册');
    }
  }

  function _resetAuthModalFieldsOnly() {
    _hideZhuhaiSiteModal();
    _zhuhaiNoticeShown = false;
    document.getElementById('loginModal').style.display = 'none';
    document.getElementById('registerModal').style.display = 'none';
    document.getElementById('loginError').style.display = 'none';
    document.getElementById('registerError').style.display = 'none';
    document.getElementById('registerResendAction').style.display = 'none';
    _hideLoginResendAction();
    document.getElementById('registerSuccess').style.display = 'none';
    document.getElementById('registerForm').style.display = 'block';
    _clearVerificationResendState();
    _clearVerifyCodeState();
    _pendingVerificationEmail = '';
    var pw = document.getElementById('regPassword');
    var pwc = document.getElementById('regPasswordConfirm');
    var legalConsent = document.getElementById('regLegalConsent');
    if (pw) pw.value = '';
    if (pwc) pwc.value = '';
    if (legalConsent) legalConsent.checked = true;
  }

  function closeAuthModal() {
    // 问答区访客关闭登录提示时，_popModalHistory() 会触发 qa 的 popstate
    // 重绘；标记这一次关闭，避免重绘再次把登录弹窗打开形成死循环。
    var dismissingQaLogin = !currentUser &&
      typeof isQaViewActive === 'function' && isQaViewActive();
    if (dismissingQaLogin) {
      window._qaLoginPending = false;
      window._qaLoginPromptDismissed = true;
    }
    _resetAuthModalFieldsOnly();
    _syncAuthWallBodyState();
    unlockScroll();
    _popModalHistory();
  }

  function closeAuthModalAndGoHome() {
    window._qaLoginPending = false;
    window._qaLoginPromptDismissed = false;
    _resetAuthModalFieldsOnly();
    ['forgotPwdModal', 'resetPwdModal'].forEach(function(id) {
      var el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
    _syncAuthWallBodyState();
    unlockScroll();
    ['loginModal', 'registerModal', 'forgotPwdModal', 'resetPwdModal'].forEach(function(id) {
      var el = document.getElementById(id);
      if (el && typeof deactivateDialog === 'function') deactivateDialog(el);
    });
    if (history.state && history.state._modal) {
      history.replaceState({ _bnusparks: true, view: 'home', scrollY: 0 }, '', '/');
    }
    if (typeof showHome === 'function') {
      if (typeof _suppressingPushState !== 'undefined') {
        _suppressingPushState = true;
        try { showHome(); } finally { _suppressingPushState = false; }
      } else {
        showHome();
      }
    }
  }
  window.closeAuthModalAndGoHome = closeAuthModalAndGoHome;

  // 珠海校区学院集合：与 backend College.Campus.ZHUHAI / majors_catalog.ZHUHAI_COLLEGES 对齐；
  // 若走 /api/colleges/ 兜底路径，也会同步吸收 campus === '珠海' 的条目。
  var _ZHUHAI_COLLEGES = {
    '文理学院': true,
    '未来教育学院': true,
    '湾区国际商学院': true,
    '未来设计学院': true,
    '国家安全与应急管理学院': true,
    '未来技术学院': true,
  };
  var _zhuhaiNoticeShown = false;

  function _isZhuhaiCollege(collegeName) {
    return !!(collegeName && Object.prototype.hasOwnProperty.call(_ZHUHAI_COLLEGES, collegeName));
  }

  function _hideZhuhaiSiteModal() {
    var modal = document.getElementById('zhuhaiSiteModal');
    if (modal) modal.style.display = 'none';
  }

  function showZhuhaiSiteModal() {
    var modal = document.getElementById('zhuhaiSiteModal');
    if (!modal) {
      alert('珠海站点为zh.bnusparks.cn，正在建设中，请多支持。');
      return;
    }
    modal.style.display = 'flex';
    if (typeof activateDialog === 'function') activateDialog(modal);
  }

  function closeZhuhaiSiteModal() {
    var modal = document.getElementById('zhuhaiSiteModal');
    _hideZhuhaiSiteModal();
    var regModal = document.getElementById('registerModal');
    if (regModal && regModal.style.display !== 'none') {
      if (typeof activateDialog === 'function') activateDialog(regModal);
      var majorEl = document.getElementById('regMajor');
      if (majorEl && !majorEl.disabled) {
        requestAnimationFrame(function() { majorEl.focus(); });
      }
    } else if (typeof deactivateDialog === 'function') {
      deactivateDialog(modal);
    }
  }
  window.closeZhuhaiSiteModal = closeZhuhaiSiteModal;

  function checkRegisterZhuhaiPrompt() {
    var collegeEl = document.getElementById('regCollege');
    var majorEl = document.getElementById('regMajor');
    var college = collegeEl ? collegeEl.value : '';
    var major = majorEl ? majorEl.value : '';
    if (!_isZhuhaiCollege(college)) {
      _zhuhaiNoticeShown = false;
      return false;
    }
    if (!major) return false;
    if (_zhuhaiNoticeShown) return false;
    _zhuhaiNoticeShown = true;
    showZhuhaiSiteModal();
    return true;
  }

  // ── 身份标签三级联动（v245）：培养层次 → 学院 → 专业 ──
  // 数据源 /api/majors/（Major 专业库）：本科=课程树同步（文理学院等带系建制），
  // 硕博=学位授权点目录。硕博专业按 学硕/专硕（学博/专博）optgroup 分组；
  // 本科条目带 department（所属系）时同样按系 optgroup 分组；
  // 目录拉取失败时本科回退课程树口径、硕博仅提供「其他」。
  // preset = { college, major }，用于编辑时回填当前身份。
  var _identityCatalogPromise = null;
  var _GRAD_TRACK_LABELS = {
    '硕士': { academic: '学硕', professional: '专硕' },
    '博士': { academic: '学博', professional: '专博' },
  };

  function _identityCatalog() {
    if (!_identityCatalogPromise) {
      _identityCatalogPromise = api('/api/majors/').catch(function() { return null; });
    }
    return _identityCatalogPromise;
  }

  function _identityLevel(educationSelId) {
    var el = document.getElementById(educationSelId);
    var value = el ? el.value : '';
    // 未选层次时先按本科给默认选项；选择层次后切换即重灌
    return value || '本科';
  }

  function _isGradLevel(level) {
    return level === '硕士' || level === '博士';
  }

  async function populateIdentitySelects(collegeSelId, majorSelId, preset, educationSelId) {
    preset = preset || {};
    const collegeSel = document.getElementById(collegeSelId);
    const majorSel = document.getElementById(majorSelId);
    if (!collegeSel || !majorSel) return;
    var level = _identityLevel(educationSelId);
    const catalog = await _identityCatalog();
    var ordered = null;
    if (catalog && catalog[level]) {
      // 目录可用：学院取目录键（按层次过滤），经济与工商管理学院排第一，最后「其他」（预防学院未收录）
      ordered = Object.keys(catalog[level]).sort(function(a, b) {
        var aEc = /经济与工商/.test(a);
        var bEc = /经济与工商/.test(b);
        return aEc === bEc ? 0 : (aEc ? -1 : 1);
      });
    } else if (level !== '本科') {
      // 目录不可用且硕博无兜底来源：只有「其他」
      collegeSel.innerHTML = '<option value="">学院</option><option value="其他">其他</option>';
      if (preset.college === '其他') collegeSel.value = '其他';
      await fillIdentityMajors(collegeSelId, majorSelId, preset.major || '', educationSelId);
      return;
    } else {
      // 本科目录不可用：回退旧的 /api/colleges/ 逻辑
      let colleges = [];
      try { colleges = await api('/api/colleges/'); } catch(e) { /* 拉取失败则只有「其他」 */ }
      colleges.forEach(function(c) {
        if (c && c.campus === '珠海' && c.name) _ZHUHAI_COLLEGES[c.name] = true;
      });
      ordered = colleges.map(function(c) { return c.name; }).sort(function(a, b) {
        var aEc = /经济与工商/.test(a);
        var bEc = /经济与工商/.test(b);
        return aEc === bEc ? 0 : (aEc ? -1 : 1);
      });
    }
    collegeSel.innerHTML = '<option value="">学院</option>' +
      ordered.map(function(name) { return '<option value="' + esc(name) + '">' + esc(name) + '</option>'; }).join('') +
      '<option value="其他">其他</option>';
    if (preset.college && ordered.indexOf(preset.college) !== -1) collegeSel.value = preset.college;
    await fillIdentityMajors(collegeSelId, majorSelId, preset.major || '', educationSelId);
  }

  // 依据所选学院联动专业列表；「其他」学院 → 专业强制「其他」
  async function fillIdentityMajors(collegeSelId, majorSelId, presetMajor, educationSelId) {
    const collegeSel = document.getElementById(collegeSelId);
    const majorSel = document.getElementById(majorSelId);
    if (!collegeSel || !majorSel) return;
    var college = collegeSel.value;
    if (!college) {
      majorSel.innerHTML = '<option value="">专业</option>';
      majorSel.value = '';
      majorSel.disabled = true;
      return;
    }
    if (college === '其他') {
      majorSel.innerHTML = '<option value="其他">其他</option>';
      majorSel.value = '其他';
      majorSel.disabled = true;
      return;
    }
    var level = _identityLevel(educationSelId);
    const catalog = await _identityCatalog();
    if (catalog && catalog[level] && catalog[level][college]) {
      var entries = catalog[level][college];
      var html = '<option value="">请选择专业…</option>';
      if (_isGradLevel(level)) {
        var labels = _GRAD_TRACK_LABELS[level];
        ['academic', 'professional'].forEach(function(track) {
          var group = entries.filter(function(e) { return e.track === track; });
          if (group.length) {
            html += '<optgroup label="' + labels[track] + '">' +
              group.map(function(e) {
                return '<option value="' + esc(e.name) + '">' + esc(e.name) + '</option>';
              }).join('') + '</optgroup>';
          }
        });
      } else {
        // 本科：目录条目为 {name, department?}（旧缓存可能仍是字符串）；
        // 无系归属平铺，有系归属按系 optgroup 分组（与硕博 学硕/专硕 同款交互），
        // 系顺序 = 建库目录顺序（学院官网系级建制）。
        var deptGroups = [];
        var deptIndex = {};
        var flatNames = [];
        entries.forEach(function(e) {
          if (typeof e === 'string') { flatNames.push(e); return; }
          var dept = e.department || '';
          if (!dept) { flatNames.push(e.name); return; }
          if (!Object.prototype.hasOwnProperty.call(deptIndex, dept)) {
            deptIndex[dept] = deptGroups.length;
            deptGroups.push({ name: dept, majors: [] });
          }
          deptGroups[deptIndex[dept]].majors.push(e.name);
        });
        html += flatNames.map(function(name) {
          return '<option value="' + esc(name) + '">' + esc(name) + '</option>';
        }).join('');
        deptGroups.forEach(function(g) {
          html += '<optgroup label="' + esc(g.name) + '">' +
            g.majors.map(function(name) {
              return '<option value="' + esc(name) + '">' + esc(name) + '</option>';
            }).join('') + '</optgroup>';
        });
      }
      html += '<option value="其他">其他</option>';
      majorSel.innerHTML = html;
      majorSel.disabled = false;
      if (presetMajor && entries.some(function(e) {
        return (typeof e === 'string' ? e : e.name) === presetMajor;
      })) {
        majorSel.value = presetMajor;
      }
      return;
    }
    if (level !== '本科') {
      // 目录无该学院条目（或拉取失败）：硕博仅「其他」可选
      majorSel.innerHTML = '<option value="其他">其他</option>';
      majorSel.value = '其他';
      majorSel.disabled = false;
      return;
    }
    // 本科目录不可用：回退课程树口径（与建库同步规则一致）
    if (typeof courseTree === 'undefined' || !courseTree || !courseTree['专业课']) {
      if (typeof ensureFeature === 'function' && typeof loadCourseTree !== 'function') {
        await ensureFeature('explorer');
      }
      if (typeof loadCourseTree === 'function') await loadCourseTree();
    }
    var kids = (typeof courseTree !== 'undefined' && courseTree && courseTree['专业课'] && courseTree['专业课'].children) || [];
    var colNode = kids.find(function(c) { return c.name === college; }) || null;
    // 只抓取「父节点」（有子目录）作为专业选项，过滤 divider
    var majors = (colNode && colNode.children || []).filter(function(c) {
      return !c.divider && c.children && c.children.length;
    });
    majorSel.innerHTML = '<option value="">请选择专业…</option>' +
      majors.map(function(m) { return '<option value="' + esc(m.name) + '">' + esc(m.name) + '</option>'; }).join('') +
      '<option value="其他">其他</option>';
    majorSel.disabled = false;
    if (presetMajor && majors.some(function(m) { return m.name === presetMajor; })) {
      majorSel.value = presetMajor;
    }
  }

  // 培养层次切换：清空已选学院/专业，重灌该层次的学院列表（注册表单）
  function onRegEducationChange() {
    _zhuhaiNoticeShown = false;
    _resetIdentityCollegeMajor('regCollege', 'regMajor');
    return populateIdentitySelects('regCollege', 'regMajor', {}, 'regEducation').then(syncRegisterIdentityHint);
  }

  // 培养层次切换（个人中心编辑模态）
  function onIdentityEducationChange() {
    _resetIdentityCollegeMajor('_idnCollege', '_idnMajor');
    return populateIdentitySelects('_idnCollege', '_idnMajor', {}, '_idnEducation');
  }

  function _resetIdentityCollegeMajor(collegeSelId, majorSelId) {
    var collegeSel = document.getElementById(collegeSelId);
    var majorSel = document.getElementById(majorSelId);
    if (collegeSel) collegeSel.value = '';
    if (majorSel) {
      majorSel.innerHTML = '<option value="">专业</option>';
      majorSel.value = '';
      majorSel.disabled = true;
    }
  }

  function onRegCollegeChange() {
    var collegeEl = document.getElementById('regCollege');
    if (!collegeEl || !_isZhuhaiCollege(collegeEl.value)) {
      _zhuhaiNoticeShown = false;
    }
    return fillIdentityMajors('regCollege', 'regMajor', '', 'regEducation').then(function() {
      syncRegisterIdentityHint();
      checkRegisterZhuhaiPrompt();
    });
  }

  function onRegMajorChange() {
    syncRegisterIdentityHint();
    checkRegisterZhuhaiPrompt();
  }
  window.onRegMajorChange = onRegMajorChange;

  function syncRegisterIdentityHint() {
    var education = document.getElementById('regEducation');
    var major = document.getElementById('regMajor');
    var hint = document.querySelector('#registerForm .mf-label-hint');
    if (!education || !major || !hint) return false;
    var warning = education.value === '本科' && major.value === '其他';
    hint.classList.toggle('mf-label-hint--warning', warning);
    // v245：提示随培养层次切换口径
    hint.textContent = education.value === '硕士'
      ? '（按学硕/专硕与实际学位类型选择；无对应专业选「其他」）'
      : education.value === '博士'
        ? '（按学博/专博与实际学位类型选择；无对应专业选「其他」）'
        : '（大类招生请填目标专业，勿选“其他”）';
    return warning;
  }

  async function handleLogin(e) {
    e.preventDefault();
    const el = document.getElementById('loginError');
    try {
      var sidInput = document.getElementById('loginSid');
      var suffixEl = document.getElementById('loginEmailSuffix');
      _splitBnuEmailInput(sidInput, suffixEl);
      var sid = sidInput.value.trim();
      var remember = document.getElementById('loginRemember').checked;
      if (!sid) throw new Error('请输入学号或北师大邮箱');
      var suffix = suffixEl ? suffixEl.value : '@mail.bnu.edu.cn';
      var email = sid.indexOf('@') === -1 ? (sid + suffix) : sid.toLowerCase();
      // 前端按所选后缀组合完整邮箱，再交给后端认证。
      const data = await api('/api/auth/login/', { method: 'POST',
        body: { username: email, password: document.getElementById('loginPassword').value, remember: remember } });
      _persistToken(data.token, remember, data.user && data.user.id);
      setAuthenticatedUser(data.user);
      var resumeQa = !!window._qaLoginPending;
      window._qaLoginPending = false;
      closeAuthModal(); updateAuthUI();
      if (resumeQa && typeof isQaViewActive === 'function' && isQaViewActive() && typeof renderQaView === 'function') {
        renderQaView();
      }
    } catch (err) {
      var message = err.message || '登录失败';
      el.textContent = message;
      el.style.display = 'block';
      if (/请先验证邮箱|未验证/.test(message)) {
        _showLoginResendAction();
      } else {
        _hideLoginResendAction();
      }
    }
    return false;
  }

  // ── 忘记密码 ──
  function showForgotPassword() {
    var hadAuthModal = ['loginModal', 'registerModal'].some(function(id) {
      return document.getElementById(id).style.display !== 'none';
    });
    _hideZhuhaiSiteModal();
    _zhuhaiNoticeShown = false;
    document.getElementById('loginModal').style.display = 'none';
    document.getElementById('registerModal').style.display = 'none';
    var modal = document.getElementById('forgotPwdModal');
    modal.style.display = 'flex';
    _resetEmailSuffixDefaults();
    _syncWallEmailHints();
    document.getElementById('forgotPwdForm').style.display = 'block';
    document.getElementById('forgotPwdSuccess').style.display = 'none';
    document.getElementById('forgotPwdError').style.display = 'none';
    _syncAuthWallBodyState();
    if (!hadAuthModal) { lockScroll(); _pushModalHistory(modal); }
    else activateDialog(modal);
  }

  function closeForgotPwdModal() {
    document.getElementById('forgotPwdModal').style.display = 'none';
    document.getElementById('forgotPwdForm').style.display = 'block';
    document.getElementById('forgotPwdSuccess').style.display = 'none';
    document.getElementById('forgotPwdError').style.display = 'none';
    _syncAuthWallBodyState();
    unlockScroll();
    _popModalHistory();
  }

  async function handleForgotPassword(e) {
    e.preventDefault();
    const el = document.getElementById('forgotPwdError');
    const success = document.getElementById('forgotPwdSuccess');
    const form = document.getElementById('forgotPwdForm');
    try {
      var sidInput = document.getElementById('forgotSid');
      var suffixEl = document.getElementById('forgotSuffix');
      _splitBnuEmailInput(sidInput, suffixEl);
      var sid = sidInput.value.trim();
      if (!sid) throw new Error('请输入学号或北师大邮箱');
      // 用户自选邮箱后缀，拼成完整邮箱提交（后端按完整邮箱查找）
      var suffix = (suffixEl && suffixEl.value) || '@mail.bnu.edu.cn';
      var email = sid.indexOf('@') === -1 ? (sid + suffix) : sid.toLowerCase();
      const data = await api('/api/auth/forgot-password/', { method: 'POST',
        body: { email: email } });
      document.getElementById('forgotPwdMsg').textContent = data.message;
      el.style.display = 'none';
      form.style.display = 'none';
      success.style.display = 'block';
    } catch (err) { el.textContent = err.message; el.style.display = 'block'; }
    return false;
  }

  // ── 重置密码 ──
  let _resetUid = null, _resetToken = null;

  function showResetPassword(uid, token) {
    _resetUid = uid;
    _resetToken = token;
    document.getElementById('forgotPwdModal').style.display = 'none';
    document.getElementById('loginModal').style.display = 'none';
    var modal = document.getElementById('resetPwdModal');
    modal.style.display = 'flex';
    document.getElementById('resetPwdForm').style.display = 'block';
    document.getElementById('resetPwdSuccess').style.display = 'none';
    document.getElementById('resetPwdError').style.display = 'none';
    document.getElementById('resetNewPwd').value = '';
    document.getElementById('resetConfirmPwd').value = '';
    _syncAuthWallBodyState();
    lockScroll();
    _pushModalHistory(modal);
  }

  function closeResetPwdModal() {
    document.getElementById('resetPwdModal').style.display = 'none';
    document.getElementById('resetPwdForm').style.display = 'block';
    document.getElementById('resetPwdSuccess').style.display = 'none';
    document.getElementById('resetPwdError').style.display = 'none';
    _resetUid = null; _resetToken = null;
    _syncAuthWallBodyState();
    unlockScroll();
    _popModalHistory();
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    const el = document.getElementById('resetPwdError');
    const success = document.getElementById('resetPwdSuccess');
    const form = document.getElementById('resetPwdForm');
    const newPwd = document.getElementById('resetNewPwd').value;
    const confirmPwd = document.getElementById('resetConfirmPwd').value;

    if (newPwd !== confirmPwd) {
      el.textContent = '两次输入的密码不一致';
      el.style.display = 'block';
      return false;
    }
    if (newPwd.length < 8) {
      el.textContent = '密码长度至少 8 位';
      el.style.display = 'block';
      return false;
    }

    try {
      const data = await api('/api/auth/reset-password/', { method: 'POST',
        body: { uid: _resetUid, token: _resetToken, new_password: newPwd } });
      el.style.display = 'none';
      form.style.display = 'none';
      success.style.display = 'block';
      // 清理 URL 参数
      const url = new URL(window.location);
      url.searchParams.delete('uid');
      url.searchParams.delete('token');
      window.history.replaceState({}, '', url);
    } catch (err) { el.textContent = err.message; el.style.display = 'block'; }
    return false;
  }

  // 页面加载时检测 URL 参数 (reset-password 链接)
  (function checkResetParams() {
    const params = new URLSearchParams(window.location.search);
    const uid = params.get('uid');
    const token = params.get('token');
    if (uid && token) {
      // 等 DOM 加载完毕再显示
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function() {
          setTimeout(function() { showResetPassword(uid, token); }, 100);
        });
      } else {
        setTimeout(function() { showResetPassword(uid, token); }, 100);
      }
    }
  })();

  // ── 注册验证邮件重发 ──
  function _showVerificationResendAction(message) {
    var action = document.getElementById('registerResendAction');
    if (action) action.style.display = 'block';
    if (message) {
      document.querySelectorAll('#registerResendAction .register-resend-status').forEach(function(status) {
        status.textContent = message;
      });
    }
  }

  function _hideVerificationResendAction() {
    var action = document.getElementById('registerResendAction');
    if (action) action.style.display = 'none';
    _clearVerificationResendState();
  }

  function _showLoginResendAction() {
    var action = document.getElementById('loginResendAction');
    if (action) action.style.display = 'block';
  }

  function _hideLoginResendAction() {
    var action = document.getElementById('loginResendAction');
    if (action) action.style.display = 'none';
  }

  function _clearVerificationResendState() {
    if (_verificationResendTimer) {
      clearTimeout(_verificationResendTimer);
      _verificationResendTimer = null;
    }
    document.querySelectorAll('.register-resend-btn').forEach(function(btn) {
      btn.disabled = false;
      btn.textContent = '重新发送验证码';
    });
    document.querySelectorAll('.register-resend-status').forEach(function(status) {
      status.textContent = '';
    });
  }

  function _startVerificationResendCooldown(seconds, message) {
    var remaining = Math.max(1, Number(seconds) || 60);
    if (_verificationResendTimer) clearTimeout(_verificationResendTimer);
    document.querySelectorAll('.register-resend-btn').forEach(function(btn) {
      btn.disabled = true;
    });

    function tick() {
      var suffix = remaining > 0 ? '（' + remaining + ' 秒后可再次发送）' : '';
      document.querySelectorAll('.register-resend-btn').forEach(function(btn) {
        btn.disabled = remaining > 0;
        btn.textContent = remaining > 0 ? '重新发送（' + remaining + ' 秒）' : '重新发送验证码';
      });
      document.querySelectorAll('.register-resend-status').forEach(function(status) {
        status.textContent = (message || '验证码已重新发送。') + suffix;
      });
      if (remaining > 0) {
        remaining--;
        _verificationResendTimer = setTimeout(tick, 1000);
      } else {
        _verificationResendTimer = null;
      }
    }
    tick();
  }

  // ── 注册验证码面板：注册成功 / 重发验证码后共用 ──
  function _showVerifyCodePanel() {
    var form = document.getElementById('registerForm');
    var errBox = document.getElementById('registerError');
    var resendAction = document.getElementById('registerResendAction');
    var success = document.getElementById('registerSuccess');
    if (form) form.style.display = 'none';
    if (errBox) errBox.style.display = 'none';
    if (resendAction) resendAction.style.display = 'none';
    if (!success) return;
    success.style.display = 'block';
    var target = document.getElementById('codeTargetEmail');
    if (target) target.textContent = _pendingVerificationEmail || '';
    var codeInput = document.getElementById('regCode');
    if (codeInput) setTimeout(function() { codeInput.focus(); }, 80);
  }

  function _clearVerifyCodeState() {
    var codeInput = document.getElementById('regCode');
    if (codeInput) codeInput.value = '';
    var codeError = document.getElementById('codeError');
    if (codeError) {
      codeError.textContent = '';
      codeError.style.display = 'none';
    }
  }

  async function handleVerifyCode(e) {
    e.preventDefault();
    var el = document.getElementById('codeError');
    var codeInput = document.getElementById('regCode');
    var code = codeInput ? codeInput.value.replace(/\s+/g, '') : '';
    el.textContent = '';
    el.style.display = 'none';
    if (!/^\d{6}$/.test(code)) {
      el.textContent = '请输入邮件中的 6 位数字验证码';
      el.style.display = 'block';
      return false;
    }
    if (!_pendingVerificationEmail) {
      el.textContent = '验证会话已丢失，请重新注册或重新发送验证码';
      el.style.display = 'block';
      return false;
    }
    var submitBtn = document.querySelector('#verifyCodeForm button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    try {
      var data = await api('/api/auth/verify-email-code/', { method: 'POST',
        body: { email: _pendingVerificationEmail, code: code } });
      // 验证成功即视为登录成功：与登录/旧链接验证共用 token 持久化路径
      if (data.token) {
        _persistToken(data.token, true, data.user && data.user.id);
      }
      setAuthenticatedUser(data.user || null);
      closeAuthModal();
    } catch (err) {
      el.textContent = err.message;
      el.style.display = 'block';
      // 码作废/过期时清空输入，方便直接粘贴重发后的新码
      if (codeInput && /作废|过期|重新获取/.test(err.message || '')) {
        codeInput.value = '';
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
    return false;
  }

  async function resendVerificationEmail() {
    var statuses = document.querySelectorAll('.register-resend-status');
    var buttons = document.querySelectorAll('.register-resend-btn');
    var sidInput = document.getElementById('regSid');
    var sid = sidInput ? sidInput.value.trim() : '';
    if (sid) {
      var suffixEl = document.getElementById('regEmailSuffix');
      var suffix = suffixEl ? suffixEl.value : '@mail.bnu.edu.cn';
      _pendingVerificationEmail = sid.indexOf('@') === -1 ? sid + suffix : sid.toLowerCase();
    }
    if (!_pendingVerificationEmail) {
      statuses.forEach(function(status) { status.textContent = '请先填写上方学号并选择邮箱后缀。'; });
      return;
    }
    buttons.forEach(function(btn) { btn.disabled = true; });
    statuses.forEach(function(status) { status.textContent = '正在发送验证码…'; });
    try {
      var data = await api('/api/auth/resend-verification/', { method: 'POST',
        body: { email: _pendingVerificationEmail } });
      // 重发后同样进入验证码输入面板；倒计时在面板内继续走
      _showVerifyCodePanel();
      _startVerificationResendCooldown(data.cooldown_seconds, data.message);
    } catch (err) {
      buttons.forEach(function(btn) { btn.disabled = false; });
      statuses.forEach(function(status) { status.textContent = err.message; });
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    const el = document.getElementById('registerError');
    const form = document.getElementById('registerForm');
    const success = document.getElementById('registerSuccess');
    try {
      var legalConsent = document.getElementById('regLegalConsent');
      if (!legalConsent || !legalConsent.checked) throw new Error('请先阅读并同意用户协议与隐私政策');
      var sid = document.getElementById('regSid').value.trim();
      if (!sid) throw new Error('请输入学号');
      var suffix = document.getElementById('regEmailSuffix') ? document.getElementById('regEmailSuffix').value : '@mail.bnu.edu.cn';
      var email = sid.indexOf('@') === -1 ? sid + suffix : sid.toLowerCase();
      _pendingVerificationEmail = email;
      var password = document.getElementById('regPassword').value;
      var passwordConfirm = document.getElementById('regPasswordConfirm').value;
      var education = (document.getElementById('regEducation') || { value: '' }).value || '';
      var college = (document.getElementById('regCollege') || { value: '' }).value || '';
      var major = (document.getElementById('regMajor') || { value: '' }).value || '';
      if (password.length < 8) throw new Error('密码长度至少 8 位');
      if (password !== passwordConfirm) throw new Error('两次密码输入不一致');
      if (!education || !college || !major) throw new Error('请选择培养层次、学院和专业');
      syncRegisterIdentityHint();
      await api('/api/auth/register/', { method: 'POST',
        body: { email: email,
                nickname: document.getElementById('regNickname').value.trim(),
                password: password,
                education: education,
                college: college,
                major: major } });
      // 不自动登录 — 用户需输入邮件中的验证码；成功后自动登录
      _showVerifyCodePanel();
      // 清除密码字段
      document.getElementById('regPassword').value = '';
      document.getElementById('regPasswordConfirm').value = '';
    } catch (err) {
      el.textContent = err.message;
      el.style.display = 'block';
      success.style.display = 'none';
      var canResend = (err.message || '').indexOf('未验证') !== -1;
      if (canResend) {
        _showVerificationResendAction('该邮箱已注册但尚未验证，可在这里重新获取验证码。');
      } else {
        _hideVerificationResendAction();
      }
    }
    return false;
  }

  function logout() {
    clearAuthToken();
    if (typeof resetAppearanceToGuest === 'function') resetAppearanceToGuest();
    setAuthenticatedUser(null);
    location.reload();
  }

  // ── Token 持久化：sessionStorage（当前会话）+ localStorage（跨会话） ──
  function _persistToken(token, remember, userId) {
    setAuthTokenCache(token);
    sessionStorage.setItem('token', token);
    sessionStorage.setItem('bnusparks_auth_initialized', '1');
    if (userId) sessionStorage.setItem('bnusparks_user_id', String(userId));
    else sessionStorage.removeItem('bnusparks_user_id');
    localStorage.setItem('token', token);
    localStorage.setItem('_loginTime', Date.now().toString());
    localStorage.setItem('_loginRemember', remember ? '1' : '0');
    if (userId) localStorage.setItem('bnusparks_user_id', String(userId));
  }

  async function checkAuth() {
    const token = getAuthToken();
    if (!token) { setAuthenticatedUser(null, { preserveGeneration: true }); return; }
    try {
      var user = await api('/api/auth/me/');
      if (token !== getAuthToken()) return;
      if (user && user.id) sessionStorage.setItem('bnusparks_user_id', String(user.id));
      setAuthenticatedUser(user);
    }
    catch (err) {
      if (token !== getAuthToken()) return;
      // 只有服务端明确拒绝认证时才清 token；断网/超时保留会话，避免误登出。
      if (err && (err.status === 401 || err.status === 403)) _clearStaleToken();
      setAuthenticatedUser(null, { preserveGeneration: true });
    }
  }

  function _clearStaleToken() {
    clearAuthToken();
  }

  var _notifCountPromise = null;

  // 启动、focus、visibilitychange 可能同时触发徽章刷新；复用进行中的请求。
  function loadNotifCount() {
    if (_notifCountPromise) return _notifCountPromise;
    var promise = _loadNotifCount();
    _notifCountPromise = promise;
    promise.then(function() {
      if (_notifCountPromise === promise) _notifCountPromise = null;
    }, function() {
      if (_notifCountPromise === promise) _notifCountPromise = null;
    });
    return promise;
  }

  async function _loadNotifCount() {
    try {
      // F05：徽章轮询走服务端 count-only 分支（只查权威未读数，不取列表）。
      // 本地已读集合的扣减只对“已标已读但服务端尚未确认”的瞬时窗口生效——
      // 服务端确认后下一次轮询即为权威口径，红点不回弹。
      const data = await api('/api/auth/notifications/?count_only=1');
      const badge = document.getElementById('notifBadge');
      if (!badge) return;
      // 与通知中心同一口径：服务端未读 && 本地未标已读
      // v=164.1：分页后列表只含第 1 页，未读数必须以 unread_count 为权威，
      // 再扣掉本地已标已读但服务端仍未读的（瞬时同步窗口）
      var readSet = (typeof _getReadNotifSet === 'function') ? _getReadNotifSet() : new Set();
      var realUnread = data.unread_count || 0;
      if (data.list) {
        data.list.forEach(function(n) {
          if (!n.is_read && readSet.has(n.id)) realUnread--;
        });
      }
      // count-only 响应不带列表：按本地已读集合里“最近标记”的数量兜底扣减，
      // 防止标记请求仍在途时红点闪回。集合来自通知中心的本地已读缓存。
      if (!data.list && readSet.size && typeof _getUnconfirmedReadCount === 'function') {
        realUnread -= _getUnconfirmedReadCount();
      }
      if (realUnread < 0) realUnread = 0;
      if (realUnread > 0) {
        badge.textContent = realUnread > 99 ? '99+' : realUnread;
        badge.style.display = '';
      } else {
        badge.style.display = 'none';
      }
    } catch(e) { /* ignore */ }
  }

  // F05：登录/刷新时 /auth/me 已附带权威 unread_count——直接渲染徽章，
  // 不再立即重复发一次通知请求；轮询仍走 count_only。
  function applyPresetNotifCount(unread) {
    var badge = document.getElementById('notifBadge');
    if (!badge || typeof unread !== 'number' || unread < 0) return;
    if (unread > 0) {
      badge.textContent = unread > 99 ? '99+' : unread;
      badge.style.display = '';
    } else {
      badge.style.display = 'none';
    }
  }
