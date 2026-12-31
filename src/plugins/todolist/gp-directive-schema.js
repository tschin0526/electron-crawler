/* ============================================================
 * 🆕 2026-12-29：全端共享「花刮号指令参数定义表」
 *   属性调整框（抽屉）与三下 Shift 快捷插字表单的唯一参数来源。
 *   按指令种类定义布尔参数键、标签、默认值（＝省略该参数时的渲染默认）、
 *   提示文案与组字顺序；一端改参数，两端自动同步。
 *   加载顺序：必须早于 calendar-editor.js / view-sticky-rules.js /
 *   marker-quick-insert-main.js / desktop-note.js。
 * ============================================================ */
(function () {
  'use strict';
  const BOOL_PARAMS = {
    showLabel:     { key: 'showLabel',     label: '显示名称',     def: 'false', tip: '临时切换 showLabel' },
    onlyFenced:    { key: 'onlyFenced',    label: '仅有详细说明', def: 'false', tip: '只显示有 TERM= 围栏详细说明的术语（不写入文件）' },
    onlySticky:    { key: 'onlySticky',    label: '只显示便利贴', def: 'false', tip: '只显示有便利贴内容的日程' },
    showCount:     { key: 'showCount',     label: '显示数量',     def: 'false', tip: '临时切换 showCount' },
    toMenu:        { key: 'toMenu',        label: '转成 menu',    def: 'false', tip: '勾选后用 {menu} 选单展示命中项（默认否）' },
    showDirective: { key: 'showDirective', label: '显示指令',     def: 'true',  tip: '临时切换 showDirective' },
    folded:        { key: 'folded',        label: '折叠',         def: 'false', tip: '临时切换 folded（与折叠箭头同步）' },
    onlyUndone:    { key: 'onlyUndone',    label: '只看未完成',   def: 'false', tip: '只显示未完成的 checkbox（与 VIEW 便利贴同口径）' }
  };
  // ★ 2026-12-31：选择型参数（非布尔）。省略参数＝默认值（sort=orig），组字时默认值不写出。
  const SELECT_PARAMS = {
    sort: {
      key: 'sort', label: '排序', def: 'orig',
      options: [['orig', '原序'], ['asc', '升幂'], ['desc', '降幂']],
      tip: 'include 结果框内 VIEW 小事件排序（省略＝原序）'
    }
  };
  // 键顺序＝属性调整框显示顺序＝快捷插字表单栏位顺序＝组字顺序
  const KINDS = {
    'include':       ['showLabel', 'showDirective', 'folded', 'onlyUndone', 'sort'],
    'list:NAME':     ['showCount', 'toMenu', 'showDirective', 'folded'],
    'list:TERM':     ['onlyFenced', 'showCount', 'toMenu', 'showDirective', 'folded'],
    'list:SCHEDULE': ['onlySticky', 'showCount', 'toMenu', 'showDirective', 'folded'],
    'pmenu:NAME':    ['showDirective', 'folded'],
    'pmenu:TERM':    ['showDirective', 'folded'],
    'whereuse':      ['showCount', 'showDirective', 'folded'],
    'breakdown':     ['showCount', 'showDirective', 'folded'],
    'enum':          ['showDirective', 'folded'],
    'menu':          ['showDirective', 'folded']
  };
  // 所有「会渲染结果框」的指令通用参数（由两侧既有通用栏提供，列此便于对照）
  const UNIVERSAL = [
    { key: 'emoji',     label: '折叠成 emoji（短代码）', def: '',     tip: '如 :herb:；留空＝正常显示' },
    { key: 'emojiOpen', label: '重启后展开',             def: 'false', tip: '' },
    { key: 'caption',   label: 'Caption（标题旁说明）',  def: '',     tip: '显示在标题旁的说明文字（可留空）' }
  ];
  function keysOf(kind) { return (KINDS[kind] || []).slice(); }
  function boolsOf(kind) { return keysOf(kind).map((k) => BOOL_PARAMS[k]).filter(Boolean); }
  function selectsOf(kind) { return keysOf(kind).map((k) => SELECT_PARAMS[k]).filter(Boolean); }
  function buildBools(kind, v) {
    return keysOf(kind).map((k) => {
      const val = v ? v[k] : '';
      if (val === '' || val == null) return '';
      const sel = SELECT_PARAMS[k];
      if (sel && String(val) === sel.def) return '';   // 选择参数省略＝默认值
      return ' ' + k + '=' + val;
    }).join('');
  }
  function presetBools(kind, attrs) {
    const out = {};
    keysOf(kind).forEach((k) => {
      const val = attrs && attrs[k.toLowerCase()];
      if (val !== undefined && val !== null) out[k] = String(val);
    });
    return out;
  }
  // toggleFn(key, label, on, title) → 一段开关 HTML；按 schema 顺序拼接
  // 选择型参数由本函数直接产出 <select data-gp-temp-param="key">（各端 document change/input 委托同一口径）
  function escSelAttr(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }
  function selectToggleHtml(param, cur) {
    const value = (cur == null || cur === '') ? param.def : String(cur);
    const opts = param.options.map((o) => '<option value="' + escSelAttr(o[0]) + '"' +
      (o[0] === value ? ' selected' : '') + '>' + escSelAttr(o[1]) + '</option>').join('');
    return '<label class="gp-temp-toggle gp-temp-select" title="' + escSelAttr(param.tip || ('临时切换 ' + param.key)) + '">' +
      escSelAttr(param.label) + '<select data-gp-temp-param="' + escSelAttr(param.key) + '">' + opts + '</select></label>';
  }
  function toggleHtml(toggleFn, kind, values) {
    return keysOf(kind).map((k) => {
      const m = BOOL_PARAMS[k];
      if (m) return toggleFn(k, m.label, !!(values && values[k]), m.tip || ('临时切换 ' + k));
      const sp = SELECT_PARAMS[k];
      if (sp) return selectToggleHtml(sp, values ? values[k] : '');
      return '';
    }).join('');
  }
  // ===== 🆕 2026-12-29：属性调整框／三下 Shift 过滤栏共用「输入框＋▼ 候选清单」 =====
  //   候选只在点 ▼ 或双击时现算（全懒渲染），点选回填后照常派发 input/change，
  //   由各端既有过滤／重算链接管；⛔不写回 .md、不写 localStorage。
  function filterPickNames(names, partial) {
    const needle = String(partial == null ? '' : partial).replace(/\*/g, '').trim().toLowerCase();
    const seen = Object.create(null);
    const out = [];
    (Array.isArray(names) ? names : []).forEach((n) => {
      const s = String(n == null ? '' : n).trim();
      if (!s || seen[s.toLowerCase()]) return;
      if (needle && s.toLowerCase().indexOf(needle) < 0) return;
      seen[s.toLowerCase()] = true;
      out.push(s);
    });
    return out;
  }
  function closeFilterPick(wrap) {
    if (!wrap || !wrap.querySelector) return;
    const old = wrap.querySelector('.gp-return-name-picks');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }
  function openFilterPick(wrap, input, pool) {
    if (!wrap || !input) return;
    const W = typeof window !== 'undefined' ? window : {};
    const hooks = W.gpFilterPickHooks || {};
    const p = String(pool || input.getAttribute('data-gp-pick-pool') || '').toUpperCase();
    const toast = (msg, bad) => {
      if (typeof hooks.toast === 'function') { try { hooks.toast(msg, bad); } catch (_) { /* 提示失败不影响操作 */ } }
    };
    const fire = () => {
      input.dispatchEvent(new Event('input', { bubbles: true }));
      try { input.dispatchEvent(new Event('change', { bubbles: true })); } catch (_) { /* 部分桩环境无 change */ }
    };
    // ★ 2026-12-30：逐输入栏序号——输入联动会防抖重算，异步候选（便利贴 IPC）回包可能乱序，
    //   只采纳最后一次请求的清单，避免旧的全量结果盖回新的筛选结果。
    const seq = (input.__gpFilterPickSeq = (input.__gpFilterPickSeq || 0) + 1);
    closeFilterPick(wrap);
    let res = [];
    try { res = (typeof hooks.candidates === 'function') ? hooks.candidates(p, input.value) : []; }
    catch (_) { res = []; }
    Promise.resolve(res).then((cands) => {
      if (seq !== input.__gpFilterPickSeq) return;
      if (!Array.isArray(cands) || !cands.length) { toast('找不到符合的候选'); return; }
      if (typeof hooks.showPicks === 'function') {
        try {
          if (hooks.showPicks(wrap, input, p, cands, fire)) return;
        } catch (_) { /* 失败则回退默认清单 */ }
      }
      const names = filterPickNames(cands, input.value);
      if (!names.length) { toast('找不到符合的候选'); return; }
      const box = document.createElement('div');
      box.className = 'gp-return-name-picks';
      const head = document.createElement('div');
      head.className = 'gp-return-name-picks-head';
      head.textContent = '找到 ' + names.length + ' 个' + (p === 'TERM' ? '术语' : p === 'SCHEDULE' ? '日程' : '名称') + '，请选择：';
      box.appendChild(head);
      names.forEach((nm) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'gp-return-name-pick';
        b.setAttribute('data-name', nm);
        const s = document.createElement('span');
        s.className = 'gp-return-name-pick-title';
        s.textContent = nm;
        b.appendChild(s);
        b.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          input.value = nm;
          closeFilterPick(wrap);
          fire();
        });
        box.appendChild(b);
      });
      wrap.appendChild(box);
    });
  }
  function installFilterPickDelegation() {
    if (typeof document === 'undefined' || typeof window === 'undefined' || window.__gpNamePickDelegated) return;
    window.__gpNamePickDelegated = true;
    document.addEventListener('click', (ev) => {
      const t = ev.target;
      if (!t || !t.classList || !t.classList.contains('gp-return-name-caret')) return;
      const wrap = typeof t.closest === 'function' ? t.closest('.gp-name-pick-wrap') : null;
      const input = wrap && wrap.querySelector ? wrap.querySelector('.gp-name-pick-input') : null;
      if (!input) return;
      ev.preventDefault(); ev.stopPropagation();
      openFilterPick(wrap, input);
    });
    document.addEventListener('dblclick', (ev) => {
      const t = ev.target;
      if (!t || !t.classList || !t.classList.contains('gp-name-pick-input')) return;
      const wrap = typeof t.closest === 'function' ? t.closest('.gp-name-pick-wrap') : null;
      if (!wrap) return;
      ev.preventDefault(); ev.stopPropagation();
      openFilterPick(wrap, t);
    });
    // 🆕 2026-12-30：与三下 Shift tlMkNamePickControl 同口径——在输入框输入部分字后
    //   180ms 防抖现算候选清单，让「属性调整框」也支持按已输入文字实时过滤（⛔清单停在打开瞬间）。
    //   ★ 只响应真实输入（ev.isTrusted !== false）：点选候选后的 fire() 合成 input/change 不重弹清单。
    document.addEventListener('input', (ev) => {
      if (ev.isTrusted === false) return;
      const t = ev.target;
      if (!t || !t.classList || !t.classList.contains('gp-name-pick-input')) return;
      const wrap = typeof t.closest === 'function' ? t.closest('.gp-name-pick-wrap') : null;
      if (!wrap) return;
      clearTimeout(t.__gpFilterPickTimer);
      const val = String(t.value == null ? '' : t.value).trim();
      if (!val) {
        // 清空时作废在途异步候选并收起旧清单，避免全量 102 笔停在画面上。
        t.__gpFilterPickSeq = (t.__gpFilterPickSeq || 0) + 1;
        closeFilterPick(wrap);
        return;
      }
      t.__gpFilterPickTimer = setTimeout(() => openFilterPick(wrap, t), 180);
    });
    document.addEventListener('mousedown', (ev) => {
      const t = ev.target;
      if (typeof document.querySelectorAll !== 'function') return;
      const boxes = document.querySelectorAll('.gp-name-pick-wrap > .gp-return-name-picks');
      Array.prototype.forEach.call(boxes, (b) => {
        if (b.parentNode && !b.parentNode.contains(t)) closeFilterPick(b.parentNode);
      });
    });
  }
  // ===== 🆕 2026-12-29：{menu} 项目「指令原文」下拉「花指令框架」 =====
  //   精简骨架：只带入指令头与主键，用户可再逐步补充参数（不写 .md、不写 localStorage）。
  const DIRECTIVE_SKELETONS = [
    { text: '{list NAME}',        tip: '具名花刮号清单' },
    { text: '{list SCHEDULE}',    tip: '日程清单（SCHEDULE/STICKY 通用）' },
    { text: '{list STICKY}',      tip: '日程清单（保留 STICKY 头字）' },
    { text: '{list TERM}',        tip: '术语清单' },
    { text: '{include NAME}',     tip: '插入具名花刮号内容' },
    { text: '{include SCHEDULE}', tip: '按日程标题插入备注正文' },
    { text: '{include STICKY}',   tip: '按日程标题插入备注正文（保留 STICKY）' },
    { text: '{include TERM}',     tip: '插入 TERM 详细说明' },
    { text: '{include picture}',  tip: '插入图片' },
    { text: '{pmenu NAME}',       tip: '名称下拉选单' },
    { text: '{pmenu TERM}',       tip: '术语下拉选单' },
    { text: '{menu}',             tip: '嵌套菜单' },
    { text: '{enum}',             tip: '枚举选单' },
    { text: '{locate NAME}',      tip: '定位到具名花刮号' },
    { text: '{locate TERM}',      tip: '定位到具名 TERM 围栏群' },
    { text: '{locate STICKY}',    tip: '定位到指定日程／便利贴' },
    { text: '{whereuse TERM}',    tip: '全文位置清单（术语）' },
    { text: '{whereuse NAME}',    tip: '全文位置清单（名称）' },
    { text: '{whereuse TEXT}',    tip: '全文位置清单（纯文本）' },
    { text: '{breakdown TERM}',   tip: '关系树' }
  ];
  function closeDirectivePick(wrap) {
    if (!wrap || !wrap.querySelector) return;
    const old = wrap.querySelector('.gp-dir-skeleton-picks');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }
  function openDirectivePick(input) {
    if (!input || typeof document === 'undefined') return;
    const wrap = input.closest ? input.closest('.gp-dir-pick-wrap') : input.parentNode;
    if (!wrap) return;
    const already = wrap.querySelector('.gp-dir-skeleton-picks');
    closeDirectivePick(wrap);
    if (already) return;
    const box = document.createElement('div');
    box.className = 'gp-return-name-picks gp-dir-skeleton-picks';
    const head = document.createElement('div');
    head.className = 'gp-return-name-picks-head';
    head.textContent = '花指令框架（点选带入，可再逐步补充参数）';
    box.appendChild(head);
    const needle = String(input.value == null ? '' : input.value).trim().toLowerCase();
    let list = DIRECTIVE_SKELETONS;
    if (needle) {
      const hit = DIRECTIVE_SKELETONS.filter((it) =>
        it.text.toLowerCase().indexOf(needle) >= 0 || it.tip.toLowerCase().indexOf(needle) >= 0);
      if (hit.length) list = hit;
    }
    list.forEach((it) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'gp-return-name-pick';
      b.title = it.tip;
      const code = document.createElement('code');
      code.className = 'gp-dir-skeleton-code';
      code.textContent = it.text;
      const tip = document.createElement('span');
      tip.className = 'gp-dir-skeleton-tip';
      tip.textContent = it.tip;
      b.appendChild(code); b.appendChild(tip);
      // ⛔ 不能让输入框失焦：三下 Shift 的行内编辑框 blur 会立即重建列表
      b.addEventListener('mousedown', (ev) => ev.preventDefault());
      b.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        input.value = it.text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        closeDirectivePick(wrap);
        input.focus();
        try { input.setSelectionRange(input.value.length, input.value.length); } catch (_) {}
      });
      box.appendChild(b);
    });
    wrap.appendChild(box);
  }
  // 供 JS 动态创建输入框的入口复用：包一层定位容器 + ▼ 按钮
  function wrapDirectivePickInput(input, caretTitle) {
    const wrap = document.createElement('span');
    wrap.className = 'gp-dir-pick-wrap';
    input.classList.add('gp-dir-pick-input');
    wrap.appendChild(input);
    const caret = document.createElement('button');
    caret.type = 'button';
    caret.className = 'gp-return-name-caret gp-dir-pick-caret';
    caret.title = caretTitle || '点此或双击输入框，选择花指令框架';
    caret.textContent = '\u25BC';
    caret.addEventListener('mousedown', (ev) => ev.preventDefault());
    wrap.appendChild(caret);
    return wrap;
  }
  function installDirectivePickDelegation() {
    if (typeof document === 'undefined' || typeof window === 'undefined' || window.__gpDirPickDelegated) return;
    window.__gpDirPickDelegated = true;
    document.addEventListener('click', (ev) => {
      const caret = ev.target && ev.target.closest ? ev.target.closest('.gp-dir-pick-caret') : null;
      if (!caret) return;
      const wrap = caret.closest('.gp-dir-pick-wrap');
      const input = wrap && wrap.querySelector ? wrap.querySelector('.gp-dir-pick-input') : null;
      if (!input) return;
      ev.preventDefault(); ev.stopPropagation();
      openDirectivePick(input);
    });
    document.addEventListener('dblclick', (ev) => {
      const input = ev.target && ev.target.classList && ev.target.classList.contains('gp-dir-pick-input') ? ev.target : null;
      if (!input) return;
      const wrap = input.closest ? input.closest('.gp-dir-pick-wrap') : null;
      if (!wrap) return;
      ev.preventDefault(); ev.stopPropagation();
      openDirectivePick(input);
    });
    document.addEventListener('mousedown', (ev) => {
      const caret = ev.target && ev.target.closest ? ev.target.closest('.gp-dir-pick-caret') : null;
      if (caret) ev.preventDefault();   // 输入框 blur 会重建行内编辑框
      if (typeof document.querySelectorAll !== 'function') return;
      const boxes = document.querySelectorAll('.gp-dir-pick-wrap > .gp-dir-skeleton-picks');
      Array.prototype.forEach.call(boxes, (b) => {
        if (b.parentNode && !b.parentNode.contains(ev.target)) closeDirectivePick(b.parentNode);
      });
    });
    // Esc 先收候选窗，不误关整个属性调整／快捷插字浮层
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || typeof document.querySelectorAll !== 'function') return;
      const boxes = document.querySelectorAll('.gp-dir-skeleton-picks');
      if (!boxes.length) return;
      ev.preventDefault(); ev.stopPropagation();
      Array.prototype.forEach.call(boxes, (b) => { if (b.parentNode) closeDirectivePick(b.parentNode); });
    }, true);
  }
  // ★ 2026-12-29：{list SCHEDULE/STICKY} 结果排序口径＝「同名分组 + 组内日期降序」。
  //   分组顺序＝该名称在事件档中首次出现的顺序（不按字典序，避免整表跳序）；
  //   同组内日期由新到旧；同日维持档案原顺序（稳定排序）。
  //   ★ 2026-12-30：VIEW 虚拟日程行固定排在日期行之后（VIEW 没有日期），组内维持档案顺序。
  //   三端 *CollectGpScheduleList 统一调用，清单与 toMenu 选单同口径。
  function sortScheduleRows(rows) {
    if (!Array.isArray(rows) || rows.length < 2) return rows;
    const normal = [], views = [];
    rows.forEach((r, i) => { (r && r.isView ? views : normal).push({ r: r, i: i }); });
    const groupOrd = new Map();
    normal.forEach((x, i) => {
      const k = String((x.r && x.r.title) || '');
      if (!groupOrd.has(k)) groupOrd.set(k, i);
    });
    const sortedNormal = normal.sort((a, b) => {
      const ga = groupOrd.get(String((a.r && a.r.title) || ''));
      const gb = groupOrd.get(String((b.r && b.r.title) || ''));
      if (ga !== gb) return ga - gb;
      const da = String((a.r && a.r.date) || '');
      const db = String((b.r && b.r.date) || '');
      if (da !== db) return da < db ? 1 : -1;   // 日期降序（新 → 旧）
      return a.i - b.i;                          // 同日稳定：维持档案原顺序
    }).map((x) => x.r);
    return sortedNormal.concat(views.map((x) => x.r));
  }
  // ★ 2026-12-30：VIEW 便利贴统一归一为「虚拟日程行」——凡接受 STICKY/SCHEDULE 的指令
  //   （list / toMenu / enum / include / locate / ▼ 候选）共用同一份行结构与渲染口径。
  //   viewNotes：主窗取 _tlViewRefsCache，便利贴/VIEW 端取 sticky-note-order 的 view:true 快照。
  //   excludeKey：宿主本身就是 VIEW 贴时排除自身，防止 {list STICKY} 自引用。
  function gpCleanScheduleTitle(s) {
    return String(s == null ? '' : s).replace(/<\/?[A-Za-z][^>]*>/g, '').replace(/^\s*#{1,6}\s+/, '').trim();
  }
  function appendViewScheduleRows(rows, viewNotes, excludeKey, counts) {
    const out = Array.isArray(rows) ? rows : [];
    (Array.isArray(viewNotes) ? viewNotes : []).forEach((n) => {
      if (!n || !n.view || typeof n.key !== 'string' || !n.key) return;
      const key = String(n.key);
      if (excludeKey && key === String(excludeKey)) return;
      if (out.some((r) => r && r.viewKey === key)) return;
      const title = gpCleanScheduleTitle(n.title);
      if (!title) return;
      const dupKey = title.toLowerCase() + '\u0000';
      const row = {
        uid: key, viewKey: key, isView: true, title: title, date: '',
        src: '', notes: String(n.notes == null ? '' : n.notes),
        html: String(n.html == null ? '' : n.html),
        sticky: 1, duplicateKey: dupKey
      };
      out.push(row);
      if (counts && typeof counts.set === 'function') counts.set(dupKey, (counts.get(dupKey) || 0) + 1);
    });
    return out;
  }
  function scheduleRowLabel(row) {
    if (!row) return '';
    const dup = row.duplicateCount > 1
      ? ' · ' + (row.isView ? '同名第' : '同名同日第') + row.ordinal + '/' + row.duplicateCount + '项' : '';
    return row.isView ? (String(row.title || '') + ' · VIEW' + dup)
      : (String(row.title || '') + ' · ' + String(row.date || '') + dup);
  }
  // 按钮/chip 通用属性：VIEW 行只输出 data-gp-view-key（⛔不带 data-gp-schedule-uid），点击分流干净。
  function scheduleRowAttrs(row, esc) {
    if (!row) return '';
    const e = typeof esc === 'function' ? esc : (s) => String(s == null ? '' : s);
    if (row.isView) {
      return ' data-gp-view-key="' + e(row.viewKey || row.uid) + '"' +
        ' data-gp-schedule-title="' + e(row.title || '') + '"' +
        ' data-gp-schedule-sticky="1"';
    }
    return ' data-gp-schedule-uid="' + e(row.uid || '') + '"' +
      ' data-gp-schedule-title="' + e(row.title || '') + '"' +
      ' data-gp-schedule-date="' + e(row.date || '') + '"';
  }
  function scheduleRowDirective(row, quote) {
    if (!row) return '';
    const q = typeof quote === 'function' ? quote : (s) => '"' + String(s == null ? '' : s) + '"';
    return row.isView
      ? '{locate STICKY=' + q(row.title) + ' LINE=1}'
      : '{locate STICKY=' + q(row.title) + ' DATE=' + q(row.date) + ' LINE=1}';
  }
  // ★ 2026-12-30：VIEW 投影贴已由 view-sticky-rules.js 渲染成 .vsr-display 页签 HTML。
  //   {include SCHEDULE/STICKY="VIEW标题"} 以占位 token 透传该 HTML，⛔不再经 markdown 二次解析
  //   （否则 .vsr-display / .vsr-tab 结构与 data-seg 属性会被 marked 破坏，页签失效）。
  const viewHtmlStash = new Map();
  let viewHtmlSeq = 0;
  function stripViewPayload(html) {
    return String(html == null ? '' : html)
      .replace(/<span\b[^>]*\bhidden\b[^>]*\bdata-gp-(?:include-bodies|whereuse-hits|whereuse-payload)\b[^>]*>[\s\S]*?<\/span>/gi, '');
  }
  function stashViewHtml(html) {
    const tok = '%%GPVIEWHTML_' + (++viewHtmlSeq) + '_ZZ%%';
    viewHtmlStash.set(tok, stripViewPayload(html));
    while (viewHtmlStash.size > 600) viewHtmlStash.delete(viewHtmlStash.keys().next().value);
    return tok;
  }
  function takeViewHtml(raw) {
    if (typeof raw !== 'string') return '';
    const m = raw.trim().match(/^%%GPVIEWHTML_(\d+)_ZZ%%$/);
    if (!m) return '';
    const tok = m[0];
    const html = viewHtmlStash.get(tok) || '';
    viewHtmlStash.delete(tok);
    return html;
  }
  // ===== 🆕 2026-12-31：{include} 参数 onlyUndone / sort 的共享实现（四端同一口径）=====
  //   sort=orig（省略）| asc | desc：对 include 结果框内 VIEW 页签 HTML 的每个 .vsr-seg 排序。
  //   算法与 desktop-note.js 的 viewSortContainer / viewGroupSortDate / unitDateFromUnit 同口径：
  //     · 组头 .vsr-group-head 开组，其后连续 .vsr-sort-unit 为组内小事件；
  //     · 单元日期＝🆕/✅（[[cr:]]/[[cp:]]）较晚者，无标记才退回事件日期 data-sort-date / data-group-date；
  //     · 组内按单元日期排、组间按组内最大单元日期排，同值稳定保原序。
  //   onlyUndone=true 不在此处裁切：仅给 .gp-include-box 加 class，由 CSS（.gp-only-undone 作用域）裁切隐藏。
  function normalizeIncludeSort(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    return (s === 'asc' || s === 'desc') ? s : 'orig';
  }
  function viewSortKey(s) {
    const m = String(s == null ? '' : s).trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/);
    return m ? m[1] + ' ' + (m[2] || '00:00') : '';
  }
  function viewLatestMarkerDate(s) {
    let best = '', bestKey = '';
    const re = /\[\[(?:cr|cp):(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?\]\]/g;
    let m;
    const src = String(s || '');
    while ((m = re.exec(src))) {
      const raw = m[1] + (m[2] ? ' ' + m[2] : '');
      const key = viewSortKey(raw);
      if (!bestKey || key > bestKey) { bestKey = key; best = raw; }
    }
    return best;
  }
  function viewLatestVisibleDate(s) {
    let best = '', bestKey = '';
    const re = /(?:\u{1F195}|\u2705)\s*(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/gu;
    let m;
    const src = String(s || '');
    while ((m = re.exec(src))) {
      const raw = m[1] + (m[2] ? ' ' + m[2] : '');
      const key = viewSortKey(raw);
      if (!bestKey || key > bestKey) { bestKey = key; best = raw; }
    }
    return best;
  }
  // 与 desktop-note.js unitDateFromUnit 同序：编辑圆点 data-text → 日期徽标 data-date → 可见文字 → HTML 标记 → 属性回退。
  function unitDateOfElement(el) {
    if (!el) return '';
    const dot = el.querySelector && el.querySelector('.ev-md-edit[data-text]');
    if (dot) {
      const d = viewLatestMarkerDate(dot.getAttribute('data-text'));
      if (d) return d;
    }
    const marks = el.querySelectorAll && el.querySelectorAll('.ev-date-mark[data-date]');
    if (marks && marks.length) {
      let best = '', bestKey = '';
      Array.prototype.forEach.call(marks, (mk) => {
        if (mk.classList && mk.classList.contains('ev-date-dl')) return;
        const raw = mk.getAttribute('data-date') || '';
        if (!raw) return;
        const k = viewSortKey(raw);
        if (!bestKey || k > bestKey) { bestKey = k; best = raw; }
      });
      if (best) return best;
    }
    const v = viewLatestVisibleDate(el.textContent);
    if (v) return v;
    const r = viewLatestMarkerDate(el.innerHTML);
    if (r) return r;
    return String(el.getAttribute('data-unit-date') || el.getAttribute('data-cr-date') || '');
  }
  function cmpIncludeSortDate(a, b, dir) {
    const av = viewSortKey(a), bv = viewSortKey(b);
    if (av === bv) return 0;
    if (av === '') return dir === 'asc' ? -1 : 1;
    if (bv === '') return dir === 'asc' ? 1 : -1;
    return dir === 'asc' ? (av < bv ? -1 : 1) : (av > bv ? -1 : 1);
  }
  function includeSegGroupDate(head) {
    if (!head) return '';
    const d = head.getAttribute && head.getAttribute('data-group-date');
    if (d) return d;
    const m = String((head.textContent) || '').match(/(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : '';
  }
  // 依 origList（渲染时原序快照）为基准重排 seg 子元素：dir 排序；orig 还原原序。
  function sortIncludeSegByOrig(seg, origList, dir) {
    if (!seg || !origList) return;
    if (dir === 'orig') {
      origList.forEach((el) => { if (el) seg.appendChild(el); });
      return;
    }
    const tokens = [];
    let cur = null;
    origList.forEach((el) => {
      const cl = el && el.classList;
      if (cl && cl.contains('vsr-group-head')) {
        if (cur) tokens.push(cur);
        cur = { type: 'group', head: el, items: [], gi: tokens.length };
      } else if (cl && (cl.contains('vsr-sort-unit') || cl.contains('md-unit') || cl.contains('ev-md-check'))) {
        if (cur) cur.items.push({ el: el });
        else tokens.push({ type: 'unit', el: el });
      } else {
        tokens.push({ type: 'other', el: el });
      }
    });
    if (cur) tokens.push(cur);
    const groups = [];
    tokens.forEach((t) => {
      if (t.type !== 'group') return;
      const gd = includeSegGroupDate(t.head);
      t.items.forEach((u, i) => {
        u.ui2 = i;
        u.ud = unitDateOfElement(u.el);
        u.sd = u.ud || gd || (u.el.getAttribute && u.el.getAttribute('data-sort-date')) || '';
      });
      t.items.sort((a, b) => {
        const r = cmpIncludeSortDate(a.sd, b.sd, dir);
        return r === 0 ? a.ui2 - b.ui2 : r;
      });
      let maxD = '', maxK = '', has = false;
      t.items.forEach((u) => {
        if (!u.ud) return;
        has = true;
        const k = viewSortKey(u.ud);
        if (!maxK || k > maxK) { maxK = k; maxD = u.ud; }
      });
      t.sortDate = has ? maxD : gd;
      groups.push(t);
    });
    groups.sort((a, b) => {
      const r = cmpIncludeSortDate(a.sortDate, b.sortDate, dir);
      return r === 0 ? a.gi - b.gi : r;
    });
    let gk = 0;
    const ordered = tokens.map((t) => (t.type === 'group' ? groups[gk++] : t));
    ordered.forEach((t) => {
      if (t.type === 'group') {
        seg.appendChild(t.head);
        t.items.forEach((u) => seg.appendChild(u.el));
      } else {
        seg.appendChild(t.el);
      }
    });
  }
  // HTML 字符串口径：渲染阶段对 include 正文内的 VIEW 页签 HTML 排序；同时给子元素打 data-gp-orig-idx，
  //   供属性调整框运行时切换 sort 时还原原序（⛔不依赖已排序的 DOM 当原序）。
  function applyIncludeViewOptsHtml(html, opts) {
    const dir = normalizeIncludeSort(opts && opts.sort);
    const s = String(html == null ? '' : html);
    if (dir === 'orig') return s;
    if (typeof document === 'undefined' || !document.createElement) return s;
    if (s.indexOf('vsr-seg') < 0) return s;
    const wrap = document.createElement('div');
    wrap.innerHTML = s;
    Array.prototype.forEach.call(wrap.querySelectorAll('.vsr-seg'), (seg) => {
      const kids = Array.prototype.slice.call(seg.children || []);
      kids.forEach((el, i) => {
        try { el.setAttribute('data-gp-orig-idx', String(i)); } catch (_) {}
      });
      sortIncludeSegByOrig(seg, kids, dir);
    });
    return wrap.innerHTML;
  }
  // DOM 口径：属性调整框切换 sort（asc/desc/orig）时即时重排结果框内的每个 .vsr-seg。
  function applyIncludeSortDom(root, sort) {
    if (!root || !root.querySelectorAll) return;
    const dir = normalizeIncludeSort(sort);
    Array.prototype.forEach.call(root.querySelectorAll('.vsr-seg'), (seg) => {
      const kids = Array.prototype.slice.call(seg.children || []);
      let orig;
      const tagged = kids.some((el) => el.getAttribute && el.getAttribute('data-gp-orig-idx') != null);
      if (tagged) {
        orig = kids.slice().sort((a, b) => {
          const ai = parseInt(a.getAttribute('data-gp-orig-idx'), 10);
          const bi = parseInt(b.getAttribute('data-gp-orig-idx'), 10);
          return (isFinite(ai) ? ai : 1e9) - (isFinite(bi) ? bi : 1e9);
        });
      } else {
        orig = kids.slice();
        orig.forEach((el, i) => {
          try { el.setAttribute('data-gp-orig-idx', String(i)); } catch (_) {}
        });
      }
      sortIncludeSegByOrig(seg, orig, dir);
    });
  }
  // 统一入口：把 VIEW 已渲染的 .vsr-display HTML 套上 include 页签默认（单一来源在 view-sticky-rules.js），
  //   再套 include 的 sort（onlyUndone 由结果框 class＋CSS 完成）。
  function viewDisplayHtml(html, opts) {
    const V = (typeof window !== 'undefined' && window.ViewStickyRules) || null;
    const s = (V && typeof V.gpApplyIncludeViewDisplayHtml === 'function')
      ? V.gpApplyIncludeViewDisplayHtml(html) : String(html == null ? '' : html);
    return applyIncludeViewOptsHtml(s, opts);
  }
  // 判断名称是否为当前会话中的 VIEW 投影贴（供 {enum}/{locate} 表单放宽空日期校验）。
  function isViewScheduleName(name) {
    const t = gpCleanScheduleTitle(name).toLowerCase();
    if (!t) return false;
    const views = (typeof window !== 'undefined' && Array.isArray(window.gpViewCatalogCache)) ? window.gpViewCatalogCache : [];
    return views.some((v) => v && v.view && gpCleanScheduleTitle(v.title).toLowerCase() === t);
  }
  // include / enum 按虚拟日程行查资料：VIEW 行没有日期，DATE 缺省或空即按标题命中。
  function findScheduleRow(rows, title, date, cleanTitle) {
    const c = typeof cleanTitle === 'function' ? cleanTitle : gpCleanScheduleTitle;
    const t = c(title).toLowerCase();
    const d = String(date == null ? '' : date).trim();
    if (!t) return null;
    return (Array.isArray(rows) ? rows : []).find((r) => r &&
      c(r.title).toLowerCase() === t &&
      (r.isView ? !d : (!d || String(r.date || '') === d))) || null;
  }
  window.GpDirectiveSchema = {
    BOOL_PARAMS: BOOL_PARAMS, SELECT_PARAMS: SELECT_PARAMS, KINDS: KINDS, UNIVERSAL: UNIVERSAL,
    keysOf: keysOf, boolsOf: boolsOf, selectsOf: selectsOf, buildBools: buildBools,
    presetBools: presetBools, toggleHtml: toggleHtml,
    filterPickNames: filterPickNames, openFilterPick: openFilterPick,
    DIRECTIVE_SKELETONS: DIRECTIVE_SKELETONS, openDirectivePick: openDirectivePick,
    wrapDirectivePickInput: wrapDirectivePickInput,
    sortScheduleRows: sortScheduleRows,
    gpCleanScheduleTitle: gpCleanScheduleTitle,
    appendViewScheduleRows: appendViewScheduleRows,
    scheduleRowLabel: scheduleRowLabel,
    scheduleRowAttrs: scheduleRowAttrs,
    scheduleRowDirective: scheduleRowDirective,
    findScheduleRow: findScheduleRow,
    isViewScheduleName: isViewScheduleName,
    stripViewPayload: stripViewPayload,
    stashViewHtml: stashViewHtml,
    takeViewHtml: takeViewHtml,
    viewDisplayHtml: viewDisplayHtml,
    normalizeIncludeSort: normalizeIncludeSort,
    applyIncludeViewOptsHtml: applyIncludeViewOptsHtml,
    applyIncludeSortDom: applyIncludeSortDom,
  };
  installFilterPickDelegation();
  installDirectivePickDelegation();
})();
