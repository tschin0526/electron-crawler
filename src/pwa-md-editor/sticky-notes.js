/* ============================================================
 * 🗒 LITE 便利貼（翻頁模式；calendar 檔專用＝檔名 calendar*.md）
 * ------------------------------------------------------------
 * 資料源與桌面便利貼一致：calendar 檔中 `- sticky: \`N\``（N>0）的行程
 * 會展開成 N 張便利貼；本檔案只負責「顯示 / 翻頁 / 顯示偏好」，
 * 絕不改寫 calendar 檔。備註 checkbox ✎ 與勾選仍走 calToggleNoteCheck /
 * calOpenEditNoteCheckDialog → calCommitEventNotes（主檔＝編輯緩衝；
 * include 檔＝只改來源檔那一塊 Remark），與行程列表同一條寫回路徑。
 * ⚠️ 權限分工（對齊桌面）：include(ro) 行程的備註**只能在便利貼裡改**——
 *    行程檢視那邊是唯讀的，所以這裡呼叫 calRenderNotes 一律帶 forceEditable=true、
 *    calOpenAddCheckDialog 要明確傳 'sticky'。
 * 由組合菜單「🗒 便利貼（翻頁）」主動開啟，平時不佔畫面。
 * ============================================================ */
'use strict';

// 背景色 / 字色候選：與桌面便利貼同一套色板（30 色 / 24 色），首個為紙張預設
const CAL_STICKY_BG_PALETTE = [
  '#FFFFFF', '#000000', '#FF3B30', '#FF9500', '#FFCC00', '#34C759',
  '#5AC8FA', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55', '#A2845E',
  '#8E8E93', '#FFF3B0', '#FFC9C9', '#FFE8CC', '#D3F9D8', '#A5D8FF',
  '#E5DBFF', '#FF8787', '#FFA94D', '#FFE066', '#8CE99A', '#74C0FC',
  '#B197FC', '#FAD8C0', '#FFE3E3', '#E7F5C2', '#C3FAE8', '#FFE9F0'
];
const CAL_STICKY_FG_PALETTE = [
  '#33384a', '#000000', '#FFFFFF', '#1f2430', '#4b5160', '#8E8E93',
  '#A2845E', '#007AFF', '#34C759', '#AF52DE', '#FF3B30', '#FF9500',
  '#E03131', '#2F9E44', '#0B7285', '#1864AB', '#5F3DC4', '#A61E4D',
  '#704818', '#F59F00', '#1098AD', '#495057', '#ADB5BD', '#212529'
];
const CAL_STICKY_DEF_BG = '#FFF3B0';
const CAL_STICKY_DEF_FG = '#000000';
// 手機版以 14px 為正文基準（桌面窗較小用 12px），字級倍率與桌面同一範圍 0.5–2.5
const CAL_STICKY_BASE_FONT = 14;
// localStorage 命名空間：每個 calendar 檔各自一份顯示偏好（只存在本機）
const CAL_STICKY_STORE_PREFIX = 'calStickyState:';

let calStickyIsOpen = false;
let calStickyCatalog = [];
let calStickyPages = [];
// ★ v361：临时便利贴 uid（仅本会话，不写入 calendar.md；参考桌面虚线图钉 📌 行为）。
let calTempStickyUids = new Set();
let calStickyIndex = 0;
let calStickyCurrentId = '';
let calStickyCurrentUid = '';
let calStickyStoreCache = null;
let calStickyStoreKeyCache = '';
let calStickyToastTimer = null;
let calStickyPendingRename = null;
let calStickyTouchStart = null;

function calStickyEl(id) { return document.getElementById(id); }

// ===== 本機持久化（只存顯示偏好：每張樣式 / 開關 / 上次頁次）=====
function calStickyCurrentFileName() {
  const name = (typeof state !== 'undefined' && state.currentFile && state.currentFile.name)
    ? state.currentFile.name : 'calendar.md';
  return String(name);
}
function calStickyStorageKey() {
  return CAL_STICKY_STORE_PREFIX + calStickyCurrentFileName().toLowerCase();
}
function calStickyLoadStore() {
  const key = calStickyStorageKey();
  if (calStickyStoreCache && calStickyStoreKeyCache === key) return calStickyStoreCache;
  let data = null;
  try { data = JSON.parse(localStorage.getItem(key) || 'null'); }
  catch (e) { console.warn('[LITE] 讀取便利貼設定失敗:', e); }
  const notes = (data && data.notes && typeof data.notes === 'object' && !Array.isArray(data.notes)) ? data.notes : {};
  const hidden = (data && Array.isArray(data.hidden)) ? data.hidden.filter((x) => typeof x === 'string') : [];
  calStickyStoreCache = {
    notes,
    hidden,
    lastId: (data && typeof data.lastId === 'string') ? data.lastId : '',
    // 頁次兜底：標題／日期被改（身分失效）時，至少回到上次停留的位置
    lastIdx: (data && typeof data.lastIdx === 'number' && isFinite(data.lastIdx))
      ? Math.max(0, Math.trunc(data.lastIdx)) : 0
  };
  calStickyStoreKeyCache = key;
  return calStickyStoreCache;
}
function calStickySaveStore() {
  if (!calStickyStoreCache) return;
  try { localStorage.setItem(calStickyStoreKeyCache, JSON.stringify(calStickyStoreCache)); }
  catch (e) {
    if (typeof showToast === 'function') showToast('無法保存便利貼設定：' + ((e && e.message) || e), 'error');
    else console.warn('[LITE] 保存便利貼設定失敗:', e);
  }
}
function calStickyResetStore() {
  calStickyStoreCache = null;
  calStickyStoreKeyCache = '';
}

// ===== 🆕 開檔後「請載入設定 JSON」提醒 =====
// 手機 LITE 的便利貼設定只存 localStorage，換 origin／清網站資料就整份消失；
// 可攜 JSON（sticky-notes-settings-*.json）是還原手段。本機找不到設定、
// 且本次開檔又沒帶入設定 JSON 時，提醒使用者去「開啟」一次選 calendar + 該 JSON。
//   loadedThisOpen：本次「開啟」動作是否已套用設定 JSON（由 app.js 的 handleFileSelect 傳入）
function calStickyHasStoredSettings() {
  try { return localStorage.getItem(calStickyStorageKey()) != null; }
  catch (e) { return false; }
}
const calStickyRemindedCalendars = new Set();   // 同一 session、同一 calendar 只提醒一次，避免重複打擾
function calStickyAfterCalendarOpen(loadedThisOpen) {
  if (typeof isCalendarMd !== 'function' || !isCalendarMd()) return;   // 非 calendar 檔不提醒
  if (calStickyHasStoredSettings()) return;                          // 本機已有設定資料 → 不提醒
  if (loadedThisOpen) return;                                        // 本次開檔已載入設定 JSON → 不提醒
  const name = calStickyCurrentFileName().toLowerCase();
  if (calStickyRemindedCalendars.has(name)) return;                   // 同一 session 同一 calendar 只提醒一次
  calStickyRemindedCalendars.add(name);
  // 🆕 這條是「請去載入設定」的提醒：常駐（persistent），不自動關閉，由使用者按 ✕ 手動關閉
  showToast('⚠ 本機找不到便利貼設定：若你曾匯出「sticky-notes-settings-*.json」，請用「開啟」一次選取 calendar 檔與該設定 JSON 來還原', 'info', 0, true);
}

// ===== 「設定已寫回 JSON」基線（保存角標用）=====
// 只比對樣式＋關閉清單；頁次（lastId/lastIdx）不列入，否則光是翻頁就會一直亮角標。
const CAL_STICKY_SYNCED_PREFIX = 'calStickySettingsSynced:';
let calStickySyncedCache = null;   // null＝本檔還沒建立基線
let calStickySyncedKeyCache = '';

function calStickySyncedKey() {
  return CAL_STICKY_SYNCED_PREFIX + calStickyCurrentFileName().toLowerCase();
}
function calStickySettingsSignature() {
  const store = calStickyLoadStore();
  const notes = {};
  Object.keys(store.notes || {}).sort().forEach((id) => {
    const prefs = (typeof StickySettings !== 'undefined')
      ? StickySettings.pickPrefs(store.notes[id])
      : (store.notes[id] || {});
    if (Object.keys(prefs).length) notes[id] = prefs;
  });
  const hidden = (store.hidden || []).slice().sort();
  return JSON.stringify({ notes, hidden });
}
function calStickyReadSynced() {
  const key = calStickySyncedKey();
  if (key === calStickySyncedKeyCache && calStickySyncedCache !== null) return calStickySyncedCache;
  let raw = null;
  try { raw = localStorage.getItem(key); } catch (e) { raw = null; }
  calStickySyncedKeyCache = key;
  calStickySyncedCache = (typeof raw === 'string') ? raw : null;
  return calStickySyncedCache;
}
function calStickyWriteSynced(signature) {
  calStickySyncedKeyCache = calStickySyncedKey();
  calStickySyncedCache = signature;
  try { localStorage.setItem(calStickySyncedKeyCache, signature); } catch (e) {}
}
// 目前設定是否和「上次寫回的 JSON」不同（供保存按鈕角標）
function calStickySettingsDirty() {
  if (typeof isCalendarMd !== 'function' || !isCalendarMd()) return false;
  const current = calStickySettingsSignature();
  const base = calStickyReadSynced();
  if (base === null) {   // 這個檔第一次使用：以現況當基線，不立刻亮角標
    calStickyWriteSynced(current);
    return false;
  }
  return base !== current;
}
// JSON 真的交付出去（picker 寫入／分享面板完成）之後才呼叫；取消不得呼叫
function calStickyMarkSettingsSaved() {
  calStickyWriteSynced(calStickySettingsSignature());
  if (typeof updateStatus === 'function') updateStatus();
}

// ===== 設定備份：匯出／載入可攜 JSON（桌面與 LITE 同一套轉換，見 sticky-settings.js）=====
// 手機 localStorage 對「origin + 檔名」敏感：換 port／LAN IP 或清網站資料就會整份不見。
// 這兩個動作讓使用者把樣式／開關／頁次存進 calendar 同目錄的 JSON，之後再寫回 storage。
function calStickySettingsFileName() {
  const base = calStickyCurrentFileName().replace(/\.md$/i, '') || 'calendar';
  return 'sticky-notes-settings-' + base + '.json';
}
function calStickySettingsFile() {
  const store = calStickyLoadStore();
  const payload = StickySettings.buildPortable({
    notes: store.notes,
    hidden: store.hidden,
    lastId: store.lastId,
    lastIdx: store.lastIdx
  }, calStickyCurrentFileName(), 'pwa-md-editor');
  return { name: calStickySettingsFileName(), content: JSON.stringify(payload, null, 2) };
}
// 回傳 { ok, canceled, how, name }；opts.silent＝由呼叫端統一回報，不自己彈 toast
async function calStickyExportSettings(opts) {
  opts = opts || {};
  const silent = !!opts.silent;
  if (typeof isCalendarMd !== 'function' || !isCalendarMd()) {
    if (!silent) showToast('請先開啟 calendar 檔', 'error');
    return { ok: false, canceled: false, error: 'no-file' };
  }
  if (typeof StickySettings === 'undefined') {
    if (!silent) showToast('設定轉換模組未載入，請重新整理頁面', 'error');
    return { ok: false, canceled: false, error: 'module-missing' };
  }
  let file = null;
  try { file = calStickySettingsFile(); }
  catch (e) {
    if (!silent) showToast('匯出設定失敗：' + ((e && e.message) || e), 'error');
    return { ok: false, canceled: false, error: (e && e.message) || String(e) };
  }

  // 桌面 Chromium：直接開儲存對話框（可選 iCloud 的 calendar 資料夾）
  if ('showSaveFilePicker' in window && typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: file.name,
        types: [{ description: '便利貼設定 JSON', accept: { 'application/json': ['.json'] } }]
      });
      const writable = await handle.createWritable();
      await writable.write(new Blob([file.content], { type: 'application/json;charset=utf-8' }));
      await writable.close();
      calStickyMarkSettingsSaved();
      if (!silent) showToast('已匯出設定：' + file.name + '（請與 calendar 檔放同一目錄）', 'success');
      return { ok: true, canceled: false, how: 'picker', name: file.name };
    } catch (e) {
      if (e && e.name === 'AbortError') return { ok: false, canceled: true, error: 'canceled' };
      if (!silent) showToast('匯出設定失敗：' + ((e && e.message) || e), 'error');
      return { ok: false, canceled: false, error: (e && e.message) || String(e) };
    }
  }

  // iOS / Android：分享面板（存到檔案）→ 下載兜底
  try {
    const how = await saveViaMobile(file.content, file.name);
    calStickyMarkSettingsSaved();
    if (!silent) {
      showToast(how === 'shared'
        ? '已送出設定檔：在分享面板選「儲存到檔案」→ 存到 calendar 同一目錄'
        : '已下載設定檔：' + file.name + '（請移到 calendar 同一目錄）', 'success');
    }
    return { ok: true, canceled: false, how, name: file.name };
  } catch (e) {
    if (e && e.name === 'AbortError') return { ok: false, canceled: true, error: 'canceled' };
    if (!silent) showToast('匯出設定失敗：' + ((e && e.message) || e), 'error');
    return { ok: false, canceled: false, error: (e && e.message) || String(e) };
  }
}
function calStickyReadJsonFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try { resolve(JSON.parse(String(reader.result || ''))); }
      catch (e) { reject(new Error('JSON 解析失敗：' + e.message)); }
    };
    reader.onerror = () => reject(new Error('無法讀取檔案'));
    reader.readAsText(file, 'UTF-8');
  });
}
function calStickyImportSettings() {
  if (typeof isCalendarMd !== 'function' || !isCalendarMd()) {
    showToast('請先開啟 calendar 檔', 'error');
    return;
  }
  if (calStickyEditMode && calStickyEditDirty) {
    showToast('便利貼內容有未保存的改動，請先保存再載入設定', 'error');
    return;
  }
  // iOS 的檔案選單對 accept 過濾不可靠（會把目標檔灰掉），故不設 accept，選完再驗內容
  const input = document.createElement('input');
  input.type = 'file';
  input.style.display = 'none';
  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    input.remove();
    if (file) calStickyApplySettingsFile(file);
  });
  document.body.appendChild(input);
  input.click();
}
// opts.auto＝開檔時「calendar + 設定 JSON」一起選的自動套用：不再彈確認，
//   因為選擇這個檔案本身就是使用者的明示意圖；成功與否則以 toast 回報。
async function calStickyApplySettingsFile(file, opts) {
  opts = opts || {};
  const auto = !!opts.auto;
  if (auto && calStickyEditMode && calStickyEditDirty) {
    showToast('便利貼內容有未保存的改動，這次不套用設定 JSON', 'info');
    return false;
  }
  let parsed = null;
  try { parsed = await calStickyReadJsonFile(file); }
  catch (e) { showToast(e.message, 'error'); return false; }
  let normalized = null;
  try {
    if (typeof StickySettings === 'undefined') throw new Error('設定轉換模組未載入，請重新整理頁面');
    normalized = StickySettings.normalize(parsed);
  } catch (e) {
    showToast('設定檔無法使用：' + ((e && e.message) || e), 'error');
    return false;
  }
  const next = normalized.store;
  const noteCount = Object.keys(next.notes).length;
  if (!noteCount && !next.hidden.length && !next.lastId) {
    showToast('這個 JSON 裡沒有便利貼設定', 'info');
    return false;
  }
  // 還沒開 calendar 檔（例如剛啟動就先選設定 JSON）：以 JSON 自帶的 calendarFile 為目標，
  //   先寫進那個檔的設定槽，之後開啟同名 calendar 檔就自動生效。
  const hasCurrent = (typeof isCalendarMd === 'function') && isCalendarMd();
  const currentName = hasCurrent ? calStickyCurrentFileName() : String(normalized.calendarFile || '');
  if (!hasCurrent && !/^calendar.*\.md$/i.test(currentName)) {
    showToast('請先開啟 calendar 檔，或選擇檔內帶 calendarFile 的設定 JSON', 'error');
    return false;
  }
  const storageKey = hasCurrent ? calStickyStorageKey() : CAL_STICKY_STORE_PREFIX + currentName.toLowerCase();
  const catalogIds = new Set(calStickyCatalog.map((n) => n.identity));
  const matched = Object.keys(next.notes).filter((id) => catalogIds.has(id)).length;
  const mismatch = normalized.calendarFile
    && normalized.calendarFile.toLowerCase() !== currentName.toLowerCase();
  if (!auto) {
    const lines = [
      '📥 載入便利貼設定',
      '',
      '檔案：' + file.name,
      '樣式：' + noteCount + ' 項（本檔符合 ' + matched + ' 項）',
      '關閉清單：' + next.hidden.length + ' 項',
      '上次頁次：第 ' + (next.lastIdx + 1) + ' 張'
    ];
    if (mismatch) {
      lines.push('', '⚠ 這份 JSON 來自「' + normalized.calendarFile + '」，與目前檔「' + currentName + '」不同。');
    }
    lines.push('', '將以此取代本機「' + currentName + '」現有的便利貼設定（原有設定無法復原）。', '', '確定載入？');
    if (!window.confirm(lines.join('\n'))) return false;
  }

  try {
    localStorage.setItem(storageKey, JSON.stringify({
      notes: next.notes,
      hidden: next.hidden,
      lastId: next.lastId,
      lastIdx: next.lastIdx
    }));
  } catch (e) {
    showToast('寫入設定失敗：' + ((e && e.message) || e), 'error');
    return false;
  }
  const summary = noteCount + ' 張樣式、' + next.hidden.length + ' 張關閉';
  if (!hasCurrent) {
    showToast('已套用便利貼設定：開啟「' + currentName + '」後生效（' + summary + '）', 'success');
    return true;
  }
  calStickyResetStore();
  calStickyRebuild();
  let idx = next.lastId ? calStickyPages.findIndex((n) => n.identity === next.lastId) : -1;
  if (idx < 0) idx = Math.min(next.lastIdx, Math.max(0, calStickyPages.length - 1));
  if (idx < 0) idx = 0;
  calStickyRenderPage(idx, { toast: false });
  // 匯入設定時若正在編輯：折疊狀態跟隨新設定（勾選＝折疊／未勾選＝還原全文）
  if (calStickyEditMode) {
    if (calStickyNotePrefs(calStickyCurrentId).undoneChecksOnly) calStickyApplyDoneFold();
    else calStickyExpandDoneFold();
  }
  if (calStickySheetOpen()) {
    calStickyRenderSheetList();
    const prefs = calStickyCurrentId ? calStickyNotePrefs(calStickyCurrentId) : calStickyNotePrefs('');
    calStickySyncControls(prefs);
    calStickyRenderSwatches(prefs);
  }
  // 剛載入的 JSON 就是磁碟上的現況 → 基線對齊，不必再提示寫回
  calStickyMarkSettingsSaved();
  if (auto) {
    showToast('已套用便利貼設定 JSON：' + summary
      + (mismatch ? '（JSON 來自「' + normalized.calendarFile + '」）' : ''), 'success');
  } else {
    calStickyShowToast('已載入設定：' + summary);
  }
  return true;
}

