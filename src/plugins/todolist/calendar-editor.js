/* ============================================================
 * 📅 Calendar 特性編輯器（桌面版 todo 編輯器的資料感知編輯器 #1）
 * ------------------------------------------------------------
 * 由 index.html 內嵌腳本抽離成獨立程式文件（<script src> 載入）。
 * 職責：calendar.md 的解析 / 序列化 / 列表·月·週·日渲染 / 表單 / 導航。
 * 宿主（index.html 主腳本）提供：currentFileTarget、tlEscapeHtml、showToast、
 * taskText 編輯緩衝、#calEventsPane 等掛載 DOM 與 ev-* 樣式。
 * 約定：本文件只含 calendar 邏輯；未來新增其它特性編輯器時各自一個
 * <script src="xxx-editor.js">，互不干擾。
 * ============================================================ */
    // ========== 📅 行程视图（calendar.md 专用）：列表 / 月模式 + 新增·编辑·删除 ==========
    // 与 Lite（pwa-md-editor）同一套实现：解析 ## EVENT 块；编辑写回 taskText 缓冲，按「保存」落盘。
    let calEventsView = false;
    // 默认视图：'year'（第十一批依用户截图设定改为年；此前为 'month'）
    let tlCalMode = 'year';
    let tlCalCursor = new Date();
    let tlCalSelected = null;
    let tlListSel = null;    // 列表模式：< > / 「今天」导航到的「选中日」（金色描边）
    // 列表模式滚动锚点标志：仅当用户显式导航（今天 / < >）时才为 true，渲染时据此把列表滚到锚点日；
    // 否则一律恢复到「渲染前的滚动位置」(prevScrollTop)，绝不任意自动滚动（2026-09-30 用户反馈）
    let tlListScrollAnchorPending = false;
    // 年/月「下方明细」(tlRenderYearDayList / tlRenderDayList) 滚动锚点标志：语义同上，仅覆盖 年/月 明细表身。
    // 仅当 今天按钮 / 点选日期格 时才为 true；编辑存档 / 过滤 / 搜索 / 切范围 / < > 一律恢复 prevScrollTop（2026-09-30 用户反馈）
    let tlDetailListScrollPending = false;
    // ⚠️ 加载标记（一次性）：确认本文件已生效。若硬刷新后 DevTools Console 看不到这行 → 跑的是旧缓存脚本
    if (!window.__calEditorLoaded) {
      window.__calEditorLoaded = true;
      window.__calEditorBuild = 'enum-chip-selected-v314-20261209';
      console.log('[calendar-editor] 已加载 — BUILD enum-chip-selected-v314-20261209（{enum} 选中项本次运行内保持、重启才清）');
      console.log('[calendar-editor] 滚动策略(2026-09-30-v3)：进入程式 / 切换 列表·日·月·周·年 模式 / 按「今天」/ 点选日期格 → 表身滚到今天；编辑存档 / 过滤 / 搜索 / 切范围 / < > 不自动滚动');
    }
    // 下方明细显示范围：'day'=选定日单日 / 'full'=整月（月模式）·整周（周模式）·整年（年模式）。仅内存态，不持久化。
    // 第十一批：年视图默认 'full'（整年＝「表身 默认 by 年」）；月/週/日仍默认 'day'（见 tlSetMode，尊重「默认以日显示」）。
    // 初始值取年视图默认（'full'）——因 tlCalMode 现已默认 'year'（第十一批）。
    let tlCalScope = 'full';
    let tlCalEvents = [];
    let tlIncludedEvents = [];    // 📎 include 进来的 calendar-*.md 事件（只读，ro=true）
    let tlAlarmSyncPromise = Promise.resolve();
    let tlAlarmSyncSnapshot = null;
    let tlAlarmSyncPending = null;
    let tlAlarmIncludeRevision = 0;
    let tlCalHolidays = [];    // ## HOLIDAY 解析結果（与 ## EVENT 同结构，多 holidayType 字段）；仅列表/日志视图显示，不进时间网格/月格 chip
    let tlCalDiaries = [];     // ## DIARY 解析結果（每天一条，keyed by date）；行事历日期旁显示日记按钮，有则打勾
    let tlIncludedHolidays = [];  // 📎 include 进来的只读假日
    let tlIncludedDiaries = [];   // 📎 include 进来的只读日记
    let tlIncludedFiles = [];    // 📎 include 加载的文件清单 [{ name, size }]（供「加载清单」按钮展示，含全部同目录 calendar-*.md，不只勾选的）
    let tlIncludeListBound = false; // 📎 Include 弹窗的 change 委托监听器是否已绑定（只绑一次）
    let tlCalTagFilter = [];   // 标签过滤（空＝全部；OR 逻辑：事件 tags 命中任一即显示）
    const TL_UNDONE_CHECKS_KEY = 'tlCalUndoneChecksByEvent';
    let tlUndoneChecksByEvent = {};
    try {
      const savedUndoneChecks = JSON.parse(localStorage.getItem(TL_UNDONE_CHECKS_KEY) || '{}');
      if (savedUndoneChecks && typeof savedUndoneChecks === 'object' && !Array.isArray(savedUndoneChecks)) {
        tlUndoneChecksByEvent = savedUndoneChecks;
      } else {
        console.warn('[calendar-editor] 忽略无效的每事件 checkbox 筛选设置');
      }
    } catch (error) {
      console.warn('[calendar-editor] 读取每事件 checkbox 筛选设置失败', error);
    }
    let tlCalRegionFilter = [];   // ## HOLIDAY 地区过滤（图例 checkbox 勾选；第十一批依用户截图设定：默认为空＝不显示任何地区假日；只影响显示，不改数据）
    let tlCalShowEvents = true;   // 分类显示：普通行程 EVENT（默认勾选；只影响显示，不改数据）
    let tlCalShowRepeat = 'next';   // 分类显示：重复行程 REPEAT 三态（none=隐藏 / next=只显示未来最近一次 / some=最近前一次+未来4次≤5；第十一批依用户截图设定默认 'next'；只影响显示，不改数据）
    // 📋 「跨天行程」在列表模式里显示几笔（纯 UI 偏好：内存 + localStorage，绝不写回 calendar.md）
    //    'multi'（默认）＝跨几天就显示几笔（每天一笔，与「日」范围同口径）；
    //    'one'＝整段跨天只在「起始日」显示一笔。
    //    ⚠️ 只作用于列表模式（tlRenderList）；月/週/日三种模式一律不受影响。
    let tlCalMultiDayMode = 'multi';
    let tlMultiDayLoaded = false;
    // 📓 「只显示日记」：列表模式专属的显示过滤（纯 UI 偏好：内存 + localStorage，绝不写回 calendar.md）
    //    勾选后列表只列「有日记」的日期（每篇日记渲染成一条，含内容预览）；行程 EVENT/REPEAT 与假日 HOLIDAY 一律不参与。
    //    ⚠️ 只作用于列表模式（tlRenderList）；月/週/日三种模式一律不受影响。
    let tlCalDiaryOnly = false;
    let tlDiaryOnlyLoaded = false;
    // 日记功能已停用；后续日历内容请使用 VIEW 便利贴承载。
    const TL_DIARY_FEATURE_ENABLED = false;
    // 📆 年视图自动滚动：切到年视图 / 点「今天」 / 首次打开行程视图时，若当前月份未完整显示，则滚动使其可见。
    //    由触发点设 tlYearAutoScrollPending=true，tlRenderYear 渲染后消费一次，避免选择日期等重绘时重复滚动。
    let tlYearAutoScrollPending = false;
    // 📅 月视图自动滚动：切到月视图 / 点「今天」 / 首次打开行程视图时，若「今天」日期格未完整显示，则滚动使其可见。
    let tlMonthAutoScrollPending = false;
    // 📎 程式启动首渲：面板尚未布局，滚动函数会因 rect 全 0 误判「已完整显示」而跳过；
    //    故进入行程视图后延迟到布局就绪再自动按一次「今天」按钮（只触发一次，避免与用户操作打架）。
    let tlStartupScrollDone = false;
    // ☐ 「只显示未完成」：全模式生效（年/月/周/日/列表）的显示过滤（纯 UI 偏好：内存 + localStorage，绝不写回 calendar.md）
    //    勾选后隐藏已完成（done ✓）的行程，只看未完成；假日无完成态、不受影响。⚠️ 收口于 tlEventShown（所有视图自动生效，无需每处重复过滤）。
    //    第十一批依用户截图设定：默认「开」（新环境未设 localStorage 时即勾选）。
    let tlCalUndoneOnly = true;
    let tlUndoneOnlyLoaded = false;
    let tlUndoneScrollResult = null;   // 测试 seam：undone 勾选切换后实际滚动到的日期组（null＝无列表/无锚点）
    let tlEvFormTodoIds = [];   // 表单内「关联 Todo 卡片」临时列表（仅编辑期，不污染存档对象）
    let tlEvFormUid = null;
    let tlEvFormScrollOnCloseUid = null;
    // 🆕 编辑窗体来源：true＝从桌面便利贴唤起（tlOnStickyOpenEvent 传 pre.fromNote）。
    //    关闭窗体后必须滚动回该行程；从主画面自己点「编辑」开的窗体为 false，关闭后原地不动。
    //    （用户 2026-11-04：主画面编辑关闭不要滚动画面；便利贴编辑关闭要滚到该行程）
    let tlEvFormFromNote = false;
    let tlEvFormColor = null;
    let tlEvFormSticky = 0;   // 🆕 桌面便利贴 instance 数（表单临时值，不污染存档对象）
    // 🆕 新增行程的「写入目标」：'' = calendar.md（主文件，走缓冲）；否则 = 来源 include 档文件名（直接追加落盘）。
    //    只在「新增」时有意义；编辑既有行程时恒为 ''（编辑 include 行程仍未开放，见 tlOpenEventForm 的 ev.ro 拦截）。
    let tlEvFormTarget = '';
    // 🆕 只读窗体：被 include 的外部 calendar-*.md 行程（ev.ro）可「检视」但不可写。
    //    与 tlDiaryFormReadonly 同口径；DOM 状态统一由 tlSetEventFormReadonly 控管（开窗 / 关窗都走它）。
    let tlEvFormReadOnly = false;
    let tlEvFormReadOnlySrc = '';
    let tlEvFormDirty = false;

    // 表单内「＋ CheckBox」按钮旁的便利贴小图标：sticky>0 或本会话已临时开成便利贴才显示。
    //    2026-11-06 起可点（跳到便利贴应用、翻页模式翻到该行程那一页）。**刻意维持 <span>**：
    //    tlSetEventFormReadonly 会把窗体内所有 <button> disabled，只读查看行程时也要能跳去便利贴改备注，
    //    所以不能换成 <button>（沿用「取消钮是唯一 button 例外」的铁律）。
    function tlSyncStickyFlag() {
      const flag = document.getElementById('tlEvFStickyFlag');
      if (!flag) return;
      const v = parseInt((document.getElementById('tlEvFSticky') || {}).value, 10) || 0;
      const isTemp = !!(tlEvFormUid && tlIsTempSticky(tlEvFormUid));
      flag.style.display = (v > 0 || isTemp) ? '' : 'none';
      flag.title = (isTemp ? '临时便利贴（仅本会话）· ' : '') +
        '点击跳到便利贴应用；翻页模式会翻到这笔行程对应的那一页';
      flag.setAttribute('aria-label', isTemp ? '跳到临时便利贴' : '跳到便利贴');
    }

    // 🆕 编辑行程窗体的便利贴徽标：跳到便利贴应用，并把翻页便利贴切到「这笔行程」那一页。
    //    复用既有主窗 → 便利贴链路，不新增 IPC：
    //      tlFocusStickyNote → focus-sticky-note → showStickyNoteAt
    //        → sticky-note-show-page（带主进程权威 order + pageIndex）
    //        → applyFlipOrder → renderFlipPage(target)
    //    分体模式则由 showStickyNoteAt 直接把该张窗口 show/moveTop/focus，本来就自动适配。
    //    key ＝ 事件 uid；idx ＝ 同事件第几张 instance，徽标统一跳第 1 张（idx=0）。
    async function tlFocusStickyNoteFromEvForm() {
      const toast = (msg, type) => { if (typeof showToast === 'function') showToast(msg, type || 'warning'); };
      if (!window.electronAPI || !window.electronAPI.invoke) { toast('当前环境无法跳转便利贴'); return; }
      const uid = tlEvFormUid;
      // 新增行程还没落盘，主进程清单里没有这张贴 → 先存才有得跳
      if (!uid) { toast('这是「新增行程」，请先按「写入编辑内容」保存后再跳转'); return; }
      // 临时便利贴（sticky=0、仅本会话）走专用路径，绕过 tlFocusStickyNote 的 sticky>0 守卫
      if (tlIsTempSticky(uid)) {
        await tlFocusTempSticky(uid);
        return;
      }
      const formSticky = parseInt((document.getElementById('tlEvFSticky') || {}).value, 10) || 0;
      const ev = tlCalEvents.find((e) => e && e.uid === uid);
      const savedSticky = ev ? (parseInt(ev.sticky, 10) || 0) : 0;
      // 窗体里刚把 ×N 改成 >0 但还没按保存：tlCalEvents 里仍是旧值，focus 必然找不到 → 明说
      if (!savedSticky) {
        toast(formSticky > 0
          ? '便利贴设定还没保存，请先按「写入编辑内容」再跳转'
          : '这笔行程目前不是便利贴');
        return;
      }
      if (typeof tlFocusStickyNote !== 'function') { toast('跳转便利贴功能未载入'); return; }
      await tlFocusStickyNote(uid);
    }

    // 🆕 便利贴小图标：与工具栏 #tlStickyBtn 用的同一段 SVG（淡黄折叠便签造型），保证视觉一致
    const TL_STICKY_IC_SVG = '<svg class="ev-sticky-ic" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><rect x="2.8" y="2.8" width="18.4" height="18.4" rx="2.2" fill="#FCEFA4"/><path d="M3 18.4c0 1.5 1.2 2.8 2.8 2.8h14.4v-2.8H3Z" fill="#F7E694"/><path d="M21.2 14.8v3.6c0 1.5-1.2 2.8-2.8 2.8h-3.6l6.4-6.4Z" fill="#FDF6C8"/><path d="M21.2 14.8 14.8 21.2" stroke="#E8CE7C" stroke-width=".7" stroke-linecap="round" fill="none"/><rect x="8.6" y="6.1" width="6.8" height="1.9" rx=".95" fill="#F0C860"/><rect x="9.1" y="6.5" width="5.8" height=".8" rx=".4" fill="#FFF3C0"/><path d="M6.6 11.4h10.8M6.6 14.2h7.6" stroke="#EBD88F" stroke-width=".9" stroke-linecap="round" fill="none"/></svg>';
    let tlEvFormTags = [];
    let tlEvTagEditIndex = -1;   // 正在内联编辑分类的选中标签下标（-1＝无）
    let tlEvTagEditLevel = 'cat';
    let tlHistorySplitBusy = false;
    let tlHistorySplitCandidates = [];
    const TL_CAL_COLORS = ['#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#5AC8FA', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55', '#A2845E', '#8E8E93'];

    function tlIsMainCalendarFile() {
      const target = currentFileTarget();
      return !!target &&
        String(target.name || '').toLowerCase() === 'calendar.md' &&
        (target.kind === 'md' || target.kind === 'ext');
    }
    function tlUpdateHistorySplitActionVisibility() {
      const button = document.querySelector('[data-toolbar-action="history-split"]');
      if (button) button.hidden = !tlIsMainCalendarFile();
    }

    // 当前编辑器打开的文件是不是 calendar*.md（行程应用数据文件；calendar.md 正式档或 calendar-<后缀>.md 档案）
    function isCalendarMdDoc() {
      const t = currentFileTarget();
      if (!t) return false;
      const name = String(t.name || '').toLowerCase();
      // 🆕 放开为 calendar*.md 前缀匹配：让「建立 calendar 档案」生成的 calendar-<后缀>.md 也能独立作为行事历打开，
      //    与 LITE 版（/^calendar.*\.md$/）对齐；其余判定（md / 外部 .md）不变。
      if (!/^calendar.*\.md$/.test(name)) return false;
      return t.kind === 'md' || (t.kind === 'ext' && /\.md$/i.test(name));
    }

    // 显示/隐藏「📅 行程」开关；文件不是 calendar.md 时若停在行程视图则退回编辑模式
    function updateCalEventsBtnVisibility() {
      const btn = document.getElementById('calEventsBtn');
      const show = isCalendarMdDoc();
      if (btn) {
        btn.style.display = show ? '' : 'none';
        btn.classList.toggle('active', show && calEventsView);
      }
      tlUpdateHistorySplitActionVisibility();
      if (!show && calEventsView) setCalEventsView(false);
    }

    // 资料感知编辑器分派：文件成为「当前」时，若有专属编辑器（calendar.md → 行程视图）优先启用；
    // 否则回退默认编辑器（照旧）。
    // ⚠️ 只在「打开/切换文件」入口（openEditMdModal / openExternalFile）调用；这些入口都由用户动作触发
    //    （点文件列表项、点底部 Sheet 页签、edit: 链接），所以「用户每次打开 calendar.md 都应重新进入行程视图」。
    //    绝不能用「上次已分派的文件 key」去跳过——否则用户手动退出行程视图后再次选中 calendar.md，
    //    会因 key 相同被跳过而退化成文本编辑器（实测 bug）。而用户手动关闭行程视图不会再次触发这些入口，
    //    因此无需任何守卫来「保留其关闭状态」。
    function tlPrioritizeDedicatedEditor() {
      if (isCalendarMdDoc()) {
        // ⚠️ 必须「无条件」重新进入行程视图，不能写成 `if (!calEventsView) setCalEventsView(true)`：
        //    openExternalFile 的 md 分支在派发前会把 #taskText 重新显示出来（textarea.style.display=''，见 L12707），
        //    若此刻 calEventsView 已为 true 而跳过 → showCalEventsPaneOnly() 不执行 → 文字编辑器与行程面板
        //    「同时」占据 flex 版面（textarea flex:1 抢走绝大部分高度，行程只剩底部一条）。
        //    用户实测：进入系统后第二次打开 calendar.md 就会这样；切走再切回（会把 calEventsView 置 false）反而正常。
        //    setCalEventsView(true) 幂等：重跑 showCalEventsPaneOnly()（重新隐藏文字编辑器）+ 重渲染行程内容；
        //    内容来自 #taskText 实时缓冲，不会丢编辑。
        setCalEventsView(true);
        tlKickIncludeRefresh(); // 📎 打开/切入 calendar.md 时，加载同目录 calendar-*.md（只读合并；加载完自动重绘）
        tlSyncAlarms(); // 打开另一份 Calendar 时立即切换提醒来源，不等待定时轮询
      } else if (calEventsView) {
        setCalEventsView(false);
      }
    }

    // 📎 合并 include 进来的只读事件（渲染统一走 tlCalEvents，只读约束靠 ro 标记 + 写回过滤）
    function tlAllEvents(md) { return (tlParseEvents(md) || []).concat(tlIncludedEvents || []); }

    function tlAlertDateTime(value) {
      const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2})(\d{2})$/);
      if (!m) return null;
      const date = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0, 0);
      if (date.getFullYear() !== +m[1] || date.getMonth() !== +m[2] - 1 ||
          date.getDate() !== +m[3] || date.getHours() !== +m[4] || date.getMinutes() !== +m[5]) return null;
      return date.getTime();
    }

    function tlAlertInterval(value) {
      const m = String(value || '').match(/^([1-9]\d*)(m|h|d)$/);
      if (!m) return 0;
      const scale = { m: 60000, h: 3600000, d: 86400000 }[m[2]];
      const result = Number(m[1]) * scale;
      return Number.isSafeInteger(result) ? result : 0;
    }

    function tlAlertTableCells(line) {
      if (window.MdTableGrid && typeof window.MdTableGrid.splitCells === 'function') {
        return window.MdTableGrid.splitCells(line);
      }
      return String(line || '').trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
    }

    function tlAlertTableInfo(lines, markerLineIndex, fenceEnd) {
      const headerIndex = markerLineIndex + 1;
      if (headerIndex + 1 >= fenceEnd) return null;
      const headerLine = String(lines[headerIndex] || '').trim();
      const dividerLine = String(lines[headerIndex + 1] || '').trim();
      if (headerLine.indexOf('|') < 0 || !/^[\s|:-]+$/.test(dividerLine) ||
          dividerLine.indexOf('|') < 0 || dividerLine.indexOf('-') < 0) return null;
      const header = tlAlertTableCells(headerLine);
      if (header.length !== 2 || header[0] !== '完成日期与时间' || header[1] !== '备注') return null;

      let endLine = headerIndex + 1;
      while (endLine + 1 < fenceEnd && String(lines[endLine + 1] || '').trim().indexOf('|') >= 0) endLine++;
      const dates = new Set();
      for (let i = headerIndex + 2; i <= endLine; i++) {
        const cells = tlAlertTableCells(lines[i]);
        if (cells.length < 2) continue;
        const match = cells[0].match(/^(\d{4}-\d{2}-\d{2})(?:\s+\d{2}:\d{2})?$/);
        if (match && tlAlertDateTime(match[1] + ' 0000') !== null) dates.add(match[1]);
      }
      return { headerIndex, endLine, dates };
    }

    function tlAlertFenceContent(lines, markerLineIndex, range, table) {
      if (!range) return '';
      const contentStart = table ? table.endLine + 1 : markerLineIndex + 1;
      return lines.slice(contentStart, range.end).join('\n').replace(/\r/g, '').trim();
    }

    function tlAlertFenceContentHtml(content) {
      if (!content) return '';
      const prepared = tlSeparateGpHorizontalRules(tlNotesWithChecks(tlStripGpMarkers(content), null));
      return renderMarkdown(tlRenderTermDefs(tlRenderNoteMarkersLines(prepared)));
    }

    function tlAlertRecurringDue(schedule, completedDates, now) {
      const normalized = String(schedule || '').trim().replace(/\s+/g, ' ').toLowerCase();
      const anniversary = normalized.match(/^anniversary (\d{4}-\d{2}-\d{2}) (\d{4})$/);
      const daily = normalized.match(/^everyday (\d{4})$/);
      const weekdays = normalized.match(/^w([1-7])\s*-\s*w([1-7])\s+(\d{4})$/);
      const weekdayList = normalized.match(/^(w[1-7](?:\s*,\s*w[1-7])+) (\d{4})$/);
      if (!anniversary && !daily && !weekdays && !weekdayList) return null;
      const time = anniversary ? anniversary[2] : (daily ? daily[1] : (weekdayList ? weekdayList[2] : weekdays[3]));
      const hour = Number(time.slice(0, 2)), minute = Number(time.slice(2, 4));
      if (hour > 23 || minute > 59) return null;
      if (anniversary) {
        if (tlAlertDateTime(anniversary[1] + ' 0000') === null) return null;
        const current = new Date(now);
        const completedYears = new Set(Array.from(completedDates)
          .map((date) => String(date).match(/^(\d{4})-/))
          .filter(Boolean)
          .map((match) => match[1]));
        // A catch-up completion is logged on today's date, not the anniversary date.
        for (let year = current.getFullYear(); year <= current.getFullYear() + 8; year++) {
          const yearKey = String(year).padStart(4, '0');
          const dateKey = yearKey + anniversary[1].slice(4);
          const dueAt = tlAlertDateTime(dateKey + ' ' + time);
          if (dueAt === null || completedYears.has(yearKey)) continue;
          return dueAt;
        }
        return null;
      }
      const startDay = weekdays ? Number(weekdays[1]) : 1;
      const endDay = weekdays ? Number(weekdays[2]) : 7;
      const selectedDays = weekdayList
        ? new Set(weekdayList[1].match(/w[1-7]/g).map((token) => Number(token.slice(1))))
        : null;
      const current = new Date(now);
      for (let offset = 0; offset <= 7; offset++) {
        const date = new Date(current.getFullYear(), current.getMonth(), current.getDate() + offset);
        const weekday = date.getDay() || 7;
        const matchesWeekday = weekdayList ? selectedDays.has(weekday) : (!weekdays || (startDay <= endDay
          ? weekday >= startDay && weekday <= endDay
          : weekday >= startDay || weekday <= endDay));
        if (!matchesWeekday) continue;
        const dateKey = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') +
          '-' + String(date.getDate()).padStart(2, '0');
        if (completedDates.has(dateKey)) continue;
        const dueAt = tlAlertDateTime(dateKey + ' ' + time);
        if (dueAt !== null) return dueAt;
      }
      return null;
    }

    function tlAlertMarkers(notes) {
      const text = String(notes || '');
      const markers = [];
      const lines = text.split('\n');
      const fences = (typeof tlGpFenceScan === 'function') ? tlGpFenceScan(lines).ranges : [];
      let offset = 0, fenceChar = '', fenceLength = 0;
      lines.forEach((line, lineIndex) => {
        const sourceLine = line;
        line = line.replace(/\r$/, '');
        const fence = line.match(/^[ \t]{0,3}(`{3,}|~{3,})/);
        if (fence) {
          const chars = fence[1][0], length = fence[1].length;
          if (!fenceChar) { fenceChar = chars; fenceLength = length; }
          else if (chars === fenceChar && length >= fenceLength) { fenceChar = ''; fenceLength = 0; }
        } else if (!fenceChar) {
          const re = /\[\[alert:([\s\S]*?):((?:\d{4}-\d{2}-\d{2} \d{4})|(?:anniversary\s+\d{4}-\d{2}-\d{2}\s+\d{4})|(?:everyday\s+\d{4})|(?:w[1-7]\s*-\s*w[1-7]\s+\d{4})|(?:w[1-7](?:\s*,\s*w[1-7])+\s+\d{4}))\s*:\s*([1-9]\d*)\s*(m|h|d)(?:\s*:\s*([^\]]*))?\]\]/gi;
          let match;
          while ((match = re.exec(line))) {
            const intervalMs = tlAlertInterval(match[3] + match[4]);
            if (!intervalMs) continue;
            const markerOffset = offset + match.index;
            const fixedDueAt = tlAlertDateTime(match[2]);
            if (fixedDueAt !== null) {
              const range = fences.find((item) => item.alert && item.start + 1 === lineIndex);
              const table = range ? tlAlertTableInfo(lines, lineIndex, range.end) : null;
              const content = tlAlertFenceContent(lines, lineIndex, range, table);
              markers.push({
                marker: match[0],
                markerOffset,
                message: match[1].trim(),
                contentHtml: tlAlertFenceContentHtml(content),
                dueAt: fixedDueAt,
                intervalMs,
                completed: String(match[5] || '').trim() === '是',
                recurring: false
              });
              continue;
            }

            if (match[5] !== undefined || sourceLine.trim() !== match[0]) continue;
            const range = fences.find((item) => item.alert && item.start + 1 === lineIndex);
            if (!range) continue;
            const table = tlAlertTableInfo(lines, lineIndex, range.end);
            if (!table) continue;
            const dueAt = tlAlertRecurringDue(match[2], table.dates, Date.now());
            if (dueAt === null) continue;
            // 循环模式：tlAlertRecurringDue 已经跳过了表格里已完成的日期，
            // 返回的是「下一个未触发」的时间，所以 completed 一定是 false
            const content = tlAlertFenceContent(lines, lineIndex, range, table);
            markers.push({
              marker: match[0],
              markerOffset,
              message: match[1].trim(),
              contentHtml: tlAlertFenceContentHtml(content),
              dueAt,
              intervalMs,
              completed: false,
              recurring: true
            });
          }
        }
        offset += sourceLine.length + 1;
      });
      return markers;
    }

    async function tlSyncAlarms() {
      const api = window.electronAPI || {};
      if (!api.syncAlarms || !isCalendarMdDoc()) return;
      const textArea = document.getElementById('taskText');
      if (!textArea) return;
      const target = currentFileTarget();
      const source = textArea.value;
      const targetKey = target && (target.key || target.path || target.id || target.name);
      const snapshot = { targetKey, source, includeRevision: tlAlarmIncludeRevision };
      const matchesSnapshot = (candidate) => candidate && candidate.targetKey === targetKey &&
        candidate.source === source && candidate.includeRevision === tlAlarmIncludeRevision;
      if (matchesSnapshot(tlAlarmSyncSnapshot)) {
        return;
      }
      if (tlAlarmSyncPending && matchesSnapshot(tlAlarmSyncPending.snapshot)) {
        await tlAlarmSyncPending.promise;
        return;
      }
      const alarms = tlAllEvents(textArea.value).flatMap((ev) =>
        tlAlertMarkers(ev.notes).filter((alert) => !alert.completed).map((alert) => ({
          ...alert,
          id: String(ev.uid) + ':' + alert.markerOffset,
          title: ev.title,
          eventUid: ev.uid,
          src: ev.src || '',
          ro: ev.ro === true,
          date: ev.date
        }))
      );
      const sync = tlAlarmSyncPromise.then(async () => {
        const result = await api.syncAlarms(alarms);
        if (!result || !result.ok) {
          console.error('[calendar-editor] 闹铃清单同步失败:', result && result.error);
          return;
        }
        tlAlarmSyncSnapshot = snapshot;
      });
      tlAlarmSyncPromise = sync.catch((error) => {
        console.error('[calendar-editor] 闹铃清单同步失败:', error);
      });
      const pending = { snapshot, promise: tlAlarmSyncPromise };
      tlAlarmSyncPending = pending;
      await pending.promise;
      if (tlAlarmSyncPending === pending) tlAlarmSyncPending = null;
    }

    function tlAlarmLocalDateTime(timestamp) {
      const date = new Date(timestamp);
      const pad = (value) => String(value).padStart(2, '0');
      return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
        ' ' + pad(date.getHours()) + pad(date.getMinutes());
    }

    function tlAlertLocalDisplayDateTime(timestamp) {
      const date = new Date(timestamp);
      const pad = (value) => String(value).padStart(2, '0');
      return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
        ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
    }

    function tlAppendAlertHistory(notes, markerOffset, note) {
      const text = String(notes || '');
      const lines = text.split('\n');
      const markerLineIndex = text.slice(0, markerOffset).split('\n').length - 1;
      const range = tlGpFenceScan(lines).ranges.find((item) => item.alert && item.start + 1 === markerLineIndex);
      if (!range) return null;
      const table = tlAlertTableInfo(lines, markerLineIndex, range.end);
      if (!table) return null;

      let lineStart = 0;
      for (let i = 0; i < table.endLine; i++) lineStart += lines[i].length + 1;
      const lineEnd = lineStart + lines[table.endLine].length;
      const hasLineEnding = text.charAt(lineEnd) === '\n';
      const insertAt = lineEnd + (hasLineEnding ? 1 : 0);
      const lineEnding = text.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
      const safeNote = String(note || '完成').replace(/[\r\n]+/g, ' ').replace(/\|/g, '\\|').trim() || '完成';
      const row = '| ' + tlAlertLocalDisplayDateTime(Date.now()) + ' | ' + safeNote + ' |';
      return {
        notes: text.slice(0, insertAt) + (hasLineEnding ? row + lineEnding : lineEnding + row) + text.slice(insertAt),
        row
      };
    }

    function tlInsertAlertHistoryRowIntoDraft(draft, marker, row) {
      const text = String(draft || '');
      const lines = text.split('\n');
      const markerLineIndex = lines.findIndex((line) => line.trim() === marker);
      if (markerLineIndex < 1) return null;
      const range = tlGpFenceScan(lines).ranges.find((item) =>
        item.alert && item.start + 1 === markerLineIndex);
      if (!range) return null;
      const table = tlAlertTableInfo(lines, markerLineIndex, range.end);
      if (!table) return null;
      if (lines.slice(table.headerIndex + 2, table.endLine + 1).includes(row)) return text;
      lines.splice(table.endLine + 1, 0, row);
      return lines.join('\n');
    }

    function tlRefreshOpenBlockAfterAlarm(uid, oldMarker, newMarker, historyRow) {
      const target = tlEditBlockTarget;
      const overlay = document.getElementById('tlAddCheckOverlay');
      const input = document.getElementById('tlAddCheckInput');
      if (!target || target.uid !== uid || !overlay || overlay.style.display === 'none' || !input) return;

      const oldValue = String(input.value || '');
      const markerAt = oldValue.indexOf(oldMarker);
      if (newMarker !== oldMarker && markerAt >= 0 &&
          oldValue.indexOf(oldMarker, markerAt + oldMarker.length) < 0) {
        input.value = oldValue.slice(0, markerAt) + newMarker + oldValue.slice(markerAt + oldMarker.length);
        tlSyncGroupUi(input.value);
        return;
      }

      if (historyRow && newMarker === oldMarker) {
        const merged = tlInsertAlertHistoryRowIntoDraft(oldValue, oldMarker, historyRow);
        if (merged !== null) {
          input.value = merged;
          tlSyncGroupUi(input.value);
          return;
        }
      }

      if (tlAddCheckDirty) {
        showToast('提醒记录已写入，但当前区块草稿有未保存修改；请核对后再保存，避免覆盖最新记录', 'danger');
        return;
      }

      const textArea = document.getElementById('taskText');
      const latest = textArea ? tlAllEvents(textArea.value).find((event) => event.uid === uid) : null;
      if (!latest) return;
      const lines = String(latest.notes || '').split('\n');
      if (!(target.start >= 0 && target.end < lines.length)) return;
      input.value = lines.slice(target.start, target.end + 1).join('\n');
      tlSyncGroupUi(input.value);
    }

    async function tlSaveAlarmAction(request) {
      const alarm = request && request.alarm;
      const action = request && request.action;
      if (!alarm || !alarm.eventUid || !alarm.marker || !['snooze', 'complete'].includes(action)) {
        return { ok: false, error: '闹铃资料无效，未修改行程' };
      }
      const textArea = document.getElementById('taskText');
      if (!textArea) return { ok: false, error: '找不到行程编辑器，未修改行程' };
      const latestEvents = tlAllEvents(textArea.value);
      tlCalEvents = latestEvents;
      const ev = latestEvents.find((item) => item.uid === alarm.eventUid);
      if (!ev) return { ok: false, error: '找不到对应行程（可能已删除或切换档案）' };

      const notes = String(ev.notes || '');
      let markerOffset = Number.isInteger(alarm.markerOffset) ? alarm.markerOffset : -1;
      if (notes.slice(markerOffset, markerOffset + alarm.marker.length) !== alarm.marker) {
        const foundAt = notes.indexOf(alarm.marker);
        if (foundAt < 0 || notes.indexOf(alarm.marker, foundAt + alarm.marker.length) >= 0) {
          return { ok: false, error: '提醒标记已被修改或重复，未写入以避免改错内容' };
        }
        markerOffset = foundAt;
      }
      const parsed = alarm.marker.match(/^\[\[alert:([\s\S]*?):((?:\d{4}-\d{2}-\d{2} \d{4})|(?:anniversary\s+\d{4}-\d{2}-\d{2}\s+\d{4})|(?:everyday\s+\d{4})|(?:w[1-7]\s*-\s*w[1-7]\s+\d{4})|(?:w[1-7](?:\s*,\s*w[1-7])+\s+\d{4}))\s*:\s*([1-9]\d*)\s*(m|h|d)(?:\s*:\s*([^\]]*))?\]\]$/i);
      if (!parsed) return { ok: false, error: '提醒标记格式无效，未修改行程' };
      let nextMarker;
      let newNotes;
      let historyRow = '';
      const isRecurring = tlAlertDateTime(parsed[2]) === null;
      if (isRecurring) {
        const currentMarker = tlAlertMarkers(notes).find((item) =>
          item.markerOffset === markerOffset && item.marker === alarm.marker && item.recurring);
        if (!currentMarker) return { ok: false, error: '循环提醒围栏或记录表格已失效，未修改行程' };
        if (action === 'snooze') return { ok: true };
        const history = tlAppendAlertHistory(notes, markerOffset, request.note);
        if (history === null) return { ok: false, error: '找不到循环提醒的记录表格，未修改行程' };
        nextMarker = alarm.marker;
        newNotes = history.notes;
        historyRow = history.row;
      } else if (action === 'complete') {
        nextMarker = '[[alert:' + parsed[1] + ':' + parsed[2] + ':' + parsed[3] + parsed[4] + ':是]]';
      } else {
        const intervalMs = tlAlertInterval(parsed[3] + parsed[4]);
        const nextAt = Math.ceil((Date.now() + intervalMs) / 60000) * 60000;
        nextMarker = '[[alert:' + parsed[1] + ':' + tlAlarmLocalDateTime(nextAt) + ':' +
          parsed[3] + parsed[4] + ':否]]';
      }
      if (!isRecurring) {
        newNotes = notes.slice(0, markerOffset) + nextMarker + notes.slice(markerOffset + alarm.marker.length);
      }

      if (ev.ro) {
        const result = await tlSaveIncludedEventNotes(ev.uid, newNotes, ev.src);
        if (!result || !result.ok) return { ok: false, error: result && result.error ? result.error : '写入来源文件失败' };
      } else {
        const content = String(textArea.value || '');
        const starts = [];
        const header = /^##[ \t]*EVENT(?:\([^)]*\))?[ \t]*$/gm;
        let match;
        while ((match = header.exec(content))) starts.push({ start: match.index, endHeader: header.lastIndex });
        const eventIndexMatch = String(ev.uid).match(/^evp(\d+)$/);
        const eventIndex = eventIndexMatch ? Number(eventIndexMatch[1]) : -1;
        const matchingStart = starts.findIndex((item, index) => {
          if (index + 1 !== eventIndex) return false;
          const end = index + 1 < starts.length ? starts[index + 1].start : content.length;
          const nextHeading = content.slice(item.endHeader, end).search(/^##[ \t]/m);
          const blockEnd = nextHeading >= 0 ? item.endHeader + nextHeading : end;
          const block = tlParseBlock(content.slice(item.endHeader, blockEnd), eventIndex);
          return block && block.title === ev.title && block.date === ev.date;
        });
        if (matchingStart < 0) return { ok: false, error: '无法安全定位行程区块，未写入' };
        const item = starts[matchingStart];
        let end = matchingStart + 1 < starts.length ? starts[matchingStart + 1].start : content.length;
        const nextHeading = content.slice(item.endHeader, end).search(/^##[ \t]/m);
        if (nextHeading >= 0) end = item.endHeader + nextHeading;
        const updatedBlock = tlReplaceRemarkInBlock(content.slice(item.endHeader, end), newNotes);
        textArea.value = content.slice(0, item.endHeader) + updatedBlock + content.slice(end);
        try {
          const saved = typeof saveTask === 'function' ? await saveTask(false, true, true) : false;
          if (!saved) throw new Error('保存行程失败');
        } catch (error) {
          textArea.value = content;
          return { ok: false, error: error.message || String(error) };
        }
        if (typeof autoGrowTextarea === 'function') autoGrowTextarea(textArea);
        if (typeof tlRenderEventsContent === 'function') tlRenderEventsContent();
      }

      tlRefreshOpenBlockAfterAlarm(ev.uid, alarm.marker, nextMarker, historyRow);
      if (typeof tlPushStickyRefreshes === 'function') tlPushStickyRefreshes(true);
      await tlSyncAlarms();
      return { ok: true };
    }

    if (window.electronAPI && window.electronAPI.onAlarmActionRequest) {
      window.electronAPI.onAlarmActionRequest(async (request) => {
        let result;
        try { result = await tlSaveAlarmAction(request); }
        catch (error) {
          console.error('[calendar-editor] 处理闹铃操作失败:', error);
          result = { ok: false, error: error.message || String(error) };
        }
        if (request && request.requestId && window.electronAPI.respondToAlarmAction) {
          try {
            const response = await window.electronAPI.respondToAlarmAction(request.requestId, result);
            if (!response || !response.ok) console.error('[calendar-editor] 回传闹铃操作结果失败:', response && response.error);
          } catch (error) {
            console.error('[calendar-editor] 回传闹铃操作结果失败:', error);
          }
        }
      });
    }
    if (window.electronAPI && window.electronAPI.syncAlarms) {
      setTimeout(tlSyncAlarms, 1000);
    }

    function tlAllHolidays(md) { return (tlParseHolidays(md) || []).concat(tlIncludedHolidays || []); }
    function tlAllDiaries(md) {
      if (!TL_DIARY_FEATURE_ENABLED) return [];
      return (tlParseDiaries(md) || []).concat(tlIncludedDiaries || []);
    }
    // 📎 加载同目录 calendar-*.md（结构与 calendar.md 相同：EVENT / HOLIDAY / DIARY）并解析为只读数据：
    //   - 外部文件模式：目录 = externalFilePath 所在目录，读取走 readFileByPath
    //   - 内部 md 模式：目录 = TODO_DATA_DIR（getTodoDataDir），读取走 readMdFile
    // 📎 include 载入的「可等待句柄」：tlRefreshIncludedEvents 本身是异步且原本是「发射后不管」，
    //    于是开便利贴时草稿档（calendar-event-draft.md）里的行程还没合并进来 →
    //    便利贴页次少算（实测：9 张 vs 实际 12 张，差的正是草稿档那 3 张）。
    //    现在所有调用点走 tlKickIncludeRefresh()，需要「拿到完整清单」的地方先 await tlEnsureIncludesLoaded()。
    let tlIncludeReady = Promise.resolve();
    function tlKickIncludeRefresh() {
      tlIncludeReady = tlRefreshIncludedEvents().catch(() => {});
      return tlIncludeReady;
    }
    async function tlEnsureIncludesLoaded() {
      try { await tlIncludeReady; } catch (e) {}
      return tlIncludeReady;
    }
    async function tlRefreshIncludedEvents() {
      if (!isCalendarMdDoc()) { tlIncludedEvents = []; tlIncludedHolidays = []; tlIncludedDiaries = []; tlIncludedFiles = []; return; }
      const api = window.electronAPI || {};
      try {
        let dir = null, isExt = false;
        const t = currentFileTarget();
        if (t && t.kind === 'ext' && t.path) {
          dir = String(t.path).replace(/[\\/][^\\/]*$/, '');
          isExt = true;
        } else if (api.getTodoDataDir) {
          const r = await api.getTodoDataDir();
          dir = (r && r.data) ? String(r.data) : null;
        }
        if (!dir || !api.listAllFilesInDir) {
          tlIncludedEvents = []; tlIncludedHolidays = []; tlIncludedDiaries = []; tlIncludedFiles = [];
          tlAlarmIncludeRevision++;
          await tlSyncAlarms();
          return;
        }
        const ls = await api.listAllFilesInDir(dir);
        const items = (((ls && ls.data) || []).map((it) => ({ name: it && it.name, size: (it && it.size) || 0 })))
          .filter((it) => it.name && /^calendar-.+\.md$/i.test(it.name) && it.name.toLowerCase() !== 'calendar.md')
          .sort((a, b) => String(a.name).localeCompare(String(b.name)));
        const names = items.map((it) => it.name);
        // 📎 勾选过滤：只加载 INCLUDE 区块里标记为 '+' 的文件；区块缺失则默认全部加载
        const sel = tlParseIncludeSel(document.getElementById('taskText').value, names);
        tlIncludedFiles = items.slice(); // 📎 弹窗展示用「全部」文件（含未勾选），不只是已加载的
        const merged = [], mergedHolidays = [], mergedDiaries = [];
        for (let i = 0; i < names.length; i++) {
          const name = names[i];
          if (!sel.has(name)) continue; // 📎 未勾选 → 跳过（动态释放）
          let content = '';
          if (isExt) {
            if (api.readFileByPath) {
              const rr = await api.readFileByPath(dir + '/' + name);
              content = (rr && rr.success) ? (rr.content || '') : '';
            }
          } else if (api.readMdFile) {
            const rr = await api.readMdFile(name.replace(/\.md$/i, ''));
            content = (rr && rr.success) ? (rr.content || '') : '';
          }
          tlParseEvents(content).forEach((ev, j) => {
            ev.ro = true;
            ev.src = name;
            ev.uid = 'ro-' + i + '-' + j + '-' + ev.uid;   // 全局唯一，避免与 calendar.md 的 evpN 冲突
            merged.push(ev);
          });
          tlParseHolidays(content).forEach((h, j) => { h.ro = true; h.src = name; h.uid = 'ro-' + i + '-' + j + '-h-' + h.uid; mergedHolidays.push(h); });
          if (TL_DIARY_FEATURE_ENABLED) {
            tlParseDiaries(content).forEach((d) => { d.ro = true; d.src = name; mergedDiaries.push(d); });
          }
        }
        tlIncludedEvents = merged;
        tlIncludedHolidays = mergedHolidays;
        tlIncludedDiaries = mergedDiaries;
      } catch (e) {
        tlIncludedEvents = []; tlIncludedHolidays = []; tlIncludedDiaries = []; tlIncludedFiles = [];
      }
      tlAlarmIncludeRevision++;
      await tlSyncAlarms();
      if (calEventsView) {
        tlRenderEventsContent();
        // 📎 include 加载是启动最后一步：其重渲（无「今天」pending）会把提前滚好的位置还原；
        //    故在此「最后一次启动渲染」之后再自动按一次「今天」按钮，确保滚动真正生效并留下。
        tlTriggerStartupToday();
      }
      // 🆕 include 合并完 → 便利贴集合可能变大（草稿档的行程也带便利贴）：必须重算并推给主进程，
      //    否则翻页窗/翻页清单停在「开窗那一刻」的张数（实测少 3 张，正是草稿档那 3 张）
      if (typeof tlUpdateStickyBadge === 'function') tlUpdateStickyBadge();
      if (typeof tlPushStickyRefreshes === 'function') tlPushStickyRefreshes();
    }

    // ===== 📎 INCLUDE 外部文件「就地回写」（草稿便利贴等只读包含行程的编辑落盘）=====
    //   设计原则：
    //     ① 目录规则与 tlRefreshIncludedEvents 完全一致（外部文件模式＝所在目录；内部 md 模式＝TODO_DATA_DIR），
    //        不新增第二套路径推导；
    //     ② 只替换目标区块的 Remark 内容，其余字段（含本程式不认识的字段）原样保留 → 不会因为
    //        「整块重新序列化」把用户手写的东西冲掉；
    //     ③ 永远写「来源文件」（ev.src），绝不写 calendar.md；
    //     ④ 写完立刻重载 INCLUDE 并重绘，便利贴 / 日历一起刷新。
    async function tlIncludeFileTarget(name) {
      const api = window.electronAPI || {};
      const fileName = String(name || '').trim();
      if (!fileName) return null;
      let dir = null, isExt = false;
      const t = currentFileTarget();
      if (t && t.kind === 'ext' && t.path) {
        dir = String(t.path).replace(/[\\/][^\\/]*$/, '');
        isExt = true;
      } else if (api.getTodoDataDir) {
        const r = await api.getTodoDataDir();
        dir = (r && r.data) ? String(r.data) : null;
      }
      if (!dir) return null;
      const abs = dir + '/' + fileName;
      const mdId = fileName.replace(/\.md$/i, '');
      return {
        abs,
        async read() {
          if (isExt) {
            const rr = api.readFileByPath ? await api.readFileByPath(abs) : null;
            return (rr && rr.success) ? (rr.content || '') : null;
          }
          const rr = api.readMdFile ? await api.readMdFile(mdId) : null;
          return (rr && rr.success) ? (rr.content || '') : null;
        },
        async write(content) {
          if (isExt) {
            if (!api.saveFileByPath) throw new Error('缺少写入外部文件的接口');
            const r = await api.saveFileByPath(abs, content);
            if (r && r.success === false) throw new Error(r.error || '写入失败');
            return;
          }
          if (!api.saveMdFile) throw new Error('缺少写入 MD 文件的接口');
          const r = await api.saveMdFile(mdId, content);
          if (r && r.success === false) throw new Error(r.error || '写入失败');
        }
      };
    }
    // 只替换 blockText 里的 `- Remark:` 围栏正文；没有 Remark 字段时在原位补一个
    function tlReplaceRemarkInBlock(blockText, notes) {
      const nl = '\n';
      const lines = String(blockText == null ? '' : blockText).replace(/\r\n/g, nl).split(nl);
      const newNotes = String(notes == null ? '' : notes);
      const fence = tlRemarkFence(newNotes);
      const repl = [fence].concat(newNotes === '' ? [''] : newNotes.split(nl)).concat([fence]);
      const ri = lines.findIndex((l) => /^-[ \t]*Remark:/.test(l));
      if (ri < 0) {
        // 没有 Remark 字段：插到区块末尾（保持块尾空行不变）
        let at = lines.length;
        while (at > 0 && lines[at - 1].trim() === '') at--;
        return lines.slice(0, at).concat(['- Remark:'], repl, lines.slice(at)).join(nl);
      }
      // 找围栏正文范围：`- Remark:` 下一行起是开启围栏
      let end = ri + 1;
      const open = (lines[ri + 1] || '').match(/^(`{3,})[ \t]*$/);
      if (open) {
        const closeRe = new RegExp('^`{' + open[1].length + ',}[ \\t]*$');
        let k = ri + 2;
        while (k < lines.length && !closeRe.test(lines[k])) k++;
        end = Math.min(k + 1, lines.length);
      }
      return lines.slice(0, ri + 1).concat(repl, lines.slice(end)).join(nl);
    }
    // 便利贴「编辑回写」：把 notes 写入该行程的来源 include 文件（不碰 calendar.md）
    //   定位顺序：key 里的区块序号（ro-<文件序号>-<区块序号>-evp<N>）→ 标题+日期唯一匹配
    async function tlSaveIncludedEventNotes(key, notes, srcName, idx) {
      const target = (tlCalEvents || []).find((e) => e.uid === key);
      const name = String(srcName || (target && target.src) || '').trim();
      if (!name) return { ok: false, error: '找不到该行程的来源文件' };
      const io = await tlIncludeFileTarget(name);
      if (!io) return { ok: false, error: '无法定位所在目录（请确认 Calendar 已打开）' };
      let content = null;
      try { content = await io.read(); } catch (e) { return { ok: false, error: '读取 ' + name + ' 失败：' + (e.message || e) }; }
      if (content == null) return { ok: false, error: '读取 ' + name + ' 失败' };
      const events = tlParseEvents(content);
      const same = (ev) => !!(ev && target && String(ev.title || '') === String(target.title || '') &&
        String(ev.date || '') === String(target.date || ''));
      const idxFromKey = (String(key || '').match(/^ro-\d+-(\d+)-/) || [])[1];
      let index = (idxFromKey === undefined) ? -1 : (+idxFromKey);
      // 有当前事件就核对「标题+日期」防止文件变动后错位；拿不到当前事件时退回 key 里的区块序号
      if (target) {
        if (!(index >= 0 && same(events[index]))) index = events.findIndex(same);
      } else if (!(index >= 0 && index < events.length)) {
        index = -1;
      }
      if (!(index >= 0 && events[index])) {
        return { ok: false, error: '在 ' + name + ' 中找不到该行程（文件可能已被外部修改，请刷新后重试）' };
      }
      // 取出该区块原文：先列出所有 ## EVENT 标题位置，但只保留「有标题」的块来对齐 parsed index
      //   —— tlParseEvents 会跳过无标题块（如新建档案骨架遗留的空 ## EVENT 占位），
      //      因此 parsed index 与「原始标题 index」在有空占位块时会错位；按标题块对齐才安全。
      const re = /^##[ \t]*EVENT(?:\([^)]*\))?[ \t]*$/gm;
      const allStarts = [];
      let m;
      while ((m = re.exec(content))) allStarts.push(m.index);
      const blockEndAt = (s) => {
        const nr = content.slice(s + 1).search(/^##[ \t]/m);
        return nr >= 0 ? s + 1 + nr : content.length;
      };
      // 与 tlParseEvents/tlParseBlock 同一口径判定「有标题」：- title: `非空`
      const titledStarts = allStarts.filter((s) => {
        const tm = content.slice(s, blockEndAt(s)).match(/- title: `([^`]*)`/);
        return !!tm && tm[1].length > 0;
      });
      // 安全阀：有标题的区块数必须与解析出的条目数一致（解析口径若变动 → 序号可能错位 → 宁可拒写）
      if (titledStarts.length !== events.length) {
        return { ok: false, error: name + ' 中 EVENT 区块无法安全定位，已取消写入' };
      }
      const s = titledStarts[index];
      const e = blockEndAt(s);
      const blockText = content.slice(s, e);
      const newBlock = tlReplaceRemarkInBlock(blockText, notes);
      // 就地替换 [s, e)（不走 tlSpliceEventBlockText：它按原始标题 index 取块，遇空占位块会写错位置）
      const body = String(newBlock || '').replace(/\n+$/, '') + '\n';
      const tail = content.slice(e);
      const next = content.slice(0, s) + body + (tail ? (tail.startsWith('\n') ? tail : '\n' + tail) : '');
      if (next === content) return { ok: true, file: name, unchanged: true };
      try { await io.write(next); } catch (err) { return { ok: false, error: '写入 ' + name + ' 失败：' + (err.message || err) }; }
      // 只同步内存里的这一条（不重跑 tlRefreshIncludedEvents：那是启动/切换文件用的，
      // 收尾会按一次「今天」而把用户正在看的滚动位置拉走）
      const mem = (tlCalEvents || []).find((e) => e.uid === key);
      if (mem) mem.notes = String(notes == null ? '' : notes);
      tlAlarmIncludeRevision++;
      await tlSyncAlarms();
      // 与主档 tlOnStickyEdit 同口径：回包前不重建整张事件视图（实测 ~3.3s），由 2.5s debounce 补绘统一收口
      if (typeof tlScheduleStickyRerender === 'function') tlScheduleStickyRerender();
      else if (typeof tlRenderEventsContent === 'function') tlRenderEventsContent();
      // 快推单贴与全量 refs（含自订 VIEW 投影贴重算）一并延后到空闲并合并连续编辑
      const editedEv = mem || events[index];
      if (editedEv) editedEv.notes = String(notes == null ? '' : notes);
      tlSchedulePushStickyRefreshes(false, editedEv, idx);
      return { ok: true, file: name };
    }

    // ===== 🆕 在 INCLUDE 来源档中「新建行程」=====
    //   与上面的 Remark 回写同一套路径（tlIncludeFileTarget），差别只在**只追加、不重写**：
    //     ① 追加不需要「按块序号定位」，因此不受「缺 title 的 EVENT 块」影响（那类安全阀只服务于整块替换）；
    //     ② 绝不重画整份文件 → 用户手写的未知字段、段落顺序、缩进全部原样保留；
    //     ③ 插入点＝最后一个 EVENT 块的结尾（＝下一个 ## 级标题之前），没有 EVENT 块时插在 ## TAGS / ## INCLUDE /
    //        ## HOLIDAY / ## DIARY 这些 meta 块之前——直接 append 到文件末尾会掉进 meta 区块里。
    function tlInsertEventBlockText(content, blockText) {
      const text = String(content == null ? '' : content).replace(/\r\n/g, '\n');
      const block = String(blockText || '').replace(/\n+$/, '') + '\n';
      const re = /^##[ \t]*EVENT(?:\([^)]*\))?[ \t]*$/gm;
      let last = -1, m;
      while ((m = re.exec(text))) last = m.index;
      // 统一收口：head 保留原文（去掉尾部空白）＋ 空行 ＋ block ＋ tail（保持与原文件之间的分隔）
      const join = (head, tail) => {
        const h = head.replace(/\s*$/, '');
        const t = tail.replace(/^\s*/, '');
        return (h ? h + '\n\n' : '') + block + (t ? '\n' + t : '');
      };
      if (last < 0) {
        // 没有任何 EVENT 块：插到 meta 块之前；连 meta 块都没有 → 追加到文件末尾
        const cut = text.search(/^##[ \t]*(TAGS|INCLUDE|HOLIDAY|DIARY)[ \t]*$/m);
        if (cut < 0) return join(text, '');
        return join(text.slice(0, cut), text.slice(cut));
      }
      const nextRel = text.slice(last + 1).search(/^##[ \t]/m);
      const end = nextRel >= 0 ? last + 1 + nextRel : text.length;
      return join(text.slice(0, end), text.slice(end));
    }
    // 把一个行程块追加进指定 include 档（立即落盘）。返回 { ok, error?, file? }
    async function tlAppendEventToIncludeFile(name, ev) {
      const fileName = String(name || '').trim();
      if (!fileName) return { ok: false, error: '未指定写入文件' };
      const io = await tlIncludeFileTarget(fileName);
      if (!io) return { ok: false, error: '无法定位所在目录（请确认 Calendar 已打开）' };
      let content = null;
      try { content = await io.read(); } catch (e) { return { ok: false, error: '读取 ' + fileName + ' 失败：' + (e.message || e) }; }
      // 读不到（文件不存在／刚被外部删除）→ 当成空档新建，但不覆写任何已存在的内容
      if (content == null) content = '';
      const next = tlInsertEventBlockText(content, tlEventToMarkdown(ev));
      if (next === content) return { ok: true, file: fileName, unchanged: true };
      try { await io.write(next); } catch (err) { return { ok: false, error: '写入 ' + fileName + ' 失败：' + (err.message || err) }; }
      return { ok: true, file: fileName };
    }
    // ===== 🗑 从 md 内容里「外科手术式」删除一个行程块（新建的逆操作）=====
    //   设计原则与 tlInsertEventBlockText 一致：只摘掉目标块，其余内容（含未知字段、
    //   段落顺序、缩进）逐字节保留；绝不用「整份重新序列化」的方式删。
    //   块定位＝与解析器同一真相：对每个 ## EVENT 块跑 tlParseEvents，比 title+date。
    //   多条同名同日 → 删最后一个（与「新建追加在末尾」互为镜像）。
    //   返回删除后的全文；找不到匹配块返回 null（调用方据此报错，不静默）。
    function tlRemoveEventBlockText(content, ev) {
      const text = String(content == null ? '' : content).replace(/\r\n/g, '\n');
      const title = String((ev && ev.title) || '');
      const date = String((ev && ev.date) || '');
      // 收集所有 EVENT 块头位置（含 EVENT(REPEAT)），块尾＝下一个 ## 级标题
      const heads = [];
      const re = /^##[ \t]*EVENT(?:\([^)]*\))?[ \t]*$/gm;
      let m;
      while ((m = re.exec(text))) heads.push(m.index);
      let hitStart = -1, hitEnd = -1;
      for (let i = heads.length - 1; i >= 0; i--) {
        const start = heads[i];
        const nextRel = text.slice(start + 1).search(/^##[ \t]/m);
        const end = nextRel >= 0 ? start + 1 + nextRel : text.length;
        const parsed = tlParseEvents(text.slice(start, end)) || [];
        const strict = parsed.filter((p) => String(p.title || '') === title && String(p.date || '') === date);
        const loose = parsed.filter((p) => String(p.title || '') === title);
        if ((strict.length ? strict : loose).length) { hitStart = start; hitEnd = end; break; }
      }
      if (hitStart < 0) return null;
      const head = text.slice(0, hitStart).replace(/\s*$/, '');
      const tail = text.slice(hitEnd).replace(/^\s*/, '');
      // 拼接规则与 tlInsertEventBlockText 的 join 镜像：head／tail 之间恰好一个空行；
      // 块是最后一块时收掉多余空行（非空结果保留恰好一个结尾换行）
      const out = (head ? head + '\n\n' : '') + tail;
      return out ? out.replace(/\s*$/, '\n') : out;
    }
    // 从指定 include 档删除一个行程块（立即落盘）。返回 { ok, error?, file? }
    async function tlRemoveEventFromIncludeFile(name, ev) {
      const fileName = String(name || '').trim();
      if (!fileName) return { ok: false, error: '未指定要删除的来源文件' };
      const io = await tlIncludeFileTarget(fileName);
      if (!io) return { ok: false, error: '无法定位所在目录（请确认 Calendar 已打开）' };
      let content = null;
      try { content = await io.read(); } catch (e) { return { ok: false, error: '读取 ' + fileName + ' 失败：' + (e.message || e) }; }
      if (content == null) return { ok: false, error: '读取 ' + fileName + ' 失败：文件不存在' };
      const next = tlRemoveEventBlockText(content, ev);
      if (next === null) return { ok: false, error: '在 ' + fileName + ' 中没有找到可删除的行程块' };
      try { await io.write(next); } catch (err) { return { ok: false, error: '写入 ' + fileName + ' 失败：' + (err.message || err) }; }
      return { ok: true, file: fileName };
    }
    // 刷新后 uid 由文件位置重建（ro-<文件序>-<块序>-evpN），只能按 来源档+标题+日期 反查刚写入的那条。
    //   多个同名同日 → 取最后一个（刚追加在文件末尾，序号最大）
    //   ⚠️ 两级匹配：先「来源档＋标题＋日期」（同名同日取最后一条 ＝ 刚追加的那条），
    //      匹配不到再退「来源档＋标题」——序列化/解析对日期的规范化一旦不一致（空日期、补零差异），
    //      严格匹配会返回 '' → 便利贴建出来了但翻页跳不到（症状：新建没反应、页面不动）。
    function tlFindIncludedEventKey(src, title, date) {
      const bySrc = (tlIncludedEvents || []).filter((e) => e.src === src &&
        String(e.title || '') === String(title || ''));
      const strict = bySrc.filter((e) => String(e.date || '') === String(date || ''));
      const hit = (strict.length ? strict : bySrc).pop();
      return hit ? hit.uid : '';
    }
    // 写入后把刚落盘的那条「定位一下」。
    // 与 tlJumpToEventCore 的区别：当前视图没显示这条时**静默跳过**（不是错误，不要弹 toast 打断）。
    function tlFlashIncludedEvent(target, ev) {
      try {
        const uid = tlFindIncludedEventKey(target, ev.title, ev.date);
        if (!uid) return;
        const el = document.querySelector('[data-uid="' + uid + '"]');
        if (!el || !el.offsetParent) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.remove('tl-jump-flash');
        void el.offsetWidth;
        el.classList.add('tl-jump-flash');
        setTimeout(() => el.classList.remove('tl-jump-flash'), 5200);
      } catch (e) { /* 定位失败不影响写入结果 */ }
    }

    // 写入目标下拉：'' = 主文件；其余 = 同目录 calendar-*.md（含未勾选的：写进去后勾选即可见）
    function tlEvTargetOptions() {
      const names = (tlIncludedFiles || []).map((f) => f.name).filter(Boolean);
      return [''].concat(names);
    }
    // 某个 include 档是否已进入清单（宿主 index.html 用它决定「先补一次刷新」；避免外部直接读 tlIncludedFiles 的 TDZ 风险）
    function tlHasIncludeFile(name) {
      const n = String(name || '');
      return !!n && (tlIncludedFiles || []).some((f) => f.name === n);
    }
    function tlRenderEvTargetSelect(selected) {
      const sel = document.getElementById('tlEvFTarget');
      if (!sel) return;
      const names = tlEvTargetOptions();
      // 目标是 include 档时，即使它本次不在目录清单里（文件刚被外部删/改名）也要保留这一项，避免选项消失后静默改写到主文件
      const cur = String(selected || '');
      if (cur && names.indexOf(cur) < 0) names.push(cur);
      sel.innerHTML = names.map((n) =>
        '<option value="' + tlEscapeHtml(n) + '">' + (n ? tlEscapeHtml(n) : 'calendar.md（主文件）') + '</option>'
      ).join('');
      sel.value = cur;
      tlSyncEvTargetHint();
    }
    function tlSyncEvTargetHint() {
      const sel = document.getElementById('tlEvFTarget');
      const hint = document.getElementById('tlEvFTargetHint');
      if (!sel || !hint) return;
      const v = String(sel.value || '');
      // 变量与下拉保持同步（保存路径以变量为准；编辑既有行程时行已隐藏、恒为 ''）
      tlEvFormTarget = tlEvFormUid ? '' : v;
      const titleEl = document.getElementById('tlEvFormTitle');
      if (titleEl && !tlEvFormUid) titleEl.textContent = v ? ('新增行程 → ' + v) : '新增行程';
      if (!v) {
        hint.textContent = '写入主文件 calendar.md：点「写入编辑内容」先进编辑器缓冲，再按编辑器「保存」才落盘';
        return;
      }
      const loaded = (tlIncludedFiles || []).some((f) => f.name === v);
      const selNames = [];
      try {
        const list = (tlIncludedFiles || []).map((f) => f.name);
        tlParseIncludeSel(document.getElementById('taskText').value, list).forEach((n) => selNames.push(n));
      } catch (e) { /* 解析失败就不提示勾选状态 */ }
      const checked = selNames.indexOf(v) >= 0;
      hint.textContent = '直接追加写入 ' + v + '（点「写入编辑内容」即刻落盘，不经过编辑器缓冲、无需再按「保存」）'
        + (loaded && !checked ? '；该档当前未勾选，勾选后才会显示在行程列表里' : '');
    }
    // 从「📄 Include 清单」某一行发起新建：以该档预填打开新增表单（未勾选则顺手勾上，否则写进去也看不见）
    function tlNewEventInInclude(name) {
      const fileName = String(name || '').trim();
      if (!fileName) return;
      let checked = false;
      try {
        const list = (tlIncludedFiles || []).map((f) => f.name);
        checked = tlParseIncludeSel(document.getElementById('taskText').value, list).has(fileName);
      } catch (e) { checked = false; }
      if (!checked) tlSetInclude(fileName, true);
      const ov = document.getElementById('tlIncludeListOverlay');
      if (ov) ov.style.display = 'none';
      tlOpenEventForm(null, null, { target: fileName });
    }

    // 📂 Include 加载清单：列出同目录被 include 的 calendar-*.md 及其大小
    function tlFormatSize(bytes) {
      const n = Number(bytes) || 0;
      if (n < 1024) return n + ' B';
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
      return (n / (1024 * 1024)).toFixed(1) + ' MB';
    }
    function tlOpenIncludeList() {
      const body = document.getElementById('tlIncludeListBody');
      const fileEl = document.getElementById('tlIncludeListFile');
      const list = tlIncludedFiles || [];
      const sel = tlParseIncludeSel(document.getElementById('taskText').value, list.map((f) => f.name));
      if (fileEl) fileEl.textContent = '已加载 ' + list.filter((f) => sel.has(f.name)).length + ' / 共 ' + list.length + ' 个文件';
      if (!body) return;
      if (!list.length) {
        body.innerHTML = '<div class="tl-include-empty">同目录下没有其他 calendar-*.md 文件</div>';
      } else {
        body.innerHTML = list.map((f) => {
          const on = sel.has(f.name);
          // 🆕 行尾「＋」：直接在该档新建行程（写入位置＝该档，追加落盘）。
          //    结构：div 行 → label（勾选框＋文件名，点名字即切换）＋ 大小 ＋ 独立 button，
          //    避免把 <button> 塞进 <label>（HTML 规范不允许 label 内含其它交互控件，实测虽能跑但键盘/朗读会串）。
          return '<div class="tl-include-item">' +
            '<label class="tl-include-main">' +
            '<input type="checkbox" class="tl-include-check" data-name="' + tlEscapeHtml(f.name) + '"' + (on ? ' checked' : '') + '>' +
            '<span class="fname">' + tlEscapeHtml(f.name) + '</span></label>' +
            '<span class="fsize">' + tlFormatSize(f.size) + '</span>' +
            '<button type="button" class="tl-include-add" data-name="' + tlEscapeHtml(f.name) + '" title="在此文件中新建行程（新建便利贴）">＋</button>' +
            '</div>';
        }).join('');
      }
      // 📎 绑定一次：行内 checkbox 勾选变化 → 立即写入 calendar.md 并动态重新加载
      if (!tlIncludeListBound && body) {
        body.addEventListener('change', (e) => {
          const cb = e.target.closest('.tl-include-check');
          if (!cb) return;
          tlSetInclude(cb.getAttribute('data-name'), cb.checked);
        });
        body.addEventListener('click', (e) => {
          const btn = e.target.closest('.tl-include-add');
          if (!btn) return;
          e.preventDefault();
          e.stopPropagation();
          tlNewEventInInclude(btn.getAttribute('data-name'));
        });
        tlIncludeListBound = true;
      }
      const ov = document.getElementById('tlIncludeListOverlay');
      if (ov) ov.style.display = 'flex';
    }
    // 📎 勾选/取消勾选某个 include 文件：写回 ## INCLUDE 区块 → 立即持久化 → 立即动态重载（加载/释放）
    function tlSetInclude(name, on) {
      const names = (tlIncludedFiles || []).map((f) => f.name);
      if (!names.includes(name)) return;
      const sel = tlParseIncludeSel(document.getElementById('taskText').value, names);
      if (on) sel.add(name); else sel.delete(name);
      const list = names.map((n) => ({ name: n, on: sel.has(n) }));
      tlWriteIncludeBlock(list);
      // 立即落盘（含外部文件模式）：写回 calendar.md，供下次启动按勾选加载 + 跨设备同步
      if (typeof saveTask === 'function') { try { saveTask(false, true); } catch (e) {} }
      // 立即动态重载：勾选→出现，取消→释放，无需重开文件
      tlKickIncludeRefresh();
      // 刷新弹窗计数（列表本身状态已由 checkbox 反映）
      const fileEl = document.getElementById('tlIncludeListFile');
      if (fileEl) fileEl.textContent = '已加载 ' + list.filter((it) => it.on).length + ' / 共 ' + list.length + ' 个文件';
    }

    function tlOpenCalendarHistorySplit() {
      if (!tlIsMainCalendarFile()) {
        showToast('「calendar.md 拆分」只能在主档 calendar.md 中使用。', 'danger');
        return;
      }
      const dateInput = document.getElementById('tlHistorySplitDate');
      const overlay = document.getElementById('tlHistorySplitOverlay');
      if (!dateInput || !overlay) return;
      dateInput.value = tlFmtDate(new Date());
      overlay.style.display = 'flex';
      tlUpdateCalendarHistorySplitPreview();
      dateInput.focus();
    }

    function tlCloseCalendarHistorySplit(force = false) {
      const overlay = document.getElementById('tlHistorySplitOverlay');
      if (overlay && (force || !tlHistorySplitBusy)) overlay.style.display = 'none';
    }

    function tlUpdateCalendarHistorySplitPreview() {
      const dateInput = document.getElementById('tlHistorySplitDate');
      const list = document.getElementById('tlHistorySplitPreview');
      if (!dateInput || !list) return;

      const cutoff = dateInput.value;
      tlHistorySplitCandidates = tlHistoryIsIsoDate(cutoff)
        ? tlHistoryEligibleSections(document.getElementById('taskText').value, cutoff)
        : [];
      list.replaceChildren();
      tlHistorySplitCandidates.forEach(({ event }, index) => {
        const item = document.createElement('li');
        item.className = 'tl-history-split-item';
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = true;
        checkbox.dataset.historySplitIndex = String(index);
        checkbox.setAttribute('aria-label', `${event.done ? '已完成' : '未完成'}：${event.date} ${event.title}`);
        checkbox.addEventListener('change', tlUpdateCalendarHistorySplitSelection);
        const status = document.createElement('span');
        status.className = `tl-history-split-status ${event.done ? 'is-done' : 'is-undone'}`;
        status.textContent = event.done ? '已完成' : '未完成';
        const text = document.createElement('span');
        text.className = 'tl-history-split-event';
        text.textContent = `${event.date}  ${event.title}`;
        label.append(checkbox, status, text);
        item.appendChild(label);
        list.appendChild(item);
      });
      dateInput.disabled = tlHistorySplitBusy;
      tlUpdateCalendarHistorySplitSelection();
    }

    function tlSelectedCalendarHistorySections() {
      const list = document.getElementById('tlHistorySplitPreview');
      if (!list) return [];
      return Array.from(list.querySelectorAll('input[data-history-split-index]:checked'))
        .map((checkbox) => tlHistorySplitCandidates[Number(checkbox.dataset.historySplitIndex)])
        .filter(Boolean);
    }

    function tlUpdateCalendarHistorySplitSelection() {
      const dateInput = document.getElementById('tlHistorySplitDate');
      const summary = document.getElementById('tlHistorySplitSummary');
      const list = document.getElementById('tlHistorySplitPreview');
      const splitButton = document.getElementById('tlHistorySplitSubmit');
      if (!dateInput || !summary || !list || !splitButton) return;

      list.querySelectorAll('input[data-history-split-index]').forEach((checkbox) => {
        checkbox.disabled = tlHistorySplitBusy;
      });
      dateInput.disabled = tlHistorySplitBusy;
      const valid = tlHistoryIsIsoDate(dateInput.value);
      const selectedCount = tlSelectedCalendarHistorySections().length;
      const doneCount = tlHistorySplitCandidates.filter(({ event }) => event.done).length;
      const emptyUndoneCount = tlHistorySplitCandidates.filter(({ event }) =>
        !event.done && !String(event.notes || '').trim()
      ).length;
      summary.textContent = !valid
        ? '请选择有效的截止日期。'
        : tlHistorySplitCandidates.length
          ? `符合条件：${tlHistorySplitCandidates.length} 个（${doneCount} 个已完成、${emptyUndoneCount} 个未完成且备注为空）；目前勾选 ${selectedCount} 个。`
          : '没有符合条件的事件。重复事件会留在主档。';
      splitButton.textContent = selectedCount
        ? `拆分 ${selectedCount} 个已勾选项目`
        : tlHistorySplitCandidates.length ? '请勾选要拆分的项目' : '没有符合条件的事件';
      splitButton.disabled = tlHistorySplitBusy || selectedCount === 0;
    }

    async function tlRunCalendarHistorySplit() {
      if (tlHistorySplitBusy) return;
      if (!tlIsMainCalendarFile()) {
        showToast('「calendar.md 拆分」只能在主档 calendar.md 中使用。', 'danger');
        return;
      }
      const textArea = document.getElementById('taskText');
      const cutoff = document.getElementById('tlHistorySplitDate')?.value || '';
      if (!tlHistoryIsIsoDate(cutoff)) {
        showToast('请先选择有效的截止日期。', 'danger');
        return;
      }
      const original = textArea.value;
      const sections = tlSelectedCalendarHistorySections();
      if (!sections.length) {
        showToast(tlHistorySplitCandidates.length
          ? '请至少勾选一个项目；主档未修改。'
          : '没有符合条件的事件，主档未修改。', 'danger');
        return;
      }
      if (typeof saveTask !== 'function') {
        showToast('找不到主档保存功能，拆分已取消。', 'danger');
        return;
      }

      tlHistorySplitBusy = true;
      tlUpdateCalendarHistorySplitSelection();
      const historyName = `calendar-history-${cutoff}.md`;
      let historyCreated = false;
      try {
        const target = await tlIncludeFileTarget(historyName);
        if (!target) throw new Error('无法定位 Calendar 文件所在目录。');
        const api = window.electronAPI || {};
        if (!api.listAllFilesInDir || !api.checkFileExists || !api.createFileByPathIfAbsent) {
          throw new Error('缺少安全建立历史档所需的文件接口，请重新启动应用后再试。');
        }

        const dir = target.abs.replace(/[\\/][^\\/]*$/, '');
        const listing = await api.listAllFilesInDir(dir);
        if (!listing || listing.success !== true) {
          throw new Error((listing && listing.error) || '无法读取 Calendar 文件目录。');
        }
        const existingNames = (listing.data || [])
          .map((item) => item && item.name)
          .filter((name) => name && /^calendar-.+\.md$/i.test(name) && name.toLowerCase() !== 'calendar.md');
        if (existingNames.some((name) => name.toLowerCase() === historyName.toLowerCase())) {
          showToast(`${historyName} 已存在，已取消拆分；不会覆盖现有文件。`, 'danger');
          return;
        }
        const existence = await api.checkFileExists(target.abs);
        if (!existence || existence.success !== true) {
          throw new Error((existence && existence.error) || '无法确认历史档是否已存在。');
        }
        if (existence.exists) {
          showToast(`${historyName} 已存在，已取消拆分；不会覆盖现有文件。`, 'danger');
          return;
        }

        const createResult = await api.createFileByPathIfAbsent(
          target.abs,
          `# Calendar History ${cutoff}\n\n${sections.map((section) => section.raw).join('\n\n')}\n`
        );
        if (!createResult || createResult.success !== true) {
          if (createResult && createResult.code === 'EEXIST') {
            showToast(`${historyName} 已存在，已取消拆分；不会覆盖现有文件。`, 'danger');
            return;
          }
          throw new Error((createResult && createResult.error) || '建立历史档失败。');
        }
        historyCreated = true;

        const allNameSet = new Set(existingNames);
        const includeBlocks = original.split(/^##[ \t]*INCLUDE[ \t]*$/m);
        if (includeBlocks.length > 1) {
          let includeChunk = includeBlocks[1];
          const nextHeading = includeChunk.search(/^##[ \t]/m);
          if (nextHeading >= 0) includeChunk = includeChunk.slice(0, nextHeading);
          includeChunk.split(/\r?\n/).forEach((line) => {
            const include = line.match(/^\s*[+\-]\s+(.+?)\s*$/);
            if (include) allNameSet.add(include[1]);
          });
        }
        allNameSet.add(historyName);
        const allNames = Array.from(allNameSet).sort((a, b) => String(a).localeCompare(String(b)));
        const selectedNames = tlParseIncludeSel(original, existingNames);
        selectedNames.add(historyName);
        const includeList = allNames.map((name) => ({ name, on: selectedNames.has(name) }));
        textArea.value = tlHistoryRemoveSections(original, sections);
        tlWriteIncludeBlock(includeList);
        try {
          const saved = await saveTask(false, true, true);
          if (saved === false) throw new Error('主档保存操作返回失败。');
        } catch (error) {
          throw new Error(`历史档已建立，但主档保存失败。当前编辑内容保留在画面中，请保存主档以完成拆分；请勿重复执行拆分。${error && error.message ? `（${error.message}）` : ''}`);
        }

        tlCloseCalendarHistorySplit(true);
        let includeRefreshError = null;
        try {
          await tlRefreshIncludedEvents();
        } catch (error) {
          includeRefreshError = error;
        }
        const loaded = (tlIncludedFiles || []).some((file) => file.name === historyName) &&
          (tlIncludedEvents || []).filter((event) => event.src === historyName).length === sections.length;
        if (includeRefreshError || !loaded) {
          showToast(`拆分已保存，${historyName} 已加入 Include；但未能确认载入状态，请重新打开 Include 加载清单检查。`, 'danger');
        } else {
          showToast(`拆分完成：${sections.length} 个事件已移入 ${historyName} 并载入 Include。`, 'success');
        }
      } catch (error) {
        console.error('[calendar-editor] calendar.md 拆分失败:', error);
        const detail = error && error.message ? error.message : String(error);
        showToast(historyCreated
          ? `历史档已建立，但拆分未能完整保存。${detail}`
          : `拆分失败，主档未修改。${detail}`, 'danger');
      } finally {
        tlHistorySplitBusy = false;
        tlUpdateCalendarHistorySplitSelection();
      }
    }

    // ========== 📖 Glossary 术语表：收集全部行程（标题＋备注）中的 [[term]]，排序去重展示 ==========
    // 同名 term 只保留「最完整」的一条：5 段 > 4 段 > 3 段 > 2 段 > 1 段；完整度并列时以先出现者为准。
    // 跳过代码围栏（与渲染约定一致）；解析规则共用 tlParseTermToken（dl/cp/cr/裸日期排除）。
    // ⚠️ 权重是「越靠后的栏位越重」（父阶 8 ＞ 发行 4 ＞ 领域 2 ＞ 释义 1），所以完整度只用来决定
    //    「哪一栏的新值值得覆盖旧值」；栏位一律逐格合并（mergeTermFields），否则「只写了父阶」的
    //    一条会整条抹掉别处「释义＋领域＋发行」的内容。
    function tlTermCompleteness(t) {
      return (t.parent ? 8 : 0) + (t.release ? 4 : 0) + (t.domain ? 2 : 0) + (t.def ? 1 : 0);
    }
    // 🆕 2026-11-22 性能：tlCollectTerms 是全量扫描（逐事件逐行＋围栏扫描），而 tlRenderTermDefs
    //   在渲染热路径里每个事件/每个胶囊都会调用它 → 原本每次都全量扫＝O(事件数×行数×调用数)，启动/滚动明显变慢。
    //   改为带缓存：以「事件数组引用 + 内容指纹」为键，同一批数据只扫一次（基准实测 ~90x）。
    //   ⛔ 缓存必须按数据失效：tlCalEvents 每次 tlAllEvents() 都是新数组（引用变），
    //     再叠加指纹防御少数原地修改路径（如 alarm snooze 就地改 notes）。
    let _tlTermsCacheKey = null;
    let _tlTermsCache = null;
    function tlTermsFingerprint() {
      const list = tlCalEvents || [];
      let s = list.length + '#';
      for (let i = 0; i < list.length; i++) {
        const ev = list[i] || {};
        const title = String(ev.title || ''); const notes = String(ev.notes || '');
        // ⛔ 不能只用 length：勾选 - [ ]→- [x] 等原地改同长度会漏失效 → 摘要含头/中/尾字符。
        s += String(ev.uid || '') + ':' + tlFpSample(title) + ':' + tlFpFull(notes) + '|';
      }
      return s;
    }
    // 轻量摘要：短串（≤64）逐字符哈希确保不漏同长度改动；长串等距采样 32 点，成本 O(1)。
    function tlFpSample(str) {
      const n = str.length; if (!n) return '0';
      let h = n;
      if (n <= 64) { for (let i = 0; i < n; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; }
      else { for (let k = 0; k < 32; k++) h = (h * 31 + str.charCodeAt(Math.floor(k * (n - 1) / 31))) >>> 0; }
      return h.toString(36);
    }
    // ★ 2026-12-29：正文 notes 指纹必须扫描全串（FNV-1a 32bit，O(n) 但 100KB < 1ms）。
    //   32 点等距采样在长备注里改一两个字符（如 *在* → *编*）有极高概率全部漏采，
    //   导致 tlStickyNoteRefs 指纹缓存命中旧 HTML → 保存后便利贴仍显示旧指令结果，必须重启才恢复。
    function tlFpFull(str) {
      const s = String(str == null ? '' : str);
      const n = s.length; if (!n) return '0';
      let h = 0x811c9dc5;
      for (let i = 0; i < n; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return n.toString(36) + ':' + h.toString(36);
    }
    function tlCollectTerms() {
      const fp = tlTermsFingerprint();
      if (_tlTermsCacheKey === fp && _tlTermsCache) return _tlTermsCache;
      return (_tlTermsCache = tlCollectTermsUncached()), (_tlTermsCacheKey = fp), _tlTermsCache;
    }
    function tlCollectTermsUncached() {
      const map = new Map();   // 小写 term 为 key（大小写不同视为同一 term）→ { term, def, domain, release, parent, count, srcs }
      // 逐栏位合并：只拿「有值」的一栏去补／覆盖，绝不整条替换。
      //   ⚠️ 父阶权重 8 大于释义＋领域＋发行的 7，若沿用旧的「完整度高就整条覆盖」，
      //      「只写了父阶」的一条会把别处的释义／领域／发行抹掉（术语表内容丢失）。
      //   覆盖方向仍倾向更完整的那条：该栏有新值且新来源完整度更高 → 用新值；否则只在空格时补上。
      const mergeTermFields = (rec, t) => {
        const better = tlTermCompleteness(t) > tlTermCompleteness(rec);
        if (t.def && (better || !rec.def)) rec.def = t.def;
        if (t.domain && (better || !rec.domain)) rec.domain = t.domain;
        if (t.release && (better || !rec.release)) rec.release = t.release;
        if (t.parent && (better || !rec.parent)) rec.parent = t.parent;
      };
      const add = (text, ev) => {
        if (!text) return;
        let inFence = false;
        String(text).split('\n').forEach((line) => {
          if (/^\s*```/.test(line)) { inFence = !inFence; return; }
          if (inFence) return;
          String(line).replace(/\[\[([^\]\n]+)\]\]/g, (m, inner) => {
            const t = tlParseTermToken(inner);
            if (t) {
              const key = t.term.toLowerCase();   // 🆕 大小写不同 → 同一 term
              let rec = map.get(key);
              if (!rec) {
                rec = { term: t.term, def: t.def, domain: t.domain, release: t.release || '', parent: t.parent || '', count: 0, srcs: [] };
                map.set(key, rec);
              }
              rec.count += 1;   // 出现次数＝标题＋备注命中之和（同一事件标题与备注都命中也各计 1）
              // 标签沿用「先出现者」的大小写（稳定可预测），栏位逐格合并（释义/领域/发行/父阶/计数）
              mergeTermFields(rec, t);
              // 🆕 收集使用该 term 的「来源日程事件」（按 uid 去重），供术语表逐一跳转
              if (ev && ev.uid && !rec.srcs.some((s) => s.uid === ev.uid)) {
                rec.srcs.push({ uid: ev.uid, title: ev.title || '', date: ev.date || '' });
              }
            }
            return m;
          });
        });
      };
      (tlCalEvents || []).forEach((ev) => { add(ev.title, ev); add(ev.notes, ev); });
      // 🆕 2026-11-14：额外扫 gp 围栏的 TERM=xxx，把围栏内容当作该 term 的额外说明
      // 格式：{gpX|attrs段|TERM=便利贴} → 围栏内容就是"便利贴"的说明
      (tlCalEvents || []).forEach((ev) => {
        if (!ev || !ev.notes) return;
        const lines = String(ev.notes).split('\n');
        const scan = (typeof tlGpFenceScan === 'function') ? tlGpFenceScan(lines) : { ranges: [] };
        (scan.ranges || []).forEach((r) => {
          if (!r.termName) return;  // 没有 TERM=xxx 的围栏跳过
          const key = r.termName.toLowerCase();
          let rec = map.get(key);
          if (!rec) {
            rec = { term: r.termName, def: '', domain: '', release: '', parent: '', count: 0, srcs: [], fenceDesc: '', fenceEvUids: [], fenceRange: null };
            map.set(key, rec);
          }
          // 🆕 2026-11-22：只要存在 TERM=该名称 的围栏（右上角会显示 TERM 名称胶囊）＝该术语有详细说明。
          //   与围栏内容是否为空无关，供 {list TERM} 在 📖 徽标后加花刮号徽标。
          rec.hasFence = true;
          // 围栏内容：start+1 到 end-1（去掉 open/close 行）
          const fenceContent = lines.slice(r.start + 1, r.end).join('\n').trim();
          if (fenceContent) {
            // 取最完整的（更长的优先）
            if (!rec.fenceDesc || fenceContent.length > rec.fenceDesc.length) {
              rec.fenceDesc = fenceContent;
              rec.fenceEvUids = [ev.uid || ''];
              rec.fenceRange = { ev: ev, start: r.start, end: r.end };
            }
          }
          // 来源事件
          if (ev && ev.uid && !rec.srcs.some((s) => s.uid === ev.uid)) {
            rec.srcs.push({ uid: ev.uid, title: ev.title || '', date: ev.date || '' });
          }
        });
      });
      // 排序：英文/数字开头的术语在前（en 排序），其余按中文拼音（zh-Hans-CN）；ICU 默认会把拉丁字母排在汉字之后，显式分桶修正
      const isAscii = (s) => /^[0-9A-Za-z]/.test(s);
      return Array.from(map.values()).sort((a, b) => {
        const ab = isAscii(a.term), bb = isAscii(b.term);
        if (ab !== bb) return ab ? -1 : 1;
        return a.term.localeCompare(b.term, ab ? 'en' : 'zh-Hans-CN');
      });
    }
    // ===== 🆕 TERM 父階親屬：只取「直接一層」，與標籤樹 tlTagParent／tlTagChildren 同口徑 =====
    //   子＝parent 正好等於它的那些術語；父＝它自己的 parent（一個名字，可能尚未被定義成術語）。
    //   比對一律 toLowerCase（與 tlCollectTerms 的字典 key 同口徑）；回傳值用字典裡的原始字串（先出現者的大小寫）。
    //   每次重算 tlCollectTerms()：右鍵選單要反映「剛編輯完还没开术语表」的最新資料，不吃 tlGlossTerms 快照。
    function tlTermKin(name) {
      const key = String(name == null ? '' : name).trim().toLowerCase();
      if (!key) return { parent: '', children: [] };
      const all = tlCollectTerms();
      const self = all.find((t) => t.term.toLowerCase() === key);
      return {
        parent: (self && self.parent) || '',
        children: all.filter((t) => (t.parent || '').toLowerCase() === key).map((t) => t.term)
      };
    }
    // ===== 🆕 术语表文本搜索：只过滤「本次开窗收集到的」清单，不重算、不写档 =====
    let tlGlossTerms = [];
    // 🆕 父階過濾（右鍵 TERM 膠囊→「顯示子／父節點」）：null＝全部；{ mode:'children'|'parent', name }
    //   與文本搜索並存：先套父階過濾得到 base，再套關鍵詞 AND（搜索只在親屬範圍內筛）。
    let tlGlossKin = null;
    function tlGlossQueryTokens() {
      const el = document.getElementById('tlGlossarySearch');
      return String((el && el.value) || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    }
    function tlGlossHaystack(t) {
      return [t.term, t.def, t.domain, t.release, t.parent]
        .concat((t.srcs || []).map((s) => (s.title || '') + ' ' + (s.date || '')))
        .filter(Boolean).join(' ').toLowerCase();
    }
    // 纯文字命中包 <mark>：先切原始字串再逐段 escape，绝不破坏 HTML 实体／属性
    function tlGlossHl(text, tokens) {
      const s = String(text == null ? '' : text);
      if (!s || !tokens.length) return tlEscapeHtml(s);
      const low = s.toLowerCase();
      const hits = [];
      tokens.forEach((tok) => {
        let from = 0;
        for (;;) {
          const at = low.indexOf(tok, from);
          if (at < 0) break;
          hits.push([at, at + tok.length]);
          from = at + tok.length;
        }
      });
      if (!hits.length) return tlEscapeHtml(s);
      hits.sort((a, b) => a[0] - b[0]);
      const merged = [];
      hits.forEach((h) => {
        const last = merged[merged.length - 1];
        if (last && h[0] <= last[1]) last[1] = Math.max(last[1], h[1]);
        else merged.push(h.slice());
      });
      let out = '', pos = 0;
      merged.forEach((h) => {
        out += tlEscapeHtml(s.slice(pos, h[0])) + '<mark class="tl-gloss-hl">' + tlEscapeHtml(s.slice(h[0], h[1])) + '</mark>';
        pos = h[1];
      });
      return out + tlEscapeHtml(s.slice(pos));
    }
    // 胶囊 HTML（与事件渲染同款标记：.tl-term-cap 金胶囊＋内嵌 .tl-term-domain／.tl-term-release 小胶囊＋釋義 tooltip）
    // tokens 只供搜索高亮，缺省＝原样输出（其它调用点零影响）
    function tlGlossCapHtml(t, tokens) {
      const defMap = tlGetTermDefMap();
      const allDefs = [];
      if (t.def) allDefs.push(t.def);
      const globalDefs = defMap.get(t.term.toLowerCase());
      if (globalDefs) globalDefs.forEach((d) => { if (!allDefs.includes(d)) allDefs.push(d); });
      const tooltip = tlTermTooltip(allDefs, t);
      const hl = tokens || [];
      return '<span class="tl-term"><span class="tl-term-cap"' +
        ' data-term="' + tlEscapeHtml(t.term) + '"' +
        (tooltip ? ' title="' + tlEscapeHtml(tooltip) + '"' : '') + '>' +
        tlGlossHl(t.term, hl) +
        (t.domain ? '<span class="tl-term-domain">' + tlGlossHl(t.domain, hl) + '</span>' : '') +
        (t.release ? '<span class="tl-term-release">' + tlGlossHl(t.release, hl) + '</span>' : '') +
        '</span></span>';
    }
    function tlRenderGlossary() {
      const body = document.getElementById('tlGlossaryBody');
      if (!body) return;
      const input = document.getElementById('tlGlossarySearch');
      const tokens = tlGlossQueryTokens();
      const all = tlGlossTerms;
      const base = tlGlossKinBase(all);
      const shown = tokens.length
        ? base.filter((t) => { const hay = tlGlossHaystack(t); return tokens.every((tok) => hay.includes(tok)); })
        : base;
      tlRenderGlossKinBar(base.length);
      const countEl = document.getElementById('tlGlossarySearchCount');
      if (countEl) countEl.textContent = tokens.length ? (shown.length + ' / ' + all.length) : '';
      const clearEl = document.getElementById('tlGlossarySearchClear');
      if (clearEl) clearEl.hidden = !(input && input.value);
      if (!all.length) {
        body.innerHTML = '<div class="tl-gloss-empty">目前没有任何 [[term]] 术语。<br>语法：<code>[[term:釋義:領域:發行:父阶]]</code>（釋義／領域／發行／父阶皆可省略；發行可记「首发」等创作节点，父阶显示在 tooltip 的「↑ 父阶：」）</div>';
      } else if (tlGlossKin && !base.length) {
        body.innerHTML = '<div class="tl-gloss-empty">' + tlGlossKinEmptyText(all) + '</div>';
      } else if (!shown.length) {
        body.innerHTML = '<div class="tl-gloss-noresult">没有符合「' + tlEscapeHtml(String((input && input.value) || '').trim()) + '」的术语。<br>可试试术语名、释义、领域、发行、父阶或来源行程的关键词。</div>';
      } else {
        body.innerHTML = shown.map((t, i) => {
          // 来源事件 chips：关弹层 → scrollIntoView 居中 → 金色描边闪 5s；标题走 MD 行内渲染，故不注入 <mark>
          const srcHtml = (t.srcs && t.srcs.length)
            ? '<div class="tl-gloss-srcs"><span class="tl-gloss-srcs-label">来源事件：</span>' + t.srcs.map((s) => {
                const srcText = ((s.title || '') + ' ' + (s.date || '')).toLowerCase();
                const hit = tokens.length > 0 && tokens.every((tok) => srcText.includes(tok));
                return '<button type="button" class="tl-gloss-src' + (hit ? ' tl-gloss-src-hit' : '') + '" title="跳转：' + tlEscapeHtml(s.title || '') + (s.date ? '（' + tlEscapeHtml(s.date) + '）' : '') + '" onclick="tlGlossJumpToEvent(\'' + tlEscapeHtml(s.uid) + '\')">' +
                  tlRenderInlineMarkdown(s.title || '(无标题)') +
                  (s.date ? ' <span class="tl-gloss-src-date">' + tlEscapeHtml(s.date) + '</span>' : '') +
                  '</button>';
              }).join('') + '</div>'
            : '';
          // 🆕 gp 围栏额外说明区域
          const fenceHtml = t.fenceDesc
            ? '<div class="tl-gloss-fence" style="margin-top:8px;padding:8px 10px;background:var(--ev-bg-soft,#1f2b3d);border-left:3px solid var(--ev-primary,#3b82f6);border-radius:4px">' +
                '<div class="tl-gloss-fence-head" style="display:flex;align-items:center;gap:6px;margin-bottom:6px">' +
                  '<span style="font-size:11px;color:var(--ev-muted);font-weight:600">📌 围栏说明</span>' +
                  (t.fenceRange && t.fenceRange.ev && t.fenceRange.ev.uid
                    ? '<button type="button" onclick="tlGlossJumpToFence(\'' + tlEscapeHtml(t.fenceRange.ev.uid) + '\',' + t.fenceRange.start + ',' + t.fenceRange.end + ')" style="font-size:11px;background:var(--ev-primary);color:#fff;border:none;border-radius:3px;padding:2px 8px;cursor:pointer">定位到围栏</button>'
                    : '') +
                '</div>' +
                '<div class="tl-gloss-fence-body" style="font-size:12px;color:var(--ev-text);white-space:pre-wrap;max-height:160px;overflow:auto">' + tlGlossHl(t.fenceDesc, tokens) + '</div>' +
              '</div>'
            : (tlGlossKin && tlGlossKin.mode === 'detail'
                ? '<div style="margin-top:8px"><span class="tl-gloss-nodef">没有找到 TERM=' + tlEscapeHtml(t.term) + ' 的围栏说明；在任意便利贴写 {gpX|…|TERM=' + tlEscapeHtml(t.term) + '}，围栏内容即详细说明。</span></div>'
                : '');
          // 项次栏：与事件统计明细表 tlStatsDetailHtml 的 d-no 同口径＝当前显示顺序连续编号 1..N
          //   （搜索／父阶过滤后重新编号，不保留全表原号）；纯显示层，不写回 calendar.md。
          const glossNo = i + 1;
          return '<div class="tl-gloss-row">' +
            '<div class="tl-gloss-row-head"><span class="tl-gloss-idx" data-idx="' + glossNo + '" title="项次 ' + glossNo + '">' + glossNo + '</span>' + tlGlossCapHtml(t, tokens) +
            '<span class="tl-gloss-def">' + (t.def ? tlGlossHl(t.def, tokens) : '<span class="tl-gloss-nodef">（无释义）</span>') + '</span>' +
            '<span class="tl-gloss-count" title="出现次数">×' + t.count + '</span>' +
            '</div>' + srcHtml + fenceHtml + '</div>';
        }).join('');
      }
      body.scrollTop = 0;   // 新结果集从第一条看（与明细滚动收口同口径）
    }
    function tlGlossSearchClear() {
      const input = document.getElementById('tlGlossarySearch');
      if (!input) return;
      input.value = '';
      tlRenderGlossary();
      input.focus();
    }
    function tlGlossSearchKeydown(e) {
      if (e.isComposing || e.keyCode === 229) return;   // IME 组字中不拦
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      // Esc 只清空查询、不关弹层（关闭仍走右上角 ✕ / 点背罩），也不让全局快捷键接手
      const input = document.getElementById('tlGlossarySearch');
      if (input && input.value) { input.value = ''; tlRenderGlossary(); }
    }
    // 🆕 父階過濾：先算出親屬範圍 base，文本搜索再在 base 內筛（兩者可並存）
    function tlGlossKinBase(all) {
      if (!tlGlossKin) return all;
      const key = tlGlossKin.name.toLowerCase();
      // 🆕 2026-11-16 详细说明模式（便利贴 TERM 右键第 3 项）：只留该术语本身，
      //   fenceDesc（围栏 TERM=NAME 的内容）由 tlCollectTerms 扫描得到，渲染层原样输出，不做父阶过滤。
      if (tlGlossKin.mode === 'detail') {
        const self = all.find((t) => t.term.toLowerCase() === key);
        return self ? [self] : [];
      }
      if (tlGlossKin.mode !== 'parent') return all.filter((t) => (t.parent || '').toLowerCase() === key);
      // 父節點＝顯示「它父階那顆術語」的列，不是它自己；父階留空或尚未被定義 → 0 列（走親屬空態說明）
      const self = all.find((t) => t.term.toLowerCase() === key);
      const p = ((self && self.parent) || '').toLowerCase();
      return p ? all.filter((t) => t.term.toLowerCase() === p) : [];
    }
    function tlGlossKinEmptyText(all) {
      const name = tlEscapeHtml(tlGlossKin.name);
      if (tlGlossKin.mode === 'detail') {
        return '「' + name + '」还没有定义。<br>在任意便利贴写一条围栏 <code>{gpX|…|TERM=' + name + '}</code>，围栏内容就会作为它的详细说明出现在这里。';
      }
      if (tlGlossKin.mode === 'children') {
        return '「' + name + '」目前没有子节点。<br>没有任何术语把第 5 栏父阶写成「' + name + '」。语法：<code>[[子术语:释义:领域:发行:' + name + ']]</code>';
      }
      const key = tlGlossKin.name.toLowerCase();
      const self = all.find((t) => t.term.toLowerCase() === key);
      const p = (self && self.parent) || '';
      return p
        ? '「' + name + '」的父阶是「' + tlEscapeHtml(p) + '」，但它尚未被定义为术语。<br>在任意行程写一条 <code>[[' + tlEscapeHtml(p) + ':释义]]</code> 就会出现在这里。'
        : '「' + name + '」没有设定父阶（第 5 栏留空）。<br>语法：<code>[[' + name + ':释义:领域:发行:父阶术语]]</code>';
    }
    function tlRenderGlossKinBar(n) {
      const bar = document.getElementById('tlGlossaryKinBar');
      if (!bar) return;
      if (!tlGlossKin) { bar.hidden = true; bar.innerHTML = ''; return; }
      const isParent = tlGlossKin.mode === 'parent';
      const isDetail = tlGlossKin.mode === 'detail';
      bar.hidden = false;
      bar.innerHTML = '<span class="tl-gloss-kin-label">' + (isDetail ? '📖' : (isParent ? '⬆' : '⬇')) + ' 「' + tlEscapeHtml(tlGlossKin.name) + '」的' + (isDetail ? '详细说明' : (isParent ? '父节点' : '子节点')) + '</span>' +
        '<span class="tl-gloss-kin-count">' + n + '</span>' +
        '<button type="button" class="tl-gloss-kin-clear" onclick="tlGlossKinClear()" title="清除过滤，显示全部术语">✕ 显示全部</button>';
    }
    function tlGlossKinClear() {
      tlGlossKin = null;
      tlRenderGlossary();
    }
    // 🆕 右鍵 TERM 膠囊／便利貼 IPC 的入口：開術語表；parent／children 套父階過濾，detail 只看該術語的圍欄說明
    function tlOpenGlossaryKin(name, mode) {
      const n = String(name == null ? '' : name).trim();
      if (!n) return;
      tlOpenGlossary({ mode: (mode === 'parent' || mode === 'detail') ? mode : 'children', name: n });
    }
    function tlOpenGlossary(kin) {
      const body = document.getElementById('tlGlossaryBody');
      if (!body) return;
      const fileEl = document.getElementById('tlGlossaryFile');
      tlGlossTerms = tlCollectTerms();
      tlGlossKin = kin || null;   // 📖 工具列按钮不传参＝清掉上一次的父阶过滤
      if (fileEl) fileEl.textContent = '共 ' + tlGlossTerms.length + ' 个术语';
      const input = document.getElementById('tlGlossarySearch');
      if (input) input.value = '';   // 每次开窗从干净状态开始
      tlRenderGlossary();
      const ov = document.getElementById('tlGlossaryOverlay');
      if (ov) ov.style.display = 'flex';
      if (input && !tlGlossKin) { try { input.focus(); } catch (e) {} }   // 過濾態不搶焦點：先讓使用者看親屬清單
    }
    function tlCloseGlossary() {
      const ov = document.getElementById('tlGlossaryOverlay');
      if (ov) ov.style.display = 'none';
    }
    function tlCloseIncludeList() {
      const ov = document.getElementById('tlIncludeListOverlay');
      if (ov) ov.style.display = 'none';
    }

    // ⏰ 闹铃提醒查询：两个页签「待执行」「已结案」
    let tlAlarmFocusUnitsPending = [];  // 待执行的 focusUnit 索引
    let tlAlarmFocusUnitsDone = [];     // 已结案的 focusUnit 索引
    let tlAlarmCurrentTab = 'pending';  // 当前页签
    function tlOpenAlarmPreview() {
      const ov = document.getElementById('tlAlarmPreviewOverlay');
      if (!ov) return;
      tlAlarmCurrentTab = 'pending';  // 默认打开待执行
      // 重置 tab 按钮样式（pending active）
      const pBtn = document.getElementById('tlAlarmTabPending');
      const dBtn = document.getElementById('tlAlarmTabDone');
      if (pBtn) { pBtn.style.background = 'var(--ev-primary, #3b82f6)'; pBtn.style.color = '#fff'; pBtn.style.fontWeight = '700'; }
      if (dBtn) { dBtn.style.background = 'transparent'; dBtn.style.color = 'var(--ev-muted)'; dBtn.style.fontWeight = '400'; }
      tlRenderAlarmPreview();
      ov.style.display = 'flex';
    }
    function tlCloseAlarmPreview() {
      const ov = document.getElementById('tlAlarmPreviewOverlay');
      if (ov) ov.style.display = 'none';
    }
    // 🆕 切换页签
    function tlAlarmSwitchTab(tab) {
      tlAlarmCurrentTab = (tab === 'done') ? 'done' : 'pending';
      // 更新 tab 按钮样式（active 状态：深色背景 + 白字 + 圆角，非常明显）
      const pBtn = document.getElementById('tlAlarmTabPending');
      const dBtn = document.getElementById('tlAlarmTabDone');
      const isPending = tlAlarmCurrentTab === 'pending';
      if (pBtn) {
        pBtn.style.background = isPending ? 'var(--ev-primary, #3b82f6)' : 'transparent';
        pBtn.style.color = isPending ? '#fff' : 'var(--ev-muted)';
        pBtn.style.fontWeight = isPending ? '700' : '400';
        pBtn.style.borderRadius = '6px';
        pBtn.style.borderBottom = 'none';
      }
      if (dBtn) {
        dBtn.style.background = !isPending ? 'var(--ev-primary, #3b82f6)' : 'transparent';
        dBtn.style.color = !isPending ? '#fff' : 'var(--ev-muted)';
        dBtn.style.fontWeight = !isPending ? '700' : '400';
        dBtn.style.borderRadius = '6px';
        dBtn.style.borderBottom = 'none';
      }
      tlRenderAlarmPreview();  // 重渲染当前 tab
    }
    // 🆕 给定事件 notes 和 alert message，算出 alert 所在区块的 focusUnit
    // 与右键小圆点 tlCtxUnitOf 返回值完全同口径：{ kind, start, end, type, text }
    function tlBuildAlarmFocusUnit(notes, message) {
      if (!notes) return null;
      const lines = notes.replace(/\r\n/g, '\n').split('\n');
      const needle = '[[alert:' + String(message || '').trim();
      // ① 先找 alert 标记在 notes 内部第几行
      let alertLine = -1;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].indexOf(needle) >= 0) { alertLine = i; break; }
      }
      if (alertLine < 0) {
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].indexOf('[[alert:') >= 0) { alertLine = i; break; }
        }
      }
      if (alertLine < 0) return null;
      // ② 用 tlSplitMdBlocks 找包含 alertLine 的区块（gp 围栏优先）
      let blocks = [];
      if (typeof tlSplitMdBlocks === 'function') blocks = tlSplitMdBlocks(notes);
      // 优先 type='gp' 的围栏
      let hit = null;
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        if (b.start <= alertLine && alertLine <= b.end && b.type === 'gp') { hit = b; break; }
      }
      // 兜底：任意 type
      if (!hit) {
        for (let i = 0; i < blocks.length; i++) {
          const b = blocks[i];
          if (b.start <= alertLine && alertLine <= b.end) { hit = b; break; }
        }
      }
      if (hit) {
        const blockText = lines.slice(hit.start, hit.end + 1).join('\n');
        return { kind: 'block', start: hit.start, end: hit.end, type: hit.type, text: blockText };
      }
      // 极端兜底：单行 block
      return { kind: 'block', start: alertLine, end: alertLine, type: '', text: lines[alertLine] || '' };
    }
    // 跳转到指定 tab + idx 的闹铃对应的 alert 围栏
    async function tlJumpToAlarmItem(tab, idx) {
      const arr = (tab === 'done') ? tlAlarmFocusUnitsDone : tlAlarmFocusUnitsPending;
      const item = arr[idx];
      if (!item) return;
      tlCloseAlarmPreview();
      const ev = item.ev;
      const uid = item.uid;
      const focusUnit = item.focusUnit;
      if (!ev || !uid || !focusUnit) return;

      // ① ⭐ 优先便利贴（用户要求）：若事件有 sticky，先把便利贴唤起并闪到 alert 围栏
      const stickyCount = parseInt(ev.sticky, 10) || 0;
      if (stickyCount > 0 && typeof tlFocusStickyNote === 'function') {
        try { await tlFocusStickyNote(uid, 0, focusUnit); }
        catch (e) { console.warn('[AlarmPreview] 便利贴跳转失败:', e); }
      }

      // ② 主画面：用 focusUnit 的 start/end 找小圆点 → 找到那个 md-unit → 滚动 + 闪烁
      const cardEl = document.querySelector('[data-uid="' + uid + '"]');
      let targetUnit = null;
      if (cardEl && cardEl.offsetParent) {
        // 事件卡内找 .md-unit-edit[data-start=focusUnit.start][data-end=focusUnit.end]
        const exactBtn = cardEl.querySelector(
          '.md-unit-edit[data-start="' + focusUnit.start + '"][data-end="' + focusUnit.end + '"]'
        );
        if (exactBtn) targetUnit = exactBtn.closest('.md-unit');
        // 兜底：范围匹配
        if (!targetUnit) {
          const btns = cardEl.querySelectorAll('.md-unit-edit[data-start][data-end]');
          for (let i = 0; i < btns.length; i++) {
            const s = parseInt(btns[i].getAttribute('data-start'), 10);
            const e = parseInt(btns[i].getAttribute('data-end'), 10);
            if (s === focusUnit.start && e === focusUnit.end) {
              targetUnit = btns[i].closest('.md-unit'); break;
            }
          }
        }
        // 闪事件卡本身（金色描边）
        cardEl.classList.remove('tl-jump-flash');
        void cardEl.offsetWidth;
        cardEl.classList.add('tl-jump-flash');
      }

      // ③ 精准闪烁目标 md-unit（和右键小圆点点击后闪烁的是同一个元素！）
      if (targetUnit) {
        targetUnit.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        tlBlinkFound(targetUnit);
      }
    }
    // ★ 闪烁保护窗：与便利贴 noteLocateFlashUntil 同口径。主窗事件列表由
    //   tlRenderEventsContent() 用 innerHTML 重建，刚挂上的 .fs-found-blink 会随旧节点一起消失
    //   → 使用者只看到「亮一下就没」。重建后按同一锚点补闪（见 tlRenderEventsContent 尾部）。
    let tlLocateFlashUntil = 0;
    let tlActiveFlashUnit = null;   // { el, uid, text, lineAttr }
    function tlMarkLocateFlashing(el, ms) {
      if (!el) { tlActiveFlashUnit = null; return; }
      const card = (el.closest && el.closest('.ev-item[data-uid]')) || null;
      tlActiveFlashUnit = {
        el: el,
        uid: card ? String(card.getAttribute('data-uid') || '') : '',
        text: String(el.textContent || '').replace(/\s+/g, ' ').trim(),
        lineAttr: el.getAttribute ? el.getAttribute('data-line') : null
      };
      tlLocateFlashUntil = Date.now() + (typeof ms === 'number' ? ms : 5200);
    }
    function tlRefindFlashTarget(u) {
      if (!u) return null;
      const scope = (typeof tlActiveDetailList === 'function' ? tlActiveDetailList() : null) || document;
      let card = null;
      if (u.uid) {
        const cards = Array.prototype.slice.call(scope.querySelectorAll('.ev-item[data-uid]'))
          .filter((c) => String(c.getAttribute('data-uid') || '') === u.uid);
        card = cards.find((c) => c.offsetParent) || cards[0] || null;
      }
      const root = card || scope;
      if (u.lineAttr != null) {
        const byLine = root.querySelector('[data-line="' + u.lineAttr + '"]');
        if (byLine) return byLine;
      }
      if (u.text && typeof tlFindContentByText === 'function') {
        const hit = tlFindContentByText(root, u.text);
        if (hit) return hit;
      }
      return card;
    }
    // ★★ 2026-12-12 换方案：取消一切定位闪烁（CSS 动画/WAAPI 都受 DOM 重建与层叠影响，
    //   反复「亮一下就没」）。改用「定位信标」：一个挂在 document.body 的 position:fixed 金框，
    //   按目标 getBoundingClientRect() 框住该区域。body 永不被内容区 innerHTML 重建 → 信标稳定可见。
    //   不用动画、不挂目标节点、不依赖 class，最不易出错。15 秒后自动收起。
    let tlLocateBeaconTimer = null;
    // ★ 用户上下滚动画面时收起信标：fixed 框不会跟着内容滚，留着会与定位行脱节。
    //   只监听「用户主动输入」（wheel/touchmove/pointerdown/翻页键），⛔不监听 scroll 事件——
    //   定位自身的 scrollIntoView({behavior:'smooth'}) 也会发 scroll，会把刚画的框误隐藏。
    let tlLocateBeaconDismissed = false;
    let tlLocateBeaconBound = false;
    function tlDismissLocateBeacon() {
      const box = document.getElementById('tlLocateBeacon');
      if (box) box.style.display = 'none';
      tlLocateBeaconDismissed = true;
      if (tlLocateBeaconTimer) { clearTimeout(tlLocateBeaconTimer); tlLocateBeaconTimer = null; }
    }
    function tlBindLocateBeaconDismiss() {
      if (tlLocateBeaconBound) return;
      tlLocateBeaconBound = true;
      const hide = () => tlDismissLocateBeacon();
      document.addEventListener('wheel', hide, { passive: true, capture: true });
      document.addEventListener('touchmove', hide, { passive: true, capture: true });
      document.addEventListener('pointerdown', hide, true);
      document.addEventListener('keydown', (e) => {
        if (e.key === 'PageUp' || e.key === 'PageDown' || e.key === 'ArrowUp' ||
            e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End' || e.key === ' ') hide();
      }, true);
    }
    function tlShowLocateBeaconAt(el) {
      if (tlLocateBeaconDismissed) return;
      if (!el || typeof el.getBoundingClientRect !== 'function') return;
      const r = el.getBoundingClientRect();
      if (!r || (!r.width && !r.height)) return;
      let box = document.getElementById('tlLocateBeacon');
      if (!box) {
        box = document.createElement('div');
        box.id = 'tlLocateBeacon';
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
      if (tlLocateBeaconTimer) clearTimeout(tlLocateBeaconTimer);
      tlLocateBeaconTimer = setTimeout(() => { box.style.display = 'none'; }, 15000);
    }
    // 兼容原调用点：不再闪烁，改为延迟到滚动落地后画信标（260ms + 700ms 各刷一次，兜 smooth 滚动/重建）。
    function tlBlinkFound(el) {
      if (!el) return;
      tlLocateBeaconDismissed = false;   // 新一轮定位：允许显示
      window.__tlBeaconSettledAt = 0;    // 新一轮定位：信标尚未落定，规则延后门挡住重算
      tlBindLocateBeaconDismiss();
      tlMarkLocateFlashing(el, 5200);   // 仍记锚点，供重建后重画信标
      // ★ 2026-12-21：与便利贴 flashOnce（7914）同口径——每次绘制都「重查目标」，
      //   ⛔不再依赖捕获的 el：宏定义行命中的 .gp-include-box 在 260/700ms 固定瞬间
      //   若被 innerHTML 重建，el 变 detached → tlRefindFlashTarget 因 lineAttr=null 且
      //   结果框文本被排除而反查失败 → 旧写法把 null 交给 tlShowLocateBeaconAt 静默 return，
      //   信标完全不画（定位本身已正确，只是框没出现）。
      const drawBeacon = () => {
        const u = tlActiveFlashUnit;
        if (!u) return;
        let fresh = (el && el.isConnected) ? el : tlRefindFlashTarget(u);
        // ★ 兜底：目标反查不到时框住同一事件卡（对标便利贴 noteFlashWholePage 框整张贴），
        //   保证信标一定出现，不再静默消失。
        if (!fresh && u.uid) {
          const scope = (typeof tlActiveDetailList === 'function' ? tlActiveDetailList() : null) || document;
          const cards = Array.prototype.slice.call(scope.querySelectorAll('.ev-item[data-uid]'));
          fresh = cards.find((c) => String(c.getAttribute('data-uid') || '') === u.uid && c.offsetParent) || null;
        }
        tlShowLocateBeaconAt(fresh);
      };
      // ★ 2026-12-28：等定位滚动落定后再画信标。
      //   旧版双 rAF 就画，tlScrollLocateTarget 的 behavior:'smooth' 尚未走完 →
      //   fixed 金框按目标旧 rect 框在错误位置，要靠后面的 700/1200ms 补画纠偏；
      //   若此刻自订 VIEW 规则计算同步阻塞 ~8s，纠偏被冻住 → 用户看到「先后两次信标、隔约 7s」。
      //   现在监听滚动容器的 scroll/scrollend，静默 120ms 视为落定，才画第一帧；
      //   落定后再补 260/700ms 兜 DOM 重建，并记 __tlBeaconSettledAt 供规则延后门使用。
      const scrollers = [];
      const pushScroller = (s) => {
        if (s && typeof s.addEventListener === 'function' && scrollers.indexOf(s) < 0) scrollers.push(s);
      };
      if (typeof tlActiveDetailList === 'function') pushScroller(tlActiveDetailList());
      pushScroller(document.querySelector('#tlEvYearWrap .ev-month-scroll, #tlEvMonthWrap .ev-month-scroll'));
      let settled = false;
      let quietTimer = null;
      const armQuiet = () => {
        if (settled) return;
        if (quietTimer) clearTimeout(quietTimer);
        quietTimer = setTimeout(settle, 120);
      };
      const onScroll = armQuiet;
      const settle = () => {
        if (settled) return;
        settled = true;
        if (quietTimer) { clearTimeout(quietTimer); quietTimer = null; }
        scrollers.forEach((s) => {
          s.removeEventListener('scroll', onScroll);
          s.removeEventListener('scrollend', settle);
        });
        drawBeacon();
        window.__tlBeaconSettledAt = Date.now();
        setTimeout(drawBeacon, 260);
        setTimeout(drawBeacon, 700);
      };
      scrollers.forEach((s) => {
        s.addEventListener('scroll', onScroll, { passive: true });
        if ('onscrollend' in s) s.addEventListener('scrollend', settle, { once: true });
      });
      // 双 rAF 后先起静默计时（⛔不立即画）：避免 smooth scroll 首帧尚未发 scroll 事件就画错位置
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(armQuiet));
      else armQuiet();
      setTimeout(settle, 1200);   // 上限兜底：无滚动事件或 scrollend 未触发时也要画出来
    }
    // 🆕 重写：分 pending / done 两个 tab，两个都支持定位+闪烁
    function tlRenderAlarmPreview() {
      const body = document.getElementById('tlAlarmPreviewBody');
      if (!body) return;
      const textArea = document.getElementById('taskText');
      if (!textArea) { body.innerHTML = '<div class="tl-ev-stats-empty">找不到编辑器</div>'; return; }
      const events = tlAllEvents(textArea.value);
      const now = Date.now();
      // 扫描全部闹铃
      let pending = [], done = [];
      events.forEach((ev) => {
        if (!ev || !ev.notes) return;
        const hasSticky = parseInt(ev.sticky, 10) > 0;
        const markers = tlAlertMarkers(ev.notes);
        markers.forEach((a) => {
          const focusUnit = tlBuildAlarmFocusUnit(ev.notes, a.message);
          const row = {
            ...a,
            title: ev.title || '(无标题)',
            date: ev.date || '',
            ro: ev.ro === true,
            src: ev.src || '',
            hasSticky,
            overdue: a.dueAt !== null && a.dueAt <= now,
            eventUid: ev.uid || '',
            ev: ev,
            focusUnit: focusUnit
          };
          if (a.completed) done.push(row); else pending.push(row);
        });
        // 🆕 循环闹铃的历史完成记录：从表格 dates 展开到 done tab
        // 找该事件 notes 里的所有循环 alert（通过 marker 正则扫）
        const text = String(ev.notes || '');
        const lines = text.split('\n');
        const fences = (typeof tlGpFenceScan === 'function') ? tlGpFenceScan(lines).ranges : [];
        lines.forEach((line, lineIndex) => {
          const re = /\[\[alert:([\s\S]*?):((?:anniversary\s+\d{4}-\d{2}-\d{2}\s+\d{4})|(?:everyday\s+\d{4})|(?:w[1-7]\s*-\s*w[1-7]\s+\d{4})|(?:w[1-7](?:\s*,\s*w[1-7])+\s+\d{4}))\s*:\s*([1-9]\d*)\s*(m|h|d)\]\]/gi;
          let m2;
          while ((m2 = re.exec(line))) {
            const range = fences.find((item) => item.alert && item.start + 1 === lineIndex);
            if (!range) continue;
            const table = tlAlertTableInfo(lines, lineIndex, range.end);
            if (!table || !table.dates || !table.dates.length) continue;
            // 跳过 dueAt 对应的那一条（已经在 pending 里了）
            const dueAt = tlAlertRecurringDue(m2[2], table.dates, Date.now());
            const dueYmd = dueAt ? (() => { const d = new Date(dueAt); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); })() : '';
            // 表格里每条完成日期都生成一个 done 项
            table.dates.forEach((d) => {
              const ds = String(d || '').trim();
              if (!ds) return;
              // 如果就是 pending 里那条 dueAt → 跳过
              if (dueYmd && ds.indexOf(dueYmd) === 0) return;
              // 解析日期时间
              let ts = null;
              const dm = ds.match(/(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
              if (dm) {
                const dt = new Date(+dm[1], +dm[2]-1, +dm[3], dm[4]?+dm[4]:0, dm[5]?+dm[5]:0);
                ts = dt.getTime();
              }
              done.push({
                message: m2[1].trim(),
                dueAt: ts,
                intervalMs: tlAlertInterval(m2[3] + m2[4]),
                completed: true,
                recurring: true,
                title: ev.title || '(无标题)',
                date: ev.date || '',
                ro: ev.ro === true,
                src: ev.src || '',
                hasSticky,
                overdue: false,
                eventUid: ev.uid || '',
                ev: ev,
                focusUnit: null,  // 历史记录不支持定位（不是精确到某一行）
                isHistory: true   // 🆕 标记是展开的历史
              });
            });
          }
        });
      });
      // 排序
      pending.sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity));
      done.sort((a, b) => (b.dueAt ?? -Infinity) - (a.dueAt ?? -Infinity));  // 已结案按完成时间倒序
      // 同步全局索引
      tlAlarmFocusUnitsPending = pending.map((x) => ({ ev: x.ev, uid: x.eventUid, focusUnit: x.focusUnit }));
      tlAlarmFocusUnitsDone = done.map((x) => ({ ev: x.ev, uid: x.eventUid, focusUnit: x.focusUnit }));
      // 更新计数角标
      const cP = document.getElementById('tlAlarmCountPending');
      const cD = document.getElementById('tlAlarmCountDone');
      if (cP) cP.textContent = pending.length ? '(' + pending.length + ')' : '';
      if (cD) cD.textContent = done.length ? '(' + done.length + ')' : '';
      // 格式化辅助
      const fmtDate = (ts) => {
        if (ts == null || !Number.isFinite(ts)) return '(时间未知)';
        const d = new Date(ts);
        const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
        const h = String(d.getHours()).padStart(2, '0'), mi = String(d.getMinutes()).padStart(2, '0');
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const dayDiff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - today) / 86400000);
        const dayLabel = dayDiff === 0 ? '今天' : dayDiff === 1 ? '明天' : dayDiff === -1 ? '昨天' : dayDiff > 1 ? dayDiff + ' 天后' : (-dayDiff) + ' 天前';
        return `${y}-${m}-${dd} ${h}:${mi}（${dayLabel}）`;
      };
      const fmtInterval = (ms) => {
        if (!ms) return '';
        if (ms < 3600000) return (ms / 60000) + ' 分钟';
        if (ms < 86400000) return (ms / 3600000) + ' 小时';
        return (ms / 86400000) + ' 天';
      };
      // 渲染当前 tab
      const isPending = tlAlarmCurrentTab !== 'done';
      const items = isPending ? pending : done;
      if (!items.length) {
        body.innerHTML = '<div class="tl-ev-stats-empty">' + (isPending ? '当前没有待执行的闹铃提醒' : '当前没有已结案的闹铃提醒') + '</div>';
        return;
      }
      // 表格渲染（thead 固定，tbody 滚动）
      const dueColLabel = isPending ? '下次触发' : '设定时间';
      const html = `
        <div style="max-height:420px;overflow:auto;border-top:1px solid var(--ev-border)">
        <table style="width:100%;border-collapse:collapse;font-size:12px;table-layout:fixed">
          <thead style="position:sticky;top:0;z-index:1;background:var(--ev-bg, #1a2332)">
            <tr style="border-bottom:2px solid var(--ev-border)">
              <th style="padding:8px 10px;text-align:left;width:140px;color:var(--ev-muted);font-weight:600">类型</th>
              <th style="padding:8px 10px;text-align:left;color:var(--ev-muted);font-weight:600">闹铃讯息</th>
              <th style="padding:8px 10px;text-align:left;width:120px;color:var(--ev-muted);font-weight:600">来源行程</th>
              <th style="padding:8px 10px;text-align:left;width:160px;color:var(--ev-muted);font-weight:600">${dueColLabel}</th>
              <th style="padding:8px 10px;text-align:center;width:60px;color:var(--ev-muted);font-weight:600">操作</th>
            </tr>
          </thead>
          <tbody>
          ${items.map((a, idx) => {
            let typeCell = a.recurring
              ? '<span style="background:#7c3aed;color:#fff;border-radius:10px;padding:1px 8px;font-size:11px">🔄 循环</span>'
              : '<span style="background:#2563eb;color:#fff;border-radius:10px;padding:1px 8px;font-size:11px">⏰ 一次性</span>';
            if (isPending && a.overdue) typeCell += '<br><span style="background:#dc2626;color:#fff;border-radius:10px;padding:1px 8px;font-size:11px;margin-top:2px;display:inline-block">⚠️ 已过期</span>';
            if (!isPending) typeCell += '<br><span style="background:#16a34a;color:#fff;border-radius:10px;padding:1px 8px;font-size:11px;margin-top:2px;display:inline-block">✅ 已完成</span>';
            const roTag = a.ro ? '<span style="color:#f59e0b;margin-left:4px" title="只读 include 文件">⛔</span>' : '';
            const stickyTag = a.hasSticky ? '<span style="color:#f0c860;margin-left:4px" title="该事件有便利贴">📌</span>' : '';
            const histTag = a.isHistory ? '<span style="color:#64748b;margin-left:4px" title="循环闹铃历史完成记录">📜</span>' : '';
            const canJump = a.focusUnit != null;
            const jumpBtn = canJump
              ? `<button type="button" data-tl-alarm-jump data-tab="${isPending ? 'pending' : 'done'}" data-idx="${idx}" style="background:var(--ev-primary);color:#fff;border:none;border-radius:4px;padding:3px 8px;font-size:11px;cursor:pointer">定位</button>`
              : `<button type="button" disabled style="background:#475569;color:#94a3b8;border:none;border-radius:4px;padding:3px 8px;font-size:11px;cursor:not-allowed" title="历史记录不支持定位">—</button>`;
            const timeStyle = isPending
              ? (a.overdue ? 'color:#dc2626;font-weight:600' : a.dueAt != null && (a.dueAt - now) < 3600000 ? 'color:#f59e0b;font-weight:600' : '')
              : 'color:#64748b';
            const msg = tlEscapeHtml(a.message);
            // 压缩长讯息
            const msgShort = msg.length > 60 ? msg.slice(0, 60) + '…' : msg;
            const title = tlEscapeHtml(a.title || '(无标题)');
            const titleShort = title.length > 20 ? title.slice(0, 20) + '…' : title;
            return `<tr style="border-bottom:1px solid var(--ev-border);height:40px">
              <td style="padding:6px 10px;vertical-align:middle">${typeCell}</td>
              <td style="padding:6px 10px;vertical-align:middle;color:var(--ev-text);font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${msg}">${msgShort}${stickyTag}${roTag}${histTag}</td>
              <td style="padding:6px 10px;vertical-align:middle;color:var(--ev-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${title}${a.date ? '｜' + tlEscapeHtml(a.date) : ''}">${titleShort}</td>
              <td style="padding:6px 10px;vertical-align:middle;${timeStyle}">${fmtDate(a.dueAt)}</td>
              <td style="padding:6px 10px;vertical-align:middle;text-align:center">
                ${jumpBtn}
              </td>
            </tr>`;
          }).join('')}
          </tbody>
        </table>
        </div>`;
      body.innerHTML = html;
    }

    function toggleCalEventsView() {
      setCalEventsView(!calEventsView);
    }

    function setCalEventsView(on) {
      if (on && !isCalendarMdDoc()) return;
      calEventsView = !!on;
      const btn = document.getElementById('calEventsBtn');
      if (btn) btn.classList.toggle('active', calEventsView);
      // 🔎 搜索框占位符随视图切换：行程视图搜的是「画面上渲染出来的内容」，不是 calendar.md 源码
      const si = document.getElementById('editSearchInput');
      if (si) si.placeholder = calEventsView ? '搜索当前视图...' : '搜索内容...';
      if (calEventsView) {
        showCalEventsPaneOnly();
        // 首次/重新进入行程视图：网格滚动到当前月份/今天；表身明细（年/月/周/日）或列表滚到今天
        if (tlCalMode === 'year') tlYearAutoScrollPending = true;
        if (tlCalMode === 'month') tlMonthAutoScrollPending = true;
        if (tlCalMode === 'list') tlListScrollAnchorPending = true;
        else tlDetailListScrollPending = true;
        tlRenderEventsContent();
        tlApplyCalLayout();
      } else {
        // 交还给原模式：这里先收掉面板，再由 toggleMdPreview 按 previewMode 重新显示
        // （toggleMdPreview 内部会一并清掉 #mdPreview 上的内联 display:none）
        const pane = document.getElementById('calEventsPane');
        if (pane) pane.style.display = 'none';
        toggleMdPreview(previewMode);
      }
    }

    // 行程视图下：隐藏三个输入框 + 预览 + 三套工具栏，只显示行程面板

    // 📎 程式启动自动滚到今天：在「include 加载完成后的最后一次渲染」之后调用（见 tlRefreshIncludedEvents）。
    //    仅触发一次：等行程面板真正可见（有高度）后按一次「今天」按钮；按钮逻辑里的滚动函数
    //    若遇容器未布局会自延后重试（见 tlScrollYearToCurrentMonth / tlScrollMonthToToday / tlScrollElToTop），直到真正滚到今天。
    function tlTriggerStartupToday() {
      if (tlStartupScrollDone) return;
      tlStartupScrollDone = true;
      let tries = 0;
      const waitPane = () => {
        const pane = document.getElementById('calEventsPane');
        if (!pane || !pane.offsetHeight) { // 面板还没开/动画中 → 下帧再试（上限 120 帧 ≈ 2s）
          if (tries++ < 120) requestAnimationFrame(waitPane);
          return;
        }
        const tb = document.getElementById('tlEvTodayBtn');
        if (tb) tb.click(); // 面板可见后按一次「今天」：重设游标/选中日 + 设 pending + 重渲并滚动
      };
      requestAnimationFrame(waitPane);
    }    function showCalEventsPaneOnly() {
      const ids = ['taskText', 'htmlText', 'jsonText', 'mdPreview'];
      ids.forEach((id) => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });
      // 撤销/重做钮是 #editorToolbar 的直接子元素（位于 #mdTools 分组之外），隐藏行程视图时一并收起，
      // 否则它们会遗留在行程面板工具栏、却只改动隐藏的 taskText 缓冲（行程面板不重绘，且会被自动保存静默写回）
      ['mdTools', 'htmlTools', 'jsonTools', 'undoBtn', 'redoBtn'].forEach((id) => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });
      const pane = document.getElementById('calEventsPane');
      if (pane) pane.style.display = '';
    }

    // ===== 解析（与桌面 calendar 插件 parseMarkdownEvents 对齐） =====
    function tlParseArr(s) {
      s = (s || '').trim();
      if (!s) return [];
      try { const a = JSON.parse(s); return Array.isArray(a) ? a : []; } catch (e) { return []; }
    }
    // ===== 標籤結構：{name, cat?, subcat?}；舊資料純字串自動升級 =====
    function tlTagName(t) { return (t && typeof t === 'object') ? (t.name || '') : (t || ''); }
    function tlTagCat(t) { return (t && typeof t === 'object') ? (t.cat || '') : ''; }
    function tlTagSubcat(t) { return (t && typeof t === 'object') ? (t.subcat || '') : ''; }
    function tlTagLabel(t) { const n = tlTagName(t), c = tlTagCat(t), s = tlTagSubcat(t); return n + (c ? '·' + c : '') + (s ? '·' + s : ''); }
    function tlNormalizeTags(arr) {
      return (Array.isArray(arr) ? arr : []).map((t) => (t && typeof t === 'object')
        ? { name: t.name || '', cat: t.cat || '', subcat: t.subcat || '' }
        : { name: String(t || ''), cat: '', subcat: '' });
    }
    // ===== 標籤父階（樹形結構）：標籤名 → 父標籤名，集中存於 calendar.md 的 ## TAGS 區塊 =====
    // ⚠️ 與事件/日記不同：標籤父階是全文件級元數據（一棵標籤名組成的樹），不依附於單一事件，
    //    故單獨收口在 ## TAGS（JSON map：標籤名 → 父標籤名；缺省或空字串＝根）。
    //    右键标签 → 编辑 → 画面显示「子标签列表」（child tag names）＋ 可设定「父阶标签」。
    function tlParseTagsMeta(md) {
      const map = {};
      const blocks = String(md || '').split(/^##[ \t]*TAGS[ \t]*$/m);
      if (blocks.length < 2) return map;
      let chunk = blocks[1];
      const cut = chunk.search(/^##[ \t]/m);
      if (cut >= 0) chunk = chunk.slice(0, cut);
      const m = chunk.match(/\{[\s\S]*\}/);
      if (m) { try { const o = JSON.parse(m[0]); if (o && typeof o === 'object') { for (const k in o) if (typeof o[k] === 'string') map[k] = o[k]; } } catch (e) {} }
      return map;
    }
    function tlSerializeTagsMeta(map) {
      const clean = {};
      for (const k in map) if (k) clean[k] = (map[k] || '');
      return '## TAGS\n' + JSON.stringify(clean);
    }
    // 把最新父階表寫回 calendar.md 緩衝（taskText）；已存在 ## TAGS 區塊則替換其內容，否則追加
    function tlWriteTagsMeta(map) {
      let md = document.getElementById('taskText').value;
      const body = tlSerializeTagsMeta(map);
      const idx = md.search(/^##[ \t]*TAGS[ \t]*$/m);
      if (idx >= 0) {
        const after = md.slice(idx);
        const next = after.search(/\n##[ \t]/m);
        const end = next >= 0 ? idx + next : md.length;
        md = md.slice(0, idx) + body + md.slice(end);
      } else {
        md = md.replace(/\s*$/, '') + '\n\n' + body + '\n';
      }
      document.getElementById('taskText').value = md;
    }
    function tlTagMeta() { return tlParseTagsMeta(document.getElementById('taskText').value); }
    // ===== Include 加载清单：勾选状态存于 calendar.md 的 ## INCLUDE 区块 =====
    // 每行一个同目录 calendar-*.md 文件，前缀 '+' = 加载 / '-' = 不加载（与 LITE 共用此格式）。
    // 区块不存在（老文件）或区块无有效行时，默认「全部加载」（与改前行为一致；默认 A）。
    // allNames：当前目录枚举到的全部 calendar-*.md 文件名（不含 calendar.md），用于「缺省全选」回退。
    function tlParseIncludeSel(md, allNames) {
      const set = new Set();
      const blocks = String(md || '').split(/^##[ \t]*INCLUDE[ \t]*$/m);
      if (blocks.length < 2) { (allNames || []).forEach((n) => set.add(n)); return set; }
      let chunk = blocks[1];
      const cut = chunk.search(/^##[ \t]/m);
      if (cut >= 0) chunk = chunk.slice(0, cut);
      let hasLine = false;
      chunk.split(/\r?\n/).forEach((ln) => {
        const m = ln.match(/^\s*([+\-])\s+(.+?)\s*$/);
        if (m) { hasLine = true; if (m[1] === '+') set.add(m[2]); }
      });
      if (!hasLine) (allNames || []).forEach((n) => set.add(n));
      return set;
    }
    // 把勾选列表序列化：list = [{ name, on }]；on=true → '+ name'，否则 '- name'
    function tlSerializeInclude(list) {
      let body = '## INCLUDE\n';
      (list || []).forEach((it) => { body += (it.on ? '+ ' : '- ') + it.name + '\n'; });
      return body.replace(/\n$/, '');
    }
    // 把最新勾选列表写回 calendar.md 缓冲（taskText）；已存在 ## INCLUDE 区块则替换其内容，否则追加
    function tlWriteIncludeBlock(list) {
      let md = document.getElementById('taskText').value;
      const body = tlSerializeInclude(list);
      const idx = md.search(/^##[ \t]*INCLUDE[ \t]*$/m);
      if (idx >= 0) {
        const after = md.slice(idx);
        const next = after.search(/\n##[ \t]/m);
        const end = next >= 0 ? idx + next : md.length;
        md = md.slice(0, idx) + body + md.slice(end);
      } else {
        md = md.replace(/\s*$/, '') + '\n\n' + body + '\n';
      }
      document.getElementById('taskText').value = md;
    }
    function tlTagParent(name) { return (tlTagMeta()[name] || ''); }
    function tlTagChildren(name) { const m = tlTagMeta(); return Object.keys(m).filter((k) => m[k] === name); }
    function tlAllTagNames() {
      const set = new Set();
      tlCalEvents.forEach((ev) => (ev.tags || []).forEach((t) => { const n = tlTagName(t); if (n) set.add(n); }));
      const m = tlTagMeta();
      Object.keys(m).forEach((k) => { if (k) set.add(k); });
      Object.keys(m).forEach((k) => { if (m[k]) set.add(m[k]); });
      return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-Hans'));
    }
    // 防止成環：start 是否為 root 的（間接）後代（沿父階向上走，若撞到 root 即為後代）
    function tlIsDescendant(start, root, m) {
      m = m || tlTagMeta();
      let cur = start, guard = 0;
      while (cur && guard++ < 1000) { if (cur === root) return true; cur = m[cur]; }
      return false;
    }
    // 設定/解除父階（parent==='' 或不存在 → 根）。返回 false 表示會成環被拒絕
    function tlSetTagParent(name, parent) {
      parent = (parent || '').trim();
      if (!name || parent === name) return false;
      const m = tlTagMeta();
      if (parent && tlIsDescendant(parent, name, m)) return false;
      if (parent) m[name] = parent; else delete m[name];
      tlWriteTagsMeta(m);
      return true;
    }
    // ===== Remark 围栏：备注正文可能本身含 ``` 代码围栏 → 按 CommonMark 规则处理 =====
    // 写入：围栏长度取 max(3, 备注内最长反引号串+1)，保证正文的 ``` 不可能闭合外层围栏
    function tlRemarkFence(notes) {
      const runs = String(notes || '').match(/`+/g) || [];
      const longest = runs.reduce((m, r) => Math.max(m, r.length), 0);
      return '`'.repeat(Math.max(3, longest + 1));
    }
    // 读取：开启围栏＝首个仅由 3+ 反引号组成的行；闭合围栏＝其后首个长度 ≥ 开启长度的反引号行（CommonMark：闭合围栏须 ≥ 开启长度）
    // 回传 { found, body, endAbs }：endAbs＝闭合围栏末端在 rest 内的索引（找不到闭合为 -1）
    function tlExtractFenced(rest) {
      const text = String(rest || '');
      const re = /^(`{3,})[ \t]*\r?$/gm;
      let open = null;
      let m;
      while ((m = re.exec(text))) {
        if (!open) {
          open = { len: m[1].length, bodyStart: re.lastIndex };
          continue;
        }
        if (m[1].length >= open.len) {
          const body = text.slice(open.bodyStart, m.index).replace(/^\r?\n/, '').replace(/\r?\n$/, '');
          return { found: true, body: body.trim() === '' ? '' : body, endAbs: re.lastIndex };
        }
      }
      if (!open) return { found: false, body: '', endAbs: -1 };
      const body = text.slice(open.bodyStart).replace(/^\r?\n/, '');
      return { found: true, body: body.trim() === '' ? '' : body, endAbs: -1 };
    }
    function tlExtractRemark(rest) {
      return tlExtractFenced(rest).body;
    }
    function tlParseBlock(block, idx) {
      let remark = '';
      let head = block;
      const ri = block.indexOf('- Remark:');
      if (ri >= 0) {
        head = block.slice(0, ri);
        // ⚠️ 不能用非贪婪 /```([\s\S]*?)```/：备注正文含 ``` 时会在正文首个 ``` 处提前闭合，吞掉其后内容（2026-09-30 用户反馈）
        remark = tlExtractRemark(block.slice(ri + '- Remark:'.length));
      }
      const get = (name) => {
        const m = head.match(new RegExp('- ' + name + ': `([^`]*)`'));
        return m ? m[1] : '';
      };
      const title = get('title');
      if (!title) return null;
      let color = get('color').trim();
      if (color.length >= 2 && color[0] === '"' && color[color.length - 1] === '"') color = color.slice(1, -1);
      return {
        idx, uid: 'evp' + idx, title,
        date: get('date'),
        endDate: get('endDate'),
        spanDisplay: get('spanDisplay') || 'daily',
        allDay: get('allDay') === 'true',
        // 完成状态：旧文件没有 - done 栏位 → 视为未设定 = 未完成
        done: get('done') === 'true',
        startTime: get('startTime'),
        endTime: get('endTime'),
        location: get('location'),
        color: color || TL_CAL_COLORS[0],
        tags: tlNormalizeTags(tlParseArr(get('tags'))),
        // 修复：此前缺读 todoIds，往返保存会把 calendar 插件写入的关联卡片清空
        todoIds: tlParseArr(get('todoIds')),
        // ## HOLIDAY 比 ## EVENT 多一个 holidayType 字段（workday/holiday/festival），事件解析为空字符串即可
        holidayType: get('holidayType') || '',
        // 地区：cn 中国大陆 / hk 香港 / tw 台湾（可扩展）；缺省 '' 渲染时回退 cn（向后兼容旧数据）
        region: get('region') || '',
        notes: remark,
        // ===== ## EVENT(REPEAT) 重複事件字段（空＝不重複）=====
        repeatMode: get('repeatMode') || '',
        repeatInterval: get('repeatInterval') || '',
        repeatWeekDay: tlParseArr(get('repeatWeekDay')),
        repeatMonthDay: get('repeatMonthDay') || '',
        repeatYearMonthDay: get('repeatYearMonthDay') || '',
        repeatEndType: get('repeatEndType') || '',
        repeatEndValue: get('repeatEndValue') || '',
        repeatExcludeDates: tlParseArr(get('repeatExcludeDates')),
        // 🆕 桌面便利贴：instance 数（缺省 0 = 不显示为便利贴）；同事件可同时显示多张
        sticky: parseInt(get('sticky'), 10) || 0
      };
    }
    function tlParseEvents(md) {
      if (!md) return [];
      const out = [];
      const blocks = String(md).split(/^##[ \t]*EVENT(?:\([^)]*\))?[ \t]*$/m);
      for (let i = 0; i < blocks.length; i++) {
        // ⚠️ 切块只按 ## EVENT → 本块尾巴会粘着紧随其后的 ## HOLIDAY / ## DIARY 块。
        //    必须先在该标记处截断，否则 remark / holidayType / region 等会被后面的块污染；
        //    更重要的是：## DIARY 含 - title / - date，会被 tlParseBlock 误当成行程事件（带勾选框）参与渲染（2026-10-17 修复）
        const cut = blocks[i].search(/^##[ \t]*(HOLIDAY|DIARY)[ \t]*$/m);
        const ev = tlParseBlock(cut >= 0 ? blocks[i].slice(0, cut) : blocks[i], i);
        if (ev) out.push(ev);
      }
      return out;
    }
    function tlHistoryIsIsoDate(value) {
      const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!match) return false;
      const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
      const date = new Date(0);
      date.setUTCHours(0, 0, 0, 0);
      date.setUTCFullYear(year, month - 1, day);
      return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    }
    function tlHistoryEventSections(md) {
      const text = String(md || '');
      const starts = [];
      const heading = /^##[ \t]*EVENT(?:\([^)]*\))?[ \t]*\r?$/gm;
      let match;
      while ((match = heading.exec(text))) starts.push(match.index);
      const eventsBySection = new Map(
        tlParseEvents(text)
          .filter((event) => Number.isInteger(event.idx) && event.idx > 0)
          .map((event) => [event.idx - 1, event])
      );
      return starts.map((start, index) => {
        const event = eventsBySection.get(index);
        if (!event) return null;
        const boundary = /^##[ \t]/gm;
        boundary.lastIndex = start + 1;
        const nextHeading = boundary.exec(text);
        const end = nextHeading ? nextHeading.index : text.length;
        return { event, start, end, raw: text.slice(start, end).trim() };
      }).filter(Boolean);
    }
    function tlHistoryEligibleSections(md, cutoff) {
      if (!tlHistoryIsIsoDate(cutoff)) return [];
      return tlHistoryEventSections(md).filter(({ event, raw }) =>
        (event.done === true || !String(event.notes || '').trim()) &&
        !String(event.repeatMode || '').trim() &&
        !/^##[ \t]*EVENT\(REPEAT\)/i.test(raw) &&
        tlHistoryIsIsoDate(event.date) &&
        event.date <= cutoff
      );
    }
    function tlHistoryRemoveSections(md, sections) {
      let text = String(md || '');
      sections.slice().sort((a, b) => b.start - a.start).forEach(({ start, end }) => {
        text = text.slice(0, start) + text.slice(end);
      });
      return text;
    }
    // ## HOLIDAY：与 ## EVENT 同一套字段（多 holidayType），仅分割符不同；复用 tlParseBlock 解析（无 title 的块会被跳过）
    // ⚠️ 必须从 i=1 开始：split 后 blocks[0] 是「第一个 ## HOLIDAY 之前的所有内容」（通常含 ## EVENT 块），
    //    那段里的 - title 会被误当成 holiday；holiday 必然跟在它自己的 ## HOLIDAY 标记之后，故跳过 blocks[0] 即正确。
    function tlParseHolidays(md) {
      if (!md) return [];
      const out = [];
      const blocks = String(md).split(/^##[ \t]*HOLIDAY[ \t]*$/m);
      for (let i = 1; i < blocks.length; i++) {
        // 同理：假日块尾巴可能粘着后面的 ## EVENT（含 (REPEAT)）/ ## DIARY 块 → 先在该标记处截断
        //    （## DIARY 含 - title / - date，不截断会被误当成假日渲染）
        const cut = blocks[i].search(/^##[ \t]*(EVENT(?:\([^)]*\))?|DIARY)[ \t]*$/m);
        const h = tlParseBlock(cut >= 0 ? blocks[i].slice(0, cut) : blocks[i], i);
        if (h) out.push(h);
      }
      return out;
    }

    // ===== ## DIARY 解析 / 序列化（每天一条，keyed by date；行事历日期旁按钮打勾）=====
    // 块格式（桌面 + LITE 共用）：
    // ## DIARY
    // - date: `2026-09-20`
    // - title: `今日交易复盘`
    // - mood: `平稳`
    // - tags: `["投资","自我总结"]`
    // - weather: `多云`
    // - content:        ← 多行正文走代码块（与 Remark 同约定：非贪婪截取，避免吞掉后续 ## 块）
    // ```
    // 今天大盘震荡，持仓观察。
    // ```
    // - remark: `晚间复盘再核对数据`
    function tlParseDiaryBlock(block, idx) {
      let content = '';
      let head = block;
      const ci = block.indexOf('- content:');
      if (ci >= 0) {
        const base = ci + '- content:'.length;
        // 与 Remark 同一个坑：正文含 ``` 时不能在首个 ``` 处提前闭合
        const f = tlExtractFenced(block.slice(base));
        if (f.found) {
          content = f.body;
          // ⚠️ 只摘掉整段 content 區（含 - content: 與首尾圍欄），讓 remark 等「位於 content 之後」的欄位不被它隔斷而丟失
          if (f.endAbs >= 0) head = block.slice(0, ci) + block.slice(base + f.endAbs);
        }
      }
      const get = (name) => {
        const m = head.match(new RegExp('- ' + name + ': `([^`]*)`'));
        return m ? m[1] : '';
      };
      const date = get('date');
      if (!date) return null;       // 无日期的块无效（日记必须挂在某个日期上）
      let tags = [];
      try { const a = JSON.parse(get('tags') || '[]'); if (Array.isArray(a)) tags = tlNormalizeTags(a); } catch (e) {}
      return {
        idx,
        date,
        title: get('title'),
        mood: get('mood'),
        tags,
        weather: get('weather'),
        content,
        remark: get('remark')
      };
    }
    function tlParseDiaries(md) {
      if (!md) return [];
      const out = [];
      const blocks = String(md).split(/^##[ \t]*DIARY[ \t]*$/m);
      for (let i = 1; i < blocks.length; i++) {
        // ⚠️ 块尾可能黏着紧随其后的 ## EVENT / ## HOLIDAY / ## DIARY → 在最靠前的标记处截断
        const cut = blocks[i].search(/^##[ \t]*(EVENT(?:\([^)]*\))?|HOLIDAY|DIARY)[ \t]*$/m);
        const d = tlParseDiaryBlock(cut >= 0 ? blocks[i].slice(0, cut) : blocks[i], i);
        if (d) out.push(d);
      }
      return out;
    }
    function tlDiaryToMarkdown(d) {
      const tagsJson = JSON.stringify(Array.isArray(d.tags) ? d.tags : []);
      let s = '## DIARY \n';
      s += '- date: `' + tlMdEscape(d.date) + '`\n';
      s += '- title: `' + tlMdEscape(d.title || '') + '`\n';
      s += '- mood: `' + tlMdEscape(d.mood || '') + '`\n';
      s += '- tags: `' + tagsJson + '`\n';
      s += '- weather: `' + tlMdEscape(d.weather || '') + '`\n';
      const contentFence = tlRemarkFence(d.content);
      s += '- content:\n' + contentFence + '\n' + String(d.content || '') + '\n' + contentFence + '\n';
      s += '- remark: `' + tlMdEscape(d.remark || '') + '`\n';
      return s;
    }
    function tlDiaryOnDate(dateStr) {
      if (!TL_DIARY_FEATURE_ENABLED) return null;
      if (!tlCalDiaries || !tlCalDiaries.length) return null;
      return tlCalDiaries.find((d) => d.date === dateStr) || null;
    }
    // 📕「当天有日记」标记（月格日期数字旁、周/日视图列头日期旁**共用**，一个入口一处样式）。
    // ⚠️ 纯显示、故意不挂 onclick：这些格子单击＝选日，在 ~12px 的小图标上再开一个点击热区只会造成误点；
    //    要看/改日记 → 点格子选日，下方明细的日期标题上有可点的日记按钮 .ev-day-diary。
    function tlDiaryMarkHtml(date) {
      const dy = tlDiaryOnDate(date);
      if (!dy) return '';
      return '<span class="ev-diary-mark' + (dy.ro ? ' ro' : '') + '" title="' + tlEscapeHtml('日记：' + (dy.title || '（无标题）')) + '">\ud83d\udcd5</span>';
    }

    // ===== 序列化（与桌面 calendar 插件 eventsToMarkdown 逐字节对齐） =====
    function tlMdEscape(s) { return String(s == null ? '' : s).replace(/`/g, "'"); }
    function tlEventToMarkdown(ev) {
      const tagsJson = JSON.stringify(Array.isArray(ev.tags) ? ev.tags : []);
      const todoJson = JSON.stringify(Array.isArray(ev.todoIds) ? ev.todoIds : []);
      const color = '"' + String(ev.color || '').replace(/^"|"$/g, '') + '"';
      const rep = !!(ev.repeatMode && ev.repeatMode !== '');
      let s = (rep ? '## EVENT(REPEAT) ' : '## EVENT ') + '\n';
      s += '- title: `' + tlMdEscape(ev.title) + '`\n';
      s += '- date: `' + tlMdEscape(ev.date) + '`\n';
      if (ev.endDate && ev.endDate !== ev.date) s += '- endDate: `' + tlMdEscape(ev.endDate) + '`\n';
      if (ev.spanDisplay === 'first' || ev.spanDisplay === 'last' || ev.spanDisplay === 'today') s += '- spanDisplay: `' + ev.spanDisplay + '`\n';
      s += '- allDay: `' + (ev.allDay ? 'true' : 'false') + '`\n';
      // 完成状态：永远显式写出（与桌面 calendar 插件同一栏位、同一顺序）
      s += '- done: `' + (ev.done ? 'true' : 'false') + '`\n';
      s += '- startTime: `' + tlMdEscape(ev.startTime) + '`\n';
      s += '- endTime: `' + tlMdEscape(ev.endTime) + '`\n';
      s += '- location: `' + tlMdEscape(ev.location) + '`\n';
      s += '- color: `' + color + '`\n';
      s += '- tags: `' + tagsJson + '`\n';
      s += '- todoIds: `' + todoJson + '`\n';
      // 🆕 桌面便利贴 instance 数（>0 才写出，缺省 0 不写）
      if (ev.sticky > 0) s += '- sticky: `' + (ev.sticky | 0) + '`\n';
      if (rep) {
        s += '- repeatMode: `' + String(ev.repeatMode || '') + '`\n';
        s += '- repeatInterval: `' + String(ev.repeatInterval || '1') + '`\n';
        s += '- repeatWeekDay: `' + JSON.stringify(Array.isArray(ev.repeatWeekDay) ? ev.repeatWeekDay : []) + '`\n';
        s += '- repeatMonthDay: `' + String(ev.repeatMonthDay || '') + '`\n';
        s += '- repeatYearMonthDay: `' + String(ev.repeatYearMonthDay || '') + '`\n';
        s += '- repeatEndType: `' + String(ev.repeatEndType || 'never') + '`\n';
        s += '- repeatEndValue: `' + String(ev.repeatEndValue || '') + '`\n';
        s += '- repeatExcludeDates: `' + JSON.stringify(Array.isArray(ev.repeatExcludeDates) ? ev.repeatExcludeDates : []) + '`\n';
      }
      // Remark 围栏长度按备注内容动态加长（CommonMark：闭合围栏 ≥ 开启围栏），备注正文里的 ``` 不会再提前闭合
      s += '- Remark:\n' + tlRemarkFence(ev.notes) + '\n' + String(ev.notes || '') + '\n' + tlRemarkFence(ev.notes) + '\n';
      return s;
    }
    // ## HOLIDAY 序列化：字段顺序与用户实际写法对齐（在 todoIds 后多 holidayType，再 Remark），保证保存后 diff 干净
    function tlHolidayToMarkdown(h) {
      const tagsJson = JSON.stringify(Array.isArray(h.tags) ? h.tags : []);
      const todoJson = JSON.stringify(Array.isArray(h.todoIds) ? h.todoIds : []);
      const color = '"' + String(h.color || '').replace(/^"|"$/g, '') + '"';
      let s = '## HOLIDAY \n';
      s += '- title: `' + tlMdEscape(h.title) + '`\n';
      s += '- date: `' + tlMdEscape(h.date) + '`\n';
      if (h.endDate && h.endDate !== h.date) s += '- endDate: `' + tlMdEscape(h.endDate) + '`\n';
      s += '- allDay: `' + (h.allDay ? 'true' : 'false') + '`\n';
      s += '- done: `' + (h.done ? 'true' : 'false') + '`\n';
      s += '- startTime: `' + tlMdEscape(h.startTime) + '`\n';
      s += '- endTime: `' + tlMdEscape(h.endTime) + '`\n';
      s += '- location: `' + tlMdEscape(h.location) + '`\n';
      s += '- color: `' + color + '`\n';
      s += '- tags: `' + tagsJson + '`\n';
      s += '- todoIds: `' + todoJson + '`\n';
      s += '- holidayType: `' + tlMdEscape(h.holidayType || '') + '`\n';
      s += '- region: `' + tlMdEscape(h.region || 'cn') + '`\n';
      s += '- Remark:\n' + tlRemarkFence(h.notes) + '\n' + String(h.notes || '') + '\n' + tlRemarkFence(h.notes) + '\n';
      return s;
    }
    // 整份 calendar.md 序列化：events + holidays + diaries 都保留（保存任一类时若只写该类会把用户手写的其它类整体覆盖掉）
    function tlCalendarToMarkdown(events, holidays, diaries) {
      const head = '# 日历行程\n\n> 每条行程以 `## EVENT` 分隔，字段值写在反引号内，Remark 用代码块保存多行备注。\n\n';
      // 📎 保存时按 date 排序：EVENT（用现有 tlSorted：日期→全天→时间）与 DIARY（按日期）都排序，HOLIDAY 保持原序
      const evSorted = (events && events.length) ? tlSorted(events.slice()) : [];
      const diSorted = (diaries && diaries.length) ? diaries.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) : [];
      let body = evSorted.length ? evSorted.map(tlEventToMarkdown).join('\n') : '';
      if (holidays && holidays.length) {
        body += (body ? '\n' : '') + holidays.map(tlHolidayToMarkdown).join('\n');
      }
      if (diSorted.length) {
        body += (body ? '\n' : '') + diSorted.map(tlDiaryToMarkdown).join('\n');
      }
      return head + (body || '');
    }

    function tlFmtDate(d) {
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    // 🆕 2026-11-08：cr/cp 存檔用「本機 date + 本機 HH:mm」（24H、無秒）；
    //   只給寫入 cr/cp 的呼叫點用，⛔ 月曆格／表單／事件 date 仍一律用 tlFmtDate 純日期。
    function tlFmtDateTime(d) {
      return tlFmtDate(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    function tlTimeToMin(t) {
      const m = String(t || '').match(/^(\d{1,2}):(\d{2})/);
      return m ? (+m[1]) * 60 + (+m[2]) : 0;
    }
    function tlSorted(events) {
      return events.slice().sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
        return tlTimeToMin(a.startTime) - tlTimeToMin(b.startTime);
      });
    }
    function tlGenId() { return 'ev-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7); }
    function tlEscapeHtml(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    }
    function tlViewStickyRef(events) {
      if (!window.ViewStickyRules || typeof window.ViewStickyRules.buildRef !== 'function') return null;
      // 🆕 用「存盘里被自定义过的内置提醒规则」来生成这张贴（tlBuiltinViewRule，由 tlApplyCustomViewRules 捕获），
      //   没有存盘版才回退引擎默认的 BUILTIN_REMIND_RULE——这样维护窗里对「提醒」的标题／条件／通知等自定义才会落地。
      const rule = tlBuiltinViewRule || (window.ViewStickyRules.builtinRules ? window.ViewStickyRules.builtinRules()[0] : null);
      if (!rule) return null;
      return window.ViewStickyRules.buildRef(rule, events, tlCustomViewDeps());
    }
    // ===== 跨天行程辅助 =====
    // 🆕 自定义 VIEW 便利贴：使用者自己定「抓哪些行」的条件，做几张跟「🔔 提醒」同类的投影贴。
    //   条件＝关键词（任一／全部）＋ 标记（[[remind:]]／[[dl:]]／[[cp:]]）＋ 行型态，三个条件之间是 AND。
    //   引擎在 view-sticky-rules.js（独立插件档），规则存在主进程 data/view-sticky-rules.json；
    //   入口目前挂在便利贴窗的菜单「🧩 自定义 VIEW 便利贴设定维护作业」，以后也可以挂别处。
    //   ⚠️ 三条例外口径与 🔔 完全相同（key 前缀 __view__ → 内容不落盘／不可异动；窗体只读；外观照一般便利贴存盘）。
    let tlCustomViewRules = [];   // 规则档案的本会话复本：refs 是同步算出来的，不能就地 invoke
    let tlBuiltinViewRule = null; // 🆕 内置「提醒」规则的本会话复本（存盘版优先，否则引擎默认）；tlViewStickyRef 用它生成提醒贴
    function tlCustomViewDeps() {
      return {
        tlEscapeHtml: tlEscapeHtml, tlRenderInlineMarkdown: tlRenderInlineMarkdown,
        tlRenderNoteMarkers: tlRenderNoteMarkers, tlRenderTermDefs: tlRenderTermDefs,
        renderMarkdown: renderMarkdown, tlMdShort: tlMdShort
      };
    }
    function tlApplyCustomViewRules(rules) {
      const all = (window.ViewStickyRules && window.ViewStickyRules.normalizeList(rules)) || [];
      // 🆕 自定义规则：排除内置提醒（它单独走 tlViewStickyRef，不在这里重复生成）
      tlCustomViewRules = all.filter((rule) => !rule.builtin && rule.id !== '__builtin_remind__');
      // 🆕 捕获内置提醒规则（存盘版优先，否则引擎默认）——供 tlViewStickyRef 生成「提醒」贴，让自定义生效
      const b = all.filter((rule) => rule.id === '__builtin_remind__' || rule.builtin)[0];
      tlBuiltinViewRule = b || (window.ViewStickyRules ? window.ViewStickyRules.builtinRules()[0] : null);
    }
    // ★ 2026-12-27「延后投影贴」：132 事件下 2 条自订 VIEW 规则的 buildRefs 实测 ~8.2s，
    //   放在启动/open-sticky-notes 关键路径会把便利贴拖到 14.4s、主窗点「滚动」卡住。
    //   于是前置只做「按 calendar.md 正确路径读档」（~1ms），规则先暂存，待首屏与主窗显示后
    //   再套用并整份 sync（配合 tlStickyNoteRefs 拆缓存，13 张正式贴不再重复渲染 ~2.0s）。
    let tlPendingCustomViewRules = null;
    let tlDeferredRulesArmed = false;
    let tlDeferredRulesFired = false;
    function tlApplyCustomViewRulesNow(rules) {
      const before = tlCustomViewRules.map((x) => x.id + '|' + x.enabled).join(',');
      tlApplyCustomViewRules(rules);
      console.log('[tlLoadCustomViewRules] tlCustomViewRules after filter:', tlCustomViewRules.map(x => ({id: x.id, title: x.title, enabled: x.enabled})));
      if (tlCustomViewRules.map((x) => x.id + '|' + x.enabled).join(',') !== before) {
        console.log('[tlLoadCustomViewRules] calling tlPushStickyRefreshes(true)');
        tlPushStickyRefreshes(true);
      }
    }
    function tlFireDeferredCustomViewRules() {
      if (!tlDeferredRulesArmed || tlDeferredRulesFired) return;
      tlDeferredRulesFired = true;
      const armAt = Date.now();
      // ★ 2026-12-28：① 定位关键路径（__tlScrollLocateUntil）；② 信标落定后 260/700ms 补画窗口
      //   （__tlBeaconSettledAt + 1000ms）都不跑 ~8.2s 的规则计算，否则信标纠偏被冻住；
      //   超 30s 兜底不再等，避免投影贴永久缺席。
      // ★ 2026-12-31：`__tlBeaconSettledAt` 三态语义——undefined＝本页从未定位（⛔不挡，否则启动期
      //   自订投影贴会白等 30s 才出现）；0＝定位已开始但信标未落定（挡）；>0＝落定时间戳（挡至 +1000ms）。
      const guarded = () => (Date.now() - armAt < 30000) &&
        (Date.now() < (window.__tlScrollLocateUntil || 0) ||
         window.__tlBeaconSettledAt === 0 ||
         (window.__tlBeaconSettledAt > 0 && Date.now() < (window.__tlBeaconSettledAt + 1000)));
      const run = () => {
        if (!tlDeferredRulesArmed || !tlPendingCustomViewRules) return;
        if (guarded()) { setTimeout(run, 150); return; }
        const idle = (cb) => (typeof requestIdleCallback === 'function')
          ? requestIdleCallback(cb, { timeout: 3000 })
          : setTimeout(cb, 200);
        idle(() => {
          if (!tlDeferredRulesArmed || !tlPendingCustomViewRules) return;
          // ★ 空闲回调可能在排队后、定位开始前才触发 → 再核一次保护门，避免抢跑
          if (guarded()) { setTimeout(run, 150); return; }
          const rules = tlPendingCustomViewRules;
          tlPendingCustomViewRules = null;
          tlDeferredRulesArmed = false;
          try { tlApplyCustomViewRulesNow(rules); }
          catch (e) { console.error('[tlLoadCustomViewRules] deferred apply error:', e); }
        });
      };
      setTimeout(run, 300);
    }
    function tlQueueDeferredCustomViewRules(rules) {
      tlPendingCustomViewRules = rules;
      if (tlDeferredRulesArmed) return;
      tlDeferredRulesArmed = true;
      tlDeferredRulesFired = false;
      // ★ 2026-12-31：启动即触发（不再等「主窗显示」或 30s 兜底），否则 --sticky 启动后
      //   翻页清单只会有内置「🔔 提醒」，自订投影贴（如「# 分页签显示」）要等用户滚动唤出主窗才出现。
      //   安全性由 tlFireDeferredCustomViewRules 自带三层门保证：① 延迟 300ms 不挡 open-sticky-notes 首屏；
      //   ② guarded() 在定位关键路径（__tlScrollLocateUntil）与信标落定+1000ms 内不重算（含空闲回调二次核）；
      //   ③ requestIdleCallback + armAt<30000ms 硬兜底。主窗隐藏时提前在空闲时段算完，滚动显示时反而更快。
      tlFireDeferredCustomViewRules();
    }
    // 启动时拉一次；维护窗存档后主进程会推 view-sticky-rules-changed 过来（不必轮询）。
    //   opts.defer=true：仅读档排队，不立即套用/重算（供 init() 在 open-sticky-notes 前调用）。
    function tlLoadCustomViewRules(filePath, opts) {
      if (!window.electronAPI || typeof window.electronAPI.invoke !== 'function') return Promise.resolve();
      // ★ 规则前置读档：init() 把 externalFilePath 传进来，主进程据此直接读 calendar.md 同目录的
      //   view-sticky-rules.json（此时 stickyNoteFile 尚未设定），避免 fallback 读空规则。
      const arg = filePath ? { file: String(filePath) } : undefined;
      return Promise.resolve(window.electronAPI.invoke('vsr-list', arg)).then((r) => {
        console.log('[tlLoadCustomViewRules] vsr-list raw:', r);
        const rules = r && Array.isArray(r.rules) ? r.rules : [];
        console.log('[tlLoadCustomViewRules] rules count:', rules.length, 'ids:', rules.map(x => x.id));
        if (opts && opts.defer) { tlQueueDeferredCustomViewRules(rules); return rules; }
        tlApplyCustomViewRulesNow(rules);
      }).catch((e) => { console.error('[tlLoadCustomViewRules] error:', e); });
    }
    if (window.electronAPI && typeof window.electronAPI.onViewStickyRulesChanged === 'function') {
      window.electronAPI.onViewStickyRulesChanged((rules) => {
        // 启动期已排队延后套用 → 只更新待套用规则（open-sticky-notes 的 reloadAndNotify 会推一次，
        // 不可在这里立刻 tlPushStickyRefreshes(true)，否则 8.2s 投影贴计算又挡住主窗显示）
        if (tlDeferredRulesArmed) { tlPendingCustomViewRules = rules; return; }
        tlApplyCustomViewRulesNow(rules);
      });
    }
    function tlCustomViewStickyRefs(events) {
      if (!window.ViewStickyRules || !tlCustomViewRules.length) {
        console.log('[tlCustomViewStickyRefs] SKIP ViewStickyRules?', !!window.ViewStickyRules, 'rules.length:', tlCustomViewRules.length);
        return [];
      }
      const refs = window.ViewStickyRules.buildRefs(tlCustomViewRules, events, tlCustomViewDeps());
      console.log('[tlCustomViewStickyRefs] rules:', tlCustomViewRules.length, 'events:', events.length, '→ refs:', refs.length, refs.map(r => ({key: r.key, title: r.title})));
      return refs;
    }
    tlLoadCustomViewRules();
    // 🆕 桌面便利贴清单：把 sticky>0 的事件展开成 [{key,idx,html}]（key = 事件 uid，供桌面便利贴窗口定位）
    //    evpN 是当前 Markdown 分块位置生成的临时 key，重排事件后可能变化；刷新时由标题/日期回退定位旧便利贴。
    //    html 复用主程式 tlRenderNotes/renderMarkdown 管线（含 [[cp:]]→✅、[[dl:]]→📅、checkbox），
    //    渲染好的 HTML 交给便利贴窗口显示 → 单一可信来源，两处渲染永不漂移。
    // ★ 2026-12-26/27：启动期 tlStickyNoteRefs 被 open-sticky-notes / tlLoadCustomViewRules /
    //   view-sticky-rules-changed / tlPushStickyRefreshes 连续重复调用，每次都把 tl*+gp* 两套
    //   引擎全档展开一遍（实测 ~6.4 万次调用 / 10s）。
    //   ★「拆缓存」：按依赖维度拆成三层独立缓存——
    //     · VIEW/自订投影贴：依赖「事件指纹 + VIEW 规则」
    //     · 正式便利贴：仅依赖「事件指纹」（规则异步到达时不再重算 13 张 ~2.0s）
    //     · 临时便利贴：依赖「事件指纹 + tempUids」
    //   文档或设定一改对应指纹即失效，⛔不写回 .md、不跨会话。
    let _tlStickyRefsCacheKey = null;
    let _tlStickyRefsCache = null;
    let _tlViewRefsCacheKey = null;
    let _tlViewRefsCache = null;
    let _tlUserRefsCacheKey = null;
    let _tlUserRefsCache = null;
    let _tlTempRefsCacheKey = null;
    let _tlTempRefsCache = null;
    function tlStickyRefsFingerprint(list) {
      let s = list.length + '#';
      for (let i = 0; i < list.length; i++) {
        const ev = list[i] || {};
        s += String(ev.uid || '') + ':' + tlFpSample(String(ev.title || '')) + ':' +
          tlFpFull(String(ev.notes || '')) + ':' + (parseInt(ev.sticky, 10) || 0) + ':' +
          String(ev.ro ? ev.src || '' : '') + '|';
      }
      return s;
    }
    // 单张便利贴 ref 构造：全量 tlStickyNoteRefs 与保存后的「快推单贴」共用同一口径
    function tlBuildStickyRef(ev, idx, isTemp) {
      const key = ev.uid || ((ev.title || '') + '|' + (ev.date || ''));
      const html = (typeof tlRenderNotes === 'function') ? tlRenderNotes(ev.notes, ev.uid || key, true, ev) : '';
      const titleHtml = (typeof tlRenderInlineMarkdown === 'function') ? tlRenderInlineMarkdown(ev.title || '') : '';
      const titleNode = document.createElement('div');
      titleNode.innerHTML = titleHtml;
      const title = (titleNode.textContent || titleNode.innerText || ev.title || '').replace(/\s+/g, ' ').trim();
      const ref = {
        key: key, idx: idx || 0, html: html, titleHtml: titleHtml, title: title,
        date: ev.date || '', endDate: ev.endDate || '',
        color: ev.color || '', done: !!ev.done, tags: Array.isArray(ev.tags) ? ev.tags : [],
        notes: ev.notes || '',
        spanDisplay: ev.spanDisplay || '',
        src: ev.ro ? String(ev.src || '') : ''
      };
      if (isTemp) ref.temp = true;
      return ref;
    }
    // 保存回包前只刷新被编辑的这一张（~几 ms），不触发 8–12s 的 VIEW 投影贴全档重算
    function tlPushOneStickyRefresh(ev, idx) {
      if (!ev || !window.electronAPI || !window.electronAPI.send) return false;
      if (typeof tlStickyNotesOpen !== 'undefined' && !tlStickyNotesOpen) return false;
      const n = parseInt(ev.sticky, 10) || 0;
      const isTemp = n <= 0 && typeof tlTempStickyUids !== 'undefined' && tlTempStickyUids.has(ev.uid);
      if (!(n > 0) && !isTemp) return false;
      const first = (idx == null || !Number.isFinite(+idx)) ? 0 : +idx;
      const last = (idx == null || !Number.isFinite(+idx)) ? (isTemp ? 0 : n - 1) : first;
      for (let i = first; i <= last; i++) {
        window.electronAPI.send('sticky-note-refresh', tlBuildStickyRef(ev, i, isTemp));
      }
      return true;
    }
    // 全量便利贴 refs（含自订 VIEW 投影贴重算）延后到空闲、连续编辑合并成一次
    let tlDeferredRefreshesTimer = null;
    let tlDeferredRefreshesForce = false;
    let tlDeferredFastRefresh = null;
    function tlSchedulePushStickyRefreshes(force, ev, idx) {
      if (force) tlDeferredRefreshesForce = true;
      if (ev) tlDeferredFastRefresh = { ev, idx };
      if (tlDeferredRefreshesTimer) return;
      tlDeferredRefreshesTimer = setTimeout(() => {
        tlDeferredRefreshesTimer = null;
        const f = tlDeferredRefreshesForce;
        tlDeferredRefreshesForce = false;
        const fast = tlDeferredFastRefresh;
        tlDeferredFastRefresh = null;
        const run = () => {
          try {
            if (fast) tlPushOneStickyRefresh(fast.ev, fast.idx);
            tlPushStickyRefreshes(f);
          } catch (e) { console.error('[TodoList] 延后便利贴刷新失败:', e); }
        };
        if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 3000 });
        else setTimeout(run, 0);
      }, 150);
    }
    function tlStickyNoteRefs(events) {
      // ⚠️ 无参时务必走「实时」事件全集（tlLiveCalEvents），而非 tlCalEvents 快照：
      //    tlCalEvents 只有在「事件视图重绘」时才会把 include 进来的 calendar-*.md 事件并入
      //    （见 tlRenderEventsContent 的 `if(!calEventsView) return` 门控）；一旦重绘没跑或滞后，
      //    tlCalEvents 就是「include 未合并」的旧快照 → 外部档（如 calendar-我的iphone.md）的事件
      //    会在便利贴里整批消失。tlLiveCalEvents() 直接重读 textarea 并 .concat(tlIncludedEvents)，
      //    与 tlPushStickyRefreshes 同一数据源，保证 include 事件不漏。tlPushStickyRefreshes 已用它，这里补齐。
      const list = Array.isArray(events) ? events : tlLiveCalEvents();
      const _fp = tlStickyRefsFingerprint(list);
      const _rulesKey = JSON.stringify([tlCustomViewRules, tlBuiltinViewRule]);
      const _tempKey = Array.from(tlTempStickyUids).sort().join(',');
      const _key = _fp + '||' + _rulesKey + '||' + _tempKey;
      if (_tlStickyRefsCache && _tlStickyRefsCacheKey === _key) return _tlStickyRefsCache;

      // ① VIEW/自订投影贴（有内容才出现；清单、翻页、分体开窗都从这里拿）
      const _vKey = _fp + '||' + _rulesKey;
      let viewRefs;
      if (_tlViewRefsCache && _tlViewRefsCacheKey === _vKey) {
        viewRefs = _tlViewRefsCache;
      } else {
        const viewRef = tlViewStickyRef(list);
        // 🆕 自订投影贴紧跟在 🔔 之后，再才是使用者自己设的便利贴。
        //    与 🔔 的差别（2026-10-27 使用者要求）：自订规则「有条件但 0 命中」也照建一张，
        //    贴面写明「这个条件没抓到任何行」——静默消失会让人分不清是规则没生效还是行程里真的没有。
        const customRefs = tlCustomViewStickyRefs(list).map((ref) => {
          // 🆕 标题同样经 tlRenderInlineMarkdown 渲染后再取纯文字，与下方「使用者自己设的便利贴」
          //    同一管线：避免 VIEW 投影贴清单里出现原始 # ／ <BIG> 等 Markdown 样式符号
          //    （一般便利贴清单不会显示 MD 样式，VIEW 贴应与之保持一致；贴面标题仍用 titleHtml 渲染，不受影响）。
          const tNode = document.createElement('div');
          tNode.innerHTML = ref.titleHtml || '';
          const plain = (tNode.textContent || tNode.innerText || ref.title || '').replace(/\s+/g, ' ').trim();
          return Object.assign({}, ref, { title: plain });
        });
        console.log('[tlStickyNoteRefs] builtin:', viewRef ? 1 : 0, 'custom:', customRefs.length, '→ total before user:', (viewRef ? 1 : 0) + customRefs.length);
        viewRefs = [];
        if (viewRef) viewRefs.push(viewRef);
        customRefs.forEach((ref) => viewRefs.push(ref));
        _tlViewRefsCacheKey = _vKey;
        _tlViewRefsCache = viewRefs;
      }

      // ② 正式便利贴（sticky>0）：只依赖事件指纹，与 VIEW 规则完全解耦
      let userRefs;
      if (_tlUserRefsCache && _tlUserRefsCacheKey === _fp) {
        userRefs = _tlUserRefsCache;
      } else {
        userRefs = [];
        list.forEach((ev) => {
          const n = parseInt(ev && ev.sticky, 10) || 0;
          if (n > 0) {
            for (let i = 0; i < n; i++) userRefs.push(tlBuildStickyRef(ev, i, false));
          }
        });
        _tlUserRefsCacheKey = _fp;
        _tlUserRefsCache = userRefs;
      }

      // ③ 临时便利贴：仅本会话、不落盘；右键「临时开启为便利贴」加入的普通行程（sticky=0）
      const _tKey = _fp + '||' + _tempKey;
      let tempRefs;
      if (_tlTempRefsCache && _tlTempRefsCacheKey === _tKey) {
        tempRefs = _tlTempRefsCache;
      } else {
        tempRefs = [];
        tlTempStickyUids.forEach(function (uid) {
          const ev = list.find(function (e) { return e && e.uid === uid; });
          if (!ev) return;
          if ((parseInt(ev.sticky, 10) || 0) > 0) return; // 已正式设为便利贴 → 交给 ②
          tempRefs.push(tlBuildStickyRef(ev, 0, true));
        });
        _tlTempRefsCacheKey = _tKey;
        _tlTempRefsCache = tempRefs;
      }

      const out = viewRefs.concat(userRefs, tempRefs);
      _tlStickyRefsCacheKey = _key;
      _tlStickyRefsCache = out;
      return out;
    }
    // 🆕 主程式事件变更后，把便利贴最新状态推给主进程（再由主进程中转给便利贴窗）
    //   ⚠️ 关键：集合（key#idx 清单）变了时必须整份 sticky-note-sync。
    //      以前一律只发逐张 sticky-note-refresh → 主进程的 stickyNoteOrder 停在开窗那一刻，
    //      事后新增／减少的便利贴永远进不了翻页清单（症状：翻页窗「第 9 / 9 张」，
    //      而 ☰ 清单现场查询已经 12 张；点清单第 12 项才把整份重开、数字才对上）。
    let tlLastStickySet = '';   // 上次推过的便利贴集合指纹（有序 key#idx）
    let tlTempStickyUids = new Set();   // 🆕 临时便利贴：本会话内存持有、未写入 calendar.md 的普通行程 uid 集合
    // 便利贴清单要用「实时」事件全集：行程视图没重绘过时 tlCalEvents 可能是旧快照
    //   （例如刚在 include 档里新建完，calEventsView 已关 → tlRenderEventsContent 没跑），
    //   那样 refs 里就没有新贴、指纹不变 → 主进程收不到 sync → 翻页清单永远少一张。
    //   ⚠️ 只有当前文件确实是 calendar.md 才重新解析：否则 taskText 装的是别的文件，会把清单洗成空。
    function tlLiveCalEvents() {
      try {
        if (typeof isCalendarMdDoc === 'function' && isCalendarMdDoc()) {
          const ta = document.getElementById('taskText');
          if (ta && typeof ta.value === 'string') return tlAllEvents(ta.value);
        }
      } catch (e) { /* 解析失败就用现有快照 */ }
      return tlCalEvents;
    }
    // 🆕 把「全部行程（含未设便利贴的普通行程）」压成比对/显示所需的精简结构，随 sticky-note-sync
    //    一并交给主进程，供便利贴窗「找出相同的项目」搜到 VIEW 投影贴的「来源行程」（普通行程没上便利贴
    //    清单，原本只在便利贴目录里找不到）与「其它普通行程」里的相同内容。
    //    只挑「有备注内容」且「有 uid」的行程：① 无备注不可能命中；② 没 uid 无法定位/打开。
    function tlCompactStickyEvents(events) {
      const list = Array.isArray(events) ? events : (Array.isArray(tlCalEvents) ? tlCalEvents : []);
      return list
        .filter((ev) => ev && String(ev.notes || '').trim() && (ev.uid || ''))
        .map((ev) => ({
          uid: ev.uid || '',
          title: ev.title || '',
          date: ev.date || '',
          endDate: ev.endDate || '',
          // 手动定位点日期消歧要按「显示日」口径匹配，便利贴窗收不到原始事件对象，故一并下发
          spanDisplay: ev.spanDisplay || '',
          // 便利贴旗标：手动定位名称清单要显示「该选项是否有便利贴」
          sticky: Math.max(0, parseInt(ev.sticky, 10) || 0),
          // ⚠️ 只有 INCLUDE(ro) 行程才带 src（与主进程目录一致：普通档 src 恒空＝主档）
          src: ev.ro ? String(ev.src || '') : '',
          notes: ev.notes || ''
        }));
    }
    function tlPushStickyRefreshes(force) {
      // 🆕 force=true 时不被 tlStickyNotesOpen 守卫拦截（规则刚加载时便利贴可能还没开）：
      //    先算好 refs、记好指纹，等下一次 open-sticky-notes 会重新调用 tlStickyNoteRefs() 拿最新集合。
      if (!force && typeof tlStickyNotesOpen !== 'undefined' && !tlStickyNotesOpen) {
        return;
      }
      if (!window.electronAPI || !window.electronAPI.send) return;
      const liveEvents = tlLiveCalEvents();
      const refs = tlStickyNoteRefs(liveEvents);
      console.log('[tlPushStickyRefreshes] force=', force, 'refs count:', refs.length, 'keys:', refs.map(r => r.key));
      const setSig = refs.map((ref) => ref.key + '#' + (+ref.idx || 0)).join(',');
      const prevSig = tlLastStickySet;
      tlLastStickySet = setSig;
      // 本会话第一次推：主进程刚由 open-sticky-notes 播种，只记指纹、不重复整份同步
      // force：调用方刚确定集合变了（新建便利贴）→ 无论指纹都要整份同步一次
      if (force || (prevSig && setSig !== prevSig)) {
        // 集合变了（张数增减 / 换行程）→ 整份同步，主进程才知道翻页清单多了或少了哪几张；
        // sync 本身会按分量刷新已存在的窗并补建新窗，不必再逐张发 refresh
        // 🆕 events：全部行程（含普通行程），供便利贴窗 find-same 找回 VIEW 来源行程与跨行程相同内容
        try { window.electronAPI.send('sticky-note-sync', { notes: refs, events: tlCompactStickyEvents(liveEvents) }); } catch (err) {}
        return;
      }
      refs.forEach((ref) => { window.electronAPI.send('sticky-note-refresh', ref); });
    }

    // ========== 🆕 临时便利贴：把普通行程（sticky=0）临时开成桌面便利贴，不写入 calendar.md ==========
    function tlInjectTempStickyStyle() {
      if (document.getElementById('tlTempStickyStyle')) return;
      const s = document.createElement('style');
      s.id = 'tlTempStickyStyle';
      s.textContent =
        // 只描「卡片容器」，不描备注子行的小圆点（.md-unit-edit / .ev-cb 等也都带 data-uid）
        '.ev-item.tl-temp-sticky,.ev-chip.tl-temp-sticky,.ev-block.tl-temp-sticky,.tl-repeat-ov-item.tl-temp-sticky{outline:2px dashed #f5c518;outline-offset:-2px}' +
        // 列表行标题上的「📌 临时便利贴」按钮：与既有 ev-sticky-flag 并列，虚线框＝临时
        '.ev-item .ev-title .ev-temp-sticky-btn{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-width:22px;min-height:22px;padding:2px 4px;border:1px dashed #f5c518;border-radius:999px;background:transparent;color:inherit;font-size:11px;line-height:1;cursor:pointer;opacity:.72;margin-left:2px}' +
        '.ev-item .ev-title .ev-temp-sticky-btn:hover{opacity:1;background:rgba(245,197,24,.14)}' +
        '.ev-item .ev-title .ev-temp-sticky-btn.active{opacity:1;background:rgba(245,197,24,.22);border-style:solid}' +
        '.tl-event-ctx-menu{position:fixed;z-index:9999;min-width:170px;background:var(--ev-card,#1e293b);color:var(--ev-text,#e2e8f0);border:1px solid var(--ev-border,#334155);border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.35);padding:6px;font-size:13px}' +
        '.tl-event-ctx-menu button{display:block;width:100%;text-align:left;background:transparent;border:0;color:inherit;padding:7px 10px;border-radius:6px;cursor:pointer;font-size:13px}' +
        '.tl-event-ctx-menu button:hover{background:var(--ev-hover,#334155)}';
      document.head.appendChild(s);
    }
    // 卡片容器选择器（避开同样带 data-uid 的备注子行元素）
    function tlTempStickyCardQuery(uid) {
      const q = String(uid).replace(/"/g, '\\"');
      return ['.ev-item[data-uid="' + q + '"]', '.ev-chip[data-uid="' + q + '"]',
              '.ev-block[data-uid="' + q + '"]', '.tl-repeat-ov-item[data-uid="' + q + '"]'].join(',');
    }
    // 同步「临时便利贴」的视觉状态：卡片描边 + 列表行按钮文字/高亮（重绘后由 tlAfterCalRender 重刷）
    function tlRefreshTempStickyMarks() {
      tlInjectTempStickyStyle();
      document.querySelectorAll('.tl-temp-sticky').forEach(function (el) { el.classList.remove('tl-temp-sticky'); });
      document.querySelectorAll('.ev-temp-sticky-btn').forEach(function (btn) {
        const on = tlIsTempSticky(btn.getAttribute('data-uid'));
        btn.classList.toggle('active', on);
        btn.title = on ? '已临时开启为便利贴 · 点击关闭（仅本会话，未写入 calendar.md）'
                       : '临时开启为便利贴（仅本会话，未写入 calendar.md）';
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      tlTempStickyUids.forEach(function (uid) {
        document.querySelectorAll(tlTempStickyCardQuery(uid)).forEach(function (el) {
          if (el.classList) el.classList.add('tl-temp-sticky');
        });
      });
    }
    function tlIsTempSticky(uid) { return !!uid && tlTempStickyUids.has(uid); }
    // ========== 🆕 当日临时便利贴（固化逻辑，无开关） ==========
    //   日期=今天 且（结束日期=今天 或 空白）的普通行程，默认就是临时便利贴。
    //   不写 calendar.md，重开应用即消失；这里只负责把 uid 播种进本会话临时集合。
    let tlAutoTempTodayUids = new Set();   // 仅由本固化逻辑加入的 uid，供诊断/去重，不提供关闭入口
    function tlIsTodayEvent(ev, today) {
      if (!ev || !ev.date) return false;
      const d = String(ev.date);
      const end = String(ev.endDate == null ? '' : ev.endDate).trim();
      return d === today && (!end || end === today);
    }
    function tlCollectAutoTempTodayUids() {
      const today = tlFmtDate(new Date());
      return tlLiveCalEvents().filter(function (ev) {
        return !!ev && !!ev.uid && (parseInt(ev.sticky, 10) || 0) <= 0 && tlIsTodayEvent(ev, today);
      }).map(function (ev) { return ev.uid; });
    }
    // opts.sync=false 供启动时只播种、等 open-sticky-notes 一起下发；返回本次新加入张数。
    function tlApplyAutoTempToday(opts) {
      const sync = !opts || opts.sync !== false;
      let changed = 0;
      tlCollectAutoTempTodayUids().forEach(function (uid) {
        if (!uid || tlTempStickyUids.has(uid)) return;
        tlTempStickyUids.add(uid);
        tlAutoTempTodayUids.add(uid);
        changed++;
      });
      if (sync) {
        tlRefreshTempStickyMarks();
        if (typeof tlUpdateStickyBadge === 'function') tlUpdateStickyBadge();
        if (typeof tlPushStickyRefreshes === 'function') tlPushStickyRefreshes(true);
      }
      return changed;
    }
    function tlInitAutoTempToday() { return tlApplyAutoTempToday({ sync: false }); }
    // 列表行 📌 按钮：已临时开启则关闭，否则开启
    async function tlToggleTempSticky(uid) {
      if (tlIsTempSticky(uid)) await tlCloseTempSticky(uid);
      else await tlOpenEventAsTempSticky(uid);
    }
    // ★ v362：定位前若目标事件没有便利贴，先询问是否临时开启（供 locate / whereuse 共用）。
    window.tlOfferTempStickyForLocate = async function (info) {
      if (!info || !window.confirm) return false;
      const events = tlLiveCalEvents();
      const wanted = tlNormManualTitle(info.title || '');
      const date = String(info.date || '');
      const dateOk = (ev) => {
        const start = String(ev && ev.date || '');
        const end = String(ev && ev.endDate || '');
        if (start === date || end === date) return true;
        return !!(start && end && date >= start && date <= end);
      };
      const ev = info.uid
        ? events.find((x) => x && String(x.uid || '') === String(info.uid))
        : events.find((x) => x && wanted && tlNormManualTitle(x.title) === wanted && dateOk(x));
      if (!ev || !ev.uid) return false;
      if ((parseInt(ev.sticky, 10) || 0) > 0 || tlIsTempSticky(ev.uid)) return true;
      const ok = window.confirm('找不到便利貼「' + String(info.title || '').slice(0, 40) + '」。\n\n' +
        '是否將此日程事件臨時設為便利貼並繼續定位？\n（僅本次使用有效，不會寫入 calendar.md）');
      if (!ok) return false;
      return await tlOpenEventAsTempSticky(ev.uid);
    };
    // ★ v372：名称/术语胶囊跳转也要先问临时便利贴——由围栏索引反查目标事件。
    window.tlOfferTempStickyForGpName = async function (name, isTerm) {
      if (!name || !window.tlOfferTempStickyForLocate) return false;
      const map = isTerm
        ? ((typeof tlCollectGpTermFences === 'function') ? tlCollectGpTermFences() : null)
        : ((typeof tlCollectGpNames === 'function') ? tlCollectGpNames() : null);
      if (!map || typeof map.get !== 'function') return false;
      const arr = map.get(String(name).toLowerCase()) || [];
      const hit = arr[0];
      if (!hit || !hit.title) return false;
      return window.tlOfferTempStickyForLocate({ uid: hit.uid, title: hit.title, date: hit.date });
    };
    // 临时开启为便利贴（仅本会话，不落盘）
    async function tlOpenEventAsTempSticky(uid) {
      if (!uid) return false;
      const events = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : tlCalEvents;
      const ev = Array.isArray(events) ? events.find(function (e) { return e && e.uid === uid; }) : null;
      if (!ev) { if (typeof showToast === 'function') showToast('找不到该行程（内容可能已被修改）', 'danger'); return false; }
      if ((parseInt(ev.sticky, 10) || 0) > 0) return await tlFocusStickyNote(uid); // 已是正式便利贴 → 直接跳转
      tlTempStickyUids.add(uid);
      if (typeof tlUpdateStickyBadge === 'function') tlUpdateStickyBadge();
      tlRefreshTempStickyMarks();
      let opened = (typeof tlStickyNotesOpen !== 'undefined') && tlStickyNotesOpen;
      if (!opened) {
        if (typeof tlOpenStickyNotes === 'function') await tlOpenStickyNotes();
        opened = (typeof tlStickyNotesOpen !== 'undefined') && tlStickyNotesOpen;
      } else {
        if (typeof tlPushStickyRefreshes === 'function') tlPushStickyRefreshes(true);
      }
      if (!opened || !window.electronAPI || !window.electronAPI.invoke) return false;
      try {
        const result = await window.electronAPI.invoke('focus-sticky-note', { key: ev.uid || uid, idx: 0 });
        if (result === false || (result && (result.missing || result.success === false))) return false;
      } catch (e) { return false; }
      if (typeof showToast === 'function') showToast('已临时开启为便利贴（仅本会话，未写入文件）', 'success');
      return true;
    }
    // 关闭临时便利贴：从内存移除；翻页模式同步移除，分体模式额外发 close 关窗
    async function tlCloseTempSticky(uid) {
      if (!uid || !tlTempStickyUids.has(uid)) return;
      tlTempStickyUids.delete(uid);
      if (typeof tlUpdateStickyBadge === 'function') tlUpdateStickyBadge();
      tlRefreshTempStickyMarks();
      if ((typeof tlStickyNotesOpen !== 'undefined') && tlStickyNotesOpen && typeof tlPushStickyRefreshes === 'function') {
        tlPushStickyRefreshes(true);
      }
      if (window.electronAPI && window.electronAPI.invoke) {
        try { await window.electronAPI.invoke('sticky-note-close', { key: uid, idx: 0 }); } catch (e) {}
      }
    }
    // 跳转到已临时开启的便利贴（不走 tlFocusStickyNote 的 sticky>0 守卫）
    async function tlFocusTempSticky(uid, unit) {
      if (!window.electronAPI || !window.electronAPI.invoke) return;
      if (!((typeof tlStickyNotesOpen !== 'undefined') && tlStickyNotesOpen)) {
        if (typeof tlOpenStickyNotes === 'function') await tlOpenStickyNotes();
      }
      try { await window.electronAPI.invoke('focus-sticky-note', { key: uid, idx: 0, focusUnit: unit || undefined }); } catch (e) {}
    }
    // 🆕 从右击目标反推「被右击的那笔小事件(群)」定位描述（坐标优先，文本兜底）。
    //   与主窗卡片、便利贴正文共用同一套 tlRenderNotes → data-line / data-start+data-end 完全一致，
    //   故可直接作为便利贴窗匹配的权威键；text 作为只读区块（无编辑按钮）的兜底匹配。
    function tlCtxUnitOf(target) {
      if (!target || !target.closest) return null;
      const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
      // ① 编辑小圆点：坐标最精确
      const editBtn = target.closest('.ev-md-edit, .md-unit-edit');
      if (editBtn) {
        if (editBtn.classList.contains('ev-md-edit')) {
          const line = editBtn.getAttribute('data-line');
          if (line != null) {
            const c = editBtn.closest('.ev-md-check') || editBtn;
            return { kind: 'check', line: parseInt(line, 10), text: norm(c.textContent) };
          }
        } else {
          const s = editBtn.getAttribute('data-start'), e = editBtn.getAttribute('data-end'), t = editBtn.getAttribute('data-type');
          if (s != null && e != null) {
            const c = editBtn.closest('.md-unit') || editBtn;
            return { kind: 'block', start: parseInt(s, 10), end: parseInt(e, 10), type: t || '', text: norm(c.textContent) };
          }
        }
      }
      // ② checkbox 行：命中文字也认得到（.ev-cb 带 data-line）
      const checkWrap = target.closest('.ev-md-check');
      if (checkWrap) {
        const cb = checkWrap.querySelector('.ev-cb[data-line]');
        if (cb) { const line = cb.getAttribute('data-line'); if (line != null) return { kind: 'check', line: parseInt(line, 10), text: norm(checkWrap.textContent) }; }
      }
      // ③ 区块：命中文字（.md-unit 容器，含只读 gp 外框）
      const unitDiv = target.closest('.md-unit');
      if (unitDiv) {
        const btn = unitDiv.querySelector('.md-unit-edit[data-start]');
        if (btn) {
          const s = btn.getAttribute('data-start'), e = btn.getAttribute('data-end'), t = btn.getAttribute('data-type');
          if (s != null && e != null) return { kind: 'block', start: parseInt(s, 10), end: parseInt(e, 10), type: t || '', text: norm(unitDiv.textContent) };
        }
        // 只读区块（无编辑按钮）：纯文本兜底
        return { kind: 'block', start: -1, end: -1, type: '', text: norm(unitDiv.textContent) };
      }
      return null;
    }
    // 🆕 唯讀行程「編輯小圓點」左鍵：不進編輯，直接開同一套事件右鍵選單
    //    （右鍵由全域 contextmenu 監聽處理；兩條路都帶 tlCtxUnitOf 反推的 unit → 跳轉可精確定位該筆小事件）
    function tlOpenRoDotMenu(e) {
      if (!e) return;
      e.preventDefault(); e.stopPropagation();
      const dot = e.currentTarget;
      const uid = dot && dot.getAttribute('data-uid');
      if (!uid) return;
      const ev = (typeof tlCalEvents !== 'undefined' && Array.isArray(tlCalEvents))
        ? tlCalEvents.find(function (x) { return x && x.uid === uid; }) : null;
      if (!ev) return;
      tlShowEventCtxMenu(ev, e.clientX || 0, e.clientY || 0, tlCtxUnitOf(dot));
    }
    // 行程卡片右键菜单
    function tlShowEventCtxMenu(ev, x, y, unit) {
      let menu = document.getElementById('tlEventCtxMenu');
      if (!menu) {
        menu = document.createElement('div');
        menu.id = 'tlEventCtxMenu';
        menu.className = 'tl-event-ctx-menu';
        menu.style.display = 'none';
        menu.innerHTML =
          '<button type="button" data-tl-ev-act="open-temp">📌 临时开启为便利贴</button>' +
          '<button type="button" data-tl-ev-act="close-temp">✕ 关闭临时便利贴</button>' +
          '<button type="button" data-tl-ev-act="focus">🔍 跳转到便利贴</button>' +
          '<button type="button" data-tl-ev-act="edit">✎ 编辑事件</button>';
        document.body.appendChild(menu);
        menu.addEventListener('click', function (ce) {
          const act = ce.target.getAttribute && ce.target.getAttribute('data-tl-ev-act');
          if (!act) return;
          menu.style.display = 'none';
          const uid = menu.__uid;
          if (act === 'open-temp') tlOpenEventAsTempSticky(uid);
          else if (act === 'close-temp') tlCloseTempSticky(uid);
          else if (act === 'focus') { if (tlIsTempSticky(uid)) tlFocusTempSticky(uid, menu.__unit); else tlFocusStickyNote(uid, 0, menu.__unit); }
          else if (act === 'edit') { if (typeof tlOpenEventForm === 'function') tlOpenEventForm(uid); }
        });
        document.addEventListener('click', function () { menu.style.display = 'none'; }, true);
      }
      const isSticky = (parseInt(ev.sticky, 10) || 0) > 0;
      const temp = tlIsTempSticky(ev.uid);
      const openItem = menu.querySelector('[data-tl-ev-act="open-temp"]');
      const closeItem = menu.querySelector('[data-tl-ev-act="close-temp"]');
      const focusItem = menu.querySelector('[data-tl-ev-act="focus"]');
      const editItem = menu.querySelector('[data-tl-ev-act="edit"]');
      if (openItem) openItem.style.display = (isSticky || temp) ? 'none' : '';
      if (closeItem) closeItem.style.display = temp ? '' : 'none';
      if (focusItem) focusItem.style.display = (isSticky || temp) ? '' : 'none';
      // 🆕 唯讀（include 外部檔）行程：只顯示非編輯功能（臨時開啟／關閉便利貼、跳轉到便利貼定位）；
      //    「✎ 編輯事件」對唯讀事件無意義（表單會被 tlSetEventFormReadonly 全數 disabled），故收起。
      if (editItem) editItem.style.display = ev.ro ? 'none' : '';
      menu.__uid = ev.uid;
      menu.__unit = unit || null;
      menu.style.display = 'block';
      const pw = menu.offsetWidth || 180, ph = menu.offsetHeight || 120;
      let left = x, top = y;
      if (left + pw > window.innerWidth - 8) left = window.innerWidth - pw - 8;
      if (top + ph > window.innerHeight - 8) top = window.innerHeight - ph - 8;
      menu.style.left = Math.max(4, left) + 'px';
      menu.style.top = Math.max(4, top) + 'px';
    }
    // 行程卡片右键 → 弹出菜单（标签菜单优先；命中标签则由标签处理器处理）
    //  ⚠️ 千萬別用 .modal 當排除條件：主視窗本身就是 <div class="modal editor-layout">，
    //     日曆視圖整個都在它裡面 → 一排等於把所有行程行的右鍵全部擋掉（2026-11-04 實測「右鍵沒反應」根因）。
    //     只排除「真正的表單浮層」.tl-ev-form-overlay（新增行程/編輯/統計等 overlay）。
    document.addEventListener('contextmenu', function (e) {
      // 每次右鍵先收掉上一次的事件選單：右鍵不觸發 click，下方 document 的 click 捕獲監聽收不到它
      const prev = document.getElementById('tlEventCtxMenu');
      if (prev) prev.style.display = 'none';
      if (e.target.closest && e.target.closest('[data-tag]')) return; // 标签有独立菜单
      if (e.target.closest && e.target.closest('.tl-term-cap[data-term]')) return; // 🆕 TERM 胶囊有独立菜单（子／父节点）
      if (e.target.closest && e.target.closest('.tl-ev-form-overlay')) return; // 表單浮層內不觸發
      const evEl = e.target.closest ? e.target.closest('[data-uid]') : null;
      if (!evEl) return;
      const uid = evEl.getAttribute('data-uid');
      if (!uid) return;
      const ev = (typeof tlCalEvents !== 'undefined' && Array.isArray(tlCalEvents)) ? tlCalEvents.find(function (x) { return x && x.uid === uid; }) : null;
      if (!ev) return;
      e.preventDefault();
      tlShowEventCtxMenu(ev, e.clientX, e.clientY, tlCtxUnitOf(e.target));
    });
    // 依据便利贴 key（= 事件 uid）找事件 uid（供桌面便利贴「在主程式打开 / 编辑回写」定位事件）
    function tlFindEventUidByKey(key) {
      const ev = tlCalEvents.find((x) => (x.uid || '') === key);
      return ev ? ev.uid : null;
    }

    function tlIsMultiDay(ev) { return !!(ev && ev.endDate && ev.endDate !== ev.date); }
    // 🆕 显示方式＝「显示在今天」：真实 date/endDate 区间已被锚定到今天，不要再显示
    //    「开始日期 – 结束日期 · 共N天」，改显示固定字样（便利贴 / LITE 三端同口径）。
    const TL_SPAN_TODAY_TEXT = '显示在今天';
    function tlIsSpanToday(ev) { return !!(ev && ev.spanDisplay === 'today'); }
    // ⚠️ 必须含「日」：曾漏掉 (+m[3]) → 跨天行程/假日区间显示成「2026/9 – 2026/9」（看不出是哪天）。与 LITE calMdShort 对齐。
    function tlMdShort(d) { const m = String(d || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); return m ? (+m[1]) + '/' + (+m[2]) + '/' + (+m[3]) : (d || ''); }
    function tlSpanDays(a, b) {
      const d1 = new Date(a + 'T00:00:00'), d2 = new Date(b + 'T00:00:00');
      if (isNaN(d1) || isNaN(d2)) return 1;
      return Math.round((d2 - d1) / 86400000) + 1;
    }
    function tlRangeLabel(a, b, st, et) {
      if (st || et) return tlMdShort(a) + ' ' + (st || '') + ' \u2013 ' + tlMdShort(b) + ' ' + (et || '');
      return tlMdShort(a) + ' \u2013 ' + tlMdShort(b);
    }
    function tlEventOccurrences(ev) {
      // 🆕 显示方式＝「显示在今天」：无论真实 date/endDate 为何，都只在「今天」出现一笔
      //   （与 首末天/每天 同列于「显示方式」下拉；覆盖跨天、单日、重复所有类型；真实日期原样保留在编辑器里）。
      if (ev && ev.spanDisplay === 'today') {
        const today = tlFmtDate(new Date());
        return [{ date: today, ev, pos: 'single', idx: 1, total: 1 }];
      }
      const out = [];
      if (tlIsMultiDay(ev)) {
        let cur = new Date(ev.date + 'T00:00:00');
        const end = new Date(ev.endDate + 'T00:00:00');
        if (!isNaN(cur) && !isNaN(end)) {
          const total = Math.round((end - cur) / 86400000) + 1;
          let idx = 0;
          while (cur <= end) {
            idx++;
            const ds = tlFmtDate(cur);
            const pos = ds === ev.date ? 'start' : (ds === ev.endDate ? 'end' : 'middle');
            out.push({ date: ds, ev, pos, idx, total });
            cur.setDate(cur.getDate() + 1);
          }
          return tlFilterSpanDisplay(ev, out);
        }
      }
      // ===== ## EVENT(REPEAT) 重複事件：展開為可見範圍內的發生日 =====
      // REPEAT 三態：none=隱藏全部；next=只顯示「今天及之後最近的一次」；some=最近的前一次+未來4次（最多5次）
      if (ev.repeatMode && ev.repeatMode !== '') {
        // ⚠️ some 需要「未來 4 次」但當前視圖窗口（tlRepeatFrom/To）可能只覆蓋未來 1~3 次，
        //    故 some 分支改用「寬窗口」重新展開，拿到完整序列再截取，不受視圖窗口裁剪。
        const savedFrom = tlRepeatFrom, savedTo = tlRepeatTo;
        tlSetRepeatWindow('2000-01-01', '2100-01-01');
        const occ = tlExpandRepeats(ev);
        tlSetRepeatWindow(savedFrom, savedTo);
        if (tlCalShowRepeat === 'none') return [];
        const today = tlFmtDate(new Date());
        if (tlCalShowRepeat === 'next') {
          let best = null;
          for (let i = 0; i < occ.length; i++) { if (occ[i].date >= today && (!best || occ[i].date < best.date)) best = occ[i]; }
          return best ? [best] : [];
        }
        // some：最近的前一次（date < today）+ 未來 4 次（date >= today），最多 5 次
        const past = [], future = [];
        for (let i = 0; i < occ.length; i++) { if (occ[i].date < today) past.push(occ[i]); else future.push(occ[i]); }
        return (past.length ? [past[past.length - 1]] : []).concat(future.slice(0, 4));
      }
      out.push({ date: ev.date, ev, pos: 'single', idx: 1, total: 1 });
      return tlFilterSpanDisplay(ev, out);
    }
    function tlFilterSpanDisplay(ev, occurrences) {
      if (!tlIsMultiDay(ev)) return occurrences;
      const mode = ev && (ev.spanDisplay === 'first' || ev.spanDisplay === 'last') ? ev.spanDisplay : 'daily';
      if (mode === 'first') return occurrences.filter((o) => o.pos === 'start');
      if (mode === 'last') return occurrences.filter((o) => o.pos === 'end');
      return occurrences;
    }
    // 取事件在当前 span 显示模式下的「代表显示日」：daily/first → start date；last → end date
    //   用于便利贴「滚动」等需要「跳到事件实际被渲染的那一天」的场景
    function tlEventDisplayDate(ev) {
      if (!ev) return '';
      if (ev.spanDisplay === 'today') return tlFmtDate(new Date());   // 🆕 显示在今天 → 锚定今天
      if (!tlIsMultiDay(ev)) return ev.date || '';
      const mode = (ev.spanDisplay === 'first' || ev.spanDisplay === 'last') ? ev.spanDisplay : 'daily';
      if (mode === 'last' && ev.endDate) return ev.endDate;
      return ev.date || '';
    }
    // 重複展開視窗：各視圖渲染前用 tlSetRepeatWindow 設定，避免 never 模式無限展開
    let tlRepeatFrom = '2000-01-01', tlRepeatTo = '2100-01-01';
    function tlSetRepeatWindow(from, to) { tlRepeatFrom = from || '2000-01-01'; tlRepeatTo = to || '2100-01-01'; }
    const TL_WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    function tlWdKey(d) { return TL_WD[d.getDay()]; }
    function tlAddDaysStr(ds, n) { const d = new Date(ds + 'T00:00:00'); d.setDate(d.getDate() + n); return tlFmtDate(d); }
    // 把 ''/'1'/'01' 統一成 'DD'（日）
    function tlPad2(n) { n = parseInt(n, 10); return isNaN(n) ? '' : (n < 10 ? '0' + n : '' + n); }
    // 由重複定義生成發生日陣列（受 [tlRepeatFrom, tlRepeatTo] 約束）；idx＝實際收錄序號，total＝count 模式總次數
    function tlExpandRepeats(ev) {
      // 去掉用户手写时可能带的最外层双引号（如 repeatYearMonthDay: `"05-26"`），保证比较正确且不改写文件
      const strip = (s) => { s = String(s == null ? '' : s); return (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') ? s.slice(1, -1) : s; };
      const mode = strip(ev.repeatMode);
      if (!mode) return [];
      const interval = Math.max(1, parseInt(strip(ev.repeatInterval), 10) || 1);
      let exclude = ev.repeatExcludeDates;
      if (typeof exclude === 'string') { try { exclude = JSON.parse(exclude); } catch (e) { exclude = []; } }
      if (!Array.isArray(exclude)) exclude = [];
      const endType = strip(ev.repeatEndType) || 'never';
      const endVal = strip(ev.repeatEndValue);
      const from = tlRepeatFrom, to = tlRepeatTo;
      const out = [];
      const cur = new Date(ev.date + 'T00:00:00');
      if (isNaN(cur)) return out;
      const bD = cur.getDate(), bM = cur.getMonth(), bY = cur.getFullYear();
      const wds = (ev.repeatWeekDay && ev.repeatWeekDay.length) ? ev.repeatWeekDay : [tlWdKey(cur)];
      const mDay = ev.repeatMonthDay ? parseInt(strip(ev.repeatMonthDay), 10) : bD;
      const ymd = ev.repeatYearMonthDay ? strip(ev.repeatYearMonthDay) : (tlPad2(bM + 1) + '-' + tlPad2(bD));
      let idx = 0, guard = 0;
      while (guard++ < 8000) {
        const ds = tlFmtDate(cur);
        if (ds > to) break;
        if (ds >= from) {
          let hit = false;
          if (mode === 'daily') hit = true;
          else if (mode === 'weekly') hit = wds.indexOf(tlWdKey(cur)) >= 0;
          else if (mode === 'monthly') {
            const months = (cur.getFullYear() - bY) * 12 + (cur.getMonth() - bM);
            hit = cur.getDate() === mDay && months % interval === 0;
          } else if (mode === 'yearly') {
            const curMd = tlPad2(cur.getMonth() + 1) + '-' + tlPad2(cur.getDate());
            hit = curMd === ymd && (cur.getFullYear() - bY) % interval === 0;
          }
          if (hit && exclude.indexOf(ds) < 0) {
            idx++;
            if (endType === 'count' && idx > (parseInt(endVal, 10) || 0)) break;
            if (endType === 'date' && ds > endVal) break;
            out.push({ date: ds, ev, pos: 'single', idx, total: endType === 'count' ? (parseInt(endVal, 10) || 0) : 0 });
          }
        }
        cur.setDate(cur.getDate() + 1);
      }
      return out;
    }
    function tlOccSort(a, b) {
      const aSpan = a.pos === 'single' ? 1 : 0, bSpan = b.pos === 'single' ? 1 : 0;
      if (aSpan !== bSpan) return aSpan - bSpan;
      if (a.ev.date !== b.ev.date) return a.ev.date < b.ev.date ? -1 : 1;
      if (a.ev.allDay !== b.ev.allDay) return a.ev.allDay ? -1 : 1;
      return tlTimeToMin(a.ev.startTime) - tlTimeToMin(b.ev.startTime);
    }
    // 跨天行程的「第幾天」後綴（單一來源）：total>1 時回傳「 (idx/total)」（如 回上海 (1/7)），單日行程不加
    // 使用點：月格色條、時間網格（全天條／定時塊／假期條）、列表行、假日列
    function tlSpanSuffix(idx, total) { return (total > 1 && idx > 0) ? ' (' + idx + '/' + total + ')' : ''; }
    // 由「出現日」直接算跨天序號——呼叫方不必手上握有 occurrence 的 idx/total（列表行/假日列走的是
    // 「按日期分組」入口，那份資料只有 ev + 日期，沒有產生 seq）。
    // ⚠️ 只認「跨天」（date ≠ endDate）：重複事件的 idx/total 是「第幾次」而非「第幾天」，兩者不可混用。
    function tlSpanDaySuffix(item, occDate) {
      // 🆕 显示方式＝「显示在今天」：真实区间已锚定成「今天一笔」，不再显示 (第几天/共几天)
      if (tlIsSpanToday(item)) return '';
      if (!tlIsMultiDay(item)) return '';
      const total = tlSpanDays(item.date, item.endDate);
      if (total <= 1) return '';
      const idx = Math.min(Math.max(tlSpanDays(item.date, occDate || item.date), 1), total);
      return tlSpanSuffix(idx, total);
    }
    // 📝 備註裡的 Markdown checkbox（- [ ] / - [x]）渲染成 ☐/☑ 樣式，且可點擊勾選/取消（寫回 notes 原文）。
    //    入參必須是「已 escape」的文本；支援任意縮進的 `- [ ]` / `- [x]` / `- [X]`。
    //    uid 為所屬行程（點擊時定位用）；fenced code block 內的行不當成 checkbox，避免誤判代碼。
    // 基礎 Markdown 渲染（標題/備註共用）。
    // 標題行內使用：若 marked 只產出單個 <p>，去掉 <p> 包裝，避免在 .ev-title 裡產生多餘段間距。
    function tlRenderInlineMarkdown(text) {
      if (!text) return '';
      // 🆕 標題也支援術語渲染：[[term:釋義]]／[[term]] → 膠囊＋虛線底線（dl/cp/裸日期排除，見 tlRenderTermDefs）
      const html = renderMarkdown(tlRenderTermDefs(String(text).trim()));
      const trimmed = html.trim();
      if (/^<p>/i.test(trimmed) && /<\/p>$/i.test(trimmed)) {
        const inner = trimmed.slice(3, -4);
        if (!/<p>/i.test(inner)) return inner;
      }
      return html;
    }
    // ── 顏色名解析 v2（2026-11-09 擴展：+n/-n 數字級別 + 漸變） ──
    //   語法：
    //     紅 / 藍 / 綠 ...       → 基礎色（16 種）
    //     紅+1 ~ 紅+10           → 加深 1~10 級（每級 ≈ 7.5%，最多 75%）
    //     紅-1 ~ 紅-10           → 淡化 1~10 級（向白色靠近）
    //     深紅 / 淺紅 / 淡紅      → 文字級別（保留兼容）
    //     漸變(白→淡藍)           → linear-gradient(135deg, #ecf0f1, #aed6f1)
    //     #hex / rgb() / hsl()   → 原樣透傳
    //   解析優先級：漸變 → 數字級別 → 文字級別 → 預定義全名 → hex/rgb/hsl → 原樣
    const tlCN_COLORS = {
      '红': '#e74c3c', '橙': '#e67e22', '黄': '#f1c40f', '金': '#d4af37',
      '粉': '#ff6b9d', '紫': '#8e44ad', '蓝': '#3498db',
      '绿': '#27ae60', '青': '#1abc9c', '灰': '#95a5a6', '黑': '#2c3e50', '白': '#ecf0f1',
      '卡其': '#bdb76b', '棕': '#8b5a2b', '酒红': '#722f37', '米': '#f5f0dc'
    };
    function tlHexToHsl(hex) {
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
    function tlHslToHex(hsl) {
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
    // 通用亮度調整：baseHex + 參數
    //   op: '+' 加深 / '-' 淡化 / '深'/'浅'/'淡' 文字級別
    //   n:  數字級別（1~10，僅 op 為 '+'/'-' 時生效）
    function tlShiftBrightness(baseHex, op, n) {
      const hsl = tlHexToHsl(baseHex);
      let newL = hsl.l;
      if (op === '+') newL = hsl.l * (1 - Math.min(10, n) / 10 * 0.75);
      else if (op === '-') newL = hsl.l + (100 - hsl.l) * Math.min(10, n) / 10 * 0.75;
      else if (op === '深') newL = hsl.l * 0.65;
      else if (op === '浅') newL = hsl.l + (100 - hsl.l) * 0.28;
      else if (op === '淡') newL = hsl.l + (100 - hsl.l) * 0.48;
      newL = Math.max(3, Math.min(97, newL));
      return tlHslToHex({ h: hsl.h, s: hsl.s, l: newL });
    }
    function tlResolveColorName(input) {
      if (!input) return '';
      // ★ 渲染轨才可归一化：Unicode 连字符（‑ / – / − / － 等）统一成 ASCII '-'，
      //   否则「金‑7 / 黑‑2」原样注入 --gp-bg → 非法 CSS 值 → 抽屉背景透明（写回仍保留原文）。
      const s = String(input).trim().replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-');
      if (!s) return '';
      // ① 漸變：漸變(白→淡藍) 或 漸變(#fff→#3498db)
      const gm = s.match(/^渐变\s*\(\s*([^→)]+)\s*→\s*([^)]+)\s*\)$/);
      if (gm) {
        const a = tlResolveColorName(gm[1]);
        const b = tlResolveColorName(gm[2]);
        if (a && b) return 'linear-gradient(135deg, ' + a + ', ' + b + ')';
      }
      // ② 數字級別：紅+3 / 藍-2
      const nm = s.match(/^(.+?)\s*([+\-])\s*(\d+)$/);
      if (nm) {
        const base = nm[1].trim(), op = nm[2], n = parseInt(nm[3], 10);
        const baseHex = tlCN_COLORS[base];
        if (baseHex && n >= 1 && n <= 10) return tlShiftBrightness(baseHex, op, n);
      }
      // ③ 文字級別：深紅 / 淺藍 / 淡綠（保留兼容）
      const tm = s.match(/^(深|浅|淡)(.+)$/);
      if (tm) {
        const op = tm[1], base = tm[2].trim();
        const baseHex = tlCN_COLORS[base];
        if (baseHex) return tlShiftBrightness(baseHex, op);
      }
      // ④ 預定義全名
      if (tlCN_COLORS[s]) return tlCN_COLORS[s];
      // ⑤ hex / rgb / hsl 原樣透傳
      if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s)) return s;
      if (/^(rgb|rgba|hsl|hsla)\s*\(/i.test(s)) return s;
      // ⑥ 原樣交 CSS
      return s;
    }
    // 2026-11-18：名称类参数恢复兼容读取（ASCII 双引号 / 单引号 / 中文弯引号 / 裸值皆可），
    //   避免用户既有资料全部失效；写回仍统一输出 NAME="X"（渐进规范化）。布尔参数不受约束。
    function tlQuotedVal(raw) {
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
    // 🆕 2026-11-14 升级为多 pipe 版本（与 desktop-note.js noteExtractGpAttrs 对齐）
    // 格式：{gpX|attrs段|term段}
    //   attrs 段用 , 分隔 fg=红,bg=黄,anim=pulse
    //   term 段用 | 分隔 alert|TERM="便利贴"
    function tlParseGpAttrs(raw) {
      const s = String(raw == null ? '' : raw).trim();
      const tlTriBool = (v) => {
        const lv = String(v == null ? '' : v).trim().toLowerCase();
        if (lv === 'true' || lv === 'on' || lv === '1' || lv === 'yes') return true;
        if (lv === 'false' || lv === 'off' || lv === '0' || lv === 'no') return false;
        return null;
      };
      if (!s) return { key: '', fg: '', bg: '', anim: '', alert: false, extra: [], term: '', termName: '', name: '', railStyle: '', railA: '', railB: '', folded: null };
      const pipe1 = s.indexOf('|');
      if (pipe1 < 0) return { key: s, fg: '', bg: '', anim: '', alert: false, extra: [], term: '', termName: '', name: '', railStyle: '', railA: '', railB: '', folded: null };
      const key = s.slice(0, pipe1).trim();
      const rest = s.slice(pipe1 + 1);
      const pipe2 = rest.indexOf('|');
      const attrsPart = pipe2 >= 0 ? rest.slice(0, pipe2) : rest;
      let termPart = pipe2 >= 0 ? rest.slice(pipe2 + 1) : '';
      // 解析 attrs 段
      const extra = [];
      let fg = '', bg = '', anim = '', alert = false, termName = '', name = '', railStyle = '', railA = '', railB = '', folded = null;
      attrsPart.split(',').forEach((pair) => {
        const p = pair.trim();
        if (!p) return;
        const eq = p.indexOf('=');
        if (eq < 0) { extra.push(p); return; }
        const k = p.slice(0, eq).trim().toLowerCase();
        const v = p.slice(eq + 1).trim();
        if (k === 'fg') fg = tlResolveColorName(v);
        else if (k === 'bg') bg = tlResolveColorName(v);
        else if (k === 'anim' && /^(pulse|scan|data|aurora|orbit|arc|holo|signal|glitch)$/.test(v)) anim = v;
        else if (k === 'rail') {
          const rp = v.split('#');
          if (rp.length >= 3 && ['斜栏', '直栏', '>形栏', '圆弧栏'].indexOf(rp[0].trim()) >= 0) {
            railStyle = rp[0].trim();
            railA = tlResolveColorName(rp[1].trim());
            railB = tlResolveColorName(rp[2].trim());
          }
        }
        // 🆕 2027-01-02：folded＝折叠到左上角小圆点默认值（三态；原文留 extra 保写回，与 calParseGpAttrs 同口径）
        else if (k === 'folded') { folded = tlTriBool(v); extra.push(p); }
        else if (k === 'name') { const q = tlQuotedVal(v); if (q) name = q; extra.push(p); }  // 裸值无效；仍留 extra 供写回保留原文
        else extra.push(p);
      });
      // 兜底：attrs 段里可能有 TERM="xxx"（没有第二个 pipe 的情况），移到 termName + term 字段
      const termInAttrs = extra.find((x) => /^TERM\s*=/i.test(x));
      if (termInAttrs) {
        const q = tlQuotedVal(termInAttrs.replace(/^TERM\s*=\s*/i, ''));
        if (q) termName = q;
        const idx = extra.indexOf(termInAttrs);
        if (idx >= 0) extra.splice(idx, 1);
        // 🆕 2026-11-25：必须把 TERM 加回 termPart，否则写回时属性丢失（{gpCX|TERM="X"} 只有一个 pipe 时）
        if (termPart) termPart += '|' + termInAttrs; else termPart = termInAttrs;
      }
      // 解析 term 段
      if (termPart) {
        // 先按 | 拆分多段，每段内部再按 , 拆分（支持 TERM=xxx,rail=xxx 混写）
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
            if (k === 'TERM') { const q = tlQuotedVal(v); if (q) termName = q; }
            else if (k === 'NAME') { const q = tlQuotedVal(v); if (q) name = q; }
            else if (k === 'ALERT') alert = v.toLowerCase() === 'true';
            // 🆕 2027-01-02：term 段也支持 FOLDED=（逗号混写），与 attrs 段同口径
            else if (k === 'FOLDED') folded = tlTriBool(tlQuotedVal(v) || v);
            // 🆕 2026-11-14：term 段兜底解析 rail（rail=斜栏#白#黑）
            else if (k === 'RAIL') {
              const rp = v.split('#');
              if (rp.length >= 3 && ['斜栏', '直栏', '>形栏', '圆弧栏'].indexOf(rp[0].trim()) >= 0) {
                railStyle = rp[0].trim();
                railA = tlResolveColorName(rp[1].trim());
                railB = tlResolveColorName(rp[2].trim());
              }
            }
          });
        });
      }
      return { key: key, fg: fg, bg: bg, anim: anim, alert: alert, extra: extra, term: termPart, termName: termName, name: name, railStyle: railStyle, railA: railA, railB: railB, folded: folded };
    }
    function tlExtractGpAttrsFromLine(line) {
      const s = String(line == null ? '' : line);
      let m = s.trim().match(/^\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}]*)\}[ \t]*$/i);
      if (m) return tlParseGpAttrs(m[1]);
      m = s.match(/\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}]*)\}(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/i);
      if (m) return tlParseGpAttrs(m[1]);
      return { key: '', fg: '', bg: '', anim: '', alert: false, folded: null };
    }
    // ── group 標記語法（2026-11-06 寬放）：花括號內「開頭」是 gp 或 group 即算；大小寫不拘、冒號可省略 ──
    //   {gp} ＝ {GP} ＝ {GroUP} ＝ {group}               → 無名組（key ''）
    //   {gp:ABC} ＝ {gpABC} ＝ {GROUP:ABC} ＝ {GROUPABC}  → key 'ABC'
    //   {gp1} ＝ {gp:1} ＝ {Group:1}                     → key '1'
    //   ⚠️ 前綴 group 必須優先於 gp，否則 {groupABC} 會被誤讀成 key 'roupABC'；
    //      組名本身仍區分大小寫，且只比較「連續且同 key」的行（組是連續區段，不是全域合併）。
    //   ⚠️ 位置（2026-11-06 二次定規）：標記必須在「行尾」或「行尾 [[...]] 標記序列之前」才算結構標記；
    //      行中的 {gp} 一律是普通文字，必須原樣顯示、也不參與分組。三式正則共用 lookahead 錨定行尾，
    //      且 lookahead 不消費 [[...]]，剝離時才不會把 cr/dl/cp 一併吃掉。
    //   ⚠️ 三式正則（取 key / 剝離 / cr 定位）四端字面量必須完全一致，見 /tmp/gp-syntax-test.cjs。
    //      勾選「group 啟用」寫入底稿時一律正規化成標準 {gp}（見 tlApplyGroupMarkers）。
    // 🆕 {gp} / {gp:名稱} 分組標記：連續且「名稱相同」的行視為一個小事件（一顆編輯小圓點）。
    //   · 回傳 null＝這行沒有標記；''＝{gp} 無名組；名稱＝{gp:名稱}。
    //   · 名稱不同的相鄰行各自成組；同名但不連續也各自成組（組是「連續區段」，不是全域合併）。
    //   · 標記只存在於原始 notes，顯示層由 tlStripGpMarkers 剝掉；寫入底稿一律保留原文
    //     （tlOpenEditBlockDialog / tlSaveAddCheckDialog 直接讀寫 ev.notes 的 start..end 原文）。
    function tlGpKeyOfLine(line) {
      const m = String(line == null ? '' : line).match(/\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}|]*)(?:\|[^{}]*)?\}(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/i);
      if (!m) return null;
      return String(m[1] || '').trim();
    }
    // ── 🆕 塊級（圍欄式）小事件群（2026-11-08）：單獨一行 {gpX} 開啟、
    //    單獨一行 {/gpX} 結束，兩行之間的 Markdown 整體算「一個」[[小事件群]]。 ──
    //  · 與「行尾 {gpX}」並存：行尾寫法靠連續同 key，塊級寫法靠成對標記行，是**硬邊界**，
    //    絕不與前後群合併；塊內各行也不必再加行尾標記。
    //  · 標記行是結構控制行：顯示層剝成空行（行數不變 → start/end/baseLine/勾選回寫全部照舊），底稿保留原文。
    //  · 只認「整行就是一個花括號標記」；行中的 {gpX} 仍是普通文字（沿用 11-06 位置規則）。
    //  · 代碼圍欄內不解析；未配對／孤立標記行不形成群（容錯，完全退回既有行尾語義，零回歸）。
    //  · 不支援巢狀：遇到第一個同名結束行即閉合。
    function tlGpFenceOfLine(line) {
      const s = String(line == null ? '' : line).trim();
      let m = s.match(/^\{[ \t]*\/[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}|]*)(?:\|[^{}]*)?\}[ \t]*$/i);
      if (m) return { kind: 'close', key: String(m[1] || '').trim() };
      m = s.match(/^\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*([^{}|]*)(?:\|[^{}]*)?\}[ \t]*$/i);
      if (m) return { kind: 'open', key: String(m[1] || '').trim() };
      return null;
    }
    // 掃出所有「已配對」區間與其標記行行號；回傳 {ranges:[{start,end,key,fg,bg}], markers:[行號]}。
    function tlGpFenceScan(lines) {
      const ranges = [], markers = [];
      let inFence = false, open = null;
      for (let i = 0; i < lines.length; i++) {
        const line = String(lines[i] == null ? '' : lines[i]);
        if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
        if (inFence) continue;
        const f = tlGpFenceOfLine(line);
        if (!f) continue;
        if (f.kind === 'open') {
          if (!open) {
            // 🆕 從 open 行提取 fg/bg/anim/rail attrs + termName（TERM=xxx），存進 open 供關閉時寫入 range
            const a = (typeof tlExtractGpAttrsFromLine === 'function') ? tlExtractGpAttrsFromLine(line) : { fg: '', bg: '', alert: false };
            open = { i: i, key: f.key, fg: a.fg || '', bg: a.bg || '', anim: a.anim || '', alert: a.alert === true, extra: a.extra || [], term: a.term || '', termName: a.termName || '', name: a.name || '', railStyle: a.railStyle || '', railA: a.railA || '', railB: a.railB || '', folded: (a.folded === true) ? true : (a.folded === false) ? false : null };
          }
          continue;
        }
        if (open && open.key === f.key) {
          ranges.push({ start: open.i, end: i, key: f.key, fg: open.fg, bg: open.bg, anim: open.anim, alert: open.alert, extra: open.extra || [], term: open.term || '', termName: open.termName || '', name: open.name || '', railStyle: open.railStyle || '', railA: open.railA || '', railB: open.railB || '', folded: open.folded });
          markers.push(open.i, i);
          open = null;
        }
      }
      return { ranges: ranges, markers: markers };
    }
    // 整段（去掉首尾純空白行後）恰好就是一個塊級群 → 回傳其資料，供 group 啟用預勾／拆組使用。
    function tlGpFenceWrap(text) {
      const lines = String(text == null ? '' : text).replace(/\r\n/g, '\n').split('\n');
      let s = 0, e = lines.length - 1;
      while (s <= e && !lines[s].trim()) s++;
      while (e >= s && !lines[e].trim()) e--;
      if (s > e) return null;
      const scan = tlGpFenceScan(lines);
      const hit = scan.ranges.find((r) => r.start === s && r.end === e);
      // 🆕 2026-11-09：把 hit.fg / hit.bg 也帶出來，供 tlWrapGpFence 重寫時保留 attrs
      return hit ? { lines: lines, start: s, end: e, key: hit.key, fg: hit.fg || '', bg: hit.bg || '', anim: hit.anim || '', alert: hit.alert === true, extra: hit.extra || [], term: hit.term || '', termName: hit.termName || '', name: hit.name || '', railStyle: hit.railStyle || '', railA: hit.railA || '', railB: hit.railB || '', scan: scan } : null;
    }
    // ── 🆕 2026-11-08：勾選「group 啟用」按保存時一律改寫成「塊級」{gpX}…{/gpX}，不再逐行補行尾標記 ──
    //  · 已是塊級群且沒給新標記 → 原樣保留（不無謂改名）；給了 mark → 整段改名（兩行一起改）。
    //  · 舊的「行尾式」群 → 先剝掉每行行尾標記，再用原本的群名（沿用第一個標記字面量）包成塊級。
    //  · mark 為空時沿用原文第一個行尾標記的字面量，避免主窗／LITE 沒有「群標記」輸入框就把 {gpA} 降成 {gp}。
    //  · 🆕 2026-11-09：attrs（fg/bg）從原文 open 行或行尾式第一行提取，保存時永不丟失。
    function tlWrapGpFence(text, mark) {
      const lines = String(text == null ? '' : text).replace(/\r\n/g, '\n').split('\n');
      const wrap = (typeof tlGpFenceWrap === 'function') ? tlGpFenceWrap(text) : null;
      if (wrap) {
        // 🆕 沒給 mark（null/空/undefined）→ 原樣保留
        if (!mark) return lines.join('\n');
        // 🆕 mark 是預設無名組 '{gp}' 且 fence 已有具名 key → 不誤改群名
        if (mark === '{gp}' && wrap.key) return lines.join('\n');
        // 🆕 給了新 mark → 組裝新 open 行：key 用新 mark，attrs 沿用原文
        const newOpen = tlBuildGpOpenLine(mark, wrap.fg, wrap.bg, wrap.anim, wrap.extra || [], wrap.term || '', wrap.railStyle || '', wrap.railA || '', wrap.railB || '');
        const out = lines.slice();
        out[wrap.start] = newOpen;
        out[wrap.end] = tlBuildGpCloseLine(tlKeyFromGpMarker(mark));  // 🆕 close 用新 mark 的 key（與 note 同口径），不帶 attrs！
        return out.join('\n');
      }
      // 🆕 行尾式 → 塊級：從第一個行尾標記提取「完整字面量」（key + attrs 全都要）
      let open = '';
      for (const line of lines) {
        const m = line.match(/(\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}]*\})(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/i);
        if (m) { open = m[1]; break; }
      }
      // 🆕 用 mark（只有 key）組裝：attrs 已在 open 裡；若 mark 存在但無 attrs，保留原 attrs
      if (mark) {
        const origAttrs = (typeof tlExtractGpAttrsFromLine === 'function')
          ? tlExtractGpAttrsFromLine(open || '') : { fg: '', bg: '', anim: '', alert: false, extra: [], term: '' };
        open = tlBuildGpOpenLine(mark, origAttrs.fg, origAttrs.bg, origAttrs.anim, origAttrs.extra || [], origAttrs.term || '', origAttrs.railStyle, origAttrs.railA, origAttrs.railB);
      }
      open = open || '{gp}';
      const close = tlBuildGpCloseLine(tlKeyFromGpMarker(open));  // 🆕 close 只寫 key，不帶 attrs！
      const stripped = (typeof tlStripGpMarkers === 'function') ? tlStripGpMarkers(lines.join('\n')) : lines.join('\n');
      const body = stripped.split('\n');
      while (body.length && !body[0].trim()) body.shift();
      while (body.length && !body[body.length - 1].trim()) body.pop();
      if (!body.length) return '';
      return [open].concat(body, [close]).join('\n');
    }
    // 🆕 2026-11-09：用 key + attrs 組裝 open 行（兩端共用）
    // 🆕 2026-11-15：與 noteBuildGpOpenLine 同口径——接收 extra + raw term，term 段原样保留。
    //   旧版只收 alert 布尔、重建时丢整个 term 段（TERM/NAME/rail 全死）；改为原样带回 term。
    function tlBuildGpOpenLine(keyName, fg, bg, anim, extra, term, railStyle, railA, railB) {
      let s = String(keyName == null ? '' : keyName).trim();
      if (!s) s = '{gp}';
      if (!s.startsWith('{')) s = '{' + s;
      // 剥干净旧 attrs/term 段，只留纯 key（第一个 | 之后全部去掉）
      let keyOnly = s.replace(/\|.*$/, '').trim();
      if (!keyOnly.endsWith('}')) keyOnly = keyOnly + '}';
      const parts = [];
      if (fg) parts.push('fg=' + fg);
      if (bg) parts.push('bg=' + bg);
      if (anim) parts.push('anim=' + anim);
      if (railStyle && railA && railB) parts.push('rail=' + railStyle + '#' + railA + '#' + railB);
      if (Array.isArray(extra)) extra.forEach((x) => { if (x) parts.push(x); });
      const termStr = String(term || '').trim();
      let result = keyOnly.slice(0, -1);
      if (parts.length) result += '|' + parts.join(',');
      if (termStr) result += '|' + termStr;
      return result + '}';
    }
    // 🆕 2026-11-15：把「围栏名称」写进 open 行的 NAME=（canonical 放 term 段）。三端同口径 noteGpApplyName/calGpApplyName。
    //   attrs 段原样保留（双轨制），只清旧 NAME（attrs/term 两段）再按新值重建 term 段；name 空＝移除。
    function tlGpApplyName(line, name) {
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
    let tlGroupNameBaseline = '';   // 🆕 围栏名称输入框脏值基线：开框回填值，手动改才变脏
    // 🆕 围栏名称输入框：读取当前值；无输入框 → ''
    function tlGroupNameValue() {
      const inp = document.getElementById('tlGroupName');
      return inp ? inp.value : '';
    }
    // 取一段原文里第一个围栏的既有 NAME（开框时回填名称输入框）
    function tlCurrentGpName(src) {
      const lines = String(src == null ? '' : src).replace(/\r\n/g, '\n').split('\n');
      const scan = (typeof tlGpFenceScan === 'function') ? tlGpFenceScan(lines) : { ranges: [] };
      return scan.ranges.length ? (scan.ranges[0].name || '') : '';
    }
    // 显示／隐藏围栏名称输入并回填既有 NAME
    function tlShowGroupName(show, src) {
      const row = document.getElementById('tlGroupNameRow');
      const inp = document.getElementById('tlGroupName');
      if (!row || !inp) return;
      row.style.display = show ? '' : 'none';
      inp.value = show ? tlCurrentGpName(src) : '';
      tlGroupNameBaseline = inp.value;
    }
    // 把名称写进区块里每个围栏的开启行（term 段 NAME=…）；无围栏则原样返回。清空名称＝移除 NAME。
    function tlApplyGroupNameToBlock(blockText, name) {
      const lines = String(blockText == null ? '' : blockText).replace(/\r\n/g, '\n').split('\n');
      const scan = (typeof tlGpFenceScan === 'function') ? tlGpFenceScan(lines) : { ranges: [] };
      if (!scan.ranges.length) return blockText;
      scan.ranges.forEach((r) => { lines[r.start] = tlGpApplyName(lines[r.start], name); });
      return lines.join('\n');
    }
    // 🆕 2026-11-09：純 key 提取（從 `{gpE|bg=白}` 或 `gpE` 或 `E` 提取 `E`），供 close 行構造
    function tlKeyFromGpMarker(marker) {
      const s = String(marker == null ? '' : marker).trim();
      if (!s) return '';
      // 已經是純 key（不含花括號、豎線、group/gp 前綴）→ 直接返回
      if (!s.includes('{') && !s.includes('}') && !s.includes('|')) return s;
      // 完整 marker → 用正則提取 key
      const m = s.match(/\{?\s*\/?\s*(?:group|gp)\s*:?\s*([^{}|]*)/i);
      return m ? String(m[1] || '').trim() : s;
    }
    // 🆕 2026-11-09：close 行構造 — 帶 gp/group 前綴 + key，永不帶 attrs！
    function tlBuildGpCloseLine(markerOrKey) {
      let s = String(markerOrKey == null ? '' : markerOrKey).trim();
      if (!s) return '{/gp}';
      if (s.includes('{')) {
        const m = s.match(/\{[ \t]*(\/?)\s*(group|gp)\s*:?\s*([^{}|]*)/i);
        if (m) return '{/' + m[2].toLowerCase() + String(m[3] || '').trim() + '}';
      }
      const prefixM = s.match(/^(gp|group)\s*:?/i);
      if (prefixM) {
        const prefix = prefixM[1].toLowerCase();
        const key = s.slice(prefixM[0].length).trim();
        return '{/' + prefix + key + '}';
      }
      return '{/gp' + s + '}';
    }
    // ── 從 block.fg / block.bg 生成 .md-unit.is-gp 的 inline style（2026-11-09） ──
    //   未設定的屬性 → 回傳空字串，CSS 靠 var 兜底。
    function tlGpFenceKey(uid, b) {
      // 🆕 2026-12-31：每个围栏各自的稳定 key（同一便利贴内多个围栏互不影响）
      return 'tl|' + String(uid == null ? '' : uid) + '|' + (b ? (b.start + '-' + b.end + '|' + (b.name || b.termName || '')) : '');
    }
    function tlGpWidthShell(html, key) {
      // 🆕 2026-12-31：围栏小事件群显示宽度倍率壳（胶囊/档位/滚动壳由共享 view-sticky-rules.js 产出，⛔不另造）
      return (typeof window !== 'undefined' && typeof window.gpFenceWidthShellHtml === 'function') ? window.gpFenceWidthShellHtml(html, key) : html;
    }
    function tlGpInlineStyle(b) {
      const parts = [];
      if (b.fg) parts.push('--gp-fg:' + b.fg);
      if (b.bg) {
        parts.push('--gp-bg:' + b.bg);
        if (b.fg) parts.push('--gp-border:' + b.fg);  // 有字色時邊框跟著字色
      }
      // 🆕 rail 轨道：--gp-rail-style 控制 background-image pattern，--gp-rail-a/b 是双色
      if (b.railStyle) {
        parts.push('--gp-rail-style:' + b.railStyle);
        if (b.railA) parts.push('--gp-rail-a:' + b.railA);
        if (b.railB) parts.push('--gp-rail-b:' + b.railB);
      }
      return parts.length ? ' style="' + parts.join(';') + '"' : '';
    }
    // 🆕 2026-11-14：gp 围栏属性徽标 HTML — TERM + ALERT（🔔）
    // 位置：右上角边框线（CSS position:absolute 定位），多个徽标横向堆叠
    // 🆕 2026-11-15：TERM 那颗改为「术语胶囊本体」——直接把 termName 喂给正文同款渲染器，
    //   得到一模一样的 .tl-term/.tl-term-cap 结构（释义 tooltip 由术语库带出），
    //   尺寸由 CSS 在 .gp-badges 作用域压到与 ALERT 徽标同高。标记文本不受影响（纯显示层）。
    function tlGpBadgesHtml(b) {
      const badges = [];
      if (b && b.name) {
        badges.push('<span class="gp-badge gp-badge-name" title="围栏名称：' + tlEscapeHtml(b.name) + '"><span class="gp-brace-mark">{ }</span> ' + tlEscapeHtml(b.name) + '</span>');
      }
      if (b && b.termName) {
        badges.push(tlRenderTermDefs('[[' + b.termName + ']]'));
      }
      if (b && b.alert) {
        badges.push('<span class="gp-badge gp-badge-alert" title="ALERT 闹铃">\u{1F514}</span>');
      }
      if (!badges.length) return '';
      return '<span class="gp-badges">' + badges.join('') + '</span>';
    }
    // 顯示層剝掉 {gp} 標記（代碼圍欄內原樣保留，避免吃掉程式碼裡的字面花括號）。
    //   只有真的剝掉標記的那一行才順手清尾隨空白，其餘行完全不動 → 不破壞 Markdown 行尾兩空格換行語義。
    function tlStripGpMarkers(text) {
      let inFence = false;
      return String(text == null ? '' : text).split('\n').map(function (line) {
        if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return line; }
        if (inFence) return line;
        // 🆕 塊級標記行整行剝成空行（行數不變，底稿原文由對話框讀寫）。
        //    與 tlGpFenceOfLine 同口徑但刻意內聯：顯示層純函式常被單獨抽出載入，不能依賴外部定義。
        if (/^\{[ \t]*\/?[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}]*\}[ \t]*$/i.test(line.trim())) return '';
        const stripped = line.replace(/[ \t]*\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}]*\}(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/gi, '');
        return stripped === line ? line : stripped.replace(/[ \t]+$/, '');
      }).join('\n');
    }
    // ── 🆕 group 启用（唯一小事件）：保存时把编辑框里「每一行」行尾标成同一个群标记，
    //    使 tlSplitMdBlocks / view-sticky-rules 的「连续同 key 段」把整块认成一个小事件。
    //  · 与 tlStripGpMarkers 完全对称：代码围栏行与围栏内文原样保留。
    //  · 2026-11-07：既有具名组（{gp:名稱}／{gpABC}）是使用者自訂的分組邊界，**绝不改写**。
    //    旧版一律归一成 {gp}，会让当前群与前后同为 {gp} 的群连成一片（3 群融合成 1 群）。
    //    新口径：已有行尾标记的行原样保留；没有标记的新行补上「本块第一个标记的字面量」；
    //    整块都没有标记才补 {gp}（保留「主动把一般文字改成唯一小事件」的既有行为）。
    //  · 行数不变 → 保存后 tlEditBlockTarget 的 start/end 区间仍然有效。
    //  · 三端同口径：便利贴窗 noteApplyGroupMarkers／LITE calApplyGroupMarkers。
    function tlHasCodeFence(text) {
      return /^\s*(```|~~~)/m.test(String(text == null ? '' : text));
    }
    //  · **纯空白行保持空白**：空白行在 {gp} 规则里是「上一行的延续」，不能被写成内容行，
    //    否则 group 启用保存后空行会变成 '{gp}'，段落间隔就被破坏了（2026-11-06 空白行规则）。
    function tlApplyGroupMarkers(text, on) {
      const lines = String(text == null ? '' : text).replace(/\r\n/g, '\n').split('\n');
      // 🆕 塊級群：邊界本身已經是硬分組，勾選時絕不逐行補行尾標記（會造成雙重分組／破壞原文）；
      //    取消勾選才把兩行標記「置空」（不是刪除 → 行數不變），內容行自然散回各自的小事件。
      const fenceScan = (typeof tlGpFenceScan === 'function') ? tlGpFenceScan(lines) : { ranges: [] };
      if (fenceScan.ranges.length) {
        if (on) return lines.join('\n');
        const out = lines.slice();
        fenceScan.ranges.forEach((r) => { out[r.start] = ''; out[r.end] = ''; });
        return out.join('\n');
      }
      // 本块基准标记：只扫围栏外的行，避免把程式码里的字串当成设定
      let baseMark = '', fence = false;
      for (const line of lines) {
        if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
        if (fence) continue;
        const m = line.match(/[ \t]*(\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}]*\})(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/i);
        if (m) { baseMark = m[1]; break; }
      }
      let inFence = false;
      return lines.map(function (line) {
        if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return line; }
        if (inFence) return line;
        if (!line.trim()) return line;
        const stripped = line.replace(/[ \t]*\{[ \t]*(?:group|gp)[ \t]*:?[ \t]*[^{}]*\}(?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)/gi, '');
        // 没标记的行原样回传（尤其 on=false）：行尾两空格是 Markdown 换行语义，不能顺手清掉
        const clean = stripped === line ? line : stripped.replace(/[ \t]+$/, '');
        if (!on) return clean;                  // 拆组：沿用既有行为
        if (stripped !== line) return line;     // 已有标记：原样保留（含具名组，绝不归一）
        return clean + (baseMark || '{gp}');    // 新行补齐成同一组
      }).join('\n');
    }
    function tlIsWholeGpBlock(text) {
      const raw = String(text == null ? '' : text).replace(/\r\n/g, '\n');
      // 🆕 塊級群本身已是「唯一小事件」：即使內容含代碼圍欄也照樣預勾（塊級語法不逐行加標記，圍欄安全）
      if (typeof tlGpFenceWrap === 'function' && tlGpFenceWrap(raw)) return true;
      if (tlHasCodeFence(raw)) return false;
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
    function tlResolveGroupText(raw, checked, wasOn) {
      // 🆕 2026-11-08：编辑「内容区块」勾选 group 启用 → 一律改写成块级 {gpX}…{/gpX}
      //    （旧的行尾式群会就地升级：剥掉每行行尾标记、沿用原群名包成块级）。
      if (checked) return (typeof tlWrapGpFence === 'function') ? tlWrapGpFence(raw, '') : tlApplyGroupMarkers(raw, true);
      if (wasOn) return tlApplyGroupMarkers(raw, false);   // 原本整组、使用者主动取消 → 拆回多个小事件
      return raw;                                          // 原本不是整组：手写的 {gp} 原样保留
    }
    function tlGroupChecked() {
      const box = document.getElementById('tlGroupEnable');
      return !!(box && box.checked && !box.disabled);
    }
    // ＋☐ 加入 / 编辑 CheckBox 子事件共用：勾选 → 整批逐行补 {gp} + 每个 checkbox 行各补 1 个 cr；
    //   原本整组却取消 → 拆组 + 逐行补 cr；其余走 fallback（完全沿用原本逐行 cr 的写法）。
    function tlGroupMd(rawMd, todayStr, fallback, fenceWrap) {
      const on = tlGroupChecked();
      if (!on && !tlGroupWasOn) return fallback();
      let resolved;
      if (fenceWrap) {
        // 🆕 新增「＋☐ 加入子事件」：整批包成一个块级小事件群
        resolved = (typeof tlWrapGpFence === 'function')
          ? (on ? tlWrapGpFence(rawMd, '') : (tlGroupWasOn ? tlApplyGroupMarkers(rawMd, false) : rawMd))
          : tlResolveGroupText(rawMd, on, tlGroupWasOn);
      } else {
        // 编辑「单个 CheckBox 子事件」：target 只是群内局部行，包块会嵌套 → 沿用旧行尾式
        resolved = on ? tlApplyGroupMarkers(rawMd, true)
          : (tlGroupWasOn ? tlApplyGroupMarkers(rawMd, false) : rawMd);
      }
      if (on) return tlEnsureCrMarkersForCheckboxLines(resolved, todayStr);
      return resolved.split('\n').map(function (l) { return tlEnsureCrMarker(l, todayStr); }).join('\n');
    }
    // 備註渲染：uid 可編輯時依「最小 MD 表達單元」分塊，每塊非 checkbox 類型注入編輯小圓點；
    //   唯讀事件 / uid 為 null（節日 / tooltip）→ 不掛編輯小圓點，但 gp 區塊仍包 .md-unit.is-gp 外框。
    //   🆕 forceEditable：便利贴层对 include(ro) 行程全開（编辑落回來源檔，见 tlSaveIncludedEventNotes），
    //      故便利贴渲染须传 true；行程視圖 / 事件表單維持 ro 唯讀（不顯示編輯小圓點）。
    function tlSeparateGpHorizontalRules(text) {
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
    function tlRenderNotesCore(notes, uid, forceEditable, evOverride) {
      if (!notes) return '';
      const raw = String(notes);
      // 🆕 2026-11-16：整份 notes 只建一次 {include} 索引，供所有 chunk 共用；无语法时不扫描。
      const gpIncludeIndex = /\{include\s+(?:name|TERM)\s*=/i.test(raw) ? tlCollectGpIncludeIndex() : null;
      // ★★ 2026-12-10：跨行 {menu} 必须在 tlSplitMdBlocks 之前先保护成占位符（保行数），
      //   否则 task 行只拿到 `{menu "插入"=`，内层指令会被后续 para 块直接渲染掉。
      const menuProtection = tlProtectMenuTokensForNotes(raw, gpIncludeIndex);
      const renderRaw = menuProtection.text;
      const injectMenus = (html) => {
        let out = String(html == null ? '' : html);
        menuProtection.boxes.forEach((box, n) => {
          out = out.split('%%TLMENUPROT_' + n + '_ZZ%%').join(box);
        });
        return out;
      };
      // 🆕 evOverride：调用方手上已有 event 对象时直接传进来，不再回查 tlCalEvents。
      //    ⚠️ 便利贴窗正文走 tlStickyNoteRefs（下方 line ~1255），那时 tlCalEvents 可能尚未刷新/不含该 uid，
      //    回查失败 → event=null → canEdit=false → 整段渲染（没有 .md-unit 区块），
      //    于是「找出相同 → 切换」定位不到非 checkbox 行（2026-10-30 用户回报：只有 checkbox 行会闪）。
      const event = evOverride || (uid ? tlCalEvents.find((x) => x.uid === uid) : null);
      const canEdit = !!(uid && event && (!event.ro || forceEditable));
      if (!canEdit) {
        // 🆕 2026-11-07：唯讀（include / ro）行程也要顯示小事件群外框。
        //   舊版這裡「整段渲染」直接 return，沒走 tlSplitMdBlocks，永遠不會產生 .md-unit.is-gp；
        //   便利貼層傳 forceEditable=true 走分塊，所以同一份內容在便利貼有框、行程視圖沒框。
        //   做法：用「原始底稿」的切块去切「顯示副本」（已剝 {gp}、已轉 checkbox，行數不變）。
        //   ★ roDot 时与便利贴 canEdit 分支用同一批 block：task 行内 roDot / 其它单元外层 roDot，
        //     最后一项次才与便利贴一致（2026-12-01 修正 24 vs 42）；gp 内仍只挂一颗外层点。
        //   无 roDot（节日/tooltip）时仍只包 gp/hr，维持旧行为零回归。
        const rawN = renderRaw.replace(/\r\n/g, '\n');
        // 🆕 roDot：唯讀（include 外部檔）行程仍顯示「編輯小圓點」當右鍵入口 →
        //    「跳轉到便利貼」等非編輯功能不會因唯讀而連入口一起消失（2026-11-08 使用者回報）。
        //    只有「有 uid、找得到事件、且 event.ro」才加；節日／tooltip（uid=null 或 event=null）維持無圓點。
        const roDot = !!(uid && event && event.ro && !forceEditable);
        // ★ 2026-12-01：项次必须与便利贴 canEdit 分支一致——便利贴对每个 tlSplitMdBlocks
        //   单元都给一颗圆点（task 行内 ✎ / 其它单元外层 ✎）。旧 ro 分支只包 gp+hr，
        //   段落／列表／标题／代码等没有圆点，同一事件最后项次会少很多（实测 24 vs 42）。
        //   ★★ 截图实测还有第二层问题：CSS counter 只数到 24（隐藏/重置导致），所以这里直接把
        //   编号用 counter-set 写进每颗点的 inline style，CSS 只负责显示，不再自己累加。
        const allBlocks = tlSplitMdBlocks(rawN);
        const seqByLine = new Map();
        allBlocks.forEach((b, idx) => { seqByLine.set(b.start, idx + 1); });
        const roOpts = roDot ? { roDot: true, seqByLine: seqByLine } : undefined;
        const display = tlNotesWithChecks(tlStripGpMarkers(rawN), uid, roOpts);
        // 🆕 2026-11-16：{include name="NAME"} 在分块之后、renderMarkdown 之前就地展开 →
        //   原始 data-start/end 行号不受影响；插入内容不经过 tlNotesWithChecks → GFM checkbox 天然 disabled（只读）。
        const renderChunk = (s) => tlRenderWithIncludes(s, gpIncludeIndex);
        const wrapBlocks = roDot ? allBlocks : allBlocks.filter((b) => b.type === 'gp' || b.type === 'hr');
        if (!wrapBlocks.length) return injectMenus(renderChunk(display));
        const dLines = display.replace(/\r\n/g, '\n').split('\n');
        let out = '', cursor = 0;
        wrapBlocks.forEach((b) => {
          if (cursor < b.start) out += renderChunk(dLines.slice(cursor, b.start).join('\n'));
          const isGp = b.type === 'gp';
          const chunkRaw = dLines.slice(b.start, b.end + 1).join('\n');
          const seq = seqByLine.get(b.start) || 0;
          const seqText = seq ? '<span class="gp-edit-seq-text">' + seq + '</span>' : '';
          // task 行沿用 tlNotesWithChecks 已挂好的行内 roDot，不再套 .md-unit（与 canEdit 分支同构）。
          if (b.type === 'task') {
            out += renderChunk(chunkRaw);
            cursor = b.end + 1;
            return;
          }
          const roBtn = roDot
            ? '<button type="button" class="md-unit-edit' + (b.type === 'hr' ? ' gp-edit-hr' : '') + '" data-ro="1" data-gp-seq="' + seq + '"' +
              (seq ? ' style="counter-set: gp-edit-item ' + (seq - 1) + '"' : '') +
              ' title="只读 · 右键可用「跳转到便利贴」等定位功能"' +
              ' data-uid="' + tlEscapeHtml(uid) + '" data-start="' + b.start + '" data-end="' + b.end + '" data-type="' + b.type + '"' +
              ' onclick="tlOpenRoDotMenu(event)">' + seqText + '\u270e</button>'
            : '';
          // 🆕 2026-11-14：唯讀 gp 也要掛 data-gp-rail（軌道外框走既有 mask trick），hr 不自帶 gp 屬性。
          // ★ gp 只在整组挂一颗外层 roBtn；移除 tlNotesWithChecks 在围栏内 checkbox 行挂的逐行 roDot，
          //   与便利贴 canEdit 分支的 plain:true 同口径（不然同一群两颗点）。块外 task 行的 roDot 保留。
          const chunkHtml = isGp && roDot
            ? chunkRaw.replace(/<button\b[^>]*\bclass="ev-md-edit"[^>]*>✎<\/button>/g, '')
            : chunkRaw;
          const unitHtml = '<div class="md-unit' + (isGp ? ' is-gp' : '') + '"' +
            (isGp && b.anim ? ' data-gp-anim="' + b.anim + '"' : '') +
            (isGp && b.railStyle ? ' data-gp-rail="' + b.railStyle + '"' : '') +
            (isGp && b.name ? ' data-gp-name="' + tlEscapeHtml(b.name) + '"' : '') +
            (isGp && b.termName ? ' data-gp-term="' + tlEscapeHtml(b.termName) + '"' : '') +
            (isGp && b.folded === true ? ' data-gp-fold-default="1"' : (isGp && b.folded === false ? ' data-gp-fold-default="0"' : '')) +
            (isGp ? tlGpInlineStyle(b) : '') + '>' +
            (isGp ? tlGpBadgesHtml(b) : '') + roBtn +
            renderChunk(isGp ? tlSeparateGpHorizontalRules(chunkHtml) : chunkHtml) + '</div>';
          out += isGp ? tlGpWidthShell(unitHtml, tlGpFenceKey(uid, b)) : unitHtml;
          cursor = b.end + 1;
        });
        if (cursor < dLines.length) out += renderChunk(dLines.slice(cursor).join('\n'));
        return injectMenus(out);
      }
      const lines = renderRaw.replace(/\r\n/g, '\n').split('\n');
      const blocks = tlSplitMdBlocks(renderRaw);
      // ★ 可编辑分支（便利贴走这里）也要写实体项次：CSS ::after 已关闭，不能漏。
      const seqByLine = new Map();
      blocks.forEach((b, idx) => { seqByLine.set(b.start, idx + 1); });
      const uidAttr = tlEscapeHtml(uid);
      let out = '';
      const payloadSink = [];   // ★ 隐藏 payload 延迟到所有渲染之后再还原（避免 corpus 里的 [[TERM]] 被误渲染）
      blocks.forEach((b) => {
        if (b.type === 'task') {
          // checkbox 行：保留既有「行內編輯小圓點」（編輯子事件），不加外層區塊圓點
          out += tlRenderNameRefs(tlRenderTermDefs(tlTaskLineWithIncludes(lines[b.start], gpIncludeIndex, uid, b.start, forceEditable, payloadSink, seqByLine))) + '\n';
          return;
        }
        // 🆕 只剝「顯示副本」的 {gp}；編輯對話框讀的是 ev.notes 原文，標記必須留著才能維持分組
        const chunk = tlStripGpMarkers(lines.slice(b.start, b.end + 1).join('\n'));
        // 🆕 gp 组内的 - [ ] 行必须先转成与一般 checkbox 相同的 .ev-md-check/.ev-cb HTML。
        //    否则 renderMarkdown 会把它们当 GFM 任务清单 → <ul><li> → .body ul li{list-style:disc}
        //    多出一个「.」项目符号，方框也变成浏览器原生灰框（2026-11-06 使用者回报）。
        //    整组只挂外层这一颗圆点 → 组内 plain：不挂行内圆点，但 checkbox 仍可勾选；
        //    baseLine＝b.start 把区块内索引补成整份 notes 的全域行号，供 tlToggleNoteCheck 回写。
        const prepared = (b.type === 'gp')
          ? tlNotesWithChecks(chunk, uid, { plain: true, baseLine: b.start })
          : chunk;
        const gpPrepared = b.type === 'gp' ? tlSeparateGpHorizontalRules(prepared) : prepared;
        const inner = tlRenderWithIncludes(gpPrepared, gpIncludeIndex);
        // 🆕 小事件群（连续同组 {gp} 行＝一个编辑小圆点区块）：只给 gp 区块挂 is-gp，
        //    由 CSS 画 1px currentColor 外框；task / code / table / para 等其它单元不受影响。
        //    🆕 2026-11-09：gp 区块若有 fg/bg attrs，追加 inline style 覆盖便利贴默认色
        const gpCls = b.type === 'gp' ? ' is-gp' : '';
        const gpStyle = b.type === 'gp' ? tlGpInlineStyle(b) : '';
        // 🆕 2026-11-14：gp 围栏属性徽标（右上角边框线）— TERM + ALERT
        const gpBadges = (b.type === 'gp') ? tlGpBadgesHtml(b) : '';
        // 🆕 2026-11-11：「整行就是一个 [[…]] 标示」的单行单元（闹铃／提醒／收藏／术语／日期标记）
        //   语义上＝一个小事件项目（闹铃还自带排程与完成状态），故便利贴右键菜单给它「📤 搬移项目」。
        //   判定放在渲染期——这里手上有原文；便利贴窗体那颗圆点只读属性，不必为开菜单去回读底稿。
        //   行首允许一个列表／引用符号（`- [[alert:…]]` 这种）；带 {gp} 的行已被上面剥掉标记、
        //   且 tlSplitMdBlocks 会把它们归到 gp 区块，走既有的整群搬移，两者不会重叠。
        const mkOne = (b.start === b.end && /^\s*(?:[-*>]\s+)?\[\[[^\]\n]+\]\]\s*$/.test(chunk)) ? ' data-mk="1"' : '';
        const seq = seqByLine.get(b.start) || 0;
        const seqText = seq ? '<span class="gp-edit-seq-text">' + seq + '</span>' : '';
        const unitHtml = '<div class="md-unit' + gpCls + '"' +
          (b.type === 'gp' && b.anim ? ' data-gp-anim="' + b.anim + '"' : '') +
          (b.type === 'gp' && b.railStyle ? ' data-gp-rail="' + b.railStyle + '"' : '') +
          (b.type === 'gp' && b.name ? ' data-gp-name="' + tlEscapeHtml(b.name) + '"' : '') +
          (b.type === 'gp' && b.termName ? ' data-gp-term="' + tlEscapeHtml(b.termName) + '"' : '') +
          (b.type === 'gp' && b.folded === true ? ' data-gp-fold-default="1"' : (b.type === 'gp' && b.folded === false ? ' data-gp-fold-default="0"' : '')) +
          gpStyle + '>' + gpBadges + '<button type="button" class="md-unit-edit' + (b.type === 'hr' ? ' gp-edit-hr' : '') + '"' +
          (seq ? ' data-gp-seq="' + seq + '" style="counter-set: gp-edit-item ' + (seq - 1) + '"' : '') +
          ' title="' + tlEditUnitTip(b.type) + '"' +
          ' data-uid="' + uidAttr + '" data-start="' + b.start + '" data-end="' + b.end + '" data-type="' + b.type + '"' + mkOne +
          ' onclick="tlOpenEditBlockDialog(event,\'' + uidAttr + '\',' + b.start + ',' + b.end + ',\'' + b.type + '\')">' + seqText + '\u270e</button>' +
          inner + '</div>';
        out += b.type === 'gp' ? tlGpWidthShell(unitHtml, tlGpFenceKey(uid, b)) : unitHtml;
      });
      // ★ 统一还原隐藏 payload：此时 termDefs/nameRefs/renderMarkdown 都已结束，
      //   payload JSON 里的 [[…]] 不会再被当 Markdown 渲染，data 属性引号保持完整。
      payloadSink.forEach((p, n) => { out = out.split('%%TLGPPAYLOAD' + n + '_ZZ%%').join(p); });
      return injectMenus(out);
    }
    function tlRenderNotes(notes, uid, forceEditable, evOverride) {
      const _top = tlGpPassEnter();
      try {
        const result = tlRenderNotesCore(notes, uid, forceEditable, evOverride);
        return _top ? String(result || '') + tlGpPassPayload(true) : result;
      } finally { tlGpPassLeave(); }
    }
    // 🆕「最小的 MD 表達單元」切分：回傳 [{start,end,type}]（行索引含頭尾）。
    //   type：gp 分組（連續同名 {gp} 標記行，整段原子，覆蓋其內的 task/list/para 等型態）/ code 代碼圍欄（整塊原子）/
    //   table 表格 / heading 標題 / hr 分隔線 / quote 引用 / task 勾選行（逐行獨立）/ list 列表 / para 段落。
    //   空行僅作分隔，不屬於任何區塊；**例外**：夾在「前後相同 {gp} 行」之間的連續空行，
    //   視為上一行 {gp} 的延續，併入同一個 gp 區塊（不拆成兩個小事件群）。
    //   ⚠️ {gp} 是硬邊界：所有「向前掃描」的 while 遇到帶標記的行就必須停，
    //      否則 para/list/quote/table 會把下一組 {gp} 行吞進來，圓點數就錯了。
    //      代碼圍欄是例外（整塊原子，圍欄內的 {gp} 不解析），故 gp 分支排在 isFence 之後。
    function tlSplitMdBlocks(text) {
      const lines = String(text == null ? '' : text).replace(/\r\n/g, '\n').split('\n');
      const gpKey = (l) => tlGpKeyOfLine(l);
      const isGp = (l) => gpKey(l) !== null;
      const isBlank = (l) => /^\s*$/.test(l);
      const isFence = (l) => /^\s*(```|~~~)/.test(l);
      const isHeading = (l) => /^#{1,6}(\s|$)/.test(l);
      const isHrText = (l) => /^[ \t]{0,3}(-{3,}|\*{3,}|_{3,})[ \t]+(.+?)[ \t]+\1[ \t]*$/.test(l); // 「--- 文字 ---」＝带文字的分割线
      const isHr = (l) => /^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l) || isHrText(l);
      const isQuote = (l) => /^\s{0,3}>/.test(l);
      const isTask = (l) => /^\s*[-*+]\s+\[[ xX]\]/.test(l);
      const isBullet = (l) => /^\s*[-*+]\s+\S/.test(l); // 必须有非空白内容
      const isOrdered = (l) => /^\s*\d{1,9}[.)]\s+\S/.test(l); // 必须有非空白内容
      const isList = (l) => !isTask(l) && !isFence(l) && (isBullet(l) || isOrdered(l));
      // 空列表项（- / * / + / 1. 后面只有空白）→ 视作分隔符，不归属任何区块
      const isEmptyListItem = (l) => /^\s*[-*+]\s*$/.test(l) || /^\s*\d{1,9}[.)]\s*$/.test(l);
      const isTableRow = (l) => !isBlank(l) && l.includes('|');
      const isTableDelim = (l) => /^[\s|:-]+$/.test(l) && l.includes('-') && l.includes('|');
      const isTableStart = (j) => j + 1 < lines.length && isTableRow(lines[j]) && isTableDelim(lines[j + 1]);
      const blocks = [];
      // 🆕 塊級 {gpX}…{/gpX} 區間索引：開啟行 → { end, fg, bg }（含 attrs，供渲染時透傳）
      const fenceStart = new Map();
      const fenceInfo = (typeof tlGpFenceScan === 'function') ? tlGpFenceScan(lines) : { ranges: [], markers: [] };
      const fenceMarkers = new Set(fenceInfo.markers);
      fenceInfo.ranges.forEach((r) => fenceStart.set(r.start, r));
      let i = 0;
      while (i < lines.length) {
        const line = lines[i];
        if (isBlank(line) || isEmptyListItem(line)) { i++; continue; }
        if (isFence(line)) {
          const marker = line.trim().slice(0, 3);
          let j = i + 1;
          while (j < lines.length && !(isFence(lines[j]) && lines[j].trim().slice(0, 3) === marker)) j++;
          blocks.push({ start: i, end: Math.min(j, lines.length - 1), type: 'code' });
          i = j + 1; continue;
        }
        // 🆕 塊級小事件群：優先於 isGp / task / list / table 等所有分支，整段（含兩行標記）原子化。
        //    標記行在顯示副本裡已被剝成空行，行數不變 → ro 外框與 baseLine 全部照舊。
        if (fenceStart.has(i)) {
          const fe = fenceStart.get(i);
          blocks.push({ start: i, end: fe.end, type: 'gp', fg: fe.fg || '', bg: fe.bg || '', anim: fe.anim || '', alert: fe.alert === true, termName: fe.termName || '', name: fe.name || '', railStyle: fe.railStyle || '', railA: fe.railA || '', railB: fe.railB || '', folded: (fe.folded === true) ? true : (fe.folded === false) ? false : null });
          i = fe.end + 1; continue;
        }
        // 🆕 連續且「group 名相同」的 {gp} 行＝一個小事件（一顆編輯小圓點）；
        //    名稱不同或中間夾了無標記行就斷開，同名但不連續也各自成組。
        //    **例外（2026-11-06）**：純空白行（可多行連續）視為「上一行 {gp} 的延續」——
        //    只有當空白行之後的第一行仍是同 key 的 {gp} 行，才把空白行連同後段併進同一群。
        if (isGp(line)) {
          const key = gpKey(line);
          let j = i + 1;
          // 🆕 塊級標記行是硬邊界：前一個同 key 的行尾群絕對不能把它吞進來，
          //    否則「前群{gpA} / {gpA} … {/gpA} / 後群{gpA}」會整片融合成一個群（2026-11-08）。
          while (j < lines.length && gpKey(lines[j]) === key && !fenceMarkers.has(j)) j++;
          // 反覆延伸，支援「gp 段 / 空行 / gp 段 / 空行 / gp 段」；
          // 空白行納入 [start,end]，baseLine 索引才連續、勾選回寫才不會改錯行。
          while (j < lines.length && isBlank(lines[j])) {
            let k = j;
            while (k < lines.length && isBlank(lines[k])) k++;
            if (k < lines.length && !fenceMarkers.has(k) && gpKey(lines[k]) === key) {
              j = k;
              while (j < lines.length && gpKey(lines[j]) === key && !fenceMarkers.has(j)) j++;
            } else break;
          }
          // 🆕 從行尾式 gp 第一行提取 fg/bg attrs（連續同名行之間 attrs 應一致；若不同，以第一行為準）
          const headAttrs = (typeof tlExtractGpAttrsFromLine === 'function')
            ? tlExtractGpAttrsFromLine(line) : { fg: '', bg: '' };
          blocks.push({ start: i, end: j - 1, type: 'gp', fg: headAttrs.fg || '', bg: headAttrs.bg || '', anim: headAttrs.anim || '', alert: headAttrs.alert === true, termName: headAttrs.termName || '', name: headAttrs.name || '', railStyle: headAttrs.railStyle || '', railA: headAttrs.railA || '', railB: headAttrs.railB || '', folded: (headAttrs.folded === true) ? true : (headAttrs.folded === false) ? false : null });
          i = j; continue;
        }
        if (isHeading(line)) { blocks.push({ start: i, end: i, type: 'heading' }); i++; continue; }
        if (isHr(line)) { blocks.push({ start: i, end: i, type: 'hr' }); i++; continue; }
        if (isQuote(line)) { let j = i; while (j < lines.length && isQuote(lines[j]) && !isGp(lines[j])) j++; blocks.push({ start: i, end: j - 1, type: 'quote' }); i = j; continue; }
        if (isTableStart(i)) { let j = i + 2; while (j < lines.length && isTableRow(lines[j]) && !isBlank(lines[j]) && !isGp(lines[j])) j++; blocks.push({ start: i, end: j - 1, type: 'table' }); i = j; continue; }
        if (isTask(line)) { blocks.push({ start: i, end: i, type: 'task' }); i++; continue; }
        if (isList(line)) {
          // 普通列表块：允许中间有空行或空列表项（- / * / + / 1. 后无内容），直到遇到非列表、非空行、非空列表项才断开
          let j = i + 1;
          while (j < lines.length) {
            if (isBlank(lines[j]) || isEmptyListItem(lines[j])) {
              // 空行或空列表项：往后看是否有更多列表项，有则继续，无则断开
              let k = j + 1;
              while (k < lines.length && (isBlank(lines[k]) || isEmptyListItem(lines[k]))) k++;
              if (k < lines.length && isList(lines[k]) && !isGp(lines[k])) { j = k; continue; }
              break;
            }
            if (isList(lines[j]) && !isGp(lines[j])) { j++; continue; }
            break;
          }
          blocks.push({ start: i, end: j - 1, type: 'list' });
          i = j; continue;
        }
        { let j = i;
          while (j < lines.length && !isBlank(lines[j]) && !isFence(lines[j]) && !isHeading(lines[j]) && !isHr(lines[j]) &&
                 !isQuote(lines[j]) && !isTask(lines[j]) && !isList(lines[j]) && !isTableStart(j) && !isGp(lines[j])) j++;
          if (j === i) j = i + 1;
          blocks.push({ start: i, end: j - 1, type: 'para' }); i = j; continue;
        }
      }
      return blocks;
    }
    // 備註 checkbox 行內的 建立日 / deadline / completed 標記（顯示層轉換，不改寫源）：
    //   [[cr:...]] → 🆕（建立日）、裸日期與 [[dl:...]] → 📅、[[cp:...]] → ✅（cr 須排在最前，先轉才不會被 dl 規則吃掉）
    // 🆕 2026-11-08：cr / dl / cp（含裸日期）統一渲染成「一顆長徽標」＝圖示＋月-日（小字），
    //   完整的「日期+時間」放在 title（hover tooltip）與 data-date（給 VIEW 排序讀取）。
    //   ⚠️ 只動顯示層，底稿 [[...]] 原文完全不改；畫面不顯示年／時間，排序仍拿得到 date+time。
    function tlDateMarkHtml(kind, full) {
      const meta = { cr: ['\u{1F195}', '建立日'], dl: ['\u{1F4C5}', '预计完成'], cp: ['\u2705', '完成日'] }[kind];
      return '<span class="ev-date-mark ev-date-' + kind + '" title="' + tlEscapeHtml(meta[1] + ' ' + full) +
        '" data-date="' + tlEscapeHtml(full) + '">' + meta[0] + ' <span class="ev-date-mark-md">' +
        tlEscapeHtml(full.slice(5, 10)) + '</span></span>';
    }
    function tlRenderNoteMarkers(text) {
      return String(text)
        .replace(/\[\[cr:(\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?)\]\]/g, (m, d) => tlDateMarkHtml('cr', d))
        .replace(/\[\[(?:dl:)?(\d{4}-\d{2}-\d{2})\]\]/g, (m, d) => tlDateMarkHtml('dl', d))
        .replace(/\[\[cp:(\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?)\]\]/g, (m, d) => tlDateMarkHtml('cp', d));
    }
    // 逐行套用 cr/dl/cp 顯示轉換（跳過代碼圍欄，避免圍欄內 [[]] 被誤轉）；
    //   讓「非 checkbox 行」也能正確渲染 [[cr:…]]→🆕、[[dl:…]]→📅、[[cp:…]]→✅（原只對 checkbox 行生效）
    function tlRenderNoteMarkersLines(text) {
      let inFence = false;
      return String(text).split('\n').map(function (line) {
        if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return line; }
        if (inFence) return line;
        return tlRenderNoteMarkers(line);
      }).join('\n');
    }
    // 逐「編輯小圓點單元」補 1 個 [[cr:建立日]]（不是每個自然行都加！）；與 checkbox 行 tlEnsureCrMarker 同口徑，
    //   一個單元（tlSplitMdBlocks 的一個 block＝一個編輯小圓點）只補 1 個 cr，已含則不動、dl/cp 前插入。
    function tlEnsureCrMarkerForBlock(blockText, todayStr) {
      if (/\[\[cr:\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?\]\]/.test(blockText)) return blockText;  // 單元已含 cr：保留原值、不重複補
      const lines = String(blockText).replace(/\r\n/g, '\n').split('\n');
      let last = lines.length - 1;
      while (last >= 0 && !lines[last].trim()) last--;
      if (last < 0) return '[[cr:' + todayStr + ']]';  // 全空單元：直接給建立日標記
      const cr = '[[cr:' + todayStr + ']]';
      const whole = lines[last];
      // 🆕 {gp} 組的最後一行帶分組標記：cr 要插在標記「之前」，讓標記繼續留在行尾、
      //    顯示剝離後也不會留下孤立空格。無標記時 cut＝行尾，行為與原邏輯完全一致。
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
    //   非 checkbox 行（純文字／標題／表格／程式碼）一律原樣保留；與便利貼窗 ensureCrMarkersForCheckboxLines 同口徑。
    //   單行格式仍交給 tlEnsureCrMarkerForBlock（cr 插在 {gp} 之前、dl/cp 之前、已有 cr 不動）。
    function tlEnsureCrMarkersForCheckboxLines(blockText, todayStr) {
      let inFence = false;
      return String(blockText == null ? '' : blockText).replace(/\r\n/g, '\n').split('\n').map(function (line) {
        if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return line; }
        if (inFence) return line;
        if (!/^\s*-\s+\[[ xX]\]\s?/.test(line)) return line;   // 非 checkbox：不注入 cr
        return tlEnsureCrMarkerForBlock(line, todayStr);         // 單行＝一個單元，已有 cr 自行短路
      }).join('\n');
    }
    // 整段 notes：按「編輯小圓點單元」逐塊各補 1 個 cr（代碼圍欄 / 表格不注入，避免破壞結構）；供整份事件表單保存時使用
    function tlEnsureCrMarkersForUnits(text, todayStr) {
      const raw = String(text == null ? '' : text).replace(/\r\n/g, '\n');
      const lines = raw.split('\n');
      const blocks = tlSplitMdBlocks(raw);
      if (!blocks.length) return raw;
      let out = '';
      let cursor = 0;
      blocks.forEach((b) => {
        while (cursor < b.start) { out += lines[cursor] + '\n'; cursor++; }
        const blockText = lines.slice(b.start, b.end + 1).join('\n');
        out += ((b.type === 'code' || b.type === 'table') ? blockText : tlEnsureCrMarkersForCheckboxLines(blockText, todayStr)) + '\n';
        cursor = b.end + 1;
      });
      while (cursor < lines.length) { out += lines[cursor] + '\n'; cursor++; }
      return out.replace(/\s+$/, '');
    }
    // 🆕 術語記號解析（單一可信來源：渲染 tlRenderTermDefs 與 Glossary 術語表 tlCollectTerms 共用）：
    //   [[term]] / [[term:釋義]] / [[term:釋義:領域]] / [[term:釋義:領域:發行]] / [[term:釋義:領域:發行:父階]]
    //     → { term, def, domain }／＋release／＋parent（只在有值時才掛該欄位）
    //   5 段以上：末段＝父階、倒數第二段＝發行、倒數第三段＝領域、其餘（可含冒號）併回釋義。
    //   4 段：末段＝發行、倒數第二段＝領域、其餘併回釋義。
    //   1~3 段沿用舊口徑：末段＝領域、之前全為釋義（釋義可含冒號）→ 既有資料零回歸。
    //   ⚠️ 與當年加「發行」同一類取捨：從末尾數，所以「釋義含冒號 ＋ 領域 ＋ 發行 ＋ 父階」要四欄一起填，
    //      少填一欄多出來的冒號就會被拆成後面幾欄（表單 check() 會擋）。
    //   ⚠️ 舊「3 段且釋義含冒號」可用末尾空段 [[term:釋義:領域:]] 明確標成 4 段語法。
    //   dl / cp / cr 前綴（日期標記）與裸日期 [[YYYY-MM-DD]] 不屬於術語 → 返回 null（留給 📅/✅ 機制）。
    function tlParseTermToken(inner) {
      const full = String(inner == null ? '' : inner).trim();
      if (!full) return null;
      const firstColon = full.indexOf(':');
      let term, rest;
      if (firstColon === -1) {
        term = full; rest = '';
        if (term === 'dl' || term === 'cp' || term === 'cr') return null;                     // 日期標記名稱
        if (/^\d{4}-\d{2}-\d{2}$/.test(term)) return null;                   // 裸日期 → dl 機制
      } else {
        term = full.slice(0, firstColon).trim();
        rest = full.slice(firstColon + 1);
        if (term === 'dl' || term === 'cp' || term === 'cr') return null;                     // 日期標記（dl:/cp: 後接日期）
      }
      if (!term) return null;
      if (/^remind$/i.test(term)) return null;                               // 提醒標記（remind:Title:Rule），不屬術語
      if (/^bookmark$/i.test(term)) return null;                             // 收藏標記（bookmark:Title:Note），不屬術語
      if (/^alert$/i.test(term)) return null;                                // 鬧鈴標記（alert:內容:下次提醒:間隔:是/否），不屬術語
      // 從末尾數欄位：rest 有 ≥3 個冒號＝5 段（含父階）；≥2 個冒號＝4 段（含發行）；其餘沿用舊 1~3 段口徑。
      const parts = rest.split(':');
      let def, domain, release = '', parent = '';
      if (parts.length >= 4) {
        parent = parts[parts.length - 1].trim();
        release = parts[parts.length - 2].trim();
        domain = parts[parts.length - 3].trim();
        def = parts.slice(0, -3).join(':').trim();   // 釋義可含冒號 → 原樣併回
      } else if (parts.length >= 3) {
        release = parts[parts.length - 1].trim();
        domain = parts[parts.length - 2].trim();
        def = parts.slice(0, -2).join(':').trim();   // 釋義可含冒號 → 原樣併回
      } else {
        const lastColon = rest.lastIndexOf(':');
        def = lastColon === -1 ? rest.trim() : rest.slice(0, lastColon).trim();
        domain = lastColon === -1 ? '' : rest.slice(lastColon + 1).trim();
      }
      const out = { term: term, def: def, domain: domain };
      // ⛔ 無值時不掛該欄位：既有 tlParseTermToken('Apple:苹果:水果') 深比較斷言零回歸。
      if (release) out.release = release;
      if (parent) out.parent = parent;
      return out;
    }
    // 🆕 術語膠囊 tooltip 文案（唯一可信來源：事件正文 tlRenderTermDefs 與術語表 tlGlossCapHtml 共用）。
    //   釋義列表照舊用 --- 串；第 5 欄「父階」不佔膠囊本體，只在尾端掛「↑ 父阶：X」，
    //   免得被誤讀成另一條釋義（也避免正文膠囊因多一顆小胶囊而變寬/變高）。
    function tlTermTooltip(defs, t) {
      const head = (defs || []).join(' --- ');
      const tail = (t && t.parent) ? '↑ 父阶：' + t.parent : '';
      if (!head) return tail;
      return tail ? head + ' --- ' + tail : head;
    }
    // 🆕 全局術語釋義映射（緩存，tlCalEvents 引用變更時自動失效）：
    //   掃描所有事件 title + notes 中的 [[term:釋義]] 記號，彙整每個 term 的全部釋義。
    //   渲染膠囊時查此表，讓未寫釋義的 [[term]] 也能 tooltip 顯示同名術語的釋義。
    let _tlTermDefMap = null;
    let _tlTermDefMapSource = null;
    function tlGetTermDefMap() {
      if (_tlTermDefMap && _tlTermDefMapSource === tlCalEvents) return _tlTermDefMap;
      const map = new Map();
      const scan = (text) => {
        if (!text) return;
        let inFence = false;
        String(text).split('\n').forEach((line) => {
          if (/^\s*```/.test(line)) { inFence = !inFence; return; }
          if (inFence) return;
          String(line).replace(/\[\[([^\]\n]+)\]\]/g, (m, inner) => {
            const t = tlParseTermToken(inner);
            if (t && t.def) {
              const key = t.term.toLowerCase();
              if (!map.has(key)) map.set(key, []);
              const arr = map.get(key);
              if (!arr.includes(t.def)) arr.push(t.def);
            }
            return m;
          });
        });
      };
      (tlCalEvents || []).forEach((ev) => { scan(ev.title); scan(ev.notes); });
      _tlTermDefMap = map;
      _tlTermDefMapSource = tlCalEvents;
      return map;
    }
    // 🆕 鬧鈴徽標：固定模式顯示時間與狀態，循環模式顯示每日／週期／周年時間；間隔放 hover tooltip。
    //   「alert」只是記號名稱、沒有資訊量，不顯示；非標準格式仍以原文顯示。
    //   非標準格式（如 [[alert:買東西]]）仍走 ⏰ 徽標，內容照原樣顯示、不掛時間與狀態膠囊。
    function tlAlertBadgeHtml(inner) {
      const body = String(inner);
      const parsed = body.match(/^alert:([\s\S]*?):((?:\d{4}-\d{2}-\d{2} \d{4})|(?:anniversary\s+\d{4}-\d{2}-\d{2}\s+\d{4})|(?:everyday\s+\d{4})|(?:w[1-7]\s*-\s*w[1-7]\s+\d{4})|(?:w[1-7](?:\s*,\s*w[1-7])+\s+\d{4}))\s*:\s*([1-9]\d*)\s*(m|h|d)(?:\s*:\s*([^\]]*))?$/i);
      const message = (parsed ? parsed[1] : body.slice(body.indexOf(':') + 1)).trim();
      const head = '<span class="tl-alert-ic">⏰</span>' + tlEscapeHtml(message);
      if (!parsed) return '<span class="tl-alert">' + head + '</span>';
      if (!/^\d{4}-\d{2}-\d{2} \d{4}$/.test(parsed[2])) {
        const anniversary = parsed[2].match(/^anniversary\s+\d{4}-(\d{2})-(\d{2})\s+(\d{4})$/i);
        const daily = parsed[2].match(/^everyday\s+(\d{4})$/i);
        const weekdays = parsed[2].match(/^w([1-7])\s*-\s*w([1-7])\s+(\d{4})$/i);
        const weekdayList = parsed[2].match(/^(w[1-7](?:\s*,\s*w[1-7])+) (\d{4})$/i);
        if (!anniversary && !daily && !weekdays && !weekdayList) return '<span class="tl-alert">' + head + '</span>';
        const weekdayNames = '一二三四五六日';
        const time = anniversary ? anniversary[3] : (daily ? daily[1] : (weekdayList ? weekdayList[2] : weekdays[3]));
        const weekdayDisplay = weekdayList
          ? '每周' + weekdayList[1].match(/w[1-7]/gi).map((token) => weekdayNames[Number(token.slice(1)) - 1]).join('、')
          : (weekdays ? '周' + weekdayNames[Number(weekdays[1]) - 1] +
            '至周' + weekdayNames[Number(weekdays[2]) - 1] : '');
        const displayWhen = (anniversary ? '每年 ' + anniversary[1] + '月' + anniversary[2] + '日'
          : (daily ? '每日' : weekdayDisplay)) + ' ' + time.slice(0, 2) + ':' + time.slice(2);
        const tooltip = ['循環提醒 ' + displayWhen,
          '間隔 ' + parsed[3] + ({ m: '分鐘', h: '小時', d: '天' })[parsed[4]]].join(' · ');
        return '<span class="tl-alert" title="' + tlEscapeHtml(tooltip) + '">' + head +
          '<span class="tl-alert-when">' + tlEscapeHtml(displayWhen) + '</span></span>';
      }
      const displayWhen = parsed[2].replace(/^(\d{4}-\d{2}-\d{2} )(\d{2})(\d{2})$/, '$1$2:$3');
      const done = parsed[5] === '是';
      const tooltip = ['下次提醒 ' + displayWhen,
        '間隔 ' + parsed[3] + ({ m: '分鐘', h: '小時', d: '天' })[parsed[4]],
        done ? '已完成' : '未結束'].join(' · ');
      return '<span class="tl-alert' + (done ? ' done' : '') + '" title="' + tlEscapeHtml(tooltip) + '">' + head +
        '<span class="tl-alert-when">' + tlEscapeHtml(displayWhen.slice(5)) + '</span>' +
        '<span class="tl-alert-state">' + (done ? '☑ 已完成' : '☐ 未完成') + '</span></span>';
    }
    // 🆕 術語（term）渲染（立體膠囊＋tooltip 顯示釋義）：
    //   [[term]]                → 立體膠囊（term）＋ 若全局 Glossary 有釋義則 tooltip 顯示
    //   [[term:釋義]]            → 立體膠囊(term) ＋ 釋義以 tooltip 呈現（hover）
    //   [[term:釋義:領域]]       → 立體膠囊(term) ＋ 領域為內嵌小膠囊 ＋ 釋義 tooltip
    //   [[term:釋義:領域:發行]]  → 再加一顆「發行」小膠囊（首發／發布等創作節點）
    //   [[term:釋義:領域:發行:父階]] → 第 5 欄不加胶囊，只在 tooltip 尾端掛「↑ 父阶：X」
    //   同名術語的多個釋義以 --- 分隔全部顯示。
    //   膠囊一律帶 data-term＝原始術語名（右鍵選單的識別鍵；雙軌制：識別用原始值，不用渲染後字串）。
    //   逐行處理並跳過代碼圍欄，避免代碼塊內 [[…]] 被誤轉。解析規則見 tlParseTermToken。
    function tlRenderTermDefs(text) {
      const defMap = tlGetTermDefMap();
      // 🆕 2026-11-22：正文 [[term]] 胶囊与 {list TERM} 同口径显示花刮号徽标——
      //   只要存在 TERM="该名称" 围栏（有详细说明）就加；判定直接复用 tlCollectGpTermList 的 hasFence，
      //   ⛔不要另写一套围栏扫描（否则与清单/弹层的 hasFence 口径漂移）。
      const fenceTerms = (typeof tlCollectGpTermList === 'function') ? tlCollectGpTermList('') : new Map();
      let inFence = false;
      return String(text).split('\n').map(function (line) {
        if (/^\s*```/.test(line)) { inFence = !inFence; return line; }
        if (inFence) return line;
        return line.replace(/\[\[([^\]\n]+)\]\]/g, function (m, inner) {
          // 🆕 提醒標記：[[remind:Title:Rule]] → 紅框膠囊（獨立於 term 的金色立體膠囊，便於區分）
          if (/^remind:/i.test(inner)) {
            const body = inner.slice(inner.indexOf(':') + 1).trim();
            const c2 = body.indexOf(':');
            const rTitle = c2 === -1 ? body : body.slice(0, c2).trim();
            const rRule = c2 === -1 ? '' : body.slice(c2 + 1).trim();
            return '<span class="tl-remind"' + (rRule ? ' title="' + tlEscapeHtml(rRule) + '"' : '') + '>' +
              '<span class="tl-remind-ic">🔔</span>' + tlEscapeHtml(rTitle) + '</span>';
          }
          // 🆕 收藏標記：[[bookmark:Title:Note]] → 藍框膠囊（獨立於 term，便於標記收藏項目）
          if (/^bookmark:/i.test(inner)) {
            const body = inner.slice(inner.indexOf(':') + 1).trim();
            const c2 = body.indexOf(':');
            const bTitle = c2 === -1 ? body : body.slice(0, c2).trim();
            const bNote = c2 === -1 ? '' : body.slice(c2 + 1).trim();
            return '<span class="tl-bookmark"' + (bNote ? ' title="' + tlEscapeHtml(bNote) + '"' : '') + '>' +
              '<span class="tl-bookmark-ic"><svg viewBox="0 0 24 24" width="1em" height="1em" focusable="false" aria-hidden="true"><path fill="currentColor" d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg></span>' + tlEscapeHtml(bTitle) + '</span>';
          }
          // 🆕 鬧鈴標記：[[alert:內容:下次提醒:間隔:是/否]] → ⏰ 徽標＋內容原文（排程細節放 title，不顯示「alert」字樣）
          if (/^alert:/i.test(inner)) return tlAlertBadgeHtml(inner);
          const t = tlParseTermToken(inner);
          if (!t) return m;
          const allDefs = [];
          if (t.def) allDefs.push(t.def);
          const globalDefs = defMap.get(t.term.toLowerCase());
          if (globalDefs) globalDefs.forEach((d) => { if (!allDefs.includes(d)) allDefs.push(d); });
          const tooltip = tlTermTooltip(allDefs, t);
          const fenceHit = fenceTerms.get(t.term.toLowerCase());
          const hasFence = !!(fenceHit && fenceHit.hasFence);
          // 🆕 2026-11-22：与 {list TERM} 同款「📖 { } 术语」——📖 保留 TERM 身份，避免与具名围栏的「{ } 名称」混淆。
          const brace = '📖 ' + (hasFence ? '<span class="gp-brace-mark">{ }</span> ' : '');
          // ★ 有围栏者必须带 data-gp-term-nav：三端点击跳转委托只认此属性，⛔只加花刮号外观会丢掉跳转。
          const navAttr = hasFence ? ' data-gp-term-nav="' + tlEscapeHtml(t.term) + '"' : '';
          const termHtml = '<span class="tl-term-cap"' +
            ' data-term="' + tlEscapeHtml(t.term) + '"' + navAttr +
            (tooltip ? ' title="' + tlEscapeHtml(tooltip) + '"' : '') + '>' +
            brace + tlEscapeHtml(t.term) +
            (t.domain ? '<span class="tl-term-domain">' + tlEscapeHtml(t.domain) + '</span>' : '') +
            (t.release ? '<span class="tl-term-release">' + tlEscapeHtml(t.release) + '</span>' : '') +
            '</span>';
          return '<span class="tl-term">' + termHtml + '</span>';
        });
      }).join('\n');
    }
    // 🆕 2026-11-15：围栏名称引用 {NAME=围栏名称} → 金色名称胶囊（可点击跳转到该名称的围栏小事件群）。
    //   与 tlRenderTermDefs 同层管线、同口径：逐行处理、跳过代码围栏；纯显示层，底稿原文不动。
    //   正则要求 '{' 紧邻 NAME= → 不会误中围栏开行 '{gpX|…|NAME=…}'（那里 NAME 前是 '|' 不是 '{'）。
    //   点击由各窗体委托处理（主窗 tlJumpToGpName／便利贴经 IPC 回主窗），这里只产出 data-gp-name-ref。
    //   三端同口径：VIEW 引擎 D.nameRefs（view-sticky-rules.js）；便利贴窗只收 HTML 不自己渲染。
    function tlRenderNameRefs(text) {
      let inFence = false;
      return String(text).split('\n').map(function (line, lineIdx) {
        if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return line; }
        if (inFence) return line;
        // 名称引用兼容读取：{ / NAME / = / } 周边半角空白容忍；值复用 tlQuotedVal 剥引号（任意成对/混搭引号＋裸值）。
        //   ★ 仍要求 '{' 紧邻 NAME（中间只容空白）→ 不会误中围栏开行 '{gpX|…|NAME=…}'（那里 NAME 前是 '|'）。
        return line.replace(/\{[ \t]*NAME[ \t]*=[ \t]*([^{}\n]*?)[ \t]*\}/g, function (m, rawVal) {
          const nm = tlQuotedVal(rawVal);
          if (!nm) return m;
          // ★ data-gp-src-line＝名称引用所在的备注正文 0-based 行号：
          //   返回点三栏必须记录「被点链接那一行」（实测 107），不是整个围栏起始行（101）。
          //   便利贴正文 HTML 由这里产出，两端共用同一属性。
          return '<span class="gp-name-ref" data-gp-name-ref="' + tlEscapeHtml(nm) + '"' +
            ' data-gp-caption-directive="' + tlEscapeHtml(m) + '"' +
            ' data-gp-src-line="' + lineIdx + '"' +
            ' title="跳转到围栏：' + tlEscapeHtml(nm) + '"><span class="gp-brace-mark">{ }</span> ' + tlEscapeHtml(nm) + '</span>';
        });
      }).join('\n');
    }
    // ========== 🆕 2026-11-16：{include name="NAME"} 围栏内容插入（只读 · 纯显示层） ==========
    // 语义：在语法「所在位置」就地插入「所有 NAME=NAME 的围栏内部内容」（依底稿出现顺序全部插入）。
    //   ⚠️ 2026-11-16 修正：原本把插入内容 append 到整行结尾 → 视觉上跑到便利贴末尾；
    //      改为 line.replace() 就地替换 → 紧跟在「如:」之后（可换行）。
    //   · 底稿原文不动；插入内容由 renderInsert 预渲染成只读 HTML（不挂 uid/data-line/onclick）＋虚线外框。
    //   · 递归展开内层 include，深度上限 8；当前链上同名不再展开（防环）。
    //   · 找不到名称 → 仍产出结果框（render(raw='', …, missing=true)），由框内显示「找不到资料」，
    //     不再把花刮号指令退回成裸文字（2026-11-23 使用者要求）。
    //   · 代码围栏内不解析（与 tlRenderNameRefs / tlRenderTermDefs 同口径）。
    //   index：Map<lowercaseName, Array<rawInnerText>>，一次建好供整份 notes 的所有 chunk 共用。
    //   renderInsert(raw, name)：把围栏内部 markdown 预渲染成带 .gp-include-box 外框的 HTML；缺省原样回传。
    // 解析单个 {include …} token：三种来源 ——
    //   · name="X"（或 'X'）→ 插 NAME=X 的围栏内容，lookupKey = x（裸小写，旧口径）
    //   · TERM=X（可带引号）→ 插 TERM=X 的围栏内容（TERM 详细说明），lookupKey = 'term:'+x
    //   · SCHEDULE="X"（或 STICKY="X"，两者等价，可带 DATE="YYYY-MM-DD"）→ 插该日程事件的备注正文，lookupKey = 'schedule:'+x(+date)
    //   · picture="X"（可带引号/裸值）→ 插 calendar.md 同目录图片 X，lookupKey = 'picture:'+x（不查围栏索引）
    //   showLabel／showDirective 可选（=true/on/1/yes 为真，默认 false）；参数顺序无关、大小写不敏感。
    function tlParseIncludeToken(token) {
      const s = String(token == null ? '' : token);
      // ★ 2027-01-02：改属性感知解析（与 tlExpandMacros overrides 的 attrRe 同口径）——
      //   quoted 值整体消费后 regex 才前进，值内部不再被二次扫描。
      //   修复：宏展开后的指令带 gpMacroFrom="macro name=置顶"，旧全文扫描会在值内误命中
      //   ` name=置顶"`（裸值分支连闭引号一起捕获）→ NAME 被误读成「置顶"」且优先级高于 SCHEDULE
      //   → 指令被误判成围栏 include → 误报「找不到围栏小事件群「置顶"」」（2027-01-02 用户回报）。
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
      // ★ 2026-12-31：sort 选择参数（orig|asc|desc；省略/非法值归一为 orig）。
      const sortVal = String(attrs.sort || '').toLowerCase();
      const sort = (sortVal === 'asc' || sortVal === 'desc') ? sortVal : 'orig';
      const headWord = ('schedule' in attrs) ? 'SCHEDULE' : (('sticky' in attrs) ? 'STICKY' : '');
      return { name, kind, lookupKey, date: dtVal, headWord: headWord, showLabel: truthy('showlabel'), showDirective: truthy('showdirective'), folded: boolTri('folded'), onlyUndone: truthy('onlyundone'), sort: sort };
    }
    // ★ 2026-12-26：{include SCHEDULE="标题" DATE="YYYY-MM-DD"} 按「标题＋可选日期」查日程事件取 ev.notes。
    //   与 tlCollectGpScheduleList / tlGpScheduleMenuItems 完全同口径（清洗标题、DATE 可选、多条取首条）。
    function tlCleanScheduleTitle(s) {
      return String(s == null ? '' : s).replace(/<\/?[A-Za-z][^>]*>/g, '').replace(/^\s*#{1,6}\s+/, '').trim();
    }
    // ★ 2026-12-30：自定义 VIEW 规则延后套用（tlFireDeferredCustomViewRules 的定位/信标保护门＋30s 兜底），
    //   缓存里可能只有内置「🔔 提醒」，尚无「# 分页签显示」这类自定义投影贴 →
    //   {include SCHEDULE="自定义VIEW标题"} 会误报「找不到日程事件」。按命中失败时只对这一条规则现算一次。
    let _tlViewRuleFallbackDepth = 0;
    function tlFindViewRuleForInclude(title) {
      const S = window.GpDirectiveSchema || {};
      const clean = (typeof tlCleanScheduleTitle === 'function') ? tlCleanScheduleTitle : (S.gpCleanScheduleTitle || ((s) => String(s || '').trim()));
      const want = clean(title).toLowerCase();
      if (!want) return null;
      const pending = (typeof tlPendingCustomViewRules !== 'undefined' && Array.isArray(tlPendingCustomViewRules))
        ? tlPendingCustomViewRules : [];
      const rules = (Array.isArray(tlCustomViewRules) && tlCustomViewRules.length) ? tlCustomViewRules : pending;
      return rules.find((r) => r && r.enabled && clean(r.title).toLowerCase() === want) || null;
    }
    function tlFindScheduleEventForInclude(title, date) {
      const S = window.GpDirectiveSchema || {};
      if (typeof S.findScheduleRow !== 'function') return null;
      const hit = S.findScheduleRow(tlCollectGpScheduleList(), title, date, tlCleanScheduleTitle);
      if (hit) {
        // ★ 2026-12-31：清单行只含 uid/title/date/src，不含 notes → 必须按 uid 回查完整事件取 ev.notes，
        //   否则 {include SCHEDULE="..."} 永远误报「没有备注内容」。VIEW 行本身已带 notes/html。
        if (hit.isView) return hit;
        const events = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
        return (events || []).find((x) => x && String(x.uid || '') === String(hit.uid || '')) || hit;
      }
      if (_tlViewRuleFallbackDepth > 0 || (date && String(date).trim())) return null;
      const rule = tlFindViewRuleForInclude(title);
      if (!rule || !window.ViewStickyRules || typeof window.ViewStickyRules.buildRef !== 'function') return null;
      _tlViewRuleFallbackDepth++;
      try {
        const events = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
        const ref = window.ViewStickyRules.buildRef(rule, events, tlCustomViewDeps());
        if (!ref) return null;
        return { uid: ref.key, viewKey: ref.key, isView: true, title: ref.title, date: '',
          notes: String(ref.notes || ''), html: String(ref.html || ''), sticky: 1 };
      } catch (e) { console.error('[tlFindScheduleEventForInclude] VIEW 规则按需现算失败:', e); return null; }
      finally { _tlViewRuleFallbackDepth--; }
    }
    // ★ 2026-12-24：{include} 递归展开时整颗保护行内 {menu ...} token ——
    //   {menu} 的选项指令里允许写 {include}，若被外层 include 递归先吃掉，
    //   会把结果框 HTML 塞进 menu 原文 → data-gp-menu-key 开标签断裂／串入别处内容／双 observer 死循环。
    //   复用 tlScanMenuTokens 的「引号感知＋花括号配对」；占位符保留原 token 换行数防 inFence/行号漂移。
    function tlProtectMenuTokensInIncludeExpand(src) {
      const s = String(src == null ? '' : src);
      const tokens = (typeof tlScanMenuTokens === 'function') ? tlScanMenuTokens(s) : [];
      if (!tokens.length) return { text: s, payloads: [] };
      const payloads = [];
      let out = s;
      for (let k = tokens.length - 1; k >= 0; k--) {
        const t = tokens[k];
        const nl = (String(t.token).match(/\n/g) || []).length;
        const tok = '%%TLMENUPROTINC_' + payloads.length + '_ZZ%%' + (nl ? '\n'.repeat(nl) : '');
        payloads.push({ tok: tok, value: t.token });
        out = out.slice(0, t.index) + tok + out.slice(t.end);
      }
      return { text: out, payloads: payloads };
    }
    function tlRestoreMenuTokensInIncludeExpand(html, payloads) {
      let out = String(html);
      for (let i = 0; i < payloads.length; i++) out = out.split(payloads[i].tok).join(payloads[i].value);
      return out;
    }
    function tlExpandGpIncludes(text, index, renderInsert) {
      const src = String(text == null ? '' : text);
      // picture= 不依赖围栏索引：即使 index 为空也要展开。
      if (!src) return src;
      const RE_ANY = /\{include\s[^}]*\}/i;
      const RE_ONE = /\{include\s[^}]*\}/gi;
      const MAX_DEPTH = 8;
      const render = typeof renderInsert === 'function' ? renderInsert : (raw) => raw;
      const expand = (s, depth, chain) => {
        if (depth > MAX_DEPTH) return s;
        const prot = tlProtectMenuTokensInIncludeExpand(s);
        // ★ 2026-12-24 定案：允许渲染 1～4 层，第 5 层（depth>=4）正文里的原始源码指令才转纯文本；
        //   宏定义行任何深度都只作文本，宏展开产出的指令照常展开。
        const protBody = (depth >= 4 && typeof tlProtectSourceDirectivesInBody === 'function')
          ? tlProtectSourceDirectivesInBody(prot.text) : { text: prot.text, payloads: [] };
        let inFence = false;
        const expanded = String(protBody.text).split('\n').map((line) => {
          if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return line; }
          if (inFence || !RE_ANY.test(line)) return line;
          // ★ 2026-12-23：宏定义行里的 {include …} 只作文本展示（含宏调用/include 展开出来的库正文）。
          if (tlIsMacroDefLine(line)) return line;
          return line.replace(RE_ONE, function (m) {
            const p = tlParseIncludeToken(m);
            const nm = p.name;
            if (!nm) return m;
            // picture= 不查围栏索引：直接产出占位，由后续路径解析填入真实图片 src。
            if (p.kind === 'picture') return render('', nm, p.showLabel, m, p.showDirective, p.kind, p.folded, false, p.date, p.headWord);
            // SCHEDULE/STICKY= 不查围栏索引：按标题＋可选 DATE 查日程事件，正文取 ev.notes（与日程菜单同口径）。
            if (p.kind === 'schedule') {
              const ev = tlFindScheduleEventForInclude(nm, p.date);
              // ★ 2026-12-30：VIEW 投影贴直接透传已渲染的 .vsr-display 页签 HTML（与 VIEW 便利贴同口径）。
              const S = window.GpDirectiveSchema || {};
              const raw = !ev ? '' : (ev.isView && ev.html && S.stashViewHtml
                ? S.stashViewHtml(ev.html)
                : (String(ev.notes || '') || ('日程「' + nm + '」· ' + (p.date || ev.date || (ev.isView ? 'VIEW' : '')) + '（没有备注内容）')));
              return render(raw, nm, p.showLabel, m, p.showDirective, p.kind, p.folded, !ev, p.date, p.headWord);
            }
            const key = p.lookupKey;                        // name= → 裸小写；TERM= → 'term:' 前缀
            if (chain.has(key)) return '';                  // 环：吞掉标记，不再展开
            const contents = index && typeof index.get === 'function' ? index.get(key) : null;
            // 找不到：仍走结果框，正文区显示找不到资料（⛔不能再退回裸指令文字）
            if (!contents || !contents.length) return render('', nm, p.showLabel, m, p.showDirective, p.kind, p.folded, true, p.date, p.headWord);
            return contents.map((raw) => {
              const sub = expand(raw, depth + 1, new Set(chain).add(key));
              return render(sub, nm, p.showLabel, m, p.showDirective, p.kind, p.folded, false, p.date, p.headWord);
            }).join('');
          });
        }).join('\n');
        let out = tlRestoreMenuTokensInIncludeExpand(expanded, prot.payloads);
        if (protBody.payloads.length) out = tlRestoreSourceDirectivesInBody(out, protBody.payloads);
        return out;
      };
      return expand(src, 0, new Set());
    }
    // 🆕 {gpG8}：结果框临时参数控件（只改 DOM/缓存，不写 .md）。
    // 🆕 结果框参数抽屉：每个 .gp-include-box 自带把手/面板；开合与位置只存本会话（sessionStorage，不写文件）。
    const TL_DRAWER_KEY = 'gpParamDrawerState';
    const tlDrawerMem = new Map(); // sessionStorage 不可用时的内存兜底
    function tlDrawerStateRead() {
      try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          const raw = window.sessionStorage.getItem(TL_DRAWER_KEY);
          return raw ? (JSON.parse(raw) || {}) : {};
        }
      } catch (_) { /* fail-safe：状态读不到就当没有 */ }
      const out = {};
      tlDrawerMem.forEach((v, k) => { out[k] = v; });
      return out;
    }
    function tlDrawerStateWrite(state) {
      tlDrawerMem.clear();
      Object.keys(state || {}).forEach((k) => tlDrawerMem.set(k, state[k]));
      try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          window.sessionStorage.setItem(TL_DRAWER_KEY, JSON.stringify(state || {}));
        }
      } catch (_) { /* 不影响主功能 */ }
    }
    function tlDrawerOrd(box) {
      if (!box || typeof document === 'undefined' || !document.querySelectorAll) return -1;
      return Array.prototype.indexOf.call(document.querySelectorAll('.gp-include-box') || [], box);
    }
    function tlDrawerStateSave(box, patch) {
      const ord = tlDrawerOrd(box);
      if (ord < 0 || !patch) return;
      const all = tlDrawerStateRead();
      const key = String(ord);
      all[key] = Object.assign({}, all[key] || {}, patch);
      tlDrawerStateWrite(all);
    }
    function tlGpDrawerHtml(inner, directive) {
      if (/\bgpMacroFrom\s*=/i.test(String(directive || ''))) {
        // 🆕 2026-12-19：徽标带上「宏调用自身的 caption」（展开时记在 gpMacroNote 来源标记里），
        //   格式：宏调用：<caption>。⛔ 这不是内层指令的 caption——那个仍由 GpCaption.apply 照常显示。
        //   ⚠️ gpMacroNote 写入标记时已经过 tlEscapeHtml（见 tlExpandMacros），此处不可再转义，
        //      否则 &lt; 会变成 &amp;lt;，徽标上显示出实体字面量而不是文字。
        const macroCap = tlMacroReadAttr(directive, 'gpMacroNote');
        // ★ 2026-12-20：徽标带上宏名称——从 gpMacroFrom="macro name=<别名>" 剥出，
        //   alias 写入标记时是原文（未转义），这里输出 HTML 前必须 tlEscapeHtml。
        const fromRaw = tlMacroReadAttr(directive, 'gpMacroFrom');
        const fromMatch = String(fromRaw || '').match(/^macro\s+name\s*=\s*([\s\S]*)$/i);
        const macroName = fromMatch ? String(fromMatch[1] || '').trim() : '';
        const nameText = macroName ? tlEscapeHtml(macroName) : '';
        // 🆕 2026-12-19：徽标可点击跳到宏定义所在便利贴的定义行（复用既有 gp-locate-go 定位/返回链）。
        //    定位信息由展开时写入的 gpLocTitle/Date/Line/Uid 标记提供（含 include 档定义）。
        //    ⚠️ 与 gpMacroNote 同口径：tlExpandMacros 写入时已 tlEscapeHtml，这里读回后不可再转义，
        //       否则标题/uid 中的 & < > 会变成 &amp;lt; 这类双重实体。
        const locTitle = tlMacroReadAttr(directive, 'gpLocTitle');
        const locDate = tlMacroReadAttr(directive, 'gpLocDate');
        const locLine = tlMacroReadAttr(directive, 'gpLocLine');
        const locUid = tlMacroReadAttr(directive, 'gpLocUid');
        const canJump = !!(locTitle && /^\d{4}-\d{2}-\d{2}$/.test(locDate) && Number.isInteger(+locLine) && +locLine > 0);
        //   ⚠️ 用专属 gp-macro-jump 而非 gp-locate-go：避免被「按行号数 .gp-locate-go box 序」的扫描
        //      多算一个导致映射错位；委托侧已显式扩展 selector 认这个类。
        const jumpAttrs = canJump
          ? ' class="gp-macro-result-badge gp-macro-jump" data-gp-locate-title="' + locTitle + '"' +
            ' data-gp-locate-date="' + locDate + '" data-gp-locate-line="' + (+locLine) + '"' +
            ' data-gp-locate-uid="' + locUid + '" role="button" tabindex="0"' +
            ' title="点击跳转到宏定义「' + locTitle + '」第 ' + (+locLine) + ' 行（可返回原位）"'
          : ' class="gp-macro-result-badge" title="此结果由宏调用生成；请修改宏调用或宏定义来调整"';
        let badgeText = '宏调用';
        if (nameText) badgeText += '：' + nameText;
        if (macroCap) badgeText += nameText ? '(' + macroCap + ')' : '：' + macroCap;
        return '<span' + jumpAttrs + '>' + badgeText + '</span>';
      }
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
    function tlGpDrawerQuote(v) {
      const s = String(v == null ? '' : v);
      if (s.indexOf('"') >= 0 && s.indexOf("'") < 0) return "'" + s + "'";
      if (s.indexOf('"') >= 0 && s.indexOf("'") >= 0) return '\u201C' + s + '\u201D';
      return '"' + s + '"';
    }
    function tlGpDrawerCtrl(box, key) {
      return box && box.querySelector ? box.querySelector('[data-gp-temp-param="' + key + '"]') : null;
    }
    // ★ 2026-12-11：{menu} 结果里会嵌内层指令的抽屉控件；只读外层抽屉，
    //   ⛔不可拿内层指令的同名 showDirective/folded 当外层参数。
    function tlGpDrawerOwnCtrl(box, key) {
      if (!box || !box.querySelector) return null;
      const drawer = box.querySelector('.gp-param-drawer');
      const scope = drawer || box;
      return scope.querySelector ? scope.querySelector('[data-gp-temp-param="' + key + '"]') : null;
    }
    // ★ 2026-12-11：所有花刮号指令通用的「折叠成一个图标」参数。
    //   只读最外层参数（花括号深度 0），因此 {menu} 内层指令的同名参数不会串到外层。
    function tlGpEmojiRead(directive) {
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
    // emojiOpen=true 是「存盘的预设展开状态」；省略＝折叠。临时点击不改原文。
    function tlGpEmojiOpenRead(directive) {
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
        return /^true$/i.test(String(v == null ? '' : v).trim());
      }
      return false;
    }
    function tlGpEmojiStrip(directive) {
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
    function tlGpEmojiAppend(directive, icon, open) {
      const clean = tlGpEmojiStrip(directive);
      const raw = String(icon == null ? '' : icon).trim();
      if (!raw) return clean;
      const short = (typeof GpEmojiShort !== 'undefined' && GpEmojiShort.shortOf)
        ? GpEmojiShort.shortOf(raw) : raw.replace(/^:+|:+$/g, '');
      if (!short) return clean;
      return clean.replace(/\}\s*$/, ' emoji=' + short + (open ? ' emojiOpen=true' : '') + ' }');
    }
    // 🆕 2026-12-11：emoji 展开态是本次执行中的临时状态——翻页重绘要回填，重启才清。
    //   key＝事件 uid ＋ 指令原文 ＋ 同指令序号（与 enum 选择记忆同语义，只存内存）。
    const tlEmojiFoldMemory = new Map();
    function tlEmojiFoldKey(box) {
      if (!box || !box.querySelector) return '';
      const dirEl = box.querySelector('.gp-include-directive');
      const dir = tlGpDirectiveNorm(dirEl ? dirEl.textContent : '');
      if (!dir) return '';
      const card = box.closest ? (box.closest('[data-uid]') || box.closest('.ev-item')) : null;
      const uid = (card && card.getAttribute && card.getAttribute('data-uid')) || '';
      const root = card || (box.ownerDocument || document);
      const boxes = root.querySelectorAll ? root.querySelectorAll('.gp-include-box') : [];
      let ordinal = 0;
      for (let i = 0; i < boxes.length; i++) {
        if (boxes[i] === box) break;
        const d = boxes[i].querySelector ? boxes[i].querySelector('.gp-include-directive') : null;
        if (d && tlGpDirectiveNorm(d.textContent) === dir) ordinal++;
      }
      return uid + '\u0000' + dir + '\u0000' + ordinal;
    }
    function tlEmojiFoldRemember(box, expanded) {
      const key = tlEmojiFoldKey(box);
      if (!key) return;
      tlEmojiFoldMemory.set(key, expanded ? 1 : 0);
    }
    function tlGpEmojiApplyFold(root) {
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
        const ctrl = tlGpDrawerOwnCtrl(box, 'emoji');
        // ★ 用户在抽屉里改过 emoji 栏时以临时值为准（含清空）；否则仍以原文为准，
        //   否则翻页重渲染后原文里的 emoji 会读不到。
        const touched = !!(ctrl && ctrl.getAttribute && ctrl.getAttribute('data-gp-emoji-touched') === '1');
        const openCtrl = tlGpDrawerOwnCtrl(box, 'emojiOpen');
        const openTouched = !!(openCtrl && openCtrl.getAttribute && openCtrl.getAttribute('data-gp-emoji-open-touched') === '1');
        const savedOpen = tlGpEmojiOpenRead(text);
        if (openCtrl && !openTouched && !!openCtrl.checked !== savedOpen) openCtrl.checked = savedOpen;
        let short = tlGpEmojiRead(text);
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
        // 存盘预设来自 emojiOpen=true；本次执行的点击临时覆盖它，重启后回到存盘值。
        const foldKey = tlEmojiFoldKey(box);
        let expanded = openTouched ? !!openCtrl.checked : savedOpen;
        if (!openTouched && foldKey && tlEmojiFoldMemory.has(foldKey)) expanded = tlEmojiFoldMemory.get(foldKey) === 1;
        if (short && expanded) box.classList.add('is-emoji-expanded');
        else if (short) box.classList.remove('is-emoji-expanded');
        if (ctrl && !touched && String(ctrl.value == null ? '' : ctrl.value) !== short) ctrl.value = short;
      });
      if (typeof GpCaption !== 'undefined' && GpCaption.apply) GpCaption.apply(scope);
    }
    // 🆕 2027-01-02：{gp} 围栏小事件群「折叠到左上角小圆点」（与 calFenceFold* 同口径镜像）——
    //   folded= 参数（attrs 段/term 段皆可）给默认值（三态）；运行中点圆点切换只存内存 tlFenceFoldMemory
    //   （与 tlEmojiFold/指令折叠同口径），⛔不写回 .md、重绘由 tlFenceFoldApply 还原、重启清空。
    //   折叠后保留 badges 行（含圆点本体），内容全部隐藏（CSS .is-gp-fence-folded）。
    const tlFenceFoldMemory = new Map();
    function tlFenceFoldKey(unit) {
      if (!unit || !unit.closest) return '';
      const card = unit.closest('[data-uid]') || unit.closest('.ev-item') || null;
      const uid = (card && card.getAttribute && card.getAttribute('data-uid')) || '';
      const root = card || (unit.ownerDocument || document);
      const units = root.querySelectorAll ? root.querySelectorAll('.md-unit.is-gp') : [];
      let ordinal = -1;
      for (let i = 0; i < units.length; i++) { if (units[i] === unit) { ordinal = i; break; } }
      return ordinal < 0 ? '' : (uid + '\u0000gp\u0000' + ordinal);
    }
    function tlFenceFoldRemember(unit, folded) {
      const key = tlFenceFoldKey(unit);
      if (!key) return;
      tlFenceFoldMemory.set(key, folded ? 1 : 0);
    }
    function tlFenceFoldApply(root) {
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
        const key = tlFenceFoldKey(unit);
        const want = (key && tlFenceFoldMemory.has(key))
          ? tlFenceFoldMemory.get(key) === 1
          : unit.getAttribute('data-gp-fold-default') === '1';
        unit.classList.toggle('is-gp-fence-folded', !!want);
      });
    }
    // 定位/闪烁命中折叠中的围栏 → 先展开再闪（否则定位到隐形内容）；写入内存让重绘后仍保持展开
    function tlFenceFoldExpandForLocate(el) {
      const unit = el && el.closest ? el.closest('.md-unit.is-gp') : null;
      if (!unit || !unit.classList.contains('is-gp-fence-folded')) return;
      unit.classList.remove('is-gp-fence-folded');
      tlFenceFoldRemember(unit, false);
    }
    function tlGpDrawerBool(box, key) {
      const c = tlGpDrawerCtrl(box, key);
      return !!(c && c.checked);
    }
    function tlGpDrawerBuildDirective(box) {
      const text = String(tlGpDrawerBuildDirectiveBase(box) || '');
      const ctrl = tlGpDrawerOwnCtrl(box, 'emoji');
      const icon = ctrl ? String(ctrl.value == null ? '' : ctrl.value).trim()
        : String((box && box.getAttribute && box.getAttribute('data-gp-emoji')) || '');
      const openCtrl = tlGpDrawerOwnCtrl(box, 'emojiOpen');
      const withEmoji = tlGpEmojiAppend(text, icon, !!(openCtrl && openCtrl.checked));
      const capCtrl = tlGpDrawerOwnCtrl(box, 'caption');
      return (typeof GpCaption !== 'undefined' && GpCaption.append)
        ? GpCaption.append(withEmoji, capCtrl ? capCtrl.value : '') : withEmoji;
    }
    function tlGpDrawerBuildDirectiveBase(box) {
      if (!box || !box.classList) return '';
      const q = tlGpDrawerQuote;
      const b = (k) => tlGpDrawerBool(box, k);
      const patternCtrl = tlGpDrawerCtrl(box, 'pattern');
      const pattern = patternCtrl ? String(patternCtrl.value == null ? '' : patternCtrl.value) : '';
      // ★ 必须放在 gp-name-list-box 之前：whereuse/breakdown 框也带该类（复用 list 的临时过滤），
      //   否则这里会误判成 {list NAME}。临时 pattern 没有对应指令参数，不伪造进「当前执行」。
      if (box.classList.contains('gp-breakdown-box')) {
        const ctrl = tlGpDrawerCtrl(box, 'term');
        const val = tlWhereuseCleanTerm(ctrl ? String(ctrl.value == null ? '' : ctrl.value).trim()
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
        // ★ 旧 HTML 的 TEXT 框控件键可能是 term；⛔只读 text 会拿不到当前值。
        const ctrl = tlGpDrawerCtrl(box, paramKey) || (kind === 'TEXT' ? tlGpDrawerCtrl(box, 'term') : null);
        let val = ctrl ? String(ctrl.value == null ? '' : ctrl.value).trim()
          : String(box.getAttribute('data-gp-whereuse') || '');
        if (kind === 'NAME') val = tlWhereuseNameCleanName(val);   // 避免渲染后 <em> 污染「当前执行」
        if (kind === 'TEXT') val = tlWhereuseTextCleanText(val);   // 🆕 避免 *X* 被 <em> 污染
        return ['{whereuse ' + attrKey + '=' + q(val),
          'showCount=' + (b('showCount') ? 'true' : 'false'),
          'showDirective=' + (b('showDirective') ? 'true' : 'false'),
          'folded=' + (b('folded') ? 'true' : 'false')].join(' ') + '}';
      }
      if (box.classList.contains('gp-enum-box')) {
        // ★ enum 框同时带 gp-pmenu-box（共用结果框/委托），必须排在 pmenu 之前。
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
      //   仍是 list 身份（data-gp-list-as-menu=1），⛔不可走 menu/pmenu 组字，否则「当前指令」与保存设定都变成 menu。
      if (box.classList.contains('gp-menu-box') && box.getAttribute('data-gp-list-as-menu') !== '1') {
        // ★ menu 框复用 gp-pmenu-box（共用选择持久化/委托），⛔必须排在 pmenu 之前，
        //   否则「当前执行」与抽屉写回都会被 pmenu 分支截胡成假的 {pmenu NAME ...}。
        // ★ 2026-12-11：showDirective/folded 是 menu 自己的临时参数，任何状态下都要反映到「当前指令」。
        //   内层指令也带同名参数，⛔不可从整颗 box 随便 querySelector，也不改 .gp-include-directive 原文。
        const dirEl = box.querySelector('.gp-include-directive');
        const raw = dirEl ? String(dirEl.textContent || '') : String(box.getAttribute('data-gp-menu-key') || '');
        let specs = [];
        try { specs = JSON.parse(String(box.getAttribute('data-gp-menu-items') || '[]')); } catch (_) { specs = []; }
        if (!Array.isArray(specs)) specs = [];
        if (box.getAttribute('data-gp-menu-dirty') !== '1' && !specs.length) {
          const parsed = tlParseMenuToken(raw);
          specs = (parsed && Array.isArray(parsed.items) ? parsed.items : []).map((it) => ({
            label: String((it && it.label) || ''),
            quote: String((it && it.quote) || ('"' + String((it && it.label) || '') + '"')),
            directive: String((it && it.directive) || '')
          }));
        }
        const parts = specs.map((it) =>
          String((it && it.quote) || ('"' + String((it && it.label) || '') + '"')) +
          '=' + String((it && it.directive) || ''));
        const sdCtrl = tlGpDrawerOwnCtrl(box, 'showDirective');
        const fdCtrl = tlGpDrawerOwnCtrl(box, 'folded');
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
        const kind = isSched ? tlGpScheduleHeadWord(box)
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
      const nameCtrl = tlGpDrawerCtrl(box, 'includeName');
      const rawPick = nameCtrl ? String(nameCtrl.value == null ? '' : nameCtrl.value) : String(box.getAttribute('data-gp-include') || '');
      const pickParts = rawPick.split('\u241F');
      const name = pickParts[0] || '';
      const dateCtrl = kind === 'schedule' ? tlGpDrawerCtrl(box, 'scheduleDate') : null;
      const date = dateCtrl ? String(dateCtrl.value == null ? '' : dateCtrl.value).trim()
        : (pickParts[1] || String(box.getAttribute('data-gp-schedule-date') || ''));
      // ★ 2026-12-31：onlyUndone=true 与 sort=asc|desc 只在非默认时写出（默认分别为 false／orig）。
      // 🆕 2027-01-02：原文显式写了默认值（onlyUndone=false / sort=orig）时保留显式——
      //   否则未动任何控件的原生框「当前执行」会凭空少 onlyUndone=false（与宏调用框原文不一致，误报差异）。
      const srcDirEl = box.querySelector ? box.querySelector('.gp-include-directive') : null;
      const srcDirText = srcDirEl ? String(srcDirEl.textContent || '') : '';
      const srcHasParam = (k) => new RegExp('(?:^|[\\s{])' + k + '\\s*=', 'i').test(srcDirText);
      const sortCtrl = tlGpDrawerCtrl(box, 'sort');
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
    // 🆕 2026-11-30：从「原文指令」(.gp-include-directive) 重置全部临时控件，
    //   让文本里改过的指令立即成为当前执行条件（⛔不写 .md，只重置临时参数并即时生效）。
    //   ★ 写回控件后派发 change，复用现有委托链：syncDirective 组字 / ApplyGpParams 过滤 /
    //     便利贴 noteGpParamWrite 写回缓存（否则翻页后旧缓存又覆盖原文值）。
    function tlGpDrawerInitFromSource(box) {
      if (!box || !box.querySelector) return false;
      const dirEl = box.querySelector('.gp-include-directive');
      const directive = String((dirEl && dirEl.textContent) || '').trim();
      if (!directive) return false;
      const doc = box.ownerDocument || (typeof document !== 'undefined' ? document : null);
      const setCtrl = (key, val, isBool) => {
        const c = tlGpDrawerCtrl(box, key);
        if (!c) return;
        if (isBool) c.checked = !!val;
        else c.value = String(val == null ? '' : val);
      };
      const emojiCtrl = tlGpDrawerOwnCtrl(box, 'emoji');
      if (emojiCtrl) {
        emojiCtrl.value = tlGpEmojiRead(directive);
        emojiCtrl.removeAttribute('data-gp-emoji-touched');
      }
      const emojiOpenCtrl = tlGpDrawerOwnCtrl(box, 'emojiOpen');
      if (emojiOpenCtrl) {
        emojiOpenCtrl.checked = tlGpEmojiOpenRead(directive);
        emojiOpenCtrl.removeAttribute('data-gp-emoji-open-touched');
      }
      const captionCtrl = tlGpDrawerOwnCtrl(box, 'caption');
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
      let whereQ = null;   // whereuse 查询词（清洗后）
      let enumParsed = null;
      if (isEnum) {
        enumParsed = tlParseEnumToken(directive);
        setCtrl('layout', enumParsed.layout, false);
        setCtrl('action', enumParsed.action, false);
        setCtrl('showDirective', enumParsed.showDirective !== false, true);
        setCtrl('folded', enumParsed.folded, true);
      } else if (isMenu) {
        // ★ 2026-12-11：menu 同时带 gp-pmenu-box，必须先用 menu parser 读外层尾参数，
        //   ⛔否则 isPmenu 分支会用 list parser 抓到内层指令的 showDirective=true。
        const parsed = tlParseMenuToken(directive);
        const specs = (parsed && Array.isArray(parsed.items) ? parsed.items : []).map((it) => ({
          label: String((it && it.label) || ''),
          quote: String((it && it.quote) || ('"' + String((it && it.label) || '') + '"')),
          directive: String((it && it.directive) || '')
        }));
        const ownBool = (key, val) => {
          const c = tlGpDrawerOwnCtrl(box, key);
          if (c) c.checked = !!val;
        };
        ownBool('showDirective', parsed.showDirective !== false);
        ownBool('folded', parsed.folded);
        box.setAttribute('data-gp-menu-items', JSON.stringify(specs));
        box.removeAttribute('data-gp-menu-dirty');
        if (typeof tlGpMenuRerender === 'function') {
          tlGpMenuRerender(box, specs, { dirty: false });
          box.removeAttribute('data-gp-menu-dirty');
        }
      } else if (isBreakdown) {
        const p = tlParseBreakdownToken(directive);
        setCtrl('term', p.term, false);
        setCtrl('showCount', p.showCount, true);
        setCtrl('showDirective', p.showDirective !== false, true);
        setCtrl('folded', p.folded, true);
        whereQ = p.term;
      } else if (isWhere) {
        const kind = String(box.getAttribute('data-gp-whereuse-kind') || 'TERM').toUpperCase();
        const p = kind === 'NAME' ? tlParseWhereuseNameToken(directive)
          : kind === 'TEXT' ? tlParseWhereuseTextToken(directive)
          : tlParseWhereuseToken(directive);
        whereQ = kind === 'NAME' ? p.name : kind === 'TEXT' ? p.text : p.term;
        // ★ 按实际存在的控件键写回原文值；两个键同在时都同步，避免末尾 change 用旧值覆盖初始化。
        const qKey = kind === 'NAME' ? 'name' : (tlGpDrawerCtrl(box, 'text') ? 'text' : 'term');
        setCtrl(qKey, whereQ, false);
        if (qKey === 'text') setCtrl('term', whereQ, false);
        else if (kind === 'TEXT') setCtrl('text', whereQ, false);
        setCtrl('showCount', p.showCount, true);
        setCtrl('showDirective', p.showDirective !== false, true);
        setCtrl('folded', p.folded, true);
      } else if (isPmenu) {
        const kind = String(box.getAttribute('data-gp-pmenu-kind') || 'NAME').toUpperCase();
        const p = tlParseListToken(directive, kind);
        setCtrl('pattern', p.pattern, false);
        if (kind === 'TERM') setCtrl('all', p.all, true);
        setCtrl('showDirective', p.showDirective !== false, true);
        setCtrl('folded', p.folded, true);
      } else if (isList) {
        const isSched = box.getAttribute('data-gp-schedule-list') === '1';
        const kind = isSched ? tlGpScheduleHeadWord(box, directive)
          : box.getAttribute('data-gp-term-list') === '1' ? 'TERM' : 'NAME';
        const p = tlParseListToken(directive, kind);
        setCtrl('pattern', p.pattern, false);
        if (kind === 'TERM') { setCtrl('onlyFenced', p.onlyFenced, true); setCtrl('toMenu', p.toMenu, true); }
        if (isSched) setCtrl('onlySticky', p.onlySticky, true);
        setCtrl('showCount', p.showCount, true);
        if (kind === 'NAME' || isSched) setCtrl('toMenu', p.toMenu, true);
        setCtrl('showDirective', p.showDirective !== false, true);
        setCtrl('folded', p.folded, true);
        // 原文没有 toMenu=true 时把临时 menu 展示还原成普通清单（不写原文）
        if (listAsMenu && !p.toMenu) tlGpDrawerListAsMenuRestore(box);
      } else {
        // include：name/TERM/picture + showLabel/showDirective(省略=false)/folded
        const p = tlParseIncludeToken(directive);
        const nameCtrl = tlGpDrawerCtrl(box, 'includeName');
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
      // 立即生效：whereuse 用重渲染（重搜＋payload 更新，内部含 GpDrawerSync）；
      //   其余走 ApplyGpParams（include 改名 / list / pmenu 过滤）＋ 组字同步。
      if (isEnum) tlGpEnumRerender(box, enumParsed || tlParseEnumToken(directive));
      else if (isBreakdown) tlGpBreakdownRerender(box, whereQ || '');
      else if (isWhere) tlGpWhereuseRerender(box, whereQ || '');
      else { tlApplyGpParams(box, tlCollectGpTempParams(box)); tlGpDrawerSync(box); }
      // 派发 change 复用委托链：写回缓存＋抽屉/执行文字同步。
      const EventCtor = doc && doc.defaultView && doc.defaultView.Event;
      const ctrls = box.querySelectorAll('[data-gp-temp-param]') || [];
      Array.prototype.forEach.call(ctrls, (c) => {
        if (!EventCtor) return;
        try { c.dispatchEvent(new EventCtor('change', { bubbles: true })); } catch (_) {}
      });
      return true;
    }
    // ===== 2026-11-30：把属性抽屉的当前设定写回「文本中的指令」并落盘 =====
    // ★ 只替换原文里对应的那一个花刮号 token：按「同文字指令在 DOM 中的次序」定位原文中同次序的那一笔，
    //   绝不按参数值全局 querySelector，也不整篇覆写（同一份备注常有同名指令多次出现）。
    function tlGpDirectiveNorm(s) {
      return String(s == null ? '' : s).replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
    }
    function tlGpDirectiveOrdinalOfBox(box) {
      if (!box || !box.querySelector) return -1;
      const dirEl = box.querySelector('.gp-include-directive');
      if (!dirEl) return -1;
      const want = tlGpDirectiveNorm(dirEl.textContent);
      const boxes = document.querySelectorAll('.gp-include-box') || [];
      let before = 0;
      for (let i = 0; i < boxes.length; i++) {
        if (boxes[i] === box) return before;
        const d = boxes[i].querySelector ? boxes[i].querySelector('.gp-include-directive') : null;
        if (d && tlGpDirectiveNorm(d.textContent) === want) before++;
      }
      return -1;
    }
    function tlGpDirectiveReplaceInNotes(notes, oldDir, newDir, ordinal) {
      if (ordinal < 0 || !oldDir || !newDir) return null;
      const want = tlGpDirectiveNorm(oldDir);
      const src = String(notes == null ? '' : notes);
      // ★ {menu} 内层还有完整花刮号指令，⛔不可过 [^\}]* 正则；改用配对扫描整颗 token。
      if (/^\{\s*menu\b/i.test(String(oldDir).trim())) {
        // ★ {menu} 可嵌套在另一颗 {menu} 内：必须递归扫描所有 menu token（含内层），按绝对偏移替换。
        const tokens = tlScanMenuTokensNested(src);
        let seen = -1;
        for (let k = 0; k < tokens.length; k++) {
          if (tlGpDirectiveNorm(tokens[k].token) !== want) continue;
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
        if (tlGpDirectiveNorm(m) !== want) return m;
        seen++;
        if (seen !== ordinal) return m;
        replaced = true;
        return newDir;
      });
      return replaced ? out : null;
    }
    async function tlGpDrawerSaveDirective(box) {
      if (!box || !box.querySelector) return false;
      const dirEl = box.querySelector('.gp-include-directive');
      const oldDir = String((dirEl && dirEl.textContent) || '').trim();
      const newDir = String(tlGpDrawerBuildDirective(box) || '').trim();
      if (!oldDir || !newDir) return false;
      if (!window.confirm('把当前设定写回文本中的指令并存档？\n\n原文：' + oldDir +
          '\n写成：' + newDir + '\n\n只会替换对应的那一笔指令；确定要写入档案吗？')) return false;
      const ordinal = tlGpDirectiveOrdinalOfBox(box);
      if (ordinal < 0) { if (showToast) showToast('找不到对应的原文指令，已取消写入', 'danger'); return false; }
      const notesEl = box.closest('.ev-notes, .notes, .ev-tip-notes');
      const card = notesEl && notesEl.closest ? notesEl.closest('.ev-item, .ev-chip, .ev-block, .tl-repeat-ov-item') : null;
      const uid = (card && card.getAttribute && card.getAttribute('data-uid')) || '';
      if (!uid) { if (showToast) showToast('找不到指令所属行程，已取消写入', 'danger'); return false; }
      const ta = document.getElementById('taskText');
      tlCalEvents = tlAllEvents(ta ? ta.value : '');
      const ev = tlCalEvents.find((x) => x && x.uid === uid);
      if (!ev) { if (showToast) showToast('找不到该条行程（内容可能已被修改）', 'danger'); return false; }
      const newNotes = tlGpDirectiveReplaceInNotes(ev.notes, oldDir, newDir, ordinal);
      if (newNotes == null) { if (showToast) showToast('原文指令已变动，请重新打开属性调整后再保存', 'danger'); return false; }
      let ok = false;
      try {
        if (ev.ro) {
          const r = await tlSaveIncludedEventNotes(uid, newNotes, ev.src);
          ok = !!(r && r.ok);
          if (!ok && showToast) showToast((r && r.error) || '写入来源档失败', 'danger');
        } else {
          ev.notes = newNotes;
          tlApplyEventsToBuffer();
          ok = !!(await saveTask(false, true, true));
          if (!ok && showToast) showToast('指令已写入缓冲，但存档未确认成功', 'danger');
        }
      } catch (err) {
        if (showToast) showToast('写入失败：' + ((err && err.message) || err), 'danger');
        return false;
      }
      if (ok) {
        // ★ 写回成功后同步抽屉两栏：否则「文本中的指令」仍是旧值，用户会以为保存没作用。
        if (dirEl) dirEl.textContent = newDir;
        tlGpDrawerSync(box);
        if (showToast) showToast('设定已写回文本并存档');
      }
      return ok;
    }
    // 把 include 索引对应的已渲染正文随 HTML 下发：便利贴窗没有主窗的内存 index，
    // 只能靠这段 JSON 在改名后重渲染正文。用 \u003c 转义避免 </script> 破坏注入。
    function tlGpDrawerBodiesPayload(index) {
      const bodies = {};
      if (index && typeof index.forEach === 'function') {
        index.forEach((v, k) => {
          if (Array.isArray(v)) bodies[k] = v.map((raw) => tlGpIncludeTextBodyPlainHtml(raw)).join('');
        });
      }
      const json = JSON.stringify(bodies).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      return '<span hidden data-gp-include-bodies="' + json + '"></span>';
    }
    function tlGpDrawerBodiesRead() {
      if (typeof window !== 'undefined' && window.tlGpDrawerBodies) return window.tlGpDrawerBodies;
      if (typeof document === 'undefined' || !document.querySelector) return null;
      const el = document.querySelector('[data-gp-include-bodies]');
      if (!el || !el.getAttribute) return null;
      try {
        const obj = JSON.parse(el.getAttribute('data-gp-include-bodies') || '');
        if (typeof window !== 'undefined') window.tlGpDrawerBodies = obj;
        return obj;
      } catch (_) { return null; }
    }
    // 属性抽屉选了新名称：从 include 索引取该围栏正文，原地重渲染结果框（不写 .md）。
    function tlGpDrawerApplyName(box, name) {
      if (!box || !box.querySelector || !name) return;
      const kind = String(box.getAttribute('data-gp-include-kind') || 'name').toLowerCase();
      if (kind === 'schedule') {
        const dateCtrl = tlGpDrawerCtrl(box, 'scheduleDate');
        const date = dateCtrl ? String(dateCtrl.value == null ? '' : dateCtrl.value).trim()
          : String(box.getAttribute('data-gp-schedule-date') || '');
        const ev = tlFindScheduleEventForInclude(name, date);
        const body = box.querySelector('.gp-include-body');
        if (body) {
          const S = window.GpDirectiveSchema || {};
          body.innerHTML = ev
            ? (ev.isView && ev.html && S.stashViewHtml
              ? tlGpIncludeTextBodyHtml(S.stashViewHtml(ev.html))
              : tlGpIncludeTextBodyHtml(String(ev.notes || '') || ('日程「' + name + '」· ' + (date || ev.date || (ev.isView ? 'VIEW' : '')) + '（没有备注内容）')))
            : tlGpIncludeMissingHtml(name, 'schedule', date);
        }
        const label = box.querySelector('.gp-include-label-text');
        if (label) label.textContent = String(name);
        box.setAttribute('data-gp-include', String(name));
        box.setAttribute('data-gp-schedule-date', date);
        return;
      }
      const key = (kind === 'term' ? 'term:' : '') + String(name).toLowerCase();
      const bodies = tlGpDrawerBodiesRead();
      const index = (typeof window !== 'undefined' && window.tlGpDrawerIndex) || null;
      const contents = index && typeof index.get === 'function' ? index.get(key) : null;
      const body = box.querySelector('.gp-include-body');
      if (body && bodies && typeof bodies[key] === 'string') {
        body.innerHTML = bodies[key];
      } else if (body && contents && contents.length) {
        body.innerHTML = contents.map((raw) => tlGpIncludeTextBodyPlainHtml(raw)).join('');
      }
      const label = box.querySelector('.gp-include-label-text');
      if (label) label.textContent = String(name);
      if (box.setAttribute) box.setAttribute('data-gp-include', String(name));
    }
    // 🆕 2027-01-02：显示层剥离宏来源标记（gpMacroFrom/gpMacroNote/gpLoc*）——这些是宏展开写进 token 的机器参数，
    //   仅供右上「宏调用」徽标与跳转使用；显示在指令区会让宏调用与原生指令长得不一样（2027-01-02 用户回报）。
    //   ⛔ 只影响显示副本：解析/执行仍用完整 token（parseIncludeToken 属性感知不受影响），徽标 data 属性照常。
    function tlGpMacroDisplayDirective(d) {
      return String(d == null ? '' : d)
        .replace(/\s+gp(?:MacroFrom|MacroNote|LocTitle|LocDate|LocLine|LocUid)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s}]+)/gi, '')
        .replace(/[\t ]+\}$/, '}');
    }

    function tlGpExecDirectiveHtml(showDirective, execText) {
      // 🆕 2027-01-02：execText＝渲染源头直接填充「当前执行」（宏调用框传剥离宏标记后的指令）。
      //   旧版空 code 依赖 hydrate 补填，懒渲染/预渲染回填的 HTML 会错过 → 显示空白（用户回报）。
      return '<div class="gp-exec-directive"><span class="gp-exec-directive-label">当前执行：</span><code class="gp-exec-directive-code">' + (execText ? tlEscapeHtml(execText) : '') + '</code></div>';
    }
    // ── 🆕 2027-01-01：属性抽屉的指令缩进显示（纯显示层）──────────────────────────────
    //  · 按嵌套把单行花刮号指令排成多行：含嵌套的指令才展开（`{menu` 换行后每个 `"标签"={子指令}` 一行，
    //    缩进 2 空格）；无嵌套的子指令（{include ...}/{list ...}）与它的标签留在同一行；尾随参数单独一行。
    //  · 引号内的 { } 不参与配对；括号不配 / 非 { 开头 → 原样返回。⛔只影响显示，绝不写回原文/解析。
    function tlGpPrettyDirective(text) {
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
    function tlGpDrawerSync(box) {
      if (!box || !box.querySelector) return;
      const text = tlGpDrawerBuildDirective(box);
      const out = box.querySelector('.gp-drawer-directive');
      if (out) {
        // 🆕 2027-01-01：两栏按嵌套缩进显示；data-raw 留单行原文（tooltip 仍取原文）
        out.setAttribute('data-raw', text);
        out.textContent = tlGpPrettyDirective(text);
      }
      // ★ 抽屉内同时显示「文本中的指令」（来自 .gp-include-directive 原文，不是当前执行值）。
      const src = box.querySelector('.gp-drawer-source-directive');
      if (src) {
        const dirEl = box.querySelector('.gp-include-directive');
        const rawSrc = dirEl ? String(dirEl.textContent || '').trim() : '';
        src.setAttribute('data-raw', rawSrc);
        src.textContent = tlGpPrettyDirective(rawSrc);
      }
      const exec = box.querySelector('.gp-exec-directive-code');
      if (exec) {
        exec.textContent = text;
        if (typeof window !== 'undefined' && typeof window.gpPrettySyncExecCode === 'function') window.gpPrettySyncExecCode(exec);
      }
      if (typeof GpCaption !== 'undefined' && GpCaption.tooltip) GpCaption.tooltip(box);
    }
    // 🆕 2026-12-25：{list NAME ... toMenu=true} 在抽屉勾选「转成 menu」后按「✓ 确认」就地预览成 menu 选单。
    //   ★ 保留原 .gp-include-directive（「文本中的指令」仍是 {list ...}）与原抽屉（含 toMenu 勾选）；
    //     只把结果区换成 menu chips 并叠加 menu 委托所需 class/data，⛔不写回原文。
    const tlListAsMenuBackup = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;
    function tlGpDrawerListAsMenuRestore(box) {
      if (!box || box.getAttribute('data-gp-list-as-menu') !== '1') return false;
      const bak = tlListAsMenuBackup ? tlListAsMenuBackup.get(box) : null;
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
    function tlGpDrawerListToMenu(box) {
      if (!box || !box.classList || !box.classList.contains('gp-name-list-box')) return false;
      if (box.classList.contains('gp-schedule-list-box') || box.getAttribute('data-gp-term-list') === '1') return false;
      const dir = String(tlGpDrawerBuildDirective(box) || '').trim();
      const menuDir = tlListNameToMenuTokens(dir);
      if (menuDir === dir) return false;
      const parsed = tlParseMenuToken(menuDir);
      const index = (typeof window !== 'undefined' && window.tlGpDrawerIndex) || null;
      const items = (parsed.items || []).map((it) => ({
        kind: 'MENU', name: it.label, quote: it.quote, directive: it.directive, html: '', hasNav: false
      }));
      const menuHtml = tlGpMenuBoxHtml(parsed, items, menuDir, parsed.showDirective !== false, parsed.folded, 0, index);
      const doc = box.ownerDocument || (typeof document !== 'undefined' ? document : null);
      if (!doc || !doc.createElement) return false;
      const tmp = doc.createElement('div');
      tmp.innerHTML = menuHtml;
      const menuBox = tmp.firstElementChild;
      const menuBody = menuBox && menuBox.querySelector ? menuBox.querySelector('.gp-include-body') : null;
      const body = box.querySelector ? box.querySelector('.gp-include-body') : null;
      if (!menuBox || !menuBody || !body) return false;
      if (tlListAsMenuBackup && !tlListAsMenuBackup.has(box)) {
        const total = box.querySelector('.gp-name-list-total');
        tlListAsMenuBackup.set(box, { body: body.innerHTML,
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
    // ★ 2026-12-25：{list STICKY/SCHEDULE ... toMenu=true} 的日程菜单项（内容预览＋跳转按钮）。
    //   与 {list NAME} 同样保留 list 身份，只在结果区叠加 menu 选单；原文⛔不改。
    // ★ 2026-12-28：全懒渲染按需现算（主窗本地有全量索引，直接同步展开；便利贴经 IPC 调本函数）。
    function tlGpLazyCompute(descriptor) {
      const d = descriptor || {};
      const events = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
      // ★ 2026-12-30：懒计算是用户点选菜单选项才触发的一次性现算，允许补齐 VIEW 缓存——
      //   tlCachedViewRefs() 在启动/列表热路径只读 _tlViewRefsCache（⛔不跑 ~8.2s 规则现算），
      //   若此时缓存尚未建好（或指纹已变），{include SCHEDULE="VIEW标题"} 会误报「找不到日程事件」。
      //   tlStickyNoteRefs 自带三层指纹缓存，命中时只算指纹、零重算。
      if (typeof tlStickyNoteRefs === 'function' && typeof tlLiveCalEvents === 'function') {
        try { tlStickyNoteRefs(tlLiveCalEvents()); } catch (_) {}
      }
      const jumpOf = (row) => {
        const S = window.GpDirectiveSchema || {};
        const attrs = (typeof S.scheduleRowAttrs === 'function') ? S.scheduleRowAttrs(row, tlEscapeHtml)
          : (' data-gp-schedule-uid="' + tlEscapeHtml(row && row.uid || '') + '"');
        return '<div class="gp-menu-schedule-nav"><button type="button" class="gp-schedule-ref"' + attrs +
          ' title="' + (row && row.isView ? '开启对应 VIEW 便利贴并定位' : (row && row.sticky ? '开启对应便利贴并定位' : '询问是否临时设为便利贴并定位')) + '">' +
          '\u2316 跳转到该日程／便利贴</button></div>';
      };
      const renderBody = (body) => (typeof tlGpIncludeTextBodyHtml === 'function')
        ? tlGpIncludeTextBodyHtml(body) : tlGpIncludeTextBodyPlainHtml(body);
      const renderDirective = (dir) => {
        const idx = (typeof window !== 'undefined' && window.tlGpDrawerIndex) || null;
        _tlIncludeBodyDepth++;
        try { return String(tlRenderWithIncludes(dir, idx) || ''); }
        finally { _tlIncludeBodyDepth--; }
      };
      const byFence = (kind, name) => {
        const items = (typeof tlCollectGpPmenuItems === 'function')
          ? tlCollectGpPmenuItems('', String(kind || 'NAME').toUpperCase(), true) : [];
        const hit = (items || []).find((x) => x && String(x.name || '').toLowerCase() === String(name || '').toLowerCase());
        return String((hit && hit.body) || '');
      };
      if (d.type === 'dir') {
        const dir = String(d.directive || '');
        let html = renderDirective(dir);
        const tm = dir.match(/^\s*\{include\s+TERM\s*=\s*(?:"([^"]*)"|'([^']*)'|([^}\s]+))/i);
        if (tm) {
          const tn = tm[1] || tm[2] || tm[3] || '';
          html += '<div class="gp-menu-term-nav"><button type="button" class="tl-term-cap" data-gp-term-nav="' +
            tlEscapeHtml(tn) + '" title="定位到术语「' + tlEscapeHtml(tn) + '」围栏">📖 定位到「' +
            tlEscapeHtml(tn) + '」围栏</button></div>';
        }
        return html;
      }
      if (d.type === 'view') {
        const refs = tlCachedViewRefs();
        const ref = refs.find((x) => x && String(x.key || '') === String(d.viewKey || '')) || null;
        const row = ref ? { uid: ref.key, viewKey: ref.key, isView: true, title: ref.title, date: '', sticky: 1 } : null;
        // ★ 2026-12-30：直接透传 VIEW 引擎已渲染的 .vsr-display 页签 HTML（含顺序平铺／页签方式切换）。
        const S = window.GpDirectiveSchema || {};
        if (ref && ref.html && S.stripViewPayload) return S.viewDisplayHtml(S.stripViewPayload(ref.html));
        const body = ref ? String(ref.notes || '') : ('VIEW 便利贴「' + (d.title || d.viewKey || '') + '」已不存在。');
        return renderBody(body) + (row ? jumpOf(row) : '');
      }
      if (d.type === 'sched') {
        let ev = (events || []).find((x) => x && String(x.uid || '') === String(d.uid || ''));
        if (!ev && d.title) ev = (events || []).find((x) => x && String(x.title || '') === String(d.title || '') &&
          (!d.date || String(x.date || '') === String(d.date || '')));
        const body = (ev && String(ev.notes || '')) || ('日程「' + (d.title || '') + '」· ' + (d.date || '') + '（没有备注内容）');
        return renderBody(body) + jumpOf({ uid: d.uid || (ev && ev.uid) || '', title: d.title || (ev && ev.title) || '', date: d.date || (ev && ev.date) || '', sticky: !!d.sticky });
      }
      const kind = String(d.kind || 'NAME').toUpperCase();
      const name = String(d.name || '');
      if (kind === 'STICKY' || kind === 'SCHEDULE') {
        const ev = (events || []).find((x) => x && String(x.title || '') === name &&
          (!d.date || String(x.date || '') === String(d.date || '')));
        const body = (ev && String(ev.notes || '')) || ('日程「' + name + '」· ' + (d.date || '') + '（没有备注内容）');
        return renderBody(body) + jumpOf({ uid: ev ? ev.uid : '', title: name, date: d.date || (ev && ev.date) || '', sticky: true });
      }
      return tlRenderGpBodyHtml(byFence(kind, name));
    }
    if (typeof window !== 'undefined') {
      window.gpLazyComputeHook = tlGpLazyCompute;
      window.tlGpLazyCompute = tlGpLazyCompute;
    }
    function tlGpScheduleMenuItems(rows, pattern, onlySticky) {
      const items = [];
      const S = window.GpDirectiveSchema || {};
      rows.forEach((it) => {
        if (!tlGpSchedulePatternHit(it.title, it.isView ? 'VIEW' : it.date, it.src, pattern)) return;
        if (onlySticky && !it.sticky) return;
        const label = (typeof S.scheduleRowLabel === 'function') ? S.scheduleRowLabel(it) : (it.title + ' · ' + it.date);
        const directive = (typeof S.scheduleRowDirective === 'function')
          ? S.scheduleRowDirective(it, tlMenuQuoteName)
          : ('{locate STICKY=' + tlMenuQuoteName(it.title) + ' DATE=' + tlMenuQuoteName(it.date) + ' LINE=1}');
        items.push({
          label: label, quote: tlMenuQuoteName(label), directive: directive, html: '',
          uid: it.uid, viewKey: it.viewKey || '', isView: !!it.isView,
          title: it.title, date: it.date, sticky: !!it.sticky
        });
      });
      return items;
    }
    // ★ 2027-01-01：项目胶囊右上角指令类型角标（与 view-sticky-rules.js 同口径，取指令首字母）
    function tlGpChipTypeOfDirective(dir) {
      const m = String(dir == null ? '' : dir).trim().match(/^\{\s*([A-Za-z])/);
      return m ? m[1].toLowerCase() : '';
    }
    function tlGpChipTypeAttr(dir) {
      const t = tlGpChipTypeOfDirective(dir);
      return t ? ' data-gp-chip-type="' + t + '"' : '';
    }
    function tlGpScheduleMenuBodyHtml(items) {
      const closeChip = '<button type="button" class="gp-menu-close-chip" data-gp-menu-close="1"' +
        ' title="全部关闭（折叠显示结果）" aria-label="全部关闭">✕</button>';
      const S = window.GpDirectiveSchema || {};
      const chips = closeChip + items.map((it, i) => '<button type="button" class="gp-menu-chip" data-menu-idx="' + i + '"' +
        ' data-gp-lazy="1"' +
        ' data-menu-directive="' + tlEscapeHtml(it.directive || '') + '"' + tlGpChipTypeAttr(it.directive) +
        (it.uid ? (typeof S.scheduleRowAttrs === 'function' ? S.scheduleRowAttrs(it, tlEscapeHtml) : '') + ' data-gp-schedule-sticky="' + (it.sticky ? '1' : '0') + '"' : '') +
        '>' + tlEscapeHtml(it.label || '') + '</button>').join('');
      return '<div class="gp-enum-chips is-menu gp-menu-chips">' + chips + '</div><div class="gp-menu-content"></div>';
    }
    // ★ 抽屉「✓ 确认」把日程清单就地预览成 menu 选单（保留 list 身份，⛔不写原文）。
    function tlGpDrawerScheduleListToMenu(box) {
      if (!box || !box.classList || !box.classList.contains('gp-schedule-list-box')) return false;
      const dir = String(tlGpDrawerBuildDirective(box) || '').trim();
      const p = tlParseListToken(dir, tlGpScheduleHeadWord(box, dir));
      const items = tlGpScheduleMenuItems(tlCollectGpScheduleList(), p.pattern, p.onlySticky);
      const body = box.querySelector ? box.querySelector('.gp-include-body') : null;
      if (!body) return false;
      if (tlListAsMenuBackup && !tlListAsMenuBackup.has(box)) {
        const total = box.querySelector('.gp-name-list-total');
        const lbl = box.querySelector('.gp-include-label');
        let lblText = '';
        if (lbl) Array.prototype.forEach.call(lbl.childNodes, (n) => {
          if (n.nodeType === 3) {
            const hit = String(n.nodeValue).match(/[\u4e00-\u9fa5]+清单|选单指令/);
            if (hit) lblText = hit[0];
          }
        });
        tlListAsMenuBackup.set(box, { body: body.innerHTML,
          totalText: total ? total.textContent : '', totalHidden: total ? !!total.hidden : false, lblText: lblText });
      }
      body.innerHTML = tlGpScheduleMenuBodyHtml(items);
      box.classList.add('gp-pmenu-box', 'gp-menu-box');
      box.setAttribute('data-gp-list-as-menu', '1');
      box.setAttribute('data-gp-menu', '1');
      box.setAttribute('data-gp-menu-items', JSON.stringify(items.map((it) => ({ label: it.label, quote: it.quote, directive: it.directive }))));
      box.setAttribute('data-gp-menu-key', String(tlGpDrawerBuildDirective(box) || dir));
      const total = box.querySelector('.gp-name-list-total');
      if (total) { total.textContent = items.length + ' 项'; total.hidden = false; }
      const lbl = box.querySelector('.gp-include-label');
      if (lbl) Array.prototype.forEach.call(lbl.childNodes, (n) => {
        if (n.nodeType === 3 && /日程清单/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace('日程清单', '选单指令');
      });
      return true;
    }
    // ★ 2026-12-25：{list TERM ... toMenu=true} 的术语菜单项（围栏正文完整展开预览＋定位按钮）。
    function tlGpTermMenuItems(entries, pattern, onlyFenced) {
      const pmenu = (typeof tlCollectGpPmenuItems === 'function') ? tlCollectGpPmenuItems('', 'TERM', true) : [];
      const bodyBy = new Map();
      (pmenu || []).forEach((it) => { bodyBy.set(String(it.name || '').toLowerCase(), String(it.body || '')); });
      const infoBy = new Map();
      if (typeof tlCollectTerms === 'function') tlCollectTerms().forEach((t) => {
        infoBy.set(String((t && t.term) || '').toLowerCase(), t);
      });
      const items = [];
      (Array.isArray(entries) ? entries : Array.from(entries.values())).forEach((it) => {
        if (!tlGpNamePatternHit(it.name, pattern)) return;
        if (onlyFenced && !it.hasFence) return;
        const key = String(it.name || '').toLowerCase();
        const jump = it.hasFence
          ? '<div class="gp-menu-term-nav"><button type="button" class="tl-term-cap" data-gp-term-nav="' +
            tlEscapeHtml(it.name) + '" title="定位到术语「' + tlEscapeHtml(it.name) + '」围栏">📖 定位到「' +
            tlEscapeHtml(it.name) + '」围栏</button></div>'
          : '';
        const q = tlMenuQuoteName(it.name) || '"' + it.name + '"';
        items.push({ label: String(it.name), quote: q, directive: '{include TERM=' + q + '}', html: jump, body: bodyBy.get(key) || '' });
      });
      return items;
    }
    function tlGpDrawerTermListToMenu(box) {
      if (!box || !box.classList || !box.classList.contains('gp-term-list-box')) return false;
      const dir = String(tlGpDrawerBuildDirective(box) || '').trim();
      const p = tlParseListToken(dir, 'TERM');
      const items = tlGpTermMenuItems(tlCollectGpTermList(''), p.pattern, p.onlyFenced);
      const body = box.querySelector ? box.querySelector('.gp-include-body') : null;
      if (!body) return false;
      if (tlListAsMenuBackup && !tlListAsMenuBackup.has(box)) {
        const total = box.querySelector('.gp-name-list-total');
        const lbl = box.querySelector('.gp-include-label');
        let lblText = '';
        if (lbl) Array.prototype.forEach.call(lbl.childNodes, (n) => {
          if (n.nodeType === 3) {
            const hit = String(n.nodeValue).match(/[\u4e00-\u9fa5]+清单|选单指令/);
            if (hit) lblText = hit[0];
          }
        });
        tlListAsMenuBackup.set(box, { body: body.innerHTML,
          totalText: total ? total.textContent : '', totalHidden: total ? !!total.hidden : false, lblText: lblText });
      }
      body.innerHTML = tlGpScheduleMenuBodyHtml(items);
      box.classList.add('gp-pmenu-box', 'gp-menu-box');
      box.setAttribute('data-gp-list-as-menu', '1');
      box.setAttribute('data-gp-menu', '1');
      box.setAttribute('data-gp-menu-items', JSON.stringify(items.map((it) => ({ label: it.label, quote: it.quote, directive: it.directive }))));
      box.setAttribute('data-gp-menu-key', String(tlGpDrawerBuildDirective(box) || dir));
      const total = box.querySelector('.gp-name-list-total');
      if (total) { total.textContent = items.length + ' 项'; total.hidden = false; }
      const lbl = box.querySelector('.gp-include-label');
      if (lbl) Array.prototype.forEach.call(lbl.childNodes, (n) => {
        if (n.nodeType === 3 && /术语清单/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace('术语清单', '选单指令');
      });
      return true;
    }
    function tlGpDrawerConfirmTemp(box) {
      if (!box) return false;
      const p = tlCollectGpTempParams(box);
      if (p.toMenu === true && box.classList.contains('gp-term-list-box') && tlGpDrawerTermListToMenu(box)) {
        tlGpDrawerSync(box); return true;
      }
      if (p.toMenu === true && box.classList.contains('gp-schedule-list-box') && tlGpDrawerScheduleListToMenu(box)) {
        tlGpDrawerSync(box); return true;
      }
      if (p.toMenu === true && tlGpDrawerListToMenu(box)) { tlGpDrawerSync(box); return true; }
      if (p.toMenu === false && box.getAttribute('data-gp-list-as-menu') === '1') {
        tlGpDrawerListAsMenuRestore(box);
        tlGpDrawerSync(box);
        return true;
      }
      tlApplyGpParams(box, p);
      tlGpDrawerSync(box);
      return true;
    }
    // 🆕 2027-01-01：结果/指令折叠按钮（legend 行内「▶ 结果 / ▼ 结果」＋「▶ 指令 / ▼ 指令」）＋会话内手动态记忆。
    //   ★ 保留旧 .gp-include-fold ▾ 箭头：新按钮用原生 <label for> 指向同一个 checkbox，
    //     入口共享同一 checked 状态，纯 CSS :has(:checked) 驱动正文/指令显隐，零新增 JS 切换逻辑。
    //   ★ 结果按钮折叠 .gp-include-body；指令按钮（.gp-include-dirfold-cb）折叠两段指令，两者互不影响。
    //   ★ 会话内只存内存、⛔不写回 .md；退出应用清空，回到指令 folded=true/false 默认态。
    let _tlGpFoldSeq = 0;
    const tlGpFoldMem = new Map();
    const tlGpDirFoldMem = new Map();
    function tlGpFoldControlHtml(folded, showDir) {
      const id = 'tlGpFold_' + (++_tlGpFoldSeq);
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
    function tlGpFoldMemKey(box, ord) {
      const dir = box && box.querySelector ? box.querySelector('.gp-include-directive') : null;
      return String(ord) + '\u0000' + (dir ? String(dir.textContent || '').trim() : '');
    }
    function tlGpFoldMemApply(scope) {
      if ((!tlGpFoldMem.size && !tlGpDirFoldMem.size) || !scope || !scope.querySelectorAll) return;
      const boxes = Array.prototype.slice.call(scope.querySelectorAll('.gp-include-box') || []);
      boxes.forEach((box, ord) => {
        const key = tlGpFoldMemKey(box, ord);
        if (!tlGpFoldMem.has(key) && !tlGpDirFoldMem.has(key)) return;
        if (tlGpFoldMem.has(key)) {
          const want = !!tlGpFoldMem.get(key);
          const foldCb = box.querySelector ? box.querySelector('.gp-include-fold-cb') : null;
          const drawerCb = box.querySelector ? box.querySelector('.gp-param-drawer [data-gp-temp-param="folded"]') : null;
          if (foldCb) foldCb.checked = want;
          if (drawerCb) drawerCb.checked = want;
        }
        if (tlGpDirFoldMem.has(key)) {
          const dirCb = box.querySelector ? box.querySelector('.gp-include-dirfold-cb') : null;
          if (dirCb) dirCb.checked = !!tlGpDirFoldMem.get(key);
        }
      });
    }
    function tlGpDrawerHydrate(root) {
      const scope = root && root.querySelectorAll ? root : document;
      if (!scope || !scope.querySelectorAll) return;
      tlGpEmojiApplyFold(scope);
      tlFenceFoldApply(scope);   // 🆕 2027-01-02：围栏小事件群折叠默认值/内存态回填
      tlGpFoldMemApply(scope);
      const boxes = Array.prototype.slice.call(scope.querySelectorAll('.gp-include-box') || []);
      const state = tlDrawerStateRead();
      boxes.forEach((box, ord) => {
        const drawer = box.querySelector ? box.querySelector('.gp-param-drawer') : null;
        if (!drawer) {
          // 🆕 2027-01-02：宏调用框无属性抽屉（tlGpDrawerHtml 对 gpMacroFrom 只输出「宏调用」徽标），
          //   旧逻辑直接 return → 没人填「当前执行」→ 显示空白（与原生框不一致，2027-01-02 用户回报）。
          //   补：以原文指令为当前执行（宏框禁直接编辑，二者恒等）。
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
        tlGpDrawerSync(box);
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
    function tlGpDrawerInstall() {
      if (typeof document === 'undefined' || !document.addEventListener) return;
      if (typeof window !== 'undefined' && window.__tlDrawerBound) { tlGpDrawerHydrate(document); return; }
      if (typeof window !== 'undefined') window.__tlDrawerBound = true;
      document.addEventListener('click', (ev) => {
        const t = ev.target;
        if (!t || !t.closest) return;
        const foldBtn = t.closest('.gp-emoji-fold-toggle');
        if (foldBtn) {
          ev.preventDefault(); ev.stopPropagation();
          const foldBox = foldBtn.closest('.gp-include-box');
          if (foldBox) tlEmojiFoldRemember(foldBox, foldBox.classList.toggle('is-emoji-expanded'));
          return;
        }
        // 🆕 2027-01-02：围栏小事件群折叠圆点——只切 class＋存内存（运行中生效，⛔写回 .md）
        const fenceBtn = t.closest('.gp-fence-fold-toggle');
        if (fenceBtn) {
          ev.preventDefault(); ev.stopPropagation();
          const unit = fenceBtn.closest('.md-unit.is-gp');
          if (unit) tlFenceFoldRemember(unit, unit.classList.toggle('is-gp-fence-folded'));
          return;
        }
        const handle = t.closest('.gp-param-drawer-handle');
        if (handle) {
          ev.preventDefault(); ev.stopPropagation();
          const drawer = handle.closest('.gp-param-drawer');
          if (!drawer) return;
          const open = !drawer.classList.contains('is-open');
          drawer.classList.toggle('is-open', open);
          tlDrawerStateSave(drawer.closest('.gp-include-box'), { open: open ? 1 : 0 });
          return;
        }
        const close = t.closest('.gp-param-drawer-close');
        if (close) {
          ev.preventDefault(); ev.stopPropagation();
          const drawer = close.closest('.gp-param-drawer');
          if (!drawer) return;
          drawer.classList.remove('is-open');
          tlDrawerStateSave(drawer.closest('.gp-include-box'), { open: 0 });
          return;
        }
        const confirm = t.closest('.gp-param-drawer-confirm');
        if (confirm) {
          ev.preventDefault(); ev.stopPropagation();
          const box = confirm.closest('.gp-include-box');
          if (box) tlGpDrawerConfirmTemp(box);
          if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
          return;
        }
        // 🆕 2026-11-30：从原文指令初始化——重置全部临时控件并立即生效。
        const reset = t.closest('.gp-param-drawer-reset');
        if (reset) {
          ev.preventDefault(); ev.stopPropagation();
          const box = reset.closest('.gp-include-box');
          if (box) tlGpDrawerInitFromSource(box);
          return;
        }
        const save = t.closest('.gp-param-drawer-save');
        if (save) {
          ev.preventDefault(); ev.stopPropagation();
          const box = save.closest('.gp-include-box');
          if (box) tlGpDrawerSaveDirective(box);
          return;
        }
      });
      const syncDirective = (ev) => {
        const t = ev.target;
        if (!t || !t.closest || !t.closest('[data-gp-temp-param], .gp-include-fold-cb, .gp-include-dirfold-cb')) return;
        const box = t.closest('.gp-include-box');
        if (!box) return;
        if (t.getAttribute && t.getAttribute('data-gp-temp-param') === 'includeName' && !t.closest('.gp-param-drawer')) {
          tlGpDrawerApplyName(box, t.value);
        }
        if (ev.type === 'input' && t.getAttribute && t.getAttribute('data-gp-temp-param') === 'emoji') {
          t.setAttribute('data-gp-emoji-touched', '1');
        }
        // ★ legend 箭头与结果折叠按钮共用 .gp-include-fold-cb：记住手动态并同步抽屉 folded 控件，
        //   让「当前执行」指令的 folded=true/false 与实际结果显隐一致。
        if (t.classList && t.classList.contains('gp-include-fold-cb')) {
          const ord = Array.prototype.indexOf.call(document.querySelectorAll('.gp-include-box'), box);
          if (ord >= 0) tlGpFoldMem.set(tlGpFoldMemKey(box, ord), !!t.checked);
          const drawerCb = box.querySelector('.gp-param-drawer [data-gp-temp-param="folded"]');
          if (drawerCb) drawerCb.checked = !!t.checked;
        }
        // ★ 指令折叠按钮（独立 checkbox，⛔不动 folded 参数/抽屉）：只记内存态，翻页/重绘后由 tlGpFoldMemApply 还原。
        if (t.classList && t.classList.contains('gp-include-dirfold-cb')) {
          const ord = Array.prototype.indexOf.call(document.querySelectorAll('.gp-include-box'), box);
          if (ord >= 0) tlGpDirFoldMem.set(tlGpFoldMemKey(box, ord), !!t.checked);
          return;
        }
        tlGpDrawerSync(box);
        tlGpEmojiApplyFold(box);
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
          tlDrawerStateSave(box, { x: parseFloat(panel.style.left) || 0, y: parseFloat(panel.style.top) || 0 });
        };
        if (document.addEventListener) {
          document.addEventListener('mousemove', move);
          document.addEventListener('mouseup', up);
        }
      });
      const start = () => {
        tlGpDrawerHydrate(document);
        // 🆕 2026-12-09：{enum} 选中项在整页重绘后要静默回填（本次运行内保持，重启才清）。
        tlEnumRestoreAll(document);
        if (typeof MutationObserver !== 'undefined' && document.body) {
          const obs = new MutationObserver(() => {
            // ★ 2026-12-22：hydrate/restore 自身会改 DOM；先断开 observer，避免自激死循环（与 gp/cal 同口径）。
            obs.disconnect();
            try { tlGpDrawerHydrate(document); tlEnumRestoreAll(document); }
            finally { obs.observe(document.body, { childList: true, subtree: true }); }
          });
          obs.observe(document.body, { childList: true, subtree: true });
        }
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
      else start();
    }
    tlGpDrawerInstall();
    function tlGpTempToggle(key, label, on, title) {
      return '<label class="gp-temp-toggle" title="' + tlEscapeHtml(title || '') + '">' +
        '<input type="checkbox" data-gp-temp-param="' + key + '"' + (on ? ' checked' : '') + '>' + label + '</label>';
    }
    // 🆕 2026-12-29：属性调整框参数组与三下 Shift 表单共用 gp-directive-schema.js。
    //   kind 决定显示顺序与文案；exclude 可临时排除个别键（如非 NAME 清单的 toMenu）。
    function tlGpSchemaToggles(kind, values, exclude) {
      const S = (typeof window !== 'undefined' && window.GpDirectiveSchema) || null;
      if (!S) return '';
      return S.toggleHtml(function (key, label, on, tip) {
        const skip = Array.isArray(exclude) ? exclude.indexOf(key) >= 0 : !!(exclude && exclude[key]);
        return skip ? '' : tlGpTempToggle(key, label, on, tip);
      }, kind, values);
    }
    function tlGpTempBar(parts) {
      const list = (parts || []).filter(Boolean);
      return list.length ? '<div class="gp-temp-param-bar">' + list.join('') + '</div>' : '';
    }
    // 🆕 2026-12-29：属性调整框底部过滤／查询栏「输入框＋▼ 候选清单」（候选按 pool 现算）。
    function tlGpFilterInputHtml(pool, attrs, extraClass) {
      const p = String(pool || '').toUpperCase();
      const label = p === 'TERM' ? '术语' : p === 'SCHEDULE' ? '日程' : '名称';
      return '<span class="gp-name-pick-wrap gp-return-name-field">' +
        '<input type="text" class="gp-list-filter-input gp-name-pick-input' + (extraClass ? ' ' + extraClass : '') + '" data-gp-pick-pool="' + tlEscapeHtml(p) + '" ' + (attrs || '') + '>' +
        (p ? '<button type="button" class="gp-return-name-caret" title="点此或双击输入框，列出可选' + label + '">\u25BC</button>' : '') +
        '</span>';
    }
    function tlGpNameSelectHtml(kindKey, current, choices) {
      const list = ((choices && choices[kindKey]) || []).slice();
      const cur = String(current == null ? '' : current);
      if (cur && list.indexOf(cur) < 0) list.unshift(cur);
      const opts = list.map((nm) => '<option value="' + tlEscapeHtml(nm) + '"' + (nm === cur ? ' selected' : '') + '>' + tlEscapeHtml(nm) + '</option>').join('');
      return '<label class="gp-temp-name" title="选择要引用的' + (kindKey === 'TERM' ? '术语' : '名称') + '">' +
        '<span>' + (kindKey === 'TERM' ? '术语' : '名称') + '</span>' +
        '<select data-gp-temp-param="includeName">' + opts + '</select></label>';
    }
    function tlCollectGpTempParams(box) {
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
    function tlApplyGpParams(box, params) {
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
      // folded 也是结果框指令参数：参数栏与 legend 折叠箭头共用同一个 checkbox。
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
          const S = window.GpDirectiveSchema || null;
          if (S && typeof S.applyIncludeSortDom === 'function') S.applyIncludeSortDom(box.querySelector ? box.querySelector('.gp-include-body') : box, p.sort);
          const sv = String(p.sort == null ? '' : p.sort).toLowerCase();
          if (sv === 'asc' || sv === 'desc') box.setAttribute('data-gp-sort', sv); else box.removeAttribute('data-gp-sort');
        }
      }
      if ('includeName' in p && box.classList && box.classList.contains('gp-include-box')) {
        const nameCtrl = tlGpDrawerCtrl(box, 'includeName');
        const chosenRaw = String(p.includeName == null ? '' : p.includeName);
        const pick = chosenRaw.split('\u241F');
        const chosen = pick[0] || '';
        const dateCtrl = tlGpDrawerCtrl(box, 'scheduleDate');
        if (dateCtrl && pick[1]) dateCtrl.value = pick[1];
        if (nameCtrl) nameCtrl.value = chosenRaw;
        // ★ 2026-12-24：名称未变时⛔不可用 Plain payload 覆写正文（会抹掉 1～3 层已渲染的结果框）；
        //   仅用户真的改了名称（或日程 DATE 改了）才从 payload 重渲染。
        const cur = String(box.getAttribute('data-gp-include') || '').trim().toLowerCase();
        const dateChanged = 'scheduleDate' in p && String(p.scheduleDate || '').trim() !== String(box.getAttribute('data-gp-schedule-date') || '').trim();
        if (chosen && (chosen.trim().toLowerCase() !== cur || dateChanged)) tlGpDrawerApplyName(box, chosen);
      }
      // ★ breakdown 的输入框是 TERM 本体：换词要重算关系树，⛔不能落进 gp-name-list-box 的 pattern 过滤。
      if (box.classList && box.classList.contains('gp-breakdown-box')) {
        if ('term' in p) {
          const q = String(p.term == null ? '' : p.term).trim();
          if (q !== String(box.getAttribute('data-gp-breakdown') || '').trim()) tlGpBreakdownRerender(box, q);
        }
        return;
      }
      // ★ whereuse 的输入框是查询词本体（TERM／NAME）：换词要重跑搜索，⛔不能落进 gp-name-list-box 的 pattern 过滤。
      if (box.classList && box.classList.contains('gp-whereuse-box')) {
        if ('term' in p || 'name' in p || 'text' in p) {
          const raw = 'name' in p ? p.name : ('text' in p ? p.text : p.term);
          const term = String(raw == null ? '' : raw).trim();
          const old = String(box.getAttribute('data-gp-whereuse') || '').trim();
          if (term !== old) tlGpWhereuseRerender(box, term);
        }
        return;
      }
      // ★ enum 框同时带 gp-pmenu-box：layout/action 变化必须重造菜单结构，⛔不能落进 pattern 过滤。
      if (box.classList && box.classList.contains('gp-enum-box')) {
        if ('layout' in p || 'action' in p) {
          let specs = [];
          try { specs = JSON.parse(String(box.getAttribute('data-gp-enum-items') || '[]')); } catch (_) { specs = []; }
          tlGpEnumRerender(box, {
            items: Array.isArray(specs) ? specs : [],
            layout: String('layout' in p ? p.layout : (box.getAttribute('data-gp-enum-layout') || 'vertical')),
            action: String('action' in p ? p.action : (box.getAttribute('data-gp-enum-action') || 'show'))
          });
        }
        return;
      }
      if (box.classList && box.classList.contains('gp-pmenu-box')) tlApplyPmenuFilter(box, p.pattern || '');
      // ★ 2026-11-29：onlyFenced 与 pattern 同走 list 过滤，勾选 toggle 时即时隐藏无围栏项。
      else if (box.classList && box.classList.contains('gp-name-list-box')) tlApplyListFilter(box, p.pattern || '', p.onlyFenced === true, p.onlySticky === true);
    }
    // 把 {include} 命中的围栏内部 markdown 预渲染成「只读 HTML ＋ 淡化虚线外框」。
    //   · checkbox 行 → tlTaskLineHtml(uid=null) 只读 .ev-md-check（不挂编辑圆点、不挂 onclick）。
    //   · 其余行 → 走与外层相同的 term/marker/nameRef/markdown 管线，术语胶囊与日期标记一致。
    //   · 整包塞进 <div class="gp-include-box">（块级！能合法包住 <p>/<ul>；用 <span> 会被浏览器把块级内容挤出框外），
    //     CSS display:block ＋ dashed 边框做视觉区隔。
    // ★ 2026-12-24：include 正文的 checkbox 行统一转成只读 .ev-md-check（不挂 uid/onclick/data-line），
    //   Html 链与 Plain 链共用，避免点选菜单项与翻页返回时同一行出现 `<ul><li><input>` 与 `.ev-md-check` 两种口径。
    function tlGpIncludeBodyCheckboxLines(raw) {
      const CHK_RE = /^\s*-\s+\[[ xX]\]\s?/;
      return String(raw == null ? '' : raw).split('\n').map((l) =>
        (CHK_RE.test(l) && typeof tlTaskLineHtml === 'function')
          ? tlTaskLineHtml(l, null, 0, false, {}) : l).join('\n');
    }
    // ★ 2026-12-24：裸 HTML 的 .ev-md-check 行若紧接 `---`/`===`，marked 会按 GFM setext 把它包成 <h2>
    //   → 1.5em/700 且吞掉分割线（用户回报「翻页前字大」）。按 renderMarkdown 已有「内联 HTML 后插空行」同口径插入空行。
    function tlGpIncludeBodyProtectSetext(src) {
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
    function tlGpIncludeTextBodyPlainHtml(prepared) {
      const safe = tlGpIncludeBodyProtectSetext(tlGpIncludeBodyCheckboxLines(prepared));
      let html = renderMarkdown(tlRenderNameRefs(tlRenderTermDefs(tlRenderNoteMarkersLines(safe))));
      if (/^<p>[\s\S]*<\/p>$/.test(html) && !/<\/p>\s*<p>/.test(html) && !/<ul[\s>]/.test(html) && !/<ol[\s>]/.test(html)) {
        html = html.replace(/^<p>([\s\S]*?)<\/p>\s*$/, '$1').trim();
      }
      return html;
    }
    // ★ 2026-12-24：第 5 层起正文里的原始源码 {menu ...} / {include ...} 只作文本展示；
    //   前 4 层照常展开（用户要求「最多渲染四层，第 5 层才不渲染直接显示文本」）。
    function tlProtectSourceDirectivesInBody(src) {
      const s = String(src == null ? '' : src);
      const spans = (typeof tlScanMenuTokens === 'function' ? tlScanMenuTokens(s) : [])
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
        const tok = '%%TLBODYLIT_' + n + '_ZZ%%' + (nl ? '\n'.repeat(nl) : '');
        payloads.push({ tok: tok, value: sp.token });
        out = out.slice(0, sp.index) + tok + out.slice(sp.end);
      });
      return { text: out, payloads: payloads };
    }
    // ★ 2026-12-24：受保护源码指令显示层仍要把 GFM emoji 短码转字符（与 Plain/payload 链同口径），
    //   否则点击后 data-content 显示 emoji=:purple_heart:，翻页 hydrate 后显示 emoji=💜。
    //   复用 GpEmojiShort（同源 gemoji-data），未知短码原样保留；⛔不写回原文。
    function tlRestoreEmojiShortsInText(s) {
      return String(s == null ? '' : s).replace(/:([a-z0-9_+-]+):/gi, (m, nm) => {
        const key = nm.toLowerCase();
        const glyph = (typeof GpEmojiShort !== 'undefined' && GpEmojiShort.glyphOf)
          ? GpEmojiShort.glyphOf(':' + key + ':')
          : (typeof window !== 'undefined' && window.gemojiData ? window.gemojiData[key] : '');
        return glyph && glyph !== ':' + key + ':' ? glyph : m;
      });
    }
    function tlRestoreSourceDirectivesInBody(html, payloads) {
      let out = String(html);
      // ⛔不可 tlEscapeHtml：结果 HTML 还要被 tlGpMenuBoxHtml 塞进 data-content 属性再转义一次，
      //   双重转义会让用户看到 &quot; 字面量；与 *RestoreMenuTokensInIncludeExpand 同口径还原原文。
      for (let i = 0; i < payloads.length; i++) {
        out = out.split(payloads[i].tok).join(tlRestoreEmojiShortsInText(payloads[i].value));
      }
      return out;
    }
    let _tlIncludeBodyDepth = 0;
    // ★ 2026-12-24：第 5 层（_d>=4）快路径——所有花刮号指令只显示文本（emoji 短码转字符），⛔不生成结果框。
    function tlGpRenderLayerText(text) {
      const macroDefProtect = tlProtectMacroDefLines(text);
      const prot = tlProtectSourceDirectivesInBody(macroDefProtect.text);
      const html = renderMarkdown(tlRenderNameRefs(tlRenderTermDefs(tlRenderNoteMarkersLines(prot.text))));
      return tlRestoreMacroDefLines(tlRestoreSourceDirectivesInBody(html, prot.payloads), macroDefProtect.payloads);
    }
    function tlGpIncludeTextBodyHtml(raw, indexArg, opts) {
      // ★ 2026-12-30：VIEW 页签 HTML 已渲染完毕，直接透传，⛔不经 markdown 二次解析。
      const S = window.GpDirectiveSchema || {};
      const _vh = (typeof S.takeViewHtml === 'function') ? S.takeViewHtml(raw) : '';
      if (_vh) return (typeof S.viewDisplayHtml === 'function') ? S.viewDisplayHtml(_vh, opts) : _vh;
      const prepared = tlGpIncludeBodyProtectSetext(tlGpIncludeBodyCheckboxLines(raw));
      // ★ 2026-12-24：1～4 层交回完整展开链；仅进入前 _d>=3（即第 5 层内容）先保护源码指令只作文本。
      if (typeof tlRenderWithIncludes === 'function' && _tlIncludeBodyDepth < 5) {
        // ★ 优先复用单次文档 pass 的索引，避免 pmenu/enum 逐个选项预渲染时重复全档扫描。
        const idx = (indexArg && typeof indexArg.get === 'function')
          ? indexArg : ((_tlGpPass && _tlGpPass.index) ||
            (typeof window !== 'undefined' && window.tlGpDrawerIndex) ||
            (typeof tlCollectGpIncludeIndex === 'function' ? tlCollectGpIncludeIndex() : null));
        const prot = (_tlIncludeBodyDepth >= 3) ? tlProtectSourceDirectivesInBody(prepared) : { text: prepared, payloads: [] };
        _tlIncludeBodyDepth++;
        try {
          // ★ 2026-12-31：include 正文也可能含块级 {gpX|…}…{/gpX}，复用三端单一来源的围栏感知渲染，
          //   否则围栏标记会漏成纯文本、丢失 fg/bg/anim/rail 与 .md-unit.is-gp 外壳。
          const V = (typeof window !== 'undefined' && window.ViewStickyRules) || {};
          const html = (_tlIncludeBodyDepth < 4 && typeof V.gpIncludeFenceRender === 'function')
            ? V.gpIncludeFenceRender(prot.text, (s) => tlRenderWithIncludes(s, idx), {
                esc: tlEscapeHtml,
                termDefs: (s) => tlRenderTermDefs(s),
                inlineStyle: tlGpInlineStyle,
                badges: tlGpBadgesHtml,
                stripMarkers: tlStripGpMarkers,
                separateRules: tlSeparateGpHorizontalRules,
                widthShell: tlGpWidthShell,
                keyPrefix: 'tl'
              })
            : tlRenderWithIncludes(prot.text, idx);
          return prot.payloads.length ? tlRestoreSourceDirectivesInBody(html, prot.payloads) : html;
        } finally { _tlIncludeBodyDepth--; }
      }
      return tlGpIncludeTextBodyPlainHtml(prepared);
    }
    function tlGpIncludeMissingHtml(name, kind, date) {
      const label = kind === 'schedule' ? ('日程事件' + (date ? '（' + date + '）' : ''))
        : (kind === 'term' ? '术语围栏' : (kind === 'picture' ? '图片' : '围栏小事件群'));
      return '<div class="gp-include-missing" role="status">找不到' + label + '「' + tlEscapeHtml(name || '') + '」：没有可插入的内容。</div>';
    }
    function tlGpIncludeBoxHtml(raw, name, showLabel, directive, showDirective, kind, folded, indexArg, missing, date, headWord) {
      const nameChoices = indexArg && indexArg.nameChoices ? indexArg.nameChoices : indexArg;
      if (indexArg && typeof indexArg.get === 'function' && typeof window !== 'undefined') window.tlGpDrawerIndex = indexArg;
      // picture=：图片走独立路径，不跑 markdown/term/marker 管线（避免文件名被当术语或链接解析）。
      //   <img> 只带 data-gp-pic 文件名，真实 src 由各端「同目录路径解析」注入（见 noteResolveIncludePictures / tlHydrateIncludePictures）。
      const isPicture = kind === 'picture' || /\{include\s+picture\s*=/i.test(directive || '');
      const isSchedule = !isPicture && (kind === 'schedule' || /\{include\s+(?:SCHEDULE|STICKY)\s*=/i.test(directive || ''));
      // ★ 2026-12-31：onlyUndone／sort 直接从原始指令 token 再解析（不改 render 回调签名）。
      const incOpts = tlParseIncludeToken(directive || '');
      const onlyUndone = incOpts.onlyUndone === true;
      const sortMode = incOpts.sort || 'orig';
      let html;
      if (missing) {
        html = tlGpIncludeMissingHtml(name, kind, date);
      } else if (isPicture) {
        const pic = tlEscapeHtml(name || '');
        html = '<img class="gp-include-picture" data-gp-pic="' + pic + '" alt="' + pic + '">';
      } else {
        html = tlGpIncludeTextBodyHtml(raw, indexArg, incOpts);
      }
      // <fieldset> 的 <legend> 天然骑在虚线边框顶部左上角。
      //   用 div 时 legend 无效，故整包改用 fieldset（display:block，能合法包 <p>/<ul>）。
      // 徽标常显（与 showLabel 无关，供视觉区分）：TERM → 📖；SCHEDULE/STICKY → 📅；NAME → { } 标签牌徽标。
      //   只显示徽标、不显示头字；showLabel=true 时徽标后附名称。directive 即原始 {include …} token，据此判来源。
      const isTerm = !isPicture && !isSchedule && (kind === 'term' || /\{include\s+TERM\s*=/i.test(directive || ''));
      const badge = isPicture
        ? '<span class="gp-include-badge is-picture" title="同目录图片">\u{1F5BC}\uFE0F</span>'
        : isSchedule
        ? '<span class="gp-include-badge is-schedule" title="日程事件">\u{1F4C5}</span>'
        : isTerm
        ? '<span class="gp-include-badge is-term" title="术语详细说明">\u{1F4D6}</span>'
        : '<span class="gp-include-badge is-name" title="围栏名称引用"><span class="gp-brace-mark">{ }</span></span>';
      // 折叠按钮：藏在 legend（左上角），只折叠 .gp-include-body；徽标、名称、directive 永不折叠。
      //   用 <label> 包隐藏 checkbox + 箭头，纯 CSS :has(:checked) 控制；默认 unchecked＝展开。
      //   folded 三态：true → 指令要求默认折叠（checked + data-gp-fold-default="1"）；
      //                false → 指令要求默认展开（data-gp-fold-default="0"，不 checked）；
      //                null/未指定 → 不带标记，沿用主进程 store 旧行为（保持用户手动折叠态）。
      const fold = tlGpFoldControlHtml(folded, showDirective);
      const legend = '<legend class="gp-include-label">' + fold + badge +
        '<span class="gp-include-label-text"' + (showLabel ? '' : ' hidden') + '>' + tlEscapeHtml(name) + '</span></legend>';
      // showDirective：始终渲染，初始 hidden 由指令决定；临时控件可切换显示。（永不折叠）
      const dirHtml = '<div class="gp-include-directive">' + tlEscapeHtml(tlGpMacroDisplayDirective(directive || '')) + '</div>' + tlGpExecDirectiveHtml(showDirective, tlGpMacroDisplayDirective(directive || ''));
      const incKind = String(kind || 'name').toLowerCase();
      const paramBar = tlGpTempBar([
        incKind === 'picture' ? '' : (isSchedule ? tlGpScheduleNameSelectHtml(name, date) : tlGpNameSelectHtml(incKind === 'term' ? 'TERM' : 'NAME', name, nameChoices)),
        tlGpSchemaToggles('include', { showLabel: !!showLabel, showDirective: !!showDirective, folded: !!folded, onlyUndone: onlyUndone, sort: sortMode })
      ]);
      const schedAttrs = isSchedule
        ? ' data-gp-schedule-date="' + tlEscapeHtml(date || '') + '" data-gp-schedule-head="' + tlEscapeHtml(headWord || 'SCHEDULE') + '"'
        : '';
      const optAttrs = (onlyUndone ? ' gp-only-undone' : '') + (sortMode !== 'orig' ? ' data-gp-sort="' + tlEscapeHtml(sortMode) + '"' : '');
      return '<fieldset class="gp-include-box' + optAttrs + '" data-gp-include="' + tlEscapeHtml(name) + '" data-gp-include-kind="' + tlEscapeHtml(kind || 'name') + '"' + schedAttrs + '>' + legend + dirHtml + tlGpDrawerHtml(paramBar, directive) +
        '<div class="gp-include-body">' + html + '</div></fieldset>';
    }
    function tlGpScheduleNameSelectHtml(current, date) {
      const sep = '\u241F';
      const seen = new Set(), list = [];
      tlCollectGpScheduleList().forEach((it) => {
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
        return '<option value="' + tlEscapeHtml(x) + '"' + (sel ? ' selected' : '') + '>' + tlEscapeHtml(t + (d ? ' · ' + d : '')) + '</option>';
      }).join('');
      return '<label class="gp-temp-name" title="选择要引用的日程事件">' +
        '<span>日程</span><select data-gp-temp-param="includeName">' + opts + '</select></label>' +
        '<label class="gp-temp-name" title="日程日期（可留空）"><span>日期</span>' +
        '<input type="text" data-gp-temp-param="scheduleDate" value="' + tlEscapeHtml(date || '') + '" placeholder="YYYY-MM-DD"></label>';
    }
    // ================= 🆕 2026-12-15：{macro name="别名"} 花刮号宏指令 =================
    // 语义：NAME="花刮号‑宏定义库" 围栏内存「"别名" : "完整花刮号指令源码"」映射；
    //       {macro name="别名"} 在渲染前就地展开成原始指令文本，随后走既有全部解析器 → 渲染与手写完全一致。
    // 要点：存源码不存 DOM（改定义后所有引用点刷新即同步）；调用方可覆写参数；递归/找不到即报错框。
    const TL_MACRO_RE_ANY = /\{macro\s[^}]*\}/i;
    const TL_MACRO_RE_ONE = /\{macro\s[^}]*\}/gi;
    // ★ 2026-12-23：简写 {宏="别名"} ≡ {macro NAME="别名"}——渲染前就地归一，后续宏链零改动。
    function tlMacroShortNormalize(text) {
      return String(text == null ? '' : text).replace(/\{\s*宏\s*=/g, '{macro NAME=');
    }
    // ★ 2026-12-23：宏定义行 `"别名" : "指令源码"` 只作说明文本展示，渲染时不展开其中的花刮号指令。
    //   判据与 tlCollectGpMacroTable 完全同口径（仅多允许行首 -/+/* 列表符），值贪婪到行尾最后一个引号。
    const TL_MACRO_DEF_LINE_RE = /^(\s*(?:[-*+]\s+)?)((?:"[^"\n]+"|'[^'\n]+'|“[^”\n]+”)\s*(?::|→|=>)\s*)"(.*)"(\s*)$/;
    function tlIsMacroDefLine(line) {
      return TL_MACRO_DEF_LINE_RE.test(String(line == null ? '' : line));
    }
    function tlIsMacroDefLineAt(src, index) {
      const lines = String(src == null ? '' : src).split('\n');
      let pos = 0;
      for (let i = 0; i < lines.length; i++) {
        const next = pos + lines[i].length + 1;
        if (index < next) return tlIsMacroDefLine(lines[i]);
        pos = next;
      }
      return false;
    }
    function tlProtectMacroDefLines(text) {
      const payloads = [];
      const out = String(text == null ? '' : text).split('\n').map((ln) => {
        const m = String(ln).match(TL_MACRO_DEF_LINE_RE);
        if (!m) return ln;
        const tok = '%%TLMACRODEF_' + (payloads.length) + '_ZZ%%';
        payloads.push('"' + m[3] + '"');   // 值含外层引号，还原时一并显示
        return m[1] + m[2] + tok + m[4];
      }).join('\n');
      return { text: out, payloads: payloads };
    }
    function tlRestoreMacroDefLines(html, payloads) {
      let out = String(html == null ? '' : html);
      (payloads || []).forEach((p, n) => {
        out = out.split('%%TLMACRODEF_' + n + '_ZZ%%').join(tlEscapeHtml(p));
      });
      return out;
    }
    // 连字符规范化：用户资料里「‑」是 U+2011 非断字连字符，与 ASCII "-" 视为同一库名/别名。
    function tlMacroNorm(s) {
      return String(s == null ? '' : s)
        .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFF0D]/g, '-')
        .replace(/\s+/g, '').toLowerCase();
    }
    // 兼容资料里出现的两种写法：花刮号‑宏定义库 / 花刮号指令‑宏定义库
    const TL_MACRO_LIB_KEYS = [tlMacroNorm('花刮号-宏定义库'), tlMacroNorm('花刮号指令-宏定义库')];
    // 读花刮号属性：兼容 ASCII/中文/全角引号与裸值（与 tlLocateParam 同口径）。
    function tlMacroReadAttr(token, key) {
      const s = String(token == null ? '' : token);
      const m = s.match(new RegExp('(?:^|\\s)' + key + '\\s*=\\s*(?:"([^"\\n]*)"|\'([^\'\\n]*)\'|“([^”\\n]*)”|‘([^’\\n]*)’|([^\\s}]+))', 'i'));
      if (!m) return '';
      for (let i = 1; i < m.length; i++) if (m[i] != null) return String(m[i]).trim();
      return '';
    }
    // 扫描全部行程的具名围栏，收集宏定义库内的别名映射。
    //   🆕 2026-12-15：同名别名若出现「内容不同」的多份定义 → 记录 variants 全部来源，
    //   展开时报错而非静默择一（草稿档反复复制含两种冲突定义，曾导致悄悄用错版本）。
    //   完全相同内容的重复不算冲突（那份档整段复制几十次，避免误报刷屏）。
    function tlCollectGpMacroTable() {
      const table = new Map();
      const events = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
      const normDir = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();
      (Array.isArray(events) ? events : []).forEach((ev) => {
        if (!ev || !ev.notes) return;
        const evTitle = String((ev && ev.title) || '').replace(/<[^>]*>/g, '').trim() || '(未命名行程)';
        const evDate = String((ev && ev.date) || '');
        const lines = String(ev.notes).replace(/\r\n/g, '\n').split('\n');
        const scan = (typeof tlGpFenceScan === 'function') ? tlGpFenceScan(lines) : { ranges: [] };
        (scan.ranges || []).forEach((r) => {
          if (TL_MACRO_LIB_KEYS.indexOf(tlMacroNorm(r.name)) < 0) return;
          const body = lines.slice((+r.start || 0) + 1, +r.end || 0).join('\n');
          body.split('\n').forEach((ln, lnIdx) => {
            const line = String(ln == null ? '' : ln).trim().replace(/^[-*+]\s+/, '').trim();
            // "别名" : "指令" 或 "别名" → "指令"；值贪婪到行尾最后一个引号，兼容值内嵌引号。
            const m = line.match(/^(?:"([^"\n]+)"|'([^'\n]+)'|“([^”\n]+)”)\s*(?::|→|=>)\s*"(.*)"\s*$/);
            if (!m) return;
            let alias = '';
            for (let i = 1; i <= 3; i++) if (m[i] != null) { alias = String(m[i]).trim(); break; }
            const directive = String(m[4] || '').trim();
            if (!alias || !directive) return;
            const key = tlMacroNorm(alias);
            // 定义行的 1-based 行号（与 tlLocateByFields 的 line 同口径）＝围栏起始行(0-based)+1(body首行)+lnIdx+1
            const defLine = (+r.start || 0) + 1 + lnIdx + 1;
            const source = evTitle + (evDate ? ' · ' + evDate : '') + ' · 第' + defLine + '行';
            // 🆕 2026-12-19：结构化定位信息，供结果徽标「跳到宏定义」复用既有 gp-locate-go 链。
            //    ev 来自 tlLiveCalEvents()（含 include 档）→ 外部档里的宏定义也能定位。
            const locate = { title: evTitle, date: evDate, line: defLine, uid: String((ev && ev.uid) || '') };
            let entry = table.get(key);
            if (!entry) {
              entry = { alias: alias, directive: directive, variants: [{ directive: directive, sources: [source], count: 1, locate: locate }] };
              table.set(key, entry);
              return;
            }
            // 找同内容变体：同内容只累加来源次数（最多记 3 条展示用）
            const nd = normDir(directive);
            const same = (entry.variants || []).find((v) => normDir(v.directive) === nd);
            if (same) {
              same.count = (same.count || 1) + 1;
              if ((same.sources || []).length < 3) same.sources.push(source);
              if (!same.locate) same.locate = locate;
            } else {
              if (!entry.variants) entry.variants = [{ directive: entry.directive, sources: [], count: 1 }];
              entry.variants.push({ directive: directive, sources: [source], count: 1, locate: locate });
            }
          });
        });
      });
      return table;
    }
    // 调用方参数覆写：同名参数替换、新参数追加（调用方优先于宏定义内部参数）。
    function tlMacroApplyOverrides(directive, overrides) {
      let s = String(directive == null ? '' : directive).trim();
      const keys = Object.keys(overrides || {});
      if (!keys.length) return s;
      keys.forEach((k) => {
        const v = String(overrides[k]);
        const re = new RegExp('(?:^|\\s)' + k + '\\s*=\\s*(?:"[^"\\n]*"|\'[^\'\\n]*\'|“[^”\\n]*”|‘[^’\\n]*’|[^\\s}]+)', 'i');
        if (re.test(s)) s = s.replace(re, ' ' + k + '="' + v + '"');
        else s = s.replace(/\s*\}\s*$/, ' ' + k + '="' + v + '" }');
      });
      return s;
    }
    // 就地展开：跳过代码围栏；展开链防递归；错误产红色错误框占位（渲染后还原）。
    function tlExpandMacros(text, table) {
      const src = tlMacroShortNormalize(text);
      if (!src || !TL_MACRO_RE_ANY.test(src)) return { text: src, errors: [] };
      const errors = [];
      const tableMap = table && typeof table.get === 'function' ? table : new Map();
      const expand = (s, chain) => tlMacroShortNormalize(s).replace(TL_MACRO_RE_ONE, (m) => {
        const alias = tlMacroReadAttr(m, 'name');
        const key = tlMacroNorm(alias);
        if (!key) return m;
        if (chain.has(key) || errors.some((e) => e.kind === 'recursion' && e.alias === alias)) {
          errors.push({ token: m, alias: alias, kind: 'recursion' });
          return '%%TLMACROERR' + (errors.length - 1) + '_ZZ%%';
        }
        const hit = tableMap.get(key);
        if (!hit) {
          errors.push({ token: m, alias: alias, kind: 'missing' });
          return '%%TLMACROERR' + (errors.length - 1) + '_ZZ%%';
        }
        // 🆕 同名多份「内容不同」定义 → 冲突报错，不静默择一
        if ((hit.variants || []).length > 1) {
          errors.push({ token: m, alias: alias, kind: 'conflict', variants: hit.variants });
          return '%%TLMACROERR' + (errors.length - 1) + '_ZZ%%';
        }
        // 调用方覆写参数：排除 name 与 Caption。
        //   🆕 2026-12-19：Caption 是「宏调用自身」的说明，不是内层指令的 caption——
        //     原先它也进 overrides，会把宏定义里内层指令原本的 Caption 覆盖掉（用户指正）。
        //     内层指令原本是什么就保持什么；宏调用的 caption 单独记到 gpMacroNote 供徽标显示。
        //   ⚠️ 用 GpCaption.read 读宏调用 token（引号感知，复用现成口径，别另写解析器）。
        const macroCaption = (typeof GpCaption !== 'undefined' && GpCaption.read)
          ? GpCaption.read(m) : tlMacroReadAttr(m, 'Caption');
        const overrides = {};
        const attrRe = /([A-Za-z_][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/g;
        let a;
        while ((a = attrRe.exec(m))) {
          const k = a[1];
          if (/^(name|Caption)$/i.test(k)) continue;   // name=宏标识，Caption=宏说明，都不覆写内层
          overrides[k] = String(a[2] != null ? a[2] : (a[3] != null ? a[3] : (a[4] != null ? a[4] : ''))).trim();
        }
        let expanded = tlMacroApplyOverrides(hit.directive, overrides);
        expanded = expand(expanded, new Set(chain).add(key));
        // 每个宏展开的指令都标记来源，结果框据此禁用直接属性编辑并显示宏调用标识。
        //   🆕 gpMacroNote 只作为「宏调用自身 caption」的载体写入标记属性（经 tlEscapeHtml 转义），
        //      ⛔ 不写进内层指令的 Caption，故不影响 GpCaption.apply 对内层 caption 的既有渲染。
        // 🆕 2026-12-19：把宏定义的定位信息（title/date/line/uid）写进来源标记，供结果徽标跳转用。
        //    取第一个变体的 locate；⚠️ 属性名不含 Caption/emoji 等子串（避开 GpCaption.read 误命中）。
        const defLoc = (hit.variants || []).find((v) => v && v.locate) || {};
        const loc = defLoc.locate || null;
        const locAttr = (loc && /^\d{4}-\d{2}-\d{2}$/.test(String(loc.date || '')) && Number.isInteger(loc.line) && loc.line > 0)
          ? ' gpLocTitle="' + tlEscapeHtml(loc.title || '') + '" gpLocDate="' + tlEscapeHtml(loc.date) + '"' +
            ' gpLocLine="' + loc.line + '" gpLocUid="' + tlEscapeHtml(loc.uid || '') + '"'
          : '';
        expanded = expanded.replace(/\{([^{}]*)\}/g, (tok, inner) => {
          const body = inner.replace(/\s*\}\s*$/, '');
          // ★ 2026-12-20：嵌套宏（macro-demo 宏体里又调用 list-fenced-term）时，
          //   内层宏先展开已写下 gpMacroFrom/gpMacroNote/gpLoc*；旧版守卫直接 return，
          //   导致最外层调用的 Caption 被内层覆盖。改「最外层调用优先」：
          //   来源名、说明、定位都改成本次调用，否则徽标写 macro-demo 却跳到内层定义。
          if (/\bgpMacroFrom\s*=/.test(inner)) {
            let out = body;
            out = out.replace(/\bgpMacroFrom\s*=\s*"[^"]*"/i, ' gpMacroFrom="macro name=' + alias + '"');
            if (macroCaption) {
              const note = ' gpMacroNote="' + tlEscapeHtml(macroCaption) + '"';
              out = /\bgpMacroNote\s*=/.test(out)
                ? out.replace(/\bgpMacroNote\s*=\s*"[^"]*"/i, note)
                : out + note;
            } else {
              out = out.replace(/\s+gpMacroNote\s*=\s*"[^"]*"/i, '');
            }
            // 定位同步换成最外层宏自己的定义位置；外层无定位就清掉，避免误跳内层定义
            ['gpLocTitle', 'gpLocDate', 'gpLocLine', 'gpLocUid'].forEach((k) => {
              out = out.replace(new RegExp('\\s+' + k + '\\s*=\\s*"[^"]*"', 'i'), '');
            });
            out += locAttr;
            return '{' + out + ' }';
          }
          const capAttr = macroCaption ? ' gpMacroNote="' + tlEscapeHtml(macroCaption) + '"' : '';
          return '{' + body + ' gpMacroFrom="macro name=' + alias + '"' + capAttr + locAttr + ' }';
        });
        return expanded;
      });
      let inFence = false;
      const out = src.split('\n').map((ln) => {
        if (/^\s*(```|~~~)/.test(ln)) { inFence = !inFence; return ln; }
        if (inFence || tlIsMacroDefLine(ln)) return ln;   // ★ 2026-12-23：定义行不展开 {macro}
        return expand(ln, new Set());
      }).join('\n');
      return { text: out, errors: errors };
    }
    function tlGpMacroErrorHtml(e) {
      const kind = e && e.kind;
      let msg = '宏别名「' + ((e && e.alias) || '') + '」未在宏定义库找到。';
      if (kind === 'recursion') msg = '宏递归已中止：别名「' + (e.alias || '') + '」形成循环引用。';
      if (kind === 'conflict') msg = '宏别名「' + (e.alias || '') + '」有 ' + ((e.variants || []).length) + ' 份内容不同的定义，已停止展开（避免用错版本）。请删除重复定义、只留一份。';
      let detail = '';
      if (kind === 'conflict') {
        detail = (e.variants || []).map((v, i) => {
          const srcs = (v.sources || []);
          const srcTxt = srcs.join('；') + ((v.count || 1) > srcs.length ? '；及其他 ' + ((v.count || 1) - srcs.length) + ' 处' : '');
          return '<div style="margin:.5em 0;padding:.5em .7em;border-left:3px solid #c0392b;background:rgba(192,57,43,.06)">' +
            '<div style="font-weight:600">定义 ' + (i + 1) + '（共 ' + (v.count || 1) + ' 处相同内容）：</div>' +
            '<div><code>' + tlEscapeHtml(v.directive || '') + '</code></div>' +
            '<div style="opacity:.8;font-size:.9em">位置：' + tlEscapeHtml(srcTxt) + '</div></div>';
        }).join('');
      }
      return '<fieldset class="gp-include-box gp-macro-error" data-gp-macro-error="' + tlEscapeHtml((e && e.alias) || '') + '"' +
        ' style="border-color:#c0392b;color:#c0392b">' +
        '<legend class="gp-include-label"><span class="gp-include-badge">macro</span>' + (kind === 'conflict' ? '宏定义冲突' : '宏展开错误') + '</legend>' +
        '<div class="gp-include-body"><div style="color:#c0392b;font-weight:600">' + tlEscapeHtml(msg) + '</div>' +
        detail +
        '<div class="gp-include-directive">' + tlEscapeHtml((e && e.token) || '') + '</div></div></fieldset>';
    }
    function tlMacroRestoreErrors(html, errors) {
      let out = String(html == null ? '' : html);
      (errors || []).forEach((e, n) => {
        out = out.split('%%TLMACROERR' + n + '_ZZ%%').join(tlGpMacroErrorHtml(e));
      });
      return out;
    }
    // 包装整个 notes 渲染链：在 renderMarkdown 之前把 {include} token 换成唯一占位符，渲染完成后再注入 box HTML。
    //   ⚠️ 不能先预渲染 box 再交给外层 renderMarkdown —— 那会把 div 里的 <p>/<ul> 二次解析成 <p>…</p></p> 破碎结构，
    //      且 inline span 装块级会被浏览器挤出 → 框空、内容外溢（2026-11-16 用户回报）。
    // ★ 2026-12-23：全局隐藏 payload（抽屉正文表 + whereuse 语料/命中）按「单次渲染文档」只附加一次。
    //   嵌套 include/menu 递归与同一 notes 内的多个块共享命中收集器，避免逐层/逐块重复序列化全档语料。
    let _tlGpPass = null;
    // ★ 2026-12-31：懒渲染缓存按文档版本精准失效——单次顶层 pass 起算一次权威文档指纹
    //   （主档 taskText 原文 + tlCalEvents 全量事件；引用未变即复用，避免每次渲染重复哈希）。
    let _tlDocRevTxt = null, _tlDocRevEvents = null;
    function tlGpDocRevSync() {
      const V = window.ViewStickyRules || {};
      if (typeof V.gpLazyDocRevFingerprint !== 'function' || typeof V.gpLazyDocRevSet !== 'function') return;
      const ta = document.getElementById('taskText');
      const txt = ta ? ta.value : '';
      const evs = Array.isArray(tlCalEvents) ? tlCalEvents : [];
      if (txt === _tlDocRevTxt && evs === _tlDocRevEvents) return;
      _tlDocRevTxt = txt; _tlDocRevEvents = evs;
      let s = String(txt || '');
      for (let i = 0; i < evs.length; i++) {
        const e = evs[i] || {};
        s += '\u0001' + String(e.uid || '') + '\u0001' + String(e.title || '') + '\u0001' + String(e.notes || '');
      }
      V.gpLazyDocRevSet(V.gpLazyDocRevFingerprint(s));
    }
    function tlGpPassEnter() {
      // ★ 2026-12-26：单次文档 pass 内复用相同展开结果（菜单选项会被 tlExpandGpMenus
      //   与 tlProtectMenuTokensForNotes 各预渲染一次，嵌套 include 还会指数级重复）。
      if (!_tlGpPass) _tlGpPass = { hits: {}, index: null, depth: 0, renderCache: new Map() };
      _tlGpPass.depth++;
      if (_tlGpPass.depth === 1) tlGpDocRevSync();
      return _tlGpPass.depth === 1;
    }
    function tlGpPassLeave() {
      if (_tlGpPass) { _tlGpPass.depth--; if (_tlGpPass.depth <= 0) _tlGpPass = null; }
    }
    function tlGpPassHits() { return _tlGpPass ? _tlGpPass.hits : {}; }
    function tlGpPassNoteIndex(idx) { if (_tlGpPass && idx && !_tlGpPass.index) _tlGpPass.index = idx; }
    function tlGpPassPayload(top) {
      if (!top || !_tlGpPass) return '';
      const hits = _tlGpPass.hits;
      return (_tlGpPass.index && _tlGpPass.index.size ? tlGpDrawerBodiesPayload(_tlGpPass.index) : '')
        + (Object.keys(hits).length ? tlGpWhereusePayload(hits) : '');
    }
    // ★ 2026-12-26：pass 内展开结果去重（_tlGpPass 随单次文档渲染结束自动释放，⛔不跨文档缓存）。
    //   同一 pass 内 index 与 hits 收集器共享，相同 (text, 递归深度) 的结果完全一致。
    function tlRenderWithIncludes(text, index) {
      if (!_tlGpPass || !_tlGpPass.renderCache) return tlRenderWithIncludesReal(text, index);
      const cache = _tlGpPass.renderCache;
      const key = String(text == null ? '' : text) + '\u0001' + _tlIncludeBodyDepth;
      if (cache.has(key)) return cache.get(key);
      const out = tlRenderWithIncludesReal(text, index);
      if (cache.size < 8000) cache.set(key, out);
      return out;
    }
    function tlRenderWithIncludesReal(text, index) {
      // ★ 2026-12-24：超过 4 层的内容（含 {menu} 选项预计算）一律只显示文本，⛔不再生成结果框。
      if (_tlIncludeBodyDepth >= 4) return tlGpRenderLayerText(text);
      tlGpPassNoteIndex(index);
      // ★ 2026-12-23：先保护宏定义行 `"别名" : "指令源码"`，其中的花刮号指令只作文本展示、不参与展开。
      const macroDefProtect = tlProtectMacroDefLines(text);
      text = tlMacroShortNormalize(macroDefProtect.text);
      // 🆕 2026-12-15：先展开 {macro}，再用展开后的文本判定/扫描各类指令——
      //    宏体是完整花刮号源码，必须交回既有解析器二次解析才能与手写渲染 100% 一致。
      //    宏体可能含 {include}，而原文本未必有 → 索引缺失时补建，避免空表/报错。
      if (TL_MACRO_RE_ANY.test(String(text == null ? '' : text)) && !index) index = tlCollectGpIncludeIndex();
      const macroExp = tlExpandMacros(text, TL_MACRO_RE_ANY.test(String(text == null ? '' : text)) ? tlCollectGpMacroTable() : new Map());
      let prepared = tlListNameToMenuTokens(macroExp.text);
      const srcText = prepared;
      const hasPicture = /\{include\s+picture\s*=/i.test(srcText);
      const hasSchedule = /\{include\s+(?:SCHEDULE|STICKY)\s*=/i.test(srcText);
      const hasList = TL_LIST_RE_ANY.test(srcText);
      const hasPmenu = TL_PMENU_RE_ANY.test(srcText);
      const hasTermList = TL_TERM_LIST_RE_ANY.test(srcText);
      const hasWhereuse = TL_WHEREUSE_RE_ANY.test(srcText);
      const hasWhereuseName = TL_WHEREUSE_NAME_RE_ANY.test(srcText);
      const hasWhereuseText = TL_WHEREUSE_TEXT_RE_ANY.test(srcText);
      const hasBreakdown = TL_BREAKDOWN_RE_ANY.test(srcText);
      const hasLocate = TL_LOCATE_RE_ANY.test(srcText);
      const hasEnum = TL_ENUM_RE_ANY.test(srcText);
      const hasMenu = tlScanMenuTokens(srcText).length > 0;
      if (!hasList && !hasPmenu && !hasEnum && !hasMenu && !hasTermList && !hasWhereuse && !hasWhereuseName && !hasWhereuseText && !hasBreakdown && !hasLocate && !/\{include\s+(?:name|TERM|picture|SCHEDULE|STICKY)\s*=/i.test(srcText)) {
        return tlRestoreMacroDefLines(tlMacroRestoreErrors(renderMarkdown(tlRenderNameRefs(tlRenderTermDefs(tlRenderNoteMarkersLines(prepared)))), macroExp.errors), macroDefProtect.payloads);
      }
      // ⚠️ 占位符必须是普通 ASCII：真实 renderMarkdown 的后处理会剥离 NUL(\u0000) 控制字符，
      //    若用 NUL 包裹会只剩 'GI0' 裸露、split 匹配不到 → box 永不注入（2026-11-16 用户回报）。
      //    %%TLINC_n_ZZ%% / %%TLLST_n_ZZ%% 可原样穿过 marked + balanceHtmlTags 等后处理（已用真引擎验证）。
      let seq = 0;
      const ph = new Map();
      // 🆕 2026-12-10：{menu} 必须先于内层普通指令展开 —— 内层指令要作为「点选后才执行」的内容存在，
      //   若让 include/whereuse/list 先把内层吃掉，菜单项就只剩空壳。
      if (hasMenu) {
        prepared = tlExpandGpMenus(prepared, (parsed, items, directive, showDirective, folded, srcLine) => {
          const tok = '%%TLMENU_' + (seq++) + '_ZZ%%';
          ph.set(tok, { parsed, items, directive, showDirective, folded, srcLine, isMenu: true });
          return tok;
        }, index, 0);
      }
      if (hasList || (index && index.size) || hasPicture || hasSchedule) {
        prepared = tlExpandGpIncludes(prepared, index, (raw, nm, showLabel, directive, showDirective, kind, folded, missing, date, headWord) => {
          const tok = '%%TLINC_' + (seq++) + '_ZZ%%';
          ph.set(tok, { raw, nm, showLabel, directive, showDirective, kind, folded, missing, date, headWord });
          return tok;
        });
      }
      if (hasList) {
        prepared = tlExpandGpLists(prepared, (list, showCount, directive, folded, pattern, showDirective, onlySticky, kind) => {
          const tok = '%%TLLST_' + (seq++) + '_ZZ%%';
          ph.set(tok, { list, showCount, directive, folded, pattern, showDirective, onlySticky, kind, isList: true });
          return tok;
        });
      }
      if (hasPmenu) {
        prepared = tlExpandGpPmenus(prepared, (items, directive, folded, pattern, kind, showDirective) => {
          const tok = '%%TLPMENU_' + (seq++) + '_ZZ%%';
          ph.set(tok, { items, directive, folded, pattern, kind, showDirective, isPmenu: true });
          return tok;
        });
      }
      if (hasEnum) {
        prepared = tlExpandGpEnums(prepared, (parsed, items, directive, showDirective, folded, srcLine) => {
          const tok = '%%TLENUM_' + (seq++) + '_ZZ%%';
          ph.set(tok, { parsed, items, directive, showDirective, folded, srcLine, isEnum: true });
          return tok;
        }, 0);
      }
      if (hasTermList) {
        prepared = tlExpandGpTermLists(prepared, (list, showCount, directive, folded, pattern, showDirective, onlyFenced) => {
          const tok = '%%TLTERM_' + (seq++) + '_ZZ%%';
          ph.set(tok, { list, showCount, directive, folded, pattern, showDirective, onlyFenced, isTermList: true });
          return tok;
        });
      }
      if (hasWhereuse) {
        prepared = tlExpandGpWhereuse(prepared, (term, hits, showCount, directive, folded, showDirective) => {
          const tok = '%%TLWHERE_' + (seq++) + '_ZZ%%';
          ph.set(tok, { term, hits, showCount, directive, folded, showDirective, isWhereuse: true, boxNo: ++_tlWhereuseBoxSeq });
          return tok;
        });
      }
      if (hasWhereuseName) {
        prepared = tlExpandGpWhereuseNames(prepared, (name, hits, showCount, directive, folded, showDirective) => {
          const tok = '%%TLWHEREN_' + (seq++) + '_ZZ%%';
          ph.set(tok, { name, hits, showCount, directive, folded, showDirective, isWhereuseName: true, boxNo: ++_tlWhereuseBoxSeq });
          return tok;
        });
      }
      if (hasWhereuseText) {
        prepared = tlExpandGpWhereuseTexts(prepared, (text, hits, showCount, directive, folded, showDirective) => {
          const tok = '%%TLWHERET_' + (seq++) + '_ZZ%%';
          ph.set(tok, { text, hits, showCount, directive, folded, showDirective, isWhereuseText: true, boxNo: ++_tlWhereuseBoxSeq });
          return tok;
        });
      }
      if (hasBreakdown) {
        prepared = tlExpandGpBreakdown(prepared, (tree, directive, showCount, folded, showDirective) => {
          const tok = '%%TLBRK_' + (seq++) + '_ZZ%%';
          ph.set(tok, { tree, directive, showCount, folded, showDirective, isBreakdown: true });
          return tok;
        });
      }
      if (hasLocate) {
        prepared = tlExpandGpLocates(prepared, (p) => {
          const tok = '%%GPLOC_' + (seq++) + '_ZZ%%';
          ph.set(tok, Object.assign({ isLocate: true }, p));
          return tok;
        });
      }
      let html = renderMarkdown(tlRenderNameRefs(tlRenderTermDefs(tlRenderNoteMarkersLines(prepared))));
      const whereuseHits = tlGpPassHits();
      // ★ 2026-12-22：必须「外层先、内层后」还原——嵌套 {include} 时递归先展开内层、
      //   内层占位符先登记进 ph，外层后登记；若按 Map 插入序还原，轮到内层时外层框尚未注入，
      //   html 里根本没有内层 token → 空转，之后该 token 随外层框正文裸露成 %%TLINC_n_ZZ%%。
      Array.from(ph).reverse().forEach(([tok, v]) => {
        const box = v.isLocate ? tlGpLocateChipHtml(v)
          : v.isBreakdown ? tlGpBreakdownBoxHtml(v.tree, v.directive, v.showCount, v.folded, v.showDirective)
          : v.isWhereuseText ? tlGpWhereuseBoxHtml(v.text, v.hits, v.showCount, v.directive, v.folded, v.showDirective, v.boxNo, 'TEXT')
          : v.isWhereuseName ? tlGpWhereuseBoxHtml(v.name, v.hits, v.showCount, v.directive, v.folded, v.showDirective, v.boxNo, 'NAME')
          : v.isWhereuse ? tlGpWhereuseBoxHtml(v.term, v.hits, v.showCount, v.directive, v.folded, v.showDirective, v.boxNo)
          : v.isPmenu ? tlGpPmenuBoxHtml(v.items, v.directive, v.folded, v.pattern, v.kind, v.showDirective)
          : v.isEnum ? tlGpEnumBoxHtml(v.parsed, v.items, v.directive, v.showDirective, v.folded, v.srcLine)
          : v.isMenu ? tlGpMenuBoxHtml(v.parsed, v.items, v.directive, v.showDirective, v.folded, v.srcLine, index)
          : v.isTermList ? tlGpTermListBoxHtml(v.list, v.showCount, v.directive, v.folded, v.pattern, v.showDirective, v.onlyFenced)
          : v.isList && v.kind === 'SCHEDULE' ? tlGpScheduleListBoxHtml(v.list, v.showCount, v.directive, v.folded, v.pattern, v.showDirective, v.onlySticky)
          : v.isList ? tlGpNameListBoxHtml(v.list, v.showCount, v.directive, v.folded, v.pattern, v.showDirective)
          : tlGpIncludeBoxHtml(v.raw, v.nm, v.showLabel, v.directive, v.showDirective, v.kind, v.folded, index, v.missing, v.date, v.headWord);
        if (v.isWhereuse || v.isWhereuseName || v.isWhereuseText) whereuseHits[v.boxNo] = v.hits;
        html = html.split(tok).join(box);
      });
      return tlRestoreMacroDefLines(tlMacroRestoreErrors(html, macroExp.errors), macroDefProtect.payloads);
    }
    // 独立 task 行里的 {include}：同样用占位符法在原文层展开、checkbox 行渲染后注入 box。
    //   （blocks.forEach 的 task 分支不走 tlRenderWithIncludes，需单独覆盖；gp 块内行已在 inner 链处理。）
    function tlTaskLineWithIncludes(line, index, uid, i, forceEditable, payloadSink, seqByLine) {
      tlGpPassNoteIndex(index);
      const macroDefProtect = tlProtectMacroDefLines(line);
      line = tlMacroShortNormalize(macroDefProtect.text);
      const seqOpts = seqByLine ? { seqByLine: seqByLine } : undefined;
      // 🆕 2026-12-15：与整篇链同口径——先展开 {macro} 再扫描，宏体交回既有解析器二次解析。
      if (TL_MACRO_RE_ANY.test(String(line == null ? '' : line)) && !index) index = tlCollectGpIncludeIndex();
      const macroExp = tlExpandMacros(line, TL_MACRO_RE_ANY.test(String(line == null ? '' : line)) ? tlCollectGpMacroTable() : new Map());
      line = tlListNameToMenuTokens(macroExp.text);
      const hasPicture = /\{include\s+picture\s*=/i.test(String(line));
      const hasSchedule = /\{include\s+(?:SCHEDULE|STICKY)\s*=/i.test(String(line));
      const hasList = TL_LIST_RE_ANY.test(String(line));
      const hasPmenu = TL_PMENU_RE_ANY.test(String(line));
      const hasTermList = TL_TERM_LIST_RE_ANY.test(String(line));
      const hasWhereuse = TL_WHEREUSE_RE_ANY.test(String(line));
      const hasWhereuseName = TL_WHEREUSE_NAME_RE_ANY.test(String(line));
      const hasWhereuseText = TL_WHEREUSE_TEXT_RE_ANY.test(String(line));
      const hasBreakdown = TL_BREAKDOWN_RE_ANY.test(String(line));
      const hasLocate = TL_LOCATE_RE_ANY.test(String(line));
      const hasEnum = TL_ENUM_RE_ANY.test(String(line));
      const hasMenu = tlScanMenuTokens(line).length > 0;
      if (!hasList && !hasPmenu && !hasEnum && !hasMenu && !hasTermList && !hasWhereuse && !hasWhereuseName && !hasWhereuseText && !hasBreakdown && !hasLocate && !/\{include\s/.test(String(line))) {
        return tlRestoreMacroDefLines(tlMacroRestoreErrors(tlTaskLineHtml(line, uid, i, forceEditable, seqOpts), macroExp.errors), macroDefProtect.payloads);
      }
      let seq = 0;
      const ph = new Map();
      let prepared = line;
      if (hasMenu) {
        prepared = tlExpandGpMenus(prepared, (parsed, items, directive, showDirective, folded, srcLine) => {
          const tok = '%%TLMENU_' + (seq++) + '_ZZ%%';
          ph.set(tok, { parsed, items, directive, showDirective, folded, srcLine, isMenu: true });
          return tok;
        }, index, i);
      }
      if ((index && index.size) || hasPicture || hasSchedule) {
        prepared = tlExpandGpIncludes(line, index, (raw, nm, showLabel, directive, showDirective, kind, folded, missing, date, headWord) => {
          const tok = '%%TLINC_' + (seq++) + '_ZZ%%';
          ph.set(tok, { raw, nm, showLabel, directive, showDirective, kind, folded, missing, date, headWord });
          return tok;
        });
      }
      if (hasList) {
        prepared = tlExpandGpLists(prepared, (list, showCount, directive, folded, pattern, showDirective, onlySticky, kind) => {
          const tok = '%%TLLST_' + (seq++) + '_ZZ%%';
          ph.set(tok, { list, showCount, directive, folded, pattern, showDirective, onlySticky, kind, isList: true });
          return tok;
        });
      }
      if (hasPmenu) {
        prepared = tlExpandGpPmenus(prepared, (items, directive, folded, pattern, kind, showDirective) => {
          const tok = '%%TLPMENU_' + (seq++) + '_ZZ%%';
          ph.set(tok, { items, directive, folded, pattern, kind, showDirective, isPmenu: true });
          return tok;
        });
      }
      if (hasEnum) {
        prepared = tlExpandGpEnums(prepared, (parsed, items, directive, showDirective, folded, srcLine) => {
          const tok = '%%TLENUM_' + (seq++) + '_ZZ%%';
          ph.set(tok, { parsed, items, directive, showDirective, folded, srcLine, isEnum: true });
          return tok;
        }, i);
      }
      if (hasTermList) {
        prepared = tlExpandGpTermLists(prepared, (list, showCount, directive, folded, pattern, showDirective, onlyFenced) => {
          const tok = '%%TLTERM_' + (seq++) + '_ZZ%%';
          ph.set(tok, { list, showCount, directive, folded, pattern, showDirective, onlyFenced, isTermList: true });
          return tok;
        });
      }
      if (hasWhereuse) {
        prepared = tlExpandGpWhereuse(prepared, (term, hits, showCount, directive, folded, showDirective) => {
          const tok = '%%TLWHERE_' + (seq++) + '_ZZ%%';
          ph.set(tok, { term, hits, showCount, directive, folded, showDirective, isWhereuse: true, boxNo: ++_tlWhereuseBoxSeq });
          return tok;
        });
      }
      if (hasWhereuseName) {
        prepared = tlExpandGpWhereuseNames(prepared, (name, hits, showCount, directive, folded, showDirective) => {
          const tok = '%%TLWHEREN_' + (seq++) + '_ZZ%%';
          ph.set(tok, { name, hits, showCount, directive, folded, showDirective, isWhereuseName: true, boxNo: ++_tlWhereuseBoxSeq });
          return tok;
        });
      }
      if (hasWhereuseText) {
        prepared = tlExpandGpWhereuseTexts(prepared, (text, hits, showCount, directive, folded, showDirective) => {
          const tok = '%%TLWHERET_' + (seq++) + '_ZZ%%';
          ph.set(tok, { text, hits, showCount, directive, folded, showDirective, isWhereuseText: true, boxNo: ++_tlWhereuseBoxSeq });
          return tok;
        });
      }
      if (hasBreakdown) {
        prepared = tlExpandGpBreakdown(prepared, (tree, directive, showCount, folded, showDirective) => {
          const tok = '%%TLBRK_' + (seq++) + '_ZZ%%';
          ph.set(tok, { tree, directive, showCount, folded, showDirective, isBreakdown: true });
          return tok;
        });
      }
      if (hasLocate) {
        prepared = tlExpandGpLocates(prepared, (p) => {
          const tok = '%%GPLOC_' + (seq++) + '_ZZ%%';
          ph.set(tok, Object.assign({ isLocate: true }, p));
          return tok;
        });
      }
      let html = tlTaskLineHtml(prepared, uid, i, forceEditable, seqOpts);
      const whereuseHits = tlGpPassHits();
      // ★ 2026-12-22：倒序还原（外层先、内层后），与 tlRenderWithIncludes 同口径，防嵌套 include 占位符裸露。
      Array.from(ph).reverse().forEach(([tok, v]) => {
        const box = v.isLocate ? tlGpLocateChipHtml(v)
          : v.isBreakdown ? tlGpBreakdownBoxHtml(v.tree, v.directive, v.showCount, v.folded, v.showDirective)
          : v.isWhereuseText ? tlGpWhereuseBoxHtml(v.text, v.hits, v.showCount, v.directive, v.folded, v.showDirective, v.boxNo, 'TEXT')
          : v.isWhereuseName ? tlGpWhereuseBoxHtml(v.name, v.hits, v.showCount, v.directive, v.folded, v.showDirective, v.boxNo, 'NAME')
          : v.isWhereuse ? tlGpWhereuseBoxHtml(v.term, v.hits, v.showCount, v.directive, v.folded, v.showDirective, v.boxNo)
          : v.isPmenu ? tlGpPmenuBoxHtml(v.items, v.directive, v.folded, v.pattern, v.kind, v.showDirective)
          : v.isEnum ? tlGpEnumBoxHtml(v.parsed, v.items, v.directive, v.showDirective, v.folded, v.srcLine)
          : v.isMenu ? tlGpMenuBoxHtml(v.parsed, v.items, v.directive, v.showDirective, v.folded, v.srcLine, index)
          : v.isTermList ? tlGpTermListBoxHtml(v.list, v.showCount, v.directive, v.folded, v.pattern, v.showDirective, v.onlyFenced)
          : v.isList && v.kind === 'SCHEDULE' ? tlGpScheduleListBoxHtml(v.list, v.showCount, v.directive, v.folded, v.pattern, v.showDirective, v.onlySticky)
          : v.isList ? tlGpNameListBoxHtml(v.list, v.showCount, v.directive, v.folded, v.pattern, v.showDirective)
          : tlGpIncludeBoxHtml(v.raw, v.nm, v.showLabel, v.directive, v.showDirective, v.kind, v.folded, index, v.missing, v.date, v.headWord);
        if (v.isWhereuse || v.isWhereuseName || v.isWhereuseText) whereuseHits[v.boxNo] = v.hits;
        html = html.split(tok).join(box);
      });
      // ★★ 隐藏 payload（data-gp-whereuse-hits / data-gp-include-bodies）里含全档案语料，
      //   corpus.lines 可能出现 `[[TERM]]` 原文字串。若把 payload 直接拼在这里，外层
      //   tlRenderTermDefs／tlRenderNameRefs 会把 JSON 里的 `[[…]]` 渲染成带真实双引号的 HTML，
      //   使 data 属性值在 `class="…"` 处提前闭合 → 后半段 JSON 泄出成可见正文（2026-11-29 实测）。
      //   修法：payload 改由 sink 收集，返回纯占位符；调用方在 termDefs/nameRefs/renderMarkdown
      //   全部结束之后再统一还原（payload 是数据，绝不经过任何 Markdown/胶囊渲染）。
      return tlRestoreMacroDefLines(tlMacroRestoreErrors(html, macroExp.errors), macroDefProtect.payloads);
    }
    // ========== 🆕 2026-11-30：{locate} 手动定位花刮号指令 ==========
    // 语义：把 combo button「手动定位」的三项设定写进花刮号，点击执行结果标示即按同一核心定位。
    //   参数：STICKY="日程名称"／DATE="YYYY-MM-DD"／LINE=N（1-based 备注正文行号）。参数名大小写不敏感；ROW= 仍兼容 LINE=。
    //   ⛔ 不写回文件；只复用 tlLocateByFields 的 record=true 联动链。
    const TL_LOCATE_RE_ANY = /\{locate\s+[^}]*\}/i;
    const TL_LOCATE_RE_ONE = /\{locate\s+[^}]*\}/gi;
    function tlLocateParam(s, keys) {
      const src = String(s == null ? '' : s);
      const names = (Array.isArray(keys) ? keys : [keys]).map((k) => String(k || '')).filter(Boolean).join('|');
      if (!names) return '';
      const m = src.match(new RegExp('(?:^|\\s)(?:' + names + ')\\s*=\\s*(?:"([^"\\n]*)"|\'([^\'\\n]*)\'|“([^”\\n]*)”|‘([^’\\n]*)’|([^\\s}]+))', 'i'));
      if (!m) return '';
      for (let i = 1; i < m.length; i += 1) if (m[i] != null) return String(m[i]).trim();
      return '';
    }
    function tlParseLocateToken(token) {
      const s = String(token == null ? '' : token);
      const lineRaw = tlLocateParam(s, ['LINE', 'ROW']);
      const line = /^\d+$/.test(lineRaw) ? +lineRaw : 0;
      // 🆕 2026-12-27：{locate NAME="X"} / {locate TERM="X"} → 定位具名围栏 / TERM 围栏群（与 list NAME/TERM 胶囊同链）。
      //   NAME/TERM 优先；旧 STICKY/SCHEDULE + DATE + LINE 三栏链原样保留。
      const nameRaw = tlLocateParam(s, ['NAME']);
      const termRaw = tlLocateParam(s, ['TERM']);
      const kind = nameRaw ? 'NAME' : (termRaw ? 'TERM' : '');
      // 🆕 2026-12-09：STICKY 与 SCHEDULE 通用（两种写法都认，取先出现者）。
      return {
        kind: kind, name: kind === 'NAME' ? nameRaw : termRaw,
        title: tlLocateParam(s, ['STICKY', 'SCHEDULE']), date: tlLocateParam(s, ['DATE']),
        line: line, directive: s
      };
    }
    function tlExpandGpLocates(text, renderInsert) {
      return String(text == null ? '' : text).replace(TL_LOCATE_RE_ONE, (m) => {
        const p = tlParseLocateToken(m);
        return String(renderInsert(p));
      });
    }
    function tlGpLocateChipHtml(p) {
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
          ' data-gp-locate-name="' + tlEscapeHtml(name) + '"' : '') +
        ' data-gp-locate-title="' + tlEscapeHtml(title) + '"' +
        ' data-gp-locate-date="' + tlEscapeHtml(date) + '"' +
        ' data-gp-locate-line="' + (line || '') + '"' +
        ' data-gp-locate-directive="' + tlEscapeHtml(directive) + '"' +
        ' title="' + (kind ? (kind === 'TERM' ? '定位到 TERM 围栏说明：' : '定位到具名围栏：') : '按手动定位逻辑定位：') + tlEscapeHtml(prefixText + label) + '">' +
        '\u2316 定位：' + (kind === 'TERM' ? '\u{1F4D6} ' : '') + braceHtml + tlEscapeHtml(label) + '</button>';
    }
    // ========== 🆕 2026-11-20：{list NAME} 列出「所有具名围栏」的名称清单 ==========
    // 语义：扫描全部行程中带 NAME="X" 的围栏（{gpJ|NAME="X"}…{/gpJ}），去重列出名称。
    //   · {gpJ} 无 NAME → 不算具名，不入清单（用户定义：关键在围栏 open 行有没有 NAME）。
    //   · 每个名称是可点击的 .gp-name-ref 胶囊 → 复用现有 tlJumpToGpName 跳转委托（多个同名会弹清单）。
    //   · 结果塞进与 include 同款 .gp-include-box 虚线框，复用 folded 默认折叠机制。
    //   属性：showCount=true 附「(N)」同名数量；folded=true/false 默认态（复用 data-gp-fold-default 三态）。
    // 🆕 2026-12-09：{list SCHEDULE} 与 {list STICKY} 通用（同一份日程清单）。
    const TL_LIST_RE_ANY = /\{list\s+(?:NAME|SCHEDULE|STICKY)\b[^}]*\}/i;
    const TL_LIST_RE_ONE = /\{list\s+(?:NAME|SCHEDULE|STICKY)\b[^}]*\}/gi;
    // 🆕 2026-12-09：日程清单「原文头字」——写回/重置时保留用户写法（SCHEDULE 或 STICKY）。
    //   优先读渲染时写下的 data-gp-list-head；旧 HTML 无该属性时回退看原文指令文字。
    function tlGpScheduleHeadWord(box, directiveText) {
      const attr = String((box && box.getAttribute && box.getAttribute('data-gp-list-head')) || '').toUpperCase();
      if (attr === 'STICKY' || attr === 'SCHEDULE') return attr;
      const src = directiveText != null ? String(directiveText)
        : String((((box && box.querySelector) ? box.querySelector('.gp-include-directive') : null) || {}).textContent || '');
      return /\{\s*list\s+STICKY\b/i.test(src) ? 'STICKY' : 'SCHEDULE';
    }
    function tlParseListToken(token, listKey) {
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
      // NAME/TERM="…"：万用字元查询（* 通配任意字符）。无该参数时为空＝列全部。名称类参数沿用混搭引号兼容口径。
      const pattern = readVal(s.match(new RegExp('(?:^|\\s)' + key + '\\s*=\\s*(?:"([^"\\n]*)"|\'([^\'\\n]*)\'|“([^”\\n]*)”|‘([^’\\n]*)’|([^\\s}]+))', 'i')));
      // 🆕 2026-11-22：{pmenu TERM all=true} → 列出全部术语（含只有 [[term]] 无围栏者），有围栏者带花刮号。
      // 🆕 2026-11-29：{list TERM onlyFenced=true} → 只列有 TERM= 围栏详细说明的术语。
      return { showCount: boolTri('showCount') === true, folded: boolTri('folded'), pattern,
        all: boolTri('all') === true, showDirective: boolTri('showDirective'),
        onlyFenced: boolTri('onlyFenced') === true, onlySticky: boolTri('onlySticky') === true,
        toMenu: boolTri('toMenu') === true };
    }
    // 万用字元匹配（list/pmenu 共用）：
    //   无 * → 完全符合；*便利贴* → 包含；*便利贴 → 结尾符合；便利贴* → 开头符合。
    //   多个 * → 片段按顺序命中；保留空片段作为头尾锚点；大小写不敏感；空 pattern＝不过滤。
    function tlGpNamePatternHit(name, pattern) {
      if (!pattern) return true;
      const hay = String(name == null ? '' : name).toLowerCase();
      const needle = String(pattern).toLowerCase();
      if (needle.indexOf('*') < 0) return hay === needle;
      const parts = needle.split('*');
      if (!parts.some((x) => x !== '')) return true;         // 只有 '*' → 全部命中
      let pos = 0;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (!part) continue;
        const at = hay.indexOf(part, pos);
        if (at < 0) return false;
        if (i === 0 && parts[0] !== '' && at !== 0) return false;  // 开头锚点
        pos = at + part.length;
      }
      // 最后一个片段非空 → 末次命中必须刚好结束于字串尾端（结尾锚点）。
      if (parts[parts.length - 1] !== '') return pos === hay.length;
      return true;
    }
    function tlGpSchedulePatternHit(title, date, src, pattern) {
      const q = String(pattern == null ? '' : pattern).trim();
      if (!q) return true;
      if (q.indexOf('*') >= 0) return tlGpNamePatternHit([title, date, src].join(' '), q);
      const needle = q.toLowerCase();
      return String(title || '').toLowerCase() === needle || String(date || '').toLowerCase() === needle ||
        String(src || '').toLowerCase() === needle;
    }
    // list/pmenu 命中 0 笔时仍写清楚讯息（⛔不要只留空的 ul/select 让人以为结果框坏了）
    function tlGpListMissingHtml(kind, pattern) {
      const label = kind === 'schedule' ? '日程' : (kind === 'term' ? '术语' : (kind === 'pmenu-term' ? '术语详细说明' : '围栏名称'));
      const p = pattern ? '「' + tlEscapeHtml(pattern) + '」' : '';
      return '<div class="gp-include-missing" role="status">找不到符合' + p + '的' + label + '：没有可显示的内容。</div>';
    }
    // 🆕 {gpG8}：list NAME/TERM 临时过滤——只切 li.hidden / 计数，⛔不写 .md、不写 store。
    function tlApplyListFilter(box, userKw, onlyFenced, onlySticky) {
      const list = box && box.querySelector ? box.querySelector('.gp-name-list') : null;
      if (!list || !list.children) return;
      // 🆕 当前指令驱动：临时输入框的 pattern 是唯一关键字条件；清空＝不按关键字收窄。
      //   ★ 2026-11-29：onlyFenced 是独立的第二道条件（只列有 TERM= 围栏详细说明者），
      //     靠 li 的 data-gp-has-fence 判断；与 pattern 取 AND。⛔不叠加 data-gp-list-pattern 硬底。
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
          ? tlGpSchedulePatternHit(li.getAttribute('data-list-item-name'), li.getAttribute('data-list-item-date'), li.getAttribute('data-list-item-src'), kw)
          : (!kw || tlGpNamePatternHit(nm, kw));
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
    // 按 pattern 过滤名称清单（返回新 Map，不改原清单）：每个 token 可能有不同查询，故在 expand 里逐个过滤。
    function tlFilterGpNameList(list, pattern) {
      if (!pattern) return list;
      const out = new Map();
      list.forEach((v, k) => { if (tlGpNamePatternHit(v.name, pattern)) out.set(k, v); });
      return out;
    }
    // 去重收集具名围栏名称：Map<lowercase, {name, count}>，按首次出现顺序（tlCollectGpNames 已按此返回）。
    function tlCollectGpNameList() {
      const out = new Map();
      const src = (typeof tlCollectGpNames === 'function') ? tlCollectGpNames() : new Map();
      src.forEach((arr, key) => {
        const nm = String((arr && arr[0] && arr[0].name) || '').trim();
        if (!nm) return;
        out.set(key, { name: nm, count: arr.length });
      });
      return out;
    }
    // 把清单渲染成虚线框：每个名称一个可点击胶囊（.gp-name-ref），folded 三态同 include。
    function tlGpNameListBoxHtml(list, showCount, directive, folded, pattern, showDirective) {
      // list/pmenu 省略 showDirective 时维持原行为（指令常显）；显式 false 才隐藏。
      const showDir = showDirective !== false;
      const entries = Array.from(list.values());
      const initCount = entries.filter((it) => tlGpNamePatternHit(it.name, pattern)).length;
      const isNameList = /\{\s*list\s+NAME\b/i.test(String(directive || ''));
      const toMenu = isNameList && tlParseListToken(directive, 'NAME').toMenu;
      const filterBar = '<div class="gp-list-filter-bar">' + tlGpFilterInputHtml('NAME', 'data-gp-temp-param="pattern" aria-label="临时关键字过滤" placeholder="输入关键字过滤（可用 * 通配，不写入文件）" value="' + tlEscapeHtml(pattern || '') + '"') +
        tlGpSchemaToggles('list:NAME', { showCount: !!showCount, toMenu: !!toMenu, showDirective: showDir, folded: !!folded }, isNameList ? null : ['toMenu']) +
        '<span class="gp-list-filter-count">' + initCount + '/' + entries.length + '</span></div>';
      const body = (initCount
        ? '<ul class="gp-name-list">' + entries.map((it) => {
            const cnt = ' <span class="gp-name-list-count"' + (showCount ? '' : ' hidden') + '>(' + it.count + ')</span>';
            const hide = tlGpNamePatternHit(it.name, pattern) ? '' : ' hidden';
            return '<li' + hide + ' data-list-item-name="' + tlEscapeHtml(it.name) + '"><span class="gp-name-ref" data-gp-name-ref="' + tlEscapeHtml(it.name) + '"' +
              ' title="跳转到围栏：' + tlEscapeHtml(it.name) + '"><span class="gp-brace-mark">{ }</span> ' + tlEscapeHtml(it.name) + '</span>' + cnt + '</li>';
          }).join('') + '</ul>'
        : tlGpListMissingHtml('name', pattern));
      const fold = tlGpFoldControlHtml(folded, showDir);
      const legend = '<legend class="gp-include-label">' + fold + '<span class="gp-include-badge is-name" title="具名围栏清单"><span class="gp-brace-mark">{ }</span></span>围栏名称清单 <span class="gp-name-list-total"' + (showCount ? '' : ' hidden') + '>' + initCount + '</span></legend>';
      const dirHtml = '<div class="gp-include-directive">' + tlEscapeHtml(tlGpMacroDisplayDirective(directive || '')) + '</div>' + tlGpExecDirectiveHtml(showDir, tlGpMacroDisplayDirective(directive || ''));
      return '<fieldset class="gp-include-box gp-name-list-box" data-gp-name-list="1"' +
        ' data-gp-list-pattern="' + tlEscapeHtml(pattern || '') + '">' + legend + dirHtml + tlGpDrawerHtml(filterBar, directive) + '<div class="gp-include-body">' + body + '</div></fieldset>';
    }
    // ★ 2026-12-30：只读已缓存的 VIEW 投影贴，绝不在 {list}/{include} 渲染中同步跑自定义 VIEW 规则现算（~8.2s）。
    function tlCachedViewRefs() {
      try {
        const list = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
        const fp = tlStickyRefsFingerprint(list);
        const rulesKey = JSON.stringify([tlCustomViewRules, tlBuiltinViewRule]);
        const vKey = fp + '||' + rulesKey;
        const refs = (_tlViewRefsCache && _tlViewRefsCacheKey === vKey) ? _tlViewRefsCache : [];
        window.gpViewCatalogCache = refs;
        return refs;
      } catch (_) { return []; }
    }
    function tlCollectGpScheduleList() {
      const events = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
      const counts = new Map(), positions = new Map(), rows = [];
      (events || []).forEach((ev) => {
        if (!ev || !ev.uid || !String(ev.title || '').trim() || !String(ev.date || '')) return;
        const title = String(ev.title || '').replace(/<\/?[A-Za-z][^>]*>/g, '').replace(/^\s*#{1,6}\s+/, '').trim();
        const date = String(ev.date || '');
        if (!title) return;
        const key = title.toLowerCase() + '\u0000' + date;
        const stickyCount = Math.max(0, parseInt(ev.sticky, 10) || 0);
        const isTempSticky = typeof tlIsTempSticky === 'function' && tlIsTempSticky(ev.uid);
        const row = { uid: String(ev.uid), title, date, src: String(ev.src || ''),
          sticky: stickyCount || (isTempSticky ? 1 : 0), duplicateKey: key };
        rows.push(row);
        counts.set(key, (counts.get(key) || 0) + 1);
      });
      const S = window.GpDirectiveSchema || {};
      if (typeof S.appendViewScheduleRows === 'function') {
        S.appendViewScheduleRows(rows, tlCachedViewRefs(), null, counts);
      }
      // ★ 2026-12-29：同名分组 + 组内日期降序（排序后再算同名同日第 N/M 项，编号与显示顺序一致）。
      const sorted = (window.GpDirectiveSchema && typeof window.GpDirectiveSchema.sortScheduleRows === 'function')
        ? window.GpDirectiveSchema.sortScheduleRows(rows) : rows;
      sorted.forEach((row) => {
        row.ordinal = (positions.get(row.duplicateKey) || 0) + 1;
        positions.set(row.duplicateKey, row.ordinal);
        row.duplicateCount = counts.get(row.duplicateKey) || 1;
      });
      return sorted;
    }
    function tlGpScheduleListBoxHtml(rows, showCount, directive, folded, pattern, showDirective, onlySticky) {
      const showDir = showDirective !== false;
      const headWord = tlGpScheduleHeadWord(null, directive);
      const toMenu = tlParseListToken(directive, headWord).toMenu === true;
      const visibleCount = rows.filter((it) => tlGpSchedulePatternHit(it.title, it.isView ? 'VIEW' : it.date, it.src, pattern) && (!onlySticky || it.sticky > 0)).length;
      const menuItems = toMenu ? tlGpScheduleMenuItems(rows, pattern, onlySticky) : null;
      const filterBar = '<div class="gp-list-filter-bar">' + tlGpFilterInputHtml('SCHEDULE', 'data-gp-temp-param="pattern" aria-label="临时关键字过滤" placeholder="输入名称、日期或来源过滤（可用 * 通配）" value="' + tlEscapeHtml(pattern || '') + '"') +
        tlGpSchemaToggles('list:SCHEDULE', { onlySticky: onlySticky, showCount: showCount, toMenu: !!toMenu, showDirective: showDir, folded: !!folded }) +
        '<span class="gp-list-filter-count">' + (toMenu ? menuItems.length : visibleCount) + '/' + rows.length + '</span></div>';
      let scheduleItemNo = 0;
      const S = window.GpDirectiveSchema || {};
      const body = toMenu ? tlGpScheduleMenuBodyHtml(menuItems) : (rows.length ? '<ul class="gp-name-list gp-schedule-list">' + rows.map((it) => {
        const label = (typeof S.scheduleRowLabel === 'function') ? S.scheduleRowLabel(it) : (it.title + ' · ' + it.date);
        const hitDate = it.isView ? 'VIEW' : it.date;
        const hidden = !tlGpSchedulePatternHit(it.title, hitDate, it.src, pattern) || (onlySticky && !it.sticky);
        const seq = hidden ? '' : (++scheduleItemNo) + '.';
        const attrs = (typeof S.scheduleRowAttrs === 'function') ? S.scheduleRowAttrs(it, tlEscapeHtml)
          : (' data-gp-schedule-uid="' + tlEscapeHtml(it.uid) + '"');
        const ref = '<button type="button" class="gp-schedule-ref"' + attrs +
          ' title="' + (it.isView ? '开启对应 VIEW 便利贴并定位' : (it.sticky ? '开启对应便利贴并定位' : '询问是否临时设为便利贴并定位')) + '">' +
          tlEscapeHtml(label) + '</button>';
        const count = it.duplicateCount > 1 ? ' <span class="gp-name-list-count"' + (showCount ? '' : ' hidden') + '>' +
          (it.isView ? '(同名 VIEW ' + it.duplicateCount + ' 项)' : '(同名同日 ' + it.duplicateCount + ' 项)') + '</span>' : '';
        const sticky = it.sticky ? ' <span class="gp-schedule-sticky">' + (it.isView ? 'VIEW 便利贴' : '便利贴') +
          (showCount ? ' ×' + it.sticky : '') + '</span>' : '';
        return '<li' + (hidden ? ' hidden' : '') + ' data-list-item-name="' + tlEscapeHtml(it.title) + '" data-list-item-date="' + tlEscapeHtml(it.date) + '" data-list-item-src="' + tlEscapeHtml(it.src) + '" data-list-filter-text="' + tlEscapeHtml(it.title + ' ' + hitDate + ' ' + it.src) + '" data-gp-has-sticky="' + (it.sticky ? '1' : '0') + '"><span class="gp-schedule-seq">' + seq + '</span>' + ref + count + sticky + '</li>';
      }).join('') + '</ul>' : tlGpListMissingHtml('schedule', pattern));
      const fold = tlGpFoldControlHtml(folded, showDir);
      const legend = '<legend class="gp-include-label">' + fold + '<span class="gp-include-badge is-name"><span class="gp-brace-mark">{ }</span></span>' +
        (toMenu ? '选单指令' : '日程清单') + ' <span class="gp-name-list-total"' + ((toMenu || showCount) ? '' : ' hidden') + '>' +
        (toMenu ? menuItems.length : visibleCount) + '</span></legend>';
      const dirHtml = '<div class="gp-include-directive">' + tlEscapeHtml(tlGpMacroDisplayDirective(directive || '')) + '</div>' + tlGpExecDirectiveHtml(showDir, tlGpMacroDisplayDirective(directive || ''));
      const attrs = toMenu
        ? ' gp-pmenu-box gp-menu-box" data-gp-list-as-menu="1" data-gp-menu="1"' +
          ' data-gp-menu-items="' + tlEscapeHtml(JSON.stringify(menuItems.map((it) => ({ label: it.label, quote: it.quote, directive: it.directive })))) + '"' +
          ' data-gp-menu-key="' + tlEscapeHtml(String(directive || '')) + '"'
        : '"';
      return '<fieldset class="gp-include-box gp-name-list-box gp-schedule-list-box' + attrs +
        ' data-gp-name-list="1" data-gp-schedule-list="1" data-gp-list-head="' + headWord + '">' +
        legend + dirHtml + tlGpDrawerHtml(filterBar, directive) + '<div class="gp-include-body">' + body + '</div></fieldset>';
    }
    // 占位符法展开 {list NAME}：与 include 共用 %%TLINC_n_ZZ%% 序列但独立 ph 项（带 isList 标记）。
    function tlExpandGpLists(text, renderInsert) {
      const src = String(text == null ? '' : text);
      if (!TL_LIST_RE_ANY.test(src)) return src;
      const all = tlCollectGpNameList();
      return src.replace(TL_LIST_RE_ONE, (m) => {
        const p = tlParseListToken(m);
        if (/\{list\s+(?:SCHEDULE|STICKY)\b/i.test(m)) {
          return renderInsert(tlCollectGpScheduleList(), p.showCount, m, p.folded, p.pattern, p.showDirective, p.onlySticky, 'SCHEDULE');
        }
        return renderInsert(all, p.showCount, m, p.folded, p.pattern, p.showDirective);
      });
    }
    // 🆕 2026-12-25：{list NAME=... toMenu=true} 包装成 {menu ...}（每个命中具名围栏＝一个 include 选项）。
    //   ★ 默认不转！仅显式 toMenu=true（属性或属性调整抽屉勾选）才转；原文⛔不改。
    //   改写后直接复用既有 menu 引擎（选项 chip、data-content、右键定位/独立窗体、全部关闭徽标）。
    //   · 仅 NAME 清单；SCHEDULE/STICKY、TERM 与 {menu} 内层 {list} 维持原行为。
    //   · 0 命中 → 保留原 {list NAME} 以显示「找不到符合…」提示框。
    //   · 按用户定案只保留 showDirective / folded，showCount/emoji/emojiOpen/Caption 不搬。
    function tlMenuQuoteName(s) {
      const str = String(s == null ? '' : s);
      const qs = ['"', "'", '\u201C', '\u2018'];
      for (let i = 0; i < qs.length; i++) {
        const q = qs[i];
        if (str.indexOf(q) < 0) return q + str + (q === '\u201C' ? '\u201D' : q === '\u2018' ? '\u2019' : q);
      }
      return null;
    }
    function tlScanListNameTokens(text) {
      const s = String(text == null ? '' : text);
      const head = /\{\s*list\s+NAME\b/i;
      const menuSpans = (typeof tlScanMenuTokens === 'function' ? tlScanMenuTokens(s) : [])
        .map((t) => [t.index, t.end]);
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
    function tlListNameToMenuTokens(text) {
      const s = String(text == null ? '' : text);
      const tokens = tlScanListNameTokens(s);
      if (!tokens.length) return s;
      const all = tlCollectGpNameList();
      let out = s;
      for (let k = tokens.length - 1; k >= 0; k--) {
        const t = tokens[k];
        const p = tlParseListToken(t.token, 'NAME');
        if (!p.toMenu) continue;
        const names = Array.from(tlFilterGpNameList(all, p.pattern).values())
          .map((it) => it.name).filter(Boolean);
        if (!names.length) continue;
        const parts = [];
        let bad = false;
        for (let i = 0; i < names.length; i++) {
          const q = tlMenuQuoteName(names[i]);
          if (!q) { bad = true; break; }
          parts.push(q + '={include NAME=' + q + '}');
        }
        if (bad) continue;
        const showDir = p.showDirective === false ? 'false' : 'true';
        const folded = p.folded === true ? 'true' : 'false';
        // ★ 把原 {list ... toMenu=true} 原文编码带进生成的 menu token：
        //   让结果框的「文本中的指令 / 当前指令 / 保存设定」仍以 list 为准（⛔不显示成生成的 menu）。
        out = out.slice(0, t.index) + '{menu ' + parts.join(' ') +
          ' showDirective=' + showDir + ' folded=' + folded +
          ' gpListSource="' + encodeURIComponent(t.token) + '" }' + out.slice(t.end);
      }
      return out;
    }
    // ========== 🆕 2026-11-21：{pmenu NAME} 围栏内容弹出式选单 ==========
    // 语义与 {list NAME} 同：NAME 万用字元过滤具名围栏；差别是清单换成 <select> 弹层，
    //   选中某个名称后在该虚线框内显示该围栏小事件群的内容（同名多个合并显示）。
    // ★ 复用了 list 的 parse / 万用字元命中，⛔不要另写一套引号/通配规则。
    // 🆕 2026-11-22：正则通用化，{pmenu NAME} 与 {pmenu TERM} 都进同一条链；kind 由 token 头部判断。
    const TL_PMENU_RE_ANY = /\{pmenu\s+(?:NAME|TERM)\b[^}]*\}/i;
    const TL_PMENU_RE_ONE = /\{pmenu\s+(?:NAME|TERM)\b[^}]*\}/gi;
    // ★ 2026-12-27：pmenu / enum 选项正文的「单层 include 展开」。
    //   复用 tlExpandGpIncludes 的同口径解析（SCHEDULE/TERM/picture/环检测全继承），
    //   仅把选项正文（含 MD 表格单元格）里的 {include} 展开成结果框；⛔不让结果框正文
    //   再跑完整 pmenu/enum 递归链——文档说明表格 <pre> 里的示例指令会让启动期
    //   HTML 体积按选项宽度爆炸（真实档案实测 119.7MB / 4,512 框 → 14.8MB / 475 框）。
    function tlRenderGpBodyShallowHtml(raw) {
      const src = String(raw == null ? '' : raw);
      const index = (_tlGpPass && _tlGpPass.index) ||
        (typeof window !== 'undefined' && window.tlGpDrawerIndex) ||
        (typeof tlCollectGpIncludeIndex === 'function' ? tlCollectGpIncludeIndex() : new Map());
      const ph = new Map();
      let seq = 0;
      const prepared = tlExpandGpIncludes(src, index,
        (sub, nm, showLabel, directive, showDirective, kind, folded, missing, date, headWord) => {
          const tok = '%%TLINC_' + (seq++) + '_ZZ%%';
          ph.set(tok, { sub, nm, showLabel, directive, showDirective, kind, folded, missing, date, headWord });
          return tok;
        });
      // ph 按内层→外层插入：先生成内层 box，再把内层 box 拼进外层 box 正文（防占位符裸露）。
      const boxOf = new Map();
      ph.forEach((v, tok) => {
        let body = v.sub;
        boxOf.forEach((innerHtml, innerTok) => {
          if (body.indexOf(innerTok) >= 0) body = body.split(innerTok).join(innerHtml);
        });
        const saved = _tlIncludeBodyDepth;
        // box 正文走纯文本层：_d>=3 保护源码指令，进入 *GpIncludeTextBodyHtml 后 _d=4 → 不再展开。
        _tlIncludeBodyDepth = 3;
        let box;
        try {
          box = tlGpIncludeBoxHtml(body, v.nm, v.showLabel, v.directive, v.showDirective, v.kind, v.folded, index, v.missing, v.date, v.headWord);
        } finally { _tlIncludeBodyDepth = saved; }
        boxOf.set(tok, box);
      });
      let html = tlGpIncludeTextBodyPlainHtml(prepared);
      Array.from(ph).reverse().forEach(([tok]) => { html = html.split(tok).join(boxOf.get(tok)); });
      return html;
    }
    // 把围栏正文预渲染成只读 HTML：checkbox/setext/术语/名称引用与 include 框同口径，
    //   MD 表格单元格里的 {include} 也展开成结果框，但不递归展开嵌套选单。
    function tlRenderGpBodyHtml(raw) {
      let html = tlRenderGpBodyShallowHtml(raw);
      if (/^<p>[\s\S]*<\/p>$/.test(html) && !/<\/p>\s*<p>/.test(html) && !/<ul[\s>]/.test(html) && !/<ol[\s>]/.test(html)) {
        html = html.replace(/^<p>([\s\S]*?)<\/p>\s*$/, '$1').trim();
      }
      return html;
    }
    // 扫描符合 pattern 的围栏，按名称去重（小写键）并收集正文；同名多处合并，避免菜单出现同名重复项。
    //   🆕 2026-11-22：kind='TERM' 时按围栏 TERM= 属性建项（{pmenu TERM}），与 NAME 共用扫描/通配。
    //   🆕 2026-11-22 all=true：额外并入「只有 [[term]] 没有围栏」的术语，显示术语资讯；有围栏者标 hasFence。
    function tlCollectGpPmenuItems(pattern, kind, all) {
      const useTerm = String(kind || '').toUpperCase() === 'TERM';
      const out = new Map();
      const list = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
      list.forEach((ev) => {
        if (!ev || !ev.notes) return;
        const lines = String(ev.notes).replace(/\r\n/g, '\n').split('\n');
        const scan = (typeof tlGpFenceScan === 'function') ? tlGpFenceScan(lines) : { ranges: [] };
        (scan.ranges || []).forEach((r) => {
          const nm = String((useTerm ? r.termName : r.name) || '').trim();
          if (!nm || !tlGpNamePatternHit(nm, pattern)) return;
          const key = nm.toLowerCase();
          const body = lines.slice((+r.start || 0) + 1, +r.end || 0).join('\n').trim();
          const hit = out.get(key);
          if (hit) { hit.parts.push(body); hit.hasFence = true; }
          else out.set(key, { name: nm, parts: [body], hasFence: true });
        });
      });
      // all=true：把 tlCollectTerms() 的全部术语并进来；已有围栏说明者保留其正文，无者显示术语资讯。
      if (all === true && useTerm && typeof tlCollectTerms === 'function') {
        tlCollectTerms().forEach((t) => {
          const nm = String((t && t.term) || '').trim();
          if (!nm || !tlGpNamePatternHit(nm, pattern)) return;
          const key = nm.toLowerCase();
          if (out.has(key)) { const hit = out.get(key); hit.hasFence = hit.hasFence || !!(t.hasFence); return; }
          out.set(key, { name: nm, parts: [tlTermInfoBody(t)], hasFence: false });
        });
      }
      return Array.from(out.values()).map((it) => ({
        name: it.name,
        body: it.parts.filter((x) => x !== '').join('\n\n'),
        hasFence: it.hasFence === true
      }));
    }
    // 术语资讯正文（无围栏详细说明时选中显示）：释义 / 领域 / 首发 / 父阶，逐行列出，缺失的栏位跳过。
    function tlTermInfoBody(t) {
      const lines = [];
      if (t && t.def) lines.push('释义：' + t.def);
      if (t && t.domain) lines.push('领域：' + t.domain);
      if (t && t.release) lines.push('首发：' + t.release);
      if (t && t.parent) lines.push('父阶：' + t.parent);
      return lines.length ? lines.join('\n') : '（此术语尚未填写释义或说明）';
    }
    function tlGpPmenuBoxHtml(items, directive, folded, pattern, kind, showDirective) {
      const showDir = showDirective !== false;
      // 🆕 2026-11-22：kind='TERM'（{pmenu TERM}）区分徽标/文案；默认 NAME 保持原样。
      const useTerm = String(kind || '').toUpperCase() === 'TERM';
      // all 从 directive 解析（调用链未传 all，避免改动 4 处注入点；与 tlParseListToken 同口径）。
      const all = /(?:^|\s)all\s*=\s*(?:"true"|'true'|true|"on"|'on'|on|"1"|'1'|\b1\b)/i.test(String(directive || ''));
      const badge = useTerm
        ? '<span class="gp-include-badge is-term" title="术语内容弹出式选单">\u{1F4D6}</span>'
        : '<span class="gp-include-badge is-name" title="围栏内容弹出式选单"><span class="gp-brace-mark">{ }</span></span>';
      const selLabel = useTerm ? '选择术语' : '选择围栏名称';
      // ★ data-content 存「已渲染 HTML」并做属性转义；选择时直接写回 .gp-pmenu-content，
      //   避免渲染后再跨窗口找来源事件（桌面主窗/便利贴/VIEW 三端口径一致）。
      // 🆕 2026-11-22：临时参数调整——预存全量候选 + 指令 pattern 初始过滤；⛔不改 .md、不写 store。
      //   需与主窗/便利贴/共享引擎口径一致（四端 DOM 结构相同，委派才能通用）。
      const rawItems = (typeof tlCollectGpPmenuItems === 'function')
        ? tlCollectGpPmenuItems('', kind, true)
        : (typeof tlCollectGpTermList === 'function'
          ? Array.from(tlCollectGpTermList('').values()).map((t, i) => ({ name: t.name, body: '', hasFence: !!t.hasFence }))
          : items.slice());
      // 测试桩/旧注入可能传入额外项；并入但不覆盖真实扫描结果，避免临时候选丢失。
      const seen = new Set(rawItems.map((it) => String((it && it.name) || '').toLowerCase()));
      (Array.isArray(items) ? items : []).forEach((it) => {
        const nm = String((it && it.name) || '').toLowerCase();
        if (!nm || seen.has(nm)) return;
        rawItems.push(it); seen.add(nm);
      });
      const opts = rawItems.map((it, i) => {
        const brace = (useTerm && it.hasFence) ? '{ } ' : '';
        const prefix = useTerm ? '\u{1F4D6} ' : '{ } ';
        const navAttr = (it.hasFence || !useTerm) ? ' data-nav-name="' + tlEscapeHtml(it.name) + '"' : '';
        // ★ 初始仍按指令 pattern + all 隐藏；选项本体保留全量候选供临时过滤，⛔不改 .md。
        const passBase = tlGpNamePatternHit(it.name, pattern);
        const hide = (!passBase || (useTerm && !all && !it.hasFence)) ? ' hidden' : '';
        return '<option value="' + i + '" data-gp-lazy="1"' +
          ' data-gp-lazy-kind="' + (useTerm ? 'TERM' : 'NAME') + '" data-gp-lazy-name="' + tlEscapeHtml(it.name) + '"' +
          ' data-item-name="' + tlEscapeHtml(it.name) + '"' +
          ' data-fence="' + (it.hasFence ? '1' : '0') + '"' + navAttr + hide + '>' + prefix + brace + tlEscapeHtml(it.name) + '</option>';
      }).join('');
      const initCount = rawItems.filter((it) => (!useTerm || all || it.hasFence) && tlGpNamePatternHit(it.name, pattern)).length;
      const filterBar = '<div class="gp-pmenu-filter-bar">' + tlGpFilterInputHtml(useTerm ? 'TERM' : 'NAME', 'data-gp-temp-param="pattern" aria-label="临时关键字过滤" placeholder="输入关键字过滤（可用 * 通配，不写入文件）" value="' + tlEscapeHtml(pattern || '') + '"', 'gp-pmenu-filter-input') +
        (useTerm ? '<label class="gp-pmenu-all-toggle" title="临时显示没有围栏说明的术语"><input type="checkbox" class="gp-pmenu-all-cb" data-gp-temp-param="all"' + (all ? ' checked' : '') + '>全部</label>' : '') +
        tlGpSchemaToggles(useTerm ? 'pmenu:TERM' : 'pmenu:NAME', { showDirective: showDir, folded: !!folded }) +
        '<span class="gp-pmenu-filter-count">' + initCount + '/' + rawItems.length + '</span></div>';
      const body = (initCount
        ? '<div class="gp-pmenu-nav-row"><select class="gp-pmenu-select" aria-label="' + selLabel + '"><option value="">请选择' + selLabel + '…</option>' + opts + '</select>' +
          '<button type="button" class="gp-pmenu-nav-btn" hidden title="跳转到该围栏小事件群">定位</button>' +
          '<button type="button" class="gp-pmenu-win-btn" hidden title="以独立窗体显示该选项内容">独立窗</button></div>' +
          '<div class="gp-pmenu-content">选择上方菜单项目以显示围栏小事件群的内容</div>'
        : tlGpListMissingHtml(useTerm ? 'pmenu-term' : 'name', pattern));
      const fold = tlGpFoldControlHtml(folded, showDir);
      const legend = '<legend class="gp-include-label">' + fold + badge +
        (useTerm ? '术语内容选单' : '围栏内容选单') + ' <span class="gp-name-list-total">' + initCount + '</span></legend>';
      const dirHtml = '<div class="gp-include-directive">' + tlEscapeHtml(tlGpMacroDisplayDirective(directive || '')) + '</div>' + tlGpExecDirectiveHtml(showDir, tlGpMacroDisplayDirective(directive || ''));
      // ★ popup menu 与选中结果共用同一个虚线结果框（用户 2026-11-21 更正）。
      return '<fieldset class="gp-include-box gp-pmenu-box" data-gp-pmenu="1"' + (useTerm ? ' data-gp-pmenu-kind="TERM"' : '') +
        ' data-gp-pmenu-pattern="' + tlEscapeHtml(pattern || '') + '" data-gp-pmenu-all="' + (all ? '1' : '0') + '">' + legend + dirHtml + tlGpDrawerHtml(filterBar, directive) +
        '<div class="gp-include-body">' + body + '</div></fieldset>';
    }
    function tlExpandGpPmenus(text, renderInsert) {
      const src = String(text == null ? '' : text);
      if (!TL_PMENU_RE_ANY.test(src)) return src;
      return src.replace(TL_PMENU_RE_ONE, (m) => {
        // 🆕 kind 由 token 头部关键字判断（⛔不用 m 里是否含 'TERM' 字符串：pattern 值里也可能有 TERM）
        const kind = /\{\s*pmenu\s+TERM\b/i.test(m) ? 'TERM' : 'NAME';
        const p = tlParseListToken(m, kind);
        // 🆕 当前指令驱动：先收集全部，再由临时 pattern 决定显隐；⛔不在收集阶段用原指令硬过滤。
        return renderInsert(tlCollectGpPmenuItems('', kind, p.all), m, p.folded, p.pattern, kind, p.showDirective);
      });
    }
    // 🆕 {gpG8}：临时参数过滤——只切 option.hidden / 计数，⛔不写 .md、不写 pmenuSelectState。
    function tlApplyPmenuFilter(box, userKw) {
      const sel = box && box.querySelector ? box.querySelector('.gp-pmenu-select') : null;
      if (!sel || !sel.options) return;
      // 🆕 当前指令驱动：临时 pattern 是唯一过滤条件；清空＝列出全部。
      const allCb = box.querySelector ? box.querySelector('.gp-pmenu-all-cb') : null;
      const allOn = !!(allCb && allCb.checked);
      const kw = String(userKw == null ? '' : userKw).trim();
      let shown = 0, total = 0;
      for (let i = 0; i < sel.options.length; i++) {
        const opt = sel.options[i];
        if (!opt.value) continue;
        total++;
        const nm = String(opt.getAttribute('data-item-name') || '');
        const fence = opt.getAttribute('data-fence') === '1';
        const visible = (!kw || tlGpNamePatternHit(nm, kw)) &&
          (allOn || fence || box.getAttribute('data-gp-pmenu-kind') !== 'TERM');
        opt.hidden = !visible;
        if (visible) shown++;
      }
      const cnt = box.querySelector ? box.querySelector('.gp-pmenu-filter-count') : null;
      if (cnt) cnt.textContent = shown + '/' + total;
      const cur = sel.selectedOptions && sel.selectedOptions[0];
      const out = box.querySelector ? box.querySelector('.gp-pmenu-content') : null;
      if (cur && cur.hidden && out) {
        out.innerHTML = '选择上方菜单项目以显示围栏小事件群的内容';
        const navBtn = box.querySelector('.gp-pmenu-nav-btn:not(.gp-pmenu-win-btn)');
        if (navBtn) {
          navBtn.hidden = true;
          navBtn.removeAttribute('data-nav-name');
        }
        const winBtn = box.querySelector('.gp-pmenu-win-btn');
        if (winBtn) {
          winBtn.hidden = true;
          winBtn.removeAttribute('data-win-name');
        }
      }
    }
    // 弹层只装一次；所有 .gp-pmenu-box 共用同一个委派（动态注入的 HTML 也能作用）。
    function tlGpPmenuInstall() {
      // ★ 定位按钮委托必须挂在 __gpPmenuBound 早退之前：index.html 里 view-sticky-rules.js
      //   先于本档载入，已占用 __gpPmenuBound → 本函数后半段（change 委派）不会执行
      //   （同 include 折叠委托历史教训）。用独立 flag 保证 click 只挂一次。
      if (typeof window !== 'undefined' && !window.__tlPmenuNavBound) {
        window.__tlPmenuNavBound = true;
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          document.addEventListener('click', (e) => {
            const btn = e.target && e.target.closest && e.target.closest('.gp-pmenu-nav-btn');
            if (!btn || btn.hidden) return;
            // 🆕 2026-12-09：{enum} 日程项的「定位」钮带 gp-locate-go，交给 {locate} 定位链，⛔不当名称/术语跳转。
            if (btn.classList.contains('gp-locate-go')) return;
            const box = typeof btn.closest === 'function' ? btn.closest('.gp-pmenu-box') : null;
            const name = String(btn.getAttribute('data-nav-name') || '').trim();
            if (!box || !name) return;
            e.preventDefault();
            e.stopPropagation();
            // ★ 与便利贴窗同口径：enum 的种类在按钮 data-nav-kind，pmenu 的种类在结果框 data-gp-pmenu-kind。
            const navKind = String(btn.getAttribute('data-gp-pmenu-kind') || btn.getAttribute('data-nav-kind') ||
              (box && box.getAttribute('data-gp-pmenu-kind') || ''));
            const isTerm = navKind.toUpperCase() === 'TERM';
            const evCard = typeof btn.closest === 'function' ? btn.closest('.ev-item') : null;
            const uid = (evCard && evCard.getAttribute('data-uid')) ||
              (btn.closest('[data-uid]') && btn.closest('[data-uid]').getAttribute('data-uid')) || '';
            const titleEl = evCard && evCard.querySelector('.ev-title');
            const label = '主窗' + (titleEl && titleEl.textContent.trim()
              ? '「' + titleEl.textContent.trim().slice(0, 24) + '」' : '');
            tlGpReturnPrepare('main', '', 0, { label: label, uid: uid, localUnit: tlRefLocalUnit(btn), locate: tlLocateFromRef(btn) });
            if (isTerm) tlJumpToGpTerm(name); else tlJumpToGpName(name);
          });
        }
      }
      if (typeof window !== 'undefined' && window.__gpPmenuBound) return;
      if (typeof window !== 'undefined') window.__gpPmenuBound = true;
      if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
      document.addEventListener('change', (e) => {
        const cb = e.target && typeof e.target.getAttribute === 'function' && e.target.getAttribute('data-gp-temp-param') ? e.target : null;
        if (cb) {
          const b = typeof cb.closest === 'function' ? cb.closest('.gp-include-box') : null;
          if (b && cb.closest('.gp-param-drawer')) return;
          if (b) tlApplyGpParams(b, tlCollectGpTempParams(b));
          return;
        }
        const sel = e.target && e.target.classList && e.target.classList.contains('gp-pmenu-select') ? e.target : null;
        if (!sel) return;
        const box = typeof sel.closest === 'function' ? sel.closest('.gp-pmenu-box') : null;
        const out = box && box.querySelector ? box.querySelector('.gp-pmenu-content') : null;
        if (!out) return;
        const opt = sel.selectedOptions && sel.selectedOptions[0];
        if (opt && opt.value) window.gpLazyFill(opt, out, '选择上方菜单项目以显示围栏小事件群的内容');
        else out.innerHTML = '选择上方菜单项目以显示围栏小事件群的内容';
        // ★ 定位／独立窗两颗按钮与选中项同源：同步显隐＋目标名称（翻页回填走同一口径）。
        const navBtn = box && box.querySelector ? box.querySelector('.gp-pmenu-nav-btn:not(.gp-pmenu-win-btn)') : null;
        if (navBtn) {
          const navName = (opt && typeof opt.getAttribute === 'function') ? String(opt.getAttribute('data-nav-name') || '') : '';
          navBtn.hidden = !navName;
          if (navName) navBtn.setAttribute('data-nav-name', navName);
          else navBtn.removeAttribute('data-nav-name');
        }
        const winBtn = box && box.querySelector ? box.querySelector('.gp-pmenu-win-btn') : null;
        if (winBtn) {
          const winName = (opt && typeof opt.getAttribute === 'function') ? String(opt.getAttribute('data-item-name') || '') : '';
          const hasSel = !!(opt && opt.value);
          winBtn.hidden = !hasSel || !winName;
          if (winName && hasSel) winBtn.setAttribute('data-win-name', winName);
          else winBtn.removeAttribute('data-win-name');
        }
      });
      document.addEventListener('input', (e) => {
        const t = e.target;
        if (!t || typeof t.getAttribute !== 'function' || !t.getAttribute('data-gp-temp-param')) return;
        const box = typeof t.closest === 'function' ? t.closest('.gp-include-box') : null;
        if (box && t.closest('.gp-param-drawer')) return;
        if (box) tlApplyGpParams(box, tlCollectGpTempParams(box));
      });
    }
    tlGpPmenuInstall();
    // ========== 🆕 2026-12-04：{enum TERM="X",NAME="Y" …} 主动列举选单 ==========
    // 语义：与 {pmenu} 共用「候选池 + 结果框 + 委托」，差别在 pmenu 靠 pattern 检索围栏生成选单，
    //   enum 则按指令里主动列举的顺序成项。TERM 项取 tlCollectGpPmenuItems('','TERM',true)（含术语资讯），
    //   NAME 项取 ('','NAME',true)（具名围栏正文）；⛔不再自己扫一遍行程。
    // 参数：layout=vertical|horizontal（默认 vertical）；action=show|jump（默认 show）；
    //   showDirective/folded 沿用全项目口径。
    const TL_ENUM_RE_ANY = /\{enum\b[^}]*\}/i;
    const TL_ENUM_RE_ONE = /\{enum\b[^}]*\}/gi;

    // ========== 🆕 2026-12-10：{menu} 横式选单（点选项 → 执行该花刮号指令） ==========
    // 写法：{menu "插入"={include NAME="..." ...} "查找"={whereuse NAME="..." ...} "清单"={list NAME ...} }
    // ★ 内层是完整花刮号指令（含嵌套 }），⛔不可用 /\{menu[^}]*\}/ —— 会在内层第一个 } 截断。
    //   这里用「引号感知 + 花括号配对」的扫描器找整颗 token，再逐项解析 标签=指令。
    const TL_MENU_HEAD_RE = /\{\s*menu\b/i;
    // 找 text 里所有顶层 {menu ...} token（跳过引号内的括号），返回 [{token,index,end}]
    function tlScanMenuTokens(text) {
      const s = String(text == null ? '' : text);
      const out = [];
      let from = 0;
      for (;;) {
        const m = TL_MENU_HEAD_RE.exec(s.slice(from));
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
    // ★ 2026-12-31：递归扫描所有 {menu ...}（含嵌套在另一颗 {menu} 里的内层指令），
    //   供属性调整写回精确定位内层 token；tlScanMenuTokens 只给最外层，嵌套写回会误报「原文指令已变动」。
    function tlScanMenuTokensNested(text) {
      const s = String(text == null ? '' : text);
      function scan(from, limit) {
        const out = [];
        let pos = from;
        for (;;) {
          const m = TL_MENU_HEAD_RE.exec(s.slice(pos, limit));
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
    // 解析单颗 {menu ...}：items=[{label, quote, directive}] + showDirective/folded
    function tlParseMenuToken(token) {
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
          if (p < body.length) p++;                       // 吃掉右引号
          quote = body.slice(qStart, p);
        } else if (c === '{') {                            // 也接受 {插入}={...}（花刮号包标签）
          const qStart = p;
          const end = body.indexOf('}', p + 1);
          if (end < 0) break;
          label = body.slice(p + 1, end).trim();
          p = end + 1;
          quote = body.slice(qStart, p);
        }
        while (p < body.length && /\s/.test(body[p])) p++;
        if (body[p] !== '=') break;                        // 标签后必须接 ={指令}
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

    // 展开 {menu}：整颗 token 换成占位符；每一项的内层指令用同一条 tlRenderWithIncludes 就地展开，
    //   ★ 结果 HTML 存进 items[].html → 生成 chip 的 data-content，便利贴窗只收 HTML（D-free）也能完整显示。
    function tlExpandGpMenus(text, renderInsert, index, baseLine) {
      const tokens = tlScanMenuTokens(text);
      if (!tokens.length) return text;
      const base = Number.isFinite(+baseLine) ? +baseLine : 0;
      let out = String(text);
      // 从后往前替换，避免 offset 漂移
      for (let k = tokens.length - 1; k >= 0; k--) {
        const t = tokens[k];
        const parsed = tlParseMenuToken(t.token);
        const items = (parsed.items || []).map((it) => ({
          kind: 'MENU', name: it.label, quote: it.quote, directive: it.directive, html: '', hasNav: false
        }));
        const srcLine = base + out.slice(0, t.index).split('\n').length - 1;
        const box = renderInsert(parsed, items, t.token, parsed.showDirective !== false, parsed.folded, srcLine);
        out = out.slice(0, t.index) + box + out.slice(t.end);
      }
      return out;
    }
    // ★★ 2026-12-10 真正根因：{menu} 常跨行写在 checkbox 子事件里，而 tlRenderNotes 是按「块」渲染的
    //   （task 只拿 lines[b.start]，后续行是 para）。若在块内展开，第一块只有 `{menu "插入"=`，扫不到整颗 token，
    //   内层指令就被下一块各自渲染掉。改为「分块前先保护整颗 token」：占位符保留原 token 的换行数，
    //   行号/分块结构不变；渲染完成后再统一注入 menu 框。
    function tlProtectMenuTokensForNotes(raw, index) {
      const src = String(raw == null ? '' : raw);
      // ★ 2026-12-23：宏定义行里的 {menu …} 只作文本展示，不能被保护成菜单框（否则还原后露出占位符或结果框）。
      const tokens = tlScanMenuTokens(src).filter((t) => !tlIsMacroDefLineAt(src, t.index));
      if (!tokens.length) return { text: src, boxes: [] };
      const boxes = [];
      let out = '', pos = 0;
      tokens.forEach((t, n) => {
        out += src.slice(pos, t.index);
        const parsed = tlParseMenuToken(t.token);
        const items = (parsed.items || []).map((it) => ({
          kind: 'MENU', name: it.label, quote: it.quote, directive: it.directive, html: '', hasNav: false
        }));
        const srcLine = src.slice(0, t.index).split('\n').length - 1;
        boxes.push(tlGpMenuBoxHtml(parsed, items, t.token, parsed.showDirective !== false, parsed.folded, srcLine, index));
        const newlines = (t.token.match(/\n/g) || []).length;
        out += '%%TLMENUPROT_' + n + '_ZZ%%' + (newlines ? '\n'.repeat(newlines) : '');
        pos = t.end;
      });
      out += src.slice(pos);
      return { text: out, boxes: boxes };
    }
    // 🆕 2026-12-10：menu 属性抽屉里的「菜单项编辑器」——列表＋行内改标签＋开子窗体改指令＋删除＋加入。
    function tlGpMenuItemsEditorHtml(specs) {
      const arr = Array.isArray(specs) ? specs : [];
      const rows = arr.map((it, i) => {
        const label = String((it && it.label) || '');
        const dir = String((it && it.directive) || '');
        const oneLine = dir.replace(/\s+/g, ' ').trim();
        return '<li class="gp-menu-item-row" data-gp-menu-idx="' + i + '">' +
          '<input type="text" class="gp-menu-item-label" data-gp-menu-label="' + i + '" value="' + tlEscapeHtml(label) + '" placeholder="菜单项标签" spellcheck="false" autocomplete="off">' +
          '<code class="gp-menu-item-dir" title="' + tlEscapeHtml(dir) + '">' + tlEscapeHtml(oneLine.length > 46 ? oneLine.slice(0, 46) + '…' : oneLine) + '</code>' +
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
    // 从 box 的 data-gp-menu-items 重建整颗 {menu ...} 原文（编辑后写回用）。
    function tlGpMenuBuildDirective(box, showDir, folded) {
      let specs = [];
      try { specs = JSON.parse(String(box.getAttribute('data-gp-menu-items') || '[]')); } catch (_) { specs = []; }
      const parts = (Array.isArray(specs) ? specs : []).map((it) => {
        const label = String((it && it.label) || '');
        const quote = String((it && it.quote) || ('"' + label + '"'));
        const dir = String((it && it.directive) || '');
        return quote + '=' + dir;
      });
      return '{menu ' + parts.join(' ') +
        ' showDirective=' + (showDir ? 'true' : 'false') +
        ' folded=' + (folded ? 'true' : 'false') + ' }';
    }
    // menu 结果框：横式 chips（复用 .gp-enum-chips.is-menu CSS），每项带 data-menu-idx + data-menu-directive。
    function tlGpMenuBoxHtml(parsed, items, directive, showDirective, folded, srcLine, index) {
      const arr = Array.isArray(items) ? items : [];
      const showDir = showDirective !== false;
      const spec = JSON.stringify(arr.map((it) => ({ label: it.name, quote: it.quote, directive: it.directive })))
        .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      const badge = '<span class="gp-include-badge is-name" title="选单项再执行指令">{ }</span>';
      const fold = tlGpFoldControlHtml(folded, showDir);
      const legend = '<legend class="gp-include-label">' + fold + badge + '选单指令 <span class="gp-name-list-total">' + arr.length + '</span></legend>';
      const dirHtml = '<div class="gp-include-directive">' + tlEscapeHtml(tlGpMacroDisplayDirective(directive || '')) + '</div>' + tlGpExecDirectiveHtml(showDir, tlGpMacroDisplayDirective(directive || ''));
      // ★ 2026-12-24：行首「全部关闭」徽标（⛔不带 gp-menu-chip，避免被 ordinal 计数与选中回填误认）
      const closeChip = '<button type="button" class="gp-menu-close-chip" data-gp-menu-close="1"' +
        ' title="全部关闭（折叠显示结果）" aria-label="全部关闭">✕</button>';
      const chips = closeChip + arr.map((it, i) => '<button type="button" class="gp-menu-chip" data-menu-idx="' + i + '"' +
        ' data-gp-lazy="1"' +
        ' data-menu-directive="' + tlEscapeHtml(it.directive || '') + '"' + tlGpChipTypeAttr(it.directive) +
        '>' + tlEscapeHtml(it.name || '') + '</button>').join('');
      const filterBar = '<div class="gp-list-filter-bar">' +
        tlGpSchemaToggles('menu', { showDirective: showDir, folded: !!folded }) +
        '<span class="gp-list-filter-count">' + arr.length + ' 项</span></div>' +
        tlGpMenuItemsEditorHtml(arr.map((it) => ({ label: it.name, quote: it.quote, directive: it.directive })));
      // ★ 加 gp-pmenu-box：主进程 applyPmenuSelectToHtml / 便利贴 noteRestorePmenuSelection 的 ordinal 口径都按它数。
      //   data-gp-menu-key 供 tl/cal 模块级「本次运行内保持」记忆使用（重启即清）。
      const menuHtml = '<fieldset class="gp-include-box gp-pmenu-box gp-menu-box" data-gp-menu="1" data-gp-menu-items="' + spec + '"' +
        ' data-gp-menu-key="' + tlEscapeHtml(String(directive || '')) + '"' +
        (Number.isFinite(+srcLine) ? ' data-gp-src-line="' + (+srcLine) + '"' : '') + '>' + legend + dirHtml +
        tlGpDrawerHtml(filterBar, directive) +
        '<div class="gp-include-body"><div class="gp-enum-chips is-menu gp-menu-chips">' + chips + '</div>' +
        '<div class="gp-menu-content"></div></div></fieldset>';
      return tlGpListAsMenuDecorate(menuHtml, directive, srcLine);
    }
    // ★ 2026-12-25：{list NAME ... toMenu=true} 渲染期生成的 menu 框保留「原 list 指令」身份：
    //   「文本中的指令 / 当前指令 / 保存设定」都以原 {list ...} 为准，抽屉仍是 list 参数栏（含 toMenu 勾选）。
    function tlGpListAsMenuDecorate(menuHtml, directive, srcLine) {
      const enc = String(directive || '').match(/\bgpListSource="([^"]*)"/i);
      if (!enc) return menuHtml;
      let listToken;
      try { listToken = decodeURIComponent(enc[1]); } catch (_) { return menuHtml; }
      const p = tlParseListToken(listToken, 'NAME');
      const listHtml = tlGpNameListBoxHtml(tlCollectGpNameList(), p.showCount, listToken, p.folded, p.pattern, p.showDirective);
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

    function tlParseEnumToken(token) {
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
    function tlBuildEnumItems(parsed) {
      const list = (parsed && Array.isArray(parsed.items)) ? parsed.items : [];
      const pools = {
        TERM: (typeof tlCollectGpPmenuItems === 'function') ? tlCollectGpPmenuItems('', 'TERM', true) : [],
        NAME: (typeof tlCollectGpPmenuItems === 'function') ? tlCollectGpPmenuItems('', 'NAME', true) : []
      };
      const maps = {};
      Object.keys(pools).forEach((k) => {
        maps[k] = new Map();
        (Array.isArray(pools[k]) ? pools[k] : []).forEach((it) => {
          const nm = String((it && it.name) || '').trim().toLowerCase();
          if (nm && !maps[k].has(nm)) maps[k].set(nm, it);
        });
      });
      // 🆕 2026-12-09：STICKY/SCHEDULE 项目走日程数据源（与 {list SCHEDULE} 同一份），内容＝该日程备注。
      const schedRows = (typeof tlCollectGpScheduleList === 'function') ? tlCollectGpScheduleList() : [];
      const events = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
      // 🆕 2026-12-29：{enum} 支持万用字元（与 {list NAME="*便利贴*"} 同口径走 tlGpNamePatternHit）。
      //   按指令内 spec 顺序逐项展开，同 kind+name+date 去重；⛔原始通配 spec 仍存 data-gp-enum-items／写回原文。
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
            const ev = (row && !row.isView) ? (events || []).find((x) => x && String(x.uid || '') === String(row.uid)) : null;
            const found = !!row;
            const notes = row && row.isView ? String(row.notes || '') : (ev ? String(ev.notes || '') : '');
            const body = found
              ? (notes || ('日程「' + row.title + '」· ' + (row.isView ? 'VIEW' : row.date) + '（没有备注内容）'))
              : '找不到日程「' + tlEscapeHtml(name) + '」' + (date ? '（DATE=' + tlEscapeHtml(date) + '）' : '') + '对应的内容。';
            return { kind: kind, name: row ? String(row.title) : name,
              date: date || (row ? String(row.date || '') : ''),
              line: line, uid: row ? String(row.uid) : '',
              viewKey: row && row.isView ? String(row.viewKey || row.uid) : '',
              body: body, hasFence: false, found: found, hasNav: found };
          };
          if (name.indexOf('*') >= 0) {
            const rows = schedRows.filter((r) => tlGpNamePatternHit(String(r.title || ''), name) &&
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
            tlGpNamePatternHit(String((it && it.name) || ''), name));
          if (hits.length) {
            hits.forEach((hit) => push(buildItem(String(hit.name), String((hit && hit.body) || ''), !!(hit && hit.hasFence), true)));
          } else {
            push(buildItem(name, '找不到' + (kind === 'TERM' ? '术语「' : '具名围栏「') + tlEscapeHtml(name) + '」对应的内容。', false, false));
          }
          return;
        }
        const hit = (maps[kind] || maps.NAME).get(name.toLowerCase());
        const found = !!hit;
        const hasFence = !!(hit && hit.hasFence);
        const body = found
          ? String((hit && hit.body) || '')
          : '找不到' + (kind === 'TERM' ? '术语「' : '具名围栏「') + tlEscapeHtml(name) + '」对应的内容。';
        push(buildItem(name, body, hasFence, found));
      });
      return out;
    }
    function tlEnumBodyHtml(items, layout, action) {
      const arr = Array.isArray(items) ? items : [];
      // 🆕 2026-12-09：日程项目（STICKY/SCHEDULE）前缀用日程徽标 📅，⛔不带花刮号 { } 徽标。
      const isSched = (it) => it && (it.kind === 'STICKY' || it.kind === 'SCHEDULE');
      const attr = (it) => {
        const nav = it.hasNav ? ' data-nav-name="' + tlEscapeHtml(it.name) + '"' : '';
        const sched = isSched(it)
          ? ' data-nav-date="' + tlEscapeHtml(it.date || '') + '" data-nav-line="' + (it.line || 1) + '"' +
            (it.viewKey ? ' data-gp-view-key="' + tlEscapeHtml(it.viewKey) + '"' : '') : '';
        return ' data-gp-lazy="1" data-item-name="' + tlEscapeHtml(it.name) + '"' +
          ' data-nav-kind="' + tlEscapeHtml(it.kind) + '"' + nav + sched;
      };
      const label = (it) => isSched(it) ? '\u{1F4C5} ' + tlEscapeHtml(it.name)
        : (it.kind === 'TERM' ? '\u{1F4D6} ' : '') + '{ } ' + tlEscapeHtml(it.name);
      const chipLabel = (it) => isSched(it) ? '\u{1F4C5} ' + tlEscapeHtml(it.name)
        : (it.kind === 'TERM' ? '\u{1F4D6} ' : '') + '<span class="gp-brace-mark">{ }</span>' + tlEscapeHtml(it.name);
      // 隐藏的「定位」按钮恒输出（三端同口径）：横式 chips 也要有，否则 action=jump 点选无反应。
      const navBtn = '<button type="button" class="gp-pmenu-nav-btn gp-enum-nav-btn" hidden title="跳转到该内容位置">定位</button>';
      let menu;
      // ★ 2026-12-26：横排 chips（horizontal/menu）行首加「全部关闭」胶囊（与 {menu} 选单指令同口径）。
      //   vertical（下拉框）不加——它不是 chips 行。
      //   点 ✕ → 清选中态＋清空内容区＋清本次运行内保持的选择记忆（见下方 click 委托）。
      //   ⛔不带 gp-menu-chip（避免被 {menu} 的 ordinal 计数/选中回填误认），用 .gp-menu-close-chip。
      const closeChip = '<button type="button" class="gp-menu-close-chip" data-gp-menu-close="1"' +
        ' title="全部关闭（折叠显示结果）" aria-label="全部关闭">✕</button>';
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
    //   ⛔新增列的控件一律不带 data-gp-temp-param：临时参数会被收进 tlCollectGpTempParams／便利贴 noteGpParamWrite，
    //     写进主进程缓存反而污染翻页后的重绘。真值只存在 data-gp-enum-items（组字与保存设定都读它）。
    function tlGpEnumItemsEditorHtml(specs) {
      const arr = Array.isArray(specs) ? specs : [];
      const kindLabel = (k) => k === 'TERM' ? '\u{1F4D6} 术语' : (k === 'NAME' ? '{ } 围栏名称' : '\u{1F4C5} 日程');
      const rows = arr.map((it, i) => {
        const k = String((it && it.kind) || 'NAME').toUpperCase();
        const sched = k === 'STICKY' || k === 'SCHEDULE';
        return '<li class="gp-enum-item-row" data-gp-enum-idx="' + i + '">' +
          '<span class="gp-enum-item-kind">' + tlEscapeHtml(kindLabel(k)) + '</span>' +
          '<span class="gp-enum-item-name">' + tlEscapeHtml(String((it && it.name) || '')) + '</span>' +
          (sched ? '<span class="gp-enum-item-meta">' + tlEscapeHtml(String((it && it.date) || '（未填日期）')) +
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
    // 名称下拉按类型分池：TERM/NAME → 围栏/术语清单；STICKY/SCHEDULE → 日程清单（与 {locate} 同一份候选）。
    function tlGpEnumNameCandidates(kind, partial) {
      const k = String(kind || 'TERM').toUpperCase();
      if (k === 'STICKY' || k === 'SCHEDULE') {
        return (typeof tlGpLocateNameCandidates === 'function') ? tlGpLocateNameCandidates(partial) : [];
      }
      const items = (typeof tlCollectGpPmenuItems === 'function') ? tlCollectGpPmenuItems('', k, true) : [];
      const needle = String(partial || '').trim().toLowerCase();
      const seen = Object.create(null);
      const out = [];
      (Array.isArray(items) ? items : []).forEach((it) => {
        const nm = String((it && it.name) || '').trim();
        if (!nm || seen[nm]) return;
        if (needle && nm.toLowerCase().indexOf(needle) < 0) return;
        seen[nm] = true;
        out.push(nm);
      });
      return out;
    }
    // TERM/NAME 只回填名称（⛔不碰日期栏）；日程项改用 tlGpShowLocateNamePicks（名称＋日期一起带入）。
    function tlGpShowEnumNamePicks(panel, nameInput, names) {
      const old = panel.querySelector('.gp-return-name-picks');
      if (old) old.remove();
      const box = document.createElement('div');
      box.className = 'gp-return-name-picks';
      const head = document.createElement('div');
      head.className = 'gp-return-name-picks-head';
      head.textContent = '找到 ' + names.length + ' 笔名称，请选择：';
      box.appendChild(head);
      names.forEach((nm) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'gp-return-name-pick';
        b.setAttribute('data-name', nm);
        const t = document.createElement('span');
        t.className = 'gp-return-name-pick-title';
        t.textContent = nm;
        b.appendChild(t);
        b.addEventListener('click', (e) => {
          e.preventDefault(); e.stopPropagation();
          nameInput.value = nm;
          if (box.parentNode) box.parentNode.removeChild(box);
        });
        box.appendChild(b);
      });
      panel.appendChild(box);
    }
    function tlGpEnumBoxHtml(parsed, items, directive, showDirective, folded, srcLine) {
      const showDir = showDirective !== false;
      const layout = (parsed && parsed.layout) || 'vertical';
      const action = (parsed && parsed.action) || 'show';
      const spec = JSON.stringify((parsed && parsed.items) || []).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      const badge = '<span class="gp-include-badge is-name" title="主动列举选单"><span class="gp-brace-mark">{ }</span></span>';
      const fold = tlGpFoldControlHtml(folded, showDir);
      const legend = '<legend class="gp-include-label">' + fold + badge + '枚举选单 <span class="gp-name-list-total">' + ((items || []).length) + '</span></legend>';
      const dirHtml = '<div class="gp-include-directive">' + tlEscapeHtml(tlGpMacroDisplayDirective(directive || '')) + '</div>' + tlGpExecDirectiveHtml(showDir, tlGpMacroDisplayDirective(directive || ''));
      const filterBar = '<div class="gp-list-filter-bar">' +
        '<label class="gp-temp-name"><span>排列</span><select data-gp-temp-param="layout"><option value="vertical"' + (layout === 'vertical' ? ' selected' : '') + '>直式</option><option value="horizontal"' + (layout === 'horizontal' ? ' selected' : '') + '>横式</option><option value="menu"' + (layout === 'menu' ? ' selected' : '') + '>滑动菜单</option></select></label>' +
        '<label class="gp-temp-name"><span>点选</span><select data-gp-temp-param="action"><option value="show"' + (action === 'show' ? ' selected' : '') + '>输出结果</option><option value="jump"' + (action === 'jump' ? ' selected' : '') + '>跳转定位</option></select></label>' +
        tlGpSchemaToggles('enum', { showDirective: showDir, folded: !!folded }) +
        '<span class="gp-list-filter-count">' + ((items || []).length) + '/' + ((items || []).length) + '</span></div>' +
        // 🆕 2026-12-09：枚举项目编辑器（可加入／删除；名称下拉按类型分池，日程项点选连日期一起带入）。
        tlGpEnumItemsEditorHtml((parsed && parsed.items) || []);
      return '<fieldset class="gp-include-box gp-pmenu-box gp-enum-box" data-gp-enum="1" data-gp-enum-layout="' + tlEscapeHtml(layout) +
        '" data-gp-enum-action="' + tlEscapeHtml(action) + '" data-gp-enum-items="' + spec + '"' +
        (Number.isFinite(+srcLine) ? ' data-gp-src-line="' + (+srcLine) + '"' : '') + '>' + legend + dirHtml +
        tlGpDrawerHtml(filterBar, directive) + '<div class="gp-include-body">' + tlEnumBodyHtml(items, layout, action) + '</div></fieldset>';
    }
    function tlGpEnumRerender(box, parsed) {
      if (!box) return;
      const items = tlBuildEnumItems(parsed);
      const layout = parsed.layout || 'vertical';
      const action = parsed.action || 'show';
      box.setAttribute('data-gp-enum-layout', layout);
      box.setAttribute('data-gp-enum-action', action);
      // 🆕 2026-12-09：项目真值也要跟着写回——加入/删除/原文初始化都靠它组字与「保存设定」。
      //   ⛔旧版只在建框时写一次，改了项目却没同步 attr 会让「当前指令」与保存内容停在旧值。
      let specs = null;
      if (parsed && Array.isArray(parsed.items)) {
        specs = parsed.items;
        box.setAttribute('data-gp-enum-items', JSON.stringify(specs));
      } else {
        try { specs = JSON.parse(String(box.getAttribute('data-gp-enum-items') || '[]')); } catch (_) { specs = []; }
      }
      const body = box.querySelector ? box.querySelector('.gp-include-body') : null;
      if (body) body.innerHTML = tlEnumBodyHtml(items, layout, action);
      const editor = box.querySelector ? box.querySelector('.gp-enum-items-editor') : null;
      if (editor && editor.outerHTML !== undefined) editor.outerHTML = tlGpEnumItemsEditorHtml(specs);
      const cnt = box.querySelector ? box.querySelector('.gp-list-filter-count') : null;
      if (cnt) cnt.textContent = items.length + '/' + items.length;
      const total = box.querySelector ? box.querySelector('.gp-name-list-total') : null;
      if (total) total.textContent = String(items.length);
      tlGpDrawerSync(box);
      // 🆕 2026-12-09：重绘后把本次运行的选中项静默回填（⛔不触发 action=jump 的跳转）。
      box.removeAttribute('data-gp-enum-restored');
      tlEnumRestore(box);
    }
    function tlEnumJump(box, kind, name, ref) {
      const k = String(kind || 'NAME').toUpperCase();
      if (!name) return;
      const evCard = ref && ref.closest ? (ref.closest('.ev-item') || ref.closest('[data-uid]')) : null;
      const uid = (evCard && evCard.getAttribute('data-uid')) || '';
      const titleEl = evCard && evCard.querySelector ? evCard.querySelector('.ev-title') : null;
      const label = '主窗' + (titleEl && titleEl.textContent.trim() ? '「' + titleEl.textContent.trim().slice(0, 24) + '」' : '');
      tlGpReturnPrepare('main', '', 0, { label: label, uid: uid, localUnit: ref ? tlRefLocalUnit(ref) : null, locate: ref ? tlLocateFromRef(ref) : null });
      if (k === 'TERM') tlJumpToGpTerm(name); else tlJumpToGpName(name);
    }
    // 🆕 2026-12-09：{enum} 选中项「本次运行内保持、重启才清」。
    //   主窗没有便利贴那种主进程 store（pmenuSelectState），改用模块级 Map：
    //   key＝事件 uid ＋ 指令原文（重绘后两者都不变），值＝选中项序号（''＝未选择）。
    //   ★ 与便利贴窗同语义：只存内存，退出应用自动清。
    const tlEnumSelectMemory = new Map();
    let tlEnumApplyRef = null;
    function tlEnumMemKey(box) {
      if (!box || !box.querySelector) return '';
      const dirEl = box.querySelector('.gp-include-directive');
      const dir = dirEl ? String(dirEl.textContent || '').trim() : '';
      const card = box.closest ? (box.closest('[data-uid]') || box.closest('.ev-item')) : null;
      const uid = (card && card.getAttribute && card.getAttribute('data-uid')) || '';
      // ★ uid 与指令文字都拿不到时必须给空 key（⛔不可返回 '\u0000' —— 那种框会共用同一个 key 互相串记忆）。
      if (!uid && !dir) return '';
      return uid + '\u0000' + dir;
    }
    function tlEnumRemember(box, index) {
      const key = tlEnumMemKey(box);
      if (!key) return;
      const v = String(index == null ? '' : index);
      if (v) tlEnumSelectMemory.set(key, v); else tlEnumSelectMemory.delete(key);
    }
    function tlEnumRestore(box) {
      if (!box || !box.querySelector || box.getAttribute('data-gp-enum-restored') === '1') return;
      const want = tlEnumSelectMemory.get(tlEnumMemKey(box));
      if (!want) return;
      const ref = box.querySelector('.gp-enum-chip[data-enum-idx="' + want + '"]') ||
        box.querySelector('.gp-enum-select option[value="' + want + '"]');
      if (!ref) return;
      box.setAttribute('data-gp-enum-restored', '1');
      if (ref.tagName === 'OPTION' && ref.parentElement) {
        try { ref.parentElement.value = want; } catch (_) { /* 选不中就维持未选态 */ }
      }
      if (typeof tlEnumApplyRef === 'function') {
        try { tlEnumApplyRef(box, ref, { restore: true }); } catch (_) { /* 回填失败维持未选态 */ }
      }
    }
    function tlEnumRestoreAll(root) {
      const scope = root && root.querySelectorAll ? root : document;
      if (!scope || !scope.querySelectorAll) return;
      const boxes = scope.querySelectorAll('.gp-enum-box') || [];
      Array.prototype.forEach.call(boxes, (b) => tlEnumRestore(b));
    }
    function tlGpEnumInstall() {
      // 🆕 2026-12-09：抽屉「枚举项目编辑器」的加入／删除／名称下拉委托。
      //   ★ 与结果框的 navBtn/select/chip 委托分开绑（window.__tlEnumEditBound），避免互相干扰。
      if (typeof window !== 'undefined' && !window.__tlEnumEditBound) {
        window.__tlEnumEditBound = true;
        const readSpecs = (box) => {
          let specs = [];
          try { specs = JSON.parse(String(box.getAttribute('data-gp-enum-items') || '[]')); } catch (_) { specs = []; }
          return Array.isArray(specs) ? specs : [];
        };
        const commit = (box, specs) => {
          box.setAttribute('data-gp-enum-items', JSON.stringify(specs));
          tlGpEnumRerender(box, {
            items: specs,
            layout: String(box.getAttribute('data-gp-enum-layout') || 'vertical'),
            action: String(box.getAttribute('data-gp-enum-action') || 'show')
          });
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
        const openPicks = (wrap) => {
          const sel = wrap.querySelector('.gp-enum-add-kind');
          const nameEl = wrap.querySelector('.gp-enum-add-name');
          const dateEl = wrap.querySelector('.gp-enum-add-date');
          const field = wrap.querySelector('.gp-return-name-field');
          if (!sel || !nameEl || !field) return;
          const k = String(sel.value || 'TERM').toUpperCase();
          if (k === 'STICKY' || k === 'SCHEDULE') {
            const cands = tlGpEnumNameCandidates(k, nameEl.value);
            if (!cands.length) { showToast('找不到符合的日程名称', 'danger'); return; }
            // ★ 与 {locate} 同一套候选窗：点选会把「名称＋日期」一起回填（用户要求）。
            tlGpShowLocateNamePicks(field, nameEl, dateEl, cands);
            return;
          }
          const names = tlGpEnumNameCandidates(k, nameEl.value);
          if (!names.length) { showToast('找不到符合的' + (k === 'TERM' ? '术语' : '围栏名称'), 'danger'); return; }
          tlGpShowEnumNamePicks(field, nameEl, names);
        };
        document.addEventListener('click', (e) => {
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
            if (!name) { showToast('请先填名称（或从 ▼ 清单挑一个）', 'danger'); if (nameEl) nameEl.focus(); return; }
            const sched = k === 'STICKY' || k === 'SCHEDULE';
            const date = String((dateEl && dateEl.value) || '').trim();
            if (sched && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
              showToast('日程项目的日期请填 YYYY-MM-DD（从 ▼ 清单挑会自动带入）', 'danger');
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
          const sel = e.target && e.target.classList && e.target.classList.contains('gp-enum-add-kind') ? e.target : null;
          if (sel) syncKind(sel);
        });
        document.addEventListener('dblclick', (e) => {
          const t = e.target && e.target.classList && e.target.classList.contains('gp-enum-add-name') ? e.target : null;
          if (!t) return;
          const wrap = t.closest ? t.closest('.gp-enum-item-add') : null;
          if (wrap) openPicks(wrap);
        });
      }
      if (typeof window !== 'undefined' && !window.__tlEnumNavBound) {
        window.__tlEnumNavBound = true;
        document.addEventListener('click', (e) => {
          const btn = e.target && e.target.closest && e.target.closest('.gp-enum-nav-btn');
          if (!btn || btn.hidden) return;
          // 🆕 2026-12-09：日程项的「定位」钮带 gp-locate-go，交给既有 {locate} 委托，⛔不双跳。
          if (btn.classList.contains('gp-locate-go')) return;
          const box = btn.closest('.gp-enum-box');
          const name = String(btn.getAttribute('data-nav-name') || '').trim();
          if (!box || !name) return;
          e.preventDefault(); e.stopPropagation();
          tlEnumJump(box, btn.getAttribute('data-nav-kind'), name, btn);
        });
      }
      if (typeof window !== 'undefined' && window.__tlEnumBound) return;
      if (typeof window !== 'undefined') window.__tlEnumBound = true;
      if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
      const apply = (box, ref, opts) => {
        if (!box || !ref) return;
        // 🆕 2026-12-09：选中胶囊描边 —— 选中态只留在当前这一颗（class 与 data 标记双写，CSS 两者都认）。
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
        // 🆕 2026-12-09：opts.restore=true ＝ 重绘后的「静默回填」——只补内容与定位钮，
        //   ⛔不可再触发 action=jump 的跳转（否则重绘回来会自己跳走）。
        const restore = !!(opts && opts.restore);
        const action = String(box.getAttribute('data-gp-enum-action') || 'show');
        const name = String(ref.getAttribute('data-nav-name') || '').trim();
        const kind = String(ref.getAttribute('data-nav-kind') || 'NAME');
        const sched = kind === 'STICKY' || kind === 'SCHEDULE';
        const navBtn = box.querySelector ? box.querySelector('.gp-enum-nav-btn') : null;
        // 🆕 2026-12-09：日程项把 {locate} 三栏写进「定位」钮，点击即走既有定位链（主窗＋便利贴同闪）。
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
          // 🆕 2026-12-09：静默回填不跳转。
          if (restore) return;
          if (!name) return;
          if (sched) {
            // ⛔不要另写定位：直接触发钮上的 {locate} 委托（隐藏态也会派发 click）。
            if (navBtn && typeof navBtn.click === 'function') navBtn.click();
            return;
          }
          tlEnumJump(box, kind, name, ref);
          return;
        }
        const out = box.querySelector ? box.querySelector('.gp-pmenu-content') : null;
        if (out) window.gpLazyFill(ref, out, '选择上方菜单项目以显示内容');
        if (navBtn) {
          navBtn.hidden = !name;
          if (name) {
            navBtn.setAttribute('data-nav-name', name);
            navBtn.setAttribute('data-nav-kind', kind);
          } else {
            navBtn.removeAttribute('data-nav-name');
            navBtn.removeAttribute('data-nav-kind');
          }
        }
      };
      tlEnumApplyRef = apply;
      document.addEventListener('change', (e) => {
        const sel = e.target && e.target.classList && e.target.classList.contains('gp-enum-select') ? e.target : null;
        if (!sel) return;
        const box = sel.closest ? sel.closest('.gp-enum-box') : null;
        const opt = sel.selectedOptions && sel.selectedOptions[0];
        if (box && opt && opt.value) { apply(box, opt); tlEnumRemember(box, opt.value); }
      });
      document.addEventListener('click', (e) => {
        // ★ 2026-12-26：enum menu 布局行首的「全部关闭」✕ 胶囊（与 {menu} 选单指令同口径）
        //   清选中态＋清空内容区＋清本次运行内保持的选择记忆。⛔必须在 .gp-enum-chip 分支前。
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
          tlEnumRemember(ebox, '');   // 清空本次运行内保持的选择（tlEnumRemember 空值＝删除）
          return;
        }
        const chip = e.target && e.target.closest && e.target.closest('.gp-enum-chip');
        if (!chip) return;
        const box = chip.closest ? chip.closest('.gp-enum-box') : null;
        if (box) {
          e.preventDefault(); e.stopPropagation();
          apply(box, chip);
          // 🆕 2026-12-09：横式 chips 是 click，选择要记住，否则重绘后被初始化掉。
          tlEnumRemember(box, chip.getAttribute('data-enum-idx'));
        }
      });
    }
    tlGpEnumInstall();
    // 🆕 2026-12-10：{menu} 属性抽屉的菜单项编辑器——读取真值/写回/重建框。
    // 标签加引号（与 marker-quick-insert-main.js 的 tlMkDirectiveQuote 同口径，避免跨脚本依赖）。
    function tlMenuQuote(v) {
      const s = String(v == null ? '' : v);
      if (s.indexOf('"') >= 0 && s.indexOf("'") < 0) return "'" + s + "'";
      if (s.indexOf('"') >= 0 && s.indexOf("'") >= 0) return '\u201C' + s + '\u201D';
      return '"' + s + '"';
    }
    function tlGpMenuReadSpecs(box) {
      let specs = [];
      try { specs = JSON.parse(String(box && box.getAttribute ? box.getAttribute('data-gp-menu-items') || '[]' : '[]')); } catch (_) { specs = []; }
      return Array.isArray(specs) ? specs : [];
    }
    // ★ 2026-12-29：{menu} 子窗体编辑回填时主窗可能已重绘结果框，旧 box 成 detached 节点。
    //   回调发生时按「当前指令原文」重新定位活着的菜单框，优先选属性调整正开着的那一个。
    function tlGpMenuResolveLiveBox(box, key) {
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
    // ★ 2026-12-10：翻页/重绘后若 chip 意外缺失，用真值 data-gp-menu-items 重建，保证菜单项可点选。
    function tlGpMenuEnsureChips(box) {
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
      const specs = tlGpMenuReadSpecs(box);
      if (!specs.length) return 0;
      specs.forEach((it, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'gp-menu-chip';
        b.setAttribute('data-menu-idx', String(i));
        b.setAttribute('data-menu-directive', String((it && it.directive) || ''));
        const chipT = tlGpChipTypeOfDirective(it && it.directive);
        if (chipT) b.setAttribute('data-gp-chip-type', chipT);
        b.setAttribute('data-gp-lazy', '1');
        b.textContent = String((it && it.label) || '');
        wrap.appendChild(b);
      });
      return specs.length;
    }
    function tlGpMenuRerender(box, specs, opts) {
      if (!box) return;
      const dirty = !(opts && opts.dirty === false);
      box.setAttribute('data-gp-menu-items', JSON.stringify(specs));
      if (dirty) box.setAttribute('data-gp-menu-dirty', '1');
      else box.removeAttribute('data-gp-menu-dirty');
      const editor = box.querySelector ? box.querySelector('.gp-menu-items-editor') : null;
      if (editor && editor.outerHTML !== undefined) editor.outerHTML = tlGpMenuItemsEditorHtml(specs);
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
          const chipT = tlGpChipTypeOfDirective(dir);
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
      const cnt = box.querySelector ? box.querySelector('.gp-menu-items-editor .gp-list-filter-count, .gp-list-filter-count') : null;
      if (cnt) cnt.textContent = specs.length + ' 项';
      // ★ 2026-12-10：只更新「当前指令」，⛔不可覆盖 .gp-include-directive。
      //   那是「文本中的指令」原文，保存设定时要拿它当 oldDir 去原文里定位；
      //   一旦在确认阶段被改成新指令，就会找不到原指令而写回失败。
      let built = '';
      try { built = String(tlGpDrawerBuildDirective(box) || ''); } catch (_) { built = ''; }
      if (built) box.setAttribute('data-gp-menu-key', built);
      if (typeof tlGpDrawerSync === 'function') tlGpDrawerSync(box);
      box.removeAttribute('data-gp-menu-restored');
    }
    // 🆕 2026-12-10：{menu} 点选 —— 把该菜单项预展开的结果 HTML 显示在同一框内（不关框、可切换）。
    //   ★ 与 enum 的委托分开绑（__tlMenuBound），避免两套 click 互相抢跑。
    function tlGpMenuInstall() {
      if (typeof window !== 'undefined' && window.__tlMenuBound) return;
      if (typeof window !== 'undefined') window.__tlMenuBound = true;
      if (typeof document === 'undefined' || !document.addEventListener) return;
      // 🆕 与 enum 同口径：本次运行内记住选择，重启进程才清（key＝指令原文，重复同指令共用选中项）。
      const memory = new Map();
      const keyOf = (box) => String((box && box.getAttribute && box.getAttribute('data-gp-menu-key')) || '');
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
        if (out) window.gpLazyFill(chip, out, '');
        if (restore) box.setAttribute('data-gp-menu-restored', '1');
        else {
          const idx = chip.getAttribute('data-menu-idx');
          if (idx != null) memory.set(keyOf(box), String(idx));
        }
      };
      if (typeof window !== 'undefined') window.gpMenuApplySelection = apply;
      const restoreAll = (root) => {
        const scope = root && root.querySelectorAll ? root : document;
        const boxes = scope.querySelectorAll ? scope.querySelectorAll('.gp-menu-box') : [];
        Array.prototype.forEach.call(boxes, (box) => {
          if (box.getAttribute && box.getAttribute('data-gp-menu-restored') === '1') return;
          // ★ 2026-12-23：选项预览区(.gp-menu-content)里的嵌套 {menu} 只按预展开 data-content 显示，
          //   ⛔不得被别处「同指令原文」的记忆跨位置自动回填（否则串显别项结果／冒出宏调用徽标）。
          if (box.closest && box.closest('.gp-menu-content')) return;
          // ★ 翻页/重绘后 chip 若缺失先按真值重建，保证菜单项可见可选。
          tlGpMenuEnsureChips(box);
          const want = memory.get(keyOf(box));
          if (!want) return;
          const chips = box.querySelectorAll ? box.querySelectorAll('.gp-menu-chip') : [];
          let pick = null;
          Array.prototype.forEach.call(chips, (c) => {
            if (!pick && String(c.getAttribute('data-menu-idx') || '') === want) pick = c;
          });
          if (pick) apply(box, pick, { restore: true });
        });
      };
      document.addEventListener('click', (e) => {
        const t = e.target && e.target.closest ? e.target : null;
        if (!t) return;
        // ① 菜单项编辑器按钮（删除/加入/改指令）——必须在 chip 之前处理（编辑器在抽屉里，不是 chip）。
        const boxEdit = t.closest('.gp-menu-box');
        if (boxEdit) {
          const del = t.closest('.gp-menu-item-del');
          if (del) {
            e.preventDefault(); e.stopPropagation();
            const idx = parseInt(del.getAttribute('data-gp-menu-del'), 10);
            const specs = tlGpMenuReadSpecs(boxEdit);
            if (Number.isInteger(idx) && idx >= 0 && idx < specs.length) { specs.splice(idx, 1); tlGpMenuRerender(boxEdit, specs); }
            return;
          }
          const add = t.closest('.gp-menu-add-btn');
          if (add) {
            e.preventDefault(); e.stopPropagation();
            const wrap = add.closest('.gp-menu-item-add');
            const label = String((wrap && wrap.querySelector('.gp-menu-add-label') && wrap.querySelector('.gp-menu-add-label').value) || '').trim();
            const dir = String((wrap && wrap.querySelector('.gp-menu-add-dir') && wrap.querySelector('.gp-menu-add-dir').value) || '').trim();
            if (!label) { if (typeof showToast === 'function') showToast('请先填菜单项标签', 'danger'); return; }
            const specs = tlGpMenuReadSpecs(boxEdit);
            specs.push({ label: label, quote: tlMenuQuote(label), directive: dir });
            tlGpMenuRerender(boxEdit, specs);
            return;
          }
          const edit = t.closest('.gp-menu-item-edit');
          if (edit) {
            e.preventDefault(); e.stopPropagation();
            const idx = parseInt(edit.getAttribute('data-gp-menu-edit'), 10);
            const specs = tlGpMenuReadSpecs(boxEdit);
            if (!Number.isInteger(idx) || idx < 0 || idx >= specs.length) return;
            const orig = String(specs[idx].directive || '');
            const menuKey = String(boxEdit.getAttribute('data-gp-menu-key') || '');
            if (typeof window.tlMkEditDirective !== 'function') {
              if (typeof showToast === 'function') showToast('指令编辑子窗体未就绪', 'danger');
              return;
            }
            // 借快捷插字表单编辑：确认后把新指令回填到这一项，标签/quote 不变。
            window.tlMkEditDirective(orig, (newDir) => {
              const liveBox = tlGpMenuResolveLiveBox(boxEdit, menuKey);
              const live = tlGpMenuReadSpecs(liveBox);
              if (Number.isInteger(idx) && idx < live.length) {
                live[idx].directive = String(newDir || '').trim();
                tlGpMenuRerender(liveBox, live);
              }
            });
            return;
          }
        }
        // ★ 2026-12-24：「全部关闭」徽标——清选中态＋清空结果区＋清模块记忆（⛔必须在 chip 分支前）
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
          memory.delete(keyOf(cbox));
          return;
        }
        const chip = t.closest('.gp-menu-chip');
        if (!chip) return;
        const box = chip.closest ? chip.closest('.gp-menu-box') : null;
        if (!box) return;
        e.preventDefault(); e.stopPropagation();
        apply(box, chip);
      });
      // 行内改标签：change 时回填到 specs 并重建（chip 文字同步）。
      document.addEventListener('change', (e) => {
        const el = e.target && e.target.classList && e.target.classList.contains('gp-menu-item-label') ? e.target : null;
        if (!el) return;
        const box = el.closest ? el.closest('.gp-menu-box') : null;
        if (!box) return;
        const idx = parseInt(el.getAttribute('data-gp-menu-label'), 10);
        const specs = tlGpMenuReadSpecs(box);
        if (!Number.isInteger(idx) || idx < 0 || idx >= specs.length) return;
        specs[idx].label = String(el.value || '').trim();
        specs[idx].quote = tlMenuQuote(specs[idx].label);
        tlGpMenuRerender(box, specs);
      });
      if (typeof MutationObserver !== 'undefined' && document.body) {
        new MutationObserver(() => restoreAll(document)).observe(document.body, { childList: true, subtree: true });
      }
      restoreAll(document);
    }
    tlGpMenuInstall();
    function tlExpandGpEnums(text, renderInsert, baseLine) {
      const src = String(text == null ? '' : text);
      if (!TL_ENUM_RE_ANY.test(src)) return src;
      const base = Number.isFinite(+baseLine) ? +baseLine : 0;
      return src.replace(TL_ENUM_RE_ONE, (m, offset) => {
        const p = tlParseEnumToken(m);
        const srcLine = base + src.slice(0, offset).split('\n').length - 1;
        return renderInsert(p, tlBuildEnumItems(p), m, p.showDirective, p.folded, srcLine);
      });
    }
    // ========== 🆕 2026-11-21：{list TERM} 列出全部术语（与 {list NAME} 同口径） ==========
    // 语法：{list TERM showCount=true folded=false}／{list TERM="*关键字*" ...}。
    //   ★ 数据源＝tlCollectTerms()（[[term:释义:领域]] 与围栏 TERM= 都已合并计数），
    //     ⛔不要自己再扫一遍行程，否则计数与术语表不一致。
    const TL_TERM_LIST_RE_ANY = /\{list\s+TERM\b[^}]*\}/i;
    const TL_TERM_LIST_RE_ONE = /\{list\s+TERM\b[^}]*\}/gi;
    function tlCollectGpTermList(pattern) {
      const out = new Map();
      const terms = (typeof tlCollectTerms === 'function') ? tlCollectTerms() : [];
      terms.forEach((t) => {
        const nm = String((t && t.term) || '').trim();
        if (!nm || !tlGpNamePatternHit(nm, pattern)) return;
        out.set(nm.toLowerCase(), {
          name: nm,
          count: Math.max(0, +((t && t.count) || 0) || 0),
          hasFence: !!(t && t.hasFence)   // 🆕 2026-11-22：TERM 有围栏详细说明 → 📖 徽标后加花刮号
        });
      });
      return out;
    }
    function tlGpTermListBoxHtml(list, showCount, directive, folded, pattern, showDirective, onlyFenced) {
      const showDir = showDirective !== false;
      const entries = Array.from(list.values());
      const visible = (it) => tlGpNamePatternHit(it.name, pattern) && (!onlyFenced || it.hasFence);
      const initCount = entries.filter(visible).length;
      const toMenu = tlParseListToken(directive, 'TERM').toMenu === true;
      const menuItems = toMenu ? tlGpTermMenuItems(entries, pattern, onlyFenced) : null;
      const filterBar = '<div class="gp-list-filter-bar">' + tlGpFilterInputHtml('TERM', 'data-gp-temp-param="pattern" aria-label="临时关键字过滤" placeholder="输入关键字过滤（可用 * 通配，不写入文件）" value="' + tlEscapeHtml(pattern || '') + '"') +
        tlGpSchemaToggles('list:TERM', { onlyFenced: !!onlyFenced, showCount: !!showCount, toMenu: !!toMenu, showDirective: showDir, folded: !!folded }) +
        '<span class="gp-list-filter-count">' + (toMenu ? menuItems.length : initCount) + '/' + entries.length + '</span></div>';
      const body = toMenu ? tlGpScheduleMenuBodyHtml(menuItems) : (initCount
        ? '<ul class="gp-name-list">' + entries.map((it) => {
            const cnt = ' <span class="gp-name-list-count"' + (showCount ? '' : ' hidden') + '>(' + it.count + ')</span>';
            const fenceBrace = it.hasFence ? '<span class="gp-brace-mark" title="有围栏详细说明">{ }</span> ' : '';
            const navAttr = it.hasFence ? ' data-gp-term-nav="' + tlEscapeHtml(it.name) + '"' : '';
            const hide = visible(it) ? '' : ' hidden';
            return '<li' + hide + ' data-list-item-name="' + tlEscapeHtml(it.name) + '"' + (it.hasFence ? ' data-gp-has-fence="1"' : '') + '><span class="tl-term-cap" data-term="' + tlEscapeHtml(it.name) + '"' + navAttr +
              ' title="术语：' + tlEscapeHtml(it.name) + (it.hasFence ? '（点击定位到围栏）' : '') + '">📖 ' + fenceBrace + tlEscapeHtml(it.name) + '</span>' + cnt + '</li>';
          }).join('') + '</ul>'
        : tlGpListMissingHtml('term', pattern));
      const fold = tlGpFoldControlHtml(folded, showDir);
      const legend = '<legend class="gp-include-label">' + fold +
        '<span class="gp-include-badge is-term" title="术语清单">\u{1F4D6}</span>' + (toMenu ? '选单指令' : '术语清单') +
        ' <span class="gp-name-list-total"' + ((toMenu || showCount) ? '' : ' hidden') + '>' +
        (toMenu ? menuItems.length : initCount) + '</span></legend>';
      const dirHtml = '<div class="gp-include-directive">' + tlEscapeHtml(tlGpMacroDisplayDirective(directive || '')) + '</div>' + tlGpExecDirectiveHtml(showDir, tlGpMacroDisplayDirective(directive || ''));
      const attrs = toMenu
        ? ' gp-pmenu-box gp-menu-box" data-gp-list-as-menu="1" data-gp-menu="1"' +
          ' data-gp-menu-items="' + tlEscapeHtml(JSON.stringify(menuItems.map((it) => ({ label: it.label, quote: it.quote, directive: it.directive })))) + '"' +
          ' data-gp-menu-key="' + tlEscapeHtml(String(directive || '')) + '"'
        : '"';
      return '<fieldset class="gp-include-box gp-name-list-box gp-term-list-box' + attrs +
        ' data-gp-term-list="1"' +
        ' data-gp-list-pattern="' + tlEscapeHtml(pattern || '') + '"' +
        (onlyFenced ? ' data-gp-only-fenced="1"' : '') + '>' +
        legend + dirHtml + tlGpDrawerHtml(filterBar, directive) + '<div class="gp-include-body">' + body + '</div></fieldset>';
    }
    function tlExpandGpTermLists(text, renderInsert) {
      const src = String(text == null ? '' : text);
      if (!TL_TERM_LIST_RE_ANY.test(src)) return src;
      return src.replace(TL_TERM_LIST_RE_ONE, (m) => {
        const p = tlParseListToken(m, 'TERM');
        const list = tlCollectGpTermList('');
        return renderInsert(list, p.showCount, m, p.folded, p.pattern, p.showDirective, p.onlyFenced);
      });
    }
    // ========== 🆕 2026-11-24：{whereuse TERM="..."} 全文位置清单 ==========
    // 语义：列出 TERM 文字在档案（主档＋include 档）中出现的「所有位置」。
    //   ★ 与术语表不同：这里搜的是**纯文本出现**，不要求 [[TERM]] 标记或 TERM= 围栏。
    //     每条命中记录的消息与「内容定位小盒子」同格式：
    //       事件识别 {uid,title,date} + 事件内锚点 {kind:'check',line,text,focus:'content'}
    //         或 {kind:'block',start,end,name}（命中行在围栏内时）。
    //   点击「定位」→ 记当前位置入返回栈 → 复用 tlGlossJumpToFence 跳到便利贴/日程对应位置。
    const TL_WHEREUSE_RE_ANY = /\{whereuse\s+TERM\b[^}]*\}/i;
    const TL_WHEREUSE_RE_ONE = /\{whereuse\s+TERM\b[^}]*\}/gi;
    const TL_WHEREUSE_NAME_RE_ANY = /\{whereuse\s+NAME\b[^}]*\}/i;
    const TL_WHEREUSE_NAME_RE_ONE = /\{whereuse\s+NAME\b[^}]*\}/gi;
    const TL_WHEREUSE_TEXT_RE_ANY = /\{whereuse\s+TEXT\b[^}]*\}/i;
    const TL_WHEREUSE_TEXT_RE_ONE = /\{whereuse\s+TEXT\b[^}]*\}/gi;
    const TL_WHEREUSE_TEXT_MAX = 160;  // 结果清单每行显示上限（原 80，加倍以露出命中关键字）
    // ★ TERM 可能被贴进渲染后的术语胶囊 HTML（<span class="tl-term" data-term="X">📖 X</span>），
    //   先把 HTML 还原成纯词条名，否则整条链（指令/当前执行/搜索/找不到讯息）都会带 HTML 而失效。
    //   优先取 data-term（真词名）→ 去标签 → 解实体 → 去装饰/零宽字符。
    function tlWhereuseCleanTerm(v) {
      let s = String(v == null ? '' : v).trim();
      if (!s) return '';
      // [[X:释义:领域]] / 裸 [[X]] → 取词名段
      const br = s.match(/^\[\[([^\]]+)\]\]$/);
      if (br) {
        const nm = String(br[1]).split(/[:：]/)[0].replace(/^📖\s*/, '').trim();
        if (nm) return nm;
      }
      if (!/[<>]/.test(s) && !/&(?:quot|amp|lt|gt|nbsp|#39);/i.test(s)) return s.replace(/^📖\s*/, '').trim();
      const dt = s.match(/data-term\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      if (dt && (dt[1] || dt[2])) return String(dt[1] || dt[2]).trim();
      s = s.replace(/<[^>]*>/g, '').replace(/<[^>]*$/g, '');   // 含被截断的不完整标签也去掉
      s = s.replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');
      return s.replace(/[\u200B-\u200D\uFEFF\u{1F4D6}\u{1F4D7}]/gu, '').replace(/\s+/g, ' ').trim();
    }
    // whereuse 的 TERM/NAME/TEXT 值：内部可能有 HTML 引号（class="…"），
    // 但「最后一个引号之前」不能吃掉尾参数 → 只在「引号后接已知属性或 }」时收尾。
    function tlWhereuseReadQuoted(s, key) {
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
          const after = str.slice(at + 1);
          if (/^\s*(?:(?:showCount|showDirective|folded|emojiOpen|emoji|Caption)\s*=|\})/i.test(after)) {
            return str.slice(start + 1, at);
          }
          at = str.indexOf(close, at + 1);
        }
      }
      return '';
    }
    function tlWhereuseReadTerm(s) { return tlWhereuseReadQuoted(s, 'TERM'); }
    // 显示用 directive：把 TERM 值里混入的 HTML / [[...]] 还原成纯文字，原指令行不再显示 <span>。
    function tlWhereuseCleanDirective(m, term) {
      return String(m).replace(/(\bTERM\s*=\s*)"[^"\n]*"/i, '$1"' + term + '"')
        .replace(/(\bTERM\s*=\s*)'[^'\n]*'/i, "$1'" + term + "'")
        .replace(/(\bTERM\s*=\s*)“[^”\n]*”/i, '$1“' + term + '”');
    }
    // 同一份 HTML 可能有多张事件卡各自带 whereuse → 框序号必须全局唯一，payload 才能一一对上。
    let _tlWhereuseBoxSeq = 0;
    function tlParseWhereuseToken(token) {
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
      return {
        term: tlWhereuseCleanTerm(tlWhereuseReadTerm(s) || readVal('TERM')),
        showCount: bool('showCount'),
        folded: bool('folded'),
        showDirective: sd ? bool('showDirective') : null   // 省略＝未指定（沿用原行为显示）
      };
    }
    // 🆕 语料快照随 HTML 下发：便利贴窗没有主窗的全量事件，靠它在本地换 TERM 重搜。
    function tlWhereuseCorpusFromEvents(list) {
      return (Array.isArray(list) ? list : []).filter(Boolean).map((ev) => {
        const lines = String(ev.notes == null ? '' : ev.notes).replace(/\r\n/g, '\n').split('\n');
        const scan = (typeof tlGpFenceScan === 'function') ? tlGpFenceScan(lines) : { ranges: [] };
        return {
          uid: String(ev.uid || ''), title: String(ev.title || ''), date: String(ev.date || ''),
          lines: lines,
          fences: (scan.ranges || []).map((r) => ({ start: r.start, end: r.end, name: String(r.name || r.termName || '').trim() }))
        };
      });
    }
    // TERM 候选：[[TERM:释义:领域]] 取名称段、TERM="..." 取属性段；都没有才用整行文字。
    //   ★ 比对统一走 tlGpNamePatternHit（无 * 完全比对、*X* 包含、* 在头尾做锚点），⛔不用 indexOf 子串。
    // TERM 候选：只搜 [[TERM:释义:领域]]（取名称段）。⛔不搜 TERM="..." 属性（那是其他指令的参数，不是「使用术语」）。
    function tlWhereuseHit(text, pattern) {
      const s = String(text == null ? '' : text);
      const cands = [];
      s.replace(/\[\[([^\]\n]+)\]\]/g, (m, inner) => {
        const nm = String(inner).split(/[:：]/)[0].trim();
        if (nm) cands.push(nm);
        return m;
      });
      // ⛔没有 cands → 这行没 [[TERM]] 引用 → 不算命中
      if (!cands.length) return false;
      return cands.some((c) => tlGpNamePatternHit(c, pattern));
    }
    // 🆕 2026-11-27：whereuse 三类结果的定位点统一采用「手动定位点设定」同款锚点。
    //   形状与 tlGpManualLocateSubmit / noteGpManualLocateSubmit 的 focusUnit 完全一致：
    //   kind:'check' / 0-based line / focus:'content' / text / gpManualPrevLines / gpManualLines。
    //   ★ 命中行本身就是「使用位置」（{NAME=X}／[[TERM]]／文字），天然是标的物，⛔不再套
    //     「手动输入空行往上/往下找」的回退（那只对使用者手填行号才有意义）。
    //     仍带 gpManualPrevLines：渲染后万一这一行没独立 DOM 元素，与手动定位同款向前兜底。
    function tlWhereuseManualAnchor(ev, line0, fallbackText) {
      const lines = (ev && Array.isArray(ev.lines)) ? ev.lines : [];
      const line = Number.isFinite(+line0) ? Math.max(0, +line0) : 0;
      // ★ 与手动定位的 tlPlainForMatch 同口径，但保留 [[TERM]] 的名称文字：
      //   whereuse TERM 的命中行若只剩「说明」两字，文字兜底会太短而失效。
      const plain = (s) => {
        const raw = String(s == null ? '' : s).replace(/\[\[([^\]\n]+)\]\]/g, '$1');
        return (typeof tlPlainForMatch === 'function') ? tlPlainForMatch(raw) : raw.trim();
      };
      const text = plain(lines[line]);
      const prevLines = [];
      for (let i = line - 1; i >= 0 && prevLines.length < 20; i -= 1) {
        if (typeof tlGpManualPrevContentLine === 'function' && tlGpManualPrevContentLine(lines, i) !== i) continue;
        const t = plain(lines[i]);
        if (t) prevLines.push({ kind: 'check', line: i, text: t, focus: 'content' });
      }
      return {
        kind: 'check', line: line, text: text || String(fallbackText || ''), focus: 'content',
        gpManualPrevLines: prevLines, gpManualLines: lines
      };
    }
    function tlWhereuseSearchCorpus(corpus, term) {
      const q = String(term == null ? '' : term).trim();
      if (!q) return [];
      const out = [];
      (Array.isArray(corpus) ? corpus : []).forEach((ev) => {
        if (!ev) return;
        const uid = String(ev.uid || ''), title = String(ev.title || ''), date = String(ev.date || '');
        // ★ anchor 改为手动定位点同款 focusUnit；旧花刮号锚点保留在 whereuseAnchor 供显示/兼容，⛔定位不再消费它。
        const push = (whereuseAnchor, text, kind, line) => out.push({
          uid: uid, title: title, date: date,
          // 标题命中没有正文行号 → 用 card 锚点走手动定位核心的「事件卡」路径，⛔不冒充第1行
          anchor: (line < 0 ? { kind: 'card' } : tlWhereuseManualAnchor(ev, line, text)),
          whereuseAnchor: whereuseAnchor,
          text: text, kind: kind, line: line
        });
        if (tlWhereuseHit(title, q)) push({ kind: 'card' }, title.slice(0, TL_WHEREUSE_TEXT_MAX), 'title', -1);
        (Array.isArray(ev.lines) ? ev.lines : []).forEach((raw, i) => {
          if (!tlWhereuseHit(raw, q)) return;
          const text = String(raw).replace(/^\s*(?:[-*+]\s+\[[ xX]\]\s?|[-*+]\s+|#{1,6}\s+)/, '').trim().slice(0, TL_WHEREUSE_TEXT_MAX);
          const fence = (Array.isArray(ev.fences) ? ev.fences : []).find((r) => i > r.start && i < r.end);
          if (fence) push({ kind: 'block', start: fence.start, end: fence.end,
            name: String(fence.name || '').trim(), line: i, text: text, focus: 'content' }, text, 'fence', i);
          else push({ kind: 'check', line: i, text: text, focus: 'content' }, text, 'line', i);
        });
      });
      return out;
    }
    // 全量扫描（只在渲染 whereuse 时调用，不在逐事件热路径）。以内容指纹缓存，避免同批数据重复扫。
    let _tlWhereuseCacheKey = null, _tlWhereuseCache = null;
    function tlCollectGpWhereuseHits(term) {
      const q = String(term == null ? '' : term).trim();
      if (!q) return [];
      const key = tlTermsFingerprint() + '|' + q.toLowerCase();
      if (_tlWhereuseCacheKey === key && _tlWhereuseCache) return _tlWhereuseCache;
      const list = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
      _tlWhereuseCacheKey = key;
      return (_tlWhereuseCache = tlWhereuseSearchCorpus(tlWhereuseCorpusFromEvents(list), q));
    }
    function tlGpWhereuseMissingHtml(q, kind) {
      const k = String(kind || 'TERM').toUpperCase();
      return '<div class="gp-include-missing" role="status">' +
        (k === 'NAME' ? '找不到符合 NAME「' + tlEscapeHtml(q) + '」的围栏小事件群名称。'
          : '找不到 TERM「' + tlEscapeHtml(q) + '」在档案中的出现位置。') + '</div>';
    }
    // ★ 命中关键字反白：先在原文（未转义）上定位所有匹配区间，再逐段 esc()，命中段包 <mark>。
    //   pattern 的 * 是通配分隔符（不字面显示），取非空片段大小写不敏感查找；重叠区间合并后一次输出，⛔不能在转义后字串上找（实体会错位）。
    function tlWhereuseHighlight(text, pattern, esc) {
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
    // 清单正文抽成纯函数：换查询词时只替换这一段，折叠态与抽屉位置都不丢。
    // ★ NAME 与 TERM 共享相同的渲染结构：序号 + 位置(行号) + 事件标题+日期 + 围栏名称 + 内容 + 定位按钮。
    //   只在 where 描述上略有差异（NAME 用「便利贴/日程事件 起始第 X 行」）。
    function tlWhereuseListHtml(term, hits, kind) {
      const entries = hits || [];
      const isName = String(kind || 'TERM').toUpperCase() === 'NAME';
      return entries.length
        ? '<ul class="gp-name-list gp-whereuse-list">' + entries.map((it, idx) => {
            const who = String(it.title || '(无标题)') + (it.date ? ' · ' + it.date : '');
            const where = isName ? ('便利贴/日程事件 起始第 ' + ((+it.line || 0) + 1) + ' 行')
              : (it.kind === 'title' ? '标题' : '便利贴/日程事件 第 ' + ((+it.line || 0) + 1) + ' 行');
            return '<li data-list-item-name="' + tlEscapeHtml(who + ' ' + it.text) + '" data-hit-idx="' + idx + '">' +
              '<span class="gp-whereuse-seq">' + (idx + 1) + '.</span>' +
              '<span class="gp-whereuse-meta">' + tlEscapeHtml(where) + '</span> ' +
              '<span class="gp-whereuse-who">' + tlWhereuseHighlight(who, term, tlEscapeHtml) + '</span>' +
              '<span class="gp-whereuse-text">' + tlWhereuseHighlight(it.text, term, tlEscapeHtml) + '</span>' +
              '<button type="button" class="gp-whereuse-go" data-hit-idx="' + idx + '" title="记录当前位置并定位到此处">定位</button>' +
              '</li>';
          }).join('') + '</ul>'
        : tlGpWhereuseMissingHtml(term, kind);
    }
    function tlGpWhereuseBoxHtml(term, hits, showCount, directive, folded, showDirective, boxNo, kind) {
      const showDir = showDirective !== false;
      const initCount = (hits || []).length;
      const k = String(kind || 'TERM').toUpperCase();
      const isName = k === 'NAME';
      const placeholder = isName ? '输入 NAME 重新查找围栏小事件群名称（不写入文件）' : '输入 TERM 重新查找位置（不写入文件）';
      const ariaLabel = isName ? '临时更换 NAME 重新查找围栏名称' : '临时更换 TERM 重新查找';
      // ★ 输入框是查询词本体（不是结果过滤）：输入即重跑搜索并替换清单，不写 .md。
      const filterBar = '<div class="gp-list-filter-bar">' + tlGpFilterInputHtml(isName ? 'NAME' : 'TERM', 'data-gp-temp-param="' + (isName ? 'name' : 'term') + '" aria-label="' + ariaLabel + '" placeholder="' + placeholder + '" value="' + tlEscapeHtml(term || '') + '"') +
        tlGpSchemaToggles('whereuse', { showCount: !!showCount, showDirective: showDir, folded: !!folded }) +
        '<span class="gp-list-filter-count">' + initCount + '/' + initCount + '</span></div>';
      const body = tlWhereuseListHtml(term, hits, kind);
      const fold = tlGpFoldControlHtml(folded, showDir);
      const legendTitle = isName ? '围栏小事件群名称清单' : '文字出现位置清单';
      const legend = '<legend class="gp-include-label">' + fold +
        '<span class="gp-include-badge is-whereuse' + (isName ? ' gp-brace-mark' : '') + '" title="' + legendTitle + '">' + (isName ? '{ }' : '\u{1F4CD}') + '</span>' +
        (isName ? '名称清单' : '使用位置') + ' <span class="gp-name-list-total"' + (showCount ? '' : ' hidden') + '>' + initCount + '</span></legend>';
      const dirHtml = '<div class="gp-include-directive">' + tlEscapeHtml(tlGpMacroDisplayDirective(directive || '')) + '</div>' + tlGpExecDirectiveHtml(showDir, tlGpMacroDisplayDirective(directive || ''));
      const fieldsetClass = 'gp-include-box gp-name-list-box gp-whereuse-box' + (isName ? ' is-whereuse-name' : '');
      return '<fieldset class="' + fieldsetClass + '" data-gp-whereuse="' + tlEscapeHtml(term) + '" data-gp-whereuse-kind="' + k + '" data-gp-whereuse-box="' + (+boxNo || 0) + '">' +
        legend + dirHtml + tlGpDrawerHtml(filterBar, directive) + '<div class="gp-include-body">' + body + '</div></fieldset>';
    }
    function tlGpWhereuseJson(obj) {
      return JSON.stringify(obj || {}).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    }
    // 把命中位置与语料一起随 HTML 下发：便利贴窗没有主窗内存索引，既供点击定位，也供就地换 TERM 重搜。
    // ★ 2026-12-28：每条 hit 的 anchor.gpManualLines 原本都复制整份事件行数组，按 uid 去重到 linesByUid。
    function tlGpWhereusePayload(byBox) {
      const list = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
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
      return '<span hidden data-gp-whereuse-hits="' +
        tlGpWhereuseJson({ hits: hits, corpus: tlWhereuseCorpusFromEvents(list), linesByUid: linesByUid }) + '"></span>';
    }
    function tlGpWhereuseRehydrateLines(o) {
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
    function tlGpWhereuseHitsRead() {
      // ⛔ 不缓存到 window：同一次会话里后续重绘会追加新的 payload span，缓存会让新框读到旧数据。
      if (typeof document === 'undefined' || !document.querySelectorAll) return { hits: {}, corpus: [] };
      const merged = { hits: {}, corpus: [] };
      Array.prototype.forEach.call(document.querySelectorAll('[data-gp-whereuse-hits]'), (el) => {
        try {
          const obj = tlGpWhereuseRehydrateLines(JSON.parse(el.getAttribute('data-gp-whereuse-hits') || '{}'));
          const h = (obj && obj.hits) ? obj.hits : obj;   // 兼容旧格式
          Object.keys(h || {}).forEach((k) => { merged.hits[k] = h[k]; });
          if (Array.isArray(obj.corpus) && obj.corpus.length) merged.corpus = obj.corpus;
        } catch (_) {}
      });
      return merged;
    }
    function tlGpWhereusePayloadUpdate(box, hits) {
      if (typeof document === 'undefined' || !document.querySelectorAll) return;
      const boxNo = +box.getAttribute('data-gp-whereuse-box') || 0;
      Array.prototype.forEach.call(document.querySelectorAll('[data-gp-whereuse-hits]'), (el) => {
        try {
          let o = JSON.parse(el.getAttribute('data-gp-whereuse-hits') || '{}');
          if (!o.hits) o = { hits: o, corpus: [] };
          if (!o.hits[boxNo]) return;
          o.hits[boxNo] = hits;
          // ★ setAttribute 不要再套 tlGpWhereuseJson：属性值会被 DOM 原样读回，实体转义会让 JSON.parse 失败并丢掉 corpus。
          el.setAttribute('data-gp-whereuse-hits', JSON.stringify(o));
        } catch (_) {}
      });
    }
    // 输入新 TERM → 重搜 → 只替换清单正文（折叠与抽屉位置不丢）。
    function tlGpWhereuseRerender(box, term) {
      if (!box) return;
      const q = String(term == null ? '' : term).trim();
      const kind = String(box.getAttribute && box.getAttribute('data-gp-whereuse-kind') || 'TERM').toUpperCase();
      const isName = kind === 'NAME';
      const isText = kind === 'TEXT';
      const hits = isText ? tlCollectGpWhereuseTextHits(q) : isName ? tlCollectGpWhereuseNameHits(q) : tlCollectGpWhereuseHits(q);
      box.__whereuseHits = hits;
      box.setAttribute('data-gp-whereuse', q);
      const body = box.querySelector ? box.querySelector('.gp-include-body') : null;
      if (body) body.innerHTML = tlWhereuseListHtml(q, hits, kind);
      const cnt = box.querySelector ? box.querySelector('.gp-list-filter-count') : null;
      if (cnt) cnt.textContent = hits.length + '/' + hits.length;
      const total = box.querySelector ? box.querySelector('.gp-name-list-total') : null;
      if (total) total.textContent = String(hits.length);
      tlGpWhereusePayloadUpdate(box, hits);
      tlGpDrawerSync(box);
    }
    // ========== 🆕 2026-12-04：{BREAKDOWN TERM="..."} 术语关系树 ==========
    // 语义：以 TERM 第 5 栏「父阶」为边，向上追祖先、向下递归子孙，树形展示。
    //   数据源＝tlCollectTerms()（与术语表/{list TERM} 同口径，绝不再扫一遍行程）。
    //   节点胶囊沿用 {list TERM} 的 .tl-term-cap + data-gp-term-nav → 现有点击定位委托直接生效。
    const TL_BREAKDOWN_RE_ANY = /\{breakdown\s+TERM\b[^}]*\}/i;
    const TL_BREAKDOWN_RE_ONE = /\{breakdown\s+TERM\b[^}]*\}/gi;
    const TL_BREAKDOWN_MAX_DEPTH = 8;   // 与 {include} 深度上限同口径，兼作环guard
    function tlParseBreakdownToken(token) {
      const s = String(token == null ? '' : token);
      const term = tlWhereuseCleanTerm(tlWhereuseReadTerm(s));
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
    function tlBreakdownTermMap() {
      const map = new Map();
      (typeof tlCollectTerms === 'function' ? tlCollectTerms() : []).forEach((t) => {
        const nm = String((t && t.term) || '').trim();
        if (nm) map.set(nm.toLowerCase(), t);
      });
      return map;
    }
    function tlBuildTermBreakdown(term) {
      const q = String(term == null ? '' : term).trim();
      const key = q.toLowerCase();
      const map = tlBreakdownTermMap();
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
        for (let i = 0; i < TL_BREAKDOWN_MAX_DEPTH; i++) {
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
        if (depth >= TL_BREAKDOWN_MAX_DEPTH) return [];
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
    function tlBreakdownCapHtml(n) {
      const brace = n.hasFence ? '<span class="gp-brace-mark" title="有围栏详细说明">{ }</span> ' : '';
      const nav = n.hasFence ? ' data-gp-term-nav="' + tlEscapeHtml(n.term) + '"' : '';
      const parts = [n.def, n.domain ? '领域：' + n.domain : '', n.release ? '发行：' + n.release : '',
        n.fenceDesc ? '围栏说明：' + n.fenceDesc.slice(0, 160) : ''].filter(Boolean);
      const tip = parts.length ? ' title="' + tlEscapeHtml(parts.join('\n')) + '"' : '';
      return '<span class="tl-term"><span class="tl-term-cap" data-term="' + tlEscapeHtml(n.term) + '"' + nav + tip + '>📖 ' + brace + tlEscapeHtml(n.term) +
        (n.domain ? '<span class="tl-term-domain">' + tlEscapeHtml(n.domain) + '</span>' : '') +
        (n.release ? '<span class="tl-term-release">' + tlEscapeHtml(n.release) + '</span>' : '') +
        '</span></span>';
    }
    function tlBreakdownTreeHtml(tree, showCount) {
      const t = tree || {};
      const lineHtml = (n, glyph, cls) => {
        const cnt = '<span class="gp-name-list-count"' + (showCount ? '' : ' hidden') + '>×' + (+n.count || 0) + '</span>';
        const def = n.def ? '<span class="gp-breakdown-def">' + tlEscapeHtml(n.def) + '</span>'
          : '<span class="gp-breakdown-def is-empty">（无释义）</span>';
        const fence = n.fenceDesc ? '<span class="gp-breakdown-fence">{ } ' + tlEscapeHtml(n.fenceDesc.slice(0, 120)) + '</span>' : '';
        return '<span class="gp-breakdown-line ' + cls + '"><span class="gp-breakdown-glyph">' + glyph + '</span>' +
          tlBreakdownCapHtml(n) + def + cnt + fence + '</span>';
      };
      const branchHtml = (node, depth) => {
        if (!node || !node.node) return '';
        const kids = (node.children || []).map((c) => branchHtml(c, depth + 1)).join('');
        return '<li class="gp-breakdown-node" data-term="' + tlEscapeHtml(node.node.term) + '">' +
          lineHtml(node.node, depth <= 0 ? '└─' : '  └─', 'is-child') +
          (kids ? '<ul class="gp-breakdown-tree gp-breakdown-children">' + kids + '</ul>' : '') + '</li>';
      };
      if (!t.found) {
        return '<div class="gp-include-missing" role="status">找不到 TERM「' + tlEscapeHtml(t.term || '') +
          '」的定义。语法：<code>[[术语:释义:领域:发行:父阶]]</code>；父阶写在第 5 栏。</div>';
      }
      const anc = (t.ancestors || []).map((n) => '<li class="gp-breakdown-node is-ancestor" data-term="' +
        tlEscapeHtml(n.term) + '">' + lineHtml(n, '⬆', 'is-ancestor') + '</li>').join('');
      const kids = (t.children || []).map((c) => branchHtml(c, 0)).join('');
      let total = 1 + (t.ancestors || []).length + (t.children || []).length;
      return '<ul class="gp-breakdown-tree">' +
        (anc ? '<li class="gp-breakdown-group-label">⬆ 父链</li>' + anc : '') +
        '<li class="gp-breakdown-node is-root" data-term="' + tlEscapeHtml(t.self.term) + '">' +
          lineHtml(t.self, '🌳', 'is-root') +
          (kids ? '<ul class="gp-breakdown-tree gp-breakdown-children">' + kids + '</ul>' : '') + '</li>' +
        (kids ? '' : '<li class="gp-breakdown-empty">「' + tlEscapeHtml(t.self.term) + '」目前没有子节点（没有任何术语把第 5 栏写成它）。</li>') +
        '</ul>';
    }
    function tlGpBreakdownBoxHtml(tree, directive, showCount, folded, showDirective) {
      const showDir = showDirective !== false;
      const t = tree || {};
      const total = (t.ancestors || []).length + 1 + (t.children || []).length;
      const filterBar = '<div class="gp-list-filter-bar">' + tlGpFilterInputHtml('TERM', 'data-gp-temp-param="term" aria-label="临时更换 TERM 重算关系树（不写入文件）" placeholder="输入 TERM 重算关系树（不写入文件）" value="' + tlEscapeHtml(t.term || '') + '"') +
        tlGpSchemaToggles('breakdown', { showCount: !!showCount, showDirective: showDir, folded: !!folded }) +
        '<span class="gp-list-filter-count">' + total + '/' + total + '</span></div>';
      const fold = tlGpFoldControlHtml(folded, showDir);
      const legend = '<legend class="gp-include-label">' + fold +
        '<span class="gp-include-badge is-term" title="术语关系树（父阶双向递归）">\u{1F4D6}</span>术语关系树 <span class="gp-name-list-total"' + (showCount ? '' : ' hidden') + '>' + total + '</span></legend>';
      const dirHtml = '<div class="gp-include-directive">' + tlEscapeHtml(tlGpMacroDisplayDirective(directive || '')) + '</div>' + tlGpExecDirectiveHtml(showDir, tlGpMacroDisplayDirective(directive || ''));
      return '<fieldset class="gp-include-box gp-name-list-box gp-breakdown-box" data-gp-breakdown="' + tlEscapeHtml(t.term || '') + '">' +
        legend + dirHtml + tlGpDrawerHtml(filterBar, directive) + '<div class="gp-include-body">' + tlBreakdownTreeHtml(t, showCount) + '</div></fieldset>';
    }
    function tlGpBreakdownRerender(box, term) {
      if (!box) return;
      const q = String(term == null ? '' : term).trim();
      const tree = tlBuildTermBreakdown(q);
      box.setAttribute('data-gp-breakdown', q);
      const body = box.querySelector ? box.querySelector('.gp-include-body') : null;
      const showCount = tlGpDrawerBool(box, 'showCount');
      if (body) body.innerHTML = tlBreakdownTreeHtml(tree, showCount);
      const total = (tree.ancestors || []).length + 1 + (tree.children || []).length;
      const cnt = box.querySelector ? box.querySelector('.gp-list-filter-count') : null;
      if (cnt) cnt.textContent = total + '/' + total;
      const sum = box.querySelector ? box.querySelector('.gp-name-list-total') : null;
      if (sum) sum.textContent = String(total);
      tlGpDrawerSync(box);
    }
    function tlExpandGpBreakdown(text, renderInsert) {
      const src = String(text == null ? '' : text);
      if (!TL_BREAKDOWN_RE_ANY.test(src)) return src;
      return src.replace(TL_BREAKDOWN_RE_ONE, (m) => {
        const p = tlParseBreakdownToken(m);
        return renderInsert(tlBuildTermBreakdown(p.term), tlWhereuseCleanDirective(m, p.term), p.showCount, p.folded, p.showDirective);
      });
    }
    function tlExpandGpWhereuse(text, renderInsert) {
      const src = String(text == null ? '' : text);
      if (!TL_WHEREUSE_RE_ANY.test(src)) return src;
      return src.replace(TL_WHEREUSE_RE_ONE, (m) => {
        const p = tlParseWhereuseToken(m);
        return renderInsert(p.term, tlCollectGpWhereuseHits(p.term), p.showCount, tlWhereuseCleanDirective(m, p.term), p.folded, p.showDirective);
      });
    }
    // 点击清单「定位」：调用方（主窗点击委托 / 便利贴 IPC）先 prepare 记录来源，这里只负责 arm＋跳。
    // ★ 2026-11-27：定位链完全复用「手动定位点设定」——主窗走 tlLineAnchorInEvent /
    //   tlLineByOrder + tlScrollLocateTarget / tlBlinkFound（5cm 下移＋5 秒放大闪烁），
    //   便利贴走 focus-sticky-note 带同一份 focusUnit；返回栈仍由 prepare + 此处 arm 负责。
    function tlWhereuseHitAnchor(hit) {
      const a = (hit && hit.anchor) || {};
      if (a.kind === 'card' || (hit && hit.kind === 'title')) return { kind: 'card' };
      if (Array.isArray(a.gpManualLines) && Number.isFinite(+a.line)) return a;
      // 兼容旧 payload（还没带手动锚点）：按 uid 从当前语料重建，不让旧缓存点下去没反应。
      const list = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
      const ev = (Array.isArray(list) ? list : []).find((x) => x && String(x.uid || '') === String((hit || {}).uid || ''));
      const corpus = ev ? tlWhereuseCorpusFromEvents([ev])[0] : null;
      const line = Number.isFinite(+a.line) ? +a.line : (Number.isFinite(+hit.line) ? +hit.line : 0);
      return tlWhereuseManualAnchor(corpus, line, hit.text);
    }
    function tlWhereuseLocateMain(uid, title, anchor, text, list, card) {
      const a = anchor || {};
      // 标题命中：没有正文行号 → 用手动定位核心的「事件卡」路径（不冒充第1行）
      if (a.kind === 'card') {
        const ok = (typeof tlScrollToEventByUid === 'function') ? tlScrollToEventByUid(uid, null, null) : false;
        if (!ok && typeof showToast === 'function') showToast('找不到该行程的日期：' + (title || uid), 'danger');
        return ok;
      }
      if (card) {
        // 可见卡：与手动定位点设定同款「直接试该行 → 行序映射 → 向前候选」，不重绘画面
        const ref = { line: a.line, focus: 'content', text: a.text, gpManualLines: a.gpManualLines };
        let target = (typeof tlLineAnchorInEvent === 'function') ? tlLineAnchorInEvent(card, ref) : null;
        if (!target && a.text && typeof tlFindContentByText === 'function') target = tlFindContentByText(card, a.text);
        if (!target && Array.isArray(a.gpManualLines) && typeof tlLineByOrder === 'function') {
          target = tlLineByOrder(card, a.gpManualLines, +a.line);
        }
        if (!target && Array.isArray(a.gpManualPrevLines)) {
          for (let i = 0; i < a.gpManualPrevLines.length; i += 1) {
            const cand = a.gpManualPrevLines[i];
            target = ((typeof tlLineAnchorInEvent === 'function') ? tlLineAnchorInEvent(card, cand) : null) ||
              (cand.text ? tlFindContentByText(card, cand.text) : null);
            if (target) break;
          }
        }
        if (target) {
          tlScrollLocateTarget(target, list);
          tlBlinkFound(target);
          return true;
        }
      }
      // 事件不在当前画面：走手动定位点设定同一核心（切日期＋重绘＋滚锚点＋闪烁）
      const lineRef = {
        line: a.line, line1: (+a.line || 0) + 1, focus: 'content', text: a.text,
        gpManualLines: a.gpManualLines, gpManualPrevLines: a.gpManualPrevLines
      };
      const ok = (typeof tlScrollToEventByUid === 'function') ? tlScrollToEventByUid(uid, lineRef, text) : false;
      if (!ok && typeof showToast === 'function') showToast('找不到该行程的日期：' + (title || uid), 'danger');
      return ok;
    }
    function tlWhereuseLocateSticky(uid, anchor, opts) {
      const api = (typeof window !== 'undefined') ? window.electronAPI : null;
      if (!api || typeof api.invoke !== 'function' || !uid) return;
      const o = opts || {};
      api.invoke('sticky-note-order').then((res) => {
        const notes = (res && Array.isArray(res.notes)) ? res.notes : [];
        const order = (res && Array.isArray(res.order)) ? res.order : [];
        const same = (n) => n && String(n.key || '') === String(uid);
        const target = order.find(same) || notes.find(same) || null;
        if (!target) return;   // 没设便利贴：只定位主窗，不替用户凭空开一张
        const key = String(target.key || ''), idx = +target.idx || 0;
        const inOrder = order.some((n) => n && String(n.key || '') === key && (+n.idx || 0) === idx);
        // 与手动定位点设定同款：翻页清单没这张就先加进清单（顺带开窗），否则直接聚焦。
        const ready = (!inOrder && !target.isOpen)
          ? api.invoke('toggle-sticky-note', { key: key, idx: idx })
          : Promise.resolve();
        // 标题命中只翻到该贴，不闪具体行（没有行号可闪）
        const unit = (anchor && anchor.kind === 'card') ? undefined : anchor;
        return ready.then(() => api.invoke('focus-sticky-note', {
          key: key, idx: idx, focusUnit: unit, noFocus: o.noFocus === true
        }));
      }).catch(() => {});
    }
    // opts.syncStickyOnly＝便利贴来源的 IPC（主进程已先把来源贴置顶），这里只做 noFocus 的滚＋闪，
    //   ⛔不要再 focus/moveTop 便利贴，否则会出现主窗→便利贴的图层切换。
    function tlWhereuseJump(hit, opts) {
      if (!hit || !hit.uid) { showToast('位置信息不完整，无法定位', 'danger'); return; }
      const o = opts || {};
      const anchor = tlWhereuseHitAnchor(hit);
      tlGpReturnArmAndShow();
      const list = (typeof tlActiveDetailList === 'function') ? tlActiveDetailList() : null;
      let card = null;
      if (list && typeof list.querySelectorAll === 'function') {
        card = Array.prototype.slice.call(list.querySelectorAll('.ev-item[data-uid]')).find(
          (c) => c.getAttribute('data-uid') === String(hit.uid) && c.offsetParent
        ) || null;
      }
      tlWhereuseLocateMain(hit.uid, hit.title || '', anchor, anchor.text || hit.text, list, card);
      tlWhereuseLocateSticky(hit.uid, anchor, { noFocus: o.syncStickyOnly === true });
    }
    // ========== 🆕 2026-11-25：{whereuse NAME="..."} 围栏小事件群名称清单 ==========
    // 语义：列出 NAME 属性符合 pattern 的「围栏小事件群名称」（⛔不是 TERM 出现位置，也不是围栏内文）。
    //   ★ 呈现方式与 whereuse TERM 一致：序号／反白／抽屉临时参数／当前执行／定位按钮。
    //   每条结果带 block 锚点，点击「定位」→ 记录返回位置并跳到该围栏起始行。
    function tlWhereuseNameReadName(s) { return tlWhereuseReadQuoted(s, 'NAME'); }
    // ★ NAME 值里用户输入的万用字元 * 可能被 markdown 渲染成 <em>/<i>（<strong>/<b> 则是 **）。
    //   必须「还原」成 *（不是去掉标签取纯名）——* 是万用字元语义，丢了就变完全比对、找不到围栏。
    function tlWhereuseNameCleanName(v) {
      let s = String(v == null ? '' : v).trim();
      if (!s) return '';
      if (!/[<>]/.test(s)) return s;   // 没有 HTML 标签就原样（保留用户直接输入的 *）
      // 先还原强调标签为 * / **，再解残留实体、去其它标签。
      s = s.replace(/<\s*(em|i)\b[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi, '*$2*');
      s = s.replace(/<\s*(strong|b)\b[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi, '**$2**');
      s = s.replace(/<br\s*\/?>/gi, ' ');
      s = s.replace(/<[^>]*>/g, '').replace(/<[^>]*$/g, '');
      s = s.replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');
      return s.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    }
    function tlWhereuseNameCleanDirective(m, name) {
      return String(m).replace(/(\bNAME\s*=\s*)"[^"\n]*"/i, '$1"' + name + '"')
        .replace(/(\bNAME\s*=\s*)'[^'\n]*'/i, "$1'" + name + "'")
        .replace(/(\bNAME\s*=\s*)“[^”\n]*”/i, '$1“' + name + '”');
    }
    function tlParseWhereuseNameToken(token) {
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
      const name = tlWhereuseNameReadName(s) || readVal('NAME');
      return { name: tlWhereuseNameCleanName(name),
        showCount: bool('showCount'), folded: bool('folded'),
        showDirective: sd ? bool('showDirective') : null };
    }
    // ★ NAME 候选：独立引用 {NAME="X"} / {NAME='X'} / {NAME=X} → 取 NAME 属性值。
    //   ⛔围栏 open 行 '{gpJ|NAME="X"}' 里的 NAME 不算（那是围栏定义，不是「使用」围栏）。
    //   比对统一走 tlGpNamePatternHit（无 * 完全比对、*X* 包含、* 在头尾做锚点）。
    function tlWhereuseNameHit(text, pattern) {
      const s = String(text == null ? '' : text);
      const cands = [];
      // 独立 {NAME=...} 引用（{ 与 NAME 之间只容空白，不会误中围栏开行的 |NAME=）；值与 tlRenderNameRefs 同口径
      s.replace(/\{[ \t]*NAME[ \t]*=[ \t]*([^{}\n]*?)[ \t]*\}/g, (m, rawVal) => {
        const nm = tlQuotedVal(rawVal);
        if (nm) cands.push(nm);
        return m;
      });
      if (!cands.length) return false;  // 没引用 → 不算命中（⛔不要 fallback 到整行文字）
      return cands.some((c) => tlGpNamePatternHit(c, pattern));
    }
    function tlWhereuseNameSearchCorpus(corpus, namePattern) {
      const q = String(namePattern == null ? '' : namePattern).trim();
      if (!q) return [];
      const out = [];
      (Array.isArray(corpus) ? corpus : []).forEach((ev) => {
        if (!ev) return;
        const uid = String(ev.uid || ''), title = String(ev.title || ''), date = String(ev.date || '');
        // ★ 与 TERM 同口径：定位点用手动定位同款锚点，旧花刮号锚点仅留作兼容资料。
        const push = (whereuseAnchor, text, kind, line) => out.push({
          uid: uid, title: title, date: date,
          // 标题命中没有正文行号 → 用 card 锚点走手动定位核心的「事件卡」路径，⛔不冒充第1行
          anchor: (line < 0 ? { kind: 'card' } : tlWhereuseManualAnchor(ev, line, text)),
          whereuseAnchor: whereuseAnchor,
          text: text, kind: kind, line: line
        });
        // 标题里也可能写 {NAME=...} 引用
        if (tlWhereuseNameHit(title, q)) push({ kind: 'card' }, title.slice(0, TL_WHEREUSE_TEXT_MAX), 'title', -1);
        (Array.isArray(ev.lines) ? ev.lines : []).forEach((raw, i) => {
          if (!tlWhereuseNameHit(raw, q)) return;
          // 抽取出命中的 NAME 值用于显示（取第一个候选）
          const m = raw.match(/\{[ \t]*NAME[ \t]*=[ \t]*([^{}\n]*?)[ \t]*\}/);
          const hitName = m ? tlQuotedVal(m[1]) : '';
          const fenceStart = i;
          push({ kind: 'block', start: fenceStart, end: fenceStart, name: hitName, line: fenceStart, focus: 'content' },
            raw.trim().slice(0, TL_WHEREUSE_TEXT_MAX), 'fence', i);
        });
      });
      return out;
    }
    // 全量扫描带缓存（与 TERM 同口径：内容指纹 + 查询词 → 避免同批数据重复扫）。
    let _tlWhereuseNameCacheKey = null, _tlWhereuseNameCache = null;
    function tlCollectGpWhereuseNameHits(namePattern) {
      const q = String(namePattern == null ? '' : namePattern).trim();
      if (!q) return [];
      const key = tlTermsFingerprint() + '|NAME|' + q.toLowerCase();
      if (_tlWhereuseNameCacheKey === key && _tlWhereuseNameCache) return _tlWhereuseNameCache;
      const list = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
      _tlWhereuseNameCacheKey = key;
      return (_tlWhereuseNameCache = tlWhereuseNameSearchCorpus(tlWhereuseCorpusFromEvents(list), q));
    }
    // NAME 正则替换器（与 TERM 同口径：纯替换成占位符；框注入由主渲染链统一处理）。
    function tlExpandGpWhereuseNames(text, renderInsert) {
      const src = String(text == null ? '' : text);
      if (!TL_WHEREUSE_NAME_RE_ANY.test(src)) return src;
      return src.replace(TL_WHEREUSE_NAME_RE_ONE, (m) => {
        const p = tlParseWhereuseNameToken(m);
        return renderInsert(p.name, tlCollectGpWhereuseNameHits(p.name), p.showCount,
          tlWhereuseNameCleanDirective(m, p.name), p.folded, p.showDirective);
      });
    }
    // ========== 🆕 2026-11-26：{whereuse TEXT="..."} 任意文本内容搜索 ==========
    // 语义：列出所有包含搜索词（万用字元 *）的**任意文本行**——⛔不需要 [[TERM]] 或 {NAME=} 等标记。
    //   是 whereuse TERM / NAME 的最宽泛版本：搜纯文本，命中就是"使用了这段文字"。
    //   ★ 呈现方式与 TERM/NAME 完全一致：序号／反白／抽屉临时参数／当前执行／定位按钮。
    function tlWhereuseTextReadText(s) { return tlWhereuseReadQuoted(s, 'TEXT'); }
    function tlWhereuseTextCleanText(v) {
      let s = String(v == null ? '' : v).trim();
      if (!s) return '';
      if (!/[<>]/.test(s)) return s;   // 没有 HTML 标签就原样（保留用户直接输入的 *）
      s = s.replace(/<\s*(em|i)\b[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi, '*$2*');
      s = s.replace(/<\s*(strong|b)\b[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi, '**$2**');
      s = s.replace(/<br\s*\/?>/gi, ' ');
      s = s.replace(/<[^>]*>/g, '').replace(/<[^>]*$/g, '');
      s = s.replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');
      return s.replace(/\s+/g, ' ').trim();
    }
    function tlWhereuseTextCleanDirective(m, text) {
      return String(m).replace(/(\bTEXT\s*=\s*)"[^"\n]*"/i, '$1"' + text + '"')
        .replace(/(\bTEXT\s*=\s*)'[^'\n]*'/i, "$1'" + text + "'")
        .replace(/(\bTEXT\s*=\s*)“[^”\n]*”/i, '$1“' + text + '”');
    }
    function tlParseWhereuseTextToken(token) {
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
      const text = tlWhereuseTextReadText(s) || readVal('TEXT');
      return { text: tlWhereuseTextCleanText(text),
        showCount: bool('showCount'), folded: bool('folded'),
        showDirective: sd ? bool('showDirective') : null };
    }
    // ★ TEXT Hit：直接用万用字元比对整行文字（tlGpNamePatternHit 已支持 */*X/X*/X*/*X* 等全部模式）。
    //   是 whereuse 三兄弟里最宽松的——不需要任何标记，纯文本包含就算命中。
    function tlWhereuseTextHit(text, pattern) {
      return tlGpNamePatternHit(text, pattern);
    }
    function tlWhereuseTextSearchCorpus(corpus, textPattern) {
      const q = String(textPattern == null ? '' : textPattern).trim();
      if (!q) return [];
      const out = [];
      (Array.isArray(corpus) ? corpus : []).forEach((ev) => {
        if (!ev) return;
        const uid = String(ev.uid || ''), title = String(ev.title || ''), date = String(ev.date || '');
        // ★ 与 TERM 同口径：定位点用手动定位同款锚点，旧花刮号锚点仅留作兼容资料。
        const push = (whereuseAnchor, text, kind, line) => out.push({
          uid: uid, title: title, date: date,
          // 标题命中没有正文行号 → 用 card 锚点走手动定位核心的「事件卡」路径，⛔不冒充第1行
          anchor: (line < 0 ? { kind: 'card' } : tlWhereuseManualAnchor(ev, line, text)),
          whereuseAnchor: whereuseAnchor,
          text: text, kind: kind, line: line
        });
        // 标题里也搜
        if (tlWhereuseTextHit(title, q)) push({ kind: 'card' }, title.slice(0, TL_WHEREUSE_TEXT_MAX), 'title', -1);
        (Array.isArray(ev.lines) ? ev.lines : []).forEach((raw, i) => {
          if (!tlWhereuseTextHit(raw, q)) return;
          const text = String(raw).replace(/^\s*(?:[-*+]\s+\[[ xX]\]\s?|[-*+]\s+|#{1,6}\s+)/, '').trim().slice(0, TL_WHEREUSE_TEXT_MAX);
          const fence = (Array.isArray(ev.fences) ? ev.fences : []).find((r) => i > r.start && i < r.end);
          if (fence) push({ kind: 'block', start: fence.start, end: fence.end,
            name: String(fence.name || '').trim(), line: i, text: text, focus: 'content' }, text, 'fence', i);
          else push({ kind: 'check', line: i, text: text, focus: 'content' }, text, 'line', i);
        });
      });
      return out;
    }
    let _tlWhereuseTextCacheKey = null, _tlWhereuseTextCache = null;
    function tlCollectGpWhereuseTextHits(textPattern) {
      const q = String(textPattern == null ? '' : textPattern).trim();
      if (!q) return [];
      const key = tlTermsFingerprint() + '|TEXT|' + q.toLowerCase();
      if (_tlWhereuseTextCacheKey === key && _tlWhereuseTextCache) return _tlWhereuseTextCache;
      const list = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
      _tlWhereuseTextCacheKey = key;
      return (_tlWhereuseTextCache = tlWhereuseTextSearchCorpus(tlWhereuseCorpusFromEvents(list), q));
    }
    function tlExpandGpWhereuseTexts(text, renderInsert) {
      const src = String(text == null ? '' : text);
      if (!TL_WHEREUSE_TEXT_RE_ANY.test(src)) return src;
      return src.replace(TL_WHEREUSE_TEXT_RE_ONE, (m) => {
        const p = tlParseWhereuseTextToken(m);
        return renderInsert(p.text, tlCollectGpWhereuseTextHits(p.text), p.showCount,
          tlWhereuseTextCleanDirective(m, p.text), p.folded, p.showDirective);
      });
    }
    // 扫 tlCalEvents 全部行程的 gp 围栏 NAME → {include} 索引（与 tlCollectGpNames 同扫描口径）。
    function tlCollectGpIncludeIndex() {
      const map = new Map();
      map.nameChoices = { NAME: [], TERM: [] };
      const seenNames = { NAME: new Set(), TERM: new Set() };
      (tlCalEvents || []).forEach((ev) => {
        if (!ev || !ev.notes) return;
        const lines = String(ev.notes).replace(/\r\n/g, '\n').split('\n');
        const scan = (typeof tlGpFenceScan === 'function') ? tlGpFenceScan(lines) : { ranges: [] };
        (scan.ranges || []).forEach((r) => {
          const body = lines.slice(r.start + 1, r.end).join('\n');
          // 一个围栏可同时被两种语法命中：{include name="NAME"} 与 {include TERM=NAME}。
          const nm = String(r.name || '').trim();
          if (nm) {
            const nkey = nm.toLowerCase();
            if (!seenNames.NAME.has(nkey)) { seenNames.NAME.add(nkey); map.nameChoices.NAME.push(nm); }
            const key = nkey;
            let arr = map.get(key);
            if (!arr) { arr = []; map.set(key, arr); }
            arr.push(body);
          }
          const tm = String(r.termName || '').trim();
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
    // 單行 checkbox → 帶編輯小圓點 + 可交互勾選框的 HTML；非 task 行原樣回傳。
    //   i 為「整段 notes 的全域行索引」（保存回寫以此為準）。
    function tlTaskLineHtml(line, uid, i, forceEditable, opts) {
      const m = line.match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
      if (!m) return line;
      const done = m[2] !== ' ';
      const event = uid && tlCalEvents.find((item) => item.uid === uid);
      // 🆕 plain＝gp 组内的 checkbox：整组只有外层一颗编辑圆点，故「不挂行内 ✎」，
      //    但 checkbox 本身与一般 checkbox 完全一样可勾选（2026-11-06 使用者要求 Group 与否同作用）。
      //    外观共用 .ev-md-check/.ev-cb，避免被 renderMarkdown 当成 <ul><li> 多出项目符号。
      //    勾选后 [[cp:今天]] 落在 {gp} 之后；依新位置规则（行尾 [[]] 序列前仍算结构标记）分组不受影响。
      const plain = !!(opts && opts.plain);
      // 🆕 gp 区块传 baseLine＝该区块在整份 notes 的起始行号；勾选回写必须用「全域行号」定位，
      //    否则 tlToggleNoteCheck 会改到别的行。
      const baseLine = (opts && Number.isInteger(opts.baseLine)) ? opts.baseLine : 0;
      const lineNo = baseLine + i;
      // 🆕 roDot：唯讀（include 外部檔）行程也要有「編輯小圓點」當右鍵入口，
      //    讓「跳轉到便利貼／臨時開啟」等非編輯功能仍可用，且 data-line 供 tlCtxUnitOf 精確反推該筆小事件。
      //    ⛔ 左鍵不進編輯（唯讀），改開同一套事件右鍵選單；節日／tooltip（uid=null）不走這條。
      const roDot = !!(opts && opts.roDot);
      // ★ 2026-12-01：编号由 JS 按 block 序号写进 counter-set，避免 CSS counter 受隐藏/重置影响。
      const seq = (opts && opts.seqByLine && opts.seqByLine.get(lineNo)) || 0;
      const seqAttr = seq ? ' data-gp-seq="' + seq + '" style="counter-set: gp-edit-item ' + (seq - 1) + '"' : '';
      const seqText = seq ? '<span class="gp-edit-seq-text">' + seq + '</span>' : '';
      const editButton = roDot
        ? '<button type="button" class="ev-md-edit" data-ro="1"' + seqAttr + ' title="只读 · 右键可用「跳转到便利贴」等定位功能" data-uid="' + tlEscapeHtml(uid) + '" data-line="' + i + '" onclick="tlOpenRoDotMenu(event)">' + seqText + '\u270e</button>'
        : (!plain && uid && event && (!event.ro || forceEditable)
          ? '<button type="button" class="ev-md-edit"' + seqAttr + ' title="编辑 checkbox 子事件" data-uid="' + tlEscapeHtml(uid) + '" data-line="' + i + '" onclick="tlOpenEditNoteCheckDialog(event,\'' +
            tlEscapeHtml(uid) + '\',' + i + ')">' + seqText + '\u270e</button>'
          : '');
      // 🆕 plain 只代表「共用外层圆点、不挂行内 ✎」；勾选互动与一般 checkbox 完全相同，
      //    data-line／onclick 一律用全域行号 lineNo（gp 区块由 baseLine 补上偏移）。
      const cbAttr = uid
        ? ' class="ev-cb interactive" data-uid="' + tlEscapeHtml(uid) + '" data-line="' + lineNo + '"' +
          ' onclick="tlToggleNoteCheck(event,\'' + tlEscapeHtml(uid) + '\',' + lineNo + ')"' +
          ' onkeydown="tlCalCheckKey(event,\'' + tlEscapeHtml(uid) + '\',' + lineNo + ')"' +
          ' role="checkbox" aria-checked="' + (done ? 'true' : 'false') + '" tabindex="0"'
        : ' class="ev-cb"';
      return m[1] + '<span class="ev-md-check' + (done ? ' done' : '') + '">' +
        editButton +
        '<span' + cbAttr + '>' + (done ? '\u2713' : '') + '</span>' +
        '<span class="ev-md-check-text">' + tlRenderInlineMarkdown(tlRenderNoteMarkers(m[3])) + '</span></span>';
    }
    function tlNotesWithChecks(text, uid, opts) {
      let inFence = false;
      return text.split('\n').map((line, i) => {
        if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return line; }
        if (inFence) return line;
        // plain 模式靠 opts.baseLine 把局部 i 补成全域行号（勾选回写要定位原文行）；非 plain 时 baseLine=0
        return tlTaskLineHtml(line, uid, i, opts && opts.forceEditable, opts);
      }).join('\n');
    }
    // 🔁 重复事件小图标（## EVENT(REPEAT)）：双箭头环形，随文色（灰），用于月格 chip / 时间网格 / 列表行 / 悬停提示
    function tlRepeatIcon(ev) {
      if (!ev || !ev.repeatMode) return '';
      return '<svg class="ev-repeat-ic" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="\u91cd\u590d"><title>\u91cd\u590d\u4e8b\u4ef6</title><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>';
    }
    function tlSpanChipHtml(ev, pos, idx, total, occDate) {
      // 单日 → 普通 chip（圆点+标题）；跨天 start/middle/end → 连续色条
      const links = tlEventTodoLinks(ev);
      if (pos === 'single') {
        return '<div class="ev-chip' + (ev.done ? ' done' : '') + '" data-uid="' + tlEscapeHtml(ev.uid) + '" data-occ-date="' + tlEscapeHtml(occDate || ev.date) + '" onclick="tlOpenEventFromChip(event,\'' + tlEscapeHtml(ev.uid) + '\')"><span class="dot" style="background:' + tlEscapeHtml(ev.color) + '"></span>' + (ev.done ? '\u2713 ' : '') + tlRepeatIcon(ev) + tlRenderInlineMarkdown(ev.title) + links + '</div>';
      }
      const cls = 'ev-chip span ' + pos + (ev.done ? ' done' : '');
      const dot = '<span class="dot" style="background:' + tlEscapeHtml(ev.color) + '"></span>';
      const titlePart = (ev.done ? '\u2713 ' : '') + tlRepeatIcon(ev) + tlRenderInlineMarkdown(ev.title) + tlSpanSuffix(idx, total) + links;
      // 每一段（start/middle/end）都顯示「標題 k/N」——空色條看不出是哪條行程的延續
      const inner = (pos === 'start' ? dot : '') + titlePart;
      return '<div class="' + cls + '" data-uid="' + tlEscapeHtml(ev.uid) + '" data-occ-date="' + tlEscapeHtml(occDate || ev.date) + '" style="--ev-color:' + tlEscapeHtml(ev.color) + '" onclick="tlOpenEventFromChip(event,\'' + tlEscapeHtml(ev.uid) + '\')">' + inner + '</div>';
    }

    // ===== 标签过滤 / 跨天展开 / 时间网格 辅助 =====
    // 事件是否满足当前标签过滤（空＝全部；OR 逻辑）
    // 🆕 父阶标签 BOM 展开：选中某标签＝匹配「自身＋全部子阶＋孙阶…」的事件（沿 ## TAGS 树向下收集）
    function tlTagDescendants(name) {
      const m = tlTagMeta();
      const out = [name];
      const queue = [name];
      const seen = new Set(queue);
      let guard = 0;
      while (queue.length && guard++ < 1000) {
        const cur = queue.shift();
        Object.keys(m).forEach((k) => { if (m[k] === cur && !seen.has(k)) { seen.add(k); out.push(k); queue.push(k); } });
      }
      return out;
    }
    function tlEventMatchesTag(ev) {
      if (!tlCalTagFilter.length) return true;
      const tags = ev.tags || [];
      return tlCalTagFilter.some((f) => {
        const fam = tlTagDescendants(f);
        return tags.some((tg) => fam.indexOf(tlTagName(tg)) >= 0);
      });
    }
    // 分类显示过滤（顶栏 EVENT / REPEAT 三态勾选）：
    //   EVENT 勾选＝显示普通行程；REPEAT 三态＝none 隐藏全部 / next 只显示未来最近一次 / some 最近前一次+未来4次（最多5次）。
    // ⚠️ 重复行程是否「可见」由 tlEventVisible 决定（none 才隐藏），「显示几次」由 tlEventOccurrences 决定。
    function tlEventVisible(ev) {
      if (ev && ev.repeatMode) return tlCalShowRepeat !== 'none';
      return tlCalShowEvents;
    }
    // 事件是否应显示＝标签过滤 ∩ 分类过滤（所有「按日期分组」入口统一走这里）
    // ⚠️ 「只显示未完成」全模式生效（年/月/周/日/列表）：勾选后隐藏已完成（done ✓）的行程；假日无完成态不受影响
    function tlEventShown(ev) { if (tlCalUndoneOnly && ev && ev.done) return false; return tlEventMatchesTag(ev) && tlEventVisible(ev); }
    // 取某天出现的所有事件（含跨天展开），并套用标签过滤
    function tlEventsOnDay(dateStr) {
      const out = [];
      tlCalEvents.forEach((ev) => {
        if (!tlEventShown(ev)) return;
        tlEventOccurrences(ev).forEach((o) => { if (o.date === dateStr) out.push({ ev: o.ev, pos: o.pos, idx: o.idx, total: o.total }); });
      });
      return out;
    }
    function tlAddDays(d, n) { const r = new Date(d.getFullYear(), d.getMonth(), d.getDate()); r.setDate(r.getDate() + n); return r; }
    function tlWeekDays(d) {
      const cur = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      const dow = (cur.getDay() + 6) % 7; // 周一=0
      cur.setDate(cur.getDate() - dow);
      const out = [];
      for (let i = 0; i < 7; i++) out.push(new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + i));
      return out;
    }
    // 重叠布局：把时间冲突的事件分配到并排列（移植自 calendar 插件的 layoutDay）
    function tlLayoutDay(evs) {
      const items = evs.map((e) => ({
        e,
        start: tlTimeToMin(e.startTime),
        end: Math.max(tlTimeToMin(e.endTime), tlTimeToMin(e.startTime) + 15),
      })).sort((a, b) => a.start - b.start || a.end - b.end);
      const result = [];
      let cluster = [], clusterEnd = -1;
      const flush = () => {
        if (!cluster.length) return;
        const cols = [];
        cluster.forEach((it) => {
          let placed = false;
          for (let ci = 0; ci < cols.length; ci++) {
            if (cols[ci] <= it.start) { cols[ci] = it.end; it.col = ci; placed = true; break; }
          }
          if (!placed) { it.col = cols.length; cols.push(it.end); }
        });
        cluster.forEach((it) => { it.cols = cols.length; result.push(it); });
        cluster = [];
        clusterEnd = -1;
      };
      items.forEach((it) => {
        if (it.start >= clusterEnd) flush();
        cluster.push(it);
        clusterEnd = Math.max(clusterEnd, it.end);
      });
      flush();
      return result;
    }
    // 事件条上的 🔗 关联标记
    function tlEventTodoLinks(ev) {
      const ids = ev.todoIds || [];
      if (!ids.length) return '';
      return ids.map((id) => {
        const t = (typeof todos !== 'undefined') ? todos.find((x) => x.id === id) : null;
        const name = t ? tlTodoTitle(t) : id;
        return '<span class="ev-link" data-card-id="' + tlEscapeHtml(id) + '" title="\ud83d\udd17 ' + tlEscapeHtml(name) + '" onclick="event.stopPropagation(); if (typeof openCardWindow === \'function\') openCardWindow(this.getAttribute(\'data-card-id\'));">\ud83d\udd17</span>';
      }).join('');
    }
    function tlTodoTitle(t) {
      if (!t) return '';
      const title = t.title || (typeof t.text === 'string' ? t.text.split('\n')[0] : '') || '';
      return (title.trim()) || '(未命名卡片)';
    }
    // 标签过滤条
    function tlRenderTagBar() {
      const bar = document.getElementById('tlEvTagBar');
      const filter = document.getElementById('tlEvTagFilter');
      if (!bar || !filter) return;
      const tags = new Set();
      tlCalEvents.forEach((ev) => (ev.tags || []).forEach((t) => { if (tlTagName(t)) tags.add(tlTagName(t)); }));
      // 🆕 父阶标签（无事件直接挂靠，但是其他标签的父/祖阶）也要显示：并入 ## TAGS 树登记的全部标签
      tlAllTagNames().forEach((t) => tags.add(t));
      const options = document.getElementById('tl-ev-tag-options');
      if (options) options.innerHTML = Array.from(tags).sort().map((t) => '<option value="' + tlEscapeHtml(t) + '"></option>').join('');
      if (!tags.size) { bar.style.display = 'none'; filter.innerHTML = ''; return; }
      bar.style.display = '';
      const tlIsTagInherited = (t) => {
        if (tlCalTagFilter.indexOf(t) >= 0) return false;
        return tlCalTagFilter.some((f) => tlTagDescendants(f).indexOf(t) >= 0);
      };
      filter.innerHTML = Array.from(tags).map((t) => {
        const active = tlCalTagFilter.indexOf(t) >= 0;
        const desc = !active && tlIsTagInherited(t);
        const cls = active ? ' active' : (desc ? ' active-desc' : '');
        return '<span class="ev-tag-chip' + cls + '" data-tag="' + tlEscapeHtml(t) + '">' + tlEscapeHtml(t) + '</span>';
      }).join('');
    }
    function tlFormTagNames() {
      const tags = new Set();
      tlCalEvents.forEach((ev) => (ev.tags || []).forEach((t) => { if (tlTagName(t)) tags.add(tlTagName(t)); }));
      return Array.from(tags).sort((a, b) => a.localeCompare(b, 'zh-Hans'));
    }
    // 子标签（分类）历史：只从「该标签」所属事件的 cat 收集，供内联输入的 datalist 下拉选择
    // （标签与子标签有从属关系：某标签的子分类候选只来自挂了同名标签的事件；tagName 为空 → 空列表）
    function tlFormCatNames(tagName) {
      const cats = new Set();
      if (!tagName) return [];
      tlCalEvents.forEach((ev) => (ev.tags || []).forEach((t) => { if (tlTagName(t) === tagName) { const c = tlTagCat(t); if (c) cats.add(c); } }));
      return Array.from(cats).sort((a, b) => a.localeCompare(b, 'zh-Hans'));
    }
    function tlFormSubcatNames(tagName, cat) {
      const subcats = new Set();
      if (!tagName || !cat) return [];
      tlCalEvents.forEach((ev) => (ev.tags || []).forEach((t) => {
        if (tlTagName(t) === tagName && tlTagCat(t) === cat) {
          const subcat = tlTagSubcat(t);
          if (subcat) subcats.add(subcat);
        }
      }));
      return Array.from(subcats).sort((a, b) => a.localeCompare(b, 'zh-Hans'));
    }
    function tlRenderTagPicker() {
      const picker = document.getElementById('tl-ev-tag-picker');
      const selected = document.getElementById('tl-ev-tag-selected');
      const menu = document.getElementById('tl-ev-tag-menu');
      const input = document.getElementById('tlEvFTags');
      if (!picker || !selected || !menu || !input) return;
      selected.innerHTML = tlEvFormTags.map((t, i) => {
        if (i === tlEvTagEditIndex) {
          const isSubcat = tlEvTagEditLevel === 'subcat';
          const value = isSubcat ? tlTagSubcat(t) : tlTagCat(t);
          const listId = isSubcat ? 'tl-ev-subcat-options' : 'tl-ev-cat-options';
          return '<span class="tl-ev-tag-selected-chip"><input type="text" class="tl-ev-tag-cat-input" data-tl-ev-tag-cat="' + i + '" maxlength="40" value="' + tlEscapeHtml(value) + '" placeholder="' + (isSubcat ? '第3段标签' : '次标签') + '" list="' + listId + '"></span>';
        }
        const name = tlEscapeHtml(tlTagName(t));
        const cat = tlTagCat(t);
        const subcat = tlTagSubcat(t);
        const catHtml = cat ? '<span class="ev-tag-cat" data-tl-ev-tag-subcat-edit="' + i + '" title="点击输入第3段标签">·' + tlEscapeHtml(cat) + '</span>' : '';
        const subcatHtml = subcat ? '<span class="ev-tag-cat" data-tl-ev-tag-subcat-edit="' + i + '" title="点击编辑第3段标签">·' + tlEscapeHtml(subcat) + '</span>' : '';
        return '<span class="tl-ev-tag-selected-chip">' + '<span class="tl-ev-tag-name" data-tl-ev-tag-edit="' + i + '" title="点击输入次标签">' + name + '</span>' + catHtml + subcatHtml + '<button type="button" data-tl-ev-tag-remove="' + tlEscapeHtml(tlTagName(t)) + '" aria-label="删除标签">×</button></span>';
      }).join('');
      // 子标签（分类）历史下拉：原生 datalist，与标签菜单同源（calendar.md 已有事件）
      // ⚠️ 只列当前编辑标签所属的子分类，不混入其他标签的子分类（从属关系）
      let catList = picker.querySelector('#tl-ev-cat-options');
      if (!catList) { catList = document.createElement('datalist'); catList.id = 'tl-ev-cat-options'; picker.appendChild(catList); }
      const editingTag = tlEvTagEditIndex >= 0 ? tlEvFormTags[tlEvTagEditIndex] : null;
      const catNames = tlFormCatNames(editingTag ? tlTagName(editingTag) : null);
      catList.innerHTML = catNames.map((c) => '<option value="' + tlEscapeHtml(c) + '"></option>').join('');
      let subcatList = picker.querySelector('#tl-ev-subcat-options');
      if (!subcatList) { subcatList = document.createElement('datalist'); subcatList.id = 'tl-ev-subcat-options'; picker.appendChild(subcatList); }
      const subcatNames = editingTag ? tlFormSubcatNames(tlTagName(editingTag), tlTagCat(editingTag)) : [];
      subcatList.innerHTML = subcatNames.map((c) => '<option value="' + tlEscapeHtml(c) + '"></option>').join('');
      const query = input.value.trim().toLowerCase();
      const names = tlFormTagNames().filter((t) => !query || t.toLowerCase().includes(query));
      menu.innerHTML = names.length ? names.map((t) => '<button type="button" class="tl-ev-tag-option' + (tlEvFormTags.some((x) => tlTagName(x) === t) ? ' selected' : '') + '" data-tl-ev-tag-option="' + tlEscapeHtml(t) + '">' + (tlEvFormTags.some((x) => tlTagName(x) === t) ? '✓ ' : '') + tlEscapeHtml(t) + '</button>').join('') : '<div class="tl-ev-tag-option">暂无可选标签</div>';
      if (tlEvTagEditIndex >= 0) {
        const ci = selected.querySelector('.tl-ev-tag-cat-input[data-tl-ev-tag-cat="' + tlEvTagEditIndex + '"]');
        if (ci) {
          ci.focus(); ci.select();
          // 有历史分类时自动弹下拉（showPicker 需用户手势；此处由点击标签名触发，正处手势链路内）
          const suggestions = tlEvTagEditLevel === 'subcat' ? subcatNames : catNames;
          try { if (suggestions.length && typeof ci.showPicker === 'function') ci.showPicker(); } catch (err) { /* 无手势等场景忽略，仍可手动点箭头 */ }
          const editIndex = tlEvTagEditIndex;
          const editLevel = tlEvTagEditLevel;
          ci.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); tlCommitTagCat(editIndex, ci.value, editLevel); }
            else if (e.key === 'Escape') { e.preventDefault(); tlEvTagEditIndex = -1; tlRenderTagPicker(); }
          });
          // datalist 选中历史分类后立即提交（change 在 blur 前触发；重复提交无副作用）
          ci.addEventListener('change', () => tlCommitTagCat(editIndex, ci.value, editLevel));
          ci.addEventListener('blur', () => tlCommitTagCat(editIndex, ci.value, editLevel));
        }
      }
    }
    function tlCommitTagCat(i, val, level) {
      if (tlEvFormTags[i]) {
        const value = (val || '').trim();
        if (level === 'subcat') tlEvFormTags[i].subcat = value;
        else {
          if (tlEvFormTags[i].cat !== value) tlEvFormTags[i].subcat = '';
          tlEvFormTags[i].cat = value;
        }
      }
      tlEvTagEditIndex = -1;
      tlRenderTagPicker();
    }
    function tlAddFormTag(value) {
      String(value || '').split(/[,，]/).map((t) => t.trim()).filter(Boolean).forEach((t) => { if (!tlEvFormTags.some((x) => tlTagName(x) === t)) tlEvFormTags.push({ name: t, cat: '', subcat: '' }); });
      document.getElementById('tlEvFTags').value = '';
      tlRenderTagPicker();
    }
    function tlRemoveFormTag(tag) {
      tlEvFormTags = tlEvFormTags.filter((t) => tlTagName(t) !== tag);
      tlRenderTagPicker();
    }
    function tlToggleFormTag(tag) {
      if (tlEvFormTags.some((t) => tlTagName(t) === tag)) tlRemoveFormTag(tag); else tlAddFormTag(tag);
    }
    function tlRenderTagOptions() {
      const options = document.getElementById('tl-ev-tag-options');
      if (!options) return;
      const tags = new Set();
      tlCalEvents.forEach((ev) => (ev.tags || []).forEach((t) => { if (tlTagName(t)) tags.add(tlTagName(t)); }));
      options.innerHTML = Array.from(tags).sort().map((t) => '<option value="' + tlEscapeHtml(t) + '"></option>').join('');
    }
    // ===== 标签右键菜单 + 编辑标签画面（树形父阶）=====
    function tlInjectTagTreeStyle() {
      if (document.getElementById('tl-tag-tree-style')) return;
      const s = document.createElement('style');
      s.id = 'tl-tag-tree-style';
      s.textContent = [
        '.tl-tag-ctx-menu{position:fixed;z-index:9999;min-width:150px;background:var(--ev-card,#1e293b);color:var(--ev-text,#e2e8f0);border:1px solid var(--ev-border,#334155);border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.35);padding:6px;font-size:13px}',
        '.tl-tag-ctx-menu button{display:block;width:100%;text-align:left;background:none;border:0;color:inherit;padding:8px 10px;border-radius:6px;cursor:pointer;font-size:13px}',
        '.tl-tag-ctx-menu button:hover{background:var(--ev-hover,#334155)}',
        '.tl-tag-ctx-menu button:disabled{opacity:.42;cursor:default}',
        '.tl-tag-ctx-menu button:disabled:hover{background:none}',
        // TERM 選單要在術語表彈層（.tl-ev-form-overlay z12000）之上：殼的 9999 會被背罩蓋住 → 彈層內右鍵等於沒選單。
        //   13000 與 .tl-startwork-ctx-menu 同口徑（既有「選單壓過彈層」的先例）；只抬這顆 ID，不動共用殼。
        '#tlTermCtxMenu{z-index:13000}',
        '#tlTagEditOverlay{position:fixed;inset:0;z-index:9000;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.45)}',
        '#tlTagEditOverlay .tl-tag-edit-box{background:var(--ev-card,#1e293b);color:var(--ev-text,#e2e8f0);border:1px solid var(--ev-border,#334155);border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.45);width:min(440px,92vw);max-height:86vh;overflow:auto;padding:18px 20px}',
        '#tlTagEditOverlay h3{margin:0 0 4px;font-size:16px}',
        '.tl-tag-edit-sec{margin-top:16px}',
        '.tl-tag-edit-sec .lbl{font-size:12px;opacity:.7;margin-bottom:8px}',
        '.tl-tag-children{display:flex;flex-wrap:wrap;gap:8px}',
        '.tl-tag-child{display:inline-flex;align-items:center;gap:6px;background:var(--ev-hover,#334155);border-radius:999px;padding:5px 12px;cursor:pointer;font-size:13px}',
        '.tl-tag-child:hover{outline:1px solid var(--primary,#3b82f6)}',
        '.tl-tag-cat-item{display:inline-flex;align-items:center;background:var(--ev-hover,#334155);border-radius:999px;padding:5px 12px;font-size:13px}',
        '.tl-tag-edit-actions{margin-top:20px;display:flex;justify-content:flex-end;gap:10px}',
        '.tl-tag-edit-actions button{padding:8px 16px;border-radius:8px;border:1px solid var(--ev-border,#334155);background:var(--ev-hover,#334155);color:inherit;cursor:pointer;font-size:13px}',
        '.tl-tag-edit-actions button.primary{background:var(--primary,#3b82f6);color:#fff;border-color:transparent}',
      ].join('');
      document.head.appendChild(s);
    }
    function tlEnsureTagCtxMenu() {
      let menu = document.getElementById('tlTagCtxMenu');
      if (menu) return menu;
      tlInjectTagTreeStyle();
      menu = document.createElement('div');
      menu.id = 'tlTagCtxMenu';
      menu.className = 'tl-tag-ctx-menu';
      menu.style.display = 'none';
      menu.innerHTML = '<button type="button" data-tl-tag-edit="1">✎ 编辑标签属性</button>';
      document.body.appendChild(menu);
      menu.addEventListener('click', (ev) => {
        if (ev.target.getAttribute && ev.target.getAttribute('data-tl-tag-edit')) { menu.style.display = 'none'; tlOpenTagEdit(menu.__tag); }
      });
      document.addEventListener('click', () => { menu.style.display = 'none'; }, true);
      return menu;
    }
    function tlShowTagCtxMenu(name, x, y) {
      const menu = tlEnsureTagCtxMenu();
      menu.__tag = name;
      menu.style.display = 'block';
      const pw = menu.offsetWidth || 160, ph = menu.offsetHeight || 40;
      let left = x, top = y;
      if (left + pw > window.innerWidth - 8) left = window.innerWidth - pw - 8;
      if (top + ph > window.innerHeight - 8) top = window.innerHeight - ph - 8;
      menu.style.left = Math.max(4, left) + 'px';
      menu.style.top = Math.max(4, top) + 'px';
    }
    function tlEnsureTagEditOverlay() {
      let ov = document.getElementById('tlTagEditOverlay');
      if (ov) return ov;
      tlInjectTagTreeStyle();
      ov = document.createElement('div');
      ov.id = 'tlTagEditOverlay';
      document.body.appendChild(ov);
      ov.addEventListener('click', (e) => { if (e.target === ov) ov.style.display = 'none'; });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ov.style.display !== 'none') ov.style.display = 'none'; });
      return ov;
    }
    // 编辑标签画面：显示「子标签列表」（以其为父的标签名）＋「分类」（该标签事件的 cat，与表单下拉同源）＋ 可设定「父阶标签」（select，排除自身与后代防成环）
    function tlOpenTagEdit(name) {
      if (!name) return;
      const ov = tlEnsureTagEditOverlay();
      const parent = tlTagParent(name);
      const children = tlTagChildren(name);
      const cats = tlFormCatNames(name);
      const m = tlTagMeta();
      const candidates = tlAllTagNames().filter((t) => t !== name && !tlIsDescendant(t, name, m));
      const opts = ['<option value="">（无／根标签）</option>'].concat(
        candidates.map((t) => '<option value="' + tlEscapeHtml(t) + '"' + (t === parent ? ' selected' : '') + '>' + tlEscapeHtml(t) + '</option>')
      ).join('');
      const childHtml = children.length
        ? '<div class="tl-tag-children">' + children.map((c) => '<span class="tl-tag-child" data-tl-tag-child="' + tlEscapeHtml(c) + '">' + tlEscapeHtml(c) + '</span>').join('') + '</div>'
        : '<div class="lbl">（暂无子标签）</div>';
      // 分类 chip：只读展示（勿用 .tl-tag-child，避免命中「点子标签递归打开」的委托）
      const catHtml = cats.length
        ? '<div class="tl-tag-children">' + cats.map((c) => '<span class="tl-tag-cat-item">' + tlEscapeHtml(c) + '</span>').join('') + '</div>'
        : '<div class="lbl">（暂无分类）</div>';
      ov.innerHTML =
        '<div class="tl-tag-edit-box">' +
          '<h3>编辑标签「' + tlEscapeHtml(name) + '」</h3>' +
          '<div class="tl-tag-edit-sec"><div class="lbl">子标签列表（以其为父的标签）</div>' + childHtml + '</div>' +
          '<div class="tl-tag-edit-sec"><div class="lbl">分类（该标签的子分类）</div>' + catHtml + '</div>' +
          '<div class="tl-tag-edit-sec"><div class="lbl">父阶标签（上级）</div>' +
            '<select id="tlTagParentSel" style="width:100%;padding:8px;border-radius:8px;background:var(--ev-hover,#334155);color:inherit;border:1px solid var(--ev-border,#334155);font-size:13px">' + opts + '</select>' +
          '</div>' +
          '<div class="tl-tag-edit-actions"><button type="button" id="tlTagEditClose">关闭</button></div>' +
        '</div>';
      ov.style.display = 'flex';
      ov.querySelector('#tlTagEditClose').addEventListener('click', () => { ov.style.display = 'none'; });
      ov.querySelector('#tlTagParentSel').addEventListener('change', (e) => {
        const ok = tlSetTagParent(name, e.target.value);
        if (!ok) { showToast('不能将上级设为自身的下级（会造成循环）', 'danger'); e.target.value = parent; return; }
        if (typeof saveTask === 'function') saveTask(false); // 落盤到 calendar.md
        tlRenderTagBar();
        showToast('已更新「' + name + '」的父阶标签', 'success');
      });
      ov.querySelectorAll('.tl-tag-child').forEach((c) => c.addEventListener('click', () => tlOpenTagEdit(c.getAttribute('data-tl-tag-child'))));
    }
    // 标签（过滤条 chip 或 事件/日志卡片上的内联标签 .ev-tag-view）右键 → 弹出菜单（委托监听，覆盖重绘后的新节点）
    document.addEventListener('contextmenu', (e) => {
      const tagEl = e.target.closest('[data-tag]');
      if (!tagEl) return;
      e.preventDefault();
      tlShowTagCtxMenu(tagEl.getAttribute('data-tag'), e.clientX, e.clientY);
    });
    // ===== 🆕 TERM 膠囊右鍵選單：「顯示此 TERM 的子節點／父節點」→ 開 📖 術語表並套父階過濾 =====
    //   外殼／定位／關閉口徑完全沿用標籤右鍵選單（.tl-tag-ctx-menu ＋ tlShowTagCtxMenu），不另造一套 CSS。
    //   無子／無父時該項置灰（disabled＋title 說明原因），不隱藏：讓使用者知道功能存在、只是這顆沒有親屬。
    function tlEnsureTermCtxMenu() {
      let menu = document.getElementById('tlTermCtxMenu');
      if (menu) return menu;
      tlInjectTagTreeStyle();
      menu = document.createElement('div');
      menu.id = 'tlTermCtxMenu';
      menu.className = 'tl-tag-ctx-menu';
      menu.style.display = 'none';
      menu.innerHTML =
        '<button type="button" data-tl-term-act="children">⬇ 显示此 TERM 的子节点</button>' +
        '<button type="button" data-tl-term-act="parent">⬆ 显示此 TERM 的父节点</button>';
      document.body.appendChild(menu);
      menu.addEventListener('click', (ev) => {
        const btn = ev.target.closest && ev.target.closest('[data-tl-term-act]');
        if (!btn || btn.disabled) return;
        menu.style.display = 'none';
        tlOpenGlossaryKin(menu.__term, btn.getAttribute('data-tl-term-act'));
      });
      document.addEventListener('click', () => { menu.style.display = 'none'; }, true);
      return menu;
    }
    function tlShowTermCtxMenu(name, x, y) {
      const menu = tlEnsureTermCtxMenu();
      const kin = tlTermKin(name);
      menu.__term = name;
      const cItem = menu.querySelector('[data-tl-term-act="children"]');
      const pItem = menu.querySelector('[data-tl-term-act="parent"]');
      cItem.disabled = !kin.children.length;
      cItem.title = kin.children.length ? ('子节点：' + kin.children.join('、')) : ('没有任何术语把父阶写成「' + name + '」');
      pItem.disabled = !kin.parent;
      pItem.title = kin.parent ? ('父节点：' + kin.parent) : ('「' + name + '」没有设定父阶（第 5 栏留空）');
      // 右鍵不觸發 click → 另兩套選單的 click 捕獲收不到它，這裡自己收（避免疊在一起）
      const tagMenu = document.getElementById('tlTagCtxMenu');
      if (tagMenu) tagMenu.style.display = 'none';
      const evMenu = document.getElementById('tlEventCtxMenu');
      if (evMenu) evMenu.style.display = 'none';
      menu.style.display = 'block';
      const pw = menu.offsetWidth || 200, ph = menu.offsetHeight || 76;
      let left = x, top = y;
      if (left + pw > window.innerWidth - 8) left = window.innerWidth - pw - 8;
      if (top + ph > window.innerHeight - 8) top = window.innerHeight - ph - 8;
      menu.style.left = Math.max(4, left) + 'px';
      menu.style.top = Math.max(4, top) + 'px';
    }
    // TERM 膠囊（事件正文／標題／gp 右上角徽標／術語表行）右鍵 → 子／父節點選單。
    //   與標籤選單同款「獨立委託監聽」，覆盖重绘后的新节点；事件卡片選單已對 [data-term] 讓位。
    //   刻意不排除 .tl-ev-form-overlay：術語表彈層裡的膠囊也能右鍵繼續往上／往下鑽。
    document.addEventListener('contextmenu', (e) => {
      const cap = e.target.closest && e.target.closest('.tl-term-cap[data-term]');
      if (!cap) return;
      e.preventDefault();
      tlShowTermCtxMenu(cap.getAttribute('data-term'), e.clientX, e.clientY);
    });
    // ========== 📊 事件统计：主事件 × 备注子事件（- [ ]），按标签·完成状态分类 ==========
    // 解析备注中的 Markdown checkbox 行 → 子事件数组 [{text, done}]
    function tlParseNoteChecks(text) {
      const out = [];
      if (!text) return out;
      let inFence = false;
      text.split('\n').forEach((line) => {
        if (/^\s*```/.test(line)) { inFence = !inFence; return; }
        if (inFence) return;
        const m = line.match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
        if (!m) return;
        // 捕获 dl/cp 日期（裸日期视同 dl，与渲染约定一致），供统计明细显示 📅/✅
        const raw = m[3] || '';
        const dlM = raw.match(/\[\[(?:dl:)?(\d{4}-\d{2}-\d{2})\]\]/);
        const cpM = raw.match(/\[\[cp:(\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?)\]\]/);
        const txt = raw
          .replace(/\[\[(?:dl:)?\d{4}-\d{2}-\d{2}\]\]/g, '')
          .replace(/\[\[cp:\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?\]\]/g, '')
          .replace(/\s{2,}/g, ' ').trim();
        out.push({ text: txt, done: m[2] !== ' ', dl: dlM ? dlM[1] : '', cp: cpM ? cpM[1] : '' });
      });
      return out;
    }
    // 收集统计数据：仅统计 EVENT（tlCalEvents），REPEAT 系列按 1 条主事件计；子事件继承主事件标签
    // filter: { tags: Set<string>|null, status: 'all'|'done'|'undone' }；tags 非空集合才生效（空=不过滤）；status 缺省 'all'
    function tlBuildStats(filter) {
      const fTags = (filter && filter.tags && filter.tags.size) ? filter.tags : null;
      const fStatus = (filter && filter.status) || 'all';
      // 「只显示事件主体」（2026-10-10）：无子事件的事件本身＝主体；有子事件的事件不算主体（由其子事件代表）
      const fMainOnly = !!(filter && filter.mainOnly);
      // 🆕 父阶标签 BOM 展开（2026-10-13）：勾选父阶标签＝匹配「自身＋全部子阶/孙阶…」，
      //    与主程式标签过滤 tlEventMatchesTag()/tlTagDescendants() 完全同逻辑（沿 ## TAGS 树向下收集）
      const fam = new Set();
      if (fTags) fTags.forEach((t) => tlTagDescendants(t).forEach((d) => fam.add(d)));
      const tagMap = new Map();   // tagName -> { mainTotal, mainDone, mainUndone, subTotal, subDone, subUndone, mains:[], subs:[] }
      const ensure = (k) => { if (!tagMap.has(k)) tagMap.set(k, { mainTotal: 0, mainDone: 0, mainUndone: 0, subTotal: 0, subDone: 0, subUndone: 0, mains: [], subs: [] }); return tagMap.get(k); };
      let mainT = 0, mainD = 0, mainU = 0, subT = 0, subD = 0, subU = 0;
      tlCalEvents.forEach((ev) => {
        const tagNames = (ev.tags || []).map((t) => tlTagName(t)).filter(Boolean);
        // 标签过滤：事件须命中至少一个所选标签的 BOM 家族（OR，含子孙标签）；无标签事件仅在选中「(无标签)」时计入
        if (fTags) {
          const hit = tagNames.some((t) => fam.has(t));
          const noTagHit = (tagNames.length === 0 && fTags.has('(无标签)'));
          if (!hit && !noTagHit) return;
        }
        const allSubs = tlParseNoteChecks(ev.notes);
        const matchesMainStatus = fStatus === 'all' || (fStatus === 'done' ? ev.done : !ev.done);
        // mainOnly：有子事件的事件本身不算主体 → 主事件栏（计数＋明细）不计，其子事件照常计入子事件栏
        const countMain = matchesMainStatus && !(fMainOnly && allSubs.length > 0);
        // 完成状态过滤同样作用于子事件（按每条子事件自身 done 过滤，与主事件一致）
        const subs = fStatus === 'all' ? allSubs : allSubs.filter((s) => (fStatus === 'done' ? s.done : !s.done));
        if (!countMain && subs.length === 0) return;
        if (countMain) { mainT++; if (ev.done) mainD++; else mainU++; }
        const subDoneCount = subs.filter((s) => s.done).length;
        subT += subs.length; subD += subDoneCount; subU += (subs.length - subDoneCount);
        // 标签分组（含「无标签」），仅保留所选标签（或其 BOM 子孙标签）分组
        const groups = tagNames.length ? tagNames : ['(无标签)'];
        groups.forEach((g) => {
          if (fTags && !fam.has(g)) return;
          const r = ensure(g);
          if (countMain) { r.mainTotal++; if (ev.done) r.mainDone++; else r.mainUndone++; }
          r.subTotal += subs.length; r.subDone += subDoneCount; r.subUndone += (subs.length - subDoneCount);
          if (countMain) r.mains.push({ title: ev.title, done: !!ev.done, uid: ev.uid, date: ev.date });
          subs.forEach((s) => r.subs.push({ text: s.text, done: s.done, date: ev.date, dl: s.dl, cp: s.cp, uid: ev.uid, ptitle: ev.title }));
        });
      });
      // 合计行：主/子 全局合计已在 mainT/subT；标签行在 tlStatsTableHtml 内排序
      const pct = (d, t) => (t ? Math.round((d / t) * 100) : 0);
      return {
        mainT, mainD, mainU, subT, subD, subU,
        mainRate: pct(mainD, mainT), subRate: pct(subD, subT),
        mainOnly: fMainOnly,
        rows: tagMap, pct, fam,
      };
    }
    function tlStatsSummaryHtml(s) {
      const card = (title, t, d, u, rate) =>
        '<div class="tl-stats-card"><h4>' + title + '</h4>' +
        '<div class="row"><span>总计</span><b>' + t + '</b></div>' +
        '<div class="row"><span>已完成 ✓</span><b>' + d + '</b></div>' +
        '<div class="row"><span>未完成 ☐</span><b>' + u + '</b></div>' +
        '<div class="rate">完成率 ' + rate + '%<div class="bar"><i style="width:' + rate + '%"></i></div></div>' +
        '</div>';
      return '<div class="tl-stats-summary">' +
        card(s.mainOnly ? '主事件（无子事件＝主体）' : '主事件', s.mainT, s.mainD, s.mainU, s.mainRate) +
        card('子事件（备注 - [ ]）', s.subT, s.subD, s.subU, s.subRate) +
        '</div>';
    }
    function tlStatsDetailHtml(group) {
      // 主/子事件同色显示（链接 color:inherit），用「主/子事件」栏位值区分；状态直接显示文字；
      // 首栏「项次」序号；末栏「跳转」＝关闭弹层并滚动到主画面该事件位置（子事件跳到其所属主事件）；
      // 子事件内容悬停 → tooltip 显示所属主事件标题（原生 title）
      let no = 0;
      const row = (kind, date, contentHtml, done, uid, tip, extraCls) => {
        no++;
        // 状态列在内容列之前（2026-10-10 用户要求）；○＝完成、✕＝未完成，悬停 title 保留文字说明
        return '<tr class="' + (done ? 'done ' : '') + (extraCls || '') + '">' +
          '<td class="d-no">' + no + '</td>' +
          '<td class="d-date">' + tlEscapeHtml(date || '') + '</td>' +
          '<td class="d-kind">' + kind + '</td>' +
          '<td class="d-status" title="' + (done ? '完成' : '未完成') + '"><span class="st-ic ' + (done ? 'st-done' : 'st-undone') + '">' + (done ? '\u25CB' : '\u2715') + '</span></td>' +
          '<td class="d-content"' + (tip ? ' data-tip="' + tip + '"' : '') + '>' + contentHtml + '</td>' +
          '<td class="d-jump"><button class="tl-stats-jump" onclick="tlJumpToEvent(\'' + tlEscapeHtml(uid) + '\')">跳转</button></td>' +
        '</tr>';
      };
      const mainRows = group.mains.map((m) => row('主事件', m.date,
        '<a href="javascript:void(0)" onclick="tlOpenEventForm(\'' + tlEscapeHtml(m.uid) + '\')">' + tlRenderInlineMarkdown(m.title) + '</a>',
        m.done, m.uid)).join('');
      // 同一主事件的子事件行打同一「色带」class，切换主事件即交替换色（build 层按事件顺序 push，同 uid 必连续）
      let prevUid = null, band = false;
      const subRows = group.subs.map((x) => {
        if (x.uid !== prevUid) { prevUid = x.uid; band = !band; }
        return row('子事件', x.date,
        tlEscapeHtml(x.text) +
        (x.dl ? ' <span class="d-dl">📅 ' + tlEscapeHtml(x.dl) + '</span>' : '') +
        (x.cp ? ' <span class="d-cp">✅ ' + tlEscapeHtml(x.cp) + '</span>' : ''),
        x.done, x.uid, '主事件：' + tlEscapeHtml(x.ptitle || ''), band ? 'band-a' : 'band-b');
      }).join('');
      return '<table class="tl-stats-detail-table">' +
        '<thead><tr><th>项次</th><th>日期</th><th>主/子事件</th><th>状态</th><th>事件 / 子事件</th><th>跳转</th></tr></thead><tbody>' +
        (mainRows + subRows || '<tr><td colspan="6" class="muted">—</td></tr>') +
        '</tbody></table>';
    }
    // 关闭统计弹层并滚动定位到事件在主画面的渲染位置（子事件＝跳到其所属主事件）
    function tlJumpToEvent(uid) {
      tlCloseStats();
      tlJumpToEventCore(uid);
    }
    // 🆕 Glossary 术语表跳转：与事件统计同款（关弹层 → scrollIntoView 居中 → 金色描边闪 5s）
    function tlGlossJumpToEvent(uid) {
      tlCloseGlossary();
      tlJumpToEventCore(uid);
    }
    // 🆕 2026-11-14：Glossary 跳转到 gp 围栏
    //   · 便利贴路径（ev.sticky > 0）→ focus-sticky-note IPC + focusUnit → 便利贴 webview 内部滚动+闪烁（追加，不 return）
    //   · 主窗口路径 → 事件卡居中 → 精定位 .md-unit-edit[data-start,data-end] → 闪烁（两者都执行）
    //   name：具名围栏的名称（{NAME=X} 跳转传入）→ 以 .md-unit.is-gp[data-gp-name] 为权威锚点，
    //         避免只靠行号落到「引用了同名文字的别的围栏」（2026-11-20 用户回报）。
    // 🆕 串行化握手：便利贴滚完回告 gp-jump-done 后主窗才滚自己（两窗并发滚动会偶发定位漂移）。
    let tlGpJumpSeq = 0;
    let tlGpPendingJump = null;
    if (typeof window !== 'undefined' && window.electronAPI && typeof window.electronAPI.onGpJumpDone === 'function') {
      window.electronAPI.onGpJumpDone((p) => {
        if (tlGpPendingJump && p && +p.jumpToken === tlGpPendingJump.token) tlGpPendingJump.finish();
      });
    }

    function tlTargetHasSticky(uid, ev) {
      return (parseInt(ev && ev.sticky, 10) || 0) > 0 ||
        ((typeof tlIsTempSticky === 'function') && tlIsTempSticky(uid));
    }
    // 🆕 2026-11-24：opt={kind:'check',text} → 同一套握手/滚动/闪烁改定位到「备注某一行」，
    //   供 {whereuse} 的位置清单复用（⛔不要另写一份握手，双端串行化会漂移）。
    async function tlGlossJumpToFence(uid, startLine, endLine, name, opt) {
      tlCloseGlossary();
      const isCheck = !!(opt && opt.kind === 'check');
      const wantName = isCheck ? '' : String(name == null ? '' : name).trim();
      const jumpToken = ++tlGpJumpSeq;
      const ev = (tlCalEvents || []).find((e) => e && e.uid === uid);
      // 🆕 临时便利贴（右键「临时开启为便利贴」）不写 sticky 字段，ev.sticky 恒为 0；
      //   但它确实有便利贴页 → 必须一起走 focus-sticky-note，否则只有 calendar 跳、便利贴不动。
      const hasSticky = tlTargetHasSticky(uid, ev);
      // 连续点两次名称：取消上一笔等待，别让旧目标在后来把画面滚走
      if (tlGpPendingJump && tlGpPendingJump.timer) clearTimeout(tlGpPendingJump.timer);
      tlGpPendingJump = null;

      // 主窗滚动抽成一处：★ 只滚一次（旧版先 card 再 300ms 后 unit，两次 smooth 动画叠加＝偶发偏位真因之一）。
      const runMainJump = () => {
        const cardEl = document.querySelector('[data-uid="' + uid + '"]');
        if (!cardEl || !cardEl.offsetParent) {
          if (hasSticky) { showToast('已切换到便利贴；主窗口当前视图未显示该事件', 'info'); }
          else { showToast('当前视图未显示该事件，请切换到包含它的视图后再试', 'danger'); }
          return;
        }
        // 🆕 {whereuse} 行锚点：先按 data-line 命中，再用清单显示的正文文字兜底（与便利贴 noteFindContentByText 同口径）。
        if (isCheck) {
          const line = parseInt(startLine, 10);
          let target = cardEl.querySelector('.ev-cb[data-line="' + line + '"]') ||
            cardEl.querySelector('.ev-md-edit[data-line="' + line + '"]');
          if (!target && opt.text) {
            const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
            const want = norm(opt.text).replace(/[…]+$/, '').trim();
            const cands = Array.prototype.slice.call(cardEl.querySelectorAll('.ev-md-check-text, p, h1, h2, h3, li, blockquote'));
            target = cands.find((n) => norm(n.textContent) === want) ||
              cands.find((n) => want.length >= 4 && norm(n.textContent).indexOf(want) >= 0) || null;
          }
          const anchorEl = (target && target.closest('.ev-md-check')) || target || cardEl;
          anchorEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          // ★ 不再给整张事件卡加 .tl-jump-flash：那个 keyframe 带 scale(1.04)，
          //   会让整块内容放大缩小（与返回定位／whereuse「定位」只闪目标行不一致）。
          if (target && typeof tlBlinkFound === 'function') tlBlinkFound(target);
          return;
        }
        // 精定位围栏：★ 具名时 data-gp-name 精确命中（行号只作兜底）
        let targetUnit = null;
        if (wantName) {
          const named = Array.prototype.slice.call(cardEl.querySelectorAll('.md-unit.is-gp[data-gp-name]'));
          const hit = named.find((u) => String(u.getAttribute('data-gp-name') || '').trim().toLowerCase() === wantName.toLowerCase());
          if (hit) targetUnit = hit;
          else {
            // 🆕 2026-11-22：TERM 围栏以 data-gp-term 为权威锚点（{list TERM} 花刮号胶囊点击跳转用）。
            const termed = Array.prototype.slice.call(cardEl.querySelectorAll('.md-unit.is-gp[data-gp-term]'));
            const thit = termed.find((u) => String(u.getAttribute('data-gp-term') || '').trim().toLowerCase() === wantName.toLowerCase());
            if (thit) targetUnit = thit;
            else {
              const badges = Array.prototype.slice.call(cardEl.querySelectorAll('.gp-badge-name'));
              const badge = badges.find((b) => String(b.textContent || '').trim().toLowerCase().indexOf(wantName.toLowerCase()) >= 0);
              if (badge) targetUnit = badge.closest('.md-unit.is-gp') || badge.closest('.md-unit');
            }
          }
        }
        if (!targetUnit) {
          const exactBtn = cardEl.querySelector('.md-unit-edit[data-start="' + startLine + '"][data-end="' + endLine + '"]');
          if (exactBtn) targetUnit = exactBtn.closest('.md-unit');
        }
        if (!targetUnit) {
          const btns = cardEl.querySelectorAll('.md-unit-edit[data-start][data-end]');
          for (let i = 0; i < btns.length; i++) {
            const s = parseInt(btns[i].getAttribute('data-start'), 10);
            const e = parseInt(btns[i].getAttribute('data-end'), 10);
            if (s <= startLine && e >= endLine) { targetUnit = btns[i].closest('.md-unit'); break; }
          }
        }
        // 🆕 2027-01-02：命中折叠中的围栏 → 先展开再定位（否则定位到隐形内容）；与 calFenceFoldExpandForLocate 同口径
        if (targetUnit && typeof tlFenceFoldExpandForLocate === 'function') tlFenceFoldExpandForLocate(targetUnit);
        // 用户要的是「标题的位置」→ 有 NAME 徽标就滚徽标；一次 smooth 到位
        const anchor = (wantName && targetUnit && targetUnit.querySelector('.gp-badge-name')) || targetUnit || cardEl;
        anchor.scrollIntoView({ behavior: 'smooth', block: 'center' });
        // ★ 同上：⛔整卡 tl-jump-flash 会造成整屏缩放，只闪围栏内的具体行。
        if (targetUnit) {
          // ★ 与便利贴同口径：闪整个围栏小事件群（.md-unit），而不是其中某一行。
          //   ⛔整卡 .tl-jump-flash 已移除，所以缩放只发生在这个围栏本身，不会波及整屏。
          if (typeof tlBlinkFound === 'function') tlBlinkFound(targetUnit);
          else {
            targetUnit.classList.add('fs-found-blink');
            setTimeout(() => targetUnit.classList.remove('fs-found-blink'), 5200);
          }
        }
      };

      if (hasSticky) {
        // ① 便利贴路径先走（含临时便利贴）；拿到回告（或超时兜底 1.2s）后才滚主窗
        let finished = false, timer = null;
        const finish = () => {
          if (finished) return;
          finished = true;
          if (timer) clearTimeout(timer);
          if (tlGpPendingJump && tlGpPendingJump.token === jumpToken) tlGpPendingJump = null;
          runMainJump();
        };
        timer = setTimeout(finish, 1200);
        tlGpPendingJump = { token: jumpToken, timer: timer, finish: finish };
        try {
          const res = await window.electronAPI.invoke('focus-sticky-note', {
            key: uid,
            idx: 0,
            focusUnit: isCheck
              ? { kind: 'check', line: parseInt(startLine, 10), text: String((opt && opt.text) || '').slice(0, 80), focus: 'content', jumpToken: jumpToken }
              : { kind: 'block', start: startLine, end: endLine, name: wantName, jumpToken: jumpToken }
          });
          if (res && res.success === false) finish();
        } catch (err) {
          console.warn('[Glossary] 便利贴唤起失败：', err && err.message);
          finish();
        }
      } else {
        runMainJump();
      }
    }
    // 暴露到 window（HTML onclick 用）
    if (typeof window !== 'undefined') {
      window.tlGlossJumpToFence = tlGlossJumpToFence;
    }
    // ========== 🆕 2026-11-15：围栏名称引用 {NAME=X} 全局跳转 ==========
    // 全局索引：扫全部行程 notes 的 gp 围栏 NAME（复用 tlGpFenceScan，与 tlCollectTerms 的围栏扫描同口径）。
    //   key 小写（大小写视为同名）；每个名称收集所有命中来源 [{uid,title,date,name,start,end}]，供「多个同名弹清单」。
    function tlCollectGpNames() {
      const map = new Map();
      // ⛔ 必须含 include 档的事件：便利贴本身由 tlStickyNoteRefs（tlLiveCalEvents）渲染，
      //   只扫 tlCalEvents 会让 include 档里的具名围栏「清单看得到、点击找不到」。
      const list = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
      list.forEach((ev) => {
        if (!ev || !ev.notes) return;
        const lines = String(ev.notes).replace(/\r\n/g, '\n').split('\n');
        const scan = (typeof tlGpFenceScan === 'function') ? tlGpFenceScan(lines) : { ranges: [] };
        (scan.ranges || []).forEach((r) => {
          const nm = String(r.name || '').trim();
          if (!nm) return;
          const key = nm.toLowerCase();
          let arr = map.get(key);
          if (!arr) { arr = []; map.set(key, arr); }
          arr.push({ uid: ev.uid || '', title: ev.title || '', date: ev.date || '', name: nm, start: r.start, end: r.end });
        });
      });
      return map;
    }
    // 🆕 2026-11-22：TERM 围栏索引（{list TERM} 花刮号胶囊点击跳转用）。
    //   与 tlCollectGpNames 同口径，只是按围栏 TERM= 而非 NAME= 建索引；每个术语收集所有命中围栏位置，
    //   供点击「有详细说明的术语」跳到其围栏小事件群（复用 tlGlossJumpToFence + 返回栈）。
    function tlCollectGpTermFences() {
      const map = new Map();
      const list = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
      list.forEach((ev) => {
        if (!ev || !ev.notes) return;
        const lines = String(ev.notes).replace(/\r\n/g, '\n').split('\n');
        const scan = (typeof tlGpFenceScan === 'function') ? tlGpFenceScan(lines) : { ranges: [] };
        (scan.ranges || []).forEach((r) => {
          const tm = String(r.termName || '').trim();
          if (!tm) return;
          const key = tm.toLowerCase();
          let arr = map.get(key);
          if (!arr) { arr = []; map.set(key, arr); }
          arr.push({ uid: ev.uid || '', title: ev.title || '', date: ev.date || '', name: tm, start: r.start, end: r.end });
        });
      });
      return map;
    }
    // 🆕 2026-11-20「跳转前校准」：取被点击名称引用【所在的小事件】坐标，作为校准对方的基准。
    //   块级小事件 → .md-unit-edit[data-start][data-end]；task 行 → .ev-md-edit[data-line]。
    function tlRefLocalUnit(ref) {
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
      const card = ref.closest('[data-uid]') || ref.closest('.ev-item');
      if (card) {
        const edits = Array.prototype.slice.call(card.querySelectorAll('.ev-md-edit[data-line], .ev-cb[data-line]'));
        let best = null;
        edits.forEach((ed) => {
          // DOCUMENT_POSITION_FOLLOWING(4)：ref 在该圆点之后 → 就是这一行的圆点
          if ((ed.compareDocumentPosition(ref) & 4) && !best) best = ed;
        });
        if (!best && edits.length) best = edits[0];
        if (best) {
          const l = parseInt(best.getAttribute('data-line'), 10);
          if (isFinite(l)) return { kind: 'check', line: l };
        }
      }
      return null;
    }
    // ★ 跳转层来源三栏的公共组装：名称(去 MD 标示) + 日期 + 1-based 行号。
    function tlLocateFieldsOf(ev, line0) {
      if (!ev || !Number.isFinite(+line0)) return null;
      const title = String(ev.title || '').replace(/<\/?[A-Za-z][^>]*>/g, '')
        .replace(/^\s*#{1,6}\s+/, '').replace(/^\s*>\s*/, '').replace(/\s+/g, ' ').trim();
      const date = String(ev.date || '');
      return (title && /^\d{4}-\d{2}-\d{2}$/.test(date))
        ? { title: title, date: date, line: Math.max(1, +line0 + 1) }
        : null;
    }
    function tlLocateEventsOfCard(card) {
      const uid = card ? (card.getAttribute('data-uid') || '') : '';
      const ta = document.getElementById('taskText');
      const events = ta && typeof tlAllEvents === 'function' ? tlAllEvents(ta.value) : (tlCalEvents || []);
      return (events || []).find((x) => x && String(x.uid || '') === String(uid)) || null;
    }
    // ★★ {list NAME} 结果框里的名称胶囊：来源行＝渲染出该结果框的 `{list NAME=...}` 指令行。
    //   与 whereuse 同口径（结果框内的项目不是原文正文行），⛔不能退成整个围栏 start。
    function tlLocateFromListNameRef(ref) {
      const box = ref && ref.closest ? ref.closest('.gp-name-list-box') : null;
      const card = ref && ref.closest ? (ref.closest('.ev-item[data-uid]') || ref.closest('[data-uid]')) : null;
      if (!box || !card || typeof tlGpBoxAnchorForLine !== 'function') return null;
      try {
        const ev = tlLocateEventsOfCard(card);
        if (!ev) return null;
        const lines = String(ev.notes || '').replace(/\r\n/g, '\n').split('\n');
        // 🆕 2026-12-09：日程清单头字 SCHEDULE / STICKY 通用（两种写法都要能反查来源行）。
        const kindRe = box.getAttribute('data-gp-schedule-list') === '1' ? '(?:SCHEDULE|STICKY)'
          : box.getAttribute('data-gp-term-list') === '1' ? 'TERM' : 'NAME';
        for (let i = 0; i < lines.length; i += 1) {
          if (!new RegExp('\\{\\s*list\\s+' + kindRe + '\\b', 'i').test(lines[i])) continue;
          if (tlGpBoxAnchorForLine(card, i, lines) === box) return tlLocateFieldsOf(ev, i);
        }
      } catch (e) { /* 继续走普通名称引用路径 */ }
      return null;
    }
    // ★ 从名称胶囊所在 DOM 行反查原文行：复用正向 tlLineByOrder 的行序映射，
    //   谁映射到这个 DOM 行就是谁；软换行多行共用同一行时取最后一条（105/107 两个同名引用不能互抢）。
    function tlSrcLineOfNameRef(ref, ev) {
      if (!ref || !ev || typeof tlLineByOrder !== 'function') return NaN;
      const lines = String(ev.notes || '').replace(/\r\n/g, '\n').split('\n');
      if (!lines.length) return NaN;
      const unit = ref.closest ? ref.closest('.md-unit') : null;
      const root = unit || document.querySelector('.ev-item[data-uid]') || document.body;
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
        if (!tlManualHasContent(lines[i])) continue;
        // ★ 纯 {gp}/{/gp} 标记行不映射正文 DOM，避免把上一行命中延续到围栏收尾行（107→108）。
        if (/^\s*\{\/?gp[A-Za-z0-9_]*(?:\|[^\{\}]*)?\}\s*$/.test(String(lines[i] || ''))) continue;
        let hit = null;
        // ★★ from 必须是 i 自己：tlLineByOrder(root,lines,i,s) 返回「≤i 最后一次命中」，
        //   空行／收尾行会把上一行 DOM 一路带下来 → 误记 108。
        try { hit = tlLineByOrder(root, lines, i, i); } catch (err) { continue; }
        if (hit === row || (hit && hit.contains && hit.contains(ref)) || (row.contains && row.contains(hit))) best = i;
      }
      return best;
    }
    // ★★ 2026-12-10：{menu} 结果框内的引用 → 来源行＝父阶 {menu} 指令行。
    //   ⛔ 内层指令由 tlRenderWithIncludes(it.directive, index) 单独预渲染（未传 baseLine），
    //     里面的 {NAME=…} 写的是「内层局部行号 0」，直接当来源会退回第 1 行。
    //   menu 框自身已写 data-gp-src-line（父阶 0-based 全文行），与 list/whereuse 同口径直接读它。
    function tlLocateFromMenuRef(ref) {
      const box = ref && ref.closest ? ref.closest('.gp-menu-box') : null;
      if (!box) return null;
      const card = ref && ref.closest ? (ref.closest('.ev-item[data-uid]') || ref.closest('[data-uid]')) : null;
      const src = box.getAttribute('data-gp-src-line');
      if (src == null || !/^\d+$/.test(String(src))) return null;
      let ev = null;
      try { ev = tlLocateEventsOfCard(card); } catch (e) { ev = null; }
      return ev ? tlLocateFieldsOf(ev, +src) : null;
    }
    // ★ 一般引用（名称/TERM/胶囊）：来源取被点引用所在的小事件/区块（用户先前实测口径）。
    function tlLocateFromRef(ref) {
      const card = ref && ref.closest ? (ref.closest('.ev-item[data-uid]') || ref.closest('[data-uid]')) : null;
      let ev = null;
      try { ev = tlLocateEventsOfCard(card); } catch (e) { ev = null; }
      // ★ {menu} 结果内的引用优先记父阶 menu 指令行（早于 list 胶囊分支，避免内层 list 框抢先）。
      const menuHit = tlLocateFromMenuRef(ref);
      if (menuHit) return menuHit;
      // ★ 结果框里的名称胶囊：先按「哪个指令行渲染出这个框」取来源（实测 104，不是围栏101）。
      const listHit = tlLocateFromListNameRef(ref);
      if (listHit) return listHit;
      // ★ 再用 DOM 行反查（最可靠），再看 data-gp-src-line 提示，最后才退围栏 block。
      const exact = tlSrcLineOfNameRef(ref, ev);
      if (Number.isFinite(exact) && exact >= 0) {
        const hit = tlLocateFieldsOf(ev, exact);
        if (hit) return hit;
      }
      const srcLineRaw = ref && ref.getAttribute ? ref.getAttribute('data-gp-src-line') : null;
      if (srcLineRaw !== null && Number.isFinite(+srcLineRaw)) {
        try {
          const hit = tlLocateFieldsOf(tlLocateEventsOfCard(card), +srcLineRaw);
          if (hit) return hit;
        } catch (e) { /* 继续走旧锚点 */ }
      }
      const unit = tlRefLocalUnit(ref);
      if (!unit) return null;
      const line0 = unit.kind === 'check' ? +unit.line : (unit.kind === 'block' ? +unit.start : NaN);
      try { return tlLocateFieldsOf(tlLocateEventsOfCard(card), line0); }
      catch (e) { return null; }
    }
    // ★★ whereuse 结果「定位」：来源行＝该结果框所属的 {whereuse ...} 指令行。
    //   ⛔ 不用被点按钮所在 markdown 区块（实测 125）或画面顶端行（实测 146）。
    //   复用 tlGpBoxAnchorForLine 的正向映射反向查找：原文每条 whereuse 指令行 → 渲染结果框，
    //   命中「被点那个框」的行即为来源行；同名指令多条也按框精确定位。
    function tlLocateFromWhereuseRef(ref) {
      const box = ref && ref.closest ? ref.closest('.gp-whereuse-box') : null;
      const card = ref && ref.closest ? (ref.closest('.ev-item[data-uid]') || ref.closest('[data-uid]')) : null;
      if (!box || !card || typeof tlGpBoxAnchorForLine !== 'function') return null;
      try {
        const ev = tlLocateEventsOfCard(card);
        if (!ev) return null;
        const lines = String(ev.notes == null ? '' : ev.notes).replace(/\r\n/g, '\n').split('\n');
        for (let i = 0; i < lines.length; i += 1) {
          if (!/\{\s*whereuse\b/i.test(lines[i])) continue;
          if (tlGpBoxAnchorForLine(card, i, lines) === box) return tlLocateFieldsOf(ev, i);
        }
      } catch (e) { /* 取不到原文就不记三栏，退回旧滚动返回 */ }
      return null;
    }
    // ★★ {locate} 标示本身是执行结果，不是普通引用：来源行＝渲染出这个标示的 `{locate ...}` 指令行。
    //   ⛔ 不用 tlLocateFromRef 的「区块兜底」——那会把围栏定义行（实测 171）当成来源，
    //   正确行是被点指令行（实测 176）。复用 tlGpBoxAnchorForLine 的正向映射反向查找。
    function tlLocateFromLocateRef(ref) {
      const chip = ref && ref.closest ? ref.closest('.gp-locate-go') : null;
      const card = ref && ref.closest ? (ref.closest('.ev-item[data-uid]') || ref.closest('[data-uid]')) : null;
      if (!chip || !card || typeof tlGpBoxAnchorForLine !== 'function') return null;
      try {
        const uid = card.getAttribute('data-uid') || '';
        // ★ include 档事件不在 taskText 里：优先用 tlLiveCalEvents（主档＋include），
        //   否则退回 tlLocateEventsOfCard（旧测试/部分上下文仍可用）。
        let ev = null;
        if (typeof tlLiveCalEvents === 'function') {
          ev = (tlLiveCalEvents() || []).find((x) => x && String(x.uid || '') === String(uid)) || null;
        }
        if (!ev) ev = tlLocateEventsOfCard(card);
        if (!ev) return null;
        const lines = String(ev.notes == null ? '' : ev.notes).replace(/\r\n/g, '\n').split('\n');
        for (let i = 0; i < lines.length; i += 1) {
          if (!/\{\s*locate\b/i.test(lines[i])) continue;
          if (tlGpBoxAnchorForLine(card, i, lines) === chip) return tlLocateFieldsOf(ev, i);
        }
      } catch (e) { /* 取不到原文就不记三栏，退回旧滚动返回 */ }
      return null;
    }
    // 🆕 便利贴来源：先把主窗校准到便利贴当前所在事件/小事件（对方不存在就放弃）。
    //   用 behavior:'auto' 瞬时定位，避免与紧随的跳转 smooth 动画叠加。
    function tlCalibrateMainToUnit(uid, localUnit) {
      if (!uid) return false;
      const card = document.querySelector('[data-uid="' + uid + '"]');
      if (!card || !card.offsetParent) return false;
      let anchor = card;
      if (localUnit && localUnit.kind === 'block' && isFinite(localUnit.start) && isFinite(localUnit.end)) {
        const btn = card.querySelector('.md-unit-edit[data-start="' + localUnit.start + '"][data-end="' + localUnit.end + '"]');
        if (btn) anchor = btn.closest('.md-unit') || card;
      } else if (localUnit && localUnit.kind === 'check' && isFinite(localUnit.line)) {
        const ed = card.querySelector('.ev-md-edit[data-line="' + localUnit.line + '"]') ||
          card.querySelector('.ev-cb[data-line="' + localUnit.line + '"]');
        if (ed) anchor = ed.closest('.md-unit') || ed;
      }
      anchor.scrollIntoView({ behavior: 'auto', block: 'center' });
      return true;
    }
    // ========== 🆕 2026-11-20：{NAME=X} 跳转后的「返回原位」悬浮按钮（主窗侧） ==========
    //   一次点击来源快照：主窗滚动留本地（DOM 节点不能过 IPC），主进程只记「type + 便利贴 key/idx」。
    //   origin.type='main' → 返回时主进程发 gp-return-restore → 这里用本地快照还原滚动。
    //   origin.type='sticky' → 返回时主进程 showStickyNoteAt(key,idx) 翻回来源便利贴（主窗滚动也一并还原）。
    let tlGpReturnOrigin = null;
    let tlGpReturnLocate = null;        // ★ 本次跳转的来源三栏（与手动定位点设定同形）
    const tlGpReturnScrollStack = [];   // 与主进程 gpReturnStack 等长同步：每次 prepare push 一份，每次 restore pop 一份
    let tlGpLastManualLocate = null;    // 🆕 主进程广播的最后一组手动定位设定（两端表单互通）
    // 捕获主窗当前所有可滚动容器 + window 的 top（快照留本地，不 IPC）。
    function tlGpReturnCaptureScrolls() {
      const snaps = [];
      document.querySelectorAll('*').forEach((el) => {
        try {
          const oy = getComputedStyle(el).overflowY;
          if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 2) {
            snaps.push({ node: el, top: el.scrollTop });
          }
        } catch (e) {}
      });
      const se = document.scrollingElement || document.documentElement;
      snaps.push({ win: true, top: window.scrollY || (se && se.scrollTop) || 0, left: window.scrollX || 0 });
      return snaps;
    }
    function tlGpReturnRestoreScrolls(snaps) {
      (snaps || []).forEach((s) => {
        try {
          if (s.win) window.scrollTo(s.left || 0, s.top || 0);
          else if (s.node && s.node.isConnected) s.node.scrollTop = s.top;
        } catch (e) {}
      });
    }
    // ★ 手动点专用：节点引用过不了 IPC → 用「从 document.body 起的子索引路径」序列化滚动容器。
    //   与主窗本地快照同口径（同样只收 overflowY=auto/scroll 且真的可滚的元素 + window），只是 node 换成 path。
    function tlGpReturnSerializeScrolls() {
      const out = [];
      document.querySelectorAll('*').forEach((el) => {
        try {
          const oy = getComputedStyle(el).overflowY;
          if ((oy !== 'auto' && oy !== 'scroll') || el.scrollHeight <= el.clientHeight + 2) return;
          const path = [];
          let cur = el;
          while (cur && cur !== document.body && cur.parentElement) {
            path.unshift(Array.prototype.indexOf.call(cur.parentElement.children, cur));
            cur = cur.parentElement;
          }
          out.push({ path: path, top: el.scrollTop });
        } catch (e) {}
      });
      const se = document.scrollingElement || document.documentElement;
      out.push({ win: true, top: window.scrollY || (se && se.scrollTop) || 0, left: window.scrollX || 0 });
      return out;
    }
    function tlGpReturnRestoreSerializedScrolls(list) {
      (list || []).forEach((s) => {
        try {
          if (s.win) { window.scrollTo(s.left || 0, s.top || 0); return; }
          let el = document.body;
          for (let i = 0; el && i < (s.path || []).length; i++) el = el.children[s.path[i]];
          if (el) el.scrollTop = s.top;
        } catch (e) {}
      });
    }
    // 准备来源（主窗点击 / 便利贴 IPC 都调）：记 origin + 抓主窗滚动快照入栈。
    //   extra={scrollTop,label}：便利贴来源把「点击当时」的滚动位置与标题带过来，供返回时还原／清单显示。
    function tlGpReturnPrepare(type, key, idx, extra) {
      const x = extra || {};
      tlGpReturnOrigin = (type === 'sticky')
        ? {
            type: 'sticky', key: key || '', idx: +idx || 0,
            scrollTop: (typeof x.scrollTop === 'number' && isFinite(x.scrollTop)) ? Math.max(0, x.scrollTop) : 0,
            label: x.label || ('便利贴 ' + ((+idx || 0) + 1))
          }
        : { type: 'main', label: x.label || '主窗', uid: x.uid || '', localUnit: x.localUnit || null };
      tlGpReturnLocate = x.locate || null;
      tlGpReturnScrollStack.push(tlGpReturnCaptureScrolls());
    }
    // 本次 prepare 后没能真正跳转（找不到名称/取消清单）→ 回滚刚 push 的快照，保持栈同步。
    function tlGpReturnAbort() {
      tlGpReturnOrigin = null;
      tlGpReturnLocate = null;
      if (tlGpReturnScrollStack.length) tlGpReturnScrollStack.pop();
    }
    // 真正跳转已发起 → arm 主进程（主进程同处广播 show，层数由唯一快照决定）。
    //   找不到名称/弹清单未选时不调用，避免空栈冒按钮。
    function tlGpReturnArmAndShow(opts) {
      if (!tlGpReturnOrigin || !window.electronAPI || typeof window.electronAPI.invoke !== 'function') return;
      const o = opts || {};
      const origin = tlGpReturnOrigin;
      const locate = tlGpReturnLocate;
      tlGpReturnOrigin = null;
      tlGpReturnLocate = null;
      window.electronAPI.invoke('gp-return-arm', {
        origin: origin,
        label: origin.label || '',
        targetName: origin.targetName || '',
        locate: locate,
        // 主窗操作：请主进程在跳转前把便利贴校准到「本条引用所在事件/小事件」
        //   ★ {locate} 是双向定位（两端都要闪），不能再校准便利贴，否则 showStickyNoteAt 会把焦点抢到便利贴。
        calibrateSticky: (!o.noCalibrate && origin.type === 'main' && origin.uid)
          ? { key: origin.uid, idx: 0, unit: origin.localUnit || null }
          : null
      }).then((snap) => { if (snap && snap.remaining) tlGpReturnBtnShow(snap); })
        .catch(() => {});
    }
    // 🆕 2026-11-21：主窗手动点 label 用「画面最上方可见事件卡」的标题，与便利贴手动点口径对称。
    //   复用当前模式的明细列表 tlActiveDetailList() + 便利贴 noteFirstVisibleLine 的「首个未滚出容器顶部」算法。
    //   ⚠️ 月/周/日/年的明细可能嵌在不同容器；找不到事件卡就回 null，由调用方退回「主窗」。
    function tlFirstVisibleEventTitle() {
      let list = null;
      if (typeof tlActiveDetailList === 'function') list = tlActiveDetailList();
      if (!list || typeof list.getBoundingClientRect !== 'function') return '';
      const top = list.getBoundingClientRect().top;
      const cards = Array.prototype.slice.call(list.querySelectorAll('.ev-item[data-uid]'));
      let best = null, bestD = Infinity;
      cards.forEach((el) => {
        const r = el.getBoundingClientRect();
        const d = r.top - top;
        if (d <= -Math.max(1, r.height)) return;   // 完全滚出上方
        if (d < bestD) { bestD = d; best = el; }
      });
      if (!best) return '';
      const titleEl = best.querySelector('.ev-title');
      if (!titleEl) return '';
      // ★ 2026-11-21：清单 label 只要「事件名称」，不要标题行里的功能按钮／徽标文字
      //   （📌 临时便利贴、＋☐ 加 checkbox、☐ 过滤未完成、🔗 关联、标签胶囊、跨天/进度/显示模式徽标、重复图标）。
      //   复制一份再剔除，绝不动真实 DOM；标题正文（含跨天序号 (4/4) 这类纯文字）保留。
      const clone = titleEl.cloneNode(true);
      clone.querySelectorAll(
        'button, svg, .ev-link, .ev-tags, .ev-span-badge, .ev-sub-progress, .ev-span-display-mode'
      ).forEach((b) => b.remove());
      const title = (clone.textContent || '').replace(/\s+/g, ' ').trim();
      return title ? title.slice(0, 24) : '';
    }
    // 🆕 2026-11-21：主窗手动点 label 的「位置内容」＝当前画面最上方可见的事件内正文行，
    //   与便利贴 noteFirstVisibleText() 同口径（双方共用 tlRenderNotes，.ev-notes 内 DOM 结构一致）。
    //   ⛔ 只扫正文行（.ev-md-check-text / p / h*/li / .md-unit），排除日期条与围栏徽标；
    //      「事件标题」是 label 的前一段，不在这里取，避免把标题当位置内容。
    function tlFirstVisibleContentText() {
      let list = null;
      if (typeof tlActiveDetailList === 'function') list = tlActiveDetailList();
      if (!list || typeof list.querySelectorAll !== 'function') return '';
      const r0 = list.getBoundingClientRect ? list.getBoundingClientRect() : null;
      if (!r0) return '';
      const top = r0.top;
      let lineH = 24;
      try {
        const cs = window.getComputedStyle ? window.getComputedStyle(list) : null;
        const lh = cs && parseFloat(cs.lineHeight);
        if (Number.isFinite(lh) && lh > 6) lineH = lh;
      } catch (e) { /* 取不到行高用回退值 */ }
      const contentSel = '.ev-md-check-text, p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, td, th';
      const cands = Array.prototype.slice.call(list.querySelectorAll('.md-unit, ' + contentSel));
      let best = null, bestD = Infinity;
      cands.forEach((el) => {
        if (el.closest && (el.closest('.gp-badges') || el.closest('.ev-date'))) return;
        const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        if (!r || !r.height || !r.width) return;
        const d = r.top - top;
        if (r.bottom <= top + 1) return;
        if (d <= -lineH) return;             // 首行已滚出上方（只露尾巴的块不算画面首行）
        if (d < bestD) { bestD = d; best = el; }
      });
      if (!best) return '';
      let raw = '';
      if (best.matches && best.matches('.md-unit')) {
        let first = null;
        const inner = Array.prototype.slice.call(best.querySelectorAll(contentSel));
        for (let i = 0; i < inner.length; i++) {
          if (inner[i].closest && inner[i].closest('.gp-badges')) continue;
          first = inner[i]; break;
        }
        if (first) {
          raw = first.textContent || '';
        } else {
          const c = best.cloneNode(true);
          c.querySelectorAll('.gp-badges, .md-unit-edit, .ev-md-edit, button, svg').forEach((b) => b.remove());
          raw = c.textContent || '';
        }
      } else {
        raw = best.textContent || '';
      }
      raw = String(raw).replace(/^[\s>#*+~-]+/, ' ').replace(/[*_`~]/g, ' ')
        .replace(/\s+/g, ' ').trim().replace(/^\s*\[[ xX✓✔]?\]\s*/, '').trim();
      return raw.length > 20 ? raw.slice(0, 20) + '\u2026' : raw;
    }
    // 🆕 2026-11-21：主窗手動點的「位置錨點」＝當前畫面最上方可見的事件內小事件／區塊，
    //   與便利貼 noteFirstVisibleLine() 同口徑（雙端共用 tlRenderNotes，行號一致）。
    //   回傳 {kind:'check',line} 或 {kind:'block',start,end,name}，直接給便利貼 noteFindUnitElement() 消費。
    // ★ 锚点必须在【指定的那一张事件卡内】找，不能扫整个列表——
    //   否则会把「下一张独立事件」的首行当成「上一张事件」的位置内容（用户截图真因）。
    function tlFirstVisibleUnitIn(container, topRef) {
      if (!container || typeof container.getBoundingClientRect !== 'function') return null;
      // ★ 参照必须是「滚动列表视窗的 top」，不是事件卡自己的 top：
      //   事件卡滚到视窗上方后，卡顶是负值，拿它当参照会让卡内第一行永远胜出（用户截图真因）。
      //   便利贴的 body 本身就是滚动容器，body.top 恒等于视窗 top，所以它没这个问题。
      const top = (typeof topRef === 'number' && isFinite(topRef))
        ? topRef : container.getBoundingClientRect().top;
      const cands = Array.prototype.slice.call(container.querySelectorAll(
        '.ev-cb[data-line], .ev-md-edit[data-line], .md-unit-edit[data-start][data-end]'
      ));
      let best = null, bestD = Infinity;
      cands.forEach((el) => {
        const r = el.getBoundingClientRect();
        const d = r.top - top;
        if (r.bottom <= top + 1) return;
        if (d <= -24) return;                 // 與 noteFirstVisibleLine 同保守行高門檻
        if (d < bestD) { bestD = d; best = el; }
      });
      if (!best) return null;
      const l = best.getAttribute('data-line');
      if (l !== null && Number.isFinite(+l)) return { kind: 'check', line: +l };
      const s = +best.getAttribute('data-start'), e = +best.getAttribute('data-end');
      if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
      const unit = best.closest ? best.closest('.md-unit') : null;
      return {
        kind: 'block', start: s, end: e,
        name: (unit && typeof unit.getAttribute === 'function') ? (unit.getAttribute('data-gp-name') || '') : ''
      };
    }
    // 兼容旧调用：整个列表口径（仅用于回退；手动点改用 tlFirstVisibleUnitIn(best)）
    function tlFirstVisibleUnit() {
      let list = null;
      if (typeof tlActiveDetailList === 'function') list = tlActiveDetailList();
      return tlFirstVisibleUnitIn(list, list && list.getBoundingClientRect ? list.getBoundingClientRect().top : undefined);
    }
    // ★ 2026-11-21：手动点的 label 文字必须与 anchor 来自同一个元素。
    const TL_CONTENT_SEL = '.ev-md-check-text, p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, td, th';
    function tlPlainContentText(raw) {
      const s = String(raw == null ? '' : raw).replace(/^[\s>#*+~-]+/, ' ').replace(/[*_`~]/g, ' ')
        .replace(/\s+/g, ' ').trim().replace(/^\s*\[[ xX✓✔]?\]\s*/, '').trim();
      return s.length > 20 ? s.slice(0, 20) + '\u2026' : s;
    }
    function tlAnchorText(row, anchor) {
      if (!row || !anchor || typeof tlLineAnchorInEvent !== 'function') return '';
      const el = tlLineAnchorInEvent(row, anchor);
      if (!el) return '';
      if (anchor.kind === 'check') {
        const holder = el.closest ? el.closest('.ev-md-check') : null;
        const t = holder && holder.querySelector('.ev-md-check-text');
        return tlPlainContentText(t ? t.textContent : el.textContent);
      }
      const unit = (el.closest ? el.closest('.md-unit') : null) || el;
      const inner = Array.prototype.slice.call(unit.querySelectorAll(TL_CONTENT_SEL));
      let first = null;
      for (let i = 0; i < inner.length; i++) {
        if (inner[i].closest && (inner[i].closest('.gp-badges') || inner[i].closest('.ev-date'))) continue;
        first = inner[i]; break;
      }
      const c = first || unit;
      return tlPlainContentText((c.textContent || '').replace(/^\s*/, ''));
    }
    // 🆕 2026-11-21：手动定位点的「事件识别」——主窗当前画面最上方那张事件卡。
    //   ★ 这是翻页正确性的关键：不能拿「便利贴当时显示的页」当来源，必须拿主窗看到的事件 uid。
    //   idx 取便利贴清单里同 uid 的第一张（同一事件可设多张贴）；occDate 供重复事件重定位时选对那笔。
    function tlFirstVisibleEventRef() {
      let list = null;
      if (typeof tlActiveDetailList === 'function') list = tlActiveDetailList();
      if (!list || typeof list.getBoundingClientRect !== 'function') return null;
      const top = list.getBoundingClientRect().top;
      const cards = Array.prototype.slice.call(list.querySelectorAll('.ev-item[data-uid]'));
      let best = null, bestD = Infinity;
      cards.forEach((el) => {
        const r = el.getBoundingClientRect();
        const d = r.top - top;
        if (d <= -Math.max(1, r.height)) return;
        if (d < bestD) { bestD = d; best = el; }
      });
      if (!best) return null;
      const uid = best.getAttribute('data-uid') || '';
      if (!uid) return null;
      let idx = 0;
      try {
        if (typeof tlStickyNoteRefs === 'function' && typeof tlLiveCalEvents === 'function') {
          const hit = tlStickyNoteRefs(tlLiveCalEvents()).find((r) => r && r.key === uid);
          if (hit) idx = +hit.idx || 0;
        }
      } catch (e) { /* 清单拿不到就用第 0 张 */ }
      // ★ 锚点只在 best 这张事件卡内找：绝不能把「下一张独立事件」当成本事件的位置内容
      // ★★ 参照点必须传列表 top：best 卡顶滚到视窗上方时是负值，
      //    若用 best 自己的 top，卡内第一行永远是「最小正距离」→ 每次都存成事件开头。
      const anchor = (typeof tlFirstVisibleUnitIn === 'function') ? tlFirstVisibleUnitIn(best, top) : null;
      const text = anchor ? tlAnchorText(best, anchor) : '';
      if (anchor && text) { anchor.text = text; anchor.focus = 'content'; }
      return {
        eventKey: uid,
        eventIdx: idx,
        occDate: best.getAttribute('data-occ-date') || '',
        anchor: anchor,
        text: text
      };
    }
    // 悬浮返回工具组（fixed 右下）：↩ 返回原位 (N) ＋ ☰ 返回位置清单。
    //   ★ 层数/清单只认主进程快照 payload.entries.length，不再做 `||1` 兜底（那是旧版永远显示 1 的元凶之一）。
    function tlGpReturnEnsureDock() {
      let dock = document.getElementById('tlGpReturnDock');
      if (dock) return dock;
      dock = document.createElement('div');
      dock.id = 'tlGpReturnDock';
      dock.className = 'gp-return-dock';
      const panel = document.createElement('div');
      panel.id = 'tlGpReturnList';
      panel.className = 'gp-return-list';
      // 🆕 返回原位 ＋ 选单合成一个 combo：主按钮直接返回，右侧 ▾ 展开选单
      const combo = document.createElement('div');
      combo.className = 'gp-return-combo';
      const back = document.createElement('button');
      back.id = 'tlGpReturnBtn';
      back.type = 'button';
      back.className = 'gp-return-btn';
      back.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        // 置灰态（只剩手动点、无跳转层）：主按钮点击无效，手动点请从 ▾ 清单点选
        if ((+back.dataset.jumpCount || 0) <= 0) return;
        tlGpReturnBackInvoke();
      });
      // 🆕 2026-11-21：中间 ＋ 直接加手动定位点（免进选单）；参数与选单第二项同口径
      const markBtn = document.createElement('button');
      markBtn.id = 'tlGpReturnMarkBtn';
      markBtn.type = 'button';
      markBtn.className = 'gp-return-mark-btn';
      markBtn.title = '＋ 加定位点：把主窗当前位置记为一个手动返回定位点';
      markBtn.textContent = '＋';
      markBtn.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (window.electronAPI && typeof window.electronAPI.invoke === 'function') {
          // ★ 2026-11-21：只存两个值——① 事件识别（uid/idx/occDate，决定便利贴翻到哪一页）；
          //   ② 事件内相对锚点 anchor（两端共同的行号/区块＋名称）。⛔不再用 mainScrolls 像素快照。
          const ref = (typeof tlFirstVisibleEventRef === 'function') ? tlFirstVisibleEventRef() : null;
          const anchor = (ref && ref.anchor) || null;
          // ★ label 只取这张事件卡自己的锚点文字；⛔不再全列表扫「首行内容」（会抓到下一张事件标题）
          const evTitle = typeof tlFirstVisibleEventTitle === 'function' ? tlFirstVisibleEventTitle() : '';
          const posText = (ref && ref.text) || (anchor && anchor.text) || '';
          const label = evTitle
            ? ('主窗「' + evTitle + '」' + (posText ? '·「' + posText + '」' : ''))
            : (posText ? ('主窗·「' + posText + '」') : '主窗');
          window.electronAPI.invoke('gp-return-mark', {
            type: 'main', label: label,
            eventKey: (ref && ref.eventKey) || '',
            eventIdx: ref ? (+ref.eventIdx || 0) : 0,
            occDate: (ref && ref.occDate) || '',
            eventTitle: evTitle,
            anchor: anchor
          }).then((snap) => tlGpManualMarkToast(snap, label)).catch(() => {});
        }
      });
      const listBtn = document.createElement('button');
      listBtn.id = 'tlGpReturnListBtn';
      listBtn.type = 'button';
      listBtn.className = 'gp-return-list-btn';
      listBtn.title = '返回选单（返回清单／设定返回定位点）';
      listBtn.textContent = '\u25BE';
      listBtn.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        panel.style.display = (panel.style.display === 'flex') ? 'none' : 'flex';
      });
      combo.appendChild(back); combo.appendChild(markBtn); combo.appendChild(listBtn);
      dock.appendChild(panel); dock.appendChild(combo);
      document.body.appendChild(dock);
      return dock;
    }
    // ＋ 加定位点成功后的 toast 文案：项次与清单一致（跳转层数 + 手动点序号），
    //   详细讯息＝来源＋事件标题＋定位内容＋事件内锚点（行号/区块）。
    function tlGpManualMarkToastText(snap, fallbackLabel) {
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
    function tlGpManualMarkToast(snap, fallbackLabel) {
      if (typeof showToast === 'function') showToast(tlGpManualMarkToastText(snap, fallbackLabel), 'success');
    }
    function tlGpReturnBackInvoke(toToken) {
      if (window.electronAPI && typeof window.electronAPI.invoke === 'function') {
        window.electronAPI.invoke('gp-return-back', toToken ? { toToken: +toToken } : {}).catch(() => {});
      }
      const panel = document.getElementById('tlGpReturnList');
      if (panel) panel.style.display = 'none';
    }
    // combo 选单共用渲染：① 返回清单 ② 设定 返回定位点。
    // ★ 2026-11-21：跳转层占深度号（按序返回）；手动点只显示「手动」＋行尾 ✕，不占号、不被按序消费。
    function tlGpReturnRenderPanel(panel, entries, remaining) {
      const esc = tlEscapeHtml;
      const q = (sel) => (typeof panel.querySelector === 'function') ? panel.querySelector(sel) : null;
      const manualLocateOpen = panel.dataset.manualLocateOpen === 'true';
      const previousTitle = q('.gp-return-manual-title');
      const previousDate = q('.gp-return-manual-date');
      const previousLine = q('.gp-return-manual-line');
      const shared = (typeof tlGpLastManualLocate !== 'undefined' && tlGpLastManualLocate) || {};
      // ★ 与返回清单同口径：三栏一律以主进程 lastManualLocate 为权威来源（清单也是每次从主进程重建）。
      //   旧版 `previousXxx ? previousXxx.value : shared.xxx` 让本地旧值永远压过广播值 →
      //   便利贴提交后主窗表单仍显示自己上次的旧值（截图：一端「在电脑上的草稿」、一端「# 在电脑上的草稿」）。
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
        // ★ label 本身已带来源前缀，⛔不要再包一层，否则出现「便利贴「便利贴…」」
        const src = srcTag(strongPos(esc(en.label || (en.type === 'sticky'
          ? ('便利贴 ' + ((+en.idx || 0) + 1)) : '主窗'))));
        const dst = en.targetName ? ' \u2192 ' + esc(en.targetName) : '';
        const ordTag = '<span class="gp-return-list-ord">' + ord + '.</span>';
        const tag = '<span class="gp-return-list-depth">' + (isManual ? '\u{1F4CD}' : depth) + '</span>';
        // 手动点行尾 ✕：唯一删除入口；data-x-token 与行 data-token 分开，点击时 stopPropagation 防止误触返回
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
      panel.innerHTML = '<div class="gp-return-list-title">返回定位</div>' +
        (entries.length
          ? '<div class="gp-return-list-rows" style="display:flex">' + rows + '</div>'
          : '<div class="gp-return-list-empty">尚无定位点</div>') +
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
        const titleInput = q('.gp-return-manual-title');
        const dateInput = q('.gp-return-manual-date');
        const nameCaret = q('.gp-return-name-caret');
        if (titleInput && dateInput) {
          const openNamePicks = (e) => {
            if (e) { e.preventDefault(); e.stopPropagation(); }
            panel.dataset.manualLocateDirty = 'true';
            const old = panel.querySelector('.gp-return-name-picks');
            if (old && old.parentNode) old.parentNode.removeChild(old);
            const cands = tlGpLocateNameCandidates(titleInput.value);
            if (!cands.length) {
              if (typeof showToast === 'function') showToast('找不到符合的日程名称', 'danger');
              return;
            }
            tlGpShowLocateNamePicks(panel, titleInput, dateInput, cands);
          };
          titleInput.addEventListener('dblclick', openNamePicks);
          if (nameCaret) nameCaret.addEventListener('click', openNamePicks);
        }
        manualLocateForm.addEventListener('submit', (e) => {
          e.preventDefault(); e.stopPropagation();
          panel.dataset.manualLocateDirty = 'false';
          tlGpManualLocateSubmit(panel);
        });
        const copyBtn = manualLocateForm.querySelector('.gp-return-manual-copy');
        if (copyBtn) copyBtn.addEventListener('click', (e) => {
          e.preventDefault(); e.stopPropagation();
          tlGpManualLocateCopy(panel);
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
          tlGpReturnBackInvoke(+row.getAttribute('data-token'));
        });
      });
      // ★ 查看定位内容：抽屉复用 .gp-param-drawer 面板样式，切换不触发整行返回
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
          if (window.electronAPI && typeof window.electronAPI.invoke === 'function') {
            window.electronAPI.invoke('gp-return-remove', { token: +x.getAttribute('data-x-token') }).catch(() => {});
          }
        });
      });
    }
    // ★ 名称栏双击 → 按「已输入的部分内容」模糊搜索可能的名称清单（名称 + 起始日期）。
    //   输入先经 tlNormManualTitle 去标示/空白/小写，再对事件标题规范化串做 includes 部分比对。
    //   每项 {title: 显示用干净名称, date: 起始日 YYYY-MM-DD}；无有效起始日的事件跳过；同名同日去重。
    //   ⛔ 只提供候选清单，绝不自动回填、绝不代替提交；点选由 tlGpShowLocateNamePicks 负责回填两栏。
    function tlGpLocateNameCandidates(partial) {
      const textArea = document.getElementById('taskText');
      if (!textArea) return [];
      const needle = tlNormManualTitle(partial);
      const events = tlAllEvents(textArea.value);
      const seen = Object.create(null);
      const out = [];
      (events || []).forEach((ev) => {
        if (!ev) return;
        const full = String(ev.title || '');
        if (needle && tlNormManualTitle(full).indexOf(needle) < 0) return;
        const d = String(ev.date || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;   // 清单要显示起始日，无有效日期者不列
        // 显示名优先去 # / <TAG> 等标示；⟵ 用与标题宽容比对同源的清洗，但保留原大小写以便阅读
        const clean = full.replace(/<\/?[A-Za-z][^>]*>/g, '').replace(/^\s*#{1,6}\s+/, '')
          .replace(/^\s*>\s*/, '').replace(/\s+/g, ' ').trim();
        const key = tlNormManualTitle(clean) + '\u0000' + d;
        const hasSticky = (parseInt(ev.sticky, 10) || 0) > 0;
        // 文件行数＝备注正文行数（手动定位行号同口径），供清单显示、便于判断行号可填范围
        const lineCount = String(ev.notes || '').replace(/\r\n/g, '\n').split('\n').length;
        if (seen[key]) {
          // 同名同日合并为一项：任一笔有便利贴即显示「有」；行数取较大者（覆盖最全）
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
      const viewCands = [];
      const seenView = Object.create(null);
      tlCachedViewRefs().forEach((v) => {
        if (!v || typeof v.key !== 'string') return;
        const full = String(v.title || '');
        const title = full.replace(/<\/?[A-Za-z][^>]*>/g, '').replace(/^\s*#{1,6}\s+/, '').replace(/\s+/g, ' ').trim();
        if (!title || (needle && tlNormManualTitle(title).indexOf(needle) < 0)) return;
        const key = tlNormManualTitle(title);
        if (seenView[key]) return;
        seenView[key] = true;
        viewCands.push({ title: title, date: '', hasSticky: true,
          lineCount: String(v.notes || '').replace(/\r\n/g, '\n').split('\n').length,
          isView: true, viewKey: v.key });
      });
      return sorted.concat(viewCands.sort((a, b) => a.title.localeCompare(b.title)));
    }
    // 在名称栏下方展开双栏清单（名称 | 起始日期），点选即把两项回填到表单对应栏位。
    function tlGpShowLocateNamePicks(panel, titleInput, dateInput, cands) {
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
          titleInput.value = c.title;
          // ★ 快捷插字表单的 {list SCHEDULE} 过滤栏只回填名称，没有日期栏（dateInput 为 null）。
          if (dateInput) dateInput.value = c.date;
          panel.dataset.manualLocateDirty = 'true';
          if (box.parentNode) box.parentNode.removeChild(box);
          if (typeof showToast === 'function') showToast('已带入：' + c.title + '（' + (c.isView ? 'VIEW' : c.date) + '）', 'success');
        });
        box.appendChild(b);
      });
      if (titleInput && titleInput.parentNode) titleInput.parentNode.insertBefore(box, titleInput.nextSibling);
    }
    // ★ 共用核心：按「名称 + 日期 + 备注正文行号(1-based)」定位。
    //   表单提交（record=true）与返回点复用（record=false）走完全相同的定位链；
    //   record=false 只滚＋闪，不再写 gp-return-mark、不联动便利贴，避免返回产生新定位点。
    function tlLocateByFields(fields, opts) {
      const o = opts || {};
      const panel = o.panel || null;
      const title = String((fields && fields.title) || '').trim();
      const date = String((fields && fields.date) || '').trim();
      const lineNumber = Number(fields && fields.line);
      if (!title) { showToast('请输入便利贴名称（日程事件标题）', 'danger'); return; }
      // ★ 2026-12-30：{locate STICKY="VIEW标题"} 无日期时按 VIEW 投影贴标题聚焦（VIEW 没有日期）。
      if (!date) {
        const wantedView = tlNormManualTitle(title);
        const hitView = tlCachedViewRefs().find((v) => v && tlNormManualTitle(v.title) === wantedView);
        if (hitView) {
          if (window.electronAPI && typeof window.electronAPI.invoke === 'function') {
            window.electronAPI.invoke('focus-sticky-note', { key: hitView.key, idx: 0, noFocus: !!(o && o.noFocusSticky) }).catch(() => {});
          }
          return;
        }
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { showToast('日期请填 YYYY-MM-DD', 'danger'); return; }
      if (!Number.isInteger(lineNumber) || lineNumber < 1) { showToast('行号必须是大于 0 的整数', 'danger'); return; }
      const textArea = document.getElementById('taskText');
      if (!textArea) { showToast('找不到当前日程内容', 'danger'); return; }
      // 宽容比对：输入不必照抄 MD/HTML 标示（#、<BIG>、<MARK>、<u>…</u> 等）。
      const wantedTitle = tlNormManualTitle(title);
      const events = tlAllEvents(textArea.value);
      // ★ 名称＝日程事件标题；日期消歧按「显示口径」分级，仍同名同级取第一笔：
      //   ① ev.date 起始日精确（原口径，最优先）
      //   ② ev.endDate 结束日精确
      //   ③ 落在 [date, endDate] 区间内任一天（YYYY-MM-DD 字典序＝时间序）
      //   ④ 事件显示日（tlEventDisplayDate：含 spanDisplay='today' → 今天、'last' → 结束日）
      //   跨天事件的 date 只是起始日，用户看到的是整段区间（本次「在电脑上的草稿」
      //   date=2026-10-22 / endDate=2026-11-01，用户填区间内的 2026-10-26 原本会误报找不到）。
      const rankEventDate = (ev) => {
        const start = String(ev.date || '');
        const end = String(ev.endDate || '');
        if (start === date) return 0;
        if (end && end === date) return 1;
        if (start && end && date >= start && date <= end) return 2;
        const shown = (typeof tlEventDisplayDate === 'function') ? String(tlEventDisplayDate(ev) || '') : start;
        if (shown === date) return 3;
        return -1;
      };
      const matches = events
        .map((ev, i) => ({
          ev, i,
          rank: (ev && tlNormManualTitle(ev.title) === wantedTitle) ? rankEventDate(ev) : -1
        }))
        .filter((x) => x.rank >= 0)
        .sort((a, b) => (a.rank - b.rank) || (a.i - b.i))   // 稳定：同级维持档案原顺序 → 取第一笔
        .map((x) => x.ev);
      if (!matches.length) { showToast('找不到日程事件：' + title + '（' + date + '）', 'danger'); return; }
      const wantedUid = String((fields && fields.uid) || '');
      const wantedEvent = (wantedUid && events.find((ev) => String(ev && ev.uid || '') === wantedUid)) || matches[0];

      const visibleList = typeof tlActiveDetailList === 'function' ? tlActiveDetailList() : null;
      let visibleCard = null;
      if (visibleList && typeof visibleList.querySelectorAll === 'function') {
        const cards = Array.prototype.slice.call(visibleList.querySelectorAll('.ev-item[data-uid]'));
        const cardDateOk = (card) => {
          // uid 一致即同一事件：卡片显示的是「显示在今天」或整段区间时，日期栏不含输入的区间内日期，
          // 不能再拿输入日期当硬门槛，否则可见卡会被误判为不可见、绕去重新渲染路径。
          if (String(card.getAttribute('data-uid') || '') === String(wantedEvent.uid || '')) return true;
          const d = card.querySelector('.ev-date');
          const hay = String(card.getAttribute('data-occ-date') || '') + ' ' + String((d && d.textContent) || '');
          const start = String(wantedEvent.date || '');
          const end = String(wantedEvent.endDate || '');
          if (start && hay.indexOf(start) >= 0) return true;
          if (end && hay.indexOf(end) >= 0) return true;
          return hay.indexOf(date) >= 0;
        };
        visibleCard = cards.find((card) => {
          if (!card.offsetParent || !cardDateOk(card)) return false;
          if (String(card.getAttribute('data-uid') || '') === String(wantedEvent.uid || '')) return true;
          const titleEl = card.querySelector('.ev-title');
          if (!titleEl) return false;
          const clone = titleEl.cloneNode(true);
          clone.querySelectorAll('button, svg, .ev-link, .ev-tags, .ev-span-badge, .ev-sub-progress, .ev-span-display-mode')
            .forEach((el) => el.remove());
          return tlNormManualTitle(clone.textContent) === wantedTitle;
        }) || null;
      }
      if (!visibleCard && tlCalMode !== 'list' && typeof tlSetMode === 'function') {
        tlSetMode('list');
        // 🆕 2026-12-19：列表模式重定位必须把 uid 带上，否则同名同日定义会退回档案第一笔。
        setTimeout(() => tlLocateByFields({ title: title, date: date, line: lineNumber, uid: String((fields && fields.uid) || '') }, o), 0);
        return;
      }
      const event = visibleCard
        ? matches.find((ev) => String(ev.uid || '') === visibleCard.getAttribute('data-uid')) || wantedEvent
        : wantedEvent;
      const requestedLine = lineNumber - 1;
      const noteLines = String(event.notes || '').replace(/\r\n/g, '\n').split('\n');
      if (requestedLine >= noteLines.length) {
        showToast('「' + title + '」只有 ' + noteLines.length + ' 行，找不到第 ' + lineNumber + ' 行', 'danger');
        return;
      }
      // ★ 该行不可定位时：先向上找，向上找不到再向下找（与便利贴同口径）
      const located = tlManualFindLocatable(noteLines, requestedLine);
      let line = located.line;
      let lineText = tlPlainForMatch(noteLines[line]);
      // ★ 2026-12-21：宏定义行（"别名" : "{macro ...}"）在渲染后没有独立行候选，
      //   行序映射会停在上一行。额外带原文文本锚点给便利贴，命中不到时按文本精确找。
      const rawDefLine = String(noteLines[line] == null ? '' : noteLines[line]);
      // ★ 2026-12-21：与 tlCollectGpMacroTable（第 5530 行）的「宏定义行」解析完全同口径——
      //   先去列表符号，再认「"别名" : "指令"」。⛔不再自创 macroDefHead 正则：
      //   旧写法实测只提取到 "-"，经 tlPlainForMatch 去掉行首符号后锚点变成空串，
      //   主窗文本校验与便利贴文本兜底同时失效 → 两端各自退回行序映射，落在不同错误行。
      const defLineForAlias = rawDefLine.trim().replace(/^[-*+]\s+/, '').trim();
      const defAliasMatch = defLineForAlias.match(/^(?:"([^"\n]+)"|'([^'\n]+)'|“([^”\n]+)”)\s*(?::|→|=>)\s*"(.*)"\s*$/);
      let macroAlias = '';
      if (defAliasMatch) {
        for (let k = 1; k <= 3; k += 1) {
          if (defAliasMatch[k] != null) { macroAlias = String(defAliasMatch[k]).trim(); break; }
        }
      }
      const isMacroDefLine = !!macroAlias;
      // ★ 宏定义行里的 `{macro ...}` 在渲染时会被展开成 `{list ...}`，整行原文无法与 DOM 文本匹配；
      //   只取「"别名" :」这一段做锚点（保留原引号与箭头），展开前后都稳定且能区分不同宏定义。
      const aliasPrefix = defLineForAlias.match(/^(?:"[^"\n]+"|'[^'\n]+'|“[^”\n]+”)\s*(?::|→|=>)/);
      const macroDefAnchor = (isMacroDefLine && aliasPrefix) ? aliasPrefix[0].trim() : '';
      let effectiveLine = line;
      let effectiveText = lineText;
      // ★ 前方「本身就有段落」的行，供两种路径共用：可见卡直接试、不可见卡渲染后再试
      const prevLines = [];
      for (let i = line - 1; i >= 0 && prevLines.length < 20; i -= 1) {
        if (tlGpManualPrevContentLine(noteLines, i) !== i) continue;
        const t = tlPlainForMatch(noteLines[i]);
        if (t) prevLines.push({ line: i, text: t });
      }
      let fallbackNotified = false;
      const notifyFallback = (i) => {
        if (fallbackNotified || !Number.isFinite(+i) || +i === requestedLine) return;
        fallbackNotified = true;
        showToast('备注正文第 ' + lineNumber + ' 行没有可定位的段落（空行／纯标记／表格行等），' +
          (located.dir === 'down' ? '已向下找到第 ' : '已向前回退到第 ') + (+i + 1) + ' 行', 'success');
      };
      // 🆕 双向联动：① record=true 时把这次设定写入共享手动定位点（两端 ▾ 清单都看得到）；
      //    ② 同一事件同一行同步到便利贴（翻页/开窗＋滚动闪烁）。只执行一次，取最终回退后的行。
      //    ★ linkSticky=true（{locate} 跳转层）：只做②，不写手动点；两端同一次动作一起闪。
      let linked = false;
      const linkOnce = () => {
        if (linked) return;
        linked = true;
        // ★ 返回点复用：只定位，不新增定位点（否则每按一次返回就多一条手动点）
        if (!o.record && !o.linkSticky) return;
        const api = window.electronAPI;
        if (!api || typeof api.invoke !== 'function') return;
        const anchor = {
          kind: 'check', line: effectiveLine, text: effectiveText, focus: 'content',
          macroDefText: macroDefAnchor,
          gpManualPrevLines: prevLines, gpManualLines: noteLines
        };
        const label = '主窗「' + title + '」·「' + effectiveText + '」';
        const writeMark = (idx) => {
          if (!o.record) return;   // ★ {locate} 只闪便利贴，绝不新增 📍 手动点
          api.invoke('gp-return-mark', {
            type: 'main', label: label,
            eventKey: String(event.uid || ''), eventIdx: +idx || 0,
            occDate: String(event.date || date || ''), eventTitle: String(event.title || title),
            title: title, date: date, line: (+effectiveLine || 0) + 1,   // 🆕 三项设定随快照互通
            anchor: anchor
          }).catch(() => {});
        };
        api.invoke('sticky-note-order').then((res) => {
          const notes = (res && Array.isArray(res.notes)) ? res.notes : [];
          const order = (res && Array.isArray(res.order)) ? res.order : [];
          const sameKey = (n) => n && String(n.key || '') === String(event.uid || '');
          const target = order.find(sameKey) || notes.find(sameKey) || null;
          const idx = target ? (+target.idx || 0) : 0;
          writeMark(idx);   // 清单互通不依赖便利贴是否存在
          if (!target) return;
          const key = String(target.key || '');
          const inOrder = order.some((n) => n && String(n.key || '') === key && (+n.idx || 0) === idx);
          const focusPayload = { key: key, idx: idx, focusUnit: anchor, noFocus: o.noFocusSticky === true };
          if (!inOrder && !target.isOpen) {
            api.invoke('toggle-sticky-note', { key: key, idx: idx })
              .then(() => api.invoke('focus-sticky-note', focusPayload))
              .catch(() => {});
          } else {
            api.invoke('focus-sticky-note', focusPayload).catch(() => {});
          }
        }).catch(() => { if (o.record) writeMark(0); });
      };
      if (visibleCard) {
        let target = null;
        // ★ DOM 里也找不到该行段落时继续逐行往前回退，直到命中真正存在的段落
        for (let i = line; i >= 0; i -= 1) {
          if (tlGpManualPrevContentLine(noteLines, i) !== i) continue;   // 只试「本身就有段落」的行
          const txt = tlPlainForMatch(noteLines[i]);
          if (!txt) continue;
          // ★ 必须把原文行数组一起交给锚点解析器：花刮号指令行靠它反查结果框，
          //   缺了这份资料会退回「行号所在围栏」→ 闪整块围栏（实测返回点150闪成围栏145）。
          let hit = tlLineAnchorInEvent(visibleCard, { line: i, gpManualLines: noteLines });
          // ★ 宏定义行不能被行序映射的「上一行」结果冒充：文本对不上就改走精确文本锚点。
          if (hit && isMacroDefLine && i === line) {
            const want = tlManualLineCompact(macroDefAnchor);
            const got = tlManualLineCompact(hit.textContent || '');
            if (!want || got.indexOf(want) < 0) hit = null;
          }
          hit = hit || tlFindContentByText(visibleCard, isMacroDefLine ? macroDefAnchor : txt) ||
            tlLineByOrder(visibleCard, noteLines, i);
          if (hit) { target = hit; effectiveLine = i; effectiveText = txt; break; }
        }
        if (!target) {
          showToast('「' + title + '」第 1–' + (line + 1) + ' 行都找不到可定位的段落，请检查行号', 'danger');
          return;
        }
        tlScrollLocateTarget(target, visibleList);
        tlBlinkFound(target);
        linkOnce();
      } else {
        const lineRef = {
          line: effectiveLine,
          gpManualPrevLines: prevLines,
          // 渲染后（约 400ms）才可能知道最终落在哪一行 → 回调里再提示，避免报旧行号
          gpManualOnFallback: (i, text) => {
            effectiveLine = i;
            if (text) effectiveText = text;
            notifyFallback(i);
            linkOnce();
          }
        };
        if (!tlScrollToEventByUid(event.uid, lineRef, lineText)) {
          showToast('无法定位日程事件：' + title, 'danger');
          return;
        }
      }
      // 只有真的回退过才提示，让使用者知道「设定值」已被自动前移；
      // 不可见卡的路径延后到渲染落地后，给 gpManualOnFallback 先更新的机会（只提示一次）。
      if (visibleCard) notifyFallback(effectiveLine);
      else setTimeout(() => { notifyFallback(effectiveLine); linkOnce(); }, 480);
      if (panel) {
        panel.dataset.manualLocateOpen = 'false';
        panel.style.display = 'none';
      }
    }
    // 手动定位视窗「复制 locate 指令」：只按当前三个栏位组字并复制到剪贴簿，
    //   ⛔不执行定位、⛔不写 gp-return-mark、⛔不写回档案；与主窗/便利贴的 {locate} 解析同口径。
    function tlGpManualLocateDirective(panel) {
      const titleInput = panel.querySelector('.gp-return-manual-title');
      const dateInput = panel.querySelector('.gp-return-manual-date');
      const lineInput = panel.querySelector('.gp-return-manual-line');
      const title = String((titleInput && titleInput.value) || '').trim();
      const date = String((dateInput && dateInput.value) || '').trim();
      const lineNumber = Number(lineInput && lineInput.value);
      if (!title) { showToast('请输入便利贴名称（日程事件标题）', 'danger'); return ''; }
      // ★ 2026-12-30：VIEW 投影贴无日期，允许空日期并省去 DATE 段。
      const S = window.GpDirectiveSchema || {};
      const isViewName = !!(S.isViewScheduleName && S.isViewScheduleName(title));
      if (!isViewName && !/^\d{4}-\d{2}-\d{2}$/.test(date)) { showToast('日期请填 YYYY-MM-DD', 'danger'); return ''; }
      if (!Number.isInteger(lineNumber) || lineNumber < 1) { showToast('行号必须是大于 0 的整数', 'danger'); return ''; }
      const attrTitle = title.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      return '{locate STICKY="' + attrTitle + '"' + (isViewName ? '' : ' DATE="' + date + '"') + ' LINE=' + lineNumber + '}';
    }
    async function tlGpManualLocateCopy(panel) {
      const directive = tlGpManualLocateDirective(panel);
      if (!directive) return;
      try {
        if (!window.electronAPI || typeof window.electronAPI.writeTextToClipboard !== 'function') {
          throw new Error('剪贴板功能不可用');
        }
        const result = await window.electronAPI.writeTextToClipboard(directive);
        if (!result || result.success !== true) throw new Error((result && result.error) || '写入剪贴板失败');
        showToast('已复制 locate 指令：' + directive, 'success');
      } catch (error) {
        showToast('复制 locate 指令失败：' + (error.message || error), 'danger');
      }
    }
    function tlGpManualLocateSubmit(panel) {
      const titleInput = panel.querySelector('.gp-return-manual-title');
      const dateInput = panel.querySelector('.gp-return-manual-date');
      const lineInput = panel.querySelector('.gp-return-manual-line');
      tlLocateByFields({
        title: String(titleInput && titleInput.value || '').trim(),
        date: String(dateInput && dateInput.value || '').trim(),
        line: Number(lineInput && lineInput.value)
      }, { panel: panel, record: true });
    }
    function tlGpReturnBtnShow(payload) {
      const entries = (payload && Array.isArray(payload.entries)) ? payload.entries : [];
      if (payload && payload.lastManualLocate) tlGpLastManualLocate = payload.lastManualLocate;
      // ★ 角标分别取主进程两个计数：remaining＝跳转层数、manualRemaining＝手动点数；⛔不用 entries.length
      const remaining = Math.max(0, +((payload && payload.remaining) || 0) || 0);
      const manual = Math.max(0, +((payload && payload.manualRemaining) || 0) || 0);
      // 两容器都空：与 gp-return-hide 同口径，主按钮隐藏只留 ▾（0 角标只在「有任一定位点」时显示）
      if (!remaining && !manual) { tlGpReturnBtnHide(); return; }
      const dock = tlGpReturnEnsureDock();
      const btn = document.getElementById('tlGpReturnBtn');
      btn.dataset.jumpCount = String(remaining);   // 点击守卫读它判断是否处于「只剩手动点」置灰态
      // 主按钮右上双角标：金色＝跳转层（按序返回）、📍＝手动点（清单点选）；0 也照常显示
      btn.innerHTML = '\u21A9 返回原位' +
        '<span class="gp-return-badges">' +
          '<span class="gp-return-badge gp-return-badge-jump" title="名称跳转定位点：' + remaining + ' 层">' + remaining + '</span>' +
          '<span class="gp-return-badge gp-return-badge-manual" title="手动定位点：' + manual + ' 个">\u{1F4CD}' + manual + '</span>' +
        '</span>';
      // 只剩手动点（无跳转层）：主按钮保留显示但置灰，点击无效（见 EnsureDock 的 jumpCount 守卫）
      if (remaining > 0) {
        btn.classList.remove('is-idle');
        btn.title = '回到点击名称引用前的位置（还有 ' + remaining + ' 层可返回）';
      } else {
        btn.classList.add('is-idle');
        btn.title = '没有按序返回的定位点；手动定位点请在 ▾ 清单中点选';
      }
      btn.style.display = 'inline-flex';
      const listBtn = document.getElementById('tlGpReturnListBtn');
      if (listBtn) listBtn.style.display = 'inline-flex';
      const panel = document.getElementById('tlGpReturnList');
      if (panel) tlGpReturnRenderPanel(panel, entries, remaining);
      dock.style.display = 'flex';
    }
    function tlGpReturnBtnHide() {
      // 空栈也保留 ▾：使用者要能「随时设定返回定位点」，只隐藏主返回按钮。
      const dock = tlGpReturnEnsureDock();
      const btn = document.getElementById('tlGpReturnBtn');
      if (btn) btn.style.display = 'none';
      const listBtn = document.getElementById('tlGpReturnListBtn');
      if (listBtn) listBtn.style.display = 'inline-flex';
      const panel = document.getElementById('tlGpReturnList');
      if (panel) { tlGpReturnRenderPanel(panel, [], 0); panel.style.display = 'none'; }
      dock.style.display = 'flex';
    }
    // 空栈也先建好 combo 的 ▾：使用者要能「随时设定返回定位点」，不必等跳转发生。
    tlGpReturnBtnHide();
    // 监听主进程广播：显示/隐藏工具组；按主进程给的层数还原主窗滚动（来源无论 main/sticky 都还原主窗）。
    if (typeof window !== 'undefined' && window.electronAPI) {
      if (typeof window.electronAPI.onGpReturnShow === 'function') window.electronAPI.onGpReturnShow((p) => tlGpReturnBtnShow(p));
      if (typeof window.electronAPI.onGpReturnHide === 'function') window.electronAPI.onGpReturnHide(() => tlGpReturnBtnHide());
      // 🆕 2026-11-21 清单点选手动点返回：主进程只送「事件识别 + 相对锚点」，⛔不再还原像素快照
      if (typeof window.electronAPI.onGpReturnRestoreAnchor === 'function') {
        window.electronAPI.onGpReturnRestoreAnchor((p) => {
          // ★ 返回点一律按保存的「名称+日期+行号」重走手动定位链；无三栏时退回旧锚点还原
          if (p && p.locate) tlLocateByFields(p.locate, { record: false });
          else tlRestoreGpAnchor(p);
        });
      }
      if (typeof window.electronAPI.onGpReturnRestore === 'function') {
        window.electronAPI.onGpReturnRestore((p) => {
          // 选清单低层时一次退多层：pop 指定份数，只还原最底那份（＝目标层点击前的位置）
          const count = Math.max(1, +(p && p.count) || 1);
          let snaps = null;
          for (let i = 0; i < count; i++) { const s = tlGpReturnScrollStack.pop(); if (s) snaps = s; }
          if (snaps) tlGpReturnRestoreScrolls(snaps);
        });
      }
      // 主窗重载但主进程栈还在：补占位快照保持两边等长，并恢复按钮显示
      if (typeof window.electronAPI.invoke === 'function') {
        window.electronAPI.invoke('gp-return-state', {}).then((snap) => {
          if (!snap) return;
          // 只有跳转层需要等长本地快照；⛔手动点不进这个栈
          while (tlGpReturnScrollStack.length < (snap.remaining || 0)) tlGpReturnScrollStack.push(tlGpReturnCaptureScrolls());
          // 只剩手动点时也要显示 ▾ 与清单（Show 内部会把主按钮隐藏）
          if ((snap.remaining || 0) > 0 || (snap.manualRemaining || 0) > 0) tlGpReturnBtnShow(snap);
          else if (snap && snap.lastManualLocate) tlGpLastManualLocate = snap.lastManualLocate;
        }).catch(() => {});
      }
    }
    // 跳转入口（主窗内联点击／便利贴经 IPC 都走这里）：0→toast；1→直接跳；多→弹清单让使用者选。
    function tlJumpToGpName(name) {
      const nm = String(name == null ? '' : name).trim();
      if (!nm) return;
      if (tlGpReturnOrigin) tlGpReturnOrigin.targetName = nm;   // 清单里显示「从哪跳去哪」
      const matches = tlCollectGpNames().get(nm.toLowerCase()) || [];
      if (!matches.length) { tlGpReturnAbort(); showToast('找不到围栏名称：' + nm, 'danger'); return; }
      if (matches.length === 1) {
        const m = matches[0];
        tlGpReturnArmAndShow();   // 先 arm：主进程要在便利贴翻页前抓「跳转前那一页」
        tlGlossJumpToFence(m.uid, m.start, m.end, nm);
        return;
      }
      tlOpenGpNamePicker(nm, matches);
    }
    // 🆕 2026-11-22：{list TERM} 中「有围栏详细说明」的花刮号术语胶囊点击 → 跳到其 TERM 围栏位置。
    //   与 tlJumpToGpName 同口径（返回栈＋多命中弹清单），仅索引换成 tlCollectGpTermFences。
    function tlJumpToGpTerm(termName) {
      const nm = String(termName == null ? '' : termName).trim();
      if (!nm) return;
      if (tlGpReturnOrigin) tlGpReturnOrigin.targetName = nm;
      const index = (typeof tlCollectGpTermFences === 'function') ? tlCollectGpTermFences() : new Map();
      const matches = index.get(nm.toLowerCase()) || [];
      if (!matches.length) { tlGpReturnAbort(); showToast('找不到术语「' + nm + '」的围栏说明', 'danger'); return; }
      if (matches.length === 1) {
        const m = matches[0];
        tlGpReturnArmAndShow();
        tlGlossJumpToFence(m.uid, m.start, m.end, nm);
        return;
      }
      tlOpenGpNamePicker(nm, matches, '📖');
    }
    // abort=true（默认，× 按钮/overlay 取消）：回滚本次 prepare 的快照；定位按钮传 false 保留。
    function tlCloseGpNamePicker(abort) {
      const ov = document.getElementById('tlGpNamePickerOverlay');
      if (ov) ov.style.display = 'none';
      if (abort !== false) tlGpReturnAbort();
    }
    // 多个同名围栏的清单弹层（镜像 tlOpenGlossary 的弹层结构）：每行＝行程标题＋日期＋「定位」按钮。
    //   prefix 可选：TERM 跳转传 '📖'，标题显示「📖 术语（N 处围栏）」，与名称跳转的 '{ }' 区分。
    function tlOpenGpNamePicker(name, matches, prefix) {
      const ov = document.getElementById('tlGpNamePickerOverlay');
      const body = document.getElementById('tlGpNamePickerBody');
      if (!ov || !body) { const m = matches[0]; tlGpReturnArmAndShow(); tlGlossJumpToFence(m.uid, m.start, m.end, name); return; }
      const titleEl = document.getElementById('tlGpNamePickerTitle');
      if (titleEl) titleEl.textContent = (prefix || '{ }') + ' ' + name + '（' + matches.length + ' 处围栏）';
      body.innerHTML = matches.map((m) => {
        const label = tlEscapeHtml(m.title || '(无标题)') +
          (m.date ? ' <span class="tl-gpnp-date">' + tlEscapeHtml(m.date) + '</span>' : '');
        return '<div class="tl-gpnp-row"><span class="tl-gpnp-label">' + label + '</span>' +
          '<button type="button" class="tl-gpnp-go" data-uid="' + tlEscapeHtml(m.uid) + '"' +
          ' data-start="' + m.start + '" data-end="' + m.end + '">定位</button></div>';
      }).join('');
      body.querySelectorAll('.tl-gpnp-go').forEach((btn) => {
        btn.addEventListener('click', () => {
          const uid = btn.getAttribute('data-uid');
          const s = parseInt(btn.getAttribute('data-start'), 10);
          const e = parseInt(btn.getAttribute('data-end'), 10);
          tlCloseGpNamePicker(false);                          // 取消＝false：保留本次 prepare 的快照
          tlGpReturnArmAndShow();   // 先 arm：便利贴还没翻页，抓得到来源页
          tlGlossJumpToFence(uid, s, e, name);
        });
      });
      ov.onclick = (e) => { if (e.target === ov) tlCloseGpNamePicker(); };
      ov.style.display = 'flex';
    }
    // 主窗正文名称胶囊左键委托（便利贴窗经 IPC 回主窗走 tlJumpToGpName 同一入口）。
    if (typeof document !== 'undefined') {
      document.addEventListener('click', function (e) {
        // 返回工具组自身点击不参与胶囊委托（它们有自己的监听）
        if (e.target && e.target.closest && e.target.closest('#tlGpReturnDock')) return;
        const ref = e.target && e.target.closest && e.target.closest('.gp-name-ref[data-gp-name-ref]');
        if (!ref) return;
        e.preventDefault();
        e.stopPropagation();
        const evCard = ref.closest('.ev-item');
        const uid = (evCard && evCard.getAttribute('data-uid')) ||
          (ref.closest('[data-uid]') && ref.closest('[data-uid]').getAttribute('data-uid')) || '';
        const titleEl = evCard && evCard.querySelector('.ev-title');
        const label = '主窗' + (titleEl && titleEl.textContent.trim()
          ? '「' + titleEl.textContent.trim().slice(0, 24) + '」' : '');
        tlGpReturnPrepare('main', '', 0, { label: label, uid: uid, localUnit: tlRefLocalUnit(ref), locate: tlLocateFromRef(ref) });
        tlJumpToGpName(ref.getAttribute('data-gp-name-ref'));
      });
      // 🆕 2026-11-22：{list TERM} 花刮号术语胶囊左键 → 跳到 TERM 围栏（等同名称跳转）。
      //   只认带 data-gp-term-nav 的（＝有围栏详细说明者）；右键仍走 TERM 术语菜单。
      document.addEventListener('click', async function (e) {
        if (e.target && e.target.closest && e.target.closest('#tlGpReturnDock')) return;
        // ★ 2026-12-30：VIEW 虚拟日程行走 focus-sticky-note({key})，⛔不走 events.find(uid) 与 YYYY-MM-DD 校验。
        const viewRef = e.target && e.target.closest && e.target.closest('.gp-schedule-ref[data-gp-view-key]');
        if (viewRef) {
          e.preventDefault();
          e.stopPropagation();
          const viewKey = String(viewRef.getAttribute('data-gp-view-key') || '');
          if (!viewKey) return;
          const card = viewRef.closest('.ev-item[data-uid]') || viewRef.closest('[data-uid]');
          const titleEl = card && card.querySelector('.ev-title');
          const sourceUid = card ? String(card.getAttribute('data-uid') || '') : '';
          const locate = tlLocateFromRef(viewRef);
          tlGpReturnPrepare('main', '', 0, {
            label: '主窗' + (titleEl && titleEl.textContent.trim() ? '「' + titleEl.textContent.trim().slice(0, 24) + '」' : ''),
            uid: sourceUid,
            localUnit: tlRefLocalUnit(viewRef),
            locate: locate ? Object.assign({}, locate, { uid: sourceUid }) : null
          });
          if (!window.electronAPI || typeof window.electronAPI.invoke !== 'function') { tlGpReturnAbort(); return; }
          window.electronAPI.invoke('focus-sticky-note', { key: viewKey, idx: 0 }).then((r) => {
            if (!r || !r.success) {
              tlGpReturnAbort();
              if (typeof showToast === 'function') showToast('找不到对应的 VIEW 便利贴', 'danger');
            }
          }).catch(() => tlGpReturnAbort());
          return;
        }
        const scheduleRef = e.target && e.target.closest && e.target.closest('.gp-schedule-ref[data-gp-schedule-uid]');
        if (scheduleRef) {
          e.preventDefault();
          e.stopPropagation();
          const uid = String(scheduleRef.getAttribute('data-gp-schedule-uid') || '');
          const events = (typeof tlLiveCalEvents === 'function') ? tlLiveCalEvents() : (tlCalEvents || []);
          const targetEvent = events.find((item) => item && String(item.uid || '') === uid);
          if (!targetEvent) {
            if (typeof showToast === 'function') showToast('找不到对应的日程事件', 'danger');
            return;
          }
          const card = scheduleRef.closest('.ev-item[data-uid]') || scheduleRef.closest('[data-uid]');
          const titleEl = card && card.querySelector('.ev-title');
          const label = '主窗' + (titleEl && titleEl.textContent.trim()
            ? '「' + titleEl.textContent.trim().slice(0, 24) + '」' : '');
          const sourceUid = card ? String(card.getAttribute('data-uid') || '') : '';
          const locate = tlLocateFromRef(scheduleRef);
          tlGpReturnPrepare('main', '', 0, {
            label, uid: sourceUid,
            localUnit: tlRefLocalUnit(scheduleRef),
            locate: locate ? Object.assign({}, locate, { uid: sourceUid }) : null
          });
          let opened = false;
          if ((parseInt(targetEvent.sticky, 10) || 0) > 0) {
            opened = typeof window.tlFocusStickyNote === 'function'
              ? await window.tlFocusStickyNote(uid, 0) : false;
          } else if (typeof tlIsTempSticky === 'function' && tlIsTempSticky(uid)) {
            opened = await tlOpenEventAsTempSticky(uid);
          } else if (typeof window.tlOfferTempStickyForLocate === 'function') {
            opened = await window.tlOfferTempStickyForLocate({
              uid, title: targetEvent.title, date: targetEvent.date
            });
          }
          if (opened === false) { tlGpReturnAbort(); return; }
          if (typeof tlScrollToEventByUid !== 'function' || !tlScrollToEventByUid(uid)) {
            tlGpReturnAbort();
            if (typeof showToast === 'function') showToast('找不到对应的日程事件', 'danger');
            return;
          }
          tlGpReturnArmAndShow({ noCalibrate: true });
          return;
        }
        const cap = e.target && e.target.closest && e.target.closest('.tl-term-cap[data-gp-term-nav]');
        if (!cap) return;
        e.preventDefault();
        e.stopPropagation();
        const evCard = cap.closest('.ev-item');
        const uid = (evCard && evCard.getAttribute('data-uid')) ||
          (cap.closest('[data-uid]') && cap.closest('[data-uid]').getAttribute('data-uid')) || '';
        const titleEl = evCard && evCard.querySelector('.ev-title');
        const label = '主窗' + (titleEl && titleEl.textContent.trim()
          ? '「' + titleEl.textContent.trim().slice(0, 24) + '」' : '');
        tlGpReturnPrepare('main', '', 0, { label: label, uid: uid, localUnit: tlRefLocalUnit(cap), locate: tlLocateFromRef(cap) });
        tlJumpToGpTerm(cap.getAttribute('data-gp-term-nav'));
      });
      // 🆕 2026-11-24：{whereuse TERM} 位置清单「定位」→ 记当前位置入返回栈，再跳到目标事件/便利贴。
      document.addEventListener('click', function (e) {
        if (e.target && e.target.closest && e.target.closest('#tlGpReturnDock')) return;
        const go = e.target && e.target.closest && e.target.closest('.gp-whereuse-go[data-hit-idx]');
        if (!go) return;
        e.preventDefault();
        e.stopPropagation();
        const box = go.closest ? go.closest('.gp-whereuse-box') : null;
        const boxNo = box ? (+box.getAttribute('data-gp-whereuse-box') || 0) : 0;
        const payload = tlGpWhereuseHitsRead() || {};
        // ★ 抽屉里换过 TERM 时优先用 box 上的最新结果；payload 存的是原 TERM 的位置。
        const hits = (box && box.__whereuseHits) || (payload.hits && payload.hits[boxNo]) || [];
        const hit = hits[+go.getAttribute('data-hit-idx')];
        if (!hit) { showToast('找不到该位置的定位信息', 'danger'); return; }
        const evCard = go.closest('.ev-item') || go.closest('[data-uid]');
        const uid = (evCard && evCard.getAttribute('data-uid')) || '';
        const titleEl = evCard && evCard.querySelector('.ev-title');
        const label = '主窗' + (titleEl && String(titleEl.textContent).trim()
          ? '「' + String(titleEl.textContent).trim().slice(0, 24) + '」' : '');
        tlGpReturnPrepare('main', '', 0, { label: label, uid: uid, localUnit: tlRefLocalUnit(go), locate: tlLocateFromWhereuseRef(go) });
        tlWhereuseJump(hit);
      });
      // 🆕 2026-11-30：{locate} 执行结果标示 → 与 TERM/围栏名称链接同款「跳转层」：
      //   先记点击前位置入返回栈，再以 record:false 定位；⛔不把目标另存成手动定位点。
      document.addEventListener('click', function (e) {
        if (e.target && e.target.closest && e.target.closest('#tlGpReturnDock')) return;
        // 🆕 2026-12-19：宏定义徽标用专属 gp-macro-jump（不混进 gp-locate-go 的 box 序扫描），在此纳入同一委托
        const go = e.target && e.target.closest && e.target.closest('.gp-locate-go[data-gp-locate-title], .gp-macro-jump[data-gp-locate-title]');
        if (!go) return;
        e.preventDefault();
        e.stopPropagation();
        // 🆕 2026-12-27：{locate NAME/TERM} → 与 list NAME/TERM 胶囊同款围栏定位（返回栈来源仍取 locate 指令行）。
        const locateKind = String(go.getAttribute('data-gp-locate-kind') || '').toUpperCase();
        if (locateKind === 'NAME' || locateKind === 'TERM') {
          const name = String(go.getAttribute('data-gp-locate-name') || '').trim();
          if (name) {
            const evCard = go.closest('.ev-item') || go.closest('[data-uid]');
            const uid = (evCard && evCard.getAttribute('data-uid')) || '';
            const titleEl = evCard && evCard.querySelector('.ev-title');
            const label = '主窗' + (titleEl && String(titleEl.textContent).trim()
              ? '「' + String(titleEl.textContent).trim().slice(0, 24) + '」' : '');
            tlGpReturnPrepare('main', '', 0, { label: label, uid: uid, localUnit: tlRefLocalUnit(go), locate: tlLocateFromLocateRef(go) });
            if (locateKind === 'TERM') tlJumpToGpTerm(name); else tlJumpToGpName(name);
          }
          return;
        }
        const fields = {
          title: String(go.getAttribute('data-gp-locate-title') || '').trim(),
          date: String(go.getAttribute('data-gp-locate-date') || '').trim(),
          line: Number(go.getAttribute('data-gp-locate-line'))
        };
        // 🆕 2026-12-19：宏定义徽标带 gpLocUid → 同名同日多份定义时精确定位到那份（tlLocateByFields 认 fields.uid）
        const locUid = String(go.getAttribute('data-gp-locate-uid') || '').trim();
        if (locUid) fields.uid = locUid;
        // ★ 2026-12-30：VIEW 虚拟项的定位钮直接聚焦 VIEW 便利贴，⛔不走 YYYY-MM-DD 日期校验。
        const goViewKey = String(go.getAttribute('data-gp-view-key') || '').trim();
        if (goViewKey) {
          tlGpReturnPrepare('main', '', 0, { label: '主窗', uid: '', localUnit: tlRefLocalUnit(go), locate: tlLocateFromLocateRef(go) });
          tlGpReturnArmAndShow({ noCalibrate: true });
          window.electronAPI.invoke('focus-sticky-note', { key: goViewKey, idx: 0, noFocus: true }).catch(() => {});
          return;
        }
        if (!fields.title || !/^\d{4}-\d{2}-\d{2}$/.test(fields.date) || !Number.isInteger(fields.line) || fields.line < 1) {
          tlLocateByFields(fields, { record: false });   // 交给核心显示参数错误提示
          return;
        }
        const evCard = go.closest('.ev-item') || go.closest('[data-uid]');
        const uid = (evCard && evCard.getAttribute('data-uid')) || '';
        const titleEl = evCard && evCard.querySelector('.ev-title');
        const label = '主窗' + (titleEl && String(titleEl.textContent).trim()
          ? '「' + String(titleEl.textContent).trim().slice(0, 24) + '」' : '');
        tlGpReturnPrepare('main', '', 0, { label: label, uid: uid, localUnit: tlRefLocalUnit(go), locate: tlLocateFromLocateRef(go) });
        // ★ 不让 gp-return-arm 校准便利贴：否则 showStickyNoteAt 会把焦点从主窗抢走。
        tlGpReturnArmAndShow({ noCalibrate: true });
        // ★ 走共享双端定位链：同一次动作同时闪主窗与便利贴，不另写第二套。
        tlLocateByFields(fields, { record: false, linkSticky: true, noFocusSticky: true });
      });
    }
    if (typeof window !== 'undefined') {
      window.tlRenderNameRefs = tlRenderNameRefs;
      window.tlCollectGpNames = tlCollectGpNames;
      window.tlJumpToGpName = tlJumpToGpName;
      window.tlJumpToGpTerm = tlJumpToGpTerm;   // 🆕 便利贴 TERM 胶囊 IPC 入口
      window.tlCollectGpTermFences = tlCollectGpTermFences;
      window.tlGpReturnPrepare = tlGpReturnPrepare;   // 🆕 便利贴 IPC 入口记来源用
      window.tlLocateFromRef = tlLocateFromRef;
      window.tlLocateFromWhereuseRef = tlLocateFromWhereuseRef;
      window.tlLocateByFields = tlLocateByFields;     // ★ 表单提交与返回点共用的三栏定位核心
      window.tlParseLocateToken = tlParseLocateToken; // 🆕 {locate} 指令解析入口（便于三端一致性验证）
      window.tlParseBreakdownToken = tlParseBreakdownToken;   // 🆕 {BREAKDOWN TERM} 三端一致性验证入口
      window.tlBuildTermBreakdown = tlBuildTermBreakdown;
      window.tlBreakdownTreeHtml = tlBreakdownTreeHtml;
      window.tlGpBreakdownBoxHtml = tlGpBreakdownBoxHtml;
      window.tlExpandGpBreakdown = tlExpandGpBreakdown;
      window.tlParseEnumToken = tlParseEnumToken;      // 🆕 {enum} 三端一致性验证入口
      window.tlBuildEnumItems = tlBuildEnumItems;
      window.tlEnumBodyHtml = tlEnumBodyHtml;
      window.tlGpEnumBoxHtml = tlGpEnumBoxHtml;
      window.tlGpEnumRerender = tlGpEnumRerender;  // ★ 主窗 change 实际走 VIEW 委托，需转交本函数（不依赖 D）
      window.tlExpandGpEnums = tlExpandGpEnums;
      window.tlGpReturnRenderPanel = tlGpReturnRenderPanel;
      window.tlWhereuseJump = tlWhereuseJump;        // 🆕 2026-11-24：便利贴 whereuse 定位 IPC 入口
      // 🆕 2026-11-27：whereuse 定位与手动定位点设定共用组件的测试/复用入口
      window.tlWhereuseManualAnchor = tlWhereuseManualAnchor;
      window.tlWhereuseHitAnchor = tlWhereuseHitAnchor;
      window.tlWhereuseLocateMain = tlWhereuseLocateMain;
      window.tlWhereuseLocateSticky = tlWhereuseLocateSticky;
      window.tlCollectGpWhereuseHits = tlCollectGpWhereuseHits;
      window.tlCalibrateMainToUnit = tlCalibrateMainToUnit;  // 🆕 便利贴来源：跳转前校准主窗
      window.tlOpenGpNamePicker = tlOpenGpNamePicker;
      window.tlCloseGpNamePicker = tlCloseGpNamePicker;
    }
    // 跳转核心：定位主画面 [data-uid] 元素 → 平滑滚动居中 → .tl-jump-flash 金色描边闪 5s
    function tlJumpToEventCore(uid) {
      const el = document.querySelector('[data-uid="' + uid + '"]');
      if (!el || !el.offsetParent) { showToast('当前视图未显示该事件，请切换到包含它的视图后再试', 'danger'); return; }
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.remove('tl-jump-flash');
      void el.offsetWidth;  // 强制 reflow 重启动画
      el.classList.add('tl-jump-flash');
      setTimeout(() => el.classList.remove('tl-jump-flash'), 5200);
    }
    // 🆕 滚动定位到某行程的「单一可信来源」：便利贴菜单「滚动」、便利贴编辑窗体关闭后回到该行程共用。
    //    两段式：① 游标／选中日／列表锚点设到该行程日期 → 各模式渲染后自动滚到该日期；
    //            ② 渲染落地后精定位 [data-uid] 事件行（列表／明细）＋金色闪烁；年/月网格无行时退而闪日期格。
    //    返回 true＝已发起滚动；false＝找不到行程或日期（调用方可自行提示，不产生任何卷动副作用）。
    // ★ 2026-11-28：花刮号指令行（{include}/{whereuse}/{list}/{pmenu}/{include picture}）
    //   渲染成 fieldset.gp-include-box，文本会被展开结果污染，行序映射对它无效。
    //   改按「原文行的指令 token」直接找结果框，命中整框（用户规则：闪整个花刮号执行结果框）。
    //   lines[line] 是原文，从里面抽出第一个花刮号 token 及其参数（名称/TERM/查询词）。
    function tlGpBoxAnchorForLine(row, line, lines) {
      if (!row || !Array.isArray(lines) || !Number.isFinite(+line)) return null;
      const n = +line;
      const raw = String(lines[n] == null ? '' : lines[n]);
      // ★ 纯围栏标记行 → 该围栏小事件整块（选行号区间最紧的那层）
      if (new RegExp('^\\s*\\x7b\\/?gp[A-Za-z0-9_]*(?:\\|[^\\x7b\\x7d]*)?\\x7d\\s*$').test(raw)) {
        // ★★ data-start/data-end 在按钮上，不在 .md-unit 上（铁律）；旧版查 .md-unit[data-start] 永远为空。
        //   ★ 定位在围栏定义行 → 闪整个围栏小事件群，⛔不闪编辑小圆点。
        const btns = row.querySelectorAll('.md-unit-edit[data-start][data-end]');
        let hit = null, span = Infinity;
        for (let i = 0; i < btns.length; i += 1) {
          const s = +btns[i].getAttribute('data-start'), e = +btns[i].getAttribute('data-end');
          if (Number.isFinite(s) && Number.isFinite(e) && s <= n && n <= e && (e - s) < span) {
            hit = btns[i]; span = e - s;
          }
        }
        return hit ? (hit.closest('.md-unit') || hit) : null;
      }
      // ★ 花刮号指令行：按「行号所属围栏 + 指令出现序号」定位结果框。
      //   ⚠️ 绝不可按参数值/属性文字找：同一份备注里常有两条同名指令（不同行），
      //   从头遍历 data-gp-include 会先命中前面那行，用户实测第13行错跳到第5行。
      //   占位符按原文顺序注入 → DOM 里 box 顺序 === 原文指令出现顺序，故可用序号精确定位。
      const dirRe = new RegExp('\\x7b(?:include|whereuse|list|pmenu|locate|enum|breakdown|menu)\\b[^\\x7d]*\\x7d', 'gi');
      const own = raw.match(dirRe);
      if (!own || !own.length) return null;
      let scope = row, start = 0, span = Infinity;
      // ★ 同上：行号在按钮上，必须从 .md-unit-edit[data-start] 反查容器。
      const btns = row.querySelectorAll('.md-unit-edit[data-start][data-end]');
      for (let i = 0; i < btns.length; i += 1) {
        const s = +btns[i].getAttribute('data-start'), e = +btns[i].getAttribute('data-end');
        if (Number.isFinite(s) && Number.isFinite(e) && s <= n && n <= e && (e - s) < span) {
          scope = btns[i].closest('.md-unit') || row; start = s; span = e - s;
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
      // 兜底：直接令原文与结果框内的指令原文一致（防序号与 DOM 顺序偶尔不一致）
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
    // 🆕 在事件卡里按 0-based 行号找锚点（便利贴与 calendar 共用 tlRenderNotes，行号一致）。
    function tlLineAnchorInEvent(row, ref) {
      if (!row || !ref || typeof ref !== 'object') return null;
      const line = +ref.line;
      if (Number.isFinite(line)) {
        // ★ 花刮号指令行优先命中整个结果框（用户规则），⛔不再靠会被展开结果污染的 textContent
        const gpBox = tlGpBoxAnchorForLine(row, line, ref.gpManualLines);
        if (gpBox) return gpBox;
        const hit = row.querySelector('.ev-md-edit[data-line="' + line + '"], .ev-cb[data-line="' + line + '"]');
        if (hit) {
          // ★ 编辑小圆点/checkbox 只是「行的把手」，⛔不能拿它当闪烁目标（只闪圆点）。
          //   ★★ 优先取按钮所在行的 DOM 容器：万无一失，⛔不要先用 tlLineByOrder 猜——
          //   主窗徽标/花刮号会污染文字，按原文行序猜会闪到上一行（实测目标126→TEXT行）。
          const ownLine = hit.closest('.ev-md-check, li, p, tr, blockquote');
          if (ownLine) return ownLine;
          const lineEl = (Array.isArray(ref.gpManualLines) && typeof tlLineByOrder === 'function')
            ? tlLineByOrder(row, ref.gpManualLines, line)
            : null;
          return lineEl || hit;
        }
        // ★★ 行号在按钮上（铁律）：从 .md-unit-edit[data-start] 反查容器
        const btns = row.querySelectorAll('.md-unit-edit[data-start][data-end]');
        for (let i = 0; i < btns.length; i++) {
          const s = +btns[i].getAttribute('data-start'), e = +btns[i].getAttribute('data-end');
          if (Number.isFinite(s) && Number.isFinite(e) && s <= line && line <= e) {
            const unit = btns[i].closest('.md-unit') || btns[i];
            // ★ 手动定位点：命中围栏后必须细化到「这一行」，不能返回整个外框——
            //   外框内含花刮号展开结果（{whereuse}/{list} 的 fieldset），滚/闪整个框会
            //   视觉上定位到展开结果第 N 项（用户回报）。与便利贴 noteManualLineUnit 同口径。
            if (Array.isArray(ref.gpManualLines) && typeof tlLineByOrder === 'function') {
              const inner = tlLineByOrder(unit, ref.gpManualLines, line, s);
              if (inner) return inner;
            }
            return unit;
          }
        }
        return null;
      }
      const s = +ref.start, e = +ref.end;
      if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
      const btn = row.querySelector('.md-unit-edit[data-start="' + s + '"][data-end="' + e + '"]');
      if (btn) return btn.closest('.md-unit') || btn;
      const btns2 = row.querySelectorAll('.md-unit-edit[data-start][data-end]');
      for (let i = 0; i < btns2.length; i++) {
        if (+btns2[i].getAttribute('data-start') === s && +btns2[i].getAttribute('data-end') === e) {
          return btns2[i].closest('.md-unit') || btns2[i];
        }
      }
      return null;
    }
    function tlScrollToEventByUid(uid, lineRef, manualLineText) {
      if (!uid) return false;
      const txt = document.getElementById('taskText');
      let list = [];
      // 以「当前编辑缓冲」重新解析为准：写入编辑内容后 uid 会重新指向已落盘事件，tlCalEvents 可能还是旧快照。
      try { list = (typeof tlAllEvents === 'function' && txt) ? tlAllEvents(txt.value) : []; }
      catch (e) { list = []; }
      if (!Array.isArray(list)) list = [];
      let ev = list.find((x) => x && (x.uid || '') === uid);
      if (!ev && Array.isArray(tlCalEvents)) ev = tlCalEvents.find((x) => x && (x.uid || '') === uid);
      if (!ev) return false;
      const date = (typeof tlEventDisplayDate === 'function') ? tlEventDisplayDate(ev) : (ev.date || '');
      if (!date) return false;
      const prevSelected = tlCalSelected;
      const d = new Date(date + 'T00:00:00');
      if (!isNaN(d.getTime())) tlCalCursor = d;
      tlCalSelected = date;
      tlListSel = date;
      if (tlCalMode === 'year') tlYearAutoScrollPending = true;
      if (tlCalMode === 'month') tlMonthAutoScrollPending = true;
      if (tlCalMode === 'list') tlListScrollAnchorPending = true;
      else tlDetailListScrollPending = true;
      // ★ 2026-12-28：定位关键路径保护——期间延后的自订 VIEW 规则计算（~8.2s）必须让路
      window.__tlScrollLocateUntil = Date.now() + 600;
      // ★ 主窗刚因 main-window-shown 真正完整渲染过、且目标日期与当时选中日相同 → 省掉一次整档重渲染
      const justShown = (typeof window !== 'undefined' && window.__tlMainShownRenderedAt && (Date.now() - window.__tlMainShownRenderedAt) < 1500);
      if (!(justShown && prevSelected === date)) tlRenderEventsContent();
      let locateDone = false;
      const finishLocate = () => { locateDone = true; window.__tlScrollLocateUntil = Date.now() + 150; };
      let tries = 0;
      const tryLocate = () => {
        if (locateDone) return;
        tries += 1;
        const activeList = typeof tlActiveDetailList === 'function' ? tlActiveDetailList() : null;
        const eventCards = activeList && typeof activeList.querySelectorAll === 'function'
          ? Array.prototype.slice.call(activeList.querySelectorAll('.ev-item[data-uid]')) : [];
        const row = eventCards.find((card) =>
          card.getAttribute('data-uid') === uid && card.offsetParent
        ) || document.querySelector('[data-uid="' + uid + '"]');
        if (row && row.offsetParent) {
          // 🆕 有便利贴第一行锚点 → 滚到那一行（顶部对齐），不再是整张卡居中。
          let anchor = tlLineAnchorInEvent(row, lineRef) ||
            (typeof manualLineText === 'string' && manualLineText
              ? tlFindContentByText(row, manualLineText) : null);
          // ★ 花刮号指令行等没有 data-line / md-unit 外框 → 与便利贴同口径用「原文行序映射」命中那一行
          if (!anchor && lineRef && Array.isArray(lineRef.gpManualLines)) {
            anchor = tlLineByOrder(row, lineRef.gpManualLines, +lineRef.line);
          }
          // ★ 手动定位点设定：渲染后该行仍找不到段落 → 沿「向前」候选逐行试，直到命中真实段落。
          //   与便利贴 noteFindUnitElement 的 gpManualPrevLines 同口径。
          if (!anchor && lineRef && Array.isArray(lineRef.gpManualPrevLines)) {
            for (let k = 0; k < lineRef.gpManualPrevLines.length; k += 1) {
              const cand = lineRef.gpManualPrevLines[k];
              const hit = tlLineAnchorInEvent(row, cand) ||
                (cand.text ? tlFindContentByText(row, cand.text) : null);
              if (hit) {
                anchor = hit;
                if (typeof lineRef.gpManualOnFallback === 'function') lineRef.gpManualOnFallback(cand.line, cand.text);
                break;
              }
            }
          }
          if (anchor) {
            tlScrollLocateTarget(anchor);
            if (typeof tlBlinkFound === 'function') tlBlinkFound(anchor);
            else {
              anchor.classList.remove('tl-jump-flash'); void anchor.offsetWidth;
              anchor.classList.add('tl-jump-flash');
              setTimeout(function () { anchor.classList.remove('tl-jump-flash'); }, 5200);
            }
            finishLocate();
            return;
          }
          finishLocate();
          if (typeof manualLineText === 'string') {
            showToast('找不到该行的段落，请检查行号', 'danger');
            return;
          }
          try { if (typeof tlJumpToEventCore === 'function') tlJumpToEventCore(uid); } catch (e) { /* 高亮失败不影响滚动 */ }
          return;
        }
        if (typeof manualLineText === 'string') {
          finishLocate();
          showToast('当前列表中找不到该行的段落，请检查事件内容或行号', 'danger');
          return;
        }
        if (tries < 12) { requestAnimationFrame(tryLocate); return; }   // DOM 尚未定稿 → 下一帧再试（上限 12 帧）
        finishLocate();
        const cell = document.querySelector('#tlEvYearGrid .ev-year-day[data-date="' + date + '"], #tlEvMonthGrid .ev-cell[data-date="' + date + '"]');
        if (cell && cell.offsetParent) {
          cell.classList.remove('tl-jump-flash');
          void cell.offsetWidth;  // 强制 reflow 重启动画
          cell.classList.add('tl-jump-flash');
          setTimeout(function () { cell.classList.remove('tl-jump-flash'); }, 5200);
        }
      };
      // ★ 2026-12-28：同步 tlRenderEventsContent 后 DOM 已就位，双帧 rAF（~32ms）命中即定位；
      //   原固定 400ms 等待改为慢速布局兜底，不再每次白等。
      requestAnimationFrame(tryLocate);
      setTimeout(() => { if (!locateDone && tries < 12) tryLocate(); }, 400);
      return true;
    }
    // ★ 手动点 focus:'content'：按「清单显示的那句文字」在同一事件内找回那一行正文
    function tlFindContentByText(row, text) {
      // 清单文字超过 20 字会被截尾加 '…'，匹配时去掉才能对上原文
      const want = String(text == null ? '' : text).replace(/[…]+$/, '').replace(/\s+/g, ' ').trim();
      if (!row || !want || typeof row.querySelectorAll !== 'function') return null;
      const cands = Array.prototype.slice.call(row.querySelectorAll(TL_CONTENT_SEL));
      let exact = null, contained = null, containedLen = Infinity;
      cands.forEach((el) => {
        if (el.closest && (el.closest('.gp-badges') || el.closest('.ev-date'))) return;
        // ★ 花刮号展开结果项不是原文正文，不能当文字兜底锚点（否则定位到「10. 便利贴/日程事件」）
        if (el.closest && el.closest('.gp-include-box')) {
          const isDirective = (el.matches && (el.matches('.gp-include-directive') || el.matches('.gp-exec-directive')))
            || (el.querySelector && el.querySelector('.gp-include-directive, .gp-exec-directive'));
          if (!isDirective) return;
        }
        const t = String(el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!t) return;
        if (t === want) { if (!exact) exact = el; }
        else if (t.indexOf(want) >= 0 && want.length >= 4 && t.length < containedLen) {
          contained = el; containedLen = t.length;
        }
      });
      return exact || contained || null;
    }
    // ★ 与便利贴 noteLineByOrder 同口径：把原文行按文档顺序映射到渲染后的任意正文元素。
    //   花刮号指令行（`- {whereuse ...}`）没有 data-line，也不是 md-unit 外框，只能靠行序映射命中。
    function tlManualLineCompact(s) {
      const raw = String(s == null ? '' : s);
      if (/^[\s|:-]+$/.test(raw) && raw.indexOf('-') >= 0 && raw.indexOf('|') >= 0) return '';
      // ★ 渲染后归一化（两端必须同口径）：表格单元格里的 NAME="X" / TERM="X" 引用会被
      //   tlRenderNameRefs 渲染成「括号徽标 + X」胶囊（原文的 NAME= 和引号消失），<br> 变成换行
      //   （textContent 没有字面标签），中文引号也可能被转成直引号。不折算的话这一行永远
      //   匹配不到 DOM，命中会停在前一行（用户回报：第53行定位到第51行）。
      //   ⛔只处理紧邻左花括号的 NAME/TERM 引用，不动 whereuse 等花刮号指令原文。
      //   [[term:释义:领域]] 同样被渲染成「📖 括号徽标 + term + 领域」胶囊（方括号与冒号消失）。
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
      return tlPlainForMatch(norm)
        .replace(/^\s*\|/, '').replace(/\|\s*$/, '')
        .replace(/[{}|]/g, '').replace(/\s+/g, '')
        .toLocaleLowerCase();
    }
    function tlLineByOrder(root, lines, n, from) {
      if (!root || !Array.isArray(lines) || !Number.isFinite(+n) || +n < 0) return null;
      // ★ `.gp-include-directive` 是 div，花刮号指令原文（如 {whereuse ...}）就在它里面；
      //   不加进候选，行序映射对「纯花刮号指令行」就会落空而误退到前一行。
      const sel = TL_CONTENT_SEL + ', tr, hr, .gp-include-directive, .gp-exec-directive';
      const all = Array.prototype.slice.call(root.querySelectorAll(sel));
      const cands = [];
      all.forEach((el) => {
        if (el.closest && (el.closest('.gp-badges') || el.closest('.ev-date') || el.closest('button'))) return;
        // ★ 花刮号展开结果（{whereuse}/{list}/{pmenu}/{include} 的 fieldset.gp-include-box）里的
        //   li/p/... 是「指令执行后的结果项」，不是原文正文行；收进候选会让行序错位、定位到
        //   展开结果第 N 项（用户回报「10. 便利贴/日程事件」）。只保留指令原文行本身
        //   （.gp-include-directive / .gp-exec-directive），其余框内正文一律排除。
        if (el.closest && el.closest('.gp-include-box')) {
          const isDirective = (el.matches && (el.matches('.gp-include-directive') || el.matches('.gp-exec-directive')))
            || (el.querySelector && el.querySelector('.gp-include-directive, .gp-exec-directive'));
          if (!isDirective) return;
        }
        if (el.matches && (el.matches('td') || el.matches('th'))) {
          const tr = el.parentElement;
          if (!tr || cands.indexOf(tr) >= 0) return;
          cands.push(tr);
        } else if (cands.indexOf(el) < 0) cands.push(el);
      });
      const begin = Number.isFinite(+from) ? Math.max(0, +from) : 0;
      let j = 0, hit = null, lastFound = -1;
      for (let i = Math.min(begin, +n); i <= +n && j < cands.length; i += 1) {
        const want = tlManualLineCompact(lines[i]);
        if (!want) continue;
        // ★ 软换行合并段落：连续纯文本行渲染成同一个 <p>，多行对应一个 DOM 元素。
        //   短文本行若仍在上一个命中候选里就复用，⛔不消耗新候选（否则 hit 停在更前面，
        //   用户回报「设136闪132」）。仅短行(<4字)且候选更长时复用，不影响长文字按顺序消歧。
        if (lastFound >= 0 && lastFound < cands.length && want.length < 4) {
          const prev = tlManualLineCompact(cands[lastFound].textContent);
          if (prev && prev.length > want.length && prev.indexOf(want) >= 0) {
            hit = cands[lastFound];
            continue;
          }
        }
        let found = -1;
        // ★ 一行同时含花刮号指令＋后续文字时，会拆成「指令原文＋多个可见文字片段」。
        //   只在【该行确有花刮号指令且够长】时启用：收集后面所有「属于这一行」的片段，
        //   取最后一个可见元素作为命中点（⛔不能选隐藏的指令原文，否则看不到闪烁）。
        //   这条分支不动普通行，避免全局行序映射被放宽而错位。
        if (want.length >= 20 && /\x7b(?:include|whereuse|list|pmenu|enum|breakdown|gp)/i.test(String(lines[i] || ''))) {
          for (let k = j; k < cands.length; k += 1) {
            const got = tlManualLineCompact(cands[k].textContent);
            if (got && got.length >= 4 && want.indexOf(got) >= 0 && !(cands[k].matches && cands[k].matches('.gp-include-directive, .gp-exec-directive'))) {
              found = k;
            }
          }
          if (found >= 0) { hit = cands[found]; lastFound = found; j = found + 1; continue; }
        }
        for (let k = j; k < cands.length; k += 1) {
          const got = tlManualLineCompact(cands[k].textContent);
          if (!got) continue;
          if (got === want || (want.length >= 4 && got.indexOf(want) >= 0)
            || (want.length >= 1 && want.length < 4 && got.length > want.length && got.indexOf(want) >= 0)) { found = k; break; }
        }
        if (found < 0) continue;
        hit = cands[found]; lastFound = found; j = found + 1;
      }
      return hit;
    }
    // 🆕 2026-11-21：手动定位点返回——只用「事件识别 + 事件内相对锚点」定位主窗。
    //   ① 事件已在画面上（常见情况）：直接滚到同一行，⛔不重绘、⛔不改日期游标，
    //      避免 tlScrollToEventByUid 的 400ms 重绘把刚定位好的画面盖掉；
    //   ② 事件不在画面上：才交 tlScrollToEventByUid 切日期+重绘+滚锚点（菜单「滚动」同款路径）。
    function tlRestoreGpAnchor(payload) {
      const uid = payload && (payload.eventKey || payload.key);
      if (!uid || typeof uid !== 'string') return false;
      const anchor = (payload && (payload.anchor || payload.unit)) || null;
      const occDate = payload && payload.occDate;
      let list = null;
      if (typeof tlActiveDetailList === 'function') list = tlActiveDetailList();
      let row = null;
      if (list && typeof list.querySelectorAll === 'function') {
        const cards = Array.prototype.slice.call(list.querySelectorAll('.ev-item[data-uid="' + uid + '"]'));
        if (occDate) row = cards.find((c) => c.getAttribute('data-occ-date') === occDate) || null;
        if (!row) row = cards.find((c) => c.offsetParent) || cards[0] || null;
      }
      // ★ uid 对不上（例如临时贴/VIEW 来源）时按事件标题兜底找回；只作 fallback，不改正常路径
      if ((!row || !row.offsetParent) && payload && payload.eventTitle) {
        const title = String(payload.eventTitle).replace(/\s+/g, ' ').trim();
        if (title) {
          const all = (list && typeof list.querySelectorAll === 'function')
            ? Array.prototype.slice.call(list.querySelectorAll('.ev-item[data-uid]')) : [];
          row = all.find((c) => {
            const t = c.querySelector('.ev-title');
            return t && String(t.textContent || '').replace(/\s+/g, ' ').trim().indexOf(title) >= 0;
          }) || null;
          if (!row && typeof tlCalEvents !== 'undefined' && Array.isArray(tlCalEvents)) {
            const ev = tlCalEvents.find((e) => e && String(e.title || '').indexOf(title) >= 0);
            if (ev && ev.uid) return (typeof tlScrollToEventByUid === 'function') ? tlScrollToEventByUid(ev.uid, anchor) : false;
          }
        }
      }
      if (!row || !row.offsetParent) {
        return (typeof tlScrollToEventByUid === 'function') ? tlScrollToEventByUid(uid, anchor) : false;
      }
      // ★ 手动点文字优先：滚到/闪烁的就是清单显示的那一行，不是围栏标题或整块中心
      let target = (anchor && anchor.focus === 'content' && anchor.text)
        ? tlFindContentByText(row, anchor.text) : null;
      if (!target && typeof tlLineAnchorInEvent === 'function') target = tlLineAnchorInEvent(row, anchor) || null;
      // ★ 花刮号指令行等无 data-line / md-unit 外框 → 与便利贴同口径的行序映射兜底
      if (!target && anchor && Array.isArray(anchor.gpManualLines)) {
        target = tlLineByOrder(row, anchor.gpManualLines, +anchor.line) || null;
      }
      // ★ 手动定位点清单点选：该行找不到段落时沿前一行方向逐行试（与提交时的回退同口径）
      if (!target && anchor && Array.isArray(anchor.gpManualPrevLines)) {
        for (let i = 0; i < anchor.gpManualPrevLines.length; i += 1) {
          const cand = anchor.gpManualPrevLines[i];
          const hit = tlFindContentByText(row, cand.text) ||
            ((typeof tlLineAnchorInEvent === 'function') ? (tlLineAnchorInEvent(row, cand) || null) : null);
          if (hit) { target = hit; break; }
        }
      }
      const el = target || row;
      tlScrollLocateTarget(el);
      if (typeof tlBlinkFound === 'function') tlBlinkFound(el);
      else {
        el.classList.remove('tl-jump-flash'); void el.offsetWidth;
        el.classList.add('tl-jump-flash');
        setTimeout(function () { el.classList.remove('tl-jump-flash'); }, 5200);
      }
      return true;
    }
    function tlStatsTableHtml(s) {
      const head = '<thead><tr><th>标签</th><th>主事件<br>总计</th><th>主·完成</th><th>主·未完成</th><th>子事件<br>总计</th><th>子·完成</th><th>子·未完成</th></tr></thead>';
      const fam = s.fam || new Set();
      const tagCell = (name) => {
        if (name === '(无标签)') return '<span class="muted">(无标签)</span>';
        // 🆕 未勾选、但被已勾选父阶标签 BOM 带入的子孙标签：标「↳」并注明继承来源（与主程式标签条 active-desc 同义）
        if (!tlStatsFilter.tags.has(name) && fam.has(name)) {
          const src = tlStatsTagInheritSource(name);
          return '<span class="tl-stats-tag-inherit" title="BOM 继承自父阶标签「' + tlEscapeHtml(src) + '」">↳ ' + tlEscapeHtml(name) + '</span>';
        }
        return tlEscapeHtml(name);
      };
      const body = Array.from(s.rows.entries()).sort((a, b) => a[0].localeCompare(b[0], 'zh-Hans')).map(([name, r]) => {
        const detail = '<tr class="tl-stats-detail"><td class="tl-stats-detail" colspan="7"><details><summary>展开明细</summary>' + tlStatsDetailHtml(r) + '</details></td></tr>';
        return '<tr><td class="tl-stats-tag">' + tagCell(name) + '</td>' +
          '<td>' + r.mainTotal + '</td><td>' + r.mainDone + '</td><td>' + r.mainUndone + '</td>' +
          '<td>' + r.subTotal + '</td><td>' + r.subDone + '</td><td>' + r.subUndone + '</td></tr>' + detail;
      }).join('');
      const total = '<tr class="tl-stats-total"><td class="tl-stats-tag">总计</td>' +
        '<td>' + s.mainT + '</td><td>' + s.mainD + '</td><td>' + s.mainU + '</td>' +
        '<td>' + s.subT + '</td><td>' + s.subD + '</td><td>' + s.subU + '</td></tr>';
      return '<table class="tl-stats-table">' + head + '<tbody>' + body + total + '</tbody></table>';
    }
    let tlStatsFilter = { tags: new Set(), status: 'all', mainOnly: false };  // 默认：全部（mainOnly＝只显示事件主体）
    // 统计可选标签＝事件上用过的标签 ∪ ## TAGS 树登记的全部标签
    // 🆕 父阶标签（无事件直接挂靠，如「工作」）也要显示：与主程式标签过滤条 tlRenderTagBar() 同源合并
    function tlStatsTagOptions() {
      const set = new Set();
      tlCalEvents.forEach((ev) => (ev.tags || []).forEach((t) => { const n = tlTagName(t); if (n) set.add(n); }));
      tlAllTagNames().forEach((t) => set.add(t));
      const arr = Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-Hans'));
      arr.push('(无标签)');
      return arr;
    }
    // 该子孙标签是被哪个「已勾选的（祖）父阶标签」BOM 带入：沿父阶向上找最近的已勾选祖先
    function tlStatsTagInheritSource(name) {
      let cur = tlTagParent(name), guard = 0;
      while (cur && guard++ < 100) {
        if (tlStatsFilter.tags.has(cur)) return cur;
        cur = tlTagParent(cur);
      }
      return '';
    }
    let tlStatsTagBoxBound = false;  // 标签胶囊点击委托是否已绑定（只绑一次：容器 #tlEvStatsFilters 稳定，chips 每次重绘）
    function tlRenderStatsFilters() {
      const box = document.getElementById('tlEvStatsFilters');
      if (!box) return;
      const tags = tlStatsTagOptions();
      // 🆕 勾选父阶标签 → BOM 展开出全部子孙标签；未勾选的子孙标签以「继承」态显示（与主程式标签条 active-desc 一致）
      const fam = new Set();
      tlStatsFilter.tags.forEach((t) => tlTagDescendants(t).forEach((d) => fam.add(d)));
      // 胶囊渲染（2026-10-13 由 checkbox 改为胶囊）：与主程式标签过滤条 .ev-tag-chip 完全同一套类名与三态——
      //   .active＝主动勾选（实心蓝白）／.active-desc＝选父阶后被动带入的子孙（ghost 蓝）／无类＝未选
      const tagChips = tags.map((t) => {
        const checked = tlStatsFilter.tags.has(t);
        const inherit = !checked && fam.has(t);
        const cls = 'ev-tag-chip' + (checked ? ' active' : (inherit ? ' active-desc' : ''));
        if (!inherit) {
          return '<span class="' + cls + '" data-tl-stats-tag="' + tlEscapeHtml(t) + '">' + tlEscapeHtml(t) + '</span>';
        }
        const src = tlStatsTagInheritSource(t);
        return '<span class="' + cls + '" data-tl-stats-tag="' + tlEscapeHtml(t) + '" title="BOM 继承自父阶标签「' + tlEscapeHtml(src) + '」（点选可主动勾选）">' + tlEscapeHtml(t) + '</span>';
      }).join('');
      const st = tlStatsFilter.status;
      const radio = (v, label) => '<label class="tl-stats-status"><input type="radio" name="tlStatsStatus" value="' + v + '"' + (st === v ? ' checked' : '') + '> ' + label + '</label>';
      box.innerHTML =
        '<div class="tl-stats-filter-row"><span class="lbl" title="点选胶囊过滤；点选父阶标签＝自动展开 BOM，纳入其全部子孙标签（与主程式标签过滤条同逻辑）">标签：</span><div class="tl-stats-tag-filters">' + (tagChips || '<span class="muted">（无标签可选）</span>') + '</div></div>' +
        '<div class="tl-stats-filter-row"><span class="lbl">完成状态：</span>' + radio('all', '全部') + radio('done', '已完成') + radio('undone', '未完成') +
        '<label class="tl-stats-status tl-stats-mainonly" title="事件主体：无子事件的事件本身＝主体；有子事件的事件由其子事件代表（主事件本身不计入主事件栏）"><input type="checkbox" data-tl-stats-mainonly="1"' + (tlStatsFilter.mainOnly ? ' checked' : '') + '> 只显示事件主体</label></div>';
      // 标签胶囊点击（事件委托，绑定在稳定容器上只绑一次；与主程式 #tlEvTagFilter 委托同模式）
      if (!tlStatsTagBoxBound) {
        tlStatsTagBoxBound = true;
        box.addEventListener('click', (e) => {
          const chip = e.target.closest ? e.target.closest('[data-tl-stats-tag]') : null;
          if (!chip) return;
          const v = chip.getAttribute('data-tl-stats-tag');
          if (tlStatsFilter.tags.has(v)) tlStatsFilter.tags.delete(v); else tlStatsFilter.tags.add(v);
          tlRenderStatsFilters();  // 重绘胶囊：即时切换主动/被动（继承）态
          tlRenderStatsBody();
        });
      }
      box.querySelectorAll('input[name="tlStatsStatus"]').forEach((rb) => {
        rb.addEventListener('change', () => { if (rb.checked) { tlStatsFilter.status = rb.value; tlRenderStatsBody(); } });
      });
      box.querySelectorAll('input[data-tl-stats-mainonly]').forEach((cb) => {
        cb.addEventListener('change', () => { tlStatsFilter.mainOnly = cb.checked; tlRenderStatsBody(); });
      });
    }
    function tlRenderStatsBody() {
      const body = document.getElementById('tlEvStatsBody');
      if (!body) return;
      const s = tlBuildStats(tlStatsFilter);
      const emptyMsg = (tlCalEvents.length === 0) ? 'calendar.md 中还没有任何行程事件' : '没有符合筛选条件的事件';
      body.innerHTML = (s.mainT || s.subT)
        ? tlStatsSummaryHtml(s) + tlStatsTableHtml(s)
        : '<div class="tl-stats-empty">' + emptyMsg + '</div>';
    }
    function tlOpenStats() {
      const overlay = document.getElementById('tlEvStatsOverlay');
      if (!overlay) return;
      const fileEl = document.getElementById('tlEvStatsFile');
      if (fileEl) fileEl.textContent = tlFileSizeLabel();
      tlRenderStatsFilters();
      tlRenderStatsBody();
      overlay.style.display = 'flex';
    }
    function tlCloseStats() {
      const overlay = document.getElementById('tlEvStatsOverlay');
      if (overlay) overlay.style.display = 'none';
      tlStatsTipHide();
    }
    // 🖱 事件统计：子事件内容悬停 → 浅蓝背景 tooltip（替代深色原生 title）
    let tlStatsTipEl = null;
    function tlStatsTipGet() {
      if (!tlStatsTipEl) {
        tlStatsTipEl = document.createElement('div');
        tlStatsTipEl.className = 'tl-stats-tip';
        tlStatsTipEl.setAttribute('role', 'tooltip');
        tlStatsTipEl.style.display = 'none';
        document.body.appendChild(tlStatsTipEl);
      }
      return tlStatsTipEl;
    }
    function tlStatsTipShow(text, x, y) {
      const tip = tlStatsTipGet();
      tip.textContent = text;
      tip.style.display = 'block';
      const r = tip.getBoundingClientRect();
      let left = x + 14, top = y + 14;
      if (left + r.width > window.innerWidth - 8) left = Math.max(8, x - r.width - 14);
      if (top + r.height > window.innerHeight - 8) top = Math.max(8, y - r.height - 14);
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    }
    function tlStatsTipHide() { if (tlStatsTipEl) tlStatsTipEl.style.display = 'none'; }
    // UTF-8 字节长度（纯 JS，无依赖）：用于估算当前加载的 calendar.md 内容大小
    function tlUtf8Len(s) {
      if (!s) return 0;
      let n = 0;
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c < 0x80) n += 1;
        else if (c < 0x800) n += 2;
        else if (c >= 0xD800 && c <= 0xDBFF) { n += 4; i++; } // 代理对
        else n += 3;
      }
      return n;
    }
    // 统计弹层表头：展示「calendar.md 文件名 · 内容大小」（大小取当前编辑器缓冲，即正在统计的数据）
    function tlFileSizeLabel() {
      const t = currentFileTarget();
      const fname = (t && t.name) ? t.name : 'calendar.md';
      const ta = document.getElementById('taskText');
      const bytes = tlUtf8Len(ta ? (ta.value || '') : '');
      const sizeStr = bytes.toLocaleString('en-US') + ' Bytes'; // 固定 byte 顯示＋千分位逗號（不走 formatFileSizeShort 的 KB 縮寫）
      return fname + ' · ' + sizeStr;
    }

    // 日 / 周视图 时间网格（移植自 calendar 插件的 buildTimeGrid，使用 ev- 前缀类名）
    function tlRenderTimeGrid(dayDates) {
      const wrap = document.getElementById('tlEvWeekWrap');
      if (!wrap) return;
      // 重複展開視窗：網格首末日 ±7 天，避免 never 無限展開
      const first = dayDates[0], last = dayDates[dayDates.length - 1];
      tlSetRepeatWindow(tlFmtDate(new Date(first.getFullYear(), first.getMonth(), first.getDate() - 7)), tlFmtDate(new Date(last.getFullYear(), last.getMonth(), last.getDate() + 7)));
      const hourH = dayDates.length > 1 ? 48 : 56;
      const n = dayDates.length;
      const todayStr = tlFmtDate(new Date());
      const now = new Date();
      const allDayByCol = dayDates.map((d) => tlEventsOnDay(tlFmtDate(d)).filter((o) => o.ev.allDay));
      const hasAllDay = allDayByCol.some((arr) => arr.length > 0);
      const WD = ['日', '一', '二', '三', '四', '五', '六'];
      let html = '';
      // 🗓 欄位日期標題：讓每一「直行」看得出是哪一天。
      //    ⚠️ 與時間網格共用同一套 grid 模板（52px + repeat(--cols,1fr)）且一樣受 max-width 限制 → 必定對齊
      html += '<div class="ev-tg-head" style="--cols:' + n + '"><div class="ev-tg-head-gutter"></div>';
      dayDates.forEach((d) => {
        const ds = tlFmtDate(d);
        const dm = String(ds).match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        const label = dm ? (+dm[2]) + '/' + (+dm[3]) : ds;
        // 📕 当天有日记 → 日期旁挂标记（与月格共用 tlDiaryMarkHtml）。
        // ⚠️ 必须放在 .dnum **内部**：.dnum 是 display:block，作为兄弟节点会另起一行 → 整行表头被顶高
        html += '<div class="ev-tg-head-cell' + (ds === todayStr ? ' today' : '') + (ds === tlCalSelected ? ' selected' : '') + '" data-date="' + ds + '" onclick="tlSelectWeekDay(\'' + ds + '\')">' +
          '<span class="dow">週' + WD[d.getDay()] + '</span><span class="dnum">' + label + tlDiaryMarkHtml(ds) + '</span></div>';
      });
      html += '</div>';
      if (hasAllDay) {
        html += '<div class="ev-allday-strip" style="--cols:' + n + '"><div class="label">全天</div>';
        allDayByCol.forEach((arr, ci) => {
          html += '<div class="ev-allday-col" data-date="' + tlFmtDate(dayDates[ci]) + '">';
          arr.forEach((o) => {
            const ev = o.ev;
            html += '<div class="ev-block all-day' + (ev.done ? ' done' : '') + '" data-uid="' + tlEscapeHtml(ev.uid) + '" data-occ-date="' + tlEscapeHtml(tlFmtDate(dayDates[ci])) + '" onclick="tlOpenEventForm(\'' + tlEscapeHtml(ev.uid) + '\')" style="--ev-color:' + tlEscapeHtml(ev.color || TL_CAL_COLORS[0]) + '">' +
              (ev.done ? '\u2713 ' : '') + tlRepeatIcon(ev) + tlRenderInlineMarkdown(ev.title) + tlSpanSuffix(o.idx, o.total) + tlEventTodoLinks(ev) + '</div>';
          });
          html += '</div>';
        });
        html += '</div>';
      }
      // ## HOLIDAY：日/週时间网格顶部「假期」条（与 EVENT 全天条视觉区隔：type 色块）
      const holByCol = dayDates.map((d) => tlHolidaysOnDay(tlFmtDate(d)));
      const hasHoliday = holByCol.some((arr) => arr.length > 0);
      if (hasHoliday) {
        html += '<div class="ev-holiday-strip" style="--cols:' + n + '"><div class="label">假期</div>';
        holByCol.forEach((arr, ci) => {
          html += '<div class="ev-holiday-col" data-date="' + tlFmtDate(dayDates[ci]) + '">';
          arr.forEach((h) => {
            const region = tlHolidayRegionMeta(h.region);
            // 跨天假日：与行程同款「(第几天/共几天)」，一天一格（ci＝所属列＝出现日）
            html += '<div class="ev-holiday-block" style="--holiday-color:' + tlEscapeHtml(region.color) + '" title="' + tlEscapeHtml(h.title) + '">' + region.icon + ' ' + tlRenderInlineMarkdown(h.title) + tlSpanDaySuffix(h, tlFmtDate(dayDates[ci])) + '</div>';
          });
          html += '</div>';
        });
        html += '</div>';
      }
      html += '<div class="ev-timegrid-scroll"><div class="ev-timegrid" style="--cols:' + n + ';--hour-h:' + hourH + 'px;">';
      html += '<div class="ev-tg-gutter">';
      for (let h = 0; h <= 23; h++) html += '<div class="ev-tg-hour-label" style="top:' + (h * hourH) + 'px">' + String(h).padStart(2, '0') + ':00</div>';
      html += '</div>';
      dayDates.forEach((d) => {
        html += '<div class="ev-tg-col" data-date="' + tlFmtDate(d) + '">';
        for (let h = 0; h <= 23; h++) html += '<div class="ev-tg-hour-line" style="top:' + (h * hourH) + 'px"></div>';
        const timed = tlLayoutDay(tlEventsOnDay(tlFmtDate(d)).filter((o) => !o.ev.allDay).map((o) => o.ev));
        timed.forEach(({ e, start, end, col, cols }) => {
          const top = start / 60 * hourH;
          const height = Math.max((end - start) / 60 * hourH, 18);
          const width = 100 / cols;
          const left = col * width;
          const cbg = e.color || TL_CAL_COLORS[0];
          // 時間範圍：有開始時間才顯示
          const tm = (e.allDay || !e.startTime) ? '' : (e.startTime + (e.endTime ? '–' + e.endTime : ''));
          // 備註：只有方塊夠高（日模式下 >=64px，約標題+時間+地點+兩行備註）才顯示，
          //       用 -webkit-line-clamp 限行數，超出仍由 .ev-block 的 overflow:hidden 裁掉
          const notes = (!e.allDay && height >= 64 && e.notes) ? String(e.notes).slice(0, 400) : '';
          html += '<div class="ev-block' + (e.done ? ' done' : '') + '" data-uid="' + tlEscapeHtml(e.uid) + '" data-occ-date="' + tlEscapeHtml(tlFmtDate(d)) + '" onclick="tlOpenEventForm(\'' + tlEscapeHtml(e.uid) + '\')" style="top:' + top + 'px;height:' + height + 'px;left:calc(' + left + '% + 1px);width:calc(' + width + '% - 3px);--ev-color:' + tlEscapeHtml(cbg) + '">' +
            // 跨天定时行程：该列即「出现日」，标题后标 (第几天/共几天)
            '<div class="t">' + (e.done ? '\u2713 ' : '') + tlRepeatIcon(e) + tlRenderInlineMarkdown(e.title) + tlSpanDaySuffix(e, tlFmtDate(d)) + tlEventTodoLinks(e) + '</div>' +
            (tm ? '<div class="tm">' + tlEscapeHtml(tm) + '</div>' : '') +
            (e.location ? '<div class="loc">' + tlEscapeHtml('\ud83d\udccd ' + e.location) + '</div>' : '') +
            (notes ? '<div class="notes">' + tlRenderNotes(notes, e.uid) + '</div>' : '') +
            '</div>';
        });
        html += '</div>';
      });
      dayDates.forEach((d) => {
        if (tlFmtDate(d) === todayStr) {
          const mins = now.getHours() * 60 + now.getMinutes();
          const top = mins / 60 * hourH;
          html += '<div class="ev-tg-now-line" style="top:' + top + 'px" data-date="' + tlFmtDate(d) + '"></div>';
        }
      });
      html += '</div></div>';
      // 上下可拖动分割：时间网格（.ev-split-top）自动占余量，行程明细（.ev-detail）高度由 --ev-detail-h 决定
      wrap.innerHTML = '<div class="ev-timegrid-col ev-split-top">' + html + '</div>' +
        '<div class="ev-hsplit" id="tlEvWeekSplit" title="拖动调整下方行程明细高度（双击复位）"></div>' +
        '<div id="tlEvDayGridList" class="events-list ev-detail"></div>';
      tlBindSplit(wrap, document.getElementById('tlEvWeekSplit'));
      tlRenderDayGridList();
      requestAnimationFrame(() => {
        const sc = wrap.querySelector('.ev-timegrid-scroll');
        if (sc) sc.scrollTop = Math.max(0, now.getHours() * hourH + now.getMinutes() - 120);
      });
    }
    // 日/週时间网格下方明细：日模式显示游标那天、週模式显示当周每天（仅含内容者），
    // 与列表模式一致——每天先假日（.ev-holiday）后行程（.ev-item），保证假日必定可见。
    // 日/週网格下方明细「所顯示的那一天」：日模式＝游标当天；週模式＝选定日（须在当週内），否则今天（若在当週）否则週一
    function tlGridSelectedDay() {
      if (tlCalMode === 'day') return tlFmtDate(tlCalCursor);
      const week = tlWeekDays(tlCalCursor).map(tlFmtDate);
      const today = tlFmtDate(new Date());
      return (tlCalSelected && week.indexOf(tlCalSelected) >= 0) ? tlCalSelected
           : (week.indexOf(today) >= 0 ? today : week[0]);
    }
    function tlRenderDayGridList() {
      const list = document.getElementById('tlEvDayGridList');
      if (!list) return;
      const prevScrollTop = list.scrollTop; // 渲染前记录（确定性还原依据，不依赖缓存）
      const isDay = tlCalMode === 'day';
      const today = tlFmtDate(new Date());
      // 重複展開視窗：整週＝網格首末 ±7 天；單日＝選定日當天
      let rwFrom, rwTo;
      if (tlCalScope === 'full' && !isDay) {
        const wk = tlWeekDays(tlCalCursor);
        rwFrom = tlFmtDate(new Date(wk[0].getFullYear(), wk[0].getMonth(), wk[0].getDate() - 7));
        rwTo = tlFmtDate(new Date(wk[6].getFullYear(), wk[6].getMonth(), wk[6].getDate() + 7));
      } else {
        const ds = tlGridSelectedDay();
        rwFrom = rwTo = ds;
      }
      tlSetRepeatWindow(rwFrom, rwTo);
      const toggle = tlScopeToggleHtml();
      let html = '';
      // 整週（週模式切到「週」）：遍历当周 7 天，跳过无内容日（与列表模式一致）
      if (tlCalScope === 'full' && !isDay) {
        let any = false;
        const sel = tlGridSelectedDay();
        for (const d of tlWeekDays(tlCalCursor)) {
          const ds = tlFmtDate(d);
          const dayItems = tlDayItems(ds);
          const evs = tlSorted(dayItems.events);
          const hols = dayItems.holidays;
          if (!evs.length && !hols.length) continue;
          // toggle 内联进每个日期标题条，随 sticky 一直可见（无需滚回週首）
          let g = tlDateHeader(ds, today, toggle, evs.length + hols.length);
          any = true;
          for (const h of hols) g += tlHolidayHtml(h, today, ds);
          for (const ev of evs) g += tlItemHtml(ev, today, ds);
          html += (ds === sel) ? '<div class="ev-date-group sel-date">' + g + '</div>' : g;
        }
        if (!any) html += '<div class="ev-scope-row">' + toggle + '</div><div class="ev-empty">本周没有行程</div>';
        list.innerHTML = html;
        list.classList.add('scope-follow');
        tlBindActiveDateScroll(list);
        // 明细滚动策略（2026-09-30-v2）：仅显式导航才滚；编辑存档/过滤/搜索/切范围均不自动滚动
        if (tlDetailListScrollPending) { tlDetailListScrollPending = false; tlScrollListToDate(list, list, tlGridSelectedDay()); }
        else { list.scrollTop = prevScrollTop; }
        tlUpdateActiveDate(list);
        tlAfterCalRender();
        return;
      }
      // 单日（默认）：週模式=「选定日」、日模式=游标当天；空日也显示日期标题 + 空提示
      const ds = tlGridSelectedDay();
      const dayItems = tlDayItems(ds);
      const evs = tlSorted(dayItems.events);
      const hols = dayItems.holidays;
      html += tlDateHeader(ds, today, toggle, evs.length + hols.length);
      if (!evs.length && !hols.length) {
        html += '<div class="ev-empty">这一天没有行程</div>';
      } else {
        for (const h of hols) html += tlHolidayHtml(h, today, ds);
        for (const ev of evs) html += tlItemHtml(ev, today, ds);
      }
      list.innerHTML = html;
      list.classList.remove('scope-follow');
      // 日/週单日明细：仅显式导航才滚到该日日期条；否则恢复渲染前位置
      if (tlDetailListScrollPending) { tlDetailListScrollPending = false; tlScrollListToDate(list, list, ds); }
      else { list.scrollTop = prevScrollTop; }
      tlAfterCalRender();
    }
    // 日/週视图：点日期标题切换「下方明细」显示的那一天（与月模式「选中日」、日模式「游标日」一致，均只显示单日）
    function tlSelectWeekDay(ds) {
      tlCalSelected = ds;
      tlDetailListScrollPending = true; // 显式点选日期：明细滚到该日
      if (tlCalMode === 'week') tlRenderTimeGrid(tlWeekDays(tlCalCursor));
      else if (tlCalMode === 'day') tlRenderTimeGrid([tlCalCursor]);
    }
    // 明细范围切换（日 <-> 月/週）：月模式切「整月」、週模式切「整週」；日模式无意义不显示。默认「日」。
    function tlScopeToggleHtml() {
      if (tlCalMode !== 'month' && tlCalMode !== 'week' && tlCalMode !== 'year') return '';
      const isFull = tlCalScope === 'full';
      const fullLabel = tlCalMode === 'week' ? '週' : (tlCalMode === 'year' ? '年' : '月');
      return '<span class="ev-scope-seg" role="group" title="切换下方明细显示范围">' +
        '<button type="button" class="' + (!isFull ? 'active' : '') + '" onclick="tlSetCalScope(\'day\')">日</button>' +
        '<button type="button" class="' + (isFull ? 'active' : '') + '" onclick="tlSetCalScope(\'full\')">' + fullLabel + '</button>' +
        '</span>';
    }
    function tlSetCalScope(s) {
      tlCalScope = (s === 'full') ? 'full' : 'day';
      if (tlCalMode === 'month') tlRenderMonth(document.getElementById('taskText').value);
      else if (tlCalMode === 'week') tlRenderTimeGrid(tlWeekDays(tlCalCursor));
      else if (tlCalMode === 'day') tlRenderTimeGrid([tlCalCursor]);
      else if (tlCalMode === 'year') tlRenderYear(document.getElementById('taskText').value);
    }
    // 行程条 / 月格点击打开表单（阻止冒泡到单元格选择）
    function tlOpenEventFromChip(e, uid) { if (e) e.stopPropagation(); tlOpenEventForm(uid); }

    // 表单内「关联 Todo 卡片」面板
    function tlRenderEvTodoLinkPanel() {
      const panel = document.getElementById('tlEvTodoLinkPanel');
      if (!panel) return;
      if (!tlEvFormTodoIds.length) {
        const has = (typeof todos !== 'undefined') && todos.length;
        panel.innerHTML = '<div class="ev-todo-placeholder">' + (has ? '点此或按 ? 选择要关联的卡片' : '暂无 Todo 卡片') + '</div>';
        return;
      }
      panel.innerHTML = tlEvFormTodoIds.map((id) => {
        const t = (typeof todos !== 'undefined') ? todos.find((x) => x.id === id) : null;
        const name = t ? tlTodoTitle(t) : id;
        return '<span class="ev-todo-chip" data-id="' + tlEscapeHtml(id) + '" title="' + tlEscapeHtml(name) + '"><span class="ev-todo-chip-name" data-id="' + tlEscapeHtml(id) + '">' + tlRenderInlineMarkdown(name) + '</span><span class="ev-todo-chip-x" data-id="' + tlEscapeHtml(id) + '" title="移除">✕</span></span>';
      }).join('');
    }
    function tlRenderEvTodoDropdown() {
      const dd = document.getElementById('tlEvTodoDropdown');
      if (!dd) return;
      const candidates = ((typeof todos !== 'undefined') ? todos : []).filter((t) => tlEvFormTodoIds.indexOf(t.id) < 0);
      if (!candidates.length) { dd.innerHTML = '<div class="ev-todo-dropdown-empty">已无更多卡片可选</div>'; return; }
      dd.innerHTML = candidates.map((t) => '<div class="ev-todo-dropdown-item" data-id="' + tlEscapeHtml(t.id) + '">' + tlRenderInlineMarkdown(tlTodoTitle(t)) + '</div>').join('');
    }
    function tlEvToggleTodoDropdown() {
      const dd = document.getElementById('tlEvTodoDropdown');
      if (!dd) return;
      if (dd.classList.contains('show')) { dd.classList.remove('show'); return; }
      if (!(typeof todos !== 'undefined') || !todos.length) return;
      tlRenderEvTodoDropdown();
      dd.classList.add('show');
    }
    function tlEvAddTodoLink(id) {
      if (!id || tlEvFormTodoIds.indexOf(id) >= 0) return;
      tlEvFormTodoIds.push(id);
      tlRenderEvTodoLinkPanel();
      const left = ((typeof todos !== 'undefined') ? todos : []).filter((t) => tlEvFormTodoIds.indexOf(t.id) < 0);
      if (left.length) tlRenderEvTodoDropdown();
      else { const dd = document.getElementById('tlEvTodoDropdown'); if (dd) dd.classList.remove('show'); }
    }
    function tlEvRemoveTodoLink(id) {
      const i = tlEvFormTodoIds.indexOf(id);
      if (i >= 0) tlEvFormTodoIds.splice(i, 1);
      tlRenderEvTodoLinkPanel();
      const dd = document.getElementById('tlEvTodoDropdown');
      if (dd && dd.classList.contains('show')) tlRenderEvTodoDropdown();
    }

    // ===== 渲染 =====
    function tlRenderEventsContent() {
      if (!calEventsView) return;
      // ★ 2026-12-23：--sticky 启动主窗 show:false，把整档 701KB 草稿展开成数 MB DOM 会卡死隐藏渲染线程；
      //   便利贴内容由 tlStickyNoteRefs 独立下发，不依赖此 DOM。仅保留 tlCalEvents 快照供指令索引使用。
      //   ★ 主窗真正显示后 __todoMainShown 置 true，绕过本短路补一次完整渲染（否则唤醒后日历空白）。
      if (window.__todoOpenSticky && !window.__todoMainShown) {
        const ta = document.getElementById('taskText');
        tlCalEvents = tlAllEvents(ta ? ta.value : '');
        return;
      }
      const mode = tlCalMode;
      const isMonth = mode === 'month';
      const isWeek = mode === 'week';
      const isDay = mode === 'day';
      const isYear = mode === 'year';
      const isGrid = isWeek || isDay; // 日/周共用时间网格
      const setDisp = (id, v) => { const el = document.getElementById(id); if (el) el.style.display = v; };
      const isList = mode === 'list';
      setDisp('tlEvMonthNav', (isMonth || isGrid || isList || isYear) ? '' : 'none');
      setDisp('tlEvMonthWrap', isMonth ? '' : 'none');
      setDisp('tlEvWeekWrap', isGrid ? '' : 'none');
      setDisp('tlEvList', mode === 'list' ? '' : 'none');
      setDisp('tlEvYearWrap', isYear ? '' : 'none');
      setDisp('tlEvDayGridList', isGrid ? '' : 'none');   // 日/週时间网格下方的「当日/当周明细」列表（含假日）
      // 「跨天一笔 / 跨天多笔」切换：只在列表模式出现（月/週/日不显示，也不受其影响）
      setDisp('tlEvMultiDayBtn', isList ? '' : 'none');
      if (isList) tlUpdateMultiDayBtn();
      const lb = document.getElementById('tlEvModeList'); if (lb) lb.classList.toggle('active', mode === 'list');
      const db = document.getElementById('tlEvModeDay'); if (db) db.classList.toggle('active', isDay);
      const wb = document.getElementById('tlEvModeWeek'); if (wb) wb.classList.toggle('active', isWeek);
      const mb = document.getElementById('tlEvModeMonth'); if (mb) mb.classList.toggle('active', isMonth);
      const yb = document.getElementById('tlEvModeYear'); if (yb) yb.classList.toggle('active', isYear);
      const content = document.getElementById('taskText').value;
      tlCalEvents = tlAllEvents(content);
      tlCalHolidays = tlAllHolidays(content);
      tlCalDiaries = tlAllDiaries(content);
      tlRenderTagBar();
      tlRenderHolidayLegend(); // 动态图例：列出 calendar.md 中出现过的地区，辅助「目视差别」
      tlCursorTitle(); // ⚠️ 導航列標題每種模式都要更新（周模式尤其會跨月，不能殘留上次的「X年X月」）
      if (isMonth) tlRenderMonth(content);
      else if (isYear) tlRenderYear(content);
      else if (isGrid) tlRenderTimeGrid(isDay ? [tlCalCursor] : tlWeekDays(tlCalCursor));
      else tlRenderList(content);
      // ★ 定位信标期间列表被重建 → 信标本身挂在 body 不受影响，但目标位置可能变了。
      //   与便利贴 noteSetBodyHtml 同口径：下一帧按同一锚点重找并重画信标到新位置。
      //   ⛔只在保护窗内补，普通重绘不受影响。
      if (tlActiveFlashUnit && Date.now() < tlLocateFlashUntil) {
        const u = tlActiveFlashUnit;
        requestAnimationFrame(() => {
          if (tlActiveFlashUnit !== u) return;   // 期间有新的定位 → 让新的接管
          const fresh = tlRefindFlashTarget(u);
          if (fresh) tlShowLocateBeaconAt(fresh);
        });
      }
    }

    // 導航列標題：依模式顯示「月 / 週區間 / 單日」（與 LITE 版 calCursorTitle 同款）
    function tlCursorTitle() {
      const t = document.getElementById('tlEvMonthTitle');
      if (!t) return;
      const WD = ['日', '一', '二', '三', '四', '五', '六'];
      if (tlCalMode === 'day') {
        const d = tlCalCursor;
        t.textContent = d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 週' + WD[d.getDay()];
      } else if (tlCalMode === 'week') {
        const ds = tlWeekDays(tlCalCursor);
        const y0 = ds[0].getFullYear(), y1 = ds[6].getFullYear();
        // 週區間：起始帶年；跨年時結尾也補年，避免「12/29 – 1/4」看不出年份
        t.textContent = y0 + '/' + (ds[0].getMonth() + 1) + '/' + ds[0].getDate() + ' – ' + (y1 === y0 ? '' : y1 + '/') + (ds[6].getMonth() + 1) + '/' + ds[6].getDate();
      } else if (tlCalMode === 'year') {
        t.textContent = tlCalCursor.getFullYear() + '年';
      } else if (tlCalMode === 'list') {
        t.textContent = '';
      } else {
        t.textContent = tlCalCursor.getFullYear() + '年' + (tlCalCursor.getMonth() + 1) + '月';
      }
    }

    // 🔁 重复规则「说人话」：把 ## EVENT(REPEAT) 的字段翻成一句可读文字（顶栏「重复事件一览」面板用）
    const TL_REPEAT_MODE_LABEL = { daily: '每天', weekly: '每周', monthly: '每月', yearly: '每年' };
    const TL_WD_LABEL = { sun: '日', mon: '一', tue: '二', wed: '三', thu: '四', fri: '五', sat: '六' };
    function tlRepeatRuleText(ev) {
      const mode = ev.repeatMode || '';
      if (!mode) return '';
      const interval = Math.max(1, parseInt(ev.repeatInterval, 10) || 1);
      const unit = { daily: '天', weekly: '周', monthly: '月', yearly: '年' }[mode] || '';
      let s = interval > 1 ? ('每 ' + interval + ' ' + unit) : (TL_REPEAT_MODE_LABEL[mode] || mode);
      if (mode === 'weekly') {
        // 未显式指定星期时按「起始日的星期」回退，与展开引擎 tlExpandRepeats 口径一致
        let wds = ev.repeatWeekDay || [];
        if (!wds.length && ev.date) { const d = new Date(ev.date + 'T00:00:00'); if (!isNaN(d)) wds = [TL_WD[d.getDay()]]; }
        if (wds.length) s += '（' + wds.map((w) => TL_WD_LABEL[w] || w).join('、') + '）';
      } else if (mode === 'monthly' && ev.repeatMonthDay) {
        s += ' 第 ' + (parseInt(ev.repeatMonthDay, 10) || ev.repeatMonthDay) + ' 日';
      } else if (mode === 'yearly' && ev.repeatYearMonthDay) {
        s += ' ' + String(ev.repeatYearMonthDay).replace(/^"|"$/g, '');
      }
      return s;
    }
    function tlRepeatEndText(ev) {
      const t = ev.repeatEndType || 'never';
      if (t === 'count') return '共 ' + (ev.repeatEndValue || '?') + ' 次';
      if (t === 'date') return '至 ' + (ev.repeatEndValue || '?');
      return '永不结束';
    }
    // 一览按钮图标（截图内的小「条列」字形）：三行 + 圆点
    const TL_REPEAT_OV_ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>';

    // 顶栏过滤条：EVENT | HOLIDAY(地区细项) | REPEAT 三类顺序排列（EVENT/REPEAT 默认勾选）
    // EVENT/REPEAT 过滤普通/重复行程；HOLIDAY 分组内为「出现过的地区」细项（颜色/图标与渲染一致，零学习成本）
    function tlRenderHolidayLegend() {
      const el = document.getElementById('tlEvHolidayLegend');
      if (!el) return;
      const catEvent = '<label class="ev-legend-item ev-legend-cat' + (tlCalShowEvents ? '' : ' off') + '" title="勾选显示 / 取消勾选隐藏普通行程（EVENT）">' +
        '<input type="checkbox" ' + (tlCalShowEvents ? 'checked' : '') + ' onchange="tlSetCategoryChecked(\'event\', this.checked)">EVENT</label>';
      const catRepeat = '<label class="ev-legend-item ev-legend-cat' + (tlCalShowRepeat === 'none' ? ' off' : '') + '" title="REPEAT 三态：未勾选＝隐藏全部 / 半勾选＝只显示未来最近一次 / 全勾选＝最近的前一次＋未来4次（最多5次）；点击循环切换">' +
        '<input type="checkbox" id="tlEvRepeatChk" data-rep="repeat" onclick="tlCycleRepeat()" title="点击循环：隐藏全部 → 只显示未来最近一次 → 显示5次">REPEAT</label>';
      const items = [];
      const seen = {};
      for (const h of (tlCalHolidays || [])) {
        const r = (h.region || 'cn').toLowerCase();
        if (seen[r]) continue;
        seen[r] = true;
        const m = tlHolidayRegionMeta(r);
        const on = tlCalRegionFilter.indexOf(r) >= 0;
        items.push('<label class="ev-legend-item' + (on ? '' : ' off') + '" title="勾选显示 / 取消勾选隐藏该地区假日">' +
          '<input type="checkbox" ' + (on ? 'checked' : '') + ' style="accent-color:' + tlEscapeHtml(m.color) + '" onchange="tlSetRegionChecked(\'' + r + '\', this.checked)">' +
          '<span class="ev-legend-dot" style="background:' + tlEscapeHtml(m.color) + '"></span>' + m.icon + tlEscapeHtml(m.label) + '</label>');
      }
      let html = catEvent;
      if (items.length) html += '<span class="ev-legend-sep"></span><span class="ev-legend-label">HOLIDAY:</span>' + items.join('');
      // REPEAT 后接「条列」图标：点击开一览视窗（列出当前所有重复事件设定，点条目可直接编辑）
      const repeatMore = '<button type="button" class="ev-legend-more" title="查看全部重复事件设定" aria-label="查看全部重复事件设定" onclick="tlOpenRepeatOverview()">' + TL_REPEAT_OV_ICON + '</button>';
      html += '<span class="ev-legend-sep"></span>' + catRepeat + repeatMore;
      // 📓 「只显示日记」勾选：只在列表模式出现（月/週/日不显示，也不受其影响）
      if (TL_DIARY_FEATURE_ENABLED && tlCalMode === 'list') {
        tlLoadDiaryOnly();
        html += '<span class="ev-legend-sep"></span>' +
          '<label class="ev-legend-item ev-legend-cat' + (tlCalDiaryOnly ? '' : ' off') + '" title="只在列表模式生效：勾选后列表只列出有写日记的日期（行程与假日暂时隐藏）">' +
          '<input type="checkbox" ' + (tlCalDiaryOnly ? 'checked' : '') + ' onchange="tlSetDiaryOnly(this.checked)">只显示日记</label>';
      }
      // ☐ 「只显示未完成」：全模式生效（年/月/周/日/列表）——勾选后隐藏已完成（✓）的行程（假日无完成态，不受影响）
      tlLoadUndoneOnly();
      html += '<span class="ev-legend-sep"></span>' +
        '<label class="ev-legend-item ev-legend-cat' + (tlCalUndoneOnly ? '' : ' off') + '" title="勾选后隐藏已完成（✓）的行程，只看未完成（年/月/周/日/列表 全模式生效）">' +
        '<input type="checkbox" ' + (tlCalUndoneOnly ? 'checked' : '') + ' onchange="tlSetUndoneOnly(this.checked)">只显示未完成</label>';
      el.style.display = '';
      el.innerHTML = html;
      const repChk = el.querySelector('input[data-rep="repeat"]');
      if (repChk) { repChk.indeterminate = (tlCalShowRepeat === 'next'); repChk.checked = (tlCalShowRepeat === 'some'); }
    }

    // 🔁 重复事件一览：条列当前 calendar.md 中所有 ## EVENT(REPEAT)；点条目 → 套用既有行程编辑表单
    function tlRepeatOvItemHtml(ev) {
      const rule = tlRepeatRuleText(ev) + ' · ' + tlRepeatEndText(ev);
      const ex = (ev.repeatExcludeDates && ev.repeatExcludeDates.length) ? ' · 排除 ' + ev.repeatExcludeDates.length + ' 天' : '';
      const when = ev.allDay ? '全天' : (ev.startTime ? ev.startTime + (ev.endTime ? '-' + ev.endTime : '') : '');
      return '<div class="tl-repeat-ov-item" data-uid="' + tlEscapeHtml(ev.uid) + '" onclick="tlOpenRepeatEvent(\'' + tlEscapeHtml(ev.uid) + '\')">' +
        '<span class="tl-repeat-ov-swatch" style="background:' + tlEscapeHtml(ev.color) + '"></span>' +
        '<div class="tl-repeat-ov-main">' +
        '<div class="tl-repeat-ov-title">' + tlRepeatIcon(ev) + tlRenderInlineMarkdown(ev.title) + '</div>' +
        '<div class="tl-repeat-ov-rule">' + tlEscapeHtml(rule) + '</div>' +
        '<div class="tl-repeat-ov-meta">' + tlEscapeHtml('起始 ' + ev.date + (when ? ' · ' + when : '') + ex) + '</div>' +
        '</div></div>';
    }
    function tlOpenRepeatOverview() {
      if (!isCalendarMdDoc()) return;
      tlCalEvents = tlAllEvents(document.getElementById('taskText').value);
      const reps = tlCalEvents.filter((e) => e.repeatMode).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      const cnt = document.getElementById('tlRepeatOvCount');
      if (cnt) cnt.textContent = reps.length ? '（共 ' + reps.length + ' 条）' : '';
      const list = document.getElementById('tlRepeatOvList');
      if (list) {
        list.innerHTML = reps.length ? reps.map(tlRepeatOvItemHtml).join('')
          : '<div class="tl-repeat-ov-empty">目前没有任何重复事件<br><span class="tl-repeat-ov-empty-hint">点下方「＋ 新增重复事件」开始</span></div>';
      }
      const ov = document.getElementById('tlRepeatOverviewOverlay');
      if (ov) ov.style.display = 'flex';
    }
    // 点条目：先关一览，再开既有编辑表单（uid 相同，编辑后写回缓冲，按编辑器「保存」落盘）
    function tlOpenRepeatEvent(uid) { tlCloseRepeatOverview(); tlOpenEventForm(uid); }
    // 一览面板的「新增重复事件」：关一览 → 开「新增行程」表单并预置为重复模式（不另写一套表单）
    function tlNewRepeatEvent() { tlCloseRepeatOverview(); tlOpenEventForm(null, null, { repeat: true }); }
    function tlCloseRepeatOverview() {
      const ov = document.getElementById('tlRepeatOverviewOverlay');
      if (ov) ov.style.display = 'none';
    }

    function tlSetMode(mode) {
      tlCalMode = (mode === 'month') ? 'month' : (mode === 'week') ? 'week' : (mode === 'day') ? 'day' : (mode === 'year') ? 'year' : 'list';
      // 第十一批：年视图下方明细默认「整年」（full）；月/週/日恢复「默认以日显示」（day）
      tlCalScope = (tlCalMode === 'year') ? 'full' : 'day';
      if ((tlCalMode === 'month' || tlCalMode === 'year') && !tlCalSelected) tlCalSelected = tlFmtDate(new Date());
      if (tlCalMode === 'year') tlYearAutoScrollPending = true; // 网格：切到年视图滚动到当前月份
      if (tlCalMode === 'month') tlMonthAutoScrollPending = true; // 网格：切到月视图滚动到今天日期
      // 模式切换 / 进入：表身明细（年/月/周/日）或列表滚到今天（满足"切换模式后定位今天"）；编辑存档不在此路径 → 不滚
      if (tlCalMode === 'list') tlListScrollAnchorPending = true;
      else tlDetailListScrollPending = true;
      tlRenderEventsContent();
    }

    // 上/下一期：按当前模式步进（月→月、周→周、日→日、年→年）
    function tlCalStepCursor(dir) {
      if (tlCalMode === 'week') tlCalCursor = tlAddDays(tlCalCursor, dir * 7);
      else if (tlCalMode === 'day') tlCalCursor = tlAddDays(tlCalCursor, dir);
      else if (tlCalMode === 'year') tlCalCursor = new Date(tlCalCursor.getFullYear() + dir, tlCalCursor.getMonth(), 1);
      else tlCalCursor = new Date(tlCalCursor.getFullYear(), tlCalCursor.getMonth() + dir, 1);
      if (tlCalMode === 'month' && !tlCalSelected) tlCalSelected = tlFmtDate(tlCalCursor);
      tlRenderEventsContent();
    }

    // ===== 年视图：12 个月迷你月历（点击日期选日→下部显示明细；点击月份名 → 月视图） =====
    function tlRenderYear(content) {
      const grid = document.getElementById('tlEvYearGrid');
      if (!grid) return;
      tlCalEvents = tlAllEvents(content);
      tlCalHolidays = tlAllHolidays(content);
      tlCalDiaries = tlAllDiaries(content);
      const y = tlCalCursor.getFullYear();
      // 重複展開視窗：整年，重复事件/跨天行程首尾由展开引擎自行处理
      tlSetRepeatWindow(y + '-01-01', y + '-12-31');
      // 全年逐日事件出现（含跨天/重复展开，套用标签/分类过滤）→ 12 个月共用同一份
      const occByDate = {};
      tlCalEvents.filter(tlEventShown).forEach((ev) => {
        tlEventOccurrences(ev).forEach((o) => { (occByDate[o.date] = occByDate[o.date] || []).push(o); });
      });
      const today = tlFmtDate(new Date());
      const todayY = +today.slice(0, 4);
      const todayM = +today.slice(5, 7) - 1; // 0-based：今天所在月份（年视图月份卡片金色外框用）
      if (!tlCalSelected) tlCalSelected = today;
      const WD = ['一', '二', '三', '四', '五', '六', '日'];
      let html = '';
      for (let m = 0; m < 12; m++) {
        const daysInMonth = new Date(y, m + 1, 0).getDate();
        const offset = (new Date(y, m, 1).getDay() + 6) % 7; // 周一=0
        // 第十一批续：今天所在月份加金色外框（.cur-month），随视图年份自动判定
        const isCurMonth = (y === todayY && m === todayM);
        html += '<div class="ev-year-month' + (isCurMonth ? ' cur-month' : '') + '"><div class="ev-year-mh" onclick="tlGotoMonthFromYear(' + y + ',' + m + ')">' + (m + 1) + '月</div>';
        html += '<div class="ev-year-grid">';
        html += WD.map((w) => '<div class="ev-year-wd">' + w + '</div>').join('');
        for (let k = 0; k < offset; k++) html += '<div></div>';
        for (let d = 1; d <= daysInMonth; d++) {
          const ds = y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
          const occ = (occByDate[ds] || []).slice().sort(tlOccSort);
          const hols = tlHolidaysOnDay(ds);
          // 事件与假日合并成彩色圆点（最多 3 个；事件优先，假日其次），用 title 悬停列出标题
          const marks = [];
          for (const o of occ) marks.push({ color: o.ev.color || TL_CAL_COLORS[0], title: o.ev.title });
          for (const h of hols) marks.push({ color: tlHolidayRegionMeta(h.region).color, title: h.title });
          let dots = '';
          for (let i = 0; i < Math.min(3, marks.length); i++) {
            dots += '<span class="ev-year-dot" style="background:' + tlEscapeHtml(marks[i].color) + '"></span>';
          }
          if (marks.length > 3) dots += '<span class="ev-year-more">+' + (marks.length - 3) + '</span>';
          const evUids = occ.map((o) => o.ev.uid).join(',');
          html += '<div class="ev-year-day' + (ds === today ? ' today' : '') + (ds === tlCalSelected ? ' selected' : '') + '" data-date="' + ds + '" data-ev-uids="' + tlEscapeHtml(evUids) + '" onclick="tlSelectDateFromYear(\'' + ds + '\')">' +
            '<span class="n">' + d + '</span>' +
            (dots ? '<span class="ev-year-dots">' + dots + '</span>' : '') +
            '</div>';
        }
        html += '</div></div>';
      }
      grid.innerHTML = html;
      tlBindSplit(document.getElementById('tlEvYearWrap'), document.getElementById('tlEvYearSplit'));
      tlRenderYearDayList();
      if (tlYearAutoScrollPending) {
        tlYearAutoScrollPending = false;
        tlScrollYearToCurrentMonth();
      }
    }
    // 年视图：若「选中日所在月份」卡片未完整显示在滚动区内，则平滑滚动到可视区中央
    //   （tlCalSelected 为今天时即原「当前月份」行为；便利贴「滚动」会预先把选中日设到目标行程日期）
    function tlScrollYearToCurrentMonth(_n) {
      const selCell = tlCalSelected ? document.querySelector('#tlEvYearGrid .ev-year-day[data-date="' + tlCalSelected + '"]') : null;
      const cur = (selCell && selCell.closest('.ev-year-month')) || document.querySelector('#tlEvYearGrid .ev-year-month.cur-month');
      const scroller = document.querySelector('#tlEvYearWrap .ev-month-scroll');
      if (!cur || !scroller) return;
      // 📎 容器尚未布局（rect 全 0）时，误判为「已完整显示」会跳过滚动；未布局则延后一帧重试（上限 60）
      if (!scroller.offsetHeight) { if ((_n || 0) < 60) requestAnimationFrame(() => tlScrollYearToCurrentMonth((_n || 0) + 1)); return; }
      const sr = scroller.getBoundingClientRect();
      const cr = cur.getBoundingClientRect();
      // 已完整显示：无需滚动
      if (cr.top >= sr.top && cr.bottom <= sr.bottom) return;
      cur.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
    }
    // 年视图：点日期选日 → 重绘选中态 + 下部明细；400ms 内连点同一天＝快速新增（与月视图一致）
    let tlYearLastCellClick = { date: null, t: 0 };
    function tlSelectDateFromYear(ds) {
      const now = Date.now();
      const isDbl = tlYearLastCellClick.date === ds && (now - tlYearLastCellClick.t) < 400;
      tlYearLastCellClick = isDbl ? { date: null, t: 0 } : { date: ds, t: now };
      tlCalSelected = ds;
      if (isDbl) { tlOpenEventForm(null, ds); return; }
      tlDetailListScrollPending = true; // 显式点选日期：明细滚到该日
      tlRenderYear(document.getElementById('taskText').value);
    }
    // 年视图下部：选定日行程明细（「日」=当天；年模式「年」=整年；月模式「月」=选中日所在整月，与月视图同口径）
    function tlRenderYearDayList() {
      const list = document.getElementById('tlEvYearDayList');
      if (!list) return;
      const prevScrollTop = list.scrollTop; // 渲染前记录（确定性还原依据，不依赖缓存）
      const today = tlFmtDate(new Date());
      const sel = tlCalSelected || today;
      const toggle = tlScopeToggleHtml();
      const mm = String(sel).match(/^(\d{4})-(\d{1,2})-\d{1,2}$/);
      const my = mm ? +mm[1] : tlCalCursor.getFullYear();
      const mo = mm ? +mm[2] - 1 : tlCalCursor.getMonth();
      if (tlCalScope === 'full') {
        // ⚠️ 年模式下的「年」范围必须取「整年」——曾一律沿用选中日所在月份 → 用户实测「by年 却只看到某一个月」
        const isYearScope = tlCalMode === 'year';
        const prefix = isYearScope ? String(my) : (my + '-' + String(mo + 1).padStart(2, '0'));
        // 重复展开视窗：年＝整年；月＝选中日所在月 + 前 7 天
        if (isYearScope) tlSetRepeatWindow(my + '-01-01', my + '-12-31');
        else tlSetRepeatWindow(tlFmtDate(new Date(my, mo, 1 - 7)), tlFmtDate(new Date(my, mo + 1, 0)));
        const byDate = tlEventsByDate(tlCalEvents.filter(tlEventShown), (ds) => typeof ds === 'string' && ds.slice(0, prefix.length) === prefix);
        const dates = Array.from(byDate.keys()).sort();
        let total = 0;
        byDate.forEach((g) => { total += g.events.length + g.holidays.length; });
        let html = '';
        if (!dates.length) html += '<div class="ev-date active">' + (isYearScope ? my + '年' : (mo + 1) + '月') + ' <span class="ev-week">全部 ' + total + ' 条</span>' +
          '<span style="flex:1"></span>' + toggle + '</div><div class="ev-empty">' + (isYearScope ? '本年没有行程' : '本月没有行程') + '</div>';
        else {
          for (let i = 0; i < dates.length; i++) {
            const grp = byDate.get(dates[i]);
            let g = tlDateHeader(dates[i], today, toggle, grp.events.length + grp.holidays.length);
            for (const h of grp.holidays) g += tlHolidayHtml(h, today, dates[i]);
            for (const ev of tlSorted(grp.events)) g += tlItemHtml(ev, today, dates[i]);
            html += (dates[i] === sel) ? '<div class="ev-date-group sel-date">' + g + '</div>' : g;
          }
        }
        list.innerHTML = html;
        list.classList.add('scope-follow');
        tlBindActiveDateScroll(list);
        // 明细滚动策略（2026-09-30-v2）：仅显式导航（今天/点选日期）才滚到选定日；编辑存档/过滤/搜索/切范围均不自动滚动
        if (tlDetailListScrollPending) { tlDetailListScrollPending = false; tlScrollListToDate(list, list, sel); }
        else { list.scrollTop = prevScrollTop; }
        tlUpdateActiveDate(list);
        tlAfterCalRender();
        return;
      }
      // 「日」范围（默认）：选定日单日
      tlSetRepeatWindow(sel, sel);
      const dayItems = tlDayItems(sel);
      const evs = tlSorted(dayItems.events);
      const hols = dayItems.holidays;
      let html = tlDateHeader(sel, today, toggle, evs.length + hols.length);
      if (!evs.length && !hols.length) html += '<div class="ev-empty">这一天没有行程</div>';
      else {
        for (const h of hols) html += tlHolidayHtml(h, today, sel);
        for (const ev of evs) html += tlItemHtml(ev, today, sel);
      }
      list.classList.remove('scope-follow');
      list.innerHTML = html;
      tlAfterCalRender();
    }
    // 年视图：点月份名 → 切到该月的「月」视图
    function tlGotoMonthFromYear(y, m) {
      tlCalCursor = new Date(y, m, 1);
      tlCalSelected = tlFmtDate(new Date(y, m, 1));
      tlSetMode('month');
    }

    // ⏳ 倒計時標籤：今天 / N天后 / N天前（日期字符串安全運算，不受時區/夏令時影響）
    function tlCountdownLabel(date, today) {
      const p = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
      const a = p(date), b = p(today);
      if (!a || !b) return '';
      const diff = Math.round((a - b) / 86400000);
      if (diff === 0) return '今天';
      return diff > 0 ? diff + '天后' : (-diff) + '天前';
    }

    // opts.noAdd：抑制日期标题右侧的「＋ 新增」（「只显示日记」过滤下新增的行程不会出现在列表里，避免误导）
    function tlDateHeader(date, today, extra, count, opts) {
      const m = String(date || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
      const WD = ['日', '一', '二', '三', '四', '五', '六'];
      let label = '日期未知', week = '';
      if (m) {
        const d = new Date(+m[1], +m[2] - 1, +m[3]);
        label = (+m[1]) + '年' + (+m[2]) + '月' + (+m[3]) + '日';
        week = WD[d.getDay()];
      }
      const isToday = date === today;
      const cd = tlCountdownLabel(date, today);
      const cp = tlLunarCompact(date);
      const lunarHdr = cp.lunarText ? '農曆 ' + cp.lunarText + (cp.jieqi ? ' · ' + cp.jieqi : '') : (cp.jieqi || '');
      const dy = tlDiaryOnDate(date);
      const diaryBtn = '<button type="button" class="ev-day-diary' + (dy ? (dy.ro ? ' ro' : ' has') : '') + '" title="' + (dy ? '已有日记 · 点击编辑' : '写日记') + '" data-ev-diary="' + tlEscapeHtml(date) + '" onclick="tlOpenDiaryForm(\'' + date + '\')">\ud83d\udcd5</button>';
      return '<div class="ev-date' + (isToday ? ' today' : '') + '" data-ev-date="' + tlEscapeHtml(date) + '">' + label +
        (week ? '<span class="ev-week">週' + week + '</span>' : '') +
        // ⏳ 倒計時徽章：每天必顯示（今天＝高亮，其餘＝灰底），取代原先「僅今天顯示」
        (cd ? '<span class="ev-today-badge' + (isToday ? '' : ' dim') + '">' + cd + '</span>' : '') +
        // 当天条数（与「日」范围单日标题的「· N 条」一致；列表/整月/整週分组标题都显示）
        (typeof count === 'number' ? '<span class="ev-week">· ' + count + ' 条</span>' : '') +
        (lunarHdr ? '<span class="ev-lunar hdr" onclick="tlShowAlmanac(\'' + date + '\',this)" title="農民曆 / 老黃曆">' + tlEscapeHtml(lunarHdr) + '</span>' : '') +
        (extra || '') +
        diaryBtn +
        ((opts && opts.noAdd) ? '' : '<button type="button" class="ev-day-add" onclick="tlOpenEventForm(null, \'' + date + '\')">＋ 新增</button>') +
        '</div>';
    }

    // occDate＝该行所属的「出现日」（重复事件为展开后的当天；非重复＝ev.date）。
    // ⚠️ 重复事件的 ev.date 是「系列起始日」：若拿它算 past，则「过去开始的年度重复」在未来年份的实例会被误判为过去而淡化。
    // 📊 备注子事件完成进度徽章（标签旁「3/6」）：解析备注 checkbox 行，全部完成时徽章转绿
    function tlSubProgressBadge(ev) {
      const subs = tlParseNoteChecks(ev && ev.notes);
      if (!subs.length) return '';
      const done = subs.filter((s) => s.done).length;
      const all = done === subs.length;
      return '<span class="ev-sub-progress' + (all ? ' all-done' : '') + '" title="备注子事件：' + done + ' / ' + subs.length + ' 已完成">' + done + '/' + subs.length + '</span>';
    }
    function tlSpanDisplayModeBadge(ev) {
      const isToday = ev && ev.spanDisplay === 'today';
      if (!tlIsMultiDay(ev) && !isToday) return '';
      const mode = ev.spanDisplay === 'first' ? 'first' : ev.spanDisplay === 'last' ? 'last' : isToday ? 'today' : 'daily';
      const letter = mode === 'first' ? 'H' : mode === 'last' ? 'E' : mode === 'today' ? '今' : 'A';
      const label = mode === 'first' ? '首天显示' : mode === 'last' ? '末天显示' : mode === 'today' ? '显示在今天' : '每天显示';
      return '<span class="ev-span-display-mode" title="显示方式：' + label + '">' + letter + '</span>';
    }
    function tlEventUndoneChecksOnly(uid) {
      return tlUndoneChecksByEvent[uid] === true;
    }
    function tlToggleEventUndoneChecks(uid, button) {
      const next = !tlEventUndoneChecksOnly(uid);
      if (next) tlUndoneChecksByEvent[uid] = true;
      else delete tlUndoneChecksByEvent[uid];
      try {
        localStorage.setItem(TL_UNDONE_CHECKS_KEY, JSON.stringify(tlUndoneChecksByEvent));
      } catch (error) {
        showToast('无法保存该事件的 checkbox 显示设置：' + ((error && error.message) || error), 'danger');
      }
      const item = button && button.closest('.ev-item');
      if (item) item.classList.toggle('only-undone-checks', next);
      if (button) {
        button.classList.toggle('active', next);
        button.textContent = next ? '☑' : '☐';
        button.setAttribute('aria-pressed', next ? 'true' : 'false');
        button.title = next
          ? '仅显示该事件未完成的 checkbox 子事件（点击显示全部）'
          : '只显示该事件未完成的 checkbox 子事件';
      }
    }
    function tlItemHtml(ev, today, occDate) {
      const multi = tlIsMultiDay(ev);
      const isRep = !!ev.repeatMode;
      // 重复事件：该行代表「出现日当天」（单日）；非重复：用自身 date/endDate
      const effEnd = isRep ? (occDate || ev.date) : ((ev.endDate && ev.endDate !== ev.date) ? ev.endDate : ev.date);
      const past = effEnd < today;   // 等价于原「start<today 且 跨天未结束」——跨天 end<today 亦蕴含 start<today
      let time;
      if (tlIsSpanToday(ev)) {
        time = TL_SPAN_TODAY_TEXT;   // 显示在今天：不显示真实日期区间
      } else if (multi) {
        time = ev.allDay
          ? (tlRangeLabel(ev.date, ev.endDate) + ' \u00b7 \u5171' + tlSpanDays(ev.date, ev.endDate) + '\u5929')
          : tlRangeLabel(ev.date, ev.endDate, ev.startTime, ev.endTime);
      } else {
        time = ev.allDay ? '\u5168\u5929' : ((ev.startTime || '') + (ev.endTime ? '-' + ev.endTime : ''));
      }
      // 🆕 显示方式＝「显示在今天」：时间行已改固定字样，跨天徽标也不该再出现
      const spanBadge = (multi && !tlIsSpanToday(ev)) ? '<span class="ev-span-badge" title="\u8de8\u5929\u884c\u7a0b">\u2922 \u8de8' + tlSpanDays(ev.date, ev.endDate) + '\u5929</span>' : '';
      return '<div class="ev-item' + (past ? ' past' : '') + (ev.done ? ' done' : '') + (multi ? ' multi' : '') + (tlEventUndoneChecksOnly(ev.uid) ? ' only-undone-checks' : '') + '" data-uid="' + tlEscapeHtml(ev.uid) + '" data-occ-date="' + tlEscapeHtml(occDate || ev.date) + '">' +
        // 📎 只读（INCLUDE 进来的外部档）行程：完成状态同样不可改 → 直接 disabled。
        //    以前只靠 tlToggleDone 里的 ro 拦阻，但浏览器已先把勾选框翻过去、又不重绘 →
        //    看起来像「改成功了」，实际丢弃（2026-10-22 用户回馈「为什么这个禁止徽标的事件还能勾选」）。
        '<input type="checkbox" class="ev-check"' +
        (ev.ro ? ' disabled' : ' onchange="tlToggleDone(\'' + ev.uid + '\', this.checked, this)"') +
        (ev.done ? ' checked' : '') +
        ' title="' + (ev.ro ? '\u6765\u81ea\u88ab\u5305\u542b\u7684\u53ea\u8bfb\u6587\u4ef6\uff0c\u4e0d\u53ef\u4fee\u6539\u5b8c\u6210\u72b6\u6001' : '\u52fe\u9009=\u5df2\u5b8c\u6210\uff0c\u53d6\u6d88\u52fe\u9009=\u672a\u5b8c\u6210') + '">' +
        (ev.ro ? '<span class="ev-ro-icon" title="来自被包含的只读文件，不可编辑">\u26d4</span>' : '') +
        '<span class="ev-swatch" style="background:' + tlEscapeHtml(ev.color) + '"></span>' +
        '<div class="ev-body">' +
        // 跨天行程（含跨天重复）标题后紧跟「(第几天/共几天)」——让「回上海 (3/7)」一眼看出是第三天
        '<div class="ev-title">' + tlRepeatIcon(ev) + tlRenderInlineMarkdown(ev.title) + tlSpanDaySuffix(ev, occDate) + spanBadge +
        (ev.tags && ev.tags.length ? '<span class="ev-tags">' + ev.tags.map((t) => '<span class="ev-tag-view" data-tag="' + tlEscapeHtml(tlTagName(t)) + '">' + tlEscapeHtml(tlTagLabel(t)) + '</span>').join('') + '</span>' : '') +
        tlSubProgressBadge(ev) +
        tlSpanDisplayModeBadge(ev) +
        (ev.sticky > 0 ? '<button type="button" class="ev-sticky-flag" title="点击跳转到便利贴视窗" onclick="tlFocusStickyNote(\'' + tlEscapeHtml(ev.uid) + '\')">' + TL_STICKY_IC_SVG + '</button>' : '') +
        // 🆕 非便利贴事件：给一个「看得见」的入口，不必猜在哪右键。📌＝临时开启（不写入 calendar.md）
        (ev.sticky > 0 ? '' : '<button type="button" class="ev-temp-sticky-btn" data-uid="' + tlEscapeHtml(ev.uid) + '" title="临时开启为便利贴（仅本会话，未写入 calendar.md）" onclick="tlToggleTempSticky(\'' + tlEscapeHtml(ev.uid) + '\')">📌</button>') +
        // 📋 列表行「＋☐」：与编辑表单备注旁同一入口（开 CheckBox 小窗）；列表模式按「加入备注」直接存档
        (ev.ro ? '' : '<button type="button" class="ev-addcheck-btn" title="在备注末尾加入 CheckBox（加入后直接存档）" onclick="tlOpenAddCheckDialog(\'' + tlEscapeHtml(ev.uid) + '\')">＋☐</button>') +
        '<button type="button" class="ev-undone-filter-btn' + (tlEventUndoneChecksOnly(ev.uid) ? ' active' : '') + '" data-uid="' + tlEscapeHtml(ev.uid) + '" aria-pressed="' + (tlEventUndoneChecksOnly(ev.uid) ? 'true' : 'false') + '" title="' + (tlEventUndoneChecksOnly(ev.uid) ? '仅显示该事件未完成的 checkbox 子事件（点击显示全部）' : '只显示该事件未完成的 checkbox 子事件') + '">' + (tlEventUndoneChecksOnly(ev.uid) ? '☑' : '☐') + '</button>' +
        tlEventTodoLinks(ev) +
        '</div>' +
        '<div class="ev-meta">' + tlEscapeHtml(time) + (ev.location ? ' \u00b7 \ud83d\udccd' + tlEscapeHtml(ev.location) : '') + '</div>' +
        (ev.notes ? '<div class="ev-notes">' + tlRenderNotes(ev.notes, ev.uid) + '</div>' : '') +
        '</div>' +
        '<div class="ev-actions">' +
        '<button type="button" onclick="tlOpenEventForm(\'' + ev.uid + '\')">\u7f16\u8f91</button>' +
        '<button type="button" onclick="tlDeleteEvent(\'' + ev.uid + '\')">\u5220\u9664</button>' +
        '</div></div>';
    }

    // ===== ## HOLIDAY 辅助（日志/列表视图显示，与 EVENT 视觉区隔：左侧 type 色条＋类型徽章，无勾选框/编辑删除）=====
    // 地区调色板：决定假日「目视差别」的主色（与类型徽章正交）。可扩展：直接往此表加一项即可（如 kr 韩国 #003478 / jp 日本 #E60012）。
    // 缺省 cn：旧数据无 region 字段时回退中国大陆；非空但未知的地区→中性灰＋原始代号（不静默当大陆，避免误判）。
    const TL_HOLIDAY_REGIONS = {
      cn: { label: '大陆', icon: '<span class="ev-region-icon ev-region-cn" aria-label="中国大陆旗帜"></span>', color: '#E4002B' },
      hk: { label: '港',   icon: '<span class="ev-region-icon ev-region-hk" aria-label="香港旗帜"></span>', color: '#7B2FBE' },
      tw: { label: '台',   icon: '<span class="ev-region-icon ev-region-tw" aria-label="台湾旗帜"></span>', color: '#00A3A3' },
      us: { label: '美',   icon: '<span class="ev-region-icon ev-region-us" aria-label="美国旗帜"></span>', color: '#1F4E79' },
    };
    function tlHolidayRegionMeta(region) {
      const r = (region || '').toLowerCase();
      if (!r) return TL_HOLIDAY_REGIONS.cn;
      if (TL_HOLIDAY_REGIONS[r]) return TL_HOLIDAY_REGIONS[r];
      return { label: r.toUpperCase(), icon: '🌐', color: '#6B7280' };
    }
    function tlHolidayMeta(type) {
      switch ((type || '').toLowerCase()) {
        case 'workday': return { label: '补班', icon: '💼', color: '#FF9500' };
        case 'holiday': return { label: '假日', icon: '🎉', color: '#34C759' };
        case 'festival': return { label: '节日', icon: '🏮', color: '#FF3B30' };
        default: return { label: '假日', icon: '🎌', color: '#FF9500' };
      }
    }
    // 取某天出现的假日（含跨天展开）：dateStr 落在 [date, endDate] 区间内即命中
    // ## HOLIDAY 地区过滤：图例 checkbox 勾选要显示的地区（默认只勾大陆 cn）
    function tlRegionVisible(h) {
      return tlCalRegionFilter.indexOf((h.region || 'cn').toLowerCase()) >= 0;
    }
    // 只保留「勾选地区」的假日（供按日期分组 / 空态判断使用，避免绕过地区过滤）
    function tlVisibleHolidays() {
      return (tlCalHolidays || []).filter(tlRegionVisible);
    }
    // 按当前模式「直接」重渲染（勿走 tlRenderEventsContent —— 它开头有宿主守卫 if (!calEventsView) return，
    //    勾选过滤条时会被拦下导致画面不刷新），再同步顶栏过滤条勾选态。分类/地区过滤共用。
    function tlRerenderCalendarView() {
      const content = document.getElementById('taskText').value;
      if (tlCalMode === 'month') tlRenderMonth(content);
      else if (tlCalMode === 'week') tlRenderTimeGrid(tlWeekDays(tlCalCursor));
      else if (tlCalMode === 'day') tlRenderTimeGrid([tlCalCursor]);
      else if (tlCalMode === 'year') tlRenderYear(content);
      else tlRenderList(content);
      tlRenderHolidayLegend();
    }

    // 🔎 重繪收尾：行程視圖下的搜尋是「畫面上的內容」，任何一次 innerHTML 重建都會把 <mark> 抹掉。
    //    由每個「渲染葉子」函数（tlRenderList / tlRenderDiaryOnlyList / tlRenderDayList /
    //    tlRenderDayGridList）在收尾处调用，按搜索框里的关键词原样重建高亮 —— 否则高亮凭空消失、
    //    右上角计数却还在显示旧数字（说谎）。
    //    ⚠️ 只在「行程视图 + 关键词非空」时起作用，其余情况是空操作；定义在 index.html 的内联脚本里。
    function tlAfterCalRender() {
      // ★ {include picture}：放最前且独立 try，避免被后续 tlCalSearchReapply 的异常吞掉。
      //   行程视图（list/day/month/year）每次重绘都会重建 <img data-gp-pic>，
      //   与画廊/导出/编辑器预览同口径补回真实 src（便利贴走 noteSetBodyHtml 内的同步解析）。
      //   hydrateIncludePictures 定义在 index.html 内联脚本，与本文件同处 window 全局作用域。
      if (typeof hydrateIncludePictures === 'function') {
        try { hydrateIncludePictures(document); } catch (e) {}
      }
      if (typeof tlCalSearchReapply === 'function') {
        try { tlCalSearchReapply(); } catch (e) {}
      }
      // 🆕 重绘后恢复「临时便利贴」的卡片描边与 📌 按钮状态（否则一切换视图标记就丢了）
      if (typeof tlRefreshTempStickyMarks === 'function') tlRefreshTempStickyMarks();
    }

    // 顶栏分类过滤：EVENT（普通行程）/ REPEAT（重复行程）
    function tlSetCategoryChecked(kind, on) {
      if (kind === 'event') tlCalShowEvents = !!on;
      else return;
      tlRerenderCalendarView();
    }
    // REPEAT 三態循環：none → next → some → none（點擊圖例 checkbox 切換）
    function tlCycleRepeat() {
      const order = ['none', 'next', 'some'];
      let i = order.indexOf(tlCalShowRepeat);
      if (i < 0) i = 0;
      tlCalShowRepeat = order[(i + 1) % order.length];
      tlRerenderCalendarView();
    }
    function tlSetRegionChecked(code, on) {
      const r = (code || '').toLowerCase();
      if (!r) return;
      const i = tlCalRegionFilter.indexOf(r);
      if (on && i < 0) tlCalRegionFilter.push(r);
      else if (!on && i >= 0) tlCalRegionFilter.splice(i, 1);
      tlRerenderCalendarView();
    }
    function tlHolidaysOnDay(dateStr) {
      if (!tlCalHolidays || !tlCalHolidays.length) return [];
      return tlCalHolidays.filter((h) => {
        const end = (h.endDate && h.endDate !== h.date) ? h.endDate : h.date;
        return tlRegionVisible(h) && dateStr >= h.date && dateStr <= end;
      });
    }
    // 🗓 依日期分組的「唯一入口」：跨天行程/假日一律「逐日展開」——在涵蓋的每一天都出現，
    //    與「日」範圍同口徑。（修復：by月/列表先前只認起始日 → 同一天 by日 4 條、by月 3 條）
    //    dateOk(ds) 可選：只收符合條件的日期（如「整月」只收游標月）。
    function tlEventsByDate(events, dateOk) {
      const byDate = new Map();
      const add = (ds, key, item) => {
        if (!ds || (dateOk && !dateOk(ds))) return;
        if (!byDate.has(ds)) byDate.set(ds, { events: [], holidays: [] });
        byDate.get(ds)[key].push(item);
      };
      (events || []).forEach((ev) => { tlEventOccurrences(ev).forEach((o) => add(o.date, 'events', ev)); });
      tlVisibleHolidays().forEach((h) => {
        const s = new Date(h.date + 'T00:00:00');
        const en = new Date(((h.endDate && h.endDate !== h.date) ? h.endDate : h.date) + 'T00:00:00');
        if (isNaN(s) || isNaN(en) || en < s) { add(h.date, 'holidays', h); return; }
        for (const cur = new Date(s); cur <= en; cur.setDate(cur.getDate() + 1)) add(tlFmtDate(cur), 'holidays', h);
      });
      return byDate;
    }
    // 某日明细的「唯一取数入口」（日/週/月三处明细都用它）→ 与列表/整月同口径，不会再分叉
    function tlDayItems(ds) {
      return tlEventsByDate(tlCalEvents.filter(tlEventShown), (d) => d === ds).get(ds) || { events: [], holidays: [] };
    }
    // occDate＝该列所属的「出现日」：跨天假日（endDate ≠ date）用它算「(第几天/共几天)」，与行程同款。
    // ⚠️ 必须由调用方传入（分组入口只给 h + 日期，h 自身不知道自己被渲染在哪一天）。
    function tlHolidayHtml(h, today, occDate) {
      const meta = tlHolidayMeta(h.holidayType);
      const region = tlHolidayRegionMeta(h.region);
      const accent = region.color; // 假日主色＝地区色（地区为目视差别唯一来源；color 字段不参与假日着色）
      const multi = h.endDate && h.endDate !== h.date;
      const time = multi
        ? (tlMdShort(h.date) + ' – ' + tlMdShort(h.endDate) + ' · 共' + tlSpanDays(h.date, h.endDate) + '天')
        : '全天';
      const tags = (h.tags && h.tags.length) ? '<span class="ev-tags">' + h.tags.map((t) => '<span class="ev-tag-view" data-tag="' + tlEscapeHtml(tlTagName(t)) + '">' + tlEscapeHtml(tlTagLabel(t)) + '</span>').join('') + '</span>' : '';
      return '<div class="ev-holiday" data-ev-holiday="' + tlEscapeHtml(h.uid) + '" style="--holiday-color:' + tlEscapeHtml(accent) + '">' +
        (h.ro ? '<span class="ev-ro-icon" title="来自被包含的只读文件，不可编辑">\u26d4</span>' : '') +
        '<span class="ev-holiday-region" style="--region-color:' + tlEscapeHtml(region.color) + '" title="' + tlEscapeHtml(region.label + '地区假日') + '">' + region.icon + tlEscapeHtml(region.label) + '</span>' +
        '<span class="ev-holiday-badge">' + meta.icon + ' ' + tlEscapeHtml(meta.label) + '</span>' +
        '<div class="ev-body">' +
        '<div class="ev-title">' + tlRenderInlineMarkdown(h.title) + tlSpanDaySuffix(h, occDate) + tags + '</div>' +
        '<div class="ev-meta">' + tlEscapeHtml(time) + (h.location ? ' · 📍' + tlEscapeHtml(h.location) : '') + '</div>' +
        (h.notes ? '<div class="ev-notes">' + tlRenderNotes(h.notes, null) + '</div>' : '') +
        '</div></div>';
    }

    // ===== 列表模式：「跨天行程」显示方式（跨天一笔 / 跨天多笔）=====
    // 纯 UI 偏好（内存 + localStorage，键 tlCalMultiDay；绝不写回 calendar.md）。
    // 只在列表模式生效：跨天行程要不要「跨几天就显示几笔」——默认多笔（与「日」范围同口径）。
    const TL_MULTIDAY_KEY = 'tlCalMultiDay';
    function tlLoadMultiDayMode() {
      if (tlMultiDayLoaded) return tlCalMultiDayMode;
      tlMultiDayLoaded = true;
      let v = '';
      try { v = localStorage.getItem(TL_MULTIDAY_KEY) || ''; } catch (e) {}
      tlCalMultiDayMode = (v === 'one') ? 'one' : 'multi';
      return tlCalMultiDayMode;
    }
    // 同步「跨天一笔 / 跨天多笔」按钮的文案与高亮（按钮只在列表模式显示）
    function tlUpdateMultiDayBtn() {
      const b = document.getElementById('tlEvMultiDayBtn');
      if (!b) return;
      tlLoadMultiDayMode();
      const one = tlCalMultiDayMode === 'one';
      b.textContent = one ? '跨天一笔' : '跨天多笔';
      b.classList.toggle('active', one);
      b.title = one
        ? '当前「跨天一笔」：每天显示的事件集中在首天，首天/末天设置按事件设定显示 · 点击改为「跨天多笔」'
        : '当前「跨天多笔」：跨天行程跨几天就显示几笔 · 点击改为「跨天一笔」';
    }
    function tlSetMultiDayMode(mode) {
      tlCalMultiDayMode = (mode === 'one') ? 'one' : 'multi';
      tlMultiDayLoaded = true;
      try { localStorage.setItem(TL_MULTIDAY_KEY, tlCalMultiDayMode); } catch (e) {}
      tlUpdateMultiDayBtn();
      tlRerenderCalendarView();
    }
    function tlToggleMultiDayMode() { tlSetMultiDayMode(tlCalMultiDayMode === 'one' ? 'multi' : 'one'); }
    // 「跨天一笔」：默认每天显示的跨天行程只保留首天；事件设为末天的则在末天显示。
    // 被清空的日期（原本只挂着这一个跨天行程）整条删掉，避免留下「· 0 条」的空标题。
    // ⚠️ 就地改的是 tlRenderList 自己那份 byDate 副本——tlEventsByDate 的「逐日展开」口径不动，
    //    所以月格 chip / 时间网格 / 日明细一律不受影响（用户约定：只调列表模式）。
    function tlCollapseMultiDayRows(byDate) {
      const seen = new Set();
      for (const ds of Array.from(byDate.keys()).sort()) {
        const grp = byDate.get(ds);
        grp.events = grp.events.filter((ev) => {
          if (!tlIsMultiDay(ev)) return true;   // 单日行程（含重复事件的每个出现日）逐日照显
          if (seen.has(ev.uid)) return false;   // 跨天行程：后续天不再重复出现
          seen.add(ev.uid);
          return true;
        });
        if (!grp.events.length && !grp.holidays.length) byDate.delete(ds);
      }
    }

    // ===== 列表模式：「只显示日记」过滤（勾选后行程/假日全部隐藏，只列有日记的日期）=====
    // 纯 UI 偏好（内存 + localStorage，键 tlCalDiaryOnly；绝不写回 calendar.md）。只在列表模式生效。
    const TL_DIARYONLY_KEY = 'tlCalDiaryOnly';
    function tlLoadDiaryOnly() {
      if (!TL_DIARY_FEATURE_ENABLED) return false;
      if (tlDiaryOnlyLoaded) return tlCalDiaryOnly;
      tlDiaryOnlyLoaded = true;
      let v = '';
      try { v = localStorage.getItem(TL_DIARYONLY_KEY) || ''; } catch (e) {}
      tlCalDiaryOnly = (v === '1');
      return tlCalDiaryOnly;
    }
    function tlSetDiaryOnly(on) {
      if (!TL_DIARY_FEATURE_ENABLED) return;
      tlCalDiaryOnly = !!on;
      tlDiaryOnlyLoaded = true;
      try { localStorage.setItem(TL_DIARYONLY_KEY, tlCalDiaryOnly ? '1' : '0'); } catch (e) {}
      tlRenderHolidayLegend();   // 同步顶栏勾选态（该勾选框只在列表模式渲染）
      tlRerenderCalendarView();
    }
    // ☐ 「只显示未完成」：纯 UI 偏好（内存 + localStorage，键 tlCalUndoneOnly；绝不写回 calendar.md）。全模式生效（收口于 tlEventShown）。
    const TL_UNDONEONLY_KEY = 'tlCalUndoneOnly';
    function tlLoadUndoneOnly() {
      if (tlUndoneOnlyLoaded) return tlCalUndoneOnly;
      tlUndoneOnlyLoaded = true;
      let v = '';
      try { v = localStorage.getItem(TL_UNDONEONLY_KEY) || ''; } catch (e) {}
      // 第十一批依用户截图设定：缺省（从未设过该键）＝默认「开」；仅当用户明确设过 '0' 才关闭
      tlCalUndoneOnly = (v === '' ? true : v === '1');
      return tlCalUndoneOnly;
    }
    function tlSetUndoneOnly(on) {
      tlCalUndoneOnly = !!on;
      tlUndoneOnlyLoaded = true;
      try { localStorage.setItem(TL_UNDONEONLY_KEY, tlCalUndoneOnly ? '1' : '0'); } catch (e) {}
      tlRenderHolidayLegend();   // 同步顶栏勾选态（该勾选框只在列表模式渲染）
      // 切换前：捕获当前画面顶部日期组＋偏移，用于切换后尽量不滚动（Feature #8）
      const list = tlActiveDetailList();
      let anchorDate = null, anchorOffset = 0;
      if (list) {
        const info = tlViewportTopDateInfo(list);
        if (info) { anchorDate = info.date; anchorOffset = info.offset; }
      }
      tlRerenderCalendarView();
      // 切换后：把锚点日期组对齐回原偏移（锚点被过滤掉 → 回落到最近的未过滤组）；覆盖重绘自带的 prevScrollTop 还原
      if (list && anchorDate) tlReanchorList(list, anchorDate, anchorOffset);
    }
    // 日记正文：压掉行尾空白并 trim 后以基础 Markdown 渲染（不截断）。
    // ⚠️ 绝不在这里截断：正文被截掉的部分根本没进 DOM，列表滚动条再怎么滚也滚不出来。
    function tlDiaryBody(content) {
      const raw = String(content || '').replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
      return raw ? renderMarkdown(raw) : '';
    }
    // 日记条目：标题 + 心情/天气 + 标签 + 完整正文；「编辑」开既有日记表单。
    // ⚠️ 日记没有 color 字段 → 色点统一用日记绿 #16a34a（与日期标题上「已有日记」的 📕 勾同色）。
    function tlDiaryRowHtml(d) {
      const meta = [];
      if (d.mood) meta.push('心情 ' + d.mood);
      if (d.weather) meta.push(d.weather);
      const tags = (d.tags && d.tags.length)
        ? '<span class="ev-tags">' + d.tags.map((t) => '<span class="ev-tag-view" data-tag="' + tlEscapeHtml(tlTagName(t)) + '">' + tlEscapeHtml(tlTagLabel(t)) + '</span>').join('') + '</span>'
        : '';
      const body = tlDiaryBody(d.content);
      return '<div class="ev-item ev-diary-item" data-ev-diary-row="' + tlEscapeHtml(d.date) + '">' +
        '<span class="ev-swatch" style="background:#16a34a"></span>' +
        '<div class="ev-body">' +
        '<div class="ev-title">\ud83d\udcd5 ' + tlRenderInlineMarkdown(d.title || '（无标题）') + tags + '</div>' +
        (meta.length ? '<div class="ev-meta">' + tlEscapeHtml(meta.join(' · ')) + '</div>' : '') +
        (body ? '<div class="ev-notes">' + body + '</div>' : '') +
        '</div>' +
        '<div class="ev-actions">' +
        '<button type="button" onclick="tlOpenDiaryForm(\'' + d.date + '\')">\u7f16\u8f91</button>' +
        '<button type="button" onclick="tlDeleteDiaryByDate(\'' + d.date + '\')">\u5220\u9664</button>' +
        '</div></div>';
    }
    // 「只显示日记」的列表本体：日期组只来自 ## DIARY（行程/假日不参与），一天一条
    function tlRenderDiaryOnlyList(list) {
      const today = tlFmtDate(new Date());
      const prevScrollTop = list.scrollTop; // 渲染前先记下列表当前滚动位置（确定性还原依据）
      // 同一天只应有一条日记，但解析层不做唯一性保证 → 这里按日期去重（保留首条）
      const seen = {};
      const rows = (tlCalDiaries || []).filter((d) => d.date && !seen[d.date] && (seen[d.date] = true));
      if (!rows.length) {
        list.innerHTML = '<div class="ev-empty">尚未有日记<br><span style="font-size:12px">取消勾选「只显示日记」可回到行程清单；或在日期标题右侧点 \ud83d\udcd5 写一篇</span></div>';
        tlAfterCalRender();
        return;
      }
      const byDate = {};
      rows.forEach((d) => { byDate[d.date] = d; });
      const dates = rows.map((d) => d.date).sort();
      // 锚点日（「今天」或 < > 导航到的日期）：只用于判断「是否该框金边」与滚动，绝不因回退而漂移
      const anchor = tlListSel || today;
      const anchorInList = dates.indexOf(anchor) >= 0;
      // ⚠️ 「框选」只在锚点日本身真有分组时才生效：今天（或所选日）无内容 → 不框任何其它日
      const highlight = anchorInList ? anchor : null;
      const scrollTo = anchorInList ? anchor : (dates.find((d) => d > today) || dates[dates.length - 1] || today);
      if (anchorInList) tlListSel = anchor;
      let html = '';
      for (const ds of dates) {
        // 标题条不显示「· N 条」（一天一条，计数无信息量），并抑制「＋ 新增」（新增的是行程，此处不显示）
        let g = tlDateHeader(ds, today, '', undefined, { noAdd: true });
        g += tlDiaryRowHtml(byDate[ds]);
        html += (ds === highlight) ? '<div class="ev-date-group sel-date">' + g + '</div>' : g;
      }
      list.innerHTML = html;
      // 列表滚动策略（2026-09-30，确定性）：除「今天 / < >」显式导航外，渲染后精确还原到渲染前的 scrollTop，绝不跳今天
      if (tlListScrollAnchorPending) {
        tlListScrollAnchorPending = false;
        tlScrollListToDate(list, list, scrollTo); // 仅显式导航：滚到锚点日（今天或所选日）
      } else {
        list.scrollTop = prevScrollTop; // 非显式导航：原地恢复，不自动滚动
      }
      tlAfterCalRender();
    }

    function tlRenderList(content) {
      const list = document.getElementById('tlEvList');
      if (!list) return;
      const prevScrollTop = list.scrollTop; // 渲染前先记下列表当前滚动位置（确定性还原依据，不依赖内存/缓存）
      tlCalEvents = tlAllEvents(content);
      tlCalHolidays = tlAllHolidays(content);
      tlCalDiaries = tlAllDiaries(content);
      // 📓 「只显示日记」：勾选后走专用分支（行程/假日不参与），连「尚未有行程」的空态也不适用
      tlLoadDiaryOnly();
      if (tlCalDiaryOnly) { tlRenderDiaryOnlyList(list); return; }
      if (!tlCalEvents.length && !tlVisibleHolidays().length) {
        list.innerHTML = '<div class="ev-empty">尚未有行程<br><span style="font-size:12px">点右上「＋ 新增行程」，或切回文本编辑直接改 calendar.md</span></div>';
        tlAfterCalRender();
        return;
      }
      const today = tlFmtDate(new Date());
      // 重複展開視窗（列表無固定範圍）：今天前 1 年 ~ 後 3 年，避免 never 無限展開
      tlSetRepeatWindow(tlAddDaysStr(today, -365), tlAddDaysStr(today, 1095));
      // 按日期分组（跨天行程/假日逐日展开，与「日」范围同口径）：每天先显示该日假日，再显示行程
      tlLoadMultiDayMode();
      // ☐ 「只显示未完成」已收口于 tlEventShown（全模式生效）：过滤链已排除 done ✓ 的行程
      tlLoadUndoneOnly();
      let evs = tlCalEvents.filter(tlEventShown);
      if (tlCalUndoneOnly && !evs.length && !tlVisibleHolidays().length) {
        list.innerHTML = '<div class="ev-empty">没有未完成的行程<br><span style="font-size:12px">取消勾选「只显示未完成」可查看全部</span></div>';
        tlAfterCalRender();
        return;
      }
      const byDate = tlEventsByDate(evs);
      if (tlCalMultiDayMode === 'one') tlCollapseMultiDayRows(byDate);   // 跨天一笔：跨天行程只在起始日显示一笔
      const dates = Array.from(byDate.keys()).sort();
      // 锚点日（「今天」或 < > 导航到的日期）：只用于判断「是否该框金边」与滚动，绝不因回退而漂移
      const anchor = tlListSel || today;
      const anchorInList = dates.indexOf(anchor) >= 0;
      // ⚠️ 「框选」（金色描边）只在锚点日本身真有分组时才生效：今天（或所选日）无行程 → 不框任何其它日
      const highlight = anchorInList ? anchor : null;
      // 滚动锚点：锚点日不在列表时回退「最近未来日」（仅滚动定位，不写回 tlListSel、不影响框选）
      const scrollTo = anchorInList ? anchor : (dates.find((d) => d > today) || dates[dates.length - 1] || today);
      if (anchorInList) tlListSel = anchor;
      let html = '';
      for (const ds of dates) {
        const grp = byDate.get(ds);
        let g = tlDateHeader(ds, today, '', grp.events.length + grp.holidays.length);
        for (const h of grp.holidays) g += tlHolidayHtml(h, today, ds);
        for (const ev of tlSorted(grp.events)) g += tlItemHtml(ev, today, ds);
        html += (ds === highlight) ? '<div class="ev-date-group sel-date">' + g + '</div>' : g;
      }
      list.innerHTML = html;
      // 列表滚动策略（2026-09-30，确定性）：除「今天 / < >」显式导航外，渲染后精确还原到渲染前的 scrollTop，绝不跳今天
      if (tlListScrollAnchorPending) {
        tlListScrollAnchorPending = false;
        tlScrollListToDate(list, list, scrollTo); // 仅显式导航：滚到锚点日（今天 / 所选日；不在列表则最近未来日）
      } else {
        list.scrollTop = prevScrollTop; // 非显式导航（编辑/过滤/勾选/存档重载…）：原地恢复，不自动滚动
      }
      tlAfterCalRender();
    }

    // 自动滚动到离今天最近的日期悬浮条（优先今天，其次最近未来日期，最后最后一个）
    // ⚠️ 用 tlScrollElToTop 而不是 scrollIntoView：`.ev-date` 吸顶后 rect 是「位移后」的位置，
    //    scrollIntoView 会误判「已在视口内」而不滚（与 2026-09-19 那个单向滚动 bug 同源）。
    function tlScrollToNearestDate(list) {
      if (!list) return;
      const headers = list.querySelectorAll('.ev-date[data-ev-date]');
      if (!headers.length) return;
      const today = tlFmtDate(new Date());
      let pick = null;
      // 1. 精确匹配今天
      for (let i = 0; i < headers.length; i++) if (headers[i].dataset.evDate === today) { pick = headers[i]; break; }
      // 2. 找最近未来日期
      if (!pick) for (let i = 0; i < headers.length; i++) if (headers[i].dataset.evDate > today) { pick = headers[i]; break; }
      // 3. 全是过去日期 → 滚到最后一个
      if (!pick) pick = headers[headers.length - 1];
      tlScrollElToTop(pick, list);
    }

    // 列表模式：< > 逐日移动「选中日」（金色描边随其移动）并滚动到该日
    function tlListNavDay(dir) {
      const list = document.getElementById('tlEvList');
      if (!list) return;
      const dates = Array.from(list.querySelectorAll('.ev-date[data-ev-date]')).map((h) => h.dataset.evDate);
      if (!dates.length) return;
      const today = tlFmtDate(new Date());
      const anchor = tlListSel || today;
      let idx = dates.indexOf(anchor);
      if (idx < 0) {
        // 锚点日不在列表（如今天无行程）：改以「最近未来日」为基准——dir>0 落在该未来日，dir<0 落在其前一日
        const fi = dates.findIndex((d) => d > today);
        if (fi < 0) idx = dates.length - 1;           // 全是过去日 → 以末日为基准
        else idx = (dir > 0) ? fi - 1 : fi;
      }
      const target = idx + dir;
      if (target < 0 || target >= dates.length) return;
      tlListSel = dates[target];
      // ⚠️ 用户要求：< > 只移动「选中日」高亮，不再滚动表身（与「今天」按钮区分）
      tlRenderEventsContent();
    }

    // 在明细里挑「要滚动到的日期标题」：精确命中 → 其后最近 → 其前最近 → 首个（＝附近位置回退）
    function tlPickScrollTarget(headers, ds) {
      if (!headers || !headers.length) return null;
      for (const h of headers) if (h.dataset.evDate === ds) return h;
      for (const h of headers) if (h.dataset.evDate > ds) return h;
      for (let i = headers.length - 1; i >= 0; i--) if (headers[i].dataset.evDate < ds) return headers[i];
      return headers[0];
    }
    // 把元素滚到 scroller 顶部（sticky 安全版，月/週明细 + 列表模式共用）
    // ⚠️ 坑：`.ev-date` 是 position:sticky，**被「吸顶」时它的 offsetTop / getBoundingClientRect()
    //    返回的是「位移后」的渲染位置（≈ 当前 scrollTop），不是布局位置**（Chrome 实测：吸顶后
    //    offsetTop === scroller.offsetTop + scrollTop）。于是「点更早的日期」时，目标标题正被吸在
    //    滚动口顶部 → 算出的目标 scrollTop 恰好等于当前 scrollTop → 永远滚不上去；点更晚的日期时
    //    标题在下方、没被吸顶，所以只有单向能滚（2026-09-19 用户报告的 bug）。
    //    修法：读真实布局位置前先把该元素的 sticky 临时摘掉（同步 reflow，同一帧内还原，不会闪）。
    //    只改 scroller.scrollTop，不触碰祖先滚动容器。
    function tlScrollElToTop(el, scroller, _n) {
      if (!el || !scroller) return;
      // 📎 滚动容器尚未布局（高度为 0）时，offsetTop/scrollTop 计算会失效；未布局则延后一帧重试（上限 60）
      if (!scroller.offsetHeight) { if ((_n || 0) < 60) requestAnimationFrame(() => tlScrollElToTop(el, scroller, (_n || 0) + 1)); return; }
      scroller.scrollTop = tlElAbsTop(el, scroller);
    }
    function tlScrollListToDate(list, scroller, ds) {
      if (!list || !scroller || !ds) return;
      tlScrollElToTop(tlPickScrollTarget(list.querySelectorAll('.ev-date[data-ev-date]'), ds), scroller);
    }
    // 元素在 scroller 内的「绝对布局 scrollTop」（sticky 安全：先临时摘 .ev-date 再读，见 tlScrollElToTop）
    function tlElAbsTop(el, scroller) {
      const prevPos = el.style.position;
      el.style.position = 'static';
      const next = (el.offsetParent && el.offsetParent === scroller.offsetParent)
        ? el.offsetTop - scroller.offsetTop - (scroller.clientTop || 0)
        : scroller.scrollTop + (el.getBoundingClientRect().top - scroller.getBoundingClientRect().top);
      el.style.position = prevPos;
      return next;
    }
    // ★ 定位落点的统一滚动：把目标行滚到顶部，再让「内容往下退」一段 HEADROOM（≈5cm），
    //   避免目标行贴着滚动容器顶部被 sticky 日期条／工具栏盖住而看不到。
    //   做法：目标行的绝对 scrollTop 减 HEADROOM；若已在顶端（结果 <0）则退无可退，保持 0——
    //   正好对应「如果还有滚动的可能下」这一口径。用 tlElAbsTop 的 sticky 安全算法算绝对位置，
    //   ⛔ 不再用 scrollIntoView({block:'start'})：它把行贴到顶部，正是本次要消除的问题。
    const TL_LOCATE_HEADROOM_PX = 189;   // ≈5cm（96dpi 下 1cm≈37.8px）
    function tlScrollLocateTarget(el, scroller) {
      if (!el) return false;
      const sc = scroller || tlActiveDetailList();
      if (!sc || !sc.offsetHeight) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); return true; }
      const abs = tlElAbsTop(el, sc);
      const top = Math.max(0, abs - TL_LOCATE_HEADROOM_PX);
      sc.scrollTo ? sc.scrollTo({ top: top, behavior: 'smooth' }) : (sc.scrollTop = top);
      return true;
    }
    // 当前模式下真正可见/可滚动的「明细列表」元素（undone 勾选切换只重锚这一条）
    function tlActiveDetailList() {
      if (tlCalMode === 'list') return document.getElementById('tlEvList');
      if (tlCalMode === 'year') return document.getElementById('tlEvYearDayList');
      return document.getElementById('tlEvDayList'); // month / week / day
    }
    // 切换前：捕获「视口顶部日期组」及其在滚动容器内的相对偏移（用于切换后尽量不滚动）
    function tlViewportTopDateInfo(list) {
      if (!list) return null;
      const active = tlPickActiveDate(list); // 复用顶部 sticky 日期条判定（已是 sticky 安全版）
      if (!active) return null;
      const offset = active.getBoundingClientRect().top - list.getBoundingClientRect().top;
      return { date: active.dataset.evDate, offset: offset };
    }
    // 给定一组日期标题，挑与 ds 日期距离最小者（tie → 较晚日期）；ds 已被过滤掉时用来回落到「最近的未过滤组」
    function tlNearestDateHeader(headers, ds) {
      if (!headers || !headers.length) return null;
      const base = parseInt(ds.replace(/-/g, ''), 10);
      let best = null, bestD = Infinity;
      for (const h of headers) {
        const d = Math.abs(parseInt(h.dataset.evDate.replace(/-/g, ''), 10) - base);
        if (d < bestD || (d === bestD && best && h.dataset.evDate > best.dataset.evDate)) { bestD = d; best = h; }
      }
      return best;
    }
    // 切换后把列表重锚：锚点存活→保持原偏移（＝不滚动）；锚点被过滤掉→滚到最近未过滤组（置顶）
    function tlReanchorList(list, anchorDate, anchorOffset) {
      const headers = list.querySelectorAll('.ev-date[data-ev-date]');
      if (!headers.length) { tlUndoneScrollResult = null; return; }
      let target = null, survived = false;
      for (const h of headers) if (h.dataset.evDate === anchorDate) { target = h; survived = true; break; }
      if (!target) target = tlNearestDateHeader(headers, anchorDate);
      if (!target) { tlUndoneScrollResult = null; return; }
      const absTop = tlElAbsTop(target, list);
      list.scrollTop = survived ? (absTop - anchorOffset) : absTop;
      tlUndoneScrollResult = target.dataset.evDate;
    }
    // 「日/月」切换只显示在当前画面顶部（第一个可见）的日期标题条上：
    // active = 已滚过顶部、当前贴着顶部的那条日期标题（sticky 顶条）。
    function tlPickActiveDate(list) {
      const heads = list.querySelectorAll('.ev-date[data-ev-date]');
      if (!heads.length) return null;
      const topLine = list.getBoundingClientRect().top + 16; // 16px：容纳首条 margin-top 与容器内边距
      let active = null;
      for (let i = 0; i < heads.length; i++) {
        if (heads[i].getBoundingClientRect().top <= topLine) active = heads[i];
      }
      return active;
    }
    function tlUpdateActiveDate(list) {
      if (!list) return;
      const active = tlPickActiveDate(list);
      list.querySelectorAll('.ev-date[data-ev-date].active').forEach((h) => h.classList.remove('active'));
      if (active) active.classList.add('active');
    }
    function tlBindActiveDateScroll(list) {
      if (!list || list.dataset.activeBound === '1') return;
      list.dataset.activeBound = '1';
      let raf = 0;
      list.addEventListener('scroll', () => {
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; tlUpdateActiveDate(list); });
      }, { passive: true });
    }

    // ===== 上下区域可拖動分割（月/週共用）=====
    // 拖動横条调整「下方行程明细」高度：写成 CSS 变量 --ev-detail-h（百分比）
    // → 窗口尺寸变化时比例自然保持，无需重算。纯 UI 偏好：内存 + localStorage，绝不写回数据文件。
    const TL_SPLIT_MIN_PX = 56;        // 明细最小（宽/高）度（至少看得见一条日期条）
    const TL_SPLIT_TOP_MIN_PX = 120;   // 上区最小高度（仍看得见月格 / 时间网格）
    const TL_SPLIT_LEFT_MIN_PX = 220;  // 左右布局下左区（日历）最小宽度
    const TL_SPLIT_DEFAULT = 30;       // 默认占比（%）
    let tlSplitPct = null;
    function tlLoadSplitPct() {
      if (tlSplitPct != null) return tlSplitPct;
      let v = NaN;
      try { v = parseFloat(localStorage.getItem('tlCalDetailH')); } catch (e) {}
      tlSplitPct = (isFinite(v) && v >= 10 && v <= 80) ? v : TL_SPLIT_DEFAULT;
      return tlSplitPct;
    }
    function tlSaveSplitPct(v) {
      tlSplitPct = Math.min(80, Math.max(10, Math.round(v * 10) / 10));
      try { localStorage.setItem('tlCalDetailH', String(tlSplitPct)); } catch (e) {}
    }
    // 指针 → 明细 尺寸百分比（实时量 rect，不依赖缓存尺寸）；只写 CSS 变量，不落盘
    // horizontal 模式（左右布局）：用宽度 + clientX 写 --ev-detail-w；否则用高度 + clientY 写 --ev-detail-h
    function tlApplySplitFromPointer(wrap, clientX, clientY) {
      const horizontal = wrap.classList.contains('horizontal');
      const r = wrap.getBoundingClientRect();
      if (horizontal) {
        if (!r.width) return null;
        const maxPx = Math.max(TL_SPLIT_MIN_PX, r.width - TL_SPLIT_LEFT_MIN_PX);
        const px = Math.min(Math.max(TL_SPLIT_MIN_PX, r.right - clientX), maxPx);
        const pct = px / r.width * 100;
        wrap.style.setProperty('--ev-detail-w', pct + '%');
        return pct;
      }
      if (!r.height) return null;
      const maxPx = Math.max(TL_SPLIT_MIN_PX, r.height - TL_SPLIT_TOP_MIN_PX);
      const px = Math.min(Math.max(TL_SPLIT_MIN_PX, r.bottom - clientY), maxPx);
      const pct = px / r.height * 100;
      wrap.style.setProperty('--ev-detail-h', pct + '%');
      return pct;
    }
    // 绑一次即可（重渲染换了新元素才会再绑）；每次调用都重新套用已存占比
    function tlBindSplit(wrap, split) {
      if (!wrap || !split) return;
      const pct0 = tlLoadSplitPct();
      wrap.style.setProperty('--ev-detail-h', pct0 + '%');
      wrap.style.setProperty('--ev-detail-w', pct0 + '%');
      if (split.dataset.splitBound === '1') return;
      split.dataset.splitBound = '1';
      let dragging = false;
      split.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        dragging = true;
        split.classList.add('dragging');
        try { split.setPointerCapture(e.pointerId); } catch (err) {}
        e.preventDefault();   // 防止拖动时选中文本
      });
      // 有了 pointer capture，move/up 都会派发到 split 自身
      split.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        if ((e.buttons & 1) !== 1) { dragging = false; split.classList.remove('dragging'); return; }
        tlApplySplitFromPointer(wrap, e.clientX, e.clientY);
      });
      const end = (e) => {
        if (!dragging) return;
        dragging = false;
        split.classList.remove('dragging');
        try { split.releasePointerCapture(e.pointerId); } catch (err) {}
        const pct = tlApplySplitFromPointer(wrap, e.clientX, e.clientY);
        if (pct != null) tlSaveSplitPct(pct);   // 松手才落盘
      };
      split.addEventListener('pointerup', end);
      split.addEventListener('pointercancel', end);
      split.addEventListener('dblclick', () => {
        tlSaveSplitPct(TL_SPLIT_DEFAULT);
        wrap.style.setProperty('--ev-detail-h', TL_SPLIT_DEFAULT + '%');
        wrap.style.setProperty('--ev-detail-w', TL_SPLIT_DEFAULT + '%');
      });
    }

    // ===== 上下 / 左右 布局切换（纯 UI 偏好，localStorage，绝不落盘数据文件）=====
    const TL_LAYOUT_KEY = 'tlCalSplitLayout';
    // 套用已存偏好：给三个 .ev-split 容器（周/月/年）统一加/去 .horizontal，并同步切换按钮文案
    function tlApplyCalLayout() {
      let horizontal = false;
      try { horizontal = localStorage.getItem(TL_LAYOUT_KEY) === '1'; } catch (e) {}
      ['tlEvWeekWrap', 'tlEvMonthWrap', 'tlEvYearWrap'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('horizontal', horizontal);
      });
      const btn = document.getElementById('tlCalLayoutBtn');
      // 圆形图标钮：▤＝上下、▥＝左右；.active 高亮表示当前为左右布局（颜色即状态）
      if (btn) {
        btn.textContent = horizontal ? '▥' : '▤';
        btn.title = horizontal ? '当前：左右布局（点击切换为上下）' : '当前：上下布局（点击切换为左右）';
        btn.classList.toggle('active', horizontal);
      }
    }
    // 切换：读当前（以月视图容器为准，三容器状态一致），翻转后存盘并重套
    function tlToggleCalLayout() {
      const cur = (() => { const el = document.getElementById('tlEvMonthWrap'); return el && el.classList.contains('horizontal'); })();
      try { localStorage.setItem(TL_LAYOUT_KEY, cur ? '0' : '1'); } catch (e) {}
      tlApplyCalLayout();
    }

    const TL_TOOLBAR_EXPOSE_KEY = 'tlCalToolbarExposed.v2';  // .v2：新增 glossary 时升版，旧偏好重置为全选（新功能首次可见）
    function tlInitCalendarToolbarCombo() {
      const combo = document.getElementById('tlEvToolbarCombo');
      const exposed = document.getElementById('tlEvToolbarExposed');
      const trigger = document.getElementById('tlEvToolbarComboTrigger');
      const menu = document.getElementById('tlEvToolbarComboMenu');
      if (!combo || !exposed || !trigger || !menu || combo.dataset.initialized === '1') return;
      combo.dataset.initialized = '1';

      const definitions = [
        { key: 'layout', id: 'tlCalLayoutBtn' },
        { key: 'sticky', id: 'tlStickyWrap' },
        { key: 'stats', id: 'tlEvStatsBtn' },
        { key: 'includes', id: 'tlIncludeListBtn' },
        { key: 'glossary', id: 'tlGlossaryBtn' }
      ];
      const controls = new Map();
      let selected = definitions.map(item => item.key);
      try {
        const stored = JSON.parse(localStorage.getItem(TL_TOOLBAR_EXPOSE_KEY) || 'null');
        if (Array.isArray(stored)) selected = stored.filter(key => definitions.some(item => item.key === key));
      } catch (error) {
        console.warn('[TodoList] 读取日历工具列偏好失败:', error);
      }

      const items = new Map();
      definitions.forEach(item => {
        const control = document.getElementById(item.id);
        if (!control) return;
        controls.set(item.key, item.key === 'sticky' ? control.querySelector('#tlStickyBtn') : control);
        const wrapper = document.createElement('span');
        wrapper.className = 'ev-toolbar-combo-item';
        wrapper.dataset.toolbarItem = item.key;
        if (item.key === 'sticky') {
          wrapper.appendChild(control);
        } else {
          const parent = control.parentElement;
          if (parent && parent !== combo) parent.removeChild(control);
          wrapper.appendChild(control);
        }
        exposed.appendChild(wrapper);
        items.set(item.key, wrapper);
      });

      const checkboxes = Array.from(menu.querySelectorAll('input[data-toolbar-expose]'));
      const apply = () => {
        checkboxes.forEach(input => {
          const key = input.getAttribute('data-toolbar-expose');
          const wrapper = items.get(key);
          input.checked = selected.includes(key);
          if (wrapper) wrapper.hidden = !input.checked;
        });
      };
      const closeMenu = () => {
        menu.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
      };

      apply();
      trigger.addEventListener('click', event => {
        event.stopPropagation();
        const open = !menu.classList.contains('open');
        menu.classList.toggle('open', open);
        trigger.setAttribute('aria-expanded', String(open));
      });
      menu.addEventListener('click', event => event.stopPropagation());
      menu.querySelectorAll('button[data-toolbar-action]').forEach(button => {
        button.addEventListener('click', () => {
          const key = button.getAttribute('data-toolbar-action');
          closeMenu();
          const control = controls.get(key);
          if (control) { control.click(); return; }
          // alarms / history-split 没进 controls（不是 checkbox toggle 按钮），直接调函数
          if (key === 'alarms' && typeof tlOpenAlarmPreview === 'function') tlOpenAlarmPreview();
          if (key === 'history-split' && typeof tlOpenCalendarHistorySplit === 'function') tlOpenCalendarHistorySplit();
        });
      });
      checkboxes.forEach(input => input.addEventListener('change', () => {
        const key = input.getAttribute('data-toolbar-expose');
        selected = input.checked ? Array.from(new Set(selected.concat(key))) : selected.filter(item => item !== key);
        apply();
        try { localStorage.setItem(TL_TOOLBAR_EXPOSE_KEY, JSON.stringify(selected)); }
        catch (error) { console.warn('[TodoList] 保存日历工具列偏好失败:', error); }
      }));
      document.addEventListener('click', event => {
        if (!combo.contains(event.target)) closeMenu();
      });
    }

    function tlRenderMonth(content) {
      tlCalEvents = tlAllEvents(content);
      tlCalHolidays = tlAllHolidays(content);
      tlCalDiaries = tlAllDiaries(content);
      const cur = tlCalCursor;
      const y = cur.getFullYear(), m = cur.getMonth();
      // 重複展開視窗：當月 + 前後 7 天（網格含跨月首尾週），避免 never 無限展開
      const mFirst = new Date(y, m, 1), mLast = new Date(y, m + 1, 0);
      tlSetRepeatWindow(tlFmtDate(new Date(y, m, 1 - 7)), tlFmtDate(mLast));
      const occByDate = {};
      tlCalEvents.filter(tlEventShown).forEach((ev) => {
        tlEventOccurrences(ev).forEach((o) => { (occByDate[o.date] = occByDate[o.date] || []).push(o); });
      });
      if (!tlCalSelected) tlCalSelected = tlFmtDate(new Date());
      const today = tlFmtDate(new Date());
      const first = new Date(y, m, 1);
      const offset = (first.getDay() + 6) % 7;
      const start = new Date(y, m, 1 - offset);
      let html = ['一', '二', '三', '四', '五', '六', '日'].map((h) => '<div class="ev-mc-head">' + h + '</div>').join('');
      for (let i = 0; i < 42; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const ds = tlFmtDate(d);
        const out = d.getMonth() !== m;
        const occ = (occByDate[ds] || []).slice().sort(tlOccSort);
        const hols = tlHolidaysOnDay(ds);
        let chips = '';
        // ## HOLIDAY：月格 chip（与 EVENT 视觉区隔：type 色块＋图标徽章）
        for (let k = 0; k < Math.min(2, hols.length); k++) {
          const region = tlHolidayRegionMeta(hols[k].region);
          chips += '<span class="ev-holiday-chip" style="--holiday-color:' + tlEscapeHtml(region.color) + '" title="' + tlEscapeHtml(hols[k].title) + '">' + region.icon + tlEscapeHtml(region.label) + '</span>';
        }
        if (hols.length > 2) chips += '<div class="ev-more">+' + (hols.length - 2) + '</div>';
        // 事件 chip（假日占用空间时收紧上限，避免月格溢出）
        const evCap = hols.length ? 2 : 3;
        for (let j = 0; j < Math.min(evCap, occ.length); j++) {
          chips += tlSpanChipHtml(occ[j].ev, occ[j].pos, occ[j].idx, occ[j].total, occ[j].date);
        }
        if (occ.length > evCap) chips += '<div class="ev-more">+' + (occ.length - evCap) + '</div>';
        const cp = tlLunarCompact(ds);
        const lunarCls = 'ev-lunar' + (cp.jieqi ? ' jieqi' : '');
        const lunarSpan = cp.text
          ? '<span class="' + lunarCls + '" onclick="event.stopPropagation();tlShowAlmanac(\'' + ds + '\',this)" title="農民曆 / 老黃曆">' + tlEscapeHtml(cp.text) + '</span>'
          : '';
        // 📕 当天有日记 → 日期数字旁挂一枚小图标（与日期标题上的「日记按钮」同图标，日期一眼可辨）
        const diaryMark = tlDiaryMarkHtml(ds);
        html += '<div class="ev-cell' + (out ? ' out' : '') + (ds === today ? ' today' : '') + (ds === tlCalSelected ? ' selected' : '') +
          '" data-date="' + ds + '" onclick="tlSelectDate(\'' + ds + '\')"><span class="ev-daynum">' + d.getDate() + '</span>' + diaryMark + lunarSpan + chips + '</div>';
      }
      const grid = document.getElementById('tlEvMonthGrid');
      if (grid) grid.innerHTML = html;
      tlBindSplit(document.getElementById('tlEvMonthWrap'), document.getElementById('tlEvMonthSplit'));
      tlRenderDayList();
      if (tlMonthAutoScrollPending) {
        tlMonthAutoScrollPending = false;
        tlScrollMonthToToday();
      }
    }

    // 月视图：若「选中日」日期格未完整显示在滚动区内，则平滑滚动到可视区中央
    //   （tlCalSelected 为今天时即原「今天」行为；便利贴「滚动」会预先把选中日设到目标行程日期）
    function tlScrollMonthToToday(_n) {
      const target = (tlCalSelected && document.querySelector('#tlEvMonthGrid .ev-cell[data-date="' + tlCalSelected + '"]'))
        || document.querySelector('#tlEvMonthGrid .ev-cell.today');
      const scroller = document.querySelector('#tlEvMonthWrap .ev-month-scroll');
      if (!target || !scroller) return;
      // 📎 容器尚未布局（rect 全 0）时误判已显示而跳过；未布局则延后一帧重试（上限 60）
      if (!scroller.offsetHeight) { if ((_n || 0) < 60) requestAnimationFrame(() => tlScrollMonthToToday((_n || 0) + 1)); return; }
      const sr = scroller.getBoundingClientRect();
      const cr = target.getBoundingClientRect();
      // 已完整显示：无需滚动
      if (cr.top >= sr.top && cr.bottom <= sr.bottom) return;
      target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
    }

    // 月格單擊＝選日；400ms 內連點同一天＝快速新增。
    // ⚠️ 不能用原生 dblclick：單擊會整格重繪 innerHTML，第二次點擊落在新節點上，
    //    瀏覽器視為不同目標，dblclick 事件根本不會派發（實測）——必須手動檢測。
    let tlLastCellClick = { date: null, t: 0 };
    function tlSelectDate(ds) {
      const now = Date.now();
      const isDbl = tlLastCellClick.date === ds && (now - tlLastCellClick.t) < 400;
      tlLastCellClick = isDbl ? { date: null, t: 0 } : { date: ds, t: now };
      tlCalSelected = ds;
      if (isDbl) { tlOpenEventForm(null, ds); return; }
      tlDetailListScrollPending = true; // 显式点选日期：明细滚到该日
      tlRenderMonth(document.getElementById('taskText').value);
    }

    // ===== 🛠 今日开工设定（纯函数区；回归 /tmp/start-work-test.cjs 以 slice 抽取） =====
    // 前一天＝本地日历日回退一天（不用时间戳相减，避开 DST / 时区偏移；跨月跨年交给 Date 归一化）
    function tlStartWorkDayBefore(todayStr) {
      const m = String(todayStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) return '';
      return tlFmtDate(new Date(+m[1], +m[2] - 1, +m[3] - 1));
    }
    // 「开始日期与结束日期都是同一天」＝没有 endDate，或 endDate 与 date 相同
    function tlStartWorkIsSingleDay(ev) {
      if (!ev || !ev.date) return false;
      return !ev.endDate || ev.endDate === ev.date;
    }
    // 候选池＝主档（tlParseEvents 不含 include 的 ro 行程）里所有「单日、非重复、非只读」行程，
    // 按 date 分组。排除重复行程：它自己会展开到今天，再复制一份只会重复显示。
    function tlStartWorkCandidatePool(md) {
      const byDate = new Map();
      (tlParseEvents(md) || []).forEach(function (ev) {
        if (!ev.date || !tlStartWorkIsSingleDay(ev) || ev.repeatMode || ev.ro) return;
        if (!byDate.has(ev.date)) byDate.set(ev.date, []);
        byDate.get(ev.date).push(ev);
      });
      byDate.forEach(function (arr, d) { byDate.set(d, tlSorted(arr)); });
      return byDate;
    }
    // 向前找参考日：从前一天开始，逐日往前，直到找到第一个有候选的日期；全找不到则停在最早行程日或前一天。
    // 返回 refDate=命中的日期（没命中为前一天）、daysAgo=距今天数、found=是否找到、list=该日候选。
    function tlStartWorkFindRef(md, todayStr) {
      const yesterday = tlStartWorkDayBefore(todayStr);
      const pool = tlStartWorkCandidatePool(md);
      // 下界：主档里最早的单日候选日期，避免无限往前找；无候选则用前一天即可。
      let minDate = '';
      pool.forEach(function (_arr, d) { if (!minDate || d < minDate) minDate = d; });
      let cursor = yesterday;
      let guard = 0;
      while (cursor && guard++ < 3660) { // 10 年上限兜底，防脏数据死循环
        const list = pool.get(cursor) || [];
        if (list.length) return { refDate: cursor, daysAgo: guard, found: true, list: list };
        if (minDate && cursor <= minDate) break; // 已越过最早候选日，后面不可能再有
        const prev = tlStartWorkDayBefore(cursor);
        if (!prev || (minDate && prev < minDate)) break;
        cursor = prev;
      }
      return { refDate: yesterday, daysAgo: 1, found: false, list: [] };
    }
    // 候选＝向前找到的最近一个有单日行程的日期（原为前一天；找不到时继续往前，直到找到或穷尽）。
    function tlStartWorkCandidates(md, todayStr) {
      const hit = tlStartWorkFindRef(md, todayStr);
      const yesterday = tlStartWorkDayBefore(todayStr); // 兼容旧字段名
      return {
        today: todayStr,
        yesterday: hit.refDate, // 兼容：旧 UI 读 yesterday，现指向实际参考日
        refDate: hit.refDate,
        daysAgo: hit.daysAgo,
        found: hit.found,
        list: hit.list
      };
    }
    // 今天已存在的标题（含跨天覆盖今天的行程）→ 避免「开工」重复建档
    function tlStartWorkExistingTitles(md, todayStr) {
      const set = new Set();
      (tlParseEvents(md) || []).forEach(function (ev) {
        const hit = ev.date === todayStr ||
          (ev.endDate && ev.date && ev.date <= todayStr && todayStr <= ev.endDate);
        if (hit) set.add(String(ev.title || '').trim());
      });
      return set;
    }
    // 复制成「今日行程」：日期改今天、完成状态重设为未完成、重复设定不带过来；
    // ⚠️ 只复制「标题＋排程骨架」（时间／地点／标签／颜色／便利贴数），**备注（内容／子事件）清空**——
    // 用户只要一个有标题的空框架，今天的明细会自己输入，不应把昨天的 checklist 一并带过来。
    function tlStartWorkCloneEvent(ev, todayStr) {
      return {
        uid: tlGenId(),
        title: ev.title || '',
        date: todayStr,
        endDate: '',
        spanDisplay: (ev.spanDisplay === 'first' || ev.spanDisplay === 'last' || ev.spanDisplay === 'today') ? ev.spanDisplay : 'daily',
        allDay: !!ev.allDay,
        done: false,
        startTime: ev.startTime || '',
        endTime: ev.endTime || '',
        location: ev.location || '',
        color: ev.color || TL_CAL_COLORS[0],
        sticky: Math.max(0, parseInt(ev.sticky, 10) || 0),
        tags: Array.isArray(ev.tags) ? ev.tags.slice() : [],
        todoIds: Array.isArray(ev.todoIds) ? ev.todoIds.slice() : [],
        notes: '',
        repeatMode: '', repeatInterval: '', repeatWeekDay: [], repeatMonthDay: '',
        repeatYearMonthDay: '', repeatEndType: 'never', repeatEndValue: '', repeatExcludeDates: []
      };
    }
    // ===== 🛠 今日开工设定（DOM / 交互区） =====
    let tlStartWorkRows = [];
    function tlStartWorkClose() {
      const ov = document.getElementById('tlStartWorkOverlay');
      if (ov) ov.style.display = 'none';
      tlStartWorkRows = [];
    }
    function tlStartWorkMeta(ev) {
      const bits = [];
      if (ev.allDay) bits.push('全天');
      else if (ev.startTime || ev.endTime) bits.push(String(ev.startTime || '') + (ev.endTime ? '–' + ev.endTime : ''));
      if (ev.location) bits.push('📍' + ev.location);
      if (Array.isArray(ev.tags) && ev.tags.length) bits.push(ev.tags.join(' / '));
      if (ev.done) bits.push('已完成');
      return bits.join(' · ');
    }
    function tlStartWorkUpdateCount() {
      const boxes = Array.prototype.slice.call(document.querySelectorAll('#tlStartWorkBody .tl-sw-check'));
      const on = boxes.filter(function (b) { return b.checked; }).length;
      const usable = boxes.filter(function (b) { return !b.disabled; }).length;
      const cnt = document.getElementById('tlStartWorkCount');
      if (cnt) cnt.textContent = '已勾选 ' + on + ' / 可建立 ' + usable + ' 项';
      const go = document.getElementById('tlStartWorkGo');
      if (go) go.disabled = (on === 0);
    }
    function tlStartWorkToggleAll(on) {
      document.querySelectorAll('#tlStartWorkBody .tl-sw-check').forEach(function (b) {
        if (!b.disabled) b.checked = !!on;
      });
      tlStartWorkUpdateCount();
    }
    function tlStartWorkRender(md, todayStr) {
      const body = document.getElementById('tlStartWorkBody');
      if (!body) return;
      const res = tlStartWorkCandidates(md, todayStr);
      const exists = tlStartWorkExistingTitles(md, todayStr);
      tlStartWorkRows = res.list.map(function (ev) {
        return {
          uid: ev.uid, title: ev.title, color: ev.color, meta: tlStartWorkMeta(ev),
          exists: exists.has(String(ev.title || '').trim())
        };
      });
      const dateEl = document.getElementById('tlStartWorkDate');
      if (dateEl) dateEl.textContent = todayStr;
      const sub = document.getElementById('tlStartWorkSub');
      const refLabel = res.daysAgo === 1 ? '前一天' : (res.daysAgo + ' 天前');
      if (sub) sub.innerHTML = '参考 <b>' + tlEscapeHtml(res.refDate) + '</b>（' + refLabel + '）「开始与结束同一天」的行程；勾选后按「开工」，在 <b>' + tlEscapeHtml(todayStr) + '</b> 建立同样的行程并存档。若前一天没有，会自动向前逐日寻找最近的单日行程；重复行程、跨天行程、外部档只读行程不列入。';
      if (!tlStartWorkRows.length) {
        body.innerHTML = '<div class="tl-sw-empty">从 ' + tlEscapeHtml(res.refDate) + ' 起向前查找，都没有可参考的单日行程。<br>可先在较早的日期建立行程，或改用右键「＋ 新增今日行程」。</div>';
      } else {
        body.innerHTML = tlStartWorkRows.map(function (r, i) {
          return '<label class="tl-sw-row' + (r.exists ? ' is-exists' : '') + '">' +
            '<input type="checkbox" class="tl-sw-check" data-sw-i="' + i + '"' + (r.exists ? ' disabled' : '') + ' onchange="tlStartWorkUpdateCount()">' +
            '<span class="tl-sw-dot" style="background:' + tlEscapeHtml(r.color || '#888888') + '"></span>' +
            '<span class="tl-sw-main"><span class="tl-sw-title">' + tlEscapeHtml(r.title) + '</span>' +
            (r.meta ? '<span class="tl-sw-meta">' + tlEscapeHtml(r.meta) + '</span>' : '') + '</span>' +
            (r.exists ? '<span class="tl-sw-exists">今日已存在</span>' : '') +
            '</label>';
        }).join('');
      }
      tlStartWorkUpdateCount();
    }
    function tlStartWorkOpen() {
      if (!isCalendarMdDoc() || !calEventsView) { showToast('请先开启 calendar.md 的行程视图', 'danger'); return; }
      const ta = document.getElementById('taskText');
      if (!ta) return;
      tlStartWorkRender(ta.value, tlFmtDate(new Date()));
      const ov = document.getElementById('tlStartWorkOverlay');
      if (ov) ov.style.display = 'flex';
    }
    async function tlStartWorkApply() {
      const picks = [];
      document.querySelectorAll('#tlStartWorkBody .tl-sw-check:checked').forEach(function (b) {
        const i = parseInt(b.getAttribute('data-sw-i'), 10);
        if (tlStartWorkRows[i]) picks.push(tlStartWorkRows[i]);
      });
      if (!picks.length) { showToast('请先勾选要建立的行程', 'danger'); return; }
      const ta = document.getElementById('taskText');
      if (!ta) return;
      const today = tlFmtDate(new Date());
      // 开窗期间缓冲可能已被改动 → 以当下内容重新判定候选与重复，绝不盲写
      const fresh = tlStartWorkCandidates(ta.value, today).list;
      const exists = tlStartWorkExistingTitles(ta.value, today);
      const chosen = picks.filter(function (p) {
        return !exists.has(String(p.title || '').trim()) && fresh.some(function (f) { return f.uid === p.uid; });
      });
      if (!chosen.length) { tlStartWorkClose(); showToast('没有可建立的行程（内容已变更或今天已存在）', 'danger'); return; }
      tlCalSelected = today;
      tlCalEvents = tlAllEvents(ta.value);
      chosen.forEach(function (p) {
        const src = fresh.find(function (f) { return f.uid === p.uid; });
        if (src) tlCalEvents.push(tlStartWorkCloneEvent(src, today));
      });
      tlApplyEventsToBuffer();
      let saved = false;
      try {
        saved = (typeof saveTask === 'function') ? !!(await saveTask(false, true, true)) : false;
      } catch (e) { saved = false; }
      tlStartWorkClose();
      showToast(saved
        ? ('已在 ' + today + ' 建立 ' + chosen.length + ' 笔行程并存档')
        : ('已建立 ' + chosen.length + ' 笔行程到缓冲，但尚未确认存档成功'),
        saved ? 'success' : 'danger');
    }
    function tlStartWorkHideMenu() {
      const m = document.getElementById('tlStartWorkCtxMenu');
      if (m) m.style.display = 'none';
    }
    function tlStartWorkShowMenu(x, y, todayStr) {
      let menu = document.getElementById('tlStartWorkCtxMenu');
      if (!menu) {
        menu = document.createElement('div');
        menu.id = 'tlStartWorkCtxMenu';
        menu.className = 'tl-startwork-ctx-menu';
        menu.setAttribute('role', 'menu');
        menu.style.display = 'none';
        menu.innerHTML =
          '<button type="button" data-sw-act="start" role="menuitem">1. 🛠 今日开工设定</button>' +
          '<button type="button" data-sw-act="add" role="menuitem">2. ＋ 新增今日行程</button>' +
          '<div class="tl-startwork-ctx-hint" id="tlStartWorkCtxHint"></div>';
        document.body.appendChild(menu);
        menu.addEventListener('click', function (ce) {
          const btn = ce.target.closest ? ce.target.closest('[data-sw-act]') : null;
          if (!btn) return;
          menu.style.display = 'none';
          const act = btn.getAttribute('data-sw-act');
          if (act === 'start') tlStartWorkOpen();
          else if (act === 'add' && typeof tlOpenEventForm === 'function') tlOpenEventForm(null, tlFmtDate(new Date()));
        });
      }
      const hint = menu.querySelector('#tlStartWorkCtxHint');
      if (hint) hint.textContent = '今天（' + todayStr + '）· 日期格或「今天」按钮右键可用';
      menu.style.display = 'block';
      const pw = menu.offsetWidth || 208, ph = menu.offsetHeight || 100;
      let left = x, top = y;
      if (left + pw > window.innerWidth - 8) left = window.innerWidth - pw - 8;
      if (top + ph > window.innerHeight - 8) top = window.innerHeight - ph - 8;
      menu.style.left = Math.max(4, left) + 'px';
      menu.style.top = Math.max(4, top) + 'px';
    }
    // 今天的日期格 / 顶列「今天」按钮 右键 → 下拉菜单；
    // 其它日期 / 行程卡片 / 标签 / 表单浮层一律放行给原处理器。
    // ⚠️ 只收自己的菜单：行程卡片右键菜单由 tlShowEventCtxMenu 自己管，收掉它会让卡片右键「没反应」。
    // ⚠️ isCalendarMdDoc() 依赖宿主 currentFileTarget，必须等命中「今天日期格或今天按钮」才呼叫（避免影响其它右键链路）。
    // ⚠️ #tlEvTodayBtn 语义恒为今天、不带 data-date，所以只有日期格才需要比对 data-date；左键「回到今天」不受影响。
    document.addEventListener('contextmenu', function (e) {
      tlStartWorkHideMenu();
      const t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('[data-tag]') || t.closest('[data-uid]') || t.closest('.tl-ev-form-overlay')) return;
      const todayBtn = t.closest('#tlEvTodayBtn');
      const cell = todayBtn ? null : t.closest('.ev-cell[data-date], .ev-year-day[data-date], .ev-tg-head-cell[data-date], .ev-allday-col[data-date], .ev-tg-col[data-date]');
      if (!todayBtn && !cell) return;
      const today = tlFmtDate(new Date());
      if (cell && cell.getAttribute('data-date') !== today) return;
      if (!isCalendarMdDoc() || !calEventsView) return;
      e.preventDefault();
      tlStartWorkShowMenu(e.clientX, e.clientY, today);
    });
    document.addEventListener('click', function () { tlStartWorkHideMenu(); }, true);
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      const m = document.getElementById('tlStartWorkCtxMenu');
      if (m && m.style.display !== 'none') { m.style.display = 'none'; e.preventDefault(); return; }
      const ov = document.getElementById('tlStartWorkOverlay');
      if (ov && ov.style.display !== 'none') { tlStartWorkClose(); e.preventDefault(); }
    });

    function tlRenderDayList() {
      const list = document.getElementById('tlEvDayList');
      if (!list) return;
      const prevScrollTop = list.scrollTop; // 渲染前记录（确定性还原依据，不依赖缓存）
      const today = tlFmtDate(new Date());
      // 重複展開視窗：整月＝當月 + 前 7 天（含跨月首尾週）；單日＝選定日當天
      if (tlCalScope === 'full') {
        const mo = tlCalCursor.getMonth(), my = tlCalCursor.getFullYear();
        const mLast = new Date(my, mo + 1, 0);
        tlSetRepeatWindow(tlFmtDate(new Date(my, mo, 1 - 7)), tlFmtDate(mLast));
      } else {
        tlSetRepeatWindow(tlCalSelected || today, tlCalSelected || today);
      }
      const toggle = tlScopeToggleHtml();
      // 「月」范围：渲染游标月整月（按日期分组，只含该月开始的事件/假日），头部显示汇总 + 切换
      if (tlCalScope === 'full') {
        const mo = tlCalCursor.getMonth();
        const prefix = tlCalCursor.getFullYear() + '-' + String(mo + 1).padStart(2, '0');
        const byDate = tlEventsByDate(tlCalEvents.filter(tlEventShown), (ds) => typeof ds === 'string' && ds.slice(0, 7) === prefix);
        const dates = Array.from(byDate.keys()).sort();
        let total = 0;
        byDate.forEach((g) => { total += g.events.length + g.holidays.length; });
        // toggle 内联进每个日期标题条，随 sticky 让「第一笔可见日期」始终带切换控件；
        // 整月无内容时才退回独立汇总条放 toggle，保证切换仍可达
        let html = '';
        if (!dates.length) html += '<div class="ev-date active">' + (mo + 1) + '月 <span class="ev-week">全部 ' + total + ' 条</span>' +
          '<span style="flex:1"></span>' + toggle + '</div><div class="ev-empty">本月没有行程</div>';
        else {
          for (let i = 0; i < dates.length; i++) {
            const grp = byDate.get(dates[i]);
            let g = tlDateHeader(dates[i], today, toggle, grp.events.length + grp.holidays.length);
            for (const h of grp.holidays) g += tlHolidayHtml(h, today, dates[i]);
            for (const ev of tlSorted(grp.events)) g += tlItemHtml(ev, today, dates[i]);
            html += (dates[i] === tlCalSelected) ? '<div class="ev-date-group sel-date">' + g + '</div>' : g;
          }
        }
        list.innerHTML = html;
        list.classList.add('scope-follow');
        tlBindActiveDateScroll(list);
        // 整月：仅显式导航才滚到「选中日」日期条；编辑存档/过滤/搜索/切范围均不自动滚动
        if (tlDetailListScrollPending) { tlDetailListScrollPending = false; tlScrollListToDate(list, list, tlCalSelected); }
        else { list.scrollTop = prevScrollTop; }
        tlUpdateActiveDate(list);
        tlAfterCalRender();
        return;
      }
      // 「日」范围（默认）：选定日单日
      const ds = tlCalSelected || tlFmtDate(new Date());
      const dayItems = tlDayItems(ds);
      const evs = tlSorted(dayItems.events);
      const hols = dayItems.holidays;
      // 与「月」范围/列表模式共用 tlDateHeader（含倒计时/农历/日记按钮），避免两范围头部不一致
      let html = tlDateHeader(ds, today, toggle, evs.length + hols.length);
      if (!evs.length && !hols.length) html += '<div class="ev-empty">这一天没有行程</div>';
      else {
        for (const h of hols) html += tlHolidayHtml(h, today, ds);
        for (const ev of evs) html += tlItemHtml(ev, today, ds);
      }
      list.classList.remove('scope-follow');
      list.innerHTML = html;
      tlAfterCalRender();
    }

    // ===== 新增 / 编辑 / 删除（写入 taskText 缓冲） =====
    // 🗓 表單日期輸入框旁的星期提示：根據輸入的日期即時顯示「（星期五）」；結束日留空則清除
    function tlUpdateFormDow() {
      const WD = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
      const set = (id, val) => {
        const el = document.getElementById(id);
        if (!el) return;
        const m = String(val || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        el.textContent = m ? '（' + WD[new Date(+m[1], +m[2] - 1, +m[3]).getDay()] + '）' : '';
      };
      set('tlEvFDateDow', document.getElementById('tlEvFDate') && document.getElementById('tlEvFDate').value);
      set('tlEvFEndDateDow', document.getElementById('tlEvFEndDate') && document.getElementById('tlEvFEndDate').value);
      // 📅 農民曆 / 老黃曆：日期輸入框旁即時顯示農曆日（或節氣），點擊開老黃曆詳情
      const setLunar = (id, val) => {
        const el = document.getElementById(id);
        if (!el) return;
        const cp = tlLunarCompact(val);
        el.textContent = cp.jieqi || cp.lunarText || '';
      };
      setLunar('tlEvFDateLunar', document.getElementById('tlEvFDate') && document.getElementById('tlEvFDate').value);
      setLunar('tlEvFEndDateLunar', document.getElementById('tlEvFEndDate') && document.getElementById('tlEvFEndDate').value);
    }

    // 🆕 编辑行程窗体的「只读模式」单一可信来源（用户 2026-11-04）：
    //    INCLUDE 进来的外部档行程（ev.ro）原本连窗体都打不开，现在开成「查看行程（只读）」。
    //    · input / select / button → disabled（键盘也进不去）；textarea → readOnly（仍可选中复制、卷动、闪烁定位）
    //    · 颜色 / 标签 / Todo 等非表单控件 → 由 overlay 的 .is-readonly CSS 关掉 pointer-events
    //    · 「关闭」按钮永远不 disabled；保存 / 删除 / ＋CheckBox 直接隐藏
    //    ⚠️ 必须在所有填值 + tlToggleAllDay / tlOnRepeatModeChange 之后呼叫：那些函数会重设 disabled，早设会被覆盖。
    function tlSetEventFormReadonly(ro, src) {
      const ov = document.getElementById('tlEvFormOverlay');
      if (!ov) return;
      const on = !!ro;
      tlEvFormReadOnly = on;
      tlEvFormReadOnlySrc = on ? String(src || '') : '';
      ov.classList.toggle('is-readonly', on);
      ov.querySelectorAll('input, select, textarea, button').forEach((el) => {
        if (el.id === 'tlEvFormCancel') { el.disabled = false; return; }
        if (el.tagName === 'TEXTAREA') { el.readOnly = on; el.disabled = false; }
        else el.disabled = on;
      });
      const title = document.getElementById('tlEvFormTitle');
      if (title) title.textContent = on ? '查看行程（只读）' : (tlEvFormUid ? '编辑行程' : '新增行程');
      const banner = document.getElementById('tlEvFormRoBanner');
      if (banner) {
        banner.style.display = on ? '' : 'none';
        banner.textContent = on
          ? ('🔒 只读 · 来自被包含的外部档 ' + (tlEvFormReadOnlySrc || 'calendar-*.md') + '（仅供查看；如需修改请开启该档案编辑）')
          : '';
      }
      const hint = document.getElementById('tlEvFormHint');
      if (hint) hint.textContent = on
        ? '此窗体不写回任何档案；便利贴内容仍可直接在便利贴窗修改并写回来源档。'
        : '写入后按编辑器「保存」，把改动写回 calendar.md';
      const del = document.getElementById('tlEvFormDelete');
      if (del) del.style.display = on ? 'none' : (tlEvFormUid ? '' : 'none');
      const save = document.getElementById('tlEvFormSave');
      if (save) save.style.display = on ? 'none' : '';
      const addCheck = document.getElementById('tlEvAddCheckBtn');
      if (addCheck) addCheck.style.display = on ? 'none' : '';
      const cancel = document.getElementById('tlEvFormCancel');
      if (cancel) cancel.textContent = on ? '关闭' : '取消';
      // 恢复可编辑时把「全天」对开始/结束时间的连带 disabled 重算回来（只读时全部被打开过）
      if (!on && typeof tlToggleAllDay === 'function') tlToggleAllDay();
    }

    async function tlOpenEventForm(uid, defaultDate, pre) {
      if (window.__todoStickyOnly && typeof window.tlEnsureTodoBoardInitialized === 'function') {
        try {
          await window.tlEnsureTodoBoardInitialized();
        } catch (error) {
          console.error('[TodoList] 开启行程表单前加载关联 Todo 失败:', error);
        }
      }
      tlHideTip();
      // 🆕 每次开窗体都重置来源（含 early return 路径），避免上一张便利贴窗体的标记残留到下一张主画面窗体。
      tlEvFormFromNote = !!(pre && pre.fromNote);
      if (!isCalendarMdDoc()) return;
      tlCalEvents = tlAllEvents(document.getElementById('taskText').value);
      tlRenderTagOptions();
      tlEvFormUid = null;
      let ev = null;
      if (uid) {
        ev = tlCalEvents.find((x) => x.uid === uid);
        if (!ev) { showToast('找不到该条行程（内容可能已被修改）', 'danger'); return; }
        // 🆕 INCLUDE 外部档（ev.ro）不再 toast 拒绝：改成开启「只读查看」窗体（用户 2026-11-04）。
        //    主画面「编辑」按钮、便利贴双击 / 点标题栏、找出相同→切换 都走这里，自动得到同一张只读窗体。
        tlEvFormUid = uid;
      }
      const isRo = !!(ev && ev.ro);
      const roSrc = isRo ? String(ev.src || '') : '';
      const p = pre || {}; // 🖱 雙擊空白快速新增時的預填：{ allDay, startTime, endTime }；📄 Include 清单「＋」另带 { target: 文件名 }
      const today = tlFmtDate(new Date());
      document.getElementById('tlEvFormTitle').textContent = uid ? '编辑行程' : '新增行程';
      // 🆕 写入目标：只有「新增」才可换档；编辑既有行程恒为主文件（include 行程只开放「只读查看」，不写回）。
      //    下拉渲染完会回调 tlSyncEvTargetHint()：由它统一维护「标题 → 新增行程 / 新增行程 → xxx.md」与下方说明，
      //    因此这里不再重复写 #tlEvFormTitle（单一可信来源；只读标题由 tlSetEventFormReadonly 在最后统一设）。
      tlEvFormTarget = uid ? '' : String(p.target || '').trim();
      tlRenderEvTargetSelect(tlEvFormTarget);
      const targetRow = document.getElementById('tlEvFTargetRow');
      if (targetRow) targetRow.style.display = uid ? 'none' : '';
      document.getElementById('tlEvFTitle').value = ev ? ev.title : '';
      document.getElementById('tlEvFDate').value = ev ? ev.date : (defaultDate || (tlCalMode === 'month' ? tlCalSelected : today) || today);
      document.getElementById('tlEvFEndDate').value = ev ? (ev.endDate || '') : '';
      document.getElementById('tlEvFSpanDisplay').value = ev && (ev.spanDisplay === 'first' || ev.spanDisplay === 'last' || ev.spanDisplay === 'today') ? ev.spanDisplay : 'daily';
      // ===== 重複事件 =====
      // p.repeat：由「重复事件一览」的新增按钮传入 → 新增时直接进「重复」模式并带出起始日的星期
      const rMode = ev ? (ev.repeatMode || '') : (p.repeat ? 'weekly' : '');
      document.getElementById('tlEvFRepeatOn').checked = !!rMode;
      document.getElementById('tlEvFRepeatFields').style.display = rMode ? '' : 'none';
      document.getElementById('tlEvFRepeatMode').value = rMode || 'weekly';
      document.getElementById('tlEvFRepeatInterval').value = ev && ev.repeatInterval ? (parseInt(ev.repeatInterval, 10) || 1) : 1;
      tlRenderRepeatWeekDays(ev ? (ev.repeatWeekDay || []) : []);
      document.getElementById('tlEvFMonthDay').value = ev && ev.repeatMonthDay ? (parseInt(ev.repeatMonthDay, 10) || '') : '';
      document.getElementById('tlEvFYearMonthDay').value = ev && ev.repeatYearMonthDay ? String(ev.repeatYearMonthDay).replace(/^"|"$/g, '') : '';
      const rEnd = ev ? (ev.repeatEndType || 'never') : 'never';
      document.getElementById('tlEvFRepeatEndType').value = rEnd;
      document.getElementById('tlEvFRepeatEndValue').value = ev && ev.repeatEndValue != null ? String(ev.repeatEndValue) : '';
      document.getElementById('tlEvFRepeatExclude').value = (ev && ev.repeatExcludeDates && ev.repeatExcludeDates.length) ? ev.repeatExcludeDates.join(', ') : '';
      tlOnRepeatModeChange();
      tlOnRepeatEndTypeChange();
      if (!uid && p.repeat) tlToggleRepeat(); // 走既有入口：展开重复字段 + 自动勾上起始日所属星期
      tlUpdateFormDow(); // 🗓 依輸入日期即時顯示星期
      document.getElementById('tlEvFAllday').checked = ev ? ev.allDay : (p.allDay === true);
      // 完成状态：新增默认未完成（旧文件没有 - done 栏位时解析也是未完成）
      document.getElementById('tlEvFDone').checked = ev ? !!ev.done : false;
      document.getElementById('tlEvFStart').value = ev ? ev.startTime : (p.startTime || '');
      document.getElementById('tlEvFEnd').value = ev ? ev.endTime : (p.endTime || '');
      tlToggleAllDay();
      document.getElementById('tlEvFLocation').value = ev ? ev.location : '';
      tlEvFormColor = ev ? ev.color : TL_CAL_COLORS[0];
      tlEvFormSticky = ev ? (ev.sticky || 0) : 0;
      document.getElementById('tlEvFSticky').value = tlEvFormSticky;
      tlSyncStickyFlag();
      tlEvFormTags = tlNormalizeTags(ev && ev.tags ? ev.tags : []);
      document.getElementById('tlEvFTags').value = '';
      tlRenderTagPicker();
      document.getElementById('tlEvFNotes').value = ev ? ev.notes : '';
      // 删除按钮的显隐统一交给 tlSetEventFormReadonly（只读 / 新增 / 编辑 三态一次判完）
      tlEvFormTodoIds = ev ? (ev.todoIds || []).slice() : [];
      tlRenderEvTodoLinkPanel();
      tlRenderColors();
      // ⚠️ 只读态必须最后才套：上面 tlToggleAllDay / tlOnRepeatModeChange / tlRenderColors 会重设或重建控件。
      tlSetEventFormReadonly(isRo, roSrc);
      document.getElementById('tlEvFormOverlay').style.display = 'flex';
      tlEvFormDirty = false;
      tlAutoSizeNotes();
      // 只读时标题已 disabled（focus 无效）；备注框仍可 focus，供「找出相同→切换」的行闪烁定位使用。
      if (!isRo) document.getElementById('tlEvFTitle').focus();
      // 🆕 「找出相同的项目」切换定位：若带高亮行（0-based 行号区间），定位并闪烁备注框里那些行。
      //    延迟一帧确保 overlay 已显示、textarea 已渲染完成，再滚动＋选中＋金底闪烁两次。
      if (p && ((Array.isArray(p.highlightLines) && p.highlightLines.length) || p.highlightText)) {
        const hl = Array.isArray(p.highlightLines) ? p.highlightLines.map((x) => (+x || 0)).sort((a, b) => a - b) : [];
        setTimeout(function () { tlFlashEventFormLines(hl, p.highlightText); }, 60);
      }
    }
    // ★ 手动定位点标题比对（宽容版，三端同口径）：输入不必照抄 MD/HTML 标示。
    //   去掉 <BIG>/<CENTER>/<MARK>/<u>…</u> 等标签、# 标题前缀、强调符号、链接目标后比纯文字；
    //   并忽略所有空白（中文标题里随手多打的空格不该挡住比对）。
    //   ⛔ 只剥格式标记与空白、不删内容字，避免不同标题被误当成同一个。
    function tlNormManualTitle(s) {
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
    // 🆕 把 Markdown 原文压成可跟「备注框原文」比对的形式：去掉链接目标 / [[…]] 标记 / 行首块级符号。
    //    用于「找出相同 → 切换」没拿到行号时的内容兜底定位。
    function tlPlainForMatch(s) {
      return String(s == null ? '' : s)
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[\[[^\]]*\]\]/g, ' ')
        .replace(/^[\s>#*+~-]+/, ' ')
        // ★ checkbox 行（`- [ ] 文字` / `- [x] 文字`）：方框是独立 .ev-cb 元素，不在
        //   .ev-md-check-text 的 textContent 里。⛔不去掉 "[ ]" 会让原文归一化后带前缀，
        //   与 DOM 行序映射失配 → TERM/名称链接来源行退回围栏定义行（实测83→82）。
        .replace(/^\s*\[[ xX]\]\s*/, ' ')
        .replace(/^\s*\d{1,9}[.)]\s*/, ' ')
        .replace(/[*_`~]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
    // ★ 手动定位点「可定位段落」判定（两端必须完全同口径）——2026-11-28 用户新规则：
    //   所有【可见的渲染结果】都能定位，只有【空白行】才需要向上找（找不到再向下找）。
    //   ① 带文字分割线 `--- xxx ---` → 渲染成 <hr>，可直接定位+闪该 <hr>
    //   ② 围栏标记 `{gpD}` / `{/gpD}` → 定位围栏首行、闪整个小事件区块
    //   ③ 花刮号指令 `- {whereuse TEXT="X"}` → 定位并闪整个执行结果框
    //   ④ HTML 注释 `<!-- -->` 不产生可见内容 → 算空行
    function tlManualHasContent(s) {
      const raw = String(s == null ? '' : s);
      const t = raw.replace(/<!--[\s\S]*?-->/g, '');
      return t.trim().length > 0;
    }
    // ★ 手动定位点：先向上找最近的可定位行；向上找不到（例如第 1 行是空行／分割线）再向下找。
    //   与便利贴 noteManualFindLocatable 完全同口径。
    function tlManualFindLocatable(lines, from) {
      const arr = Array.isArray(lines) ? lines : [];
      const n = Math.max(0, Math.min(+from || 0, arr.length - 1));
      if (!arr.length) return { line: n, dir: 'none', found: false };
      if (tlManualHasContent(arr[n])) return { line: n, dir: 'same', found: true };
      for (let i = n - 1; i >= 0; i -= 1) {
        if (tlManualHasContent(arr[i])) return { line: i, dir: 'up', found: true };
      }
      for (let i = n + 1; i < arr.length; i += 1) {
        if (tlManualHasContent(arr[i])) return { line: i, dir: 'down', found: true };
      }
      return { line: n, dir: 'none', found: false };
    }
    // 🆕 手动定位点设定：输入行没有正文时，先向前回退；找不到再向后找（0-based）。
    function tlGpManualPrevContentLine(lines, from) {
      return tlManualFindLocatable(lines, from).line;
    }
    // 🆕 事件表单备注框命中行闪烁定位：「找出相同的项目」切换过来时，把备注框滚动到目标行、
    //   选中该行（浏览器原生选中即高亮），并叠加金底＋金环闪烁（4 秒）。
    //   lines 为空时用 text 兜底（按内容找行号），两者都没有就什么都不做。
    function tlFlashEventFormLines(lines, text) {
      const ta = document.getElementById('tlEvFNotes');
      if (!ta) return;
      let arr = Array.isArray(lines) ? lines.map((x) => (+x || 0)).sort((a, b) => a - b) : [];
      if (!arr.length && text) {
        const want = tlPlainForMatch(String(text).split('\n').map((l) => l.trim()).find((l) => l) || '');
        if (want.length >= 2) {
          const ls = String(ta.value || '').split('\n');
          for (let i = 0; i < ls.length; i += 1) {
            if (tlPlainForMatch(ls[i]).indexOf(want) >= 0) { arr = [i]; break; }
          }
        }
      }
      if (!arr.length) return;
      const start = Math.max(0, arr[0]);
      const end = Math.max(start, arr[arr.length - 1]);
      const value = ta.value || '';
      // 由 0-based 行号换算字符偏移（行号按 \n 计数；行首＝上一换行之后）
      function lineToOffset(targetLine) {
        let i = 0, ln = 0;
        while (i < value.length && ln < targetLine) { if (value[i] === '\n') ln++; i++; }
        return i;
      }
      const sOff = lineToOffset(start);
      let eOff = value.length;
      // end 行末尾＝下一换行之前（没有则到文末）
      (function () {
        let i = sOff, ln = start;
        while (i < value.length) {
          if (value[i] === '\n') { if (ln === end) { eOff = i; return; } ln++; }
          i++;
        }
        eOff = value.length;
      })();
      if (eOff < sOff) eOff = sOff;
      try { ta.focus(); ta.setSelectionRange(sOff, eOff); } catch (e) {}
      // 滚动到目标行（lineHeight 取实际计算值，退化 20px）
      try {
        const lh = parseFloat(getComputedStyle(ta).lineHeight) || (parseFloat(getComputedStyle(ta).fontSize) * 1.4) || 20;
        ta.scrollTop = Math.max(0, start * lh - ta.clientHeight / 3);
      } catch (e) {}
      ta.classList.remove('tl-evf-notes-flash');
      void ta.offsetWidth;   // 强制 reflow 重启动画
      ta.classList.add('tl-evf-notes-flash');
      // 🆕 5 秒（CSS 为 2.5s × 2 次脉冲）：与便利贴窗的命中闪烁时长一致，更醒目
      setTimeout(function () { ta.classList.remove('tl-evf-notes-flash'); }, 5200);
    }

    // 📝 開啟編輯/新增行程時，依備註內容自動加高 textarea（最多 15 行，不足 15 行按實際行數）
    function tlAutoSizeNotes() {
      const ta = document.getElementById('tlEvFNotes');
      if (!ta) return;
      ta.style.height = 'auto';
      const cs = getComputedStyle(ta);
      let lh = parseFloat(cs.lineHeight);
      if (!lh) lh = parseFloat(cs.fontSize) * 1.3;
      const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      const maxH = lh * 15 + pad;
      const h = Math.min(ta.scrollHeight, maxH);
      ta.style.height = h + 'px';
      ta.style.overflowY = ta.scrollHeight > maxH ? 'auto' : 'hidden';
    }

    function tlToggleAllDay() {
      const allDay = document.getElementById('tlEvFAllday').checked;
      document.getElementById('tlEvFStart').disabled = allDay;
      document.getElementById('tlEvFEnd').disabled = allDay;
    }

    // ===== ## EVENT(REPEAT) 表單控件 =====
    const TL_REPEAT_INTERVAL_UNIT = { daily: '天', weekly: '周', monthly: '月', yearly: '年' };
    function tlToggleRepeat() {
      const on = document.getElementById('tlEvFRepeatOn').checked;
      document.getElementById('tlEvFRepeatFields').style.display = on ? '' : 'none';
      if (on) {
        if (!document.getElementById('tlEvFRepeatMode').value) document.getElementById('tlEvFRepeatMode').value = 'weekly';
        if (!document.getElementById('tlEvFRepeatInterval').value) document.getElementById('tlEvFRepeatInterval').value = '1';
        const d = document.getElementById('tlEvFDate').value;
        if (d && !tlGetRepeatWeekDays().length) {
          const wd = TL_WD[new Date(d + 'T00:00:00').getDay()];
          tlSetWeekDay(wd, true);
        }
        tlOnRepeatModeChange();
        tlOnRepeatEndTypeChange();
      }
    }
    function tlRenderRepeatWeekDays(selected) {
      selected = selected || [];
      const labels = { sun: '日', mon: '一', tue: '二', wed: '三', thu: '四', fri: '五', sat: '六' };
      const box = document.getElementById('tlEvFWeekDays');
      if (!box) return;
      box.innerHTML = TL_WD.map((w) =>
        '<label class="tl-ev-f-wd"><input type="checkbox" data-wd="' + w + '"' + (selected.indexOf(w) >= 0 ? ' checked' : '') + ' onchange="tlOnWeekDayChange()">' + labels[w] + '</label>'
      ).join('');
    }
    function tlSetWeekDay(w, checked) {
      const el = document.querySelector('#tlEvFWeekDays input[data-wd="' + w + '"]');
      if (el) el.checked = checked;
    }
    function tlOnWeekDayChange() { /* 仅作委派占位，取值走 tlGetRepeatWeekDays */ }
    function tlGetRepeatWeekDays() {
      const els = document.querySelectorAll('#tlEvFWeekDays input[data-wd]:checked');
      return Array.prototype.map.call(els, (e) => e.getAttribute('data-wd'));
    }
    function tlOnRepeatModeChange() {
      const mode = document.getElementById('tlEvFRepeatMode').value;
      document.getElementById('tlEvFWeekDayBox').style.display = mode === 'weekly' ? '' : 'none';
      document.getElementById('tlEvFMonthDayBox').style.display = mode === 'monthly' ? '' : 'none';
      document.getElementById('tlEvFYearMonthDayBox').style.display = mode === 'yearly' ? '' : 'none';
      const unit = document.getElementById('tlEvFRepeatIntervalUnit');
      if (unit) unit.textContent = TL_REPEAT_INTERVAL_UNIT[mode] ? '（每 ' + TL_REPEAT_INTERVAL_UNIT[mode] + '）' : '';
    }
    function tlOnRepeatEndTypeChange() {
      const t = document.getElementById('tlEvFRepeatEndType').value;
      const box = document.getElementById('tlEvFEndValueBox');
      box.style.display = t === 'never' ? 'none' : '';
      const unit = document.getElementById('tlEvFEndValueUnit');
      const inp = document.getElementById('tlEvFRepeatEndValue');
      if (t === 'count') { unit.textContent = '（次）'; inp.type = 'number'; inp.placeholder = '如 20'; }
      else if (t === 'date') { unit.textContent = ''; inp.type = 'date'; inp.placeholder = ''; }
      else { unit.textContent = ''; inp.type = 'text'; inp.value = ''; }
    }
    // 规范化「每年月-日」：去掉可能存在的外层引号后统一加上，保证写回文件格式与用户一致（"MM-DD"）
    function tlNormalizeYmd(v) {
      v = (v || '').trim();
      if (!v) return '';
      if (v.length >= 2 && v[0] === '"' && v[v.length - 1] === '"') v = v.slice(1, -1);
      return '"' + v + '"';
    }

    function tlRenderColors() {
      const box = document.getElementById('tlEvFColors');
      if (!box) return;
      box.innerHTML = TL_CAL_COLORS.map((c) =>
        '<span class="sw' + (c === tlEvFormColor ? ' selected' : '') + '" data-color="' + c + '" style="background:' + c + '" onclick="tlPickColor(\'' + c + '\')"></span>'
      ).join('');
    }
    function tlPickColor(c) {
      if (tlEvFormReadOnly) return;
      tlEvFormColor = c;
      tlRenderColors();
    }

    function tlCloseEventForm(force = false) {
      if (!force && tlEvFormDirty) {
        showToast('行程编辑框有未保存内容，请按「取消」退出，或先写入编辑内容', 'danger');
        return false;
      }
      // 🆕 关闭编辑窗体＝**按来源决定要不要滚动**（用户 2026-11-04 两次说明后的最终规则）：
      //   · 从便利贴唤起（pre.fromNote=true）→ 关闭后必须滚动回「该行程」的位置；
      //   · 从主画面点「编辑」开的窗体 → 纯收起浮层，绝不动卷动位置，原来在哪里还是在哪里；
      //   · 删除（tlDeleteFromForm 先清 tlEvFormUid）→ 不滚动（事件已不在，滚动无意义）。
      //   写入路径：tlSaveEventForm → tlApplyEventsToBuffer() 已重绘且刻意不设锚点，主画面路径就停在原处；
      //   便利贴路径则在下面这个统一入口补做定位，不在保存函数里各写一份。
      const closingUid = tlEvFormUid;
      const backToNoteEvent = tlEvFormFromNote;
      const scrollAfterSave = tlEvFormScrollOnCloseUid === closingUid;
      const ov = document.getElementById('tlEvFormOverlay');
      if (ov) ov.style.display = 'none';
      // 🆕 三下 Shift 快捷插字浮层跟着编辑弹窗一起收，绝不残留盖住下一次编辑。
      if (typeof window.tlMkClose === 'function') window.tlMkClose(true);
      tlEvFormUid = null;
      tlEvFormScrollOnCloseUid = null;
      tlEvFormFromNote = false;
      tlEvFormColor = null;
      tlEvFormTarget = '';
      tlEvFormDirty = false;
      // 🆕 复位只读态：下一张窗体可能是主档可编辑行程，不能带着 disabled / 隐藏按钮进去。
      tlSetEventFormReadonly(false, '');
      // 定位核心（tlScrollToEventByUid）与便利贴菜单「滚动」共用，避免两份实现漂移。
      if ((backToNoteEvent || scrollAfterSave) && closingUid) {
        try { tlScrollToEventByUid(closingUid); }
        catch (e) { console.warn('[TodoList] 编辑窗体关闭后定位失败:', e); }
      }
    }

    // 📋 备注「＋ CheckBox」：开小窗输入，保存后以 `- [ ] 内容` 追加到备注末尾（多行＝每行一个 checkbox）
    // 两种模式：tlAddCheckTargetUid=null＝编辑表单模式（追加到 #tlEvFNotes，等表单保存）；
    //          非空＝列表模式（追加到该事件备注后**直接存档**：写缓冲＋落盘 calendar.md，2026-10-10 用户需求）
    let tlAddCheckTargetUid = null;
    let tlEditNoteCheckTarget = null;
    let tlEditBlockTarget = null; // { uid, start, end, type } — 通用「最小 MD 区块」编辑区间
    let tlAddCheckDirty = false;
    // 🆕 「group 启用（唯一小事件）」：只在「编辑内容区块」出现，默认不启用；原本已整组时预勾。
    //    单一 setter：开任何对话框／关窗都走它，避免勾选状态跨模式残留。
    let tlGroupWasOn = false;
    function tlSyncGroupUi(src, hide) {
      const row = document.getElementById('tlGroupRow');
      const box = document.getElementById('tlGroupEnable');
      const label = row && row.querySelector('span');
      // 三种模式都提供：block＝编辑内容区块／check＝编辑 CheckBox 子事件／add＝建立 CheckBox 项目
      const mode = tlEditBlockTarget ? 'block' : (tlEditNoteCheckTarget ? 'check' : 'add');
      const show = !hide;
      const type = mode === 'block' ? tlEditBlockTarget.type : '';
      // 代码块（或内含围栏）不适用：围栏行加标记会破坏 isFence 判定，围栏内标记又会原样显示
      // 🆕 例外：整段已是「块级 {gpX}…{/gpX} 群」时不逐行加标记，围栏完全安全 → 照常启用
      const isFenceGroup = (typeof tlGpFenceWrap === 'function') && !!tlGpFenceWrap(src);
      const enabled = show && (isFenceGroup || (!(mode === 'block' && type === 'code') && !tlHasCodeFence(src)));
      // add 是「还没写入的草稿」永遠不预勾；block/check 依开框原文侦测
      const detected = (mode === 'block' || mode === 'check') && enabled && tlIsWholeGpBlock(src);
      tlGroupWasOn = !!detected;
      if (row) {
        row.style.display = show ? '' : 'none';
        row.classList.toggle('is-disabled', !enabled);
      }
      if (label) label.textContent = enabled ? 'group 启用（唯一小事件）' : 'group 启用（代码块不适用）';
      if (box) {
        box.disabled = !enabled;
        box.checked = !!detected;
      }
      // 🆕 围栏名称输入：只在 group 启用勾选时显示，并回填既有 NAME
      tlShowGroupName(enabled && !!(box && box.checked && !box.disabled), src);
      return enabled;
    }
    function tlBindAddCheckDirty() {
      const ov = document.getElementById('tlAddCheckOverlay');
      if (!ov || ov.dataset.dirtyBound) return;
      ov.dataset.dirtyBound = '1';
      const markDirty = (e) => {
        if (e.target && e.target.matches && e.target.matches('input, textarea')) tlAddCheckDirty = true;
      };
      ov.addEventListener('input', markDirty);
      ov.addEventListener('change', markDirty);
      // 🆕 group 勾选切换：勾上→显示围栏名称输入并回填；取消→隐藏并清空
      const gpBox = document.getElementById('tlGroupEnable');
      if (gpBox) gpBox.onchange = () => {
        const on = !!(gpBox.checked && !gpBox.disabled);
        const i = document.getElementById('tlAddCheckInput');
        tlShowGroupName(on, i ? i.value : '');
      };
    }
    function tlBlockTypeName(type) {
      return ({ code: '代码块', table: '表格', heading: '标题', hr: '分隔线', quote: '引用', list: '列表', para: '段落', gp: '分组' })[type] || '区块';
    }
    // 🆕 编辑小圆点的悬停提示：只说「这一颗编辑的是哪一类内容」，不显示内容本身。
    //    文案是给使用者看的口径（2026-10-20 指定）：文本内容／表格内容／分隔线／checkbox 子事件…
    //    渲染只发生在这里一次，主窗体卡片与便利贴共用同一份 HTML，故双端自动一致。
    function tlEditUnitTip(type) {
      return ({
        para: '编辑文本内容', list: '编辑列表内容', table: '编辑表格内容',
        code: '编辑代码块', heading: '编辑标题', hr: '编辑分隔线', quote: '编辑引用内容',
        gp: '编辑整个分组（连续 {gp} 行）'
      })[type] || '编辑内容区块';
    }
    function tlOpenAddCheckDialog(uid) {
      // 🆕 表单模式（uid 空）＝从「备注 ＋CheckBox」进入；只读窗体不开放追加子事件。
      //    列表模式传 uid，走原有 ev.ro / tlEvFormReadOnly 判断，不受影响。
      if (!uid && tlEvFormReadOnly) return;
      tlAddCheckTargetUid = uid || null;
      tlEditNoteCheckTarget = null;
      tlEditBlockTarget = null;
      tlExitTableMode();   // 同一个浮层也用来做表格网格，进一般模式前一定复位
      const ov = document.getElementById('tlAddCheckOverlay');
      const inp = document.getElementById('tlAddCheckInput');
      tlBindAddCheckDirty();
      const copyButton = document.getElementById('tlCopyNoteCheckButton');
      if (ov) ov.onkeydown = null;
      if (copyButton) copyButton.style.display = 'none';
      document.querySelector('#tlAddCheckOverlay .tl-ev-form-title').textContent = '建立 CheckBox 项目';
      document.querySelector('#tlAddCheckOverlay .tl-ev-form-hint').innerHTML = '每行一个项目，保存后以 <code>- [ ] …</code> 形式追加到「备注」末尾；系统自动补上建立日标记 <code>[[cr:今天]]</code>';
      document.querySelector('#tlAddCheckOverlay .btn-primary').textContent = '加入备注';
      if (inp) inp.value = '';
      tlSyncGroupUi('');   // 🆕 「建立 CheckBox 项目」也提供 group 勾选（草稿，默认不启用）
      tlAddCheckDirty = false;
      if (inp) inp.rows = 4;
      if (ov) ov.style.display = 'flex';
      if (inp) setTimeout(() => inp.focus(), 0);
    }
    // 🆕 编辑子事件编辑框：自动把文本里「未标注的已知术语」包成 [[term]] / [[term:释文]] 标记。
    //   规则：① 已位于 [[...]] 内的字串不重复标注；② 多术语重叠时最长匹配优先；③ 仅标注未在 [[...]] 内的出现。
    //   字典来源＝tlCollectTerms()（全事件里出现过的 [[term...]] 术语名＋释文）。
    function tlAutoMarkTermsInText(text) {
      const terms = tlCollectTerms();
      const dict = (terms || [])
        .map((t) => ({ term: t.term, def: (t.def || '').trim() }))
        .filter((t) => t.term && t.term.length >= 2)
        .sort((a, b) => b.term.length - a.term.length);   // 长词优先
      if (!dict.length) return { text: String(text), count: 0 };
      const src = String(text);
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
      if (!cands.length) return { text: src, count: 0 };
      // 3) 最长优先 + 非重叠贪心
      cands.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
      const used = new Array(src.length).fill(false);
      const accepted = [];
      for (const c of cands) {
        let overlap = false;
        for (let i = c.start; i < c.end; i++) { if (used[i]) { overlap = true; break; } }
        if (overlap) continue;
        for (let i = c.start; i < c.end; i++) used[i] = true;
        accepted.push(c);
      }
      accepted.sort((a, b) => a.start - b.start);
      // 4) 重建文本
      let out = '', cursor = 0;
      for (const c of accepted) {
        out += src.slice(cursor, c.start);
        const marker = (c.def && c.def.indexOf(']]') === -1) ? ('[[' + c.term + ':' + c.def + ']]') : ('[[' + c.term + ']]');
        out += marker;
        cursor = c.end;
      }
      out += src.slice(cursor);
      return { text: out, count: accepted.length };
    }
    function tlAutoMarkTermsInEditBox() {
      const inp = document.getElementById('tlAddCheckInput');
      if (!inp) return;
      if (!inp.value.trim()) { showToast('编辑框为空，无可标示的内容', 'danger'); return; }
      const res = tlAutoMarkTermsInText(inp.value);
      if (!res.count) { showToast('没有发现可标示的未标注术语', 'info'); return; }
      inp.value = res.text;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      showToast('已自动标示 ' + res.count + ' 处术语（最长匹配优先，已标注不重复）', 'success');
    }
    function tlOpenEditNoteCheckDialog(event, uid, line) {
      if (event) { event.preventDefault(); event.stopPropagation(); }
      tlCalEvents = tlAllEvents(document.getElementById('taskText').value);
      const ev = tlCalEvents.find((item) => item.uid === uid);
      if (!ev) { showToast('找不到该条行程（内容可能已被修改）', 'danger'); return; }
      if (ev.ro) { showToast('此行程来自被包含的只读文件，不可修改', 'danger'); return; }
      const lines = String(ev.notes || '').split('\n');
      if (line < 0 || line >= lines.length) return;
      const match = lines[line].match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
      if (!match) { showToast('该子事件已被修改，请刷新后重试', 'danger'); return; }

      tlAddCheckTargetUid = null;
      tlEditNoteCheckTarget = { uid, line };
      tlEditBlockTarget = null;
      tlExitTableMode();   // 同上：子事件入口一律不用网格
      const ov = document.getElementById('tlAddCheckOverlay');
      const inp = document.getElementById('tlAddCheckInput');
      tlBindAddCheckDirty();
      const copyButton = document.getElementById('tlCopyNoteCheckButton');
      document.querySelector('#tlAddCheckOverlay .tl-ev-form-title').textContent = '编辑 CheckBox 子事件';
      document.querySelector('#tlAddCheckOverlay .tl-ev-form-hint').textContent = '只修改子事件文字；勾选状态会保留，日期标记（[[cr:…]] 建立日／[[dl:…]] 预计完成／[[cp:…]] 完成日，建立日会自动补在最前面）以原文显示可直接编辑；换行（shift+enter）＝拆成多个子事件（第一行保留本条的勾选状态）；清空内容并保存＝删除该子事件（会先确认）';
      document.querySelector('#tlAddCheckOverlay .btn-primary').textContent = '保存修改';
      if (copyButton) copyButton.style.display = '';
      if (ov) ov.onkeydown = (e) => {
        if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === 's' || e.key === 'S')) {
          e.preventDefault();
          e.stopPropagation();
          tlSaveAddCheckDialog();
          return;
        }
        // 🆕 只有下方「取消」按钮能关窗：Esc 一律不关闭（吃掉按键、挡住全局快捷键）
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
      };
      if (inp) {
        // 🆕 原文保真：编辑框显示原始文本（含 [[dl:…]]/[[cp:…]] 等 [[]] 符号），不剥离、不折叠空白；保存时直接写回
        inp.value = match[3];
        tlSyncGroupUi(match[3]);   // 🆕 编辑 CheckBox 子事件也提供 group 勾选；原文已带 {gp} 时预勾
        inp.rows = 2;
      }
      if (ov) ov.style.display = 'flex';
      if (inp) setTimeout(() => inp.focus(), 0);
    }
    // ── 🆕 表格网格编辑器（区块圆点 type==='table' 时启用）───────────────────────────
    //  引擎住在 md-table-grid.js（主窗体与便利贴共用同一份），这里只接「本窗体的节点＋配色」；
    //  改表格行为请改共用档，别在这里写第二套。
    //  网格只是 #tlAddCheckInput 的另一层视图：格子改动即时序列化回 textarea，
    //  落盘仍走 tlSaveAddCheckDialog 的「按区块 start..end 区间回写备注」，没有第二条存档分支。
    let tlTableGrid = null;
    function tlTableGridInstance() {
      if (tlTableGrid) return tlTableGrid;
      if (!window.MdTableGrid || !document.getElementById('tlTableGrid')) return null;
      const byId = (id) => document.getElementById(id);
      const box = document.querySelector('#tlAddCheckOverlay .tl-ev-form-box');
      tlTableGrid = window.MdTableGrid.createGrid({
        textarea: byId('tlAddCheckInput'),
        grid: byId('tlTableGrid'),
        scroll: byId('tlTableGridScroll'),
        controls: {
          rows: byId('tlTableRows'), cols: byId('tlTableCols'), build: byId('tlTableBuild'),
          addRow: byId('tlTableAddRow'), delRow: byId('tlTableDelRow'),
          addCol: byId('tlTableAddCol'), delCol: byId('tlTableDelCol'), toggle: byId('tlTableViewText')
        },
        setWide: (on) => { if (box) box.style.maxWidth = on ? '860px' : '440px'; },   // 440px 装不下宽表
        toast: showToast
        // ⌘S／Esc 这里不接：本浮层的快捷键已由 #tlAddCheckOverlay 的 onkeydown 统一处理
      });
      return tlTableGrid;
    }
    function tlBindTableButtons() { const g = tlTableGridInstance(); if (g) g.bind(); }
    function tlEnterTableMode(src) { const g = tlTableGridInstance(); if (!g) return false; g.bind(); return g.enter(src); }
    function tlExitTableMode() { if (tlTableGrid) tlTableGrid.exit(); }
    // 🆕 通用「最小 MD 区块」编辑对话框：编辑 notes 中 lines[start..end] 的 Markdown 原文。
    //   ⌘S 保存（不关闭，可继续编辑）· 关闭请按下方「取消」按钮；清空并保存＝删除该区块（需确认）。
    function tlOpenEditBlockDialog(event, uid, start, end, type) {
      if (event) { event.preventDefault(); event.stopPropagation(); }
      tlCalEvents = tlAllEvents(document.getElementById('taskText').value);
      const ev = tlCalEvents.find((x) => x.uid === uid);
      if (!ev) { showToast('找不到该条行程（内容可能已被修改）', 'danger'); return; }
      if (ev.ro) { showToast('此行程来自被包含的只读文件，不可修改', 'danger'); return; }
      const lines = String(ev.notes || '').split('\n');
      if (!(start >= 0 && end < lines.length && start <= end)) { showToast('该区块已被修改，请刷新后重试', 'danger'); return; }
      const src = lines.slice(start, end + 1).join('\n');

      tlAddCheckTargetUid = null;
      tlEditNoteCheckTarget = null;
      tlEditBlockTarget = { uid, start, end, type };
      const ov = document.getElementById('tlAddCheckOverlay');
      const inp = document.getElementById('tlAddCheckInput');
      tlBindAddCheckDirty();
      const copyButton = document.getElementById('tlCopyNoteCheckButton');
      document.querySelector('#tlAddCheckOverlay .tl-ev-form-title').textContent = '编辑内容区块（' + tlBlockTypeName(type) + '）';
      document.querySelector('#tlAddCheckOverlay .tl-ev-form-hint').textContent = '直接编辑此区块的 Markdown 原文；⌘S 保存（不关闭，可继续编辑）· 关闭请按下方「取消」按钮；清空并保存＝删除该区块（会先确认）';
      document.querySelector('#tlAddCheckOverlay .btn-primary').textContent = '保存修改';
      if (copyButton) copyButton.style.display = '';
      if (ov) ov.onkeydown = (e) => {
        if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === 's' || e.key === 'S')) {
          e.preventDefault(); e.stopPropagation(); tlSaveAddCheckDialog(); return;
        }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
      };
      if (inp) { inp.value = src; inp.rows = Math.min(18, Math.max(4, (end - start + 1) + 1)); }
      tlSyncGroupUi(src);   // 🆕 区块编辑才显示 group 勾选；原本已整组带 {gp} 时预勾
      tlAddCheckDirty = false;
      // 🆕 表格区块 → 进网格模式（解析失败仍留原文模式，不挡路）
      tlExitTableMode();
      let tableMode = false;
      if (type === 'table') { tlBindTableButtons(); tableMode = tlEnterTableMode(src); }
      if (tableMode) {
        document.querySelector('#tlAddCheckOverlay .tl-ev-form-title').textContent = '编辑表格内容';
        document.querySelector('#tlAddCheckOverlay .tl-ev-form-hint').textContent = '在格子里填内容即可；「＋行／＋列」增删，或填「行×列」按「建立空白表」重画一张；⌘S 保存（不关闭，可继续编辑）· 关闭请按下方「取消」按钮；需要手写 Markdown 时按「改 Markdown 原文」切换';
      }
      if (ov) ov.style.display = 'flex';
      if (inp && !tableMode) setTimeout(() => inp.focus(), 0);
      else { const first = document.querySelector('#tlTableGridScroll input'); if (first) setTimeout(() => first.focus(), 0); }
    }
    async function tlCopyNoteCheckText() {
      const inp = document.getElementById('tlAddCheckInput');
      if (!inp || !inp.value) { showToast('没有可复制的子事件内容', 'danger'); return; }
      try {
        if (!window.electronAPI || typeof window.electronAPI.writeTextToClipboard !== 'function') {
          throw new Error('剪贴板功能不可用');
        }
        const result = await window.electronAPI.writeTextToClipboard(inp.value);
        if (!result || result.success !== true) throw new Error((result && result.error) || '写入剪贴板失败');
        showToast('子事件内容已复制', 'success');
      } catch (error) {
        showToast('复制子事件失败：' + (error.message || error), 'danger');
      }
    }
    function tlCloseAddCheckDialog(force = false) {
      if (!force && tlAddCheckDirty) {
        showToast('编辑内容区块有未保存内容，请按「取消」退出，或先保存修改', 'danger');
        return false;
      }
      const ov = document.getElementById('tlAddCheckOverlay');
      if (ov) ov.style.display = 'none';
      tlAddCheckTargetUid = null;
      tlEditNoteCheckTarget = null;
      tlEditBlockTarget = null;
      tlAddCheckDirty = false;
      tlSyncGroupUi('', true);   // 🆕 关窗一律复位，下次开任何对话框都不会残留上次的勾选
      tlExitTableMode();   // 🆕 收掉网格模式，下次开一般对话框别残留
    }
    async function tlSaveAddCheckDialog() {
      const inp = document.getElementById('tlAddCheckInput');
      if (!inp) return;
      tlAddCheckDirty = false;
      if (tlEditBlockTarget) {
        const target = tlEditBlockTarget;
        // 🆕 group 启用：勾选时逐行补 {gp}（整块＝一个小事件）；原本整组却取消勾选＝拆组；其余原样
        const gpBox = document.getElementById('tlGroupEnable');
        const gpOn = !!(gpBox && gpBox.checked && !gpBox.disabled);
        let grouped = tlResolveGroupText(inp.value.replace(/\r\n/g, '\n'), gpOn, tlGroupWasOn);
        // 🆕 围栏名称：输入框手动改过（脏）才写回；未脏以 textarea 原文 NAME 为准，避免旧回填值覆写新 NAME
        if (gpOn) {
          const gnv = tlGroupNameValue();
          if (gnv !== tlGroupNameBaseline) grouped = tlApplyGroupNameToBlock(grouped, gnv);
        }
        const blockText = tlEnsureCrMarkersForCheckboxLines(grouped, tlFmtDateTime(new Date()));
        // 🆕 保存后输入框＋基线随保存后的文字回填，两个输入源保持一致
        if (gpOn) {
          const gni = document.getElementById('tlGroupName');
          if (gni) { gni.value = tlCurrentGpName(blockText); tlGroupNameBaseline = gni.value; }
        }
        tlCalEvents = tlAllEvents(document.getElementById('taskText').value);
        const ev = tlCalEvents.find((x) => x.uid === target.uid);
        if (!ev) { tlCloseAddCheckDialog(); showToast('找不到该条行程（内容可能已被修改）', 'danger'); return; }
        if (ev.ro) { tlCloseAddCheckDialog(); showToast('此行程来自被包含的只读文件，不可修改', 'danger'); return; }
        const lines = String(ev.notes || '').split('\n');
        if (!(target.start >= 0 && target.end < lines.length)) {
          tlCloseAddCheckDialog(); showToast('该区块已被修改，请重新打开后编辑', 'danger'); return;
        }
        const span = target.end - target.start + 1;
        if (!blockText.trim()) {
          if (!window.confirm('区块内容为空＝删除该区块。\n\n确定要删除吗？删除后将直接写回并存档，无法从本窗口恢复（可先按「复制」留存原文）。')) return;
          lines.splice(target.start, span);
          ev.notes = lines.join('\n');
          tlCloseAddCheckDialog();
          tlApplyEventsToBuffer();
          const savedDel = typeof saveTask === 'function' ? await saveTask(false) : false;
          showToast(savedDel ? '区块已删除并存档' : '区块已删除到行程缓冲，但尚未确认存档成功', savedDel ? 'success' : 'danger');
          return;
        }
        const newLines = blockText.split('\n');
        lines.splice(target.start, span, ...newLines);
        ev.notes = lines.join('\n');
        // 更新区间为新写入的区块，便于继续 ⌘S 覆写同一段
        tlEditBlockTarget = { uid: target.uid, start: target.start, end: target.start + newLines.length - 1, type: target.type };
        // 🆕 2026-11-08：group 启用已升级成块级 {gpX}…{/gpX}，编辑框同步显示真实底稿，
        //    避免继续编辑旧的行尾式原文时把块级群降级回去（直接赋值不触发 input，不会误标脏）。
        inp.value = blockText;
        tlApplyEventsToBuffer();
        const saved = typeof saveTask === 'function' ? await saveTask(false) : false;
        showToast(saved ? '区块已保存并存档' : '区块已写入行程缓冲，但尚未确认存档成功', saved ? 'success' : 'danger');
        return;
      }
      if (tlEditNoteCheckTarget) {
        const target = tlEditNoteCheckTarget;
        // 🆕 多行＝拆成多个子事件（与 ＋☐ 新增、便利贴端同一口径）：第一行继承原条目的勾选状态，
        //    其余每行成为同缩进的未完成子事件紧接其后；单行输入行为不变。
        const rows = inp.value.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
        // 🆕 内容清空＝删除该子事件：必须先经使用者确认（拒绝则留在编辑框，可先「复制」留存原文）
        if (!rows.length && !window.confirm('子事件内容为空＝删除该子事件。\n\n确定要删除吗？删除后将直接写回并存档，无法从本窗口恢复（可先按「复制」留存原文）。')) return;
        tlCalEvents = tlAllEvents(document.getElementById('taskText').value);
        const ev = tlCalEvents.find((item) => item.uid === target.uid);
        if (!ev) { tlCloseAddCheckDialog(); showToast('找不到该条行程（内容可能已被修改）', 'danger'); return; }
        if (ev.ro) { tlCloseAddCheckDialog(); showToast('此行程来自被包含的只读文件，不可修改', 'danger'); return; }
        const lines = String(ev.notes || '').split('\n');
        if (target.line < 0 || target.line >= lines.length) {
          tlCloseAddCheckDialog();
          showToast('该子事件已被修改，请重新打开后编辑', 'danger');
          return;
        }
        const match = lines[target.line].match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
        if (!match) {
          tlCloseAddCheckDialog();
          showToast('该子事件已被修改，请重新打开后编辑', 'danger');
          return;
        }
        if (!rows.length) {
          // 🆕 空内容＝删除：移除该行后写回并存档（上方 confirm 已获使用者同意）
          lines.splice(target.line, 1);
          ev.notes = lines.join('\n');
          tlCloseAddCheckDialog();
          tlApplyEventsToBuffer();
          const saved = typeof saveTask === 'function' ? await saveTask(false) : false;
          showToast(saved ? '子事件已删除并存档' : '子事件已删除到行程缓冲，但尚未确认存档成功', saved ? 'success' : 'danger');
          return;
        }
        // 🆕 原文保真：编辑框已是完整原文（含 [[]] 标记），保存时直接写回；并自动补建立日标记 [[cr:今天]]
        //    （已含 cr 则不動＝保留原始建立日、不重複補；若含 dl/cp 則 cr 排在最前）
        const todayCr = tlFmtDateTime(new Date());
        const rawMd = rows.map((l, i) => match[1] + '- [' + (i === 0 ? match[2] : ' ') + '] ' + l).join('\n');
        const mdText = tlGroupMd(rawMd, todayCr, () => rows.map((l, i) => match[1] + '- [' + (i === 0 ? match[2] : ' ') + '] ' + tlEnsureCrMarker(l, todayCr)).join('\n'));
        const newLines = mdText.split('\n');
        lines.splice(target.line, 1, ...newLines);
        ev.notes = lines.join('\n');
        tlCloseAddCheckDialog();
        tlApplyEventsToBuffer();
        const saved = typeof saveTask === 'function' ? await saveTask(false) : false;
        const doneMsg = rows.length > 1 ? ('已拆成 ' + rows.length + ' 项子事件并存档') : '子事件已修改并存档';
        showToast(saved ? doneMsg : '子事件已修改到行程缓冲，但尚未确认存档成功', saved ? 'success' : 'danger');
        return;
      }
      const lines = inp.value.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter((l) => l.length);
      if (!lines.length) { tlCloseAddCheckDialog(); return; }
      const todayCr = tlFmtDateTime(new Date());  // 新增子事件：自動補建立日標記 [[cr:今天 HH:mm]]（已含則不重複補）
      const rawMd = lines.map((l) => '- [ ] ' + l).join('\n');
      const md = tlGroupMd(rawMd, todayCr, () => lines.map((l) => '- [ ] ' + tlEnsureCrMarker(l, todayCr)).join('\n'), true);
      // 列表模式：追加到目标事件备注，并直接存档（写缓冲 + saveTask 落盘），无需打开编辑表单
      if (tlAddCheckTargetUid) {
        const uid = tlAddCheckTargetUid;
        tlCloseAddCheckDialog(); // 先清 target 再走异步/重绘，避免残留
        tlCalEvents = tlAllEvents(document.getElementById('taskText').value);
        const ev = tlCalEvents.find((x) => x.uid === uid);
        if (!ev) { showToast('找不到该条行程（内容可能已被修改）', 'danger'); return; }
        if (ev.ro) { showToast('此行程来自被包含的只读文件，不可修改', 'danger'); return; }
        ev.notes = (ev.notes ? String(ev.notes).replace(/\s*$/, '') + '\n' : '') + md + '\n';
        tlApplyEventsToBuffer();
        if (typeof saveTask === 'function') saveTask(false); // 直接存档：写回 calendar.md
        showToast('已在备注末尾加入 CheckBox 并存档', 'success');
        return;
      }
      // 编辑表单模式：追加到表单备注 textarea（原行为，随表单保存一起写入）
      const notes = document.getElementById('tlEvFNotes');
      if (!notes) return;
      const cur = notes.value || '';
      notes.value = (cur ? cur.replace(/\s*$/, '') + '\n' : '') + md + '\n';
      tlCloseAddCheckDialog();
    }

    async function tlSaveEventForm(closeAfterSave = true) {
      // 🆕 只读窗体硬守卫：按钮虽已隐藏，仍挡住 onclick 直呼 / 快捷键等旁路，绝不写回任何档案。
      if (tlEvFormReadOnly) return;
      const title = document.getElementById('tlEvFTitle').value.trim();
      let date = document.getElementById('tlEvFDate').value;
      let endDate = document.getElementById('tlEvFEndDate').value;
      if (!title) { alert('请输入标题'); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { alert('请选择日期'); return; }
      // 跨天：结束日早于起始日则互换；等于起始日视为单日（清空 endDate）
      if (endDate && endDate < date) { const tmp = date; date = endDate; endDate = tmp; }
      if (endDate === date) endDate = '';
      const allDay = document.getElementById('tlEvFAllday').checked;
      const ev = {
        uid: tlEvFormUid || tlGenId(),
        title, date, endDate: endDate || '', allDay,
        spanDisplay: document.getElementById('tlEvFSpanDisplay').value,
        done: document.getElementById('tlEvFDone').checked,
        startTime: allDay ? '' : document.getElementById('tlEvFStart').value,
        endTime: allDay ? '' : document.getElementById('tlEvFEnd').value,
        location: document.getElementById('tlEvFLocation').value.trim(),
        color: tlEvFormColor || TL_CAL_COLORS[0],
        // 🆕 桌面便利贴 instance 数（0 = 不显示为便利贴）
        sticky: Math.max(0, parseInt(document.getElementById('tlEvFSticky').value, 10) || 0),
        tags: tlEvFormTags.slice(),
        notes: tlEnsureCrMarkersForUnits(document.getElementById('tlEvFNotes').value.replace(/\r\n/g, '\n'), tlFmtDateTime(new Date())),
        todoIds: tlEvFormTodoIds.slice()
      };
      // ===== 重複事件：依表單寫回欄位（未勾選則清空，序列化降回 ## EVENT）=====
      if (document.getElementById('tlEvFRepeatOn').checked) {
        const rMode = document.getElementById('tlEvFRepeatMode').value;
        const interval = Math.max(1, parseInt(document.getElementById('tlEvFRepeatInterval').value, 10) || 1);
        ev.repeatMode = rMode;
        ev.repeatInterval = String(interval);
        if (rMode === 'weekly') {
          ev.repeatWeekDay = tlGetRepeatWeekDays();
          ev.repeatMonthDay = '';
          ev.repeatYearMonthDay = '';
        } else if (rMode === 'monthly') {
          ev.repeatWeekDay = [];
          const md = parseInt(document.getElementById('tlEvFMonthDay').value, 10);
          ev.repeatMonthDay = (md >= 1 && md <= 31) ? String(md) : '';
          ev.repeatYearMonthDay = '';
        } else if (rMode === 'yearly') {
          ev.repeatWeekDay = [];
          ev.repeatMonthDay = '';
          ev.repeatYearMonthDay = tlNormalizeYmd(document.getElementById('tlEvFYearMonthDay').value);
        } else {
          ev.repeatWeekDay = [];
          ev.repeatMonthDay = '';
          ev.repeatYearMonthDay = '';
        }
        const endType = document.getElementById('tlEvFRepeatEndType').value;
        ev.repeatEndType = endType;
        ev.repeatEndValue = endType === 'never' ? '' : document.getElementById('tlEvFRepeatEndValue').value.trim();
        const exRaw = document.getElementById('tlEvFRepeatExclude').value;
        ev.repeatExcludeDates = exRaw.split(',').map((x) => x.trim()).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
      } else {
        ev.repeatMode = '';
        ev.repeatInterval = '';
        ev.repeatWeekDay = [];
        ev.repeatMonthDay = '';
        ev.repeatYearMonthDay = '';
        ev.repeatEndType = 'never';
        ev.repeatEndValue = '';
        ev.repeatExcludeDates = [];
      }
      // 🆕 写入目标＝INCLUDE 来源档：直接追加落盘，**绝不进缓冲**（缓冲代表的就是 calendar.md）。
      //    必须放在下面 `tlCalEvents = tlAllEvents(...)` upsert 之前 return，否则新事件会被顺手写进主文件。
      if (!tlEvFormUid && tlEvFormTarget) {
        const target = tlEvFormTarget;
        let r = null;
        try {
          r = await tlAppendEventToIncludeFile(target, ev);
        } catch (err) {
          // 本函数已改成 async：任何漏网的异常都必须在这里收口，否则变成 unhandled rejection、表单停在半开半关
          showToast('写入 ' + target + ' 失败：' + ((err && err.message) || err), 'danger');
          return;
        }
        if (!r || !r.ok) { showToast((r && r.error) || '写入 ' + target + ' 失败', 'danger'); return; }
        tlEvFormScrollOnCloseUid = ev.uid;
        // 立即重载 INCLUDE（合并新行程 → 重绘 + 重算便利贴集合）：新便利贴会经 sticky-note-sync 自动出现
        await tlKickIncludeRefresh();
        if (closeAfterSave) { tlEvFormDirty = false; tlCloseEventForm(true); }
        tlFlashIncludedEvent(target, ev);
        showToast('已新建行程到 ' + target + '（直接落盘，无需再按「保存」）', 'success');
        return;
      }
      // 以当前编辑内容为准重新解析（保留用户手改过的其它条目），再 upsert
      tlCalEvents = tlAllEvents(document.getElementById('taskText').value);
      const i = tlCalEvents.findIndex((x) => x.uid === ev.uid);
      if (i >= 0) tlCalEvents[i] = ev; else tlCalEvents.push(ev);
      // 写入后返回列表：不设滚动锚点（pending 保持 false）→ tlRenderList 走「保留原 scrollTop」分支，原地不动
      tlApplyEventsToBuffer();
      // 关键修复（新增行程重复建档）：uid 不落盘——解析时按文件位置临时生成 'evp'+idx，
      // 首次保存生成的新 uid 在下一次重新解析后必然失配 → 又 push 一条。
      // 因此写缓冲后必须重新解析，把表单「重新指向上一条已落盘事件」（＝模拟你点「编辑」按钮），
      // 使后续 Cmd+S / 写入编辑内容 走「更新同一条」而非再建档。
      // 匹配用「内容指纹 + 排序位置」双重定位，不依赖脆弱的长度相等（真实文件含 HOLIDAY/DIARY/TAGS/INCLUDE 时计数易错位）。
      try {
        const reparsed = tlParseEvents(document.getElementById('taskText').value);
        const sortedMain = tlSorted(tlCalEvents.filter((e) => !e.ro).slice());
        // 与序列化一致的内容指纹（忽略 uid，专盯会写进文件的字段）
        const sig = (e) => [e.title, e.date, e.allDay, e.startTime, e.endTime, e.location, e.color, (e.notes || ''), JSON.stringify(e.tags || [])].join('');
        const want = sig(ev);
        const k = sortedMain.indexOf(ev); // 本事件在「序列化顺序」中的位置（＝文件顺序，与 reparsed 对齐）
        // 优先：同位置且同签名（最精确，可避开同名/同内容重复事件）；否则回退到任一同签名事件（至少不再新增）
        if (k >= 0 && reparsed[k] && sig(reparsed[k]) === want) tlEvFormUid = reparsed[k].uid;
        else {
          const m = reparsed.find((r) => sig(r) === want);
          if (m) tlEvFormUid = m.uid;
        }
      } catch (e) { /* 记回失败不影响本次保存 */ }
      tlEvFormScrollOnCloseUid = tlEvFormUid;
      if (closeAfterSave) { tlEvFormDirty = false; tlCloseEventForm(true); }
      showToast(closeAfterSave
        ? '已写入编辑内容，按「保存」写回 calendar.md'
        : '已写入编辑内容，可继续编辑（按「保存」写回 calendar.md）', 'success');
    }

    function tlDeleteEvent(uid) {
      tlCalEvents = tlAllEvents(document.getElementById('taskText').value);
      const ev = tlCalEvents.find((x) => x.uid === uid);
      if (!ev) { showToast('找不到该条行程（内容可能已被修改）', 'danger'); return; }
      if (ev.ro) { showToast('此行程来自被包含的只读文件，不可删除', 'danger'); return; }
      if (!confirm('确定删除行程「' + ev.title + '」（' + ev.date + '）吗？\n\n写入后按「保存」才会真正写回文件。')) return;
      tlCalEvents = tlCalEvents.filter((x) => x.uid !== uid);
      tlApplyEventsToBuffer();
      showToast('已删除「' + ev.title + '」，按「保存」写回文件', 'success');
    }

    function tlDeleteFromForm() {
      if (tlEvFormReadOnly) return;   // 🆕 只读窗体：删除按钮已隐藏，这里再挡一次旁路呼叫
      if (!tlEvFormUid) return;
      const uid = tlEvFormUid;
      tlEvFormUid = null;                 // 🆕 删除前先清 uid，使 tlCloseEventForm 即使来自便利贴也不做定位（删除后该事件已不在，滚动无意义）
      tlCloseEventForm(true);
      tlDeleteEvent(uid);
    }

    // ===== ## DIARY 新增/编辑/删除（写回 taskText 缓冲，按「保存」落盘）=====
    let tlDiaryFormDate = null;
    let tlDiaryFormReadonly = false;
    function tlOpenDiaryForm(date) {
      if (!TL_DIARY_FEATURE_ENABLED) return;
      tlHideTip();
      if (!isCalendarMdDoc()) return;
      tlCalDiaries = tlParseDiaries(document.getElementById('taskText').value);
      // 📎 只读日记：主文件无此日期、但 include 里有 → 只读查看（字段只读，隐藏保存/删除，可看不可改）
      const own = tlCalDiaries.find((x) => x.date === date);
      const roD = own ? null : (tlIncludedDiaries || []).find((d) => d.date === date);
      const isRo = !!roD;
      const d = isRo ? roD : own;
      tlDiaryFormDate = date;
      document.getElementById('tlDiaryFTitle').value = d ? d.title : '';
      document.getElementById('tlDiaryFDate').textContent = date;
      document.getElementById('tlDiaryFMood').value = d ? (d.mood || '') : '';
      document.getElementById('tlDiaryFTags').value = d ? (d.tags || []).map(tlTagName).join(', ') : '';
      document.getElementById('tlDiaryFWeather').value = d ? (d.weather || '') : '';
      document.getElementById('tlDiaryFContent').value = d ? (d.content || '') : '';
      document.getElementById('tlDiaryFRemark').value = d ? (d.remark || '') : '';
      tlSetDiaryFormReadonly(isRo);
      tlDiaryFormReadonly = isRo;
      document.getElementById('tlDiaryFormDelete').style.display = (d && !isRo) ? '' : 'none';
      document.getElementById('tlDiaryFormOverlay').style.display = 'flex';
      if (!isRo) document.getElementById('tlDiaryFContent').focus();
    }
    function tlSetDiaryFormReadonly(ro) {
      ['tlDiaryFTitle', 'tlDiaryFMood', 'tlDiaryFWeather', 'tlDiaryFTags', 'tlDiaryFContent', 'tlDiaryFRemark'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.readOnly = !!ro;
      });
      const t = document.getElementById('tlDiaryFormTitleText');
      if (t) t.textContent = ro ? '查看日记（只读）' : '写日记';
      const save = document.getElementById('tlDiaryFormSave');
      if (save) save.style.display = ro ? 'none' : '';
      const hint = document.getElementById('tlDiaryFormHint');
      if (hint) hint.textContent = ro ? '此日记来自被包含的只读文件，仅供查看' : '写入后按编辑器「保存」，把改动写回 calendar.md';
    }
    function tlCloseDiaryForm() {
      const ov = document.getElementById('tlDiaryFormOverlay');
      if (ov) ov.style.display = 'none';
      tlDiaryFormDate = null;
      tlDiaryFormReadonly = false;
      // 恢复「合并」状态（含 include 的只读日记）：tlOpenDiaryForm 曾把 tlCalDiaries 重置为仅主文件，
      // 若不恢复，关闭表单后日记图标 tooltip / 日期标记会因找不到 include 日记而失效（用户实测）。
      if (isCalendarMdDoc()) {
        const ta = document.getElementById('taskText');
        if (ta) tlCalDiaries = tlAllDiaries(ta.value);
      }
    }
    function tlSaveDiaryForm() {
      if (tlDiaryFormReadonly) return;
      const date = tlDiaryFormDate;
      if (!date) return;
      const title = document.getElementById('tlDiaryFTitle').value.trim();
      if (!title) { alert('请输入日记标题'); return; }
      const tags = document.getElementById('tlDiaryFTags').value.split(/[,，]/).map((t) => t.trim()).filter(Boolean).map((nm) => ({ name: nm, cat: '' }));
      const diary = {
        date,
        title,
        mood: document.getElementById('tlDiaryFMood').value.trim(),
        tags,
        weather: document.getElementById('tlDiaryFWeather').value.trim(),
        content: document.getElementById('tlDiaryFContent').value.replace(/\r\n/g, '\n'),
        remark: document.getElementById('tlDiaryFRemark').value.trim()
      };
      tlCalDiaries = tlParseDiaries(document.getElementById('taskText').value);
      const i = tlCalDiaries.findIndex((x) => x.date === date);
      if (i >= 0) tlCalDiaries[i] = diary; else tlCalDiaries.push(diary);
      tlApplyDiariesToBuffer();
      tlCloseDiaryForm();
      showToast('已写入日记，按「保存」写回 calendar.md', 'success');
    }
    // 删除日记的「唯一收口」：确认 → 从缓冲重解析 → 剔除该日 → 序列化写回（按「保存」才落盘）。
    // 表单内删除与列表条目删除共用；返回是否真的删了（日记表单据此决定要不要关窗）。
    function tlRemoveDiary(date) {
      const d = tlDiaryOnDate(date);
      if (!d) return false;
      if (d.ro) { showToast('此日记来自被包含的只读文件，不可删除', 'danger'); return false; }
      if (!confirm('确定删除 ' + date + ' 的日记「' + d.title + '」吗？\n\n按「保存」才会真正写回文件。')) return false;
      tlCalDiaries = tlParseDiaries(document.getElementById('taskText').value);
      tlCalDiaries = tlCalDiaries.filter((x) => x.date !== date);
      tlApplyDiariesToBuffer();
      showToast('已删除日记，按「保存」写回文件', 'success');
      return true;
    }
    function tlDeleteDiary() {
      if (tlDiaryFormReadonly) return;
      const date = tlDiaryFormDate;
      if (!date) return;
      if (!tlDiaryOnDate(date)) { tlCloseDiaryForm(); return; }
      if (tlRemoveDiary(date)) tlCloseDiaryForm();
    }
    // 「只显示日记」列表条目上的删除按钮（不经日记表单，直接按日期删）
    function tlDeleteDiaryByDate(date) {
      if (!date || !tlDiaryOnDate(date)) return;
      tlRemoveDiary(date);
    }
    // 序列化整份 calendar.md（events + holidays + diaries）写回 taskText：从当前缓冲重解析 events/holidays，
    // 再以最新 tlCalDiaries 覆盖日记段，避免保存日记时把用户手写的事件/假日覆盖掉。
    function tlApplyDiariesToBuffer() {
      const ta = document.getElementById('taskText');
      const events = tlParseEvents(ta.value);
      const holidays = tlParseHolidays(ta.value);
      tlCalEvents = events;
      tlCalHolidays = holidays;
      // 📎 重画后保留 ## TAGS / ## INCLUDE（避免父阶标签、Include 勾选被清掉）
      ta.value = tlPreserveMetaBlocks(ta.value, tlCalendarToMarkdown(events, holidays, tlCalDiaries.filter((d) => !d.ro)));
      if (typeof autoGrowTextarea === 'function') autoGrowTextarea(ta);
      if (typeof markCurrentTabDirty === 'function') markCurrentTabDirty();
      tlRenderEventsContent();
    }

    // 清单上的「完成」勾选框：切换 done → 序列化写回 taskText 缓冲（按「保存」才落盘）
    //   el＝触发本次变更的勾选框（只读/找不到时要把 DOM 状态拨回去，否则画面会「假装」勾上了）
    function tlToggleDone(uid, done, el) {
      tlCalEvents = tlAllEvents(document.getElementById('taskText').value);
      const ev = tlCalEvents.find((x) => x.uid === uid);
      if (!ev) { if (el) el.checked = false; showToast('找不到该条行程（内容可能已被修改）', 'danger'); return; }
      // 📎 只读（INCLUDE 外部档）行程：不该改完成状态（只读档渲染时已 disabled，这里再兜一层）
      if (ev.ro) { if (el) el.checked = !!ev.done; showToast('此行程来自被包含的只读文件，不可修改完成状态', 'danger'); return; }
      ev.done = !!done;
      tlApplyEventsToBuffer(); // 内部会重绘行程视图
      showToast(ev.done ? '已标记完成，按「保存」写回 calendar.md' : '已取消完成，按「保存」写回 calendar.md', 'success');
    }

    // 備註 checkbox 行：確保帶有 [[cr:建立日期]] 標記（不存在才補 today；已有則不動，避免重複／改到原始建立日）。
    // 建立日期一律排在最前：若正文已有 [[dl:…]]/[[cp:…]] 則插到它們前面；否則補在行尾。純函數，不改入參。
    function tlEnsureCrMarker(body, todayStr) {
      if (/\[\[cr:\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?\]\]/.test(body)) return body;  // 已有建立日：保留原值、不重複補
      const cr = '[[cr:' + todayStr + ']]';
      const trimmed = body.replace(/\s+$/, '');
      if (!trimmed.trim()) return cr;  // 空正文：直接給建立日標記（不帶前導空白）
      const m = body.match(/\[\[(dl|cp):\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?\]\]/);
      if (m && typeof m.index === 'number') {
        return body.slice(0, m.index).replace(/\s+$/, '') + ' ' + cr + ' ' + body.slice(m.index);
      }
      return trimmed + ' ' + cr;
    }
    // 備註 checkbox 行勾選互換 + dl/cp/cr 標記維護（純函數，不改入參；便於單測）：newDone=true 勾選、false 取消；todayStr 為 YYYY-MM-DD
    function tlNoteCheckTransform(line, newDone, todayStr) {
      const m = line.match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
      if (!m) return line;
      let body = m[3] || '';
      if (newDone) {
        // 勾選：先把裸日期 [[YYYY-MM-DD]] 歸一為 [[dl:YYYY-MM-DD]]
        body = body.replace(/\[\[(\d{4}-\d{2}-\d{2})\]\]/g, '[[dl:$1]]');
        // 勾選一律補 [[cp:今天]]（無論有無 dl；已有 cp 則不重複）
        if (!/\[\[cp:\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?\]\]/.test(body)) {
          body = body.replace(/\s+$/, '') + ' [[cp:' + todayStr + ']]';
        }
      } else {
        // 取消勾選：移除 cp 塊（保留 dl）
        body = body.replace(/\s*\[\[cp:\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?\]\]/g, '');
      }
      return m[1] + '- [' + (newDone ? 'x' : ' ') + '] ' + tlEnsureCrMarker(body, todayStr);
    }
    // 備註裡的 Markdown checkbox 勾選/取消：定位 ev.notes 的對應行，互換 - [ ] ↔ - [x]，序列化寫回 taskText（按「保存」才落盤）
    function tlToggleNoteCheck(e, uid, line) {
      if (e) { e.stopPropagation(); e.preventDefault(); } // 阻止冒泡到 .ev-block 的 onclick 打開編輯表單
      tlCalEvents = tlAllEvents(document.getElementById('taskText').value);
      const ev = tlCalEvents.find((x) => x.uid === uid);
      if (!ev) { showToast('找不到该条行程（内容可能已被修改）', 'danger'); return; }
      if (ev.ro) { showToast('此行程来自被包含的只读文件，不可勾选', 'danger'); return; }
      const lines = String(ev.notes || '').split('\n');
      if (line < 0 || line >= lines.length) return;
      const m = lines[line].match(/^(\s*)-\s+\[([ xX])\]\s?(.*)$/);
      if (!m) return; // 該行已被用戶改得不再是 checkbox，跳過以免破壞原文
      const wasDone = m[2] !== ' ';
      lines[line] = tlNoteCheckTransform(lines[line], !wasDone, tlFmtDateTime(new Date()));
      ev.notes = lines.join('\n');
      tlApplyEventsToBuffer(); // 序列化 + 標髒 + 重繪（多天事件多列自動同步）
      showToast(wasDone ? '已取消勾选，按「保存」写回 calendar.md' : '已勾选，按「保存」写回 calendar.md', 'success');
    }
    function tlCalCheckKey(e, uid, line) {
      if (e && (e.key === ' ' || e.key === 'Spacebar' || e.key === 'Enter')) {
        e.preventDefault();
        tlToggleNoteCheck(e, uid, line);
      }
    }

    // 序列化整份 calendar.md 写回 taskText（不动 editSnapshot → 未保存检测自动判定为脏，「保存」亮起）
    // 📎 事件/日记保存会把整份 calendar.md 重画（tlCalendarToMarkdown 只产 EVENT/HOLIDAY/DIARY），
    // 必须把原本的 ## TAGS / ## INCLUDE 元數據块保留下来，否则按「保存」落盘会把这两个块清掉。
    // 从 original 抽出这两个块（含内容，直到下一个 ## 标题或文末），重新贴回 newMd 末尾。
    function tlPreserveMetaBlocks(original, newMd) {
      const kept = [];
      ['TAGS', 'INCLUDE'].forEach((name) => {
        const idx = String(original || '').search(new RegExp('^##[ \\t]*' + name + '[ \\t]*$', 'm'));
        if (idx < 0) return;
        const after = String(original).slice(idx);
        const next = after.search(/\n##[ \t]/m);
        const end = next >= 0 ? idx + next : String(original).length;
        kept.push(String(original).slice(idx, end).replace(/\s+$/, ''));
      });
      if (!kept.length) return newMd;
      return String(newMd).replace(/\s*$/, '') + '\n\n' + kept.join('\n\n') + '\n';
    }
    function tlApplyEventsToBuffer(opts) {
      const ta = document.getElementById('taskText');
      // ⚠️ 从当前缓冲重新解析 holiday / diary，避免保存事件时把用户手写的 ## HOLIDAY / ## DIARY 整体覆盖掉（事件序列化器会重画整份文件）
      const holidays = tlParseHolidays(ta.value);
      const diaries = tlParseDiaries(ta.value);
      tlCalHolidays = holidays;
      tlCalDiaries = [];
      // 📎 重画后保留 ## TAGS / ## INCLUDE（避免父阶标签、Include 勾选被清掉）
      ta.value = tlPreserveMetaBlocks(ta.value, tlCalendarToMarkdown(tlCalEvents.filter((e) => !e.ro), holidays, diaries));
      // 🆕 2026-12-19 方案A：便利贴编辑回写走 saveTask 时，主窗在后台、用户看不到重绘。
      //    skipRender 时只保留「序列化写回缓冲」这一步（saveTask 落盘的数据源），
      //    跳过 4 项后台 DOM / 广播操作，避免每次回写都同步重建整张事件列表（实测 ~6s）。
      //    补绘由调用方在回包后统一调度（tlScheduleStickyRerender），两次落盘合并一次。
      if (opts && opts.skipRender) return;
      if (typeof autoGrowTextarea === 'function') autoGrowTextarea(ta);
      if (typeof markCurrentTabDirty === 'function') markCurrentTabDirty();
      tlRenderEventsContent();
      if (typeof tlUpdateStickyBadge === 'function') tlUpdateStickyBadge();
      if (typeof tlPushStickyRefreshes === 'function') tlPushStickyRefreshes();
    }

    // ===== 🖱 悬停行程事件 → 放大提示框（更大字体显示事件内容） =====
    let tlTipEl = null, tlTipUid = null;
    function tlGetTipEl() {
      if (!tlTipEl) {
        tlTipEl = document.createElement('div');
        tlTipEl.className = 'ev-tip';
        tlTipEl.setAttribute('role', 'tooltip');
        tlTipEl.style.display = 'none';
        document.body.appendChild(tlTipEl);
      }
      return tlTipEl;
    }
    // occDate＝該列所屬「出現日」：跨天行程要標 (第幾天/共幾天)，與列表行/月格 chip 同款
    function tlTipHtml(ev, occDate) {
      const multi = tlIsMultiDay(ev);
      let when;
      if (tlIsSpanToday(ev)) when = TL_SPAN_TODAY_TEXT;   // 显示在今天：不显示真实日期区间
      else if (multi) when = ev.allDay
        ? (tlRangeLabel(ev.date, ev.endDate) + ' · 共' + tlSpanDays(ev.date, ev.endDate) + '天')
        : tlRangeLabel(ev.date, ev.endDate, ev.startTime, ev.endTime);
      else when = ev.allDay ? '全天' : ((ev.startTime || '') + (ev.endTime ? '-' + ev.endTime : ''));
      const tags = (ev.tags && ev.tags.length) ? '<div class="ev-tip-tags">' + ev.tags.map((t) => '<span class="ev-tag-view" data-tag="' + tlEscapeHtml(tlTagName(t)) + '">' + tlEscapeHtml(tlTagLabel(t)) + '</span>').join('') + '</div>' : '';
      const loc = ev.location ? '\ud83d\udccd ' + tlEscapeHtml(ev.location) : '';
      const notes = ev.notes ? '<div class="ev-tip-notes">' + tlRenderNotes(ev.notes, null) + '</div>' : '';
      const links = tlEventTodoLinks(ev);
      return '<div class="ev-tip-title">' + tlRepeatIcon(ev) + tlRenderInlineMarkdown(ev.title) + tlSpanDaySuffix(ev, occDate) + (ev.done ? ' <span class="ev-tip-done">\u2713</span>' : '') + '</div>' +
        '<div class="ev-tip-meta">' + tlEscapeHtml(when) + (loc ? ' · ' + loc : '') + '</div>' + tags + links + notes;
    }
    function tlShowTip(uid, occDate, x, y) {
      const ev = tlCalEvents.find((e) => e.uid === uid);
      if (!ev) return;
      const tip = tlGetTipEl();
      // ⚠️ 跨天行程同一 uid 会出现在多天 → 缓存 key 必须带上 occDate，否则在「第1天」悬停后切到「第3天」仍显示 (1/7)
      const key = uid + '@' + (occDate || '');
      if (tlTipUid !== key) { tip.innerHTML = tlTipHtml(ev, occDate); tlTipUid = key; }
      tip.style.display = 'block';
      // 定位：跟随光标，越界则翻转到另一侧（避免超出视口）
      const r = tip.getBoundingClientRect();
      let left = x + 16, top = y + 16;
      if (left + r.width > window.innerWidth - 8) left = Math.max(8, x - r.width - 16);
      if (top + r.height > window.innerHeight - 8) top = Math.max(8, y - r.height - 16);
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    }
    function tlHideTip() { if (tlTipEl) { tlTipEl.style.display = 'none'; tlTipUid = null; } }

    // 🆕 年视图日期格悬停：显示当天所有日程的富文本 tips（同表身列表 hover 的 tlTipHtml 样式）
    function tlShowDayTip(ds, uids, x, y) {
      const tip = tlGetTipEl();
      let html = '';
      if (uids && uids.length) {
        for (const uid of uids) {
          const ev = tlCalEvents.find((e) => e.uid === uid);
          if (!ev) continue;
          html += '<div class="ev-tip-day-item">' + tlTipHtml(ev, ds) + '</div>';
        }
      }
      const hols = tlHolidaysOnDay(ds);
      if (hols.length) {
        html += '<div class="ev-tip-day-hols">';
        for (const h of hols) {
          const region = tlHolidayRegionMeta(h.region);
          html += '<div class="ev-tip-day-hol"><span class="dot" style="background:' + tlEscapeHtml(region.color) + '"></span>' + tlEscapeHtml(h.title) + '</div>';
        }
        html += '</div>';
      }
      if (!html) { tip.style.display = 'none'; tlTipUid = null; return; }
      // 按日期缓存：同一天重复 mousemove 不重建 innerHTML（避免闪烁），仅重新定位
      const key = 'day:' + ds;
      if (tlTipUid !== key) { tip.innerHTML = html; tlTipUid = key; }
      tip.style.display = 'block';
      const r = tip.getBoundingClientRect();
      let left = x + 16, top = y + 16;
      if (left + r.width > window.innerWidth - 8) left = Math.max(8, x - r.width - 16);
      if (top + r.height > window.innerHeight - 8) top = Math.max(8, y - r.height - 16);
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    }
    function tlShowYearDayTip(el, e) {
      const ds = el.getAttribute('data-date');
      const uids = (el.getAttribute('data-ev-uids') || '').split(',').filter(Boolean);
      if (!ds) return;
      tlShowDayTip(ds, uids, e.clientX, e.clientY);
    }

    // ===== 📓 悬停日记图标 → 放大提示框（复用 .ev-tip 结构，仅当天有日记时显示） =====
    function tlDiaryTipHtml(d) {
      const meta = [d.date, d.mood, d.weather].filter(Boolean).join(' · ');
      const tags = (d.tags && d.tags.length) ? '<div class="ev-tip-tags">' + d.tags.map((t) => '<span class="ev-tag-view" data-tag="' + tlEscapeHtml(tlTagName(t)) + '">' + tlEscapeHtml(tlTagLabel(t)) + '</span>').join('') + '</div>' : '';
      const body = d.content ? '<div class="ev-tip-notes">' + tlDiaryBody(d.content) + '</div>' : '';
      const remark = d.remark ? '<div class="ev-tip-meta" style="margin-top:6px;">备注：' + tlRenderInlineMarkdown(d.remark) + '</div>' : '';
      return '<div class="ev-tip-title">\ud83d\udcd5 ' + tlRenderInlineMarkdown(d.title || '日记') + '</div>' +
        (meta ? '<div class="ev-tip-meta">' + tlEscapeHtml(meta) + '</div>' : '') + tags + body + remark;
    }
    function tlShowDiaryTip(date, x, y) {
      const d = tlDiaryOnDate(date);
      if (!d) return;
      const tip = tlGetTipEl();
      const key = 'diary:' + date;
      if (tlTipUid !== key) { tip.innerHTML = tlDiaryTipHtml(d); tlTipUid = key; }
      tip.style.display = 'block';
      const r = tip.getBoundingClientRect();
      let left = x + 16, top = y + 16;
      if (left + r.width > window.innerWidth - 8) left = Math.max(8, x - r.width - 16);
      if (top + r.height > window.innerHeight - 8) top = Math.max(8, y - r.height - 16);
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    }

    // ===== 📅 農民曆 / 老黃曆取數（lunar-javascript，繁體）=====
    // 以 <script> 載入的 window.Solar / window.Lunar 為資料源；Map 快取避免重複計算。
    const tlAlmanacCache = new Map();
    function tlAlmanac(dateStr) {
      if (tlAlmanacCache.has(dateStr)) return tlAlmanacCache.get(dateStr);
      let data = { error: 'lunar lib 未載入或日期無效' };
      try {
        if (typeof Solar === 'undefined' || typeof Lunar === 'undefined') throw new Error('lunar lib 未載入');
        const m = String(dateStr || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (!m) throw new Error('日期格式錯誤');
        const lunar = Solar.fromYmd(+m[1], +m[2], +m[3]).getLunar();
        data = {
          lunarMonth: lunar.getMonthInChinese(),
          lunarDay: lunar.getDayInChinese(),
          lunarText: lunar.getMonthInChinese() + '月' + lunar.getDayInChinese(),
          isLeap: lunar.getMonth() < 0,
          yearGanZhi: lunar.getYearInGanZhi(),
          monthGanZhi: lunar.getMonthInGanZhi(),
          dayGanZhi: lunar.getDayInGanZhi(),
          shengxiao: lunar.getYearShengXiao(),
          yearChinese: lunar.getYearInChinese(),
          jieqi: lunar.getJieQi() || '',
          // 宜忌/彭祖/吉神/凶神/納音/宿/建除 均為簡體 → 逐詞轉繁體（almanacToTrad）
          yi: (lunar.getDayYi() || []).map(almanacToTrad),
          ji: (lunar.getDayJi() || []).map(almanacToTrad),
          chong: lunar.getDayChong() || '',
          chongShengXiao: almanacToTrad(lunar.getDayChongShengXiao() || ''),
          sha: lunar.getDaySha() || '',
          pengZuGan: almanacToTrad(lunar.getPengZuGan() || ''),
          pengZuZhi: almanacToTrad(lunar.getPengZuZhi() || ''),
          jiShen: (lunar.getDayJiShen() || []).map(almanacToTrad),
          xiongSha: (lunar.getDayXiongSha() || []).map(almanacToTrad),
          naYin: almanacToTrad(lunar.getDayNaYin() || ''),
          xiu: almanacToTrad(lunar.getXiu() || ''),
          xiuLuck: lunar.getXiuLuck() || '',
          zhiXing: almanacToTrad(lunar.getZhiXing() || ''),
          posXi: lunar.getDayPositionXiDesc() || '',
          posCai: lunar.getDayPositionCaiDesc() || '',
          posFu: lunar.getDayPositionFuDesc() || '',
          posYangGui: lunar.getDayPositionYangGuiDesc() || '',
          posYinGui: lunar.getDayPositionYinGuiDesc() || ''
        };
      } catch (e) {
        data = { error: String((e && e.message) || e) };
      }
      tlAlmanacCache.set(dateStr, data);
      return data;
    }

    function tlLunarCompact(dateStr) {
      const a = tlAlmanac(dateStr);
      if (a.error) return { text: '', jieqi: '', lunar: '', lunarText: '', yearGanZhi: '', shengxiao: '', monthGanZhi: '', dayGanZhi: '' };
      return {
        text: a.jieqi || a.lunarDay,
        jieqi: a.jieqi || '',
        lunar: a.lunarDay,
        lunarText: a.lunarText,
        yearGanZhi: a.yearGanZhi,
        shengxiao: a.shengxiao,
        monthGanZhi: a.monthGanZhi,
        dayGanZhi: a.dayGanZhi
      };
    }

    function tlAlmanacHtml(dateStr) {
      const a = tlAlmanac(dateStr);
      const E = tlEscapeHtml;
      const join = (arr) => (arr && arr.length ? arr.map(E).join('、') : '—');
      const row = (k, v) => '<div class="ev-alm-row"><span class="ev-alm-k">' + k + '</span><span class="ev-alm-v">' + v + '</span></div>';
      if (a.error) return '<div class="ev-alm-empty">無法取得農民曆：' + E(a.error) + '</div>';
      const WD = ['日', '一', '二', '三', '四', '五', '六'];
      const m = String(dateStr || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
      const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date();
      const solarLabel = m ? (+m[1]) + '年' + (+m[2]) + '月' + (+m[3]) + '日 週' + WD[d.getDay()] : dateStr;
      let html = '<div class="ev-alm-head">';
      html += '<div class="ev-alm-solar">' + E(solarLabel) + '</div>';
      html += '<div class="ev-alm-lunar">農曆 ' + E(a.yearGanZhi) + '年（' + E(a.shengxiao) + '）' + E(a.lunarText) + (a.jieqi ? ' · ' + E(a.jieqi) : '') + '</div>';
      html += '</div><div class="ev-alm-grid">';
      html += row('干支', E(a.yearGanZhi) + '（年） / ' + E(a.monthGanZhi) + '（月） / ' + E(a.dayGanZhi) + '（日）');
      html += row('五行納音', E(a.naYin));
      if (a.jieqi) html += row('節氣', E(a.jieqi));
      html += row('宜', '<span class="ev-alm-yi">' + join(a.yi) + '</span>');
      html += row('忌', '<span class="ev-alm-ji">' + join(a.ji) + '</span>');
      html += row('沖煞', '沖' + E(a.chongShengXiao) + '（' + E(a.chong) + '）· 煞' + E(a.sha) + '方');
      html += row('彭祖百忌', E(a.pengZuGan) + '；' + E(a.pengZuZhi));
      html += row('吉神宜趨', join(a.jiShen));
      html += row('凶神宜忌', join(a.xiongSha));
      html += row('二十八宿', E(a.xiu) + '（' + E(a.xiuLuck) + '）');
      html += row('十二建除', E(a.zhiXing));
      html += row('喜神', E(a.posXi));
      html += row('財神', E(a.posCai));
      html += row('福神', E(a.posFu));
      html += row('陽貴', E(a.posYangGui));
      html += row('陰貴', E(a.posYinGui));
      html += '</div>';
      return html;
    }

    let tlAlmanacEl = null;
    function tlShowAlmanac(dateStr, anchorEl) {
      tlRemoveAlmanac();
      const pop = document.createElement('div');
      pop.className = 'ev-almanac-pop';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', '老黃曆');
      pop.innerHTML = '<button type="button" class="ev-almanac-close" aria-label="關閉">✕</button>' + tlAlmanacHtml(dateStr);
      document.body.appendChild(pop);
      tlAlmanacEl = pop;
      const pw = pop.offsetWidth || 320, ph = pop.offsetHeight || 320;
      const r = anchorEl ? anchorEl.getBoundingClientRect() : null;
      let left = r ? r.left : (window.innerWidth - pw) / 2;
      let top = r ? r.bottom + 6 : (window.innerHeight - ph) / 2;
      if (left + pw > window.innerWidth - 8) left = window.innerWidth - pw - 8;
      if (top + ph > window.innerHeight - 8) top = window.innerHeight - ph - 8;
      pop.style.left = Math.max(8, left) + 'px';
      pop.style.top = Math.max(8, top) + 'px';
      pop.querySelector('.ev-almanac-close').addEventListener('click', tlRemoveAlmanac);
      setTimeout(() => document.addEventListener('click', tlAlmanacDocClick, true), 0);
    }
    function tlRemoveAlmanac() {
      if (tlAlmanacEl) { tlAlmanacEl.remove(); tlAlmanacEl = null; }
      document.removeEventListener('click', tlAlmanacDocClick, true);
    }
    function tlAlmanacDocClick(e) {
      if (tlAlmanacEl && !tlAlmanacEl.contains(e.target)) tlRemoveAlmanac();
    }

    // 事件绑定（DOM 就绪时执行一次）
    (function bindCalendarEventsUI() {
      const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
      tlInitCalendarToolbarCombo();
      on('tlEvModeList', 'click', () => tlSetMode('list'));
      on('tlEvModeDay', 'click', () => tlSetMode('day'));
      on('tlEvModeWeek', 'click', () => tlSetMode('week'));
      on('tlEvModeMonth', 'click', () => tlSetMode('month'));
      on('tlEvModeYear', 'click', () => tlSetMode('year'));
      on('tlEvAddBtn', 'click', () => tlOpenEventForm(null));
      on('tlEvStatsBtn', 'click', () => tlOpenStats());
      document.addEventListener('click', (event) => {
        const button = event.target instanceof Element ? event.target.closest('.ev-undone-filter-btn') : null;
        if (!button) return;
        event.preventDefault();
        event.stopPropagation();
        tlToggleEventUndoneChecks(button.getAttribute('data-uid') || '', button);
      });
      on('tlEvPrevMonth', 'click', () => { if (tlCalMode === 'list') tlListNavDay(-1); else tlCalStepCursor(-1); });
      on('tlEvNextMonth', 'click', () => { if (tlCalMode === 'list') tlListNavDay(1); else tlCalStepCursor(1); });
      on('tlEvTodayBtn', 'click', () => {
        tlCalCursor = new Date();
        tlCalSelected = tlFmtDate(new Date());
        tlListSel = tlFmtDate(new Date());
        // 年/月视图点「今天」时，确保当前月份/今天日期完整显示
        if (tlCalMode === 'year') tlYearAutoScrollPending = true;
        if (tlCalMode === 'month') tlMonthAutoScrollPending = true;
        if (tlCalMode === 'list') tlListScrollAnchorPending = true; // 列表：显式导航→滚到今天
        else tlDetailListScrollPending = true; // 年/月/周/日 明细：显式导航→滚到今天
        tlRenderEventsContent();
      });
      on('tlEvMultiDayBtn', 'click', () => tlToggleMultiDayMode());   // 列表模式：跨天一笔 / 跨天多笔
      // 🗓 表單日期輸入變更 → 即時更新輸入框旁的星期提示
      on('tlEvFDate', 'change', tlUpdateFormDow);
      on('tlEvFDate', 'input', tlUpdateFormDow);
      on('tlEvFEndDate', 'change', tlUpdateFormDow);
      on('tlEvFEndDate', 'input', tlUpdateFormDow);
      const tagPicker = document.getElementById('tl-ev-tag-picker');
      const tagInput = document.getElementById('tlEvFTags');
      if (tagPicker && tagInput) {
        tagPicker.addEventListener('click', (e) => {
          const edit = e.target.closest('[data-tl-ev-tag-edit]');
          const editSubcat = e.target.closest('[data-tl-ev-tag-subcat-edit]');
          if (edit) {
            tlEvTagEditIndex = parseInt(edit.getAttribute('data-tl-ev-tag-edit'), 10);
            tlEvTagEditLevel = 'cat';
            tlRenderTagPicker();
            return;
          }
          if (editSubcat) {
            tlEvTagEditIndex = parseInt(editSubcat.getAttribute('data-tl-ev-tag-subcat-edit'), 10);
            tlEvTagEditLevel = 'subcat';
            tlRenderTagPicker();
            return;
          }
          const remove = e.target.closest('[data-tl-ev-tag-remove]');
          const option = e.target.closest('[data-tl-ev-tag-option]');
          if (remove) tlRemoveFormTag(remove.getAttribute('data-tl-ev-tag-remove'));
          else if (option) tlToggleFormTag(option.getAttribute('data-tl-ev-tag-option'));
          else { tagPicker.classList.add('open'); tlRenderTagPicker(); }
        });
        tagInput.addEventListener('input', () => { tagPicker.classList.add('open'); tlRenderTagPicker(); });
        tagInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); tlAddFormTag(tagInput.value); }
          else if (e.key === 'Backspace' && !tagInput.value) tlRemoveFormTag(tlEvFormTags[tlEvFormTags.length - 1]);
        });
        document.addEventListener('click', (e) => { if (!tagPicker.contains(e.target)) tagPicker.classList.remove('open'); });
      }
      // 标签过滤 chips（事件委托）
      const tf = document.getElementById('tlEvTagFilter');
      if (tf) tf.addEventListener('click', (e) => {
        const chip = e.target.closest('.ev-tag-chip');
        if (!chip) return;
        const t = chip.getAttribute('data-tag');
        const i = tlCalTagFilter.indexOf(t);
        if (i >= 0) tlCalTagFilter.splice(i, 1); else tlCalTagFilter.push(t);
        tlRenderEventsContent();
      });
      // 关联 Todo 卡片面板
      const tlp = document.getElementById('tlEvTodoLinkPanel');
      if (tlp) {
        tlp.addEventListener('dblclick', () => tlEvToggleTodoDropdown());
        tlp.addEventListener('keydown', (e) => { if (e.key === '?' || e.key === '/') { e.preventDefault(); tlEvToggleTodoDropdown(); } });
        tlp.addEventListener('click', (e) => {
          const x = e.target.closest('.ev-todo-chip-x');
          if (x) { tlEvRemoveTodoLink(x.getAttribute('data-id')); return; }
          const name = e.target.closest('.ev-todo-chip-name');
          if (name) {
            const id = name.getAttribute('data-id');
            if (id && typeof openEditModal === 'function') openEditModal(id);
            return;
          }
          tlEvToggleTodoDropdown();
        });
      }
      const tld = document.getElementById('tlEvTodoDropdown');
      if (tld) tld.addEventListener('click', (e) => {
        const item = e.target.closest('.ev-todo-dropdown-item');
        if (item) tlEvAddTodoLink(item.getAttribute('data-id'));
      });
      const ov = document.getElementById('tlEvFormOverlay');
      if (ov) ov.addEventListener('click', (e) => { if (e.target === ov) tlCloseEventForm(); });
      if (ov) {
        const markDirty = (e) => {
          if (e.target && e.target.matches && e.target.matches('input, select, textarea')) {
            if (!tlEvFormReadOnly) tlEvFormDirty = true;
          }
        };
        ov.addEventListener('input', markDirty);
        ov.addEventListener('change', markDirty);
      }
      // ⌨️ 行程編輯表單快捷鍵：Esc＝取消關閉、Command/Ctrl+S＝寫入編輯內容
      document.addEventListener('keydown', (e) => {
        if (!ov || ov.style.display === 'none') return;
        if (e.key === 'Escape') { e.preventDefault(); tlCloseEventForm(); }
        if ((e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); e.stopPropagation(); tlSaveEventForm(false); if (typeof saveTask === 'function') saveTask(false); }
      });
      // 🔁 重复事件一览：点遮罩关闭 + Esc 关闭
      const rov = document.getElementById('tlRepeatOverviewOverlay');
      if (rov) {
        rov.addEventListener('click', (e) => { if (e.target === rov) tlCloseRepeatOverview(); });
        document.addEventListener('keydown', (e) => {
          if (e.key === 'Escape' && rov.style.display !== 'none') tlCloseRepeatOverview();
        });
      }
      // 🖱 雙擊空白處快速新增：時間網格＝日期+時間（15 分鐘取整，默認 1 小時）、全天條＝日期(全天)、月格＝僅日期
      function tlGridDblClickNew(e) {
        if (e.target.closest('.ev-block') || e.target.closest('button')) return; // 點在已有行程上不新增
        const col = e.target.closest('.ev-tg-col[data-date]');
        if (col) {
          const rect = col.getBoundingClientRect();
          if (rect.height <= 0) return;
          const mins = Math.max(0, Math.min(23 * 60, Math.floor((e.clientY - rect.top) / rect.height * 24 * 60 / 15) * 15));
          const pad = (x) => String(x).padStart(2, '0');
          const endM = mins + 60;
          tlOpenEventForm(null, col.getAttribute('data-date'), {
            allDay: false,
            startTime: pad(Math.floor(mins / 60)) + ':' + pad(mins % 60),
            endTime: endM >= 24 * 60 ? '' : pad(Math.floor(endM / 60)) + ':' + pad(endM % 60),
          });
          return;
        }
        const ad = e.target.closest('.ev-allday-col[data-date]');
        if (ad) tlOpenEventForm(null, ad.getAttribute('data-date'), { allDay: true });
      }
      // 月模式不走原生 dblclick（單擊重繪導致 dblclick 不派發，見 tlSelectDate 內手動檢測）
      on('tlEvWeekWrap', 'dblclick', tlGridDblClickNew);
      // 🖱 列表模式：双击条目直接进入编辑状态（条目本身无单击打开，故用 dblclick 快捷编辑）
      document.addEventListener('dblclick', (e) => {
        // 📓「只显示日记」列表条目：双击进日记编辑（同样无单击打开；按钮区除外）
        const diaryRow = e.target.closest('.ev-item.ev-diary-item[data-ev-diary-row]');
        if (diaryRow) {
          // 「编辑 / 删除」按钮不触发双击编辑，避免与单击操作冲突（尤其删除按钮二次确认）
          if (e.target.closest('.ev-actions')) return;
          tlOpenDiaryForm(diaryRow.getAttribute('data-ev-diary-row'));
          return;
        }
        // 📎 双击假日（.ev-holiday）：被 include 进来的只读假日提示不可编辑（假日本无编辑入口，无 uid 的 ev-item 不会命中）
        const holidayEl = e.target.closest('.ev-holiday[data-ev-holiday]');
        if (holidayEl) {
          const hid = holidayEl.getAttribute('data-ev-holiday');
          const h = (tlCalHolidays || []).find((x) => x.uid === hid);
          if (h && h.ro) showToast('此假日来自被包含的只读文件，不可编辑', 'danger');
          return;
        }
        const item = e.target.closest('.ev-item[data-uid]');
        if (!item) return;
        // 勾选框 / 备注清单勾选框 / 编辑删除按钮不触发双击编辑，避免与单击操作冲突（尤其删除按钮二次删除）
        if (e.target.closest('.ev-check') || e.target.closest('.ev-actions') || e.target.closest('.ev-md-check')) return;
        tlOpenEventForm(item.getAttribute('data-uid'));
      });
      // 🖱 悬停行程事件 → 放大提示框（事件委托；tooltip 用 pointer-events:none 不挡点击）
      //    ⚠️ 只覆盖「内容被截断」的网格元素：月格 .ev-chip、周/日网格 .ev-block。
      //    列表行 .ev-item（列表模式 + 月/週/日下方明细）已完整显示内容，不再弹 tooltip（用户 2026-09-29 要求取消）。
      const tlTipPane = document.getElementById('calEventsPane');
      if (tlTipPane) {
        const evSel = '.ev-chip, .ev-block';
        tlTipPane.addEventListener('mouseover', (e) => {
          // 日记图标 hover → 显示日记 tip（仅当天有日记时）
          const dyBtn = e.target.closest('.ev-day-diary');
          if (dyBtn && dyBtn.getAttribute('data-ev-diary')) {
            const d = tlDiaryOnDate(dyBtn.getAttribute('data-ev-diary'));
            if (d) { tlShowDiaryTip(d.date, e.clientX, e.clientY); return; }
          }
          // 年视图日期格 hover → 显示当天所有日程/假日的富文本 tips（与表身列表 hover 同款）
          const yd = e.target.closest('.ev-year-day[data-ev-uids]');
          if (yd) { tlShowYearDayTip(yd, e); return; }
          const el = e.target.closest(evSel);
          if (el && el.getAttribute('data-uid')) tlShowTip(el.getAttribute('data-uid'), el.getAttribute('data-occ-date'), e.clientX, e.clientY);
        });
        tlTipPane.addEventListener('mousemove', (e) => {
          if (!tlTipEl || tlTipEl.style.display === 'none') return;
          const dyBtn = e.target.closest('.ev-day-diary');
          if (dyBtn && dyBtn.getAttribute('data-ev-diary')) {
            const d = tlDiaryOnDate(dyBtn.getAttribute('data-ev-diary'));
            if (d) { tlShowDiaryTip(d.date, e.clientX, e.clientY); return; }
          }
          // 年视图日期格：移动也保持/重定位 tips（不调用 tlHideTip 以免刚显示就被隐藏）
          const yd = e.target.closest('.ev-year-day[data-ev-uids]');
          if (yd) { tlShowYearDayTip(yd, e); return; }
          const el = e.target.closest(evSel);
          if (el && el.getAttribute('data-uid')) tlShowTip(el.getAttribute('data-uid'), el.getAttribute('data-occ-date'), e.clientX, e.clientY);
          else tlHideTip();
        });
        tlTipPane.addEventListener('mouseout', (e) => {
          const to = e.relatedTarget;
          if (to && to.closest) {
            if (to.closest(evSel)) return;                 // 仍在事件元素间移动，不隐藏
            if (to.closest('.ev-day-diary')) return;       // 仍在日记按钮上，不隐藏
            if (to.closest('.ev-year-day[data-ev-uids]')) return; // 仍在年视图日期格上（含子元素/相邻格），不隐藏
          }
          tlHideTip();
        });
        tlTipPane.addEventListener('mouseleave', tlHideTip);
      }
      // 🖱 事件统计：子事件内容悬停 → 浅蓝背景 tooltip（事件委托；替代原生深色 title）
      const tlStatsOverlayEl = document.getElementById('tlEvStatsOverlay');
      if (tlStatsOverlayEl) {
        const statsSel = '.tl-stats-detail-table .d-content[data-tip]';
        tlStatsOverlayEl.addEventListener('mouseover', (e) => {
          const cell = e.target.closest ? e.target.closest(statsSel) : null;
          if (cell) tlStatsTipShow(cell.getAttribute('data-tip'), e.clientX, e.clientY);
        });
        tlStatsOverlayEl.addEventListener('mousemove', (e) => {
          const cell = e.target.closest ? e.target.closest(statsSel) : null;
          if (cell) tlStatsTipShow(cell.getAttribute('data-tip'), e.clientX, e.clientY);
          else tlStatsTipHide();
        });
        tlStatsOverlayEl.addEventListener('mouseout', (e) => {
          const to = e.relatedTarget;
          if (to && to.closest && to.closest(statsSel)) return;
          tlStatsTipHide();
        });
      }
      // 🆕 闹铃查询：定位按钮事件委托（表格行里的「定位」是动态生成的 data-*）
      document.addEventListener('click', (e) => {
        const jumpBtn = e.target.closest ? e.target.closest('[data-tl-alarm-jump]') : null;
        if (jumpBtn) {
          const tab = jumpBtn.getAttribute('data-tab') || 'pending';
          const idx = parseInt(jumpBtn.getAttribute('data-idx'), 10);
          if (!isNaN(idx)) tlJumpToAlarmItem(tab, idx);
        }
      });
    })();

    // 🆕 2026-12-06：主窗日程编辑「备注」三下 Shift 快捷插字适配层（marker-quick-insert-main.js 用）。
    //   数据一律复用本文件单一口径，⛔不在快捷插字模块另起扫描，也不依赖便利贴窗的 IPC。
    // 🆕 2026-12-29：属性调整框过滤／查询栏 ▼ 候选钩子（与三下 Shift 共用同一份名称池与 locate 日程候选窗）。
    if (typeof window !== 'undefined') {
      const S = window.GpDirectiveSchema || {};
      window.gpFilterPickHooks = {
        candidates: (pool, partial) => {
          const p = String(pool || '').toUpperCase();
          if (p === 'NAME') return S.filterPickNames((tlCollectGpIncludeIndex().nameChoices || {}).NAME || [], partial);
          if (p === 'TERM') return S.filterPickNames(tlCollectGpPmenuItems('', 'TERM', true).map((x) => x.name), partial);
          if (p === 'SCHEDULE') { try { return tlGpLocateNameCandidates(partial); } catch (_) { return []; } }
          return [];
        },
        showPicks: (wrap, input, pool, cands, fire) => {
          if (String(pool || '').toUpperCase() !== 'SCHEDULE') return false;
          tlGpShowLocateNamePicks(wrap, input, { value: '' }, cands);
          const box = wrap.querySelector('.gp-return-name-picks');
          if (box) Array.prototype.forEach.call(box.querySelectorAll('.gp-return-name-pick'), (b) => b.addEventListener('click', fire));
          return true;
        },
        toast: (msg, bad) => { if (typeof showToast === 'function') showToast(String(msg || ''), bad ? 'danger' : 'success'); }
      };
      window.tlQuickInsertApi = {
        toast: (msg, bad) => {
          if (typeof showToast === 'function') showToast(String(msg || ''), bad ? 'danger' : 'success');
        },
        locateCandidates: (partial) => {
          try { return tlGpLocateNameCandidates(partial); } catch (_) { return []; }
        },
        // 主窗候选窗原本只回填两栏；补挂 onPick 让「备注」里的 locate 预览跟着刷新。
        showLocatePicks: (panel, titleInput, dateInput, cands, onPick) => {
          if (!panel) return;
          tlGpShowLocateNamePicks(panel, titleInput, dateInput, cands);
          if (typeof onPick === 'function') {
            const box = panel.querySelector('.gp-return-name-picks');
            if (box) {
              Array.prototype.forEach.call(box.querySelectorAll('.gp-return-name-pick'), (b) => {
                b.addEventListener('click', () => onPick());
              });
            }
          }
        },
        normTitle: (s) => tlNormManualTitle(s),
        termReference: (term) => {
          const key = String(term == null ? '' : term).trim().toLowerCase();
          if (!key) return null;
          const map = tlCollectTerms();
          return (map && typeof map.get === 'function') ? (map.get(key) || null) : null;
        },
        // 🆕 2026-12-27：locate TERM 候选——只列「围栏设定中有 TERM」的术语（与 tlJumpToGpTerm 同口径）。
        fencedTermChoices: () => {
          const out = [];
          const map = (typeof tlCollectGpTermFences === 'function') ? tlCollectGpTermFences() : null;
          if (map && typeof map.forEach === 'function') {
            map.forEach((hits) => {
              (Array.isArray(hits) ? hits : []).forEach((h) => {
                const v = String((h && h.name) || '').trim();
                if (v && out.indexOf(v) < 0) out.push(v);
              });
            });
          }
          return out.sort((a, b) => a.localeCompare(b, 'zh'));
        },
        gpNameChoices: () => {
          const out = { NAME: [], TERM: [], MACRO: [] };
          const add = (arr, s) => {
            const v = String(s == null ? '' : s).trim();
            if (v && arr.indexOf(v) < 0) arr.push(v);
          };
          try {
            const names = tlCollectGpNames();
            if (names && typeof names.forEach === 'function') {
              names.forEach((hits) => {
                (Array.isArray(hits) ? hits : []).forEach((h) => add(out.NAME, h && h.name));
              });
            }
          } catch (_) { /* 名称索引失败不影响表单，仍可手输 */ }
          try {
            const terms = tlCollectTerms();
            if (terms && typeof terms.forEach === 'function') {
              terms.forEach((t) => add(out.TERM, t && t.term));
            }
          } catch (_) { /* 术语索引失败不影响表单，仍可手输 */ }
          try {
            const macros = tlCollectGpMacroTable();
            if (macros && typeof macros.forEach === 'function') {
              macros.forEach((entry) => add(out.MACRO, entry && entry.alias));
            }
          } catch (_) { /* 宏名称索引失败不影响表单，仍可手输 */ }
          return out;
        }
      };
    }

