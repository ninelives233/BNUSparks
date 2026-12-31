/* BNU Sparks · explorer-core.js —— 共享核心：状态/常量/课程树/收藏/面包屑/导航。定义全局符号见本文件内函数名（跨文件公共契约勿改名） */
  function findPathByCourseId(code) {
    // v183：收集全部匹配路径，按「本人专业 → 本人学院 → 默认首条」优先。
    // path 结构：专业课 = [专业课, 学院, 专业, 课程]；通识课 = [通识课, 分类, 课程]。
    var matches = [];
    function walk(nodes, path) {
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        // courseCodes：同名同位不同码合并叶子的全部代码（任一代码都指向主目录）
        if (n.courseId === code || (n.courseCodes && n.courseCodes.indexOf(code) >= 0)) {
          matches.push(path.concat(n.name));
        }
        if (n.children) walk(n.children, path.concat(n.name));
      }
    }
    for (var key in (courseTree || {})) {
      if (courseTree[key] && courseTree[key].children) {
        walk(courseTree[key].children, [key]);
      }
    }
    if (!matches.length) return null;
    // 身份优先：仅对专业课路径生效；未设身份或匹配不到则回退默认首条
    var idMaj = currentUser && currentUser.identity_major;
    var idCol = currentUser && currentUser.identity_college;
    if (idMaj || idCol) {
      for (var m = 0; m < matches.length; m++) {
        var p = matches[m];
        if (p[0] === '专业课' && idMaj && ((p.length >= 4 && p[2] === idMaj) || (p.length >= 5 && p[3] === idMaj))) return p;
      }
      for (var n2 = 0; n2 < matches.length; n2++) {
        var q = matches[n2];
        if (q[0] === '专业课' && idCol && q.length >= 3 && q[1] === idCol) return q;
      }
    }
    return matches[0];
  }

  function navToLast(code) {
    // explorer-render 是懒加载模块：renderExplorer 就绪前定位会直接
    // ReferenceError（搜索结果/首页卡片点不动的根因），统一等模块就绪再定位。
    // 就绪回调按注册顺序执行：showExplorer 先注册的根渲染先跑，定位后跑，
    // 天然避免定位被「课程目录加载中…」的异步根渲染覆盖。
    var locate = function () {
      _ensureCourseTreeReady().then(function () {
        var finish = function (path) {
          if (!path) {
            if (code && typeof showDirectCourse === 'function') {
              showDirectCourse(expPath[0] === '通识课' ? '通识课' : '专业课', code, '', { replace: true });
            }
            return;
          }
          _directCourse = null;
          expPath = path;
          pushViewState('explorer', { expPath: [...expPath] }, true);
          renderExplorer();
        };
        var path = findPathByCourseId(code);
        if (path || !code) { finish(path); return; }
        _refreshCourseTreeOnMiss('code:' + code).then(function (refreshed) {
          finish(refreshed ? findPathByCourseId(code) : null);
        });
      }).catch(function () {});
    };
    if (typeof ensureFeature === 'function') {
      ensureFeature('explorer').then(locate, locate);
    } else {
      locate();
    }
  }

  // 外部课程入口统一按浏览偏好打开同一个目录范围；调用前需确保课程树已就绪。
  function openPreferredMaterialPath(path) {
    var node = getNode(path);
    if (!node) return Promise.resolve(false);
    var range = path[0] === '专业课' ? '专业课' : '通识课';
    if (getMaterialBrowseMode() === 'plaza' && node.id && typeof ensureFeature === 'function') {
      return ensureFeature('plaza').then(function () {
        return window.BnuPlaza.show({ categoryId: node.id, courseType: range, resetFilters: true });
      }).then(function () { return true; }, function () {
        return showExplorerPath(path);
      });
    }
    return showExplorerPath(path);
  }

  // 独立搜索页课程结果入口（v=350）：按服务端有效 segments 显式定位。
  // 与 navToCourse 的差异：路径由搜索结果携带（多归属时用户已明确选择），
  // 不再按本人身份重排；先等 explorer 与课程树就绪，再验证路径仍指向
  // 课程叶子，一次进入资料列表，不产生根渲染覆盖或双历史条目。
  // 路径失效（目录被删/重命名）返回 false，由调用方给出可恢复错误。
  function navToCoursePath(segments) {
    var path = Array.isArray(segments) ? segments.filter(Boolean) : [];
    if (!path.length) return Promise.resolve(false);
    var go = function () {
      var node = null;
      try { node = getNode(path); } catch (e) { node = null; }
      if (!node || node.children || node.divider) return false;
      return openPreferredMaterialPath(path);
    };
    var ready = typeof ensureFeature === 'function'
      ? ensureFeature('explorer')
      : Promise.resolve();
    return ready.then(function () {
      return _ensureCourseTreeReady();
    }).then(go, function () { return false; });
  }

  // 课程不在当前用户的可见课程树内时（如跨培养层次课程），直接按课程代码渲染资料列表，
  // 避免回退到根目录后被单子目录自动跳过逻辑带入当前用户的默认板块。
  function showDirectCourse(type, code, courseName, options) {
    var rootType = type === '通识课' ? '通识课' : '专业课';
    if (!code) {
      if (highlightFileId && typeof showFileDetail === 'function') {
        var fid = highlightFileId;
        highlightFileId = null;
        showFileDetail({ id: fid, title: courseName || ('#' + fid) });
        return Promise.resolve(true);
      }
      return typeof showExplorer === 'function' ? showExplorer(rootType) : Promise.resolve(false);
    }
    var displayName = courseName || code;
    _directCourse = { code: code, name: displayName, type: rootType };
    expPath = [rootType, displayName];
    var replace = !!(options && options.replace);
    pushViewState('explorer', {
      expPath: expPath.slice(),
      directCourse: { code: code, name: displayName, type: rootType },
    }, replace);
    switchView('explorer');
    updateSidebar('allCourses');
    var ready = Promise.resolve();
    if (typeof ensureFeature === 'function' &&
        !(window._bnusparksFeatureReady && window._bnusparksFeatureReady.explorer)) {
      var content = document.getElementById('explorerContent');
      if (content) content.innerHTML = '<div class="empty-state compact">课程目录加载中…</div>';
      ready = ensureFeature('explorer');
    }
    return ready.then(function () {
      return _ensureCourseTreeReady();
    }).then(function () {
      if (_directCourse && _directCourse.code === code) renderExplorer();
      return true;
    }).catch(function () {
      if (_directCourse && _directCourse.code === code && typeof renderFiles === 'function') {
        renderBC();
        renderFiles({ courseId: code, name: displayName });
        return true;
      }
      return false;
    });
  }

  // 「打开板块 + 定位课程」一步式入口（搜索结果/首页卡片/同名课程侧栏等外部跳转）。
  // 树中能定位到课程时直接进入资料列表，不走 showExplorer 的板块根渲染——
  // 两者的异步渲染会互相覆盖（后注册的根渲染会把已定位的 expPath 冲回根）。
  // 首次从首页/排行榜进入时，必须先等 explorer 和课程树都就绪再查路径。
  function navToCourse(type, code, courseName) {
    var rootType = type === '通识课' ? '通识课' : '专业课';
    var targetFileId = highlightFileId;
    var fallback = function () {
      // 排行榜/最近上传可能包含当前身份的目录树中没有的课程。
      // 不能跳到默认目录；直接按文件 ID 打开所选资料。
      if (targetFileId) {
        if (highlightFileId !== targetFileId) return;
        highlightFileId = null;
        returnState = null;
        if (currentUser) showFileDetail({ id: targetFileId });
        else showLoginModal();
        return;
      }
      showDirectCourse(rootType, code, courseName);
    };
    var openPath = function (path) {
      if (!path) { fallback(); return; }
      _directCourse = null;
      // 排行榜等入口需要定位并高亮具体文件，沿用文件列表的定位能力。
      if (highlightFileId) showExplorerPath(path);
      else openPreferredMaterialPath(path);
    };
    var go = function () {
      var path = null;
      try { path = findPathByCourseId(code); } catch (e) { path = null; }
      if (path || !code) { openPath(path); return; }
      _refreshCourseTreeOnMiss('code:' + code).then(function (refreshed) {
        var nextPath = null;
        if (refreshed) {
          try { nextPath = findPathByCourseId(code); } catch (e) { nextPath = null; }
        }
        openPath(nextPath);
      });
    };
    // explorer-render 是懒加载模块；课程树也只在进入 explorer 时按需加载。
    // 两者都准备好后再执行 go，避免首点时 findPathByCourseId 在 null 上查询，
    // 随后又被 showExplorer 的异步根渲染覆盖。
    var ready = typeof ensureFeature === 'function'
      ? ensureFeature('explorer')
      : Promise.resolve();
    ready.then(function () {
      return _ensureCourseTreeReady();
    }).then(go, fallback);
  }

  var _fdBreadcrumbPath = null;

  function navToFdBreadcrumbDepth(depth) {
    var path = _fdBreadcrumbPath;
    if (!path || !path.length) return;
    _directCourse = null;
    expPath = path.slice(0, depth);
    var enterExplorer = function () {
      pushViewState('explorer', { expPath: [...expPath] }, true);
      switchView('explorer');
      renderExplorer();
    };
    // 验证路径在课程树中是否存在
    var node = getNode(expPath);
    if (!node) {
      // 路径无效时，尝试通过课程代码在树中找到正确路径
      var code = _currentDetailFile && _currentDetailFile.course_code;
      var courseName = (_currentDetailFile && _currentDetailFile.course_name) || path[depth - 1] || '';
      var rootType = (_currentDetailFile && _currentDetailFile.course_type === 'general')
        ? '通识课'
        : (_currentDetailFile && _currentDetailFile.course_type === 'major')
          ? '专业课'
          : (path[0] === '通识课' ? '通识课' : '专业课');
      var resolveFound = function (found) {
        if (found && found.length) {
          _fdBreadcrumbPath = found;
          expPath = depth >= path.length ? found.slice() : found.slice(0, Math.min(depth, found.length));
          if (getNode(expPath)) {
            enterExplorer();
            return true;
          }
        }
        return false;
      };
      if (code) {
        if (resolveFound(findPathByCourseId(code))) return;
        if (depth >= 2) {
          _refreshCourseTreeOnMiss('fd:' + code).then(function (refreshed) {
            if (refreshed && resolveFound(findPathByCourseId(code))) return;
            showDirectCourse(rootType, code, courseName, { replace: true });
          });
          return;
        }
      }
      // 仍无效，回退到根分类
      if (!node && path.length > 0) {
        expPath = [path[0]];
      }
    }
    enterExplorer();
  }

  /* ═══════════════════════════════════════════════════════════
     API：课程文件
     ═══════════════════════════════════════════════════════════ */

  const MATERIAL_TYPES = [
    { id: 1, name: '课本' },
    { id: 2, name: '习题' },
    { id: 3, name: '真题' },
    { id: 4, name: '课件' },
    { id: 5, name: '笔记' },
    { id: 6, name: '汇总' },
    { id: 7, name: '其他' },
  ];

  // 文件详情页 SVG 图标
  const FD_ICONS = {
    file: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>',
    tag: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>',
    calendar: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
    storage: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>',
    teacher: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c0 2 3 3 6 3s6-1 6-3v-5"/></svg>',
    view: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/></svg>',
    download: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
    star: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12,2 15.5,8.5 22,9.5 17,14 18.5,21 12,17.5 5.5,21 7,14 2,9.5 8.5,8.5"/></svg>',
    starFilled: '<svg width="16" height="16" viewBox="0 0 24 24" fill="#F5A623" stroke="#F5A623" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12,2 15.5,8.5 22,9.5 17,14 18.5,21 12,17.5 5.5,21 7,14 2,9.5 8.5,8.5"/></svg>',
    trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
    lock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    report: iconSvg('alert'),
  };

  // 举报原因（与后端 REPORT_REASON_LABELS 一致）
  var _REPORT_GROUPS = [
    { title: '安全与合规', items: ['political', 'privacy', 'malware'] },
    { title: '学术诚信', items: ['cheating', 'impersonation', 'suspicious'] },
    { title: '内容质量', items: ['duplicate', 'incomplete', 'error', 'irrelevant', 'outdated', 'scan-quality'] },
    { title: '版权与广告', items: ['copyright', 'ads', 'watermark'] },
    { title: '其他', items: ['other'] },
  ];
  var _REPORT_ITEM_META = {
    political: { label: '内容违规', desc: '含有政治敏感或违规信息' },
    privacy: { label: '隐私泄露', desc: '包含个人敏感信息（姓名、学号、成绩等）' },
    malware: { label: '恶意文件', desc: '文件无法打开、疑似病毒或含有钓鱼链接' },
    cheating: { label: '作弊风险', desc: '涉及未结束考试内容或疑似泄题' },
    impersonation: { label: '冒充身份', desc: '非本人/非教学团队冒充老师、助教或学长发布' },
    suspicious: { label: '来源可疑', desc: '资料来源不明确，无法验证真实性' },
    duplicate: { label: '重复低质', desc: '与已有资料重复或质量低下' },
    incomplete: { label: '资料不完整', desc: '文件缺页、内容残缺或章节缺失' },
    error: { label: '内容错误', desc: '存在明显学术性错误（公式、概念、答案等）', field: { id: 'rdFieldError', inputId: 'rdInputError', label: '请指出具体错误位置（页码/题号/公式编号等）', ph: '例如：第3页第2题，答案应为...' } },
    irrelevant: { label: '与课程无关', desc: '资料与标注的课程、老师或学期不符', field: { id: 'rdFieldIrrelevant', inputId: 'rdInputIrrelevant', label: '该资料实际属于哪个课程？', ph: '例如：高等数学A（2024春）' } },
    outdated: { label: '版本过时', desc: '教材已更新多版，内容严重滞后可能误导同学' },
    'scan-quality': { label: '扫描/排版极差', desc: '字迹模糊、缺页乱序、OCR错误严重到影响阅读' },
    copyright: { label: '版权侵权', desc: '涉及未经授权的版权内容' },
    ads: { label: '含有广告', desc: '包含引流、推广或商业二维码' },
    watermark: { label: '商业水印', desc: '存在第三方平台标识或机构推广信息' },
    other: { label: '其他原因', desc: '不属于以上任何类别，请在下方详细说明' },
  };

  const CARD_ICONS = {
    'folder': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h7l2 3h9v11H3V5z"/></svg>',
    'book': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><line x1="12" y1="4" x2="12" y2="20"/><path d="M8 8h3M8 11h3"/></svg>',
    'runner': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="8" width="6" height="8" rx="1.5"/><rect x="4" y="5" width="5" height="14" rx="2"/><rect x="15" y="5" width="5" height="14" rx="2"/></svg>',
    'shield': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5l7-3 7 3v6c0 5-4 8-7 10-3-2-7-5-7-10V5z"/><line x1="12" y1="8" x2="12" y2="13"/></svg>',
    'globe': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><line x1="3" y1="12" x2="21" y2="12"/></svg>',
    'board': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14v9H5z"/><path d="M5 8l7-3 7 3"/><path d="M16 17l2 4"/><path d="M8 17l-2 4"/><line x1="8" y1="11" x2="11" y2="11"/><line x1="8" y1="14" x2="13" y2="14"/></svg>',
    'star': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="12,2 15.5,8.5 22,9.5 17,14 18.5,21 12,17.5 5.5,21 7,14 2,9.5 8.5,8.5"/></svg>',
    'diamond': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="12,3 21,12 12,21 3,12" opacity="0.3"/><polygon points="12,7 17,12 12,17 7,12"/></svg>',
    'graph': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V4M4 20h16"/><path d="M8 20v-6h4v6M14 20v-9h4v9"/></svg>',
    'hands': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13h18"/><path d="M5 13V5h14v8"/><path d="M9 13v4h6v-4"/><rect x="10" y="9" width="4" height="4" rx="1"/></svg>',
    'scroll': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3h8V3M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M8 9h8M8 13h5"/></svg>',
    'columns': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="3" rx="0.5"/><rect x="3" y="10" width="18" height="1.5" rx="0.3"/><rect x="5.5" y="11.5" width="3" height="7.5" rx="0.3"/><rect x="10.5" y="11.5" width="3" height="7.5" rx="0.3"/><rect x="15.5" y="11.5" width="3" height="7.5" rx="0.3"/><rect x="3" y="19" width="18" height="2" rx="0.3"/><rect x="2" y="21" width="20" height="2" rx="0.3"/></svg>',
    'scales': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="2" x2="12" y2="9"/><line x1="4" y1="9" x2="20" y2="9"/><path d="M4 9L1 17"/><path d="M20 9l3 8"/><path d="M-1 17C-1 20 3 20 3 17"/><path d="M21 17c0 3 4 3 4 0"/></svg>',
    'brush': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 18l12-12"/><path d="M18 6l4-4"/><path d="M5 19h8"/><path d="M8 15l-4 4"/></svg>',
    'network': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3L22 20H2z"/></svg>',
    'brain': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5L17 5L20 10L16 17L12 23L8 17L4 10L7 5Z"/></svg>',
    'hourglass': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h14"/><path d="M5 21h14"/><path d="M6 3v2c0 2 3 4 6 6 3-2 6-4 6-6V3"/><path d="M6 21v-2c0-2 3-4 6-6 3 2 6 4 6 6v2"/></svg>',
    'ai': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20L9.5 4L14 20"/><path d="M7 13L12 13"/><path d="M19 4V20"/><path d="M17 4H21"/><path d="M17 20H21"/></svg>',
    'atom': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2" fill="currentColor"/><ellipse cx="12" cy="12" rx="9" ry="3.5"/><ellipse cx="12" cy="12" rx="9" ry="3.5" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.5" transform="rotate(-60 12 12)"/></svg>',
    'sigma': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 7V5H6l6 7-6 7h12v-2"/></svg>',
    'cap': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9l10-5 10 5-10 5L2 9z"/><path d="M6 11v5c0 2 3 3 6 3s6-1 6-3v-5"/><path d="M22 9v5"/></svg>',
    'flask': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6"/><path d="M10 3v4l-5 12a2 2 0 002 2h10a2 2 0 002-2l-5-12V3"/></svg>',
    'dna': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4c4 2 4 6 0 8c4 2 4 6 0 8"/><path d="M16 4c-4 2 -4 6 0 8c-4 2 -4 6 0 8"/><line x1="10" y1="6" x2="14" y2="6"/><line x1="10" y1="11" x2="14" y2="11"/><line x1="10" y1="17" x2="14" y2="17"/></svg>',
    'key': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="3.5"/><line x1="12" y1="8.5" x2="12" y2="21"/><line x1="12" y1="21" x2="9" y2="21"/><line x1="12" y1="18" x2="9" y2="18"/><line x1="12" y1="15" x2="10" y2="15"/></svg>',
    'leaf': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20C4 12 9 6 17 4c0 9-6 15-13 16z"/><path d="M4 20c7-4 11-8 13-11"/></svg>',
    'trophy': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8.2 4h7.6v3.6c0 3.3-1.8 5.6-3.8 5.6s-3.8-2.3-3.8-5.6z"/><path d="M8.2 5.8H6.4c-.8 0-1.2.8-.7 1.6L6.9 9.4"/><path d="M15.8 5.8h1.8c.8 0 1.2.8.7 1.6l-1.2 2"/><path d="M12 13.2v2.6"/><path d="M10.2 15.8h3.6"/><path d="M12 15.8l-1.2 3.6"/><path d="M12 15.8l1.2 3.6"/><path d="M9.4 19.4h5.2"/></svg>',
    'clapper': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7.5a1.5 1.5 0 0 1 1.5-1.5H18a1.5 1.5 0 0 1 1.5 1.5V11H4.5z"/><path d="M4.5 11h15v6.5A1.5 1.5 0 0 1 18 19H6a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M6.5 9.5 5 11"/><path d="M9.5 9.5 8 11"/><path d="M12.5 9.5 11 11"/><path d="M15.5 9.5 14 11"/><path d="M8.5 14.5h5"/></svg>',
  };

  // 已确认的顶层通识分类与学院图标；下级课程卡片继续使用后端 iconClass。
  const CARD_ICON_SYMBOLS = {
    '思想政治理论类': 'ci-ideology',
    '体育与健康类': 'ci-sports',
    '军事理论与军事技能': 'ci-military',
    '大学外语类': 'ci-language',
    '教师素养类': 'ci-teaching',
    '家国情怀与价值理想': 'ci-values',
    '艺术鉴赏与审美体验': 'ci-art',
    '数理基础与科学素养': 'ci-science',
    '社会发展与公民责任': 'ci-society',
    '经典研读与文化传承': 'ci-classics',
    '国际视野与文明对话': 'ci-international',
    '数学类': 'ci-math',
    '实用文件': 'ci-practical',
    '思想政治理论课': 'ci-ideology',
    '外语': 'ci-language',
    '综合素养课': 'ci-literacy',
    '公共选修课': 'ci-elective',
    '经济与工商管理学院': 'college-economics',
    '法学院': 'college-law',
    '文学院': 'college-literature',
    '社会学院': 'college-sociology',
    '心理学部': 'college-psychology',
    '历史学院': 'college-history',
    '人工智能学院': 'college-ai',
    '物理与天文学院': 'college-physics',
    '化学学院': 'college-chemistry',
    '生命科学学院': 'college-life',
    '政府管理学院': 'college-government',
    '数学科学学院': 'college-math',
    '统计学院': 'college-statistics',
    '地理科学学部': 'college-geography',
    '教育学部': 'college-education',
    '环境学院': 'college-environment',
    '外国语言文学学院': 'college-languages',
    '新闻传播学院': 'college-journalism',
    '哲学学院': 'college-philosophy',
    '马克思主义学院': 'college-marxism',
    '艺术与传媒学院': 'college-media',
    '体育与运动学院': 'college-athletics',
    '系统科学学院': 'college-systems',
    '水科学研究院': 'college-water',
    '国际中文教育学院': 'college-chinese-intl',
    '中华文化研究院（京师书院）': 'college-jingshi',
  };

  function cardIconHtml(item) {
    const symbolId = CARD_ICON_SYMBOLS[item.name];
    if (symbolId) {
      return '<svg class="course-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#' + symbolId + '"></use></svg>';
    }
    return CARD_ICONS[item.iconClass] || CARD_ICONS.folder;
  }

  // ── State ──
  let expPath = [];
  let _directCourse = null; // 跨培养层次等未出现在当前可见课程树中的课程直达状态
  // 文件计数已嵌入课程树响应（fileCount），无需单独请求
  let courseTree = null;  // 从 API 动态加载
  let _pendingNavToLastCode = null;
  let highlightFileId = null;  // 从排行榜/最近上传跳转时高亮目标文件
  var returnState = null;      // { view:'home'|'rankings'|'recentAll', scrollY } 供"返回"按钮使用
  // 我收藏的课程代码集合（不进课程树缓存，前端单独拉取）
  let _favoritedCourses = new Set();

  // ── 浏览器历史导航 ──
  let _suppressingPushState = false;
  // D4：抽屉菜单项「关抽屉并立即进入目标页」时置位——目标页面以 replace
  // 复用抽屉压入的那条历史条目，避免异步 history.back() 与随后的 pushState
  // 竞态（回退任务晚于 push 执行时会把目标页弹掉）。语义同 qa F01 的就地
  // 替换，但不需要调用方自行 replaceState。
  let _replaceNextPush = false;
  let _initialNav = true;  // 首次加载用 replaceState 代替 pushState，避免按返回退出网站

  // 读取当前 SPA 状态。弹窗会临时占用 history.state，因此优先回退到
  // sessionStorage，避免内部筛选/Tab 持久化时覆盖弹窗历史项。
  function getPersistedViewState() {
    var state = history.state;
    if (state && state._bnusparks && !state._modal) return state;
    try { state = JSON.parse(sessionStorage.getItem('bnusparks_view')); } catch(e) { state = null; }
    return state && state._bnusparks ? state : null;
  }

  // 更新当前视图的附加状态，不新增历史项。适合 Tab、筛选器等不会改变
  // 页面层级的交互，让刷新和浏览器返回都能拿到同一份状态。
  function patchViewState(extra) {
    if (_suppressingPushState || !extra || (history.state && history.state._modal)) return;
    var current = getPersistedViewState();
    if (!current || !current.view) return;
    var state = { ...current, ...extra, _bnusparks: true };
    var url = routeToPath(state.view, state);
    url ? history.replaceState(state, '', url) : history.replaceState(state, '');
    try { sessionStorage.setItem('bnusparks_view', JSON.stringify(state)); } catch(e) {}
  }

  function pushViewState(view, extra, replace, departY) {
    if (_suppressingPushState) return;
    // 搜索来源返回标记（v=350）：任何新 push 都会使「详情由搜索直接 push」
    // 的判定失效；创建该标记的详情 push 会在返回后自行重置 stale。
    if (window._bnuSearchReturn) window._bnuSearchReturn.stale = true;
    if (!replace && _replaceNextPush) {
      replace = true;
      _replaceNextPush = false;
    }
    if (!replace) {
      // D1（滚动恢复口径）：压入新条目前，先把「当前页面此刻的滚动」写回当前
      // 条目。此前 scrollY 只在压入时捕获（=上一页的滚动），目标条目自己被
      // 离开时的位置从未被记录，返回到该条目就永远跳回顶部。replace 路径
      // （同视图层级变化）随后会用最新 scrollY 整体重写条目，无需先补写。
      // departY：调用方已先行落底（如详情页 scrollToInstant(0)）时显式传入
      // 离开位置，否则补写读到的是落底后的 0，返回不再恢复。
      var prev = history.state;
      var y = departY !== undefined ? departY : window.scrollY;
      if (prev && prev._bnusparks && !prev._modal && prev.view && prev.scrollY !== y) {
        var prevNext = {};
        for (var pk in prev) prevNext[pk] = prev[pk];
        prevNext.scrollY = y;
        history.replaceState(prevNext, '');
      }
    }
    const state = { _bnusparks: true, view, scrollY: window.scrollY, ...extra };
    // 本标签页条目序号：搜索来源返回按钮用它判定「上一条仍是发起搜索」
    window._bnuEntrySeq = (window._bnuEntrySeq || 0) + 1;
    state._seq = window._bnuEntrySeq;
    // 同步写入 URL（v=171 SPA 路由）：每个视图一个可分享/可刷新/可返回的干净路径；
    // drawer 等浮层返回 null → 保持当前 URL
    const url = routeToPath(view, state);
    if (replace) {
      url ? history.replaceState(state, '', url) : history.replaceState(state, '');
    } else {
      url ? history.pushState(state, '', url) : history.pushState(state, '');
    }
    // 同时写入 sessionStorage，刷新后可恢复
    try { sessionStorage.setItem('bnusparks_view', JSON.stringify(state)); } catch(e) {}
    return state._seq;
  }

  // ── 从后端加载课程导航树 ──
  var _courseTreePromise = null;

  function _courseTreeReady() {
    return !!(courseTree && Object.keys(courseTree).length);
  }

  // 所有外部跳转共用同一条就绪链，避免首次点击时读取到 null/空树。
  function _ensureCourseTreeReady() {
    if (_courseTreeReady()) return Promise.resolve(courseTree);
    return Promise.resolve(loadCourseTree()).then(function () {
      if (!_courseTreeReady()) throw new Error('课程目录为空');
      return courseTree;
    });
  }

  // 首屏与进入课程浏览器可能同时触发加载，避免同页发送两个 751KB 的树请求。
  function loadCourseTree() {
    if (_courseTreePromise) return _courseTreePromise;
    var promise = _loadCourseTree();
    _courseTreePromise = promise;
    promise.then(function() {
      if (_courseTreePromise === promise) _courseTreePromise = null;
    }, function() {
      if (_courseTreePromise === promise) _courseTreePromise = null;
    });
    return promise;
  }

  async function _loadCourseTree() {
    try {
      var treeUrl = typeof appendPeekEduParam === 'function' ? appendPeekEduParam('/api/courses/tree/') : '/api/courses/tree/';
      courseTree = await api(treeUrl);
      if (typeof buildSameNameMap === 'function') buildSameNameMap();
      if (_pendingNavToLastCode && _courseTreeReady()) {
        var pendingCode = _pendingNavToLastCode;
        _pendingNavToLastCode = null;
        navToLast(pendingCode);
      }
    } catch(e) {
      console.warn('课程树加载失败，使用备用空树', e);
      courseTree = {};
    }
  }

  // 上传/删除/审核等变更后强制刷新课程树：清内存缓存 → 重新拉取 →
  // 重建同名映射 → 若浏览器视图可见则重渲染，目录「暂无资料」即时更新
  async function refreshCourseTree(options) {
    try {
      clearApiCache('/api/courses/tree/');
      var treeUrl = typeof appendPeekEduParam === 'function' ? appendPeekEduParam('/api/courses/tree/') : '/api/courses/tree/';
      courseTree = await api(treeUrl);
      if (typeof buildSameNameMap === 'function') buildSameNameMap();
      window.dispatchEvent(new CustomEvent('bnucoursetreechange'));
      if (!(options && options.silent)) {
        var expView = document.getElementById('explorerView');
        if (expView && expView.classList.contains('active')) renderExplorer();
      }
    } catch(e) {
      console.warn('课程树刷新失败，保留旧树', e);
    }
  }

  // 跨标签页/跨端审批新课程后，当前页内存里的 courseTree 可能滞后；
  // 定位未命中时最多静默补拉一次（同 key 30s、全局 5s 冷却），避免跨层次课程反复刷树。
  var _treeMissLastRefreshAt = 0;
  var _treeMissKeys = Object.create(null);
  var _treeMissInflight = null;

  function _refreshCourseTreeOnMiss(missKey) {
    var key = String(missKey || '');
    var now = Date.now();
    if (_treeMissInflight) {
      return _treeMissInflight;
    }
    if (key && _treeMissKeys[key] && (now - _treeMissKeys[key]) < 30000) {
      return Promise.resolve(false);
    }
    if (now - _treeMissLastRefreshAt < 5000) {
      return Promise.resolve(false);
    }
    _treeMissLastRefreshAt = now;
    if (key) _treeMissKeys[key] = now;
    var p = Promise.resolve(refreshCourseTree({ silent: true })).then(function () {
      return _courseTreeReady();
    }, function () {
      return false;
    });
    _treeMissInflight = p;
    p.then(function () {
      if (_treeMissInflight === p) _treeMissInflight = null;
    }, function () {
      if (_treeMissInflight === p) _treeMissInflight = null;
    });
    return p;
  }

  window.addEventListener('bnuauthchange', function () {
    if (typeof clearApiCache === 'function') clearApiCache();
    refreshCourseTree();
  });

  // ── 我的课程收藏 ──
  // 登录后加载收藏课程代码集合；星星状态在本地 Set 维护，树缓存不变
  var _courseFavoritesPromise = null;
  var _courseFavoritesLoaded = false;

  function loadCourseFavorites() {
    if (_courseFavoritesLoaded) return Promise.resolve();
    if (_courseFavoritesPromise) return _courseFavoritesPromise;
    var promise = _loadCourseFavorites();
    _courseFavoritesPromise = promise;
    promise.then(function() {
      _courseFavoritesLoaded = true;
      if (_courseFavoritesPromise === promise) _courseFavoritesPromise = null;
    }, function() {
      if (_courseFavoritesPromise === promise) _courseFavoritesPromise = null;
    });
    return promise;
  }

  async function _loadCourseFavorites() {
    try {
      var d = await api('/api/user/course-favorites/');
      _favoritedCourses = new Set((d.items || []).map(i => i.course_code));
    } catch(e) { _favoritedCourses = new Set(); }
  }

  async function toggleCourseFavorite(starEl) {
    var code = starEl.getAttribute('data-code');
    if (!code) return;
    try {
      var r = await api('/api/courses/' + encodeURIComponent(code) + '/favorite/', { method: 'POST' });
      if (r.favorited) _favoritedCourses.add(code); else _favoritedCourses.delete(code);
      starEl.classList.toggle('favorited', !!r.favorited);
      if (starEl.hasAttribute('aria-pressed')) starEl.setAttribute('aria-pressed', String(!!r.favorited));
      starEl.innerHTML = FD_ICONS[r.favorited ? 'starFilled' : 'star'];
    } catch(err) {
      alert('操作失败：' + (err && (err.message || err.error) || '请稍后再试'));
    }
  }

  // ── 同名课程映射 ──
  let sameNameMap = {};

  // 手动补充已知的同名课程
  // 如果你知道某门课在不同专业有不同代码，在这里加上：
  // sameNameExtra["课程名"] = [ { courseId, program, type }, ... ]
  const sameNameExtra = {
  };

  async function buildSameNameMap() {
    const items = [];

    // 遍历课程树，搜集 { name, courseId, type, program }
    // walk 从 val.children 开始：
    //   通识课 depth=0 = 分类（思想政治理论类）
    //   专业课 depth=0 = 学院（经管学院），depth=1 = 专业（金融学）
    function walk(nodes, topType, depth, program) {
      for (const n of nodes) {
        // 叶子：有 courseId 的课程
        if (n.name && n.courseId && !n.courseId.includes('*')) {
          items.push({ name: n.name, courseId: n.courseId, type: topType, program: program || '' });
        }
        // 有子节点且不是数学类 → 继续遍历
        if (n.children && !n.mathCard) {
          let nextProgram = program;
          // 通识课：分类节点在 depth=0
          if (depth === 0 && topType === '通识课' && n.name) {
            nextProgram = n.name;
          // 专业课：专业节点在 depth=1（depth=0 是学院）
          } else if (depth === 1 && topType === '专业课' && n.name) {
            nextProgram = n.name;
          }
          walk(n.children, topType, depth + 1, nextProgram);
        }
      }
    }

    for (const [key, val] of Object.entries(courseTree || {})) {
      const t = key === '通识课' ? '通识课' : '专业课';
      walk(val.children || [], t, 0, '');
    }

    // 补充手动配置
    for (const [name, extras] of Object.entries(sameNameExtra)) {
      extras.forEach(e => {
        if (!items.some(i => i.courseId === e.courseId)) {
          items.push({ name, courseId: e.courseId, type: e.type, program: e.program || '' });
        }
      });
    }

    // 分组 + 去重：同名 >1 不同代码 的保留
    const finalize = (itemList) => {
      const groups = {};
      itemList.forEach(item => {
        if (!groups[item.name]) groups[item.name] = [];
        groups[item.name].push(item);
      });
      const map = {};
      for (const [name, list] of Object.entries(groups)) {
        // 去重（同一课程代码可能出现多次）
        const seen = new Set();
        const deduped = list.filter(i => !seen.has(i.courseId) && seen.add(i.courseId));
        if (deduped.length > 1) {
          deduped.sort((a, b) => a.courseId.localeCompare(b.courseId));
          map[name] = deduped;
        }
      }
      return map;
    };

    sameNameMap = finalize(items);

    // 兜底：仅当课程树为空（未加载/无数据）时才请求 /api/courses/，
    // 正常情况树遍历已覆盖全部课程，省去每次启动的冗余拉取（P3.6）
    if (items.length === 0) {
      try {
        const coursesUrl = typeof appendPeekEduParam === 'function' ? appendPeekEduParam('/api/courses/') : '/api/courses/';
        const courses = await api(coursesUrl);
        courses.forEach(c => {
          if (!items.some(i => i.courseId === c.code)) {
            items.push({
              name: c.name, courseId: c.code,
              type: c.course_type === 'general' ? '通识课' : '专业课',
              program: c.college || '',
            });
          }
        });
        sameNameMap = finalize(items);
      } catch(e) { /* ignore */ }
    }
  }

  function getNode(path) {
    if (!path.length || !courseTree) return null;
    let node = courseTree[path[0]];
    if (!node) return null;
    for (let i = 1; i < path.length; i++) {
      if (!node.children) return null;
      node = node.children.find(c => c.name === path[i]);
      if (!node) return null;
    }
    return node;
  }

  function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;').replace(/`/g,'&#96;'); }

  // ── Navigation ──
  function navTo(depth) { _directCourse = null; expPath = expPath.slice(0, depth); pushViewState('explorer', { expPath: [...expPath] }); renderExplorer(); window.scrollTo({ top: 0 }); }
  function navIn(name) {
    _directCourse = null;
    const node = getNode(expPath);
    if (!node || !node.children) return;
    const child = node.children.find(c => c.name === name);
    if (!child) return;
    expPath.push(name);
    // 自动跳过单文件夹中间层（专业选修课→专业方向课 → 直接显示方向课的内容）
    let skipNode = child;
    while (skipNode.children && skipNode.children.length === 1 && skipNode.children[0].children) {
      skipNode = skipNode.children[0];
      expPath.push(skipNode.name);
    }
    pushViewState('explorer', { expPath: [...expPath] });
    renderExplorer();
    window.scrollTo({ top: 0 });
  }

  // ── 共享面包屑渲染（renderBC / 文件详情统一使用）──
  // 窄屏（≤640px，见 base.css）自动把中间层级折叠为「⋯」：移动端返回主要靠手势，
  // 面包屑只承担「首页 / ⋯ / 末项」定位；点按 ⋯ 可临时展开完整路径。
  // options.tailStatic：在路径之后追加的静态末项（如「文件详情」），路径整体按中间项折叠。
  function _renderBreadcrumb(el, path, options) {
    el.innerHTML = '';
    el.classList.remove('bc-expanded');
    var homeLink = document.createElement('a');
    homeLink.textContent = '首页';
    homeLink.onclick = function(e) { e.preventDefault(); (options && options.homeOnClick || showHome)(); };
    el.appendChild(homeLink);
    var hasTail = !!(options && options.tailStatic);
    // 中间项 = 除末项外的全部层级（tailStatic 时末项是课程，同样保持可见），
    // 「⋯」插在最后一个中间项之后；窄屏折叠成「首页 / ⋯ / 末项(/ 文件详情)」。
    var lastMid = path.length - 2; // 路径内最后一个中间项下标（-1 = 无中间项）
    var ellipsis = null;
    if (lastMid >= 0) {
      ellipsis = document.createElement('button');
      ellipsis.type = 'button';
      ellipsis.className = 'bc-ellipsis';
      ellipsis.textContent = '⋯';
      ellipsis.title = '显示完整路径';
      ellipsis.setAttribute('aria-label', '显示完整路径');
      ellipsis.onclick = function() { el.classList.add('bc-expanded'); };
    }
    for (var i = 0; i < path.length; i++) {
      var isLast = (i === path.length - 1);
      var isMid = !isLast;
      var sep = document.createElement('span');
      sep.className = 'bc-sep' + (isMid && i > 0 ? ' bc-mid' : '');
      sep.textContent = ' / ';
      el.appendChild(sep);
      var crumb = null;
      if (isLast && !hasTail && options && options.lastStatic) {
        var cur = document.createElement('span');
        cur.className = 'bc-current';
        cur.textContent = (i === 0 && typeof displayCategoryLabel === 'function')
          ? displayCategoryLabel(options.lastStatic)
          : options.lastStatic;
        el.appendChild(cur);
      } else if (options && options.onNavigate) {
        var crumbLabel = (i === 0 && typeof displayCategoryLabel === 'function')
          ? displayCategoryLabel(path[i])
          : path[i];
        (function(text, depth, mid) {
          var link = document.createElement('a');
          link.textContent = text;
          if (mid) link.classList.add('bc-mid');
          link.onclick = function(e) { e.preventDefault(); options.onNavigate(depth); };
          crumb = link;
        })(crumbLabel, i + 1, isMid);
      }
      if (crumb) el.appendChild(crumb);
      if (isMid && i === lastMid && ellipsis) el.appendChild(ellipsis);
    }
    if (hasTail && options) {
      var tailSep = document.createElement('span');
      tailSep.className = 'bc-sep'; tailSep.textContent = ' / ';
      el.appendChild(tailSep);
      var tailCur = document.createElement('span');
      tailCur.className = 'bc-current'; tailCur.textContent = options.tailStatic;
      el.appendChild(tailCur);
    }
  }

  // ── 资料区切换条：课程范围 + 浏览方式 ──
  function openPlazaFromExplorer(skipPreference) {
    var range = expPath[0] === '专业课' ? '专业课' : '通识课';
    saveScopePosition('directory', range, { path: expPath.slice() });
    if (!skipPreference && typeof setAppearance === 'function') setAppearance('material_browse_mode', 'plaza');
    var node = getNode(expPath);
    var options = node && node.id ? { categoryId: node.id, courseType: range, resetFilters: true } : { courseType: range, resetFilters: true };
    var enter = function () {
      if (window.BnuPlaza && typeof window.BnuPlaza.show === 'function') {
        window.BnuPlaza.show(options);
      }
    };
    if (typeof ensureFeature === 'function') ensureFeature('plaza').then(enter, enter);
    else enter();
  }

  function renderPlazaModeLink(actionGroup, before) {
    var link = document.createElement('button');
    link.type = 'button';
    link.className = 'explorer-plaza-link browse-mode-link';
    link.innerHTML = iconSvg('layers') + '<span>资料广场</span>';
    link.setAttribute('aria-label', '切换到资料广场');
    link.onclick = function (event) {
      event.stopPropagation();
      openPlazaFromExplorer();
    };
    if (before && before.parentNode === actionGroup) actionGroup.insertBefore(link, before);
    else actionGroup.appendChild(link);
    actionGroup.hidden = false;
    return link;
  }

  function renderEduPeekBars() {
    var topHost = document.getElementById('explorerEduPeekTop');
    var bottomHost = document.getElementById('explorerEduPeekBottom');
    var node = (expPath && expPath.length) ? getNode(expPath) : null;
    var isCourseLeaf = !!(typeof _directCourse !== 'undefined' && _directCourse) ||
      !!(node && node.courseId && node.courseId.indexOf('*') === -1 && !(node.children && node.children.length));
    if (topHost) topHost.innerHTML = typeof eduPeekTopBarHtml === 'function' ? eduPeekTopBarHtml('explorer') : '';
    if (bottomHost) bottomHost.innerHTML = (!isCourseLeaf && typeof eduPeekBarHtml === 'function') ? eduPeekBarHtml('explorer') : '';
  }

  window.addEventListener('bnuauthchange', function () {
    var explorer = document.getElementById('explorerView');
    if (explorer && explorer.classList.contains('active')) renderEduPeekBars();
  });

  // ── Breadcrumb ──
  function renderBC() {
    renderCourseNav();
    renderEduPeekBars();
    const el = document.getElementById('breadcrumb');
    _renderBreadcrumb(el, expPath, {
      onNavigate: function(depth) { navTo(depth); },
      lastStatic: expPath.length ? expPath[expPath.length - 1] : ''
    });
    // 根目录名称已经由面包屑表达；头部只保留紧凑的操作组，避免标题、切换器和新建按钮互相挤压。
    const topRow = el.closest('.explorer-top-row') || el.parentElement;
    const compactHeading = document.getElementById('explorerCompactHeading');
    if (compactHeading) {
      compactHeading.hidden = true;
      compactHeading.innerHTML = '';
    }
    topRow.classList.remove('has-compact-heading');
    const actionGroup = document.getElementById('explorerTopActions') || topRow;
    const courseNavHost = document.getElementById('courseNavBar');
    if (actionGroup && courseNavHost) actionGroup.hidden = !courseNavHost.childElementCount;
    const oldBtn = actionGroup.querySelector(':scope > .mgmt-new-btn');
    if (oldBtn) oldBtn.remove();
    const oldNewCourseBtn = actionGroup.querySelector(':scope > .explorer-newcourse-btn');
    if (oldNewCourseBtn) oldNewCourseBtn.remove();
    const oldPlazaLink = actionGroup.querySelector(':scope > .explorer-plaza-link');
    if (oldPlazaLink) oldPlazaLink.remove();
    topRow.classList.remove('has-mgmt-new');
    var isDirectCourse = !!(_directCourse && expPath.length >= 2 && expPath[expPath.length - 1] === _directCourse.name);
    if (isDirectCourse) {
      actionGroup.hidden = !courseNavHost || !courseNavHost.childElementCount;
    } else {
      const node = getNode(expPath);
      if (node && node.courseId) {
        // 课程节点（资料列表视图）不提供：已归属具体课程，此处不再引导新建或申请建课。
        renderPlazaModeLink(actionGroup);
      } else if (isMgmtActive() && (!currentUser || _userInScope(expPath))) {
        const newBtn = document.createElement('button');
        newBtn.className = 'mgmt-new-btn';
        // 管理创建入口：文件夹图标 + 「＋ 新建」，与普通用户的「新建课程」申请入口
        // 靠图标、文案和管理操作组分隔表达区别（不靠颜色/悬停提示）。
        newBtn.innerHTML = iconSvg('folder') + '<span>＋ 新建</span>';
        newBtn.setAttribute('aria-label', '管理模式：在当前目录新建节点或文件夹');
        newBtn.onclick = function(e) { e.stopPropagation(); showNewFolderDialog(node && node.id); };
        actionGroup.appendChild(newBtn);
        actionGroup.hidden = false;
        topRow.classList.add('has-mgmt-new');
        renderPlazaModeLink(actionGroup, newBtn);
      } else {
        // 普通浏览模式，或管理模式下浏览管辖范围外目录：提供「新建课程」申请入口
        // （申请页内自选归属位置）；未登录由 openNewCourseEntry 引导登录。
        const newCourseBtn = document.createElement('button');
        newCourseBtn.className = 'explorer-newcourse-btn';
        newCourseBtn.innerHTML = iconSvg('document') + '<span>新建课程</span>';
        newCourseBtn.setAttribute('aria-label', '新建课程（提交课程申请）');
        newCourseBtn.onclick = function(e) { e.stopPropagation(); openNewCourseEntry(); };
        actionGroup.appendChild(newCourseBtn);
        actionGroup.hidden = false;
        renderPlazaModeLink(actionGroup, newCourseBtn);
      }
    }
  }

  function renderCourseNav() {
    var host = document.getElementById('courseNavBar');
    if (!host) return;
    var root = expPath[0] === '专业课' ? '专业课' : '通识课';
    if (expPath.length > 1) {
      host.innerHTML = '';
      return;
    }
    var generalLabel = typeof displayCategoryLabel === 'function' ? displayCategoryLabel('通识课') : '通识课';
    host.innerHTML = '<div class="course-root-tabs" role="tablist" aria-label="课程类型">' +
      '<button type="button" role="tab" data-course-root="通识课" aria-selected="' + (root === '通识课') + '" class="course-root-tab' + (root === '通识课' ? ' is-active' : '') + '">' + esc(generalLabel) + '</button>' +
      '<button type="button" role="tab" data-course-root="专业课" aria-selected="' + (root === '专业课') + '" class="course-root-tab' + (root === '专业课' ? ' is-active' : '') + '">专业课</button>' +
    '</div>';
    host.querySelectorAll('[data-course-root]').forEach(function (button) {
      button.addEventListener('click', function () {
        var root = button.getAttribute('data-course-root');
        if (typeof navigateDirectoryToRange === 'function') navigateDirectoryToRange(root);
        else if (typeof showExplorer === 'function') showExplorer(root);
      });
    });
  }

  function openCourseSwitchPanel() {
    if (!courseTree) return;
    var old = document.querySelector('.course-switch-overlay');
    if (old) closeCourseSwitchPanel();
    var overlay = document.createElement('div');
    overlay.className = 'course-switch-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', '切换课程分类');
    var activeRoot = expPath[0] === '专业课' ? '专业课' : '通识课';
    function renderPanel(root) {
      var node = courseTree[root] || {};
      var children = (node.children || []).filter(function (item) { return !item.divider; });
      var displayRoot = typeof displayCategoryLabel === 'function' ? displayCategoryLabel(root) : root;
      overlay.querySelector('.course-switch-dialog').innerHTML =
        '<div class="course-switch-head"><div><span class="appearance-kicker">课程目录</span><h3>切换分类</h3></div><button type="button" class="course-switch-close" aria-label="关闭" onclick="closeCourseSwitchPanel()">✕</button></div>' +
        '<div class="course-switch-tabs" role="tablist" aria-label="课程类型">' +
          ['通识课', '专业课'].map(function (item) {
            var itemLabel = typeof displayCategoryLabel === 'function' ? displayCategoryLabel(item) : item;
            return '<button type="button" role="tab" class="course-switch-tab' + (item === root ? ' is-active' : '') + '" aria-selected="' + (item === root ? 'true' : 'false') + '" data-switch-root="' + item + '">' + esc(itemLabel) + '</button>';
          }).join('') +
        '</div>' +
        '<p class="course-switch-current">选择一个目录后才会离开当前页面；也可以直接查看全部' + esc(displayRoot) + '。</p>' +
        '<section class="course-switch-section"><h4>' + esc(displayRoot) + '</h4><div class="course-switch-grid">' +
          children.map(function (item) { return '<button type="button" data-root="' + esc(root) + '" data-category="' + esc(item.name) + '">' + esc(item.name) + '</button>'; }).join('') +
        '</div></section>' +
        '<button type="button" class="course-switch-all" data-root="' + esc(root) + '" data-category="">查看全部' + esc(displayRoot) + '</button>';
      overlay.querySelectorAll('[data-switch-root]').forEach(function (button) {
        button.addEventListener('click', function () { activeRoot = button.getAttribute('data-switch-root'); renderPanel(activeRoot); });
      });
    }
    overlay.innerHTML = '<div class="course-switch-dialog"></div>';
    renderPanel(activeRoot);
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) closeCourseSwitchPanel();
      var button = event.target.closest('button[data-root]');
      if (!button) return;
      var targetRoot = button.getAttribute('data-root');
      var targetCategory = button.getAttribute('data-category');
      _directCourse = null;
      expPath = targetCategory ? [targetRoot, targetCategory] : [targetRoot];
      pushViewState('explorer', { expPath: expPath.slice() });
      switchView('explorer');
      updateSidebar('allCourses');
      closeCourseSwitchPanel();
      renderExplorer();
    });
    document.body.appendChild(overlay);
    var anchor = document.querySelector('[data-course-switch]');
    if (anchor) {
      var rect = anchor.getBoundingClientRect();
      overlay.style.setProperty('--switch-top', Math.round(rect.bottom + 8) + 'px');
      overlay.style.setProperty('--switch-left', Math.round(rect.left) + 'px');
    }
    lockScroll();
    if (typeof _pushModalHistory === 'function') _pushModalHistory(overlay);
    var closeButton = overlay.querySelector('.course-switch-close');
    if (closeButton) closeButton.focus();
  }

  function closeCourseSwitchPanel() {
    var overlay = document.querySelector('.course-switch-overlay');
    if (overlay) {
      overlay.remove();
      unlockScroll();
      if (typeof _popModalHistory === 'function') _popModalHistory(overlay);
    }
  }

  function _nodeInScope(item, rootCategory, isCollegeLevel) {
    // 检查单个课程树节点是否在用户管辖范围内
    // isCollegeLevel：当前渲染的是「专业课」一级目录（学院节点）时由 renderGrid/renderList 传入 true
    if (!currentUser || !item) return false;
    if (currentUser.role === 'super_admin') return true;
    if (currentUser.role === 'user') return false;

    var moderatedSections = currentUser.moderated_sections || [];

    if (currentUser.role === 'moderator') {
      // 通识课：有 can_moderate_general 权限即可
      if (rootCategory === '通识课') return !!currentUser.can_moderate_general;
      var managedMajors = currentUser.managed_majors || [];
      // 专业课一级目录（学院节点）：版主无权编辑——统一「版主可管辖学院下全部内容但不含学院节点本身」
      if (isCollegeLevel && item.collegeId && managedMajors.indexOf(item.collegeId) !== -1) {
        return false;
      }
      // 专业课：检查 collegeId 是否在 managed_majors
      if (item.collegeId && managedMajors.indexOf(item.collegeId) !== -1) return true;
      // 检查 category id 是否在 moderated_sections
      if (item.id && moderatedSections.indexOf(item.id) !== -1) return true;
      return false;
    }

    if (currentUser.role === 'sub_moderator') {
      if (!moderatedSections.length) return false;
      // 小版主：只检查 category id
      if (item.id && moderatedSections.indexOf(item.id) !== -1) return true;
      return false;
    }

    return false;
  }

  function _userInScope(path) {
    // 检查当前导航路径是否在用户管辖范围内
    if (!currentUser) return false;
    if (currentUser.role === 'super_admin') return true;
    if (currentUser.role === 'user') return false;
    if (!path || !path.length) return false;

    var rootCategory = path[0];
    var managedMajors = currentUser.managed_majors || [];
    var moderatedSections = currentUser.moderated_sections || [];
    var depth = path.length;

    // 逐层遍历路径上的节点
    for (var i = 0; i < depth; i++) {
      var partPath = path.slice(0, i + 1);
      var node = getNode(partPath);
      if (!node) continue;

      if (currentUser.role === 'moderator') {
        // 通识课
        if (rootCategory === '通识课') {
          if (currentUser.can_moderate_general) return true;
        }
        // 专业课根节点（i===0）：collegeId 是从子节点向上传播的，不代表管辖范围。
        // 版主对「专业课」根本身永远无编辑权（后端同样只放行 super_admin），
        // 必须跳过，否则根节点的传播 collegeId 一旦命中管辖学院，会让整棵专业课树
        // （含所有学院卡片）都被判定在管辖内。
        if (rootCategory === '专业课' && i === 0) {
          if (node.id && moderatedSections.indexOf(node.id) !== -1) return true;
          continue;
        }
        // managed_majors：版主可管辖学院下全部内容。路径处于学院一级节点那一行时
        // 也视为在管辖内 → 面包屑「＋ 新建」可见，可在学院下新建专业文件夹。
        // （学院卡片本身的编辑仍由 _nodeInScope 的 isCollegeLevel 拦截，不受影响）
        if (node.collegeId && managedMajors.indexOf(node.collegeId) !== -1) {
          return true;
        }
        // moderated_sections
        if (node.id && moderatedSections.indexOf(node.id) !== -1) return true;
      }

      if (currentUser.role === 'sub_moderator') {
        if (!moderatedSections.length) return false;
        if (node.id && moderatedSections.indexOf(node.id) !== -1) return true;
      }
    }
    return false;
  }

  // ── 跳过单节点后的有效子节点数 ──
  function getEffectiveChildCount(node) {
    if (!node || !node.children) return 0;
    // 递归跳过只有一个子节点的中间层
    while (node.children.length === 1 && node.children[0].children) {
      node = node.children[0];
    }
    return node.children.length;
  }

  // ── Renderers ──