// ===== 目錄：把 sticky>0 的行程展開成 N 張 =====
// 身分＝標題|日期|序號（與桌面便利貼同口徑）：evpN 是位置型 uid，重排後會漂移，不能當長期身分。
function calStickyIdentityOf(ev, idx) {
  return String((ev && ev.title) || '') + '|' + String((ev && ev.date) || '') + '|' + (parseInt(idx, 10) || 0);
}
// ===== 🆕 VIEW 便利貼（合成貼「🔔 提醒」）=====
//   把「全部行程」（不限有沒有設便利貼，含聯運 calendar-*.md）裡帶 [[remind:名稱:規則]] 標記的行
//   彙總成一張，永遠排在清單／翻頁第一張。收哪些行：checkbox 只收未完成（- [ ]，已打勾的不必再提醒）；
//   列表項／段落／引用這類沒有完成狀態的行＝還沒做，一律收。與桌面同口径：
//     ① 不落盤：它是 calendar.md 的投影，樣式／開關只活在本機記憶體（見 calStickyViewPrefsLive）；
//     ② 只讀：渲染時 uid 給空字串 → 沒有 ✎ 圓點、checkbox 不可點，異動資料的按鈕一律收起；
//     ③ 瀏覽功能與其他貼一致（清單、翻頁、搜尋定位、樣式）。
const CAL_STICKY_VIEW_UID = '__view__';
const CAL_STICKY_VIEW_TITLE = '\ud83d\udd14 提醒';
const CAL_STICKY_VIEW_IDENTITY = CAL_STICKY_VIEW_TITLE + '||0';
const CAL_STICKY_VIEW_DONE_CHECK_RE = /^[ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+\[[xX]\](?=[ \t]|$)/;
const CAL_STICKY_VIEW_LIST_ITEM_RE = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\S/;
let calStickyViewPrefsLive = null;   // 本會話對 VIEW 貼做過的樣式調整（不寫 localStorage）
let calStickyViewHidden = false;     // 本會話把 VIEW 貼從翻頁清單關掉（同樣不落盤）
// 🆕 自定义 VIEW 便利贴规则的运行时缓存：
//   null = 还没从服务器拉过（首次 rebuild 会跳过自定义贴）
//   [] = 拉到了但规则为空
//   [...] = 规则阵列（已经过滤掉 builtin 规则）
let calStickyCustomViewRules = null;
let calStickyBuiltinViewRule = null;   // 🆕 内置「提醒」规则的存盘版（优先）；没有则回退到硬收集／引擎默认
function calStickyIsViewId(identity) { return identity === CAL_STICKY_VIEW_IDENTITY; }

// 🆕 自定义 VIEW 贴的 deps 映射：LITE 版函数名是 calXxx，桌面版引擎接口是 tlXxx
function calStickyViewDeps() {
  return {
    tlEscapeHtml: typeof escapeHtml === 'function' ? escapeHtml : (s) => String(s),
    tlRenderInlineMarkdown: typeof calRenderInlineMarkdown === 'function' ? calRenderInlineMarkdown : (s) => String(s),
    tlRenderNoteMarkers: typeof calRenderNoteMarkers === 'function' ? calRenderNoteMarkers : (s) => String(s),
    tlRenderTermDefs: typeof calRenderTermDefs === 'function' ? calRenderTermDefs : (s) => String(s),
    renderMarkdown: typeof renderMarkdown === 'function' ? renderMarkdown : (s) => String(s),
    tlMdShort: typeof calMdShort === 'function' ? calMdShort : (s) => String(s)
  };
}

// 🆕 从 /rules.json fetch 自定义 VIEW 便利贴规则：
//   serve.py 把这个路径代理到项目根 data/view-sticky-rules.json（桌面版维护作业写的档）。
//   fetch 失败（serve.py 没跑／档案不存在）→ 保持 calStickyCustomViewRules=null（下次 rebuild 跳过）。
async function calStickyLoadCustomViewRules() {
  try {
    console.log('[calStickyLoadCustomViewRules] fetching /rules.json ...');
    const res = await fetch('/rules.json', { cache: 'no-store' });
    if (!res.ok) { console.warn('[calStickyLoadCustomViewRules] HTTP', res.status); return null; }
    const data = await res.json();
    const raw = Array.isArray(data) ? data : (Array.isArray(data && data.rules) ? data.rules : []);
    // 🆕 捕获内置「提醒」规则的存盘版（优先），供 calStickyViewEntry 用引擎 buildRef 生成——让手机端也吃得到自定义
    const savedBuiltin = raw.filter((r) => r && typeof r === 'object' && (r.builtin === true || r.id === '__builtin_remind__'))[0] || null;
    calStickyBuiltinViewRule = savedBuiltin
      ? (typeof window.ViewStickyRules !== 'undefined' ? window.ViewStickyRules.normalizeRule(savedBuiltin) : savedBuiltin)
      : null;
    // 🆕 自定义规则：排除内置提醒（它单独走 calStickyViewEntry，不在这里重复生成）
    const rules = raw
      .filter((r) => r && typeof r === 'object')
      .filter((r) => !r.builtin && r.id !== '__builtin_remind__')
      .filter((r) => r.enabled !== false);   // 关闭的规则不生成贴
    calStickyCustomViewRules = rules;
    console.log('[calStickyLoadCustomViewRules] OK, custom rules:', rules.length, rules.map(r => r.id), 'builtin?', !!calStickyBuiltinViewRule);
    console.log('[calStickyLoadCustomViewRules] ViewStickyRules?', typeof window.ViewStickyRules);
    return rules;
  } catch (e) {
    console.warn('[calStickyLoadCustomViewRules] fetch failed:', e);
    return null;
  }
}
// 分組標題＝來源行程的標題＋（日期）＋（📎 來源文件名，僅 INCLUDE 事件顯示）：
//   標題本身帶 #／<BIG>／[[術語]] 時照其語義渲染，純文字標題才補 **粗體** 維持「分組」辨識度。
//   🆕 INCLUDE 外部文件的事件（ev.src 非空）尾巴加 `· 📎 文件名`，主檔事件不顯示（默認來源）。
function calStickyViewHeadMd(ev) {
  const title = String((ev && ev.title) || '(無標題)').replace(/\s+/g, ' ').trim();
  const date = (ev && ev.date) ? '（' + calMdShort(ev.date) + '）' : '';
  const src = (ev && ev.src) ? ' · 📎 ' + escapeHtml(String(ev.src).trim()) : '';
  const head = /^#{1,6}(\s|$)/.test(title) ? title + date : '**' + title + '**' + date;
  return head + src;
}
function calStickyViewNotesMd(events) {
  const groups = [];
  (Array.isArray(events) ? events : []).forEach((ev) => {
    if (!ev) return;
    const hits = [];
    let inFence = false;
    String(ev.notes || '').replace(/\r\n/g, '\n').split('\n').forEach((line) => {
      if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return; }
      if (inFence) return;
      // 收「帶 [[remind:]] 的行」：checkbox 只收未完成（已打勾的不必再提醒）；
      //   列表項／段落／引用沒有完成狀態＝還沒做，一律收（與桌面 tlViewStickyNotesMd 同口徑）
      if (!/\[\[remind:/i.test(line)) return;
      if (CAL_STICKY_VIEW_DONE_CHECK_RE.test(line)) return;
      const t = line.trim();
      // 列表項後面直接接「非列表行」＝CommonMark 的 lazy continuation → 會被並到上一條裡面，
      //   所以中間補一個空行（收集來的行原本未必相鄰，源檔的空行不會一起帶過來）。
      if (hits.length && !CAL_STICKY_VIEW_LIST_ITEM_RE.test(t) && CAL_STICKY_VIEW_LIST_ITEM_RE.test(hits[hits.length - 1])) hits.push('');
      hits.push(t);
    });
    if (!hits.length) return;
    groups.push({ head: calStickyViewHeadMd(ev), lines: hits });
  });
  if (!groups.length) return '';
  return groups.map((g) => g.head + '\n' + g.lines.join('\n')).join('\n\n');
}
function calStickyViewEntry(events) {
  // 🆕 手机端也吃得到维护作业里对「🔔 提醒」的自定义（标题／条件／通知／空行为／启用开关）：
  //   优先用引擎 buildRef（与桌面同口径），引擎没就绪或没规则时回退到下面的硬收集逻辑。
  if (calStickyBuiltinViewRule && typeof window.ViewStickyRules !== 'undefined') {
    try {
      const V = window.ViewStickyRules;
      const ref = V.buildRef(calStickyBuiltinViewRule, events, calStickyViewDeps());
      if (!ref) return null;   // 规则关闭／0 命中且 hide → 这张贴不出现（与硬收集返回 null 同义）
      return {
        uid: CAL_STICKY_VIEW_UID, idx: 0, isView: true, identity: CAL_STICKY_VIEW_IDENTITY,
        title: ref.title || CAL_STICKY_VIEW_TITLE, date: '', endDate: '', done: false, color: '',
        tags: [], notes: ref.notes || '', html: ref.html || '',
        src: '', ro: false, dirty: false,
        notify: ref.notify === true, notifySeconds: ref.notifySeconds
      };
    } catch (e) { /* 引擎炸了 → 回退到下面的硬收集逻辑 */ }
  }
  // 回退：硬收集（引擎没加载／没抓到存盘内置规则时），行为与旧版一致
  const notes = calStickyViewNotesMd(events);
  if (!notes) return null;   // 一條提醒都沒有 → 這張貼不存在（而不是開一張空的）
  return {
    uid: CAL_STICKY_VIEW_UID, idx: 0, isView: true, identity: CAL_STICKY_VIEW_IDENTITY,
    title: CAL_STICKY_VIEW_TITLE, date: '', endDate: '', done: false, color: '',
    tags: [], notes, src: '', ro: false, dirty: false
  };
}
// 當前這一頁是不是 VIEW 貼（翻頁／跳頁後都以「實際顯示的那張」為準）
function calStickyCurrentIsView() {
  const n = calStickyPages[calStickyIndex];
  return !!(n && n.isView && n.identity === calStickyCurrentId);
}
function calStickyBuildCatalog() {
  if (typeof isCalendarMd !== 'function' || !isCalendarMd()) return [];
  // 📎 多檔聯運：用「主档 + include 只讀事件」的併集，否則來自 calendar-*.md 的便利貼
  //   雖在行程列表看得到徽標（sticky>0），卻不在便利貼翻頁清單裡 → 點徽標翻不到。
  //   calRefreshAll 是唯一可信來源（同時刷新 state.calEvents / calHolidays / calDiaries）。
  let events = [];
  if (typeof calRefreshAll === 'function') {
    calRefreshAll();
    events = (typeof state !== 'undefined' && Array.isArray(state.calEvents)) ? state.calEvents : [];
  } else if (typeof parseCalendarEvents === 'function' && typeof elements !== 'undefined' && elements.editor) {
    events = parseCalendarEvents(elements.editor.value);
  }
  const normalNotes = [];
  events.forEach((ev) => {
    // 不設上限：與桌面便利貼同一口徑（表單 UI 以 9 為輸入上限，但檔案既有 >9 張不可靜默截斷）
    const formalCount = Math.max(0, parseInt(ev.sticky, 10) || 0);
    const isTemp = formalCount === 0 && calTempStickyUids.has(ev.uid);
    const count = formalCount || (isTemp ? 1 : 0);
    for (let i = 0; i < count; i += 1) {
      normalNotes.push({
        uid: ev.uid,
        idx: i,
        identity: calStickyIdentityOf(ev, i),
        title: ev.title || '',
        date: ev.date || '',
        endDate: ev.endDate || '',
        done: !!ev.done,
        color: ev.color || '',
        tags: Array.isArray(ev.tags) ? ev.tags.slice() : [],
        notes: ev.notes || '',
        // 📄 來源檔案：來自「開啟」多選併入的聯運行程才有值（主档＝空字串）。
        //   dirty＝該來源檔有便利貼修改還沒匯出寫回（chip/徽标打 ●）。
        src: ev.src || '',
        ro: !!ev.ro,
        dirty: !!ev.roDirty,
        isTemp: !!isTemp
      });
    }
  });

  // 🆕 自定义 VIEW 便利贴（从 /rules.json fetch 的规则，buildRefs 生成）：
  //   只在 calStickyCustomViewRules !== null 时生成（fetch 已完成）；
  //   引擎 window.ViewStickyRules 由 serve.py /vsr.js 跨目录代理加载。
  //   📍 位置：🔔 内置 VIEW 之后、普通便利贴之前（与桌面版 tlStickyNoteRefs 同顺序）。
  const customViews = [];
  if (calStickyCustomViewRules !== null && calStickyCustomViewRules.length &&
      typeof window.ViewStickyRules !== 'undefined') {
    const V = window.ViewStickyRules;
    const deps = calStickyViewDeps();
    try {
      // 🆕 注意：buildRefs(rules, events, deps) —— **rules 在第一个位置**！参数顺序别搞反！
      const refs = V.buildRefs(calStickyCustomViewRules.map((r) => V.normalizeRule(r)), events, deps);
      console.log('[calStickyBuildCatalog] custom VIEW refs:', refs.length, refs.map(r => ({key: r.key, title: r.title})));
      (refs || []).forEach((ref) => {
        customViews.push({
          uid: ref.key,
          idx: 0,
          identity: ref.key + '||0',
          title: ref.title || '(未命名)',
          date: ref.date || '',
          endDate: ref.endDate || '',
          done: false,
          color: ref.color || '',
          tags: ref.tags || [],
          notes: ref.notes || '',
          html: ref.html || '',   // 🆕 多段落 VIEW 富渲染（含 .vsr-display 页签结构）；有则优先用，否则回退 notes
          src: '',
          ro: true,
          dirty: false,
          isView: true,       // 标记为 VIEW 贴：徽标／只读／＋☐ 隐藏全靠这个 boolean
          customView: true,   // 标记为「自定义」VIEW 贴：hidden 过滤走 localStorage（不用 calStickyViewHidden）
          // 🆕 启动通知（规则里勾了「通知讯息」）：便利贴启动时先闪烁显示这张贴
          notify: ref.notify === true,
          notifySeconds: ref.notifySeconds
        });
      });
    } catch (e) { /* buildRefs 抛错 → 这条规则静默跳过，不影响其他 */ }
  }

  // 🆕 顺序与桌面版 tlStickyNoteRefs 完全对齐：
  //   🔔 内置 VIEW → 自定义 VIEW → 普通便利贴
  const builtinView = calStickyViewEntry(events);
  const out = [];
  if (builtinView) out.push(builtinView);       // 🔔 永远第一张
  customViews.forEach((v) => out.push(v));       // 自定义 VIEW 紧跟
  normalNotes.forEach((n) => out.push(n));       // 最后才是普通便利贴
  console.log('[calStickyBuildCatalog] order: builtin=', builtinView ? 1 : 0, 'custom=', customViews.length, 'normal=', normalNotes.length, '→ total=', out.length);
  return out;
}
function calStickyRebuild() {
  calStickyCatalog = calStickyBuildCatalog();
  const hidden = new Set(calStickyLoadStore().hidden);
  // 🆕 内置 🔔 VIEW 贴用 calStickyViewHidden（本会话变量）；
  //   自定义 VIEW 贴和普通便利贴都用 localStorage hidden（持久化）
  calStickyPages = calStickyCatalog.filter((n) => {
    if (n.isView && !n.customView) return !calStickyViewHidden;
    return !hidden.has(n.identity);
  });
}
// ★ v361：定位找不到便利贴时，询问是否把该日程事件临时设为便利贴（仅本会话）。
function calOfferTempSticky(title, date, uid) {
  const wanted = calNormManualTitle(title);
  const events = (typeof state !== 'undefined' && Array.isArray(state.calEvents)) ? state.calEvents : [];
  const ev = uid
    ? events.find((x) => x && String(x.uid || '') === String(uid))
    : events.find((x) => x && calNormManualTitle(x.title) === wanted &&
      (!date || String(x.date || '') === String(date))) ||
      events.find((x) => x && calNormManualTitle(x.title) === wanted);
  if (!ev || !ev.uid) return false;
  if (calTempStickyUids.has(ev.uid)) return true;
  const ok = window.confirm('找不到便利貼「' + String(title || '').slice(0, 40) + '」。\n\n' +
    '是否將此日程事件臨時設為便利貼並繼續定位？\n（僅本次使用有效，不會寫入 calendar.md）');
  if (!ok) return false;
  calTempStickyUids.add(ev.uid);
  calStickyRebuild();
  return true;
}

// ===== 每張便利貼的顯示偏好 =====
function calStickyIsHex(v) { return /^#[0-9a-fA-F]{6}$/.test(String(v || '')); }
function calStickyNotePrefs(identity) {
  const store = calStickyLoadStore();
  // 🆕 VIEW 貼的偏好只活在本機記憶體（它是投影，不該在 localStorage 留下設定）
  const raw = (calStickyIsViewId(identity) ? calStickyViewPrefsLive : (identity && store.notes[identity])) || {};
  // 🆕 外框流星：每貼可配置（開關／飛速／大小／形狀／顏色／焰尾），預設關閉
  const m = (raw.meteor && typeof raw.meteor === 'object') ? raw.meteor : {};
  const meteor = {
    on: m.on === true,
    speed: (typeof m.speed === 'number' && isFinite(m.speed)) ? Math.min(30, Math.max(3, Math.round(m.speed))) : 12,
    size: (typeof m.size === 'number' && isFinite(m.size)) ? Math.min(120, Math.max(4, Math.round(m.size))) : 12,
    shape: (m.shape === 'comet' || m.shape === 'sharp' || m.shape === 'band' || m.shape === 'twin') ? m.shape : 'comet',
    color: calStickyIsHex(m.color) ? m.color : '#ffae00',
    follow: m.follow === true,
    rainbow: m.rainbow === true,
    flame: (typeof m.flame === 'number' && isFinite(m.flame)) ? Math.min(600, Math.max(10, Math.round(m.flame))) : 160
  };
  return {
    color: calStickyIsHex(raw.color) ? raw.color : CAL_STICKY_DEF_BG,
    opacity: (typeof raw.opacity === 'number' && isFinite(raw.opacity)) ? Math.min(100, Math.max(20, Math.round(raw.opacity))) : 100,
    fontScale: (typeof raw.fontScale === 'number' && isFinite(raw.fontScale)) ? Math.min(2.5, Math.max(0.5, +raw.fontScale.toFixed(2))) : 1,
    fontColor: calStickyIsHex(raw.fontColor) ? raw.fontColor : CAL_STICKY_DEF_FG,
    fontWeight: [400, 600, 700].indexOf(raw.fontWeight) >= 0 ? raw.fontWeight : 400,
    undoneChecksOnly: raw.undoneChecksOnly === true,
    // 🆕 卷動位置：每貼記住「上次離開前」的位置（統一行為，非設定項）
    //    刻意不進 StickySettings.pickPrefs → 不進可攜 JSON、也不會亮「保存」角標
    scrollPos: (typeof raw.scrollPos === 'number' && isFinite(raw.scrollPos)) ? Math.max(0, Math.round(raw.scrollPos)) : 0,
    meteor: meteor
  };
}
function calStickyWritePrefs(identity, prefs) {
  if (!identity) return;
  // 🆕 VIEW 貼＝只讀投影：樣式只在本次會話生效，一律不進 localStorage（也不因此把設定標成「未保存」）
  if (calStickyIsViewId(identity)) { calStickyViewPrefsLive = prefs; return; }
  calStickyLoadStore().notes[identity] = prefs;
  calStickySaveStore();
  // 樣式變更 → 保存角標依「與上次寫回的 JSON 是否不同」重算
  if (typeof updateStatus === 'function') updateStatus();
}

// ===== 色彩工具（透明度＝8 位 hex 的 alpha；標籤底色依字色亮度取反）=====
function calStickyParseHex(hex) {
  let h = String(hex || '').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function calStickyTint(hex, opacityPct) {
  const rgb = calStickyParseHex(hex) || [255, 243, 176];
  const a = Math.min(1, Math.max(0.2, (opacityPct == null ? 100 : opacityPct) / 100));
  return 'rgba(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ', ' + a.toFixed(2) + ')';
}
function calStickyContrastTagBg(hex) {
  const rgb = calStickyParseHex(hex);
  if (!rgb) return 'rgba(0, 0, 0, .07)';
  const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  return lum > 0.6 ? 'rgba(0, 0, 0, .18)' : 'rgba(255, 255, 255, .28)';
}
function calStickyApplyStyle(prefs) {
  const note = calStickyEl('calStickyNote');
  if (!note) return;
  note.style.background = calStickyTint(prefs.color, prefs.opacity);
  note.style.setProperty('--cal-sticky-fg', prefs.fontColor);
  // 🆕 紙張實色（不隨透明度變淡）：供搜尋高標做 reverse（字=紙色、底=字色）時取用
  note.style.setProperty('--cal-sticky-bg', calStickyTint(prefs.color, 100));
  note.style.setProperty('--cal-sticky-tag-bg', calStickyContrastTagBg(prefs.fontColor));
  const body = calStickyEl('calStickyBody');
  if (!body) return;
  body.style.fontSize = (CAL_STICKY_BASE_FONT * (prefs.fontScale || 1)).toFixed(2) + 'px';
  body.style.color = prefs.fontColor;
  body.style.fontWeight = String(prefs.fontWeight || 400);
  body.classList.toggle('cal-sticky-only-undone', !!prefs.undoneChecksOnly);
  // 🆕 gp 区块完成状态计算：「只看未完成」开启时，按 md-unit 内 checkbox 的完成情况打 class
  calStickyApplyGpUnitDoneState(body, !!prefs.undoneChecksOnly);
  // 🆕 外框流星：開關 → 掛 .meteor-on＋形狀 class；其餘參數走 CSS 變數（--m-color/--m-dur/--m-head/--m-flame）
  const m = prefs.meteor;
  note.classList.toggle('meteor-on', !!(m && m.on));
  note.classList.toggle('meteor-rainbow', !!(m && m.on && m.rainbow));
  note.classList.remove('meteor-shape-comet', 'meteor-shape-sharp', 'meteor-shape-band', 'meteor-shape-twin');
  if (m && m.on) {
    note.classList.add('meteor-shape-' + (m.shape || 'comet'));
    const mColor = (m.follow && prefs.fontColor) ? prefs.fontColor : (m.color || '#ffae00');
    note.style.setProperty('--m-color', mColor);
    note.style.setProperty('--m-dur', (m.speed || 12) + 's');
    // 焰火長度(flame)＝「亮頭+拖尾總可見長度(px)」：先依便利貼周長反推總角度，再從中切出亮頭。
    // 亮頭不超過總長一半，讓 flame 設很小時整段都短（否則固定 12° 亮頭會吃掉預算、使 10px 失效）。
    const nW = note.clientWidth || 360, nH = note.clientHeight || 360;
    const perim = 2 * (nW + nH);
    const sizeHead = Math.min(120, Math.max(1, m.size || 12));
    let totalDeg = ((m.flame || 160) / perim) * 360;
    totalDeg = Math.min(300, Math.max(1.5, totalDeg));
    const headDeg = Math.max(0.5, Math.min(sizeHead, totalDeg * 0.5));
    const tailDeg = Math.max(0.5, totalDeg - headDeg);
    note.style.setProperty('--m-head', headDeg + 'deg');
    note.style.setProperty('--m-flame', tailDeg + 'deg');
    // 🆕 大小同步放大环厚：旧上限 40°→2px，新上限 120°→6px（3×），40° 以下维持 2px 不退化
    note.style.setProperty('--m-thick', Math.min(6, Math.max(2, (m.size || 12) / 20)) + 'px');
  }
  // 編輯框與正文同一套字級/字色/字重（對齊桌面 applyContentFont），縮放偏好在編輯模式同樣生效
  const ea = calStickyEl('calStickyEditArea');
  if (ea) {
    ea.style.fontSize = (CAL_STICKY_BASE_FONT * (prefs.fontScale || 1)).toFixed(2) + 'px';
    ea.style.color = prefs.fontColor;
    ea.style.fontWeight = String(prefs.fontWeight || 400);
  }
}

// 🆕 遍历便利贴 body 内所有 .md-unit，根据其内部 checkbox 完成情况打状态 class。
//   - .gp-all-done     ＝ 区块内有 checkbox 且全部完成 → 整块隐藏（含说明行）
//   - .gp-no-checkbox  ＝ 区块内没有 checkbox → 整块隐藏（无完成追踪意义）
//   - .gp-has-undone   ＝ 区块内有 checkbox 且至少一个未完成 → 整块保留（含说明行）
//   注意：:scope 只选直接子级的 .ev-md-check，不会误伤嵌套结构。
//   与桌面端 desktop-note.js 的 applyGpUnitDoneState 同口径。
function calStickyApplyGpUnitDoneState(body, enable) {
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

// ===== meta / 子事件進度 =====
function calStickySpanDays(a, b) {
  const d1 = new Date(a + 'T00:00:00');
  const d2 = new Date(b + 'T00:00:00');
  if (isNaN(d1) || isNaN(d2)) return 1;
  return Math.round((d2 - d1) / 86400000) + 1;
}
function calStickyMetaText(note) {
  const d = note.date || '';
  const e = (note.endDate && note.endDate !== note.date) ? note.endDate : '';
  let s = d && e ? d + ' – ' + e + ' · 共' + calStickySpanDays(d, e) + '天' : (d || e || '');
  if (note.done) s += ' · 已完成';
  return s;
}
// 只統計非代碼圍欄內的 checkbox 行（與桌面 parseNoteChecks 同規則）
function calStickyParseChecks(text) {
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
function calStickyProgressHtml(note) {
  const subs = calStickyParseChecks(note.notes);
  if (!subs.length) return '';
  const done = subs.filter((s) => s.done).length;
  const all = done === subs.length;
  return '<span class="cal-sticky-progress' + (all ? ' all-done' : '') +
    '" title="子事件：' + done + ' / ' + subs.length + ' 已完成">' + done + '/' + subs.length + '</span>';
}
// meta 行右側操作（與桌面便利貼同口徑）：＋☐▾ 加入（三模式下拉）、☐/☑ 只看未完成
//   🆕 VIEW 貼（note.isView）只給「只看未完成」＋「排序」兩顆純顯示開關，不給 ＋☐▾（那是異動資料）
function calStickyMetaActionsHtml(prefs, note) {
  const on = !!(prefs && prefs.undoneChecksOnly);
  return '<span class="cal-sticky-meta-actions">' +
    (note && note.isView ? '' :
      '<button type="button" class="cal-sticky-meta-btn cal-sticky-addcheck" aria-haspopup="menu"' +
      ' title="加入內容（checkbox 子事件／MD 表格／自由編輯）" onclick="calStickyToggleAddCheckMenu(event)">＋☐▾</button>') +
    '<button type="button" class="cal-sticky-meta-btn cal-sticky-undone-toggle' + (on ? ' active' : '') + '"' +
    ' aria-pressed="' + (on ? 'true' : 'false') + '"' +
    ' title="' + (on ? '僅顯示未完成的 checkbox 子事件（點擊顯示全部）' : '只顯示未完成的 checkbox 子事件') + '"' +
    ' onclick="calStickyToggleUndone()">' + (on ? '☑' : '☐') + '</button>' +
    calStickyViewSortSelectHtml(note) + '</span>';
}
function calStickySyncMetaActions(prefs) {
  const metaEl = calStickyEl('calStickyMeta');
  const btn = metaEl ? metaEl.querySelector('.cal-sticky-undone-toggle') : null;
  if (!btn) return;
  const on = !!(prefs && prefs.undoneChecksOnly);
  btn.textContent = on ? '☑' : '☐';
  btn.classList.toggle('active', on);
  btn.setAttribute('aria-pressed', String(on));
  btn.title = on ? '僅顯示未完成的 checkbox 子事件（點擊顯示全部）' : '只顯示未完成的 checkbox 子事件';
}
// ===== 🆕 VIEW 便利貼排序（對齊桌面 desktop-note.js 的 normalizeViewSortUnits / viewSortContainer）=====
//   · 排序鍵單一可信來源＝投影貼 DOM 裡 .ev-md-edit[data-text] 的原文（取全部 [[cr:…]]／[[cp:…]] 中較晚者），
//     其次才是渲染後的 🆕／✅ 可見日期；/vsr.js 下發的 data-cr-date 只有 cr，不能當唯一依據。
//     投影貼的 ✎ 圓點只是被 CSS 藏起來（.cal-sticky-view .ev-md-edit），DOM 仍在，故 data-text 可靠。
//   · 組（來源行程）鍵＝組內最大單元日期；組內完全沒有標記日期才退 .vsr-group-head 的事件日期。
//   · 原序＝還原「重繪當下」的 DOM 順序；升冪＝早的在上；降冪＝晚的在上；缺日期升冪置頂、降冪置底。
//   · ⚠️ 模式切換只重排、絕不重新 capture 原序，否則會把「已排序」順序誤當成原序基線。
//   · 模式按 identity 存 localStorage（沿用 calStickyInitViewDisplay 的 vsr-display-mode 口徑），
//     刻意不進 calStickyNotePrefs／設定簽名／可攜 JSON，避免把純顯示偏好標成「設定未保存」。
const CAL_STICKY_VIEW_SORT_PREFIX = 'vsr-sort-mode:';
function calStickyViewSortMode(identity) {
  try {
    const v = localStorage.getItem(CAL_STICKY_VIEW_SORT_PREFIX + String(identity || ''));
    return (v === 'asc' || v === 'desc') ? v : 'orig';
  } catch (e) { return 'orig'; }
}
function calStickySetViewSortMode(identity, mode) {
  try { localStorage.setItem(CAL_STICKY_VIEW_SORT_PREFIX + String(identity || ''), mode); } catch (e) {}
}
function calStickyViewSortSelectHtml(note) {
  if (!note || !note.isView) return '';
  const cur = calStickyViewSortMode(note.identity);
  const opt = (v, label) => '<option value="' + v + '"' + (cur === v ? ' selected' : '') + '>' + label + '</option>';
  return '<select class="cal-sticky-view-sort" aria-label="VIEW 便利貼排序"' +
    ' title="排序：行事件按建立日 cr 與完成日 cp 中較晚者（兩者都沒有則用事件日期）；升冪／降冪＝組內按小事件日期、組間按組內最大日期"' +
    ' onchange="calStickyOnViewSortChange(this, event)">' +
    opt('orig', '原序') + opt('asc', '升冪') + opt('desc', '降冪') + '</select>';
}
function calStickyOnViewSortChange(sel, ev) {
  if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  const v = sel && sel.value;
  if (v !== 'orig' && v !== 'asc' && v !== 'desc') return;
  if (!calStickyCurrentId) return;
  if (v === calStickyViewSortMode(calStickyCurrentId)) return;
  calStickySetViewSortMode(calStickyCurrentId, v);
  calStickyApplyViewSort();   // DOM 未重繪 → 只重排，不重新 capture
}
// 取「所有 cr/cp 日期裡最晚的一個」（YYYY-MM-DD 字典序＝時間序）；一個 {gp} 群可能每行各有自己的 cp，故用 g 正則全掃
// 🆕 2026-11-08：新寫入的 cr/cp 為 [[cr:YYYY-MM-DD HH:mm]]（本機 24H、無秒）。
//   排序比較一律先正規化成 "YYYY-MM-DD HH:mm"：舊標記無時間 → 視當天 00:00；
//   ⛔ 絕不拿原始字串直接比（'2026-11-08' 字典序會小於 '2026-11-08 00:00'，同日新舊資料會錯位）。
//   對外回傳的仍是「原始最晚標記值」（舊資料維持純日期、新資料帶時間），既有 data-* 斷言零回歸。
function calStickyViewSortKey(s) {
  const m = String(s == null ? '' : s).trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/);
  return m ? m[1] + ' ' + (m[2] || '00:00') : '';
}
function calStickyViewSortLatestMarker(s) {
  let best = '', bestKey = '';
  const re = /\[\[(?:cr|cp):(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?\]\]/g;
  let m;
  while ((m = re.exec(String(s || '')))) {
    const raw = m[1] + (m[2] ? ' ' + m[2] : '');
    const key = calStickyViewSortKey(raw);
    if (!bestKey || key > bestKey) { bestKey = key; best = raw; }
  }
  return best;
}
function calStickyViewSortLatestVisible(s) {
  let best = '', bestKey = '';
  const re = /(?:\u{1F195}|\u2705)\s*(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/gu;   // 🆕 建立日／✅ 完成日；📅 預計完成不參與排序
  let m;
  while ((m = re.exec(String(s || '')))) {
    const raw = m[1] + (m[2] ? ' ' + m[2] : '');
    const key = calStickyViewSortKey(raw);
    if (!bestKey || key > bestKey) { bestKey = key; best = raw; }
  }
  return best;
}
function calStickyViewSortUnitDate(el) {
  // ① 只讀圓點的 data-text 存整塊原文（最可靠，含 [[cr:…]] / [[cp:…]]）
  const dot = el.querySelector && el.querySelector('.ev-md-edit[data-text]');
  if (dot) {
    const d = calStickyViewSortLatestMarker(dot.getAttribute('data-text'));
    if (d) return d;
  }
  // ①b 🆕 2026-11-08：長徽標視覺只顯示「MM-DD」，完整 date+time 存在 data-date；
  //     補一條讀取路徑，避免沒有編輯圓點的單元退化成純日期排序。⛔ dl 不參與排序。
  const marks = el.querySelectorAll && el.querySelectorAll('.ev-date-mark[data-date]');
  if (marks && marks.length) {
    let best = '', bestKey = '';
    Array.from(marks).forEach((mk) => {
      if (mk.classList && mk.classList.contains('ev-date-dl')) return;
      const raw = mk.getAttribute('data-date') || '';
      if (!raw) return;
      const k = calStickyViewSortKey(raw);
      if (!bestKey || k > bestKey) { bestKey = k; best = raw; }
    });
    if (best) return best;
  }
  // ② 渲染後的可見文字「🆕 YYYY-MM-DD」／「✅ YYYY-MM-DD」（舊 HTML 的純文字兜底）
  const v = calStickyViewSortLatestVisible(el.textContent);
  if (v) return v;
  // ③ HTML 裡殘留的字面標記（含屬性）
  const r = calStickyViewSortLatestMarker(el.innerHTML);
  if (r) return r;
  // ④ 引擎下發值（只有 cr，當相容回退；窗內會再覆蓋成新值）
  return String(el.getAttribute('data-unit-date') || el.getAttribute('data-cr-date') || '');
}
function calStickyViewSortGroupDate(head) {
  const d = head.getAttribute('data-group-date');
  if (d) return d;
  const m = String(head.textContent || '').match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}
function calStickyViewSortIsUnit(el) {
  return !!(el && el.nodeType === 1 && el.classList.contains('vsr-sort-unit'));
}
function calStickyViewSortSegs(bodyEl) {
  const body = bodyEl || calStickyEl('calStickyBody');
  return body ? Array.from(body.querySelectorAll('.vsr-seg')) : [];
}
// 只加 class 與 data-*，不改 DOM 層級 → 視覺零影響（.vsr-sort-unit 無 CSS 規則）
function calStickyNormalizeViewSortUnits(bodyEl) {
  calStickyViewSortSegs(bodyEl).forEach((seg) => {
    let groupDate = '';
    Array.from(seg.children).forEach((el) => {
      if (el.classList.contains('vsr-group-head')) {
        groupDate = calStickyViewSortGroupDate(el);
        el.setAttribute('data-group-date', groupDate);
        return;
      }
      if (el.classList.contains('vsr-seg-hd')) return;   // 段落標題不是行事件
      const isUnit = el.classList.contains('vsr-sort-unit') ||
        el.classList.contains('md-unit') || el.classList.contains('ev-md-check') ||
        !!(el.querySelector && el.querySelector('.ev-md-check, .md-unit'));
      if (!isUnit) return;
      el.classList.add('vsr-sort-unit');
      const unitDate = calStickyViewSortUnitDate(el);
      el.setAttribute('data-unit-date', unitDate);
      el.setAttribute('data-sort-date', unitDate || groupDate || el.getAttribute('data-sort-date') || '');
    });
  });
}
function calStickyCmpViewDate(a, b, dir) {
  // 🆕 一律先正規化成 date+time 再比：舊純日期＝當天 00:00，新格式＝實際 HH:mm，同日也能分先後。
  const av = calStickyViewSortKey(a), bv = calStickyViewSortKey(b);
  if (av === bv) return 0;
  if (av === '') return dir === 'asc' ? -1 : 1;
  if (bv === '') return dir === 'asc' ? 1 : -1;
  return dir === 'asc' ? (av < bv ? -1 : 1) : (av > bv ? -1 : 1);
}
function calStickyViewGroupSortDate(head, itemEls) {
  // 🆕 組內取最大值也要用 date+time 正規化比較，否則同日 09:00／16:00 會只看日期而誤判。
  const gd = head.getAttribute('data-group-date') || '';
  let maxDate = '', maxKey = '', hasDate = false;
  itemEls.forEach((it) => {
    const d = it.getAttribute('data-unit-date') || '';
    if (!d) return;
    hasDate = true;
    const k = calStickyViewSortKey(d);
    if (!maxKey || k > maxKey) { maxKey = k; maxDate = d; }
  });
  return hasDate ? maxDate : gd;
}
function calStickyViewSortContainer(container, dir) {
  if (!container) return;
  // vsr-group-head 起一組（其後連續的 vsr-sort-unit 為子事件），其餘元素原樣保留
  const tokens = [];
  let cur = null;
  Array.from(container.children).forEach((el) => {
    if (el.classList.contains('vsr-group-head')) {
      if (cur) tokens.push(cur);
      cur = { type: 'group', head: el, items: [], gi: tokens.length };
    } else if (calStickyViewSortIsUnit(el)) {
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
  tokens.forEach((t) => {
    if (t.type !== 'group') return;
    t.items.forEach((u, i) => { u.ui2 = i; });
    t.items.sort((a, b) => {
      const r = calStickyCmpViewDate(a.el.getAttribute('data-sort-date'), b.el.getAttribute('data-sort-date'), dir);
      return r === 0 ? a.ui2 - b.ui2 : r;
    });
    t.sortDate = calStickyViewGroupSortDate(t.head, t.items.map((u) => u.el));
  });
  const groups = tokens.filter((t) => t.type === 'group');
  groups.sort((a, b) => {
    const r = calStickyCmpViewDate(a.sortDate, b.sortDate, dir);
    return r === 0 ? a.gi - b.gi : r;
  });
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
function calStickyCaptureViewSortOriginal(bodyEl) {
  calStickyViewSortSegs(bodyEl).forEach((seg) => { seg.__origChildren = Array.from(seg.children); });
}
function calStickyApplyViewSort() {
  if (!calStickyCurrentIsView()) return;
  const bodyEl = calStickyEl('calStickyBody');
  const dir = calStickyViewSortMode(calStickyCurrentId);
  calStickyViewSortSegs(bodyEl).forEach((seg) => calStickyViewSortContainer(seg, dir));
}
// ⚠️ 只在 bodyEl.innerHTML 重繪完成後呼叫；收口在 calStickyRenderPage（初始／翻頁／刷新皆走它）
function calStickyApplyViewSortAfterRender(bodyEl, note) {
  if (!bodyEl || !note || !note.isView) return;
  calStickyNormalizeViewSortUnits(bodyEl);
  calStickyCaptureViewSortOriginal(bodyEl);
  calStickyApplyViewSort();
}
// ===== END VIEW 便利貼排序 =====

// ===== 🆕 ＋☐▾ 下拉選單（對齊桌面便利貼：checkbox 子事件／MD 表格／自由編輯）=====
function calStickyAddCheckMenuEl() { return calStickyEl('calStickyAddCheckMenu'); }
function calStickyAddCheckMenuOpen() {
  const menu = calStickyAddCheckMenuEl();
  return !!menu && menu.classList.contains('open');
}
function calStickyCloseAddCheckMenu() {
  const menu = calStickyAddCheckMenuEl();
  if (menu) menu.classList.remove('open');
}
function calStickyOpenAddCheckMenu() {
  const menu = calStickyAddCheckMenuEl();
  const stage = calStickyEl('calStickyStage');
  const meta = calStickyEl('calStickyMeta');
  const chip = meta ? meta.querySelector('.cal-sticky-addcheck') : null;
  if (!menu || !stage || !chip) return;
  menu.classList.add('open');
  const sr = stage.getBoundingClientRect();
  const cr = chip.getBoundingClientRect();
  menu.style.left = Math.max(6, Math.min(cr.left - sr.left, sr.width - menu.offsetWidth - 6)) + 'px';
  const below = cr.bottom - sr.top + 6;
  // 剩餘空間不足時往上開，避免選單被 stage 下緣裁掉
  menu.style.top = (below + menu.offsetHeight > sr.height - 6
    ? Math.max(4, cr.top - sr.top - menu.offsetHeight - 6) : below) + 'px';
}
function calStickyToggleAddCheckMenu(event) {
  if (event) { event.preventDefault(); event.stopPropagation(); }
  if (calStickyAddCheckMenuOpen()) { calStickyCloseAddCheckMenu(); return; }
  calStickyOpenAddCheckMenu();
}
function calStickyPickAddMode(act) {
  calStickyCloseAddCheckMenu();
  if (!calStickyCurrentUid || typeof calOpenAddCheckDialog !== 'function') return;
  calOpenAddCheckDialog(calStickyCurrentUid, act, 'sticky');
}

// ===== 渲染一頁（循環）=====
function calStickyUpdateIndicator(current, total) {
  const text = total ? '第 ' + current + ' / ' + total + ' 張' : '沒有便利貼';
  const pageInd = calStickyEl('calStickyPageInd');
  if (pageInd) pageInd.textContent = text;
  const footInd = calStickyEl('calStickyFootInd');
  if (footInd) footInd.textContent = text;
  const foot = calStickyEl('calStickyFoot');
  if (foot) foot.style.display = total ? 'flex' : 'none';
  const multi = total > 1;
  const prevBtn = calStickyEl('calStickyPrevBtn');
  const nextBtn = calStickyEl('calStickyNextBtn');
  if (prevBtn) prevBtn.disabled = !multi;
  if (nextBtn) nextBtn.disabled = !multi;
  const editBtn = calStickyEl('calStickyEditBtn');
  if (editBtn) editBtn.disabled = !total;
  const modeBtn = calStickyEl('calStickyModeBtn');
  if (modeBtn) modeBtn.disabled = !total;
  const saveBtn = calStickyEl('calStickySaveBtn');
  if (saveBtn) saveBtn.disabled = !total;
}

// 顯示用短檔名：手機寬度有限，全名會被截成「calendar-calendar-d…」→ draft2 / draft3 分不出來。
//   聯運檔一律是 calendar*.md，前綴沒有資訊量，所以剝掉重複的 calendar 前綴，
//   只留真正能區分的那一段（calendar-calendar-draft2.md → draft2.md）；完整檔名留在 title。
function calStickyShortSrc(name) {
  let s = String(name || '').trim();
  let guard = 0;
  while (guard < 4 && /^calendar[-_.]/i.test(s)) { s = s.replace(/^calendar[-_.]/i, ''); guard += 1; }
  return s || String(name || '').trim();
}
// 🆕 來源檔案徽標（對齊桌面便利貼 applyDocBadge）：只在這張便利貼的行程來自
//   聯運檔（「開啟」時同批選進來的其它 calendar*.md）才出現。權限與桌面一致——**便利貼內容可改**（寫回來源檔），
//   只有行程本體（標題／日期／刪除／完成）鎖住，所以文案要說清楚「可編、但行程不可編」。
//   有修改未匯出時（dirty）尾巴加 ●，提醒還要把檔案匯出覆寫原檔。
function calStickyApplySrcBadge(note) {
  const el = calStickyEl('calStickySrcBadge');
  if (!el) return;
  // 🆕 VIEW 便利貼（聚合提醒視圖）→ 顯示專屬徽標，和一般 include 的 📄 來源徽標
  //   視覺區隔開來，一眼就知道「這是合成的只讀視圖，沒有對應的單一來源檔」
  if (note && note.isView) {
    el.textContent = '👁 VIEW 便利貼';
    el.title = 'VIEW 便利貼（聚合提醒視圖）\n從所有來源檔自動收集「今日待完成的行程」與便利貼 checkbox；\n唯讀顯示，沒有對應的單一來源檔。';
    el.classList.remove('dirty');
    el.classList.add('show', 'is-view');
    console.log('[calStickyApplySrcBadge] VIEW badge applied');
    return;
  }
  const src = String((note && note.src) || '').trim();
  if (src) {
    const dirty = !!note.dirty;
    el.textContent = '📄 ' + calStickyShortSrc(src) + (dirty ? ' ●' : '');
    el.title = '內容來源：' + src +
      '\n（便利貼內容可修改；行程本體不可編輯）' +
      (dirty ? '\n● 有修改還在本機，需在 📎 聯運檔案清單按 ↓ 匯出覆寫原檔' : '');
    el.classList.toggle('dirty', dirty);
    el.classList.remove('is-view');
    el.classList.add('show');
  } else {
    el.textContent = '';
    el.removeAttribute('title');
    el.classList.remove('show', 'dirty', 'is-view');
  }
}
// 🆕 多段落 VIEW 便利贴（手机端）：套用记忆的「顺序平铺／页签方式」并显示 active 段落；绑定点击。
//   偏好按便利贴 identity 记忆在 localStorage（vsr-display-mode:<identity> / vsr-display-active:<identity>）；
//   单段落或普通便利贴的 body 里没有 .vsr-display → 直接 no-op，零回归。
function calStickyInitViewDisplay(bodyEl, identity) {
  const disp = bodyEl && bodyEl.querySelector('.vsr-display');
  if (!disp) return;
  const segCount = Math.max(0, parseInt(disp.getAttribute('data-segs') || '0', 10) || 0);
  const store = (typeof localStorage !== 'undefined') ? localStorage : null;
  const modeKey = 'vsr-display-mode:' + identity, activeKey = 'vsr-display-active:' + identity;
  let mode = (store && store.getItem(modeKey) === 'tabs') ? 'tabs' : 'flat';
  let active = 0;
  if (store) {
    const a = parseInt(store.getItem(activeKey), 10);
    if (isFinite(a) && a >= 0 && a < segCount) active = a;
  }
  const apply = () => {
    disp.classList.toggle('vsr-mode-tabs', mode === 'tabs');
    disp.classList.toggle('vsr-mode-flat', mode !== 'tabs');
    disp.querySelectorAll('.vsr-mode-btn').forEach((b) => { b.classList.toggle('vsr-active', b.getAttribute('data-mode') === mode); });
    disp.querySelectorAll('.vsr-tab').forEach((t) => { t.classList.toggle('vsr-active', parseInt(t.getAttribute('data-seg'), 10) === active); });
    disp.querySelectorAll('.vsr-seg').forEach((s) => { s.classList.toggle('vsr-active', parseInt(s.getAttribute('data-seg'), 10) === active); });
  };
  apply();
  disp.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('.vsr-mode-btn, .vsr-tab');
    if (!t) return;
    if (t.classList.contains('vsr-mode-btn')) {
      mode = t.getAttribute('data-mode') === 'tabs' ? 'tabs' : 'flat';
      if (store) store.setItem(modeKey, mode);
    } else if (t.classList.contains('vsr-tab')) {
      const s = parseInt(t.getAttribute('data-seg'), 10);
      if (isFinite(s) && s >= 0 && s < segCount) { active = s; if (store) store.setItem(activeKey, String(s)); }
    }
    apply();
  });
}
function calStickyRenderPage(target, options) {
  options = options || {};
  // 🆕 通知期間使用者自己翻頁（左右鈕／滑動）→ 放棄整個通知階段，以使用者的操作為準
  if (calStickyNotifyActive && !calStickyNotifyRendering) calStickyNotifyCancel();
  // 🆕 換張／重繪前先記下「離開的那一張」的捲動位置（此刻 calStickyCurrentId 仍是它）。
  //    編輯中不記：編輯時 body 換成 textarea，讀到的是錯的位置。
  if (!calStickyEditMode) calStickyFlushScrollSave();
  calStickyCloseAddCheckMenu();   // 換頁＝＋☐ 的位置與所屬行程都變了，選單先收合
  calStickyRebuild();
  const total = calStickyPages.length;
  const noteEl = calStickyEl('calStickyNote');
  const emptyEl = calStickyEl('calStickyEmpty');
  if (!total) {
    calStickyIndex = 0;
    calStickyCurrentId = '';
    calStickyCurrentUid = '';
    const ovNone = calStickyEl('calStickyOverlay');
    if (ovNone) ovNone.classList.remove('cal-sticky-view');   // 🆕 沒有便利貼：只讀 class 也要清掉，否則殘留在下一份文件
    calStickyApplySrcBadge(null);   // 沒有便利貼時徽標一併清掉，否則會殘留上一張的檔名
    // 沒有便利貼：編輯模式直接退出（編輯對象已不存在，不留 textarea 與未保存態）
    if (calStickyEditMode) {
      calStickyEditMode = false;
      calStickyEditDirty = false;
      if (noteEl) noteEl.classList.remove('editing');
      const ea0 = calStickyEl('calStickyEditArea');
      if (ea0) ea0.style.boxShadow = '';
      calStickyResetDoneFold();
      calStickySyncEditBtn();
    }
    if (noteEl) noteEl.style.display = 'none';
    if (emptyEl) {
      emptyEl.style.display = 'flex';
      // 分兩種空狀態：全部被關掉 vs 這份文件根本沒有便利貼
      emptyEl.innerHTML = calStickyCatalog.length
        ? '所有便利貼都已關閉。<br>點左上角 ☰ 開啟清單。'
        : '此 calendar 檔目前沒有便利貼。<br><br>在行程編輯表單把「便利貼張數」設為 1 以上，<br>即可在這裡以翻頁方式查看。';
    }
    calStickyUpdateIndicator(0, 0);
    calStickyRenderSheetList();
    calStickySyncControls(null);
    calStickyRenderSwatches(calStickyNotePrefs(''));
    return;
  }
  if (noteEl) noteEl.style.display = 'flex';
  if (emptyEl) emptyEl.style.display = 'none';
  let i = (typeof target === 'number' && isFinite(target)) ? Math.trunc(target) : calStickyIndex;
  i = ((i % total) + total) % total; // 首尾循環，與桌面翻頁一致
  calStickyIndex = i;
  const note = calStickyPages[i];
  calStickyCurrentId = note.identity;
  calStickyCurrentUid = note.uid;
  // 🆕 VIEW 貼（🔔 提醒）＝只讀投影 → 覆層掛 class，CSS 收起 ✎／保存／日程編輯／新建／刪除／＋☐
  const ovEl = calStickyEl('calStickyOverlay');
  if (ovEl) ovEl.classList.toggle('cal-sticky-view', !!note.isView);
  const store = calStickyLoadStore();
  if (store.lastId !== note.identity || store.lastIdx !== i) {
    store.lastId = note.identity;
    store.lastIdx = i;
    calStickySaveStore();
  }
  const prefs = calStickyNotePrefs(note.identity);
  const titleEl = calStickyEl('calStickyTitle');
  if (titleEl) titleEl.innerHTML = note.title ? calRenderInlineMarkdown(note.title) : '(無標題)';
  calStickyApplySrcBadge(note);
  const metaEl = calStickyEl('calStickyMeta');
  if (metaEl) metaEl.innerHTML = escapeHtml(calStickyMetaText(note)) + calStickyProgressHtml(note) + calStickyMetaActionsHtml(prefs, note);
  const tagsEl = calStickyEl('calStickyTags');
  if (tagsEl) {
    tagsEl.innerHTML = note.tags.map((t) =>
      '<li>' + escapeHtml(typeof calTagLabel === 'function' ? calTagLabel(t) : t) + '</li>').join('');
  }
  const bodyEl = calStickyEl('calStickyBody');
  if (bodyEl) {
    // 🆕 自定义 VIEW 多段落便利贴：优先用 ref.html（富渲染，含 .vsr-display 页签结构），与桌面同款、两端一致；
    //   其余（普通便利贴、🔔 内置 VIEW、无 html 的自定义 VIEW）仍走原 calRenderNotes 平铺渲染。
    if (note.isView && note.html) {
      bodyEl.innerHTML = note.html;
    } else if (note.notes) {
      // forceEditable=true：便利貼是 include 備註唯一的編輯場所（行程檢視對 ro 行程是唯讀的），
      //   所以即使 note.ro 也照樣給 ✎ 與可勾 checkbox；寫回仍走 calCommitEventNotes（只改來源檔那一塊）
      // 🆕 VIEW 貼例外：uid 給空字串 → 走「唯讀渲染」分支（沒有 ✎ 圓點、checkbox 不可點）
      bodyEl.innerHTML = calRenderNotes(note.notes, note.isView ? '' : note.uid, true);
    } else {
      bodyEl.innerHTML = '<p style="opacity:.6">（無備註）</p>';
    }
    if (note.isView && note.html) calStickyInitViewDisplay(bodyEl, note.identity);
    // 🆕 VIEW 貼排序：重繪後統一歸一化排序鍵 → 留存原序 → 套用該張記住的排序模式
    //    （必須在 innerHTML 完成後；頁簽模式只切 display，不影響子節點重排）
    calStickyApplyViewSortAfterRender(bodyEl, note);
    if (options.resetScroll !== false) bodyEl.scrollTop = 0;
  }
  if (typeof calReturnSync === 'function') calReturnSync();   // 🆕 翻页后返回 combo 仍指向便利贴作用域
  // 🆕 定位高亮：渲染模式（非編輯）下，若定位開關生效，把搜尋詞以 <mark> 標示在標題與內容
  if (calStickyLocateEffective() && !calStickyEditMode) {
    const q = calStickyGetQuery();
    calStickyWrap(titleEl, q);
    calStickyWrap(bodyEl, q);
  }
  calStickyApplyStyle(prefs);
  // 🆕 還原「上次離開前」的捲動位置（統一行為，無設定項）。
  //    只在 resetScroll 時還原：編輯儲存（resetScroll=false）保留使用者當下位置，不強拉。
  if (options.resetScroll !== false && bodyEl) {
    const saved = calStickyGetScrollPos(note.identity);
    if (saved) requestAnimationFrame(() => { bodyEl.scrollTop = saved; });
  }
  calStickyUpdateIndicator(i + 1, total);
  calStickyRenderSheetList();
  calStickySyncControls(prefs);
  // 色板只在設定面板打開時重建（54 顆色鈕 × 每次翻頁會白白拖慢低階手機）；開面板時另有一次完整同步
  if (options.swatches === true || calStickySheetOpen()) calStickyRenderSwatches(prefs);
  if (options.toast) calStickyShowToast('第 ' + (i + 1) + ' / ' + total + ' 張');
}

function calStickyStep(delta) {
  if (!calStickyIsOpen || calStickyPages.length <= 1) return;
  if (!calStickyGuardDirtyForNav()) return;
  calStickyRenderPage(calStickyIndex + delta, { toast: true });
}
// ★ v340：编辑态翻页只换页、不换模式。先保存当前页（有改动时），再重绘并把 textarea 换成新页原文。
function calStickyStepInEdit(delta) {
  if (!calStickyIsOpen || calStickyPages.length <= 1 || !calStickyEditMode) return;
  if (calStickyEditDirty && !calStickySaveEdit()) return;
  const idx = Math.max(0, Math.min(calStickyPages.length - 1, calStickyIndex + delta));
  if (idx === calStickyIndex) return;
  calStickyRenderPage(idx, { toast: true });
  const ev = calStickyCurrentEvent();
  const ea = calStickyEl('calStickyEditArea');
  if (ea) {
    ea.value = ev ? (ev.notes || '') : '';
    ea.scrollTop = 0;
    ea.style.boxShadow = '';
  }
  calStickyEditDirty = false;
  calStickyMarkEditDirty(false);
  calStickyResetDoneFold();
  calStickyApplyDoneFold();
  calStickyEditGutter.invalidate();
  calStickyEditGutter.start();
  calStickySyncEditBtn();
}

function calStickyShowToast(text) {
  const el = calStickyEl('calStickyToast');
  if (!el) return;
  el.textContent = text;
  el.classList.add('show');
  if (calStickyToastTimer) clearTimeout(calStickyToastTimer);
  calStickyToastTimer = setTimeout(() => {
    el.classList.remove('show');
    calStickyToastTimer = null;
  }, 1000);
}

// ===== 清單（開 / 關；未開啟項獨立編號）=====
// 便利貼來自 calendar.md 的 ev.title，裡面會摻雜 Markdown/HTML/維基語法（<BIG>、**、[[...]]、# 標題、[x] 等）。
// 桌面版便利貼的 title 存的是純文字（從編輯器 textContent 來），所以清單不需要再 strip；
// LITE 版 title 直接用 ev.title（原始 markdown），必須這裡先清理才能在翻頁清單顯示乾淨的名稱。
function calStripTitleDecor(text) {
  let s = String(text || '');
  // 1) HTML 標籤（含 <BIG>、<u>、<em>、<strong>、<code> 等所有標籤）
  s = s.replace(/<[^>]+>/g, '');
  // 2) 維基連結 [[文字]]、[[文字|顯示]] → 保留顯示文字
  s = s.replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (m, label, shown) => (shown || label).trim());
  // 3) Markdown 連結 [文字](url) / ![alt](url) → 保留文字
  s = s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
  // 4) Markdown 強調／斜體／刪除線 **text** / *text* / __text__ / _text_ / ~~text~~
  s = s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2');
  s = s.replace(/(^|[^_])_([^_\n]+)_(?!_)/g, '$1$2');
  s = s.replace(/~~([^~]+)~~/g, '$1');
  // 5) Checkbox [x] [ ] [X] → 拿掉
  s = s.replace(/\[[xX ]\]\s*/g, '');
  // 6) 行首的 # / ## / ### 標題記號（只在行首才是 heading）
  s = s.replace(/^\s{0,3}#{1,6}\s+/, '');
  // 7) 多餘空白壓縮
  return s.replace(/\s+/g, ' ').trim();
}
// ★ v360：翻页菜单里的相邻页名称——去掉 <BIG> / # 等 MD 装饰，显示长度放宽到 22 字。
function calStickyNavNameOf(idx) {
  const total = calStickyPages.length;
  if (!total) return '';
  const i = ((idx % total) + total) % total;
  const n = calStickyPages[i];
  const raw = (n && n.title) || '';
  return calStripTitleDecor(raw).trim().slice(0, 22);
}
function calStickySetNavMenuLabels(menu) {
  if (!menu) return;
  const prevName = calStickyNavNameOf(calStickyIndex - 1);
  const nextName = calStickyNavNameOf(calStickyIndex + 1);
  const prevBtn = menu.querySelector('[data-act="prev"]');
  const nextBtn = menu.querySelector('[data-act="next"]');
  if (prevBtn) prevBtn.textContent = '‹ 上一张' + (prevName ? '：' + prevName : '');
  if (nextBtn) nextBtn.textContent = '下一张 ›' + (nextName ? '：' + nextName : '');
}
function calStickyNoteLabel(note) {
  const name = calStripTitleDecor(note.title) || '未命名便利貼';
  return name + (note.idx > 0 ? ' (' + (note.idx + 1) + ')' : '');
}
// 🆕 便利貼清單搜尋：標題（去裝飾）＋ 內容（notes）模糊匹配（不區分大小寫）
function calStickyMatchQuery(note, q) {
  if (!q) return true;
  const hay = (calStickyNoteLabel(note) + ' ' + (note.title || '') + ' ' + (note.notes || '')).toLowerCase();
  return hay.indexOf(q) >= 0;
}

// 🆕 combo 搜尋框：定位開關（locate toggle）—— 在便利貼渲染模式以 <mark> 高亮搜尋結果
//   規則：有搜尋內容時預設開啟（使用者可自行關閉）；無內容時固定關閉（不可開啟）。
let calStickyLocateOn = false;        // 使用者意圖：預設開 / 手動關
let calStickyLastQueryEmpty = true;   // 上一次查詢是否為空（用於「內容出現→預設開」的轉場判斷）
function calStickyGetQuery() {
  const el = calStickyEl('calStickySearch');
  return (((el && el.value) || '').trim().toLowerCase());
}
// 真正生效的定位：開關開著「且」有搜尋內容
function calStickyLocateEffective() {
  return calStickyLocateOn && !!calStickyGetQuery();
}
// 搜尋框 oninput：先處理「內容出現→預設開啟 / 內容消失→強制關閉」的轉場，再同步開關 UI 與重繪
function calStickyOnSearchInput() {
  const q = calStickyGetQuery();
  const empty = !q;
  if (!empty && calStickyLastQueryEmpty) calStickyLocateOn = true; // 內容剛出現 → 預設開啟
  if (empty) calStickyLocateOn = false;                            // 內容消失 → 強制關閉
  calStickyLastQueryEmpty = empty;
  calStickySyncLocate();
  calStickyRenderSheetList();
  // 渲染模式（翻頁視圖）即時反映定位高亮
  if (calStickyPages.length) calStickyRenderPage(calStickyIndex, { toast: false });
}
// 手動點擊定位開關（無內容時 disabled，不可開啟）
function calStickyToggleLocate() {
  if (!calStickyGetQuery()) return;
  calStickyLocateOn = !calStickyLocateOn;
  calStickySyncLocate();
  if (calStickyPages.length) calStickyRenderPage(calStickyIndex, { toast: false });
}
// 同步定位按鈕的 disabled / aria-pressed / 文字狀態
function calStickySyncLocate() {
  const btn = calStickyEl('calStickyLocateBtn');
  if (!btn) return;
  const q = calStickyGetQuery();
  const on = calStickyLocateOn && !!q;
  btn.disabled = !q;
  btn.setAttribute('aria-pressed', String(on));
  btn.classList.toggle('on', on);
  btn.textContent = on ? '📍 定位：開' : '📍 定位';
}
// 把 root 內所有文本節點的命中片段包成 <mark class="search-highlight">（只碰文本節點，不破壞標籤結構）
function calStickyWrap(root, query) {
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
function calStickyRenderSheetList() {
  const listEl = calStickyEl('calStickyList');
  if (!listEl) return;
  const titleEl = calStickyEl('calStickyListTitle');
  const q = (((calStickyEl('calStickySearch') && calStickyEl('calStickySearch').value) || '').trim().toLowerCase());
  const hidden = new Set(calStickyLoadStore().hidden);
  const inactive = calStickyCatalog.filter((n) => hidden.has(n.identity) && calStickyMatchQuery(n, q));
  const pages = calStickyPages.filter((n) => calStickyMatchQuery(n, q));
  if (titleEl) {
    const base = '翻頁清單（' + calStickyPages.length + ' 項；點名稱顯示，點開 / 關切換）';
    titleEl.textContent = q ? (base + ' · 符合 ' + (pages.length + inactive.length) + ' 項') : base;
  }
  const frag = document.createDocumentFragment();
  const appendRow = (note, no) => {
    const row = document.createElement('div');
    row.className = 'cal-sticky-list-item';
    const noEl = document.createElement('span');
    noEl.className = 'cal-sticky-list-no';
    noEl.textContent = String(no) + '.';
    noEl.setAttribute('aria-hidden', 'true');
    const nameEl = document.createElement('button');
    nameEl.type = 'button';
    nameEl.className = 'cal-sticky-list-name';
    const label = calStickyNoteLabel(note);
    // 📄 聯運檔的便利貼在清單裡也打個記號，否則翻頁時分不清哪張不可編輯
    const shown = note.src ? '📄 ' + label : label;
    nameEl.textContent = shown;
    nameEl.title = shown + '（點擊顯示這張便利貼）';
    nameEl.addEventListener('click', () => {
      const idx = calStickyPages.findIndex((n) => n.identity === note.identity);
      if (idx >= 0) {
        if (!calStickyGuardDirtyForNav()) return;
        calStickyRenderPage(idx, { toast: false });
        calStickyCloseSheet();
      }
    });
    const stateEl = document.createElement('button');
    stateEl.type = 'button';
    const isOpen = !hidden.has(note.identity);
    stateEl.className = 'cal-sticky-list-state' + (isOpen ? ' open' : '');
    stateEl.textContent = isOpen ? '開' : '關';
    stateEl.title = isOpen ? '關閉這張便利貼（不計入翻頁；狀態會記住）' : '開啟這張便利貼（加入翻頁）';
    stateEl.setAttribute('aria-label', stateEl.title);
    stateEl.addEventListener('click', () => calStickyToggleHidden(note.identity));
    row.append(noEl, nameEl, stateEl);
    frag.appendChild(row);
  };
  pages.forEach((note, i) => appendRow(note, i + 1));
  if (inactive.length) {
    const title = document.createElement('div');
    title.className = 'cal-sticky-list-inactive-title';
    title.textContent = '未開啟（不計入翻頁）';
    frag.appendChild(title);
    // 未開啟項獨立編號（從 1 開始），與桌面便利貼清單同口徑
    inactive.forEach((note, i) => appendRow(note, i + 1));
  }
  if (!calStickyCatalog.length) {
    const empty = document.createElement('div');
    empty.className = 'cal-sticky-list-title';
    empty.textContent = '目前沒有便利貼（在行程表單設定「便利貼張數」）。';
    frag.appendChild(empty);
  } else if (!pages.length && !inactive.length) {
    const empty = document.createElement('div');
    empty.className = 'cal-sticky-list-title';
    empty.textContent = '沒有符合「' + q + '」的便利貼。';
    frag.appendChild(empty);
  }
  listEl.replaceChildren(frag);
}
function calStickyToggleHidden(identity) {
  if (!identity) return;
  const store = calStickyLoadStore();
  // 🆕 VIEW 貼的「開／關」只活在本次會話：它是投影，記進 localStorage 下次內容可能已經不同了
  const isView = calStickyIsViewId(identity);
  const at = isView ? -1 : store.hidden.indexOf(identity);
  const wasHidden = isView ? calStickyViewHidden : (at >= 0);
  if (isView) calStickyViewHidden = !wasHidden;
  else {
    if (wasHidden) store.hidden.splice(at, 1);
    else store.hidden.push(identity);
    calStickySaveStore();
    if (typeof updateStatus === 'function') updateStatus();   // 關閉清單也算設定變更
  }
  calStickyRebuild();
  if (wasHidden) {
    // 剛開啟：直接跳到它，讓使用者立刻看到
    const idx = calStickyPages.findIndex((n) => n.identity === identity);
    calStickyRenderPage(idx >= 0 ? idx : 0, { toast: true });
    return;
  }
  // 剛關閉：若關的是當前頁，留在同一頁次（順勢顯示下一張）；否則留在原張
  const stillVisible = calStickyPages.some((n) => n.identity === calStickyCurrentId);
  const idx = stillVisible
    ? calStickyPages.findIndex((n) => n.identity === calStickyCurrentId)
    : Math.min(calStickyIndex, calStickyPages.length - 1);
  calStickyRenderPage(idx, { toast: false });
}

// ===== 清單 / 設定 bottom sheet =====
function calStickySheetOpen() {
  const sheet = calStickyEl('calStickySheet');
  return !!sheet && sheet.style.display !== 'none';
}
function calStickyCloseSheet() {
  const sheet = calStickyEl('calStickySheet');
  if (sheet) sheet.style.display = 'none';
  const btn = calStickyEl('calStickyMenuBtn');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}
function calStickyOpenSheet() {
  if (!calStickyIsOpen) return;
  const s = calStickyEl('calStickySearch');
  if (s) s.value = '';
  // 開清單＝清空搜尋，定位隨之強制關閉（內容消失→關；下次輸入再預設開）
  calStickyLocateOn = false;
  calStickyLastQueryEmpty = true;
  calStickySyncLocate();
  calStickyRenderSheetList();
  const prefs = calStickyCurrentId ? calStickyNotePrefs(calStickyCurrentId) : calStickyNotePrefs('');
  calStickySyncControls(prefs);
  calStickyRenderSwatches(prefs);
  const sheet = calStickyEl('calStickySheet');
  if (sheet) sheet.style.display = 'flex';
  const btn = calStickyEl('calStickyMenuBtn');
  if (btn) btn.setAttribute('aria-expanded', 'true');
}

function calStickySyncControls(prefs) {
  const has = !!calStickyCurrentId;
  const p = prefs || calStickyNotePrefs('');
  const undo = calStickyEl('calStickyUndone');
  if (undo) {
    undo.textContent = '只顯示未完成 checkbox：' + (p.undoneChecksOnly ? '開' : '關');
    undo.classList.toggle('active', !!p.undoneChecksOnly);
    undo.setAttribute('aria-pressed', String(!!p.undoneChecksOnly));
    undo.disabled = !has;
  }
  const op = calStickyEl('calStickyOpacity');
  if (op) {
    op.value = String(p.opacity);
    op.disabled = !has;
  }
  const opVal = calStickyEl('calStickyOpacityVal');
  if (opVal) opVal.textContent = p.opacity + '%';
  const zoomInd = calStickyEl('calStickyZoomInd');
  if (zoomInd) zoomInd.textContent = Math.round((p.fontScale || 1) * 100) + '%';
  const zoomOut = calStickyEl('calStickyZoomOut');
  const zoomIn = calStickyEl('calStickyZoomIn');
  if (zoomOut) zoomOut.disabled = !has;
  if (zoomIn) zoomIn.disabled = !has;
  const weights = calStickyEl('calStickyWeights');
  if (weights) {
    weights.querySelectorAll('button[data-w]').forEach((b) => {
      b.classList.toggle('active', (parseInt(b.getAttribute('data-w'), 10) || 400) === (p.fontWeight || 400));
      b.disabled = !has;
    });
  }
  // 🆕 外框流星：開關＋細項同步；關閉時停用全部細項
  const m = p.meteor || { on: false, speed: 12, size: 12, shape: 'comet', color: '#ffae00', follow: false, flame: 160 };
  const mToggle = calStickyEl('calStickyMeteorToggle');
  if (mToggle) {
    mToggle.textContent = '外框流星：' + (m.on ? '開' : '關');
    mToggle.classList.toggle('active', !!m.on);
    mToggle.setAttribute('aria-pressed', String(!!m.on));
    mToggle.disabled = !has;
  }
  const mVal = calStickyEl('calStickyMeteorVal');
  if (mVal) mVal.textContent = m.on ? '開' : '關';
  const mSpeed = calStickyEl('calStickyMeteorSpeed');
  if (mSpeed) { mSpeed.value = String(m.speed); mSpeed.disabled = !has || !m.on; }
  const mSpeedVal = calStickyEl('calStickyMeteorSpeedVal');
  if (mSpeedVal) mSpeedVal.textContent = '每圈 ' + m.speed + ' 秒';
  const mSize = calStickyEl('calStickyMeteorSize');
  if (mSize) { mSize.value = String(m.size); mSize.disabled = !has || !m.on; }
  const mSizeVal = calStickyEl('calStickyMeteorSizeVal');
  if (mSizeVal) mSizeVal.textContent = m.size + '°';
  const mShape = calStickyEl('calStickyMeteorShape');
  if (mShape) {
    mShape.querySelectorAll('button[data-shape]').forEach((b) => {
      b.classList.toggle('active', (b.getAttribute('data-shape') || 'comet') === (m.shape || 'comet'));
      b.disabled = !has || !m.on;
    });
  }
  const mColor = calStickyEl('calStickyMeteorColor');
  if (mColor) { mColor.value = calStickyIsHex(m.color) ? m.color : '#ffae00'; mColor.disabled = !has || !m.on || !!m.follow; }
  const mFollow = calStickyEl('calStickyMeteorFollow');
  if (mFollow) { mFollow.checked = !!m.follow; mFollow.disabled = !has || !m.on; }
  const mRainbow = calStickyEl('calStickyMeteorRainbow');
  if (mRainbow) { mRainbow.checked = !!m.rainbow; mRainbow.disabled = !has || !m.on; }
  const mFlame = calStickyEl('calStickyMeteorFlame');
  if (mFlame) { mFlame.value = String(m.flame); mFlame.disabled = !has || !m.on; }
  const mFlameVal = calStickyEl('calStickyMeteorFlameVal');
  if (mFlameVal) mFlameVal.textContent = m.flame + 'px';
}

function calStickyHasColor(palette, color) {
  const c = String(color || '').toLowerCase();
  return palette.some((x) => x.toLowerCase() === c);
}
function calStickyFillSwatches(container, palette, current, onPick) {
  if (!container) return;
  container.replaceChildren();
  palette.forEach((hex) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cal-sticky-sw' + (hex.toLowerCase() === String(current || '').toLowerCase() ? ' active' : '');
    btn.style.background = hex;
    btn.title = hex;
    btn.setAttribute('aria-label', '顏色 ' + hex);
    btn.addEventListener('click', () => onPick(hex));
    container.appendChild(btn);
  });
  // 自選色：彩虹圓點內嵌透明 color input（與桌面便利貼同做法）
  const custom = document.createElement('span');
  custom.className = 'cal-sticky-sw cal-sticky-sw-custom';
  custom.title = '自訂顏色';
  if (!calStickyHasColor(palette, current)) custom.classList.add('active');
  const input = document.createElement('input');
  input.type = 'color';
  input.value = calStickyIsHex(current) ? current : palette[0];
  input.setAttribute('aria-label', '自訂顏色');
  input.addEventListener('input', () => onPick(input.value));
  custom.appendChild(input);
  container.appendChild(custom);
}
function calStickyRenderSwatches(prefs) {
  const p = prefs || calStickyNotePrefs('');
  calStickyFillSwatches(calStickyEl('calStickyBgSwatches'), CAL_STICKY_BG_PALETTE, p.color, (hex) => calStickyUpdatePrefs({ color: hex }));
  calStickyFillSwatches(calStickyEl('calStickyFgSwatches'), CAL_STICKY_FG_PALETTE, p.fontColor, (hex) => calStickyUpdatePrefs({ fontColor: hex }));
}

function calStickyUpdatePrefs(patch) {
  if (!calStickyCurrentId || !patch) return;
  const next = Object.assign(calStickyNotePrefs(calStickyCurrentId), patch);
  calStickyWritePrefs(calStickyCurrentId, next);
  const note = calStickyPages[calStickyIndex];
  if (note && note.identity === calStickyCurrentId) calStickyApplyStyle(next);
  calStickySyncControls(next);
  if ('undoneChecksOnly' in patch) {
    calStickySyncMetaActions(next);
    // 折疊與「只看未完成 checkbox」聯動：勾選才折疊，取消勾選立即還原全文
    if (calStickyEditMode) {
      if (next.undoneChecksOnly) calStickyApplyDoneFold();
      else calStickyExpandDoneFold();
    }
  }
  if ('color' in patch || 'fontColor' in patch) calStickyRenderSwatches(next);
}
function calStickyToggleUndone() {
  if (!calStickyCurrentId) return;
  const p = calStickyNotePrefs(calStickyCurrentId);
  calStickyUpdatePrefs({ undoneChecksOnly: !p.undoneChecksOnly });
}
function calStickyZoom(delta) {
  if (!calStickyCurrentId) return;
  const p = calStickyNotePrefs(calStickyCurrentId);
  const next = Math.max(0.5, Math.min(2.5, +((p.fontScale || 1) + delta).toFixed(2)));
  calStickyUpdatePrefs({ fontScale: next });
}

// 🆕 外框流星：把變更合併進 meteor 子物件再整筆寫回（calStickyUpdatePrefs 的 patch 會整顆替換 meteor）
function calStickySetMeteor(patch) {
  if (!calStickyCurrentId || !patch) return;
  const cur = calStickyNotePrefs(calStickyCurrentId).meteor || {};
  const next = Object.assign({}, cur, patch);
  calStickyUpdatePrefs({ meteor: next });
}
function calStickyToggleMeteor() {
  if (!calStickyCurrentId) return;
  const p = calStickyNotePrefs(calStickyCurrentId);
  calStickySetMeteor({ on: !p.meteor.on });
}
// 🆕 捲動位置記憶（統一行為，無設定項）：每張便利貼記住「上次離開前」的位置，下次開／翻回來即還原。
//    直接寫 store.notes[id].scrollPos（不經 calStickyUpdatePrefs，避免每次捲動都重算角標／重套樣式）；
//    刻意不進 StickySettings.pickPrefs → 不進可攜 JSON、不會亮「保存」角標。
let calStickyScrollTimer = null;
function calStickyGetScrollPos(identity) {
  if (!identity) return 0;
  const store = calStickyLoadStore();
  const raw = (store.notes && store.notes[identity]) || {};
  const v = raw.scrollPos;
  return (typeof v === 'number' && isFinite(v)) ? Math.max(0, v) : 0;
}
function calStickyWriteScrollPos(identity, pos) {
  // VIEW 貼是投影：不該在 localStorage 留下任何東西（與 calStickyWritePrefs 同一條鐵律）
  if (!identity || calStickyIsViewId(identity)) return;
  const store = calStickyLoadStore();
  const cur = (store.notes && store.notes[identity]) || {};
  if (cur.scrollPos === pos) return;   // 沒變就不寫（省掉 localStorage 寫入）
  store.notes[identity] = Object.assign({}, cur, { scrollPos: pos });
  calStickySaveStore();
}
function calStickyReadBodyScroll() {
  const body = calStickyEl('calStickyBody');
  return body ? Math.max(0, Math.round(body.scrollTop)) : 0;
}
function calStickyScheduleScrollSave() {   // 捲動中節流（400ms）
  if (calStickyScrollTimer) clearTimeout(calStickyScrollTimer);
  calStickyScrollTimer = setTimeout(() => {
    calStickyScrollTimer = null;
    calStickyWriteScrollPos(calStickyCurrentId, calStickyReadBodyScroll());
  }, 400);
}
function calStickyFlushScrollSave() {   // 換張／關窗前立刻寫回（此刻 calStickyCurrentId 仍是離開的那一張）
  if (calStickyScrollTimer) { clearTimeout(calStickyScrollTimer); calStickyScrollTimer = null; }
  calStickyWriteScrollPos(calStickyCurrentId, calStickyReadBodyScroll());
}

// ===== 開啟 / 關閉 / 外部資料變更 =====
// ev（可選）＝從清單行的便利貼徽標進來：開在該行程的第一張，而不是上次停留的那張
function calStickyOpen(ev) {
  if (typeof isCalendarMd !== 'function' || !isCalendarMd()) {
    // 🛡️ 嚴格校验路線（2026-10-24）：不再只吐錯誤 toast——直接帶 intent='calendar' 跳檔案選單，
    //   該輪 handleFileSelect 只收 calendar*.md（選錯拒絕＋說明），選成功自動開便利貼。
    //   iOS 原生選單無法按檔名前綴過濾，把關只能做在選擇之後。
    if (typeof openFilePicker === 'function') {
      if (typeof showToast === 'function') showToast('便利貼只適用 calendar*.md：請在選單挑選檔案', 'info');
      openFilePicker('calendar');
    } else if (typeof showToast === 'function') {
      showToast('便利貼僅適用於 calendar 檔（檔名 calendar*.md）', 'error');
    }
    return;
  }
  const overlay = calStickyEl('calStickyOverlay');
  if (!overlay) return;
  calStickyResetStore();
  calStickyIsOpen = true;
  calStickyPendingRename = null;
  overlay.style.display = 'flex';
  calStickyCloseSheet();
  calStickyRebuild();
  if (typeof calReturnSync === 'function') calReturnSync();   // 🆕 返回工具组切到便利贴作用域
  // 指定行程：以「標題|日期|0」認領它的第一張（身分口徑同 calStickyIdentityOf）
  let idx = -1;
  if (ev) idx = calStickyPages.findIndex((n) => n.identity === calStickyIdentityOf(ev, 0));
  // 認不到又有其他便利貼 → 說明是被關掉了（☰ 清單可重新開啟），再退回上次頁次
  if (ev && idx < 0 && calStickyPages.length) {
    calStickyShowToast('此行程的便利貼目前關閉中，可在 ☰ 清單重新開啟');
  }
  // 沒指定 / 認不到：還原上次顯示的那張（以「標題|日期|序號」認領），再退上次頁次
  if (idx < 0) {
    const store = calStickyLoadStore();
    const lastId = store.lastId;
    idx = lastId ? calStickyPages.findIndex((n) => n.identity === lastId) : -1;
    if (idx < 0 && calStickyPages.length) idx = Math.min(store.lastIdx, calStickyPages.length - 1);
    if (idx < 0) idx = 0;
  }
  // 🆕 啟動通知：勾了「通知訊息」的 VIEW 貼先在便利貼窗閃爍顯示，結束才進正常顯示。
  //    非同步跑（不改 calStickyOpen 的同步簽章）；第一張會在函式內同步渲染，畫面不會先閃一下空白。
  if (calStickyNotifyQueue().length) {
    calStickyRunNotifyPhase(idx).catch(() => {});
  } else {
    calStickyRenderPage(idx, { toast: false });
  }
}
// ===== 🆕 启动通知：勾了「通知讯息」的 VIEW 贴，便利贴启动时先外框闪烁显示 =====
//   行为：依序显示每一张（闪烁），每张停留 notifySeconds 秒，或按「✕ 关闭」提前换下一张；
//   全部结束后才渲染原本要显示的那一张（startIndex）→ 之后正常显示行为完全不变。
//   ⚠️ 通知贴本身就是便利贴清单里的一张（不新增、不移除），这里只是「启动时先翻到它」。
let calStickyNotifyActive = false;
let calStickyNotifyRendering = false;   // 通知阶段自己触发的 renderPage（用来分辨「使用者手动翻页」）
let calStickyNotifyTimer = null;
let calStickyNotifyResolve = null;
const CAL_STICKY_NOTIFY_FALLBACK = 15;
function calStickyNotifySecondsOf(note) {
  const v = note && note.notifySeconds;
  if (typeof v === 'number' && isFinite(v)) return Math.min(600, Math.max(1, Math.round(v)));
  return CAL_STICKY_NOTIFY_FALLBACK;
}
function calStickyNotifyQueue() {
  const out = [];
  (calStickyPages || []).forEach((n, i) => {
    if (!n || !n.notify || !n.isView) return;   // 只认 VIEW 贴且勾了通知的
    out.push({ index: i, seconds: calStickyNotifySecondsOf(n) });
  });
  return out;
}
function calStickyNotifySetChrome(on) {
  const noteEl = calStickyEl('calStickyNote');
  if (noteEl) noteEl.classList.toggle('notify-flash', !!on);
  const badge = calStickyEl('calStickyNotifyBadge');
  if (badge) badge.classList.toggle('show', !!on);
  const btn = calStickyEl('calStickyNotifyClose');
  if (btn) btn.classList.toggle('show', !!on);
}
function calStickyNotifyCancel() {   // 结束／放弃通知阶段
  if (calStickyNotifyTimer) { clearInterval(calStickyNotifyTimer); calStickyNotifyTimer = null; }
  if (calStickyNotifyResolve) { const r = calStickyNotifyResolve; calStickyNotifyResolve = null; r(); }
  calStickyNotifyActive = false;
  calStickyNotifySetChrome(false);
}
function calStickyNotifyCloseCurrent() {   // ✕：结束当前这一张 → 回圈进下一张
  if (!calStickyNotifyActive) return;
  if (calStickyNotifyResolve) {
    const r = calStickyNotifyResolve; calStickyNotifyResolve = null;
    if (calStickyNotifyTimer) { clearInterval(calStickyNotifyTimer); calStickyNotifyTimer = null; }
    r();
  }
}
function calStickyNotifyWait(seconds) {
  return new Promise((resolve) => {
    let left = Math.max(1, seconds);
    const el = calStickyEl('calStickyNotifyCount');
    const tick = () => { if (el) el.textContent = left + 's'; };
    const finish = () => {
      if (calStickyNotifyTimer) { clearInterval(calStickyNotifyTimer); calStickyNotifyTimer = null; }
      calStickyNotifyResolve = null;
      resolve();
    };
    tick();
    calStickyNotifyResolve = finish;
    calStickyNotifyTimer = setInterval(() => { left -= 1; tick(); if (left <= 0) finish(); }, 1000);
  });
}
async function calStickyRunNotifyPhase(startIndex) {
  const queue = calStickyNotifyQueue();
  if (!queue.length) return false;
  calStickyNotifyActive = true;
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    calStickyNotifyRendering = true;
    try { calStickyRenderPage(item.index, { toast: false }); } finally { calStickyNotifyRendering = false; }
    if (!calStickyNotifyActive) return true;   // 期间被取消（例如使用者手动翻页）
    calStickyNotifySetChrome(true);
    await calStickyNotifyWait(item.seconds);
    if (!calStickyNotifyActive) return true;
  }
  calStickyNotifyCancel();
  calStickyNotifyRendering = true;
  try { calStickyRenderPage(startIndex, { toast: false }); } finally { calStickyNotifyRendering = false; }
  return true;
}
function calStickyClose(skipDirtyGuard) {
  if (!calStickyEditMode) calStickyFlushScrollSave();   // 🆕 關掉便利貼前記下最後位置（編輯中不記，避免讀到 textarea）
  console.log('[calStickyClose] called skip=' + skipDirtyGuard + ' editMode=' + calStickyEditMode + ' editDirty=' + calStickyEditDirty + ' formOpen=' + (document.getElementById('ev-form-overlay')?.style.display === 'flex') + ' formDirty=' + (typeof calIsEventFormDirty === 'function' ? calIsEventFormDirty() : 'NA'));
  // 🚨 行程表單開著且有未保存改動 → 先處理行程表單（避免便利貼關了、行程表單被遺漏）
  const formOpen = document.getElementById('ev-form-overlay')?.style.display === 'flex';
  if (!skipDirtyGuard && formOpen && typeof calIsEventFormDirty === 'function' && calIsEventFormDirty()) {
    const ok = window.confirm('🚨 行程編輯表單有未保存的改動\n\n請先處理行程表單，再關閉便利貼');
    if (ok) {
      // 不幫用戶自動關行程表單——讓用戶自己處理（保存 / 關閉 / 取消）
      return;
    }
  }
  // 便利貼 textarea 編輯中有未保存改動
  if (!skipDirtyGuard && calStickyEditMode && calStickyEditDirty) {
    const ok = window.confirm('🚨 便利貼內容有未保存的改動\n\n【確定】＝先保存再關閉便利貼\n【取消】＝留在編輯模式（不丟失改動）');
    if (ok) { if (!calStickySaveEdit()) return; }
    else return;
  }
  calStickyIsOpen = false;
  calStickyPendingRename = null;
  calStickyEditMode = false;
  calStickyResetDoneFold();
  calStickyEditDirty = false;
  const noteEl = calStickyEl('calStickyNote');
  if (noteEl) noteEl.classList.remove('editing');
  const ea = calStickyEl('calStickyEditArea');
  if (ea) ea.style.boxShadow = '';
  calStickySyncEditBtn();
  const overlay = calStickyEl('calStickyOverlay');
  if (overlay) overlay.style.display = 'none';
  if (typeof calReturnSync === 'function') calReturnSync();   // 🆕 返回工具组切回主窗作用域
  calStickyCloseAddCheckMenu();
  calStickyCloseSheet();
}

// ✎ 編輯：開既有的行程表單（彈層 z-index 高於便利貼，存檔後由 applyEventsToEditor 觸發刷新）
function calStickyEditCurrent() {
  if (!calStickyCurrentUid || typeof openEventForm !== 'function') return;
  if (calStickyCurrentIsView()) return;   // 🆕 VIEW 貼沒有對應行程，日程編輯表單無處可開
  calStickyCloseSheet();
  calStickyPendingRename = { uid: calStickyCurrentUid, identity: calStickyCurrentId };
  openEventForm(calStickyCurrentUid);
}

// ===== 🆕 編輯模式：textarea 直接改事件原始 Markdown（notes），對齊桌面便利貼 setEditMode / saveNoteEdit =====
//  · 手動保存制：輸入只標「未保存」（紅色內圈描邊），按「保存」才寫回；離開編輯／翻頁／關閉時有改動先確認。
//  · 寫回與 checkbox 勾選同一條路徑：主檔 → calCommitEventNotes 序列化回編輯緩衝；
//    include(ro) → 只改來源檔那一個 ## EVENT 區塊的 Remark（絕不整份重畫）。
let calStickyEditMode = false;
let calStickyEditDirty = false;
let calStickyEditSavePending = false;
let calStickyEditDirtyTimer = null;
let calStickyDotLines = new Set();   // ★ 2026-12-06：渲染态编辑小圆点所在原文行号（1-based）

function calStickyCurrentEvent() {
  return ((typeof state !== 'undefined' && Array.isArray(state.calEvents)) ? state.calEvents : [])
    .find((e) => e.uid === calStickyCurrentUid) || null;
}
// 未保存提示：編輯框內圈描邊（紅＝未保存；綠＝剛保存，1.6 秒淡出），與桌面 markEditDirty 同口徑
function calStickyMarkEditDirty(on) {
  const ea = calStickyEl('calStickyEditArea');
  if (!ea) return;
  if (calStickyEditDirtyTimer) { clearTimeout(calStickyEditDirtyTimer); calStickyEditDirtyTimer = null; }
  if (on) {
    ea.title = '有未保存的改動 —— 按「保存」寫回';
    ea.style.boxShadow = 'inset 0 0 0 1px rgba(220,38,38,.55)';
  } else {
    ea.title = '';
    ea.style.boxShadow = 'inset 0 0 0 1px rgba(34,197,94,.5)';
    calStickyEditDirtyTimer = setTimeout(() => {
      if (ea) ea.style.boxShadow = '';
      calStickyEditDirtyTimer = null;
    }, 1600);
  }
}
function calStickySaveEdit() {
  const ea = calStickyEl('calStickyEditArea');
  if (!ea || calStickyEditSavePending) return false;
  const ev = calStickyCurrentEvent();
  if (!ev) { showToast('找不到該便利貼的來源行程', 'error'); return false; }
  if (typeof calNotesRoLocked === 'function' && calNotesRoLocked(ev, true)) return false;
  calStickyEditSavePending = true;
  const prevNotes = ev.notes;
  ev.notes = calStickyDoneFoldCurrentText();   // 折疊中：把隱藏行按原錨點合併回全文再落盤
  const ok = (typeof calCommitEventNotes === 'function') ? calCommitEventNotes(ev) : false;
  calStickyEditSavePending = false;
  if (!ok) {
    ev.notes = prevNotes;   // 寫回被拒（區塊位置/標題已變）：還原記憶體值，避免與檔案脫節
    return false;
  }
  calStickyRefreshDoneFoldAfterSave();
  calStickyEditDirty = false;
  calStickyMarkEditDirty(false);
  // ro 路徑 calCommitEventNotes 已自刷；主檔路徑補刷一次，讓進度徽章/來源●同趟更新
  if (!ev.ro && typeof calStickyRefreshIfOpen === 'function') calStickyRefreshIfOpen();
  return true;
}
// 🆕 便利貼 ☰ 選單裡的「💾 保存」：把便利貼的未保存編輯＋設定一併落盤到 calendar（iCloud / 磁碟），
//    不用退出便利貼回到主程式左上角點保存。對齊 handleSave('all')（主檔＋聯運檔＋便利貼設定 JSON）。
function calStickySaveToDisk() {
  // 先把便利貼未保存的編輯寫回緩衝（否則 handleSave 讀 elements.editor 會存到舊內容）
  if (calStickyEditMode && calStickyEditDirty && typeof calStickySaveEdit === 'function') calStickySaveEdit();
  // 沒有可落盤的改動就不彈分享面板（對齊頂欄保存鍵的 disabled 邏輯）
  const incDirty = (typeof calPendingIncludes === 'function') ? calPendingIncludes().length : 0;
  const stickyDirty = (typeof calStickySettingsDirty === 'function') ? calStickySettingsDirty() : false;
  if (!state.isDirty && !incDirty && !stickyDirty) {
    showToast('沒有未保存的修改', 'info');
    return;
  }
  if (typeof calStickyCloseSheet === 'function') calStickyCloseSheet();
  if (typeof handleSave === 'function') handleSave('all');
}
function calStickySyncEditBtn() {
  const modeBtn = calStickyEl('calStickyModeBtn');
  const saveBtn = calStickyEl('calStickySaveBtn');
  const exitBtn = calStickyEl('calStickyExitEditBtn');
  const menuBtn = calStickyEl('calStickyEditMenuBtn');
  const editMenu = calStickyEl('calStickyEditMenu');
  const editBtn = calStickyEl('calStickyEditBtn');
  const closeBtn = calStickyEl('calStickyCloseBtn');
  if (modeBtn) {
    if (calStickyEditMode) {
      // 編輯模式：mode 按鈕變成「保存並返回」
      // click handler 在 calStickyInit 裡根據 calStickyEditMode 分流：
      // calStickyEditMode=true → calStickySaveEdit() 成功後 calStickySetEditMode(false)
      modeBtn.textContent = '保存並返回';
      modeBtn.title = '保存改動並返回渲染模式';
    } else {
      modeBtn.textContent = '✎';
      modeBtn.title = '切換到編輯模式（直接改原始 Markdown）';
    }
    modeBtn.setAttribute('aria-label', modeBtn.title);
    modeBtn.classList.toggle('active', calStickyEditMode);
  }
  if (saveBtn) saveBtn.style.display = calStickyEditMode ? '' : 'none';
  if (exitBtn) exitBtn.style.display = calStickyEditMode ? '' : 'none';
  if (menuBtn) menuBtn.style.display = calStickyEditMode ? '' : 'none';
  if (!calStickyEditMode && editMenu) editMenu.style.display = 'none';
  // 🚨 模式鎖：進入 textarea 編輯模式 → 隱藏頂部的「✎ 編輯行程」和「✕ 關閉便利貼」
  if (editBtn) editBtn.style.display = calStickyEditMode ? 'none' : '';
  if (closeBtn) closeBtn.style.display = calStickyEditMode ? 'none' : '';
  // ★ v330：编辑态不显示右下角 combo（只在渲染页需要），并让窄屏底栏收回为 combo 预留的右内边距，
  //   腾出的位置给「保存 / 退出编辑」。body class 由 CSS 隐藏 dock（inline display 不冲突）。
  try {
    document.body.classList.toggle('cal-sticky-editing', !!calStickyEditMode && !!calStickyIsOpen);
    if (calStickyIsOpen && typeof calReturnSync === 'function') calReturnSync();
  } catch (_) {}
}
// ★ v344：手机版同桌面——进入编辑时把编辑框滚到渲染视图当前可见位置对应的原文行。
function calStickyRenderedTopLine() {
  const body = calStickyEl('calStickyBody');
  if (!body || !body.offsetHeight) return -1;
  const br = body.getBoundingClientRect();
  const dots = Array.prototype.slice.call(body.querySelectorAll('.ev-md-edit[data-line], .ev-cb[data-line], .md-unit-edit[data-start]'));
  for (const d of dots) {
    const cs = window.getComputedStyle(d);
    // ★ v350：同上，不过滤 opacity:0 的 hover 圆点。
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = d.getBoundingClientRect();
    if (r.bottom < br.top + 4) continue;
    if (r.top > br.bottom) break;
    if (d.hasAttribute('data-line')) return +d.getAttribute('data-line');
    if (d.hasAttribute('data-start')) return +d.getAttribute('data-start');
  }
  return -1;
}
// ★ v347：同桌面——用渲染视图最上方可见内容的文字去原文精确找行；比例只兜底。
function calStickyRenderedTopTextLine() {
  const body = calStickyEl('calStickyBody');
  if (!body || !body.offsetHeight) return -1;
  const ev = calStickyCurrentEvent();
  const lines = String((ev && ev.notes) || '').split('\n');
  const cands = Array.prototype.slice.call(body.querySelectorAll(
    '.ev-md-check, p, li, h1, h2, h3, h4, h5, h6, tr, blockquote, pre, .md-unit'));
  const br = body.getBoundingClientRect();
  let el = null;
  for (const c of cands) {
    if (c.closest && c.closest('.gp-include-box')) continue;
    const r = c.getBoundingClientRect();
    if (r.bottom <= br.top + 4) continue;
    if (r.top >= br.bottom) break;
    el = c; break;
  }
  if (!el) return -1;
  const compact = (typeof calLocateCompact === 'function') ? calLocateCompact : (s) => String(s || '').trim();
  const want = compact(el.textContent || '');
  if (want.length < 2) return -1;
  for (let i = 0; i < lines.length; i += 1) {
    const got = compact(lines[i]);
    if (!got) continue;
    if (got === want || (want.length >= 4 && want.indexOf(got) >= 0) ||
        (got.length >= 4 && got.indexOf(want) >= 0)) return i;
  }
  return -1;
}
function calStickyRenderedScrollLine() {
  const body = calStickyEl('calStickyBody');
  if (!body) return -1;
  const ev = calStickyCurrentEvent();
  const lines = String((ev && ev.notes) || '').split('\n');
  // ★ v349：同桌面——第一个可见编辑小圆点的行号优先。
  const anchor = calStickyRenderedTopLine();
  if (anchor >= 0) return anchor;
  const byText = calStickyRenderedTopTextLine();
  if (byText >= 0) return byText;
  const max = Math.max(0, body.scrollHeight - body.clientHeight);
  return max > 2 ? Math.round((body.scrollTop / max) * Math.max(0, lines.length - 1)) : 0;
}
// ★ v351：手机版按行号跳转核心（与桌面 gotoEditLine 同口径），自动定位与菜单共用。
function calGotoEditLine(line0) {
  const ea = calStickyEl('calStickyEditArea');
  if (!ea || !Number.isFinite(+line0) || +line0 < 0) return false;
  const line = Math.min(+line0, String(ea.value || '').split('\n').length - 1);
  const value = String(ea.value || '');
  let i = 0, ln = 0;
  while (i < value.length && ln < line) { if (value[i] === '\n') ln += 1; i += 1; }
  try { ea.setSelectionRange(i, i); } catch (_) {}
  // ★ v354：用行号条镜像的真实逐行位置（含自动折行），⛔不再用 行号×行高 估算。
  if (typeof calStickyEditGutter !== 'undefined' && calStickyEditGutter) calStickyEditGutter.refresh();
  const realTop = (typeof calStickyEditGutter !== 'undefined' && calStickyEditGutter.lineTop)
    ? calStickyEditGutter.lineTop(line) : -1;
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
  ea.scrollTop = Math.max(0, targetTop - ea.clientHeight * 0.25);
  return true;
}
function calStickyScrollEditAreaToLine(line0) { return calGotoEditLine(line0); }
function calStickySetEditMode(edit) {
  const note = calStickyEl('calStickyNote');
  const ea = calStickyEl('calStickyEditArea');
  if (!note || !ea) return;
  // 🆕 VIEW 貼（🔔 提醒）是投影、沒有可寫回的原文 → 編輯模式一律不進（✎ 按鈕已由 CSS 收起，這裡擋其他入口）
  if (edit && calStickyCurrentIsView()) return;
  // v334：⛔不再依赖 window.confirm（手机上确认框在某些 WebView 里被吞掉 → 退出/翻页「按了没反应」）。
  //   未保存改动一律「先保存再退出」：保存是非破坏性动作，不会有数据丢失风险；失败则留在编辑并提示。
  if (!edit && calStickyEditMode && calStickyEditDirty) {
    if (!calStickySaveEdit()) {
      showToast('保存失敗，留在編輯模式', 'error');
      return;
    }
  }
  // ★ v344：先记渲染视图当前可见行（body 仍可见），再进编辑。
  const enterTopLine = edit && !calStickyEditMode ? calStickyRenderedScrollLine() : -1;
  // ★ 2026-12-06：同一时机快照编辑小圆点行号。LITE 只读贴用 CSS 隐藏圆点，故 includeHidden=true。
  if (edit && !calStickyEditMode) {
    calStickyDotLines = calCollectGutterDotLines(calStickyEl('calStickyBody'), true);
  }
  calStickyEditMode = !!edit;
  if (calStickyEditMode) {
    const ev = calStickyCurrentEvent();
    ea.value = ev ? (ev.notes || '') : '';
    calStickyEditDirty = false;
    ea.style.boxShadow = '';
    note.classList.add('editing');
    calStickyApplyStyle(calStickyNotePrefs(calStickyCurrentId));   // 字級/字色/字重同步到編輯框
    calStickyEditGutter.start();
    calStickyApplyDoneFold();
    // ★ v346：⛔必须在 .editing 生效且折叠初始化完成后再设 scrollTop；隐藏元素上的赋值会被丢弃。
    if (enterTopLine >= 0) calStickyScrollEditAreaToLine(enterTopLine); else ea.scrollTop = 0;
    // ★ v335：进入编辑的所有初始化（行号条 / 完成项折叠）完成后再清一次脏标记。
    //   用户实测「第一次进入编辑，没改任何字却必须先按保存才能退出」＝初始化过程把 dirty 误置了。
    calStickyEditDirty = false;
    calStickyMarkEditDirty(false);
  } else {
    note.classList.remove('editing');
    calStickyEditDirty = false;
    calStickyResetDoneFold();
    ea.style.boxShadow = '';
    // 渲染模式：重拉最新渲染結果（編輯回寫後緩衝已變，這裡確保顯示最新）
    calStickyRenderPage(calStickyIndex, { toast: false, resetScroll: false });
    showToast('已退出編輯模式', 'success');
  }
  calStickySyncEditBtn();
}
// ★ v337：給 HTML inline onclick 用的普通函数。⛔内联处理器读不到脚本里的 let 变量
//   （calStickyEditDirty / calStickyEditMode），所以诊断与退出都必须在脚本内部封装。
function calStickyExitEditClick() {
  // 文档委托 click / inline click / pointerdown 可能都触发；400ms 内只执行一次。
  const now = Date.now();
  if (calStickyExitEditClick._t && now - calStickyExitEditClick._t < 400) return;
  calStickyExitEditClick._t = now;
  showToast('退出鈕觸發 dirty=' + calStickyEditDirty + ' mode=' + calStickyEditMode, 'info');
  calStickySetEditMode(false);
}
// 翻頁 / 清單跳轉前的髒守門（對齊桌面 renderFlipPage）：確定＝保存再導航；取消＝中止。
// 導航成功一律退出編輯模式（每張各自編輯，避免 textarea 內容錯位）。
function calStickyGuardDirtyForNav() {
  if (!calStickyEditMode) return true;
  // v334：与退出编辑同口径——⛔不依赖 window.confirm，未保存直接先保存再翻页；失败才中止。
  if (calStickyEditDirty && !calStickySaveEdit()) return false;
  calStickyEditMode = false;
  calStickyResetDoneFold();
  const note = calStickyEl('calStickyNote');
  if (note) note.classList.remove('editing');
  const ea = calStickyEl('calStickyEditArea');
  if (ea) ea.style.boxShadow = '';
  calStickySyncEditBtn();
  return true;
}
// 行號邊条：與 #editor 共用 app.js 的 createLineGutter（同名算法第三份實例）；
// 顯隱＝便利貼開著 ＋ 編輯模式 ＋ textarea 真實可見（offsetParent），離開後 tick 自停
const calStickyEditGutter = createLineGutter({
  taId: 'calStickyEditArea',
  wrapId: 'calStickyEditWrap',
  gutterId: 'calStickyEditGutter',
  innerId: 'calStickyEditGutterInner',
  chrome: 10,
  visible: function (e) { return calStickyIsOpen && calStickyEditMode && e.ta.offsetParent !== null; },
  // 折疊時行號沿用原文編號（可見行顯示 1,2,5…），並在折疊縫隙上渲染可單獨展開的標記
  count: function () { return calStickyDoneFoldState ? calStickyDoneFoldState.orig.length : 0; },
  label: function (i) { return calStickyDoneFoldLabel(i); },
  decorate: function (info) { calStickyDoneFoldRenderRail(info); },
  dotLines: function () { return calStickyDotLines; },
});

// ===== 🆕 編輯模式：折疊已完成的 checkbox（- [x] / - [X]）=====
// textarea 沒有「隱藏行」能力：編輯框放投影後的可見行，被折疊的原始行留在 state；
// 展開／保存時用行級 LCS 依原錨點插回 —— 折疊期間改／刪任何可見行都不會丟隱藏內容。
// 只折 checkbox 那一行（支援 > 引用前綴）；圍欄程式碼區塊內的 - [x] 是範例，不折。
const CAL_STICKY_DONE_CHECK_RE = /^[ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+\[[xX]\](?=[ \t]|$)/;

function calStickyDoneFoldHiddenIndexes(lines) {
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
    if (CAL_STICKY_DONE_CHECK_RE.test(line)) hidden.push(i);
  }
  return hidden;
}

function calStickyProjectDoneLines(lines, hiddenIdx) {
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

// 行級 LCS：回傳 base 每行在 cur 的行號（-1＝被改／刪）。超大文件退化為「前綴＋後綴」對齊，
// 只在中間改動處失去精確錨點（隱藏行仍按順序插回），避免 O(n*m) 記憶體。
// 行被编辑（非删/插）时 LCS 认不出是同一行，会让相邻隐藏块错位到编辑行前面；
// 用「共同前缀 ≥ 较短行的 60%（且至少 3 字符）」把它们配回锚点。仅用于锚点映射，不改输出内容。
function calStickyDoneLineSimilar(a, b) {
  const x = String(a == null ? '' : a).trim();
  const y = String(b == null ? '' : b).trim();
  if (!x || !y || x === y) return false;
  const min = Math.min(x.length, y.length);
  if (min < 3) return false;
  let i = 0;
  while (i < min && x.charAt(i) === y.charAt(i)) i++;
  return i >= 3 && i >= min * 0.6;
}

function calStickyMatchDoneLines(base, cur) {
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
        if (calStickyDoneLineSimilar(base[ub[k]], cur[uc[k]])) { out[ub[k]] = uc[k]; curMatched.add(uc[k]); }
      }
    }
    prevI = nextI; prevJ = nextJ;
  }
  return out;
}

// 合併投影回全文，同時給出「舊原文行號 → 合併後行號」映射（個別展開時要翻譯到新座標）
function calStickyMergeDoneLinesDetailed(orig, hiddenIdx, baseMap, curView) {
  if (!hiddenIdx || !hiddenIdx.length) return { lines: curView.slice(), origToOut: null };
  const skip = new Set(hiddenIdx);
  const base = baseMap.map(function (i) { return orig[i]; });
  const bn = base.length;
  // 空 textarea 的 '' split 出 ['']：原本就沒有可見行（或可見行被全刪）時視作 0 行，
  // 否則會在插回的隱藏行前面憑空多一條空行。
  const cur = (curView.length === 1 && curView[0] === '' && !(bn === 1 && base[0] === '')) ? [] : curView;
  const match = calStickyMatchDoneLines(base, cur);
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
  // 每個隱藏行的錨點＝它前面有多少可見行（投影座標），再映射回當前檢視座標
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

function calStickyMergeDoneLines(orig, hiddenIdx, baseMap, curView) {
  return calStickyMergeDoneLinesDetailed(orig, hiddenIdx, baseMap, curView).lines;
}

let calStickyDoneFoldState = null; // { orig, hidden, baseMap, expanded }；null＝當前未折疊
let calStickyDoneFoldEpoch = 0;
let calStickyDoneFoldInfoCache = { key: null, info: null };

function calStickyDoneFoldEl() { return calStickyEl('calStickyEditArea'); }
function calStickyDoneFoldCurrentText() {
  const ea = calStickyDoneFoldEl();
  if (!ea) return '';
  if (!calStickyDoneFoldState) return ea.value;
  return calStickyMergeDoneLines(
    calStickyDoneFoldState.orig,
    calStickyDoneFoldState.hidden,
    calStickyDoneFoldState.baseMap,
    ea.value.split('\n')
  ).join('\n');
}
function calStickyDoneFoldBump() {
  calStickyDoneFoldEpoch++;
  calStickyDoneFoldInfoCache.key = null;
}
// 折疊行數（已從畫面收起的）／已完成總數（折疊中＋仍可見的）
function calStickyDoneFoldFoldedCount() {
  return calStickyDoneFoldState ? calStickyDoneFoldState.hidden.length : 0;
}
function calStickyDoneFoldCompletedCount() {
  const ea = calStickyDoneFoldEl();
  if (!ea) return 0;
  return calStickyDoneFoldFoldedCount() + calStickyDoneFoldHiddenIndexes(ea.value.split('\n')).length;
}
function calStickySyncDoneFoldChip() {
  const chip = calStickyEl('calStickyFoldChip');
  if (!chip) return;
  const folded = calStickyDoneFoldFoldedCount();
  const completed = calStickyDoneFoldCompletedCount();
  const prefs = calStickyNotePrefs(calStickyCurrentId);
  if (!calStickyEditMode || !prefs.undoneChecksOnly || !completed) {
    chip.style.display = 'none';
    chip.textContent = '';
    chip.removeAttribute('title');
    chip.setAttribute('aria-pressed', 'false');
    return;
  }
  chip.style.display = 'inline-block';
  chip.textContent = (folded ? '顯示已完成 ' : '隱藏已完成 ') + (folded || completed);
  chip.title = folded
    ? '還有 ' + folded + ' 行已完成折疊中（連同行號）；點擊全部展開，或點邊條上的 ▸ 單獨展開某一塊'
    : '把 ' + completed + ' 行已完成 checkbox 連同行號一起折疊';
  chip.setAttribute('aria-pressed', folded ? 'true' : 'false');
}
function calStickyRefreshDoneFoldChip() { calStickySyncDoneFoldChip(); }
function calStickySetDoneFoldState(lines, hiddenIdx, expandedSet) {
  const ea = calStickyDoneFoldEl();
  const fullText = lines.join('\n');
  const hidden = (hiddenIdx || []).slice().sort(function (a, b) { return a - b; });
  calStickyDoneFoldState = null;
  calStickyDoneFoldBump();
  if (!hidden.length) {
    if (ea && ea.value !== fullText) ea.value = fullText;
    calStickySyncDoneFoldChip();
    calStickyEditGutter.invalidate();
    calStickyEditGutter.start();
    return;
  }
  const proj = calStickyProjectDoneLines(lines, hidden);
  calStickyDoneFoldState = { orig: lines, hidden: hidden, baseMap: proj.map, expanded: expandedSet || new Set() };
  const viewText = proj.view.join('\n');
  if (ea && ea.value !== viewText) ea.value = viewText;
  calStickySyncDoneFoldChip();
  calStickyEditGutter.invalidate();
  calStickyEditGutter.start();
}
function calStickyApplyDoneFold() {
  const ea = calStickyDoneFoldEl();
  if (!ea) return;
  // 未勾選「只顯示未完成 checkbox」＝不折疊（已有折疊則先還原全文）
  if (!calStickyNotePrefs(calStickyCurrentId).undoneChecksOnly) {
    calStickyExpandDoneFold();
    calStickySyncDoneFoldChip();
    return;
  }
  const keepTop = ea.scrollTop;
  const full = calStickyDoneFoldCurrentText().split('\n');
  calStickySetDoneFoldState(full, calStickyDoneFoldHiddenIndexes(full), new Set());
  if (calStickyDoneFoldEl()) calStickyDoneFoldEl().scrollTop = keepTop;
}
function calStickyExpandDoneFold() {
  const ea = calStickyDoneFoldEl();
  if (!ea || !calStickyDoneFoldState) return;
  const keepTop = ea.scrollTop;
  const full = calStickyDoneFoldCurrentText();
  calStickyDoneFoldState = null;
  calStickyDoneFoldBump();
  if (ea.value !== full) ea.value = full;
  ea.scrollTop = keepTop;
  calStickySyncDoneFoldChip();
  calStickyEditGutter.invalidate();
  calStickyEditGutter.start();
}
// 只展開某一塊折疊行（邊條上的 ▸N）；其餘折疊塊保持折疊
function calStickyExpandDoneFoldBlock(targets) {
  const ea = calStickyDoneFoldEl();
  if (!ea || !calStickyDoneFoldState || !targets || !targets.length) return;
  const keepTop = ea.scrollTop;
  const old = calStickyDoneFoldState;
  const merged = calStickyMergeDoneLinesDetailed(old.orig, old.hidden, old.baseMap, ea.value.split('\n'));
  const map = merged.origToOut;
  const tr = function (i) { const v = map ? map[i] : -1; return v == null ? -1 : v; };
  const expanded = new Set();
  old.expanded.forEach(function (i) { const j = tr(i); if (j >= 0) expanded.add(j); });
  targets.forEach(function (i) { const j = tr(i); if (j >= 0) expanded.add(j); });
  const full = merged.lines;
  const hidden = calStickyDoneFoldHiddenIndexes(full).filter(function (i) { return !expanded.has(i); });
  calStickySetDoneFoldState(full, hidden, expanded);
  if (calStickyDoneFoldEl()) calStickyDoneFoldEl().scrollTop = keepTop;
}
function calStickyToggleDoneFold() {
  if (calStickyDoneFoldFoldedCount()) calStickyExpandDoneFold(); else calStickyApplyDoneFold();
}
function calStickyResetDoneFold() {
  calStickyDoneFoldState = null;
  calStickyDoneFoldBump();
  calStickySyncDoneFoldChip();
}
// 保存成功後：以「合併後的全文」重建折疊基線（期間新勾成 [x] 的可見行順手折進去）
function calStickyRefreshDoneFoldAfterSave() {
  if (!calStickyNotePrefs(calStickyCurrentId).undoneChecksOnly || !calStickyDoneFoldState) {
    calStickyExpandDoneFold();
    calStickyRefreshDoneFoldChip();
    return;
  }
  const full = calStickyDoneFoldCurrentText().split('\n');
  calStickySetDoneFoldState(full, calStickyDoneFoldHiddenIndexes(full), new Set());
}

// 折疊縫隙錨點：與 calStickyMergeDoneLinesDetailed 同一套映射（折疊塊插在哪，標記就畫在哪）
function calStickyDoneFoldAnchorOf(match, bn, curLen, pos) {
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

// 折疊檢視的行號標籤與折疊塊位置（快取：值與折疊狀態沒變就不重跑 LCS）
function calStickyDoneFoldViewInfo() {
  const ea = calStickyDoneFoldEl();
  if (!ea || !calStickyDoneFoldState) return null;
  const key = calStickyDoneFoldEpoch + '\0' + ea.value;
  if (calStickyDoneFoldInfoCache.key === key) return calStickyDoneFoldInfoCache.info;
  const st = calStickyDoneFoldState;
  const base = st.baseMap.map(function (i) { return st.orig[i]; });
  const bn = base.length;
  const lines = ea.value.split('\n');
  let cur = lines;
  if (lines.length === 1 && lines[0] === '' && bn > 0 && !(bn === 1 && base[0] === '')) cur = [];
  const match = calStickyMatchDoneLines(base, cur);
  const curLen = cur.length;
  const curToBase = new Array(curLen).fill(-1);
  for (let bi = 0; bi < bn; bi++) {
    const cj = match[bi];
    if (cj >= 0 && curToBase[cj] < 0) curToBase[cj] = bi;
  }
  // 可見行編號＝它在原文裡的行號（折疊不重排）；新行取鄰近編號間的空位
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
  // ⚠️ 必須用 while 逐行推進：若用 for，內層跳過折疊塊後外層還會再 i++，
  //    會漏算「折疊塊後第一條可見行」→ visibleBefore 逐塊少 1，▸ 標記越往後偏得越多。
  let i = 0;
  while (i < st.orig.length) {
    if (!hiddenSet.has(i)) { visibleBefore++; i++; continue; }
    const first = i;
    const indices = [];
    while (i < st.orig.length && hiddenSet.has(i)) { indices.push(i); i++; }
    blocks.push({
      at: Math.max(0, Math.min(curLen, calStickyDoneFoldAnchorOf(match, bn, curLen, visibleBefore))),
      count: indices.length,
      indices: indices,
      firstLine: first + 1,
      lastLine: i,
    });
  }
  const info = { labels: labels, blocks: blocks };
  calStickyDoneFoldInfoCache.key = key;
  calStickyDoneFoldInfoCache.info = info;
  return info;
}
function calStickyDoneFoldLabel(i) {
  const info = calStickyDoneFoldViewInfo();
  if (!info || info.labels[i] == null) return i + 1;
  return info.labels[i];
}
// 每個折疊塊在邊條上畫一個可點標記（▸N）：點哪塊只展開哪塊
function calStickyDoneFoldRenderRail(context) {
  const inner = context && context.inner;
  if (!inner) return;
  let rail = inner.querySelector('.fold-rail');
  const info = calStickyDoneFoldViewInfo();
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
    btn.title = '第 ' + b.firstLine + '–' + b.lastLine + ' 行已完成（' + b.count + ' 行），點擊展開這一塊';
    btn.style.top = positions[k] + 'px';
    (function (indices) {
      btn.addEventListener('mousedown', function (ev) { ev.preventDefault(); ev.stopPropagation(); });
      btn.addEventListener('click', function (ev) { ev.stopPropagation(); calStickyExpandDoneFoldBlock(indices); });
    })(b.indices);
    rail.appendChild(btn);
  }
}


// 🆕 刪除便利貼：刪當前翻頁顯示的那張所屬行程（與桌面便利貼窗「刪除」同口徑）。
//   主檔事件 → 從編輯緩衝移除該 ## EVENT 塊；ro 聯運事件 → 從來源檔快取移除並標髒，等匯出寫回。
//   破壞性操作 → 先用 window.confirm 確認（行動端機制；與行程刪除同一套）。
function calStickyDeleteCurrent() {
  if (!calStickyIsOpen) { showToast('請先開啟便利貼', 'error'); return; }
  const note = calStickyPages[calStickyIndex];
  if (!note) { showToast('目前沒有可刪除的便利貼', 'error'); return; }
  // 🆕 VIEW 貼（🔔 提醒）是各行程的投影，沒有「這一張」可以刪；按鈕在只讀 class 下已收起，這裡再擋一次
  if (note.isView) { showToast('「🔔 提醒」是自動匯集的预览便利貼，沒有對應的行程可以刪除', 'error'); return; }
  if (!window.confirm('確定刪除便利貼「' + (note.title || '未命名') + '」嗎？' + String.fromCharCode(10) + String.fromCharCode(10) + '刪除後該行程將從來源檔案中移除，不可恢復。')) return;
  const ev = (state.calEvents || []).find((e) => e.uid === note.uid);
  if (!ev) { showToast('找不到該便利貼的來源行程', 'error'); return; }
  if (ev.ro) {
    const files = state.calIncludeFiles || [];
    let inc = (Number.isInteger(ev.roFileIdx) && files[ev.roFileIdx]) ? files[ev.roFileIdx] : null;
    if (!inc || inc.name !== ev.src) inc = files.find((f) => f.name === ev.src) || null;
    if (!inc) { showToast('找不到來源檔「' + (ev.src || '') + '」', 'error'); return; }
    const next = (typeof calRemoveEventBlockInContent === 'function') ? calRemoveEventBlockInContent(inc.content, ev.roBlockIdx, ev.title) : null;
    if (next === null) { showToast('來源檔區塊位置已變動，已取消刪除', 'error'); return; }
    inc.content = next;
    inc.dirty = true;
    if (typeof calPersistIncludes === 'function') calPersistIncludes();
    if (typeof calRefreshAll === 'function') calRefreshAll();
    if (typeof renderEventsContent === 'function') renderEventsContent();
    if (typeof calRenderIncludeBar === 'function') calRenderIncludeBar();
  } else {
    const blockIdx = parseInt(String(ev.uid).slice(3), 10);
    const src = (typeof elements !== 'undefined' && elements.editor) ? elements.editor.value : '';
    const next = (typeof calRemoveEventBlockInContent === 'function') ? calRemoveEventBlockInContent(src, blockIdx, ev.title) : null;
    if (next === null) { showToast('檔案區塊位置已變動，已取消刪除', 'error'); return; }
    if (typeof elements !== 'undefined' && elements.editor) elements.editor.value = next;
    state.isDirty = (typeof elements !== 'undefined' && elements.editor) ? (elements.editor.value !== state.lastContent) : true;
    if (typeof updateStatus === 'function') updateStatus();
    if (typeof updateWordCount === 'function') updateWordCount();
    if (typeof updatePreview === 'function') updatePreview();
    if (typeof calRefreshAll === 'function') calRefreshAll();
    if (typeof renderEventsContent === 'function') renderEventsContent();
  }
  calStickyCloseSheet();
  if (typeof calStickyRefreshIfOpen === 'function') calStickyRefreshIfOpen();
  showToast('已刪除便利貼「' + (note.title || '未命名') + '」', 'success');
}

// 勾選 checkbox / 表單存檔後：重新解析（evpN 可能位移），保留當前這張
function calStickyRefreshIfOpen() {
  if (!calStickyIsOpen) {
    calStickyPendingRename = null;
    return;
  }
  if (calStickyPendingRename) {
    const pending = calStickyPendingRename;
    calStickyPendingRename = null;
    // 從便利貼改標題 / 日期 → 身分（標題|日期|序號）整批改變：
    // 同一事件的所有實例按 idx 一對一搬移樣式 / 開關 / 上次頁次，避免「改個字全部變回預設」
    const oldNotes = calStickyCatalog.filter((n) => n.uid === pending.uid);
    const newNotes = calStickyBuildCatalog().filter((n) => n.uid === pending.uid);
    const store = calStickyLoadStore();
    let migrated = false;
    newNotes.forEach((next) => {
      const prev = oldNotes.find((n) => n.idx === next.idx);
      if (!prev || prev.identity === next.identity) return;
      if (store.notes[prev.identity]) {
        store.notes[next.identity] = store.notes[prev.identity];
        delete store.notes[prev.identity];
      }
      const hi = store.hidden.indexOf(prev.identity);
      if (hi >= 0) {
        store.hidden.splice(hi, 1);
        if (store.hidden.indexOf(next.identity) < 0) store.hidden.push(next.identity);
      }
      if (store.lastId === prev.identity) store.lastId = next.identity;
      if (calStickyCurrentId === prev.identity) calStickyCurrentId = next.identity;
      migrated = true;
    });
    if (migrated) {
      calStickySaveStore();
      if (typeof updateStatus === 'function') updateStatus();   // 身分搬家＝設定鍵也變了
    }
  }
  const keepId = calStickyCurrentId;
  const keepUid = calStickyCurrentUid;
  const keepIndex = calStickyIndex;
  calStickyRebuild();
  let idx = keepId ? calStickyPages.findIndex((n) => n.identity === keepId) : -1;
  if (idx < 0 && keepUid) idx = calStickyPages.findIndex((n) => n.uid === keepUid);
  if (idx < 0) idx = Math.min(keepIndex, calStickyPages.length - 1);
  // 編輯／外部資料變更後保留原捲動位置：深處改完一個子事件不該被彈回頂端
  const bodyEl = calStickyEl('calStickyBody');
  const keepScroll = bodyEl ? bodyEl.scrollTop : 0;
  calStickyRenderPage(idx, { toast: false, resetScroll: false });
  if (bodyEl) bodyEl.scrollTop = keepScroll;
}

// 切換檔案（開啟新檔 / 載入草稿）：關閉彈層並換用該檔的偏好命名空間
function calStickyOnFileChange() {
  calStickyResetStore();
  if (calStickyIsOpen) calStickyClose(true);
}

// ===== 觸控 / 鍵盤 =====
// 手指在畫面上左右滑＝翻頁；縱向仍交給正文滾動。綁在整個彈層上，
// 所以卡片兩側留白、標題區也能滑（不必精準落在正文）。
function calStickyBindTouch() {
  // ★ v358：用户要求取消左右滑动翻页（避免误触）；翻页改由底栏「☰ 翻页」菜单执行。
  return;
  const overlay = calStickyEl('calStickyOverlay');
  if (!overlay) return;
  const IGNORE = 'button, a, input, select, textarea, label, .ev-md-check, .md-unit-edit, .cal-sticky-sheet, .cal-sticky-foot, .cal-sticky-top, .cal-sticky-addcheck-menu';
  overlay.addEventListener('touchstart', (e) => {
    calStickyTouchStart = null;
    if (e.touches.length !== 1 || calStickyPages.length <= 1) return;
    if (calStickySheetOpen()) return;
    if (typeof calMdEditIsOpen === 'function' && calMdEditIsOpen()) return;
    if (e.target.closest && e.target.closest(IGNORE)) return;
    calStickyTouchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, axis: null };
  }, { passive: true });
  overlay.addEventListener('touchmove', (e) => {
    const start = calStickyTouchStart;
    if (!start || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (!start.axis) {
      if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
      start.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
    }
    // 已判定為橫滑：阻止瀏覽器把它當成頁面前後導覽或縱向拖曳
    if (start.axis === 'x' && e.cancelable) e.preventDefault();
  }, { passive: false });
  overlay.addEventListener('touchend', (e) => {
    const start = calStickyTouchStart;
    calStickyTouchStart = null;
    if (!start || start.axis !== 'x' || !e.changedTouches || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    // 橫向位移要明顯大於縱向，避免與正文上下滾動打架
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    calStickyEditMode ? calStickyStepInEdit(dx < 0 ? 1 : -1) : calStickyStep(dx < 0 ? 1 : -1);
  }, { passive: true });
  overlay.addEventListener('touchcancel', () => { calStickyTouchStart = null; }, { passive: true });
}
function calStickyOnKeyDown(e) {
  if (!calStickyIsOpen) return;
  // 備註編輯彈層在上層：Escape / 方向鍵都先交給它，避免同時關掉底下的便利貼或翻頁
  if (typeof calMdEditIsOpen === 'function' && calMdEditIsOpen()) return;
  const form = calStickyEl('ev-form-overlay');
  if (form && form.style.display && form.style.display !== 'none') return;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (calStickyAddCheckMenuOpen()) calStickyCloseAddCheckMenu();
    else if (calStickySheetOpen()) calStickyCloseSheet();
    else if (calStickyEditMode) calStickySetEditMode(false);   // 編輯中：Esc 先退編輯（有髒改動會先問），不直接關彈層
    else calStickyClose();
    return;
  }
  if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '')) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); calStickyEditMode ? calStickyStepInEdit(-1) : calStickyStep(-1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); calStickyEditMode ? calStickyStepInEdit(1) : calStickyStep(1); }
}


// ===== 初始化（DOM 已就緒直接綁定，與 app.js 同一時序約定）=====
function calStickyInit() {
  const overlay = calStickyEl('calStickyOverlay');
  if (!overlay || overlay.dataset.initialized === '1') return;
  overlay.dataset.initialized = '1';
  const on = (id, ev, fn) => { const el = calStickyEl(id); if (el) el.addEventListener(ev, fn); };
  on('calStickyCloseBtn', 'click', calStickyClose);
  on('calStickyMenuBtn', 'click', calStickyOpenSheet);
  on('calStickySheetClose', 'click', calStickyCloseSheet);
  on('calStickySaveDiskBtn', 'click', calStickySaveToDisk);
  on('calStickyEditBtn', 'click', calStickyEditCurrent);
  // 底部 mode 按鈕：編輯模式下顯示「保存並返回」（直接保存+退出，不走 dirty guard）；
  // 渲染模式下顯示「✎」（進入編輯）。calStickySetEditMode(false) 的 dirty guard 只供 Esc/遮罩退出用。
  on('calStickyModeBtn', 'click', () => {
    if (calStickyEditMode) {
      if (calStickySaveEdit()) calStickySetEditMode(false);   // 保存成功才退出
    } else {
      calStickySetEditMode(true);
    }
  });
  on('calStickySaveBtn', 'click', () => { if (calStickySaveEdit()) showToast('已保存', 'success'); });
  // v331：退出编辑改由文档级捕获委托统一处理（见文件末），不依赖 calStickyInit 的绑定时机。
  const editArea = calStickyEl('calStickyEditArea');
  if (editArea) {
    // 手動保存制：輸入只標記「未保存」，不再自動落盤（與桌面便利貼同口徑）
    editArea.addEventListener('input', () => {
      calStickyEditDirty = true;
      calStickyMarkEditDirty(true);
      calStickyRefreshDoneFoldChip();
    });
  }
  // 🆕 已完成 checkbox 折疊切換（mousedown 阻止預設 → 不搶走編輯框焦點）
  const foldChip = calStickyEl('calStickyFoldChip');
  if (foldChip) {
    foldChip.addEventListener('mousedown', (e) => e.preventDefault());
    foldChip.addEventListener('click', (e) => { e.stopPropagation(); calStickyToggleDoneFold(); });
  }
  on('calStickyDeleteBtn', 'click', calStickyDeleteCurrent);
  on('calStickyNewNoteBtn', 'click', () => { if (typeof calOpenNewNoteDialog === 'function') calOpenNewNoteDialog(); });
  on('calStickyPrevBtn', 'click', () => calStickyStep(-1));
  on('calStickyNextBtn', 'click', () => calStickyStep(1));
  on('calStickyUndone', 'click', calStickyToggleUndone);
  // 🆕 捲動位置記憶：body 捲動時節流記下位置（下次開／翻回來還原）
  const calStickyScrollBody = calStickyEl('calStickyBody');
  if (calStickyScrollBody) calStickyScrollBody.addEventListener('scroll', calStickyScheduleScrollSave, { passive: true });
  // 🆕 启动通知的「✕ 关闭」钮
  on('calStickyNotifyClose', 'click', calStickyNotifyCloseCurrent);
  on('calStickyImportSettingsBtn', 'click', calStickyImportSettings);
  on('calStickyExportSettingsBtn', 'click', () => calStickyExportSettings());
  // 🆕 外框流星：開關／飛速／大小／形狀／顏色／跟字色／焰尾，全部走 calStickySetMeteor 合併寫回
  on('calStickyMeteorToggle', 'click', calStickyToggleMeteor);
  on('calStickyMeteorSpeed', 'input', (e) => calStickySetMeteor({ speed: parseInt(e.target.value, 10) || 12 }));
  on('calStickyMeteorSize', 'input', (e) => calStickySetMeteor({ size: parseInt(e.target.value, 10) || 12 }));
  on('calStickyMeteorFlame', 'input', (e) => calStickySetMeteor({ flame: parseInt(e.target.value, 10) || 160 }));
  on('calStickyMeteorColor', 'input', (e) => calStickySetMeteor({ color: e.target.value, follow: false }));
  on('calStickyMeteorFollow', 'change', (e) => calStickySetMeteor({ follow: !!e.target.checked }));
  on('calStickyMeteorRainbow', 'change', (e) => calStickySetMeteor({ rainbow: !!e.target.checked }));
  const mShape = calStickyEl('calStickyMeteorShape');
  if (mShape) {
    mShape.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-shape]');
      if (!btn) return;
      calStickySetMeteor({ shape: btn.getAttribute('data-shape') || 'comet' });
    });
  }
  on('calStickyOpacity', 'input', (e) => calStickyUpdatePrefs({ opacity: parseInt(e.target.value, 10) || 100 }));
  on('calStickyZoomOut', 'click', () => calStickyZoom(-0.1));
  on('calStickyZoomIn', 'click', () => calStickyZoom(0.1));
  const weights = calStickyEl('calStickyWeights');
  if (weights) {
    weights.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-w]');
      if (!btn) return;
      calStickyUpdatePrefs({ fontWeight: parseInt(btn.getAttribute('data-w'), 10) || 400 });
    });
  }
  const sheet = calStickyEl('calStickySheet');
  if (sheet) {
    sheet.addEventListener('click', (e) => { if (e.target === sheet) calStickyCloseSheet(); });
  }
  overlay.addEventListener('click', (e) => {
    if (e.target !== overlay) return;
    if (calStickySheetOpen()) calStickyCloseSheet();
    else calStickyClose();
  });
  calStickyBindTouch();
  // 點選單以外任何地方＝收合。用 capture 只讀不阻斷，別的功能的事件委托照常跑。
  document.addEventListener('click', (e) => {
    if (!calStickyAddCheckMenuOpen()) return;
    if (e.target.closest && e.target.closest('#calStickyAddCheckMenu, .cal-sticky-addcheck')) return;
    calStickyCloseAddCheckMenu();
  }, true);
  document.addEventListener('keydown', calStickyOnKeyDown);
  // 初次先渲染空狀態 / 設定色板，讓清單一打開就有內容（尚未開啟時不顯示任何東西）
  calStickySyncControls(null);
  calStickyRenderSwatches(calStickyNotePrefs(''));

  // 🆕 启动后异步 fetch 自定义 VIEW 便利贴规则（不阻塞 UI）：
  //   fetch 成功后立刻 Rebuild，让自定义 VIEW 贴出现在翻页清单里。
  //   如果 serve.py 没跑（比如用 Electron 桌面版打开 LITE 端），fetch 会失败 → 静默跳过。
  calStickyLoadCustomViewRules().then((rules) => {
    if (rules !== null) calStickyRebuild();
  });
}

