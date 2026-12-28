// ═══════════════════════════════════════════════════════════════
// 我的课表 · timetable.js
// 解析北师大两代教务「学生课表」导出文件，渲染「纸墨 × 中国色」周课表。
// 依赖 utils.js（esc / api / lockScroll）、
// explorer-core.js（courseTree / findPathByCourseId / navToLast）、
// views.js（showExplorer / switchView）。
//
// ① 北京本科：GBK 编码的 HTML 伪装 .xls，纯前端解析；
// ② 珠海校区（本硕博通用）：真二进制 .xls（BIFF），魔数检测后懒加载
//    SheetJS 解析（xlsx.full.min.js，仅此路径加载）。该格式无资料目录
//    体系，导入仅作课程表使用（blob 标记 noLink），本科身份同硕博处理：
//    不链接资料目录、不提供建课入口。
// 两条路径都先把表格展开成二维网格再定位表头，因此被 WPS/Excel 打开后
// 另存（丢失 thead/tbody、表头拆成 rowspan 两行、个人信息行被清空）的
// 文件同样可解析。
//
// 教务文件结构：支持“课程明细表”和新版“按星期网格”两种导出布局。
// 课程明细表结构：
//   · 标题「北京师范大学学生选课课程表」+（XXXX-XXXX学年XX学期）
//   · 学号/姓名/所在班级/选课课程门数/总学分
//   · 表头：[课程号]课程名|总学时|学分|上课班号|任课教师|上课时间、地点|修读性质|...
//   · 时间格语法：`1-16周(单) 五[7-8] 邱季端体武馆-109(30),9-16周(双) 六[11-12] 网上自学(400)`
//     即 周次段(可单/双) + 星期([一二三四五六日]，可带周/星期前缀) + [起-止节] + 教室(容量)，逗号分段
// 按星期网格结构：课程格内按“课程名 / 教师 / 周次[节次] / 教室”分行，
// 星期和节次由表格列、行确定；同一课程的不同周次可能连续拼在同一个格内。
//
// 课程链接：导入时保留课程代码（不展示）。每门课通过代码在课程树中定位：
//   · 已建课 → 卡片可点击，按用户身份标签优先从对应课程树入口跳到资料列表
//   · 未建课 → 导入确认时由用户选择位置（GEN* 归通识课选分类；其余归专业课
//     选学院+层级），确认后自动提交新课程申请，批准前点击不可跳转
// ═══════════════════════════════════════════════════════════════

// 课表数据按账号隔离存储（此前用全局 key，同一浏览器换账号会看到别人的课表）
function ttStoreKey() {
  return 'bnusparks_timetable_v1_u' + (currentUser && currentUser.id ? currentUser.id : 'anon');
}
function ttSchemeKey() {
  return 'bnusparks_timetable_scheme_u' + (currentUser && currentUser.id ? currentUser.id : 'anon');
}
// 视图偏好（课表网格 / 课程列表）同样按账号本地记忆，不随云端同步（设备级 UI 偏好）
function ttViewKey() {
  return 'bnusparks_timetable_view_u' + (currentUser && currentUser.id ? currentUser.id : 'anon');
}

// 节次时间显示（移动端时间列小字）设备级开关：'0'=隐藏，其余/缺省=显示
function ttTimeKey() {
  return 'bnusparks_timetable_time_u' + (currentUser && currentUser.id ? currentUser.id : 'anon');
}

// [废案禁用] 教室查询已全域禁用
function ttClassroomsAllowed() {
  // return !!(currentUser && currentUser.role && currentUser.role !== 'user');
  return false;
}

// 配色方案（默认「暖秋」即 CSS 基础变量）。每套 = 暖组 w（有资料）× 冷组 c
// （无资料）成对设计，切换时两组一起换。冷暖安全区：暖组 ∈ [322,85]、
// 冷组 ∈ [158,305]，组间间隔 ≥76°；组内区分度由 CSS 八档水洗阶梯承担。
// 与 timetable.css 的 .tt-sch-* 变量同一份色相表，两处需同步维护。
var TT_SCHEMES = [
  { id: 'zhongguo', name: '暖秋', w: [16, 42, 58, 66, 10, 48, 28, 22],  c: [222, 196, 176, 240, 252, 208, 186, 230] },
  { id: 'danqing',  name: '丹青', w: [5, 28, 350, 45, 325, 12, 55, 335],  c: [200, 230, 172, 255, 185, 245, 215, 285] },
  { id: 'nuan',     name: '海棠', w: [350, 15, 45, 340, 55, 322, 25, 70], c: [268, 292, 246, 300, 254, 280, 238, 286] },
  { id: 'zi',       name: '绛纱', w: [355, 20, 335, 10, 40, 322, 30, 50], c: [245, 270, 230, 290, 238, 300, 222, 255] },
  { id: 'jusong',   name: '橘颂', w: [28, 55, 8, 45, 35, 355, 62, 15],   c: [178, 202, 162, 216, 170, 230, 158, 192] },
  { id: 'qing',     name: '蜜茶', w: [54, 68, 38, 75, 58, 25, 44, 15],   c: [165, 192, 178, 212, 185, 232, 200, 172] },
  { id: 'zhuqing',  name: '竹青', w: [82, 48, 66, 36, 58, 30, 72, 42],   c: [200, 225, 185, 245, 195, 265, 175, 210] },
  { id: 'qingjin',  name: '青金', w: [52, 72, 36, 82, 20, 44, 62, 28],   c: [245, 265, 230, 285, 238, 220, 300, 252] }
];

// BNU 标准作息（12 节）
var TT_PERIODS = [
  ['08:00', '08:45'], ['08:55', '09:40'], ['10:00', '10:45'], ['10:55', '11:40'],
  ['13:30', '14:15'], ['14:25', '15:10'], ['15:30', '16:15'], ['16:25', '17:10'],
  ['18:00', '18:45'], ['18:55', '19:40'], ['19:50', '20:35'], ['20:45', '21:30']
];
var TT_DAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
// 12 节 → 网格行号（1=表头，2-13 连续对应 1-12 节；v276 起不再有午休/傍晚分隔行，
// 时段间隔靠时间列数字自明，网格与主流课表 App 一致连续无洞）
var TT_ROW_OF_PERIOD = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];

var ttState = {
  data: null, week: 1, maxWeek: 20, start: '', scheme: 'zhongguo', view: 'grid',
  editing: false, links: {}, counts: {}, _countKey: '', _countError: false,
  requestStatuses: {}, _requestStatusKey: '', _requestStatusAt: 0, _requestStatusPromise: null,
  _treeError: false, cloudUpdatedAt: null, cloudSynced: false,
  viewerMode: false, viewerUserName: '', viewerEducation: '', viewerCourseNavEdu: '', viewerCollege: '', _renderRoot: null, _inlineBody: null
};

// 课表既可以渲染在独立页面，也可以嵌入管理员用户主页。
// 嵌入模式下所有课表内部节点都从当前 shell 查找，避免与隐藏的主课表视图串台。
function ttScopedElement(id) {
  var root = ttState._renderRoot;
  if (root && root.querySelector) return root.querySelector('#' + id);
  return document.getElementById(id);
}

// 同 ttScopedElement，但返回当前渲染根下命中的全部元素（周次导航桌面/移动端镜像两份）
function ttScopedAll(selector) {
  var root = ttState._renderRoot;
  var list = (root && root.querySelectorAll)
    ? root.querySelectorAll(selector)
    : document.querySelectorAll(selector);
  return Array.prototype.slice.call(list);
}

// ── 解析：字节 → 文本（教务文件是 GBK；UTF-8 优先探测） ──
function ttDecodeBuffer(buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch (e) { return new TextDecoder('gbk').decode(buffer); }
}

function ttInputValue(doc, selector) {
  var el = doc.querySelector(selector);
  return el ? String(el.value || el.getAttribute('value') || '').trim() : '';
}

// 新版网格导出把学号和学年放在 hidden input 中，不再输出明细表里的文字元数据。
function ttReadHiddenMeta(doc, meta) {
  if (!meta.studentId) meta.studentId = ttInputValue(doc, 'input[name="xh"], input#xh');
  if (!meta.semester) {
    var year = ttInputValue(doc, 'input[name="xn"], input#xn');
    var term = ttInputValue(doc, 'input[name="xq_m"], input#xq_m');
    if (/^(?:19|20)\d{2}$/.test(year)) {
      var termName = term === '2' ? '第二学期' : (term === '0' || term === '1' ? '第一学期' : '');
      meta.semester = year + '-' + (parseInt(year, 10) + 1) + '学年' + termName;
    }
  }
}

function ttEmptyMeta() {
  return { semester: '', studentName: '', studentId: '', className: '', courseCount: 0, credits: '' };
}

// 标题与个人信息文字 → meta。原始导出里这些文字在表格之外，WPS/Excel 重存后
// 进了表格单元格，且单元格之间可能没有空白分隔，所以取值要在下一个标签处截断；
// 任一项缺失（用户删掉学号姓名再导入）只是留空，不影响课程解析。
function ttReadMetaText(text, meta) {
  var m;
  if (!meta.semester && (m = text.match(/[（(]((?:19|20)\d{2}[^（）()]*?学年[^（）()]*?学期)[）)]/))) meta.semester = m[1];
  // 珠海标题行直接内嵌学期（「…2026-2027学年秋季学期学生课表」），无括号
  if (!meta.semester && (m = text.match(/(?:19|20)\d{2}[-—~－](?:19|20)\d{2}学年(?:秋季学期|春季学期|第[一二12]学期|秋季|春季)/))) meta.semester = m[0];
  if (!meta.studentId && (m = text.match(/学号[:：]\s*([A-Za-z0-9]+)/))) meta.studentId = m[1];
  if (!meta.studentName && (m = text.match(/姓名[:：]\s*(\S+?)(?=\s|所在班级|学号[:：]|选课课程门数|总学分|$)/))) meta.studentName = m[1];
  if (!meta.className && (m = text.match(/所在班级[:：]\s*(\S+?)(?=\s|选课课程门数|总学分|学号[:：]|姓名[:：]|$)/))) meta.className = m[1];
  if (!meta.courseCount && (m = text.match(/选课课程门数[:：]\s*(\d+)/))) meta.courseCount = parseInt(m[1], 10);
  if (!meta.credits && (m = text.match(/总学分[:：]\s*(\d+(?:\.\d+)?)/))) meta.credits = m[1];
  if (!meta.campus && /珠海/.test(text)) meta.campus = '珠海';
}

// ── 解析：表头列映射 + 单行 → course（北京本科 HTML 明细表与
// 珠海校区二进制 .xls 明细表共用） ──

// 表头标签 → 列号。两代表头措辞不同（课程名称/上课时间地点），按包含关系匹配。
// 标签先去掉空白和分隔符：原始导出表头用 <br> 换行（取文本后成「总,学时」），
// 多行表头拼接后也可能带分隔符。
function ttHeaderIndex(labels) {
  var idx = {};
  Array.prototype.forEach.call(labels, function (label, k) {
    var lb = String(label || '').replace(/[\s,，、;；]+/g, '');
    if (!lb) return;
    if (lb.indexOf('课程代码') >= 0 || /^课程(?:编号|号)$/.test(lb)) idx.code = k;
    else if (lb.indexOf('课程名') >= 0) idx.name = k;
    else if (lb.indexOf('学时') >= 0) idx.hours = k;
    else if (lb.indexOf('学分') >= 0) idx.credits = k;
    else if (lb.indexOf('班号') >= 0) idx.classNo = k;
    else if (lb.indexOf('教师') >= 0) idx.teachers = k;
    else if (lb.indexOf('上课时间') >= 0 || (lb.indexOf('时间') >= 0 && lb.indexOf('地点') >= 0)) idx.time = k;
    else if (lb.indexOf('性质') >= 0) idx.nature = k;
    else if (lb.indexOf('学号') >= 0) idx.studentId = k;
    else if (lb === '姓名') idx.studentName = k;
    else if (lb.indexOf('所在班级') >= 0) idx.className = k;
  });
  return idx;
}

// 表头碎片、汇总行与个人信息标签不是课程：WPS/Excel 重存会把这些文字放进
// 普通表格行，网格扫描时它们可能出现在表头之后。
var TT_NOISE_NAME = /^(?:[\[【]?课程号[\]】]?课程名|课程名称?|课程代码|总?学时|(?:上课)?班号|(?:修读)?性质|(?:辅修)?标志|(?:是否)?免听|合计|总计|小计|备注|说明|学号|姓名|所在班级|选课课程门数|总学分)(?:[:：]|$)/;

// 一行数据（cells 按列号取文本）→ course 对象；无课程名或命中噪声标签的行返回 null。
// 珠海格式课程代码独立成列，北京格式从名称方括号里取，两者取并。
function ttCleanTeachers(raw) {
  return String(raw || '').split(/[;；,，、]/).map(function (s) {
    return s.replace(/\s*(?:\[[^\]]*\]|【[^】]*】)\s*$/, '').trim();
  }).filter(function (s, i, all) { return s && all.indexOf(s) === i; });
}

function ttCourseRow(cells, idx) {
  if (!idx || idx.name === undefined || !cells[idx.name]) return null;
  var rawName = String(cells[idx.name]).trim();
  if (!rawName || TT_NOISE_NAME.test(rawName)) return null;
  var parsed = ttSplitCourseName(rawName);
  if (!parsed.name) return null;
  var pick = function (k) {
    if (k === undefined) return '';
    var v = cells[k];
    return v === null || v === undefined ? '' : String(v).trim();
  };
  var timeRaw = pick(idx.time);
  return {
    code: pick(idx.code) || parsed.code,
    name: parsed.name,
    teachers: ttCleanTeachers(pick(idx.teachers)),
    hours: pick(idx.hours),
    credits: pick(idx.credits),
    classNo: pick(idx.classNo),
    nature: pick(idx.nature),
    timeRaw: timeRaw,
    meetings: ttMergeMeetings(ttParseMeetings(timeRaw))
  };
}

// ── 解析：表格 → 二维网格 → 课程列表（HTML 明细表与二进制 .xls 共用） ──
// 教务原始导出的表头在 <thead> 单行里、「总<br>学时」靠 <br> 换行。经 WPS/Excel
// 打开再保存后：thead/tbody 消失、<br> 表头被拆成 rowspan 两行（「总」「学时」）、
// display:none 的隐藏列变成无表头的空列、学号/姓名行可能被用户清空。因此不依赖
// thead，而是把表格按 rowspan/colspan（HTML）或合并单元格（SheetJS）展开成网格：
// 被跨越的位置与来源格共用同一对象，合并多行表头时据此去重。

// 单元格文本：<br> 转分隔符避免多行内容粘连，&nbsp; 还原为空格
function ttCellText(td) {
  var clone = td.cloneNode(true);
  Array.prototype.forEach.call(clone.querySelectorAll('br'), function (br) {
    br.parentNode && br.parentNode.replaceChild(document.createTextNode(','), br);
  });
  return (clone.textContent || '').replace(/\u00a0/g, ' ').trim();
}

// <table> → 网格。只取本表自身的行（table.rows 不含嵌套表的行），展开后
// 行列号与视觉位置一致。
function ttTableGrid(table) {
  var grid = [], spans = [], rows = table.rows || [];
  var span = function (td, name) {
    var v = parseInt(td.getAttribute(name), 10);
    return v > 1 ? Math.min(v, 200) : 1;
  };
  for (var r = 0; r < rows.length; r++) {
    var cells = rows[r].cells, line = [], c = 0;
    for (var k = 0; k < cells.length; k++) {
      while (spans[c] && spans[c].left > 0) { line[c] = spans[c].cell; spans[c].left--; c++; }
      var cell = { t: ttCellText(cells[k]) };
      var cs = span(cells[k], 'colspan'), rs = span(cells[k], 'rowspan');
      for (var j = 0; j < cs; j++) {
        line[c] = cell;
        if (rs > 1) spans[c] = { left: rs - 1, cell: cell };
        c++;
      }
    }
    for (; c < spans.length; c++) {
      if (spans[c] && spans[c].left > 0) { line[c] = spans[c].cell; spans[c].left--; }
    }
    grid.push(line);
  }
  return grid;
}

// SheetJS 工作表 → 网格。行数组按从 A1 起的绝对坐标取（默认从 !ref 起点取，
// 会与 !merges 的绝对坐标错位），合并区域内所有位置复用左上角单元格对象。
function ttSheetGrid(ws) {
  if (!ws || !ws['!ref']) return [];
  var range = XLSX.utils.decode_range(ws['!ref']);
  var end = { r: Math.min(range.e.r, 2000), c: Math.min(range.e.c, 255) };
  var rows = XLSX.utils.sheet_to_json(ws, {
    header: 1, raw: false, defval: '', blankrows: true,
    range: { s: { r: 0, c: 0 }, e: end }
  });
  var grid = rows.map(function (row) {
    return row.map(function (v) { return { t: v === null || v === undefined ? '' : String(v).trim() }; });
  });
  (ws['!merges'] || []).forEach(function (m) {
    var origin = m && m.s && m.e && grid[m.s.r] && grid[m.s.r][m.s.c];
    if (!origin) return;
    for (var r = m.s.r; r <= m.e.r && r < grid.length; r++) {
      for (var c = m.s.c; c <= m.e.c && c <= end.c; c++) grid[r][c] = origin;
    }
  });
  return grid;
}

function ttGridTexts(row) {
  return (row || []).map(function (cell) { return cell ? cell.t : ''; });
}

function ttGridIsHeaderRow(row) {
  var idx = ttHeaderIndex(ttGridTexts(row));
  return idx.name !== undefined && idx.time !== undefined;
}

// 「按周方式显示」网格导出的首行是「星期一…星期日」；WPS/Excel 重存会丢掉
// 原模板的 xkinfo 类名，改按这一文本签名识别。
function ttGridIsWeekLayout(grid) {
  return grid.some(function (row) {
    var hits = 0;
    ttGridTexts(row).forEach(function (t) {
      if (/^(?:星期|周)[一二三四五六日天]$/.test(t.replace(/\s+/g, ''))) hits++;
    });
    return hits >= 5;
  });
}

// 网格 → { idx, courses }；找不到课程表头返回 null。
// 自上而下找首个同时含「课程名」「上课时间」的行作表头起点；表头高度取该行各格
// 向下延伸的最大行数（rowspan / 合并单元格），多行表头按列拼接不同来源格的文字
// （「总」+「学时」→「总学时」）后再做列映射。表头之前的标题、个人信息行不参与
// 课程解析，之后再次出现的表头行跳过。meta 里为空的学号/姓名/班级按列补齐
// （珠海格式这些字段独立成列）。
function ttGridCourses(grid, meta) {
  var top = -1;
  for (var r = 0; r < grid.length; r++) {
    if (ttGridIsHeaderRow(grid[r])) { top = r; break; }
  }
  if (top < 0) return null;
  var depth = 1;
  grid[top].forEach(function (cell, c) {
    var d = 1;
    while (cell && grid[top + d] && grid[top + d][c] === cell) d++;
    if (d > depth) depth = d;
  });
  // 合并信息丢失的导出（表头第二行是独立的空格 + 短标签）：紧随表头、课程名与
  // 时间列为空、其余非空格都是不含数字的短标签的行，同样并入表头
  var head = ttHeaderIndex(ttGridTexts(grid[top]));
  var next = ttGridTexts(grid[top + depth]);
  if (next.length && !next[head.name] && !next[head.time]) {
    var labels = next.filter(Boolean);
    if (labels.length && labels.every(function (s) { return s.length <= 8 && !/\d/.test(s); })) depth++;
  }
  var width = 0;
  for (var h = 0; h < depth; h++) width = Math.max(width, (grid[top + h] || []).length);
  var merged = [];
  for (var c2 = 0; c2 < width; c2++) {
    var parts = [], seen = [];
    for (var h2 = 0; h2 < depth; h2++) {
      var cell = grid[top + h2] && grid[top + h2][c2];
      if (!cell || seen.indexOf(cell) >= 0) continue;
      seen.push(cell);
      if (cell.t) parts.push(cell.t);
    }
    merged.push(parts.join(''));
  }
  var idx = ttHeaderIndex(merged);
  var courses = [];
  for (var r2 = top + depth; r2 < grid.length; r2++) {
    if (ttGridIsHeaderRow(grid[r2])) continue;
    var cells = ttGridTexts(grid[r2]);
    var course = ttCourseRow(cells, idx);
    if (!course) {
      var empty = function (key) { return idx[key] === undefined || !String(cells[idx[key]] || '').trim(); };
      var teacher = idx.teachers === undefined ? '' : cells[idx.teachers] || '';
      var time = idx.time === undefined ? '' : cells[idx.time] || '';
      if (courses.length && empty('name') && empty('code') && empty('credits') && empty('hours') &&
          !cells.some(function (v) { return TT_NOISE_NAME.test(String(v || '').trim()); }) && (teacher || time)) {
        var last = courses[courses.length - 1];
        last.teachers = ttCleanTeachers(last.teachers.concat(ttCleanTeachers(teacher)).join(';'));
        if (time) last.timeRaw = [last.timeRaw, time].filter(Boolean).join(',');
        last.meetings = ttMergeMeetings(ttParseMeetings(last.timeRaw));
      }
      continue;
    }
    courses.push(course);
    if (meta) {
      ['studentId', 'studentName', 'className'].forEach(function (key) {
        if (!meta[key] && idx[key] !== undefined && cells[idx[key]]) meta[key] = cells[idx[key]];
      });
    }
  }
  return { idx: idx, courses: courses };
}

// ── 解析：二进制 Excel 网格（珠海校区教务「学生课表.xls」，或经 WPS/Excel 另存为
// 真 Excel 的明细表）→ { meta, courses } ──
// 该导出没有资料目录体系：返回 noLink 标记，导入仅作课程表使用（本科身份同硕博处理）。
function ttParseGridImport(grid) {
  var meta = ttEmptyMeta();
  ttReadMetaText(grid.map(function (row) { return ttGridTexts(row).join(' '); }).join(' '), meta);
  var found = ttGridCourses(grid, meta);
  if (!found) {
    return ttGridIsWeekLayout(grid)
      ? { meta: meta, courses: [], rejected: 'grid' }
      : { meta: meta, courses: [] };
  }
  var creditsSum = 0, hasCredits = false;
  found.courses.forEach(function (c) {
    if (c.credits && parseFloat(c.credits)) { creditsSum += parseFloat(c.credits); hasCredits = true; }
  });
  if (!meta.credits && hasCredits) meta.credits = creditsSum.toFixed(1);
  if (!meta.courseCount) meta.courseCount = found.courses.length;
  meta.sourceFormat = 'detail-table-xls';
  return { meta: meta, courses: found.courses, noLink: true };
}

function ttIsPdf(buffer, file) {
  var bytes = new Uint8Array(buffer || new ArrayBuffer(0));
  for (var i = 0; i + 5 <= Math.min(bytes.length, 16); i++) {
    if (bytes[i] === 37 && bytes[i+1] === 80 && bytes[i+2] === 68 && bytes[i+3] === 70 && bytes[i+4] === 45) return true;
  }
  return !!(file && (/\.pdf$/i.test(file.name || '') || (file.type || '').toLowerCase() === 'application/pdf'));
}

function ttParsePdfPayload(payload) {
  var meta = ttEmptyMeta();
  ttReadMetaText(String(payload.metaText || ''), meta);
  var grid = [];
  (payload.tables || []).forEach(function (table) {
    (table || []).forEach(function (row) {
      grid.push((row || []).map(function (cell) { return { t: String(cell || '').trim() }; }));
    });
  });
  if (ttGridIsWeekLayout(grid)) return { meta: meta, courses: [], rejected: 'grid' };
  var found = ttGridCourses(grid, meta);
  var courses = found ? found.courses : [];
  var credits = courses.reduce(function (sum, c) { var n = parseFloat(c.credits); return sum + (isFinite(n) ? n : 0); }, 0);
  if (!meta.credits && courses.some(function (c) { return c.credits && isFinite(parseFloat(c.credits)); })) {
    var roundedCredits = Math.round(credits * 100) / 100;
    meta.credits = (Math.round(roundedCredits * 100) % 10 === 0) ? roundedCredits.toFixed(1) : String(roundedCredits);
  }
  if (!meta.courseCount) meta.courseCount = courses.length;
  meta.sourceFormat = 'detail-table-pdf';
  var result = { meta: meta, courses: courses };
  if (meta.campus === '珠海') result.noLink = true;
  return result;
}

function ttParsePdfFile(file) {
  var fd = new FormData();
  fd.append('file', file);
  return api('/api/user/timetable/parse-pdf/', { method: 'POST', body: fd }).then(ttParsePdfPayload);
}

// 二进制 Excel 检测：BIFF 复合文档（.xls）或 zip 容器（.xlsx）魔数。
// 文本解码只会得到乱码，这类文件交由 SheetJS 解析。
function ttIsBinaryExcel(buffer) {
  if (!buffer || !buffer.byteLength) return false;
  var b = new Uint8Array(buffer, 0, Math.min(8, buffer.byteLength));
  var cdf = b[0] === 0xD0 && b[1] === 0xCF && b[2] === 0x11 && b[3] === 0xE0;
  var zip = b[0] === 0x50 && b[1] === 0x4B;
  return cdf || zip;
}

// SheetJS 懒加载：仅二进制 Excel 导入路径用到，不影响常规首屏
function ttLoadXlsxLib() {
  if (typeof XLSX !== 'undefined') return Promise.resolve();
  return new Promise(function (resolve, reject) {
    var s = document.createElement('script');
    s.src = '/static/js/xlsx.full.min.js?v=259';
    s.onload = function () { resolve(); };
    s.onerror = function () { reject(new Error('解析组件加载失败，请检查网络后重试')); };
    document.head.appendChild(s);
  });
}

function ttParseBinaryExcel(buffer) {
  return ttLoadXlsxLib().then(function () {
    var wb = XLSX.read(buffer, { type: 'array' });
    var names = (wb && wb.SheetNames) || [];
    if (!names.length) throw new Error('文件中没有工作表');
    // 课表通常在首个工作表；另存时若被挪到其他表，取首个解析出课程的工作表
    var first = null;
    for (var i = 0; i < names.length; i++) {
      var parsed = ttParseGridImport(ttSheetGrid(wb.Sheets[names[i]]));
      if (parsed.courses.length) return parsed;
      if (!first) first = parsed;
    }
    return first;
  });
}

// ── 解析：HTML 文本 → { meta, courses } ──
function ttParseImport(htmlText) {
  var doc = new DOMParser().parseFromString(htmlText, 'text/html');
  var meta = ttEmptyMeta();
  ttReadMetaText((doc.body && doc.body.textContent) || '', meta);
  ttReadHiddenMeta(doc, meta);

  // 「按周方式显示」网格导出（xkinfo 模板）直接拒收：不带课程代码、一格堆多个
  // 教学班（同名课会被拆成多份重复课程），解析不出准确课程列表。
  // rejected 标记由 ttOnFilePicked 转成「说明原因 + 重弹教程」。
  if (doc.querySelector('.xkinfo')) return { meta: meta, courses: [], rejected: 'grid' };

  // 定位课程表：首个表头同时含「课程名」和「上课时间」的表格（含嵌套表）
  var tables = doc.querySelectorAll('table');
  var weekly = false;
  for (var i = 0; i < tables.length; i++) {
    var grid = ttTableGrid(tables[i]);
    var found = ttGridCourses(grid, meta);
    if (found) {
      meta.sourceFormat = 'detail-table';
      return { meta: meta, courses: found.courses };
    }
    if (ttGridIsWeekLayout(grid)) weekly = true;
  }
  if (weekly) return { meta: meta, courses: [], rejected: 'grid' };
  return { meta: meta, courses: [] };
}

// 「[ECO12004]中级微观经济学」或「(0701001)高等代数」/「（20260012）课程名」→ { code, name }
function ttSplitCourseName(raw) {
  var text = String(raw || '');
  var m = text.match(/^\s*[\[【]?\s*([A-Za-z]{2,5}\d[A-Za-z0-9]*)\s*[\]】]?\s*(.+)$/);
  if (m) return { code: m[1], name: m[2].trim() };
  m = text.match(/^\s*[\[【(（]\s*(\d{6,12}|(?=[A-Za-z0-9-]*[A-Za-z])[A-Za-z0-9-]{4,16})\s*[\]】)）]\s*(.+)$/);
  if (m) return { code: m[1], name: m[2].trim() };
  return { code: '', name: text.trim() };
}

// 时间格语法（两代教务导出通用）：周次段 + 星期 + [起-止节] + 教室(容量)，段间逗号分隔。
// 周次段除「1-16周」「7周」「1-16周(单)」外，还有珠海校区研究生导出的离散列表
// 「9,10周」「2,3,5,8,12,16周」——逗号既是段分隔符又是周列表内部分隔符，不能先按
// 逗号切段：改为顺序扫描，每段从周次标记起读，教室文本读到下一处周次标记为止。
// 「2-8周 [ ]」这类无星期/节次的段（自学课）解析为空，只进课程列表不进网格。
function ttParseMeetings(raw) {
  var s = String(raw || '').replace(/\s+/g, '');
  if (!s) return [];
  var marks = [], m;
  var re = /(\d{1,2}(?:[-—~－]\d{1,2})?(?:[，,、]\d{1,2}(?:[-—~－]\d{1,2})?)*)周(?:[（(](单|双)[）)])?/g;
  while ((m = re.exec(s))) {
    marks.push({ i: m.index, weeks: m[1], parity: m[2] === '单' ? 1 : m[2] === '双' ? 2 : 0 });
  }
  if (!marks.length) {
    // 无周次标记的裸段（「五[7-8] 教三楼101」）：整格按 1-16 周处理
    var mt0 = ttParseMeetingSeg(s, 0, { ws: 1, we: 16 });
    return mt0 ? [mt0] : [];
  }
  var out = [];
  for (var k = 0; k < marks.length; k++) {
    var seg = s.slice(marks[k].i, k + 1 < marks.length ? marks[k + 1].i : s.length);
    ttExpandWeekToken(marks[k].weeks, marks[k].parity).forEach(function (run) {
      var mt = ttParseMeetingSeg(seg, marks[k].parity, run);
      if (mt) out.push(mt);
    });
  }
  return out;
}

