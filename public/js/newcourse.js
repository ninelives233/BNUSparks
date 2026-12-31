  // ═══════════════════════════════════════════════════════════
  // 新建课程视图（v=142）
  // 首页上传弹窗 →「新建课程」→ 本视图；通识课/专业课分段表单，
  // 提交新建课程申请（可随附文件），管理员审核后创建课程文件夹。
  // ═══════════════════════════════════════════════════════════

  var _ncState = {
    college: null,      // 选中的学院 { id, name }
    majorNode: null,    // 选中的专业节点（课程树节点）
    targetCatId: null,  // 选中的目标 CourseCategory id
    targetPath: '',     // 目标路径字符串
  };
  var _ncColleges = [];   // 学院列表缓存
  var _ncRequestStatusSeq = { G: 0, M: 0 };

  function _ncEl(id) { return document.getElementById(id); }

  function _ncRequestCode(code) {
    return String(code || '').trim().toUpperCase().replace(/[\-*]/g, '');
  }

  function _ncRejectionEl(prefix) {
    return _ncEl(prefix === 'G' ? 'ncGeneralRejection' : 'ncMajorRejection');
  }

  function _ncHideRejection(prefix) {
    var el = _ncRejectionEl(prefix);
    if (!el) return;
    el.style.display = 'none';
    el.innerHTML = '';
  }

  function _ncShowRejection(prefix, item, code) {
    var el = _ncRejectionEl(prefix);
    if (!el || !item || item.status !== 'rejected') return;
    var nameEl = _ncEl(prefix === 'G' ? 'ncGeneralName' : 'ncMName');
    var name = (nameEl && nameEl.value || '').trim() || item.course_name || code;
    var reason = String(item.review_notes || item.reviewNotes || '').trim() || '未填写';
    el.innerHTML = '<span class="nc-rejection-mark">!</span><div>' +
      '<strong>上次申请已被驳回，请先查看原因</strong>' +
      '<p class="nc-rejection-course">课程：「' + esc(name) + '」</p>' +
      '<p><b>驳回原因：</b>' + esc(reason) + '</p>' +
      '<p>请根据原因调整课程信息和所属位置后，再提交新的申请。</p>' +
      '</div>';
    el.style.display = '';
  }

  async function _ncRefreshRejection(prefix) {
    var codeEl = _ncEl(prefix === 'G' ? 'ncGeneralCode' : 'ncMCode');
    var code = _ncRequestCode(codeEl && codeEl.value);
    var seq = ++_ncRequestStatusSeq[prefix];
    if (!code || typeof api !== 'function') {
      _ncHideRejection(prefix);
      return;
    }
    try {
      var res = await api('/api/courses/request/status/?codes=' + encodeURIComponent(code));
      var currentCode = _ncRequestCode(codeEl && codeEl.value);
      if (seq !== _ncRequestStatusSeq[prefix] || currentCode !== code) return;
      var items = res && res.items && typeof res.items === 'object' ? res.items : {};
      var item = items[code];
      if (item && item.status === 'rejected') _ncShowRejection(prefix, item, code);
      else _ncHideRejection(prefix);
    } catch (e) {
      if (seq === _ncRequestStatusSeq[prefix]) _ncHideRejection(prefix);
    }
  }

  // 复位所有提交按钮（v=147：修复「提交中…」卡死——成功/失败后重进视图按钮一直是禁用态）
  function _resetNewCourseSubmitButtons() {
    document.querySelectorAll('.nc-submit').forEach(function(b) {
      b.disabled = false;
      b.textContent = '提交新建课程申请';
    });
  }

  // 清空整个新建课程表单（提交成功后调用，保证下次申请是全新状态）
  function _resetNewCourseForm() {
    ['ncGeneralName', 'ncGeneralCode', 'ncGText', 'ncGTitle', 'ncGTeacher', 'ncGDesc',
     'ncMName', 'ncMCode', 'ncMText', 'ncMTitle', 'ncMTeacher', 'ncMDesc'].forEach(function(id) {
      var el = _ncEl(id);
      if (el) el.value = '';
    });
    ['ncGFile', 'ncMFile'].forEach(function(id) {
      var el = _ncEl(id);
      if (el) el.value = '';
    });
    _ncState.college = null;
    _ncState.majorNode = null;
    _ncState.targetCatId = null;
    _ncState.targetPath = '';
    var levelBtn = _ncEl('ncMLevelBtn');
    if (levelBtn) {
      levelBtn.disabled = true;
      levelBtn.textContent = '选择层级…';
      levelBtn.classList.remove('is-set');
    }
    var tp = _ncEl('ncMTargetPath');
    if (tp) tp.textContent = '';
    ['ncGError', 'ncMError'].forEach(function(id) {
      var el = _ncEl(id);
      if (el) { el.style.display = 'none'; el.textContent = ''; }
    });
    _ncRequestStatusSeq.G++;
    _ncRequestStatusSeq.M++;
    _ncHideRejection('G');
    _ncHideRejection('M');
    _resetNewCourseSubmitButtons();
    if (typeof onGeneralCategoryChange === 'function') onGeneralCategoryChange();
  }

  // ── 页头说明按实际权限区分（v=175）：不要向普通用户承诺免审核，
  //    也不要向有创建权限的管理员统一声称必须等待审核。
  //    后端口径（course_requests.py）：role != user 且目标位置在创建权限范围内
  //    → auto_approved 直接建课；否则走审核。前端按角色给对应说明。
  function _ncUpdatePermissionHint() {
    var el = _ncEl('ncCardSub');
    if (!el) return;
    if (currentUser && currentUser.role && currentUser.role !== 'user') {
      el.textContent = '填写开课信息；所选位置在你的创建权限范围内时将直接创建课程，否则提交后由管理员审核';
    } else {
      el.textContent = '填写开课信息，提交后由管理员审核，通过后课程将加入目录';
    }
  }

  function showNewCourse(options) {
    pushViewState('newCourse', {});
    switchView('newCourse');
    updateSidebar(null);
    _renderNewCourseBreadcrumb();
    _ncUpdatePermissionHint();
    var path = options && options.path;
    var preCourseName = options && options.courseName ? String(options.courseName).trim() : '';
    var preCourseCode = options && options.courseCode ? String(options.courseCode).trim() : '';
    var preCollegeName = options && options.collegeName ? String(options.collegeName).trim() : '';
    var preMajorName = options && options.majorName ? String(options.majorName).trim() : '';
    var isMajorPath = !!(path && path.length && path[0].course_type === 'major')
      || !!(path && path.length >= 3 && path[0].name === '专业课')
      || !!(preCollegeName && preCollegeName !== '通识课' && preCollegeName !== '公共课');
    switchNewCourseType(isMajorPath ? 'major' : 'general');
    if (preCourseName) {
      var nameEl = _ncEl(isMajorPath ? 'ncMName' : 'ncGeneralName');
      if (nameEl) nameEl.value = preCourseName;
    }
    if (preCourseCode && !/^BNUX[0-9A-F]{32}$/i.test(preCourseCode)) {
      var codeEl = _ncEl(isMajorPath ? 'ncMCode' : 'ncGeneralCode');
      if (codeEl) {
        codeEl.value = preCourseCode;
        _ncRefreshRejection(isMajorPath ? 'M' : 'G');
      }
    }
    var targetCollegeName = (isMajorPath && path && path.length >= 2 && path[1] && path[1].name) || preCollegeName;
    if (isMajorPath && targetCollegeName) {
      api('/api/colleges/').then(function(list) {
        var college = (list || []).find(function(c) { return c.name === targetCollegeName; });
        if (!college) return;
        _ncState.college = { id: college.id, name: college.name };
        _ncEl('ncMCollegeSearch').value = college.name;
        _populateMajors();
        var majorSel = _ncEl('ncMMajor');
        var majorName = preMajorName;
        if (!majorName && !(path && path.length) && preCourseCode && preCollegeName && _isGraduateIdentity() &&
            currentUser && currentUser.identity_college === targetCollegeName && currentUser.identity_major) {
          majorName = currentUser.identity_major;
        }
        if (majorName && majorSel) {
          var majorOpt = Array.from(majorSel.options).find(function(opt) {
            return opt.value && opt.textContent.trim() === majorName;
          });
          if (majorOpt) {
            majorSel.value = majorOpt.value;
            onMajorChange();
          }
        }
        if (path && path.length >= 3 && _isGraduateIdentity()) {
          var majorIdx = path.findIndex(function(seg, idx) {
            return idx >= 2 && majorSel && Array.from(majorSel.options).some(function(o) { return o.value === String(seg.id); });
          });
          if (majorIdx >= 2) {
            majorSel.value = String(path[majorIdx].id);
            onMajorChange();
            if (_ncState.majorNode) {
              _ncState.targetCatId = path[path.length - 1].id;
              _ncState.targetPath = path.slice(majorIdx).map(function(x) { return x.name; }).join(' / ');
              _ncEl('ncMTargetPath').textContent = _ncState.targetPath;
            }
          }
        }
      }).catch(function() {});
    }
    _resetNewCourseSubmitButtons();   // 防御：重进视图时复位可能卡死的按钮
    window.scrollTo({ top: 0 });
    _updateFooterVisibility('newCourse');
  }

  // 会话恢复时只渲染不压栈
  function renderNewCourseView() {
    switchView('newCourse');
    updateSidebar(null);
    _renderNewCourseBreadcrumb();
    _ncUpdatePermissionHint();
    switchNewCourseType('general');
    _resetNewCourseSubmitButtons();
    _updateFooterVisibility('newCourse');
  }

  function _renderNewCourseBreadcrumb() {
    var el = _ncEl('ncBreadcrumb');
    if (el && typeof _renderBreadcrumb === 'function') {
      _renderBreadcrumb(el, [''], { lastStatic: '新建课程' });
    }
  }

  // ── 分段控制器 ──
  function switchNewCourseType(type) {
    var isGeneral = type === 'general';
    var generalLabel = typeof getGeneralRootLabel === 'function' ? getGeneralRootLabel() : '通识课';
    document.querySelectorAll('.nc-seg-btn').forEach(function(b) {
      var bType = b.getAttribute('data-nc-type');
      b.classList.toggle('active', bType === type);
      if (bType === 'general') b.textContent = generalLabel;
    });
    var g = _ncEl('ncGeneralPane'), m = _ncEl('ncMajorPane');
    if (g) g.style.display = isGeneral ? '' : 'none';
    if (m) m.style.display = isGeneral ? 'none' : '';
    _populateMaterialTypeSelect(_ncEl('ncGMaterialType'));
    _populateMaterialTypeSelect(_ncEl('ncMMaterialType'));
    if (isGeneral) _populateGeneralCategories();
    else _populateColleges();
    _ncRefreshRejection(isGeneral ? 'G' : 'M');
  }

  // ── 通识课：课程类型下拉（10 类 + 数学类）──
  function _populateGeneralCategories() {
    var sel = _ncEl('ncGeneralCategory');
    if (!sel) return;
    var prevVal = sel.value;
    var cats = [];
    var root = courseTree && courseTree['通识课'];
    if (root && root.children) {
      root.children.forEach(function(c) {
        if (c.divider || !c.id) return;
        cats.push({ id: c.id, name: c.name, math: !!c.mathCard });
      });
    }
    sel.innerHTML = '<option value="">请选择课程类型…</option>';
    cats.forEach(function(c) {
      var opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      opt.setAttribute('data-math', c.math ? '1' : '');
      opt.setAttribute('data-practical', c.name === '实用文件' ? '1' : '');
      sel.appendChild(opt);
    });
    if (prevVal && Array.from(sel.options).some(function(o) { return o.value === prevVal; })) {
      sel.value = prevVal;
    }
    onGeneralCategoryChange();
  }

  function _isPracticalGeneralCategory() {
    var sel = _ncEl('ncGeneralCategory');
    var opt = sel && sel.selectedOptions && sel.selectedOptions[0];
    return !!(opt && (opt.getAttribute('data-practical') === '1' || opt.textContent.trim() === '实用文件'));
  }

  function onGeneralCategoryChange() {
    var sel = _ncEl('ncGeneralCategory');
    var hint = _ncEl('ncMathHint');
    var opt = sel && sel.selectedOptions && sel.selectedOptions[0];
    if (hint) {
      hint.style.display = (opt && opt.getAttribute('data-math') === '1') ? '' : 'none';
    }
    var isPractical = _isPracticalGeneralCategory();
    var codeInput = _ncEl('ncGeneralCode');
    var codeHint = _ncEl('ncGeneralCodeHint');
    if (codeInput) {
      codeInput.placeholder = isPractical
        ? '选填，留空将自动分配编号（如 UNB00006）'
        : '如：GEN02201 或研究生公共课代码';
    }
    if (codeHint) {
      codeHint.textContent = isPractical
        ? '「实用文件」可留空（审批通过后自动分配 UNB 编号）；如填写代码仅允许字母和数字'
        : '请确保课程代码无误，可在教务管理网站查询（仅允许字母和数字）';
    }
  }

  // ── 专业课：学院搜索补全 ──
  function _populateColleges() {
    if (_ncColleges.length) return;
    api('/api/colleges/').then(function(list) {
      // 直接采用后端 College.order, id 排序
      _ncColleges = (Array.isArray(list) ? list : []).slice();
    }).catch(function() { _ncColleges = []; });
  }

  function onCollegeFocus() {
    _populateColleges();
    _renderCollegeOptions();
  }

  function onCollegeSearchInput() {
    _renderCollegeOptions();
  }

  function _renderCollegeOptions() {
    var box = _ncEl('ncMCollegeOptions');
    if (!box) return;
    var q = (_ncEl('ncMCollegeSearch').value || '').trim();
    var matches = _ncColleges.filter(function(c) {
      return !q || (c.name || '').indexOf(q) !== -1 || (c.short_name || '').indexOf(q) !== -1;
    });
    box.style.display = matches.length ? '' : 'none';
    box.innerHTML = matches.map(function(c) {
      return '<div class="nc-combo-item" data-id="' + c.id + '" data-name="' + esc(c.name) + '" onclick="_selectCollege(this)">' +
        esc(c.name) + '<span class="nc-combo-item-sub">' + esc(c.short_name || '') + '</span></div>';
    }).join('');
  }

  function _selectCollege(item) {
    _ncState.college = {
      id: parseInt(item.getAttribute('data-id')),
      name: item.getAttribute('data-name'),
    };
    _ncEl('ncMCollegeSearch').value = _ncState.college.name;
    _ncEl('ncMCollegeOptions').style.display = 'none';
    _populateMajors();
  }

  // ── 专业课：专业下拉 ──
  function _populateMajors() {
    var majorSel = _ncEl('ncMMajor');
    var levelBtn = _ncEl('ncMLevelBtn');
    var colNode = _findCollegeNode();
    if (!colNode) {
      majorSel.innerHTML = '<option value="">该学院暂无课程目录</option>';
      levelBtn.disabled = true;
      _ncState.majorNode = null;
      return;
    }
    // 只抓取「父节点」（有子节点的目录）。叶子文件夹（如版主手建的「经管实用材料」）
    // 内部无法新建课程，不能作为专业选项。
    var majors = _collegeMajorNodes(colNode).filter(function(c) {
      return !c.divider && !c.courseId && ((c.children && c.children.length) || _isGraduateIdentity());
    });
    majorSel.innerHTML = '<option value="">请选择专业…</option>' + majors.map(function(m) {
      return '<option value="' + m.id + '" data-id="' + m.id + '">' + esc(m.name) + '</option>';
    }).join('');
    levelBtn.disabled = true;
  }

  function _isGraduateIdentity() {
    if (typeof isPeekingUndergrad === 'function' && isPeekingUndergrad()) return false;
    var level = currentUser && (currentUser.course_navigation_education || currentUser.identity_education);
    return level === '硕士' || level === '博士';
  }

  function _collegeMajorNodes(colNode) {
    var children = (colNode && colNode.children) || [];
    if (!_isGraduateIdentity()) return children;
    var targetEdu = currentUser.course_navigation_education || currentUser.identity_education;
    var direct = children.filter(function(c) {
      return c.educationLevel === targetEdu || c.educationLevel === '研究生';
    });
    if (direct.length === 1 && !direct[0].courseId &&
        (direct[0].name === targetEdu || direct[0].name === '硕士' || direct[0].name === '博士')) {
      return direct[0].children || [];
    }
    if (direct.length) return direct;
    var level = children.find(function(c) { return c.educationLevel === targetEdu || c.educationLevel === '研究生'; });
    return level ? (level.children || []) : [];
  }

  function _findCollegeNode() {
    if (!_ncState.college || !courseTree || !courseTree['专业课']) return null;
    var children = courseTree['专业课'].children || [];
    return children.find(function(c) {
      return (c.collegeId === _ncState.college.id) || (c.name === _ncState.college.name);
    }) || null;
  }

  function onMajorChange() {
    var majorSel = _ncEl('ncMMajor');
    var opt = majorSel.selectedOptions && majorSel.selectedOptions[0];
    var levelBtn = _ncEl('ncMLevelBtn');
    _ncState.targetCatId = null;
    _ncState.targetPath = '';
    _ncEl('ncMTargetPath').textContent = '';
    if (!opt || !opt.getAttribute('data-id')) {
      _ncState.majorNode = null;
      levelBtn.disabled = true;
      levelBtn.textContent = '选择层级…';
      levelBtn.classList.remove('is-set');
      return;
    }
    var mid = parseInt(opt.getAttribute('data-id'));
    var colNode = _findCollegeNode();
    _ncState.majorNode = _collegeMajorNodes(colNode).find(function(c) { return c.id === mid; }) || null;
    levelBtn.disabled = !_ncState.majorNode;
    levelBtn.textContent = '选择层级…';
    levelBtn.classList.remove('is-set');
    if (_ncState.majorNode && _isGraduateIdentity() &&
        (!(_ncState.majorNode.children || []).length || _hasDirectCourses(_ncState.majorNode))) {
      _ncState.targetCatId = _ncState.majorNode.id;
      _ncState.targetPath = _ncState.majorNode.name;
      levelBtn.textContent = '✓ 已选层级';
      levelBtn.classList.add('is-set');
      _ncEl('ncMTargetPath').textContent = _ncState.targetPath;
    }
  }

  // ── 专业课：层级选择弹窗（真实课程树，只到「含课程的倒数第二级目录」）──
  // 叶子课程节点（courseId 非通配符）不展示、不可选；可选目标是「直接含课程」的文件夹。
  function _isCourseLeaf(n) {
    return !!(n.courseId && n.courseId.indexOf('*') === -1) && !(n.children && n.children.length);
  }
  function _hasDirectCourses(n) {
    return (n.children || []).some(function(c) { return _isCourseLeaf(c); });
  }
  function _hasSubFolders(n) {
    return (n.children || []).some(function(c) { return !_isCourseLeaf(c) && !c.divider; });
  }
  function _countDirectCourses(n) {
    return (n.children || []).filter(function(c) { return _isCourseLeaf(c); }).length;
  }

  function _openLevelPicker() {
    var major = _ncState.majorNode;
    if (!major) { alert('请先选择专业'); return; }
    if (_isGraduateIdentity() && (!(major.children || []).length || _hasDirectCourses(major))) {
      _ncState.targetCatId = major.id;
      _ncState.targetPath = major.name;
      var autoBtn = _ncEl('ncMLevelBtn');
      if (autoBtn) {
        autoBtn.textContent = '✓ 已选层级';
        autoBtn.classList.add('is-set');
      }
      _ncEl('ncMTargetPath').textContent = major.name;
      return;
    }
    var overlay = document.createElement('div');
    overlay.className = 'search-overlay lp-overlay';
    overlay.id = 'ncLevelPicker';
    overlay.innerHTML =
      '<div class="search-overlay-inner lp-inner">' +
        '<button class="search-overlay-close" onclick="_closeLevelPicker()" aria-label="关闭">✕</button>' +
        '<div class="so-header"><div class="so-icon">' + iconSvg('layers') + '</div>' +
          '<div class="so-title">选择课程层级</div>' +
          '<div class="so-sub">' + esc(major.name) + ' 目录下，选择该课程应归属的文件夹</div>' +
        '</div>' +
        '<div class="lp-hint">点击不含子目录的文件夹（含新建的空分组）即可选为课程归属层级</div>' +
        '<div class="lp-tree" id="ncLevelTree"></div>' +
        '<div class="lp-actions">' +
          '<button class="admin-btn admin-btn-secondary" onclick="_closeLevelPicker()">取消</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    lockScroll();
    if (typeof _pushModalHistory === 'function') _pushModalHistory(overlay);
    var treeEl = _ncEl('ncLevelTree');
    _renderLevelTree(treeEl, major.children || [], 0, [major.name]);
    if (treeEl && !treeEl.querySelector('.lp-node.is-select')) {
      treeEl.innerHTML = '<div class="lp-hint">该专业目录下暂无可新建课程的文件夹层级，可联系管理员调整课程树。</div>';
    }
  }

  function _closeLevelPicker(fromHistory) {
    var ov = _ncEl('ncLevelPicker');
    if (!ov) return;
    ov.remove();
    unlockScroll();
    if (fromHistory) {
      if (typeof deactivateDialog === 'function') deactivateDialog(ov);
    } else if (typeof _popModalHistory === 'function') {
      _popModalHistory(ov);
    }
  }

  function _selectLevel(node, pathNames) {
    if (!node || !node.id) { alert('该位置不可选，请选择包含课程的文件夹'); return; }
    _ncState.targetCatId = node.id;
    _ncState.targetPath = pathNames.join(' / ');
    var btn = _ncEl('ncMLevelBtn');
    btn.textContent = '✓ 已选层级';
    btn.classList.add('is-set');
    _ncEl('ncMTargetPath').textContent = _ncState.targetPath;
    _closeLevelPicker();
  }

  function _renderLevelTree(container, nodes, depth, pathNames) {
    (nodes || []).forEach(function(n) {
      if (n.divider || _isCourseLeaf(n)) return;
      var hasCourses = _hasDirectCourses(n);
      var hasSubs = _hasSubFolders(n);
      var selectable = !hasSubs || hasCourses;
      var usable = selectable || hasSubs;

      var group = document.createElement('div');
      group.className = 'lp-group';

      var row = document.createElement('div');
      row.className = 'lp-node' +
        (selectable ? ' is-select' : '') +
        (hasSubs ? ' is-parent' : '') +
        (!usable ? ' is-disabled' : '');
      var caretHtml = hasSubs
        ? '<span class="lp-caret is-caret">▸</span>'
        : '<span class="lp-caret lp-caret-none"></span>';
      var iconHtml = '<span class="lp-node-icon">' + iconSvg(hasCourses ? 'layers' : (hasSubs ? 'folder-open' : 'folder')) + '</span>';
      var nameHtml = '<span class="lp-node-name">' + esc(n.name) + '</span>';
      var countHtml = hasCourses
        ? '<span class="lp-count">' + _countDirectCourses(n) + ' 门课</span>'
        : (selectable ? '<span class="lp-count">空分组</span>' : '');
      row.innerHTML = caretHtml + iconHtml + nameHtml + countHtml;

      var rowPath = pathNames.concat([n.name || ('#' + n.id)]);
      if (selectable) {
        row.onclick = function() { _selectLevel(n, rowPath); };
      }
      group.appendChild(row);
      container.appendChild(group);

      if (hasSubs) {
        var childWrap = document.createElement('div');
        childWrap.className = 'lp-children';
        childWrap.style.display = 'none';
        group.appendChild(childWrap);
        var caret = row.querySelector('.lp-caret');
        if (caret) {
          caret.onclick = function(e) {
            e.stopPropagation();
            var open = childWrap.style.display !== 'none';
            childWrap.style.display = open ? 'none' : '';
            caret.textContent = open ? '▸' : '▾';
          };
        }
        _renderLevelTree(childWrap, n.children, depth + 1, rowPath);
      }
    });
  }

  // ── 专业课：新建学院/专业 分支 ──
  function onMajorModeChange() {
    var mode = _ncEl('ncMajorMode').value;
    _ncEl('ncMajorCoursePane').style.display = mode === 'course' ? '' : 'none';
    _ncEl('ncMajorCollegePane').style.display = mode === 'college' ? '' : 'none';
  }

  function submitToDeveloper() {
    var mail = 'mailto:bnusparks@163.com?subject=' + encodeURIComponent('课程树收录申请');
    // v=147：弱化提示——不再 alert（部分浏览器会弹阻断弹窗），微信已在按钮旁静态展示，仅静默复制
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText('Rsun1949').catch(function() {});
    }
    window.location.href = mail;
  }

  // ── 上传模式切换（文件 / 文字录入）──
  function switchNewCourseUploadMode(mode, pane) {
    var prefix = pane === 'G' ? 'G' : 'M';
    var isFile = mode === 'file';
    _ncEl('nc' + prefix + 'ModeFile').style.display = isFile ? '' : 'none';
    _ncEl('nc' + prefix + 'ModeText').style.display = isFile ? 'none' : '';
    document.querySelectorAll('.upload-mode-tabs .um-tab[data-pane="' + prefix + '"]').forEach(function(b) {
      b.classList.toggle('um-tab-active', b.getAttribute('data-mode') === mode);
    });
  }

  // ── v=165 新建课程前查重（实时提示）──
  var _ncCheckTimers = { G: null, M: null };

  function scheduleCourseCheck(prefix) {
    if (_ncCheckTimers[prefix]) clearTimeout(_ncCheckTimers[prefix]);
    _ncCheckTimers[prefix] = setTimeout(function() {
      runCourseCheck(prefix);
      _ncRefreshRejection(prefix);
    }, 400);
  }

  async function runCourseCheck(prefix) {
    var isGeneral = prefix === 'G';
    var code = (_ncEl(isGeneral ? 'ncGeneralCode' : 'ncMCode').value || '').trim();
    var hint = _ncEl(isGeneral ? 'ncGCodeHint' : 'ncMCodeHint');
    if (!hint) return;
    if (!code) { hint.style.display = 'none'; hint.textContent = ''; return; }
    var targetId = isGeneral
      ? (_ncEl('ncGeneralCategory') ? _ncEl('ncGeneralCategory').value : '')
      : (_ncState.targetCatId || '');
    try {
      var q = '/api/courses/request/check/?course_code=' + encodeURIComponent(code);
      if (targetId) q += '&target_category_id=' + encodeURIComponent(targetId);
      if (typeof appendPeekEduParam === 'function') q = appendPeekEduParam(q);
      var d = await api(q);
      if (d && d.exists) {
        hint.style.display = '';
        if (d.in_target) {
          hint.className = 'nc-code-hint nc-code-hint-error';
          setIconText(hint, 'alert', '该课程已在本专业课程树「' + (d.locations[0] || '该位置') + '」中，请直接到对应目录上传资料');
        } else if (d.cross_level) {
          hint.className = 'nc-code-hint nc-code-hint-warn';
          setIconText(hint, 'info', '该课程代码在站内已有共享课程资料库（跨培养层次共享），提交建档后将直接共享既有资料');
        } else {
          hint.className = 'nc-code-hint nc-code-hint-warn';
          setIconText(hint, 'info', '该课程已存在于别处（' + (d.locations.length || 1) + ' 处）。提交后批准将链接到既有课程目录，不新建独立文件夹');
        }
      } else {
        hint.style.display = 'none';
        hint.textContent = '';
      }
    } catch (e) {
      hint.style.display = 'none';
      hint.textContent = '';
    }
  }

  // ── 提交 ──
  async function submitCourseRequest(type) {
    var isGeneral = type === 'general';
    var errEl = _ncEl(isGeneral ? 'ncGError' : 'ncMError');
    if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
    var name = (_ncEl(isGeneral ? 'ncGeneralName' : 'ncMName').value || '').trim();
    var code = (_ncEl(isGeneral ? 'ncGeneralCode' : 'ncMCode').value || '').trim();
    var normalizedCode = _ncRequestCode(code);
    if (!name) return _ncFail(errEl, '请填写课程名称');
    var allowEmptyCode = isGeneral ? _isPracticalGeneralCategory() : _isGraduateIdentity();
    if (!normalizedCode && !allowEmptyCode) {
      return _ncFail(errEl, '请填写课程代码（可在教务管理网站查询）');
    }
    if (normalizedCode && !/^[A-Z0-9]+$/.test(normalizedCode)) {
      return _ncFail(errEl, '课程代码仅允许字母和数字');
    }

    var body = {
      course_type: isGeneral ? 'general' : 'major',
      course_name: name,
      course_code: code,
    };
    if (isGeneral) {
      var gc = _ncEl('ncGeneralCategory');
      if (!gc.value) return _ncFail(errEl, '请选择课程类型');
      body.general_category_id = parseInt(gc.value);
    } else {
      if (!_ncState.college) return _ncFail(errEl, '请选择学院');
      if (!_ncState.majorNode) return _ncFail(errEl, '请选择专业');
      if (!_ncState.targetCatId) return _ncFail(errEl, '请点击选择具体层级');
      body.college_id = _ncState.college.id;
      body.target_category_id = _ncState.targetCatId;
    }

    var btn = event && event.target;
    if (btn) { btn.disabled = true; btn.textContent = '提交中…'; }
    var reqId = null;
    try {
      var reqUrl = typeof appendPeekEduParam === 'function' ? appendPeekEduParam('/api/courses/request/') : '/api/courses/request/';
      var req = await api(reqUrl, { method: 'POST', body: body });
      reqId = req && req.id;
      await _uploadAttached(isGeneral, req.id);
      // 成功后复位按钮 + 清空表单（v=147：修复重进视图一直「提交中…」）
      _resetNewCourseSubmitButtons();
      _resetNewCourseForm();
      if (req && req.auto_approved) {
        if (typeof refreshCourseTree === 'function') refreshCourseTree();
        // v=153：管理员在辖区内提交 → 直接建课免审核
        // v=165：课程已存在时自动链接为壳
        alert(req.will_link
          ? '课程已存在，已链接到既有课程目录！随附文件已进入该课程，审核通过后即可被下载。'
          : '课程文件夹已创建！随附文件已进入课程目录，审核通过后即可被下载。');
      } else if (req && req.will_link) {
        // v=165：代码已存在且不在本专业树 → 批准后为壳节点
        alert('提交成功！该课程已存在，批准后将链接到既有课程目录，不新建独立文件夹。');
      } else {
        alert('提交成功！新建课程申请已送审，通过后将创建课程文件夹。');
      }
      showHome();
    } catch (err) {
      // 申请已创建但随附文件上传中途失败：清理半成品申请，避免重试时同批文件重复挂到新申请
      if (reqId != null) {
        try { await api('/api/courses/request/' + reqId + '/', { method: 'DELETE' }); } catch (e) {}
      }
      _ncFail(errEl, (err && (err.message || err.error)) || '提交失败，请稍后再试');
      if (btn) { btn.disabled = false; btn.textContent = '提交新建课程申请'; }
    }
  }

  function _ncFail(errEl, msg) {
    if (errEl) { errEl.style.display = ''; errEl.textContent = msg; }
    return false;
  }

  async function _uploadAttached(isGeneral, reqId) {
    var prefix = isGeneral ? 'G' : 'M';
    var files = _ncEl('nc' + prefix + 'File').files || [];
    var text = (_ncEl('nc' + prefix + 'Text').value || '').trim();
    var title = (_ncEl('nc' + prefix + 'Title').value || '').trim();
    var teacher = (_ncEl('nc' + prefix + 'Teacher').value || '').trim();
    var matType = _ncEl('nc' + prefix + 'MaterialType').value || '';
    var desc = (_ncEl('nc' + prefix + 'Desc').value || '').trim();

    var filesToSend = [];
    for (var i = 0; i < files.length; i++) filesToSend.push(files[i]);
    if (!filesToSend.length && text) {
      var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      filesToSend.push(new File([blob], (title || '文字资料') + '.txt', { type: 'text/plain' }));
    }
    for (var j = 0; j < filesToSend.length; j++) {
      var f = filesToSend[j];
      var stem = (f.name || '资料').replace(/\.[^.]+$/, '');
      var fd = new FormData();
      fd.append('file', f);
      fd.append('title', filesToSend.length > 1 ? ((title || stem) + ' (' + (j + 1) + ')') : (title || stem));
      fd.append('teacher', teacher);
      fd.append('description', desc);
      if (matType) fd.append('material_type_id', matType);
      await api('/api/courses/request/' + reqId + '/files/', { method: 'POST', body: fd });
    }
  }

  // ── 资料类型下拉填充 ──
  function _populateMaterialTypeSelect(sel) {
    if (!sel || sel.options.length > 1) return;
    sel.innerHTML = '<option value="">请选择类型…</option>';
    (typeof MATERIAL_TYPES !== 'undefined' ? MATERIAL_TYPES : []).forEach(function(t) {
      var opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.name;
      sel.appendChild(opt);
    });
  }