// ★ v339：编辑操作下拉菜单——文档级委托，pointerdown / click 双通道 + 去抖。
if (typeof window !== 'undefined' && !window.__calStickyEditMenuBound) {
  window.__calStickyEditMenuBound = true;
  let menuLast = 0;
  function calStickyEditMenuEvent(e) {
    const now = Date.now();
    if (now - menuLast < 250) return;
    const t = e.target;
    const trigger = t && t.closest && t.closest('#calStickyEditMenuBtn');
    const menu = calStickyEl('calStickyEditMenu');
    if (!calStickyEditMode || !menu) return;
    if (trigger) {
      menuLast = now;
      // ★ v360：编辑操作菜单的上一张/下一张也带相邻页名称（同渲染模式菜单口径）。
      calStickySetNavMenuLabels(menu);
      menu.style.display = (menu.style.display === 'flex') ? 'none' : 'flex';
      e.preventDefault(); e.stopPropagation();
      return;
    }
    const item = t && t.closest && t.closest('#calStickyEditMenu button[data-act]');
    if (!item) {
      if (menu.style.display === 'flex' && !(t && t.closest && t.closest('#calStickyEditMenu'))) {
        menu.style.display = 'none';
      }
      return;
    }
    menuLast = now;
    menu.style.display = 'none';
    e.preventDefault(); e.stopPropagation();
    const act = item.getAttribute('data-act');
    if (act === 'quick-insert') {
      if (typeof window.tlMkOpenFor === 'function') window.tlMkOpenFor('calStickyEditArea');
      else showToast('快捷插字模組尚未載入', 'error');
    }
    else if (act === 'save') { if (calStickySaveEdit()) showToast('已保存', 'success'); }
    else if (act === 'save-exit') { if (calStickySaveEdit()) calStickySetEditMode(false); }
    else if (act === 'exit') calStickyExitEditClick();
    else if (act === 'prev') calStickyStepInEdit(-1);
    else if (act === 'next') calStickyStepInEdit(1);
  }
  document.addEventListener('pointerdown', calStickyEditMenuEvent, true);
  document.addEventListener('click', calStickyEditMenuEvent, true);
}