// 周次标记（「1-16」「9,10」「2,3,5,8,12,16」「7」）→ 连续周区间列表；
// 离散列表先按单双周过滤，奇偶步长为 2 的相邻周归入同区间
function ttExpandWeekToken(weeks, parity) {
  var nums = [];
  weeks.split(/[，,、]/).forEach(function (part) {
    var m = part.match(/^(\d{1,2})(?:[-—~－](\d{1,2}))?$/);
    if (!m) return;
    var a = parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : a;
    if (b < a) { var tmp = a; a = b; b = tmp; }
    for (var w = Math.max(1, a); w <= Math.min(60, b); w++) if (nums.indexOf(w) < 0) nums.push(w);
  });
  if (parity === 1) nums = nums.filter(function (v) { return v % 2 === 1; });
  else if (parity === 2) nums = nums.filter(function (v) { return v % 2 === 0; });
  nums.sort(function (p, q) { return p - q; });
  var step = parity ? 2 : 1;
  var runs = [];
  nums.forEach(function (w) {
    var last = runs[runs.length - 1];
    if (last && w === last.we + step) last.we = w;
    else runs.push({ ws: w, we: w });
  });
  return runs;
}

// 单段：周次标记之后的部分 → 星期 + [起-止节] + 教室(容量)；run 为该段周区间。
// 星期紧跟周次标记（可带周/星期前缀），避免把教室名里的数字误当星期。
function ttParseMeetingSeg(seg, parity, run) {
  var rest = seg.replace(/^\d{1,2}(?:[-—~－]\d{1,2})?(?:[，,、]\d{1,2}(?:[-—~－]\d{1,2})?)*周(?:[（(](单|双)[）)])?/, '');
  var m;
  var mt = { ws: run.ws, we: run.we, parity: parity, day: 0, ps: 0, pe: 0, room: '' };
  if ((m = rest.match(/^(?:周|星期)?([一二三四五六日天])/))) {
    var ch = m[1];
    mt.day = ch === '日' || ch === '天' ? 7 : '一二三四五六'.indexOf(ch) + 1;
  } else return null;
  rest = rest.slice(m[0].length);
  // 节次：[7-8] / [5] / [9-11]
  if ((m = rest.match(/^[\[【](\d{1,2})(?:[-—~－](\d{1,2}))?节?[\]】]/))) {
    mt.ps = parseInt(m[1], 10);
    mt.pe = m[2] !== undefined ? parseInt(m[2], 10) : mt.ps;
    if (mt.pe < mt.ps) { var t2 = mt.ps; mt.ps = mt.pe; mt.pe = t2; }
  }
  // 教室：] 之后的部分，剥掉段尾分隔逗号与尾部容量括号 (60)
  var ri = rest.search(/[\]】]/);
  if (ri >= 0) {
    mt.room = rest.slice(ri + 1).replace(/[，,;；]+$/, '').replace(/[（(]\d+[）)]$/, '');
  }
  if (!mt.day || !mt.ps || mt.ps > 12) return null;
  mt.pe = Math.min(Math.max(mt.pe, mt.ps), 12);
  return mt;
}

// 教室收敛：同段多教室去重；超两处压缩为「首教室等N处」（卡片宽度有限）
function ttCompactRooms(rooms) {
  if (!rooms || !rooms.length) return '';
  var uniq = [];
  rooms.forEach(function (r) { if (r && uniq.indexOf(r) < 0) uniq.push(r); });
  if (!uniq.length) return '';
  if (uniq.length <= 2) return uniq.join('/');
  return uniq[0] + '等' + uniq.length + '教室';
}

// ── 时段合并：教务导出把「同一时段多个可选教室」「分周排课」「连堂」逐条列示，
// 直接渲染会在网格同一格里叠出多张互相截断的课程卡、把连堂切成多块。规则：
//   ① 同(星期+节次+单双周)且周次相交/相接 → 并周次为一段（6周+7-8周+…+16周→6-16周）；
//   ② 同(星期+单双周+周次)且节次相接 → 并连堂（5-6节+7-8节→5-8节）；
//   ③ 合并中遇到的教室并入同段（>2 处收敛显示）。
// 幂等：对已合并数据重复执行结果不变（编辑器里的段是用户显式意图，不在此二次合并）。
function ttMergeMeetings(meetings) {
  var slots = {};
  (meetings || []).forEach(function (mt) {
    if (!mt || !mt.day || !mt.ps) return;
    var k = mt.day + '|' + mt.ps + '|' + mt.pe + '|' + (mt.parity || 0);
    (slots[k] = slots[k] || []).push({ ws: mt.ws, we: mt.we, rooms: mt.room ? [mt.room] : [] });
  });
  var flat = [];
  Object.keys(slots).forEach(function (k) {
    var parts = k.split('|');
    var segs = slots[k].sort(function (a, b) { return (a.ws - b.ws) || (a.we - b.we); });
    var acc = [];
    segs.forEach(function (s) {
      var last = acc[acc.length - 1];
      if (last && s.ws <= last.we + 1) {
        if (s.we > last.we) last.we = s.we;
        s.rooms.forEach(function (r) { if (last.rooms.indexOf(r) < 0) last.rooms.push(r); });
      } else {
        acc.push({ ws: s.ws, we: s.we, rooms: s.rooms.slice() });
      }
    });
    acc.forEach(function (seg) {
      // roomsFull：多教室任选段（>2 间）保存完整名单，供悬停提示如实展示；
      // 行内仍用 ttCompactRooms 摘要。存量旧数据无此字段，优雅退化为摘要。
      flat.push({
        day: +parts[0], ps: +parts[1], pe: +parts[2], parity: +parts[3],
        ws: seg.ws, we: seg.we,
        room: ttCompactRooms(seg.rooms),
        roomsFull: seg.rooms.length > 2 ? seg.rooms.join('、') : '',
        _rooms: seg.rooms
      });
    });
  });
  // 连堂合并：同 day+parity+周次且节次相接的相邻段并为一块
  flat.sort(function (a, b) {
    return (a.day - b.day) || (a.parity - b.parity) || (a.ws - b.ws) || (a.we - b.we) || (a.ps - b.ps);
  });
  var merged = [];
  flat.forEach(function (mt) {
    var prev = merged[merged.length - 1];
    if (prev && prev.day === mt.day && prev.parity === mt.parity &&
        prev.ws === mt.ws && prev.we === mt.we && prev.pe + 1 === mt.ps) {
      prev.pe = mt.pe;
      var allRooms = (prev._rooms || (prev.room ? prev.room.split('/') : []))
        .concat(mt._rooms || (mt.room ? mt.room.split('/') : []));
      prev._rooms = allRooms.filter(function (r, i) { return r && allRooms.indexOf(r) === i; });
      prev.room = ttCompactRooms(prev._rooms);
      prev.roomsFull = prev._rooms.length > 2 ? prev._rooms.join('、') : '';
    } else {
      merged.push(mt);
    }
  });
  merged.forEach(function (m) { delete m._rooms; });
  return merged;
}

// 存量数据归一化：导入时未合并的旧课表（本地存储/云端拉取）在进入 ttState 前补一次合并
function ttNormalizeMeetings(data) {
  if (!data || !Array.isArray(data.courses)) return data;
  data.courses.forEach(function (c) {
    if (Array.isArray(c.meetings)) c.meetings = ttMergeMeetings(c.meetings);
    // 存量数据可能缺 teachers（列表渲染直接 .length 会崩），在此统一兜底
    if (!Array.isArray(c.teachers)) c.teachers = c.teachers ? [String(c.teachers)] : [];
  });
  return data;
}

// ── 多学期课表槽（切换课表）：整个槽表就挂在活动表 blob 的 slots/activeId 字段上，
// 本地 ttSaveStore 与云端 /api/user/timetable/ 全链路原样携带，服务端零改动。
// 云端只认顶层 courses/importedAt（活动表平铺其中），旧版前端读到新 blob 也只当单表用。
var TT_SLOT_MAX = 8;

function ttNewSlotId() {
  return 'tts' + Date.now().toString(36) + Math.floor(Math.random()*1296).toString(36);
}

// 槽内数据不能递归携带 slots/activeId，剥成纯整表 blob
function ttStripSlotFields(blob) {
  var copy = JSON.parse(JSON.stringify(blob || {}));
  delete copy.slots;
  delete copy.activeId;
  return copy;
}

// 存量/旧端单表 blob → 一个槽；缺 activeId 时取首槽。所有入库路径（本地载入/
// 云端采用/导入落地）都过这里，保证 ttState.data 永远带合法的槽结构。
function ttEnsureSlotsShape(data) {
  if (!data || !Array.isArray(data.courses)) return data;
  if (!Array.isArray(data.slots)) {
    data.slots = [{
      id: ttNewSlotId(),
      name: (data.meta && data.meta.semester) || '我的课表',
      savedAt: data.importedAt || Date.now(),
      data: ttStripSlotFields(data)
    }];
  }
  if (!data.activeId || !data.slots.some(function (s) { return s.id === data.activeId; })) {
    data.activeId = data.slots.length ? data.slots[0].id : null;
  }
  return data;
}

// 当前活动表写回自己的槽（切换/导入新课表前的落盘点）；其余槽不动
function ttPersistActiveIntoSlots() {
  var d = ttState.data;
  if (!d || !Array.isArray(d.slots)) return;
  var hit = d.slots.find(function (s) { return s.id === d.activeId; });
  if (!hit) return;
  hit.data = ttStripSlotFields(d);
  hit.savedAt = Date.now();
}

function ttCurrentSlotName() {
  var d = ttState.data;
  if (!d) return '';
  var hit = Array.isArray(d.slots) && d.slots.find(function (s) { return s.id === d.activeId; });
  return hit ? hit.name : ((d.meta && d.meta.semester) || '我的课表');
}

// ── 学期第一周周一推断：秋季→9月起第一个周一；春季→次年2/22起第一个周一 ──
function ttGuessSemesterStart(semester) {
  var m = String(semester || '').match(/((?:19|20)\d{2})[^0-9]*(?:19|20)\d{2}学年(秋季|春季|第[12一二]学期)?/);
  var y = m ? parseInt(m[1], 10) : new Date().getFullYear();
  var autumn = m ? (m[2] || '').indexOf('秋') >= 0 || m[2] === '第一学期' : (new Date().getMonth() >= 7);
  function firstMonday(date) { var d = new Date(date); while (d.getDay() !== 1) d.setDate(d.getDate() + 1); return d; }
  var d = autumn ? firstMonday(new Date(y, 8, 1)) : firstMonday(new Date(y + 1, 1, 22));
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function ttParseDate(s) {
  var p = String(s || '').split('-').map(function (x) { return parseInt(x, 10); });
  return new Date(p[0], (p[1] || 1) - 1, p[2] || 1);
}
function ttFmtDate(d) {
  return String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function ttMondayOf(d) {
  var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  var wd = x.getDay() === 0 ? 7 : x.getDay();
  x.setDate(x.getDate() - wd + 1);
  return x;
}
function ttFmtDateInput(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// ── 颜色：课程名稳定哈希 → 色号（pool=8 暖组；pool=16 冷暖并池） ──
function ttCourseTone(name, pool) {
  var h = 5381;
  for (var i = 0; i < name.length; i++) h = ((h << 5) + h + name.charCodeAt(i)) >>> 0;
  return (h % (pool || 8)) + 1;
}

// ── 数据存取 ──
// 兼容迁移：早期版本用全局 key（同一浏览器多账号互相可见），此处仅在
// 文件内学号与当前账号一致时迁入账号专属 key，否则忽略不迁移
function ttMigrateLegacyStore() {
  try {
    var raw = localStorage.getItem('bnusparks_timetable_v1');
    if (!raw || !currentUser) return;
    var data = JSON.parse(raw);
    if (data && data.meta && data.meta.studentId &&
        String(data.meta.studentId) === String(currentUser.username)) {
      localStorage.setItem(ttStoreKey(), raw);
      localStorage.removeItem('bnusparks_timetable_v1');
    }
  } catch (e) {}
}

function ttLoadStore() {
  try {
    var raw = localStorage.getItem(ttStoreKey());
    if (!raw) return null;
    var data = JSON.parse(raw);
    if (!data || !Array.isArray(data.courses)) return null;
    if (!data.pendingCodes || typeof data.pendingCodes !== 'object') data.pendingCodes = {};
    // 兼容存量：早期版本未做时段合并（多教室/连堂被拆成多块），进入 ttState 前补一次
    ttNormalizeMeetings(data);
    ttEnsureSlotsShape(data);
    return data;
  } catch (e) { return null; }
}
function ttOwnsState() {
  return !!(currentUser && currentUser.id && !ttState.viewerMode &&
    String(currentUser.id) === String(ttState.uid));
}
function ttSaveStore(data) {
  // 过期异步回调不能把旧账号对象写入当前账号的缓存。
  if (!ttOwnsState() || data !== ttState.data) return;
  try { localStorage.setItem(ttStoreKey(), JSON.stringify(data)); } catch (e) {}
}

// 课表只按自己的课程代码请求资料数量，避免进入课表时等待整棵课程树。
var ttCountLoadPromise = null;
var ttCountLoadKey = '';
var ttCountLoadGeneration = 0;
function ttCourseCodesKey() {
  if (!ttState.data || !Array.isArray(ttState.data.courses)) return '';
  var seen = Object.create(null);
  return ttState.data.courses.map(function (c) { return c.code || ''; })
    .filter(function (code) {
      if (!code || seen[code]) return false;
      seen[code] = true;
      return true;
    }).sort().join(',');
}

function ttResetCourseCounts() {
  ttCountLoadGeneration++;
  ttState.counts = {};
  ttState._countKey = '';
  ttState._countError = false;
  ttCountLoadPromise = null;
  ttCountLoadKey = '';
}

function ttLoadCourseCounts() {
  var key = ttCourseCodesKey();
  if (!key || typeof api !== 'function') return Promise.resolve(false);
  if (ttState._countKey === key) return Promise.resolve(true);
  if (ttCountLoadPromise && ttCountLoadKey === key) return ttCountLoadPromise;

  var uidAtCall = ttState.uid;
  var generation = ttCountLoadGeneration;
  ttCountLoadKey = key;
  var request = api('/api/courses/timetable-summary/?codes=' + encodeURIComponent(key))
    .then(function (summary) {
      // 账号或课表在请求期间发生变化时，不能把旧结果写进新课表。
      if (generation !== ttCountLoadGeneration || ttState.uid !== uidAtCall || ttCourseCodesKey() !== key) return false;
      ttState.counts = summary || {};
      ttState._countKey = key;
      ttState._countError = false;
      ttResolveCourseLinks();
      ttRepaintCurrent();
      return true;
    })
    .catch(function () {
      if (generation === ttCountLoadGeneration && ttState.uid === uidAtCall && ttCourseCodesKey() === key) {
        ttState._countError = true;
        ttRepaintCurrent();
      }
      return false;
    });
  ttCountLoadPromise = request;
  request.then(function () {
    if (ttCountLoadPromise === request) {
      ttCountLoadPromise = null;
      ttCountLoadKey = '';
    }
  });
  return request;
}

// ── 新建课程申请状态 ────────────────────────────────────────
// pendingCodes 是课表数据里的旧兼容字段，早期只保存 true，无法区分驳回。
// 现在以服务端返回的本人最新申请为准，同时把结果写回本地，断网时仍能给出
// 上一次已知状态；课程目录一旦出现，目录匹配优先于申请状态。
function ttRequestCode(code) {
  return String(code || '').trim().toUpperCase().replace(/[\-*]/g, '');
}

function ttRequestCodesKey() {
  if (!ttState.data || !Array.isArray(ttState.data.courses)) return '';
  var seen = Object.create(null);
  return ttState.data.courses.map(function (c) { return ttRequestCode(c.code); })
    .filter(function (code) {
      if (!code || seen[code]) return false;
      seen[code] = true;
      return true;
    }).sort().join(',');
}

function ttStoredRequestState(data, code) {
  var pending = data && data.pendingCodes;
  var key = ttRequestCode(code);
  if (!pending || !key) return null;
  var hit = null;
  Object.keys(pending).some(function (storedCode) {
    if (ttRequestCode(storedCode) !== key) return false;
    var value = pending[storedCode];
    hit = value === true ? { status: 'pending', legacy: true }
      : (value && typeof value === 'object' ? value : null);
    return true;
  });
  return hit;
}

function ttRequestState(code) {
  var key = ttRequestCode(code);
  if (!key) return null;
  var server = ttState.requestStatuses && ttState.requestStatuses[key];
  return server || ttStoredRequestState(ttState.data, key);
}

function ttSaveRequestState(data, code, state) {
  if (!data) return;
  if (!data.pendingCodes || typeof data.pendingCodes !== 'object') data.pendingCodes = {};
  var key = ttRequestCode(code);
  if (!key) return;
  Object.keys(data.pendingCodes).forEach(function (storedCode) {
    if (ttRequestCode(storedCode) === key) delete data.pendingCodes[storedCode];
  });
  if (!state || (state.status !== 'pending' && state.status !== 'rejected')) return;
  data.pendingCodes[key] = {
    status: state.status,
    requestId: state.id || state.request_id || null,
    reviewNotes: state.review_notes || state.reviewNotes || '',
    payload: state.payload || null
  };
}

function ttRequestStateSignature(state) {
  if (!state) return '';
  return [state.status, state.id || state.request_id || state.requestId || '',
    state.review_notes || state.reviewNotes || '', state.course_type || '',
    state.file_count == null ? '' : state.file_count,
    state.payload ? JSON.stringify(state.payload) : ''].join('|');
}

function ttShouldPollRequestStatuses() {
  if (!ttState.data || !Array.isArray(ttState.data.courses)) return false;
  return ttState.data.courses.some(function (course) {
    var state = ttRequestState(course.code);
    return !!(state && (state.status === 'pending' || state.status === 'rejected'));
  });
}

// 管理员在另一页面手动建课后，必须绕过课表页的课程树缓存立即重拉。
// resolved 状态只来自服务端确认的「代码 + 课程树叶子」匹配，不会把旧驳回误当成已建课。
function ttRefreshCourseTreeForLink() {
  ttState._treeError = false;
  if (typeof clearApiCache === 'function') clearApiCache('/api/courses/tree/');
  var load = function () {
    if (typeof refreshCourseTree === 'function') return refreshCourseTree();
    if (typeof loadCourseTree === 'function') return loadCourseTree();
    if (typeof ensureFeature === 'function') {
      return ensureFeature('explorer').then(function () {
        if (typeof refreshCourseTree === 'function') return refreshCourseTree();
        if (typeof loadCourseTree === 'function') return loadCourseTree();
        throw new Error('课程目录模块未加载');
      });
    }
    return Promise.reject(new Error('课程目录模块未加载'));
  };
  return Promise.resolve(load()).then(function () {
    ttResolveCourseLinks();
    ttRepaintCurrent();
    return ttTreeReady();
  });
}

// 拉取本人课表中各代码对应的最新申请。成功响应是权威状态：服务器没有申请时，
// 清掉旧端遗留的 pending 标记；申请批准或管理员手动建课后自动刷新课程树。
function ttRefreshRequestStatuses(force) {
  if (!currentUser || ttState.viewerMode || !ttState.data ||
      !ttLinksEnabled()) {
    return Promise.resolve(false);
  }
  var key = ttRequestCodesKey();
  if (!key || typeof api !== 'function') return Promise.resolve(false);
  if (ttState._requestStatusPromise && ttState._requestStatusKey === key) {
    return ttState._requestStatusPromise;
  }
  if (!force && ttState._requestStatusKey === key &&
      Date.now() - ttState._requestStatusAt < 4500) {
    return Promise.resolve(true);
  }

  var uidAtCall = ttState.uid;
  var dataAtCall = ttState.data;
  ttState._requestStatusKey = key;
  var request = api('/api/courses/request/status/?codes=' + encodeURIComponent(key))
    .then(function (res) {
      if (ttState.uid !== uidAtCall || ttState.data !== dataAtCall || ttState.viewerMode) return false;
      var rawItems = res && res.items && typeof res.items === 'object' ? res.items : {};
      var items = {};
      Object.keys(rawItems).forEach(function (rawCode) {
        var normalized = ttRequestCode(rawCode);
        if (normalized) items[normalized] = rawItems[rawCode];
      });

      var treeNeedsRefresh = false;
      var requestStateChanged = false;
      var seen = Object.create(null);
      ttState.data.courses.forEach(function (course) {
        var code = ttRequestCode(course.code);
        if (!code || seen[code]) return;
        seen[code] = true;
        var before = (ttState.requestStatuses && ttState.requestStatuses[code]) ||
          ttStoredRequestState(ttState.data, code);
        var item = items[code] || null;
        var beforeSignature = ttRequestStateSignature(before);
        var itemSignature = ttRequestStateSignature(item);
        if (beforeSignature !== itemSignature) {
          requestStateChanged = true;
          ttSaveRequestState(ttState.data, code, item);
          if (item && (item.status === 'approved' || item.status === 'resolved')) {
            treeNeedsRefresh = true;
          }
        }
      });
      ttState.requestStatuses = items;
      ttState._requestStatusAt = Date.now();
      if (requestStateChanged) ttSaveStore(ttState.data);
      if (treeNeedsRefresh) {
        // resolved/approved 都必须先完成一次强制刷新，再重绘，避免旧驳回标签
        // 在用户界面上闪回或继续出现。
        return ttRefreshCourseTreeForLink().catch(function () {
          // 课程树刷新失败时仍把服务端已确认的状态呈现出来，但只重绘一次。
          ttResolveCourseLinks();
          ttRepaintCurrent();
        }).then(function () { return true; });
      }
      if (!requestStateChanged) return true;
      ttResolveCourseLinks();
      ttRepaintCurrent();
      return true;
    })
    .catch(function () { return false; });
  ttState._requestStatusPromise = request;
  request.then(function () {
    if (ttState._requestStatusPromise === request) ttState._requestStatusPromise = null;
  });
  return request;
}

// ── 云端同步：课表数据（解析结果，不含文件）随账号跨设备 ──
// 冲突规则：本地与云端按 importedAt 取较新者；仅一方有时直接采用并补齐另一方
var ttSyncUploadPromise = null;
var ttSyncUploadQueued = false;
// F05 轮询治理：稳定态 30 秒（原 5 秒），本地编辑后 2 分钟内加速到 10 秒；
// 失败指数退避 + 随机抖动，隐藏/非当前页暂停。
var TT_SYNC_INTERVAL_SLOW = 30000;
var TT_SYNC_INTERVAL_ACTIVE = 10000;
var TT_SYNC_ACTIVE_WINDOW = 120000;
var ttSyncLastEditAt = 0;
var ttSyncFailureStreak = 0;
var ttSyncPendingEvent = null;
var ttSyncMutationVersion = 0;
var ttSyncPullPromise = null;
var ttSyncGeneration = 0;
var ttSyncPollTimer = null;
var ttSyncWatchersInstalled = false;

function ttResetSyncState() {
  ttSyncGeneration++;
  ttSyncUploadPromise = null;
  ttSyncUploadQueued = false;
  ttSyncPendingEvent = null;
  ttSyncPullPromise = null;
  ttState.cloudUpdatedAt = null;
  ttState.cloudSynced = false;
}

function ttAdoptCloudTimetable(cloud) {
  if (!cloud || !Array.isArray(cloud.courses)) return false;
  if (!cloud.pendingCodes || typeof cloud.pendingCodes !== 'object') cloud.pendingCodes = {};
  ttState.data = ttNormalizeMeetings(cloud);
  // 云端 blob 可能是旧端传的单表（无槽结构），采用前补齐
  ttEnsureSlotsShape(ttState.data);
  if (!ttState.data.start) ttState.data.start = ttGuessSemesterStart(ttState.data.meta && ttState.data.meta.semester);
  ttSaveStore(ttState.data);
  ttComputeWeek();
  ttApplyScheme();
  // 云端同步是后台校准，不应在用户当前课表上重新播放整块入场动画。
  ttRenderAll({ animate: false });
  ttResetCourseCounts();
  ttLoadCourseCounts();
  ttRefreshRequestStatuses(true);
  return true;
}

function ttSyncUpload(event) {
  if (!ttOwnsState() || !ttState.data || typeof api !== 'function') return Promise.resolve(false);
  if (event && event.type === 'import' && event.id) ttSyncPendingEvent = event;
  ttSyncMutationVersion++;
  ttSyncUploadQueued = true;
  ttState.cloudSynced = false;
  ttSyncLastEditAt = Date.now();
  if (ttSyncUploadPromise) return ttSyncUploadPromise;

  var uidAtCall = ttState.uid;
  var generation = ttSyncGeneration;
  var flush = function () {
    if (generation !== ttSyncGeneration || ttState.uid !== uidAtCall || !ttOwnsState()) return Promise.resolve(false);
    if (!ttSyncUploadQueued || !ttState.data) return Promise.resolve(true);
    ttSyncUploadQueued = false;
    // 请求期间本地对象可能继续变化，发送快照避免旧请求携带新对象的半成品。
    var sentVersion = ttSyncMutationVersion;
    var snapshot = JSON.parse(JSON.stringify(ttState.data));
    var snapshotAt = Number(snapshot.importedAt) || 0;
    var sentEvent = ttSyncPendingEvent;
    ttSyncPendingEvent = null;
    return api('/api/user/timetable/', { method: 'PUT', body: { owner_id: uidAtCall, data: snapshot, event: sentEvent } })
      .then(function (res) {
        if (generation !== ttSyncGeneration || ttState.uid !== uidAtCall || !ttOwnsState()) return false;
        if (res && res.updated_at) ttState.cloudUpdatedAt = res.updated_at;
        if (res && res.accepted === false && res.data && Array.isArray(res.data.courses)) {
          // 服务端已有更新版本：只有当前没有更新中的本地编辑时才采用它。
          var currentAt = ttState.data ? Number(ttState.data.importedAt) || 0 : 0;
          if (currentAt <= snapshotAt) {
            ttAdoptCloudTimetable(res.data);
            snapshotAt = Number(ttState.data.importedAt) || snapshotAt;
          } else {
            ttSyncUploadQueued = true;
          }
        }
        if (ttSyncMutationVersion > sentVersion ||
            (ttState.data && (Number(ttState.data.importedAt) || 0) > snapshotAt)) {
          ttSyncUploadQueued = true;
          return flush();
        }
        ttState.cloudSynced = true;
        return true;
      })
      .catch(function () {
        if (generation === ttSyncGeneration && ttState.uid === uidAtCall && ttOwnsState()) {
          if (sentEvent) ttSyncPendingEvent = sentEvent;
          ttState.cloudSynced = false;
          ttToast('课表云端同步失败，本次改动仅保存在本机');
        }
        return false;
      });
  };
  var request = flush();
  var wrapped = request.then(function (result) {
    if (ttSyncUploadPromise === wrapped) {
      ttSyncUploadPromise = null;
      ttSyncUploadQueued = false;
    }
    return result;
  });
  ttSyncUploadPromise = wrapped;
  return wrapped;
}

function ttSyncPull() {
  if (!ttOwnsState() || typeof api !== 'function') return Promise.resolve(false);
  if (ttSyncPullPromise) return ttSyncPullPromise;
  var uidAtCall = ttState.uid;
  var generation = ttSyncGeneration;
  var url = '/api/user/timetable/';
  if (ttState.cloudUpdatedAt) url += '?since=' + encodeURIComponent(ttState.cloudUpdatedAt);
  var request = api(url).then(function (res) {
    // 请求期间切换了账号：丢弃结果
    if (generation !== ttSyncGeneration || ttState.uid !== uidAtCall || !ttOwnsState()) return false;
    if (res && res.updated_at) ttState.cloudUpdatedAt = res.updated_at;
    // since 命中时 data=null 代表“未变化”，不能误判为空表再上传本地数据。
    if (res && res.unchanged) return true;
    var cloud = (res && res.data) ? res.data : null;
    if (!cloud || !Array.isArray(cloud.courses)) {
      // 云端为空：本地有则推上去
      if (ttState.data) ttSyncUpload();
      return true;
    }
    if (!cloud.pendingCodes || typeof cloud.pendingCodes !== 'object') cloud.pendingCodes = {};
    // 本地有尚未完成的写入时，轮询结果不能覆盖刚保存的改动。
    if (ttSyncUploadPromise || ttSyncUploadQueued) {
      ttSyncUpload();
      return true;
    }
    var local = ttState.data;
    var localAt = local ? (local.importedAt || 0) : -1;
    var cloudAt = cloud.importedAt || 0;
    if (cloudAt >= localAt) {
      // 云端较新（或本地没有）→ 采用云端（云端可能是早期未合并的存量，先归一化）
      ttAdoptCloudTimetable(cloud);
    } else {
      // 本地较新 → 推云端
      ttSyncUpload();
    }
    return true;
  }).catch(function () { return false; });
  ttSyncPullPromise = request;
  request.then(function () {
    if (ttSyncPullPromise === request) ttSyncPullPromise = null;
  });
  return request;
}

function ttSyncIsActive() {
  var view = document.getElementById('timetableView');
  return !!(ttOwnsState() && view && view.classList.contains('active'));
}

// F05：稳定态 30 秒、编辑后短期 10 秒；连续失败按 2^n 退避（封顶 ×8），
// 再叠加 ±20% 随机抖动避免多标签页同相位轮询。
function ttSyncIntervalMs() {
  var base = (Date.now() - ttSyncLastEditAt < TT_SYNC_ACTIVE_WINDOW)
    ? TT_SYNC_INTERVAL_ACTIVE : TT_SYNC_INTERVAL_SLOW;
  var backoff = Math.min(Math.pow(2, ttSyncFailureStreak), 8);
  return Math.round(base * backoff * (0.8 + Math.random() * 0.4));
}

function ttSyncPollTick() {
  ttSyncPollTimer = null;
  if (!document.hidden && ttSyncIsActive()) {
    var pull = ttSyncPull();
    // 只有仍有 pending/rejected 申请时才轮询申请状态；稳定课表不再被周期性重绘。
    if (ttShouldPollRequestStatuses()) ttRefreshRequestStatuses(false);
    Promise.resolve(pull).then(function (ok) {
      ttSyncFailureStreak = ok ? 0 : Math.min(ttSyncFailureStreak + 1, 3);
    }, function () {
      ttSyncFailureStreak = Math.min(ttSyncFailureStreak + 1, 3);
    });
  }
  ttSyncPollTimer = setTimeout(ttSyncPollTick, ttSyncIntervalMs());
}

function ttStartSyncWatchers() {
  if (ttSyncPollTimer) return;
  ttSyncPollTimer = setTimeout(ttSyncPollTick, ttSyncIntervalMs());
  if (ttSyncWatchersInstalled) return;
  ttSyncWatchersInstalled = true;
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && ttSyncIsActive()) {
      ttSyncPull();
      ttRefreshRequestStatuses(true);
    }
  });
  window.addEventListener('focus', function () {
    if (ttSyncIsActive()) {
      ttSyncPull();
      ttRefreshRequestStatuses(true);
    }
  });
}

