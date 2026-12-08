/* 主窗行程编辑「备注」栏的三下 Shift 快捷插字：由 desktop-note.js 同源移植，/main 适配层见 window.tlQuickInsertApi。 */
function tlMkApi() { return window.tlQuickInsertApi || {}; }
function tlMkToast(msg, bad) {
  const a = tlMkApi();
  if (typeof a.toast === 'function') a.toast(msg, bad);
}

function tlMkDirectiveQuote(v) {
  const s = String(v == null ? '' : v);
  if (s.indexOf('"') >= 0 && s.indexOf("'") < 0) return "'" + s + "'";
  if (s.indexOf('"') >= 0 && s.indexOf("'") >= 0) return '\u201C' + s + '\u201D';
  return '"' + s + '"';
}
function tlMkDirectiveBools(v, keys) {
  return keys.map((k) => (v[k] === '' || v[k] == null ? '' : ' ' + k + '=' + v[k])).join('');
}
// 2026-11-24：bool 参数统一二态 checkbox（与结果框 .gp-temp-toggle 同外观）——
//   勾选＝true、取消＝false，不再有「未指定／半选」。
//   def 是与「省略该参数」等价的初始值，让新建表单的默认勾选状态与渲染层默认行为一致：
//   include 的 showLabel/showDirective 省略＝false；list/pmenu 的 showDirective 省略＝显示（true）。
function tlMkDirectiveBoolField(key, label, def) {
  return { key: key, label: label, type: 'bool', def: def === 'true' ? 'true' : 'false' };
}
function tlMkDirectivePatternField(kind, placeholder) {
  return { key: 'pattern', label: '过滤条件（' + kind + '）', type: 'text', forbid: '"}',
    placeholder: placeholder || '可留空＝全部；* 通配，如 *便利* 或 TERM*' };
}
function tlMkDirectiveBuild(head, kindKey, pattern, bools) {
  return '{' + head + (pattern ? ' ' + kindKey + '=' + tlMkDirectiveQuote(pattern) : ' ' + kindKey) + bools + '}';
}
// 🆕 2026-12-06：{enum} 的「每行一项」文本 ↔ 指令项目互转；裸行默认 TERM，[[术语]] 也按 TERM 收。
function tlMkUnquoteEnumName(raw) {
  let s = String(raw == null ? '' : raw).trim();
  const q = s.match(/^(?:"([^"]*)"|'([^']*)'|“([^”]*)”|‘([^’]*)’)$/);
  if (q) s = [q[1], q[2], q[3], q[4]].find((x) => x != null) || '';
  const b = s.match(/^\[\[([^\]\n]+)\]\]$/);
  if (b) s = String(b[1]).split(':')[0].trim();
  return s.trim();
}
// ★ 2026-12-06：TERM=/NAME= 项目对只解析一次；textarea 逐行输入与 directive 逗号列举共用同一口径。
//   引号内的逗号属于名称，不当分隔符；裸行（无 TERM=/NAME=）由 tlMkParseEnumItemsText 兜底成 TERM。
function tlMkParseEnumItemPairs(text) {
  const out = [];
  const re = /\b(TERM|NAME)\s*=\s*(?:"([^"]*)"|'([^']*)'|“([^”]*)”|‘([^’]*)’|([^,\s}]+))/gi;
  let m;
  while ((m = re.exec(String(text == null ? '' : text))) !== null) {
    const raw = [m[2], m[3], m[4], m[5], m[6]].find((x) => x != null);
    const name = tlMkUnquoteEnumName(raw);
    if (name) out.push({ kind: m[1].toUpperCase(), name: name });
  }
  return out;
}
function tlMkParseEnumItemsText(raw) {
  const out = [];
  String(raw == null ? '' : raw).split(/\r?\n/).forEach((line) => {
    const s = line.trim();
    if (!s) return;
    const pairs = tlMkParseEnumItemPairs(s);
    if (pairs.length) out.push(...pairs);
    else {
      const name = tlMkUnquoteEnumName(s);
      if (name) out.push({ kind: 'TERM', name: name });
    }
  });
  return out;
}
function tlMkParseEnumTokenText(token) {
  const s = String(token == null ? '' : token);
  const items = tlMkParseEnumItemPairs(s);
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
    itemsText: items.map((it) => it.kind + '=' + it.name).join('\n'),
    layout: (lv === 'horizontal' || lv === 'h') ? 'horizontal' : 'vertical',
    action: (av === 'jump' || av === 'locate') ? 'jump' : 'show',
    showDirective: bool('showDirective', true), folded: bool('folded', false)
  };
}
// ★ 2026-12-06：闹铃标记的「规则 ↔ 表单子栏位」共用解析，固定日期与循环规则都吃。
//   与主窗 tlAlertMarker 正则同口径：fixed / anniversary / everyday / w1-w5 / w1,w3,w5。
function tlMkParseAlertSchedule(schedule) {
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
function tlMkBuildAlertMarker(title, schedule, n, unit) {
  const s = String(schedule == null ? '' : schedule).trim().replace(/\s+/g, ' ').toLowerCase();
  const recurring = /^(?:anniversary \d{4}-\d{2}-\d{2} \d{4}|everyday \d{4}|w[1-7]\s*-\s*w[1-7] \d{4}|w[1-7](?:\s*,\s*w[1-7])+ \d{4})$/.test(s);
  return '[[alert:' + String(title == null ? '' : title).trim() + ':' + s + ':' +
    String(n == null ? '' : n).trim() + String(unit == null ? '' : unit).trim() + (recurring ? '' : ':否') + ']]';
}
// alert-schedule 的校验抽出来给 inline alert 与 alert 围栏共用，避免两处规则漂移。
function tlMkCheckAlertSchedule(schedule) {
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
function tlMkParseAlertMarker(text) {
  const m = String(text == null ? '' : text).trim().match(
    /^\[\[alert:([\s\S]*?):((?:\d{4}-\d{2}-\d{2} \d{4})|(?:anniversary\s+\d{4}-\d{2}-\d{2}\s+\d{4})|(?:everyday\s+\d{4})|(?:w[1-7]\s*-\s*w[1-7]\s+\d{4})|(?:w[1-7](?:\s*,\s*w[1-7])+\s+\d{4}))\s*:\s*([1-9]\d*)\s*(m|h|d)(?:\s*:\s*[^\]]*)?\]\]$/i
  );
  if (!m) return null;
  return { msg: m[1].trim(), schedule: m[2].trim().replace(/\s+/g, ' ').toLowerCase(),
    n: m[3], unit: m[4].toLowerCase() };
}
// 🆕 三下 Shift 时从选区反查该开哪一个插字表单：只认花刮号指令，产出 { def, preset }。
//   参数值口径与 tlMkDirectiveQuote 一致（双引号/单引号/中文引号/裸值），大小写不敏感。
function tlMkParseDirectiveAttrs(token) {
  const m = String(token || '').trim().match(/^\{([A-Za-z_][\w-]*)([\s\S]*)\}$/);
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
  const kind = (body.trim().match(/^(NAME|TERM|picture)\b/i) || [])[1] || '';
  return { head: m[1], body: body, bodyRaw: bodyRaw, attrs: attrs,
    kind: kind ? (kind.toLowerCase() === 'picture' ? 'picture' : kind.toUpperCase()) : '' };
}
// 🆕 2026-12-04：选字后感知——选中 [[术语]]／纯文字词组时直接开 TERM 编辑框并预填。
//   ⛔只认 {...} 会让 [[便利贴]] 退化成通用清单，用户三下 Shift 后还要自己找「📖 术语解释」。
function tlMkDetectFromBracketSelection(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return null;
  // ★ 2026-12-06：闹铃标记不再被 RESERVED 吞掉——固定日期与 everyday/weekdays 等循环规则都回填 alert 表单。
  const alertHit = tlMkParseAlertMarker(text);
  if (alertHit) {
    const def = (typeof TL_MK_DEFS !== 'undefined' ? TL_MK_DEFS : []).find((d) => d.id === 'alert');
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
  const def = (typeof TL_MK_DEFS !== 'undefined' ? TL_MK_DEFS : []).find((d) => d.id === 'term');
  if (!def) return null;
  const preset = { term: term, def: '', domain: '', release: '', parent: '' };
  // 与 term 表单字段顺序同口径：释义 / 领域 / 发行 / 父阶；空段保持空字串。
  ['def', 'domain', 'release', 'parent'].forEach((key, i) => {
    if (i + 1 < parts.length) preset[key] = String(parts[i + 1]).trim();
  });
  return { def: def, preset: preset };
}
function tlMkDetectFromSelection(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return null;
  // ★ 2026-12-06：选区感知容忍常见拼错（截图实测 {LOCTE} 少一个 A），仍落到专属表单。
  //   这张表是唯一可信来源：token 探测正则也由它生成，避免「能识别但走不到表单」。
  const headAlias = {
    locte: 'locate', locat: 'locate',
    breakdonw: 'breakdown', breawdown: 'breakdown', breardown: 'breakdown',
    enmu: 'enum'
  };
  const headRe = '(include|name|whereuse|list|pmenu|gp|locate|breakdown|enum|' + Object.keys(headAlias).join('|') + ')';
  const tokens = text.match(/\{[^{}]*\}/g) || [];
  const token = tokens.find((t) => new RegExp('^\\{' + headRe + '\\b', 'i').test(t)) || tokens[0];
  if (!token) return tlMkDetectFromBracketSelection(text);
  const p = tlMkParseDirectiveAttrs(token);
  if (!p) return null;
  const bool = (k) => Object.prototype.hasOwnProperty.call(p.attrs, k) ? String(p.attrs[k]) : '';
  const headRaw = p.head.toLowerCase();
  const head = headAlias[headRaw] || headRaw;
  // ★ 2026-12-06：{NAME="X"} 是独立名称引用，不是 {include NAME=...}；主窗/VIEW 都要求 { 紧邻 NAME=。
  if (head === 'name') {
    let name = String(p.attrs.name || '').trim();
    if (!name && /^=/.test(String(p.bodyRaw || '').trim())) {
      // {NAME=...}：= 已被 tlMkParseDirectiveAttrs 剥掉，body 就是值本身（含引号或裸值）。
      name = tlMkUnquoteEnumName(p.body);
    }
    if (!name) {
      const bare = p.body.trim().match(/^NAME\s*=\s*([\s\S]+)$/i);
      if (bare) name = tlMkUnquoteEnumName(bare[1]);
    }
    return { def: TL_MK_DEFS.find((d) => d.id === 'name-ref'), preset: { name: name } };
  }
  if (head === 'include') {
    const kind = p.kind || (Object.prototype.hasOwnProperty.call(p.attrs, 'term') ? 'TERM'
      : (Object.prototype.hasOwnProperty.call(p.attrs, 'picture') ? 'picture' : 'NAME'));
    const key = kind.toLowerCase();
    return { def: TL_MK_DEFS.find((d) => d.id === 'gp-include'),
      preset: { kind, name: p.attrs[key] || '',
        showLabel: bool('showlabel'),
        showDirective: bool('showdirective'), folded: bool('folded') } };
  }
  if (head === 'whereuse') {
    const kind = p.kind || (Object.prototype.hasOwnProperty.call(p.attrs, 'term') ? 'TERM'
      : (Object.prototype.hasOwnProperty.call(p.attrs, 'name') ? 'NAME' : 'TEXT'));
    return { def: TL_MK_DEFS.find((d) => d.id === 'whereuse'),
      preset: { kind, pattern: p.attrs[kind.toLowerCase()] || '', showCount: bool('showcount'),
        showDirective: bool('showdirective'), folded: bool('folded') } };
  }
  if (head === 'list' || head === 'pmenu') {
    const kind = p.kind || (Object.prototype.hasOwnProperty.call(p.attrs, 'term') ? 'TERM' : 'NAME');
    const id = 'gp-' + head + '-' + (kind === 'TERM' ? 'term' : 'name');
    const preset = { pattern: p.attrs[kind.toLowerCase()] || '', showDirective: bool('showdirective'), folded: bool('folded') };
    if (head === 'list') {
      preset.showCount = bool('showcount');
      // 🆕 2026-11-29：选区反查 {list TERM onlyFenced=true}。
      if (kind === 'TERM') preset.onlyFenced = bool('onlyfenced');
    } else if (kind === 'TERM') preset.all = bool('all');
    return { def: TL_MK_DEFS.find((d) => d.id === id), preset };
  }
  if (head === 'locate') {
    return { def: TL_MK_DEFS.find((d) => d.id === 'locate'),
      preset: { sticky: p.attrs.sticky || '', date: p.attrs.date || tlMkInputDateTime(Date.now()).slice(0, 10),
        line: p.attrs.line || '1' } };
  }
  if (head === 'breakdown') {
    return { def: TL_MK_DEFS.find((d) => d.id === 'breakdown'),
      preset: { term: p.attrs.term || '', showCount: bool('showcount'),
        showDirective: bool('showdirective'), folded: bool('folded') } };
  }
  if (head === 'enum') {
    const ep = tlMkParseEnumTokenText(token);
    return { def: TL_MK_DEFS.find((d) => d.id === 'enum'),
      preset: { items: ep.itemsText, layout: ep.layout, action: ep.action,
        showDirective: ep.showDirective, folded: ep.folded } };
  }
  if (head === 'gp') {
    const name = token.replace(/^\{gp\b/i, '').replace(/^\s*:\s*/, '').replace(/\}$/, '').trim();
    return { def: TL_MK_DEFS.find((d) => d.id === 'gp'), preset: { name } };
  }
  return null;
}
// {include} 的「名称／路径」栏：NAME/TERM 从主窗已渲染的全量围栏下拉选，picture 维持文字路径。
// ⛔主窗不是便利贴窗：没有 ipcRenderer / noteGpFenceScan，数据源一律经 window.tlQuickInsertApi.gpNameChoices。
async function tlMkLoadGpNameChoices() {
  const a = tlMkApi();
  try {
    const out = typeof a.gpNameChoices === 'function' ? await a.gpNameChoices() : null;
    return { NAME: (out && out.NAME) || [], TERM: (out && out.TERM) || [] };
  } catch (_) {
    return { NAME: [], TERM: [] };
  }
}
// ★ 2026-12-06：locate 标题栏向 combo「手动定位点设定」看齐——同一颗输入栏、同一套候选清单。
//   ⛔不再用勾选框＋下拉 select：输入即模糊筛选，双击输入框或点右侧 ▼ 开窗；点选回填标题＋日期。
//   候选来源、比对口径、显示（名称/日期/📌便利贴/行数）全部复用 tlMkApi().locateCandidates + tlMkApi().showLocatePicks。
function tlMkStickyTitleControl(f) {
  const wrap = document.createElement('span');
  wrap.className = 'nm-sticky-pick gp-return-name-field';
  const input = tlMkFieldInput(f);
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
    try { cands = await tlMkApi().locateCandidates(input.value); } catch (_) { cands = []; }
    if (!cands.length) { tlMkToast('找不到符合的日程名称', true); return; }
    tlMkApi().showLocatePicks(wrap, input, document.getElementById('nmf_date'), cands,
      () => tlMkUpdatePreview());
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
//   候选沿用 tlMkLoadGpNameChoices() 的围栏名称（同一份 NAME/TERM 快照），点选只回填名称栏。
function tlMkNamePickControl(f, choices) {
  const wrap = document.createElement('span');
  wrap.className = 'nm-name-pick gp-return-name-field';
  const input = tlMkFieldInput(f);
  input.classList.add('nm-wide');
  wrap.appendChild(input);
  const caret = document.createElement('button');
  caret.type = 'button';
  caret.className = 'gp-return-name-caret';
  caret.title = '点此或双击输入框，列出可能的围栏名称';
  caret.textContent = '\u25BC';
  wrap.appendChild(caret);
  const open = (e) => {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    const old = wrap.querySelector('.gp-return-name-picks');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    const needle = tlMkApi().normTitle(input.value);
    const seen = Object.create(null);
    const names = (Array.isArray(choices) ? choices : []).map((n) => String(n == null ? '' : n).trim()).filter((s) => {
      if (!s || seen[s]) return false;
      if (needle && tlMkApi().normTitle(s).indexOf(needle) < 0) return false;
      seen[s] = true;
      return true;
    });
    if (!names.length) { tlMkToast('找不到符合的围栏名称', true); return; }
    const box = document.createElement('div');
    box.className = 'gp-return-name-picks';
    const head = document.createElement('div');
    head.className = 'gp-return-name-picks-head';
    head.textContent = '找到 ' + names.length + ' 笔围栏名称，请选择：';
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
        tlMkUpdatePreview();
      });
      box.appendChild(b);
    });
    wrap.appendChild(box);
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
function tlMkGpNameControl(f, kind, choices) {
  const wrap = document.createElement('span');
  wrap.className = 'nm-gp-name';
  if (kind === 'picture') {
    const el = tlMkFieldInput(f);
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
    tlMkUpdatePreview();
  });
  return wrap;
}
function tlMkListDirectiveDef(kind, id, label) {
  // 🆕 2026-11-29：{list TERM onlyFenced=true} 只列有 TERM= 围栏详细说明者（NAME 无此概念，不加）。
  const isTerm = kind === 'TERM';
  const isSchedule = kind === 'SCHEDULE';
  const keys = isTerm
    ? ['onlyFenced', 'showCount', 'showDirective', 'folded']
    : isSchedule ? ['onlySticky', 'showCount', 'showDirective', 'folded']
    : ['showCount', 'showDirective', 'folded'];
  const fields = [tlMkDirectivePatternField(kind)];
  if (isTerm) fields.push(tlMkDirectiveBoolField('onlyFenced', '仅有详细说明', 'false'));
  if (isSchedule) fields.push(tlMkDirectiveBoolField('onlySticky', '只显示便利贴', 'false'));
  fields.push(tlMkDirectiveBoolField('showCount', '显示数量', 'false'));
  fields.push(tlMkDirectiveBoolField('showDirective', '显示指令', 'true'));
  fields.push(tlMkDirectiveBoolField('folded', '折叠', 'false'));
  return {
    id: id, label: label, forbid: '"}',
    syntax: '{list ' + kind + '="*关键字*"' + (isTerm ? ' onlyFenced=true' : isSchedule ? ' onlySticky=true' : '') + ' showCount=true showDirective=true folded=false}',
    fields: fields,
    build: (v) => tlMkDirectiveBuild('list', kind, v.pattern, tlMkDirectiveBools(v, keys))
  };
}
function tlMkPmenuDirectiveDef(kind, id, label) {
  const keys = kind === 'TERM' ? ['all', 'showDirective', 'folded'] : ['showDirective', 'folded'];
  const fields = [tlMkDirectivePatternField(kind)];
  if (kind === 'TERM') fields.push(tlMkDirectiveBoolField('all', '含无围栏术语', 'false'));
  fields.push(tlMkDirectiveBoolField('showDirective', '显示指令', 'true'));
  fields.push(tlMkDirectiveBoolField('folded', '折叠', 'false'));
  return {
    id: id, label: label, forbid: '"}',
    syntax: '{pmenu ' + kind + '="*关键字*"' + (kind === 'TERM' ? ' all=true' : '') + ' showDirective=true folded=false}',
    fields: fields,
    build: (v) => tlMkDirectiveBuild('pmenu', kind, v.pattern, tlMkDirectiveBools(v, keys))
  };
}
const TL_MK_DEFS = [
  {
    id: 'alert', label: '⏰ 闹铃提醒', forbid: ']',
    syntax: '[[alert:内容:固定日期或循环规则:间隔]]（循环规则省略 :否）',
    fields: [
      { key: 'msg', label: '提醒内容', type: 'text', required: true, placeholder: '要提醒什么事' },
      { key: 'schedule', label: '日期／循环规则', type: 'alert-schedule', required: true,
        defMode: 'fixed', defDate: () => tlMkInputDateTime(Date.now() + 60000).slice(0, 10),
        defTime: () => tlMkInputDateTime(Date.now() + 60000).slice(11) },
      { key: 'n', label: '重响间隔', type: 'interval', required: true, numKey: 'n', unitKey: 'unit',
        defNum: '1', defUnit: 'm', options: [['m', '分钟'], ['h', '小时'], ['d', '天']] },
    ],
    check: (v) => tlMkCheckAlertSchedule(v.schedule),
    build: (v) => tlMkBuildAlertMarker(v.msg, v.schedule, v.n, v.unit)
  },
  {
    id: 'alert-fence', label: '⏰ Alert 围栏',
    syntax: '{gpG|fg=黄,bg=渐变(黑→紫)|alert} + 固定日期 / everyday / w1 - w5 / w1,w3,w5 / anniversary',
    block: true,
    fields: [
      { key: 'title', label: '提醒内容', type: 'text', required: true, forbid: ']', placeholder: '要提醒什么事' },
      { key: 'schedule', label: '日期／循环规则', type: 'alert-schedule', required: true,
        defMode: 'fixed', defDate: () => tlMkInputDateTime(Date.now() + 60000).slice(0, 10),
        defTime: () => tlMkInputDateTime(Date.now() + 60000).slice(11) },
      { key: 'n', label: '重响间隔', type: 'interval', required: true, numKey: 'n', unitKey: 'unit',
        defNum: '1', defUnit: 'm', options: [['m', '分钟'], ['h', '小时'], ['d', '天']] },
      { key: 'content', label: '提示正文', type: 'textarea', preserveWhitespace: true, rows: 5,
        def: () => tlMkSelectedText(), placeholder: '可留空；选取的文字会带入提示正文' },
    ],
    check: (v) => {
      const scheduleError = tlMkCheckAlertSchedule(v.schedule);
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
      const marker = tlMkBuildAlertMarker(v.title, schedule, v.n, v.unit);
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
    id: 'gp-include', label: '📄 {include} 插入围栏内容', forbid: '"}',
    syntax: '{include NAME="名称" showLabel=true showDirective=false folded=true}',
    fields: [
      { key: 'kind', label: '来源', type: 'select', def: 'NAME',
        options: [['NAME', 'NAME 围栏'], ['TERM', 'TERM 围栏'], ['picture', '图片（相对 calendar.md）']] },
      { key: 'name', label: '名称／路径', type: 'gp-name', required: true, forbid: '"}',
        placeholder: '要插入的围栏名称、术语或图片档名' },
      tlMkDirectiveBoolField('showLabel', '显示名称', 'false'),
      tlMkDirectiveBoolField('showDirective', '显示指令', 'false'),
      tlMkDirectiveBoolField('folded', '折叠', 'false'),
    ],
    // ⛔ 旧版对 picture 的 showLabel 加了错误的校验拦截，2026-11-24 移除：
    //   徽标 🖼️ 常显与 showLabel 无关，但 showLabel 控制 legend 里的名称文字（见 tlGpIncludeBoxHtml），
    //   picture 设 showLabel=true 会显示「测试用图片1.png」，完全有用。
    build: (v) => '{include ' + (v.kind === 'TERM' ? 'TERM' : (v.kind === 'picture' ? 'picture' : 'NAME')) + '=' +
      tlMkDirectiveQuote(v.name) + tlMkDirectiveBools(v, ['showLabel', 'showDirective', 'folded']) + '}'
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
    build: (v) => '{NAME=' + tlMkDirectiveQuote(v.name) + '}'
  },
  // ★ 2026-12-06：截图里点名要补的 {whereuse}——TERM/NAME/TEXT 三种全文位置清单，与主窗同参数口径。
  {
    id: 'whereuse', label: '📍 {whereuse} 位置清单', forbid: '"}',
    syntax: '{whereuse TEXT="*关键字*" showCount=false showDirective=true folded=false}',
    fields: [
      { key: 'kind', label: '搜寻类型', type: 'select', def: 'TEXT',
        options: [['TERM', 'TERM 术语'], ['NAME', 'NAME 名称'], ['TEXT', 'TEXT 文字']] },
      { key: 'pattern', label: '查询词', type: 'text', required: true, forbid: '"}',
        placeholder: '*关键字*（可用前后 * 通配）' },
      tlMkDirectiveBoolField('showCount', '显示数量', 'false'),
      tlMkDirectiveBoolField('showDirective', '显示指令', 'true'),
      tlMkDirectiveBoolField('folded', '折叠', 'false'),
    ],
    build: (v) => tlMkDirectiveBuild('whereuse', String(v.kind || 'TEXT').toUpperCase(), v.pattern,
      tlMkDirectiveBools(v, ['showCount', 'showDirective', 'folded']))
  },
  tlMkListDirectiveDef('NAME', 'gp-list-name', '📜 {list NAME} 名称清单'),
  tlMkListDirectiveDef('TERM', 'gp-list-term', '📖 {list TERM} 术语清单'),
  tlMkListDirectiveDef('SCHEDULE', 'gp-list-schedule', '📅 {list SCHEDULE} 日程清单'),
  tlMkPmenuDirectiveDef('NAME', 'gp-pmenu-name', '🔽 {pmenu NAME} 名称选单'),
  tlMkPmenuDirectiveDef('TERM', 'gp-pmenu-term', '📖🔽 {pmenu TERM} 术语选单'),
  {
    id: 'locate', label: '📍 {locate} 跳转定位', forbid: '"}',
    syntax: '{locate STICKY="标题" DATE="YYYY-MM-DD" LINE=N}',
    fields: [
      { key: 'sticky', label: '便利贴标题', type: 'sticky-pick', required: true, forbid: '"}',
        placeholder: '目标便利贴标题（双击或点 ▼ 从选单挑）' },
      { key: 'date', label: '日期', type: 'text', required: true, forbid: '"}',
        def: () => tlMkInputDateTime(Date.now()).slice(0, 10), placeholder: 'YYYY-MM-DD' },
      { key: 'line', label: '行号', type: 'number', required: true, min: 1, def: '1' },
    ],
    check: (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v.date || '').trim()) ? '' : '日期格式必须是 YYYY-MM-DD',
    build: (v) => '{locate STICKY=' + tlMkDirectiveQuote(v.sticky) + ' DATE=' +
      tlMkDirectiveQuote(String(v.date || '').trim()) + ' LINE=' + (parseInt(v.line, 10) || 1) + '}'
  },
  {
    id: 'breakdown', label: '🌳 {BREAKDOWN} 术语关系树', forbid: '"}',
    syntax: '{BREAKDOWN TERM="术语" showCount=false showDirective=true folded=false}',
    fields: [
      { key: 'term', label: '术语', type: 'gp-name', gpKind: 'TERM', required: true, forbid: '"}',
        placeholder: '要展开父链＋子链的术语' },
      tlMkDirectiveBoolField('showCount', '显示出现次数', 'false'),
      tlMkDirectiveBoolField('showDirective', '显示指令', 'true'),
      tlMkDirectiveBoolField('folded', '折叠', 'false'),
    ],
    build: (v) => tlMkDirectiveBuild('BREAKDOWN', 'TERM', v.term,
      tlMkDirectiveBools(v, ['showCount', 'showDirective', 'folded']))
  },
  {
    id: 'enum', label: '🔀 {enum} 列举选单', forbid: '}',
    syntax: '{enum TERM="术语",NAME="围栏名" layout=vertical action=show showDirective=true folded=false}',
    fields: [
      { key: 'items', label: '列举项目（每行一项）', type: 'textarea', required: true, rows: 5,
        placeholder: 'TERM=便利贴\nNAME=如何使用花刮号指令\n（裸写等同 TERM；也认 [[术语]]）' },
      { key: 'layout', label: '排版', type: 'select', def: 'vertical',
        options: [['vertical', '直式菜单'], ['horizontal', '横式菜单']] },
      { key: 'action', label: '点选动作', type: 'select', def: 'show',
        options: [['show', '显示结果'], ['jump', '跳转定位']] },
      tlMkDirectiveBoolField('showDirective', '显示指令', 'true'),
      tlMkDirectiveBoolField('folded', '折叠', 'false'),
    ],
    check: (v) => tlMkParseEnumItemsText(v.items).length ? '' : '至少要列一项 TERM= 或 NAME=',
    build: (v) => {
      const items = tlMkParseEnumItemsText(v.items);
      const head = items.map((it) => it.kind + '=' + tlMkDirectiveQuote(it.name)).join(',');
      return '{enum ' + head + ' layout=' + String(v.layout || 'vertical') + ' action=' +
        String(v.action || 'show') + tlMkDirectiveBools(v, ['showDirective', 'folded']) + '}';
    }
  },
  {
    id: 'codeblock', label: '🧑‍💻 Markdown 代码块', syntax: '```语言\\n代码内容\\n```',
    fields: [
      { key: 'code', label: '代码内容', type: 'textarea', required: true, preserveWhitespace: true, rows: 7,
        def: () => tlMkSelectedText(), placeholder: '输入或粘贴代码；会保留缩进与空行' },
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
        def: () => tlMkSelectedText(), placeholder: '输入一行代码，或先选取编辑框里的文字' },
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
const TL_MK_TAP_GAP = 400;      // 相邻两下 Shift 的最大间隔（ms）；超过就重新数
const TL_MK_TAP_COUNT = 3;
let tlMkTaps = [];
let tlMkDef = null;
// 主窗唯一宿主：日程编辑弹窗「备注」栏 #tlEvFNotes。host 决定选区读取与插入目标。
let tlMkHostEl = null;
// 无选区时从当前行列出的候选：点选后再开对应表单；⛔与 TL_MK_DEFS 清单混在一起会失去预填值。
let tlMkLineHitsCache = [];
let tlMkReplaceTarget = null;
function tlMkInput() { return tlMkHostEl || document.getElementById('tlEvFNotes'); }

function tlMkResetTaps() { tlMkTaps = []; }
// 只数 keydown（keyup 不算），长按产生的自动重复也不数 —— 否则按住 Shift 就直接弹菜单。
function tlMkTap(now) {
  if (tlMkTaps.length && now - tlMkTaps[tlMkTaps.length - 1] > TL_MK_TAP_GAP) tlMkTaps = [];
  tlMkTaps.push(now);
  if (tlMkTaps.length < TL_MK_TAP_COUNT) return false;
  tlMkTaps = [];
  return true;
}
function tlMkOv() { return document.getElementById('tlMkOv'); }
function tlMkIsOpen() { const ov = tlMkOv(); return !!(ov && ov.classList.contains('show')); }
function tlMkSetOpen(open) {
  const ov = tlMkOv();
  if (!ov) return;
  ov.classList.toggle('show', !!open);
  ov.setAttribute('aria-hidden', open ? 'false' : 'true');
}
function tlMkSelectedText() {
  const inp = tlMkInput();
  if (!inp || typeof inp.selectionStart !== 'number' || typeof inp.selectionEnd !== 'number') return '';
  return inp.value.slice(inp.selectionStart, inp.selectionEnd);
}
function tlMkRememberReplaceTarget(input, start, end, original) {
  tlMkReplaceTarget = input && Number.isInteger(start) && Number.isInteger(end)
    ? { input, start, end, original } : null;
}
function tlMkPad2(n) { return String(n).padStart(2, '0'); }
// datetime-local 的 value 口径＝本机时间 YYYY-MM-DDTHH:mm（不含秒）；生成 [[alert:]] 时转为空格并移除时间冒号。
function tlMkInputDateTime(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + tlMkPad2(d.getMonth() + 1) + '-' + tlMkPad2(d.getDate()) +
    'T' + tlMkPad2(d.getHours()) + ':' + tlMkPad2(d.getMinutes());
}
function tlMkClose(refocus) {
  tlMkSetOpen(false);
  tlMkDef = null;
  tlMkResetTaps();
  if (refocus) { const inp = tlMkInput(); if (inp) inp.focus(); }
  tlMkHostEl = null;
  tlMkLineHitsCache = [];
  tlMkReplaceTarget = null;
}
function tlMkFieldInput(f) {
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
function tlMkFieldSelect(f, key, options, def) {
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
function tlMkBoolFieldState(el) {
  return el && el.checked ? 'true' : 'false';
}
function tlMkBoolField(f) {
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
  const sync = () => { state.textContent = tlMkBoolFieldState(el); };
  el.addEventListener('change', sync);        // 原生 checkbox：浏览器自己 toggle，这里只同步旁注
  sync();
  label.appendChild(el);
  label.appendChild(state);
  return label;
}
// bool 参数归一：空值一律回落到该字段 def，与「指令省略该参数」的渲染语义一致。
function tlMkBoolValue(def, key, raw) {
  const f = (def && def.fields || []).find((x) => x.key === key);
  const dv = f ? (typeof f.def === 'function' ? f.def() : String(f.def == null ? 'false' : f.def)) : 'false';
  const s = raw == null ? '' : String(raw);
  if (!s) return dv;
  return (s === 'true' || s === 'on' || s === '1') ? 'true' : 'false';
}
function tlMkAlertScheduleField(f, ctl) {
  const box = document.createElement('div');
  box.className = 'nm-schedule';
  const mode = tlMkFieldSelect(f, f.key + 'Mode', [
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
  tlMkSyncAlertSchedule();
}
function tlMkSyncAlertSchedule() {
  const mode = document.getElementById('nmf_scheduleMode');
  const date = document.getElementById('nmf_scheduleDate');
  if (!mode || !date) return;
  const dateWrap = date.parentElement;
  if (dateWrap) dateWrap.hidden = ['everyday', 'weekdays', 'selected-days'].includes(mode.value);
  const days = mode.parentElement && mode.parentElement.querySelector('.nm-schedule-days');
  if (days) days.hidden = mode.value !== 'selected-days';
}
function tlMkApplyPreset(def, preset) {
  if (!preset) return;
  Object.keys(preset).forEach((key) => {
    if (preset[key] == null) return;
    const el = document.getElementById('nmf_' + key);
    if (!el) return;
    if (el.dataset && el.dataset.bool === '1') {
      el.checked = tlMkBoolValue(def, key, preset[key]) === 'true';
      const state = el.parentElement && el.parentElement.querySelector('.nm-bool-state');
      if (state) state.textContent = tlMkBoolFieldState(el);
      return;
    }
    el.value = String(preset[key]);
  });
  // alert-schedule 没有 #nmf_<key> 本体：把「YYYY-MM-DD HHmm / everyday HHmm / …」摊回Mode/Date/Time/Day 子栏。
  def.fields.forEach((f) => {
    if (f.type !== 'alert-schedule') return;
    const p = tlMkParseAlertSchedule(preset[f.key]);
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
    tlMkSyncAlertSchedule();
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
async function tlMkShowForm(def, preset, reference) {
  tlMkDef = def;
  const list = document.getElementById('tlMkList');
  const form = document.getElementById('tlMkForm');
  const title = document.getElementById('tlMkTitle');
  const back = document.getElementById('tlMkBackButton');
  const ins = document.getElementById('tlMkInsert');
  if (!list || !form || !title || !back || !ins) return;
  const nameChoices = def.fields.some((f) => f.type === 'gp-name' || f.type === 'name-pick')
    ? await tlMkLoadGpNameChoices() : null;
  title.textContent = def.label + ' — 填写内容';
  list.hidden = true;
  list.textContent = '';
  form.hidden = false;
  form.textContent = '';
  def.fields.forEach((f) => {
    const row = document.createElement('div');
    row.className = 'nm-row';
    row.setAttribute('data-nm-field', f.key);
    const label = document.createElement('span');
    label.className = 'nm-label';
    label.textContent = f.label;
    row.appendChild(label);
    const ctl = document.createElement('span');
    ctl.className = 'nm-ctl';
    if (f.type === 'interval') {
      const num = tlMkFieldInput({ ...f, type: 'number', key: f.numKey, def: f.defNum });
      num.classList.add('nm-num');
      ctl.appendChild(num);
      ctl.appendChild(tlMkFieldSelect(f, f.unitKey, f.options, f.defUnit));
    } else if (f.type === 'select') {
      ctl.appendChild(tlMkFieldSelect(f, f.key, f.options, f.def));
    } else if (f.type === 'bool') {
      ctl.appendChild(tlMkBoolField(f));
    } else if (f.type === 'alert-schedule') {
      tlMkAlertScheduleField(f, ctl);
    } else if (f.type === 'gp-name') {
      const kindSel = form.querySelector('#nmf_kind');
      const initialKind = preset && preset.kind ? String(preset.kind) : (f.gpKind || (kindSel ? kindSel.value : 'NAME'));
      ctl.appendChild(tlMkGpNameControl(f, initialKind, nameChoices));
    } else if (f.type === 'name-pick') {
      ctl.appendChild(tlMkNamePickControl(f, (nameChoices && nameChoices[f.gpKind || 'NAME']) || []));
    } else if (f.type === 'sticky-pick') {
      ctl.appendChild(tlMkStickyTitleControl(f));
    } else {
      const el = tlMkFieldInput(f);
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
        ctl.appendChild(tlMkGpNameControl(nameField, kindSel.value, nameChoices));
        tlMkUpdatePreview();
      });
    }
  }
  tlMkSyncAlertSchedule();
  tlMkApplyPreset(def, preset);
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
  tlMkUpdatePreview();
  const first = form.querySelector('textarea, input:not([hidden]), select');
  if (first) first.focus();
}
function tlMkShowList() {
  tlMkDef = null;
  tlMkLineHitsCache = [];
  tlMkReplaceTarget = null;
  const list = document.getElementById('tlMkList');
  const form = document.getElementById('tlMkForm');
  const preview = document.getElementById('tlMkPreview');
  const title = document.getElementById('tlMkTitle');
  const back = document.getElementById('tlMkBackButton');
  const ins = document.getElementById('tlMkInsert');
  if (!list || !form) return;
  if (title) title.textContent = '⌨ 插入标示／Markdown';
  form.hidden = true;
  form.textContent = '';
  if (preview) preview.hidden = true;
  if (back) back.hidden = true;
  if (ins) ins.hidden = true;
  list.hidden = false;
  list.textContent = '';
  TL_MK_DEFS.forEach((d) => {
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
}
function tlMkReadValues(def) {
  const values = {};
  const errors = [];
  const read = (key, trim) => {
    const el = document.getElementById('nmf_' + key);
    const value = el ? String(el.value == null ? '' : el.value) : '';
    return trim === false ? value : value.trim();
  };
  def.fields.forEach((f) => {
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
function tlMkUpdatePreview() {
  const box = document.getElementById('tlMkPreview');
  const ins = document.getElementById('tlMkInsert');
  if (!box || !tlMkDef) return;
  box.hidden = false;
  const r = tlMkReadValues(tlMkDef);
  if (r.ok) {
    box.classList.remove('is-error');
    box.textContent = '将插入：' + tlMkDef.build(r.values);
  } else {
    box.classList.add('is-error');
    box.textContent = r.errors[0];
  }
  if (ins) ins.disabled = !r.ok;
}
function tlMkInsertAtCursor(text, block, target) {
  const inp = target ? target.input : tlMkInput();
  if (!inp) return false;
  const source = String(inp.value == null ? '' : inp.value);
  const s = target ? target.start : (typeof inp.selectionStart === 'number' ? inp.selectionStart : source.length);
  const e = target ? target.end : (typeof inp.selectionEnd === 'number' ? inp.selectionEnd : s);
  if (target && (inp !== tlMkInput() || source.slice(s, e) !== target.original)) return 'stale';
  const before = source.slice(0, s), after = source.slice(e);
  const leading = block && before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
  const trailing = block && after && !after.startsWith('\n\n') ? (after.startsWith('\n') ? '\n' : '\n\n') : '';
  const insertion = leading + text + trailing;
  inp.value = before + insertion + after;
  const caret = s + insertion.length - trailing.length;
  try { inp.setSelectionRange(caret, caret); } catch (_) { /* 焦点在别处时 setSelectionRange 可能抛错，内容已写进，不影响 */ }
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}
// 🆕 清单态的项目集合：tlMkDef 非 null＝已进表单，list.hidden＝清单被收进表单背后，
//    两种情况都返回空数组 → 方向键交还给控件本身，绝不抢。
function tlMkListItems() {
  const list = document.getElementById('tlMkList');
  if (!list || tlMkDef || list.hidden) return [];
  return Array.from(list.querySelectorAll('.nm-item'));
}
// dir=+1／-1；焦点不在项目上（刚开菜单、或焦点在「取消」钮）时＝从首／末项进场。
function tlMkStepItem(dir) {
  const items = tlMkListItems();
  if (!items.length) return false;
  const active = document.activeElement;
  const cur = items.indexOf(active && active.closest ? active.closest('.nm-item') : null);
  const len = items.length;
  const next = cur < 0 ? (dir > 0 ? 0 : len - 1) : (cur + dir + len) % len;
  items[next].focus();
  return true;
}
function tlMkFocusFirstItem() {
  const items = tlMkListItems();
  if (items.length) items[0].focus();
}
// ★ 2026-12-06：没有框选时，以游标所在「行」为感知对象（两处编辑器共用 tlMkInput）。
//   同时回传该行在全文中的起止偏移，行级选单点选后要把该 token 设为选区，确认时才能真正「取代」它。
function tlMkCurrentLineRange() {
  const inp = tlMkInput();
  if (!inp || typeof inp.selectionStart !== 'number') return { text: '', start: 0, end: 0 };
  const pos = inp.selectionStart;
  const value = String(inp.value == null ? '' : inp.value);
  const start = value.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
  let end = value.indexOf('\n', pos);
  if (end < 0) end = value.length;
  return { text: value.slice(start, end), start: start, end: end };
}
function tlMkCurrentLineText() {
  return tlMkCurrentLineRange().text;
}
// 扫该行所有「可格式化标示」：{...} 指令与 [[...]] 标记；保留栏位有专属表单者，同一个 token 去重。
function tlMkLineHits() {
  const range = tlMkCurrentLineRange();
  const line = range.text;
  const out = [];
  const seen = new Set();
  const re = /\{[^{}\n]*\}|\[\[[^\]\n]*\]\]/g;
  let m;
  while ((m = re.exec(line)) !== null) {
    const token = m[0];
    const hit = tlMkDetectFromSelection(token);
    if (!hit || !hit.def || !hit.def.id) continue;
    const key = hit.def.id + '\u0000' + token;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ def: hit.def, preset: hit.preset || {}, token: token,
      start: range.start + m.index, end: range.start + m.index + token.length });
  }
  return out;
}
// 一行有多个可编辑标示时，沿用清单浮层列出「表单名 + 原文 token」让使用者自己挑。
function tlMkShowLinePicks(hits) {
  const ov = tlMkOv();
  const list = document.getElementById('tlMkList');
  const form = document.getElementById('tlMkForm');
  const preview = document.getElementById('tlMkPreview');
  const title = document.getElementById('tlMkTitle');
  const back = document.getElementById('tlMkBackButton');
  const ins = document.getElementById('tlMkInsert');
  if (!ov || !list) return;
  tlMkDef = null;
  tlMkLineHitsCache = hits || [];
  if (form) { form.hidden = true; form.textContent = ''; }
  if (preview) preview.hidden = true;
  if (back) back.hidden = true;
  if (ins) ins.hidden = true;
  if (title) title.textContent = '此行找到 ' + tlMkLineHitsCache.length + ' 个可编辑标示，请选择';
  list.hidden = false;
  list.textContent = '';
  const head = document.createElement('div');
  head.className = 'nm-line-picks-head';
  head.textContent = '点选要编辑的那一个（确认后取代原文标示）：';
  list.appendChild(head);
  tlMkLineHitsCache.forEach((h, i) => {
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
  tlMkSetOpen(true);
  tlMkFocusFirstItem();
}
// 感知命中后的共同开表单流程：TERM 属性只当参照、不预填，避免保存时把别处定义复制过来。
async function tlMkOpenDetected(hit) {
  const ov = tlMkOv();
  if (!ov || !hit || !hit.def) return;
  const preset = hit.preset || {};
  let reference = null;
  if (hit.def.id === 'term' && preset.term) {
    try {
      const a = tlMkApi();
      if (typeof a.termReference === 'function') {
        const found = await a.termReference(String(preset.term));
        if (found) {
          reference = {};
          ['def', 'domain', 'release', 'parent'].forEach((k) => {
            const raw = found[k];
            const best = Array.isArray(raw)
              ? raw.map((v) => String(v == null ? '' : v).trim()).filter(Boolean).sort((x, y) => y.length - x.length)[0]
              : String(raw == null ? '' : raw).trim();
            if (best) reference[k] = best;
          });
        }
      }
    } catch (_) { /* 字典读取失败不影响表单，仍可用选区自带值 */ }
  }
  tlMkSetOpen(true);
  await tlMkShowForm(hit.def, preset, reference);
  if (reference) {
    const title = document.getElementById('tlMkTitle');
    if (title) title.textContent += '（原有值仅作参照，留空＝不改动）';
  }
}
async function tlMkOpenList() {
  const ov = tlMkOv();
  if (!ov) return;
  tlMkReplaceTarget = null;
  // 🆕 选区辨认：选中现成花刮号指令时，直接开对应表单并预填，不再要求先从清单挑一项。
  const inp = tlMkInput();
  const selectedStart = inp && typeof inp.selectionStart === 'number' ? inp.selectionStart : 0;
  const selectedEnd = inp && typeof inp.selectionEnd === 'number' ? inp.selectionEnd : selectedStart;
  let hit = tlMkDetectFromSelection(tlMkSelectedText());
  if (hit && hit.def) {
    tlMkRememberReplaceTarget(inp, selectedStart, selectedEnd, inp.value.slice(selectedStart, selectedEnd));
  }
  // ★ 2026-12-06：没有框选时改以游标所在行感知；多个可编辑标示先开选择清单。
  if (!hit || !hit.def) {
    const hits = tlMkLineHits();
    if (hits.length > 1) { tlMkShowLinePicks(hits); return; }
    if (hits.length === 1) {
      hit = hits[0];
      tlMkRememberReplaceTarget(inp, hit.start, hit.end, hit.token);
    }
  }
  if (hit && hit.def) {
    await tlMkOpenDetected(hit);
    return;
  }
  tlMkShowList();
  tlMkSetOpen(true);
  // 🆕 焦点必须等浮层显示后才给（display:none 时 focus() 是空操作）。
  //    编辑框的游标与选区不会因焦点转移而丢，插入位置照旧走 selectionStart／End。
  tlMkFocusFirstItem();
}
function tlMkDoInsert() {
  if (!tlMkDef) return;
  const r = tlMkReadValues(tlMkDef);
  if (!r.ok) { tlMkUpdatePreview(); return; }
  const text = tlMkDef.build(r.values);
  const inserted = tlMkInsertAtCursor(text, tlMkDef.block, tlMkReplaceTarget);
  if (inserted !== true) {
    tlMkToast(inserted === 'stale'
      ? '待替换标示已变化，请重新开启快捷插字；原文未修改'
      : '找不到编辑框，未插入', true);
    return;
  }
  const label = tlMkDef.label;
  tlMkClose(true);
  tlMkToast('已插入 ' + label);
}
async function tlMkEnsureBlockMode() {
  // 主窗「备注」栏本身就是 Markdown 原文 textarea，不存在 checkbox／表格网格模式切换。
  return true;
}
// ★ 2026-12-06：浮层键盘处理抽成具名函数，textarea 的 Enter／Shift+Enter 纯换行，绝不触发「插入」。
//   ⛔原逻辑只排 BUTTON，导致 enum 列举项目、代码块等 textarea 一按 Enter 就关闭浮层，无法输入多笔。
function tlMkOnKeydown(e) {
  if (e.isComposing || e.keyCode === 229) return;   // IME 组字中的 Enter 属于输入法
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); tlMkClose(true); return; }
  const t = e.target;
  if (e.key === 'Enter' && t && t.tagName !== 'BUTTON' && t.tagName !== 'TEXTAREA') {
    e.preventDefault(); e.stopPropagation(); tlMkDoInsert();
  }
}
function tlMkOpenFor(input) {
  const inp = typeof input === 'string' ? document.getElementById(input) : input;
  if (!inp) return;
  tlMkHostEl = inp;
  tlMkOpenList();
}
window.tlMkOpenFor = tlMkOpenFor;

// ============================================================
// 🆕 三下 Shift 叫出菜单：各 Markdown 编辑框共用同一浮层与插入逻辑。
(function bindTlMkDialog() {
  const ov = tlMkOv();
  if (!ov) return;
  const inputs = Array.from(document.querySelectorAll('[data-tl-quick-insert-target]'));
  const defaultInput = document.getElementById('tlEvFNotes');
  if (defaultInput && inputs.indexOf(defaultInput) < 0) inputs.push(defaultInput);
  inputs.forEach((input) => {
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;   // IME 组字中的 Shift 不算
      if (e.key === 'Shift') {
        if (!e.repeat && tlMkTap(e.timeStamp)) {
          tlMkHostEl = input;
          tlMkOpenList();
        }
        return;
      }
      tlMkResetTaps();   // 中间夹了别的键＝不是「连按三下 Shift」，重新数
    }, true);
  });
  document.querySelectorAll('[data-tl-quick-insert-for]').forEach((button) => {
    button.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      tlMkOpenFor(button.getAttribute('data-tl-quick-insert-for'));
    });
  });
  const list = document.getElementById('tlMkList');
  if (list) list.addEventListener('click', async (e) => {
    const item = e.target.closest('.nm-item');
    if (!item) return;
    e.stopPropagation();
    // ★ 当前行多标示的选择清单：按索引取回原文 token 与预填值，走同一套感知表单流程。
    const pickIdx = item.getAttribute('data-line-pick');
    if (pickIdx != null) {
      const picked = tlMkLineHitsCache[+pickIdx];
      if (picked) {
        // ★ 行级感知是「编辑」而非「另插一段」：先把该 token 设为选区，确认后 tlMkInsertAtCursor 会取代它。
        const inp = tlMkInput();
        tlMkRememberReplaceTarget(inp, picked.start, picked.end, picked.token);
        if (inp && typeof inp.setSelectionRange === 'function' &&
            Number.isInteger(picked.start) && Number.isInteger(picked.end)) {
          try { inp.setSelectionRange(picked.start, picked.end); } catch (_) { /* 焦点不在编辑框时仍保留原游标 */ }
        }
        await tlMkOpenDetected(picked);
      }
      return;
    }
    const def = TL_MK_DEFS.find((d) => d.id === item.getAttribute('data-marker'));
    if (def) {
      if (def.block && !(await tlMkEnsureBlockMode())) return;
      tlMkShowForm(def);
    }
  });
  ['input', 'change'].forEach((evt) => ov.addEventListener(evt, () => {
    tlMkSyncAlertSchedule();
    tlMkUpdatePreview();
  }));
  const ins = document.getElementById('tlMkInsert');
  if (ins) ins.addEventListener('click', (e) => { e.stopPropagation(); tlMkDoInsert(); });
  const back = document.getElementById('tlMkBackButton');
  if (back) back.addEventListener('click', (e) => { e.stopPropagation(); tlMkShowList(); tlMkFocusFirstItem(); });
  const cancel = document.getElementById('tlMkCancel');
  if (cancel) cancel.addEventListener('click', (e) => { e.stopPropagation(); tlMkClose(true); });
  ov.addEventListener('click', (e) => { if (e.target === ov) { e.stopPropagation(); tlMkClose(true); } });
  ov.addEventListener('pointerdown', (e) => e.stopPropagation());
  ov.addEventListener('dblclick', (e) => e.stopPropagation());
  ov.addEventListener('keydown', tlMkOnKeydown, true);
})();
// 日程编辑弹窗关闭时由 calendar-editor.js 调 tlMkClose(true)，避免浮层残留盖住下一次编辑。
window.tlMkClose = tlMkClose;
window.tlMkOpenList = tlMkOpenList;