// ★ v358：渲染模式翻页下拉菜单（仿编辑操作菜单），翻页按钮不再直接占底栏。
if (typeof window !== 'undefined' && !window.__calStickyNavMenuBound) {
  window.__calStickyNavMenuBound = true;
  let navMenuLast = 0;
  function calStickyNavMenuEvent(e) {
    const now = Date.now();
    if (now - navMenuLast < 250) return;
    const t = e.target;
    const trigger = t && t.closest && t.closest('#calStickyNavMenuBtn');
    const menu = calStickyEl('calStickyNavMenu');
    if (calStickyEditMode || !menu) {
      if (menu && menu.style.display === 'flex') menu.style.display = 'none';
      return;
    }
    if (trigger) {
      navMenuLast = now;
      // ★ v360：名称去 MD 装饰并放宽长度；与编辑模式菜单共用同一口径。
      calStickySetNavMenuLabels(menu);
      menu.style.display = (menu.style.display === 'flex') ? 'none' : 'flex';
      e.preventDefault(); e.stopPropagation();
      return;
    }
    const item = t && t.closest && t.closest('#calStickyNavMenu button[data-act]');
    if (!item) {
      if (menu.style.display === 'flex' && !(t && t.closest && t.closest('#calStickyNavMenu'))) {
        menu.style.display = 'none';
      }
      return;
    }
    navMenuLast = now;
    menu.style.display = 'none';
    e.preventDefault(); e.stopPropagation();
    if (item.getAttribute('data-act') === 'prev') calStickyStep(-1);
    else if (item.getAttribute('data-act') === 'next') calStickyStep(1);
  }
  document.addEventListener('pointerdown', calStickyNavMenuEvent, true);
  document.addEventListener('click', calStickyNavMenuEvent, true);
}