// 认证变化立即清空课表与在途同步，不能等下次进入页面或轮询。
window.addEventListener('bnuauthchange', function () {
  ttResetSyncState();
  ttResetCourseCounts();
  ttState.data = null;
  ttState.uid = null;
  ttState.mode = null;
  ttState.viewerMode = false;
  ttState.viewerUid = null;
  ttState._renderRoot = null;
  ttState._inlineBody = null;
  var overlay = document.getElementById('ttOverlay');
  if (overlay) ttCloseModal(overlay);
  var body = document.getElementById('ttBody');
  if (body) body.textContent = '';
  var view = document.getElementById('timetableView');
  var shell = document.getElementById('ttShell');
  if (currentUser && view && view.classList.contains('active') && shell && shell.dataset.ready) {
    ttInitShell(null);
  }
});

// ── 视图入口（供导航/恢复调用；所有已登录用户可用） ──
function showTimetable(skipHistory, viewerUserId) {
  if (!currentUser) { showLoginModal(); return; }
  var view = document.getElementById('timetableView');
  if (!view) return;
  if (viewerUserId && (currentUser.role !== 'super_admin' ||
      (typeof isMgmtActive === 'function' && !isMgmtActive()))) return;
  ttState.viewerMode = !!viewerUserId;
  ttState.viewerUid = viewerUserId ? Number(viewerUserId) : null;
  document.querySelectorAll('.view-section').forEach(function (v) { v.style.display = ''; v.classList.remove('active'); });
  view.classList.add('active');
  updateSidebar('timetable');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (!skipHistory) pushViewState('timetable', viewerUserId ? { userId: Number(viewerUserId) } : {});
  _updateFooterVisibility('timetable');
  ttInitShell(viewerUserId || null);
}

function ttInitShell(viewerUserId) {
  var shell = document.getElementById('ttShell');
  if (!shell) return;
  ttApplyCardTextAlign();
  ttStartSyncWatchers();
  var desiredMode = viewerUserId ? 'viewer' : 'self';
  var desiredUid = viewerUserId ? Number(viewerUserId) : (currentUser ? currentUser.id : null);
  if (shell.dataset.ready) {
    // 同一页面内在自己的课表、不同用户课表之间切换时重新载入数据。
    if (ttState.mode !== desiredMode || ttState.uid !== desiredUid) {
      if (desiredMode === 'viewer') ttLoadAdminUserData(desiredUid);
      else ttLoadUserData();
    }
    else {
      if (!ttState.viewerMode) ttMigrateLegacyStore();
      // 从其他 tab 回来时保留已经渲染好的课表；只有 DOM 缺失才静默补画。
      var body = ttScopedElement('ttBody');
      var expected = ttState.view === 'classrooms' ? '.cr-app' : ttState.data && ttState.data.courses.length
        ? (ttState.view === 'list' ? '#ttList' : '#ttGrid') : '.tt-empty';
      if (!body || !body.querySelector(expected)) ttRenderAll({ animate: false });
      if (!ttState.viewerMode && ttState.data && ttState._countError) ttLoadCourseCounts();
      if (!ttState.viewerMode && ttState.data) ttRefreshRequestStatuses(true);
    }
    ttApplyViewerMode();
    return;
  }
  shell.dataset.ready = '1';
  shell.innerHTML =
    '<div class="tt-top">' +
    '<div><h1 class="tt-title" id="ttTitle">我的课程</h1><small class="tt-term" id="ttSubTitle"></small></div>' +
      '<div class="tt-actions">' +
        '<button type="button" class="tt-btn" id="ttManageBtn" aria-haspopup="true" aria-expanded="false">管理课表</button>' +
        '<button type="button" class="tt-btn primary" id="ttHeaderAdd">＋ 添加课程</button>' +
      '</div>' +
    '</div>' +
    '<div class="tt-viewbar">' +
      '<div class="pc-seg switcher" id="ttViewSeg" role="tablist" aria-label="视图切换">' +
        '<button type="button" class="pc-seg-btn" data-view="list" aria-pressed="true"><span class="seg-l">课程列表</span><span class="seg-s">列表</span></button>' +
        '<button type="button" class="pc-seg-btn" data-view="grid" aria-pressed="false"><span class="seg-l">周课表</span><span class="seg-s">课表</span></button>' +
        // [废案禁用] '<button type="button" class="pc-seg-btn" data-view="classrooms" aria-pressed="false">教室查询</button>' +
      '</div>' +
      '<span class="tt-summary" id="ttSummary"></span>' +
      '<div class="tt-view-select"><button type="button" class="tt-btn" id="ttViewPicker" aria-haspopup="menu" aria-expanded="false" aria-controls="ttViewMenu">课程列表 ▾</button>' +
        '<div id="ttViewMenu" class="tt-view-menu" role="menu" aria-label="切换我的课程视图" hidden>' +
          '<button type="button" role="menuitemradio" tabindex="-1" data-view="list">课程列表</button>' +
          '<button type="button" role="menuitemradio" tabindex="-1" data-view="grid">周课表</button>' +
          // [废案禁用] '<button type="button" role="menuitemradio" tabindex="-1" data-view="classrooms">教室查询</button>' +
        '</div></div>' +
      // 周次导航的顶栏镜像：桌面隐藏；移动端与视图分段同排，周条整行让位给课表画布
      '<div class="tt-weeknav tt-weeknav-top" id="ttWeekNavTop">' +
        '<button type="button" class="tt-wbtn" data-w="prev" aria-label="上一周">‹</button>' +
        '<span class="tt-week-label"></span>' +
        '<button type="button" class="tt-wbtn" data-w="next" aria-label="下一周">›</button>' +
        '<button type="button" class="tt-now-btn" data-w="now">本周</button>' +
      '</div>' +
    '</div>' +
    '<div id="ttBody"></div>' +
    '<input type="file" id="ttFileInput" accept=".xls,.xlsx,.html,.htm,.pdf" hidden />';

  document.getElementById('ttHeaderAdd').addEventListener('click', function () { ttOpenCourseEditor(null); });
  document.getElementById('ttManageBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    // 编辑态下按钮即「完成」：一键退出，不必再进菜单
    if (ttState.view === 'classrooms' && window.BnuClassrooms) { window.BnuClassrooms.openSettings(); return; }
    if (ttState.editing) { ttToggleEdit(); return; }
    ttToggleManagePop();
  });
  document.querySelector('#ttShell .tt-viewbar').addEventListener('click', function (e) {
    var btn = e.target.closest('[data-view]');
    if (!btn) return;
    ttSetView(btn.getAttribute('data-view'));
  });
  ttInitViewPicker();
  // 顶栏周次导航（移动端可见）：与周条按钮同逻辑；空课表时无周可切
  var navTop = document.getElementById('ttWeekNavTop');
  if (navTop) navTop.addEventListener('click', function (e) {
    var b = e.target.closest('[data-w]');
    if (!b || !ttState.data) return;
    var w = b.getAttribute('data-w');
    if (w === 'prev') ttStepWeek(-1);
    else if (w === 'next') ttStepWeek(1);
    else { ttComputeWeek(); var body = ttScopedElement('ttBody'); if (body) ttRenderGrid(body); }
  });
  document.getElementById('ttFileInput').addEventListener('change', ttOnFilePicked);

  if (desiredMode === 'viewer') ttLoadAdminUserData(desiredUid);
  else ttLoadUserData();
}

// 按当前账号载入课表数据与配色（账号切换时重新调用）
function ttLoadUserData() {
  ttState._renderRoot = null;
  ttState._inlineBody = null;
  ttState.mode = 'self';
  ttState.viewerMode = false;
  ttState.viewerUserName = '';
  ttState.uid = currentUser ? currentUser.id : null;
  ttResetSyncState();
  ttState.requestStatuses = {};
  ttState._requestStatusKey = '';
  ttState._requestStatusAt = 0;
  ttState._requestStatusPromise = null;
  ttResetCourseCounts();
  ttState._treeError = false;
  ttState.editing = false;
  ttApplyEditMode();
  ttMigrateLegacyStore();
  ttState.data = ttLoadStore();
  if (ttState.data && !ttState.data.courses.length) ttState.data = null;
  if (ttState.data) {
    if (!ttState.data.start) ttState.data.start = ttGuessSemesterStart(ttState.data.meta && ttState.data.meta.semester);
    ttComputeWeek();
  }
  try {
    ttState.scheme = localStorage.getItem(ttSchemeKey()) ||
      localStorage.getItem('bnusparks_timetable_scheme') || 'zhongguo';
    if (localStorage.getItem(ttSchemeKey()) === null && localStorage.getItem('bnusparks_timetable_scheme')) {
      localStorage.setItem(ttSchemeKey(), ttState.scheme);
      localStorage.removeItem('bnusparks_timetable_scheme');
    }
  } catch (e) { ttState.scheme = 'zhongguo'; }
  // 课程为主体：默认课程列表，周课表是它的一种看法；记住用户上次的视图
  try { ttState.view = ['grid','list','classrooms'].includes(localStorage.getItem(ttViewKey())) ? localStorage.getItem(ttViewKey()) : 'list'; }
  catch (e) { ttState.view = 'list'; }
  if (ttState.view === 'classrooms' && !ttClassroomsAllowed()) ttState.view = 'list';
  // 节次时间显示为设备级外观偏好，缺省显示
  try { ttState.showTime = localStorage.getItem(ttTimeKey()) !== '0'; }
  catch (e) { ttState.showTime = true; }
  ttApplyScheme();
  ttApplyViewMode();
  ttApplyTimePref();
  ttRenderAll();
  if (ttState.data) {
    ttLoadCourseCounts();
    if (!ttState.viewerMode && currentUser && ['硕士', '博士'].includes(currentUser.identity_education)) ttEnsureCourseTree();
  }
  ttRefreshRequestStatuses(true);
  // 云端同步：拉取账号下的课表，按 importedAt 合并（跨设备）
  ttSyncPull();
}

function ttLoadAdminUserData(userId) {
  ttState._renderRoot = null;
  ttState._inlineBody = null;
  if (ttState.view === 'classrooms') ttState.view = 'grid';
  if (window.BnuClassrooms) window.BnuClassrooms.destroy();
  ttState.mode = 'viewer';
  ttState.viewerMode = true;
  ttState.uid = Number(userId);
  ttState.viewerUid = Number(userId);
  ttState.viewerUserName = '';
  ttState.viewerEducation = '';
  ttState.viewerCourseNavEdu = '';
  ttState.viewerCollege = '';
  ttState.data = null;
  ttState.cloudUpdatedAt = null;
  ttState.cloudSynced = false;
  ttState.requestStatuses = {};
  ttState._requestStatusKey = '';
  ttState._requestStatusAt = 0;
  ttState._requestStatusPromise = null;
  ttState.editing = false;
  ttResetCourseCounts();
  // 节次时间显示是设备级偏好：内嵌的管理员课表同样沿用当前设备设置
  try { ttState.showTime = localStorage.getItem(ttTimeKey()) !== '0'; }
  catch (e) { ttState.showTime = true; }
  ttApplyTimePref();
  ttApplyViewerMode();
  ttRenderAll();
  api('/api/admin/users/' + encodeURIComponent(userId) + '/timetable/').then(function (res) {
    if (!ttState.viewerMode || ttState.uid !== Number(userId)) return;
    ttState.viewerUserName = res.user && res.user.nickname ? res.user.nickname : '用户课表';
    ttState.viewerEducation = (res.user && res.user.education) || '';
    ttState.viewerCourseNavEdu = (res.user && res.user.course_navigation_education) || '';
    ttState.viewerCollege = (res.user && res.user.college) || '';
    ttState.data = res.data && Array.isArray(res.data.courses) ? ttNormalizeMeetings(res.data) : null;
    if (ttState.data && !ttState.data.start) ttState.data.start = ttGuessSemesterStart(ttState.data.meta && ttState.data.meta.semester);
    if (ttState.data) ttComputeWeek();
    ttApplyViewerMode();
    ttRenderAll();
    if (ttState.data) ttLoadCourseCounts();
    ttRefreshRequestStatuses(true);
  }).catch(function (err) {
    if (!ttState.viewerMode || ttState.uid !== Number(userId)) return;
    var body = document.getElementById('ttBody');
    if (body) body.innerHTML = '<div class="tt-empty"><div class="glyph">阅</div><h2>课表暂时无法查看</h2><p>' + esc(err.message || '请稍后重试。') + '</p></div>';
  });
}

// 在总管理员的用户主页内嵌只读课表。这里复用课程列表/周课表渲染器，
// 但把查找范围限定在传入的 panel，避免影响隐藏的「我的课程」页面。
function ttRenderInlineAdminTimetable(panel, userId) {
  if (!panel || !userId) return Promise.reject(new Error('缺少用户信息'));
  var uid = Number(userId);
  ttState.mode = 'viewer-inline';
  ttState.viewerMode = true;
  ttState.uid = uid;
  ttState.viewerUid = uid;
  ttState.viewerUserName = '';
  ttState.viewerEducation = '';
  ttState.viewerCourseNavEdu = '';
  ttState.viewerCollege = '';
  ttState.data = null;
  ttState.cloudUpdatedAt = null;
  ttState.cloudSynced = false;
  ttState.editing = false;
  ttState.view = 'list';
  ttState.links = {};
  ttState._renderRoot = panel;
  ttState._inlineBody = panel;
  ttResetCourseCounts();
  panel.innerHTML =
    '<div class="tt-shell tt-admin-viewer tt-inline-shell">' +
      '<div class="tt-inline-head">' +
        '<div class="tt-inline-title"><strong>用户课表</strong><small id="ttSubTitle"></small></div>' +
        '<div class="tt-viewbar tt-inline-viewbar">' +
          '<div class="pc-seg" id="ttInlineViewSeg" role="tablist" aria-label="课表视图切换">' +
            '<button type="button" class="pc-seg-btn active" data-view="list" aria-pressed="true"><span class="seg-l">课程列表</span><span class="seg-s">列表</span></button>' +
            '<button type="button" class="pc-seg-btn" data-view="grid" aria-pressed="false"><span class="seg-l">周课表</span><span class="seg-s">课表</span></button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div id="ttBody"></div>' +
    '</div>';

  var seg = panel.querySelector('#ttInlineViewSeg');
  if (seg) seg.addEventListener('click', function (event) {
    var btn = event.target.closest('[data-view]');
    if (!btn) return;
    var view = btn.getAttribute('data-view');
    if (view !== 'grid' && view !== 'list') return;
    ttState.view = view;
    seg.querySelectorAll('[data-view]').forEach(function (item) {
      var active = item.getAttribute('data-view') === view;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    ttRenderAll();
  });

  return api('/api/admin/users/' + encodeURIComponent(uid) + '/timetable/').then(function (res) {
    if (!ttState.viewerMode || ttState.uid !== uid || ttState._renderRoot !== panel) return res;
    ttState.viewerUserName = res.user && res.user.nickname ? res.user.nickname : '用户';
    ttState.viewerEducation = (res.user && res.user.education) || '';
    ttState.viewerCourseNavEdu = (res.user && res.user.course_navigation_education) || '';
    ttState.viewerCollege = (res.user && res.user.college) || '';
    var title = panel.querySelector('.tt-inline-title strong');
    if (title) title.textContent = '用户课表 · ' + ttState.viewerUserName;
    ttState.data = res.data && Array.isArray(res.data.courses) ? ttNormalizeMeetings(res.data) : null;
    if (ttState.data && !ttState.data.start) {
      ttState.data.start = ttGuessSemesterStart(ttState.data.meta && ttState.data.meta.semester);
    }
    if (ttState.data) ttComputeWeek();
    ttRenderAll();
    if (ttState.data) ttLoadCourseCounts();
    return res;
  });
}

function ttClearInlineAdminTimetable() {
  if (ttState.mode !== 'viewer-inline') return;
  ttState._renderRoot = null;
  ttState._inlineBody = null;
  ttState.viewerMode = false;
  ttState.viewerUid = null;
  ttState.viewerEducation = '';
  ttState.viewerCourseNavEdu = '';
  ttState.viewerCollege = '';
  ttState.uid = currentUser ? currentUser.id : null;
  ttState.data = null;
  ttResetCourseCounts();
}

function ttApplyViewerMode() {
  var shell = document.getElementById('ttShell');
  var title = document.getElementById('ttTitle');
  var manage = document.getElementById('ttManageBtn');
  var file = document.getElementById('ttFileInput');
  if (shell) shell.classList.toggle('tt-admin-viewer', !!ttState.viewerMode);
  if (title) {
    var label = ttState.viewerMode ? (ttState.viewerUserName || '用户课表') : '我的课程';
    title.childNodes[0].nodeValue = label;
  }
  if (manage) manage.style.display = ttState.viewerMode ? 'none' : '';
  if (file) file.disabled = !!ttState.viewerMode;
}

function ttApplyScheme() {
  var shell = document.getElementById('ttShell');
  if (!shell) return;
  TT_SCHEMES.forEach(function (s) { shell.classList.remove('tt-sch-' + s.id); });
  if (ttState.scheme && ttState.scheme !== 'zhongguo') shell.classList.add('tt-sch-' + ttState.scheme);
}

var TT_TEXT_ALIGN_LABELS = { left: '靠左', center: '居中', right: '靠右' };

function ttTextAlignValue() {
  var appearance = typeof getBnuAppearance === 'function' ? getBnuAppearance() : null;
  var align = appearance && appearance.timetable_text_align;
  if (!align) align = document.documentElement.dataset.bnuTimetableTextAlign;
  return align === 'center' || align === 'right' ? align : 'left';
}

function ttUpdateTextAlignChoices(root) {
  var panel = root || document.getElementById('ttManagePop');
  if (!panel) return;
  var align = ttTextAlignValue();
  panel.querySelectorAll('[data-mg-align]').forEach(function (button) {
    var selected = button.getAttribute('data-mg-align') === align;
    button.classList.toggle('is-active', selected);
    button.setAttribute('aria-checked', selected ? 'true' : 'false');
  });
}

// 课程卡片文字对齐是账户级外观偏好；内嵌的管理员课表也沿用当前查看者设备设置。
// 只作用于课程卡片，不改列表行的结构化左对齐阅读顺序。
function ttApplyCardTextAlign() {
  var root = ttState._renderRoot;
  var shell = root && root.querySelector ? root.querySelector('.tt-shell') : document.getElementById('ttShell');
  if (!shell) return;
  var align = ttTextAlignValue();
  shell.classList.toggle('tt-align-center', align === 'center');
  shell.classList.toggle('tt-align-right', align === 'right');
  ttUpdateTextAlignChoices();
}
window.addEventListener('bnuappearancechange', ttApplyCardTextAlign);

// ── 视图切换：周课表 ⇄ 课程列表（分段控件 .pc-seg，样式同 v4 原型） ──
// shell 上的模式类供移动端满屏布局区分网格/列表
function ttApplyViewMode() {
  var shell = document.getElementById('ttShell');
  var seg = document.getElementById('ttViewSeg');
  if (shell) {
    shell.classList.toggle('tt-mode-list', ttState.view === 'list');
    shell.classList.toggle('tt-mode-classrooms', ttState.view === 'classrooms');
  }
  var picker = document.getElementById('ttViewPicker');
  if (picker) picker.textContent = ({ list: '课程列表', grid: '周课表', classrooms: '教室查询' }[ttState.view] || '课程列表') + ' ▾';
  document.querySelectorAll('#ttViewMenu [data-view]').forEach(function (button) {
    button.setAttribute('aria-checked', button.dataset.view === ttState.view ? 'true' : 'false');
  });
  document.querySelectorAll('#ttShell [data-view=classrooms]').forEach(function (button) { button.hidden = !!ttState.viewerMode || !ttClassroomsAllowed(); });
  var manage = document.getElementById('ttManageBtn');
  if (manage) manage.textContent = ttState.view === 'classrooms' ? '筛选与设置' : ttState.editing ? '完成' : '管理';
  if (seg) seg.querySelectorAll('[data-view]').forEach(function (button) {
    var on = button.dataset.view === ttState.view;
    button.id = 'ttView-' + button.dataset.view;
    button.classList.toggle('active', on);
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', 'ttBody');
    button.setAttribute('aria-pressed', on ? 'true' : 'false');
    button.setAttribute('aria-selected', on ? 'true' : 'false');
    button.tabIndex = on ? 0 : -1;
  });
  var body = document.getElementById('ttBody');
  if (body) {
    body.setAttribute('role', 'tabpanel');
    body.setAttribute('aria-labelledby', 'ttView-' + ttState.view);
  }
}

// 节次时间显示开关（移动端）：关=隐藏时间列小字并收窄时间列（纯 CSS 类，无需重绘）
function ttApplyTimePref() {
  var shell = document.getElementById('ttShell');
  if (shell) shell.classList.toggle('tt-time-off', ttState.showTime === false);
}

function ttToggleTimePref() {
  ttState.showTime = ttState.showTime === false;
  try { localStorage.setItem(ttTimeKey(), ttState.showTime ? '1' : '0'); } catch (e) {}
  ttApplyTimePref();
}

function ttSetView(view) {
  if (!['grid', 'list', 'classrooms'].includes(view) ||
      (view === 'classrooms' && (ttState.viewerMode || !ttClassroomsAllowed()))) return;
  var fromPicker = document.getElementById('ttViewMenu')?.contains(document.activeElement);
  ttCloseViewPicker();
  if (fromPicker) document.getElementById('ttViewPicker').focus();
  if (view === ttState.view) return;
  if (view === 'classrooms' && ttState.editing) { ttState.editing = false; ttApplyEditMode(); }
  var pop = document.getElementById('ttManagePop');
  if (pop) pop.remove();
  ttState.view = view;
  try { localStorage.setItem(ttViewKey(), ttState.view); } catch (e) {}
  ttApplyViewMode();
  ttRenderAll();
}

// ── 编辑模式（参照 APK「开启编辑/完成编辑」）：编辑态下点击课程=编辑、点空格=新增；
// 入口收在「管理」菜单，编辑态下管理按钮本身变为「完成」──
function ttApplyEditMode() {
  var shell = document.getElementById('ttShell');
  var btn = document.getElementById('ttManageBtn');
  if (shell) shell.classList.toggle('tt-editing', !!ttState.editing);
  if (btn) {
    btn.textContent = ttState.editing ? '完成' : '管理课表';
    btn.setAttribute('aria-pressed', ttState.editing ? 'true' : 'false');
    btn.classList.toggle('is-active', !!ttState.editing);
  }
}

function ttToggleEdit() {
  ttState.editing = !ttState.editing;
  if (ttState.editing && ttEnsureIds()) {
    // 存量数据补课程 id（编辑/删除/配色的定位键），顺带版本化并同步
    ttSaveStore(ttState.data);
    ttSyncUpload();
  }
  ttApplyEditMode();
  ttRenderAll();
  if (ttState.editing) ttEnsureCourseTree();
}

// 稳定 id：'ttc' + 时间戳36进制 + 两位随机；只增不改
function ttNewId() {
  return 'ttc' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
}

function ttNewImportEventId() {
  return 'tti' + Date.now().toString(36) + Math.floor(Math.random() * 1679616).toString(36);
}

function ttEnsureIds() {
  var data = ttState.data;
  if (!data) return false;
  var changed = false;
  data.courses.forEach(function (c) {
    if (!c.id) { c.id = ttNewId(); changed = true; }
  });
  if (changed) data.importedAt = Date.now();
  return changed;
}

// 课程色相：手动覆盖优先，否则按名称哈希。
// 本科链接课表：暖冷两组分别承担「有/无资料」语义，各在 8 色内轮转；
// 硕博 / 珠海 noLink 课表：无丰度语义，冷暖两组 16 色并作一池随机取色。
function ttToneOf(course) {
  if (course && course.color) return course.color;
  var name = course ? course.name : '';
  return ttCourseTone(name, ttLinksEnabled() ? 8 : 16);
}

// 「管理」菜单：按重要度分三层——课表（内容操作）、外观、帮助；日常编辑在编辑态走「完成」
function ttToggleManagePop() {
  var actions = document.querySelector('#ttShell .tt-actions');
  var exist = document.getElementById('ttManagePop');
  if (exist) { exist.remove(); return; }
  var curScheme = TT_SCHEMES.find(function (s) { return s.id === ttState.scheme; });
  var currentAlign = ttTextAlignValue();
  var alignChoices = ['left', 'center', 'right'].map(function (id) {
    return '<button type="button" class="tt-mg-align-opt' + (currentAlign === id ? ' is-active' : '') +
      '" data-mg-align="' + id + '" role="radio" aria-checked="' + (currentAlign === id ? 'true' : 'false') + '">' +
      TT_TEXT_ALIGN_LABELS[id] + '</button>';
  }).join('');
  var pop = document.createElement('div');
  pop.id = 'ttManagePop';
  pop.className = 'tt-manage-pop';
  pop.innerHTML =
    '<div class="tt-mg-sec" role="group" aria-label="课表">' +
      '<div class="tt-mg-label">课表</div>' +
      '<button type="button" class="tt-mg-opt is-key" data-mg="reimport">重新导入课表' +
        '<span class="tt-mg-sub">用教务文件一键生成课表</span></button>' +
      '<button type="button" class="tt-mg-opt" data-mg="slots">切换课表' +
        '<span class="tt-mg-sub">当前：' + esc(ttCurrentSlotName()) + '</span></button>' +
      '<button type="button" class="tt-mg-opt" data-mg="edit">编辑课程' +
        '<span class="tt-mg-sub">行内编辑、手动建课、调整颜色</span></button>' +
    '</div>' +
    '<div class="tt-mg-sec" role="group" aria-label="外观">' +
      '<div class="tt-mg-label">外观</div>' +
      '<button type="button" class="tt-mg-opt" data-mg="scheme">课程配色' +
        '<span class="tt-mg-sub">当前：' + esc(curScheme ? curScheme.name : '中国色') + '</span></button>' +
      '<div class="tt-mg-align" role="group" aria-label="课程卡片文字对齐">' +
        '<div class="tt-mg-align-title">课程卡片文字<span>对齐方式</span></div>' +
        '<div class="tt-mg-align-options" role="radiogroup" aria-label="课程卡片文字对齐">' + alignChoices + '</div>' +
      '</div>' +
      // 移动端专属：节次时间显示开关（桌面恒显示）
      (window.matchMedia && window.matchMedia('(max-width: 480px)').matches
        ? '<button type="button" class="tt-mg-opt" data-mg="time">节次时间' +
          '<span class="tt-mg-sub">当前：' + (ttState.showTime === false ? '隐藏' : '显示') + '（点击切换）</span></button>'
        : '') +
    '</div>' +
    // 移动端把「学期起点」收进菜单：周条整行让位，日期仍是低频设置
    (!ttState.viewerMode && window.matchMedia && window.matchMedia('(max-width: 767px)').matches
      ? '<div class="tt-mg-sec" role="group" aria-label="学期">' +
        '<div class="tt-mg-label">学期</div>' +
        '<label class="tt-mg-date">学期起点' +
          '<input type="date" class="tt-mg-date-input" value="' + esc(ttState.start || '') + '" />' +
        '</label></div>'
      : '') +
    '<div class="tt-mg-sec" role="group" aria-label="帮助">' +
      '<div class="tt-mg-label">帮助</div>' +
      '<button type="button" class="tt-mg-opt" data-mg="tutorial">导入教程' +
        '<span class="tt-mg-sub">如何从教务系统导出可导入的课表</span></button>' +
      '<button type="button" class="tt-mg-opt" data-mg="feedback">意见反馈' +
        '<span class="tt-mg-sub">意见直达开发者</span></button>' +
    '</div>';
  actions.appendChild(pop);
  var mgDate = pop.querySelector('.tt-mg-date-input');
  if (mgDate) mgDate.addEventListener('change', function () {
    var changed = ttApplyStartDate(mgDate.value);
    mgDate.value = ttState.start || mgDate.value;
    if (changed) {
      var b = ttScopedElement('ttBody');
      if (b) ttRenderGrid(b);
    }
  });
  pop.addEventListener('click', function (e) {
    var alignOpt = e.target.closest('[data-mg-align]');
    if (alignOpt) {
      var nextAlign = alignOpt.getAttribute('data-mg-align');
      if (TT_TEXT_ALIGN_LABELS[nextAlign] && typeof setAppearance === 'function') {
        setAppearance('timetable_text_align', nextAlign);
      }
      return;
    }
    var opt = e.target.closest('[data-mg]');
    if (!opt) return;
    var act = opt.getAttribute('data-mg');
    pop.remove();
    if (act === 'edit') {
      ttToggleEdit();
    } else if (act === 'reimport') {
      ttState.importTarget = 'current';
      document.getElementById('ttFileInput').click();
    } else if (act === 'slots') {
      ttShowSlotPop();
    } else if (act === 'time') {
      ttToggleTimePref();
    } else if (act === 'tutorial') {
      ttShowTutorial();
    } else if (act === 'feedback') {
      ttShowFeedbackModal();
    } else {
      ttToggleSchemePop();
    }
  });
  // 点击其他区域关闭
  setTimeout(function () {
    document.addEventListener('click', function close(e2) {
      if (pop.isConnected && !pop.contains(e2.target)) { pop.remove(); document.removeEventListener('click', close); }
    });
  }, 0);
}

function ttToggleSchemePop() {
  var actions = document.querySelector('#ttShell .tt-actions');
  var exist = document.getElementById('ttSchemePop');
  if (exist) { exist.remove(); return; }
  var pop = document.createElement('div');
  pop.id = 'ttSchemePop';
  pop.className = 'tt-scheme-pop';
  pop.innerHTML = TT_SCHEMES.map(function (s) {
    // 预览色点 = 暖组 4 + 冷组 4，直接读方案色相表（与卡片实际用色同源）
    var dots = s.w.filter(function (_, i) { return i % 2 === 0; }).map(function (h) {
      return '<i style="background:oklch(0.86 0.075 ' + h + ')"></i>';
    }).concat(s.c.filter(function (_, i) { return i % 2 === 0; }).map(function (h, i) {
      return '<i style="background:oklch(0.87 0.055 ' + h + ')' + (i === 0 ? ';margin-left:5px' : '') + '"></i>';
    })).join('');
    return '<button type="button" class="tt-sch-opt' + (ttState.scheme === s.id ? ' is-active' : '') + '" data-scheme="' + s.id + '">' +
      '<span class="tt-sch-dots">' + dots + '</span>' + s.name + '</button>';
  }).join('');
  actions.appendChild(pop);
  pop.addEventListener('click', function (e) {
    var opt = e.target.closest('[data-scheme]');
    if (!opt) return;
    ttState.scheme = opt.getAttribute('data-scheme');
    try { localStorage.setItem(ttSchemeKey(), ttState.scheme); } catch (err) {}
    ttApplyScheme();
    ttToggleSchemePop();
  });
  // 点击其他区域关闭
  setTimeout(function () {
    document.addEventListener('click', function close(e2) {
      if (pop.isConnected && !pop.contains(e2.target)) { pop.remove(); document.removeEventListener('click', close); }
    });
  }, 0);
}

// ── 切换课表弹层：整表换入换出（机制对齐极简课程表 APK 的多课表）──
// 槽表挂在活动表 blob 的 slots/activeId 上随云同步走；当前表永远是顶层平铺字段。
function ttShowSlotPop() {
  var actions = document.querySelector('#ttShell .tt-actions');
  var exist = document.getElementById('ttSlotPop');
  if (exist) { exist.remove(); return; }
  var d = ttState.data;
  var pop = document.createElement('div');
  pop.id = 'ttSlotPop';
  pop.className = 'tt-slot-pop';
  var slots = (d && Array.isArray(d.slots)) ? d.slots : [];
  var atCap = slots.length >= TT_SLOT_MAX;
  var rows = slots.map(function (s) {
    var isActive = d && s.id === d.activeId;
    var n = s.data && Array.isArray(s.data.courses) ? s.data.courses.length : 0;
    return '<div class="tt-slot-row' + (isActive ? ' is-active' : '') + '" data-slot="' + esc(s.id) + '">' +
      '<button type="button" class="tt-slot-main" data-slot-act="switch" data-slot="' + esc(s.id) + '"' + (isActive ? ' disabled' : '') + '>' +
        '<span class="tt-slot-name">' + esc(s.name) + (isActive ? '<i class="tt-slot-cur">当前</i>' : '') + '</span>' +
        '<span class="tt-slot-sub">' + n + ' 门课程</span>' +
      '</button>' +
      (isActive ? '' :
        '<span class="tt-slot-ops">' +
          '<button type="button" class="tt-slot-op" data-slot-act="rename" data-slot="' + esc(s.id) + '" title="重命名">' + iconSvg('edit') + '</button>' +
          '<button type="button" class="tt-slot-op is-danger" data-slot-act="del" data-slot="' + esc(s.id) + '" title="删除">' + iconSvg('trash') + '</button>' +
        '</span>') +
    '</div>';
  }).join('');
  pop.innerHTML =
    '<div class="tt-slot-head">切换课表<span class="tt-slot-count">' + slots.length + '/' + TT_SLOT_MAX + '</span></div>' +
    (rows ||
      '<div class="tt-slot-empty">还没有保存的课表。<br>导入教务导出文件后会自动存为一份，可按学期存放多份。</div>') +
    '<button type="button" class="tt-slot-new" data-slot-act="new"' + (atCap ? ' disabled' : '') + '>＋ 导入为新课表</button>' +
    (atCap ? '<div class="tt-slot-capnote">最多存 ' + TT_SLOT_MAX + ' 份，先删除不用的学期再导入</div>' : '');
  actions.appendChild(pop);
  pop.addEventListener('click', function (e) {
    var op = e.target.closest('[data-slot-act]');
    if (!op) return;
    var act = op.getAttribute('data-slot-act');
    var sid = op.getAttribute('data-slot');
    if (act === 'switch') {
      pop.remove();
      ttSwitchSlot(sid);
    } else if (act === 'new') {
      if (atCap) return;
      pop.remove();
      ttState.importTarget = 'new';
      var fi = document.getElementById('ttFileInput');
      if (fi) fi.click();
    } else if (act === 'rename') {
      ttRenameSlotInline(pop, sid);
    } else if (act === 'del') {
      ttDeleteSlot(sid, op);
    }
  });
  // 点击其他区域关闭
  setTimeout(function () {
    document.addEventListener('click', function close(e2) {
      if (pop.isConnected && !pop.contains(e2.target)) { pop.remove(); document.removeEventListener('click', close); }
    });
  }, 0);
}

// 切换 = 整表换入换出。换入表 importedAt 置为当前时间：
// 云端按 importedAt newer-wins，不 bump 会被「上一张活动表」的旧版本拒掉并回滚。
function ttSwitchSlot(sid) {
  var d = ttState.data;
  if (!d || !Array.isArray(d.slots) || sid === d.activeId) return;
  var target = d.slots.find(function (s) { return s.id === sid; });
  if (!target) return;
  ttPersistActiveIntoSlots();
  var next = ttStripSlotFields(target.data);
  next.slots = d.slots;
  next.activeId = sid;
  next.importedAt = Date.now();
  if (!next.start) next.start = ttGuessSemesterStart(next.meta && next.meta.semester);
  ttState.data = ttNormalizeMeetings(next);
  ttEnsureSlotsShape(ttState.data);
  ttSaveStore(ttState.data);
  ttResetCourseCounts();
  ttComputeWeek();
  ttRenderAll();
  ttLoadCourseCounts();
  ttSyncUpload();
  ttToast('已切换到「' + target.name + '」');
}

function ttRenameSlotInline(pop, sid) {
  var d = ttState.data;
  if (!d || !Array.isArray(d.slots)) return;
  var slot = d.slots.find(function (s) { return s.id === sid; });
  var row = pop.querySelector('[data-slot="' + sid + '"]');
  if (!slot || !row || row.querySelector('input')) return;
  var main = row.querySelector('.tt-slot-main');
  var nameEl = row.querySelector('.tt-slot-name');
  if (!main || !nameEl) return;
  var input = document.createElement('input');
  input.className = 'tt-slot-input';
  input.maxLength = 24;
  input.value = slot.name;
  nameEl.textContent = '';
  nameEl.appendChild(input);
  input.focus();
  input.select();
  var commit = function () {
    if (!input.isConnected) return;
    input.removeEventListener('blur', commit);
    var v = input.value.trim();
    if (v && v !== slot.name) {
      slot.name = v;
      ttSaveStore(ttState.data);
      ttSyncUpload();
      ttToast('已重命名为「' + v + '」');
    }
    var p = document.getElementById('ttSlotPop');
    if (p) p.remove();
  };
  input.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') commit();
    if (ev.key === 'Escape') { input.value = slot.name; commit(); }
  });
  input.addEventListener('blur', commit);
  input.addEventListener('click', function (ev) { ev.stopPropagation(); });
}

