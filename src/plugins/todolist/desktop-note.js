// 单张桌面便利贴（每张一个 frameless 小窗口）
// 操作全部在本贴纸本体上：拖动移动 / 右下把手缩放 / ×关闭 / 🎨改背景色+透明度 / 📂唤起主程式 / 点击唤起主程式
'use strict';

// 加载标记：用来确认便利贴窗已重载到「项次对齐 v305」脚本（旧窗可能仍显示 24）。
window.__noteEditorBuild = 'dotseq-v305-20261201';
// ★ 2026-12-30：本窗自带 VIEW 贴模式记忆（applyNoteViewDisplay / onBodyViewDisplayClick），
//   view-sticky-rules.js 的 include 页签委托与 observer 须跳过（HTML 中已前置声明，此处双保险）。
window.gpViewDisplayOwnHandler = true;
console.log('[便利贴] 已加载 — BUILD dotseq-v305-20261201（项次与只读端同批 block 计数）');

const fs = require('fs');
const { ipcRenderer } = require('electron');
// ★ 2026-12-28：全懒渲染——便利贴窗无全量索引，按需向主窗请求单条选项 HTML（复用主进程 requestId 中转）
window.gpLazyIpcHook = (descriptor) => ipcRenderer.invoke('gp-lazy-preview-request', { descriptor });
window.gpLazyPictureHook = (root) => noteResolveIncludePictures(root);
// 背景色候选（含纯黑 #000000 与纯白 #FFFFFF；共 30 色，网格 6 列 = 5 行）
const PALETTE = [
  '#FFFFFF', '#000000', '#FF3B30', '#FF9500', '#FFCC00', '#34C759',
  '#5AC8FA', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55', '#A2845E',
  '#8E8E93', '#FFF3B0', '#FFC9C9', '#FFE8CC', '#D3F9D8', '#A5D8FF',
  '#E5DBFF', '#FF8787', '#FFA94D', '#FFE066', '#8CE99A', '#74C0FC',
  '#B197FC', '#FAD8C0', '#FFE3E3', '#E7F5C2', '#C3FAE8', '#FFE9F0'
];
// 内容字体颜色候选（共 24 色 = 4 行 × 6；首个 = 默认正文色 #33384a，兼作「恢复默认」；纯黑与纯白紧挨排在最前）
const TEXT_PALETTE = [
  '#33384a', '#000000', '#FFFFFF', '#1f2430', '#4b5160', '#8E8E93',
  '#A2845E', '#007AFF', '#34C759', '#AF52DE', '#FF3B30', '#FF9500',
  '#E03131', '#2F9E44', '#0B7285', '#1864AB', '#5F3DC4', '#A61E4D',
  '#704818', '#F59F00', '#1098AD', '#495057', '#ADB5BD', '#212529'
];
const DEFAULT_W = 240, DEFAULT_H = 170, MIN_W = 140, MIN_H = 90;
// 新便利贴默认配色：纸质便利贴淡黄底 + 纯黑字（覆盖事件色继承；#FFF3B0 已在 PALETTE 中，可重新选中高亮）
const STICKY_DEF_BG = '#FFF3B0';
const STICKY_DEF_FG = '#000000';
// 📧 便利贴发邮件：收件人历史走主进程持久化（所有便利贴窗共享）
// 📧 发邮件链路（与 ToDo 卡片 📧、邮件插件 UI 完全同一函数）：

//   便利贴窗 → ipcRenderer.invoke('sticky-note-send-email') → 主进程二选一：
//    ① 主程序模式：找到邮件插件 webview → executeJavaScript('window.sendEmailByPlugin(...)')
//       → 邮件插件 POST http://localhost:5003/send_email（并写邮件插件自己的发送历史）
//    ② --sticky 独立模式：没有邮件插件 → 主进程按同一 multipart 契约直连 localhost:5003
//   结果原路回传。两种模式都能发（2026-10-17：用户 --sticky 实测②路径）。

const qs = new URLSearchParams(location.search);
const FILE = qs.get('file') || '';
let KEY = qs.get('key') || '';
let IDX = parseInt(qs.get('idx'), 10) || 0;
// 显示模式：split（分体显示，每张一窗）/ flip（翻页显示，单窗循环多张）
const MODE = qs.get('mode') || 'split';
const IS_FLIP = MODE === 'flip';
// 翻页窗几何（位置/尺寸/最小化）专用 id，与「当前显示哪张便利贴」无关；
// 颜色/透明度仍按各便利贴自身状态（KEY/IDX）保存。
const FLIP_KEY = '__flip__', FLIP_IDX = 0;
let flipOrder = [];   // [{key, idx}]
let flipIndex = 0;    // 当前页
let flipTotal = 0;
// 🆕 开窗瞬间（initFlip 还在等 sticky-note-order、flipTotal 仍是 0）就收到的跳页请求先存这里，
//    等权威顺序回来再消费；否则「便利贴原本没开 → 主窗按徽标开启并跳页」会整包丢掉。
let pendingShowPage = null;
// 🆕 主窗右击某笔小事件(群)后「跳转到便利贴」顺带要滚动定位+闪烁的目标单元描述。
//   翻页模式由 sticky-note-show-page 的 payload.focusUnit 写入；分体模式由独立 IPC sticky-note-focus-unit 写入。
let pendingFocusUnit = null;
// 🆕 返回原位（翻页模式）：点击名称引用当时的 scrollTop，随 show-page 早到也要留到 renderFlipPage 消费。
let pendingReturnScrollTop = null;
let noteRendered = false;   // 正文是否已渲染过（用于判断 focus-unit 早到时要不要立刻消费）
let stickyMenuLoadSeq = 0;
let stickyRefreshSeq = 0;
let activeStickyRefreshId = '';
let stickyRefreshFeedbackTimer = null;
let stickyRefreshWatchdogTimer = null;
let flipPointerX = null;
let pointerClientX = null;
let pointerClientY = null;
const FLIP_EDGE_TRIGGER_PX = 48;
// 边框悬浮把手「进入即显、停留 N 秒自动隐藏、离开边框带后再进入才重现」——防止遮挡内容按钮（编辑小圆点 / checkbox）
const EDGE_HANDLE_AUTOHIDE_MS = 4000;
let handleHideTimer = null;
let lastInBand = false;
function armEdgeHandlesAutoHide() {
  if (handleHideTimer) clearTimeout(handleHideTimer);
  handleHideTimer = setTimeout(hideAllEdgeHandles, EDGE_HANDLE_AUTOHIDE_MS);
}
function hideAllEdgeHandles() {
  ['rz', 'noteModeHandle', 'noteMinHandle', 'noteMenuHandle', 'miClose', 'noteRefreshHandle', 'flipPrevEdge', 'flipNextEdge']
    .forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (id === 'rz' && rz) return; // 缩放拖拽中保持把手可见
      el.classList.remove('visible');
    });
  if (handleHideTimer) { clearTimeout(handleHideTimer); handleHideTimer = null; }
}
let editMode = false; // 内容模式：false＝渲染（Markdown 预览）/ true＝编辑（直接改原始 notes）
let editDirty = false;// 编辑后是否有未保存改动（⌘S 才落盘）
let noteEditDotLines = new Set(); // 进入编辑前快照：渲染态编辑小圆点所在原文行号（1-based）
let noteEditDotSeqMap = new Map(); // 🆕 2026-12-16：进入编辑前快照：原文行号(1-based) → 段落项次（渲染态小圆点角标数字）
// 🆕 定位開關：當前便利貼窗的定位詞（空字串＝不高亮）。由本窗 ☰ 菜單的 combo 搜尋框（menuOnSearchInput/menuToggleLocate）驅動；
//    刷新/翻頁只重打高亮、不改這個值（故換張或同步後高亮仍在）。
let NOTE_HL = '';
// 🆕 本贴全文搜索（#metaRow 那颗胶囊）的运行态：高亮本体仍由 NOTE_HL＋noteApplyHighlight 负责，
//    这里只多三件事——「看得见的」命中清单、第几处计数、当前命中 .current。词一换序号归 0（与主窗 searchInCalendar 同口径）。
let noteSearchMatches = [];   // 当前可见的 <mark>，阅读序：#title 在前、#body 在后
let noteSearchIdx = -1;       // 停在第几处；-1＝无命中
let noteSearchHlQuery = '';   // 上一轮清单所依据的词（变化＝重新搜，序号归 0）
function geomId() { return IS_FLIP ? { key: FLIP_KEY, idx: FLIP_IDX } : { key: KEY, idx: IDX }; }

let marked = null;
function escapeHtml(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
// 渲染便利贴标题：把标题内容包进 .tt（no-drag）小「洞」，并把单段落 tooltip 挂到 .tt 上。
// 关键：macOS 上 drag 区不响应 :hover/任何指针事件，故仅「文字本身」设为 no-drag——
// tooltip 只在文字上出现（范围最小，符合「悬停测试专用这几字才显示」），
// 标题栏其余空白/色条/.meta/.tags 仍是 drag，拖动照常（只牺牲「抓在文字正上方」发起拖拽）。
function setStickyTitle(titleEl, htmlOrNull, text, tip) {
  titleEl.textContent = '';
  const span = document.createElement('span');
  span.className = 'tt';
  if (tip) span.setAttribute('data-tip', tip);   // setAttribute 自动处理引号，无需手动 escape
  if (htmlOrNull) span.innerHTML = htmlOrNull;     // 主窗口渲染好的 HTML（受信任）
  else span.textContent = (text == null ? '' : String(text));
  titleEl.appendChild(span);
}
function tint(hex, opacityPct) {
  let h = (hex || '').replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  if (h.length !== 6) h = 'FFF3B0';
  const a = Math.round((Math.max(20, Math.min(100, opacityPct == null ? 100 : opacityPct)) / 100) * 255);
  return '#' + h + a.toString(16).padStart(2, '0');
}
function showStickyRefreshFeedback(message, isError = false, tone = '') {
  const feedback = document.getElementById('noteRefreshFeedback');
  if (!feedback) return;
  if (stickyRefreshFeedbackTimer) clearTimeout(stickyRefreshFeedbackTimer);
  feedback.textContent = '';
  const text = document.createElement('span');
  text.className = 'note-refresh-feedback-text';
  text.textContent = message;
  feedback.appendChild(text);
  // 共用的「手动关闭」按钮工厂：auto 被点了之后转常驻 → 显示 ×；× 点了彻底关闭
  const appendCloseBtn = () => {
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'note-refresh-feedback-close';
    close.setAttribute('aria-label', '关闭刷新结果讯息');
    close.textContent = '\u00D7';
    close.onclick = (e) => {
      e.stopPropagation();
      if (stickyRefreshFeedbackTimer) { clearTimeout(stickyRefreshFeedbackTimer); stickyRefreshFeedbackTimer = null; }
      feedback.onclick = null;
      feedback.classList.remove('visible', 'persistent');
      feedback.textContent = '';
    };
    feedback.appendChild(close);
  };
  feedback.classList.toggle('error', !!isError);
  feedback.classList.toggle('success', tone === 'success' || tone === 'done-success');
  feedback.classList.toggle('info', tone === 'info');
  // 2026-11-24：所有提示（含刷新完成）统一 2 秒自动关闭；
  // 期间使用者自己点了该讯息框 → 取消计时、转常驻并显示 ×，由使用者自己关。
  feedback.classList.remove('persistent');
  feedback.classList.add('visible');
  feedback.onclick = () => {
    if (stickyRefreshFeedbackTimer) { clearTimeout(stickyRefreshFeedbackTimer); stickyRefreshFeedbackTimer = null; }
    feedback.onclick = null;
    feedback.classList.add('persistent');
    appendCloseBtn();
  };
  stickyRefreshFeedbackTimer = setTimeout(() => {
    feedback.classList.remove('visible');
    feedback.onclick = null;
    stickyRefreshFeedbackTimer = null;
  }, 2000);
}

// 从事件块提取 Remark 正文。参考桌面主程式 tlExtractRemark：按围栏长度匹配，支持备注内部再出现 ```。
// 旧正则 `/```\n([\s\S]*?)\n```/` 是非贪婪，遇到内容里有 ``` 会提前闭合，导致便利贴编辑模式内容消失。
function extractRemark(block) {
  const ri = block.indexOf('- Remark:');
  if (ri < 0) return '';
  const lines = block.slice(ri + '- Remark:'.length).split('\n');
  let start = -1, n = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(`{3,})[ \t]*$/);
    if (m) { start = i; n = m[1].length; break; }
  }
  if (start < 0) return '';
  let end = -1;
  for (let i = start + 1; i < lines.length; i++) {
    const m = lines[i].match(/^(`{3,})[ \t]*$/);
    if (m && m[1].length >= n) { end = i; break; }
  }
  const body = (end >= 0 ? lines.slice(start + 1, end) : lines.slice(start + 1)).join('\n');
  const trimmed = body.replace(/^\n/, '').replace(/\n$/, '');
  return trimmed.trim() === '' ? '' : trimmed;
}

function parseEvents(md) {
  if (!md) return [];
  const out = [];
  // ⚠️ 与桌面主程式 tlParseEvents 用相同分块正则、相同序号 i 生成 uid='evp'+i，
  //    使便利贴 KEY 与主程式一致（改标题/日期不再断开关联）。i 从 0 起，与 tlParseBlock(idx) 对齐。
  const blocks = String(md).split(/^##[ \t]*EVENT(?:\([^)]*\))?[ \t]*$/m);
  blocks.forEach((b, i) => {
    // 同步桌面主程式 tlParseEvents：尾部黏着的 ## HOLIDAY / ## DIARY 都要截断，
    // 否则 ## DIARY 的 - title/-date 可能被误当成事件字段，diary 的代码块也会污染 remark 解析。
    const cut = b.search(/^##[ \t]*(HOLIDAY|DIARY)[ \t]*$/m);
    const blk = cut >= 0 ? b.slice(0, cut) : b;
    const get = (k) => { const m = blk.match(new RegExp('^- ' + k + ':\\s*`?([^`\\n]*)`?', 'm')); return m ? m[1].trim() : ''; };
    const title = get('title');
    if (!title) return;
    let color = get('color').replace(/^"|"$/g, '');
    let tags = []; try { tags = JSON.parse(get('tags')) || []; } catch (e) { tags = []; }
    const notes = extractRemark(blk);
    const uid = 'evp' + i;
    out.push({
      title, date: get('date'), endDate: get('endDate'), color: color || '#FFCC00',
      tags: Array.isArray(tags) ? tags : [], notes, done: get('done') === 'true',
      spanDisplay: get('spanDisplay') || '',   // 🆕 显示方式（显示在今天 → meta 行改固定字样）
      uid, key: uid
    });
  });
  return out;
}

// ===== 标签显示 / 子事件进度（与主程式 calendar 事件行的显示样式对齐）=====
// 标签显示文字＝「一级·二级·三级」，与主程式 tlTagLabel 同源同格式
function tagLabelOf(t) {
  const n = (t && typeof t === 'object') ? (t.name || '') : (t || '');
  const c = (t && typeof t === 'object') ? (t.cat || '') : '';
  const s = (t && typeof t === 'object') ? (t.subcat || '') : '';
  return n + (c ? '·' + c : '') + (s ? '·' + s : '');
}
// 解析备注中的 Markdown checkbox 行 → 子事件 [{text, done}]（与主程式 tlParseNoteChecks 同规则：
// 跳过 ``` 代码围栏内的行；- [x]/[X]＝已完成、- [ ]＝未完成）
function parseNoteChecks(text) {
  const out = [];
  if (!text) return out;
  let inFence = false;
  String(text).split('\n').forEach((line) => {
    if (/^\s*```/.test(line)) { inFence = !inFence; return; }
    if (inFence) return;
    const m = line.match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
    if (m) out.push({ text: (m[3] || '').trim(), done: m[2] !== ' ' });
  });
  return out;
}
// 子事件进度胶囊「完成/总数」（全完成转绿）——与主程式列表行 .ev-sub-progress 同款式
function subProgressBadge(ev) {
  const subs = parseNoteChecks(ev && ev.notes);
  if (!subs.length) return '';
  const done = subs.filter((s) => s.done).length;
  const all = done === subs.length;
  return '<span class="note-sub-progress' + (all ? ' all-done' : '') +
    '" title="子事件：' + done + ' / ' + subs.length + ' 已完成">' + done + '/' + subs.length + '</span>';
}
// 跨天行程天数（含首尾；与主程式 tlSpanDays 同算法）
function spanDays(a, b) {
  const d1 = new Date(a + 'T00:00:00'), d2 = new Date(b + 'T00:00:00');
  if (isNaN(d1) || isNaN(d2)) return 1;
  return Math.round((d2 - d1) / 86400000) + 1;
}
// meta 行日期文字（2026-10-13 修复：跨天行程漏显示结束日期）：
//   单日＝date；跨天（endDate 存在且 ≠ date）＝「date – endDate · 共N天」
// ⚠️ 与主程式 tlIsMultiDay / tlRangeLabel / tlSpanDays 同源同义；便利贴自身日期沿用原始 ISO 格式
//   （与正文里 [[dl:]]/[[cp:]] 渲染出的 📅/✅ 日期标记一致，不改动既有单日显示）
// 🆕 2026-11-08：显示方式＝「显示在今天」时，真实日期区间已锚定到今天、不该再显示，
//    改显示固定字样「显示在今天」（与主程式 tlItemHtml / LITE evItemHtml 同口径）。
const NOTE_SPAN_TODAY_TEXT = '显示在今天';
function metaDateText(ev) {
  if (ev && ev.spanDisplay === 'today') return NOTE_SPAN_TODAY_TEXT;
  const d = (ev && ev.date) || '';
  const e = (ev && ev.endDate && ev.endDate !== ev.date) ? ev.endDate : '';
  if (d && e) return d + ' – ' + e + ' · 共' + spanDays(d, e) + '天';
  return d || e || '';
}
// 🆕 VIEW 便利贴（投影贴）：主程式把「全部行程里符合某个条件的行」汇总成这种合成贴。
//   两种来源：🔔 提醒（key＝__view__，条件写死抓 [[remind:]]）＋ 使用者自订规则（key＝__view__:<规则 id>，
//   条件＝关键词／标记／行型态，见 view-sticky-rules.js）。对本窗体而言它们是同一种东西。
//   它只是投影 → 一切「异动资料」的入口都要收起来（＋☐／编辑把手／编辑小圆点／删除／搬移／滚动定位），
//   浏览功能（渲染、☰ 清单、翻页、搜索定位、样式、最小化、缩放、右键 复制／找出相同）与普通便利贴一致。
//   ⚠️ 翻页窗的 KEY 会随页次变，所以「是不是 VIEW 贴」必须即时读 KEY，不能像 MODE 那样在载入时定值。
//   ⚠️ 前缀判断：自订贴的 key 带规则 id，这里写成等值比较＝新贴当成可编辑的普通贴（会写坏 calendar.md）。
const VIEW_KEY = '__view__';
function isViewKey(key) { const s = String(key == null ? '' : key); return s === VIEW_KEY || s.indexOf(VIEW_KEY + ':') === 0; }
function isViewNote() { return isViewKey(KEY); }
// 把「只读」状态同步到 DOM（CSS 靠 #note.view-note 隐藏把手与菜单项）
function syncViewNoteMode() {
  const noteEl = document.getElementById('note');
  if (noteEl) noteEl.classList.toggle('view-note', isViewNote());
}
// meta 行统一渲染：日期（跨天含结束日期与总天数 ·已完成）在前，右侧接「完成/总数」胶囊、「＋☐」加入子事件与「☐/☑」只看未完成筛选按钮
function undoneFilterChipHtml() {
  const on = !!state.undoneChecksOnly;
  return '<button type="button" class="note-undone-filter' + (on ? ' active' : '') + '"' +
    ' aria-pressed="' + (on ? 'true' : 'false') + '"' +
    ' title="' + (on ? '仅显示未完成的 checkbox 子事件（点击显示全部）' : '只显示未完成的 checkbox 子事件') + '">' +
    (on ? '☑' : '☐') + '</button>';
}
function renderMeta(ev) {
  const dateText = escapeHtml(metaDateText(ev) + (ev.done ? ' · 已完成' : ''));
  document.getElementById('meta').innerHTML = dateText + subProgressBadge(ev) +
    // 🆕 VIEW 贴只读：不给「＋☐ 加入内容」，只留「只看未完成」这颗纯显示开关
    (isViewNote() ? '' :
      '<button type="button" class="note-addcheck" title="加入…（checkbox 子事件／MD 表格／自由编辑）" aria-haspopup="menu">＋☐▾</button>') +
    undoneFilterChipHtml() +
    (isViewNote() ? viewSortSelectHtml() : '');
  wireViewSortSelect();
}
// 🆕 VIEW 便利贴：行事件排序下拉（原序／升幂／降幂），紧跟「只看未完成」徽标按钮
function viewSortSelectHtml() {
  return '<select id="miViewSort" class="note-sort-select" title="排序：行事件按「建立日 cr 与完成日 cp 中较晚者」（两者都没有则用事件日期）。升幂/降幂＝组内按小事件日期、组间按组内最大日期">' +
    '<option value="orig">原序</option><option value="asc">升幂</option><option value="desc">降幂</option></select>';
}
function wireViewSortSelect() {
  const sel = document.getElementById('miViewSort');
  if (!sel) return;
  sel.value = state.sortMode || 'orig';
  sel.addEventListener('click', (e) => e.stopPropagation());
  sel.addEventListener('change', (e) => {
    e.stopPropagation();
    const v = sel.value;
    if (v !== 'orig' && v !== 'asc' && v !== 'desc') return;
    if (v === state.sortMode) return;
    state.sortMode = v;
    persist();
    applyViewSort();
  });
}
// 🆕 VIEW 便利贴排序：小事件排序键＝自身「建立日 cr 与完成日 cp 中较晚者」
//   （同一单元有多个标记时取全部 cr/cp 里最晚的那个；两者都没有才退来源事件日期 → data-sort-date）。
//   组（来源行程）排序键＝组内「最大单元日期」（组内完全没有标记日期才退事件日期 → data-group-date）。
//   原序＝还原重绘后的原始 DOM 顺序；升幂＝早的在上；降幂＝晚的在上；缺日期升幂置顶、降幂置底。
//   ⚠️ data-sort-date / data-unit-date / data-group-date 统一由 normalizeViewSortUnits() 在「本窗重绘后」
//      从渲染出的 🆕／✅ 日期写入；主窗 view-sticky-rules.js 下发的 data-cr-date 只是旧口径的兼容回退。
function isViewSortUnit(el) { return el && el.nodeType === 1 && el.classList.contains('vsr-sort-unit'); }
// 🆕 排序键的「单一可信来源」＝便利贴窗里实际渲染出来的 🆕 建立日／✅ 完成日，而不是主窗口下发的 data-* 属性。
//   原因：view-sticky-rules.js 由「主窗口」加载，生成的 HTML 经主进程 stickyNoteHtml Map 缓存后下发；
//   只 Cmd+R 刷新便利贴窗（甚至只重开便利贴窗）拿到的仍是旧 HTML（没有 .vsr-sort-unit / data-sort-date），
//   排序会全部当空日期 → 稳定排序保持原序 → 看起来「降幂没生效」。故窗内自行从 DOM 归一化，
//   无论主窗／主进程是否已重载都能正确排序（旧 HTML 结构：.md-unit / .ev-md-check 直接子元素）。
// 🆕 cr / cp 标记与可见徽标共用同一条规则：取「所有日期里最晚的一个」（YYYY-MM-DD 字典序＝时间序）。
//   一个单元可能是多行 {gp} 小事件群（cr 整组只有 1 个、每行各有自己的 cp），故用 g 正则扫全部而非 match 第一个。
// 🆕 2026-11-08：新写入的 cr/cp 为 [[cr:YYYY-MM-DD HH:mm]]（本机 24H、无秒）。
//   排序比较一律先正规化成 "YYYY-MM-DD HH:mm"：旧标记没有时间 → 视当天 00:00；
//   ⛔ 绝不拿原始字串直接比（'2026-11-08' 字典序会小于 '2026-11-08 00:00'，同日新旧资料会错位）。
//   对外回传的仍是「原始最晚标记值」（旧资料维持纯日期、新资料带时间），既有 data-* 断言零回归。
function viewSortKey(s) {
  const m = String(s == null ? '' : s).trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/);
  return m ? m[1] + ' ' + (m[2] || '00:00') : '';
}
function viewLatestMarkerDate(s) {
  let best = '', bestKey = '';
  const re = /\[\[(?:cr|cp):(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?\]\]/g;
  let m;
  while ((m = re.exec(String(s || '')))) {
    const raw = m[1] + (m[2] ? ' ' + m[2] : '');
    const key = viewSortKey(raw);
    if (!bestKey || key > bestKey) { bestKey = key; best = raw; }
  }
  return best;
}
function viewLatestVisibleDate(s) {
  let best = '', bestKey = '';
  const re = /(?:\u{1F195}|\u2705)\s*(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/gu;   // 🆕 建立日 / ✅ 完成日；📅 预计完成不参与排序
  let m;
  while ((m = re.exec(String(s || '')))) {
    const raw = m[1] + (m[2] ? ' ' + m[2] : '');
    const key = viewSortKey(raw);
    if (!bestKey || key > bestKey) { bestKey = key; best = raw; }
  }
  return best;
}
function unitDateFromUnit(el) {
  // ① 编辑小圆点的 data-text 存原始行文本（最可靠，含 [[cr:…]] / [[cp:…]] 原文）
  const dot = el.querySelector && el.querySelector('.ev-md-edit[data-text]');
  if (dot) {
    const d = viewLatestMarkerDate(dot.getAttribute('data-text'));
    if (d) return d;
  }
  // ①b 🆕 2026-11-08：长徽标视觉只显示「MM-DD」，完整 date+time 存在 data-date；
  //     这里补一条读取路径，避免「没有编辑圆点」的单元因画面不显示完整日期而退化成纯日期排序。
  //     ⛔ dl（预计完成）不参与排序，与 viewLatestMarkerDate 口径一致。
  const marks = el.querySelectorAll && el.querySelectorAll('.ev-date-mark[data-date]');
  if (marks && marks.length) {
    let best = '', bestKey = '';
    Array.from(marks).forEach((mk) => {
      if (mk.classList && mk.classList.contains('ev-date-dl')) return;
      const raw = mk.getAttribute('data-date') || '';
      if (!raw) return;
      const k = viewSortKey(raw);
      if (!bestKey || k > bestKey) { bestKey = k; best = raw; }
    });
    if (best) return best;
  }
  // ② 渲染后的可见文字「🆕 YYYY-MM-DD」／「✅ YYYY-MM-DD」（旧 HTML 的纯文本兜底）
  const v = viewLatestVisibleDate(el.textContent);
  if (v) return v;
  // ③ HTML 里残留的字面标记（含属性里的 data-text 原文）
  const r = viewLatestMarkerDate(el.innerHTML);
  if (r) return r;
  // ④ 主窗下发值：新口径 data-unit-date；旧缓存 HTML 的 data-cr-date 仍可当回退（窗内会再覆盖成新值）
  return String(el.getAttribute('data-unit-date') || el.getAttribute('data-cr-date') || '');
}
function groupDateFromHead(head) {
  const d = head.getAttribute('data-group-date');
  if (d) return d;
  const m = String(head.textContent || '').match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}
// 把每个 .vsr-seg 的直接子元素归一化成可排序单元（新版 .vsr-sort-unit 原样保留；
// 旧版 .md-unit / .ev-md-check / 含两者的包裹层补上 vsr-sort-unit class 与排序键）。
// 只加 class 与 data-*，不改 DOM 层级 → 视觉零影响（.vsr-sort-unit 无 CSS 规则）。
function normalizeViewSortUnits() {
  document.querySelectorAll('#body .vsr-seg').forEach((seg) => {
    let groupDate = '';
    Array.from(seg.children).forEach((el) => {
      if (el.classList.contains('vsr-group-head')) {
        groupDate = groupDateFromHead(el);
        el.setAttribute('data-group-date', groupDate);
        return;
      }
      if (el.classList.contains('vsr-seg-hd')) return;   // 多段落的段落标题不是行事件
      const isUnit = el.classList.contains('vsr-sort-unit') ||
        el.classList.contains('md-unit') || el.classList.contains('ev-md-check') ||
        !!(el.querySelector && el.querySelector('.ev-md-check, .md-unit'));
      if (!isUnit) return;
      el.classList.add('vsr-sort-unit');
      const unitDate = unitDateFromUnit(el);
      el.setAttribute('data-unit-date', unitDate);
      el.setAttribute('data-sort-date', unitDate || groupDate || el.getAttribute('data-sort-date') || '');
    });
  });
}
function cmpViewDate(a, b, dir) {
  // 🆕 一律先正规化成 date+time 再比：旧纯日期＝当天 00:00，新格式＝实际 HH:mm，同日也能分先后。
  const av = viewSortKey(a), bv = viewSortKey(b);
  if (av === bv) return 0;
  if (av === '') return dir === 'asc' ? -1 : 1;
  if (bv === '') return dir === 'asc' ? 1 : -1;
  return dir === 'asc' ? (av < bv ? -1 : 1) : (av > bv ? -1 : 1);
}
function viewGroupSortDate(head, itemEls) {
  // 组排序键＝组内「最大单元日期」（每个单元已是 cr/cp 较晚者）；组内完全没有标记日期才退回事件日期。
  // （用 data-unit-date 区隔「有标记日期」与「无标记、data-sort-date 退化为事件日期」两种情形，
  //   避免「所有标记日期都早于事件日期」时被误用事件日期覆盖。）
  // 🆕 组内取最大值也要用 date+time 正规化比较，否则同日 09:00／16:00 会只看日期而误判。
  const gd = head.getAttribute('data-group-date') || '';
  let maxDate = '', maxKey = '', hasDate = false;
  itemEls.forEach((it) => {
    const d = it.getAttribute('data-unit-date') || '';
    if (!d) return;
    hasDate = true;
    const k = viewSortKey(d);
    if (!maxKey || k > maxKey) { maxKey = k; maxDate = d; }
  });
  return hasDate ? maxDate : gd;
}
function viewSortContainer(container, dir) {
  if (!container) return;
  // 收集「单元」：vsr-group-head 起一组（其后连续的 vsr-sort-unit 为子事件），其余元素原样保留
  const tokens = [];
  let cur = null;
  Array.from(container.children).forEach((el) => {
    if (el.classList.contains('vsr-group-head')) {
      if (cur) tokens.push(cur);
      cur = { type: 'group', head: el, items: [], gi: tokens.length };
    } else if (isViewSortUnit(el)) {
      const unit = { el: el, ui: 0 };
      if (cur) { unit.ui = cur.items.length; cur.items.push(unit); }
      else tokens.push({ type: 'unit', unit: unit });
    } else {
      tokens.push({ type: 'other', el: el });
    }
  });
  if (cur) tokens.push(cur);
  if (dir === 'orig') {
    const orig = container.__origChildren || Array.from(container.children);
    orig.forEach((c) => container.appendChild(c));
    return;
  }
  // 组内小事件排序（稳定：同日期保原序）
  tokens.forEach((t) => {
    if (t.type !== 'group') return;
    t.items.forEach((u, i) => { u.ui2 = i; });
    t.items.sort((a, b) => {
      const r = cmpViewDate(a.el.getAttribute('data-sort-date'), b.el.getAttribute('data-sort-date'), dir);
      return r === 0 ? a.ui2 - b.ui2 : r;
    });
    t.sortDate = viewGroupSortDate(t.head, t.items.map((u) => u.el));
  });
  // 组间排序（稳定）
  const groups = tokens.filter((t) => t.type === 'group');
  groups.sort((a, b) => {
    const r = cmpViewDate(a.sortDate, b.sortDate, dir);
    return r === 0 ? a.gi - b.gi : r;
  });
  // 重排 DOM：把「组 token」按排序后的组顺序回填（其余 other/unit 保持原相对位置），只移动节点不重建
  let gk = 0;
  const ordered = tokens.map((t) => (t.type === 'group' ? groups[gk++] : t));
  ordered.forEach((t) => {
    if (t.type === 'group') {
      container.appendChild(t.head);
      t.items.forEach((u) => container.appendChild(u.el));
    } else if (t.type === 'unit') {
      container.appendChild(t.unit.el);
    } else {
      container.appendChild(t.el);
    }
  });
}
function captureViewSortOriginal() {
  document.querySelectorAll('#body .vsr-seg').forEach((seg) => { seg.__origChildren = Array.from(seg.children); });
}
function applyViewSort() {
  if (!isViewNote()) return;
  const dir = (state.sortMode === 'asc' || state.sortMode === 'desc') ? state.sortMode : 'orig';
  document.querySelectorAll('#body .vsr-seg').forEach((seg) => viewSortContainer(seg, dir));
}
// 🆕 重绘后的统一入口：**只在 innerHTML 重绘完成后**呼叫（已收口在 refreshNoteViewDisplay 末尾，
//   覆盖初始渲染／主进程推送刷新／applyNoteContent／翻页共 4 条路径）。
//   ⚠️ 排序模式切换（下拉 change）只走 applyViewSort()，绝不重新 capture，
//   否则会把「已排序」的顺序误当成原序基线。
function applyViewSortAfterRender() {
  if (!isViewNote()) return;
  normalizeViewNoteMarkers();   // 先补标记转换 → 排序键的「可见文字」来源才会是 🆕 日期
  normalizeViewSortUnits();
  captureViewSortOriginal();
  applyViewSort();
}
// 🆕 VIEW 投影贴的标记兜底：主窗引擎（view-sticky-rules.js）生成的 HTML 经主进程缓存下发，
//   只刷新便利贴窗拿到的仍是旧 HTML —— 非 checkbox 单元会把 [[cr:…]] 显示为原文。
//   这里在重绘后把「残留的字面标记」补成与母本 tlRenderNoteMarkers 相同的 🆕/📅/✅ 显示。
//   ⚠️ 绝不碰属性（编辑圆点的 data-text 存原文，是排序／找出相同的依据）；跳过 code/pre。
//      主窗引擎修好后本函数自然变成 no-op（幂等：已转过的徽标里不再有 [[...]] 字面标记）。
//   🆕 2026-11-08：跟母本同步改成「一颗长徽标」＝圖示＋月-日（小字），完整日期+時間放
//      title（hover tooltip）與 data-date（VIEW 排序讀取）；故這裡改成插入 DOM 元素，不再純改文字。
function noteDateMarkElement(icon, kind, full) {
  const label = { cr: '建立日', dl: '预计完成', cp: '完成日' }[kind];
  const span = document.createElement('span');
  span.className = 'ev-date-mark ev-date-' + kind;
  span.setAttribute('title', label + ' ' + full);
  span.setAttribute('data-date', full);
  span.appendChild(document.createTextNode(icon + ' '));
  const md = document.createElement('span');
  md.className = 'ev-date-mark-md';
  md.textContent = full.slice(5, 10);           // YYYY-MM-DD → MM-DD（不顯示年／時間）
  span.appendChild(md);
  return span;
}
function normalizeViewNoteMarkers() {
  const body = document.getElementById('body');
  if (!body || !body.querySelector) return;
  const skipTags = /^(CODE|PRE|SCRIPT|STYLE|TEXTAREA)$/;
  const SHOW_TEXT = (typeof NodeFilter !== 'undefined') ? NodeFilter.SHOW_TEXT : 4; // 4＝NodeFilter.SHOW_TEXT
  const walker = document.createTreeWalker(body, SHOW_TEXT, null);
  const targets = [];
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (!n.nodeValue || n.nodeValue.indexOf('[[') < 0) continue;
    let p = n.parentNode, skip = false;
    while (p && p !== body) {
      if (p.nodeType === 1 && skipTags.test(p.tagName)) { skip = true; break; }
      p = p.parentNode;
    }
    if (!skip) targets.push(n);
  }
  const markRe = /\[\[cr:(\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?)\]\]|\[\[cp:(\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?)\]\]|\[\[(?:dl:)?(\d{4}-\d{2}-\d{2})\]\]/g;
  targets.forEach((n) => {
    const text = n.nodeValue;
    markRe.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0, m, hit = false;
    while ((m = markRe.exec(text))) {
      hit = true;
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const full = m[1] || m[2] || m[3];
      const kind = m[1] ? 'cr' : (m[2] ? 'cp' : 'dl');
      const icon = kind === 'cr' ? '\u{1F195}' : (kind === 'cp' ? '\u2705' : '\u{1F4C5}');
      frag.appendChild(noteDateMarkElement(icon, kind, full));
      last = markRe.lastIndex;
    }
    if (!hit) return;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    if (n.parentNode) n.parentNode.replaceChild(frag, n);
  });
}
// 标签列表统一渲染：显示「名·子标签」
function renderTags(ev) {
  document.getElementById('tags').innerHTML = (ev.tags || []).map((t) => '<li>' + escapeHtml(tagLabelOf(t)) + '</li>').join('');
}

// 🆕 外框流星：把任意（含残缺／缺省）输入收敛成规范对象，桌面与 LITE 字段名一致（on/speed/size/shape/color/follow/rainbow/flame）
function normalizeMeteor(m) {
  m = (m && typeof m === 'object') ? m : {};
  const shapes = ['comet', 'sharp', 'band', 'twin'];
  const isHex = (v) => /^#[0-9a-fA-F]{6}$/.test(String(v || ''));
  const num = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v)) ? Math.min(hi, Math.max(lo, Math.round(v))) : d;
  return {
    on: m.on === true,
    speed: num(m.speed, 3, 30, 12),
    size: num(m.size, 4, 120, 12),
    shape: shapes.indexOf(m.shape) >= 0 ? m.shape : 'comet',
    color: isHex(m.color) ? m.color : '#ffae00',
    follow: m.follow === true,
    rainbow: m.rainbow === true,
    flame: num(m.flame, 10, 600, 160)
  };
}
const state = { w: DEFAULT_W, h: DEFAULT_H, color: STICKY_DEF_BG, opacity: 100, minimized: false, minH: 0, fontScale: 1, fontColor: STICKY_DEF_FG, fontWeight: 400, undoneChecksOnly: false, sortMode: 'orig', scrollPos: 0, meteor: { on: false, speed: 12, size: 12, shape: 'comet', color: '#ffae00', follow: false, rainbow: false, flame: 160 } };

async function init() {
  // {include} 折叠按钮 change 委托必须早于 IS_FLIP 早退：翻页模式是「单窗循环」，
  // 若挂在 init() 后半段，翻页窗永远走不到 → 点折叠不会写回主进程 store →
  // 翻走再翻回时 HTML 注入拿不到折叠态，看起来「修改完全没作用」。
  // 委托挂在稳定的 #body 上（innerHTML 重建不影响），内部有 __includeFoldBound 幂等旗标。
  noteInitIncludeFoldDelegate();
  noteInitGpReturnBtn();   // 🆕 返回按钮监听：翻页窗单窗循环，必须早于 IS_FLIP 早退绑定
  if (IS_FLIP) { await initFlip(); return; }
  syncViewNoteMode();   // 🆕 分体模式 KEY 不变，开窗即定只读与否
  let inst = {};
  try { inst = (await ipcRenderer.invoke('sticky-note-get', { key: KEY, idx: IDX })) || {}; } catch (e) {}
  Object.assign(state, {
    w: (typeof inst.w === 'number' && inst.w > MIN_W) ? inst.w : DEFAULT_W,
    h: (typeof inst.h === 'number' && inst.h > MIN_H) ? inst.h : DEFAULT_H,
    color: inst.color || STICKY_DEF_BG,
    opacity: (typeof inst.opacity === 'number') ? inst.opacity : 100,
    minimized: !!inst.minimized,
    minH: (typeof inst.minH === 'number' && inst.minH > 20) ? inst.minH : 0,
    fontScale: (typeof inst.fontScale === 'number') ? inst.fontScale : 1,
    fontColor: (typeof inst.fontColor === 'string' && inst.fontColor) ? inst.fontColor : STICKY_DEF_FG,
    fontWeight: (typeof inst.fontWeight === 'number') ? inst.fontWeight : 400,
    undoneChecksOnly: !!inst.undoneChecksOnly,
    sortMode: (inst.sortMode === 'asc' || inst.sortMode === 'desc') ? inst.sortMode : 'orig',
    scrollPos: (typeof inst.scrollPos === 'number' && isFinite(inst.scrollPos)) ? Math.max(0, inst.scrollPos) : 0,
    meteor: normalizeMeteor(inst.meteor)
  });

  // 正文/标题都用主窗口渲染好的 HTML（同一套 renderMarkdown/tlRenderNotes/tlRenderInlineMarkdown 管线：
  //    正文含 [[cp:]]→✅、[[dl:]]→📅、checkbox、GFM 表格/清单/代码块等；标题含 <BIG> 等行内标签），此处只负责显示。
  //    同时把 ref 元数据（notes/src/…）缓存下来：来自外部 INCLUDE 文件的行程（草稿便利贴）本地解析不到，
  //    编辑/徽标/写回全靠这份 ref。
  let html = '', titleHtml = '';
  try {
    const res = (await ipcRenderer.invoke('sticky-note-html', { key: KEY, idx: IDX })) || {};
    noteSetBodyDocRev(res.docRev);
    html = (typeof res.html === 'string') ? res.html : '';
    titleHtml = (typeof res.titleHtml === 'string') ? res.titleHtml : '';
    rememberRefMeta(Object.assign({ key: KEY }, res));
  } catch (e) { html = ''; titleHtml = ''; }
  const ev = sourceEvent(KEY);
  if (!ev) { document.getElementById('title').textContent = '(找不到该便利贴)'; applyColor(); return; }

  renderMeta(ev);
  renderTags(ev);
  // 🆕 标题：优先用主窗口渲染好的 HTML（与列表行一致）；拿不到时退回纯文本（避免显示原始标签）
  const titleEl = document.getElementById('title');
  // 🆕 单段落 VIEW 贴：把段落名称＋条件摘要挂到标题 tooltip（多段落标题不挂，每段各自有 tooltip）。
  //   标题文字包进 .tt（no-drag）小洞：tooltip 只在文字上出现，标题栏其余仍是 drag 可拖动。
  const tip1 = (ev && typeof ev.titleTip === 'string' && ev.titleTip) ? ev.titleTip : '';
  setStickyTitle(titleEl, titleHtml, ev.title, tip1);
  // 🆕 移除 raw 原文兜底：便利贴正文即 checkbox，清光即空，留白＝正确终态；
  //    旧逻辑会把 notes 当未渲染 Markdown 源塞进正文（如 "- [ ] 11111"），属显示错误。
  noteSetBodyHtml(html);  // 折叠态已由主进程注入 HTML 的 checked 属性自带
  syncUndoneChecksFilter();
  noteApplyHighlight(); // 🆕 依當前定位詞重打高亮
  refreshNoteViewDisplay(); // 🆕 多段落 VIEW 便利贴：初始渲染后套用记忆的「顺序平铺／页签方式」与 active 段落
  // VIEW 贴排序已统一收口在 refreshNoteViewDisplay() 末尾（normalize → capture → apply）
  // 新便利贴默认淡黄纸底（仅当用户未手动改过色时）；不再继承事件色，保持纸质便利贴观感
  if (!inst.color) state.color = STICKY_DEF_BG;
  // 勾选框填充色跟随事件色（与日历渲染一致：.ev-md-check.done .ev-cb 用事件色）
  document.getElementById('note').style.setProperty('--ev-primary', ev.color || '#7c3aed');
  applyColor();
  applyContentFont();
  restoreScrollPos('init');   // 🆕 还原上次离开前的卷动位置（统一行为）
  noteDiagScroll('init:还原后');
  noteRendered = true;
  consumePendingFocusUnit();   // 🆕 消费「跳转到便利贴」顺带要定位+闪烁的小事件(群)

  // 🆕 最小化状态：收合成小卡（重测量确保窗口高度精确贴合）
  if (state.minimized) {
    document.getElementById('note').classList.add('minimized');
    const chx = collapsedH() || state.minH || 90;
    if (chx > 0) ipcRenderer.invoke('sticky-note-bounds', { key: KEY, idx: IDX, width: state.w, height: chx });
  }
  updateMinHandle();

  // 控件（分体/翻页共用：关闭/刷新/唤起主程式/最小化/改色/透明度/缩放 + 点击唤起主程式）
  setupControls();
}

// 🆕 顶部 × 的「关闭选项」二选一菜单（分体/翻页共用）。
//    菜单挂在 #note 外＋position:fixed（#note 有 overflow:hidden），坐标按视窗算并夹在窗口内。
//    这里只收/开「关闭选项」本身，不碰「编辑内容区块」浮层的关闭路径锁定。
function noteCloseMenuHide() {
  const cm = document.getElementById('noteCloseMenu');
  if (cm) cm.classList.remove('open');
}
function noteCloseMenuToggle() {
  const cm = document.getElementById('noteCloseMenu');
  const btn = document.getElementById('miClose');
  if (!cm || !btn) return;
  if (cm.classList.contains('open')) { noteCloseMenuHide(); return; }
  // 同一时间只留一套浮层菜单（☰ 主菜单＋五套右键菜单）
  const main = document.getElementById('menu');
  if (main) main.classList.remove('open');
  noteFindSameClose(); noteBlockMenuClose(); vsrGotoMenuClose(); noteTermMenuClose(); noteMenuIncludeClose();
  // 🆕 配色跟「当前这张便利贴」一致：--note-bg／--note-fg 只挂在 #note（applyColor/applyContentFont），
  //    本菜单在 #note 外继承不到 → 开窗瞬间从 #note 取一份；翻页换色后下次开窗自动跟着换。
  //    ⚠️ 刻意不把变量提到 :root：#note 外的 viewRuleModal 等浮层有自己的深底配色，
  //       继承便利贴字色会变成「深底深字」，不能为了一个菜单改全局主题。
  const noteEl = document.getElementById('note');
  if (noteEl) {
    const bg = noteEl.style.getPropertyValue('--note-bg');
    const fg = noteEl.style.getPropertyValue('--note-fg');
    if (bg) cm.style.setProperty('--note-bg', bg);
    if (fg) cm.style.setProperty('--note-fg', fg);
  }
  const r = btn.getBoundingClientRect();
  cm.classList.add('open');   // 先开才量得到尺寸（base 是 display:none）
  const mw = cm.offsetWidth || 190;
  const mh = cm.offsetHeight || 68;
  let left = r.left + r.width / 2 - mw / 2;
  let top = r.bottom + 4;
  if (left + mw > window.innerWidth - 4) left = window.innerWidth - mw - 4;
  if (left < 4) left = 4;
  if (top + mh > window.innerHeight - 4) top = Math.max(4, r.top - mh - 4);
  cm.style.left = String(Math.max(4, left)) + 'px';
  cm.style.top = String(Math.max(4, top)) + 'px';
  armEdgeHandlesAutoHide();
}

// 右上角 ☰ 下拉菜单：收纳全部操作（翻页◀▶ / 刷新 / 打开 / 颜色·透明度 / 最小化 / 关闭）
function setupControls() {
  const menu = document.getElementById('menu');
  const menuHandle = document.getElementById('noteMenuHandle');
  const closeMenu = () => { if (menu) menu.classList.remove('open'); };
  const undoneChecksButton = document.getElementById('miUndoneChecks');
  if (undoneChecksButton) undoneChecksButton.onclick = (e) => {
    e.stopPropagation();
    toggleUndoneChecksFilter();
  };
  // 🆕 关闭动作共用的「未存改动」守卫：两个选项都要先保住编辑中的内容，绝不静默丢弃。
  const ensureSavedBeforeClose = async () => {
    if (!(editMode && editDirty)) return true;
    const ok = window.confirm('内容有未保存的改动。\n\n确定＝保存后关闭\n取消＝不关闭');
    if (!ok) return false;
    return !!(await saveNoteEdit());
  };
  // scope='all'＝结束整个便利贴；其余＝主程式菜单请求关闭单张时沿用原确认文案。
  const confirmClose = async (scope) => {
    if (!await ensureSavedBeforeClose()) return false;
    if (scope === 'all') {
      return window.confirm('确定要关闭整个便利贴应用吗？\n\n将关闭所有便利贴窗口并结束本次显示；主程式保留，之后仍可从便利贴按钮重新开启。');
    }
    const message = IS_FLIP
      ? '确定要关闭 翻页模式的便利贴 窗口吗？\n\n关闭后将结束当前 翻页模式的便利贴 的显示。'
      : '确定要关闭这张便利贴吗？\n\n之后仍可从便利贴菜单重新开启。';
    return window.confirm(message);
  };
  ipcRenderer.on('sticky-note-close-request', async (event, payload) => {
    if (!payload || typeof payload.requestId !== 'string') return;
    flushScrollSave();   // 🆕 关窗前记下卷动位置（含翻页窗；此刻 KEY/IDX 还是这一张）
    const accepted = await confirmClose();
    try {
      await ipcRenderer.invoke('sticky-note-menu-close-result', {
        requestId: payload.requestId,
        accepted
      });
    } catch (error) {
      console.error('[StickyNote] 关闭便利贴失败:', error);
    }
  });
  if (menuHandle) menuHandle.onclick = (e) => {
    e.stopPropagation();
    if (!editMode) rereadStickyNoteTable(); // 按浮动按钮＝重新读表（编辑中有未保存改动时不覆盖）
    armEdgeHandlesAutoHide(); // 点击后从「此刻」重新计算 4 秒自动隐藏
    if (menu) menu.classList.toggle('open');
    if (menu && menu.classList.contains('open')) {
      // 🆕 開菜單＝清空搜尋，定位隨之強制關閉（內容消失→關；下次輸入再預設開）
      const s = document.getElementById('mStickySearch');
      if (s) s.value = '';
      noteSearchResetBox();      // 🔎 贴面那颗同步清：否则「框里还有字、画面已无高亮」两颗互相打脸
      menuSearchQuery = '';
      menuLocateOn = false;
      menuLastQueryEmpty = true;
      NOTE_HL = '';
      noteApplyHighlight();
      menuSyncLocate();
      loadStickyMenuNotes();
      loadCardWindowList();   // ★ 2026-12-25：菜单打开时刷新独立视窗清单
      syncMeteorControls();   // 🆕 菜单打开时把当前便利贴的外框流星状态反映到控制项
    }
  };
  ipcRenderer.on('sticky-note-catalog-updated', () => {
    if (menu && menu.classList.contains('open')) loadStickyMenuNotes();
  });
  // 点击菜单与右上角手柄以外任意处（含便利贴本体）关闭菜单
  document.addEventListener('click', (e) => {
    if (!menu || !menu.classList.contains('open')) return;
    if (menu.contains(e.target) || (menuHandle && menuHandle.contains(e.target))) return;
    closeMenu();
  }, true);
  // 🆕 顶部 × 不再直接关：先给「结束整个便利贴 / 只关当前页面」二选一。
  //    两个选项都先 flushScrollSave，避免关掉前丢掉这一张的卷动位置。
  document.getElementById('miClose').onclick = (e) => {
    e.stopPropagation();
    noteCloseMenuToggle();
  };
  const closeChoiceMenu = document.getElementById('noteCloseMenu');
  if (closeChoiceMenu) closeChoiceMenu.onclick = async (e) => {
    const item = e.target.closest && e.target.closest('.nami[data-act]');
    if (!item) return;
    e.stopPropagation();
    const act = item.getAttribute('data-act');
    noteCloseMenuHide();
    flushScrollSave();
    if (act === 'close-all') {
      if (!await confirmClose('all')) return;
      ipcRenderer.invoke('close-sticky-notes');
    } else if (act === 'close-page') {
      if (!await ensureSavedBeforeClose()) return;
      // ⚠️ 翻页窗的 order-updated 在 editMode 会刻意不重绘（避免抢画面）；但这一页已被移出，
      //    若还停在编辑模式，画面会一直显示已经关掉的贴 → 先正规退出编辑模式再发关页请求。
      if (IS_FLIP && editMode) await setEditMode(false);
      // 翻页模式：主进程把这一页自 order 移出并记进 flipHidden → order-updated 自动翻到相邻页；
      // 分体模式：只关掉这一个窗口。两者都不会删除行程资料，清单里仍可再开启。
      ipcRenderer.invoke('sticky-note-close-page', { key: KEY, idx: IDX });
    }
  };
  // 重新读表：请求主进程重读 calendar.md 并把最新事件内容经 sticky-note-refresh → applyNoteContent 落渲染。
  // 2026-11-24：按下就先给讯息；任何异常／超时都要给讯息，绝不能静默无反应。
  function rereadStickyNoteTable() {
    showStickyRefreshFeedback('🔄 已收到刷新指令，正在重新读取 calendar.md…', false, 'info');
    try {
      const ev = sourceEvent(KEY);
      const requestId = 'sticky-refresh-' + Date.now() + '-' + (++stickyRefreshSeq);
      activeStickyRefreshId = requestId;
      if (stickyRefreshWatchdogTimer) clearTimeout(stickyRefreshWatchdogTimer);
      stickyRefreshWatchdogTimer = setTimeout(() => {
        if (activeStickyRefreshId !== requestId) return;
        activeStickyRefreshId = '';
        showStickyRefreshFeedback(
          '⚠️ 刷新指令已送出，但 15 秒内没收到 Calendar 的完成回覆｜请确认 Calendar 已开启后重试',
          true, 'done-error'
        );
      }, 15000);
      ipcRenderer.send('sticky-note-refresh-request', {
        requestId,
        key: KEY, idx: IDX,
        title: (document.getElementById('title').textContent || '').replace(/\s+/g, ' ').trim(),
        date: ev ? ev.date : ''
      });
    } catch (err) {
      if (stickyRefreshWatchdogTimer) clearTimeout(stickyRefreshWatchdogTimer);
      activeStickyRefreshId = '';
      showStickyRefreshFeedback(
        '⚠️ 刷新指令执行失败｜' + (err && err.message ? err.message : String(err)),
        true, 'done-error'
      );
    }
  }
  const refreshStickyNote = (e) => {
    e.stopPropagation();
    if (e.preventDefault) e.preventDefault();
    closeMenu();
    // 🆕 手动按 🔄 ＝使用者明确要重新采信远端 → 先解除「本地权威」保护，再刷新
    try { clearAuthWriteGuard(KEY); } catch (err) {
      showStickyRefreshFeedback(
        '⚠️ 刷新前置处理失败｜' + (err && err.message ? err.message : String(err)),
        true, 'done-error'
      );
      return;
    }
    rereadStickyNoteTable();
    armEdgeHandlesAutoHide(); // 点击后从「此刻」重新计算 4 秒自动隐藏
  };
  const refreshBtn = document.getElementById('noteRefreshHandle');
  // 用捕获阶段监听，避免既有 onclick 被别处覆盖后完全没反应；按下瞬间先给可见反馈。
  // setupControls() 在分体与翻页初始化都会走到；避免重复绑定导致一次点击发两次刷新。
  if (refreshBtn && !refreshBtn.dataset.gpRefreshBound) {
    refreshBtn.dataset.gpRefreshBound = '1';
    refreshBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      showStickyRefreshFeedback('🔄 已按下刷新按钮，正在处理…', false, 'info');
    }, true);
    refreshBtn.addEventListener('click', refreshStickyNote, true);
  }
  ipcRenderer.on('sticky-note-refresh-result', (event, result) => {
    if (!result || result.requestId !== activeStickyRefreshId) return;
    if (stickyRefreshWatchdogTimer) { clearTimeout(stickyRefreshWatchdogTimer); stickyRefreshWatchdogTimer = null; }
    activeStickyRefreshId = '';
    const detail = result.message || (result.success
      ? '已重新同步 ' + result.count + ' 张便利贴。'
      : '未收到进一步说明，请重试。');
    const at = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    showStickyRefreshFeedback(
      (result.success ? '✅ 便利贴刷新完成｜' : '⚠️ 便利贴刷新未完成｜') + detail + '｜' + at,
      !result.success,
      result.success ? 'done-success' : 'done-error'
    );
  });
  document.getElementById('miCalendar').onclick = (e) => { e.stopPropagation(); closeMenu(); ipcRenderer.invoke('activate-main-window'); };
  // 📜 滚动：唤起主程式并滚动定位到该行程（不打开编辑框）
  document.getElementById('miCalendarScroll').onclick = (e) => {
    e.stopPropagation(); closeMenu();
    const at = noteFirstVisibleLine();   // 🆕 把便利贴当前第一行带给 calendar，滚到同一处
    ipcRenderer.invoke('wake-main-from-note', { key: KEY, action: 'scroll', line: at }).catch(() => {});
  };
  // ✎ 检视行程：与「双击便利贴 / 点标题栏」同一条管线（wake-main-from-note → open-sticky-event → tlOpenEventForm）。
  //    被 include 的外部档行程（ev.ro）现在不再被主程式 toast 拒绝，会开成「查看行程（只读）」窗体。
  //    VIEW 投影贴没有单一来源行程，该按钮由 CSS 收起（#note.view-note #miEditEvent）。
  const editEventBtn = document.getElementById('miEditEvent');
  if (editEventBtn) editEventBtn.onclick = (e) => { e.stopPropagation(); closeMenu(); ipcRenderer.invoke('wake-main-from-note', { key: KEY }); };
  // 🆕 ＋ 新建便利贴：在便利贴窗内直接开浮层（选 include 档 + 填标题）→ sticky-note-create 写盘。
  //    不走 Calendar 表单：用户的要求是「不要我自己再去 Calendar 建一遍」，字段框架由 Calendar 那边算。
  document.getElementById('miNewNote').onclick = (e) => {
    e.stopPropagation();
    closeMenu();
    openNewNoteDialog();
  };
  // 🆕 ＋ 建立 calendar 档案：开浮层（前缀固定 calendar-，输入后缀）→ sticky-note-create-calendar 落盘
  document.getElementById('miNewCalendar').onclick = (e) => {
    e.stopPropagation();
    closeMenu();
    openNewCalDialog();
  };
  // 🗑 删除便利贴：把当前这张对应的行程从来源档（include 档或 calendar.md）移除。
  //   删除是破坏性的、不可恢复 → 先 confirm；参数带 title/date/src 让渲染端精确定位要删的块。
  //   来源档判定靠 refMeta（主程式推来的元数据缓存）：src 空＝calendar.md 正式档，非空＝include 档。
  document.getElementById('miDeleteNote').onclick = (e) => {
    e.stopPropagation();
    closeMenu();
    const meta = refMeta.get(KEY) || {};
    const src = String(meta.src || '');
    const title = String(meta.title || '');
    const date = String(meta.date || '');
    const srcLabel = src ? ('（来源：' + src + '）') : '（来源：calendar.md）';
    const name = title || KEY;
    if (typeof window.confirm !== 'function' || !window.confirm('确定删除便利贴「' + name + '」' + srcLabel + ' 吗？\n\n删除后该行程将从来源文件中移除，不可恢复。')) return;
    ipcRenderer.invoke('sticky-note-delete', {
      key: KEY, idx: IDX,
      ev: { title: title, date: date, src: src }
    }).then((r) => {
      if (r && r.ok) {
        showStickyRefreshFeedback('已删除便利贴「' + name + '」', false);
        // 翻页模式：翻页窗是整段会话，不关窗；order-updated 会自动把当前页 clamp 到相邻张。
        // 分体模式：直接关掉这张（它对应的行程已不在来源档，留着是幽灵）。
        if (!IS_FLIP) ipcRenderer.invoke('sticky-note-close', { key: KEY, idx: IDX });
      } else {
        showStickyRefreshFeedback('删除失败：' + ((r && r.error) || '未知错误'), true);
      }
    }).catch((err) => {
      showStickyRefreshFeedback('删除失败：' + (err && err.message ? err.message : err), true);
    });
  };
  // 浮层交互：Enter 建立 · Esc 取消 · 点背罩取消（与「发邮件」浮层同一手感）
  {
    const nnCreate = document.getElementById('nnCreateBtn');
    const nnCancel = document.getElementById('nnCancelBtn');
    const nnOv = document.getElementById('newNoteOv');
    const nnTitle = document.getElementById('nnTitle');
    if (nnCreate) nnCreate.onclick = (e) => { e.stopPropagation(); submitNewNote(); };
    if (nnCancel) nnCancel.onclick = (e) => { e.stopPropagation(); closeNewNoteDialog(); };
    if (nnOv) {
      nnOv.onclick = (e) => { if (e.target === nnOv) closeNewNoteDialog(); };
      nnOv.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229) return;   // IME 组字中不拦
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeNewNoteDialog(); return; }
        if (e.key === 'Enter') {
          const t = e.target;
          if (t && t.id === 'nnFile') return;              // 下拉里的 Enter 不当作建立
          e.preventDefault();
          e.stopPropagation();
          submitNewNote();
        }
      }, true);
    }
    if (nnTitle) nnTitle.addEventListener('input', () => setNewNoteHint('Enter 建立 · Esc 取消；建好后会立刻出现在便利贴里，可继续编辑内容', false));
  }
  // 🆕 建立 calendar 档案浮层交互：Enter 建立 · Esc 取消 · 点背罩取消（与「新建便利贴」浮层同一手感）
  {
    const ncCreate = document.getElementById('ncCreateBtn');
    const ncCancel = document.getElementById('ncCancelBtn');
    const ncOv = document.getElementById('newCalOv');
    const ncSuffix = document.getElementById('ncSuffix');
    if (ncCreate) ncCreate.onclick = (e) => { e.stopPropagation(); submitNewCal(); };
    if (ncCancel) ncCancel.onclick = (e) => { e.stopPropagation(); closeNewCalDialog(); };
    if (ncOv) {
      ncOv.onclick = (e) => { if (e.target === ncOv) closeNewCalDialog(); };
      ncOv.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229) return;   // IME 组字中不拦
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeNewCalDialog(); return; }
        if (e.key === 'Enter' && e.target && e.target.id === 'ncSuffix') {
          e.preventDefault();
          e.stopPropagation();
          submitNewCal();
        }
      }, true);
    }
    if (ncSuffix) ncSuffix.addEventListener('input', () => setNewCalHint('Enter 建立 · Esc 取消；文件建立在当前 calendar 同目录，可在 Calendar 中独立打开', false));
  }
  // 📝 唤起 TodoList（Gallery 独立模式，等同 ./start.sh --todolist）：主窗切到 todolist 并显示
  document.getElementById('miOpenTodolist').onclick = (e) => { e.stopPropagation(); closeMenu(); ipcRenderer.invoke('open-todolist-from-note'); };
  // 🤖 唤起 AI 智能控制台（主程序，等同 ./start.sh）：主窗切到 crawler-window 并显示
  document.getElementById('miOpenAiConsole').onclick = (e) => { e.stopPropagation(); closeMenu(); ipcRenderer.invoke('open-ai-console-from-note'); };
  // 🧩 自定义 VIEW 便利贴设定维护作业：开独立维护窗（规则窗不依赖这张贴是谁，投影贴里也照样能开）
  document.getElementById('miViewRules').onclick = (e) => { e.stopPropagation(); closeMenu(); ipcRenderer.invoke('vsr-open'); };
  // 📧 发邮件：收件人浮层 → 直调本机邮件服务（sendStickyEmail）
  document.getElementById('miEmail').onclick = (e) => { e.stopPropagation(); closeMenu(); openStickyEmailDialog(); };
  // 📥📤 设定备份：可携 JSON（与手机 LITE 互通；主进程负责选档／确认／写入并即时套用）
  const importSettingsBtn = document.getElementById('miImportSettings');
  if (importSettingsBtn) importSettingsBtn.onclick = async (e) => {
    e.stopPropagation();
    closeMenu();
    try {
      const r = await ipcRenderer.invoke('sticky-notes-import-settings');
      if (!r || r.canceled) return;
      showStickyRefreshFeedback(r.ok
        ? '已载入设定：套用 ' + r.applied + ' 张（JSON 共 ' + r.notes + ' 项，本档符合 ' + r.matched + ' 项）'
        : ('载入设定失败：' + (r.error || '未知错误')), !r.ok);
    } catch (err) {
      showStickyRefreshFeedback('载入设定失败：' + ((err && err.message) || err), true);
    }
  };
  const exportSettingsBtn = document.getElementById('miExportSettings');
  if (exportSettingsBtn) exportSettingsBtn.onclick = async (e) => {
    e.stopPropagation();
    closeMenu();
    try {
      const r = await ipcRenderer.invoke('sticky-notes-export-settings');
      if (!r || r.canceled) return;
      showStickyRefreshFeedback(r.ok
        ? '已汇出设定：' + r.path + '（' + r.notes + ' 项样式、' + r.hidden + ' 项关闭）'
        : ('汇出设定失败：' + (r.error || '未知错误')), !r.ok);
    } catch (err) {
      showStickyRefreshFeedback('汇出设定失败：' + ((err && err.message) || err), true);
    }
  };
  const stickyList = document.getElementById('mStickyList');
  if (stickyList) stickyList.onclick = async (e) => {
    const target = e.target instanceof Element ? e.target : null;
    const stateButton = target && target.closest('button[data-action="toggle"][data-key]');
    const row = target && target.closest('.m-sticky-item');
    const itemButton = row && row.querySelector('button[data-action="show"][data-key]');
    const button = stateButton || itemButton;
    if (!button) return;
    e.stopPropagation();
    try {
      const note = { key: button.dataset.key, idx: Number(button.dataset.idx) || 0 };
      if (stateButton) {
        const result = await ipcRenderer.invoke('toggle-sticky-note', note);
        if (result && result.success) await loadStickyMenuNotes();
        return;
      }
      closeMenu();
      let result = await ipcRenderer.invoke('focus-sticky-note', note);
      if (!result || !result.success) {
        result = await ipcRenderer.invoke('toggle-sticky-note', note);
        if (result && result.success) await ipcRenderer.invoke('focus-sticky-note', note);
      }
    } catch (error) {
      console.error('[StickyNote] 显示便利贴失败:', error);
    }
  };
  loadStickyMenuNotes();
  document.getElementById('noteMinHandle').onclick = (e) => {
    e.stopPropagation();
    if (!editMode) rereadStickyNoteTable(); // 按浮动按钮＝重新读表
    armEdgeHandlesAutoHide(); // 点击后从「此刻」重新计算 4 秒自动隐藏
    toggleMinimize();
  };
  document.getElementById('miCfg').onclick = (e) => {
    e.stopPropagation();
    const cfg = document.getElementById('mCfg');
    if (cfg) cfg.classList.toggle('open');
  };
  document.getElementById('miZoomIn').onclick = (e) => { e.stopPropagation(); changeFontScale(0.1); };
  document.getElementById('miZoomOut').onclick = (e) => { e.stopPropagation(); changeFontScale(-0.1); };
  // 显示模式（分体 / 翻页）：请求主进程转发给主程式统一切换（记忆 + 重开）
  document.getElementById('miModeSplit').onclick = (e) => { e.stopPropagation(); requestStickyDisplayMode('split'); };
  document.getElementById('miModeFlip').onclick = (e) => { e.stopPropagation(); requestStickyDisplayMode('flip'); };
  syncModeSeg();
  // 内容模式由左下角浮动手柄切换；编辑模式直接改事件原始 Markdown（notes）
  document.getElementById('noteModeHandle').onclick = (e) => {
    e.stopPropagation();
    armEdgeHandlesAutoHide(); // 点击后从「此刻」重新计算 4 秒自动隐藏
    setEditMode(!editMode); // 左下角把手＝纯模式切换（渲染 ⇄ 编辑），不做重读（避免与刷新按钮混淆、且不打断刚进入的编辑）
  };
  syncEditSeg();
  const editArea = document.getElementById('editArea');
  if (editArea) {
    // 🆕 手动保存制：输入只标记「未保存」，不再自动落盘（避免打断思路、浪费 IO）
    editArea.addEventListener('input', () => { editDirty = true; markEditDirty(true); refreshDoneFoldChip(); });
    // ★ v378：Enter 换行时锁住游标在画面中的位置——只允许下移一行；已在底部则只上推刚好可见。
    editArea.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      const ta = e.currentTarget;
      const cs = getComputedStyle(ta);
      const fs = parseFloat(cs.fontSize) || 13;
      const lhRaw = cs.lineHeight;
      const lineH = (!lhRaw || lhRaw === 'normal') ? fs * 1.2
        : (String(lhRaw).indexOf('px') >= 0 ? parseFloat(lhRaw) : parseFloat(lhRaw) * fs);
      const caretLine = () => String(ta.value || '').slice(0, ta.selectionStart).split('\n').length - 1;
      const topOf = (n) => {
        const real = (typeof editAreaGutter !== 'undefined' && editAreaGutter.lineTop)
          ? editAreaGutter.lineTop(n) : -1;
        return real >= 0 ? real : (parseFloat(cs.paddingTop) || 0) + n * lineH;
      };
      const beforeScroll = ta.scrollTop;
      const beforeY = topOf(caretLine()) - beforeScroll;
      const nearBottom = beforeY > ta.clientHeight - lineH * 3;
      requestAnimationFrame(() => {
        const afterTop = topOf(caretLine());
        let want = beforeScroll;
        if (nearBottom) want = Math.max(beforeScroll, afterTop - ta.clientHeight + lineH * 2);
        if (ta.scrollTop !== want) ta.scrollTop = want;
      });
    });
    // 编辑区不触发「点击唤起主程式」/ 双击跳转
    editArea.addEventListener('click', (e) => e.stopPropagation());
    editArea.addEventListener('dblclick', (e) => e.stopPropagation());
  }
  // 🆕 已完成 checkbox 折叠切换（mousedown 阻止默认 → 不抢走编辑框焦点）
  const foldChip = document.getElementById('editFoldChip');
  if (foldChip) {
    foldChip.addEventListener('mousedown', (e) => e.preventDefault());
    foldChip.addEventListener('click', (e) => { e.stopPropagation(); toggleDoneFold(); });
  }
  // 🆕 2027-01-01：花刮号配对高亮开关（编辑框 chip ＋ 区块浮层按钮共用 noteSetBracketMatch）
  const bracketChip = document.getElementById('editBracketChip');
  if (bracketChip) {
    bracketChip.addEventListener('mousedown', (e) => e.preventDefault());   // 不抢编辑框焦点（与 foldChip 同口径）
    bracketChip.addEventListener('click', (e) => { e.stopPropagation(); noteSetBracketMatch(!noteBracketMatchOn); });
  }
  const bracketBtn = document.getElementById('bracketMatchButton');
  if (bracketBtn) {
    bracketBtn.addEventListener('click', (e) => { e.stopPropagation(); noteSetBracketMatch(!noteBracketMatchOn); });
  }
  // 🆕 2027-01-01：花刮号配对徽标开关（编辑框 chip ＋ 区块浮层按钮共用 noteSetIndentGuides）
  const indentChip = document.getElementById('editIndentChip');
  if (indentChip) {
    indentChip.addEventListener('mousedown', (e) => e.preventDefault());   // 不抢编辑框焦点（与 foldChip 同口径）
    indentChip.addEventListener('click', (e) => { e.stopPropagation(); noteSetIndentGuides(!noteIndentGuidesOn); });
  }
  const indentBtn = document.getElementById('indentGuidesButton');
  if (indentBtn) {
    indentBtn.addEventListener('click', (e) => { e.stopPropagation(); noteSetIndentGuides(!noteIndentGuidesOn); });
  }
  // ⌘S / Ctrl+S 手动保存（编辑模式）；＋☐ 浮层打开时＝确认加入（焦点在 textarea 时由其自身 keydown 处理，这里兜底焦点在浮层外的情况）；本窗口无应用菜单，不会被系统抢走
  window.addEventListener('keydown', (e) => {
    // 🆕 三下 Shift 标示浮层打开中：Esc 只收回浮层（回到编辑框），⌘S／翻页等一律不下传，
    //    否则焦点在浮栏输入框里按 ⌘S 会连带走 confirmAddCheck() 把便利贴存盘。
    if (noteMarkerIsOpen()) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); noteMarkerClose(true); }
      // 🆕 清单态：↑↓ 在标示项目间移动（到端点循环）。表单态由 noteMarkerListItems() 挡掉——
      //    那里 ↑↓ 属于 textarea／date／select 自身，抢了就变成「按上下键填不进去日期」。
      //    守卫同翻页键口径（修饰键、输入法组字中一律不动）。
      else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing) {
        if (noteMarkerStepItem(e.key === 'ArrowDown' ? 1 : -1)) { e.preventDefault(); e.stopPropagation(); }
      }
      return;
    }
    const acMenu = document.getElementById('noteAddCheckMenu');
    if (acMenu && acMenu.classList.contains('open') && e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation(); closeAddCheckMenu(); return;
    }
    const acOv = document.getElementById('addCheckOv');
    if (acOv && acOv.classList.contains('show')) {
      if ((e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); e.stopPropagation(); confirmAddCheck(); }
      else if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        // 🆕 只有「编辑内容区块」下方的「关闭」按钮能关窗：Esc 一律不关闭
        //    （决策条已显示时仍收回提问、留在编辑，这不是关闭动作）
        const bar = document.getElementById('addCheckUnsavedBar');
        if (bar && bar.style.display !== 'none') { hideAddCheckUnsavedBar(); focusAddCheckInput(); }
      }
      return;
    }
    // 📧 发邮件浮层打开中：Enter/Esc 已由输入框自身 keydown 处理；此处兜底焦点不在输入框的
    //    Esc，并挡住翻页 ←/→ 等快捷键（与 addCheckOv 同优先级）
    const emailOv = document.getElementById('emailOv');
    if (emailOv && emailOv.classList.contains('show')) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeStickyEmailDialog(); }
      return;
    }
    if (!editMode) return;
    if ((e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'S')) {
      e.preventDefault();
      e.stopPropagation();
      saveNoteEdit();
    }
  });
  document.getElementById('swatches').innerHTML = PALETTE.map(c => '<span class="sw" data-color="' + c + '" style="background:' + c + '"></span>').join('');
  document.getElementById('swatches').onclick = (e) => {
    const c = e.target.getAttribute && e.target.getAttribute('data-color');
    if (!c) return;
    state.color = c; applyColor(); persist(); // 选色后保持菜单展开，便于继续调透明度
  };
  const op = document.getElementById('opacity');
  op.value = String(state.opacity);
  document.getElementById('opacityVal').textContent = state.opacity + '%';
  op.oninput = () => { state.opacity = +op.value; document.getElementById('opacityVal').textContent = state.opacity + '%'; applyColor(); };
  op.onchange = persist;
  // 字体颜色 / 字重（收纳于「背景色 / 透明度」子区）
  document.getElementById('textSwatches').innerHTML = TEXT_PALETTE.map(c => '<span class="sw" data-color="' + c + '" style="background:' + c + '"></span>').join('');
  document.getElementById('textSwatches').onclick = (e) => {
    const c = e.target.getAttribute && e.target.getAttribute('data-color');
    if (!c) return;
    state.fontColor = c; applyContentFont(); syncTextAppearance(); persist(); // 保持菜单展开便于连调
  };
  document.querySelectorAll('#mCfg .m-wbtn').forEach(b => {
    b.onclick = (e) => { e.stopPropagation(); state.fontWeight = +b.getAttribute('data-w') || 400; applyContentFont(); syncTextAppearance(); persist(); };
  });
  // 🆕 外框流星飞绕：可展开子区（开/关 + 飞速/大小/形状/颜色/焰尾）
  const miMeteor = document.getElementById('miMeteor');
  if (miMeteor) miMeteor.onclick = (e) => {
    e.stopPropagation();
    const cfg = document.getElementById('mMeteorCfg');
    if (cfg) cfg.classList.toggle('open');
  };
  const miMeteorToggle = document.getElementById('miMeteorToggle');
  if (miMeteorToggle) miMeteorToggle.onclick = (e) => { e.stopPropagation(); toggleMeteor(); };
  const mSp = document.getElementById('mMeteorSpeed');
  if (mSp) mSp.oninput = () => { const v = +mSp.value; const el = document.getElementById('mMeteorSpeedVal'); if (el) el.textContent = '每圈 ' + v + ' 秒'; setMeteor({ speed: v }); };
  const mSz = document.getElementById('mMeteorSize');
  if (mSz) mSz.oninput = () => { const v = +mSz.value; const el = document.getElementById('mMeteorSizeVal'); if (el) el.textContent = v + '°'; setMeteor({ size: v }); };
  const mFl = document.getElementById('mMeteorFlame');
  if (mFl) mFl.oninput = () => { const v = +mFl.value; const el = document.getElementById('mMeteorFlameVal'); if (el) el.textContent = v + 'px'; setMeteor({ flame: v }); };
  const mSh = document.getElementById('mMeteorShape');
  if (mSh) mSh.querySelectorAll('button[data-shape]').forEach(b => {
    b.onclick = (e) => { e.stopPropagation(); setMeteor({ shape: b.getAttribute('data-shape') || 'comet' }); };
  });
  const mCol = document.getElementById('mMeteorColor');
  if (mCol) mCol.oninput = () => setMeteor({ color: mCol.value, follow: false });
  const mFol = document.getElementById('mMeteorFollow');
  if (mFol) mFol.onchange = () => setMeteor({ follow: !!mFol.checked });
  const mRb = document.getElementById('mMeteorRainbow');
  if (mRb) mRb.onchange = () => setMeteor({ rainbow: !!mRb.checked });
  // 🆕 卷动位置记忆：body 卷动时节流记下位置（下次开窗／翻回来还原）
  const scrollBodyEl = document.getElementById('body');
  if (scrollBodyEl) {
    scrollBodyEl.addEventListener('scroll', scheduleScrollSave, { passive: true });
    // 🆕 勾选保护窗只被「真实用户输入」解除；程序性 scrollTop 写入不解除
    ['wheel', 'touchmove', 'pointerdown'].forEach((ev) => scrollBodyEl.addEventListener(ev, noteUserScrollUnlock, { passive: true }));
  }
  notifyBindControls();   // 🆕 启动通知的「✕ 关闭」钮
  syncMeteorControls();
  // 🎨 自选色（调色盘）：两块色板末尾各加一个「自选色」彩虹圆点，内嵌透明 input[type=color]；
  //    input＝拖动调色盘实时预览，change＝收盘后落盘。色值统一转大写（与 PALETTE 一致）。
  function addCustomSwatch(boxId, getCur, onInput, onCommit) {
    const box = document.getElementById(boxId);
    if (!box) return null;
    const wrap = document.createElement('span');
    wrap.className = 'sw sw-custom';
    wrap.title = '自选色（调色盘）';
    const inp = document.createElement('input');
    inp.type = 'color';
    inp.value = getCur();
    inp.addEventListener('input', () => onInput(String(inp.value).toUpperCase()));
    inp.addEventListener('change', () => onCommit(String(inp.value).toUpperCase()));
    wrap.appendChild(inp);
    box.appendChild(wrap);
    return wrap;
  }
  addCustomSwatch('swatches',
    () => (/^#[0-9a-fA-F]{6}$/.test(state.color) ? state.color : STICKY_DEF_BG),
    (c) => { state.color = c; applyColor(); },
    () => { persist(); syncCustomSwatchActive(); });
  addCustomSwatch('textSwatches',
    () => (/^#[0-9a-fA-F]{6}$/.test(state.fontColor) ? state.fontColor : STICKY_DEF_FG),
    (c) => { state.fontColor = c; applyContentFont(); },
    () => { persist(); syncTextAppearance(); });
  syncTextAppearance();
  document.getElementById('menu').addEventListener('pointerdown', e => e.stopPropagation());
  document.getElementById('rz').addEventListener('pointerdown', startResize);
  // 🆕 ＋☐ 加入子事件：meta 内按钮用事件委托（innerHTML 每次重绘），浮层 ⌘S 加入、Esc 取消（Enter＝换行）
  const ov = document.getElementById('addCheckOv');
  const metaEl = document.getElementById('meta');
  if (metaEl) metaEl.addEventListener('click', (e) => {
    if (e.target.closest('.note-undone-filter')) { e.stopPropagation(); toggleUndoneChecksFilter(); return; }
    if (e.target.closest('.note-addcheck')) { e.stopPropagation(); toggleAddCheckMenu(); }
  });
  // 🆕 ＋☐ 下拉选单：三个项目分别开子事件／表格／自由文本；点选单外任意处或 Esc 收起
  const addCheckMenu = document.getElementById('noteAddCheckMenu');
  if (addCheckMenu) {
    addCheckMenu.addEventListener('click', (e) => {
      const item = e.target.closest('.nami');
      if (!item) return;
      e.stopPropagation();
      const act = item.getAttribute('data-act');
      closeAddCheckMenu();
      if (act === 'table') openAddTable();
      else if (act === 'text') openAddFreeText();
      else openAddCheck();
    });
    addCheckMenu.addEventListener('pointerdown', (e) => e.stopPropagation());
    addCheckMenu.addEventListener('dblclick', (e) => e.stopPropagation());
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('#noteAddCheckMenu, .note-addcheck')) return;
    closeAddCheckMenu();
  }, true);
  // 🆕 误触背罩绝不关窗：只有下方「关闭」按钮能关；点背罩只把焦点还给编辑框，继续打字
  if (ov) ov.addEventListener('click', (e) => {
    if (e.target !== ov) return;
    e.stopPropagation();
    focusAddCheckInput();
  });
  const acInput = document.getElementById('addCheckInput');
  if (acInput) {
    acInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      // 🆕 IME 铁律：输入法组字时的 Enter（选用候选字）绝不能当成「加入」/确认
      if (e.isComposing || e.keyCode === 229) return;
      if ((e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); confirmAddCheck(); }
      // ⚠️ 回车＝换行，不再「回车直接加入」：与「编辑小圆点」打开的是同一个浮层，必须同一手感。
      //    以前回车会立刻加入并清空输入框（多行被打断、输入法选字也被截断），2026-10-22 用户回馈。
      //    加入改由 ⌘S／「保存」按钮触发（两条路径都不会关窗，可继续输入）。
      // 🆕 Esc 不关窗：只吃掉按键（上面已 stopPropagation），避免误触打断编辑
      else if (e.key === 'Escape') { e.preventDefault(); }
    });
    acInput.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
  // 🆕 弹层按钮行「复制｜保存｜关闭」：保存＝⌘S 同路径（confirmAddCheck），关闭＝Esc 同路径（requestCloseAddCheck，有改动会先问）
  const acSave = document.getElementById('saveCheckButton');
  if (acSave) acSave.onclick = (e) => { e.stopPropagation(); confirmAddCheck(); };
  // 🆕 2026-12-09：「保存并离开」＝ 先落盘成功才关闭（与拦截条「保存并关闭」同口径），
  //   保存失败／表格插入中等返回 false 的情况一律留在编辑画面，⛔不关窗、不丢内容。
  const acSaveLeave = document.getElementById('saveLeaveCheckButton');
  if (acSaveLeave) acSaveLeave.onclick = async (e) => {
    e.stopPropagation();
    hideAddCheckUnsavedBar();
    if (await confirmAddCheck()) closeAddCheck();
  };
  const acClose = document.getElementById('closeCheckButton');
  if (acClose) acClose.onclick = (e) => { e.stopPropagation(); requestCloseAddCheck(); };
  // 🆕「未保存改动」决策条：三选一（继续编辑＝安全默认 · 不保存关闭＝丢弃 · 保存并关闭＝先落盘成功才关）
  const acKeep = document.getElementById('addCheckKeepEditingButton');
  if (acKeep) acKeep.onclick = (e) => { e.stopPropagation(); hideAddCheckUnsavedBar(); focusAddCheckInput(); };
  const acDiscard = document.getElementById('addCheckDiscardButton');
  if (acDiscard) acDiscard.onclick = (e) => { e.stopPropagation(); closeAddCheck(); };
  const acSaveClose = document.getElementById('addCheckSaveCloseButton');
  if (acSaveClose) acSaveClose.onclick = async (e) => {
    e.stopPropagation();
    hideAddCheckUnsavedBar();
    if (await confirmAddCheck()) closeAddCheck();
  };
  if (ov) {
    ov.addEventListener('pointerdown', (e) => e.stopPropagation());
    // 浮层内双击选字（尤其表格网格的格子）不该把主窗体拉起来，与 editArea 同口径
    ov.addEventListener('dblclick', (e) => e.stopPropagation());
  }
  // 🆕 发邮件浮层：发送｜取消、点背罩关闭、Enter 发送 / Esc 取消（焦点在输入框时由其自身处理）
  const emailSendBtn = document.getElementById('emailSendBtn');
  if (emailSendBtn) emailSendBtn.onclick = (e) => { e.stopPropagation(); sendStickyEmail(); };
  const emailCancelBtn = document.getElementById('emailCancelBtn');
  if (emailCancelBtn) emailCancelBtn.onclick = (e) => { e.stopPropagation(); closeStickyEmailDialog(); };
  const emailOv = document.getElementById('emailOv');
  if (emailOv) {
    emailOv.addEventListener('click', (e) => { if (e.target === emailOv) closeStickyEmailDialog(); });
    emailOv.addEventListener('pointerdown', (e) => e.stopPropagation());
    emailOv.addEventListener('dblclick', (e) => e.stopPropagation());
  }
  const emailInput = document.getElementById('emailRecipientInput');
  if (emailInput) {
    emailInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); sendStickyEmail(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeStickyEmailDialog(); }
    });
    emailInput.addEventListener('focus', () => showEmailRecipientDropdown());
    emailInput.addEventListener('input', () => renderEmailRecipientDropdown());
    emailInput.addEventListener('blur', () => setTimeout(hideEmailRecipientDropdown, 150));
  }
  // 🆕 链接点击：本窗体没挂 preload → 没有 window.electronAPI，且主窗体那份委托监听住在这里收不到，
  //   必须自己接一份（项目规则：每个窗体各自复刻 handler）。分四种：
  //     exec:  → 主窗体渲染成 <a class="card-exec-link" data-exec-url>（刻意没有 href）→ shell.openExternal
  //     http(s)→ 主窗体走 openWebPreview 开 1400x900 独立预览窗；本窗体若不管，
  //              原生默认行为会「把便利贴自己导航到该网址」，页面挤在贴纸宽度里
  //              （2026-10-20 用户回馈：点〔执行mcpTest〕后画面没有完整展开）。
  //     a.card-cur-link（[文字](cur:URL)）例外：语义是「在本窗体就地开启」，与主窗体一致直接放行，
  //              主进程的护栏（guardStickyNoteNavigation）也为此放行 http/file 协议。
  //     file://图片 → 'open-image-window'（与主窗体同）；其它 file:// → 交系统默认程式，
  //              因为本窗体没有 renderMarkdown（正文是主窗体渲染好再传进来的 HTML），
  //              做不出主窗体那份「文档窗体」，只能退给系统开。
  //     #锚点  → 不拦，留给窗内原生片段滚动。
  const bodyClickEl = document.getElementById('body');
  if (bodyClickEl) bodyClickEl.addEventListener('click', (e) => {
    // ★ 2026-12-30：VIEW 虚拟行带 data-gp-view-key，直接请主进程 focus-sticky-note，⛔不走 gp-schedule-jump 的日期校验。
    const viewRef = e.target.closest && e.target.closest('.gp-schedule-ref[data-gp-view-key]');
    if (viewRef) {
      e.preventDefault();
      e.stopPropagation();
      const viewKey = String(viewRef.getAttribute('data-gp-view-key') || '');
      if (!viewKey) return;
      const titleText = (document.getElementById('title') || {}).textContent || '';
      const locate = noteLocateFromRef(viewRef);
      ipcRenderer.invoke('wake-main-from-note', {
        key: KEY, idx: IDX, action: 'gp-schedule-jump', targetUid: viewKey,
        scrollTop: currentScrollTop(),
        locate: locate ? Object.assign({}, locate, { uid: KEY }) : null,
        label: '便利贴「' + String(titleText).trim().slice(0, 24) + '」'
      }).catch((error) => console.error('[desktop-note] VIEW 便利贴跳转失败:', error));
      return;
    }
    const scheduleRef = e.target.closest && e.target.closest('.gp-schedule-ref[data-gp-schedule-uid]');
    if (scheduleRef) {
      e.preventDefault();
      e.stopPropagation();
      const targetUid = String(scheduleRef.getAttribute('data-gp-schedule-uid') || '');
      const targetTitle = String(scheduleRef.getAttribute('data-gp-schedule-title') || '').trim();
      const targetDate = String(scheduleRef.getAttribute('data-gp-schedule-date') || '').trim();
      if (targetTitle && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        noteRecordJumpHistory({
          action: 'gp-schedule-jump',
          fields: { title: targetTitle, date: targetDate, line: 1 }
        });
      }
      const titleText = (document.getElementById('title') || {}).textContent || '';
      const locate = noteLocateFromRef(scheduleRef);
      ipcRenderer.invoke('wake-main-from-note', {
        key: KEY, idx: IDX, action: 'gp-schedule-jump', targetUid,
        scrollTop: currentScrollTop(),
        locate: locate ? Object.assign({}, locate, { uid: KEY }) : null,
        label: '便利贴「' + String(titleText).trim().slice(0, 24) + '」'
      }).then((result) => {
        if (result && result.missing) console.warn('[desktop-note] 对应的便利贴目前未开启:', targetUid);
      }).catch((error) => console.error('[desktop-note] 日程便利贴跳转失败:', error));
      return;
    }
    // 🆕 2026-11-15：{NAME=X} 围栏名称胶囊左键 → 回主窗全局搜索同名围栏并跳转＋滚动＋闪烁。
    //    本窗体只负责显示＋点击（正文 HTML 由主窗渲染下发），全局索引/跳转都在主窗，故经 IPC 回去；
    //    与 wake-main-from-note 的 glossary action 同口径。stopPropagation 只包自己这一分支。
    const nameRef = e.target.closest && e.target.closest('.gp-name-ref[data-gp-name-ref]');
    if (nameRef) {
      e.preventDefault();
      e.stopPropagation();
      const nm = nameRef.getAttribute('data-gp-name-ref') || '';
      // 🆕 带来源 key/idx + 点击当时的滚动位置/标题：返回时要翻回这一张的这一处，清单里也要认得出。
      if (nm) {
        noteRecordGpJumpHistory(nm, false);   // ★ v373：名称胶囊写入历史定位讯息
        const titleText = (document.getElementById('title') || {}).textContent || '';
        ipcRenderer.invoke('wake-main-from-note', {
          key: KEY, idx: IDX, action: 'gp-name-jump', name: nm,
          scrollTop: currentScrollTop(),
          localUnit: noteLocalUnitFromRef(nameRef),   // 🆕 校准主窗用：本条引用所在小事件
          locate: noteLocateFromRef(nameRef),         // ★ 来源三栏：返回时按名称+日期+行号定位
          label: '便利贴「' + String(titleText).trim().slice(0, 24) + '」'
        }).catch(() => {});
      }
      return;
    }
    // 🆕 2026-11-22：{list TERM} 花刮号术语胶囊左键 → 回主窗跳到 TERM 围栏（等同名称跳转）。
    //   只认带 data-gp-term-nav 的（＝有围栏详细说明者）；右键仍走 TERM 术语菜单。
    const termNav = e.target.closest && e.target.closest('.tl-term-cap[data-gp-term-nav]');
    if (termNav) {
      e.preventDefault();
      e.stopPropagation();
      const tm = termNav.getAttribute('data-gp-term-nav') || '';
      if (tm) {
        noteRecordGpJumpHistory(tm, true);   // ★ v373：术语胶囊写入历史定位讯息
        const titleText = (document.getElementById('title') || {}).textContent || '';
        ipcRenderer.invoke('wake-main-from-note', {
          key: KEY, idx: IDX, action: 'gp-term-jump', name: tm,
          scrollTop: currentScrollTop(),
          localUnit: noteLocalUnitFromRef(termNav),
          locate: noteLocateFromRef(termNav),
          label: '便利贴「' + String(titleText).trim().slice(0, 24) + '」'
        }).catch(() => {});
      }
      return;
    }
    // 🆕 2026-11-22：{pmenu NAME/TERM} 选框旁的「定位」按钮 → 等同点击花刮号名称/术语胶囊。
    const pmenuNav = e.target.closest && e.target.closest('.gp-pmenu-nav-btn');
    // 🆕 2026-12-09：{enum} 的日程项目（STICKY/SCHEDULE）那颗「定位」钮同时带 gp-locate-go，
    //   必须让给下面 {locate} 的定位链（走 IPC gp-locate-jump），⛔不可在这里当名称/术语跳转并 return。
    if (pmenuNav && !pmenuNav.classList.contains('gp-locate-go')) {
      e.preventDefault();
      e.stopPropagation();
      if (pmenuNav.hidden) return;
      const nm = String(pmenuNav.getAttribute('data-nav-name') || '').trim();
      const box = pmenuNav.closest ? pmenuNav.closest('.gp-pmenu-box') : null;
      // ★ enum 的定位按钮把种类写在自身 data-nav-kind（TERM/NAME），pmenu 则写在结果框 data-gp-pmenu-kind。
      //   ⛔只读框属性会让 enum 的 TERM 项被当成 NAME → 误发 gp-name-jump → 「找不到围栏名称」。
      const navKind = String(pmenuNav.getAttribute('data-gp-pmenu-kind') || pmenuNav.getAttribute('data-nav-kind') ||
        (box && box.getAttribute('data-gp-pmenu-kind') || ''));
      const isTerm = navKind.toUpperCase() === 'TERM';
      if (nm) {
        noteRecordGpJumpHistory(nm, isTerm);   // ★ v373：选框「定位」同样写入历史
        const titleText = (document.getElementById('title') || {}).textContent || '';
        ipcRenderer.invoke('wake-main-from-note', {
          key: KEY, idx: IDX, action: isTerm ? 'gp-term-jump' : 'gp-name-jump', name: nm,
          scrollTop: currentScrollTop(),
          localUnit: noteLocalUnitFromRef(pmenuNav),
          locate: noteLocateFromRef(pmenuNav),
          label: '便利贴「' + String(titleText).trim().slice(0, 24) + '」'
        }).catch(() => {});
      }
      return;
    }
    // 🆕 2026-11-24：{whereuse TERM} 位置清单「定位」→ 回主窗记来源并跳到该命中位置。
    //   命中数据是主窗渲染时随 HTML 下发的（隐藏 data-gp-whereuse-hits），本窗体不重扫档案。
    const whereGo = e.target.closest && e.target.closest('.gp-whereuse-go[data-hit-idx]');
    if (whereGo) {
      e.preventDefault();
      e.stopPropagation();
      const box = whereGo.closest ? whereGo.closest('.gp-whereuse-box') : null;
      const boxNo = box ? (+box.getAttribute('data-gp-whereuse-box') || 0) : 0;
      const all = {};
      Array.prototype.forEach.call(document.querySelectorAll('[data-gp-whereuse-hits]'), (el) => {
        try {
          let o = JSON.parse(el.getAttribute('data-gp-whereuse-hits') || '{}');
          if (typeof gpWhereuseRehydrateLines === 'function') o = gpWhereuseRehydrateLines(o);
          // ★ payload 自 2026-11-24 起是 {hits:{boxNo:[...]}, corpus:[...]}；必须取 o.hits，
          //   不能把顶层键当 boxNo（否则 all[数字] 永远 undefined → 「找不到该位置的定位信息」）。兼容旧纯 map。
          const h = (o && o.hits) ? o.hits : o;
          Object.keys(h || {}).forEach((k) => { all[k] = h[k]; });
        } catch (_) {}
      });
      // ★ 若在抽屉里换过 TERM，本地重搜的结果缓存在 box 上，优先用它（payload 还是旧 TERM 的位置）。
      const live = box && box.__whereuseHits;
      const hit = (live || all[boxNo] || [])[+whereGo.getAttribute('data-hit-idx')];
      if (!hit) { showStickyRefreshFeedback('找不到该位置的定位信息', true); return; }
      const titleText = (document.getElementById('title') || {}).textContent || '';
      noteRecordJumpHistory({ action: 'gp-whereuse-jump', hit: hit });
      ipcRenderer.invoke('wake-main-from-note', {
        key: KEY, idx: IDX, action: 'gp-whereuse-jump', hit: hit,
        scrollTop: currentScrollTop(),
        localUnit: noteLocalUnitFromRef(whereGo),
        locate: noteLocateFromWhereuseRef(whereGo),
        label: '便利贴「' + String(titleText).trim().slice(0, 24) + '」'
      }).catch(() => {});
      return;
    }
    // 🆕 2026-11-30：{locate} 执行结果标示 → 与 whereuse/TERM/围栏链接同款「跳转层」：
    //   只发一次 wake-main-from-note，由主窗共享定位链同时驱动两端闪烁；⛔不在本窗另跑定位，
    //   否则会变成「便利贴闪完主窗才闪」。目标也不写手动定位点（record:false）。
    // 🆕 2026-12-19：宏定义徽标用专属 gp-macro-jump（不混进 gp-locate-go 的 box 序扫描），在此纳入同一委托
    const locateGo = e.target.closest && e.target.closest('.gp-locate-go[data-gp-locate-title], .gp-macro-jump[data-gp-locate-title]');
    if (locateGo) {
      e.preventDefault();
      e.stopPropagation();
      // 🆕 2026-12-27：{locate NAME/TERM} → 与 list NAME/TERM 胶囊同链回主窗（返回栈来源仍取 locate 指令行）。
      const locateKind = String(locateGo.getAttribute('data-gp-locate-kind') || '').toUpperCase();
      if (locateKind === 'NAME' || locateKind === 'TERM') {
        const name = String(locateGo.getAttribute('data-gp-locate-name') || '').trim();
        if (name) {
          const isTerm = locateKind === 'TERM';
          noteRecordGpJumpHistory(name, isTerm);
          const titleText = (document.getElementById('title') || {}).textContent || '';
          ipcRenderer.invoke('wake-main-from-note', {
            key: KEY, idx: IDX,
            action: isTerm ? 'gp-term-jump' : 'gp-name-jump', name: name,
            scrollTop: currentScrollTop(),
            localUnit: noteLocalUnitFromRef(locateGo),
            locate: noteLocateFromLocateRef(locateGo),
            label: '便利贴「' + String(titleText).trim().slice(0, 24) + '」'
          }).catch(() => {});
        }
        return;
      }
      const fields = {
        title: String(locateGo.getAttribute('data-gp-locate-title') || '').trim(),
        date: String(locateGo.getAttribute('data-gp-locate-date') || '').trim(),
        line: Number(locateGo.getAttribute('data-gp-locate-line'))
      };
      // 🆕 2026-12-19：宏定义徽标带 gpLocUid → 同名同日多份定义时精确定位
      const locUid = String(locateGo.getAttribute('data-gp-locate-uid') || '').trim();
      if (locUid) fields.uid = locUid;
      const goViewKey = String(locateGo.getAttribute('data-gp-view-key') || '').trim();
      if (goViewKey) {
        const titleText = (document.getElementById('title') || {}).textContent || '';
        ipcRenderer.invoke('wake-main-from-note', {
          key: KEY, idx: IDX, action: 'gp-schedule-jump', targetUid: goViewKey,
          scrollTop: currentScrollTop(),
          locate: noteLocateFromLocateRef(locateGo),
          label: '便利贴「' + String(titleText).trim().slice(0, 24) + '」'
        }).catch(() => {});
        return;
      }
      if (fields.title && /^\d{4}-\d{2}-\d{2}$/.test(fields.date) && Number.isInteger(fields.line) && fields.line > 0) {
        const titleText = (document.getElementById('title') || {}).textContent || '';
        noteRecordJumpHistory({ action: 'gp-locate-jump', fields: fields });
        ipcRenderer.invoke('wake-main-from-note', {
          key: KEY, idx: IDX, action: 'gp-locate-jump', fields: fields,
          scrollTop: currentScrollTop(),
          localUnit: noteLocalUnitFromRef(locateGo),
          locate: noteLocateFromLocateRef(locateGo),
          label: '便利贴「' + String(titleText).trim().slice(0, 24) + '」'
        }).catch(() => {});
      }
      // ⛔ 不再本地 noteLocateByFields：共享链会从主窗回送 focusUnit 同步闪这张贴。
      return;
    }
    const execLink = e.target.closest && e.target.closest('a.card-exec-link');
    if (execLink) {
      e.preventDefault();
      e.stopPropagation();
      const url = execLink.getAttribute('data-exec-url') || '';
      if (!url) { showStickyRefreshFeedback('该链接没有可执行的地址', true); return; }
      ipcRenderer.invoke('openExternalBrowser', url)
        .then((result) => {
          if (result && result.success === false) showStickyRefreshFeedback('执行失败：' + (result.error || '未知错误'), true);
        })
        .catch((error) => showStickyRefreshFeedback('执行失败：' + (error && error.message ? error.message : error), true));
      return;
    }
    const link = e.target.closest && e.target.closest('a[href]');
    if (!link) return;
    if (link.classList && link.classList.contains('card-cur-link')) return; // cur:＝就地导航，与主窗体一致
    const href = (link.getAttribute('href') || '').trim();
    if (/^https?:\/\//i.test(href)) {
      e.preventDefault();
      e.stopPropagation();
      ipcRenderer.invoke('open-web-preview', href)
        .catch((error) => showStickyRefreshFeedback('开启网页预览失败：' + (error && error.message ? error.message : error), true));
      return;
    }
    if (/^file:\/\//i.test(href)) {
      e.preventDefault();
      e.stopPropagation();
      const label = (link.textContent || '').trim();
      if (/\.(png|jpe?g|gif|webp|bmp|svg|ico|avif)(?:[?#].*)?$/i.test(href)) {
        ipcRenderer.invoke('open-image-window', { src: href, title: label ? ('图片：' + label) : '图片' })
          .catch((error) => showStickyRefreshFeedback('开启图片失败：' + (error && error.message ? error.message : error), true));
      } else {
        ipcRenderer.invoke('openExternalBrowser', href)
          .then((result) => {
            if (result && result.success === false) showStickyRefreshFeedback('开启失败：' + (result.error || '未知错误'), true);
          })
          .catch((error) => showStickyRefreshFeedback('开启失败：' + (error && error.message ? error.message : error), true));
      }
    }
  });
  // 拖动交给 OS 原生（CSS -webkit-app-region: drag）；这里只处理「点击（未拖动）唤起主程式」/ 双击跳转
  const note = document.getElementById('note');
  note.addEventListener('click', onNoteClick);
  note.addEventListener('dblclick', onNoteDblClick);
  // 🔎 本贴全文搜索那颗（常驻 #metaRow）：即时高亮＋Enter 循环＋Esc 清空。
  //    输入法（IME）同主窗口径：组字期间不重排（否则候选字边打边被 mark 拆散、光标跳），
  //    compositionend 再补跑一次；Enter 在组字中一律让给输入法确认候选。
  const nsInput = document.getElementById('noteSearchInput');
  if (nsInput) {
    window.__imeComposing = false;
    document.addEventListener('compositionstart', () => { window.__imeComposing = true; }, true);
    document.addEventListener('compositionend', () => {
      window.__imeComposing = false;
      if (document.activeElement === nsInput) noteSearchRun();
    }, true);
    // 点击/双击只归这颗自己：便利贴的「未拖动点击＝唤起主程式」挂在 #note 上
    nsInput.addEventListener('click', (e) => e.stopPropagation());
    nsInput.addEventListener('dblclick', (e) => e.stopPropagation());
    nsInput.addEventListener('input', () => { if (!window.__imeComposing) noteSearchRun(); });
    nsInput.addEventListener('keydown', (e) => {
      // ← → ↑ ↓ 是输入框内的文字操作，不许冒泡出去被翻页窗当成「上一页／下一页」
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.stopPropagation(); return; }
      if (e.key === 'Enter') {
        if (e.isComposing || window.__imeComposing) return;   // 组字中：这一发 Enter 属于输入法
        e.preventDefault();
        e.stopPropagation();
        noteSearchMove(e.shiftKey ? -1 : 1);
        return;
      }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); noteSearchClear(); }
    });
    // ☰ 浮层里那颗 combo 搜索框（#mStickySearch）也接同一份状态：输入即写 NOTE_HL，由 menuApplyLocate 统一收尾
    const msInput = document.getElementById('mStickySearch');
    if (msInput) msInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || window.__imeComposing) return;
      e.preventDefault();
      e.stopPropagation();
      noteSearchMove(e.shiftKey ? -1 : 1);
    });
  }
  note.addEventListener('pointermove', (e) => {
    pointerClientX = e.clientX;
    pointerClientY = e.clientY;
    if (IS_FLIP) flipPointerX = e.clientX;
    const rect = note.getBoundingClientRect();
    const rightGap = rect.right - e.clientX;
    const leftGap = e.clientX - rect.left;
    const topGap = e.clientY - rect.top;
    const bottomGap = rect.bottom - e.clientY;
    const centerGap = Math.abs(e.clientX - (rect.left + rect.width / 2));
    const nearBottomRight = rightGap >= 0 && rightGap <= 48 && bottomGap >= 0 && bottomGap <= 48;
    const nearBottomLeft = leftGap >= 0 && leftGap <= 48 && bottomGap >= 0 && bottomGap <= 48;
    const nearTopLeft = leftGap >= 0 && leftGap <= 48 && topGap >= 0 && topGap <= 48;
    const nearTopRight = rightGap >= 0 && rightGap <= 48 && topGap >= 0 && topGap <= 48;
    const nearTopCenter = centerGap <= 48 && topGap >= 0 && topGap <= 48;
    const nearBottomCenter = centerGap <= 48 && bottomGap >= 0 && bottomGap <= 48;
    // 边框带：上下左右 4 边/4 角 与 翻页左右边（翻页模式）
    const inBand = nearBottomRight || nearBottomLeft || nearTopLeft || nearTopRight || nearTopCenter || nearBottomCenter
      || (IS_FLIP && flipPointerX !== null
          && (flipPointerX <= FLIP_EDGE_TRIGGER_PX || note.clientWidth - flipPointerX <= FLIP_EDGE_TRIGGER_PX));
    if (inBand) {
      // 仅在「重新进入边框带」瞬间显示把手（避免持续悬停 / 在带内晃动时重复触发），并启动自动隐藏计时
      if (!lastInBand) {
        document.getElementById('rz').classList.toggle('visible', nearBottomRight || !!rz);
        document.getElementById('noteModeHandle').classList.toggle('visible', nearBottomLeft);
        document.getElementById('noteMinHandle').classList.toggle('visible', nearTopLeft);
        document.getElementById('noteMenuHandle').classList.toggle('visible', nearTopRight);
        document.getElementById('miClose').classList.toggle('visible', nearTopCenter);
        document.getElementById('noteRefreshHandle').classList.toggle('visible', nearBottomCenter);
        if (IS_FLIP) updateFlipEdgeHandles();
        armEdgeHandlesAutoHide();
      }
    } else {
      // 离开边框带：立即隐藏并取消防自动隐藏计时
      hideAllEdgeHandles();
    }
    lastInBand = inBand;
  });
  note.addEventListener('pointerleave', () => {
    pointerClientX = null;
    pointerClientY = null;
    lastInBand = false;
    hideAllEdgeHandles();
  });
  if (IS_FLIP) bindFlipNav();
}

// 原生拖拽由 OS 处理；只有「按下后未移动、松开＝点击」才会触发此 handler
// （拖拽过程中 OS 不会派发 click），故可安全用它区分「点一下＝唤起主程式」
function onNoteClick(e) {
  if (e.target.closest('.iconbtn, .note-mode-handle, .note-min-handle, .note-menu-handle, .note-refresh-handle, .note-addcheck, .note-addcheck-menu, .note-close-menu, #noteCloseMenu, .note-undone-filter, .note-search-wrap, .flip-edge, .doc-badge')) return;  // 按钮/徽标/搜索胶囊各自处理（VIEW 徽标有自己的弹层，不唤起主程式）
  if (!e.target.closest('.bar, .head, .meta, .tags')) return; // 仅拖拽区点击＝唤起主程式
  ipcRenderer.invoke('wake-main-from-note', { key: KEY });
}

// 双击便利贴标题栏（拖拽区）：唤起主程式并打开该事件表单
// ★ 2027-01-02：正文区双击＝取消（选字/查词的双击不再误开主窗-编辑行程）；
//   仅保留标题栏双击，区域判定与 onNoteClick 的「仅拖拽区」同口径（.bar/.head/.meta/.tags）。
function onNoteDblClick(e) {
  if (!e.target.closest('.bar, .head, .meta, .tags')) return; // 仅拖拽区双击＝开编辑行程；正文区（含空白处）一律不响应
  if (e.target.closest('.iconbtn, .menu, .rz, .note-addcheck, .note-addcheck-menu, .note-close-menu, #noteCloseMenu, .note-undone-filter, .note-search-wrap, .flip-edge, .ev-md-edit, .ev-cb, .doc-badge')) return; // 菜单/☰按钮/翻页把手/缩放把手/checkbox 控件/徽标/搜索胶囊各自处理
  ipcRenderer.invoke('wake-main-from-note', { key: KEY });
}

// ===== 🆕 「＋☐」下拉选单：子事件／MD 表格／自由编辑 =====
// 三个入口共用 #addCheckOv；noteAddMode 只决定「加入」时怎么回写：
//   check＝逐行包 - [ ]（原功能）｜table／text＝把 textarea 内容当原始 MD 区块追加（不包 checkbox）
let noteAddMode = 'check';
// 🆕 「group 启用（唯一小事件）」：只在编辑内容区块时有效，默认不启用。
//    noteGroupWasOn＝开框时该区块原本就整组带同一个 {gp} key；noteGroupBaseline＝勾选状态的「脏值」基线。
let noteGroupWasOn = false;
let noteGroupBaseline = false;
let noteGroupMarkBaseline = '';   // 🆕 群标记输入框的脏值基线（避免勾选即误判脏）
let noteGroupNameBaseline = '';   // 🆕 围栏名称输入框的脏值基线
function closeAddCheckMenu() {
  const menu = document.getElementById('noteAddCheckMenu');
  if (menu) menu.classList.remove('open');
}
function openAddCheckMenu() {
  const menu = document.getElementById('noteAddCheckMenu');
  const note = document.getElementById('note');
  const chip = document.querySelector('#meta .note-addcheck');
  if (!menu || !note || !chip) return;
  menu.classList.add('open');
  const nr = note.getBoundingClientRect();
  const cr = chip.getBoundingClientRect();
  const left = cr.left - nr.left;
  menu.style.left = Math.max(6, Math.min(left, nr.width - menu.offsetWidth - 6)) + 'px';
  const below = cr.bottom - nr.top + 4;
  // 贴纸太矮时向上展开，避免被 #note 的 overflow:hidden 裁掉
  menu.style.top = (below + menu.offsetHeight > nr.height - 4
    ? Math.max(4, cr.top - nr.top - menu.offsetHeight - 4) : below) + 'px';
}
function toggleAddCheckMenu() {
  const menu = document.getElementById('noteAddCheckMenu');
  if (menu && menu.classList.contains('open')) closeAddCheckMenu();
  else openAddCheckMenu();
}
// ===== 🆕 便利贴「＋☐」加入子事件：对齐 calendar 列表行 tlOpenAddCheckDialog =====
// 逐行输入 → 每行列成「- [ ] 行」追加到事件备注末尾；Calendar 关闭时由主进程唤醒并交由其保存。
// 被 include 的外部档行程（ev.ro）便利贴内容仍可编辑：主程式依 ref.src 把改动写回来源档，
// 这与「编辑行程窗体」不同——后者对 ro 行程只开只读查看（2026-11-04）。
function openAddCheck() {
  const inp = document.getElementById('addCheckInput');
  const ov = document.getElementById('addCheckOv');
  const title = ov && ov.querySelector('.ac-title');
  const hint = ov && ov.querySelector('.ac-hint');
  noteCheckEditTarget = null;
  noteBlockEditTarget = null;
  noteAddMode = 'check';
  noteExitTableMode();   // 🆕 ＋☐ 新增子事件一律用不上网格，先把上一个表格会话的状态收干净
  noteSyncGroupUi('');   // 🆕 「加入子事件」也提供 group 勾选（默认不启用），保存时整批变成一个唯一小事件
  if (title) title.textContent = '加入子事件（CheckBox）';
  // 🆕 与「编辑小圆点」入口同一套按钮／快捷键口径：Enter 换行、⌘S 加入后不关窗可继续编辑，只有下方「关闭」按钮能关窗（有草稿未加入会先问）
  if (hint) hint.textContent = 'Enter 换行 · ⌘S 加入（加入后不关闭，内容留在框里可继续编辑）· 关闭请按下方「关闭」按钮（草稿未加入会先问是否保存）';
  bindAddCheckTools('加入');
  if (inp) { inp.value = ''; inp.placeholder = '每行一个子事件；Enter 换行，⌘S 或「保存」加入…'; }
  addCheckBaseline = '';
  hideAddCheckUnsavedBar();
  if (ov) ov.classList.add('show');
  if (inp) setTimeout(() => inp.focus(), 0);
}
// 🆕 选单第 2 项：从零建一张空白表（尺寸取工具列的「行×列」），格子即时生成 MD 写回 textarea
function openAddTable() {
  const inp = document.getElementById('addCheckInput');
  const ov = document.getElementById('addCheckOv');
  const g = noteTableGridInstance();
  if (!g) { showStickyRefreshFeedback('表格编辑器未加载', true); return; }
  noteCheckEditTarget = null;
  noteBlockEditTarget = null;
  noteAddMode = 'table';
  noteExitTableMode();
  noteSyncGroupUi('');   // 🆕 表格是格子视图，逐行 {gp} 没意义 → 不提供 group 勾选
  if (ov) {
    ov.classList.add('show');
    ipcRenderer.invoke('sticky-note-editor-state', { editing: true }).catch(() => {});
    ov.querySelector('.ac-title').textContent = '加入表格（MD）';
    ov.querySelector('.ac-hint').textContent = '在格子里填内容（可「＋行／＋列」增删）；⌘S 或「加入」＝追加到备注末尾（不关窗）· 关闭请按下方「关闭」按钮（有改动会先问）';
  }
  bindAddCheckTools('加入');
  if (inp) { inp.value = ''; inp.placeholder = ''; }
  hideAddCheckUnsavedBar();
  g.bind();
  const rowsEl = document.getElementById('noteTableRows');
  const colsEl = document.getElementById('noteTableCols');
  g.enterBlank(parseInt(rowsEl && rowsEl.value, 10), parseInt(colsEl && colsEl.value, 10));
  markAddCheckBaseline();   // 刚打开的空白表＝还没开始编辑，关窗不必被问
  g.focusFirstCell();
}
// 🆕 选单第 3 项：任意文本／Markdown，原样追加到备注末尾
function openAddFreeText() {
  const inp = document.getElementById('addCheckInput');
  const ov = document.getElementById('addCheckOv');
  noteCheckEditTarget = null;
  noteBlockEditTarget = null;
  noteAddMode = 'text';
  noteExitTableMode();
  noteSyncGroupUi('');   // 🆕 自由文本新增不提供；保存后会切成「编辑刚加入的这一段」，那时才有 group 勾选
  if (ov) {
    ov.classList.add('show');
    ov.querySelector('.ac-title').textContent = '自由编辑（纯文本）';
    ov.querySelector('.ac-hint').textContent = '直接输入任意文本／Markdown；Enter 换行；⌘S 或「加入文本」＝原样追加到备注末尾（不会包成 - [ ] 子事件，不关窗）· 关闭请按下方「关闭」按钮（草稿未加入会先问）';
  }
  bindAddCheckTools('加入文本');
  if (inp) { inp.value = ''; inp.placeholder = '任意输入文本，Enter 换行（原样保存，不会变成子事件）…'; }
  addCheckBaseline = '';
  hideAddCheckUnsavedBar();
  if (inp) setTimeout(() => inp.focus(), 0);
}
// 🆕 「加入」成功后把浮层就地切成「编辑刚加入的这一段」：与「编辑小圆点」同一个状态——
//    内容留在框里可继续改、⌘S 变成覆写同一段（不会重复追加）、Esc 才关窗。
//    这样两个入口（＋☐ 新增 / 编辑小圆点）手感完全一致（2026-10-22 用户要求）。
function applyAddCheckEditUi(titleText, hintText) {
  const ov = document.getElementById('addCheckOv');
  if (!ov) return;
  const titleEl = ov.querySelector('.ac-title');
  const hintEl = ov.querySelector('.ac-hint');
  if (titleEl && titleText) titleEl.textContent = titleText;
  if (hintEl && hintText) hintEl.textContent = hintText;
  bindAddCheckTools();   // 主按钮文字：「加入」→「保存」
  // 🆕 新增成功后会就地切成「编辑刚加入的这一段」：自由文本模式此时变成区块编辑，要补上 group 勾选
  const inpEl = document.getElementById('addCheckInput');
  noteSyncGroupUi(inpEl ? inpEl.value : '', true);   // keep：加入后就地切编辑，勾选要延续（否则第二次 ⌘S 会把组拆掉）
}
function closeAddCheck() {
  ipcRenderer.invoke('sticky-note-editor-state', { editing: false }).catch(() => {});
  const ov = document.getElementById('addCheckOv');
  if (ov) ov.classList.remove('show');
  noteMarkerTableInsertion = null;
  noteCheckEditTarget = null;
  noteBlockEditTarget = null;
  noteAddMode = 'check';
  addCheckBaseline = '';
  noteSyncGroupUi('', false, true);   // 🆕 关窗一律复位，下次开任何模式都不会残留上次的勾选
  noteExitTableMode();   // 🆕 收掉表格网格，下次开一般浮层别残留
  const toBlockBtn = document.getElementById('noteCheckToBlockButton');
  if (toBlockBtn) toBlockBtn.hidden = true;   // 🆕 模式切换钮一并收掉，别留到下一次开窗
  hideAddCheckUnsavedBar();
}
let addCheckSavePending = false;
let noteCheckEditTarget = null;
let noteBlockEditTarget = null; // { uid, start, end, type } — 通用「最小 MD 区块」编辑区间
// ── 🆕 表格网格编辑器（引擎＝md-table-grid.js，与主窗体共用同一份；这里只接便利贴的节点与配色）
//  网格只把内容即时写回 #addCheckInput，落盘仍走 confirmAddCheck() 的区块区间回写；
//  便利贴的 ⌘S／Esc 原本只绑在那颗 textarea 上，焦点在格子里时接不到 → 由 onSave／onClose 补上（onClose 现在只还焦点、不关窗）。
let noteTableGrid = null;
let noteMarkerTableInsertion = null;
function noteTableGridInstance() {
  if (noteTableGrid) return noteTableGrid;
  if (!window.MdTableGrid || !document.getElementById('noteTableGrid')) return null;
  const byId = (id) => document.getElementById(id);
  const box = document.getElementById('addCheckBox');
  noteTableGrid = window.MdTableGrid.createGrid({
    textarea: byId('addCheckInput'),
    grid: byId('noteTableGrid'),
    scroll: byId('noteTableGridScroll'),
    controls: {
      rows: byId('noteTableRows'), cols: byId('noteTableCols'), build: byId('noteTableBuild'),
      addRow: byId('noteTableAddRow'), delRow: byId('noteTableDelRow'),
      addCol: byId('noteTableAddCol'), delCol: byId('noteTableDelCol'), toggle: byId('noteTableViewText')
    },
    // 便利贴窗体本身可能只有两三百宽：宽度扣掉浮层内边距，再以 720px 封顶
    setWide: (on) => {
      if (!box) return;
      box.style.width = on ? 'calc(100vw - 24px)' : '';
      box.style.maxWidth = on ? '720px' : '';
    },
    toast: (m) => showStickyRefreshFeedback(m, true),
    onSave: () => { confirmAddCheck(); },
    onClose: () => { focusAddCheckInput(); }   // 🆕 网格内 Esc 也不关窗，只把焦点还给编辑区
  });
  return noteTableGrid;
}
function noteExitTableMode() { if (noteTableGrid) noteTableGrid.exit(); }
function closeEditNoteCheck() {
  noteCheckEditTarget = null;
  noteBlockEditTarget = null;
  closeAddCheck();
}
// ── 🆕 关闭拦截：浮层内容有改动时（编辑＝与开框原文不同；新增＝草稿尚未加入），
//    只有下方「关闭」按钮会走这道拦截；Esc／点背罩一律不关窗（误触不再丢编辑状态）。
//  · 基线＝开框时的内容，⌘S／「保存」成功后刷新（保存过就不再算脏）。
//  · 决策条给三个出口，默认焦点「继续编辑」＝不丢改动的安全默认；「不保存，直接关闭」才会丢弃（不落盘、不动存档）。
let addCheckBaseline = '';
function markAddCheckBaseline() {
  const inp = document.getElementById('addCheckInput');
  addCheckBaseline = inp ? inp.value : '';
  const gp = document.getElementById('noteGroupEnable');
  noteGroupBaseline = !!(gp && gp.checked && !gp.disabled);
  const mark = document.getElementById('noteGroupMark');
  noteGroupMarkBaseline = (gp && gp.checked && !gp.disabled && mark) ? mark.value : '';
  const gname = document.getElementById('noteGroupName');
  noteGroupNameBaseline = (gp && gp.checked && !gp.disabled && gname) ? gname.value : '';
  hideAddCheckUnsavedBar();
}
function addCheckEditing() {
  return !!noteCheckEditTarget || !!noteBlockEditTarget;
}
function addCheckDirty() {
  const inp = document.getElementById('addCheckInput');
  const gp = document.getElementById('noteGroupEnable');
  const mark = document.getElementById('noteGroupMark');
  const gname = document.getElementById('noteGroupName');
  const gpOn = !!(gp && !gp.disabled && gp.checked);
  // 🆕 只勾了 group、或改了群标记／围栏名称也算未保存（都不改 textarea 内容，光比文字会漏掉）
  return (!!inp && inp.value !== addCheckBaseline) ||
         (!!gp && !gp.disabled && gp.checked !== noteGroupBaseline) ||
         (gpOn && !!mark && mark.value !== noteGroupMarkBaseline) ||
         (gpOn && !!gname && gname.value !== noteGroupNameBaseline);
}
function showAddCheckUnsavedBar() {
  const bar = document.getElementById('addCheckUnsavedBar');
  if (!bar) { closeAddCheck(); return; }   // 决策条不在 markup 里 → 退化成直接关闭，别把使用者卡住
  const tip = bar.querySelector('.ac-unsaved-tip');
  if (tip) tip.textContent = addCheckEditing()
    ? '内容有改动，尚未保存。关闭前请决定：'
    : '草稿尚未加入。关闭前请决定：';
  const saveClose = document.getElementById('addCheckSaveCloseButton');
  if (saveClose) saveClose.textContent = addCheckEditing() ? '保存并关闭' : '加入并关闭';
  bar.style.display = '';
  const keep = document.getElementById('addCheckKeepEditingButton');
  if (keep) keep.focus();
}
function hideAddCheckUnsavedBar() {
  const bar = document.getElementById('addCheckUnsavedBar');
  if (bar) bar.style.display = 'none';
}
function focusAddCheckInput() {
  // 网格里打字时点「继续编辑」，焦点要落回格子（那颗 textarea 在表格模式下是隐藏的，focus 它等于把焦点丢掉）
  if (noteTableGrid && noteTableGrid.isGridVisible() && noteTableGrid.focusFirstCell()) return;
  const inp = document.getElementById('addCheckInput');
  if (inp) inp.focus();
}
// 返回 true＝浮层已关闭；false＝有改动、已把决定权交给使用者（浮层仍开着）
function requestCloseAddCheck() {
  if (!addCheckDirty()) { closeAddCheck(); return true; }
  showAddCheckUnsavedBar();
  return false;
}
// ── 🆕 「编辑全文内容」跳转定位（2026-11-08）──────────────────────────────
//    按「编辑全文内容」离开子事件浮层时，把当前这颗小圆点（或整个 {gp} 群）在整篇原文里的
//    行号区间带进 #editArea：选中该段、卷到可见、金底闪烁 4 秒，避免「切过去了却找不到内容」。
//    ⚠️ 区间必须在 closeAddCheck() 之前取好——它会清掉 noteCheckEditTarget / noteBlockEditTarget。
function noteEditLocateRange() {
  const b = noteBlockEditTarget;
  if (b && Number.isInteger(b.start) && Number.isInteger(b.end)) {
    const s = Math.max(0, b.start);
    return [s, Math.max(s, b.end)];
  }
  const c = noteCheckEditTarget;
  if (c && Number.isInteger(c.line)) {
    const s = Math.max(0, c.line);
    return [s, s + Math.max(1, c.count || 1) - 1];
  }
  return null;   // ＋☐ 新增模式：没有既有位置可定位
}
// 折叠「隐藏已完成」会改 #editArea 的内容 → 原文行号失效，用底稿该区块第一行文字兜底找行
function noteEditLocateText(range) {
  if (!Array.isArray(range) || range.length !== 2) return '';
  const seg = String(getEventNotes() || '').split('\n').slice(range[0], range[1] + 1);
  for (let i = 0; i < seg.length; i += 1) { if (String(seg[i]).trim()) return String(seg[i]); }
  return '';
}
function notePlainForLocate(s) {
  return String(s == null ? '' : s)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[[^\]]*\]\]/g, ' ')
    .replace(/^[\s>#*+~-]+/, ' ')
    .replace(/[*_`~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
// 与主窗 tlFlashEventFormLines 同口径：行号 → 字符偏移 → 选中 → 卷动 → 闪烁（4 秒）
function noteFlashEditAreaLines(range, text) {
  const ea = document.getElementById('editArea');
  if (!ea || !editMode || !Array.isArray(range) || range.length !== 2) return;
  const value = String(ea.value || '');
  const view = value.split('\n');
  let span = Math.max(1, (+range[1] || 0) - (+range[0] || 0) + 1);
  let start = Math.max(0, +range[0] || 0);
  // 🆕 折叠「隐藏已完成」时 #editArea 是投影视图 → 原始行号全部错位。旧版一律退化成「按首行文字猜」，
  //    但 plain 化会剥掉 "- [ ] "，很容易在文件前面误命中同名文字、算出 start=0 → scrollTop=0，
  //    于是「闪了却没卷动」（2026-11-08 用户回报）。新口径：用 baseMap（视图行号→原始行号）精确反查。
  if (doneFoldState && Array.isArray(doneFoldState.baseMap)) {
    const from = start, to = (+range[1] || 0);
    const mapped = [];
    for (let i = 0; i < doneFoldState.baseMap.length; i += 1) {
      const orig = doneFoldState.baseMap[i];
      if (orig >= from && orig <= to) mapped.push(i);
    }
    if (mapped.length) {
      start = mapped[0];
      span = mapped[mapped.length - 1] - mapped[0] + 1;
    } else { start = -1; }
  } else if (start + span > view.length) {
    start = -1;
  }
  if (start < 0) {
    // 目标行被折叠隐藏／行号越界 → 内容兜底：精确相等优先，避免误命中前面的同名片段
    const want = notePlainForLocate(text);
    if (want.length >= 2) {
      let exact = -1, loose = -1;
      for (let i = 0; i < view.length; i += 1) {
        const p = notePlainForLocate(view[i]);
        if (p === want) { exact = i; break; }
        if (loose < 0 && p.indexOf(want) >= 0) loose = i;
      }
      start = exact >= 0 ? exact : loose;
    }
    if (start < 0) return;
  }
  const end = Math.min(view.length - 1, start + span - 1);
  function lineToOffset(targetLine) {
    let i = 0, ln = 0;
    while (i < value.length && ln < targetLine) { if (value[i] === '\n') ln++; i++; }
    return i;
  }
  const sOff = lineToOffset(start);
  let eOff = value.length;
  (function () {
    let i = sOff, ln = start;
    while (i < value.length) {
      if (value[i] === '\n') { if (ln === end) { eOff = i; return; } ln++; }
      i++;
    }
    eOff = value.length;
  })();
  if (eOff < sOff) eOff = sOff;
  try { ea.focus(); ea.setSelectionRange(sOff, eOff); } catch (e) {}
  // 🆕 卷动改到 rAF 两帧后并连设两次：避开 display:none→block 布局未完成，
  //    也压过 focus()/setSelectionRange() 触发的浏览器异步自动卷动（同步设会被覆盖）。
  function applyLocateScroll() {
    try {
      const cs = getComputedStyle(ea);
      const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) * 1.5) || 18;
      ea.scrollTop = Math.max(0, start * lh - ea.clientHeight / 3);
    } catch (e) {}
  }
  requestAnimationFrame(function () {
    applyLocateScroll();
    requestAnimationFrame(applyLocateScroll);
  });
  ea.classList.remove('note-edit-locate-flash');
  void ea.offsetWidth;                       // 强制重排，连续点两次也能重播动画
  ea.classList.add('note-edit-locate-flash');
  setTimeout(function () { ea.classList.remove('note-edit-locate-flash'); }, 4200);
}

// ── 🆕 浮层工具按钮（三个入口共用：＋☐ 新增／子事件编辑／区块编辑）：复制 ｜ 编辑全文内容 ｜ 主按钮
//    「编辑全文内容」也是离开本浮层，所以同样要先过「未保存改动」这道问。
function bindAddCheckTools(saveLabel) {
  const inp = document.getElementById('addCheckInput');
  const saveButton = document.getElementById('saveCheckButton');
  if (saveButton) saveButton.textContent = saveLabel || '保存';
  const copyButton = document.getElementById('copyNoteCheckButton');
  if (copyButton) {
    copyButton.style.display = '';
    copyButton.onclick = async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!inp || !inp.value) { window.alert('没有可复制的内容'); return; }
      try {
        const result = await ipcRenderer.invoke('write-text-to-clipboard', inp.value);
        if (!result || result.success !== true) throw new Error((result && result.error) || '写入剪贴板失败');
        const originalText = copyButton.textContent;
        copyButton.textContent = '已复制';
        setTimeout(() => { if (copyButton) copyButton.textContent = originalText; }, 1200);
      } catch (error) {
        window.alert('复制失败：' + (error && error.message ? error.message : error));
      }
    };
  }
  const fullBtn = document.getElementById('editFullNoteFromCheckButton');
  if (fullBtn) {
    fullBtn.style.display = '';
    fullBtn.onclick = async (event) => {
      event.preventDefault();
      event.stopPropagation();
      // ⚠️ 先取定位资料：requestCloseAddCheck() → closeAddCheck() 会清掉编辑 target
      const range = noteEditLocateRange();
      const text = noteEditLocateText(range);
      if (requestCloseAddCheck()) {
        await setEditMode(true);   // 有改动 → 先问，决定完才切到整篇编辑
        // 延迟一帧：等 textarea 已显示、折叠投影已套用，再卷动＋选中＋闪烁
        if (range) setTimeout(function () { noteFlashEditAreaLines(range, text); }, 60);
      }
    };
  }
  // 🆕 双向模式切换（单一 setter）：编辑窗（有 target）与加入窗（无 target）共用同一颗按钮。
  //    显隐／文案／分派全收在这里，开窗与每次切换后重绑即可，不需要额外状态旗标。
  //    ⚠️ 判「编辑区块能否反切」要读 inp.value，所以区块开窗必须先写好 textarea 再 bind。
  const toBlockBtn = document.getElementById('noteCheckToBlockButton');
  if (toBlockBtn) {
    const editing = !!noteCheckEditTarget || !!noteBlockEditTarget;
    const isCheck = (!!noteCheckEditTarget && !noteBlockEditTarget) ||
                    (!editing && noteAddMode === 'check');   // 🆕 ＋☐「加入子事件」
    const isBlock = (!!noteBlockEditTarget && !noteCheckEditTarget &&
                     noteStripCheckboxBlock(inp ? inp.value : '') !== null) ||
                    (!editing && noteAddMode === 'text');    // 🆕 ＋☐「加入内容区块」
    toBlockBtn.hidden = !(isCheck || isBlock);
    toBlockBtn.textContent = isCheck ? '⇄ 原文模式' : '⇄ CheckBox 模式';
    toBlockBtn.title = isCheck
      ? '切换为原文模式：编辑既有区块会重新载入含 - [ ] 的 Markdown 原文；加入模式则改成原样加入 Markdown 区块'
      : '切换回 CheckBox 模式：编辑模式去掉 - [ ] 前缀；加入模式改回逐行包成子事件';
    toBlockBtn.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (editing) {
        if (noteCheckEditTarget) noteSwitchCheckToBlockMode();
        else noteSwitchBlockToCheckMode();
      } else if (noteAddMode === 'check') noteSwitchAddToBlockMode();
      else noteSwitchAddToCheckMode();
    };
  }
  // 🆕 自动标示术语（便利贴窗是独立渲染进程，术语字典由主进程 sticky-note-terms 提供）
  const autoTermBtn = document.getElementById('autoTermCheckButton');
  if (autoTermBtn) {
    autoTermBtn.style.display = '';
    autoTermBtn.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      noteAutoMarkTermsInEditBox();
    };
  }
  // 🆕 group 启用勾选：勾上→显示群标记输入并自动给出全篇不重复的 {gp}（可改）；取消→隐藏并清空
  const gpBox = document.getElementById('noteGroupEnable');
  if (gpBox) {
    gpBox.onchange = () => {
      const on = !!(gpBox.checked && !gpBox.disabled);
      const srcNow = (function () { const i = document.getElementById('addCheckInput'); return i ? i.value : ''; })();
      noteShowGroupMark(on, srcNow, false);
      noteShowGroupName(on, srcNow, false);
    };
  }
  // 🆕 自动标示术语「勾选确认」浮层按钮（onclick/onchange 幂等，绑定一次即可）
  const atOv = document.getElementById('autoTermOv');
  if (atOv) atOv.onclick = (event) => { if (event.target === atOv) noteAutoTermClose(); };  // 点背景关闭
  const atConfirm = document.getElementById('autoTermConfirm');
  if (atConfirm) atConfirm.onclick = (event) => { event.preventDefault(); event.stopPropagation(); noteAutoTermConfirm(); };
  const atCancel = document.getElementById('autoTermCancel');
  if (atCancel) atCancel.onclick = (event) => { event.preventDefault(); event.stopPropagation(); noteAutoTermClose(); };
  const atAll = document.getElementById('autoTermAllChk');
  if (atAll) atAll.onchange = () => {
    const list = document.getElementById('autoTermList');
    if (list) list.querySelectorAll('.at-chk').forEach((c) => { c.checked = atAll.checked; });
  };
}
// ── 🆕 自动标示术语（与主窗 tlAutoMarkTermsInText 同源规则）：
//    ① 已存在 [[...]] 保护区不重复标注；② 未标注字串最长匹配优先；③ 大小写不敏感精确匹配（字典去重本就不区分大小写）。
//    字典来源＝主进程 sticky-note-terms（扫描全部日历事件的 [[term...]]，与主窗 tlCollectTerms 同源）。
//    🆕 流程改为「列出候选项 + 勾选确认」：先展示待替换清单（默认全选），用户确认后才写回编辑框。
let noteAutoTermState = null;   // { src, accepted:[{start,end,term,marker}], inp }
async function noteAutoMarkTermsInEditBox() {
  const inp = document.getElementById('addCheckInput');
  if (!inp) return;
  if (!inp.value.trim()) { window.alert('编辑框为空，无可标示的内容'); return; }
  let terms = [];
  try {
    terms = await ipcRenderer.invoke('sticky-note-terms');
  } catch (error) {
    window.alert('读取术语字典失败：' + (error && error.message ? error.message : error));
    return;
  }
  const dict = (terms || [])
    .map((t) => ({ term: t.term, def: (t.def || '').trim() }))
    .filter((t) => t.term && t.term.length >= 2)
    .sort((a, b) => b.term.length - a.term.length);   // 长词优先
  if (!dict.length) {
    window.alert('目前没有可用的术语字典（需先在任意事件中定义 [[术语]] 或 [[术语:释文]]）');
    return;
  }
  const src = String(inp.value);
  const srcL = src.toLowerCase();   // 🆕 大小写不敏感匹配：字典去重按 toLowerCase，匹配口径须一致，否则定义过也会因大小写漏标
  // 1) 保护区：已存在的 [[...]] 不在此内标注（已标注的不重复标）
  const protectedSpans = [];
  let m; const br = /\[\[[^\]\n]*\]\]/g;
  while ((m = br.exec(src)) !== null) protectedSpans.push([m.index, m.index + m[0].length]);
  const inProtected = (i) => protectedSpans.some((sp) => i >= sp[0] && i < sp[1]);
  // 2) 收集候选命中（端点落入保护区则跳过）
  const cands = [];
  for (const d of dict) {
    const termL = d.term.toLowerCase(); let from = 0, idx;
    while ((idx = srcL.indexOf(termL, from)) !== -1) {
      const end = idx + d.term.length;   // 原始字串长度＝小写长度，定位用原串下標
      if (!inProtected(idx) && !inProtected(end - 1)) cands.push({ start: idx, end: end, term: d.term, def: d.def });
      from = idx + 1;
    }
  }
  // 3) 最长优先 + 非重叠贪心
  cands.sort((a, b) => (b.end - b.start) - (a.end - b.start) || a.start - b.start);
  const used = new Array(src.length).fill(false);
  const accepted = [];
  for (const c of cands) {
    let overlap = false;
    for (let i = c.start; i < c.end; i++) { if (used[i]) { overlap = true; break; } }
    if (overlap) continue;
    for (let i = c.start; i < c.end; i++) used[i] = true;
    // ★ v376：只给术语加 [[ ]] 外框，不把说明塞进正文（说明仍由术语表提供）。
    const marker = '[[' + c.term + ']]';
    accepted.push({ start: c.start, end: c.end, term: c.term, marker: marker });
  }
  if (!accepted.length) { window.alert('没有发现可标示的未标注术语'); return; }
  accepted.sort((a, b) => a.start - b.start);
  // 🆕 不直接写回：保存候选与原文，打开「勾选确认」浮层
  noteAutoTermState = { src: src, accepted: accepted, inp: inp };
  noteAutoTermRenderList();
  const ov = document.getElementById('autoTermOv');
  if (ov) ov.classList.add('show');
}
// 渲染候选项清单（默认全选；每项含上下文预览，避免同名多处混淆）
function noteAutoTermRenderList() {
  const st = noteAutoTermState;
  const list = document.getElementById('autoTermList');
  const allChk = document.getElementById('autoTermAllChk');
  if (!st || !list) return;
  list.innerHTML = '';
  if (allChk) allChk.checked = true;
  st.accepted.forEach((c, i) => {
    const label = document.createElement('label');
    label.className = 'at-item';
    const chk = document.createElement('input');
    chk.type = 'checkbox'; chk.className = 'at-chk'; chk.checked = true; chk.dataset.i = String(i);
    // 子项变化时同步「全选」主勾选状态
    chk.onchange = () => {
      const all = document.getElementById('autoTermAllChk');
      if (all) all.checked = list.querySelectorAll('.at-chk:checked').length === st.accepted.length;
    };
    const idx = document.createElement('span'); idx.className = 'at-idx'; idx.textContent = '第 ' + (i + 1) + ' 处';
    const term = document.createElement('span'); term.className = 'at-term'; term.textContent = c.term;
    const arrow = document.createElement('span'); arrow.className = 'at-arrow'; arrow.textContent = ' → ';
    const marker = document.createElement('span'); marker.className = 'at-marker'; marker.textContent = c.marker;
    label.append(chk, idx, term, arrow, marker);
    // 上下文预览（命中字串高亮）；换行转 ⏎ 以免破坏排版
    const ctx = document.createElement('div'); ctx.className = 'at-ctx';
    const b = document.createElement('span'); b.textContent = st.src.slice(Math.max(0, c.start - 12), c.start).replace(/\n/g, '⏎');
    const hl = document.createElement('span'); hl.className = 'at-hl'; hl.textContent = st.src.slice(c.start, c.end).replace(/\n/g, '⏎');
    const a = document.createElement('span'); a.textContent = st.src.slice(c.end, Math.min(st.src.length, c.end + 12)).replace(/\n/g, '⏎');
    ctx.append(b, hl, a);
    list.append(label, ctx);
  });
}
// 确认替换：仅写回被勾选的项（accepted 已非重叠，子集亦非重叠）
function noteAutoTermConfirm() {
  const st = noteAutoTermState;
  if (!st) return;
  const checks = document.querySelectorAll('#autoTermList .at-chk');
  const sel = [];
  checks.forEach((chk) => { if (chk.checked) sel.push(st.accepted[Number(chk.dataset.i)]); });
  if (!sel.length) { noteAutoTermClose(); window.alert('未勾选任何项目，未做替换'); return; }
  sel.sort((a, b) => a.start - b.start);
  let out = '', cursor = 0;
  for (const c of sel) { out += st.src.slice(cursor, c.start); out += c.marker; cursor = c.end; }
  out += st.src.slice(cursor);
  st.inp.value = out;
  st.inp.dispatchEvent(new Event('input', { bubbles: true }));
  noteAutoTermClose();
  window.alert('已自动标示 ' + sel.length + ' 处术语（最长匹配优先，已标注不重复）');
}
function noteAutoTermClose() {
  const ov = document.getElementById('autoTermOv');
  if (ov) ov.classList.remove('show');
  noteAutoTermState = null;
}
// ⚠️ 已弃用（2026-10-26）：不要再拿它当「写入底稿」。
//    它底层是 sourceEvent()，而对来自 INCLUDE 的便利贴只会回退到 refMeta 内存缓存 ——
//    那份缓存可能被主程式推来的陈旧快照回滚，拿它当底稿做整篇覆写会让已删除的旧内容复活
//    （「搬移后项目又回来」事故）。**凡涉及写入，一律改用 await fetchAuthoritativeNotes(key)。**
function eventNotesForKey(key) {
  const ev = sourceEvent(key);
  return ev ? ev.notes || '' : null;
}
function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
// 🆕 2026-11-08：小事件存檔的 cr/cp 標記改用「本機日期 + 本機時:分」（24H、無秒）。
//   刻意不用 toISOString()（那是 UTC）；getHours/getMinutes 才是使用者看到的本機時間。
//   ⚠️ 回歸腳本以 slice() 抽純函數時不會載入本函式 → 寫入點用 typeof 降級成純日期，
//      既有「固定 TODAY」斷言零回歸；想測新格式只要額外 stub localTimeString 即可。
function localTimeString(date = new Date()) {
  return String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
}
// 備註 checkbox 行：確保帶有 [[cr:建立日期]] 標記（不存在才補今天；已有則不動，避免重複／改到原始建立日）。
// 建立日期一律排在最前：若正文已有 [[dl:…]]/[[cp:…]] 則插到它們前面；否則補在行尾。純函數，不改入參。
function ensureCrMarker(text) {
  if (/\[\[cr:\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?\]\]/.test(text)) return text;  // 已有建立日：保留原值、不重複補
  const cr = '[[cr:' + localDateString() + (typeof localTimeString === 'function' ? ' ' + localTimeString() : '') + ']]';
  const trimmed = text.replace(/\s+$/, '');
  if (!trimmed.trim()) return cr;  // 空正文：直接給建立日標記（不帶前導空白）
  const m = text.match(/\[\[(dl|cp):\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?\]\]/);
  if (m && typeof m.index === 'number') {
    return text.slice(0, m.index).replace(/\s+$/, '') + ' ' + cr + ' ' + text.slice(m.index);
  }
  return trimmed + ' ' + cr;
}
// ── group 标记语法（2026-11-06 宽放）：花括号内「开头」是 gp 或 group 即算；大小写不拘、冒号可省略 ──
//   {gp}＝{GP}＝{GroUP}＝{group} → 无名组；{gp:ABC}＝{gpABC}＝{GROUP:ABC} → 'ABC'；{gp1}＝{gp:1} → '1'。
//   ⚠️ 位置：标记必须在行尾、或行尾 [[...]] 标记序列之前才算结构标记；行中的 {gp} 是普通文字，原样显示也不分组。
//   前缀 group 优先于 gp；组名仍区分大小写；三式正则与桌面主窗／LITE／VIEW 引擎同口径。
// ── 🆕 group 启用（唯一小事件）：保存时把编辑框里「每一行」行尾标成同一个群标记，
//    使 tlSplitMdBlocks / view-sticky-rules 的「连续同 key 段」把整块认成一个小事件。
//  · 与 tlStripGpMarkers 完全对称：代码围栏行与围栏内文原样保留（不解析、不污染代码内容）。
//  · 2026-11-07：既有具名组（{gp:名稱}／{gpABC}）是使用者自訂的分組邊界，**绝不改写**。
//    旧版一律归一成 {gp}，会让当前群与前后同为 {gp} 的群连成一片（3 群融合成 1 群）。
//    新口径：已有行尾标记的行原样保留；没有标记的新行补上「本块第一个标记的字面量」；
//    整块都没有标记才补 {gp}（保留「主动把一般文字改成唯一小事件」的既有行为）。
//  · 行数不变 → 保存后 noteBlockEditTarget 的 start/end 区间仍然有效。
//  · 三端同口径：桌面主窗 tlApplyGroupMarkers／LITE calApplyGroupMarkers。
function noteHasCodeFence(text) {
  return /^\s*(```|~~~)/m.test(String(text == null ? '' : text));
}
// ── 🆕 块级（围栏式）小事件群（2026-11-08）：单独一行 {gpX} 开启、
//    单独一行 {/gpX} 结束，两行之间的 Markdown 整体算「一个」[[小事件群]]。
//  与桌面 tlGpFenceOfLine／tlGpFenceScan、LITE calGpFenceOfLine／calGpFenceScan 同口径。
//  便利贴窗正文 HTML 由主窗 tlRenderNotes 下发，这里只需「写入／预勾／改群标记」三件事。
function noteGpFenceOfLine(line) {
  const s = String(line == null ? '' : line).trim();
  // 🆕 2026-11-09：正则里 key 部分 ([^{}|]*) 不允许 |，attrs 部分 (?:\|[^{}]*)? 可选
  let m = s.match(/^\{[ \t]*\/[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}|]*)(?:\|[^{}]*)?\}[ \t]*$/i);
  if (m) return { kind: 'close', key: String(m[1] || '').trim() };
  m = s.match(/^\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}|]*)(?:\|[^{}]*)?\}[ \t]*$/i);
  if (m) return { kind: 'open', key: String(m[1] || '').trim() };
  return null;
}
function noteGpFenceScan(lines) {
  const ranges = [], markers = [];
  let inFence = false, open = null;
  for (let i = 0; i < lines.length; i++) {
    const line = String(lines[i] == null ? '' : lines[i]);
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const f = noteGpFenceOfLine(line);
    if (!f) continue;
    if (f.kind === 'open') {
      if (!open) {
        const a = noteExtractGpAttrs(line);
        open = { i: i, key: f.key, fg: a.fg || '', bg: a.bg || '', anim: a.anim || '', alert: a.alert === true, extra: a.extra || [], term: a.term || '', termName: a.termName || '', name: a.name || '', railStyle: a.railStyle || '', railA: a.railA || '', railB: a.railB || '' };
      }
      continue;
    }
    if (open && open.key === f.key) {
      ranges.push({ start: open.i, end: i, key: f.key, fg: open.fg, bg: open.bg, anim: open.anim, alert: open.alert, extra: open.extra || [], term: open.term || '', termName: open.termName || '', name: open.name || '', railStyle: open.railStyle || '', railA: open.railA || '', railB: open.railB || '' });
      markers.push(open.i, i);
      open = null;
    }
  }
  return { ranges: ranges, markers: markers };
}
function noteGpFenceWrap(text) {
  const lines = String(text == null ? '' : text).replace(/\r\n/g, '\n').split('\n');
  let s = 0, e = lines.length - 1;
  while (s <= e && !lines[s].trim()) s++;
  while (e >= s && !lines[e].trim()) e--;
  if (s > e) return null;
  const scan = noteGpFenceScan(lines);
  const hit = scan.ranges.find((r) => r.start === s && r.end === e);
  // 🆕 2026-11-09：把 hit.fg / hit.bg 也带出来
  return hit ? { lines: lines, start: s, end: e, key: hit.key, fg: hit.fg || '', bg: hit.bg || '', anim: hit.anim || '', alert: hit.alert === true, extra: hit.extra || [], term: hit.term || '', termName: hit.termName || '', name: hit.name || '', railStyle: hit.railStyle || '', railA: hit.railA || '', railB: hit.railB || '', scan: scan } : null;
}
// ── 🆕 2026-11-08：勾选「group 启用」按保存时一律写成块级 {gpX}…{/gpX}，不再逐行补行尾标记 ──
//  · 已是块级群且没给新标记 → 原样保留；给了 mark（群标记输入框）→ 整段改名（两行一起改）。
//  · 旧的「行尾式」群 → 先剥掉每行行尾标记，再沿用原本群名包成块级。
//  · 便利贴窗没有独立的显示层剥除函数，这里用 noteApplyGroupMarkers(text,false) 剥行尾标记。
//  · 🆕 2026-11-09：attrs（fg/bg）从原文提取，close 行永不带 attrs！
function noteWrapGpFence(text, mark) {
  const canonical = (typeof noteNormalizeGpInput === 'function') ? noteNormalizeGpInput(mark || '') : (mark || '{gp}');
  const lines = String(text == null ? '' : text).replace(/\r\n/g, '\n').split('\n');
  const wrap = (typeof noteGpFenceWrap === 'function') ? noteGpFenceWrap(text) : null;
  if (wrap) {
    // 🆕 没给 mark（null/空/undefined）→ 原样保留（最常见：用户只是改了 attrs 没改群名）
    if (!mark) return lines.join('\n');
    // 🆕 mark 是默认无名组 '{gp}' 且 fence 已有具名 key → 用户没填群标记，不误改名
    //    （noteGroupMarkValue 输入框空时返回 '{gp}'，但 noteShowGroupMark 会预填建议值，
    //     此保护是防止用户手动删掉建议值后触发误改名）
    if (mark === '{gp}' && wrap.key) return lines.join('\n');
    // 🆕 给了新 mark → attrs 沿用原文，term 段完整保留（alert|remind|bookmark）
    const newOpen = noteBuildGpOpenLine(mark, wrap.fg, wrap.bg, wrap.anim, wrap.extra || [], wrap.term || '', wrap.railStyle || '', wrap.railA || '', wrap.railB || '');
    const out = lines.slice();
    out[wrap.start] = newOpen;
    out[wrap.end] = noteBuildGpCloseLine(noteKeyFromGpMarker(mark));  // close 用新 mark 的 key！
    return out.join('\n');
  }
  // 🆕 行尾式 → 块级：从第一行行尾标记提取完整字面量（key + attrs 全都要）
  let open = '';
  for (const line of lines) {
    const m = line.match(/(\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}]*\})(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/i);
    if (m) { open = m[1]; break; }
  }
  // 🆕 若 mark 存在但无 attrs → 沿用原文 attrs + term 段（alert|remind|bookmark）
  if (mark) {
    const origAttrs = noteExtractGpAttrs(open || '');
    open = noteBuildGpOpenLine(mark, origAttrs.fg, origAttrs.bg, origAttrs.anim, origAttrs.extra, origAttrs.term, origAttrs.railStyle, origAttrs.railA, origAttrs.railB);
  }
  open = open || '{gp}';
  const close = noteBuildGpCloseLine(noteKeyFromGpMarker(open));  // 🆕 close 只写 key
  const stripped = (typeof noteApplyGroupMarkers === 'function')
    ? noteApplyGroupMarkers(lines.join('\n'), false) : lines.join('\n');
  const body = stripped.split('\n');
  while (body.length && !body[0].trim()) body.shift();
  while (body.length && !body[body.length - 1].trim()) body.pop();
  if (!body.length) return '';
  return [open].concat(body, [close]).join('\n');
}

// 🆕 2026-11-09：提取 attrs / 组装 open / close 行（与桌面 tl / LITE cal 同口径）
// 🆕 2026-11-13 重大修复：gp open 行支持多 pipe 格式
//   {gpX|attrs段|term段}
//   attrs 段用 , 分隔 fg=红,bg=黄,anim=pulse
//   term 段用 | 分隔 alert|TERM=便利贴|remind
// 🆕 2026-11-14：增加 TERM=xxx 解析 → termName 字段
// 🆕 2026-11-17：名称类参数只认 ASCII 双引号；裸值/单引号/中文弯引号一律无效。
function noteQuotedVal(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  // 兼容读取：任意成对/混搭引号（ASCII " '、中文 “ ” ‘ ’、直角 「 」 『 』、全角 ＂・）一律剥离；裸值原样返回。
  //   写回仍统一输出 NAME="X"（渐进规范化）。旧正则只认 4 种配对，直角/全角/混搭会落裸值兜底→引号残留（2026-11-18 修复）。
  const OPEN = '"\'“‘「『＂﹁﹃';
  const CLOSE = '"\'”’」』＂﹂﹄';
  if (s.length >= 2 && OPEN.indexOf(s[0]) >= 0 && CLOSE.indexOf(s[s.length - 1]) >= 0) {
    return s.slice(1, -1).trim();
  }
  return s;
}
function noteExtractGpAttrs(line) {
  const s = String(line == null ? '' : line);
  let m = s.trim().match(/^\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}]*)\}[ \t]*$/i);
  if (!m) m = s.match(/\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}]*)\}(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/i);
  if (!m) return { key: '', fg: '', bg: '', anim: '', alert: false, extra: [], term: '', termName: '', name: '' };
  const inner = String(m[1] || '').trim();
  const pipe1 = inner.indexOf('|');
  if (pipe1 < 0) return { key: inner, fg: '', bg: '', anim: '', alert: false, extra: [], term: '', termName: '', name: '' };
  const key = inner.slice(0, pipe1).trim();
  const rest = inner.slice(pipe1 + 1);
  const pipe2 = rest.indexOf('|');
  const attrsPart = pipe2 >= 0 ? rest.slice(0, pipe2) : rest;
  let termPart = pipe2 >= 0 ? rest.slice(pipe2 + 1) : '';
  // 解析 attrs 段
  const extra = [];
  let fg = '', bg = '', anim = '', termName = '', name = '', railStyle = '', railA = '', railB = '';
  attrsPart.split(',').forEach((pair) => {
    const p = pair.trim();
    if (!p) return;
    const eq = p.indexOf('=');
    if (eq < 0) { extra.push(p); return; }
    const k = p.slice(0, eq).trim().toLowerCase();
    const v = p.slice(eq + 1).trim();
    if (k === 'fg') fg = v;
    else if (k === 'bg') bg = v;
    else if (k === 'anim' && /^(pulse|scan|data|aurora|orbit|arc|holo|signal|glitch)$/.test(v)) anim = v;
    else if (k === 'rail') {
      const parts = v.split('#');
      if (parts.length >= 3 && ['斜栏', '直栏', '>形栏', '圆弧栏'].indexOf(parts[0].trim()) >= 0) {
        railStyle = parts[0].trim(); railA = parts[1].trim(); railB = parts[2].trim();
      }
    }
    else if (k === 'name') { const q = noteQuotedVal(v); if (q) name = q; extra.push(p); }  // 裸值无效，原文留 extra
    else extra.push(p);
  });
  // 兜底：attrs 段里可能有 TERM="xxx"（没有第二个 pipe 的情况），移到 termName + term 字段
  const termInAttrs = extra.find((x) => /^TERM\s*=/i.test(x));
  if (termInAttrs) {
    const q = noteQuotedVal(termInAttrs.replace(/^TERM\s*=\s*/i, ''));
    if (q) termName = q;
    const idx = extra.indexOf(termInAttrs);
    if (idx >= 0) extra.splice(idx, 1);
    // 🆕 2026-11-25：必须把 TERM 加回 termPart，否则写回时属性丢失
    if (termPart) termPart += '|' + termInAttrs; else termPart = termInAttrs;
  }
  // 解析 term 段（用 | 分隔，如 alert|TERM=便利贴|remind）
  let alert = false;
  if (termPart) {
    // 支持逗号混写：TERM=xxx,rail=斜栏#白#黑
    termPart.split('|').forEach((seg) => {
      seg.split(',').forEach((item) => {
        const segTrim = item.trim();
        if (!segTrim) return;
        const eq = segTrim.indexOf('=');
        if (eq < 0) {
          if (/^(dl|cp|cr|alert|remind|bookmark)$/i.test(segTrim)) alert = true;
          return;
        }
        const k = segTrim.slice(0, eq).trim().toUpperCase();
        const v = segTrim.slice(eq + 1).trim();
        if (k === 'TERM') { const q = noteQuotedVal(v); if (q) termName = q; }
        else if (k === 'NAME') { const q = noteQuotedVal(v); if (q) name = q; }
        else if (k === 'ALERT') alert = v.toLowerCase() === 'true';
        else if (k === 'RAIL') {
          const rp = v.split('#');
          if (rp.length >= 3 && ['斜栏', '直栏', '>形栏', '圆弧栏'].indexOf(rp[0].trim()) >= 0) {
            railStyle = rp[0].trim();
            railA = rp[1].trim();
            railB = rp[2].trim();
          }
        }
      });
    });
  }
  return { key: key, fg: fg, bg: bg, anim: anim, alert: alert, extra: extra, term: termPart, termName: termName, name: name, railStyle: railStyle, railA: railA, railB: railB };
}
function noteKeyFromGpMarker(marker) {
  const s = String(marker == null ? '' : marker).trim();
  if (!s) return '';
  if (!s.includes('{') && !s.includes('}') && !s.includes('|')) return s;
  const m = s.match(/\{?\s*\/?\s*(?:group|gp)\s*:?\s*([^{}|]*)/i);
  return m ? String(m[1] || '').trim() : s;
}
function noteBuildGpCloseLine(markerOrKey) {
  let s = String(markerOrKey == null ? '' : markerOrKey).trim();
  if (!s) return '{/gp}';
  // 完整含花括号的 marker：{gpE|bg=白} → {/gpE}
  if (s.includes('{')) {
    const m = s.match(/\{[ \t]*(\/?)\s*(group|gp)\s*:?\s*([^{}|]*)/i);
    if (m) return '{/' + m[2].toLowerCase() + String(m[3] || '').trim() + '}';
  }
  // 无花括号但有 gp/group 前缀：gpE → {/gpE}
  const prefixM = s.match(/^(gp|group)\s*:?/i);
  if (prefixM) {
    const prefix = prefixM[1].toLowerCase();
    const key = s.slice(prefixM[0].length).trim();
    return '{/' + prefix + key + '}';
  }
  // 纯 key → 默认 gp 前缀：E → {/gpE}
  return '{/gp' + s + '}';
}
// 🆕 2026-11-13 重大修复：支持多 pipe 重建（attrs 段 + term 段）
//   输入：keyName（可以带/不带旧 attrs，函数先剥干净）+ fg, bg, anim, extra, term
//   输出：{gpX|fg=红,bg=黄,anim=pulse|alert|remind}
function noteBuildGpOpenLine(keyName, fg, bg, anim, extra, term, railStyle, railA, railB) {
  let s = String(keyName == null ? '' : keyName).trim();
  if (!s) s = '{gp}';
  // 🆕 先剥干净旧 attrs 段和 term 段，只留纯净 key
  // 匹配 {gpX} 或 {gpX|...anything...}，取第一个 pipe 之前的 key
  let keyOnly = s;
  const m = s.match(/^(\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}|]*\})/);
  if (m) keyOnly = m[1];
  // 再验证：不能再有 pipe
  keyOnly = keyOnly.replace(/\|.*/, '').trim();
  if (!keyOnly.endsWith('}')) keyOnly = keyOnly + '}';
  // 组装 attrs 段
  const attrsParts = [];
  if (fg) attrsParts.push('fg=' + fg);
  if (bg) attrsParts.push('bg=' + bg);
  if (anim) attrsParts.push('anim=' + anim);
  if (railStyle && railA && railB) attrsParts.push('rail=' + railStyle + '#' + railA + '#' + railB);
  if (Array.isArray(extra)) extra.forEach((x) => { if (x) attrsParts.push(x); });
  // 组装 term 段（保持原样）
  const termStr = String(term || '').trim();
  // 拼接
  let result = keyOnly.slice(0, -1); // 去掉最后的 }
  if (attrsParts.length) result += '|' + attrsParts.join(',');
  if (termStr) result += '|' + termStr;
  result += '}';
  return result;
}
// 🆕 2026-11-15：把「围栏名称」写进 open 行的 NAME=（canonical 放 term 段）。
//   纯字符串手术：attrs 段原样保留（双轨制——不转色值），只清掉旧 NAME（attrs/term 两段都清）再按新值重建 term 段。
//   name 空＝移除 NAME；非整行围栏标记＝原样返回（行尾式不适用）。三端同口径 tlGpApplyName/calGpApplyName。
function noteGpApplyName(line, name) {
  const src = String(line == null ? '' : line);
  const lead = (src.match(/^[ \t]*/) || [''])[0];
  const trimmed = src.trim();
  if (!/^\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}]*\}$/i.test(trimmed)) return src;
  const nv = String(name == null ? '' : name).replace(/[{}|,"'\u201c\u201d\u2018\u2019]/g, '').trim();
  const body = trimmed.slice(1, -1);
  const p1 = body.indexOf('|');
  if (p1 < 0) return lead + '{' + body + (nv ? '|NAME="' + nv + '"' : '') + '}';
  const key = body.slice(0, p1);
  const rest = body.slice(p1 + 1);
  const p2 = rest.indexOf('|');
  const attrs = p2 >= 0 ? rest.slice(0, p2) : rest;
  const term = p2 >= 0 ? rest.slice(p2 + 1) : '';
  const attrsClean = attrs.split(',').filter((it) => !/^\s*NAME\s*=/i.test(it)).join(',');
  const items = [];
  term.split('|').forEach((seg) => seg.split(',').forEach((it) => {
    const t = it.trim();
    if (t && !/^NAME\s*=/i.test(t)) items.push(t);
  }));
  if (nv) items.push('NAME="' + nv + '"');
  const termClean = items.join('|');
  let out = key;
  if (attrsClean || termClean) out += '|' + attrsClean;
  if (termClean) out += '|' + termClean;
  return lead + '{' + out + '}';
}
// 🆕 2026-11-07：group 启用时自动给出一个「全篇不重复」的 {gp} 标记，避免与便利贴中前后小事件群合并。
//   · 扫描「当前便利贴」（KEY 对应的整篇 notes）里所有用过的 {gp:名称}，生成一个未占用的名称（A/B/C…）。
//   · 若当前编辑的区块本身已是整组，且它的名称在全篇只出现一次（无冲突），则沿用该名称，避免无谓改名。
//   · 名称大小写敏感（与切块器同口径）；标记统一规范成 {gp}（无名）或 {gp名称}（无冒号）形式。
// 把一行里的 {gp...} 字面量解析成「名称」（''＝无名 {gp}）
function noteParseGpName(literal) {
  let s = String(literal == null ? '' : literal).trim();
  s = s.replace(/^\{/, '').replace(/\}$/, '');
  const m = s.match(/^(?:gp|group)\s*:?\s*(.*)$/i);
  const rest = m ? m[1] : s;
  // 🆕 2026-11-09：剥掉 |...attrs 后缀，只留纯 key
  const pipeIdx = rest.indexOf('|');
  const pureKey = pipeIdx >= 0 ? rest.slice(0, pipeIdx) : rest;
  return pureKey.trim().replace(/[{}]/g, '');
}
// 名称 → 规范标记字面量
function noteCanonicalGp(name) {
  const n = String(name == null ? '' : name).trim().replace(/[{}]/g, '');
  return n === '' ? '{gp}' : '{gp' + n + '}';
}
// 规范化「用户输入」（可能带 / 不带花括号、可能带 gp 前缀）→ 规范标记；空 → {gp}
function noteNormalizeGpInput(input) {
  let s = String(input == null ? '' : input).trim();
  s = s.replace(/^\{/, '').replace(/\}$/, '');
  const m = s.match(/^(?:gp|group)\s*:?\s*(.*)$/i);
  const name = (m ? m[1] : s).trim().replace(/[{}]/g, '');
  return noteCanonicalGp(name);
}
// 扫描一篇 notes，返回 Map：name → 出现次数（''＝无名 {gp}），围栏内外都跳过围栏本身但保留围栏内文
function noteScanUsedGpNames(notes) {
  const map = new Map();
  const lines = String(notes || '').replace(/\r\n/g, '\n').split('\n');
  let fence = false;
  const re = /[ \t]*(\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}]*\})(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/i;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
    if (fence) continue;
    const m = line.match(re);
    if (m) {
      const name = noteParseGpName(m[1]);
      map.set(name, (map.get(name) || 0) + 1);
    }
  }
  return map;
}
// 给出一个全篇未占用的标记：优先沿用「当前区块自身已用的、且全篇不冲突」的名称，否则生成 A/B/C…/1/2…
function noteSuggestGpMark(notes, blockSrc) {
  const used = noteScanUsedGpNames(notes);
  let blockName = null, blockCount = 0;
  if (blockSrc != null && noteIsWholeGpBlock(blockSrc)) {
    const ls = String(blockSrc).replace(/\r\n/g, '\n').split('\n');
    for (const line of ls) {
      const m = line.match(/\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}]*)\}(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/i);
      if (m) { blockName = noteParseGpName(m[1]); break; }
    }
    blockCount = noteScanUsedGpNames(blockSrc).get(blockName) || 0;
  }
  // 「全篇不冲突」＝该名称在全篇的出现次数，扣掉「本块自身占用的次数」后仍为 0（即不在本块之外出现）
  if (blockName !== null && (used.get(blockName) || 0) - blockCount <= 0) {
    return noteCanonicalGp(blockName);   // 全篇只此一处（或本块独占）：安全沿用，不无谓改名
  }
  for (let i = 0; i < 26; i += 1) {
    const c = String.fromCharCode(65 + i);
    if (!used.has(c)) return '{gp' + c + '}';
  }
  for (let n = 1; n < 1000; n += 1) {
    if (!used.has(String(n))) return '{gp' + n + '}';
  }
  return '{gpA}';
}
// 读取「group 标记输入框」当前值并规范化成保存用标记（空输入 → {gp}）；无输入框 → null
function noteGroupMarkValue() {
  const inp = document.getElementById('noteGroupMark');
  if (!inp) return null;
  return noteNormalizeGpInput(inp.value);
}
// 显示／隐藏群标记输入并给出建议（keep＝就地切模式时保留用户已填值，不重刷建议）
function noteShowGroupMark(show, src, keep) {
  const markRow = document.getElementById('noteGroupMarkRow');
  const markInput = document.getElementById('noteGroupMark');
  const markHint = document.getElementById('noteGroupMarkHint');
  if (!markRow || !markInput) return;
  markRow.style.display = show ? '' : 'none';
  if (!show) { markInput.value = ''; return; }
  if (!keep || !markInput.value.trim()) {
    markInput.value = noteSuggestGpMark(noteCurrentNotes(), src);
  }
  if (markHint) markHint.textContent = '保存时整段以此标记分组，避免与前后小事件群合并（可修改）';
  noteGroupMarkBaseline = markInput.value;   // 基线＝建议值（开框即基准，手动改才变脏）
}
// 🆕 围栏名称输入框：读取当前值（去结构字符与首尾空白交给 gpApplyName）；无输入框 → ''
function noteGroupNameValue() {
  const inp = document.getElementById('noteGroupName');
  return inp ? inp.value : '';
}
// 取一段原文里第一个围栏的既有 NAME（开框时回填名称输入框）
function noteCurrentGpName(src) {
  const lines = String(src == null ? '' : src).replace(/\r\n/g, '\n').split('\n');
  const scan = (typeof noteGpFenceScan === 'function') ? noteGpFenceScan(lines) : { ranges: [] };
  return scan.ranges.length ? (scan.ranges[0].name || '') : '';
}
// 显示／隐藏围栏名称输入并回填既有 NAME（keep＝就地切模式时保留用户已填值）
function noteShowGroupName(show, src, keep) {
  const row = document.getElementById('noteGroupNameRow');
  const inp = document.getElementById('noteGroupName');
  if (!row || !inp) return;
  row.style.display = show ? '' : 'none';
  if (!show) { inp.value = ''; noteGroupNameBaseline = ''; return; }
  if (!keep || !inp.value.trim()) inp.value = noteCurrentGpName(src);
  noteGroupNameBaseline = inp.value;   // 基线＝开框回填值（手动改才变脏）
}
// 把名称写进区块里每个围栏的开启行（term 段 NAME=…）；无围栏则原样返回。清空名称＝移除 NAME。
function noteApplyGroupNameToBlock(blockText, name) {
  const lines = String(blockText == null ? '' : blockText).replace(/\r\n/g, '\n').split('\n');
  const scan = (typeof noteGpFenceScan === 'function') ? noteGpFenceScan(lines) : { ranges: [] };
  if (!scan.ranges.length) return blockText;
  scan.ranges.forEach((r) => { lines[r.start] = noteGpApplyName(lines[r.start], name); });
  return lines.join('\n');
}
// 当前便利贴整篇 notes（本地缓存优先，与写入安全网同口径）
function noteCurrentNotes() {
  const m = refMeta.get(KEY);
  return (m && typeof m.notes === 'string') ? m.notes : '';
}
//  · **纯空白行保持空白**：空白行在 {gp} 规则里是「上一行的延续」，不能被写成内容行，
//    否则 group 启用保存后空行会变成 '{gp}'，段落间隔就被破坏了（2026-11-06 空白行规则）。
//  · 🆕 2026-11-07：forceMark（用户指定的群标记）优先——保存时整段统一成该标记，避免与前后群合并；
//    无 forceMark 时沿用既有口径（扫描本块第一个标记、保留既有具名组、绝不归一）。
function noteApplyGroupMarkers(text, on, forceMark) {
  const lines = String(text == null ? '' : text).replace(/\r\n/g, '\n').split('\n');
  // 🆕 块级群：边界已是硬分组，勾选时绝不逐行补行尾标记（会双重分组／破坏原文）；
  //    forceMark 则整段改名（{gpX} 与 {/gpX} 一起改）；取消勾选把两行标记「置空」拆组，行数恒不变。
  const fenceScan = (typeof noteGpFenceScan === 'function') ? noteGpFenceScan(lines) : { ranges: [] };
  if (fenceScan.ranges.length) {
    if (!on) {
      const out = lines.slice();
      fenceScan.ranges.forEach((r) => { out[r.start] = ''; out[r.end] = ''; });
      return out.join('\n');
    }
    // 🆕 attrs + term 段沿用原文（alert|remind|bookmark）
    const firstRange = fenceScan.ranges[0];
    const markKey = forceMark ? noteNormalizeGpInput(forceMark) : noteCanonicalGp(firstRange.key);
    const openMark = noteBuildGpOpenLine(markKey, firstRange.fg, firstRange.bg, firstRange.anim, firstRange.extra || [], firstRange.term || '', firstRange.railStyle || '', firstRange.railA || '', firstRange.railB || '');
    const closeMark = noteBuildGpCloseLine(firstRange.key);  // close 只写 key，不带 attrs！
    const out = lines.slice();
    fenceScan.ranges.forEach((r) => {
      out[r.start] = noteBuildGpOpenLine(markKey, r.fg, r.bg, r.anim, r.extra || [], r.term || '', r.railStyle || '', r.railA || '', r.railB || '');
      out[r.end] = noteBuildGpCloseLine(r.key);
    });
    return out.join('\n');
  }
  // 本块基准标记：forceMark 优先（用户指定的群标记，参考它保存，避免与前后群合并）；
  // 否则只扫围栏外的行取「本块第一个标记的字面量」（沿用既有具名组，绝不归一）。
  let baseMark = forceMark ? forceMark : '';
  if (!forceMark) {
    let fence = false;
    for (const line of lines) {
      if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
      if (fence) continue;
      const m = line.match(/[ \t]*(\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}]*\})(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/i);
      if (m) { baseMark = m[1]; break; }
    }
  }
  let inFence = false;
  return lines.map(function (line) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return line; }
    if (inFence) return line;
    if (!line.trim()) return line;
    const stripped = line.replace(/[ \t]*\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}]*\}(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/gi, '');
    // 没标记的行必须原样回传（尤其 on=false）：行尾两空格是 Markdown 换行语义，不能顺手清掉
    const clean = stripped === line ? line : stripped.replace(/[ \t]+$/, '');
    if (!on) return clean;                  // 拆组：沿用既有行为
    if (!forceMark && stripped !== line) return line;  // 无 forceMark：已有标记原样保留（含具名组，绝不归一）
    return clean + (baseMark || '{gp}');    // 新行补齐成同一组 / forceMark：整段统一成用户指定的标记
  }).join('\n');
}
function noteIsWholeGpBlock(text) {
  const raw = String(text == null ? '' : text).replace(/\r\n/g, '\n');
  // 🆕 块级群本身已是「唯一小事件」：即使内容含代码围栏也照常预勾（不逐行加标记，围栏安全）
  if (typeof noteGpFenceWrap === 'function' && noteGpFenceWrap(raw)) return true;
  if (noteHasCodeFence(raw)) return false;
  const lines = raw.split('\n');
  let key = null, seen = false;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const m = lines[i].match(/\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}]*)\}(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/i);
    if (!m) return false;
    const k = String(m[1] || '').trim();
    if (!seen) { key = k; seen = true; }
    else if (k !== key) return false;
  }
  return seen;
}
function noteResolveGroupText(raw, checked, wasOn, mark) {
  // 🆕 2026-11-08：编辑「内容区块」勾选 group 启用 → 一律改写成块级 {gpX}…{/gpX}
  //    （旧的行尾式群就地升级：剥掉每行行尾标记、沿用群标记输入框的值包成块级）。
  if (checked) return (typeof noteWrapGpFence === 'function') ? noteWrapGpFence(raw, mark) : noteApplyGroupMarkers(raw, true, mark);
  if (wasOn) return noteApplyGroupMarkers(raw, false);   // 原本整组、使用者主动取消 → 拆回多个小事件
  return raw;                                            // 原本不是整组：使用者手写的 {gp} 原样保留
}
// 「group 启用」目前在哪种编辑模式：block＝既有区块／check＝编辑子事件／add＝加入子事件／off＝表格、自由文本新增
function noteGroupMode() {
  if (noteBlockEditTarget && !noteCheckEditTarget) return 'block';
  if (noteCheckEditTarget) return 'check';
  if (noteAddMode === 'check') return 'add';
  return 'off';
}
function noteGroupChecked() {
  const box = document.getElementById('noteGroupEnable');
  return !!(box && box.checked && !box.disabled);
}
// 把「已经包装成 Markdown 行」的整段按 group 勾选收敛（＋☐ 加入 / 编辑子事件共用）：
//   · 勾选 → 逐行补 {gp}，每个 checkbox 行各自补 1 个 cr（2026-11-07：只有 checkbox 需要建立日）
//   · 原本整组却取消 → 移除 {gp}（拆回多个小事件）＋逐行补 cr
//   · 其余 → 直接走 fallback，完全沿用原本的逐行 cr 写法（零回归）
function noteGroupMd(rawMd, fallback, fenceWrap) {
  const on = noteGroupChecked();
  if (!on && !noteGroupWasOn) return fallback();
  const mark = on ? noteGroupMarkValue() : null;
  let resolved;
  if (fenceWrap) {
    // 🆕 新增「＋☐ 加入子事件」：整批包成一个块级小事件群
    resolved = (typeof noteWrapGpFence === 'function')
      ? (on ? noteWrapGpFence(rawMd, mark) : (noteGroupWasOn ? noteApplyGroupMarkers(rawMd, false) : rawMd))
      : noteResolveGroupText(rawMd, on, noteGroupWasOn, mark);
  } else {
    // 编辑「单个 CheckBox 子事件」：target 只是群内局部行，包块会嵌套 → 沿用旧行尾式
    resolved = on ? noteApplyGroupMarkers(rawMd, true, mark)
      : (noteGroupWasOn ? noteApplyGroupMarkers(rawMd, false) : rawMd);
  }
  if (on) return ensureCrMarkersForCheckboxLines(resolved);
  return resolved.split('\n').map(function (l) { return ensureCrMarker(l); }).join('\n');
}
// 单一 setter：开窗／关窗／切模式都走它，避免某一种入口把勾选状态带到下一种模式。
//   keep＝就地切模式（加入成功→编辑刚加入的那段）时保留勾选；hide＝关窗强制隐藏。
function noteSyncGroupUi(src, keep, hide) {
  const row = document.getElementById('noteGroupRow');
  const box = document.getElementById('noteGroupEnable');
  const label = row && row.querySelector('span');
  const mode = noteGroupMode();
  const show = !hide && mode !== 'off';
  const type = mode === 'block' ? noteBlockEditTarget.type : '';
  // 代码块（或内含围栏）不适用：围栏行加标记会破坏 isFence，围栏内标记又会原样显示
  // 🆕 例外：整段已是「块级 {gpX}…{/gpX} 群」时不逐行加标记，围栏完全安全 → 照常启用
  const isFenceGroup = (typeof noteGpFenceWrap === 'function') && !!noteGpFenceWrap(src);
  const enabled = show && (isFenceGroup || (!(mode === 'block' && type === 'code') && !noteHasCodeFence(src)));
  // add 是「还没写入的草稿」永遠不预勾；block/check 依开框原文侦测
  const detected = (mode === 'block' || mode === 'check') && enabled && noteIsWholeGpBlock(src);
  noteGroupWasOn = !!detected;
  const preset = keep && box && show ? box.checked : detected;
  if (row) {
    row.style.display = show ? '' : 'none';
    row.classList.toggle('is-disabled', !enabled);
  }
  if (label) label.textContent = enabled ? 'group 启用（唯一小事件）' : 'group 启用（代码块不适用）';
  if (box) {
    box.disabled = !enabled;
    box.checked = !!preset && !!enabled;   // 默认不启用；只有原本已是整组才预勾
  }
  noteGroupBaseline = !!(box && box.checked && !box.disabled);
  // 🆕 group 标记输入：只在 group 启用勾选时显示，并自动给一个全篇不重复的 {gp} 标记（可改）
  const showMark = !hide && enabled && !!(box && box.checked && !box.disabled);
  noteShowGroupMark(showMark, src, keep);
  noteShowGroupName(showMark, src, keep);
  return enabled;
}
// 編輯小圓點「單元」補 1 個 [[cr:建立日]]（不是每個自然行都加！）；與行事曆 tlEnsureCrMarkerForBlock 同口徑，單元只補 1 個
function ensureCrMarkerForBlock(blockText) {
  if (/\[\[cr:\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?\]\]/.test(blockText)) return blockText;  // 單元已含 cr：保留原值、不重複補
  const lines = String(blockText).replace(/\r\n/g, '\n').split('\n');
  let last = lines.length - 1;
  while (last >= 0 && !lines[last].trim()) last--;
  if (last < 0) return '[[cr:' + localDateString() + (typeof localTimeString === 'function' ? ' ' + localTimeString() : '') + ']]';
  const cr = '[[cr:' + localDateString() + (typeof localTimeString === 'function' ? ' ' + localTimeString() : '') + ']]';
  const whole = lines[last];
  // 🆕 {gp} 組最後一行帶分組標記：cr 插在標記之前（與主程式 tlEnsureCrMarkerForBlock 同口徑），
  //    否則標記會被 cr 擠到行中間、原檔可讀性變差。無標記時行為與舊版完全一致。
  const gp = whole.match(/\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}]*\}(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/i);
  const cut = (gp && typeof gp.index === 'number') ? gp.index : whole.length;
  const head = whole.slice(0, cut), tail = whole.slice(cut);
  const m = head.match(/\[\[(dl|cp):\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?\]\]/);
  if (m && typeof m.index === 'number') {
    lines[last] = head.slice(0, m.index).replace(/\s+$/, '') + ' ' + cr + ' ' + head.slice(m.index) + tail;
  } else {
    lines[last] = head.replace(/\s+$/, '') + ' ' + cr + tail;
  }
  return lines.join('\n');
}
// 🆕 2026-11-07：只有「可點選完成」的 checkbox 行才需要建立日 —— 逐行各補 1 個 [[cr:…]]，
//   不再讓整群共用 1 個；非 checkbox 行（純文字／標題／表格／程式碼）一律原樣保留。
//   單行格式（cr 插在 {gp} 之前、dl/cp 之前、已有 cr 不動）仍交給 ensureCrMarkerForBlock，
//   避免兩套邏輯；代碼圍欄整段跳過，不誤改程式碼內容。
function ensureCrMarkersForCheckboxLines(blockText) {
  let inFence = false;
  return String(blockText == null ? '' : blockText).replace(/\r\n/g, '\n').split('\n').map(function (line) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return line; }
    if (inFence) return line;
    if (!/^\s*-\s+\[[ xX]\]\s?/.test(line)) return line;   // 非 checkbox：不注入 cr
    return ensureCrMarkerForBlock(line);                    // 單行＝一個單元，已有 cr 自行短路
  }).join('\n');
}
function transformNoteCheck(line, checked) {
  const match = line.match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
  if (!match) return null;
  let text = match[3] || '';
  if (checked) {
    text = text.replace(/\[\[(\d{4}-\d{2}-\d{2})\]\]/g, '[[dl:$1]]');
    if (!/\[\[cp:\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?\]\]/.test(text)) {
      text = text.replace(/\s+$/, '') + ' [[cp:' + localDateString() + (typeof localTimeString === 'function' ? ' ' + localTimeString() : '') + ']]';
    }
  } else {
    text = text.replace(/\s*\[\[cp:\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?\]\]/g, '');
  }
  return match[1] + '- [' + (checked ? 'x' : ' ') + '] ' + ensureCrMarker(text);
}
// ============================================================
// 🆕 写入安全网（2026-10-26）：「便利贴窗只持有 calendar.md 路径」是既有限制，
//    凡来自 INCLUDE 的便利贴（如 calendar-我的iphone.md），其 notes 底稿在无 FD 可读的情况下
//    只能靠 refMeta 内存缓存 —— 而这个缓存会被主程式推来的快照无条件覆盖。一旦推来的是
//    稍旧时序的值，后续任何「底稿 + 新内容」的整篇覆写就会把已删除的旧内容写回去。
//    这正是「搬移后项目又复活」事故的根因（2026-10-26）。三重防护：
//      ① 底稿权威化：refMeta 优先（比主进程目录快照即时），只有本地无记录时才 IPC 拉目录；
//      ② 陈旧保护：本地刚确认的写入不被推送的 notes 覆盖，**直到推送内容与本地收敛**才解除；
//      ③ 写后校验：回读确认真的反映了预期结果（某行必须消失 / 必须出现）。
// ============================================================
const NOTE_SHORTEN_MAX = 24;
function shortenNoteText(s) {
  const t = String(s || '').replace(/^\s*-\s*\[[ xX]\]\s*/, '').trim();
  return t.length > NOTE_SHORTEN_MAX ? (t.slice(0, NOTE_SHORTEN_MAX) + '…') : (t || '(空白)');
}
// ① 底稿权威化：取指定便利贴的最新 notes（null＝拿不到，调用端须自行处理）
//
//    ⚠️ 来源优先顺序（2026-10-26 修）：**本地 refMeta 优先，主进程目录次之。**
//    主进程的便利贴目录（sticky-note-order → stickyNoteCatalog）只在主程式「整批 sync」时才刷新
//    （windows.js:889），便利贴刚写回后它**仍是写入前的旧快照**。若把它当底稿做整篇覆写，
//    刚加入的那一项会被抹掉 —— 正是「加入 AAAAA 后再加 BBBBB，AAAAA 消失」的回归。
//    refMeta 由两个渠道维护且都比目录即时：① 本地写入确认（markAuthWrite）② 主程式 refresh 推送。
//    因此：本地有值就用本地；本地还没有这笔记录时，才向目录拉取。
async function fetchAuthoritativeNotes(key, snapshotNotes) {
  const local = refMeta.get(key);
  if (local && typeof local.notes === 'string') return String(local.notes);
  if (Array.isArray(snapshotNotes)) {
    const hit = snapshotNotes.find((n) => n && n.key === key);
    if (hit) return String(hit.notes || '');
  }
  let result = null;
  try { result = await ipcRenderer.invoke('sticky-note-order'); } catch (e) { return null; }
  const arr = (result && Array.isArray(result.notes)) ? result.notes : [];
  const hit = arr.find((n) => n && n.key === key);
  return hit ? String(hit.notes || '') : null;
}
// ② 陈旧保护：记录本地刚确认写入的 notes，并竖起「本地权威」旗标
//    （rememberRefMeta 会据此拒绝主程式推来的旧快照，直到推送内容与本地收敛）
function markAuthWrite(key, notes) {
  const cur = refMeta.get(key) || {};
  cur.notes = notes;
  cur.__writeAt = Date.now();
  cur.__localWrite = true;
  refMeta.set(key, cur);
}
// 手动解除「本地权威」（使用者主动按 🔄 刷新、或重绘整窗口时）：重新采信主程式推来的值
function clearAuthWriteGuard(key) {
  const cur = refMeta.get(key);
  if (!cur) return;
  cur.__localWrite = false;
  refMeta.set(key, cur);
}
// ③ 写后校验：actualNotes 是否满足 expect = { absent?: string[], present?: string[] }
function verifyNoteExpectation(actualNotes, expect) {
  const lines = String(actualNotes || '').split('\n').map((l) => l.trim());
  const absent = (expect && Array.isArray(expect.absent)) ? expect.absent : [];
  for (let i = 0; i < absent.length; i += 1) {
    const t = String(absent[i]).trim();
    if (t && lines.indexOf(t) >= 0) return '「' + shortenNoteText(t) + '」仍然存在（删除未生效）';
  }
  const present = (expect && Array.isArray(expect.present)) ? expect.present : [];
  for (let i = 0; i < present.length; i += 1) {
    const t = String(present[i]).trim();
    if (t && lines.indexOf(t) < 0) return '「' + shortenNoteText(t) + '」未出现在目标便利贴（写入未生效）';
  }
  return null;
}
// 🆕 写回目标是否就是当前画面这张（搬移到别的贴时不该锁当前卷动位置）
function targetIsCurrentNote(eventKey, eventIdx) {
  const k = eventKey || KEY;
  if (k !== KEY) return false;
  const idx = (eventIdx == null) ? IDX : (+eventIdx || 0);
  return idx === IDX;
}
// 🆕 核心：把 notes 回写到「指定便利贴」；返回 { ok, error, warn }，不弹 alert（供搬移用 toast 回报）。
//    eventIdx/eventSrc 传 null＝沿用当前张的全局 IDX/SRC_FILE（向后兼容既有调用）。
//    opts.expect = { absent?, present? }：写回后回读校验，不符即回报失败，避免静默留下重复资料。
async function commitStickyNoteContent(notes, eventKey, eventIdx, eventSrc, opts) {
  // 🆕 2026-12-15：新增分支置位的「滚到新增项目」标记，无论写回成功与否都一次性消费，避免残留到后续写回。
  const addScroll = noteAddScrollPending;
  noteAddScrollPending = false;
  if (addCheckSavePending) return { ok: false, error: '有其它保存进行中，请稍后再试' };
  addCheckSavePending = true;
  // 🆕 画面不跳：所有写回（勾选/加入/删除/搬移/表格/自由文本）都在此统一锁定当前真实卷动位置。
  //    写回后主窗会 refresh 重绘 body（innerHTML 归零 + 字体异步撑高 + max 夹取），
  //    保护窗内一律还原到这把锁，避免末行被挤出可视区。（原先只在勾选函数上锁，加入子事件等路径没盖到。）
  //    唯一例外＝新增：新增内容追加在末尾，锁旧位置会把新增项后半段挤出视口，改走 toBottom。
  if (targetIsCurrentNote(eventKey, eventIdx)) {
    noteCheckScrollTop = currentScrollTop();
    noteCheckScrollGuardUntil = Date.now() + NOTE_CHECK_SCROLL_GUARD_MS;
    noteScrollMode = addScroll ? 'toBottom' : 'keep';
    if (!addScroll) flushScrollSave();   // keep：立刻落盘旧位置；toBottom：由滚到底后的 scroll 写入新位置
  }
  try {
    const targetKey = eventKey || KEY;
    const targetIdx = (eventIdx == null) ? IDX : (+eventIdx || 0);
    const targetSrc = (eventSrc == null) ? SRC_FILE : eventSrc;
    const result = await ipcRenderer.invoke('sticky-note-save-edit', { key: targetKey, idx: targetIdx, notes, src: targetSrc });
    if (!result || !result.success) return { ok: false, error: ((result && result.error) || '主进程未确认保存') };
    // 本地缓存同步（外部 include 文件的内容只存在于 refMeta，不走本地 calendar.md）
    markAuthWrite(targetKey, notes);          // ② 陈旧保护的起点：记版本，后面的推送不能在保护窗口内覆盖它
    // ③ 写后校验：回读主程式的权威值，确认真的反映了预期结果（删除的行必须消失／加入的行必须出现）
    const expect = (opts && opts.expect) || null;
    if (expect) {
      const fresh = await fetchAuthoritativeNotes(targetKey);
      if (fresh == null) {
        return { ok: true, warn: '无法回读确认写回结果，请重开便利贴确认内容是否正确' };
      }
      const bad = verifyNoteExpectation(fresh, expect);
      if (bad) return { ok: false, error: bad, verifyFailed: true };
    }
    // 🆕 不再手动发 sticky-note-refresh-request — 主窗 tlOnStickyEdit 保存完会自己调
    //    tlPushStickyRefreshes()（含 include 档路径 tlSaveIncludedEventNotes 本来就有），
    //    主进程收到 sticky-note-sync 后自动给所有已开便利贴窗发 sticky-note-refresh。
    return { ok: true };
  } catch (error) {
    return { ok: false, error: (error && error.message) ? error.message : String(error) };
  } finally {
    addCheckSavePending = false;
  }
}
async function saveStickyNoteContent(notes, errorLabel, eventKey) {
  const r = await commitStickyNoteContent(notes, eventKey, null, null);
  if (!r.ok) window.alert(errorLabel + '失败：' + r.error);
  return r.ok;
}
window.tlToggleNoteCheck = async function (event, uid, line) {
  const checkbox = event && event.target.closest('.ev-cb.interactive');
  if (!checkbox || checkbox.dataset.uid !== uid) return;
  event.preventDefault();
  event.stopPropagation();
  if (addCheckSavePending) return;
  // 画面位置上锁已统一移到 commitStickyNoteContent（所有写回共用），这里不再重复
  // 🆕 ① 底稿权威化：勾选也是整篇写回，底稿必须现拉现用
  const notes = await fetchAuthoritativeNotes(uid);
  if (notes == null) {
    window.alert('无法读取该便利贴的最新内容，已取消更新（请重开便利贴后再试）。');
    return;
  }
  const lines = notes.split('\n');
  if (!Number.isInteger(line) || line < 0 || line >= lines.length) return;
  const match = lines[line].match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
  if (!match) {
    window.alert('该子事件内容已变化，请刷新便利贴后重试');
    return;
  }
  const updatedLine = transformNoteCheck(lines[line], match[2] === ' ');
  if (!updatedLine) return;
  lines[line] = updatedLine;
  await saveStickyNoteContent(lines.join('\n'), '更新子事件', uid);
};
window.tlCalCheckKey = function (event, uid, line) {
  if (!event || ![' ', 'Spacebar', 'Enter'].includes(event.key)) return;
  event.preventDefault();
  window.tlToggleNoteCheck(event, uid, line);
};
window.tlOpenEditNoteCheckDialog = async function (event, uid, line) {
  if (event) { event.preventDefault(); event.stopPropagation(); }
  if (!event || !event.target.closest('.ev-md-edit')) return;
  // 🆕 ① 底稿权威化：打开编辑框时的内容与行号必须取自最新权威值，否则会对错行落笔
  const notes = await fetchAuthoritativeNotes(uid);
  if (notes == null) {
    window.alert('无法读取该便利贴的最新内容，已取消编辑（请重开便利贴后再试）。');
    return;
  }
  const lines = notes.split('\n');
  if (!Number.isInteger(line) || line < 0 || line >= lines.length) return;
  const match = lines[line].match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
  if (!match) {
    window.alert('该子事件内容已变化，请刷新便利贴后重试');
    return;
  }
  noteCheckEditTarget = { uid, line, count: 1 };
  noteBlockEditTarget = null;
  noteSetBlockGutter(false);   // ★ v365：普通子事件编辑框一律不显示块内行号
  noteAddMode = 'check';
  noteExitTableMode();   // 🆕 子事件入口一律用不上网格
  const ov = document.getElementById('addCheckOv');
  const inp = document.getElementById('addCheckInput');
  if (ov) {
    ov.querySelector('.ac-title').textContent = '编辑子事件（CheckBox）';
    ov.querySelector('.ac-hint').textContent = '⌘S 保存（不关闭，可继续编辑）· 关闭请按下方「关闭」按钮（有改动会先问是否保存）；勾选状态会保留，日期标记（[[cr:…]] 建立日／[[dl:…]] 预计完成／[[cp:…]] 完成日，建立日会自动补在最前面）以原文显示可直接编辑；换行（shift+enter）＝拆成多个子事件（第一行保留本条的勾选状态）；清空内容并保存＝删除该子事件（会先确认）';
    ov.classList.add('show');
  }
  bindAddCheckTools();
  if (inp) {
    // 🆕 原文保真：编辑框显示原始文本（含 [[dl:…]]/[[cp:…]] 等 [[]] 符号），不剥离、不折叠空白；保存时直接写回
    inp.value = match[3];
    noteSyncGroupUi(match[3]);   // 🆕 编辑子事件也提供 group 勾选；原文已带 {gp} 时预勾
    inp.placeholder = '输入子事件内容…';
    markAddCheckBaseline();   // 🆕 基线＝开框原文，之后有任何差异都会在关闭前询问
    setTimeout(() => inp.focus(), 0);
  }
};

// ===== 🆕 右键 checkbox 编辑小圆点（.ev-md-edit）→ 下拉菜单「找出相同的项目」 =====
// 目的：多档联运下，同一 checkbox 子事件可能出现在多个 calendar*.md；右键该小圆点 →
//   拿「该子事件的内容（checkbox 文本）」去比对所有便利贴（主档＋并入的联运档都算），找出含相同子事件的其它张。
//   左键 ✎ 仍进编辑（onclick＝tlOpenEditNoteCheckDialog，contextmenu 与 click 分流不冲突）。
let noteFindSameTarget = null;      // { uid＝比对时排除的「自己」, srcUid＝来源/落盘那张, srcTitle, line, text, view }
// 🆕 待搬移目标：右键那颗 checkbox 的身份。noteFindSameRun 会先 noteFindSameClose() 清掉
//    noteFindSameTarget，故「未找到」时另存一份，供结果窗里的「搬移」按钮使用。
let noteFindSameMoveTarget = null;
// 🆕 本次「找出相同」的目标文本（可能是整块多行）：切换时用来做「按内容定位」兜底——
//    当 .md-unit / .ev-cb 都找不到时（例如该贴正文走的是整段渲染分支、没有区块包裹），
//    改用渲染后的纯文字比对定位行元素（2026-10-30：非 checkbox 行切换后不闪烁）。
let noteFindSameCurText = '';
async function noteFindSameOpen(e) {
  noteBlockMenuClose();          // 开任一套菜单前，先收掉另一套，避免重叠
  const dot = e.target.closest && e.target.closest('.ev-md-edit');
  if (!dot) return;              // 不是小圆点：不拦截，交给浏览器原生右键
  e.preventDefault();            // 阻止原生右键
  noteTermMenuClose();           // 🆕 确认要开自己菜单后才收别套（TERM 胶囊菜单）
  noteMenuIncludeClose();
  const uid = dot.getAttribute('data-uid') || '';
  const line = dot.getAttribute('data-line');
  const pt = { x: e.clientX, y: e.clientY };   // await 前先留住坐标（原生事件对象不回收，但留一手更安全）
  // 🆕 投影贴（🔔 提醒／自订 VIEW 贴）的圆点：内文已经带在 data-text 上，不回读来源行程 ——
  //    来源行程可能根本没设便利贴，refMeta／目录里查不到它；而且这里只读，不存在「对错行落笔」。
  const isView = isViewKey(uid);
  let text, srcUid, srcTitle = '', li;
  if (isView) {
    text = (dot.getAttribute('data-text') || '').trim();
    srcUid = dot.getAttribute('data-src') || '';
    srcTitle = (dot.getAttribute('data-stitle') || '').trim();
    li = Number(line);
    if (!text) { window.alert('该提醒没有内容，无法比对相同项目'); return; }
  } else {
    // 🆕  底稿权威化：这里算出的 li 直接决定后续要删／搬哪一行，
    //    用陈旧的 refMeta 会对错行落笔 —— 代价远大于菜单晚几十毫秒弹出，故一律现拉现用。
    const notes = await fetchAuthoritativeNotes(uid);
    if (notes == null) { window.alert('无法读取该便利贴的最新内容，请重开便利贴后再试'); return; }
    const lines = String(notes).split('\n');
    li = Number(line);
    if (!Number.isInteger(li) || li < 0 || li >= lines.length) { window.alert('该子事件内容已变化，请刷新便利贴后重试'); return; }
    const m = lines[li].match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
    if (!m) { window.alert('该子事件内容已变化，请刷新便利贴后重试'); return; }
    text = (m[3] || '').trim();
    srcUid = uid;
    if (!text) { window.alert('该子事件没有内容，无法比对相同项目'); return; }
  }
  // ⚠️ uid＝「自己」的身份证（比对时整张排除）。投影贴的「自己」只有它自己那张 key：
  //    它的内容全是从来源行程的便利贴抓过来的，来源那张恰恰是「找出相同」要给出的答案，
  //    拿 srcUid 当自己排除掉＝必然报「没有找到」（2026-10-27 用户两轮实测抓到）。
  //    自订贴的 key 是 __view__:<规则 id>，所以要原样带 uid，不能写死成 __view__（否则比对排错张）。
  //    来源身份另存 srcUid，只用于把结果标成「它的来源」。
  noteFindSameTarget = { uid: isView ? uid : srcUid, srcUid: srcUid, srcTitle: srcTitle, line: li, text: text, view: isView, dot: dot };
  const menu = document.getElementById('noteFindSameMenu');
  if (!menu) return;
  // ★ v348：菜单里直接显示该小事件在备注原文中的行号（与「切换编辑行程并定位」同一行号口径）。
  const lineInfo = menu.querySelector('[data-act="line"]');
  if (lineInfo) lineInfo.textContent = 'ℹ️ 原文第 ' + (li + 1) + ' 行（备注正文，从 1 开始）';
  // 🆕 投影贴＝只读投影：搬移／删除会异动资料（而且没有对应的落盘位置），菜单里直接收起。
  //    「📝 切换编辑行程并定位」是纯查看动作，VIEW 贴照样保留（它用 data-src 找来源行程）。
  //   ⚠️ 靠 .nami[hidden]{display:none !important}（desktop-note.html）才真的不见：
  //      单靠 hidden 属性会被 .note-addcheck-menu .nami{display:block} 压过去（2026-10-27 实测踩过）
  menu.querySelectorAll('.nami').forEach((item) => {
    const act = item.getAttribute('data-act');
    if (act === 'move' || act === 'del') item.hidden = isView;
  });
  const noteEl = document.getElementById('note');
  const rect = noteEl.getBoundingClientRect();
  menu.classList.add('open');   // 先開，才量得到尺寸（base 是 display:none）
  const mw = menu.offsetWidth || 160;
  const mh = menu.offsetHeight || 40;
  let left = pt.x - rect.left;
  let top = pt.y - rect.top;
  if (top + mh > rect.height - 2) top = Math.max(2, top - mh);   // 太靠下 → 往上翻
  if (left + mw > rect.width - 2) left = Math.max(2, left - mw);  // 太靠右 → 往左翻
  menu.style.left = String(Math.max(2, left)) + 'px';
  menu.style.top = String(top) + 'px';
}
function noteFindSameClose() {
  const menu = document.getElementById('noteFindSameMenu');
  if (menu) menu.classList.remove('open');
  noteFindSameTarget = null;
}
// 🆕 比对前主动让「主进程便利贴目录」收敛。
//    背景：sticky-note-order 回的是主进程的 stickyNoteCatalog 快照，只有主程式整份
//    sticky-note-sync 时才刷新。使用者在另一张便利贴删掉某项后，这份快照往往还是旧的 ——
//    直接拿它比对会把「早就删掉」的项目报成「仍然存在」，产生难以理解的讯息。
//    因此比对前先发一次 refresh-request 让主程式重算并整份 sync，等到回包（或超时）再读。
function awaitStickyNotesSync(timeoutMs, catalogOnly) {
  return new Promise((resolve) => {
    let requestId = '';
    try {
      requestId = 'sticky-find-sync-' + Date.now() + '-' + (++stickyRefreshSeq);
    } catch (e) { resolve(); return; }
    let settled = false;
    const titleEl = document.getElementById('title');
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ipcRenderer.removeListener('sticky-note-refresh-result', onResult); } catch (e) {}
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs || 3000);
    const onResult = (event, result) => {
      if (!result || result.requestId !== requestId) return;
      finish();
    };
    try { ipcRenderer.on('sticky-note-refresh-result', onResult); } catch (e) {}
    ipcRenderer.send('sticky-note-refresh-request', {
      requestId,
      key: KEY,
      idx: IDX,
      title: (titleEl ? (titleEl.textContent || '') : '').replace(/\s+/g, ' ').trim(),
      date: '',
      // 🆕 2026-12-19：搬移查重确认只等目录收敛，不要让主窗发单贴 refresh 重绘当前便利贴——
      //    那次 refresh 携带搬移前的旧 html，会与搬移后新 refresh 竞态、把画面回退成旧内容
      //    （现象：搬移后被搬移的项目仍显示）。整份 sync 仍发，目录照常收敛。
      catalogOnly: !!catalogOnly
    });
  });
}
// 🆕 抽出「重复比对」为共用逻辑：检查某子事件（checkbox 文本）是否在其它便利贴出现相同内容。
//    返回 { allNotes, matches }：matches＝其它含相同 checkbox 文本的便利贴列表（带命中行号，1-based）。
//    两处复用：①「找出相同的项目」；②「搬移项目」前置查重（命中即阻断搬移，避免产生重复资料）。
//    opts.skipSync（2026-12-19）：搬移查重传 true 跳过整份 refresh 等待——搬移落盘前 noteFindSameMove
//      还会现拉 sticky-note-order + fetchAuthoritativeNotes 拿权威原文，前置这趟整份刷新纯属多余等待
//      （主窗要重读整份 calendar.md + 重算全部事件 + 广播所有便利贴窗，实测 300~3000ms）。
//      「找出相同的项目」不传 → 仍等收敛，保持原有语义不变。
async function noteFindSameComputeMatches(target, opts) {
  const curUid = target.uid;
  const curText = target.text;
  // 🆕 先等目录收敛再比对，避免拿快照把已删除的项目报成「仍存在」
  //    ⛔ 搬移前置查重跳过：下方 sticky-note-order 本就是现拉快照，非陈旧 refMeta。
  if (!(opts && opts.skipSync)) await awaitStickyNotesSync();
  let result = null;
  try { result = await ipcRenderer.invoke('sticky-note-order'); } catch (err) { result = null; }
  const allNotes = (result && Array.isArray(result.notes)) ? result.notes : [];
  const allEvents = (result && Array.isArray(result.events)) ? result.events : [];
  // 可搜索集合＝① 便利贴目录（实体便利贴，可翻页切换）＋ ② 全部行程（含未设便利贴的普通行程，
  //    供 VIEW 投影贴找回「来源行程」与「其它普通行程」里的相同内容）。
  // ⚠️ 去重：普通行程若本身就是某张实体便利贴（key===uid），目录版优先（可翻页跳转），事件版跳过，避免同张出现两次。
  const seenStickyKey = new Set();
  const searchList = [];
  allNotes.forEach((n) => {
    if (!n || typeof n.key !== 'string') return;
    if (isViewKey(n.key)) return;            // 🆕 投影贴（🔔＋自订）里本来就是各来源行程内容的复本，算它＝永远「找到相同」，是噪音
    seenStickyKey.add(n.key);
    searchList.push({ kind: 'sticky', note: n, uid: n.key });
  });
  allEvents.forEach((ev) => {
    const uid = ev && ev.uid ? String(ev.uid) : '';
    if (!uid || seenStickyKey.has(uid)) return;   // 已是实体便利贴→用目录版（可翻页跳转）
    searchList.push({ kind: 'event', note: ev, uid });
  });
  // 目标可能是「单行」（旧单行圆点）或「整块」（VIEW 投影贴把连续同类行并成 1 个圆点、data-text 携带整块原文）。
  const curLines = String(curText || '').split('\n');
  const isBlock = curLines.length > 1;
  // 排除「自己」那一张（target.uid＝圆点所在的那张；投影贴的 uid 是 __view__，所以来源那张不会被排掉——
  //   它正是答案本身，见 noteFindSameOpen 的 ⚠️ 注释）；其它張只要「至少含一段与目标完全相同的内容」即视为命中。
  const matches = [];
  searchList.forEach((item) => {
    const n = item.note;
    if (!n) return;
    if (item.kind === 'sticky' && n.key === curUid) return;   // 排除「自己」那张实体便利贴
    const nl = String(n.notes || '').split('\n');
    const hitLines = [];     // 每个命中＝行号数组（单行＝[k+1]；整块＝[起..止] 扁平）
    const hitDone = [];
    if (isBlock) {
      // 🆕 整块比对：在目标备注里找「逐行 trim 后」与 curLines 完全一致的连续行段，记其行号区间。
      for (let k = 0; k + curLines.length <= nl.length; k += 1) {
        let ok = true;
        for (let m = 0; m < curLines.length; m++) {
          if (nl[k + m].trim() !== curLines[m].trim()) { ok = false; break; }
        }
        if (ok) { for (let m = 0; m < curLines.length; m++) { hitLines.push(k + 1 + m); hitDone.push(false); } }
      }
    } else {
      const single = curLines[0].trim();
      for (let k = 0; k < nl.length; k += 1) {
        const raw = nl[k];
        const mm = raw.match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
        // 🆕 同时比对 checkbox 内容（mm[3]）与非 task 行整行（raw.trim()）：
        //    之前只比 checkbox → 投影贴里的「列表/胶囊/段落」行（如 [[超链接执行]]）永远比不到，
        //    而它恰恰常是使用者想找回来源的那一行（2026-10-29 用户回报）。
        const lineText = mm ? (mm[3] || '').trim() : raw.trim();
        if (lineText && lineText === single) { hitLines.push(k + 1); hitDone.push(mm ? (mm[2] !== ' ') : false); }
      }
    }
    if (hitLines.length) matches.push({ note: n, lines: hitLines, doneFlags: hitDone, kind: item.kind, uid: item.uid });
  });
  return { allNotes, allEvents, matches };
}

// 浮层里显示长文案一律截断：便利贴只有 240px 宽，整段回显会把结果盖掉（全文挂 title 悬停看）。
function noteClipText(text, max) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  const lim = max || 36;
  return s.length > lim ? s.slice(0, lim) + '…' : s;
}

async function noteFindSameRun() {
  const target = noteFindSameTarget;
  noteFindSameClose();
  if (!target) return;
  const { matches } = await noteFindSameComputeMatches(target);
  // 🆕 记住本次目标文本：切换时若行号定位不到（区块不存在／行号因过滤位移），改用内容比对兜底
  noteFindSameCurText = String(target.text || '');
  const ov = document.getElementById('findSameOv');
  const list = document.getElementById('findSameList');
  if (!ov || !list) return;
  const titleEl = document.getElementById('findSameTitle');
  const moveBtn = document.getElementById('findSameMoveBtn');
  const clip = noteClipText(target.text);
  const setHead = (txt) => {
    if (!titleEl) return;
    titleEl.textContent = txt;
    titleEl.title = String(target.text || '');   // 悬停看全文
  };
  const itemHtml = (m, tag) => {
    const n = m.note;
    const title = escapeHtml(n.title || '(无标题)');
    const date = n.date ? '（' + escapeHtml(n.date) + '）' : '';
    const src = n.src ? (' @ ' + escapeHtml(n.src)) : ' @ 主档';
    const lineTxt = m.lines.length === 1
      ? '第 ' + m.lines[0] + ' 行'
      : '第 ' + m.lines.join('、') + ' 行';
    // 🆕 切换按钮：data-line0 为 0-based 行号（body 内 .ev-cb[data-line] 用 0-based），点击后翻到该张并滚动到该行；
    //    data-done＝命中首行是否为已完成项目（供「来源贴只看未完成」时给出双闪 toast 例外）。
    //    🆕 data-kind：实体便利贴(sticky)→翻页切换；普通行程(event，如 VIEW 来源)→唤起主程式打开该行程。
    const line0 = m.lines[0] - 1;
    const lineDone = (m.doneFlags && m.doneFlags[0]) ? 1 : 0;
    // 🆕 data-lines：命中行区间的 0-based 行号（逗号分隔，连续块含多行）。普通行程（event）切换时
    //    一并送给主程式，让行程表单的备注框能滚动＋选中＋金底闪烁定位到这些行（见 tlFlashEventFormLines）。
    const lines0 = m.lines.map((x) => x - 1).join(',');
    const jumpAttr = (m.kind === 'event')
      ? ' data-kind="event" data-uid="' + escapeHtml(m.uid || '') + '"'
      : ' data-kind="sticky" data-key="' + escapeHtml(n.key || '') + '"';
    return '<div class="fs-item' + (tag ? ' fs-is-source' : '') + '">' +
      (tag ? '<div class="fs-tag">' + tag + '</div>' : '') +
      '<div class="fs-title">' + title + date + '</div>' +
      '<div class="fs-meta"><span class="fs-src">' + src + ' · ' + lineTxt + '</span>' +
      '<button type="button" class="fs-jump"' + jumpAttr + ' data-lines="' + lines0 + '" data-line0="' + line0 + '" data-done="' + lineDone + '">切换</button></div></div>';
  };
  if (matches.length) {
    // 有找到：列出命中张，标注来源档与命中行号；隐藏「搬移」
    noteFindSameMoveTarget = null;
    setHead('\u{1F50D} 找到相同的子事件（' + clip + '）');
    if (moveBtn) moveBtn.hidden = true;
    // 🆕 投影贴：来源那张必然在结果里，单独标成「它的来源」，与「其它便利贴也有相同内容」分两段
    //    ⚠️ 来源身份用 m.uid（实体便利贴＝key；普通行程＝uid）比对 target.srcUid，两端口径一致
    const source = target.view ? matches.filter((m) => m && m.uid === target.srcUid) : [];
    const others = matches.filter((m) => source.indexOf(m) < 0);
    let html = '<div class="fs-context">' + (target.view
      ? '该提醒的内容出现在以下便利贴中：'
      : '本便利贴第 ' + (target.line + 1) + ' 行的内容，在以下便利贴中也出现：') + '</div>';
    if (source.length) html += '<div class="fs-group">📍 它的来源</div>' + source.map((m) => itemHtml(m, '来源')).join('');
    if (others.length) html += (source.length ? '<div class="fs-group">🔎 其它便利贴也有相同内容</div>' : '') + others.map((m) => itemHtml(m, '')).join('');
    list.innerHTML = html;
  } else {
    // 没找到：自「找出相同」与「搬移」拆分为独立菜单项后，这里只回报「没有找到」，
    // 不再自动进搬移目标选择（要搬移请改用独立的「📤 搬移项目」菜单项）。
    noteFindSameMoveTarget = null;
    setHead('\u{1F50D} 没有找到相同的子事件（' + clip + '）');
    if (moveBtn) moveBtn.hidden = true;
    // 投影贴真的没命中＝来源行程本身没设便利贴（内容是从行程备注抓来的），把这件事讲清楚，
    //   否则使用者会以为「其它便利贴里明明有」（其实那张没上桌面）。
    const fromTxt = target.view && target.srcTitle
      ? '该提醒来自行程「' + escapeHtml(noteClipText(target.srcTitle, 24)) + '」，该行程没有设便利贴。'
      : '';
    list.innerHTML = '<div class="fs-empty" title="' + escapeHtml(String(target.text || '')) + '">' +
      fromTxt + '已比对所有便利贴，没有与「' + escapeHtml(clip) + '」完全相同的子事件。</div>';
  }
  ov.classList.add('show');
}

// 🆕 显示「搬移」目标选择：列出其它便利贴供单选，并显示「搬移」按钮。
//   两种入口共用：① 找出相同项目「未找到」时自动进入；② 菜单直接点「搬移项目」。
//   allNotes 可复用（入口①已拉过目录），未传则自行现拉（入口②）。
async function noteShowMoveTargets(target, allNotes) {
  if (!target) return;
  noteFindSameMoveTarget = target;
  const ov = document.getElementById('findSameOv');
  const list = document.getElementById('findSameList');
  const titleEl = document.getElementById('findSameTitle');
  const moveBtn = document.getElementById('findSameMoveBtn');
  if (!ov || !list) return;
  const isBlock = !!(target.block && Number.isInteger(target.end) && Number.isInteger(target.line));
  const blockLen = isBlock ? (target.end - target.line + 1) : 1;
  const what = isBlock ? ('小事件群（' + blockLen + ' 行）') : '子事件';
  if (titleEl) {
    titleEl.textContent = '📤 搬移此' + what + '（' + noteClipText(target.text) + '）到其它便利贴';
    titleEl.title = String(target.text || '');
  }
  if (!Array.isArray(allNotes)) {
    // 入口②：先让主进程目录收敛，再读（避免列出已删／漏掉新增的便利贴）
    await awaitStickyNotesSync();
    let result = null;
    try { result = await ipcRenderer.invoke('sticky-note-order'); } catch (err) { result = null; }
    allNotes = (result && Array.isArray(result.notes)) ? result.notes : [];
  }
  // 🆕 投影贴（VIEW/🔔提醒/自订规则）不是实体档案、没有可写回的原文，绝不能作为搬移目标——
  //    从候选清单剔除，避免把子事件「搬」进一张只读投影（搬过去也落不了盘、还制造幻影资料）。
  const others = allNotes.filter((n) => n && n.key !== (target.srcUid || target.uid) && !isViewKey(n.key));
  if (moveBtn) moveBtn.hidden = !others.length;
  // 🆕 小事件群是整段删除：交互确认必须说清「删几行、后果、可否复原」（既有删除铁律）。
  const hint = isBlock
    ? '将整个小事件群（' + blockLen + ' 行，含 {gp} 标记）复制到所选便利贴；成功后会从本张删除这 ' + blockLen + ' 行，删除后无法复原。'
    : '将此子事件移动到以下所选择的其他便利贴中（复制过去后从本张删除）：';
  list.innerHTML = others.length
    ? '<div class="fs-move-hint">' + hint + '</div>' +
      others.map((n, i) => {
        const title = escapeHtml(n.title || '(无标题)');
        const date = n.date ? '（' + escapeHtml(n.date) + '）' : '';
        const src = n.src ? escapeHtml(n.src) : '主档';
        return '<label class="fs-move-item">' +
          '<input type="radio" name="fsMoveTarget" value="' + escapeHtml(n.key) + '"' +
          ' data-idx="' + escapeHtml(String(n.idx == null ? 0 : n.idx)) + '"' +
          ' data-src="' + escapeHtml(String(n.src || '')) + '"' + (i === 0 ? ' checked' : '') + '>' +
          '<span class="fs-move-title">' + title + date + '</span>' +
          '<span class="fs-move-src">' + src + '</span></label>';
      }).join('')
    : '<div class="fs-empty">没有其它便利贴可作为搬移目标</div>';
  ov.classList.add('show');
}

// 🆕 「搬移项目」前置查重：进入目标选择前，先检查该子事件是否已在其它便利贴出现相同内容。
//    有相同 → 提示讯息并阻断（不进入搬移目标选择，避免把已重复的资料又搬去别处制造更多重复）；
//    无相同 → 才进入目标选择（复制＋删源）。与「找出相同的项目」共用同一套比对逻辑。
async function noteFindSameMoveCheck(target) {
  if (!target) return;
  if (target.view) { showNoteMoveToast('预览便利贴（🔔 提醒／自订 VIEW 贴）是自动汇总的投影，请到来源行程里搬移', true); return; }
  const isBlock = !!(target.block && Number.isInteger(target.end));
  const what = isBlock ? '小事件群' : '子事件';
  const desc = isBlock ? noteClipText(target.text) : (target.text || '');
  // 🆕 skipSync：搬移前置查重先不等整份 refresh（快路径），省 300~3000ms
  let { allNotes, matches } = await noteFindSameComputeMatches(target, { skipSync: true });
  // 🆕 2026-12-19 修复「刚搬走的内容被误报成其它贴仍存在」：
  //    快路径拿到的 sticky-note-order 目录可能尚未收敛（上一次搬移的 sync 还没被主窗重算/广播完），
  //    把已删除的项目报成「仍存在」。仅在命中时等一次目录收敛再重查确认；
  //    未命中（绝大多数正常搬移）直接走快路径，不增加开销。仍命中才真正阻止。
  if (matches.length) {
    await awaitStickyNotesSync(undefined, true);  // 只收敛目录，不重绘当前贴画面（避免旧 html 竞态回退）
    const rechecked = await noteFindSameComputeMatches(target, { skipSync: true });
    allNotes = rechecked.allNotes;
    matches = rechecked.matches;
  }
  // 🆕 2026-12-19：把查重拿到的目录快照挂在 target 上，供落盘前 noteFindSameMove 复用——
  //    免去落盘前再发一次 sticky-note-order（该 IPC 会触发主窗整份重算+等回包，是搬移慢的主因）。
  //    目标清单本身就来自这份 allNotes，用同一份快照取 title/idx/src 完全一致。
  if (target) target.allNotes = allNotes;
  if (matches.length) {
    // 有相同：阻断搬移，提示使用者先处理重复项（列出命中位置，便于核对）
    const where = matches.map((m) => {
      const n = m.note;
      const title = n.title || '(无标题)';
      const date = n.date ? ('（' + n.date + '）') : '';
      const src = n.src ? (' @ ' + n.src) : ' @ 主档';
      const lineTxt = m.lines.length === 1
        ? ('第 ' + m.lines[0] + ' 行')
        : ('第 ' + m.lines.join('、') + ' 行');
      return title + date + src + ' · ' + lineTxt;
    }).join('；\n');
    window.alert(
      '⚠️ 该' + what + '（' + desc + '）在其它便利贴已存在相同内容：\n\n' + where + '\n\n' +
      '为避免搬移后产生重复资料，已阻止搬移。\n' +
      '请先处理重复项，或改用「找出相同的项目」查看这些相同内容所在的位置。'
    );
    return;
  }
  noteShowMoveTargets(target, allNotes);
}

// 🆕 结果项「切换」按钮：翻到被匹配的那张便利贴，滚动到命中的子事件行并闪烁两下；
//   例外：该项目已完成、而来源便利贴当前只显示未完成 → 无处可滚，弹「双闪」toast 说明即可。
async function noteFindSameSwitchTo(key, line0, done, lines) {
  const ov = document.getElementById('findSameOv');
  if (ov) ov.classList.remove('show');
  // 🆕 该便利贴不在翻页清单里（例如来源那张没开成桌面便利贴、或目前不是翻页模式）→ 无法翻页切换，
  //    退而唤起主程式打开该行程表单并闪烁定位命中行（key＝实体便利贴的 uid，可直接当 uid 用）。
  const idx = (flipOrder && flipOrder.length) ? flipOrder.findIndex((f) => f && f.key === key) : -1;
  if (idx < 0) {
    // 整块命中时传整段行区间（表单里会把整块选中＋闪烁），退化为单行也照旧可用
    noteFindSameOpenSourceEvent(key, (Array.isArray(lines) && lines.length) ? lines : (line0 >= 0 ? [line0] : []));
    return;
  }
  if (idx !== flipIndex) {
    try { await renderFlipPage(idx); } catch (e) { /* 渲染失败也不阻塞滚动尝试 */ }
  }
  // 例外：已完成项目 ＋ 来源贴「只看未完成」→ 该行被过滤、无处可滚，给明确双闪 toast（仍已切到来源贴）
  if (done && state.undoneChecksOnly) {
    showFindSameBlinkToast('该项目已完成 ✅，而「来源便利贴」当前只显示未完成的項目，因此无法滚动定位到它。');
    return;
  }
  // 滚动到命中位置并闪烁（4 秒）。
  // 🆕 改用 noteFindFlashLocated：轮询等翻页重渲染落地，且「行号定位不到」时按内容兜底——
  //    之前只查 .ev-cb[data-line]，非 checkbox 行（列表/胶囊/段落）永远定位不到 → 切换过去毫无反应
  //    （2026-10-30 用户回报：只有 checkbox 开头的项目会闪）。
  noteFindFlashLocated(line0, noteFindSameCurText);
}

// 🆕 依 0-based 行号找出 body 里对应的元素：
//   ① checkbox 子事件行 → .ev-cb[data-line]（逐行独立）；
//   ② 区块（.md-unit[data-start][data-end]，0-based 行区间）→ 命中行落在块内任意一行即算该块。
function noteFindLineEl(line0) {
  const n = Number(line0);
  if (!Number.isFinite(n) || n < 0) return null;
  const cb = document.querySelector('#body .ev-cb[data-line="' + n + '"]');
  if (cb) return cb;
  const units = document.querySelectorAll('#body .md-unit[data-start]');
  for (let i = 0; i < units.length; i += 1) {
    const u = units[i];
    const s = parseInt(u.getAttribute('data-start'), 10);
    if (isNaN(s)) continue;
    const eAttr = u.getAttribute('data-end');
    const e = (eAttr === null || eAttr === '') ? s : parseInt(eAttr, 10);
    if (n >= s && n <= (isNaN(e) ? s : e)) return u;
  }
  return null;
}

// 🆕 把 Markdown 原文压成「可跟渲染后文字比对」的纯文字：
//    去掉链接目标 / 图片 / [[…]] 胶囊标记 / 行首块级符号 / 强调符号，空白归一。
//    用途：「找出相同」的目标文本是**原文**（data-text），而画面上是**渲染后**的 textContent，
//    直接用原文比永远对不上（例如 `- [[超链接执行]] [执行X](exec:...)` → 画面上只有「执行X」）。
function notePlainText(s) {
  return String(s == null ? '' : s)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')     // [文字](链接) → 文字
    .replace(/\[\[[^\]]*\]\]/g, ' ')             // [[dl:/cp:/term:/remind:/超链接执行]] 等标记整段移除
    .replace(/^[\s>#*+~-]+/, ' ')                // 行首块级标记（# > - * + 1. 等）
    .replace(/^\s*\d{1,9}[.)]\s*/, ' ')          // 有序列表序号
    .replace(/[*_`~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// 🆕 按内容在第 #body 里找「最贴合的那一行元素」：以目标首行为准，
//    先找渲染纯文字完全相等的（取最短＝最内层），没有再退化为包含匹配。
//    返回值尽量升级为可闪烁的容器（.md-unit 区块 / .ev-md-check 行）。
function noteFindElByText(text) {
  const root = document.getElementById('body');
  if (!root) return null;
  const firstLine = String(text == null ? '' : text).split('\n').map((l) => l.trim()).find((l) => l) || '';
  const want = notePlainText(firstLine);
  if (want.length < 2) return null;              // 太短容易误命中，宁可不闪
  const nodes = root.querySelectorAll('li, p, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th, .ev-md-check-text');
  let exact = null, fuzzy = null, exactLen = Infinity, fuzzyLen = Infinity;
  for (let i = 0; i < nodes.length; i += 1) {
    const el = nodes[i];
    const plain = notePlainText(el.textContent);
    if (!plain) continue;
    if (plain === want) { if (plain.length < exactLen) { exact = el; exactLen = plain.length; } }
    else if (plain.indexOf(want) >= 0) { if (plain.length < fuzzyLen) { fuzzy = el; fuzzyLen = plain.length; } }
  }
  const hit = exact || fuzzy;
  if (!hit) return null;
  return hit.closest('.md-unit, .ev-md-check') || hit;
}

// 🆕 切换后的「定位＋闪烁」：翻页会重渲染 body（异步取 sticky-note-html），元素引用会失效，
//    故改为轮询——每 120ms 重新找一次，最多约 2.4 秒，找到才滚动＋闪烁（4 秒）。
//    查找顺序：行号（.ev-cb[data-line] / .md-unit 区间）→ 内容（渲染后纯文字比对）。
function noteFindFlashLocated(line0, text) {
  let tries = 0;
  const MAX = 20;                     // 20 × 120ms ≈ 2.4s
  const tick = () => {
    tries += 1;
    const el = noteFindLineEl(line0) || noteFindElByText(text);
    if (el) {
      try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
      setTimeout(() => blinkFoundLineTwice(el), 80);
      return;
    }
    if (tries < MAX) setTimeout(tick, 120);
    else if (typeof showNoteMoveToast === 'function') {
      // 兜底回报：确实切过去了但画面上找不到该行（内容被「只看未完成」过滤／行已变动），
      //   避免使用者以为是「点了没反应」。（双色交错 toast：未主动关闭则 30 秒自动消失）
      showNoteMoveToast('已切换到该便利贴，但画面上没找到这一行（可能被过滤或内容已变动）', true);
    }
  };
  tick();
}

// 🆕 结果项「切换」→ 跳到「普通行程」（VIEW 投影贴的来源行程／未设便利贴的行程）：
//   这类命中不在翻页清单里（没实体便利贴），无法用 renderFlipPage 翻；改为唤起主程式并打开该行程表单。
//   复用既有 wake-main-from-note（action='open'）→ 主程式 open-sticky-event → tlOnStickyOpenEvent → tlOpenEventForm(uid)。
//   ⚠️ lines（0-based 行号区间）必须一起送：主程式据它把备注框滚动到命中行、选中并金底闪烁两次
//      （tlFlashEventFormLines）——否则「切换过去了但找不到内容在哪」（2026-10-30 用户回报）。
function noteFindSameOpenSourceEvent(uid, lines, text) {
  const ov = document.getElementById('findSameOv');
  if (ov) ov.classList.remove('show');
  if (!uid) { window.alert('找不到该行程，无法切换'); return; }
  const payload = { key: uid, action: 'open' };
  if (Array.isArray(lines) && lines.length) payload.lines = lines;
  // 🆕 text 可由调用方显式给（编辑小圆点右键「切换编辑行程并定位」用该小圆点自己的原文）；
  //    未给才退回 noteFindSameCurText（「找出相同」结果窗切换的既有行为）。
  //    ⚠️ 不能一律用全域：右键直接切换时全域可能残留上一次搜寻的文字，会把定位带去错误的行。
  const payloadText = (typeof text === 'string') ? text : noteFindSameCurText;
  if (payloadText) payload.text = payloadText;
  try { ipcRenderer.invoke('wake-main-from-note', payload); }
  catch (err) { window.alert('唤起主程式打开行程失败：' + (err && err.message ? err.message : err)); }
}

// 🆕 区块编辑小圆点（.md-unit-edit）没有 data-text：从渲染后的 .md-unit 取纯文字，
//    作为主程式 tlFlashEventFormLines「行号对不上时按内容找行」的兜底（行号优先，故不要求精确）。
function noteDotBlockText(dot) {
  if (!dot) return '';
  const unit = dot.closest && dot.closest('.md-unit');
  if (!unit) return '';
  const clone = unit.cloneNode(true);
  const btn = clone.querySelector('.md-unit-edit, .ev-md-edit');
  if (btn) btn.remove();
  return String(clone.textContent || '').replace(/\s+/g, ' ').trim();
}

// 🆕 2026-12-25：编辑小圆点 → 独立窗体显示内容。
//   与 include 选项共用 ViewStickyRules.openContentWindow（主题/字号/字重/IPC 单一来源）；
//   这里只负责把当前已渲染的区块克隆出来，去掉编辑把手与徽标，保留原画面结构。
function noteDotContentHtml(dot, kind) {
  if (!dot) return '';
  const root = (dot.closest && dot.closest(kind === 'check' ? '.ev-md-check' : '.md-unit')) || dot;
  const clone = root.cloneNode(true);
  clone.querySelectorAll('.md-unit-edit, .ev-md-edit, .gp-badges').forEach((el) => el.remove());
  clone.querySelectorAll('[contenteditable="true"]').forEach((el) => el.removeAttribute('contenteditable'));
  // 独立窗体里该区块会成为 #body 的最后一项，命中 :last-child 清零 margin 的规则；
  // 把来源区块实际的 padding/margin 固定下来，避免与便利贴原画面出现间距差异。
  const cs = typeof getComputedStyle === 'function' ? getComputedStyle(root) : null;
  if (cs && clone.style) { clone.style.margin = cs.margin; clone.style.padding = cs.padding; }
  return clone.outerHTML || '';
}
function noteOpenDotContentWindow(dot, meta) {
  const m = meta || {};
  const html = noteDotContentHtml(dot, m.kind);
  const noteTitle = String((document.getElementById('title') || {}).textContent || '便利贴').trim();
  let range = '';
  if (Number.isInteger(m.line)) range = '第 ' + (m.line + 1) + ' 行';
  else if (Number.isInteger(m.start)) range = '第 ' + (m.start + 1) + (m.end > m.start ? ('–' + (m.end + 1)) : '') + ' 行';
  const title = noteTitle + (range ? (' · ' + range) : '');
  const idPart = m.uid || 'note';
  const at = Number.isInteger(m.start) ? (m.start + '-' + m.end) : (Number.isInteger(m.line) ? String(m.line) : 'content');
  const opener = window.ViewStickyRules && window.ViewStickyRules.openContentWindow;
  if (typeof opener !== 'function') { window.alert('当前环境不支持打开独立窗体'); return; }
  opener({
    id: 'dot:' + idPart + ':' + at,
    title: title,
    html: html,
    sourceEl: document.getElementById('note'),
    bodyEl: document.getElementById('body'),
    emptyText: '<p>该区块暂无可显示内容</p>',
    dark: document.body.classList.contains('dark')
  }).catch(() => {});
}

// 让命中的行闪烁：checkbox 行取外层 .ev-md-check（金底＋金环脉冲）；
//   非 checkbox 行（列表/胶囊/段落）取 .md-unit 区块，整块闪同样的金底＋金环。
//   ★ 时长 5 秒＝5 个亮段铺满整段，与主窗 tlJumpFlash 同口径：使用者要求「闪久一点、更醒目」。
//     ⛔不要用「两轮×2.5s」：那样每段亮到一半就重启，肉眼变成「闪一下就没了」。
function blinkFoundLineTwice(cbEl, exact) {
  // ★ exact=true（手动定位点）：只闪传进来的这一行，⛔不再爬 .md-unit 外框，
  //   否则围栏小事件群整块与具体行同时闪（用户回报效果叠加）。
  const row = (!exact && cbEl && cbEl.closest)
    ? (cbEl.closest('.ev-md-check') || cbEl.closest('.md-unit') || cbEl)
    : cbEl;
  if (!row) return;
  row.classList.remove('fs-found-blink');
  void row.offsetWidth;   // 强制 reflow，确保重复点击也能重新触发动画
  row.classList.add('fs-found-blink');
  setTimeout(() => { row.classList.remove('fs-found-blink'); }, 5200);
}

// 🆕 关闭结果窗（并清掉待搬移目标，避免残留状态被下次误用）
function hideNoteFindSame() {
  const ov = document.getElementById('findSameOv');
  if (ov) ov.classList.remove('show');
  noteFindSameMoveTarget = null;
}
// 🆕 搬移结果 toast：默认按 ✕ 才关闭；若使用者未主动关闭，则 30 秒后自动关闭。
//   显示期间「正常／reverse」每 2 秒交错切换——normal＝纸底＋字色，reverse＝字色底＋纸色字。
let noteMoveToastTimer = null;        // reverse 交错计时器（setInterval）
let noteMoveToastAutoTimer = null;    // 30 秒自动关闭计时器（setTimeout）
let noteGpMarkToastTimer = null;      // ＋ 加定位点短提示计时器（与搬移 toast 共用容器，必须互斥）
function showNoteMoveToast(message, isError = false) {
  const el = document.getElementById('noteMoveToast');
  const msg = document.getElementById('noteMoveToastMsg');
  if (!el || !msg) return;
  // 重置两个计时器：避免旧 toast 的计时器对新 toast 误触发（尤其 30s 自动关闭会提前关掉新 toast）
  if (noteMoveToastTimer) { clearInterval(noteMoveToastTimer); noteMoveToastTimer = null; }
  if (noteMoveToastAutoTimer) { clearTimeout(noteMoveToastAutoTimer); noteMoveToastAutoTimer = null; }
  if (noteGpMarkToastTimer) { clearTimeout(noteGpMarkToastTimer); noteGpMarkToastTimer = null; }
  msg.textContent = message;
  el.classList.toggle('error', isError);
  el.classList.remove('reverse');
  el.classList.add('show');
  noteMoveToastTimer = setInterval(() => {
    el.classList.toggle('reverse');
  }, 2000);
  // 🆕 未主动关闭则 30 秒后自动关闭
  noteMoveToastAutoTimer = setTimeout(() => {
    hideNoteMoveToast();
  }, 30000);
}
function hideNoteMoveToast() {
  const el = document.getElementById('noteMoveToast');
  if (noteMoveToastTimer) { clearInterval(noteMoveToastTimer); noteMoveToastTimer = null; }
  if (noteMoveToastAutoTimer) { clearTimeout(noteMoveToastAutoTimer); noteMoveToastAutoTimer = null; }
  if (noteGpMarkToastTimer) { clearTimeout(noteGpMarkToastTimer); noteGpMarkToastTimer = null; }
  if (el) {
    el.classList.remove('show');
    el.classList.remove('reverse');
    el.classList.remove('blink2');
  }
}

// 🆕 「双闪」toast：复用搬移 toast 容器，给一条需要醒目提示的讯息（如「已完成项目无处可滚」），
//    toast 本体闪烁两下后，约 4.5 秒自动关闭（短于搬移 toast 的 30 秒）。
let findSameBlinkTimer = null;
let findSameBlinkAuto = null;
function showFindSameBlinkToast(message) {
  const el = document.getElementById('noteMoveToast');
  const msg = document.getElementById('noteMoveToastMsg');
  if (!el || !msg) return;
  // 先清掉搬移 toast 自身的计时器与双闪计时器，避免互相干扰
  if (noteMoveToastTimer) { clearInterval(noteMoveToastTimer); noteMoveToastTimer = null; }
  if (noteMoveToastAutoTimer) { clearTimeout(noteMoveToastAutoTimer); noteMoveToastAutoTimer = null; }
  if (noteGpMarkToastTimer) { clearTimeout(noteGpMarkToastTimer); noteGpMarkToastTimer = null; }
  if (findSameBlinkTimer) { clearTimeout(findSameBlinkTimer); findSameBlinkTimer = null; }
  if (findSameBlinkAuto) { clearTimeout(findSameBlinkAuto); findSameBlinkAuto = null; }
  msg.textContent = message;
  el.classList.remove('reverse');
  el.classList.add('error');     // 红边，更醒目
  el.classList.add('show', 'blink2');
  // 双闪动画（1.2s）结束后去掉 blink2（保留 show，随后自动关闭）
  findSameBlinkTimer = setTimeout(() => { if (el) el.classList.remove('blink2'); }, 1300);
  findSameBlinkAuto = setTimeout(() => { hideNoteMoveToast(); }, 4500);
}

// 🆕 搬移：把当前便利贴的这个子事件复制到所选便利贴，并从当前便利贴删除该子事件。
//    顺序＝「先复制到目标，成功后才从当前删除」——目标写入失败时原行仍在，不会丢数据。
async function noteFindSameMove() {
  const target = noteFindSameMoveTarget;
  if (!target) return;
  if (target.view) { showNoteMoveToast('预览便利贴（🔔 提醒／自订 VIEW 贴）是自动汇总的投影，请到来源行程里搬移', true); return; }
  const selfUid = target.srcUid || target.uid;   // 要落盘的那张（比对时 target.uid 可能是「自己」的保留字 __view__）
  const checked = document.querySelector('#findSameList input[name="fsMoveTarget"]:checked');
  if (!checked) { showNoteMoveToast('请先选择一张要搬移过去的便利贴', true); return; }
  const destKey = String(checked.value || '');
  const destIdx = checked.getAttribute('data-idx');
  const destSrc = String(checked.getAttribute('data-src') || '');
  if (!destKey || destKey === selfUid) { showNoteMoveToast('目标便利贴无效', true); return; }
  // 🆕 双保险：即便清单被绕过，也绝不允许搬进投影贴（它没有实体档、落不了盘）
  if (isViewKey(destKey)) { showNoteMoveToast('预览便利贴（🔔 提醒／自订 VIEW 贴）是自动汇总的投影，不能作为搬移目标', true); return; }

  // 🆕 2026-12-19 提速：不再发 sticky-note-order IPC（该 handler 会触发主窗整份重算+等回包 2000ms，
  //    是搬移比手动「复制+加入+删除」慢一大截的主因）。改用查重阶段已拿到的目录快照 + refMeta 快路径，
  //    与手动删除/加入同口径（它们从不调 order IPC，所以快）。
  const allNotes = (target && Array.isArray(target.allNotes)) ? target.allNotes : [];
  const dest = allNotes.find((n) => n && n.key === destKey);
  if (!dest) { showNoteMoveToast('找不到所选便利贴，无法搬移', true); return; }
  // 本地 refMeta 优先（即时权威）；缺 key 时退回快照；都不命中才让 fetchAuthoritativeNotes 发 order IPC 兜底。
  const destNotesRaw = await fetchAuthoritativeNotes(destKey, allNotes);
  const curNotes = await fetchAuthoritativeNotes(selfUid, allNotes);
  if (destNotesRaw == null || curNotes == null) {
    showNoteMoveToast('无法读取便利贴的最新内容，已取消搬移', true);
    return;
  }
  const destNotes = String(destNotesRaw || '');

  const lines = curNotes.split('\n');
  const li = target.line;
  // 🆕 小事件群（{gp}）＝一个「小事件」，整群一起搬；文案与 toast 一律按这个身份走
  const what = (target.block && Number.isInteger(target.end)) ? '小事件群' : '子事件';
  if (!Number.isInteger(li) || li < 0 || li >= lines.length) {
    showNoteMoveToast('该' + what + '（' + noteClipText(target.text || '') + '）内容已变化，请刷新便利贴后重试', true);
    return;
  }
  // 🆕 整段分支：一次搬 [line..end] 的**原文**（含行尾 {gp}、cr/cp 标记），不能只搬第一行；
  //    少了 {gp} 目标贴里这些行不再连续同组，会散成多个小事件，分组语义就没了。
  const isBlock = !!(target.block && Number.isInteger(target.end));
  if (isBlock && (target.end < li || target.end >= lines.length)) {
    showNoteMoveToast('该小事件群内容已变化，请刷新便利贴后重试', true); return;
  }
  const count = isBlock ? (target.end - li + 1) : 1;
  const movedLines = lines.slice(li, li + count);
  const movedText = movedLines.join('\n');
  const label = noteClipText(target.text || movedText);

  const btn = document.getElementById('findSameMoveBtn');
  if (btn) btn.disabled = true;
  let ok = false;
  let msg = '';
  try {
    // ① 先复制到目标便利贴末尾（保留整段原文与 {gp}/cr/cp 标记）
    //    🆕 写后回读校验：整段每一行都必须出现在目标便利贴，否则视为失败、绝不继续删来源（避免两边都丢）
    //    🆕 整群多补一个空行：目标贴末尾若正好也是无名 {gp} 行，直接接上会连续合并成同一群，
    //       搬过去就不是「独立的一个小事件群」了；空行是 tlSplitMdBlocks 的硬分隔。
    const sep = isBlock ? '\n\n' : '\n';
    const newDest = destNotes ? (destNotes.replace(/\s+$/, '') + sep + movedText) : movedText;
    const rAdd = await commitStickyNoteContent(newDest, destKey, destIdx, destSrc, {
      expect: { present: movedLines }
    });
    if (!rAdd.ok) {
      msg = '搬移失败：无法写入所选便利贴（' + rAdd.error + '）';
    } else if (rAdd.warn) {
      ok = true;
      msg = '✅ 已将此' + what + '（' + label + '）复制到「' + (dest.title || '(无标题)') + '」。' + rAdd.warn;
    } else {
      // ② 再从当前便利贴删除；🆕 删除后回读确认整段真的消失了
      const rest = lines.slice();
      rest.splice(li, count);
      const rDel = await commitStickyNoteContent(rest.join('\n'), selfUid, IDX, SRC_FILE, {
        expect: { absent: movedLines }
      });
      if (rDel.ok) {
        ok = true;
        msg = '✅ 已将此' + what + '（' + label + '）搬移到「' + (dest.title || '(无标题)') + '」'
          + (rDel.warn ? ('。' + rDel.warn) : '');
      } else {
        msg = '⚠️ 已复制此' + what + '（' + label + '）到「' + (dest.title || '(无标题)') + '」，但从当前便利贴删除失败（' + rDel.error + '）'
          + (rDel.verifyFailed ? '。请先重开便利贴确认后再处理重复的内容。' : '');
      }
    }
  } finally {
    if (btn) btn.disabled = false;
  }
  hideNoteFindSame();
  showNoteMoveToast(msg, !ok);
  // ⏸ 2026-12-19：搬移成功后**不主动刷新画面**（用户要求先观察不刷新的基线行为）。
  //    翻页模式下落盘链的 tlPushStickyRefreshes(true) 只发 sync、清单未变不重绘；
  //    查重确认 catalogOnly=true 也只收敛目录、主窗跳过 refresh —— 两条都不重绘画面，保持现状。
  //    如需恢复自动刷新：在 showNoteMoveToast 之后调用一次不带 catalogOnly 的 awaitStickyNotesSync()。
}

// 🆕 菜单项「删除此小事件」：删前 confirm（含内容预览），确认后从当前便利贴移除该行并落盘，
//    再以「常驻 toast ＋ ✕ 关闭钮」回报结果（与搬移共用同一套 toast 样式）。
async function noteFindSameDelete() {
  const target = noteFindSameTarget;
  if (!target) return;
  if (target.view) { noteFindSameClose(); showNoteMoveToast('预览便利贴（🔔 提醒／自订 VIEW 贴）是自动汇总的投影，请到来源行程里删除', true); return; }
  const selfUid = target.srcUid;   // 要落盘的那张便利贴（一般贴 srcUid===uid；投影贴已在上面早退，不会用到 __view__）
  noteFindSameClose();   // 先收菜单，再弹确认框（避免确认框背后残留菜单）
  // 🆕 ① 底稿权威化：重拉最新内容（不用可能陈旧的 refMeta），避免删错行或拿到旧底稿整篇覆写
  const curNotes = await fetchAuthoritativeNotes(selfUid);
  if (curNotes == null) { showNoteMoveToast('无法读取该便利贴的最新内容，已取消删除', true); return; }
  const lines = curNotes.split('\n');
  const li = target.line;
  if (!Number.isInteger(li) || li < 0 || li >= lines.length) {
    showNoteMoveToast('该子事件内容已变化，请刷新便利贴后重试', true);
    return;
  }
  const m = lines[li].match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
  if (!m) { showNoteMoveToast('该子事件内容已变化，请刷新便利贴后重试', true); return; }
  const label = (m[3] || '').trim();
  // 铁律：删除数据前必须交互确认，且告知「删什么、后果、可否恢复」
  const ok = window.confirm(
    '确定要删除这个子事件吗？\n\n' +
    '内容：' + (label || '(无内容)') + '\n\n' +
    '删除后会从当前便利贴移除并立即存档，无法复原。'
  );
  if (!ok) { showNoteMoveToast('已取消删除'); return; }
  noteFindSameTarget = null;
  noteFindSameMoveTarget = null;
  const rest = lines.slice();
  rest.splice(li, 1);
  // 🆕 ③ 写后回读校验：确认这一行真的消失了，避免「画面消失、实际还在」的假象
  const r = await commitStickyNoteContent(rest.join('\n'), selfUid, IDX, SRC_FILE, {
    expect: { absent: [lines[li]] }
  });
  showNoteMoveToast(r.ok
    ? ('✅ 已删除子事件' + (label ? ('：' + label) : '') + (r.warn ? ('。' + r.warn) : ''))
    : ('⚠️ 删除失败（' + r.error + '）'), !r.ok);
}

// 🆕 「复制内容」：把右键那颗 checkbox 的子事件内容（文本）写入系统剪贴板，并以常驻 toast 回报。
async function noteFindSameCopy(t) {
  if (!t) return;
  const text = (t.text || '').trim();
  if (!text) { showNoteMoveToast('该子事件没有内容，无法复制', true); return; }
  try {
    // 复用全局既有的剪贴板 IPC（与浮层「复制」按钮同源：write-text-to-clipboard）
    const result = await ipcRenderer.invoke('write-text-to-clipboard', text);
    if (!result || result.success !== true) throw new Error((result && result.error) || '写入剪贴板失败');
    showNoteMoveToast('✅ 已复制内容（' + text + '）', false);
  } catch (error) {
    showNoteMoveToast('复制失败：' + (error && error.message ? error.message : error), true);
  }
}


function stickyBlockTypeName(type) {
  return ({ code: '代码块', table: '表格', heading: '标题', hr: '分隔线', quote: '引用', list: '列表', para: '段落', gp: '分组' })[type] || '区块';
}
// 🆕 右键 区块编辑小圆点（.md-unit-edit）→ 区块级菜单「切换／编辑／复制／搬移／删除」，
//   🆕 2026-12-19：「📤 搬移项目」对所有实体区块开放——搬移＝把 [start..end] 原文搬到目标贴，
//      与内容类型无关（macro／列表／段落／表格／代码／{gp}／标示一视同仁）；仅只读投影贴不显示。
//      搬移与「复制区块内容」共用同一套取原文逻辑：fetchAuthoritativeNotes → lines.slice(start, end+1)。
let noteBlockMenuTarget = null;   // { uid, start, end, type, mk, dot }
function noteBlockMenuOpen(e) {
  const dot = e.target.closest && e.target.closest('.md-unit-edit');
  if (!dot) return;              // 不是区块把手：交给浏览器原生右键
  e.preventDefault();            // 阻止原生右键
  const uid = dot.getAttribute('data-uid') || '';
  const start = parseInt(dot.getAttribute('data-start') || '-1', 10);
  const end = parseInt(dot.getAttribute('data-end') || '-1', 10);
  const type = dot.getAttribute('data-type') || '';
  // 🆕 2026-11-11：整行就是一个 [[…]] 标示的单元（闹铃／提醒／收藏／术语／日期标记）＝一个小事件项目
  const isMk = dot.getAttribute('data-mk') === '1';
  if (!uid || !Number.isInteger(start) || start < 0 || !Number.isInteger(end) || end < start) {
    window.alert('该区块信息不完整，无法打开菜单'); return;
  }
  noteBlockMenuTarget = { uid, start, end, type, mk: isMk, dot };
  noteFindSameClose();           // 关掉另一套菜单，避免重叠
  noteTermMenuClose();
  noteMenuIncludeClose();
  const menu = document.getElementById('noteBlockMenu');
  if (!menu) return;
  // ★ v348：菜单里直接显示该区块在备注原文中的行号（与「切换编辑行程并定位」同一口径）。
  const lineInfo = menu.querySelector('[data-act="line"]');
  if (lineInfo) {
    lineInfo.textContent = 'ℹ️ 原文第 ' + (start + 1) + (end > start ? ('–' + (end + 1)) : '') +
      ' 行（备注正文，从 1 开始）';
  }
  // 🆕 2026-12-19：任何区块都可搬移——搬移＝把 [start..end] 原文搬到目标贴，与内容类型无关；
  //    只排除只读投影贴（无原文可写回）。靠 .nami[hidden]{display:none !important} 才真的隐藏。
  menu.querySelectorAll('.nami').forEach((item) => {
    const act = item.getAttribute('data-act');
    // 🆕 搬移对所有实体区块开放（macro／列表／段落／{gp}／标示一视同仁）；颜色动画仍只属 {gp}
    if (act === 'move') item.hidden = isViewKey(uid);
    else if (act === 'color' || act === 'name') item.hidden = (type !== 'gp' || isViewKey(uid));
  });
  menu.classList.add('open');
  const r = menu.getBoundingClientRect();
  let x = e.clientX, y = e.clientY;
  if (x + r.width > window.innerWidth) x = Math.max(0, window.innerWidth - r.width - 4);
  if (y + r.height > window.innerHeight) y = Math.max(0, window.innerHeight - r.height - 4);
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';
}
function noteBlockMenuClose() {
  const menu = document.getElementById('noteBlockMenu');
  if (menu) menu.classList.remove('open');
  noteBlockMenuTarget = null;
}
// 🆕 右键 VIEW 投影贴「切换徽标」（.vsr-group-head 标题区）→ 下拉菜单：
//   菜单项1＝原左键行为（切换到来源行程编辑器，复用 noteFindSameOpenSourceEvent）；
//   菜单项2＝仅滚动定位到 calendar 该事件所在位置（不开编辑器，action='scroll'）。
//   与 #noteFindSameMenu / #noteBlockMenu 平行，但只认 .vsr-group-head（标题区），不认小圆点。
let vsrGotoSrc = '';
function vsrGotoMenuOpen(e) {
  const head = e.target.closest && e.target.closest('.vsr-group-head');
  if (!head) return;            // 不在标题区：不拦截，交给浏览器原生右键（也避免误关其它菜单）
  const src = head.getAttribute('data-src') || '';
  if (!src) return;
  e.preventDefault();           // 阻止原生右键
  // ⚠️ 关键：关掉另两套菜单的动作必须放在「确认要开自己菜单」之后，
  //   否则本全局 contextmenu 监听会在每次右键都先跑、把 noteFindSameOpen/noteBlockMenuOpen
  //   刚打开的「编辑小圆点」菜单（#noteFindSameMenu / #noteBlockMenu）立刻关掉（2026-10-31 实测踩雷）。
  noteFindSameClose();          // 开这套菜单前，先收掉另三套，避免重叠
  noteBlockMenuClose();
  noteTermMenuClose();
  noteMenuIncludeClose();
  vsrGotoSrc = src;
  const menu = document.getElementById('vsrGotoMenu');
  if (!menu) return;
  const noteEl = document.getElementById('note');
  const rect = noteEl.getBoundingClientRect();
  menu.classList.add('open');   // 先開，才量得到尺寸（base 是 display:none）
  const mw = menu.offsetWidth || 190;
  const mh = menu.offsetHeight || 64;
  let left = e.clientX - rect.left;
  let top = e.clientY - rect.top;
  if (top + mh > rect.height - 2) top = Math.max(2, top - mh);   // 太靠下 → 往上翻
  if (left + mw > rect.width - 2) left = Math.max(2, left - mw);  // 太靠右 → 往左翻
  menu.style.left = String(Math.max(2, left)) + 'px';
  menu.style.top = String(top) + 'px';
}
function vsrGotoMenuClose() {
  const menu = document.getElementById('vsrGotoMenu');
  if (menu) menu.classList.remove('open');
  vsrGotoSrc = '';
}
// 🆕 右键正文里的 TERM 术语胶囊（.tl-term-cap[data-term]）→ 下拉菜单「显示此 TERM 的子节点／父节点／详细说明」。
//   便利贴自己没有术语表 → 三项都唤起主程式开 📖 术语表（wake-main-from-note action='glossary'），
//   前两项套父阶过滤，第三项 mode='detail' 只显示该术语＋围栏 TERM=NAME 的详细说明。
//   胶囊 HTML 由主窗渲染后经 IPC 送来，本窗体只读 data-term，不自己解析 TERM（第四份解析器只存在于主进程字典）。
//   与 #noteFindSameMenu / #noteBlockMenu / #vsrGotoMenu 平行：只认术语胶囊，定位口径照抄 vsrGotoMenuOpen。
let noteTermMenuName = '';
function noteTermMenuOpen(e) {
  const cap = e.target.closest && e.target.closest('.tl-term-cap[data-term]');
  if (!cap) return;              // 不是术语胶囊：不拦截，交给浏览器原生右键（也避免误关其它菜单）
  const name = cap.getAttribute('data-term') || '';
  if (!name) return;
  e.preventDefault();
  // ⚠️ 关别套菜单必须在「确认要开自己菜单」之后（同 vsrGotoMenuOpen 的 2026-10-31 踩雷注释）
  noteFindSameClose();
  noteBlockMenuClose();
  vsrGotoMenuClose();
  noteTermMenuName = name;
  const menu = document.getElementById('noteTermMenu');
  if (!menu) return;
  menu.querySelectorAll('.nami').forEach((item) => { item.disabled = false; item.title = ''; });
  menu.classList.add('open');    // 先開，才量得到尺寸（base 是 display:none）
  const noteEl = document.getElementById('note');
  const rect = noteEl.getBoundingClientRect();
  const mw = menu.offsetWidth || 190;
  const mh = menu.offsetHeight || 64;
  let left = e.clientX - rect.left;
  let top = e.clientY - rect.top;
  if (top + mh > rect.height - 2) top = Math.max(2, top - mh);   // 太靠下 → 往上翻
  if (left + mw > rect.width - 2) left = Math.max(2, left - mw);  // 太靠右 → 往左翻
  menu.style.left = String(Math.max(2, left)) + 'px';
  menu.style.top = String(top) + 'px';
  noteTermMenuRefreshKin(name);
}
function noteTermMenuClose() {
  const menu = document.getElementById('noteTermMenu');
  if (menu) menu.classList.remove('open');
  noteTermMenuName = '';
}
// 🆕 2026-12-24：右键 {menu} 执行结果里的 include 选项（.gp-menu-chip[data-menu-directive]）→
//   下拉选单「📍 跳转到 include 内容的定位点」。只认指令为 {include NAME=...} / {include TERM=...} 的 chip；
//   picture= 或 {list}/{whereuse} 等非 include 选项不拦截，交浏览器原生右键。
//   定位本身不另写算法：复用 wake-main-from-note 既有 gp-name-jump / gp-term-jump → 主窗 tlJumpToGpName/Term。
let noteMenuIncludeTarget = null;
function noteMenuIncludeOpen(e) {
  let chip = e.target && e.target.closest && e.target.closest('.gp-menu-chip[data-menu-directive]');
  // ★ 2026-12-26：{enum} 枚举胶囊（.gp-enum-chip）右键也弹出同一套下拉选单
  //   （与 {menu}/{list...toMenu} 的菜单项同口径）。enum 胶囊带 data-nav-kind + data-item-name，
  //   ⛔没有 data-menu-directive，原本在下面 if(!chip) return 处被放掉 → 右键只出浏览器原生菜单。
  //   TERM/NAME → 走 gp-term/name-jump；STICKY/SCHEDULE → 走 gp-locate-jump（与左键 ⏎ 同链）。
  let enumChip = null;
  if (!chip) {
    enumChip = e.target && e.target.closest && e.target.closest('.gp-enum-chip[data-nav-kind][data-item-name]');
  }
  const menu = document.getElementById('noteMenuIncludeMenu');
  const info = menu ? menu.querySelector('.nami[data-act="line"]') : null;
  const jumpBtn = menu ? menu.querySelector('.nami[data-act="jump-include"]') : null;
  const winBtn = menu ? menu.querySelector('.nami[data-act="show-include-window"]') : null;
  // 打开菜单并定位到鼠标处（schedule/include/enum 三分支共用同一段）
  const popupMenuAt = () => {
    if (!menu) return;
    menu.classList.add('open');    // 先开才量得到尺寸（base 是 display:none）
    const noteEl = document.getElementById('note');
    const rect = noteEl.getBoundingClientRect();
    const mw = menu.offsetWidth || 200;
    const mh = menu.offsetHeight || 64;
    let left = e.clientX - rect.left;
    let top = e.clientY - rect.top;
    if (top + mh > rect.height - 2) top = Math.max(2, top - mh);
    if (left + mw > rect.width - 2) left = Math.max(2, left - mw);
    menu.style.left = String(Math.max(2, left)) + 'px';
    menu.style.top = String(top) + 'px';
  };
  // ★ {enum} 枚举胶囊分支
  if (enumChip) {
    const k = String(enumChip.getAttribute('data-nav-kind') || '').toUpperCase();
    const name = String(enumChip.getAttribute('data-item-name') || '').trim();
    if (!name) return;   // 名称空 → 不拦，交原生右键
    const isSchedEnum = (k === 'STICKY' || k === 'SCHEDULE');
    e.preventDefault();
    e.stopPropagation();
    noteFindSameClose();
    noteBlockMenuClose();
    vsrGotoMenuClose();
    noteTermMenuClose();
    if (isSchedEnum) {
      // enum 日程项 ⛔没有 uid（左键 ⏎ 走 .gp-locate-go → gp-locate-jump），
      //   与 schedule（{list...toMenu} 带 uid → gp-schedule-jump）不同链，单独 kind 分流。
      const sDate = String(enumChip.getAttribute('data-nav-date') || '').trim();
      const sLine = parseInt(enumChip.getAttribute('data-nav-line'), 10) || 1;
      noteMenuIncludeTarget = {
        kind: 'enum-schedule', name: name,
        title: name, date: sDate, line: sLine,
        chip: enumChip
      };
      if (info) info.textContent = 'ℹ️ 目标：' + name + (sDate ? ' · ' + sDate : '');
      if (jumpBtn) { jumpBtn.textContent = '⏎ 跳转到该日程／便利贴'; jumpBtn.title = '开启对应便利贴并定位到该项目'; }
      if (winBtn) winBtn.title = '在独立窗体中显示该日程／便利贴的内容';
    } else {
      const eKind = (k === 'TERM') ? 'term' : 'name';
      noteMenuIncludeTarget = { kind: eKind, name: name, chip: enumChip };
      if (info) info.textContent = (k === 'TERM' ? 'ℹ️ 术语目标：' : 'ℹ️ 围栏目标：') + name;
      if (jumpBtn) { jumpBtn.textContent = '📍 跳转到' + (k === 'TERM' ? '术语' : '围栏') + '定位点'; jumpBtn.title = '跳转到该' + (k === 'TERM' ? '术语' : '围栏名称') + '的定义位置'; }
      if (winBtn) winBtn.title = '在独立窗体中显示该选项已展开的内容';
    }
    popupMenuAt();
    return;
  }
  // ★ 2026-12-31：指令的「展开结果」框（fieldset.gp-include-box，仅纯 include 指令）右键也弹同一选单，
  //   与「{menu} 选项胶囊右键」完全同口径：复用 #noteMenuIncludeMenu + 同一跳转/独立窗体链。
  //   ⛔ 复合结果框（{menu}/{list}/{whereuse}/{enum}/{BREAKDOWN}/pmenu 等共用 .gp-include-box）不拦截；
  //   点在 ⚙ 属性抽屉或折叠把手上也不拦截（交给各自控件）。
  //   放在本守卫前：胶囊右键优先，框内其他区域才落到这里。
  const box = !chip && e.target && e.target.closest && e.target.closest('.gp-include-box');
  if (box && box.getAttribute('data-gp-include') &&
      !box.matches('.gp-menu-box, .gp-enum-box, .gp-whereuse-box, .gp-breakdown-box, .gp-name-list-box, .gp-pmenu-box') &&
      !(e.target.closest('.gp-gp-drawer, .gp-gp-drawer-handle, .gp-include-fold-btn'))) {
    const dirEl = box.querySelector(':scope > .gp-include-directive');
    const directive = String((dirEl && dirEl.textContent) || '').trim();
    const parseDir = (typeof window !== 'undefined' && window.ViewStickyRules && window.ViewStickyRules.parseIncludeToken)
      ? window.ViewStickyRules.parseIncludeToken : null;
    if (parseDir && /^\{\s*include\s/i.test(directive)) {
      const bp = parseDir(directive);
      const bName = String((bp && bp.name) || '').trim();
      const bKind = String((bp && bp.kind) || '').toLowerCase();
      if (bName && (bKind === 'name' || bKind === 'term' || bKind === 'schedule')) {
        e.preventDefault();
        e.stopPropagation();
        noteFindSameClose();
        noteBlockMenuClose();
        vsrGotoMenuClose();
        noteTermMenuClose();
        noteMenuIncludeTarget = {
          name: bName, kind: bKind, date: String((bp && bp.date) || ''),
          chip: box, fromBox: true
        };
        if (info) info.textContent = 'ℹ️ include 目标：' + bName;
        if (jumpBtn) { jumpBtn.textContent = '📍 跳转到 include 内容的定位点'; jumpBtn.title = '跳转到该 include 所引用具名围栏的定义位置'; }
        if (winBtn) winBtn.title = '在独立窗体中显示该 include 选项已展开的内容';
        popupMenuAt();
        return;
      }
    }
  }
  if (!chip) return;
  const dir = String(chip.getAttribute('data-menu-directive') || '').trim();
  // ★ 2026-12-25：{list STICKY/SCHEDULE ... toMenu=true} 的菜单项也以同一右键选单弹出
  //   （与 {list NAME ... toMenu=true} 同口径）。这类 chip 的 data-menu-directive 是
  //   {locate STICKY="标题" DATE="日期" LINE=1}，不是 {include ...}，原本在这里被放掉。
  //   跳转语义＝跳转到该日程/便利贴（复用 chip 预览里内嵌的 .gp-schedule-ref 按钮属性），
  //   独立窗体语义＝显示该 chip 已展开的 data-content（预览 HTML），与 include 项一致。
  const isSchedule = /^\s*\{locate\s+(STICKY|SCHEDULE)\b/i.test(dir);
  if (isSchedule) {
    // ★ 2026-12-28：全懒渲染后不再有 data-content，uid/title/date 直接读 chip 元数据。
    const viewKey = String(chip.getAttribute('data-gp-view-key') || '').trim();
    const uid = String(chip.getAttribute('data-gp-schedule-uid') || '').trim();
    const sTitle = String(chip.getAttribute('data-gp-schedule-title') || '').trim();
    const sDate = String(chip.getAttribute('data-gp-schedule-date') || '').trim();
    if (viewKey ? (!sTitle) : (!uid || !sTitle || !/^\d{4}-\d{2}-\d{2}$/.test(sDate))) return;  // 信息不全 → 不拦，交原生右键
    e.preventDefault();
    e.stopPropagation();
    noteFindSameClose();
    noteBlockMenuClose();
    vsrGotoMenuClose();
    noteTermMenuClose();
    noteMenuIncludeTarget = {
      kind: 'schedule',
      name: String(chip.textContent || '').trim(),
      uid: uid, viewKey: viewKey, title: sTitle, date: sDate,
      chip: chip
    };
    if (info) info.textContent = 'ℹ️ 目标：' + sTitle + ' · ' + (viewKey ? 'VIEW' : sDate);
    if (jumpBtn) { jumpBtn.textContent = '⏎ 跳转到该日程／便利贴'; jumpBtn.title = '开启对应便利贴并定位到该项目'; }
    if (winBtn) winBtn.title = '在独立窗体中显示该日程／便利贴的内容';
    if (!menu) return;
    menu.classList.add('open');    // 先开才量得到尺寸
    const noteEl = document.getElementById('note');
    const rect = noteEl.getBoundingClientRect();
    const mw = menu.offsetWidth || 200;
    const mh = menu.offsetHeight || 64;
    let left = e.clientX - rect.left;
    let top = e.clientY - rect.top;
    if (top + mh > rect.height - 2) top = Math.max(2, top - mh);
    if (left + mw > rect.width - 2) left = Math.max(2, left - mw);
    menu.style.left = String(Math.max(2, left)) + 'px';
    menu.style.top = String(top) + 'px';
    return;
  }
  if (!/^\s*\{include\s/i.test(dir)) return;
  const parse = (typeof window !== 'undefined' && window.ViewStickyRules && window.ViewStickyRules.parseIncludeToken)
    ? window.ViewStickyRules.parseIncludeToken : null;
  if (!parse) return;
  const p = parse(dir);
  const name = String((p && p.name) || '').trim();
  const kind = String((p && p.kind) || '').toLowerCase();
  if (!name || (kind !== 'name' && kind !== 'term' && kind !== 'schedule')) return;
  e.preventDefault();
  e.stopPropagation();
  noteFindSameClose();
  noteBlockMenuClose();
  vsrGotoMenuClose();
  noteTermMenuClose();
  //   全懒渲染：只在点「以独立窗体显示内容」时按需现算，⛔不重新解析原文或写回。
  //   主题/字号/字重与 IPC 包装统一交给 ViewStickyRules.openContentWindow。
  noteMenuIncludeTarget = {
    name: name,
    kind: kind,
    date: String((p && p.date) || ''),
    chip: chip
  };
  if (!menu) return;
  if (info) info.textContent = 'ℹ️ include 目标：' + name;
  // ★ 还原：上一次若开的是 schedule 项，这两个按钮的文字/title 被改过，开 include 项时复原。
  if (jumpBtn) { jumpBtn.textContent = '📍 跳转到 include 内容的定位点'; jumpBtn.title = '跳转到该 include 所引用具名围栏的定义位置'; }
  if (winBtn) winBtn.title = '在独立窗体中显示该 include 选项已展开的内容';
  menu.classList.add('open');    // 先开才量得到尺寸（base 是 display:none）
  const noteEl = document.getElementById('note');
  const rect = noteEl.getBoundingClientRect();
  const mw = menu.offsetWidth || 200;
  const mh = menu.offsetHeight || 64;
  let left = e.clientX - rect.left;
  let top = e.clientY - rect.top;
  if (top + mh > rect.height - 2) top = Math.max(2, top - mh);
  if (left + mw > rect.width - 2) left = Math.max(2, left - mw);
  menu.style.left = String(Math.max(2, left)) + 'px';
  menu.style.top = String(top) + 'px';
}
function noteMenuIncludeClose() {
  const menu = document.getElementById('noteMenuIncludeMenu');
  if (menu) menu.classList.remove('open');
  noteMenuIncludeTarget = null;
}
// 🆕 置灰判断：查主进程术语字典，本地算「直接一层」亲属（与桌面 tlTermKin 同口径：toLowerCase 比对）。
//   菜单先显示、查询回来才置灰：右键不该被 IPC 往返卡住；这段空窗点下去主窗会显示「暂无子节点」空态，无害。
async function noteTermMenuRefreshKin(name) {
  let terms = [];
  try { terms = await ipcRenderer.invoke('sticky-note-terms'); } catch (err) { return; }
  if (noteTermMenuName !== name) return;   // 期间已关菜单或换了目标 → 丢弃这次结果
  const menu = document.getElementById('noteTermMenu');
  if (!menu || !menu.classList.contains('open')) return;
  const key = String(name).trim().toLowerCase();
  const all = terms || [];
  const self = all.find((t) => String(t.term || '').toLowerCase() === key);
  const parent = (self && self.parent) || '';
  const children = all.filter((t) => String(t.parent || '').toLowerCase() === key);
  const cItem = menu.querySelector('.nami[data-act="children"]');
  const pItem = menu.querySelector('.nami[data-act="parent"]');
  if (cItem) {
    cItem.disabled = !children.length;
    cItem.title = children.length ? ('子节点：' + children.map((t) => t.term).join('、')) : ('没有任何术语把父阶写成「' + name + '」');
  }
  if (pItem) {
    pItem.disabled = !parent;
    pItem.title = parent ? ('父节点：' + parent) : ('「' + name + '」没有设定父阶（第 5 栏留空）');
  }
}
// 🆕 复制整块内容：读权威底稿、取 [start..end] 原文写剪贴板（与 noteFindSameCopy 同源 IPC）
async function noteBlockCopy(t) {
  if (!t) return;
  const notes = await fetchAuthoritativeNotes(t.uid);
  if (notes == null) { showNoteMoveToast('无法读取该便利贴的最新内容，已取消复制', true); return; }
  const lines = notes.split('\n');
  if (t.start < 0 || t.end >= lines.length || t.end < t.start) { showNoteMoveToast('区块内容已变化，请刷新便利贴后重试', true); return; }
  const text = lines.slice(t.start, t.end + 1).join('\n');
  if (!text.trim()) { showNoteMoveToast('该区块没有内容，无法复制', true); return; }
  try {
    const result = await ipcRenderer.invoke('write-text-to-clipboard', text);
    if (!result || result.success !== true) throw new Error((result && result.error) || '写入剪贴板失败');
    showNoteMoveToast('✅ 已复制区块内容（' + stickyBlockTypeName(t.type) + '）', false);
  } catch (error) {
    showNoteMoveToast('复制失败：' + (error && error.message ? error.message : error), true);
  }
}
// 🆕 删除此区块：删前 confirm（含类型＋内容预览），确认后移除 [start..end] 并落盘，回读校验
async function noteBlockDelete(t) {
  if (!t) return;
  if (isViewKey(t.uid)) { showNoteMoveToast('预览便利贴（🔔 提醒／自订 VIEW 贴）是自动汇总的投影，请到来源行程里删除', true); return; }
  const notes = await fetchAuthoritativeNotes(t.uid);
  if (notes == null) { showNoteMoveToast('无法读取该便利贴的最新内容，已取消删除', true); return; }
  const lines = notes.split('\n');
  if (t.start < 0 || t.end >= lines.length || t.end < t.start) { showNoteMoveToast('区块内容已变化，请刷新便利贴后重试', true); return; }
  const removed = lines.slice(t.start, t.end + 1);
  const typeName = stickyBlockTypeName(t.type);
  const ok = window.confirm(
    '确定要删除这个区块吗？\n\n类型：' + typeName + '\n内容：\n' + removed.join('\n') + '\n\n删除后会从当前便利贴移除并立即存档，无法复原。'
  );
  if (!ok) { showNoteMoveToast('已取消删除'); return; }
  const rest = lines.slice();
  rest.splice(t.start, t.end - t.start + 1);
  const r = await commitStickyNoteContent(rest.join('\n'), t.uid, IDX, SRC_FILE, { expect: { absent: removed } });
  showNoteMoveToast(r.ok
    ? ('✅ 已删除区块（' + typeName + '）' + (r.warn ? ('。' + r.warn) : ''))
    : ('⚠️ 删除失败（' + r.error + '）'), !r.ok);
}
// ── 🆕 2026-11-10：小事件群「设定围栏颜色」──────────────────────────────
//  只产出既有语法：fg=色名[±级数]、bg=色名[±级数]｜渐变(起色→止色)。
//  主窗 tlResolveColorName／LITE calResolveColorName／VIEW resolveColorNameLocal
//  三端解析层都已支持（16 色、±1~10 亮度级数、渐变），故这里不新增语法、不改解析器。
//  ⚠️ parseGpAttrs 用 split(',') 切属性 → 值里绝不能出现逗号（不写原生 rgba()/linear-gradient()）。
const NOTE_GP_COLORS = {
  '红': '#e74c3c', '橙': '#e67e22', '黄': '#f1c40f', '金': '#d4af37',
  '粉': '#ff6b9d', '紫': '#8e44ad', '蓝': '#3498db',
  '绿': '#27ae60', '青': '#1abc9c', '灰': '#95a5a6', '黑': '#2c3e50', '白': '#ecf0f1',
  '卡其': '#bdb76b', '棕': '#8b5a2b', '酒红': '#722f37', '米': '#f5f0dc'
};
const GC_KEEP = '__keep__', GC_NONE = '__none__';
let gpColorTarget = null;   // { uid, start, end, rawOpen, fg, bg, key }
function noteGcEl(id) { return document.getElementById(id); }
function noteGcVal(id, fallback) { const el = noteGcEl(id); return el ? String(el.value == null ? '' : el.value) : (fallback || ''); }
function noteGcSet(id, v, fallback) {
  const el = noteGcEl(id); if (!el) return;
  el.value = v;
  if (fallback != null && el.value !== String(v)) el.value = fallback;
}
function noteGcOptions(withKeep, withNone) {
  let out = '';
  if (withKeep) out += '<option value="' + GC_KEEP + '">保持现状</option>';
  if (withNone) out += '<option value="' + GC_NONE + '">不设定（恢复默认）</option>';
  Object.keys(NOTE_GP_COLORS).forEach((name) => {
    out += '<option value="' + name + '">' + name + ' · ' + NOTE_GP_COLORS[name] + '</option>';
  });
  return out;
}
function noteGcFillSelects() {
  ['gcFg', 'gcBg'].forEach((id) => { const el = noteGcEl(id); if (el) el.innerHTML = noteGcOptions(true, true); });
  // 渐变端点也给「保持现状」：文字级别（浅蓝／淡绿）或 #hex 等合法但非基础色的原串要原样保留
  ['gcGradFrom', 'gcGradTo'].forEach((id) => { const el = noteGcEl(id); if (el) el.innerHTML = noteGcOptions(true, false); });
  // 🆕 轨道 A/B 色下拉（16 色 + 保持现状 + 不设定）
  ['gcRailA', 'gcRailB'].forEach((id) => { const el = noteGcEl(id); if (el) el.innerHTML = noteGcOptions(true, true); });
}
// 把「标记里的值」拆成下拉／级数／渐变端点，供开窗回填
function noteGcParseValue(raw) {
  // ★ 归一化 Unicode 连字符（‑ / – / − / － 等），与四端 *ResolveColorName 同口径；写回仍保留原文。
  const s = String(raw == null ? '' : raw).trim().replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-');
  const out = { sel: GC_NONE, dir: '', level: '', grad: false, from: '白', to: '蓝' };
  if (!s) return out;
  const gm = s.match(/^渐变\s*\(\s*([^→)]+?)\s*→\s*([^)]+?)\s*\)$/);
  if (gm) {
    out.grad = true; out.sel = GC_KEEP;
    out.from = noteGcSelOfEndpoint(gm[1]); out.to = noteGcSelOfEndpoint(gm[2]);
    return out;
  }
  const m = s.match(/^(.+?)\s*([+\-])\s*(\d+)$/);
  const base = (m ? m[1] : s).trim();
  if (!NOTE_GP_COLORS[base]) { out.sel = GC_KEEP; return out; }   // hex／CSS 自订值 → 原样保留
  out.sel = base;
  if (m) { out.dir = m[2]; out.level = String(Math.max(1, Math.min(10, parseInt(m[3], 10)))); }
  return out;
}
// 渐变端点：只有 16 个基础色名能进下拉；「浅蓝／淡绿／#hex」等合法但非基础色 → 保持现状
function noteGcSelOfEndpoint(raw) {
  const s = String(raw == null ? '' : raw).trim();
  return NOTE_GP_COLORS[s] ? s : GC_KEEP;
}
// 从原 bg 取回渐变端点原串（供「保持现状」原样写回，不破坏文字级别／自订色）
function noteGcRawGradEnds(raw) {
  const gm = String(raw == null ? '' : raw).match(/^渐变\s*\(\s*([^→)]+?)\s*→\s*([^)]+?)\s*\)$/);
  return gm ? { from: gm[1].trim(), to: gm[2].trim() } : { from: '白', to: '蓝' };
}
// 控件 → 标记值：「保持现状」原样带回旧值，「不设定」写空，其余拼色名±级数
function noteGcLevelSuffix(dirId, numId) {
  const dir = noteGcVal(dirId);
  if (dir !== '+' && dir !== '-') return '';
  let n = parseInt(noteGcVal(numId), 10);
  if (!Number.isInteger(n)) n = 1;
  return dir + Math.max(1, Math.min(10, n));
}
function noteGcValue(selId, dirId, numId, current) {
  const sel = noteGcVal(selId, GC_KEEP);
  if (sel === GC_NONE) return '';
  if (sel === GC_KEEP || !NOTE_GP_COLORS[sel]) return String(current || '');
  return sel + noteGcLevelSuffix(dirId, numId);
}
function noteGcCompose() {
  const t = gpColorTarget || {};
  const fg = noteGcValue('gcFg', 'gcFgDir', 'gcFgLevel', t.fg);
  let bg = '';
  if ((noteGcEl('gcGradOn') || {}).checked) {
    const orig = noteGcRawGradEnds(t.bg);
    const aSel = noteGcVal('gcGradFrom'), bSel = noteGcVal('gcGradTo');
    const a = aSel === GC_KEEP ? orig.from : aSel;
    const b = bSel === GC_KEEP ? orig.to : bSel;
    if (!a || !b || a === GC_NONE || b === GC_NONE) return { error: '请选择渐变的起始色与结束色' };
    bg = '渐变(' + a + '→' + b + ')';
  } else {
    bg = noteGcValue('gcBg', 'gcBgDir', 'gcBgLevel', t.bg);
  }
  if (fg.indexOf(',') >= 0 || bg.indexOf(',') >= 0) {
    return { error: '颜色值不能含逗号（属性以逗号分隔），请改用色名或 渐变(A→B)' };
  }
  const anim = noteGcVal('gcAnim');
  const railStyle = noteGcVal('gcRailStyle');
  const railA = noteGcVal('gcRailA');
  const railB = noteGcVal('gcRailB');
  return { fg: fg, bg: bg, anim: /^(pulse|scan|data|aurora|orbit|arc|holo|signal|glitch)$/.test(anim) ? anim : '',
    railStyle: ['斜栏', '直栏', '>形栏', '圆弧栏'].indexOf(railStyle) >= 0 ? railStyle : '',
    railA: NOTE_GP_COLORS[railA] ? railA : '',
    railB: NOTE_GP_COLORS[railB] ? railB : '' };
}
// 预览用：把「标记值」近似成 CSS（级数用 color-mix 近似 HSL 亮度；写入仍是标记原文）
function noteGcToCss(raw) {
  // ★ 归一化 Unicode 连字符（‑ / – / − / － 等），与四端 *ResolveColorName 同口径；写回仍保留原文。
  const s = String(raw == null ? '' : raw).trim().replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-');
  if (!s) return '';
  const gm = s.match(/^渐变\s*\(\s*([^→)]+?)\s*→\s*([^)]+?)\s*\)$/);
  if (gm) {
    const a = noteGcToCss(gm[1]), b = noteGcToCss(gm[2]);
    return (a && b) ? ('linear-gradient(135deg, ' + a + ', ' + b + ')') : '';
  }
  const m = s.match(/^(.+?)\s*([+\-])\s*(\d+)$/);
  const base = (m ? m[1] : s).trim();
  const hex = NOTE_GP_COLORS[base];
  if (!hex) return (/^#[0-9a-f]{3,8}$/i.test(s) || /^(rgb|hsl)/i.test(s)) ? s : '';
  if (!m) return hex;
  const n = Math.max(1, Math.min(10, parseInt(m[3], 10)));
  const pct = Math.round(n / 10 * 75);
  return 'color-mix(in srgb, ' + hex + ' ' + (100 - pct) + '%, ' + (m[2] === '+' ? 'black' : 'white') + ')';
}
// 🆕 2026-11-13 重大修复：多 pipe 格式处理
//   原格式：{gpX|attrs段|term段}（term 段如 alert|remind|bookmark）
//   保存时只替换 attrs 段，term 段完整保留
function noteGcOpenLineWithColors(rawLine, fg, bg, anim, railStyle, railA, railB) {
  const src = String(rawLine == null ? '' : rawLine);
  // 先提取原始 attrs + term
  const origAttrs = noteExtractGpAttrs(src);
  // stripped：只保留 {gpX} 干净 key，term 段等下一起重建
  const stripped = src.replace(/^\s*(\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}|]*\})[ \t]*$/im, '$1');
  const keyOnly = stripped.trim();
  // 重建：用新的 fg/bg/anim/rail + 原始 extra + 原始 term
  const built = noteBuildGpOpenLine(keyOnly, fg, bg, anim, origAttrs.extra, origAttrs.term, railStyle, railA, railB);
  return (src.match(/^[ \t]*/) || [''])[0] + built;
}
function noteGcSyncGradRow() {
  const on = !!(noteGcEl('gcGradOn') || {}).checked;
  const row = noteGcEl('gcGradRow'); if (row) row.hidden = !on;
  const bgRow = noteGcEl('gcBgRow'); if (bgRow) bgRow.classList.toggle('is-muted', on);
}
function noteGcUpdatePreview() {
  const c = noteGcCompose();
  const t = gpColorTarget || {};
  const mark = noteGcEl('gcMarkPreview');
  if (mark) mark.textContent = '将写入：' + (c.error ? ('⚠️ ' + c.error)
    : noteGcOpenLineWithColors(t.rawOpen || '{gp}', c.fg, c.bg, c.anim, c.railStyle, c.railA, c.railB));
  const pv = noteGcEl('gcPreview'); if (!pv) return;
  const fgCss = c.error ? '' : noteGcToCss(c.fg), bgCss = c.error ? '' : noteGcToCss(c.bg);
  pv.style.color = fgCss || '';
  pv.style.background = bgCss || '';
  pv.style.borderColor = fgCss || '';
  pv.classList.add('is-gp');
  pv.dataset.gpAnim = c.error ? '' : c.anim;
  pv.dataset.gpRail = (c.error || !c.railStyle) ? '' : c.railStyle;
  // 🆕 轨道双色：railA/B 存的是中文色名（写回轨），预览属渲染轨 → 必须走 noteGcToCss 转成 CSS 值。
  //   少了这两条 var()，CSS 只会吃到兜底的 #fff/#000，预览看不出你选的配色。
  const hasRail = !c.error && !!c.railStyle;
  pv.style.setProperty('--gp-rail-a', hasRail ? (noteGcToCss(c.railA) || '') : '');
  pv.style.setProperty('--gp-rail-b', hasRail ? (noteGcToCss(c.railB) || '') : '');
}
function noteGcCloseDialog() {
  const ov = noteGcEl('gpColorOv'); if (ov) ov.classList.remove('show');
  gpColorTarget = null;
}
async function noteGcOpenDialog(t) {
  if (!t || t.type !== 'gp') return;
  if (isViewKey(t.uid)) { showNoteMoveToast('VIEW 投影贴是自动汇总的只读投影，请到来源便利贴设定围栏颜色', true); return; }
  const notes = await fetchAuthoritativeNotes(t.uid);
  if (notes == null) { showNoteMoveToast('无法读取该便利贴的最新内容，已取消', true); return; }
  const lines = notes.split('\n');
  if (t.start < 0 || t.end >= lines.length || t.end < t.start) { showNoteMoveToast('区块内容已变化，请刷新便利贴后重试', true); return; }
  const range = noteGpFenceScan(lines).ranges.find((r) => r.start === t.start && r.end === t.end);
  if (!range) { showNoteMoveToast('找不到这个群的开栏标记，请确认它已是块级围栏 {gpX}…{/gpX}', true); return; }
  const cur = noteExtractGpAttrs(lines[t.start]);
  gpColorTarget = { uid: t.uid, start: t.start, end: t.end, rawOpen: lines[t.start],
    fg: cur.fg || '', bg: cur.bg || '', anim: cur.anim || '', key: range.key };
  noteGcFillSelects();
  const f = noteGcParseValue(cur.fg), b = noteGcParseValue(cur.bg);
  noteGcSet('gcFg', f.sel, GC_KEEP); noteGcSet('gcFgDir', f.dir); noteGcSet('gcFgLevel', f.level);
  noteGcSet('gcBg', b.sel, GC_KEEP); noteGcSet('gcBgDir', b.dir); noteGcSet('gcBgLevel', b.level);
  const grad = noteGcEl('gcGradOn'); if (grad) grad.checked = !!b.grad;
  noteGcSet('gcGradFrom', b.grad ? b.from : '白', GC_KEEP);
  noteGcSet('gcGradTo', b.grad ? b.to : '蓝', GC_KEEP);
  noteGcSet('gcAnim', cur.anim || '');
  // 🆕 rail 轨道回填
  noteGcSet('gcRailStyle', cur.railStyle || '');
  noteGcSet('gcRailA', cur.railA || '');
  noteGcSet('gcRailB', cur.railB || '');
  const hint = noteGcEl('gcKeyHint'); if (hint) hint.textContent = lines[t.start].trim();
  noteGcSyncGradRow();
  noteGcUpdatePreview();
  const ov = noteGcEl('gpColorOv'); if (ov) ov.classList.add('show');
  setTimeout(() => { const el = noteGcEl('gcFg'); if (el) el.focus(); }, 0);
}
async function noteGcSave(clear) {
  const t = gpColorTarget;
  if (!t) return;
  let fg = '', bg = '', anim = '', railStyle = '', railA = '', railB = '';
  if (!clear) {
    const c = noteGcCompose();
    if (c.error) { showNoteMoveToast(c.error, true); return; }
    fg = c.fg; bg = c.bg; anim = c.anim;
    railStyle = c.railStyle; railA = c.railA; railB = c.railB;
  } else {
    anim = t.anim || '';
  }
  const notes = await fetchAuthoritativeNotes(t.uid);
  if (notes == null) { showNoteMoveToast('无法读取该便利贴的最新内容，已取消', true); return; }
  const lines = notes.split('\n');
  const range = noteGpFenceScan(lines).ranges.find((r) => r.start === t.start && r.end === t.end);
  if (!range || lines[t.start] !== t.rawOpen) {
    showNoteMoveToast('围栏标记已变化，请重新右键打开设定', true); noteGcCloseDialog(); return;
  }
  const newLine = noteGcOpenLineWithColors(lines[t.start], fg, bg, anim, railStyle, railA, railB);
  if (newLine === lines[t.start]) { showNoteMoveToast('围栏设定没有变化'); noteGcCloseDialog(); return; }
  const out = lines.slice(); out[t.start] = newLine;
  const r = await commitStickyNoteContent(out.join('\n'), t.uid, IDX, SRC_FILE, { expect: { present: [newLine.trim()] } });
  noteGcCloseDialog();
  showNoteMoveToast(r.ok ? (clear ? ('✅ 已清除围栏颜色，动画模式已保留' + (r.warn ? ('。' + r.warn) : ''))
    : ('✅ 已更新围栏样式' + (r.warn ? ('。' + r.warn) : '')))
    : ('⚠️ 设定失败（' + r.error + '）'), !r.ok);
}
// 🆕 2026-11-17：右键编辑小圆点「设定围栏名称」——只改开栏行 NAME=，
//   ⚠️ 关键防呆：沿用 noteGpApplyName（只清旧 NAME、attrs/term 段其它属性原样重建），
//      绝不用整行替换／正则重写，避免历史上「改名称误删 TERM/bg/fg」的 bug 重演。
let gpNameTarget = null;
function noteGnEl(id) { return document.getElementById(id); }
function noteGnCloseDialog() {
  const ov = noteGnEl('gpNameOv'); if (ov) ov.classList.remove('show');
  gpNameTarget = null;
}
// 只改开栏行 NAME 的纯字符串手术（复用 noteGpApplyName），供预览与保存同一口径。
function noteGnRebuildLine(rawLine, name) {
  if (typeof noteGpApplyName !== 'function') return rawLine;
  // noteGpApplyName 在 attrs 段被清空时可能留下 `||`（如 {gpB|NAME=旧}→{gpB||NAME=新}），
  //   这里把连续竖线规整成单个，避免脏标记；名称内的 | 已被 noteGpApplyName 剥离，故安全。
  return noteGpApplyName(rawLine, name).replace(/\|{2,}/g, '|');
}
function noteGnUpdatePreview() {
  const t = gpNameTarget || {};
  const inp = noteGnEl('gnName');
  const name = inp ? inp.value : '';
  const pv = noteGnEl('gnMarkPreview');
  if (pv) pv.textContent = '将写入：' + noteGnRebuildLine(t.rawOpen || '{gp}', name);
}
async function noteGnOpenDialog(t) {
  if (!t || t.type !== 'gp') return;
  if (isViewKey(t.uid)) { showNoteMoveToast('VIEW 投影贴是自动汇总的只读投影，请到来源便利贴设定围栏名称', true); return; }
  const notes = await fetchAuthoritativeNotes(t.uid);
  if (notes == null) { showNoteMoveToast('无法读取该便利贴的最新内容，已取消', true); return; }
  const lines = notes.split('\n');
  if (t.start < 0 || t.end >= lines.length || t.end < t.start) { showNoteMoveToast('区块内容已变化，请刷新便利贴后重试', true); return; }
  const range = noteGpFenceScan(lines).ranges.find((r) => r.start === t.start && r.end === t.end);
  if (!range) { showNoteMoveToast('找不到这个群的开栏标记，请确认它已是块级围栏 {gpX}…{/gpX}', true); return; }
  gpNameTarget = { uid: t.uid, start: t.start, end: t.end, rawOpen: lines[t.start], key: range.key };
  const inp = noteGnEl('gnName');
  if (inp) inp.value = (range.name || '');
  const hint = noteGnEl('gnKeyHint'); if (hint) hint.textContent = lines[t.start].trim();
  noteGnUpdatePreview();
  const ov = noteGnEl('gpNameOv'); if (ov) ov.classList.add('show');
  setTimeout(() => { if (inp) { inp.focus(); inp.select(); } }, 0);
}
async function noteGnSave() {
  const t = gpNameTarget;
  if (!t) return;
  const name = (noteGnEl('gnName') || {}).value || '';
  const notes = await fetchAuthoritativeNotes(t.uid);
  if (notes == null) { showNoteMoveToast('无法读取该便利贴的最新内容，已取消', true); return; }
  const lines = notes.split('\n');
  const range = noteGpFenceScan(lines).ranges.find((r) => r.start === t.start && r.end === t.end);
  if (!range || lines[t.start] !== t.rawOpen) {
    showNoteMoveToast('围栏标记已变化，请重新右键打开设定', true); noteGnCloseDialog(); return;
  }
  const newLine = noteGnRebuildLine(lines[t.start], name);
  if (newLine === lines[t.start]) { showNoteMoveToast('围栏名称没有变化'); noteGnCloseDialog(); return; }
  const out = lines.slice(); out[t.start] = newLine;
  const r = await commitStickyNoteContent(out.join('\n'), t.uid, IDX, SRC_FILE, { expect: { present: [newLine.trim()] } });
  noteGnCloseDialog();
  showNoteMoveToast(r.ok ? ('✅ 已更新围栏名称' + (r.warn ? ('。' + r.warn) : ''))
    : ('⚠️ 设定失败（' + r.error + '）'), !r.ok);
}
function noteGcClear() {
  const t = gpColorTarget;
  if (!t) return;
  const ok = window.confirm(
    '确定要清除这个小事件群的围栏颜色设定吗？\n\n目前：fg=' + (t.fg || '无') +
    '  bg=' + (t.bg || '无') + '  anim=' + (t.anim || '静态') + '\n\n只会移除开栏标记里的 fg/bg 属性并保留动画模式；群的内容不会变动。'
  );
  if (!ok) { showNoteMoveToast('已取消清除'); return; }
  noteGcSave(true);
}
// 🆕 区块搬移入口：把 [start..end] 整段原文交给既有的「搬移项目」管线。
//    两种身份：{gp} 小事件群＝整段搬（block=true，段间补空行）；整行 [[…]] 标示＝单行子事件搬（不补空行）。
//    ⚠️ 必须用 fetchAuthoritativeNotes 现拉原文（含 {gp}/cr/cp 标记），不能用渲染后的纯文字：
//       少了行尾 {gp}，搬到目标贴后这些行不再连续同组，会散成多个小事件（分组语义丢失）。
//    ⚠️ target.block＝true + end 让 noteFindSameMove 走「整段」分支（复制整段＋删整段）；
//       text 是整块原文（多行），noteFindSameComputeMatches 的「整块比对」分支会据此做前置查重。
async function noteBlockMove(t) {
  if (!t) return;
  if (isViewKey(t.uid)) { showNoteMoveToast('预览便利贴（🔔 提醒／自订 VIEW 贴）是自动汇总的投影，请到来源行程里搬移', true); return; }
  // 搬移＝把 [start..end] 这段原文搬到目标贴，与内容类型无关（macro／列表／段落／{gp}／标示一视同仁）。
  //   与 noteBlockCopy 同一套取原文逻辑：fetchAuthoritativeNotes → lines.slice(start, end+1)。
  //   一律走整段分支（block=true）：单行 end===line 时 count=1，等同单行搬；多行区块才不会漏搬。
  const notes = await fetchAuthoritativeNotes(t.uid);
  if (notes == null) { showNoteMoveToast('无法读取该便利贴的最新内容，已取消搬移', true); return; }
  const lines = String(notes).split('\n');
  if (t.start < 0 || t.end >= lines.length || t.end < t.start) {
    showNoteMoveToast('区块内容已变化，请刷新便利贴后重试', true); return;
  }
  const text = lines.slice(t.start, t.end + 1).join('\n');
  if (!text.trim()) { showNoteMoveToast('该区块没有内容，无法搬移', true); return; }
  // 与 noteFindSameTarget 同形，多了 block/end 走「整段搬」；uid＝srcUid＝这张便利贴，view=false 表示可写
  const target = {
    uid: t.uid, srcUid: t.uid, srcTitle: '', view: false,
    line: t.start, end: t.end, text: text, block: true
  };
  await noteFindSameMoveCheck(target);
}

// ===== 🆕 「加入」模式的双向切换（2026-11-07） =====
// ＋☐ 打开的空白浮层（noteCheckEditTarget / noteBlockEditTarget 皆为 null）也要能来回切：
//   noteAddMode='check'＝逐行包成 - [ ] 子事件加入；'text'＝整段当 Markdown 区块原样加入。
// ⚠️ 与「编辑」切换不同：这里只有草稿、没有底稿可重载 → 一律保留 textarea 内容、不弹确认、不落盘。
// ⚠️ 绝不呼叫 markAddCheckBaseline()：新增模式的基线恒为 ''，才能维持「草稿尚未加入」的关闭拦截，
//    否则切一次模式后按「关闭」会把已输入的草稿静默丢掉。
function noteSwitchAddToBlockMode() {
  if (noteCheckEditTarget || noteBlockEditTarget || addCheckSavePending) return;
  if (noteAddMode !== 'check') return;
  noteAddMode = 'text';
  noteExitTableMode();
  const ov = document.getElementById('addCheckOv');
  const inp = document.getElementById('addCheckInput');
  if (ov) {
    ov.querySelector('.ac-title').textContent = '加入内容区块（Markdown 原文）';
    ov.querySelector('.ac-hint').textContent = '直接输入任意文本／Markdown；Enter 换行；⌘S 或「加入文本」＝原样追加到备注末尾（不会包成 - [ ] 子事件，不关窗）· 关闭请按下方「关闭」按钮（草稿未加入会先问）；可按「⇄ CheckBox 模式」切回逐行加入子事件';
  }
  if (inp) inp.placeholder = '任意输入文本／Markdown，Enter 换行（原样加入，不会变成子事件）…';
  bindAddCheckTools('加入文本');
  noteSyncGroupUi(inp ? inp.value : '');   // 新增 text 模式不提供 group 勾选（与 openAddFreeText 同口径）
  showStickyRefreshFeedback('已切换为原文模式（原样加入 Markdown，按下方「关闭」按钮离开）');
  if (inp) setTimeout(() => inp.focus(), 0);
}
function noteSwitchAddToCheckMode() {
  if (noteCheckEditTarget || noteBlockEditTarget || addCheckSavePending) return;
  if (noteAddMode !== 'text') return;
  noteAddMode = 'check';
  noteExitTableMode();
  const ov = document.getElementById('addCheckOv');
  const inp = document.getElementById('addCheckInput');
  if (ov) {
    ov.querySelector('.ac-title').textContent = '加入子事件（CheckBox）';
    ov.querySelector('.ac-hint').textContent = 'Enter 换行 · ⌘S 加入（加入后不关闭，内容留在框里可继续编辑）· 关闭请按下方「关闭」按钮（草稿未加入会先问是否保存）；可按「⇄ 原文模式」切成原样加入 Markdown 区块';
  }
  if (inp) inp.placeholder = '每行一个子事件；Enter 换行，⌘S 或「加入」加入…';
  bindAddCheckTools('加入');
  noteSyncGroupUi(inp ? inp.value : '');   // 切回来重新提供 group 勾选（默认不勾）
  showStickyRefreshFeedback('已切换回 CheckBox 模式（逐行加入子事件，按下方「关闭」按钮离开）');
  if (inp) setTimeout(() => inp.focus(), 0);
}

// 🆕 反向切换的结构校验：只有「每一行都是 CheckBox 行、且缩进一致」的区块才能切回 CheckBox 模式。
//   含空行／表格／段落／缩进不齐时一律返回 null —— 否则 checkbox 保存分支会把这些行也包成子事件，
//   或按首行缩进改写整段，等于偷偷改了资料。
function noteStripCheckboxBlock(blockText) {
  const lines = String(blockText == null ? '' : blockText).replace(/\r\n/g, '\n').split('\n');
  if (!lines.length) return null;
  let indent = null;
  const out = [];
  for (const line of lines) {
    const m = line.match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
    if (!m) return null;
    if (indent === null) indent = m[1];
    else if (m[1] !== indent) return null;   // 缩进不齐：保存时会统一成首行缩进，不能默默改
    out.push(m[3]);
  }
  return out.join('\n');
}

// ===== 🆕 「编辑内容区块」→「编辑子事件（CheckBox）」反向切换（2026-11-07） =====
// 与正向完全对称：先从权威底稿重载整段原文，校验它仍是纯 CheckBox 行，再逐行剥掉 "- [ ] " 前缀
//   写回 textarea，并把 target 换回 noteCheckEditTarget（保存重新走逐行包 checkbox 的分支）。
// 有未保存改动时同样先经确认才放弃（安全默认＝留在原文模式）；切换不关窗、不落盘。
async function noteSwitchBlockToCheckMode() {
  const target = noteBlockEditTarget;
  if (!target || noteCheckEditTarget || addCheckSavePending) return;
  if (addCheckDirty()) {
    const ok = window.confirm(
      '切换回 CheckBox 模式，会从便利贴底稿重新载入并去掉 "- [ ] " 前缀。\n\n' +
      '目前编辑框里尚未保存的改动不会保留。\n\n' +
      '按「确定」＝放弃未保存的改动并切换；\n' +
      '按「取消」＝留在原文模式（可先按 ⌘S 保存后再切换）。'
    );
    if (!ok) return;   // 取消／Esc 一律不丢改动
  }
  // ① 底稿权威化：切换后的区间与原文都取自最新底稿（与正向切换、tlOpenEditBlockDialog 同口径）
  const notes = await fetchAuthoritativeNotes(target.uid);
  if (notes == null) {
    window.alert('无法读取该便利贴的最新内容，为避免对错行落笔已取消切换。请重开便利贴后再试。');
    return;
  }
  const lines = notes.split('\n');
  const start = target.start, end = target.end;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= lines.length ||
      end >= lines.length || end < start) {
    window.alert('该区块内容已变化，请刷新便利贴后重试');
    return;
  }
  const src = lines.slice(start, end + 1).join('\n');
  const stripped = noteStripCheckboxBlock(src);
  if (stripped == null) {
    window.alert('此区块含有非 CheckBox 行（或各行缩进不一致），无法切回 CheckBox 模式。\n\n请留在原文模式编辑，或先把每一行整理成 "- [ ] …" 再切换。');
    return;
  }
  // ② 状态切换：count＝底稿里这段原本占几行（不是编辑框当前行数），
  //    保存时 lines.splice(line, count, …newLines) 才能正确替换，不会多删相邻行。
  noteBlockEditTarget = null;
  noteCheckEditTarget = { uid: target.uid, line: start, count: end - start + 1 };
  noteSetBlockGutter(false);   // ★ v365：切回 CheckBox 模式立即隐藏行号条
  noteAddMode = 'check';
  noteExitTableMode();
  const ov = document.getElementById('addCheckOv');
  const inp = document.getElementById('addCheckInput');
  if (ov) {
    ov.querySelector('.ac-title').textContent = '编辑子事件（CheckBox）';
    ov.querySelector('.ac-hint').textContent = '已从原文模式切回，编辑框显示去掉 "- [ ] " 前缀的子事件内容 · ⌘S 保存（不关闭，逐行写回 CheckBox 子事件）· 关闭请按下方「关闭」按钮（有改动会先问是否保存）；清空并保存＝删除该子事件（会先确认）；可再按「⇄ 原文模式」切回原文';
  }
  if (inp) {
    inp.value = stripped;                 // 🆕 关键：去掉 - [ ] 前缀，回到 CheckBox 编辑手感
    inp.placeholder = '输入子事件内容…';
  }
  bindAddCheckTools();        // 按钮文案改回「⇄ 原文模式」
  noteSyncGroupUi(stripped);  // 依切回后的内容重新侦测 group 勾选（与 tlOpenEditNoteCheckDialog 同口径）
  markAddCheckBaseline();     // 基线＝切回后的内容，切换本身不算「未保存改动」
  showStickyRefreshFeedback('已切换回 CheckBox 模式（按下方「关闭」按钮离开）');
  if (inp) setTimeout(() => { inp.focus(); inp.setSelectionRange(0, 0); }, 0);
}

// ===== 🆕 「编辑子事件（CheckBox）」→「编辑内容区块」正向切换（2026-11-07） =====
// checkbox 模式的编辑框只显示 match[3]（"- [ ] " 前缀与缩进已被剥掉）。若只改标题／target 而不重载内容，
//   切换后 "- [ ]" 仍然不会出现，而保存又会走 checkbox 分支再包一层前缀 —— 所以这里一律从权威底稿
//   重新取 lines[line .. line+count-1] 的**原文**写回 textarea，并把 target 换成 noteBlockEditTarget。
// 切换＝改状态 + 重载内容，不关窗、不落盘；有未保存改动时先经使用者明确确认才放弃（安全默认＝留在原模式）。
// 切过去后同一颗按钮会变成「⇄ CheckBox 模式」，可经 noteSwitchBlockToCheckMode() 再切回来。
async function noteSwitchCheckToBlockMode() {
  const target = noteCheckEditTarget;
  // 硬守卫：只有 checkbox 编辑中可切；区块模式／新增模式按不到这颗按钮，也不做任何动作
  if (!target || noteBlockEditTarget || addCheckSavePending) return;
  if (addCheckDirty()) {
    const ok = window.confirm(
      '切换为原文模式，会从便利贴底稿重新载入原始 Markdown（含 "- [ ]" 前缀）。\n\n' +
      '目前编辑框里尚未保存的改动不会保留。\n\n' +
      '按「确定」＝放弃未保存的改动并切换；\n' +
      '按「取消」＝留在 CheckBox 模式（可先按 ⌘S 保存后再切换）。'
    );
    if (!ok) return;   // 取消／Esc 一律不丢改动
  }
  // ① 底稿权威化：切换后的区间与原文都取自最新底稿（与 tlOpenEditBlockDialog 同口径）
  const notes = await fetchAuthoritativeNotes(target.uid);
  if (notes == null) {
    window.alert('无法读取该便利贴的最新内容，为避免对错行落笔已取消切换。请重开便利贴后再试。');
    return;
  }
  const lines = notes.split('\n');
  const start = target.line;
  const span = Math.max(1, target.count || 1);
  const end = start + span - 1;
  if (!Number.isInteger(start) || start < 0 || start >= lines.length || end >= lines.length) {
    window.alert('该子事件内容已变化，请刷新便利贴后重试');
    return;
  }
  if (!/^(\s*)-\s+\[[ xX]\]\s?/.test(lines[start])) {
    window.alert('该子事件内容已变化，请刷新便利贴后重试');
    return;
  }
  const src = lines.slice(start, end + 1).join('\n');
  // ② 状态切换：清掉 checkbox target → 由 noteBlockEditTarget 接管 confirmAddCheck() 的区块覆写分支
  //    （区块分支原样写回 Markdown，不会再包 "- [ ] "，也不会重复追加）
  noteCheckEditTarget = null;
  noteBlockEditTarget = { uid: target.uid, start, end, type: 'list' };
  noteSetBlockGutter(false);   // ★ v366：CheckBox 原文模式仍是单行，不是围栏分组
  noteAddMode = 'check';
  noteExitTableMode();
  const ov = document.getElementById('addCheckOv');
  const inp = document.getElementById('addCheckInput');
  if (ov) {
    ov.querySelector('.ac-title').textContent = '编辑内容区块（子事件原文）';
    ov.querySelector('.ac-hint').textContent = '已从 CheckBox 模式切换，编辑框显示底稿原始 Markdown（含 "- [ ]"）· ⌘S 保存（不关闭，以区块原文覆写同一段，不会重复包成子事件）· 关闭请按下方「关闭」按钮（有改动会先问是否保存）；清空并保存＝删除该区块（会先确认）；可按「⇄ CheckBox 模式」切回';
    ipcRenderer.invoke('sticky-note-editor-state', { editing: true }).catch(() => {});
  }
  if (inp) {
    inp.value = src;                                  // 🆕 关键：重新显示原文，"- [ ]" 才会出现
    inp.placeholder = '编辑此区块的 Markdown 原文…';
  }
  bindAddCheckTools();        // 🆕 按钮原地变成「⇄ CheckBox 模式」（原文全是 CheckBox 行 → 可反切）
  noteSyncGroupUi(src);       // 区块模式 group 勾选按原文重新侦测（原本整组带 {gp} 则预勾）
  markAddCheckBaseline();     // 基线＝刚载入的原文，切换本身不算「未保存改动」
  // ★ v363：切到区块模式后行号条才可见 → 必须重新 start（tick 在 checkbox 模式已自行停掉）。
  addCheckGutter.invalidate();
  addCheckGutter.start();
  showStickyRefreshFeedback('已切换为原文模式（原文含 - [ ]，按下方「关闭」按钮离开）');
  if (inp) setTimeout(() => { inp.focus(); inp.setSelectionRange(0, 0); }, 0);
}

// 🆕 通用「最小 MD 区块」编辑（便利贴端）：编辑 notes 中 lines[start..end] 的 Markdown 原文。
//   区间起止由主窗渲染时嵌入 onclick；⌘S／「保存」＝只落盘不关闭 · 只有下方「关闭」按钮能关窗；清空并保存＝删除该区块（需确认）。
window.tlOpenEditBlockDialog = async function (event, uid, start, end, type) {
  if (event) { event.preventDefault(); event.stopPropagation(); }
  if (!event || !event.target.closest('.md-unit-edit')) return;
  if (addCheckSavePending) return;
  // 🆕 ① 底稿权威化：编辑区块＝整段覆写，底稿必须现拉现用（用陈旧底稿会把已删的旧内容写回）
  const notes = await fetchAuthoritativeNotes(uid);
  if (notes == null) {
    window.alert('无法读取该便利贴的最新内容，为避免覆盖资料已取消编辑。请重开便利贴后再试。');
    return;
  }
  const lines = notes.split('\n');
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end >= lines.length || start > end) {
    window.alert('该区块内容已变化，请刷新便利贴后重试');
    return;
  }
  const src = lines.slice(start, end + 1).join('\n');
  noteCheckEditTarget = null;
  noteBlockEditTarget = { uid, start, end, type };
  noteSetBlockGutter(type === 'gp');   // ★ v366：只有围栏分组才显示块内行号
  noteAddMode = 'check';
  const ov = document.getElementById('addCheckOv');
  const inp = document.getElementById('addCheckInput');
  if (ov) {
    ov.querySelector('.ac-title').textContent = '编辑内容区块（' + stickyBlockTypeName(type) + '）';
    ov.querySelector('.ac-hint').textContent = '直接编辑此区块的 Markdown 原文；⌘S 保存（不关闭，可继续编辑）· 关闭请按下方「关闭」按钮（有改动会先问是否保存）；清空并保存＝删除该区块（会先确认）';
    ov.classList.add('show');
    ipcRenderer.invoke('sticky-note-editor-state', { editing: true }).catch(() => {});
  }
  noteSyncGroupUi(src);   // 🆕 区块编辑才显示 group 勾选；原本已整组带 {gp} 时预勾
  if (inp) {
    inp.value = src;
    inp.placeholder = '编辑此区块的 Markdown 原文…';
    markAddCheckBaseline();   // 🆕 基线＝开框原文，之后有任何差异都会在关闭前询问
  }
  // 🆕 反切按钮的显隐要看「这段原文是不是全是 CheckBox 行」，所以必须在 inp.value 写好之后才重绑
  bindAddCheckTools();
  // ★ v355：块内行号条（1..N）随弹窗启动；关闭后 visible() 为 false 会自动停轮询。
  addCheckGutter.invalidate();
  addCheckGutter.start();
  // 🆕 表格区块 → 进网格模式：必须先写好 textarea 与基线再进模式（引擎不碰没编辑过的原文），
  //   认不出合法表格（缺表头＋分隔行）就退回原文模式，不挡路。
  noteExitTableMode();
  let tableMode = false;
  if (type === 'table') {
    const g = noteTableGridInstance();
    if (g) { g.bind(); tableMode = g.enter(src); }
  }
  if (tableMode) {
    if (ov) {
      ov.querySelector('.ac-title').textContent = '编辑表格内容';
      ov.querySelector('.ac-hint').textContent = '在格子里填内容；「＋行／＋列」增删，或填「行×列」按「建立空白表」重画一张；⌘S 保存（不关闭，可继续编辑）· 关闭请按下方「关闭」按钮（有改动会先问是否保存）；需要手写 Markdown 时按「改 Markdown 原文」切换';
    }
    if (!noteTableGrid.focusFirstCell() && inp) setTimeout(() => inp.focus(), 0);
  } else if (inp) setTimeout(() => inp.focus(), 0);
};
// 返回 true＝内容已落盘（或已按使用者同意删除并关闭）；false＝未保存（校验失败／使用者拒绝／正在保存）。
// 「保存并关闭」按这个返回值决定要不要关窗：只有真的写成功才关，避免保存失败把改动丢掉。
async function confirmAddCheck() {
  if (noteMarkerTableInsertion) {
    noteMarkerFinishTableInsertion();
    return false;
  }
  const inp = document.getElementById('addCheckInput');
  if (!inp) { closeAddCheck(); return false; }
  if (noteBlockEditTarget) {
    if (addCheckSavePending) return false;
    const target = noteBlockEditTarget;
    // 🆕 group 启用：勾选时逐行补 {gp}（整块＝一个小事件）；原本整组却取消勾选＝拆组；其余原样保留
    const gpBox = document.getElementById('noteGroupEnable');
    const raw = inp.value.replace(/\r\n/g, '\n');
    const gpOn = !!(gpBox && gpBox.checked && !gpBox.disabled);
    const mark = gpOn ? noteGroupMarkValue() : null;
    let blockText = noteResolveGroupText(raw, gpOn, noteGroupWasOn, mark);
    // 🆕 围栏名称：输入框手动改过（脏）才写回；未脏以 textarea 原文 NAME 为准，避免旧回填值覆写新 NAME
    if (gpOn) {
      const gnv = noteGroupNameValue();
      if (gnv !== noteGroupNameBaseline) blockText = noteApplyGroupNameToBlock(blockText, gnv);
    }
    // 🆕 ① 底稿权威化：整篇覆写前现拉最新底稿
    const notes = await fetchAuthoritativeNotes(target.uid);
    if (notes == null) { window.alert('无法读取该便利贴的最新内容，为避免覆盖资料已取消保存。'); return false; }
    const lines = notes.split('\n');
    if (target.start < 0 || target.end >= lines.length) {
      window.alert('该区块内容已变化，请刷新便利贴后重试'); return false;
    }
    const span = target.end - target.start + 1;
    if (!blockText.trim()) {
      if (!window.confirm('区块内容为空＝删除该区块。\n\n确定要删除吗？删除后将直接写回并存档，无法从本窗口恢复（可先按「复制」留存原文）。')) return false;
      lines.splice(target.start, span);
      if (await saveStickyNoteContent(lines.join('\n'), '删除区块', target.uid)) { closeEditNoteCheck(); return true; }
      return false;
    }
    const newLines = ensureCrMarkersForCheckboxLines(blockText).split('\n');
    lines.splice(target.start, span, ...newLines);
    // 更新区间为新区块，便于继续 ⌘S 覆写同一段
    noteBlockEditTarget = { uid: target.uid, start: target.start, end: target.start + newLines.length - 1, type: target.type };
    if (await saveStickyNoteContent(lines.join('\n'), '保存区块', target.uid)) {
      // 🆕 2026-11-08：group 启用已把整块升级成块级 {gpX}…{/gpX}，编辑框同步显示真实底稿，
      //    否则使用者看到旧的行尾式原文继续编辑，下一次 ⌘S 会把块级群降级回去。
      //    markAddCheckBaseline() 会一并重设文字／勾选／群标记三条基线，不会误判成未保存。
      inp.value = newLines.join('\n');
      // 🆕 名称输入框随保存后的文字回填（markAddCheckBaseline 会依它重设基线）
      const gni = document.getElementById('noteGroupName');
      if (gni && gpOn) gni.value = noteCurrentGpName(newLines.join('\n'));
      markAddCheckBaseline();
      showStickyRefreshFeedback('已保存（按下方「关闭」按钮）');
      return true;
    }
    return false;
  }
  if (noteCheckEditTarget) {
    if (addCheckSavePending) return false;
    const target = noteCheckEditTarget;
    // 🆕 多行＝拆成多个子事件（与 ＋☐ 新增同一口径）：第一行继承原条目的勾选状态（含使用者自己写的
    //    [[dl:…]]/[[cp:…]] 标记），其余每行成为同缩进的未完成子事件紧接其后。
    //    旧版这里把 \n 一律压成空格（为了守「一行＝一个 checkbox」），结果用 shift+enter 折的
    //    行存完又被合并回一行（2026-10-20 用户回馈）；单行输入的行为保持不变。
    const rows = inp.value.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
    // 🆕 内容清空＝删除该子事件：必须先经使用者确认（拒绝则留在编辑框，可先「复制」留存原文）
    if (!rows.length && !window.confirm('子事件内容为空＝删除该子事件。\n\n确定要删除吗？删除后将直接写回并存档，无法从本窗口恢复（可先按「复制」留存原文）。')) return false;
    // 🆕 ① 底稿权威化：整篇覆写前现拉最新底稿（陈旧底稿会把已搬走的旧内容一并写回）
    const notes = await fetchAuthoritativeNotes(target.uid);
    if (notes == null) {
      window.alert('无法读取该便利贴的最新内容，为避免覆盖资料已取消保存。请重开便利贴后再试。');
      return false;
    }
    const lines = notes.split('\n');
    if (target.line < 0 || target.line >= lines.length) {
      window.alert('该子事件内容已变化，请刷新便利贴后重试');
      return false;
    }
    const match = lines[target.line].match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
    if (!match) {
      window.alert('该子事件内容已变化，请刷新便利贴后重试');
      return false;
    }
    // 本条子事件目前实际占用的行数：上一次保存若已拆成多项，这次要整段覆写而不是再插一段
    const span = Math.max(1, target.count || 1);
    if (!rows.length) {
      // 🆕 空内容＝删除：移除该行后写回并存档（上方 confirm 已获使用者同意）
      lines.splice(target.line, span);
      if (await saveStickyNoteContent(lines.join('\n'), '删除子事件', target.uid)) { closeEditNoteCheck(); return true; }
      return false;
    }
    // 🆕 原文保真：编辑框已是完整原文（含 [[]] 标记），保存时直接写回；并自动补建立日标记 [[cr:今天]]
    //    （已含 cr 则不動＝保留原始建立日、不重複補；若含 dl/cp 則 cr 排在最前）
    const rawMd = rows.map((l, i) => match[1] + '- [' + (i === 0 ? match[2] : ' ') + '] ' + l).join('\n');
    const mdText = noteGroupMd(rawMd, () => rows.map((l, i) => match[1] + '- [' + (i === 0 ? match[2] : ' ') + '] ' + ensureCrMarker(l)).join('\n'));
    const newLines = mdText.split('\n');
    lines.splice(target.line, span, ...newLines);
    noteCheckEditTarget = { uid: target.uid, line: target.line, count: newLines.length };
    // 🆕 编辑模式：⌘S／「保存」＝只落盘不离开视窗（离开视窗要过「未保存改动」这道问）
    if (await saveStickyNoteContent(lines.join('\n'), '保存子事件', target.uid)) {
      markAddCheckBaseline();
      showStickyRefreshFeedback((rows.length > 1 ? ('已拆成 ' + rows.length + ' 项子事件') : '已保存') + '（按下方「关闭」按钮）');
      return true;
    }
    return false;
  }
  // 🆕 表格／自由文本模式：把整段内容当一个 MD 区块原样追加（不逐行包 - [ ]），
  //   与前文空一行隔开，保证切块器把它认成独立的 table／para（否则表格会被并进上一段）。
  if (noteAddMode === 'table' || noteAddMode === 'text') {
    if (addCheckSavePending) return false;
    // 2026-11-07：自由文本里若手写了 checkbox 行，加入当下就补 cr（与内容区块保存同口径），
    //   不必等再按一次 ⌘S；表格行不是 checkbox，包装器原样回传，网格解析不受影响。
    const block = ensureCrMarkersForCheckboxLines(
      inp.value.replace(/\r\n/g, '\n').replace(/^\s*\n+/, '').replace(/\s+$/, '')
    );
    if (!block) { showStickyRefreshFeedback('没有可加入的内容'); return false; }
    if (noteAddMode === 'table') {
      const parsed = window.MdTableGrid && window.MdTableGrid.parseMd(block);
      const filled = parsed && [parsed.header].concat(parsed.rows).some((row) => row.some((cell) => String(cell).trim()));
      if (!parsed) { showStickyRefreshFeedback('表格内容不完整（需要表头行＋分隔行）', true); return false; }
      if (!filled) { showStickyRefreshFeedback('请先在格子里填内容'); return false; }
    }
    // 🆕 ① 底稿权威化：追加＝「整篇覆写」，底稿必须是最新的。
    //    用 refMeta 的话，陈旧快照会让已删除的行随这次写入一起复活（2026-10-26 事故）。
    const authPrev = await fetchAuthoritativeNotes(KEY);
    if (authPrev == null) { showStickyRefreshFeedback('无法读取便利贴最新内容，请重开便利贴再试', true); return false; }
    const prev = String(authPrev).replace(/\s+$/, '');
    const notes = (prev ? prev + '\n\n' : '') + block + '\n';
    noteAddScrollPending = true;   // ★ 新增：写回后滚到新加入区块（追加在末尾）
    if (await saveStickyNoteContent(notes, noteAddMode === 'table' ? '加入表格' : '加入文本')) {
      if (noteAddMode === 'table') {
        const g = noteTableGridInstance();
        if (g) {
          // 加完再给一张同尺寸空白表，可连续建立
          const rowsEl = document.getElementById('noteTableRows');
          const colsEl = document.getElementById('noteTableCols');
          g.enterBlank(parseInt(rowsEl && rowsEl.value, 10), parseInt(colsEl && colsEl.value, 10));
          g.focusFirstCell();
        }
      } else {
        // 🆕 自由文本：内容留在框里，改成「编辑刚加入的这一段」——⌘S 覆写同一块，不再重复追加
        noteCheckEditTarget = null;
        noteBlockEditTarget = {
          uid: KEY,
          start: prev ? prev.split('\n').length + 1 : 0,
          end: (prev ? prev.split('\n').length + 1 : 0) + block.split('\n').length - 1,
          type: 'para'
        };
        noteSetBlockGutter(false);   // ★ v366：纯文本段落不是围栏分组
        applyAddCheckEditUi('自由编辑（纯文本）',
          '⌘S 保存（不关闭，覆写刚加入的这一段，不会重复追加）· 关闭请按下方「关闭」按钮（有改动会先问是否保存）');
      }
      markAddCheckBaseline();
      showStickyRefreshFeedback(noteAddMode === 'table' ? '已加入表格（可继续建立下一张，按下方「关闭」按钮）' : '已加入文本（内容留在框里，⌘S 覆写这一段 · 按下方「关闭」按钮）');
      return true;
    }
    return false;
  }
  // 🆕 新增模式与编辑模式同一口径：加入＝落盘但**不关窗、不清空**，随后自动切成「编辑刚加入的这一段」
  //    （⌘S 再按＝覆写同一段，不会重复追加；内容留在框里可继续改）——与「编辑小圆点」完全同手感
  if (addCheckSavePending) return false;
  const lines = inp.value.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) { showStickyRefreshFeedback('没有可加入的内容'); return false; }
  const rawMd = lines.map((l) => '- [ ] ' + l).join('\n');
  const md = noteGroupMd(rawMd, () => lines.map((l) => '- [ ] ' + ensureCrMarker(l)).join('\n'), true);
  // 🆕 ① 底稿权威化：先前加入 ABCDEF 时就是用了陈旧的 refMeta 底稿，
  //    把早已搬走的内容连着新内容一起写回，才让旧项目「复活」（2026-10-26 事故）。
  //    追加＝整篇覆写，底稿必须现拉现用。
  const authPrev = await fetchAuthoritativeNotes(KEY);
  if (authPrev == null) {
    window.alert('无法读取该便利贴的最新内容，为避免覆盖资料已取消加入。请重开便利贴后再试。');
    return false;
  }
  const prev = String(authPrev).replace(/\s*$/, '');
  const notes = (prev ? prev + '\n' : '') + md + '\n';
  noteAddScrollPending = true;   // ★ 新增：写回后滚到新加入的子事件（追加在末尾）
  if (await saveStickyNoteContent(notes, '保存子事件')) {
    // 这一批在备注里的行区间：prev 有内容时从 prev 的行数开始，否则从第 0 行
    const startLine = prev ? prev.split('\n').length : 0;
    const mdLines = md.split('\n');
    // 🆕 2026-11-08：新增的是「块级小事件群」时，切成「整块编辑」并把整段原文（含 {gpX}/{/gpX}）放进编辑框。
    //    否则再按 ⌘S 会走「单个 CheckBox 子事件」分支：把开启标记行误判成子事件、又把行尾标记补回来。
    const fenced = mdLines.length > lines.length &&
      typeof noteGpFenceOfLine === 'function' &&
      !!noteGpFenceOfLine(mdLines[0]) && !!noteGpFenceOfLine(mdLines[mdLines.length - 1]);
    if (fenced) {
      inp.value = md;
      noteCheckEditTarget = null;
      noteBlockEditTarget = { uid: KEY, start: startLine, end: startLine + mdLines.length - 1, type: 'gp' };
      noteSetBlockGutter(true);   // ★ v366：这里才真正切成围栏分组编辑
      applyAddCheckEditUi('编辑内容区块（分组）',
        '⌘S 保存（不关闭，覆写这整个块级小事件群）· 关闭请按下方「关闭」按钮（有改动会先问是否保存）');
      noteSyncGroupUi(md, true);
      if (typeof bindAddCheckTools === 'function') bindAddCheckTools();
      markAddCheckBaseline();
      showStickyRefreshFeedback('已加入 ' + lines.length + ' 项（块级小事件群，内容留在框里，⌘S 覆写这一段）');
      return true;
    }
    noteCheckEditTarget = { uid: KEY, line: startLine, count: lines.length };
    noteBlockEditTarget = null;
    applyAddCheckEditUi('编辑子事件（CheckBox）',
      '⌘S 保存（不关闭，覆写刚加入的这一段，不会重复追加）· 关闭请按下方「关闭」按钮（有改动会先问是否保存）；换行＝拆成多个子事件；清空内容并保存＝删除这一段（会先确认）');
    markAddCheckBaseline();
    showStickyRefreshFeedback('已加入 ' + lines.length + ' 项（内容留在框里，⌘S 覆写这一段 · 按下方「关闭」按钮）');
    return true;
  }
  return false;
}

// ===== 🆕 便利贴「发邮件」：菜单 📧 → 收件人浮层 → 主进程转邮件插件 sendEmailByPlugin =====
// 正文用便利贴当前渲染的 HTML（与画面看到的一致）；主题取行程标题。
// 分体 / 翻页模式通用：KEY 始终指向「当前这张」（翻页时 renderFlipPage 已重写 KEY）。
function currentStickyEvent() {
  return sourceEvent(KEY) || null;
}
function buildStickyEmailPayload(ev) {
  // 标题优先取画面渲染后的纯文本（# 前缀、[[链接]]、<MARK> 等都已处理好），
  // 拿不到再退回 parseEvents 的原始 title（可能是 '# 如何让[[中信金]]…' 这种 markdown 源码）
  const titleEl = document.getElementById('title');
  const renderedTitle = titleEl ? (titleEl.textContent || '').replace(/\s+/g, ' ').trim() : '';
  const title = renderedTitle
    || (ev && ev.title ? String(ev.title) : '').replace(/\s+/g, ' ').trim()
    || '(未命名便利贴)';
  const metaBits = [];
  if (ev && ev.date) {
    metaBits.push('📅 ' + ev.date + (ev.endDate && ev.endDate !== ev.date ? ' – ' + ev.endDate : ''));
  }
  if (ev && ev.done) metaBits.push('✅ 已完成');
  const tagLabels = ((ev && ev.tags) || []).map(tagLabelOf).filter(Boolean);
  if (tagLabels.length) metaBits.push('🏷️ ' + tagLabels.map(t => '#' + t).join(' '));
  const header = '<div style="background:#f8fafc;border-left:4px solid #667eea;padding:12px 16px;border-radius:0 8px 8px 0;margin-bottom:16px;">'
    + '<div style="font-size:14px;font-weight:600;color:#1e293b;margin-bottom:6px;">便利贴</div>'
    + (metaBits.length
        ? '<div style="font-size:12px;color:#475569;line-height:1.8;">' + metaBits.map(escapeHtml).join('<br>') + '</div>'
        : '')
    + '</div>';
  // 正文优先取当前渲染结果（含表格 / checkbox / 清单）；拿不到时退回纯文本 notes
  const bodyEl = document.getElementById('body');
  let bodyHtml = bodyEl ? bodyEl.innerHTML : '';
  if (!String(bodyHtml).trim() && ev && ev.notes) {
    bodyHtml = '<pre style="background:#f8fafc;padding:12px 16px;border-radius:8px;font-size:13px;line-height:1.6;color:#1e293b;white-space:pre-wrap;word-break:break-all;">'
      + escapeHtml(ev.notes) + '</pre>';
  }
  const html = '<div style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;line-height:1.7;color:#1e293b;max-width:760px;">'
    + header
    + '<h3 style="margin:0 0 10px;font-size:15px;color:#1e293b;">' + escapeHtml(title) + '</h3>'
    + bodyHtml
    + '</div>';
  return { subject: '[便利贴] ' + title, body: html };
}
// 🆕 收件人历史：从主进程读取 / 追加（去重、限制数量、统一小写由主进程维护）
async function loadStickyEmailRecipients() {
  try { return await ipcRenderer.invoke('email-recipients-get') || []; } catch (e) { return []; }
}
async function addStickyEmailRecipients(recipients) {
  try { await ipcRenderer.invoke('email-recipients-add', recipients); } catch (e) {}
}
// 🆕 收件人下拉：按当前正在输入的 token 过滤历史；点选后替换该 token
async function renderEmailRecipientDropdown() {
  const input = document.getElementById('emailRecipientInput');
  const dropdown = document.getElementById('emailRecipientDropdown');
  if (!input || !dropdown) return;
  const all = await loadStickyEmailRecipients();
  const raw = input.value || '';
  const parts = raw.split(/[,，;]/);
  const currentToken = (parts[parts.length - 1] || '').trim().toLowerCase();
  const matchesToken = (email) => {
    const e = email.toLowerCase();
    if (!currentToken) return true;
    if (e.startsWith(currentToken)) return true;
    const local = e.split('@')[0] || '';
    if (local.startsWith(currentToken)) return true;
    if (currentToken.length >= 2) {
      const words = e.split(/[@.\-_]+/);
      if (words.some(w => w.startsWith(currentToken))) return true;
    }
    return false;
  };
  const items = currentToken ? all.filter(matchesToken) : all.slice();
  dropdown.innerHTML = '';
  if (!items.length) {
    dropdown.innerHTML = '<div class="erd-empty">' + (all.length ? '无匹配收件人' : '暂无历史收件人') + '</div>';
    return;
  }
  items.forEach((email) => {
    const div = document.createElement('div');
    div.className = 'erd-item';
    div.textContent = email;
    div.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      insertEmailRecipient(email);
      renderEmailRecipientDropdown();
    });
    dropdown.appendChild(div);
  });
}
function insertEmailRecipient(email) {
  const input = document.getElementById('emailRecipientInput');
  if (!input) return;
  const parts = (input.value || '').split(/[,，;]/);
  parts.pop();
  const kept = parts.map(s => s.trim()).filter(Boolean);
  kept.push(email);
  input.value = kept.join(', ');
  setTimeout(() => { input.focus(); const len = input.value.length; input.setSelectionRange(len, len); }, 0);
}
async function showEmailRecipientDropdown() { const d = document.getElementById('emailRecipientDropdown'); if (d) { await renderEmailRecipientDropdown(); d.classList.add('show'); } }
function hideEmailRecipientDropdown() { const d = document.getElementById('emailRecipientDropdown'); if (d) d.classList.remove('show'); }
function openStickyEmailDialog() {
  const ov = document.getElementById('emailOv');
  const input = document.getElementById('emailRecipientInput');
  if (!ov || !input) return;
  const ev = currentStickyEvent();
  const titleEl = document.getElementById('emailNoteTitle');
  if (titleEl) {
    titleEl.textContent = ev && ev.title
      ? '便利贴：' + String(ev.title).replace(/\s+/g, ' ').trim()
      : '(找不到该便利贴)';
  }
  input.value = '';
  ov.classList.add('show');
  input.focus();
  input.select();
  showEmailRecipientDropdown();
}
function closeStickyEmailDialog() {
  const ov = document.getElementById('emailOv');
  if (ov) ov.classList.remove('show');
  hideEmailRecipientDropdown();
}

// ===== 🆕 新建便利贴（写进 include 进来的 calendar-*.md，如 calendar-event-draft.md）=====
//   只问两件：写入哪个档、叫什么名字。其余字段（日期＝今天／全天／sticky:1／颜色／Remark 围栏）
//   由 Calendar 渲染端的 tlEventToMarkdown 补成完整 ## EVENT 框架 —— 那边是序列化唯一可信来源，
//   便利贴窗不重抄一份模板，否则字段一改就漂移。落盘也由它做（tlAppendEventToIncludeFile：只追加、不重写）。
let newNoteBusy = false;
function nnAttr(s) { return escapeHtml(s).replace(/"/g, '&quot;'); }
function syncNewNoteButtons() {
  const b = document.getElementById('nnCreateBtn');
  if (b) { b.disabled = newNoteBusy; b.textContent = newNoteBusy ? '建立中…' : '建立'; }
}
function setNewNoteHint(text, isError) {
  const h = document.getElementById('nnHint');
  if (!h) return;
  h.textContent = text;
  h.style.opacity = isError ? '1' : '';
  h.style.color = isError ? '#c0392b' : '';
}
function closeNewNoteDialog() {
  const ov = document.getElementById('newNoteOv');
  if (ov) ov.classList.remove('show');
  newNoteBusy = false;
  syncNewNoteButtons();
}
async function openNewNoteDialog() {
  const ov = document.getElementById('newNoteOv');
  const sel = document.getElementById('nnFile');
  const inp = document.getElementById('nnTitle');
  if (!ov || !sel || !inp) return;
  let res = null;
  try { res = await ipcRenderer.invoke('sticky-note-create-files'); } catch (e) { res = { ok: false, error: e.message }; }
  if (!res || !res.ok) {
    showStickyRefreshFeedback('无法读取文件清单：' + ((res && res.error) || '未知错误'), true);
    return;
  }
  const files = Array.isArray(res.files) ? res.files : [];
  if (!files.length) {
    showStickyRefreshFeedback('同目录没有 include 档（calendar-*.md），无法新建', true);
    return;
  }
  sel.innerHTML = files.map(f => '<option value="' + nnAttr(f.name) + '">' + escapeHtml(f.name) + '</option>').join('');
  // 默认选中「当前这张便利贴的来源档」——多半就是要继续往那支草稿档里加
  if (SRC_FILE && files.some(f => f.name === SRC_FILE)) sel.value = SRC_FILE;
  inp.value = '';
  setNewNoteHint('Enter 建立 · Esc 取消；建好后会立刻出现在便利贴里，可继续编辑内容', false);
  newNoteBusy = false;
  syncNewNoteButtons();
  ov.classList.add('show');
  setTimeout(() => inp.focus(), 0);
}
async function submitNewNote() {
  if (newNoteBusy) return;
  const sel = document.getElementById('nnFile');
  const inp = document.getElementById('nnTitle');
  const title = String((inp && inp.value) || '').trim();
  const src = String((sel && sel.value) || '').trim();
  if (!title) { setNewNoteHint('请先填写便利贴标题', true); if (inp) inp.focus(); return; }
  if (!src) { setNewNoteHint('请选择要写入的文件', true); return; }
  newNoteBusy = true;
  syncNewNoteButtons();
  setNewNoteHint('正在建立…', false);
  let r = null;
  try { r = await ipcRenderer.invoke('sticky-note-create', { src, title }); } catch (e) { r = { ok: false, error: e.message }; }
  newNoteBusy = false;
  syncNewNoteButtons();
  if (!r || !r.ok) {
    setNewNoteHint('新建失败：' + ((r && r.error) || '未知错误'), true);
    showStickyRefreshFeedback('新建便利贴失败：' + ((r && r.error) || '未知错误'), true);
    return;
  }
  closeNewNoteDialog();
  showStickyRefreshFeedback('已新建「' + title + '」→ ' + src);
}
// 🆕 建立新 calendar 档案：前缀固定 calendar-，后缀由用户输入 → calendar-<后缀>.md（骨架文件）。
//   落盘由主进程做（路径安全、防目录穿越、重名检测都在那边），便利贴窗只传后缀。
let newCalBusy = false;
function syncNewCalButtons() {
  const b = document.getElementById('ncCreateBtn');
  if (b) { b.disabled = newCalBusy; b.textContent = newCalBusy ? '建立中…' : '建立'; }
}
function setNewCalHint(text, isError) {
  const h = document.getElementById('ncHint');
  if (!h) return;
  h.textContent = text;
  h.style.opacity = isError ? '1' : '';
  h.style.color = isError ? '#c0392b' : '';
}
function closeNewCalDialog() {
  const ov = document.getElementById('newCalOv');
  if (ov) ov.classList.remove('show');
  newCalBusy = false;
  syncNewCalButtons();
}
async function openNewCalDialog() {
  const ov = document.getElementById('newCalOv');
  const inp = document.getElementById('ncSuffix');
  if (!ov || !inp) return;
  inp.value = '';
  setNewCalHint('Enter 建立 · Esc 取消；文件建立在当前 calendar 同目录，可在 Calendar 中独立打开', false);
  newCalBusy = false;
  syncNewCalButtons();
  ov.classList.add('show');
  setTimeout(() => inp.focus(), 0);
}
async function submitNewCal() {
  if (newCalBusy) return;
  const inp = document.getElementById('ncSuffix');
  const suffix = String((inp && inp.value) || '').trim();
  if (!suffix) { setNewCalHint('请先输入档案后缀（例如 work / 工作）', true); if (inp) inp.focus(); return; }
  newCalBusy = true;
  syncNewCalButtons();
  setNewCalHint('正在建立…', false);
  let r = null;
  try { r = await ipcRenderer.invoke('sticky-note-create-calendar', { suffix }); } catch (e) { r = { ok: false, error: e.message }; }
  newCalBusy = false;
  syncNewCalButtons();
  if (!r || !r.ok) {
    setNewCalHint('建立失败：' + ((r && r.error) || '未知错误'), true);
    showStickyRefreshFeedback('建立 calendar 档案失败：' + ((r && r.error) || '未知错误'), true);
    return;
  }
  closeNewCalDialog();
  showStickyRefreshFeedback('已建立 ' + (r.name || ('calendar-' + suffix + '.md')) + '（可在 Calendar 中独立打开）');
}
async function sendStickyEmail() {
  const input = document.getElementById('emailRecipientInput');
  if (!input) return;
  const recipients = String(input.value || '').split(/[,，;]/).map(s => s.trim()).filter(Boolean);
  if (recipients.length === 0) {
    showStickyRefreshFeedback('请填写收件人邮箱', true);
    input.focus();
    return;
  }
  // 与邮件插件 UI 同一格式校验；有不合格项就留在浮层里改，不直接丢给服务端
  const bad = recipients.filter(r => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r));
  if (bad.length) {
    showStickyRefreshFeedback('收件人格式不正确：' + bad.join('、'), true);
    input.focus();
    return;
  }
  const ev = currentStickyEvent();
  if (!ev) {
    showStickyRefreshFeedback('找不到该便利贴，无法发送', true);
    return;
  }
  const { subject, body } = buildStickyEmailPayload(ev);
  closeStickyEmailDialog();
  showStickyRefreshFeedback('📧 正在发送邮件…');
  try {
    // 主进程负责找到邮件插件 webview 并调 window.sendEmailByPlugin（见 windows.js）
    const result = await ipcRenderer.invoke('sticky-note-send-email', { recipients, subject, body });
    if (result && result.success) {
      showStickyRefreshFeedback('📧 邮件已发送给 ' + recipients.join(', '));
      await addStickyEmailRecipients(recipients);
    } else {
      showStickyRefreshFeedback('📧 邮件发送失败：' + ((result && result.message) || '未知错误'), true);
    }
  } catch (error) {
    console.error('[StickyNote] 发送邮件失败:', error);
    showStickyRefreshFeedback('📧 邮件发送失败：' + ((error && error.message) || error), true);
  }
}

function mergeAlertUpdatesIntoDraft(draft, previousNotes, latestNotes) {
  const markerPattern = /\[\[alert:[^\]\r\n]*\]\]/g;
  const parseMarker = (marker) => {
    const match = marker.match(/^\[\[alert:([\s\S]*?):\d{4}-\d{2}-\d{2} \d{4}\s*:\s*([1-9]\d*)\s*(m|h|d)(?:\s*:\s*[^\]]*)?\]\]$/);
    return match ? match[1].trim() + '\u0000' + match[2] + match[3] : '';
  };
  const groupMarkers = (text) => {
    const groups = new Map();
    const markers = String(text || '').match(markerPattern) || [];
    markers.forEach((marker) => {
      const key = parseMarker(marker);
      if (!key) return;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(marker);
    });
    return groups;
  };
  const oldGroups = groupMarkers(previousNotes);
  const newGroups = groupMarkers(latestNotes);
  const updates = [];
  oldGroups.forEach((oldMarkers, key) => {
    const newMarkers = newGroups.get(key) || [];
    if (newMarkers.length !== oldMarkers.length) return;
    oldMarkers.forEach((oldMarker, index) => {
      if (oldMarker !== newMarkers[index]) updates.push([oldMarker, newMarkers[index]]);
    });
  });
  let result = String(draft || '');
  let cursor = 0;
  updates.forEach(([oldMarker, newMarker]) => {
    const index = result.indexOf(oldMarker, cursor);
    if (index < 0) return;
    result = result.slice(0, index) + newMarker + result.slice(index + oldMarker.length);
    cursor = index + newMarker.length;
  });

  const recurringRecords = (text) => {
    const lines = String(text || '').split('\n');
    const groups = new Map();
    for (let i = 1; i + 2 < lines.length; i++) {
      const marker = lines[i].trim();
      if (!/^\[\[alert:[\s\S]*?:(?:anniversary\s+\d{4}-\d{2}-\d{2}\s+\d{4}|everyday\s+\d{4}|w[1-7]\s*-\s*w[1-7]\s+\d{4}|w[1-7](?:\s*,\s*w[1-7])+\s+\d{4}):[1-9]\d*(?:m|h|d)\]\]$/i.test(marker)) continue;
      const open = lines[i - 1].trim().match(/^\{\s*(?:group|gp)\s*:?[ \t]*([^{}]*)\}$/i);
      if (!open || !open[1].split(/[|,]/).slice(1).some((part) => part.trim().toLowerCase() === 'alert')) continue;
      const header = lines[i + 1].trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
      const divider = lines[i + 2].trim();
      if (header.length !== 2 || header[0] !== '完成日期与时间' || header[1] !== '备注' ||
          !/^[\s|:-]+$/.test(divider) || divider.indexOf('|') < 0 || divider.indexOf('-') < 0) continue;
      let end = i + 2;
      while (end + 1 < lines.length && lines[end + 1].trim().indexOf('|') >= 0) end++;
      const rows = lines.slice(i + 3, end + 1);
      if (!groups.has(marker)) groups.set(marker, []);
      groups.get(marker).push(rows);
    }
    return groups;
  };
  const oldRecurring = recurringRecords(previousNotes);
  const latestRecurring = recurringRecords(latestNotes);
  latestRecurring.forEach((latestGroups, marker) => {
    const previousGroups = oldRecurring.get(marker) || [];
    if (previousGroups.length !== latestGroups.length) return;
    latestGroups.forEach((latestRows, occurrence) => {
      const additions = latestRows.filter((row) => !previousGroups[occurrence].includes(row));
      if (!additions.length) return;
      const lines = result.split('\n');
      let found = -1, seen = 0;
      for (let i = 1; i < lines.length; i++) {
        if (lines[i].trim() !== marker) continue;
        if (seen++ === occurrence) { found = i; break; }
      }
      if (found < 0) return;
      const header = lines[found + 1] && lines[found + 1].trim().replace(/^\|/, '').replace(/\|$/, '')
        .split('|').map((cell) => cell.trim());
      const divider = String(lines[found + 2] || '').trim();
      if (!header || header.length !== 2 || header[0] !== '完成日期与时间' || header[1] !== '备注' ||
          !/^[\s|:-]+$/.test(divider) || divider.indexOf('|') < 0 || divider.indexOf('-') < 0) return;
      let end = found + 2;
      while (end + 1 < lines.length && lines[end + 1].trim().indexOf('|') >= 0) end++;
      const pending = additions.filter((row) => !lines.slice(found + 3, end + 1).includes(row));
      if (pending.length) {
        lines.splice(end + 1, 0, ...pending);
        result = lines.join('\n');
      }
    });
  });
  return result;
}

// ===== {include picture="X"}：把日历档同目录图片的绝对路径写进 <img src> =====
//   便利贴窗有 nodeIntegration + FILE（calendar.md 绝对路径），同步解析、无翻页竞态；
//   主窗无 Node 权限，走 IPC resolve-picture-path（同一口径：只接受同目录裸档名）。
function noteResolveIncludePictures(root) {
  const body = root || document.getElementById('body');
  if (!body || !FILE) return;
  const imgs = body.querySelectorAll('img.gp-include-picture[data-gp-pic]');
  if (!imgs || !imgs.length) return;
  let pathMod, urlMod, fsMod;
  try { pathMod = require('path'); urlMod = require('url'); fsMod = require('fs'); } catch (e) { return; }
  const dir = pathMod.dirname(FILE);
  Array.prototype.forEach.call(imgs, (img) => {
    const name = img.getAttribute('data-gp-pic') || '';
    const fail = (msg) => { img.classList.add('pic-missing'); img.alt = '\u{1F5BC}\uFE0F ' + (msg || name); };
    // 只接受裸档名：路径分隔符／绝对路径／file: 一律拒绝（与 main 进程 resolve-picture-path 同口径）。
    if (!name || /[\\/]/.test(name) || /^([a-zA-Z]:|\/|file:)/i.test(name)) { fail('只支持同目录图片：' + name); return; }
    let full;
    try { full = pathMod.join(dir, name); } catch (e) { fail(name); return; }
    if (pathMod.dirname(full) !== dir) { fail('只支持同目录图片：' + name); return; }
    try {
      if (!fsMod.existsSync(full) || !fsMod.statSync(full).isFile()) { fail('找不到图片：' + name); return; }
      img.onerror = () => fail('图片载入失败：' + name);
      img.src = urlMod.pathToFileURL(full).href;
    } catch (e) { fail('图片载入失败：' + name); }
  });
}
// 正文写入统一入口：innerHTML 重建后立刻补回图片 src；折叠态已随主进程注入的 checked 自带。
//   ★ 所有正文写入点都必须走这里，否则新增的渲染分支会漏掉图片解析（折叠委托曾因同类遗漏失效两版）。
// ★ 2026-12-31：文档版本（主进程随 sticky-note-refresh / sticky-note-html 下发），在正文重建前
//   写入 document.body，供懒渲染缓存 key 使用；内容一变旧 HTML 自动不命中。
let noteDocRev = '0';
function noteSetBodyDocRev(rev) {
  if (rev !== undefined && rev !== null && String(rev) !== '') noteDocRev = String(rev);
}
function noteSetBodyHtml(html) {
  const body = document.getElementById('body');
  if (!body) return;
  const V0 = window.ViewStickyRules;
  if (V0 && typeof V0.gpLazyDocRevSet === 'function') V0.gpLazyDocRevSet(noteDocRev);
  // ★ 2026-12-29：正文重建前暂存尚未「↓ 保存设定」的 {menu} 项目编辑
  //   （点「✎ 指令」取名称候选会触发 sticky-note-order → sticky-note-refresh → 此处重建）。
  const V = window.ViewStickyRules;
  const dirtyMenus = (V && typeof V.captureDirtyMenus === 'function') ? V.captureDirtyMenus(body) : null;
  body.innerHTML = html;
  noteUserScrollSinceRender = false;   // ★ 正文重建后恢复「夹小保护」，直到用户主动卷动
  noteRestorePmenuSelection();   // ★ 同步回填已选菜单项的结果（选中态已由主进程注入 selected）
  noteRestoreGpParamFilters();   // ★ 主进程注入的临时参数值要立刻作用到 option/li 显隐
  noteApplyGpDirFold(body);      // ★ 会话内指令折叠态（独立于主进程 includeFoldState）
  noteResolveIncludePictures();
  // ★ 重建后再按「文本中的指令」原文回填未保存的菜单项目，避免「三百」这类刚加入项目消失
  if (dirtyMenus && dirtyMenus.length && V && typeof V.restoreDirtyMenus === 'function') {
    V.restoreDirtyMenus(body, dirtyMenus);
  }
  // ★ 定位信标期间 body 被重建（补跑通知/内容刷新）→ 信标本身挂 body 不受影响，但目标位置可能变。
  //   在下一帧按同一个 unit 重新找节点 + 重画信标到新位置（flashUnit 口径）。只在保护窗未过期时补，
  //   避免影响普通刷新。
  if (noteActiveFlashUnit && Date.now() < noteLocateFlashUntil) {
    const u = noteActiveFlashUnit;
    requestAnimationFrame(() => {
      if (!noteActiveFlashUnit || noteActiveFlashUnit !== u) return;  // 期间有新的定位 → 让新的接管
      const fresh = noteFindUnitElement(u);
      if (fresh) {
        if (u.focus === 'content') noteScrollToTop(fresh, u);
        flashUnit(fresh, !!(u && u.focus === 'content'));
      } else {
        noteFlashWholePage();
      }
    });
  }
}
// 🆕 {gpG8}：翻页回来后，恢复结果框的过滤状态；抽屉参数每个结果框只应用一次。
function noteRestoreGpParamFilters() {
  const body = document.getElementById('body');
  if (!body || typeof body.querySelectorAll !== 'function') return;
  const inputs = body.querySelectorAll('[data-gp-temp-param]') || [];
  const drawerBoxes = [];
  Array.prototype.forEach.call(inputs, (inp) => {
    if (typeof inp.dispatchEvent !== 'function' || typeof Event !== 'function') return;
    const drawer = inp.closest ? inp.closest('.gp-param-drawer') : null;
    if (drawer) {
      const box = drawer.closest ? drawer.closest('.gp-include-box') : null;
      if (box && drawerBoxes.indexOf(box) < 0) drawerBoxes.push(box);
      return;
    }
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  });
  Array.prototype.forEach.call(drawerBoxes, (box) => {
    gpGpDrawerConfirmTemp(box);
  });
}
// 🆕 {pmenu NAME}：把 select 的已选 option 的 data-content 同步写回结果区。
//   ★ 必须是同步 DOM 回填（innerHTML 之后立刻做），⛔不要 async 查询 store —— 翻页/保存竞态会漏回填。
// 🆕 2026-12-09：{enum} 横式没有 select，改由主进程标记的 chip（data-gp-enum-selected="1"）提供记忆项，
//   并统一走 VIEW 引擎的 window.gpEnumApplySelection(box, ref, {restore:true}) 回填（口径与点选一致，
//   含日程项的 gp-locate-go 三栏；⛔静默回填不触发 action=jump 的跳转）。
function noteRestorePmenuSelection() {
  const body = document.getElementById('body');
  if (!body || typeof body.querySelectorAll !== 'function') return;
  const boxes = body.querySelectorAll('.gp-pmenu-box');
  Array.prototype.forEach.call(boxes, (box) => {
    const sel = box.querySelector ? box.querySelector('.gp-pmenu-select') : null;
    const chip = box.querySelector ? box.querySelector('.gp-enum-chip[data-gp-enum-selected="1"]') : null;
    const menuChip = box.querySelector ? box.querySelector('.gp-menu-chip[data-gp-menu-selected="1"]') : null;
    const out = box.querySelector ? box.querySelector('.gp-pmenu-content') : null;
    const navBtn = box.querySelector ? box.querySelector('.gp-pmenu-nav-btn:not(.gp-pmenu-win-btn)') : null;
    // 🆕 2026-12-28：{pmenu} 独立窗按钮与选中项同源（翻页回填也要恢复显隐与目标名）。
    const winBtn = box.querySelector ? box.querySelector('.gp-pmenu-win-btn') : null;
    // 🆕 {menu}：主进程已把选中 chip 标进 HTML，交 VIEW 引擎静默回填框内结果。
    if (box.classList && box.classList.contains('gp-menu-box')) {
      // ★ 2026-12-10：翻页回来若 chip 整排缺失（结果内容覆盖菜单项），先用真值 data-gp-menu-items 重建，
      //   保证菜单项永远可点选；重建后重取选中标记（主进程注入的标记落在原 chip 上，缺失时只能重建未选态）。
      let liveMenuChip = menuChip;
      if (!box.querySelector('.gp-menu-chip') && typeof window !== 'undefined' && typeof window.gpMenuEnsureChips === 'function') {
        try { window.gpMenuEnsureChips(box); } catch (_) { /* 重建失败维持原状 */ }
        liveMenuChip = box.querySelector('.gp-menu-chip[data-gp-menu-selected="1"]');
      }
      if (liveMenuChip && typeof window !== 'undefined' && typeof window.gpMenuApplySelection === 'function') {
        try { window.gpMenuApplySelection(box, liveMenuChip, { restore: true }); } catch (_) { /* 回填失败维持未选态 */ }
      }
      return;
    }
    // 🆕 enum 框：选中的 option 或 chip 都交给 VIEW 引擎回填（内容＋定位钮＋gp-locate-go 一次到位）。
    if (box.classList && box.classList.contains('gp-enum-box')) {
      let ref = chip;
      if (!ref && sel && sel.selectedOptions && sel.selectedOptions[0] && sel.selectedOptions[0].value) {
        ref = sel.selectedOptions[0];
      }
      if (ref && typeof window !== 'undefined' && typeof window.gpEnumApplySelection === 'function') {
        try { window.gpEnumApplySelection(box, ref, { restore: true }); } catch (_) { /* 回填失败就维持未选态 */ }
      }
      return;
    }
    if (!sel || !out) return;
    const opt = sel.selectedOptions && sel.selectedOptions[0];
    // ★ 定位按钮与选中项同源：翻页回填时 change 不触发，必须在这里同步（先清后设）。
    if (navBtn) {
      const navName = (opt && typeof opt.getAttribute === 'function') ? String(opt.getAttribute('data-nav-name') || '') : '';
      navBtn.hidden = !navName || !opt.value;
      if (navName && opt.value) navBtn.setAttribute('data-nav-name', navName);
      else navBtn.removeAttribute('data-nav-name');
    }
    if (winBtn) {
      const winName = (opt && typeof opt.getAttribute === 'function') ? String(opt.getAttribute('data-item-name') || '') : '';
      winBtn.hidden = !opt || !opt.value || !winName;
      if (winName && opt && opt.value) winBtn.setAttribute('data-win-name', winName);
      else winBtn.removeAttribute('data-win-name');
    }
    if (!opt || !opt.value) return;
    if (typeof window.gpLazyFill === 'function') window.gpLazyFill(opt, out, '');
  });
}

// ===== {include} 虚线框折叠状态：跨重渲染保持（状态存主进程内存，退出应用自动清） =====
//   按「页内第几个 .gp-include-box」的序号存到主进程 includeFoldState[noteKey#idx]（同名多个靠序号区分）。
//   ★ 折叠态由主进程在下发 HTML 前直接注入 checkbox 的 checked（windows.js::applyIncludeFoldToHtml），
//     渲染进程只要 innerHTML=html 就自带，不依赖任何 async 回填时序（翻页/编辑保存/刷新全免疫）。
//   这里只负责：change 委托 → 把新的折叠态写回主进程内存。
// 🆕 2027-01-01：指令折叠按钮（.gp-include-dirfold-cb）的会话内记忆（与桌面 tl/cal/共享 vsr 同口径）。
//   ★ 只折叠两段指令（.gp-include-directive / .gp-exec-directive）显隐，⛔不写回 .md、⛔不动 folded 参数；
//     独立于主进程的 includeFoldState（后者只管结果折叠 .gp-include-fold-cb）。
const noteGpDirFoldMem = new Map();
function noteGpDirFoldKey(box, ord) {
  const dir = box && box.querySelector ? box.querySelector('.gp-include-directive') : null;
  return String(ord) + '\u0000' + (dir ? String(dir.textContent || '').trim() : '');
}
function noteApplyGpDirFold(root) {
  const body = root || document.getElementById('body');
  if (!body || !body.querySelectorAll || !noteGpDirFoldMem.size) return;
  const boxes = Array.prototype.slice.call(body.querySelectorAll('.gp-include-box') || []);
  boxes.forEach((box, ord) => {
    const key = noteGpDirFoldKey(box, ord);
    if (!noteGpDirFoldMem.has(key)) return;
    const dirCb = box.querySelector ? box.querySelector('.gp-include-dirfold-cb') : null;
    if (dirCb) dirCb.checked = !!noteGpDirFoldMem.get(key);
  });
}
function noteInitIncludeFoldDelegate() {
  const body = document.getElementById('body');
  if (!body || body.__includeFoldBound) return;
  body.__includeFoldBound = true;
  // 🆕 {gpG8} 临时参数值写回主进程内存：ordinal 与 applyGpParamTempToHtml 一致，按结果框 DOM 顺序。
  function noteGpParamWrite(target, overrides) {
    if (!target || !target.closest) return;
    const box = target.closest('.gp-include-box');
    if (!box || !body.querySelectorAll) return;
    const boxes = body.querySelectorAll('.gp-include-box') || [];
    const ord = Array.prototype.indexOf.call(boxes, box);
    if (ord < 0) return;
    const params = {};
    const ctrls = box.querySelectorAll ? box.querySelectorAll('[data-gp-temp-param]') || [] : [];
    Array.prototype.forEach.call(ctrls, (c) => {
      const key = c.getAttribute && c.getAttribute('data-gp-temp-param');
      if (!key) return;
      params[key] = c.type === 'checkbox' ? !!c.checked : String(c.value == null ? '' : c.value);
    });
    if (overrides && typeof overrides === 'object') Object.assign(params, overrides);
    // ★ 2026-12-29：附带本框「文本中的指令」原文签名；主进程按签名校验缓存，
    //   防止同页结果框增删导致 ordinal 偏移时把别行的临时过滤值套到这一行。
    const dirEl = box.querySelector ? box.querySelector('.gp-include-directive') : null;
    const directive = dirEl ? String(dirEl.textContent || '').trim() : '';
    ipcRenderer.invoke('gp-param-temp-set', { key: KEY, idx: IDX, ord, params, directive }).catch(() => {});
    // folded 是唯一同时有两套 UI（参数栏 + legend 折叠箭头）的参数：两个缓存必须一起写，
    //   否则翻页后「参数栏 checked」与「实际折叠态」会各说各话。
    if (Object.prototype.hasOwnProperty.call(params, 'folded')) {
      ipcRenderer.invoke('include-fold-set', { key: KEY, idx: IDX, ord, folded: !!params.folded }).catch(() => {});
      // 🆕 抽屉 folded 控件与 legend 箭头/结果折叠按钮双向同步（同一 checked 状态）。
      const foldCb = box.querySelector ? box.querySelector('.gp-include-fold-cb') : null;
      if (foldCb) foldCb.checked = !!params.folded;
    }
  }
  body.addEventListener('click', (e) => {
    const target = e.target;
    if (!target || !target.closest) return;
    const confirm = target.closest('.gp-param-drawer-confirm, .gp-param-drawer-save');
    if (confirm) {
      noteGpParamWrite(confirm);
      return;
    }
    const reset = target.closest('.gp-param-drawer-reset');
    if (reset) { setTimeout(() => noteGpParamWrite(reset), 0); return; }
    // 🆕 2026-12-09：{enum} 横式 chips 是 click（不是 change），选择必须照样写进主进程内存，
    //   否则翻页/重绘后一定被初始化掉。ordinal 与下面的 change 委托同口径（.gp-pmenu-box 序）。
    const chip = target.closest('.gp-enum-chip');
    if (chip) {
      const cbox = chip.closest('.gp-pmenu-box');
      const cord = cbox ? Array.prototype.indexOf.call(body.querySelectorAll('.gp-pmenu-box'), cbox) : -1;
      const cidx = chip.getAttribute('data-enum-idx');
      if (cord >= 0 && cidx != null) {
        ipcRenderer.invoke('pmenu-select-set', { key: KEY, idx: IDX, ord: cord, index: String(cidx) }).catch(() => {});
      }
    }
    // 🆕 2026-12-24：{menu} 行首「全部关闭」徽标 → 清选中态＋清空结果区＋主进程清除选择记忆（幂等）。
    // ★ 2026-12-26：{enum} 横排 chips 行首的 ✕ 走同一处理——enum 框是 .gp-enum-box（带 .gp-pmenu-box 但⛔无 .gp-menu-box），
    //   原先 .closest('.gp-menu-box') 取不到 → cbox=null → 整个块被跳过 → 按 ✕ 无效果。
    //   结果区 enum 是 .gp-pmenu-content（{menu} 是 .gp-menu-content），两种都要清。
    const menuClose = target.closest('.gp-menu-close-chip[data-gp-menu-close]');
    if (menuClose) {
      e.preventDefault();
      e.stopPropagation();
      const cbox = menuClose.closest('.gp-menu-box') || menuClose.closest('.gp-enum-box');
      if (cbox) {
        Array.prototype.forEach.call(cbox.querySelectorAll('.gp-menu-chip, .gp-enum-chip') || [], (c) => {
          c.classList.remove('is-selected');
          c.removeAttribute('data-gp-menu-selected');
          c.removeAttribute('data-gp-enum-selected');
        });
        // {menu} 的结果区是 .gp-menu-content；{enum} 的是 .gp-pmenu-content。两者都清。
        const outMenu = cbox.querySelector('.gp-menu-content');
        if (outMenu) outMenu.innerHTML = '';
        const outEnum = cbox.querySelector('.gp-pmenu-content');
        if (outEnum) outEnum.innerHTML = '选择上方菜单项目以显示内容';
        const mord = Array.prototype.indexOf.call(body.querySelectorAll('.gp-pmenu-box'), cbox);
        if (mord >= 0) ipcRenderer.invoke('pmenu-select-set', { key: KEY, idx: IDX, ord: mord, index: '' }).catch(() => {});
      }
      return;
    }
    // 🆕 2026-12-10：{menu} chip 也是 click，选择必须写进主进程内存（翻页/重绘后不初始化）。
    const menuChip = target.closest('.gp-menu-chip');
    if (menuChip) {
      const mbox = menuChip.closest('.gp-pmenu-box');
      const mord = mbox ? Array.prototype.indexOf.call(body.querySelectorAll('.gp-pmenu-box'), mbox) : -1;
      const midx = menuChip.getAttribute('data-menu-idx');
      if (mord >= 0 && midx != null) {
        ipcRenderer.invoke('pmenu-select-set', { key: KEY, idx: IDX, ord: mord, index: String(midx) }).catch(() => {});
      }
    }
  });
  body.addEventListener('input', (e) => {
    const t = e.target;
    if (!t || typeof t.getAttribute !== 'function') return;
    if (!t.getAttribute('data-gp-temp-param')) return;
    if (t.closest && t.closest('.gp-param-drawer')) return;
    noteGpParamWrite(t);
  });
  body.addEventListener('change', (e) => {
    const target = e.target;
    // ★ {pmenu NAME}：选中项写入主进程内存（只存 option value，结果 HTML 不进 store）。
    if (target && target.classList && target.classList.contains('gp-pmenu-select')) {
      const pbox = target.closest ? target.closest('.gp-pmenu-box') : null;
      const pord = pbox ? Array.prototype.indexOf.call(body.querySelectorAll('.gp-pmenu-box'), pbox) : -1;
      if (pord >= 0) ipcRenderer.invoke('pmenu-select-set', { key: KEY, idx: IDX, ord: pord, index: target.value });
      return;
    }
    // 🆕 临时参数控件（all / showLabel / showDirective / showCount / folded）同样写入缓存。
    if (target && typeof target.getAttribute === 'function' && target.getAttribute('data-gp-temp-param')) {
      if (target.closest && target.closest('.gp-param-drawer')) return;
      noteGpParamWrite(target);
      return;
    }
    const cb = target;
    if (cb && cb.classList && cb.classList.contains('gp-include-dirfold-cb')) {
      // ★ 指令折叠按钮：只记会话内存（⛔不走 noteGpParamWrite / folded 参数），翻页重建后由 noteApplyGpDirFold 还原。
      const box = cb.closest ? cb.closest('.gp-include-box') : null;
      if (box) {
        const boxes = body.querySelectorAll('.gp-include-box') || [];
        const ord = Array.prototype.indexOf.call(boxes, box);
        if (ord >= 0) noteGpDirFoldMem.set(noteGpDirFoldKey(box, ord), !!cb.checked);
      }
      return;
    }
    if (!cb || !cb.classList || !cb.classList.contains('gp-include-fold-cb')) return;
    // {include … folded=true/false} 只是默认值：用户手动点过就写 store（含展开=false），
    //   本会话内压过指令默认值；退出应用 store 清空 → 下次启动回到指令默认值。
    // ★ folded 参数栏、折叠箭头与结果折叠按钮是同一个值的三个入口，统一走 noteGpParamWrite 同步两个缓存。
    noteGpParamWrite(cb, { folded: !!cb.checked });
    const box = cb.closest ? cb.closest('.gp-include-box') : null;
    const drawerCb = box && box.querySelector ? box.querySelector('.gp-param-drawer [data-gp-temp-param="folded"]') : null;
    if (drawerCb) drawerCb.checked = !!cb.checked;
  });
}

// ===== 🆕 2026-11-20：{NAME=X} 跳转后的「返回原位」工具组（便利贴侧） =====
let noteGpLastManualLocate = null;   // 🆕 主进程广播的最后一组手动定位设定（两端表单互通）
//   主进程在跳转完成后广播 gp-return-show（payload=完整快照）→ 浮出 ↩ 按钮 + ☰ 位置清单。
//   ⚠️ ipcRenderer.on 的回调第一个参数是 event，payload 是第二个！旧版把 event 当 payload
//      → payload.remaining 永远 undefined → 兜底成 (1)（跳几层都显示 1 的真因）。
function noteGpReturnBackInvoke(toToken) {
  ipcRenderer.invoke('gp-return-back', toToken ? { toToken: +toToken } : {}).catch(() => {});
  const panel = document.getElementById('gpReturnList');
  if (panel) panel.style.display = 'none';
}
function noteGpReturnEnsureDock() {
  let dock = document.getElementById('gpReturnDock');
  if (dock) return dock;
  dock = document.createElement('div');
  dock.id = 'gpReturnDock';
  dock.className = 'gp-return-dock';
  const panel = document.createElement('div');
  panel.id = 'gpReturnList';
  panel.className = 'gp-return-list';
  // 🆕 返回原位 ＋ 选单合成一个 combo：主按钮直接返回，右侧 ▾ 展开选单
  const combo = document.createElement('div');
  combo.className = 'gp-return-combo';
  const btn = document.createElement('button');
  btn.id = 'gpReturnBtn';
  btn.type = 'button';
  btn.className = 'gp-return-btn';
  btn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    // 置灰态（只剩手动点、无跳转层）：主按钮点击无效，手动点请从 ▾ 清单点选
    if ((+btn.dataset.jumpCount || 0) <= 0) return;
    noteGpReturnBackInvoke();
  });
  // 🆕 2026-11-21：中间 ＋ 直接加手动定位点（免进选单）；参数与选单第二项同口径
  const markBtn = document.createElement('button');
  markBtn.id = 'gpReturnMarkBtn';
  markBtn.type = 'button';
  markBtn.className = 'gp-return-mark-btn';
  markBtn.title = '＋ 加定位点：把当前便利贴页与滚动位置记为一个手动返回定位点';
  markBtn.textContent = '＋';
  markBtn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    const titleText = (document.getElementById('title') || {}).textContent || '';
    // ★ 2026-11-21：label 的文字与 anchor 必须来自同一个元素（noteFirstVisibleContent）。
    const content = (typeof noteFirstVisibleContent === 'function') ? noteFirstVisibleContent() : null;
    const anchor = content ? content.anchor
      : ((typeof noteFirstVisibleUnit === 'function') ? noteFirstVisibleUnit() : null);
    const posText = (content && content.text) || (anchor && anchor.text)
      || ((typeof noteFirstVisibleText === 'function') ? noteFirstVisibleText() : '');
    // ★ 类型区分交给「手动」胶囊＋📍，label 只保留「来源＋位置内容」
    const label = '便利贴「' + String(titleText).trim().slice(0, 20) + '」' +
      (posText ? '·「' + posText + '」' : '');
    // ★ 手动点只存两个值——① 事件识别 KEY/IDX；② 事件内相对锚点 anchor（含 text/focus:content）
    ipcRenderer.invoke('gp-return-mark', {
      type: 'sticky', key: KEY, idx: IDX,
      eventKey: KEY, eventIdx: IDX,
      eventTitle: String(titleText).trim().slice(0, 80),
      anchor: anchor,
      label: label
    }).then((snap) => showNoteGpManualMarkToast(noteGpManualMarkToastText(snap, label))).catch(() => {});
  });
  const listBtn = document.createElement('button');
  listBtn.id = 'gpReturnListBtn';
  listBtn.type = 'button';
  listBtn.className = 'gp-return-list-btn';
  listBtn.title = '返回选单（返回清单／设定返回定位点）';
  listBtn.textContent = '\u25BE';
  listBtn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    panel.style.display = (panel.style.display === 'flex') ? 'none' : 'flex';
  });
  combo.appendChild(btn); combo.appendChild(markBtn); combo.appendChild(listBtn);
  dock.appendChild(panel); dock.appendChild(combo);
  document.body.appendChild(dock);
  return dock;
}
// combo 选单共用渲染：① 返回清单（展层） ② 设定 返回定位点（把当前便利贴位置压入返回栈）；空栈时第一项显示「尚无定位点」。
// ★ v356：历史定位讯息——每次「定位前」记下将要跳到的便利贴/事件与行号；可逐条删除。
// ★ v368：只在本次运行内存里保存，重启即消失（⛔不再写 localStorage）。
let noteGpHistoryList = [];
function noteGpHistoryLoad() { return noteGpHistoryList.slice(); }
function noteGpHistorySave(list) { noteGpHistoryList = list.slice(0, 50); }
function noteGpHistoryRecord(info) {
  if (!info || !info.title) return;
  const list = noteGpHistoryLoad();
  list.unshift({ token: Date.now() + Math.floor(Math.random() * 1000), title: String(info.title),
    date: String(info.date || ''), line: Math.max(1, +info.line || 1),
    uid: String(info.uid || '') });
  noteGpHistorySave(list);
}
function noteGpHistoryRemove(token) {
  noteGpHistorySave(noteGpHistoryLoad().filter((h) => +h.token !== +token));
}
// 只在「确实拿到目标三栏」时写历史（locate 指令 / whereuse 命中），避免记错行号。
// ★ v373：名称/术语胶囊跳转——从围栏索引反查目标事件与围栏起始行，写入历史定位讯息。
async function noteRecordGpJumpHistory(name, isTerm) {
  const wanted = noteNormManualTitle(name);
  if (!wanted) return false;
  // ★ v374：⛔不能只扫 refMeta（已存在的便利贴）——第一次目标还不是便利贴时会漏记。
  //   sticky-note-order.events 才是全量日程事件（含尚未设为便利贴的那些）。
  let result = null;
  try { result = await noteGpReadCatalogSnapshot(); } catch (_) { result = null; }
  const sources = [];
  if (result && Array.isArray(result.events)) result.events.forEach((x) => sources.push(x));
  if (result && Array.isArray(result.notes)) result.notes.forEach((x) => sources.push(x));
  if (!sources.length) refMeta.forEach((m) => sources.push(m));
  let found = false;
  for (let k = 0; k < sources.length && !found; k += 1) {
    const m = sources[k];
    if (!m || !m.notes) continue;
    const lines = String(m.notes).replace(/\r\n/g, '\n').split('\n');
    const r = (noteGpFenceScan(lines).ranges || []).find((x) => {
      const raw = isTerm ? (x.termName || x.term || x.name) : x.name;
      return noteNormManualTitle(raw) === wanted;
    });
    if (!r) continue;
    noteGpHistoryRecord({ title: m.title || '', date: m.date || '', line: r.start + 1 });
    found = true;
  }
  if (found && noteGpLastPanelState) {
    noteGpReturnRenderPanel(noteGpLastPanelState.panel,
      noteGpLastPanelState.entries, noteGpLastPanelState.remaining);
  }
  return found;
}
function noteRecordJumpHistory(payload) {
  if (!payload) return;
  let recorded = false;
  if (payload.action === 'gp-locate-jump' && payload.fields) {
    noteGpHistoryRecord(payload.fields);
    recorded = true;
  } else if (payload.action === 'gp-whereuse-jump' && payload.hit) {
    const h = payload.hit;
    noteGpHistoryRecord({ title: h.title || h.name || '', date: h.date || '',
      line: (Number.isInteger(h.line) && h.line >= 0 ? h.line + 1 : 1) });
    recorded = true;
  } else if (payload.action === 'gp-schedule-jump' && payload.fields) {
    noteGpHistoryRecord(payload.fields);
    recorded = true;
  }
  if (recorded && noteGpLastPanelState) {
    noteGpReturnRenderPanel(noteGpLastPanelState.panel,
      noteGpLastPanelState.entries, noteGpLastPanelState.remaining);
  }
}
function noteGpReturnRenderPanel(panel, entries, remaining) {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // 🆕 手动定位点设定：重绘清单时保留使用者已输入但未提交的三栏（与主窗同口径）
  const q = (sel) => (typeof panel.querySelector === 'function') ? panel.querySelector(sel) : null;
  const manualLocateOpen = panel.dataset.manualLocateOpen === 'true';
  const previousTitle = q('.gp-return-manual-title');
  const previousDate = q('.gp-return-manual-date');
  const previousLine = q('.gp-return-manual-line');
  const shared = (typeof noteGpLastManualLocate !== 'undefined' && noteGpLastManualLocate) || {};
  // ★ 与主窗同口径：三栏一律以主进程 lastManualLocate 为权威来源（返回清单也是每次从主进程重建）。
  //   旧版 `previousXxx ? previousXxx.value : shared.xxx` 让本地旧值永远压过广播值 → 两端各显示各的。
  //   只有「本机正在此表单编辑、尚未提交」(dirty) 时才保留本地草稿，避免输入中被对端广播冲掉。
  const dirty = panel.dataset.manualLocateDirty === 'true';
  const fillManual = (sharedVal, prevEl) => {
    if (!dirty && sharedVal) return sharedVal;
    return prevEl ? prevEl.value : (sharedVal || '');
  };
  const titleValue = fillManual(shared.title, previousTitle);
  const dateValue = fillManual(shared.date, previousDate);
  const lineValue = fillManual(shared.line, previousLine);
  // 手动点 label 形如「便利贴「标题」·「位置文字」」：只把位置那段包成强调（大一号粗体）。
  // ★ 入参必须已 esc()，片段才能安全直进 innerHTML；只替换第一处，标题里的引号不会被误伤。
  // ★ 只强调「·「位置内容」」那一段（便利貼與主窗 label 現在同格式）；事件標題不放大，與便利貼一致。
  const strongPos = (s) => String(s).replace(/·「([^」]*)」/, (full, pos) =>
    '·「<strong class="gp-return-list-pos">' + pos + '</strong>」');
  // 開頭「便利貼／主窗」加膠囊外框（只描邊、不給背景，沿用 manual-tag 配色）
  const srcTag = (s) => String(s).replace(/^(便利贴|主窗)(?=[「\s])/, (m) =>
    '<span class="gp-return-src-tag">' + m + '</span>');
  const jumps = entries.filter((en) => !en.manual);
  const manual = entries.filter((en) => en.manual);
  // ★ 保存的定位内容：名称 / 日期 / 行号（手动定位点设定三栏）＋事件识别与事件内锚点
  const describeAnchor = (a) => {
    if (!a) return '';
    if (a.kind === 'check') {
      return 'check 第 ' + ((+a.line || 0) + 1) + ' 行' + (a.text ? ' · ' + esc(a.text) : '');
    }
    if (a.kind === 'block') {
      return 'block ' + (+a.start || 0) + '\u2013' + (+a.end || 0) + (a.name ? ' 「' + esc(a.name) + '」' : '');
    }
    return esc(a.kind || 'card');
  };
  const locateDetailHtml = (en) => {
    const loc = en.locate;
    if (!loc) return '<div class="gp-return-locate-empty">未保存三栏（旧定位点），返回沿用旧锚点/滚动还原</div>';
    const rows = [
      '<span>名称</span><span>' + esc(loc.title) + '</span>',
      '<span>日期</span><span>' + esc(loc.date) + '</span>',
      '<span>行号</span><span>' + esc(loc.line) + '（备注正文，从 1 开始）</span>'
    ];
    if (en.anchor) rows.push('<span>锚点</span><span>' + describeAnchor(en.anchor) + '</span>');
    if (en.eventKey) rows.push('<span>事件</span><span>' + esc(en.eventKey) + '</span>');
    if (en.occDate) rows.push('<span>显示日</span><span>' + esc(en.occDate) + '</span>');
    return '<div class="gp-return-locate-detail">' + rows.join('') + '</div>';
  };
  const openLocateToken = String(panel.dataset.gpReturnLocateOpen || '');
  // ★ 项次：显示在定位徽标前面；编号照清单实际显示顺序（跳转层在前、手动点在后，各自新到旧）。
  const rowHtml = (en, depth, isManual, ord) => {
        // ★ label 本身已带来源前缀（便利贴「…」/主窗「…」），⛔不要再包一层，否则出现「便利贴「便利贴…」」
        const src = srcTag(strongPos(esc(en.label || (en.type === 'sticky'
          ? ('便利贴 ' + ((+en.idx || 0) + 1)) : '主窗'))));
    const dst = en.targetName ? ' \u2192 ' + esc(en.targetName) : '';
    const ordTag = '<span class="gp-return-list-ord">' + ord + '.</span>';
    const tag = '<span class="gp-return-list-depth">' + (isManual ? '\u{1F4CD}' : depth) + '</span>';
    const x = isManual ? '<span class="gp-return-mark-x" data-x-token="' + (+en.token || 0) + '" title="删除此手动定位点">✕</span>' : '';
    const tk = +en.token || 0;
    const lo = '<span class="gp-return-locate-btn" data-locate-token="' + tk + '" title="查看保存的定位内容">\u2315</span>';
    // ★ v342：与手机版同口径——清单行直接显示「名称 · 日期 · 第 N 行」，不必先开抽屉才知道定位到哪一行。
    const lc = en.locate || {};
    // ★ v343：名称已在第一行 label 显示，明细行只放日期+行号，⛔不再重复标题。
    const whereParts = [];
    if (lc.date) whereParts.push(esc(lc.date));
    if (lc.line) whereParts.push('第 ' + (+lc.line || 1) + ' 行');
    const where = whereParts.length
      ? '<span class="gp-return-list-where">' + whereParts.join(' · ') + '</span>'
      : '';
    const drawer = '<div class="gp-param-drawer gp-return-locate-drawer' + (String(tk) === openLocateToken ? ' is-open' : '') + '" data-drawer-token="' + tk + '">' +
      '<div class="gp-param-drawer-panel">' +
        '<div class="gp-param-drawer-head"><span>定位内容</span><button type="button" class="gp-param-drawer-close" title="收起">\u00D7</button></div>' +
        '<div class="gp-param-drawer-body">' + locateDetailHtml(en) + '</div>' +
      '</div>' +
    '</div>';
    return '<div class="gp-return-list-item">' +
      '<button type="button" class="gp-return-list-row' + (isManual ? ' is-manual' : '') + '" data-token="' + tk + '">' +
        ordTag + tag + '<span class="gp-return-list-text">' + src + dst + (isManual ? ' <span class="gp-return-manual-tag">手动</span>' : '') + where + '</span>' + lo + x + '</button>' +
      drawer + '</div>';
  };
  const rows = jumps.slice().reverse().map((en, r) => rowHtml(en, remaining - r, false, r + 1))
    .concat(manual.slice().reverse().map((en, r) => rowHtml(en, 0, true, jumps.length + r + 1))).join('');
  // ★ 2026-11-21：删掉「返回清单」「设定返回定位点」两个菜单按钮（加定位改走 combo 的 ＋）；
  //   ▾ 打开即直接铺开清单行，空态显示「尚无定位点」。
      const hist = noteGpHistoryLoad();
      // ★ v369：即使还没有记录也要显示区块标题，否则看起来像功能被取消。
      const histHtml = '<div class="gp-return-list-title">历史定位讯息</div>' +
        (hist.length
          ? '<div class="gp-return-list-rows" style="display:flex">' +
            hist.map((h, hi) => '<div class="gp-return-hist-row">' +
              '<span class="gp-return-hist-no">' + (hi + 1) + '.</span>' +
              '<span class="gp-return-hist-mark">◆</span>' +
              '<span class="gp-return-hist-text">便利贴「' + esc(h.title) + '」' +
                '<span class="gp-return-list-where">' + esc(h.date) + ' · 第 ' + (+h.line || 1) + ' 行</span></span>' +
              '<span class="gp-return-hist-x" data-h-token="' + h.token + '" title="删除此历史定位讯息">✕</span>' +
            '</div>').join('') + '</div>'
          : '<div class="gp-return-list-empty">尚无历史定位讯息</div>');
      panel.innerHTML = '<div class="gp-return-list-title">返回定位</div>' +
        (entries.length
          ? '<div class="gp-return-list-rows" style="display:flex">' + rows + '</div>'
          : '<div class="gp-return-list-empty">尚无定位点</div>') +
        histHtml +
        '<button type="button" class="gp-return-manual-locate">\u{1F4CD} 手动定位点设定</button>' +
    '<form class="gp-return-manual-form' + (manualLocateOpen ? ' open' : '') + '">' +
      '<label>便利贴名称（日程事件标题）<span class="gp-return-name-field"><input class="gp-return-manual-title" type="text" autocomplete="off" value="' + esc(titleValue) + '" required><button type="button" class="gp-return-name-caret" title="点此或双击输入框，列出可能的名称">\u25BC</button></span></label>' +
      '<label>日程日期（YYYY-MM-DD）<input class="gp-return-manual-date" type="text" inputmode="numeric" autocomplete="off" placeholder="2026-10-22" value="' + esc(dateValue) + '" required></label>' +
      '<label title="该日程备注正文内的行号，从 1 开始；不是整份 MD 档的绝对行号">定位点所在行号（备注正文，从 1 开始）<input class="gp-return-manual-line" type="number" min="1" step="1" value="' + esc(lineValue) + '" required></label>' +
      '<div class="gp-return-manual-actions"><button type="button" class="gp-return-manual-copy" title="按当前字段组字成 locate 指令并复制；不执行定位、不写档">复制 locate 指令</button><button type="button" class="gp-return-manual-cancel">取消</button><button type="submit">定位</button></div>' +
    '</form>';
  // 表单事件只在真实 DOM 上绑定（回归测试桩只校验产出的 HTML）；清单行的绑定照旧执行
  const manualLocateBtn = q('.gp-return-manual-locate');
  const manualLocateForm = q('.gp-return-manual-form');
  if (manualLocateBtn && manualLocateForm) {
    manualLocateBtn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const open = !manualLocateForm.classList.contains('open');
      panel.dataset.manualLocateOpen = String(open);
      manualLocateForm.classList.toggle('open', open);
      if (open) q('.gp-return-manual-title').focus();
    });
    // 使用者一输入就标记为「本机编辑中」，重绘时保留本地草稿；提交/取消时清除，恢复以共享值为准
    manualLocateForm.addEventListener('input', () => { panel.dataset.manualLocateDirty = 'true'; });
    // ★ 名称栏双击「或点右侧 ▼ 徽标」→ 按已输入的部分内容模糊搜索 → 展开清单 → 点选回填两栏
    const titleEl = q('.gp-return-manual-title');
    const dateEl = q('.gp-return-manual-date');
    const nameCaret = q('.gp-return-name-caret');
    if (titleEl && dateEl) {
      const openNamePicks = async (e) => {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        panel.dataset.manualLocateDirty = 'true';
        const old = panel.querySelector('.gp-return-name-picks');
        if (old && old.parentNode) old.parentNode.removeChild(old);
        const cands = await noteGpLocateNameCandidates(titleEl.value);
        if (!cands.length) {
          showNoteMoveToast('找不到符合的日程名称', true);
          return;
        }
        noteGpShowLocateNamePicks(panel, titleEl, dateEl, cands);
      };
      titleEl.addEventListener('dblclick', openNamePicks);
      if (nameCaret) nameCaret.addEventListener('click', openNamePicks);
    }
    manualLocateForm.addEventListener('submit', (e) => {
      e.preventDefault(); e.stopPropagation();
      panel.dataset.manualLocateDirty = 'false';
      noteGpManualLocateSubmit(panel);
    });
    const copyBtn = manualLocateForm.querySelector('.gp-return-manual-copy');
    if (copyBtn) copyBtn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      noteGpManualLocateCopy(panel);
    });
    const cancelBtn = manualLocateForm.querySelector('.gp-return-manual-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      panel.dataset.manualLocateDirty = 'false';
      panel.dataset.manualLocateOpen = 'false';
      manualLocateForm.classList.remove('open');
    });
  }
  panel.querySelectorAll('.gp-return-list-row').forEach((row) => {
    row.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      noteGpReturnBackInvoke(+row.getAttribute('data-token'));
    });
  });
  // ★ 查看定位内容：与主窗同款抽屉，切换不触发整行返回
  panel.querySelectorAll('.gp-return-locate-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const tk = String(btn.getAttribute('data-locate-token') || '');
      const drawer = panel.querySelector('.gp-return-locate-drawer[data-drawer-token="' + tk + '"]');
      if (!drawer) return;
      const open = !drawer.classList.contains('is-open');
      panel.querySelectorAll('.gp-return-locate-drawer').forEach((d) => d.classList.remove('is-open'));
      if (open) { drawer.classList.add('is-open'); panel.dataset.gpReturnLocateOpen = tk; }
      else delete panel.dataset.gpReturnLocateOpen;
    });
  });
  panel.querySelectorAll('.gp-return-locate-drawer .gp-param-drawer-close').forEach((closeBtn) => {
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const drawer = closeBtn.closest('.gp-return-locate-drawer');
      if (drawer) drawer.classList.remove('is-open');
      delete panel.dataset.gpReturnLocateOpen;
    });
  });
  // ★ 行尾 ✕ 独立绑定：stopPropagation 阻止冒泡到整行的「返回」，只发删除
  panel.querySelectorAll('.gp-return-mark-x').forEach((x) => {
    x.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      ipcRenderer.invoke('gp-return-remove', { token: +x.getAttribute('data-x-token') }).catch(() => {});
    });
  });
  // ★ v356：历史定位讯息的 ✕（与手动定位点同样逐条删除）
  panel.querySelectorAll('.gp-return-hist-x').forEach((x) => {
    x.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      noteGpHistoryRemove(+x.getAttribute('data-h-token'));
      noteGpReturnRenderPanel(panel, entries, remaining);
    });
  });
}
// ★ 手动定位点标题比对（宽容版，与主窗 tlNormManualTitle 完全同口径）：
//   去掉 <BIG>/<CENTER>/<MARK>/<u>…</u> 等标签、# 标题前缀、强调符号、链接目标后比纯文字；
//   并忽略所有空白（中文标题里随手多打的空格不该挡住比对）。
//   ⛔ 只剥格式标记与空白、不删内容字，避免不同标题被误当成同一个。
function noteNormManualTitle(s) {
  return String(s == null ? '' : s)
    .replace(/<\/?[A-Za-z][^>]*>/g, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*>\s*/, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, '')
    .trim()
    .toLocaleLowerCase();
}
// 🆕 手动定位点设定：正文行兜底文字，与主窗 tlPlainForMatch 同口径（去链接/标记/行首列表符号）。
function notePlainForMatch(s) {
  return String(s == null ? '' : s)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[[^\]]*\]\]/g, ' ')
    .replace(/^[\s>#*+~-]+/, ' ')
    // ★ checkbox 行（`- [ ] 文字` / `- [x] 文字`）：方框是独立 .ev-cb 元素，不在
    //   .ev-md-check-text 的 textContent 里。⛔不去掉 "[ ]" 会让原文归一化后带前缀，
    //   与 DOM 行序映射失配 → TERM/名称链接来源行退回围栏定义行（与主窗同口径）。
    .replace(/^\s*\[[ xX]\]\s*/, ' ')
    .replace(/^\s*\d{1,9}[.)]\s*/, ' ')
    .replace(/[*_`~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
// ★ 手动定位点「可定位段落」判定（两端必须完全同口径）：
//   ① 带文字的分割线 `--- 2026-11-27(五) ---` 渲染成 <hr>，没有可定位的正文 → 不算段落
//   ② 花刮号指令行 `- {whereuse TEXT="X" showCount=true}` 会渲染出可见结果框 → 算段落
//   ③ 纯围栏标记 `{gpD}` / `{/gpD}` 只是结构标记 → 不算段落
// ★ 2026-11-28 用户新规则：所有可见渲染结果都可定位（分割线/围栏标记/花刮号指令），
//   只有空白行不可定位。与主窗 tlManualHasContent 完全同口径。
function noteManualHasContent(s) {
  const raw = String(s == null ? '' : s);
  return raw.replace(/<!--[\s\S]*?-->/g, '').trim().length > 0;
}
// ★ 手动定位点：先向上找最近的可定位行；向上找不到（例如第 1 行是空行／分割线）再向下找。
//   两端必须同口径，否则同一输入会落到不同行。
function noteManualFindLocatable(lines, from) {
  const arr = Array.isArray(lines) ? lines : [];
  const n = Math.max(0, Math.min(+from || 0, arr.length - 1));
  if (!arr.length) return { line: n, dir: 'none', found: false };
  if (noteManualHasContent(arr[n])) return { line: n, dir: 'same', found: true };
  for (let i = n - 1; i >= 0; i -= 1) {
    if (noteManualHasContent(arr[i])) return { line: i, dir: 'up', found: true };
  }
  for (let i = n + 1; i < arr.length; i += 1) {
    if (noteManualHasContent(arr[i])) return { line: i, dir: 'down', found: true };
  }
  return { line: n, dir: 'none', found: false };
}
function noteGpManualPrevContentLine(lines, from) {
  return noteManualFindLocatable(lines, from).line;
}
// 🆕 便利贴侧「手动定位点设定」提交：标题+日期在【全部日程事件】里找目标，行号定位到该行段落。
//   ★ 主窗：复用既有「滚动」链（wake-main-from-note → tlScrollToEventByUid），会自动显示主窗；
//   ★ 便利贴：按 uid 找到对应贴 → focus-sticky-note 带 focusUnit → 翻页/开窗后滚到该行并闪烁。
//   ⛔ 不入返回栈：与主窗手动定位点设定同口径，只定位、不产生「返回原位」层数。
// 🆕 2026-12-30：只读目录快照（▼ 候选清单 / 名称候选 / 跳转历史共用）。
//   带 catalogOnly=true 复用 sticky-note-order 现有通道，⛔不触发主窗重算与广播 sticky-note-refresh，
//   避免便利贴 body 重建吞掉刚展开的 .gp-return-name-picks、把抽屉输入回滚成指令原值。
// ★ 2026-12-30：VIEW 便利贴目录的同步快照（供 view-sticky-rules.js 同步渲染 {list}/{enum}/{include}）。
//   只读 catalogOnly 查询/主进程顺序更新时顺手更新，⛔不在渲染中发 IPC、⛔不触发主窗重算广播。
let noteGpViewCatalog = [];
function noteGpRememberCatalog(res) {
  const notes = (res && Array.isArray(res.notes)) ? res.notes
    : ((res && Array.isArray(res.order)) ? res.order : null);
  if (!notes) return;
  noteGpViewCatalog = notes.filter((n) => n && n.view && typeof n.key === 'string');
  if (typeof window !== 'undefined') window.gpViewCatalogCache = noteGpViewCatalog;
}
function noteGpViewNotesSync() {
  if (noteGpViewCatalog.length) return noteGpViewCatalog;
  if (typeof window !== 'undefined' && Array.isArray(window.gpViewCatalogCache) && window.gpViewCatalogCache.length) {
    return window.gpViewCatalogCache;
  }
  const out = [], seen = new Set();
  const push = (n) => {
    if (!n || !n.view || typeof n.key !== 'string' || seen.has(n.key)) return;
    seen.add(n.key); out.push(n);
  };
  flipOrder.forEach(push);
  refMeta.forEach((m, key) => { if (m && m.view) push(Object.assign({ key: key }, m)); });
  return out;
}
// 宿主自己是 VIEW 贴时排除自身，防止 {list STICKY} / {enum STICKY} 自引用。
if (typeof window !== 'undefined') window.gpViewSelfKey = isViewNote() ? KEY : '';
function noteGpReadCatalogSnapshot() {
  return ipcRenderer.invoke('sticky-note-order', { catalogOnly: true }).then((res) => {
    noteGpRememberCatalog(res);
    return res;
  });
}
// 开窗后静默预热只读目录（catalogOnly，无刷新广播），使首屏 {list STICKY} 即含 VIEW 行。
if (typeof window !== 'undefined') setTimeout(() => { noteGpReadCatalogSnapshot().catch(() => {}); }, 0);
// ★ 名称栏双击 → 按「已输入的部分内容」模糊搜索可能的名称清单（与主窗 tlGpLocateNameCandidates 同口径）。
//   输入经 noteNormManualTitle 去标示/空白/小写后对事件标题做 includes 部分比对；数据源走 IPC。
//   每项 {title: 显示用干净名称, date: 起始日}；无有效起始日者跳过；同名同日去重，日期升序。
//   ⛔ 只提供候选清单，绝不自动回填、绝不代替提交；点选由 noteGpShowLocateNamePicks 负责回填两栏。
async function noteGpLocateNameCandidates(partial) {
  const needle = noteNormManualTitle(partial);
  let res = null;
  try { res = await noteGpReadCatalogSnapshot(); } catch (e) { res = null; }
  const events = (res && Array.isArray(res.events)) ? res.events : [];
  const seen = Object.create(null);
  const out = [];
  events.forEach((ev) => {
    if (!ev) return;
    const full = String(ev.title || '');
    if (needle && noteNormManualTitle(full).indexOf(needle) < 0) return;
    const d = String(ev.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    const clean = full.replace(/<\/?[A-Za-z][^>]*>/g, '').replace(/^\s*#{1,6}\s+/, '')
      .replace(/^\s*>\s*/, '').replace(/\s+/g, ' ').trim();
    const key = noteNormManualTitle(clean) + '\u0000' + d;
    const hasSticky = (parseInt(ev.sticky, 10) || 0) > 0;
    // 文件行数＝备注正文行数（手动定位行号同口径），供清单显示、便于判断行号可填范围
    const lineCount = String(ev.notes || '').replace(/\r\n/g, '\n').split('\n').length;
    if (seen[key]) {
      if (hasSticky) seen[key].hasSticky = true;
      if (lineCount > seen[key].lineCount) seen[key].lineCount = lineCount;
      return;
    }
    const row = { title: clean || full, date: d, hasSticky: hasSticky, lineCount: lineCount };
    seen[key] = row;
    out.push(row);
  });
  const sorted = out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  // ★ 2026-12-30：VIEW 便利贴并入 STICKY/SCHEDULE 候选池（日期栏留空，显示 VIEW）。
  const viewRows = noteGpViewNotesSync();
  const viewCands = [];
  const seenView = Object.create(null);
  viewRows.forEach((n) => {
    if (!n || !n.view || typeof n.key !== 'string' || n.key === KEY) return;
    const full = String(n.title || '');
    const title = full.replace(/<\/?[A-Za-z][^>]*>/g, '').replace(/^\s*#{1,6}\s+/, '').replace(/\s+/g, ' ').trim();
    if (!title || (needle && noteNormManualTitle(title).indexOf(needle) < 0)) return;
    const key = noteNormManualTitle(title);
    if (seenView[key]) return;
    seenView[key] = true;
    viewCands.push({ title: title, date: '', hasSticky: true,
      lineCount: String(n.notes || '').replace(/\r\n/g, '\n').split('\n').length,
      isView: true, viewKey: n.key });
  });
  return sorted.concat(viewCands.sort((a, b) => a.title.localeCompare(b.title)));
}
function noteGpShowLocateNamePicks(panel, titleEl, dateEl, cands, onPick) {
  const old = panel.querySelector('.gp-return-name-picks');
  if (old) old.remove();
  const box = document.createElement('div');
  box.className = 'gp-return-name-picks';
  const head = document.createElement('div');
  head.className = 'gp-return-name-picks-head';
  head.textContent = '找到 ' + cands.length + ' 笔，请选择（名称 / 起始日期 / 便利贴 / 行数）：';
  box.appendChild(head);
  cands.forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gp-return-name-pick';
    b.setAttribute('data-title', c.title);
    b.setAttribute('data-date', c.date);
    const name = document.createElement('span');
    name.className = 'gp-return-name-pick-title';
    name.textContent = c.title;
    const date = document.createElement('span');
    date.className = 'gp-return-name-pick-date';
    date.textContent = c.isView ? 'VIEW' : c.date;
    const stick = document.createElement('span');
    stick.className = 'gp-return-name-pick-sticky' + (c.hasSticky ? ' has' : '');
    stick.textContent = c.hasSticky ? '\u{1F4CC}' : '\u2014';   // 📌 有便利贴 / — 无
    stick.title = c.hasSticky ? '该日程有便利贴' : '该日程没有便利贴';
    const lines = document.createElement('span');
    lines.className = 'gp-return-name-pick-lines';
    lines.textContent = c.lineCount + ' 行';
    lines.title = '文件行数（备注正文，可填行号 1 ~ ' + c.lineCount + '）';
    b.appendChild(name); b.appendChild(date); b.appendChild(stick); b.appendChild(lines);
    b.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      titleEl.value = c.title;
      // ★ 快捷插字表单的 {list SCHEDULE} 过滤栏只回填名称，没有日期栏（dateEl 为 null）。
      if (dateEl) dateEl.value = c.date;
      panel.dataset.manualLocateDirty = 'true';
      if (box.parentNode) box.parentNode.removeChild(box);
      if (typeof onPick === 'function') onPick(c);
      showNoteMoveToast('已带入：' + c.title + '（' + (c.isView ? 'VIEW' : c.date) + '）', false);
    });
    box.appendChild(b);
  });
  if (titleEl && titleEl.parentNode) titleEl.parentNode.insertBefore(box, titleEl.nextSibling);
}
// ★ 与主窗 tlLocateByFields 对位的共用核心：按「名称 + 日期 + 行号」定位。
//   record=true（表单提交）才写回主进程并联动两端；record=false（返回点复用）只在本窗滚＋闪。
async function noteLocateByFields(fields, opts) {
  const o = opts || {};
  const panel = o.panel || null;
  const title = String((fields && fields.title) || '').trim();
  const date = String((fields && fields.date) || '').trim();
  const lineNumber = Number(fields && fields.line);
  if (!title) { showNoteMoveToast('请输入便利贴名称（日程事件标题）', true); return; }
  // ★ 2026-12-30：{locate STICKY="VIEW标题"} 无日期时按 VIEW 投影贴标题聚焦。
  if (!date) {
    const wantedView = noteNormManualTitle(title);
    const hitView = noteGpViewNotesSync().find((v) => v && noteNormManualTitle(v.title) === wantedView);
    if (hitView) {
      try { await ipcRenderer.invoke('focus-sticky-note', { key: hitView.key, idx: 0, noFocus: !!(o && o.noFocusSticky) }); } catch (e) {}
      return;
    }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { showNoteMoveToast('日期请填 YYYY-MM-DD', true); return; }
  if (!Number.isInteger(lineNumber) || lineNumber < 1) { showNoteMoveToast('行号必须是大于 0 的整数', true); return; }
  let res = null;
  try { res = await ipcRenderer.invoke('sticky-note-order'); } catch (e) { res = null; }
  const events = (res && Array.isArray(res.events)) ? res.events : [];
  // 宽容比对（与主窗 tlNormManualTitle 完全同口径）：输入不必照抄 MD/HTML 标示
  const wanted = noteNormManualTitle(title);
  // ★ 名称即日程事件标题，同一份资料；日期消歧口径与主窗 tlGpManualLocateSubmit 完全一致：
  //   ① date 起始日精确 → ② endDate 结束日精确 → ③ 落在 [date,endDate] 区间 → ④ 显示日（today/last）
  //   跨天事件的 date 只是起始日，用户看到的是整段区间，因此区间内任一天都要能找到。
  const now = new Date();
  const todayStr = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  const rankEv = (x) => {
    const start = String(x.date || '');
    const end = String(x.endDate || '');
    if (start === date) return 0;
    if (end && end === date) return 1;
    if (start && end && date >= start && date <= end) return 2;
    const sd = String(x.spanDisplay || '');
    const display = sd === 'today' ? todayStr : (sd === 'last' && end ? end : start);
    if (display === date) return 3;
    return -1;
  };
  // 🆕 2026-12-19：与主窗 tlLocateByFields 同口径——宏定义等精确 uid 优先，
  //   同名同日多份定义不能再靠「标题+日期」取档案第一笔。
  const wantedUid = String((fields && fields.uid) || '');
  const exact = wantedUid
    ? events.find((x) => String((x && (x.uid || x.key)) || '') === wantedUid)
    : null;
  const ev = exact || events
    .map((x, i) => ({
      x, i,
      rank: (x && noteNormManualTitle(x.title) === wanted) ? rankEv(x) : -1
    }))
    .filter((z) => z.rank >= 0)
    .sort((a, b) => (a.rank - b.rank) || (a.i - b.i))   // 稳定：同级维持原顺序 → 取第一笔
    .map((z) => z.x)[0];
  if (!ev) { showNoteMoveToast('找不到日程事件：' + title + '（' + date + '）', true); return; }
  const uid = String(ev.uid || ev.key || '');
  const lines = String(ev.notes || '').replace(/\r\n/g, '\n').split('\n');
  const requestedLine0 = lineNumber - 1;   // 1-based 输入 → 0-based 锚点（与主窗 tlLineAnchorInEvent 同口径）
  if (requestedLine0 >= lines.length) {
    showNoteMoveToast('「' + title + '」只有 ' + lines.length + ' 行，找不到第 ' + lineNumber + ' 行', true);
    return;
  }
  // ★ 输入行不可定位 → 先向上、再向下找到最近一个有正文的行作为实际设定值
  const located = noteManualFindLocatable(lines, requestedLine0);
  const line0 = located.line;
  const lineText = notePlainForMatch(lines[line0]);
  // ★ 渲染后若该行仍找不到段落，按同样的「向前」顺序逐行试前几行的正文（由 noteFindUnitElement 消费）
  const prevLines = [];
  for (let i = line0 - 1; i >= 0 && prevLines.length < 20; i -= 1) {
    if (noteGpManualPrevContentLine(lines, i) !== i) continue;   // 只收「本身就有段落」的行
    const t = notePlainForMatch(lines[i]);
    if (t) prevLines.push({ kind: 'check', line: i, text: t, focus: 'content' });
  }
  // ★ gpManualLines 随锚点下发：便利贴渲染快取可能没有 md-unit 外框，靠原文行顺序
  //   也能把「段落／标题／表格／引用」等任意资料行映射到渲染后的正文元素（与主窗任意行可定位同口径）。
  const focusUnit = {
    kind: 'check', line: line0, text: lineText, focus: 'content',
    gpManualPrevLines: prevLines, gpManualLines: lines
  };
  if (line0 !== requestedLine0) {
    // 提示明确写「输入行号 → 实际行号」，向上/向下都要说清楚（向上已找不到才向下找）。
    const msg = '备注正文第 ' + lineNumber + ' 行没有可定位的段落（空行／纯标记／表格行等），' +
      (located.dir === 'down' ? '已向下找到第 ' : '已向前回退到第 ') + (line0 + 1) + ' 行';
    if (typeof showFindSameBlinkToast === 'function') showFindSameBlinkToast(msg);
    else showNoteMoveToast(msg);
  }
  if (!o.record) {
    // ★ 返回点复用：主进程已经把本窗翻到该事件页，这里只按同一组三栏算出的行锚点滚＋闪
    noteScrollFlashUnit(focusUnit);
    return;
  }
  // ① 主窗：既有「滚动」定位同一条链。
  //   ★ uid 直接随 payload 下发：主窗 tlCalEvents 快照的 uid 可能已过期，不能再只靠 key 反查；
  //   ★ line 带 gpManualPrevLines：主窗渲染后若输入行没段落，与便利贴按同一组候选向前回退；
  //   ★ ★ 必须同时带 gpManualLines（原始备注行）：主窗靠它与便利贴同款「行序映射」定位花刮号
  //       指令行 / 带文字分割线；缺了这份资料主窗只会退回 prevLines，落到前一行（用户实测差一行）。
  //   ★ line1/line0 同时下发，提示与锚点口径可核对（提示用 1-based，DOM 用 0-based）。
  try {
    ipcRenderer.invoke('wake-main-from-note', {
      action: 'scroll', key: uid, uid: uid, title: title, date: date,
      text: lineText,
      line: {
        line: line0, line1: lineNumber, focus: 'content',
        gpManualPrevLines: prevLines, gpManualLines: lines
      }
    }).catch(() => {});
  } catch (e) {}
  // ② 便利贴：在目录里找这笔日程对应的贴；有贴才翻页/开窗定位，没贴就主窗定位后明确告知
  const notes = (res && Array.isArray(res.notes)) ? res.notes : [];
  const order = (res && Array.isArray(res.order)) ? res.order : [];
  const sameKey = (n) => n && String(n.key || '') === uid;
  const target = (order.find(sameKey) || notes.find(sameKey) || null);
  // 🆕 清单互通：写入主进程共享手动定位点 → 两端 ▾ 都看得到、点选可回用同一行
  //   （点选走 gp-return-back → 同时定位便利贴与主窗，与主窗设定完全同款）
  const markIdx = target ? (+target.idx || 0) : 0;
  try {
    ipcRenderer.invoke('gp-return-mark', {
      type: 'sticky', key: uid, idx: markIdx,
      eventKey: uid, eventIdx: markIdx,
      occDate: date, eventTitle: title,
      title: title, date: date, line: lineNumber,   // 🆕 三项设定随快照互通，另一端表单可直接看到
      anchor: focusUnit,
      label: '便利贴「' + title + '」·「' + lineText + '」'
    }).catch(() => {});
  } catch (e) {}
  if (target) {
    const key = String(target.key || ''), idx = +target.idx || 0;
    const inOrder = order.some((n) => n && String(n.key || '') === key && (+n.idx || 0) === idx);
    // 翻页清单没这张 → toggle 会把它加进清单；分体窗没开 → toggle 会开窗。已在清单/已开则绝不能 toggle（会关掉）。
    if (!inOrder && !target.isOpen) {
      try { await ipcRenderer.invoke('toggle-sticky-note', { key: key, idx: idx }); } catch (e) {}
    }
    try { await ipcRenderer.invoke('focus-sticky-note', { key: key, idx: idx, focusUnit: focusUnit }); } catch (e) {}
  } else {
    showNoteMoveToast('该日程未设便利贴，已定位主窗');
  }
  if (panel) {
    panel.dataset.manualLocateOpen = 'false';
    panel.style.display = 'none';
  }
}
// 手动定位视窗「复制 locate 指令」：只按当前三个栏位组字并复制到剪贴簿，
//   ⛔不执行定位、⛔不写 gp-return-mark、⛔不写回档案；与主窗/便利贴的 {locate} 解析同口径。
function noteGpManualLocateDirective(panel) {
  const titleEl = panel.querySelector('.gp-return-manual-title');
  const dateEl = panel.querySelector('.gp-return-manual-date');
  const lineEl = panel.querySelector('.gp-return-manual-line');
  const title = String((titleEl && titleEl.value) || '').trim();
  const date = String((dateEl && dateEl.value) || '').trim();
  const lineNumber = Number(lineEl && lineEl.value);
  if (!title) { showNoteMoveToast('请输入便利贴名称（日程事件标题）', true); return ''; }
  // ★ 2026-12-30：VIEW 投影贴无日期，允许空日期并省去 DATE 段。
  const S = window.GpDirectiveSchema || {};
  const isViewName = !!(S.isViewScheduleName && S.isViewScheduleName(title));
  if (!isViewName && !/^\d{4}-\d{2}-\d{2}$/.test(date)) { showNoteMoveToast('日期请填 YYYY-MM-DD', true); return ''; }
  if (!Number.isInteger(lineNumber) || lineNumber < 1) { showNoteMoveToast('行号必须是大于 0 的整数', true); return ''; }
  const attrTitle = title.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return '{locate STICKY="' + attrTitle + '"' + (isViewName ? '' : ' DATE="' + date + '"') + ' LINE=' + lineNumber + '}';
}
async function noteGpManualLocateCopy(panel) {
  const directive = noteGpManualLocateDirective(panel);
  if (!directive) return;
  try {
    const result = await ipcRenderer.invoke('write-text-to-clipboard', directive);
    if (!result || result.success !== true) throw new Error((result && result.error) || '写入剪贴板失败');
    showNoteMoveToast('已复制 locate 指令：' + directive, false);
  } catch (error) {
    showNoteMoveToast('复制 locate 指令失败：' + (error && error.message ? error.message : error), true);
  }
}
function noteGpManualLocateSubmit(panel) {
  const titleEl = panel.querySelector('.gp-return-manual-title');
  const dateEl = panel.querySelector('.gp-return-manual-date');
  const lineEl = panel.querySelector('.gp-return-manual-line');
  noteLocateByFields({
    title: String((titleEl && titleEl.value) || '').trim(),
    date: String((dateEl && dateEl.value) || '').trim(),
    line: Number(lineEl && lineEl.value)
  }, { panel: panel, record: true }).catch(() => {});
}
let noteGpLastPanelState = null;   // ★ v374：异步补记历史后重绘返回清单用
function noteGpReturnShow(payload) {
  const entries = (payload && Array.isArray(payload.entries)) ? payload.entries : [];
  if (payload && payload.lastManualLocate) noteGpLastManualLocate = payload.lastManualLocate;
  // ★ 角标分别取主进程两个计数：remaining＝跳转层数、manualRemaining＝手动点数
  const remaining = Math.max(0, +((payload && payload.remaining) || 0) || 0);
  const manual = Math.max(0, +((payload && payload.manualRemaining) || 0) || 0);
  // 两容器都空：与 gp-return-hide 同口径，主按钮隐藏只留 ▾（0 角标只在「有任一定位点」时显示）
  if (!remaining && !manual) { noteGpReturnHide(); return; }
  const dock = noteGpReturnEnsureDock();
  const btn = document.getElementById('gpReturnBtn');
  btn.dataset.jumpCount = String(remaining);   // 点击守卫读它判断是否处于「只剩手动点」置灰态
  // 主按钮右上双角标：金色＝跳转层、📍＝手动点；0 也照常显示
  btn.innerHTML = '\u21A9 返回原位' +
    '<span class="gp-return-badges">' +
      '<span class="gp-return-badge gp-return-badge-jump" title="名称跳转定位点：' + remaining + ' 层">' + remaining + '</span>' +
      '<span class="gp-return-badge gp-return-badge-manual" title="手动定位点：' + manual + ' 个">\u{1F4CD}' + manual + '</span>' +
    '</span>';
  // 只剩手动点（无跳转层）：主按钮保留显示但置灰，点击无效
  if (remaining > 0) {
    btn.classList.remove('is-idle');
    btn.title = '回到点击名称引用前的位置（还有 ' + remaining + ' 层可返回）';
  } else {
    btn.classList.add('is-idle');
    btn.title = '没有按序返回的定位点；手动定位点请在 ▾ 清单中点选';
  }
  btn.style.display = 'inline-flex';
  const listBtn = document.getElementById('gpReturnListBtn');
  if (listBtn) listBtn.style.display = 'inline-flex';
  const panel = document.getElementById('gpReturnList');
  if (panel) {
    noteGpLastPanelState = { panel: panel, entries: entries, remaining: remaining };
    noteGpReturnRenderPanel(panel, entries, remaining);
  }
  dock.style.display = 'flex';
}
function noteGpReturnHide() {
  // 空栈也保留 ▾：使用者要能「随时设定返回定位点」，只隐藏主返回按钮。
  const dock = noteGpReturnEnsureDock();
  const btn = document.getElementById('gpReturnBtn');
  if (btn) btn.style.display = 'none';
  const listBtn = document.getElementById('gpReturnListBtn');
  if (listBtn) listBtn.style.display = 'inline-flex';
  const panel = document.getElementById('gpReturnList');
  if (panel) { noteGpReturnRenderPanel(panel, [], 0); panel.style.display = 'none'; }
  dock.style.display = 'flex';
}
// ＋ 加定位点成功后的 toast：项次与清单一致（跳转层数 + 手动点序号），
//   详细讯息＝来源＋便利贴标题＋定位内容＋事件内锚点（行号/区块）。
function noteGpManualMarkToastText(snap, fallbackLabel) {
  const entries = (snap && Array.isArray(snap.entries)) ? snap.entries : [];
  const marks = entries.filter((en) => en && en.manual);
  const last = marks.length ? marks[marks.length - 1] : null;
  const label = String((last && last.label) || fallbackLabel || '手动定位点').trim();
  const a = last && last.anchor;
  let where = '';
  if (a && a.kind === 'check' && Number.isFinite(+a.line)) where = '第 ' + (+a.line) + ' 行';
  else if (a && a.kind === 'block' && Number.isFinite(+a.start)) {
    where = '区块 ' + (+a.start) + '\u2013' + (+a.end || +a.start) + (a.name ? '「' + a.name + '」' : '');
  }
  const ord = Math.max(0, +((snap && snap.remaining) || 0) || 0) + marks.length;
  const msg = '\u{1F4CD} 已加定位点 ' + ord + '：' + label + (where ? '（' + where + '）' : '');
  return msg.length > 72 ? msg.slice(0, 70) + '\u2026' : msg;
}
function showNoteGpManualMarkToast(message) {
  const el = document.getElementById('noteMoveToast');
  const msg = document.getElementById('noteMoveToastMsg');
  if (!el || !msg) return;
  if (typeof hideNoteMoveToast === 'function') hideNoteMoveToast(); // 清掉搬移 toast 的计时器，互斥
  msg.textContent = message;
  el.classList.remove('reverse', 'blink2', 'error');
  el.classList.add('show');
  if (noteGpMarkToastTimer) clearTimeout(noteGpMarkToastTimer);
  noteGpMarkToastTimer = setTimeout(() => {
    el.classList.remove('show', 'reverse');
    noteGpMarkToastTimer = null;
  }, 6000);
}
function noteInitGpReturnBtn() {
  if (window.__gpReturnBound) return;
  window.__gpReturnBound = true;
  noteGpReturnEnsureDock(); // 空栈也先建好 ▾，供随时设定定位点
  noteGpReturnHide();
  if (typeof ipcRenderer.on === 'function') {
    ipcRenderer.on('gp-return-show', (e, payload) => noteGpReturnShow(payload));
    ipcRenderer.on('gp-return-hide', () => noteGpReturnHide());
  }
  // 新开的便利贴窗没收到上一条广播：主动取一次当前快照
  ipcRenderer.invoke('gp-return-state', {}).then((snap) => {
    if (snap && ((snap.remaining || 0) > 0 || (snap.manualRemaining || 0) > 0)) noteGpReturnShow(snap);
    else if (snap && snap.lastManualLocate) noteGpLastManualLocate = snap.lastManualLocate;
  }).catch(() => {});
}

// 🆕 刷新内容：接收主程式推来的最新渲染结果（arg.{html,titleHtml}），同步标题/正文/日期/标签
// 标题与正文来自主程式渲染（与列表行/主窗一致）；日期·完成态·标签直接回读 calendar.md 保持权威
// ★ v377：给 textarea 赋值时保留游标与滚动位置——编辑态收到内容刷新时，
//   ⛔直接改 value 会把游标弹回开头（用户按 Enter 后「输入点跑掉」）。
function noteSetTextareaValueKeepCaret(ta, value) {
  if (!ta || ta.value === value) return false;
  const a = ta.selectionStart;
  const b = ta.selectionEnd;
  const top = ta.scrollTop;
  ta.value = value;
  const max = ta.value.length;
  try { ta.setSelectionRange(Math.min(a, max), Math.min(b, max)); } catch (e) {}
  ta.scrollTop = top;
  return true;
}
function applyNoteContent(arg) {
  // 翻页模式：仅当刷新的是「当前页」才重绘；其余只更新缓存（翻到该页时生效）
  if (IS_FLIP && (!arg || arg.key !== KEY || +arg.idx !== IDX)) return;
  const previousNotes = (refMeta.get(KEY) || {}).notes;
  rememberRefMeta(arg);
  // ★ 2026-12-29：本地刚确认写入的权威 notes 尚未与远程收敛时，⛔不得用陈旧推送的 arg.html 覆盖正文。
  //   rememberRefMeta 虽已保护 refMeta.notes，但原实现仍把 arg.html 灌进 #body → 保存后便利贴
  //   一直显示旧指令/旧结果，必须重启清空 refMeta 才恢复；此处直接挡住未收敛的陈旧推送。
  const _localMeta = refMeta.get(arg && arg.key) || {};
  if (_localMeta.__localWrite && arg && arg.notes !== undefined && arg.notes !== null &&
      String(arg.notes) !== String(_localMeta.notes || '')) {
    return;
  }
  noteSetBodyDocRev(arg && arg.docRev);
  if (editMode) {
    const editArea = document.getElementById('editArea');
    const latestNotes = getEventNotes();
    if (editArea && typeof latestNotes === 'string' && editArea.value !== latestNotes) {
      if (!editDirty) {
        noteSetTextareaValueKeepCaret(editArea, latestNotes);
        resetDoneFold();
        applyDoneFold();
      } else if (typeof previousNotes === 'string') {
        const merged = mergeAlertUpdatesIntoDraft(editArea.value, previousNotes, latestNotes);
        if (noteSetTextareaValueKeepCaret(editArea, merged)) markEditDirty(true);
      }
    }
  }
  syncViewNoteMode();   // 🆕 VIEW 贴＝只读投影（刷新后可能从有内容变成没内容）
  const titleEl = document.getElementById('title');
  let ev0 = null;
  let titleHtml2 = null, titleText2 = '';
  if (arg && arg.titleHtml) {
    titleHtml2 = arg.titleHtml;
  } else {
    ev0 = sourceEvent(KEY);
    titleText2 = ev0 ? ev0.title : '';
  }
  // 🆕 单段落 VIEW 贴：标题 tooltip（段落名称＋条件摘要）；多段落不挂。文字包进 .tt（no-drag），只写 data-tip。
  const tip2 = (ev0 && typeof ev0.titleTip === 'string' && ev0.titleTip) ? ev0.titleTip : '';
  setStickyTitle(titleEl, titleHtml2, titleText2, tip2);
  let html = (arg && typeof arg.html === 'string') ? arg.html : '';
  // 🆕 移除 raw 原文兜底：html 缺失时直接留白，等待主进程推来的权威 HTML；
  //    便利贴内容即 checkbox，清光即空，绝不以未渲染 Markdown 源呈现（如 "- [ ] 11111"）。
  // 🆕 主程式推來的內容刷新不该把使用者當下位置沖掉（重設 innerHTML 會把 scrollTop 歸零）：
  //    先記後還，且避免「被歸零→節流存成 0」把記憶的位置洗掉
  const bodyElRef = document.getElementById('body');
  // 🆕 勾选保护窗内用勾选瞬间锁住的位置，而不是可能被归零/滞后的当前 scrollTop
  const inGuard0 = Date.now() < noteCheckScrollGuardUntil;
  const keepScroll = inGuard0
    ? noteCheckScrollTop
    : (bodyElRef ? Math.max(0, Math.round(bodyElRef.scrollTop)) : 0);
  // ★ 2026-12-18：非保护窗先把「当前真实位置」同步成权威值（被夹小时保留已存档的权威值），
  //   再走 restoreScrollPos 的两帧/180ms 补位；这样延迟重建把内容压矮时不会把画面永久拉上去。
  if (!inGuard0 && bodyElRef && keepScroll && !noteScrollClamped()) writeScrollPos(keepScroll);
  noteDiagScroll('applyNoteContent:重建前', inGuard0 ? '保护窗' : '');
  noteSetBodyHtml(html);  // 折叠态已由主进程注入 HTML，无需回填
  // 🆕 定位高亮：渲染模式下把定位詞以 <mark> 標示在標題與內容
  noteApplyHighlight();
  refreshNoteViewDisplay(); // 🆕 多段落 VIEW 便利贴：主进程推送刷新重渲染后重新套用记忆的「顺序平铺／页签方式」与 active 段落
  // 🆕 2026-12-15 分流：新增→滚到新增项目（末尾）；勾选/修改/删除→维持原位锁。
  const inGuard = Date.now() < noteCheckScrollGuardUntil;
  if (inGuard && noteScrollMode === 'toBottom') {
    noteScrollToAddBottom(bodyElRef);
  } else if (inGuard && keepScroll && bodyElRef) {
    bodyElRef.scrollTop = keepScroll;
  } else if (!inGuard) {
    if (keepScroll && bodyElRef) bodyElRef.scrollTop = keepScroll;   // 立即回写，避免重建后的空白帧
    restoreScrollPos('applyNoteContent');   // ★ 权威位置 + 高度定稿后再补一次
  }
  noteDiagScroll('applyNoteContent:重建后');
  // 🆕 保护窗内字体/图片异步替换会随后一帧撑高内容（实测 h 15387→15504），
  //    此刻若 max 小于目标，浏览器会把 scrollTop 夹小 → 画面仍偏移。
  //    等高度定稿后再补一次（复用同一目标；用户已真实输入则不再抢）。
  if (inGuard) {
    if (noteScrollMode === 'toBottom') {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!noteCheckScrollGuardUntil || noteScrollMode !== 'toBottom' || !bodyElRef) return;
        noteScrollToAddBottom(bodyElRef);
      }));
    } else if (keepScroll) {
      const locked = noteCheckScrollTop;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!noteCheckScrollGuardUntil || noteScrollMode !== 'keep' || !bodyElRef || bodyElRef.scrollTop === locked) return;
        bodyElRef.scrollTop = locked;
      }));
    }
  }
  const ev = sourceEvent(KEY);
  if (ev || arg) {
    renderMeta(Object.assign({}, ev || {}, {
      date: arg && typeof arg.date === 'string' ? arg.date : (ev && ev.date),
      done: arg && typeof arg.done === 'boolean' ? arg.done : !!(ev && ev.done),
      tags: arg && Array.isArray(arg.tags) ? arg.tags : ((ev && ev.tags) || []),
      // 🆕 显示方式随刷新即时生效（显示在今天 → meta 行改固定字样）
      spanDisplay: arg && typeof arg.spanDisplay === 'string' ? arg.spanDisplay : ((ev && ev.spanDisplay) || '')
    }));
    renderTags({ tags: arg && Array.isArray(arg.tags) ? arg.tags : ((ev && ev.tags) || []) });
  }
  // 最小化态需按新内容重测紧凑卡高度（标题/标签变化可能改变高度）
  if (document.getElementById('note').classList.contains('minimized')) {
    const ch = collapsedH() || state.minH || 90;
    if (ch > 0) ipcRenderer.invoke('sticky-note-bounds', { key: KEY, idx: IDX, width: state.w, height: ch });
  }
}
// 读取 calendar.md（便利贴窗始终持有 FILE 路径）
function readMd() { try { return fs.readFileSync(FILE, 'utf8'); } catch (e) { return ''; } }

// ===== 🆕 来源文件（INCLUDE 外部文件，如 calendar-event-draft.md）支持 =====
//   便利贴窗只持有 calendar.md 的 FILE；草稿便利贴这类「来自 INCLUDE 的行程」在本地这份文本里
//   根本不存在（主程式解析时才把外部文件合并进来）。因此这类便利贴：
//     ① 内容/元数据以主程式推来的 ref 为准（refMeta 缓存，含 notes 原文）；
//     ② 画面上显示文档名徽标，一眼认出它不是正式档的便利贴；
//     ③ 保存时把 src 一并上报，由主程式写回该来源文件（绝不写 calendar.md）。
let SRC_FILE = '';                       // 当前便利贴的来源文件名（空＝calendar.md 正式档）
const refMeta = new Map();               // key -> {notes, src, title, date, endDate, color, done, tags}
function rememberRefMeta(arg) {
  if (!arg || typeof arg.key !== 'string') return;
  const prev = refMeta.get(arg.key);
  const next = Object.assign({}, prev || {});
  // 🆕 陈旧保护：本窗刚确认写入过 notes 时（__localWrite），主程式推来的值**不得覆盖**，
  //    直到推送内容与本地一致为止（＝双方收敛，远程已收到这次写入），保护才解除。
  //
  //    ⚠️ 为什么不能只看时间：主程式的 tlCalEvents／tlIncludedEvents 可能仍是本次写入前的
  //    内存快照（例如原值是后来才重算的），于是它推回来的 notes 会持续是旧的；
  //    一旦时间窗口过期，这份旧值就灌回 refMeta，下一次「整篇覆写」便用旧底稿把
  //    已搬走／已删除的项目写回去 —— 这正是「搬到别的便利贴后，改另一项又跑出来」的现象。
  //    改成「内容收敛才解除」才能真正挡住；要强制同步请按便利贴的 🔄 刷新（会显式解除）。
  const incoming = (arg.notes !== undefined && arg.notes !== null) ? String(arg.notes) : null;
  const guard = !!(prev && prev.__localWrite && incoming !== null);
  if (guard && incoming !== String(next.notes || '')) {
    const merged = mergeAlertUpdatesIntoDraft(String(next.notes || ''), String(prev.notes || ''), incoming);
    if (merged !== String(next.notes || '')) next.notes = merged;
  }
  ['notes', 'src', 'title', 'titleTip', 'date', 'endDate', 'spanDisplay', 'color', 'tags', 'temp'].forEach((k) => {
    if (k === 'notes' && guard) return;   // 保护期内保留本地内容；上方只合并可识别的闹铃标记变更
    if (arg[k] !== undefined && arg[k] !== null) next[k] = arg[k];
  });
  if (guard) next.__localWrite = (incoming !== String(next.notes || ''));  // 收敛 → 解除保护
  else next.__localWrite = false;
  if (typeof arg.done === 'boolean') next.done = arg.done;
  refMeta.set(arg.key, next);
  if (arg.key === KEY) syncSourceFile();
}
function syncSourceFile() {
  const meta = refMeta.get(KEY) || {};
  SRC_FILE = String(meta.src || '');
  applyDocBadge();
}
// 🆕 临时便利贴标记：ref.temp 由主窗口 tlTempStickyUids 产生，随整份 sticky-note-sync 下发，
//   主进程目录（sticky-note-order 的 notes/order）原样保留该字段 → 窗内无需改主进程程式。
//   翻页清单（renderFlipPage 的 listed）与 sticky-note-refresh 会把 temp 带进 refMeta；
//   分体窗「刚开窗」那一帧只拿得到 sticky-note-html（不含 temp），故补一次目录查询。
let tempProbeId = '';
function noteFlagId(key, idx) { return String(key == null ? '' : key) + '#' + (+idx || 0); }
function isTempNote() {
  if (isViewNote()) return false;
  return !!(refMeta.get(KEY) || {}).temp;
}
function probeTempNoteFlag() {
  // 翻页模式的 flipOrder 本身就是权威目录（已带 temp），无需额外 IPC
  if (IS_FLIP) return;
  const id = noteFlagId(KEY, IDX);
  if (tempProbeId === id || isViewNote() || isTempNote()) return;
  tempProbeId = id;   // 每张只查一次；翻页换 key 会自然重查
  ipcRenderer.invoke('sticky-note-order').then((res) => {
    const notes = (res && Array.isArray(res.notes)) ? res.notes : [];
    const hit = notes.find((n) => n && n.key === KEY && (+n.idx || 0) === (+IDX || 0));
    // 以权威目录纠正：临时贴关闭／转正式贴后不会残留旧徽标
    rememberRefMeta({ key: KEY, temp: !!(hit && hit.temp) });
    if (noteFlagId(KEY, IDX) === id) applyDocBadge();
  }).catch(() => {});
}
// 文档名徽标（标题行 #docBadge，与 VIEW 徽标同一个位置）：
//   VIEW＝紫色、临时便利贴＝蓝色虚线、include 来源档＝金色虚线、主档正式贴＝不显示。
function applyDocBadge() {
  const el = document.getElementById('docBadge');
  if (!el) return;
  // 🆕 VIEW 便利贴专属紫色徽标（聚合提醒视图，没有单一来源档）
  if (isViewNote()) {
    el.textContent = '👁 VIEW 便利貼';
    el.title = 'VIEW 便利贴（聚合提醒视图）\n从所有来源档自动收集符合规则的提醒项；只读显示，没有对应的单一来源档。';
    el.classList.remove('dirty', 'is-temp');
    el.classList.add('show', 'is-view');
    return;
  }
  // 🆕 临时便利贴徽标：仅本会话、不写入 calendar.md；资料功能与正式贴完全相同
  if (isTempNote()) {
    el.textContent = '📌 临时便利贴';
    el.title = '临时便利贴（仅本会话）\n由行程「📌 临时开启为便利贴」产生，不写入 calendar.md；重开应用即消失。\n资料维护／编辑／搜索功能与正式便利贴完全相同' +
      (SRC_FILE ? '；内容来源：' + SRC_FILE : '') + '。';
    el.classList.remove('dirty', 'is-view');
    el.classList.add('show', 'is-temp');
    return;
  }
  if (SRC_FILE) {
    el.textContent = '📄 ' + SRC_FILE;
    el.title = '内容来源：' + SRC_FILE + '\n（编辑结果会写回该文件）';
    el.classList.remove('is-view', 'is-temp');
    el.classList.add('show');
  } else {
    el.textContent = '';
    el.removeAttribute('title');
    el.classList.remove('show', 'is-view', 'is-temp', 'dirty');
  }
  probeTempNoteFlag();   // 分体窗首次渲染：异步补查权威目录，回来后重绘徽标
}
// 🆕 VIEW 便利贴徽标：点一下显示该投影贴在 JSON 里设定的抓取逻辑（关键词／标记／行型态），
//   并在弹层里提供「前往维护作业」按钮跳到 view-sticky-rules.html。
function closeViewRuleModal() {
  const m = document.getElementById('viewRuleModal');
  if (m) m.classList.remove('show');
}
async function showViewRuleInfo(e) {
  if (!isViewNote()) return;            // 只有 VIEW 投影贴才弹；include 来源徽标不弹
  if (e) e.stopPropagation();           // 别让点击冒泡到 #note 的「点击唤起主程式」→ 误开 AI 智控台
  const m = document.getElementById('viewRuleModal');
  if (!m) return;
  const subEl = document.getElementById('vrSub');
  const titleEl = document.getElementById('vrTitle');
  const condEl = document.getElementById('vrCond');
  // 先弹窗并给「读取中」状态，再异步拉规则，避免界面卡白
  titleEl.textContent = '（读取中…）';
  condEl.textContent = '正在读取设定档案 view-sticky-rules.json …';
  subEl.textContent = '';
  m.classList.add('show');
  try {
    // 🆕 统一拉一次规则档案（内置提醒也优先用存盘里被自定义过的版本，没有才回退引擎默认）
    const res = await ipcRenderer.invoke('vsr-list');
    const rules = (res && Array.isArray(res.rules)) ? res.rules : [];
    let rule;
    if (KEY === VIEW_KEY) {
      // 🔔 内置提醒：优先用存盘里被自定义过的内置规则（见引擎 BUILTIN_REMIND_RULE），没有才回退默认
      const saved = rules.filter((r) => r.id === '__builtin_remind__' || r.builtin === true)[0];
      rule = saved || (window.ViewStickyRules && ViewStickyRules.builtinRules ? ViewStickyRules.builtinRules()[0] : null);
    } else {
      const ruleId = String(KEY).slice(VIEW_KEY.length + 1); // '__view__:' 之后的部分
      rule = rules.filter((r) => String(r.id) === ruleId)[0] || null;
    }
    if (!rule) {
      titleEl.textContent = '（找不到对应的规则）';
      condEl.textContent = '这张 VIEW 便利贴对应的规则不在 view-sticky-rules.json 里（可能已被删除或尚未保存）。';
      subEl.textContent = '';
      return;
    }
    const V = window.ViewStickyRules;
    const norm = (V && V.normalizeRule) ? V.normalizeRule(rule) : rule;
    titleEl.textContent = (norm.title || '(未命名)');
    const tag = norm.builtin ? '系统内置' : (norm.enabled ? '已启用' : '已关闭');
    subEl.textContent = tag + ' · 设定档案：view-sticky-rules.json';
    condEl.textContent = (V && V.ruleSummary) ? V.ruleSummary(norm) : '';
  } catch (e) {
    titleEl.textContent = '（读取失败）';
    condEl.textContent = '无法读取 view-sticky-rules.json：' + (e && e.message ? e.message : e);
    subEl.textContent = '';
  }
}
function setupViewBadge() {
  const badge = document.getElementById('docBadge');
  if (badge) badge.addEventListener('click', showViewRuleInfo);
  const m = document.getElementById('viewRuleModal');
  if (!m) return;
  const closeBtn = document.getElementById('vrClose');
  if (closeBtn) closeBtn.addEventListener('click', closeViewRuleModal);
  // 跳转维护作业：先关弹层，再开维护窗（vsr-open 跟菜单项走同一入口）
  const openBtn = document.getElementById('vrOpenRules');
  if (openBtn) openBtn.addEventListener('click', () => { closeViewRuleModal(); ipcRenderer.invoke('vsr-open'); });
  // 点遮罩（卡片外）关闭
  m.addEventListener('click', (e) => { if (e.target === m) closeViewRuleModal(); });
  // Esc 关闭
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && m.classList.contains('show')) closeViewRuleModal(); });
}
// 🆕 定位高亮：把 root 內所有文本節點的命中片段包成 <mark class="search-highlight">（只碰文本節點，不破壞標籤結構）
function noteWrapMatches(root, query) {
  if (!root || !query) return;
  const lower = query.toLowerCase();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const p = node.parentNode;
      if (!p) return NodeFilter.FILTER_REJECT;
      const tag = p.nodeName.toLowerCase();
      if (tag === 'style' || tag === 'script' || tag === 'noscript' ||
          (tag === 'mark' && p.classList.contains('search-highlight'))) return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_SKIP;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) nodes.push(n);
  for (const textNode of nodes) {
    const text = textNode.nodeValue;
    const lowerText = text.toLowerCase();
    const hits = [];
    let idx = 0;
    while ((idx = lowerText.indexOf(lower, idx)) !== -1) { hits.push([idx, idx + query.length]); idx += query.length; }
    if (!hits.length) continue;
    const parent = textNode.parentNode;
    const frag = document.createDocumentFragment();
    let cursor = 0;
    for (const h of hits) {
      if (h[0] > cursor) frag.appendChild(document.createTextNode(text.slice(cursor, h[0])));
      const mark = document.createElement('mark');
      mark.className = 'search-highlight';
      mark.textContent = text.slice(h[0], h[1]);
      frag.appendChild(mark);
      cursor = h[1];
    }
    if (cursor < text.length) frag.appendChild(document.createTextNode(text.slice(cursor)));
    parent.replaceChild(frag, textNode);
  }
}
// 摘掉 #body / #title 內所有 search-highlight 標記，還原文本（冪等）
function noteUnwrapHighlights() {
  ['body', 'title'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.querySelectorAll('mark.search-highlight').forEach((m) => {
      const p = m.parentNode;
      if (!p) return;
      p.replaceChild(document.createTextNode(m.textContent), m);
      p.normalize();
    });
  });
}
// 依當前 NOTE_HL 重打高亮（先清再打，重複呼叫也安全）
function noteApplyHighlight() {
  noteUnwrapHighlights();
  if (!NOTE_HL) { noteSearchRecollect(); return; }
  noteWrapMatches(document.getElementById('body'), NOTE_HL);
  noteWrapMatches(document.getElementById('title'), NOTE_HL);
  // 重打＝旧 <mark> 全成孤儿：清单必须由这里统一重建（六个呼叫点全是「重绘后补高亮」语义，一律不抢滚动）
  noteSearchRecollect();
}
// ══════════════ 🆕 本贴全文搜索（参考 calendar：wrapMatchesInElement → gotoMatch → focusSearchMatch） ══════════════
//   便利贴已有 ☰「📍 定位」用的同一套 mark 引擎，这里只补 calendar 有、便利贴还没有的三件事：
//   ①「看得见」的命中清单（被「只显示未完成」display:none 挡掉的行不算命中，滚过去也看不见）
//   ② 第几处计数「1/7」③ 当前命中 .current ＋ scrollIntoView 居中。
function noteSearchEls() {
  return {
    wrap: document.getElementById('noteSearchWrap'),
    input: document.getElementById('noteSearchInput'),
    count: document.getElementById('noteSearchCount')
  };
}
// 只收可见命中：getClientRects() 覆盖「祖先 display:none」的一切情形（含编辑模式整块隐藏 #body），不必点名 class
function noteSearchVisibleMarks() {
  const out = [];
  ['title', 'body'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.querySelectorAll('mark.search-highlight').forEach((m) => {
      if (m.getClientRects().length > 0) out.push(m);
    });
  });
  return out;
}
function noteSearchShowCount() {
  const { count } = noteSearchEls();
  if (!count) return;
  const len = noteSearchMatches.length;
  if (!len) { count.textContent = NOTE_HL ? '0/0' : ''; count.classList.toggle('none', !!NOTE_HL); return; }
  count.textContent = (noteSearchIdx + 1) + '/' + len;
  count.classList.remove('none');
}
// 「定位到第 i 处」的唯一落点（calendar focusSearchMatch 同口径）：摘 .current → 强制重排 → 加 .current → 滚到中央。
// doScroll=false 用于「重绘后重建」：只恢复在哪一处，不抢刚落好的滚动位置。
function noteSearchGoto(i, doScroll) {
  const len = noteSearchMatches.length;
  if (!len) { noteSearchIdx = -1; noteSearchShowCount(); return; }
  noteSearchIdx = ((i % len) + len) % len;
  for (const m of noteSearchMatches) m.classList.remove('current');
  const cur = noteSearchMatches[noteSearchIdx];
  if (!cur) return;
  // 同一帧 remove→add 不会重播 CSS 动画：先读一次布局强制重排，让每次 Enter（含停在同一处）都再闪一次
  void cur.offsetWidth;
  cur.classList.add('current');
  if (doScroll !== false) cur.scrollIntoView({ behavior: 'smooth', block: 'center' });
  noteSearchShowCount();
}
// 由 noteApplyHighlight 收尾调用：按当前 NOTE_HL 重建清单。词没变（刷新／翻页／编辑回写后重打）→ 留住第几处；
// 词变了（新输入）→ 归 0。两种都只补 .current、不滚动，避免抢掉重绘刚落好的位置。
function noteSearchRecollect() {
  noteSearchMatches = NOTE_HL ? noteSearchVisibleMarks() : [];
  if (noteSearchHlQuery !== NOTE_HL) { noteSearchIdx = 0; noteSearchHlQuery = NOTE_HL; }
  if (!noteSearchMatches.length) { noteSearchIdx = -1; noteSearchShowCount(); return; }
  if (noteSearchIdx < 0 || noteSearchIdx >= noteSearchMatches.length) noteSearchIdx = 0;
  noteSearchGoto(noteSearchIdx, false);
}
// 输入即时搜：把词写进唯一状态 NOTE_HL（☰「📍 定位」那颗读同一个值）→ 重打高亮 → 滚到第一处
function noteSearchRun(rawQuery) {
  NOTE_HL = String(rawQuery == null ? noteSearchQuery() : rawQuery).trim().toLowerCase();
  noteApplyHighlight();
  if (noteSearchMatches.length) noteSearchGoto(0, true);
}
function noteSearchQuery() {
  const { input } = noteSearchEls();
  return (((input && input.value) || '').trim().toLowerCase());
}
// Enter／Shift+Enter 的唯一入口（calendar searchMove 同口径）
function noteSearchMove(step) {
  if (!noteSearchMatches.length) { if (NOTE_HL) noteSearchRun(); return; }
  noteSearchGoto(noteSearchIdx + step, true);
}
// Esc：清空这一颗（词归空 → noteApplyHighlight 顺手摘掉所有 mark）
function noteSearchClear() {
  const { input } = noteSearchEls();
  if (input) input.value = '';
  noteSearchRun('');
}
// 开 ☰ 菜单＝清空搜索（既有语义：菜单那颗原本就会清掉自己的框）→ 贴面这颗同步清，别让「框里有字、画面无高亮」打架
function noteSearchResetBox() {
  const { input } = noteSearchEls();
  if (input) input.value = '';
}
// ☰ 菜单里改了词 → 反映到贴面这颗（同一份词、同一个开关，不造第二套状态），让关菜单后 Enter 能直接接力导航。
//   镜像的是 NOTE_HL（有效词）而不是菜单框里的原文：☰ 的「📍 定位」关掉时 NOTE_HL 是空，
//   贴面这颗就该跟着空——否则「框里有字、画面无高亮」两颗互相打脸。
function noteSearchMirrorFromMenu() {
  const { input } = noteSearchEls();
  if (input) input.value = NOTE_HL || '';
}
// 编辑模式＝正文换成 textarea，mark 无处可放 → 这一颗置灰（用户拍板，不自动退出编辑）
function noteSearchSetEnabled(enabled) {
  const { wrap, input } = noteSearchEls();
  if (input) input.disabled = !enabled;
  if (wrap) wrap.classList.toggle('disabled', !enabled);
}
// 当前事件对象：优先本地解析（calendar.md 正式档）；本地没有则用主程式推来的 ref
//   ⚠️ 回退到 ref 的两种情形（其余一律当作「找不到」，宁可提示也不显示幽灵内容）：
//      ① 外部 include 来源（meta.src 非空）：本地解析本来就读不到它。
//      ② VIEW 投影贴「🔔 提醒」：key 是保留字、不在 calendar.md 里，但资料是主程式即时算好推来的，
//         照 ref 显示才对；这一张全程只读，没有「用旧 ref 把内容写回」的风险。
//      正式档的事件若被删掉，src 是空 → 继续用旧 ref 会一直显示幽灵内容，所以照旧提示「找不到该便利贴」。
function sourceEvent(key) {
  const local = parseEvents(readMd()).find((x) => x.key === key);
  if (local) return local;
  const meta = refMeta.get(key);
  if (!meta || (!meta.src && !isViewKey(key))) return null;
  return {
    title: meta.title || '', date: meta.date || '', endDate: meta.endDate || '',
    spanDisplay: meta.spanDisplay || '',
    color: meta.color || '#FFCC00', tags: Array.isArray(meta.tags) ? meta.tags : [],
    notes: meta.notes || '', done: !!meta.done, uid: key, key,
    titleTip: meta.titleTip || ''
  };
}
// 监听主程式推来的刷新（自动同步）
ipcRenderer.on('sticky-note-refresh', (e, arg) => applyNoteContent(arg));
// 🆕 主窗「跳转到便利贴」顺带要滚动定位+闪烁的小事件(群)（分体模式专用；翻页模式走 show-page payload）。
//   正文已渲染就立即消费；否则先存 pending，等 init/renderFlipPage 渲染完再消费（避免早到丢请求）。
ipcRenderer.on('sticky-note-focus-unit', (e, payload) => {
  if (!payload) return;
  pendingFocusUnit = payload.unit || payload;
  if (pendingFocusUnit) notifyCancel();   // 🆕 跳转优先：结束提醒贴展示阶段
  // ★ 2026-11-28：翻页模式下 focusUnit 的权威下发是 sticky-note-show-page 的 payload，
  //   由 renderFlipPage 末尾消费；这里若当场 consume，会在「还没翻过去」的旧页找目标 →
  //   找不到/闪错，等真正翻到目标页时 pending 已被清空 → 只翻页不定位（第二次点击随机失效）。
  //   ⛔翻页模式只存 pending、不立即消费，等翻页渲染完成再统一处理。
  if (noteRendered && !flipTotal) consumePendingFocusUnit();
});
// 🆕 2026-11-20：calendar 关闭时，主进程不唤起主窗，改把 {NAME=X} 回送本窗做本地定位。
ipcRenderer.on('gp-local-name-jump', (e, payload) => { noteLocalNameJump(payload); });
// 🆕 2026-11-22：calendar 关闭时 TERM 花刮号胶囊本地定位（按 data-gp-term 找围栏）
ipcRenderer.on('gp-local-term-jump', (e, payload) => {
  noteLocalNameJump({ termName: (payload && payload.name) || '' });
});
// 📥 主进程载入可携设定后：重读自身状态并立即套用（只读不写回，避免覆盖刚导入的值）
ipcRenderer.on('sticky-note-apply-state', async (e, payload) => {
  // 🆕 通知阶段 / 跳转定位中：别让新开主窗的 apply-state 把页翻回「上次记忆页」
  if (notifyActive || noteFocusBusy()) return;
  if (IS_FLIP) {
    if (!flipTotal) { clearFlipPage(); return; }
    // 汇入档带了上次页次 → 跳到那一页再重绘（否则重绘会把当前页写回 lastId／lastIdx）
    const lastId = (payload && typeof payload.lastId === 'string') ? payload.lastId : '';
    const lastIdx = (payload && Number.isFinite(+payload.lastIdx)) ? +payload.lastIdx : 0;
    const target = lastId ? flipStartIndex('', lastIdx, lastId) : flipIndex;
    await renderFlipPage(target);
    return;
  }
  let inst = {};
  try { inst = (await ipcRenderer.invoke('sticky-note-get', { key: KEY, idx: IDX })) || {}; } catch (e) {}
  state.color = inst.color || STICKY_DEF_BG;
  state.opacity = (typeof inst.opacity === 'number') ? inst.opacity : 100;
  state.fontScale = (typeof inst.fontScale === 'number') ? inst.fontScale : 1;
  state.fontColor = (typeof inst.fontColor === 'string' && inst.fontColor) ? inst.fontColor : STICKY_DEF_FG;
  state.fontWeight = (typeof inst.fontWeight === 'number') ? inst.fontWeight : 400;
  state.undoneChecksOnly = !!inst.undoneChecksOnly;
  state.sortMode = (inst.sortMode === 'asc' || inst.sortMode === 'desc') ? inst.sortMode : 'orig';
  syncUndoneChecksFilter();
  applyViewSort();   // 🆕 汇入可携设定后立刻按新 sortMode 重排（DOM 未重绘，无需重新 capture）
  const vsSel = document.getElementById('miViewSort');
  if (vsSel) vsSel.value = state.sortMode;
  // 汇入设定时若正在编辑：折叠状态跟随新设定（勾选＝折叠／未勾选＝还原全文）
  if (editMode) {
    if (state.undoneChecksOnly) applyDoneFold();
    else expandDoneFold();
  }
  applyColor();
  applyContentFont();
  syncTextAppearance();
  const op = document.getElementById('opacity');
  if (op) {
    op.value = String(state.opacity);
    document.getElementById('opacityVal').textContent = state.opacity + '%';
  }
  updateZoomInd();
});

function parseHexRgb(hex) {
  let value = String(hex || '').replace('#', '');
  if (value.length === 3) value = value.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return [255, 243, 176];
  return [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16));
}
function blendRgb(a, b, amount) {
  return a.map((value, index) => Math.round(value * (1 - amount) + b[index] * amount));
}
function rgbCss(rgb) { return 'rgb(' + rgb.join(', ') + ')'; }
function relativeLuminance(rgb) {
  const channels = rgb.map((value) => {
    const s = value / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function contrastRatio(a, b) {
  const l1 = relativeLuminance(a), l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function updateMenuTheme() {
  const menu = document.getElementById('menu');
  const note = document.getElementById('note');
  if (!menu && !note) return;
  const cardBg = parseHexRgb(state.color);
  const text = parseHexRgb(state.fontColor || STICKY_DEF_FG);
  const darkSurface = [32, 35, 42], lightSurface = [246, 245, 239];
  const surfaceTarget = contrastRatio(text, darkSurface) >= contrastRatio(text, lightSurface)
    ? darkSurface : lightSurface;
  let low = 0.14, high = 1;
  if (contrastRatio(text, blendRgb(cardBg, surfaceTarget, low)) < 4.5) {
    for (let i = 0; i < 12; i += 1) {
      const mid = (low + high) / 2;
      if (contrastRatio(text, blendRgb(cardBg, surfaceTarget, mid)) >= 4.5) high = mid;
      else low = mid;
    }
    low = high;
  }
  const surface = blendRgb(cardBg, surfaceTarget, low);
  const surfaceCss = rgbCss(surface);
  // --menu-bg 同时挂到 #note（#menu 的祖先）：术语胶囊（位于 #body 内）与刷新反馈浮层才能继承到
  // 这套与便利贴底色协调、且与字色保证 ≥4.5 对比的配色（原本只设在 #menu，胶囊取不到）。
  if (note) note.style.setProperty('--menu-bg', surfaceCss);
  if (menu) {
    menu.style.setProperty('--menu-bg', surfaceCss);
    menu.style.setProperty('--menu-muted', rgbCss(blendRgb(text, surface, 0.2)));
    menu.style.setProperty('--menu-divider', rgbCss(blendRgb(text, surface, 0.72)));
    menu.style.setProperty('--menu-status-open', relativeLuminance(surface) < 0.25 ? '#4ade80' : '#15803d');
  }
}

function applyColor() {
  const hex = tint(state.color, state.opacity);
  document.getElementById('note').style.background = hex;
  // 🆕 紙張實色（不隨透明度變淡）：供搜尋高標做 reverse（字=紙色、底=字色）時取用，保證對比與可讀
  document.getElementById('note').style.setProperty('--note-bg', tint(state.color, 100));
  document.getElementById('bar').style.background = state.color;
  // ＋☐ 浮层盒与便利贴同背景色（取实色 tint(…,100)，不随透明度变淡，保证浮层可读）；文字色经 --note-fg 继承
  const acBox = document.getElementById('addCheckBox');
  if (acBox) acBox.style.background = tint(state.color, 100);
  // 📧 发邮件浮层盒同理（与 ＋☐ 浮层共用 addcheck-box 样式）
  const emailBox = document.getElementById('emailBox');
  if (emailBox) emailBox.style.background = tint(state.color, 100);
  // 🆕 新建便利贴 / 建立 calendar 档案 浮层盒：同样取便利贴实色背景，避免白底 + --note-fg 在深色便利贴上「白字白底」看不清
  const newNoteBox = document.getElementById('newNoteBox');
  if (newNoteBox) newNoteBox.style.background = tint(state.color, 100);
  const newCalBox = document.getElementById('newCalBox');
  if (newCalBox) newCalBox.style.background = tint(state.color, 100);
  // 🆕 找出相同项目结果窗：同样取便利贴实色背景，避免白底+--note-fg 在深色便利贴上看不清（金色外框由 .addcheck-box 提供）
  const findSameBox = document.getElementById('findSameBox');
  if (findSameBox) findSameBox.style.background = tint(state.color, 100);
  // 🆕 自动标示术语确认浮层盒：同样取便利贴实色背景，与所在便利贴色调一致（否则在深色便利贴上白底+--note-fg 看不清）
  const autoTermBox = document.getElementById('autoTermBox');
  if (autoTermBox) autoTermBox.style.background = tint(state.color, 100);
  // 🆕 小事件群「设定围栏颜色」浮层盒：同样取便利贴实色背景 + --note-fg 字色，整张弹窗跟随该便利贴配色
  const gpColorBox = document.getElementById('gpColorBox');
  if (gpColorBox) gpColorBox.style.background = tint(state.color, 100);
  // 🆕 三下 Shift 标示浮层盒：同样取便利贴实色背景，深色便利贴上才不会「浅字白底」
  const noteMarkerBox = document.getElementById('noteMarkerBox');
  if (noteMarkerBox) noteMarkerBox.style.background = tint(state.color, 100);
  updateMenuTheme();
  syncCustomSwatchActive();
  applyMeteor();   // 🆕 改色/透明度/字号都会重跑 applyColor，这里顺带把外框流星状态套用到 #note
}
function syncUndoneChecksFilter() {
  const body = document.getElementById('body');
  const button = document.getElementById('miUndoneChecks');
  if (body) body.classList.toggle('only-undone-checks', !!state.undoneChecksOnly);
  if (button) {
    button.textContent = '只显示未完成 checkbox：' + (state.undoneChecksOnly ? '开' : '关');
    button.setAttribute('aria-pressed', state.undoneChecksOnly ? 'true' : 'false');
  }
  // meta 行的「☐/☑」快捷按钮与菜单项共用同一状态；renderMeta 与这里的调用顺序不定，故重绘成同一份标记
  const chip = document.querySelector('#meta .note-undone-filter');
  if (chip) chip.outerHTML = undoneFilterChipHtml();
  // 🆕 gp 区块完成状态计算：「只看未完成」开启时，按 md-unit 内 checkbox 的完成情况打 class，
  //   让 CSS 决定整块隐藏还是保留。关闭时清理掉这些 class。
  applyGpUnitDoneState(body, !!state.undoneChecksOnly);
}
// 🆕 遍历 body 内所有 .md-unit，根据其内部 checkbox 完成情况打状态 class。
//   - .gp-all-done     ＝ 区块内有 checkbox 且全部完成 → 整块隐藏
//   - .gp-no-checkbox  ＝ 区块内没有 checkbox → 整块隐藏（无完成追踪意义）
//   - .gp-has-undone   ＝ 区块内有 checkbox 且至少一个未完成 → 整块保留（含说明行）
//   注意：:scope 只选直接子级的 .ev-md-check，不会误伤嵌套结构。
function applyGpUnitDoneState(body, enable) {
  if (!body) return;
  body.querySelectorAll('.md-unit').forEach((mu) => {
    mu.classList.remove('gp-all-done', 'gp-no-checkbox', 'gp-has-undone');
  });
  if (!enable) return;
  body.querySelectorAll('.md-unit').forEach((mu) => {
    const checks = mu.querySelectorAll(':scope .ev-md-check');
    if (!checks.length) {
      mu.classList.add('gp-no-checkbox');
      return;
    }
    const allDone = Array.from(checks).every((c) => c.classList.contains('done'));
    mu.classList.add(allDone ? 'gp-all-done' : 'gp-has-undone');
  });
}
function toggleUndoneChecksFilter() {
  state.undoneChecksOnly = !state.undoneChecksOnly;
  syncUndoneChecksFilter();
  // 折叠与「只看未完成 checkbox」联动：勾选才折叠，取消勾选立即还原全文
  if (editMode) {
    if (state.undoneChecksOnly) applyDoneFold();
    else expandDoneFold();
  }
  persist();
}
function persist() {
  if (IS_FLIP) {
    // 几何（位置/尺寸/最小化）写翻页窗专用 id；颜色/透明度/字号按当前显示的便利贴自身状态写
    const g = geomId();
    ipcRenderer.invoke('sticky-note-set', { key: g.key, idx: g.idx, patch: { w: state.w, h: state.h, minimized: state.minimized, minH: state.minH } });
    ipcRenderer.invoke('sticky-note-set', { key: KEY, idx: IDX, patch: { color: state.color, opacity: state.opacity, fontScale: state.fontScale, fontColor: state.fontColor, fontWeight: state.fontWeight, undoneChecksOnly: state.undoneChecksOnly, sortMode: state.sortMode, scrollPos: state.scrollPos, meteor: state.meteor } });
    return;
  }
  ipcRenderer.invoke('sticky-note-set', { key: KEY, idx: IDX, patch: { w: state.w, h: state.h, color: state.color, opacity: state.opacity, minimized: state.minimized, minH: state.minH, fontScale: state.fontScale, fontColor: state.fontColor, fontWeight: state.fontWeight, undoneChecksOnly: state.undoneChecksOnly, sortMode: state.sortMode, scrollPos: state.scrollPos, meteor: state.meteor } });
}

// 依字体色亮度取反色：浅色文字 → 给标签一个深底；深色文字 → 给浅底（保证标签始终可读）
function contrastTagBg(hex) {
  let h = String(hex || '').replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  if (h.length !== 6) return 'rgba(0,0,0,.06)';
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;   // 感知亮度
  return lum > 0.6 ? 'rgba(0,0,0,.18)' : 'rgba(255,255,255,.28)';
}

// 内容字号/颜色/字重：以 12px 为基准按 fontScale 等比例缩放（heading 等均用 em，随基准同步放大/缩小）
// 字体颜色同时驱动 标题/日期/标签（CSS 变量 --note-fg），标签底色自动反差（--tag-bg）
function applyContentFont() {
  const fg = state.fontColor || STICKY_DEF_FG;
  const note = document.getElementById('note');
  if (note) {
    note.style.setProperty('--note-fg', fg);
    note.style.setProperty('--tag-bg', contrastTagBg(fg));
  }
  updateMenuTheme();
  const fontSize = (12 * (state.fontScale || 1)).toFixed(2) + 'px';
  const body = document.getElementById('body');
  if (body) {
    body.style.fontSize = fontSize;
    body.style.color = fg;
    body.style.fontWeight = state.fontWeight || 400;
  }
  const editArea = document.getElementById('editArea');
  if (editArea) editArea.style.fontSize = fontSize;
  // 🆕 加入/编辑子事件编辑框（.addcheck-box textarea）字号与便利贴正文一致（打开时即同步，缩放时实时跟随）
  const addCheckInput = document.getElementById('addCheckInput');
  if (addCheckInput) addCheckInput.style.fontSize = fontSize;
}
// 🆕 外框流星 v2.1：JS 低頻驅動（15fps），避開 transparent 視窗上 CSS animation 每幀整窗合成的開銷。
//    没有 active CSS animation → 合成器只在 transform 真正變化的那一刻提交帧；關閉時清 timer → 零提交。
const METEOR_FPS = 15;
let meteorTimer = null;
const meteorBeams = () => {
  const note = document.getElementById('note');
  return note ? [...note.querySelectorAll('.meteor-fx .meteor-beam')] : [];
};
// 流星绕四边：一顆光條依 phase∈[0,1) 的局面，只在自己所屬 25% 時段扫过，其餘藏在框外。
// top: phase 0→.25 左到右；right: .25→.5 上到下；bottom: .5→.75 右到左；left: .75→1 下到上。
function meteorStep() {
  const note = document.getElementById('note');
  const m = state.meteor || {};
  if (!note || !m.on) return;
  const beams = meteorBeams();
  if (beams.length < 4) return;
  const w = note.clientWidth || 360, h = note.clientHeight || 360;
  const beam = Math.min(320, Math.max(32, Math.round((m.flame || 160) * 0.6)));
  const speed = Math.max(0.5, m.speed || 12);           // 秒/圈
  const phase = (performance.now() / (speed * 1000)) % 1;
  const span = (p) => (p <= 0 ? 0 : (p >= 1 ? 1 : p));   // 0..1 線性裁剪
  const seg = 0.25;
  // 每條邊：活躍時从 -beam 扫到 边长；其餘停在框外（端点 0→-beam, 1→边长 皆在框外）。
  const top = span(phase / seg);
  const right = span((phase - seg) / seg);
  const bottom = span((phase - 2 * seg) / seg);
  const left = span((phase - 3 * seg) / seg);
  beams[0].style.transform = 'translateX(' + (-beam + (w + beam) * top).toFixed(1) + 'px)';
  beams[1].style.transform = 'translateY(' + (-beam + (h + beam) * right).toFixed(1) + 'px)';
  beams[2].style.transform = 'translateX(' + (w - (w + beam) * bottom).toFixed(1) + 'px)';
  beams[3].style.transform = 'translateY(' + (h - (h + beam) * left).toFixed(1) + 'px)';
}
function meteorStart() {
  if (meteorTimer) return;
  meteorStep();
  meteorTimer = setInterval(meteorStep, Math.round(1000 / METEOR_FPS));
}
function meteorStop() {
  if (!meteorTimer) return;
  clearInterval(meteorTimer);
  meteorTimer = null;
}
// 把 state.meteor 套用到 #note（開關 → .meteor-on＋形狀 class；參數走 CSS 變數；驱动 → setInterval）
function applyMeteor() {
  const note = document.getElementById('note');
  if (!note) return;
  const m = state.meteor || { on: false };
  note.classList.toggle('meteor-on', !!m.on);
  note.classList.toggle('meteor-rainbow', !!(m.on && m.rainbow));
  note.classList.remove('meteor-shape-comet', 'meteor-shape-sharp', 'meteor-shape-band', 'meteor-shape-twin');
  if (!m.on) { meteorStop(); return; }
  note.classList.add('meteor-shape-' + (m.shape || 'comet'));
  const color = (m.follow && state.fontColor) ? state.fontColor : (m.color || '#ffae00');
  note.style.setProperty('--m-color', color);
  const beam = Math.min(320, Math.max(32, Math.round((m.flame || 160) * 0.6)));
  note.style.setProperty('--m-beam', beam + 'px');
  note.style.setProperty('--m-thick', Math.min(6, Math.max(2, (m.size || 12) / 20)) + 'px');
  meteorStart();
}
// 把 state.meteor 反映到菜单控制项（翻页切页 / 开菜单都重跑）
function syncMeteorControls() {
  const m = state.meteor || { on: false, speed: 12, size: 12, shape: 'comet', color: '#ffae00', follow: false, flame: 160 };
  const tgl = document.getElementById('miMeteorToggle');
  if (tgl) { tgl.textContent = '外框流星：' + (m.on ? '开' : '关'); tgl.setAttribute('aria-pressed', m.on ? 'true' : 'false'); }
  const sp = document.getElementById('mMeteorSpeed');
  if (sp) sp.value = String(m.speed);
  const spv = document.getElementById('mMeteorSpeedVal');
  if (spv) spv.textContent = '每圈 ' + m.speed + ' 秒';
  const sz = document.getElementById('mMeteorSize');
  if (sz) sz.value = String(m.size);
  const szv = document.getElementById('mMeteorSizeVal');
  if (szv) szv.textContent = m.size + '°';
  const sh = document.getElementById('mMeteorShape');
  if (sh) sh.querySelectorAll('button[data-shape]').forEach(b => b.classList.toggle('active', (b.getAttribute('data-shape') || 'comet') === (m.shape || 'comet')));
  const col = document.getElementById('mMeteorColor');
  if (col) col.value = /^#[0-9a-fA-F]{6}$/.test(m.color || '') ? m.color : '#ffae00';
  const fol = document.getElementById('mMeteorFollow');
  if (fol) fol.checked = !!m.follow;
  const rb = document.getElementById('mMeteorRainbow');
  if (rb) rb.checked = !!m.rainbow;
  const fl = document.getElementById('mMeteorFlame');
  if (fl) fl.value = String(m.flame);
  const flv = document.getElementById('mMeteorFlameVal');
  if (flv) flv.textContent = m.flame + 'px';
  [sp, sz, sh, col, fol, fl].forEach(el => { if (el) el.disabled = !m.on; });   // 关闭时停用细项
}
function setMeteor(patch) {
  if (!state.meteor || typeof state.meteor !== 'object') state.meteor = normalizeMeteor(null);
  Object.assign(state.meteor, patch);
  applyMeteor();
  syncMeteorControls();
  persist();
}
function toggleMeteor() {
  setMeteor({ on: !(state.meteor && state.meteor.on) });
}
// 🆕 視窗/便利貼尺寸變化時重算旋轉盤邊長（拖右下把手或 OS 縮放都會觸發 resize）
window.addEventListener('resize', applyMeteor);
// 🆕 卷动位置记忆（统一行为，无开关参数）：每张便利贴记住「上次离开前」的卷动位置，
//    下次开窗（分体）或翻回来（翻页）即还原。body 是唯一卷动容器。
//    · 卷动中节流写回（400ms）；· 翻页换张／关窗前 flush（此刻 KEY/IDX 仍是离开的那一张）。
let scrollSaveTimer = null;

// 🆕 勾选后画面不跳（2026-12-14）：勾选 checkbox 会整篇写回 → 主窗 refresh → 便利贴重绘 body，
//    innerHTML 重建会把 scrollTop 归零；虽然 applyNoteContent / renderFlipPage 各有 keepScroll / restoreScrollPos
//    还原，但两条路径的旧存档值可能滞后一拍 → 画面往上跳、刚勾的那行被挤出可视区。
//    这里在「勾选瞬间」锁住当前真实卷动位置，保护窗内所有重绘恢复一律用这把锁；
//    用户自己卷动（scheduleScrollSave 察觉位置变化）立即解锁，不干扰正常卷动记忆。
//    与 noteLocateFlashUntil / noteFocusBusy 同类保护窗写法，口径一致。
const NOTE_CHECK_SCROLL_GUARD_MS = 8000;
let noteCheckScrollTop = 0;
let noteCheckScrollGuardUntil = 0;
// 🆕 2026-12-15：写回后画面目标。
//   'keep'＝维持原位（勾选/修改/删除/搬移都走这条，已验证不偏移）；
//   'toBottom'＝滚到新增项目（新增内容一律追加在 notes 末尾，滚到底即让新增项目完整落在可视区底部）。
let noteScrollMode = 'keep';
let noteAddScrollPending = false;   // confirmAddCheck 新增分支置位；commitStickyNoteContent 一次性消费
// ★ 2026-12-18：延迟重建把 scrollTop 夹小 → 修复 + 临时诊断
//   noteScrollUserGen：用户真实输入代数（wheel/touchmove/pointerdown）；程序性补位跨代即放弃，绝不覆盖用户滚动。
let noteScrollUserGen = 0;
//   ★ 2026-12-27：用户主动卷动后解除「夹小保护」。
//     重建/还原位置时置 false（此刻 scrollTop 可能是浏览器夹小的，禁止把夹小值写回正确存档）；
//     用户一旦 wheel/touchmove/pointerdown 就置 true，此后以用户卷到的新位置为准，
//     否则旧存档大于当前 max 时会把用户每一次滚动都拦掉，离开再翻回来又跳回旧位置。
let noteUserScrollSinceRender = false;
//   「夹小」判据：存档位置还在，但当前内容高度撑不到 → scrollTop 一定是浏览器夹过的，不能写回存档。
function noteScrollClamped() {
  if (noteUserScrollSinceRender) return false;
  const body = document.getElementById('body');
  if (!body || typeof state.scrollPos !== 'number') return false;
  const max = Math.max(0, body.scrollHeight - body.clientHeight);
  return state.scrollPos > max + 2;
}
//   临时诊断日志（确认后可删）：只打印滚动值/高度/来源，不改行为。
function noteDiagScroll(tag, extra) {
  const body = document.getElementById('body');
  if (!body || typeof console === 'undefined' || !console.log) return;
  const max = Math.max(0, body.scrollHeight - body.clientHeight);
  console.log('[便利贴][滚动诊断]', tag,
    'scrollTop=' + Math.max(0, Math.round(body.scrollTop)),
    '存档=' + (typeof state.scrollPos === 'number' ? Math.round(state.scrollPos) : 'n/a'),
    'max=' + Math.round(max),
    extra === undefined ? '' : extra);
}
function noteScrollToAddBottom(body) {
  if (!body) return;
  body.scrollTop = Math.max(0, body.scrollHeight - body.clientHeight);
}

function currentScrollTop() {
  const body = document.getElementById('body');
  return body ? Math.max(0, Math.round(body.scrollTop)) : 0;
}
// 🆕 便利贴当前画面最上方那一行的内容锚点（0-based，和 calendar 共用 tlRenderNotes 的行号）。
//   菜单「滚动」把它带给 calendar → 直接滚到这一行，而不是整张事件卡的中间。
function noteFirstVisibleLine() {
  const body = document.getElementById('body');
  if (!body) return null;
  const bodyTop = body.getBoundingClientRect().top;
  const cands = Array.prototype.slice.call(
    body.querySelectorAll('.ev-cb[data-line], .ev-md-edit[data-line], .md-unit[data-start][data-end]')
  );
  let best = null, bestD = Infinity;
  cands.forEach((el) => {
    const r = el.getBoundingClientRect();
    const d = r.top - bodyTop;
    if (d <= -Math.max(1, r.height)) return;   // 完全滚出上方
    if (d < bestD) { bestD = d; best = el; }
  });
  if (!best) return null;
  const l = best.getAttribute('data-line');
  if (l !== null && Number.isFinite(+l)) return { line: +l };
  const s = +best.getAttribute('data-start');
  const e = +best.getAttribute('data-end');
  return (Number.isFinite(s) && Number.isFinite(e)) ? { start: s, end: e } : null;
}
// ★ 2026-11-21：手动点的「定位内容」与「锚点」必须来自同一个 DOM 元素。
//   旧版 label 走 noteFirstVisibleText（视觉首行），anchor 走 noteFirstVisibleLine（行号锚点），
//   两者可能选到不同元素 → 使用者看到清单内容 A，却滚到/闪到 B。
const NOTE_CONTENT_SEL = '.ev-md-check-text, p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, td, th';
function noteUnitTextOf(el, contentSel) {
  let raw = '';
  if (el.matches && el.matches('.md-unit')) {
    let first = null;
    const inner = Array.prototype.slice.call(el.querySelectorAll(contentSel));
    for (let i = 0; i < inner.length; i++) {
      if (inner[i].closest && inner[i].closest('.gp-badges')) continue;
      first = inner[i]; break;
    }
    if (first) raw = first.textContent || '';
    else {
      const c = el.cloneNode(true);
      c.querySelectorAll('.gp-badges, .md-unit-edit, .ev-md-edit, button, svg').forEach((b) => b.remove());
      raw = c.textContent || '';
    }
  } else {
    raw = el.textContent || '';
  }
  raw = (typeof notePlainText === 'function') ? notePlainText(raw) : raw;
  raw = String(raw).replace(/^\s*\[[ xX✓✔]?\]\s*/, '').trim();
  return noteClipText(raw, 20);
}
// 同一个视觉首行元素 → 规范化成 noteFindUnitElement 能消费的锚点
function noteUnitAnchorOf(el) {
  const check = el.closest ? el.closest('.ev-md-check') : null;
  if (check) {
    const cb = check.querySelector('.ev-cb[data-line], .ev-md-edit[data-line]');
    if (cb && Number.isFinite(+cb.getAttribute('data-line'))) return { kind: 'check', line: +cb.getAttribute('data-line') };
  }
  const unit = (el.matches && el.matches('.md-unit')) ? el : (el.closest ? el.closest('.md-unit') : null);
  if (unit) {
    const ed = unit.querySelector('.md-unit-edit[data-start][data-end]');
    if (ed) {
      const s = +ed.getAttribute('data-start'), e = +ed.getAttribute('data-end');
      if (Number.isFinite(s) && Number.isFinite(e)) {
        let name = unit.getAttribute('data-gp-name') || '';
        if (!name) {
          const badge = unit.querySelector('.gp-badge-name');
          if (badge) name = String(badge.textContent || '').replace(/^🏷️\s*/, '').trim();
        }
        return { kind: 'block', start: s, end: e, name: name };
      }
    }
  }
  return null;
}
// 视觉最上方的正文元素（label 与 anchor 共用的唯一取数入口）
function noteFirstVisibleEl() {
  const body = document.getElementById('body');
  if (!body || typeof body.querySelectorAll !== 'function') return null;
  const r0 = body.getBoundingClientRect ? body.getBoundingClientRect() : null;
  if (!r0) return null;
  const bodyTop = r0.top;
  let lineH = 24;
  try {
    const v = (typeof window !== 'undefined' && window.getComputedStyle) ? window : document.defaultView;
    const cs = v && v.getComputedStyle ? v.getComputedStyle(body) : null;
    const lh = cs && parseFloat(cs.lineHeight);
    if (Number.isFinite(lh) && lh > 6) lineH = lh;
  } catch (e) { /* 取不到行高就用回退值 */ }
  const cands = Array.prototype.slice.call(body.querySelectorAll('.md-unit, ' + NOTE_CONTENT_SEL));
  let best = null, bestD = Infinity;
  cands.forEach((el) => {
    if (el.closest && el.closest('.gp-badges')) return;
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if (!r || !r.height || !r.width) return;
    const d = r.top - bodyTop;
    if (r.bottom <= bodyTop + 1) return;
    if (d <= -lineH) return;
    if (d < bestD) { bestD = d; best = el; }
  });
  return best;
}
function noteFirstVisibleContent() {
  const best = noteFirstVisibleEl();
  if (!best) return null;
  const anchor = noteUnitAnchorOf(best);
  if (!anchor) return null;
  const text = noteUnitTextOf(best, NOTE_CONTENT_SEL);
  // focus:'content' → 还原时滚到「这一行正文」而不是围栏 NAME 标题；text 用于跨端按文字精确找回同一行
  anchor.text = text;
  anchor.focus = 'content';
  return { el: best, text, anchor };
}
// 手动点相对锚点：优先与定位内容同源；测试桩/异常时退回旧行号口径
function noteFirstVisibleUnit() {
  const c = noteFirstVisibleContent();
  if (c) return c.anchor;
  const ref = (typeof noteFirstVisibleLine === 'function') ? noteFirstVisibleLine() : null;
  if (!ref) return null;
  if (Number.isFinite(+ref.line)) return { kind: 'check', line: +ref.line };
  const s = +ref.start, e = +ref.end;
  if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
  let name = '';
  const body = document.getElementById('body');
  const el = body && typeof body.querySelector === 'function'
    ? body.querySelector('.md-unit[data-start="' + s + '"][data-end="' + e + '"]') : null;
  if (el) {
    name = el.getAttribute('data-gp-name') || '';
    if (!name) {
      const badge = el.querySelector('.gp-badge-name');
      if (badge) name = String(badge.textContent || '').replace(/^🏷️\s*/, '').trim();
    }
  }
  return { kind: 'block', start: s, end: e, name: name };
}
function noteFirstVisibleText() {
  const el = noteFirstVisibleEl();
  return el ? noteUnitTextOf(el, NOTE_CONTENT_SEL) : '';
}
function restoreScrollPos(reason) {
  const body = document.getElementById('body');
  if (!body) return;
  noteUserScrollSinceRender = false;   // ★ 位置还原后恢复「夹小保护」，直到用户主动卷动
  const tag = reason ? ('restore(' + reason + ')') : 'restore';
  noteDiagScroll(tag + ':进入');
  // 🆕 2026-12-15：新增写回后滚到新增项目（末尾）；其余维持原位锁。
  if (Date.now() < noteCheckScrollGuardUntil && noteScrollMode === 'toBottom') {
    requestAnimationFrame(() => {
      noteScrollToAddBottom(body);
      requestAnimationFrame(() => {
        if (!noteCheckScrollGuardUntil || noteScrollMode !== 'toBottom') return;
        noteScrollToAddBottom(body);
      });
    });
    return;
  }
  // 🆕 保护窗内用写回瞬间锁住的位置，忽略可能滞后的 state.scrollPos
  const pos = (Date.now() < noteCheckScrollGuardUntil)
    ? Math.max(0, noteCheckScrollTop)
    : ((typeof state.scrollPos === 'number' && isFinite(state.scrollPos)) ? Math.max(0, state.scrollPos) : 0);
  if (!pos) return;   // 0＝没记过，浏览器默认就在顶部，不必动
  // 等版面定稿（高亮重包、字级／配色套用都可能改变高度）后再定位，避免被后续重绘吃掉
  const gen = noteScrollUserGen;
  let wasClamped = false;   // ★ 只有程序写入真的被浏览器夹小过，才需要在高度定稿后补位
  const applyPos = (stage) => {
    if (gen !== noteScrollUserGen) { noteDiagScroll(tag + ':' + stage + ':跳过(用户已卷动)'); return; }
    if (body.scrollTop === pos) return;
    body.scrollTop = pos;
    if (body.scrollTop < pos) wasClamped = true;
    noteDiagScroll(tag + ':' + stage + ':写入' + (wasClamped ? '(夹小)' : ''));
  };
  requestAnimationFrame(() => {
    applyPos('rAF1');
    // 🆕 保护窗内高度异步变化后再补一次，避免被较小的 max 夹住
    if (Date.now() < noteCheckScrollGuardUntil && pos) {
      requestAnimationFrame(() => {
        if (!noteCheckScrollGuardUntil || noteScrollMode !== 'keep' || body.scrollTop === pos) return;
        applyPos('rAF2-保护窗');
      });
    }
    // ★ 2026-12-18：非保护窗也要等高度定稿（延迟到达的 HTML 刷新/排序/图片/字体
    //    会把内容撑高或压矮，浏览器把上面的 pos 夹小 → 画面「启动后几秒又上移几行」）。
    //    复用现有两帧 + 180ms 校正口径；用户一有真实输入就跨代放弃。
    requestAnimationFrame(() => {
      applyPos('rAF2');
      setTimeout(() => {
        if (!wasClamped) return;   // 没被夹小过 → 用户自己的滚动（含键盘）绝不抢
        if (body.scrollTop < pos) applyPos('+180ms');
      }, 180);
    });
  });
}
// 🆕 返回原位（分体模式）：主进程送来「点击名称引用当时」的 scrollTop，直接还原并记为新位置。
//   翻页模式不走这里（位置随 sticky-note-show-page 的 restoreScrollTop 在 renderFlipPage 里套用）。
ipcRenderer.on('sticky-note-restore-scroll', (e, payload) => {
  const v = payload && payload.scrollTop;
  if (typeof v !== 'number' || !isFinite(v)) return;
  const pos = Math.max(0, v);
  writeScrollPos(pos);   // 内部会更新 state.scrollPos 并落盘（不必等 400ms 节流）
  const body = document.getElementById('body');
  if (body) requestAnimationFrame(() => { body.scrollTop = pos; });
});
function writeScrollPos(pos) {
  if (!KEY) return Promise.resolve();   // 翻页窗首次重绘时 KEY 还是空（URL 没带 key），别写出垃圾条目
  if (pos === (state.scrollPos || 0)) return Promise.resolve();
  state.scrollPos = pos;
  // ★ 回传 promise：renderFlipPage 要「先写定再读」，否则紧接的 sticky-note-get 可能拿到旧值
  return Promise.resolve(ipcRenderer.invoke('sticky-note-set', { key: KEY, idx: IDX, patch: { scrollPos: pos } }))
    .catch(() => {});
}
function scheduleScrollSave() {
  if (scrollSaveTimer) clearTimeout(scrollSaveTimer);
  scrollSaveTimer = setTimeout(() => {
    scrollSaveTimer = null;
    // ★ 存档位置还在但内容撑不到 → 当前 scrollTop 是被浏览器夹小的，写回会把正确位置洗掉
    if (noteScrollClamped()) { noteDiagScroll('节流跳过写回(被夹小)'); return; }
    writeScrollPos(currentScrollTop());
  }, 400);
}
// 🆕 真实用户输入才解除勾选保护窗（wheel/touch/翻页键；scroll 事件本身不算）
function noteUserScrollUnlock() {
  noteScrollUserGen++;   // ★ 程序性补位到此为止：用户已经自己卷了，别再抢
  if (noteCheckScrollGuardUntil) noteCheckScrollGuardUntil = 0;
  noteUserScrollSinceRender = true;   // ★ 用户主动卷动 → 解除夹小保护，尊重新位置
}
function flushScrollSave() {
  if (scrollSaveTimer) { clearTimeout(scrollSaveTimer); scrollSaveTimer = null; }
  if (noteScrollClamped()) { noteDiagScroll('flush跳过写回(被夹小)'); return Promise.resolve(); }
  return writeScrollPos(currentScrollTop());
}
// ===== 🆕 主窗「跳转到便利贴」滚动定位＋闪烁 =====
//   主窗卡片与便利贴正文共用同一套 tlRenderNotes → data-line / data-start+data-end 索引完全一致，
//   故以坐标为权威匹配键；text 作为只读区块（无编辑按钮）的兜底匹配。
function normalizeUnitText(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
function closestUnit(el) {
  if (!el) return null;
  // ⚠️ tlRenderNotes 的 checkbox 行产出的是「裸 <span class="ev-md-check">」（不在 <li> 内），
  //    它的父元素就是 #body 容器。早期版本这里爬 'li, p, div, .md-unit' → closest('div') 命中 #body，
  //    结果把 .note-unit-flash 加在整张便利贴正文上，看起来就是「整个便利贴在闪」（2026-11-08 用户回报）。
  //    ✅ 只认真正的列表项 <li>（GFM 渲染路径），否则就用 .ev-md-check 本身 —— 绝不爬任意 div。
  //    闪烁改用「背景 + 外发光金环」，对 inline span 与块级 div 都可靠，且完全不改变布局。
  const check = el.closest('.ev-md-check');
  if (check) {
    const li = check.parentElement && check.parentElement.closest('li');
    return li || check;
  }
  return el.closest('.md-unit') || el;
}
// 🆕 2026-11-20「跳转前校准」：取被点击名称引用【所在的小事件】坐标，作为校准主窗的基准。
function noteLocalUnitFromRef(ref) {
  if (!ref) return null;
  const unit = ref.closest('.md-unit');
  if (unit) {
    const btn = unit.querySelector('.md-unit-edit[data-start][data-end]');
    if (btn) {
      const s = parseInt(btn.getAttribute('data-start'), 10);
      const e = parseInt(btn.getAttribute('data-end'), 10);
      if (isFinite(s) && isFinite(e)) return { kind: 'block', start: s, end: e };
    }
  }
  const holder = ref.closest('.ev-md-check') || ref.closest('li');
  if (holder) {
    const ed = holder.querySelector('.ev-md-edit[data-line], .ev-cb[data-line]');
    if (ed) {
      const l = parseInt(ed.getAttribute('data-line'), 10);
      if (isFinite(l)) return { kind: 'check', line: l };
    }
  }
  return null;
}
// ★ 跳转层来源三栏的公共组装：名称(去 MD 标示) + 日期 + 1-based 行号。
function noteLocateFieldsOf(ev, line0) {
  if (!ev || !Number.isFinite(+line0)) return null;
  const title = String(ev.title || '').replace(/<\/?[A-Za-z][^>]*>/g, '')
    .replace(/^\s*#{1,6}\s+/, '').replace(/^\s*>\s*/, '').replace(/\s+/g, ' ').trim();
  const date = String(ev.date || '');
  return (title && /^\d{4}-\d{2}-\d{2}$/.test(date))
    ? { title: title, date: date, line: Math.max(1, +line0 + 1) }
    : null;
}
// ★★ list 结果框：来源行＝渲染该结果框的指令行。
//   与主窗 whereuse 同口径（结果框内项目不是原文正文行），⛔不能退成整个围栏 start。
function noteLocateFromListNameRef(ref) {
  const box = ref && ref.closest ? ref.closest('.gp-name-list-box') : null;
  const body = document.getElementById('body');
  const ev = (typeof sourceEvent === 'function') ? sourceEvent(KEY) : null;
  if (!box || !body || !ev || typeof noteGpBoxAnchorForLine !== 'function') return null;
  const lines = String(ev.notes || '').replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    // 🆕 2026-12-09：日程清单头字 SCHEDULE / STICKY 通用（两种写法都要能反查来源行）。
    const kindRe = box.getAttribute('data-gp-schedule-list') === '1' ? '(?:SCHEDULE|STICKY)'
      : box.getAttribute('data-gp-term-list') === '1' ? 'TERM' : 'NAME';
    if (!new RegExp('\\{\\s*list\\s+' + kindRe + '\\b', 'i').test(lines[i])) continue;
    if (noteGpBoxAnchorForLine(body, i, lines) === box) return noteLocateFieldsOf(ev, i);
  }
  return null;
}
// ★ 从名称胶囊所在 DOM 行反查原文行：复用正向 noteLineByOrder 的「行序映射」，
//   谁映射到的 DOM 行就是谁；软换行多行共用同一行时取最后一条（实测 105/107 两个同名引用不能互相抢）。
function noteSrcLineOfNameRef(ref, ev) {
  if (!ref || !ev || typeof noteLineByOrder !== 'function') return NaN;
  const lines = String(ev.notes || '').replace(/\r\n/g, '\n').split('\n');
  if (!lines.length) return NaN;
  const unit = ref.closest ? ref.closest('.md-unit') : null;
  const root = unit || document.getElementById('body') || document.body;
  if (!root) return NaN;
  let s = 0, e = lines.length - 1;
  if (unit && unit.querySelector) {
    const btn = unit.querySelector('.md-unit-edit[data-start][data-end]');
    const bs = btn ? +btn.getAttribute('data-start') : NaN;
    const be = btn ? +btn.getAttribute('data-end') : NaN;
    if (Number.isFinite(bs) && Number.isFinite(be)) { s = bs; e = be; }
  }
  const row = (ref.closest && ref.closest('.ev-md-check-text, p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, tr, .gp-include-directive')) ||
    ref.parentElement;
  if (!row) return NaN;
  let best = -1;
  for (let i = Math.max(0, s); i <= e && i < lines.length; i += 1) {
    if (!noteManualHasContent(lines[i])) continue;
    // ★ 纯 {gp} / {/gp} 标记行不映射正文 DOM；否则会把「上一行命中」延续到围栏收尾行（实测107→108）。
    if (/^\s*\{\/?gp[A-Za-z0-9_]*(?:\|[^\{\}]*)?\}\s*$/.test(String(lines[i] || ''))) continue;
    let hit = null;
    // ★★ from 必须是 i 自己：noteLineByOrder(root,lines,i,s) 会返回「≤i 最后一次命中」，
    //   空行／围栏收尾行会把上一行的 DOM 一路带下来 → 误记 108。
    try { hit = noteLineByOrder(root, lines, i, i); } catch (err) { continue; }
    if (hit === row || (hit && hit.contains && hit.contains(ref)) || (row.contains && row.contains(hit))) best = i;
  }
  return best;
}
// ★ 一般引用（名称/TERM/胶囊）：来源取被点引用所在的小事件/区块（用户先前实测口径）。
// ★★ 2026-12-10：{menu} 结果框内的引用 → 来源行＝父阶 {menu} 指令行。
//   ⛔ 便利贴的 menu 框 data-gp-src-line 是「块内相对行号」（gpExpandGpMenus 传 baseLine=0），
//     不能直接当全文行号；改用 noteGpBoxAnchorForLine 反查原文 {menu ...} 行（与 whereuse/list 同口径）。
//   内层 {NAME=…} 的局部行号 0 会误记成第 1 行，就是用户回报的根因。
function noteLocateFromMenuRef(ref) {
  const box = ref && ref.closest ? ref.closest('.gp-menu-box') : null;
  if (!box) return null;
  const body = document.getElementById('body');
  const ev = (typeof sourceEvent === 'function') ? sourceEvent(KEY) : null;
  if (!body || !ev || typeof noteGpBoxAnchorForLine !== 'function') return null;
  const lines = String(ev.notes || '').replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (!/\{\s*menu\b/i.test(lines[i])) continue;
    if (noteGpBoxAnchorForLine(body, i, lines) === box) return noteLocateFieldsOf(ev, i);
  }
  return null;
}
function noteLocateFromRef(ref) {
  const ev = (typeof sourceEvent === 'function') ? sourceEvent(KEY) : null;
  // ★ {menu} 结果内的引用优先记父阶 menu 指令行（早于 list 胶囊分支，避免内层 list 框抢先）。
  const menuHit = noteLocateFromMenuRef(ref);
  if (menuHit) return menuHit;
  // ★ 结果框里的名称胶囊：先按「哪个指令行渲染出这个框」取来源（实测 104，不是围栏101）。
  const listHit = noteLocateFromListNameRef(ref);
  if (listHit) return listHit;
  // ★ v371：checkbox 渲染时写入的 .ev-cb[data-line] 是权威 0-based 全域行号。
  //   ⛔不能只靠 noteLocalUnitFromRef()——围栏里的胶囊同时被 .md-unit 包住，
  //   它会先返回区块 data-start，把第12行记成围栏起始行/第13行。
  const checkHolder = (ref && ref.closest)
    ? (ref.closest('.ev-md-check') || ref.closest('li')) : null;
  if (checkHolder) {
    // ⛔只认 .ev-cb[data-line]：.ev-md-edit[data-line] 在围栏里可能是块内序号，不是全域行号。
    const cb = checkHolder.querySelector('.ev-cb[data-line]') ||
      checkHolder.querySelector('.ev-md-edit[data-line]');
    const n = cb ? +cb.getAttribute('data-line') : NaN;
    if (Number.isFinite(n)) {
      const hit = noteLocateFieldsOf(ev, n);
      if (hit) return hit;
    }
  }
  const unitEarly = noteLocalUnitFromRef(ref);
  if (unitEarly && unitEarly.kind === 'check' && Number.isFinite(+unitEarly.line)) {
    const hit = noteLocateFieldsOf(ev, +unitEarly.line);
    if (hit) return hit;
  }
  // DOM 行反查（非 checkbox 行仍靠它）；data-gp-src-line 只兜底。
  const exact = noteSrcLineOfNameRef(ref, ev);
  if (Number.isFinite(exact) && exact >= 0) {
    const hit = noteLocateFieldsOf(ev, exact);
    if (hit) return hit;
  }
  const srcLineRaw = ref && ref.getAttribute ? ref.getAttribute('data-gp-src-line') : null;
  if (srcLineRaw !== null && Number.isFinite(+srcLineRaw)) {
    const hit = noteLocateFieldsOf(ev, +srcLineRaw);
    if (hit) return hit;
  }
  const unit = unitEarly;
  if (!unit) return null;
  const line0 = unit.kind === 'check' ? +unit.line : (unit.kind === 'block' ? +unit.start : NaN);
  return noteLocateFieldsOf(ev, line0);
}
// ★★ whereuse 结果「定位」：来源行＝该结果框所属的 {whereuse ...} 指令行。
//   ⛔ 不用被点按钮所在 markdown 区块（实测得到结果框内部行 125）；
//   ⛔ 不用画面顶端行（实测得到下一行 checkbox 146）。
//   复用 noteGpBoxAnchorForLine 的正向映射反向查找：遍历原文中的 whereuse 指令行，
//   找到渲染后正好命中这个框的那一行 —— 同一份备注有多条同名指令也不会错。
function noteLocateFromWhereuseRef(ref) {
  const box = ref && ref.closest ? ref.closest('.gp-whereuse-box') : null;
  if (!box) return null;
  const body = document.getElementById('body');
  const ev = (typeof sourceEvent === 'function') ? sourceEvent(KEY) : null;
  if (!body || !ev || typeof noteGpBoxAnchorForLine !== 'function') return null;
  const lines = String(ev.notes || '').replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (!/\{\s*whereuse\b/i.test(lines[i])) continue;
    if (noteGpBoxAnchorForLine(body, i, lines) === box) return noteLocateFieldsOf(ev, i);
  }
  return null;
}
// ★★ {locate} 标示本身是执行结果：来源行＝渲染出这个标示的 `{locate ...}` 指令行。
//   ⛔ 不用 noteLocateFromRef 的「区块兜底」——那会记成围栏起始行（实测 171），
//   正确是点击标示所在指令行（实测 176）。复用 noteGpBoxAnchorForLine 反向查找。
function noteLocateFromLocateRef(ref) {
  const chip = ref && ref.closest ? ref.closest('.gp-locate-go') : null;
  if (!chip) return null;
  const body = document.getElementById('body');
  const ev = (typeof sourceEvent === 'function') ? sourceEvent(KEY) : null;
  if (!body || !ev || typeof noteGpBoxAnchorForLine !== 'function') return null;
  const lines = String(ev.notes || '').replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (!/\{\s*locate\b/i.test(lines[i])) continue;
    if (noteGpBoxAnchorForLine(body, i, lines) === chip) return noteLocateFieldsOf(ev, i);
  }
  return null;
}
// ★ 手动点 focus:'content'：按「清单里显示的那段文字」找回同一行正文（不是整块围栏/标题）。
function noteFindContentByText(body, text) {
  // 清单文字超过 20 字会被 noteClipText 加 '…'，匹配时要去掉才能对上原文
  const want = normalizeUnitText(text).replace(/[…]+$/, '').trim();
  if (!want || typeof body.querySelectorAll !== 'function') return null;
  const cands = Array.prototype.slice.call(body.querySelectorAll(NOTE_CONTENT_SEL));
  let exact = null, contained = null, containedLen = Infinity;
  cands.forEach((el) => {
    if (el.closest && el.closest('.gp-badges')) return;
    // ★ 花刮号展开结果项不是原文正文，不能当文字兜底锚点（与主窗同口径）
    if (el.closest && el.closest('.gp-include-box')) {
      const isDirective = (el.matches && (el.matches('.gp-include-directive') || el.matches('.gp-exec-directive')))
        || (el.querySelector && el.querySelector('.gp-include-directive, .gp-exec-directive'));
      if (!isDirective) return;
    }
    const t = normalizeUnitText(el.textContent);
    if (!t) return;
    if (t === want) { if (!exact) exact = el; }
    else if (t.indexOf(want) >= 0 && want.length >= 4 && t.length < containedLen) {
      contained = el; containedLen = t.length;
    }
  });
  return exact || contained || null;
}
// ★ 手动定位点：把 Markdown 原文行与「渲染后的任意正文元素」按文档顺序对齐。
//   主窗靠 .md-unit[data-start/end] 让段落/标题/表格/引用等任意资料行都能当标的物；
//   便利贴若拿到的是旧快取 HTML（没有 md-unit 外框）或表格行（没有 data-line），
//   旧版只剩「文字比对」→ 对不上就回退到前一条 checkbox（用户回报：便利贴只认 checkbox）。
//   这里用原文行顺序逐个消耗 DOM 正文元素，表格行按 <tr> 取整行，故任何有内容的行都可定位。
function noteLineCompact(s) {
  const raw = String(s == null ? '' : s);
  // 表格分隔行（|---|---|）渲染后没有对应元素，不能占掉一个 DOM 候选
  if (/^[\s|:-]+$/.test(raw) && raw.indexOf('-') >= 0 && raw.indexOf('|') >= 0) return '';
  // ★ 渲染后归一化（与主窗 tlManualLineCompact 完全同口径）：NAME="X" / TERM="X" 引用
  //   会被渲染成「括号徽标 + X」胶囊，<br> 没有字面文本，中文引号可能转直引号。
  //   ⛔只处理紧邻左花括号的 NAME/TERM 引用，不动 whereuse 等花刮号指令原文。
  //   [[term:释义:领域]] 同样渲染成「📖 括号徽标 + term + 领域」胶囊。
  const norm = raw
    // ⚠️ 正则里的花括号用 \x7b/\x7d 写，避免按大括号计数提取函数的旧测试误判边界。
    .replace(/\x7b(?:NAME|TERM)\s*=\s*(?:"([^"\n]*)"|'([^'\n]*)'|“([^”\n]*)”|‘([^’\n]*)’|([^\x7b\x7d\n]+))\x7d/gi,
      (m, ...g) => '{ } ' + String(g.slice(0, 5).find((x) => x != null) || ''))
    .replace(/\[\[([^\]\n]+)\]\]/g, (m, inner) => {
      const t = String(inner == null ? '' : inner).trim();
      const head = t.split(':', 1)[0].trim();
      // 日期标记与提醒/收藏/闹铃不属于术语胶囊，保持原文交给各自渲染器
      if (!head || head === 'dl' || head === 'cp' || head === 'cr' ||
          /^\d{4}-\d{2}-\d{2}$/.test(head) || /^(?:remind|bookmark|alert)$/i.test(head)) return m;
      const parts = t.split(':');
      let domain = '', release = '';
      if (parts.length >= 5) {
        domain = (parts[parts.length - 3] || '').trim();
        release = (parts[parts.length - 2] || '').trim();
      } else if (parts.length === 4) {
        domain = (parts[parts.length - 2] || '').trim();
        release = (parts[parts.length - 1] || '').trim();
      } else if (parts.length === 3) {
        domain = (parts[parts.length - 1] || '').trim();
      }
      return '📖 ' + head + (domain ? ' ' + domain : '') + (release ? ' ' + release : '');
    })
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");
  return notePlainForMatch(norm)
    .replace(/^\s*\|/, '').replace(/\|\s*$/, '')
    .replace(/[{}|]/g, '')
    .replace(/\s+/g, '')
    .toLocaleLowerCase();
}
function noteLineDomCandidates(root) {
  // ★ `.gp-include-directive` 是 div，花刮号指令原文（如 {whereuse ...}）就在它里面；
  //   不加进候选，行序映射对「纯花刮号指令行」就会落空而误退到前一行。
  const sel = NOTE_CONTENT_SEL + ', tr, hr, .gp-include-directive, .gp-exec-directive';
  const all = Array.prototype.slice.call(root.querySelectorAll(sel));
  const out = [];
  all.forEach((el) => {
    if (el.closest && (el.closest('.gp-badges') || el.closest('.ev-date') || el.closest('button'))) return;
    // ★ 花刮号展开结果（fieldset.gp-include-box）里的 li/p/... 是「指令执行后的结果项」，
    //   不是原文正文行；收进候选会让行序错位、定位到展开结果第 N 项。只保留指令原文行本身
    //   （.gp-include-directive / .gp-exec-directive），其余框内正文一律排除。（与主窗同口径）
    if (el.closest && el.closest('.gp-include-box')) {
      const isDirective = (el.matches && (el.matches('.gp-include-directive') || el.matches('.gp-exec-directive')))
        || (el.querySelector && el.querySelector('.gp-include-directive, .gp-exec-directive'));
      if (!isDirective) return;
    }
    // 表格的 td/th 合并成整行 <tr>：原文一行表格对应一个渲染单元
    if (el.matches && (el.matches('td') || el.matches('th'))) {
      const tr = el.parentElement;
      if (!tr || out.indexOf(tr) >= 0) return;
      out.push(tr);
    } else if (out.indexOf(el) < 0) out.push(el);
  });
  return out;
}
// from＝原文起始行（框的 data-start）；只从这一行开始消耗候选，避免框外文字抢走框内元素。
function noteLineByOrder(root, lines, n, from) {
  if (!root || !Array.isArray(lines) || !Number.isFinite(+n) || +n < 0) return null;
  const cands = noteLineDomCandidates(root);
  const begin = Number.isFinite(+from) ? Math.max(0, +from) : 0;
  let j = 0, hit = null, lastFound = -1;
  for (let i = Math.min(begin, +n); i <= +n && j < cands.length; i += 1) {
    const want = noteLineCompact(lines[i]);
    if (!want) continue;
    // ★ 软换行合并段落：连续纯文本行（如 A/B/C…）在 Markdown 里渲染成同一个 <p>，
    //   原文多行对应一个 DOM 元素。若上一个命中的候选文本里还含当前短文本行，就复用它，
    //   ⛔不再消耗新候选——否则后续行全部落空、hit 停在更前面的段落（用户回报「设136闪132」）。
    //   仅对短行（<4 字）且候选文本更长时复用，避免破坏「相同长文字多行按顺序消歧」。
    if (lastFound >= 0 && lastFound < cands.length && want.length < 4) {
      const prev = noteLineCompact(cands[lastFound].textContent);
      if (prev && prev.length > want.length && prev.indexOf(want) >= 0) {
        hit = cands[lastFound];
        continue;
      }
    }
    let found = -1;
    // ★ 与主窗同口径：含花刮号指令的长行拆成多个可见片段时，取最后一个可见元素，
    //   ⛔不选隐藏的指令原文（否则看不到闪烁）；普通行完全不受影响。
    if (want.length >= 20 && /\x7b(?:include|whereuse|list|pmenu|enum|breakdown|gp)/i.test(String(lines[i] || ''))) {
      for (let k = j; k < cands.length; k += 1) {
        const got = noteLineCompact(cands[k].textContent);
        if (got && got.length >= 4 && want.indexOf(got) >= 0 && !(cands[k].matches && cands[k].matches('.gp-include-directive, .gp-exec-directive'))) {
          found = k;
        }
      }
      if (found >= 0) { hit = cands[found]; lastFound = found; j = found + 1; continue; }
    }
    for (let k = j; k < cands.length; k += 1) {
      const got = noteLineCompact(cands[k].textContent);
      if (!got) continue;
      if (got === want || (want.length >= 4 && got.indexOf(want) >= 0)
        || (want.length >= 1 && want.length < 4 && got.length > want.length && got.indexOf(want) >= 0)) { found = k; break; }
    }
    if (found < 0) continue;
    hit = cands[found];
    lastFound = found;
    j = found + 1;
  }
  return hit;
}
// ★ 围栏内定位要闪「这一行」，⛔不能用 closestUnit：它会把 p/tr/h3 一路爬到 .md-unit 外框，
//   结果整块小事件群一起闪（用户回报）。checkbox 文字则收回它自己的 .ev-md-check 行。
function noteConcreteLineEl(el) {
  if (!el) return null;
  if (el.matches && el.matches('.ev-md-check-text')) {
    const check = el.closest('.ev-md-check');
    return check || el;
  }
  if (el.matches && (el.matches('td') || el.matches('th'))) return el.parentElement || el;
  return el;
}
// ★ 2026-11-28：花刮号指令行直接命中整个结果框（与主窗 tlGpBoxAnchorForLine 同口径）。
//   结果框的 textContent 会被展开内容污染，行序映射必然失败并误退到前一行。
function noteGpBoxAnchorForLine(body, line, lines) {
  if (!body || !Array.isArray(lines) || !Number.isFinite(+line)) return null;
  const n = +line;
  const raw = String(lines[n] == null ? '' : lines[n]);
  // ★ 纯围栏标记行 → 该围栏小事件整块（与主窗同口径，选行号区间最紧的那层）
  if (new RegExp('^\\s*\\x7b\\/?gp[A-Za-z0-9_]*(?:\\|[^\\x7b\\x7d]*)?\\x7d\\s*$').test(raw)) {
    // ★★ data-start/data-end 在 .md-unit-edit 按钮上，不在 .md-unit 容器上（项目铁律）。
    //   旧版直接查 .md-unit[data-start] 永远为空 → 掉进行序兜底，闪到前一匹配行（实测目标23→14）。
    //   ★ 定位在围栏定义行 → 闪「整个围栏小事件群」，⛔不是编辑小圆点按钮。
    const btns = body.querySelectorAll('.md-unit-edit[data-start][data-end]');
    let hit = null, span = Infinity;
    for (let i = 0; i < btns.length; i += 1) {
      const s = +btns[i].getAttribute('data-start'), e = +btns[i].getAttribute('data-end');
      if (Number.isFinite(s) && Number.isFinite(e) && s <= n && n <= e && (e - s) < span) {
        hit = btns[i]; span = e - s;
      }
    }
    return hit ? (hit.closest('.md-unit') || hit) : null;
  }
  // ★ 花刮号指令行：按「行号所属围栏 + 指令出现序号」定位结果框，⛔不按参数值/文字找。
  //   同一份备注里常有两条同名指令（不同行），从头遍历属性会先命中前面那行。
  const dirRe = new RegExp('\\x7b(?:include|whereuse|list|pmenu|locate|enum|breakdown|menu)\\b[^\\x7d]*\\x7d', 'gi');
  const own = raw.match(dirRe);
  if (!own || !own.length) return null;
  let scope = body, start = 0, span = Infinity;
  // ★ 同上：行号在 .md-unit-edit 按钮上，必须从按钮反查 .md-unit 容器当 scope。
  const btns = body.querySelectorAll('.md-unit-edit[data-start][data-end]');
  for (let i = 0; i < btns.length; i += 1) {
    const s = +btns[i].getAttribute('data-start'), e = +btns[i].getAttribute('data-end');
    if (Number.isFinite(s) && Number.isFinite(e) && s <= n && n <= e && (e - s) < span) {
      scope = btns[i].closest('.md-unit') || body; start = s; span = e - s;
    }
  }
  const boxes = Array.prototype.slice.call(scope.querySelectorAll('.gp-include-box, .gp-locate-go'));
  if (!boxes.length) return null;
  let before = 0;
  for (let i = start; i <= n; i += 1) {
    const ms = String(lines[i] == null ? '' : lines[i]).match(dirRe);
    if (ms) before += ms.length;
  }
  const idx = before - own.length;
  if (idx >= 0 && idx < boxes.length) return boxes[idx];
  const norm = (s) => String(s == null ? '' : s).replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
  const want = norm(own[0]);
  for (let i = 0; i < boxes.length; i += 1) {
    const d = boxes[i].querySelector('.gp-include-directive');
    const rawDir = d ? d.textContent : (boxes[i].getAttribute('data-gp-locate-directive') || '');
    if (rawDir && norm(rawDir) === want) return boxes[i];
  }
  // 序号与原文都对不上 → 宁可交给回退链，也⛔不闪一个不相干的框
  return null;
}
// ★ 手动定位点：按 0-based 行号找正文锚点，与主窗 tlLineAnchorInEvent 同口径再加强：
//   data-line → md-unit 行区间（进一步细化到框内那一行）→ 原文行顺序映射（任意资料行）。
function noteManualLineUnit(body, line, lines) {
  if (!body || !Number.isFinite(+line)) return null;
  const n = +line;
  // ★ 花刮号指令行 → 整个结果框（用户规则：闪整个花刮号执行结果框）
  const gpBox = noteGpBoxAnchorForLine(body, n, lines);
  if (gpBox) return gpBox;
  const ed = body.querySelector('.ev-md-edit[data-line="' + n + '"]');
  if (ed) return closestUnit(ed);
  const cb = body.querySelector('.ev-cb[data-line="' + n + '"]');
  if (cb) return closestUnit(cb);
  // ★ 行号在 .md-unit-edit 按钮上 → 从按钮反查围栏容器（铁律）
  const btns = body.querySelectorAll('.md-unit-edit[data-start][data-end]');
  for (let i = 0; i < btns.length; i += 1) {
    const s = +btns[i].getAttribute('data-start'), e = +btns[i].getAttribute('data-end');
    if (!Number.isFinite(s) || !Number.isFinite(e) || !(s <= n && n <= e)) continue;
    const unit = btns[i].closest('.md-unit') || btns[i];
    // ★ 命中围栏区块后不能再把整块外框交给闪烁：在框内按原文行序找出这一行的正文元素
    const inner = noteLineByOrder(unit, lines, n, s);
    return inner ? noteConcreteLineEl(inner) : unit;
  }
  const byOrder = noteLineByOrder(body, lines, n);
  return byOrder ? noteConcreteLineEl(byOrder) : null;
}
function noteFindUnitElement(unit) {
  const body = document.getElementById('body');
  if (!body || !unit) return null;
  // ★ 手动定位点：行号是权威，绝不能被「同样的文字在前面又出现一次」抢走。
  //   旧版文字优先 → 输入第 45 行却闪到前面同句的第 N 行（用户回报「行号与闪烁内容不一样」）。
  //   顺序：输入行 → 向前回退候选行 → 文字 → 围栏 name。
  if (unit.focus === 'content') {
    const lineHit = noteManualLineUnit(body, unit.line, unit.gpManualLines);
    // ★ 2026-12-21：宏定义行没有独立行候选，行序映射会停上一行。
    //   主窗带来 macroDefText 时，先校验命中节点文本；对不上就按原文精确匹配。
    if (lineHit && unit.macroDefText) {
      const want = noteLineCompact(unit.macroDefText);
      const got = noteLineCompact(lineHit.textContent || '');
      if (!want || got.indexOf(want) < 0) {
        const byText = noteFindContentByText(body, unit.macroDefText);
        if (byText) return noteConcreteLineEl(byText);
      }
    }
    if (lineHit) return lineHit;
    if (Array.isArray(unit.gpManualPrevLines) && !unit.__gpPrevProbe) {
      for (let i = 0; i < unit.gpManualPrevLines.length; i += 1) {
        const hit = noteManualLineUnit(body, unit.gpManualPrevLines[i].line, unit.gpManualLines);
        if (hit) return hit;
      }
    }
    if (typeof unit.text === 'string' && unit.text) {
      const hit = noteFindContentByText(body, unit.text);
      if (hit) return hit;
    }
  }
  // ① 坐标精确匹配（用户右击的就是「编辑小圆点」，先找它自身，最贴近目标）
  if (unit.kind === 'check' && Number.isFinite(unit.line)) {
    const ed = body.querySelector('.ev-md-edit[data-line="' + unit.line + '"]');
    if (ed) return closestUnit(ed);
    const cb = body.querySelector('.ev-cb[data-line="' + unit.line + '"]');
    if (cb) return closestUnit(cb);
  }
  if (unit.kind === 'block' && Number.isFinite(unit.start) && Number.isFinite(unit.end) && unit.start >= 0) {
    // ① ★ 具名围栏以 data-gp-name 为权威锚点（2026-11-20 真因：旧版只靠行号，
    //    精确匹配失败就「取第一个 .md-unit.is-gp」→ 永远跳到画面最上面的那个围栏，
    //    即使那里只是「引用了同名文字」的另一个围栏）。
    const wantName = String(unit.name == null ? '' : unit.name).trim().toLowerCase();
    // 🆕 2026-11-22：TERM 围栏按 data-gp-term 定位（{list TERM} 花刮号胶囊跨贴跳转）
    const wantTermName = String(unit.termName == null ? '' : unit.termName).trim().toLowerCase();
    if (wantTermName) {
      const termed = Array.prototype.slice.call(body.querySelectorAll('.md-unit.is-gp[data-gp-term]'));
      const thit = termed.find((u) => String(u.getAttribute('data-gp-term') || '').trim().toLowerCase() === wantTermName);
      if (thit) return thit;
    }
    if (wantName) {
      const named = Array.prototype.slice.call(body.querySelectorAll('.md-unit.is-gp[data-gp-name]'));
      const hit = named.find((u) => String(u.getAttribute('data-gp-name') || '').trim().toLowerCase() === wantName);
      if (hit) return hit;
      // ①b 旧快取/LESS 渲染可能没带 data-gp-name → 直接按 NAME 徽标文字找（徽标在围栏内）
      const badges = Array.prototype.slice.call(body.querySelectorAll('.gp-badge-name'));
      const badge = badges.find((b) => String(b.textContent || '').trim().toLowerCase().indexOf(wantName) >= 0);
      if (badge) return badge.closest('.md-unit.is-gp') || closestUnit(badge);
    }
    // ② 精确匹配：data-start/data-end 完全一致
    const ed = body.querySelector('.md-unit-edit[data-start="' + unit.start + '"][data-end="' + unit.end + '"]');
    if (ed) return closestUnit(ed);
    // ③ 区间兜底：找包含该区间的区块（s<=start && e>=end）— 与主窗口 tlGlossJumpToFence 同口径
    const btns = body.querySelectorAll('.md-unit-edit[data-start][data-end]');
    for (let i = 0; i < btns.length; i++) {
      const s = parseInt(btns[i].getAttribute('data-start'), 10);
      const e = parseInt(btns[i].getAttribute('data-end'), 10);
      if (s <= unit.start && e >= unit.end) return closestUnit(btns[i]);
    }
    // ⛔ 不再「取第一个 .md-unit.is-gp」：那是跳错围栏的根因。找不到就让文本兜底/整页提示接管。
  }
  // ② 文本兜底：主窗与便利贴同源渲染，textContent 通常完全相等 → 精确相等优先。
  //    ⚠️ 早期版本用「任意方向子串 + 取最短命中」：当 unit.text 是一整个群的长文本时，
  //       会误命中某个只含一两个字的短 checkbox 行（它恰好是长文本的子串），闪错目标。
  //       現只接受「精确相等」或「候选包含目标文本」，且候选不许是 #body 之类的大容器。
  if (typeof unit.text === 'string' && unit.text) {
    const want = normalizeUnitText(unit.text);
    if (want) {
      const cands = Array.prototype.slice.call(body.querySelectorAll('.ev-md-check, .md-unit'));
      let exact = null, contained = null, containedLen = Infinity;
      cands.forEach((c) => {
        const t = normalizeUnitText(c.textContent);
        if (!t) return;
        if (t === want) { if (!exact) exact = c; }
        else if (t.indexOf(want) >= 0 && want.length >= 4 && t.length < containedLen) {
          contained = c; containedLen = t.length;
        }
      });
      const hit = exact || contained;
      if (hit) return closestUnit(hit);
    }
  }
  // ★ 手动定位点设定：上面所有直接匹配都失败后，才沿前一行方向逐行试。
  //   ⛔ 不能放在函数开头：否则前一行文字会先命中，把「定位到输入行」抢走（用户回报定位失效）。
  if (Array.isArray(unit.gpManualPrevLines) && !unit.__gpPrevProbe) {
    for (let i = 0; i < unit.gpManualPrevLines.length; i += 1) {
      const cand = Object.assign({}, unit.gpManualPrevLines[i], { __gpPrevProbe: true });
      const hit = noteFindUnitElement(cand);
      if (hit) return hit;
    }
  }
  return null;
}
function noteScrollToCenter(el) {
  const body = document.getElementById('body');
  if (!body || !el) return;
  const bRect = body.getBoundingClientRect();
  const eRect = el.getBoundingClientRect();
  const delta = (eRect.top + eRect.height / 2) - (bRect.top + bRect.height / 2);
  // 两帧后设置：避开 restoreScrollPos 的 rAF 回写（它只设一次，且先跑），确保定位不被覆盖
  requestAnimationFrame(() => {
    requestAnimationFrame(() => { body.scrollTop = Math.max(0, body.scrollTop + delta); });
  });
}
// 🆕 2026-11-21 手动点：滚到「清单显示的那一行正文」顶部（不是围栏标题、也不是整块居中）。
// ★ 2026-11-27：滚到位后再让内容往下退 ≈5cm（189px），避免目标行贴着顶部被工具栏/标题盖住看不到；
//   若已在顶端（结果 <0）退无可退，保持 0——对应「如果还有滚动的可能下」。
const NOTE_LOCATE_HEADROOM_PX = 189;   // ≈5cm（96dpi 下 1cm≈37.8px）
function noteScrollToTop(el, unit) {
  const body = document.getElementById('body');
  if (!body || !el) return;
  // ★ 围栏内定位拿到的是「具体行元素」（p/tr/…），比整块 .md-unit 更容易被 refresh / 高亮重包换掉。
  //   一旦 detached，旧版 apply 直接 return → 便利贴完全不滚（用户回报）。
  //   故每次执行都先确认连接状态；掉了就用同一个锚点重新解析，绝不放弃滚动。
  const resolve = () => {
    if (el && el.isConnected) return el;
    if (unit && typeof noteFindUnitElement === 'function') {
      const fresh = noteFindUnitElement(unit);
      if (fresh && fresh.isConnected) return fresh;
    }
    return null;
  };
  const apply = () => {
    const target = resolve();
    if (!target) return;
    const bRect = body.getBoundingClientRect();
    const eRect = target.getBoundingClientRect();
    const top = Math.max(0, body.scrollTop + (eRect.top - bRect.top) - NOTE_LOCATE_HEADROOM_PX);
    body.scrollTop = top;
    if (scrollSaveTimer) { clearTimeout(scrollSaveTimer); scrollSaveTimer = null; }
    writeScrollPos(top);
  };
  // ★ 立即滚一次：避免重绘抢在 rAF 之前把目标换掉导致「一次都没滚」。
  //   随后两帧后再来一次避开 restoreScrollPos 的 rAF；180ms 校正（高亮重包／VIEW 排序改坐标）。
  apply();
  requestAnimationFrame(() => { apply(); setTimeout(apply, 180); });
}
// 🆕 具名围栏跳转：滚到「NAME 徽标（标题）」而不是整个围栏中心 —— 用户要的是标题就在视野上方。
//   badge 文本形如「🏷️ 名称」，用包含匹配避开 emoji/变体选择符差异。
function noteScrollToTitle(el, name, termName) {
  const body = document.getElementById('body');
  if (!body || !el) return;
  const want = String(name == null ? '' : name).trim().toLowerCase();
  const wantTerm = String(termName == null ? '' : termName).trim().toLowerCase();   // 🆕 2026-11-22
  const badgeOf = (unit) => {
    // 🆕 TERM 围栏的「标题徽标」＝右上角术语胶囊（.gp-badges .tl-term-cap），优先取它
    if (wantTerm) {
      const tb = unit.querySelector('.gp-badges .tl-term-cap[data-term]');
      if (tb) return tb;
    }
    const badges = Array.prototype.slice.call(unit.querySelectorAll('.gp-badge-name'));
    const hit = badges.find((b) => String(b.textContent || '').trim().toLowerCase().indexOf(want) >= 0);
    return hit || badges[0] || unit;
  };
  // 第二次跳转常伴随 refresh 重绘：旧节点会被 innerHTML 换掉 → 每次都按 name/term 重新解析锚点。
  const resolveAnchor = () => {
    if (wantTerm) {
      const termed = Array.prototype.slice.call(body.querySelectorAll('.md-unit.is-gp[data-gp-term]'));
      const thit = termed.find((u) => String(u.getAttribute('data-gp-term') || '').trim().toLowerCase() === wantTerm);
      if (thit) return badgeOf(thit);
    }
    if (want) {
      const named = Array.prototype.slice.call(body.querySelectorAll('.md-unit.is-gp[data-gp-name]'));
      const hit = named.find((u) => String(u.getAttribute('data-gp-name') || '').trim().toLowerCase() === want);
      if (hit) return badgeOf(hit);
    }
    return el.isConnected ? badgeOf(el) : null;
  };
  let anchor = resolveAnchor();
  // ★ 定位结果要成为权威：两次跳转之间用户滚过画面，store 里存的是「滚过的位置」，
  //   renderFlipPage 会先 restoreScrollPos 把它写回 body；若此处只设 scrollTop 而不改 store，
  //   随后任何 refresh/重绘都会把画面拉回旧位置 → 第二次跳转就「没对准标题」。
  //   所以：定位后立刻取消在途的 scrollSave、把最终位置写进 state/store；
  //   并在 180ms 后再校正一次（图片载入 / 高亮重包 / VIEW 排序会改变徽标坐标）。
  const applyTitleScroll = () => {
    if (!anchor || !anchor.isConnected) anchor = resolveAnchor();
    if (!anchor) return null;
    const bRect = body.getBoundingClientRect();
    const aRect = anchor.getBoundingClientRect();
    const top = Math.max(0, body.scrollTop + (aRect.top - bRect.top) - NOTE_LOCATE_HEADROOM_PX);
    body.scrollTop = top;
    if (scrollSaveTimer) { clearTimeout(scrollSaveTimer); scrollSaveTimer = null; }
    if (KEY) {
      state.scrollPos = top;
      ipcRenderer.invoke('sticky-note-set', { key: KEY, idx: IDX, patch: { scrollPos: top } }).catch(() => {});
    }
    return top;
  };
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      applyTitleScroll();
      setTimeout(() => {
        if (!anchor || !anchor.isConnected) anchor = resolveAnchor();
        if (!anchor) return;
        const b = body.getBoundingClientRect();
        const a = anchor.getBoundingClientRect();
        if (Math.abs((a.top - b.top) - NOTE_LOCATE_HEADROOM_PX) > 12) applyTitleScroll();
      }, 180);
    });
  });
}
// ★★ 2026-12-12 换方案：取消定位闪烁（CSS 动画/WAAPI 受 body 重建与层叠影响，反复「亮一下就没」）。
//   改「定位信标」：挂在 document.body 的 position:fixed 金框，按目标 getBoundingClientRect() 框住区域。
//   body 永不被 noteSetBodyHtml 的 innerHTML 重建 → 信标稳定；无动画/不挂目标节点/不靠 class，最不易出错。
//   ⛔「找出相同 → 切换」仍走 blinkFoundLineTwice（3469 行独立调用），本函数不再调它，避免误伤该功能。
let noteLocateBeaconTimer = null;
// ★ 用户上下滚动时收起信标：fixed 框不跟内容滚，留着会与定位行脱节。
//   只监听用户主动输入（wheel/touchmove/pointerdown/翻页键），⛔不监听 scroll——
//   定位自身的 noteScrollToTop/Center 平滑滚动也发 scroll，会误隐藏刚画的框。
//   绑 document 捕获阶段：便利贴在 #body 内滚动，wheel/pointerdown 仍会冒泡经过 document。
let noteLocateBeaconDismissed = false;
let noteLocateBeaconBound = false;
function noteDismissLocateBeacon() {
  const box = document.getElementById('noteLocateBeacon');
  if (box) box.style.display = 'none';
  noteLocateBeaconDismissed = true;
  if (noteLocateBeaconTimer) { clearTimeout(noteLocateBeaconTimer); noteLocateBeaconTimer = null; }
}
function noteBindLocateBeaconDismiss() {
  if (noteLocateBeaconBound) return;
  noteLocateBeaconBound = true;
  const hide = () => noteDismissLocateBeacon();
  document.addEventListener('wheel', hide, { passive: true, capture: true });
  document.addEventListener('touchmove', hide, { passive: true, capture: true });
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'PageUp' || e.key === 'PageDown' || e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End' || e.key === ' ') hide();
  }, true);
}
function noteShowLocateBeaconAt(el) {
  if (noteLocateBeaconDismissed) return;
  if (!el || typeof el.getBoundingClientRect !== 'function') return;
  const r = el.getBoundingClientRect();
  if (!r || (!r.width && !r.height)) return;
  let box = document.getElementById('noteLocateBeacon');
  if (!box) {
    box = document.createElement('div');
    box.id = 'noteLocateBeacon';
    box.setAttribute('role', 'status');
    box.style.cssText = 'position:fixed;z-index:13990;pointer-events:none;box-sizing:border-box;' +
      'border:3px solid #d4af37;border-radius:7px;background:rgba(212,175,55,.12);' +
      'box-shadow:0 0 0 2px rgba(0,0,0,.45),0 0 20px 3px rgba(212,175,55,.85);';
    const tag = document.createElement('div');
    tag.textContent = '定位点';
    tag.style.cssText = 'position:absolute;top:-1.7em;left:-3px;background:#d4af37;color:#241c00;' +
      'font:700 12px/1.5 -apple-system,BlinkMacSystemFont,sans-serif;padding:1px 8px;' +
      'border-radius:5px 5px 0 0;white-space:nowrap;';
    box.appendChild(tag);
    (document.body || document.documentElement).appendChild(box);
  }
  const p = 5;
  box.style.left = (r.left - p) + 'px';
  box.style.top = (r.top - p) + 'px';
  box.style.width = (r.width + p * 2) + 'px';
  box.style.height = (r.height + p * 2) + 'px';
  box.style.display = 'block';
  if (noteLocateBeaconTimer) clearTimeout(noteLocateBeaconTimer);
  noteLocateBeaconTimer = setTimeout(() => { box.style.display = 'none'; }, 15000);
}
function flashUnit(el, exact) {
  if (!el) return;
  noteShowLocateBeaconAt(el);
}
function noteFlashWholePage() {
  // 找不到具体目标行 → 框住整张便利贴，至少明确「定位点在这张贴的范围内」
  const note = document.getElementById('note');
  if (note) noteShowLocateBeaconAt(note);
}
function noteScrollFlashUnit(unit) {
  // ★ 新一轮定位：重置信标 dismiss（上次滚动画面收起过）+ 绑定用户滚动收起监听。
  noteLocateBeaconDismissed = false;
  noteBindLocateBeaconDismiss();
  // ★ 进入定位闪烁：打 5 秒保护窗 + 记住 unit。noteFocusBusy() 据此挡住补跑通知/重绘重建 body，
  //   body 万一仍被重建则按这个 unit 补闪。 ⛔整页兜底/找出相同不走这里，不会被误锁。
  noteMarkLocateFlashing(unit, 5200);
  // 🆕 串行化握手：定位（含 180ms 延迟校正）结束后回告主窗，主窗才滚自己的画面。
  //   280ms = 两层 rAF（≈32ms）+ 180ms 校正 + 余量；失败路径也照回，主窗不会干等。
  const jt = unit && unit.jumpToken;
  if (jt) {
    setTimeout(() => { ipcRenderer.invoke('gp-jump-done', { jumpToken: jt }).catch(() => {}); }, 280);
  }
  const el = noteFindUnitElement(unit);
  // 🆕 2027-01-02：定位命中折叠中的围栏 → 先展开再滚/闪（否则定位到隐形内容）；引擎在 view-sticky-rules.js
  if (el && el.closest && typeof gpFenceFoldExpandForLocate === 'function') gpFenceFoldExpandForLocate(el);
  const contentMode = !!(unit && unit.focus === 'content');
  // 🆕 防回归守卫：只接受真正的「小事件(群)」单元，绝不把 #body / #note 等容器当目标。
  //    ★ 手动点 focus:'content' 会命中 p/.ev-md-check-text 这类正文行，也要放行。
  const isRealUnit = !!el && el !== document.body &&
    el.id !== 'body' && el.id !== 'note' &&
    (contentMode || el.classList.contains('ev-md-check') || el.classList.contains('md-unit') || /^LI$/i.test(el.tagName || ''));
  if (!isRealUnit) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[便利贴] 无法定位到指定的小事件(群)，改闪整页细边提示；unit=', unit, ' 匹配到的元素=', el && (el.id || el.className || el.tagName));
    }
    noteFlashWholePage();
    return;
  }
  // ★ 手动点：滚到「清单显示的那一行正文」；带 unit 让滚动在目标被重绘替换时能重新解析
  if (contentMode) noteScrollToTop(el, unit);
  else if (unit && unit.name) noteScrollToTitle(el, unit.name);
  else noteScrollToCenter(el);
  // ⚠️ 闪烁必须延到「滚动落地」那一帧，并**重新查一次元素**：
  //    便利贴跳转常伴随 sticky-note-refresh / 翻页重绘竞态，旧 el 可能已被 innerHTML 换掉变成 detached——
  //    此时 scrollTop 照常会动（使用者看到「有滚动」），但 class 加在脱离文档的节点上**完全看不见**（11-08 回报）。
  const flashOnce = () => {
    const connected = (typeof el.isConnected === 'boolean') ? el.isConnected : document.body.contains(el);
    const fresh = connected ? el : noteFindUnitElement(unit);
    if (!fresh) {
      if (typeof console !== 'undefined' && console.warn) console.warn('[便利贴] 重绘后找不到目标单元；unit=', unit);
      noteFlashWholePage();
      return;
    }
    // ★ 重绘后换了节点 → 再按新节点滚一次，避免「闪对了但画面没动」
    if (contentMode && fresh !== el) noteScrollToTop(fresh, unit);
    if (typeof gpFenceFoldExpandForLocate === 'function') gpFenceFoldExpandForLocate(fresh);   // 🆕 2027-01-02：重绘后仍可能是折叠围栏
    flashUnit(fresh, contentMode);
  };
  requestAnimationFrame(() => { requestAnimationFrame(flashOnce); });
  // ★★ 返回定位专用补闪：三栏核心走异步 IPC，renderFlipPage / sticky-note-set / 180ms 校正
  //    都可能在上面两帧之后才换掉 DOM；此时第一次 class 加在旧节点上，画面完全不闪。
  //    240ms 再按同一个 unit 重查一次并重闪（仍闪同一行，不升级整块），保证返回一定看得到。
  setTimeout(flashOnce, 240);
}
// 🆕 2026-11-20：calendar 未开启时的本地 {NAME=X} 跳转。
//   只在【当前这张便利贴】里找同名围栏 → 滚到 NAME 徽标（标题）＋闪烁；
//   不唤起、不滚动 calendar，也就不会被重建主窗的状态推送抢走便利贴页/滚动。
function noteLocalNameJump(payload) {
  const name = String((payload && payload.name) || '').trim();
  const termName = String((payload && payload.termName) || '').trim();   // 🆕 2026-11-22：TERM 围栏本地定位
  if (!name && !termName) return;
  // ★ 本地名称/术语跳转也画信标：重置 dismiss + 绑定用户滚动收起（同 noteScrollFlashUnit 口径）
  noteLocateBeaconDismissed = false;
  noteBindLocateBeaconDismiss();
  const body = document.getElementById('body');
  if (!body) return;
  const want = name.toLowerCase();
  const wantTerm = termName.toLowerCase();
  const findNamed = () => {
    // 🆕 TERM 跳转：按 data-gp-term 找围栏（{list TERM} 花刮号胶囊本地定位）
    if (wantTerm) {
      const termed = Array.prototype.slice.call(body.querySelectorAll('.md-unit.is-gp[data-gp-term]'));
      const thit = termed.find((u) => String(u.getAttribute('data-gp-term') || '').trim().toLowerCase() === wantTerm);
      if (thit) return thit;
    }
    const named = Array.prototype.slice.call(body.querySelectorAll('.md-unit.is-gp[data-gp-name]'));
    const hit = named.find((u) => String(u.getAttribute('data-gp-name') || '').trim().toLowerCase() === want);
    if (hit) return hit;
    const badges = Array.prototype.slice.call(body.querySelectorAll('.gp-badge-name'));
    const badge = badges.find((b) => String(b.textContent || '').trim().toLowerCase().indexOf(want) >= 0);
    return badge ? (badge.closest('.md-unit.is-gp') || badge.closest('.md-unit')) : null;
  };
  const el = findNamed();
  const showName = termName || name;
  if (!el) {
    // 目标不在这张便利贴：明确告知，别让使用者以为点击失效。
    if (typeof showStickyRefreshFeedback === 'function') {
      showStickyRefreshFeedback('这张便利贴内没有「' + showName.slice(0, 18) + '」的围栏（Calendar 未开启）', true);
    }
    return;
  }
  // 挡住新开主窗可能带来的 apply-state / order-updated 重绘（与远端跳转同一套保护窗口）。
  noteMarkFocusActive(wantTerm ? { kind: 'block', termName: termName } : { kind: 'block', name: name });
  noteScrollToTitle(el, name, termName);
  // 闪烁要等滚动落地，并重查节点（refresh/重绘可能换掉旧 DOM）。
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const fresh = el.isConnected ? el : findNamed();
      if (fresh) flashUnit(fresh);
      else noteFlashWholePage();
    });
  });
}
// 🆕 跳转定位保护窗口：从便利贴点名称时主窗可能还没开，主进程会先 createWindow+loadFile；
//   新主窗起来后会推 sticky-note-apply-state / order-updated，把便利贴翻回「上次记忆页」并重设滚动
//   → 刚做好的跳转定位被毁，看起来像「便利贴刚被打开」。这段窗口内拒绝这类重绘抢画面。
let noteActiveFocus = null;
let noteActiveFocusUntil = 0;
// ★ 定位闪烁保护窗：闪一次 5 秒，这期间所有会重建 body 的动作（补跑通知的 renderFlipPage、
//   order-updated 静默重绘、apply-state 翻页）都必须让路，否则 class 挂在旧节点上 → 「闪一下就没了」。
//   与 noteActiveFocusUntil（1800ms，只护滚动落地）分开：闪烁时长更长，须单独覆盖到动画结束。
let noteLocateFlashUntil = 0;
// ★ 当前正在闪的定位 unit：body 被重建后按同一个 unit 重新 flashUnit（复用现有口径，不自造动画）。
let noteActiveFlashUnit = null;
function noteMarkLocateFlashing(unit, ms) {
  noteActiveFlashUnit = unit || null;
  noteLocateFlashUntil = Date.now() + (typeof ms === 'number' ? ms : 5200);
}
// 🆕 由便利贴唤起主窗（新建）期间锁住当前页：新窗的 sticky-note-sync → order-updated
//   会重建清单，若照旧重绘，当前页身份对不上时会被翻到别的贴（VIEW 贴 396/505）。
let noteWakeGuardUntil = 0;
ipcRenderer.on('sticky-note-hold-page', (e, p) => {
  noteWakeGuardUntil = Date.now() + (p && typeof p.ms === 'number' ? p.ms : 6000);
});
function noteMarkFocusActive(u) {
  noteActiveFocus = u || null;
  noteActiveFocusUntil = Date.now() + 1800;
}
function noteFocusBusy() {
  // ★ 加上「定位闪烁中」：5 秒动画跑完前不让补跑通知/重绘重建 body 抹掉闪烁。
  return !!(pendingFocusUnit || (noteActiveFocus && Date.now() < noteActiveFocusUntil) ||
    Date.now() < noteWakeGuardUntil || Date.now() < noteLocateFlashUntil);
}
function consumePendingFocusUnit() {
  if (!pendingFocusUnit) return;
  const u = pendingFocusUnit;
  pendingFocusUnit = null;
  noteMarkFocusActive(u);
  // 🆕 诊断：DevTools 里可确认主窗右击带来的 focusUnit 是否真的送达便利贴窗
  if (typeof console !== 'undefined' && console.log) console.log('[便利贴] 收到 focusUnit，准备滚动+闪烁：', u);
  // 等下一帧：确保 init/renderFlipPage 内的 restoreScrollPos 已完成，再滚动定位
  requestAnimationFrame(() => {
    // ★ 返回点自带三栏 → 与手动定位点设定同一条「名称+日期+行号」定位链；
    //   ⛔不再另发独立 IPC，仍只走 show-page → consume 这一条权威路径。
    if (u && u.restoreLocate) {
      noteLocateByFields(u.restoreLocate, { record: false }).catch(() => {});
      return;
    }
    noteScrollFlashUnit(u);
  });
}
// 同步「字体颜色 / 字重」选中态（菜单内色板 + 分段按钮）
function syncTextAppearance() {
  document.querySelectorAll('#textSwatches .sw').forEach(el => {
    el.classList.toggle('active', (el.getAttribute('data-color') || '') === (state.fontColor || STICKY_DEF_FG));
  });
  document.querySelectorAll('#mCfg .m-wbtn').forEach(b => {
    b.classList.toggle('active', (+b.getAttribute('data-w') || 400) === (state.fontWeight || 400));
  });
  syncCustomSwatchActive();
}
// 自选色圆点选中态：当前色不在固定色板内＝正用自选色 → 高亮对应彩虹圆点（蓝圈）
function syncCustomSwatchActive() {
  const bg = document.querySelector('#swatches .sw-custom');
  if (bg) bg.classList.toggle('active', !PALETTE.includes(state.color));
  const tx = document.querySelector('#textSwatches .sw-custom');
  if (tx) tx.classList.toggle('active', !TEXT_PALETTE.includes(state.fontColor));
}
function updateZoomInd() {
  const el = document.getElementById('zoomInd');
  if (el) el.textContent = Math.round((state.fontScale || 1) * 100) + '%';
}
function changeFontScale(delta) {
  state.fontScale = Math.max(0.5, Math.min(2.5, +((state.fontScale || 1) + delta).toFixed(2)));
  applyContentFont();
  updateZoomInd();
  persist();
}

// 显示模式：向主进程请求切换（分体 / 翻页）；主程式会按新模式重开全部便利贴（当前窗随之销毁）
function requestStickyDisplayMode(mode) {
  ipcRenderer.invoke('request-sticky-display-mode', { mode });
}
// 下拉菜单高亮当前显示模式
async function syncModeSeg() {
  let mode = 'split';
  try { const r = await ipcRenderer.invoke('sticky-note-mode'); mode = (r && r.mode) || 'split'; } catch (e) {}
  const s = document.getElementById('miModeSplit'), f = document.getElementById('miModeFlip');
  if (s) s.classList.toggle('active', mode === 'split');
  if (f) f.classList.toggle('active', mode === 'flip');
}
// 下拉菜单高亮当前内容模式（渲染 / 编辑）
function syncEditSeg() {
  const handle = document.getElementById('noteModeHandle');
  if (handle) {
    handle.textContent = editMode ? '▤' : '✎';
    handle.title = editMode ? '切换到渲染模式' : '切换到编辑模式';
    handle.setAttribute('aria-label', handle.title);
  }
  // 🔎 编辑模式正文换成 textarea，<mark> 无处可放 → 搜索那颗置灰（词与高亮都留着，回渲染模式照旧接着用）。
  //    挂在这里而不是 setEditMode 里：翻页 renderFlipPage 是裸改 editMode＝false，不走 setEditMode。
  noteSearchSetEnabled(!editMode);
}

// 读取当前事件（KEY/IDX）的原始 notes（正式档直接回读 calendar.md；外部 include 文件用主程式推来的 ref）
function getEventNotes() {
  const meta = refMeta.get(KEY);
  if (meta && typeof meta.notes === 'string') return meta.notes;
  const ev = sourceEvent(KEY);
  return ev ? (ev.notes || '') : '';
}
// 统一重渲染正文/标题/日期/标签（用主窗口渲染好的 HTML）：编辑→渲染切换时复用
async function renderNoteContent() {
  const ev = sourceEvent(KEY);
  const titleEl = document.getElementById('title');
  if (!ev) {
    titleEl.textContent = '(找不到该便利贴)';
    document.getElementById('meta').textContent = '';
    document.getElementById('tags').innerHTML = '';
    document.getElementById('body').innerHTML = '';
    return false;
  }
  let html = '', titleHtml = '';
  try {
    const res = (await ipcRenderer.invoke('sticky-note-html', { key: KEY, idx: IDX })) || {};
    noteSetBodyDocRev(res.docRev);
    html = (typeof res.html === 'string') ? res.html : '';
    titleHtml = (typeof res.titleHtml === 'string') ? res.titleHtml : '';
    rememberRefMeta(Object.assign({ key: KEY }, res));
  } catch (e) {}
  const tip = (ev && typeof ev.titleTip === 'string' && ev.titleTip) ? ev.titleTip : '';
  setStickyTitle(titleEl, titleHtml || null, ev.title, tip);
  // 🆕 移除 raw 原文兜底：html 缺失时留白，绝不以未渲染 Markdown 源呈现（如 "- [ ] 11111"）。
  // 🆕 同上：重設 innerHTML 會把 scrollTop 歸零，先記後還（也避免被節流存成 0）
  const bodyElKeep = document.getElementById('body');
  const keepScrollPos = bodyElKeep ? Math.max(0, Math.round(bodyElKeep.scrollTop)) : 0;
  noteSetBodyHtml(html);  // 折叠态已由主进程注入 HTML，无需回填
  noteApplyHighlight(); // 🆕 依當前定位詞重打高亮
  refreshNoteViewDisplay(); // 🆕 多段落 VIEW 便利贴：绑定（一次性事件委托）＋套用记忆的「顺序平铺／页签方式」与 active 段落
  if (keepScrollPos && bodyElKeep) bodyElKeep.scrollTop = keepScrollPos;
  syncUndoneChecksFilter();
  renderMeta(ev);
  renderTags(ev);
  return true;
}
// 🆕 多段落 VIEW 便利贴：套用记忆的「顺序平铺／页签方式」并显示 active 段落。
//   偏好按便利贴 key 记忆在 localStorage（vsr-display-mode:<key> / vsr-display-active:<key>）；
//   单段落或普通便利贴的 body 里没有 .vsr-display → 直接 no-op，零回归。
//   ⚠️ 关键：点击监听改成「挂在稳定的 #body 上、一次性事件委托」——body.innerHTML 被翻页（renderFlipPage）
//      或主进程推送刷新（applyNoteContent）重设后，监听也不会丢；旧写法把监听绑在瞬态 .vsr-display 上，
//      翻页重渲染后监听随 DOM 一起被销毁，导致桌面点「页签方式」毫无反应（手机端无翻页/刷新重渲染故正常）。
let noteViewDisplayBound = false;
// ★ 2026-12-31：只认「本张 VIEW 便利贴自己的正文根 .vsr-display」（#body 的直接子元素）。
//   {include SCHEDULE="VIEW标题"} / {menu} 懒渲染结果里的 .vsr-display 嵌在 .gp-include-box 等容器内，
//   ⛔不得当成 VIEW 贴自己的表头控件搬到 #vsrHead / #vsrTabs（刷新便利贴重设 body 后曾因此错位）。
function noteOwnViewDisplay() {
  if (typeof isViewNote !== 'function' || !isViewNote()) return null;
  const body = document.getElementById('body');
  const disp = body && body.querySelector('.vsr-display');
  return (disp && disp.parentElement === body) ? disp : null;
}
function applyNoteViewDisplay() {
  const disp = noteOwnViewDisplay();
  if (!disp) return;
  const key = (typeof KEY !== 'undefined' && KEY) ? KEY : '';   // 模块级 KEY＝当前便利贴 key，作 localStorage 命名空间
  const segCount = Math.max(0, parseInt(disp.getAttribute('data-segs') || '0', 10) || 0);
  const store = (typeof localStorage !== 'undefined') ? localStorage : null;
  const modeKey = 'vsr-display-mode:' + key, activeKey = 'vsr-display-active:' + key;
  let mode = (store && store.getItem(modeKey) === 'tabs') ? 'tabs' : 'flat';
  let active = 0;
  if (store) { const a = parseInt(store.getItem(activeKey), 10); if (isFinite(a) && a >= 0 && a < segCount) active = a; }
  disp.classList.toggle('vsr-mode-tabs', mode === 'tabs');
  disp.classList.toggle('vsr-mode-flat', mode !== 'tabs');
  // 🆕 页签栏可能被搬到标题栏 #vsrTabs（桌面），故 mode 类也同步到 #vsrTabs，驱动 .vsr-tabs-head 的显隐
  const head = document.getElementById('vsrHead');
  const tabsHead = document.getElementById('vsrTabs');
  if (tabsHead) { tabsHead.classList.toggle('vsr-mode-tabs', mode === 'tabs'); tabsHead.classList.toggle('vsr-mode-flat', mode !== 'tabs'); }
  // 🆕 只在「头部（#vsrHead 模式开关 + #vsrTabs 搬迁来的页签栏）＋本贴自己的 display 直属控件」范围内同步按钮态，
  //   ⛔不碰正文（含嵌套）include 结果框里的同名按钮。
  //   ⚠️ #vsrTabs 不可漏：placeViewDisplayToggleInHeader 把 .vsr-tabs 整体搬到这里后，
  //      页签按钮已不在 disp 内，漏了它会导致点击后 vsr-active 永不更新（第 0 颗始终硬编码选中、实际选中页签无高亮）。
  const ownControls = (sel) => {
    const inHeader = [head, tabsHead].reduce((acc, root) => {
      if (root && root.querySelectorAll) acc.push.apply(acc, Array.prototype.slice.call(root.querySelectorAll(sel)));
      return acc;
    }, []);
    const inDisp = Array.prototype.slice.call(disp.querySelectorAll(sel))
      .filter((el) => el.closest('.vsr-display') === disp);
    return inHeader.concat(inDisp);
  };
  ownControls('.vsr-mode-btn').forEach((b) => { b.classList.toggle('vsr-active', b.getAttribute('data-mode') === mode); });
  ownControls('.vsr-tab').forEach((t) => { t.classList.toggle('vsr-active', parseInt(t.getAttribute('data-seg'), 10) === active); });
  ownControls('.vsr-seg').forEach((s) => { s.classList.toggle('vsr-active', parseInt(s.getAttribute('data-seg'), 10) === active); });
}
function onBodyViewDisplayClick(e) {
  const t = e.target.closest && e.target.closest('.vsr-mode-btn, .vsr-tab');
  if (!t) return;
  const own = noteOwnViewDisplay();
  const inHeader = !!(t.closest && t.closest('#vsrHead, #vsrTabs'));
  if (inHeader && !own) return;
  const disp = inHeader ? own : (t.closest && t.closest('.vsr-display'));
  if (!disp) return;
  // include 结果框／懒渲染预览里的页签：复用 view-sticky-rules.js 同口径（本窗 gpViewDisplayOwnHandler=true 跳过其 document 委托）
  if (disp !== own) {
    const V = window.ViewStickyRules;
    if (V && typeof V.gpToggleIncludeViewDisplay === 'function') V.gpToggleIncludeViewDisplay(t);
    return;
  }
  const key = (typeof KEY !== 'undefined' && KEY) ? KEY : '';
  const store = (typeof localStorage !== 'undefined') ? localStorage : null;
  const segCount = Math.max(0, parseInt(disp.getAttribute('data-segs') || '0', 10) || 0);
  if (t.classList.contains('vsr-mode-btn')) {
    const mode = t.getAttribute('data-mode') === 'tabs' ? 'tabs' : 'flat';
    if (store) store.setItem('vsr-display-mode:' + key, mode);
  } else if (t.classList.contains('vsr-tab')) {
    const s = parseInt(t.getAttribute('data-seg'), 10);
    if (isFinite(s) && s >= 0 && s < segCount) { if (store) store.setItem('vsr-display-active:' + key, String(s)); }
  }
  applyNoteViewDisplay();
}
function bindNoteViewDisplayOnce() {
  if (noteViewDisplayBound) return;
  const note = document.getElementById('note');
  if (!note) return;
  // 🆕 挂在稳定的 #note 上（不是 #body）：模式切换控件可能被搬到标题栏 #vsrHead，
  //    #body 只覆盖正文，会漏掉头部控件；#note 是头部与正文共同的稳定祖先。
  note.addEventListener('click', onBodyViewDisplayClick);
  noteViewDisplayBound = true;
}
// 每次重设 body.innerHTML 后调用：确保监听已绑（一次性）且套用记忆的模式/active 段落
function refreshNoteViewDisplay() {
  bindNoteViewDisplayOnce();
  applyNoteViewDisplay();
  placeViewDisplayToggleInHeader(); // 🆕 桌面：把模式切换控件搬到标题栏下方（VIEW 徽标之下），腾出正文空间
  applyViewSortAfterRender();       // 🆕 VIEW 贴：重绘后统一归一化排序键 → 留存原序 → 套用 sortMode
}

// 🆕 桌面专属：把正文 .vsr-display 里的 .vsr-display-toggle（顺序平铺／页签方式）搬到标题栏 #vsrHead，
//   置于 VIEW 徽标右下方；手机端不调用此函数，控件留在正文。每次重渲染先清空 #vsrHead 再搬入新节点，
//   避免翻页/刷新重渲染产生重复控件。单段落／普通便利贴没有 .vsr-display → 整块隐藏。
function placeViewDisplayToggleInHeader() {
  const head = document.getElementById('vsrHead');
  const tabsHead = document.getElementById('vsrTabs');
  const disp = noteOwnViewDisplay();
  // 无多段落控件 → 两处表头控件整块隐藏并清空（避免翻页/刷新重渲染残留旧节点）
  if (!head) { /* noop */ } else if (!disp) { head.innerHTML = ''; head.style.display = 'none'; }
  if (!tabsHead) { /* noop */ } else if (!disp) { tabsHead.innerHTML = ''; tabsHead.className = 'vsr-tabs-head'; }
  if (!head || !disp) return;
  // 只取「直属本贴 display」的控件，⛔不误搬其内部嵌套 include 结果框的同名控件
  const ownFirst = (sel) => Array.prototype.slice.call(disp.querySelectorAll(sel))
    .find((el) => el.closest('.vsr-display') === disp) || null;
  // 🆕 模式切换控件（顺序平铺／页签方式）搬到 #vsrHead
  head.innerHTML = '';
  const toggle = ownFirst('.vsr-display-toggle');
  if (!toggle) { head.style.display = 'none'; }
  else { head.appendChild(toggle); head.style.display = 'flex'; }   // 节点整体搬移（委托监听挂在 #note 上，移出 #body 仍生效）
  // 🆕 段落页签栏（.vsr-tabs）搬到 #vsrTabs，使其像模式切换胶囊一样固定表头、滚动时不掉
  if (tabsHead) {
    tabsHead.innerHTML = '';
    const tabs = ownFirst('.vsr-tabs');
    if (!tabs) { tabsHead.className = 'vsr-tabs-head'; }   // 无页签（理论上多段落必有，保险）
    else { tabsHead.appendChild(tabs); }                    // 节点整体搬移；显隐由 applyNoteViewDisplay 同步的 mode 类驱动
  }
}
// 切换内容模式：edit=true 进编辑（textarea 填原始 notes）/ false 回渲染（重新取最新 HTML）
// ★ v344：进入编辑时，把编辑框滚到「渲染视图当前可见位置」对应的原文行。
function noteRenderedTopLine() {
  const body = document.getElementById('body');
  if (!body) return -1;
  const br = body.getBoundingClientRect();
  if (!br.height) return -1;
  const dots = Array.prototype.slice.call(body.querySelectorAll('.ev-md-edit[data-line], .ev-cb[data-line], .md-unit-edit[data-start]'));
  for (const d of dots) {
    const cs = window.getComputedStyle(d);
    // ★ v350：⛔不要过滤 opacity:0——编辑小圆点默认透明、hover 才显现；过滤掉会全部落空而退回比例法。
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = d.getBoundingClientRect();
    if (r.bottom < br.top + 4) continue;
    if (r.top > br.bottom) break;
    if (d.hasAttribute('data-line')) return +d.getAttribute('data-line');
    if (d.hasAttribute('data-start')) return +d.getAttribute('data-start');
  }
  return -1;
}
// ★ v347：位置对不上——比例锚点把渲染高度当成了原文行高，误差很大。
//   改为取渲染视图「当前最上方可见内容元素」的文字，去原文里精确找同一行。
function noteRenderedTopTextLine() {
  const body = document.getElementById('body');
  if (!body || !body.offsetHeight) return -1;
  const lines = String(getEventNotes() || '').split('\n');
  const cands = noteLineDomCandidates(body);
  const br = body.getBoundingClientRect();
  let el = null;
  for (const c of cands) {
    const r = c.getBoundingClientRect();
    if (r.bottom <= br.top + 4) continue;
    if (r.top >= br.bottom) break;
    el = c; break;
  }
  if (!el) return -1;
  const want = noteLineCompact(el.textContent || '');
  if (want.length < 2) return -1;
  for (let i = 0; i < lines.length; i += 1) {
    const got = noteLineCompact(lines[i]);
    if (!got) continue;
    if (got === want || (want.length >= 4 && want.indexOf(got) >= 0) ||
        (got.length >= 4 && got.indexOf(want) >= 0)) return i;
  }
  return -1;
}
// ★ v345：可见 data-line 锚点常常取不到（底部的编辑圆点被折叠/隐藏），滚动比例作兜底。
function noteRenderedScrollLine() {
  const body = document.getElementById('body');
  if (!body) return -1;
  const lines = String(getEventNotes() || '').split('\n');
  // ★ v349：用户明确要求——当前画面上「第一个可见编辑小圆点」的行号即定位依据，优先级最高。
  const anchor = noteRenderedTopLine();
  if (anchor >= 0) return anchor;
  const byText = noteRenderedTopTextLine();
  if (byText >= 0) return byText;
  const max = Math.max(0, body.scrollHeight - body.clientHeight);
  return max > 2 ? Math.round((body.scrollTop / max) * Math.max(0, lines.length - 1)) : 0;
}
// ★ 2026-12-16：双向切换「贴顶留白」的唯一口径（避免魔法数字 + 两方向不对称导致累积漂移）。
//   gotoEditLine(align='top') 减它、scrollRenderedToLine 减它、editAreaTopLine 反查加它 → 严格对称。
const NOTE_SCROLL_LEAD = 8;
// 🆕 2026-12-16：文本模式当前可见的「顶部原文行号」（noteRenderedScrollLine 的反向，供切回渲染模式用）。
//   优先用行号条的精确 lineTop 反查（含自动折行），再退回平均行高估算。
function editAreaTopLine() {
  const ea = document.getElementById('editArea');
  if (!ea) return -1;
  const top = Math.max(0, Math.round(ea.scrollTop));
  if (typeof editAreaGutter !== 'undefined' && editAreaGutter && typeof editAreaGutter.lineTop === 'function') {
    const n = String(ea.value || '').split('\n').length;
    let best = 0;
    for (let i = 0; i < n; i += 1) {
      const t = editAreaGutter.lineTop(i);
      if (typeof t !== 'number') break;
      // ★ 2026-12-16：容差与进入编辑的 lead 同口径（8px），否则第 L 行「露出 8px」被退回 L−1 → 每次切换漂移 1 行。
      if (t <= top + NOTE_SCROLL_LEAD) best = i; else break;
    }
    return best;
  }
  const cs = window.getComputedStyle(ea);
  const fs = parseFloat(cs.fontSize) || 13;
  const lh = cs.lineHeight;
  const lineH = (!lh || lh === 'normal') ? fs * 1.2
    : (String(lh).indexOf('px') >= 0 ? parseFloat(lh) : parseFloat(lh) * fs);
  return Math.max(0, Math.round((top - (parseFloat(cs.paddingTop) || 0)) / lineH));
}
// ★ v351：按行号跳转的唯一核心——光标落到该行 + 精确滚动，自动定位与右键菜单共用。
function editLineOffset(ta, line0) {
  const value = String(ta.value || '');
  let i = 0, ln = 0;
  while (i < value.length && ln < line0) { if (value[i] === '\n') ln += 1; i += 1; }
  return i;
}
function gotoEditLine(line0, focus, align) {
  const ea = document.getElementById('editArea');
  if (!ea || !Number.isFinite(+line0) || +line0 < 0) return false;
  const line = Math.min(+line0, String(ea.value || '').split('\n').length - 1);
  const pos = editLineOffset(ea, line);
  if (focus !== false) { try { ea.focus({ preventScroll: true }); } catch (_) { ea.focus(); } }
  try { ea.setSelectionRange(pos, pos); } catch (_) {}
  // ★ v354：先刷新行号条，让镜像算出每一行的真实像素顶端（含自动折行）。
  if (typeof refreshLineGutter === 'function') refreshLineGutter();
  const realTop = (typeof editAreaGutter !== 'undefined' && editAreaGutter.lineTop)
    ? editAreaGutter.lineTop(line) : -1;
  let targetTop;
  if (realTop >= 0) {
    targetTop = realTop;
  } else {
    const cs = window.getComputedStyle(ea);
    const fs = parseFloat(cs.fontSize) || 13;
    const lh = cs.lineHeight;
    const lineH = (!lh || lh === 'normal') ? fs * 1.2
      : (String(lh).indexOf('px') >= 0 ? parseFloat(lh) : parseFloat(lh) * fs);
    targetTop = (parseFloat(cs.paddingTop) || 0) + line * lineH;
  }
  // ★ 2026-12-16（对齐）：align==='top' 贴顶留 8px，与反向 scrollRenderedToLine 的 -8 同口径；
  //   默认（undefined/'cursor'）保留原 clientHeight*0.25 上方留白 → 右键跳行/行号点击手感不变。
  const lead = align === 'top' ? NOTE_SCROLL_LEAD : ea.clientHeight * 0.25;
  ea.scrollTop = Math.max(0, targetTop - lead);
  return true;
}
function scrollEditAreaToLine(line0, align) { return gotoEditLine(line0, false, align); }
// 🆕 2026-12-16：把渲染视图滚到「原文第 line0 行」对应元素顶部（scrollEditAreaToLine 的反向）。
//   复用手动定位的权威行→DOM 映射 noteManualLineUnit；两帧后执行，避开 renderNoteContent / restoreScrollPos 的 rAF 回写。
function scrollRenderedToLine(line0) {
  const body = document.getElementById('body');
  if (!body || !Number.isFinite(+line0) || +line0 < 0) return false;
  const lines = String(getEventNotes() || '').split('\n');
  const apply = () => {
    // DOM 可能被刷新换掉：每次都重新解析同一行锚点，掉了也不用旧节点。
    const el = noteManualLineUnit(body, line0, lines);
    if (!el || !el.isConnected) return;
    const bTop = body.getBoundingClientRect().top;
    const eTop = el.getBoundingClientRect().top;
    body.scrollTop = Math.max(0, body.scrollTop + (eTop - bTop) - NOTE_SCROLL_LEAD);
  };
  requestAnimationFrame(() => requestAnimationFrame(apply));
  return true;
}
// ★ v379：离开编辑模式的三选确认：save / discard / stay（Esc 与点背景＝stay）。
function noteAskExitEdit() {
  return new Promise((resolve) => {
    const ov = document.getElementById('noteExitEditDialog');
    if (!ov) { resolve(window.confirm('内容有未保存的改动。确定＝保存并退出；取消＝留在编辑') ? 'save' : 'stay'); return; }
    const done = (v) => {
      document.removeEventListener('keydown', esc, true);
      ov.classList.remove('show');
      ov.onclick = null;
      ov.querySelectorAll('[data-act]').forEach((b) => { b.onclick = null; });
      resolve(v);
    };
    ov.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => done(b.getAttribute('data-act')); });
    ov.onclick = (e) => { if (e.target === ov) done('stay'); };
    const esc = (e) => {
      if (e.key !== 'Escape' || !ov.classList.contains('show')) return;
      document.removeEventListener('keydown', esc, true);
      done('stay');
    };
    document.addEventListener('keydown', esc, true);
    ov.classList.add('show');
  });
}
async function setEditMode(edit) {
  // 🆕 VIEW 贴是「🔔 提醒」汇总投影，没有可写回的原文 → 编辑模式一律不进
  //    （左下角把手已由 CSS 收起，这里挡的是键盘／程式化调用等其他入口）
  if (edit && isViewNote()) return;
  const note = document.getElementById('note');
  const ea = document.getElementById('editArea');
  // 离开编辑模式前：有未保存改动 → 先确认（默认留在编辑模式，取消＝不丢改动）
  if (!edit && editMode && editDirty) {
    const choice = await noteAskExitEdit();
    if (choice === 'stay') { syncEditSeg(); return; }
    if (choice === 'save' && !await saveNoteEdit()) return;
    // discard：直接走下面的退出分支，editDirty 会在那里清掉，不写盘。
  }
  // ★ v344：先记下渲染视图当前可见的原文行（此时 body 仍可见），再进编辑。
  const enterTopLine = edit && !editMode ? noteRenderedScrollLine() : -1;
  // 🆕 2026-12-16（双向）：离开编辑前先记下 textarea 当前可见的原文行（此时编辑区仍可见）。
  const exitTopLine = !edit && editMode ? editAreaTopLine() : -1;
  // ★ 2026-12-05：同一时机快照渲染态编辑小圆点行号，供编辑态行号条反白圈示。
  if (edit && !editMode) noteEditDotLines = noteCollectEditDotLines();
  editMode = !!edit;
  if (editMode) {
    if (ea) { ea.value = getEventNotes(); applyContentFont(); ea.style.boxShadow = ''; }
    if (note) note.classList.add('editing');
    startGutterLoop();
    applyDoneFold();
    // ★ v346：⛔必须在 .editing 生效且折叠初始化完成后再设 scrollTop；
    //   隐藏元素上设 scrollTop 会被浏览器丢弃，显示后仍是第 1 行（v344/v345 实测无效的根因）。
    if (ea) { if (enterTopLine >= 0) scrollEditAreaToLine(enterTopLine, 'top'); else ea.scrollTop = 0; }
  } else {
    if (note) note.classList.remove('editing');
    editDirty = false;
    resetDoneFold();
    // 渲染模式：重新拉取最新渲染结果（编辑回写后已落盘 + 主程式刷新过，这里确保显示最新）
    // 🆕 2026-12-16（双向）：await 渲染完成后，把画面滚回离开编辑时 textarea 所在的那一行。
    //    ⚠️ 必须 await —— renderNoteContent 会重建 body.innerHTML，过早滚动会被冲掉。
    renderNoteContent().then(() => {
      if (exitTopLine >= 0) scrollRenderedToLine(exitTopLine);
    });
  }
  syncEditSeg();
}

// 🆕 手动保存（⌘S）：把 textarea 内容回写；正式档 → calendar.md，外部 include 文件 → 该来源文件
let editSavePending = false;
async function saveNoteEdit() {
  const ea = document.getElementById('editArea');
  if (!ea || editSavePending) return false;
  editSavePending = true;
  const fullNotes = doneFoldCurrentText();   // 折叠中：把隐藏行按原锚点合并回全文再落盘
  let result;
  try {
    result = await ipcRenderer.invoke('sticky-note-save-edit', { key: KEY, idx: IDX, notes: fullNotes, src: SRC_FILE });
  } catch (error) {
    window.alert('保存便利贴失败：' + (error && error.message ? error.message : error));
    editSavePending = false;
    return false;
  }
  editSavePending = false;
  if (!result || !result.success) {
    window.alert('保存便利贴失败：' + ((result && result.error) || '主进程未确认保存'));
    return false;
  }
  // 本地缓存同步（外部 include 文件不走本地 calendar.md，重进编辑要能读回刚写的内容）
  const cached = refMeta.get(KEY);
  if (cached) cached.notes = fullNotes;
  refreshDoneFoldAfterSave();
  editDirty = false;
  markEditDirty(false);
  return true;
}
// 未保存状态提示：用编辑框内圈描边表示（不新增 DOM，保持画面干净）
//   红框＝有未保存改动；按 ⌘S 后转绿框，1.6 秒后自动淡出
let dirtyTimer = null;
function markEditDirty(on) {
  const ea = document.getElementById('editArea');
  if (!ea) return;
  if (dirtyTimer) { clearTimeout(dirtyTimer); dirtyTimer = null; }
  if (on) {
    ea.title = '有未保存的改动 —— 按 ⌘S（Windows 为 Ctrl+S）保存';
    ea.style.boxShadow = 'inset 0 0 0 1px rgba(220,38,38,.55)';
  } else {
    ea.title = '已保存到 ' + (SRC_FILE || 'calendar.md');
    ea.style.boxShadow = 'inset 0 0 0 1px rgba(34,197,94,.5)';
    dirtyTimer = setTimeout(() => { if (ea) ea.style.boxShadow = ''; dirtyTimer = null; }, 1600);
  }
}

// 🆕 编辑模式：左侧「只读」行号边条（做法参考 todo 编辑器的 #taskText 边条）
//  · 行号只显示、不可编辑（pointer-events:none），是编辑器的固有装饰（空文档也算 1 行）。
//  · 用离屏 mirror（与 editArea 同排版）量出每个逻辑行的纵向起点，故折行后行号仍精确对齐。
//  · rAF 轮询仅在编辑模式可见时运行：捕获一切值变化（输入/插入/撤销/JS 改值）与滚动，无需逐处挂钩。
function isEditAreaVisible() {
  const note = document.getElementById('note');
  const ea = document.getElementById('editArea');
  if (!note || !ea) return false;
  return note.classList.contains('editing') && ea.offsetParent !== null;
}
// ★ 2026-12-05：进入编辑前，从「渲染画面」快照编辑小圆点所在的原文行号。
//   .ev-md-edit[data-line] / .md-unit-edit[data-start] 都是 0-based；这里统一存 1-based，
//   与行号条 label / doneFoldLabel 同口径。⛔不收 .ev-cb（那是 checkbox 本体，不是编辑小圆点）。
function noteCollectEditDotLines() {
  const out = new Set();
  noteEditDotSeqMap = new Map();   // 🆕 每次快照重建，避免离开编辑后残留旧项次
  const body = document.getElementById('body');
  if (!body || !body.querySelectorAll) return out;
  const dots = body.querySelectorAll('.ev-md-edit[data-line], .md-unit-edit[data-start]');
  Array.prototype.forEach.call(dots, (d) => {
    const cs = window.getComputedStyle ? window.getComputedStyle(d) : null;
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return;
    const raw = d.hasAttribute('data-line') ? d.getAttribute('data-line') : d.getAttribute('data-start');
    const n0 = parseInt(String(raw == null ? '' : raw), 10);
    if (!Number.isInteger(n0) || n0 < 0) return;
    const line1 = n0 + 1;
    out.add(line1);
    // 🆕 项次来源：优先按钮 data-gp-seq，退回可见角标实体文字 .gp-edit-seq-text
    const seqRaw = d.getAttribute('data-gp-seq');
    const seqTextEl = d.querySelector ? d.querySelector('.gp-edit-seq-text') : null;
    const seqRaw2 = seqTextEl ? seqTextEl.textContent : '';
    const seq = parseInt(String(seqRaw != null && seqRaw !== '' ? seqRaw : seqRaw2), 10);
    if (Number.isInteger(seq) && seq > 0) noteEditDotSeqMap.set(line1, seq);
  });
  return out;
}
// 行号条 decorate：把快照命中的行号圈起来并反白显示。
function noteDotLineRender(context) {
  const inner = context && context.inner;
  if (!inner || !inner.querySelectorAll) return;
  const nums = inner.querySelectorAll('.gutter-num');
  Array.prototype.forEach.call(nums, (n) => {
    const raw = n._label != null ? n._label : n.textContent;
    const line = parseInt(String(raw == null ? '' : raw).trim(), 10);
    const isDot = Number.isInteger(line) && !!(noteEditDotLines && noteEditDotLines.has(line));
    n.classList.toggle('is-dot', isDot);
    // 🆕 2026-12-16：圈号旁角标显示渲染态段落项次（池化节点用 data 属性 + CSS ::after，避开 textContent 覆盖）
    const seq = isDot && noteEditDotSeqMap ? noteEditDotSeqMap.get(line) : 0;
    const seqAttr = seq > 0 ? String(seq) : '';
    if ((n.getAttribute('data-seq') || '') !== seqAttr) {
      if (seqAttr) n.setAttribute('data-seq', seqAttr);
      else n.removeAttribute('data-seq');
    }
  });
}
// ── 行号边条工厂（本窗体与主窗体各持一份同名实现，算法一致）───────────────────────
//  · 行号是编辑器的固有装饰，不是内容的附属：文档为空时 ''.split('\n') 得到 [''] → 恒有第 1 行。
//  · 离屏 mirror 常驻 DOM（不再每次 append/remove）＋ 镜像行与行号节点池化：
//    一次调用里「写」全在前、「读」集中在 offsetTop 那一批 → 每帧只强制排版一次，
//    打字延迟随行数线性而非平方增长。
//  · 改边条宽 → textarea 重排后，clientWidth 是同一趟读到的新值，mirror 立刻按新宽量测，
//    故不需要旧的 _settling 二次 rAF 复检（那趟复检会让行号滞后一帧、旧行号残留可见）。
function createLineGutter(cfg) {
  function els() {
    return {
      ta: document.getElementById(cfg.taId),
      gutter: document.getElementById(cfg.gutterId),
      inner: document.getElementById(cfg.innerId),
    };
  }
  let mirror = null;
  const mirrorLines = [];
  const mirrorTexts = [];
  const nums = [];
  let layoutKey = '';
  let lhApplied = '';
  let raf = null;
  let lastSig = null;
  let lastScrollTop = null;
  let lastTops = null;   // ★ v354：镜像逐行真实像素位置（含自动折行），供按行号滚动复用

  function lineHeightPx(cs) {
    const lh = cs.lineHeight;
    const fs = parseFloat(cs.fontSize) || 12;
    if (!lh || lh === 'normal') return fs * 1.2;
    if (lh.indexOf('px') >= 0) return parseFloat(lh);
    return parseFloat(lh) * fs; // 无量纲数值（如 1.5）→ ×字号
  }
  function ensureMirror() {
    if (mirror) return mirror;
    const m = document.createElement('div');
    m.setAttribute('aria-hidden', 'true');
    // height:0 ＋ overflow:hidden → 常驻离屏量测盒，绝不把文档撑出滚动条
    m.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none;height:0;overflow:hidden';
    document.body.appendChild(m);
    mirror = m;
    return m;
  }
  function syncScroll(ta, inner) {
    inner.style.transform = 'translateY(' + (-ta.scrollTop) + 'px)';
  }

  // ★ v364：不可见时清掉残留行号与预留宽度，避免「首次打开空白、之后再打开残留旧数字」。
  function clearRender(e) {
    if (!e) return;
    if (e.inner && e.inner.childNodes.length) { e.inner.textContent = ''; nums.length = 0; }
    if (e.gutter) { e.gutter.style.display = 'none'; e.gutter.style.width = '0px'; }
    if (e.ta) e.ta.style.marginLeft = '';
    lastTops = null;
  }
  function refresh() {
    const e = els();
    if (!e.ta || !e.gutter || !e.inner) return;
    if (!cfg.visible(e)) { clearRender(e); return; }
    const ta = e.ta, gutter = e.gutter, inner = e.inner, m = ensureMirror();
    if (gutter.style.display === 'none') gutter.style.display = '';
    const cs = getComputedStyle(ta);
    const lhStr = lineHeightPx(cs) + 'px';
    const lines = ta.value.replace(/\r/g, '').split('\n');

    // 边条宽度用 ch（按边条自己的小字号）；textarea 的留白必须换成边条的实际像素宽，
    // 否则同一个 'calc(Nch + Mpx)' 字符串按正文大号字重新解析，两者会错开约 2px。
    // count：折叠时行号按原文编号（1,2,5…），宽度须按原文档总行数算，避免展开/折叠时边条抖宽。
    const totalLines = cfg.count ? Math.max(lines.length, cfg.count()) : lines.length;
    const targetWidth = 'calc(' + (String(totalLines).length + 1) + 'ch + ' + cfg.chrome + 'px)';
    if (gutter.style.width !== targetWidth) gutter.style.width = targetWidth;
    const marginPx = gutter.offsetWidth + 'px';
    if (ta.style.marginLeft !== marginPx) ta.style.marginLeft = marginPx;

    // mirror 与 textarea 同排版（含 padding），只在版签变化时重写 cssText，避免每帧改样式引发重排。
    // 镜像宽度取 textarea 内部宽度（clientWidth，box-sizing:border-box）→ 折行起点逐像素对齐。
    const cw = Math.max(1, ta.clientWidth);
    const key = [cw, cs.fontFamily, cs.fontSize, cs.fontWeight, cs.letterSpacing, cs.lineHeight,
      cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft, cs.tabSize || '8'].join('|');
    if (key !== layoutKey) {
      layoutKey = key;
      m.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none;' +
        'height:0;overflow:hidden;box-sizing:border-box;margin:0;border:0;' +
        'white-space:pre-wrap;word-break:break-word;overflow-wrap:break-word;' +
        'width:' + cw + 'px;' +
        'padding-top:' + cs.paddingTop + ';padding-right:' + cs.paddingRight +
        ';padding-bottom:' + cs.paddingBottom + ';padding-left:' + cs.paddingLeft + ';' +
        'font-family:' + cs.fontFamily + ';font-size:' + cs.fontSize + ';font-weight:' + cs.fontWeight +
        ';letter-spacing:' + cs.letterSpacing + ';line-height:' + cs.lineHeight +
        ';tab-size:' + (cs.tabSize || '8');
    }

    // 写阶段①：镜像行数增删 ＋ 只替换内容真的变了的行
    while (mirrorLines.length > lines.length) { mirrorTexts.pop(); m.removeChild(mirrorLines.pop()); }
    while (mirrorLines.length < lines.length) {
      const d = document.createElement('div');
      m.appendChild(d);
      mirrorLines.push(d);
      mirrorTexts.push(null);
    }
    for (let i = 0; i < lines.length; i++) {
      if (mirrorTexts[i] !== lines[i]) {
        mirrorTexts[i] = lines[i];
        // 空行必须占 1 行高：完全没有文字的行盒高度为 0，补一个换行符才有行高
        mirrorLines[i].textContent = lines[i] === '' ? '\n' : lines[i];
      }
    }

    // 读阶段：上面全是写，第一次 offsetTop 才强制排版，之后是纯读 → 每次调用只排版一次
    const tops = new Array(lines.length);
    for (let i = 0; i < lines.length; i++) tops[i] = mirrorLines[i].offsetTop;
    lastTops = tops;

    // 写阶段②：行号节点池化复用（inner 若被外部重建过，池里的引用已失效 → 连容器一起清空重来，
    //           只丢引用会让旧行号变成留在边条里的孤儿节点、行数越滚越多）
    if (nums.length && nums[0].parentNode !== inner) { inner.textContent = ''; nums.length = 0; }
    while (nums.length > lines.length) inner.removeChild(nums.pop());
    while (nums.length < lines.length) {
      const n = document.createElement('div');
      n.className = 'gutter-num';
      inner.appendChild(n);
      nums.push(n);
    }
    const lhChanged = lhStr !== lhApplied;
    if (lhChanged) lhApplied = lhStr;
    for (let i = 0; i < nums.length; i++) {
      const n = nums[i];
      const top = tops[i] + 'px';
      if (n._top !== top) { n._top = top; n.style.top = top; }
      if (lhChanged) { n.style.height = lhStr; n.style.lineHeight = lhStr; }
      const label = cfg.label ? String(cfg.label(i)) : String(i + 1);
      if (n._label !== label) { n._label = label; n.textContent = label; }
    }

    syncScroll(ta, inner);
    if (cfg.decorate) cfg.decorate({ ta: ta, gutter: gutter, inner: inner, lines: lines, tops: tops, lh: lhStr });
  }

  // 版签＝内容 + 尺寸 + 字号/行高/内边距：拖拽改窗体尺寸、菜单缩放字号、换主题都可能改排版，
  // 值没变也一样要重建（否则边条会按旧折行结果排版）。
  function signature(ta) {
    const cs = getComputedStyle(ta);
    return ta.value + '\0' + ta.clientWidth + 'x' + ta.clientHeight + 'x' +
      cs.fontSize + '/' + cs.lineHeight + '/' + cs.paddingLeft + '/' + cs.paddingTop;
  }
  function tick() {
    const e = els();
    // ★ v364：离开可见状态先清空残留，再停轮询（否则下次打开会短暂看到上一次的数字）。
    if (!e.ta || !cfg.visible(e)) { clearRender(e); raf = null; return; }
    const sig = signature(e.ta);
    if (sig !== lastSig) {
      lastSig = sig;
      lastScrollTop = e.ta.scrollTop;
      refresh();
    } else if (e.ta.scrollTop !== lastScrollTop) {
      lastScrollTop = e.ta.scrollTop;
      syncScroll(e.ta, e.inner);
    }
    raf = requestAnimationFrame(tick);
  }

    // ── 🆕 2027-01-01：花刮号配对高亮（matching delimiters，可选 cfg.bracket）────────────
  //  · 光标落在一个 { [ ( 上（或紧贴其另一半右侧）→ 同时高亮它与配对的另一半；支持嵌套；
  //    「"…" 同行成对」的引号段整段跳过，避免引号里的花刮号干扰配对；配不上时当前符号标红。
  //  · 复用行号条同款「离屏 mirror」量测口径：独立 mirror 逐行 div（与 textarea 完全同排版），
  //    Range 字符矩形得到 (x,y)，画进盖在 textarea 上的 .gp-bracket-overlay（pointer-events:none，
  //    与行号条 wrap 同锚定位）；层随 ta.scrollTop 平移，与 syncScroll 同口径。
  //  · 自持 rAF 轮询（签名＝版签+内容+光标+滚动），未传 cfg.bracket 时整套零开销（主窗/LITE 实例不传）。
  function gpQuoteOpensSameLine(text, i) {
    const nl = text.indexOf('\n', i + 1);
    const end = (nl === -1) ? text.length : nl;
    const q = text.indexOf('"', i + 1);
    return q !== -1 && q < end;
  }
  function gpFindBracketMatch(text, caret) {
    const OPEN = { '{': '}', '[': ']', '(': ')' };
    const CLOSE = {'}': '{', ']': '[', ')': '(' };
    const n = text.length;
    let idx = -1;
    const right = caret < n ? text.charAt(caret) : '';
    const left = caret > 0 ? text.charAt(caret - 1) : '';
    if (OPEN[right] || CLOSE[right]) idx = caret;
    else if (OPEN[left] || CLOSE[left]) idx = caret - 1;
    if (idx < 0) return null;
    const ch = text.charAt(idx);
    if (OPEN[ch]) {
      let depth = 0;
      for (let i = idx; i < n; i++) {
        const c = text.charAt(i);
        if (c === '"' && gpQuoteOpensSameLine(text, i)) { i = text.indexOf('"', i + 1); continue; }
        if (c === ch) depth++;
        else if (c === OPEN[ch]) { depth--; if (depth === 0) return { a: idx, b: i }; }
      }
      return { a: idx, b: -1 };
    }
    let depth = 0;
    for (let i = idx; i >= 0; i--) {
      const c = text.charAt(i);
      if (c === '"') {
        const ls = text.lastIndexOf('\n', i - 1) + 1;
        const prev = text.lastIndexOf('"', i - 1);
        if (prev !== -1 && prev >= ls) { i = prev; continue; }
      }
      if (c === ch) depth++;
      else if (c === CLOSE[ch]) { depth--; if (depth === 0) return { a: i, b: idx }; }
    }
    return { a: idx, b: -1 };
  }
  // 🆕 2027-01-01：嵌套缩进参考线（可选 cfg.indent）——扫描全文 {} 配对，输出每个花刮号的深度与配对位置；
  //   引号跳过与 gpFindBracketMatch 完全同口径（"…" 同行成对整段跳过）；孤立右括号无配对不画。
  function gpIndentScan(text) {
    const toks = [];
    const stack = [];
    const n = text.length;
    for (let i = 0; i < n; i++) {
      const c = text.charAt(i);
      if (c === '"' && gpQuoteOpensSameLine(text, i)) { i = text.indexOf('"', i + 1); continue; }
      if (c === '{') { stack.push(i); toks.push({ i: i, depth: stack.length, close: false, match: -1 }); }
      else if (c === '}') {
        if (!stack.length) continue;
        const o = stack.pop();
        toks.push({ i: i, depth: stack.length + 1, close: true, match: o });
        for (let k = toks.length - 2; k >= 0; k--) { if (toks[k].i === o) { toks[k].match = i; break; } }
      }
    }
    return toks;
  }
  // 配对高亮子系统：自持 mirror / overlay / rAF，与行号条 tick 互不干扰
  let bMirror = null, bLineEls = [], bLineTexts = [], bLayoutKey = '';
  let bOverlay = null, bLayer = null, bMarks = [];
  let bRaf = null, bSig = null;
  function bEnsureMirror() {
    if (bMirror) return bMirror;
    const m = document.createElement('div');
    m.setAttribute('aria-hidden', 'true');
    m.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none;height:0;overflow:hidden';
    document.body.appendChild(m);
    bMirror = m;
    return m;
  }
  function bMirrorCss(cs, cw) {
    const m = bEnsureMirror();
    m.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none;' +
      'height:0;overflow:hidden;box-sizing:border-box;margin:0;border:0;' +
      'white-space:pre-wrap;word-break:break-word;overflow-wrap:break-word;' +
      'width:' + cw + 'px;' +
      'padding-top:' + cs.paddingTop + ';padding-right:' + cs.paddingRight +
      ';padding-bottom:' + cs.paddingBottom + ';padding-left:' + cs.paddingLeft + ';' +
      'font-family:' + cs.fontFamily + ';font-size:' + cs.fontSize + ';font-weight:' + cs.fontWeight +
      ';letter-spacing:' + cs.letterSpacing + ';line-height:' + cs.lineHeight +
      ';tab-size:' + (cs.tabSize || '8');
    // ★ 2027-01-01 修复：版式变化（改宽/改字号）重建 mirror 时，必须把旧的行节点真的从 DOM 清掉，
    // 否则旧行残留会让后续所有 offset/rect 整体下移（池化数组清空 ≠ DOM 清空）
    while (m.firstChild) m.removeChild(m.firstChild);
    bLineEls = []; bLineTexts = [];
  }
  function bEnsureOverlay(ta) {
    if (bOverlay && bOverlay._ta === ta) return bOverlay;
    if (bOverlay && bOverlay.parentNode) bOverlay.parentNode.removeChild(bOverlay);
    bMarks = [];
    const ov = document.createElement('div');
    ov.className = 'gp-bracket-overlay';
    ov.setAttribute('aria-hidden', 'true');
    const layer = document.createElement('div');
    layer.className = 'gp-bracket-layer';
    ov.appendChild(layer);
    ov._ta = ta; ov._layer = layer;
    ta.parentNode.appendChild(ov);   // .tl-text-gutter-wrap 是 position:relative → 与 textarea 同锚
    bOverlay = ov; bLayer = layer;
    return ov;
  }
  function bClearMarks() {
    for (let i = 0; i < bMarks.length; i++) {
      const m = bMarks[i];
      if (m && m.parentNode) m.parentNode.removeChild(m);
    }
    bMarks = [];
  }
  function bTickLoop() {
    const e = els();
    const ta = e.ta;
    const B = cfg.bracket, I = cfg.indent;
    const bOn = !!(B && typeof B.enabled === 'function' && B.enabled());
    const iOn = !!(I && typeof I.enabled === 'function' && I.enabled());
    const active = !!(ta && ta.offsetParent && (bOn || iOn));
    if (!active) {
      if (bMarks.length || (bOverlay && bOverlay.style.display !== 'none')) {
        bClearMarks();
        if (bOverlay) bOverlay.style.display = 'none';
      }
      bSig = null;
      bRaf = null;
      return;
    }
    const cs = getComputedStyle(ta);
    const cw = Math.max(1, ta.clientWidth);
    const key = [cw, cs.fontFamily, cs.fontSize, cs.fontWeight, cs.letterSpacing, cs.lineHeight,
      cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft, cs.tabSize || '8'].join('|');
    const sig = key + '\0' + ta.value + '\0' + ta.selectionStart + '-' + ta.selectionEnd + '\0' + ta.scrollTop;
    if (sig === bSig) { bRaf = requestAnimationFrame(bTickLoop); return; }
    bSig = sig;
    const ov = bEnsureOverlay(ta);
    ov.style.display = '';
    ov.style.left = ta.offsetLeft + 'px';
    ov.style.top = ta.offsetTop + 'px';
    ov.style.width = cw + 'px';
    ov.style.height = Math.max(1, ta.clientHeight) + 'px';
    if (key !== bLayoutKey) { bLayoutKey = key; bMirrorCss(cs, cw); }
    // ★ 2027-01-01 修复：层固定在 (0,0)，mark 直接用「字符 rect − mirror 盒」定位（含 padding），
    // 折行后的视觉行 y 由 rect.top 决定，不再用 lineEl.offsetTop（那是逻辑行顶 → 折行必错位）
    bLayer.style.left = '0px';
    bLayer.style.top = '0px';
    bLayer.style.transform = 'translateY(' + (-ta.scrollTop) + 'px)';
    // mirror 行同步（池化，只重写内容变了的行——与行号条 mirror 同口径）
    const lines = ta.value.replace(/\r/g, '').split('\n');
    while (bLineEls.length > lines.length) { bLineTexts.pop(); bMirror.removeChild(bLineEls.pop()); }
    while (bLineEls.length < lines.length) {
      const d = document.createElement('div');
      bMirror.appendChild(d);
      bLineEls.push(d); bLineTexts.push(null);
    }
    for (let i = 0; i < lines.length; i++) {
      if (bLineTexts[i] !== lines[i]) {
        bLineTexts[i] = lines[i];
        bLineEls[i].textContent = (lines[i] === '') ? '\n' : lines[i];
      }
    }
    bClearMarks();
    // starts＝每逻辑行全文偏移、mr＝mirror 盒 rect、rectAt＝单字符矩形（配对高亮与缩进线共用），
    // 字符 rect 是视口坐标：以 mirror 盒 rect 为基准直接相减（含 padding，且自动跟随折行后的视觉行）
    const starts = new Array(lines.length);
    let acc = 0;
    for (let i = 0; i < lines.length; i++) { starts[i] = acc; acc += lines[i].length + 1; }
    const mr = bMirror.getBoundingClientRect();
    function rectAt(idx) {
      let lo = 0, hi = lines.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= idx) lo = mid; else hi = mid - 1; }
      const li = lo, col = idx - starts[lo];
      const lineEl = bLineEls[li];
      if (!lineEl || !lineEl.firstChild) return null;
      if (col < 0 || col + 1 > lineEl.firstChild.length) return null;
      try {
        const r = document.createRange();
        r.setStart(lineEl.firstChild, col); r.setEnd(lineEl.firstChild, col + 1);
        const rect = r.getBoundingClientRect();
        return (rect && rect.width) ? rect : null;
      } catch (err) { return null; }
    }
    function markAt(idx, missing, cls) {
      const rect = rectAt(idx);
      if (!rect) return;
      const sp = document.createElement('span');
      sp.className = cls || ('gp-bracket-mark' + (missing ? ' is-missing' : ''));
      sp.style.left = (rect.left - mr.left) + 'px';
      sp.style.top = (rect.top - mr.top) + 'px';
      sp.style.width = rect.width + 'px';
      sp.style.height = rect.height + 'px';
      bLayer.appendChild(sp);
      bMarks.push(sp);
    }
    // 🆕 配对数字徽标：钉在括号字符的右上角（上半行空隙），配对两端同号同色
    function badgeAt(idx, label, cls) {
      const rect = rectAt(idx);
      if (!rect) return;
      const sp = document.createElement('span');
      sp.className = cls;
      sp.textContent = label;
      sp.style.left = (rect.right - mr.left + 1) + 'px';
      sp.style.top = (rect.top - mr.top - 2) + 'px';
      bLayer.appendChild(sp);
      bMarks.push(sp);
    }
    const m = ((bOn || iOn) ? gpFindBracketMatch(ta.value, ta.selectionStart) : null);
    if (m && bOn) {
      markAt(m.a, m.b < 0);
      if (m.b >= 0) markAt(m.b, false);
    }
    // 🆕 2027-01-01：花刮号配对数字徽标（cfg.indent）——每对配对 { } 的右上角各标一枚小数字徽标，
    //   两端数字相同（数字＝嵌套深度，1＝最外层），颜色按深度 6 色循环；⛔不画参考线/不叠底色块。
    //   全部进 bMarks，随 overlay 显隐；>30 层不画、>300 组配对不再续画（防画爆）。
    if (iOn && lines.length) {
      const toks = gpIndentScan(ta.value);
      let drawn = 0;
      for (let k = 0; k < toks.length; k++) {
        const t = toks[k];
        if (t.close || t.match < 0 || t.depth > 30) continue;
        if (++drawn > 300) break;
        const cls = 'gp-indent-badge gp-indent-d' + (((t.depth - 1) % 6) + 1);
        badgeAt(t.i, String(t.depth), cls);
        badgeAt(t.match, String(t.depth), cls);
      }
      // ★ 游标落在某个配对定界符上 → 该对两端按配对深度色高亮（与徽标同色系、加重底色＋描边，
      //   比「{} 配对高亮」的金色更醒目；该开关关着也生效）。仅 {} 配对有深度，[ ( 交给金色高亮。
      if (m) {
        let pd = 0;
        for (let k = 0; k < toks.length; k++) {
          if (toks[k].i === m.a || toks[k].i === m.b) { pd = toks[k].depth; break; }
        }
        if (pd > 0 && pd <= 30) {
          const pcls = 'gp-indent-pair gp-indent-d' + (((pd - 1) % 6) + 1);
          markAt(m.a, false, pcls);
          if (m.b >= 0) markAt(m.b, false, pcls);
        }
      }
    }
    // ★ 2027-01-01 修复：bClearMarks 不再藏 overlay；这里按是否有 mark 决定显隐
    //（此前 bClearMarks 把刚设的 display:'' 又盖成 none → 整层 display:none，完全看不到效果）
    ov.style.display = bMarks.length ? '' : 'none';
    bRaf = requestAnimationFrame(bTickLoop);
  }
  function bracketStart() {
    if (!cfg.bracket && !cfg.indent) return;   // 未启用 bracket/indent 的实例（主窗/LITE）零开销
    if (bRaf == null) { bSig = null; bRaf = requestAnimationFrame(bTickLoop); }
  }
  if (cfg.bracket || cfg.indent) {
    const bTa0 = els().ta;
    if (bTa0) ['input', 'click', 'keyup', 'focus', 'scroll', 'select'].forEach(function (ev) {
      bTa0.addEventListener(ev, bracketStart);
    });
  }

return {
    refresh: refresh,
    // ★ v354：返回原文行的真实像素顶端（已计入折行），⛔不要用 行号×行高 估算。
    lineTop: function (i) { return lastTops && Number.isFinite(lastTops[i]) ? lastTops[i] : -1; },
    start: function () {
      bracketStart();
      if (raf == null) {
        lastSig = null;
        lastScrollTop = null;
        raf = requestAnimationFrame(tick);
      }
    },
    invalidate: function () { lastSig = null; },
    bracketRefresh: bracketStart,
  };
}

// ── 🆕 2027-01-01：花刮号配对高亮开关（matching delimiters）────────────────────
//  · 两枚编辑框（#editArea / #addCheckInput）共用同一开关；状态存 localStorage
//    （vsr-bracket-match，便利贴窗独立 origin 不串台），默认开启；
//    UI＝#editBracketChip（编辑框右上 chip）＋ #bracketMatchButton（区块浮层操作行按钮）。
let noteBracketMatchOn = true;
try { noteBracketMatchOn = localStorage.getItem('vsr-bracket-match') !== '0'; } catch (e) { /* 隐私模式等：按默认开 */ }
function noteSyncBracketUi() {
  const pressed = noteBracketMatchOn ? 'true' : 'false';
  ['editBracketChip', 'bracketMatchButton'].forEach(function (id) {
    const el = document.getElementById(id);
    if (el) el.setAttribute('aria-pressed', pressed);
  });
}
function noteSetBracketMatch(on) {
  noteBracketMatchOn = !!on;
  try { localStorage.setItem('vsr-bracket-match', on ? '1' : '0'); } catch (e) { /* 写失败只影响记忆，不改本次状态 */ }
  noteSyncBracketUi();
  if (typeof editAreaGutter !== 'undefined' && editAreaGutter && editAreaGutter.bracketRefresh) editAreaGutter.bracketRefresh();
  if (typeof addCheckGutter !== 'undefined' && addCheckGutter && addCheckGutter.bracketRefresh) addCheckGutter.bracketRefresh();
}
noteSyncBracketUi();
// ── 🆕 2027-01-01：花刮号配对数字徽标开关（cfg.indent，与配对高亮同口径）────────────
//  · 两枚编辑框共用；状态存 localStorage（vsr-indent-guides，便利贴窗独立 origin 不串台），默认开启；
//    UI＝#editIndentChip（编辑框右上 chip，配对 chip 下方）＋ #indentGuidesButton（区块浮层操作行按钮）。
let noteIndentGuidesOn = true;
try { noteIndentGuidesOn = localStorage.getItem('vsr-indent-guides') !== '0'; } catch (e) { /* 隐私模式等：按默认开 */ }
function noteSyncIndentUi() {
  const pressed = noteIndentGuidesOn ? 'true' : 'false';
  ['editIndentChip', 'indentGuidesButton'].forEach(function (id) {
    const el = document.getElementById(id);
    if (el) el.setAttribute('aria-pressed', pressed);
  });
}
function noteSetIndentGuides(on) {
  noteIndentGuidesOn = !!on;
  try { localStorage.setItem('vsr-indent-guides', on ? '1' : '0'); } catch (e) { /* 写失败只影响记忆，不改本次状态 */ }
  noteSyncIndentUi();
  if (typeof editAreaGutter !== 'undefined' && editAreaGutter && editAreaGutter.bracketRefresh) editAreaGutter.bracketRefresh();
  if (typeof addCheckGutter !== 'undefined' && addCheckGutter && addCheckGutter.bracketRefresh) addCheckGutter.bracketRefresh();
}
noteSyncIndentUi();
const editAreaGutter = createLineGutter({
  taId: 'editArea',
  gutterId: 'editAreaGutter',
  innerId: 'editAreaGutterInner',
  chrome: 10,
  visible: function () { return isEditAreaVisible(); },
  // 🆕 2027-01-01：花刮号配对高亮（matching delimiters）——工厂内子系统，见 createLineGutter cfg.bracket
  bracket: { enabled: function () { return noteBracketMatchOn; } },
  // 🆕 2027-01-01：花刮号配对徽标——工厂内子系统，见 createLineGutter cfg.indent
  indent: { enabled: function () { return noteIndentGuidesOn; } },
  // 折叠时行号沿用原文编号（可见行显示 1,2,5…），并在折叠缝隙上渲染可点开该块的标记
  count: function () { return doneFoldState ? doneFoldState.orig.length : 0; },
  label: function (i) { return doneFoldLabel(i); },
  decorate: function (info) { doneFoldRenderRail(info); noteDotLineRender(info); },
});
function refreshLineGutter() { editAreaGutter.refresh(); }
function startGutterLoop() { editAreaGutter.start(); }
// ★ v355：围栏小事件群「编辑区块」弹窗的块内行号（1..N，与整张便利贴原文行号无关）。
const addCheckGutter = createLineGutter({
  taId: 'addCheckInput',
  gutterId: 'addCheckGutter',
  innerId: 'addCheckGutterInner',
  chrome: 8,
  // ★ v363：块内行号只给「编辑内容区块」（围栏小事件群等）用；普通「编辑子事件（CheckBox）」
  //   是单个项目，不该被拆成 1,2,3… 行号（用户实测截图）。⛔不要共用所有 addCheckInput 场景。
  visible: function (e) {
    // ★ v366：只有 {gp} 围栏小事件群（type='gp'）才是多行区块，才需要块内行号。
    return !!e.ta && !!e.ta.offsetParent && !!noteBlockEditTarget &&
      noteBlockEditTarget.type === 'gp' && !noteCheckEditTarget;
  },
  // 🆕 2027-01-01：配对高亮不依赖行号条 visible()——普通「编辑子事件」模式也生效
  bracket: { enabled: function () { return noteBracketMatchOn; } },
  // 🆕 2027-01-01：配对徽标同理
  indent: { enabled: function () { return noteIndentGuidesOn; } },
});
// ★ v365：用 CSS class 明确控制模式，⛔不只靠轮询 visible()（切换时机不可靠，会残留上一次行号）。
function noteSetBlockGutter(show) {
  const wrap = document.getElementById('addCheckGutterWrap');
  if (wrap) wrap.classList.toggle('is-block', !!show);
  if (!show) { addCheckGutter.invalidate(); addCheckGutter.refresh(); }
}

// ===== 🆕 编辑模式：折叠已完成的 checkbox（- [x] / - [X]）=====
// textarea 没有「隐藏行」能力：编辑框里放投影后的可见行，被折叠的原始行留在 doneFoldState；
// 展开或保存时用行级 LCS 依原锚点插回 —— 折叠期间改/删任何可见行都不会丢隐藏内容。
// 只折叠 checkbox 那一行（支持 > 引用前缀）；围栏代码块里的 - [x] 是范例，不折。
const DONE_CHECK_RE = /^[ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+\[[xX]\](?=[ \t]|$)/;

function doneFoldHiddenIndexes(lines) {
  const hidden = [];
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const line = String(lines[i] == null ? '' : lines[i]).replace(/\r$/, '');
    const fm = line.match(/^[ \t]*(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (fm && fm[1][0] === fence.ch && fm[1].length >= fence.len && !fm[2].trim()) fence = null;
      continue;
    }
    if (fm) { fence = { ch: fm[1][0], len: fm[1].length }; continue; }
    if (DONE_CHECK_RE.test(line)) hidden.push(i);
  }
  return hidden;
}

function projectDoneLines(lines, hiddenIdx) {
  const skip = new Set(hiddenIdx);
  const view = [];
  const map = [];
  for (let i = 0; i < lines.length; i++) {
    if (skip.has(i)) continue;
    view.push(lines[i]);
    map.push(i);
  }
  return { view: view, map: map };
}

// 行级 LCS：回传 base 每行在 cur 的行号（-1＝被改/删）。超大文档退化为「前缀＋后缀」对齐，
// 只在中间改动处失去精确锚点（隐藏行仍按顺序插回），避免 O(n*m) 内存。
// 行被编辑（非删/插）时 LCS 认不出是同一行，会让相邻隐藏块错位到编辑行前面；
// 用「共同前缀 ≥ 较短行的 60%（且至少 3 字符）」把它们配回锚点。仅用于锚点映射，不改输出内容。
function doneLineSimilar(a, b) {
  const x = String(a == null ? '' : a).trim();
  const y = String(b == null ? '' : b).trim();
  if (!x || !y || x === y) return false;
  const min = Math.min(x.length, y.length);
  if (min < 3) return false;
  let i = 0;
  while (i < min && x.charAt(i) === y.charAt(i)) i++;
  return i >= 3 && i >= min * 0.6;
}

function matchDoneLines(base, cur) {
  const n = base.length, m = cur.length;
  const out = new Array(n).fill(-1);
  if (!n || !m) return out;
  let pre = 0;
  while (pre < n && pre < m && base[pre] === cur[pre]) { out[pre] = pre; pre++; }
  let suf = 0;
  while (suf < n - pre && suf < m - pre && base[n - 1 - suf] === cur[m - 1 - suf]) {
    out[n - 1 - suf] = m - 1 - suf; suf++;
  }
  const bn = n - pre - suf, cm = m - pre - suf;
  if (bn <= 0 || cm <= 0 || bn * cm > 1600000) return out;
  const w = cm + 1;
  const dp = new Uint32Array((bn + 1) * w);
  for (let i = bn - 1; i >= 0; i--) {
    for (let j = cm - 1; j >= 0; j--) {
      dp[i * w + j] = base[pre + i] === cur[pre + j]
        ? dp[(i + 1) * w + j + 1] + 1
        : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    }
  }
  let i = 0, j = 0;
  while (i < bn && j < cm) {
    if (base[pre + i] === cur[pre + j]) { out[pre + i] = pre + j; i++; j++; }
    else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) i++;
    else j++;
  }
  // 已匹配行把两边切成若干空隙：空隙两侧行数相同（原地改行）时，按顺序一对一补上相似行
  // 的匹配，隐藏块才不会因「紧邻的可见行被改」而漂到它前面。
  const curMatched = new Set();
  for (let k = 0; k < n; k++) if (out[k] >= 0) curMatched.add(out[k]);
  const bounds = [];
  for (let k = 0; k < n; k++) if (out[k] >= 0) bounds.push(k);
  let prevI = -1, prevJ = -1;
  for (let b = 0; b <= bounds.length; b++) {
    const nextI = b < bounds.length ? bounds[b] : n;
    const nextJ = b < bounds.length ? out[nextI] : m;
    const ub = [], uc = [];
    for (let k = prevI + 1; k < nextI; k++) if (out[k] < 0) ub.push(k);
    for (let k = prevJ + 1; k < nextJ; k++) if (!curMatched.has(k)) uc.push(k);
    if (ub.length && ub.length === uc.length) {
      for (let k = 0; k < ub.length; k++) {
        if (doneLineSimilar(base[ub[k]], cur[uc[k]])) { out[ub[k]] = uc[k]; curMatched.add(uc[k]); }
      }
    }
    prevI = nextI; prevJ = nextJ;
  }
  return out;
}

// 合并投影回全文，同时给出「旧原文行号 → 合并后行号」映射（个别展开时要把它翻译到新坐标）
function mergeDoneLinesDetailed(orig, hiddenIdx, baseMap, curView) {
  if (!hiddenIdx || !hiddenIdx.length) return { lines: curView.slice(), origToOut: null };
  const skip = new Set(hiddenIdx);
  const base = baseMap.map(function (i) { return orig[i]; });
  const bn = base.length;
  // 空 textarea 的 '' split 出 ['']：原本就没有可见行（或可见行被全删）时视作 0 行，
  // 否则会在插回的隐藏行前面凭空多一条空行。
  const cur = (curView.length === 1 && curView[0] === '' && !(bn === 1 && base[0] === '')) ? [] : curView;
  const match = matchDoneLines(base, cur);
  const curLen = cur.length;
  const anchorOf = function (pos) {
    if (!bn) return curLen;
    if (pos <= 0) {
      for (let i = 0; i < bn; i++) if (match[i] >= 0) return match[i];
      return 0;
    }
    if (pos >= bn) {
      for (let i = bn - 1; i >= 0; i--) if (match[i] >= 0) return match[i] + 1;
      return curLen;
    }
    const before = match[pos - 1], after = match[pos];
    if (before >= 0 && after >= 0) return after;
    if (before >= 0) {
      for (let i = pos; i < bn; i++) if (match[i] >= 0) return match[i];
      return before + 1;
    }
    if (after >= 0) return after;
    for (let i = pos - 1; i >= 0; i--) if (match[i] >= 0) return match[i] + 1;
    for (let i = pos; i < bn; i++) if (match[i] >= 0) return match[i];
    return curLen;
  };
  // 每个隐藏行的锚点＝它前面有多少可见行（投影坐标），再映射回当前视图坐标
  const inserts = new Map();
  let visibleBefore = 0;
  for (let i = 0; i < orig.length; i++) {
    if (skip.has(i)) {
      const at = Math.max(0, Math.min(curLen, anchorOf(visibleBefore)));
      if (!inserts.has(at)) inserts.set(at, []);
      inserts.get(at).push(i);
    } else {
      visibleBefore++;
    }
  }
  const out = [];
  const origToOut = new Array(orig.length).fill(-1);
  const curToOut = new Array(curLen).fill(-1);
  for (let p = 0; p <= curLen; p++) {
    const ins = inserts.get(p);
    if (ins) {
      for (let k = 0; k < ins.length; k++) { origToOut[ins[k]] = out.length; out.push(orig[ins[k]]); }
    }
    if (p < curLen) { curToOut[p] = out.length; out.push(cur[p]); }
  }
  for (let bi = 0; bi < bn; bi++) {
    if (match[bi] >= 0) origToOut[baseMap[bi]] = curToOut[match[bi]];
  }
  return { lines: out, origToOut: origToOut };
}

function mergeDoneLines(orig, hiddenIdx, baseMap, curView) {
  return mergeDoneLinesDetailed(orig, hiddenIdx, baseMap, curView).lines;
}

let doneFoldState = null; // { orig, hidden, baseMap, expanded }；null＝当前未折叠
let doneFoldEpoch = 0;
let doneFoldInfoCache = { key: null, info: null };

function doneFoldEl() { return document.getElementById('editArea'); }
function doneFoldCurrentText() {
  const ea = doneFoldEl();
  if (!ea) return '';
  if (!doneFoldState) return ea.value;
  return mergeDoneLines(doneFoldState.orig, doneFoldState.hidden, doneFoldState.baseMap, ea.value.split('\n')).join('\n');
}
function doneFoldBump() {
  doneFoldEpoch++;
  doneFoldInfoCache.key = null;
}
// 折叠行数（已从画面收起的）／已完成总数（折叠中＋仍可见的）
function doneFoldFoldedCount() { return doneFoldState ? doneFoldState.hidden.length : 0; }
function doneFoldCompletedCount() {
  const ea = doneFoldEl();
  if (!ea) return 0;
  return doneFoldFoldedCount() + doneFoldHiddenIndexes(ea.value.split('\n')).length;
}
function syncDoneFoldChip() {
  const chip = document.getElementById('editFoldChip');
  if (!chip) return;
  const folded = doneFoldFoldedCount();
  const completed = doneFoldCompletedCount();
  if (!editMode || !state.undoneChecksOnly || !completed) {
    chip.style.display = 'none';
    chip.textContent = '';
    chip.removeAttribute('title');
    chip.setAttribute('aria-pressed', 'false');
    return;
  }
  chip.style.display = 'inline-block';
  chip.textContent = (folded ? '显示已完成 ' : '隐藏已完成 ') + (folded || completed);
  chip.title = folded
    ? '还有 ' + folded + ' 行已完成折叠中（连同行号）；点击全部展开，或点边条上的 ▸ 单独展开某一块'
    : '把 ' + completed + ' 行已完成 checkbox 连同行号一起折叠';
  chip.setAttribute('aria-pressed', folded ? 'true' : 'false');
}
function refreshDoneFoldChip() { syncDoneFoldChip(); }
function setDoneFoldState(lines, hiddenIdx, expandedSet) {
  const ea = doneFoldEl();
  const fullText = lines.join('\n');
  const hidden = (hiddenIdx || []).slice().sort(function (a, b) { return a - b; });
  doneFoldState = null;
  doneFoldBump();
  if (!hidden.length) {
    noteSetTextareaValueKeepCaret(ea, fullText);
    syncDoneFoldChip();
    editAreaGutter.invalidate();
    editAreaGutter.start();
    return;
  }
  const proj = projectDoneLines(lines, hidden);
  doneFoldState = { orig: lines, hidden: hidden, baseMap: proj.map, expanded: expandedSet || new Set() };
  const viewText = proj.view.join('\n');
  noteSetTextareaValueKeepCaret(ea, viewText);
  syncDoneFoldChip();
  editAreaGutter.invalidate();
  editAreaGutter.start();
}
function applyDoneFold() {
  const ea = doneFoldEl();
  if (!ea) return;
  // 未勾选「只显示未完成 checkbox」＝不折叠（已有折叠则先还原全文）
  if (!state.undoneChecksOnly) { expandDoneFold(); syncDoneFoldChip(); return; }
  const keepTop = ea.scrollTop;
  const full = doneFoldCurrentText().split('\n');
  setDoneFoldState(full, doneFoldHiddenIndexes(full), new Set());
  if (doneFoldEl()) doneFoldEl().scrollTop = keepTop;
}
function expandDoneFold() {
  const ea = doneFoldEl();
  if (!ea || !doneFoldState) return;
  const keepTop = ea.scrollTop;
  const full = doneFoldCurrentText();
  doneFoldState = null;
  doneFoldBump();
  noteSetTextareaValueKeepCaret(ea, full);
  ea.scrollTop = keepTop;
  syncDoneFoldChip();
  editAreaGutter.invalidate();
  editAreaGutter.start();
}
// 只展开某一块折叠行（边条上的 ▸N）；其余折叠块保持折叠
function expandDoneFoldBlock(targets) {
  const ea = doneFoldEl();
  if (!ea || !doneFoldState || !targets || !targets.length) return;
  const keepTop = ea.scrollTop;
  const old = doneFoldState;
  const merged = mergeDoneLinesDetailed(old.orig, old.hidden, old.baseMap, ea.value.split('\n'));
  const map = merged.origToOut;
  const tr = function (i) { const v = map ? map[i] : -1; return v == null ? -1 : v; };
  const expanded = new Set();
  old.expanded.forEach(function (i) { const j = tr(i); if (j >= 0) expanded.add(j); });
  targets.forEach(function (i) { const j = tr(i); if (j >= 0) expanded.add(j); });
  const full = merged.lines;
  const hidden = doneFoldHiddenIndexes(full).filter(function (i) { return !expanded.has(i); });
  setDoneFoldState(full, hidden, expanded);
  if (doneFoldEl()) doneFoldEl().scrollTop = keepTop;
}
function toggleDoneFold() {
  if (doneFoldFoldedCount()) expandDoneFold(); else applyDoneFold();
}
function resetDoneFold() {
  doneFoldState = null;
  doneFoldBump();
  syncDoneFoldChip();
}
// 保存成功后：以「合并后的全文」重建折叠基线（期间新勾成 [x] 的可见行顺手折进去）
function refreshDoneFoldAfterSave() {
  if (!state.undoneChecksOnly || !doneFoldState) { expandDoneFold(); refreshDoneFoldChip(); return; }
  const full = doneFoldCurrentText().split('\n');
  setDoneFoldState(full, doneFoldHiddenIndexes(full), new Set());
}

// 折叠缝隙锚点：与 mergeDoneLinesDetailed 同一套映射（折叠块插在哪，标记就画在哪）
function doneFoldAnchorOf(match, bn, curLen, pos) {
  if (!bn) return curLen;
  if (pos <= 0) {
    for (let i = 0; i < bn; i++) if (match[i] >= 0) return match[i];
    return 0;
  }
  if (pos >= bn) {
    for (let i = bn - 1; i >= 0; i--) if (match[i] >= 0) return match[i] + 1;
    return curLen;
  }
  const before = match[pos - 1], after = match[pos];
  if (before >= 0 && after >= 0) return after;
  if (before >= 0) {
    for (let i = pos; i < bn; i++) if (match[i] >= 0) return match[i];
    return before + 1;
  }
  if (after >= 0) return after;
  for (let i = pos - 1; i >= 0; i--) if (match[i] >= 0) return match[i] + 1;
  for (let i = pos; i < bn; i++) if (match[i] >= 0) return match[i];
  return curLen;
}

// 折叠视图的行号标签与折叠块位置（缓存：值与折叠状态没变就不重跑 LCS）
function doneFoldViewInfo() {
  const ea = doneFoldEl();
  if (!ea || !doneFoldState) return null;
  const key = doneFoldEpoch + '\0' + ea.value;
  if (doneFoldInfoCache.key === key) return doneFoldInfoCache.info;
  const st = doneFoldState;
  const base = st.baseMap.map(function (i) { return st.orig[i]; });
  const bn = base.length;
  const lines = ea.value.split('\n');
  let cur = lines;
  if (lines.length === 1 && lines[0] === '' && bn > 0 && !(bn === 1 && base[0] === '')) cur = [];
  const match = matchDoneLines(base, cur);
  const curLen = cur.length;
  const curToBase = new Array(curLen).fill(-1);
  for (let bi = 0; bi < bn; bi++) {
    const cj = match[bi];
    if (cj >= 0 && curToBase[cj] < 0) curToBase[cj] = bi;
  }
  // 可见行编号＝它在原文里的行号（折叠不重排）；新行取邻近编号间的空位
  const labels = new Array(lines.length);
  if (!curLen) {
    labels[0] = '1';
  } else {
    let last = 0;
    let j = 0;
    while (j < curLen) {
      if (curToBase[j] >= 0) {
        const origNo = st.baseMap[curToBase[j]] + 1;
        last = Math.max(origNo, last + 1);
        labels[j] = String(last);
        j++;
      } else {
        let k = j;
        while (k < curLen && curToBase[k] < 0) k++;
        const run = k - j;
        const nextNo = k < curLen ? st.baseMap[curToBase[k]] + 1 : 0;
        let start = last + 1;
        if (nextNo > 0) start = Math.max(start, nextNo - run);
        for (let t = 0; t < run; t++) labels[j + t] = String(start + t);
        last = start + run - 1;
        j = k;
      }
    }
  }
  for (let t = 1; t < labels.length; t++) {
    if (Number(labels[t]) <= Number(labels[t - 1])) labels[t] = String(Number(labels[t - 1]) + 1);
  }
  const blocks = [];
  const hiddenSet = new Set(st.hidden);
  let visibleBefore = 0;
  // ⚠️ 必须用 while 逐行推进：若用 for，内层跳过折叠块后外层还会再 i++，
  //    会把「折叠块后第一条可见行」漏掉不计数 → visibleBefore 逐块少 1，▸ 标记越往后偏得越多。
  let i = 0;
  while (i < st.orig.length) {
    if (!hiddenSet.has(i)) { visibleBefore++; i++; continue; }
    const first = i;
    const indices = [];
    while (i < st.orig.length && hiddenSet.has(i)) { indices.push(i); i++; }
    blocks.push({
      at: Math.max(0, Math.min(curLen, doneFoldAnchorOf(match, bn, curLen, visibleBefore))),
      count: indices.length,
      indices: indices,
      firstLine: first + 1,
      lastLine: i,
    });
  }
  const info = { labels: labels, blocks: blocks };
  doneFoldInfoCache.key = key;
  doneFoldInfoCache.info = info;
  return info;
}
function doneFoldLabel(i) {
  const info = doneFoldViewInfo();
  if (!info || info.labels[i] == null) return i + 1;
  return info.labels[i];
}
// 每个折叠块在边条上画一个可点标记（▸N）：点哪块只展开哪块
function doneFoldRenderRail(context) {
  const inner = context && context.inner;
  if (!inner) return;
  let rail = inner.querySelector('.fold-rail');
  const info = doneFoldViewInfo();
  if (!info || !info.blocks.length) {
    if (rail) { rail.textContent = ''; rail._sig = ''; }
    return;
  }
  if (!rail) {
    rail = document.createElement('div');
    rail.className = 'fold-rail';
    inner.appendChild(rail);
    rail._sig = '';
  } else if (rail.parentNode !== inner) {
    inner.appendChild(rail);
    rail._sig = '';
  }
  const lhPx = parseFloat(context.lh) || 16;
  const tops = context.tops || [];
  const positions = [];
  const sigParts = [];
  const seenTop = {};
  for (let k = 0; k < info.blocks.length; k++) {
    const b = info.blocks[k];
    const rowTop = b.at < tops.length ? tops[b.at] : (tops.length ? tops[tops.length - 1] + lhPx : 0);
    let top = Math.max(0, Math.round(rowTop - 6));
    // 極端情況（可見行被全刪）多塊會共用同一錨點：往下錯開，避免標記完全疊住
    const dup = seenTop[top] || 0;
    seenTop[top] = dup + 1;
    if (dup) top += dup * 13;
    positions.push(top);
    sigParts.push(b.count + ':' + b.indices.join(',') + ':' + top);
  }
  const sig = sigParts.join('|');
  if (rail._sig === sig) return;
  rail._sig = sig;
  rail.textContent = '';
  for (let k = 0; k < info.blocks.length; k++) {
    const b = info.blocks[k];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fold-seam';
    btn.textContent = '▸' + b.count;
    btn.title = '第 ' + b.firstLine + '–' + b.lastLine + ' 行已完成（' + b.count + ' 行），点击展开这一块';
    btn.style.top = positions[k] + 'px';
    (function (indices) {
      btn.addEventListener('mousedown', function (ev) { ev.preventDefault(); ev.stopPropagation(); });
      btn.addEventListener('click', function (ev) { ev.stopPropagation(); expandDoneFoldBlock(indices); });
    })(b.indices);
    rail.appendChild(btn);
  }
}

// 🆕 最小化：收合成小卡（标题＋日期＋标签）。状态随便利贴一并持久化，重新开启时还原
// ⚠️ sticky-note-bounds 的宽/高是成对判定（缺 width 则 setBounds 不执行），所以这里必须同时传 width+height
function collapsedH() {
  const note = document.getElementById('note');
  if (!note) return 0;
  let h = 0;
  const sels = ['.bar', '.head', '.meta', '.tags'];
  sels.forEach((sel) => {
    const el = note.querySelector(sel);
    if (!el) return;
    const cs = getComputedStyle(el);
    h += el.offsetHeight + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
  });
  return Math.round(h) + 8; // 底部留白
}
function updateMinHandle() {
  const handle = document.getElementById('noteMinHandle');
  const icon = state.minimized ? '▢' : '▁';
  const title = state.minimized ? '还原（展开便利贴）' : '最小化（收合成小卡）';
  if (handle) {
    handle.textContent = icon;
    handle.title = title;
    handle.setAttribute('aria-label', title);
  }
}
function toggleMinimize() {
  const note = document.getElementById('note');
  const g = geomId();
  const ch = collapsedH() || state.minH || 90;
  if (state.minimized) {
    state.minimized = false;
    note.classList.remove('minimized');
    ipcRenderer.invoke('sticky-note-bounds', { key: g.key, idx: g.idx, width: state.w, height: state.h });
  } else {
    state.minimized = true;
    note.classList.add('minimized');
    if (ch > 0) { state.minH = ch; ipcRenderer.invoke('sticky-note-bounds', { key: g.key, idx: g.idx, width: state.w, height: ch }); }
  }
  updateMinHandle();
  persist();
}

// （拖动已改为 OS 原生 -webkit-app-region: drag，无需 JS 逐帧移动）

// 右下把手缩放
let rz = null;
function startResize(e) {
  e.stopPropagation(); e.preventDefault();
  document.getElementById('rz').classList.add('visible');
  rz = { sx: e.clientX, sy: e.clientY, w: state.w, h: state.h };
  window.addEventListener('pointermove', onResize);
  window.addEventListener('pointerup', endResize, { once: true });
}
function onResize(e) {
  if (!rz) return;
  pointerClientX = e.clientX;
  pointerClientY = e.clientY;
  state.w = Math.max(MIN_W, rz.w + (e.clientX - rz.sx));
  state.h = Math.max(MIN_H, rz.h + (e.clientY - rz.sy));
  const g = geomId();
  ipcRenderer.invoke('sticky-note-bounds', { key: g.key, idx: g.idx, width: state.w, height: state.h });
}
function endResize() {
  window.removeEventListener('pointermove', onResize);
  if (rz) { persist(); rz = null; }
  const note = document.getElementById('note');
  const rect = note.getBoundingClientRect();
  const rightGap = pointerClientX === null ? Infinity : rect.right - pointerClientX;
  const bottomGap = pointerClientY === null ? Infinity : rect.bottom - pointerClientY;
  const nearBottomRight = pointerClientX !== null && pointerClientY !== null
    && rightGap >= 0 && rightGap <= 48 && bottomGap >= 0 && bottomGap <= 48;
  document.getElementById('rz').classList.toggle('visible', nearBottomRight);
  applyMeteor(); // 🆕 拖完尺寸後流星下一幀即用新 w/h 計算位移（meteorStep 每次讀 clientWidth/Height）
}

// 🆕 顺序版本号：initFlip 的「拉取」与主进程的「推送」可能交错，晚到的拉取结果不得覆盖更新的推送
let flipOrderSeq = 0;
// 🆕 静默重绘：后台对齐清单导致的第 N/T 张讯息框不弹（避免开窗/翻着看时突然闪一下）
let flipRenderQuiet = false;

function sameFlipOrder(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].key !== b[i].key) return false;
    if ((+a[i].idx || 0) !== (+b[i].idx || 0)) return false;
  }
  return true;
}

// 🆕 唯一的「采用主进程顺序」入口：只换清单／页次，重绘由调用方决定。
//    当前这张优先按「标题|日期|idx」认领（Calendar 重排会换掉 evpN key，按 key 找会指到别张），
//    认不到才退 key+idx，最后退回原位置。
function applyFlipOrder(order) {
  const prevOrder = flipOrder;
  const prevIndex = flipIndex;
  const current = prevOrder[prevIndex];
  const currentId = current ? stickyFlipIdentity(current) : '';
  const currentKey = current ? String(current.key || '') : '';
  const currentIdx = current ? (+current.idx || 0) : 0;
  flipOrder = (Array.isArray(order) ? order : []).filter(note => note && typeof note.key === 'string');
  noteGpRememberCatalog({ order: flipOrder });
  flipTotal = flipOrder.length;
  let target = -1;
  if (currentId) target = flipOrder.findIndex(note => stickyFlipIdentity(note) === currentId);
  if (target < 0 && currentKey) target = flipOrder.findIndex(note => note.key === currentKey && (+note.idx || 0) === currentIdx);
  if (target < 0) target = Math.min(Math.max(0, prevIndex), Math.max(0, flipTotal - 1));
  flipIndex = target;
  const changed = !sameFlipOrder(prevOrder, flipOrder);
  updateFlipInd();
  return { changed, index: target };
}
// 清单被设定档全部关掉时，翻页窗仍要留住（它是重新开启的入口），但不能继续显示旧内容
function clearFlipPage() {
  document.getElementById('title').textContent = '(没有可翻页的便利贴)';
  document.getElementById('meta').textContent = '';
  document.getElementById('tags').innerHTML = '';
  document.getElementById('body').innerHTML = '';
  updateFlipInd();
}

// 🆕 后台对齐：窗口脚本开始运行之前主进程推的「顺序更新」会整条丢掉（webContents 还没挂监听），
//    这里再主动查两次把启动瞬间错过的顺序补回来（拉取不会丢）；只在清单真的变了才重绘。
async function resyncFlipOrder() {
  let res = null;
  try { res = await ipcRenderer.invoke('sticky-note-order'); } catch (e) { return; }
  if (!res || !Array.isArray(res.order)) return;
  const r = applyFlipOrder(res.order);
  if (!r.changed || !flipTotal) return;
  // 🆕 通知阶段（提醒贴展示数秒后恢复上次页）绝不抢画面：renderFlipPage 会 notifyCancel，
  //    导致 runNotifyPhase 提前 return 而不渲染 startIndex → 「先提醒再恢复」功能消失。
  //    唤起主窗期间同样只更新清单、不重绘当前页（否则新清单会把画面翻到别的贴）。
  if (notifyActive || noteFocusBusy()) return;
  // 编辑中绝不抢画面（未保存改动会被 renderFlipPage 的确认框打断）：只更新页数，等下次翻页再取内容
  if (editMode) return;
  flipRenderQuiet = true;
  try { await renderFlipPage(flipIndex); } finally { flipRenderQuiet = false; }
}

// 🆕 翻页模式入口：拉取顺序、建翻页窗、渲染「上次停留的那张」，并绑定 ◀ ▶ 与 ← → 翻页
// ⚠️ 所有 IPC 监听必须在任何 await 之前挂好：窗口刚建好时主进程可能立刻推「顺序更新」，
//    以前要等两次 invoke 往返后才挂监听，那段时间的推送会整条丢掉 →
//    症状：翻页窗写「第 9 / 9 张」，而 ☰ 清单现场查询已经是 12 项（点第 12 项才补回来）。
// 把「显示某一张」的 payload 换算成页次：先按 key+idx（主进程权威），index 只作兜底。
//   监听与 initFlip 的「消费早到请求」共用这一处，避免两套定位口径漂移。
function flipPageTargetOf(payload) {
  if (!payload) return -1;
  if (typeof payload.key === 'string' && payload.key) {
    const t = flipOrder.findIndex(note => note.key === payload.key && (+note.idx || 0) === (+payload.idx || 0));
    if (t >= 0) return t;
  }
  return Number.isInteger(payload.index) ? payload.index : -1;
}
function showFlipPagePayload(payload) {
  const target = flipPageTargetOf(payload);
  if (target >= 0 && flipTotal) renderFlipPage(target);
}

async function initFlip() {
  document.getElementById('note').classList.add('flip');
  // ① 顺序更新（切开关 / Calendar 同步都会来这一条）：采纳新清单后必须重绘，
  //    因为 sync 只发这一条事件，当前页的新内容／新 key 都靠这次重取
  ipcRenderer.on('sticky-note-order-updated', (e, payload) => {
    flipOrderSeq++;
    const r = applyFlipOrder(payload && payload.order);
    // 🆕 目录补上 notify 旗标时补跑开机通知（只一次，用户已操作则作废）
    notifyDeferTryRun();
    // 🆕 顺序照收，但通知阶段／跳转定位中不重绘（否则提醒贴流程被 notifyCancel 打断、定位被盖掉）
    if (notifyActive || noteFocusBusy()) return;
    if (!flipTotal) { clearFlipPage(); return; }
    if (payload && payload.skipRender) return; // 紧接着会推 apply-state（可能还要跳页），避免两次重绘互踩
    if (editMode) return; // 编辑中不抢画面（页数已更新，内容等翻页再取）
    // 🆕 清单没变就不整页重绘：内容更新走另一条 IPC（sticky-note-refresh → applyNoteContent），
    //    这里再 renderFlipPage 只会重建整颗 body —— 画面显示完后又闪一下，来源就是它。
    //    applyFlipOrder 已回传 changed，直接复用（与 resyncFlipOrder 同口径）。
    if (!r.changed) return;
    // 清单真的变了（新增/关掉/重排）才重绘，且静默：页数已由 applyFlipOrder 更新，不弹「第 N / T 张」。
    flipRenderQuiet = true;
    try { renderFlipPage(flipIndex); } finally { flipRenderQuiet = false; }
  });
  // ② 指定显示某一张：payload 带主进程的权威顺序 → 先对齐清单，再按 key+idx 定位（index 只作兜底）
  //    ⚠️ flipTotal 还是 0（initFlip 尚未拿到 order）时不能丢：暂存给 initFlip 消费，
  //    否则「便利贴原本没开 → 主窗按徽标开启并跳页」这次请求会整包失效。
  ipcRenderer.on('sticky-note-show-page', (e, payload) => {
    if (!payload) return;
    if (Array.isArray(payload.order)) { flipOrderSeq++; applyFlipOrder(payload.order); }
    // 🆕 顺带要定位+闪烁的小事件(群)：翻页渲染后会由 renderFlipPage 末尾消费（含 pendingShowPage 早到分支）
    if (typeof payload.focusUnit !== 'undefined') {
      pendingFocusUnit = payload.focusUnit;
      // 🆕 用户在提醒贴展示期间点了跳转 → 明确结束通知阶段，别让它把画面抢回提醒贴
      if (payload.focusUnit) notifyCancel();
    }
    // 🆕 返回原位：记下点击当时的 scrollTop，renderFlipPage 套用存档 scrollPos 后覆盖它
    if (typeof payload.restoreScrollTop === 'number' && isFinite(payload.restoreScrollTop)) {
      pendingReturnScrollTop = Math.max(0, payload.restoreScrollTop);
    }
    if (!flipTotal) { pendingShowPage = payload; return; }
    showFlipPagePayload(payload);
  });
  const seq0 = flipOrderSeq;
  const [orderRes, geomRes] = await Promise.all([
    ipcRenderer.invoke('sticky-note-order').catch(() => null),
    ipcRenderer.invoke('sticky-note-get', { key: FLIP_KEY, idx: FLIP_IDX }).catch(() => null)
  ]);
  const geom = geomRes || {};
  Object.assign(state, {
    w: (typeof geom.w === 'number' && geom.w > MIN_W) ? geom.w : DEFAULT_W,
    h: (typeof geom.h === 'number' && geom.h > MIN_H) ? geom.h : DEFAULT_H,
    minimized: !!geom.minimized,
    minH: (typeof geom.minH === 'number' && geom.minH > 20) ? geom.minH : 0
  });
  setupControls();
  // 拉取回来之前若有推送到达（seq 变了）→ 以推送为准，丢掉这份可能更旧的快照
  if (flipOrderSeq === seq0) applyFlipOrder(orderRes && orderRes.order);
  // 🆕 消费「开窗瞬间早到、当时 flipTotal 还是 0」的跳页请求（见上方 ② 监听）。
  //    该 payload 自带的 order 已被监听采纳（flipOrderSeq 已变），所以这里不会再被旧快照盖掉。
  const pendingTarget = pendingShowPage ? flipPageTargetOf(pendingShowPage) : -1;
  pendingShowPage = null;
  if (flipTotal === 0) {
    document.getElementById('title').textContent = '(没有可翻页的便利贴)';
    document.getElementById('meta').textContent = '';
    document.getElementById('tags').innerHTML = '';
    document.getElementById('body').innerHTML = '';
    applyColor();
    updateFlipInd();
    return;
  }
  if (state.minimized) {
    document.getElementById('note').classList.add('minimized');
    const ch = collapsedH() || state.minH || 90;
    if (ch > 0) ipcRenderer.invoke('sticky-note-bounds', { key: FLIP_KEY, idx: FLIP_IDX, width: state.w, height: ch });
  }
  updateMinHandle();
  // 🆕 有主窗指定的目标页（例如从编辑行程按便利贴徽标跳来）就优先翻到那一页；
  //    否则照旧用「上一次结束前显示的那张」：key 是按 calendar.md 位置生成的，
  //    存档重排后会指到别的贴纸，所以先用「标题|日期|idx」认领，认不到才退回 key+idx，再不行回第 1 张。
  const startIndex = (pendingTarget >= 0 && pendingTarget < flipTotal)
    ? pendingTarget
    : flipStartIndex(
        typeof geom.lastKey === 'string' ? geom.lastKey : '',
        Number.isFinite(+geom.lastIdx) ? +geom.lastIdx : 0,
        typeof geom.lastId === 'string' ? geom.lastId : ''
      );
  // 🆕 启动通知：先把勾了「通知讯息」的 VIEW 贴依序闪烁显示，结束才进正常显示
  //    （runNotifyPhase 内部最后会渲染 startIndex；回传 false＝没有通知贴，这里照旧渲染）
  let ranNotify = false;
  try { ranNotify = await runNotifyPhase(startIndex); } catch (e) { ranNotify = false; }
  if (!ranNotify) await renderFlipPage(startIndex);
  // 🆕 开机补跑窗口：首次清单没带 notify 旗标（规则档在 open-sticky-notes 之前读不到），
  //    等主进程 sync 把正确的 VIEW 贴补进清单后再补跑通知阶段。用户一翻页/编辑即作废。
  if (!ranNotify) notifyArmDeferred();
  // 启动兜底：补回「脚本还没挂监听时被丢掉」的顺序更新（两次足够覆盖 Calendar 载入/同步的时间差）
  [800, 2400].forEach((delay) => { setTimeout(resyncFlipOrder, delay); });
}
// ===== 🆕 启动通知：勾了「通知讯息」的 VIEW 贴，便利贴启动时先外框闪烁显示 =====
//   行为：依序显示每一张（闪烁），每张停留 notifySeconds 秒，或使用者按「✕ 关闭」提前换下一张；
//   全部结束后才渲染原本要显示的那一张（startIndex）→ 之后的正常显示行为完全不变。
//   ⚠️ 通知贴本身就是便利贴清单里的一张（不新增、不移除），这里只是「启动时先翻到它」。
let notifyActive = false;     // 是否正处于通知阶段
let notifyRendering = false;  // 通知阶段自己触发的 renderFlipPage（用来分辨「使用者手动翻页」）
let notifyTimer = null;       // 倒数 interval
let notifyResolve = null;     // 结束当前这一张（倒数结束／手动关闭／被取消）
// 🆕 开机补跑：首次清单无 notify 贴时 armed，等目录补上后只补跑一次；用户操作即作废。
let notifyDeferArmed = false;
let notifyDeferCancelled = false;
let notifyDeferUntil = 0;
const NOTIFY_DEFER_MS = 10000;   // 开机后最多等 10 秒，过了就不打扰
function notifyArmDeferred() {
  notifyDeferArmed = true;
  notifyDeferCancelled = false;
  notifyDeferUntil = Date.now() + NOTIFY_DEFER_MS;
}
function notifyDeferCancel() { notifyDeferCancelled = true; }
function notifyDeferTryRun() {
  if (!notifyDeferArmed || notifyDeferCancelled) return;
  if (Date.now() > notifyDeferUntil) { notifyDeferArmed = false; return; }
  if (editMode || noteFocusBusy()) return;
  if (!notifyQueueFromOrder().length) return;
  notifyDeferArmed = false;
  // 不 await：IPC 回调不能被 15 秒的通知阶段卡住；补跑结束会自行渲染回当前页。
  // async 内部的 reject 不会被同步 try 抓住，故再挂一个 catch 兜底。
  try { Promise.resolve(runNotifyPhase(flipIndex)).catch(() => {}); } catch (e) { /* 补跑失败不影响正常显示 */ }
}
const NOTIFY_FALLBACK_SECONDS = 15;
function notifySecondsOf(note) {
  const v = note && note.notifySeconds;
  if (typeof v === 'number' && isFinite(v)) return Math.min(600, Math.max(1, Math.round(v)));
  return NOTIFY_FALLBACK_SECONDS;
}
function notifyQueueFromOrder() {
  const out = [];
  flipOrder.forEach((note, i) => {
    // 只认 VIEW 贴（__view__ 前缀）且勾了通知的
    if (!note || !note.notify || !isViewKey(note.key)) return;
    out.push({ index: i, seconds: notifySecondsOf(note) });
  });
  return out;
}
function notifySetChrome(on) {
  const noteEl = document.getElementById('note');
  if (noteEl) noteEl.classList.toggle('notify-flash', !!on);
  const badge = document.getElementById('notifyBadge');
  if (badge) badge.classList.toggle('show', !!on);
  const btn = document.getElementById('notifyClose');
  if (btn) btn.classList.toggle('show', !!on);
}
// 结束／放弃通知阶段：停倒数、唤醒等待者、收掉闪烁与按钮
function notifyCancel() {
  if (notifyTimer) { clearInterval(notifyTimer); notifyTimer = null; }
  if (notifyResolve) { const r = notifyResolve; notifyResolve = null; r(); }
  notifyActive = false;
  notifySetChrome(false);
}
// 等这一张的秒数（同时跑倒数显示）；被 notifyCancel 唤醒＝放弃
function notifyWait(seconds) {
  return new Promise((resolve) => {
    let left = Math.max(1, seconds);
    const el = document.getElementById('notifyCount');
    const tick = () => { if (el) el.textContent = left + 's'; };
    const finish = () => {
      if (notifyTimer) { clearInterval(notifyTimer); notifyTimer = null; }
      notifyResolve = null;
      resolve();
    };
    tick();
    notifyResolve = finish;
    notifyTimer = setInterval(() => {
      left -= 1;
      tick();
      if (left <= 0) finish();
    }, 1000);
  });
}
// 手动关闭：结束「当前这一张」→ 交给回圈进下一张（最后一张则由回圈进正常显示）
function notifyCloseCurrent() {
  if (!notifyActive) return;
  if (notifyResolve) { const r = notifyResolve; notifyResolve = null; if (notifyTimer) { clearInterval(notifyTimer); notifyTimer = null; } r(); }
}
// 回传 true＝有跑过通知阶段（return false 时呼叫端要自己渲染 startIndex）
async function runNotifyPhase(startIndex) {
  const queue = notifyQueueFromOrder();
  if (!queue.length) return false;
  notifyActive = true;
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    notifyRendering = true;
    try { await renderFlipPage(item.index); } finally { notifyRendering = false; }
    if (!notifyActive) return true;   // 期间被取消（例如使用者手动翻页）→ 交由那次翻页作主
    notifySetChrome(true);
    await notifyWait(item.seconds);
    if (!notifyActive) return true;
  }
  notifyCancel();                     // 收尾：停倒数、收闪烁
  notifyRendering = true;
  try { await renderFlipPage(startIndex); } finally { notifyRendering = false; }
  return true;
}
function notifyBindControls() {
  const btn = document.getElementById('notifyClose');
  if (btn) btn.onclick = (e) => { e.stopPropagation(); notifyCloseCurrent(); };
}

function stickyFlipIdentity(note) {
  const title = String((note && note.title) || '');
  const date = String((note && note.date) || '');
  if (!title && !date) return '';
  return title + '|' + date + '|' + (+((note && note.idx) || 0));
}
function flipStartIndex(lastKey, lastIdx, lastId) {
  if (!flipTotal) return 0;
  if (lastId) {
    const same = flipOrder.findIndex((note) => stickyFlipIdentity(note) === lastId);
    if (same >= 0) return same;
  }
  if (lastKey) {
    const exact = flipOrder.findIndex((note) => note.key === lastKey && (+note.idx || 0) === lastIdx);
    if (exact >= 0) return exact;
  }
  return 0;
}
// 只发 IPC 更新内存，落盘由主进程去抖（关窗时会立即 flush）
function persistFlipPosition() {
  const current = flipOrder[flipIndex];
  if (!current) return;
  ipcRenderer.send('sticky-note-flip-position', {
    lastKey: KEY,
    lastIdx: IDX,
    lastId: stickyFlipIdentity(current)
  });
}

// 🆕 便利貼窗 ☰ 菜單 combo 搜尋框：定位開關（locate toggle）—— 過濾翻頁清單 + 以 reverse 高亮當前這張
//   規則（與手機端／LITE 一致）：有搜尋內容時預設開啟（可手動關）；無內容時固定關閉（disabled，不可開啟）。
let menuSearchQuery = '';   // 目前查詢詞（已 trim + 轉小寫）
let menuLocateOn = false;   // 使用者意圖：預設開 / 手動關
let menuLastQueryEmpty = true; // 上一次查詢是否為空（用於「內容出現→預設開」的轉場判斷）
function menuGetQuery() {
  const el = document.getElementById('mStickySearch');
  return (((el && el.value) || '').trim().toLowerCase());
}
function menuLocateEffective() { return menuLocateOn && !!menuGetQuery(); }
// 搜尋框 oninput：轉場（空→非空預設開／非空→空強制關）→ 同步開關 → 重過濾清單 → 即時高亮當前張
function menuOnSearchInput() {
  const q = menuGetQuery();
  const empty = !q;
  if (!empty && menuLastQueryEmpty) menuLocateOn = true; // 內容剛出現 → 預設開啟
  if (empty) menuLocateOn = false;                       // 內容消失 → 強制關閉
  menuLastQueryEmpty = empty;
  menuSearchQuery = q;
  menuSyncLocate();
  menuApplyLocate();
  loadStickyMenuNotes();
}
// 手動點擊定位開關（無內容時 disabled，不可開啟）
function menuToggleLocate() {
  if (!menuGetQuery()) return;
  menuLocateOn = !menuLocateOn;
  menuSyncLocate();
  menuApplyLocate();
}
// 把目前定位狀態反映到 NOTE_HL 並重打高亮（渲染模式；編輯模式下 body 隱藏，重打也無害）
function menuApplyLocate() {
  NOTE_HL = menuLocateEffective() ? menuGetQuery() : '';
  noteSearchMirrorFromMenu();   // 🔎 先让贴面那颗反映同一个词，noteApplyHighlight 收尾的重建才知道「词变了、序号归 0」
  noteApplyHighlight();
}
// 同步定位按鈕的 disabled / aria-pressed / 文字狀態
function menuSyncLocate() {
  const btn = document.getElementById('mStickyLocateBtn');
  if (!btn) return;
  const q = menuGetQuery();
  const on = menuLocateOn && !!q;
  btn.disabled = !q;
  btn.setAttribute('aria-pressed', String(on));
  btn.classList.toggle('on', on);
  btn.textContent = on ? '📍 定位：開' : '📍 定位';
}

// 🆕 翻页清单「四类识别徽标」单一可信来源：
//   主档一般（calendar.md）／外部 include 档一般／VIEW 投影／临时（仅本会话、未落盘）。
//   判定优先级固定 VIEW → 临时 → 有 src＝include → 其余＝主档，四类互斥，一张贴只有一个徽标。
//   资料来自 sticky-note-order 的 note（主进程 sync 时 Object.assign 原样保留 view/temp/src），
//   refMeta 只作兜底（分体窗首帧或旧快照缺字段时）。旧版「VIEW 用斜体识别」已全面改为徽标。
const STICKY_KIND_META = {
  main:    { mark: '主', tip: '一般便利贴 · 主档 calendar.md' },
  include: { mark: '外', tip: '一般便利贴 · 外部 include 档' },
  view:    { mark: '視', tip: 'VIEW 便利贴 · 自动汇总投影' },
  temp:    { mark: '臨', tip: '临时便利贴 · 仅本会话，未写入 calendar.md' }
};
function stickyKindOf(item) {
  if (!item) return { kind: 'main', src: '' };
  const cached = refMeta.get(item.key) || {};
  const src = String(item.src || cached.src || '').trim();
  if (isViewKey(item.key) || item.view) return { kind: 'view', src: '' };
  if (item.temp || cached.temp) return { kind: 'temp', src };
  return src ? { kind: 'include', src } : { kind: 'main', src: '' };
}

// ★ 2026-12-25：便利贴菜单列出已开启的独立视窗（「以独立窗体显示include内容」等开出去的窗）
//   菜单打开时调用；从主进程拉取列表，点击某行 → focus-card-window 把该窗置顶＋聚焦。
async function loadCardWindowList() {
  const wrap = document.getElementById('mCardWinWrap');
  const list = document.getElementById('mCardWinList');
  if (!wrap || !list) return;
  try {
    const wins = (await ipcRenderer.invoke('list-card-windows')) || [];
    list.replaceChildren();
    // ⛔ 关键：.m-sticky-list 在 CSS 里 display:none，靠 .open 类才显示
    //   （.m-sticky-list.open{display:block}）。用 style.display='' 无效——内联清不掉类的隐藏。
    if (!Array.isArray(wins) || wins.length === 0) {
      wrap.classList.remove('open');   // 没有开启的独立窗 → 整块隐藏
      return;
    }
    for (const w of wins) {
      const row = document.createElement('div');
      row.className = 'm-sticky-item';
      row.style.cursor = 'pointer';
      row.textContent = '🗔 ' + (w.title || w.id);
      row.title = '点击把此独立视窗显示在最前面';
      row.onclick = async (e) => {
        e.stopPropagation();
        try { await ipcRenderer.invoke('focus-card-window', { id: w.id }); } catch (_) {}
        // ⛔ 不自动关便利贴菜单：要关自己点外面关
      };
      list.appendChild(row);
    }
    wrap.classList.add('open');   // 有独立窗 → 显示整块
  } catch (e) {
    wrap.classList.remove('open');   // IPC 失败（如主进程没重启注册新 handler）→ 隐藏，不报错
  }
}

async function loadStickyMenuNotes() {
  const wrap = document.getElementById('mStickyListWrap');
  const list = document.getElementById('mStickyList');
  const listTitle = document.getElementById('mStickyListTitle');
  if (!wrap || !list || !listTitle) return;
  const requestSeq = ++stickyMenuLoadSeq;
  try {
    const result = await ipcRenderer.invoke('sticky-note-order');
    if (requestSeq !== stickyMenuLoadSeq) return;
    const mode = result && result.mode;
    const allNotes = result && Array.isArray(result.notes) ? result.notes : [];
    const pageNotes = result && Array.isArray(result.order) ? result.order : allNotes.filter(note => note.isOpen);
    const inactiveNotes = mode === 'flip' ? allNotes.filter(note => !note.isOpen) : [];
    const notes = mode === 'flip' ? pageNotes : allNotes;
    // 🆕 combo 搜尋：依目前查詢詞過濾清單（標題＋內容，不區分大小寫）；空查詢＝不過濾
    const q = menuSearchQuery;
    const menuMatch = (item) => {
      if (!q) return true;
      const hay = (String(item.title || item.key || '') + ' ' + String(item.notes || '')).toLowerCase();
      return hay.indexOf(q) >= 0;
    };
    const pageShown = pageNotes.filter(menuMatch);
    const inactiveShown = inactiveNotes.filter(menuMatch);
    const notesShown = notes.filter(menuMatch);
    // 🆕 这份清单是「现场查询」的结果，而翻页窗的 flipOrder 只是开窗那一刻的快照；
    //    这里顺手对齐，让「第 N / T 张」与这份清单永远同一来源（只换清单与页次，不动画面内容）
    if (IS_FLIP && mode === 'flip' && Array.isArray(result.order)) {
      flipOrderSeq++;
      applyFlipOrder(result.order);
    }
    // 标题写清算术：翻页张数 / 未开启张数 分开讲，避免把「未开启」的行数也算成页数
    // 🆕 一行化（省纵向空间）：可见文案只留「翻页清单 N 张（另有 M 张未开启）」，超出宽度自动省略号；
    //    完整说明（怎么操作、未开启为何不计入）放 title tooltip。分体模式同一套处理。
    // 🆕 搜尋時標題改顯示「符合 N 項」（與手機端清單同調），讓使用者知道過濾出了幾張。
    const matchCount = pageShown.length + inactiveShown.length;
    const flipFull = '翻页清单 ' + pageNotes.length + ' 张'
      + (inactiveNotes.length ? '（另有 ' + inactiveNotes.length + ' 张未开启，不计入翻页）' : '')
      + '：点击名称显示，点开 / 关切换';
    // 徽标图例放 tooltip：清单本身窄，不额外占一行；四类含义在此一次讲清
    const kindLegend = '｜徽标：主＝主档一般、外＝外部 include 档、視＝VIEW 投影、臨＝临时便利贴';
    listTitle.textContent = q
      ? ('符合 ' + matchCount + ' 項')
      : (mode === 'flip'
        ? '翻页清单 ' + pageNotes.length + ' 张'
          + (inactiveNotes.length ? '（另有 ' + inactiveNotes.length + ' 张未开启）' : '')
        : '已设定的便利贴');
    listTitle.title = (mode === 'flip' ? flipFull : '已设定的便利贴（点击名称显示；点击开 / 关切换）') + kindLegend;
    list.replaceChildren();
    const appendNoteRow = (item, index) => {
      const row = document.createElement('div');
      row.className = 'm-sticky-item';
      const name = String(item.title || item.key || '未命名便利贴').replace(/\s+/g, ' ').trim();
      const label = (name || '未命名便利贴') + ((+item.idx || 0) > 0 ? ' (' + ((+item.idx || 0) + 1) + ')' : '');
      const indexEl = document.createElement('span');
      indexEl.className = 'm-sticky-item-index';
      indexEl.textContent = index === null ? '' : String(index + 1) + '.';
      indexEl.setAttribute('aria-hidden', 'true');
      // 🆕 四类识别徽标：编号之后、名称之前。名称的 ellipsis 仍由 nameEl 自己负责，徽标不参与截断
      const kind = stickyKindOf(item);
      const kindMeta = STICKY_KIND_META[kind.kind];
      const kindTip = kindMeta.tip + (kind.src ? '：' + kind.src : '');
      const kindEl = document.createElement('span');
      kindEl.className = 'm-sticky-kind is-' + kind.kind;
      kindEl.textContent = kindMeta.mark;
      kindEl.title = kindTip;
      kindEl.setAttribute('aria-label', kindTip);
      const nameEl = document.createElement('button');
      nameEl.type = 'button';
      nameEl.className = 'mi m-sticky-item-name';
      nameEl.dataset.action = 'show';
      nameEl.dataset.key = item.key;
      nameEl.dataset.idx = String(item.idx || 0);
      nameEl.textContent = label;
      nameEl.title = label + '（点击显示该便利贴）';
      const stateEl = document.createElement('button');
      stateEl.type = 'button';
      stateEl.className = 'mi m-sticky-item-state' + (item.isOpen ? ' open' : '');
      stateEl.dataset.action = 'toggle';
      stateEl.dataset.key = item.key;
      stateEl.dataset.idx = String(item.idx || 0);
      stateEl.textContent = item.isOpen ? '开' : '关';
      stateEl.title = item.isOpen ? '点击关闭该便利贴' : '点击开启该便利贴';
      stateEl.setAttribute('aria-label', item.isOpen ? '关闭该便利贴' : '开启该便利贴');
      row.append(indexEl, kindEl, nameEl, stateEl);
      list.appendChild(row);
    };
    notesShown.forEach(appendNoteRow);
    if (inactiveShown.length) {
      const inactiveTitle = document.createElement('div');
      inactiveTitle.className = 'm-sticky-list-inactive-title';
      inactiveTitle.textContent = '未开启（不计入翻页 · 点「开」才加入）';
      list.appendChild(inactiveTitle);
      // ⚠️ 未开启项「不编号」：以前从 1 再数一遍，视觉上会和上方页次连成一片，
      //    让人误以为总页数是「已开启 + 未开启」（例：9 页 + 3 张未开启 = 看成 12 张）
      inactiveShown.forEach((item) => appendNoteRow(item, null));
    }
    // 🆕 有查詢但一張都不符合：給一句提示（與手機端「沒有符合」同調）
    if (q && matchCount === 0) {
      const empty = document.createElement('div');
      empty.className = 'm-sticky-list-title';
      empty.style.padding = '6px 9px';
      empty.textContent = '沒有符合「' + q + '」的便利貼';
      list.appendChild(empty);
    }
    // ⚠️ 展開與否只根據「整份清單有沒有便利貼」——**不可**因為過濾後 0 符合就移除 .open：
    //    搜尋框就在這個框裡，一移除 .open 會連標題＋搜尋框＋清單整個 display:none，
    //    使用者一輸入查不到的字就全消失、連清除都做不到（2026-10-25 實測回饋）。
    //    0 符合時保留展開，改在清單區顯示「沒有符合」提示即可。
    wrap.classList.toggle('open', allNotes.length > 0);
  } catch (error) {
    if (requestSeq !== stickyMenuLoadSeq) return;
    console.error('[StickyNote] 读取便利贴清单失败:', error);
    wrap.classList.remove('open');
  }
}

// 渲染第 i 张：切换 KEY/IDX（内容＋颜色/透明度按该便利贴自身状态），翻页窗几何保持不变
// 🆕 连续两次 show-page（校准＋跳转）会让两趟 renderFlipPage 交错：
//    旧那趟 await 回来后若继续写 DOM，会把画面盖回校准页 → 用序号守卫丢弃过期渲染。
let flipRenderSeq = 0;
async function renderFlipPage(i) {
  if (flipTotal === 0) return;
  // 🆕 非静默、非通知阶段的重绘＝使用者主动翻页/跳转 → 作废开机补跑窗口，别抢画面
  if (!notifyRendering && !flipRenderQuiet) notifyDeferCancel();
  const myRenderSeq = ++flipRenderSeq;
  // 🆕 通知期间使用者自己翻页（键盘／滑动／按钮）→ 放弃整个通知阶段，以使用者的操作为准
  if (notifyActive && !notifyRendering) notifyCancel();
  i = ((i % flipTotal) + flipTotal) % flipTotal; // 循环换页：越界自动首尾回绕（首⇄尾）
  flipIndex = i;
  // ★ v341：桌面编辑态翻页只换页、不换模式（与 LITE v340 同口径）。
  //   有未保存改动先保存（保存非破坏性，不会丢数据；失败则不翻）；不再弹 confirm 打断。
  //   编辑态保持 .editing，翻到新页后把 editArea 内容换成该页原文并重置折叠/脏标记。
  const stayEditing = !!editMode;
  if (stayEditing && editDirty) {
    if (!await saveNoteEdit()) return;
  }
  if (!stayEditing) {
    editMode = false;
    const noteEl0 = document.getElementById('note');
    if (noteEl0) noteEl0.classList.remove('editing');
    const eaEl0 = document.getElementById('editArea');
    if (eaEl0) eaEl0.style.boxShadow = '';
  }
  editDirty = false;
  resetDoneFold();
  syncEditSeg();
  showFlipPageToast('第 ' + (flipIndex + 1) + ' / ' + flipTotal + ' 张');
  await flushScrollSave();   // 🆕 换张前先记下「离开的这一张」的卷动位置（此刻 KEY/IDX 仍是它）
  //   ★ 2026-12-18：必须 await（writeScrollPos 会回传 promise），否则紧接的 sticky-note-get
  //     可能读到还没落盘的旧 scrollPos → 回到这一页时位置往上跳。
  KEY = flipOrder[i].key;
  IDX = +flipOrder[i].idx || 0;
  syncViewNoteMode();   // 🆕 翻页换到 VIEW 贴（或离开它）→ 只读把手显隐跟着换
  const listed = flipOrder[i];
  persistFlipPosition();   // 每次切页都记下「当前这张」，关窗/退出前至少已更新到内存
  rememberRefMeta(listed); // 翻页清单本身就带 notes/src（外部 include 文件的行程本地解析不到）
  if (stayEditing) {
    // 编辑态换页：textarea 换成新页原文，保持编辑模式不中断。
    const eaEl = document.getElementById('editArea');
    if (eaEl) { eaEl.value = getEventNotes(); eaEl.scrollTop = 0; eaEl.style.boxShadow = ''; }
    applyDoneFold();
    editAreaGutter.invalidate();
    editAreaGutter.start();
  }
  const parsedEvent = sourceEvent(KEY);
  const ev = listed ? Object.assign({}, parsedEvent || {}, listed, { key: KEY, uid: KEY }) : parsedEvent;
  if (!ev) {
    document.getElementById('title').textContent = '(无法载入该便利贴)';
    document.getElementById('meta').textContent = '';
    document.getElementById('tags').innerHTML = '';
    document.getElementById('body').innerHTML = '';
    applyColor();
    updateFlipInd();
    return;
  }
  // 颜色/透明度/字号：优先用该便利贴自身已存状态，否则退回纸质默认（淡黄底 + 纯黑字）
  const inst = (await ipcRenderer.invoke('sticky-note-get', { key: KEY, idx: IDX })) || {};
  if (myRenderSeq !== flipRenderSeq) return;   // 已被更新的翻页请求取代
  state.color = (inst && inst.color) ? inst.color : STICKY_DEF_BG;
  state.opacity = (inst && typeof inst.opacity === 'number') ? inst.opacity : 100;
  state.fontScale = (inst && typeof inst.fontScale === 'number') ? inst.fontScale : 1;
  state.fontColor = (inst && typeof inst.fontColor === 'string' && inst.fontColor) ? inst.fontColor : STICKY_DEF_FG;
  state.fontWeight = (inst && typeof inst.fontWeight === 'number') ? inst.fontWeight : 400;
  state.undoneChecksOnly = !!(inst && inst.undoneChecksOnly);
  // 🆕 翻页换到另一张便利贴：套用「该张」自己的排序偏好（须在下方 refreshNoteViewDisplay 之前设好）
  state.sortMode = (inst && (inst.sortMode === 'asc' || inst.sortMode === 'desc')) ? inst.sortMode : 'orig';
  state.scrollPos = (inst && typeof inst.scrollPos === 'number' && isFinite(inst.scrollPos)) ? Math.max(0, inst.scrollPos) : 0;
  noteDiagScroll('renderFlipPage:取到存档');
  // 🆕 返回原位：用「点击名称引用当时」的 scrollTop 覆盖该贴存档位置，并落盘成为新记忆。
  //   必须在改 state.scrollPos 之前调 writeScrollPos（它内部会比对旧值，先改就永远不写了）。
  if (pendingReturnScrollTop !== null) {
    const retTop = pendingReturnScrollTop;
    pendingReturnScrollTop = null;
    writeScrollPos(Math.max(0, retTop));
  }
  state.meteor = normalizeMeteor(inst && inst.meteor);

  renderMeta(ev);
  renderTags(ev);
  document.getElementById('note').style.setProperty('--ev-primary', ev.color || '#7c3aed');

  let html = '', titleHtml = '';
  try {
    const res = (await ipcRenderer.invoke('sticky-note-html', { key: KEY, idx: IDX })) || {};
    noteSetBodyDocRev(res.docRev);
    html = (typeof res.html === 'string') ? res.html : '';
    titleHtml = (typeof res.titleHtml === 'string') ? res.titleHtml : '';
  } catch (e) { html = ''; titleHtml = ''; }
  if (myRenderSeq !== flipRenderSeq) return;   // 已被更新的翻页请求取代
  const titleEl = document.getElementById('title');
  // 🆕 单段落 VIEW 贴：标题 tooltip（段落名称＋条件摘要）；多段落不挂。文字包进 .tt（no-drag），只写 data-tip。
  const tip = (ev && typeof ev.titleTip === 'string' && ev.titleTip) ? ev.titleTip : '';
  setStickyTitle(titleEl, titleHtml, ev.title, tip);
  // 🆕 移除 raw 原文兜底：html 缺失时留白，绝不以未渲染 Markdown 源呈现（如 "- [ ] 11111"）。
  noteSetBodyHtml(html);  // 折叠态已由主进程按目标页 id 注入 HTML
  noteApplyHighlight(); // 🆕 依當前定位詞重打高亮
  refreshNoteViewDisplay(); // 🆕 多段落 VIEW 便利贴：翻页重渲染后重新套用记忆的「顺序平铺／页签方式」与 active 段落
  syncUndoneChecksFilter();
  // VIEW 贴排序已统一收口在 refreshNoteViewDisplay() 末尾（normalize → capture → apply）
  applyColor();
  applyContentFont();
  restoreScrollPos('renderFlipPage');   // 🆕 还原这一张「上次离开前」的卷动位置
  noteDiagScroll('renderFlipPage:还原后');
  noteRendered = true;
  consumePendingFocusUnit();   // 🆕 消费「跳转到便利贴」顺带要定位+闪烁的小事件(群)
  syncTextAppearance();
  syncMeteorControls();   // 🆕 重绘当前便利贴后，把外框流星状态反映到菜单控制项
  // 透明度面板同步到当前便利贴自身状态
  const op = document.getElementById('opacity');
  if (op) { op.value = String(state.opacity); document.getElementById('opacityVal').textContent = state.opacity + '%'; }
  updateZoomInd();
  updateFlipInd();
  syncEditSeg();
}

function updateFlipInd() {
  updateFlipEdgeHandles();
}

function updateFlipEdgeHandles() {
  const prev = document.getElementById('flipPrevEdge');
  const next = document.getElementById('flipNextEdge');
  if (!prev || !next) return;
  const note = document.getElementById('note');
  const nearLeft = flipPointerX !== null && flipPointerX <= FLIP_EDGE_TRIGGER_PX;
  const nearRight = flipPointerX !== null && note.clientWidth - flipPointerX <= FLIP_EDGE_TRIGGER_PX;
  // 循环换页：首尾相连，左右边把手在「多于 1 张」时始终可点；仅 1 张则不显示
  const cyclic = flipTotal > 1;
  const prevPage = cyclic ? ((flipIndex - 1 + flipTotal) % flipTotal) + 1 : 0;
  const nextPage = cyclic ? ((flipIndex + 1) % flipTotal) + 1 : 0;
  prev.title = '前一笔 · 第 ' + prevPage + ' / ' + flipTotal + ' 张（循环）';
  next.title = '后一笔 · 第 ' + nextPage + ' / ' + flipTotal + ' 张（循环）';
  prev.classList.toggle('visible', cyclic && nearLeft);
  next.classList.toggle('visible', cyclic && nearRight);
}

// 翻页页次讯息框：画面正中央、透明度 70%、约 2cm 大字、1 秒自动关闭（连翻时重置计时）
let flipPageToastTimer = null;
function showFlipPageToast(text) {
  const el = document.getElementById('flipPageToast');
  if (!el) return;
  if (flipRenderQuiet) return; // 后台对齐清单的静默重绘不弹页次
  el.textContent = text;
  el.classList.add('show');
  if (flipPageToastTimer) clearTimeout(flipPageToastTimer);
  flipPageToastTimer = setTimeout(() => { el.classList.remove('show'); }, 1000);
}

function bindFlipNav() {
  const note = document.getElementById('note');
  const prevEdge = document.getElementById('flipPrevEdge');
  const nextEdge = document.getElementById('flipNextEdge');
  if (note) {
    // 翻页左右边的显隐统一交由 setupControls 的「边框带」逻辑驱动（含进入即显 / 自动隐藏），
    // 这里只同步指针横坐标，避免每次移动都重显而破坏自动隐藏语义
    note.addEventListener('pointermove', (e) => {
      flipPointerX = e.clientX;
    });
    note.addEventListener('pointerleave', () => {
      flipPointerX = null;
    });
    bindFlipSwipe(note);
  }
  if (prevEdge) prevEdge.onclick = (e) => { e.stopPropagation(); renderFlipPage(flipIndex - 1); armEdgeHandlesAutoHide(); };
  if (nextEdge) nextEdge.onclick = (e) => { e.stopPropagation(); renderFlipPage(flipIndex + 1); armEdgeHandlesAutoHide(); };
  window.addEventListener('keydown', (e) => {
    // 🆕 编辑模式、或焦点落在可输入控件时：所有按键交给文本编辑
    //    （← → ↑ ↓、空白、中英/输入法切换、复制粘贴等组合键），绝不抢去翻页
    if (editMode) return;
    const t = e.target;
    if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT'
              || (t.closest && t.closest('#editArea')))) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); renderFlipPage(flipIndex - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); renderFlipPage(flipIndex + 1); }
  });
}

// 🆕 鼠标左右拖拽（正文区）＝翻页；键盘 ←/→ 翻页另见上方绑定。
//    正文是 -webkit-app-region:no-drag，可安全接管；标题/边框仍是 OS 拖窗区，不抢。
//    ★ 2026-11-22：已移除触控板横向滚动（wheel deltaX）翻页——误触频繁，干扰正常便利贴操作。
const FLIP_SWIPE_IGNORE = 'button, a, input, textarea, select, label, pre, .flip-edge, .ev-md-check, .ev-md-edit, .md-unit-edit, .note-addcheck-menu, .addcheck-ov, .menu';
function bindFlipSwipe(note) {
  const blocked = () => editMode || !!document.querySelector('.addcheck-ov.show, .menu.open');
  let drag = null;
  note.addEventListener('pointerdown', (e) => {
    drag = null;
    if (flipTotal < 2 || blocked() || e.button !== 0) return;
    if (!e.target.closest || !e.target.closest('.body')) return;
    if (e.target.closest(FLIP_SWIPE_IGNORE)) return;
    drag = { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId };
  });
  window.addEventListener('pointerup', (e) => {
    const d = drag;
    drag = null;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Date.now() - d.t > 900) return;
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) sel.removeAllRanges();
    renderFlipPage(flipIndex + (dx < 0 ? 1 : -1));
  });
  window.addEventListener('blur', () => { drag = null; });
}

// ★ v351：编辑态行号条右键 → 「跳转到行号」菜单（自动定位也复用 gotoEditLine 核心）
(function bindGotoLineMenu() {
  const menu = document.getElementById('noteGotoLineMenu');
  if (!menu) return;
  document.addEventListener('contextmenu', (e) => {
    // ★ v352：行号条 pointer-events:none，右键会穿透到 textarea → 改判「点击 X 是否落在左侧行号条宽度内」。
    const wrap = e.target.closest && e.target.closest('#editAreaGutterWrap');
    const gutter = document.getElementById('editAreaGutter');
    if (!wrap || !gutter || !editMode) return;
    const wr = wrap.getBoundingClientRect();
    if (e.clientX > wr.left + gutter.offsetWidth || e.clientY < wr.top || e.clientY > wr.bottom) return;
    e.preventDefault();
    noteFindSameClose(); noteBlockMenuClose(); noteTermMenuClose(); noteMenuIncludeClose();
    const note = document.getElementById('note');
    const rect = note ? note.getBoundingClientRect() : { left: 0, top: 0 };
    menu.classList.add('open');
    menu.style.left = String(Math.max(2, e.clientX - rect.left)) + 'px';
    menu.style.top = String(Math.max(2, e.clientY - rect.top)) + 'px';
  });
  const form = menu.querySelector('[data-act="form"]');
  const input = menu.querySelector('.goto-line-input');
  menu.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!editMode) return;
    const item = e.target.closest && e.target.closest('[data-act="goto-line"]');
    if (item) {
      if (form) form.style.display = 'flex';
      if (input) {
        const ea = document.getElementById('editArea');
        const pos = ea ? ea.selectionStart : 0;
        input.value = String(pos != null ? String(ea.value).slice(0, pos).split('\n').length : 1);
        try { input.focus(); input.select(); } catch (_) {}
      }
      return;
    }
    if (e.target.closest && e.target.closest('.goto-line-go')) {
      const n = parseInt(String(input ? input.value : '').trim(), 10);
      menu.classList.remove('open');
      if (form) form.style.display = 'none';
      if (!Number.isFinite(n) || n < 1) { window.alert('请输入大于 0 的行号'); return; }
      gotoEditLine(n - 1, true);
    }
  });
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target === input) {
      e.preventDefault(); e.stopPropagation();
      const n = parseInt(String(input.value).trim(), 10);
      menu.classList.remove('open');
      form.style.display = 'none';
      if (Number.isFinite(n) && n >= 1) gotoEditLine(n - 1, true);
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (menu.classList.contains('open') && !(e.target.closest && e.target.closest('#noteGotoLineMenu'))) {
      menu.classList.remove('open');
    }
  }, true);
})();
// 🆕 右键 编辑小圆点 → 下拉菜单：checkbox 子事件（.ev-md-edit＝#noteFindSameMenu）／区块（.md-unit-edit＝#noteBlockMenu），两套全局绑定（分体/翻页模式共用，脚本载入即生效）
document.addEventListener('contextmenu', noteFindSameOpen);
document.addEventListener('contextmenu', noteBlockMenuOpen);
document.addEventListener('contextmenu', vsrGotoMenuOpen);
document.addEventListener('contextmenu', noteTermMenuOpen);
document.addEventListener('contextmenu', noteMenuIncludeOpen);
document.addEventListener('click', (e) => {
  const fsm = document.getElementById('noteFindSameMenu');
  if (fsm && fsm.classList.contains('open') && !(e.target.closest && e.target.closest('#noteFindSameMenu'))) noteFindSameClose();
  const bm = document.getElementById('noteBlockMenu');
  if (bm && bm.classList.contains('open') && !(e.target.closest && e.target.closest('#noteBlockMenu'))) noteBlockMenuClose();
  const vm = document.getElementById('vsrGotoMenu');
  if (vm && vm.classList.contains('open') && !(e.target.closest && e.target.closest('#vsrGotoMenu'))) vsrGotoMenuClose();
  const tm = document.getElementById('noteTermMenu');
  if (tm && tm.classList.contains('open') && !(e.target.closest && e.target.closest('#noteTermMenu'))) noteTermMenuClose();
  const im = document.getElementById('noteMenuIncludeMenu');
  if (im && im.classList.contains('open') && !(e.target.closest && e.target.closest('#noteMenuIncludeMenu'))) noteMenuIncludeClose();
  // 🆕 × 的关闭选项菜单：点别处收起，但点 × 自己要留给 toggle（否则永远只能开不能关）。
  const cm = document.getElementById('noteCloseMenu');
  if (cm && cm.classList.contains('open')
      && !(e.target.closest && e.target.closest('#noteCloseMenu'))
      && !(e.target.closest && e.target.closest('#miClose'))) noteCloseMenuHide();
}, true);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  // 🆕 Esc 只收起「关闭选项」这一层，绝不关便利贴窗口（编辑内容区块浮层的关闭锁定不变）。
  const cm = document.getElementById('noteCloseMenu');
  if (cm && cm.classList.contains('open')) { noteCloseMenuHide(); return; }
  const fsm = document.getElementById('noteFindSameMenu');
  if (fsm && fsm.classList.contains('open')) { noteFindSameClose(); return; }
  const bm = document.getElementById('noteBlockMenu');
  if (bm && bm.classList.contains('open')) { noteBlockMenuClose(); return; }
  const vm = document.getElementById('vsrGotoMenu');
  if (vm && vm.classList.contains('open')) { vsrGotoMenuClose(); return; }
  const tm = document.getElementById('noteTermMenu');
  if (tm && tm.classList.contains('open')) { noteTermMenuClose(); return; }
  const im = document.getElementById('noteMenuIncludeMenu');
  if (im && im.classList.contains('open')) { noteMenuIncludeClose(); return; }
  const ov = document.getElementById('findSameOv');
  if (ov && ov.classList.contains('show')) { hideNoteFindSame(); return; }
  const mt = document.getElementById('noteMoveToast');
  if (mt && mt.classList.contains('show')) { hideNoteMoveToast(); return; }
  const at = document.getElementById('autoTermOv');
  if (at && at.classList.contains('show')) { noteAutoTermClose(); return; }
});
(function bindFindSameOverlay() {
  const fsMenu = document.getElementById('noteFindSameMenu');
  if (fsMenu) {
    // 🆕 菜单项改事件委托（按 data-act 分流）：find＝找出相同的项目，del＝删除此小事件
    fsMenu.addEventListener('click', (e) => {
      const item = e.target.closest && e.target.closest('.nami');
      if (!item) return;
      e.stopPropagation();
      const act = item.getAttribute('data-act');
      if (act === 'goto-event') {
        // 🆕 切换到 Calendar 的编辑行程画面并把备注框滚到该小事件：三类便利贴共用同一份 target。
        //    · 一般／include 贴：srcUid＝便利贴 key（＝事件 uid，ro-* 亦可），line＝该贴备注的 0-based 行号
        //    · VIEW 投影贴：srcUid＝data-src（来源行程 uid），line＝来源行程备注里的行号
        //    主程式 tlOnStickyOpenEvent 带 lines/text 开窗 → tlFlashEventFormLines 滚动＋选中＋闪烁；
        //    ro 行程会开只读窗体（readOnly textarea 仍能 setSelectionRange 与卷动）。
        const t = noteFindSameTarget;
        noteFindSameClose();                 // 会清掉 target，故先存副本
        if (!t) return;
        noteFindSameOpenSourceEvent(t.srcUid,
          Number.isInteger(t.line) && t.line >= 0 ? [t.line] : [], t.text || '');
      }
      else if (act === 'find') noteFindSameRun();
      else if (act === 'move') { const t = noteFindSameTarget; noteFindSameClose(); noteFindSameMoveCheck(t); }
      else if (act === 'copy') { const t = noteFindSameTarget; noteFindSameClose(); noteFindSameCopy(t); }
      else if (act === 'show-content-window') {
        const t = noteFindSameTarget;
        noteFindSameClose();
        if (t) noteOpenDotContentWindow(t.dot, { kind: 'check', uid: t.srcUid || t.uid, line: t.line });
      }
      else if (act === 'del') noteFindSameDelete();
    });
  }
  const nbMenu = document.getElementById('noteBlockMenu');
  if (nbMenu) {
    // 🆕 区块菜单项事件委托（按 data-act 分流）：edit＝编辑该区块，copy＝复制整块内容，del＝删除此区块
    nbMenu.addEventListener('click', (e) => {
      const item = e.target.closest && e.target.closest('.nami');
      if (!item) return;
      e.stopPropagation();
      const act = item.getAttribute('data-act');
      const t = noteBlockMenuTarget;
      if (!t) { noteBlockMenuClose(); return; }
      if (act === 'goto-event') {
        // 🆕 区块圆点也走同一条定位管线：data-start/data-end 是多行区块的行号区间，
        //    主程式 tlFlashEventFormLines 会取首尾把整块选中并闪烁。
        const tt = t;
        const txt = noteDotBlockText(tt.dot);
        noteBlockMenuClose();
        noteFindSameOpenSourceEvent(tt.uid, [tt.start, tt.end], txt);
      }
      else if (act === 'edit') { const tt = t; noteBlockMenuClose(); const synth = { preventDefault() {}, stopPropagation() {}, target: tt.dot }; tlOpenEditBlockDialog(synth, tt.uid, tt.start, tt.end, tt.type); }
      // 🆕 2026-11-10：设定围栏颜色（只改开栏行的 fg/bg 属性段）
      else if (act === 'color') { const tt = t; noteBlockMenuClose(); noteGcOpenDialog(tt); }
      // 🆕 2026-11-17：设定围栏名称（只改开栏行 NAME=，其它属性原样保留）
      else if (act === 'name') { const tt = t; noteBlockMenuClose(); noteGnOpenDialog(tt); }
      else if (act === 'copy') { noteBlockMenuClose(); noteBlockCopy(t); }
      else if (act === 'show-content-window') {
        const tt = t;
        noteBlockMenuClose();
        noteOpenDotContentWindow(tt.dot, { kind: 'block', uid: tt.uid, start: tt.start, end: tt.end });
      }
      // 🆕 gp 小事件群：整群搬移（t 是关菜单前留下的副本，noteBlockMenuClose 清的是全域变量）
      else if (act === 'move') { noteBlockMenuClose(); noteBlockMove(t); }
      else if (act === 'del') { noteBlockMenuClose(); noteBlockDelete(t); }
    });
  }
  const vsrMenu = document.getElementById('vsrGotoMenu');
  if (vsrMenu) {
    // 🆕 切换徽标右键菜单项事件委托（按 data-act 分流）：open＝切换到来源行程编辑器；scroll＝仅滚动定位到 calendar
    vsrMenu.addEventListener('click', (e) => {
      const item = e.target.closest && e.target.closest('.nami');
      if (!item) return;
      e.stopPropagation();
      const act = item.getAttribute('data-act');
      const src = vsrGotoSrc;
      vsrGotoMenuClose();
      if (!src) return;
      if (act === 'open') noteFindSameOpenSourceEvent(src, []);          // 原左键行为
      else if (act === 'scroll') {
        // 🆕 仅滚动定位到 calendar 该事件所在位置（不开编辑器）：复用 wake-main-from-note action='scroll'
        try { ipcRenderer.invoke('wake-main-from-note', { key: src, action: 'scroll' }); }
        catch (err) { window.alert('滚动到该事件失败：' + (err && err.message ? err.message : err)); }
      }
    });
  }
  const termMenu = document.getElementById('noteTermMenu');
  if (termMenu) {
    // 🆕 TERM 胶囊右键菜单项委托（按 data-act 分流）：children／parent → 父阶过滤；detail → 只显示该术语＋围栏详细说明
    termMenu.addEventListener('click', (e) => {
      const item = e.target.closest && e.target.closest('.nami');
      if (!item || item.disabled) return;
      e.stopPropagation();
      const act = item.getAttribute('data-act');
      const name = noteTermMenuName;
      noteTermMenuClose();          // 会清掉 name，故先存副本
      if (!name) return;
      const mode = act === 'detail' ? 'detail' : (act === 'parent' ? 'parent' : 'children');
      try { ipcRenderer.invoke('wake-main-from-note', { key: KEY, action: 'glossary', term: name, mode: mode }); }
      catch (err) { window.alert('打开术语表失败：' + (err && err.message ? err.message : err)); }
    });
  }
  const includeMenu = document.getElementById('noteMenuIncludeMenu');
  if (includeMenu) {
    // 🆕 2026-12-24：include 选项右键菜单 → 回主窗跳到该 include 引用围栏的定义位置
    includeMenu.addEventListener('click', (e) => {
      const item = e.target.closest && e.target.closest('.nami');
      if (!item || item.disabled) return;
      e.stopPropagation();
      const t = noteMenuIncludeTarget;
      const act = item.getAttribute('data-act');
      noteMenuIncludeClose();       // 会清掉 target，故先存副本
      if (!t) return;
      if (act === 'show-include-window') {
        // 🆕 2026-12-28：全懒渲染——现算该选项完整内容（无 8K 截断），再交独立窗体入口。
        const opener = window.ViewStickyRules && window.ViewStickyRules.openContentWindow;
        if (typeof opener !== 'function') { window.alert('当前环境不支持打开独立窗体'); return; }
        const resolve = typeof window.gpLazyResolve === 'function' ? window.gpLazyResolve : null;
        // 展开结果框右键：直接取已渲染的 .gp-include-body（它不是懒加载 chip，⛔不走 gpLazyResolve）。
        const htmlPromise = t.fromBox
          ? String(((t.chip && t.chip.querySelector('.gp-include-body')) || {}).innerHTML || t.html || '')
          : (resolve ? resolve(t.chip) : (t.html || ''));
        Promise.resolve(htmlPromise)
          .then((html) => opener({
            id: 'include:' + t.name,
            title: t.name,
            html: html,
            sourceEl: document.getElementById('note'),
            bodyEl: document.getElementById('body'),
            emptyText: '<p>该选项暂无可显示内容</p>',
            dark: document.body.classList.contains('dark')
          }))
          .catch(() => {});
        return;
      }
      if (act !== 'jump-include') return;
      // ★ 2026-12-26：{enum} 日程项（STICKY/SCHEDULE 胶囊）→ 走 gp-locate-jump，
      //   与 enum 左键 ⏎ 按钮（.gp-locate-go）同一链路，⛔不当 schedule（{list...toMenu}）走 gp-schedule-jump（无 uid）。
      if (t.kind === 'enum-schedule') {
        const titleText = (document.getElementById('title') || {}).textContent || '';
        noteRecordJumpHistory({ action: 'gp-locate-jump', fields: { title: t.title, date: t.date, line: t.line || 1 } });
        ipcRenderer.invoke('wake-main-from-note', {
          key: KEY, idx: IDX, action: 'gp-locate-jump',
          fields: { title: t.title, date: t.date, line: t.line || 1 },
          scrollTop: currentScrollTop(),
          locate: noteLocateFromRef(t.chip),
          label: '便利贴「' + String(titleText).trim().slice(0, 24) + '」'
        }).catch(() => {});
        return;
      }
      // ★ 2026-12-25：schedule（{list STICKY/SCHEDULE ... toMenu}）项 → 跳转到该日程/便利贴，
      //   与 chip 预览里 ⏎ 按钮同一链路（gp-schedule-jump），⛔不当 include 跳围栏定义。
      if (t.kind === 'schedule') {
        const titleText = (document.getElementById('title') || {}).textContent || '';
        if (!t.viewKey) noteRecordJumpHistory({ action: 'gp-schedule-jump', fields: { title: t.title || t.name || '', date: String(t.date || ''), line: 1 } });
        ipcRenderer.invoke('wake-main-from-note', {
          key: KEY, idx: IDX, action: 'gp-schedule-jump', targetUid: t.viewKey || t.uid,
          targetTitle: t.name || '', targetDate: String(t.date || ''),
          scrollTop: currentScrollTop(),
          locate: noteLocateFromRef(t.chip),
          label: '便利贴「' + String(titleText).trim().slice(0, 24) + '」'
        }).catch(() => {});
        return;
      }
      noteRecordGpJumpHistory(t.name, t.kind === 'term');
      const titleText = (document.getElementById('title') || {}).textContent || '';
      ipcRenderer.invoke('wake-main-from-note', {
        key: KEY, idx: IDX, action: t.kind === 'term' ? 'gp-term-jump' : 'gp-name-jump', name: t.name,
        scrollTop: currentScrollTop(),
        localUnit: noteLocalUnitFromRef(t.chip),
        locate: noteLocateFromRef(t.chip),
        label: '便利贴「' + String(titleText).trim().slice(0, 24) + '」'
      }).catch(() => {});
    });
  }
  const fsOv = document.getElementById('findSameOv');
  if (fsOv) {
    const cb = document.getElementById('findSameCloseBtn');
    if (cb) cb.onclick = () => hideNoteFindSame();
    const mv = document.getElementById('findSameMoveBtn');
    if (mv) mv.addEventListener('click', (e) => { e.stopPropagation(); noteFindSameMove(); });
    // 🆕 结果项「切换」按钮：事件委托（按钮是 innerHTML 动态生成，无法逐个绑 onclick）
    fsOv.addEventListener('click', (e) => {
      const btn = e.target.closest && e.target.closest('.fs-jump');
      if (!btn) return;
      e.stopPropagation();
      const kind = btn.getAttribute('data-kind') || 'sticky';
      const line0 = parseInt(btn.getAttribute('data-line0') || '-1', 10);
      const done = parseInt(btn.getAttribute('data-done') || '0', 10);
      // 🆕 命中行区间（0-based，连续块含多行）：主程式行程表单据此闪烁定位
      const linesAttr = btn.getAttribute('data-lines') || '';
      const lines = linesAttr ? linesAttr.split(',').map((x) => parseInt(x, 10)).filter((x) => !isNaN(x)) : [];
      // 🆕 普通行程（如 VIEW 投影贴的来源行程）不在翻页清单里（没实体便利贴），无法用 renderFlipPage 翻；
      //    改用唤起主程式打开该行程表单（wake-main-from-note → open-sticky-event → tlOpenEventForm）。
      if (kind === 'event') noteFindSameOpenSourceEvent(btn.getAttribute('data-uid') || '', lines);
      else noteFindSameSwitchTo(btn.getAttribute('data-key') || '', line0, done, lines);
    });
    fsOv.addEventListener('click', (e) => { if (e.target === fsOv) hideNoteFindSame(); });
  }
  // 🆕 VIEW 投影贴「标题命中」单元与「分组标题」的「📍 切换」：直接唤起主程式打开该来源行程
  //   （标题在来源行程表单顶部），复用 noteFindSameOpenSourceEvent，不依赖「找出相同」（它按正文内容比对，标题不在正文里）。
  //   先判「📍 切换」按钮（避免与整块分组标题的点击重复触发），再判整块分组标题（.vsr-group-head）。
  document.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('.vsr-goto-source');
    if (btn) {
      e.stopPropagation();
      const src = btn.getAttribute('data-src') || '';
      if (src) noteFindSameOpenSourceEvent(src, []);
      return;
    }
    const head = e.target.closest && e.target.closest('.vsr-group-head');
    if (head) {
      e.stopPropagation();
      const src = head.getAttribute('data-src') || '';
      if (src) noteFindSameOpenSourceEvent(src, []);
    }
  });
  // 🆕 搬移结果 toast 的 ✕ 关闭钮
  const tc = document.getElementById('noteMoveToastClose');
  if (tc) tc.onclick = () => hideNoteMoveToast();
  // 🆕 VIEW 便利贴徽标：点开看 JSON 设定逻辑＋跳转维护作业
  setupViewBadge();
})();

// 🆕 2026-11-10：「设定围栏颜色」浮层交互（Enter 套用 · Esc 取消 · 点背罩取消）
(function bindGpColorDialog() {
  const ov = document.getElementById('gpColorOv');
  if (!ov) return;
  const bind = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
  };
  bind('gcApplyBtn', () => noteGcSave(false));
  bind('gcClearBtn', noteGcClear);
  bind('gcCancelBtn', noteGcCloseDialog);
  ov.addEventListener('click', (e) => { if (e.target === ov) noteGcCloseDialog(); });
  // 控件一变就重算预览与「将写入」标记（事件委托，动态填入的 <option> 也适用）
  ['input', 'change'].forEach((evt) => ov.addEventListener(evt, (e) => {
    if (e.target && e.target.id === 'gcGradOn') noteGcSyncGradRow();
    noteGcUpdatePreview();
  }));
  ov.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;   // IME 组字中不拦
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); noteGcCloseDialog(); return; }
    if (e.key === 'Enter' && e.target && e.target.tagName !== 'SELECT' && e.target.tagName !== 'BUTTON') {
      e.preventDefault(); e.stopPropagation(); noteGcSave(false);
    }
  }, true);
})();

// ── 🆕 2026-11-17：围栏名称浮层（#gpNameOv）事件绑定 ──────────────────────
(function bindGpNameDialog() {
  const ov = noteGnEl('gpNameOv');
  if (!ov) return;
  const bind = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
  };
  bind('gnApplyBtn', noteGnSave);
  bind('gnCancelBtn', noteGnCloseDialog);
  ov.addEventListener('click', (e) => { if (e.target === ov) noteGnCloseDialog(); });
  ['input', 'change'].forEach((evt) => ov.addEventListener(evt, noteGnUpdatePreview));
  ov.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;   // IME 组字中不拦
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); noteGnCloseDialog(); return; }
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); noteGnSave(); }
  }, true);
})();

// ── 🆕 三下 Shift 快捷插入标示（便利贴 ✎ 编辑浮层内）────────────────────────
//   NOTE_MARKER_DEFS 是唯一可信来源：以后要加新标示，只往这里加一条
//   { id, label, syntax, forbid, fields, build } —— 清单、表单、校验、预览、插入全部自动跟上，
//   不必再动 desktop-note.html 的 markup（浮层骨架是固定的 #noteMarkerOv）。
//   block=true 用于需要独占行的多行 Markdown 块，插入时自动留出段落边界；CheckBox 编辑会先切换到原文模式。
//   fields[].type：text | textarea | datetime | number | select | interval（数字＋单位，写回 numKey/unitKey）
//   校验：def.forbid 对所有文字栏位生效，f.forbid 是该栏位禁字（可单独使用，如术语栏禁「:」）；
//         def.check(values) 用来表达「跨栏位」的格式约束，回传一句要显示的错误、没问题就回空串。
//   build(values) 回传整串标示；插入点＝#addCheckInput 的游标（有选区则取代选区）。
// 🆕 花刮号指令共用的小工具：include/list/pmenu 三端参数栏「当前指令」同口径，只在浮层里组字。
function noteMarkerDirectiveQuote(v) {
  const s = String(v == null ? '' : v);
  if (s.indexOf('"') >= 0 && s.indexOf("'") < 0) return "'" + s + "'";
  if (s.indexOf('"') >= 0 && s.indexOf("'") >= 0) return '\u201C' + s + '\u201D';
  return '"' + s + '"';
}
function noteMarkerDirectiveBools(v, keys) {
  return keys.map((k) => (v[k] === '' || v[k] == null ? '' : ' ' + k + '=' + v[k])).join('');
}
// 2026-11-24：bool 参数统一二态 checkbox（与结果框 .gp-temp-toggle 同外观）——
//   勾选＝true、取消＝false，不再有「未指定／半选」。
//   def 是与「省略该参数」等价的初始值，让新建表单的默认勾选状态与渲染层默认行为一致：
//   include 的 showLabel/showDirective 省略＝false；list/pmenu 的 showDirective 省略＝显示（true）。
function noteMarkerDirectiveBoolField(key, label, def) {
  return { key: key, label: label, type: 'bool', def: def === 'true' ? 'true' : 'false' };
}
// 🆕 2026-12-29：参数栏位、组字、选区预设立即来自全端共享 GpDirectiveSchema（与属性调整框同一份表）
function noteMarkerSchemaBoolFields(kind) {
  const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || null;
  return S ? S.boolsOf(kind).map((p) => noteMarkerDirectiveBoolField(p.key, p.label, p.def)) : [];
}
function noteMarkerSchemaBuildBools(kind, v) {
  const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || null;
  return S ? S.buildBools(kind, v) : '';
}
function noteMarkerSchemaPresetBools(kind, attrs) {
  const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || null;
  return S ? S.presetBools(kind, attrs) : {};
}
function noteMarkerDirectivePatternField(kind, placeholder) {
  // 🆕 2026-12-29：{list}/{pmenu} 的 NAME／TERM／SCHEDULE 过滤栏统一带 ▼ 候选清单（保留自由输入与 * 通配）。
  return { key: 'pattern', label: '过滤条件（' + kind + '）', type: 'name-pick', gpKind: String(kind || 'NAME').toUpperCase(), forbid: '"}',
    placeholder: placeholder || '可留空＝全部；* 通配，如 *便利* 或 TERM*' };
}
function noteMarkerDirectiveBuild(head, kindKey, pattern, bools) {
  return '{' + head + (pattern ? ' ' + kindKey + '=' + noteMarkerDirectiveQuote(pattern) : ' ' + kindKey) + bools + '}';
}
// 🆕 2026-12-06：{enum} 的「每行一项」文本 ↔ 指令项目互转；裸行默认 TERM，[[术语]] 也按 TERM 收。
function noteMarkerUnquoteEnumName(raw) {
  let s = String(raw == null ? '' : raw).trim();
  const q = s.match(/^(?:"([^"]*)"|'([^']*)'|“([^”]*)”|‘([^’]*)’)$/);
  if (q) s = [q[1], q[2], q[3], q[4]].find((x) => x != null) || '';
  const b = s.match(/^\[\[([^\]\n]+)\]\]$/);
  if (b) s = String(b[1]).split(':')[0].trim();
  return s.trim();
}
// ★ 2026-12-06：TERM=/NAME= 项目对只解析一次；textarea 逐行输入与 directive 逗号列举共用同一口径。
//   引号内的逗号属于名称，不当分隔符；裸行（无 TERM=/NAME=）由 noteMarkerParseEnumItemsText 兜底成 TERM。
function noteMarkerParseEnumItemPairs(text) {
  const out = [];
  // 🆕 2026-12-09：项目头字扩到 STICKY/SCHEDULE（与 {locate STICKY} 同口径，后面可接 DATE= / LINE=）。
  const re = /\b(TERM|NAME|STICKY|SCHEDULE)\s*=\s*(?:"([^"]*)"|'([^']*)'|“([^”]*)”|‘([^’]*)’|([^,\s}]+))/gi;
  const src = String(text == null ? '' : text);
  const hits = [];
  let m;
  while ((m = re.exec(src)) !== null) {
    const raw = [m[2], m[3], m[4], m[5], m[6]].find((x) => x != null);
    const name = noteMarkerUnquoteEnumName(raw);
    if (name) hits.push({ kind: m[1].toUpperCase(), name: name, index: m.index, end: re.lastIndex });
  }
  const tailRead = (tail, key) => {
    const mm = String(tail || '').match(new RegExp('(?:^|[\\s,])' + key + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s,}]+))', 'i'));
    if (!mm) return '';
    return String([mm[1], mm[2], mm[3]].find((x) => x != null) || '').trim();
  };
  hits.forEach((h, i) => {
    const item = { kind: h.kind, name: h.name };
    if (h.kind === 'STICKY' || h.kind === 'SCHEDULE') {
      // ★ 只在这一项到「下一项头字」之间找 DATE/LINE；⛔不可用整份文字（会把下一项的 DATE 抢走）。
      const tail = src.slice(h.end, i + 1 < hits.length ? hits[i + 1].index : src.length);
      const date = tailRead(tail, 'DATE');
      const line = tailRead(tail, 'LINE') || tailRead(tail, 'ROW');
      if (date) item.date = date;
      if (/^\d+$/.test(line)) item.line = parseInt(line, 10);
    }
    out.push(item);
  });
  return out;
}
// 🆕 2026-12-09：表单「每行一项」与组字共用的单行写法——日程项要带 DATE/LINE，⛔不可只写头字＋名称。
function noteMarkerEnumItemLine(it) {
  const k = String((it && it.kind) || 'TERM').toUpperCase();
  const q = (v) => noteMarkerDirectiveQuote(String(v == null ? '' : v));
  let s = k + '=' + q(it && it.name);
  if (k === 'STICKY' || k === 'SCHEDULE') {
    if (it && it.date) s += ' DATE=' + q(it.date);
    if (it && it.line) s += ' LINE=' + String(it.line);
  }
  return s;
}
function noteMarkerParseEnumItemsText(raw) {
  const out = [];
  String(raw == null ? '' : raw).split(/\r?\n/).forEach((line) => {
    const s = line.trim();
    if (!s) return;
    const pairs = noteMarkerParseEnumItemPairs(s);
    if (pairs.length) out.push(...pairs);
    else {
      const name = noteMarkerUnquoteEnumName(s);
      if (name) out.push({ kind: 'TERM', name: name });
    }
  });
  return out;
}
function noteMarkerParseEnumTokenText(token) {
  const s = String(token == null ? '' : token);
  const items = noteMarkerParseEnumItemPairs(s);
  const read = (key) => {
    const mm = s.match(new RegExp('(?:^|[\\s,])' + key + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s,}]+))', 'i'));
    if (!mm) return '';
    return String([mm[1], mm[2], mm[3]].find((x) => x != null) || '').trim();
  };
  const bool = (key, dflt) => {
    const v = read(key).toLowerCase();
    if (!v) return dflt ? 'true' : 'false';
    return (v === 'true' || v === 'on' || v === '1' || v === 'yes') ? 'true' : 'false';
  };
  const lv = read('layout').toLowerCase();
  const av = read('action').toLowerCase();
  return {
    itemsText: items.map((it) => noteMarkerEnumItemLine(it)).join('\n'),
    layout: (lv === 'menu') ? 'menu' : ((lv === 'horizontal' || lv === 'h') ? 'horizontal' : 'vertical'),
    action: (av === 'jump' || av === 'locate') ? 'jump' : 'show',
    showDirective: bool('showDirective', true), folded: bool('folded', false)
  };
}
// ★ 2026-12-06：闹铃标记的「规则 ↔ 表单子栏位」共用解析，固定日期与循环规则都吃。
//   与主窗 tlAlertMarker 正则同口径：fixed / anniversary / everyday / w1-w5 / w1,w3,w5。
function noteMarkerParseAlertSchedule(schedule) {
  const s = String(schedule == null ? '' : schedule).trim().replace(/\s+/g, ' ').toLowerCase();
  let m = s.match(/^(\d{4}-\d{2}-\d{2}) (\d{2})(\d{2})$/);
  if (m) return { mode: 'fixed', date: m[1], time: m[2] + ':' + m[3], days: [] };
  m = s.match(/^everyday (\d{2})(\d{2})$/);
  if (m) return { mode: 'everyday', date: '', time: m[1] + ':' + m[2], days: [] };
  m = s.match(/^w([1-7])\s*-\s*w([1-7]) (\d{2})(\d{2})$/);
  if (m) {
    const days = [];
    for (let i = +m[1]; i <= +m[2]; i++) days.push(i);
    return { mode: 'weekdays', date: '', time: m[3] + ':' + m[4], days: days };
  }
  m = s.match(/^(w[1-7](?:\s*,\s*w[1-7])+) (\d{2})(\d{2})$/);
  if (m) return { mode: 'selected-days', date: '', time: m[2] + ':' + m[3],
    days: m[1].split(',').map((x) => parseInt(String(x).trim().replace(/^w/i, ''), 10)).filter((n) => n >= 1 && n <= 7) };
  m = s.match(/^anniversary (\d{4}-\d{2}-\d{2}) (\d{2})(\d{2})$/);
  if (m) return { mode: 'anniversary', date: m[1], time: m[2] + ':' + m[3], days: [] };
  return null;
}
// 建闹铃原文：循环规则不带「:否」，固定日期保留「:否」（与主窗渲染/完成状态同口径）。
function noteMarkerBuildAlertMarker(title, schedule, n, unit) {
  const s = String(schedule == null ? '' : schedule).trim().replace(/\s+/g, ' ').toLowerCase();
  const recurring = /^(?:anniversary \d{4}-\d{2}-\d{2} \d{4}|everyday \d{4}|w[1-7]\s*-\s*w[1-7] \d{4}|w[1-7](?:\s*,\s*w[1-7])+ \d{4})$/.test(s);
  return '[[alert:' + String(title == null ? '' : title).trim() + ':' + s + ':' +
    String(n == null ? '' : n).trim() + String(unit == null ? '' : unit).trim() + (recurring ? '' : ':否') + ']]';
}
// alert-schedule 的校验抽出来给 inline alert 与 alert 围栏共用，避免两处规则漂移。
function noteMarkerCheckAlertSchedule(schedule) {
  const s = String(schedule == null ? '' : schedule).trim().replace(/\s+/g, ' ').toLowerCase();
  const fixed = s.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{4})$/);
  const anniversary = s.match(/^anniversary (\d{4}-\d{2}-\d{2}) (\d{4})$/);
  const daily = s.match(/^everyday (\d{4})$/);
  const weekdays = s.match(/^w([1-7])\s*-\s*w([1-7]) (\d{4})$/);
  const weekdayList = s.match(/^(w[1-7](?:\s*,\s*w[1-7])+) (\d{4})$/);
  const time = fixed ? fixed[4] : (anniversary ? anniversary[2]
    : (daily ? daily[1] : (weekdayList ? weekdayList[2] : (weekdays ? weekdays[3] : ''))));
  if (!time || Number(time.slice(0, 2)) > 23 || Number(time.slice(2, 4)) > 59) {
    return '请选择固定日期、每天、周一至周五、自选星期或周年日，并填写有效时间';
  }
  if (fixed) {
    const date = new Date(Number(fixed[1]), Number(fixed[2]) - 1, Number(fixed[3]),
      Number(time.slice(0, 2)), Number(time.slice(2, 4)));
    if (date.getFullYear() !== Number(fixed[1]) || date.getMonth() !== Number(fixed[2]) - 1 ||
        date.getDate() !== Number(fixed[3])) return '固定日期无效，请检查年月日';
  }
  if (anniversary) {
    const [year, month, day] = anniversary[1].split('-').map(Number);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
      return '周年日期无效，请检查年月日';
    }
  }
  return '';
}
// 从选中/当前行的 [[alert:内容:规则:间隔[:是/否]]] 反查预填值；状态栏「是/否」由系统维护，不回填。
function noteMarkerParseAlertMarker(text) {
  const m = String(text == null ? '' : text).trim().match(
    /^\[\[alert:([\s\S]*?):((?:\d{4}-\d{2}-\d{2} \d{4})|(?:anniversary\s+\d{4}-\d{2}-\d{2}\s+\d{4})|(?:everyday\s+\d{4})|(?:w[1-7]\s*-\s*w[1-7]\s+\d{4})|(?:w[1-7](?:\s*,\s*w[1-7])+\s+\d{4}))\s*:\s*([1-9]\d*)\s*(m|h|d)(?:\s*:\s*[^\]]*)?\]\]$/i
  );
  if (!m) return null;
  return { msg: m[1].trim(), schedule: m[2].trim().replace(/\s+/g, ' ').toLowerCase(),
    n: m[3], unit: m[4].toLowerCase() };
}
// 🆕 三下 Shift 时从选区反查该开哪一个插字表单：只认花刮号指令，产出 { def, preset }。
//   参数值口径与 noteMarkerDirectiveQuote 一致（双引号/单引号/中文引号/裸值），大小写不敏感。
function noteMarkerParseDirectiveAttrs(token) {
  const m = String(token || '').trim().match(/^\{[ \t]*([A-Za-z_][\w-]*)([\s\S]*)\}$/);
  if (!m) return null;
  const bodyRaw = m[2] || '';
  // {NAME="X"} 这种「头＋=＋值」写法没有空格，bodyRaw 以 = 开头；剥掉 = 后统一交给各 head 分支解析。
  const body = bodyRaw.replace(/^\s*=\s*/, '');
  const attrs = {};
  const re = /([A-Za-z_][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|\u201C([^\u201D]*)\u201D|([^\s}]+))/g;
  let mm;
  while ((mm = re.exec(body))) {
    attrs[mm[1].toLowerCase()] = mm[2] != null ? mm[2] : (mm[3] != null ? mm[3] : (mm[4] != null ? mm[4] : (mm[5] || '')));
  }
  const kind = (body.trim().match(/^(NAME|TERM|SCHEDULE|STICKY|picture)\b/i) || [])[1] || '';
  return { head: m[1], body: body, bodyRaw: bodyRaw, attrs: attrs,
    kind: kind ? (kind.toLowerCase() === 'picture' ? 'picture' : kind.toUpperCase()) : '' };
}
// 🆕 2026-12-04：选字后感知——选中 [[术语]]／纯文字词组时直接开 TERM 编辑框并预填。
//   ⛔只认 {...} 会让 [[便利贴]] 退化成通用清单，用户三下 Shift 后还要自己找「📖 术语解释」。
function noteMarkerDetectFromBracketSelection(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return null;
  // ★ 2026-12-06：闹铃标记不再被 RESERVED 吞掉——固定日期与 everyday/weekdays 等循环规则都回填 alert 表单。
  const alertHit = noteMarkerParseAlertMarker(text);
  if (alertHit) {
    const def = (typeof NOTE_MARKER_DEFS !== 'undefined' ? NOTE_MARKER_DEFS : []).find((d) => d.id === 'alert');
    return def ? { def: def, preset: alertHit } : null;
  }
  const RESERVED = /^(alert|cp|cr|dl|remind|bookmark)\b/i;   // 其余 [[...]] 另有专属含义，交给清单别抢
  const m = text.match(/^\[\[([^\]\n]*)\]\]$/);
  let inner = null;
  if (m) inner = m[1];
  else if (!/[\[\]{}|\n]/.test(text) && text.length <= 40 && !RESERVED.test(text)) inner = text;
  if (inner == null) return null;
  const parts = inner.split(':');
  const term = String(parts[0] || '').trim();
  if (!term || RESERVED.test(term)) return null;
  const def = (typeof NOTE_MARKER_DEFS !== 'undefined' ? NOTE_MARKER_DEFS : []).find((d) => d.id === 'term');
  if (!def) return null;
  const preset = { term: term, def: '', domain: '', release: '', parent: '' };
  // 与 term 表单字段顺序同口径：释义 / 领域 / 发行 / 父阶；空段保持空字串。
  ['def', 'domain', 'release', 'parent'].forEach((key, i) => {
    if (i + 1 < parts.length) preset[key] = String(parts[i + 1]).trim();
  });
  return { def: def, preset: preset };
}
// {menu} 内层还有完整花刮号指令，普通 /\{[^{}]*\}/ 会在第一颗内层 } 截断；单独做配对扫描。
function noteMarkerScanMenuToken(text) {
  const s = String(text == null ? '' : text);
  const m = /\{\s*menu\b/i.exec(s);
  if (!m) return '';
  let depth = 0, i = m.index, quote = '';
  for (; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'" || c === '\u201C' || c === '\u2018') {
      quote = (c === '\u201C') ? '\u201D' : (c === '\u2018') ? '\u2019' : c;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return s.slice(m.index, i + 1); }
  }
  return '';
}
// 🆕 2026-12-29：只读 {menu} 最外层属性（花括号深度 1），⛔不把内层指令的同名参数当外层值。
function noteMarkerMenuOwnAttr(raw, key) {
  const s = String(raw == null ? '' : raw);
  let depth = 0, quote = '';
  const re = new RegExp('^' + key + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|\u201C([^\u201D]*)\u201D|([^\\s}]+))', 'i');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'" || c === '\u201C' || c === '\u2018') {
      quote = (c === '\u201C') ? '\u201D' : (c === '\u2018') ? '\u2019' : c;
      continue;
    }
    if (c === '{') { depth++; continue; }
    if (c === '}') { depth = Math.max(0, depth - 1); continue; }
    if (depth !== 1) continue;
    const m = re.exec(s.slice(i));
    if (m) { const v = [m[1], m[2], m[3], m[4]].find((x) => x != null); return v == null ? '' : String(v).trim(); }
  }
  return '';
}
function noteMarkerDetectFromSelection(raw) {
  const fixed = noteMarkerProvisionalClose(raw);
  const text = fixed.text;
  if (!text) return null;
  // ★ 2026-12-06：选区感知容忍常见拼错（截图实测 {LOCTE} 少一个 A），仍落到专属表单。
  //   这张表是唯一可信来源：token 探测正则也由它生成，避免「能识别但走不到表单」。
  const headAlias = {
    locte: 'locate', locat: 'locate',
    breakdonw: 'breakdown', breawdown: 'breakdown', breardown: 'breakdown',
    enmu: 'enum'
  };
  const headRe = '(include|macro|name|whereuse|list|pmenu|gp|locate|breakdown|enum|menu|' + Object.keys(headAlias).join('|') + ')';
  const tokens = [];
  const menuToken = noteMarkerScanMenuToken(text);
  if (menuToken) tokens.push(menuToken);
  (text.match(/\{[^{}]*\}/g) || []).forEach((t) => { if (tokens.indexOf(t) < 0) tokens.push(t); });
  const token = tokens.find((t) => new RegExp('^\\{' + headRe + '\\b', 'i').test(t)) || tokens[0];
  if (!token) return noteMarkerDetectFromBracketSelection(text);
  const p = noteMarkerParseDirectiveAttrs(token);
  if (!p) return null;
  const bool = (k) => Object.prototype.hasOwnProperty.call(p.attrs, k) ? String(p.attrs[k]) : '';
  const headRaw = p.head.toLowerCase();
  const head = headAlias[headRaw] || headRaw;
  if (head === 'macro') {
    return { def: NOTE_MARKER_DEFS.find((d) => d.id === 'macro'), preset: { name: p.attrs.name || '' } };
  }
  // 🆕 {menu}：内层指令原文整段带入表单；raw 字段保留 { } 与引号形态，不重写用户写法。
  if (head === 'menu') {
    const def = NOTE_MARKER_DEFS.find((d) => d.id === 'menu');
    // ★ 未闭合时菜单项目原文用原始半截，⛔不把为识别临时补的右括号带进表单。
    const rawBody = fixed.unclosed
      ? fixed.original.replace(/^\{[ \t]*menu\b/i, '').trim()
      : String(p.body || '').trim();
    const ownBools = {};
    noteMarkerSchemaBoolFields('menu').forEach((f) => { ownBools[f.key] = noteMarkerMenuOwnAttr(fixed.original, f.key); });
    return def ? { def: def, preset: Object.assign({ raw: fixed.unclosed ? rawBody : noteMarkerMenuStripOwnTail(rawBody) }, ownBools), unclosed: fixed.unclosed } : null;
  }
  // ★ 2026-12-06：{NAME="X"} 是独立名称引用，不是 {include NAME=...}；主窗/VIEW 仅容 '{' 与 NAME 间半角空白、仍不认 '|NAME='。
  if (head === 'name') {
    let name = String(p.attrs.name || '').trim();
    if (!name && /^=/.test(String(p.bodyRaw || '').trim())) {
      // {NAME=...}：= 已被 noteMarkerParseDirectiveAttrs 剥掉，body 就是值本身（含引号或裸值）。
      name = noteMarkerUnquoteEnumName(p.body);
    }
    if (!name) {
      const bare = p.body.trim().match(/^NAME\s*=\s*([\s\S]+)$/i);
      if (bare) name = noteMarkerUnquoteEnumName(bare[1]);
    }
    return { def: NOTE_MARKER_DEFS.find((d) => d.id === 'name-ref'), preset: { name: name } };
  }
  if (head === 'include') {
    const schedWord = (p.kind === 'SCHEDULE' || p.kind === 'STICKY') ? p.kind : '';
    const hasSched = !!schedWord || Object.prototype.hasOwnProperty.call(p.attrs, 'schedule')
      || Object.prototype.hasOwnProperty.call(p.attrs, 'sticky');
    const kind = p.kind ? (schedWord ? 'SCHEDULE' : p.kind)
      : (hasSched ? 'SCHEDULE' : (Object.prototype.hasOwnProperty.call(p.attrs, 'term') ? 'TERM'
      : (Object.prototype.hasOwnProperty.call(p.attrs, 'picture') ? 'picture' : 'NAME')));
    const key = kind.toLowerCase();
    return { def: NOTE_MARKER_DEFS.find((d) => d.id === 'gp-include'),
      preset: { kind, name: p.attrs[key] || p.attrs.sticky || p.attrs.schedule || '',
        date: p.attrs.date || '', headWord: schedWord || (p.attrs.sticky ? 'STICKY' : 'SCHEDULE'),
        ...noteMarkerSchemaPresetBools('include', p.attrs) } };
  }
  if (head === 'whereuse') {
    const kind = p.kind || (Object.prototype.hasOwnProperty.call(p.attrs, 'term') ? 'TERM'
      : (Object.prototype.hasOwnProperty.call(p.attrs, 'name') ? 'NAME' : 'TEXT'));
    return { def: NOTE_MARKER_DEFS.find((d) => d.id === 'whereuse'),
      preset: { kind, pattern: p.attrs[kind.toLowerCase()] || '', ...noteMarkerSchemaPresetBools('whereuse', p.attrs) } };
  }
  if (head === 'list' || head === 'pmenu') {
    // 🆕 2026-12-09：{list SCHEDULE} 与 {list STICKY} 通用——两种写法都开「日程清单」表单，并保留原文头字。
    const schedWord = head === 'list'
      ? String((p.body.trim().match(/^(SCHEDULE|STICKY)\b/i) || [])[1] || '').toUpperCase() : '';
    // ★ {list STICKY} 与 {list SCHEDULE} 都开「日程清单」表单：p.kind 可能是 STICKY，
    //   必须先归一成 SCHEDULE，否则会误落 {list NAME} 表单（{List STICKY} 编辑错表单真因）。
    const kind = (p.kind === 'STICKY' ? 'SCHEDULE' : p.kind) || (schedWord ? 'SCHEDULE'
      : (Object.prototype.hasOwnProperty.call(p.attrs, 'term') ? 'TERM' : 'NAME'));
    const id = 'gp-' + head + '-' + (kind === 'TERM' ? 'term' : (kind === 'SCHEDULE' ? 'schedule' : 'name'));
    // pattern 要按「原文实际写的头字」读：{list STICKY="*晨*"} 的值挂在 attrs.sticky 上。
    const patternKey = (kind === 'SCHEDULE' && schedWord) ? schedWord.toLowerCase() : kind.toLowerCase();
    const preset = { pattern: p.attrs[patternKey] || '', ...noteMarkerSchemaPresetBools(head + ':' + kind, p.attrs) };
    if (head === 'list' && kind === 'SCHEDULE') preset.headWord = schedWord || 'SCHEDULE';
    else if (head === 'pmenu' && kind === 'TERM') preset.all = bool('all');
    return { def: NOTE_MARKER_DEFS.find((d) => d.id === id), preset };
  }
  if (head === 'locate') {
    // 🆕 2026-12-27：{locate NAME="X"} / {locate TERM="X"} → 同一 locate 表单，定位类型下拉自动切换。
    //   STICKY/SCHEDULE 仍走三栏，保留原文头字；NAME/TERM 忽略附带 DATE/LINE（与渲染层同口径）。
    const nameVal = p.attrs.name || '';
    const termVal = p.attrs.term || '';
    const locateKind = nameVal ? 'NAME' : (termVal ? 'TERM'
      : (Object.prototype.hasOwnProperty.call(p.attrs, 'schedule') ? 'SCHEDULE' : 'STICKY'));
    return { def: NOTE_MARKER_DEFS.find((d) => d.id === 'locate'),
      preset: { locateKind: locateKind, headWord: locateKind, name: nameVal || termVal,
        sticky: p.attrs.sticky || p.attrs.schedule || '',
        date: p.attrs.date || noteMarkerInputDateTime(Date.now()).slice(0, 10),
        line: p.attrs.line || '1' } };
  }
  if (head === 'breakdown') {
    return { def: NOTE_MARKER_DEFS.find((d) => d.id === 'breakdown'),
      preset: { term: p.attrs.term || '', ...noteMarkerSchemaPresetBools('breakdown', p.attrs) } };
  }
  if (head === 'enum') {
    const ep = noteMarkerParseEnumTokenText(token);
    return { def: NOTE_MARKER_DEFS.find((d) => d.id === 'enum'),
      preset: { items: ep.itemsText, layout: ep.layout, action: ep.action,
        showDirective: ep.showDirective, folded: ep.folded } };
  }
  if (head === 'gp') {
    const name = token.replace(/^\{gp\b/i, '').replace(/^\s*:\s*/, '').replace(/\}$/, '').trim();
    return { def: NOTE_MARKER_DEFS.find((d) => d.id === 'gp'), preset: { name } };
  }
  return null;
}
// {include} 的「名称／路径」栏：NAME/TERM 从全量围栏下拉选，picture 维持文字路径。
// 数据源沿用 sticky-note-order 的 notes/events（与「找出相同项目」同一份快照），不另起一套扫描。
async function noteMarkerLoadGpNameChoices() {
  const out = { NAME: [], TERM: [], MACRO: [] };
  const seen = { NAME: new Map(), TERM: new Map() };
  const macroSeen = new Set();
  const normalizeMacroLibraryName = (value) => String(value || '')
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFF0D]/g, '-')
    .replace(/\s+/g, '').toLowerCase();
  const texts = [];
  const inp = document.getElementById('addCheckInput');
  if (inp && inp.value) texts.push(inp.value);
  let result = null;
  try { result = await noteGpReadCatalogSnapshot(); } catch (_) { result = null; }
  const push = (n) => { if (n && n.notes) texts.push(n.notes); };
  if (result && Array.isArray(result.notes)) result.notes.forEach(push);
  if (result && Array.isArray(result.events)) result.events.forEach(push);
  texts.forEach((raw) => {
    const lines = String(raw == null ? '' : raw).replace(/\r\n/g, '\n').split('\n');
    const scan = noteGpFenceScan(lines);
    scan.ranges.forEach((r) => {
      [['NAME', r.name], ['TERM', r.termName]].forEach(([kind, nm]) => {
        const s = String(nm == null ? '' : nm).trim();
        if (!s) return;
        const key = s.toLowerCase();
        if (!seen[kind].has(key)) seen[kind].set(key, s);
      });
      const libraryName = normalizeMacroLibraryName(r.name);
      if (libraryName !== normalizeMacroLibraryName('花刮号-宏定义库') &&
          libraryName !== normalizeMacroLibraryName('花刮号指令-宏定义库')) return;
      lines.slice(r.start + 1, r.end).forEach((line) => {
        const m = String(line || '').trim().replace(/^[-*+]\s+/, '').trim()
          .match(/^(?:"([^"\n]+)"|'([^'\n]+)'|“([^”\n]+)”)\s*(?::|→|=>)\s*".*"\s*$/);
        if (!m) return;
        const name = String(m[1] != null ? m[1] : (m[2] != null ? m[2] : m[3])).trim();
        const key = name.toLowerCase();
        if (name && !macroSeen.has(key)) {
          macroSeen.add(key);
          out.MACRO.push(name);
        }
      });
    });
  });
  out.NAME = Array.from(seen.NAME.values());
  out.TERM = Array.from(seen.TERM.values());
  // 🆕 2026-12-27：便利贴 TERM 候选本就来自围栏 r.termName（仅有围栏详细说明者），直接供 locate TERM 分池复用。
  out.LOCATE_TERM = out.TERM.slice();
  return out;
}
// ★ 2026-12-06：locate 标题栏向 combo「手动定位点设定」看齐——同一颗输入栏、同一套候选清单。
//   ⛔不再用勾选框＋下拉 select：输入即模糊筛选，双击输入框或点右侧 ▼ 开窗；点选回填标题＋日期。
//   候选来源、比对口径、显示（名称/日期/📌便利贴/行数）全部复用 noteGpLocateNameCandidates + noteGpShowLocateNamePicks。
function noteMarkerStickyTitleControl(f) {
  const wrap = document.createElement('span');
  wrap.className = 'nm-sticky-pick gp-return-name-field';
  const input = noteMarkerFieldInput(f);
  input.classList.add('nm-wide');
  wrap.appendChild(input);
  const caret = document.createElement('button');
  caret.type = 'button';
  caret.className = 'gp-return-name-caret';
  caret.title = '点此或双击输入框，列出可能的名称';
  caret.textContent = '\u25BC';
  wrap.appendChild(caret);
  const open = async (e) => {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    const old = wrap.querySelector('.gp-return-name-picks');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    let cands = [];
    try { cands = await noteGpLocateNameCandidates(input.value); } catch (_) { cands = []; }
    if (!cands.length) { showNoteMoveToast('找不到符合的日程名称', true); return; }
    noteGpShowLocateNamePicks(wrap, input, document.getElementById('nmf_date'), cands,
      () => noteMarkerUpdatePreview());
  };
  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    if (!String(input.value || '').trim()) return;
    timer = setTimeout(() => { open(); }, 180);
  });
  input.addEventListener('dblclick', open);
  caret.addEventListener('click', open);
  return wrap;
}
// ★ 2026-12-06：{NAME} 围栏名称栏也向 locate 标题栏看齐——输入框＋▼／双击／输入模糊筛选开窗。
//   候选沿用 noteMarkerLoadGpNameChoices() 的围栏名称（同一份 NAME/TERM 快照），点选只回填名称栏。
// 🆕 2026-12-09：开窗逻辑抽成共用函数——{enum} 的「名称」栏（TERM/NAME 池）走同一口径，⛔不另写一份。
function noteMarkerOpenNamePicks(wrap, input, choices) {
  const old = wrap.querySelector('.gp-return-name-picks');
  if (old && old.parentNode) old.parentNode.removeChild(old);
  const needle = noteNormManualTitle(String(input.value || '').replace(/\*/g, '').trim());
  const seen = Object.create(null);
  const names = (Array.isArray(choices) ? choices : []).map((n) => String(n == null ? '' : n).trim()).filter((s) => {
    if (!s || seen[s]) return false;
    if (needle && noteNormManualTitle(s).indexOf(needle) < 0) return false;
    seen[s] = true;
    return true;
  });
  if (!names.length) { showNoteMoveToast('找不到符合的围栏名称', true); return; }
  const box = document.createElement('div');
  box.className = 'gp-return-name-picks';
  const head = document.createElement('div');
  head.className = 'gp-return-name-picks-head';
  head.textContent = '找到 ' + names.length + ' 个名称，请选择：';
  box.appendChild(head);
  names.forEach((nm) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gp-return-name-pick';
    b.setAttribute('data-name', nm);
    const label = document.createElement('span');
    label.className = 'gp-return-name-pick-title';
    label.textContent = nm;
    b.appendChild(label);
    b.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      input.value = nm;
      if (box.parentNode) box.parentNode.removeChild(box);
      noteMarkerUpdatePreview();
    });
    box.appendChild(b);
  });
  wrap.appendChild(box);
}
function noteMarkerNamePickControl(f, choices) {
  const wrap = document.createElement('span');
  wrap.className = 'nm-name-pick gp-return-name-field';
  const input = noteMarkerFieldInput(f);
  input.classList.add('nm-wide');
  wrap.appendChild(input);
  const caret = document.createElement('button');
  caret.type = 'button';
  caret.className = 'gp-return-name-caret';
  caret.title = '点此或双击输入框，列出可选' + f.label;
  caret.textContent = '\u25BC';
  wrap.appendChild(caret);
  const open = async (e) => {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    const gk = String(f.gpKind || 'NAME').toUpperCase();
    let pool = gk;
    if (gk === 'WHEREUSE') {
      const kSel = document.getElementById('nmf_kind');
      pool = kSel ? String(kSel.value || 'TEXT').toUpperCase() : 'TEXT';
    }
    if (pool === 'TEXT') { showNoteMoveToast('TEXT 文字查询可自由输入 * 关键字', false); return; }
    if (pool === 'SCHEDULE' || pool === 'STICKY') {
      let cands = [];
      try { cands = await noteGpLocateNameCandidates(input.value); } catch (_) { cands = []; }
      if (!cands.length) { showNoteMoveToast('找不到符合的日程名称', true); return; }
      noteGpShowLocateNamePicks(wrap, input, null, cands, () => noteMarkerUpdatePreview());
      return;
    }
    const list = (choices && choices[pool]) || (Array.isArray(choices) ? choices : []);
    noteMarkerOpenNamePicks(wrap, input, list);
  };
  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    if (!String(input.value || '').trim()) return;
    timer = setTimeout(open, 180);
  });
  input.addEventListener('dblclick', open);
  caret.addEventListener('click', open);
  return wrap;
}
// 🆕 2026-12-09：view-sticky-rules.js 的「枚举项目编辑器」名称下拉钩子（便利贴窗没有 D，只能走 IPC）。
//   TERM/NAME → sticky-note-order 扫出的围栏/术语清单；STICKY/SCHEDULE → noteGpLocateNameCandidates（名称/日期/📌/行数）。
if (typeof window !== 'undefined') {
  window.gpEnumNameCandidatesHook = async (kind, partial) => {
    const k = String(kind || 'TERM').toUpperCase();
    const needle = String(partial || '').trim().toLowerCase();
    if (k === 'STICKY' || k === 'SCHEDULE') {
      try { return await noteGpLocateNameCandidates(partial); } catch (_) { return []; }
    }
    let choices = null;
    try { choices = await noteMarkerLoadGpNameChoices(); } catch (_) { choices = null; }
    return ((choices && choices[k]) || []).filter((nm) => !needle || String(nm).toLowerCase().indexOf(needle) >= 0);
  };
  window.gpShowEnumNamePicksHook = (panel, nameInput, dateInput, kind, cands) => {
    const k = String(kind || 'TERM').toUpperCase();
    if (k === 'STICKY' || k === 'SCHEDULE') {
      // ★ 与 {locate} 同一套候选窗：点选会把「名称＋日期」一起回填（用户要求）。
      noteGpShowLocateNamePicks(panel, nameInput, dateInput, cands, null);
      return;
    }
    noteMarkerOpenNamePicks(panel, nameInput, cands);
  };
  window.gpEnumToastHook = (msg, bad) => { showNoteMoveToast(String(msg || ''), !!bad); };
  // 🆕 2026-12-29：属性调整框过滤／查询栏 ▼ 候选钩子（复用同一份围栏名称池与 locate 日程候选窗）。
  window.gpFilterPickHooks = {
    candidates: async (pool, partial) => {
      const p = String(pool || '').toUpperCase();
      const S = window.GpDirectiveSchema || {};
      if (p === 'SCHEDULE') {
        try { return await noteGpLocateNameCandidates(partial); } catch (_) { return []; }
      }
      if (p !== 'NAME' && p !== 'TERM') return [];
      let choices = null;
      try { choices = await noteMarkerLoadGpNameChoices(); } catch (_) { choices = null; }
      return S.filterPickNames((choices && choices[p]) || [], partial);
    },
    showPicks: (wrap, input, pool, cands, fire) => {
      if (String(pool || '').toUpperCase() !== 'SCHEDULE') return false;
      noteGpShowLocateNamePicks(wrap, input, { value: '' }, cands, fire);
      return true;
    },
    toast: (msg, bad) => { showNoteMoveToast(String(msg || ''), !!bad); }
  };
}
function noteMarkerGpNameControl(f, kind, choices) {
  const wrap = document.createElement('span');
  wrap.className = 'nm-gp-name';
  if (kind === 'picture') {
    const el = noteMarkerFieldInput(f);
    el.classList.add('nm-wide');
    wrap.appendChild(el);
    return wrap;
  }
  const sel = document.createElement('select');
  sel.id = 'nmf_' + f.key;
  sel.classList.add('nm-wide');
  const list = (choices && choices[kind]) || [];
  if (!list.length) {
    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = '（没有可用的' + (kind === 'TERM' ? '术语' : '名称') + '，请自订）';
    sel.appendChild(empty);
  }
  list.forEach((nm) => {
    const o = document.createElement('option');
    o.value = nm; o.textContent = nm;
    sel.appendChild(o);
  });
  const custom = document.createElement('option');
  custom.value = '__custom__'; custom.textContent = '✎ 自订名称…';
  sel.appendChild(custom);
  wrap.appendChild(sel);
  const input = document.createElement('input');
  input.type = 'text';
  input.id = 'nmf_' + f.key + 'Custom';
  input.hidden = true;
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.placeholder = f.placeholder || '输入名称';
  wrap.appendChild(input);
  sel.addEventListener('change', () => {
    const custom = sel.value === '__custom__';
    sel.hidden = custom;
    input.hidden = !custom;
    if (custom) input.focus();
    noteMarkerUpdatePreview();
  });
  return wrap;
}
// ============================================================
// 🆕 2026-12-09：{enum} 的「选单式枚举项目编辑器」——类型＋名称（带下拉）＋日期＋行号，可加入／可删除。
//   ★ 与主窗 marker-quick-insert-main.js 的 tlMkEnumItemsControl 同源同口径。
//   ★ 真值仍然只写进隐藏的 #nmf_items（每行一项，noteMarkerEnumItemLine 口径），
//     所以 def 的 check／build／noteMarkerReadValues 一行都不用改，⛔不要另开一条取值链。
//   ★ 名称下拉按类型分池：TERM/NAME → noteMarkerLoadGpNameChoices()；
//     STICKY/SCHEDULE → noteGpLocateNameCandidates（点选连日期一起带入）。
const NOTE_MARKER_ENUM_KINDS = [
  ['TERM', '\u{1F4D6} 术语'], ['NAME', '{ } 名称'],
  ['STICKY', '\u{1F4C5} STICKY'], ['SCHEDULE', '\u{1F4C5} SCHEDULE']
];
// 🆕 2026-12-09：清单列用短标签——STICKY/SCHEDULE 等价，⛔不必在窄列里写「日程（SCHEDULE）」把名称挤掉。
function noteMarkerEnumKindShort(kind) {
  const k = String(kind || 'TERM').toUpperCase();
  return k === 'TERM' ? '\u{1F4D6} 术语' : (k === 'NAME' ? '{ } 名称' : '\u{1F4C5} 日程');
}
// 预设写回 #nmf_items 之后要重画清单：noteMarkerShowForm 在 noteMarkerApplyPreset 之后统一调用。
const noteMarkerEnumSyncers = [];
function noteMarkerEnumItemsControl(f, nameChoices) {
  const wrap = document.createElement('span');
  wrap.className = 'nm-enum-items';
  const hidden = noteMarkerFieldInput({ ...f, type: 'textarea' });   // #nmf_items：check/build 的唯一真值
  hidden.hidden = true;
  hidden.classList.add('nm-enum-hidden');
  wrap.appendChild(hidden);

  const list = document.createElement('ul');
  list.className = 'nm-enum-list';
  wrap.appendChild(list);

  const add = document.createElement('div');
  add.className = 'nm-enum-add';
  const kindSel = noteMarkerFieldSelect(f, 'enumKind', NOTE_MARKER_ENUM_KINDS, 'TERM');
  kindSel.setAttribute('aria-label', '项目类型');
  const nameField = document.createElement('span');
  nameField.className = 'gp-return-name-field nm-enum-name-field';
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.id = 'nmf_enumName';
  nameInput.className = 'nm-wide';
  nameInput.spellcheck = false;
  nameInput.autocomplete = 'off';
  nameInput.placeholder = '名称（点 ▼ 或双击从清单挑）';
  const caret = document.createElement('button');
  caret.type = 'button';
  caret.className = 'gp-return-name-caret';
  caret.title = '点此或双击输入框，列出可选名称';
  caret.textContent = '\u25BC';
  nameField.appendChild(nameInput);
  nameField.appendChild(caret);
  const dateInput = document.createElement('input');
  dateInput.type = 'text';
  dateInput.id = 'nmf_enumDate';
  dateInput.className = 'nm-enum-date';
  dateInput.placeholder = 'YYYY-MM-DD';
  dateInput.spellcheck = false;
  dateInput.autocomplete = 'off';
  const lineInput = document.createElement('input');
  lineInput.type = 'number';
  lineInput.id = 'nmf_enumLine';
  lineInput.className = 'nm-num nm-enum-line';
  lineInput.min = '1'; lineInput.step = '1'; lineInput.value = '1';
  lineInput.setAttribute('aria-label', '行号');
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'nm-enum-add-btn';
  addBtn.textContent = '\uFF0B 加入';
  add.appendChild(kindSel);
  add.appendChild(nameField);
  add.appendChild(dateInput);
  add.appendChild(lineInput);
  add.appendChild(addBtn);
  wrap.appendChild(add);

  const readSpecs = () => noteMarkerParseEnumItemsText(hidden.value);
  const writeSpecs = (items) => {
    hidden.value = (items || []).map((it) => noteMarkerEnumItemLine(it)).join('\n');
    renderList();
    noteMarkerUpdatePreview();
  };
  const renderList = () => {
    list.textContent = '';
    const items = readSpecs();
    if (!items.length) {
      const li = document.createElement('li');
      li.className = 'nm-enum-empty';
      li.textContent = '（还没有项目：在下方选「类型＋名称」后按「加入」）';
      list.appendChild(li);
      return;
    }
    items.forEach((it, idx) => {
      const sched = it.kind === 'STICKY' || it.kind === 'SCHEDULE';
      const li = document.createElement('li');
      li.className = 'nm-enum-row';
      li.setAttribute('data-enum-idx', String(idx));
      const k = document.createElement('span');
      k.className = 'nm-enum-kind';
      k.textContent = noteMarkerEnumKindShort(it.kind);
      const n = document.createElement('span');
      n.className = 'nm-enum-name';
      n.textContent = it.name;
      li.appendChild(k);
      li.appendChild(n);
      if (sched) {
        const m = document.createElement('span');
        m.className = 'nm-enum-meta';
        m.textContent = (it.date || '（未填日期）') + ' · 行 ' + (it.line || 1);
        li.appendChild(m);
      }
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'nm-enum-del';
      del.textContent = '\u2715';
      del.title = '删除此项目';
      del.setAttribute('data-enum-del', String(idx));
      del.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const next = readSpecs();
        next.splice(idx, 1);
        writeSpecs(next);
      });
      li.appendChild(del);
      list.appendChild(li);
    });
  };

  const openPicks = async (e) => {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    const kind = String(kindSel.value || 'TERM').toUpperCase();
    const old = nameField.querySelector('.gp-return-name-picks');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    if (kind === 'STICKY' || kind === 'SCHEDULE') {
      let cands = [];
      try { cands = await noteGpLocateNameCandidates(nameInput.value); } catch (_) { cands = []; }
      if (!cands.length) { showNoteMoveToast('找不到符合的日程名称', true); return; }
      // ★ 与 {locate} 表单同一套候选窗：点选会把「名称＋日期」一起回填（用户要求）。
      noteGpShowLocateNamePicks(nameField, nameInput, dateInput, cands, () => noteMarkerUpdatePreview());
      return;
    }
    noteMarkerOpenNamePicks(nameField, nameInput, (nameChoices && nameChoices[kind]) || []);
  };
  const syncKind = () => {
    const kind = String(kindSel.value || 'TERM').toUpperCase();
    const sched = kind === 'STICKY' || kind === 'SCHEDULE';
    dateInput.disabled = !sched;
    lineInput.disabled = !sched;
    dateInput.placeholder = sched ? 'YYYY-MM-DD' : '（日程项目才用）';
    const old = nameField.querySelector('.gp-return-name-picks');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  };
  const doAdd = () => {
    const kind = String(kindSel.value || 'TERM').toUpperCase();
    const name = String(nameInput.value || '').trim();
    if (!name) { showNoteMoveToast('请先填名称（或从 ▼ 清单挑一个）', true); nameInput.focus(); return; }
    const sched = kind === 'STICKY' || kind === 'SCHEDULE';
    const date = String(dateInput.value || '').trim();
    const S = window.GpDirectiveSchema || {};
    const isViewName = !!(S.isViewScheduleName && S.isViewScheduleName(name));
    if (sched && !isViewName && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      showNoteMoveToast('日程项目的日期请填 YYYY-MM-DD（从 ▼ 清单挑会自动带入）', true);
      dateInput.focus();
      return;
    }
    const it = { kind: kind, name: name };
    if (sched) { it.date = date; it.line = Math.max(1, parseInt(lineInput.value, 10) || 1); }
    const next = readSpecs();
    next.push(it);
    writeSpecs(next);
    nameInput.value = '';
    dateInput.value = '';
    lineInput.value = '1';
    nameInput.focus();
  };

  kindSel.addEventListener('change', syncKind);
  addBtn.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); doAdd(); });
  // 新增列按 Enter ＝「加入项目」（⛔不是插入整段指令；noteMarkerOnKeydown 已对 .nm-enum-add 让位）。
  add.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.isComposing || ev.keyCode === 229) return;
    if (ev.target && ev.target.tagName === 'BUTTON') return;
    ev.preventDefault(); ev.stopPropagation();
    doAdd();
  });
  let timer = null;
  nameInput.addEventListener('input', () => {
    clearTimeout(timer);
    if (!String(nameInput.value || '').trim()) return;
    timer = setTimeout(() => { openPicks(); }, 180);
  });
  nameInput.addEventListener('dblclick', openPicks);
  caret.addEventListener('click', openPicks);

  syncKind();
  renderList();
  noteMarkerEnumSyncers.push(renderList);
  return wrap;
}
// ============================================================
// 🆕 2026-12-29：{menu} 快捷插字表单——直接比照「属性调整框」的菜单项编辑器：
//   逐项「标签输入 ＋ 指令原文预览 ＋ ✎ 指令 ＋ ✕」、新增列「标签 ＋ 指令原文 ＋ ＋ 加入」，
//   ⛔不用名称池当标签下拉。真值仍写隐藏 #nmf_raw（check/build 唯一真值，⛔不改取值链）。
//   非标准旧写法（如 "花"）原样保留可改可删、不改写。
// 🆕 2026-12-30：✎ 指令 改为打开完整参数子窗体（与「属性调整」同口径），⛔不再行内裸输原文。
let noteMarkerSubReturn = null;                       // 子窗体取消/Esc 时返回外层 {menu} 表单的钩子
let noteMarkerMenuAddDraft = { label: '', dir: '' };  // 新增行草稿，跨子窗体保留
function noteMarkerMenuQuoteLabel(v) {
  const s = String(v == null ? '' : v);
  if (s.indexOf('"') >= 0 && s.indexOf("'") < 0) return "'" + s + "'";
  if (s.indexOf('"') >= 0 && s.indexOf("'") >= 0) return '\u201C' + s + '\u201D';
  return '"' + s + '"';
}
function noteMarkerMenuStripQuote(v) {
  const s = String(v == null ? '' : v).trim();
  const m = s.match(/^(["'\u201C\u2018])([\s\S]*)(["'\u201D\u2019])$/);
  if (!m) return s;
  const pair = (m[1] === '\u201C' && m[3] === '\u201D') || (m[1] === '\u2018' && m[3] === '\u2019') || m[1] === m[3];
  return pair ? m[2].trim() : s;
}
function noteMarkerMenuReQuote(oldPrefix, clean) {
  const s = String(oldPrefix || '').trim();
  if (s === clean) return clean;   // 原本无引号 → 维持无引号写法
  const m = s.match(/^(["'\u201C\u2018])([\s\S]*)(["'\u201D\u2019])$/);
  if (m && ((m[1] === '\u201C' && m[3] === '\u201D') || (m[1] === '\u2018' && m[3] === '\u2019') || m[1] === m[3])) {
    return m[1] + clean + m[3];    // 沿用原引号种类
  }
  return /[\s=]/.test(clean) ? noteMarkerMenuQuoteLabel(clean) : clean;
}
// ══ 🆕 2027-01-01：本地兜底版（与 view-sticky-rules.js 同口径逐字一致）══
//   用户环境曾出现 vsr 旧缓存钉死（表单 1 项+预览不缩进而 desktop-note.js 已新）——
//   ⛔不再依赖 vsr 的 window 导出：window 上有新版就用新版，没有就走本地同款。
function noteMarkerMenuItemsScanLocal(raw) {
  var body = String(raw == null ? '' : raw).replace(/\r\n/g, '\n').trim();
  var items = [];
  var p = 0, lastEnd = 0;
  while (p < body.length) {
    while (p < body.length && /[\s,]/.test(body[p])) p++;
    if (p >= body.length) break;
    var label = '', quote = '';
    var c = body[p];
    if (c === '"' || c === "'" || c === '\u201C' || c === '\u2018') {
      var closeCh = (c === '\u201C') ? '\u201D' : (c === '\u2018') ? '\u2019' : c;
      var qStart = p++;
      var lStart = p;
      while (p < body.length && body[p] !== closeCh) p++;
      if (p >= body.length) break;                     // 未闭合引号：剩余整段归 tail
      label = body.slice(lStart, p).trim();
      p++;                                             // 吃掉右引号
      quote = body.slice(qStart, p);
    } else if (c === '{') {                            // 也接受 {插入}={...}（花刮号包标签）
      var qStart2 = p;
      var end = body.indexOf('}', p + 1);
      if (end < 0) break;
      label = body.slice(p + 1, end).trim();
      p = end + 1;
      quote = body.slice(qStart2, p);
    } else break;                                      // 裸标签等非标准开头：交回逐行旧口径
    while (p < body.length && /\s/.test(body[p])) p++;
    if (body[p] !== '=') break;
    p++;
    while (p < body.length && /\s/.test(body[p])) p++;
    if (body[p] !== '{') break;
    var dStart = p;
    var depth = 0, dq = '';
    for (; p < body.length; p++) {
      var ch = body[p];
      if (dq) { if (ch === dq) dq = ''; continue; }
      if (ch === '"' || ch === "'" || ch === '\u201C' || ch === '\u2018') {
        dq = (ch === '\u201C') ? '\u201D' : (ch === '\u2018') ? '\u2019' : ch;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { p++; break; } }
    }
    var directive = body.slice(dStart, p);
    if (label && directive) {
      items.push({ label: label, quote: quote || ('"' + label + '"'), directive: directive });
      lastEnd = p;
    } else break;
  }
  return { items: items, tail: body.slice(lastEnd).trim() };
}
// ★ menu 自身尾部参数由表单字段与通用栏重建，⛔不能再留在「菜单项目」raw 里，否则 build 后尾部重复。
function noteMarkerMenuStripOwnTail(rawBody) {
  const scanFn = (typeof window !== 'undefined' && typeof window.gpMenuItemsScan === 'function')
    ? window.gpMenuItemsScan : noteMarkerMenuItemsScanLocal;
  const s = String(rawBody == null ? '' : rawBody).trim();
  const sc = typeof scanFn === 'function' ? scanFn(s) : null;
  if (!sc || !sc.tail || !sc.items || !sc.items.length) return s;
  // tail 必须全是 key=value 参数才剥；含裸文本时宁可保留原样，⛔丢字。
  if (!/^(?:[A-Za-z_][\w-]*\s*=\s*(?:"[^"]*"|'[^']*'|\u201C[^\u201D]*\u201D|\u2018[^\u2019]*\u2018|[^\s}]+)\s*)+$/.test(sc.tail)) return s;
  const pos = s.lastIndexOf(sc.tail);
  return pos < 0 ? s : s.slice(0, pos).trim();
}
function noteMarkerPrettyDirectiveLocal(text) {
  const src = String(text == null ? '' : text);
  const trimmed = src.trim();
  if (!trimmed || trimmed.charAt(0) !== '{') return src;
  function closeOf(s, openIdx) {           // 与 openIdx 处的 { 配对的 } 下标（引号内不计数），-1＝不配
    let depth = 0, q = '';
    for (let i = openIdx; i < s.length; i++) {
      const c = s.charAt(i);
      if (q) { if (c === q) q = ''; continue; }
      if (c === '"' || c === '\u201c') { q = (c === '\u201c') ? '\u201d' : '"'; continue; }
      if (c === '\\') { i++; continue; }
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) return i; }
    }
    return -1;
  }
  function childrenOf(s) {                 // s 不含最外层花括号：顶层嵌套 {...} 的 [start,end] 列表
    const out = [];
    let q = '';
    for (let i = 0; i < s.length; i++) {
      const c = s.charAt(i);
      if (q) { if (c === q) q = ''; continue; }
      if (c === '"' || c === '\u201c') { q = (c === '\u201c') ? '\u201d' : '"'; continue; }
      if (c === '\\') { i++; continue; }
      if (c === '{') {
        const end = closeOf(s, i);
        if (end < 0) return null;
        out.push([i, end]);
        i = end;
      }
    }
    return out;
  }
  function render(content, indent) {
    const kids = childrenOf(content);
    if (!kids) return null;
    if (!kids.length) return '{' + content.trim() + '}';
    const m = content.match(/^\s*([^\s{]+)/);
    const name = m ? m[1] : '';
    let pos = m ? m[0].length : 0;
    const innerPad = '  '.repeat(indent + 1);
    const lines = ['{' + name];
    for (let k = 0; k < kids.length; k++) {
      const cs = kids[k][0], ce = kids[k][1];
      const label = content.slice(pos, cs).trim();
      const child = render(content.slice(cs + 1, ce), indent + 1);
      if (child == null) return null;
      lines.push(innerPad + (label || '') + child);
      pos = ce + 1;
    }
    const tail = content.slice(pos).trim();
    if (tail) lines.push(innerPad + tail);
    lines.push('  '.repeat(indent) + '}');
    return lines.join('\n');
  }
  const close = closeOf(trimmed, 0);
  if (close < 0 || close !== trimmed.length - 1) return src;
  const out = render(trimmed.slice(1, close), 0);
  return out == null ? src : out;
}
// ══ 🆕 2027-01-01：展开结果框两段指令（文本中的指令 .gp-include-directive / 当前执行 .gp-exec-directive-code）
//   按嵌套缩进显示 —— 与属性抽屉两栏同口径（noteMarkerPrettyDirectiveLocal），纯显示层。
//   ★ 复用同一口径：⛔不改原节点的 textContent（全应用解析/写回定位都读它当「原文」），
//     改为并列一个 pretty 镜像元素（.gp-include-directive-pretty / .gp-exec-directive-code-pretty），
//     原节点加 data-gp-pretty-raw 由 CSS 隐藏（原文仍留在 DOM）。读取点零改动。
//   本文件被主窗/便利贴/独立窗体/LITE(vsr.js) 全部加载 → 单点实现；MutationObserver 只认新增的相关节点。
function gpPrettySyncExecCode(exec) {
  if (!exec || !exec.parentNode) return;
  const doc = exec.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return;
  const raw = String(exec.textContent || '');
  const pretty = noteMarkerPrettyDirectiveLocal(raw);
  let mir = exec.nextSibling;
  if (mir && !(mir.nodeType === 1 && mir.classList && mir.classList.contains('gp-exec-directive-code-pretty'))) mir = null;
  if (!pretty || pretty === raw) {
    if (mir && mir.parentNode) mir.parentNode.removeChild(mir);
    exec.removeAttribute('data-gp-pretty-raw');
    return;
  }
  if (!mir) {
    mir = doc.createElement('code');
    mir.className = 'gp-exec-directive-code-pretty';
    exec.parentNode.insertBefore(mir, exec.nextSibling);
  }
  if (mir.textContent !== pretty) mir.textContent = pretty;
  exec.setAttribute('data-gp-pretty-raw', '1');
  gpDirDiffApplyPair(exec.parentNode.closest ? exec.parentNode.closest('.gp-include-box') : null);
}
function gpPrettySyncDirectives(root) {
  if (typeof document === 'undefined') return;
  const scope = (root && root.querySelectorAll) ? root : document;
  const incs = [];
  if (scope.matches && scope.matches('.gp-include-directive')) incs.push(scope);
  const found = scope.querySelectorAll ? scope.querySelectorAll('.gp-include-directive') : [];
  for (let i = 0; i < found.length; i++) incs.push(found[i]);
  for (let i = 0; i < incs.length; i++) {
    const el = incs[i];
    if (el.getAttribute('data-gp-pretty-done') === '1') continue;
    el.setAttribute('data-gp-pretty-done', '1');
    const raw = String(el.textContent || '');
    const pretty = noteMarkerPrettyDirectiveLocal(raw);
    if (!pretty || pretty === raw || !el.parentNode) continue;
    const doc = el.ownerDocument || document;
    const box = doc.createElement('div');
    box.className = 'gp-include-directive-pretty';
    box.textContent = pretty;
    if (el.hidden) box.hidden = true;
    el.parentNode.insertBefore(box, el.nextSibling);
    el.setAttribute('data-gp-pretty-raw', '1');
  }
  const execs = [];
  if (scope.matches && scope.matches('.gp-exec-directive-code')) execs.push(scope);
  const foundExec = scope.querySelectorAll ? scope.querySelectorAll('.gp-exec-directive-code') : [];
  for (let j = 0; j < foundExec.length; j++) execs.push(foundExec[j]);
  for (let j = 0; j < execs.length; j++) gpPrettySyncExecCode(execs[j]);
  const boxes = scope.querySelectorAll ? scope.querySelectorAll('.gp-include-box') : [];
  for (let k = 0; k < boxes.length; k++) gpDirDiffApplyPair(boxes[k]);
  if (scope.classList && scope.classList.contains('gp-include-box')) gpDirDiffApplyPair(scope);
}
// 🆕 2027-01-01：结果框上下两段（文本中的指令 / 当前执行）差异高亮，复用 vsr gpDirDiffHighlight。
function gpDirDiffApplyPair(box) {
  if (!box || !box.querySelector || typeof window === 'undefined' ||
      typeof window.gpDirDiffHighlight !== 'function') return;
  const srcRaw = box.querySelector(':scope > .gp-include-directive');
  const execRaw = box.querySelector(':scope > .gp-exec-directive .gp-exec-directive-code');
  const srcMir = box.querySelector(':scope > .gp-include-directive-pretty');
  const execMir = box.querySelector(':scope > .gp-exec-directive .gp-exec-directive-code-pretty');
  if (!srcRaw || !execRaw || !srcMir || !execMir) return;
  const a = noteMarkerPrettyDirectiveLocal(String(srcRaw.textContent || '').trim());
  const b = noteMarkerPrettyDirectiveLocal(String(execRaw.textContent || ''));
  const key = typeof window.gpDirDiffKeyOf === 'function'
    ? window.gpDirDiffKeyOf(a) + '|' + window.gpDirDiffKeyOf(b)
    : a.length + '|' + b.length;
  if (srcMir.getAttribute('data-gp-diff-key') === key &&
      execMir.getAttribute('data-gp-diff-key') === key) return;
  const res = a === b ? [a, b] : window.gpDirDiffHighlight(a, b);
  srcMir.setAttribute('data-gp-diff-key', key);
  execMir.setAttribute('data-gp-diff-key', key);
  srcMir.innerHTML = res[0];
  execMir.innerHTML = res[1];
}
window.gpDirDiffApplyPair = gpDirDiffApplyPair;
if (typeof window !== 'undefined') {
  window.gpPrettySyncDirectives = gpPrettySyncDirectives;
  window.gpPrettySyncExecCode = gpPrettySyncExecCode;
}
if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.documentElement) {
  const gpPrettyObs = new MutationObserver((muts) => {
    for (let i = 0; i < muts.length; i++) {
      const m = muts[i];
      const tg = m.target;
      if (tg && tg.nodeType === 1 && tg.classList && tg.classList.contains('gp-exec-directive-code')) {
        gpPrettySyncExecCode(tg);
        continue;
      }
      const list = m.addedNodes || [];
      for (let j = 0; j < list.length; j++) {
        const n = list[j];
        if (!n || n.nodeType !== 1) continue;
        if (n.classList && (n.classList.contains('gp-include-directive-pretty') || n.classList.contains('gp-exec-directive-code-pretty'))) continue;
        if ((n.classList && (n.classList.contains('gp-include-directive') || n.classList.contains('gp-exec-directive-code'))) ||
            (n.querySelector && n.querySelector('.gp-include-directive, .gp-exec-directive-code'))) {
          gpPrettySyncDirectives(n);
        }
      }
    }
  });
  gpPrettyObs.observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading' && document.addEventListener) {
    document.addEventListener('DOMContentLoaded', () => gpPrettySyncDirectives(document));
  } else {
    gpPrettySyncDirectives(document);
  }
}
function gpGpDrawerSync(box) {
  if (!box || !box.querySelector) return;
  const text = gpGpDrawerBuildDirective(box);
  const out = box.querySelector('.gp-drawer-directive');
  const src = box.querySelector('.gp-drawer-source-directive');
  const dirEl = box.querySelector('.gp-include-directive');
  const rawSrc = dirEl ? String(dirEl.textContent || '').trim() : '';
  const prettySrc = noteMarkerPrettyDirectiveLocal(rawSrc);
  const prettyOut = noteMarkerPrettyDirectiveLocal(text);
  const diff = (typeof window !== 'undefined' && typeof window.gpDirDiffHighlight === 'function')
    ? window.gpDirDiffHighlight(prettySrc, prettyOut) : [prettySrc, prettyOut];
  if (out) { out.setAttribute('data-raw', text); out.innerHTML = diff[1]; }
  if (src) { src.setAttribute('data-raw', rawSrc); src.innerHTML = diff[0]; }
  const exec = box.querySelector('.gp-exec-directive-code');
  if (exec) { exec.textContent = text; gpPrettySyncExecCode(exec); }
  gpDirDiffApplyPair(box);
  gpCaptionTooltip(box);
}
// 🆕 2026-12-25：{list NAME ... toMenu=true} 抽屉勾选「转成 menu」后按「✓ 确认」就地预览成 menu 选单。
//   ★ 保留原 .gp-include-directive（「文本中的指令」仍是 {list ...}）与原抽屉（含 toMenu 勾选）；
//     只把结果区换成 menu chips 并叠加 menu 委托所需 class/data，⛔不写回原文。
const gpListAsMenuBackup = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;
function gpGpDrawerListAsMenuRestore(box) {
  if (!box || box.getAttribute('data-gp-list-as-menu') !== '1') return false;
  const bak = gpListAsMenuBackup ? gpListAsMenuBackup.get(box) : null;
  box.classList.remove('gp-pmenu-box', 'gp-menu-box');
  ['data-gp-list-as-menu', 'data-gp-menu', 'data-gp-menu-items', 'data-gp-menu-key']
    .forEach((a) => box.removeAttribute(a));
  const body = box.querySelector ? box.querySelector('.gp-include-body') : null;
  if (body && bak) body.innerHTML = bak.body;
  if (bak) {
    const total = box.querySelector('.gp-name-list-total');
    if (total) { total.textContent = bak.totalText; total.hidden = bak.totalHidden; }
  }
  const lbl = box.querySelector ? box.querySelector('.gp-include-label') : null;
  if (lbl) {
    if (bak && bak.lblText) Array.prototype.forEach.call(lbl.childNodes, (n) => {
      if (n.nodeType === 3 && /选单指令/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace('选单指令', bak.lblText);
    });
    else Array.prototype.forEach.call(lbl.childNodes, (n) => {
      if (n.nodeType === 3 && /选单指令/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace('选单指令', '围栏名称清单');
    });
  }
  return true;
}
function gpGpDrawerListToMenu(box) {
  if (!box || !box.classList || !box.classList.contains('gp-name-list-box')) return false;
  if (box.classList.contains('gp-schedule-list-box') || box.getAttribute('data-gp-term-list') === '1') return false;
  const D = (typeof window !== 'undefined' && window.gpGpDrawerD) || null;
  if (!D) return false;
  const dir = String(gpGpDrawerBuildDirective(box) || '').trim();
  const menuDir = gpListNameToMenuTokens(dir, D);
  if (menuDir === dir) return false;
  const parsed = gpParseMenuToken(menuDir);
  const items = (parsed.items || []).map((it) => ({
    kind: 'MENU', name: it.label, quote: it.quote, directive: it.directive, html: '', hasNav: false
  }));
  const menuHtml = gpGpMenuBoxHtml(parsed, items, menuDir, parsed.showDirective !== false, parsed.folded, D, 0);
  const doc = box.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc || !doc.createElement) return false;
  const tmp = doc.createElement('div');
  tmp.innerHTML = menuHtml;
  const menuBox = tmp.firstElementChild;
  const menuBody = menuBox && menuBox.querySelector ? menuBox.querySelector('.gp-include-body') : null;
  const body = box.querySelector ? box.querySelector('.gp-include-body') : null;
  if (!menuBox || !menuBody || !body) return false;
  if (gpListAsMenuBackup && !gpListAsMenuBackup.has(box)) {
    const total = box.querySelector('.gp-name-list-total');
    gpListAsMenuBackup.set(box, { body: body.innerHTML,
      totalText: total ? total.textContent : '', totalHidden: total ? !!total.hidden : false });
  }
  body.innerHTML = menuBody.innerHTML;
  box.classList.add('gp-pmenu-box', 'gp-menu-box');
  box.setAttribute('data-gp-list-as-menu', '1');
  box.setAttribute('data-gp-menu', '1');
  box.setAttribute('data-gp-menu-items', String(menuBox.getAttribute('data-gp-menu-items') || '[]'));
  box.setAttribute('data-gp-menu-key', String(menuBox.getAttribute('data-gp-menu-key') || ''));
  const total = box.querySelector('.gp-name-list-total');
  if (total) { total.textContent = items.length + ' 项'; total.hidden = false; }
  const lbl = box.querySelector('.gp-include-label');
  if (lbl) Array.prototype.forEach.call(lbl.childNodes, (n) => {
    if (n.nodeType === 3 && /围栏名称清单/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace('围栏名称清单', '选单指令');
  });
  return true;
}
// ★ 2026-12-28：全懒渲染——启动不预渲染选项 HTML，只留元数据；
//   点选/下拉/右键独立窗体时才按需现算并缓存在内存（不写 .md、不写 localStorage）。
const GP_LAZY_CACHE_MAX = 600;
const gpLazyCache = new Map();
function gpLazyKeyOf(ref) {
  if (!ref || typeof ref.getAttribute !== 'function') return '';
  const g = (k) => String(ref.getAttribute(k) || '');
  if (g('data-gp-lazy') !== '1') return '';
  const viewKey = g('data-gp-view-key');
  if (viewKey) return 'view:' + viewKey;
  const uid = g('data-gp-schedule-uid');
  if (uid) return 'sched:' + uid;
  const dir = g('data-menu-directive');
  if (dir) return 'dir:' + dir;
  const kind = (g('data-nav-kind') || g('data-gp-lazy-kind') || 'NAME').toUpperCase();
  const name = g('data-item-name') || g('data-gp-lazy-name') || g('data-nav-name') || '';
  if (!name) return '';
  const date = g('data-nav-date') || g('data-gp-lazy-date') || '';
  const line = g('data-nav-line') || g('data-gp-lazy-line') || '';
  return 'fence:' + kind + ':' + name + (date ? ':' + date : '') + (line ? ':' + line : '');
}
function gpLazyDescriptorOf(ref) {
  const key = gpLazyKeyOf(ref);
  if (!key) return null;
  const g = (k) => String(ref.getAttribute(k) || '');
  if (key.indexOf('view:') === 0) return {
    type: 'view', viewKey: key.slice(5), title: g('data-gp-schedule-title')
  };
  if (key.indexOf('sched:') === 0) return {
    type: 'sched', uid: key.slice(6),
    title: g('data-gp-schedule-title'), date: g('data-gp-schedule-date'),
    sticky: g('data-gp-schedule-sticky') === '1'
  };
  if (key.indexOf('dir:') === 0) return { type: 'dir', directive: key.slice(4) };
  const parts = key.slice(6).split(':');
  return { type: 'fence', kind: parts[0], name: parts[1] || '', date: parts[2] || '', line: parts[3] || '' };
}
// ★ 2026-12-31：按文档版本精准失效懒缓存——文档内容一变，缓存 key 即变，旧 HTML 自动不命中；
//   翻页／折叠态／选中态等不改变文档内容的刷新不改版本，缓存照旧命中。
//   主进程（gpDocRev）、桌面主窗（taskText 指纹）、LITE（calEvents 指纹）各自写入同一属性。
function gpLazyDocRev() {
  return (typeof document !== 'undefined' && document.body)
    ? String(document.body.getAttribute('data-gp-doc-rev') || '0') : '0';
}
function gpLazyDocRevSet(rev) {
  if (typeof document !== 'undefined' && document.body) {
    document.body.setAttribute('data-gp-doc-rev', String(rev == null ? '0' : rev));
  }
}
function gpLazyDocRevFingerprint(text) {
  return vsrFnvHash(String(text == null ? '' : text));
}
function gpLazyCacheKeyOf(ref) {
  const key = gpLazyKeyOf(ref);
  return key ? key + '@r' + gpLazyDocRev() : '';
}
function gpLazyCacheSet(key, html) {
  if (!key) return html;
  if (gpLazyCache.has(key)) gpLazyCache.delete(key);
  gpLazyCache.set(key, html);
  while (gpLazyCache.size > GP_LAZY_CACHE_MAX) gpLazyCache.delete(gpLazyCache.keys().next().value);
  return html;
}
function gpLazyResolve(ref) {
  const key = gpLazyCacheKeyOf(ref);
  if (!key) return Promise.resolve('');
  if (gpLazyCache.has(key)) return Promise.resolve(gpLazyCache.get(key));
  const descriptor = gpLazyDescriptorOf(ref);
  const hook = (typeof window !== 'undefined' && window.gpLazyComputeHook) || null;
  if (typeof hook === 'function') {
    try { return Promise.resolve(gpLazyCacheSet(key, hook(descriptor))); }
    catch (e) {
      return Promise.resolve('<div class="gp-include-missing">无法展开此指令：' +
        gpMenuEsc((descriptor && descriptor.directive) || key) + '</div>');
    }
  }
  const ipcHook = (typeof window !== 'undefined' && window.gpLazyIpcHook) || null;
  if (typeof ipcHook === 'function') {
    return Promise.resolve(ipcHook(descriptor))
      .then((res) => {
        const html = (res && typeof res.html === 'string') ? res.html : '';
        if (res && res.ok === false && !html) {
          return '<div class="gp-include-missing">' + gpMenuEsc(res.message || '无法展开此内容') + '</div>';
        }
        return gpLazyCacheSet(key, html);
      })
      .catch(() => '<div class="gp-include-missing">展开内容失败，请重试</div>');
  }
  return Promise.resolve('<div class="gp-include-missing">当前环境不支持按需展开</div>');
}
// ★ 2026-12-28：按需填入的 HTML 里可能含 {include picture} 的 <img data-gp-pic>，
//   必须在注入后补跑各端图片 src 水合（主窗 hydrateIncludePictures / 便利贴 noteResolveIncludePictures /
//   独立窗体 resolveLazyPictures），否则只显示 alt 文字。
function gpLazyPictureFill(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const hook = (typeof window !== 'undefined' && window.gpLazyPictureHook) || null;
  if (typeof hook === 'function') { try { hook(root); } catch (e) {} }
}
function gpLazyFill(ref, out, emptyText) {
  if (!out) return Promise.resolve();
  const seq = (out.__gpLazySeq || 0) + 1;
  out.__gpLazySeq = seq;
  const key = gpLazyCacheKeyOf(ref);
  if (key && gpLazyCache.has(key)) {
    out.innerHTML = gpLazyCache.get(key);
    gpApplyIncludeViewDisplay(out);
    gpLazyPictureFill(out);
    return Promise.resolve();
  }
  out.innerHTML = '<div class="gp-include-missing">正在展开内容…</div>';
  return gpLazyResolve(ref).then((html) => {
    if (seq !== out.__gpLazySeq) return;
    out.innerHTML = html || (emptyText || '选择上方菜单项目以显示内容');
    gpApplyIncludeViewDisplay(out);
    gpLazyPictureFill(out);
  });
}
if (typeof window !== 'undefined') {
  window.gpLazyResolve = gpLazyResolve;
  window.gpLazyFill = gpLazyFill;
  window.gpLazyDescriptorOf = gpLazyDescriptorOf;
  window.gpLazyDocRev = gpLazyDocRev;
  window.gpLazyDocRevSet = gpLazyDocRevSet;
  window.gpLazyDocRevFingerprint = gpLazyDocRevFingerprint;
}
// ★ 2026-12-25：{list STICKY/SCHEDULE ... toMenu=true} 的日程菜单项（仅元数据＋跳转按钮，内容点选后现算）。
function gpScheduleMenuItems(rows, pattern, onlySticky, D) {
  const items = [];
  const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || {};
  rows.forEach((it) => {
    if (!gpSchedulePatternHit(it.title, it.isView ? 'VIEW' : it.date, it.src, pattern)) return;
    if (onlySticky && !it.sticky) return;
    const label = (typeof S.scheduleRowLabel === 'function') ? S.scheduleRowLabel(it) : (it.title + ' · ' + it.date);
    const attrs = (typeof S.scheduleRowAttrs === 'function') ? S.scheduleRowAttrs(it, D.esc)
      : (' data-gp-schedule-uid="' + D.esc(it.uid) + '"');
    const jump = '<div class="gp-menu-schedule-nav"><button type="button" class="gp-schedule-ref"' + attrs +
      ' title="' + (it.isView ? '开启对应 VIEW 便利贴并定位' : (it.sticky ? '开启对应便利贴并定位' : '询问是否临时设为便利贴并定位')) + '">' +
      '\u2316 跳转到该日程／便利贴</button></div>';
    const directive = (typeof S.scheduleRowDirective === 'function')
      ? S.scheduleRowDirective(it, gpMenuQuoteName)
      : ('{locate STICKY=' + gpMenuQuoteName(it.title) + ' DATE=' + gpMenuQuoteName(it.date) + ' LINE=1}');
    items.push({
      label: label, quote: gpMenuQuoteName(label), directive: directive,
      html: jump, uid: it.uid, viewKey: it.viewKey || '', isView: !!it.isView,
      title: it.title, date: it.date, sticky: !!it.sticky
    });
  });
  return items;
}
// ★ 2027-01-01：项目胶囊右上角指令类型角标（与 view-sticky-rules.js 同口径，取指令首字母）
function gpChipTypeOfDirective(dir) {
  const m = String(dir == null ? '' : dir).trim().match(/^\{\s*([A-Za-z])/);
  return m ? m[1].toLowerCase() : '';
}
function gpChipTypeAttr(dir) {
  const t = gpChipTypeOfDirective(dir);
  return t ? ' data-gp-chip-type="' + t + '"' : '';
}
function gpScheduleMenuBodyHtml(items, D) {
  const closeChip = '<button type="button" class="gp-menu-close-chip" data-gp-menu-close="1"' +
    ' title="全部关闭（折叠显示结果）" aria-label="全部关闭">✕</button>';
  const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || {};
  const chips = closeChip + items.map((it, i) => '<button type="button" class="gp-menu-chip" data-menu-idx="' + i + '"' +
    ' data-gp-lazy="1"' +
    ' data-menu-directive="' + D.esc(it.directive || '') + '"' + gpChipTypeAttr(it.directive) +
    (it.uid ? (typeof S.scheduleRowAttrs === 'function' ? S.scheduleRowAttrs(it, D.esc) : '') + ' data-gp-schedule-sticky="' + (it.sticky ? '1' : '0') + '"' : '') +
    '>' + D.esc(it.label || '') + '</button>').join('');
  return '<div class="gp-enum-chips is-menu gp-menu-chips">' + chips + '</div><div class="gp-menu-content"></div>';
}
function gpGpDrawerScheduleListToMenu(box) {
  if (!box || !box.classList || !box.classList.contains('gp-schedule-list-box')) return false;
  const D = (typeof window !== 'undefined' && window.gpGpDrawerD) || null;
  if (!D) return false;
  const dir = String(gpGpDrawerBuildDirective(box) || '').trim();
  const p = gpParseListToken(dir, gpScheduleHeadWord(box, dir));
  const items = gpScheduleMenuItems(gpCollectScheduleList(D), p.pattern, p.onlySticky, D);
  const body = box.querySelector ? box.querySelector('.gp-include-body') : null;
  if (!body) return false;
  if (gpListAsMenuBackup && !gpListAsMenuBackup.has(box)) {
    const total = box.querySelector('.gp-name-list-total');
    const lbl = box.querySelector('.gp-include-label');
    let lblText = '';
    if (lbl) Array.prototype.forEach.call(lbl.childNodes, (n) => {
      if (n.nodeType === 3) {
        const hit = String(n.nodeValue).match(/[\u4e00-\u9fa5]+清单|选单指令/);
        if (hit) lblText = hit[0];
      }
    });
    gpListAsMenuBackup.set(box, { body: body.innerHTML,
      totalText: total ? total.textContent : '', totalHidden: total ? !!total.hidden : false, lblText: lblText });
  }
  body.innerHTML = gpScheduleMenuBodyHtml(items, D);
  box.classList.add('gp-pmenu-box', 'gp-menu-box');
  box.setAttribute('data-gp-list-as-menu', '1');
  box.setAttribute('data-gp-menu', '1');
  box.setAttribute('data-gp-menu-items', JSON.stringify(items.map((it) => ({ label: it.label, quote: it.quote, directive: it.directive }))));
  box.setAttribute('data-gp-menu-key', String(gpGpDrawerBuildDirective(box) || dir));
  const total = box.querySelector('.gp-name-list-total');
  if (total) { total.textContent = items.length + ' 项'; total.hidden = false; }
  const lbl = box.querySelector('.gp-include-label');
  if (lbl) Array.prototype.forEach.call(lbl.childNodes, (n) => {
    if (n.nodeType === 3 && /日程清单/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace('日程清单', '选单指令');
  });
  return true;
}
// ★ 2026-12-25：{list TERM ... toMenu=true} 的术语菜单项（围栏正文完整展开预览＋定位按钮）。
function gpTermMenuItems(entries, pattern, onlyFenced, D) {
  const pmenu = gpCollectGpPmenuItems('', D, 'TERM', true);
  const bodyBy = new Map();
  (pmenu || []).forEach((it) => { bodyBy.set(String(it.name || '').toLowerCase(), String(it.body || '')); });
  const items = [];
  (Array.isArray(entries) ? entries : Array.from(entries.values())).forEach((it) => {
    if (!gpGpNamePatternHit(it.name, pattern)) return;
    if (onlyFenced && !it.hasFence) return;
    const key = String(it.name || '').toLowerCase();
    const jump = it.hasFence
      ? '<div class="gp-menu-term-nav"><button type="button" class="tl-term-cap" data-gp-term-nav="' +
        D.esc(it.name) + '" title="定位到术语「' + D.esc(it.name) + '」围栏">📖 定位到「' +
        D.esc(it.name) + '」围栏</button></div>'
      : '';
    const q = gpMenuQuoteName(it.name) || '"' + it.name + '"';
    items.push({ label: String(it.name), quote: q, directive: '{include TERM=' + q + '}', html: jump, body: bodyBy.get(key) || '' });
  });
  return items;
}
function gpGpDrawerTermListToMenu(box) {
  if (!box || !box.classList || !box.classList.contains('gp-term-list-box')) return false;
  const D = (typeof window !== 'undefined' && window.gpGpDrawerD) || null;
  if (!D) return false;
  const dir = String(gpGpDrawerBuildDirective(box) || '').trim();
  const p = gpParseListToken(dir, 'TERM');
  const items = gpTermMenuItems(gpCollectGpTermList('', D), p.pattern, p.onlyFenced, D);
  const body = box.querySelector ? box.querySelector('.gp-include-body') : null;
  if (!body) return false;
  if (gpListAsMenuBackup && !gpListAsMenuBackup.has(box)) {
    const total = box.querySelector('.gp-name-list-total');
    const lbl = box.querySelector('.gp-include-label');
    let lblText = '';
    if (lbl) Array.prototype.forEach.call(lbl.childNodes, (n) => {
      if (n.nodeType === 3) {
        const hit = String(n.nodeValue).match(/[\u4e00-\u9fa5]+清单|选单指令/);
        if (hit) lblText = hit[0];
      }
    });
    gpListAsMenuBackup.set(box, { body: body.innerHTML,
      totalText: total ? total.textContent : '', totalHidden: total ? !!total.hidden : false, lblText: lblText });
  }
  body.innerHTML = gpScheduleMenuBodyHtml(items, D);
  box.classList.add('gp-pmenu-box', 'gp-menu-box');
  box.setAttribute('data-gp-list-as-menu', '1');
  box.setAttribute('data-gp-menu', '1');
  box.setAttribute('data-gp-menu-items', JSON.stringify(items.map((it) => ({ label: it.label, quote: it.quote, directive: it.directive }))));
  box.setAttribute('data-gp-menu-key', String(gpGpDrawerBuildDirective(box) || dir));
  const total = box.querySelector('.gp-name-list-total');
  if (total) { total.textContent = items.length + ' 项'; total.hidden = false; }
  const lbl = box.querySelector('.gp-include-label');
  if (lbl) Array.prototype.forEach.call(lbl.childNodes, (n) => {
    if (n.nodeType === 3 && /术语清单/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace('术语清单', '选单指令');
  });
  return true;
}
function gpGpDrawerConfirmTemp(box) {
  if (!box) return false;
  const p = gpCollectGpTempParams(box);
  if (p.toMenu === true && box.classList.contains('gp-term-list-box') && gpGpDrawerTermListToMenu(box)) {
    gpGpDrawerSync(box); return true;
  }
  if (p.toMenu === true && box.classList.contains('gp-schedule-list-box') && gpGpDrawerScheduleListToMenu(box)) {
    gpGpDrawerSync(box); return true;
  }
  if (p.toMenu === true && gpGpDrawerListToMenu(box)) { gpGpDrawerSync(box); return true; }
  if (p.toMenu === false && box.getAttribute('data-gp-list-as-menu') === '1') {
    gpGpDrawerListAsMenuRestore(box);
    gpGpDrawerSync(box);
    return true;
  }
  gpApplyGpParams(box, p);
  gpGpDrawerSync(box);
  return true;
}
// 🆕 2027-01-01：结果/指令折叠按钮（legend 行内「▶ 结果 / ▼ 结果」＋「▶ 指令 / ▼ 指令」）＋会话内手动态记忆（与 tl/cal 同口径）。
//   ★ 保留旧 .gp-include-fold ▾ 箭头：新按钮用原生 <label for> 指向同一个 checkbox，
//     入口共享同一 checked 状态，纯 CSS :has(:checked) 驱动正文/指令显隐，零新增 JS 切换逻辑。
//   ★ 结果按钮折叠 .gp-include-body；指令按钮（.gp-include-dirfold-cb）折叠两段指令
//     .gp-include-directive(.gp-include-directive-pretty)/.gp-exec-directive，二者互不影响。
//   ★ 会话内只存内存、⛔不写回 .md；退出应用清空，回到指令 folded=true/false 默认态。
let _gpGpFoldSeq = 0;
const gpGpFoldMem = new Map();
const gpGpDirFoldMem = new Map();
function gpGpFoldControlHtml(folded, showDir) {
  const id = 'gpGpFold_' + (++_gpGpFoldSeq);
  const foldAttr = folded === true ? ' checked data-gp-fold-default="1"'
    : folded === false ? ' data-gp-fold-default="0"' : '';
  const dirAttr = showDir === false ? '' : ' checked';
  return '<label class="gp-include-fold" title="折叠/展开内容"><input type="checkbox" id="' + id +
    '" class="gp-include-fold-cb"' + foldAttr + '><span class="gp-include-fold-ico">\u25BE</span></label>' +
    '<input type="checkbox" id="' + id + '_d" class="gp-include-dirfold-cb"' + dirAttr + '>' +
    '<label class="gp-include-fold-btn" for="' + id + '" title="展开/折叠结果内容">' +
    '<span class="gp-include-fold-btn-open">结果</span>' +
    '<span class="gp-include-fold-btn-close">结果</span></label>' +
    '<label class="gp-include-fold-btn gp-include-dirfold-btn" for="' + id + '_d" title="展开/折叠指令内容">' +
    '<span class="gp-include-dirfold-btn-open">指令</span>' +
    '<span class="gp-include-dirfold-btn-close">指令</span></label>';
}
function gpGpFoldMemKey(box, ord) {
  const dir = box && box.querySelector ? box.querySelector('.gp-include-directive') : null;
  return String(ord) + '\u0000' + (dir ? String(dir.textContent || '').trim() : '');
}
function gpGpFoldMemApply(scope) {
  if ((!gpGpFoldMem.size && !gpGpDirFoldMem.size) || !scope || !scope.querySelectorAll) return;
  const boxes = Array.prototype.slice.call(scope.querySelectorAll('.gp-include-box') || []);
  boxes.forEach((box, ord) => {
    const key = gpGpFoldMemKey(box, ord);
    if (!gpGpFoldMem.has(key) && !gpGpDirFoldMem.has(key)) return;
    if (gpGpFoldMem.has(key)) {
      const want = !!gpGpFoldMem.get(key);
      const foldCb = box.querySelector ? box.querySelector('.gp-include-fold-cb') : null;
      const drawerCb = box.querySelector ? box.querySelector('.gp-param-drawer [data-gp-temp-param="folded"]') : null;
      if (foldCb) foldCb.checked = want;
      if (drawerCb) drawerCb.checked = want;
    }
    if (gpGpDirFoldMem.has(key)) {
      const dirCb = box.querySelector ? box.querySelector('.gp-include-dirfold-cb') : null;
      if (dirCb) dirCb.checked = !!gpGpDirFoldMem.get(key);
    }
  });
}
// 🆕 2027-01-02：显示层剥离宏来源标记（gpMacroFrom/gpMacroNote/gpLoc*）——这些是宏展开写进 token 的机器参数，
//   仅供右上「宏调用」徽标与跳转使用；显示在指令区会让宏调用与原生指令长得不一样（2027-01-02 用户回报）。
//   ⛔ 只影响显示副本：解析/执行仍用完整 token（parseIncludeToken 属性感知不受影响），徽标 data 属性照常。
function noteGpMacroDisplayDirective(d) {
  return String(d == null ? '' : d)
    .replace(/\s+gp(?:MacroFrom|MacroNote|LocTitle|LocDate|LocLine|LocUid)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s}]+)/gi, '')
    .replace(/[\t ]+\}$/, '}');
}

function gpGpDrawerHydrate(root) {
  const scope = root && root.querySelectorAll ? root : document;
  if (!scope || !scope.querySelectorAll) return;
  gpEmojiApplyFold(scope);
  gpFenceFoldApply(scope);   // 🆕 2027-01-02：{gp} 围栏折叠圆点（引擎在 view-sticky-rules.js，window 导出）
  gpGpFoldMemApply(scope);
  const boxes = Array.prototype.slice.call(scope.querySelectorAll('.gp-include-box') || []);
  const state = gpDrawerStateRead();
  boxes.forEach((box, ord) => {
    const drawer = box.querySelector ? box.querySelector('.gp-param-drawer') : null;
    if (!drawer) {
      // 🆕 2027-01-02：宏调用框无属性抽屉（对 gpMacroFrom 只输出「宏调用」徽标），旧逻辑直接 return
      //   → 没人填「当前执行」→ 显示空白。补：以原文指令为当前执行（宏框禁直接编辑，二者恒等）。
      const exec = box.querySelector ? box.querySelector('.gp-exec-directive-code') : null;
      const dirEl = box.querySelector ? box.querySelector('.gp-include-directive') : null;
      const raw = dirEl ? String(dirEl.textContent || '').trim() : '';
      if (exec && raw && !exec.textContent) {
        exec.textContent = raw;
        if (typeof window !== 'undefined' && typeof window.gpPrettySyncExecCode === 'function') window.gpPrettySyncExecCode(exec);
      }
      return;
    }
    if (drawer.getAttribute('data-gp-drawer-hydrated') === '1') return;
    drawer.setAttribute('data-gp-drawer-hydrated', '1');
    gpGpDrawerSync(box);
    // ★ enum 的 layout/action 是临时参数：主进程下发 HTML 只把缓存值注入控件，
    //   菜单结构仍来自原文（横式 chips）。控件与 data-gp-enum-* 不一致时必须重建菜单，
    //   否则刷新后「控件直式、结果横式」。重建后 data 与控件一致，MutationObserver 不会循环。
    if (box.classList && box.classList.contains('gp-enum-box')) {
      const lay = box.querySelector ? box.querySelector('[data-gp-temp-param="layout"]') : null;
      const act = box.querySelector ? box.querySelector('[data-gp-temp-param="action"]') : null;
      const curLay = lay ? String(lay.value == null ? '' : lay.value) : '';
      const curAct = act ? String(act.value == null ? '' : act.value) : '';
      const wantLay = String(box.getAttribute('data-gp-enum-layout') || 'vertical');
      const wantAct = String(box.getAttribute('data-gp-enum-action') || 'show');
      if ((curLay && curLay !== wantLay) || (curAct && curAct !== wantAct)) {
        gpApplyGpParams(box, gpCollectGpTempParams(box));
      }
    }
    const st = state[String(ord)] || {};
    if (st.open) drawer.classList.add('is-open');
    if (typeof st.x === 'number' && typeof st.y === 'number') {
      const panel = drawer.querySelector('.gp-param-drawer-panel');
      if (panel) {
        panel.style.right = 'auto';
        panel.style.left = st.x + 'px';
        panel.style.top = st.y + 'px';
      }
    }
  });
}
function gpGpDrawerInstall() {
  if (typeof document === 'undefined' || !document.addEventListener) return;
  // ★ 2026-12-24：主窗同时加载 calendar-editor.js（tlGpDrawerInstall）与本脚本，
  //   两套 document MutationObserver 会互踢 hydrate（emoji toggle / caption 增删）造成主窗当机。
  //   主窗由 tl 端唯一负责抽屉 hydrate；本 install 只在便利贴 / VIEW 独立窗启用。
  if (typeof location !== 'undefined' && /\/todolist\/index\.html$/i.test(String(location.pathname || ''))) return;
  if (typeof window !== 'undefined' && window.__gpDrawerBound) { gpGpDrawerHydrate(document); return; }
  if (typeof window !== 'undefined') window.__gpDrawerBound = true;
  document.addEventListener('click', (ev) => {
    const t = ev.target;
    if (!t || !t.closest) return;
    const foldBtn = t.closest('.gp-emoji-fold-toggle');
    if (foldBtn) {
      ev.preventDefault(); ev.stopPropagation();
      const foldBox = foldBtn.closest('.gp-include-box');
      if (foldBox) gpEmojiFoldRemember(foldBox, foldBox.classList.toggle('is-emoji-expanded'));
      return;
    }
    // 🆕 2027-01-02：{gp} 围栏小事件群折叠圆点（与 emoji 折叠同口径：切换 class＋记内存）
    const fenceFoldBtn = t.closest('.gp-fence-fold-toggle');
    if (fenceFoldBtn) {
      ev.preventDefault(); ev.stopPropagation();
      const unit = fenceFoldBtn.closest('.md-unit.is-gp');
      if (unit) gpFenceFoldRemember(unit, unit.classList.toggle('is-gp-fence-folded'));
      return;
    }
    const handle = t.closest('.gp-param-drawer-handle');
    if (handle) {
      ev.preventDefault(); ev.stopPropagation();
      const drawer = handle.closest('.gp-param-drawer');
      if (!drawer) return;
      const open = !drawer.classList.contains('is-open');
      drawer.classList.toggle('is-open', open);
      gpDrawerStateSave(drawer.closest('.gp-include-box'), { open: open ? 1 : 0 });
      return;
    }
    const close = t.closest('.gp-param-drawer-close');
    if (close) {
      ev.preventDefault(); ev.stopPropagation();
      const drawer = close.closest('.gp-param-drawer');
      if (!drawer) return;
      drawer.classList.remove('is-open');
      gpDrawerStateSave(drawer.closest('.gp-include-box'), { open: 0 });
      return;
    }
    const confirm = t.closest('.gp-param-drawer-confirm');
    if (confirm) {
      ev.preventDefault(); ev.stopPropagation();
      const box = confirm.closest('.gp-include-box');
      if (typeof tlGpDrawerConfirmTemp === 'function') return;
      if (box) gpGpDrawerConfirmTemp(box);
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      return;
    }
    // 🆕 2026-11-30：从原文指令初始化——重置全部临时控件并立即生效。
    const reset = t.closest('.gp-param-drawer-reset');
    if (reset) {
      ev.preventDefault(); ev.stopPropagation();
      const box = reset.closest('.gp-include-box');
      if (box) gpGpDrawerInitFromSource(box);
      return;
    }
    const save = t.closest('.gp-param-drawer-save');
    if (save) {
      ev.preventDefault(); ev.stopPropagation();
      const box = save.closest('.gp-include-box');
      if (box) gpGpDrawerSaveDirective(box);
      return;
    }
  });
  const syncDirective = (ev) => {
    const t = ev.target;
    if (!t || !t.closest || !t.closest('[data-gp-temp-param], .gp-include-fold-cb, .gp-include-dirfold-cb')) return;
    const box = t.closest('.gp-include-box');
    if (!box) return;
    if (t.getAttribute && t.getAttribute('data-gp-temp-param') === 'includeName' && !t.closest('.gp-param-drawer')) {
      gpDrawerApplyName(box, t.value);
    }
    if (ev.type === 'input' && t.getAttribute && t.getAttribute('data-gp-temp-param') === 'emoji') {
      t.setAttribute('data-gp-emoji-touched', '1');
    }
    // ★ legend 箭头与结果折叠按钮共用 .gp-include-fold-cb：记住手动态并同步抽屉 folded 控件，
    //   让「当前执行」指令的 folded=true/false 与实际结果显隐一致。
    if (t.classList && t.classList.contains('gp-include-fold-cb')) {
      const ord = Array.prototype.indexOf.call(document.querySelectorAll('.gp-include-box'), box);
      if (ord >= 0) gpGpFoldMem.set(gpGpFoldMemKey(box, ord), !!t.checked);
      const drawerCb = box.querySelector('.gp-param-drawer [data-gp-temp-param="folded"]');
      if (drawerCb) drawerCb.checked = !!t.checked;
    }
    // ★ 指令折叠按钮（独立 checkbox，⛔不动 folded 参数/抽屉）：只记内存态，翻页/重绘后由 gpGpFoldMemApply 还原。
    if (t.classList && t.classList.contains('gp-include-dirfold-cb')) {
      const ord = Array.prototype.indexOf.call(document.querySelectorAll('.gp-include-box'), box);
      if (ord >= 0) gpGpDirFoldMem.set(gpGpFoldMemKey(box, ord), !!t.checked);
      return;
    }
    gpGpDrawerSync(box);
    gpEmojiApplyFold(box);
  };
  document.addEventListener('change', syncDirective);
  document.addEventListener('input', syncDirective);
  document.addEventListener('mousedown', (ev) => {
    const t = ev.target;
    if (!t || !t.closest || t.closest('.gp-param-drawer-close, .gp-param-drawer-reset, .gp-param-drawer-confirm, .gp-param-drawer-save')) return;
    const head = t.closest('.gp-param-drawer-head');
    if (!head) return;
    const drawer = head.closest('.gp-param-drawer');
    const panel = drawer && drawer.querySelector ? drawer.querySelector('.gp-param-drawer-panel') : null;
    const box = drawer && drawer.closest ? drawer.closest('.gp-include-box') : null;
    if (!panel || !box || !box.getBoundingClientRect || !panel.getBoundingClientRect) return;
    const boxRect = box.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    panel.style.right = 'auto';
    panel.style.left = (panelRect.left - boxRect.left) + 'px';
    panel.style.top = (panelRect.top - boxRect.top) + 'px';
    const sx = ev.clientX || 0, sy = ev.clientY || 0;
    const ox = parseFloat(panel.style.left) || 0, oy = parseFloat(panel.style.top) || 0;
    ev.preventDefault(); ev.stopPropagation();
    const move = (e) => {
      panel.style.left = (ox + (e.clientX || 0) - sx) + 'px';
      panel.style.top = (oy + (e.clientY || 0) - sy) + 'px';
    };
    const up = () => {
      if (document.removeEventListener) {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
      }
      gpDrawerStateSave(box, { x: parseFloat(panel.style.left) || 0, y: parseFloat(panel.style.top) || 0 });
    };
    if (document.addEventListener) {
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    }
  });
  const start = () => {
    gpGpDrawerHydrate(document);
    if (typeof MutationObserver !== 'undefined' && document.body) {
      const obs = new MutationObserver(() => {
        // ★ 2026-12-22：hydrate 自身会改 DOM（emoji toggle 增删 / caption 增删 / drawer 文本），
        //   若不断开 observer，这些 mutation 会再次触发 hydrate → 自激死循环（真实数据下 5 秒 5683 次）。
        obs.disconnect();
        try { gpGpDrawerHydrate(document); }
        finally { obs.observe(document.body, { childList: true, subtree: true }); }
      });
      obs.observe(document.body, { childList: true, subtree: true });
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}
gpGpDrawerInstall();
function gpTempToggle(D, key, label, on, title) {
  return '<label class="gp-temp-toggle" title="' + D.esc(title || '') + '">' +
    '<input type="checkbox" data-gp-temp-param="' + key + '"' + (on ? ' checked' : '') + '>' + label + '</label>';
}
// 🆕 2026-12-29：属性调整框参数组与三下 Shift 表单共用 gp-directive-schema.js。
function gpSchemaToggles(D, kind, values, exclude) {
  const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || null;
  if (!S) return '';
  return S.toggleHtml(function (key, label, on, tip) {
    const skip = Array.isArray(exclude) ? exclude.indexOf(key) >= 0 : !!(exclude && exclude[key]);
    return skip ? '' : gpTempToggle(D, key, label, on, tip);
  }, kind, values);
}
function gpTempBar(parts) {
  const list = (parts || []).filter(Boolean);
  return list.length ? '<div class="gp-temp-param-bar">' + list.join('') + '</div>' : '';
}
// 🆕 2026-12-29：属性调整框过滤／查询栏「输入框＋▼ 候选清单」（候选经 window.gpFilterPickHooks 现算）。
function gpFilterInputHtml(D, pool, attrs, extraClass) {
  const p = String(pool || '').toUpperCase();
  const label = p === 'TERM' ? '术语' : p === 'SCHEDULE' ? '日程' : '名称';
  return '<span class="gp-name-pick-wrap gp-return-name-field">' +
    '<input type="text" class="gp-list-filter-input gp-name-pick-input' + (extraClass ? ' ' + extraClass : '') + '" data-gp-pick-pool="' + D.esc(p) + '" ' + (attrs || '') + '>' +
    (p ? '<button type="button" class="gp-return-name-caret" title="点此或双击输入框，列出可选' + label + '">\u25BC</button>' : '') +
    '</span>';
}
function gpTempNameSelect(kindKey, current, choices) {
  const list = ((choices && choices[kindKey]) || []).slice();
  const cur = String(current == null ? '' : current);
  if (cur && list.indexOf(cur) < 0) list.unshift(cur);
  const opts = list.map((nm) => '<option value="' + String(nm).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;') + '"' + (nm === cur ? ' selected' : '') + '>' + String(nm).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</option>').join('');
  return '<label class="gp-temp-name" title="选择要引用的' + (kindKey === 'TERM' ? '术语' : '名称') + '">' +
    '<span>' + (kindKey === 'TERM' ? '术语' : '名称') + '</span>' +
    '<select data-gp-temp-param="includeName">' + opts + '</select></label>';
}
function gpCollectGpTempParams(box) {
  const out = {};
  const ctrls = box && box.querySelectorAll ? box.querySelectorAll('[data-gp-temp-param]') || [] : [];
  Array.prototype.forEach.call(ctrls, (c) => {
    const key = c.getAttribute && c.getAttribute('data-gp-temp-param');
    if (!key) return;
    // ★ 2026-12-10：{menu} 结果里嵌着内层 include 的抽屉控件；那些属于内层框，
    //   ⛔不能被外层 menu 一起收走，否则外层 apply 会把整排 menu chip 覆写掉。
    if (c !== box && typeof c.closest === 'function') {
      const owner = c.closest('.gp-include-box');
      if (owner && owner !== box) return;
    }
    out[key] = c.type === 'checkbox' ? !!c.checked : String(c.value == null ? '' : c.value);
  });
  return out;
}
function gpApplyGpParams(box, params) {
  if (!box) return;
  const p = params || {};
  const hide = (sel, on) => {
    const nodes = box.querySelectorAll ? box.querySelectorAll(sel) || [] : [];
    Array.prototype.forEach.call(nodes, (n) => { n.hidden = !!on; });
  };
  if ('showLabel' in p) hide('.gp-include-label-text', p.showLabel === false);
  if ('showDirective' in p) {
    const dirCb = box.querySelector ? box.querySelector('.gp-include-dirfold-cb') : null;
    if (dirCb) dirCb.checked = p.showDirective !== false;
  }
  if ('showCount' in p) {
    hide('.gp-name-list-count', p.showCount === false);
    hide('.gp-name-list-total', p.showCount === false);
  }
  if ('folded' in p) {
    const foldCb = box.querySelector ? box.querySelector('.gp-include-fold-cb') : null;
    if (foldCb) foldCb.checked = p.folded === true;
  }
  // ★ 2026-12-10：menu 框是容器，不是 include/list/pmenu 之一；通用参数只到这里为止。
  //   ⛔否则 includeName / pattern 会落进外层，把 .gp-menu-chips 整排覆写掉（翻页后菜单项消失真因）。
  if (box.classList && box.classList.contains('gp-menu-box') && box.getAttribute('data-gp-list-as-menu') !== '1') return;
  // ★ 2026-12-31：include 的 onlyUndone（CSS 作用域 class）与 sort（即时重排 .vsr-seg）临时参数。
  if (box.classList && box.classList.contains('gp-include-box')) {
    if ('onlyUndone' in p) box.classList.toggle('gp-only-undone', p.onlyUndone === true);
    if ('sort' in p) {
      const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || null;
      if (S && typeof S.applyIncludeSortDom === 'function') S.applyIncludeSortDom(box.querySelector ? box.querySelector('.gp-include-body') : box, p.sort);
      const sv = String(p.sort == null ? '' : p.sort).toLowerCase();
      if (sv === 'asc' || sv === 'desc') box.setAttribute('data-gp-sort', sv); else box.removeAttribute('data-gp-sort');
    }
  }
  if ('includeName' in p && box.classList && box.classList.contains('gp-include-box')) {
    const nameCtrl = gpGpDrawerCtrl(box, 'includeName');
    const chosenRaw = String(p.includeName == null ? '' : p.includeName);
    const pick = chosenRaw.split('\u241F');
    const chosen = pick[0] || '';
    const dateCtrl = gpGpDrawerCtrl(box, 'scheduleDate');
    if (dateCtrl && pick[1]) dateCtrl.value = pick[1];
    if (nameCtrl) nameCtrl.value = chosenRaw;
    // ★ 2026-12-24：名称未变时⛔不可用 Plain payload 覆写正文（会抹掉 1～3 层已渲染的结果框）；
    //   仅用户真的改了名称（或日程 DATE 改了）才从 payload 重渲染。
    const cur = String(box.getAttribute('data-gp-include') || '').trim().toLowerCase();
    const dateChanged = 'scheduleDate' in p && String(p.scheduleDate || '').trim() !== String(box.getAttribute('data-gp-schedule-date') || '').trim();
    if (chosen && (chosen.trim().toLowerCase() !== cur || dateChanged)) gpDrawerApplyName(box, chosen);
  }
  // ★ breakdown 的输入框是 TERM 本体：换词要重算关系树，⛔不能落进 gp-name-list-box 的 pattern 过滤。
  if (box.classList && box.classList.contains('gp-breakdown-box')) {
    if ('term' in p) {
      const q = String(p.term == null ? '' : p.term).trim();
      if (q !== String(box.getAttribute('data-gp-breakdown') || '').trim())
        gpGpBreakdownRerender(box, q, (typeof window !== 'undefined' && window.gpGpDrawerD) || null);
    }
    return;
  }
  // ★ whereuse 的输入框是查询词本体（TERM／NAME）：换词要重跑搜索，⛔不能落进 gp-name-list-box 的 pattern 过滤。
  if (box.classList && box.classList.contains('gp-whereuse-box')) {
    // ★ TEXT whereuse 的控件键是 text（VIEW/LITE 渲染口径），桌面旧框可能是 term；两者都要认。
    if ('term' in p || 'name' in p || 'text' in p) {
      const raw = 'name' in p ? p.name : ('text' in p ? p.text : p.term);
      const term = String(raw == null ? '' : raw).trim();
      const old = String(box.getAttribute('data-gp-whereuse') || '').trim();
      if (term !== old) gpWhereuseRerender(box, term, (typeof window !== 'undefined' && window.gpGpDrawerD) || null);
    }
    return;
  }
  // ★ enum 框同时带 gp-pmenu-box：layout/action 变化必须重造菜单结构，⛔不能落进 pattern 过滤。
  if (box.classList && box.classList.contains('gp-enum-box')) {
    if ('layout' in p || 'action' in p) {
      let specs = [];
      try { specs = JSON.parse(String(box.getAttribute('data-gp-enum-items') || '[]')); } catch (_) { specs = []; }
      gpEnumRerenderAdapt(box, {
        items: Array.isArray(specs) ? specs : [],
        layout: String('layout' in p ? p.layout : (box.getAttribute('data-gp-enum-layout') || 'vertical')),
        action: String('action' in p ? p.action : (box.getAttribute('data-gp-enum-action') || 'show'))
      });
    }
    return;
  }
  if (box.classList && box.classList.contains('gp-pmenu-box')) gpApplyPmenuFilter(box, p.pattern || '');
  // ★ 2026-11-29：onlyFenced 与 pattern 同走 list 过滤。
  else if (box.classList && box.classList.contains('gp-name-list-box')) gpApplyListFilter(box, p.pattern || '', p.onlyFenced === true, p.onlySticky === true);
}
// 单个 include 内容 → inline-safe 的 .gp-include-box HTML（就地替换 token 用）。
//   与桌面 tlGpIncludeBoxHtml 同口径：checkbox 行先转只读 .ev-md-check（不挂 uid/onclick/data-line），
//   再走 noteMarkers → termDefs → nameRefs → markdown，剥最外层 <p> 后包虚线框，避免二次 render 拆 <ul>／巢状 <p>。
// ★ 2026-12-24：与桌面 tl / LITE cal 同口径——include 正文的 checkbox 行统一转只读 .ev-md-check，
//   并防止裸 HTML 行紧接 `---`/`===` 时被 marked 当 setext 标题包成 <h2>（1.5em/700）。
function gpIncludeBodyCheckboxLines(raw, D) {
  return String(raw == null ? '' : raw).split('\n').map((l) => {
    const m = String(l || '').match(TASK_LINE_RE);
    if (!m) return l;
    const done = m[2] !== ' ';
    const textProcessed = D.inline(D.noteMarkers(m[3] || '')).trim();
    return m[1] + ' <span class="ev-md-check' + (done ? ' done' : '') + '">' +
      '<span class="ev-cb">' + (done ? '\u2713' : '') + '</span>' +
      '<span class="ev-md-check-text">' + textProcessed + '</span></span>';
  }).join('\n');
}
function gpIncludeBodyProtectSetext(src) {
  const lines = String(src == null ? '' : src).split('\n');
  for (let i = 0; i < lines.length - 1; i++) {
    if (/^\s*<span class="ev-md-check\b/.test(lines[i]) && /^\s*(?:-{3,}|={3,})\s*$/.test(lines[i + 1])) {
      lines.splice(i + 1, 0, '');
      i++;
    }
  }
  return lines.join('\n');
}
// 纯 markdown 正文：只供隐藏 payload / 抽屉改名回填使用，⛔不跑指令展开链（防 index 全量预渲染递归爆炸）。
function gpIncludeTextBodyPlainHtml(prepared, D) {
  const safe = gpIncludeBodyProtectSetext(gpIncludeBodyCheckboxLines(prepared, D));
  const marked = noteMarkersLines(safe, D);
  let html = D.markdown(D.nameRefs(D.termDefs(marked)));
  if (/^<p>[\s\S]*<\/p>$/.test(html) && !/<\/p>\s*<p>/.test(html) && !/<ul[\s>]/.test(html) && !/<ol[\s>]/.test(html)) {
    html = html.replace(/^<p>([\s\S]*?)<\/p>\s*$/, '$1').trim();
  }
  return html;
}
// ★ 2026-12-24：第 5 层起正文里的原始源码 {menu ...} / {include ...} 只作文本展示（同 tl/cal）；
//   前 4 层照常展开。
function gpProtectSourceDirectivesInBody(src) {
  const s = String(src == null ? '' : src);
  const spans = (typeof gpScanMenuTokens === 'function' ? gpScanMenuTokens(s) : [])
    .map((t) => ({ index: t.index, end: t.end, token: t.token }));
  const RE = /\{include\s[^}]*\}/gi;
  let m;
  while ((m = RE.exec(s))) {
    if (spans.some((sp) => m.index >= sp.index && m.index < sp.end)) continue;
    spans.push({ index: m.index, end: m.index + m[0].length, token: m[0] });
  }
  if (!spans.length) return { text: s, payloads: [] };
  const payloads = [];
  let out = s;
  spans.sort((a, b) => b.index - a.index).forEach((sp, n) => {
    const nl = (String(sp.token).match(/\n/g) || []).length;
    const tok = '%%GPBODYLIT_' + n + '_ZZ%%' + (nl ? '\n'.repeat(nl) : '');
    payloads.push({ tok: tok, value: sp.token });
    out = out.slice(0, sp.index) + tok + out.slice(sp.end);
  });
  return { text: out, payloads: payloads };
}
// ★ 2026-12-24：受保护源码指令显示层仍要把 GFM emoji 短码转字符（与 Plain/payload 链同口径，同 tl/cal）。
//   复用 GpEmojiShort（同源 gemoji-data），未知短码原样保留；⛔不写回原文。
function gpRestoreEmojiShortsInText(s) {
  return String(s == null ? '' : s).replace(/:([a-z0-9_+-]+):/gi, (m, nm) => {
    const key = nm.toLowerCase();
    const glyph = (typeof GpEmojiShort !== 'undefined' && GpEmojiShort.glyphOf)
      ? GpEmojiShort.glyphOf(':' + key + ':')
      : (typeof window !== 'undefined' && window.gemojiData ? window.gemojiData[key] : '');
    return glyph && glyph !== ':' + key + ':' ? glyph : m;
  });
}
function gpRestoreSourceDirectivesInBody(html, payloads) {
  let out = String(html);
  // ⛔不可 gpMenuEsc：结果 HTML 还会被塞进 data-content 属性再转义一次，双重转义会露出 &quot;。
  for (let i = 0; i < payloads.length; i++) {
    out = out.split(payloads[i].tok).join(gpRestoreEmojiShortsInText(payloads[i].value));
  }
  return out;
}
let _gpIncludeBodyDepth = 0;
// ★ 2026-12-24：第 5 层（_d>=4）快路径——所有花刮号指令只显示文本（emoji 短码转字符），⛔不生成结果框。
function gpGpRenderLayerText(rawText, renderText, D) {
  const macroDefProtect = gpProtectMacroDefLines(rawText);
  const prot = gpProtectSourceDirectivesInBody(macroDefProtect.text);
  const html = renderText(prot.text);
  return gpRestoreMacroDefLines(gpRestoreSourceDirectivesInBody(html, prot.payloads), macroDefProtect.payloads, D);
}
function gpIncludeTextBodyHtml(raw, D, opts) {
  // ★ 2026-12-30：VIEW 页签 HTML 已渲染完毕，直接透传。
  const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || {};
  const _vh = (typeof S.takeViewHtml === 'function') ? S.takeViewHtml(raw) : '';
  if (_vh) return (typeof S.viewDisplayHtml === 'function') ? S.viewDisplayHtml(_vh, opts) : _vh;
  const prepared = gpIncludeBodyProtectSetext(gpIncludeBodyCheckboxLines(raw, D));
  // ★ 2026-12-24：1～4 层交回完整展开链；仅进入前 _d>=3（即第 5 层内容）先保护源码指令只作文本。
  if (_gpIncludeBodyDepth < 5) {
    const prot = (_gpIncludeBodyDepth >= 3) ? gpProtectSourceDirectivesInBody(prepared) : { text: prepared, payloads: [] };
    _gpIncludeBodyDepth++;
    try {
      const renderInner = (s) => gpRenderWithIncludes(s, (t) => gpIncludeTextBodyPlainHtml(t, D), D);
      const html = (_gpIncludeBodyDepth < 4)
        ? gpIncludeFenceRender(prot.text, renderInner, {
            esc: (v) => D.esc(v),
            termDefs: (s) => D.termDefs(s),
            inlineStyle: gpGpInlineStyle,
            badges: (b) => gpGpBadgesHtml(b, D),
            separateRules: (t) => separateGpHorizontalRules(t),
            keyPrefix: 'vsr'
          })
        : renderInner(prot.text);
      return prot.payloads.length ? gpRestoreSourceDirectivesInBody(html, prot.payloads) : html;
    } finally { _gpIncludeBodyDepth--; }
  }
  return gpIncludeTextBodyPlainHtml(prepared, D);
}
// ★ 2026-12-31：include 展开正文的块级围栏感知渲染（三端单一来源）。
//   正式便利贴走 SplitMdBlocks/FenceScan 才有 .md-unit.is-gp 与 fg/bg/anim/rail；
//   include 正文链原本只做花刮号指令展开 + markdown，{gpA|…}…{/gpA} 会漏成纯文本。
//   这里复用同口径 gpFenceScan + extractGpAttrsLocal（中文色名已转 hex/渐变），
//   围栏内正文交回该端 renderInner 后包成同参数 .md-unit.is-gp + 宽度倍率壳。
//   只读：⛔不挂编辑小圆点、⛔不挂行号、⛔不写回原文；4 层上限由调用方深度守卫保持。
function gpIncludeFenceRender(rawText, renderInner, opts) {
  const s = String(rawText == null ? '' : rawText).replace(/\r\n/g, '\n');
  if (typeof renderInner !== 'function') return s;
  const lines = s.split('\n');
  const scan = gpFenceScan(lines);
  const ranges = (scan && Array.isArray(scan.ranges)) ? scan.ranges : [];
  if (!ranges.length) return renderInner(s);
  const O = opts || {};
  const esc = (typeof O.esc === 'function') ? O.esc : ((v) => String(v == null ? '' : v));
  let out = '', cursor = 0;
  ranges.forEach((r, n) => {
    if (cursor < r.start) out += renderInner(lines.slice(cursor, r.start).join('\n'));
    const attrs = Object.assign({}, r, extractGpAttrsLocal(lines[r.start] || ''));
    let innerRaw = lines.slice(r.start + 1, r.end).join('\n');
    if (typeof O.stripMarkers === 'function') innerRaw = String(O.stripMarkers(innerRaw));
    if (typeof O.separateRules === 'function') innerRaw = String(O.separateRules(innerRaw));
    const innerHtml = renderInner(innerRaw);
    const anim = /^(pulse|scan|data|aurora|orbit|arc|holo|signal|glitch)$/.test(attrs.anim || '') ? attrs.anim : '';
    const style = (typeof O.inlineStyle === 'function') ? O.inlineStyle(attrs) : '';
    const badges = (typeof O.badges === 'function') ? O.badges(attrs) : '';
    const unitHtml = '<div class="md-unit is-gp"' +
      (anim ? ' data-gp-anim="' + anim + '"' : '') +
      (attrs.railStyle ? ' data-gp-rail="' + esc(attrs.railStyle) + '"' : '') +
      (attrs.name ? ' data-gp-name="' + esc(attrs.name) + '"' : '') +
      (attrs.termName ? ' data-gp-term="' + esc(attrs.termName) + '"' : '') +
      // 🆕 2027-01-02：folded= 参数默认值（三态 → data-gp-fold-default），与 view-sticky-rules 同名函数同步
      (attrs.folded === true ? ' data-gp-fold-default="1"' : attrs.folded === false ? ' data-gp-fold-default="0"' : '') +
      style + '>' + badges + innerHtml + '</div>';
    const key = (typeof O.fenceKey === 'function')
      ? O.fenceKey(attrs, n)
      : ('inc|' + (O.keyPrefix || '') + '|' + r.start + '-' + r.end + '|' + (attrs.name || attrs.termName || ''));
    out += (typeof O.widthShell === 'function') ? O.widthShell(unitHtml, key) : gpFenceWidthShellHtml(unitHtml, key);
    cursor = r.end + 1;
  });
  if (cursor < lines.length) out += renderInner(lines.slice(cursor).join('\n'));
  return out;
}
function gpGpIncludeMissingHtml(name, kind, D, date) {
  const label = kind === 'schedule' ? ('日程事件' + (date ? '（' + date + '）' : ''))
    : (kind === 'term' ? '术语围栏' : (kind === 'picture' ? '图片' : '围栏小事件群'));
  return '<div class="gp-include-missing" role="status">找不到' + label + '「' + D.esc(name || '') + '」：没有可插入的内容。</div>';
}
function gpIncludeBoxHtml(raw, name, D, showLabel, directive, showDirective, kind, folded, indexArg, missing, date, headWord) {
  const nameChoices = indexArg && indexArg.nameChoices ? indexArg.nameChoices : indexArg;
  if (indexArg && typeof indexArg.get === 'function' && typeof window !== 'undefined') {
    window.gpGpDrawerIndex = indexArg;
    window.gpGpDrawerD = D;
  }
  const isPicture = kind === 'picture' || /\{include\s+picture\s*=/i.test(directive || '');
  const isSchedule = !isPicture && (kind === 'schedule' || /\{include\s+(?:SCHEDULE|STICKY)\s*=/i.test(directive || ''));
  // ★ 2026-12-31：onlyUndone／sort 直接从原始指令 token 再解析（不改 render 回调签名，调用链零变动）。
  const incOpts = gpParseIncludeToken(directive || '');
  const onlyUndone = incOpts.onlyUndone === true;
  const sortMode = incOpts.sort || 'orig';
  let html;
  if (missing) {
    html = gpGpIncludeMissingHtml(name, kind, D, date);
  } else if (isPicture) {
    const pic = D.esc(name || '');
    html = '<img class="gp-include-picture" data-gp-pic="' + pic + '" alt="' + pic + '">';
  } else {
    html = gpIncludeTextBodyHtml(raw, D, incOpts);
  }
  // <fieldset> 的 <legend> 骑在虚线边框顶部左上角。徽标常显（与 showLabel 无关，供视觉区分）：
  //   TERM → 📖；SCHEDULE/STICKY → 📅；NAME → { } 标签牌徽标。showLabel=true 时徽标后附名称。
  //   directive 即原始 {include …} token，据此判来源（不改传递链）。
  const isTerm = !isPicture && !isSchedule && (kind === 'term' || /\{include\s+TERM\s*=/i.test(directive || ''));
  const badge = isPicture
    ? '<span class="gp-include-badge is-picture" title="同目录图片">\u{1F5BC}\uFE0F</span>'
    : isSchedule
    ? '<span class="gp-include-badge is-schedule" title="日程事件">\u{1F4C5}</span>'
    : isTerm
    ? '<span class="gp-include-badge is-term" title="术语详细说明">\u{1F4D6}</span>'
    : '<span class="gp-include-badge is-name" title="围栏名称引用"><span class="gp-brace-mark">{ }</span></span>';
  // 折叠按钮：藏在 legend（左上角），只折叠 .gp-include-body；徽标、名称、directive 永不折叠。纯 CSS :has(:checked)。
  //   folded 三态：true → checked + data-gp-fold-default="1"（默认折叠）；false → data-gp-fold-default="0"（默认展开）；
  //                null/未指定 → 无标记，沿用主进程 store 旧行为。
  const fold = gpGpFoldControlHtml(folded, showDirective);
  const legend = '<legend class="gp-include-label">' + fold + badge +
    '<span class="gp-include-label-text"' + (showLabel ? '' : ' hidden') + '>' + D.esc(name) + '</span></legend>';
  const dirHtml = '<div class="gp-include-directive">' + D.esc(noteGpMacroDisplayDirective(directive || '')) + '</div>' + gpGpExecDirectiveHtml(showDirective, noteGpMacroDisplayDirective(directive || ''));
  const incKind = String(kind || 'name').toLowerCase();
  const paramBar = gpTempBar([
    incKind === 'picture' ? '' : (isSchedule ? gpGpScheduleNameSelectHtml(D, name, date) : gpTempNameSelect(incKind === 'term' ? 'TERM' : 'NAME', name, nameChoices)),
    gpSchemaToggles(D, 'include', { showLabel: !!showLabel, showDirective: !!showDirective, folded: !!folded, onlyUndone: onlyUndone, sort: sortMode })
  ]);
  const schedAttrs = isSchedule
    ? ' data-gp-schedule-date="' + D.esc(date || '') + '" data-gp-schedule-head="' + D.esc(headWord || 'SCHEDULE') + '"'
    : '';
  const optAttrs = (onlyUndone ? ' gp-only-undone' : '') + (sortMode !== 'orig' ? ' data-gp-sort="' + D.esc(sortMode) + '"' : '');
  return '<fieldset class="gp-include-box' + optAttrs + '" data-gp-include="' + D.esc(name) + '" data-gp-include-kind="' + D.esc(kind || 'name') + '"' + schedAttrs + '>' + legend + dirHtml + gpGpDrawerHtml(paramBar) +
    '<div class="gp-include-body">' + html + '</div></fieldset>';
}
function gpGpScheduleNameSelectHtml(D, current, date) {
  const sep = '\u241F';
  const seen = new Set(), list = [];
  gpCollectScheduleList(D).forEach((it) => {
    const k = it.title + sep + it.date;
    if (seen.has(k)) return;
    seen.add(k);
    list.push(k);
  });
  const cur = String(current == null ? '' : current);
  const curDate = String(date == null ? '' : date);
  if (cur && !list.some((x) => x.split(sep)[0] === cur)) list.unshift(cur + (curDate ? sep + curDate : ''));
  const opts = list.map((x) => {
    const parts = x.split(sep);
    const t = parts[0], d = parts[1] || '';
    const sel = t === cur && (!curDate || d === curDate);
    return '<option value="' + D.esc(x) + '"' + (sel ? ' selected' : '') + '>' + D.esc(t + (d ? ' · ' + d : '')) + '</option>';
  }).join('');
  return '<label class="gp-temp-name" title="选择要引用的日程事件">' +
    '<span>日程</span><select data-gp-temp-param="includeName">' + opts + '</select></label>' +
    '<label class="gp-temp-name" title="日程日期（可留空）"><span>日期</span>' +
    '<input type="text" data-gp-temp-param="scheduleDate" value="' + D.esc(date || '') + '" placeholder="YYYY-MM-DD"></label>';
}
// 渲染前把 {include} 换成唯一占位符（此时引号尚未被 esc 成 &quot;），渲染后再把占位符换成 .gp-include-box HTML。
//   ① 正则只在原始纯文本层匹配 → 不会误伤 data-text 属性里的转义语法（data-text 仍保留原文供「找出相同」）。
//   ② 插入的 box HTML 在渲染完成后才注入 → 不会被 inline/marker/termDefs/markdown 二次处理、不会拆 <ul>／巢状 <p>。
// ★ 2026-12-23：宏定义行 `"别名" : "指令源码"` 只作说明文本展示，渲染时不展开其中的花刮号指令（与 tl/cal 同口径）。
const GP_MACRO_DEF_LINE_RE = /^(\s*(?:[-*+]\s+)?)((?:"[^"\n]+"|'[^'\n]+'|“[^”\n]+”)\s*(?::|→|=>)\s*)"(.*)"(\s*)$/;
function gpIsMacroDefLine(line) {
  return GP_MACRO_DEF_LINE_RE.test(String(line == null ? '' : line));
}
function gpProtectMacroDefLines(text) {
  const payloads = [];
  const out = String(text == null ? '' : text).split('\n').map((ln) => {
    const m = String(ln).match(GP_MACRO_DEF_LINE_RE);
    if (!m) return ln;
    const tok = '%%GPMACRODEF_' + (payloads.length) + '_ZZ%%';
    payloads.push('"' + m[3] + '"');   // 值含外层引号，还原时一并显示
    return m[1] + m[2] + tok + m[4];
  }).join('\n');
  return { text: out, payloads: payloads };
}
function gpRestoreMacroDefLines(html, payloads, D) {
  const esc = (D && typeof D.esc === 'function') ? D.esc : (s) => String(s == null ? '' : s);
  let out = String(html == null ? '' : html);
  (payloads || []).forEach((p, n) => {
    out = out.split('%%GPMACRODEF_' + n + '_ZZ%%').join(esc(p));
  });
  return out;
}
// ★ 2026-12-23：与桌面 tl 同口径——全局隐藏 payload 按「单张 VIEW 便利贴」只附加一次。
let _gpPass = null;
function gpPassEnter() {
  if (!_gpPass) _gpPass = { hits: {}, index: null, depth: 0 };
  _gpPass.depth++;
  return _gpPass.depth === 1;
}
function gpPassLeave() {
  if (_gpPass) { _gpPass.depth--; if (_gpPass.depth <= 0) _gpPass = null; }
}
function gpPassHits() { return _gpPass ? _gpPass.hits : {}; }
function gpPassNoteIndex(idx) { if (_gpPass && idx && !_gpPass.index) _gpPass.index = idx; }
function gpPassPayload(top, D) {
  if (!top || !_gpPass) return '';
  const hits = _gpPass.hits;
  return (_gpPass.index ? gpDrawerBodiesPayload(_gpPass.index, D) : '')
    + (Object.keys(hits).length ? gpWhereusePayload(hits, D) : '');
}
// ★ 2026-12-26：单次 buildRef 的 D 上按 renderText 函数身份缓存展开结果（pass 结束自动释放）。
//   不同 renderText 语义（checkbox 行 / 普通块 / 纯文本层）用 WeakMap 隔开，绝不串味。
function gpRenderWithIncludes(rawText, renderText, D) {
  const cacheRoot = (D && typeof D.esc === 'function' && typeof D.inline === 'function') ? D : null;
  if (!cacheRoot || typeof renderText !== 'function') return gpRenderWithIncludesReal(rawText, renderText, D);
  if (!cacheRoot._gpRenderCache) cacheRoot._gpRenderCache = new WeakMap();
  let byFn = cacheRoot._gpRenderCache.get(renderText);
  if (!byFn) { byFn = new Map(); cacheRoot._gpRenderCache.set(renderText, byFn); }
  const key = String(rawText == null ? '' : rawText) + '\u0001' + _gpIncludeBodyDepth;
  if (byFn.has(key)) return byFn.get(key);
  const out = gpRenderWithIncludesReal(rawText, renderText, D);
  if (byFn.size < 8000) byFn.set(key, out);
  return out;
}
function gpRenderWithIncludesReal(rawText, renderText, D) {
  // ★ 2026-12-24：超过 4 层的内容（含 {menu} 选项预计算）一律只显示文本，⛔不再生成结果框。
  if (_gpIncludeBodyDepth >= 4) return gpGpRenderLayerText(rawText, renderText, D);
  gpPassNoteIndex(D && D.gpIncludeIndex);
  const macroDefProtect = gpProtectMacroDefLines(rawText);
  rawText = gpListNameToMenuTokens(macroDefProtect.text, D);
  const idx = D && D.gpIncludeIndex;
  const hasPicture = /\{include\s+picture\s*=/i.test(String(rawText || ''));
  const hasList = GP_LIST_RE_ANY.test(String(rawText || ''));
  const hasPmenu = GP_PMENU_RE_ANY.test(String(rawText || ''));
  const hasTermList = GP_TERM_LIST_RE_ANY.test(String(rawText || ''));
  const hasWhereuse = GP_WHEREUSE_RE_ANY.test(String(rawText || ''));
  const hasWhereuseName = GP_WHEREUSE_NAME_RE_ANY.test(String(rawText || ''));
  const hasWhereuseText = GP_WHEREUSE_TEXT_RE_ANY.test(String(rawText || ''));
  const hasBreakdown = GP_BREAKDOWN_RE_ANY.test(String(rawText || ''));
  const hasLocate = GP_LOCATE_RE_ANY.test(String(rawText || ''));
  const hasEnum = GP_ENUM_RE_ANY.test(String(rawText || ''));
  const hasMenu = gpScanMenuTokens(rawText).length > 0;
  if (!hasList && !hasPmenu && !hasEnum && !hasMenu && !hasTermList && !hasWhereuse && !hasWhereuseName && !hasWhereuseText && !hasBreakdown && !hasLocate && !GP_INCLUDE_RE_ANY.test(rawText)) return gpRestoreMacroDefLines(renderText(rawText), macroDefProtect.payloads, D);
  // 占位符用普通 ASCII（真 renderer 剥 NUL 控制字符 → 裸露标记、注入失败）；%%TLINC_n_ZZ%% 真引擎验证可原样穿过。
  let seq = 0;
  const ph = new Map();
  let prepared = rawText;
  // 🆕 {menu} 必须先展开：内层 include/whereuse/list 要留作「点选后才显示」的内容。
  if (hasMenu) {
    prepared = gpExpandGpMenus(prepared, (parsed, items, directive, showDirective, folded, srcLine) => {
      const tok = '%%TLMENU_' + (seq++) + '_ZZ%%';
      ph.set(tok, { isMenu: true, parsed, items, directive, showDirective, folded, srcLine });
      return tok;
    }, renderText, D, 0);
  }
  if (true) {
    prepared = gpExpandIncludesText(prepared, idx || new Map(), 0, new Set(), (r, nm, showLabel, directive, showDirective, kind, folded, missing, date, headWord) => {
      const tok = '%%TLINC_' + (seq++) + '_ZZ%%';
      ph.set(tok, { raw: r, nm: nm, showLabel: showLabel, directive: directive, showDirective: showDirective, kind: kind, folded: folded, missing: missing, date: date, headWord: headWord });
      return tok;
    }, D);
  }
  if (hasList) {
    prepared = String(prepared).replace(GP_LIST_RE_ONE, (m) => {
      const p = gpParseListToken(m);
      const isSchedule = /\{list\s+(?:SCHEDULE|STICKY)\b/i.test(m);
      const list = isSchedule ? gpCollectScheduleList(D) : gpCollectGpNameList(D);
      const tok = '%%TLLST_' + (seq++) + '_ZZ%%';
      ph.set(tok, { isList: true, list, kind: isSchedule ? 'SCHEDULE' : 'NAME', onlySticky: p.onlySticky,
        showCount: p.showCount, directive: m, folded: p.folded, pattern: p.pattern, showDirective: p.showDirective });
      return tok;
    });
  }
  if (hasPmenu) {
    prepared = String(prepared).replace(GP_PMENU_RE_ONE, (m) => {
      // 🆕 kind 由头部关键字定（⛔不用整 token 含 'TERM' 判断：pattern 值里也可能有 TERM）
      const kind = /\{\s*pmenu\s+TERM\b/i.test(m) ? 'TERM' : 'NAME';
      const p = gpParseListToken(m, kind);
      const tok = '%%TLPMENU_' + (seq++) + '_ZZ%%';
      ph.set(tok, { isPmenu: true, directive: m, folded: p.folded, pattern: p.pattern, kind: kind, all: p.all, showDirective: p.showDirective });
      return tok;
    });
  }
  if (hasEnum) {
    prepared = gpExpandGpEnums(prepared, (p, items, directive, showDirective, folded, srcLine) => {
      const tok = '%%TLENUM_' + (seq++) + '_ZZ%%';
      ph.set(tok, { isEnum: true, parsed: p, items, directive, showDirective, folded, srcLine });
      return tok;
    }, D, 0);
  }
  if (hasTermList) {
    prepared = String(prepared).replace(GP_TERM_LIST_RE_ONE, (m) => {
      const p = gpParseListToken(m, 'TERM');
      const tok = '%%TLTERM_' + (seq++) + '_ZZ%%';
      ph.set(tok, { isTermList: true, list: gpCollectGpTermList('', D), showCount: p.showCount, directive: m, folded: p.folded, pattern: p.pattern, showDirective: p.showDirective, onlyFenced: p.onlyFenced });
      return tok;
    });
  }
  if (hasWhereuse) {
    prepared = String(prepared).replace(GP_WHEREUSE_RE_ONE, (m) => {
      const p = gpParseWhereuseTokenLocal(m);
      const tok = '%%TLWHERE_' + (seq++) + '_ZZ%%';
      ph.set(tok, { isWhereuse: true, term: p.term, hits: gpCollectGpWhereuseHits(p.term, D),
        showCount: p.showCount, directive: gpWhereuseCleanDirective(m, p.term), folded: p.folded, showDirective: p.showDirective,
        boxNo: ++_gpWhereuseBoxSeq });
      return tok;
    });
  }
  if (hasWhereuseName) {
    prepared = String(prepared).replace(GP_WHEREUSE_NAME_RE_ONE, (m) => {
      const p = gpParseWhereuseNameToken(m);
      const tok = '%%TLWHEREN_' + (seq++) + '_ZZ%%';
      ph.set(tok, { isWhereuseName: true, name: p.name, hits: gpWhereuseNameSearchCorpus((D && D.gpEvents) ? gpWhereuseCorpusFromEvents(D.gpEvents) : [], p.name),
        showCount: p.showCount, directive: gpWhereuseNameCleanDirective(m, p.name), folded: p.folded, showDirective: p.showDirective,
        boxNo: ++_gpWhereuseBoxSeq });
      return tok;
    });
  }
  if (hasWhereuseText) {
    prepared = String(prepared).replace(GP_WHEREUSE_TEXT_RE_ONE, (m) => {
      const p = gpParseWhereuseTextToken(m);
      const tok = '%%TLWHERET_' + (seq++) + '_ZZ%%';
      ph.set(tok, { isWhereuseText: true, text: p.text, hits: gpWhereuseTextSearchCorpus((D && D.gpEvents) ? gpWhereuseCorpusFromEvents(D.gpEvents) : [], p.text),
        showCount: p.showCount, directive: gpWhereuseTextCleanDirective(m, p.text), folded: p.folded, showDirective: p.showDirective,
        boxNo: ++_gpWhereuseBoxSeq });
      return tok;
    });
  }
  if (hasBreakdown) {
    prepared = gpExpandGpBreakdown(prepared, (tree, directive, showCount, folded, showDirective) => {
      const tok = '%%TLBRK_' + (seq++) + '_ZZ%%';
      ph.set(tok, { isBreakdown: true, tree, directive, showCount, folded, showDirective });
      return tok;
    }, D);
  }
  if (hasLocate) {
    prepared = String(prepared).replace(GP_LOCATE_RE_ONE, (m) => {
      const p = gpParseLocateToken(m);
      const tok = '%%GPLOC_' + (seq++) + '_ZZ%%';
      ph.set(tok, Object.assign({ isLocate: true }, p));
      return tok;
    });
  }
  let out = renderText(prepared);
  const whereuseHits = gpPassHits();
  // ★ 2026-12-22：倒序还原（外层先、内层后），与 tl/cal 同口径，防嵌套 include 占位符裸露。
  Array.from(ph).reverse().forEach(([tok, v]) => {
    const box = v.isLocate ? gpLocateChipHtml(v, D)
      : v.isBreakdown ? gpGpBreakdownBoxHtml(v.tree, v.directive, v.showCount, v.folded, v.showDirective, D)
      : v.isWhereuseText ? gpGpWhereuseBoxHtml(v.text, v.hits, v.showCount, v.directive, v.folded, v.showDirective, v.boxNo, D, 'TEXT')
      : v.isWhereuseName ? gpGpWhereuseBoxHtml(v.name, v.hits, v.showCount, v.directive, v.folded, v.showDirective, v.boxNo, D, 'NAME')
      : v.isWhereuse ? gpGpWhereuseBoxHtml(v.term, v.hits, v.showCount, v.directive, v.folded, v.showDirective, v.boxNo, D)
      : v.isPmenu ? gpPmenuBoxHtml(v.directive, v.folded, v.pattern, D, v.kind, v.all, v.showDirective)
      : v.isEnum ? gpGpEnumBoxHtml(v.parsed, v.items, v.directive, v.showDirective, v.folded, D, v.srcLine)
      : v.isMenu ? gpGpMenuBoxHtml(v.parsed, v.items, v.directive, v.showDirective, v.folded, D, v.srcLine)
      : v.isTermList ? gpTermListBoxHtml(v.list, v.showCount, v.directive, v.folded, D, v.pattern, v.showDirective, v.onlyFenced)
      : v.isList && v.kind === 'SCHEDULE' ? gpScheduleListBoxHtml(v.list, v.showCount, v.directive, v.folded, D, v.pattern, v.showDirective, v.onlySticky)
      : v.isList ? gpNameListBoxHtml(v.list, v.showCount, v.directive, v.folded, D, v.pattern, v.showDirective)
      : gpIncludeBoxHtml(v.raw, v.nm, D, v.showLabel, v.directive, v.showDirective, v.kind, v.folded, idx, v.missing, v.date, v.headWord);
    if (v.isWhereuse || v.isWhereuseName || v.isWhereuseText) whereuseHits[v.boxNo] = v.hits;
    out = out.split(tok).join(box);
  });
  return gpRestoreMacroDefLines(out, macroDefProtect.payloads, D);
}
// ========== 🆕 2026-11-24：{whereuse TERM="..."} 全文位置清单（共享 VIEW 引擎，与桌面/LITE 同口径） ==========
// 语义：搜纯文本 TERM 在档案中出现的所有位置；每条记录 = 事件识别 + 事件内锚点
//   {kind:'check',line,text,focus:'content'} / {kind:'block',start,end,name}，与内容定位小盒子同格式。
const GP_WHEREUSE_RE_ANY = /\{whereuse\s+TERM\b[^}]*\}/i;
const GP_WHEREUSE_RE_ONE = /\{whereuse\s+TERM\b[^}]*\}/gi;
const GP_WHEREUSE_NAME_RE_ANY = /\{whereuse\s+NAME\b[^}]*\}/i;
const GP_WHEREUSE_NAME_RE_ONE = /\{whereuse\s+NAME\b[^}]*\}/gi;
const GP_WHEREUSE_TEXT_RE_ANY = /\{whereuse\s+TEXT\b[^}]*\}/i;

function noteMarkerParseMenuItemsText(raw) {
  // 🆕 2027-01-01：先走 gpMenuItemsScan 字符扫描（单行多项/嵌套指令/中文引号，与 calendar-editor
  //   tlParseMenuToken 同口径；与主窗 tlMkParseMenuItemsText 同步）——⛔sc.tail 是 menu 自身参数，
  //   由表单字段/build 重建，绝不拼回最后一项 directive（否则尾部重复）；扫描不出才回退旧逐行口径。
  const scanFn = (typeof window !== 'undefined' && typeof window.gpMenuItemsScan === 'function') ? window.gpMenuItemsScan : noteMarkerMenuItemsScanLocal;
  if (typeof scanFn === 'function') {
    const sc = scanFn(raw);
    if (sc && sc.items && sc.items.length) {
      return sc.items.map((it) => ({ label: it.label, quote: it.quote, directive: it.directive }));
    }
  }
  const out = [];
  String(raw == null ? '' : raw).replace(/\r\n/g, '\n').split('\n').forEach((line) => {
    const s = line.trim();
    if (!s) return;
    const m = s.match(/^(.+?)\s*=\s*([\s\S]*)$/);
    if (m) out.push({ label: noteMarkerMenuStripQuote(m[1]), quote: m[1].trim(), directive: m[2].trim(), raw: s });
    else out.push({ label: s, quote: '', directive: null, raw: s });   // 非标准片段：原样保留
  });
  return out;
}
function noteMarkerMenuItemsControl(f) {
  const wrap = document.createElement('span');
  wrap.className = 'nm-enum-items nm-menu-items';
  const hidden = noteMarkerFieldInput({ ...f, type: 'textarea' });   // #nmf_raw：check/build 的唯一真值
  hidden.hidden = true;
  hidden.classList.add('nm-enum-hidden');
  wrap.appendChild(hidden);

  const list = document.createElement('ul');
  list.className = 'nm-enum-list nm-menu-list';
  wrap.appendChild(list);

  const add = document.createElement('div');
  add.className = 'nm-menu-item-add';
  const addLabel = document.createElement('input');
  addLabel.type = 'text'; addLabel.className = 'nm-menu-add-label';
  addLabel.placeholder = '菜单项标签'; addLabel.spellcheck = false; addLabel.autocomplete = 'off';
  addLabel.addEventListener('input', () => { noteMarkerMenuAddDraft.label = addLabel.value; });
  const addDir = document.createElement('input');
  addDir.type = 'text'; addDir.className = 'nm-menu-add-dir';
  addDir.placeholder = '指令原文（点 ▼ 选花指令框架，也可自行输入）';
  addDir.spellcheck = false; addDir.autocomplete = 'off';
  addDir.addEventListener('input', () => { noteMarkerMenuAddDraft.dir = addDir.value; });
  const addBtn = document.createElement('button');
  addBtn.type = 'button'; addBtn.className = 'nm-menu-add-btn';
  addBtn.textContent = '\uFF0B 加入';
  add.appendChild(addLabel);
  add.appendChild(window.GpDirectiveSchema ? window.GpDirectiveSchema.wrapDirectivePickInput(addDir) : addDir);
  add.appendChild(addBtn);
  wrap.appendChild(add);

  const readSpecs = () => noteMarkerParseMenuItemsText(hidden.value);
  const serialize = (items) => (items || []).map((it) =>
    (it && it.directive !== null && it.directive !== undefined)
      ? ((it.quote || noteMarkerMenuQuoteLabel(it.label)) + '=' + String(it.directive || '').replace(/\s*\n\s*/g, ' ').trim())
      : String((it && it.raw) || '')
  ).join('\n');
  const writeSpecs = (items) => {
    hidden.value = serialize(items);
    renderList();
    noteMarkerUpdatePreview();
  };
  const commitSilent = (items) => {
    hidden.value = serialize(items);
    noteMarkerUpdatePreview();
  };
  const renderList = () => {
    list.textContent = '';
    const items = readSpecs();
    if (!items.length) {
      const li = document.createElement('li');
      li.className = 'nm-enum-empty';
      li.textContent = '（还没有菜单项：在下方填标签与指令后按「＋ 加入」）';
      list.appendChild(li);
      return;
    }
    items.forEach((it, idx) => {
      const li = document.createElement('li');
      li.className = 'nm-menu-item-row';
      li.setAttribute('data-menu-idx', String(idx));
      const labelInput = document.createElement('input');
      labelInput.type = 'text';
      labelInput.className = 'nm-menu-item-label';
      labelInput.value = it.directive === null ? it.raw : it.label;
      labelInput.placeholder = '菜单项标签';
      labelInput.spellcheck = false; labelInput.autocomplete = 'off';
      labelInput.addEventListener('input', () => {
        const live = readSpecs();
        if (!live[idx]) return;
        if (live[idx].directive === null) live[idx].raw = labelInput.value;
        else {
          const clean = noteMarkerMenuStripQuote(labelInput.value);
          live[idx].label = clean;
          live[idx].quote = noteMarkerMenuReQuote(live[idx].quote, clean);
        }
        commitSilent(live);
      });
      // ★ ⛔不要在 blur 时 renderList()：打开表单会自动 focus 第一项标签输入，
      //   首次点「✎ 指令」的 mousedown 触发 blur→重建整颗列表→按钮在 mouseup 前脱离 DOM，
      //   click 丢失（表现为「点一次没反应、第二次才有效」）。
      const code = document.createElement('code');
      code.className = 'nm-menu-item-dir';
      const oneLine = String(it.directive || '').replace(/\s+/g, ' ').trim();
      code.title = String(it.directive || '');
      code.textContent = it.directive === null ? '（原文）' : (oneLine.length > 46 ? oneLine.slice(0, 46) + '\u2026' : oneLine);
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'nm-menu-item-edit';
      editBtn.title = '在子窗体编辑此指令（完整参数表单）';
      editBtn.textContent = '\u270E 指令';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'nm-menu-item-del';
      del.title = '删除此项目';
      del.textContent = '\u2715';
      // 与 gp-directive-schema.js 的 ▼ caret 同口径：mousedown preventDefault 防止输入框 blur 触发重建。
      editBtn.addEventListener('mousedown', (ev) => ev.preventDefault());
      editBtn.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const cur = readSpecs()[idx];
        if (!cur) return;
        // ★ 与「属性调整」✎ 指令 同口径：开完整参数子窗体，回填该项，不再行内裸输原文。
        noteMarkerOpenMenuDirectiveEditor(String(cur.directive || ''), (newDir) => {
          const live = readSpecs();
          if (!live[idx]) return '';
          if (live[idx].directive === null) {
            const clean = noteMarkerMenuStripQuote(labelInput.value);
            live[idx].label = clean;
            live[idx].quote = noteMarkerMenuQuoteLabel(clean);
          }
          live[idx].directive = String(newDir || '').replace(/\s*\n\s*/g, ' ').trim();
          hidden.value = serialize(live);
          return hidden.value;
        });
      });
      del.addEventListener('mousedown', (ev) => ev.preventDefault());
      del.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const next = readSpecs();
        next.splice(idx, 1);
        writeSpecs(next);
      });
      li.appendChild(labelInput);
      li.appendChild(code);
      li.appendChild(editBtn);
      li.appendChild(del);
      list.appendChild(li);
    });
  };
  const doAdd = () => {
    const label = String(addLabel.value || '').trim();
    if (!label) { showNoteMoveToast('请先填菜单项标签', true); addLabel.focus(); return; }
    const dir = String(addDir.value || '').replace(/\s*\n\s*/g, ' ').trim();
    const clean = noteMarkerMenuStripQuote(label);
    const next = readSpecs();
    next.push({ label: clean, quote: noteMarkerMenuQuoteLabel(clean), directive: dir });
    writeSpecs(next);
    addLabel.value = ''; addDir.value = '';
    noteMarkerMenuAddDraft.label = ''; noteMarkerMenuAddDraft.dir = '';
    addLabel.focus();
  };
  addBtn.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); doAdd(); });
  add.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.isComposing || ev.keyCode === 229) return;
    if (ev.target && ev.target.tagName === 'BUTTON') return;
    ev.preventDefault(); ev.stopPropagation();
    doAdd();
  });

  renderList();
  noteMarkerEnumSyncers.push(renderList);
  return wrap;
}
// 🆕 2026-12-09：{list SCHEDULE}／{list STICKY}、{locate STICKY}／{locate SCHEDULE} 两种写法通用——
//   选区反查时记下原文头字（noteMarkerShowForm 依 preset.headWord 设定），组字（预览/插入）时照原写法写回，
//   ⛔不要把用户写的 STICKY／SCHEDULE 改掉。菜单直接开表单（无 preset）时清空＝用默认写法。
let noteMarkerHeadWord = '';
function noteMarkerListDirectiveDef(kind, id, label) {
  // 🆕 2026-11-29：{list TERM onlyFenced=true} 只列有 TERM= 围栏详细说明者（NAME 无此概念，不加）。
  const isTerm = kind === 'TERM';
  const isSchedule = kind === 'SCHEDULE';
  const schemaKind = 'list:' + kind;
  const fields = [noteMarkerDirectivePatternField(kind)].concat(noteMarkerSchemaBoolFields(schemaKind));
  return {
    id: id, label: label, forbid: '"}', schemaKind: schemaKind,
    syntax: '{list ' + kind + '="*关键字*"' + (isTerm ? ' onlyFenced=true' : isSchedule ? ' onlySticky=true' : '') + ' showCount=true toMenu=false showDirective=true folded=false}',
    fields: fields,
    build: (v) => noteMarkerDirectiveBuild('list', (isSchedule && noteMarkerHeadWord) || kind, v.pattern, noteMarkerSchemaBuildBools(schemaKind, v))
  };
}
function noteMarkerPmenuDirectiveDef(kind, id, label) {
  const schemaKind = 'pmenu:' + kind;
  const fields = [noteMarkerDirectivePatternField(kind)];
  if (kind === 'TERM') fields.push(noteMarkerDirectiveBoolField('all', '含无围栏术语', 'false'));
  fields.push(...noteMarkerSchemaBoolFields(schemaKind));
  return {
    id: id, label: label, forbid: '"}', schemaKind: schemaKind,
    syntax: '{pmenu ' + kind + '="*关键字*"' + (kind === 'TERM' ? ' all=true' : '') + ' showDirective=true folded=false}',
    fields: fields,
    build: (v) => noteMarkerDirectiveBuild('pmenu', kind, v.pattern, noteMarkerSchemaBuildBools(schemaKind, v))
  };
}
const NOTE_MARKER_DEFS = [
  {
    id: 'alert', label: '⏰ 闹铃提醒', forbid: ']',
    syntax: '[[alert:内容:固定日期或循环规则:间隔]]（循环规则省略 :否）',
    fields: [
      { key: 'msg', label: '提醒内容', type: 'text', required: true, placeholder: '要提醒什么事' },
      { key: 'schedule', label: '日期／循环规则', type: 'alert-schedule', required: true,
        defMode: 'fixed', defDate: () => noteMarkerInputDateTime(Date.now() + 60000).slice(0, 10),
        defTime: () => noteMarkerInputDateTime(Date.now() + 60000).slice(11) },
      { key: 'n', label: '重响间隔', type: 'interval', required: true, numKey: 'n', unitKey: 'unit',
        defNum: '1', defUnit: 'm', options: [['m', '分钟'], ['h', '小时'], ['d', '天']] },
    ],
    check: (v) => noteMarkerCheckAlertSchedule(v.schedule),
    build: (v) => noteMarkerBuildAlertMarker(v.msg, v.schedule, v.n, v.unit)
  },
  {
    id: 'alert-fence', label: '⏰ Alert 围栏',
    syntax: '{gpG|fg=黄,bg=渐变(黑→紫)|alert} + 固定日期 / everyday / w1 - w5 / w1,w3,w5 / anniversary',
    block: true,
    fields: [
      { key: 'title', label: '提醒内容', type: 'text', required: true, forbid: ']', placeholder: '要提醒什么事' },
      { key: 'schedule', label: '日期／循环规则', type: 'alert-schedule', required: true,
        defMode: 'fixed', defDate: () => noteMarkerInputDateTime(Date.now() + 60000).slice(0, 10),
        defTime: () => noteMarkerInputDateTime(Date.now() + 60000).slice(11) },
      { key: 'n', label: '重响间隔', type: 'interval', required: true, numKey: 'n', unitKey: 'unit',
        defNum: '1', defUnit: 'm', options: [['m', '分钟'], ['h', '小时'], ['d', '天']] },
      { key: 'content', label: '提示正文', type: 'textarea', preserveWhitespace: true, rows: 5,
        def: () => noteMarkerSelectedText(), placeholder: '可留空；选取的文字会带入提示正文' },
    ],
    check: (v) => {
      const scheduleError = noteMarkerCheckAlertSchedule(v.schedule);
      if (scheduleError) return scheduleError;
      let inCodeFence = false;
      for (const line of String(v.content || '').split(/\r?\n/)) {
        if (/^\s*(```|~~~)/.test(line)) { inCodeFence = !inCodeFence; continue; }
        if (!inCodeFence && /^\s*\{\/gpG\}\s*$/i.test(line)) return '提示正文不能单独包含 {/gpG}，这会提前结束 alert 围栏';
      }
      return '';
    },
    build: (v) => {
      const schedule = String(v.schedule).trim().replace(/\s+/g, ' ').toLowerCase();
      const marker = noteMarkerBuildAlertMarker(v.title, schedule, v.n, v.unit);
      const content = String(v.content || '').replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '') ||
        '在这里填写闹铃提示内容';
      const lines = ['{gpG|fg=黄,bg=渐变(黑→紫)|alert}', marker];
      if (recurring) lines.push('| 完成日期与时间 | 备注 |', '| --- | --- |');
      lines.push('', content, '{/gpG}');
      return lines.join('\n');
    }
  },
  {
    id: 'bookmark', label: '🌟 收藏', forbid: ']',
    syntax: '[[bookmark:标题:备注]]',
    fields: [
      { key: 'title', label: '标题', type: 'text', required: true, placeholder: '收藏什么' },
      { key: 'note', label: '备注', type: 'text', placeholder: '可留空' },
    ],
    build: (v) => v.note ? '[[bookmark:' + v.title + ':' + v.note + ']]' : '[[bookmark:' + v.title + ']]'
  },
  {
    id: 'remind', label: '🔔 提醒规则', forbid: ']',
    syntax: '[[remind:标题:规则]]',
    fields: [
      { key: 'title', label: '标题', type: 'text', required: true, placeholder: '提醒什么' },
      { key: 'rule', label: '规则', type: 'text', placeholder: '可留空，如：每天' },
    ],
    build: (v) => v.rule ? '[[remind:' + v.title + ':' + v.rule + ']]' : '[[remind:' + v.title + ']]'
  },
  {
    id: 'term', label: '📖 术语解释', forbid: ']',
    syntax: '[[术语:释义:领域:发行:父阶]]',
    fields: [
      { key: 'term', label: '术语', type: 'text', required: true, forbid: ':', placeholder: '要解释的词，如 Apple' },
      { key: 'def', label: '释义', type: 'text', placeholder: '这个词的意思' },
      { key: 'domain', label: '领域', type: 'text', forbid: ':', placeholder: '可留空，如：水果' },
      { key: 'release', label: '发行', type: 'text', forbid: ':', placeholder: '可留空，如：首发' },
      // 🆕 第 5 栏「父阶」：不占胶囊本体，只挂进 tooltip 的「↑ 父阶：X」（渲染见 tlTermTooltip）
      { key: 'parent', label: '父阶术语', type: 'text', forbid: ':', placeholder: '可留空，如：蔷薇属（上级术语名）' },
    ],
    // 解析器按「第一个冒号前＝术语，后面依序是释义／领域／发行／父阶」定位，空栏位也要占位；
    // 所以只把最后有内容的栏位写出来，中间留空写成空段（[[X::领域]] 这种）。
    build: (v) => {
      const segs = [v.def, v.domain, v.release, v.parent];
      let end = -1;
      segs.forEach((s, i) => { if (s) end = i; });
      return '[[' + v.term + (end < 0 ? '' : ':' + segs.slice(0, end + 1).join(':')) + ']]';
    },
    check: (v) => {
      if (/^(dl|cp|cr|alert|remind|bookmark)$/i.test(v.term)) return '「术语」不能叫 dl／cp／cr／alert／remind／bookmark，这些名字另有专属含义，渲染时会被当成别的标示';
      if (/^\d{4}-\d{2}-\d{2}$/.test(v.term)) return '「术语」不能是 YYYY-MM-DD 这种日期，会被日期标记吃掉';
      if (v.def && v.def.indexOf(':') >= 0 && (!v.domain || !v.release || !v.parent)) return '「释义」里有「:」时，「领域」「发行」「父阶术语」要一起填，否则多出来的冒号会被拆成后面几栏';
      return '';
    },
  },
  {
    id: 'gp', label: '🧩 小事件群', forbid: '{}|',
    syntax: '{gp} 或 {gp:名称}',
    fields: [
      { key: 'name', label: '群名称', type: 'text', placeholder: '留空＝{gp}；填 A＝{gpA 群名}' },
    ],
    // 名称走 {gp:名称} 的开栏写法；闭栏行 {/gp...} 由保存链路按同一 key 自动补齐，这里只给开栏。
    build: (v) => v.name ? '{gp:' + v.name + '}' : '{gp}'
  },
  {
    id: 'gp-include', label: '📄 {include} 插入围栏内容', forbid: '"}', schemaKind: 'include',
    syntax: '{include NAME="名称" showLabel=true showDirective=false folded=true}\n{include SCHEDULE="日程标题" DATE="2026-08-31" showLabel=false showDirective=false folded=false}',
    fields: [
      { key: 'kind', label: '来源', type: 'select', def: 'NAME',
        options: [['NAME', 'NAME 围栏'], ['TERM', 'TERM 围栏'], ['SCHEDULE', '📅 SCHEDULE 日程事件'], ['picture', '图片（相对 calendar.md）']] },
      { key: 'name', label: '名称／路径', type: 'gp-name', required: true, forbid: '"}',
        placeholder: '要插入的围栏名称、术语、日程标题或图片档名' },
      { key: 'date', label: '日期（仅 SCHEDULE）', type: 'text', placeholder: 'YYYY-MM-DD，可留空' },
      ...noteMarkerSchemaBoolFields('include'),
      // ★ 2026-12-31：include 的 sort（仅 VIEW 内容有意义；orig 为默认、组字时省略）。
      { key: 'sort', label: '排序（仅 VIEW 内容）', type: 'select', def: 'orig',
        options: [['orig', '原序'], ['asc', '升幂'], ['desc', '降幂']] },
    ],
    // ⛔ 旧版对 picture 的 showLabel 加了错误的校验拦截，2026-11-24 移除：
    //   徽标 🖼️ 常显与 showLabel 无关，但 showLabel 控制 legend 里的名称文字（见 tlGpIncludeBoxHtml），
    //   picture 设 showLabel=true 会显示「测试用图片1.png」，完全有用。
    // ★ 2026-12-26：SCHEDULE/STICKY 等价，组字保留原头字；DATE 可选。
    build: (v) => {
      const key = v.kind === 'TERM' ? 'TERM' : (v.kind === 'picture' ? 'picture'
        : (v.kind === 'SCHEDULE' ? (v.headWord || 'SCHEDULE') : 'NAME'));
      const datePart = (v.kind === 'SCHEDULE' && v.date) ? (' DATE=' + noteMarkerDirectiveQuote(v.date)) : '';
      return '{include ' + key + '=' + noteMarkerDirectiveQuote(v.name) + datePart +
        noteMarkerSchemaBuildBools('include', v) + '}';
    }
  },
  {
    id: 'macro', label: '🧩 {macro} 宏调用', forbid: '"}',
    syntax: '{macro name="宏名称"}',
    fields: [
      { key: 'name', label: '宏名称', type: 'macro-pick', required: true, forbid: '"}',
        placeholder: '输入或选择宏定义库中的名称' },
    ],
    build: (v) => '{macro name=' + noteMarkerDirectiveQuote(v.name) + '}'
  },
  // ★ 2026-12-06：独立 {NAME="X"} 名称引用也要能被快捷插字／框选感知编辑。
  //   ⛔与 {include NAME=...} 分开：这里生成的是「跳到同名围栏」的引用胶囊，不是插入围栏内容。
  {
    id: 'name-ref', label: '🔗 {NAME} 名称引用', forbid: '"}',
    syntax: '{NAME="围栏名称"}',
    fields: [
      { key: 'name', label: '围栏名称', type: 'name-pick', gpKind: 'NAME', required: true, forbid: '"}',
        placeholder: '双击或点 ▼ 从围栏名称选单挑' },
    ],
    build: (v) => '{NAME=' + noteMarkerDirectiveQuote(v.name) + '}'
  },
  // ★ 2026-12-06：截图里点名要补的 {whereuse}——TERM/NAME/TEXT 三种全文位置清单，与主窗同参数口径。
  {
    id: 'whereuse', label: '📍 {whereuse} 位置清单', forbid: '"}', schemaKind: 'whereuse',
    syntax: '{whereuse TEXT="*关键字*" showCount=false showDirective=true folded=false}',
    fields: [
      { key: 'kind', label: '搜寻类型', type: 'select', def: 'TEXT',
        options: [['TERM', 'TERM 术语'], ['NAME', 'NAME 名称'], ['TEXT', 'TEXT 文字']] },
      { key: 'pattern', label: '查询词', type: 'name-pick', gpKind: 'WHEREUSE', required: true, forbid: '"}',
        placeholder: '*关键字*（可用前后 * 通配；NAME／TERM 可点 ▼ 选）' },
      ...noteMarkerSchemaBoolFields('whereuse'),
    ],
    build: (v) => noteMarkerDirectiveBuild('whereuse', String(v.kind || 'TEXT').toUpperCase(), v.pattern,
      noteMarkerSchemaBuildBools('whereuse', v))
  },
  noteMarkerListDirectiveDef('NAME', 'gp-list-name', '📜 {list NAME} 名称清单'),
  noteMarkerListDirectiveDef('TERM', 'gp-list-term', '📖 {list TERM} 术语清单'),
  noteMarkerListDirectiveDef('SCHEDULE', 'gp-list-schedule', '📅 {list SCHEDULE} 日程清单'),
  noteMarkerPmenuDirectiveDef('NAME', 'gp-pmenu-name', '🔽 {pmenu NAME} 名称选单'),
  noteMarkerPmenuDirectiveDef('TERM', 'gp-pmenu-term', '📖🔽 {pmenu TERM} 术语选单'),
  {
    id: 'locate', label: '📍 {locate} 跳转定位', forbid: '"}',
    syntax: '{locate STICKY="标题" DATE="YYYY-MM-DD" LINE=N}／{locate NAME="围栏名"}／{locate TERM="术语"}',
    fields: [
      { key: 'locateKind', label: '定位类型', type: 'select', def: 'STICKY',
        options: [['STICKY', 'STICKY 日程'], ['SCHEDULE', 'SCHEDULE 日程'],
          ['NAME', 'NAME 具名围栏'], ['TERM', 'TERM 围栏说明']] },
      { key: 'sticky', label: '便利贴标题', type: 'sticky-pick', required: true, forbid: '"}',
        placeholder: '目标便利贴标题（双击或点 ▼ 从选单挑）' },
      { key: 'date', label: '日期', type: 'text', required: true, forbid: '"}',
        def: () => noteMarkerInputDateTime(Date.now()).slice(0, 10), placeholder: 'YYYY-MM-DD' },
      { key: 'line', label: '行号', type: 'number', required: true, min: 1, def: '1' },
      { key: 'name', label: '围栏名称', type: 'name-pick', gpKind: 'NAME', required: true, forbid: '"}',
        placeholder: '围栏名称或术语（双击或点 ▼ 从选单挑）' },
    ],
    check: (v) => {
      const k = String(v.locateKind || '').toUpperCase();
      if (k === 'NAME' || k === 'TERM') return '';
      return /^\d{4}-\d{2}-\d{2}$/.test(String(v.date || '').trim()) ? '' : '日期格式必须是 YYYY-MM-DD';
    },
    build: (v) => {
      const k = String(v.locateKind || noteMarkerHeadWord || 'STICKY').toUpperCase();
      noteMarkerHeadWord = k;
      if (k === 'NAME' || k === 'TERM') {
        return '{locate ' + k + '=' + noteMarkerDirectiveQuote(String(v.name || '').trim()) + '}';
      }
      return '{locate ' + k + '=' + noteMarkerDirectiveQuote(v.sticky) + ' DATE=' +
        noteMarkerDirectiveQuote(String(v.date || '').trim()) + ' LINE=' + (parseInt(v.line, 10) || 1) + '}';
    }
  },
  {
    id: 'breakdown', label: '🌳 {BREAKDOWN} 术语关系树', forbid: '"}', schemaKind: 'breakdown',
    syntax: '{BREAKDOWN TERM="术语" showCount=false showDirective=true folded=false}',
    fields: [
      { key: 'term', label: '术语', type: 'name-pick', gpKind: 'TERM', required: true, forbid: '"}',
        placeholder: '要展开父链＋子链的术语（双击或点 ▼ 从清单挑）' },
      ...noteMarkerSchemaBoolFields('breakdown'),
    ],
    build: (v) => noteMarkerDirectiveBuild('BREAKDOWN', 'TERM', v.term,
      noteMarkerSchemaBuildBools('breakdown', v))
  },
  {
    id: 'enum', label: '🔀 {enum} 列举选单', forbid: '}', schemaKind: 'enum',
    syntax: '{enum TERM="术语",NAME="围栏名",STICKY="日程名" DATE="YYYY-MM-DD" LINE=1 layout=vertical action=show showDirective=true folded=false}',
    fields: [
      // 🆕 2026-12-09：选单式项目编辑器（类型＋名称下拉＋日期＋行号，可加入/删除）；
      //   真值仍写隐藏 #nmf_items，下面 check/build 口径完全不变。
      { key: 'items', label: '枚举项目', type: 'enum-items', required: true, rows: 5,
        placeholder: 'TERM=便利贴\nNAME=如何使用花刮号指令\nSTICKY=今日编程 DATE=2026-12-08 LINE=1\n（裸写等同 TERM；也认 [[术语]]）' },
      { key: 'layout', label: '排版', type: 'select', def: 'vertical',
        options: [['vertical', '直式菜单'], ['horizontal', '横式菜单'], ['menu', '滑动菜单']] },
      { key: 'action', label: '点选动作', type: 'select', def: 'show',
        options: [['show', '显示结果'], ['jump', '跳转定位']] },
      ...noteMarkerSchemaBoolFields('enum'),
    ],
    check: (v) => noteMarkerParseEnumItemsText(v.items).length ? '' : '至少要列一项 TERM= 或 NAME=',
    build: (v) => {
      const items = noteMarkerParseEnumItemsText(v.items);
      // 🆕 2026-12-09：日程项要连 DATE/LINE 一起组字，⛔不可只留头字＋名称。
      const head = items.map((it) => noteMarkerEnumItemLine(it)).join(',');
      return '{enum ' + head + ' layout=' + String(v.layout || 'vertical') + ' action=' +
        String(v.action || 'show') + noteMarkerSchemaBuildBools('enum', v) + '}';
    }
  },
  {
    id: 'menu', label: '🍱 {menu} 横式选单', forbid: '', schemaKind: 'menu',
    syntax: '{menu {插入}={include NAME="..." showDirective=true folded=false} “查找”={whereuse NAME="*花刮号*" showCount=false showDirective=true folded=false} }',
    fields: [
      // 🆕 2026-12-29：比照「属性调整框」的菜单项编辑器；真值仍写隐藏 #nmf_raw。
      { key: 'raw', label: '菜单项目（标签={内层指令}）', type: 'menu-items',
        required: true, preserveWhitespace: true, rows: 6,
        placeholder: '插入={include NAME="如何插入TERM详细说明的内容?" showLabel=true showDirective=true folded=false}\n查找={whereuse NAME="*花刮号*" showCount=false showDirective=true folded=false}\n清单={list NAME showCount=false showDirective=true folded=false}' },
      // 🆕 2026-12-29：与属性调整框同一份参数表（emoji/emojiOpen/caption 由通用栏提供）。
      ...noteMarkerSchemaBoolFields('menu'),
    ],
    check: (v) => String(v.raw || '').trim() ? '' : '至少要写一个菜单项目',
    build: (v) => '{menu ' + String(v.raw || '').trim().replace(/\s*\n\s*/g, ' ') +
      noteMarkerSchemaBuildBools('menu', v) + '}'
  },
  {
    id: 'codeblock', label: '🧑‍💻 Markdown 代码块', syntax: '```语言\\n代码内容\\n```',
    fields: [
      { key: 'code', label: '代码内容', type: 'textarea', required: true, preserveWhitespace: true, rows: 7,
        def: () => noteMarkerSelectedText(), placeholder: '输入或粘贴代码；会保留缩进与空行' },
      { key: 'language', label: '语言', type: 'select', def: '',
        options: [['', '不标注'], ['text', '纯文本'], ['js', 'JavaScript'], ['ts', 'TypeScript'], ['py', 'Python'],
          ['html', 'HTML'], ['css', 'CSS'], ['json', 'JSON'], ['bash', 'Bash'], ['sql', 'SQL'], ['md', 'Markdown']] },
    ],
    check: (v) => v.code.trim() ? '' : '代码内容不能为空',
    build: (v) => {
      const code = v.code.replace(/\r\n?/g, '\n');
      const runs = code.match(/`+/g) || [];
      const fenceLength = Math.max(3, ...runs.map((run) => run.length + 1));
      const fence = '`'.repeat(fenceLength);
      return fence + v.language + '\n' + code + (code.endsWith('\n') ? '' : '\n') + fence;
    }
  },
  {
    id: 'codespan', label: '⌨ 行内代码', syntax: '`代码`',
    fields: [
      { key: 'code', label: '代码', type: 'textarea', required: true, preserveWhitespace: true, rows: 2,
        def: () => noteMarkerSelectedText(), placeholder: '输入一行代码，或先选取编辑框里的文字' },
    ],
    check: (v) => !v.code.trim() ? '代码内容不能为空' : /[\r\n]/.test(v.code) ? '行内代码不能包含换行，请改用 Markdown 代码块' : '',
    build: (v) => {
      const code = v.code;
      const runs = code.match(/`+/g) || [];
      const fence = '`'.repeat(Math.max(1, ...runs.map((run) => run.length + 1)));
      const padding = /^`|`$/.test(code) || (/^ | $/.test(code) && /\S/.test(code)) ? ' ' : '';
      return fence + padding + code + padding + fence;
    }
  },
];
// ★ 2026-12-11：所有「会渲染结果框」的花刮号指令统一加 emoji 参数（折叠成 emoji 短代码）。
const NOTE_MARKER_EMOJI_IDS = ['gp-include', 'whereuse', 'gp-list-name', 'gp-list-term', 'gp-list-schedule',
  'gp-pmenu-name', 'gp-pmenu-term', 'breakdown', 'enum', 'menu'];
function noteMarkerEmojiCanon(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  return (typeof GpEmojiShort !== 'undefined' && GpEmojiShort.shortOf)
    ? GpEmojiShort.shortOf(s) : s.replace(/^:+|:+$/g, '');
}
function noteMarkerEmojiRead(raw) {
  const s = String(raw == null ? '' : raw);
  let depth = 0, quote = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) { if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'" || ch === '“' || ch === '‘') {
      quote = (ch === '“') ? '”' : (ch === '‘') ? '’' : ch; continue;
    }
    if (ch === '{') { depth++; continue; }
    if (ch === '}') { depth = Math.max(0, depth - 1); continue; }
    if (depth !== 1 || !/^emoji\s*=/i.test(s.slice(i))) continue;
    const m = s.slice(i).match(/^emoji\s*=\s*(?:"([^"]*)"|'([^']*)'|“([^”]*)”|‘([^’]*)’|([^\s}]+))/i);
    if (!m) continue;
    const v = [m[1], m[2], m[3], m[4], m[5]].find((x) => x != null);
    return noteMarkerEmojiCanon(v);
  }
  return '';
}
function noteMarkerEmojiOpenRead(raw) {
  const s = String(raw == null ? '' : raw);
  let depth = 0, quote = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) { if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'" || ch === '“' || ch === '‘') {
      quote = (ch === '“') ? '”' : (ch === '‘') ? '’' : ch; continue;
    }
    if (ch === '{') { depth++; continue; }
    if (ch === '}') { depth = Math.max(0, depth - 1); continue; }
    if (depth !== 1) continue;
    const m = s.slice(i).match(/^emojiOpen\s*=\s*(?:"([^"]*)"|'([^']*)'|“([^”]*)”|‘([^’]*)’|([^\s}]+))/i);
    if (!m) continue;
    const v = [m[1], m[2], m[3], m[4], m[5]].find((x) => x != null);
    return String(v == null ? '' : v).trim().toLowerCase() === 'true';
  }
  return false;
}
NOTE_MARKER_DEFS.forEach((def) => {
  if (NOTE_MARKER_EMOJI_IDS.indexOf(def.id) < 0) return;
  def.fields.push({ key: 'emoji', label: '折叠成 emoji（短代码）', type: 'emoji',
    placeholder: '如 :herb:；留空＝正常显示' });
  def.fields.push(noteMarkerDirectiveBoolField('emojiOpen', '重启后展开', 'false'));
  const baseBuild = def.build;
  def.build = (v) => {
    const built = String(baseBuild(v) || '');
    const short = noteMarkerEmojiCanon(v.emoji);
    if (!short || built.charAt(0) !== '{') return built;
    const open = String(v.emojiOpen) === 'true';
    return built.replace(/\}\s*$/, ' emoji=' + short + (open ? ' emojiOpen=true' : '') + ' }');
  };
});
// 2026-12-11：所有花刮号指令通用 Caption（显示在结果框标题旁／跳转型胶囊后）。
NOTE_MARKER_DEFS.forEach((def) => {
  def.fields.push({ key: 'caption', label: 'Caption（标题旁说明）', type: 'text',
    placeholder: '例如：我的列表清单之007；可留空' });
  const baseWithEmoji = def.build;
  def.build = (v) => {
    const built = String(baseWithEmoji(v) || '');
    if (!built || built.charAt(0) !== '{') return built;
    if (typeof GpCaption === 'undefined' || !GpCaption.append) return built;
    return GpCaption.append(built, v.caption);
  };
});
const noteMarkerDetectFromSelectionBase = noteMarkerDetectFromSelection;
noteMarkerDetectFromSelection = function (raw) {
  const hit = noteMarkerDetectFromSelectionBase(raw);
  if (!hit || !hit.def) return hit;
  // ★ 2026-12-20：与 marker-quick-insert-main.js 的 tlMkDetectFromSelection 同口径。
  //   emoji 与 Caption 是两条独立通道；旧版拿「有 emoji 字段」当总开关，
  //   导致便利贴里的 {macro}（不在 emoji 白名单）读不到原文 Caption。
  const hasEmoji = hit.def.fields.some((f) => f.key === 'emoji');
  const hasCaption = hit.def.fields.some((f) => f.key === 'caption');
  if (!hasEmoji && !hasCaption) return hit;
  if (hasEmoji) {
    const short = noteMarkerEmojiRead(raw);
    if (short) {
      hit.preset = hit.preset || {};
      hit.preset.emoji = short;
      hit.preset.emojiOpen = noteMarkerEmojiOpenRead(raw) ? 'true' : 'false';
    }
  }
  if (hasCaption && typeof GpCaption !== 'undefined' && GpCaption.read) {
    const cap = GpCaption.read(raw);
    if (cap) { hit.preset = hit.preset || {}; hit.preset.caption = cap; }
  }
  return hit;
};
const NOTE_MARKER_TAP_GAP = 400;      // 相邻两下 Shift 的最大间隔（ms）；超过就重新数
const NOTE_MARKER_TAP_COUNT = 3;
const NOTE_MARKER_FOURTH_WAIT = 250; // ★ 满 3 下后等第 4 下的窗口；第 4 下 Shift＝主进程全屏截屏（main-modules/shift-capture.js）
let noteMarkerTaps = [];
// ★ 主进程全局「4 下 Shift 截屏」是否已启用。未启用（未装依赖/未授权）＝维持原口径「三下即弹」，零行为变化。
let noteMarkerQuadArmed = false;
let noteMarkerPendingTimer = null;
let noteMarkerPendingCb = null;
let noteMarkerDef = null;
// 🆕 2026-12-10：{menu} 属性编辑器借本表单改「菜单项指令」——有值时确认走回填回调，不插入光标。
let noteMarkerDoneCb = null;
// ★ 2026-12-06：快捷插字浮层可从两处叫出——小圆点弹窗 #addCheckInput、左下钮进入的全文编辑 #editArea。
//   host 决定选区读取与插入目标；⛔不能写死 #addCheckInput，否则全文编辑会把标示插进看不见的弹窗。
let noteMarkerHostEl = null;
// 无选区时从当前行列出的候选：点选后再开对应表单；⛔与 NOTE_MARKER_DEFS 清单混在一起会失去预填值。
let noteMarkerLineHitsCache = [];
let noteMarkerReplaceTarget = null;
function noteMarkerInput() { return noteMarkerHostEl || document.getElementById('addCheckInput'); }

function noteMarkerResetTaps() { noteMarkerTaps = []; }
function noteMarkerClearPending() {
  if (noteMarkerPendingTimer) { clearTimeout(noteMarkerPendingTimer); noteMarkerPendingTimer = null; }
  noteMarkerPendingCb = null;
}
// 只数 keydown（keyup 不算），长按产生的自动重复也不数 —— 否则按住 Shift 就直接弹菜单。
// ★ 2026-12-18：返回 'three' | 'four' | null（与主窗 tlMkTap 同口径）。
//   · 未启用四下截屏 → 与旧版完全一致：满 3 下即成立并清空。
//   · 已启用 → 满 3 下时保留 taps 等第 4 下；第 4 下到达即清空并返回 'four'（由主进程截屏，本端不开菜单）。
function noteMarkerTap(now) {
  if (noteMarkerTaps.length && now - noteMarkerTaps[noteMarkerTaps.length - 1] > NOTE_MARKER_TAP_GAP) noteMarkerTaps = [];
  noteMarkerTaps.push(now);
  if (!noteMarkerQuadArmed) {
    if (noteMarkerTaps.length < NOTE_MARKER_TAP_COUNT) return null;
    noteMarkerTaps = [];
    return 'three';
  }
  if (noteMarkerTaps.length === NOTE_MARKER_TAP_COUNT) return 'three';
  if (noteMarkerTaps.length > NOTE_MARKER_TAP_COUNT) { noteMarkerTaps = []; return 'four'; }
  return null;
}
// 满 3 下后挂起等第 4 下：窗口内没等到才开菜单（延后 NOTE_MARKER_FOURTH_WAIT）。
function noteMarkerArmPending(cb) {
  noteMarkerClearPending();
  noteMarkerPendingCb = cb;
  noteMarkerPendingTimer = setTimeout(() => {
    const f = noteMarkerPendingCb;
    noteMarkerClearPending();
    noteMarkerTaps = [];
    if (f) f();
  }, NOTE_MARKER_FOURTH_WAIT);
}
// 等第 4 下期间夹了别的键 → 3 下早已成立，立刻开菜单（不吞掉既有功能）。返回是否真的 flush 了。
function noteMarkerFlushPending() {
  if (!noteMarkerPendingTimer) return false;
  const f = noteMarkerPendingCb;
  noteMarkerClearPending();
  noteMarkerTaps = [];
  if (f) f();
  return true;
}
function noteMarkerOv() { return document.getElementById('noteMarkerOv'); }
function noteMarkerIsOpen() { const ov = noteMarkerOv(); return !!(ov && ov.classList.contains('show')); }
function noteMarkerSelectedText() {
  const inp = noteMarkerInput();
  if (!inp || typeof inp.selectionStart !== 'number' || typeof inp.selectionEnd !== 'number') return '';
  return inp.value.slice(inp.selectionStart, inp.selectionEnd);
}
function noteMarkerRememberReplaceTarget(input, start, end, original) {
  noteMarkerReplaceTarget = input && Number.isInteger(start) && Number.isInteger(end)
    ? { input, start, end, original } : null;
}
function noteMarkerPad2(n) { return String(n).padStart(2, '0'); }
// datetime-local 的 value 口径＝本机时间 YYYY-MM-DDTHH:mm（不含秒）；生成 [[alert:]] 时转为空格并移除时间冒号。
function noteMarkerInputDateTime(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + noteMarkerPad2(d.getMonth() + 1) + '-' + noteMarkerPad2(d.getDate()) +
    'T' + noteMarkerPad2(d.getHours()) + ':' + noteMarkerPad2(d.getMinutes());
}
function noteMarkerClose(refocus) {
  // 🆕 2026-12-30：{menu} 内层指令子窗体按取消/Esc → 回到外层 {menu} 表单（⛔不整个关闭）。
  //   确认插入走 noteMarkerDoneCb 分支的 noteMarkerClose(false)：清钩子后由回调恢复外层表单。
  if (noteMarkerSubReturn && refocus !== false) {
    const back = noteMarkerSubReturn;
    noteMarkerSubReturn = null;
    const ov = noteMarkerOv();
    if (ov) ov.classList.add('show');
    back();
    return;
  }
  noteMarkerSubReturn = null;
  const ov = noteMarkerOv();
  if (ov) ov.classList.remove('show');
  noteMarkerDef = null;
  noteMarkerDoneCb = null;
  noteMarkerClearPending();   // ★ 关浮层时一并取消还在等的「第 4 下」，避免关闭后又被 timer 弹开
  noteMarkerResetTaps();
  noteMarkerEnumSyncers.length = 0;
  if (refocus) { const inp = noteMarkerInput(); if (inp) inp.focus(); }
  noteMarkerHostEl = null;
  noteMarkerLineHitsCache = [];
  noteMarkerReplaceTarget = null;
}
function noteMarkerFieldInput(f) {
  const el = document.createElement(f.type === 'textarea' ? 'textarea' : 'input');
  if (f.type !== 'textarea') el.type = f.type === 'datetime' ? 'datetime-local' : (f.type === 'number' ? 'number' : 'text');
  el.id = 'nmf_' + f.key;
  el.spellcheck = false;
  el.autocomplete = 'off';
  if (f.type === 'number') { el.min = String(f.min == null ? 1 : f.min); el.step = '1'; el.inputMode = 'numeric'; }
  if (f.type === 'textarea') el.rows = f.rows || 4;
  if (f.placeholder) el.placeholder = f.placeholder;
  el.value = typeof f.def === 'function' ? f.def() : (f.def == null ? '' : String(f.def));
  return el;
}
function noteMarkerEmojiControl(f) {
  const wrap = document.createElement('span');
  wrap.className = 'gp-emoji-control';
  const input = noteMarkerFieldInput(f);
  const pick = document.createElement('button');
  pick.type = 'button';
  pick.className = 'gp-emoji-pick';
  pick.setAttribute('data-gp-emoji-pick', '');
  pick.title = '挑选 emoji';
  pick.textContent = '选 emoji';
  wrap.appendChild(input);
  wrap.appendChild(pick);
  return wrap;
}
function noteMarkerFieldSelect(f, key, options, def) {
  const el = document.createElement('select');
  el.id = 'nmf_' + key;
  options.forEach(([value, text]) => {
    const o = document.createElement('option');
    o.value = value; o.textContent = text;
    el.appendChild(o);
  });
  el.value = def;
  return el;
}
function noteMarkerBoolFieldState(el) {
  return el && el.checked ? 'true' : 'false';
}
function noteMarkerBoolField(f) {
  const label = document.createElement('label');
  label.className = 'gp-temp-toggle nm-bool-toggle';
  label.title = '勾选＝true，取消勾选＝false';
  const el = document.createElement('input');
  el.type = 'checkbox';
  el.id = 'nmf_' + f.key;
  el.dataset.bool = '1';
  const v = typeof f.def === 'function' ? f.def() : (f.def == null ? 'false' : String(f.def));
  el.checked = v === 'true';                   // 只有 true/false 两态，无半选
  const state = document.createElement('span');
  state.className = 'nm-bool-state';
  const sync = () => { state.textContent = noteMarkerBoolFieldState(el); };
  el.addEventListener('change', sync);        // 原生 checkbox：浏览器自己 toggle，这里只同步旁注
  sync();
  label.appendChild(el);
  label.appendChild(state);
  return label;
}
// bool 参数归一：空值一律回落到该字段 def，与「指令省略该参数」的渲染语义一致。
function noteMarkerBoolValue(def, key, raw) {
  const f = (def && def.fields || []).find((x) => x.key === key);
  const dv = f ? (typeof f.def === 'function' ? f.def() : String(f.def == null ? 'false' : f.def)) : 'false';
  const s = raw == null ? '' : String(raw);
  if (!s) return dv;
  return (s === 'true' || s === 'on' || s === '1') ? 'true' : 'false';
}
function noteMarkerAlertScheduleField(f, ctl) {
  const box = document.createElement('div');
  box.className = 'nm-schedule';
  const mode = noteMarkerFieldSelect(f, f.key + 'Mode', [
    ['fixed', '固定日期'],
    ['everyday', '每天（everyday）'],
    ['weekdays', '周一至周五（w1 - w5）'],
    ['selected-days', '自选星期（可多选）'],
    ['anniversary', '每年周年日（anniversary）']
  ], f.defMode);
  mode.classList.add('nm-wide');
  mode.setAttribute('aria-label', '日期或循环规则');
  box.appendChild(mode);

  const values = document.createElement('div');
  values.className = 'nm-schedule-values';
  const dateWrap = document.createElement('span');
  dateWrap.className = 'nm-schedule-date';
  const date = document.createElement('input');
  date.type = 'date';
  date.id = 'nmf_' + f.key + 'Date';
  date.value = typeof f.defDate === 'function' ? f.defDate() : (f.defDate || '');
  date.setAttribute('aria-label', '提醒日期或周年日期');
  dateWrap.appendChild(date);
  const time = document.createElement('input');
  time.type = 'time';
  time.id = 'nmf_' + f.key + 'Time';
  time.value = typeof f.defTime === 'function' ? f.defTime() : (f.defTime || '');
  time.setAttribute('aria-label', '提醒时间');
  values.appendChild(dateWrap);
  values.appendChild(time);
  box.appendChild(values);
  const days = document.createElement('div');
  days.className = 'nm-schedule-days';
  '一二三四五六日'.split('').forEach((name, index) => {
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = 'nmf_' + f.key + 'Day' + (index + 1);
    checkbox.value = 'w' + (index + 1);
    checkbox.setAttribute('aria-label', '周' + name);
    label.appendChild(checkbox);
    label.appendChild(document.createTextNode('周' + name));
    days.appendChild(label);
  });
  box.appendChild(days);
  ctl.appendChild(box);
  noteMarkerSyncAlertSchedule();
}
function noteMarkerSyncAlertSchedule() {
  const mode = document.getElementById('nmf_scheduleMode');
  const date = document.getElementById('nmf_scheduleDate');
  if (!mode || !date) return;
  const dateWrap = date.parentElement;
  if (dateWrap) dateWrap.hidden = ['everyday', 'weekdays', 'selected-days'].includes(mode.value);
  const days = mode.parentElement && mode.parentElement.querySelector('.nm-schedule-days');
  if (days) days.hidden = mode.value !== 'selected-days';
}
// 🆕 2026-12-27：与 marker-quick-insert-main.js::tlMkApplyLocateKind 同口径。
function noteMarkerApplyLocateKind(form, def, nameChoices, preset) {
  if (!form || !def || def.id !== 'locate') return;
  const sel = form.querySelector('#nmf_locateKind');
  if (!sel) return;
  const kind = String(sel.value || noteMarkerHeadWord || 'STICKY').toUpperCase();
  noteMarkerHeadWord = kind;
  const isName = kind === 'NAME' || kind === 'TERM';
  ['sticky', 'date', 'line'].forEach((key) => {
    const row = form.querySelector('[data-nm-field="' + key + '"]');
    if (row) row.hidden = isName;
  });
  const nameRow = form.querySelector('[data-nm-field="name"]');
  if (nameRow) {
    nameRow.hidden = !isName;
    if (isName) {
      const label = nameRow.querySelector('.nm-label');
      if (label) label.textContent = kind === 'TERM' ? '术语（围栏说明）' : '围栏名称';
      const ctl = nameRow.querySelector('.nm-ctl');
      if (ctl) {
        ctl.textContent = '';
        const choices = kind === 'TERM'
          ? ((nameChoices && nameChoices.LOCATE_TERM) || [])
          : ((nameChoices && nameChoices.NAME) || []);
        ctl.appendChild(noteMarkerNamePickControl({ key: 'name', label: label ? label.textContent : '名称',
          required: true, forbid: '"}' }, choices));
        const nmVal = preset && preset.name ? String(preset.name) : '';
        if (nmVal) {
          const input = document.getElementById('nmf_name');
          if (input) input.value = nmVal;
        }
      }
    }
  }
}
function noteMarkerApplyPreset(def, preset) {
  if (!preset) return;
  Object.keys(preset).forEach((key) => {
    if (preset[key] == null) return;
    const el = document.getElementById('nmf_' + key);
    if (!el) return;
    if (el.dataset && el.dataset.bool === '1') {
      el.checked = noteMarkerBoolValue(def, key, preset[key]) === 'true';
      const state = el.parentElement && el.parentElement.querySelector('.nm-bool-state');
      if (state) state.textContent = noteMarkerBoolFieldState(el);
      return;
    }
    el.value = String(preset[key]);
  });
  // alert-schedule 没有 #nmf_<key> 本体：把「YYYY-MM-DD HHmm / everyday HHmm / …」摊回Mode/Date/Time/Day 子栏。
  def.fields.forEach((f) => {
    if (f.type !== 'alert-schedule') return;
    const p = noteMarkerParseAlertSchedule(preset[f.key]);
    if (!p) return;
    const modeEl = document.getElementById('nmf_' + f.key + 'Mode');
    const dateEl = document.getElementById('nmf_' + f.key + 'Date');
    const timeEl = document.getElementById('nmf_' + f.key + 'Time');
    if (modeEl) modeEl.value = p.mode;
    if (dateEl) dateEl.value = p.date;
    if (timeEl) timeEl.value = p.time;
    for (let i = 1; i <= 7; i++) {
      const cb = document.getElementById('nmf_' + f.key + 'Day' + i);
      if (cb) cb.checked = p.days.indexOf(i) >= 0;
    }
    noteMarkerSyncAlertSchedule();
  });
  const nameField = def.fields.find((f) => f.type === 'gp-name');
  if (nameField) {
    const val = preset[nameField.key];
    if (val != null && String(val)) {
      const sel = document.getElementById('nmf_' + nameField.key);
      const custom = document.getElementById('nmf_' + nameField.key + 'Custom');
      if (sel && custom) {
        const exists = Array.prototype.some.call(sel.options || [], (o) => o.value === String(val));
        if (exists) {
          sel.value = String(val); sel.hidden = false; custom.hidden = true;
        } else {
          sel.value = '__custom__'; sel.hidden = true; custom.hidden = false; custom.value = String(val);
        }
      }
    }
  }
}
async function noteMarkerShowForm(def, preset, reference, onDone) {
  noteMarkerDef = def;
  noteMarkerDoneCb = (typeof onDone === 'function') ? onDone : null;
  // 🆕 2026-12-09：原文头字（SCHEDULE/STICKY）只在「选区反查」时带入；菜单直接开表单一律回默认写法。
  noteMarkerHeadWord = (preset && preset.headWord) ? String(preset.headWord).toUpperCase() : '';
  const list = document.getElementById('noteMarkerList');
  const form = document.getElementById('noteMarkerForm');
  const title = document.getElementById('noteMarkerTitle');
  const back = document.getElementById('noteMarkerBackButton');
  const ins = document.getElementById('noteMarkerInsert');
  if (!list || !form || !title || !back || !ins) return;
  const nameChoices = def.fields.some((f) => f.type === 'gp-name' || f.type === 'name-pick' || f.type === 'macro-pick' || f.type === 'enum-items')
    ? await noteMarkerLoadGpNameChoices() : null;
  noteMarkerEnumSyncers.length = 0;   // 🆕 2026-12-09：每次开表单重建清单重绘器，⛔不可跨表单累积。
  title.textContent = def.label + ' — 填写内容';
  list.hidden = true;
  list.textContent = '';
  form.hidden = false;
  form.textContent = '';
  def.fields.forEach((f) => {
    const row = document.createElement('div');
    row.className = 'nm-row';
    // 🆕 2026-12-09：enum／menu 项目编辑器要整行宽度——label 移到项目上方，⛔不要占左边 74px 栏把名称挤掉。
    if (f.type === 'enum-items' || f.type === 'menu-items') row.classList.add('nm-row-stack');
    row.setAttribute('data-nm-field', f.key);
    const label = document.createElement('span');
    label.className = 'nm-label';
    label.textContent = f.label;
    row.appendChild(label);
    const ctl = document.createElement('span');
    ctl.className = 'nm-ctl';
    if (f.type === 'interval') {
      const num = noteMarkerFieldInput({ ...f, type: 'number', key: f.numKey, def: f.defNum });
      num.classList.add('nm-num');
      ctl.appendChild(num);
      ctl.appendChild(noteMarkerFieldSelect(f, f.unitKey, f.options, f.defUnit));
    } else if (f.type === 'select') {
      ctl.appendChild(noteMarkerFieldSelect(f, f.key, f.options, f.def));
    } else if (f.type === 'bool') {
      ctl.appendChild(noteMarkerBoolField(f));
    } else if (f.type === 'alert-schedule') {
      noteMarkerAlertScheduleField(f, ctl);
    } else if (f.type === 'gp-name') {
      const kindSel = form.querySelector('#nmf_kind');
      const initialKind = preset && preset.kind ? String(preset.kind) : (f.gpKind || (kindSel ? kindSel.value : 'NAME'));
      ctl.appendChild(noteMarkerGpNameControl(f, initialKind, nameChoices));
    } else if (f.type === 'name-pick') {
      ctl.appendChild(noteMarkerNamePickControl(f, nameChoices));
    } else if (f.type === 'macro-pick') {
      ctl.appendChild(noteMarkerNamePickControl(f, (nameChoices && nameChoices.MACRO) || []));
    } else if (f.type === 'sticky-pick') {
      ctl.appendChild(noteMarkerStickyTitleControl(f));
    } else if (f.type === 'emoji') {
      ctl.appendChild(noteMarkerEmojiControl(f));
    } else if (f.type === 'enum-items') {
      ctl.appendChild(noteMarkerEnumItemsControl(f, nameChoices));
    } else if (f.type === 'menu-items') {
      ctl.appendChild(noteMarkerMenuItemsControl(f, nameChoices));
    } else {
      const el = noteMarkerFieldInput(f);
      el.classList.add(f.type === 'number' ? 'nm-num' : 'nm-wide');
      ctl.appendChild(el);
    }
    row.appendChild(ctl);
    form.appendChild(row);
  });
  // 「来源」切换时重建名称栏：NAME/TERM → 各自下拉选单，picture → 路径文字栏。
  if (nameChoices) {
    const kindSel = form.querySelector('#nmf_kind');
    const nameField = def.fields.find((f) => f.type === 'gp-name');
    if (kindSel && nameField) {
      kindSel.addEventListener('change', () => {
        const ctl = form.querySelector('[data-nm-field="' + nameField.key + '"] .nm-ctl');
        if (!ctl) return;
        ctl.textContent = '';
        ctl.appendChild(noteMarkerGpNameControl(nameField, kindSel.value, nameChoices));
        noteMarkerUpdatePreview();
      });
    }
  }
  noteMarkerSyncAlertSchedule();
  noteMarkerApplyPreset(def, preset);
  // 🆕 2026-12-27：locate 表单「定位类型」下拉联动显隐三栏 / 名称栏。
  const locateKindSel = form.querySelector('#nmf_locateKind');
  if (locateKindSel) {
    locateKindSel.addEventListener('change', () => {
      noteMarkerApplyLocateKind(form, def, nameChoices, null);
      noteMarkerUpdatePreview();
    });
  }
  noteMarkerApplyLocateKind(form, def, nameChoices, preset);
  // 🆕 2026-12-09：预设（选区反查的 itemsText）写进隐藏 #nmf_items 之后要重画项目清单。
  noteMarkerEnumSyncers.forEach((fn) => { try { fn(); } catch (_) { /* 清单重绘失败不影响表单取值 */ } });
  // ★ 已有属性值只显示在栏位下方当参照（⛔不写 value，否则插入时会一起落盘）。
  if (reference && typeof reference === 'object') {
    Object.keys(reference).forEach((key) => {
      const row = form.querySelector('[data-nm-field="' + key + '"]');
      if (!row) return;
      const cur = document.getElementById('nmf_' + key);
      const curVal = cur ? String(cur.value == null ? '' : cur.value).trim() : '';
      const raw = reference[key];
      const vals = (Array.isArray(raw) ? raw : [raw]).map((v) => String(v == null ? '' : v).trim()).filter(Boolean);
      vals.forEach((val) => {
        if (curVal === val) return;  // 选区已填同值就不重复提示
        const hint = document.createElement('div');
        hint.className = 'nm-ref';
        hint.textContent = '原有：' + val;
        hint.title = val;
        row.appendChild(hint);
      });
    });
  }
  back.hidden = false;
  ins.hidden = false;
  noteMarkerUpdatePreview();
  // ★ 2026-12-09：⛔不可用 'textarea' 选到 enum 的隐藏 #nmf_items（focus 无效、用户看不到焦点在哪）。
  const first = form.querySelector('textarea:not([hidden]), input:not([hidden]), select:not([hidden])');
  if (first) first.focus();
}
function noteMarkerShowList() {
  noteMarkerDef = null;
  // ★ 不清 noteMarkerDoneCb：{menu} 子窗体编辑时按「← 重选标示」换类型后仍须回填菜单项；
  //   只有取消/插入完成（noteMarkerClose）才清回调。
  noteMarkerLineHitsCache = [];
  noteMarkerReplaceTarget = null;
  const list = document.getElementById('noteMarkerList');
  const form = document.getElementById('noteMarkerForm');
  const preview = document.getElementById('noteMarkerPreview');
  const title = document.getElementById('noteMarkerTitle');
  const back = document.getElementById('noteMarkerBackButton');
  const ins = document.getElementById('noteMarkerInsert');
  if (!list || !form) return;
  if (title) title.textContent = '⌨ 插入标示／Markdown';
  form.hidden = true;
  form.textContent = '';
  if (preview) preview.hidden = true;
  if (back) back.hidden = true;
  if (ins) ins.hidden = true;
  list.hidden = false;
  list.textContent = '';
  NOTE_MARKER_DEFS.forEach((d) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'nm-item';
    b.setAttribute('data-marker', d.id);
    const name = document.createElement('span');
    name.className = 'nm-name';
    name.textContent = d.label;
    const syntax = document.createElement('span');
    syntax.className = 'nm-syntax';
    syntax.textContent = d.syntax;
    b.appendChild(name);
    b.appendChild(syntax);
    list.appendChild(b);
  });
  if (noteBlockEditTarget) {
    const table = document.createElement('button');
    table.type = 'button';
    table.className = 'nm-item';
    table.setAttribute('data-action', 'table');
    const name = document.createElement('span');
    name.className = 'nm-name';
    name.textContent = '▦ 加入 MD 表格';
    const syntax = document.createElement('span');
    syntax.className = 'nm-syntax';
    syntax.textContent = '在编辑框游标处插入表格';
    table.appendChild(name);
    table.appendChild(syntax);
    list.appendChild(table);
  }
}
function noteMarkerReadValues(def) {
  const values = {};
  const errors = [];
  const read = (key, trim) => {
    const el = document.getElementById('nmf_' + key);
    const value = el ? String(el.value == null ? '' : el.value) : '';
    return trim === false ? value : value.trim();
  };
  const formEl = document.getElementById('noteMarkerForm');
  def.fields.forEach((f) => {
    // 🆕 2026-12-27：隐藏的栏位不校验、不读值（locate 定位类型切换）。
    const rowEl = formEl && formEl.querySelector('[data-nm-field="' + f.key + '"]');
    if (rowEl && rowEl.hidden) return;
    if (f.type === 'bool') {
      const el = document.getElementById('nmf_' + f.key);
      values[f.key] = el && el.checked ? 'true' : 'false';
      return;
    }
    if (f.type === 'interval') {
      const n = read(f.numKey), unit = read(f.unitKey);
      if (f.required && !n) errors.push('「' + f.label + '」要填数字');
      else if (!/^[1-9]\d*$/.test(n)) errors.push('「' + f.label + '」必须是 1 以上的整数（格式只接受 1m／2h／3d 这种）');
      values[f.numKey] = n; values[f.unitKey] = unit;
      return;
    }
    if (f.type === 'gp-name') {
      const sel = document.getElementById('nmf_' + f.key);
      const v = sel && sel.value === '__custom__' ? read(f.key + 'Custom') : read(f.key);
      if (f.required && !v) errors.push('「' + f.label + '」不能为空');
      values[f.key] = v;
      return;
    }
    if (f.type === 'alert-schedule') {
      const mode = read(f.key + 'Mode');
      const date = read(f.key + 'Date');
      const time = read(f.key + 'Time');
      const selectedDays = [];
      for (let day = 1; day <= 7; day++) {
        const checkbox = document.getElementById('nmf_' + f.key + 'Day' + day);
        if (checkbox && checkbox.checked) selectedDays.push('w' + day);
      }
      if (f.required && !time) errors.push('「' + f.label + '」请填写提醒时间');
      if (f.required && ['fixed', 'anniversary'].includes(mode) && !date) {
        errors.push('「' + f.label + '」请填写日期');
      }
      if (f.required && mode === 'selected-days' && !selectedDays.length) {
        errors.push('「' + f.label + '」请至少选择一个星期');
      }
      const hhmm = time.replace(':', '');
      values[f.key] = mode === 'everyday' ? 'everyday ' + hhmm
        : (mode === 'weekdays' ? 'w1 - w5 ' + hhmm
          : (mode === 'selected-days' ? selectedDays.join(',') + ' ' + hhmm
            : (mode === 'anniversary' ? 'anniversary ' + date + ' ' + hhmm : date + ' ' + hhmm)));
      return;
    }
    const v = read(f.key, !f.preserveWhitespace);
    if (f.required && !v.trim()) errors.push('「' + f.label + '」不能为空');
    if (f.type === 'datetime' && v && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) errors.push('「' + f.label + '」时间没选完整');
    values[f.key] = v;
  });
  // 标记字段中的禁字（尤其 ]）会截断标记或错拆栏位；正文栏位可单独不设禁字
  Object.keys(values).forEach((k) => {
    const f = def.fields.find((x) => x.key === k || x.numKey === k || x.unitKey === k);
    if (!f || f.type === 'select' || f.type === 'bool' || f.type === 'interval' || f.type === 'number' || f.type === 'datetime') return;
    const ban = (def.forbid || '') + (f.forbid || '');
    const hit = String(values[k]).split('').find((ch) => ban.indexOf(ch) >= 0);
    if (hit) errors.push('「' + f.label + '」不能含「' + hit + '」，' +
      (ban.indexOf(']') >= 0 && hit === ']' ? '会被截断成坏掉的标示' : '会被当成栏位分隔，后面的内容整体错位'));
  });
  if (def.check) {
    const msg = def.check(values);
    if (msg) errors.push(msg);
  }
  return { ok: !errors.length, errors, values };
}
function noteMarkerUpdatePreview() {
  const box = document.getElementById('noteMarkerPreview');
  const ins = document.getElementById('noteMarkerInsert');
  if (!box || !noteMarkerDef) return;
  box.hidden = false;
  const r = noteMarkerReadValues(noteMarkerDef);
  if (r.ok) {
    box.classList.remove('is-error');
    // 🆕 2027-01-01：花刮号指令预览按嵌套缩进显示（vsr 的 gpGpPrettyDirective，纯显示层；
    //   非花刮号指令原样返回、「插入」仍用 noteMarkerDef.build 的原文单行，⛔不改插入内容）
    const raw = noteMarkerDef.build(r.values);
    const prettyFn = (typeof window !== 'undefined' && typeof window.gpGpPrettyDirective === 'function') ? window.gpGpPrettyDirective : noteMarkerPrettyDirectiveLocal;
    const pretty = (typeof prettyFn === 'function') ? prettyFn(raw) : raw;
    // 🆕 2027-01-01：预览框改抽屉同款壳后 bar 已有「将插入」标签，⛔正文再写前缀（会重复两次）
    box.textContent = (pretty || raw);
  } else {
    box.classList.add('is-error');
    box.textContent = r.errors[0];
  }
  if (ins) ins.disabled = !r.ok;
}
function noteMarkerInsertAtCursor(text, block, target) {
  const inp = target ? target.input : noteMarkerInput();
  if (!inp) return false;
  const source = String(inp.value == null ? '' : inp.value);
  const s = target ? target.start : (typeof inp.selectionStart === 'number' ? inp.selectionStart : source.length);
  const e = target ? target.end : (typeof inp.selectionEnd === 'number' ? inp.selectionEnd : s);
  if (target && (inp !== noteMarkerInput() || source.slice(s, e) !== target.original)) return 'stale';
  const before = source.slice(0, s), after = source.slice(e);
  const leading = block && before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
  const trailing = block && after && !after.startsWith('\n\n') ? (after.startsWith('\n') ? '\n' : '\n\n') : '';
  const insertion = leading + text + trailing;
  inp.value = before + insertion + after;
  const caret = s + insertion.length - trailing.length;
  try { inp.setSelectionRange(caret, caret); } catch (_) { /* 焦点在别处时 setSelectionRange 可能抛错，内容已写进，不影响 */ }
  return true;
}
function noteMarkerStartTableInsertion() {
  const inp = document.getElementById('addCheckInput');
  const grid = noteTableGridInstance();
  const ov = document.getElementById('addCheckOv');
  if (!noteBlockEditTarget || !inp || !grid || !ov) {
    showStickyRefreshFeedback('无法在当前编辑模式中插入表格', true);
    return;
  }
  const title = ov.querySelector('.ac-title');
  const hint = ov.querySelector('.ac-hint');
  const save = document.getElementById('saveCheckButton');
  const start = typeof inp.selectionStart === 'number' ? inp.selectionStart : inp.value.length;
  const end = typeof inp.selectionEnd === 'number' ? inp.selectionEnd : start;
  noteMarkerTableInsertion = {
    source: inp.value,
    start,
    end,
    title: title ? title.textContent : '',
    hint: hint ? hint.textContent : '',
    saveLabel: save ? save.textContent : '保存'
  };
  noteMarkerClose(false);
  noteExitTableMode();
  grid.bind();
  inp.value = '';
  grid.enterBlank(parseInt(document.getElementById('noteTableRows').value, 10),
    parseInt(document.getElementById('noteTableCols').value, 10));
  if (title) title.textContent = '插入 MD 表格';
  if (hint) hint.textContent = '在格子里填写表格；按「插入表格」后会放到原文游标处，再按 ⌘S 保存区块';
  if (save) save.textContent = '插入表格';
  grid.focusFirstCell();
}
function noteMarkerFinishTableInsertion() {
  const state = noteMarkerTableInsertion;
  const inp = document.getElementById('addCheckInput');
  if (!state || !inp) return false;
  const table = inp.value.trim();
  const parsed = window.MdTableGrid && window.MdTableGrid.parseMd(table);
  if (!parsed) {
    showStickyRefreshFeedback('表格内容不完整（需要表头行＋分隔行）', true);
    return false;
  }
  if (![parsed.header].concat(parsed.rows).some((row) => row.some((cell) => String(cell).trim()))) {
    showStickyRefreshFeedback('请先在格子里填内容', true);
    return false;
  }
  const before = state.source.slice(0, state.start);
  const after = state.source.slice(state.end);
  const leading = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
  const trailing = after && !after.startsWith('\n\n') ? (after.startsWith('\n') ? '\n' : '\n\n') : '';
  const insertion = leading + table + trailing;
  noteMarkerTableInsertion = null;
  noteExitTableMode();
  inp.value = before + insertion + after;
  const caret = before.length + leading.length + table.length;
  try { inp.setSelectionRange(caret, caret); } catch (_) { /* textarea may not be focused yet */ }
  const ov = document.getElementById('addCheckOv');
  const title = ov && ov.querySelector('.ac-title');
  const hint = ov && ov.querySelector('.ac-hint');
  const save = document.getElementById('saveCheckButton');
  if (title) title.textContent = state.title;
  if (hint) hint.textContent = state.hint;
  if (save) save.textContent = state.saveLabel;
  inp.focus();
  showStickyRefreshFeedback('表格已插入编辑框，按 ⌘S 保存');
  return true;
}
// 🆕 清单态的项目集合：noteMarkerDef 非 null＝已进表单，list.hidden＝清单被收进表单背后，
//    两种情况都返回空数组 → 方向键交还给控件本身，绝不抢。
function noteMarkerListItems() {
  const list = document.getElementById('noteMarkerList');
  if (!list || noteMarkerDef || list.hidden) return [];
  return Array.from(list.querySelectorAll('.nm-item'));
}
// dir=+1／-1；焦点不在项目上（刚开菜单、或焦点在「取消」钮）时＝从首／末项进场。
function noteMarkerStepItem(dir) {
  const items = noteMarkerListItems();
  if (!items.length) return false;
  const active = document.activeElement;
  const cur = items.indexOf(active && active.closest ? active.closest('.nm-item') : null);
  const len = items.length;
  const next = cur < 0 ? (dir > 0 ? 0 : len - 1) : (cur + dir + len) % len;
  items[next].focus();
  return true;
}
function noteMarkerFocusFirstItem() {
  const items = noteMarkerListItems();
  if (items.length) items[0].focus();
}
// ★ 2026-12-06：没有框选时，以游标所在「行」为感知对象（两处编辑器共用 noteMarkerInput）。
//   同时回传该行在全文中的起止偏移，行级选单点选后要把该 token 设为选区，确认时才能真正「取代」它。
function noteMarkerCurrentLineRange() {
  const inp = noteMarkerInput();
  if (!inp || typeof inp.selectionStart !== 'number') return { text: '', start: 0, end: 0 };
  const pos = inp.selectionStart;
  const value = String(inp.value == null ? '' : inp.value);
  const start = value.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
  let end = value.indexOf('\n', pos);
  if (end < 0) end = value.length;
  return { text: value.slice(start, end), start: start, end: end };
}
function noteMarkerCurrentLineText() {
  return noteMarkerCurrentLineRange().text;
}
// 🆕 2026-12-29：扫描一段文字里「所有层级」的 {...} 指令与 [[...]] 标记（含嵌套内层指令），
//   外层在前、内层随后，按出现顺序返回 [{ token, start, end }]。
//   旧版扁平正则 /\{[^{}\n]*\}/ 遇到 {menu "X"={list ...}} 只能抓到内层 {list}，漏掉外层 {menu}。
// 🆕 2026-12-29：未闭合花刮号「仅用于识别」的临时补齐——把缺少的右括号（及未闭合引号）补上，
//   让既有 *DetectFromSelection 的完整 token 解析链能认出指令头与属性；表单预填仍保留原文半截。
function noteMarkerProvisionalClose(raw) {
  const str = String(raw == null ? '' : raw).trim();
  if (!/^\{[ \t]*[A-Za-z_]/.test(str)) return { text: str, unclosed: false, original: str };
  let depth = 0, quote = '';
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'" || c === '\u201C' || c === '\u2018') {
      quote = (c === '\u201C') ? '\u201D' : (c === '\u2018') ? '\u2019' : c;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') depth = Math.max(0, depth - 1);
  }
  if (depth === 0 && !quote) return { text: str, unclosed: false, original: str };
  return { text: str + (quote || '') + '}'.repeat(depth), unclosed: true, original: str };
}
function noteMarkerScanDirectiveSpans(text, offset) {
  const s = String(text == null ? '' : text);
  const base = Number(offset) || 0;
  const out = [];
  const scan = (from, to) => {
    let i = from;
    while (i < to) {
      const c = s[i];
      if (c === '{') {
        let depth = 0, quote = '', j = i;
        for (; j < to; j++) {
          const ch = s[j];
          if (quote) { if (ch === quote) quote = ''; continue; }
          if (ch === '"' || ch === "'" || ch === '\u201C' || ch === '\u2018') {
            quote = (ch === '\u201C') ? '\u201D' : (ch === '\u2018') ? '\u2019' : ch;
            continue;
          }
          if (ch === '{') depth++;
          else if (ch === '}') { depth--; if (depth === 0) break; }
        }
        if (depth === 0 && j < to) {
          out.push({ token: s.slice(i, j + 1), start: base + i, end: base + j + 1 });
          scan(i + 1, j);   // 递归扫内层嵌套指令
          i = j + 1;
          continue;
        }
        // 🆕 2026-12-29：未闭合花刮号——只认「{ + 合法指令头」开头的半截指令，延伸到行尾/选区尾；
        //   仍递归扫内层，让 {menu "大到"={list NAME 同时识别 menu 与 list。
        if (s[i + 1] !== '{' && /^\{[ \t]*[A-Za-z_][\w-]*\b/.test(s.slice(i, to))) {
          out.push({ token: s.slice(i, to), start: base + i, end: base + to, unclosed: true });
          scan(i + 1, to);
        }
        i = to;
        continue;
      }
      if (c === '[' && s[i + 1] === '[') {
        const close = s.indexOf(']]', i + 2);
        if (close >= 0 && close < to) {
          const inner = s.slice(i + 2, close);
          if (!/[\n{}\]]/.test(inner)) {
            out.push({ token: s.slice(i, close + 2), start: base + i, end: base + close + 2 });
          }
          i = close + 2;
          continue;
        }
      }
      i++;
    }
  };
  scan(0, s.length);
  return out;
}
// 扫一段文字里所有可编辑标示（含嵌套指令），保留栏位有专属表单者，同一个 token 去重。
function noteMarkerHitsInText(text, offset) {
  const out = [];
  const seen = new Set();
  noteMarkerScanDirectiveSpans(text, offset).forEach((sp) => {
    const hit = noteMarkerDetectFromSelection(sp.token);
    if (!hit || !hit.def || !hit.def.id) return;
    const key = hit.def.id + '\u0000' + sp.token;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ def: hit.def, preset: hit.preset || {}, token: sp.token, start: sp.start, end: sp.end, unclosed: !!sp.unclosed || !!hit.unclosed });
  });
  return out;
}
function noteMarkerLineHits() {
  const range = noteMarkerCurrentLineRange();
  return noteMarkerHitsInText(range.text, range.start);
}
// 一行有多个可编辑标示时，沿用清单浮层列出「表单名 + 原文 token」让使用者自己挑。
function noteMarkerShowLinePicks(hits) {
  const ov = noteMarkerOv();
  const list = document.getElementById('noteMarkerList');
  const form = document.getElementById('noteMarkerForm');
  const preview = document.getElementById('noteMarkerPreview');
  const title = document.getElementById('noteMarkerTitle');
  const back = document.getElementById('noteMarkerBackButton');
  const ins = document.getElementById('noteMarkerInsert');
  if (!ov || !list) return;
  noteMarkerDef = null;
  noteMarkerLineHitsCache = hits || [];
  if (form) { form.hidden = true; form.textContent = ''; }
  if (preview) preview.hidden = true;
  if (back) back.hidden = true;
  if (ins) ins.hidden = true;
  if (title) title.textContent = '找到 ' + noteMarkerLineHitsCache.length + ' 个可编辑标示，请选择';
  list.hidden = false;
  list.textContent = '';
  const head = document.createElement('div');
  head.className = 'nm-line-picks-head';
  head.textContent = '点选要编辑的那一个（确认后取代原文标示）：';
  list.appendChild(head);
  noteMarkerLineHitsCache.forEach((h, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'nm-item nm-line-pick';
    b.setAttribute('data-line-pick', String(i));
    const label = document.createElement('span');
    label.className = 'nm-line-pick-label';
    label.textContent = h.def.label;
    const token = document.createElement('span');
    token.className = 'nm-line-pick-token';
    token.textContent = h.token;
    b.appendChild(label);
    b.appendChild(token);
    list.appendChild(b);
  });
  ov.classList.add('show');
  noteMarkerFocusFirstItem();
}
// 感知命中后的共同开表单流程：TERM 属性只当参照、不预填，避免保存时把别处定义复制过来。
async function noteMarkerOpenDetected(hit) {
  const ov = noteMarkerOv();
  if (!ov || !hit || !hit.def) return;
  const preset = hit.preset || {};
  let reference = null;
  if (hit.def.id === 'term' && preset.term) {
    try {
      const wanted = String(preset.term).trim().toLowerCase();
      let found = null;
      try {
        const all = await ipcRenderer.invoke('sticky-note-term-fields');
        found = (all || []).find((t) => String((t && t.term) || '').trim().toLowerCase() === wanted);
        if (found) {
          reference = {};
          ['def', 'domain', 'release', 'parent'].forEach((k) => {
            const raw = found[k];
            const best = Array.isArray(raw)
              ? raw.map((v) => String(v == null ? '' : v).trim()).filter(Boolean).sort((a, b) => b.length - a.length)[0]
              : String(raw == null ? '' : raw).trim();
            if (best) reference[k] = best;
          });
        }
      } catch (_) {
        const terms = await ipcRenderer.invoke('sticky-note-terms');
        found = (terms || []).find((t) => String((t && t.term) || '').trim().toLowerCase() === wanted);
        if (found) {
          reference = {};
          ['def', 'domain', 'release', 'parent'].forEach((k) => {
            const v = String(found[k] == null ? '' : found[k]).trim();
            if (v) reference[k] = v;
          });
        }
      }
    } catch (_) { /* 字典读取失败不影响表单，仍可用选区自带值 */ }
  }
  ov.classList.add('show');
  // ★ {menu} 子窗体编辑态：重选标示后仍要把 onDone 带下去，否则「插入」只写游标、不回填菜单项。
  await noteMarkerShowForm(hit.def, preset, reference, noteMarkerDoneCb);
  if (reference) {
    const title = document.getElementById('noteMarkerTitle');
    if (title) title.textContent += '（原有值仅作参照，留空＝不改动）';
  }
}
async function noteMarkerOpenList() {
  const ov = noteMarkerOv();
  if (!ov) return;
  noteMarkerSubReturn = null;   // 三下 Shift 全新开启：清掉可能残留的子窗体返回钩子
  // 表格网格模式下那颗 textarea 是隐藏的，游标不在可见内容上 → 先切回原文再插，避免写进看不见的地方
  if (!noteMarkerHostEl && noteTableGrid && noteTableGrid.isGridVisible()) {
    showStickyRefreshFeedback('表格网格编辑中无法定位游标：请先按「改 Markdown 原文」切回文字编辑，再连按三下 Shift', true);
    return;
  }
  noteMarkerReplaceTarget = null;
  // 🆕 选区辨认：选中现成花刮号指令时，直接开对应表单并预填，不再要求先从清单挑一项。
  const inp = noteMarkerInput();
  const selectedStart = inp && typeof inp.selectionStart === 'number' ? inp.selectionStart : 0;
  const selectedEnd = inp && typeof inp.selectionEnd === 'number' ? inp.selectionEnd : selectedStart;
  const selText = noteMarkerSelectedText();
  const selHits = noteMarkerHitsInText(selText, selectedStart);
  // 🆕 2026-12-29：选区内若有多个可编辑标示（含 {menu 内嵌 {list} 这类嵌套），全部列出让使用者挑，
  //   ⛔不可只认第一个；挑中后仍按该 token 的精确起止位置取代原文。
  if (selHits.length > 1) { noteMarkerShowLinePicks(selHits); return; }
  let hit = selHits.length === 1 ? selHits[0] : noteMarkerDetectFromSelection(selText);
  if (hit && hit.def) {
    const hs = selHits.length === 1 ? selHits[0] : null;
    noteMarkerRememberReplaceTarget(inp,
      hs ? hs.start : selectedStart, hs ? hs.end : selectedEnd,
      hs ? hs.token : selText);
  }
  // ★ 2026-12-06：没有框选时改以游标所在行感知；多个可编辑标示先开选择清单。
  if (!hit || !hit.def) {
    const hits = noteMarkerLineHits();
    if (hits.length > 1) { noteMarkerShowLinePicks(hits); return; }
    if (hits.length === 1) {
      hit = hits[0];
      noteMarkerRememberReplaceTarget(inp, hit.start, hit.end, hit.token);
    }
  }
  if (hit && hit.def) {
    await noteMarkerOpenDetected(hit);
    return;
  }
  noteMarkerShowList();
  ov.classList.add('show');
  // 🆕 焦点必须等浮层显示后才给（display:none 时 focus() 是空操作）。
  //    编辑框的游标与选区不会因焦点转移而丢，插入位置照旧走 selectionStart／End。
  noteMarkerFocusFirstItem();
}
function noteMarkerDoInsert() {
  if (!noteMarkerDef) return;
  const r = noteMarkerReadValues(noteMarkerDef);
  if (!r.ok) { noteMarkerUpdatePreview(); return; }
  const text = noteMarkerDef.build(r.values);
  // 🆕 {menu} 子窗体：确认后把组好的指令回填给调用方，不插入光标。
  if (typeof noteMarkerDoneCb === 'function') {
    const cb = noteMarkerDoneCb;
    noteMarkerClose(false);
    try { cb(text); } catch (e) { console.warn('[noteMk] 指令编辑回调失败:', e); }
    return;
  }
  const inserted = noteMarkerInsertAtCursor(text, noteMarkerDef.block, noteMarkerReplaceTarget);
  if (inserted !== true) {
    showStickyRefreshFeedback(inserted === 'stale'
      ? '待替换标示已变化，请重新开启快捷插字；原文未修改'
      : '找不到编辑框，未插入', true);
    return;
  }
  const label = noteMarkerDef.label;
  noteMarkerClose(true);
  showStickyRefreshFeedback('已插入 ' + label, true);
}
function noteMarkerMapOffset(source, target, offset) {
  const sourceLines = String(source).split('\n');
  const targetLines = String(target).split('\n');
  if (sourceLines.length !== targetLines.length) return target.length;
  let sourceStart = 0, targetStart = 0;
  for (let i = 0; i < sourceLines.length; i++) {
    if (offset <= sourceStart + sourceLines[i].length) {
      return targetStart + Math.min(offset - sourceStart, targetLines[i].length);
    }
    sourceStart += sourceLines[i].length + 1;
    targetStart += targetLines[i].length + 1;
  }
  return target.length;
}
async function noteMarkerEnsureBlockMode() {
  // 全文编辑本身就是 Markdown 原文，无需（也不能）从 checkbox 模式切换。
  if (noteMarkerHostEl && noteMarkerHostEl.id === 'editArea') return true;
  const inp = document.getElementById('addCheckInput');
  if (noteCheckEditTarget) {
    if (!inp) return false;
    const previous = inp.value;
    const selectionStart = inp.selectionStart;
    const selectionEnd = inp.selectionEnd;
    try {
      await noteSwitchCheckToBlockMode();
    } catch (error) {
      console.error('[desktop-note] 无法切换到 Markdown 原文模式:', error);
      showStickyRefreshFeedback('无法切换到 Markdown 原文模式，未插入 alert 围栏', true);
      return false;
    }
    if (noteCheckEditTarget || !noteBlockEditTarget) return false;
    await new Promise((resolve) => setTimeout(resolve, 0));
    const raw = inp.value;
    if (noteStripCheckboxBlock(raw) === previous) {
      inp.setSelectionRange(
        noteMarkerMapOffset(previous, raw, selectionStart),
        noteMarkerMapOffset(previous, raw, selectionEnd)
      );
    } else {
      inp.setSelectionRange(raw.length, raw.length);
    }
    return true;
  }
  if (!noteBlockEditTarget && noteAddMode === 'check') {
    if (!inp) return false;
    const selectionStart = inp.selectionStart;
    const selectionEnd = inp.selectionEnd;
    noteSwitchAddToBlockMode();
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (noteAddMode !== 'text') return false;
    inp.setSelectionRange(selectionStart, selectionEnd);
  }
  return true;
}
// ★ 2026-12-06：浮层键盘处理抽成具名函数，textarea 的 Enter／Shift+Enter 纯换行，绝不触发「插入」。
//   ⛔原逻辑只排 BUTTON，导致 enum 列举项目、代码块等 textarea 一按 Enter 就关闭浮层，无法输入多笔。
function noteMarkerOnKeydown(e) {
  if (e.isComposing || e.keyCode === 229) return;   // IME 组字中的 Enter 属于输入法
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); noteMarkerClose(true); return; }
  const t = e.target;
  if (e.key === 'Enter' && t && t.tagName !== 'BUTTON' && t.tagName !== 'TEXTAREA') {
    // 🆕 2026-12-09：{enum}／{menu} 项目列（.nm-enum-add / .nm-menu-item-add / .nm-menu-item-row）按 Enter
    //   是「加入项目／行内编辑」，⛔不是插入整段指令。
    //   本监听器绑在 ov 的「捕获」阶段，子孙元素的 handler 一定比较晚，所以必须在这里让位。
    if (t.closest && (t.closest('.nm-enum-add') || t.closest('.nm-menu-item-add') || t.closest('.nm-menu-item-row'))) return;
    e.preventDefault(); e.stopPropagation(); noteMarkerDoInsert();
  }
}
// ============================================================
// 🆕 三下 Shift 叫出菜单：焦点在 ✎ 编辑框时由该 textarea 的 keydown 触发（见 bindNoteMarkerDialog）
(function bindNoteMarkerDialog() {
  const ov = noteMarkerOv();
  if (!ov) return;
  // ★ 2026-12-18：问主进程「4 下 Shift 全局截屏」是否已启用；未启用就维持原「三下即弹」，不做延迟判定。
  try {
    Promise.resolve(ipcRenderer.invoke('screen-capture-status'))
      .then((r) => { noteMarkerQuadArmed = !!(r && r.armed); })
      .catch(() => { noteMarkerQuadArmed = false; });
  } catch (_) { noteMarkerQuadArmed = false; }
  // ★ 三下 Shift 的统一按键处理（#addCheckInput 与 #editArea 共用，口径与主窗 tlMk* 完全一致）。
  const onMarkerKeydown = (host) => (e) => {
    if (e.isComposing || e.keyCode === 229) return;   // IME 组字中的 Shift 不算
    if (e.key === 'Shift') {
      if (e.repeat) return;                            // 长按自动重复不数
      const hit = noteMarkerTap(e.timeStamp);
      if (hit === 'four') {                            // ★ 第 4 下：主进程截屏，本端不开菜单
        noteMarkerClearPending();
        return;
      }
      if (hit === 'three') {
        noteMarkerHostEl = host;
        if (noteMarkerQuadArmed) noteMarkerArmPending(() => noteMarkerOpenList());
        else noteMarkerOpenList();
      }
      return;
    }
    if (noteMarkerFlushPending()) return;   // ★ 等第 4 下期间夹了别的键 → 3 下已成立，立刻开菜单
    noteMarkerResetTaps();   // 中间夹了别的键＝不是「连按三下 Shift」，重新数
  };
  const acInput = document.getElementById('addCheckInput');
  if (acInput) {
    acInput.addEventListener('keydown', onMarkerKeydown(acInput), true);
  }
  // ★ 2026-12-06：左下角「切换内容模式」进入的全文编辑 #editArea 同样支持三下 Shift＋框选智能识别。
  const editArea = document.getElementById('editArea');
  if (editArea) {
    editArea.addEventListener('keydown', onMarkerKeydown(editArea), true);
  }
  const list = document.getElementById('noteMarkerList');
  if (list) list.addEventListener('click', async (e) => {
    const item = e.target.closest('.nm-item');
    if (!item) return;
    e.stopPropagation();
    // ★ 当前行多标示的选择清单：按索引取回原文 token 与预填值，走同一套感知表单流程。
    const pickIdx = item.getAttribute('data-line-pick');
    if (pickIdx != null) {
      const picked = noteMarkerLineHitsCache[+pickIdx];
      if (picked) {
        // ★ 行级感知是「编辑」而非「另插一段」：先把该 token 设为选区，确认后 noteMarkerInsertAtCursor 会取代它。
        const inp = noteMarkerInput();
        noteMarkerRememberReplaceTarget(inp, picked.start, picked.end, picked.token);
        if (inp && typeof inp.setSelectionRange === 'function' &&
            Number.isInteger(picked.start) && Number.isInteger(picked.end)) {
          try { inp.setSelectionRange(picked.start, picked.end); } catch (_) { /* 焦点不在编辑框时仍保留原游标 */ }
        }
        await noteMarkerOpenDetected(picked);
      }
      return;
    }
    if (item.getAttribute('data-action') === 'table') {
      noteMarkerStartTableInsertion();
      return;
    }
    const def = NOTE_MARKER_DEFS.find((d) => d.id === item.getAttribute('data-marker'));
    if (def) {
      if (def.block) {
        if (!(noteMarkerHostEl && noteMarkerHostEl.id === 'editArea') &&
            noteBlockEditTarget && ['code', 'gp', 'table'].includes(noteBlockEditTarget.type)) {
          showStickyRefreshFeedback('Alert 围栏不能嵌入代码块、表格或小事件群，请从普通 Markdown 内容处插入', true);
          return;
        }
        if (!(await noteMarkerEnsureBlockMode())) return;
      }
      // ★ noteMarkerShowList 刻意保留 noteMarkerDoneCb：在 {menu} 嵌套指令编辑中换类型后仍回填该项。
      noteMarkerShowForm(def, null, null, noteMarkerDoneCb);
    }
  });
  ['input', 'change'].forEach((evt) => ov.addEventListener(evt, () => {
    noteMarkerSyncAlertSchedule();
    noteMarkerUpdatePreview();
  }));
  const ins = document.getElementById('noteMarkerInsert');
  if (ins) ins.addEventListener('click', (e) => { e.stopPropagation(); noteMarkerDoInsert(); });
  const back = document.getElementById('noteMarkerBackButton');
  if (back) back.addEventListener('click', (e) => { e.stopPropagation(); noteMarkerShowList(); noteMarkerFocusFirstItem(); });
  const cancel = document.getElementById('noteMarkerCancel');
  if (cancel) cancel.addEventListener('click', (e) => { e.stopPropagation(); noteMarkerClose(true); });
  ov.addEventListener('click', (e) => { if (e.target === ov) { e.stopPropagation(); noteMarkerClose(true); } });
  ov.addEventListener('pointerdown', (e) => e.stopPropagation());
  ov.addEventListener('dblclick', (e) => e.stopPropagation());
  ov.addEventListener('keydown', noteMarkerOnKeydown, true);
  // 🆕 2026-12-10：{menu} 属性编辑器借本表单改单条指令——按指令原文反查 def+preset，确认走 onDone(text)。
  window.noteMarkerEditDirective = function (raw, onDone) {
    const hit = noteMarkerDetectFromSelection(raw);
    if (!hit || !hit.def || typeof onDone !== 'function') return false;
    const ov = noteMarkerOv();
    if (ov) ov.classList.add('show');
    noteMarkerReplaceTarget = null;
    noteMarkerShowForm(hit.def, hit.preset, null, onDone);
    return true;
  };
})();
// 🆕 2026-12-30：{menu} 快捷插字表单点「✎ 指令」——借本引擎完整参数表单编辑单条内层指令。
//   确认后回填该项并恢复外层 {menu} 表单；取消/Esc 无损返回；不可识别原文则给标示清单重选。
function noteMarkerOpenMenuDirectiveEditor(orig, onDone) {
  const menuDef = noteMarkerDef;
  if (!menuDef || menuDef.id !== 'menu' || typeof onDone !== 'function') return false;
  const snap = noteMarkerReadValues(menuDef).values;   // 外层全部栏位快照（含 bool / emoji / caption）
  const outerDone = noteMarkerDoneCb;
  const outerTarget = noteMarkerReplaceTarget;
  const outerHead = noteMarkerHeadWord;
  const restoreMenu = () => {
    noteMarkerSubReturn = null;
    const ov = noteMarkerOv();
    if (ov) ov.classList.add('show');
    noteMarkerReplaceTarget = outerTarget;
    noteMarkerHeadWord = outerHead;
    Promise.resolve(noteMarkerShowForm(menuDef, snap, null, outerDone)).then(() => {
      const form = document.getElementById('noteMarkerForm');
      const lbl = form && form.querySelector('.nm-menu-add-label');
      const dir = form && form.querySelector('.nm-menu-add-dir');
      if (lbl) lbl.value = noteMarkerMenuAddDraft.label;
      if (dir) dir.value = noteMarkerMenuAddDraft.dir;
    });
  };
  const cb = (newDir) => {
    const raw = onDone(newDir);   // 回写外层隐藏 #nmf_raw（闭包仍持有该节点）
    if (typeof raw === 'string') snap.raw = raw;
    restoreMenu();
  };
  noteMarkerSubReturn = restoreMenu;
  noteMarkerDoneCb = cb;
  if (window.noteMarkerEditDirective(String(orig || ''), cb)) return true;
  noteMarkerShowList();
  const ov = noteMarkerOv();
  if (ov) ov.classList.add('show');
  noteMarkerFocusFirstItem();
  return true;
}
window.noteMarkerOpenMenuDirectiveEditor = noteMarkerOpenMenuDirectiveEditor;

init();
