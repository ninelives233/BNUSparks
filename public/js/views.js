  function renderEmpty(course) {
    document.getElementById('explorerContent').innerHTML =
      '<div class="empty-state"><div class="es-icon"><span class="gi gi-empty"></span></div><div class="es-text">「' + esc(course.name) + '」暂无资料</div><div class="es-sub">可能是课程尚未开始，或资料正在征集中</div></div>';
  }

  function renderExplorer() {
    // 课程树和 explorer 渲染器按需加载，避免公共页面首屏被 751KB 树数据及非核心代码阻塞。
    if (!courseTree || typeof renderGrid !== 'function' || typeof renderList !== 'function' || typeof renderFiles !== 'function') {
      var loading = document.getElementById('explorerContent');
      if (loading) loading.innerHTML = '<div class="empty-state compact">课程目录加载中…</div>';
      var ready = typeof ensureFeature === 'function' ? ensureFeature('explorer') : Promise.resolve();
      ready.then(function() { return loadCourseTree(); }).then(function() {
        var explorer = document.getElementById('explorerView');
        if (explorer && explorer.classList.contains('active')) renderExplorer();
      }).catch(function() {
        if (loading) loading.innerHTML = '<div class="empty-state compact">课程模块加载失败，请刷新重试。</div>';
      });
      return;
    }
    // 课程树之外的直达课程（如跨培养层次课程）跳过单子节点自动跳转与目录记忆
    if (typeof _directCourse !== 'undefined' && _directCourse &&
        expPath.length >= 2 && expPath[expPath.length - 1] === _directCourse.name) {
      renderBC();
      renderFiles({ courseId: _directCourse.code, name: _directCourse.name });
      return;
    }
    // 自动跳过单文件夹中间层（防止恢复历史路径时落到中间节点）
    const origLen = expPath.length;
    while (true) {
      const node = getNode(expPath);
      if (!node || !node.children || node.children.length !== 1) break;
      const child = node.children[0];
      if (!child.children) break; // 叶子课程，不跳过
      expPath.push(child.name);
    }
    if (expPath.length !== origLen) {
      pushViewState('explorer', { expPath: [...expPath] }, true);
    }
    var range = expPath[0] === '专业课' ? '专业课' : '通识课';
    setLastCourseRange(range);
    saveScopePosition('directory', range, { path: expPath.slice() });

    renderBC();
    const node = getNode(expPath);
    if (!node) return;
    if (node.children) {
      if (expPath.length <= 1) renderGrid(node.children);
      else renderList(node.children);
    } else {
      renderFiles(node);
    }
  }

  // ── View Switching ──
  function switchView(name, skipScroll) {
    document.querySelectorAll('.view-section').forEach(el => {
      el.style.display = '';
      var entering = el.id === name + 'View';
      var wasActive = el.classList.contains('active');
      el.classList.toggle('active', entering);
      // 前进导航新激活的视图播 8px 上移淡入；滚动恢复/前进后退（skipScroll）不播
      if (entering && !wasActive && !skipScroll && typeof armViewEnter === 'function') armViewEnter(el);
    });
    if (!skipScroll) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    // Iter 7: Footer 仅在首页显示
    _updateFooterVisibility(name);
    // v324：教程首次展示调度等模块需要感知视图切换（有界事件，不轮询）
    document.dispatchEvent(new CustomEvent('bnuviewchange', { detail: { view: name } }));
    if (window.BnuMonitoring && typeof window.BnuMonitoring.track === 'function') {
      window.BnuMonitoring.track('view.open', { view_name: name });
    }
  }

  function updateSidebar(viewName) {
    var activeView = (viewName === 'general' || viewName === 'major' || viewName === 'explorer' || viewName === 'plaza') ? 'allCourses' : viewName;
    // 资源排行榜没有独立桌面入口，沿用“首页”侧栏；移动端则归入“其他”。
    if (viewName === 'rankings' || viewName === 'recentAll' || viewName === 'recommendations') activeView = 'home';
    document.querySelectorAll('.side-nav a').forEach(a => a.classList.remove('active'));
    const link = document.querySelector('.side-nav a[data-view="' + activeView + '"]');
    if (link) link.classList.add('active');
    if (typeof updateMobileBottomNav === 'function') updateMobileBottomNav(viewName);
  }

  function updateMobileBottomNav(viewName) {
    var activeView = viewName === 'general' || viewName === 'major' || viewName === 'explorer' || viewName === 'plaza' ? 'allCourses' : viewName;
    // 底栏的“我的课程”只承担个人课程/课表；其他个人页、排行、关于和管理入口从“其他”进入。
    if (viewName === 'admin') activeView = 'other';
    if (['profile', 'myuploads', 'mydownloads', 'myfavorites', 'notif', 'notifications',
      'leaderboard', 'rankings', 'recentAll', 'about', 'tutorial', 'announcements', 'broad', 'userPublic']
      .indexOf(viewName) !== -1) activeView = 'other';
    if (viewName === 'recommendations') activeView = 'home';
    document.querySelectorAll('#mobileBottomNav [data-mobile-view]').forEach(function (button) {
      var active = button.getAttribute('data-mobile-view') === activeView;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    var admin = document.getElementById('mobileOtherAdmin');
    if (admin) admin.style.display = currentUser && currentUser.role !== 'user' && !isCivilianModeForNav() ? '' : 'none';
  }

  function isCivilianModeForNav() {
    return localStorage.getItem('bnusparks_civilian') === '1';
  }

  function mobileNavTo(view) {
    var activeButton = document.querySelector('#mobileBottomNav button.is-active');
    if (activeButton && activeButton.getAttribute('data-mobile-view') === view) return;
    if (view === 'home') return showHome();
    if (view === 'allCourses') return showAllCourses();
    if (view === 'timetable') {
      if (!currentUser) return showLoginModal();
      return ttNavTimetable();
    }
    if (view === 'profile') {
      if (!currentUser) return showLoginModal();
      return showProfile();
    }
    if (view === 'qa') return showQa();
    if (view === 'leaderboard') return showLeaderboard();
    if (view === 'about') return showAbout('introduction');
    if (view === 'admin') return showAdminPanel();
    if (view === 'tutorial') return showTutorial();
    if (view === 'other') return showOther();
  }

  // 移动端「其他」聚合页：独立视图（v181 起替代底部弹层）
  function showOther() {
    pushViewState('other', {});
    switchView('other');
    updateSidebar('other');
  }

  // ── About Content Data (易编辑) ──
  const aboutContent = {
    introduction: {
      title: '平台介绍',
      sections: [
        { icon: 'book', heading: '我们的使命', text: '致力于贯彻开源精神，抹平信息差，让每一位北师大同学都能免费获取优质学习资源。' },
        { icon: 'alert', heading: '免责声明', text: '木铎星火由学生自发创建和维护，与北京师范大学及其任何官方机构无关，也不代表学校立场。本站内容主要由用户贡献，仅供学习交流参考。' },
        { icon: 'book', heading: '平台内容', text: '课程笔记、复习资料、考试真题、学术论文、软件教程等一切对学习有帮助的资源。' },
        { icon: 'handshake', heading: '贡献方式', text: '任何同学都可以上传资料。我们鼓励每人都贡献一份自己的力量——星星之火，可以燎原！觉得网站有帮助的话，也欢迎 <a href="/static/donate-qr.png?v=1" target="_blank" rel="noopener">资助我们</a>（微信扫码，点击二维码可查看大图）。<a class="qr-thumb-link" href="/static/donate-qr.png?v=1" target="_blank" rel="noopener"><img class="qr-thumb" src="/static/donate-qr.png?v=1" width="112" height="112" alt="赞赏码，点击查看大图"></a>' },
      ]
    },
    help: {
      title: '使用帮助',
      sections: [
        { icon: 'book', heading: '浏览资料', text: '在「课程目录」按通识或专业逐层浏览，也可切换「资料广场」查看目录范围内的资料卡片。' },
        { icon: 'search', heading: '搜索功能', text: '在顶栏搜索框输入课程名、课程代码、资料标题、任课教师或资料描述，按回车进入独立搜索结果页（/search）。结果页可切换「全部 / 课程 / 资料 / 问答」类型，分类列表支持筛选、排序和翻页；点击课程进入课程目录，点击资料直接打开详情，问答命中可定位到具体回答。' },
        { icon: 'upload', heading: '上传资料', text: '登录后在课程页点击「上传资料」，或从首页「上传文件」进入独立上传工作区。' },
      ]
    },
    contact: {
      title: '联系我们',
      sections: [
        { icon: 'mail', heading: '邮箱', text: 'bnusparks@163.com — 欢迎投稿、建议与合作。' },
        { icon: 'code', heading: 'GitHub', text: '在 <a href="https://github.com/ninelives233/BNUSparks" target="_blank">github.com/ninelives233/BNUSparks</a> 提交 Issue 或 PR。' },
        { icon: 'users', heading: '用户交流群', text: '微信扫码加入 BNUSparks-preview 群聊，和同学、维护者直接交流。<span data-group-qr-slot></span>' },
        { icon: 'edit', heading: '用户反馈', text: '<a href="https://wj.qq.com/s2/27532661/uiui/" target="_blank" rel="noopener">填写反馈问卷 →</a> 任何问题或建议都会被认真看到；也欢迎通过邮箱或 GitHub 告诉我们。' },
      ]
    },
    agreement: {
      title: '用户协议',
      sections: [
        { icon: 'document', heading: '适用范围', text: '本站是学生或个人自发维护的学习交流平台，与北京师范大学及其官方机构无关。访问、注册或使用本站，即表示用户同意遵守用户协议与隐私政策。' },
        { icon: 'book', heading: '资料与问答', text: '用户应只上传有权分享或依法可以使用的内容，不得发布侵权、违法、泄露他人个人信息或危害网络安全的内容。资料仅供学习交流参考。' },
        { icon: 'link', heading: '查看完整文本', text: '<a href="/static/legal/user-agreement.html?v=291" target="_blank" rel="noopener">在新页面阅读完整《用户协议》 →</a>' },
      ]
    },
    privacy: {
      title: '隐私政策',
      sections: [
        { icon: 'lock', heading: '收集范围', text: '本站只处理提供服务所需的校园邮箱、昵称、身份标签、资料/问答内容、下载与预览记录、收藏、课表数据，以及根据 IP 地址判断的所在地区信息。' },
        { icon: 'shield', heading: '谁能看到', text: '公开发布的资料、问答和个人主页信息可能被其他用户看到；课表默认仅用户本人可见，但授权总管理员可能为运维、安全或服务治理目的只读查看。本站使用网易 163 SMTP 发送验证和找回密码邮件。' },
        { icon: 'trash', heading: '行使权利', text: '用户可以修改个人资料、关闭身份公开、清除课表、删除有权限删除的内容，或通过 <a href="mailto:bnusparks@163.com">bnusparks@163.com</a> 申请查阅、更正、删除、注销账号等。' },
        { icon: 'book', heading: '查看完整文本', text: '<a href="/static/legal/privacy-policy.html?v=291" target="_blank" rel="noopener">在新页面阅读完整《隐私政策》 →</a>' },
      ]
    }
  };

  function renderAboutContent(sectionKey) {
    const data = aboutContent[sectionKey] || aboutContent.introduction;
    const container = document.getElementById('aboutSectionContent');
    container.innerHTML = '<header class="about-folio"><p>BNU SPARKS / 阅读栏目</p><h2>' + esc(data.title) + '</h2></header>' +
      '<div class="about-reading">' + data.sections.map((s, i) =>
        '<section class="about-section"><h3><span aria-hidden="true">' + String(i + 1).padStart(2, '0') + '</span>' + esc(s.heading) + '</h3><p>' + s.text + '</p></section>'
      ).join('') + '</div>';
    if (sectionKey === 'contact') hydrateGroupQr(container);
    // Update tabs
    document.querySelectorAll('.about-tab').forEach(function(t) {
      t.classList.remove('active');
      t.setAttribute('aria-selected', 'false');
    });
    const tab = document.querySelector('.about-tab[onclick*="' + sectionKey + '"]');
    if (tab) {
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
    }
  }

  // 群二维码由总管理员在后台动态更换，有效期与版本化地址来自 /api/group-qr/。
  function hydrateGroupQr(container) {
    var slot = container.querySelector('[data-group-qr-slot]');
    if (!slot) return;
    api('/api/group-qr/').catch(function () { return null; }).then(function (qr) {
      if (!slot.isConnected) return;
      if (qr && qr.available && qr.image_url) {
        slot.innerHTML = '群二维码 ' + esc(qr.expires_label || '') + '前有效，过期后请通过邮箱或 GitHub 索取新码。点击二维码可查看大图。<a class="qr-thumb-link" href="' + esc(qr.image_url) + '" target="_blank" rel="noopener"><img class="qr-thumb" src="' + esc(qr.image_url) + '" width="112" height="112" alt="用户交流群二维码，点击查看大图"></a>';
        var img = slot.querySelector('.qr-thumb');
        if (img) {
          img.addEventListener('error', function () {
            if (slot.isConnected) slot.textContent = '群二维码正在更新，请通过邮箱或 GitHub 索取新码。';
          }, { once: true });
        }
      } else {
        slot.textContent = '群二维码正在更新，请通过邮箱或 GitHub 索取新码。';
      }
    });
  }

  function showAbout(section) {
    pushViewState('about', { aboutSection: section || 'introduction' });
    switchView('about');
    updateSidebar('about');
    renderAboutContent(section || 'introduction');
  }

  // ── Static Pages Content Data (易编辑) ──
  const staticPages = {
    tutorial: {
  "title": "使用教程",
  "sections": [
    {
      "id": "account",
      "icon": "user",
      "heading": "注册与登录",
      "badge": "开始使用",
      "summary": "使用北师大校园邮箱注册，验证后登录。",
      "text": "未登录可以浏览课程、搜索和查看公告及排行榜；下载、上传、收藏、我的课程和问答需要登录。登录可使用完整邮箱或学号，勾选「记住我」延长会话；浏览器标签页的登录状态相互隔离。",
      "diagram": [
        "校园邮箱注册",
        "输入邮件验证码",
        "登录并完善身份"
      ],
      "steps": [
        "使用 @bnu.edu.cn 或 @mail.bnu.edu.cn 邮箱注册，默认后缀为 @mail.bnu.edu.cn。",
        "输入邮件中的 6 位验证码：有效期 30 分钟，重发间隔 60 秒，错误最多 5 次后需重新获取。",
        "忘记密码时使用邮件重置链接，链接有效 30 分钟；修改或重置密码会使旧令牌失效，需重新登录。"
      ],
      "scenarios": [
        [
          "珠海校区",
          "选择珠海学院时会提示珠海站 zh.bnusparks.cn 仍在建设中。"
        ]
      ],
      "tips": [
        "不要向他人透露邮箱验证码或重置链接。"
      ],
      "tutorialRef": ["account", "account-register"],
      "actionRef": "register"
    },
    {
      "id": "search",
      "icon": "search",
      "heading": "搜索",
      "badge": "查找",
      "summary": "从顶部搜索框进入独立搜索结果页。",
      "text": "输入课程名、课程代码、资料标题、教师或描述，按 Enter 打开 /search。通识课程代码可用 GEN 开头的代码搜索；进入问答区后搜索框自动切换为问答搜索。",
      "steps": [
        "在「全部 / 课程 / 资料 / 问答」标签之间切换。",
        "按结果类型筛选、排序和翻页；打开详情后返回时恢复搜索位置。"
      ],
      "tutorialRef": [
        "find",
        "find-search"
      ],
      "actionRef": "browse-courses"
    },
    {
      "id": "browse",
      "icon": "folder",
      "heading": "浏览课程与资料",
      "badge": "目录与广场",
      "summary": "在课程目录和资料广场之间随时切换。",
      "text": "课程目录按身份筛选本科、硕士研究生或博士研究生课程树。通识课沿「通识分类 → 课程 → 资料」浏览；专业课沿「学院 → 专业/方向 → 课程 → 资料」浏览。只有一个子项的中间层会自动跳过，本人学院优先排列。",
      "diagram": [
        "通识分类 / 学院",
        "课程或专业方向",
        "课程资料"
      ],
      "scenarios": [
        [
          "硕士·博士",
          "底栏「去看看本科板块」可临时进入本科视角，不改变身份；可通过「返回硕士/博士板块」返回。没有正式代码的研究生课程显示「代码待补充」。"
        ],
        [
          "资料广场",
          "/plaza 在目录范围内浏览资料卡片，支持智能推荐、最新上传、下载最多和收藏最多排序，以及类型、格式、教师、收藏筛选；面包屑可切换同级或目录树。"
        ]
      ],
      "tips": [
        "课程列表支持类型筛选、上传日期/下载量/收藏量/教师排序及分页，置顶资料优先；存在未合并的同名课程时可用「同名课程」切换。",
        "外观设置可保存默认浏览方式。"
      ],
      "tutorialRef": [
        "find",
        "find-plaza"
      ],
      "actionRef": "plaza"
    },
    {
      "id": "download",
      "icon": "arrow-down",
      "heading": "预览、下载与校内加速",
      "badge": "获取资料",
      "summary": "先查看格式与额度，再下载所需资料。",
      "text": "预览与下载需要登录；已通过审核的资料可供其他用户使用，待审核资料仅上传者和有权限的审核人员可预览或下载。普通用户每天最多使用 15 个不同资料的下载额度，同一天重复访问同一资料不额外占用；管理员不限额。",
      "table": [
        [
          "格式",
          "预览方式"
        ],
        [
          "PDF",
          "电脑端裁剪预览最多 3 页，裁剪成功不占额度；手机显示「下载 PDF」。"
        ],
        [
          "图片、常见文本/代码",
          "支持预览；文本显示前 500 字符。"
        ],
        [
          "ZIP",
          "仅预览目录树。"
        ],
        [
          "PPT/PPTX 等",
          "不支持内嵌渲染，请下载查看。"
        ]
      ],
      "tips": [
        "图片和文本等完整文件预览会计入额度；PDF 裁剪失败时可能退回完整预览并计入额度。",
        "「批量下载」会分别下载所选文件。Edge 等浏览器可能拦截连续下载，可允许多文件下载、分批下载或使用 Chrome。",
        "公网主站保存上传内容并提供预览。北京校园网通过 HTTPS 下载已审核文件时会探测校内镜像；Chrome/Edge 若提示「访问本地网络设备」可允许以启用加速。校外、校园网未认证、拒绝权限或珠海等无节点校区会回退公网。"
      ],
      "tutorialRef": [
        "find",
        "find-preview"
      ],
      "actionRef": "browse-courses"
    },
    {
      "id": "timetable",
      "icon": "calendar",
      "heading": "我的课程与课表",
      "badge": "个人课表",
      "summary": "导入教务课表，在周视图与列表间切换。",
      "text": "登录后从侧栏或手机导航进入「我的课程」，也可设为默认打开页。教务导出文件在浏览器本地解析，解析后的数据同步到账号，默认仅本人可见。",
      "steps": [
        "导入课程明细表或星期网格格式；支持北京 HTML .xls 和珠海二进制 .xls，也兼容 WPS/Excel 重新保存的文件。",
        "北京本科标准课表按课程代码匹配平台：已关联课程可直达资料，未关联课程可发起建课申请。",
        "硕博用户和珠海 noLink 课表只展示课程、时间和地点，不关联课程目录。",
        "在「周课表」和「课程列表」间切换；可选 8 套配色，移动端可切换节次时间显示。手动添加不排时间的自学课只在列表显示。",
        "最多管理 8 份课表；「重新导入」更新当前课表，「导入为新课表」另建一份。"
      ],
      "tutorialRef": [
        "courses",
        "courses-import"
      ],
      "actionRef": "my-courses"
    },
    {
      "id": "upload",
      "icon": "upload",
      "heading": "上传与管理资料",
      "badge": "分享",
      "summary": "从独立上传工作区或课程页分享文件和文字。",
      "text": "首页「上传文件」或 /upload 打开独立上传工作区，可从导入课表、收藏课程快速填写课程和教师，使用学院与课程双栏查找或课程树定位；也可在课程页点击「上传资料」。",
      "steps": [
        "选择「上传文件」或「文字录入」。文件可多选并顺序上传，每个不超过 50 MB；图片会去除 EXIF，危险可执行文件会被拒绝。文字保存为 .txt。",
        "选择资料类型并填写任课教师；标题留空时使用文件名或文字前 20 字。占位代码课程可在上传时补充教务课程代码。",
        "普通用户上传进入审核；自动托管课程和有权限的管理员或审核人员上传通常可直接发布，具体以审核范围设置为准。"
      ],
      "scenarios": [
        [
          "我的上传",
          "头像菜单中查看「已发布 / 审核中 / 已驳回 / 已删除」；驳回后可查看原因并点击「↻ 重新上传」。"
        ],
        [
          "修改与恢复",
          "已发布资料的详情可由上传者直接修改标题、教师和简介；删除后有 48 小时恢复窗口。"
        ]
      ],
      "tutorialRef": [
        "share",
        "share-workspace"
      ],
      "actionRef": "upload-picker"
    },
    {
      "id": "new-course",
      "icon": "sparkle",
      "heading": "找不到课程？",
      "badge": "新建课程",
      "summary": "先核对现有课程，再提交新建课程申请。",
      "text": "选择「新建课程」：通识课填写名称、代码和通识分类；专业课选择学院、专业和课程归属层级。可以同时附上文件或文字。系统检查已有代码，避免重复或关联已有的跨目录课程；普通用户申请需要管理员审核。",
      "tutorialRef": [
        "share",
        "share-course"
      ],
      "actionRef": "new-course"
    },
    {
      "id": "personal",
      "icon": "star",
      "heading": "收藏、个人中心与外观",
      "badge": "个人设置",
      "summary": "管理收藏、个人资料和阅读偏好。",
      "text": "「我的收藏」分为课程、文件和帖子；「我的下载」记录正式下载。排行榜提供下载、收藏和用户贡献排行，可查看上传数、获得的下载和收藏。",
      "steps": [
        "个人中心可修改昵称（最多 50 字）、头像（JPG/JPEG/PNG/WebP，最多 2 MB，缩至最长边 200px）、简介（最多 200 字）、联系方式和密码。普通用户的公开主页不显示联系邮箱或登录邮箱；其他联系方式可能公开展示。",
        "身份标签包括培养层次、学院、专业，普通用户每天可修改一次；可分别设置「公开显示培养层次 / 学院 / 专业」。",
        "登录后从头像菜单「外观调整」进入，访客从顶栏「外观」进入：可选暖色、冷色、暗色或跟随系统；信息密度可选「松散 / 紧凑」，资料浏览可选「课程目录 / 资料广场」，移动端导航可选「底部导航 / 汉堡菜单」，默认打开「首页 / 我的课程」，课表文字可选「靠左 / 居中 / 靠右」。登录用户的外观设置同步账号，访客保存在本地。"
      ],
      "tutorialRef": [
        "account",
        "account-identity"
      ],
      "actionRef": "profile"
    },
    {
      "id": "qa",
      "icon": "comment",
      "heading": "问答与新生指南",
      "badge": "交流",
      "summary": "登录后进入问答；提问和回答受站点开放状态控制。",
      "text": "使用两级标签和关键词查找内容，可按默认、最新、热度排序；精选置顶最多 5 篇。支持收藏、点赞和查看编辑历史。普通用户能否提问和回答取决于站点开放开关。",
      "steps": [
        "提问填写标题（最多 100 字）、正文（最多 1000 字），并选择一级和二级标签。",
        "回答支持富文本和图片，最多 20000 字；编辑草稿自动保存在本地。",
        "普通用户提交后进入审核，被驳回可编辑并重新提交。开放时问题作者或问答管理员可采纳或取消采纳一个最佳回答。",
        "作者删除需填写不超过 500 字的理由；已有回答、点赞或收藏时会成为管理员删除申请。"
      ],
      "tutorialRef": [
        "qa",
        "qa-ask"
      ],
      "actionRef": "qa"
    },
    {
      "id": "contact",
      "icon": "bell",
      "heading": "通知、举报与联系",
      "badge": "保持联系",
      "summary": "在通知中心查看处理进度，用合适的渠道反馈。",
      "text": "通知中心包括审核结果、删除与恢复、举报处理、公告和问答互动；可以标记已读、删除、清空，并从通知跳转。手机可使用底栏或导航抽屉。",
      "steps": [
        "资料详情和问答中可举报：至少选择一个原因，选「其他原因」须填写说明；资料举报可选择「连带举报该用户」。",
        "普通用户每天最多举报 15 次，同一目标只能举报一次；一般反馈请不要使用举报。",
        "「关于 → 联系我们」展示动态微信交流群二维码和有效期；也可通过 bnusparks@163.com、GitHub（https://github.com/ninelives233/BNUSparks）Issues/PR 或反馈问卷（https://wj.qq.com/s2/27532661/uiui/）联系。"
      ],
      "tutorialRef": ["account", "account-notify"],
      "actionRef": "notif"
    }
  ]
},
    announcements: {
      title: '公告',
      sections: [
        { icon: 'megaphone', heading: '平台上线', text: 'BNU Sparks 现已正式上线！欢迎访问 bnu.icu，获取和分享学习资料。' },
        { icon: 'megaphone', heading: '招募贡献者', text: '我们正在招募平台维护者和内容贡献者。如果你对开源、教育资源开放感兴趣，欢迎通过邮箱联系我们。' },
        { icon: 'clipboard', heading: '后续规划', text: '平台将持续更新课程数据，逐步覆盖全校所有专业的培养方案课程。同时将开发更多实用功能，如个人收藏、资料评论等。' },
      ]
    },
    broad: {
      title: '关于大类招生',
      sections: [
        { heading: '', text: '大类招生一般在大一的第一期学期末分流，基本都能够满足第一志愿，而在此期间的课程安排需要参考所属学院发布的大类招生专用培养方案，并主要依靠意向专业的培养方案进行选课。比如说，如果你确定了自己要在社会科学实验班中分流到法学专业，那么直接参照法学的培养方案来进行选课和资料搜集是最方便的做法。' }
      ]
    }
  };

  // Shared manual renderer. Tutorial copy is data; insert all copy as text.
  window.BnuRenderTutorialGuide = function (container, options) {
    options = options || {};
    if (container._tgCleanup) container._tgCleanup();
    container.textContent = '';
    function node(tag, cls, value) {
      var el = document.createElement(tag);
      if (cls) el.className = cls;
      if (value != null) el.textContent = value;
      return el;
    }
    var shell = node('div', 'tg-shell');
    var toc = node('nav', 'tg-toc');
    toc.setAttribute('aria-label', '教程章节');
    toc.appendChild(node('div', 'tg-toc-title', '使用手册 · 目录'));
    var links = node('div', 'tg-toc-links');
    toc.appendChild(links);
    var main = node('div', 'tg-main');
    var intro = node('header', 'tg-intro');
    intro.appendChild(node('span', 'tg-eyebrow', 'BNU SPARKS / 使用手册'));
    var title = node('h2', 'tg-title', '从查找到分享');
    title.tabIndex = -1;
    intro.appendChild(title);
    intro.appendChild(node('p', '', '按章节查找操作、权限与校区差异。选择目录可直接跳转，带按钮的章节还可观看演示或进入功能。'));
    main.appendChild(intro);
    var cards = [], buttons = [];
    var scrollRoot = options.scrollRoot || window;
    var current = -1;
    function setActive(index) {
      if (index === current || index < 0) return;
      current = index;
      buttons.forEach(function (button, i) {
        button.classList.toggle('is-active', i === index);
        if (i === index) button.setAttribute('aria-current', 'location');
        else button.removeAttribute('aria-current');
      });
    }
    function jump(index) {
      var card = cards[index];
      var behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      var offset = window.matchMedia('(max-width: 768px)').matches ? toc.offsetHeight + 16 : 16;
      if (scrollRoot === window) window.scrollTo({ top: window.scrollY + card.getBoundingClientRect().top - offset, behavior: behavior });
      else scrollRoot.scrollTo({ top: scrollRoot.scrollTop + card.getBoundingClientRect().top - scrollRoot.getBoundingClientRect().top - offset, behavior: behavior });
      setActive(index);
    }
    staticPages.tutorial.sections.forEach(function (sec, index) {
      var button = node('button', 'tg-toc-link', String(index + 1).padStart(2, '0') + '  ' + sec.heading);
      button.type = 'button';
      button.addEventListener('click', function () { jump(index); });
      links.appendChild(button); buttons.push(button);
      var card = node('section', 'tg-card');
      card.id = 'tg-' + sec.id;
      var head = node('header', 'tg-card-head');
      var mark = node('span', 'tg-card-icon');
      // iconSvg accepts only names from the site's fixed icon allowlist.
      mark.innerHTML = iconSvg(sec.icon, 'tg-icon');
      head.appendChild(mark);
      var headText = node('div', 'tg-card-heading');
      headText.appendChild(node('span', 'tg-number', 'CHAPTER ' + String(index + 1).padStart(2, '0')));
      headText.appendChild(node('h3', '', sec.heading));
      head.appendChild(headText);
      head.appendChild(node('span', 'tg-badge', sec.badge));
      card.appendChild(head);
      card.appendChild(node('p', 'tg-summary', sec.summary));
      card.appendChild(node('p', 'tg-text', sec.text));
      if (sec.diagram && sec.diagram.length) {
        var diagram = node('div', 'tg-diagram');
        sec.diagram.forEach(function (part, i) {
          if (i) diagram.appendChild(node('span', 'tg-arrow', '→'));
          diagram.appendChild(node('span', 'tg-diagram-node', part));
        });
        card.appendChild(diagram);
      }
      if (sec.scenarios && sec.scenarios.length) {
        var scenarios = node('div', 'tg-scenarios');
        sec.scenarios.forEach(function (pair) {
          var box = node('div', 'tg-scenario');
          box.appendChild(node('strong', '', pair[0])); box.appendChild(node('p', '', pair[1])); scenarios.appendChild(box);
        });
        card.appendChild(scenarios);
      }
      if (sec.steps && sec.steps.length) {
        var steps = node('ol', 'tg-steps');
        sec.steps.forEach(function (step) { steps.appendChild(node('li', '', step)); });
        card.appendChild(steps);
      }
      if (sec.table && sec.table.length) {
        var tableWrap = node('div', 'tg-table-wrap'), table = node('table', 'tg-table');
        sec.table.forEach(function (row, i) {
          var tr = node('tr');
          row.forEach(function (value) { var cell = node(i ? 'td' : 'th', '', value); if (!i) cell.scope = 'col'; tr.appendChild(cell); });
          table.appendChild(tr);
        });
        tableWrap.appendChild(table); card.appendChild(tableWrap);
      }
      if (sec.tips && sec.tips.length) {
        var tips = node('aside', 'tg-tips'); tips.appendChild(node('strong', '', '使用提示'));
        var ul = node('ul'); sec.tips.forEach(function (tip) { ul.appendChild(node('li', '', tip)); }); tips.appendChild(ul); card.appendChild(tips);
      }
      var footer = node('footer', 'tg-actions');
      if (typeof options.onWatchLesson === 'function' && sec.tutorialRef) {
        var watch = node('button', 'tg-action', '观看动画演示'); watch.type = 'button';
        watch.addEventListener('click', function () { options.onWatchLesson(sec.tutorialRef[0], sec.tutorialRef[1]); }); footer.appendChild(watch);
      }
      if (typeof options.onTryAction === 'function' && sec.actionRef) {
        var action = node('button', 'tg-action tg-action-primary', '去试试'); action.type = 'button';
        action.addEventListener('click', function () { options.onTryAction(sec.actionRef); }); footer.appendChild(action);
      }
      if (footer.children.length) card.appendChild(footer);
      main.appendChild(card); cards.push(card);
    });
    shell.appendChild(toc); shell.appendChild(main); container.appendChild(shell);
    var pending = 0;
    function updateActive() {
      pending = 0;
      if (!container.isConnected) { cleanup(); return; }
      var top = scrollRoot === window ? 0 : scrollRoot.getBoundingClientRect().top;
      var threshold = top + (window.matchMedia('(max-width: 768px)').matches ? toc.offsetHeight + 35 : 80);
      var active = 0;
      cards.forEach(function (card, i) { if (card.getBoundingClientRect().top <= threshold) active = i; });
      setActive(active);
    }
    function onScroll() { if (!container.isConnected) { cleanup(); return; } if (!pending) pending = window.requestAnimationFrame(updateActive); }
    function cleanup() { scrollRoot.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); if (pending) window.cancelAnimationFrame(pending); container._tgCleanup = null; }
    scrollRoot.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    container._tgCleanup = cleanup;
    setActive(0);
    return title;
  };

  function renderStaticView(viewKey) {
    const data = staticPages[viewKey];
    const container = document.getElementById(viewKey + 'Content');
    if (!container) return;
    if (viewKey === 'tutorial' && window.BnuRenderTutorialGuide) {
      window.BnuRenderTutorialGuide(container, { standalone: true });
      return;
    }
    container.innerHTML = data.sections.map(s =>
      '<section class="about-section">' + (s.heading ? '<h3>' + iconSvg(s.icon, 'about-section-icon') + esc(s.heading) + '</h3>' : '') + '<p>' + esc(s.text) + '</p></section>'
    ).join('');
  }

  // v324：教程浮窗内「文字使用说明」复用这份内容源（staticPages.tutorial）。
  // staticPages 是脚本级词法作用域，这里显式导出教程所需的引用。
  window.BnuTutorialTextGuide = staticPages.tutorial;

  function showTutorial() {
    // v324：委托统一教程入口（动画教程浮窗，默认显示五组目录）；
    // tutorial-entry.js 未加载成功时回退到原有静态文字页。
    if (window.BnuTutorial && typeof window.BnuTutorial.open === 'function') {
      window.BnuTutorial.open({ mode: 'catalog', source: 'showTutorial' });
      return;
    }
    pushViewState('tutorial', {});
    switchView('tutorial');
    updateSidebar('home');
    renderStaticView('tutorial');
  }

  function showAnnouncements() {
    pushViewState('announcements', {});
    switchView('announcements');
    updateSidebar('home');
    renderStaticView('announcements');
  }

  function showBroad() {
    pushViewState('broad', {});
    switchView('broad');
    updateSidebar('home');
    renderStaticView('broad');
  }

  // ── Rankings & Recent All Views ──
  var rankingRequestSequence = 0;
  function normalizeRanking(type, metric, days) {
    return { rankingType: ['download', 'favorite', 'trending'].indexOf(type) >= 0 ? type : 'download', trendingMetric: ['hybrid', 'downloads', 'favorites', 'previews'].indexOf(metric) >= 0 ? metric : 'hybrid', trendingDays: Number(days) === 30 ? 30 : 7 };
  }

  function updateMaterialRankingHeader(rankingType, trendingMetric, trendingDays) {
    var isFavoriteRanking = rankingType === 'favorite';
    var isTrending = rankingType === 'trending';
    var title = document.getElementById('rankingsTitle');
    var subtitle = document.getElementById('rankingsSubtitle');
    var breadcrumb = document.getElementById('rankingsBreadcrumb');
    var daysLabel = Number(trendingDays) === 30 ? '近 30 天' : '近 7 天';
    var trendingSubtitles = {
      hybrid: daysLabel + '综合热度飙升 · 可切换具体数值',
      downloads: '按' + daysLabel + '去重下载人数排序',
      favorites: '按' + daysLabel + '新增收藏人数排序',
      previews: '按' + daysLabel + '去重预览人数排序'
    };
    if (title) title.textContent = isTrending ? '趋势排行榜' : isFavoriteRanking ? '收藏排行榜' : '下载排行榜';
    if (subtitle) subtitle.textContent = isTrending ? (trendingSubtitles[trendingMetric] || trendingSubtitles.hybrid) : isFavoriteRanking ? '最受欢迎的收藏资料' : '最受欢迎的资料';
    if (breadcrumb) breadcrumb.textContent = isTrending ? '趋势排行榜' : isFavoriteRanking ? '收藏排行榜' : '下载排行榜';
    document.querySelectorAll('#rankingsModeTabs [data-ranking-type]').forEach(function (tab) {
      var active = tab.getAttribute('data-ranking-type') === rankingType;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  async function renderTopDownloaded(restoreScrollY, rankingType, trendingMetric, trendingDays) {
    var state = normalizeRanking(rankingType, trendingMetric, trendingDays);
    rankingType = state.rankingType; trendingMetric = state.trendingMetric; trendingDays = state.trendingDays;
    var sequence = ++rankingRequestSequence;
    var controls = document.getElementById('rankingsTrendingControls');
    if (controls) {
      controls.hidden = rankingType !== 'trending';
      controls.querySelectorAll('[data-trending-metric]').forEach(function (button) {
        var active = button.dataset.trendingMetric === trendingMetric;
        button.classList.toggle('is-active', active); button.setAttribute('aria-selected', String(active));
        button.onclick = function () { showTopDownloaded(undefined, 'trending', button.dataset.trendingMetric, trendingDays); };
      });
      controls.querySelectorAll('[data-trending-days]').forEach(function (button) {
        var active = Number(button.dataset.trendingDays) === trendingDays;
        button.classList.toggle('is-active', active); button.setAttribute('aria-pressed', String(active));
        button.onclick = function () { showTopDownloaded(undefined, 'trending', trendingMetric, Number(button.dataset.trendingDays)); };
      });
    }
    const container = document.getElementById('rankingsContent');
    updateMaterialRankingHeader(rankingType, trendingMetric, trendingDays);
    container.innerHTML = '<div class="empty-state compact">加载中...</div>';
    try {
      const s = await api(rankingType === 'trending' ? '/api/rankings/trending/?metric=' + encodeURIComponent(trendingMetric) + '&days=' + trendingDays + '&limit=100' : '/api/stats/?limit=100');
      if (sequence !== rankingRequestSequence) return;
      const isFavoriteRanking = rankingType === 'favorite';
      const isTrending = rankingType === 'trending';
      const allItems = isTrending ? (s.items || []) : isFavoriteRanking ? (s.top_favorited || []) : (s.top_downloaded || []);

      function renderList(filterCollege, filterType) {
        var isGeneralItem = function(m) {
          return m.course_type ? m.course_type === 'general' : (m.course_code || '').startsWith('GEN');
        };
        var filtered = allItems;
        if (filterType === 'general') {
          filtered = filtered.filter(isGeneralItem);
        }
        if (filterCollege) {
          filtered = filtered.filter(function(m){ return m.college === filterCollege; });
        }
        if (!filterType && !filterCollege) {
          filtered = allItems;
        }

        var colleges = [];
        allItems.forEach(function(m){
          if (m.college && colleges.indexOf(m.college) === -1) colleges.push(m.college);
        });
        colleges.sort();

        var html = '<div class="filter-bar" role="group" aria-label="课程范围筛选">';
        html += '<button class="fb-pill' + (!filterCollege && !filterType ? ' fb-active' : '') + '" data-filter-college="" data-filter-type="">全部</button>';
        html += '<button class="fb-pill' + (filterType === 'general' ? ' fb-active' : '') + '" data-filter-college="" data-filter-type="general">通识课</button>';
        colleges.forEach(function(c){
          html += '<button class="fb-pill' + (c === filterCollege && !filterType ? ' fb-active' : '') + '" data-filter-college="' + esc(c) + '" data-filter-type="">' + esc(c) + '</button>';
        });
        html += '</div>';

        if (!filtered.length) {
          html += '<div class="rankings-item" style="justify-content:center;color:var(--ink-faint);border:none;background:none">暂无该学院的资料</div>';
        } else {
          html += '<div class="ranking-paper">';
          html += filtered.map(function(m, i){
            var idx = allItems.indexOf(m) + 1;
            var metaParts = [m.course_name, m.uploader_name, m.college].filter(Boolean).map(esc);
            var rd = Number(m.recent_downloads) || 0, rf = Number(m.recent_favorites) || 0, rp = Number(m.recent_previews) || 0;
            var trendingExtra = {
              hybrid: '近' + trendingDays + '天 ' + rd + ' 下载 · ' + rf + ' 收藏 · ' + rp + ' 预览',
              downloads: '近' + trendingDays + '天 ' + rf + ' 收藏 · 累计 ' + (Number(m.download_count) || 0) + ' 下载',
              favorites: '近' + trendingDays + '天 ' + rd + ' 下载 · 累计 ' + (Number(m.favorite_count) || 0) + ' 收藏',
              previews: '近' + trendingDays + '天 ' + rd + ' 下载 · ' + rf + ' 收藏'
            };
            var secondaryMetric = isTrending ? (trendingExtra[trendingMetric] || trendingExtra.hybrid) : isFavoriteRanking
              ? ((m.download_count || 0) + ' 次下载')
              : ((m.favorite_count || 0) + ' 次收藏');
            var stat = isTrending ? (Number(m[{hybrid: 'trend_score', downloads: 'recent_downloads', favorites: 'recent_favorites', previews: 'recent_previews'}[trendingMetric]]) || 0) : isFavoriteRanking ? (m.favorite_count || 0) : (m.download_count || 0);
            var statLabel = isTrending ? (trendingMetric === 'hybrid' ? '热度指数' : '近' + trendingDays + '天' + {downloads: '下载', favorites: '收藏', previews: '预览'}[trendingMetric]) : isFavoriteRanking ? '次收藏' : '次下载';
            return '<a href="/file/' + Number(m.id) + '" class="rankings-item" onclick="openListedMaterial(event,' + Number(m.id) + ')">' +
              '<span class="ri-rank' + (idx <= 3 ? ' top-' + idx : '') + '">' + idx + '</span>' +
              (typeof window.bnuFileMarkHtml === 'function' ? window.bnuFileMarkHtml(m.file_extension || m.file_type || '', 'bnu-file-mark--sm') : '') +
              '<div class="ri-info"><div class="ri-name">' + esc(m.title) + '</div><div class="ri-meta">' + metaParts.join(' · ') + '</div></div>' +
              '<span class="ri-extra">' + esc(secondaryMetric) + (m.file_size ? ' · ' + formatSize(m.file_size) : '') + '</span>' +
              '<span class="ri-stat"><b>' + stat + '</b><small>' + statLabel + '</small></span>' +
            '</a>';
          }).join('');
          html += '</div>';
        }

        container.innerHTML = html;
        container.querySelectorAll('.fb-pill').forEach(function(btn){
          btn.setAttribute('aria-pressed', String(btn.classList.contains('fb-active')));
          btn.addEventListener('click', function(){
            renderList(this.dataset.filterCollege, this.dataset.filterType);
            var selected = container.querySelector('.fb-pill.fb-active');
            if (selected) selected.focus({ preventScroll: true });
          });
        });
        if (restoreScrollY) requestAnimationFrame(function(){ window.scrollTo({top:restoreScrollY}); });
      }

      renderList(null, null);
    } catch(e) {
      if (sequence !== rankingRequestSequence) return;
      container.innerHTML = '<div class="rankings-item" style="justify-content:center;color:var(--ink-faint)">加载失败</div>';
    }
  }

  async function renderRecentAll(restoreScrollY) {
    const container = document.getElementById('recentAllContent');
    container.innerHTML = '<div class="empty-state compact">加载中...</div>';
    try {
      const s = await api('/api/stats/?limit=100');
      const allItems = s.recent_uploads || [];

      function renderList(filterCollege, filterType) {
        var isGeneralItem = function(m) {
          return m.course_type ? m.course_type === 'general' : (m.course_code || '').startsWith('GEN');
        };
        var filtered = allItems;
        if (filterType === 'general') {
          filtered = filtered.filter(isGeneralItem);
        }
        if (filterCollege) {
          filtered = filtered.filter(function(m){ return m.college === filterCollege; });
        }
        if (!filterType && !filterCollege) {
          filtered = allItems;
        }

        var colleges = [];
        allItems.forEach(function(m){
          if (m.college && colleges.indexOf(m.college) === -1) colleges.push(m.college);
        });
        colleges.sort();

        var html = '<div class="filter-bar" role="group" aria-label="课程范围筛选">';
        html += '<button class="fb-pill' + (!filterCollege && !filterType ? ' fb-active' : '') + '" data-filter-college="" data-filter-type="">全部</button>';
        html += '<button class="fb-pill' + (filterType === 'general' ? ' fb-active' : '') + '" data-filter-college="" data-filter-type="general">通识课</button>';
        colleges.forEach(function(c){
          html += '<button class="fb-pill' + (c === filterCollege && !filterType ? ' fb-active' : '') + '" data-filter-college="' + esc(c) + '" data-filter-type="">' + esc(c) + '</button>';
        });
        html += '</div>';

        if (!filtered.length) {
          html += '<div class="rankings-item" style="justify-content:center;color:var(--ink-faint);border:none;background:none">暂无该学院的资料</div>';
        } else {
          html += filtered.map(function(m){
            return '<a href="/file/' + Number(m.id) + '" class="rankings-item" onclick="openListedMaterial(event,' + Number(m.id) + ')">' +
              '<div class="ri-info"><div class="ri-name">' + esc(m.title) + '</div><div class="ri-meta">' + m.created_at + ' · ' + esc(m.course_name) + '</div></div>' +
              '<span class="ri-stat">' + esc(m.uploader_name) + '</span>' +
            '</a>';
          }).join('');
        }

        container.innerHTML = html;
        container.querySelectorAll('.fb-pill').forEach(function(btn){
          btn.setAttribute('aria-pressed', String(btn.classList.contains('fb-active')));
          btn.addEventListener('click', function(){
            renderList(this.dataset.filterCollege, this.dataset.filterType);
            var selected = container.querySelector('.fb-pill.fb-active');
            if (selected) selected.focus({ preventScroll: true });
          });
        });
        if (restoreScrollY) requestAnimationFrame(function(){ window.scrollTo({top:restoreScrollY}); });
      }

      renderList(null, null);
    } catch(e) {
      container.innerHTML = '<div class="rankings-item" style="justify-content:center;color:var(--ink-faint)">加载失败</div>';
    }
  }

  function showTopDownloaded(restoreScrollY, rankingType, trendingMetric, trendingDays) {
    var state = normalizeRanking(rankingType, trendingMetric, trendingDays);
    pushViewState('rankings', state);
    switchView('rankings', !!restoreScrollY);
    updateSidebar('home');
    renderTopDownloaded(restoreScrollY, state.rankingType, state.trendingMetric, state.trendingDays);
  }

  function showRecentAll(restoreScrollY) {
    pushViewState('recentAll', {});
    switchView('recentAll', !!restoreScrollY);
    updateSidebar('home');
    renderRecentAll(restoreScrollY);
  }

  /* ═══════════════════════════════════════════════════════════
     Iter 7: 用户排行榜
     ═══════════════════════════════════════════════════════════ */

  var _lbType = 'upload';
  var _lbPage = 1;

  // v=164：用户公开页联系/注册信息 SVG 图标（去 emoji）
  var _IC_MAIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>';
  var _IC_MSG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  var _IC_CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  var _IC_ID = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h4M7 13h4M15 9h2M15 13h2"/></svg>';

  // 公开主页「分享主页」复制轻提示（独立于懒加载的课表模块 ttToast）
  function _upToast(msg) {
    var t = document.createElement('div');
    t.className = 'up-toast';
    t.setAttribute('role', 'status');
    t.textContent = msg;
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('show'); });
    setTimeout(function () {
      t.classList.remove('show');
      setTimeout(function () { t.remove(); }, 250);
    }, 2400);
  }

  function _upLegacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  // 复制当前用户可直接访问的公开主页链接（SPA 路由 /user/{id}，缺 userId 时拒绝复制）
  function copyUserProfileLink(userId, btn) {
    var uid = parseInt(userId, 10);
    if (!uid) { _upToast('链接无效，缺少用户标识'); return; }
    var path = typeof routeToPath === 'function'
      ? (routeToPath('userPublic', { userId: uid }) || '/user/' + uid)
      : '/user/' + uid;
    var url = location.origin + path;
    var done = function () {
      _upToast('已复制主页链接');
      if (btn && btn.isConnected) {
        btn.classList.add('up-btn-done');
        btn.setAttribute('data-copied', '1');
        setTimeout(function () {
          btn.classList.remove('up-btn-done');
          btn.removeAttribute('data-copied');
        }, 2000);
      }
    };
    var fail = function () { _upToast('复制失败，请手动复制：' + url); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, function () {
        _upLegacyCopy(url) ? done() : fail();
      });
    } else {
      _upLegacyCopy(url) ? done() : fail();
    }
  }

  function showLeaderboard(initialType) {
    var types = ['upload', 'download', 'collection'];
    if (types.indexOf(initialType) === -1) initialType = types.indexOf(_lbType) !== -1 ? _lbType : 'upload';
    _lbType = initialType;
    pushViewState('leaderboard', { leaderboardType: _lbType });
    switchView('leaderboard');
    updateSidebar('leaderboard');
    _lbPage = 1;
    renderLeaderboard(_lbType, 1);
  }

  /* ═══════════════════════════════════════════════════════════
     独立搜索结果页（v=350）：静态轻量入口。
     先写历史/切视图/显示骨架，再等待 search 特性懒加载，最后交给
     window.BnuSearch 渲染。模块加载失败在 searchView 内给出重试，
     不退回首页、不弹 alert。
     ═══════════════════════════════════════════════════════════ */

  // 来源快照白名单：只复制标量/数组字段，不保存 DOM、响应全文或外部 URL
  var _SEARCH_SOURCE_FIELDS = ['view', 'scrollY', 'expPath', 'userId', 'fileId',
    'prevView', 'qaId', 'answerId', 'tagL1', 'tagL2', 'qaStatus', 'sort', 'page',
    'rankingType', 'trendingMetric', 'trendingDays', 'leaderboardType', 'announcementId', 'aboutSection',
    'myUploadTab', 'myFavoriteTab'];

  function _searchSourceSnapshot() {
    var current = (typeof getPersistedViewState === 'function') ? getPersistedViewState() : null;
    if (!current || current._modal || current.view === 'search') return null;
    var snap = {};
    _SEARCH_SOURCE_FIELDS.forEach(function (key) {
      if (typeof current[key] !== 'undefined') snap[key] = current[key];
    });
    if (!snap.view) return null;
    return snap;
  }

  function _searchEntryId() {
    return 'se' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  // 由 showSearch 选项 + 当前来源构造完整搜索状态（含 entry/owner/来源快照）
  function _buildSearchState(options) {
    var state = {
      _bnusparks: true,
      view: 'search',
      searchQuery: String(options.q || '').trim().slice(0, 200),
      searchType: ['all', 'course', 'material', 'qa'].indexOf(options.type) >= 0 ? options.type : 'all',
      searchPage: 1,
      searchSort: options.type === 'qa' ? 'default' : 'relevance',
      searchFilters: {
        course_type: '', college: null,
        material_type: null, format: '',
        tag_l1: null, tag_l2: null,
      },
      searchEntryId: _searchEntryId(),
      searchOwnerId: currentUser && currentUser.id ? currentUser.id : null,
      scrollY: 0,
    };
    // 新关键词继承最初的非搜索来源；搜索页内再搜不嵌套前一次搜索
    var src = _searchSourceSnapshot();
    if (src) state.searchSource = src;
    return state;
  }

  function showSearch(options) {
    options = options || {};
    var fromHistory = !!options.fromHistory;
    var replaceEntry = !!options.replace;
    var restoreState = options.restore || null;
    if (!fromHistory) {
      var entryState = restoreState || _buildSearchState(options);
      if (replaceEntry) {
        // 返回搜索：以 replace 复用当前（详情）条目，不制造搜索↔详情往返
        var url = routeToPath('search', entryState);
        history.replaceState(entryState, '', url || location.pathname);
        try { sessionStorage.setItem('bnusparks_view', JSON.stringify(entryState)); } catch (e) {}
      } else {
        pushViewState('search', entryState);
      }
    }
    switchView('search');
    updateSidebar('search');
    var body = document.getElementById('searchBody');
    var shell = document.getElementById('searchView');
    if (!shell) return;
    // 骨架只在无内容时显示，返回恢复时保留既有 DOM 直到数据就绪
    if (body && !body.childElementCount) {
      body.innerHTML = '<div class="search-loading" role="status" aria-busy="true">搜索模块加载中…</div>';
    }
    var ready = (typeof ensureFeature === 'function') ? ensureFeature('search') : Promise.reject(new Error('no loader'));
    ready.then(function () {
      var active = document.getElementById('searchView');
      if (!active || !active.classList.contains('active')) return; // 等待期间已离页
      if (!window.BnuSearch || typeof window.BnuSearch.render !== 'function') {
        throw new Error('搜索模块未就绪');
      }
      window.BnuSearch.render(history.state, { restore: !!restoreState || fromHistory });
    }).catch(function () {
      var errBody = document.getElementById('searchBody');
      if (!errBody || !shell.classList.contains('active')) return;
      errBody.innerHTML =
        '<div class="search-error search-error--fatal">' +
          '<div class="search-error-title">搜索模块加载失败</div>' +
          '<div class="search-error-desc">请检查网络后重试</div>' +
          '<button type="button" class="search-retry-btn" onclick="showSearch({ fromHistory: true, restore: null, retry: true })">' +
            iconSvg('refresh') + ' 重试</button>' +
        '</div>';
    });
  }

  // 详情（资料/问答）返回搜索结果：以 replace 恢复搜索条目。
  // returnSearch 由搜索页在点击结果时写入详情历史状态（含白名单快照、
  // entry/owner、焦点键），owner 校验在 BnuSearch.render 内完成。
  function returnToSearchFromDetail(returnSearch) {
    if (!returnSearch || !returnSearch.snapshot) { showHome(); return; }
    var snap = returnSearch.snapshot;
    if (returnSearch.ownerId && currentUser && returnSearch.ownerId !== currentUser.id) {
      // 账号已切换：不恢复旧来源状态，按快照关键词重新加载
      snap = Object.assign({}, snap, { scrollY: 0 });
      delete snap.searchFocusKey;
    }
    showSearch({ restore: snap, replace: true });
  }

  // 详情返回按钮的统一入口（资料详情 / 问答详情共用）：
  // 当前详情由该搜索直接 push 且期间没有新增普通条目时用 history.back()
  // （后退到搜索、前进回详情，不复制条目）；否则快照 replace 恢复。
  // 刷新后内存标记丢失，自然落入 replace 路径。
  function returnToSearchFromDetailState() {
    var st = history.state;
    var rs = st && st.returnSearch;
    if (!rs || !rs.snapshot) return false;
    var marker = window._bnuSearchReturn;
    if (marker && !marker.stale && st._seq === marker.detailSeq) {
      window._bnuSearchReturn = null;
      history.back();
      return true;
    }
    window._bnuSearchReturn = null;
    returnToSearchFromDetail(rs);
    return true;
  }

  function showQa() {
    var initialQuestionId = arguments.length ? arguments[0] : null;
    // F02/F05：深链/刷新恢复时携带列表筛选状态（scope/topic/sort/page）
    var savedListState = arguments.length > 1 ? arguments[1] : null;
    pushViewState('qa', initialQuestionId ? { qaId: initialQuestionId } : {});
    switchView('qa');
    updateSidebar('qa');
    // 这是用户重新主动进入问答区，应重新允许访客看到登录提示。
    window._qaLoginPromptDismissed = false;
    if (initialQuestionId && typeof renderQaDetail === 'function') {
      renderQaDetail(initialQuestionId);
      return;
    }
    if (typeof renderQaView === 'function') {
      if (savedListState && typeof _qaApplyListState === 'function') _qaApplyListState(savedListState);
      renderQaView();
      return;
    }
    var content = document.getElementById('qaContent');
    if (content) content.innerHTML = '<div class="empty-state compact">问答区加载中…</div>';
    if (typeof ensureFeature === 'function') {
      ensureFeature('qa').then(function() {
        var qaView = document.getElementById('qaView');
        if (qaView && qaView.classList.contains('active')) {
          if (savedListState && typeof _qaApplyListState === 'function') _qaApplyListState(savedListState);
          if (initialQuestionId && typeof renderQaDetail === 'function') renderQaDetail(initialQuestionId);
          else renderQaView();
        }
      }).catch(function() {
        if (content) content.innerHTML = '<div class="empty-state compact">问答模块加载失败，请刷新重试。</div>';
      });
    }
  }

  function switchLeaderboardTab(type) {
    if (['upload', 'download', 'collection'].indexOf(type) === -1) return;
    _lbType = type;
    _lbPage = 1;
    if (typeof patchViewState === 'function') patchViewState({ leaderboardType: type });
    document.querySelectorAll('.lb-tab').forEach(function(t) { t.classList.remove('active'); });
    var tab = document.querySelector('.lb-tab[data-type="' + type + '"]');
    if (tab) tab.classList.add('active');
    renderLeaderboard(type, 1);
  }

  async function renderLeaderboard(type, page) {
    var container = document.getElementById('leaderboardContent');
    if (!container) return;
    container.innerHTML = '<div class="empty-state compact">加载中...</div>';
    try {
      var data = await api('/api/user/rankings/?type=' + encodeURIComponent(type) + '&page=' + page);
      var items = data.items || [];
      if (!items.length) {
        container.innerHTML = '<div class="empty-state compact">暂无数据</div>';
        return;
      }
      // v=164：卡片列表 + 前三名印章徽章（金/银/铜），弃表格
      var metricName = type === 'download' ? '被下载次数' : (type === 'collection' ? '被收藏次数' : '上传文件数');
      var html = '<div class="lb-list">';
      items.forEach(function(u) {
        var rowClass = 'lb-row';
        if (u.rank === 1) rowClass += ' top-1';
        else if (u.rank === 2) rowClass += ' top-2';
        else if (u.rank === 3) rowClass += ' top-3';
        var sealClass = 'lb-rank-seal' + (u.rank <= 3 ? ' top-' + u.rank : '');
        var avatarHtml = u.avatar_url
          ? '<img src="' + esc(u.avatar_url) + '" class="lb-avatar" alt="">'
          : '<span class="lb-avatar-placeholder" aria-hidden="true">' + esc((u.nickname || '?').charAt(0).toUpperCase()) + '</span>';
        html += '<div class="' + rowClass + '">' +
          '<span class="' + sealClass + '">' + u.rank + '</span>' +
          '<button type="button" class="lb-user-cell" onclick="showUserPublic(' + Number(u.user_id) + ')">' + avatarHtml + '<span class="lb-user-name">' + esc(u.nickname) + '</span></button>' +
          '<div class="lb-stat"><span class="lb-count">' + u.count + '</span><span class="lb-metric">' + metricName + '</span></div>' +
        '</div>';
      });
      html += '</div>';

      // 翻页
      var totalPages = data.total_pages || 1;
      html += '<div class="leaderboard-pagination">';
      html += '<button onclick="renderLeaderboard(\'' + type + '\',' + Math.max(1, page - 1) + ')" ' + (page <= 1 ? 'disabled' : '') + '>‹</button>';
      for (var p = 1; p <= totalPages; p++) {
        html += '<button class="' + (p === page ? 'active' : '') + '" onclick="renderLeaderboard(\'' + type + '\',' + p + ')">' + p + '</button>';
      }
      html += '<button onclick="renderLeaderboard(\'' + type + '\',' + Math.min(totalPages, page + 1) + ')" ' + (page >= totalPages ? 'disabled' : '') + '>›</button>';
      html += '</div>';

      container.innerHTML = html;
    } catch(e) {
      container.innerHTML = '<div class="empty-state compact">加载失败</div>';
    }
  }

  /* ═══════════════════════════════════════════════════════════
     Iter 7: 用户公开页
     ═══════════════════════════════════════════════════════════ */

  var _userPublicId = null;
  var _userPublicPage = 1;
  var _userPublicDetailTab = 'uploads';
  var _userPublicDownloadPage = 1;

  var _userPublicViewSource = null; // 'leaderboard' | null

  function showUserPublic(userId) {
    _userPublicId = userId;
    _userPublicPage = 1;
    _userPublicDetailTab = 'uploads';
    _userPublicDownloadPage = 1;
    // 记录来源视图用于面包屑
    var sourceView = history.state && history.state.view;
    _userPublicViewSource = sourceView === 'leaderboard' ? 'leaderboard' : (sourceView === 'admin' ? 'admin' : null);
    // 渲染动态面包屑
    renderUserPublicBreadcrumb(_userPublicViewSource);
    pushViewState('userPublic', { userId: userId });
    switchView('userPublic');
    updateSidebar(null);
    renderUserPublic(userId, 1);
  }

  function renderUserPublicBreadcrumb(source) {
    var el = document.querySelector('#userPublicView .breadcrumb');
    if (!el) return;
    if (source === 'leaderboard') {
      el.innerHTML = '<a onclick="showHome()">首页</a><span class="bc-sep"> / </span>' +
        '<a onclick="showLeaderboard()">用户排行榜</a><span class="bc-sep"> / </span>' +
        '<span class="bc-current">用户主页</span>';
    } else if (source === 'admin') {
      el.innerHTML = '<a onclick="showHome()">首页</a><span class="bc-sep"> / </span>' +
        '<a onclick="showAdminPanel()">管理后台</a><span class="bc-sep"> / </span>' +
        '<span class="bc-current">用户主页</span>';
    } else {
      el.innerHTML = '<a onclick="showHome()">首页</a><span class="bc-sep"> / </span>' +
        '<span class="bc-current">用户主页</span>';
    }
  }

  var _userPublicCache = {}; // {userId: {page: {ts, data}}} — 60s 前端缓存

  // 文件删除/资料变更后调用，清空公开页前端缓存，避免删除自传后仍残留显示
  function clearUserPublicCache() {
    _userPublicCache = {};
  }

  function switchUserPublicDetailTab(tab) {
    _userPublicDetailTab = tab === 'downloads' ? 'downloads' : 'uploads';
    _userPublicDownloadPage = 1;
    renderUserPublic(_userPublicId, 1);
  }

  // 总管理员在用户公开页展开该用户的只读课表；课表直接加载在管理视图下方，
  // 不切换到独立的「我的课程」页面。
  function showUserTimetable(userId) {
    if (!currentUser || currentUser.role !== 'super_admin' ||
        (typeof isMgmtActive === 'function' && !isMgmtActive())) return;
    var uid = parseInt(userId, 10);
    if (!uid) return;
    var panel = document.getElementById('userPublicTimetablePanel');
    var button = document.getElementById('userPublicTimetableBtn');
    if (!panel) return;
    var opening = panel.hidden;
    panel.hidden = !opening;
    if (button) {
      button.textContent = opening ? '收起课表' : '查看课表';
      button.classList.toggle('active', opening);
      button.setAttribute('aria-expanded', opening ? 'true' : 'false');
    }
    if (!opening) {
      if (typeof ttClearInlineAdminTimetable === 'function') ttClearInlineAdminTimetable();
      return;
    }
    panel.dataset.userId = String(uid);
    panel.innerHTML = '<div class="user-public-timetable-loading">加载课表…</div>';
    var ready = typeof ensureFeature === 'function' ? ensureFeature('timetable') : Promise.resolve();
    ready.then(function () {
      if (panel.hidden || panel.dataset.userId !== String(uid)) return;
      if (typeof ttRenderInlineAdminTimetable !== 'function') throw new Error('课表模块未就绪');
      return ttRenderInlineAdminTimetable(panel, uid);
    }).catch(function (err) {
      if (!panel.hidden && panel.dataset.userId === String(uid)) {
        panel.innerHTML = '<div class="user-public-timetable-empty">课表加载失败：' + esc(err && err.message || '请稍后重试') + '</div>';
      }
    });
  }

  function renderAdminUserPublicDownloads(userId, page) {
    var target = document.getElementById('userPublicActivityContent');
    if (!target) return;
    _userPublicDownloadPage = page || 1;
    target.innerHTML = '<div class="admin-loading">加载访问记录…</div>';
    api('/api/admin/users/' + userId + '/downloads/?page=' + _userPublicDownloadPage).then(function(data) {
      var items = data.items || [];
      if (!items.length) {
        target.innerHTML = _pcEmpty('该用户还没有访问记录', '预览或下载行为发生后会按时间倒序显示在这里。');
        return;
      }
      var html = '<div class="user-trace-head"><span>文件访问记录</span><small>共 ' + (data.total || 0) + ' 条，仅总管理员管理模式可见</small></div><div class="pc-list user-download-trace-list">';
      items.forEach(function(record) {
        var deleted = !record.can_open;
        var title = esc(record.material_title) + (deleted ? '<span class="trace-deleted-badge">资料已删除</span>' : '');
        var meta = esc(record.activity_label || '访问了') + ' · ' + esc(record.course_name || '课程信息缺失') + (record.course_code ? ' · ' + esc(record.course_code) : '') + ' · ' + esc(record.created_at);
        var onClick = deleted ? '' : 'showFileDetail({id:' + record.material_id + ',title:\'' + escJs(record.material_title) + '\',course_code:\'' + escJs(record.course_code) + '\',course_name:\'' + escJs(record.course_name) + '\'})';
        html += _pcItem(_fileGlyph(record.file_name), title, meta, '', deleted ? '留痕' : '<span class="pc-side-icon">' + _IC_DOWN + '</span>', onClick);
      });
      html += '</div>';
      if (data.total_pages > 1) {
        html += '<div class="leaderboard-pagination" style="margin-top:var(--space-md)">' +
          '<button onclick="renderAdminUserPublicDownloads(' + userId + ',' + Math.max(1, data.page - 1) + ')" ' + (data.page <= 1 ? 'disabled' : '') + '>‹</button>' +
          '<span class="user-trace-page">第 ' + data.page + ' / ' + data.total_pages + ' 页</span>' +
          '<button onclick="renderAdminUserPublicDownloads(' + userId + ',' + Math.min(data.total_pages, data.page + 1) + ')" ' + (data.page >= data.total_pages ? 'disabled' : '') + '>›</button></div>';
      }
      target.innerHTML = html;
    }).catch(function(err) {
      target.innerHTML = _pcEmpty('访问记录加载失败', esc(err.message || '请稍后重试。'));
    });
  }

  // 公开页资料行键盘可达：整行进详情，支持 Enter/Space 触发
  function _upMakeRowsFocusable(scope) {
    if (!scope) return;
    scope.querySelectorAll('.user-public-files .pc-item[onclick]').forEach(function (row) {
      row.setAttribute('tabindex', '0');
      row.setAttribute('role', 'link');
      var title = row.querySelector('.pc-item-title');
      if (title) row.setAttribute('aria-label', (title.textContent || '').trim() + '，查看资料详情');
      row.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
          e.preventDefault();
          row.click();
        }
      });
    });
  }

  function _renderUserPublicHTML(container, userId, page, data) {
    var u = data.user;
    if (!u) { container.innerHTML = '<div class="empty-state compact">用户不存在</div>'; return; }

    var isSelf = !!(currentUser && parseInt(userId, 10) === currentUser.id);

    // ── 紧凑贡献者名片：头像在左、身份在右，底部三列统计带 ──
    var initial = (u.nickname || '?').charAt(0).toUpperCase();
    var avatarHtml = u.avatar_url
      ? '<img src="' + esc(u.avatar_url) + '" class="up-avatar" alt="' + esc(u.nickname || '用户头像') + '">'
      : '<div class="up-avatar up-avatar-placeholder" aria-hidden="true">' + esc(initial) + '</div>';

    // 身份行一：培养层次 · 专业；学院名较长，单独一行（后端已按公开开关过滤空值）
    var identityShort = [u.education, u.major].filter(Boolean).map(esc).join(' · ');
    var identityHtml = '';
    if (identityShort) identityHtml += '<div class="up-identity up-identity-short">' + identityShort + '</div>';
    if (u.college) identityHtml += '<div class="up-identity up-identity-college">' + esc(u.college) + '</div>';

    // 简介仅有内容时显示，不再输出占位句
    var bioHtml = u.bio ? '<div class="up-bio">' + esc(u.bio) + '</div>' : '';

    // 弱化辅助信息：注册时间恒显示；联系方式仅有内容时显示
    var metaParts = [];
    if (u.member_since && /^\d{4}-\d{2}$/.test(u.member_since)) {
      var ms = u.member_since.split('-');
      metaParts.push('<span class="up-meta-item"><span class="upi-ico">' + _IC_CLOCK + '</span>注册于 ' + ms[0] + ' 年 ' + parseInt(ms[1], 10) + ' 月</span>');
    }
    if (u.contact_email) {
      metaParts.push('<span class="up-meta-item"><span class="upi-ico">' + _IC_MAIL + '</span>' + esc(u.contact_email) + '</span>');
    }
    if (u.contact_way) {
      metaParts.push('<span class="up-meta-item"><span class="upi-ico">' + _IC_MSG + '</span>' + esc(u.contact_way) + '</span>');
    }
    var metaHtml = metaParts.length ? '<div class="up-meta">' + metaParts.join('') + '</div>' : '';

    var actionsHtml = '<div class="up-actions">' +
      '<button type="button" class="up-btn" onclick="copyUserProfileLink(' + userId + ', this)">' + iconSvg('link') + '<span>分享主页</span></button>' +
      (isSelf
        ? '<button type="button" class="up-btn" onclick="showProfile()">' + iconSvg('edit') + '<span>编辑资料</span></button>'
        : '') +
      '</div>';

    var stat = function (value, label) {
      return '<div class="up-stat"><span class="up-stat-num">' + (+value || 0) + '</span><span class="up-stat-label">' + label + '</span></div>';
    };

    var html = '<section class="up-card" aria-label="用户名片">' +
      '<div class="up-head">' + avatarHtml +
        '<div class="up-info">' +
          '<h1 class="up-name">' + esc(u.nickname) + '</h1>' +
          identityHtml +
          bioHtml +
          metaHtml +
          actionsHtml +
        '</div>' +
      '</div>' +
      '<div class="up-stats" role="group" aria-label="贡献统计">' +
        stat(u.upload_count, '上传资料') +
        stat(u.download_count, '被下载') +
        stat(u.collection_count, '被收藏') +
      '</div>' +
    '</section>';

    var canTraceDownloads = currentUser && currentUser.role === 'super_admin' &&
      typeof isMgmtActive === 'function' && isMgmtActive();
    if (canTraceDownloads) {
      html += '<div class="user-public-admin-tabs">' +
        '<span class="up-admin-label">管理视图</span>' +
        '<div class="up-admin-tab-group" role="tablist" aria-label="用户行为记录">' +
          '<button type="button" role="tab" aria-selected="' + (_userPublicDetailTab === 'uploads' ? 'true' : 'false') + '" class="up-admin-tab' + (_userPublicDetailTab === 'uploads' ? ' active' : '') + '" onclick="switchUserPublicDetailTab(\'uploads\')">上传资料</button>' +
          '<button type="button" role="tab" aria-selected="' + (_userPublicDetailTab === 'downloads' ? 'true' : 'false') + '" class="up-admin-tab' + (_userPublicDetailTab === 'downloads' ? ' active' : '') + '" onclick="switchUserPublicDetailTab(\'downloads\')">访问记录</button>' +
        '</div>' +
        '<button type="button" id="userPublicTimetableBtn" class="user-public-timetable-btn" aria-expanded="false" onclick="showUserTimetable(' + userId + ')">查看课表</button>' +
      '</div>';
    } else {
      _userPublicDetailTab = 'uploads';
    }
    html += '<div id="userPublicTimetablePanel" class="user-public-timetable-panel" hidden></div>';
    html += '<div id="userPublicActivityContent">';

    if (canTraceDownloads && _userPublicDetailTab === 'downloads') {
      html += '<div class="admin-loading">加载访问记录…</div></div>';
      container.innerHTML = html;
      renderAdminUserPublicDownloads(userId, _userPublicDownloadPage);
      return;
    }

    // 文件列表：沿用 _pcItem/_fileGlyph 组件；标题带总数（接口 total），时间倒序 + 翻页不变
    if (data.materials && data.materials.length) {
      html += '<h3 class="user-files-head">上传资料 · ' + (data.total || 0) + ' 份</h3>';
      html += '<div class="pc-list user-public-files">';
      data.materials.forEach(function(m) {
        // 下载次数是统计文字（非下载按钮）；chevron 为详情箭头，整行进文件详情
        var side = '<span class="up-dl-count">' + (+m.download_count || 0) + ' 次下载</span>' +
          '<span class="up-row-arrow" aria-hidden="true">' + iconSvg('chevron-right') + '</span>';
        html += _pcItem(
          _fileGlyph(m.file_name, m.file_type),
          esc(m.title),
          esc(m.course_name) + (m.course_name ? ' · ' : '') + m.created_at,
          '',
          side,
          'event.preventDefault();showFileDetail({id:' + m.id + ',title:\'' + escJs(m.title) + '\',course_code:\'' + escJs(m.course_code) + '\',course_name:\'' + escJs(m.course_name) + '\'})'
        );
      });
      html += '</div>';

      // 翻页
      var totalPages = data.total_pages || 1;
      if (totalPages > 1) {
        html += '<div class="leaderboard-pagination" style="margin-top:var(--space-md)">';
        html += '<button onclick="renderUserPublic(' + userId + ',' + Math.max(1, page - 1) + ')" ' + (page <= 1 ? 'disabled' : '') + '>‹</button>';
        for (var p = 1; p <= totalPages; p++) {
          html += '<button class="' + (p === page ? 'active' : '') + '" onclick="renderUserPublic(' + userId + ',' + p + ')">' + p + '</button>';
        }
        html += '<button onclick="renderUserPublic(' + userId + ',' + Math.min(totalPages, page + 1) + ')" ' + (page >= totalPages ? 'disabled' : '') + '>›</button>';
        html += '</div>';
      }
    } else {
      html += _pcEmpty('暂未分享公开资料', '通过审核的公开资料会展示在这里。');
    }

    html += '</div>';
    container.innerHTML = html;
    _upMakeRowsFocusable(container);
  }

  async function renderUserPublic(userId, page) {
    var container = document.getElementById('userPublicContent');
    if (!container) return;
    // 前端缓存命中（60s 内）直接渲染，跳过网络请求
    var entry = _userPublicCache[userId] && _userPublicCache[userId][page];
    if (entry && Date.now() - entry.ts < 60000) {
      _renderUserPublicHTML(container, userId, page, entry.data);
      return;
    }
    container.innerHTML = '<div class="empty-state compact">加载中...</div>';
    try {
      var data = await api('/api/user/public/' + userId + '/?page=' + page);
      if (!_userPublicCache[userId]) _userPublicCache[userId] = {};
      _userPublicCache[userId][page] = { ts: Date.now(), data: data };
      _renderUserPublicHTML(container, userId, page, data);
    } catch(e) {
      // 加载失败给可操作的重试入口（重新走本函数，绕过前端缓存）
      container.innerHTML = _pcEmpty('主页加载失败', esc(e && e.message || '网络异常或服务暂不可用。'),
        '<button type="button" class="pc-empty-cta" onclick="retryUserPublic(' + userId + ',' + page + ')">' + iconSvg('refresh') + ' 重新加载</button>');
    }
  }

  function retryUserPublic(userId, page) {
    if (_userPublicCache[userId]) delete _userPublicCache[userId][page];
    renderUserPublic(userId, page);
  }

  /* ═══════════════════════════════════════════════════════════
     Iter 7: 公告系统
     ═══════════════════════════════════════════════════════════ */

  function showAnnouncements(announcementId) {
    pushViewState('announcements', announcementId ? { announcementId: announcementId } : {});
    switchView('announcements');
    updateSidebar('home');
    loadAnnouncements(announcementId);
  }

  var _announcementItems = [];
  function announcementText(value) {
    return String(value || '').split(/(https?:\/\/[^\s<>"'()（）【】《》「」『』，。；：！？、]+)/gi).map(function (part) {
      if (!/^https?:\/\//i.test(part)) return esc(part);
      var clean = part.replace(/[.,;:!?]+$/, '');
      var tail = part.slice(clean.length);
      if (!clean) return esc(part);
      return '<a href="' + esc(clean) + '" target="_blank" rel="noopener noreferrer">' + esc(clean) + '</a>' + esc(tail);
    }).join('');
  }
  function announcementLink(url, label, cls) {
    return /^https?:\/\//i.test(url || '') ? '<a class="' + cls + '" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + label + ' ↗</a>' : '';
  }

  async function loadAnnouncements(announcementId) {
    var list = document.getElementById('announcementsList');
    if (!list) return;
    list.innerHTML = '<div class="empty-state compact">加载中...</div>';
    var createBtn = document.getElementById('createAnnouncementBtn');
    if (createBtn) createBtn.style.display = currentUser && currentUser.role === 'super_admin' ? '' : 'none';
    try {
      var data = await api('/api/announcements/');
      _announcementItems = data.items || [];
      if (!_announcementItems.length) { list.innerHTML = '<div class="empty-state compact">暂无公告</div>'; return; }
      list.innerHTML = _announcementItems.map(function (a) {
        var id = Number(a.id);
        var avatar = a.publisher_avatar ? '<img src="' + esc(a.publisher_avatar) + '" class="ai-avatar" onclick="showUserPublic(' + Number(a.publisher_id) + ')" title="查看发布者主页" alt="">' : '<span class="ai-avatar-placeholder" onclick="showUserPublic(' + Number(a.publisher_id) + ')" title="查看发布者主页">' + esc((a.publisher_name || '?').charAt(0).toUpperCase()) + '</span>';
        var admin = currentUser && currentUser.role === 'super_admin';
        var controls = admin ? '<button class="ai-control" onclick="toggleAnnouncementPopup(' + id + ')">' + (a.is_popup ? '关闭弹窗' : '设为弹窗') + '</button><button class="ai-control" onclick="editAnnouncement(' + id + ')">编辑</button>' : '';
        if (admin || (currentUser && currentUser.id === a.publisher_id)) controls += '<button class="ai-delete" onclick="deleteAnnouncement(' + id + ')" title="删除公告">' + iconSvg('trash') + '</button>';
        return '<div class="announcement-item" id="announcement-' + id + '"><div class="ai-header">' + avatar + '<span class="ai-title">' + esc(a.title) + '</span>' + (a.is_popup ? '<span class="ai-badge">首页弹窗中</span>' : '') + controls + '</div><div class="ai-content">' + announcementText(a.content) + '</div>' + announcementLink(a.external_url, '打开关联链接', 'ai-link') + '<div class="ai-time">' + esc(a.created_at) + '</div></div>';
      }).join('');
      if (announcementId) {
        var target = document.getElementById('announcement-' + Number(announcementId));
        if (target) requestAnimationFrame(function () { target.scrollIntoView({ block: 'center' }); });
      }
    } catch (e) { list.innerHTML = '<div class="empty-state compact">加载失败</div>'; }
  }

  function editAnnouncement(id) {
    var item = _announcementItems.find(function (a) { return a.id === id; });
    if (item) showAnnouncementEditor(item);
  }
  async function toggleAnnouncementPopup(id) {
    var item = _announcementItems.find(function (a) { return a.id === id; });
    if (!item) return;
    try { await api('/api/announcements/' + id + '/', { method: 'PATCH', body: { is_popup: !item.is_popup } }); loadAnnouncements(); }
    catch (err) { alert('更新失败：' + err.message); }
  }
  function showAnnouncementEditor(existing) {
    existing = existing || {};
    var overlay = document.createElement('div');
    overlay.className = 'announcement-editor-overlay';
    overlay.innerHTML = '<div class="announcement-editor-dialog" role="dialog" aria-modal="true" aria-label="' + (existing.id ? '编辑公告' : '发布公告') + '"><h3>' + (existing.id ? '编辑公告' : '发布公告') + '</h3><div class="ae-error" id="aeError" style="display:none"></div>' +
      '<label>公告标题<input type="text" id="aeTitle" maxlength="200"></label><label>公告内容<textarea id="aeContent"></textarea></label>' +
      '<label class="ae-checkbox"><input type="checkbox" id="aePopup">在首页以弹窗展示</label>' +
      '<label>弹窗精简内容（选填）<textarea id="aeSummary"></textarea></label><label>弹窗主按钮<select id="aeAction"><option value="announcements">查看完整公告</option><option value="upload">立即上传资料</option></select></label>' +
      '<label>关联外链（选填）<input type="url" id="aeUrl" maxlength="500"></label><div class="ae-actions"><button class="ae-publish">' + (existing.id ? '保存' : '发布') + '</button><button class="ae-cancel modal-close">取消</button></div></div>';
    document.body.appendChild(overlay);
    overlay.querySelector('#aeTitle').value = existing.title || '';
    overlay.querySelector('#aeContent').value = existing.content || '';
    overlay.querySelector('#aePopup').checked = !!existing.is_popup;
    overlay.querySelector('#aeSummary').value = existing.popup_summary || '';
    overlay.querySelector('#aeAction').value = existing.popup_action || 'announcements';
    overlay.querySelector('#aeUrl').value = existing.external_url || '';
    overlay.querySelector('.ae-publish').onclick = function () { submitAnnouncement(this, existing.id); };
    overlay.querySelector('.ae-cancel').onclick = function () { _removeOverlay(overlay); };
    lockScroll(); _pushModalHistory(overlay);
  }
  async function submitAnnouncement(btn, id) {
    var overlay = btn.closest('.announcement-editor-overlay');
    var body = { title: overlay.querySelector('#aeTitle').value.trim(), content: overlay.querySelector('#aeContent').value.trim(), is_popup: overlay.querySelector('#aePopup').checked, popup_summary: overlay.querySelector('#aeSummary').value.trim(), popup_action: overlay.querySelector('#aeAction').value, external_url: overlay.querySelector('#aeUrl').value.trim() };
    var errEl = overlay.querySelector('#aeError');
    if (!body.title || !body.content) { errEl.textContent = '请输入公告标题和内容'; errEl.style.display = 'block'; return; }
    btn.disabled = true;
    try { await api('/api/announcements/' + (id ? id + '/' : ''), { method: id ? 'PATCH' : 'POST', body: body }); _removeOverlay(overlay); loadAnnouncements(); }
    catch (err) { errEl.textContent = err.message; errEl.style.display = 'block'; btn.disabled = false; }
  }

  var _pendingAnnouncementPopup = null;
  var _announcementPopupTimer = null;
  function announcementForegroundOpen() {
    var nodes = document.querySelectorAll('#loginModal, #registerModal, #forgotPwdModal, #resetPwdModal, #uploadModal, #navDrawer, #notifDrawer, [class*="overlay"], [role="dialog"], .appearance-panel');
    return Array.from(nodes).some(function (el) {
      var style = getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
    });
  }
  function maybeOfferAnnouncementPopup(popup) {
    if (!popup || !popup.id) { _pendingAnnouncementPopup = null; return; }
    _pendingAnnouncementPopup = popup;
    clearTimeout(_announcementPopupTimer);
    function attempt() {
      if (_pendingAnnouncementPopup !== popup) return;
      var home = document.getElementById('homeView');
      if (!home || !home.classList.contains('active')) { _pendingAnnouncementPopup = null; return; }
      try { if (sessionStorage.getItem('bnusparks_popup_closed_' + popup.id) || localStorage.getItem('bnusparks_popup_muted_' + popup.id)) { _pendingAnnouncementPopup = null; return; } } catch (e) { /* storage may be disabled */ }
      if (!window._bnusparksReady || (window.BnuTutorial && window.BnuTutorial.isOpen()) || announcementForegroundOpen()) {
        _announcementPopupTimer = setTimeout(attempt, 500); return;
      }
      _pendingAnnouncementPopup = null;
      var overlay = document.createElement('div');
      overlay.className = 'announcement-popup-overlay';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-labelledby', 'announcementPopupTitle');
      overlay.innerHTML = '<section class="announcement-popup"><header class="announcement-popup-header"><span class="announcement-popup-pill">站内公告</span><time>' + esc(String(popup.created_at || '').slice(0, 10)) + '</time><button type="button" class="announcement-popup-close" aria-label="关闭公告">×</button></header><h2 id="announcementPopupTitle">' + esc(popup.title) + '</h2><div class="announcement-popup-body">' + announcementText(popup.popup_summary || popup.content) + '</div><footer class="announcement-popup-actions">' +
        (popup.popup_action === 'upload' ? '<button type="button" class="ap-primary" data-action="upload">立即上传资料</button><button type="button" data-action="announcements">查看完整公告</button>' : '<button type="button" class="ap-primary" data-action="announcements">查看完整公告</button>') + announcementLink(popup.external_url, '查看关联推文', 'ap-link') + '<button type="button" class="ap-mute" data-action="mute">不再提醒</button></footer></section>';
      document.body.appendChild(overlay);
      lockScroll(); _pushModalHistory(overlay);
      function close(navigate, muted, fromPopstate) {
        if (!overlay.isConnected) return;
        try { sessionStorage.setItem('bnusparks_popup_closed_' + popup.id, '1'); if (muted) localStorage.setItem('bnusparks_popup_muted_' + popup.id, '1'); } catch (e) { /* optional storage */ }
        overlay.remove(); unlockScroll();
        if (navigate && history.state && history.state._modal) {
          history.replaceState({ _bnusparks: true, view: 'home', scrollY: 0 }, '', '/');
          _replaceNextPush = true;
        }
        if (fromPopstate) { if (typeof deactivateDialog === 'function') deactivateDialog(overlay); }
        else { _popModalHistory(overlay); }
        if (navigate === 'announcements') showAnnouncements(popup.id);
        if (navigate === 'upload') { if (!currentUser) _replaceNextPush = false; openCourseSearchUpload(); }
      }
      overlay._closeAnnouncementPopup = close;
      overlay.querySelector('.announcement-popup-close').onclick = function () { close(); };
      overlay.addEventListener('click', function (event) {
        if (event.target === overlay) { close(); return; }
        var button = event.target.closest('[data-action]');
        if (!button) return;
        var action = button.dataset.action;
        close(action === 'mute' ? null : action, action === 'mute');
      });
    }
    attempt();
  }
  function checkAndOfferAnnouncementPopup() {
    return api('/api/announcements/?popup_only=1').then(function (data) { maybeOfferAnnouncementPopup(data.popup); }).catch(function () {});
  }

  async function deleteAnnouncement(aid) {
    if (!confirm('确定删除此公告？')) return;
    try {
      await api('/api/announcements/' + aid + '/', { method: 'DELETE' });
      loadAnnouncements();
    } catch (err) {
      alert('删除失败：' + err.message);
    }
  }

  /* ═══════════════════════════════════════════════════════════
     Iter 7: 首页上传按钮 + 物质支持
     ═══════════════════════════════════════════════════════════ */

  // 首页与课程目录工具栏共用的「新建课程」申请入口；未登录先弹登录，
  // 与 openCourseSearchUpload 的登录门槛保持一致。
  function openNewCourseEntry(options) {
    if (!currentUser) { showLoginModal(); return; }
    openNewCourse(options);
  }

  // 首页可以在 explorer 尚未加载时打开上传弹窗；新建课程入口需要等待完整 feature。
  function openNewCourse(options) {
    var ready = Promise.resolve();
    if (typeof showNewCourse !== 'function' && typeof ensureFeature === 'function') {
      ready = ensureFeature('explorer');
    }
    ready.then(function() {
      if (typeof loadCourseTree === 'function' && (typeof courseTree === 'undefined' || !courseTree)) {
        return loadCourseTree();
      }
    }).then(function() {
      if (typeof showNewCourse !== 'function') throw new Error('新建课程模块未就绪');
      showNewCourse(options);
    }).catch(function() {
      alert('新建课程模块加载失败，请刷新重试。');
    });
  }

  // 从搜索浮层切换到新建课程时，不能调用 _removeOverlay：它会 history.back()，
  // 而懒加载完成后的 showNewCourse() 又会 pushState，二者竞态会把新建课程页切回首页。
  function openNewCourseFromSearch(button) {
    var overlay = button && button.closest('.search-overlay');
    if (overlay) {
      var returnState = overlay._bnusparksReturnState;
      overlay.remove();
      unlockScroll();
      if (typeof deactivateDialog === 'function') deactivateDialog(overlay);
      // 当前仍停在浮层 history entry，直接替换回进入浮层前的页面，避免异步 popstate。
      if (history.state && history.state._modal) {
        var restored = returnState && returnState._bnusparks
          ? returnState
          : { _bnusparks: true, view: 'home', scrollY: 0 };
        var restoredUrl = typeof routeToPath === 'function'
          ? routeToPath(restored.view, restored) : null;
        history.replaceState(restored, '', restoredUrl || location.pathname);
      }
    }
    openNewCourse();
  }

  function openCourseSearchUpload(options) {
    if (!currentUser) { showLoginModal(); return; }
    var ready = window.BnuUploadWorkspace && typeof window.BnuUploadWorkspace.open === 'function'
      ? Promise.resolve()
      : (typeof ensureFeature === 'function' ? ensureFeature('upload') : Promise.resolve());
    ready.then(function() {
      if (!window.BnuUploadWorkspace || typeof window.BnuUploadWorkspace.open !== 'function') {
        throw new Error('上传工作区未就绪');
      }
      window.BnuUploadWorkspace.open(options || {});
    }).catch(function() {
      alert('上传页面加载失败，请刷新重试。');
    });
  }

  /* ═══════════════════════════════════════════════════════════
     Iter 7: Footer 显示控制
     ═══════════════════════════════════════════════════════════ */

  function _updateFooterVisibility(viewName) {
    // v=160：仅首页显示完整 footer（品牌+三列+备案号行）；
    // 其余页面只保留备案号一行（compact），footer 元素仍占位 → sticky 钉底不受影响
    var footer = document.getElementById('siteFooter');
    if (!footer) return;
    var isHome = viewName === 'home';
    footer.classList.toggle('compact', !isHome);
    // v=163：非首页 footer 再往下沉——内容不足一屏时沉到首屏之下，
    // 正常浏览不向下翻动就看不到，下滑即出现（给短页面滚动反馈）
    document.body.classList.toggle('footer-pushed', !isHome);
  }

  function returnToPreviousView() {
    if (!returnState) return;
    const sv = returnState.scrollY;
    const view = returnState.view;
    const rankingType = returnState.rankingType;
    const trendingMetric = returnState.trendingMetric;
    const trendingDays = returnState.trendingDays;
    returnState = null;
    if (view === 'rankings') showTopDownloaded(sv, rankingType, trendingMetric, trendingDays);
    else if (view === 'recentAll') showRecentAll(sv);
    else showHome(sv);
  }

  function showHome(restoreScrollY) {
    // 首页统计不再阻塞视图展示；切回首页时复用 API 内存缓存/进行中的请求。
    // 紧凑首页由 loadCompactHome 统一加载 limit=8 的统计，避免刷新时重复请求
    // 默认统计接口；宽版首页仍保留原有统计加载。
    var isCompactHome = document.body && document.body.dataset.homeLayout === 'compact';
    if (!isCompactHome && typeof loadStats === 'function') loadStats();
    if (typeof loadCompactHome === 'function') loadCompactHome();
    var homeState = typeof getCompactHomeViewState === 'function' ? getCompactHomeViewState() : {};
    pushViewState('home', homeState, _initialNav);
    _initialNav = false;
    returnState = null;
    if (restoreScrollY) {
      switchView('home', true);
      requestAnimationFrame(function(){ window.scrollTo({top: restoreScrollY}); });
    } else {
      switchView('home');
    }
    updateSidebar('home');
    if (!isCompactHome && currentUser) checkAndOfferAnnouncementPopup();
  }

  function showExplorerPath(path) {
    if (typeof _directCourse !== 'undefined') _directCourse = null;
    var nextPath = Array.isArray(path) && path.length ? path.slice() : ['通识课'];
    if (nextPath[0] === '公共课') nextPath[0] = '通识课';
    pushViewState('explorer', { expPath: nextPath });
    switchView('explorer');
    updateSidebar('allCourses');
    var render = function() {
      expPath = nextPath.slice();
      if (typeof getNode === 'function' && !getNode(expPath)) {
        expPath = [expPath[0] === '专业课' ? '专业课' : '通识课'];
        if (typeof pushViewState === 'function') pushViewState('explorer', { expPath: [...expPath] }, true);
      }
      renderExplorer();
      if (currentUser && typeof loadCourseFavorites === 'function') {
        loadCourseFavorites().then(function() {
          var explorer = document.getElementById('explorerView');
          if (explorer && explorer.classList.contains('active')) renderExplorer();
        });
      }
    };
    var content = document.getElementById('explorerContent');
    if (content) content.innerHTML = '<div class="empty-state compact">课程目录加载中…</div>';
    var ready = Promise.resolve();
    if (typeof ensureFeature === 'function' &&
        !(window._bnusparksFeatureReady && window._bnusparksFeatureReady.explorer)) {
      ready = ensureFeature('explorer');
    }
    return ready.then(function() {
      if (typeof loadCourseTree === 'function' && (typeof courseTree === 'undefined' || !courseTree)) {
        return loadCourseTree();
      }
    }).then(function() {
      render();
      return true;
    }).catch(function() {
      if (content) content.innerHTML = '<div class="empty-state compact">课程模块加载失败，请刷新重试。</div>';
      return false;
    });
  }

  function showExplorer(type) {
    return showExplorerPath([type || '通识课']);
  }

  // ── 资料区入口与两种浏览方式 ──────────────────────────────
  var SCOPE_POSITIONS_KEY = 'bnusparks_course_positions';

  function getMaterialBrowseMode() {
    var appearance = typeof getBnuAppearance === 'function' ? getBnuAppearance() : null;
    return appearance && appearance.material_browse_mode === 'plaza' ? 'plaza' : 'directory';
  }

  function readScopePositions() {
    var empty = { lastRange: '通识课', directory: {}, plaza: {} };
    try {
      var stored = JSON.parse(sessionStorage.getItem(SCOPE_POSITIONS_KEY) || '');
      if (!stored || typeof stored !== 'object') return empty;
      stored.lastRange = stored.lastRange === '专业课' ? '专业课' : '通识课';
      stored.directory = stored.directory || {};
      stored.plaza = stored.plaza || {};
      return stored;
    } catch (e) {
      return empty;
    }
  }

  function writeScopePositions(state) {
    try { sessionStorage.setItem(SCOPE_POSITIONS_KEY, JSON.stringify(state)); } catch (e) { /* 会话存储不可用时只保留当前页面 */ }
  }

  function saveScopePosition(mode, range, payload) {
    var state = readScopePositions();
    state.lastRange = range === '专业课' ? '专业课' : '通识课';
    state[mode][state.lastRange] = payload;
    writeScopePositions(state);
  }

  function getScopePosition(mode, range) {
    return readScopePositions()[mode][range] || null;
  }

  function setLastCourseRange(range) {
    var state = readScopePositions();
    state.lastRange = range === '专业课' ? '专业课' : '通识课';
    writeScopePositions(state);
  }

  function getLastCourseRange() {
    return readScopePositions().lastRange;
  }

  function browseSwitcherHtml(mode, range) {
    var rangeButton = function (value) {
      var active = range === value;
      var label = typeof displayCategoryLabel === 'function' ? displayCategoryLabel(value) : value;
      return '<button type="button" class="browse-switch-btn' + (active ? ' is-active' : '') +
        '" data-browse-range="' + value + '" aria-pressed="' + active + '">' + label + '</button>';
    };
    var modeButton = function (value, label) {
      var active = mode === value;
      return '<button type="button" class="browse-switch-btn' + (active ? ' is-active' : '') +
        '" data-browse-mode="' + value + '" aria-pressed="' + active + '">' + label + '</button>';
    };
    return '<div class="browse-switcher" role="group" aria-label="课程范围">' +
        rangeButton('通识课') + rangeButton('专业课') +
      '</div>' +
      '<div class="browse-switcher" role="group" aria-label="资料浏览方式">' +
        modeButton('directory', '课程目录') + modeButton('plaza', '资料广场') +
      '</div>';
  }

  function bindBrowseSwitcher(host, handlers) {
    host.querySelectorAll('[data-browse-range]').forEach(function (button) {
      button.addEventListener('click', function () {
        if (handlers && handlers.range) handlers.range(button.getAttribute('data-browse-range'));
      });
    });
    host.querySelectorAll('[data-browse-mode]').forEach(function (button) {
      button.addEventListener('click', function () {
        if (handlers && handlers.mode) handlers.mode(button.getAttribute('data-browse-mode'));
      });
    });
  }

  function fetchDefaultNavigationPath(courseType) {
    var url = '/api/courses/navigation/?course_type=' + encodeURIComponent(courseType);
    if (typeof appendPeekEduParam === 'function') url = appendPeekEduParam(url);
    return api(url)
      .then(function (data) {
        return (data.path || []).map(function (level) { return level.name; });
      });
  }

  function navigateDirectoryToRange(range) {
    setLastCourseRange(range);
    var saved = getScopePosition('directory', range);
    var usable = saved && Array.isArray(saved.path) && saved.path.length;
    if (usable && (typeof courseTree === 'undefined' || !courseTree || getNode(saved.path))) {
      return showExplorerPath(saved.path);
    }
    if (range === '通识课') return showExplorerPath(['通识课']);
    return fetchDefaultNavigationPath('major')
      .then(function (path) { return showExplorerPath(path.length ? path : ['专业课']); })
      .catch(function () { return showExplorerPath(['专业课']); });
  }

  function showAllCourses(type) {
    if (type === '通识课' || type === '专业课') {
      setLastCourseRange(type);
      if (getMaterialBrowseMode() === 'plaza' && typeof ensureFeature === 'function') {
        return ensureFeature('plaza').then(function () {
          return window.BnuPlaza.show({ courseType: type });
        }).catch(function () { return showExplorerPath([type]); });
      }
      return showExplorerPath([type]);
    }
    if (getMaterialBrowseMode() === 'plaza' && typeof ensureFeature === 'function') {
      return ensureFeature('plaza').then(function () {
        return window.BnuPlaza.show({});
      }).catch(function () {
        return showExplorerPath([getLastCourseRange()]);
      });
    }
    return navigateDirectoryToRange(getLastCourseRange());
  }

  // 我的课程：timetable.js 为懒加载模块，这里统一做「认证 → 激活视图 → 确保加载」
  // 先激活路由再等懒加载，避免手机首次从底栏进入时看起来没有响应。
  var _ttNavPromise = null;

  function ttActivateRoute(writeHistory, targetUserId) {
    if (typeof switchView === 'function') switchView('timetable');
    if (typeof updateSidebar === 'function') updateSidebar('timetable');
    if (writeHistory && typeof pushViewState === 'function') {
      pushViewState('timetable', targetUserId ? { userId: targetUserId } : {});
    }
    if (typeof _updateFooterVisibility === 'function') _updateFooterVisibility('timetable');
  }

  function ttShowModuleError(targetUserId) {
    ttActivateRoute(false, targetUserId);
    var shell = document.getElementById('ttShell');
    if (shell) shell.innerHTML = '<div class="empty-state compact">课表模块加载失败，请刷新重试。</div>';
  }

  function ttEnterTimetableModule(targetUserId, skipHistory) {
    if (typeof showTimetable === 'function') {
      showTimetable(!!skipHistory, targetUserId || null);
      return Promise.resolve(true);
    }
    ttActivateRoute(!skipHistory, targetUserId);
    if (typeof ensureFeature !== 'function') {
      ttShowModuleError(targetUserId);
      return Promise.resolve(false);
    }
    return ensureFeature('timetable').then(function () {
      if (typeof showTimetable === 'function') {
        // 路由已经在懒加载开始时写入，避免重复压入一条 timetable 历史记录。
        showTimetable(true, targetUserId || null);
        return true;
      }
      ttShowModuleError(targetUserId);
      return false;
    }).catch(function () {
      ttShowModuleError(targetUserId);
      return false;
    });
  }

  function ttNavTimetable(targetUserId, skipHistory) {
    var hasToken = getAuthToken();
    var authReady = window._bnusparksAuthReady;
    if (!currentUser && hasToken && authReady) {
      if (!_ttNavPromise) {
        _ttNavPromise = Promise.resolve(authReady).then(function () {
          return ttEnterTimetableModule(targetUserId, skipHistory);
        });
        _ttNavPromise.then(function () { _ttNavPromise = null; }, function () { _ttNavPromise = null; });
      }
      return _ttNavPromise;
    }
    return ttEnterTimetableModule(targetUserId, skipHistory);
  }

  // ── Sidebar ──
  document.querySelectorAll('.side-nav a').forEach(a => {
    a.addEventListener('click', (e) => {
      const view = a.dataset.view;
      if (!view) return;
      e.preventDefault();
      if (view === 'home') showHome();
      else if (view === 'general') showExplorer('通识课');
      else if (view === 'major' || view === 'allCourses') showAllCourses();
      else if (view === 'qa') showQa();
      else if (view === 'about') showAbout('introduction');
      else if (view === 'admin') showAdminPanel();
      else if (view === 'leaderboard') showLeaderboard();
      else if (view === 'timetable') ttNavTimetable();
    });
  });

  // ── Mobile Drawer links ──
  document.querySelectorAll('.mobile-drawer a').forEach(a => {
    a.addEventListener('click', (e) => {
      const view = a.dataset.view;
      if (!view) return;
      e.preventDefault();
      if (view === 'home') showHome();
      else if (view === 'general') showExplorer('通识课');
      else if (view === 'major' || view === 'allCourses') showAllCourses();
      else if (view === 'qa') showQa();
      else if (view === 'about') showAbout('introduction');
      else if (view === 'admin') showAdminPanel();
      else if (view === 'leaderboard') showLeaderboard();
      else if (view === 'timetable') ttNavTimetable();
      drawer.classList.remove('open');
    });
  });