// 删除非活动槽：两步确认（第一次点进入 armed，再点确认；点别处自动解除）
function ttDeleteSlot(sid, btn) {
  var d = ttState.data;
  if (!d || !Array.isArray(d.slots) || sid === d.activeId) return;
  var idx = d.slots.findIndex(function (s) { return s.id === sid; });
  if (idx < 0) return;
  if (!btn.classList.contains('armed')) {
    btn.classList.add('armed');
    btn.textContent = '确认删除';
    setTimeout(function () {
      if (btn.isConnected) { btn.classList.remove('armed'); btn.innerHTML = iconSvg('trash'); }
    }, 2600);
    return;
  }
  var name = d.slots[idx].name;
  d.slots.splice(idx, 1);
  ttSaveStore(ttState.data);
  ttSyncUpload();
  var p = document.getElementById('ttSlotPop');
  if (p) p.remove();
  ttShowSlotPop(); // 重建列表（行数/计数已变化）
  ttToast('已删除「' + name + '」');
}

function ttUpdateSummary() {
  var summary = ttScopedElement('ttSummary');
  if (!summary) return;
  var courses = ttState.data && ttState.data.courses || [];
  var links = courses.map(function (course) { return course.code && ttState.links[course.code]; });
  var resolved = links.filter(function (link) { return link && (link.state === 'missing' || (link.state === 'linked' && typeof link.fileCount === 'number')); });
  var count = resolved.reduce(function (sum, link) { return sum + (link.fileCount || 0); }, 0);
  summary.textContent = courses.length + ' 门课' + (courses.length && ttLinksEnabled() && resolved.length === courses.length ? ' · ' + count + ' 份资料' : '');
}

function ttRenderAll(options) {
  var body = ttScopedElement('ttBody');
  if (!body) return;
  var mainShell = body.closest('#ttShell');
  var oldStart = mainShell && mainShell.querySelector('.tt-viewbar > .tt-start-edit, .tt-viewbar > .tt-start-readonly');
  if (oldStart) oldStart.remove();
  if (ttState.view === 'classrooms' && !ttState.viewerMode && !ttClassroomsAllowed()) {
    // 无权限却停留在教室查询（旧视图记录/会话中角色变动）：静默回落课程列表
    ttState.view = 'list';
    try { localStorage.setItem(ttViewKey(), 'list'); } catch (e) {}
  }
  ttApplyViewMode();
  if (ttState.data) ttResolveCourseLinks();
  ttUpdateSummary();
  if (ttState.view === 'classrooms' && !ttState.viewerMode && currentUser) {
    window.BnuClassrooms.mount(body, ttClassroomConfig());
    return;
  }
  if (window.BnuClassrooms) window.BnuClassrooms.destroy();
  var animate = !options || options.animate !== false;
  ttApplyCardTextAlign();
  var hasData = !!(ttState.data && ttState.data.courses.length);
  // 空课表时没有「周」可切，隐藏移动端顶栏周次导航
  var shellEl = document.getElementById('ttShell');
  if (shellEl) shellEl.classList.toggle('tt-no-tt', !hasData);
  if (!hasData) {
    if (ttState.viewerMode) ttRenderAdminEmpty(body);
    else if (ttState.editing) ttRenderEditEmpty(body);
    else ttRenderEmpty(body);
    return;
  }
  if (ttState.view === 'list') ttRenderList(body, animate);
  else ttRenderGrid(body, animate);
}

function ttRenderAdminEmpty(body) {
  var sub = ttScopedElement('ttSubTitle');
  if (sub) {
    sub.textContent = '';
    sub.style.display = 'none';
  }
  body.innerHTML =
    '<div class="tt-empty tt-admin-empty">' +
      '<div class="glyph">课</div>' +
      '<h2>该用户还没有课表</h2>' +
      '<p>用户导入课表后，总管理员可以从这里查看其课程安排。</p>' +
    '</div>';
}

// 编辑模式下的空课表：不推导入，改推手动建课（课表本质是课程列表）
function ttRenderEditEmpty(body) {
  var sub = ttScopedElement('ttSubTitle');
  if (sub) sub.textContent = '';
  body.innerHTML =
    '<div class="tt-empty">' +
      '<div class="glyph">编</div>' +
      '<h2>手动建立课程列表</h2>' +
      '<p>逐门添加课程：填名称和上课时间即可，不依赖教务导出文件。' + (ttLinksEnabled()
        ? '填了课程代码的课程会自动链接到资料目录，未建目录的可提交建课申请。'
        : '课程代码会先保存，硕博板块上线后自动链接资料目录。') + '</p>' +
      '<button type="button" class="tt-btn primary" id="ttManualAddBtn">＋ 添加课程</button>' +
      '<button type="button" class="tt-btn" id="ttTutorialBtn2" style="margin-left:8px">改用教务导入</button>' +
    '</div>';
  ttScopedElement('ttManualAddBtn').addEventListener('click', function () { ttOpenCourseEditor(null); });
  ttScopedElement('ttTutorialBtn2').addEventListener('click', ttShowTutorial);
}

// ── 空状态：导入引导 ──
function ttRenderEmpty(body) {
  var sub = ttScopedElement('ttSubTitle');
  if (sub) sub.textContent = '';
  body.innerHTML =
    '<div class="tt-empty">' +
      '<div class="glyph">课</div>' +
      '<h2>导入你的选课课表</h2>' +
      '<p>从教务系统「学生选课」导出课程表文件（.xls / .pdf），在这里生成整学期的周课表。.xls 在浏览器本地解析；.pdf 上传后在服务器内存中解析，不保存原文件。课表数据会同步到你的账号，默认仅自己可见。</p>' +
      '<p class="tt-empty-sub">研究生如教务系统导出格式不同，也可直接手动添加课程或导入后补充课程代码。</p>' +
      '<div class="steps">' +
        '<span class="step"><b>①</b> 进入教务 / 新选课系统 → 我的课表</span>' +
        '<span class="step"><b>②</b> 选「列表形式」下载 PDF 或导出 XLS</span>' +
        '<span class="step"><b>③</b> 在这里选择该文件</span>' +
      '</div>' +
      '<button type="button" class="tt-btn primary" id="ttImportBtn">选择教务导出文件</button>' +
      '<button type="button" class="tt-btn" id="ttManualEmptyBtn" style="margin-left:8px">手动添加课程</button>' +
      '<button type="button" class="tt-btn" id="ttTutorialBtn" style="margin-left:8px">使用教程</button>' +
      '<div class="tt-error" id="ttError" role="alert"></div>' +
    '</div>';
  ttScopedElement('ttImportBtn').addEventListener('click', function () {
    ttScopedElement('ttFileInput').click();
  });
  ttScopedElement('ttManualEmptyBtn').addEventListener('click', function () { ttOpenCourseEditor(null); });
  ttScopedElement('ttTutorialBtn').addEventListener('click', ttShowTutorial);
}

// ── 文件选择 → 解析 → 确认弹窗 ──
function ttOnFilePicked(ev) {
  var input = ev.target;
  var file = input.files && input.files[0];
  input.value = '';
  if (!file || !ttOwnsState()) return;
  var generation = ttSyncGeneration;
  var reader = new FileReader();
  reader.onload = function () {
    if (generation !== ttSyncGeneration || !ttOwnsState()) return;
    // 真二进制 Excel（珠海校区 .xls）走 SheetJS；其余仍是 GBK HTML 伪装 .xls
    var pending = ttIsPdf(reader.result, file) ? ttParsePdfFile(file) : ttIsBinaryExcel(reader.result)
      ? ttParseBinaryExcel(reader.result).catch(function (err) {
          ttShowImportError('课表文件解析失败：' + (err && err.message || '请稍后重试。'));
          return null;
        })
      : Promise.resolve(ttParseImport(ttDecodeBuffer(reader.result)));
    pending.then(function (parsed) {
      if (generation !== ttSyncGeneration || !ttOwnsState() || !parsed) return;
      if (parsed.rejected === 'grid') {
        // 拒收「按周方式显示」网格文件：说明原因并重新弹出导入教程
        ttShowTutorial('grid');
        return;
      }
      if (!parsed.courses.length) {
        ttShowImportError('没有识别到课程表格：请确认这是教务系统导出的「学生选课课程表」文件。');
        return;
      }
      ttShowConfirmModal(parsed);
    }).catch(function (err) {
      if (generation === ttSyncGeneration && ttOwnsState()) ttShowImportError('课表文件解析失败：' + (err && err.message || '请稍后重试。'));
    });
  };
  reader.onerror = function () { if (generation === ttSyncGeneration && ttOwnsState()) ttShowImportError('文件读取失败，请重试。'); };
  reader.readAsArrayBuffer(file);
}

function ttShowImportError(msg) {
  var el = document.getElementById('ttError');
  if (el) el.textContent = msg;
  else alert(msg);
}

// ── 课程目录匹配：code → { state: linked|pending|missing, path?, fileCount? } ──

// 课程树是否就绪（树加载失败时 _loadCourseTree 会置空对象 {}，同样视为未就绪）。
// 用 typeof 防止课表懒加载早于 explorer-core 时触发跨脚本 ReferenceError。
function ttTreeReady() {
  return typeof courseTree !== 'undefined' && !!(courseTree && Object.keys(courseTree).length);
}

// 确保课程树就绪后解析链接并重绘当前视图。
// 自愈入口：云端拉取课表后 / 树加载失败后 / 用户点击时树尚未就绪，
// 都会走到这里重新拉树。explorer-core 还没完成时先等懒加载，
// 空树也会自动再试一次，避免列表永久停在「目录加载中」。
var ttTreeLoadPromise = null;
function ttEnsureCourseTree() {
  if (ttTreeReady()) {
    ttState._treeError = false;
    ttResolveCourseLinks();
    ttRepaintCurrent();
    return Promise.resolve(true);
  }
  if (ttTreeLoadPromise) return ttTreeLoadPromise;
  ttState._treeError = false;

  var attempt = function () {
    var load = typeof loadCourseTree === 'function'
      ? Promise.resolve(loadCourseTree())
      : (typeof ensureFeature === 'function'
        ? ensureFeature('explorer').then(function () {
            if (typeof loadCourseTree !== 'function') throw new Error('课程目录模块未就绪');
            return loadCourseTree();
          })
        : Promise.reject(new Error('课程目录模块未加载')));
    ttState._treeTryAt = Date.now();
    return load.then(function () {
      return ttTreeReady();
    });
  };

  var retries = 0;
  var result = (function retry() {
    return attempt().then(function (ready) {
      if (ready) return true;
      if (retries++ < 1) {
        return new Promise(function (resolve) { setTimeout(resolve, 280); }).then(retry);
      }
      throw new Error('课程目录返回空数据');
    });
  })().then(function () {
    ttState._treeError = false;
    ttResolveCourseLinks();
    ttRepaintCurrent();
    return true;
  }).catch(function () {
    // 不把失败伪装成「未建目录」；保留一个可见的重试入口。
    ttState._treeError = true;
    ttResolveCourseLinks();
    ttRepaintCurrent();
    return false;
  });
  ttTreeLoadPromise = result;
  result.then(function () {
    if (ttTreeLoadPromise === result) ttTreeLoadPromise = null;
  });
  return result;
}

// 区段课程代码匹配：目录节点 courseId 形如「GEN09001-GEN09008」（或 GEN09001-008）
function ttInRange(rangeId, code) {
  var m = String(rangeId || '').toUpperCase().match(/^([A-Z]+)(\d+)\s*-\s*([A-Z]*)(\d+)$/);
  if (!m) return false;
  if (m[3] && m[3] !== m[1]) return false;
  var a = parseInt(m[2], 10);
  var bRaw = m[4];
  var b = (bRaw.length <= m[2].length)
    ? parseInt(m[2].slice(0, m[2].length - bRaw.length) + bRaw, 10)
    : parseInt(bRaw, 10);
  var cm = ttRequestCode(code).match(/^([A-Z]+)(\d+)$/);
  if (!cm || cm[1] !== m[1]) return false;
  var n = parseInt(cm[2], 10);
  return n >= a && n <= b;
}

// 课表专用目录查找：精确代码 → 区段代码 → 名称特例。
// ①「形势与政策」：各分册教务代码五花八门，凡课名以「形势与政策」开头，
//   不论代码是什么，一律按名字指向思政大类的同名目录（仅认叶子条目）；
// ②「实践教育（思政）」：各学院教务代码各异（MAR/CHE/EDU/CHI/GEO…），
//   一律指向 通识课-思想政治理论类-实践教育（思政） 唯一目录，跳过代码匹配。
// 名称比较前做全半角括号归一化，兼容教务导出的两种写法。
// 其余课程：多个匹配时与搜索一致，本人专业 → 本人学院 → 默认首条。
function ttNormCourseName(s) {
  return String(s || '').replace(/[（）]/g, function (ch) { return ch === '（' ? '(' : ')'; }).trim();
}

function ttFindPathByCode(code, courseName) {
  if (!courseTree) return null;
  var matches = [];
  var rangeMatches = [];
  var normalizedCode = ttRequestCode(code);
  var name = ttNormCourseName(courseName);
  var forceName = name.indexOf('形势与政策') === 0;
  var forcePractice = name === '实践教育(思政)';
  function walk(nodes, path) {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var hit;
      var rangeHit;
      if (forceName) {
        hit = !!(n.name && n.name.indexOf('形势与政策') === 0 && !n.children);
      } else if (forcePractice) {
        hit = !!(n.name && ttNormCourseName(n.name) === '实践教育(思政)' &&
          !n.children && path[0] === '通识课' && path[1] === '思想政治理论类');
      } else {
        var nodeCode = ttRequestCode(n.courseId);
        var aliasHit = n.courseCodes && n.courseCodes.some(function (courseCode) {
          return ttRequestCode(courseCode) === normalizedCode;
        });
        hit = (nodeCode && nodeCode === normalizedCode) || aliasHit;
        // 区段目录（如「GEN09001-GEN09008」）只是兜底：精确/别名目录存在时不抢链接，
        // 否则历史遗留的大区段目录会吞掉全部区段内课程的链接
        rangeHit = !hit && n.courseId && String(n.courseId).indexOf('-') >= 0 &&
          ttInRange(n.courseId, normalizedCode);
      }
      if (hit) matches.push(path.concat(n.name));
      else if (rangeHit) rangeMatches.push(path.concat(n.name));
      if (n.children) walk(n.children, path.concat(n.name));
    }
  }
  Object.keys(courseTree).forEach(function (key) {
    if (courseTree[key] && courseTree[key].children) walk(courseTree[key].children, [key]);
  });
  if (!matches.length) matches = rangeMatches;
  if (!matches.length) return null;
  var idMaj = currentUser && currentUser.identity_major;
  var idCol = currentUser && currentUser.identity_college;
  if (idMaj || idCol) {
    for (var m = 0; m < matches.length; m++) {
      var p = matches[m];
      if (p[0] === '专业课' && idMaj && p.length >= 4 &&
          (!idCol || p[1] === idCol) && p.indexOf(idMaj, 2) >= 0) return p;
    }
    for (var n2 = 0; n2 < matches.length; n2++) {
      var q = matches[n2];
      if (q[0] === '专业课' && idCol && q.length >= 3 && q[1] === idCol) return q;
    }
  }
  return matches[0];
}

function ttFindSameCollegePlaceholder(courseName) {
  if (ttState.viewerMode || !ttIsGraduateDirectoryOwner() || !ttTreeReady() || !currentUser.identity_college) return null;
  var colleges = (courseTree['专业课'] && courseTree['专业课'].children) || [];
  var college = colleges.find(function (node) { return node.name === currentUser.identity_college; });
  if (!college) return null;
  function normalized(name) { return String(name || '').normalize('NFKC').replace(/\s+/gu, '').toLowerCase(); }
  var wanted = normalized(courseName);
  if (!wanted) return null;
  var matches = {};
  function walk(nodes, path) {
    nodes.forEach(function (node) {
      var next = path.concat(node.name);
      if ((!node.children || !node.children.length) && /^BNUX[0-9A-F]{32}$/i.test(node.courseId || '') &&
          normalized(node.name) === wanted) {
        var key = node.courseId.toUpperCase();
        if (!matches[key]) matches[key] = { placeholderCode: node.courseId, name: node.name, path: next, id: node.id };
      }
      if (node.children) walk(node.children, next);
    });
  }
  walk(college.children || [], ['专业课', college.name]);
  var keys = Object.keys(matches);
  return keys.length === 1 ? matches[keys[0]] : null;
}

function ttPlaceholderForCourse(course) {
  if (!course || !course.code || /^BNUX[0-9A-F]{32}$/i.test(course.code) ||
      ttFindPathByCode(course.code, course.name)) return null;
  return ttFindSameCollegePlaceholder(course.name);
}

function ttOpenNewCourse(course) {
  if (!ttLinksEnabled() || ttState.viewerMode || !course || !course.code || typeof openNewCourseEntry !== 'function') return;
  openNewCourseEntry({ courseName: course.name, courseCode: course.code,
    collegeName: currentUser.identity_college || '', majorName: currentUser.identity_major || '' });
}

function ttShowAdoptPlaceholderModal(course, match, onSuccess, importing) {
  if (ttState.viewerMode || !ttOwnerHasDirectory() || (!importing && ttState.data && ttState.data.noLink)) return;
  var overlay = document.createElement('div');
  overlay.className = 'tt-overlay';
  overlay.innerHTML = '<div class="tt-modal" role="dialog" aria-modal="true" aria-label="确认关联课程">' +
    '<header><h3>确认关联并补码</h3></header><div class="tt-mbody">' +
    '<p>课表课程：' + esc(course.name) + (function () {
      var dc = typeof formatDisplayCourseCode === 'function' ? formatDisplayCourseCode(course.code) : (/^BNUX[0-9A-F]{16,}$/i.test(course.code || '') ? '' : (course.code || ''));
      return dc ? '（' + esc(dc) + '）' : '';
    })() + '</p>' +
    '<p>已有课程：' + esc(match.path.join(' / ')) + '</p>' +
    '<p>确认后将真实代码绑定到既有课程，保留原有资料与链接。</p>' +
    '<p class="tt-adopt-error" role="alert"></p></div><footer>' +
    '<button type="button" class="tt-btn" data-cancel>取消</button>' +
    '<button type="button" class="tt-btn primary" data-adopt>确认关联并补码</button></footer></div>';
  document.body.appendChild(overlay);
  var previous = document.activeElement;
  var close = function () { overlay.remove(); if (previous && previous.isConnected) previous.focus(); };
  overlay.querySelector('[data-cancel]').onclick = close;
  overlay.addEventListener('click', function (event) { if (event.target === overlay) close(); });
  overlay.addEventListener('keydown', function (event) { if (event.key === 'Escape') close(); });
  var button = overlay.querySelector('[data-adopt]');
  button.onclick = function () {
    button.disabled = true;
    api('/api/courses/adopt-code/', { method: 'POST', body: {
      placeholder_code: match.placeholderCode, teaching_code: course.code
    } }).then(function () {
      if (typeof clearApiCache === 'function') clearApiCache('/api/courses/tree/');
      ttResetCourseCounts();
      return Promise.resolve(typeof refreshCourseTree === 'function' ? refreshCourseTree() : loadCourseTree()).then(function () {
        ttResolveCourseLinks();
        ttRepaintCurrent();
        ttLoadCourseCounts();
        close();
        ttToast('关联补码成功');
        if (onSuccess) onSuccess();
      });
    }).catch(function (error) {
      button.disabled = false;
      overlay.querySelector('.tt-adopt-error').textContent = (error && error.message) || '关联失败，请稍后重试';
    });
  };
  button.focus();
}

function ttResolveCourseLinks() {
  var map = {};
  ttState.links = map;
  if (!ttState.data) return map;
  // 非本科课表（含管理员查看硕博用户）与 noLink 格式：渲染层同样不链接
  if (!ttLinksEnabled()) return map;
  // 先用轻量摘要渲染资料数；完整课程树仅在点击课程、编辑或导入时加载。
  if (!ttTreeReady()) {
    ttState.data.courses.forEach(function (c) {
      if (!c.code || map[c.code]) return;
      var summary = ttState.counts[c.code];
      var requestState = ttRequestState(c.code);
      if (summary && summary.exists) {
        map[c.code] = {
          state: 'linked', type: summary.course_type === 'general' ? '通识课' : '专业课',
          fileCount: Number(summary.file_count) || 0, quick: true
        };
      } else if (requestState && requestState.status === 'resolved') {
        map[c.code] = {
          state: 'linked', type: requestState.course_type === 'general' ? '通识课' : '专业课',
          fileCount: requestState.file_count == null ? null : Number(requestState.file_count),
          quick: true, resolved: true
        };
      } else if (requestState && requestState.status === 'pending') {
        map[c.code] = { state: 'pending', quick: true };
      } else if (requestState && requestState.status === 'rejected') {
        map[c.code] = {
          state: 'rejected', reviewNotes: requestState.review_notes || requestState.reviewNotes || '',
          requestId: requestState.id || requestState.requestId || null,
          payload: requestState.payload || null, quick: true
        };
      } else if (summary) {
        map[c.code] = { state: 'missing', quick: true };
      }
    });
    return map;
  }
  ttState.data.courses.forEach(function (c) {
    if (!c.code || map[c.code]) return;
    var path = ttFindPathByCode(c.code, c.name);
    if (path) {
      var node = ttNodeByPath(path);
      map[c.code] = {
        state: 'linked', path: path, type: path[0],
        fileCount: node && typeof node.fileCount === 'number' ? node.fileCount : null
      };
    } else {
      var requestState = ttRequestState(c.code);
      if (requestState && requestState.status === 'resolved') {
        map[c.code] = {
          state: 'linked', type: requestState.course_type === 'general' ? '通识课' : '专业课',
          fileCount: requestState.file_count == null ? null : Number(requestState.file_count),
          quick: true, resolved: true
        };
      } else if (requestState && requestState.status === 'pending') {
        map[c.code] = { state: 'pending' };
      } else if (requestState && requestState.status === 'rejected') {
        map[c.code] = {
          state: 'rejected', reviewNotes: requestState.review_notes || requestState.reviewNotes || '',
          requestId: requestState.id || requestState.requestId || null,
          payload: requestState.payload || null
        };
      } else {
        var placeholder = ttPlaceholderForCourse(c);
        map[c.code] = { state: 'missing', placeholder: placeholder };
      }
    }
  });
  return map;
}

