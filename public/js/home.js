/* BNU Sparks · 紧凑首页
 * 首页只消费真实接口；请求按用户 ID + 认证代次隔离，失败态与真实空数据分开显示。
 */
(function () {
  'use strict';

  var _compactRequest = null;
  // 同一账号的首页二次进入使用 stale-while-revalidate：保留已有内容，
  // 后台刷新只校准数据，不再把推荐/榜单当成新内容重新闪入。
  var _compactReadyKey = null;
  var _recommendationRefreshIndex = 0;
  var _compactData = {
    stats: null, announcements: [], campus: [], campusPayload: null, campusExpanded: false, recommendations: [], recommendationMeta: null, recommendationPageMeta: null, groupQr: null,
    discoveryKind: 'recent', hotKind: 'download', feedKind: 'recommend', feedKindExplicit: false,
  };

  function htmlEscape(value) {
    return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function plainText(value) {
    var node = document.createElement('div');
    node.innerHTML = String(value || '');
    return (node.textContent || node.innerText || '').replace(/\s+/g, ' ').trim();
  }

  function currentContext() {
    var user = typeof currentUser !== 'undefined' && currentUser ? currentUser : null;
    return { userId: user && user.id ? String(user.id) : null, generation: Number(window._bnuAuthGeneration || 0) };
  }

  function restoreCompactViewState() {
    var state = typeof getPersistedViewState === 'function' ? getPersistedViewState() : null;
    if (!state || state.view !== 'home') return;
    if (state.homeDiscoveryKind === 'recent' || state.homeDiscoveryKind === 'download' || state.homeDiscoveryKind === 'favorite' || state.homeDiscoveryKind === 'trending') {
      _compactData.discoveryKind = state.homeDiscoveryKind;
    }
    if (state.homeHotKind === 'download' || state.homeHotKind === 'favorite' || state.homeHotKind === 'trending') {
      _compactData.hotKind = state.homeHotKind;
    }
    if (state.homeFeedKindExplicit && (['recommend', 'recent', 'download', 'favorite', 'trending'].indexOf(state.homeFeedKind) !== -1)) {
      _compactData.feedKind = state.homeFeedKind;
      _compactData.feedKindExplicit = true;
    }
    if (typeof state.homeCampusExpanded === 'boolean') _compactData.campusExpanded = state.homeCampusExpanded;
  }

  window.getCompactHomeViewState = function () {
    return {
      homeDiscoveryKind: _compactData.discoveryKind,
      homeHotKind: _compactData.hotKind,
      homeFeedKind: _compactData.feedKind,
      homeFeedKindExplicit: !!_compactData.feedKindExplicit,
      homeCampusExpanded: !!_compactData.campusExpanded,
    };
  };

  function contextKey(context) {
    return (context.userId || 'guest') + ':' + context.generation;
  }

  function isCurrent(context) {
    var now = currentContext();
    return now.userId === context.userId && now.generation === context.generation;
  }

  function isMobileHome() {
    return !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);
  }

  function icon(name, filled) {
    if (window.ICONS && window.ICONS[filled ? 'starFilled' : name]) return window.ICONS[filled ? 'starFilled' : name];
    return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="' + (filled ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polygon points="12,2 15.5,8.5 22,9.5 17,14 18.5,21 12,17.5 5.5,21 7,14 2,9.5 8.5,8.5"/></svg>';
  }

  function homeBookmark(filled) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="' + (filled ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M5 5q0-2 2-2h10q2 0 2 2v16l-7-4-7 4Z"/></svg>';
  }

  function materialTypeLabel(value) {
    var labels = { textbook: '课本', exercise: '习题', exam: '真题', lecture: '课件', note: '笔记', summary: '汇总' };
    return labels[value] || value || '资料';
  }

  // 推荐卡是四列横向队列，标题不能用无界文件名把卡片撑高或挤窄。
  // 按 Unicode 字符截断，避免中文、英文扩展字符和 emoji 被半截切开；完整标题
  // 仍通过 title/aria-label 保留给悬停与辅助技术，不改变资料详情页的原始标题。
  var COMPACT_RECOMMENDATION_TITLE_LIMIT = 36;

  function compactRecommendationTitle(value) {
    var full = String(value == null ? '' : value).replace(/\s+/g, ' ').trim() || '未命名资料';
    var chars = Array.from(full);
    var display = chars.length > COMPACT_RECOMMENDATION_TITLE_LIMIT
      ? chars.slice(0, COMPACT_RECOMMENDATION_TITLE_LIMIT - 1).join('') + '…'
      : full;
    return { display: htmlEscape(display), full: htmlEscape(full) };
  }

  function recentMetaMarkup(item) {
    var course = item.course_name || item.course_code || '未分类';
    var uploader = item.uploader_name || '匿名';
    return '<span class="h8-course-meta">' + htmlEscape(course) + '</span><span class="h8-meta-sep" aria-hidden="true"> · </span><span class="h8-uploader">' + htmlEscape(uploader) + '</span>';
  }

  function materialMarkup(item, options) {
    var id = Number(item.id) || 0;
    var favorite = !!item.is_favorited;
    var knownFavorite = typeof item.is_favorited === 'boolean';
    var showFavoriteCount = !!(options && typeof options === 'object' && options.metric === 'favorite');
    var metricLabel = options && options.metric === 'trending' && Number(item.trend_score) > 0 ? '热度 ' + Number(item.trend_score) : showFavoriteCount && item.favorite_count != null ? item.favorite_count + ' 次收藏' : (item.download_count != null ? item.download_count + ' 次下载' : '');
    var parts = [item.course_name || item.course_code || '未分类', item.uploader_name, metricLabel].filter(Boolean);
    var mark = window.bnuFileMarkHtml(item.file_extension || item.file_name || item.filename || '');
    var label = knownFavorite ? (favorite ? '取消收藏' : '收藏资料') : '收藏或取消收藏';
    return '<article class="home-material" data-material-id="' + id + '">' + mark +
      '<div class="home-material-main"><a href="/file/' + id + '" data-material-link="' + id + '">' + htmlEscape(item.title || '未命名资料') + '</a><small>' + htmlEscape(parts.join(' · ')) + '</small></div>' +
      '<div class="home-material-actions"><button type="button" class="home-material-action compact-material-favorite' + (favorite ? ' is-favorited' : '') + '" data-favorite-id="' + id + '" aria-label="' + label + '">' + homeBookmark(favorite) + '</button>' +
      '<button type="button" class="home-material-action" data-download-id="' + id + '" aria-label="下载资料">' + (window.ICONS && window.ICONS.download || '↓') + '</button></div></article>';
  }

  function materialFromItem(item) {
    return {
      id: item.id, title: item.title || '', course_code: item.course_code || '', course_name: item.course_name || '',
      file_type: item.file_type || '', file_name: item.file_name || '',
    };
  }

  function setHostError(host, label, retryKind) {
    if (!host) return;
    host.removeAttribute('aria-busy');
    host.innerHTML = '<div class="compact-error"><span>' + htmlEscape(label) + '</span><button type="button" data-compact-retry="' + htmlEscape(retryKind) + '">重试</button></div>';
  }

  // v306：渲染结果与当前 DOM 一致时跳过赋值（回首页/resize 不重播动效）；
  // 有变化才替换，并在替换「之前」探测骨架预态（数据首到→无动画直接呈现，
  // 内容→内容→整块 swap），探测逻辑见 app.js revealListItems。
  function renderHtmlWithMotion(host, html, animate) {
    if (!host) return;
    if (host.innerHTML === html) return;
    var isInitialLoad = !!host.querySelector('.h8-skeleton-card, .h8-skeleton-row, .compact-loading');
    host.innerHTML = html;
    if (animate !== false && typeof revealListItems === 'function') revealListItems(host, isInitialLoad);
    else host.removeAttribute('aria-busy');
  }

  function formatCardNo(course) {
    var num = Number(course && course.id) || 0;
    return num > 0 ? 'No. ' + String(num).padStart(4, '0') : '';
  }

  var _guestStackCourses = [];
  var _guestStackOrder = [];
  var _guestStackBusy = false;

  function guestIndexCardMarkup(course, pos, originalIndex) {
    var posClass = pos === 0 ? 'index-front' : pos === 1 ? 'index-middle' : 'index-back';
    var metaParts = [course.college || '通识课程', course.course_type_label || '课程', (course.material_count || 0) + ' 份资料'].filter(Boolean);
    var typeItems = Array.isArray(course.type_counts) && course.type_counts.length
      ? '<div class="index-counts">' + course.type_counts.map(function (t) {
          return '<span>' + htmlEscape(t.name) + '<b>' + Number(t.count || 0) + '</b></span>';
        }).join('') + '</div>'
      : '<div>暂无细分资料统计</div>';
    var updateParts = [];
    if (course.last_updated) updateParts.push('最近更新 ' + course.last_updated);
    if (Number(course.contributors) > 0) updateParts.push(course.contributors + ' 位同学贡献');
    return '<div class="index-card ' + posClass + '" role="button" tabindex="0" data-stack-pos="' + pos + '" data-guest-stack-idx="' + originalIndex + '">' +
      '<div class="index-head"><code>' + htmlEscape(course.code) + '</code><span class="index-peek-name">' + htmlEscape(course.name) + '</span><small>' + htmlEscape(formatCardNo(course)) + '</small></div>' +
      '<div class="index-body">' +
        '<div class="index-title">' + htmlEscape(course.name) + '</div>' +
        '<div>' + htmlEscape(metaParts.join(' · ')) + '</div>' +
        typeItems +
        (updateParts.length ? '<div class="index-submeta">' + htmlEscape(updateParts.join(' · ')) + '</div>' : '') +
      '</div>' +
      '<small class="index-note">登录后查看整门课的资料</small>' +
    '</div>';
  }

  function applyGuestStackOrder() {
    var stack = document.getElementById('guestCatalogStack');
    if (!stack || !_guestStackOrder.length) return;
    var cards = Array.prototype.slice.call(stack.querySelectorAll('.index-card[data-guest-stack-idx]'));
    cards.forEach(function (card) {
      var idx = Number(card.getAttribute('data-guest-stack-idx'));
      var pos = _guestStackOrder.indexOf(idx);
      if (pos === -1) return;
      card.setAttribute('data-stack-pos', String(pos));
      card.classList.remove('index-front', 'index-middle', 'index-back');
      card.classList.add(pos === 0 ? 'index-front' : pos === 1 ? 'index-middle' : 'index-back');
    });
    var posLabel = stack.querySelector('.guest-stack-pos');
    if (posLabel) posLabel.textContent = String((_guestStackOrder[0] || 0) + 1);
  }

  function cycleGuestCatalogStack(step, targetIdx) {
    if (_guestStackOrder.length <= 1) return;
    if (typeof targetIdx === 'number') {
      var pos = _guestStackOrder.indexOf(targetIdx);
      if (pos > 0) _guestStackOrder = _guestStackOrder.slice(pos).concat(_guestStackOrder.slice(0, pos));
    } else if (step < 0) {
      _guestStackOrder = [_guestStackOrder[_guestStackOrder.length - 1]].concat(_guestStackOrder.slice(0, -1));
    } else {
      _guestStackOrder = _guestStackOrder.slice(1).concat([_guestStackOrder[0]]);
    }
    applyGuestStackOrder();
  }

  function renderGuestCatalogCards(stats, error) {
    var stack = document.getElementById('guestCatalogStack');
    var courses = stats && Array.isArray(stats.featured_courses) ? stats.featured_courses : [];
    _guestCourses = courses;
    if (stack) {
      if (error) {
        _guestStackCourses = [];
        _guestStackOrder = [];
        stack.innerHTML = '<div class="index-card index-front"><div class="index-head"><code>BNU SPARKS</code><small>课程索引</small></div><div class="index-body"><div class="index-title">课程资料库</div><div>数据暂时无法读取，请稍后重试。</div></div><small class="index-note">登录后查看整门课的资料</small></div>';
      } else if (!courses.length) {
        _guestStackCourses = [];
        _guestStackOrder = [];
        stack.innerHTML = '<div class="index-card index-front"><div class="index-head"><code>BNU SPARKS</code><small>课程索引</small></div><div class="index-body"><div class="index-title">等待第一份课程资料</div><div>按学院与通识分类持续收录中</div></div><small class="index-note">登录后上传或查看资料</small></div>';
      } else {
        _guestStackCourses = courses.slice(0, 3);
        _guestStackOrder = _guestStackCourses.map(function (_, index) { return index; });
        var cardsHtml = [];
        for (var pos = _guestStackOrder.length - 1; pos >= 0; pos--) {
          var idx = _guestStackOrder[pos];
          cardsHtml.push(guestIndexCardMarkup(_guestStackCourses[idx], pos, idx));
        }
        if (_guestStackOrder.length > 1) {
          cardsHtml.push(
            '<div class="guest-stack-controls">' +
              '<span class="guest-stack-hint"><b class="guest-stack-pos">1</b> / ' + _guestStackOrder.length + '</span>' +
              '<span class="guest-stack-nav">' +
                '<button type="button" data-guest-stack-step="-1" aria-label="上一张课程卡">‹</button>' +
                '<button type="button" data-guest-stack-step="1" aria-label="下一张课程卡">›</button>' +
              '</span>' +
            '</div>'
          );
        }
        stack.innerHTML = cardsHtml.join('');
      }
    }
    var grid = document.getElementById('guestHotCourses');
    if (grid) {
      if (error) {
        grid.innerHTML = '<p class="compact-empty">热门课程暂时无法读取。<button type="button" data-compact-retry="stats">重试</button></p>';
      } else if (!courses.length) {
        grid.innerHTML = '<p class="compact-empty">暂无可展示的热门课程</p>';
      } else {
        var tones = ['rose', 'sky', 'sage', 'ochre', 'lavender', 'teal'];
        grid.innerHTML = courses.slice(0, 6).map(function (c, idx) {
          var sub = [c.college || '通识课程', (Number(c.material_count) || 0) + ' 份资料'];
          if (Number(c.total_downloads) > 0) sub.push(Number(c.total_downloads) + ' 次下载');
          return '<button type="button" class="kind ' + tones[idx % tones.length] + '" data-guest-course="' + idx + '">' +
            '<span class="kind-code">' + htmlEscape(c.code || 'COURSE') + '</span>' +
            '<svg class="kind-lock ui-icon" aria-label="需登录" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><use href="#ui-icon-lock"></use></svg>' +
            '<strong>' + htmlEscape(c.name || c.code) + '</strong>' +
            '<small>' + htmlEscape(sub.join(' · ')) + '</small>' +
          '</button>';
        }).join('');
      }
    }
  }

  function renderCompactStats(stats, error, options) {
    var animate = !options || options.animate !== false;
    var fields = ['total_courses', 'total_files', 'total_users', 'college_with_data_count'];
    document.querySelectorAll('#homeView [data-stat]').forEach(function (element) {
      var value = stats && stats[element.getAttribute('data-stat')];
      if (typeof value === 'number' && typeof animateCount === 'function') animateCount(element, value, animate);
      else element.textContent = typeof value === 'number' ? value : '—';
    });
    renderGuestCatalogCards(stats, error);
    if (error) {
      var note = document.getElementById('compactDataNote');
      if (note) note.innerHTML = '<span>平台统计暂时无法读取。</span> <button type="button" data-compact-retry="stats">重试</button>';
    }
    fields.forEach(function (field) {
      var element = document.querySelector('#compactStats [data-stat="' + field + '"]');
      if (element && (!stats || typeof stats[field] !== 'number')) element.textContent = '—';
    });
  }

  function updateHelperVisibility() {
    var helper = document.querySelector('.compact-announce-campus');
    var announcement = document.querySelector('.compact-announcement-block');
    var campus = document.querySelector('.compact-campus-block');
    if (helper) helper.hidden = !!(announcement && announcement.hidden && campus && campus.hidden);
  }

  function syncCompactTopState() {
    var top = document.getElementById('compactTopPanel');
    var moreLink = document.getElementById('compactCampusMore');
    var expanded = !!_compactData.campusExpanded;
    if (top) {
      top.classList.toggle('is-expanded', expanded);
      top.dataset.expanded = expanded ? 'true' : 'false';
    }
    if (moreLink && !moreLink.hidden) {
      moreLink.textContent = expanded ? '收起入口 →' : '展开入口 →';
      moreLink.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    }
  }

  function setCompactTopExpanded(expanded) {
    _compactData.campusExpanded = !!expanded;
    _patchHomeViewState({ homeCampusExpanded: _compactData.campusExpanded });
    syncCompactTopState();
    renderCompactAnnouncement({ value: { items: _compactData.announcements }, error: null });
    renderCompactCampus({ value: _compactData.campusPayload || { items: _compactData.campus }, error: null });
  }

  // ── 公告卡头条轮换：首帧 = 最新公告（复用公告行解剖），后两帧 = 交流群/反馈常青内容 ──
  // 无缝循环：轨道首尾各克隆一帧，越过边缘后瞬间归位到真实帧，正反向都不回跳；
  // 支持指针拖拽换页（touch-action: pan-y，纵向滚动不受影响）。展开面板、数据刷新
  // 都会重走渲染：轮播 DOM 只在帧内容变化时重建，当前帧序号跨渲染保留（展开后
  // 轮播仍在卡片顶部原位继续）；点击促销帧跳「关于 → 联系我们」。
  var _carouselIndex = 0;
  var _carouselTimer = null;
  var _carouselHover = false;
  var _carouselBoundDoc = false;
  var _carouselReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  var _carouselInterval = 5500;
  var _carouselSnapTimer = null;
  var _carouselSuppressClick = false;

  function compactCarouselSlides(items) {
    var slides = [];
    if (items.length) {
      var item = items[0];
      var id = Number(item.id || 0);
      slides.push('<a class="h8-carousel-slide h8-carousel-notice compact-announcement-link" href="/announcements#announcement-' + id + '" data-announcement-id="' + id + '" data-tick-label="最新公告"><span class="h8-label">' + htmlEscape(String(item.created_at || '').slice(0, 10)) + '</span><strong>' + htmlEscape(item.title) + '</strong><span class="h8-carousel-excerpt">' + htmlEscape(plainText(item.content).slice(0, 100)) + '</span></a>');
    }
    // v324：常青教程帧（不进公告列表/未读计数，不用数据库伪造公告）；
    // 顺序：最新公告（如果有）→ 使用教程 → 用户群 → 意见反馈。
    // v325：用户群帧拆成两个目标——正文仍进「关于 → 联系我们」，二维码本身
    // 直开原图（与关于页「点击二维码可查看大图」同一路径），避免嵌套 a 标签。
    // 群二维码地址与缓存键来自 /api/group-qr/；过期或缺失时只保留文字提示。
    var groupQr = _compactData.groupQr;
    var groupQrUrl = groupQr && groupQr.available ? groupQr.image_url : '';
    slides.push(
      '<a class="h8-carousel-slide h8-carousel-promo h8-carousel-tutorial compact-announcement-link" href="/tutorial" data-tutorial-entry="home-carousel" data-tick-label="使用教程">' +
        '<span class="h8-carousel-visual" aria-hidden="true"><span class="h8-carousel-paper h8-carousel-paper-1"></span><span class="h8-carousel-paper h8-carousel-paper-2"></span><span class="h8-carousel-play">▶</span></span>' +
        '<span class="h8-carousel-body"><span class="h8-label">使用教程</span><strong>这些用法，值得认识一下</strong><span class="h8-carousel-text">找资料、整理课表、收藏与分享，选一组看看。</span></span>' +
        '<span class="h8-carousel-cta">打开教程 →</span></a>',
      '<div class="h8-carousel-slide h8-carousel-promo" data-tick-label="用户群"><a class="h8-carousel-body-link compact-announcement-link" href="/about" data-about-contact="1"><span class="h8-carousel-body"><span class="h8-label">用户群</span><strong>加入用户交流群</strong><span class="h8-carousel-text">' + (groupQrUrl ? '微信扫码进群，和同学、维护者直接交流。' : '群二维码正在更新，可通过邮箱或 GitHub 索取新码。') + '</span></span></a>' + (groupQrUrl ? '<a class="h8-carousel-qr-link" href="' + htmlEscape(groupQrUrl) + '" target="_blank" rel="noopener" aria-label="查看用户群二维码大图"><img class="h8-carousel-qr" src="' + htmlEscape(groupQrUrl) + '" width="88" height="88" alt="用户交流群二维码，点击查看大图" loading="lazy"></a>' : '') + '</div>',
      '<a class="h8-carousel-slide h8-carousel-promo compact-announcement-link" href="/about" data-about-contact="1" data-tick-label="意见反馈"><span class="h8-carousel-body"><span class="h8-label">反馈问卷</span><strong>意见反馈</strong><span class="h8-carousel-text">一分钟填完，问题和建议都会被认真看到。</span></span></a>'
    );
    return slides;
  }

  function _carouselHost() {
    return document.querySelector('#compactAnnouncement .h8-carousel');
  }

  // 轨道 DOM = [克隆末帧, 真实帧×N, 克隆首帧]；domIndex = 真实序号 + 1
  function _carouselRealCount(track) {
    return Math.max(track.children.length - 2, 0);
  }

  function _carouselCancelSnap() {
    if (_carouselSnapTimer) { clearTimeout(_carouselSnapTimer); _carouselSnapTimer = null; }
  }

  function _carouselSyncAria(host, track) {
    var realCount = _carouselRealCount(track);
    Array.prototype.forEach.call(track.children, function (slide, i) {
      var isClone = i === 0 || i === realCount + 1;
      var current = !isClone && i - 1 === _carouselIndex;
      slide.setAttribute('aria-hidden', isClone || !current ? 'true' : 'false');
      if (current) slide.removeAttribute('tabindex');
      else slide.setAttribute('tabindex', '-1');
    });
    var counter = host.querySelector('.h8-carousel-counter');
    if (counter) counter.textContent = (_carouselIndex + 1) + ' / ' + realCount;
    Array.prototype.forEach.call(host.querySelectorAll('.h8-carousel-ticks button'), function (tick, i) {
      if (i === _carouselIndex) tick.setAttribute('aria-current', 'true');
      else tick.removeAttribute('aria-current');
    });
  }

  // 边缘越界后的瞬间归位：关过渡 → 跳到真实帧 → 强制回流 → 恢复过渡。
  // 期间若用户开始拖拽，拖拽侧会先同步冲销这份挂起归位，不会跳帧。
  function _carouselQueueEdgeSnap(track) {
    _carouselCancelSnap();
    _carouselSnapTimer = setTimeout(function () {
      _carouselSnapTimer = null;
      track.style.transition = 'none';
      _carouselMoveTo(track, _carouselIndex + 1);
      void track.offsetWidth;
      track.style.transition = '';
    }, 370);
  }

  function _carouselMoveTo(track, domIndex) {
    track.style.transform = 'translateX(-' + domIndex * 100 + '%)';
  }

  function compactCarouselGo(index) {
    var host = _carouselHost();
    var track = host && host.querySelector('.h8-carousel-track');
    if (!track || !track.children.length) return;
    var realCount = _carouselRealCount(track);
    if (!realCount) return;
    _carouselCancelSnap();
    var prev = _carouselIndex;
    _carouselIndex = ((index % realCount) + realCount) % realCount;
    var atDom;
    if (prev === realCount - 1 && _carouselIndex === 0) {
      atDom = realCount + 1;            // 末帧再前进 → 滑入克隆首帧，落定后归位
      _carouselMoveTo(track, atDom);
      _carouselQueueEdgeSnap(track);
    } else if (prev === 0 && _carouselIndex === realCount - 1) {
      atDom = 0;                        // 首帧再后退 → 滑入克隆末帧，落定后归位
      _carouselMoveTo(track, atDom);
      _carouselQueueEdgeSnap(track);
    } else {
      atDom = _carouselIndex + 1;
      _carouselMoveTo(track, atDom);
    }
    _carouselSyncAria(host, track);
  }

  function compactCarouselRestartTimer() {
    if (_carouselTimer) { clearInterval(_carouselTimer); _carouselTimer = null; }
    var host = _carouselHost();
    if (!host || !host.isConnected) return;
    var track = host.querySelector('.h8-carousel-track');
    if (!track || track.children.length < 3) return;
    // reduced-motion 用户不自动轮换，只经刻度线/拖拽手动切换
    // v324：教程浮窗打开时暂停背后的轮播
    if (_carouselReduced.matches || _carouselHover || document.hidden || window.BnuTutorial && window.BnuTutorial.isOpen()) return;
    _carouselTimer = setInterval(function () { compactCarouselGo(_carouselIndex + 1); }, _carouselInterval);
  }

  // 指针拖拽换页：超过 6px 才算拖拽（期间接管指针、暂停自动轮换），
  // 按宽度 15%（≤72px）阈值决定翻页或弹回；拖拽后的点击一律吞掉防误触。
  function compactCarouselBindDrag(carousel, track) {
    var startX = 0, dx = 0, pointerId = null, dragging = false, baseDom = 0;
    carousel.addEventListener('dragstart', function (e) { e.preventDefault(); });
    carousel.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pointerId = e.pointerId; startX = e.clientX; dx = 0; dragging = false;
      baseDom = _carouselIndex + 1;
    });
    carousel.addEventListener('pointermove', function (e) {
      if (pointerId === null || e.pointerId !== pointerId) return;
      dx = e.clientX - startX;
      if (!dragging && Math.abs(dx) > 6) {
        dragging = true;
        carousel.classList.add('is-dragging');
        // 冲销挂起的边缘归位，让拖拽基准落在真实帧上
        if (_carouselSnapTimer) {
          _carouselCancelSnap();
          track.style.transition = 'none';
          _carouselMoveTo(track, _carouselIndex + 1);
          void track.offsetWidth;
          track.style.transition = '';
        }
        track.style.transition = 'none';
        if (carousel.setPointerCapture) { try { carousel.setPointerCapture(e.pointerId); } catch (err) {} }
        if (_carouselTimer) { clearInterval(_carouselTimer); _carouselTimer = null; }
      }
      if (dragging) track.style.transform = 'translateX(calc(' + (-baseDom * 100) + '% + ' + dx + 'px))';
    });
    function endDrag(e) {
      if (pointerId === null || (e.pointerId !== undefined && e.pointerId !== pointerId)) return;
      pointerId = null;
      if (!dragging) return;
      dragging = false;
      carousel.classList.remove('is-dragging');
      track.style.transition = '';
      var w = carousel.clientWidth || 1;
      var moved = Math.abs(dx) > Math.min(72, w * 0.15) ? (dx < 0 ? 1 : -1) : 0;
      _carouselSuppressClick = true;
      compactCarouselGo(_carouselIndex + moved);
      compactCarouselRestartTimer();
    }
    carousel.addEventListener('pointerup', endDrag);
    carousel.addEventListener('pointercancel', endDrag);
    carousel.addEventListener('click', function (e) {
      if (_carouselSuppressClick) { e.preventDefault(); e.stopPropagation(); _carouselSuppressClick = false; }
    }, true);
  }

  // 触控板双指横扫 / 横向滚轮走的是 wheel 事件（没有 pointerdown），横向占优时
  // 翻帧并 preventDefault（同时挡掉 macOS 触控板横扫误触浏览器前进/后退）；
  // 纵向占优放行页面滚动。每次手势只翻一帧：惯性尾巴由 latch 拦截，
  // 200ms 无事件视为手势结束，累积量清零后可接下一次滑动。
  function compactCarouselBindWheel(carousel) {
    var acc = 0, latch = false, idle = null;
    carousel.addEventListener('wheel', function (e) {
      var dx = e.deltaMode === 1 ? e.deltaX * 16 : e.deltaX;
      var dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      if (Math.abs(dx) < 4 || Math.abs(dx) <= Math.abs(dy)) {
        acc = 0; latch = false;
        if (idle) { clearTimeout(idle); idle = null; }
        return;
      }
      e.preventDefault();
      if (idle) clearTimeout(idle);
      idle = setTimeout(function () { acc = 0; latch = false; idle = null; }, 200);
      if (latch) return;
      acc += dx;
      if (Math.abs(acc) >= 60) {
        var dir = acc > 0 ? 1 : -1;
        latch = true; acc = 0;
        compactCarouselGo(_carouselIndex + dir);
        compactCarouselRestartTimer();
      }
    }, { passive: false });
  }

  function compactCarouselBind(carousel) {
    carousel.addEventListener('mouseenter', function () { _carouselHover = true; compactCarouselRestartTimer(); });
    carousel.addEventListener('mouseleave', function () { _carouselHover = false; compactCarouselRestartTimer(); });
    carousel.addEventListener('focusin', function () { _carouselHover = true; compactCarouselRestartTimer(); });
    carousel.addEventListener('focusout', function (event) {
      if (!carousel.contains(event.relatedTarget)) { _carouselHover = false; compactCarouselRestartTimer(); }
    });
    compactCarouselBindDrag(carousel, carousel.querySelector('.h8-carousel-track'));
    compactCarouselBindWheel(carousel);
    Array.prototype.forEach.call(carousel.querySelectorAll('.h8-carousel-ticks button'), function (tick) {
      tick.addEventListener('click', function () {
        compactCarouselGo(Number(tick.getAttribute('data-index')) || 0);
        compactCarouselRestartTimer();
      });
    });
    Array.prototype.forEach.call(carousel.querySelectorAll('[data-carousel-step]'), function (button) {
      button.addEventListener('click', function () { compactCarouselGo(_carouselIndex + Number(button.dataset.carouselStep)); compactCarouselRestartTimer(); });
    });
    if (_carouselBoundDoc) return;
    _carouselBoundDoc = true;
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (_carouselTimer) { clearInterval(_carouselTimer); _carouselTimer = null; }
      } else {
        compactCarouselRestartTimer();
      }
    });
  }

  function bindCarouselQrFallback(carousel) {
    if (!carousel) return;
    Array.prototype.forEach.call(carousel.querySelectorAll('.h8-carousel-qr'), function (img) {
      img.addEventListener('error', function () {
        var slide = img.closest('.h8-carousel-slide');
        var qrLink = img.closest('.h8-carousel-qr-link');
        if (qrLink) qrLink.remove();
        var text = slide && slide.querySelector('.h8-carousel-text');
        if (text) text.textContent = '群二维码正在更新，可通过邮箱或 GitHub 索取新码。';
      }, { once: true });
    });
  }

  function renderCompactAnnouncement(result) {
    var host = document.getElementById('compactAnnouncement');
    var block = document.querySelector('.compact-announcement-block');
    if (!host) return;
    if (result && result.error) {
      if (block) block.hidden = false;
      // v324：公告失败也不能吞掉教程入口——渲染常青帧（使用教程/用户群/反馈），
      // 并在旁边保留加载失败与重试提示；重试经签名比对不会重复添加教程帧。
      renderEvergreenAnnouncement(host);
      updateHelperVisibility();
      return;
    }
    var items = result && result.value && result.value.items || [];
    _compactData.announcements = items;
    // 常青帧（教程/交流群/反馈）兜底：卡内始终有内容，公告为空也不再隐藏整卡
    if (block) block.hidden = false;
    var slides = compactCarouselSlides(items);
    var signature = slides.join('|');
    var carousel = host.querySelector('.h8-carousel');
    if (!carousel || carousel.dataset.signature !== signature) {
      _carouselIndex = 0;
      var tickNames = slideTickNames(slides);
      var ticks = slides.map(function (_, i) {
        return '<button type="button" data-index="' + i + '" aria-label="切换到：' + htmlEscape(tickNames[i] || ('第 ' + (i + 1) + ' 帧')) + '"></button>';
      }).join('');
      host.innerHTML =
        '<div class="h8-carousel" aria-roledescription="轮播" aria-label="公告与使用入口">' +
          '<div class="h8-carousel-track">' + slides.join('') + '</div>' +
          '<div class="h8-carousel-pager"><span class="h8-carousel-counter"></span><div class="h8-carousel-ticks" role="group" aria-label="轮换内容切换">' + ticks + '</div><button type="button" data-carousel-step="-1" aria-label="上一条">‹</button><button type="button" data-carousel-step="1" aria-label="下一条">›</button></div>' +
        '</div>' +
        '<div class="h8-notice-rest"></div>';
      carousel = host.querySelector('.h8-carousel');
      carousel.dataset.signature = signature;
      // 首尾克隆帧实现无缝循环：克隆去交互属性，仅作越界过渡的画面
      var track = carousel.querySelector('.h8-carousel-track');
      var stripClone = function (node) {
        node.classList.add('h8-carousel-clone');
        node.setAttribute('aria-hidden', 'true');
        node.setAttribute('tabindex', '-1');
        node.setAttribute('inert', '');
        ['href', 'data-announcement-id', 'data-about-contact', 'data-tutorial-entry', 'data-tick-label'].forEach(function (attr) { node.removeAttribute(attr); });
        // v325：内层链接（二维码大图/正文）一并去 href，防止无 inert 的旧内核可聚焦
        Array.prototype.forEach.call(node.querySelectorAll('a[href]'), function (inner) { inner.removeAttribute('href'); });
      };
      if (track.children.length >= 2) {
        var cloneLast = track.lastElementChild.cloneNode(true);
        stripClone(cloneLast);
        track.insertBefore(cloneLast, track.firstChild);
        var cloneFirst = track.children[1].cloneNode(true);
        stripClone(cloneFirst);
        track.appendChild(cloneFirst);
      }
      compactCarouselBind(carousel);
      bindCarouselQrFallback(carousel);
    }
    compactCarouselGo(_carouselIndex);
    // 展开区：头条轮播之外的公告（第 2、3 条），收起时清空
    var rest = host.querySelector('.h8-notice-rest');
    if (rest) {
      var restItems = _compactData.campusExpanded ? items.slice(1, 3) : [];
      var restHtml = restItems.map(function (item) {
        var id = Number(item.id || 0);
        return '<a href="/announcements#announcement-' + id + '" data-announcement-id="' + id + '" class="h8-notice-row compact-announcement-link"><span class="h8-label">' + htmlEscape(String(item.created_at || '').slice(0, 10)) + '</span><strong>' + htmlEscape(item.title) + '</strong><span class="h8-carousel-excerpt">' + htmlEscape(plainText(item.content).slice(0, 100)) + '</span></a>';
      }).join('');
      if (rest.innerHTML !== restHtml) rest.innerHTML = restHtml;
    }
    compactCarouselRestartTimer();
    updateHelperVisibility();
  }

  function slideTickNames(slides) {
    // 从临时 DOM 读取每帧的 data-tick-label，供切换点命名（“使用教程”而非“第几帧”）
    var probe = document.createElement('div');
    probe.innerHTML = slides.join('');
    return Array.prototype.map.call(probe.children, function (node) {
      return node.getAttribute('data-tick-label') || '';
    });
  }

  // v324：公告接口失败时的常青轮播（只有教程/用户群/反馈三帧）+ 错误重试提示。
  function renderEvergreenAnnouncement(host) {
    var slides = compactCarouselSlides([]);
    var signature = 'evergreen|' + slides.join('|');
    var carousel = host.querySelector('.h8-carousel');
    if (!carousel || carousel.dataset.signature !== signature) {
      _carouselIndex = 0;
      var tickNames = slideTickNames(slides);
      var ticks = slides.map(function (_, i) {
        return '<button type="button" data-index="' + i + '" aria-label="切换到：' + htmlEscape(tickNames[i] || ('第 ' + (i + 1) + ' 帧')) + '"></button>';
      }).join('');
      host.innerHTML =
        '<div class="h8-carousel" aria-roledescription="轮播" aria-label="公告与使用入口">' +
          '<div class="h8-carousel-track">' + slides.join('') + '</div>' +
          '<div class="h8-carousel-pager"><span class="h8-carousel-counter"></span><div class="h8-carousel-ticks" role="group" aria-label="轮换内容切换">' + ticks + '</div><button type="button" data-carousel-step="-1" aria-label="上一条">‹</button><button type="button" data-carousel-step="1" aria-label="下一条">›</button></div>' +
        '</div>' +
        '<div class="compact-error h8-announcement-error"><span>公告暂时无法读取。</span> <button type="button" data-compact-retry="announcements">重试</button></div>';
      carousel = host.querySelector('.h8-carousel');
      carousel.dataset.signature = signature;
      var track = carousel.querySelector('.h8-carousel-track');
      var stripClone = function (node) {
        node.classList.add('h8-carousel-clone');
        node.setAttribute('aria-hidden', 'true');
        node.setAttribute('tabindex', '-1');
        node.setAttribute('inert', '');
        ['href', 'data-announcement-id', 'data-about-contact', 'data-tutorial-entry', 'data-tick-label'].forEach(function (attr) { node.removeAttribute(attr); });
        Array.prototype.forEach.call(node.querySelectorAll('a[href]'), function (inner) { inner.removeAttribute('href'); });
      };
      if (track.children.length >= 2) {
        var cloneLast = track.lastElementChild.cloneNode(true);
        stripClone(cloneLast);
        track.insertBefore(cloneLast, track.firstChild);
        var cloneFirst = track.children[1].cloneNode(true);
        stripClone(cloneFirst);
        track.appendChild(cloneFirst);
      }
      compactCarouselBind(carousel);
      bindCarouselQrFallback(carousel);
    }
    compactCarouselGo(_carouselIndex);
    compactCarouselRestartTimer();
  }

  function canManageCampus() {
    var user = typeof currentUser !== 'undefined' ? currentUser : null;
    return !!user;
  }

  function canManageFeaturedCampus() {
    var user = typeof currentUser !== 'undefined' ? currentUser : null;
    var active = typeof isMgmtActive === 'function' ? isMgmtActive() : true;
    return !!(user && user.role === 'super_admin' && active);
  }

  function renderCompactCampus(result, options) {
    var host = document.getElementById('compactCampusLinks');
    var block = document.querySelector('.compact-campus-block');
    var button = document.getElementById('campusManageButton');
    var featuredButton = document.getElementById('campusFeaturedButton');
    var compactManage = document.getElementById('campusManageCompactButton');
    var title = document.getElementById('compactCampusTitle');
    var moreLink = document.getElementById('compactCampusMore');
    if (!host) return;
    if (result && result.error) {
      if (block) block.hidden = false;
      if (button) button.style.display = canManageCampus() ? '' : 'none';
      if (featuredButton) featuredButton.style.display = 'none';
      if (compactManage) compactManage.style.display = canManageCampus() ? '' : 'none';
      if (moreLink) moreLink.hidden = true;
      setHostError(host, '校园入口暂时无法读取。', 'campus');
      updateHelperVisibility();
      return;
    }
    var data = result && result.value || {};
    var items = Array.isArray(data.items) ? data.items : [];
    var canEdit = !!data.can_manage && canManageCampus();
    var mode = data.mode === 'personal' ? 'personal' : 'featured';
    var featuredItems = Array.isArray(data.featured_items) ? data.featured_items : [];
    _compactData.campus = items;
    _compactData.campusPayload = data;
    if (title) title.textContent = mode === 'personal' ? '我的入口' : '校园入口';
    if (button) {
      button.style.display = canEdit ? '' : 'none';
      button.textContent = mode === 'personal' ? '编辑我的入口' : '自定义入口';
    }
    var showFeaturedAction = canEdit && ((mode === 'personal' && featuredItems.length) || canManageFeaturedCampus());
    if (featuredButton) {
      featuredButton.style.display = showFeaturedAction ? '' : 'none';
      featuredButton.textContent = canManageFeaturedCampus() ? '管理精选' : '管理员精选';
    }
    // v325：窄屏把两个配置入口收拢成一个「管理入口」；工作台内部仍可切换
    // 个人入口 / 管理员精选，能力不减。
    if (compactManage) {
      compactManage.style.display = canEdit || showFeaturedAction ? '' : 'none';
    }
    // 访客没有可显示入口时隐藏模块；登录用户即使个人清单为空也保留编辑落点。
    if (!items.length && !canEdit) {
      if (block) block.hidden = false;
      host.innerHTML = '<p class="h8-shortcut-note">暂无校园入口</p>';
      if (moreLink) moreLink.hidden = true;
      updateHelperVisibility();
      return;
    }
    if (block) block.hidden = false;
    // 窄屏（≤700px）默认收 4 条，展开走全量弹层；桌面默认 6 条、行内展开
    var mobileCampus = isMobileHome();
    var campusLimit = mobileCampus ? 4 : 6;
    var visibleItems = (!mobileCampus && _compactData.campusExpanded) ? items : items.slice(0, campusLimit);
    renderHtmlWithMotion(host, items.length
      ? visibleItems.map(function (item) {
          return '<a href="' + htmlEscape(item.url) + '" target="_blank" rel="noopener noreferrer" class="h8-campus-link compact-campus-link"><span>' + htmlEscape(item.name) + '</span>' + iconSvg('link') + '</a>';
        }).join('')
      : '<p class="h8-shortcut-note">还没有自定义入口，点击“编辑我的入口”开始。</p>', options && options.animate);
    // 「展开入口」收进区块头部，并与公告面板共享同一个展开状态。
    if (moreLink) {
      var hasMore = items.length > campusLimit || _compactData.announcements.length > 1;
      moreLink.hidden = !hasMore;
    }
    syncCompactTopState();
    updateHelperVisibility();
  }

  function renderCompactRecommendations(result, options) {
    var host = document.getElementById('compactRecommendations');
    if (!host) return;
    if (result && result.error) {
      setHostError(host, '推荐资料暂时无法读取。', 'recommendations');
      return;
    }
    var data = result && result.value || {};
    var items = Array.isArray(data.items) ? data.items : [];
    var signals = Array.isArray(data.signals) ? data.signals : [];
    _compactData.recommendations = items;
    _compactData.recommendationMeta = data;
    if (!_compactData.feedKindExplicit) {
      var hasTimetableSignal = signals.indexOf('课程表') !== -1;
      var missingPersonalized = data.mode !== 'personalized' || !items.length;
      setCompactFeedTab(!hasTimetableSignal && missingPersonalized ? 'recent' : 'recommend', { persist: false });
    }
    if (!items.length) {
      var emptyText = data.related_exhausted ? '暂无新资料' : '暂无精选资料';
      host.removeAttribute('aria-busy');
      host.innerHTML = '<div class="compact-empty"><span>' + emptyText + '</span><a href="/explorer/通识课" data-home-action="courses">查看全部课程</a></div>';
      return;
    }
    renderRecommendationItems(!options || options.animate !== false);
  }

  function renderRecommendationItems(animate) {
    var host = document.getElementById('compactRecommendations');
    if (!host) return;
    var items = _compactData.recommendations || [];
    var html = items.slice(0, 4).map(function (item) { return materialMarkup(item, true); }).join('');
    if (host.innerHTML === html) return;
    var isInitialLoad = !!host.querySelector('.h8-skeleton-card, .h8-skeleton-row, .compact-loading');
    host.innerHTML = html;
    // 仅数据到达路径触发动画决策；resize 触发的重建（animate=false）静默替换
    if (animate !== false && typeof revealListItems === 'function') revealListItems(host, isInitialLoad);
    else host.removeAttribute('aria-busy');
  }

  function recommendationIndexMarkup(item, index) {
    var id = Number(item.id) || 0;
    var course = item.course_name || item.course_code || '未分类课程';
    var type = materialTypeLabel(item.material_type || item.file_type);
    var title = htmlEscape(item.title || '未命名资料');
    var reason = item.reason || (item.is_exploration ? '来自站内热门资料。' : '来自相关课程的资料。');
    var date = String(item.created_at || '').slice(0, 10);
    var downloads = item.download_count != null ? htmlEscape(item.download_count) + ' 次下载' : '已审核资料';
    var favorite = !!item.is_favorited;
    return '<article class="recommendation-index-card' + (index === 0 ? ' is-lead' : '') + '" data-recommendation-id="' + id + '">' +
      '<div class="recommendation-index-overline"><span class="recommendation-index-number">' + String(index + 1).padStart(2, '0') + '</span><span>' + htmlEscape(course) + '</span><span class="recommendation-index-type">' + htmlEscape(type) + '</span></div>' +
      '<a class="recommendation-index-title" href="/file/' + id + '" data-recommendation-material-link="' + id + '">' + title + '</a>' +
      '<p class="recommendation-index-reason">' + htmlEscape(reason) + '</p>' +
      '<div class="recommendation-index-bottom"><span>' + downloads + (date ? ' · ' + htmlEscape(date) : '') + '</span>' +
      '<button type="button" class="icon-btn bookmark recommendation-index-favorite' + (favorite ? ' is-favorited' : '') + '" data-recommendation-favorite-id="' + id + '" aria-label="' + (favorite ? '取消收藏' : '收藏资料') + '">' + icon('star', favorite) + '</button></div>' +
    '</article>';
  }

  function setRecommendationsStatus(message) {
    var status = document.getElementById('recommendationsStatus');
    if (status) status.textContent = message || '';
  }

  function setRecommendationsLoading(loading) {
    var button = document.getElementById('recommendationsRefresh');
    if (!button) return;
    button.disabled = !!loading;
    button.setAttribute('aria-busy', loading ? 'true' : 'false');
    button.classList.toggle('is-loading', !!loading);
  }

  function renderRecommendationsPage(result) {
    var host = document.getElementById('recommendationsPageContent');
    if (!host) return;
    if (result && result.error) {
      host.innerHTML = '<div class="recommendations-empty recommendations-empty--error"><strong>推荐资料暂时无法读取</strong><span>请稍后再试。</span><button type="button" data-recommendations-retry>重试</button></div>';
      setRecommendationsStatus('');
      return;
    }
    var data = result && result.value || {};
    var items = Array.isArray(data.items) ? data.items : [];
    _compactData.recommendations = items;
    _compactData.recommendationMeta = data;
    _compactData.recommendationPageMeta = data;
    var lead = document.getElementById('recommendationsLead');
    if (lead) lead.textContent = data.mode === 'personalized' ? '从正在学习的课程里，先看这些资料。' : '先从站内热门资料开始浏览。';
    var count = document.getElementById('recommendationsCount');
    if (count) count.textContent = String(items.length);
    var context = document.getElementById('recommendationsContext');
    if (context) {
      var signals = Array.isArray(data.signals) ? data.signals.filter(Boolean) : [];
      context.textContent = signals.length ? signals.join(' · ') : (data.mode === 'popular' ? '热门资料' : '课程相关');
    }
    setRecommendationsStatus('');
    if (!items.length) {
      host.innerHTML = '<div class="recommendations-empty"><strong>暂无可推荐的资料</strong><span>先进入课程目录浏览，新的资料会在这里出现。</span></div>';
      return;
    }
    host.innerHTML = items.map(recommendationIndexMarkup).join('');
  }

  function loadRecommendationsPage(forceRefresh) {
    var host = document.getElementById('recommendationsPageContent');
    if (!host) return;
    if (!forceRefresh && _compactData.recommendationPageMeta) {
      setRecommendationsLoading(false);
      renderRecommendationsPage({ value: _compactData.recommendationPageMeta, error: null });
      return;
    }
    host.innerHTML = '<span class="compact-loading">正在整理资料…</span>';
    var context = currentContext();
    var requestUrl = '/api/recommendations/?limit=13';
    if (forceRefresh) {
      _recommendationRefreshIndex += 1;
      requestUrl += '&refresh=' + _recommendationRefreshIndex;
    }
    if (typeof appendPeekEduParam === 'function') requestUrl = appendPeekEduParam(requestUrl);
    setRecommendationsLoading(true);
    requestPart(requestUrl).then(function (result) {
      if (!isCurrent(context)) return;
      renderRecommendationsPage(result);
    }).finally(function () {
      if (isCurrent(context)) setRecommendationsLoading(false);
    });
  }

  function showRecommendations() {
    pushViewState('recommendations', {});
    switchView('recommendations');
    updateSidebar('recommendations');
    setupRecommendationsEvents();
    loadRecommendationsPage();
  }

  function setupRecommendationsEvents() {
    var page = document.getElementById('recommendationsView');
    if (!page || page.dataset.bound) return;
    page.dataset.bound = '1';
    page.addEventListener('click', function (event) {
      var refresh = event.target.closest('#recommendationsRefresh');
      if (refresh) { event.preventDefault(); loadRecommendationsPage(true); return; }
      var retry = event.target.closest('[data-recommendations-retry]');
      if (retry) { loadRecommendationsPage(true); return; }
      var link = event.target.closest('[data-recommendation-material-link]');
      if (link) {
        event.preventDefault();
        var linked = materialById(link.getAttribute('data-recommendation-material-link'));
        if (linked && typeof showFileDetail === 'function') showFileDetail(materialFromItem(linked));
        return;
      }
      var favorite = event.target.closest('[data-recommendation-favorite-id]');
      if (!favorite) return;
      event.preventDefault();
      event.stopPropagation();
      if (!currentUser) { showLoginModal(); return; }
      var id = favorite.getAttribute('data-recommendation-favorite-id');
      var context = currentContext();
      favorite.disabled = true;
      api('/api/files/' + id + '/favorite/', { method: 'POST' }).then(function (data) {
        if (!isCurrent(context)) return;
        var active = !!data.favorited;
        favorite.innerHTML = icon('star', active);
        favorite.classList.toggle('is-favorited', active);
        favorite.setAttribute('aria-label', active ? '取消收藏' : '收藏资料');
        var item = materialById(id);
        if (item) item.is_favorited = active;
        setRecommendationsStatus('');
      }).catch(function (error) {
        if (isCurrent(context)) setRecommendationsStatus('收藏失败：' + (error.message || '请稍后重试'));
      }).finally(function () { favorite.disabled = false; });
    });
  }

  function discoveryMore(kind) {
    if (kind === 'recent' && typeof showRecentAll === 'function') showRecentAll();
    else if (typeof showTopDownloaded === 'function') showTopDownloaded(undefined, kind === 'favorite' ? 'favorite' : kind === 'trending' ? 'trending' : 'download');
  }

  // D6：首页面板字段只允许写进 home 历史条目。此前深链启动窗口内
  // （homeView 因静态标记处于 active、认证先于课程树返回）这些异步渲染会
  // 把当前条目——可能是 /explorer/… /file/… /qa——的 URL 改写成 '/' 并混入
  // 首页字段（patchViewState 按 current.view 生成 URL）。
  function _patchHomeViewState(extra) {
    if (typeof patchViewState !== 'function' || typeof getPersistedViewState !== 'function') return;
    var cur = getPersistedViewState();
    if (!cur || cur.view !== 'home') return;
    patchViewState(extra);
  }

  function renderCompactHot(kind, animate) {
    var host = document.getElementById('compactHotList');
    var more = document.getElementById('compactHotMore');
    var note = document.getElementById('compactHotNote');
    if (!host) return;
    var stats = _compactData.stats || {};
    var key = kind === 'favorite' ? 'top_favorited' : kind === 'trending' ? 'top_trending' : 'top_downloaded';
    var items = Array.isArray(stats[key]) ? stats[key].slice(0, 8) : [];
    _compactData.hotKind = ['favorite', 'trending'].indexOf(kind) !== -1 ? kind : 'download';
    _patchHomeViewState({ homeHotKind: _compactData.hotKind });
    document.querySelectorAll('.h8-rank-tabs [data-hot]').forEach(function (tab) {
      var active = tab.getAttribute('data-hot') === _compactData.hotKind;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    if (note) note.textContent = _compactData.hotKind === 'favorite' ? '按收藏量排序' : _compactData.hotKind === 'trending' ? '近 7 天热度飙升 · 综合排序' : '按下载量排序';
    if (more) {
      more.dataset.rankingType = _compactData.hotKind;
      more.setAttribute('href', _compactData.hotKind === 'favorite' ? '/rankings?type=favorite' : _compactData.hotKind === 'trending' ? '/rankings?type=trending' : '/rankings');
    }
    if (!items.length) {
      host.removeAttribute('aria-busy');
      host.innerHTML = '<p class="compact-empty">暂无可展示的真实资料</p>';
      return;
    }
    renderHtmlWithMotion(host, items.map(function (item) {
      return materialMarkup(item, { metric: _compactData.hotKind });
    }).join(''), animate);
  }

  function renderCompactRecent(animate) {
    var host = document.getElementById('compactRecentList');
    if (!host) return;
    var stats = _compactData.stats || {};
    var items = Array.isArray(stats.recent_uploads) ? stats.recent_uploads.slice(0, 8) : [];
    if (!items.length) {
      host.removeAttribute('aria-busy');
      host.innerHTML = '<p class="compact-empty">暂无可展示的真实资料</p>';
      return;
    }
    renderHtmlWithMotion(host, items.map(function (item) {
      return materialMarkup(item, { metric: 'download' });
    }).join(''), animate);
  }

  function setCompactFeedTab(kind, options) {
    var activeKind = ['recommend', 'recent', 'download', 'favorite', 'trending'].indexOf(kind) !== -1 ? kind : 'recommend';
    if (!isMobileHome() && (['download', 'favorite', 'trending'].indexOf(activeKind) !== -1)) {
      var meta = _compactData.recommendationMeta;
      var missingTimetableFallback = meta && (meta.signals || []).indexOf('课程表') === -1 && (meta.mode !== 'personalized' || !(meta.items || []).length);
      activeKind = missingTimetableFallback ? 'recent' : 'recommend';
    }
    _compactData.feedKind = activeKind;
    if (options && options.explicit) _compactData.feedKindExplicit = true;
    if (!options || options.persist !== false) {
      _patchHomeViewState({ homeFeedKind: activeKind, homeFeedKindExplicit: !!_compactData.feedKindExplicit });
    }
    document.querySelectorAll('.h8-feed-tabs [data-compact-feed]').forEach(function (tab) {
      var active = tab.getAttribute('data-compact-feed') === activeKind;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    var panels = { recommend: 'compactRecommendations', recent: 'compactRecentList', download: 'compactFeedDownloadList', favorite: 'compactFeedFavoriteList', trending: 'compactFeedTrendingList' };
    Object.keys(panels).forEach(function (key) {
      var panel = document.getElementById(panels[key]);
      if (panel) panel.hidden = key !== activeKind;
    });
    var notes = { recommend: '结合你的在修课程与近期浏览推荐', recent: '全站已审核资料 · 按上传日期', download: '按累计下载量排序', favorite: '按累计收藏量排序', trending: '按近期热度排序' };
    var note = document.getElementById('compactFeedNote');
    if (note) note.textContent = notes[activeKind];
    var more = document.getElementById('compactFeedMore');
    if (more) {
      more.dataset.feedKind = activeKind;
      if (['download', 'favorite', 'trending'].indexOf(activeKind) !== -1) more.dataset.rankingType = activeKind;
      else delete more.dataset.rankingType;
      more.setAttribute('href', activeKind === 'recent' ? '/recent' : activeKind === 'recommend' ? '/recommendations' : activeKind === 'trending' ? '/rankings?type=trending' : '/rankings');
    }
  }

  function renderCompactDesktopLists(stats, error, options) {
    var hotHost = document.getElementById('compactHotList');
    var recentHost = document.getElementById('compactRecentList');
    if (!hotHost || !recentHost) return;
    var rankPanels = [{ id: 'compactFeedDownloadList', key: 'top_downloaded', metric: 'download' },
      { id: 'compactFeedFavoriteList', key: 'top_favorited', metric: 'favorite' },
      { id: 'compactFeedTrendingList', key: 'top_trending', metric: 'trending' }];
    if (error) {
      setHostError(hotHost, '热门资料暂时无法读取。', 'stats');
      setHostError(recentHost, '最近上传暂时无法读取。', 'stats');
      rankPanels.forEach(function (panel) { var host = document.getElementById(panel.id); if (host) setHostError(host, '排行榜暂时无法读取。', 'stats'); });
      return;
    }
    renderCompactHot(_compactData.hotKind || 'download', options && options.animate);
    renderCompactRecent(options && options.animate);
    rankPanels.forEach(function (panel) {
      var host = document.getElementById(panel.id);
      if (!host) return;
      var items = stats && Array.isArray(stats[panel.key]) ? stats[panel.key].slice(0, 5) : [];
      if (!items.length) { host.removeAttribute('aria-busy'); host.innerHTML = '<p class="compact-empty">暂无可展示的真实资料</p>'; return; }
      renderHtmlWithMotion(host, items.map(function (item) { return materialMarkup(item, { metric: panel.metric }); }).join(''), options && options.animate);
    });
    setCompactFeedTab(_compactData.feedKind || 'recommend', { persist: false });
  }

  function renderCompactDiscovery(kind, error, animate) {
    var host = document.getElementById('compactDiscoveryList');
    var more = document.getElementById('compactDiscoveryMore');
    var note = document.getElementById('compactDiscoveryNote');
    if (!host) return;
    if (error) {
      setHostError(host, '资料动态暂时无法读取。', 'stats');
      return;
    }
    var stats = _compactData.stats || {};
    var key = kind === 'download' ? 'top_downloaded' : kind === 'favorite' ? 'top_favorited' : kind === 'trending' ? 'top_trending' : 'recent_uploads';
    var items = Array.isArray(stats[key]) ? stats[key].slice(0, 8) : [];
    _compactData.discoveryKind = kind;
    _patchHomeViewState({ homeDiscoveryKind: _compactData.discoveryKind });
    if (note) note.textContent = kind === 'download' ? '按累计下载量排列' : kind === 'favorite' ? '按累计收藏数排列' : kind === 'trending' ? '按近期热度排列' : '按上传日期排列';
    var activeTabId = '';
    document.querySelectorAll('.compact-discovery-tabs [data-discovery]').forEach(function (tab) {
      var active = tab.getAttribute('data-discovery') === kind;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active) activeTabId = tab.id || '';
    });
    // v325：标签与列表建立 tab → tabpanel 关联，辅助技术可感知内容随标签切换。
    var listPanel = document.getElementById('compactDiscoveryList');
    if (listPanel && activeTabId) {
      listPanel.setAttribute('role', 'tabpanel');
      listPanel.setAttribute('aria-labelledby', activeTabId);
    }
    if (more) {
      more.textContent = kind === 'recent' ? '查看全部上传 →' : '查看排行榜 →';
      more.setAttribute('href', kind === 'recent' ? '/recent' : kind === 'trending' ? '/rankings?type=trending' : '/rankings');
    }
    if (!items.length) {
      host.removeAttribute('aria-busy');
      host.innerHTML = '<p class="compact-empty">暂无可展示的真实资料</p>';
      return;
    }
    renderHtmlWithMotion(host, items.map(function (item) {
      return materialMarkup(item, { metric: kind === 'favorite' ? 'favorite' : kind === 'trending' ? 'trending' : 'download' });
    }).join(''), animate);
  }

  function clearCompactData() {
    _compactReadyKey = null;
    _compactData.stats = null;
    _compactData.announcements = [];
    _compactData.campus = [];
    _compactData.campusPayload = null;
    _compactData.campusExpanded = false;
    syncCompactTopState();
    _compactData.recommendations = [];
    _compactData.recommendationMeta = null;
    _compactData.recommendationPageMeta = null;
    _compactData.groupQr = null;
    _compactData.feedKind = 'recommend';
    _compactData.feedKindExplicit = false;
    _homeCourses = [];
    var courseGrid = document.getElementById('homeCourseGrid');
    if (courseGrid) { courseGrid.classList.remove('is-spread'); courseGrid.innerHTML = '正在读取课表…'; syncCourseShelf(); }
    var guestHost = document.getElementById('guestMaterials');
    if (guestHost) guestHost.textContent = '正在读取资料…';
    document.querySelectorAll('#homeView [data-stat]').forEach(function (element) { element.textContent = '—'; });
    var ids = ['compactAnnouncement', 'compactCampusLinks', 'compactRecommendations', 'compactHotList', 'compactRecentList', 'compactFeedDownloadList', 'compactFeedFavoriteList', 'compactFeedTrendingList', 'compactDiscoveryList'];
    ids.forEach(function (id) {
      var host = document.getElementById(id);
      if (host) host.innerHTML = '<span class="compact-loading">正在读取…</span>';
    });
    document.querySelectorAll('.compact-announcement-block, .compact-campus-block').forEach(function (block) { block.hidden = false; });
    var entry = document.getElementById('compact2026Link');
    if (entry) entry.style.display = 'none';
  }

  function requestPart(url) {
    return api(url).then(function (value) { return { value: value, error: null }; }).catch(function (error) { return { value: null, error: error || new Error('请求失败') }; });
  }

  function loadCompactHome() {
    var layout = document.body && document.body.dataset.homeLayout;
    syncHomeAudience();
    if (layout !== 'compact' && currentContext().userId) return Promise.resolve(false);
    restoreCompactViewState();
    var context = currentContext();
    var key = contextKey(context);
    // 首次打开需要把真实内容和区块入场编排合在一起；回到首页时内容已在屏幕上，
    // 只做后台校准，避免推荐接口晚到又单独触发一次 swap。
    var animateResponse = _compactReadyKey !== key;
    // 没有可靠的后端身份字段时保守隐藏 2026 新生入口，不根据用户名猜测。
    var entry = document.getElementById('compact2026Link');
    if (entry) entry.style.display = 'none';
    if (_compactRequest && _compactRequest.key === key) return _compactRequest.promise;
    if (typeof syncGeneralRootLabels === 'function') syncGeneralRootLabels();
    // 推荐与首屏刚需数据并行请求：互不阻塞，慢接口只延迟自己那块的渲染。
    // （此前推荐链在刚需数据之后，导致推荐永远最后到达、在整页动效结束后才换内容。）
    if (context.userId) loadHomeCourses(context);
    var recHomeUrl = typeof appendPeekEduParam === 'function' ? appendPeekEduParam('/api/recommendations/?limit=4') : '/api/recommendations/?limit=4';
    var recommendationPromise = (context.userId ? requestPart(recHomeUrl) : Promise.resolve({value: null, error: null})).then(function (recommendations) {
      if (!isCurrent(context) || (document.body && document.body.dataset.homeLayout !== 'compact' && context.userId)) return false;
      renderCompactRecommendations(recommendations, { animate: animateResponse });
      return !recommendations.error;
    });
    var criticalPromise = Promise.all([
      requestPart('/api/stats/?limit=8'), requestPart('/api/announcements/?limit=3'),
      requestPart('/api/campus-links/'), requestPart('/api/group-qr/'),
    ]).then(function (result) {
      if (!isCurrent(context) || (document.body && document.body.dataset.homeLayout !== 'compact' && context.userId)) return false;
      var stats = result[0], announcements = result[1], campus = result[2], groupQr = result[3];
      _compactData.stats = stats.value;
      if (!groupQr.error) _compactData.groupQr = groupQr.value;
      renderCompactStats(stats.value, stats.error, { animate: animateResponse });
      renderCompactDesktopLists(stats.value, stats.error, { animate: animateResponse });
      renderGuestMaterials(stats.error);
      renderCompactAnnouncement(announcements);
      if (!announcements.error && typeof maybeOfferAnnouncementPopup === 'function') maybeOfferAnnouncementPopup(announcements.value && announcements.value.popup);
      renderCompactCampus(campus, { animate: animateResponse });
      renderCompactDiscovery(_compactData.discoveryKind || 'recent', stats.error, animateResponse);
      var note = document.getElementById('compactDataNote');
      // 群二维码为非关键信息，读取失败不触发首屏数据告警
      var failed = [stats, announcements, campus].some(function (part) { return !!part.error; });
      if (note && !stats.error) note.innerHTML = failed ? '<span>部分数据暂时无法读取，页面未使用估算值。</span> <button type="button" data-compact-retry="all">重试</button>' : '';
      return true;
    });
    var promise = Promise.all([criticalPromise, recommendationPromise]).then(function (result) {
      if (isCurrent(context) && document.body && document.body.dataset.homeLayout === 'compact') {
        _compactReadyKey = key;
      }
      // 首屏数据（含推荐）渲染完毕：放行被 data-motion-hold 扣住的入场编排，
      // 让级联动画带着真实内容起播，而不是演完骨架再等内容弹入。
      if (typeof releaseHeldReveals === 'function') releaseHeldReveals();
      return result.some(function (value) { return value !== false; });
    }).finally(function () {
      if (_compactRequest && _compactRequest.promise === promise) _compactRequest = null;
    });
    _compactRequest = { key: key, context: context, promise: promise };
    return promise;
  }

  var _guestSort = 'top_downloaded';
  var _homeCourses = [];
  var _guestCourses = [];
  var _pendingGuestCourse = null;

  function syncHomeAudience() {
    var guest = !currentContext().userId;
    document.body.dataset.homeAudience = guest ? 'guest' : 'user';
    var rail = document.getElementById('compactTopPanel');
    var slot = document.getElementById(guest ? 'guestRailSlot' : 'userRailSlot');
    if (rail && slot && rail.parentNode !== slot) slot.appendChild(rail);
    var homeView = document.getElementById('homeView');
    if (homeView) {
      homeView.querySelectorAll('.motion-hold, .motion-reveal').forEach(function (el) {
        el.classList.remove('motion-hold', 'motion-reveal', 'is-visible');
        el.style.removeProperty('--motion-delay');
      });
    }
  }

  function renderGuestMaterials(error) {
    var host = document.getElementById('guestMaterials');
    if (!host) return;
    document.querySelectorAll('[data-guest-sort]').forEach(function (button) {
      button.setAttribute('aria-selected', button.dataset.guestSort === _guestSort ? 'true' : 'false');
    });
    if (error) { host.innerHTML = '<p>资料暂时无法读取。<button type="button" data-compact-retry="stats">重试</button></p>'; return; }
    var items = (_compactData.stats || {})[_guestSort] || [];
    var isGuestFavorite = _guestSort === 'top_favorited';
    host.innerHTML = items.length ? items.slice(0, 8).map(function (item) {
      var courseName = item.course_name || item.course_code || '未分类';
      var metricLabel = _guestSort === 'top_trending' && Number(item.trend_score) > 0 ? '热度 ' + Number(item.trend_score) : isGuestFavorite && item.favorite_count != null ? item.favorite_count + ' 次收藏' : (item.download_count != null ? item.download_count + ' 次下载' : '');
      var parts = [courseName, item.uploader_name, metricLabel].filter(Boolean);
      return '<button type="button" class="guest-material" data-guest-material-title="' + htmlEscape(item.title || '课程资料') + '" onclick="showLoginModal(this.dataset.guestMaterialTitle)">' + window.bnuFileMarkHtml(item.file_extension || item.file_name || item.filename || '') + '<span><strong>' + htmlEscape(item.title || '未命名资料') + '</strong><small>' + htmlEscape(parts.join(' · ')) + '</small></span><span class="guest-material-actions" aria-hidden="true">' + homeBookmark(false) + (window.ICONS && window.ICONS.download || '↓') + '</span></button>';
    }).join('') : '<p class="compact-empty">暂无可展示的资料</p>';
  }

  var courseOpenTimer;
  var courseFoldTimer;
  var courseFlipAnimations = [];
  var _openCourseStacks = [];
  function courseHoverDesktop() {
    return window.matchMedia('(hover: hover) and (min-width: 701px)').matches;
  }

  function hasAnyOpenCourseStack() {
    return _openCourseStacks.some(Boolean);
  }

  function syncCourseShelf() {
    var grid = document.getElementById('homeCourseGrid');
    var shelf = grid && grid.closest('.home-shelf');
    if (!shelf) return;
    var spread = grid.classList.contains('is-spread');
    var stackActive = grid.classList.contains('has-active-stack');
    var toggle = shelf.querySelector('.course-stack-toggle');
    toggle.hidden = _homeCourses.length <= 1 || courseHoverDesktop();
    toggle.textContent = spread ? '收起堆叠' : '展开滑动';
    toggle.setAttribute('aria-expanded', String(spread));
    shelf.classList.toggle('is-spread-scrollable', (spread || stackActive) && grid.scrollWidth > grid.clientWidth + 1);
    shelf.querySelectorAll('.course-scroll-step').forEach(function (button) { button.hidden = !shelf.classList.contains('is-spread-scrollable'); });
    grid.querySelectorAll('.home-course').forEach(function (card) {
      var group = card.parentElement;
      var first = group && card === group.querySelector('.home-course');
      var groupActive = Boolean(group && group.classList.contains('is-active-stack'));
      var firstGroup = group === grid.firstElementChild;
      var available = spread || groupActive || (first && (!isMobileHome() || firstGroup));
      card.tabIndex = available ? 0 : -1;
      if (available) card.removeAttribute('aria-hidden');
      else card.setAttribute('aria-hidden', 'true');
    });
  }

  function cancelCourseAnimations(grid) {
    courseFlipAnimations.forEach(function (animation) { animation.cancel(); });
    courseFlipAnimations = [];
    if (grid) {
      grid.querySelectorAll('.home-course, .course-stack-group').forEach(function (el) {
        el.style.removeProperty('z-index');
      });
    }
  }

  function courseRestPose(pos) {
    if (pos === 0) return { x: 0, y: 0, rot: '0.8deg', opacity: 1 };
    if (pos === 1) return { x: -3, y: -2, rot: '-1.5deg', opacity: 1 };
    if (pos === 2) return { x: -6, y: -4, rot: '-3deg', opacity: 1 };
    return { x: -6, y: -4, rot: '-3deg', opacity: 0 };
  }

  function trackCourseAnim(el, anim) {
    courseFlipAnimations.push(anim);
    var cleanup = function () { el.style.removeProperty('z-index'); };
    anim.addEventListener('finish', cleanup);
    anim.addEventListener('cancel', cleanup);
  }

  function openCourseStack(groupIndex) {
    var grid = document.getElementById('homeCourseGrid');
    if (!grid || grid.classList.contains('is-spread')) return;
    var groups = Array.from(grid.querySelectorAll('.course-stack-group'));
    var target = groups[groupIndex];
    if (!target || target.querySelectorAll('.home-course').length <= 1 || _openCourseStacks[groupIndex]) return;
    clearTimeout(courseOpenTimer);
    clearTimeout(courseFoldTimer);

    var animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!grid.classList.contains('has-active-stack') && groups[0]) {
      var colW = groups[0].getBoundingClientRect().width;
      if (colW > 0) grid.style.setProperty('--course-card-w', colW.toFixed(1) + 'px');
    }
    var prevOpen = _openCourseStacks.slice();
    var resuming = courseFlipAnimations.length > 0;
    // 先量取屏幕上的实时视觉坐标，再取消旧动画并切换布局，避免中途打断导致瞬移抽搐
    var beforeGroupRects = animate ? groups.map(function (group) { return group.getBoundingClientRect(); }) : [];
    var allCards = Array.from(grid.querySelectorAll('.home-course'));
    var beforeCardRects = animate ? allCards.map(function (card) { return card.getBoundingClientRect(); }) : [];
    var beforeCardOpacities = animate && resuming ? allCards.map(function (card) { return Number(getComputedStyle(card).opacity); }) : [];

    _openCourseStacks[groupIndex] = true;
    grid.classList.add('has-active-stack');
    target.classList.add('is-active-stack');
    syncCourseShelf();
    cancelCourseAnimations(grid);
    if (!animate) return;

    var easing = 'cubic-bezier(0.22, 1, 0.36, 1)';
    var duration = 520;

    groups.forEach(function (group, gIdx) {
      if (gIdx === groupIndex) return;
      if (prevOpen[gIdx]) {
        Array.from(group.querySelectorAll('.home-course')).forEach(function (card) {
          var before = beforeCardRects[allCards.indexOf(card)];
          var after = card.getBoundingClientRect();
          if (!before || !before.width || !after.width) return;
          var dx = before.left - after.left;
          if (Math.abs(dx) < 0.5) return;
          trackCourseAnim(card, card.animate([
            { transform: 'translate3d(' + dx + 'px, 0, 0)' },
            { transform: 'translate3d(0px, 0, 0)' }
          ], { duration: duration, easing: easing }));
        });
        return;
      }
      var afterGroupRect = group.getBoundingClientRect();
      var beforeGroupRect = beforeGroupRects[gIdx];
      if (!beforeGroupRect || !beforeGroupRect.width || !afterGroupRect.width) return;
      var dx = beforeGroupRect.left - afterGroupRect.left;
      if (Math.abs(dx) < 0.5) return;
      group.style.zIndex = '1';
      trackCourseAnim(group, group.animate([
        { transform: 'translate3d(' + dx + 'px, 0, 0)' },
        { transform: 'translate3d(0px, 0, 0)' }
      ], { duration: duration, easing: easing }));
    });

    var openCards = Array.from(target.querySelectorAll('.home-course'));
    var originRect = beforeGroupRects[groupIndex];
    openCards.forEach(function (card, pos) {
      var after = card.getBoundingClientRect();
      if (!originRect || !after.width) return;
      var cardIdx = allCards.indexOf(card);
      var before = beforeCardRects[cardIdx];
      var rest = courseRestPose(pos);
      var useLive = resuming && before && before.width;
      var dx = (useLive ? before.left : originRect.left + rest.x) - after.left;
      var dy = (useLive ? before.top : originRect.top + rest.y) - after.top;
      var startRot = useLive ? '0deg' : rest.rot;
      var startOp = useLive ? beforeCardOpacities[cardIdx] : rest.opacity;
      card.style.zIndex = String(openCards.length - pos + 10);
      var fromFrame = { transform: 'translate3d(' + dx + 'px, ' + dy + 'px, 0) rotate(' + startRot + ')' };
      var toFrame = { transform: 'translate3d(0px, 0px, 0) rotate(0deg)' };
      if (startOp < 0.99) {
        fromFrame.opacity = startOp;
        toFrame.opacity = 1;
      }
      trackCourseAnim(card, card.animate([fromFrame, toFrame], {
        duration: duration,
        easing: easing
      }));
    });
  }

  function collapseAllCourseStacks() {
    var grid = document.getElementById('homeCourseGrid');
    if (!grid || !hasAnyOpenCourseStack()) return;
    clearTimeout(courseOpenTimer);
    clearTimeout(courseFoldTimer);

    var groups = Array.from(grid.querySelectorAll('.course-stack-group'));
    var animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var prevOpen = _openCourseStacks.slice();
    var beforeGroupRects = animate ? groups.map(function (group) { return group.getBoundingClientRect(); }) : [];
    var allCards = Array.from(grid.querySelectorAll('.home-course'));
    var beforeCardRects = animate ? allCards.map(function (card) { return card.getBoundingClientRect(); }) : [];

    _openCourseStacks = [];
    grid.classList.remove('has-active-stack');
    groups.forEach(function (group) { group.classList.remove('is-active-stack'); });
    grid.scrollLeft = 0;
    syncCourseShelf();
    cancelCourseAnimations(grid);
    if (!animate) return;

    var easing = 'cubic-bezier(0.22, 1, 0.36, 1)';
    var duration = 480;

    groups.forEach(function (group, gIdx) {
      var afterGroupRect = group.getBoundingClientRect();
      if (prevOpen[gIdx]) {
        var foldCards = Array.from(group.querySelectorAll('.home-course'));
        foldCards.forEach(function (card, pos) {
          var before = beforeCardRects[allCards.indexOf(card)];
          if (!before || !before.width || !afterGroupRect.width) return;
          var rest = courseRestPose(pos);
          var dx = Math.max(-1400, Math.min(1400, before.left - afterGroupRect.left));
          var dy = before.top - afterGroupRect.top;
          card.style.zIndex = String(foldCards.length - pos + 10);
          var fromFrame = { transform: 'translate3d(' + dx + 'px, ' + dy + 'px, 0) rotate(0deg)' };
          var toFrame = { transform: 'translate3d(' + rest.x + 'px, ' + rest.y + 'px, 0) rotate(' + rest.rot + ')' };
          if (rest.opacity < 1) {
            fromFrame.opacity = 1;
            toFrame.opacity = 0;
          }
          trackCourseAnim(card, card.animate([fromFrame, toFrame], {
            duration: duration,
            easing: easing
          }));
        });
        return;
      }
      var beforeGroupRect = beforeGroupRects[gIdx];
      if (!beforeGroupRect || !beforeGroupRect.width || !afterGroupRect.width) return;
      var dx = Math.max(-1400, Math.min(1400, beforeGroupRect.left - afterGroupRect.left));
      if (Math.abs(dx) < 0.5) return;
      group.style.zIndex = '1';
      trackCourseAnim(group, group.animate([
        { transform: 'translate3d(' + dx + 'px, 0, 0)' },
        { transform: 'translate3d(0px, 0, 0)' }
      ], { duration: duration, easing: easing }));
    });
  }

  function setCourseSpread(spread) {
    var grid = document.getElementById('homeCourseGrid');
    if (!grid || grid.classList.contains('is-spread') === spread) return;
    clearTimeout(courseOpenTimer);
    clearTimeout(courseFoldTimer);
    _openCourseStacks = [];
    grid.classList.remove('has-active-stack');
    grid.querySelectorAll('.course-stack-group.is-active-stack').forEach(function (group) {
      group.classList.remove('is-active-stack');
    });
    cancelCourseAnimations(grid);
    var cards = Array.from(grid.querySelectorAll('.home-course'));
    var animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var mobile = isMobileHome();
    var before = animate ? cards.map(function (card) { return card.getBoundingClientRect(); }) : [];
    var fronts = cards.map(function (card) {
      var group = card.parentElement;
      return Boolean(group && card === group.querySelector('.home-course') && (!mobile || group === grid.firstElementChild));
    });
    grid.classList.toggle('is-spread', spread);
    if (!spread) grid.scrollLeft = 0;
    syncCourseShelf();
    if (!animate) return;
    var easing = 'cubic-bezier(0.22, 1, 0.36, 1)';
    cards.forEach(function (card, index) {
      var after = card.getBoundingClientRect();
      if (spread) {
        if (fronts[index] && before[index].width && after.width) {
          courseFlipAnimations.push(card.animate([
            { translate: (before[index].left - after.left) + 'px ' + (before[index].top - after.top) + 'px' },
            { translate: '0px 0px' }
          ], { duration: 460, easing: easing }));
        } else if (after.width) {
          courseFlipAnimations.push(card.animate([
            { opacity: 0, translate: '16px 0px' },
            { opacity: 1, translate: '0px 0px' }
          ], { duration: 380, delay: Math.min(index * 24, 140), easing: easing, fill: 'backwards' }));
        }
      } else if (fronts[index] && before[index].width && after.width && before[index].right > 0 && before[index].left < window.innerWidth) {
        var dx = Math.max(-420, Math.min(420, before[index].left - after.left));
        var dy = before[index].top - after.top;
        courseFlipAnimations.push(card.animate([
          { translate: dx + 'px ' + dy + 'px' },
          { translate: '0px 0px' }
        ], { duration: 440, easing: easing }));
      }
    });
  }

  function loadHomeCourses(context) {
    var host = document.getElementById('homeCourseGrid');
    if (!host) return;
    api('/api/user/timetable/').then(function (result) {
      if (!isCurrent(context)) return null;
      var courses = result && result.data && Array.isArray(result.data.courses) ? result.data.courses : [];
      var seen = Object.create(null);
      _homeCourses = courses.filter(function (course) {
        var key = course.code || course.name;
        if (!key || seen[key]) return false;
        seen[key] = true; return true;
      }).slice(0, 24);
      if (!_homeCourses.length) { host.classList.remove('is-spread'); host.innerHTML = '<p class="home-course-empty">还没有导入课表。<button type="button" onclick="ttNavTimetable()">去我的课程导入课表 →</button></p>'; syncCourseShelf(); return null; }
      var codes = _homeCourses.map(function (course) { return course.code; }).filter(Boolean);
      return (codes.length ? api('/api/courses/timetable-summary/?codes=' + encodeURIComponent(codes.join(','))) : Promise.resolve({})).then(function (summary) {
        if (!isCurrent(context)) return;
        var colors = ['amber', 'sky', 'sage', 'rose'];
        var groupCount = Math.min(3, _homeCourses.length);
        var groups = Array.from({ length: groupCount }, function () { return []; });
        _homeCourses.forEach(function (course, index) { groups[index % groupCount].push(index); });
        host.dataset.courseCountMany = _homeCourses.length > 3 ? '1' : '0';
        _openCourseStacks = [];
        host.classList.remove('is-spread', 'has-active-stack');
        host.innerHTML = groups.map(function (group, gIdx) {
          var cards = group.map(function (index, position) {
            var course = _homeCourses[index];
            var info = summary[course.code] || {};
            course._homeExists = !!info.exists;
            course._homeType = info.course_type;
            var badge = position === 0 && group.length > 1 ? '<em class="hc-stack-badge">共 ' + group.length + ' 门</em>' : '';
            var fileText = info.exists ? htmlEscape(info.file_count || 0) + ' 份资料' : '平台暂无匹配课程';
            var displayCode = typeof formatDisplayCourseCode === 'function'
              ? formatDisplayCourseCode(course.code, '暂无课程代码')
              : ((course.code && !/^BNUX[0-9A-F]{16,}$/i.test(course.code)) ? course.code : '暂无课程代码');
            return '<button type="button" class="home-course bnu-tone-' + colors[index % colors.length] + '" data-home-course="' + index + '" style="--course-idx:' + index + '"><span class="hc-index-head"><code>' + htmlEscape(displayCode) + '</code>' + badge + '<small>' + fileText + '</small></span><span class="hc-index-body"><strong>' + htmlEscape(course.name || displayCode) + '</strong></span></button>';
          }).join('');
          for (var i = group.length; i < 3; i++) cards += '<span class="home-course-back" aria-hidden="true"></span>';
          return '<div class="course-stack-group" data-stack-group="' + gIdx + '">' + cards + '</div>';
        }).join('');
        syncCourseShelf();
      });
    }).catch(function () {
      if (isCurrent(context)) { _homeCourses = []; host.classList.remove('is-spread'); host.innerHTML = '<p class="home-course-empty">课表暂时无法读取。<button type="button" data-home-course-retry>重试</button></p>'; syncCourseShelf(); }
    });
  }

  function navigateToCourseRecord(course, errorHost) {
    if (!course || !course.code) return;
    if (errorHost) errorHost.textContent = '';
    var context = currentContext();
    var ctype = course._homeType || course.course_type;
    ensureFeature('explorer').then(function () { return loadCourseTree(); }).then(function () {
      if (!isCurrent(context)) return;
      var path = findPathByCourseId(course.code);
      if (path) return navToCoursePath(path);
      return showDirectCourse(ctype === 'general' ? '通识课' : '专业课', course.code, course.name);
    }).catch(function () { if (isCurrent(context) && errorHost) errorHost.textContent = '课程目录暂时无法读取，请重试。'; });
  }

  function openHomeCourse(index) {
    var course = _homeCourses[index];
    if (!course) return;
    var note = document.getElementById('homeCourseNote');
    if (note) note.textContent = '';
    if (!course._homeExists || !course.code) { if (note) note.textContent = '该课程在平台暂无匹配，可前往我的课程查看。'; return; }
    navigateToCourseRecord(course, note);
  }

  function openGuestCourse(index) {
    var course = _guestCourses[index];
    if (!course || !course.code) { if (typeof showLoginModal === 'function') showLoginModal(); return; }
    if (!currentContext().userId) {
      _pendingGuestCourse = course;
      if (typeof showLoginModal === 'function') showLoginModal({ targetLabel: (course.name || course.code) + ' · 课程资料' });
      return;
    }
    navigateToCourseRecord(course, document.getElementById('homeCourseNote'));
  }

  function materialById(id) {
    var stats = _compactData.stats || {};
    return (_compactData.recommendations || []).concat(stats.recent_uploads || [], stats.top_downloaded || [], stats.top_favorited || [], stats.top_trending || [])
      .find(function (item) { return String(item.id) === String(id); });
  }

  function setManagerStatus(message, kind) {
    var status = document.getElementById('campusFormStatus');
    if (!status) return;
    status.textContent = message || '';
    status.className = kind ? 'is-' + kind : '';
  }

  function campusItemsForScope(scope) {
    var data = _compactData.campusPayload || {};
    var items = scope === 'featured' ? data.featured_items : data.personal_items;
    return Array.isArray(items) ? items.slice() : [];
  }

  function campusManagerListMarkup(items, scope, adminEditor) {
    if (!items.length) return '<p class="compact-empty">还没有入口。</p>';
    return items.map(function (item, index) {
      var extra = adminEditor
        ? '<button type="button" data-campus-action="toggle">' + (item.is_enabled ? '停用' : '启用') + '</button>'
        : '<button type="button" data-campus-action="delete">删除</button>';
      return '<div class="campus-manager-row" data-campus-id="' + item.id + '" data-campus-scope="' + scope + '">' +
        '<span class="campus-drag-handle" aria-hidden="true">≡</span><div><strong>' + htmlEscape(item.name) + '</strong><small>' + htmlEscape(item.url) + '</small></div>' +
        '<span class="campus-enabled-status ' + (item.is_enabled ? 'is-enabled' : 'is-disabled') + '">' + (item.is_enabled ? '启用' : '停用') + '</span>' +
        '<button type="button" data-campus-action="edit">编辑</button>' + extra +
        '<button type="button" data-campus-action="up"' + (index === 0 ? ' disabled' : '') + '>上移</button>' +
        '<button type="button" data-campus-action="down"' + (index === items.length - 1 ? ' disabled' : '') + '>下移</button></div>';
    }).join('');
  }

  function campusFeaturedIdeasMarkup(items, personalItems) {
    if (!items.length) return '<p class="compact-empty">总管理员还没有发布精选入口。</p>';
    var personalUrls = Object.create(null);
    personalItems.forEach(function (item) { personalUrls[item.url] = true; });
    return items.map(function (item) {
      var adopted = !!personalUrls[item.url];
      return '<div class="campus-featured-row" data-campus-id="' + item.id + '"><div class="campus-featured-copy"><svg class="campus-featured-mark" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.5h8v11L8 11l-4 2.5z"/></svg><span><strong>' + htmlEscape(item.name) + '</strong><small>' + htmlEscape(item.url) + '</small></span></div>' +
        '<button type="button" data-campus-action="adopt"' + (adopted ? ' disabled' : '') + '>' + (adopted ? '已在我的入口' : '加入我的入口') + '</button></div>';
    }).join('');
  }

  function campusManagerMarkup(data, requestedScope) {
    var adminEditor = requestedScope === 'featured' && canManageFeaturedCampus();
    var scope = adminEditor ? 'featured' : 'personal';
    var personalItems = Array.isArray(data.personal_items) ? data.personal_items : [];
    var featuredItems = Array.isArray(data.featured_items) ? data.featured_items : [];
    var items = scope === 'featured' ? featuredItems : personalItems;
    var mode = data.mode === 'personal' ? 'personal' : 'featured';
    var modeAction = mode === 'personal' ? 'use-featured' : 'use-personal';
    var modeButton = mode === 'personal' ? '恢复管理员精选' : '开始使用我的入口';
    var title = adminEditor ? '管理总管理员精选' : '入口工作台';
    var kicker = adminEditor ? 'ADMIN · IDEAS' : 'MY · LINKS';
    var intro = adminEditor
      ? '这里的入口会展示给全站用户；你的个人入口仍然只对自己的账号生效。'
      : '我的入口只对自己的账号生效；总管理员精选可以随时一键加入。';
    var sectionTitle = adminEditor ? '总管理员精选' : '我的入口';
    var sectionNote = adminEditor ? '全站默认展示的入口' : '只影响你的账号';
    var form = '<form id="campusLinkForm" class="campus-link-form" data-campus-scope="' + scope + '" novalidate><input type="hidden" name="id"><label>名称<input name="name" maxlength="40" required placeholder="如：教务系统"></label><label>网址<input name="url" type="url" maxlength="500" required placeholder="https://example.edu.cn"></label><div class="campus-form-actions"><button type="submit">保存入口</button><button type="button" class="secondary" onclick="resetCampusForm()">清空表单</button></div><p id="campusFormStatus" role="status" aria-live="polite"></p></form>';
    var modeBar = '<div class="campus-manager-modebar"><div><span class="compact-kicker">首页当前显示</span><strong>' + (mode === 'personal' ? '我的入口' : '总管理员精选') + '</strong><small>' + intro + '</small></div>' +
      (adminEditor ? '<button type="button" data-campus-open-personal>编辑我的入口</button>' : '<button type="button" data-campus-mode-action="' + modeAction + '">' + modeButton + '</button>') + '</div>';
    var featuredIdeas = adminEditor ? '' : '<section class="campus-manager-section campus-ideas-section"><div class="campus-manager-section-head"><div><span class="compact-kicker">CURATED BY ADMIN</span><h3>总管理员的小巧思</h3></div><span>可一键采用</span></div><div class="campus-featured-list">' + campusFeaturedIdeasMarkup(featuredItems, personalItems) + '</div></section>';
    return '<div class="campus-manager-overlay" data-campus-scope="' + scope + '" role="dialog" aria-modal="true" aria-labelledby="campusManagerTitle"><div class="campus-manager-dialog">' +
      '<div class="campus-manager-head"><div><span class="compact-kicker">' + kicker + '</span><h2 id="campusManagerTitle">' + title + '</h2><p class="campus-manager-intro">' + intro + '</p></div><button type="button" class="campus-manager-close" onclick="closeCampusManager()" aria-label="关闭">×</button></div>' +
      modeBar + '<section class="campus-manager-section"><div class="campus-manager-section-head"><div><span class="compact-kicker">' + (adminEditor ? 'PUBLIC DEFAULT' : 'PERSONAL SHORTCUTS') + '</span><h3>' + sectionTitle + '</h3></div><span>' + sectionNote + '</span></div>' + form +
      '<div class="campus-manager-list" id="campusManagerList" data-campus-scope="' + scope + '">' + campusManagerListMarkup(items, scope, adminEditor) + '</div></section>' + featuredIdeas +
      '<p class="campus-manager-hint">最多保存 12 个入口；网址仅接受 http / https。' + (adminEditor ? '停用的精选入口不会出现在普通用户首页。' : '删除个人入口不会影响总管理员精选。') + '</p></div></div>';
  }

  function renderManager(data, statusMessage, requestedScope) {
    renderCompactCampus({ value: data, error: null });
    var old = document.querySelector('.campus-manager-overlay');
    if (!old) return;
    var scope = requestedScope || old.dataset.campusScope || 'personal';
    old.outerHTML = campusManagerMarkup(data, scope);
    var next = document.querySelector('.campus-manager-overlay');
    bindCampusManager();
    if (next && typeof activateDialog === 'function') activateDialog(next);
    if (statusMessage) setManagerStatus(statusMessage, 'success');
  }

  function refreshCampusManager(statusMessage) {
    var context = currentContext();
    var overlay = document.querySelector('.campus-manager-overlay');
    var scope = overlay ? (overlay.dataset.campusScope || 'personal') : 'personal';
    return api('/api/campus-links/').then(function (data) {
      if (isCurrent(context) && document.querySelector('.campus-manager-overlay')) renderManager(data, statusMessage, scope);
      return data;
    });
  }

  function openCampusManager(requestedScope) {
    if (!canManageCampus()) return;
    var context = currentContext();
    var scope = requestedScope === 'featured' && canManageFeaturedCampus() ? 'featured' : 'personal';
    api('/api/campus-links/').then(function (data) {
      if (!isCurrent(context)) return;
      closeCampusManager();
      var wrapper = document.createElement('div');
      wrapper.innerHTML = campusManagerMarkup(data, scope);
      var overlay = wrapper.firstChild;
      document.body.appendChild(overlay);
      bindCampusManager();
      lockScroll();
      if (typeof _pushModalHistory === 'function') _pushModalHistory(overlay);
      var input = overlay.querySelector('input[name="name"]');
      if (input && scope !== 'featured') input.focus();
    }).catch(function (error) {
      setCompactNote('入口管理加载失败：' + (error.message || '请稍后重试'));
    });
  }

  function closeCampusManager() {
    var overlay = document.querySelector('.campus-manager-overlay');
    if (!overlay) return;
    overlay.remove();
    if (typeof deactivateDialog === 'function') deactivateDialog(overlay);
    unlockScroll();
    if (typeof _popModalHistory === 'function') _popModalHistory(overlay);
  }

  function openCampusLinksPanel() {
    var data = _compactData.campusPayload || {};
    var items = Array.isArray(data.items) ? data.items : [];
    if (items.length <= 4) return;
    var old = document.querySelector('.campus-more-overlay');
    if (old) closeCampusLinksPanel();
    var overlay = document.createElement('div');
    overlay.className = 'campus-more-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'campusMoreTitle');
    overlay.innerHTML = '<div class="campus-more-dialog"><div class="campus-more-head"><h2 id="campusMoreTitle">校园入口</h2><button type="button" class="campus-more-close" aria-label="关闭" onclick="closeCampusLinksPanel()">✕</button></div><div class="campus-more-links">' + items.map(function (item) {
      return '<a href="' + htmlEscape(item.url) + '" target="_blank" rel="noopener noreferrer" class="h8-campus-link compact-campus-link"><span>' + htmlEscape(item.name) + '</span>' + iconSvg('link') + '</a>';
    }).join('') + '</div></div>';
    overlay.addEventListener('click', function (event) { if (event.target === overlay) closeCampusLinksPanel(); });
    document.body.appendChild(overlay);
    lockScroll();
    if (typeof _pushModalHistory === 'function') _pushModalHistory(overlay);
    if (typeof activateDialog === 'function') activateDialog(overlay);
    var close = overlay.querySelector('.campus-more-close');
    if (close) close.focus();
  }

  function closeCampusLinksPanel() {
    var overlay = document.querySelector('.campus-more-overlay');
    if (!overlay) return;
    overlay.remove();
    if (typeof deactivateDialog === 'function') deactivateDialog(overlay);
    unlockScroll();
    if (typeof _popModalHistory === 'function') _popModalHistory(overlay);
  }

  function resetCampusForm() {
    var form = document.getElementById('campusLinkForm');
    if (form) {
      form.reset();
      var id = form.querySelector('[name="id"]');
      if (id) id.value = '';
    }
    setManagerStatus('');
  }

  function bindCampusManager() {
    var form = document.getElementById('campusLinkForm');
    var overlay = document.querySelector('.campus-manager-overlay');
    if (!form || !overlay || form.dataset.bound) return;
    form.dataset.bound = '1';
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var id = form.querySelector('[name="id"]').value;
      var scope = form.dataset.campusScope || 'personal';
      var body = { scope: scope, name: form.querySelector('[name="name"]').value.trim(), url: form.querySelector('[name="url"]').value.trim() };
      if (!body.name || body.name.length > 40) {
        setManagerStatus('请填写 1–40 个字符的入口名称', 'error');
        form.querySelector('[name="name"]').focus();
        return;
      }
      var parsedUrl;
      try { parsedUrl = new URL(body.url); } catch (error) { parsedUrl = null; }
      if (!parsedUrl || !['http:', 'https:'].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password) {
        setManagerStatus('网址必须是 http 或 https 地址', 'error');
        form.querySelector('[name="url"]').focus();
        return;
      }
      setManagerStatus('正在保存…', 'saving');
      var context = currentContext();
      api(id ? '/api/campus-links/' + id + '/' : '/api/campus-links/create/', { method: id ? 'PATCH' : 'POST', body: body })
        .then(function () { return refreshCampusManager('已保存'); })
        .then(function () { if (!isCurrent(context)) return; })
        .catch(function (error) { if (isCurrent(context)) setManagerStatus(error.message || '保存失败，请检查输入后重试', 'error'); });
    });
    overlay.addEventListener('click', function (event) {
      var modeAction = event.target.closest('[data-campus-mode-action]');
      if (modeAction) {
        var nextMode = modeAction.dataset.campusModeAction === 'use-personal' ? 'personal' : 'featured';
        setManagerStatus('正在切换首页显示…', 'saving');
        api('/api/campus-links/preferences/', { method: 'PATCH', body: { mode: nextMode } })
          .then(function () { return refreshCampusManager('首页显示已切换'); })
          .catch(function (error) { setManagerStatus(error.message || '切换失败，请重试', 'error'); });
        return;
      }
      var openPersonal = event.target.closest('[data-campus-open-personal]');
      if (openPersonal) {
        openCampusManager('personal');
        return;
      }
      var action = event.target.closest('[data-campus-action]');
      var row = event.target.closest('[data-campus-id]');
      if (!action || !row) return;
      var id = row.getAttribute('data-campus-id');
      var actionName = action.dataset.campusAction;
      if (actionName === 'adopt') {
        var featured = campusItemsForScope('featured').find(function (item) { return String(item.id) === String(id); });
        if (!featured) return;
        setManagerStatus('正在加入我的入口…', 'saving');
        api('/api/campus-links/create/', { method: 'POST', body: { scope: 'personal', name: featured.name, url: featured.url } })
          .then(function () { return refreshCampusManager('已加入我的入口'); })
          .catch(function (error) { setManagerStatus(error.message || '加入失败，请重试', 'error'); });
        return;
      }
      var scope = row.dataset.campusScope || form.dataset.campusScope || 'personal';
      var items = campusItemsForScope(scope);
      var index = items.findIndex(function (item) { return String(item.id) === String(id); });
      if (index < 0) return;
      if (actionName === 'edit') {
        form.querySelector('[name="id"]').value = items[index].id;
        form.querySelector('[name="name"]').value = items[index].name;
        form.querySelector('[name="url"]').value = items[index].url;
        form.querySelector('[name="name"]').focus();
        setManagerStatus('');
        return;
      }
      if (actionName === 'toggle') {
        setManagerStatus('正在更新…', 'saving');
        api('/api/campus-links/' + id + '/', { method: 'PATCH', body: { scope: scope, is_enabled: !items[index].is_enabled } })
          .then(function () { return refreshCampusManager('已更新'); })
          .catch(function (error) { setManagerStatus(error.message || '更新失败，请重试', 'error'); });
        return;
      }
      if (actionName === 'delete') {
        setManagerStatus('正在删除…', 'saving');
        api('/api/campus-links/' + id + '/', { method: 'DELETE', body: { scope: scope } })
          .then(function () { return refreshCampusManager('已删除'); })
          .catch(function (error) { setManagerStatus(error.message || '删除失败，请重试', 'error'); });
        return;
      }
      if (actionName === 'up' || actionName === 'down') {
        var target = actionName === 'up' ? index - 1 : index + 1;
        if (target < 0 || target >= items.length) return;
        var moved = items.splice(index, 1)[0];
        items.splice(target, 0, moved);
        setManagerStatus('正在保存顺序…', 'saving');
        api('/api/campus-links/reorder/', { method: 'POST', body: { scope: scope, ids: items.map(function (entry) { return entry.id; }) } })
          .then(function () { return refreshCampusManager('顺序已保存'); })
          .catch(function (error) { setManagerStatus(error.message || '排序失败，请重试', 'error'); });
      }
    });
  }

  function setCompactNote(message) {
    var note = document.getElementById('compactDataNote');
    if (note) note.innerHTML = message ? htmlEscape(message) + ' <button type="button" data-compact-retry="all">重试</button>' : '';
  }

  function setupCompactEvents() {
    setupRecommendationsEvents();
    var home = document.getElementById('homeView');
    if (!home || home.dataset.bound) return;
    home.dataset.bound = '1';
    var shelf = document.querySelector('#compactHomeLayout .home-shelf');
    var grid = document.getElementById('homeCourseGrid');
    if (shelf && grid) {
      var headActions = shelf.querySelector('.h8-head-actions');
      var stayOpen = function () {
        return grid.matches(':hover') || (headActions && headActions.matches(':hover')) || grid.contains(document.activeElement);
      };
      grid.addEventListener('mouseover', function (event) {
        if (!courseHoverDesktop() || grid.classList.contains('is-spread')) return;
        clearTimeout(courseFoldTimer);
        var group = event.target.closest('.course-stack-group');
        if (!group) return;
        var gIdx = Number(group.getAttribute('data-stack-group'));
        if (isNaN(gIdx) || _openCourseStacks[gIdx] || group.querySelectorAll('.home-course').length <= 1) return;
        clearTimeout(courseOpenTimer);
        courseOpenTimer = setTimeout(function () {
          if (courseHoverDesktop() && !grid.classList.contains('is-spread') && !_openCourseStacks[gIdx] && group.matches(':hover')) {
            openCourseStack(gIdx);
          }
        }, 200);
      });
      grid.addEventListener('mouseenter', function () {
        if (!courseHoverDesktop() || grid.classList.contains('is-spread')) return;
        clearTimeout(courseFoldTimer);
      });
      var scheduleFold = function () {
        clearTimeout(courseOpenTimer);
        clearTimeout(courseFoldTimer);
        courseFoldTimer = setTimeout(function () {
          if (courseHoverDesktop() && !grid.classList.contains('is-spread') && hasAnyOpenCourseStack() && !stayOpen()) {
            collapseAllCourseStacks();
          }
        }, 240);
      };
      grid.addEventListener('mouseleave', scheduleFold);
      if (headActions) {
        headActions.addEventListener('mouseenter', function () { clearTimeout(courseFoldTimer); });
        headActions.addEventListener('mouseleave', scheduleFold);
      }
      grid.addEventListener('wheel', function (event) {
        if (!grid.classList.contains('has-active-stack') || grid.scrollWidth <= grid.clientWidth + 1) return;
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && event.deltaY !== 0) {
          grid.scrollLeft += event.deltaY;
          event.preventDefault();
        }
      }, { passive: false });
      grid.addEventListener('focusin', function (event) {
        if (!courseHoverDesktop() || grid.classList.contains('is-spread')) return;
        clearTimeout(courseOpenTimer);
        clearTimeout(courseFoldTimer);
        var group = event.target.closest('.course-stack-group');
        if (!group) return;
        var gIdx = Number(group.getAttribute('data-stack-group'));
        if (!isNaN(gIdx) && !_openCourseStacks[gIdx] && group.querySelectorAll('.home-course').length > 1) openCourseStack(gIdx);
      });
      grid.addEventListener('focusout', scheduleFold);
    }
    var guestStack = document.getElementById('guestCatalogStack');
    var guestSwipeState = null;
    var guestJustSwiped = false;
    if (guestStack) {
      guestStack.addEventListener('touchstart', function (event) {
        if (!isMobileHome() || _guestStackBusy || _guestStackOrder.length <= 1 || !event.touches || event.touches.length !== 1) return;
        var front = guestStack.querySelector('.index-card[data-stack-pos="0"]');
        if (!front) return;
        guestSwipeState = { startX: event.touches[0].clientX, startY: event.touches[0].clientY, dx: 0, active: false, card: front };
      }, { passive: true });
      guestStack.addEventListener('touchmove', function (event) {
        if (!guestSwipeState || !event.touches || event.touches.length !== 1) return;
        var dx = event.touches[0].clientX - guestSwipeState.startX;
        var dy = event.touches[0].clientY - guestSwipeState.startY;
        if (!guestSwipeState.active) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          if (Math.abs(dy) >= Math.abs(dx)) { guestSwipeState = null; return; }
          guestSwipeState.active = true;
          guestSwipeState.card.classList.add('is-dragging');
        }
        guestSwipeState.dx = dx;
        if (event.cancelable) event.preventDefault();
        guestSwipeState.card.style.transform = 'translate3d(' + dx + 'px, 0, 0) rotate(' + (dx * 0.03) + 'deg)';
      }, { passive: false });
      var finishGuestSwipe = function () {
        if (!guestSwipeState) return;
        var state = guestSwipeState;
        guestSwipeState = null;
        state.card.classList.remove('is-dragging');
        state.card.style.transform = '';
        if (!state.active || Math.abs(state.dx) < 44) return;
        guestJustSwiped = true;
        setTimeout(function () { guestJustSwiped = false; }, 260);
        var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduced) {
          cycleGuestCatalogStack(1);
          return;
        }
        _guestStackBusy = true;
        var flyClass = state.dx < 0 ? 'is-flying-left' : 'is-flying-right';
        state.card.classList.add(flyClass);
        setTimeout(function () {
          state.card.classList.remove(flyClass);
          cycleGuestCatalogStack(1);
          _guestStackBusy = false;
        }, 180);
      };
      guestStack.addEventListener('touchend', finishGuestSwipe, { passive: true });
      guestStack.addEventListener('touchcancel', finishGuestSwipe, { passive: true });
      guestStack.addEventListener('keydown', function (event) {
        if (!isMobileHome()) return;
        var card = event.target.closest('.index-card[data-guest-stack-idx]');
        if (!card) return;
        if (event.key === 'ArrowRight') { event.preventDefault(); cycleGuestCatalogStack(1); }
        else if (event.key === 'ArrowLeft') { event.preventDefault(); cycleGuestCatalogStack(-1); }
        else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); card.click(); }
      });
    }
    window.addEventListener('resize', function () {
      if (!courseHoverDesktop() && hasAnyOpenCourseStack()) collapseAllCourseStacks();
      setCompactFeedTab(_compactData.feedKind);
      syncCourseShelf();
    });
    home.addEventListener('click', function (event) {
      if (event.target.closest('.guest-login-btn, .guest-login-link')) { _pendingGuestCourse = null; }
      var guestStackStep = event.target.closest('[data-guest-stack-step]');
      if (guestStackStep) {
        if (isMobileHome()) cycleGuestCatalogStack(Number(guestStackStep.dataset.guestStackStep));
        return;
      }
      var guestStackCard = event.target.closest('#guestCatalogStack .index-card[data-guest-stack-idx]');
      if (guestStackCard) {
        if (!isMobileHome()) {
          if (typeof showLoginModal === 'function') showLoginModal();
          return;
        }
        if (guestJustSwiped) return;
        var idx = Number(guestStackCard.getAttribute('data-guest-stack-idx'));
        var pos = Number(guestStackCard.getAttribute('data-stack-pos'));
        if (pos > 0) cycleGuestCatalogStack(1, idx);
        else if (_guestCourses[idx] && typeof showLoginModal === 'function') showLoginModal((_guestCourses[idx].name || _guestCourses[idx].code) + ' · 课程资料');
        return;
      }
      var guestCourse = event.target.closest('[data-guest-course]');
      if (guestCourse) { openGuestCourse(Number(guestCourse.dataset.guestCourse)); return; }
      if (event.target.closest('[data-home-course-retry]')) { loadHomeCourses(currentContext()); return; }
      var guestTab = event.target.closest('[data-guest-sort]');
      if (guestTab) { _guestSort = guestTab.dataset.guestSort; renderGuestMaterials(); return; }
      var course = event.target.closest('[data-home-course]');
      if (course) {
        var grid = document.getElementById('homeCourseGrid');
        if (!courseHoverDesktop() && _homeCourses.length > 1 && !grid.classList.contains('is-spread')) setCourseSpread(true);
        else openHomeCourse(Number(course.dataset.homeCourse));
        return;
      }
      var toggle = event.target.closest('.course-stack-toggle');
      if (toggle) { setCourseSpread(!document.getElementById('homeCourseGrid').classList.contains('is-spread')); return; }
      var step = event.target.closest('[data-course-step]');
      if (step) { var rail = document.getElementById('homeCourseGrid'); rail.scrollBy({ left: Number(step.dataset.courseStep) * rail.clientWidth * 0.7, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); return; }
      var retry = event.target.closest('[data-compact-retry]');
      if (retry) { loadCompactHome(); return; }
      var feedTab = event.target.closest('[data-compact-feed]');
      if (feedTab) { setCompactFeedTab(feedTab.getAttribute('data-compact-feed'), { explicit: true }); return; }
      var feedMore = event.target.closest('#compactFeedMore');
      if (feedMore) {
        event.preventDefault();
        if ((['download', 'favorite', 'trending'].indexOf(_compactData.feedKind) !== -1) && typeof showTopDownloaded === 'function') showTopDownloaded(undefined, _compactData.feedKind);
        else if (_compactData.feedKind === 'recent' && typeof showRecentAll === 'function') showRecentAll();
        else showRecommendations();
        return;
      }
      var hotTab = event.target.closest('[data-hot]');
      if (hotTab) { renderCompactHot(hotTab.getAttribute('data-hot')); return; }
      var hotMore = event.target.closest('#compactHotMore');
      if (hotMore && typeof showTopDownloaded === 'function') {
        event.preventDefault();
        showTopDownloaded(undefined, hotMore.dataset.rankingType || 'download');
        return;
      }
      var campusMore = event.target.closest('[data-campus-more]');
      if (campusMore) {
        if (isMobileHome()) {
          openCampusLinksPanel();
        } else {
          setCompactTopExpanded(!_compactData.campusExpanded);
        }
        return;
      }
      // v325：窄屏收拢后的管理入口，按当前显示模式落到对应工作台（openCampusManager
      // 内部再做权限校正：无精选管理权时一律落个人入口）。
      var compactManage = event.target.closest('#campusManageCompactButton');
      if (compactManage) {
        openCampusManager((_compactData.campusPayload || {}).mode === 'personal' ? 'personal' : 'featured');
        return;
      }
      var tab = event.target.closest('[data-discovery]');
      if (tab) { renderCompactDiscovery(tab.getAttribute('data-discovery')); return; }
      var more = event.target.closest('#compactDiscoveryMore');
      if (more) { event.preventDefault(); discoveryMore(_compactData.discoveryKind); return; }
      var homeAction = event.target.closest('[data-home-action="courses"]');
      if (homeAction && typeof showAllCourses === 'function') { event.preventDefault(); showAllCourses(); return; }
      // v324：常青教程帧——普通未修饰的主键点击才接住；Ctrl/Cmd/Shift/中键保留浏览器链接语义
      var tutorialEntry = event.target.closest('[data-tutorial-entry]');
      if (tutorialEntry) {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (typeof showTutorial === 'function') showTutorial();
        return;
      }
      var announcement = event.target.closest('[data-announcement-id]');
      if (announcement && typeof showAnnouncements === 'function') { event.preventDefault(); showAnnouncements(Number(announcement.getAttribute('data-announcement-id'))); return; }
      // 公告卡轮播的常青帧（交流群/反馈问卷）：点击进「关于 → 联系我们」
      var aboutContact = event.target.closest('[data-about-contact]');
      if (aboutContact && typeof showAbout === 'function') { event.preventDefault(); showAbout('contact'); return; }
      var materialLink = event.target.closest('[data-material-link]');
      if (materialLink) {
        event.preventDefault();
        var linked = materialById(materialLink.getAttribute('data-material-link'));
        if (linked && typeof showFileDetail === 'function') showFileDetail(materialFromItem(linked));
        return;
      }
      var download = event.target.closest('[data-download-id]');
      if (download && typeof handleDownloadClick === 'function') { handleDownloadClick(Number(download.dataset.downloadId), download, event); return; }
      var favorite = event.target.closest('[data-favorite-id]');
      if (favorite) {
        event.stopPropagation();
        if (!currentUser) { showLoginModal(); return; }
        var id = favorite.getAttribute('data-favorite-id');
        var context = currentContext();
        favorite.disabled = true;
        api('/api/files/' + id + '/favorite/', { method: 'POST' }).then(function (data) {
          if (!isCurrent(context)) return;
          favorite.innerHTML = homeBookmark(!!data.favorited);
          favorite.classList.toggle('is-favorited', !!data.favorited);
          favorite.setAttribute('aria-label', data.favorited ? '取消收藏' : '收藏资料');
          // 收藏成功的一次性奖励反馈：星标过冲弹跳（reduced-motion 下自动跳过）
          if (data.favorited && typeof replayClass === 'function') replayClass(favorite, 'star-pop', 320);
          [_compactData.recommendations].concat(['recent_uploads', 'top_downloaded', 'top_favorited', 'top_trending'].map(function (key) { return (_compactData.stats || {})[key] || []; })).forEach(function (items) { items.forEach(function (item) { if (String(item.id) === String(id)) item.is_favorited = !!data.favorited; }); });
          home.querySelectorAll('[data-favorite-id="' + id + '"]').forEach(function (button) { button.innerHTML = homeBookmark(!!data.favorited); button.classList.toggle('is-favorited', !!data.favorited); button.setAttribute('aria-label', data.favorited ? '取消收藏' : '收藏资料'); });
        }).catch(function (error) { if (isCurrent(context)) setCompactNote('收藏失败：' + (error.message || '请稍后重试')); }).finally(function () { favorite.disabled = false; });
        return;
      }
      var card = event.target.closest('[data-material-id]');
      if (card && typeof showFileDetail === 'function') {
        var item = materialById(card.getAttribute('data-material-id'));
        if (item) showFileDetail(materialFromItem(item));
      }
    });
    document.addEventListener('click', function (event) {
      var overlay = event.target.closest('.campus-manager-overlay');
      if (overlay && event.target === overlay) closeCampusManager();
    });
    window.addEventListener('resize', function () {
      if (document.body && document.body.dataset.homeLayout === 'compact') {
        renderRecommendationItems(false);
        // 跨越 700px 断点时校园入口默认条数在 4/6 间切换；同内容渲染会被跳过
        renderCompactCampus({ value: _compactData.campusPayload || { items: _compactData.campus }, error: null }, { animate: false });
      }
    });
  }

  window.loadCompactHome = loadCompactHome;
  window.openCampusManager = openCampusManager;
  window.closeCampusManager = closeCampusManager;
  window.openCampusLinksPanel = openCampusLinksPanel;
  window.closeCampusLinksPanel = closeCampusLinksPanel;
  window.resetCampusForm = resetCampusForm;
  window.showRecommendations = showRecommendations;
  window.loadRecommendationsPage = loadRecommendationsPage;
  window.renderRecommendationsPage = renderRecommendationsPage;
  window.addEventListener('bnuauthchange', function () {
    _compactRequest = null;
    clearCompactData();
    syncHomeAudience();
    if (currentContext().userId && _pendingGuestCourse) {
      var pending = _pendingGuestCourse;
      _pendingGuestCourse = null;
      navigateToCourseRecord(pending, document.getElementById('homeCourseNote'));
      return;
    }
    if (!currentContext().userId) _pendingGuestCourse = null;
    if (document.getElementById('homeView') && document.getElementById('homeView').classList.contains('active')) loadCompactHome();
    if (document.getElementById('recommendationsView') && document.getElementById('recommendationsView').classList.contains('active')) loadRecommendationsPage();
  });
  // v324：教程浮窗打开时暂停背后的轮播；关闭后仅当首页可见时恢复
  document.addEventListener('bnututorialopen', function () { compactCarouselRestartTimer(); });
  document.addEventListener('bnututorialclose', function () {
    var homeView = document.getElementById('homeView');
    if (homeView && homeView.classList.contains('active')) compactCarouselRestartTimer();
  });
  // 外观切换（宽松/紧凑布局）后补拉当前布局数据，并放行可能仍被扣住的编排
  window.addEventListener('bnuappearancechange', function () {
    if (document.body && document.body.dataset.homeLayout === 'compact' && document.getElementById('homeView') && document.getElementById('homeView').classList.contains('active')) loadCompactHome();
  });
  function setupCompactRailAsyncScroll() {
    var mq = window.matchMedia ? window.matchMedia('(max-width: 960px)') : null;
    function fitAll() {
      var isNarrow = !!(mq && mq.matches);
      document.querySelectorAll('#homeView .home-rail').forEach(function (rail) {
        var grid = rail.closest('.home-grid');
        if (isNarrow || !grid) {
          rail.style.removeProperty('--rail-start');
          rail.removeAttribute('tabindex');
          return;
        }
        var start = Math.max(0, Math.ceil(grid.getBoundingClientRect().top));
        if (rail.style.getPropertyValue('--rail-start') !== start + 'px') {
          rail.style.setProperty('--rail-start', start + 'px');
        }
        if (rail.scrollHeight > rail.clientHeight) rail.tabIndex = 0;
        else rail.removeAttribute('tabindex');
      });
    }
    window.addEventListener('scroll', fitAll, { passive: true });
    window.addEventListener('resize', fitAll);
    if (typeof ResizeObserver === 'function') {
      var ro = new ResizeObserver(fitAll);
      document.querySelectorAll('#homeView .home-rail, #homeView .page-head, #homeView .guest-hero').forEach(function (el) {
        ro.observe(el);
      });
    }
    fitAll();
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (!getAuthToken()) syncHomeAudience();
    setupCompactEvents();
    setupCompactRailAsyncScroll();
  });
})();
