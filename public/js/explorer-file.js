/* BNU Sparks · explorer-file.js —— 文件简介/详情/举报/内联编辑。定义全局符号见本文件内函数名（跨文件公共契约勿改名） */
  var _fileInfoOverlay = null;

  // 排序方式标签（筛选按钮/底部面板共用）；键与 _getFilteredSortedFiles 的分支一致
  var _MF_SORT_LABELS = { 'date': '最新上传', 'download': '下载最多', 'favorite': '收藏最多', 'teacher': '任课教师' };

  // 详情页移动布局（≤768px）：信息区结构/操作行与桌面不同，渲染时按断点分支
  function _fdIsMobile() {
    return !!(window.matchMedia && window.matchMedia('(max-width: 768px)').matches);
  }

  function showFileInfoModal(file) {
    window._currentInfoFile = file; // 供模式切换时即时重渲染弹窗
    var existing = document.querySelector('.file-info-overlay');
    if (existing) existing.remove();

    // 根据文件名长度决定标题字号
    var titleLen = (file.title || '').length;
    var titleFontSize = titleLen > 20 ? '1.0rem' : (titleLen > 10 ? '1.15rem' : '1.3rem');

    // 权限检测：是否可编辑（上传者本人或不越界的管理员）
    // can_delete 由后端 api_course_files 基于管辖范围计算得出
    // 平民模式下隐藏所有编辑/删除功能
    var canEdit = currentUser && !_civilianMode && (
      file.is_uploader
      || (file.can_delete && currentUser.role !== 'user')
    );

    var penIcon = '<span class="fi-pen" onclick="fiEditField(this)" title="点击编辑">' + iconSvg('edit') + '</span>';
    var titleHtml = canEdit
      ? '<span class="fi-editable" data-field="title" data-fid="' + file.id + '">' + esc(file.title) + '</span>' + penIcon
      : esc(file.title);
    var teacherHtml = canEdit
      ? '<span class="fi-editable" data-field="teacher" data-fid="' + file.id + '">' + esc(file.teacher || '未填写') + '</span>' + penIcon
      : esc(file.teacher || '未填写');
    var descHtml = canEdit
      ? '<span class="fi-editable" data-field="description" data-fid="' + file.id + '">' + esc(file.description || '暂无简介') + '</span>' + penIcon
      : esc(file.description || '暂无简介');

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay file-info-overlay';
    overlay.innerHTML =
      '<div class="modal-card file-info-card">' +
        '<button class="modal-close" onclick="closeFileInfoModal(event)">✕</button>' +
        '<h2 class="modal-title" style="font-size:' + titleFontSize + ';padding-right:28px;word-break:break-word">' + titleHtml + '</h2>' +
        '<div class="file-info-content">' +
          '<div class="fi-row"><span class="fi-label">课程名称</span><span class="fi-value">' + esc(file.course_name || file.course_code || '') + '</span></div>' +
          '<div class="fi-row"><span class="fi-label">文件名称</span><span class="fi-value">' + esc(file.file_name || '') + '</span></div>' +
          '<div class="fi-row"><span class="fi-label">资料类型</span><span class="fi-value">' + esc(file.user_material_type || file.file_type || '其他') + '</span></div>' +
          '<div class="fi-row"><span class="fi-label">文件大小</span><span class="fi-value">' + formatSize(file.file_size) + '</span></div>' +
          '<div class="fi-row"><span class="fi-label">上传者</span><span class="fi-value">' + esc(file.uploader || '匿名') + '</span></div>' +
          '<div class="fi-row"><span class="fi-label">任课教师</span><span class="fi-value">' + teacherHtml + '</span></div>' +
          '<div class="fi-row"><span class="fi-label">下载量</span><span class="fi-value">' + file.download_count + '</span></div>' +
          '<div class="fi-row"><span class="fi-label">上传日期</span><span class="fi-value">' + esc(file.created_at || '') + '</span></div>' +
          '<div class="fi-row fi-row-desc"><span class="fi-label">简介</span><span class="fi-value">' + descHtml + '</span></div>' +
          '<div class="fi-actions">' +
            (currentUser
              ? '<button class="fi-preview-btn" onclick="event.stopPropagation();showPreview(' + file.id + ')">预览文件</button><button class="fi-download-btn" onclick="handleDownloadClick(' + file.id + ',this,event)">' + iconSvg('arrow-down') + ' 下载文件</button>'
              : '<button class="fi-download-btn" onclick="event.stopPropagation();handleDownloadClick(' + file.id + ',this,event)">' + iconSvg('arrow-down') + ' 下载文件</button>') +
            (file.review_status === 'pending' && file.is_uploader ? '<button class="admin-btn admin-btn-reject" onclick="withdrawFileConfirm(' + file.id + ',this)">撤回上传</button>' : file.can_delete && !_civilianMode ? '<button class="admin-btn admin-btn-reject" onclick="deleteFileConfirm(' + file.id + ',this)">' + iconSvg('trash') + ' 删除此资料</button>' : '') +
          '</div>' +
        '</div>' +
      '</div>';
    overlay.addEventListener('click', function(e) {
      if (e.target === this) closeFileInfoModal(e);
    });
    document.body.appendChild(overlay);
    lockScroll();
    _fileInfoOverlay = overlay + 1; // 标记有弹窗
    _pushModalHistory();
  }

  // ── 文件详情内联编辑 ──
  function fiEditField(penEl) {
    var parent = penEl.parentElement;
    var span = parent.querySelector('.fi-editable');
    if (!span || span.querySelector('input')) return;
    var field = span.getAttribute('data-field');
    var fid = parseInt(span.getAttribute('data-fid'));
    var currentVal = span.textContent;
    if (!currentVal || currentVal === '未填写' || currentVal === '暂无简介') currentVal = '';
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'fi-edit-input';
    input.value = currentVal;
    input.placeholder = field === 'title' ? '输入标题' : (field === 'teacher' ? '输入任课教师' : '输入简介');
    var original = span.textContent;
    span.textContent = '';
    span.appendChild(input);
    input.focus();
    input.select();
    penEl.innerHTML = iconSvg('check');
    penEl.dataset.iconState = 'edit';
    penEl.onclick = function(e) {
      e.stopPropagation();
      fiSaveField(span, fid, field, input, penEl);
    };
    input.addEventListener('keydown', function(ev) {
      if (ev.key === 'Enter') { fiSaveField(span, fid, field, input, penEl); }
      if (ev.key === 'Escape') { if (_fdIsMobile() && field === 'description' && !original) parent.closest('.fd-desc-area').hidden = true; span.textContent = original; penEl.innerHTML = iconSvg('edit'); penEl.dataset.iconState = 'edit'; penEl.onclick = function(){fiEditField(penEl);}; }
    });
    input.addEventListener('blur', function() {
      // small delay to allow click on save button
      setTimeout(function() {
        if (penEl.dataset.iconState !== 'saved') {
          if (_fdIsMobile() && field === 'description' && !original) parent.closest('.fd-desc-area').hidden = true;
          span.textContent = original;
          penEl.innerHTML = iconSvg('edit');
          penEl.dataset.iconState = 'edit';
          penEl.onclick = function(){fiEditField(penEl);};
        }
      }, 200);
    });
  }

  function fiSaveField(spanEl, fid, field, input, penEl) {
    var val = input.value.trim();
    api('/api/files/' + fid + '/update/', { method: 'PATCH', body: (function(){var o={};o[field]=val;return o;})() }).then(function(data) {
      if (_currentDetailFile && _currentDetailFile.id === fid) _currentDetailFile[field] = data[field] == null ? val : data[field];
      if (_fdIsMobile() && _currentDetailFile && _currentDetailFile.id === fid) {
        _renderFileDetail(_currentDetailFile);
        return;
      }
      spanEl.textContent = data[field] || val || '未填写';
      penEl.innerHTML = iconSvg('check');
      penEl.dataset.iconState = 'saved';
      penEl.onclick = function(){};
      setTimeout(function() { penEl.innerHTML = iconSvg('edit'); penEl.dataset.iconState = 'edit'; penEl.onclick = function(){fiEditField(penEl);}; }, 1500);
    }).catch(function(err) {
      alert('保存失败：' + err.message);
    });
  }

  // ── 管理模式表格行内快速编辑 ──
  function quickEditField(fid, field, currentVal) {
    var labels = {'title': '标题', 'teacher': '任课教师', 'description': '简介'};
    var newVal = prompt('请输入新的' + (labels[field] || '值'), currentVal);
    if (newVal === null || newVal === currentVal) return;
    api('/api/files/' + fid + '/update/', { method: 'PATCH', body: (function(){var o={};o[field]=newVal.trim();return o;})() }).then(function() {
      renderExplorer();
    }).catch(function(err) {
      alert('保存失败：' + err.message);
    });
  }

  // ── 管理模式：文件置顶/取消置顶（v177）──
  function toggleFilePin(fid, currentlyPinned) {
    var next = !currentlyPinned;
    var msg = next ? '置顶该文件到目录顶部？' : '取消置顶？';
    if (!window.confirm(msg)) return;
    api('/api/files/' + fid + '/pin/', { method: 'POST', body: { pinned: next } }).then(function() {
      renderExplorer();
    }).catch(function(err) {
      alert('操作失败：' + (err && err.message ? err.message : '未知错误'));
    });
  }


  // 管理模式表格行内快速改类型
  function mgmtChangeType(fileId, selectEl) {
    var val = selectEl.value;
    if (!val) return;
    api('/api/files/' + fileId + '/update/', {
      method: 'PATCH',
      body: { material_type_id: parseInt(val) }
    }).then(function() {
      // 刷新视图
      renderExplorer();
    }).catch(function(err) {
      alert('保存失败：' + err.message);
    });
  }
  // ── 关闭文件简介弹窗 ──
  function closeFileInfoModal(e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    var overlay = document.querySelector('.file-info-overlay');
    if (!overlay) return;
    unlockScroll();
    overlay.remove();
    _fileInfoOverlay = null;
    if (history.state && history.state._modal) {
      history.back();
    }
  }

  // ── 筛选排序 ──
  function _getFilteredSortedFiles() {
    var files = _allFilesCache.slice();
    // 类型筛选
    if (_typeFilter) {
      files = files.filter(function(f) {
        return (f.user_material_type || f.file_type) === _typeFilter;
      });
    }
    // 排序
    if (_sortBy === 'download') {
      files.sort(function(a, b) { return (b.download_count || 0) - (a.download_count || 0); });
    } else if (_sortBy === 'favorite') {
      files.sort(function(a, b) { return (b.favorite_count || 0) - (a.favorite_count || 0); });
    } else if (_sortBy === 'teacher') {
      files.sort(function(a, b) {
        var ta = (a.teacher || '').toLowerCase();
        var tb = (b.teacher || '').toLowerCase();
        if (ta < tb) return -1;
        if (ta > tb) return 1;
        return 0;
      });
    }
    // 默认：上传时间倒序（文件已按 -created_at 排序）
    return files;
  }

  function _renderFilterSortLabels() {
    var typeSelect = document.getElementById('typeFilterSelect');
    if (typeSelect) {
      typeSelect.value = _typeFilter || '';
      syncSelectPill(typeSelect);
    }
    var sortSelect = document.getElementById('sortFilterSelect');
    if (sortSelect) {
      sortSelect.value = _sortBy;
      syncSelectPill(sortSelect);
    }
    document.querySelectorAll('#courseKindTabs [data-course-kind]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.courseKind === (_typeFilter || '')));
    });
    // 移动端合并筛选按钮：显示当前「类型 · 排序」条件
    var mfBtn = document.getElementById('mobileFilterBtn');
    if (mfBtn) {
      var lbl = mfBtn.querySelector('.mf-filter-label');
      if (lbl) lbl.textContent = (_typeFilter || '全部类型') + ' · ' + (_MF_SORT_LABELS[_sortBy] || '最新上传');
    }
  }

  // 筛选胶囊的 select 变更入口（inline onchange）
  function applyTypeFilter(value) {
    _typeFilter = value || '';
    _filterSortPage = 1;
    _renderFilterSortLabels();
    if (typeof _renderCurrentPage === 'function') _renderCurrentPage();
  }

  function applySortBy(value) {
    _sortBy = value || 'date';
    _filterSortPage = 1;
    _renderFilterSortLabels();
    if (typeof _renderCurrentPage === 'function') _renderCurrentPage();
  }


  // ============================================================
  // 文件详情页（替换弹窗）
  // ============================================================

  function _showFileDetailSkeleton() {
    document.querySelectorAll('.view-section').forEach(function(v) { v.style.display = 'none'; v.classList.remove('active'); });
    var v = document.getElementById('fileDetailView');
    if (v) { v.style.display = 'block'; v.classList.add('active'); }
    var titleEl = document.getElementById('fdTitle');
    if (titleEl) titleEl.innerHTML = '<span style="color:var(--ink-faint)">加载中…</span>';
    var meta1 = document.querySelector('.fd-meta1');
    if (meta1) meta1.innerHTML = '<span style="color:var(--ink-faint);font-size:0.82rem">加载中…</span>';
    var meta2 = document.querySelector('.fd-meta2');
    if (meta2) meta2.innerHTML = '';
    var descEl = document.querySelector('.fd-desc-area');
    if (descEl) descEl.innerHTML = '';
    var uploaderEl = document.querySelector('.fd-uploader-card');
    if (uploaderEl) uploaderEl.innerHTML = '';
    var actionsEl = document.getElementById('fdActions');
    if (actionsEl) actionsEl.innerHTML = '';
    ++_fdPreviewRequest;
    var previewBody = document.getElementById('fdPreviewBody');
    if (previewBody) previewBody.innerHTML = '';
    _renderFdReturnSearch();
    scrollToInstant(0);
  }

  // 搜索来源返回（v=350）：仅当当前详情条目携带有效 returnSearch 时显示
  // 「← 返回搜索结果」；课程面包屑保留，两者分别承担回搜索与进课程。
  function _renderFdReturnSearch() {
    var btn = document.getElementById('fdReturnSearchBtn');
    if (!btn) return;
    var st = history.state;
    var rs = st && st._bnusparks && st.view === 'fileDetail' ? st.returnSearch : null;
    var valid = !!(rs && rs.snapshot);
    if (valid && rs.ownerId && currentUser && rs.ownerId !== currentUser.id) valid = false;
    btn.hidden = !valid;
  }

  var _currentDetailFile = null;

  // D3：详情主体为异步加载（搜索/通知/排行榜等入口只带最小对象）。慢网下
  // 响应可能晚于用户离开或切换到其它资料；交付前核对历史条目仍是「本文件
  // 的详情条目」，否则丢弃——既不覆盖用户当前所在页面，失败回退也不得把
  // 用户推走。与 _loadFdPreview 的 _fdPreviewRequest、qa 列表的 _qaListSeq
  // 同属「过期响应不得渲染」守卫。
  function _fdLoadIsCurrent(fid) {
    var st = history.state;
    return !!(st && st._bnusparks && !st._modal && st.view === 'fileDetail' && st.fileId === fid);
  }

  var _fdPrevSidebar = null; // 保存进入文件详情前的侧边栏状态

  function _renderFdStats(file) {
    var meta2 = document.querySelector('.fd-meta2');
    if (!meta2) return;
    if (_fdIsMobile()) {
      meta2.innerHTML = '<div class="fdm-stats">' +
        [['view_count', '浏览'], ['download_count', '下载'], ['favorite_count', '收藏']].map(function(stat) {
          return '<div class="fdm-stat"><b>' + esc(String(file[stat[0]] || 0)) + '</b><span>' + stat[1] + '</span></div>';
        }).join('') + '</div>';
      return;
    }
    var viewHtml = '<span class="fd-meta-item fd-meta-view"><span class="fd-meta-icon">' + FD_ICONS.view + '</span> 浏览量：' + (file.view_count || 0) + '</span>';
    var dlHtml = '<span class="fd-meta-item"><span class="fd-meta-icon">' + FD_ICONS.download + '</span> 下载量：' + (file.download_count || 0) + '</span>';
    var favHtml = '<span class="fd-meta-item"><span class="fd-meta-icon">' + FD_ICONS.star + '</span> 收藏量：' + (file.favorite_count || 0) + '</span>';
    meta2.innerHTML = '<div class="fd-meta-row">' + viewHtml + dlHtml + favHtml +
      '<span class="fd-meta-item">大小 ' + formatSize(file.file_size) + '</span>' +
      (file.created_at ? '<span class="fd-meta-item">上传 ' + esc(file.created_at) + '</span>' : '') + '</div>';
  }

  function _renderFdRail(file) {
    var rail = document.getElementById('fdRail');
    if (!rail) return;
    rail.innerHTML = '<section class="fd-related"><h2>同课程相关资料</h2><div class="fd-related-list">正在加载…</div></section>';
    var list = rail.querySelector('.fd-related-list');
    if (!file.course_code) { list.textContent = '暂无相关资料'; return; }
    var loadRelated = typeof getFiles === 'function'
      ? getFiles(file.course_code)
      : api('/api/courses/' + encodeURIComponent(file.course_code) + '/files/').catch(function () { return []; });
    loadRelated.then(function (files) {
      if (!_currentDetailFile || _currentDetailFile.id !== file.id || !rail.contains(list)) return;
      var related = files.filter(function (entry) { return entry.id !== file.id; }).slice(0, 6);
      if (!related.length) { list.textContent = '暂无相关资料'; return; }
      list.innerHTML = related.map(function (entry) {
        return '<button type="button" class="fd-related-row" data-related-id="' + Number(entry.id) + '">' +
          window.bnuFileMarkHtml(entry.file_name, 'bnu-file-mark--sm') + '<span>' + esc(entry.title || entry.file_name) + '</span></button>';
      }).join('');
      list.addEventListener('click', function (event) {
        var button = event.target.closest('[data-related-id]');
        if (!button) return;
        var target = related.find(function (entry) { return entry.id === Number(button.dataset.relatedId); });
        if (target) showFileDetail(target);
      });
    }).catch(function () { if (rail.contains(list)) list.textContent = '相关资料暂时无法加载'; });
  }

  function _recordFdView(fileId) {
    if (!fileId) return;
    api('/api/files/' + fileId + '/view/', { method: 'POST' }).then(function(data) {
      if (_currentDetailFile && _currentDetailFile.id === fileId) {
        _currentDetailFile.view_count = data.view_count;
        _renderFdStats(_currentDetailFile);
      }
    }).catch(function() {});
  }

  function _resolveFileCoursePath(file) {
    var code = file.course_code || '';
    var path = null;
    var expectedRoot = file.course_type === 'general' ? '通识课' : file.course_type === 'major' ? '专业课' : null;
    if (code && expPath && expPath.length) {
      var node = getNode(expPath);
      if ((!expectedRoot || expPath[0] === expectedRoot) && node && (node.courseId === code || (node.courseCodes && node.courseCodes.indexOf(code) >= 0))) {
        path = expPath.slice();
      }
    }
    function findCategory(nodes, parentPath) {
      for (var i = 0; i < nodes.length; i++) {
        var item = nodes[i];
        var itemPath = parentPath.concat(item.name);
        if (item.id === file.category_id && !item.children) return itemPath;
        var found = item.children && findCategory(item.children, itemPath);
        if (found) return found;
      }
      return null;
    }
    if (!path && file.category_id && courseTree) {
      for (var root in courseTree) {
        if (expectedRoot && root !== expectedRoot) continue;
        path = findCategory(courseTree[root].children || [], [root]);
        if (path) break;
      }
    }
    if (!path && code) path = findPathByCourseId(code);
    if (path && expectedRoot && path[0] !== expectedRoot) path = null;
    if (path && path.length) return path;
    var type = file.course_type === 'general' ? '通识课' : file.course_type === 'major' ? '专业课' :
      (code.startsWith('GEN') ? '通识课' : '专业课');
    return [type, file.course_name || ''];
  }

  function showFileDetail(file, options) {
    // 文件详情可从搜索、通知或管理追溯页直接打开；这些入口可能尚未加载 explorer 核心。
    if (typeof expPath === 'undefined' && typeof ensureFeature === 'function') {
      ensureFeature('explorer').then(function() { showFileDetail(file, options); }).catch(function() {
        alert('课程模块加载失败，请刷新重试。');
      });
      return;
    }
    options = options || {};
    var returnSearch = options.returnSearch || null;
    var returnPlaza = options.returnPlaza || null;
    // 保存当前侧边栏状态，保持高亮不丢失
    var al = document.querySelector('.side-nav a.active');
    _fdPrevSidebar = al ? al.getAttribute('data-view') : null;

    // 如果数据不完整，从 API 获取（缺少 course_type 时也重新拉取，避免面包屑/目录误判）
    if (!file.file_name && file.id) {
      var cachedLookup = window._fileLookup && window._fileLookup[file.id];
      if (cachedLookup && cachedLookup.file_name && cachedLookup.course_type) {
        file = cachedLookup;
      } else {
        // 异步从 API 获取完整数据
        var fid = file.id;
        var fTitle = file.title || '';
        // 骨架屏会瞬时落底：离开位置先捕获，供 pushViewState 的离开补写使用
        var departY = window.scrollY;
        // 先渲染骨架屏
        _showFileDetailSkeleton();
        updateSidebar(_fdPrevSidebar);
        var asyncExtra = { fileId: fid, prevView: _fdPrevSidebar };
        if (returnSearch) asyncExtra.returnSearch = returnSearch;
        if (returnPlaza) asyncExtra.returnPlaza = returnPlaza;
        var asyncSeq = pushViewState('fileDetail', asyncExtra, false, departY);
        if (returnSearch) {
          window._bnuSearchReturn = { detailSeq: asyncSeq, stale: false };
        }
        api('/api/files/' + fid + '/').then(function(fullFile) {
          if (!_fdLoadIsCurrent(fid)) return; // 已离开详情或切到别的资料：迟到响应不覆盖当前页面
          fullFile._returnPlaza = returnPlaza || null;
          _currentDetailFile = fullFile;
          var v = document.getElementById('fileDetailView');
          if (v) { v.style.display = 'block'; v.classList.add('active'); }
          _renderFileDetail(fullFile);
          _recordFdView(fid);
        }).catch(function() {
          if (!_fdLoadIsCurrent(fid)) return; // 同上：失败的旧请求也不得把用户推走
          _renderFdReturnSearch();
          var retry = document.querySelector('.fd-title-area');
          // API 失败时回退到课程页；搜索来源优先给出可恢复的返回入口
          if (returnSearch) {
            var failTitle = document.getElementById('fdTitle');
            if (failTitle) failTitle.innerHTML = '<span style="color:var(--ink-faint)">资料加载失败</span>';
            if (retry && !retry.querySelector('.fd-load-fail-hint')) {
              var hint = document.createElement('div');
              hint.className = 'fd-load-fail-hint';
              hint.innerHTML = '资料可能已被删除或网络异常。' +
                '<button type="button" class="fd-return-search fd-return-search--inline" onclick="returnToSearchFromDetailState()">← 返回搜索结果</button>';
              retry.appendChild(hint);
            }
            return;
          }
          if (returnPlaza && returnPlaza.categoryId && window.BnuPlaza) {
            window.BnuPlaza.show({ categoryId: returnPlaza.categoryId, keepFilters: true, page: 1 });
            return;
          }
          if (file.course_code) {
            var t = _resolveFileCoursePath(file)[0];
            showExplorer(t);
            requestAnimationFrame(function() {
              requestAnimationFrame(function() { navToLast(file.course_code); });
            });
          } else { showHome(); }
        });
        return;
      }
    }
    file._returnPlaza = returnPlaza || null;
    _currentDetailFile = file;
    document.querySelectorAll('.view-section').forEach(function(v) {
      v.style.display = 'none';
      v.classList.remove('active');
    });
    var v = document.getElementById('fileDetailView');
    if (v) { v.style.display = 'block'; v.classList.add('active'); }
    updateSidebar(_fdPrevSidebar);
    // 必须瞬时落位：pushViewState 会把 scrollY 存进新条目，tokens.css 的全局
    // 平滑滚动让动画中途值（实测出现过最大滚动值）被当成当前位置存档。
    // 离开位置先捕获传给离开补写（departY）；详情条目自身存落底后的 0，
    // 返回到详情条目应回顶部而不是继承列表的位置。
    var departY = window.scrollY;
    scrollToInstant(0);
    var extra = { fileId: file.id, prevView: _fdPrevSidebar };
    if (returnSearch) extra.returnSearch = returnSearch;
    if (returnPlaza) extra.returnPlaza = returnPlaza;
    var seq = pushViewState('fileDetail', extra, false, departY);
    if (returnSearch) {
      window._bnuSearchReturn = { detailSeq: seq, stale: false };
    }
    _renderFileDetail(file);
    _recordFdView(file.id);
  }

  function _renderFileDetail(file) {
    _renderFdReturnSearch();
    var bc = document.getElementById('fdBreadcrumb');
    if (bc) {
      var plazaReturn = file._returnPlaza;
      if (plazaReturn && plazaReturn.path && plazaReturn.path.length) {
        var plazaPath = plazaReturn.path.map(function (level) { return level.name; });
        _fdBreadcrumbPath = plazaPath;
        _renderBreadcrumb(bc, plazaPath, {
          onNavigate: function (depth) {
            var level = plazaReturn.path[depth - 1];
            if (!level) return;
            var enter = function () {
              if (window.BnuPlaza) {
                window.BnuPlaza.show({ categoryId: level.id, keepFilters: true, page: 1 });
              } else {
                navToFdBreadcrumbDepth(depth);
              }
            };
            if (window.BnuPlaza) enter();
            else if (typeof ensureFeature === 'function') ensureFeature('plaza').then(enter, function () { navToFdBreadcrumbDepth(depth); });
            else navToFdBreadcrumbDepth(depth);
          },
          tailStatic: '文件详情'
        });
      } else {
        var renderCourseBreadcrumb = function() {
          _fdBreadcrumbPath = _resolveFileCoursePath(file);
          _renderBreadcrumb(bc, _fdBreadcrumbPath, {
            onNavigate: function(depth) { navToFdBreadcrumbDepth(depth); },
            tailStatic: '文件详情'
          });
        };
        renderCourseBreadcrumb();
        if ((!courseTree || !Object.keys(courseTree).length) && typeof _ensureCourseTreeReady === 'function') {
          _ensureCourseTreeReady().then(function() {
            if (_currentDetailFile && _currentDetailFile.id === file.id) renderCourseBreadcrumb();
          }).catch(function() {});
        } else if ((file.category_id || file.course_code) && typeof _refreshCourseTreeOnMiss === 'function') {
          var resolvedNode = _fdBreadcrumbPath ? getNode(_fdBreadcrumbPath) : null;
          var resolvedLeaf = !!(resolvedNode && !resolvedNode.children && !resolvedNode.divider);
          if (!resolvedLeaf) {
            _refreshCourseTreeOnMiss('file:' + (file.category_id || file.course_code)).then(function(refreshed) {
              if (refreshed && _currentDetailFile && _currentDetailFile.id === file.id) renderCourseBreadcrumb();
            }).catch(function() {});
          }
        }
      }
    }
    var canEdit = currentUser && !_civilianMode && (file.is_uploader || (file.can_delete && currentUser.role !== 'user'));
    var penIcon = '<button class="fd-pen" onclick="fdEditField(this)" aria-label="编辑" title="点击编辑">' + iconSvg('edit') + '</button>';
    // 移动端返回定位完全由上方面包屑承担（可展开完整路径、逐级跳转），不再渲染独立返回行
    var typeDropdownHtml = canEdit
      ? '<span class="fd-type-dropdown-wrap"><select class="fd-type-select" onchange="fdChangeType(' + (file.id || 0) + ',this)">' +
          MATERIAL_TYPES.map(function(t) {
            var selected = (file.user_material_type || '') === t.name ? ' selected' : '';
            return '<option value="' + t.id + '"' + selected + '>' + t.name + '</option>';
          }).join('') +
        '</select></span>'
      : '';
    var titleEl = document.getElementById('fdTitle');
    if (titleEl) {
      var titleHtml = canEdit
        ? '<span class="fd-editable" data-field="title" data-fid="' + (file.id || 0) + '">' + esc(file.title || '') + '</span>' + penIcon
        : esc(file.title || '');
      if (file.review_status === 'pending') titleHtml += ' <span class="review-badge review-badge-pending">审核中</span>';
      if (file.is_pinned) titleHtml += ' <span class="file-pin-badge" title="已置顶">' + iconSvg('pin') + '</span>';
      titleEl.innerHTML = titleHtml;
    }
    var meta1 = document.querySelector('.fd-meta1');
    if (meta1) {
      if (_fdIsMobile()) {
        var mTeacherHtml = canEdit
          ? '<span class="fd-editable" data-field="teacher" data-fid="' + (file.id || 0) + '">' + esc(file.teacher || '') + '</span>' + penIcon
          : esc(file.teacher || '');
        var mType = [file.user_material_type, extLabel(file.file_name || '')].filter(Boolean).map(esc).join(' · ');
        var attrs = [];
        function addAttr(label, value, extraClass) {
          if (value) attrs.push('<div class="fdm-attr"><span class="fdm-attr-label">' + label + '</span><span class="fdm-attr-value ' + (extraClass || '') + '">' + value + '</span></div>');
        }
        addAttr('类型', mType + typeDropdownHtml, 'fdm-attr-type');
        if (file.course_name || file.course_code) addAttr('课程', '<button type="button" class="fd-course-link">' + esc(file.course_name || file.course_code) + '</button>');
        if (file.file_size != null) addAttr('大小', formatSize(file.file_size));
        if (file.teacher) addAttr('教师', mTeacherHtml);
        if (file.created_at) addAttr('上传', esc(file.created_at));
        meta1.innerHTML = '<div class="fdm-attrs">' + attrs.join('') + '</div>';
        // 仅忽略扩展名/空白差异；不同的原始文件名仍完整展示。
        var normalizedName = function(value) { return String(value || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase(); };
        if (file.file_name && normalizedName(file.file_name) !== normalizedName(file.title) && normalizedName(file.file_name.replace(/\.[^.]+$/, '')) !== normalizedName(file.title)) {
          meta1.innerHTML += '<div class="fdm-filename"><span>文件名</span><span>' + esc(file.file_name) + '</span></div>';
        }
        if (canEdit && !file.teacher) {
          meta1.innerHTML += '<span class="fdm-add-field"><span class="fd-editable" data-field="teacher" data-fid="' + (file.id || 0) + '"></span><button type="button" class="fd-pen" aria-label="添加教师" onclick="fdEditField(this)">' + iconSvg('edit') + '</button></span>';
        }
      } else {
        var typeHtml = '<span class="fd-meta-item fd-tag-type">' + esc(file.user_material_type || '其他') + typeDropdownHtml + '</span><span class="fd-meta-item fd-tag-format">' + esc(extLabel(file.file_name || '')) + '</span>' +
          ((file.course_name || file.course_code) ? '<span class="fd-meta-item fd-tag-course"><button type="button" class="fd-course-link">' + esc(file.course_name || file.course_code) + '</button></span>' : '');
        var teacherHtml = '<span class="fd-meta-item"><span class="fd-meta-icon">' + FD_ICONS.teacher + '</span> ' + (canEdit
          ? '<span class="fd-editable" data-field="teacher" data-fid="' + (file.id || 0) + '">' + esc(file.teacher || '未填写') + '</span>' + penIcon
          : esc(file.teacher || '未填写')) + '</span>';
        meta1.innerHTML = '<div class="fd-meta-row">' + typeHtml + teacherHtml + '</div>';
      }
      var courseLink = meta1.querySelector('.fd-course-link');
      if (courseLink) courseLink.addEventListener('click', function() {
        var plazaCatId = (file._returnPlaza && file._returnPlaza.categoryId) || file.category_id;
        var preferPlaza = !!(file._returnPlaza && file._returnPlaza.categoryId) ||
          ((typeof getMaterialBrowseMode === 'function' && getMaterialBrowseMode() === 'plaza') && !!file.category_id);
        if (preferPlaza && plazaCatId) {
          var fallbackToDir = function() {
            _fdBreadcrumbPath = _resolveFileCoursePath(file);
            navToFdBreadcrumbDepth(_fdBreadcrumbPath.length);
          };
          var enterPlaza = function() {
            if (window.BnuPlaza && typeof window.BnuPlaza.show === 'function') {
              window.BnuPlaza.show({ categoryId: plazaCatId, keepFilters: false, page: 1 });
            } else {
              fallbackToDir();
            }
          };
          if (window.BnuPlaza) enterPlaza();
          else if (typeof ensureFeature === 'function') ensureFeature('plaza').then(enterPlaza).catch(fallbackToDir);
          else fallbackToDir();
          return;
        }
        _fdBreadcrumbPath = _resolveFileCoursePath(file);
        navToFdBreadcrumbDepth(_fdBreadcrumbPath.length);
      });
    }
    _renderFdStats(file);
    _renderFdRail(file);
    var descEl = document.querySelector('.fd-desc-area');
    if (descEl) {
      var hasDescription = !!(file.description || '').trim();
      document.getElementById('fdInfoArea').appendChild(descEl);
      descEl.hidden = false;
      var descText = hasDescription ? file.description : '暂无简介';
      var descContent = canEdit
        ? '<span class="fd-editable" data-field="description" data-fid="' + (file.id || 0) + '">' + esc(descText) + '</span>' + penIcon
        : esc(descText);
      descEl.innerHTML = '<div class="fdm-desc fd-desc-card' + (hasDescription ? '' : ' fd-desc-empty') + '"><div class="fd-desc-label">资料说明</div><div class="fd-desc-body">' + descContent + '</div></div>';
    }
    var uploaderEl = document.querySelector('.fd-uploader-card');
    if (uploaderEl) {
      var initial = (file.uploader || '?').charAt(0).toUpperCase();
      var userId = file.uploader_id || 0;
      var avatarHtml = file.uploader_avatar
        ? '<img src="' + esc(file.uploader_avatar) + '" class="fdu-avatar-img" alt="" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'">' +
          '<div class="fdu-avatar" style="display:none">' + esc(initial) + '</div>'
        : '<div class="fdu-avatar">' + esc(initial) + '</div>';
      var upName = esc(file.uploader || '匿名');
      // 头像与昵称共享主页入口；桌面保留「上传者」标签
      var upLabelHtml = _fdIsMobile() ? '' : '<div class="fdu-label">' + '上传者' + '</div>';
      uploaderEl.innerHTML =
        '<div class="fdu-card" role="link" tabindex="0" aria-label="上传者 ' + upName + '，查看主页" onclick="showUserPublic(' + userId + ')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();showUserPublic(' + userId + ')}">' +
          avatarHtml +
          '<div class="fdu-info">' +
            '<div class="fdu-name">' + upName + '</div>' +
            upLabelHtml +
          '</div>' +
          '<span class="fdu-arrow" aria-hidden="true">' + iconSvg('chevron-right') + '</span>' +
        '</div>';
    }
    var actionsEl = document.getElementById('fdActions');
    if (actionsEl) {
      if (_fdIsMobile()) {
        var mDlBtn = '<button class="fd-btn fd-btn-primary fdm-dl-btn" onclick="handleDownloadClick(' + (file.id || 0) + ',this,event)">' + FD_ICONS.download + ' 下载文件</button>';
        var mFavBtn = currentUser
          ? '<button class="fd-btn fd-btn-secondary fd-btn-fav fdm-icon-btn" id="fdFavBtn" aria-label="收藏" aria-pressed="false" onclick="toggleFdFavorite(' + (file.id || 0) + ')">' + FD_ICONS.star + '</button>'
          : '';
        var mRepBtn = currentUser
          ? '<button class="fd-btn fd-btn-secondary fd-btn-report fdm-icon-btn" id="fdRepBtn" aria-label="举报" title="举报资料问题" onclick="openReportModal(' + (file.id || 0) + ',' + (file.uploader_id || 0) + ')">' + FD_ICONS.report + '</button>'
          : '';
        var mDelBtn = file.review_status === 'pending' && file.is_uploader
          ? '<button class="fd-btn fd-btn-danger fdm-icon-btn" aria-label="撤回上传" title="撤回上传" onclick="withdrawFileConfirm(' + (file.id || 0) + ',this)">' + FD_ICONS.trash + '</button>'
          : (file.can_delete && !_civilianMode)
          ? '<button class="fd-btn fd-btn-danger fdm-icon-btn" aria-label="删除" onclick="deleteFileConfirm(' + (file.id || 0) + ',this)">' + FD_ICONS.trash + '</button>'
          : '';
        actionsEl.innerHTML = '<div class="fd-actions-inner">' + mDlBtn + mFavBtn + mRepBtn + mDelBtn + '</div>';
      } else {
        // 窄屏下方形图标钮只显示图标，文字标签由 aria-label 提供读屏名称
        var dlBtn = '<button class="fd-btn fd-btn-primary" aria-label="下载" onclick="handleDownloadClick(' + (file.id || 0) + ',this,event)">' + FD_ICONS.download + ' 下载</button>';
        var favBtn = currentUser
          ? '<button class="fd-btn fd-btn-secondary fd-btn-fav" id="fdFavBtn" aria-label="收藏" onclick="toggleFdFavorite(' + (file.id || 0) + ')">' + FD_ICONS.star + ' 收藏</button>'
          : '';
        // 举报按钮：低调 ghost，收藏按钮右侧；大小与收藏一致（同 .fd-btn 基类）
        var repBtn = currentUser
          ? '<button class="fd-btn fd-btn-secondary fd-btn-report" id="fdRepBtn" aria-label="举报" onclick="openReportModal(' + (file.id || 0) + ', ' + (file.uploader_id || 0) + ')" title="举报资料问题">' + FD_ICONS.report + ' 举报</button>'
          : '';
        var delBtn = file.review_status === 'pending' && file.is_uploader
          ? '<button class="fd-btn fd-btn-danger" onclick="withdrawFileConfirm(' + (file.id || 0) + ',this)">' + FD_ICONS.trash + ' 撤回上传</button>'
          : (file.can_delete && !_civilianMode)
          ? '<button class="fd-btn fd-btn-danger" aria-label="删除" onclick="deleteFileConfirm(' + (file.id || 0) + ',this)">' + FD_ICONS.trash + ' 删除</button>'
          : '';
        actionsEl.innerHTML = '<div class="fd-actions-inner">' + dlBtn + favBtn + repBtn + delBtn + '</div>';
      }
      // 加载初始收藏状态
      if (currentUser) {
        if (file.is_favorited !== undefined) {
          var fb = document.getElementById('fdFavBtn');
          if (fb) {
            _setFdFavoriteState(fb, file.is_favorited);
          }
        } else {
          api('/api/files/' + (file.id || 0) + '/favorite-status/').then(function(fs) {
            var fb = document.getElementById('fdFavBtn');
            if (fb) {
              if (_currentDetailFile && _currentDetailFile.id === file.id) {
                _currentDetailFile.is_favorited = fs.favorited;
                _currentDetailFile.favorite_count = fs.favorite_count;
                _setFdFavoriteState(fb, fs.favorited);
                _renderFdStats(_currentDetailFile);
              }
            }
          }).catch(function(){});
        }
        // 加载初始举报状态：已举报 → 按钮禁用「已举报」
        api('/api/files/' + (file.id || 0) + '/report-status/').then(function(rs) {
          var rb = document.getElementById('fdRepBtn');
          if (rb && rs.reported && _currentDetailFile && _currentDetailFile.id === file.id) {
            rb.classList.add('reported');
            rb.disabled = true;
            rb.innerHTML = FD_ICONS.report + (_fdIsMobile() ? '' : ' 已举报'); rb.setAttribute('aria-label', '已举报');
          }
        }).catch(function(){});
      }
    }
    var badgeEl = document.getElementById('fdPreviewBadge');
    if (badgeEl) {
      badgeEl.innerHTML = extBadge(file.file_name);
    }
    // 后端可能降级为原文件；没有确认实际页数时不标注「前 3 页」。
    var hint = document.querySelector('.fd-preview-header .pv-hint');
    if (!hint) {
      hint = document.createElement('span');
      hint.className = 'pv-hint';
      document.querySelector('.fd-preview-header').appendChild(hint);
    }
    hint.textContent = _isPreviewableExt(file.file_name) === 'zip' ? '文件清单' : '';
    _loadFdPreview(file.id, file.file_name);
  }

  var _fdPreviewRequest = 0;
  async function _loadFdPreview(fileId, fileName) {
    var body = document.getElementById('fdPreviewBody');
    if (!body) return;
    var request = ++_fdPreviewRequest;
    var area = document.getElementById('fdPreviewArea');
    var extType = _isPreviewableExt(fileName);
    function isCurrent() { return request === _fdPreviewRequest; }
    function showFailure(message) {
      if (!isCurrent()) return;
      body.innerHTML = '<div class="pv-unsupported" role="status"><div class="pv-unsupported-icon">' + iconSvg('alert') + '</div><div class="pv-unsupported-text">' + esc(message) + '</div><button type="button" class="pv-retry-btn" onclick="retryFdPreview()">' + iconSvg('refresh') + ' 重试</button></div>';
    }
    if (area) area.style.display = '';
    // 手机 PDF 仍使用显式下载，不隐式触发系统下载器。
    if (extType === 'pdf' && _isMobilePdfPreview()) {
      body.innerHTML = _mobilePdfFallbackHtml(fileId, fileName);
      return;
    }
    if (extType === 'other' || extType === 'ppt') {
      if (_fdIsMobile()) {
        body.innerHTML = '<div class="pv-unsupported" role="status"><div class="pv-unsupported-icon">' + iconSvg('document') + '</div><div class="pv-unsupported-text">此格式暂不支持在线预览，请下载后查看</div></div>';
      } else if (area) area.style.display = 'none';
      return;
    }
    body.innerHTML = '<div class="pv-unsupported" role="status"><div class="pv-unsupported-icon">' + iconSvg('refresh') + '</div><div class="pv-unsupported-text">正在加载预览…</div></div>';
    try {
      if (extType === 'zip') {
        var zdata = await _loadZipStructure(fileId);
        if (isCurrent()) renderZipTree(body, zdata.items, fileId, fileName, zdata.truncated);
        return;
      }
      var previewUrl = await _previewUrl(fileId);
      if (!isCurrent()) return;
      if (extType === 'pdf') {
        body.innerHTML = '<iframe src="' + previewUrl + '" style="width:100%;height:85vh;border:none;border-radius:var(--radius-md)" class="pv-viewer" title="文件 PDF 预览"></iframe>';
      } else if (extType === 'image') {
        body.innerHTML = '<img src="' + previewUrl + '" alt="' + esc(fileName || '文件预览') + '" class="pv-viewer" style="max-width:95%;max-height:95%;object-fit:contain;border-radius:var(--radius-md);box-shadow:0 4px 32px oklch(0 0 0 / 0.3)">';
        body.querySelector('img').onerror = function() { showFailure('预览加载失败，请尝试下载后查看'); };
      } else if (extType === 'text') {
        var response = await fetch(previewUrl);
        if (!response.ok) throw new Error('加载失败');
        var text = await response.text();
        if (!isCurrent()) return;
        body.innerHTML = '<div class="pv-text-wrap"><pre class="pv-text" id="fdPvTextContent"></pre></div>';
        var pre = document.getElementById('fdPvTextContent');
        pre.textContent = text.slice(0, 500);
        var ext = (fileName || '').split('.').pop().toLowerCase();
        if (['py','js','ts','css','html','json','xml','sh','md','c','cpp','java','go','rs'].includes(ext)) pre.classList.add('pv-text-code');
      }
    } catch(e) {
      showFailure(extType === 'zip' ? '压缩包文件结构读取失败，请尝试下载后查看' : '预览加载失败，请尝试下载后查看');
    }
  }

  function retryFdPreview() {
    if (_currentDetailFile) _loadFdPreview(_currentDetailFile.id, _currentDetailFile.file_name);
  }

  function _setFdFavoriteState(btn, favorited) {
    btn.innerHTML = (favorited ? FD_ICONS.starFilled : FD_ICONS.star) + (_fdIsMobile() ? '' : (favorited ? ' 已收藏 ' : ' 收藏 ') + ((_currentDetailFile && _currentDetailFile.favorite_count) || 0));
    btn.classList.toggle('favorited', favorited);
    btn.setAttribute('aria-label', favorited ? '取消收藏' : '收藏');
    btn.setAttribute('aria-pressed', String(!!favorited));
  }

  async function toggleFdFavorite(fileId) {
    try {
      var data = await api('/api/files/' + fileId + '/favorite/', { method: 'POST' });
      var btn = document.getElementById('fdFavBtn');
      if (btn) {
        if (_currentDetailFile && _currentDetailFile.id === fileId) {
          if (_currentDetailFile.is_favorited !== data.favorited) {
            _currentDetailFile.favorite_count = Math.max(0, (_currentDetailFile.favorite_count || 0) + (data.favorited ? 1 : -1));
          }
          _currentDetailFile.is_favorited = data.favorited;
          _renderFdStats(_currentDetailFile);
          _setFdFavoriteState(btn, data.favorited);
        }
      }
    } catch(e) {
      alert('操作失败：' + e.message);
    }
  }

  // ═══════════════════ 举报（v172） ═══════════════════
  function openReportModal(fileId, uploaderId) {
    // 先查状态：已举报/超限 → 仅提示，不进入举报界面
    api('/api/files/' + fileId + '/report-status/').then(function(rs) {
      if (rs.reported) { alert('你已举报过该资料'); return; }
      if (rs.can_report === false) { alert('今日举报次数过多'); return; }
      _renderReportModal(fileId, uploaderId);
    }).catch(function() {
      _renderReportModal(fileId, uploaderId);
    });
  }

  function _renderReportModal(fileId, uploaderId) {
    var old = document.querySelector('.report-overlay');
    if (old) old.remove();
    var overlay = document.createElement('div');
    overlay.className = 'report-overlay';
    var groupsHtml = _REPORT_GROUPS.map(function(g) {
      var itemsHtml = g.items.map(function(v) {
        var meta = _REPORT_ITEM_META[v];
        if (!meta) return '';
        var fieldHtml = meta.field
          ? '<div class="rd-field" id="' + meta.field.id + '" style="display:none"><label>' + meta.field.label + '</label>' +
            '<input type="text" id="' + meta.field.inputId + '" placeholder="' + meta.field.ph + '"></div>'
          : '';
        return '<div class="report-option" data-value="' + v + '" onclick="toggleReportOption(this)">' +
          '<span class="ro-cb"></span>' +
          '<span class="ro-text"><span class="ro-label">' + meta.label + '</span>' +
          (meta.desc ? '<span class="ro-desc">' + meta.desc + '</span>' : '') + '</span>' +
          fieldHtml + '</div>';
      }).join('');
      return '<div class="report-group"><div class="rg-head">' + g.title + '</div><div class="rg-options">' + itemsHtml + '</div></div>';
    }).join('');

    var uploaderExists = !!uploaderId;
    var joinHtml = uploaderExists
      ? '<label class="rd-check"><input type="checkbox" id="rdReportUser"> ' +
        '<span><strong>连带举报该用户</strong><br><span class="rd-check-desc">如果此人上传了大量有问题的资料，将一并提请管理员核查该账号</span></span></label>'
      : '';

    overlay.innerHTML =
      '<div class="report-dialog" role="dialog" aria-modal="true">' +
        '<div class="rd-head">' +
          '<div class="rd-title">资料举报</div>' +
          '<div class="rd-sub">请选择至少一个举报原因（可多选），审核员将在 1–3 个工作日内处理</div>' +
          '<button class="rd-close" onclick="closeReportModal(event)" aria-label="关闭">✕</button>' +
        '</div>' +
        '<div class="rd-body">' +
          groupsHtml +
          '<div class="report-group rd-detail-group">' +
            '<div class="rg-head">详细说明（可选）</div>' +
            '<textarea id="rdDetail" placeholder="可以提供更详细的举报原因说明，以帮助审核员更好地判断资料的违规情况"></textarea>' +
            '<div class="rd-hint" id="rdDetailHint">如果选择了「其他原因」，则必须填写详细说明。</div>' +
          '</div>' +
          joinHtml +
        '</div>' +
        '<div class="rd-error" id="rdError" style="display:none"></div>' +
        '<div class="rd-actions">' +
          '<button class="admin-btn admin-btn-primary" id="rdSubmitBtn" onclick="submitReport(' + fileId + ')" disabled>提交举报</button>' +
          '<button class="admin-btn admin-btn-secondary" onclick="closeReportModal(event)">取消</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    overlay.onclick = function(e) { if (e.target === overlay) closeReportModal(null); };
    lockScroll();
    _pushModalHistory();
  }

  function closeReportModal(e) {
    if (e && e.stopPropagation) e.stopPropagation();
    var overlay = document.querySelector('.report-overlay');
    if (overlay) { overlay.remove(); unlockScroll(); _popModalHistory(); }
  }

  function toggleReportOption(el) {
    el.classList.toggle('selected');
    var v = el.getAttribute('data-value');
    var meta = _REPORT_ITEM_META[v];
    if (meta && meta.field) {
      var f = document.getElementById(meta.field.id);
      if (f) f.style.display = el.classList.contains('selected') ? '' : 'none';
    }
    _updateReportState();
  }

  function _getSelectedReport() {
    return Array.from(document.querySelectorAll('.report-option.selected'))
      .map(function(el) { return el.getAttribute('data-value'); });
  }

  function _updateReportState() {
    var sel = _getSelectedReport();
    var btn = document.getElementById('rdSubmitBtn');
    if (btn) btn.disabled = sel.length === 0;
    var hint = document.getElementById('rdDetailHint');
    if (hint) {
      var hasOther = sel.indexOf('other') >= 0;
      hint.classList.toggle('rd-hint-error', hasOther);
      hint.textContent = hasOther ? '已选择「其他原因」，必须填写详细说明。' : '如果选择了「其他原因」，则必须填写详细说明。';
    }
  }

  function _showReportError(msg) {
    var e = document.getElementById('rdError');
    if (e) { e.textContent = msg; e.style.display = ''; }
  }

  function submitReport(fileId) {
    var sel = _getSelectedReport();
    if (!sel.length) { _showReportError('请至少选择一个举报原因'); return; }
    var detail = (document.getElementById('rdDetail') || {}).value ? document.getElementById('rdDetail').value.trim() : '';
    if (sel.indexOf('other') >= 0 && !detail) {
      _showReportError('选择「其他原因」时，必须填写详细说明');
      var d = document.getElementById('rdDetail');
      if (d) d.focus();
      return;
    }
    // 动态字段并入详细说明
    var fErr = document.getElementById('rdInputError');
    if (sel.indexOf('error') >= 0 && fErr && fErr.value.trim()) {
      detail = (detail ? detail + '\n' : '') + '具体错误位置：' + fErr.value.trim();
    }
    var fIr = document.getElementById('rdInputIrrelevant');
    if (sel.indexOf('irrelevant') >= 0 && fIr && fIr.value.trim()) {
      detail = (detail ? detail + '\n' : '') + '实际课程：' + fIr.value.trim();
    }
    var reportUser = false;
    var ru = document.getElementById('rdReportUser');
    if (ru) reportUser = ru.checked;
    var btn = document.getElementById('rdSubmitBtn');
    if (btn) { btn.disabled = true; btn.textContent = '提交中…'; }
    api('/api/files/' + fileId + '/report/', { method: 'POST', body: { reasons: sel, detail: detail, report_user: reportUser } })
      .then(function() {
        closeReportModal(null);
        var rb = document.getElementById('fdRepBtn');
        if (rb) { rb.classList.add('reported'); rb.disabled = true; rb.innerHTML = FD_ICONS.report + (_fdIsMobile() ? '' : ' 已举报'); rb.setAttribute('aria-label', '已举报'); }
        alert('举报已提交，审核员将在 1-3 个工作日内处理');
      })
      .catch(function(err) {
        _showReportError(err.message || '提交失败，请稍后重试');
        if (btn) { btn.disabled = false; btn.textContent = '提交举报'; }
      });
  }

  function fdEditField(penEl) {
    var parent = penEl.parentElement;
    var span = parent.querySelector('.fd-editable');
    if (!span || span.querySelector('input')) return;
    var field = span.getAttribute('data-field');
    var fid = parseInt(span.getAttribute('data-fid'));
    var currentVal = span.textContent;
    if (!currentVal || currentVal === '未填写' || currentVal === '暂无简介') currentVal = '';
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'fi-edit-input';
    input.value = currentVal;
    input.placeholder = field === 'title' ? '输入标题' : (field === 'teacher' ? '输入任课教师' : '输入简介');
    var original = span.textContent;
    span.textContent = '';
    span.appendChild(input);
    input.focus();
    input.select();
    penEl.innerHTML = iconSvg('save');
    penEl.dataset.iconState = 'editing';
    penEl.onclick = function(e) {
      e.stopPropagation();
      fdSaveField(span, fid, field, input, penEl);
    };
    input.addEventListener('keydown', function(ev) {
      if (ev.key === 'Enter') { fdSaveField(span, fid, field, input, penEl); }
      if (ev.key === 'Escape') { span.textContent = original || (field === 'description' ? '暂无简介' : ''); penEl.innerHTML = iconSvg('edit'); penEl.dataset.iconState = 'edit'; penEl.onclick = function(){fdEditField(penEl);}; }
    });
    input.addEventListener('blur', function() {
      setTimeout(function() {
        if (penEl.dataset.iconState !== 'saved') {
          span.textContent = original || (field === 'description' ? '暂无简介' : '');
          penEl.innerHTML = iconSvg('edit');
          penEl.dataset.iconState = 'edit';
          penEl.onclick = function(){fdEditField(penEl);};
        }
      }, 200);
    });
  }

  function fdSaveField(spanEl, fid, field, input, penEl) {
    var val = input.value.trim();
    api('/api/files/' + fid + '/update/', { method: 'PATCH', body: (function(){var o={};o[field]=val;return o;})() }).then(function(data) {
      if (_currentDetailFile && _currentDetailFile.id === fid) _currentDetailFile[field] = data[field] == null ? val : data[field];
      if (_fdIsMobile() && _currentDetailFile && _currentDetailFile.id === fid) {
        _renderFileDetail(_currentDetailFile);
        return;
      }
      spanEl.textContent = data[field] || val || (field === 'description' ? '暂无简介' : '未填写');
      if (field === 'description') spanEl.closest('.fd-desc-card').classList.toggle('fd-desc-empty', !(data[field] || val || '').trim());
      penEl.innerHTML = iconSvg('check-circle');
      penEl.dataset.iconState = 'saved';
      penEl.onclick = function(){};
      setTimeout(function() { penEl.innerHTML = iconSvg('edit'); penEl.dataset.iconState = 'edit'; penEl.onclick = function(){fdEditField(penEl);}; }, 1500);
    }).catch(function(err) {
      alert('保存失败：' + err.message);
    });
  }

  function fdChangeType(fileId, selectEl) {
    var val = selectEl.value;
    if (!val) return;
    api('/api/files/' + fileId + '/update/', {
      method: 'PATCH',
      body: { material_type_id: parseInt(val) }
    }).then(function() {
      if (_currentDetailFile) {
        _currentDetailFile.user_material_type = selectEl.options[selectEl.selectedIndex].text;
      }
    }).catch(function(err) {
      alert('保存失败：' + err.message);
    });
  }

  // 保留旧入口供调用方使用；简介栏始终可见。
  function fdAddDesc() {
    var area = document.querySelector('.fd-desc-area');
    if (!area || !_currentDetailFile) return;
    area.hidden = false;
    var pen = area.querySelector('.fd-desc-body .fd-pen');
    if (pen) fdEditField(pen);
  }

  // 横竖屏/窗口跨过 768px 断点：详情页按当前布局重渲染（两套信息区结构不同）。
  // media query 变化事件为主，resize 节流兜底（个别 webview 不派发 mq change）。
  (function () {
    var lastLayoutMobile = _fdIsMobile();
    function onMaybeChanged() {
      var nowMobile = _fdIsMobile();
      if (nowMobile === lastLayoutMobile) return;
      lastLayoutMobile = nowMobile;
      var v = document.getElementById('fileDetailView');
      if (v && v.classList.contains('active') && _currentDetailFile) _renderFileDetail(_currentDetailFile);
    }
    if (window.matchMedia) {
      var mq = window.matchMedia('(max-width: 768px)');
      if (mq.addEventListener) mq.addEventListener('change', onMaybeChanged);
      else if (mq.addListener) mq.addListener(onMaybeChanged);
    }
    var resizeTimer = null;
    window.addEventListener('resize', function () {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(onMaybeChanged, 150);
    });
    // 移动端旋转兜底：个别 webview 只派发 orientationchange
    window.addEventListener('orientationchange', function () {
      setTimeout(onMaybeChanged, 200);
    });
  })();
  // ── 文件预览 ──