function ttNodeByPath(path) {
  if (!courseTree || !path || !path.length) return null;
  var node = courseTree[path[0]];
  for (var i = 1; node && i < path.length; i++) {
    var next = null;
    if (node.children) {
      for (var j = 0; j < node.children.length; j++) {
        if (node.children[j].name === path[i]) { next = node.children[j]; break; }
      }
    }
    node = next;
  }
  return node;
}

function ttCourseNameByCode(code) {
  var c = ttState.data && ttState.data.courses.find(function (x) { return x.code === code; });
  return c ? c.name : code;
}

// 学号存放在注册邮箱的 @ 前；兼容账号接口直接返回学号的情况。
function ttIs2026Student() {
  if (typeof currentUser === 'undefined' || !currentUser) return false;
  return [currentUser.username, currentUser.email].some(function (value) {
    var studentId = String(value || '').trim().split('@')[0];
    return /^2026/.test(studentId);
  });
}

function ttIsUndergrad() {
  return !!(typeof currentUser !== 'undefined' && currentUser &&
    currentUser.identity_education === '本科');
}

// 目录功能归属于「课表主人」：管理员查看他人课表时以被查看用户的身份为准，
// 而非当前登录者（总管理员多半是本科身份，不代表正在查看的硕博用户也有目录体系）
function ttOwnerHasDirectory() {
  var education = ttState.viewerMode ? ttState.viewerEducation : (currentUser && currentUser.identity_education);
  var collegeName = ttState.viewerMode ? ttState.viewerCollege : (currentUser && currentUser.identity_college);
  var navigation = ttState.viewerMode ? ttState.viewerCourseNavEdu : (currentUser && currentUser.course_navigation_education);
  if (education === '本科') return true;
  if (!['硕士', '博士'].includes(education)) return false;
  if (!ttState.viewerMode && currentUser && typeof currentUser.has_graduate_directory === 'boolean') {
    return currentUser.has_graduate_directory;
  }
  if (typeof isPeekingUndergrad === 'function' && isPeekingUndergrad()) {
    return navigation === education;
  }
  if (!ttTreeReady()) return navigation === education;
  var colleges = (courseTree['专业课'] && courseTree['专业课'].children) || [];
  var college = colleges.find(function (node) { return node.name === collegeName; });
  function hasLevel(node) {
    return node.educationLevel === education || node.educationLevel === '研究生' ||
      (node.children || []).some(hasLevel);
  }
  return !!(college && (college.children || []).some(hasLevel));
}

function ttIsGraduateDirectoryOwner() {
  var education = ttState.viewerMode ? ttState.viewerEducation : (currentUser && currentUser.identity_education);
  return ['硕士', '博士'].includes(education) && ttOwnerHasDirectory();
}

// 目录链接总开关 = 课表主人是本科 且 课表本身未锁定目录。
// noLink：珠海校区等无目录体系的导出格式（二进制 .xls），仅作课程表使用，
// 本科身份导入同样不链接、不提供建课入口。
function ttLinksEnabled() {
  return ttOwnerHasDirectory() && !(ttState.data && ttState.data.noLink);
}

// 珠海等没有课程目录映射的导出表：点击课程卡改为查看本地课表详情。
// 这里刻意只认 noLink，不把普通北京本科的「未建目录」状态改成详情弹层。
function ttIsUnlinkedSchedule() {
  return !!(ttState.data && ttState.data.noLink);
}

// ── 确认弹窗（汇总 + 课程清单 + 未建课位置选择） ──
function ttShowConfirmModal(parsed) {
  if (!ttOwnsState()) return;
  var generation = ttSyncGeneration;
  function importWithoutDirectory() {
    parsed.keepManual = true;
    if (!parsed.pendingCodes || typeof parsed.pendingCodes !== 'object') parsed.pendingCodes = {};
    ttApplyImport(parsed, []);
    var isZhuhai = !!(parsed.meta && parsed.meta.campus === '珠海');
    ttToast(parsed.noLink
      ? (isZhuhai
        ? '珠海校区资料跳转功能暂未上线，暂时只有课程表功能'
        : '已以纯课表模式导入（当前导出格式不含教务课程代码，可在课程编辑中手动补充代码以关联资料）')
      : '课表已导入，可在资料广场查找课程资料');
  }
  if (parsed.noLink) { importWithoutDirectory(); return; }
  // 课程树用于判断已建课 / 提供位置选择；失败时降级为纯导入。
  // 先清 api() 内存缓存（树 TTL 10 分钟），保证已建课判定是新鲜的
  if (typeof clearApiCache === 'function') clearApiCache('/api/courses/tree/');
  var ready = (typeof loadCourseTree === 'function') ? Promise.resolve(loadCourseTree()).catch(function () {}) : Promise.resolve();
  ready.then(function () {
    if (generation !== ttSyncGeneration || !ttOwnsState()) return;
    if (!ttOwnerHasDirectory()) importWithoutDirectory();
    else ttRenderConfirmModal(parsed);
  });
}

function ttRenderConfirmModal(parsed) {
  var meta = parsed.meta || {};
  var courses = parsed.courses;
  var graduate = ttIsGraduateDirectoryOwner();
  var existing = ttModalOverlay();
  ttLocPicks = {}; // 本次导入的位置选择从零开始
  var credits = meta.credits || courses.reduce(function (a, c) { return a + (parseFloat(c.credits) || 0); }, 0).toFixed(2);

  // 按代码去重判断建课状态（含区段目录与形势与政策特例）
  var statusByCode = {};
  courses.forEach(function (c) {
    var code = ttRequestCode(c.code);
    if (!code || statusByCode[code]) return;
    var requestState = ttRequestState(code);
    statusByCode[code] = ttFindPathByCode(c.code, c.name) ? 'linked'
      : (requestState && requestState.status === 'resolved' ? 'linked'
        : (requestState && requestState.status === 'pending' ? 'pending'
          : (requestState && requestState.status === 'rejected' ? 'rejected' : 'missing')));
  });
  var missing = [];
  var missingSeen = {};
  courses.forEach(function (c) {
    var code = ttRequestCode(c.code);
    var status = code && statusByCode[code];
    if ((status === 'missing' || status === 'rejected') && !missingSeen[code]) {
      missingSeen[code] = true;
      missing.push(c);
    }
  });
  var rejectedCount = missing.filter(function (c) { return statusByCode[ttRequestCode(c.code)] === 'rejected'; }).length;
  var pendingCount = Object.keys(statusByCode).filter(function (code) { return statusByCode[code] === 'pending'; }).length;
  var genCount = missing.filter(function (c) { return /^GEN/i.test(c.code); }).length;
  // 有非 GEN 的待建课 → 顶部提醒可手动归入通识课（见下方「通识课」学院选项）
  var majorMissing = !graduate && missing.some(function (c) { return !/^GEN/i.test(c.code); });
  var showAdmissionReminder = !graduate && ttIs2026Student() && missing.length > 0;
  var rejectedReasons = missing.filter(function (c) {
    return statusByCode[ttRequestCode(c.code)] === 'rejected';
  }).map(function (c) {
    var state = ttRequestState(c.code);
    return '<li><b>' + esc(c.name) + '</b>' +
      (c.code ? ' <span>(' + esc(c.code) + ')</span>' : '') +
      '：' + esc(ttRequestReviewReason(state)) + '</li>';
  }).join('');
  var rejectionReminder = rejectedCount
    ? '<div class="tt-code-note is-danger tt-reapply-banner" role="alert"><span class="tt-code-note-mark">!</span><div>' +
      '<strong>上次申请被驳回，请先查看原因</strong>' +
      '<p>重新提交前请按驳回原因调整课程位置：</p>' +
      '<ul class="tt-reapply-reasons">' + rejectedReasons + '</ul>' +
      '</div></div>'
    : '';

  var locRendered = {};
  var rows = courses.map(function (c) {
    // 与导入后的取色口径一致：硕博 / 珠海 noLink 课表按 16 色自由池分配
    var tone = ttCourseTone(c.name, (!ttOwnerHasDirectory() || parsed.noLink) ? 16 : 8);
    var times = c.meetings.map(function (mt) {
      return TT_DAY_NAMES[mt.day - 1] + mt.ps + '-' + mt.pe + '节';
    }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(' ');
    var code = ttRequestCode(c.code);
    var st = code ? statusByCode[code] : null;
    var requestState = code ? ttRequestState(code) : null;
    var extra = '';
    if (st === 'linked') {
      extra = '<span class="tt-ok-tag">✓ 已有目录</span>';
    } else if (st === 'pending') {
      extra = '<span class="tt-request-pending">申请审核中</span>';
    } else if ((st === 'missing' || st === 'rejected') && !locRendered[code]) {
      locRendered[code] = true;
      if (st === 'rejected') {
        extra += '<span class="tt-request-rejected">上次申请已驳回：' + esc(ttRequestReviewReason(requestState)) + '</span>';
      }
      if (graduate) {
        var ph = ttPlaceholderForCourse(c);
        extra += ph
          ? '<button type="button" class="tt-btn is-ghost" data-tt-action="adopt-preview" data-code="' + esc(code) + '">同名无码可关联</button>'
          : '<span class="tt-edit-hint">未建目录（导入后可一键新建）</span>';
      } else extra += ttLocationControls(c);
    }
    return '<div class="tt-mrow ttp' + tone + '">' +
      '<span class="dot"></span>' +
      '<span class="nm">' + esc(c.name) + '</span>' +
      extra +
      '<span class="tm">' + esc(times || '未排课') + '</span>' +
    '</div>';
  }).join('');

  existing.innerHTML =
    '<div class="tt-modal tt-tut" role="dialog" aria-modal="true" aria-label="确认导入课表">' +
      '<header><h3>确认导入</h3><button type="button" class="tt-btn is-ghost" data-close aria-label="关闭">✕</button></header>' +
      '<div class="tt-mbody">' +
        rejectionReminder +
        (majorMissing
          ? '<div class="tt-code-note" role="note"><span class="tt-code-note-mark">!</span><div><strong>「公共选修课」中的非 GEN 课程请归入通识课</strong><p>有些在“公共选修课”中选中的课程，虽编码不为 GEN，但不在任何培养方案里，仍要归入通识课中。请在「学院」一栏手动选择「通识课」，将其归入对应的通识课分类，谢谢配合。</p></div></div>'
          : '') +
        (showAdmissionReminder
          ? '<div class="tt-code-note is-danger is-admission" role="alert"><span class="tt-code-note-mark">!</span><div><strong>2026 级特别提醒：请先确认新建课程位置</strong><p>若为大类招生，请明确新建课程的位置与培养方案对应，<b>请勿参考大类招生的培养方案，以目标专业的培养方案为准</b>。</p></div></div>'
          : '') +
        '<div class="tt-msummary">' +
          (meta.studentName ? '<span><b>' + esc(meta.studentName) + '</b>' + (meta.className ? ' · ' + esc(meta.className) : '') + '</span>' : '') +
          (meta.semester ? '<span>' + esc(meta.semester) + '</span>' : '') +
          '<span><b>' + courses.length + '</b> 门课程</span>' +
          (credits ? '<span>共 <b>' + esc(String(credits)) + '</b> 学分</span>' : '') +
        '</div>' +
        '<div class="tt-privacy-note">' + iconSvg('lock') + ' 文件本地解析，课表默认仅自己可见：文件本身不会上传；解析出的课表数据会同步到你的账号，换设备登录即可查看。</div>' +
        (ttState.data && ttState.data.courses.length
          ? (ttState.data.courses.some(function (c) { return c.src === 'manual'; })
            ? '<div class="tt-privacy-note tt-manual-note">' + iconSvg('alert') + ' 导入将替换现有教务课程与手动编辑。检测到 <b>' +
              ttState.data.courses.filter(function (c) { return c.src === 'manual'; }).length +
              '</b> 门手动添加的课程：<label class="tt-keep-manual"><input type="checkbox" id="ttKeepManual" checked> 保留这些课程（自学 / 补修）</label>' +
              '<span class="tt-keep-sub">取消勾选则导入时一并移除；与本次导入同代码或同名的，始终以导入为准。</span></div>'
            : '<div class="tt-privacy-note">' + iconSvg('alert') + ' 导入将整表替换现有课程与手动编辑。</div>')
          : '') +
        (missing.length
          ? (graduate ? '<div class="tt-privacy-note">' + iconSvg('info') + ' 有 <b>' + missing.length + '</b> 门课程尚未建立目录，可关联同名课程或导入后新建。</div>' : '<div class="tt-privacy-note">' + iconSvg('info') + ' 有 <b>' + missing.length + '</b> 门课程需要建立资料目录' +
            (rejectedCount ? '，其中 <b>' + rejectedCount + '</b> 门上次申请被驳回，可重新选择位置' : '') +
            '（通识 ' + genCount + ' 门）。导入后将提交新建/重新申请，管理员批准前点击课程不会跳转。</div>')
          : (pendingCount
            ? '<div class="tt-privacy-note">' + iconSvg('clock') + ' 有 <b>' + pendingCount + '</b> 门课程的建课申请正在审核，批准后会自动恢复课程链接。</div>'
            : '<div class="tt-privacy-note">✓ 全部课程都已建立资料目录，导入后点击课程卡即可直达资料列表。</div>')) +
        '<div class="tt-mlist">' + rows + '</div>' +
      '</div>' +
      '<footer>' +
        '<button type="button" class="tt-btn" data-close>取消</button>' +
        '<button type="button" class="tt-btn primary" id="ttConfirmImport">导入课表' +
          (missing.length && !graduate ? '（申请/重新申请 ' + missing.length + ' 门）' : '') + '</button>' +
      '</footer>' +
    '</div>';

  existing.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { ttCloseModal(existing); });
  });
  existing.addEventListener('click', function (e) { if (e.target === existing) ttCloseModal(existing); });
  existing.querySelectorAll('[data-tt-action="adopt-preview"]').forEach(function (button) {
    button.addEventListener('click', function () {
      var code = button.getAttribute('data-code');
      var course = courses.find(function (item) { return ttRequestCode(item.code) === code; });
      var match = ttPlaceholderForCourse(course);
      if (!match) return;
      ttShowAdoptPlaceholderModal(course, match, function () {
        button.outerHTML = '<span class="tt-ok-tag">✓ 已有目录</span>';
      }, true);
    });
  });

  // 学院变更 → 重置该课的层级选择并启用层级选择器
  ttBindLocationControls(existing);

  existing.querySelector('#ttConfirmImport').addEventListener('click', function () {
    var requests = [];
    var unchosen = 0;
    (graduate ? [] : missing).forEach(function (c) {
      var isGen = /^GEN/i.test(c.code);
      if (isGen) {
        var sel = existing.querySelector('select[data-role="gen"][data-code="' + c.code + '"]');
        if (sel && sel.value) {
          requests.push({ code: c.code, body: { course_type: 'general', course_name: c.name, course_code: c.code, general_category_id: parseInt(sel.value, 10) } });
        } else unchosen++;
      } else {
        var colSel = existing.querySelector('select[data-role="college"][data-code="' + c.code + '"]');
        var pick = ttLocPicks[c.code];
        if (colSel && colSel.value && pick && pick.catId) {
          if (colSel.value === 'gen') {
            // 非 GEN 但属公共选修课：按通识课申请，归入通识树内选中的分类
            requests.push({ code: c.code, body: { course_type: 'general', course_name: c.name, course_code: c.code, general_category_id: pick.catId } });
          } else {
            requests.push({ code: c.code, body: { course_type: 'major', course_name: c.name, course_code: c.code, college_id: parseInt(colSel.value, 10), target_category_id: pick.catId } });
          }
        } else unchosen++;
      }
    });
    if (unchosen) {
      ttToast('还有 ' + unchosen + ' 门未建课程未选择位置，选择后才能导入');
      return;
    }
    // 手动课程去留由用户在弹窗里决定（默认保留）
    var keepEl = document.getElementById('ttKeepManual');
    parsed.keepManual = !keepEl || keepEl.checked;
    if (!parsed.pendingCodes || typeof parsed.pendingCodes !== 'object') parsed.pendingCodes = {};
    ttApplyImport(parsed, requests);
  });
  lockScroll();
}

// 未建课课程的位置选择控件（GEN→通识分类；其余→学院+真实课程树层级选择器）。
// 层级选择结果暂存 ttLocPicks[code]（导入确认弹窗与编辑器弹层共用一套控件与收集逻辑）
var ttLocPicks = {};
var ttLpActiveCode = null;

function ttLocationControls(course) {
  var codeAttr = esc(course.code);
  if (/^GEN/i.test(course.code)) {
    var cats = (courseTree && courseTree['通识课'] && courseTree['通识课'].children || [])
      .filter(function (n) { return n.id && !n.divider; });
    var opts = cats.map(function (n) {
      return '<option value="' + n.id + '">' + esc(n.name) + '</option>';
    }).join('');
    return '<span class="loc"><select class="tt-loc-sel" data-role="gen" data-code="' + codeAttr + '">' +
      '<option value="">选择通识分类…</option>' + opts + '</select></span>';
  }
  var colleges = (courseTree && courseTree['专业课'] && courseTree['专业课'].children || [])
    .filter(function (n) { return n.id; });
  var colOpts = colleges.map(function (n) {
    return '<option value="' + (n.collegeId || '') + '">' + esc(n.name) + '</option>';
  }).join('');
  return '<span class="loc">' +
    '<select class="tt-loc-sel" data-role="college" data-code="' + codeAttr + '">' +
      '<option value="">选择学院…</option>' + colOpts +
      '<option value="gen">通识课</option></select>' +
    '<button type="button" class="tt-btn is-ghost tt-loc-lv" data-code="' + codeAttr + '" disabled>选择层级…</button>' +
    '<span class="tt-loc-path" data-code="' + codeAttr + '"></span>' +
  '</span>';
}

// 位置控件事件绑定（导入确认弹窗 / 编辑器链接区共用）：学院变更重置层级，
// 「选择层级…」按钮打开真实课程树选择器
function ttBindLocationControls(root) {
  root.querySelectorAll('select[data-role="college"]').forEach(function (sel) {
    sel.addEventListener('change', function () {
      var code = sel.getAttribute('data-code');
      var pick = ttLocPicks[code] = ttLocPicks[code] || {};
      var opt = sel.selectedOptions && sel.selectedOptions[0];
      var isGenTree = sel.value === 'gen'; // 非 GEN 课程手动归入通识课
      pick.isGenTree = isGenTree;
      pick.collegeId = sel.value && !isGenTree ? parseInt(sel.value, 10) : null;
      pick.collegeName = opt ? opt.textContent : '';
      pick.catId = null;
      pick.catPath = '';
      var btn = root.querySelector('.tt-loc-lv[data-code="' + code + '"]');
      var path = root.querySelector('.tt-loc-path[data-code="' + code + '"]');
      if (btn) { btn.disabled = !sel.value; btn.textContent = '选择层级…'; }
      if (path) path.textContent = '';
    });
  });
  root.querySelectorAll('.tt-loc-lv[data-code]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (btn.disabled) return;
      ttOpenLevelPicker(btn.getAttribute('data-code'));
    });
  });
}

// 重绘位置控件时恢复已保存的选择（编辑器改代码触发重渲染等场景）
function ttRestoreLocationControls(root, code) {
  var pick = ttLocPicks[code];
  if (!pick || !pick.catId) return;
  var btn = root.querySelector('.tt-loc-lv[data-code="' + code + '"]');
  var path = root.querySelector('.tt-loc-path[data-code="' + code + '"]');
  if (btn) { btn.disabled = false; btn.textContent = '✓ 已选层级'; }
  if (path) path.textContent = pick.catPath;
}

// ── 专业课层级选择器：真实课程树，只到「直接含课程的文件夹」一层
// （与「新建课程」页同规则；叶子课程节点不展示、不可选）──
function ttIsCourseLeaf(n) {
  return !!(n.courseId && String(n.courseId).indexOf('*') === -1) && !(n.children && n.children.length);
}
function ttHasDirectCourses(n) { return (n.children || []).some(function (c) { return ttIsCourseLeaf(c); }); }
function ttHasSubFolders(n) { return (n.children || []).some(function (c) { return !ttIsCourseLeaf(c) && !c.divider; }); }
function ttCountDirectCourses(n) { return (n.children || []).filter(function (c) { return ttIsCourseLeaf(c); }).length; }

function ttOpenLevelPicker(code) {
  var pick = ttLocPicks[code] || {};
  var college;
  if (pick.isGenTree) {
    // 非 GEN 课程归通识课：浏览通识课树选分类
    college = (courseTree && courseTree['通识课']) || null;
  } else {
    var colleges = (courseTree && courseTree['专业课'] && courseTree['专业课'].children || []);
    college = colleges.find(function (n) {
      return String(n.collegeId || '') === String(pick.collegeId || '');
    });
  }
  if (!college) { ttToast('请先选择学院'); return; }
  // 通识课根节点在树 JSON 中是 {children:[…]}，不带 name 字段
  var rootLabel = college.name || '通识课';
  ttLpActiveCode = code;
  var ov = document.createElement('div');
  ov.id = 'ttLpOverlay';
  ov.className = 'tt-overlay';
  ov.innerHTML =
    '<div class="tt-modal tt-lp" role="dialog" aria-modal="true" aria-label="选择课程层级">' +
      '<header><h3>选择课程层级</h3><button type="button" class="tt-btn is-ghost" data-close aria-label="关闭">✕</button></header>' +
      '<div class="tt-mbody">' +
        '<div class="tt-privacy-note">在「' + esc(rootLabel) + '」目录下选择该课程应归属的文件夹；' +
          '有 ▸ 的层级可展开，标了课程数的文件夹可直接选为归属位置。</div>' +
        '<div class="tt-lp-tree" id="ttLpTree"></div>' +
      '</div>' +
      '<footer><button type="button" class="tt-btn" data-close>取消</button></footer>' +
    '</div>';
  document.body.appendChild(ov);
  lockScroll();
  var treeEl = ov.querySelector('#ttLpTree');
  ttRenderLevelTree(treeEl, college.children || [], [rootLabel]);
  if (!treeEl.querySelector('.tt-lp-node.is-select')) {
    treeEl.innerHTML = '<div class="tt-lp-empty">该学院目录下暂无可新建课程的文件夹层级，可联系管理员调整课程树。</div>';
  }
  ov.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { ttCloseModal(ov); });
  });
  ov.addEventListener('click', function (e) { if (e.target === ov) ttCloseModal(ov); });
  ov.addEventListener('keydown', function (e) { if (e.key === 'Escape') ttCloseModal(ov); });
}

function ttRenderLevelTree(container, nodes, pathNames) {
  (nodes || []).forEach(function (n) {
    if (n.divider) return;
    var hasCourses = ttHasDirectCourses(n);
    var hasSubs = ttHasSubFolders(n);
    if (!hasCourses && !hasSubs) return;
    var row = document.createElement('div');
    row.className = 'tt-lp-node' + (hasCourses ? ' is-select' : ' is-plain');
    row.innerHTML =
      '<span class="tt-lp-caret">' + (hasSubs ? '▸' : '') + '</span>' +
      '<span class="tt-lp-name">' + esc(n.name) + '</span>' +
      (hasCourses ? '<span class="tt-lp-count">' + ttCountDirectCourses(n) + ' 门课</span>' : '');
    var rowPath = pathNames.concat([n.name || ('#' + n.id)]);
    if (hasCourses) row.addEventListener('click', function () { ttPickLevel(n, rowPath); });
    container.appendChild(row);
    if (hasSubs) {
      var kids = document.createElement('div');
      kids.className = 'tt-lp-children';
      kids.style.display = 'none';
      container.appendChild(kids);
      var caret = row.querySelector('.tt-lp-caret');
      caret.addEventListener('click', function (e) {
        e.stopPropagation();
        ttLpToggle(kids, caret);
      });
      if (hasCourses) {
        // 既是可选层级又有子级：整行选中，右侧「展开」进入子级
        var tog = document.createElement('span');
        tog.className = 'tt-lp-toggle';
        tog.textContent = '展开 ▸';
        tog.addEventListener('click', function (e) {
          e.stopPropagation();
          ttLpToggle(kids, caret);
        });
        row.appendChild(tog);
      } else {
        row.addEventListener('click', function () { ttLpToggle(kids, caret); });
      }
      ttRenderLevelTree(kids, n.children, rowPath);
    }
  });
}

function ttLpToggle(wrap, caret) {
  var open = wrap.style.display !== 'none';
  wrap.style.display = open ? 'none' : '';
  if (caret) caret.textContent = open ? '▸' : '▾';
}

function ttPickLevel(node, pathNames) {
  if (!node || !node.id || !ttLpActiveCode) return;
  var code = ttLpActiveCode;
  var pick = ttLocPicks[code] = ttLocPicks[code] || {};
  pick.catId = node.id;
  pick.catPath = pathNames.join(' / ');
  ttCloseModal(document.getElementById('ttLpOverlay'));
  document.querySelectorAll('.tt-loc-lv[data-code="' + code + '"]').forEach(function (btn) {
    btn.textContent = '✓ 已选层级';
  });
  document.querySelectorAll('.tt-loc-path[data-code="' + code + '"]').forEach(function (span) {
    span.textContent = pick.catPath;
  });
}

// ── 应用导入：本地保存 + 为未建课课程自动提交新课程申请 ──
// 后端辖区逻辑（v=153）：管理员 + 目标位置在辖区内 → auto_approved 直接建课；
// 否则走审核。直接建课的不标 pending，重新拉树后立即可点击跳转。
function ttApplyImport(parsed, requests) {
  if (!ttOwnsState()) return;
  var generation = ttSyncGeneration;
  // 「我的课程」≠ 导入课表：手动添加课程（src='manual'）的去留在导入弹窗里由用户
  // 勾选决定（parsed.keepManual，默认保留）。保留时与导入同代码/同名者仍以导入为准。
  var prev = ttState.data;
  if (prev && prev.courses && prev.courses.length) {
    var manual = prev.courses.filter(function (c) { return c.src === 'manual'; });
    if (manual.length) {
      var imCodes = {}, imNames = {};
      parsed.courses.forEach(function (c) {
        if (c.code) imCodes[c.code] = true;
        var nk = (c.name || '').trim();
        if (nk) imNames[nk] = true;
      });
      var kept = [];
      if (parsed.keepManual !== false) {
        // 保留手动课程；与导入同代码/同名的以导入为准
        kept = manual.filter(function (c) {
          return !(c.code && imCodes[c.code]) && !imNames[(c.name || '').trim()];
        });
      } else {
        // 用户选择覆盖：移除手动课程遗留的申请中标记（导入仍用该代码的除外）
        manual.forEach(function (c) {
          if (c.code && !imCodes[c.code] && parsed.pendingCodes) delete parsed.pendingCodes[c.code];
        });
      }
      if (kept.length) {
        parsed.courses = parsed.courses.concat(kept);
        kept.forEach(function (c) {
          var previousState = c.code && ttStoredRequestState(prev, c.code);
          if (previousState) ttSaveRequestState(parsed, c.code, previousState);
        });
      }
    }
  }
  parsed.importedAt = Date.now();
  // 「导入为新课表」：当前表先落回自己的槽，导入结果作为新槽挂上并激活；
  // 默认（重新导入课表）则整表替换当前活动表，槽结构原样保留。
  var importTarget = ttState.importTarget === 'new' ? 'new' : 'current';
  ttState.importTarget = null;
  if (importTarget === 'new') {
    var carried = (prev && Array.isArray(prev.slots)) ?
      prev.slots.filter(function (s) { return s && s.id && s.data; }) : [];
    var curHit = carried.find(function (s) { return s.id === (prev && prev.activeId); });
    if (curHit) curHit.data = ttStripSlotFields(prev);
    var newSlot = {
      id: ttNewSlotId(),
      name: (parsed.meta && parsed.meta.semester) || '新课表',
      savedAt: parsed.importedAt,
      data: ttStripSlotFields(parsed)
    };
    parsed.slots = carried.slice(0, TT_SLOT_MAX - 1).concat([newSlot]);
    parsed.activeId = newSlot.id;
  }
  var importEvent = { type: 'import', id: ttNewImportEventId() };
  ttState.data = parsed;
  ttSaveStore(parsed);
  ttResetCourseCounts();
  ttComputeWeek();
  ttCloseModal();
  ttRenderAll();
  ttLoadCourseCounts();
  var syncJob = Promise.resolve(ttSyncUpload(importEvent)).catch(function () {});
  if (!requests.length) {
    ttRefreshRequestStatuses(true);
    return;
  }
  var direct = 0, sent = 0, failed = 0, mergedN = 0, treeDirty = false;
  // 等课表同步落库后再串行提交建课申请，避免与 PUT /api/user/timetable/ 并发撞 SQLite 写锁
  var chain = syncJob;
  requests.forEach(function (r) {
    chain = chain.then(function () {
      if (generation !== ttSyncGeneration || !ttOwnsState() || ttState.data !== parsed) return;
      return api('/api/courses/request/', { method: 'POST', body: r.body })
        .then(function (res) {
          if (generation !== ttSyncGeneration || !ttOwnsState() || ttState.data !== parsed) return;
          if (res && res.merged) {
            mergedN++;
            treeDirty = true;
            delete ttState.requestStatuses[ttRequestCode(r.code)];
            ttSaveRequestState(parsed, r.code, null);
            return;
          }
          if (res && res.auto_approved) {
            direct++;
            treeDirty = true;
            delete ttState.requestStatuses[ttRequestCode(r.code)];
            ttSaveRequestState(parsed, r.code, null);
            return;
          }
          sent++;
          var pendingState = { status: 'pending', id: res && res.id, payload: r.body };
          ttState.requestStatuses[ttRequestCode(r.code)] = pendingState;
          ttSaveRequestState(parsed, r.code, pendingState);
        })
        .catch(function (err) {
          if (generation !== ttSyncGeneration || !ttOwnsState() || ttState.data !== parsed) return;
          // 「已在目标位置」= 缓存过期导致的重复申请，课程其实已建好
          if (err && err.message && err.message.indexOf('已在') >= 0) {
            direct++;
            treeDirty = true;
            delete ttState.requestStatuses[ttRequestCode(r.code)];
            ttSaveRequestState(parsed, r.code, null);
            return;
          }
          // 409 代表已经存在一条待审申请，随后从服务端刷新其真实状态。
          failed++;
        });
    });
  });
  chain.then(function () {
    if (generation !== ttSyncGeneration || !ttOwnsState() || ttState.data !== parsed) return;
    ttSaveStore(parsed);
    ttSyncUpload();
    ttRefreshRequestStatuses(true);
    if (treeDirty && typeof loadCourseTree === 'function') {
      // 后端建课已清服务端树缓存；前端 api() 内存缓存（树 TTL 10 分钟）
      // 必须手动清除，否则重拉的仍是旧树，直建课程不会立即变为可跳转
      if (typeof clearApiCache === 'function') clearApiCache('/api/courses/tree/');
      Promise.resolve(loadCourseTree()).catch(function () {}).then(function () {
        ttResolveCourseLinks();
        ttRepaintCurrent();
        ttToastImportResult(direct, sent, failed, mergedN);
      });
    } else {
      ttResolveCourseLinks();
      ttRepaintCurrent();
      ttToastImportResult(direct, sent, failed, mergedN);
    }
  });
}