// ★ v351：编辑态行号条右键 → 「跳转到行号」菜单
(function bindCalGotoLineMenu() {
  const menu = calStickyEl('calStickyGotoLineMenu');
  if (!menu) return;
  document.addEventListener('contextmenu', (e) => {
    // ★ v352：行号条 pointer-events:none → 按 X 坐标判断是否点在左侧行号条内。
    const wrap = e.target.closest && e.target.closest('#calStickyEditWrap');
    const gutter = calStickyEl('calStickyEditGutter');
    if (!wrap || !gutter || !calStickyEditMode) return;
    const wr = wrap.getBoundingClientRect();
    if (e.clientX > wr.left + gutter.offsetWidth || e.clientY < wr.top || e.clientY > wr.bottom) return;
    e.preventDefault();
    const item = e.target;
    menu.style.display = 'flex';
    menu.style.left = Math.max(4, e.clientX - 90) + 'px';
    menu.style.top = Math.max(4, e.clientY - 12) + 'px';
    menu.dataset.line = item && item.getAttribute ? (item.getAttribute('data-line') || '') : '';
  });
  const form = menu.querySelector('[data-act="form"]');
  const input = menu.querySelector('.cal-goto-line-input');
  menu.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!calStickyEditMode) return;
    if (e.target.closest && e.target.closest('[data-act="goto-line"]')) {
      if (form) form.style.display = 'flex';
      if (input) {
        const ea = calStickyEl('calStickyEditArea');
        const pos = ea ? ea.selectionStart : 0;
        input.value = String(pos != null ? String(ea.value).slice(0, pos).split('\n').length : 1);
        try { input.focus(); input.select(); } catch (_) {}
      }
      return;
    }
    if (e.target.closest && e.target.closest('.cal-goto-line-go')) {
      const n = parseInt(String(input ? input.value : '').trim(), 10);
      menu.style.display = 'none';
      if (form) form.style.display = 'none';
      if (!Number.isFinite(n) || n < 1) { showToast('請輸入大於 0 的行號', 'error'); return; }
      calGotoEditLine(n - 1);
    }
  });
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target === input) {
      e.preventDefault(); e.stopPropagation();
      const n = parseInt(String(input.value).trim(), 10);
      menu.style.display = 'none';
      form.style.display = 'none';
      if (Number.isFinite(n) && n >= 1) calGotoEditLine(n - 1);
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (menu.style.display === 'flex' && !(e.target.closest && e.target.closest('#calStickyGotoLineMenu'))) {
      menu.style.display = 'none';
    }
  }, true);
})();

// ★ v331：「✕ 退出編輯」用文档级捕获委托，⛔不依赖 calStickyInit 的绑定时机
//   （v330 曾出现按钮显示但点击无反应：init 已提前 return / 绑定漏掉时按钮就成了死键）。
//   走既有脏守门；退出成功给一条可见 toast，避免用户以为没反应。
if (typeof window !== 'undefined' && !window.__calStickyExitBound) {
  window.__calStickyExitBound = true;
  document.addEventListener('click', function (e) {
    const btn = e.target && e.target.closest && e.target.closest('#calStickyExitEditBtn');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    calStickyExitEditClick();   // 统一走带 400ms 去抖的入口，pointerdown/click 不会重复执行
  }, true);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', calStickyInit);
} else {
  calStickyInit();
}
