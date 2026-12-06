/* 有把握的修正（行为与文案），仅用于对比截图；由 Playwright 在页面加载后注入。
   S01：游客打开 /file/<id> 时不再静默回到首页，而是在原地址显示登录占位。
   S11：校园入口空状态文案与按钮名称一致。 */
(function () {
  var css = [
    '.proto-wall{max-width:560px;margin:72px auto;padding:0 24px;text-align:left}',
    '.proto-wall-kicker{color:var(--ink-faint);font-size:13px;margin-bottom:6px}',
    '.proto-wall h1{font-family:var(--serif);font-size:26px;line-height:1.3;font-weight:600;color:var(--ink)}',
    '.proto-wall p{margin-top:10px;color:var(--ink-soft);font-size:15px;line-height:1.7}',
    '.proto-wall-actions{display:flex;gap:10px;margin-top:24px;flex-wrap:wrap}',
    '.proto-wall-actions button{min-height:40px;padding:0 18px;border-radius:var(--radius-sm);font:600 14px/1 var(--sans);cursor:pointer}',
    '.proto-wall-primary{background:var(--primary);color:var(--on-primary);border:1px solid var(--primary)}',
    '.proto-wall-secondary{background:transparent;color:var(--primary);border:1px solid var(--border)}',
    '.proto-wall-note{margin-top:28px;padding-top:16px;border-top:1px solid var(--border-light);color:var(--ink-faint);font-size:13px}'
  ].join('');

  function fileWall(fileId) {
    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    history.replaceState(history.state, '', '/file/' + fileId);
    document.querySelectorAll('.view-section').forEach(function (v) {
      v.classList.remove('active');
      v.style.display = 'none';
    });
    var host = document.getElementById('otherView') || document.getElementById('fileDetailView');
    host.style.display = 'block';
    host.classList.add('active');
    host.innerHTML =
      '<section class="proto-wall" aria-labelledby="protoWallTitle">' +
      '<div class="proto-wall-kicker">资料分享链接</div>' +
      '<h1 id="protoWallTitle">登录后查看这份资料</h1>' +
      '<p>资料详情、预览和下载仅对北师大同学开放。登录后会回到这一页。</p>' +
      '<div class="proto-wall-actions">' +
      '<button type="button" class="proto-wall-primary">登录</button>' +
      '<button type="button" class="proto-wall-secondary">注册账号</button>' +
      '</div>' +
      '<div class="proto-wall-note">也可以先 <a href="/" style="color:var(--primary)">回到首页</a> 浏览课程目录。</div>' +
      '</section>';
  }

  function campusCopy() {
    var nav = document.getElementById('compactCampusLinks');
    if (!nav) return;
    nav.querySelectorAll('*').forEach(function (el) {
      if (el.children.length === 0 && /编辑我的入口/.test(el.textContent)) {
        el.textContent = '还没有添加入口。点击右上角“管理入口”，把常用的校园网站放在这里。';
      }
    });
  }

  window.__protoSafe = { fileWall: fileWall, campusCopy: campusCopy };
})();