function ttToastImportResult(direct, sent, failed, mergedN) {
  var parts = [];
  if (direct) parts.push(direct + ' 门在辖区内已直接建课');
  if (mergedN) parts.push(mergedN + ' 门已与同名课程合并显示');
  if (sent) parts.push(sent + ' 门申请已送审');
  if (failed) parts.push(failed + ' 门提交失败');
  var tail = sent ? '，批准后点击课程即可跳转'
    : (direct || mergedN ? '，点击课程即可查看资料' : '');
  ttToast(parts.join('；') + tail);
}

// ── 课程卡点击：跳转 / 状态提示 ──
function ttOpenCourse(code) {
  var info = ttState.links[code];
  // 轻量摘要已确认课程存在，但完整课程树尚未到达时，必须先补树再导航。
  // 直接走 navToCourse 会与板块根渲染产生竞态，首点容易被覆盖。
  // resolved 是管理员刚建课的过渡态，即使当前已有旧树也必须强制重拉，
  // 避免导航继续使用旧目录。
  if (info && info.quick && info.state === 'linked' && (info.resolved || !ttTreeReady())) {
    var ensure = info.resolved ? ttRefreshCourseTreeForLink() : ttEnsureCourseTree();
    ensure.then(function (ready) {
      var refreshed = ttState.links[code];
      if (ready && refreshed && refreshed.state === 'linked' &&
          (!refreshed.resolved || refreshed.path)) {
        ttOpenCourse(code);
      } else {
        ttToast('课程目录加载失败，请稍后再试');
      }
    });
    return;
  }
  // 树未就绪（如刚从云端拉取、或树加载失败）时链接还没解析：
  // 先加载课程树再重试一次；5 秒内不重复尝试，避免加载失败时死循环
  if ((!info || info.state !== 'linked') && !ttTreeReady() &&
      typeof loadCourseTree === 'function' &&
      (!ttState._treeTryAt || Date.now() - ttState._treeTryAt > 5000)) {
    ttEnsureCourseTree().then(function () { ttOpenCourse(code); }).catch(function () {});
    return;
  }
  if (!info) return;
  if (info.state === 'linked') {
    var go = function () {
      // 优先用课表自己的解析结果（支持区段目录/形势与政策特例，
      // navToLast 只认精确代码会停在板块根）；身份优先级已在解析时应用
      if (info.path && info.path.length >= 2) {
        openPreferredMaterialPath(info.path);
      } else if (typeof navToCourse === 'function') {
        navToCourse(info.type === '通识课' ? '通识课' : '专业课', code);
      } else if (typeof showExplorer === 'function' && typeof navToLast === 'function') {
        showExplorer(info.type === '通识课' ? '通识课' : '专业课');
        navToLast(code);
      }
    };
    // explorer-render 等是懒加载模块：就绪后再渲染，避免落进
    // renderExplorer 的「课程目录加载中…」二次异步路径（首跳特别慢的根因）
    if (typeof ensureFeature === 'function') {
      ensureFeature('explorer').then(go, go);
    } else {
      go();
    }
  } else if (info.state === 'missing' && !ttState.viewerMode && ttIsGraduateDirectoryOwner() &&
      code && !/^BNUX[0-9A-F]{32}$/i.test(code)) {
    var course = ttState.data && ttState.data.courses.find(function (item) { return item.code === code; });
    if (!course) return;
    var match = info.placeholder || ttPlaceholderForCourse(course);
    if (match) ttShowAdoptPlaceholderModal(course, match);
    else ttOpenNewCourse(course);
  } else if (info.state === 'pending') {
    ttToast('「' + ttCourseNameByCode(code) + '」的新课程申请审核中，批准后即可跳转');
  } else if (info.state === 'rejected') {
    ttToast('「' + ttCourseNameByCode(code) + '」的建课申请已驳回，请在课程列表点击“重新申请”');
  } else {
    ttToast('「' + ttCourseNameByCode(code) + '」还没有资料目录，请到资料广场查找或创建课程');
  }
}

function ttCourseFromElement(el) {
  var courses = ttState.data && Array.isArray(ttState.data.courses) ? ttState.data.courses : [];
  if (!el || !courses.length) return null;
  var index = parseInt(el.getAttribute('data-course-index'), 10);
  if (!isNaN(index) && courses[index]) return courses[index];
  var cid = el.getAttribute('data-cid');
  if (cid) {
    var byId = courses.find(function (course) { return String(course.id || '') === String(cid); });
    if (byId) return byId;
  }
  var code = el.getAttribute('data-code');
  if (code) {
    var byCode = courses.find(function (course) { return String(course.code || '') === String(code); });
    if (byCode) return byCode;
  }
  var name = el.getAttribute('data-name');
  return name ? (courses.find(function (course) { return course.name === name; }) || null) : null;
}

function ttDetailTime(mt) {
  if (!mt) return '未排课';
  var start = TT_PERIODS[Math.max(0, Math.min(TT_PERIODS.length - 1, (mt.ps || 1) - 1))];
  var end = TT_PERIODS[Math.max(0, Math.min(TT_PERIODS.length - 1, (mt.pe || mt.ps || 1) - 1))];
  return start && end && start[0] && end[1]
    ? start[0] + '–' + end[1]
    : '第' + mt.ps + (mt.pe && mt.pe !== mt.ps ? '-' + mt.pe : '') + '节';
}

function ttDetailWeeks(mt) {
  if (!mt) return '未排课';
  var weeks = mt.ws === mt.we ? String(mt.ws) : mt.ws + '–' + mt.we;
  weeks += '周';
  if (mt.parity === 1) weeks += '（单周）';
  if (mt.parity === 2) weeks += '（双周）';
  return weeks;
}

function ttDetailMeetingHtml(mt) {
  var day = mt && TT_DAY_NAMES[mt.day - 1] ? TT_DAY_NAMES[mt.day - 1] : '未排星期';
  var room = mt && (mt.roomsFull || mt.room);
  return '<div class="tt-detail-meeting">' +
    '<div class="tt-detail-meeting-head"><strong>' + esc(day) + '</strong><span>' + esc(ttDetailTime(mt)) + '</span></div>' +
    '<div class="tt-detail-meeting-meta"><span>第' + esc(ttDetailWeeks(mt)) + '</span>' +
      '<span>' + esc(room || '未填写教室') + '</span></div>' +
    '</div>';
}

function ttShowCourseDetail(course, selectedMeeting, trigger) {
  if (!course) return;
  var existing = ttModalOverlay();
  existing.classList.add('tt-detail-overlay');
  existing._ttReturnFocus = trigger && typeof trigger.focus === 'function' ? trigger : null;
  var teachers = Array.isArray(course.teachers) ? course.teachers.filter(Boolean).join('、') : String(course.teachers || '');
  var displayCode = typeof formatDisplayCourseCode === 'function'
    ? formatDisplayCourseCode(course.code)
    : (/^BNUX[0-9A-F]{16,}$/i.test(course.code || '') ? '' : (course.code || ''));
  var facts = '';
  if (displayCode) facts += '<div class="tt-detail-fact"><span>课程代码</span><strong>' + esc(displayCode) + '</strong></div>';
  if (course.credits) facts += '<div class="tt-detail-fact"><span>学分</span><strong>' + esc(course.credits) + '</strong></div>';
  if (course.nature) facts += '<div class="tt-detail-fact"><span>修读性质</span><strong>' + esc(course.nature) + '</strong></div>';
  if (course.classNo) facts += '<div class="tt-detail-fact"><span>上课班号</span><strong>' + esc(course.classNo) + '</strong></div>';
  var meetings = selectedMeeting ? [selectedMeeting] : (course.meetings || []);
  var schedule = meetings.length
    ? meetings.map(ttDetailMeetingHtml).join('')
    : '<div class="tt-detail-empty">暂无排课，这门课只显示在课程列表中。</div>';
  var meta = [];
  if (displayCode) meta.push(displayCode);
  if (course.nature) meta.push(course.nature);
  if (course.credits) meta.push(course.credits + ' 学分');
  existing.innerHTML =
    '<div class="tt-modal tt-detail" role="dialog" aria-modal="true" aria-labelledby="ttDetailTitle">' +
      '<header class="tt-detail-header"><div><span class="tt-detail-kicker">课程详情</span><h3 id="ttDetailTitle">' + esc(course.name || '未命名课程') + '</h3>' +
        (meta.length ? '<p class="tt-detail-sub">' + esc(meta.join(' · ')) + '</p>' : '') +
      '</div><button type="button" class="tt-btn is-ghost" data-close aria-label="关闭课程详情">✕</button></header>' +
      '<div class="tt-mbody">' +
        '<div class="tt-detail-facts">' +
          '<div class="tt-detail-fact"><span>任课教师</span><strong>' + esc(teachers || '未填写') + '</strong></div>' +
          facts +
        '</div>' +
        '<section class="tt-detail-schedule" aria-label="上课安排"><div class="tt-detail-section-label">上课安排</div>' + schedule + '</section>' +
        '<p class="tt-detail-note">此课表暂未关联资料目录，以上信息来自导入的课表文件。</p>' +
      '</div>' +
      '<footer>' +
        (!ttState.viewerMode ? '<button type="button" class="tt-btn is-ghost" id="ttDetailEdit">编辑课程</button>' : '') +
        '<button type="button" class="tt-btn primary" data-close>关闭</button>' +
      '</footer>' +
    '</div>';
  existing.querySelectorAll('[data-close]').forEach(function (button) {
    button.addEventListener('click', function () { ttCloseModal(existing); });
  });
  existing.addEventListener('click', function (event) {
    if (event.target === existing) ttCloseModal(existing);
  });
  var edit = existing.querySelector('#ttDetailEdit');
  if (edit) edit.addEventListener('click', function () {
    if (!course.id) {
      ttEnsureIds();
      ttSaveStore(ttState.data);
      ttSyncUpload();
    }
    if (course.id) {
      existing._ttReturnFocus = null;
      ttCloseModal(existing);
      ttOpenCourseEditor(course.id);
    }
  });
  lockScroll();
  var close = existing.querySelector('[data-close]');
  if (close) setTimeout(function () { if (close.isConnected) close.focus(); }, 0);
}

function ttOpenUnlinkedTarget(target) {
  if (!ttIsUnlinkedSchedule()) return false;
  var course = ttCourseFromElement(target);
  if (!course) return false;
  var meeting = null;
  var meetingIndex = parseInt(target.getAttribute('data-meeting-index'), 10);
  if (!isNaN(meetingIndex) && course.meetings && course.meetings[meetingIndex]) meeting = course.meetings[meetingIndex];
  ttShowCourseDetail(course, meeting, target);
  return true;
}

function ttRequestReviewReason(state) {
  var reason = state && (state.review_notes || state.reviewNotes);
  return String(reason || '').trim() || '未填写';
}

// 所有课表重申入口共用这一层确认：把驳回原因放在弹窗正文里，避免只藏在 title 或浏览器原生确认框中。
function ttShowReapplyConfirm(state, payload, onConfirm, options) {
  options = options || {};
  var existing = ttModalOverlay();
  var hasTarget = options.hasTarget !== false;
  var courseName = (payload && payload.course_name) || options.courseName || '这门课程';
  var reason = ttRequestReviewReason(state);
  var note = options.note || (hasTarget
    ? '将按上次申请的位置重新提交；原随附资料不会随此次申请再次提交。'
    : '原申请位置已不可用，请重新选择课程位置；保存后会再次提交申请。');
  var actionLabel = options.actionLabel || (hasTarget ? '确认重新申请' : '去选择位置');
  existing.innerHTML =
    '<div class="tt-modal tt-reapply" role="dialog" aria-modal="true" aria-labelledby="ttReapplyTitle">' +
      '<header><h3 id="ttReapplyTitle">重新申请课程</h3><button type="button" class="tt-btn is-ghost" data-close aria-label="关闭">✕</button></header>' +
      '<div class="tt-mbody">' +
        '<div class="tt-code-note is-danger tt-reapply-banner" role="alert">' +
          '<span class="tt-code-note-mark">!</span><div>' +
          '<strong>上次申请已被驳回</strong>' +
          '<p><b>课程：</b>「' + esc(courseName) + '」</p>' +
          '<p><b>驳回原因：</b>' + esc(reason) + '</p>' +
          '</div>' +
        '</div>' +
        '<p class="tt-reapply-note">' + esc(note) + '</p>' +
      '</div>' +
      '<footer>' +
        '<button type="button" class="tt-btn" data-close>取消</button>' +
        '<button type="button" class="tt-btn primary" id="ttReapplyConfirm">' + esc(actionLabel) + '</button>' +
      '</footer>' +
    '</div>';
  existing.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { ttCloseModal(existing); });
  });
  existing.addEventListener('click', function (e) { if (e.target === existing) ttCloseModal(existing); });
  existing.querySelector('#ttReapplyConfirm').addEventListener('click', function () {
    ttCloseModal(existing);
    if (typeof onConfirm === 'function') onConfirm();
  });
  lockScroll();
  var confirmBtn = existing.querySelector('#ttReapplyConfirm');
  if (confirmBtn) setTimeout(function () { if (confirmBtn.isConnected) confirmBtn.focus(); }, 0);
}

// 驳回后的快捷重申：沿用上一条申请的位置，不重复打开完整新建流程。
// 若历史申请缺少位置（旧数据），回退到课表编辑器让用户重新选择。
function ttReapplyCourse(code, button) {
  var key = ttRequestCode(code);
  // 点击旧驳回按钮时再次向服务端确认，防止管理员刚刚手动建课而本页尚未轮询到
  // resolved 状态时，仍把用户带进重复申请流程。
  var proceed = function () {
    var state = ttRequestState(key);
    if (!state || state.status !== 'rejected') return;
    var payload = state.payload;
    var hasTarget = payload && payload.course_type && payload.course_name &&
      (payload.course_type === 'general' ? payload.general_category_id : payload.target_category_id);
    var oldCourse = ttState.data && ttState.data.courses && ttState.data.courses.find(function (c) {
      return ttRequestCode(c.code) === key;
    });
    if (!hasTarget) {
      ttShowReapplyConfirm(state, payload, function () {
        if (oldCourse) {
          ttOpenCourseEditor(oldCourse.id);
          ttToast('请重新选择课程位置，保存后再次提交申请');
        } else {
          ttToast('原申请位置已不可用，请重新导入课表后选择位置');
        }
      }, {
        hasTarget: false,
        courseName: oldCourse && oldCourse.name,
        actionLabel: oldCourse ? '去选择位置' : '知道了'
      });
      return;
    }
    ttShowReapplyConfirm(state, payload, function () {
      if (button) { button.disabled = true; button.textContent = '提交中…'; }
      api('/api/courses/request/', { method: 'POST', body: payload }).then(function (res) {
        if (res && (res.auto_approved || res.merged)) {
          delete ttState.requestStatuses[key];
          ttSaveRequestState(ttState.data, key, null);
          ttSaveStore(ttState.data);
          if (typeof clearApiCache === 'function') clearApiCache('/api/courses/tree/');
          Promise.resolve(loadCourseTree()).then(function () {
            ttResolveCourseLinks();
            ttRepaintCurrent();
          }).catch(function () {});
          ttToast(res.merged ? '已重新申请并与同名课程合并' : '已重新申请并在辖区内直接建课');
        } else {
          var pendingState = { status: 'pending', id: res && res.id, payload: payload };
          ttState.requestStatuses[key] = pendingState;
          ttSaveRequestState(ttState.data, key, pendingState);
          ttSaveStore(ttState.data);
          ttResolveCourseLinks();
          ttRepaintCurrent();
          ttToast('已重新提交，等待管理员审核');
        }
      }).catch(function (err) {
        if (err && err.status === 409) {
          ttRefreshRequestStatuses(true);
          ttToast('该课程已有申请正在审核，请等待审核结果');
        } else {
          alert('重新申请失败：' + (err && err.message || '请稍后重试'));
        }
      }).then(function () {
        if (button && button.isConnected) {
          button.disabled = false;
          button.textContent = '重新申请';
        }
      });
    });
  };
  ttRefreshRequestStatuses(true).then(function (ok) {
    if (ok) proceed();
    else ttToast('课程状态暂时无法确认，请稍后重试');
  });
}

// ── 课程编辑器（编辑模式；字段集参照 APK AddCourseView） ──
// 色板名称沿用默认方案「暖秋」的传统色名，仅在该方案下展示；其余方案给中性标题
var TT_SWATCH_NAMES = {
  1: '柿', 2: '缃', 3: '秋香', 4: '官青', 5: '檀', 6: '杏', 7: '苍绿', 8: '海棠',
  9: '绀青', 10: '青碧', 11: '松绿', 12: '群青', 13: '靛', 14: '黛蓝', 15: '青绿', 16: '紫棠'
};
function ttCurScheme() {
  return TT_SCHEMES.find(function (s) { return s.id === (ttState.scheme || 'zhongguo'); }) || TT_SCHEMES[0];
}
// 色板色相随当前方案：1-8 暖组，9-16 冷组（自由池，仅硕博/珠海 noLink 开放）
function ttSwatchHue(n) {
  var s = ttCurScheme();
  return n <= 8 ? s.w[n - 1] : s.c[n - 9];
}

function ttOpenCourseEditor(cid, preset) {
  var isNew = !cid;
  var src = null;
  if (!isNew) {
    src = (ttState.data && ttState.data.courses) ? ttState.data.courses.find(function (c) { return c.id === cid; }) : null;
    if (!src) return;
  }
  // 工作副本：弹层内所有增删改都作用于副本，保存才落库
  // src='manual'：手动添加的课程（自学/补修），重导入课表时保留
  var wc = isNew
    ? { id: ttNewId(), code: '', name: '', teachers: [], color: null, meetings: [], src: 'manual' }
    : JSON.parse(JSON.stringify(src));
  if (isNew && preset && preset.course) {
    wc.code = preset.course.code || '';
    wc.name = preset.course.name || '';
  } else if (isNew && preset) {
    wc.meetings = [{ ws: 1, we: Math.max(ttState.maxWeek, 16), parity: 0, day: preset.day, ps: preset.ps, pe: preset.ps, room: '' }];
  }
  ttRenderCourseModal(wc, isNew);
}

function ttRenderCourseModal(wc, isNew) {
  var existing = ttModalOverlay();
  // 链接课表只开放暖组 1-8（冷组是「无资料」语义色，不允许手动钉住）；
  // 硕博 / 珠海 noLink 无丰度语义，冷暖 16 色整池开放
  var swMax = ttLinksEnabled() ? 8 : 16;
  var swatches = '<button type="button" class="tt-swatch' + (!wc.color ? ' is-active' : '') + '" data-color="">自动</button>';
  for (var n = 1; n <= swMax; n++) {
    var name = ttState.scheme === 'zhongguo' ? TT_SWATCH_NAMES[n] : '色板 ' + n;
    swatches += '<button type="button" class="tt-swatch' + (wc.color === n ? ' is-active' : '') + '" data-color="' + n + '"' +
      (n === 9 ? ' style="margin-left:10px"' : '') +
      ' title="' + name + '"><i style="--h:' + ttSwatchHue(n) + '"></i></button>';
  }

  var isPlaceholder = typeof isPlaceholderCourseCode === 'function'
    ? isPlaceholderCourseCode(wc.code)
    : /^BNUX[0-9A-F]{16,}$/i.test(String(wc.code || '').trim());
  var edCodeValue = isPlaceholder ? '' : (wc.code || '');
  var edCodePlaceholder = isPlaceholder
    ? '待补录教务课程代码（留空保留站内关联）'
    : '选填，如 GEN09001；填写后链接资料目录';

  existing.innerHTML =
    '<div class="tt-modal tt-edit" role="dialog" aria-modal="true" aria-label="' + (isNew ? '新增课程' : '编辑课程') + '">' +
      '<header><h3>' + (isNew ? '新增课程' : '编辑课程') + '</h3><button type="button" class="tt-btn is-ghost" data-close aria-label="关闭">✕</button></header>' +
      '<div class="tt-mbody">' +
        '<div id="ttEdRejection" class="tt-code-note is-danger tt-reapply-banner" role="alert" style="display:none"></div>' +
        '<label class="tt-fld"><span>课程名称<i>*</i></span>' +
          '<input id="ttEdName" maxlength="60" value="' + esc(wc.name) + '" placeholder="如：线性代数"></label>' +
        '<label class="tt-fld"><span>任课教师</span>' +
          '<input id="ttEdTeachers" maxlength="80" value="' + esc((wc.teachers || []).join('、')) + '" placeholder="多人用「、」分隔"></label>' +
        '<label class="tt-fld"><span>课程代码</span>' +
          '<input id="ttEdCode" maxlength="24" value="' + esc(edCodeValue) + '" data-placeholder-code="' + esc(isPlaceholder ? wc.code : '') + '" placeholder="' + esc(edCodePlaceholder) + '"></label>' +
        '<div class="tt-edit-link" id="ttEdLink"></div>' +
        '<div class="tt-fld"><span>课程颜色</span><div class="tt-swatches" id="ttEdColors">' + swatches + '</div></div>' +
        '<div class="tt-fld tt-fld-top"><span>上课时间段</span></div>' +
        '<div class="tt-segs" id="ttEdSegs"></div>' +
        '<button type="button" class="tt-btn tt-add-seg" id="ttEdAddSeg">＋ 添加时间段</button>' +
        '<p class="tt-seg-note">自学 / 补修课程可不填上课时间：只出现在课程列表，不出现在周课表。</p>' +
      '</div>' +
      '<footer>' +
        '<span class="tt-foot-left">' +
          (isNew ? '' : '<button type="button" class="tt-btn danger" id="ttEdDel">删除课程</button>') +
          (isNew ? '' : '<button type="button" class="tt-btn" id="ttEdStrip" style="display:none">从本周移除</button>') +
        '</span>' +
        '<button type="button" class="tt-btn" data-close>取消</button>' +
        '<button type="button" class="tt-btn primary" id="ttEdSave">保存</button>' +
      '</footer>' +
    '</div>';

  existing.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { ttCloseModal(existing); });
  });
  existing.addEventListener('click', function (e) { if (e.target === existing) ttCloseModal(existing); });

  // 颜色覆盖（工作副本即时生效，保存落库）
  existing.querySelectorAll('.tt-swatch').forEach(function (sw) {
    sw.addEventListener('click', function () {
      var v = sw.getAttribute('data-color');
      wc.color = v ? parseInt(v, 10) : null;
      existing.querySelectorAll('.tt-swatch').forEach(function (s2) { s2.classList.toggle('is-active', s2 === sw); });
    });
  });

  // 时间段：结构操作先从 DOM 同步回工作副本，再变换、再重渲染（保住未保存的文本编辑）
  var segsEl = existing.querySelector('#ttEdSegs');
  segsEl.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-act]');
    if (!btn) return;
    var row = btn.closest('.tt-seg');
    if (!row) return;
    ttEditSyncFromDom(wc);
    var i = parseInt(row.getAttribute('data-i'), 10);
    var act = btn.getAttribute('data-act');
    if (act === 'thisweek' && wc.meetings[i]) {
      wc.meetings[i].ws = wc.meetings[i].we = ttState.week;
    } else if (act === 'dup' && wc.meetings[i]) {
      wc.meetings.splice(i + 1, 0, JSON.parse(JSON.stringify(wc.meetings[i])));
    } else if (act === 'del') {
      wc.meetings.splice(i, 1);
    }
    ttEditRenderSegs(wc);
  });
  existing.querySelector('#ttEdAddSeg').addEventListener('click', function () {
    ttEditSyncFromDom(wc);
    wc.meetings.push({ ws: 1, we: Math.max(ttState.maxWeek, 16), parity: 0, day: 1, ps: 1, pe: 1, room: '' });
    ttEditRenderSegs(wc);
  });

  // 课程代码变化 → 重解析链接状态（含位置选择控件）
  var codeEl = existing.querySelector('#ttEdCode');
  function refreshCodeLink() { ttEditRenderLink(wc); }
  codeEl.addEventListener('input', refreshCodeLink);
  codeEl.addEventListener('change', refreshCodeLink);

  // 从本周移除：工作副本内拆段，行上可见，保存才落库
  var stripBtn = existing.querySelector('#ttEdStrip');
  if (stripBtn) {
    stripBtn.addEventListener('click', function () {
      ttEditSyncFromDom(wc);
      ttStripCurrentWeek(wc);
      ttEditRenderSegs(wc);
      stripBtn.style.display = ttMeetsWeek(wc) ? '' : 'none';
    });
    stripBtn.style.display = ttMeetsWeek(wc) ? '' : 'none';
  }

  // 删除课程（两步确认）
  var delBtn = existing.querySelector('#ttEdDel');
  if (delBtn) {
    delBtn.addEventListener('click', function () {
      if (delBtn.classList.contains('armed')) { ttEditDelete(wc); return; }
      delBtn.classList.add('armed');
      delBtn.textContent = '确认删除？';
      setTimeout(function () {
        if (delBtn.isConnected) { delBtn.classList.remove('armed'); delBtn.textContent = '删除课程'; }
      }, 3000);
    });
  }

  existing.querySelector('#ttEdSave').addEventListener('click', function () { ttEditSave(wc, isNew); });

  ttEditRenderSegs(wc);
  ttEditRenderLink(wc);
  lockScroll();
}

// 从弹层 DOM 收集工作副本（文本框 + 每行时间段）；结构操作与保存前都会调用
function ttEditSyncFromDom(wc) {
  var nameEl = document.getElementById('ttEdName');
  var tEl = document.getElementById('ttEdTeachers');
  var cEl = document.getElementById('ttEdCode');
  if (nameEl) wc.name = nameEl.value.trim();
  if (tEl) wc.teachers = tEl.value.split(/[;；,，、]/).map(function (s) { return s.trim(); }).filter(Boolean);
  if (cEl) {
    var enteredCode = cEl.value.trim().toUpperCase();
    var savedPlaceholder = (cEl.dataset && cEl.dataset.placeholderCode || '').trim().toUpperCase();
    wc.code = enteredCode || savedPlaceholder;
  }
  var segsEl = document.getElementById('ttEdSegs');
  var out = [];
  if (segsEl) {
    segsEl.querySelectorAll('.tt-seg').forEach(function (row) {
      var gv = function (f) { var el = row.querySelector('[data-f="' + f + '"]'); return el ? el.value : ''; };
      var ps = parseInt(gv('ps'), 10) || 1;
      var pe = parseInt(gv('pe'), 10) || ps;
      var ws = parseInt(gv('ws'), 10) || 1;
      var we = parseInt(gv('we'), 10) || ws;
      if (pe < ps) { var t = ps; ps = pe; pe = t; }
      if (we < ws) { var t2 = ws; ws = we; we = t2; }
      out.push({
        ws: Math.max(1, Math.min(60, ws)), we: Math.max(ws, Math.min(60, we)),
        parity: parseInt(gv('parity'), 10) || 0,
        day: parseInt(gv('day'), 10) || 1,
        ps: Math.max(1, Math.min(12, ps)), pe: Math.max(ps, Math.min(12, pe)),
        room: String(gv('room')).trim().slice(0, 40)
      });
    });
  }
  wc.meetings = out;
}

