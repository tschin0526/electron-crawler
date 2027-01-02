/* ============================================================
 * 🧩 自定义「VIEW 便利贴」引擎（桌面版）
 * ------------------------------------------------------------
 * 这张文件做的事只有一件：照「🔔 提醒」投影贴（calendar-editor.js 的
 * tlViewStickyGroups / tlViewStickyRef）那一套逻辑，用「使用者自己设定的
 * 过滤条件」再多做几张一模一样的投影贴。
 *
 * 与 🔔 的关系：口径完全相同（同一个收集流程、同一个渲染管线、同一套只读规则），
 * 唯一的差别是「哪些行算数」——🔔 写死「带 [[remind:]] 的行」，
 * 这里改成规则里的 关键词／标记／行型态 三个条件。
 *
 * ⚠️ 故意为之的两件事：
 *   1. 🔔 那份代码留在 calendar-editor.js 里，没有搬进来共用。
 *      搬进来会让「投影贴」这个功能同时挂在两个档案上，而 🔔 已经有整套
 *      回归（含与 LITE 端的逐字比对）；改动的风险大于省下的几十行。
 *      ⇒ 改这里的收集／渲染口径时，先看一眼 calendar-editor.js:1176 起的母本，
 *        两边要一起改才不会出现「🔔 跟自定义贴行为不同」。
 *        唯一刻意不同的一处：**0 命中**时自订规则仍建一张贴（贴面写清「这个条件没抓到任何行」，
 *        见 EMPTY_NOTES），而 🔔 是没内容就没这张贴 —— 使用者要能翻到规则标题才知道去哪改。
 *   2. 三条例外口径沿用 🔔（主进程与便利贴窗都按 key 前缀 __view__ 认得它们）：
 *      ① 内容不落盘（key 是保留字，正文每次由行程现算；这张贴的外观／位置照一般便利贴存盘）；
 *      ② 只读（checkbox 不可点、小圆点不开编辑浮层、菜单只留 复制／找出相同）；
 *      ③ 浏览功能与普通便利贴完全一致（清单／翻页／搜索定位／样式）。
 *
 * 存档：规则本体存在主进程的 data/view-sticky-rules.json（全应用共用一份），
 *       这个档案只负责「规则 → 便利贴」，不读档、不写档、不碰 DOM。
 * ============================================================ */
(function (global) {
  'use strict';

  // ★ 2026-12-30：VIEW 多段落「顺序平铺／页签方式」CSS 单一来源——
  //   desktop-note.html / index.html / card-markdown-window.html 均加载本文件，
  //   由下方 gpInstallViewDisplayDelegation 注入一次，供 VIEW 贴、include 结果框与独立窗体共用。
  const VSR_DISPLAY_CSS = `
    /* VIEW 段落标题 tooltip：多段落时 hover 「段落 N」标题即见该段条件；与便利贴标题合并 tooltip 并存 */
    .vsr-seg-hd { position: relative; }
    .vsr-seg-hd[data-tip]:not([data-tip=""]):hover::after {
      content: attr(data-tip);
      position: absolute; left: 0; top: 100%; z-index: 40; margin-top: 5px;
      width: max-content; max-width: 340px; padding: 6px 9px;
      border: 1px solid rgba(212,175,55,.6); border-radius: 8px;
      background: var(--menu-bg, rgba(40,42,54,.98)); color: var(--note-fg, #f2f4f8);
      font: 400 12px/1.45 var(--ui-font, system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif);
      white-space: pre-line; word-break: break-word;
      box-shadow: 0 10px 24px rgba(0,0,0,.35); pointer-events: none; -webkit-app-region: no-drag;
    }
    /* VIEW 胶囊页签 tooltip：页签方式时 .vsr-seg-hd 被隐藏（.vsr-mode-tabs .vsr-seg-hd{display:none}），
       故把同一条「该段条件摘要」tooltip 挂到胶囊 .vsr-tab 上——hover 胶囊即见该段条件。
       与平铺段标题 tooltip 同源（均来自 buildRef 写入的 data-tip）。
       胶囊被 JS 搬到表头 .vsr-tabs-head 时元素仍是 .vsr-tab，同一规则覆盖正文与表头两处。 */
    .vsr-tab[data-tip]:not([data-tip=""]):hover::after {
      content: attr(data-tip);
      position: absolute; left: 0; top: 100%; z-index: 40; margin-top: 5px;
      width: max-content; max-width: 340px; padding: 6px 9px;
      border: 1px solid rgba(212,175,55,.6); border-radius: 8px;
      background: var(--menu-bg, rgba(40,42,54,.98)); color: var(--note-fg, #f2f4f8);
      font: 400 12px/1.45 var(--ui-font, system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif);
      white-space: pre-line; word-break: break-word;
      box-shadow: 0 10px 24px rgba(0,0,0,.35); pointer-events: none; -webkit-app-region: no-drag;
    }
    /* 🆕 VIEW 多段落：顺序平铺／页签方式 随时切换（控件在便利贴正文内，偏好记忆在 localStorage） */
    .vsr-display { margin: 0; }
    .vsr-display-toggle {
      display: flex; gap: 4px; margin: .2em 0 .6em; -webkit-app-region: no-drag; user-select: none;
    }
    .vsr-mode-btn {
      flex: 0 0 auto; cursor: pointer; padding: 2px 10px; border-radius: 999px;
      border: 1px solid color-mix(in srgb, var(--note-fg) 28%, transparent);
      background: transparent; color: var(--note-fg, #5b6170);
      font: 600 11px/1.4 var(--ui-font, system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif);
      opacity: .8;
    }
    .vsr-mode-btn:hover { opacity: 1; }
    .vsr-mode-btn.vsr-active {
      background: color-mix(in srgb, #D4AF37 30%, transparent);
      border-color: #D4AF37; color: var(--note-fg, #1f2430); opacity: 1;
    }
    .vsr-tabs { display: none; flex-wrap: wrap; gap: 4px; margin: 0 0 .6em; }
    .vsr-tab {
      position: relative;
      cursor: pointer; padding: 2px 10px; border-radius: 999px;
      border: 1px solid color-mix(in srgb, var(--note-fg) 24%, transparent);
      background: transparent; color: var(--note-fg, #5b6170);
      font: 600 11px/1.4 var(--ui-font, system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif);
      max-width: 100%; min-width: 0;
    }
    /* 标签文字单独成层做省略号截断：.vsr-tab 本身必须 overflow:visible，否则条件 tooltip(::after, top:100%) 会被按钮 overflow:hidden 裁掉 */
    .vsr-tab-label { display: block; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .vsr-tab:hover { border-color: #D4AF37; }
    .vsr-tab.vsr-active {
      background: color-mix(in srgb, #D4AF37 30%, transparent);
      border-color: #D4AF37; color: var(--note-fg, #1f2430);
    }
    /* 顺序平铺（默认）：页签栏隐藏，所有段落堆叠显示（含各自 .vsr-seg-hd 标题） */
    .vsr-display.vsr-mode-flat .vsr-tabs { display: none; }
    .vsr-display.vsr-mode-flat .vsr-seg { display: block; }
    .vsr-display.vsr-mode-flat .vsr-seg-hd { display: block; }
    /* 页签方式：显示页签栏、隐藏段落内标题、仅显示 active 段落 */
    .vsr-display.vsr-mode-tabs .vsr-tabs { display: flex; }
    .vsr-display.vsr-mode-tabs .vsr-seg { display: none; }
    .vsr-display.vsr-mode-tabs .vsr-seg.vsr-active { display: block; }
    .vsr-display.vsr-mode-tabs .vsr-seg-hd { display: none; }
  `;
  function gpEnsureViewDisplayStyle() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById('vsr-display-style')) return;
    const st = document.createElement('style');
    st.id = 'vsr-display-style';
    st.textContent = VSR_DISPLAY_CSS;
    document.head.appendChild(st);
  }
  // ★ 2026-12-30：页签切换委托（主窗 include 结果框 / 独立窗体 / 未自带处理的宿主）。
  //   desktop-note.js 有自己的 VIEW 贴模式记忆与表头搬迁，置 window.gpViewDisplayOwnHandler=true 跳过，避免双写。
  // include 结果框／懒渲染预览／独立窗体共用的页签点击口径（单一来源）；
  //   desktop-note.js 因 gpViewDisplayOwnHandler=true 跳过 document 委托，改由本函数显式复用。
  function gpToggleIncludeViewDisplay(t) {
    const disp = t && t.closest && t.closest('.vsr-display');
    if (!disp) return false;
    // 全端共用单一偏好（像素一致，⛔各框分叉）
    const scope = 'inc';
    const store = (typeof localStorage !== 'undefined') ? localStorage : null;
    const segCount = Math.max(0, parseInt(disp.getAttribute('data-segs') || '0', 10) || 0);
    let mode = disp.classList.contains('vsr-mode-tabs') ? 'tabs' : 'flat';
    let active = 0;
    const cur = disp.querySelector('.vsr-seg.vsr-active');
    if (cur) active = parseInt(cur.getAttribute('data-seg'), 10) || 0;
    if (t.classList.contains('vsr-mode-btn')) {
      mode = t.getAttribute('data-mode') === 'tabs' ? 'tabs' : 'flat';
      if (store) store.setItem('vsr-inc-mode:' + scope, mode);
    } else if (t.classList.contains('vsr-tab')) {
      const s = parseInt(t.getAttribute('data-seg'), 10);
      if (!isFinite(s) || s < 0 || s >= segCount) return false;
      active = s;
      if (store) store.setItem('vsr-inc-active:' + scope, String(s));
    } else return false;
    disp.classList.toggle('vsr-mode-tabs', mode === 'tabs');
    disp.classList.toggle('vsr-mode-flat', mode !== 'tabs');
    const root = t.closest('.gp-include-box') || disp;
    if (root.querySelectorAll) {
      root.querySelectorAll('.vsr-mode-btn').forEach((b) => b.classList.toggle('vsr-active', b.getAttribute('data-mode') === mode));
      root.querySelectorAll('.vsr-tab').forEach((b) => b.classList.toggle('vsr-active', parseInt(b.getAttribute('data-seg'), 10) === active));
      root.querySelectorAll('.vsr-seg').forEach((b) => b.classList.toggle('vsr-active', parseInt(b.getAttribute('data-seg'), 10) === active));
    }
    return true;
  }
  function gpInstallViewDisplayDelegation() {
    gpEnsureViewDisplayStyle();
    if (typeof document === 'undefined' || !document.addEventListener || global.__gpViewDisplayDelegated) return;
    global.__gpViewDisplayDelegated = true;
    document.addEventListener('click', (e) => {
      if (global.gpViewDisplayOwnHandler) return;
      const t = e.target && e.target.closest && e.target.closest('.vsr-mode-btn, .vsr-tab');
      if (t) gpToggleIncludeViewDisplay(t);
    });
  }
  // 注入并应用 include 结果框/独立窗体里 VIEW 页签的默认模式（默认页签方式，偏好可记忆）。
  function gpApplyIncludeViewDisplay(root) {
    gpEnsureViewDisplayStyle();
    if (typeof document === 'undefined') return;
    const scopeRoot = root && root.querySelectorAll ? root : document;
    const store = (typeof localStorage !== 'undefined') ? localStorage : null;
    if (scopeRoot.querySelectorAll) {
      scopeRoot.querySelectorAll('.vsr-display').forEach((disp) => {
        if (disp.__vsrIncApplied) return;
        disp.__vsrIncApplied = true;
        const scope = 'inc';
        let mode = 'tabs', active = 0;
        if (store) {
          const m = store.getItem('vsr-inc-mode:' + scope);
          if (m === 'flat' || m === 'tabs') mode = m;
          const a = parseInt(store.getItem('vsr-inc-active:' + scope), 10);
          if (isFinite(a) && a >= 0 && a < (parseInt(disp.getAttribute('data-segs'), 10) || 0)) active = a;
        }
        disp.classList.toggle('vsr-mode-tabs', mode === 'tabs');
        disp.classList.toggle('vsr-mode-flat', mode !== 'tabs');
        if (disp.querySelectorAll) {
          disp.querySelectorAll('.vsr-mode-btn').forEach((b) => b.classList.toggle('vsr-active', b.getAttribute('data-mode') === mode));
          disp.querySelectorAll('.vsr-tab').forEach((b) => b.classList.toggle('vsr-active', parseInt(b.getAttribute('data-seg'), 10) === active));
          disp.querySelectorAll('.vsr-seg').forEach((b) => b.classList.toggle('vsr-active', parseInt(b.getAttribute('data-seg'), 10) === active));
        }
      });
    }
  }
  // HTML 字符串口径：在主窗 include 正文展开阶段就先套好页签默认，避免 observer 异步触发前闪一帧平铺。
  function gpApplyIncludeViewDisplayHtml(html) {
    const s = String(html == null ? '' : html);
    if (!s || s.indexOf('vsr-display') < 0 || typeof document === 'undefined' || !document.createElement) return s;
    const wrap = document.createElement('div');
    wrap.innerHTML = s;
    gpApplyIncludeViewDisplay(wrap);
    return wrap.innerHTML;
  }
  gpInstallViewDisplayDelegation();
  // 主窗/独立窗体：正文由各端异步重建，挂轻量 MutationObserver 只认新增的 .vsr-display，
  //   ⛔不在 desktop-note.html 上抢它的 VIEW 贴模式记忆（gpViewDisplayOwnHandler）。
  //   card-markdown-window.html 在 <head> 加载本文件（此时 document.body 为 null），故挂 documentElement。
  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.documentElement && !global.gpViewDisplayOwnHandler) {
    const obs = new MutationObserver((muts) => {
      let hit = false;
      for (let i = 0; i < muts.length; i++) {
        const list = muts[i].addedNodes || [];
        for (let j = 0; j < list.length; j++) {
          const n = list[j];
          if (!n || n.nodeType !== 1) continue;
          if ((n.classList && n.classList.contains('vsr-display')) || (n.querySelector && n.querySelector('.vsr-display'))) { hit = true; break; }
        }
        if (hit) break;
      }
      if (hit) gpApplyIncludeViewDisplay(document);
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
    if (document.readyState === 'loading' && document.addEventListener) {
      document.addEventListener('DOMContentLoaded', () => gpApplyIncludeViewDisplay(document));
    }
  }

  // ===== 🆕 2026-12-11：emoji 短代码（GFM :name:）↔ 字符，四端单一来源 =====
  //   数据源沿用宿主已加载的 vendor/gemoji-data.js（约 1900 条，含 herb → 🌿）。
  //   花刮号指令原文只写短代码（emoji=:herb:），渲染层才转字符，避免 emoji 混进纯文本。
  const GEMOJI = (global && global.gemojiData) || {};
  const CHAR_TO_SHORT = {};
  Object.keys(GEMOJI).forEach((name) => {
    const glyph = GEMOJI[name];
    if (glyph && !CHAR_TO_SHORT[glyph]) CHAR_TO_SHORT[glyph] = ':' + name + ':';
  });
  function emojiShortOf(value) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return '';
    const name = raw.replace(/^:+|:+$/g, '').toLowerCase();
    if (GEMOJI[name]) return ':' + name + ':';
    if (CHAR_TO_SHORT[raw]) return CHAR_TO_SHORT[raw];
    const lead = Array.from(raw)[0] || '';
    if (CHAR_TO_SHORT[lead]) return CHAR_TO_SHORT[lead];
    return /^[a-z0-9_+-]+$/i.test(name) ? ':' + name + ':' : raw;
  }
  function emojiGlyphOf(value) {
    const short = emojiShortOf(value);
    return GEMOJI[short.replace(/^:+|:+$/g, '')] || short;
  }
  function emojiEntries(query) {
    const q = String(query == null ? '' : query).trim().toLowerCase().replace(/^:+|:+$/g, '');
    const out = [];
    Object.keys(GEMOJI).forEach((name) => {
      if (q && name.indexOf(q) < 0 && GEMOJI[name].indexOf(q) < 0) return;
      out.push({ name: name, short: ':' + name + ':', glyph: GEMOJI[name] });
    });
    return out;
  }
  let gpEmojiPickerRoot = null;
  let gpEmojiPickerInput = null;
  function emojiPickerEnsure() {
    if (gpEmojiPickerRoot || !global.document) return gpEmojiPickerRoot;
    const doc = global.document;
    const root = doc.createElement('div');
    root.className = 'gp-emoji-picker';
    root.id = 'gpEmojiPicker';
    root.hidden = true;
    root.innerHTML = '<div class="gp-emoji-picker-box">' +
      '<div class="gp-emoji-picker-head"><span>选 emoji（GitHub 短代码）</span>' +
      '<span class="gp-emoji-picker-count"></span>' +
      '<input type="search" class="gp-emoji-picker-search" placeholder="搜索名称或字符，如 herb / 🌿" spellcheck="false" autocomplete="off">' +
      '<button type="button" class="gp-emoji-picker-close" title="关闭">✕</button></div>' +
      '<div class="gp-emoji-picker-grid"></div>' +
      '<div class="gp-emoji-picker-empty" hidden>找不到相符的 emoji</div></div>';
    (doc.body || doc.documentElement).appendChild(root);
    const search = root.querySelector('.gp-emoji-picker-search');
    search.addEventListener('input', () => emojiPickerRender(search.value));
    root.addEventListener('click', (ev) => {
      if (!ev.target || !ev.target.closest) return;
      ev.stopImmediatePropagation();
      if (ev.target === root || ev.target.closest('.gp-emoji-picker-close')) {
        emojiPickerClose(); return;
      }
      const item = ev.target.closest('.gp-emoji-picker-item');
      if (!item || !gpEmojiPickerInput) return;
      gpEmojiPickerInput.value = item.getAttribute('data-gp-emoji-short') || '';
      // 🆕 2026-12-14：用「选 emoji」浮层挑选项时，自动勾「重启后展开」并打 open-touched。
      //   否则 dispatch 的 change 走 ApplyFold 时会按「openTouched=false」把 checkbox 设回原文值
      //   （原文无 emojiOpen → false），勾选留不住。手动打字设 emoji 不经过这里，行为不变。
      //   ⚠️ 只在抽屉 .gp-emoji-fold-row 内操作；快捷插字表单无此结构，自然跳过。
      const foldRow = gpEmojiPickerInput.closest ? gpEmojiPickerInput.closest('.gp-emoji-fold-row') : null;
      const openCtrl = foldRow && foldRow.querySelector ? foldRow.querySelector('[data-gp-temp-param="emojiOpen"]') : null;
      if (openCtrl && openCtrl.type === 'checkbox') {
        openCtrl.checked = true;
        openCtrl.setAttribute('data-gp-emoji-open-touched', '1');
      }
      if (typeof Event === 'function') {
        gpEmojiPickerInput.dispatchEvent(new Event('input', { bubbles: true }));
        gpEmojiPickerInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      emojiPickerClose();
    });
    root.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); emojiPickerClose(); }
    });
    gpEmojiPickerRoot = root;
    return root;
  }
  function emojiPickerRender(query) {
    if (!gpEmojiPickerRoot) return;
    const doc = gpEmojiPickerRoot.ownerDocument;
    const grid = gpEmojiPickerRoot.querySelector('.gp-emoji-picker-grid');
    const empty = gpEmojiPickerRoot.querySelector('.gp-emoji-picker-empty');
    const count = gpEmojiPickerRoot.querySelector('.gp-emoji-picker-count');
    // 不再截断：数据源约 1900 条全部可浏览；用 fragment 一次性插入，避免逐条重排。
    const list = emojiEntries(query);
    const frag = doc.createDocumentFragment();
    list.forEach((e) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'gp-emoji-picker-item';
      b.setAttribute('data-gp-emoji-short', e.short);
      b.title = e.short;
      b.textContent = e.glyph;
      frag.appendChild(b);
    });
    grid.textContent = '';
    grid.appendChild(frag);
    if (count) count.textContent = '共 ' + list.length + ' 条';
    empty.hidden = list.length > 0;
  }
  function emojiPickerOpen(input) {
    const root = emojiPickerEnsure();
    if (!root || !input) return;
    gpEmojiPickerInput = input;
    const search = root.querySelector('.gp-emoji-picker-search');
    search.value = '';
    emojiPickerRender('');
    root.hidden = false;
    search.focus();
  }
  function emojiPickerClose() {
    if (!gpEmojiPickerRoot) return;
    gpEmojiPickerRoot.hidden = true;
    gpEmojiPickerInput = null;
  }
  if (global.document && global.document.addEventListener) {
    global.document.addEventListener('click', (ev) => {
      const t = ev.target;
      if (!t || !t.closest) return;
      const btn = t.closest('[data-gp-emoji-pick]');
      if (!btn) return;
      ev.preventDefault();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      const row = btn.closest('.gp-emoji-fold-row, .gp-emoji-control, .nm-row') || btn.parentNode;
      const input = row && row.querySelector
        ? row.querySelector('input[data-gp-temp-param="emoji"], input[data-gp-emoji-input], input[id="nmf_emoji"]') : null;
      if (input) emojiPickerOpen(input);
    }, true);
    global.document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && gpEmojiPickerRoot && !gpEmojiPickerRoot.hidden) {
        ev.preventDefault();
        if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
        emojiPickerClose();
      }
    }, true);
  }
  global.GpEmojiShort = {
    shortOf: emojiShortOf, glyphOf: emojiGlyphOf, entries: emojiEntries,
    openPicker: emojiPickerOpen, closePicker: emojiPickerClose
  };

  // ===== 2026-12-11：Caption=...（所有花刮号指令通用标题说明） =====
  //   原文只存参数，显示层生成 .gp-caption；emoji 存在时插在 emoji 后，否则插在标题开头。
  function gpCaptionUnescape(raw) {
    return String(raw == null ? '' : raw).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  function gpCaptionEscape(raw) {
    return String(raw == null ? '' : raw).replace(/\r?\n/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }
  function gpCaptionRead(directive) {
    const s = String(directive == null ? '' : directive);
    let depth = 0, quote = '';
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '\\') { i++; continue; }
      if (quote) { if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'" || ch === '“' || ch === '‘') {
        quote = (ch === '“') ? '”' : (ch === '‘') ? '’' : ch; continue;
      }
      if (ch === '{') { depth++; continue; }
      if (ch === '}') { depth = Math.max(0, depth - 1); continue; }
      if (depth !== 1) continue;
      const m = s.slice(i).match(/^Caption\s*=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|“([^”]*)”|‘([^’]*)’|([^\s}]+))/i);
      if (!m) continue;
      const v = [m[1], m[2], m[3], m[4], m[5]].find((x) => x != null);
      return gpCaptionUnescape(v).trim();
    }
    return '';
  }
  function gpCaptionStrip(directive) {
    const s = String(directive == null ? '' : directive);
    let depth = 0, quote = '', start = -1, end = -1;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '\\') { i++; continue; }
      if (quote) { if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'" || ch === '“' || ch === '‘') {
        quote = (ch === '“') ? '”' : (ch === '‘') ? '’' : ch; continue;
      }
      if (ch === '{') { depth++; continue; }
      if (ch === '}') { depth = Math.max(0, depth - 1); continue; }
      if (depth !== 1 || start >= 0) continue;
      const m = s.slice(i).match(/^Caption\s*=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|“([^”]*)”|‘([^’]*)’|([^\s}]+))/i);
      if (m) { start = i; end = i + m[0].length; i = end - 1; }
    }
    if (start < 0) return s;
    return (s.slice(0, start) + ' ' + s.slice(end)).replace(/[ \t]{2,}/g, ' ').trim();
  }
  function gpCaptionAppend(directive, value) {
    const clean = gpCaptionStrip(directive);
    const text = String(value == null ? '' : value).trim();
    if (!text || !/\{\s*\w/.test(clean)) return clean;
    return clean.replace(/\s*\}\s*$/, ' Caption="' + gpCaptionEscape(text) + '" }');
  }
  function gpDirectiveTooltipText(host) {
    if (!host) return '';
    const cur = host.querySelector ? (host.querySelector('.gp-drawer-directive') || host.querySelector('.gp-exec-directive-code')) : null;
    // 🆕 2027-01-01：抽屉两栏已按嵌套缩进显示 → tooltip 优先取 data-raw（单行原文）
    const curRaw = cur ? String((cur.getAttribute && cur.getAttribute('data-raw')) || cur.textContent || '').trim() : '';
    if (curRaw) return curRaw;
    const dirEl = host.querySelector ? host.querySelector('.gp-include-directive') : null;
    if (dirEl && String(dirEl.textContent || '').trim()) return String(dirEl.textContent).trim();
    return String(host.getAttribute('data-gp-caption-directive') || host.getAttribute('data-gp-locate-directive') || '').trim();
  }
  function gpCaptionTooltip(host) {
    if (!host || !host.querySelectorAll) return;
    const text = gpDirectiveTooltipText(host);
    if (!text) return;
    const targets = [];
    const btn = host.querySelector('.gp-emoji-fold-toggle');
    if (btn) targets.push(btn);
    Array.prototype.forEach.call(host.querySelectorAll('.gp-caption') || [], (c) => targets.push(c));
    const inline = host.nextElementSibling;
    if (inline && inline.classList && inline.classList.contains('gp-caption-inline')) targets.push(inline);
    targets.forEach((el) => { if (el.title !== text) el.title = text; });
  }
  function gpCaptionApply(scope) {
    const root = scope && scope.querySelectorAll ? scope
      : (global.document && global.document.querySelectorAll ? global.document : null);
    if (!root) return;
    const hosts = [];
    if (root.matches && root.matches('.gp-include-box, .gp-locate-go, .gp-name-ref')) hosts.push(root);
    Array.prototype.forEach.call(root.querySelectorAll('.gp-include-box, .gp-locate-go, .gp-name-ref') || [], (h) => hosts.push(h));
    hosts.forEach((host) => {
      const dirEl = host.querySelector ? host.querySelector('.gp-include-directive') : null;
      const raw = dirEl ? String(dirEl.textContent || '')
        : String(host.getAttribute('data-gp-caption-directive') || host.getAttribute('data-gp-locate-directive') || '');
      let caption = gpCaptionRead(raw);
      const capCtrl = host.querySelector ? host.querySelector('[data-gp-temp-param="caption"]') : null;
      if (capCtrl && capCtrl.getAttribute('data-gp-caption-touched') === '1') {
        caption = String(capCtrl.value == null ? '' : capCtrl.value).trim();
      } else if (capCtrl && String(capCtrl.value == null ? '' : capCtrl.value) !== caption) {
        // 与 emoji 输入栏同口径：启动/翻页后把原文值同步回控件，不需要先按「原文初始化」。
        capCtrl.value = caption;
      }
      const legend = host.querySelector ? host.querySelector('.gp-include-label') : null;
      if (legend) {
        let cap = null;
        Array.prototype.forEach.call(legend.children || [], (c) => {
          if (c.classList && c.classList.contains('gp-caption')) cap = c;
        });
        if (!caption) {
          if (cap && cap.parentNode) cap.parentNode.removeChild(cap);
          gpCaptionTooltip(host);
          return;
        }
        if (!cap) {
          const doc = host.ownerDocument || global.document;
          cap = doc.createElement('span');
          cap.className = 'gp-caption';
          const btn = legend.querySelector('.gp-emoji-fold-toggle');
          if (btn && btn.nextSibling) legend.insertBefore(cap, btn.nextSibling);
          else legend.appendChild(cap);
        }
        if (cap.textContent !== caption) cap.textContent = caption;
        gpCaptionTooltip(host);
        return;
      }
      // 跳转型胶囊：Caption 作为紧跟在胶囊后的兄弟节点，不改按钮自身文本。
      let cap = host.nextElementSibling;
      if (!cap || !cap.classList || !cap.classList.contains('gp-caption-inline')) {
        if (!caption) { gpCaptionTooltip(host); return; }
        const doc = host.ownerDocument || global.document;
        cap = doc.createElement('span');
        cap.className = 'gp-caption-inline';
        if (host.parentNode) host.parentNode.insertBefore(cap, host.nextSibling);
      }
      if (!caption) { if (cap.parentNode) cap.parentNode.removeChild(cap); gpCaptionTooltip(host); return; }
      if (cap.textContent !== caption) cap.textContent = caption;
      gpCaptionTooltip(host);
    });
  }
  if (global.document && global.document.addEventListener) {
    const markTouched = (ev) => {
      const t = ev.target;
      if (!t || !t.getAttribute) return;
      const key = t.getAttribute('data-gp-temp-param');
      if (key === 'caption') t.setAttribute('data-gp-caption-touched', '1');
      else if (key === 'emojiOpen') t.setAttribute('data-gp-emoji-open-touched', '1');
    };
    global.document.addEventListener('input', markTouched, true);
    global.document.addEventListener('change', markTouched, true);
  }
  global.GpCaption = {
    read: gpCaptionRead, strip: gpCaptionStrip, append: gpCaptionAppend,
    apply: gpCaptionApply, tooltip: gpCaptionTooltip
  };

  // ===== key：投影贴的身份证 =====
  //   🔔 的 key 是 '__view__'（历史保留字，也是没有 ruleId 时的形状）；
  //   自定义贴是 '__view__:<规则 id>'。主进程与便利贴窗都用「前缀」判断它是投影贴。
  const KEY_PREFIX = '__view__';
  const viewKeyOf = (ruleId) => (ruleId === '__builtin_remind__' || !ruleId)
    ? KEY_PREFIX : KEY_PREFIX + ':' + ruleId;
  const isViewKey = (key) => {
    const s = String(key == null ? '' : key);
    return s === KEY_PREFIX || s.indexOf(KEY_PREFIX + ':') === 0;
  };

  // ===== 行型态判定（三个正则与 🔔 的 TL_VIEW_*_RE 同名同值，别单独调这里）=====
  const TASK_RE = /^-\s+\[([ xX])\]\s?([\s\S]*)$/;                                       // = TL_VIEW_TASK_RE
  // 渲染 checkbox 行时要保留原始缩进 → 这条多带一个「行首空白」捕获组（＝🔔 的 tlViewTaskLineHtml 内联式）
  const TASK_LINE_RE = /^(\s*)-\s+\[([ xX])\]\s?([\s\S]*)$/;
  const DONE_CHECK_RE = /^[ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+\[[xX]\](?=[ \t]|$)/; // = TL_VIEW_DONE_CHECK_RE
  const LIST_ITEM_RE = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\S/;                              // = TL_VIEW_LIST_ITEM_RE
  const QUOTE_RE = /^>[ \t]*/;
  const HEADING_RE = /^#{1,6}(\s|$)/;
  const FENCE_RE = /^\s*(```|~~~)/;
  const ROW_TYPES = ['todo', 'done', 'list', 'para', 'quote', 'heading'];
  const ROW_TYPE_LABEL = {
    todo: '未完成 checkbox', done: '已完成 checkbox', list: '列表项',
    para: '段落／纯文字', quote: '引用（>）', heading: '标题（#）'
  };
  // ===== 🆕 启动通知：勾了「通知讯息」的 VIEW 贴，在便利贴启动时先闪烁显示 =====
  //   这两个值属于「显示行为」不是过滤条件，但同样收在规则里（维护作业唯一写入端）。
  //   默认不勾；秒数默认 15 秒，夹在 1–600 秒（避免 0 秒／负数／浮夸值）。
  const NOTIFY_DEFAULT_SECONDS = 15;
  const NOTIFY_MIN_SECONDS = 1;
  const NOTIFY_MAX_SECONDS = 600;
  function normalizeNotifySeconds(v) {
    const n = typeof v === 'number' && isFinite(v) ? Math.round(v) : NOTIFY_DEFAULT_SECONDS;
    return Math.min(NOTIFY_MAX_SECONDS, Math.max(NOTIFY_MIN_SECONDS, n));
  }
  // 是否要当启动通知：必须是启用中的规则且勾了通知
  function isNotifyRule(rule) {
    const r = normalizeRule(rule);
    return r.enabled && r.notify === true;
  }

  const BUILTIN_REMIND_RULE = {
    id: '__builtin_remind__',
    title: '🔔 提醒',
    enabled: true,
    keywords: [],
    keywordMode: 'ANY',
    marker: 'remind',
    caseSensitive: false,
    emptyBehavior: 'hide',
    builtin: true,
    notify: false,
    notifySeconds: NOTIFY_DEFAULT_SECONDS,
    rowTypes: { todo: true, done: false, list: true, para: true, quote: true, heading: true }
  };
  const MARKERS = [
    { value: '', label: '不限（有命中条件就算）' },
    { value: 'remind', label: '[[remind:…]] 提醒标记' },
    { value: 'bookmark', label: '[[bookmark:…]] 收藏标记' },
    { value: 'alert', label: '[[alert:…]] 闹铃标记' },
    { value: 'cr', label: '[[cr:…]] 建立日期标记' },
    { value: 'dl', label: '[[dl:…]] deadline 标记' },
    { value: 'cp', label: '[[cp:…]] completed 标记' }
  ];

  // 一行属于哪种「型态」。判定顺序＝🔔 的过滤顺序：围栏 > 已打勾 > checkbox > 列表 > 引用 > 标题 > 段落。
  function rowTypeOf(rawLine, trimmed) {
    if (DONE_CHECK_RE.test(rawLine)) return 'done';
    if (TASK_RE.test(trimmed)) return 'todo';
    if (LIST_ITEM_RE.test(rawLine)) return 'list';
    if (QUOTE_RE.test(trimmed)) return 'quote';
    if (HEADING_RE.test(trimmed)) return 'heading';
    return 'para';
  }

  // ===== 规则：读进来的 JSON 一律先归一化（缺字段补默认值，脏值不让它炸）=====
  // 段落（segment）：每一段＝一个完整的搜索（关键词＋标记＋模式＋大小写＋行型态）。
  //   旧版规则没有 segments 字段 → 用顶层条件合成「单一段落」（向后兼容，外观与旧版一致）。
  function normalizeSegment(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const kw = Array.isArray(s.keywords) ? s.keywords
      : (typeof s.keywords === 'string' ? String(s.keywords).split(/[,，、\n]/) : []);
    const tags = Array.isArray(s.tags) ? s.tags
      : (typeof s.tags === 'string' ? String(s.tags).split(/[,，、\n]/) : []);
    const marker = MARKERS.some((m) => m.value === s.marker) ? s.marker : '';
    const rt = s.rowTypes && typeof s.rowTypes === 'object' ? s.rowTypes : null;  // null＝继承规则层
    // 🆕 日期条件：建档日(cr)／完成日(cp)／预计完成(dl)，两种比较口径——固定日期(kind 省略) 或 距今天数(kind:'age')：
    //   • 固定日期：该日期 比较 设定日(value: YYYY-MM-DD)；
    //   • 距今天数：该日期 到今天 经过 N 天（ageDays = today − d），再拿 N 跟 days 比较（> 超过／< 不到／= 正好）。
    //   两者都限定小事件勾选状态(doneState)。合法条件＝field + op + (固定日期的 value ｜ 距今天数的 days≥0)。
    const FIELDS = { cr: 1, dl: 1, cp: 1, ev: 1 }, OPS = { '>': 1, '<': 1, '=': 1 }, DONE = { any: 1, undone: 1, done: 1 };
    const dc = (s.dateCond && typeof s.dateCond === 'object') ? s.dateCond : null;
    let dateCond = null;
    if (dc && FIELDS[dc.field] && OPS[dc.op]) {
      const doneState = DONE[dc.doneState] ? dc.doneState : 'any';
      if (dc.kind === 'age') {
        const rawDays = typeof dc.days === 'number' ? Math.round(dc.days) : parseInt(String(dc.days), 10);
        if (isFinite(rawDays) && rawDays >= 0) dateCond = { field: dc.field, op: dc.op, kind: 'age', days: rawDays, doneState };
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(dc.value || '')) {
        dateCond = { field: dc.field, op: dc.op, value: dc.value, doneState };
      }
    }
    return {
      title: String(s.title == null ? '' : s.title).replace(/\s+/g, ' ').trim(),
      keywords: kw.map((x) => String(x == null ? '' : x).trim()).filter(Boolean),
      keywordMode: s.keywordMode === 'ALL' ? 'ALL' : 'ANY',
      tags: tags.map((x) => String(x == null ? '' : x).trim()).filter(Boolean),
      tagMode: s.tagMode === 'ALL' ? 'ALL' : 'ANY',
      detail: s.detail === false ? false : true,   // false＝只显示事件标题（不收明细行）
      includeDoneEvents: s.includeDoneEvents === false ? false : true,  // 标题模式下是否也列「已完成」事件的标题（默认列）
      // 🆕 单开关「只列含未完 checkbox 的事件」：① 收录判定只看是否真有未打勾 checkbox 行（type==='todo'）→ 隐藏无子项的纯标题事件（台雄生日等）；
      //   ② 事件级「未完成」闸门对「已勾完成却仍含未完 checkbox」的事件放行（保留「留尾巴」资料）。二者同源（都围绕「未完 checkbox」），
      //      合并为单一开关，去掉维护窗两个语义重叠的勾选框（用户 2026-11-03 指摘冗余）。旧配置 keepUndoneInDone 视为同义开启，平滑迁移。
      hideNoHitEvents: s.hideNoHitEvents === true || s.keepUndoneInDone === true,
      marker: marker,
      dateCond: dateCond,
      caseSensitive: !!s.caseSensitive,
      rowTypes: rt ? {
        todo: rt.todo !== false,
        done: rt.done === true,        // 默认不收已打勾（与 🔔 同口径：打勾＝不必再提醒）
        list: rt.list !== false,
        para: rt.para !== false,
        quote: rt.quote !== false,
        heading: rt.heading !== false
      } : null
    };
  }
  function blankSegment() { return normalizeSegment({ title: '', keywords: [], keywordMode: 'ANY', tags: [], tagMode: 'ANY', detail: true, includeDoneEvents: true, marker: '', caseSensitive: false, rowTypes: null }); }
  function normalizeRule(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const rt = r.rowTypes && typeof r.rowTypes === 'object' ? r.rowTypes : {};
    const ruleRowTypes = {
      todo: rt.todo !== false, done: rt.done === true, list: rt.list !== false,
      para: rt.para !== false, quote: rt.quote !== false, heading: rt.heading !== false
    };
    // 段落：优先用显式 segments；否则（旧版规则）用顶层条件合成单一段落
    let segments;
    if (Array.isArray(r.segments) && r.segments.length) segments = r.segments.map(normalizeSegment);
    else segments = [normalizeSegment({
      title: '', keywords: r.keywords, keywordMode: r.keywordMode,
      marker: r.marker, caseSensitive: r.caseSensitive, rowTypes: r.rowTypes
    })];
    segments.forEach((s) => { if (!s.rowTypes) s.rowTypes = ruleRowTypes; });  // 未明写行型态→继承规则层
    return {
      id: String(r.id == null ? '' : r.id),
      title: String(r.title == null ? '' : r.title).replace(/\s+/g, ' ').trim() || '自定义便利贴',
      enabled: r.enabled !== false,
      segments: segments,
      emptyBehavior: r.emptyBehavior === 'hide' ? 'hide' : 'show',
      builtin: r.builtin === true,
      // 🆕 内置「提醒」规则改为「可编辑但不可删」：不再因为 builtin 而自动 readonly。
      //   readonly 只留给显式标记 r.readonly===true 的规则（目前没有），保留这个字段以备将来锁定用。
      readonly: r.readonly === true,
      // 🆕 启动通知（便利贴启动时先闪烁显示这张贴，秒数到或手动关闭后才进正常显示）
      notify: r.notify === true,
      notifySeconds: normalizeNotifySeconds(r.notifySeconds)
    };
  }
  function normalizeList(list) {
    return (Array.isArray(list) ? list : []).filter((r) => r && typeof r === 'object').map(normalizeRule);
  }
  function newRuleId() { return 'vsr-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7); }
  function blankRule() { return normalizeRule({ id: newRuleId(), title: '' }); }
  function builtinRules() { return [normalizeRule(BUILTIN_REMIND_RULE)]; }

  // 单段条件文案（不含「段落」前缀）：维护窗清单、徽标弹层、段落标题共用，保证同口径。
  //   ⚠️ 标记用「标记＝remind」而不是「[[remind:…]]」——后者会被 termDefs 当胶囊解析，
  //      这里只是说明文字，不能出现成对的双方括号。
  function conditionText(cond) {
    if (!cond) return '⚠ 没有条件（不会抓到内容）';
    // 🆕 只显示事件标题：带标签条件的段落自动走此模式（用户 2026-10-31 要求标签搜索只列标题）；
    //    行级条件（标记／行型态）在此模式不适用，只列事件级条件＋明确标注「只显示事件标题」。
    const titleOnly = (cond.tags && cond.tags.length > 0) || cond.detail === false;
    if (titleOnly) {
      const parts = [];
      if (cond.tags && cond.tags.length) parts.push('标签' + (cond.tagMode === 'ALL' ? '全有' : '任一') + '：' + cond.tags.join('、'));
      if (cond.keywords && cond.keywords.length) parts.push('标题关键词' + (cond.keywordMode === 'ALL' ? '全中' : '任一') + '：' + cond.keywords.join('、') + (cond.caseSensitive ? '（区分大小写）' : ''));
      if (!parts.length) parts.push('⚠ 没有条件（不会抓到内容）');
      parts.push('只显示事件标题');
      if (cond.includeDoneEvents === false) parts.push('（不含已完成事件）');
      return parts.join(' ＋ ');
    }
    const parts = [];
    if (cond.marker) parts.push('标记＝' + cond.marker);
    if (cond.keywords.length) parts.push('关键词' + (cond.keywordMode === 'ALL' ? '全中' : '任一') + '：' + cond.keywords.join('、') + (cond.caseSensitive ? '（区分大小写）' : ''));
    if (cond.tags && cond.tags.length) parts.push('标签' + (cond.tagMode === 'ALL' ? '全有' : '任一') + '：' + cond.tags.join('、'));
    if (cond.dateCond) {
      const fld = { cr: '建档日期', dl: '预计完成', cp: '完成日期', ev: '事件日期' }[cond.dateCond.field] || cond.dateCond.field;
      const st = { undone: '未完成', done: '已完成', any: '' }[cond.dateCond.doneState] || '';
      if (cond.dateCond.kind === 'age') {
        // 距今天数口径（直觉版）：> 距离今天 N 天后（未来侧）／< 距离今天 N 天前（过去侧）／= 距今天正好 N 天
        const opAge = {
          '>': '距离今天 ' + cond.dateCond.days + ' 天后',
          '<': '距离今天 ' + cond.dateCond.days + ' 天前',
          '=': '距离今天 正好 ' + cond.dateCond.days + ' 天'
        }[cond.dateCond.op] || cond.dateCond.op;
        parts.push(fld + ' ' + opAge + (st ? '（' + st + '）' : ''));
      } else {
        const op = { '>': '晚于', '<': '早于', '=': '等于' }[cond.dateCond.op] || cond.dateCond.op;
        parts.push(fld + op + cond.dateCond.value + (st ? '（' + st + '）' : ''));
      }
    }
    if (!parts.length) parts.push('⚠ 没有条件（不会抓到内容）');
    const types = ROW_TYPES.filter((t) => cond.rowTypes && cond.rowTypes[t]).map((t) => ROW_TYPE_LABEL[t]);
    parts.push('行型态：' + (types.join('／') || '无'));
    if (cond.hideNoHitEvents) parts.push('只列含未完 checkbox 的事件（隐藏无子项纯标题、保留已勾完成却留尾巴）');
    return parts.join(' ＋ ');
  }
  // 规则摘要（人类可读）：单段＝旧格式（与旧版一致）；多段＝「共 N 段：段落1（…）｜段落2（…）」。
  function ruleSummary(rule) {
    const r = normalizeRule(rule);
    if (r.segments.length === 1) return conditionText(r.segments[0]);
    return '共 ' + r.segments.length + ' 段：' + r.segments.map((s, i) =>
      '段落' + (i + 1) + (s.title ? '：' + s.title : '') + '（' + conditionText(s) + '）').join(' ｜ ');
  }

  // 这一段是否算「有搜索条件」（关键词／标记至少要有一个）；整条规则＝任一段有即可
  function segmentHasCondition(seg) {
    return !!seg && (seg.keywords.length > 0 || !!seg.marker || (seg.tags && seg.tags.length > 0) || !!seg.dateCond);
  }
  function ruleHasCondition(rule) {
    return (rule && Array.isArray(rule.segments) ? rule.segments : []).some(segmentHasCondition);
  }
  function lineHitsRule(line, trimmed, cond) {
    if (cond.marker && !new RegExp('\\[\\[' + cond.marker + ':', 'i').test(line)) return false;
    if (!cond.keywords.length) return true;
    const hay = cond.caseSensitive ? trimmed : trimmed.toLowerCase();
    const ok = cond.keywords.map((k) => (cond.caseSensitive ? k : k.toLowerCase()))
      .filter((k) => k).map((k) => hay.indexOf(k) >= 0);
    return cond.keywordMode === 'ALL' ? ok.every(Boolean) : ok.some(Boolean);
  }

  // 0 命中时贴面上的话：把「为什么是空的」和「去哪改」直接写在贴子上。
  //   ⚠️ 这段刻意不出现成对的双方括号：它会先过 termDefs（术语胶囊）再进 markdown，
  //      写成 `[[remind:` 那种示范文字有被解析器咬掉的风险，所以只讲「顺序、括号位置要对得上」。
  const EMPTY_NOTES = '**这个条件目前没抓到任何行**\n\n关键词要和行程档里出现的文字一模一样（顺序与括号位置都要对得上）；要抓提醒，请把上方的「标记条件」选成 remind。改条件请开便利贴菜单的「🧩 自定义 VIEW 便利贴设定维护作业」。';

  // ===== 依赖注入 =====
  //   渲染器由宿主（calendar-editor.js）传进来，保持「单一可信来源」：
  //   投影贴的文字必须跟列表行、普通便利贴走同一条管线，否则 <BIG>／[[术语]] 会显示成原文。
  //   没传就退回全局函数（calendar-editor.js 的 function 声明就是全局）；再没有才降级成纯文字。
  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }
  function makeDeps(d) {
    if (d && typeof d.esc === 'function' && typeof d.inline === 'function') return d;   // 已解析过的 deps 直接用
    const e = d && typeof d === 'object' ? d : {};
    const pick = (name, fallback) => {
      if (typeof e[name] === 'function') return e[name];
      if (typeof global[name] === 'function') return global[name];
      return fallback;
    };
    return {
      esc: pick('tlEscapeHtml', escapeHtml),
      inline: pick('tlRenderInlineMarkdown', (s) => String(s == null ? '' : s)),
      noteMarkers: pick('tlRenderNoteMarkers', (s) => String(s == null ? '' : s)),
      termDefs: pick('tlRenderTermDefs', (s) => String(s == null ? '' : s)),
      nameRefs: pick('tlRenderNameRefs', (s) => String(s == null ? '' : s)),
      markdown: pick('renderMarkdown', (s) => String(s == null ? '' : s)),
      shortDate: pick('tlMdShort', (s) => String(s == null ? '' : s))
    };
  }

  // ===== 收集：一段条件 ＋ 全部行程 → 分组（结构与 🔔 的 tlViewStickyGroups 逐字相同）=====
  //   回传 [{ ev, hits }]，hits＝[{ raw, line, uid, text, task, type }]＋分隔用空行 { raw:'', sep:true }。
  //   line＝来源行程备注里的 0-based 行号；text＝checkbox 内文（便利贴窗右键「找出相同」要比对的字）。
  //   收哪些行：围栏程式码块内的标记是范例→不收；其余按 rowTypes／关键词／标记过滤。
  //   ⚠️ 「列表项」后面直接接「非列表行」＝CommonMark 的 lazy continuation，会被并到上一条里面，
  //      所以中间要补一个空行（收集来的行原本未必相邻，源档的空行不会一起带过来）。
  //   cond＝一个段落（segment）：{ keywords, keywordMode, marker, caseSensitive, rowTypes }。
  // 🆕 事件是否「已完成」：
  //   ① 优先认事件级的「已完成」勾选框（编辑器里「已完成」写入的 ev.done，与标题旁「· 已完成」同为一条数据）；
  //   ② 兜底：事件备注里的 checkbox 子项（与 TASK_RE 同口径，仅认 `- [ ]`／`- [x]`）至少有一项、且全部已打勾（[x]）。
  //   没有任何 checkbox 子项、且事件级未勾选「已完成」的事件 → 不算已完成（照常显示，不受 includeDoneEvents 影响）。
  function eventIsCompleted(ev) {
    if (!ev) return false;
    // ① 事件级「已完成」勾选框（编辑器「已完成」写入的 ev.done）—— 这是最直接的信号
    if (ev.done === true) return true;
    // ② 兜底：备注里 checkbox 子项全部已打勾
    const notes = String(ev.notes || '');
    let any = false, allDone = true;
    notes.replace(/\r\n/g, '\n').split('\n').forEach((line) => {
      const t = line.trim();
      if (!t) return;
      const m = t.match(TASK_RE);
      if (m) { any = true; if (m[1] !== 'x' && m[1] !== 'X') allDone = false; }
    });
    return any && allDone;
  }
  // 🆕 事件备注里是否含有「未完成的 checkbox」（− [ ]）：用于「事件已勾『已完成』却还留尾巴」的边界——
  //   用户要求这类事件的未完 checkbox 也要被抓出来（见 collectGroups 的 ev+undone 闸门：hideNoHitEvents 开启时对「已勾完成却留尾巴」的事件放行）。
  function eventHasUncompletedCheckbox(ev) {
    if (!ev) return false;
    return /\n?[ \t]*-\s+\[\s\]\s?/.test('\n' + String(ev.notes || ''));
  }
  // 🆕 今天的日期（本地，YYYY-MM-DD）：相对日期条件用
  function todayStr() {
    const t = new Date();
    const y = t.getFullYear();
    const m = String(t.getMonth() + 1).padStart(2, '0');
    const d = String(t.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }
  // 🆕 两个 YYYY-MM-DD 相差的整数天（按 UTC 计算，避开日光节约时间造成的 ±1 小时误差）；a→b 为正表示 b 较晚
  function daysBetween(a, b) {
    const da = Date.parse(a + 'T00:00:00Z');
    const db = Date.parse(b + 'T00:00:00Z');
    if (!isFinite(da) || !isFinite(db)) return NaN;
    return Math.floor((db - da) / 86400000);
  }
  // 🆕 在 YYYY-MM-DD 上加／减 N 天（UTC 计算，避开日光节约误差），回传 YYYY-MM-DD
  function addDays(dateStr, n) {
    const t = Date.parse(dateStr + 'T00:00:00Z');
    if (!isFinite(t)) return '';
    const d = new Date(t + n * 86400000);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }
  // 🆕 日期条件匹配：小事件须是 checkbox（按 doneState 限定 未完成／已完成），且行内含 [[field:YYYY-MM-DD]]；
  //   固定模式＝该日期 比较 设定日；相对模式（kind:'age'）＝该日期 到今天 经过的天数 比较 N 天。
  //   🆕 2026-11-08：cr/cp 新写入格式为 [[cr:YYYY-MM-DD HH:mm]]，故日期后面允许可选的本机 HH:mm；
  //      capture 仍只取「日历日」，日期条件一律按日比较（时间只用于 VIEW 排序，见便利贴窗 viewSortKey）。
  function dateCondMatch(type, line, dc) {
    if (dc.doneState === 'undone' && type !== 'todo') return false;
    if (dc.doneState === 'done' && type !== 'done') return false;
    if (dc.doneState === 'any' && type !== 'todo' && type !== 'done') return false;
    const m = line.match(new RegExp('\\[\\[' + dc.field + ':(\\d{4}-\\d{2}-\\d{2})(?:[ T]\\d{2}:\\d{2})?\\]\\]', 'i'));
    if (!m) return false;
    const d = m[1];
    if (dc.kind === 'age') {
      // 🆕 用户直觉口径（2026-11-01 调整）：> ＝「距离今天 N 天后」（field 在 今天+N 之后，未来侧）；
      //    < ＝「距离今天 N 天前」（field 在 今天−N 之前，过去侧，如建档已满 N 天）；= ＝「距今天正好 N 天」（前后皆可）。
      //    以「今天 ± N 天」为比较基准，operator 方向不再与直觉相反（旧版用「该日期已存放几天」再比，导致 > 反而抓到更旧的）。
      const today = todayStr();
      if (dc.op === '=') return Math.abs(daysBetween(d, today)) === dc.days;   // 正好距离今天 N 天
      const target = addDays(today, dc.op === '>' ? dc.days : -dc.days);        // 后：今天+N；前：今天−N
      if (!target) return false;
      const cmp = d < target ? -1 : (d > target ? 1 : 0);
      if (dc.op === '>') return cmp > 0;   // 距离今天 N 天后（未来侧）
      if (dc.op === '<') return cmp < 0;   // 距离今天 N 天前（过去侧）
      return false;
    }
    const cmp = d < dc.value ? -1 : (d > dc.value ? 1 : 0);
    if (dc.op === '>') return cmp > 0;
    if (dc.op === '<') return cmp < 0;
    return cmp === 0;
  }
  // 🆕 事件日期条件（dateCond.field === 'ev'）：比对「事件本身的日历日」ev.date，而非行内 [[cr/dl/cp:…]] 标记。
  //    只在「事件级」判定整张事件是否收（在 collectGroups 的事件循环外调用）；固定模式比 value，距今天数模式比 今天±N。
  //    ⚠️ 跨天行程（endDate 存在且 ≠ date）：事件日期是一个「区间 [lo, hi]」而非单日——与日历「某天 occurring」同口径，
  //       今天／指定日 落在 [lo, hi] 内即算该日有此行程。这是修复核心：旧版只比起始日 ev.date，导致「10/31–11/1」的行程
  //       在 11/1（今天）因 起始日距今天 1 天 ≠ 0 而被「正好 0 天（今天）」条件漏掉。
  //    复用 todayStr/addDays/daysBetween；operator 语义与 dateCondMatch 一致（> 后／< 前／= 正好），边界含当日。
  function eventDateMatch(ev, dc) {
    const today = todayStr();
    const d0 = (ev && typeof ev.date === 'string') ? ev.date : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d0)) return false;
    // 跨天行程 → 区间 [lo, hi]（ISO 串可直接按字典序比较）；否则单日 lo=hi=date。
    //   ⚠️ endDate 必须是合法日期串才视为跨天——单日事件 endDate 多为空串 ''，若误当成区间下界会把 lo 变成 ''，
    //      使「today >= lo」恒真而把未来单日事件也漏进「今天」匹配（2026-11-01 测试发现）。
    const d1 = (ev && typeof ev.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ev.endDate) && ev.endDate !== d0) ? ev.endDate : d0;
    let lo = d0 <= d1 ? d0 : d1, hi = d0 <= d1 ? d1 : d0;
    // 🆕 显示方式（spanDisplay）＝锚定「行程实际被渲染的那一天」，与日历 tlEventOccurrences / tlEventDisplayDate 完全同口径，
    //   否则「显示在今天」的行程在 VIEW 便利贴里会被漏掉（2026-11-02 用户回报：日历能显示、VIEW 抓不到）。
    //   • 'today'（显示在今天）：无视真实 date/endDate，整张只锚定今天 → 「正好今天(days:0)」命中、其余日期不命中；
    //     固定日期查询 value===today 也命中（它确实「显式出现在今天」），value===真实日期则不命中（它今天不渲染）。
    //   • 'first'/'last'（首末天）：仅多天行程的 首天／末天 被渲染（tlFilterSpanDisplay），区间收缩为 [lo,lo]／[hi,hi]；单天等同 daily。
    //   • 其余（'daily' 或空）→ 维持原区间 [lo, hi]（跨天行程整段可命中，见 2026-11-01 修复）。
    const span = (ev && typeof ev.spanDisplay === 'string') ? ev.spanDisplay : 'daily';
    if (span === 'today') { lo = hi = today; }
    else if (span === 'first') { hi = lo; }
    else if (span === 'last') { lo = hi; }
    if (dc.kind === 'age') {
      if (dc.op === '=') {
        // 正好 N 天：N=0 → 今天落在行程区间内（含跨天，与日历「今天」一致）；N>0 → 行程发生的某天正好是「今天±N」（前后皆可）
        if (dc.days === 0) return today >= lo && today <= hi;
        const fwd = addDays(today, dc.days), bwd = addDays(today, -dc.days);
        return (fwd >= lo && fwd <= hi) || (bwd >= lo && bwd <= hi);
      }
      const target = addDays(today, dc.op === '>' ? dc.days : -dc.days);   // 后：今天+N；前：今天−N
      if (!target) return false;
      // > 后（未来侧）：行程起始在 target 当天或之后（N=1 即「明天」起，与维护窗说明一致）；
      // < 前（过去侧）：行程结束在 target 当天或之前（整段已过去）。
      if (dc.op === '>') return lo >= target;
      return hi <= target;
    }
    // 固定日期：该日期落在行程区间内即命中（与日历「某天 occurring」同口径）；op 仍区分 晚于／早于／等于（边界含当日）
    const v = dc.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    if (dc.op === '=') return v >= lo && v <= hi;   // 指定日在区间内（含跨天）
    if (dc.op === '>') return lo >= v;               // 晚于：行程起始在 value 当天或之后
    return hi <= v;                                   // 早于：行程结束在 value 当天或之前
  }
  function collectGroups(events, cond, deps, includeTitle) {
    const D = makeDeps(deps);
    const searchTitle = includeTitle !== false;   // 默认纳入标题搜索；🔔 内置贴传 false 保持只搜正文
    const groups = [];
    if (!segmentHasCondition(cond)) return groups;
    (Array.isArray(events) ? events : []).forEach((ev) => {
      if (!ev) return;
      // 🆕 事件级标签过滤：事件须带指定标签（tags 任一／全部）才纳入本段搜索；与下方行级条件为「且」
      if (cond.tags && cond.tags.length) {
        const evTagNames = (ev.tags || []).map((t) => (t && typeof t === 'object' ? (t.name || '') : (t || '')));
        const tagHit = cond.tagMode === 'ALL'
          ? cond.tags.every((tg) => evTagNames.indexOf(tg) >= 0)
          : cond.tags.some((tg) => evTagNames.indexOf(tg) >= 0);
        if (!tagHit) return;
      }
      // 🆕 事件日期条件（dateCond.field==='ev'）：事件级闸口，整张事件按其日历日 ev.date 过滤；命中才继续收内容。
      //    与「行内标记」日期条件（cr/dl/cp）不同——ev 比的是事件本身的日期，用于「某天（或今天）的日程汇总」。
      if (cond.dateCond && cond.dateCond.field === 'ev' && !eventDateMatch(ev, cond.dateCond)) return;
      // 🆕 事件状态（dateCond.doneState）在 field:'ev' 时作用于「整张事件」，而非逐行 checkbox：
      //   'undone' → 排除已完成的事件（ev.done 为真，或备注里 checkbox 子项全部已打勾）；'done' → 只收已完成的；'any'（默认）→ 不限制。
      //   否则「所有未完成的项目」这类规则会把「小事件全打勾 ＋ 事件本身已勾」的已完成行程也列进来——
      //   因为明细模式只要有「任意一行」（如备注里的段落文字）命中就收整张事件，导致已完成行程照样出现（2026-11-02 用户回报）。
      //   🆕 hideNoHitEvents（单开关「只列含未完 checkbox 的事件」，ev+undone）：事件虽已勾「已完成」，但备注里仍有未完 checkbox 时，不整张排除——
      //     把那张事件的未完 checkbox 也抓出来（用户 2026-11-03 明确要求「已勾完成却留尾巴的 checkbox 也要」）。
      //     判断「真正全完」＝ eventIsCompleted 且 不含未完 checkbox；只要还有未完 checkbox，就保留该事件。
      if (cond.dateCond && cond.dateCond.field === 'ev' && cond.dateCond.doneState && cond.dateCond.doneState !== 'any') {
        const completed = eventIsCompleted(ev);
        if (cond.dateCond.doneState === 'undone') {
          const keep = cond.hideNoHitEvents && eventHasUncompletedCheckbox(ev);
          if (completed && !keep) return;   // 真正全完才排除；留尾巴则保留
        } else if (cond.dateCond.doneState === 'done' && !completed) {
          return;    // 只收已完成
        }
      }
      // 🆕 自动「只显示事件标题」：带标签条件的段落，事件级命中即收整张行程、不展开其下的小事件
      //    （checkbox 子项）——用户 2026-10-31 明确要求：标签搜索只列事件标题，不要把小事件也列出。
      //    亦兼容旧手动开关 detail:false（残留则同样走此分支）。行级条件（标记／行型态）在此无意义→忽略；
      //    若段落另设了关键词，则只比对事件标题（标题命中才收这张行程）。
      // 🆕 日期条件只在明细（行）模式有意义 → 有 dateCond 时强制走明细分支（即便也设了标签／只显示标题）
      const titleOnly = cond.dateCond && cond.dateCond.field ? false : ((cond.tags && cond.tags.length > 0) || cond.detail === false);
      if (titleOnly) {
        // 🆕 关闭「包含已完成事件」时，跳过「已完成」事件的标题（事件级「已完成」勾选框已勾，
        //    或其备注里 checkbox 子项全部已打勾）。仅影响标题模式的事件级收录；明细模式由行型态的
        //    已完成 checkbox 控制，与此无关。
        if (cond.includeDoneEvents === false && eventIsCompleted(ev)) return;
        let ok = true;
        if (cond.keywords && cond.keywords.length) {
          const titleRaw = String(ev.title == null ? '' : ev.title);
          ok = searchTitle && titleRaw.trim() ? lineHitsRule(titleRaw, titleRaw.trim(), cond) : false;
        }
        if (ok) groups.push({ ev, hits: [] });
        return;
      }
      const hits = [];
      let inFence = false;
      // 🆕 块级 {gpX}…{/gpX}：先扫 fenceInfo，再按 range 整块保留
      const noteLines = String(ev.notes || '').replace(/\r\n/g, '\n').split('\n');
      const fenceInfo = gpFenceScan(noteLines);
      const fenceMarkers = new Set(fenceInfo.markers);
      const fenceBlockAt = new Map();
      const rangeAttrs = new Map();   // rangeIndex → visual attrs
      fenceInfo.ranges.forEach((r, n) => {
        const blockId = '\u0000blk' + n;
        for (let k = r.start + 1; k < r.end; k++) fenceBlockAt.set(k, blockId);
        // 🆕 从 open 行提取 fg/bg attrs
        const openLine = noteLines[r.start] || '';
        const a = extractGpAttrsLocal(openLine);
        rangeAttrs.set(n, { fg: a && a.fg ? a.fg : '', bg: a && a.bg ? a.bg : '', anim: a && a.anim ? a.anim : '', alert: !!(a && a.alert), termName: a && a.termName ? a.termName : '', name: a && a.name ? a.name : '', railStyle: a && a.railStyle ? a.railStyle : '', railA: a && a.railA ? a.railA : '', railB: a && a.railB ? a.railB : '' });
      });
      // 🆕 预扫每个 gp fence range：区间内**至少一行命中过滤条件** → 整块保留
      //    （不是只保留命中行！否则排序会把同一块内的命中行和未命中行打散到不同位置。）
      const gpWholeBlocks = new Set();  // rangeIndex → 整块保留
      fenceInfo.ranges.forEach((r, n) => {
        for (let k = r.start + 1; k < r.end; k++) {
          if (isLineHit(noteLines[k])) { gpWholeBlocks.add(n); break; }
        }
      });
      function isLineHit(line) {
        const t = String(line == null ? '' : line).trim();
        if (!t) return false;
        const type = rowTypeOf(line, t);
        if (cond.dateCond && cond.dateCond.field && cond.dateCond.field !== 'ev') {
          if (!dateCondMatch(type, line, cond.dateCond)) return false;
        } else if (cond.dateCond && cond.dateCond.field === 'ev' && (type === 'todo' || type === 'done')) {
          const ds = cond.dateCond.doneState;
          if (ds === 'undone' && type !== 'todo') return false;
          if (ds === 'done' && type !== 'done') return false;
        } else {
          if (!cond.rowTypes[type]) return false;
        }
        return lineHitsRule(line, t, cond);
      }
      // 🆕 标题也纳入搜索范围：标题命中关键词／标记（不受 rowType 限制）时，这张行程也算命中，
      //    这样「便利贴标题」含关键词／标记的行程也会被收进这张 VIEW 投影贴。
      const titleRaw = String(ev.title == null ? '' : ev.title);
      const titleTrim = titleRaw.trim();
      const titleHit = (searchTitle && titleTrim && !(cond.dateCond && cond.dateCond.field && cond.dateCond.field !== 'ev')) ? lineHitsRule(titleRaw, titleTrim, cond) : false;
      // 🆕 先收 gp fence 整块（按 range 顺序），再收非 gp 的命中行
      fenceInfo.ranges.forEach((r, n) => {
        if (!gpWholeBlocks.has(n)) return;
        const blockId = '\u0000blk' + n;
        const blockAttrs = rangeAttrs.get(n) || {};
        for (let k = r.start + 1; k < r.end; k++) {
          const line = noteLines[k];
          const t = line.trim();
          if (!t) continue;
          if (!isLineHit(line) && !gpWholeBlocks.has(n)) continue;  // 整块模式下所有非空行都进
          const type = rowTypeOf(line, t);
          const m = (type === 'todo' || type === 'done') ? t.match(TASK_RE) : null;
          if (hits.length && !LIST_ITEM_RE.test(t) && LIST_ITEM_RE.test(hits[hits.length - 1].raw)) {
            hits.push({ raw: '', sep: true, blockGp: blockId, wholeGp: true });
          }
          hits.push({ raw: t, line: k, uid: ev.uid || '', text: m ? (m[2] || '').trim() : '',
            task: !!m, type: type, blockGp: blockId, wholeGp: true,
            gpFg: blockAttrs.fg, gpBg: blockAttrs.bg, gpAnim: blockAttrs.anim, gpAlert: blockAttrs.alert, gpTermName: blockAttrs.termName, gpName: blockAttrs.name, gpRailStyle: blockAttrs.railStyle, gpRailA: blockAttrs.railA, gpRailB: blockAttrs.railB, gpFolded: blockAttrs.folded });
        }
      });
      // 🆕 再收非 gp fence 的命中行（排除 gp 区间内容，避免重复）
      noteLines.forEach((line, i) => {
        if (FENCE_RE.test(line)) { inFence = !inFence; return; }
        if (inFence) return;
        if (fenceMarkers.has(i)) return;    // gp 标记行跳过
        if (fenceBlockAt.has(i)) return;    // gp 区间内已由整块模式收了
        const t = line.trim();
        if (!t) return;
        if (!isLineHit(line)) return;
        const type = rowTypeOf(line, t);
        const m = (type === 'todo' || type === 'done') ? t.match(TASK_RE) : null;
        if (hits.length && !LIST_ITEM_RE.test(t) && LIST_ITEM_RE.test(hits[hits.length - 1].raw)) {
          hits.push({ raw: '', sep: true });
        }
        hits.push({ raw: t, line: i, uid: ev.uid || '', text: m ? (m[2] || '').trim() : '',
          task: !!m, type: type, blockGp: null });
      });
      // 正文有命中行 → 照常收；正文无命中但标题命中 → 仍收这张行程（其分组标题即来源标题，
      //   可经 groupHeadHtml 的切换徽标一键跳回来源）。不再压入独立的「标题命中」单元，
      //   避免与分组标题的切换徽标重复显示（2026-10-30 用户要求）。
      // 🆕 hideNoHitEvents：只列「含未完 checkbox（todo 行）」的事件，隐藏无子项的纯标题事件（如生日/纯日程）——
      //   用户 2026-11-03 明确不要这些没有任务的事件出现在「所有未完成的项目」。开启时无视 titleHit。
      //   ⚠️ 不能用 hits.length>0：normalizeSegment 会把 rowTypes 展开成「para/list/quote/heading 默认 true」，
      //      纯标题事件若带任意段落备注，其段落会被收进 hits → 误判「有命中」。本意是「含未完 checkbox」，
      //      故只看是否真有 type==='todo'（未打勾的 checkbox）行。
      const include = cond.hideNoHitEvents ? hits.some((h) => h.type === 'todo') : (hits.length || titleHit);
      if (include) groups.push({ ev, hits });
    });
    return groups;
  }

  // ===== 分组标题＝来源行程的标题＋（日期）＋（📎 来源文件名，仅 INCLUDE 事件显示）=====
  //   标题本身带 `#`／`<BIG>`／[[术语]] 时照其语义渲染（不要再包 ** 变成字面符号）；
  //   纯文字标题才补 **粗体**，维持「分组」的可辨识度。
  //   🆕 INCLUDE 外部文件的事件（ev.src 非空）尾巴加 `· 📎 文件名`，主档事件不显示（默认来源）。
  function groupHeadMd(ev, deps) {
    const D = makeDeps(deps);
    const title = String((ev && ev.title) || '(无标题)').replace(/\s+/g, ' ').trim();
    const evDate = (ev && ev.date) ? ev.date : '';
    const evEnd = (ev && ev.endDate && ev.endDate !== evDate) ? ev.endDate : '';
    const date = evDate ? '（' + D.shortDate(evDate) + (evEnd ? ' – ' + D.shortDate(evEnd) : '') + '）' : '';
    const src = (ev && ev.src) ? ' · 📎 ' + D.esc(String(ev.src).trim()) : '';
    const head = HEADING_RE.test(title) ? title + date : '**' + title + '**' + date;
    return head + src;
  }
  function groupsToMd(groups, deps) {
    if (!groups || !groups.length) return '';
    return groups.map((g) => groupHeadMd(g.ev, deps) + (g.hits && g.hits.length ? '\n' + g.hits.map((h) => h.raw).join('\n') : '')).join('\n\n');
  }

  // 从一行／一整块原文里抽取 [[cr:YYYY-MM-DD]] 建立日期标记（没有则返回 ''）。
  //   排序用：行事件按自身 cr 日期排，没有 cr 的回退到来源行程的日期（在调用处拼）。
  function extractCrDate(raw) {
    const m = String(raw || '').match(/\[\[cr:(\d{4}-\d{2}-\d{2})(?: \d{2}:\d{2})?\]\]/);
    return m ? m[1] : '';
  }
  // 🆕 逐行套用「建立日／截止／完成」显示转换（跳过代码围栏），与母本
  //   calendar-editor.js::tlRenderNoteMarkersLines 完全同口径。
  //   deps 只提供单行的 tlRenderNoteMarkers，故在此自己逐行包一层，不要求主窗多传一个 dep。
  //   ⚠️ 非 checkbox 单元原本只走 D.markdown(D.termDefs(chunk))，漏了这一层 →
  //      [[cr:…]] 会以原文显示（普通便利贴走母本已正确），VIEW 投影贴因而与正式贴不一致。
  function noteMarkersLines(text, D) {
    let inFence = false;
    return String(text == null ? '' : text).split('\n').map((line) => {
      if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return line; }
      if (inFence) return line;
      // 🆕 块级标记行整行剥成空行（与桌面 tlStripGpMarkers 同口径；hits 已排除，这里是防御）
      if (/^\{[ \t]*\/?[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}]*\}[ \t]*$/i.test(line.trim())) return '';
      // 🆕 {gp} 是结构控制标记，只在渲染副本里剥掉；圆点 data-text / ref.notes 仍保留原文，
      //    供「找出相同的项目」按整块原文比对（与桌面 tlStripGpMarkers 同口径）。
      //    只有真的剥到标记的那行才清尾随空白，避免破坏 Markdown 行尾两空格换行语义。
      const stripped = line.replace(/[ \t]*\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}]*\}(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/gi, '');
      const clean = stripped === line ? line : stripped.replace(/[ \t]+$/, '');
      return D.noteMarkers(clean);
    }).join('\n');
  }
  function separateGpHorizontalRules(text) {
    let inFence = false;
    const lines = [];
    String(text == null ? '' : text).split('\n').forEach((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
        lines.push(line);
        return;
      }
      if (!inFence && /^\s{0,3}-{3,}\s*$/.test(line)) {
        if (lines.length && lines[lines.length - 1].trim()) lines.push('');
        lines.push(line);
        lines.push('');
        return;
      }
      lines.push(line);
    });
    return lines.join('\n');
  }
  // ===== 分组标题（来源行程的标题）渲染成「可点整块＋📍 切换按钮」=====
  //   与标题命中项的「📍 切换回来源」同一机制：点击唤起主程式打开该来源行程表单
  //   （noteFindSameOpenSourceEvent → wake-main-from-note → tlOpenEventForm(uid)）。
  //   整块标题都可点（data-src＝来源行程 uid），让使用者一眼看到「这段内容来自哪张行程」并随手切换；
  //   标题前方放一个 gold 圆形「切换」徽标（class vsr-goto-source，外观仿编辑小圆点）。
  function groupHeadHtml(ev, deps) {
    const D = makeDeps(deps);
    const inner = D.inline(groupHeadMd(ev, D));   // 维持原本的标题（粗体/标题语义）＋日期＋来源档
    const src = (ev && ev.uid) ? ev.uid : '';
    const stitle = D.esc(String((ev && ev.title) || '').replace(/\s+/g, ' ').trim() || '(无标题)');
    // 切换徽标：放在标题「最前面」，外观仿照编辑小圆点（同尺寸圆形），但用 gold 主色与圆点（purple）区分——
    //   purple＝编辑/复制/找出相同；gold＝跳回来源行程。点击经 .vsr-goto-source 委托切换来源。
    //   ⚠️ 整块用 display:flex 横排（而非 block＋inline 徽标）：来源标题若本身是 # 标题会被渲染成 block 元素，
    //      inline 徽标会被挤到单独一行（台雄生日 即此例）；flex 横排可保证徽标与标题永远同一行。
    const dot = '<button type="button" class="vsr-goto-source" data-src="' + D.esc(src) +
      '" title="切换到来源：' + stitle + '"' +
      ' style="display:inline-flex;flex:none;width:13px;height:13px;padding:0;margin:0;align-items:center;justify-content:center;vertical-align:-2px;border:0;border-radius:50%;background:var(--gold,#D4AF37);color:#fff;font-size:9px;line-height:1;cursor:pointer;opacity:.85;-webkit-app-region:no-drag;">↪</button>';
    return '<div class="vsr-group-head" data-src="' + D.esc(src) + '" data-group-date="' + D.esc(String((ev && ev.date) || '')) + '" title="点击切换到来源：' + stitle + '"' +
      ' style="cursor:pointer;display:flex;align-items:center;gap:4px;flex-wrap:nowrap;margin:2px 0 4px;">' + dot + inner + '</div>';
  }

  // ===== 渲染 =====
  //   checkbox 行：结构照抄 🔔 的 tlViewTaskLineHtml（同一套 CSS），差别只在「只读」——
  //   checkbox 不带 onclick／data-uid（不可勾）；小圆点照样显示（右键 复制／找出相同 的入口），
  //   但 data-uid＝这张投影贴自己的 key（便利贴窗据此走只读分支），
  //   data-src／data-stitle／data-text＝来源行程的身份（右键比对要用，不能拿来源当「自己」）。
  function taskLineHtml(h, ev, selfKey, deps) {
    const D = makeDeps(deps);
    const m = h.raw.match(TASK_LINE_RE);
    if (!m) return '';
    const done = m[2] !== ' ';
    const stitle = D.esc(String((ev && ev.title) || '').replace(/\s+/g, ' ').trim() || '(无标题)');
    const dot = '<button type="button" class="ev-md-edit" title="右键：复制／找出相同的项目"' +
      ' data-uid="' + D.esc(selfKey) + '" data-src="' + D.esc(h.uid || '') +
      '" data-stitle="' + stitle + '" data-line="' + h.line + '" data-text="' + D.esc(h.text) + '">\u270e</button>';
    const cr = extractCrDate(h.raw);
    const sd = cr || String((ev && ev.date) || '');
    // 🆕 2026-11-16：行内 {include name="…"} → 就地替换为只读 .gp-include-box（不挂来源 uid，绝不回写）。
    //   先在原文上走既有 inline/marker/nameRefs 管线（token 是 {…} 花括号，不被这些函数改写），
    //   再在渲染后的 HTML 上做就地替换 —— 插入的 box HTML 不再被二次 render 破坏（与桌面 tlGpIncludeBoxHtml 同口径）。
    const renderedText = gpRenderWithIncludes(m[3] || '',
      (t) => D.nameRefs(D.inline(D.noteMarkers(t))), D);
    return '<div class="vsr-sort-unit" data-sort-date="' + D.esc(sd) + '" data-cr-date="' + D.esc(cr) + '">' + m[1] +
      '<span class="ev-md-check' + (done ? ' done' : '') + '">' + dot +
      '<span class="ev-cb">' + (done ? '\u2713' : '') + '</span>' +
      '<span class="ev-md-check-text">' + renderedText + '</span></span></div>';
  }
  // 非 task 行（段落／列表项／引用／标题／含 [[…]] 胶囊的行）：投影贴里同样给编辑小圆点，
  //   但「最小 MD 单元」口径必须与来源便利贴（calendar-editor.js::tlSplitMdBlocks）一致——
  //   连续同类行合并成一个单元、一颗圆点（例如连续两条 - 列表项＝一个 list 块＝一颗圆点），
  //   而不是像之前那样「每行一颗」。否则 VIEW 投影贴会把同一 list 块的 2 条 bullet 显示成 2 颗圆点，
  //   与来源便利贴（1 颗）不一致，让使用者误以为「比来源多了编辑单元」（2026-10-30 使用者回报）。
  //   ⚠️ 圆点保持只读：不开编辑浮层（投影贴无落盘位置）；用 .md-unit 包住以复用来源便利贴的左侧凹槽定位。
  //   ⚠️ 圆点的 data-text 携带「整块原文」（多行用 \n 连接），供「找出相同的项目」比整块而非单行；
  //      见 desktop-note.js noteFindSameComputeMatches 的整块比对分支。
  function viewMergeCategory(h) {
    // 与 tlSplitMdBlocks 同口径：list/para/quote 连续可并；heading/hr/code/table 各自独立（每命中即新单元）
    if (h.type === 'list') return 'list';
    if (h.type === 'para') return 'para';
    if (h.type === 'quote') return 'quote';
    // heading/hr/code/table：用行号保证每命中独立成单元（不会与相邻同类合并）
    return 'solo:' + (h.line != null ? h.line : Math.random());
  }
  // ── group 标记语法（2026-11-06 宽放）：花括号内「开头」是 gp 或 group 即算；大小写不拘、冒号可省略 ──
  //   {gp}＝{GP}＝{GroUP}＝{group} → 无名组；{gp:ABC}＝{gpABC}＝{GROUP:ABC} → 'ABC'；{gp1}＝{gp:1} → '1'。
  //   ⚠️ 位置：标记必须在行尾、或行尾 [[...]] 标记序列之前才算结构标记；行中的 {gp} 是普通文字，原样显示也不分组。
  //   前缀 group 优先于 gp；组名仍区分大小写；正则与桌面主窗／LITE／便利贴窗同口径。
  // ── 🆕 块级（围栏式）小事件群（2026-11-08）：单独一行 {gpX} 开启、单独一行 {/gpX} 结束 ──
  //  与桌面 tlGpFenceOfLine／tlGpFenceScan、LITE calGpFence*、便利贴 noteGpFence* 同口径。
  //  投影贴的 hits 是「过滤后」的行，故必须先从原始 notes 算出区间，再把命中行打成同一个排序单元。
  function gpFenceOfLine(line) {
    const s = String(line == null ? '' : line).trim();
    // 🆕 key 部分用 [^{}|]*（不含 |），attrs 用可选 (?:\|[^{}]*)? 后缀 — 与桌面主窗 / LITE / 便利贴同口径
    let m = s.match(/^\{[ \t]*\/[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}|]*)(?:\|[^{}]*)?\}[ \t]*$/i);
    if (m) return { kind: 'close', key: String(m[1] || '').trim() };
    m = s.match(/^\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}|]*)(?:\|[^{}]*)?\}[ \t]*$/i);
    if (m) return { kind: 'open', key: String(m[1] || '').trim() };
    return null;
  }
  function gpFenceScan(lines) {
    const ranges = [], markers = [];
    let inFence = false, open = null;
    for (let i = 0; i < lines.length; i++) {
      const line = String(lines[i] == null ? '' : lines[i]);
      if (FENCE_RE.test(line)) { inFence = !inFence; continue; }
      if (inFence) continue;
      const f = gpFenceOfLine(line);
      if (!f) continue;
      if (f.kind === 'open') { if (!open) open = { i: i, key: f.key }; continue; }
      if (open && open.key === f.key) {
        ranges.push({ start: open.i, end: i, key: f.key });
        markers.push(open.i, i);
        open = null;
      }
    }
    return { ranges: ranges, markers: markers };
  }
  // 🆕 2026-11-16：{include name="NAME"} 围栏内容插入（VIEW 投影贴只读口径）。
  //   索引：扫 events 全部行程的 gp 围栏 NAME → Map<lowercaseName, Array<rawInnerText>>。
  function gpIncludeIndexFromEvents(events) {
    const map = new Map();
    map.nameChoices = { NAME: [], TERM: [] };
    const seenNames = { NAME: new Set(), TERM: new Set() };
    (Array.isArray(events) ? events : []).forEach((ev) => {
      if (!ev || !ev.notes) return;
      const lines = String(ev.notes).replace(/\r\n/g, '\n').split('\n');
      const scan = gpFenceScan(lines);
      (scan.ranges || []).forEach((r) => {
        const a = extractGpAttrsLocal(lines[r.start] || '');
        const body = lines.slice(r.start + 1, r.end).join('\n');
        const nm = String((a && a.name) || '').trim();
        if (nm) {
          const nkey = nm.toLowerCase();
          if (!seenNames.NAME.has(nkey)) { seenNames.NAME.add(nkey); map.nameChoices.NAME.push(nm); }
          const key = nkey;
          let arr = map.get(key);
          if (!arr) { arr = []; map.set(key, arr); }
          arr.push(body);
        }
        const tm = String((a && a.termName) || '').trim();
        if (tm) {
          const tkey = 'term:' + tm.toLowerCase();
          if (!seenNames.TERM.has(tkey)) { seenNames.TERM.add(tkey); map.nameChoices.TERM.push(tm); }
          let arr = map.get(tkey);
          if (!arr) { arr = []; map.set(tkey, arr); }
          arr.push(body);
        }
      });
    });
    return map;
  }
  const GP_INCLUDE_RE_ANY = /\{include\s[^}]*\}/i;
  const GP_INCLUDE_RE_ONE = /\{include\s[^}]*\}/gi;
  // 🆕 2026-11-30：{locate} 手动定位花刮号指令（与桌面 tl / LITE cal 同口径）。
  const GP_LOCATE_RE_ANY = /\{locate\s+[^}]*\}/i;
  const GP_LOCATE_RE_ONE = /\{locate\s+[^}]*\}/gi;
  function gpLocateParam(s, keys) {
    const src = String(s == null ? '' : s);
    const names = (Array.isArray(keys) ? keys : [keys]).map((k) => String(k || '')).filter(Boolean).join('|');
    if (!names) return '';
    const m = src.match(new RegExp('(?:^|\\s)(?:' + names + ')\\s*=\\s*(?:"([^"\\n]*)"|\'([^\'\\n]*)\'|“([^”\\n]*)”|‘([^’\\n]*)’|([^\\s}]+))', 'i'));
    if (!m) return '';
    for (let i = 1; i < m.length; i += 1) if (m[i] != null) return String(m[i]).trim();
    return '';
  }
  function gpParseLocateToken(token) {
    const s = String(token == null ? '' : token);
    const lineRaw = gpLocateParam(s, ['LINE', 'ROW']);
    const line = /^\d+$/.test(lineRaw) ? +lineRaw : 0;
    // 🆕 2026-12-27：{locate NAME="X"} / {locate TERM="X"} → 与桌面 tl / LITE cal 同口径。
    const nameRaw = gpLocateParam(s, ['NAME']);
    const termRaw = gpLocateParam(s, ['TERM']);
    const kind = nameRaw ? 'NAME' : (termRaw ? 'TERM' : '');
    // 🆕 2026-12-09：STICKY 与 SCHEDULE 通用（两种写法都认，取先出现者）。
    return {
      kind: kind, name: kind === 'NAME' ? nameRaw : termRaw,
      title: gpLocateParam(s, ['STICKY', 'SCHEDULE']), date: gpLocateParam(s, ['DATE']),
      line: line, directive: s
    };
  }
  function gpLocateChipHtml(p, D) {
    const esc = D && typeof D.esc === 'function' ? D.esc : (v) => String(v == null ? '' : v);
    const kindRaw = String(p && p.kind || '').toUpperCase();
    const kind = kindRaw === 'TERM' ? 'TERM' : (kindRaw === 'NAME' ? 'NAME' : '');
    const name = String(p && p.name || '').trim();
    const title = String(p && p.title || '').trim();
    const date = String(p && p.date || '').trim();
    const line = +((p && p.line) || 0);
    const label = kind ? (name || '(未指定名称)')
      : (title || '(未指定名称)') + ' · ' + (date || '(未指定日期)') + ' · 第' + (line || '?') + '行';
    // ★ 2026-12-27：花括号统一复用 .gp-brace-mark，与 {list NAME}/{list TERM} 结果胶囊同款。
    const prefixText = kind === 'TERM' ? '\u{1F4D6} { } ' : (kind === 'NAME' ? '{ } ' : '');
    const braceHtml = kind === 'TERM'
      ? '<span class="gp-brace-mark" title="有围栏详细说明">{ }</span> '
      : (kind === 'NAME' ? '<span class="gp-brace-mark">{ }</span> ' : '');
    const directive = String(p && p.directive || '');
    return '<button type="button" class="gp-locate-go"' +
      (kind ? ' data-gp-locate-kind="' + kind + '"' +
        ' data-gp-locate-name="' + esc(name) + '"' : '') +
      ' data-gp-locate-title="' + esc(title) + '"' +
      ' data-gp-locate-date="' + esc(date) + '"' +
      ' data-gp-locate-line="' + (line || '') + '"' +
      ' data-gp-locate-directive="' + esc(directive) + '"' +
      ' title="' + (kind ? (kind === 'TERM' ? '定位到 TERM 围栏说明：' : '定位到具名围栏：') : '按手动定位逻辑定位：') + esc(prefixText + label) + '">' +
      '\u2316 定位：' + (kind === 'TERM' ? '\u{1F4D6} ' : '') + braceHtml + esc(label) + '</button>';
  }
  // 2026-11-18：名称类恢复兼容读取；写回仍统一输出 NAME="X"。
  function gpQuotedVal(raw) {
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
  // 解析单个 {include …} token：name / TERM / picture 均兼容引号与裸值（旧资料不失效）。
  function gpParseIncludeToken(token) {
      const s = String(token == null ? '' : token);
      // ★ 2027-01-02：改属性感知解析（与宏 overrides 的 attrRe 同口径）——quoted 值整体消费，
      //   值内部不再被二次扫描。修复：gpMacroFrom="macro name=X" 值内的 ` name=X"` 被旧全文扫描
      //   误读成 NAME → 指令误判成围栏 include →「找不到围栏小事件群「X"」」（与 tl/cal 同口径）。
      const attrs = {};
      const attrRe = /([A-Za-z_][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|“([^”]*)”|‘([^’]*)’|([^\s}]+))/g;
      let a;
      while ((a = attrRe.exec(s))) {
        const k = a[1].toLowerCase();
        if (k in attrs) continue;   // 首个出现优先（与旧「第一个匹配」口径一致）
        for (let i = 2; i < a.length; i++) if (a[i] != null) { attrs[k] = String(a[i]).trim(); break; }
        if (!(k in attrs)) attrs[k] = '';
      }
      const nmVal = attrs.name || '';
      const tmVal = attrs.term || '';
      const scVal = attrs.schedule || attrs.sticky || '';
      const dtVal = attrs.date || '';
      const picVal = attrs.picture || '';
      const isTerm = !nmVal && !!tmVal;
      const isSchedule = !nmVal && !tmVal && !!scVal;
      const isPicture = !nmVal && !tmVal && !scVal && !!picVal;
      const name = isTerm ? tmVal : (isSchedule ? scVal : (isPicture ? picVal : nmVal));
      const kind = isTerm ? 'term' : (isSchedule ? 'schedule' : (isPicture ? 'picture' : 'name'));
      const lookupKey = isTerm ? ('term:' + tmVal.toLowerCase())
        : isSchedule ? ('schedule:' + scVal.toLowerCase() + (dtVal ? '\u0000' + dtVal.toLowerCase() : ''))
        : isPicture ? ('picture:' + picVal.toLowerCase()) : nmVal.toLowerCase();
      // folded 三态：未指定=null（沿用主进程 store 旧行为）；true/false＝指令显式指定，渲染端输出 data-gp-fold-default 标记。
      const boolTri = (key) => {
        if (!(key in attrs)) return null;
        const v = String(attrs[key] || '').toLowerCase();
        return v === 'true' || v === 'on' || v === '1' || v === 'yes';
      };
      const truthy = (key) => boolTri(key) === true;
    // ★ 2026-12-31：sort 选择参数（orig|asc|desc；省略/非法值一律归一为 orig）。
    const sortVal = String(attrs.sort || '').toLowerCase();
    const sort = (sortVal === 'asc' || sortVal === 'desc') ? sortVal : 'orig';
    const headWord = ('schedule' in attrs) ? 'SCHEDULE' : (('sticky' in attrs) ? 'STICKY' : '');
    return { name, kind, lookupKey, date: dtVal, headWord: headWord, showLabel: truthy('showlabel'), showDirective: truthy('showdirective'), folded: boolTri('folded'), onlyUndone: truthy('onlyundone'), sort: sort };
  }
  // ★ 2026-12-26：与桌面 tl / LITE cal 同口径（标题清洗、DATE 可选、多条取首条）。
  function gpCleanScheduleTitle(s) {
    return String(s == null ? '' : s).replace(/<\/?[A-Za-z][^>]*>/g, '').replace(/^\s*#{1,6}\s+/, '').trim();
  }
  function gpFindScheduleEventForInclude(title, date, D) {
    const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || {};
    if (typeof S.findScheduleRow !== 'function') return null;
    const hit = S.findScheduleRow(gpCollectScheduleList(D), title, date, gpCleanScheduleTitle);
    if (!hit) return null;
    // ★ 2026-12-31：清单行不含 notes → 按 uid 回查完整事件；VIEW 行自带 notes/html。
    if (hit.isView) return hit;
    const evs = (D && Array.isArray(D.gpEvents)) ? D.gpEvents : [];
    return evs.find((x) => x && String(x.uid || '') === String(hit.uid || '')) || hit;
  }
  // 就地展开：同名全部按原顺序插入到 {include} 语法所在位置（不在段尾追加），递归防环（深度 8），代码围栏内不解析。
  //   renderInsert(raw,name)：可选回调，把展开后的内容预渲染成 HTML（如 .gp-include-box）；无回调则返回纯文本。
  //   递归时把回调一并下传，保证嵌套 include 也套上同样的框。
  // ★ 2026-12-24：与桌面 tl / LITE cal 同口径——整颗保护 {menu ...} token，
  //   {menu} 选项里的 {include} 只能由 menu 展开链求值，⛔不可被外层 include 递归提前吃掉。
  function gpProtectMenuTokensInIncludeExpand(src) {
    const s = String(src == null ? '' : src);
    const tokens = (typeof gpScanMenuTokens === 'function') ? gpScanMenuTokens(s) : [];
    if (!tokens.length) return { text: s, payloads: [] };
    const payloads = [];
    let out = s;
    for (let k = tokens.length - 1; k >= 0; k--) {
      const t = tokens[k];
      const nl = (String(t.token).match(/\n/g) || []).length;
      const tok = '%%GPMENUPROTINC_' + payloads.length + '_ZZ%%' + (nl ? '\n'.repeat(nl) : '');
      payloads.push({ tok: tok, value: t.token });
      out = out.slice(0, t.index) + tok + out.slice(t.end);
    }
    return { text: out, payloads: payloads };
  }
  function gpRestoreMenuTokensInIncludeExpand(html, payloads) {
    let out = String(html);
    for (let i = 0; i < payloads.length; i++) out = out.split(payloads[i].tok).join(payloads[i].value);
    return out;
  }
  function gpExpandIncludesText(text, index, depth, chain, renderInsert, D) {
    const src = String(text == null ? '' : text);
    if (!src) return src;
    const d = depth || 0;
    if (d > 8) return src;
    const seen = chain || new Set();
    const render = typeof renderInsert === 'function' ? renderInsert : null;
    const prot = gpProtectMenuTokensInIncludeExpand(src);
    // ★ 2026-12-24 定案：允许渲染 1～4 层，第 5 层（d>=4）正文里的原始源码指令才转纯文本；
    //   宏定义行任何深度都只作文本，宏展开产出的指令照常展开。
    const protBody = (d >= 4 && typeof gpProtectSourceDirectivesInBody === 'function')
      ? gpProtectSourceDirectivesInBody(prot.text) : { text: prot.text, payloads: [] };
    let inFence = false;
    const out = [];
    protBody.text.split('\n').forEach((line) => {
      if (FENCE_RE.test(line)) { inFence = !inFence; out.push(line); return; }
      if (inFence || !GP_INCLUDE_RE_ANY.test(line)) { out.push(line); return; }
      // ★ 2026-12-23：宏定义行里的 {include …} 只作文本展示（含 include 展开出来的库正文）。
      if (gpIsMacroDefLine(line)) { out.push(line); return; }
      out.push(line.replace(GP_INCLUDE_RE_ONE, function (m) {
        const p = gpParseIncludeToken(m);
        const nm = p.name;
        if (!nm) return m;
        // picture= 不查围栏索引
        if (p.kind === 'picture') return render ? render('', nm, p.showLabel, m, p.showDirective, p.kind, p.folded, false, p.date, p.headWord) : m;
        // SCHEDULE/STICKY= 不查围栏索引：按标题＋可选 DATE 查日程事件，正文取 ev.notes（与日程菜单同口径）。
        if (p.kind === 'schedule') {
          const ev = gpFindScheduleEventForInclude(nm, p.date, D);
          // ★ 2026-12-30：VIEW 投影贴直接透传已渲染的 .vsr-display 页签 HTML。
          const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || {};
          const raw = !ev ? '' : (ev.isView && ev.html && S.stashViewHtml
            ? S.stashViewHtml(ev.html)
            : (String(ev.notes || '') || ('日程「' + nm + '」· ' + (p.date || ev.date || (ev.isView ? 'VIEW' : '')) + '（没有备注内容）')));
          return render ? render(raw, nm, p.showLabel, m, p.showDirective, p.kind, p.folded, !ev, p.date, p.headWord) : m;
        }
        const key = p.lookupKey;
        if (seen.has(key)) return '';
        const contents = index && typeof index.get === 'function' ? index.get(key) : null;
        if (!contents || !contents.length) return render ? render('', nm, p.showLabel, m, p.showDirective, p.kind, p.folded, true, p.date, p.headWord) : m;
        return contents.map((raw) => {
          const sub = gpExpandIncludesText(raw, index, d + 1, new Set(seen).add(key), renderInsert, D);
          return render ? render(sub, nm, p.showLabel, m, p.showDirective, p.kind, p.folded, false, p.date, p.headWord) : sub;
        }).join('');
      }));
    });
    let restored = gpRestoreMenuTokensInIncludeExpand(out.join('\n'), prot.payloads);
    if (protBody.payloads.length) restored = gpRestoreSourceDirectivesInBody(restored, protBody.payloads);
    return restored;
  }
  // 单个名称的内容 → 只读 HTML（走 VIEW 既有管线：gpCheckboxLines → noteMarkersLines → termDefs → nameRefs → markdown）。
  function gpIncludeContentHtml(name, D, chain) {
    const idx = D && D.gpIncludeIndex;
    const key = String(name == null ? '' : name).trim().toLowerCase();
    if (!idx || !key) return '';
    const seen = chain || new Set();
    if (seen.has(key)) return '';
    const contents = idx.get(key);
    if (!contents || !contents.length) return '';
    return contents.map((raw) => {
      const expanded = gpExpandIncludesText(raw, idx, seen.size + 1, new Set(seen).add(key), null, D);
      const marked = noteMarkersLines(gpCheckboxLines(expanded, D), D);
      return D.markdown(D.nameRefs(D.termDefs(marked)));
    }).join('');
  }
  // 🆕 {gpG8}：结果框临时参数控件（只改 DOM/缓存，不写 .md）。
  // 🆕 结果框参数抽屉：每个 .gp-include-box 自带把手/面板；开合与位置只存本会话（sessionStorage，不写文件）。
  const GP_DRAWER_KEY = 'gpParamDrawerState';
  const gpDrawerMem = new Map();
  function gpDrawerStateRead() {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        const raw = window.sessionStorage.getItem(GP_DRAWER_KEY);
        return raw ? (JSON.parse(raw) || {}) : {};
      }
    } catch (_) { /* fail-safe */ }
    const out = {};
    gpDrawerMem.forEach((v, k) => { out[k] = v; });
    return out;
  }
  function gpDrawerStateWrite(state) {
    gpDrawerMem.clear();
    Object.keys(state || {}).forEach((k) => gpDrawerMem.set(k, state[k]));
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem(GP_DRAWER_KEY, JSON.stringify(state || {}));
      }
    } catch (_) { /* 不影响主功能 */ }
  }
  function gpDrawerOrd(box) {
    if (!box || typeof document === 'undefined' || !document.querySelectorAll) return -1;
    return Array.prototype.indexOf.call(document.querySelectorAll('.gp-include-box') || [], box);
  }
  function gpDrawerStateSave(box, patch) {
    const ord = gpDrawerOrd(box);
    if (ord < 0 || !patch) return;
    const all = gpDrawerStateRead();
    const key = String(ord);
    all[key] = Object.assign({}, all[key] || {}, patch);
    gpDrawerStateWrite(all);
  }
  function gpGpDrawerHtml(inner) {
    const _U = ((typeof window !== 'undefined' && window.GpDirectiveSchema) || {}).UNIVERSAL || [];
    const uE = _U[0] || { label: '折叠成 emoji（短代码）', tip: '如 :herb:；留空＝正常显示' };
    const uO = _U[1] || { label: '重启后展开' };
    const uC = _U[2] || { label: 'Caption', tip: '显示在标题旁的说明文字（可留空）' };
    return '<div class="gp-param-drawer">' +
      '<button type="button" class="gp-param-drawer-handle" title="属性调整" aria-label="属性调整"><span class="gp-drawer-badge" aria-hidden="true">\u2699</span></button>' +
      '<div class="gp-param-drawer-panel">' +
        '<div class="gp-param-drawer-head"><span>属性调整</span>' +
          '<button type="button" class="gp-param-drawer-reset" title="从原文指令初始化（丢弃临时调整，立即按文本最新指令执行）">\u21BB 原文初始化</button>' +
          '<button type="button" class="gp-param-drawer-confirm" title="应用当前临时设定，不写回原文">\u2713 确认</button>' +
          '<button type="button" class="gp-param-drawer-save" title="把当前设定写回文本中的指令并存档">\u2193 保存设定</button>' +
          '<button type="button" class="gp-param-drawer-close" title="收起">\u00D7</button></div>' +
        '<div class="gp-drawer-source-wrap" data-gp-drawer-box="src" data-gp-drawer-width="note">' +
          '<div class="gp-drawer-bar"><span class="gp-drawer-source-label">文本中的指令</span>' +
          '<button type="button" class="gp-drawer-width-btn" data-gp-drawer-width-btn="src" title="点击切换本框显示宽度（原框同宽→0.4×→0.6×→1×→1.5×）">\u2194 原框同宽</button></div>' +
          '<div class="gp-drawer-scroll"><code class="gp-drawer-source-directive"></code></div>' +
        '</div>' +
        '<div class="gp-drawer-directive-wrap" data-gp-drawer-box="out" data-gp-drawer-width="note">' +
          '<div class="gp-drawer-bar"><span class="gp-drawer-directive-label">当前指令</span>' +
          '<button type="button" class="gp-drawer-width-btn" data-gp-drawer-width-btn="out" title="点击切换本框显示宽度（原框同宽→0.4×→0.6×→1×→1.5×）">\u2194 原框同宽</button></div>' +
          '<div class="gp-drawer-scroll"><code class="gp-drawer-directive"></code></div>' +
        '</div>' +
        '<div class="gp-emoji-fold-row"><label>' + uE.label +
          '<input type="text" data-gp-temp-param="emoji" placeholder="' + uE.tip + '" spellcheck="false" autocomplete="off">' +
          '<button type="button" class="gp-emoji-pick" data-gp-emoji-pick title="挑选 emoji">选 emoji</button></label>' +
          '<label class="gp-emoji-open-label"><input type="checkbox" data-gp-temp-param="emojiOpen"> ' + uO.label + '</label></div>' +
        '<div class="gp-caption-row"><label>' + uC.label + '<input type="text" data-gp-temp-param="caption" placeholder="' + uC.tip + '" spellcheck="false" autocomplete="off"></label></div>' +
        '<div class="gp-param-drawer-body">' + inner + '</div>' +
      '</div></div>';
  }
  function gpGpDrawerQuote(v) {
    const s = String(v == null ? '' : v);
    if (s.indexOf('"') >= 0 && s.indexOf("'") < 0) return "'" + s + "'";
    if (s.indexOf('"') >= 0 && s.indexOf("'") >= 0) return '\u201C' + s + '\u201D';
    return '"' + s + '"';
  }
  function gpGpDrawerCtrl(box, key) {
    return box && box.querySelector ? box.querySelector('[data-gp-temp-param="' + key + '"]') : null;
  }
  // ★ 2026-12-11：{menu} 结果里会嵌内层指令的抽屉控件；只读外层抽屉，
  //   ⛔不可拿内层指令的同名 showDirective/folded 当外层参数。
  function gpGpDrawerOwnCtrl(box, key) {
    if (!box || !box.querySelector) return null;
    const drawer = box.querySelector('.gp-param-drawer');
    const scope = drawer || box;
    return scope.querySelector ? scope.querySelector('[data-gp-temp-param="' + key + '"]') : null;
  }
  // ★ 2026-12-11：所有花刮号指令通用的「折叠成一个图标」参数（只读最外层，避免 menu 内层串参）。
  function gpEmojiRead(directive) {
    const s = String(directive == null ? '' : directive);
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
      const raw = String(v == null ? '' : v).trim();
      return (typeof GpEmojiShort !== 'undefined' && GpEmojiShort.shortOf)
        ? GpEmojiShort.shortOf(raw) : raw.replace(/^:+|:+$/g, '');
    }
    return '';
  }
  function gpEmojiOpenRead(directive) {
    const s = String(directive == null ? '' : directive);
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
  function gpEmojiStrip(directive) {
    const s = String(directive == null ? '' : directive);
    let depth = 0, quote = '';
    const ranges = [];
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quote) { if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'" || ch === '“' || ch === '‘') {
        quote = (ch === '“') ? '”' : (ch === '‘') ? '’' : ch; continue;
      }
      if (ch === '{') { depth++; continue; }
      if (ch === '}') { depth = Math.max(0, depth - 1); continue; }
      if (depth !== 1) continue;
      const m = s.slice(i).match(/^emoji(?:Open)?\s*=\s*(?:"([^"]*)"|'([^']*)'|“([^”]*)”|‘([^’]*)’|([^\s}]+))/i);
      if (m) { ranges.push([i, i + m[0].length]); i += m[0].length - 1; }
    }
    if (!ranges.length) return s;
    let out = s;
    for (let j = ranges.length - 1; j >= 0; j--) {
      out = out.slice(0, ranges[j][0]) + ' ' + out.slice(ranges[j][1]);
    }
    return out.replace(/[ \t]{2,}/g, ' ').trim();
  }
  function gpEmojiAppend(directive, icon, open) {
    const clean = gpEmojiStrip(directive);
    const raw = String(icon == null ? '' : icon).trim();
    if (!raw) return clean;
    const short = (typeof GpEmojiShort !== 'undefined' && GpEmojiShort.shortOf)
      ? GpEmojiShort.shortOf(raw) : raw.replace(/^:+|:+$/g, '');
    if (!short) return clean;
    return clean.replace(/\}\s*$/, ' emoji=' + short + (open ? ' emojiOpen=true' : '') + ' }');
  }
  // 🆕 2026-12-11：emoji 展开态只存内存，翻页重绘回填、重启清空（同 enum 选择记忆语义）。
  const gpEmojiFoldMemory = new Map();
  function gpEmojiFoldKey(box) {
    if (!box || !box.querySelector) return '';
    const dirEl = box.querySelector('.gp-include-directive');
    const dir = gpGpDirectiveNorm(dirEl ? dirEl.textContent : '');
    if (!dir) return '';
    const card = box.closest ? (box.closest('[data-uid]') || box.closest('.ev-item')) : null;
    const uid = (card && card.getAttribute && card.getAttribute('data-uid')) || '';
    const root = card || (box.ownerDocument || document);
    const boxes = root.querySelectorAll ? root.querySelectorAll('.gp-include-box') : [];
    let ordinal = 0;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i] === box) break;
      const d = boxes[i].querySelector ? boxes[i].querySelector('.gp-include-directive') : null;
      if (d && gpGpDirectiveNorm(d.textContent) === dir) ordinal++;
    }
    return uid + '\u0000' + dir + '\u0000' + ordinal;
  }
  function gpEmojiFoldRemember(box, expanded) {
    const key = gpEmojiFoldKey(box);
    if (!key) return;
    gpEmojiFoldMemory.set(key, expanded ? 1 : 0);
  }
  function gpEmojiApplyFold(root) {
    const scope = root && root.querySelectorAll ? root : (typeof document !== 'undefined' ? document : null);
    if (!scope || !scope.querySelectorAll) return;
    const boxes = [];
    if (scope.classList && scope.classList.contains('gp-include-box')) boxes.push(scope);
    Array.prototype.forEach.call(scope.querySelectorAll('.gp-include-box') || [], (b) => boxes.push(b));
    Array.prototype.forEach.call(boxes, (box) => {
      // ★ 2026-12-24：残缺框（开标签断裂导致无抽屉/无原文指令）不得参与 emoji 折叠按钮注入，
      //   否则 tl/gp 双引擎 document Observer 会互相插入/移除按钮陷入死循环（主窗当机）。
      if (!box.querySelector('.gp-param-drawer') && !box.querySelector('.gp-include-directive')) return;
      const dirEl = box.querySelector ? box.querySelector('.gp-include-directive') : null;
      const text = dirEl ? String(dirEl.textContent || '')
        : String(box.getAttribute && box.getAttribute('data-gp-menu-key') || '');
      const ctrl = gpGpDrawerOwnCtrl(box, 'emoji');
      // ★ 用户在抽屉里改过 emoji 栏时以临时值为准（含清空）；否则仍以原文为准。
      const touched = !!(ctrl && ctrl.getAttribute && ctrl.getAttribute('data-gp-emoji-touched') === '1');
      const openCtrl = gpGpDrawerOwnCtrl(box, 'emojiOpen');
      const openTouched = !!(openCtrl && openCtrl.getAttribute && openCtrl.getAttribute('data-gp-emoji-open-touched') === '1');
      const savedOpen = gpEmojiOpenRead(text);
      if (openCtrl && !openTouched && !!openCtrl.checked !== savedOpen) openCtrl.checked = savedOpen;
      let short = gpEmojiRead(text);
      if (touched) {
        const raw = String(ctrl.value == null ? '' : ctrl.value).trim();
        short = raw ? ((typeof GpEmojiShort !== 'undefined' && GpEmojiShort.shortOf)
          ? GpEmojiShort.shortOf(raw) : raw.replace(/^:+|:+$/g, '')) : '';
      }
      const glyph = (typeof GpEmojiShort !== 'undefined' && GpEmojiShort.glyphOf)
        ? GpEmojiShort.glyphOf(short) : short;
      let btn = box.querySelector ? box.querySelector('.gp-emoji-fold-toggle') : null;
      if (short) {
        if (box.getAttribute('data-gp-emoji') !== short) box.setAttribute('data-gp-emoji', short);
        if (!box.classList.contains('gp-emoji-fold-box')) box.classList.add('gp-emoji-fold-box');
        if (!btn) {
          btn = (box.ownerDocument || document).createElement('button');
          btn.type = 'button';
          btn.className = 'gp-emoji-fold-toggle';
        btn.setAttribute('aria-label', '展开或折叠指令内容');
        const legend = box.querySelector ? box.querySelector('.gp-include-label') : null;
        if (legend) legend.insertBefore(btn, legend.firstChild);
        else box.appendChild(btn);
        }
        if (btn.textContent !== glyph) btn.textContent = glyph;
      } else {
        if (box.hasAttribute && box.hasAttribute('data-gp-emoji')) box.removeAttribute('data-gp-emoji');
        box.classList.remove('gp-emoji-fold-box');
        box.classList.remove('is-emoji-expanded', 'is-icon-expanded');
        if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
      }
      const foldKey = gpEmojiFoldKey(box);
      let expanded = openTouched ? !!openCtrl.checked : savedOpen;
      if (!openTouched && foldKey && gpEmojiFoldMemory.has(foldKey)) expanded = gpEmojiFoldMemory.get(foldKey) === 1;
      if (short && expanded) box.classList.add('is-emoji-expanded');
      else if (short) box.classList.remove('is-emoji-expanded');
      if (ctrl && !touched && String(ctrl.value == null ? '' : ctrl.value) !== short) ctrl.value = short;
    });
    gpCaptionApply(scope);
  }
  // 🆕 2027-01-02：{gp} 围栏小事件群「折叠到左上角小圆点」——
  //   folded= 参数（attrs 段/term 段皆可）给默认值（三态）；运行中点圆点切换只存内存 gpFenceFoldMemory
  //   （与 emoji 折叠/指令折叠同口径），⛔不写回 .md、翻页重绘由 gpFenceFoldApply 还原、重启清空。
  //   折叠后保留 badges 行（含圆点本体），内容全部隐藏（CSS .is-gp-fence-folded）。
  const gpFenceFoldMemory = new Map();
  function gpFenceFoldKey(unit) {
    if (!unit || !unit.closest) return '';
    const card = unit.closest('[data-uid]') || unit.closest('.ev-item') || null;
    const uid = (card && card.getAttribute && card.getAttribute('data-uid')) || '';
    const root = card || (unit.ownerDocument || document);
    const units = root.querySelectorAll ? root.querySelectorAll('.md-unit.is-gp') : [];
    let ordinal = -1;
    for (let i = 0; i < units.length; i++) { if (units[i] === unit) { ordinal = i; break; } }
    return ordinal < 0 ? '' : (uid + '\u0000gp\u0000' + ordinal);
  }
  function gpFenceFoldRemember(unit, folded) {
    const key = gpFenceFoldKey(unit);
    if (!key) return;
    gpFenceFoldMemory.set(key, folded ? 1 : 0);
  }
  function gpFenceFoldApply(root) {
    const scope = root && root.querySelectorAll ? root : (typeof document !== 'undefined' ? document : null);
    if (!scope || !scope.querySelectorAll) return;
    const units = (scope.classList && scope.classList.contains('md-unit') && scope.classList.contains('is-gp'))
      ? [scope] : Array.prototype.slice.call(scope.querySelectorAll('.md-unit.is-gp') || []);
    Array.prototype.forEach.call(units, (unit) => {
      // 无 badges 行则现建一个，保证折叠后仍有 badges 行可见（圆点本体改挂编辑点右侧）
      let badges = null;
      const kids = unit.children || [];
      for (let i = 0; i < kids.length; i++) { if (kids[i].classList && kids[i].classList.contains('gp-badges')) { badges = kids[i]; break; } }
      if (!badges) {
        badges = (unit.ownerDocument || document).createElement('span');
        badges.className = 'gp-badges';
        unit.insertBefore(badges, unit.firstChild);
      }
      // 🆕 2027-01-02：圆点改挂左上角——紧跟编辑小圆点（.md-unit-edit）之后，CSS absolute 对齐其右侧；
      //   无编辑点（tooltip／节日 ro 渲染）则放 unit 顶层首位；查找范围改回 unit（重复 Apply 不重建）
      let btn = unit.querySelector('.gp-fence-fold-toggle');
      if (!btn) {
        btn = (unit.ownerDocument || document).createElement('button');
        btn.type = 'button';
        btn.className = 'gp-fence-fold-toggle';
        btn.setAttribute('aria-label', '展开或折叠小事件群');
        btn.title = '折叠／展开本小事件群（仅运行中生效，不写入文件）';
        const editBtn = unit.querySelector('.md-unit-edit');
        if (editBtn && editBtn.parentNode === unit) unit.insertBefore(btn, editBtn.nextSibling);
        else unit.insertBefore(btn, unit.firstChild);
      }
      const key = gpFenceFoldKey(unit);
      const want = (key && gpFenceFoldMemory.has(key))
        ? gpFenceFoldMemory.get(key) === 1
        : unit.getAttribute('data-gp-fold-default') === '1';
      unit.classList.toggle('is-gp-fence-folded', !!want);
    });
  }
  // 定位/闪烁命中折叠中的围栏 → 先展开再闪（否则定位到隐形内容）；写入内存让翻页后仍保持展开
  function gpFenceFoldExpandForLocate(el) {
    const unit = el && el.closest ? el.closest('.md-unit.is-gp') : null;
    if (!unit || !unit.classList.contains('is-gp-fence-folded')) return;
    unit.classList.remove('is-gp-fence-folded');
    gpFenceFoldRemember(unit, false);
  }
  function gpGpDrawerBool(box, key) {
    const c = gpGpDrawerCtrl(box, key);
    return !!(c && c.checked);
  }
  function gpGpDrawerBuildDirective(box) {
    const text = String(gpGpDrawerBuildDirectiveBase(box) || '');
    const ctrl = gpGpDrawerOwnCtrl(box, 'emoji');
    const icon = ctrl ? String(ctrl.value == null ? '' : ctrl.value).trim()
      : String((box && box.getAttribute && box.getAttribute('data-gp-emoji')) || '');
    const openCtrl = gpGpDrawerOwnCtrl(box, 'emojiOpen');
    const withEmoji = gpEmojiAppend(text, icon, !!(openCtrl && openCtrl.checked));
    const capCtrl = gpGpDrawerOwnCtrl(box, 'caption');
    return (typeof GpCaption !== 'undefined' && GpCaption.append)
      ? GpCaption.append(withEmoji, capCtrl ? capCtrl.value : '') : withEmoji;
  }
  function gpGpDrawerBuildDirectiveBase(box) {
    if (!box || !box.classList) return '';
    const q = gpGpDrawerQuote;
    const b = (k) => gpGpDrawerBool(box, k);
    const patternCtrl = gpGpDrawerCtrl(box, 'pattern');
    const pattern = patternCtrl ? String(patternCtrl.value == null ? '' : patternCtrl.value) : '';
    // ★ whereuse/breakdown 框带 gp-name-list-box（复用临时过滤），必须先判它们，否则误显示成 {list NAME}。
    if (box.classList.contains('gp-breakdown-box')) {
      const ctrl = gpGpDrawerCtrl(box, 'term');
      const val = gpWhereuseCleanTerm(ctrl ? String(ctrl.value == null ? '' : ctrl.value).trim()
        : String(box.getAttribute('data-gp-breakdown') || ''));
      return ['{BREAKDOWN TERM=' + q(val),
        'showCount=' + (b('showCount') ? 'true' : 'false'),
        'showDirective=' + (b('showDirective') ? 'true' : 'false'),
        'folded=' + (b('folded') ? 'true' : 'false')].join(' ') + '}';
    }
    if (box.classList.contains('gp-whereuse-box')) {
      const kind = String(box.getAttribute('data-gp-whereuse-kind') || 'TERM').toUpperCase();
      const paramKey = kind === 'NAME' ? 'name' : kind === 'TEXT' ? 'text' : 'term';
      const attrKey = kind === 'NAME' ? 'NAME' : kind === 'TEXT' ? 'TEXT' : 'TERM';
      // ★ 桌面渲染的 TEXT 框控件键是 term，VIEW/LITE 是 text；⛔只读 text 会拿不到当前值。
      const ctrl = gpGpDrawerCtrl(box, paramKey) || (kind === 'TEXT' ? gpGpDrawerCtrl(box, 'term') : null);
      let val = ctrl ? String(ctrl.value == null ? '' : ctrl.value).trim()
        : String(box.getAttribute('data-gp-whereuse') || '');
      if (kind === 'NAME') val = gpWhereuseNameCleanName(val);
      if (kind === 'TEXT') val = gpWhereuseTextCleanText(val);
      return ['{whereuse ' + attrKey + '=' + q(val),
        'showCount=' + (b('showCount') ? 'true' : 'false'),
        'showDirective=' + (b('showDirective') ? 'true' : 'false'),
        'folded=' + (b('folded') ? 'true' : 'false')].join(' ') + '}';
    }
    // ★ enum 框同时带 gp-pmenu-box（共用结果框），必须排在 pmenu 之前。
    if (box.classList.contains('gp-enum-box')) {
      let specs = [];
      try { specs = JSON.parse(String(box.getAttribute('data-gp-enum-items') || '[]')); } catch (_) { specs = []; }
      const parts = (Array.isArray(specs) ? specs : []).map((it) => {
        const k = String((it && it.kind) || 'NAME').toUpperCase();
        let one = k + '=' + q(String((it && it.name) || ''));
        // 🆕 2026-12-09：日程项目要连 DATE/LINE 一起写回，⛔不可只留头字＋名称（会丢掉定位三栏）。
        if (k === 'STICKY' || k === 'SCHEDULE') {
          if (it && it.date) one += ' DATE=' + q(String(it.date));
          if (it && it.line) one += ' LINE=' + String(it.line);
        }
        return one;
      });
      return ['{enum' + (parts.length ? ' ' + parts.join(',') : ''),
        'layout=' + String(box.getAttribute('data-gp-enum-layout') || 'vertical'),
        'action=' + String(box.getAttribute('data-gp-enum-action') || 'show'),
        'showDirective=' + (b('showDirective') ? 'true' : 'false'),
        'folded=' + (b('folded') ? 'true' : 'false')].join(' ') + '}';
    }
    // ★ 2026-12-25：{list NAME ... toMenu=true} 抽屉「✓ 确认」后的临时 menu 展示框
    //   仍是 list 身份（data-gp-list-as-menu=1），⛔不可走 menu/pmenu 组字。
    if (box.classList.contains('gp-menu-box') && box.getAttribute('data-gp-list-as-menu') !== '1') {
      // ★ {menu} 必须排在 pmenu 之前（见桌面/便利贴同口径）：否则「当前执行」被拼成假的 {pmenu NAME ...}。
      // ★ 2026-12-11：showDirective/folded 是 menu 自己的临时参数，任何状态下都要反映到「当前指令」。
      //   内层指令也带同名参数，⛔不可从整颗 box 随便 querySelector，也不改 .gp-include-directive 原文。
      const dirEl = box.querySelector ? box.querySelector('.gp-include-directive') : null;
      const raw = dirEl ? String(dirEl.textContent || '') : String(box.getAttribute('data-gp-menu-key') || '');
      let specs = [];
      try { specs = JSON.parse(String(box.getAttribute('data-gp-menu-items') || '[]')); } catch (_) { specs = []; }
      if (!Array.isArray(specs)) specs = [];
      if (box.getAttribute('data-gp-menu-dirty') !== '1' && !specs.length) {
        const parsed = gpParseMenuToken(raw);
        specs = (parsed && Array.isArray(parsed.items) ? parsed.items : []).map((it) => ({
          label: String((it && it.label) || ''),
          quote: String((it && it.quote) || ('"' + String((it && it.label) || '') + '"')),
          directive: String((it && it.directive) || '')
        }));
      }
      const parts = specs.map((it) =>
        String((it && it.quote) || ('"' + String((it && it.label) || '') + '"')) +
        '=' + String((it && it.directive) || ''));
      const sdCtrl = gpGpDrawerOwnCtrl(box, 'showDirective');
      const fdCtrl = gpGpDrawerOwnCtrl(box, 'folded');
      return '{menu' + (parts.length ? ' ' + parts.join(' ') : '') +
        ' showDirective=' + (sdCtrl && sdCtrl.checked ? 'true' : 'false') +
        ' folded=' + (fdCtrl && fdCtrl.checked ? 'true' : 'false') + ' }';
    }
    if (box.classList.contains('gp-pmenu-box') && box.getAttribute('data-gp-list-as-menu') !== '1') {
      const kind = String(box.getAttribute('data-gp-pmenu-kind') || 'NAME').toUpperCase();
      const parts = [pattern ? '{pmenu ' + kind + '=' + q(pattern) : '{pmenu ' + kind];
      if (kind === 'TERM') parts.push('all=' + (b('all') ? 'true' : 'false'));
      parts.push('showDirective=' + (b('showDirective') ? 'true' : 'false'));
      parts.push('folded=' + (b('folded') ? 'true' : 'false'));
      return parts.join(' ') + '}';
    }
    if (box.classList.contains('gp-name-list-box')) {
      // 🆕 2026-12-09：日程清单头字保留原文写法（SCHEDULE 或 STICKY，两者通用）。
      const isSched = box.getAttribute('data-gp-schedule-list') === '1';
      const kind = isSched ? gpScheduleHeadWord(box)
        : box.getAttribute('data-gp-term-list') === '1' ? 'TERM' : 'NAME';
      const parts = [pattern ? '{list ' + kind + '=' + q(pattern) : '{list ' + kind];
      // ★ 2026-11-30：onlyFenced 只在 TERM 版存在（NAME 无 TERM= 围栏概念，不拼）。
      if (kind === 'TERM') parts.push('onlyFenced=' + (b('onlyFenced') ? 'true' : 'false'));
      if (kind === 'TERM') parts.push('toMenu=' + (b('toMenu') ? 'true' : 'false'));
      if (isSched) parts.push('onlySticky=' + (b('onlySticky') ? 'true' : 'false'));
      parts.push('showCount=' + (b('showCount') ? 'true' : 'false'));
      if (kind === 'NAME' || isSched) parts.push('toMenu=' + (b('toMenu') ? 'true' : 'false'));
      parts.push('showDirective=' + (b('showDirective') ? 'true' : 'false'));
      parts.push('folded=' + (b('folded') ? 'true' : 'false'));
      return parts.join(' ') + '}';
    }
    const kind = String(box.getAttribute('data-gp-include-kind') || 'name').toLowerCase();
    const key = kind === 'term' ? 'TERM' : (kind === 'picture' ? 'picture'
      : (kind === 'schedule' ? String(box.getAttribute('data-gp-schedule-head') || 'SCHEDULE').toUpperCase() : 'NAME'));
    const nameCtrl = gpGpDrawerCtrl(box, 'includeName');
    const rawPick = nameCtrl ? String(nameCtrl.value == null ? '' : nameCtrl.value) : String(box.getAttribute('data-gp-include') || '');
    const pickParts = rawPick.split('\u241F');
    const name = pickParts[0] || '';
    const dateCtrl = kind === 'schedule' ? gpGpDrawerCtrl(box, 'scheduleDate') : null;
    const date = dateCtrl ? String(dateCtrl.value == null ? '' : dateCtrl.value).trim()
      : (pickParts[1] || String(box.getAttribute('data-gp-schedule-date') || ''));
    // ★ 2026-12-31：onlyUndone=true 与 sort=asc|desc 只在非默认时写出（默认分别为 false／orig，省略等价）。
    // 🆕 2027-01-02：原文显式写了默认值（onlyUndone=false / sort=orig）时保留显式——
    //   否则未动任何控件的原生框「当前执行」会凭空少 onlyUndone=false（与宏调用框原文不一致，误报差异）。
    const srcDirEl = box.querySelector ? box.querySelector('.gp-include-directive') : null;
    const srcDirText = srcDirEl ? String(srcDirEl.textContent || '') : '';
    const srcHasParam = (k) => new RegExp('(?:^|[\\s{])' + k + '\\s*=', 'i').test(srcDirText);
    const sortCtrl = gpGpDrawerCtrl(box, 'sort');
    const sortValRaw = sortCtrl ? String(sortCtrl.value == null ? '' : sortCtrl.value).trim().toLowerCase() : '';
    const sortVal = (sortValRaw === 'asc' || sortValRaw === 'desc') ? sortValRaw : 'orig';
    const onlyUndoneOn = b('onlyUndone');
    const keepOnlyUndone = onlyUndoneOn || srcHasParam('onlyUndone');
    const keepSort = sortVal !== 'orig' || srcHasParam('sort');
    return ['{include', key + '=' + q(name)]
      .concat(kind === 'schedule' && date ? ['DATE=' + q(date)] : [])
      .concat([
        'showLabel=' + (b('showLabel') ? 'true' : 'false'),
        'showDirective=' + (b('showDirective') ? 'true' : 'false'),
        'folded=' + (b('folded') ? 'true' : 'false')
      ])
      .concat(keepOnlyUndone ? ['onlyUndone=' + (onlyUndoneOn ? 'true' : 'false')] : [])
      .concat(keepSort ? ['sort=' + sortVal] : [])
      .join(' ') + '}';
  }
  // 🆕 2026-11-30：从「原文指令」重置临时控件并立即生效（与桌面 tlGpDrawerInitFromSource 同口径）。
  //   写回 change 复用委托链：syncDirective 组字 / ApplyGpParams 过滤 / 便利贴写回缓存。
  function gpGpDrawerInitFromSource(box) {
    if (!box || !box.querySelector) return false;
    const dirEl = box.querySelector('.gp-include-directive');
    const directive = String((dirEl && dirEl.textContent) || '').trim();
    if (!directive) return false;
    const doc = box.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const D = (typeof window !== 'undefined' && window.gpGpDrawerD) || null;
    const setCtrl = (key, val, isBool) => {
      const c = gpGpDrawerCtrl(box, key);
      if (!c) return;
      if (isBool) c.checked = !!val;
      else c.value = String(val == null ? '' : val);
    };
    const emojiCtrl = gpGpDrawerOwnCtrl(box, 'emoji');
    if (emojiCtrl) {
      emojiCtrl.value = gpEmojiRead(directive);
      emojiCtrl.removeAttribute('data-gp-emoji-touched');
    }
    const emojiOpenCtrl = gpGpDrawerOwnCtrl(box, 'emojiOpen');
    if (emojiOpenCtrl) {
      emojiOpenCtrl.checked = gpEmojiOpenRead(directive);
      emojiOpenCtrl.removeAttribute('data-gp-emoji-open-touched');
    }
    const captionCtrl = gpGpDrawerOwnCtrl(box, 'caption');
    if (captionCtrl) {
      captionCtrl.value = (typeof GpCaption !== 'undefined' && GpCaption.read)
        ? GpCaption.read(directive) : '';
      captionCtrl.removeAttribute('data-gp-caption-touched');
    }
    const isWhere = box.classList.contains('gp-whereuse-box');
    const isBreakdown = box.classList.contains('gp-breakdown-box');
    const listAsMenu = box.getAttribute('data-gp-list-as-menu') === '1';
    const isPmenu = box.classList.contains('gp-pmenu-box') && !listAsMenu;
    const isEnum = box.classList.contains('gp-enum-box');
    const isMenu = box.classList.contains('gp-menu-box') && !listAsMenu;
    const isList = box.classList.contains('gp-name-list-box');
    let whereQ = null;
    let enumParsed = null;
    if (isEnum) {
      enumParsed = gpParseEnumToken(directive);
      setCtrl('layout', enumParsed.layout, false);
      setCtrl('action', enumParsed.action, false);
      setCtrl('showDirective', enumParsed.showDirective !== false, true);
      setCtrl('folded', enumParsed.folded, true);
    } else if (isMenu) {
      // ★ 2026-12-11：menu 同时带 gp-pmenu-box，必须先用 menu parser 读外层尾参数，
      //   ⛔否则 isPmenu 分支会用 list parser 抓到内层指令的 showDirective=true。
      const parsed = gpParseMenuToken(directive);
      const specs = (parsed && Array.isArray(parsed.items) ? parsed.items : []).map((it) => ({
        label: String((it && it.label) || ''),
        quote: String((it && it.quote) || ('"' + String((it && it.label) || '') + '"')),
        directive: String((it && it.directive) || '')
      }));
      const ownBool = (key, val) => {
        const c = gpGpDrawerOwnCtrl(box, key);
        if (c) c.checked = !!val;
      };
      ownBool('showDirective', parsed.showDirective !== false);
      ownBool('folded', parsed.folded);
      box.setAttribute('data-gp-menu-items', JSON.stringify(specs));
      box.removeAttribute('data-gp-menu-dirty');
      if (typeof gpMenuRerender === 'function') {
        gpMenuRerender(box, specs, D, { dirty: false });
        box.removeAttribute('data-gp-menu-dirty');
      }
    } else if (isBreakdown) {
      const p = gpParseBreakdownToken(directive);
      setCtrl('term', p.term, false);
      setCtrl('showCount', p.showCount, true);
      setCtrl('showDirective', p.showDirective !== false, true);
      setCtrl('folded', p.folded, true);
      whereQ = p.term;
    } else if (isWhere) {
      const kind = String(box.getAttribute('data-gp-whereuse-kind') || 'TERM').toUpperCase();
      const p = kind === 'NAME' ? gpParseWhereuseNameToken(directive)
        : kind === 'TEXT' ? gpParseWhereuseTextToken(directive)
        : gpParseWhereuseTokenLocal(directive);
      whereQ = kind === 'NAME' ? p.name : kind === 'TEXT' ? p.text : p.term;
      // ★ 桌面渲染的 TEXT 框控件键是 term：按实际存在的键写，且两个键同在时都同步，
      //   否则末尾派发的 change 会拿旧值把原文初始化再次覆盖回去（按钮看起来「没作用」）。
      const qKey = kind === 'NAME' ? 'name' : (gpGpDrawerCtrl(box, 'text') ? 'text' : 'term');
      setCtrl(qKey, whereQ, false);
      if (qKey === 'text') setCtrl('term', whereQ, false);
      else if (kind === 'TEXT') setCtrl('text', whereQ, false);
      setCtrl('showCount', p.showCount, true);
      setCtrl('showDirective', p.showDirective !== false, true);
      setCtrl('folded', p.folded, true);
    } else if (isPmenu) {
      const kind = String(box.getAttribute('data-gp-pmenu-kind') || 'NAME').toUpperCase();
      const p = gpParseListToken(directive, kind);
      setCtrl('pattern', p.pattern, false);
      if (kind === 'TERM') setCtrl('all', p.all, true);
      setCtrl('showDirective', p.showDirective !== false, true);
      setCtrl('folded', p.folded, true);
    } else if (isList) {
      const isSched = box.getAttribute('data-gp-schedule-list') === '1';
      const kind = isSched ? gpScheduleHeadWord(box, directive)
        : box.getAttribute('data-gp-term-list') === '1' ? 'TERM' : 'NAME';
      const p = gpParseListToken(directive, kind);
      setCtrl('pattern', p.pattern, false);
      if (kind === 'TERM') { setCtrl('onlyFenced', p.onlyFenced, true); setCtrl('toMenu', p.toMenu, true); }
      if (isSched) setCtrl('onlySticky', p.onlySticky, true);
      setCtrl('showCount', p.showCount, true);
      if (kind === 'NAME' || isSched) setCtrl('toMenu', p.toMenu, true);
      setCtrl('showDirective', p.showDirective !== false, true);
      setCtrl('folded', p.folded, true);
      if (listAsMenu && !p.toMenu) gpGpDrawerListAsMenuRestore(box);
    } else {
      const p = gpParseIncludeToken(directive);
      const nameCtrl = gpGpDrawerCtrl(box, 'includeName');
      const chosen = p.kind === 'schedule' && p.date
        ? String(p.name || '') + '\u241F' + String(p.date) : String(p.name || '');
      if (nameCtrl && chosen && nameCtrl.tagName === 'SELECT') {
        let found = false;
        Array.prototype.forEach.call(nameCtrl.options || [], (o) => { if (o.value === chosen) found = true; });
        if (!found && doc) {
          const o = doc.createElement('option');
          o.value = chosen; o.textContent = chosen; nameCtrl.appendChild(o);
        }
        nameCtrl.value = chosen;
      }
      setCtrl('scheduleDate', p.date, false);
      setCtrl('showLabel', p.showLabel, true);
      setCtrl('showDirective', p.showDirective === true, true);
      setCtrl('folded', p.folded === true, true);
      setCtrl('onlyUndone', p.onlyUndone === true, true);
      setCtrl('sort', p.sort || 'orig', false);
    }
    if (isEnum) gpEnumRerenderAdapt(box, enumParsed || gpParseEnumToken(directive));
    else if (isBreakdown) gpGpBreakdownRerender(box, whereQ || '', D);
    else if (isWhere) gpWhereuseRerender(box, whereQ || '', D);
    else { gpApplyGpParams(box, gpCollectGpTempParams(box)); gpGpDrawerSync(box); }
    const EventCtor = doc && doc.defaultView && doc.defaultView.Event;
    const ctrls = box.querySelectorAll('[data-gp-temp-param]') || [];
    Array.prototype.forEach.call(ctrls, (c) => {
      if (!EventCtor) return;
      try { c.dispatchEvent(new EventCtor('change', { bubbles: true })); } catch (_) {}
    });
    return true;
  }
  // ===== 便利贴端：把属性抽屉的当前设定写回「文本中的指令」并落盘 =====
  //   ★ 主窗同时加载本脚本，但没有 commitStickyNoteContent/fetchAuthoritativeNotes → 此处直接 no-op，
  //     真正的写入由 calendar-editor.js::tlGpDrawerSaveDirective 处理（两套 click 委托都绑同一颗按钮）。
  function gpGpDirectiveNorm(s) {
    return String(s == null ? '' : s).replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
  }
  function gpGpDirectiveOrdinalOfBox(box) {
    if (!box || !box.querySelector) return -1;
    const dirEl = box.querySelector('.gp-include-directive');
    if (!dirEl) return -1;
    const want = gpGpDirectiveNorm(dirEl.textContent);
    const root = document.getElementById('body') || document;
    const boxes = root.querySelectorAll('.gp-include-box') || [];
    let before = 0;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i] === box) return before;
      const d = boxes[i].querySelector ? boxes[i].querySelector('.gp-include-directive') : null;
      if (d && gpGpDirectiveNorm(d.textContent) === want) before++;
    }
    return -1;
  }
  function gpGpDirectiveReplaceInNotes(notes, oldDir, newDir, ordinal) {
    if (ordinal < 0 || !oldDir || !newDir) return null;
    const want = gpGpDirectiveNorm(oldDir);
    const src = String(notes == null ? '' : notes);
    if (/^\{\s*menu\b/i.test(String(oldDir).trim())) {
      // ★ {menu} 可嵌套：递归扫描所有 menu token（含内层），按绝对偏移替换。
      const tokens = gpScanMenuTokensNested(src);
      let seen = -1;
      for (let k = 0; k < tokens.length; k++) {
        if (gpGpDirectiveNorm(tokens[k].token) !== want) continue;
        seen++;
        if (seen === ordinal) {
          return src.slice(0, tokens[k].index) + newDir + src.slice(tokens[k].end);
        }
      }
      return null;
    }
    const re = /\{(?:include|whereuse|list|pmenu|enum|breakdown)\b[^\}]*\}/gi;
    let seen = -1;
    let replaced = false;
    const out = src.replace(re, (m) => {
      if (gpGpDirectiveNorm(m) !== want) return m;
      seen++;
      if (seen !== ordinal) return m;
      replaced = true;
      return newDir;
    });
    return replaced ? out : null;
  }
  async function gpGpDrawerSaveDirective(box) {
    // 主窗环境：交给 tlGpDrawerSaveDirective，避免重复写入。
    if (typeof commitStickyNoteContent !== 'function' || typeof fetchAuthoritativeNotes !== 'function') return false;
    if (!box || !box.querySelector) return false;
    const dirEl = box.querySelector('.gp-include-directive');
    const oldDir = String((dirEl && dirEl.textContent) || '').trim();
    const newDir = String(gpGpDrawerBuildDirective(box) || '').trim();
    if (!oldDir || !newDir) return false;
    if (typeof isViewKey === 'function' && isViewKey(KEY)) {
      if (typeof alert === 'function') alert('VIEW 投影便利贴是自动汇总的，不能写回来源档案');
      return false;
    }
    if (typeof window !== 'undefined' && window.confirm &&
        !window.confirm('把当前设定写回文本中的指令并存档？\n\n原文：' + oldDir + '\n写成：' + newDir +
          '\n\n只会替换对应的那一笔指令；确定要写入档案吗？')) return false;
    const ordinal = gpGpDirectiveOrdinalOfBox(box);
    if (ordinal < 0) { if (typeof alert === 'function') alert('找不到对应的原文指令，已取消写入'); return false; }
    const notes = await fetchAuthoritativeNotes(KEY);
    if (notes == null) { if (typeof alert === 'function') alert('读取原文失败，已取消写入'); return false; }
    const newNotes = gpGpDirectiveReplaceInNotes(notes, oldDir, newDir, ordinal);
    if (newNotes == null) { if (typeof alert === 'function') alert('原文指令已变动，请重新打开属性调整后再保存'); return false; }
    const r = await commitStickyNoteContent(newNotes, KEY, IDX, SRC_FILE);
    if (!r || !r.ok) {
      if (typeof alert === 'function') alert('写入失败：' + (((r && r.error) || '未知错误')));
      return false;
    }
    if (dirEl) dirEl.textContent = newDir;
    gpGpDrawerSync(box);
    return true;
  }
  function gpDrawerBodiesPayload(index, D) {
    const bodies = {};
    if (index && typeof index.forEach === 'function') {
      index.forEach((v, k) => {
        if (Array.isArray(v)) bodies[k] = v.map((raw) => gpIncludeTextBodyPlainHtml(raw, D)).join('');
      });
    }
    const json = JSON.stringify(bodies).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    return '<span hidden data-gp-include-bodies="' + json + '"></span>';
  }
  function gpDrawerBodiesRead() {
    if (typeof window !== 'undefined' && window.gpGpDrawerBodies) return window.gpGpDrawerBodies;
    if (typeof document === 'undefined' || !document.querySelector) return null;
    const el = document.querySelector('[data-gp-include-bodies]');
    if (!el || !el.getAttribute) return null;
    try {
      const obj = JSON.parse(el.getAttribute('data-gp-include-bodies') || '');
      if (typeof window !== 'undefined') window.gpGpDrawerBodies = obj;
      return obj;
    } catch (_) { return null; }
  }
  function gpDrawerApplyName(box, name) {
    if (!box || !box.querySelector || !name) return;
    const kind = String(box.getAttribute('data-gp-include-kind') || 'name').toLowerCase();
    if (kind === 'schedule') {
      const D = (typeof window !== 'undefined' && window.gpGpDrawerD) || null;
      const dateCtrl = gpGpDrawerCtrl(box, 'scheduleDate');
      const date = dateCtrl ? String(dateCtrl.value == null ? '' : dateCtrl.value).trim()
        : String(box.getAttribute('data-gp-schedule-date') || '');
      const ev = gpFindScheduleEventForInclude(name, date, D);
      const body = box.querySelector('.gp-include-body');
      if (body) {
        const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || {};
        body.innerHTML = ev
          ? (ev.isView && ev.html && S.stashViewHtml
            ? gpIncludeTextBodyHtml(S.stashViewHtml(ev.html), D)
            : gpIncludeTextBodyHtml(String(ev.notes || '') || ('日程「' + name + '」· ' + (date || ev.date || (ev.isView ? 'VIEW' : '')) + '（没有备注内容）'), D))
          : gpGpIncludeMissingHtml(name, 'schedule', D || { esc: (s) => String(s == null ? '' : s) }, date);
      }
      const label = box.querySelector('.gp-include-label-text');
      if (label) label.textContent = String(name);
      box.setAttribute('data-gp-include', String(name));
      box.setAttribute('data-gp-schedule-date', date);
      return;
    }
    const key = (kind === 'term' ? 'term:' : '') + String(name).toLowerCase();
    const bodies = gpDrawerBodiesRead();
    const index = (typeof window !== 'undefined' && window.gpGpDrawerIndex) || null;
    const D = (typeof window !== 'undefined' && window.gpGpDrawerD) || null;
    const contents = index && typeof index.get === 'function' ? index.get(key) : null;
    const body = box.querySelector('.gp-include-body');
    if (body && bodies && typeof bodies[key] === 'string') {
      body.innerHTML = bodies[key];
    } else if (body && contents && contents.length && D) {
      body.innerHTML = contents.map((raw) => gpIncludeTextBodyPlainHtml(raw, D)).join('');
    }
    const label = box.querySelector('.gp-include-label-text');
    if (label) label.textContent = String(name);
    if (box.setAttribute) box.setAttribute('data-gp-include', String(name));
  }
  // 🆕 2027-01-02：显示层剥离宏来源标记（gpMacroFrom/gpMacroNote/gpLoc*）——这些是宏展开写进 token 的机器参数，
  //   仅供右上「宏调用」徽标与跳转使用；显示在指令区会让宏调用与原生指令长得不一样（2027-01-02 用户回报）。
  //   ⛔ 只影响显示副本：解析/执行仍用完整 token（parseIncludeToken 属性感知不受影响），徽标 data 属性照常。
  function gpGpMacroDisplayDirective(d) {
    return String(d == null ? '' : d)
      .replace(/\s+gp(?:MacroFrom|MacroNote|LocTitle|LocDate|LocLine|LocUid)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s}]+)/gi, '')
      .replace(/[\t ]+\}$/, '}');
  }

  function gpGpExecDirectiveHtml(showDirective, execText) {
    // ★ 两段指令常驻 DOM、⛔不带 hidden：显隐统一由 .gp-include-dirfold-cb 运行时控制，
    //   这样 showDirective=false 时按「▶ 指令」也能随时展开浏览。
    //   🆕 2027-01-02：execText＝渲染源头直接填充「当前执行」（宏调用框传剥离宏标记后的指令）；
    //     旧版空 code 依赖 hydrate 补填，懒渲染/预渲染回填的 HTML 会错过 → 显示空白（用户回报）。
    return '<div class="gp-exec-directive"><span class="gp-exec-directive-label">当前执行：</span><code class="gp-exec-directive-code">' + (execText ? escapeHtml(execText) : '') + '</code></div>';
  }
  // ── 🆕 2027-01-01：属性抽屉的指令缩进显示（纯显示层）──────────────────────────────
  //  · 按嵌套把单行花刮号指令排成多行：含嵌套的指令才展开（`{menu` 换行后每个 `"标签"={子指令}` 一行，
  //    缩进 2 空格）；无嵌套的子指令（{include ...}/{list ...}）与它的标签留在同一行；尾随参数单独一行。
  //  · 引号内的 { } 不参与配对；括号不配 / 非 { 开头 → 原样返回。⛔只影响显示，绝不写回原文/解析。
  function gpGpPrettyDirective(text) {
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
  //   按嵌套缩进显示 —— 与属性抽屉两栏同口径（gpGpPrettyDirective），纯显示层。
  //   ★ 复用同一口径：⛔不改原节点的 textContent（全应用解析/写回定位都读它当「原文」），
  //     改为并列一个 pretty 镜像元素（.gp-include-directive-pretty / .gp-exec-directive-code-pretty），
  //     原节点加 data-gp-pretty-raw 由 CSS 隐藏（原文仍留在 DOM）。读取点零改动。
  //   本文件被主窗/便利贴/独立窗体/LITE(vsr.js) 全部加载 → 单点实现；MutationObserver 只认新增的相关节点。
  function gpPrettySyncExecCode(exec) {
    if (!exec || !exec.parentNode) return;
    const doc = exec.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return;
    const raw = String(exec.textContent || '');
    const pretty = gpGpPrettyDirective(raw);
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
      const pretty = gpGpPrettyDirective(raw);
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
  // 🆕 2027-01-01：属性调整框两栏差异高亮——复用项目既有 <mark> 口径（先切原文、逐段 esc，
  //   ⛔不拼未转义 HTML）。行级 LCS 对齐 + 行内公共前/后缀裁剪，只把真正不同的片段包
  //   <mark class="gp-dir-diff">；两栏 textContent 仍等于纯 pretty 文本、data-raw 原单行不变。
  function gpDirDiffHighlight(a, b) {
    const A = String(a == null ? '' : a).split('\n');
    const B = String(b == null ? '' : b).split('\n');
    const n = A.length, m = B.length;
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const dp = [];
    for (let i = 0; i <= n; i++) dp.push(new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const ma = new Uint8Array(n), mb = new Uint8Array(m);
    let x = 0, y = 0;
    while (x < n && y < m) {
      if (A[x] === B[y]) { ma[x] = 1; mb[y] = 1; x++; y++; }
      else if (dp[x + 1][y] >= dp[x][y + 1]) x++;
      else y++;
    }
    // 行内差异段再做词元级 LCS：相同词元（如 folded= / emoji= / 空格）原样输出，
    //   只有真正不同的词元才包 <mark>，相邻差异词元合并成一段（避免整段误染）。
    const tok = (s) => String(s).match(/\s+|[A-Za-z_][\w-]*=|"[^"]*"|'[^']*'|[A-Za-z0-9_:.\-*#@]+|[^\s]/g) || [];
    const diffRun = (la, lb) => {
      const max = Math.max(la.length, lb.length);
      const lo = [], ro = [];
      for (let k = 0; k < max; k++) {
        const u = la[k] == null ? '' : la[k];
        const v = lb[k] == null ? '' : lb[k];
        let lineL = '', lineR = '';
        if (u === v) { lineL = esc(u); lineR = esc(v); lo.push(lineL); ro.push(lineR); continue; }
        const A2 = tok(u), B2 = tok(v), n2 = A2.length, m2 = B2.length;
        const dp2 = [];
        for (let a = 0; a <= n2; a++) dp2.push(new Uint16Array(m2 + 1));
        for (let a = n2 - 1; a >= 0; a--) {
          for (let b = m2 - 1; b >= 0; b--) {
            dp2[a][b] = A2[a] === B2[b] ? dp2[a + 1][b + 1] + 1 : Math.max(dp2[a + 1][b], dp2[a][b + 1]);
          }
        }
        let a = 0, b = 0;
        const bu = [], bv = [];
        const flushTok = () => {
          if (!bu.length && !bv.length) return;
          lineL += '<mark class="gp-dir-diff">' + esc(bu.join('')) + '</mark>';
          lineR += '<mark class="gp-dir-diff">' + esc(bv.join('')) + '</mark>';
          bu.length = 0; bv.length = 0;
        };
        while (a < n2 || b < m2) {
          if (a < n2 && b < m2 && A2[a] === B2[b]) {
            flushTok();
            lineL += esc(A2[a]); lineR += esc(B2[b]);
            a++; b++;
          } else {
            if (a < n2 && (b >= m2 || dp2[a + 1][b] >= dp2[a][b + 1])) bu.push(A2[a++]);
            else bv.push(B2[b++]);
          }
        }
        flushTok();
        lo.push(lineL); ro.push(lineR);
      }
      return [lo.join('\n'), ro.join('\n')];
    };
    const lo = [], ro = [];
    let i = 0, j = 0, pa = [], pb = [];
    const flush = () => {
      if (!pa.length && !pb.length) return;
      const seg = diffRun(pa, pb);
      lo.push(seg[0]); ro.push(seg[1]);
      pa = []; pb = [];
    };
    while (i < n || j < m) {
      if (i < n && j < m && ma[i] && mb[j]) {
        flush();
        lo.push(esc(A[i])); ro.push(esc(B[j]));
        i++; j++;
      } else {
        if (i < n && !ma[i]) pa.push(A[i++]);
        if (j < m && !mb[j]) pb.push(B[j++]);
      }
    }
    flush();
    return [lo.join('\n'), ro.join('\n')];
  }
  window.gpDirDiffHighlight = gpDirDiffHighlight;
  // 轻量 FNV-1a 指纹：只给 data-gp-diff-key 用，避免把整段指令塞进 DOM 属性。
  function gpDirDiffKeyOf(s) {
    const t = String(s == null ? '' : s);
    let h = 2166136261;
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
    return t.length.toString(36) + ':' + (h >>> 0).toString(36);
  }
  window.gpDirDiffKeyOf = gpDirDiffKeyOf;
  // 🆕 2027-01-01：结果框展开「指令」后，上下两段（文本中的指令 / 当前执行）差异高亮。
  //   ★ 只比较本 .gp-include-box 的直接子级 pretty 镜像，只写镜像 innerHTML，
  //     ⛔不动原节点 textContent / data-raw / .md；data-gp-diff-key 幂等防抖。
  function gpDirDiffApplyPair(box) {
    if (!box || !box.querySelector || typeof window === 'undefined' ||
        typeof window.gpDirDiffHighlight !== 'function') return;
    const srcRaw = box.querySelector(':scope > .gp-include-directive');
    const execRaw = box.querySelector(':scope > .gp-exec-directive .gp-exec-directive-code');
    const srcMir = box.querySelector(':scope > .gp-include-directive-pretty');
    const execMir = box.querySelector(':scope > .gp-exec-directive .gp-exec-directive-code-pretty');
    if (!srcRaw || !execRaw || !srcMir || !execMir) return;
    const a = gpGpPrettyDirective(String(srcRaw.textContent || '').trim());
    const b = gpGpPrettyDirective(String(execRaw.textContent || ''));
    const key = gpDirDiffKeyOf(a) + '|' + gpDirDiffKeyOf(b);
    if (srcMir.getAttribute('data-gp-diff-key') === key &&
        execMir.getAttribute('data-gp-diff-key') === key) return;
    const res = a === b ? [a, b] : window.gpDirDiffHighlight(a, b);
    srcMir.setAttribute('data-gp-diff-key', key);
    execMir.setAttribute('data-gp-diff-key', key);
    srcMir.innerHTML = res[0];
    execMir.innerHTML = res[1];
  }
  window.gpDirDiffApplyPair = gpDirDiffApplyPair;
  function gpGpDrawerSync(box) {
    if (!box || !box.querySelector) return;
    const text = gpGpDrawerBuildDirective(box);
    const out = box.querySelector('.gp-drawer-directive');
    // ★ 抽屉内同时显示「文本中的指令」（来自 .gp-include-directive 原文）。
    const src = box.querySelector('.gp-drawer-source-directive');
    const dirEl = box.querySelector('.gp-include-directive');
    const rawSrc = dirEl ? String(dirEl.textContent || '').trim() : '';
    // 🆕 2027-01-01：两栏按嵌套缩进显示；data-raw 留单行原文（tooltip 仍取原文），
    //   两栏不同的部分用 <mark class="gp-dir-diff"> 高亮（textContent 仍是纯文本）。
    const prettySrc = gpGpPrettyDirective(rawSrc);
    const prettyOut = gpGpPrettyDirective(text);
    const diff = gpDirDiffHighlight(prettySrc, prettyOut);
    if (out) {
      out.setAttribute('data-raw', text);
      out.innerHTML = diff[1];
    }
    if (src) {
      src.setAttribute('data-raw', rawSrc);
      src.innerHTML = diff[0];
    }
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
      gpChipTypeStamp(out);
      gpApplyIncludeViewDisplay(out);
      gpLazyPictureFill(out);
      return Promise.resolve();
    }
    out.innerHTML = '<div class="gp-include-missing">正在展开内容…</div>';
    return gpLazyResolve(ref).then((html) => {
      if (seq !== out.__gpLazySeq) return;
      out.innerHTML = html || (emptyText || '选择上方菜单项目以显示内容');
      gpChipTypeStamp(out);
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
  global.gpGpDrawerConfirmTemp = gpGpDrawerConfirmTemp;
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
    // ★ showDirective 只决定「指令」按钮的默认态（checked＝展开显示指令，与文案 ▶/▼ 一致）；
    //   用户此后切换只写内存 gpGpDirFoldMem，随时可展开浏览指令，⛔不写回 .md。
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
    gpFenceFoldApply(scope);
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
    // ★ showDirective 只同步「指令」按钮默认态（checked＝展开显示指令），⛔不再写 hidden；
    //   用户随时可用指令按钮展开浏览指令内容，状态仅存内存 gpGpDirFoldMem、不写回 .md。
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
        // 🆕 2027-01-02：folded= 参数默认值（三态 → data-gp-fold-default），实际折叠态由 gpFenceFoldApply 依内存/默认值套用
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
    const dirHtml = '<div class="gp-include-directive">' + D.esc(gpGpMacroDisplayDirective(directive || '')) + '</div>' + gpGpExecDirectiveHtml(showDirective, gpGpMacroDisplayDirective(directive || ''));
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
  const GP_WHEREUSE_TEXT_RE_ONE = /\{whereuse\s+TEXT\b[^}]*\}/gi;
  const GP_WHEREUSE_TEXT_MAX = 160;  // 结果清单每行显示上限（原 80，加倍以露出命中关键字）
  // ★ TERM 可能被贴进渲染后的术语胶囊 HTML → 还原纯词条名（与桌面/LITE 同口径）。
  function gpWhereuseCleanTerm(v) {
    let s = String(v == null ? '' : v).trim();
    if (!s) return '';
    const br = s.match(/^\[\[([^\]]+)\]\]$/);
    if (br) {
      const nm = String(br[1]).split(/[:：]/)[0].replace(/^📖\s*/, '').trim();
      if (nm) return nm;
    }
    if (!/[<>]/.test(s) && !/&(?:quot|amp|lt|gt|nbsp|#39);/i.test(s)) return s.replace(/^📖\s*/, '').trim();
    const dt = s.match(/data-term\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (dt && (dt[1] || dt[2])) return String(dt[1] || dt[2]).trim();
    s = s.replace(/<[^>]*>/g, '').replace(/<[^>]*$/g, '');
    s = s.replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');
    return s.replace(/[\u200B-\u200D\uFEFF\u{1F4D6}\u{1F4D7}]/gu, '').replace(/\s+/g, ' ').trim();
  }
  function gpWhereuseReadQuoted(s, key) {
    const str = String(s == null ? '' : s);
    const re = new RegExp('\\b' + key + '\\s*=\\s*', 'ig');
    let m;
    while ((m = re.exec(str))) {
      const start = m.index + m[0].length;
      const q = str.charAt(start);
      if (q !== '"' && q !== "'" && q !== '“') continue;
      const close = q === '“' ? '”' : q;
      let at = str.indexOf(close, start + 1);
      while (at >= 0) {
        if (/^\s*(?:(?:showCount|showDirective|folded|emojiOpen|emoji|Caption)\s*=|\})/i.test(str.slice(at + 1))) {
          return str.slice(start + 1, at);
        }
        at = str.indexOf(close, at + 1);
      }
    }
    return '';
  }
  function gpWhereuseReadTerm(s) { return gpWhereuseReadQuoted(s, 'TERM'); }
  function gpWhereuseCleanDirective(m, term) {
    return String(m).replace(/(\bTERM\s*=\s*)"[^"\n]*"/i, '$1"' + term + '"')
      .replace(/(\bTERM\s*=\s*)'[^'\n]*'/i, "$1'" + term + "'")
      .replace(/(\bTERM\s*=\s*)“[^”\n]*”/i, '$1“' + term + '”');
  }
  let _gpWhereuseBoxSeq = 0;
  function gpParseWhereuseTokenLocal(token) {
    const s = String(token == null ? '' : token);
    const readVal = (key) => {
      const m = s.match(new RegExp('(?:^|\\s)' + key + '\\s*=\\s*(?:"([^"\\n]*)"|\'([^\'\\n]*)\'|“([^”\\n]*)”|‘([^’\\n]*)’|([^\\s}]+))', 'i'));
      if (!m) return '';
      for (let i = 1; i < m.length; i++) if (m[i] != null) return String(m[i]).trim();
      return '';
    };
    const bool = (key) => {
      const v = readVal(key).toLowerCase();
      return v === 'true' || v === 'on' || v === '1' || v === 'yes';
    };
    const sd = readVal('showDirective');
    return { term: gpWhereuseCleanTerm(gpWhereuseReadTerm(s) || readVal('TERM')), showCount: bool('showCount'), folded: bool('folded'),
      showDirective: sd ? bool('showDirective') : null };
  }
  // 🆕 语料快照随 HTML 下发：便利贴窗没有全量事件（makeDeps 不产 gpEvents），
  //   要实时换 TERM 只能靠这份语料在本地重搜，⛔不要依赖 D.gpEvents。
  function gpWhereuseCorpusFromEvents(events) {
    return (Array.isArray(events) ? events : []).filter(Boolean).map((ev) => {
      const lines = String(ev.notes == null ? '' : ev.notes).replace(/\r\n/g, '\n').split('\n');
      const scan = gpFenceScan(lines);
      return {
        uid: String(ev.uid || ''), title: String(ev.title || ''), date: String(ev.date || ''),
        lines: lines,
        fences: (scan.ranges || []).map((r) => {
          const a = extractGpAttrsLocal(lines[r.start] || '') || {};
          return { start: r.start, end: r.end, name: String(a.name || a.termName || '').trim() };
        })
      };
    });
  }
  // 纯函数：从语料搜 TERM → 与内容定位小盒子同格式的位置记录。
  // TERM 候选：[[TERM:释义]] 取名称段、TERM="..." 取属性段；都没有才用整行文字。
  //   ★ 比对统一走 gpGpNamePatternHit（无 * 完全比对），⛔不用 indexOf 子串。
  // TERM 候选：只搜 [[TERM:释义:领域]]（取名称段）。⛔不搜 TERM="..." 属性。
  function gpWhereuseHit(text, pattern) {
    const s = String(text == null ? '' : text);
    const cands = [];
    s.replace(/\[\[([^\]\n]+)\]\]/g, (m, inner) => {
      const nm = String(inner).split(/[:：]/)[0].trim();
      if (nm) cands.push(nm);
      return m;
    });
    if (!cands.length) return false;
    return cands.some((c) => gpGpNamePatternHit(c, pattern));
  }
  function gpWhereuseSearchCorpus(corpus, term) {
    const q = String(term == null ? '' : term).trim();
    if (!q) return [];
    const out = [];
    (Array.isArray(corpus) ? corpus : []).forEach((ev) => {
      if (!ev) return;
      const uid = String(ev.uid || ''), title = String(ev.title || ''), date = String(ev.date || '');
      const push = (anchor, text, kind, line) => out.push({ uid: uid, title: title, date: date, anchor: anchor, text: text, kind: kind, line: line });
      if (gpWhereuseHit(title, q)) push({ kind: 'card' }, title.slice(0, GP_WHEREUSE_TEXT_MAX), 'title', -1);
      (Array.isArray(ev.lines) ? ev.lines : []).forEach((raw, i) => {
        if (!gpWhereuseHit(raw, q)) return;
        const text = String(raw).replace(/^\s*(?:[-*+]\s+\[[ xX]\]\s?|[-*+]\s+|#{1,6}\s+)/, '').trim().slice(0, GP_WHEREUSE_TEXT_MAX);
        const fence = (Array.isArray(ev.fences) ? ev.fences : []).find((r) => i > r.start && i < r.end);
        if (fence) push({ kind: 'block', start: fence.start, end: fence.end,
          name: String(fence.name || '').trim(), line: i, text: text, focus: 'content' }, text, 'fence', i);
        else push({ kind: 'check', line: i, text: text, focus: 'content' }, text, 'line', i);
      });
    });
    return out;
  }
  function gpCollectGpWhereuseHits(term, D) {
    return gpWhereuseSearchCorpus(gpWhereuseCorpusFromEvents((D && D.gpEvents) || []), term);
  }
  // ★ 命中关键字反白：先在原文上定位匹配区间，再逐段 esc()，命中段包 <mark>（与桌面/LITE 同口径）。
  function gpWhereuseHighlight(text, pattern, esc) {
    const s = String(text == null ? '' : text);
    const q = String(pattern == null ? '' : pattern).trim();
    if (!s || !q) return esc(s);
    const segs = q.split('*').filter((x) => x !== '');
    if (!segs.length) return esc(s);
    const lower = s.toLowerCase();
    const ranges = [];
    segs.forEach((seg) => {
      const needle = seg.toLowerCase();
      let from = 0, at;
      while ((at = lower.indexOf(needle, from)) >= 0) {
        ranges.push({ start: at, end: at + needle.length });
        from = at + needle.length;
      }
    });
    if (!ranges.length) return esc(s);
    ranges.sort((a, b) => a.start - b.start);
    const merged = [];
    ranges.forEach((r) => {
      const last = merged[merged.length - 1];
      if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
      else merged.push({ start: r.start, end: r.end });
    });
    let out = '', pos = 0;
    merged.forEach((r) => {
      if (r.start > pos) out += esc(s.slice(pos, r.start));
      out += '<mark class="gp-whereuse-hit">' + esc(s.slice(r.start, r.end)) + '</mark>';
      pos = r.end;
    });
    if (pos < s.length) out += esc(s.slice(pos));
    return out;
  }
  // ★ NAME 与 TERM 共享相同的渲染结构：序号 + 位置(行号) + 事件标题+日期 + 内容 + 定位按钮。
  // ========== 🆕 2026-12-04：{BREAKDOWN TERM="..."} 术语关系树（VIEW 引擎，与桌面/LITE 同口径） ==========
  const GP_BREAKDOWN_RE_ANY = /\{breakdown\s+TERM\b[^}]*\}/i;
  const GP_BREAKDOWN_RE_ONE = /\{breakdown\s+TERM\b[^}]*\}/gi;
  const GP_BREAKDOWN_MAX_DEPTH = 8;
  function gpBreakdownReadTerm(s) {
    const m = String(s).match(/\bTERM\s*=\s*"([^}]*)"/i) || String(s).match(/\bTERM\s*=\s*'([^}]*)'/i);
    return m ? gpWhereuseCleanTerm(m[1]) : '';
  }
  function gpParseBreakdownToken(token) {
    const s = String(token == null ? '' : token);
    const term = gpBreakdownReadTerm(s);
    const readBool = (key) => {
      const m = s.match(new RegExp('(?:^|\\s)' + key + '\\s*=\\s*(?:"([^"\\n]*)"|\'([^\'\\n]*)\'|([^\\s}]+))', 'i'));
      let v = '';
      if (m) { for (let i = 1; i < m.length; i++) if (m[i] != null) { v = String(m[i]).trim(); break; } }
      v = v.toLowerCase();
      return v === 'true' || v === 'on' || v === '1' || v === 'yes';
    };
    const sd = s.match(/\bshowDirective\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/i);
    let showDirective = null;
    if (sd) {
      let v = '';
      for (let i = 1; i < sd.length; i++) if (sd[i] != null) { v = String(sd[i]).trim().toLowerCase(); break; }
      showDirective = v === 'true' || v === 'on' || v === '1' || v === 'yes';
    }
    return { term: term, showCount: readBool('showCount'), folded: readBool('folded'), showDirective: showDirective };
  }
  // VIEW 无 tlCollectTerms：从 D.gpEvents 现场建父阶图（用本地 gpTermInfoOf，5 段口径与桌面同源）。
  function gpBreakdownTermMap(D) {
    const map = new Map();
    const events = (D && D.gpEvents) || [];
    const esc = (s) => (D && typeof D.esc === 'function') ? D.esc(s) : String(s == null ? '' : s);
    const bump = (t) => {
      const nm = String((t && t.term) || '').trim();
      if (!nm) return;
      const key = nm.toLowerCase();
      let rec = map.get(key);
      if (!rec) { rec = { term: nm, def: '', domain: '', release: '', parent: '', count: 0, hasFence: false, fenceDesc: '' }; map.set(key, rec); }
      rec.count += 1;
      if (t.def && !rec.def) rec.def = t.def;
      if (t.domain && !rec.domain) rec.domain = t.domain;
      if (t.release && !rec.release) rec.release = t.release;
      if (t.parent && !rec.parent) rec.parent = t.parent;
    };
    (Array.isArray(events) ? events : []).forEach((ev) => {
      if (!ev) return;
      [ev.title, ev.notes].forEach((txt) => {
        String(txt == null ? '' : txt).replace(/\[\[([^\]\n]+)\]\]/g, (m, inner) => {
          const info = gpTermInfoOf(inner);   // VIEW 本地 5 段 TERM 解析器（与桌面 tlParseTermToken 同口径）
          if (info) bump(info);
          return m;
        });
      });
    });
    // 围栏 TERM= 视为有详细说明（与 gpCollectGpTermList 同口径）。
    (Array.isArray(events) ? events : []).forEach((ev) => {
      if (!ev || !ev.notes) return;
      const lines = String(ev.notes).replace(/\r\n/g, '\n').split('\n');
      (gpFenceScan(lines).ranges || []).forEach((r) => {
        const attrs = extractGpAttrsLocal(lines[r.start] || '');
        const tm = String((attrs && attrs.termName) || '').trim();
        if (!tm) return;
        const rec = map.get(tm.toLowerCase()) || { term: tm, def: '', domain: '', release: '', parent: '', count: 0, hasFence: true, fenceDesc: '' };
        rec.hasFence = true;
        const fc = lines.slice(r.start + 1, r.end).join('\n').trim();
        if (fc && (!rec.fenceDesc || fc.length > rec.fenceDesc.length)) rec.fenceDesc = fc;
        map.set(tm.toLowerCase(), rec);
      });
    });
    return map;
  }
  function gpBuildTermBreakdown(term, D) {
    const q = String(term == null ? '' : term).trim();
    const key = q.toLowerCase();
    const map = gpBreakdownTermMap(D);
    const self = map.get(key) || null;
    const nodeOf = (t) => ({
      term: String((t && t.term) || ''), def: String((t && t.def) || ''),
      domain: String((t && t.domain) || ''), release: String((t && t.release) || ''),
      parent: String((t && t.parent) || ''), count: Math.max(0, +((t && t.count) || 0) || 0),
      hasFence: !!(t && t.hasFence), fenceDesc: String((t && t.fenceDesc) || '')
    });
    const seen = new Set([key]);
    const ancestors = [];
    if (self) {
      let cur = self;
      for (let i = 0; i < GP_BREAKDOWN_MAX_DEPTH; i++) {
        const p = String(cur.parent || '').trim();
        if (!p) break;
        const pk = p.toLowerCase();
        if (seen.has(pk)) break;
        seen.add(pk);
        const pt = map.get(pk);
        ancestors.unshift(nodeOf(pt || { term: p }));
        if (!pt) break;
        cur = pt;
      }
    }
    const sortNodes = (arr) => {
      const ascii = (s) => /^[0-9A-Za-z]/.test(s);
      return arr.sort((a, b) => {
        const aa = ascii(a.node.term), bb = ascii(b.node.term);
        if (aa !== bb) return aa ? -1 : 1;
        return a.node.term.localeCompare(b.node.term, aa ? 'en' : 'zh-Hans-CN');
      });
    };
    const childrenOf = (k, depth, path) => {
      if (depth >= GP_BREAKDOWN_MAX_DEPTH) return [];
      const out = [];
      map.forEach((t, tk) => {
        if (String(t.parent || '').trim().toLowerCase() !== k) return;
        if (path.has(tk)) return;
        const nextPath = new Set(path); nextPath.add(tk);
        out.push({ node: nodeOf(t), children: childrenOf(tk, depth + 1, nextPath) });
      });
      return sortNodes(out);
    };
    return { term: q, found: !!self, self: self ? nodeOf(self) : null, ancestors: ancestors, children: childrenOf(key, 0, seen) };
  }
  function gpBreakdownCapHtml(n, D) {
    const esc = (s) => (D && typeof D.esc === 'function') ? D.esc(s) : String(s == null ? '' : s);
    const brace = n.hasFence ? '<span class="gp-brace-mark" title="有围栏详细说明">{ }</span> ' : '';
    const nav = n.hasFence ? ' data-gp-term-nav="' + esc(n.term) + '"' : '';
    const parts = [n.def, n.domain ? '领域：' + n.domain : '', n.release ? '发行：' + n.release : '',
      n.fenceDesc ? '围栏说明：' + n.fenceDesc.slice(0, 160) : ''].filter(Boolean);
    const tip = parts.length ? ' title="' + esc(parts.join('\n')) + '"' : '';
    return '<span class="tl-term"><span class="tl-term-cap" data-term="' + esc(n.term) + '"' + nav + tip + '>📖 ' + brace + esc(n.term) +
      (n.domain ? '<span class="tl-term-domain">' + esc(n.domain) + '</span>' : '') +
      (n.release ? '<span class="tl-term-release">' + esc(n.release) + '</span>' : '') +
      '</span></span>';
  }
  function gpBreakdownTreeHtml(tree, showCount, D) {
    const esc = (s) => (D && typeof D.esc === 'function') ? D.esc(s) : String(s == null ? '' : s);
    const t = tree || {};
    const lineHtml = (n, glyph, cls) => {
      const cnt = '<span class="gp-name-list-count"' + (showCount ? '' : ' hidden') + '>×' + (+n.count || 0) + '</span>';
      const def = n.def ? '<span class="gp-breakdown-def">' + esc(n.def) + '</span>'
        : '<span class="gp-breakdown-def is-empty">（无释义）</span>';
      const fence = n.fenceDesc ? '<span class="gp-breakdown-fence">{ } ' + esc(n.fenceDesc.slice(0, 120)) + '</span>' : '';
      return '<span class="gp-breakdown-line ' + cls + '"><span class="gp-breakdown-glyph">' + glyph + '</span>' +
        gpBreakdownCapHtml(n, D) + def + cnt + fence + '</span>';
    };
    const branchHtml = (node, depth) => {
      if (!node || !node.node) return '';
      const kids = (node.children || []).map((c) => branchHtml(c, depth + 1)).join('');
      return '<li class="gp-breakdown-node" data-term="' + esc(node.node.term) + '">' +
        lineHtml(node.node, depth <= 0 ? '└─' : '  └─', 'is-child') +
        (kids ? '<ul class="gp-breakdown-tree gp-breakdown-children">' + kids + '</ul>' : '') + '</li>';
    };
    if (!t.found) {
      return '<div class="gp-include-missing" role="status">找不到 TERM「' + esc(t.term || '') +
        '」的定义。语法：<code>[[术语:释义:领域:发行:父阶]]</code>；父阶写在第 5 栏。</div>';
    }
    const anc = (t.ancestors || []).map((n) => '<li class="gp-breakdown-node is-ancestor" data-term="' +
      esc(n.term) + '">' + lineHtml(n, '⬆', 'is-ancestor') + '</li>').join('');
    const kids = (t.children || []).map((c) => branchHtml(c, 0)).join('');
    return '<ul class="gp-breakdown-tree">' +
      (anc ? '<li class="gp-breakdown-group-label">⬆ 父链</li>' + anc : '') +
      '<li class="gp-breakdown-node is-root" data-term="' + esc(t.self.term) + '">' +
        lineHtml(t.self, '🌳', 'is-root') +
        (kids ? '<ul class="gp-breakdown-tree gp-breakdown-children">' + kids + '</ul>' : '') + '</li>' +
      (kids ? '' : '<li class="gp-breakdown-empty">「' + esc(t.self.term) + '」目前没有子节点（没有任何术语把第 5 栏写成它）。</li>') +
      '</ul>';
  }
  function gpGpBreakdownBoxHtml(tree, directive, showCount, folded, showDirective, D) {
    const esc = (s) => (D && typeof D.esc === 'function') ? D.esc(s) : String(s == null ? '' : s);
    const showDir = showDirective !== false;
    const t = tree || {};
    const total = (t.ancestors || []).length + 1 + (t.children || []).length;
    const filterBar = '<div class="gp-list-filter-bar">' + gpFilterInputHtml(D, 'TERM', 'data-gp-temp-param="term" aria-label="临时更换 TERM 重算关系树（不写入文件）" placeholder="输入 TERM 重算关系树（不写入文件）" value="' + esc(t.term || '') + '"') +
      gpSchemaToggles(D, 'breakdown', { showCount: !!showCount, showDirective: showDir, folded: !!folded }) +
      '<span class="gp-list-filter-count">' + total + '/' + total + '</span></div>';
    const fold = gpGpFoldControlHtml(folded, showDir);
    const legend = '<legend class="gp-include-label">' + fold +
      '<span class="gp-include-badge is-term" title="术语关系树（父阶双向递归）">\u{1F4D6}</span>术语关系树 <span class="gp-name-list-total"' + (showCount ? '' : ' hidden') + '>' + total + '</span></legend>';
    const dirHtml = '<div class="gp-include-directive">' + esc(gpGpMacroDisplayDirective(directive || '')) + '</div>' + gpGpExecDirectiveHtml(showDir, gpGpMacroDisplayDirective(directive || ''));
    return '<fieldset class="gp-include-box gp-name-list-box gp-breakdown-box" data-gp-breakdown="' + esc(t.term || '') + '">' +
      legend + dirHtml + gpGpDrawerHtml(filterBar) + '<div class="gp-include-body">' + gpBreakdownTreeHtml(t, showCount, D) + '</div></fieldset>';
  }
  function gpGpBreakdownRerender(box, term, D) {
    if (!box) return;
    const q = String(term == null ? '' : term).trim();
    const tree = gpBuildTermBreakdown(q, D);
    box.setAttribute('data-gp-breakdown', q);
    const body = box.querySelector ? box.querySelector('.gp-include-body') : null;
    const showCount = gpGpDrawerBool(box, 'showCount');
    if (body) body.innerHTML = gpBreakdownTreeHtml(tree, showCount, D);
    const total = (tree.ancestors || []).length + 1 + (tree.children || []).length;
    const cnt = box.querySelector ? box.querySelector('.gp-list-filter-count') : null;
    if (cnt) cnt.textContent = total + '/' + total;
    const sum = box.querySelector ? box.querySelector('.gp-name-list-total') : null;
    if (sum) sum.textContent = String(total);
    gpGpDrawerSync(box);
  }
  function gpExpandGpBreakdown(text, renderInsert, D) {
    const src = String(text == null ? '' : text);
    if (!GP_BREAKDOWN_RE_ANY.test(src)) return src;
    return src.replace(GP_BREAKDOWN_RE_ONE, (m) => {
      const p = gpParseBreakdownToken(m);
      return renderInsert(gpBuildTermBreakdown(p.term, D), gpWhereuseCleanDirective(m, p.term), p.showCount, p.folded, p.showDirective);
    });
  }
  function gpWhereuseListHtml(term, hits, esc, kind) {
    const entries = hits || [];
    const k = String(kind || 'TERM').toUpperCase();
    const isName = k === 'NAME';
    const isText = k === 'TEXT';
    const missing = '<div class="gp-include-missing" role="status">' +
      (isText ? '找不到符合 TEXT「' + esc(term) + '」的文本内容。'
        : isName ? '找不到符合 NAME「' + esc(term) + '」的围栏小事件群。'
        : '找不到 TERM「' + esc(term) + '」在档案中的出现位置。') + '</div>';
    return entries.length
      ? '<ul class="gp-name-list gp-whereuse-list">' + entries.map((it, idx) => {
          const who = String(it.title || '(无标题)') + (it.date ? ' · ' + it.date : '');
          const where = isName ? ('便利贴/日程事件 起始第 ' + ((+it.line || 0) + 1) + ' 行')
            : (it.kind === 'title' ? '标题' : '便利贴/日程事件 第 ' + ((+it.line || 0) + 1) + ' 行');
          return '<li data-list-item-name="' + esc(who + ' ' + it.text) + '" data-hit-idx="' + idx + '">' +
            '<span class="gp-whereuse-seq">' + (idx + 1) + '.</span>' +
            '<span class="gp-whereuse-meta">' + esc(where) + '</span> ' +
            '<span class="gp-whereuse-who">' + gpWhereuseHighlight(who, term, esc) + '</span>' +
            '<span class="gp-whereuse-text">' + gpWhereuseHighlight(it.text, term, esc) + '</span>' +
            '<button type="button" class="gp-whereuse-go" data-hit-idx="' + idx + '" title="定位到此处">定位</button></li>';
        }).join('') + '</ul>'
      : missing;
  }
  function gpGpWhereuseBoxHtml(term, hits, showCount, directive, folded, showDirective, boxNo, D, kind) {
    const esc = (s) => (D && typeof D.esc === 'function') ? D.esc(s) : String(s == null ? '' : s);
    const showDir = showDirective !== false;
    const initCount = (hits || []).length;
    const k = String(kind || 'TERM').toUpperCase();
    const isName = k === 'NAME';
    const isText = k === 'TEXT';
    const placeholder = isName ? '输入 NAME 重新查找围栏小事件群名称（不写入文件）'
      : isText ? '输入 TEXT 重新查找文本位置（不写入文件）'
      : '输入 TERM 重新查找位置（不写入文件）';
    const ariaLabel = isName ? '临时更换 NAME 重新查找围栏名称'
      : isText ? '临时更换 TEXT 重新查找'
      : '临时更换 TERM 重新查找';
    const filterBar = '<div class="gp-list-filter-bar">' + gpFilterInputHtml(D, isName ? 'NAME' : isText ? '' : 'TERM', 'data-gp-temp-param="' + (isName ? 'name' : isText ? 'text' : 'term') + '" aria-label="' + ariaLabel + '" placeholder="' + placeholder + '" value="' + esc(term || '') + '"') +
      gpSchemaToggles(D, 'whereuse', { showCount: !!showCount, showDirective: showDir, folded: !!folded }) +
      '<span class="gp-list-filter-count">' + initCount + '/' + initCount + '</span></div>';
    const body = gpWhereuseListHtml(term, hits, esc, k);
    const fold = gpGpFoldControlHtml(folded, showDir);
    const legendTitle = isName ? '围栏小事件群名称清单' : isText ? '文本内容位置清单' : '文字出现位置清单';
    const legend = '<legend class="gp-include-label">' + fold +
      '<span class="gp-include-badge is-whereuse' + (isName ? ' gp-brace-mark' : '') + '" title="' + legendTitle + '">' + (isName ? '{ }' : '\u{1F4CD}') + '</span>' +
      (isName ? '名称清单' : isText ? '文本位置' : '使用位置') + ' <span class="gp-name-list-total"' + (showCount ? '' : ' hidden') + '>' + initCount + '</span></legend>';
    const fieldsetClass = 'gp-include-box gp-name-list-box gp-whereuse-box' + (isName ? ' is-whereuse-name' : '');
    return '<fieldset class="' + fieldsetClass + '" data-gp-whereuse="' + esc(term) + '" data-gp-whereuse-kind="' + k + '" data-gp-whereuse-box="' + (+boxNo || 0) + '">' +
      legend + '<div class="gp-include-directive">' + esc(gpGpMacroDisplayDirective(directive || '')) + '</div>' +
      gpGpExecDirectiveHtml(showDir, gpGpMacroDisplayDirective(directive || '')) + gpGpDrawerHtml(filterBar) + '<div class="gp-include-body">' + body + '</div></fieldset>';
  }
  function gpWhereuseJson(obj) {
    return JSON.stringify(obj || {}).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }
  function gpWhereusePayload(byBox, D) {
    // corpus 让便利贴窗（没有全量事件）能就地重搜 TERM；hits 仍是点击定位的位置来源。
    // ★ 2026-12-28：每条 hit 的 anchor.gpManualLines 原本都复制整份事件行数组（468 条 × ~11K = 5.2M），
    //   改为按 uid 去重到 linesByUid，读取时回填，语义不变、DOM 大幅缩小。
    const corpus = gpWhereuseCorpusFromEvents((D && D.gpEvents) || []);
    const linesByUid = {};
    const hits = {};
    Object.keys(byBox || {}).forEach((k) => {
      hits[k] = (byBox[k] || []).map((h) => {
        const a = h && h.anchor;
        if (!a || !Array.isArray(a.gpManualLines)) return h;
        const ref = String(h.uid || ((h.title || '') + '|' + (h.date || '')));
        if (!linesByUid[ref]) linesByUid[ref] = a.gpManualLines;
        const na = Object.assign({}, a);
        delete na.gpManualLines;
        na.gpManualLinesRef = ref;
        return Object.assign({}, h, { anchor: na });
      });
    });
    return '<span hidden data-gp-whereuse-hits="' + gpWhereuseJson({ hits: hits, corpus: corpus, linesByUid: linesByUid }) + '"></span>';
  }
  function gpWhereuseRehydrateLines(o) {
    const ref = o && o.linesByUid;
    if (!ref || !o.hits) return o;
    Object.keys(o.hits).forEach((k) => {
      (o.hits[k] || []).forEach((h) => {
        const a = h && h.anchor;
        if (a && a.gpManualLinesRef && Array.isArray(ref[a.gpManualLinesRef])) {
          a.gpManualLines = ref[a.gpManualLinesRef];
        }
      });
    });
    return o;
  }
  function gpWhereuseHitsRead() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return { hits: {}, corpus: [] };
    const merged = { hits: {}, corpus: [] };
    Array.prototype.forEach.call(document.querySelectorAll('[data-gp-whereuse-hits]'), (el) => {
      try {
        const o = gpWhereuseRehydrateLines(JSON.parse(el.getAttribute('data-gp-whereuse-hits') || '{}'));
        const h = (o && o.hits) ? o.hits : o;   // 兼容旧格式（整个 JSON 就是 hits map）
        Object.keys(h || {}).forEach((k) => { merged.hits[k] = h[k]; });
        if (Array.isArray(o.corpus) && o.corpus.length) merged.corpus = o.corpus;
      } catch (_) {}
    });
    return merged;
  }
  function gpWhereusePayloadUpdate(box, hits) {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    const boxNo = +box.getAttribute('data-gp-whereuse-box') || 0;
    Array.prototype.forEach.call(document.querySelectorAll('[data-gp-whereuse-hits]'), (el) => {
      try {
        let o = JSON.parse(el.getAttribute('data-gp-whereuse-hits') || '{}');
        if (!o.hits) o = { hits: o, corpus: [] };
        if (!o.hits[boxNo]) return;
        o.hits[boxNo] = hits;
        // ★ setAttribute 写的是属性值，DOM 不再解码实体；⛔不能套 gpWhereuseJson（那是拼 HTML 字符串用的，
        //   会把 " 转 &quot; → 下次 getAttribute+JSON.parse 抛错 → 整份 corpus 被丢弃，清空输入后重搜全 0）。
        el.setAttribute('data-gp-whereuse-hits', JSON.stringify(o));
      } catch (_) {}
    });
  }
  // 输入新 TERM → 本地重搜 → 只替换清单正文（折叠态、抽屉位置都不受影响）。
  function gpWhereuseRerender(box, term, D) {
    if (!box) return;
    const q = String(term == null ? '' : term).trim();
    const kind = String(box.getAttribute && box.getAttribute('data-gp-whereuse-kind') || 'TERM').toUpperCase();
    const isName = kind === 'NAME';
    const isText = kind === 'TEXT';
    const hits = isText ? gpWhereuseTextSearchCorpus(gpWhereuseHitsRead().corpus, q)
      : isName ? gpWhereuseNameSearchCorpus(gpWhereuseHitsRead().corpus, q)
      : gpWhereuseSearchCorpus(gpWhereuseHitsRead().corpus, q);
    // ★ 点击定位优先读这里（重搜后的最新结果）；payload 只作翻页前的持久来源。
    box.__whereuseHits = hits;
    box.setAttribute('data-gp-whereuse', q);
    const esc = (s) => (D && typeof D.esc === 'function') ? D.esc(s) : String(s == null ? '' : s);
    const body = box.querySelector ? box.querySelector('.gp-include-body') : null;
    if (body) body.innerHTML = gpWhereuseListHtml(q, hits, esc, kind);
    const cnt = box.querySelector ? box.querySelector('.gp-list-filter-count') : null;
    if (cnt) cnt.textContent = hits.length + '/' + hits.length;
    const total = box.querySelector ? box.querySelector('.gp-name-list-total') : null;
    if (total) total.textContent = String(hits.length);
    gpWhereusePayloadUpdate(box, hits);
    gpGpDrawerSync(box);
  }
  // ========== 🆕 2026-11-25：{whereuse NAME="..."} 围栏小事件群名称清单（VIEW 引擎） ==========
  function gpWhereuseNameReadName(s) { return gpWhereuseReadQuoted(s, 'NAME'); }
  // ★ NAME 值的 * 可能被 markdown 渲染成 <em>/<strong> → 还原成 * / **（保留万用字元语义）。
  function gpWhereuseNameCleanName(v) {
    let s = String(v == null ? '' : v).trim();
    if (!s || !/[<>]/.test(s)) return s;
    s = s.replace(/<\s*(em|i)\b[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi, '*$2*');
    s = s.replace(/<\s*(strong|b)\b[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi, '**$2**');
    s = s.replace(/<br\s*\/?>/gi, ' ');
    s = s.replace(/<[^>]*>/g, '').replace(/<[^>]*$/g, '');
    s = s.replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');
    return s.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  }
  function gpWhereuseNameCleanDirective(m, name) {
    return String(m).replace(/(\bNAME\s*=\s*)"[^"\n]*"/i, '$1"' + name + '"')
      .replace(/(\bNAME\s*=\s*)'[^'\n]*'/i, "$1'" + name + "'")
      .replace(/(\bNAME\s*=\s*)“[^”\n]*”/i, '$1“' + name + '”');
  }
  function gpParseWhereuseNameToken(token) {
    const s = String(token == null ? '' : token);
    const readVal = (key) => {
      const m = s.match(new RegExp('(?:^|\\s)' + key + '\\s*=\\s*(?:"([^"\\n]*)"|\'([^\'\\n]*)\'|“([^”\\n]*)”|‘([^’\\n]*)’|([^\\s}]+))', 'i'));
      if (!m) return '';
      for (let i = 1; i < m.length; i++) if (m[i] != null) return String(m[i]).trim();
      return '';
    };
    const bool = (key) => {
      const v = readVal(key).toLowerCase();
      return v === 'true' || v === 'on' || v === '1' || v === 'yes';
    };
    const sd = readVal('showDirective');
    const name = gpWhereuseNameReadName(s) || readVal('NAME');
    return { name: gpWhereuseNameCleanName(name),
      showCount: bool('showCount'), folded: bool('folded'),
      showDirective: sd ? bool('showDirective') : null };
  }
  // ★ NAME 候选：独立引用 {NAME="X"} / {NAME='X'} / {NAME=X} → 取 NAME 属性值。
  //   ⛔围栏 open 行 '{gpJ|NAME="X"}' 里的 NAME 不算（那是围栏定义，不是「使用」围栏）。
  function gpWhereuseNameHit(text, pattern) {
    const s = String(text == null ? '' : text);
    const cands = [];
    s.replace(/\{[ \t]*NAME[ \t]*=[ \t]*([^{}\n]*?)[ \t]*\}/g, (m, rawVal) => {
      const nm = gpQuotedVal(rawVal);
      if (nm) cands.push(nm);
      return m;
    });
    if (!cands.length) return false;
    return cands.some((c) => gpGpNamePatternHit(c, pattern));
  }
  function gpWhereuseNameSearchCorpus(corpus, namePattern) {
    const q = String(namePattern == null ? '' : namePattern).trim();
    if (!q) return [];
    const out = [];
    (Array.isArray(corpus) ? corpus : []).forEach((ev) => {
      if (!ev) return;
      const uid = String(ev.uid || ''), title = String(ev.title || ''), date = String(ev.date || '');
      const push = (anchor, text, kind, line) => out.push({
        uid: uid, title: title, date: date, anchor: anchor, text: text, kind: kind, line: line
      });
      if (gpWhereuseNameHit(title, q)) push({ kind: 'card' }, title.slice(0, 200), 'title', -1);
      (Array.isArray(ev.lines) ? ev.lines : []).forEach((raw, i) => {
        if (!gpWhereuseNameHit(raw, q)) return;
        const m = raw.match(/\{[ \t]*NAME[ \t]*=[ \t]*([^{}\n]*?)[ \t]*\}/);
        const hitName = m ? gpQuotedVal(m[1]) : '';
        push({ kind: 'block', start: i, end: i, name: hitName, line: i, focus: 'content' },
          raw.trim().slice(0, 200), 'fence', i);
      });
    });
    return out;
  }
  // ========== 🆕 2026-11-26：{whereuse TEXT="..."} 任意文本内容搜索（VIEW 引擎） ==========
  // 语义：列出所有包含搜索词（万用字元 *）的**任意文本行**——⛔不需要 [[TERM]] 或 {NAME=} 等标记。
  function gpWhereuseTextReadText(s) { return gpWhereuseReadQuoted(s, 'TEXT'); }
  function gpWhereuseTextCleanText(v) {
    let s = String(v == null ? '' : v).trim();
    if (!s || !/[<>]/.test(s)) return s;
    s = s.replace(/<\s*(em|i)\b[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi, '*$2*');
    s = s.replace(/<\s*(strong|b)\b[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi, '**$2**');
    s = s.replace(/<br\s*\/?>/gi, ' ');
    s = s.replace(/<[^>]*>/g, '').replace(/<[^>]*$/g, '');
    s = s.replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');
    return s.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  }
  function gpWhereuseTextCleanDirective(m, text) {
    return String(m).replace(/(\bTEXT\s*=\s*)"[^"\n]*"/i, '$1"' + text + '"')
      .replace(/(\bTEXT\s*=\s*)'[^'\n]*'/i, "$1'" + text + "'")
      .replace(/(\bTEXT\s*=\s*)“[^”\n]*”/i, '$1“' + text + '”');
  }
  function gpParseWhereuseTextToken(token) {
    const s = String(token == null ? '' : token);
    const readVal = (key) => {
      const m = s.match(new RegExp('(?:^|\\s)' + key + '\\s*=\\s*(?:"([^"\\n]*)"|\'([^\'\\n]*)\'|“([^”\\n]*)”|‘([^’\\n]*)’|([^\\s}]+))', 'i'));
      if (!m) return '';
      for (let i = 1; i < m.length; i++) if (m[i] != null) return String(m[i]).trim();
      return '';
    };
    const bool = (key) => {
      const v = readVal(key).toLowerCase();
      return v === 'true' || v === 'on' || v === '1' || v === 'yes';
    };
    const sd = readVal('showDirective');
    const text = gpWhereuseTextReadText(s) || readVal('TEXT');
    return { text: gpWhereuseTextCleanText(text),
      showCount: bool('showCount'), folded: bool('folded'),
      showDirective: sd ? bool('showDirective') : null };
  }
  function gpWhereuseTextHit(text, pattern) {
    return gpGpNamePatternHit(text, pattern);
  }
  function gpWhereuseTextSearchCorpus(corpus, textPattern) {
    const q = String(textPattern == null ? '' : textPattern).trim();
    if (!q) return [];
    const out = [];
    (Array.isArray(corpus) ? corpus : []).forEach((ev) => {
      if (!ev) return;
      const uid = String(ev.uid || ''), title = String(ev.title || ''), date = String(ev.date || '');
      const push = (anchor, text, kind, line) => out.push({
        uid: uid, title: title, date: date, anchor: anchor, text: text, kind: kind, line: line
      });
      if (gpWhereuseTextHit(title, q)) push({ kind: 'card' }, title.slice(0, GP_WHEREUSE_TEXT_MAX), 'title', -1);
      (Array.isArray(ev.lines) ? ev.lines : []).forEach((raw, i) => {
        if (!gpWhereuseTextHit(raw, q)) return;
        const text = String(raw).replace(/^\s*(?:[-*+]\s+\[[ xX]\]\s?|[-*+]\s+|#{1,6}\s+)/, '').trim().slice(0, GP_WHEREUSE_TEXT_MAX);
        const fence = (Array.isArray(ev.fences) ? ev.fences : []).find((r) => i > r.start && i < r.end);
        if (fence) push({ kind: 'block', start: fence.start, end: fence.end,
          name: String(fence.name || '').trim(), line: i, text: text, focus: 'content' }, text, 'fence', i);
        else push({ kind: 'check', line: i, text: text, focus: 'content' }, text, 'line', i);
      });
    });
    return out;
  }
  // ========== 🆕 2026-11-20：{list NAME} 具名围栏名称清单（共享 VIEW 引擎，与桌面/LITE 同口径） ==========
  //   · 数据源：从 D.gpIncludeIndex 的 key 重建（key 即围栏 NAME 小写；排除 'term:' 前缀）。
  //     若 index 因无 {include} 语法未建，则回退按本次 events 扫围栏 NAME。
  // 🆕 2026-12-09：{list SCHEDULE} 与 {list STICKY} 通用（同一份日程清单）。
  const GP_LIST_RE_ANY = /\{list\s+(?:NAME|SCHEDULE|STICKY)\b[^}]*\}/i;
  const GP_LIST_RE_ONE = /\{list\s+(?:NAME|SCHEDULE|STICKY)\b[^}]*\}/gi;
  // 🆕 2026-12-09：日程清单「原文头字」——写回/重置时保留用户写法（SCHEDULE 或 STICKY）。
  function gpScheduleHeadWord(box, directiveText) {
    const attr = String((box && box.getAttribute && box.getAttribute('data-gp-list-head')) || '').toUpperCase();
    if (attr === 'STICKY' || attr === 'SCHEDULE') return attr;
    const src = directiveText != null ? String(directiveText)
      : String((((box && box.querySelector) ? box.querySelector('.gp-include-directive') : null) || {}).textContent || '');
    return /\{\s*list\s+STICKY\b/i.test(src) ? 'STICKY' : 'SCHEDULE';
  }
  function gpParseListToken(token, listKey) {
    const s = String(token == null ? '' : token);
    const key = listKey || ((s.match(/\{list\s+(NAME|SCHEDULE|STICKY)\b/i) || [])[1] || 'NAME').toUpperCase();
    const readVal = (m) => {
      if (!m) return '';
      for (let i = 1; i < m.length; i++) if (m[i] != null) return String(m[i]).trim();
      return '';
    };
    const boolTri = (key) => {
      const m = s.match(new RegExp('(?:^|\\s)' + key + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|“([^”]*)”|‘([^’]*)’|([^\\s}]+))', 'i'));
      if (!m) return null;
      const v = readVal(m).toLowerCase();
      return v === 'true' || v === 'on' || v === '1' || v === 'yes';
    };
    // NAME="…"：万用字元查询（* 通配任意字符）。无 NAME= 时为空＝列全部。
    const pattern = readVal(s.match(new RegExp('(?:^|\\s)' + key + '\\s*=\\s*(?:"([^"\\n]*)"|\'([^\'\\n]*)\'|“([^”\\n]*)”|‘([^’\\n]*)’|([^\\s}]+))', 'i')));
    // 🆕 2026-11-22：{pmenu TERM all=true} → 列出全部术语（含只有 [[term]] 无围栏者）。
    // 🆕 2026-11-29：{list TERM onlyFenced=true} → 只列有 TERM= 围栏详细说明的术语。
    return { showCount: boolTri('showCount') === true, folded: boolTri('folded'), pattern,
      all: boolTri('all') === true, showDirective: boolTri('showDirective'),
      onlyFenced: boolTri('onlyFenced') === true, onlySticky: boolTri('onlySticky') === true,
      toMenu: boolTri('toMenu') === true };
  }
  // 万用字元匹配（list/pmenu 共用）：无 * 完全符合；*X* 包含；*X 结尾；X* 开头；大小写不敏感。
  function gpGpNamePatternHit(name, pattern) {
    if (!pattern) return true;
    const hay = String(name == null ? '' : name).toLowerCase();
    const needle = String(pattern).toLowerCase();
    if (needle.indexOf('*') < 0) return hay === needle;
    const parts = needle.split('*');
    if (!parts.some((x) => x !== '')) return true;
    let pos = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) continue;
      const at = hay.indexOf(part, pos);
      if (at < 0) return false;
      if (i === 0 && parts[0] !== '' && at !== 0) return false;
      pos = at + part.length;
    }
    if (parts[parts.length - 1] !== '') return pos === hay.length;
    return true;
  }
  function gpSchedulePatternHit(title, date, src, pattern) {
    const q = String(pattern == null ? '' : pattern).trim();
    if (!q) return true;
    if (q.indexOf('*') >= 0) return gpGpNamePatternHit([title, date, src].join(' '), q);
    const needle = q.toLowerCase();
    return String(title || '').toLowerCase() === needle || String(date || '').toLowerCase() === needle ||
      String(src || '').toLowerCase() === needle;
  }
  // list/pmenu 命中 0 笔时写清楚讯息（与 include 找不到同口径）
  function gpGpListMissingHtml(kind, pattern, D) {
    const label = kind === 'schedule' ? '日程' : (kind === 'term' ? '术语' : (kind === 'pmenu-term' ? '术语详细说明' : '围栏名称'));
    const p = pattern ? '「' + D.esc(pattern) + '」' : '';
    return '<div class="gp-include-missing" role="status">找不到符合' + p + '的' + label + '：没有可显示的内容。</div>';
  }
  // 🆕 {gpG8}：list NAME/TERM 临时过滤——只切 li.hidden / 计数，⛔不写 .md、不写 store。
  function gpApplyListFilter(box, userKw, onlyFenced, onlySticky) {
    const list = box && box.querySelector ? box.querySelector('.gp-name-list') : null;
    if (!list || !list.children) return;
    // 🆕 当前指令驱动：临时 pattern 是关键字条件；清空＝不按关键字收窄。
    //   ★ 2026-11-29：onlyFenced 是独立的第二道条件（只列有 TERM= 围栏详细说明者），
    //     靠 li 的 data-gp-has-fence 判断；与 pattern 取 AND。
    const kw = String(userKw == null ? '' : userKw).trim();
    const isScheduleList = box.classList && box.classList.contains('gp-schedule-list-box');
    let shown = 0, total = 0;
    for (let i = 0; i < list.children.length; i++) {
      const li = list.children[i];
      const nm = String((li.getAttribute && (li.getAttribute('data-list-filter-text') || li.getAttribute('data-list-item-name'))) || '');
      if (!nm) continue;
      total++;
      const hasFence = !!(li.getAttribute && li.getAttribute('data-gp-has-fence') === '1');
      const hasSticky = !!(li.getAttribute && li.getAttribute('data-gp-has-sticky') === '1');
      const scheduleHit = isScheduleList
        ? gpSchedulePatternHit(li.getAttribute('data-list-item-name'), li.getAttribute('data-list-item-date'), li.getAttribute('data-list-item-src'), kw)
        : (!kw || gpGpNamePatternHit(nm, kw));
      const visible = scheduleHit && (!onlyFenced || hasFence) && (!onlySticky || hasSticky);
      li.hidden = !visible;
      if (visible) {
        shown++;
        if (isScheduleList) {
          const seq = li.querySelector('.gp-schedule-seq');
          if (seq) seq.textContent = shown + '.';
        }
      }
    }
    const cnt = box.querySelector ? box.querySelector('.gp-list-filter-count') : null;
    if (cnt) cnt.textContent = shown + '/' + total;
  }
  function gpFilterGpNameList(list, pattern) {
    if (!pattern) return list;
    const out = new Map();
    list.forEach((v, k) => { if (gpGpNamePatternHit(v.name, pattern)) out.set(k, v); });
    return out;
  }
  function gpCollectGpNameList(D) {
    const out = new Map();
    // 统一按本次 events 扫围栏 NAME（{gpJ} 无 NAME 自动跳过），拿到正确大小写名称与同名计数。
    const events = (D && D.gpEvents) || [];
    (Array.isArray(events) ? events : []).forEach((ev) => {
      if (!ev || !ev.notes) return;
      const lines = String(ev.notes).replace(/\r\n/g, '\n').split('\n');
      const scan = gpFenceScan(lines);
      (scan.ranges || []).forEach((r) => {
        const a = extractGpAttrsLocal(lines[r.start] || '');
        const nm = String((a && a.name) || '').trim();
        if (!nm) return;
        const key = nm.toLowerCase();
        const hit = out.get(key);
        if (hit) { hit.count++; hit.name = nm; }
        else out.set(key, { name: nm, count: 1 });
      });
    });
    return out;
  }
  // 🆕 2026-12-25：{list NAME=... toMenu=true} 包装成 {menu ...}（与桌面 tl / LITE cal 同口径）。
  //   ★ 默认不转！仅显式 toMenu=true 才转；原文⛔不改，复用 menu 引擎与便利贴右键定位/独立窗体。
  function gpMenuQuoteName(s) {
    const str = String(s == null ? '' : s);
    const qs = ['"', "'", '\u201C', '\u2018'];
    for (let i = 0; i < qs.length; i++) {
      const q = qs[i];
      if (str.indexOf(q) < 0) return q + str + (q === '\u201C' ? '\u201D' : q === '\u2018' ? '\u2019' : q);
    }
    return null;
  }
  function gpScanListNameTokens(text) {
    const s = String(text == null ? '' : text);
    const head = /\{\s*list\s+NAME\b/i;
    const menuSpans = gpScanMenuTokens(s).map((t) => [t.index, t.end]);
    const out = [];
    let from = 0;
    for (;;) {
      const m = head.exec(s.slice(from));
      if (!m) break;
      const start = from + m.index;
      let depth = 0, i = start, quote = '';
      for (; i < s.length; i++) {
        const c = s[i];
        if (quote) { if (c === quote) quote = ''; continue; }
        if (c === '"' || c === "'" || c === '\u201C' || c === '\u2018') {
          quote = (c === '\u201C') ? '\u201D' : (c === '\u2018') ? '\u2019' : c;
          continue;
        }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) { i++; break; } }
      }
      if (i <= start) break;
      if (!menuSpans.some((sp) => start >= sp[0] && start < sp[1])) {
        out.push({ token: s.slice(start, i), index: start, end: i });
      }
      from = i;
    }
    return out;
  }
  function gpListNameToMenuTokens(text, D) {
    const s = String(text == null ? '' : text);
    const tokens = gpScanListNameTokens(s);
    if (!tokens.length) return s;
    const all = gpCollectGpNameList(D);
    let out = s;
    for (let k = tokens.length - 1; k >= 0; k--) {
      const t = tokens[k];
      const p = gpParseListToken(t.token, 'NAME');
      if (!p.toMenu) continue;
      const names = Array.from(gpFilterGpNameList(all, p.pattern).values())
        .map((it) => it.name).filter(Boolean);
      if (!names.length) continue;
      const parts = [];
      let bad = false;
      for (let i = 0; i < names.length; i++) {
        const q = gpMenuQuoteName(names[i]);
        if (!q) { bad = true; break; }
        parts.push(q + '={include NAME=' + q + '}');
      }
      if (bad) continue;
      const showDir = p.showDirective === false ? 'false' : 'true';
      const folded = p.folded === true ? 'true' : 'false';
      // ★ 原 {list ... toMenu=true} 原文随 menu token 传递，结果框抽屉仍以 list 为准。
      out = out.slice(0, t.index) + '{menu ' + parts.join(' ') +
        ' showDirective=' + showDir + ' folded=' + folded +
        ' gpListSource="' + encodeURIComponent(t.token) + '" }' + out.slice(t.end);
    }
    return out;
  }
  function gpNameListBoxHtml(list, showCount, directive, folded, D, pattern, showDirective) {
    const showDir = showDirective !== false;
    const entries = Array.from(list.values());
    const initCount = entries.filter((it) => gpGpNamePatternHit(it.name, pattern)).length;
    const isNameList = /\{\s*list\s+NAME\b/i.test(String(directive || ''));
    const toMenu = isNameList && gpParseListToken(directive, 'NAME').toMenu;
    const filterBar = '<div class="gp-list-filter-bar">' + gpFilterInputHtml(D, 'NAME', 'data-gp-temp-param="pattern" aria-label="临时关键字过滤" placeholder="输入关键字过滤（可用 * 通配，不写入文件）" value="' + D.esc(pattern || '') + '"') +
      gpSchemaToggles(D, 'list:NAME', { showCount: !!showCount, toMenu: !!toMenu, showDirective: showDir, folded: !!folded }, isNameList ? null : ['toMenu']) +
      '<span class="gp-list-filter-count">' + initCount + '/' + entries.length + '</span></div>';
    const body = (initCount
      ? '<ul class="gp-name-list">' + entries.map((it) => {
          const cnt = ' <span class="gp-name-list-count"' + (showCount ? '' : ' hidden') + '>(' + it.count + ')</span>';
          const hide = gpGpNamePatternHit(it.name, pattern) ? '' : ' hidden';
          return '<li' + hide + ' data-list-item-name="' + D.esc(it.name) + '"><span class="gp-name-ref" data-gp-name-ref="' + D.esc(it.name) + '"' +
            ' title="跳转到围栏：' + D.esc(it.name) + '"><span class="gp-brace-mark">{ }</span> ' + D.esc(it.name) + '</span>' + cnt + '</li>';
        }).join('') + '</ul>'
      : gpGpListMissingHtml('name', pattern, D));
    const fold = gpGpFoldControlHtml(folded, showDir);
    const legend = '<legend class="gp-include-label">' + fold + '<span class="gp-include-badge is-name" title="具名围栏清单"><span class="gp-brace-mark">{ }</span></span>围栏名称清单 <span class="gp-name-list-total"' + (showCount ? '' : ' hidden') + '>' + initCount + '</span></legend>';
    const dirHtml = '<div class="gp-include-directive">' + D.esc(gpGpMacroDisplayDirective(directive || '')) + '</div>' + gpGpExecDirectiveHtml(showDir, gpGpMacroDisplayDirective(directive || ''));
    return '<fieldset class="gp-include-box gp-name-list-box" data-gp-name-list="1"' +
      ' data-gp-list-pattern="' + D.esc(pattern || '') + '">' + legend + dirHtml + gpGpDrawerHtml(filterBar) + '<div class="gp-include-body">' + body + '</div></fieldset>';
  }
  function gpCollectScheduleList(D) {
    const counts = new Map(), positions = new Map(), rows = [];
    (D && Array.isArray(D.gpEvents) ? D.gpEvents : []).forEach((ev) => {
      if (!ev || !ev.uid || !String(ev.title || '').trim() || !String(ev.date || '')) return;
      const title = String(ev.title || '').replace(/<\/?[A-Za-z][^>]*>/g, '').replace(/^\s*#{1,6}\s+/, '').trim();
      const date = String(ev.date || '');
      if (!title) return;
      const key = title.toLowerCase() + '\u0000' + date;
      const stickyCount = Math.max(0, parseInt(ev.sticky, 10) || 0);
      const isTempSticky = typeof tlIsTempSticky === 'function' && tlIsTempSticky(ev.uid);
      rows.push({ uid: String(ev.uid), title, date, src: String(ev.src || ''),
        sticky: stickyCount || (isTempSticky ? 1 : 0), duplicateKey: key });
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || {};
    if (typeof S.appendViewScheduleRows === 'function') {
      const viewNotes = (D && Array.isArray(D.gpViewNotes)) ? D.gpViewNotes
        : ((typeof window !== 'undefined' && Array.isArray(window.gpViewCatalogCache)) ? window.gpViewCatalogCache : []);
      const selfKey = (D && D.gpViewExcludeKey) || (typeof window !== 'undefined' ? window.gpViewSelfKey : '') || '';
      S.appendViewScheduleRows(rows, viewNotes, selfKey, counts);
    }
    // ★ 2026-12-29：同名分组 + 组内日期降序（排序后再算同名同日第 N/M 项，编号与显示顺序一致）。
    const sorted = (typeof window !== 'undefined' && window.GpDirectiveSchema &&
      typeof window.GpDirectiveSchema.sortScheduleRows === 'function')
      ? window.GpDirectiveSchema.sortScheduleRows(rows) : rows;
    sorted.forEach((row) => {
      row.ordinal = (positions.get(row.duplicateKey) || 0) + 1;
      positions.set(row.duplicateKey, row.ordinal);
      row.duplicateCount = counts.get(row.duplicateKey) || 1;
    });
    return sorted;
  }
  function gpScheduleListBoxHtml(rows, showCount, directive, folded, D, pattern, showDirective, onlySticky) {
    const showDir = showDirective !== false;
    const headWord = gpScheduleHeadWord(null, directive);
    const toMenu = gpParseListToken(directive, headWord).toMenu === true;
    const visibleCount = rows.filter((it) => gpSchedulePatternHit(it.title, it.isView ? 'VIEW' : it.date, it.src, pattern) && (!onlySticky || it.sticky > 0)).length;
    const menuItems = toMenu ? gpScheduleMenuItems(rows, pattern, onlySticky, D) : null;
    const filterBar = '<div class="gp-list-filter-bar">' + gpFilterInputHtml(D, 'SCHEDULE', 'data-gp-temp-param="pattern" aria-label="临时关键字过滤" placeholder="输入名称、日期或来源过滤（可用 * 通配）" value="' + D.esc(pattern || '') + '"') +
      gpSchemaToggles(D, 'list:SCHEDULE', { onlySticky: onlySticky, showCount: showCount, toMenu: !!toMenu, showDirective: showDir, folded: !!folded }) +
      '<span class="gp-list-filter-count">' + (toMenu ? menuItems.length : visibleCount) + '/' + rows.length + '</span></div>';
    let scheduleItemNo = 0;
    const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || {};
    const body = toMenu ? gpScheduleMenuBodyHtml(menuItems, D) : (rows.length ? '<ul class="gp-name-list gp-schedule-list">' + rows.map((it) => {
      const label = (typeof S.scheduleRowLabel === 'function') ? S.scheduleRowLabel(it) : (it.title + ' · ' + it.date);
      const hitDate = it.isView ? 'VIEW' : it.date;
      const hidden = !gpSchedulePatternHit(it.title, hitDate, it.src, pattern) || (onlySticky && !it.sticky);
      const seq = hidden ? '' : (++scheduleItemNo) + '.';
      const attrs = (typeof S.scheduleRowAttrs === 'function') ? S.scheduleRowAttrs(it, D.esc)
        : (' data-gp-schedule-uid="' + D.esc(it.uid) + '"');
      const ref = '<button type="button" class="gp-schedule-ref"' + attrs +
        ' title="' + (it.isView ? '开启对应 VIEW 便利贴并定位' : (it.sticky ? '开启对应便利贴并定位' : '询问是否临时设为便利贴并定位')) + '">' + D.esc(label) + '</button>';
      const count = it.duplicateCount > 1 ? ' <span class="gp-name-list-count"' + (showCount ? '' : ' hidden') + '>' +
        (it.isView ? '(同名 VIEW ' + it.duplicateCount + ' 项)' : '(同名同日 ' + it.duplicateCount + ' 项)') + '</span>' : '';
      const sticky = it.sticky ? ' <span class="gp-schedule-sticky">' + (it.isView ? 'VIEW 便利贴' : '便利贴') +
        (showCount ? ' ×' + it.sticky : '') + '</span>' : '';
      return '<li' + (hidden ? ' hidden' : '') + ' data-list-item-name="' + D.esc(it.title) + '" data-list-item-date="' + D.esc(it.date) + '" data-list-item-src="' + D.esc(it.src) + '" data-list-filter-text="' + D.esc(it.title + ' ' + hitDate + ' ' + it.src) + '" data-gp-has-sticky="' + (it.sticky ? '1' : '0') + '"><span class="gp-schedule-seq">' + seq + '</span>' + ref + count + sticky + '</li>';
    }).join('') + '</ul>' : gpGpListMissingHtml('schedule', pattern, D));
    const fold = gpGpFoldControlHtml(folded, showDir);
    const legend = '<legend class="gp-include-label">' + fold + '<span class="gp-include-badge is-name"><span class="gp-brace-mark">{ }</span></span>' +
      (toMenu ? '选单指令' : '日程清单') + ' <span class="gp-name-list-total"' + ((toMenu || showCount) ? '' : ' hidden') + '>' +
      (toMenu ? menuItems.length : visibleCount) + '</span></legend>';
    const dirHtml = '<div class="gp-include-directive">' + D.esc(gpGpMacroDisplayDirective(directive || '')) + '</div>' + gpGpExecDirectiveHtml(showDir, gpGpMacroDisplayDirective(directive || ''));
    const attrs = toMenu
      ? ' gp-pmenu-box gp-menu-box" data-gp-list-as-menu="1" data-gp-menu="1"' +
        ' data-gp-menu-items="' + D.esc(JSON.stringify(menuItems.map((it) => ({ label: it.label, quote: it.quote, directive: it.directive })))) + '"' +
        ' data-gp-menu-key="' + D.esc(String(directive || '')) + '"'
      : '"';
    return '<fieldset class="gp-include-box gp-name-list-box gp-schedule-list-box' + attrs +
      ' data-gp-name-list="1" data-gp-schedule-list="1" data-gp-list-head="' + headWord + '">' +
      legend + dirHtml + gpGpDrawerHtml(filterBar) + '<div class="gp-include-body">' + body + '</div></fieldset>';
  }
  // ========== 🆕 2026-11-21：{pmenu NAME} 围栏内容弹出式选单（共享 VIEW 引擎） ==========
  //   · 与 {list NAME} 共用 gpParseListToken / gpGpNamePatternHit（通配与混搭引号口径一致）。
  //   · 菜单内容为「已渲染 HTML」存在 option 的 data-content，选择时直接写入 .gp-pmenu-content。
  // 🆕 2026-11-22：正则通用化，{pmenu NAME} 与 {pmenu TERM} 共用同一条链。
  const GP_PMENU_RE_ANY = /\{pmenu\s+(?:NAME|TERM)\b[^}]*\}/i;
  const GP_PMENU_RE_ONE = /\{pmenu\s+(?:NAME|TERM)\b[^}]*\}/gi;
  // ★ 2026-12-27：pmenu / enum 选项正文的「单层 include 展开」，与桌面 tlRenderGpBodyShallowHtml 同口径。
  //   复用 gpExpandIncludesText 的解析，仅展开选项正文里的 {include}，⛔不递归嵌套选单。
  function gpRenderGpBodyShallowHtml(raw, D) {
    const src = String(raw == null ? '' : raw);
    const index = (D && D.gpIncludeIndex) || (_gpPass && _gpPass.index) ||
      (typeof window !== 'undefined' && window.gpGpDrawerIndex) ||
      (typeof gpIncludeIndexFromEvents === 'function' ? gpIncludeIndexFromEvents((D && D.gpEvents) || []) : new Map());
    const ph = new Map();
    let seq = 0;
    const prepared = gpExpandIncludesText(src, index, 0, new Set(),
      (sub, nm, showLabel, directive, showDirective, kind, folded, missing, date, headWord) => {
        const tok = '%%TLINC_' + (seq++) + '_ZZ%%';
        ph.set(tok, { sub, nm, showLabel, directive, showDirective, kind, folded, missing, date, headWord });
        return tok;
      }, D);
    const boxOf = new Map();
    ph.forEach((v, tok) => {
      let body = v.sub;
      boxOf.forEach((innerHtml, innerTok) => {
        if (body.indexOf(innerTok) >= 0) body = body.split(innerTok).join(innerHtml);
      });
      const saved = _gpIncludeBodyDepth;
      _gpIncludeBodyDepth = 3;
      let box;
      try {
        box = gpIncludeBoxHtml(body, v.nm, D, v.showLabel, v.directive, v.showDirective, v.kind, v.folded, index, v.missing, v.date, v.headWord);
      } finally { _gpIncludeBodyDepth = saved; }
      boxOf.set(tok, box);
    });
    let html = gpIncludeTextBodyPlainHtml(prepared, D);
    Array.from(ph).reverse().forEach(([tok]) => { html = html.split(tok).join(boxOf.get(tok)); });
    return html;
  }
  function gpRenderGpBodyHtml(raw, D) {
    let html = gpRenderGpBodyShallowHtml(raw, D);
    if (/^<p>[\s\S]*<\/p>$/.test(html) && !/<\/p>\s*<p>/.test(html) && !/<ul[\s>]/.test(html) && !/<ol[\s>]/.test(html)) {
      html = html.replace(/^<p>([\s\S]*?)<\/p>\s*$/, '$1').trim();
    }
    return html;
  }
  // 🆕 2026-11-22：轻量术语栏位解析（[[term:释义:领域:首发:父阶]]），共享引擎无 tlParseTermToken 故内嵌同口径。
  function gpTermInfoOf(inner) {
    const full = String(inner == null ? '' : inner).trim();
    const i = full.indexOf(':');
    const term = (i < 0 ? full : full.slice(0, i)).trim();
    if (!term || /^(dl|cp|cr|remind|bookmark|alert)$/i.test(term)) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(term)) return null;
    const parts = (i < 0 ? '' : full.slice(i + 1)).split(':');
    let def = '', domain = '', release = '', parent = '';
    if (parts.length >= 4) {
      parent = parts[parts.length - 1].trim(); release = parts[parts.length - 2].trim();
      domain = parts[parts.length - 3].trim(); def = parts.slice(0, -3).join(':').trim();
    } else if (parts.length >= 3) {
      release = parts[parts.length - 1].trim(); domain = parts[parts.length - 2].trim();
      def = parts.slice(0, -2).join(':').trim();
    } else {
      const last = parts.length > 1 ? parts.length - 1 : -1;
      def = last < 0 ? parts[0].trim() : parts.slice(0, last).join(':').trim();
      domain = last < 0 ? '' : parts[last].trim();
    }
    return { term: term, def: def, domain: domain, release: release, parent: parent };
  }
  function gpTermInfoBody(t) {
    const lines = [];
    if (t && t.def) lines.push('释义：' + t.def);
    if (t && t.domain) lines.push('领域：' + t.domain);
    if (t && t.release) lines.push('首发：' + t.release);
    if (t && t.parent) lines.push('父阶：' + t.parent);
    return lines.length ? lines.join('\n') : '（此术语尚未填写释义或说明）';
  }
  // 🆕 2026-11-22：kind='TERM' 时按围栏 TERM= 建项（{pmenu TERM}），与 NAME 共用扫描/通配。
  function gpCollectGpPmenuItems(pattern, D, kind, all) {
    const useTerm = String(kind || '').toUpperCase() === 'TERM';
    const out = new Map();
    const events = (D && D.gpEvents) || [];
    const list = Array.isArray(events) ? events : [];
    list.forEach((ev) => {
      if (!ev || !ev.notes) return;
      const lines = String(ev.notes).replace(/\r\n/g, '\n').split('\n');
      (gpFenceScan(lines).ranges || []).forEach((r) => {
        const a = extractGpAttrsLocal(lines[r.start] || '');
        const nm = String(((useTerm ? (a && a.termName) : (a && a.name))) || '').trim();
        if (!nm || !gpGpNamePatternHit(nm, pattern)) return;
        const key = nm.toLowerCase();
        const body = lines.slice((+r.start || 0) + 1, +r.end || 0).join('\n').trim();
        const hit = out.get(key);
        if (hit) { hit.parts.push(body); hit.hasFence = true; }
        else out.set(key, { name: nm, parts: [body], hasFence: true });
      });
    });
    // all=true：并入全部 [[term]]（含无围栏者）显示术语资讯；有围栏者保留正文并标 hasFence。
    if (all === true && useTerm) {
      list.forEach((ev) => {
        if (!ev) return;
        [ev.title, ev.notes].forEach((txt) => {
          String(txt == null ? '' : txt).replace(/\[\[([^\]\n]+)\]\]/g, (m, inner) => {
            const t = gpTermInfoOf(inner);
            if (!t || !gpGpNamePatternHit(t.term, pattern)) return m;
            const key = t.term.toLowerCase();
            const hit = out.get(key);
            if (hit) { if (hit.parts.length === 0) hit.parts.push(gpTermInfoBody(t)); return m; }
            out.set(key, { name: t.term, parts: [gpTermInfoBody(t)], hasFence: false });
            return m;
          });
        });
      });
    }
    return Array.from(out.values()).map((it) => ({
      name: it.name,
      body: it.parts.filter((x) => x !== '').join('\n\n'),
      hasFence: it.hasFence === true
    }));
  }
  function gpPmenuBoxHtml(directive, folded, pattern, D, kind, all, showDirective) {
    const showDir = showDirective !== false;
    const useTerm = String(kind || '').toUpperCase() === 'TERM';
    const badge = useTerm
      ? '<span class="gp-include-badge is-term" title="术语内容弹出式选单">\u{1F4D6}</span>'
      : '<span class="gp-include-badge is-name" title="围栏内容弹出式选单"><span class="gp-brace-mark">{ }</span></span>';
    const selLabel = useTerm ? '选择术语' : '选择围栏名称';
    // 🆕 2026-11-22：临时参数调整——预存不含 pattern 的「全量候选」，让输入框可在结果框内临时收窄关键字，
    //   ⛔ 不改 .md、不写 store：只前端切换 option 的 hidden/data-content。all 的初始态仍按指令，作为「含无围栏」开关。
    const rawItems = gpCollectGpPmenuItems('', D, kind, true);
    const opts = rawItems.map((it, i) => {
      const brace = (useTerm && it.hasFence) ? '{ } ' : '';
      const prefix = useTerm ? '\u{1F4D6} ' : '{ } ';
      const navAttr = (it.hasFence || !useTerm) ? ' data-nav-name="' + D.esc(it.name) + '"' : '';
      // ★ data-item-name 供临时关键字过滤匹配；初始仍按指令 pattern + all 隐藏，保持原执行结果。
      const passBase = gpGpNamePatternHit(it.name, pattern);
      const hide = (!passBase || (useTerm && !all && !it.hasFence)) ? ' hidden' : '';
      return '<option value="' + i + '" data-gp-lazy="1"' +
        ' data-gp-lazy-kind="' + (useTerm ? 'TERM' : 'NAME') + '" data-gp-lazy-name="' + D.esc(it.name) + '"' +
        ' data-item-name="' + D.esc(it.name) + '"' +
        ' data-fence="' + (it.hasFence ? '1' : '0') + '"' + navAttr + hide + '>' + prefix + brace + D.esc(it.name) + '</option>';
    }).join('');
    // ★ 初始按指令 pattern 预过滤（与原本 collect(pattern) 等价），all 初始态写进 data 属性供开关复原。
    const initCount = rawItems.filter((it) => (!useTerm || all || it.hasFence) && gpGpNamePatternHit(it.name, pattern)).length;
    const filterBar = '<div class="gp-pmenu-filter-bar">' + gpFilterInputHtml(D, useTerm ? 'TERM' : 'NAME', 'data-gp-temp-param="pattern" aria-label="临时关键字过滤" placeholder="输入关键字过滤（可用 * 通配，不写入文件）" value="' + D.esc(pattern || '') + '"', 'gp-pmenu-filter-input') +
      (useTerm ? '<label class="gp-pmenu-all-toggle" title="临时显示没有围栏说明的术语"><input type="checkbox" class="gp-pmenu-all-cb" data-gp-temp-param="all"' + (all ? ' checked' : '') + '>全部</label>' : '') +
      gpSchemaToggles(D, useTerm ? 'pmenu:TERM' : 'pmenu:NAME', { showDirective: showDir, folded: !!folded }) +
      '<span class="gp-pmenu-filter-count">' + initCount + '/' + rawItems.length + '</span></div>';
    const body = (initCount
      ? '<div class="gp-pmenu-nav-row"><select class="gp-pmenu-select" aria-label="' + selLabel + '"><option value="">请选择' + selLabel + '…</option>' + opts + '</select>' +
        '<button type="button" class="gp-pmenu-nav-btn" hidden title="跳转到该围栏小事件群">定位</button>' +
        '<button type="button" class="gp-pmenu-win-btn" hidden title="以独立窗体显示该选项内容">独立窗</button></div>' +
        '<div class="gp-pmenu-content">选择上方菜单项目以显示围栏小事件群的内容</div>'
      : gpGpListMissingHtml(useTerm ? 'pmenu-term' : 'name', pattern, D));
    const fold = gpGpFoldControlHtml(folded, showDir);
    const legend = '<legend class="gp-include-label">' + fold + badge +
      (useTerm ? '术语内容选单' : '围栏内容选单') + ' <span class="gp-name-list-total">' + initCount + '</span></legend>';
    return '<fieldset class="gp-include-box gp-pmenu-box" data-gp-pmenu="1"' + (useTerm ? ' data-gp-pmenu-kind="TERM"' : '') +
      ' data-gp-pmenu-pattern="' + D.esc(pattern || '') + '" data-gp-pmenu-all="' + (all ? '1' : '0') + '">' + legend +
      '<div class="gp-include-directive">' + D.esc(gpGpMacroDisplayDirective(directive || '')) + '</div>' + gpGpExecDirectiveHtml(showDir, gpGpMacroDisplayDirective(directive || '')) + gpGpDrawerHtml(filterBar) +
      '<div class="gp-include-body">' + body + '</div></fieldset>';
  }
  // 单一委派：桌面主窗与便利贴都载入本引擎；共用 window.__gpPmenuBound 防止重复绑定。
  function gpPmenuInstall() {
    // ★ 2026-12-28：{pmenu}「独立窗」按钮——三点桌面窗（主窗/便利贴/独立窗体）共用本委派，
    //   挂在 __gpPmenuBound 早退之前；复用 gpLazyResolve（与结果区同源、600 条缓存）＋
    //   openContentWindow（与 include 选项右键「以独立窗体显示内容」单一来源），⛔不写 .md。
    if (typeof window !== 'undefined' && !window.__gpPmenuWinBound) {
      window.__gpPmenuWinBound = true;
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('click', (e) => {
          const btn = e.target && e.target.closest && e.target.closest('.gp-pmenu-win-btn');
          if (!btn || btn.hidden) return;
          const box = typeof btn.closest === 'function' ? btn.closest('.gp-pmenu-box') : null;
          const sel = box && box.querySelector ? box.querySelector('.gp-pmenu-select') : null;
          const opt = sel && sel.selectedOptions && sel.selectedOptions[0];
          const name = String((opt && opt.getAttribute('data-item-name')) || btn.getAttribute('data-win-name') || '').trim();
          if (!box || !opt || !opt.value || !name) return;
          e.preventDefault();
          e.stopPropagation();
          const resolve = (typeof window !== 'undefined' && typeof window.gpLazyResolve === 'function')
            ? window.gpLazyResolve : null;
          Promise.resolve(resolve ? resolve(opt) : '')
            .then((html) => openContentWindow({
              id: 'pmenu:' + name,
              title: name,
              html: html,
              sourceEl: (typeof document !== 'undefined' && document.getElementById('note')) || box,
              bodyEl: (typeof document !== 'undefined' && document.getElementById('body')) || box,
              emptyText: '<p>该选项暂无可显示内容</p>',
              dark: typeof document !== 'undefined' && !!document.body && document.body.classList.contains('dark')
            }))
            .catch(() => {});
        });
      }
    }
    if (typeof window !== 'undefined') {
      if (window.__gpPmenuBound) return;
      window.__gpPmenuBound = true;
    }
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    document.addEventListener('change', (e) => {
      const cb = e.target && typeof e.target.getAttribute === 'function' && e.target.getAttribute('data-gp-temp-param') ? e.target : null;
      if (cb) {
        const b = typeof cb.closest === 'function' ? cb.closest('.gp-include-box') : null;
        if (b && cb.closest('.gp-param-drawer')) return;
        if (b) gpApplyGpParams(b, gpCollectGpTempParams(b));
        return;
      }
      const sel = e.target && e.target.classList && e.target.classList.contains('gp-pmenu-select') ? e.target : null;
      if (!sel) return;
      const box = typeof sel.closest === 'function' ? sel.closest('.gp-pmenu-box') : null;
      const out = box && box.querySelector ? box.querySelector('.gp-pmenu-content') : null;
      if (!out) return;
      const opt = sel.selectedOptions && sel.selectedOptions[0];
      if (opt && opt.value) gpLazyFill(opt, out, '选择上方菜单项目以显示围栏小事件群的内容');
      else out.innerHTML = '选择上方菜单项目以显示围栏小事件群的内容';
      gpSyncPmenuNavBtn(box, opt);
    });
    // 🆕 2026-11-22：临时参数调整（关键字输入 / all 开关）——纯前端切换 option hidden，⛔不写 .md、不写 store。
    document.addEventListener('input', (e) => {
      const t = e.target;
      if (!t || typeof t.getAttribute !== 'function' || !t.getAttribute('data-gp-temp-param')) return;
      const box = typeof t.closest === 'function' ? t.closest('.gp-include-box') : null;
      if (box && t.closest('.gp-param-drawer')) return;
      if (box) gpApplyGpParams(box, gpCollectGpTempParams(box));
    });
  }
  // 依「指令原始 pattern + 用户输入关键字 + all 开关」前端过滤 option；不触碰底稿。
  function gpApplyPmenuFilter(box, userKw) {
    const sel = box.querySelector ? box.querySelector('.gp-pmenu-select') : null;
    if (!sel || !sel.options) return;
    // 🆕 当前指令驱动：临时 pattern 是唯一过滤条件；清空＝列出全部（⛔不再叠加原始硬底）。
    const allOn = !!(box.querySelector('.gp-pmenu-all-cb') && box.querySelector('.gp-pmenu-all-cb').checked);
    const kw = String(userKw == null ? '' : userKw).trim();
    let shown = 0, total = 0;
    for (let i = 0; i < sel.options.length; i++) {
      const opt = sel.options[i];
      if (!opt.value) continue;                       // 跳过「请选择…」占位
      total++;
      const nm = String(opt.getAttribute('data-item-name') || '');
      const fence = opt.getAttribute('data-fence') === '1';
      const passKw = !kw || gpGpNamePatternHit(nm, kw);
      const passAll = allOn || fence || box.getAttribute('data-gp-pmenu-kind') !== 'TERM';
      const visible = passKw && passAll;
      opt.hidden = !visible;
      if (visible) shown++;
    }
    const cnt = box.querySelector ? box.querySelector('.gp-pmenu-filter-count') : null;
    if (cnt) cnt.textContent = shown + '/' + total;
    // 若当前选中项被过滤隐藏，清空结果区（不删 store，用户清掉关键字后可再选）。
    const cur = sel.selectedOptions && sel.selectedOptions[0];
    const out = box.querySelector ? box.querySelector('.gp-pmenu-content') : null;
    if (cur && cur.hidden && out) {
      out.innerHTML = '选择上方菜单项目以显示围栏小事件群的内容';
      gpSyncPmenuNavBtn(box, null);
    }
  }
  // ★ 定位／独立窗两颗按钮显隐与目标名与选中项同源；便利贴翻页回填也复用（⛔别在回填里另写一套）。
  function gpSyncPmenuNavBtn(box, opt) {
    const navBtn = box && box.querySelector ? box.querySelector('.gp-pmenu-nav-btn:not(.gp-pmenu-win-btn)') : null;
    const winBtn = box && box.querySelector ? box.querySelector('.gp-pmenu-win-btn') : null;
    const hasSel = !!(opt && opt.value);
    const navName = (opt && typeof opt.getAttribute === 'function') ? String(opt.getAttribute('data-nav-name') || '') : '';
    if (navBtn) {
      navBtn.hidden = !navName;
      if (navName) navBtn.setAttribute('data-nav-name', navName);
      else navBtn.removeAttribute('data-nav-name');
    }
    if (winBtn) {
      const winName = (opt && typeof opt.getAttribute === 'function') ? String(opt.getAttribute('data-item-name') || '') : '';
      winBtn.hidden = !hasSel || !winName;
      if (winName && hasSel) winBtn.setAttribute('data-win-name', winName);
      else winBtn.removeAttribute('data-win-name');
    }
  }
  gpPmenuInstall();
  // ========== 🆕 2026-12-04：{enum TERM="X",NAME="Y" …} 主动列举选单（共享 VIEW 引擎） ==========
  //   与 pmenu 共用候选池/结果框/委托；差别：enum 按指令主动列举，保持出现顺序。
  //   参数：layout=vertical|horizontal（默认 vertical）；action=show|jump（默认 show）。
  const GP_ENUM_RE_ANY = /\{enum\b[^}]*\}/i;
  const GP_ENUM_RE_ONE = /\{enum\b[^}]*\}/gi;
  function gpParseEnumToken(token) {
    const s = String(token == null ? '' : token);
    const items = [];
    // 🆕 2026-12-09：项目头字扩到 STICKY/SCHEDULE（与 {locate STICKY} 同口径，后面可接 DATE= / LINE=）。
    const re = /\b(TERM|NAME|STICKY|SCHEDULE)\s*=\s*(?:"([^"]*)"|'([^']*)'|“([^”]*)”|‘([^’]*)’|([^,\s}]+))/gi;
    const hits = [];
    let m;
    while ((m = re.exec(s)) !== null) {
      const raw = [m[2], m[3], m[4], m[5], m[6]].find((x) => x != null);
      const nm = String(raw == null ? '' : raw).trim();
      if (nm) hits.push({ kind: m[1].toUpperCase(), name: nm, index: m.index, end: re.lastIndex });
    }
    const tailRead = (tail, key) => {
      const mm = String(tail || '').match(new RegExp('(?:^|[\\s,])' + key + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s,}]+))', 'i'));
      if (!mm) return '';
      return String([mm[1], mm[2], mm[3]].find((x) => x != null) || '').trim();
    };
    hits.forEach((h, i) => {
      const item = { kind: h.kind, name: h.name };
      if (h.kind === 'STICKY' || h.kind === 'SCHEDULE') {
        // ★ 只在这一项到「下一项头字」之间找 DATE/LINE；⛔不可用整份 token（会把下一项的 DATE 抢走）。
        const tail = s.slice(h.end, i + 1 < hits.length ? hits[i + 1].index : s.length);
        const date = tailRead(tail, 'DATE');
        const line = tailRead(tail, 'LINE') || tailRead(tail, 'ROW');
        if (date) item.date = date;
        if (/^\d+$/.test(line)) item.line = parseInt(line, 10);
      }
      items.push(item);
    });
    const read = (key) => {
      const mm = s.match(new RegExp('(?:^|[\\s,])' + key + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s,}]+))', 'i'));
      if (!mm) return '';
      return String([mm[1], mm[2], mm[3]].find((x) => x != null) || '').trim();
    };
    const bool = (key, dflt) => {
      const v = read(key).toLowerCase();
      if (!v) return dflt;
      return v === 'true' || v === 'on' || v === '1' || v === 'yes';
    };
    const lv = read('layout').toLowerCase();
    const av = read('action').toLowerCase();
    return {
      items: items,
      layout: (lv === 'menu') ? 'menu' : ((lv === 'horizontal' || lv === 'h') ? 'horizontal' : 'vertical'),
      action: (av === 'jump' || av === 'locate') ? 'jump' : 'show',
      showCount: bool('showCount', false),
      folded: bool('folded', false),
      showDirective: read('showDirective') ? bool('showDirective', true) : null
    };
  }
  function gpBuildEnumItems(parsed, D) {
    const list = (parsed && Array.isArray(parsed.items)) ? parsed.items : [];
    const pools = {
      TERM: gpCollectGpPmenuItems('', D, 'TERM', true),
      NAME: gpCollectGpPmenuItems('', D, 'NAME', true)
    };
    const maps = {};
    Object.keys(pools).forEach((k) => {
      maps[k] = new Map();
      (Array.isArray(pools[k]) ? pools[k] : []).forEach((it) => {
        const nm = String((it && it.name) || '').trim().toLowerCase();
        if (nm && !maps[k].has(nm)) maps[k].set(nm, it);
      });
    });
    const esc = (s) => (D && typeof D.esc === 'function') ? D.esc(s) : String(s == null ? '' : s);
    // 🆕 2026-12-09：STICKY/SCHEDULE 项目走日程数据源（与 {list SCHEDULE} 同一份），内容＝该日程备注。
    const schedRows = gpCollectScheduleList(D);
    const gpEvents = (D && Array.isArray(D.gpEvents)) ? D.gpEvents : [];
    // 🆕 2026-12-29：{enum} 万用字元（与 {list NAME} 同口径走 gpGpNamePatternHit），
    //   按指令顺序逐项展开＋同 kind+name+date 去重；⛔原始通配 spec 仍存 data-gp-enum-items／写回原文。
    const out = [], seen = new Set();
    const push = (item) => {
      const key = String(item.kind || 'NAME').toUpperCase() + '\u0000' +
        String(item.name || '').trim().toLowerCase() + '\u0000' + String(item.date || '');
      if (seen.has(key)) return;
      seen.add(key);
      out.push(item);
    };
    list.forEach((spec) => {
      const kind = String(spec.kind || 'NAME').toUpperCase();
      const name = String(spec.name || '').trim();
      if (kind === 'STICKY' || kind === 'SCHEDULE') {
        const date = String(spec.date || '').trim();
        const line = Math.max(1, parseInt(spec.line, 10) || 1);
        const buildSched = (row) => {
          const ev = (row && !row.isView) ? gpEvents.find((x) => x && String(x.uid || '') === String(row.uid)) : null;
          const found = !!row;
          const notes = row && row.isView ? String(row.notes || '') : (ev ? String(ev.notes || '') : '');
          const body = found
            ? (notes || ('日程「' + row.title + '」· ' + (row.isView ? 'VIEW' : row.date) + '（没有备注内容）'))
            : '找不到日程「' + esc(name) + '」' + (date ? '（DATE=' + esc(date) + '）' : '') + '对应的内容。';
          return { kind: kind, name: row ? String(row.title) : name,
            date: date || (row ? String(row.date || '') : ''),
            line: line, uid: row ? String(row.uid) : '',
            viewKey: row && row.isView ? String(row.viewKey || row.uid) : '',
            body: body, hasFence: false, found: found, hasNav: found };
        };
        if (name.indexOf('*') >= 0) {
          const rows = schedRows.filter((r) => gpGpNamePatternHit(String(r.title || ''), name) &&
            (!date || String(r.date || '') === date));
          if (rows.length) rows.forEach((r) => push(buildSched(r)));
          else push(buildSched(null));
          return;
        }
        const row = schedRows.find((r) => String(r.title || '').toLowerCase() === name.toLowerCase() &&
          (!date || String(r.date || '') === date));
        push(buildSched(row));
        return;
      }
      const buildItem = (nm, body, hasFence, found) => ({
        kind: kind, name: nm, body: body, hasFence: hasFence, found: found,
        hasNav: found && (kind === 'NAME' || hasFence)
      });
      if (name.indexOf('*') >= 0) {
        const hits = (Array.isArray(pools[kind]) ? pools[kind] : []).filter((it) =>
          gpGpNamePatternHit(String((it && it.name) || ''), name));
        if (hits.length) {
          hits.forEach((hit) => push(buildItem(String(hit.name), String((hit && hit.body) || ''), !!(hit && hit.hasFence), true)));
        } else {
          push(buildItem(name, '找不到' + (kind === 'TERM' ? '术语「' : '具名围栏「') + esc(name) + '」对应的内容。', false, false));
        }
        return;
      }
      const hit = (maps[kind] || maps.NAME).get(name.toLowerCase());
      const found = !!hit;
      const hasFence = !!(hit && hit.hasFence);
      const body = found
        ? String((hit && hit.body) || '')
        : '找不到' + (kind === 'TERM' ? '术语「' : '具名围栏「') + esc(name) + '」对应的内容。';
      push(buildItem(name, body, hasFence, found));
    });
    return out;
  }
  function gpEnumBodyHtml(items, layout, action, D) {
    const arr = Array.isArray(items) ? items : [];
    const esc = (s) => (D && typeof D.esc === 'function') ? D.esc(s) : String(s == null ? '' : s);
    // 🆕 2026-12-09：日程项目（STICKY/SCHEDULE）前缀用日程徽标 📅，⛔不带花刮号 { } 徽标。
    const isSched = (it) => it && (it.kind === 'STICKY' || it.kind === 'SCHEDULE');
    const attr = (it) => {
      const nav = it.hasNav ? ' data-nav-name="' + esc(it.name) + '"' : '';
      const sched = isSched(it)
        ? ' data-nav-date="' + esc(it.date || '') + '" data-nav-line="' + (it.line || 1) + '"' +
          (it.viewKey ? ' data-gp-view-key="' + esc(it.viewKey) + '"' : '') : '';
      return ' data-gp-lazy="1" data-item-name="' + esc(it.name) + '"' +
        ' data-nav-kind="' + esc(it.kind) + '"' + nav + sched;
    };
    const label = (it) => isSched(it) ? '\u{1F4C5} ' + esc(it.name)
      : (it.kind === 'TERM' ? '\u{1F4D6} ' : '') + '{ } ' + esc(it.name);
    // chip 沿用正文胶囊惯例：TERM 加 📖，名称徽标统一 .gp-brace-mark 输出 { }（option 内不能放标签，用纯文字版）。
    const chipLabel = (it) => isSched(it) ? '\u{1F4C5} ' + esc(it.name)
      : (it.kind === 'TERM' ? '\u{1F4D6} ' : '') + '<span class="gp-brace-mark">{ }</span>' + esc(it.name);
    // 隐藏的「定位」按钮恒输出：横式 chips 也要有，否则 action=jump 时 gpEnumJump 找不到按钮直接 return。
    const navBtn = '<button type="button" class="gp-pmenu-nav-btn gp-enum-nav-btn" hidden title="跳转到该内容位置">定位</button>';
    // ★ 2026-12-26：横排 chips（horizontal/menu）行首加「全部关闭」✕（与 {menu} 同口径，与 calendar-editor.js 同步）。
    const closeChip = '<button type="button" class="gp-menu-close-chip" data-gp-menu-close="1"' +
      ' title="全部关闭（折叠显示结果）" aria-label="全部关闭">✕</button>';
    let menu;
    if (layout === 'horizontal' || layout === 'menu') {
      menu = '<div class="gp-enum-chips' + (layout === 'menu' ? ' is-menu' : '') + '">' + closeChip + arr.map((it, i) =>
        '<button type="button" class="gp-enum-chip' + (it.hasNav ? '' : ' is-missing') + '" data-enum-idx="' + i + '" data-gp-chip-type="e"' + attr(it) + '>' + chipLabel(it) + '</button>'
      ).join('') + '</div>' + navBtn;
    } else {
      menu = '<div class="gp-pmenu-nav-row"><select class="gp-pmenu-select gp-enum-select" aria-label="选择枚举项目">' +
        '<option value="">请选择…</option>' + arr.map((it, i) =>
          '<option value="' + i + '"' + attr(it) + '>' + label(it) + '</option>').join('') + '</select>' + navBtn + '</div>';
    }
    const content = action === 'show'
      ? '<div class="gp-pmenu-content">选择上方菜单项目以显示内容</div>' : '';
    return menu + content;
  }
  // 🆕 2026-12-09：抽屉里的「枚举项目编辑器」——类型＋名称（带下拉）＋日期＋行号，可加入／可删除。
  //   ⛔新增列的控件一律不带 data-gp-temp-param（便利贴 noteGpParamWrite 会把它写进主进程缓存）。
  //   真值只存在 data-gp-enum-items（组字与保存设定都读它）。
  function gpEnumItemsEditorHtml(specs, D) {
    const esc = (s) => (D && typeof D.esc === 'function') ? D.esc(s)
      : String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const arr = Array.isArray(specs) ? specs : [];
    const kindLabel = (k) => k === 'TERM' ? '\u{1F4D6} 术语' : (k === 'NAME' ? '{ } 围栏名称' : '\u{1F4C5} 日程');
    const rows = arr.map((it, i) => {
      const k = String((it && it.kind) || 'NAME').toUpperCase();
      const sched = k === 'STICKY' || k === 'SCHEDULE';
      return '<li class="gp-enum-item-row" data-gp-enum-idx="' + i + '">' +
        '<span class="gp-enum-item-kind">' + esc(kindLabel(k)) + '</span>' +
        '<span class="gp-enum-item-name">' + esc(String((it && it.name) || '')) + '</span>' +
        (sched ? '<span class="gp-enum-item-meta">' + esc(String((it && it.date) || '（未填日期）')) +
          ' · 行 ' + (parseInt(it && it.line, 10) || 1) + '</span>' : '') +
        '<button type="button" class="gp-enum-item-del" data-gp-enum-del="' + i + '" title="删除此项目">\u2715</button></li>';
    }).join('');
    return '<div class="gp-enum-items-editor" data-gp-enum-editor="1">' +
      '<ul class="gp-enum-item-list">' + (rows || '<li class="gp-enum-item-empty">（还没有项目：在下方选「类型＋名称」后按「加入」）</li>') + '</ul>' +
      '<div class="gp-enum-item-add">' +
        '<select class="gp-enum-add-kind" aria-label="项目类型">' +
          '<option value="TERM">\u{1F4D6} 术语</option><option value="NAME">{ } 名称</option>' +
          '<option value="STICKY">\u{1F4C5} STICKY</option><option value="SCHEDULE">\u{1F4C5} SCHEDULE</option></select>' +
        '<span class="gp-return-name-field"><input type="text" class="gp-enum-add-name" placeholder="名称（点 ▼ 或双击从清单挑）" spellcheck="false" autocomplete="off">' +
        '<button type="button" class="gp-return-name-caret" title="点此或双击输入框，列出可选名称">\u25BC</button></span>' +
        '<input type="text" class="gp-enum-add-date" placeholder="（日程项目才用）" spellcheck="false" autocomplete="off" disabled>' +
        '<input type="number" class="gp-enum-add-line" min="1" step="1" value="1" aria-label="行号" disabled>' +
        '<button type="button" class="gp-enum-add-btn">\uFF0B 加入</button>' +
      '</div></div>';
  }
  // 名称下拉候选：便利贴窗经 window.gpEnumNameCandidatesHook 提供（IPC sticky-note-order）；
  //   主窗由 tl 的同名委托处理（见 gpGpEnumInstall 的让位守卫），这里拿不到就回空数组。
  function gpEnumNameCandidates(kind, partial) {
    const W = typeof window !== 'undefined' ? window : {};
    if (typeof W.gpEnumNameCandidatesHook !== 'function') return [];
    try { return W.gpEnumNameCandidatesHook(kind, partial) || []; } catch (_) { return []; }
  }
  function gpShowEnumNamePicks(panel, nameInput, dateInput, kind, cands) {
    const W = typeof window !== 'undefined' ? window : {};
    if (typeof W.gpShowEnumNamePicksHook === 'function') {
      try { W.gpShowEnumNamePicksHook(panel, nameInput, dateInput, kind, cands); return true; } catch (_) { return false; }
    }
    return false;
  }
  // ========== 🆕 2026-12-10：{menu} 横式选单（VIEW / 便利贴 D-free 共用） ==========
  // 写法：{menu "插入"={include ...} “查找”={whereuse ...} {清单}={list NAME ...} }
  // ★ 内层是完整花刮号指令（含嵌套 }），扫描必须「引号感知 + 花括号配对」，⛔不可用 [^}]*。
  const GP_MENU_HEAD_RE = /\{\s*menu\b/i;
  function gpMenuEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  // ★ 2027-01-01：项目胶囊右上角「指令类型角标」——取该胶囊对应指令名的首字母（单一口径，⛔不写回 .md）
  //   {list ...}→l、{include ...}→i、{locate ...}→l、{menu ...}→m、{pmenu ...}→p、{enum ...}→e、{term ...}→t
  function gpChipTypeOfDirective(dir) {
    const m = String(dir == null ? '' : dir).trim().match(/^\{\s*([A-Za-z])/);
    return m ? m[1].toLowerCase() : '';
  }
  function gpChipTypeAttr(dir) {
    const t = gpChipTypeOfDirective(dir);
    return t ? ' data-gp-chip-type="' + t + '"' : '';
  }
  // 动态建 chip 后的统一补盖（枚举胶囊无自身指令，取所在结果框类型）
  function gpChipTypeStamp(root) {
    if (!root || !root.querySelectorAll) return 0;
    const nodes = root.querySelectorAll('.gp-menu-chip[data-menu-directive], .gp-enum-chip[data-nav-kind]') || [];
    let n = 0;
    Array.prototype.forEach.call(nodes, (c) => {
      let t = '';
      if (c.classList && c.classList.contains('gp-menu-chip')) {
        t = gpChipTypeOfDirective(c.getAttribute('data-menu-directive'));
      } else {
        const box = c.closest ? (c.closest('.gp-enum-box') || c.closest('.gp-pmenu-box')) : null;
        if (box) t = box.classList.contains('gp-enum-box') ? 'e' : (box.getAttribute('data-gp-pmenu') === '1' ? 'p' : '');
      }
      if (t) { c.setAttribute('data-gp-chip-type', t); n++; }
      else c.removeAttribute('data-gp-chip-type');
    });
    return n;
  }
  function gpScanMenuTokens(text) {
    const s = String(text == null ? '' : text);
    const out = [];
    let from = 0;
    for (;;) {
      const m = GP_MENU_HEAD_RE.exec(s.slice(from));
      if (!m) break;
      const start = from + m.index;
      let depth = 0, i = start, quote = '';
      for (; i < s.length; i++) {
        const c = s[i];
        if (quote) { if (c === quote) quote = ''; continue; }
        if (c === '"' || c === "'" || c === '\u201C' || c === '\u2018') {
          quote = (c === '\u201C') ? '\u201D' : (c === '\u2018') ? '\u2019' : c;
          continue;
        }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) { i++; break; } }
      }
      if (i <= start) break;
      out.push({ token: s.slice(start, i), index: start, end: i });
      from = i;
    }
    return out;
  }
  // ★ 2026-12-31：递归扫描所有 {menu ...}（含嵌套内层），供属性调整写回定位内层 token。
  function gpScanMenuTokensNested(text) {
    const s = String(text == null ? '' : text);
    function scan(from, limit) {
      const out = [];
      let pos = from;
      for (;;) {
        const m = GP_MENU_HEAD_RE.exec(s.slice(pos, limit));
        if (!m) break;
        const start = pos + m.index;
        let depth = 0, i = start, quote = '';
        for (; i < limit; i++) {
          const c = s[i];
          if (quote) { if (c === quote) quote = ''; continue; }
          if (c === '"' || c === "'" || c === '\u201C' || c === '\u2018') {
            quote = (c === '\u201C') ? '\u201D' : (c === '\u2018') ? '\u2019' : c;
            continue;
          }
          if (c === '{') depth++;
          else if (c === '}') { depth--; if (depth === 0) { i++; break; } }
        }
        if (i <= start) break;
        out.push({ token: s.slice(start, i), index: start, end: i });
        const inner = scan(start + 1, i - 1);
        for (let k = 0; k < inner.length; k++) out.push(inner[k]);
        pos = i;
      }
      return out;
    }
    return scan(0, s.length).sort((a, b) => a.index - b.index || b.end - a.end);
  }
  function gpParseMenuToken(token) {
    const s = String(token == null ? '' : token).trim();
    const open = s.indexOf('{');
    const close = s.lastIndexOf('}');
    const body = s.slice(open + 1, close < 0 ? s.length : close).replace(/^\s*menu\b/i, '');
    const items = [];
    let p = 0;
    while (p < body.length) {
      while (p < body.length && /[\s,]/.test(body[p])) p++;
      if (p >= body.length) break;
      let label = '', quote = '';
      const c = body[p];
      if (c === '"' || c === "'" || c === '\u201C' || c === '\u2018') {
        const closeCh = (c === '\u201C') ? '\u201D' : (c === '\u2018') ? '\u2019' : c;
        const qStart = p++;
        const lStart = p;
        while (p < body.length && body[p] !== closeCh) p++;
        label = body.slice(lStart, p).trim();
        if (p < body.length) p++;
        quote = body.slice(qStart, p);
      } else if (c === '{') {
        const qStart = p;
        const end = body.indexOf('}', p + 1);
        if (end < 0) break;
        label = body.slice(p + 1, end).trim();
        p = end + 1;
        quote = body.slice(qStart, p);
      }
      while (p < body.length && /\s/.test(body[p])) p++;
      if (body[p] !== '=') break;
      p++;
      while (p < body.length && /\s/.test(body[p])) p++;
      if (body[p] !== '{') break;
      const dStart = p;
      let depth = 0, dq = '';
      for (; p < body.length; p++) {
        const ch = body[p];
        if (dq) { if (ch === dq) dq = ''; continue; }
        if (ch === '"' || ch === "'" || ch === '\u201C' || ch === '\u2018') {
          dq = (ch === '\u201C') ? '\u201D' : (ch === '\u2018') ? '\u2019' : ch;
          continue;
        }
        if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) { p++; break; } }
      }
      const directive = body.slice(dStart, p);
      if (label && directive) items.push({ label: label, quote: quote || ('"' + label + '"'), directive: directive, kind: 'MENU' });
    }
    const tail = body.slice(p);
    const readBool = (key, dflt) => {
      const mm = tail.match(new RegExp('(?:^|[\\s,])' + key + '\\s*=\\s*(true|false|1|0|yes|no)', 'i'));
      if (!mm) return dflt;
      return /^(true|1|yes)$/i.test(mm[1]);
    };
    return { items: items, showDirective: readBool('showDirective', true), folded: readBool('folded', false) };
  }
  // ★ 内层用同一条 gpRenderWithIncludes 预展开，结果存 data-content → 便利贴窗 D-free 点选也能显示。
  function gpExpandGpMenus(text, renderInsert, renderText, D, baseLine) {
    const tokens = gpScanMenuTokens(text);
    if (!tokens.length) return text;
    const base = Number.isFinite(+baseLine) ? +baseLine : 0;
    let out = String(text);
    for (let k = tokens.length - 1; k >= 0; k--) {
      const t = tokens[k];
      const parsed = gpParseMenuToken(t.token);
      const items = (parsed.items || []).map((it) => ({
        kind: 'MENU', name: it.label, quote: it.quote, directive: it.directive, html: '', hasNav: false
      }));
      const srcLine = base + out.slice(0, t.index).split('\n').length - 1;
      const box = renderInsert(parsed, items, t.token, parsed.showDirective !== false, parsed.folded, srcLine);
      out = out.slice(0, t.index) + box + out.slice(t.end);
    }
    return out;
  }
  // 🆕 2026-12-10：{menu} 抽屉「菜单项编辑器」（gp 端，与桌面同口径）。
  function gpMenuQuote(v) {
    const s = String(v == null ? '' : v);
    if (s.indexOf('"') >= 0 && s.indexOf("'") < 0) return "'" + s + "'";
    if (s.indexOf('"') >= 0 && s.indexOf("'") >= 0) return '\u201C' + s + '\u201D';
    return '"' + s + '"';
  }
  function gpMenuItemsEditorHtml(specs, D) {
    const esc = D.esc;
    const arr = Array.isArray(specs) ? specs : [];
    const rows = arr.map((it, i) => {
      const label = String((it && it.label) || '');
      const dir = String((it && it.directive) || '');
      const oneLine = dir.replace(/\s+/g, ' ').trim();
      return '<li class="gp-menu-item-row" data-gp-menu-idx="' + i + '">' +
        '<input type="text" class="gp-menu-item-label" data-gp-menu-label="' + i + '" value="' + esc(label) + '" placeholder="菜单项标签" spellcheck="false" autocomplete="off">' +
        '<code class="gp-menu-item-dir" title="' + esc(dir) + '">' + esc(oneLine.length > 46 ? oneLine.slice(0, 46) + '…' : oneLine) + '</code>' +
        '<button type="button" class="gp-menu-item-edit" data-gp-menu-edit="' + i + '" title="在子窗体编辑此指令">✎ 指令</button>' +
        '<button type="button" class="gp-menu-item-del" data-gp-menu-del="' + i + '" title="删除此项目">✕</button></li>';
    }).join('');
    return '<div class="gp-menu-items-editor" data-gp-menu-editor="1">' +
      '<ul class="gp-menu-item-list">' + (rows || '<li class="gp-menu-item-empty">（还没有菜单项：在下方填标签与指令后按「＋加入」）</li>') + '</ul>' +
      '<div class="gp-menu-item-add">' +
        '<input type="text" class="gp-menu-add-label" placeholder="菜单项标签" spellcheck="false" autocomplete="off">' +
        '<span class="gp-dir-pick-wrap"><input type="text" class="gp-menu-add-dir gp-dir-pick-input" placeholder="指令原文（点 ▼ 选花指令框架，也可自行输入）" spellcheck="false" autocomplete="off">' +
        '<button type="button" class="gp-return-name-caret gp-dir-pick-caret" title="点此或双击输入框，选择花指令框架">\u25BC</button></span>' +
        '<button type="button" class="gp-menu-add-btn">＋ 加入</button>' +
      '</div></div>';
  }
  function gpGpMenuBoxHtml(parsed, items, directive, showDirective, folded, D, srcLine) {
    const arr = Array.isArray(items) ? items : [];
    const showDir = showDirective !== false;
    const spec = gpMenuEsc(JSON.stringify(arr.map((it) => ({ label: it.name, quote: it.quote, directive: it.directive }))));
    const badge = '<span class="gp-include-badge is-name" title="选单项再执行指令"><span class="gp-brace-mark">{ }</span></span>';
    const fold = gpGpFoldControlHtml(folded, showDir);
    const legend = '<legend class="gp-include-label">' + fold + badge + '选单指令 <span class="gp-name-list-total">' + arr.length + '</span></legend>';
    const dirHtml = '<div class="gp-include-directive">' + gpMenuEsc(gpGpMacroDisplayDirective(directive || '')) + '</div>' + gpGpExecDirectiveHtml(showDir, gpGpMacroDisplayDirective(directive || ''));
    // ★ 2026-12-24：行首「全部关闭」徽标（⛔不带 gp-menu-chip，避免被 ordinal 计数与选中回填误认）
    const closeChip = '<button type="button" class="gp-menu-close-chip" data-gp-menu-close="1"' +
      ' title="全部关闭（折叠显示结果）" aria-label="全部关闭">✕</button>';
    const chips = closeChip + arr.map((it, i) => '<button type="button" class="gp-menu-chip" data-menu-idx="' + i + '"' +
      ' data-gp-lazy="1"' +
      ' data-menu-directive="' + gpMenuEsc(it.directive || '') + '"' + gpChipTypeAttr(it.directive) +
      '>' + gpMenuEsc(it.name || '') + '</button>').join('');
    const filterBar = '<div class="gp-list-filter-bar">' +
      gpSchemaToggles(D, 'menu', { showDirective: showDir, folded: !!folded }) +
      '<span class="gp-list-filter-count">' + arr.length + ' 项</span></div>' +
      gpMenuItemsEditorHtml(arr.map((it) => ({ label: it.name, quote: it.quote, directive: it.directive })), D);
    const menuHtml = '<fieldset class="gp-include-box gp-pmenu-box gp-menu-box" data-gp-menu="1" data-gp-menu-items="' + spec + '"' +
      ' data-gp-menu-key="' + gpMenuEsc(directive || '') + '"' +
      (Number.isFinite(+srcLine) ? ' data-gp-src-line="' + (+srcLine) + '"' : '') + '>' + legend + dirHtml +
      gpGpDrawerHtml(filterBar) +
      '<div class="gp-include-body"><div class="gp-enum-chips is-menu gp-menu-chips">' + chips + '</div>' +
      '<div class="gp-menu-content"></div></div></fieldset>';
    return gpGpListAsMenuDecorate(menuHtml, directive, srcLine, D);
  }
  // ★ 2026-12-25：{list NAME ... toMenu=true} 渲染期生成的 menu 框保留「原 list 指令」身份：
  //   「文本中的指令 / 当前指令 / 保存设定」都以原 {list ...} 为准，抽屉仍是 list 参数栏（含 toMenu 勾选）。
  function gpGpListAsMenuDecorate(menuHtml, directive, srcLine, D) {
    const enc = String(directive || '').match(/\bgpListSource="([^"]*)"/i);
    if (!enc) return menuHtml;
    let listToken;
    try { listToken = decodeURIComponent(enc[1]); } catch (_) { return menuHtml; }
    const p = gpParseListToken(listToken, 'NAME');
    const listHtml = gpNameListBoxHtml(gpCollectGpNameList(D), p.showCount, listToken, p.folded, D, p.pattern, p.showDirective);
    const doc = (typeof document !== 'undefined' && document.createElement) ? document : null;
    if (!doc) return menuHtml;
    const mh = doc.createElement('div'), lh = doc.createElement('div');
    mh.innerHTML = menuHtml; lh.innerHTML = listHtml;
    const m = mh.firstElementChild, l = lh.firstElementChild;
    const mBody = m && m.querySelector ? m.querySelector('.gp-include-body') : null;
    const lBody = l && l.querySelector ? l.querySelector('.gp-include-body') : null;
    if (!m || !l || !mBody || !lBody) return menuHtml;
    lBody.innerHTML = mBody.innerHTML;
    ['data-gp-menu', 'data-gp-menu-items', 'data-gp-menu-key'].forEach((a) => {
      const v = m.getAttribute(a); if (v != null) l.setAttribute(a, v);
    });
    if (Number.isFinite(+srcLine)) l.setAttribute('data-gp-src-line', String(+srcLine));
    l.classList.add('gp-pmenu-box', 'gp-menu-box');
    l.setAttribute('data-gp-list-as-menu', '1');
    const total = l.querySelector('.gp-name-list-total');
    if (total) { total.textContent = m.querySelectorAll('.gp-menu-chip').length + ' 项'; total.hidden = false; }
    const lbl = l.querySelector('.gp-include-label');
    if (lbl) Array.prototype.forEach.call(lbl.childNodes, (n) => {
      if (n.nodeType === 3 && /围栏名称清单/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace('围栏名称清单', '选单指令');
    });
    return l.outerHTML;
  }
  function gpGpEnumBoxHtml(parsed, items, directive, showDirective, folded, D, srcLine) {
    const esc = (s) => (D && typeof D.esc === 'function') ? D.esc(s) : String(s == null ? '' : s);
    const showDir = showDirective !== false;
    const layout = (parsed && parsed.layout) || 'vertical';
    const action = (parsed && parsed.action) || 'show';
    const spec = JSON.stringify((parsed && parsed.items) || []).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const badge = '<span class="gp-include-badge is-name" title="主动列举选单"><span class="gp-brace-mark">{ }</span></span>';
    const fold = gpGpFoldControlHtml(folded, showDir);
    const legend = '<legend class="gp-include-label">' + fold + badge + '枚举选单 <span class="gp-name-list-total">' + ((items || []).length) + '</span></legend>';
    const dirHtml = '<div class="gp-include-directive">' + esc(gpGpMacroDisplayDirective(directive || '')) + '</div>' + gpGpExecDirectiveHtml(showDir, gpGpMacroDisplayDirective(directive || ''));
    const filterBar = '<div class="gp-list-filter-bar">' +
      '<label class="gp-temp-name"><span>排列</span><select data-gp-temp-param="layout"><option value="vertical"' + (layout === 'vertical' ? ' selected' : '') + '>直式</option><option value="horizontal"' + (layout === 'horizontal' ? ' selected' : '') + '>横式</option><option value="menu"' + (layout === 'menu' ? ' selected' : '') + '>滑动菜单</option></select></label>' +
      '<label class="gp-temp-name"><span>点选</span><select data-gp-temp-param="action"><option value="show"' + (action === 'show' ? ' selected' : '') + '>输出结果</option><option value="jump"' + (action === 'jump' ? ' selected' : '') + '>跳转定位</option></select></label>' +
      gpSchemaToggles(D, 'enum', { showDirective: showDir, folded: !!folded }) +
      '<span class="gp-list-filter-count">' + ((items || []).length) + '/' + ((items || []).length) + '</span></div>' +
      // 🆕 2026-12-09：枚举项目编辑器（可加入／删除；名称下拉按类型分池，日程项点选连日期一起带入）。
      gpEnumItemsEditorHtml((parsed && parsed.items) || [], D);
    return '<fieldset class="gp-include-box gp-pmenu-box gp-enum-box" data-gp-enum="1" data-gp-enum-layout="' + esc(layout) +
      '" data-gp-enum-action="' + esc(action) + '" data-gp-enum-items="' + spec + '"' +
      (Number.isFinite(+srcLine) ? ' data-gp-src-line="' + (+srcLine) + '"' : '') + '>' + legend + dirHtml +
      gpGpDrawerHtml(filterBar) + '<div class="gp-include-body">' + gpEnumBodyHtml(items, layout, action, D) + '</div></fieldset>';
  }
  // ★ 主窗适配：index.html 里本引擎先于 calendar-editor.js 载入并占用 __gpPmenuBound，
  //   所以主窗的 change/input 实际走本引擎的 gpApplyGpParams；但 window.gpGpDrawerD
  //   只由本引擎的 gpIncludeBoxHtml 赋值，主窗渲染走桌面 payload → D 恒为 null →
  //   gpRenderGpBodyHtml 解引用 D.inline 抛错 → body 不重渲染（截图「exec 直式、结果横的」）。
  //   主窗有桌面 rerender 时直接转交（不依赖 D）；便利贴窗走 gpGpEnumRerender 的 D-free 分支。
  function gpEnumRerenderAdapt(box, parsed) {
    if (!box) return;
    if (typeof window !== 'undefined' && typeof window.tlGpEnumRerender === 'function') {
      window.tlGpEnumRerender(box, parsed);
      return;
    }
    gpGpEnumRerender(box, parsed, (typeof window !== 'undefined' && window.gpGpDrawerD) || null);
  }
  // ★ 便利贴窗只收到主窗渲染好的 HTML（desktop-note.js: span.innerHTML = 主窗 HTML），
  //   从不调用本引擎的 gpIncludeBoxHtml → window.gpGpDrawerD 恒为 null。
  //   重渲染时不能再调 gpBuildEnumItems(gpRenderGpBodyHtml 需 D)，改为从既有菜单 DOM 读回
  //   已渲染好的 data-content/data-nav-*，这样横式 chips ↔ 直式 select 互换不依赖 D。
  function gpEnumItemsFromRenderedDom(box) {
    if (!box || typeof box.querySelectorAll !== 'function') return [];
    const nodes = box.querySelectorAll('.gp-enum-chip, .gp-enum-select option[value]:not([value=""])') || [];
    return Array.prototype.map.call(nodes, (el) => {
      const name = String(el.getAttribute && el.getAttribute('data-item-name') || '');
      const date = String(el.getAttribute && el.getAttribute('data-nav-date') || '');
      const line = parseInt(el.getAttribute && el.getAttribute('data-nav-line'), 10) || 0;
      const it = {
        kind: String(el.getAttribute && el.getAttribute('data-nav-kind') || 'NAME').toUpperCase(),
        name: name,
        html: '',
        hasNav: !!(el.getAttribute && el.getAttribute('data-nav-name'))
      };
      // 🆕 2026-12-09：日程项目的 DATE/LINE 也要从 DOM 读回，否则横直互换后定位三栏会丢。
      if (date) it.date = date;
      if (line) it.line = line;
      return it;
    }).filter((it) => !!it.name);
  }
  function gpEnumBodyHtmlFromRendered(items, layout, action) {
    const arr = Array.isArray(items) ? items : [];
    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const isSched = (it) => it && (it.kind === 'STICKY' || it.kind === 'SCHEDULE');
    const attr = (it) => {
      const nav = it.hasNav ? ' data-nav-name="' + esc(it.name) + '"' : '';
      const sched = isSched(it)
        ? ' data-nav-date="' + esc(it.date || '') + '" data-nav-line="' + (it.line || 1) + '"' +
          (it.viewKey ? ' data-gp-view-key="' + esc(it.viewKey) + '"' : '') : '';
      return ' data-gp-lazy="1" data-item-name="' + esc(it.name) + '"' +
        ' data-nav-kind="' + esc(it.kind) + '"' + nav + sched;
    };
    const label = (it) => isSched(it) ? '\u{1F4C5} ' + esc(it.name)
      : (it.kind === 'TERM' ? '\u{1F4D6} ' : '') + '{ } ' + esc(it.name);
    const chipLabel = (it) => isSched(it) ? '\u{1F4C5} ' + esc(it.name)
      : (it.kind === 'TERM' ? '\u{1F4D6} ' : '') + '<span class="gp-brace-mark">{ }</span>' + esc(it.name);
    const navBtn = '<button type="button" class="gp-pmenu-nav-btn gp-enum-nav-btn" hidden title="跳转到该内容位置">定位</button>';
    // ★ 2026-12-26：横排 chips 行首加「全部关闭」✕（与 gpEnumBodyHtml 同步）。
    const closeChip = '<button type="button" class="gp-menu-close-chip" data-gp-menu-close="1"' +
      ' title="全部关闭（折叠显示结果）" aria-label="全部关闭">✕</button>';
    let menu;
    if (layout === 'horizontal' || layout === 'menu') {
      menu = '<div class="gp-enum-chips' + (layout === 'menu' ? ' is-menu' : '') + '">' + closeChip + arr.map((it, i) =>
        '<button type="button" class="gp-enum-chip' + (it.hasNav ? '' : ' is-missing') + '" data-enum-idx="' + i + '" data-gp-chip-type="e"' + attr(it) + '>' + chipLabel(it) + '</button>'
      ).join('') + '</div>' + navBtn;
    } else {
      menu = '<div class="gp-pmenu-nav-row"><select class="gp-pmenu-select gp-enum-select" aria-label="选择枚举项目">' +
        '<option value="">请选择…</option>' + arr.map((it, i) =>
          '<option value="' + i + '"' + attr(it) + '>' + label(it) + '</option>').join('') + '</select>' + navBtn + '</div>';
    }
    const content = action === 'show'
      ? '<div class="gp-pmenu-content">选择上方菜单项目以显示内容</div>' : '';
    return menu + content;
  }
  // 🆕 2026-12-09：便利贴窗（D-free）加入/删除项目后的合并——已渲染的项目沿用旧 DOM 的内容，
  //   新加入的项目没有已渲染内容（D 为 null 无法就地解析）→ 给占位，按「保存设定」写回原文后由主窗重绘。
  function gpEnumItemsMergeRendered(box, specs) {
    const rendered = gpEnumItemsFromRenderedDom(box);
    const exact = new Map(), loose = new Map();
    rendered.forEach((it) => {
      const k = String(it.kind || '').toUpperCase();
      const n = String(it.name || '').trim().toLowerCase();
      const ek = k + '\u0000' + n + '\u0000' + String(it.date || '');
      if (!exact.has(ek)) exact.set(ek, it);
      const lk = k + '\u0000' + n;
      if (!loose.has(lk)) loose.set(lk, it);
    });
    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    // 🆕 2026-12-29：通配 spec 在已渲染 DOM 项里按同口径展开，保证便利贴内直式↔横式互换不丢展开项。
    const out = [], seen = new Set();
    const push = (o) => {
      const k = String(o.kind || '').toUpperCase() + '\u0000' +
        String(o.name || '').trim().toLowerCase() + '\u0000' + String(o.date || '');
      if (seen.has(k)) return;
      seen.add(k);
      out.push(o);
    };
    (Array.isArray(specs) ? specs : []).forEach((spec) => {
      const kind = String((spec && spec.kind) || 'NAME').toUpperCase();
      const name = String((spec && spec.name) || '').trim();
      const date = String((spec && spec.date) || '').trim();
      const line = parseInt(spec && spec.line, 10) || 0;
      const hits = name.indexOf('*') >= 0
        ? rendered.filter((it) => String(it.kind || '').toUpperCase() === kind &&
            gpGpNamePatternHit(String(it.name || ''), name) &&
            (!date || String(it.date || '') === date))
        : [exact.get(kind + '\u0000' + name.toLowerCase() + '\u0000' + date) ||
            (!date ? loose.get(kind + '\u0000' + name.toLowerCase()) : null)].filter(Boolean);
      if (hits.length) {
        hits.forEach((hit) => push(Object.assign({}, hit, { kind: kind })));
      } else {
        const item = { kind: kind, name: name, hasNav: false,
          html: '<div class="gp-include-missing">新加入的项目「' + esc(name) +
            '」尚未渲染：按「保存设定」写回原文后由主窗重绘内容。</div>' };
        if (date) item.date = date;
        if (line) item.line = line;
        push(item);
      }
    });
    return out;
  }
  function gpGpEnumRerender(box, parsed, D) {
    if (!box) return;
    const layout = (parsed && parsed.layout) || 'vertical';
    const action = (parsed && parsed.action) || 'show';
    const hasD = !!(D && typeof D.markdown === 'function' && typeof D.inline === 'function');
    // 🆕 2026-12-09：重建前先记下当前选中项序号，重建后静默回填 —— 就算真的因 layout/action 变化而重建
    //   （抽屉调排列/点选方式、hydrate 判定不一致），用户已选好的项目也不该被初始化掉。
    let prevSel = '';
    try {
      const c0 = box.querySelector ? box.querySelector('.gp-enum-chip[data-gp-enum-selected="1"]') : null;
      if (c0) prevSel = String(c0.getAttribute('data-enum-idx') == null ? '' : c0.getAttribute('data-enum-idx'));
      else {
        const s0 = box.querySelector ? box.querySelector('.gp-enum-select') : null;
        if (s0 && s0.value) prevSel = String(s0.value);
      }
    } catch (_) { prevSel = ''; }
    // 🆕 2026-12-09：项目真值也要跟着写回（加入/删除/原文初始化都靠它组字与保存设定）。
    let specs = null;
    if (parsed && Array.isArray(parsed.items)) {
      specs = parsed.items;
      box.setAttribute('data-gp-enum-items', JSON.stringify(specs));
    } else {
      try { specs = JSON.parse(String(box.getAttribute('data-gp-enum-items') || '[]')); } catch (_) { specs = []; }
    }
    // ⛔ 必须先从旧 DOM 读回项目，再覆写 body.innerHTML，否则横式 chips 会被先删掉。
    const items = hasD ? gpBuildEnumItems(parsed, D) : gpEnumItemsMergeRendered(box, specs);
    box.setAttribute('data-gp-enum-layout', layout);
    box.setAttribute('data-gp-enum-action', action);
    const body = box.querySelector ? box.querySelector('.gp-include-body') : null;
    if (body) body.innerHTML = hasD ? gpEnumBodyHtml(items, layout, action, D) : gpEnumBodyHtmlFromRendered(items, layout, action);
    const editor = box.querySelector ? box.querySelector('.gp-enum-items-editor') : null;
    if (editor && editor.outerHTML !== undefined) editor.outerHTML = gpEnumItemsEditorHtml(specs, D);
    const cnt = box.querySelector ? box.querySelector('.gp-list-filter-count') : null;
    if (cnt) cnt.textContent = items.length + '/' + items.length;
    const total = box.querySelector ? box.querySelector('.gp-name-list-total') : null;
    if (total) total.textContent = String(items.length);
    gpGpDrawerSync(box);
    // 🆕 2026-12-09：把重建前的选中项静默回填（⛔不触发 action=jump 的跳转）。
    if (prevSel) {
      try {
        const ref = box.querySelector('.gp-enum-chip[data-enum-idx="' + prevSel + '"]') ||
          box.querySelector('.gp-enum-select option[value="' + prevSel + '"]');
        if (ref) {
          if (ref.tagName === 'OPTION' && ref.parentElement) { try { ref.parentElement.value = prevSel; } catch (_) {} }
          else ref.setAttribute('data-gp-enum-selected', '1');
          const W = typeof window !== 'undefined' ? window : null;
          if (W && typeof W.gpEnumApplySelection === 'function') {
            try { W.gpEnumApplySelection(box, ref, { restore: true }); } catch (_) { /* 回填失败维持未选态 */ }
          }
        }
      } catch (_) { /* 重建后结构异常就维持未选态 */ }
    }
  }
  function gpEnumJump(box, kind, name) {
    if (!name) return;
    const k = String(kind || 'NAME').toUpperCase();
    // 🆕 2026-12-09：日程项的「定位」钮已带 gp-locate-go，交由既有 {locate} 委托处理，⛔不在此另跳。
    if (k === 'STICKY' || k === 'SCHEDULE') return;
    const W = typeof window !== 'undefined' ? window : {};
    // 主窗：直接走桌面跳转核心（calendar-editor.js 暴露到 window）。
    if (typeof W.tlGpReturnPrepare === 'function' && typeof W.tlJumpToGpTerm === 'function') {
      W.tlGpReturnPrepare('main', '', 0, {});
      if (k === 'TERM') W.tlJumpToGpTerm(name);
      else if (typeof W.tlJumpToGpName === 'function') W.tlJumpToGpName(name);
      return;
    }
    // 便利贴窗：复用结果框「定位」按钮的既有 IPC 委托（desktop-note.js 绑 .gp-pmenu-nav-btn）。
    const navBtn = box && box.querySelector ? box.querySelector('.gp-pmenu-nav-btn') : null;
    if (!navBtn) return;
    navBtn.hidden = false;
    navBtn.setAttribute('data-nav-name', name);
    navBtn.setAttribute('data-gp-pmenu-kind', k);
    if (typeof navBtn.click === 'function') navBtn.click();
    navBtn.hidden = true;
  }
  function gpGpEnumInstall() {
    // 🆕 2026-12-09：抽屉「枚举项目编辑器」的加入／删除／名称下拉委托（便利贴窗 D-free 路径）。
    //   ★ 主窗由 calendar-editor.js 的 tl 委托处理（window.__tlEnumEditBound），这里必须在事件当下让位，
    //     ⛔不可只靠「谁先绑」——两边的 document click 都会跑，重复删除会一次砍掉两项。
    if (typeof window !== 'undefined' && !window.__gpEnumEditBound) {
      window.__gpEnumEditBound = true;
      const yielded = () => (typeof window !== 'undefined' && !!window.__tlEnumEditBound);
      const readSpecs = (box) => {
        let specs = [];
        try { specs = JSON.parse(String(box.getAttribute('data-gp-enum-items') || '[]')); } catch (_) { specs = []; }
        return Array.isArray(specs) ? specs : [];
      };
      const commit = (box, specs) => {
        box.setAttribute('data-gp-enum-items', JSON.stringify(specs));
        gpEnumRerenderAdapt(box, {
          items: specs,
          layout: String(box.getAttribute('data-gp-enum-layout') || 'vertical'),
          action: String(box.getAttribute('data-gp-enum-action') || 'show')
        });
      };
      const toast = (msg, bad) => {
        const W = typeof window !== 'undefined' ? window : {};
        if (typeof W.gpEnumToastHook === 'function') { try { W.gpEnumToastHook(msg, bad); } catch (_) { /* 提示失败不影响操作 */ } }
      };
      const syncKind = (sel) => {
        const wrap = sel.closest ? sel.closest('.gp-enum-item-add') : null;
        if (!wrap) return;
        const k = String(sel.value || 'TERM').toUpperCase();
        const sched = k === 'STICKY' || k === 'SCHEDULE';
        const dateEl = wrap.querySelector('.gp-enum-add-date');
        const lineEl = wrap.querySelector('.gp-enum-add-line');
        if (dateEl) { dateEl.disabled = !sched; dateEl.placeholder = sched ? 'YYYY-MM-DD' : '（日程项目才用）'; }
        if (lineEl) lineEl.disabled = !sched;
        const field = wrap.querySelector('.gp-return-name-field');
        const old = field && field.querySelector('.gp-return-name-picks');
        if (old && old.parentNode) old.parentNode.removeChild(old);
      };
      const openPicks = async (wrap) => {
        const sel = wrap.querySelector('.gp-enum-add-kind');
        const nameEl = wrap.querySelector('.gp-enum-add-name');
        const dateEl = wrap.querySelector('.gp-enum-add-date');
        const field = wrap.querySelector('.gp-return-name-field');
        if (!sel || !nameEl || !field) return;
        const k = String(sel.value || 'TERM').toUpperCase();
        const cands = await gpEnumNameCandidates(k, nameEl.value);
        if (!Array.isArray(cands) || !cands.length) {
          toast('找不到符合的' + (k === 'TERM' ? '术语' : (k === 'NAME' ? '围栏名称' : '日程名称')), true);
          return;
        }
        if (!gpShowEnumNamePicks(field, nameEl, dateEl, k, cands)) toast('此窗口没有可用的候选清单', true);
      };
      document.addEventListener('click', (e) => {
        if (yielded()) return;
        const t = e.target && e.target.closest ? e.target : null;
        if (!t) return;
        const box = t.closest('.gp-enum-box');
        if (!box) return;
        const del = t.closest('.gp-enum-item-del');
        if (del) {
          e.preventDefault(); e.stopPropagation();
          const idx = parseInt(del.getAttribute('data-gp-enum-del'), 10);
          const specs = readSpecs(box);
          if (Number.isInteger(idx) && idx >= 0 && idx < specs.length) {
            specs.splice(idx, 1);
            commit(box, specs);
          }
          return;
        }
        const addBtn = t.closest('.gp-enum-add-btn');
        if (addBtn) {
          e.preventDefault(); e.stopPropagation();
          const wrap = addBtn.closest('.gp-enum-item-add');
          if (!wrap) return;
          const sel = wrap.querySelector('.gp-enum-add-kind');
          const nameEl = wrap.querySelector('.gp-enum-add-name');
          const dateEl = wrap.querySelector('.gp-enum-add-date');
          const lineEl = wrap.querySelector('.gp-enum-add-line');
          const k = String((sel && sel.value) || 'TERM').toUpperCase();
          const name = String((nameEl && nameEl.value) || '').trim();
          if (!name) { toast('请先填名称（或从 ▼ 清单挑一个）', true); if (nameEl) nameEl.focus(); return; }
          const sched = k === 'STICKY' || k === 'SCHEDULE';
          const date = String((dateEl && dateEl.value) || '').trim();
          const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || {};
          const isViewName = !!(S.isViewScheduleName && S.isViewScheduleName(name));
          if (sched && !isViewName && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            toast('日程项目的日期请填 YYYY-MM-DD（从 ▼ 清单挑会自动带入）', true);
            if (dateEl) dateEl.focus();
            return;
          }
          const it = { kind: k, name: name };
          if (sched) { it.date = date; it.line = Math.max(1, parseInt(lineEl && lineEl.value, 10) || 1); }
          const specs = readSpecs(box);
          specs.push(it);
          commit(box, specs);   // 重绘会连新增列一起重建＝自动清空输入
          return;
        }
        const caret = t.closest('.gp-enum-item-add .gp-return-name-caret');
        if (caret) {
          e.preventDefault(); e.stopPropagation();
          const wrap = caret.closest('.gp-enum-item-add');
          if (wrap) openPicks(wrap);
        }
      });
      document.addEventListener('change', (e) => {
        if (yielded()) return;
        const sel = e.target && e.target.classList && e.target.classList.contains('gp-enum-add-kind') ? e.target : null;
        if (sel) syncKind(sel);
      });
      document.addEventListener('dblclick', (e) => {
        if (yielded()) return;
        const t = e.target && e.target.classList && e.target.classList.contains('gp-enum-add-name') ? e.target : null;
        if (!t) return;
        const wrap = t.closest ? t.closest('.gp-enum-item-add') : null;
        if (wrap) openPicks(wrap);
      });
    }
    if (typeof window !== 'undefined' && window.__gpEnumBound) return;
    if (typeof window !== 'undefined') window.__gpEnumBound = true;
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    const apply = (box, ref, opts) => {
      if (!box || !ref) return;
      // 🆕 2026-12-09：选中胶囊描边 —— 选中态只留在当前这一颗（class 与 data 标记双写，CSS 两者都认）。
      //   ⛔不可只加不清：否则点第二颗后第一颗仍带粗边框；也不可只留 data 标记（主进程注入的旧标记会残留）。
      try {
        const chipsAll = box.querySelectorAll ? box.querySelectorAll('.gp-enum-chip') : [];
        Array.prototype.forEach.call(chipsAll, (c) => {
          if (c.classList) c.classList.remove('is-selected');
          if (c.removeAttribute) c.removeAttribute('data-gp-enum-selected');
        });
        if (ref.classList && ref.classList.contains && ref.classList.contains('gp-enum-chip')) {
          ref.classList.add('is-selected');
          ref.setAttribute('data-gp-enum-selected', '1');
        }
      } catch (_) { /* 描边失败不影响内容回填 */ }
      // 🆕 2026-12-09：opts.restore=true ＝ 翻页/重绘后的「静默回填」——只补内容与定位钮，
      //   ⛔不可再触发 action=jump 的跳转（否则翻页回来会自己跳走）。
      const restore = !!(opts && opts.restore);
      const action = String(box.getAttribute('data-gp-enum-action') || 'show');
      const name = String(ref.getAttribute('data-nav-name') || '').trim();
      const kind = String(ref.getAttribute('data-nav-kind') || 'NAME');
      const sched = kind === 'STICKY' || kind === 'SCHEDULE';
      const navBtn = box.querySelector ? box.querySelector('.gp-enum-nav-btn') : null;
      // 🆕 2026-12-09：日程项把 {locate} 三栏写进「定位」钮，点它即走既有定位链（便利贴窗走 IPC）。
      if (navBtn) {
        if (sched && name) {
          navBtn.classList.add('gp-locate-go');
          navBtn.setAttribute('data-gp-locate-title', name);
          navBtn.setAttribute('data-gp-locate-date', String(ref.getAttribute('data-nav-date') || ''));
          navBtn.setAttribute('data-gp-locate-line', String(parseInt(ref.getAttribute('data-nav-line'), 10) || 1));
          if (ref.getAttribute('data-gp-view-key')) navBtn.setAttribute('data-gp-view-key', String(ref.getAttribute('data-gp-view-key')));
          else navBtn.removeAttribute('data-gp-view-key');
        } else {
          navBtn.classList.remove('gp-locate-go');
          navBtn.removeAttribute('data-gp-locate-title');
          navBtn.removeAttribute('data-gp-locate-date');
          navBtn.removeAttribute('data-gp-locate-line');
          navBtn.removeAttribute('data-gp-view-key');
        }
      }
      if (action === 'jump') {
        // 🆕 2026-12-09：静默回填不跳转（翻页回来不该自己跳走）。
        if (restore) return;
        // 主窗已由 calendar-editor.js 的 enum 委托处理，避免双跳。
        if (typeof window !== 'undefined' && window.__tlEnumBound) return;
        if (!name) return;
        if (sched) {
          if (navBtn && typeof navBtn.click === 'function') navBtn.click();
          return;
        }
        gpEnumJump(box, kind, name);
        return;
      }
      const out = box.querySelector ? box.querySelector('.gp-pmenu-content') : null;
      if (out) gpLazyFill(ref, out, '选择上方菜单项目以显示内容');
      if (navBtn) {
        navBtn.hidden = !name;
        navBtn.setAttribute('data-gp-pmenu-kind', kind);
        if (name) navBtn.setAttribute('data-nav-name', name);
        else navBtn.removeAttribute('data-nav-name');
      }
    };
    // 🆕 2026-12-09：给渲染端一个「静默回填」入口（便利贴窗 noteRestorePmenuSelection 用），
    //   回填口径与点选完全一致（含日程项的 gp-locate-go 三栏），⛔不要另写一份回填逻辑。
    if (typeof window !== 'undefined') window.gpEnumApplySelection = (box, ref, opts) => apply(box, ref, opts);
    document.addEventListener('change', (e) => {
      const sel = e.target && e.target.classList && e.target.classList.contains('gp-enum-select') ? e.target : null;
      if (!sel) return;
      const box = sel.closest ? sel.closest('.gp-enum-box') : null;
      const opt = sel.selectedOptions && sel.selectedOptions[0];
      if (box && opt && opt.value) apply(box, opt);
    });
    document.addEventListener('click', (e) => {
      // ★ 2026-12-26：enum 横排 chips 行首的「全部关闭」✕（便利贴窗，与主窗 calendar-editor.js 同步）
      //   清选中态＋清空内容区。⛔必须在 .gp-enum-chip 分支前。
      const closeBtn = e.target && e.target.closest && e.target.closest('.gp-menu-close-chip[data-gp-menu-close]');
      if (closeBtn) {
        const ebox = closeBtn.closest ? closeBtn.closest('.gp-enum-box') : null;
        if (!ebox) return;   // 不属于 enum 框 → 交给 {menu} 的委托处理
        e.preventDefault(); e.stopPropagation();
        Array.prototype.forEach.call(ebox.querySelectorAll('.gp-enum-chip') || [], (c) => {
          if (c.classList) c.classList.remove('is-selected');
          if (c.removeAttribute) c.removeAttribute('data-gp-enum-selected');
        });
        const out = ebox.querySelector ? ebox.querySelector('.gp-pmenu-content') : null;
        if (out) out.innerHTML = '选择上方菜单项目以显示内容';
        return;
      }
      const chip = e.target && e.target.closest && e.target.closest('.gp-enum-chip');
      if (!chip) return;
      const box = chip.closest ? chip.closest('.gp-enum-box') : null;
      if (box) { e.preventDefault(); e.stopPropagation(); apply(box, chip); }
    });
  }
  gpGpEnumInstall();
  // 🆕 {menu} 点选：主窗由 calendar-editor.js 的 tl 委托处理；便利贴窗走这里（D-free）。
  //   window.gpMenuApplySelection 供 noteRestorePmenuSelection 静默回填已注入的选中项。
  // 🆕 2026-12-10：gp 端菜单项编辑器——真值读写/重建框（便利贴窗用；主窗由 tl 端同口径处理）。
  function gpMenuReadSpecs(box) {
    let specs = [];
    try { specs = JSON.parse(String(box && box.getAttribute ? box.getAttribute('data-gp-menu-items') || '[]' : '[]')); } catch (_) { specs = []; }
    return Array.isArray(specs) ? specs : [];
  }
  // ★ 2026-12-29：{menu} 子窗体编辑回填时，便利贴窗可能刚收到主进程内容同步而重建了整块 HTML，
  //   点击时捕获的 boxEdit 已成 detached 节点 → 回填看似「毫无变化」。
  //   回调发生时按「当前指令原文」重新定位活着的菜单框，优先选属性调整正开着的那一个。
  function gpMenuResolveLiveBox(box, key) {
    if (box && box.isConnected !== false) return box;
    if (typeof document === 'undefined' || !document.querySelectorAll) return box;
    const boxes = Array.prototype.slice.call(document.querySelectorAll('.gp-menu-box') || []);
    const k = String(key || '');
    let best = null;
    boxes.forEach((b) => {
      if (k && String(b.getAttribute('data-gp-menu-key') || '') !== k) return;
      if (b.querySelector('.gp-param-drawer.is-open')) { best = b; return; }
      if (!best) best = b;
    });
    return best || box;
  }
  // ★ 2026-12-10：翻页/重绘后若 chip 意外缺失（结果 HTML 覆盖菜单项等），用真值重建，
  //   保证菜单项永远可点选；有 chip 时不改动，避免覆盖主进程注入的选中标记。
  function gpMenuEnsureChips(box) {
    if (!box || !box.querySelector) return 0;
    const wrap = box.querySelector('.gp-menu-chips');
    if (!wrap) return 0;
    // ★ 2026-12-24：重建时确保「全部关闭」徽标存在且始终在最前
    if (!wrap.querySelector('.gp-menu-close-chip')) {
      const cb = document.createElement('button');
      cb.type = 'button';
      cb.className = 'gp-menu-close-chip';
      cb.setAttribute('data-gp-menu-close', '1');
      cb.setAttribute('title', '全部关闭（折叠显示结果）');
      cb.setAttribute('aria-label', '全部关闭');
      cb.textContent = '✕';
      wrap.insertBefore(cb, wrap.firstChild);
    }
    const have = wrap.querySelectorAll ? wrap.querySelectorAll('.gp-menu-chip').length : 0;
    if (have > 0) return have;
    const specs = gpMenuReadSpecs(box);
    if (!specs.length) return 0;
    specs.forEach((it, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'gp-menu-chip';
      b.setAttribute('data-menu-idx', String(i));
      b.setAttribute('data-menu-directive', String((it && it.directive) || ''));
      const chipT = gpChipTypeOfDirective(it && it.directive);
      if (chipT) b.setAttribute('data-gp-chip-type', chipT);
      b.setAttribute('data-gp-lazy', '1');
      b.textContent = String((it && it.label) || '');
      wrap.appendChild(b);
    });
    return specs.length;
  }
  if (typeof window !== 'undefined' && !window.__calMenuBound && !window.__tlMenuBound) {
    window.gpMenuEnsureChips = gpMenuEnsureChips;
    // ★ 2026-12-28：便利贴窗点击 whereuse 定位时，从去重 payload 回填 anchor.gpManualLines
    window.gpWhereuseRehydrateLines = gpWhereuseRehydrateLines;
  }
  // ★ 2026-12-29：正文被主进程刷新重建前，暂存尚未「↓ 保存设定」的 {menu} 项目编辑；
  //   重建后按「文本中的指令」原文＋同原文出现序号回填。
  //   典型触发：点项目「✎ 指令」→ noteMarkerShowForm 取名称候选 → sticky-note-order
  //   → 主窗重算 sticky-note-sync → 便利贴 applyNoteContent 重建 body → 旧 DOM 的 dirty 项目丢失。
  function gpMenuSourceKey(box) {
    const dirEl = box && box.querySelector ? box.querySelector('.gp-include-directive') : null;
    return String(dirEl ? dirEl.textContent || ''
      : (box && box.getAttribute ? box.getAttribute('data-gp-menu-key') || '' : '')).trim();
  }
  function gpCaptureDirtyMenus(root) {
    const out = [];
    if (!root || !root.querySelectorAll) return out;
    const counter = new Map();
    Array.prototype.slice.call(root.querySelectorAll('.gp-menu-box') || []).forEach((box) => {
      const src = gpMenuSourceKey(box);
      const seq = counter.get(src) || 0;
      counter.set(src, seq + 1);
      if (!box.getAttribute || box.getAttribute('data-gp-menu-dirty') !== '1') return;
      const specs = gpMenuReadSpecs(box);
      if (specs.length) out.push({ src: src, seq: seq, specs: specs });
    });
    return out;
  }
  function gpRestoreDirtyMenus(root, saved) {
    if (!root || !root.querySelectorAll || !Array.isArray(saved) || !saved.length) return 0;
    const bySrc = new Map();
    Array.prototype.slice.call(root.querySelectorAll('.gp-menu-box') || []).forEach((box) => {
      const src = gpMenuSourceKey(box);
      if (!bySrc.has(src)) bySrc.set(src, []);
      bySrc.get(src).push(box);
    });
    let n = 0;
    saved.forEach((rec) => {
      const box = (bySrc.get(rec.src) || [])[rec.seq || 0];
      if (!box) return;
      gpMenuRerender(box, rec.specs, (typeof window !== 'undefined' && window.gpGpDrawerD) || null);
      n++;
    });
    return n;
  }
  function gpMenuRerender(box, specs, D, opts) {
    if (!box) return;
    const dirty = !(opts && opts.dirty === false);
    box.setAttribute('data-gp-menu-items', JSON.stringify(specs));
    if (dirty) box.setAttribute('data-gp-menu-dirty', '1');
    else box.removeAttribute('data-gp-menu-dirty');
    const editor = box.querySelector ? box.querySelector('.gp-menu-items-editor') : null;
    if (editor && editor.outerHTML !== undefined) editor.outerHTML = gpMenuItemsEditorHtml(specs, D || { esc: gpMenuEsc });
    const chipsWrap = box.querySelector ? box.querySelector('.gp-menu-chips') : null;
    if (chipsWrap) {
      // ★ 2026-12-28：全懒渲染——重建 chip 只保留指令元数据，内容点选时现算。
      const oldChips = chipsWrap.querySelectorAll
        ? Array.prototype.slice.call(chipsWrap.querySelectorAll('.gp-menu-chip')) : [];
      let selectedIdx = '';
      oldChips.forEach((c) => {
        if (selectedIdx === '' && (c.getAttribute('data-gp-menu-selected') === '1' || c.classList.contains('is-selected'))) {
          selectedIdx = String(c.getAttribute('data-menu-idx') || '');
        }
      });
      chipsWrap.textContent = '';
      specs.forEach((it, i) => {
        const dir = String((it && it.directive) || '');
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'gp-menu-chip';
        b.setAttribute('data-menu-idx', String(i));
        b.setAttribute('data-menu-directive', dir);
        const chipT = gpChipTypeOfDirective(dir);
        if (chipT) b.setAttribute('data-gp-chip-type', chipT);
        b.setAttribute('data-gp-lazy', '1');
        b.textContent = String((it && it.label) || '');
        if (selectedIdx !== '' && String(i) === selectedIdx) {
          b.classList.add('is-selected');
          b.setAttribute('data-gp-menu-selected', '1');
        }
        chipsWrap.appendChild(b);
      });
    }
    const total = box.querySelector ? box.querySelector('.gp-name-list-total') : null;
    if (total) total.textContent = String(specs.length);
    const cnt = box.querySelector ? box.querySelector('.gp-list-filter-count') : null;
    if (cnt) cnt.textContent = specs.length + ' 项';
    // ★ 2026-12-10：只更新「当前指令」，⛔不可覆盖 .gp-include-directive。
    //   那是「文本中的指令」原文，保存设定时要拿它当 oldDir 去原文里定位；
    //   一旦在确认阶段被改成新指令，就会找不到原指令而写回失败。
    let built = '';
    try { built = String(gpGpDrawerBuildDirective(box) || ''); } catch (_) { built = ''; }
    if (built) box.setAttribute('data-gp-menu-key', built);
    if (typeof gpGpDrawerSync === 'function') gpGpDrawerSync(box);
    box.removeAttribute('data-gp-menu-restored');
  }
  function gpGpMenuInstall() {
    if (typeof window !== 'undefined' && window.__gpMenuBound) return;
    if (typeof window !== 'undefined') window.__gpMenuBound = true;
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    const apply = (box, chip, opts) => {
      if (!box || !chip) return;
      const restore = !!(opts && opts.restore);
      const chipsAll = box.querySelectorAll ? box.querySelectorAll('.gp-menu-chip') : [];
      Array.prototype.forEach.call(chipsAll, (c) => {
        if (c.classList) c.classList.remove('is-selected');
        if (c.removeAttribute) c.removeAttribute('data-gp-menu-selected');
      });
      if (chip.classList) chip.classList.add('is-selected');
      chip.setAttribute('data-gp-menu-selected', '1');
      const out = box.querySelector ? box.querySelector('.gp-menu-content') : null;
      if (out) gpLazyFill(chip, out, '');
      if (restore) box.setAttribute('data-gp-menu-restored', '1');
    };
    // LITE 同页可能也载本引擎；cal 自己有记忆，不能让 VIEW 的 apply 盖掉它。
    if (typeof window !== 'undefined' && !window.__calMenuBound && !window.__tlMenuBound) window.gpMenuApplySelection = apply;
    document.addEventListener('click', (e) => {
      // 主窗同时载 VIEW 与 tl、LITE 同时载 VIEW 与 cal；事件当下查标记让位（⛔不能靠谁先绑）。
      if (typeof window !== 'undefined' && (window.__tlMenuBound || window.__calMenuBound)) return;
      const t = e.target && e.target.closest ? e.target : null;
      if (!t) return;
      // 🆕 菜单项编辑器（便利贴窗里由本端处理；主窗已让位给 tl 端）。
      const boxEdit = t.closest('.gp-menu-box');
      if (boxEdit) {
        const del = t.closest('.gp-menu-item-del');
        if (del) {
          e.preventDefault(); e.stopPropagation();
          const idx = parseInt(del.getAttribute('data-gp-menu-del'), 10);
          const specs = gpMenuReadSpecs(boxEdit);
          if (Number.isInteger(idx) && idx >= 0 && idx < specs.length) { specs.splice(idx, 1); gpMenuRerender(boxEdit, specs); }
          return;
        }
        const add = t.closest('.gp-menu-add-btn');
        if (add) {
          e.preventDefault(); e.stopPropagation();
          const wrap = add.closest('.gp-menu-item-add');
          const label = String((wrap && wrap.querySelector('.gp-menu-add-label') && wrap.querySelector('.gp-menu-add-label').value) || '').trim();
          const dir = String((wrap && wrap.querySelector('.gp-menu-add-dir') && wrap.querySelector('.gp-menu-add-dir').value) || '').trim();
          if (!label) return;
          const specs = gpMenuReadSpecs(boxEdit);
          specs.push({ label: label, quote: gpMenuQuote(label), directive: dir });
          gpMenuRerender(boxEdit, specs);
          return;
        }
        const edit = t.closest('.gp-menu-item-edit');
        if (edit) {
          e.preventDefault(); e.stopPropagation();
          const idx = parseInt(edit.getAttribute('data-gp-menu-edit'), 10);
          const specs = gpMenuReadSpecs(boxEdit);
          if (!Number.isInteger(idx) || idx < 0 || idx >= specs.length) return;
          const orig = String(specs[idx].directive || '');
          const menuKey = String(boxEdit.getAttribute('data-gp-menu-key') || '');
          const api = (typeof window.noteMarkerEditDirective === 'function') ? window.noteMarkerEditDirective
            : (typeof window.tlMkEditDirective === 'function' ? window.tlMkEditDirective : null);
          if (!api) return;
          api(orig, (newDir) => {
            const liveBox = gpMenuResolveLiveBox(boxEdit, menuKey);
            const live = gpMenuReadSpecs(liveBox);
            if (Number.isInteger(idx) && idx < live.length) {
              live[idx].directive = String(newDir || '').trim();
              gpMenuRerender(liveBox, live);
            }
          });
          return;
        }
      }
      // ★ 2026-12-24：「全部关闭」徽标——清选中态＋清空结果区，回到未选择前的状态（⛔必须在 chip 分支前）
      const closeBtn = t.closest('.gp-menu-close-chip[data-gp-menu-close]');
      if (closeBtn) {
        e.preventDefault(); e.stopPropagation();
        const cbox = closeBtn.closest ? closeBtn.closest('.gp-menu-box') : null;
        if (!cbox) return;
        Array.prototype.forEach.call(cbox.querySelectorAll('.gp-menu-chip') || [], (c) => {
          if (c.classList) c.classList.remove('is-selected');
          if (c.removeAttribute) c.removeAttribute('data-gp-menu-selected');
        });
        const out = cbox.querySelector ? cbox.querySelector('.gp-menu-content') : null;
        if (out) out.innerHTML = '';
        return;
      }
      const chip = t.closest('.gp-menu-chip');
      if (!chip) return;
      const box = chip.closest ? chip.closest('.gp-menu-box') : null;
      if (!box) return;
      e.preventDefault(); e.stopPropagation();
      apply(box, chip);
    });
    document.addEventListener('change', (e) => {
      if (typeof window !== 'undefined' && (window.__tlMenuBound || window.__calMenuBound)) return;
      const el = e.target && e.target.classList && e.target.classList.contains('gp-menu-item-label') ? e.target : null;
      if (!el) return;
      const box = el.closest ? el.closest('.gp-menu-box') : null;
      if (!box) return;
      const idx = parseInt(el.getAttribute('data-gp-menu-label'), 10);
      const specs = gpMenuReadSpecs(box);
      if (!Number.isInteger(idx) || idx < 0 || idx >= specs.length) return;
      specs[idx].label = String(el.value || '').trim();
      specs[idx].quote = gpMenuQuote(specs[idx].label);
      gpMenuRerender(box, specs);
    });
  }
  gpGpMenuInstall();
  function gpExpandGpEnums(text, renderInsert, D, baseLine) {
    const src = String(text == null ? '' : text);
    if (!GP_ENUM_RE_ANY.test(src)) return src;
    const base = Number.isFinite(+baseLine) ? +baseLine : 0;
    return src.replace(GP_ENUM_RE_ONE, (m, offset) => {
      const p = gpParseEnumToken(m);
      const srcLine = base + src.slice(0, offset).split('\n').length - 1;
      return renderInsert(p, gpBuildEnumItems(p, D), m, p.showDirective, p.folded, srcLine);
    });
  }
  // ========== 🆕 2026-11-21：{list TERM} 术语清单（共享 VIEW 引擎） ==========
  const GP_TERM_LIST_RE_ANY = /\{list\s+TERM\b[^}]*\}/i;
  const GP_TERM_LIST_RE_ONE = /\{list\s+TERM\b[^}]*\}/gi;
  function gpTermNameOf(inner) {
    const full = String(inner == null ? '' : inner).trim();
    if (!full) return '';
    const i = full.indexOf(':');
    const term = (i < 0 ? full : full.slice(0, i)).trim();
    if (!term || /^(dl|cp|cr|remind|bookmark|alert)$/i.test(term)) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(term)) return '';
    return term;
  }
  // 与桌面 tlCollectTerms 同口径：[[term:…]] 的标题＋备注命中，与围栏 TERM= 的每一处都计数。
  function gpCollectGpTermList(pattern, D) {
    const out = new Map();
    const bump = (nm, hasFence) => {
      const name = String(nm || '').trim();
      if (!name || !gpGpNamePatternHit(name, pattern)) return;
      const key = name.toLowerCase();
      const hit = out.get(key);
      if (hit) {
        hit.count++;
        if (hasFence) hit.hasFence = true;   // 🆕 2026-11-22：围栏 TERM= 命中 → 有详细说明
      } else {
        out.set(key, { name, count: 1, hasFence: hasFence === true });
      }
    };
    const events = (D && D.gpEvents) || [];
    (Array.isArray(events) ? events : []).forEach((ev) => {
      if (!ev) return;
      [ev.title, ev.notes].forEach((txt) => {
        String(txt == null ? '' : txt).replace(/\[\[([^\]\n]+)\]\]/g, (m, inner) => {
          bump(gpTermNameOf(inner)); return m;
        });
      });
      if (!ev.notes) return;
      const lines = String(ev.notes).replace(/\r\n/g, '\n').split('\n');
      (gpFenceScan(lines).ranges || []).forEach((r) => {
        const a = extractGpAttrsLocal(lines[r.start] || '');
        if (a && a.termName) bump(a.termName, true);
      });
    });
    return out;
  }
  function gpTermListBoxHtml(list, showCount, directive, folded, D, pattern, showDirective, onlyFenced) {
    const showDir = showDirective !== false;
    const entries = Array.from(list.values());
    const visible = (it) => gpGpNamePatternHit(it.name, pattern) && (!onlyFenced || it.hasFence);
    const initCount = entries.filter(visible).length;
    const toMenu = gpParseListToken(directive, 'TERM').toMenu === true;
    const menuItems = toMenu ? gpTermMenuItems(entries, pattern, onlyFenced, D) : null;
    const filterBar = '<div class="gp-list-filter-bar">' + gpFilterInputHtml(D, 'TERM', 'data-gp-temp-param="pattern" aria-label="临时关键字过滤" placeholder="输入关键字过滤（可用 * 通配，不写入文件）" value="' + D.esc(pattern || '') + '"') +
      gpSchemaToggles(D, 'list:TERM', { onlyFenced: !!onlyFenced, showCount: !!showCount, toMenu: !!toMenu, showDirective: showDir, folded: !!folded }) +
      '<span class="gp-list-filter-count">' + (toMenu ? menuItems.length : initCount) + '/' + entries.length + '</span></div>';
    const body = toMenu ? gpScheduleMenuBodyHtml(menuItems, D) : (initCount
      ? '<ul class="gp-name-list">' + entries.map((it) => {
          const cnt = ' <span class="gp-name-list-count"' + (showCount ? '' : ' hidden') + '>(' + it.count + ')</span>';
          const fenceBrace = it.hasFence ? '<span class="gp-brace-mark" title="有围栏详细说明">{ }</span> ' : '';
          const navAttr = it.hasFence ? ' data-gp-term-nav="' + D.esc(it.name) + '"' : '';
          const hide = visible(it) ? '' : ' hidden';
          return '<li' + hide + ' data-list-item-name="' + D.esc(it.name) + '"' + (it.hasFence ? ' data-gp-has-fence="1"' : '') + '><span class="tl-term-cap" data-term="' + D.esc(it.name) + '"' + navAttr +
            ' title="术语：' + D.esc(it.name) + (it.hasFence ? '（点击定位到围栏）' : '') + '">📖 ' + fenceBrace + D.esc(it.name) + '</span>' + cnt + '</li>';
        }).join('') + '</ul>'
      : gpGpListMissingHtml('term', pattern, D));
    const fold = gpGpFoldControlHtml(folded, showDir);
    const legend = '<legend class="gp-include-label">' + fold +
      '<span class="gp-include-badge is-term" title="术语清单">\u{1F4D6}</span>' + (toMenu ? '选单指令' : '术语清单') +
      ' <span class="gp-name-list-total"' + ((toMenu || showCount) ? '' : ' hidden') + '>' +
      (toMenu ? menuItems.length : initCount) + '</span></legend>';
    const attrs = toMenu
      ? ' gp-pmenu-box gp-menu-box" data-gp-list-as-menu="1" data-gp-menu="1"' +
        ' data-gp-menu-items="' + D.esc(JSON.stringify(menuItems.map((it) => ({ label: it.label, quote: it.quote, directive: it.directive })))) + '"' +
        ' data-gp-menu-key="' + D.esc(String(directive || '')) + '"'
      : '"';
    return '<fieldset class="gp-include-box gp-name-list-box gp-term-list-box' + attrs +
      ' data-gp-term-list="1"' +
      ' data-gp-list-pattern="' + D.esc(pattern || '') + '"' +
      (onlyFenced ? ' data-gp-only-fenced="1"' : '') + '>' + legend +
      '<div class="gp-include-directive">' + D.esc(gpGpMacroDisplayDirective(directive || '')) + '</div>' + gpGpExecDirectiveHtml(showDir, gpGpMacroDisplayDirective(directive || '')) + gpGpDrawerHtml(filterBar) +
      '<div class="gp-include-body">' + body + '</div></fieldset>';
  }
  // 🆕 {gp} / {gp:名称} 分组标记解析（与 calendar-editor.js::tlGpKeyOfLine 同口径）。
  //   null＝无标记；''＝{gp} 无名组；名称＝{gp:名称}。VIEW 投影贴的排序单元必须以此为准，
  //   不能把「连续同名 {gp} 的 3 行」拆成 3 个 .vsr-sort-unit，否则排序会当 3 个小事件。
  function gpKeyOf(raw) {
    const m = String(raw == null ? '' : raw).match(/\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}]*)\}(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/i);
    if (!m) return null;
    return String(m[1] || '').trim();
  }
  // 把一组命中切成「编辑单元」：
  //   ① 连续且 group 名相同的 {gp} 行 → 一个单元（覆盖 task 分支，组内 checkbox 也只算一颗圆点）；
  //   ② 其余沿用旧口径：连续同类非 task 行合并、task 行各自独立。
  //   名称不同 / 中间夹无标记行 / 同名但不连续 → 各自成组（组＝连续区段，不做全域合并）。
  //   ⚠️ 空白行规则（2026-11-06）：投影贴只收「命中行」，来源的纯空白行根本不会进 hits，
  //      因此被空白行隔开的两段同 key {gp} 在 hits 里天然相邻 → 本来就合并成 1 个排序单元。
  //      h.sep 是「列表行后接非列表行」时插入的**虚拟**分隔，不是来源空白行，必须继续丢弃；
  //      绝不能塞进 gp 单元，否则 data-text 与显示内容会多出一条来源没有的空行。
  function groupHitsIntoUnits(hits) {
    const units = [];
    let cur = null;        // 普通合并单元 {cat, task:false, hits}
    let gpCur = null;      // {gp} 合并单元 {gp, task:false, hits, fg, bg, anim, alert, termName}
    const flushGp = () => { if (gpCur) { units.push(gpCur); gpCur = null; } };
    (hits || []).forEach((h) => {
      if (h.sep) return;   // 虚拟空行只作分隔、不打断连续性（沿用旧行为）
      // 🆕 块级群优先：同一个 {gpX}…{/gpX} 区间的命中行共用一个虚拟 key；
      //    前缀 '\u0000blk' 保证绝不会与任何行尾 {gpX} 的真实 key 撞名。
      const gp = (h.blockGp != null) ? h.blockGp : gpKeyOf(h.raw);
      if (gp !== null) {
        if (cur) { units.push(cur); cur = null; }
        if (gpCur && gpCur.gp === gp) gpCur.hits.push(h);
        // 🆕 2026-11-09：gp unit 带上 attrs（fg/bg），从第一个 hit 拿（整块 hits 的 attrs 全相同）
        else { flushGp(); gpCur = { gp: gp, task: false, hits: [h], fg: h.gpFg || '', bg: h.gpBg || '', anim: h.gpAnim || '', alert: !!h.gpAlert, termName: h.gpTermName || '', name: h.gpName || '', railStyle: h.gpRailStyle || '', railA: h.gpRailA || '', railB: h.gpRailB || '', folded: (h.gpFolded === true) ? true : (h.gpFolded === false) ? false : null }; }
        return;
      }
      flushGp();
      if (h.task) { if (cur) units.push(cur); units.push({ task: true, hits: [h] }); cur = null; return; }
      const cat = viewMergeCategory(h);
      if (cur && !cur.task && cur.cat === cat) cur.hits.push(h);
      else { if (cur) units.push(cur); cur = { cat: cat, task: false, hits: [h] }; }
    });
    flushGp();
    if (cur) units.push(cur);
    return units;
  }
  // ── 顏色名解析（2026-11-09，擴展：深/浅/淡 級別前綴） ──
  const CN_COLORS = {
    '红': '#e74c3c', '橙': '#e67e22', '黄': '#f1c40f', '金': '#d4af37',
    '粉': '#ff6b9d', '紫': '#8e44ad', '蓝': '#3498db',
    '绿': '#27ae60', '青': '#1abc9c', '灰': '#95a5a6', '黑': '#2c3e50', '白': '#ecf0f1',
    '卡其': '#bdb76b', '棕': '#8b5a2b', '酒红': '#722f37', '米': '#f5f0dc'
  };
  function _hexToHsl(hex) {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16) / 255;
    const g = parseInt(h.slice(2, 4), 16) / 255;
    const b = parseInt(h.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let hh, s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) { case r: hh = (g - b) / d + (g < b ? 6 : 0); break; case g: hh = (b - r) / d + 2; break; default: hh = (r - g) / d + 4; }
      hh /= 6;
    } else hh = 0;
    return { h: hh * 360, s: s * 100, l: l * 100 };
  }
  function _hslToHex(hsl) {
    const h = hsl.h / 360, s = hsl.s / 100, l = hsl.l / 100;
    function hue2rgb(p, q, t) {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1/6) return p + (q - p) * 6 * t;
      if (t < 1/2) return q;
      if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
      return p;
    }
    let r, g, b;
    if (s === 0) { r = g = b = l; }
    else {
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      r = hue2rgb(p, q, h + 1/3); g = hue2rgb(p, q, h); b = hue2rgb(p, q, h - 1/3);
    }
    const toHex = (v) => Math.round(v * 255).toString(16).padStart(2, '0');
    return '#' + toHex(r) + toHex(g) + toHex(b);
  }
  function _shiftBrightness(baseHex, op, n) {
    const hsl = _hexToHsl(baseHex);
    let newL = hsl.l;
    if (op === '+') newL = hsl.l * (1 - Math.min(10, n) / 10 * 0.75);
    else if (op === '-') newL = hsl.l + (100 - hsl.l) * Math.min(10, n) / 10 * 0.75;
    else if (op === '深') newL = hsl.l * 0.65;
    else if (op === '浅') newL = hsl.l + (100 - hsl.l) * 0.28;
    else if (op === '淡') newL = hsl.l + (100 - hsl.l) * 0.48;
    newL = Math.max(3, Math.min(97, newL));
    return _hslToHex({ h: hsl.h, s: hsl.s, l: newL });
  }
  function resolveColorNameLocal(input) {
    if (!input) return '';
    // ★ 渲染轨才可归一化：Unicode 连字符（‑ / – / − / － 等）统一成 ASCII '-'，
    //   否则「金‑7 / 黑‑2」原样注入 --gp-bg → 非法 CSS 值 → 抽屉背景透明（写回仍保留原文）。
    const s = String(input).trim().replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-');
    if (!s) return '';
    const gm = s.match(/^渐变\s*\(\s*([^→)]+)\s*→\s*([^)]+)\s*\)$/);
    if (gm) {
      const a = resolveColorNameLocal(gm[1]);
      const b = resolveColorNameLocal(gm[2]);
      if (a && b) return 'linear-gradient(135deg, ' + a + ', ' + b + ')';
    }
    const nm = s.match(/^(.+?)\s*([+\-])\s*(\d+)$/);
    if (nm) {
      const base = nm[1].trim(), op = nm[2], n = parseInt(nm[3], 10);
      const baseHex = CN_COLORS[base];
      if (baseHex && n >= 1 && n <= 10) return _shiftBrightness(baseHex, op, n);
    }
    const tm = s.match(/^(深|浅|淡)(.+)$/);
    if (tm) {
      const op = tm[1], base = tm[2].trim();
      const baseHex = CN_COLORS[base];
      if (baseHex) return _shiftBrightness(baseHex, op);
    }
    if (CN_COLORS[s]) return CN_COLORS[s];
    if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s)) return s;
    if (/^(rgb|rgba|hsl|hsla)\s*\(/i.test(s)) return s;
    return s;
  }
  function extractGpAttrsLocal(line) {
    const s = String(line == null ? '' : line);
    let m = s.trim().match(/^\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}]*)\}[ \t]*$/i);
    if (m) return parseGpAttrLocal(m[1]);
    m = s.match(/\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}]*)\}(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/i);
    if (m) return parseGpAttrLocal(m[1]);
    return { key: '', fg: '', bg: '', anim: '', alert: false, termName: '', name: '', railStyle: '', railA: '', railB: '', folded: null };
  }
  function parseGpAttrLocal(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return { key: '', fg: '', bg: '', anim: '', alert: false, termName: '', name: '', railStyle: '', railA: '', railB: '', folded: null };
    const pipe1 = s.indexOf('|');
    if (pipe1 < 0) return { key: s, fg: '', bg: '', anim: '', alert: false, termName: '', name: '', railStyle: '', railA: '', railB: '', folded: null };
    const key = s.slice(0, pipe1).trim();
    const rest = s.slice(pipe1 + 1);
    const pipe2 = rest.indexOf('|');
    const attrsPart = pipe2 >= 0 ? rest.slice(0, pipe2) : rest;
    let termPart = pipe2 >= 0 ? rest.slice(pipe2 + 1) : '';
    let fg = '', bg = '', anim = '', alert = false, termName = '', name = '', railStyle = '', railA = '', railB = '', folded = null;
    // 三态布尔（true/on/1/yes＝真、false/off/0/no＝假、其余＝null 未指定）
    const triBoolLocal = (v) => {
      const lv = String(v == null ? '' : v).trim().toLowerCase();
      if (lv === 'true' || lv === 'on' || lv === '1' || lv === 'yes') return true;
      if (lv === 'false' || lv === 'off' || lv === '0' || lv === 'no') return false;
      return null;
    };
    // 解析 attrs 段（, 分隔）
    attrsPart.split(',').forEach((pair) => {
      const p = pair.trim();
      if (!p) return;
      const eq = p.indexOf('=');
      if (eq < 0) return;
      const k = p.slice(0, eq).trim().toLowerCase();
      const v = p.slice(eq + 1).trim();
      if (k === 'fg') fg = resolveColorNameLocal(v);
      else if (k === 'bg') bg = resolveColorNameLocal(v);
      else if (k === 'anim' && /^(pulse|scan|data|aurora|orbit|arc|holo|signal|glitch)$/.test(v)) anim = v;
      // 🆕 2027-01-02：folded＝折叠到左上角小圆点的默认值（三态；null＝未指定＝默认展开）
      else if (k === 'folded') folded = triBoolLocal(v);
      // TERM 在 attrs 段兜底（同时加回 termPart，避免写回时丢失）
      else if (/^TERM\s*$/i.test(k)) {
        const q = gpQuotedVal(v);
        if (q) termName = q;
        if (!termPart) termPart = 'TERM=' + (v.startsWith('"') || v.startsWith("'") ? v : '"' + v + '"');
      }
      else if (k === 'name') { const q = gpQuotedVal(v); if (q) name = q; }
      else if (k === 'rail') {
        const rp = v.split('#');
        if (rp.length >= 3 && ['斜栏', '直栏', '>形栏', '圆弧栏'].indexOf(rp[0].trim()) >= 0) {
          railStyle = rp[0].trim();
          railA = resolveColorNameLocal(rp[1].trim());
          railB = resolveColorNameLocal(rp[2].trim());
        }
      }
    });
    // 解析 term 段（支持逗号混写：TERM=xxx,rail=斜栏#白#黑,folded=true）
    if (termPart) {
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
          if (k === 'TERM') { const q = gpQuotedVal(v); if (q) termName = q; }
          else if (k === 'NAME') { const q = gpQuotedVal(v); if (q) name = q; }
          else if (k === 'ALERT') alert = v.toLowerCase() === 'true';
          else if (k === 'FOLDED') folded = triBoolLocal(gpQuotedVal(v) || v);
          else if (k === 'RAIL') {
            const rp = v.split('#');
            if (rp.length >= 3 && ['斜栏', '直栏', '>形栏', '圆弧栏'].indexOf(rp[0].trim()) >= 0) {
              railStyle = rp[0].trim();
              railA = resolveColorNameLocal(rp[1].trim());
              railB = resolveColorNameLocal(rp[2].trim());
            }
          }
        });
      });
    }
    return { key: key, fg: fg, bg: bg, anim: anim, alert: alert, term: termPart, termName: termName, name: name, railStyle: railStyle, railA: railA, railB: railB, folded: folded };
  }
  // 🆕 gp 单元里的 - [ ] 行：转成与一般 checkbox 相同的 .ev-md-check/.ev-cb（只读框、无圆点）。
  //    否则 D.markdown 会把它们渲染成 <ul><li>，便利贴 CSS 的 .body ul li{list-style:disc}
  //    就多出那个「.」项目符号，方框也变成浏览器原生灰框（与来源贴不一致）。
  //    整组只有外层一颗圆点 → 这里不给 .ev-md-edit，也不给 interactive（投影贴本来就只读）。
  //    checkbox 文字沿用 tlTaskLineHtml 的行内渲染 helper，避免在 VIEW 路径使用不同的 Markdown 处理方式。
  function gpCheckboxLines(rawChunk, deps) {
    const D = makeDeps(deps);
    const raws = String(rawChunk).split('\n');
    return raws.map((line) => {
      const m = String(line || '').match(TASK_LINE_RE);
      if (!m) return line;
      const done = m[2] !== ' ';
      const textProcessed = D.inline(D.noteMarkers(m[3] || '')).trim();
      return m[1] + ' <span class="ev-md-check' + (done ? ' done' : '') + '">' +
        '<span class="ev-cb">' + (done ? '\u2713' : '') + '</span>' +
        '<span class="ev-md-check-text">' + textProcessed + '</span></span>';
    }).join('\n');
  }
  // 一个非 task 编辑单元（可能含 1..n 条连续同类行）：整块渲染成 1 个 .md-unit ＋ 1 颗只读圆点。
  // ★ 2026-12-31：从 nonTaskUnitHtml 抽出 gp 内联样式/徽标构造，供投影贴与 include 展开正文共用单一来源。
  function gpGpInlineStyle(b) {
    const fg = b.fg || '', bg = b.bg || '', railStyle = b.railStyle || '';
    if (!fg && !bg && !railStyle) return '';
    const parts = [];
    if (fg) parts.push('--gp-fg:' + fg);
    if (bg) { parts.push('--gp-bg:' + bg); if (fg) parts.push('--gp-border:' + fg); }
    if (railStyle) {
      parts.push('--gp-rail-style:' + railStyle);
      if (b.railA) parts.push('--gp-rail-a:' + b.railA);
      if (b.railB) parts.push('--gp-rail-b:' + b.railB);
    }
    return ' style="' + parts.join(';') + '"';
  }
  function gpGpBadgesHtml(b, D) {
    const badges = [];
    if (b.name) badges.push('<span class="gp-badge gp-badge-name" title="围栏名称：' + D.esc(b.name) + '"><span class="gp-brace-mark">{ }</span> ' + D.esc(b.name) + '</span>');
    if (b.termName) badges.push(D.termDefs('[[' + b.termName + ']]'));
    if (b.alert) badges.push('<span class="gp-badge gp-badge-alert" title="ALERT 闹铃">\u{1F514}</span>');
    return badges.length ? '<span class="gp-badges">' + badges.join('') + '</span>' : '';
  }
  function nonTaskUnitHtml(hits, ev, selfKey, deps, isGp, gpFg, gpBg, gpAnim, gpAlert, gpTermName, gpRailStyle, gpRailA, gpRailB, gpName, gpFolded) {
    const D = makeDeps(deps);
    const list = (hits && hits.length) ? hits : [];
    if (!list.length) return '';
    const first = list[0];
    const stitle = D.esc(String((ev && ev.title) || '').replace(/\s+/g, ' ').trim() || '(无标题)');
    const chunk = list.map((h) => String(h.raw || '').trim()).join('\n');   // 整块原文（多行用 \n 连接）
    const renderChunk = isGp ? separateGpHorizontalRules(chunk) : chunk;
    const dot = '<button type="button" class="ev-md-edit" title="右键：复制／找出相同的项目"' +
      ' data-uid="' + D.esc(selfKey) + '" data-src="' + D.esc(first.uid || '') +
      '" data-stitle="' + stitle + '" data-line="' + (first.line != null ? first.line : '') +
      '" data-text="' + D.esc(chunk) + '">\u270e</button>';
    // 🆕 data-start/data-end：与 tlRenderNotes 的 .md-unit 同口径（0-based 行区间），
    //    让「找出相同的项目 → 切换」能在便利贴窗里用同一个选择器定位到这个单元并闪烁。
    const last = list[list.length - 1];
    const cr = extractCrDate(chunk);
    const sd = cr || String((ev && ev.date) || '');
    // 🆕 2026-11-09：对齐源便利贴 tlSplitMdBlocks 渲染顺序 ——
    //    源便利贴 = renderMarkdown(tlRenderTermDefs(tlRenderNoteMarkersLines(prepared)))
    //    即「先 checkbox HTML 转换 → noteMarkersLines → termDefs → renderMarkdown」，termDefs 只做一次！
    // 🆕 2026-11-16：非 checkbox 单元的 {include name="…"} 用占位符法就地展开（只读），
    //   与桌面同口径 —— 插入的 .gp-include-box HTML 不被 checkbox/marker/termDefs/markdown 二次处理。
    // 🆕 gp attrs 直接从参数取（由 groupHitsIntoUnits 的 unit 传入），不再从 chunk 猜
    const gpAttrs = { fg: gpFg, bg: gpBg, anim: gpAnim, alert: gpAlert, termName: gpTermName, name: gpName, railStyle: gpRailStyle, railA: gpRailA, railB: gpRailB };
    const gpStyle = isGp ? gpGpInlineStyle(gpAttrs) : '';
    // 🆕 2026-11-14：gp 围栏属性徽标 HTML — TERM + ALERT（🔔），与 tlGpBadgesHtml 同口径
    const gpBadges = isGp ? gpGpBadgesHtml(gpAttrs, D) : '';
    const unitHtml = '<div class="md-unit' + (isGp ? ' is-gp' : '') + '"' +
      (isGp && /^(pulse|scan|data|aurora|orbit|arc|holo|signal|glitch)$/.test(gpAnim || '') ? ' data-gp-anim="' + gpAnim + '"' : '') +
      (isGp && gpRailStyle ? ' data-gp-rail="' + gpRailStyle + '"' : '') +
      (isGp && gpName ? ' data-gp-name="' + D.esc(gpName) + '"' : '') +
      (isGp && gpTermName ? ' data-gp-term="' + D.esc(gpTermName) + '"' : '') +
      // 🆕 2027-01-02：folded= 参数默认值（三态 → data-gp-fold-default），折叠态由 gpFenceFoldApply 套用
      (isGp && gpFolded === true ? ' data-gp-fold-default="1"' : (isGp && gpFolded === false ? ' data-gp-fold-default="0"' : '')) +
      gpStyle + ' data-start="' + (first.line != null ? first.line : '') +
      '" data-end="' + (last.line != null ? last.line : (first.line != null ? first.line : '')) + '">' +
      gpBadges + dot + gpRenderWithIncludes(renderChunk, (t) => {
        const p = isGp ? gpCheckboxLines(t, deps) : t;
        return D.markdown(D.nameRefs(D.termDefs(noteMarkersLines(p, D))));
      }, D) + '</div>';
    // 🆕 2026-12-31：围栏小事件群外包宽度倍率壳（与 MD 表格同档位胶囊；非 gp 单元不动）
    const vkey = isGp ? ('vsr|' + String(selfKey == null ? '' : selfKey) + '|' + (first.line != null ? first.line : '') + '-' + (last.line != null ? last.line : '') + '|' + (gpName || gpTermName || '')) : '';
    const bodyHtml = isGp ? gpFenceWidthShellHtml(unitHtml, vkey) : unitHtml;
    return '<div class="vsr-sort-unit" data-sort-date="' + D.esc(sd) + '" data-cr-date="' + D.esc(cr) + '">' + bodyHtml + '</div>';
  }
  // ===== 2026-12-28：投影贴逐事件渲染缓存 =====
  // 编辑单个行程时，其余行程的命中块 HTML 完全不变；按「本事件指纹 + 其余事件指纹 + 规则/段落」
  // 缓存每个 group 的 HTML 与 whereuse 命中增量，只重算被改动的那一组。
  var _vsrGroupHtmlCache = new Map();
  var _VSR_GROUP_CACHE_MAX = 2400;
  function vsrFnvHash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  function vsrGroupCacheContext(events, rulesKey) {
    var list = Array.isArray(events) ? events : [];
    var n = list.length;
    var hashes = new Array(n);
    var idxOf = new Map();
    var pre = new Array(n + 1), suf = new Array(n + 1);
    pre[0] = ''; suf[n] = '';
    for (var i = 0; i < n; i++) {
      var ev = list[i];
      idxOf.set(ev, i);
      var fp = vsrFnvHash(String(ev && ev.uid || '') + '\u0001' + String(ev && ev.title || '') + '\u0001' +
        String(ev && ev.date || '') + '\u0001' + String(ev && ev.notes || '') + '\u0001' +
        String(ev && ev.sticky || '') + '\u0001' + String(ev && ev.src || ''));
      hashes[i] = fp;
      pre[i + 1] = vsrFnvHash(pre[i] + ':' + fp);
    }
    for (var j = n - 1; j >= 0; j--) suf[j] = vsrFnvHash(hashes[j] + ':' + suf[j + 1]);
    return { idxOf: idxOf, hashes: hashes, pre: pre, suf: suf, rulesKey: rulesKey };
  }
  function groupsToHtml(groups, selfKey, deps, cacheCtx, segIdx) {
    const D = makeDeps(deps);
    let out = '';
    (groups || []).forEach((g) => {
      const idx = cacheCtx ? cacheCtx.idxOf.get(g.ev) : undefined;
      // 仅含花括号指令的命中行可能跨事件读取索引：
      //   · 普通 {include NAME="X"} 只依该具名索引项的正文 → 只绑定实际被引用的 nameFp；
      //   · whereuse / list / pmenu / enum / menu / locate / breakdown 等会全档扫 → 绑定全档指纹；
      //   · 无花括号行在 gpRenderWithIncludesReal 直接早退，只按本事件指纹缓存即可。
      const rawJoin = (g.hits || []).map((h) => String(h.raw || '')).join('\n');
      let dep = '';
      if (rawJoin.indexOf('{') >= 0 && cacheCtx) {
        const parts = [];
        const lower = rawJoin.toLowerCase();
        if (D.gpIncludeIndex && typeof D.gpIncludeIndex.forEach === 'function') {
          D.gpIncludeIndex.forEach((arr, k) => {
            const nm = String(k).replace(/^term:/, '').toLowerCase();
            if (nm && lower.indexOf(nm) >= 0) {
              parts.push(k + '=' + vsrFnvHash(String(arr && arr.join ? arr.join('\n') : '')));
            }
          });
        }
        parts.sort();
        dep = parts.join(';');
        if (/\b(?:whereuse|list|pmenu|enum|menu|locate|breakdown|term\s+list|schedule)\b/i.test(rawJoin)) {
          dep += '|all=' + cacheCtx.suf[0];
        }
        dep = '\u0001' + vsrFnvHash(dep);
      }
      const ck = (cacheCtx && idx !== undefined)
        ? selfKey + '\u0001' + segIdx + '\u0001' + cacheCtx.rulesKey + '\u0001' + cacheCtx.hashes[idx] + dep
        : null;
      if (ck && _vsrGroupHtmlCache.has(ck)) {
        const hit = _vsrGroupHtmlCache.get(ck);
        if (hit.hitsDelta) Object.assign(gpPassHits(), hit.hitsDelta);
        out += hit.html;
        return;
      }
      const passHits = gpPassHits();
      const beforeKeys = ck ? Object.keys(passHits) : null;
      let html = groupHeadHtml(g.ev, D) + '\n';
      groupHitsIntoUnits(g.hits).forEach((u) => {
        html += u.task ? taskLineHtml(u.hits[0], g.ev, selfKey, D) + '\n'
          // 🆕 2026-11-09：gp attrs 从 unit 直接传
          : nonTaskUnitHtml(u.hits, g.ev, selfKey, D, u.gp != null, u.fg || '', u.bg || '', u.anim || '', !!u.alert, u.termName || '', u.railStyle || '', u.railA || '', u.railB || '', u.name || '', (u.folded === true) ? true : (u.folded === false) ? false : null) + '\n';
      });
      if (ck) {
        const hitsDelta = {};
        Object.keys(passHits).forEach((k) => { if (beforeKeys.indexOf(k) < 0) hitsDelta[k] = passHits[k]; });
        _vsrGroupHtmlCache.set(ck, { html: html, hitsDelta: hitsDelta });
        if (_vsrGroupHtmlCache.size > _VSR_GROUP_CACHE_MAX) {
          _vsrGroupHtmlCache.delete(_vsrGroupHtmlCache.keys().next().value);
        }
      }
      out += html;
    });
    return out;
  }

  // 段落标题（markdown）：多段落时渲染「段落 N：标题」；单段落与旧版一致不加标题。
  //   条件说明不再铺在便利贴里，改为悬停 tooltip（见 buildRef）。
  //   🆕 标题开头的 # 层级标记（#{1,6}）决定整段段落标题的层级：带 #＝用户自定层级（如 #→H1、##→H2），
  //      不带 #＝默认 H3（与旧版「### 段落 N：」一致）。这样 # 真的会改变渲染（层级不同、字号不同），
  //      且 # 在一行开头当标题标记用、不会变成字面符号，整行仍与「段落 N：」并成一行（满足「不要换行」）。
  function segmentHeaderMd(seg, i) {
    const titleRaw = seg.title ? String(seg.title).replace(/\s+/g, ' ').trim() : '';
    const m = titleRaw.match(/^(#{1,6})\s*/);          // 提取开头的标题层级
    const level = m ? m[1].length : 3;                // 默认 H3（与旧版一致）
    const body = m ? titleRaw.slice(m[0].length) : titleRaw;  // 去掉层级标记后的标题正文
    const hashes = '#'.repeat(level);
    return body ? (hashes + ' 段落 ' + (i + 1) + '：' + body) : (hashes + ' 段落 ' + (i + 1));
  }

  // ===== 一张自定义投影贴 =====
  //   回传 null 只有两种：规则关闭、或所有段落都没有命中条件（＝还没填好，不是「抓完发现没有」）。
  //   有条件但 0 命中 → 照建一张，贴面写明原因（见 EMPTY_NOTES）。
  //   🆕 多段落：每段各是一个完整搜索，按 segments 顺序显示为多个「段落 N」区块；
  //      单段落（含 🔔 内置、旧版自定义）外观与旧版完全一致（不加标题）。
  function buildRefCore(rule, events, deps) {
    const D = makeDeps(deps);
    // 🆕 2026-11-16：{include} 索引按本次 events 建一次，挂在 D 上供 taskLineHtml/nonTaskUnitHtml 共用。
    D.gpIncludeIndex = gpIncludeIndexFromEvents(events);
    // 缓存命中时跳过 gpRenderWithIncludesReal，故这里显式登记抽屉 payload 索引（与未缓存同口径）
    gpPassNoteIndex(D.gpIncludeIndex);
    // 🆕 2026-11-20：{list NAME} 需要全部 events 扫具名围栏，挂在 D 上供 gpRenderWithIncludes 共用。
    D.gpEvents = events;
    const r = normalizeRule(rule);
    if (!r.enabled) return null;                     // 关闭的规则＝不要这张贴
    if (!r.segments.some(segmentHasCondition)) return null;   // 全部段落都没条件＝还没填好
    const key = viewKeyOf(r.id);
    const cacheCtx = vsrGroupCacheContext(events, vsrFnvHash(JSON.stringify([
      r.id, r.title, r.enabled, r.emptyBehavior, r.notify, r.notifySeconds, r.segments,
      gpFenceWidthVersion()   // 🆕 2026-12-31：围栏宽度胶囊文案/内联宽度随各围栏档位变化，必须进缓存 key
    ])));
    const base = {
      key, idx: 0, view: true, customView: true, ruleId: r.id,
      titleHtml: D.inline(r.title), title: r.title, date: '', endDate: '', color: '', done: false, tags: [], src: '',
      notify: r.notify === true,
      notifySeconds: r.notifySeconds
    };
    // 每段独立收集（只收「有」条件的段落）
    // 🆕 searchTitle 对所有规则一致（不再 !r.builtin）：内置「提醒」规则现在可像自定义规则一样被编辑
    //   （改标题／加段落／改用关键词或标记收集），若仍对内置关掉标题搜索，编辑后的内置规则与同条件的自定义规则
    //   会产出不同结果——仅「标题命中」的事件（如标题里带 ⭐／关键词、正文无对应标记行）会被漏抓。
    //   默认内置（marker=remind、无关键词）标题里没有 [[remind:]]，searchTitle=true 对其行为无影响 → 零回归。
    const segResults = r.segments
      .filter(segmentHasCondition)
      .map((seg) => ({ seg, groups: collectGroups(events, seg, D, true) }));
    const totalHits = segResults.reduce((a, s) => a + s.groups.length, 0);
    if (totalHits === 0) {
      if (r.emptyBehavior === 'hide') return null;
      // 🆕 事件日期便利贴（任一段用 field==='ev'）0 命中时，给一句「这一天没有行程」比通用 EMPTY_NOTES 更贴切
      const isEvDate = segResults.some((sr) => sr.seg.dateCond && sr.seg.dateCond.field === 'ev');
      const emptyNotes = isEvDate
        ? '**这一天没有行程**\n\n事件本身的日期没匹配到任何日程。改日期条件请开便利贴菜单的「🧩 自定义 VIEW 便利贴设定维护作业」。'
        : EMPTY_NOTES;
      return Object.assign(base, { notes: emptyNotes, html: D.markdown(D.termDefs(emptyNotes)) });
    }
    const multi = segResults.length > 1;
    // 🆕 标题 tooltip 统一显示「所有段落」的设定摘要（单／多段落同一逻辑）：把每段的条件摘要合并后
    //    挂到便利贴标题文字上，鼠标悬停标题即见全部段落。多段落时每段标题（.vsr-seg-hd）再各挂「该段」条件，
    //    两者并存（用户要求每段也能单独看自己的条件）。
    const titleTipParts = segResults.map((sr, i) => {
      const seg = sr.seg;
      const label = multi
        ? ('段落' + (i + 1) + (seg.title ? '：' + seg.title : '') + '：')
        : (seg.title ? seg.title + '：' : '');
      return label + conditionText(seg);
    });
    base.titleTip = titleTipParts.join('\n');
    let notes = '';
    let html = '';
    const tabBtns = [];
    let segsHtml = '';
    segResults.forEach((sr, i) => {
      const g = sr.groups;
      const segNotes = groupsToMd(g, D);
      const segHtml = groupsToHtml(g, key, D, cacheCtx, i);
      // 🆕 多段落时，把「该段」条件摘要挂到段落标题（.vsr-seg-hd，hover 段落 N 标题即见），
      //    与便利贴标题的「全部段落合并」tooltip 并存——用户要求每段也要能单独看自己的条件。
      const segTip = conditionText(sr.seg);
      let head = '', headHtml = '';
      if (multi) {
        head = segmentHeaderMd(sr.seg, i);
        const hr = D.markdown(D.termDefs(head));
        headHtml = '<div class="vsr-seg-hd"' + (segTip ? ' data-tip="' + D.esc(segTip) + '"' : '') + '>' + hr + '</div>';
      }
      const segInner = headHtml + (headHtml ? '\n' : '') +
        (g.length ? segHtml : D.markdown('> （这个段落目前没抓到任何行）'));
      // 🆕 多段落：每段一个页签按钮 + 一个内容面板（页签方式时只显示 active 面板）
      if (multi) {
        // 🆕 页签按钮只显示「描述」文字、隐藏「段落 N」字眼以节省横向空间；无描述时才回退「段落 N」
        const desc = (sr.seg.title ? String(sr.seg.title).replace(/^#{1,6}\s*/, '').trim() : '');
        const label = desc || ('段落 ' + (i + 1));
        // 🆕 胶囊只挂 data-tip（条件摘要 tooltip，由 CSS ::after 渲染）；不再挂原生 title="label"——
        // 原生 title 只会重复可见文字、且与自定义 tooltip 叠成双气泡，已无意义。
        // 标签文字包进 .vsr-tab-label 内层：省略号截断交給内层做，.vsr-tab 本身保持 overflow:visible，
        // 否则按钮的 overflow:hidden 会把定位在它下方(top:100%)的 ::after tooltip 整个裁掉（看不到）。
        tabBtns.push('<button type="button" class="vsr-tab' + (i === 0 ? ' vsr-active' : '') + '" data-seg="' + i + '"' +
          (segTip ? ' data-tip="' + D.esc(segTip) + '"' : '') + '><span class="vsr-tab-label">' + D.esc(label) + '</span></button>');
        segsHtml += (segsHtml ? '\n' : '') + '<div class="vsr-seg' + (i === 0 ? ' vsr-active' : '') + '" data-seg="' + i + '">' + segInner + '</div>';
      }
      const notesBlock = head + (head ? '\n' : '') + (g.length ? segNotes : '\n\n> （这个段落目前没抓到任何行）');
      notes += (notes ? '\n\n' : '') + notesBlock;
      if (!multi) {
        html += (html ? '\n' : '') + '<div class="vsr-seg">' + segInner + '</div>';
      }
    });
    // 🆕 多段落：包一层 .vsr-display，内含「顺序平铺／页签方式」随时切换控件 + 页签栏 + 内容面板。
    //    两种模式都在同一份 html 里，由便利贴端的 CSS + JS 决定显示哪种（默认顺序平铺，偏好记忆在 localStorage）。
    //    单段落（含 🔔 内置、旧版自定义）维持原样（不加 .vsr-display，无切换控件，零回归）。
    if (multi) {
      const toggle = '<div class="vsr-display-toggle" role="group" aria-label="显示方式">' +
        '<button type="button" class="vsr-mode-btn vsr-mode-flat vsr-active" data-mode="flat">顺序平铺</button>' +
        '<button type="button" class="vsr-mode-btn vsr-mode-tabs" data-mode="tabs">页签方式</button>' +
        '</div>';
      const tabs = '<div class="vsr-tabs">' + tabBtns.join('') + '</div>';
      html = '<div class="vsr-display vsr-mode-flat" data-segs="' + segResults.length + '">' +
        toggle + '\n' + tabs + '\n' + '<div class="vsr-segs">\n' + segsHtml + '\n</div></div>';
    }
    return Object.assign(base, { notes, html });
  }
  function buildRef(rule, events, deps) {
    const _top = gpPassEnter();
    try {
      const ref = buildRefCore(rule, events, deps);
      if (ref && _top) ref.html = String(ref.html || '') + gpPassPayload(true, makeDeps(deps));
      return ref;
    } finally { gpPassLeave(); }
  }
  function buildRefs(rules, events, deps) {
    const D = makeDeps(deps);
    const out = [];
    normalizeList(rules).forEach((r) => {
      const ref = buildRef(r, events, D);
      if (ref) out.push(ref);
    });
    return out;
  }

  // 🆕 2026-12-25：include 选项与编辑小圆点区块共用同一份独立窗体入口（主题/字号/字重/IPC 单一来源）。
  function contentWindowTheme(sourceEl, bodyEl) {
    const g = (typeof window !== 'undefined' && window) || (typeof global !== 'undefined' && global) || {};
    const noteEl = sourceEl || (g.document && g.document.getElementById && g.document.getElementById('note'));
    const body = bodyEl || (g.document && g.document.getElementById && g.document.getElementById('body'));
    const cs = g.getComputedStyle;
    const noteCs = typeof cs === 'function' && noteEl ? cs(noteEl) : null;
    const bodyCs = typeof cs === 'function' && body ? cs(body) : null;
    const noteBg = (noteCs && noteCs.backgroundColor) || (bodyCs && bodyCs.backgroundColor) || '#fffbe8';
    const noteFg = (noteEl && noteEl.style && noteEl.style.getPropertyValue && noteEl.style.getPropertyValue('--note-fg')) ||
      (noteCs && noteCs.color) || (bodyCs && bodyCs.color) || '#33384a';
    const noteFs = (bodyCs && bodyCs.fontSize) || '14px';
    const noteFw = (bodyCs && bodyCs.fontWeight) || '400';
    return { noteBg: noteBg, noteFg: noteFg, noteFs: noteFs, noteFw: noteFw };
  }
  function invokeOpenCardWindow(payload) {
    const g = (typeof window !== 'undefined' && window) || (typeof global !== 'undefined' && global) || {};
    if (g.electronAPI && typeof g.electronAPI.invoke === 'function') return g.electronAPI.invoke('open-card-window', payload);
    try { return require('electron').ipcRenderer.invoke('open-card-window', payload); }
    catch (e) { return Promise.reject(e); }
  }
  function openContentWindow(opts) {
    const o = opts || {};
    const theme = contentWindowTheme(o.sourceEl, o.bodyEl);
    // ★ 2026-12-30：独立窗体里的 VIEW .vsr-display 先套用与 include 结果框同一口径的
    //   默认「页签方式」与 active 段落，避免首帧先平铺再闪烁切换（仍复用 gpApplyIncludeViewDisplay）。
    const inner = gpApplyIncludeViewDisplayHtml(o.html || o.emptyText || '<p>暂无可显示内容</p>');
    const html = '<style>:root{--note-bg:' + theme.noteBg + ';--note-fg:' + theme.noteFg + '}</style>' +
      '<div class="body" id="body" style="font-size:' + theme.noteFs + ';font-weight:' + theme.noteFw + '">' +
      inner + '</div>';
    return invokeOpenCardWindow({
      id: o.id || ('content:' + Date.now()),
      title: o.title || '内容',
      html: html,
      dark: !!o.dark
    });
  }

  // ══ 🆕 2026-12-26：Markdown 表格宽度倍率（纯内存、不存值、默认 1×） ══
  //   与 LITE md-renderer.js 同名同口径；桌面四份 HTML 共用本文件。
  //   点击表格上方胶囊循环：便利贴同宽 → 0.6 → 0.8 → 1 → 1.2 → 1.5 → 便利贴同宽。
  //   「便利贴同宽」＝100%（当前滚动容器宽＝便利贴内容区，无横向滚动）；其余＝显示器宽度 × 倍率。
  //   ★ 性能：window.resize 时 screen.width 几乎不变；值未变时 ⛔ 不写 :root 变量，
  //     否则每次拖窗／启动多窗 resize 都会触发全文档所有表格重排（实测 40 表 ~65ms/次）。
  var GP_TABLE_WIDTH_STEPS = [
    { key: 'note', label: '\u2194 便利贴同宽', factor: 0 },
    { key: '0.6', label: '\u2194 0.6\u00d7', factor: 0.6 },
    { key: '0.8', label: '\u2194 0.8\u00d7', factor: 0.8 },
    { key: '1', label: '\u2194 1\u00d7', factor: 1 },
    { key: '1.2', label: '\u2194 1.2\u00d7', factor: 1.2 },
    { key: '1.5', label: '\u2194 1.5\u00d7', factor: 1.5 }
  ];
  var _gpTableWidthIdx = 3; // 默认 1×
  var _gpScreenWidthPx = 0;
  var _gpTableMaxW = '';
  function gpScreenWidthPx() {
    var w = (typeof screen !== 'undefined' && screen.width) ? screen.width : 0;
    return w > 0 ? Math.round(w) : 0;
  }
  function gpTableMaxFor(step, sw) {
    return step.factor > 0 ? Math.round(sw * step.factor) + 'px' : '100%';
  }
  // 🆕 2027-01-01：提前声明（gpSyncScreenWidth 会调用 gpRefreshDrawerWidths，原位置 6559 太晚→TDZ/undefined 崩溃）
  var GP_DRAWER_WIDTH_STEPS = [
    { key: 'note', label: '\u2194 原框同宽', factor: 0 },
    { key: '0.4', label: '\u2194 0.4\u00d7', factor: 0.4 },
    { key: '0.6', label: '\u2194 0.6\u00d7', factor: 0.6 },
    { key: '1', label: '\u2194 1\u00d7', factor: 1 },
    { key: '1.5', label: '\u2194 1.5\u00d7', factor: 1.5 }
  ];

  function gpSyncScreenWidth() {
    if (typeof document === 'undefined' || !document.documentElement) return 0;
    var w = gpScreenWidthPx();
    if (!w || w === _gpScreenWidthPx) return _gpScreenWidthPx;
    _gpScreenWidthPx = w;
    document.documentElement.style.setProperty('--gp-screen-w', w + 'px');
    var next = gpTableMaxFor(gpTableWidthStep(), w);
    if (next !== _gpTableMaxW) {
      _gpTableMaxW = next;
      document.documentElement.style.setProperty('--gp-table-max-w', next);
    }
    _gpFenceWidthVersion++;
    gpRefreshFenceWidthShells();
    gpRefreshDrawerWidths();
    return w;
  }
  function gpTableWidthStep() { return GP_TABLE_WIDTH_STEPS[_gpTableWidthIdx]; }
  function gpTableWidthLabel() { return gpTableWidthStep().label; }
  function gpApplyTableWidth(idx) {
    _gpTableWidthIdx = ((idx % GP_TABLE_WIDTH_STEPS.length) + GP_TABLE_WIDTH_STEPS.length) % GP_TABLE_WIDTH_STEPS.length;
    var step = gpTableWidthStep();
    var max = gpTableMaxFor(step, _gpScreenWidthPx || gpScreenWidthPx() || 1512);
    if (typeof document !== 'undefined' && document.documentElement && max !== _gpTableMaxW) {
      _gpTableMaxW = max;
      document.documentElement.style.setProperty('--gp-table-max-w', max);
      var btns = document.querySelectorAll('[data-gp-table-width-btn]');
      for (var i = 0; i < btns.length; i++) {
        btns[i].textContent = step.label;
        btns[i].setAttribute('data-gp-table-width', step.key);
      }
    }
    return step;
  }
  function gpCycleTableWidth() { return gpApplyTableWidth(_gpTableWidthIdx + 1); }
  function gpOnTableWidthClick(e) {
    var target = e && e.target;
    if (!target || !target.closest) return;
    if (!target.closest('[data-gp-table-width-btn]')) return;
    if (e.stopPropagation) e.stopPropagation();
    if (e.preventDefault) e.preventDefault();
    gpCycleTableWidth();
  }

  // ══ 🆕 2026-12-31：围栏小事件群显示宽度倍率（纯内存、不存值、每个围栏各自独立） ══
  //   档位与 MD 表格共用同一组 GP_TABLE_WIDTH_STEPS（倍率完全一致），状态按围栏 key 独立存放、默认「便利贴同宽」。
  //   默认 note 档：围栏维持原自动宽度（文字照常换行，零回归）；
  //   其余档位：围栏内容最大宽＝显示器宽度×倍率（shell 内联 --gp-fence-max-w），超宽在 .gp-width-scroll 内横向滚动。
  var GP_FENCE_WIDTH_STEPS = GP_TABLE_WIDTH_STEPS;
  var _gpFenceWidthMap = new Map();
  var _gpFenceWidthVersion = 1;
  function gpFenceEscAttr(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function gpFenceWidthIdxOf(key) {
    var v = _gpFenceWidthMap.get(String(key == null ? '' : key));
    return (typeof v === 'number' && isFinite(v)) ? v : 0;
  }
  function gpFenceWidthStepOf(key) { return GP_FENCE_WIDTH_STEPS[gpFenceWidthIdxOf(key)]; }
  function gpFenceWidthLabel() { return GP_FENCE_WIDTH_STEPS[0].label; }
  function gpFenceWidthVersion() { return _gpFenceWidthVersion; }
  function gpFenceWidthMaxOf(key) {
    return gpTableMaxFor(gpFenceWidthStepOf(key), _gpScreenWidthPx || gpScreenWidthPx() || 1512);
  }
  function gpFenceWidthShellHtml(inner, key) {
    var k = String(key == null ? '' : key);
    var step = gpFenceWidthStepOf(k);
    var max = gpFenceWidthMaxOf(k);
    return '<div class="gp-width-shell" data-gp-fence-width="' + step.key + '" data-gp-fence-key="' + gpFenceEscAttr(k) +
      '" style="--gp-fence-max-w:' + max + '"><button type="button" class="gp-width-btn" data-gp-fence-width-btn data-gp-fence-width="' + step.key +
      '" title="点击切换本围栏显示宽度（便利贴同宽→0.6→0.8→1→1.2→1.5）">' + step.label +
      '</button><div class="gp-width-scroll">' + inner + '</div></div>';
  }
  function gpFenceWidthSyncShell(shell, key) {
    if (!shell || !shell.style) return;
    var step = gpFenceWidthStepOf(key);
    var max = gpFenceWidthMaxOf(key);
    shell.style.setProperty('--gp-fence-max-w', max);
    shell.setAttribute('data-gp-fence-width', step.key);
    var b = shell.querySelector ? shell.querySelector('[data-gp-fence-width-btn]') : null;
    if (b) { b.textContent = step.label; b.setAttribute('data-gp-fence-width', step.key); }
  }
  function gpRefreshFenceWidthShells() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    var shells = document.querySelectorAll('.gp-width-shell[data-gp-fence-key]');
    for (var i = 0; i < shells.length; i++) {
      var sh = shells[i];
      gpFenceWidthSyncShell(sh, String(sh.getAttribute('data-gp-fence-key') || ''));
    }
  }
  function gpApplyFenceWidth(idx, key) {
    var k = String(key == null ? '' : key);
    var n = GP_FENCE_WIDTH_STEPS.length;
    var next = ((idx % n) + n) % n;
    _gpFenceWidthMap.set(k, next);
    if (_gpFenceWidthMap.size > 4000) _gpFenceWidthMap.delete(_gpFenceWidthMap.keys().next().value);
    _gpFenceWidthVersion++;
    return GP_FENCE_WIDTH_STEPS[next];
  }
  function gpCycleFenceWidth(key) { return gpApplyFenceWidth(gpFenceWidthIdxOf(key) + 1, key); }
  function gpOnFenceWidthClick(e) {
    var target = e && e.target;
    if (!target || !target.closest) return;
    var btn = target.closest('[data-gp-fence-width-btn]');
    if (!btn) return;
    if (e.stopPropagation) e.stopPropagation();
    if (e.preventDefault) e.preventDefault();
    var shell = btn.closest ? btn.closest('.gp-width-shell') : null;
    var key = shell ? String(shell.getAttribute('data-gp-fence-key') || '') : '';
    gpCycleFenceWidth(key);
    gpFenceWidthSyncShell(shell, key);
  }
  if (typeof window !== 'undefined') {
    gpSyncScreenWidth();
    gpApplyTableWidth(_gpTableWidthIdx);
    window.addEventListener('resize', gpSyncScreenWidth);
    window.addEventListener('DOMContentLoaded', gpSyncScreenWidth);
    window.gpSyncScreenWidth = gpSyncScreenWidth;
    window.gpTableWidthLabel = gpTableWidthLabel;
    window.gpApplyTableWidth = gpApplyTableWidth;
    window.gpCycleTableWidth = gpCycleTableWidth;
    window.gpFenceWidthLabel = gpFenceWidthLabel;
    window.gpFenceWidthVersion = gpFenceWidthVersion;
    window.gpFenceWidthShellHtml = gpFenceWidthShellHtml;
    window.gpFenceWidthIdxOf = gpFenceWidthIdxOf;
    window.gpApplyFenceWidth = gpApplyFenceWidth;
    window.gpCycleFenceWidth = gpCycleFenceWidth;
  }
  if (typeof document !== 'undefined') {
    // 捕获阶段拦截：避免胶囊点击冒泡到便利贴/主窗的正文点击委托
    document.addEventListener('click', gpOnTableWidthClick, true);
    document.addEventListener('click', gpOnFenceWidthClick, true);
  }

  // ══ 🆕 2027-01-01：属性抽屉两栏（文本中的指令／当前指令）内容显示宽度倍率 ══
  //   与围栏/表格完全同口径（gpTableMaxFor + CSS 变量，⛔不改面板/框本身宽度，只改框内 code 的内容宽）：
  //   原框同宽＝内容宽＝框内宽 100%（文字照常换行、无横向滚动）；
  //   其余＝显示器宽度×倍率（写入 wrap 的 --gp-drawer-max-w，同围栏 --gp-fence-max-w），超宽在 .gp-drawer-scroll 内横向滚动。
  //   循环：原框同宽 → 0.4× → 0.6× → 1× → 1.5× → 原框同宽。状态记在 wrap 的 data-gp-drawer-width（纯内存）。
  function gpDrawerWidthIdxOfKey(key) {
    var k = String(key == null ? '' : key);
    for (var i = 0; i < GP_DRAWER_WIDTH_STEPS.length; i++) {
      if (GP_DRAWER_WIDTH_STEPS[i].key === k) return i;
    }
    return 0;
  }
  function gpDrawerWidthStepOfKey(key) { return GP_DRAWER_WIDTH_STEPS[gpDrawerWidthIdxOfKey(key)]; }
  function gpDrawerWidthMaxOf(key) {
    return gpTableMaxFor(gpDrawerWidthStepOfKey(key), _gpScreenWidthPx || gpScreenWidthPx() || 1512);
  }
  // 首次切档前把面板宽锁在「原框同宽」时的自然宽：面板是绝对定位 shrink-to-fit，内容改窄会连带面板变窄；
  // 锁定后框/面板在任何倍数下都不变（只改内容宽），与便利贴窗口宽度不随 1.2× 改变同表现。
  // ★ 必须在改 data-gp-drawer-width 之前调用（此时面板仍是 note 档自然宽）。
  function gpDrawerWidthLockPanel(panel) {
    if (!panel || !panel.getBoundingClientRect) return;
    if (panel._gpDrawerLockW > 0) return;
    if (!(panel.getBoundingClientRect().width > 0)) return; // 抽屉未展开（display:none）
    // 锁「内容盒」宽（⛔不改 box-sizing：面板 CSS 的 max-width 是 content-box 口径，改 border-box 会把总宽压小一圈）
    var cw = parseFloat(getComputedStyle(panel).width);
    if (!(cw > 0)) return;
    panel._gpDrawerLockW = cw;
    panel.style.width = cw + 'px';
  }
  function gpDrawerWidthSync(wrap) {
    if (!wrap || !wrap.style || !wrap.getAttribute) return;
    var k = String(wrap.getAttribute('data-gp-drawer-width') || '');
    var step = gpDrawerWidthStepOfKey(k);
    wrap.setAttribute('data-gp-drawer-width', step.key);
    wrap.style.setProperty('--gp-drawer-max-w', gpDrawerWidthMaxOf(k));
    var b = wrap.querySelector ? wrap.querySelector('[data-gp-drawer-width-btn]') : null;
    if (b) b.textContent = step.label;
  }
  function gpRefreshDrawerWidths() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    var boxes = document.querySelectorAll('[data-gp-drawer-box]');
    for (var i = 0; i < boxes.length; i++) gpDrawerWidthSync(boxes[i]);
  }
  function gpCycleDrawerWidth(wrap) {
    if (!wrap || !wrap.getAttribute) return null;
    var cur = gpDrawerWidthIdxOfKey(wrap.getAttribute('data-gp-drawer-width'));
    var next = (cur + 1) % GP_DRAWER_WIDTH_STEPS.length;
    if (wrap.closest) gpDrawerWidthLockPanel(wrap.closest('.gp-param-drawer-panel'));
    wrap.setAttribute('data-gp-drawer-width', GP_DRAWER_WIDTH_STEPS[next].key);
    gpDrawerWidthSync(wrap);
    return GP_DRAWER_WIDTH_STEPS[next];
  }
  function gpOnDrawerWidthClick(e) {
    var target = e && e.target;
    if (!target || !target.closest) return;
    var btn = target.closest('[data-gp-drawer-width-btn]');
    if (!btn) return;
    if (e.stopPropagation) e.stopPropagation();
    if (e.preventDefault) e.preventDefault();
    var wrap = btn.closest ? btn.closest('[data-gp-drawer-box]') : null;
    if (wrap) gpCycleDrawerWidth(wrap);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('click', gpOnDrawerWidthClick, true);
  }
  // 🆕 2027-01-01：{menu} 菜单项目扫描器——单行/多行通吃，供三下 Shift 选单表单解析既有指令。
  //   与 calendar-editor tlParseMenuToken 的 items 循环完全同口径：引号（含中文引号）整段跳过、
  //   {} depth 配平提取内层指令、{标签}={指令} 花刮号包标签；扫完 items 后剩余原文作 tail
  //   （menu 自身参数 showDirective/folded 等）。任何中途失败都以 lastEnd 切 tail，⛔丢字。
  function gpMenuItemsScan(raw) {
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
  if (typeof window !== 'undefined') {
    window.gpCycleDrawerWidth = gpCycleDrawerWidth;
    window.gpDrawerWidthSync = gpDrawerWidthSync;
    window.gpRefreshDrawerWidths = gpRefreshDrawerWidths;
    // 🆕 2027-01-01：marker/desktop-note 顶层脚本的 gpGpDrawerHydrate 复制版调用它
    window.gpEmojiApplyFold = gpEmojiApplyFold;
    // 🆕 2027-01-02：{gp} 围栏折叠圆点（desktop-note/marker 复制版 hydrate 与定位链共用）
    window.gpFenceFoldApply = gpFenceFoldApply;
    window.gpFenceFoldRemember = gpFenceFoldRemember;
    window.gpFenceFoldExpandForLocate = gpFenceFoldExpandForLocate;
    // 🆕 2027-01-01：marker/desktop-note 顶层脚本复制了属性抽屉等函数，其依赖的 vsr 内部函数统一导出，⛔ReferenceError 中断整份脚本
    window.gpApplyIncludeViewDisplay = gpApplyIncludeViewDisplay;
    window.gpApplyListFilter = gpApplyListFilter;
    window.gpApplyPmenuFilter = gpApplyPmenuFilter;
    window.gpCaptionTooltip = gpCaptionTooltip;
    window.gpCollectGpNameList = gpCollectGpNameList;
    window.gpCollectGpPmenuItems = gpCollectGpPmenuItems;
    window.gpCollectGpTermList = gpCollectGpTermList;
    window.gpCollectGpWhereuseHits = gpCollectGpWhereuseHits;
    window.gpCollectScheduleList = gpCollectScheduleList;
    window.gpDrawerApplyName = gpDrawerApplyName;
    window.gpDrawerBodiesPayload = gpDrawerBodiesPayload;
    window.gpDrawerStateRead = gpDrawerStateRead;
    window.gpDrawerStateSave = gpDrawerStateSave;
    window.gpEmojiFoldRemember = gpEmojiFoldRemember;
    window.gpEnumRerenderAdapt = gpEnumRerenderAdapt;
    window.gpExpandGpBreakdown = gpExpandGpBreakdown;
    window.gpExpandGpEnums = gpExpandGpEnums;
    window.gpExpandGpMenus = gpExpandGpMenus;
    window.gpExpandIncludesText = gpExpandIncludesText;
    window.gpFenceScan = gpFenceScan;
    window.gpGpBadgesHtml = gpGpBadgesHtml;
    window.gpGpBreakdownBoxHtml = gpGpBreakdownBoxHtml;
    window.gpGpBreakdownRerender = gpGpBreakdownRerender;
    window.gpGpDrawerBuildDirective = gpGpDrawerBuildDirective;
    window.gpGpDrawerCtrl = gpGpDrawerCtrl;
    window.gpGpDrawerHtml = gpGpDrawerHtml;
    window.gpGpDrawerInitFromSource = gpGpDrawerInitFromSource;
    window.gpGpDrawerSaveDirective = gpGpDrawerSaveDirective;
    window.gpGpEnumBoxHtml = gpGpEnumBoxHtml;
    window.gpGpExecDirectiveHtml = gpGpExecDirectiveHtml;
    window.gpGpMenuBoxHtml = gpGpMenuBoxHtml;
    window.gpGpNamePatternHit = gpGpNamePatternHit;
    window.gpGpWhereuseBoxHtml = gpGpWhereuseBoxHtml;
    window.gpListNameToMenuTokens = gpListNameToMenuTokens;
    window.gpLocateChipHtml = gpLocateChipHtml;
    window.gpMenuEsc = gpMenuEsc;
    window.gpChipTypeOfDirective = gpChipTypeOfDirective;
    window.gpChipTypeAttr = gpChipTypeAttr;
    window.gpChipTypeStamp = gpChipTypeStamp;
    window.gpMenuQuoteName = gpMenuQuoteName;
    window.gpNameListBoxHtml = gpNameListBoxHtml;
    window.gpParseIncludeToken = gpParseIncludeToken;
    window.gpParseListToken = gpParseListToken;
    window.gpParseLocateToken = gpParseLocateToken;
    window.gpParseMenuToken = gpParseMenuToken;
    window.gpParseWhereuseNameToken = gpParseWhereuseNameToken;
    window.gpParseWhereuseTextToken = gpParseWhereuseTextToken;
    window.gpParseWhereuseTokenLocal = gpParseWhereuseTokenLocal;
    window.gpPmenuBoxHtml = gpPmenuBoxHtml;
    window.gpScanMenuTokens = gpScanMenuTokens;
    window.gpScheduleHeadWord = gpScheduleHeadWord;
    window.gpScheduleListBoxHtml = gpScheduleListBoxHtml;
    window.gpSchedulePatternHit = gpSchedulePatternHit;
    window.gpTermListBoxHtml = gpTermListBoxHtml;
    window.gpWhereuseCleanDirective = gpWhereuseCleanDirective;
    window.gpWhereuseCorpusFromEvents = gpWhereuseCorpusFromEvents;
    window.gpWhereuseNameCleanDirective = gpWhereuseNameCleanDirective;
    window.gpWhereuseNameSearchCorpus = gpWhereuseNameSearchCorpus;
    window.gpWhereusePayload = gpWhereusePayload;
    window.gpWhereuseRerender = gpWhereuseRerender;
    window.gpWhereuseTextCleanDirective = gpWhereuseTextCleanDirective;
    window.gpWhereuseTextSearchCorpus = gpWhereuseTextSearchCorpus;
    // ★ 2027-01-01：供三下 Shift 指令选单等「将插入」预览做嵌套缩进显示（纯显示层；
    //   插回正文仍是 build 出的原文单行，⛔不改插入内容）
    window.gpGpPrettyDirective = gpGpPrettyDirective;
    // ★ 2027-01-01：供三下 Shift {menu} 表单按「标签={指令}」拆既有单行/多行原文（tlMk/noteMarker 两端共用）
    window.gpMenuItemsScan = gpMenuItemsScan;
  }
  global.ViewStickyRules = {
    KEY_PREFIX: KEY_PREFIX, viewKeyOf: viewKeyOf, isViewKey: isViewKey,
    ROW_TYPES: ROW_TYPES, ROW_TYPE_LABEL: ROW_TYPE_LABEL, MARKERS: MARKERS,
    NOTIFY_DEFAULT_SECONDS: NOTIFY_DEFAULT_SECONDS,
    NOTIFY_MIN_SECONDS: NOTIFY_MIN_SECONDS,
    NOTIFY_MAX_SECONDS: NOTIFY_MAX_SECONDS,
    normalizeNotifySeconds: normalizeNotifySeconds,
    isNotifyRule: isNotifyRule,
    normalizeRule: normalizeRule, normalizeList: normalizeList,
    newRuleId: newRuleId, blankRule: blankRule, builtinRules: builtinRules,
    blankSegment: blankSegment,
    segmentHasCondition: segmentHasCondition, ruleHasCondition: ruleHasCondition,
    conditionText: conditionText, ruleSummary: ruleSummary,
    EMPTY_NOTES: EMPTY_NOTES,
    rowTypeOf: rowTypeOf, collectGroups: collectGroups, groupHeadMd: groupHeadMd,
    groupsToMd: groupsToMd, groupsToHtml: groupsToHtml, taskLineHtml: taskLineHtml,
    buildRef: buildRef, buildRefs: buildRefs,
    // ★ 2026-12-24：供便利贴 .gp-menu-chip 右键菜单复用同一份 include 解析口径（⛔不另写解析器）
    parseIncludeToken: gpParseIncludeToken,
    // ★ 2026-12-29：未保存的 {menu} 项目编辑跨正文重建保留
    captureDirtyMenus: gpCaptureDirtyMenus,
    restoreDirtyMenus: gpRestoreDirtyMenus,
    // ★ 2026-12-25：include 选项与编辑小圆点区块共用同一份独立窗体打开逻辑
    contentWindowTheme: contentWindowTheme,
    openContentWindow: openContentWindow,
    // ★ 2026-12-26：表格水平延展上限与倍率循环（与 LITE md-renderer.js 同名同口径）
    gpSyncScreenWidth: gpSyncScreenWidth,
    gpTableWidthLabel: gpTableWidthLabel,
    gpApplyTableWidth: gpApplyTableWidth,
    gpCycleTableWidth: gpCycleTableWidth,
    gpApplyIncludeViewDisplay: gpApplyIncludeViewDisplay,
    gpApplyIncludeViewDisplayHtml: gpApplyIncludeViewDisplayHtml,
    gpToggleIncludeViewDisplay: gpToggleIncludeViewDisplay,
    // ★ 2026-12-31：围栏小事件群显示宽度倍率（与 MD 表格同档位、每个围栏各自独立）
    gpFenceWidthLabel: gpFenceWidthLabel,
    gpFenceWidthVersion: gpFenceWidthVersion,
    gpFenceWidthShellHtml: gpFenceWidthShellHtml,
    gpFenceWidthIdxOf: gpFenceWidthIdxOf,
    gpApplyFenceWidth: gpApplyFenceWidth,
    gpCycleFenceWidth: gpCycleFenceWidth,
    // ★ 2026-12-31：include 展开正文块级围栏感知渲染（三端单一来源）
    gpIncludeFenceRender: gpIncludeFenceRender,
    // 🆕 2027-01-02：{gp} 围栏折叠圆点（engine＋内存＋定位展开）
    gpFenceFoldApply: gpFenceFoldApply,
    gpFenceFoldRemember: gpFenceFoldRemember,
    gpFenceFoldExpandForLocate: gpFenceFoldExpandForLocate,
    // ★ 2026-12-31：懒缓存按文档版本精准失效（三端单一来源）
    gpLazyDocRev: gpLazyDocRev,
    gpLazyDocRevSet: gpLazyDocRevSet,
    gpLazyDocRevFingerprint: gpLazyDocRevFingerprint
  };
})(typeof window !== 'undefined' ? window : globalThis);
