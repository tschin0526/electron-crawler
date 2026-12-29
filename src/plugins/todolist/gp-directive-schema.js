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
    folded:        { key: 'folded',        label: '折叠',         def: 'false', tip: '临时切换 folded（与折叠箭头同步）' }
  };
  // 键顺序＝属性调整框显示顺序＝快捷插字表单栏位顺序＝组字顺序
  const KINDS = {
    'include':       ['showLabel', 'showDirective', 'folded'],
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
  function buildBools(kind, v) {
    return keysOf(kind).map((k) => {
      const val = v ? v[k] : '';
      return (val === '' || val == null) ? '' : ' ' + k + '=' + val;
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
  function toggleHtml(toggleFn, kind, values) {
    return keysOf(kind).map((k) => {
      const m = BOOL_PARAMS[k];
      return toggleFn(k, m.label, !!(values && values[k]), m.tip || ('临时切换 ' + k));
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
    closeFilterPick(wrap);
    let res = [];
    try { res = (typeof hooks.candidates === 'function') ? hooks.candidates(p, input.value) : []; }
    catch (_) { res = []; }
    Promise.resolve(res).then((cands) => {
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
    document.addEventListener('mousedown', (ev) => {
      const t = ev.target;
      if (typeof document.querySelectorAll !== 'function') return;
      const boxes = document.querySelectorAll('.gp-name-pick-wrap > .gp-return-name-picks');
      Array.prototype.forEach.call(boxes, (b) => {
        if (b.parentNode && !b.parentNode.contains(t)) closeFilterPick(b.parentNode);
      });
    });
  }
  window.GpDirectiveSchema = {
    BOOL_PARAMS: BOOL_PARAMS, KINDS: KINDS, UNIVERSAL: UNIVERSAL,
    keysOf: keysOf, boolsOf: boolsOf, buildBools: buildBools,
    presetBools: presetBools, toggleHtml: toggleHtml,
    filterPickNames: filterPickNames, openFilterPick: openFilterPick
  };
  installFilterPickDelegation();
})();