function ttEditRenderSegs(wc) {
  var segsEl = document.getElementById('ttEdSegs');
  if (!segsEl) return;
  if (!wc.meetings.length) {
    segsEl.innerHTML = '<div class="tt-seg-empty">暂无上课时间——这门课将只出现在课程列表里（可添加时间段或直接保存）</div>';
    return;
  }
  segsEl.innerHTML = wc.meetings.map(function (mt, i) {
    var dayOpts = '', psOpts = '', peOpts = '';
    for (var d = 1; d <= 7; d++) {
      dayOpts += '<option value="' + d + '"' + (mt.day === d ? ' selected' : '') + '>周' + TT_DAY_NAMES[d - 1].slice(1) + '</option>';
    }
    for (var p = 1; p <= 12; p++) {
      psOpts += '<option value="' + p + '"' + (mt.ps === p ? ' selected' : '') + '>' + p + '</option>';
      peOpts += '<option value="' + p + '"' + (mt.pe === p ? ' selected' : '') + '>' + p + '</option>';
    }
    return '<div class="tt-seg" data-i="' + i + '">' +
      '<select class="tt-sel" data-f="day">' + dayOpts + '</select>' +
      '<span class="tt-seg-l">第</span>' +
      '<select class="tt-sel tt-sel-n" data-f="ps">' + psOpts + '</select>' +
      '<span class="tt-seg-l">–</span>' +
      '<select class="tt-sel tt-sel-n" data-f="pe">' + peOpts + '</select>' +
      '<span class="tt-seg-l">节</span>' +
      '<input class="tt-num" data-f="ws" type="number" min="1" max="60" value="' + mt.ws + '">' +
      '<span class="tt-seg-l">–</span>' +
      '<input class="tt-num" data-f="we" type="number" min="1" max="60" value="' + mt.we + '">' +
      '<span class="tt-seg-l">周</span>' +
      '<select class="tt-sel" data-f="parity">' +
        '<option value="0"' + (!mt.parity ? ' selected' : '') + '>全部周</option>' +
        '<option value="1"' + (mt.parity === 1 ? ' selected' : '') + '>单周</option>' +
        '<option value="2"' + (mt.parity === 2 ? ' selected' : '') + '>双周</option>' +
      '</select>' +
      '<input class="tt-room" data-f="room" maxlength="40" placeholder="教室" value="' + esc(mt.room || '') + '">' +
      '<button type="button" class="tt-chip" data-act="thisweek" title="把这段的周次设为仅当前周">仅本周</button>' +
      '<button type="button" class="tt-ico" data-act="dup" title="复制此段">⧉</button>' +
      '<button type="button" class="tt-ico" data-act="del" title="删除此段">✕</button>' +
    '</div>';
  }).join('');
}

// 链接状态 + 未建课的位置选择（复用导入确认弹窗的控件与辖区直建/送审逻辑）
function ttEditRenderLink(wc) {
  var el = document.getElementById('ttEdLink');
  if (!el) return;
  var codeEl = document.getElementById('ttEdCode');
  var nameEl = document.getElementById('ttEdName');
  var rawCode = codeEl
    ? (codeEl.value.trim() || (codeEl.dataset && codeEl.dataset.placeholderCode || '').trim())
    : wc.code;
  var code = ttRequestCode(rawCode);
  var name = nameEl ? nameEl.value.trim() : wc.name;
  var requestState = code ? ttRequestState(code) : null;
  var rejectionEl = document.getElementById('ttEdRejection');
  var showRejection = function () {
    if (!rejectionEl || !requestState || requestState.status !== 'rejected' || !code || !ttOwnerHasDirectory()) return;
    rejectionEl.innerHTML = '<span class="tt-code-note-mark">!</span><div>' +
      '<strong>上次申请已被驳回，请先查看原因</strong>' +
      '<p><b>课程：</b>「' + esc(name || code) + '」</p>' +
      '<p><b>驳回原因：</b>' + esc(ttRequestReviewReason(requestState)) + '</p>' +
      '<p>请重新选择课程位置并保存，提交新的申请。</p>' +
      '</div>';
    rejectionEl.style.display = '';
  };
  var hideRejection = function () {
    if (!rejectionEl) return;
    rejectionEl.style.display = 'none';
    rejectionEl.innerHTML = '';
  };
  showRejection();
  if (!ttTreeReady()) {
    el.innerHTML = '<span class="tt-edit-hint">课程目录加载中…</span>';
    return;
  }
  // 硕博 / noLink 格式：不链接目录、不提供建课入口；代码照常随课程保存
  if (!ttLinksEnabled()) {
    hideRejection();
    el.innerHTML = ttState.data && ttState.data.noLink
      ? '<span class="tt-edit-hint">此课表仅作课程表使用，暂不关联资料目录；课程代码照常保存</span>'
      : '<span class="tt-edit-hint">硕、博板块正在筹备中：课程代码会保存，板块上线后自动链接目录</span>';
    return;
  }
  if (!code) {
    hideRejection();
    el.innerHTML = '<span class="tt-edit-hint">未填课程代码：保存后不会提供课程跳转；补填代码并保存即可恢复</span>';
    return;
  }
  var path = ttFindPathByCode(code, name);
  if (path) {
    hideRejection();
    el.innerHTML = '<span class="tt-ok-tag">✓ 已有资料目录</span>';
    return;
  }
  if (requestState && requestState.status === 'resolved') {
    hideRejection();
    el.innerHTML = '<span class="tt-ok-tag">✓ 课程目录已建立，正在同步</span>';
    return;
  }
  if (requestState && requestState.status === 'pending') {
    hideRejection();
    el.innerHTML = '<span class="tt-edit-hint">该代码的新课程申请审核中，批准后自动可跳转</span>';
    return;
  }
  if (ttIsGraduateDirectoryOwner()) {
    hideRejection();
    if (/^BNUX[0-9A-F]{32}$/i.test(code)) {
      el.innerHTML = '<span class="tt-edit-hint">课程目录尚未建立，请填写真实课程代码。</span>';
      return;
    }
    var course = { code: code, name: name };
    var match = ttPlaceholderForCourse(course);
    el.innerHTML = match
      ? '<span class="tt-edit-hint">发现同学院同名无码课程</span><button type="button" class="tt-btn is-ghost">确认关联并补码</button>'
      : '<span class="tt-edit-hint">目录未建立</span><button type="button" class="tt-btn is-ghost">一键去新建课程</button>';
    el.querySelector('button').onclick = function () {
      if (match) ttShowAdoptPlaceholderModal(course, match, function () { ttEditRenderLink(wc); });
      else { ttCloseModal(); ttOpenNewCourse(course); }
    };
    return;
  }
  if (!ttOwnerHasDirectory()) {
    hideRejection();
    el.innerHTML = '<span class="tt-edit-hint">课程目录尚未建立，可在资料广场查找或创建课程。</span>';
    return;
  }
  var isGen = /^GEN/i.test(code);
  var rejectedHint = requestState && requestState.status === 'rejected'
    ? '<span class="tt-edit-hint tt-rejected-hint">请重新选择位置并保存：</span>'
    : '';
  el.innerHTML =
    rejectedHint +
    (rejectedHint ? '' : '<span class="tt-edit-hint">目录未建立' +
      (isGen ? '（GEN 开头归通识课）' : '（归专业课，或在「学院」一栏选「通识课」；均需再选具体层级）') +
      '。选择位置后，保存时将自动提交新课程申请，管理员批准前点击不跳转；也可留空跳过：</span>') +
    '<span class="loc">' + ttLocationControls({ code: code, name: name }) + '</span>';
  ttBindLocationControls(el);
  ttRestoreLocationControls(el, code);
}

// 从链接区读位置选择 → 建课申请 body；未选则返回 null（跳过申请）
function ttCollectRequestFromModal(code, name) {
  var gen = document.querySelector('#ttEdLink select[data-role="gen"]');
  if (gen && gen.value) {
    return { course_type: 'general', course_name: name, course_code: code, general_category_id: parseInt(gen.value, 10) };
  }
  var col = document.querySelector('#ttEdLink select[data-role="college"]');
  var pick = ttLocPicks[code];
  if (col && col.value && pick && pick.catId) {
    if (col.value === 'gen') {
      // 非 GEN 但属公共选修课：按通识课申请，归入通识树内选中的分类
      return { course_type: 'general', course_name: name, course_code: code, general_category_id: pick.catId };
    }
    return { course_type: 'major', course_name: name, course_code: code, college_id: parseInt(col.value, 10), target_category_id: pick.catId };
  }
  return null;
}

function ttMeetsWeek(wc) {
  var w = ttState.week;
  return (wc.meetings || []).some(function (mt) { return ttMeetingInWeek(mt, w); });
}

// 单周调课（APK「删除本周」）：把当前周从所有命中时间段中摘除，必要时拆段。
// 拆出的两段完整继承单双周/教室/星期/节次；段删空则移除该段。
function ttStripCurrentWeek(wc) {
  var w = ttState.week;
  var out = [];
  wc.meetings.forEach(function (mt) {
    if (!ttMeetingInWeek(mt, w)) { out.push(mt); return; }
    if (mt.ws === mt.we) return; // 整段就这一周 → 移除该段
    if (w === mt.ws) { out.push(Object.assign({}, mt, { ws: mt.ws + 1 })); return; }
    if (w === mt.we) { out.push(Object.assign({}, mt, { we: mt.we - 1 })); return; }
    out.push(Object.assign({}, mt, { we: w - 1 }));
    out.push(Object.assign({}, mt, { ws: w + 1 }));
  });
  wc.meetings = out;
}

function ttEditSave(wc, isNew, skipStatusRefresh) {
  if (!ttOwnsState()) return;
  var generation = ttSyncGeneration;
  ttEditSyncFromDom(wc);
  if (!wc.name) {
    ttToast('请先填写课程名称');
    var nEl = document.getElementById('ttEdName');
    if (nEl) nEl.focus();
    return;
  }
  // 编辑器保存前复核旧驳回状态，避免管理员刚建课而本页尚未轮询到时再次提交申请。
  if (!skipStatusRefresh && ttLinksEnabled() && ttRequestState(wc.code) &&
      ttRequestState(wc.code).status === 'rejected') {
    ttRefreshRequestStatuses(true).then(function (ok) {
      if (generation !== ttSyncGeneration || !ttOwnsState()) return;
      if (ok) ttEditSave(wc, isNew, true);
      else ttToast('课程状态暂时无法确认，请稍后重试');
    });
    return;
  }
  var data = ttState.data;
  if (!data) {
    data = ttState.data = { meta: {}, courses: [], pendingCodes: {}, start: ttGuessSemesterStart(''), importedAt: 0 };
  }
  ttEnsureIds();
  var idx = data.courses.findIndex(function (c) { return c.id === wc.id; });
  var oldCode = idx >= 0 ? (data.courses[idx].code || '') : '';
  wc.color = wc.color || null;
  if (idx >= 0) data.courses[idx] = wc;
  else data.courses.push(wc);
  // 旧代码不再被任何课程使用时，清理其申请中标记
  if (oldCode && oldCode !== wc.code && !data.courses.some(function (c) { return c.code === oldCode; })) {
    delete data.pendingCodes[oldCode];
  }
  // 建课申请要在关弹层前收集（位置选择控件在弹层 DOM 里）
  var code = wc.code;
  var requestState = ttRequestState(code);
  var needsRequest = code && ttLinksEnabled() && ttTreeReady() &&
    !(requestState && (requestState.status === 'pending' || requestState.status === 'resolved')) &&
    !ttFindPathByCode(code, wc.name);
  var body = needsRequest ? ttCollectRequestFromModal(code, wc.name) : null;
  data.importedAt = Date.now();
  ttResetCourseCounts();
  ttComputeWeek();
  ttSaveStore(data);
  ttCloseModal();
  ttRenderAll();
  ttLoadCourseCounts();
  ttSyncUpload();
  ttResolveCourseLinks();
  ttRepaintCurrent();

  if (!body) {
    ttToast('已保存「' + wc.name + '」');
    return;
  }
  var submitRequest = function () {
    if (generation !== ttSyncGeneration || !ttOwnsState() || ttState.data !== data) return Promise.resolve();
    return api('/api/courses/request/', { method: 'POST', body: body }).then(function (res) {
      if (generation !== ttSyncGeneration || !ttOwnsState() || ttState.data !== data) return;
      var requestKey = ttRequestCode(code);
      if (res && (res.auto_approved || res.merged)) {
        delete ttState.requestStatuses[requestKey];
        ttSaveRequestState(data, code, null);
        ttSaveStore(data);
        if (typeof clearApiCache === 'function') clearApiCache('/api/courses/tree/');
        Promise.resolve(loadCourseTree()).then(function () {
          ttResolveCourseLinks();
          ttRepaintCurrent();
        }).catch(function () {});
        ttToast('已保存「' + wc.name + '」' +
          (res.merged ? '，已与同名课程合并显示' : '，并在辖区内直接建课'));
      } else {
        var pendingState = { status: 'pending', id: res && res.id, payload: body };
        ttState.requestStatuses[requestKey] = pendingState;
        ttSaveRequestState(data, code, pendingState);
        ttSaveStore(data);
        ttResolveCourseLinks();
        ttRepaintCurrent();
        ttToast('已保存「' + wc.name + '」，建课申请已送审');
      }
    }).catch(function (err) {
      if (generation !== ttSyncGeneration || !ttOwnsState() || ttState.data !== data) return;
      var message = err && err.message || '';
      if (err && (err.status === 409 || message.indexOf('已有申请') >= 0)) {
        ttRefreshRequestStatuses(true);
        ttToast('该课程已有申请正在审核，请等待审核结果');
      } else if (message.indexOf('已在') >= 0) {
        delete ttState.requestStatuses[ttRequestCode(code)];
        ttSaveRequestState(data, code, null);
        if (typeof clearApiCache === 'function') clearApiCache('/api/courses/tree/');
        Promise.resolve(loadCourseTree()).then(function () {
          ttResolveCourseLinks();
          ttRepaintCurrent();
        }).catch(function () {});
        ttToast('已保存「' + wc.name + '」，目录已存在');
      } else {
        ttToast('课程已保存，但建课申请失败：' + (err && err.message || '请稍后重试'));
      }
    });
  };
  if (requestState && requestState.status === 'rejected') {
    ttShowReapplyConfirm(requestState, body, submitRequest, {
      note: '将按你刚刚选择的位置重新提交；原随附资料不会随此次申请再次提交。'
    });
    return;
  }
  submitRequest();
}

function ttEditDelete(wc) {
  var data = ttState.data;
  if (!data) return;
  data.courses = data.courses.filter(function (c) { return c.id !== wc.id; });
  if (wc.code && !data.courses.some(function (c) { return c.code === wc.code; })) {
    delete data.pendingCodes[wc.code];
  }
  data.importedAt = Date.now();
  ttComputeWeek();
  ttSaveStore(data);
  ttCloseModal();
  ttRenderAll();
  ttSyncUpload();
  ttToast('已删除「' + wc.name + '」');
}

// ── 周次计算 ──
function ttComputeWeek() {
  var data = ttState.data;
  if (!data) return;
  if (!data.start) data.start = ttGuessSemesterStart(data.meta && data.meta.semester);
  ttState.start = data.start;
  var maxM = 1;
  data.courses.forEach(function (c) {
    c.meetings.forEach(function (mt) { if (mt.we > maxM) maxM = mt.we; });
  });
  ttState.maxWeek = Math.max(maxM, 16);
  var diff = Math.floor((ttMondayOf(new Date()) - ttParseDate(ttState.start)) / (7 * 86400000)) + 1;
  ttState.week = Math.min(Math.max(diff, 1), ttState.maxWeek);
}

function ttMeetingInWeek(mt, week) {
  if (week < mt.ws || week > mt.we) return false;
  if (mt.parity === 1 && week % 2 === 0) return false;
  if (mt.parity === 2 && week % 2 === 1) return false;
  return true;
}

// ── 主网格渲染 ──
// 第一周日期统一入口：任意日期归一到该周周一（避免表头日期与星期错位）。
// 周条输入框（桌面）与管理菜单日期行（移动端）共用；返回 true 表示已变更。
// 日期也是课表内容的一部分，必须 bump 版本，否则云端会按旧 importedAt 拒绝并回滚本次选择。
function ttApplyStartDate(raw) {
  if (!raw || !ttState.data) return false;
  var picked = ttParseDate(raw);
  if (isNaN(picked.getTime())) return false;
  var next = ttFmtDateInput(ttMondayOf(picked));
  if (ttState.data.start === next) { ttState.start = next; return false; }
  ttState.start = next;
  ttState.data.start = next;
  ttState.data.importedAt = Date.now();
  // 多学期槽的活动表也要同步更新，否则切换课表后会恢复旧的第一周日期。
  ttPersistActiveIntoSlots();
  ttComputeWeek();
  ttSaveStore(ttState.data);
  ttSyncUpload();
  return true;
}

function ttRenderGrid(body, animate) {
  ttResolveCourseLinks();
  ttUpdateSummary();
  var data = ttState.data;
  var meta = data.meta || {};
  var sub = ttScopedElement('ttSubTitle');
  if (sub) {
    sub.textContent = meta.semester || '';
    sub.style.display = meta.semester ? '' : 'none';
  }

  var startControl = ttState.viewerMode
    ? '<span class="tt-start-readonly">学期起点 ' + esc(ttState.start || '未设置') + '</span>'
    : '<label class="tt-start-edit">学期起点 <input type="date" id="ttStartDate" value="' + esc(ttState.start) + '" /></label>';
  body.innerHTML =
    '<div class="tt-weekbar">' +
      '<div class="tt-weeknav tt-weeknav-bar">' +
        '<button type="button" class="tt-wbtn" data-w="prev" aria-label="上一周">‹</button>' +
        '<span class="tt-week-label"></span>' +
        '<button type="button" class="tt-wbtn" data-w="next" aria-label="下一周">›</button>' +
        '<button type="button" class="tt-now-btn" data-w="now">回到本周</button>' +
      '</div>' +
      startControl +
    '</div>' +
    '<div class="tt-scroll"><div class="tt-grid" id="ttGrid"></div></div>' +
    '<div class="tt-foot" id="ttFoot"></div>';

  body.querySelectorAll('[data-w]').forEach(function (b) {
    b.addEventListener('click', function () {
      var w = b.getAttribute('data-w');
      if (w === 'prev') ttStepWeek(-1);
      else if (w === 'next') ttStepWeek(1);
      else { ttComputeWeek(); ttRenderGrid(body); }
    });
  });
  var startDate = body.querySelector('#ttStartDate');
  if (startDate) startDate.addEventListener('change', function (e) {
    var changed = ttApplyStartDate(e.target.value);
    e.target.value = ttState.start || e.target.value;
    if (changed) ttRenderGrid(body);
  });

  // 主课表把同一个日期控件移到视图行；内嵌管理员视图继续使用自己的周条。
  var mainShell = body.closest('#ttShell');
  var topNav = mainShell && mainShell.querySelector('.tt-weeknav-top');
  var start = body.querySelector('.tt-start-edit, .tt-start-readonly');
  if (topNav && start) {
    var previous = topNav.parentNode.querySelector('.tt-start-edit, .tt-start-readonly');
    if (previous) previous.remove();
    topNav.parentNode.insertBefore(start, topNav);
  }

  ttPaintGrid(animate);
}

function ttStepWeek(d) {
  var next = ttState.week + d;
  if (next < 1 || next > ttState.maxWeek) return;
  ttState.week = next;
  ttPaintGrid();
}

// 课程树异步就绪后重绘当前视图（链接状态可能已变化）
function ttRepaintCurrent(animate) {
  if (!ttState.data) return;
  ttResolveCourseLinks();
  ttUpdateSummary();
  if (ttState.view === 'classrooms') { ttRenderAll({ animate: false }); return; }
  var shouldAnimate = animate === true;
  if (ttState.view === 'list') {
    var body = ttScopedElement('ttBody');
    if (body && ttScopedElement('ttList')) ttRenderList(body, shouldAnimate);
  } else if (ttScopedElement('ttGrid')) {
    ttPaintGrid(shouldAnimate);
  }
}

// 资料丰度档位：null/未知 → 标准；0 → 无资料；1-9 → 有资料；10+ → 资料丰富
function ttRichClass(fileCount) {
  if (fileCount === null || fileCount === undefined) return '';
  if (fileCount <= 0) return ' tt-rich-0';
  if (fileCount >= 10) return ' tt-rich-2';
  return '';
}

// 底部图例：样本色相注入当前方案的暖/冷组首色（.tt-legend 用 --lgw/--lgc 取用）
function ttLegendHtml() {
  var s = ttCurScheme();
  return '<span class="tt-legend" style="--lgw:' + s.w[0] + ';--lgc:' + s.c[0] + '">' +
    '<i class="lg2"></i> 资料丰富 <i class="lg1"></i> 有资料 <i class="lg0"></i> 暂无资料</span>';
}

function ttPaintGrid(animate) {
  var grid = ttScopedElement('ttGrid');
  var week = ttState.week;
  if (!grid) return;

  ttResolveCourseLinks();

  // 当前周没有周末课 → 收掉周六/周日空列（避免整学期某个周末课把本周工作日压窄）
  var hasWeekend = ttState.data.courses.some(function (c) {
    return c.meetings.some(function (mt) { return mt.day >= 6 && ttMeetingInWeek(mt, week); });
  });
  grid.classList.toggle('tt-w5', !hasWeekend);
  var dayCount = hasWeekend ? 7 : 5;

  var startMonday = ttParseDate(ttState.start);
  var todayMonday = ttMondayOf(new Date());
  var isCurrentWeek = todayMonday.getTime() === startMonday.getTime() + (week - 1) * 7 * 86400000;
  var todayWd = (new Date().getDay() === 0 ? 7 : new Date().getDay());

  var html = '';

  // 角格：周次大数码（签名元素）
  html += '<div class="tt-corner"><b>' + week + '</b><span>周</span></div>';

  // 星期表头
  for (var d = 1; d <= dayCount; d++) {
    var dayDate = new Date(startMonday.getTime() + (week - 1) * 7 * 86400000 + (d - 1) * 86400000);
    var isToday = isCurrentWeek && todayWd === d;
    html += '<div class="tt-day' + (isToday ? ' is-today' : '') + '">' +
      '<span class="d">' + TT_DAY_NAMES[d - 1] + '</span>' +
      '<span class="dt">' + ttFmtDate(dayDate) + '</span>' +
      '<span class="dj">今</span>' +
    '</div>';
  }

  // 列底纸面与今日标记独立于课程块，让空白时段也保持网格层次。
  for (var col = 1; col <= dayCount; col++) {
    html += '<div class="tt-column' + (isCurrentWeek && todayWd === col ? ' is-today' : '') +
      '" aria-hidden="true" style="grid-column:' + (col + 1) + ';grid-row:2 / span 12"></div>';
  }

  // 时间轴
  for (var p = 1; p <= 12; p++) {
    var rowNo = TT_ROW_OF_PERIOD[p - 1];
    html += '<div class="tt-time" style="grid-row:' + rowNo + ';grid-column:1">' +
      '<b>' + p + '</b><span>' + TT_PERIODS[p - 1][0] + '<br>' + TT_PERIODS[p - 1][1] + '</span></div>';
  }

  // 编辑模式：为每个格子铺一层「＋」空位（先渲染，课程卡自然叠在其上）
  if (ttState.editing) {
    for (var sd = 1; sd <= dayCount; sd++) {
      for (var sp = 1; sp <= 12; sp++) {
        html += '<div class="tt-slot" data-day="' + sd + '" data-ps="' + sp + '"' +
          ' style="grid-column:' + (sd + 1) + ';grid-row:' + TT_ROW_OF_PERIOD[sp - 1] + '"' +
          ' title="在 ' + TT_DAY_NAMES[sd - 1] + '第' + sp + '节添加课程"><span>＋</span></div>';
      }
    }
  }

  // 收集本周课程 → 按 星期+起始节 分组（同格多课堆叠）
  var groups = {};
  var weekCourseCount = 0;
  var weekPeriodCount = 0;
  ttState.data.courses.forEach(function (c, courseIndex) {
    var hit = false;
    c.meetings.forEach(function (mt, meetingIndex) {
      if (!ttMeetingInWeek(mt, week)) return;
      hit = true;
      var key = mt.day + '-' + mt.ps;
      if (!groups[key]) groups[key] = { day: mt.day, ps: mt.ps, pe: mt.pe, items: [] };
      groups[key].pe = Math.max(groups[key].pe, mt.pe);
      groups[key].items.push({
        name: c.name, teachers: c.teachers, room: mt.room, roomsFull: mt.roomsFull || '',
        code: c.code, cid: c.id, color: c.color, courseIndex: courseIndex, meetingIndex: meetingIndex
      });
    });
    if (hit) weekCourseCount++;
  });

  Object.keys(groups).sort(function (a, b) {
    var ga = groups[a], gb = groups[b];
    return (ga.day - gb.day) || (ga.ps - gb.ps);
  }).forEach(function (key) {
    var g = groups[key];
    // 网格行号与节号不同轴：午休/傍晚两条分隔带各占一行（节4→行5、节5→行7；
    // 节8→行10、节9→行12），卡片跨度必须按行号映射差计算，否则跨午休/傍晚的课
    // （如 1-7 节）会少画最后一节
    var span = TT_ROW_OF_PERIOD[g.pe - 1] - TT_ROW_OF_PERIOD[g.ps - 1] + 1;
    var periods = g.pe - g.ps + 1;
    var rowStart = TT_ROW_OF_PERIOD[g.ps - 1];
    var isTodayCol = isCurrentWeek && todayWd === g.day;
    var cell = '<div class="tt-cell' + (isTodayCol ? ' is-today-col' : '') + '" style="grid-column:' + (g.day + 1) + ';grid-row:' + rowStart + ' / span ' + span + '">';
    g.items.forEach(function (it) {
      var tone = ttToneOf(it);
      var link = it.code ? ttState.links[it.code] : null;
      var linkClass = link && link.state === 'linked' ? ' is-link' : '';
      var pendClass = link && link.state === 'pending' ? ' is-pending' : '';
      var rejectClass = link && link.state === 'rejected' ? ' is-rejected' : '';
      var detailCard = ttIsUnlinkedSchedule() && !ttState.editing;
      var detailClass = detailCard ? ' is-detail' : '';
      // 未建课/审核中必然无资料 → 同「暂无资料」灰系；硕博/noLink 课表无目录体系，保持中性色调
      var rich = !ttLinksEnabled() ? '' :
        (link && link.state === 'linked' ? ttRichClass(link.fileCount) : ' tt-rich-0');
      // 多教室任选段悬停给完整名单（学生想去哪个去哪个），行内保持摘要
      var tipRoom = it.roomsFull || it.room;
      var tip = it.name + (tipRoom ? ' · ' + tipRoom : '') + (it.teachers.length ? ' · ' + it.teachers.join('、') : '') +
        ' · 第' + ttState.week + '周';
      if (ttState.editing) tip += ' · 编辑模式：点击修改';
      else if (ttIsUnlinkedSchedule()) tip += ' · 点击查看课程详情';
      else if (link && link.state === 'linked') tip += ' · 点击查看课程资料';
      else if (link && link.state === 'pending') tip += ' · 新课程申请审核中，批准后可跳转';
      else if (link && link.state === 'rejected') tip += ' · 上次建课申请已驳回：' +
        (link.reviewNotes || '未填写') + '，点击“重新申请”';
      var cardStatus = link && link.state === 'rejected'
        ? (ttState.viewerMode || ttState.editing
          ? '<span class="tt-card-status tt-card-status-rejected">驳回</span>'
          : '<button type="button" class="tt-card-status tt-card-status-rejected" data-tt-action="reapply" data-code="' + esc(it.code || '') + '">重新申请</button>')
        : '';
      cell += '<div class="tt-card ttp' + tone + rich + linkClass + pendClass + rejectClass + detailClass + '" data-code="' + esc(it.code || '') + '"' +
        ' data-cid="' + esc(it.cid || '') + '"' +
        ' data-course-index="' + it.courseIndex + '" data-meeting-index="' + it.meetingIndex + '"' +
        ' data-name="' + esc(it.name || '') + '"' +
        (detailCard ? ' role="button" tabindex="0" aria-label="查看' + esc(it.name || '课程') + '的课程详情"' : '') +
        ' data-tip="' + esc(tip) + '" title="' + esc(tip) + '">' +
        '<div class="tt-card-name">' + esc(it.name) + '</div>' +
        '<div class="tt-card-meta">' +
          (it.room ? '<span class="r">' + esc(it.room) + '</span>' : '') +
          (it.teachers.length ? '<span class="t">' + esc(it.teachers.join('、')) + '</span>' : '') +
        '</div>' +
        cardStatus +
      '</div>';
      weekPeriodCount += periods;
    });
    cell += '</div>';
    html += cell;
  });

  grid.innerHTML = html;

  // 网格点击（事件委托）：普通模式=跳转/状态提示；编辑模式=编辑课程/空位新建
  grid.onclick = function (e) {
    var action = e.target.closest('[data-tt-action="adopt"], [data-tt-action="newcourse"]');
    if (action) {
      e.preventDefault();
      e.stopPropagation();
      ttOpenCourse(action.getAttribute('data-code'));
      return;
    }
    var reapply = e.target.closest('[data-tt-action="reapply"]');
    if (reapply) {
      e.preventDefault();
      e.stopPropagation();
      ttReapplyCourse(reapply.getAttribute('data-code'), reapply);
      return;
    }
    if (ttState.editing) {
      var ecard = e.target.closest('.tt-card');
      if (ecard) {
        var ecid = ecard.getAttribute('data-cid');
        if (ecid) ttOpenCourseEditor(ecid);
        return;
      }
      var slot = e.target.closest('.tt-slot');
      if (slot) {
        ttOpenCourseEditor(null, {
          day: parseInt(slot.getAttribute('data-day'), 10) || 1,
          ps: parseInt(slot.getAttribute('data-ps'), 10) || 1
        });
      }
      return;
    }
    var card = e.target.closest('.tt-card');
    if (!card) return;
    if (ttIsUnlinkedSchedule()) {
      ttOpenUnlinkedTarget(card);
      return;
    }
    var code = card.getAttribute('data-code');
    if (code) ttOpenCourse(code);
  };
  grid.onkeydown = function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var card = e.target.closest('.tt-card');
    if (!card || !ttIsUnlinkedSchedule() || ttState.editing) return;
    e.preventDefault();
    ttOpenUnlinkedTarget(card);
  };

  // 周标签 + 统计 + 图例（桌面周条 / 移动端顶栏镜像两份，一并刷新）
  ttScopedAll('.tt-week-label').forEach(function (el) { el.textContent = '第 ' + week + ' 周'; });
  ttScopedAll('[data-w="prev"]').forEach(function (el) { el.disabled = week <= 1; });
  ttScopedAll('[data-w="next"]').forEach(function (el) { el.disabled = week >= ttState.maxWeek; });
  var foot = ttScopedElement('ttFoot');
  if (foot) {
    var noTime = ttState.data.courses.filter(function (c) { return !c.meetings.length; }).length;
    // 硕博/noLink 课表无资料丰度维度，图例一并隐藏
    foot.innerHTML = '<span>本周 ' + weekCourseCount + ' 门课 · ' + weekPeriodCount + ' 节</span>' +
      (noTime ? '<span class="tt-foot-hint">' + noTime + ' 门自学/补修课程无排课，只在课程列表显示</span>' : '') +
      (ttLinksEnabled() ? ttLegendHtml() : '');
  }

  // 首次渲染/用户主动切换时才播放；后台数量、申请状态和云端同步静默更新。
  if (animate === false) {
    grid.classList.remove('swap');
    return;
  }
  grid.classList.remove('swap');
  void grid.offsetWidth;
  grid.classList.add('swap');
}

