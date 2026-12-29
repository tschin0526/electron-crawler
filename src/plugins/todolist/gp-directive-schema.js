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
  window.GpDirectiveSchema = {
    BOOL_PARAMS: BOOL_PARAMS, KINDS: KINDS, UNIVERSAL: UNIVERSAL,
    keysOf: keysOf, boolsOf: boolsOf, buildBools: buildBools,
    presetBools: presetBools, toggleHtml: toggleHtml
  };
})();
