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
// 🆕 2026-12-29：参数栏位、组字、选区预设立即来自全端共享 GpDirectiveSchema（与属性调整框同一份表）
function tlMkSchemaBoolFields(kind) {
  const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || null;
  return S ? S.boolsOf(kind).map((p) => tlMkDirectiveBoolField(p.key, p.label, p.def)) : [];
}
function tlMkSchemaBuildBools(kind, v) {
  const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || null;
  return S ? S.buildBools(kind, v) : '';
}
function tlMkSchemaPresetBools(kind, attrs) {
  const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || null;
  return S ? S.presetBools(kind, attrs) : {};
}
function tlMkDirectivePatternField(kind, placeholder) {
  // 🆕 2026-12-29：{list}/{pmenu} 的 NAME／TERM／SCHEDULE 过滤栏统一带 ▼ 候选清单（保留自由输入与 * 通配）。
  return { key: 'pattern', label: '过滤条件（' + kind + '）', type: 'name-pick', gpKind: String(kind || 'NAME').toUpperCase(), forbid: '"}',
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
  // 🆕 2026-12-09：项目头字扩到 STICKY/SCHEDULE（与 {locate STICKY} 同口径，后面可接 DATE= / LINE=）。
  const re = /\b(TERM|NAME|STICKY|SCHEDULE)\s*=\s*(?:"([^"]*)"|'([^']*)'|“([^”]*)”|‘([^’]*)’|([^,\s}]+))/gi;
  const hits = [];
  let m;
  while ((m = re.exec(String(text == null ? '' : text))) !== null) {
    const raw = [m[2], m[3], m[4], m[5], m[6]].find((x) => x != null);
    const name = tlMkUnquoteEnumName(raw);
    if (name) hits.push({ kind: m[1].toUpperCase(), name: name, index: m.index, end: re.lastIndex });
  }
  const src = String(text == null ? '' : text);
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
// 🆕 2026-12-09：表单「每行一项」与组字共用的单行写法——日程项要带 DATE/LINE，⛔不可只写头字＋名称。
function tlMkEnumItemLine(it) {
  const k = String((it && it.kind) || 'TERM').toUpperCase();
  const q = (v) => tlMkDirectiveQuote(String(v == null ? '' : v));
  let s = k + '=' + q(it && it.name);
  if (k === 'STICKY' || k === 'SCHEDULE') {
    if (it && it.date) s += ' DATE=' + q(it.date);
    if (it && it.line) s += ' LINE=' + String(it.line);
  }
  return s;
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
    itemsText: items.map((it) => tlMkEnumItemLine(it)).join('\n'),
    layout: (lv === 'menu') ? 'menu' : ((lv === 'horizontal' || lv === 'h') ? 'horizontal' : 'vertical'),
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
// {menu} 内层还有完整花刮号指令，普通 /\{[^{}]*\}/ 会在第一颗内层 } 截断；单独做配对扫描。
function tlMkScanMenuToken(text) {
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
function tlMkMenuOwnAttr(raw, key) {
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
function tlMkDetectFromSelection(raw) {
  const fixed = tlMkProvisionalClose(raw);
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
  const menuToken = tlMkScanMenuToken(text);
  if (menuToken) tokens.push(menuToken);
  (text.match(/\{[^{}]*\}/g) || []).forEach((t) => { if (tokens.indexOf(t) < 0) tokens.push(t); });
  const token = tokens.find((t) => new RegExp('^\\{' + headRe + '\\b', 'i').test(t)) || tokens[0];
  if (!token) return tlMkDetectFromBracketSelection(text);
  const p = tlMkParseDirectiveAttrs(token);
  if (!p) return null;
  const bool = (k) => Object.prototype.hasOwnProperty.call(p.attrs, k) ? String(p.attrs[k]) : '';
  const headRaw = p.head.toLowerCase();
  const head = headAlias[headRaw] || headRaw;
  if (head === 'macro') {
    return { def: TL_MK_DEFS.find((d) => d.id === 'macro'), preset: { name: p.attrs.name || '' } };
  }
  // 🆕 {menu}：内层指令原文整段带入表单；raw 字段保留 { } 与引号形态，不重写用户写法。
  if (head === 'menu') {
    const def = TL_MK_DEFS.find((d) => d.id === 'menu');
    // ★ 未闭合时菜单项目原文用原始半截，⛔不把为识别临时补的右括号带进表单。
    const rawBody = fixed.unclosed
      ? fixed.original.replace(/^\{[ \t]*menu\b/i, '').trim()
      : String(p.body || '').trim();
    const ownBools = {};
    tlMkSchemaBoolFields('menu').forEach((f) => { ownBools[f.key] = tlMkMenuOwnAttr(fixed.original, f.key); });
    return def ? { def: def, preset: Object.assign({ raw: fixed.unclosed ? rawBody : tlMkMenuStripOwnTail(rawBody) }, ownBools), unclosed: fixed.unclosed } : null;
  }
  // ★ 2026-12-06：{NAME="X"} 是独立名称引用，不是 {include NAME=...}；主窗/VIEW 仅容 '{' 与 NAME 间半角空白、仍不认 '|NAME='。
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
    const schedWord = (p.kind === 'SCHEDULE' || p.kind === 'STICKY') ? p.kind : '';
    const hasSched = !!schedWord || Object.prototype.hasOwnProperty.call(p.attrs, 'schedule')
      || Object.prototype.hasOwnProperty.call(p.attrs, 'sticky');
    const kind = p.kind ? (schedWord ? 'SCHEDULE' : p.kind)
      : (hasSched ? 'SCHEDULE' : (Object.prototype.hasOwnProperty.call(p.attrs, 'term') ? 'TERM'
      : (Object.prototype.hasOwnProperty.call(p.attrs, 'picture') ? 'picture' : 'NAME')));
    const key = kind.toLowerCase();
    return { def: TL_MK_DEFS.find((d) => d.id === 'gp-include'),
      preset: { kind, name: p.attrs[key] || p.attrs.sticky || p.attrs.schedule || '',
        date: p.attrs.date || '', headWord: schedWord || (p.attrs.sticky ? 'STICKY' : 'SCHEDULE'),
        ...tlMkSchemaPresetBools('include', p.attrs) } };
  }
  if (head === 'whereuse') {
    const kind = p.kind || (Object.prototype.hasOwnProperty.call(p.attrs, 'term') ? 'TERM'
      : (Object.prototype.hasOwnProperty.call(p.attrs, 'name') ? 'NAME' : 'TEXT'));
    return { def: TL_MK_DEFS.find((d) => d.id === 'whereuse'),
      preset: { kind, pattern: p.attrs[kind.toLowerCase()] || '', ...tlMkSchemaPresetBools('whereuse', p.attrs) } };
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
    const preset = { pattern: p.attrs[patternKey] || '', ...tlMkSchemaPresetBools(head + ':' + kind, p.attrs) };
    if (head === 'list' && kind === 'SCHEDULE') preset.headWord = schedWord || 'SCHEDULE';
    else if (head === 'pmenu' && kind === 'TERM') preset.all = bool('all');
    return { def: TL_MK_DEFS.find((d) => d.id === id), preset };
  }
  if (head === 'locate') {
    // 🆕 2026-12-27：{locate NAME="X"} / {locate TERM="X"} → 同一 locate 表单，定位类型下拉自动切换。
    //   STICKY/SCHEDULE 仍走三栏，保留原文头字；NAME/TERM 忽略附带 DATE/LINE（与渲染层同口径）。
    const nameVal = p.attrs.name || '';
    const termVal = p.attrs.term || '';
    const locateKind = nameVal ? 'NAME' : (termVal ? 'TERM'
      : (Object.prototype.hasOwnProperty.call(p.attrs, 'schedule') ? 'SCHEDULE' : 'STICKY'));
    return { def: TL_MK_DEFS.find((d) => d.id === 'locate'),
      preset: { locateKind: locateKind, headWord: locateKind, name: nameVal || termVal,
        sticky: p.attrs.sticky || p.attrs.schedule || '',
        date: p.attrs.date || tlMkInputDateTime(Date.now()).slice(0, 10),
        line: p.attrs.line || '1' } };
  }
  if (head === 'breakdown') {
    return { def: TL_MK_DEFS.find((d) => d.id === 'breakdown'),
      preset: { term: p.attrs.term || '', ...tlMkSchemaPresetBools('breakdown', p.attrs) } };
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
    const res = { NAME: (out && out.NAME) || [], TERM: (out && out.TERM) || [], MACRO: (out && out.MACRO) || [],
      // 🆕 2026-12-27：locate TERM 只列「围栏设定中有 TERM」的术语，与 tlJumpToGpTerm 同口径。
      LOCATE_TERM: (out && out.LOCATE_TERM) || [] };
    try {
      if (typeof a.fencedTermChoices === 'function') {
        const fenced = await a.fencedTermChoices();
        if (Array.isArray(fenced)) res.LOCATE_TERM = fenced;
      }
    } catch (_) { /* 回退既有候选池，仍可手输 */ }
    return res;
  } catch (_) {
    return { NAME: [], TERM: [], MACRO: [], LOCATE_TERM: [] };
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
// 🆕 2026-12-09：开窗逻辑抽成共用函数——{enum} 的「名称」栏（TERM/NAME 池）走同一口径，⛔不另写一份。
function tlMkOpenNamePicks(wrap, input, choices) {
  const old = wrap.querySelector('.gp-return-name-picks');
  if (old && old.parentNode) old.parentNode.removeChild(old);
  const needle = tlMkApi().normTitle(String(input.value || '').replace(/\*/g, '').trim());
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
      tlMkUpdatePreview();
    });
    box.appendChild(b);
  });
  wrap.appendChild(box);
}
function tlMkNamePickControl(f, choices) {
  const wrap = document.createElement('span');
  wrap.className = 'nm-name-pick gp-return-name-field';
  const input = tlMkFieldInput(f);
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
    if (pool === 'TEXT') { tlMkToast('TEXT 文字查询可自由输入 * 关键字', false); return; }
    if (pool === 'SCHEDULE' || pool === 'STICKY') {
      let cands = [];
      try { cands = await tlMkApi().locateCandidates(input.value); } catch (_) { cands = []; }
      if (!cands.length) { tlMkToast('找不到符合的日程名称', true); return; }
      tlMkApi().showLocatePicks(wrap, input, null, cands, () => tlMkUpdatePreview());
      return;
    }
    const list = (choices && choices[pool]) || (Array.isArray(choices) ? choices : []);
    tlMkOpenNamePicks(wrap, input, list);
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
// ============================================================
// 🆕 2026-12-09：{enum} 的「选单式枚举项目编辑器」——类型＋名称（带下拉）＋日期＋行号，可加入／可删除。
//   ★ 真值仍然只写进隐藏的 #nmf_items（每行一项，tlMkEnumItemLine 口径），
//     所以 def 的 check／build／tlMkReadValues 一行都不用改，⛔不要另开一条取值链。
//   ★ 名称下拉按类型分池：TERM/NAME → tlMkLoadGpNameChoices()；STICKY/SCHEDULE → locateCandidates（点选连日期一起带入）。
const TL_MK_ENUM_KINDS = [
  ['TERM', '\u{1F4D6} 术语'], ['NAME', '{ } 名称'],
  ['STICKY', '\u{1F4C5} STICKY'], ['SCHEDULE', '\u{1F4C5} SCHEDULE']
];
// 🆕 2026-12-09：清单列用短标签——STICKY/SCHEDULE 等价，⛔不必在窄列里写「日程（SCHEDULE）」把名称挤掉。
function tlMkEnumKindShort(kind) {
  const k = String(kind || 'TERM').toUpperCase();
  return k === 'TERM' ? '\u{1F4D6} 术语' : (k === 'NAME' ? '{ } 名称' : '\u{1F4C5} 日程');
}
// 预设写回 #nmf_items 之后要重画清单：tlMkShowForm 在 tlMkApplyPreset 之后统一调用。
const tlMkEnumSyncers = [];
function tlMkEnumItemsControl(f, nameChoices) {
  const wrap = document.createElement('span');
  wrap.className = 'nm-enum-items';
  const hidden = tlMkFieldInput({ ...f, type: 'textarea' });   // #nmf_items：check/build 的唯一真值
  hidden.hidden = true;
  hidden.classList.add('nm-enum-hidden');
  wrap.appendChild(hidden);

  const list = document.createElement('ul');
  list.className = 'nm-enum-list';
  wrap.appendChild(list);

  const add = document.createElement('div');
  add.className = 'nm-enum-add';
  const kindSel = tlMkFieldSelect(f, 'enumKind', TL_MK_ENUM_KINDS, 'TERM');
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

  const readSpecs = () => tlMkParseEnumItemsText(hidden.value);
  const writeSpecs = (items) => {
    hidden.value = (items || []).map((it) => tlMkEnumItemLine(it)).join('\n');
    renderList();
    tlMkUpdatePreview();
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
      k.textContent = tlMkEnumKindShort(it.kind);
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
      try { cands = await tlMkApi().locateCandidates(nameInput.value); } catch (_) { cands = []; }
      if (!cands.length) { tlMkToast('找不到符合的日程名称', true); return; }
      // ★ 与 {locate} 表单同一套候选窗：点选会把「名称＋日期」一起回填（用户要求）。
      tlMkApi().showLocatePicks(nameField, nameInput, dateInput, cands, () => tlMkUpdatePreview());
      return;
    }
    tlMkOpenNamePicks(nameField, nameInput, (nameChoices && nameChoices[kind]) || []);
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
    if (!name) { tlMkToast('请先填名称（或从 ▼ 清单挑一个）', true); nameInput.focus(); return; }
    const sched = kind === 'STICKY' || kind === 'SCHEDULE';
    const date = String(dateInput.value || '').trim();
    const isViewName = !!(window.GpDirectiveSchema && typeof window.GpDirectiveSchema.isViewScheduleName === 'function' && window.GpDirectiveSchema.isViewScheduleName(name));
    if (sched && !isViewName && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      tlMkToast('日程项目的日期请填 YYYY-MM-DD（从 ▼ 清单挑会自动带入）', true);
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
  // 新增列按 Enter ＝「加入项目」（⛔不是插入整段指令；tlMkOnKeydown 已对 .nm-enum-add 让位）。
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
  tlMkEnumSyncers.push(renderList);
  return wrap;
}
// ============================================================
// 🆕 2026-12-29：{menu} 快捷插字表单——直接比照「属性调整框」的菜单项编辑器：
//   逐项「标签输入 ＋ 指令原文预览 ＋ ✎ 指令 ＋ ✕」、新增列「标签 ＋ 指令原文 ＋ ＋ 加入」，
//   ⛔不用名称池当标签下拉。真值仍写隐藏 #nmf_raw（check/build 唯一真值，⛔不改取值链）。
//   非标准旧写法（如 "花"）原样保留可改可删、不改写。
// 🆕 2026-12-30：✎ 指令 改为打开完整参数子窗体（与「属性调整」同口径），⛔不再行内裸输原文。
let tlMkSubReturn = null;                       // 子窗体取消/Esc 时返回外层 {menu} 表单的钩子
let tlMkMenuAddDraft = { label: '', dir: '' };  // 新增行草稿，跨子窗体保留
function tlMkMenuQuoteLabel(v) {
  const s = String(v == null ? '' : v);
  if (s.indexOf('"') >= 0 && s.indexOf("'") < 0) return "'" + s + "'";
  if (s.indexOf('"') >= 0 && s.indexOf("'") >= 0) return '\u201C' + s + '\u201D';
  return '"' + s + '"';
}
function tlMkMenuStripQuote(v) {
  const s = String(v == null ? '' : v).trim();
  const m = s.match(/^(["'\u201C\u2018])([\s\S]*)(["'\u201D\u2019])$/);
  if (!m) return s;
  const pair = (m[1] === '\u201C' && m[3] === '\u201D') || (m[1] === '\u2018' && m[3] === '\u2019') || m[1] === m[3];
  return pair ? m[2].trim() : s;
}
function tlMkMenuReQuote(oldPrefix, clean) {
  const s = String(oldPrefix || '').trim();
  if (s === clean) return clean;   // 原本无引号 → 维持无引号写法
  const m = s.match(/^(["'\u201C\u2018])([\s\S]*)(["'\u201D\u2019])$/);
  if (m && ((m[1] === '\u201C' && m[3] === '\u201D') || (m[1] === '\u2018' && m[3] === '\u2019') || m[1] === m[3])) {
    return m[1] + clean + m[3];    // 沿用原引号种类
  }
  return /[\s=]/.test(clean) ? tlMkMenuQuoteLabel(clean) : clean;
}
// ══ 🆕 2027-01-01：本地兜底版（与 view-sticky-rules.js 同口径逐字一致）══
//   用户环境曾出现 vsr 旧缓存钉死（表单 1 项+预览不缩进而 desktop-note.js 已新）——
//   ⛔不再依赖 vsr 的 window 导出：window 上有新版就用新版，没有就走本地同款。
function tlMkMenuItemsScanLocal(raw) {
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
// ★ menu 自身尾部参数（showDirective/folded/emoji/emojiOpen/caption）由表单字段与通用栏重建，
//   ⛔不能再留在「菜单项目」raw 里，否则 build 后尾部参数重复出现两次。
function tlMkMenuStripOwnTail(rawBody) {
  const scanFn = (typeof window !== 'undefined' && typeof window.gpMenuItemsScan === 'function')
    ? window.gpMenuItemsScan : tlMkMenuItemsScanLocal;
  const s = String(rawBody == null ? '' : rawBody).trim();
  const sc = typeof scanFn === 'function' ? scanFn(s) : null;
  if (!sc || !sc.tail || !sc.items || !sc.items.length) return s;
  // tail 必须全是 key=value 参数才剥；含裸文本时宁可保留原样，⛔丢字。
  if (!/^(?:[A-Za-z_][\w-]*\s*=\s*(?:"[^"]*"|'[^']*'|\u201C[^\u201D]*\u201D|\u2018[^\u2019]*\u2018|[^\s}]+)\s*)+$/.test(sc.tail)) return s;
  const pos = s.lastIndexOf(sc.tail);
  return pos < 0 ? s : s.slice(0, pos).trim();
}
function tlMkPrettyDirectiveLocal(text) {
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
//   按嵌套缩进显示 —— 与属性抽屉两栏同口径（tlMkPrettyDirectiveLocal），纯显示层。
//   ★ 复用同一口径：⛔不改原节点的 textContent（全应用解析/写回定位都读它当「原文」），
//     改为并列一个 pretty 镜像元素（.gp-include-directive-pretty / .gp-exec-directive-code-pretty），
//     原节点加 data-gp-pretty-raw 由 CSS 隐藏（原文仍留在 DOM）。读取点零改动。
//   本文件被主窗/便利贴/独立窗体/LITE(vsr.js) 全部加载 → 单点实现；MutationObserver 只认新增的相关节点。
function gpPrettySyncExecCode(exec) {
  if (!exec || !exec.parentNode) return;
  const doc = exec.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return;
  const raw = String(exec.textContent || '');
  const pretty = tlMkPrettyDirectiveLocal(raw);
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
    const pretty = tlMkPrettyDirectiveLocal(raw);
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
  const a = tlMkPrettyDirectiveLocal(String(srcRaw.textContent || '').trim());
  const b = tlMkPrettyDirectiveLocal(String(execRaw.textContent || ''));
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
  const prettySrc = tlMkPrettyDirectiveLocal(rawSrc);
  const prettyOut = tlMkPrettyDirectiveLocal(text);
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
function gpGpDrawerHydrate(root) {
  const scope = root && root.querySelectorAll ? root : document;
  if (!scope || !scope.querySelectorAll) return;
  gpEmojiApplyFold(scope);
  gpGpFoldMemApply(scope);
  const boxes = Array.prototype.slice.call(scope.querySelectorAll('.gp-include-box') || []);
  const state = gpDrawerStateRead();
  boxes.forEach((box, ord) => {
    const drawer = box.querySelector ? box.querySelector('.gp-param-drawer') : null;
    if (!drawer || drawer.getAttribute('data-gp-drawer-hydrated') === '1') return;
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
  const dirHtml = '<div class="gp-include-directive">' + D.esc(directive || '') + '</div>' + gpGpExecDirectiveHtml(showDirective);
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

function tlMkParseMenuItemsText(raw) {
  // 🆕 2027-01-01：先走 gpMenuItemsScan 字符扫描（单行多项/嵌套指令/中文引号，与 calendar-editor
  //   tlParseMenuToken 同口径）——build 插入时把多行压成单行，旧逐行解析读不回自己的单行输出；
  //   ⛔sc.tail 是 menu 自身参数、由表单字段/build 重建，绝不拼回最后一项 directive（否则尾部重复）。
  //   扫描不出任何项（裸标签等非标准写法）才回退旧逐行口径，⛔改非标准片段的保留行为。
  const scanFn = (typeof window !== 'undefined' && typeof window.gpMenuItemsScan === 'function') ? window.gpMenuItemsScan : tlMkMenuItemsScanLocal;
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
    if (m) out.push({ label: tlMkMenuStripQuote(m[1]), quote: m[1].trim(), directive: m[2].trim(), raw: s });
    else out.push({ label: s, quote: '', directive: null, raw: s });   // 非标准片段：原样保留
  });
  return out;
}
function tlMkMenuItemsControl(f) {
  const wrap = document.createElement('span');
  wrap.className = 'nm-enum-items nm-menu-items';
  const hidden = tlMkFieldInput({ ...f, type: 'textarea' });   // #nmf_raw：check/build 的唯一真值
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
  addLabel.addEventListener('input', () => { tlMkMenuAddDraft.label = addLabel.value; });
  const addDir = document.createElement('input');
  addDir.type = 'text'; addDir.className = 'nm-menu-add-dir';
  addDir.placeholder = '指令原文（点 ▼ 选花指令框架，也可自行输入）';
  addDir.spellcheck = false; addDir.autocomplete = 'off';
  addDir.addEventListener('input', () => { tlMkMenuAddDraft.dir = addDir.value; });
  const addBtn = document.createElement('button');
  addBtn.type = 'button'; addBtn.className = 'nm-menu-add-btn';
  addBtn.textContent = '\uFF0B 加入';
  add.appendChild(addLabel);
  add.appendChild(window.GpDirectiveSchema ? window.GpDirectiveSchema.wrapDirectivePickInput(addDir) : addDir);
  add.appendChild(addBtn);
  wrap.appendChild(add);

  const readSpecs = () => tlMkParseMenuItemsText(hidden.value);
  const serialize = (items) => (items || []).map((it) =>
    (it && it.directive !== null && it.directive !== undefined)
      ? ((it.quote || tlMkMenuQuoteLabel(it.label)) + '=' + String(it.directive || '').replace(/\s*\n\s*/g, ' ').trim())
      : String((it && it.raw) || '')
  ).join('\n');
  const writeSpecs = (items) => {
    hidden.value = serialize(items);
    renderList();
    tlMkUpdatePreview();
  };
  const commitSilent = (items) => {
    hidden.value = serialize(items);
    tlMkUpdatePreview();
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
          const clean = tlMkMenuStripQuote(labelInput.value);
          live[idx].label = clean;
          live[idx].quote = tlMkMenuReQuote(live[idx].quote, clean);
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
        tlMkOpenMenuDirectiveEditor(String(cur.directive || ''), (newDir) => {
          const live = readSpecs();
          if (!live[idx]) return '';
          if (live[idx].directive === null) {
            const clean = tlMkMenuStripQuote(labelInput.value);
            live[idx].label = clean;
            live[idx].quote = tlMkMenuQuoteLabel(clean);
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
    if (!label) { tlMkToast('请先填菜单项标签', true); addLabel.focus(); return; }
    const dir = String(addDir.value || '').replace(/\s*\n\s*/g, ' ').trim();
    const clean = tlMkMenuStripQuote(label);
    const next = readSpecs();
    next.push({ label: clean, quote: tlMkMenuQuoteLabel(clean), directive: dir });
    writeSpecs(next);
    addLabel.value = ''; addDir.value = '';
    tlMkMenuAddDraft.label = ''; tlMkMenuAddDraft.dir = '';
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
  tlMkEnumSyncers.push(renderList);
  return wrap;
}
// 🆕 2026-12-09：{list SCHEDULE}／{list STICKY}、{locate STICKY}／{locate SCHEDULE} 两种写法通用——
//   选区反查时记下原文头字（tlMkShowForm 依 preset.headWord 设定），组字（预览/插入）时照原写法写回，
//   ⛔不要把用户写的 STICKY／SCHEDULE 改掉。菜单直接开表单（无 preset）时清空＝用默认写法。
let tlMkHeadWord = '';
function tlMkListDirectiveDef(kind, id, label) {
  // 🆕 2026-11-29：{list TERM onlyFenced=true} 只列有 TERM= 围栏详细说明者（NAME 无此概念，不加）。
  const isTerm = kind === 'TERM';
  const isSchedule = kind === 'SCHEDULE';
  const schemaKind = 'list:' + kind;
  const fields = [tlMkDirectivePatternField(kind)].concat(tlMkSchemaBoolFields(schemaKind));
  return {
    id: id, label: label, forbid: '"}', schemaKind: schemaKind,
    syntax: '{list ' + kind + '="*关键字*"' + (isTerm ? ' onlyFenced=true' : isSchedule ? ' onlySticky=true' : '') + ' showCount=true toMenu=false showDirective=true folded=false}',
    fields: fields,
    build: (v) => tlMkDirectiveBuild('list', (isSchedule && tlMkHeadWord) || kind, v.pattern, tlMkSchemaBuildBools(schemaKind, v))
  };
}
function tlMkPmenuDirectiveDef(kind, id, label) {
  const schemaKind = 'pmenu:' + kind;
  const fields = [tlMkDirectivePatternField(kind)];
  if (kind === 'TERM') fields.push(tlMkDirectiveBoolField('all', '含无围栏术语', 'false'));
  fields.push(...tlMkSchemaBoolFields(schemaKind));
  return {
    id: id, label: label, forbid: '"}', schemaKind: schemaKind,
    syntax: '{pmenu ' + kind + '="*关键字*"' + (kind === 'TERM' ? ' all=true' : '') + ' showDirective=true folded=false}',
    fields: fields,
    build: (v) => tlMkDirectiveBuild('pmenu', kind, v.pattern, tlMkSchemaBuildBools(schemaKind, v))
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
    id: 'gp-include', label: '📄 {include} 插入围栏内容', forbid: '"}', schemaKind: 'include',
    syntax: '{include NAME="名称" showLabel=true showDirective=false folded=true}\n{include SCHEDULE="日程标题" DATE="2026-08-31" showLabel=false showDirective=false folded=false}',
    fields: [
      { key: 'kind', label: '来源', type: 'select', def: 'NAME',
        options: [['NAME', 'NAME 围栏'], ['TERM', 'TERM 围栏'], ['SCHEDULE', '📅 SCHEDULE 日程事件'], ['picture', '图片（相对 calendar.md）']] },
      { key: 'name', label: '名称／路径', type: 'gp-name', required: true, forbid: '"}',
        placeholder: '要插入的围栏名称、术语、日程标题或图片档名' },
      { key: 'date', label: '日期（仅 SCHEDULE）', type: 'text', placeholder: 'YYYY-MM-DD，可留空' },
      ...tlMkSchemaBoolFields('include'),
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
      const datePart = (v.kind === 'SCHEDULE' && v.date) ? (' DATE=' + tlMkDirectiveQuote(v.date)) : '';
      return '{include ' + key + '=' + tlMkDirectiveQuote(v.name) + datePart +
        tlMkSchemaBuildBools('include', v) + '}';
    }
  },
  {
    id: 'macro', label: '🧩 {macro} 宏调用', forbid: '"}',
    syntax: '{macro name="宏名称"}',
    fields: [
      { key: 'name', label: '宏名称', type: 'macro-pick', required: true, forbid: '"}',
        placeholder: '输入或选择宏定义库中的名称' },
    ],
    build: (v) => '{macro name=' + tlMkDirectiveQuote(v.name) + '}'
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
    id: 'whereuse', label: '📍 {whereuse} 位置清单', forbid: '"}', schemaKind: 'whereuse',
    syntax: '{whereuse TEXT="*关键字*" showCount=false showDirective=true folded=false}',
    fields: [
      { key: 'kind', label: '搜寻类型', type: 'select', def: 'TEXT',
        options: [['TERM', 'TERM 术语'], ['NAME', 'NAME 名称'], ['TEXT', 'TEXT 文字']] },
      { key: 'pattern', label: '查询词', type: 'name-pick', gpKind: 'WHEREUSE', required: true, forbid: '"}',
        placeholder: '*关键字*（可用前后 * 通配；NAME／TERM 可点 ▼ 选）' },
      ...tlMkSchemaBoolFields('whereuse'),
    ],
    build: (v) => tlMkDirectiveBuild('whereuse', String(v.kind || 'TEXT').toUpperCase(), v.pattern,
      tlMkSchemaBuildBools('whereuse', v))
  },
  tlMkListDirectiveDef('NAME', 'gp-list-name', '📜 {list NAME} 名称清单'),
  tlMkListDirectiveDef('TERM', 'gp-list-term', '📖 {list TERM} 术语清单'),
  tlMkListDirectiveDef('SCHEDULE', 'gp-list-schedule', '📅 {list SCHEDULE} 日程清单'),
  tlMkPmenuDirectiveDef('NAME', 'gp-pmenu-name', '🔽 {pmenu NAME} 名称选单'),
  tlMkPmenuDirectiveDef('TERM', 'gp-pmenu-term', '📖🔽 {pmenu TERM} 术语选单'),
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
        def: () => tlMkInputDateTime(Date.now()).slice(0, 10), placeholder: 'YYYY-MM-DD' },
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
      const k = String(v.locateKind || tlMkHeadWord || 'STICKY').toUpperCase();
      tlMkHeadWord = k;
      if (k === 'NAME' || k === 'TERM') {
        return '{locate ' + k + '=' + tlMkDirectiveQuote(String(v.name || '').trim()) + '}';
      }
      return '{locate ' + k + '=' + tlMkDirectiveQuote(v.sticky) + ' DATE=' +
        tlMkDirectiveQuote(String(v.date || '').trim()) + ' LINE=' + (parseInt(v.line, 10) || 1) + '}';
    }
  },
  {
    id: 'breakdown', label: '🌳 {BREAKDOWN} 术语关系树', forbid: '"}', schemaKind: 'breakdown',
    syntax: '{BREAKDOWN TERM="术语" showCount=false showDirective=true folded=false}',
    fields: [
      { key: 'term', label: '术语', type: 'name-pick', gpKind: 'TERM', required: true, forbid: '"}',
        placeholder: '要展开父链＋子链的术语（双击或点 ▼ 从清单挑）' },
      ...tlMkSchemaBoolFields('breakdown'),
    ],
    build: (v) => tlMkDirectiveBuild('BREAKDOWN', 'TERM', v.term,
      tlMkSchemaBuildBools('breakdown', v))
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
      ...tlMkSchemaBoolFields('enum'),
    ],
    check: (v) => tlMkParseEnumItemsText(v.items).length ? '' : '至少要列一项 TERM= 或 NAME=',
    build: (v) => {
      const items = tlMkParseEnumItemsText(v.items);
      // 🆕 2026-12-09：日程项要连 DATE/LINE 一起组字，⛔不可只留头字＋名称。
      const head = items.map((it) => tlMkEnumItemLine(it)).join(',');
      return '{enum ' + head + ' layout=' + String(v.layout || 'vertical') + ' action=' +
        String(v.action || 'show') + tlMkSchemaBuildBools('enum', v) + '}';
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
      ...tlMkSchemaBoolFields('menu'),
    ],
    check: (v) => String(v.raw || '').trim() ? '' : '至少要写一个菜单项目',
    build: (v) => '{menu ' + String(v.raw || '').trim().replace(/\s*\n\s*/g, ' ') +
      tlMkSchemaBuildBools('menu', v) + '}'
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
// ★ 2026-12-11：所有「会渲染结果框」的花刮号指令统一加 emoji 参数（折叠成 emoji 短代码）。
const TL_MK_EMOJI_IDS = ['gp-include', 'whereuse', 'gp-list-name', 'gp-list-term', 'gp-list-schedule',
  'gp-pmenu-name', 'gp-pmenu-term', 'breakdown', 'enum', 'menu'];
function tlMkEmojiCanon(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  return (typeof GpEmojiShort !== 'undefined' && GpEmojiShort.shortOf)
    ? GpEmojiShort.shortOf(s) : s.replace(/^:+|:+$/g, '');
}
function tlMkEmojiRead(raw) {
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
    return tlMkEmojiCanon(v);
  }
  return '';
}
function tlMkEmojiOpenRead(raw) {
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
TL_MK_DEFS.forEach((def) => {
  if (TL_MK_EMOJI_IDS.indexOf(def.id) < 0) return;
  def.fields.push({ key: 'emoji', label: '折叠成 emoji（短代码）', type: 'emoji',
    placeholder: '如 :herb:；留空＝正常显示' });
  def.fields.push(tlMkDirectiveBoolField('emojiOpen', '重启后展开', 'false'));
  const baseBuild = def.build;
  def.build = (v) => {
    const built = String(baseBuild(v) || '');
    const short = tlMkEmojiCanon(v.emoji);
    if (!short || built.charAt(0) !== '{') return built;
    const open = String(v.emojiOpen) === 'true';
    return built.replace(/\}\s*$/, ' emoji=' + short + (open ? ' emojiOpen=true' : '') + ' }');
  };
});
// 2026-12-11：所有花刮号指令通用 Caption（显示在结果框标题旁／跳转型胶囊后）。
TL_MK_DEFS.forEach((def) => {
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
const tlMkDetectFromSelectionBase = tlMkDetectFromSelection;
tlMkDetectFromSelection = function (raw) {
  const hit = tlMkDetectFromSelectionBase(raw);
  if (!hit || !hit.def) return hit;
  // ★ 2026-12-20：emoji 与 Caption 是两条独立通道。
  //   旧版拿「有 emoji 字段」当总开关，导致 {macro}（不在 TL_MK_EMOJI_IDS）读不到 Caption。
  //   Caption 字段是第 1061 行统一加给所有指令的，必须按 caption 字段单独判定。
  const hasEmoji = hit.def.fields.some((f) => f.key === 'emoji');
  const hasCaption = hit.def.fields.some((f) => f.key === 'caption');
  if (!hasEmoji && !hasCaption) return hit;
  if (hasEmoji) {
    const short = tlMkEmojiRead(raw);
    if (short) {
      hit.preset = hit.preset || {};
      hit.preset.emoji = short;
      hit.preset.emojiOpen = tlMkEmojiOpenRead(raw) ? 'true' : 'false';
    }
  }
  if (hasCaption && typeof GpCaption !== 'undefined' && GpCaption.read) {
    const cap = GpCaption.read(raw);
    if (cap) { hit.preset = hit.preset || {}; hit.preset.caption = cap; }
  }
  return hit;
};
const TL_MK_TAP_GAP = 400;      // 相邻两下 Shift 的最大间隔（ms）；超过就重新数
const TL_MK_TAP_COUNT = 3;
const TL_MK_FOURTH_WAIT = 250; // ★ 满 3 下后等第 4 下的窗口；第 4 下 Shift＝主进程全屏截屏（main-modules/shift-capture.js）
let tlMkTaps = [];
// ★ 主进程全局「4 下 Shift 截屏」是否已启用。未启用（未装依赖/未授权）＝维持原口径「三下即弹」，零行为变化。
let tlMkQuadArmed = false;
let tlMkPendingTimer = null;
let tlMkPendingCb = null;
let tlMkDef = null;
// 🆕 2026-12-10：{menu} 属性编辑器借本表单改「菜单项指令」——有值时确认走回填回调，不插入光标。
let tlMkDoneCb = null;
// 主窗唯一宿主：日程编辑弹窗「备注」栏 #tlEvFNotes。host 决定选区读取与插入目标。
let tlMkHostEl = null;
// 无选区时从当前行列出的候选：点选后再开对应表单；⛔与 TL_MK_DEFS 清单混在一起会失去预填值。
let tlMkLineHitsCache = [];
let tlMkReplaceTarget = null;
function tlMkInput() { return tlMkHostEl || document.getElementById('tlEvFNotes'); }

function tlMkResetTaps() { tlMkTaps = []; }
function tlMkClearPending() {
  if (tlMkPendingTimer) { clearTimeout(tlMkPendingTimer); tlMkPendingTimer = null; }
  tlMkPendingCb = null;
}
// 只数 keydown（keyup 不算），长按产生的自动重复也不数 —— 否则按住 Shift 就直接弹菜单。
// ★ 2026-12-18：返回 'three' | 'four' | null。
//   · 未启用四下截屏 → 与旧版完全一致：满 3 下即成立并清空。
//   · 已启用 → 满 3 下时保留 taps 等第 4 下；第 4 下到达即清空并返回 'four'（由主进程截屏，本端不开菜单）。
function tlMkTap(now) {
  if (tlMkTaps.length && now - tlMkTaps[tlMkTaps.length - 1] > TL_MK_TAP_GAP) tlMkTaps = [];
  tlMkTaps.push(now);
  if (!tlMkQuadArmed) {
    if (tlMkTaps.length < TL_MK_TAP_COUNT) return null;
    tlMkTaps = [];
    return 'three';
  }
  if (tlMkTaps.length === TL_MK_TAP_COUNT) return 'three';
  if (tlMkTaps.length > TL_MK_TAP_COUNT) { tlMkTaps = []; return 'four'; }
  return null;
}
// 满 3 下后挂起等第 4 下：窗口内没等到才开菜单（延后 TL_MK_FOURTH_WAIT）。
function tlMkArmPending(cb) {
  tlMkClearPending();
  tlMkPendingCb = cb;
  tlMkPendingTimer = setTimeout(() => {
    const f = tlMkPendingCb;
    tlMkClearPending();
    tlMkTaps = [];
    if (f) f();
  }, TL_MK_FOURTH_WAIT);
}
// 等第 4 下期间夹了别的键 → 3 下早已成立，立刻开菜单（不吞掉既有功能）。返回是否真的 flush 了。
function tlMkFlushPending() {
  if (!tlMkPendingTimer) return false;
  const f = tlMkPendingCb;
  tlMkClearPending();
  tlMkTaps = [];
  if (f) f();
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
  // 🆕 2026-12-30：{menu} 内层指令子窗体按取消/Esc → 回到外层 {menu} 表单（⛔不整个关闭）。
  //   确认插入走 tlMkDoneCb 分支的 tlMkClose(false)：清钩子后由回调恢复外层表单。
  if (tlMkSubReturn && refocus !== false) {
    const back = tlMkSubReturn;
    tlMkSubReturn = null;
    tlMkSetOpen(true);
    back();
    return;
  }
  tlMkSubReturn = null;
  tlMkSetOpen(false);
  tlMkDef = null;
  tlMkDoneCb = null;
  tlMkClearPending();   // ★ 关浮层时一并取消还在等的「第 4 下」，避免关闭后又被 timer 弹开
  tlMkResetTaps();
  tlMkEnumSyncers.length = 0;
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
function tlMkEmojiControl(f) {
  const wrap = document.createElement('span');
  wrap.className = 'gp-emoji-control';
  const input = tlMkFieldInput(f);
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
// 🆕 2026-12-27：locate 表单「定位类型」下拉联动——STICKY/SCHEDULE 显三栏、NAME/TERM 显名称栏。
//   名称栏候选按类型分池：NAME→choices.NAME，TERM→choices.LOCATE_TERM（仅有围栏详细说明者）。
function tlMkApplyLocateKind(form, def, nameChoices, preset) {
  if (!form || !def || def.id !== 'locate') return;
  const sel = form.querySelector('#nmf_locateKind');
  if (!sel) return;
  const kind = String(sel.value || tlMkHeadWord || 'STICKY').toUpperCase();
  tlMkHeadWord = kind;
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
        ctl.appendChild(tlMkNamePickControl({ key: 'name', label: label ? label.textContent : '名称',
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
async function tlMkShowForm(def, preset, reference, onDone) {
  tlMkDef = def;
  tlMkDoneCb = (typeof onDone === 'function') ? onDone : null;
  // 🆕 2026-12-09：原文头字（SCHEDULE/STICKY）只在「选区反查」时带入；菜单直接开表单一律回默认写法。
  tlMkHeadWord = (preset && preset.headWord) ? String(preset.headWord).toUpperCase() : '';
  const list = document.getElementById('tlMkList');
  const form = document.getElementById('tlMkForm');
  const title = document.getElementById('tlMkTitle');
  const back = document.getElementById('tlMkBackButton');
  const ins = document.getElementById('tlMkInsert');
  if (!list || !form || !title || !back || !ins) return;
  const nameChoices = def.fields.some((f) => f.type === 'gp-name' || f.type === 'name-pick' || f.type === 'macro-pick' || f.type === 'enum-items')
    ? await tlMkLoadGpNameChoices() : null;
  tlMkEnumSyncers.length = 0;   // 🆕 2026-12-09：每次开表单重建清单重绘器，⛔不可跨表单累积。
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
      ctl.appendChild(tlMkNamePickControl(f, nameChoices));
    } else if (f.type === 'macro-pick') {
      ctl.appendChild(tlMkNamePickControl(f, (nameChoices && nameChoices.MACRO) || []));
    } else if (f.type === 'sticky-pick') {
      ctl.appendChild(tlMkStickyTitleControl(f));
    } else if (f.type === 'emoji') {
      ctl.appendChild(tlMkEmojiControl(f));
    } else if (f.type === 'enum-items') {
      ctl.appendChild(tlMkEnumItemsControl(f, nameChoices));
    } else if (f.type === 'menu-items') {
      ctl.appendChild(tlMkMenuItemsControl(f, nameChoices));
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
  // 🆕 2026-12-27：locate 表单「定位类型」下拉联动显隐三栏 / 名称栏。
  const locateKindSel = form.querySelector('#nmf_locateKind');
  if (locateKindSel) {
    locateKindSel.addEventListener('change', () => {
      tlMkApplyLocateKind(form, def, nameChoices, null);
      tlMkUpdatePreview();
    });
  }
  tlMkApplyLocateKind(form, def, nameChoices, preset);
  // 🆕 2026-12-09：预设（选区反查的 itemsText）写进隐藏 #nmf_items 之后要重画项目清单。
  tlMkEnumSyncers.forEach((fn) => { try { fn(); } catch (_) { /* 清单重绘失败不影响表单取值 */ } });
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
  // ★ 2026-12-09：⛔不可用 'textarea' 选到 enum 的隐藏 #nmf_items（focus 无效、用户看不到焦点在哪）。
  const first = form.querySelector('textarea:not([hidden]), input:not([hidden]), select:not([hidden])');
  if (first) first.focus();
}
function tlMkShowList() {
  tlMkDef = null;
  // ★ 不清 tlMkDoneCb：{menu} 子窗体编辑时按「← 重选标示」换类型后仍须回填菜单项；
  //   只有取消/插入完成（tlMkClose）才清回调。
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
  const formEl = document.getElementById('tlMkForm');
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
function tlMkUpdatePreview() {
  const box = document.getElementById('tlMkPreview');
  const ins = document.getElementById('tlMkInsert');
  if (!box || !tlMkDef) return;
  box.hidden = false;
  const r = tlMkReadValues(tlMkDef);
  if (r.ok) {
    box.classList.remove('is-error');
    // 🆕 2027-01-01：花刮号指令预览按嵌套缩进显示（vsr 的 gpGpPrettyDirective，纯显示层；
    //   非花刮号指令原样返回、「插入」仍用 tlMkDef.build 的原文单行，⛔不改插入内容）
    const raw = tlMkDef.build(r.values);
    const prettyFn = (typeof window !== 'undefined' && typeof window.gpGpPrettyDirective === 'function') ? window.gpGpPrettyDirective : tlMkPrettyDirectiveLocal;
    const pretty = (typeof prettyFn === 'function') ? prettyFn(raw) : raw;
    // 🆕 2027-01-01：预览框改抽屉同款壳后 bar 已有「将插入」标签，⛔正文再写前缀（会重复两次）
    box.textContent = (pretty || raw);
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
// 🆕 2026-12-29：扫描一段文字里「所有层级」的 {...} 指令与 [[...]] 标记（含嵌套内层指令），
//   外层在前、内层随后，按出现顺序返回 [{ token, start, end }]。
//   旧版扁平正则 /\{[^{}\n]*\}/ 遇到 {menu "X"={list ...}} 只能抓到内层 {list}，漏掉外层 {menu}。
// 🆕 2026-12-29：未闭合花刮号「仅用于识别」的临时补齐——把缺少的右括号（及未闭合引号）补上，
//   让既有 *DetectFromSelection 的完整 token 解析链能认出指令头与属性；表单预填仍保留原文半截。
function tlMkProvisionalClose(raw) {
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
function tlMkScanDirectiveSpans(text, offset) {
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
function tlMkHitsInText(text, offset) {
  const out = [];
  const seen = new Set();
  tlMkScanDirectiveSpans(text, offset).forEach((sp) => {
    const hit = tlMkDetectFromSelection(sp.token);
    if (!hit || !hit.def || !hit.def.id) return;
    const key = hit.def.id + '\u0000' + sp.token;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ def: hit.def, preset: hit.preset || {}, token: sp.token, start: sp.start, end: sp.end, unclosed: !!sp.unclosed || !!hit.unclosed });
  });
  return out;
}
function tlMkLineHits() {
  const range = tlMkCurrentLineRange();
  return tlMkHitsInText(range.text, range.start);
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
  if (title) title.textContent = '找到 ' + tlMkLineHitsCache.length + ' 个可编辑标示，请选择';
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
  // ★ {menu} 子窗体编辑态：重选标示后仍要把 onDone 带下去，否则「插入」只写游标、不回填菜单项。
  await tlMkShowForm(hit.def, preset, reference, tlMkDoneCb);
  if (reference) {
    const title = document.getElementById('tlMkTitle');
    if (title) title.textContent += '（原有值仅作参照，留空＝不改动）';
  }
}
async function tlMkOpenList() {
  const ov = tlMkOv();
  if (!ov) return;
  tlMkSubReturn = null;   // 三下 Shift 全新开启：清掉可能残留的子窗体返回钩子
  tlMkReplaceTarget = null;
  // 🆕 选区辨认：选中现成花刮号指令时，直接开对应表单并预填，不再要求先从清单挑一项。
  const inp = tlMkInput();
  const selectedStart = inp && typeof inp.selectionStart === 'number' ? inp.selectionStart : 0;
  const selectedEnd = inp && typeof inp.selectionEnd === 'number' ? inp.selectionEnd : selectedStart;
  const selText = tlMkSelectedText();
  const selHits = tlMkHitsInText(selText, selectedStart);
  // 🆕 2026-12-29：选区内若有多个可编辑标示（含 {menu 内嵌 {list} 这类嵌套），全部列出让使用者挑，
  //   ⛔不可只认第一个；挑中后仍按该 token 的精确起止位置取代原文。
  if (selHits.length > 1) { tlMkShowLinePicks(selHits); return; }
  let hit = selHits.length === 1 ? selHits[0] : tlMkDetectFromSelection(selText);
  if (hit && hit.def) {
    const hs = selHits.length === 1 ? selHits[0] : null;
    tlMkRememberReplaceTarget(inp,
      hs ? hs.start : selectedStart, hs ? hs.end : selectedEnd,
      hs ? hs.token : selText);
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
  // 🆕 {menu} 子窗体：确认后把组好的指令回填给调用方，不插入光标。
  if (typeof tlMkDoneCb === 'function') {
    const cb = tlMkDoneCb;
    tlMkClose(false);
    try { cb(text); } catch (e) { console.warn('[tlMk] 指令编辑回调失败:', e); }
    return;
  }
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
    // 🆕 2026-12-09：{enum}／{menu} 项目列（.nm-enum-add / .nm-menu-item-add / .nm-menu-item-row）按 Enter
    //   是「加入项目／行内编辑」，⛔不是插入整段指令。
    //   本监听器绑在 ov 的「捕获」阶段，子孙元素的 handler 一定比较晚，所以必须在这里让位。
    if (t.closest && (t.closest('.nm-enum-add') || t.closest('.nm-menu-item-add') || t.closest('.nm-menu-item-row'))) return;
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
  // ★ 2026-12-18：问主进程「4 下 Shift 全局截屏」是否已启用；未启用就维持原「三下即弹」，不做延迟判定。
  try {
    const api = window.electronAPI;
    if (api && typeof api.invoke === 'function') {
      Promise.resolve(api.invoke('screen-capture-status'))
        .then((r) => { tlMkQuadArmed = !!(r && r.armed); })
        .catch(() => { tlMkQuadArmed = false; });
    }
  } catch (_) { tlMkQuadArmed = false; }
  const inputs = Array.from(document.querySelectorAll('[data-tl-quick-insert-target]'));
  const defaultInput = document.getElementById('tlEvFNotes');
  if (defaultInput && inputs.indexOf(defaultInput) < 0) inputs.push(defaultInput);
  inputs.forEach((input) => {
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;   // IME 组字中的 Shift 不算
      if (e.key === 'Shift') {
        if (e.repeat) return;                            // 长按自动重复不数
        const hit = tlMkTap(e.timeStamp);
        if (hit === 'four') {                            // ★ 第 4 下：主进程截屏，本端不开菜单
          tlMkClearPending();
          return;
        }
        if (hit === 'three') {
          tlMkHostEl = input;
          if (tlMkQuadArmed) tlMkArmPending(() => tlMkOpenList());
          else tlMkOpenList();
        }
        return;
      }
      if (tlMkFlushPending()) return;   // ★ 等第 4 下期间夹了别的键 → 3 下已成立，立刻开菜单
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
      // ★ tlMkShowList 刻意保留 tlMkDoneCb：在 {menu} 嵌套指令编辑中换类型后仍回填该项。
      tlMkShowForm(def, null, null, tlMkDoneCb);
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
// 🆕 2026-12-10：{menu} 属性编辑器借本表单改单条指令——按指令原文反查 def+preset，确认走 onDone(text)。
window.tlMkEditDirective = function (raw, onDone) {
  const hit = tlMkDetectFromSelection(raw);
  if (!hit || !hit.def || typeof onDone !== 'function') return false;
  tlMkSetOpen(true);
  tlMkReplaceTarget = null;
  tlMkShowForm(hit.def, hit.preset, null, onDone);
  return true;
};
// 🆕 2026-12-30：{menu} 快捷插字表单点「✎ 指令」——借本引擎完整参数表单编辑单条内层指令。
//   确认后回填该项并恢复外层 {menu} 表单；取消/Esc 无损返回；不可识别原文则给标示清单重选。
function tlMkOpenMenuDirectiveEditor(orig, onDone) {
  const menuDef = tlMkDef;
  if (!menuDef || menuDef.id !== 'menu' || typeof onDone !== 'function') return false;
  const snap = tlMkReadValues(menuDef).values;   // 外层全部栏位快照（含 bool / emoji / caption）
  const outerDone = tlMkDoneCb;
  const outerTarget = tlMkReplaceTarget;
  const outerHead = tlMkHeadWord;
  const restoreMenu = () => {
    tlMkSubReturn = null;
    tlMkSetOpen(true);
    tlMkReplaceTarget = outerTarget;
    tlMkHeadWord = outerHead;
    Promise.resolve(tlMkShowForm(menuDef, snap, null, outerDone)).then(() => {
      const form = document.getElementById('tlMkForm');
      const lbl = form && form.querySelector('.nm-menu-add-label');
      const dir = form && form.querySelector('.nm-menu-add-dir');
      if (lbl) lbl.value = tlMkMenuAddDraft.label;
      if (dir) dir.value = tlMkMenuAddDraft.dir;
    });
  };
  const cb = (newDir) => {
    const raw = onDone(newDir);   // 回写外层隐藏 #nmf_raw（闭包仍持有该节点）
    if (typeof raw === 'string') snap.raw = raw;
    restoreMenu();
  };
  tlMkSubReturn = restoreMenu;
  tlMkDoneCb = cb;
  if (window.tlMkEditDirective(String(orig || ''), cb)) return true;
  tlMkShowList();
  tlMkSetOpen(true);
  tlMkFocusFirstItem();
  return true;
}
window.tlMkOpenMenuDirectiveEditor = tlMkOpenMenuDirectiveEditor;