// ── 列表视图：整学期课程一览（网格的姊妹视图：网格扫一眼，列表查细节） ──
// 单段排课时间：周三[5-7]节 1-16周(单) · 教室
function ttFmtMeeting(mt) {
  var wk = mt.ws === mt.we ? String(mt.ws) + '周'
    : mt.ws + '-' + mt.we + '周' + (mt.parity === 1 ? '(单)' : mt.parity === 2 ? '(双)' : '');
  var sec = mt.ps === mt.pe ? String(mt.ps) : mt.ps + '-' + mt.pe;
  // 多教室任选段显示完整名单（roomsFull），行内紧凑安排（ttCompactSched）仍用摘要
  return TT_DAY_NAMES[mt.day - 1] + '[' + sec + ']节 ' + wk + (mt.room ? ' · ' + (mt.roomsFull || mt.room) : '');
}

// 课程列表辅助行的紧凑安排：去重到「周X 节次 + 教室」，仅周次细节留在悬停提示里
function ttCompactSched(c) {
  var parts = [];
  (c.meetings || []).forEach(function (mt) {
    parts.push({ day: mt.day, ps: mt.ps, pe: mt.pe, rooms: mt.room ? [mt.room] : [] });
  });
  parts.sort(function (a, b) { return (a.day - b.day) || (a.ps - b.ps); });
  // 段已按星期/节次有序，同段（同学期同时段多教室）必然相邻，收敛进同一间
  var out = [];
  parts.forEach(function (p) {
    var prev = out.length ? out[out.length - 1] : null;
    if (prev && prev.day === p.day && prev.ps === p.ps && prev.pe === p.pe) {
      p.rooms.forEach(function (r) { if (prev.rooms.indexOf(r) < 0) prev.rooms.push(r); });
      return;
    }
    out.push(p);
  });
  if (!out.length) return '';
  var texts = out.map(function (p) {
    var seg = TT_DAY_NAMES[p.day - 1] + ' ' + (p.ps === p.pe ? p.ps : p.ps + '-' + p.pe) + '节';
    if (p.rooms.length) seg += ' ' + ttCompactRooms(p.rooms);
    return seg;
  });
  if (texts.length > 3) texts = texts.slice(0, 3).concat(['等 ' + out.length + ' 段']);
  return texts.join(' · ');
}

// 资料状态签：与课表卡同一冷暖语言（无=冷、有=暖、丰富=更深）
function ttFileCountTag(n) {
  if (n >= 10) return '<span class="tt-tag tt-tag-warm2">' + n + ' 份资料 · 资料丰富</span>';
  if (n >= 1) return '<span class="tt-tag tt-tag-warm">' + n + ' 份资料</span>';
  return '<span class="tt-tag tt-tag-cold">暂无资料</span>';
}

function ttReapplyButton(code) {
  return '<button type="button" class="tt-reapply-btn" data-tt-action="reapply" data-code="' +
    esc(code) + '" title="按上次申请位置重新申请">重新申请</button>';
}

function ttRejectedStatusTag(link, code) {
  var reason = link && link.reviewNotes ? link.reviewNotes : '上次申请已驳回';
  return '<span class="tt-request-status" title="' + esc('驳回原因：' + reason) + '">' +
    '<span class="tt-tag tt-tag-rejected">申请已驳回</span>' +
    ((!ttState.editing && !ttState.viewerMode) ? ttReapplyButton(code) : '') +
    '</span>';
}

function ttStatusTag(link, code) {
  // 硕博课表 / noLink 格式：无目录体系，不渲染任何目录状态签，右上角留白
  if (!ttLinksEnabled()) return '';
  if (!code) return '<span class="tt-tag tt-tag-cold">待绑定代码</span>';
  if (!ttState.editing && !ttState.viewerMode && ttIsGraduateDirectoryOwner() && link &&
      link.state === 'missing' && !link.quick && !/^BNUX[0-9A-F]{32}$/i.test(code)) {
    return link.placeholder
      ? '<button type="button" class="tt-tag tt-tag-warm" data-tt-action="adopt" data-code="' + esc(code) + '">关联补码</button>'
      : '<span class="tt-tag tt-tag-cold">未建目录</span><button type="button" class="tt-tag tt-tag-warm" data-tt-action="newcourse" data-code="' + esc(code) + '">去建课</button>';
  }
  if (link && link.state === 'rejected') return ttRejectedStatusTag(link, code);
  // 轻量摘要已经足够显示数量；点击课程时才补完整目录路径。
  if (link && link.quick) {
    if (link.state === 'missing') return '<span class="tt-tag tt-tag-cold">未建目录</span>';
    if (link.state === 'pending') return '<span class="tt-tag tt-tag-cold">申请审核中</span>';
    return ttFileCountTag(link.fileCount);
  }
  if (!ttTreeReady()) {
    if (ttState._countError) {
      return '<button type="button" class="tt-tag tt-tag-cold tt-count-retry" title="重新加载资料数量">重试资料数</button>';
    }
    if (ttState._treeError) {
      return '<button type="button" class="tt-tag tt-tag-cold tt-tree-retry" title="重新加载课程目录">重试目录</button>';
    }
    return '<span class="tt-tag">目录加载中…</span>';
  }
  if (!link || link.state === 'missing') return '<span class="tt-tag tt-tag-cold">未建目录</span>';
  if (link.state === 'pending') return '<span class="tt-tag tt-tag-cold">申请审核中</span>';
  var n = link.fileCount;
  if (n === null || n === undefined) return '<span class="tt-tag">已有目录</span>';
  return ttFileCountTag(n);
}

function ttRenderList(body, animate) {
  var data = ttState.data;
  ttResolveCourseLinks();
  ttUpdateSummary();
  var sub = ttScopedElement('ttSubTitle');
  if (sub) {
    sub.textContent = (data.meta && data.meta.semester) || '';
    sub.style.display = sub.textContent ? '' : 'none';
  }

  // 按第一次上课时间（星期 → 节次）排序；未排课的自学/补修课程排在最后
  var rows = data.courses.map(function (c, courseIndex) {
    var first = null;
    c.meetings.forEach(function (mt) {
      if (!first || mt.day < first.day || (mt.day === first.day && mt.ps < first.ps)) first = mt;
    });
    return { c: c, first: first, courseIndex: courseIndex };
  }).sort(function (a, b) {
    var da = a.first ? a.first.day : 99, db = b.first ? b.first.day : 99;
    var pa = a.first ? a.first.ps : 99, pb = b.first ? b.first.ps : 99;
    return (da - db) || (pa - pb);
  });
  var noTimeCount = rows.filter(function (r) { return !r.c.meetings.length; }).length;

  var html = '<ul class="tt-list" id="ttList">';
  rows.forEach(function (r, idx) {
    var c = r.c;
    var tone = ttToneOf(c);
    var link = c.code ? ttState.links[c.code] : null;
    var linkClass = link && link.state === 'linked' ? ' is-link' : '';
    var pendClass = link && link.state === 'pending' ? ' is-pending' : '';
    var rejectClass = link && link.state === 'rejected' ? ' is-rejected' : '';
    var detailRow = ttIsUnlinkedSchedule() && !ttState.editing;
    var detailClass = detailRow ? ' is-detail' : '';
    // 硕博/noLink 课表无目录体系：资料丰度维度不存在，保持中性色调，不压「无资料」冷调
    var rich = !ttLinksEnabled() ? '' :
      (link && link.state === 'linked' ? ttRichClass(link.fileCount) : ' tt-rich-0');
    var sched = ttCompactSched(c);
    var tip = c.name + (sched ? ' · ' + c.meetings.map(ttFmtMeeting).join('；') : ' · 未排课');
    if (ttIsUnlinkedSchedule()) tip += ' · 点击查看课程详情';
    else if (link && link.state === 'linked') tip += ' · 点击查看课程资料';
    else if (link && link.state === 'pending') tip += ' · 新课程申请审核中，批准后可跳转';
    else if (link && link.state === 'rejected') tip += ' · 上次建课申请已驳回，点击“重新申请”';
    // 辅助行：任课/学分 + 上课安排（课程为主体，排课是它的属性之一）
    var meta = [];
    if (c.teachers.length) meta.push(esc(c.teachers.join('、')));
    if (c.credits) meta.push(c.credits + ' 学分');
    var metaHtml = meta.join(' · ');
    var auxHtml = '';
    if (metaHtml && sched) auxHtml = metaHtml + '<span class="tt-lsched">' + iconSvg('clock') + esc(sched) + '</span>';
    else if (metaHtml) auxHtml = metaHtml;
    else if (sched) auxHtml = '<span class="tt-lsched">' + iconSvg('clock') + esc(sched) + '</span>';
    else if (!c.meetings.length) auxHtml = '自学 / 补修 · 无排课';
    var requestNoteHtml = link && link.state === 'rejected'
      ? '<span class="tt-request-note">驳回原因：' + esc(link.reviewNotes || '未填写') + '</span>' : '';
    if (requestNoteHtml) {
      auxHtml = requestNoteHtml + (auxHtml ? '<span class="tt-request-extra">' + auxHtml + '</span>' : '');
    }
    html += '<li class="tt-lrow ttp' + tone + rich + linkClass + pendClass + rejectClass + detailClass + '" data-code="' + esc(c.code || '') + '"' +
      ' data-cid="' + esc(c.id || '') + '"' +
      ' data-course-index="' + r.courseIndex + '" data-name="' + esc(c.name || '') + '"' +
      (detailRow ? ' role="button" tabindex="0" aria-label="查看' + esc(c.name || '课程') + '的课程详情"' : '') +
      ' title="' + esc(tip) + '" style="--li:' + idx + '">' +
        '<div class="tt-lhead">' +
          '<span class="nm">' + esc(c.name) + '</span>' +
          ttStatusTag(link, c.code) +
          (!ttState.editing && link && link.state === 'linked' ? '<span class="tt-open">查看资料 ›</span>' : '') +
        '</div>' +
        (auxHtml ? '<div class="tt-lmeta">' + auxHtml + '</div>' : '') +
      '</li>';
  });
  html += '</ul>' +
    '<div class="tt-foot" id="ttFoot"><span>共 ' + data.courses.length + ' 门课程</span>' +
      (noTimeCount ? '<span class="tt-foot-hint">' + noTimeCount + ' 门自学/补修课程无排课，仅显示在列表，不出现在周课表</span>' : '') +
      (ttLinksEnabled() ? ttLegendHtml() : '') +
      (ttState.viewerMode ? '' : '<button type="button" class="tt-btn is-ghost tt-add-course" id="ttAddCourseBtn">＋ 添加课程</button>') + '</div>';
  body.innerHTML = html;
  var list = ttScopedElement('ttList');
  if (!list) return;
  var addBtn = ttScopedElement('ttAddCourseBtn');
  if (addBtn) addBtn.addEventListener('click', function () { ttOpenCourseEditor(null); });

  // 行点击（事件委托）：普通模式=跳转/提示；编辑模式=编辑课程
  list.onclick = function (e) {
    var action = e.target.closest('[data-tt-action="adopt"], [data-tt-action="newcourse"]');
    if (action) {
      e.preventDefault();
      e.stopPropagation();
      ttOpenCourse(action.getAttribute('data-code'));
      return;
    }
    var reapply = e.target.closest('[data-tt-action="reapply"]');
    if (reapply) {
      e.preventDefault();
      e.stopPropagation();
      ttReapplyCourse(reapply.getAttribute('data-code'), reapply);
      return;
    }
    var countRetry = e.target.closest('.tt-count-retry');
    if (countRetry) {
      e.preventDefault();
      e.stopPropagation();
      ttState._countError = false;
      ttLoadCourseCounts();
      return;
    }
    var retry = e.target.closest('.tt-tree-retry');
    if (retry) {
      e.preventDefault();
      e.stopPropagation();
      ttState._treeError = false;
      ttEnsureCourseTree();
      return;
    }
    var row = e.target.closest('.tt-lrow');
    if (!row) return;
    if (ttState.editing) {
      var cid = row.getAttribute('data-cid');
      if (cid) ttOpenCourseEditor(cid);
      return;
    }
    if (ttIsUnlinkedSchedule()) {
      ttOpenUnlinkedTarget(row);
      return;
    }
    var code = row.getAttribute('data-code');
    if (code) ttOpenCourse(code);
  };
  list.onkeydown = function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var row = e.target.closest('.tt-lrow');
    if (!row || !ttIsUnlinkedSchedule() || ttState.editing) return;
    e.preventDefault();
    ttOpenUnlinkedTarget(row);
  };

  if (animate === false) {
    list.classList.remove('swap');
    return;
  }
  list.classList.remove('swap');
  void list.offsetWidth;
  list.classList.add('swap');
}

// ── 使用教程弹层（新旧两版切换；图片仅在本弹层打开时懒加载） ──
// reason==='grid'：用户刚上传了被拒收的网格课表，顶部先给拒收原因，再教正确导出方式
function ttShowTutorial(reason) {
  var existing = ttModalOverlay();
  var img = function (file, alt) {
    return '<img src="/static/tt_tutorial/' + file + '" alt="' + alt + '" loading="lazy" />';
  };
  existing.innerHTML =
    '<div class="tt-modal tt-tut" role="dialog" aria-modal="true" aria-label="课表导入教程">' +
      '<header><h3>课表导入教程</h3><button type="button" class="tt-btn is-ghost" data-close aria-label="关闭">✕</button></header>' +
      '<div class="tt-mbody">' +
        (reason === 'grid'
          ? '<div class="tt-code-note is-danger" role="alert"><span class="tt-code-note-mark">!</span><div>' +
            '<strong>这份网格课表无法导入</strong>' +
            '<p>这是网格形式的课表文件：不带课程代码，同一格还可能堆着多个教学班，解析不出准确的课程列表。新版选课系统请在「我的课表 → 列表形式」下载 PDF；旧版教务系统请切到「按列表方式显示」导出 XLS，再重新上传。</p>' +
            '</div></div>'
          : '') +
        '<div class="tt-tut-tabs" role="tablist" aria-label="教务系统版本">' +
          '<button type="button" class="tt-tut-tab is-active" id="ttTutTabNew" role="tab" aria-selected="true" aria-controls="ttTutPanelNew" data-tut-ver="new" tabindex="0">新版选课系统（PDF）<span class="tt-tut-badge">推荐</span></button>' +
          '<button type="button" class="tt-tut-tab" id="ttTutTabOld" role="tab" aria-selected="false" aria-controls="ttTutPanelOld" data-tut-ver="old" tabindex="-1">旧版教务系统（XLS）</button>' +
        '</div>' +
        '<div class="tt-tut-panel" id="ttTutPanelNew" role="tabpanel" aria-labelledby="ttTutTabNew">' +
          '<ol class="tt-steps">' +
            '<li>' +
              '<p>在木铎星火首页右侧「校园入口」点击「新选课系统」（也可以从数字京师 <a href="https://one.bnu.edu.cn" target="_blank" rel="noopener noreferrer">one.bnu.edu.cn</a> 进入本研一体化教务管理系统）。</p>' +
              img('new_step1.webp?v=469', '首页校园入口中的新选课系统') +
            '</li>' +
            '<li>' +
              '<p>在左侧「课程服务 → 网上选课」页面中，找到对应学期的选课批次卡片，点击「立即进入 →」。</p>' +
              img('new_step2.webp?v=469', '网上选课页面点击立即进入') +
            '</li>' +
            '<li>' +
              '<p>进入选课系统后，在左侧菜单最下方「我的课表」里点击「列表形式」。请勿选择「课表形式」（网格形式缺少课程代码且无法准确拆分合班）。</p>' +
              img('new_step3.webp?v=469', '左侧我的课表选择列表形式') +
            '</li>' +
            '<li>' +
              '<p>点击「列表形式」页面上方的「下载」保存 PDF 文件，回到本站上传即可自动生成整学期周课表；重新导入会覆盖当前课表。</p>' +
              img('new_step4.webp?v=469', '列表形式页面点击下载 PDF 课表') +
            '</li>' +
          '</ol>' +
        '</div>' +
        '<div class="tt-tut-panel" id="ttTutPanelOld" role="tabpanel" aria-labelledby="ttTutTabOld" hidden>' +
          '<ol class="tt-steps">' +
            '<li>' +
              '<p>访问数字京师 <a href="https://one.bnu.edu.cn" target="_blank" rel="noopener noreferrer">one.bnu.edu.cn</a>（或 <a href="https://one.bnuzh.edu.cn" target="_blank" rel="noopener noreferrer">one.bnuzh.edu.cn</a>），登录自己的账号，来到旧版教务管理系统。</p>' +
              img('step1.webp?v=254', '数字京师登录页') +
            '</li>' +
            '<li>' +
              '<p>在「网上选课」里找到「我的课表」。</p>' +
              img('step2.webp?v=254', '网上选课中的我的课表入口') +
            '</li>' +
            '<li>' +
              '<p>切到「按列表方式显示」后点击「导出」，将生成的 .xls 文件在本站上传，解析成功后自动生成你的课表；重新导入会覆盖现有课表。「按周方式显示」的网格文件无法解析，请勿使用。</p>' +
              img('step3.webp?v=254', '我的课表导出按钮') +
            '</li>' +
          '</ol>' +
        '</div>' +
        '<p class="tt-tut-note">隐私说明：.xls 在浏览器本地解析；.pdf 上传到服务器内存实时解析，不保存原文件。只有解析出的课表数据会同步到你的账号，默认仅自己可见。</p>' +
      '</div>' +
      '<footer><button type="button" class="tt-btn primary" data-close>知道了</button></footer>' +
    '</div>';

  var tabs = Array.prototype.slice.call(existing.querySelectorAll('.tt-tut-tab'));
  var panels = {
    new: existing.querySelector('#ttTutPanelNew'),
    old: existing.querySelector('#ttTutPanelOld')
  };
  var bodyEl = existing.querySelector('.tt-mbody');
  var activateTab = function (ver, focusTab) {
    tabs.forEach(function (tab) {
      var active = tab.getAttribute('data-tut-ver') === ver;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
      if (active && focusTab) tab.focus();
    });
    Object.keys(panels).forEach(function (k) {
      if (panels[k]) panels[k].hidden = (k !== ver);
    });
    if (bodyEl) bodyEl.scrollTop = 0;
  };
  tabs.forEach(function (tab, idx) {
    tab.addEventListener('click', function () {
      activateTab(tab.getAttribute('data-tut-ver'), false);
    });
    tab.addEventListener('keydown', function (e) {
      var next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % tabs.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = tabs.length - 1;
      if (next !== null) {
        e.preventDefault();
        activateTab(tabs[next].getAttribute('data-tut-ver'), true);
      }
    });
  });

  existing.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { ttCloseModal(existing); });
  });
  existing.addEventListener('click', function (e) { if (e.target === existing) ttCloseModal(existing); });
  lockScroll();
}

// ── 意见反馈弹层：直达总管理员消息中心；要附图/文件走邮件 ──
function ttShowFeedbackModal() {
  var existing = ttModalOverlay();
  existing.innerHTML =
    '<div class="tt-modal tt-fb" role="dialog" aria-modal="true" aria-label="意见反馈">' +
      '<header><h3>意见反馈</h3><button type="button" class="tt-btn is-ghost" data-close aria-label="关闭">✕</button></header>' +
      '<div class="tt-mbody">' +
        '<div class="tt-privacy-note">你的意见会直接送达总管理员的消息中心，并附上你的账号方便回复。</div>' +
        '<textarea id="ttFbInput" maxlength="500" rows="6" placeholder="说说你想改进的地方，或遇到的问题；越具体越容易处理。"></textarea>' +
        '<div class="tt-fb-count"><span id="ttFbCount">0</span>/500</div>' +
        '<div class="tt-error" id="ttFbError" role="alert"></div>' +
      '</div>' +
      '<footer>' +
        '<button type="button" class="tt-btn" data-close>取消</button>' +
        '<button type="button" class="tt-btn primary" id="ttFbSend">发送反馈</button>' +
        '<span class="tt-fb-mail">要附图或文件？<a href="mailto:bnusparks@163.com?subject=' +
          encodeURIComponent('木铎星火意见反馈') + '">发邮件至 bnusparks@163.com</a></span>' +
      '</footer>' +
    '</div>';

  existing.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { ttCloseModal(existing); });
  });
  existing.addEventListener('click', function (e) { if (e.target === existing) ttCloseModal(existing); });

  var ta = existing.querySelector('#ttFbInput');
  var countEl = existing.querySelector('#ttFbCount');
  ta.addEventListener('input', function () { countEl.textContent = String(ta.value.length); });

  var btn = existing.querySelector('#ttFbSend');
  var errEl = existing.querySelector('#ttFbError');
  btn.addEventListener('click', function () {
    var text = ta.value.trim();
    if (!text) { errEl.textContent = '请先写下你想反馈的内容'; return; }
    btn.disabled = true;
    btn.textContent = '发送中…';
    api('/api/feedback/', { method: 'POST', body: { message: text } })
      .then(function () {
        ttCloseModal(existing);
        ttToast('已送达总管理员');
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = '发送反馈';
        errEl.textContent = (err && err.message) || '发送失败，请稍后重试';
      });
  });
  lockScroll();
}

function ttModalOverlay() {
  var id = 'ttOverlay';
  var el = document.getElementById(id);
  if (el) ttCloseModal(el);
  el = document.createElement('div');
  el.id = id;
  el.className = 'tt-overlay';
  document.body.appendChild(el);
  el._ttEscHandler = function (e) {
    if (e.key !== 'Escape') return;
    var overlays = document.querySelectorAll('.tt-overlay');
    if (overlays.length && overlays[overlays.length - 1] !== el) return;
    ttCloseModal(el);
  };
  document.addEventListener('keydown', el._ttEscHandler);
  return el;
}
function ttCloseModal(el) {
  el = el || document.getElementById('ttOverlay');
  var returnFocus = el && el._ttReturnFocus;
  if (el) {
    if (el._ttEscHandler) document.removeEventListener('keydown', el._ttEscHandler);
    el.remove();
    unlockScroll();
  }
  if (returnFocus && returnFocus.isConnected) {
    setTimeout(function () { returnFocus.focus(); }, 0);
  }
}

// ── 轻提示 ──
function ttToast(msg) {
  var t = document.createElement('div');
  t.className = 'tt-toast';
  t.textContent = msg;
  document.body.appendChild(t);
  requestAnimationFrame(function () { t.classList.add('show'); });
  setTimeout(function () {
    t.classList.remove('show');
    setTimeout(function () { t.remove(); }, 300);
  }, 2600);
}

// 调试钩子：控制台可注入任意教务 HTML 文本验证解析
function __ttLoadHtmlText(text) {
  var parsed = ttParseImport(text);
  if (!parsed.start) parsed.start = ttGuessSemesterStart(parsed.meta && parsed.meta.semester);
  if (!parsed.pendingCodes) parsed.pendingCodes = {};
  parsed.importedAt = Date.now();
  ttState.data = parsed;
  ttSaveStore(parsed);
  ttResetCourseCounts();
  ttComputeWeek();
  ttRenderAll();
  ttLoadCourseCounts();
  return parsed;
}


// Read the active account's imported timetable and reuse its course palette.
function ttClassroomConfig() {
  var uid = currentUser.id;
  return {
    uid: uid,
    isActive: function () {
      var view = document.getElementById('timetableView');
      return !!(currentUser && currentUser.id === uid && ttState.uid === uid &&
        !ttState.viewerMode && ttState.view === 'classrooms' && view && view.classList.contains('active'));
    },
    getLessons: function (date) {
      var data = ttState.data;
      var start = data && (data.start || ttState.start);
      var courses = data && data.courses || [];
      var day = new Date(date + 'T12:00:00+08:00');
      var week = start ? Math.floor((day - new Date(start + 'T12:00:00+08:00')) / 604800000) + 1 : 0;
      var weekday = (day.getUTCDay() + 6) % 7 + 1;
      var lessons = [];
      if (week > 0) courses.forEach(function (course, ci) {
        (course.meetings || []).forEach(function (meeting, mi) {
          if (meeting.day !== weekday || !ttMeetingInWeek(meeting, week) ||
              !Number.isInteger(meeting.ps) || !Number.isInteger(meeting.pe) ||
              meeting.ps < 1 || meeting.pe > 12 || meeting.ps > meeting.pe) return;
          var palette = ttClassroomPalette(course);
          var room = String(meeting.room || '地点待定');
          lessons.push({
            key: String(course.id || ci) + '-' + mi,
            name: String(course.name || ''), room: room,
            ps: meeting.ps, pe: meeting.pe,
            onsite: !/(线上教学|线上授课|在线教学|在线自学|网上自学|网络教学|online)/i.test(room),
            bg: palette.bg, ink: palette.ink
          });
        });
      });
      return { status: 'ok', date: date, available: !!start && !!courses.length, week: week, lessons: lessons };
    }
  };
}

function ttClassroomPalette(course) {
  var probe = document.createElement('div');
  var link = course.code && ttState.links[course.code];
  var richness = ttLinksEnabled() ? (link && link.state === 'linked' ? ttRichClass(link.fileCount) : ' tt-rich-0') : '';
  probe.className = 'tt-card ttp' + ttToneOf(course) + richness;
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:0;height:0';
  document.getElementById('ttShell').appendChild(probe);
  var style = getComputedStyle(probe);
  function number(name, fallback) {
    var value = parseFloat(style.getPropertyValue(name));
    return Number.isFinite(value) ? value : fallback;
  }
  // The card hue/richness variables also retain course identity in dark mode.
  var dl = number('--tdl', 0), dc = number('--tdc', 0), hue = number('--th', 25);
  var result = {
    bg: 'oklch(' + (number('--tt-l', .91) + dl) + ' ' + Math.max(0, number('--tt-c', .06) + dc) + ' ' + hue + ')',
    ink: 'oklch(' + (number('--tt-il', .4) + dl) + ' ' + Math.max(0, number('--tt-ic', .09) + dc) + ' ' + hue + ')'
  };
  probe.remove();
  return result;
}

function ttCloseViewPicker() {
  var menu = document.getElementById('ttViewMenu');
  var button = document.getElementById('ttViewPicker');
  if (menu) menu.hidden = true;
  if (button) button.setAttribute('aria-expanded', 'false');
}

function ttInitViewPicker() {
  if (ttInitViewPicker.cleanup) ttInitViewPicker.cleanup();
  var picker = document.getElementById('ttViewPicker');
  var menu = document.getElementById('ttViewMenu');
  var bar = document.querySelector('#ttShell .tt-viewbar');
  var lifetime = new AbortController();
  picker.addEventListener('click', function (event) {
    event.stopPropagation();
    var open = menu.hidden;
    menu.hidden = !open;
    picker.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('[data-view="' + ttState.view + '"]')?.focus();
  });
  document.addEventListener('click', function (event) {
    if (!picker.parentElement.contains(event.target)) ttCloseViewPicker();
  }, { signal: lifetime.signal });
  picker.parentElement.addEventListener('focusout', function (event) {
    if (event.relatedTarget && !picker.parentElement.contains(event.relatedTarget)) ttCloseViewPicker();
  });
  menu.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      ttCloseViewPicker(); picker.focus(); event.preventDefault(); return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    var items = Array.from(menu.querySelectorAll('button')).filter(function (b) { return !b.hidden; });
    var index = items.indexOf(document.activeElement);
    var next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
      (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next].focus(); event.preventDefault();
  });
  var seg = document.getElementById('ttViewSeg');
  seg.addEventListener('keydown', function (event) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    var items = Array.from(seg.querySelectorAll('button')).filter(function (b) { return !b.hidden; });
    var index = items.indexOf(document.activeElement);
    var next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
      (index + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
    ttSetView(items[next].dataset.view); items[next].focus(); event.preventDefault();
  });
  var resizeFrame = 0;
  var observer = new ResizeObserver(function () {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(function () {
      var compact = bar.clientWidth < 580;
      bar.classList.toggle('tt-switch-compact', compact);
      if (!compact) ttCloseViewPicker();
    });
  });
  observer.observe(bar);
  ttInitViewPicker.cleanup = function () { lifetime.abort(); observer.disconnect(); cancelAnimationFrame(resizeFrame); };
}
