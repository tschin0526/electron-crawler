/**
 * Service Worker - PWA 離線支持
 *
 * 策略：緩存優先（cache-first）+ 後台更新（stale-while-revalidate）。
 * 先立即回傳快取（命中即秒開），同時在背景嘗試拉取網絡更新快取。
 *
 * ⚠️ 為何不用「網絡優先」：iOS 上「徹底斷網」時 fetch 會立即失敗（可即時回退快取），
 * 但「連著蜂窩數據、卻到不了內網 192.168.x.x 服務器」時，fetch 不會立刻失敗，
 * 而是卡在 DNS/TCP 超時裡 → 頁面一直打不開。緩存優先可徹底規避這種「有網但到不了」的卡死。
 */

// 快取名帶版本：每次改資源內容或 SW 邏輯都要 bump 版本號，
// 讓舊快取名自動失效、activate 階段清掉，確保用戶一定拿到最新資源。
// v186：備註 checkbox 子事件的 建立日(cr) 標記在 LITE/手機版正確渲染——calRenderNoteMarkers 補上 [[cr:...]]→🆕（建立日）轉換（原本只處理 dl→📅/cp→✅，導致 [[cr:...]] 被下游 calRenderInlineMarkdown 當成未知 marker 渲染成只顯「cr」的徽章、丟掉日期）；與桌面版 tlRenderNotes 對齊（cr→🆕 排最前先轉）；calendar-editor.js 改，bump 讓手機重拉
// v187：編輯子事件編輯框新增「自動標示術語」——calCollectTerms（掃描全事件 [[term...]] 建術語字典）＋ calAutoMarkTermsInText：把編輯框內「未標註的已知術語」包成 [[term]] / [[term:釋文]]；規則＝①已位於 [[...]] 內的不重複標註 ②多術語重疊時最長匹配優先 ③僅標註未在 [[...]] 內的出現；編輯框加 #calMdEditAutoTerm 按鈕（#calMdEditOverlay）。與桌面版 tlAutoMarkTermsInText 同邏輯；calendar-editor.js/index.html 改，bump 讓手機重拉
// v105：標籤樹過濾升級——①標籤條併入 ## TAGS 樹登記的全部標籤（父階標籤即使無事件直接掛靠也顯示）；②calEventMatchesTag 改 BOM 展開：選中標籤＝匹配自身＋全部子階＋孫階（新增 calTagDescendants 沿樹向下收集，seen 防成環）；③繼承選中：被選中主標籤 BOM 覆蓋的子/孫標籤顯示 ghost 藍 active-desc 樣式（與 .active 實心藍白配色有差異）；calendar-editor.js/style.css 改，bump 讓手機重拉
// v104：統計彈層與桌面對齊——①「只顯示事件主體」過濾（calBuildStats 加 mainOnly：有子事件的事件本身不算主體，其子事件照常計入子事件欄；無子事件的事件才是主體；calStatsFilter.mainOnly＋篩選區 checkbox＋匯總卡標題改「主事件（無子事件＝主體）」）；②同一主事件的子事件行交替色帶分組（紫↔藍 band-a/band-b）；③明細表狀態列前移到內容列前、狀態改 ○＝完成/✕＝未完成 圖標；calendar-editor.js/style.css 改，bump 讓手機重拉
// v103：展開明細子事件內容懸停 → tooltip 顯示所屬主事件標題（原生 title 屬性，*BuildStats 子事件推送補 ptitle: ev.title；主事件行不加；d-content[title] cursor:help＋點狀底線提示可懸停）；calendar-editor.js/style.css 改，bump 讓手機重拉
// v102：統計彈層加寬（max-width 720px → min(1080px, 96vw)）＋展開明細表加「項次」序號欄（首欄 d-no）與「跳轉」按鈕欄（末欄，calJumpToEvent＝關閉彈層＋scrollIntoView 滾動到主畫面該事件位置＋金色描邊閃爍 2 秒；子事件跳到其所屬主事件——*BuildStats 子事件推送補 uid；找不到/不可見→toast 提示）；calendar-editor.js/style.css 改，bump 讓手機重拉
// v101：統計完成狀態過濾修正為同時作用於子事件——原只過濾主事件（ev.done），子事件全量計入/推送，導致「未完成」篩選下明細仍顯示已完成子事件；現於 *BuildStats 內子事件按自身 done 再過濾（all=不過濾/done=只留完成子/undone=只留未完成子），子事件隨主事件為過濾單位（主事件被過濾掉→其子事件一併排除）；calendar-editor.js 改，bump 讓手機重拉
// v100：統計展開明細表改版——同色顯示主/子事件（連結 a{color:inherit}）+ 新增「主/子事件」欄位值區分；內容欄左對齊（修正 .ev-stats-table td 居中壓過明細表的特異性問題，改用 .ev-stats-table .ev-stats-detail-table 前綴）；狀態直接顯示「完成/未完成」文字；子事件含 dl:→📅 / cp:→✅ 圖標（calParseNoteChecks 捕獲 dl/cp）；calendar-editor.js/style.css 改，bump 讓手機重拉
// v99：事件統計彈層重做——固定標題欄（標題＋✕關閉）不滾動；新增篩選區（標籤勾選 OR 過濾 ＋ 完成狀態 全部/已完成/未完成，預設全部）；列表明細改為表格（日期/事件/狀態 左對齊）；calendar-editor.js/index.html/style.css 改，bump 讓手機重拉
// v98：標籤右鍵選單＋編輯標籤畫面（樹形父階）——## TAGS 區塊存標籤名→父標籤名、成環防呆；右鍵標籤 chip→「編輯標籤屬性」→畫面顯示子標籤列表＋分類（該標籤的子分類，與表單下拉同源）＋可設父階（select 排除自身與後代）；事件內聯標籤 .ev-tag-view 補 data-tag 也可右鍵；calendar-editor.js 改，bump 讓手機重拉
// v97：勾選「只顯示未完成」後畫面儘量不自動滾動——切換前捕獲視口頂部日期組＋偏移，切換後重錨（錨點存活→保持偏移＝不滾；被過濾掉→滾到最近未過濾組）；calendar-editor.js 改，bump 讓手機重拉
// v96：備註 checkbox 勾選時無論有無 [[dl:...]] 都一律補 [[cp:今天]]（原為「有 dl 才補 cp」）；取消勾選仍刪 cp 保留 dl（calNoteCheckTransform）；calendar-editor.js 改，bump 讓手機重拉
// v95：統計彈層檔案大小顯示再調整——固定 byte ＋千分位逗號＋單位「Bytes」（如 38099 → 38,099 Bytes）；calendar-editor.js 改，bump 讓手機重拉
// v94：統計彈層表頭檔案大小改為固定以 byte 顯示（不再走 formatFileSizeShort 的 KB 縮寫，如 37.2KB → 38099 B）；calendar-editor.js 改，bump 讓手機重拉
// v93：備註 checkbox 子事件支援 deadline(dl)/completed(cp) 標記——裸日期 [[YYYY-MM-DD]] 歸一為 [[dl:...]]；勾選 [x] 且含 dl 自動追加 [[cp:今天]]、取消勾選移除 cp（保留 dl）；渲染 dl→📅、cp→✅（calRenderNoteMarkers + calToggleNoteCheck）；calendar-editor.js 改，bump 讓手機重拉
// v92：統計彈層表頭顯示 calendar.md 內容大小（calFileSizeLabel 取編輯器緩衝 UTF-8 字節）；統計按鈕改為與平台 .btn 一致的圖標按鈕（桌面圓形📊／LITE 藥丸📊統計）；calendar-editor.js/index.html/style.css 改，bump 讓手機重拉
// v91：事件統計按鈕（📊 統計，放在 日/週/月/年 旁）——calBuildStats/calOpenStats 主事件×備註子事件(-[ ])按標籤·完成狀態分類＋詳情可展開；calendar-editor.js/index.html/style.css/app.js 改，bump 讓手機重拉
// v90：行程編輯「標籤」補齊子標籤（分類）datalist 下拉（與桌面對齊）——calFormCatNames(tagName) 按標籤從屬過濾＋cat 輸入 list/showPicker/change；calendar-editor.js 改，bump 讓手機重拉
// v89：進入程式自動「按今天」→ 年視圖滾到當月（setView 首次進入 events 視圖設 calYearAutoScrollPending；calStartupAutoScrollDone 守衛只觸發一次）；app.js/calendar-editor.js 改，bump 讓手機重拉
// v88：年視圖「今天」按鈕 / 切到年模式 → 12 個月迷你月曆自動滾動到今天所在月份卡片（calScrollYearToCurrentMonth，與桌面對齊）；calendar-editor.js/app.js 改，bump 讓手機重拉
// v87：月視圖「今天」按鈕 / 切到月模式 → 上半月曆網格自動滾動到今天日期格（calScrollMonthToToday，與桌面對齊）；calendar-editor.js/app.js 改，bump 讓手機重拉
// v86：備註 Markdown 表格補網格線——style.css 為 .ev-notes / .ev-block .notes / .ev-tip-notes 三容器
//      加 border-collapse + th/td 邊框（淺色 var(--border)、深色 .dark-mode 金色 #fbbf24 !important，與桌面對齊）；
//      style.css 改，bump 讓手機重拉
// v12：備註框自繪拖拽手柄（iOS 無原生 resize）
// v15：更換 App 圖示（3D 紫葡萄），一併預緩存圖示檔
// v16：Calendar 特性編輯器抽離為獨立 calendar-editor.js（預緩存新文件）
// v17：備註 checkbox 可點擊勾選/取消（寫回 notes 原文），calendar-editor.js 內部變動
// v18：行程視圖 .events-list 去 720px 居中限寬（列表模式 + 月視圖日明細清單滿寬填充，橫屏充分用左右空間）
// v19：日/週視圖時間網格下方新增「行程明細文字清單」（#ev-grid-list，對齊月視圖 #ev-day-list），保證日周也顯示事件詳情
// v20：行程視圖四模式對齊（時間網格＋重疊並列＋當前時間線）、標籤過濾(OR)、跨天色條
// v21：行事历首开默认月模式（app.js calMode 默认 'month'），bump 让手机重拉 app.js
// v22：悬停行程事件显示放大提示框（app.js/calendar-editor.js 加 data-ev-edit 委托 + style.css 加 .ev-tip），bump 让手机重拉
// v23：.ev-tip 背景改为不透明（显式回退色 var(--bg-secondary, #fff)），避免透明看不清资料
// v24：触屏设备禁用悬停提示框（app.js 加 (hover:hover)+(pointer:fine) 媒体查询守卫 + style.css 加 @media (hover:none) 强制隐藏），避免手机点事件时提示框与编辑表单重叠
// v25：触屏点事件改为弹小选单（编辑 / 详情）：app.js 月历 chip + calendar-editor.js onEvListClick 触屏改调 calShowEventMenu；新增 .ev-act-menu / .ev-detail-pop 样式与 calShowEventMenu/calShowEventDetail
// v26：手机「详情」浮层字号加大一码（.ev-detail-pop 13→14、标题 16→18、meta 13→14、tags 12→13、notes 13→14），style.css 又改
// v27：列表项取消「編輯/刪除」按钮（被整行 data-ev-edit 遮蔽致删除失效），动作统一收进触屏选单：详情/编辑/删除/取消 四项
// v28：手机「详情」浮层字号再加 2 码（.ev-detail-pop 14→16、标题 18→20、meta 14→16、tags 13→15、notes 14→16），style.css 又改
// v29：列表模式日期标题旁显示倒计时徽章（今天/N天后/N天前；今天高亮、其余灰底）：calDateHeaderHtml + calCountdownLabel + .ev-today-badge.dim
// v30：表单「日期/结束日期」输入框旁依输入日期即时显示星期（calUpdateFormDow + .ev-f-dow；change/input 监听 + openEventForm 刷新）
// v31：星期改为「（星期五）」带括号全名，并与正文同色同字號（去掉难读的金色加粗）：calUpdateFormDow + .ev-f-dow 样式
// v32：農民曆 / 老黃曆：新增 lunar.js（lunar-javascript 離線曆法庫，預緩存）+ calendar-editor.js 加 calAlmanac/常顯農曆·節氣/老黃曆彈層
// v33：農民曆簡→繁術語對照（新增 almanac-s2t.js，暴露 almanacToTrad；宜忌/彭祖/吉神/凶神/納音/宿/建除轉繁體），bump 讓手機重拉
// v34：HOLIDAY 多地區 region 欄位（cn/hk/tw/us 地區色＋pill＋圖例）＋ 明細範圍切換（日<->月/週，默認日；月/週列表頭部與日/週明細頂部加 .ev-scope-seg），calendar-editor.js/app.js/style.css 改，bump 讓手機重拉
// v35：範圍切換頭部收成單行：去掉獨立 toggle 條（.ev-scope-row /「9月 全部N條」彙總條），toggle 內聯進第一個日期標題條（與「日」範圍同構）；修復 LITE 週「日」toggle 重複兩次；空月/空週回退獨立條保證可切換
// v36：假日地區過濾（圖例改 checkbox 勾選，默認只勾大陸 cn）：只影響顯示不改數據；過濾收口在 calHolidaysOnDay/calVisibleHolidays（修復「列表/整月」直讀 calHolidays 繞過過濾）；calSetRegionChecked 直接分派重渲染＋同步圖例
// v37：日期標題補「· N 條」當日條數（calDateHeaderHtml 加 count 參數；列表/整月/整週分組標題都顯示，與「日」範圍單日標題一致）
// v38：修復事件備注「貪婪」吞掉緊隨其後的 ## HOLIDAY 原文（Remark 正則改非貪婪；解析時事件塊在 ## HOLIDAY 處截斷、假日塊在 ## EVENT 處截斷，避免字段互相污染）
// v39：跨天行程/假日「逐日展開」——分組收口到唯一入口 calEventsByDate()/calDayItems()（日/週/月/列表共用），
//      修復 by月/列表只認起始日 → 同一天 by日 4 條、by月 3 條。只影響顯示（不改數據）
// v40：月/週「整月/整週」明細自動滾動到選中日（calPickScrollTarget 精確命中→其後最近→其前最近；
//      calScrollListToDate 用 offsetTop 換算避開 .ev-date sticky 干擾；月模式滾 #ev-month-wrap、週/日滾清單自身）
// v41：月/週上下區域改「上區獨立滾動＋下區固定在底部」（與週模式同構）：.ev-split/.ev-split-top/.ev-detail/.ev-hsplit
//      ＋ calBindSplit 拖動分割條即時改 --ev-detail-h（鬆手才落盤 localStorage calDetailH；雙擊復位 30%）。
//      月模式下區不再被月格滾走；滾動目標改為明細自身（#ev-day-list / #ev-grid-list）
// v42：修復日/週模式拖條沉底且拖不動——#ev-grid-list 這條 ID 規則(1,0,0)原寫了 flex/min-height，
//      壓過 .ev-split .ev-detail(0,2,0) 使下區 flex-basis 歸 0 塌成 0 高（拖條被擠到畫面最底、改 CSS 變數無效）。
//      現只保留盒子裝飾，高度一律由 .ev-split 系列決定；橫屏 50/50 改用 .ev-split .ev-split-top 覆寫
// v43：修復月（by月）/週明細「點更早日期不會向前（向上）回滾」——`.ev-date` 是 position:sticky，
//      被吸頂時它的 offsetTop / getBoundingClientRect() 返回的是「位移後」的渲染位置（≈ 當前
//      scrollTop），故算出的目標 scrollTop 恰好＝當前值 → 原地不動（點更晚日期才有效）。
//      現由 calScrollElToTop 讀佈局位置前先臨時摘掉 sticky；列表模式的 scrollIntoView 也改用同一入口。
// v53：「日」範圍日期標題改用 calDateHeaderHtml（補日記按鈕/農曆/倒計時）+ 日記表單加寬（正文主導、三欄並排）；calendar-editor.js/index.html/style.css 改
// v52：日記圖標 hover 顯示內容 tips（複用行程事件 .ev-tip 機制，僅當天有日記時）；calendar-editor.js/app.js 改，bump 讓手機重拉
// v51：新增 ## DIARY 日記（桌面 + LITE 共用結構）：日期標題旁日記按鈕（有日記打勾）、專用日記編輯視窗；
//      calendar-editor.js/app.js/index.html/style.css 改，bump 讓手機重拉
// v85：標籤支援「分類」——標籤資料結構由純字串升級為 {name, cat}（舊資料自動相容）；表單選中標籤可點擊內聯輸入分類，有分類時顯示為「標籤·分類」；列表/假日/日記/tooltip 同步顯示
// v84：修正標籤樣式作用域——.ev-tag-view 提升為全域可用，tooltip/列表/假日/日記一致；並去掉所有 # 前綴
// v83：懸停 tooltip 內的標籤改為與列表一致的膠囊樣式（.ev-tag-view），並去掉 # 前綴；兩端同步
// v82：懸停 tooltip 最大寬度加大 1/3（320px → 426px），兩端同步
// v81：懸停 tooltip 的備註區最大高度加大（200px → 320px），讓長備註顯示更完整；兩端同步
// v80：假日地區/類型標籤從膠囊形改為圓角矩形（border-radius 999px → 6px），兩端同步
// v79：行程/假日/日記的標題與備註支持基礎 Markdown 渲染（renderMarkdown），兩端視覺一致；
//      calendar-editor.js / style.css 改，bump 讓手機重拉（桌面同步改 calendar-editor.js / index.html）
// v78：年視圖「今天所在月份」卡片加金色外框描邊——renderCalYear 給含今天的月份卡片加 .cur-month
//      類別；style.css 加 .ev-year-month.cur-month 金色 box-shadow 外框。calendar-editor.js/style.css
//      改，bump 讓手機重拉（桌面同樣改 tlRenderYear + index.html）
// v77：年視圖下方明細（表身）預設「整年」（calScope 預設 'full' 僅年視圖；月/週/日仍 'day'）：
//      桌面 tlCalScope 初始 'full' ＋ tlSetMode 年→full 其餘→day；LITE app.js calScope 'full' ＋ setCalMode 同款。
//      calendar-editor.js / app.js 改，bump 讓手機重拉
// v76：預設設定調整（依使用者截圖，桌面＋LITE 兩端同步）：①預設視圖 'month'→'year'；
//      ②HOLIDAY 地區過濾 ['cn']→[]（預設不顯示任何地區假日）；③REPEAT 三態 'some'→'next'
//      （只顯示未來最近一次）；④「只顯示未完成」預設關→開（calUndoneOnly 缺省回退 true）。
//      app.js / calendar-editor.js 改，bump 讓手機重拉
// v75：列表模式「框選日（金色描邊）」修正——原邏輯把「今天無行程 → 回退最近未來日」的結果同時用於
//      滾動與框選、且寫回 calListSel，導致今天沒有行程時卻把未來某天框金邊。改為：框選僅在錨點日
//      （今天 / < > 導航日）真有分組時才生效，回退值只作滾動定位、不寫回；< > 導航在錨點日缺失時以
//      「最近未來日」為基準。calendar-editor.js 改，bump 讓手機重拉
// v74：把「只顯示未完成」從「只列表模式」提升為「全模式生效」（年/月/週/日/列表）——收口於共享過濾鏈
//      calEventShown（所有「按日期分組」入口統一走這裡），圖例勾選框移出 calMode==='list' 守衛；
//      renderEventsList 的冗餘再過濾移除，單一可信來源。calendar-editor.js/app.js 改，bump 讓手機重拉
// v73：修正年視圖「年」範圍明細只顯示某一個月——renderCalYearDayList 的 full 分支一律沿用選中日
//      所在月份（prefix=YYYY-MM），年模式下應取整年（prefix=YYYY、重複展開窗口＝整年）；空態文案也
//      由「本月沒有行程」改為年模式「本年沒有行程」。calendar-editor.js 改，bump 讓手機重拉
// v72：列表模式新增「只顯示未完成」勾選（在「只顯示日記」旁）——勾選後隱藏已完成（done ✓）的行程，
//      只看未完成；假日無完成態不受影響。純 UI 偏好（內存 + localStorage 鍵 calUndoneOnly，絕不寫回
//      calendar.md），只在列表模式生效；renderEventsList 過濾後為空顯示「沒有未完成的行程」空態；
//      calendar-editor.js/app.js(state.calUndoneOnly) 改，bump 讓手機重拉
// v71：修正 REPEAT 三態的 some「未來4次」被當前視圖窗口裁剪——calEventOccurrences 的 repeat 分支在
//      展開前臨時切換到寬窗口（2000-01-01..2100-01-01）再截取「最近前一次+未來4次」，用完恢復原窗口；
//      calendar-editor.js 改，bump 讓手機重拉
// v70：REPEAT 勾選框改為「三態」——未勾選(none)＝完全隱藏全部；半勾選(next)＝只顯示「今天及之後最近
//      一次」（未來最近待生效）；全勾選(some)＝最近的前一次(date<今天)＋未來4次(date>=今天)（最多5次）。
//      calEventVisible 僅判 none 才隱藏；收斂邏輯在 calEventOccurrences 的 repeat 分支（none 回[]、
//      next 回最小>=今天的1次、some 回 past[past.length-1]+future.slice(0,4)）；圖例 checkbox 改
//      onclick="calCycleRepeat()" 循環 none→next→some→none，indeterminate 表半勾選/checked 表全勾選；
//      calSetCategoryChecked 移除 repeat 分支、新增 calCycleRepeat；calendar-editor.js/app.js(state.calShowRepeat) 改，bump 讓手機重拉
// v69：REPEAT 勾選框語意改為「顯示幾次」——勾選＝顯示全部發生日（多次）；取消勾選＝只顯示「今天及之後
//      最近的一次」（未來最近待生效），不再整體隱藏。calEventVisible 對重複行程永遠 return true，
//      收斂邏輯移入 calEventOccurrences（勾選回全部、未勾選回最近一次）；圖例 tooltip 同步改；
//      calendar-editor.js 改，bump 讓手機重拉
// v68：跨天行程的懸停提示框（tips）與「詳情」浮層也顯示「(第幾天/共幾天)」——calTipHtml/calShowTip 加
//      occDate 參數＋緩存 key 改 uid@occDate（跨天同 uid 多天不串檔）；calSpanChipHtml 加 occDate 並在兩個
//      div 加 data-occ-date；月格 chip、時間網格全天條/定時塊、列表行、詳情浮層觸發點全補 data-occ-date；
//      app.js 兩處監聽改傳 data-occ-date；calendar-editor.js/app.js 改，bump 讓手機重拉
// v67：跨天行程/跨天節日標題後顯示「(第幾天/共幾天)」（如 回上海 (3/7)）——列表行、假日列、時間網格
//      （全天條／定時塊／假期條）全覆蓋；新增 calSpanDaySuffix（由「出現日」直接算序號，呼叫方不必
//      握有 occurrence 的 idx/total）；calSpanSuffix 統一改帶括號；calendar-editor.js 改，bump 讓手機重拉
// v66：年視圖修復「週日整列消失」——.ev-year-grid 由 repeat(7,1fr) 改 repeat(7,minmax(0,1fr))，
//      並放開 .ev-year-day/.n 的 min-width（1fr=minmax(auto,1fr)，被 min-width:18px 頂住使 7 列最小需 146px
//      > 手機卡片內寬 ~110px，第 7 列溢出被裁，表頭少了「日」）；style.css 改，bump 讓手機重拉
// v65：週/日檢視「欄頭日期旁」也顯示 📕 日記標記；月格標記與欄頭標記收成同一入口/同一類
//      （calDiaryMarkHtml + .ev-diary-mark，原 .ev-cell-diary 更名）；calendar-editor.js/style.css 改，bump 讓手機重拉
// v64：月格「當天有日記」標記——有日記的日期在日期數字旁顯示 📕（純顯示，不掛 onclick）；
//      calendar-editor.js/style.css 改，bump 讓手機重拉
// v63：「只顯示日記」正文不再截斷——去掉舊的「3 行 / 120 字 + 省略號」上限，改為完整渲染、靠列錶整體滾動條查看
//      （calDiaryPreview → calDiaryBody）；calendar-editor.js 改，bump 讓手機重拉
// v111：子事件 checkbox 框線加粗金黃（1px var(--border) → 2px #fbbf24），深色主題下清晰可見；style.css 改，bump 讓手機重拉
// v110：術語（term）渲染移植到 Lite —— calRenderInlineMarkdown（標題）＋ calRenderNotes（備註）接入 calRenderTermDefs
//      （[[term]]／[[term:釋義]]／[[term:釋義:領域]] 立體金膠囊＋tooltip＋內嵌領域小膠囊；dl/cp/裸日期排除、跳代碼圍欄）；
//      style.css 新增 .tl-term-cap/.tl-term-domain。calendar-editor.js/style.css/sw.js 改，bump 讓手機重拉
// v109：Lite 行程列表补充备注 checkbox 数量胶囊与跨天模式字母胶囊；calendar-editor.js/style.css 改，bump 让手机重拉
// v113：修復 ## DIARY 被誤解析為行程事件（帶勾選框）的問題——parseCalendarEvents/parseCalendarHolidays 切塊時一併在 ## DIARY 處截斷，與 parseCalendarDiaries 已在 ## EVENT/## HOLIDAY 處截斷對齊；calendar-editor.js 改，bump 讓手機重拉
// v114：帶文字的分割線（與桌面端同一套私有語法）——整行「--- 文字 ---」（星號／下劃線三種記號同、首尾須同款）在 marked 前提成 %%HRTEXT_n%% 佔位符（跳代碼圍欄、前後補空行確保獨佔一段），渲染後還原成 span.hr-text＋標籤過 parseInline；style.css 加 .hr-text（橫線左右各半由偽元素畫、顏色取 currentColor 混色，不依賴背景遮罩）。md-renderer.js/style.css 改，bump 讓手機重拉
// v115：每事件「只顯示該事件未完成的 checkbox 子事件」開關（與桌面對齊）——列表/日/週/月共用列的標題尾加金色膠囊 ☐/☑（.ev-undone-filter-btn），點擊在該列 toggle .only-undone-checks，CSS 讓 .ev-md-check.done 整行隐藏；偏好存 localStorage（calUndoneChecksByEvent，以 uid 為鍵，只影響顯示、絕不改寫 calendar.md）；委派分支必須排在 data-ev-edit 前否則被整列選單吃掉；calendar-editor.js/style.css 改，bump 讓手機重拉
// v116：LITE 便利貼（翻頁模式，calendar.md 專用）——combo 菜單新增「🗒 便利貼（翻頁）」動作項，平時不顯示、按下才開；
//      資料源＝行程的 `- sticky: \`N\``（N>0 展開 N 張）；翻頁/清單開關/每張背景色·透明度·字色·字重·字級/只顯示未完成 checkbox/
//      上次頁次全部存 localStorage（每份 calendar.md 各自一份），只讀不寫 calendar.md（checkbox 仍走編輯緩衝→保存）；
//      行程表單補「便利貼張數」欄位（載入＋存檔保留）；新增 sticky-notes.js，index.html/style.css/app.js/calendar-editor.js/sw.js 改，bump 讓手機重拉
// v117：LITE 備註可編輯化（與桌面同口徑）——非 checkbox 的「最小 MD 區塊」注入 ✎ 圓點、checkbox 行加行內 ✎；
//      底部彈層可編輯區塊原文／子事件（多行＝拆分，第一行保留勾選狀態）／＋☐ 加入子事件；清空保存＝刪除（先確認）。
//      便利貼 meta 補＋☐ 與逐張 ☐/☑「只看未完成」，列表行補＋☐；時間格因只顯示前 400 字，維持唯讀避免截斷回寫。
//      calendar-editor.js/sticky-notes.js/index.html/style.css/app.js/sw.js 改，bump 讓手機重拉
// v118：LITE 便利貼翻頁手勢——整個彈層支援手指左右滑（touchmove 軸鎖定＋橫滑 preventDefault），
//      移除卡片兩側 ‹ › 常駐按鈕與其 44px 預留內距，正文恢復全寬；底部翻頁鈕與鍵盤方向鍵保留。
//      index.html/style.css/sticky-notes.js 改，bump 讓手機重拉
// v119：LITE 便利貼設定持久化補強——除 lastId（標題|日期|序號）外另存 lastIdx，標題／日期被改導致身分認不到時
//      退回上次停留的頁次而非一律回第 1 張；設定面板提示改為明示「開關/樣式/上次頁次會自動記住」。
//      sticky-notes.js/index.html/sw.js 改，bump 讓手機重拉
// v120：修復便利貼備註在正文含 ``` 處被截斷——Remark/content 解析改為 CommonMark 圍欄規則（整行 3+ 反引號、
//      閉合長度 ≥ 開啟），寫入時圍欄長度動態取 max(3, 正文最長反引號串+1)，與桌面 calendar 插件一致；
//      桌面已寫出的 4 反引號 Remark 內含行內 ``` 時不再吞掉後續內容。calendar-editor.js 改，bump 讓手機重拉
// v121：LITE 便利貼／行程備註的表格區塊支援「MD 表格網格編輯器」——點表格區塊的 ✎ 圓點直接開格子網格
//      （＋行／列、建立空白表、改 Markdown 原文），格子改動即時寫回區塊 textarea，保存仍走既有區間回寫；
//      新增 md-table-grid.js（桌面引擎的鏡像），index.html/style.css/calendar-editor.js/sw.js 改，bump 讓手機重拉
// v122：LITE 便利貼「＋☐」改成三模式下拉（＋☐▾ → checkbox 子事件／MD 表格／自由編輯），
//      對齊桌面便利貼；表格入口從零建空白網格、加入後不關窗可連續建立。
//      index.html/style.css/sticky-notes.js/calendar-editor.js 改，bump 讓手機重拉
// v123：手機 LITE 認 calendar 檔改為「檔名 calendar*.md 前綴匹配」（原本只認 calendar.md）——
//      calendar-event-draft.md 等草稿/分包檔可直接以行程方式開啟編輯；並補上「重畫整份文件時
//      保留 ## TAGS / ## INCLUDE 元區塊」（原本會被整段清掉）。calendar-editor.js/sticky-notes.js/
//      index.html/sw.js 改，bump 讓手機重拉
// v124：行程行新增「便利貼徽標」（該行程設了 - sticky: N（N>0）才顯示，與桌面 calendar 清單行同一位置＋同一圖示）；
//      點徽標＝開便利貼並跳到該行程的第一張（原本只會回到上次停留的那張）。
//      calendar-editor.js/style.css/sticky-notes.js/sw.js 改，bump 讓手機重拉
// v125：手機 LITE 多檔聯運——開啟 calendar*.md 主檔後，可用行程工具列「📎 加入档案」多次/多選載入
//      其它 calendar*.md（只讀併入顯示，不寫回主檔；iCloud 無法一次全載，故採分段多次加入）。include 事件
//      標 ro+⛔、禁用編輯/刪除/勾選，內容快取 localStorage（按主檔名），重開主檔自動重併。
//      app.js/calendar-editor.js/index.html/style.css/sw.js 改，bump 讓手機重拉
// v126：便利貼（翻頁）清單改用「主档 + include 只讀事件」併集建目錄——修「點 include 事件的便利貼徽標
//      卻翻不到、顯示別張」的 bug（原 calStickyBuildCatalog 只解析 elements.editor.value 主檔）。
//      便利貼內的寫入（＋☐/✎/勾選）對 ro 事件一律攔阻並提示。
//      sticky-notes.js/calendar-editor.js/sw.js 改，bump 讓手機重拉
// v127：便利貼加上「來源檔案徽標」📄 <檔名>（對齊桌面便利貼 #docBadge 的做法）——只有來自
//      「📎 加入檔案」的只讀聯運行程才顯示，金色虛線膠囊，右上角不佔位；翻頁清單同名項也加 📄 記號。
//      非聯運便利貼（主档）完全看不出差別。sticky-notes.js/index.html/style.css/sw.js 改，bump 讓手機重拉
// v128：權限與桌面對齊——聯運（include）行程只鎖「行程本體」（標題／日期／刪除／完成），
//      **便利貼內容可改**：勾子事件、＋☐ 加子事件/表格/文本、編輯區塊與子事件都開放，
//      寫回只動來源檔「那一個 ## EVENT 區塊」的 Remark（其餘原文逐字保留），
//      內容存本機快取並在 📎 chip 打 ● 出現 ↓ 匯出（覆寫原檔才真正落回 iCloud）。
//      calendar-editor.js/app.js/sticky-notes.js/style.css/sw.js 改，bump 讓手機重拉
// v129：「保存」鍵納入聯運檔——只改聯運檔時保存鍵不再灰掉（狀態列顯示「● N 個聯運檔未寫回」），
//      按下即匯出；行動端把「主檔＋全部待寫回聯運檔」塞進**同一次分享面板**（選一次資料夾全部存回），
//      桌面 Chromium 逐檔 picker 直接寫回。取消（AbortError）整批不標已存。
//      app.js/calendar-editor.js/sw.js 改，bump 讓手機重拉
// v130：「開啟」與「📎 加入檔案」合併成單一入口——按一次「開啟」可多選檔案，
//      calendar.md（不分大小寫）優先當主檔＝行程本體可編輯，其餘 calendar*.md 自動成為只讀聯運
//      （行程本體不可編輯，只有便利貼內容可改）。整組替換舊聯運清單；有未匯出修改時先確認。
//      工具列的 📎 按鈕與其隱藏 input 移除。index.html/app.js/calendar-editor.js/sw.js 改，bump 讓手機重拉
// v131：LITE 行程檢視的備註可寫性對齊桌面——include(ro) 行程在「行程檢視」的備註降級為唯讀
//      （不給區塊 ✎／子事件 ✎，勾選與各編輯入口一律攔下並提示去便利貼改）；便利貼那邊仍可改並寫回來源檔。
//      兩邊共用同一組編輯函式，靠 DOM 歸屬（#calStickyOverlay）判斷這次動作來自哪個介面。
//      calendar-editor.js/sticky-notes.js/sw.js 改，bump 讓手機重拉
// v132：combo 選單新增三項——「＋ 建立 calendar 檔案」（前綴固定 calendar-，建空檔→設為當前文檔並標髒，
//      資料未載入也能用，按「保存」存回 iCloud）、「＋ 新建便利貼」（標題＋寫入檔案下拉：主檔或已併入聯運檔，
//      sticky=1 新行程，建好跳轉翻頁）、便利貼 ☰ 清單「🗑 删除便利貼」（刪當前翻頁那張，主檔→編輯緩衝、
//      ro 聯運→來源檔快取標髒，window.confirm 確認）。calendar-editor.js/sticky-notes.js/index.html/style.css/app.js/sw.js 改
// v141：狀態列版本號同時顯示 SW 版本——頁面透過 MessageChannel 問 SW（GET_VERSION），
//      SW 回 CACHE_NAME 尾碼，顯示成「v0.7.44 · sw.js v141」。
//      app.js/sw.js 改，bump 讓手機重拉
// v142：📎 聯運檔案清單從工具列下方搬進 combo 菜單——平時收合不占畫面，點「📎 聯運檔案 ▸」展開看 chip
//      清單（含 dirty ● / ↓ 匯出 / ✕ 移除）；數量與 dirty 狀態同步顯示在 toggle 按鈕上。
//      index.html/style.css/calendar-editor.js/sw.js 改，bump 讓手機重拉
// v143：📅 事件過濾（EVENT/HOLIDAY/REPEAT/只顯示未完成）與 🏷 標籤過濾 一併搬進 combo 菜單——
//      平時全部收合不占畫面，各自獨立 toggle 展開；combo 關閉時自動把三個面板都收回去。
//      index.html/style.css/calendar-editor.js/sw.js 改，bump 讓手機重拉
// v144：＋ 新增行程 也搬進 combo 菜單——工具列移除獨立按鈕，改在 combo 最底部用主動作樣式顯示；
//      點擊直接呼叫 openEventForm(null)，預設日期為今天。
//      index.html/style.css/calendar-editor.js/sw.js 改，bump 讓手機重拉
// v145：📱 啟動恢復草稿時（iOS 關閉前的自動備份），若是 calendar.md 自動切 events 視圖並滾到今天——
//      原本 restoreDraft() 只恢復文字與檔名、不做資料感知分派，就算草稿是 calendar.md 也停留
//      在 edit/split 視圖；補一行 dispatchDataAwareEditor() 即串起 setView('events') →
//      updatePreview → calStartupAutoScrollDone 守衛 → calAutoScrollToTodayPending →
//      renderEventsContent 雙 rAF 後滾到今天（月視圖置今日格於中央、列表視圖滾到最近今日）。
//      app.js 改，bump 讓手機重拉
// v146：修復啟動自動滾今天不生效的兩個 race condition——
//      (1) restoreDraft() 先 dispatchDataAwareEditor() 跑 render → init() 又 setView() 再跑一次，
//          第二次消費 calAutoScrollToTodayPending（已是 false）→ 不滾；改為 restoreDraft 只設
//          state.view='events'，讓 init() 走單次 setView 即可。
//      (2) 双 rAF 不夠——panel.offsetHeight 還沒出來就執行滾；改 desktop 同套路徑的 waitPane
//          迴圈（最多 120 帧）確保滾動容器真有高度才滾。
//      app.js/calendar-editor.js 改，bump 讓手機重拉
// v147：月視圖下方「今日行程列表」也要滾到今日——原來只在 calScope==='full' 時才滾，
//      預設月視圖 calScope='day'（setCalMode 設的），導致「行事曆（上）滾了、日程事件（下）沒滾」；
//      改為 month 模式只要有 elements.evDayList 就滾。calendar-editor.js 改，bump 讓手機重拉
// v148：修復「多选開啟（含 calendar.md）不滚到今天」的回歸——openSingleFile 那次渲染已消費掉
//      calAutoScrollToTodayPending（startup 守衛只觸發一次），隨後 calReplaceIncludes 重建列表把滾動
//      重置到頂部、flag 已為 false 不再滾；改在 calReplaceIncludes 的「最終併入後」渲染前重設 flag。
//      calendar-editor.js 改，bump 讓手機重拉
// v161：手機 LITE 只讀（ro / include）事件的「完成」checkbox 補視覺暗化——HTML 早已加 disabled（不觸發
//       change/click，故本就點不動），但缺 .ev-check:disabled 暗化 CSS，導致看起來「亮的但點不動」；
//       補 .ev-item .ev-check:disabled { cursor:default; opacity:.45 } 對齊桌面。style.css 改，bump 讓手機重拉
// v162：手機版主版本號升版 0 → 1（1.8.0）——APP_VERSION 與 manifest.json 長期停在 0.x 不恰當；
//       app.js APP_VERSION '0.7.64'→'1.8.0'、manifest.json version '0.8.0'→'1.8.0' 拉齊（原兩者已不同步）；
//       CACHE_NAME 跟進 v161→v162（app.js 內容變更，須讓手機重拉最新資源）。純版本號維護，無功能變動。
// v163：頂欄「保存」按鈕改為 combo——主按鈕＝保存全部（原行為），右側 ▾ 下拉可選單一檔案保存
//       （只存主檔 / 只存某個聯運檔），dirty 角標隨之遞減。app.js/style.css/index.html 改，bump 讓手機重拉；
//       APP_VERSION 與 manifest.json 同步 1.8.0→1.8.1。
// v164：修正保存 combo 下拉選單定位——原 right:0 讓選單向左延伸出螢幕左緣、裁掉檔名開頭；
//       改 left:0（按鈕在頂部最左，向右展開）並加 max-width 防極窄屏溢出。純 style.css 改，bump 讓手機重拉；
//       APP_VERSION 與 manifest.json 同步 1.8.1→1.8.2。
// v165：列表模式按「今天」、今天無行程時不再「一動不動」——calQueueScrollActiveViewToToday 的 list 分支
//       原把 target 限定為「今天那天的 .ev-date 頭」，今天無行程→target=null→整個滾動流程被略過；
//       改為「只要有任一有行程的日期就放行」。scrollToNearestDate 同步由「只找最近未來日」改為
//       「取離今天絕對距離最小的有行程日」（過去/未來皆可，天數相同取較早日），並補 calDayDiff 輔助。
//       calendar-editor.js 改，bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.8.2→1.8.3。
// v166：收緊列表事件項「內容行」行盒——原 TERM 膠囊 line-height 1.7（高 ~25px）、標籤膠囊 line-height 1.35 + padding 3px、
//       ✎ 最小高 17px，把標題行（被撐到 ~48px）與 notes 內 checkbox 子事件行（被撐到 ~25px）整行撐高，視覺上「內容行間距太大」。
//       改 TERM 膠囊 line-height 1.7→1.3 + padding 0 .55em→0 .5em + font .9em→.88em、標籤膠囊 line-height 1.35→1.2 + padding 3px 12px→2px 10px、
//       ✎ 最小 17px→15px + vertical-align -.2em→-.15em；行盒降約 24%（checkbox 子事件行 25→19px、TERM 膠囊 25→17-20px）。
//       純 style.css 改，bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.8.3→1.8.4。
// v167：進一步收緊列表事件項「內容行」行盒（上輪 v166 使用者仍嫌鬆）——在 v166 基礎上再降 line-height 與膠囊尺寸：
//       .ev-title 顯式 line-height 1.3、.ev-notes line-height 1.35；TERM 膠囊 line-height 1.3→1.15 + padding 0 .5em→0 .42em + font .88em→.85em、
//       TERM 領域小膠囊 line-height 1.6→1.15 + padding 0 .4em→0 .35em + font .76em→.72em；標籤膠囊 padding 2px 10px→1px 8px + line-height 1.2→1.1；
//       ✎/MD 編輯圓點 width/height 1.3em→1.2em + min 15px→13px + font .7em→.62em。
//       實測（Electron 真引擎）：checkbox 子事件行盒 19→18px、TERM 膠囊(標題)20→17px、(notes)17→14px、標籤 20→17px、✎ 15→13px、標題行 45→43px，
//       事件內容行(18px) 已小於事件間距(~21px＝padding 10+10 + 1px border)，符合「內容行距應小於事件間距」的原訴求。
//       純 style.css 改，bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.8.4→1.8.5。
// v168：年視圖「今天」滾動邏輯對齊列表模式——原年模式下方「全年行程列表」按 today 滾動走 calScrollListToDate
//       （calPickScrollTarget 只偏好「未來日」），今天無行程時定位不確定、且與列表模式的「絕對距離最近、tie 取較早」不一致。
//       改為呼叫與列表模式同款的 scrollToNearestDate(elements.evYearDayList)：今天無行程時滾到「離今天絕對距離最小且有行程」的那天
//       （過去/未來皆可、天數相同取較早），與 v165 列表邏輯完全一致。年網格本身仍由 calScrollYearToCurrentMonth 置中當月，不受影響。
//       calendar-editor.js 改，bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.8.5→1.8.6。
// v169：便利貼（兩端）下拉選單支援搜尋——LITE `#calStickySheet` 與桌面 `#tlStickyMenu` 各加一個搜尋框，
//       輸入即過濾清單：LITE 匹配「標題（去裝飾）＋ 內容(notes)」、桌面匹配「標題＋日期＋內容」，皆不區分大小寫；
//       LITE 清單標題同步顯示「符合 N 項」、無符合時提示「沒有符合「xxx」的便利貼」；兩端開啟選單時清空搜尋框。
//       實作：LITE 在 sticky-notes.js 增 calStickyMatchQuery ＋ 改 calStickyRenderSheetList（oninput 觸發）、
//       index.html 加 #calStickySearch、style.css 加 .cal-sticky-search；桌面在 index.html 改 tlRenderStickyMenuList
//       （oninput 觸發）＋ 加 #tlStickySearch ＋ 加 .ev-sticky-search。清單重繪只替換列表容器、不動搜尋框，故輸入焦點不丟。
//       LITE sticky-notes.js/index.html/style.css 改，bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.8.6→1.8.7。
// v170：便利貼搜尋升級為 combo 搜尋框（定位開關）——在搜尋框旁加「📍 定位」開關：有搜尋內容時預設開啟（可手動關）、
//       無內容時固定關閉（disabled，不可開啟）。開啟時在便利貼「渲染模式」把搜尋詞以 <mark class="search-highlight">
//       金底高亮標示（LITE 標題＋內容；桌面便利貼窗 #body/#title 同樣高亮），方便快速查找結果。
//       實作：LITE sticky-notes.js 增 calStickyOnSearchInput/calStickyToggleLocate/calStickySyncLocate/calStickyWrap ＋
//       calStickyRenderPage 渲染模式注入高亮；index.html 加 #calStickyLocateBtn、style.css 加 .cal-sticky-locate ＋
//       search-highlight。桌面同款 combo（index.html 加 #tlStickyLocateBtn ＋ .ev-sticky-locate）並經由新 IPC
//       sticky-note-locate（windows.js 廣播給所有便利貼窗）／sticky-note-locate-get（新窗啟動補種）把定位詞送進
//       desktop-note.js 的 noteApplyHighlight；刷新載荷亦帶 hl（tlPushStickyRefreshes / refresh-complete）。
//       LITE index.html/sticky-notes.js/style.css 改，bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.8.7→1.8.8。
// v171：搜尋高亮改 reverse 渲染（承接 v170）——使用者回饋金底高亮與 TERM 術語膠囊顏色太近，改為「字/底對調」：
//       高標底＝便利貼字色(--note-fg / --cal-sticky-fg)、高標字＝紙張實色(--note-bg / --cal-sticky-bg)，
//       與金色膠囊明確區分，對比度由便利貼自身字/底配對保證（深淺便條皆清楚）。
//       實作：desktop-note.js applyColor 增設 --note-bg（tint 實色 100）；LITE calStickyApplyStyle 增設 --cal-sticky-bg；
//       desktop-note.html 與 style.css 的 .search-highlight 由金底黑字改為 var(--note-fg/--cal-sticky-fg) 底 + 紙色字。
//       LITE sticky-notes.js/style.css 改，bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.8.8→1.8.9。
// v172：便利貼設定可攜 JSON（承接「改程式／重開後設定不見」）——LITE localStorage 對 origin + 檔名敏感，
//       換 port／LAN IP 或清網站資料就整份消失。便利貼 ☰ 清單新增「📥 載入設定 JSON／📤 匯出設定 JSON」：
//       匯出檔名 sticky-notes-settings-<calendar檔名>.json，內含每張樣式、關閉清單、上次頁次；
//       載入時同時認得桌面原生存檔 sticky-notes-state.json（自動逐筆轉換），確認後取代目前 calendar 檔的 storage。
//       轉換與欄位驗證抽成共用 sticky-settings.js（桌面主程序 require 同一份，避免兩端口徑分歧）。
//       LITE index.html/sticky-notes.js/style.css/sticky-settings.js/sw.js 改，bump 讓手機重拉；
//       APP_VERSION 與 manifest.json 同步 1.8.9→1.9.0。
// v184：外框流星（每张便利贴可配置：开关/飞速/大小/形状/颜色/焰尾/彩色）落地——
//       ① 修复关键 bug：--m-color/--m-dur/--m-head/--m-flame 原写在 ::after 伪元素规则里，
//          自身宣告遮蔽继承值 → 颜色/速度/大小/焰尾全失效（流星恒为金 12s 12° 60°）；
//          改挂本体规则 .cal-sticky-note.meteor-on，JS 行内值经继承覆盖才生效。
//       ② 大小(size) 上限 40→120（3×）；环厚 --m-thick 随 size 放大 2→6px。
//       ③ 焰尾(flame) 范围 20–160(8×)→20–200(10×)，head+flame≤320<360 不破。
//       ④ 新增「彩色」(rainbow)：@property --m-hue + hue-rotate(var(--m-hue))，
//          .meteor-rainbow::after 加 meteorHueSpin 动画循环过整圈色相。
//       LITE index.html/style.css/sticky-notes.js/sw.js 改，bump 讓手機重拉；
//       APP_VERSION 與 manifest.json 同步 1.10.1→1.10.2。
// v183：🔔 提醒「view 便利貼」顯示升級——分組標題改走 MD 語意（calStickyViewHeadMd）：行程標題本身是
//       「# …」就照原樣交給渲染器（變成真的標題），純文字標題才補 **粗體**；先前一律包 ** 會讓
//       「# 在我的iPhone上的便利貼草稿」顯示成字面符號。桌面端同步（tlViewStickyHeadMd），
//       投影貼的編輯小圓點另在桌面便利貼窗支援右鍵「複製／找出相同的项目」（LITE 無右鍵功能，維持隱住）。
//       LITE sticky-notes.js/sw.js ＋ 桌面 calendar-editor.js/desktop-note.js/html 改，bump 讓手機重拉；
//       APP_VERSION 與 manifest.json 同步 1.10.0→1.10.1。
// v182：🔔 提醒「view 便利貼」——每次重建便利貼目錄時，把「全部行程（含聯運檔）備註裡帶 [[remind:標題:規則]]
//       的行」彙集成一張排在第一張的投影貼（calStickyViewEntry）：checkbox 只收未完成（- [ ]，已打勾的不必
//       再提醒），列表項／段落／引用／標題沒有完成狀態＝一律收；代碼圍欄內不算；列表項後接非列表行補空行
//       （防 CommonMark lazy continuation 把兩條並成一條）。
//       [[remind:]] 另新增術語渲染（紅框金膠囊＋🔔，規則進 title；calRenderTermDefs）。
//       ⚠️ 投影贴不落盘：样式 calStickyViewPrefsLive／关闭 calStickyViewHidden 只活在本会话，绝不写
//       localStorage；也不给任何异动数据的入口（编辑钮／✎ 小圆点／＋☐／新增／删除全隐，
//       calStickySetEditMode・calStickyEditCurrent・calStickyDeleteCurrent 加守门），浏览功能与一般贴一致。
//       LITE calendar-editor.js/sticky-notes.js/style.css/sw.js 改，bump 讓手機重拉；
//       APP_VERSION 與 manifest.json 同步 1.9.9→1.10.0。
// v181：便利貼內 checkbox 視覺規格化——內框用字體色（var(--cal-sticky-fg)）、外框套金色 #D4AF37，
//       兩框皆用最細 1px 線、緊密嵌套（外框用 box-shadow 0 0 0 1px 直接貼在內框外、無任何間隙），
//       方框大小＝字體大小（width/height:1em，font-size:inherit 隨便利貼字級縮放）。
//       僅作用於便利貼正文 .cal-sticky-body，桌面端同步改 desktop-note.html 的 .ev-cb。
//       LITE style.css/sw.js 改，bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.9.8→1.9.9。
// v180：便利貼「設定資料缺失」提醒改為常駐（不自動關閉）——toast 加 ✕ 關閉鈕，由使用者手動關閉；
//       showToast 加 persistent 參數（第 4 參，預設 false），persistent 時不排程自動消失、顯示 ✕；
//       #toast 結構改成 <span id="toast-msg">＋<button id="toast-close">，.toast 改 flex 並加 .closable（換行＋最大寬度）。
//       LITE index.html/style.css/app.js/sticky-notes.js/sw.js 改，bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.9.7→1.9.8。
// v179：便利貼「設定資料缺失」提醒——手機 LITE 啟動／開啟 calendar 時，若本機 localStorage 找不到該檔的
//       便利貼設定、且本次「開啟」又沒帶入 sticky-notes-settings-*.json，就 toast 提醒使用者去「開啟」一次
//       選 calendar 檔＋該設定 JSON 來還原（承接「換 origin／清網站資料後設定不見」）。
//       判斷點 calStickyHasStoredSettings()（以 storage 鍵是否存在為準）；同一 session 同一 calendar 只提醒一次。
//       LITE app.js/sticky-notes.js/sw.js 改，bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.9.6→1.9.7。
// v178：修正便利貼摺疊 ▸ 標記位置偏移——掃描摺疊塊時外層 for 迴圈在內層跳過整塊後又 i++，
//       漏算「摺疊塊後第一條可見行」，每個前置摺疊塊就讓後面的 ▸ 再往上偏一條可見行
//       （多塊時偏移累積十幾行，出現 tooltip 寫「第 89–91 行」卻畫在第 57 行附近）。
//       改以 while 逐行推進。桌面 desktop-note.js 與 LITE sticky-notes.js 同修，
//       bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.9.5→1.9.6。
// v177：便利貼編輯模式「折疊已完成 checkbox」與既有「只顯示未完成 checkbox」設定聯動——勾選才折疊，
//       未勾選時編輯框顯示全文、行號 1..n、不顯示 chip 與 ▸ 標記；編輯中切換設定立即折疊／還原全文。
//       保存仍沿 LCS 合併隱藏行（未勾選時本來就是全文，無隱藏行）。桌面 desktop-note.js 與
//       LITE sticky-notes.js 同口徑；bump 讓手機重拉，APP_VERSION 與 manifest.json 同步 1.9.4→1.9.5。
// v176：便利貼編輯模式「折疊已完成 checkbox」定稿——折疊不是刪除也不是隱藏：原文行數不變、行號不重排
//       （折 3 行後可見行仍顯示 1,2,5…）；每個摺疊塊在行號邊條縫隙上有 ▸N 標記，點哪塊只展開哪塊；
//       右上角 chip 全部展開／全部折疊（無完成項時不顯示）。保存時沿 LCS 錨點把折疊行按原順序插回全文，
//       折疊期間新增／修改／刪除可見行都不會丟已完成內容；圍欄程式碼塊內的 [x] 不折。
//       桌面 desktop-note.js/html 與 LITE sticky-notes.js/index.html/style.css/app.js 同口徑。
//       bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.9.3→1.9.4。
// v174：手機版「開啟」一次選 calendar.md ＋ sticky-notes-settings-*.json 時，主檔開好就自動套用設定
//       （不必再進便利貼選單按「載入設定 JSON」）；只選設定 JSON 也能套用到目前 calendar 檔；
//       剛啟動還沒開檔時先選設定 JSON → 依 JSON 自帶的 calendarFile 寫入該檔設定槽，開啟後即生效。
//       app.js/sticky-notes.js/sw.js 改，bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.9.1→1.9.2。
// v173：便利貼設定接進主保存流程——改樣式／關閉清單後頂欄「保存」亮角標，
//       按保存時設定 JSON 與主檔、聯運檔一起交付（iOS 逐檔各彈一次分享面板）；
//       交付成功才清角標，取消則保留。頁次不列入比對（翻頁不會亮角標）。
//       app.js/calendar-editor.js/sticky-notes.js 改，bump 讓手機重拉；APP_VERSION 1.9.0→1.9.1。
// v185：🆕 外框流星設定納入「可攜 JSON」與「保存角標比對」——sticky-settings.js 的 pickPrefs 原本只收
//       字體大小/字色/底色/透明度/字重/只看未完成，漏掉 meteor，導致手機匯出設定 JSON 時流星設定被丟掉、
//       改流星也不會亮「保存」角標。現補上（含逐欄夾值＋白名單形狀）。
// v186→v187：🆕 需求更正——取消「開啟後自動滾到尾部」開關（scrollEnd），
//       改為統一行為：每張便利貼記住並還原「上次離開前」的捲動位置（scrollPos，非設定項、不進可攜 JSON）。
//       sticky-notes.js / index.html 改，bump 讓手機重拉；APP_VERSION 與 manifest.json 同步 1.10.4→1.10.5。
// v187→v188：🆕 VIEW 便利貼「啟動通知」——規則新增 notify（通知訊息）＋ notifySeconds（保持秒數，預設 15），
//       便利貼啟動時先把勾了通知的 VIEW 贴以外框閃爍依序顯示，秒數到或按 ✕ 關閉後才進正常顯示。
//       sticky-notes.js / index.html / style.css 改；APP_VERSION 與 manifest 同步 1.10.5→1.10.6。
// v188→v189：🔧 啟動通知的外框閃爍改為「明顯硬閃爍」——亮態 4px 亮金環＋強發光（不透明度 1），
//       滅態光環完全消失，42%→44% 硬切（≈16ms 瞬跳），週期 .8s（≈1.25 次/秒），對比遠強於原本的「呼吸」。
//       style.css 改（桌面 desktop-note.html 同步）；APP_VERSION 與 manifest 同步 1.10.6→1.10.7。
// v189→v190：🔧 啟動通知仍看不到閃爍——根因是 #note(inset:0 填滿視窗) 與 .cal-sticky-note(flex:1 撐滿＋overflow:hidden)
//       上「向外 box-shadow」會被視窗/卡片邊界裁掉，視窗內根本看不到，只剩 1px 邊框色在黃底上的微弱變化。
//       改為 ::before 偽元素（inset:0 在卡片內、不被裁）畫 6px 亮白粗邊＋內發光＋微白染，整層 opacity 硬切閃爍；
//       亮白色在黃底上對比最高。桌面 desktop-note.html 與 LITE style.css 同步；APP_VERSION/manifest 1.10.7→1.10.8。
// v190→v191：🔧 流星「焰火長度」(flame 角寬) 下限 20°→10°（用戶設到最短仍嫌長，再減半）；上限與預設不變。
//       index.html(滑桿 min) / sticky-notes.js / sticky-settings.js 三處 LITE 前端改，bump 讓手機重拉；APP_VERSION/manifest 1.10.8→1.10.9。
// v191→v192：🔧 流星「焰火長度」(flame 角寬) 下限 10°→1°（用戶接受角度對應長度，但要求最小角度 1°）；滑桿 step 5→1 以便小角度微調；上限與預設不變。
//       index.html(滑桿 min/step) / sticky-notes.js / sticky-settings.js 三處 LITE 前端改，bump 讓手機重拉；APP_VERSION/manifest 1.10.9→1.10.10。
// v192→v193：🔧 流星「焰火長度」(flame) 由「圈上的角度(deg)」改為「亮頭+拖尾總可見長度(px)」，渲染端依便利貼周長反推角度，使任何尺寸便利貼上總長一致（預設 160px≈10中文字、範圍 10–600）。
//       index.html(滑桿 min/max/step/value 與標籤) / sticky-notes.js(applyStyle+normalize+sync+listener) / sticky-settings.js(夾值) 改，bump 讓手機重拉；APP_VERSION/manifest 1.10.10→1.10.11。
// v193→v194：🔧 修正 flame=總長預算的實作——亮頭不再固定 12° 吃掉預算（否則 flame 設很小仍只見亮頭），改為亮頭不超過總長一半、隨預算縮放，使 flame=10px 真的≈10px。
//       sticky-notes.js(applyStyle 頭/尾切分) 改，bump 讓手機重拉；APP_VERSION/manifest 1.10.11→1.10.12。
// v194→v195：🔧 VIEW 投影贴非 task 行（段落/列表/标题/含 [[…]] 胶囊的行）也补一颗只读 .ev-md-edit 圆点（与 checkbox 行同口径，右键 复制/找出相同），
//       修正「VIEW 便利贴的非 task 行没有编辑小圆点」的不一致（view-sticky-rules.js::groupsToHtml 改）。桌面 desktop-note.html 加 .md-unit>.ev-md-edit 凹槽定位；
//       LITE 端 .cal-sticky-view 本就隐藏所有 VIEW 圆点，本次不变。bump 让手机重拉 view-sticky-rules.js；APP_VERSION/manifest 1.10.12→1.10.13。
// v196（2026-10-30）：VIEW 投影贴的非 task 行改为按「最小 MD 单元」分组（连续 list/para/quote 合并成 1 个 .md-unit + 1 颗圆点），与来源便利贴 tlSplitMdBlocks 口径一致；
//       圆点 data-text 携带整块原文（多行 \n 连接）。桌面 desktop-note.js find-same 增加整块比对分支。APP_VERSION/manifest 1.10.13→1.10.14。
//       同版追加：.md-unit 补 data-start/data-end（0-based 行区间），供桌面便利贴窗「找出相同 → 切换」定位并闪烁该区块。LITE 视觉不变。
// v197（2026-10-30）：VIEW 便利贴「搜索段落」多段落能力——一条规则可含多段（每段＝一个完整搜索），结果按序显示为多个「段落 N」区块；
//       引擎 view-sticky-rules.js（normalizeRule 增 segments／buildRef 多段渲染，单段与 🔔 外观不变）＋ 维护窗 view-sticky-rules.html（段落列表＋每段条件编辑）。
//       /vsr.js 引擎经桌面共享、LITE 同款渲染，故 bump + 刷新 ?v 戳让手机重拉；APP_VERSION/manifest 1.10.14→1.10.15。
// v200（2026-11-02）：VIEW 多段落便利贴新增「顺序平铺／页签方式」随时切换（便利贴正文内控件，偏好记忆在 localStorage）；
//       LITE 端 calStickyBuildCatalog 自定义 VIEW 携带 ref.html（与桌面同款富渲染，含 .vsr-display 页签结构）、
//       calStickyRenderPage 对 VIEW 改用 html、新增 calStickyInitViewDisplay 点击切换；style.css 补 .vsr-* 样式。
//       /vsr.js 引擎 buildRef 多段落包 .vsr-display（桌面 sticky-note-html IPC 与 LITE 同源），故 bump + 刷新 ?v 让手机重拉；
//       APP_VERSION/manifest 1.10.15→1.10.16。
// v201（2026-11-04）：修 VIEW 投影贴「非 checkbox 单元」漏做建立日／截止／完成标记转换，致 [[cr:…]] 以原文显示
//       （普通便利贴走母本 tlRenderNoteMarkersLines 已正确）。/vsr.js 引擎 nonTaskUnitHtml 补 noteMarkersLines
//       （逐行、跳过代码围栏），bump + 刷新 ?v 戳让手机重拉；顺手把落后的 app.js APP_VERSION 1.10.15
//       与 manifest 1.10.16 一并拉齐到 1.10.17。
// v202（2026-11-04）：行程編輯窗體新增「唯讀模式」——被 include 的外部檔行程（ev.ro）不再 toast 拒絕，
//       改開「檢視行程（唯讀）」：欄位 disabled／備註 readOnly、隱藏寫入與刪除、金色唯讀橫幅標來源檔；
//       calSetEventFormReadonly 為單一可信來源，saveEventForm／deleteEventFromForm／closeEventForm 都有守衛。
//       calendar-editor.js / index.html / style.css 改，bump + 刷新 ?v 戳讓手機重拉；APP_VERSION/manifest 1.10.17→1.10.18。
// v203（2026-11-06）：新增 {gp} / {gp:名稱} 分組標記 —— 連續同名標記行合併成「一個小事件／一顆編輯小圓點」。
//       桌面 calendar-editor.js（tlSplitMdBlocks / tlStripGpMarkers / tlEnsureCrMarkerForBlock）與 LITE
//       calendar-editor.js（calSplitMdBlocks / calStripGpMarkers）同口徑；共享引擎 view-sticky-rules.js 的
//       groupHitsIntoUnits 也以 gp 組為 1 個 .vsr-sort-unit，VIEW 排序不會把 5 行當 5 個小事件。
//       bump + 刷新 /vsr.js 與 calendar-editor.js 的 ?v 戳讓手機重拉；APP_VERSION/manifest 1.10.18→1.10.19。
// v204（2026-11-06）：編輯內容區塊新增「group 啟用（唯一小事件）」勾選 —— 預設不啟用，勾選後保存時
//       逐行行尾補 {gp}，整塊視為一個小事件；原本已整組時預勾，取消可拆組。桌面主窗／便利貼窗／LITE
//       三端同口徑（tlApplyGroupMarkers / noteApplyGroupMarkers / calApplyGroupMarkers）。
//       style.css / index.html / app.js / calendar-editor.js 皆有改動 → 全部 ?v 戳刷為 lite-group-20261106；
//       APP_VERSION/manifest 1.10.19→1.10.20。
// v205（2026-11-06）：group 啟用勾選補齊「加入子事件（CheckBox）」與「編輯子事件（CheckBox）」兩種模式
//       （桌面主窗／便利貼窗／LITE 三端同口徑）：勾選後把整批生成的 - [ ] 行逐行補 {gp}，整批＝一個唯一小事件；
//       原本整組預勾、取消拆組；表格網格與自由文本新增不提供。?v 戳刷為 lite-group2-20261106；
//       APP_VERSION/manifest 1.10.20→1.10.21。
// v206（2026-11-06）：修正「gp 群組內的 checkbox 前面多一個 . 項目符號」。根因＝可編輯分塊視圖的 gp 區塊
//       直接把 - [ ] 原文餵 renderMarkdown（漏了 tlNotesWithChecks/calNotesWithChecks 那一層）→ GFM 產 <ul><li>
//       ＋ .body ul li{list-style:disc}；三端（桌面主窗 tlRenderNotes／LITE calRenderNotes／VIEW 引擎
//       nonTaskUnitHtml）都補上自訂 .ev-md-check/.ev-cb 轉換，整組仍只掛一顆編輯圓點、組內不互動。
//       ?v 戳刷為 lite-gpcb-20261106；APP_VERSION/manifest 1.10.21→1.10.22。
// v207（2026-11-06）：寬放 {gp} 標記語法 —— 花括號內開頭是 gp 或 group 即算、大小寫不拘、冒號可省略：
//       {GP}＝{GroUP}＝{gp}；{gp:ABC}＝{gpABC}＝{GROUP:ABC}；{gp1}＝{gp:1}。四端（桌面主窗／LITE／
//       便利貼窗／VIEW 引擎）的取 key／剝離／cr 定位共 14 處正則同步；前綴 group 優先於 gp，組名仍區分大小寫。
//       ?v 戳刷為 lite-gpsyn-20261106；APP_VERSION/manifest 1.10.22→1.10.23。
// v208（2026-11-06）：{gp} 標記「位置規則」定死 —— 只有出現在行尾、或行尾 [[...]] 標記序列之前的
//       {gp} 才算結構標記（才隱藏、才分組）；行中出現的 {gp} 一律是普通文字，必須原樣顯示。
//       三式正則（取 key／剝離／cr 定位）四端 14 處同步加 lookahead (?=[ \t]*(?:\[\[[^\]]*\]\][ \t]*)*$)，
//       lookahead 不消費 [[...]]，故剝離時不會吃掉 cr/dl/cp/term。?v 戳刷為 lite-gpeol-20261106；
//       APP_VERSION/manifest 1.10.23→1.10.24。
// v209（2026-11-06）：「編輯內容區塊」浮層關閉路徑鎖死 —— 除了窗體下緣／標題的「關閉」「取消」「✕」按鈕，
//       點背罩、Esc（window／textarea／表格網格）一律不關窗，避免誤觸打斷編輯；桌面主窗／便利貼窗／LITE 三端同口徑，
//       所有「Esc 關閉」提示文案同步改為「請按下方按鈕」。?v 戳刷為 lite-noclose-20261106；
//       APP_VERSION/manifest 1.10.24→1.10.25。
// v210（2026-11-06）：Group（{gp} 分組）內的 checkbox 恢復可勾選 —— 之前 plain 模式連 interactive/onclick/data-line
//       一起拿掉，點了沒反應。改為 plain 只拿掉「行內 ✎」，勾選互動與一般 checkbox 完全相同；補 opts.baseLine
//       （＝區塊 start）把區塊內索引換成全域行號，勾選回寫才不會改錯行。順手修主窗 tlToggleNoteCheck 的
//       showToast(done?) 未定義變數（應為 wasDone）。v209 關閉路徑鎖死規則不變。三端同口徑；VIEW 投影貼仍唯讀。
//       ?v 戳刷為 lite-gpcheck-20261106；APP_VERSION/manifest 1.10.25→1.10.26。
// v211（2026-11-06）：小事件群（連續同組 {gp} 行＝一個編輯小圓點區塊）顯示時加「最細 1px、與字色相同」外框。
//       只給 gp 區塊的 .md-unit 掛 is-gp，CSS 用 border:1px solid currentColor（明暗主題自動跟隨字色），
//       padding 只補上/右/下三邊、不動 padding-left 圓點凹槽。桌面主窗／便利貼窗／LITE 三端 CSS，
//       來源貼 .md-unit 與 VIEW 投影貼 .vsr-sort-unit > .md-unit 共用同一個 class。?v 戳刷為 lite-gpframe-20261106；
//       APP_VERSION/manifest 1.10.26→1.10.27。v210 的 gp 內 checkbox 可勾選與 v209 關閉路徑鎖死規則不變。
// v212（2026-11-06）：小事件群外框改「真正最細」的 hairline —— 原本 CSS 1px 在 2x Retina 會被畫成
//       2 個實體像素（使用者目視回報「看起來挺粗」）。三端 CSS 加 @media (min-resolution:2dppx)
//       覆寫 border-width:.5px（＝1 個實體像素），1x 屏維持 1px；LITE 另加 -webkit-min-device-pixel-ratio
//       相容 iOS Safari。邊框色仍是 currentColor、選擇器特異性不變、padding 凹槽不變。?v 戳刷為
//       lite-gphair-20261106；APP_VERSION/manifest 1.10.27→1.10.28。
// v213（2026-11-06）：{gp} 小事件群的「空白行延续」規則 —— 夾在「前後相同 {gp} 行」之間的
//       1~n 行純空白行視為上一行標記的延續，前後兩段合併成同一個小事件群（不再拆成兩顆編輯圓點）。
//       桌面 tlSplitMdBlocks／LITE calSplitMdBlocks 反覆延伸掃描並把空白行納入 [start,end]，
//       VIEW 投影貼本來就只收命中行（純空白行不進 hits），被空行隔開的兩段同 key {gp} 天然相鄰、
//       照舊合併成 1 個排序單元；虛擬分隔 h.sep 維持丟棄，不塞進 gp 單元（避免多出來源沒有的空行）。
//       空行後是異名組或非 gp 行仍舊斷開；末尾空行不屬任何區塊。三端 *ApplyGroupMarkers 同步補
//       「純空白行不寫 {gp}」，避免 group 啟用保存後把空行改成內容行。?v 戳刷為
//       lite-gpblank-20261106；APP_VERSION/manifest 1.10.28→1.10.29。
// v217（2026-11-08）：新增「塊級／圍欄式」{gpX}…{/gpX} 小事件群語法 —— 單獨一行 {gpX} 開啟、
//       單獨一行 {/gpX} 結束，中間的 Markdown 整體算「一個」小事件群（一顆編輯圓點＋一個外框）。
//       與既有「行尾 {gpX}」並存且互為硬邊界：前後即使同名也絕不融合；標記行只在顯示層剝成空行、
//       行數不變，底稿原文保留（start/end、baseLine、勾選回寫全部照舊）。
//       四端同步：桌面 tl*／LITE cal*／便利貼 note*／共用 /vsr.js 的 gpFenceScan + blockGp 排序單元。
//       group 啟用對塊級群改為「保持／拆組／forceMark 整段改名」，不再逐行補行尾標記；
//       塊級語法不逐行加標記，故含程式碼圍欄也能安全啟用 group。
//       ?v 戳刷為 lite-gpfence-20261108；APP_VERSION/manifest 1.10.32→1.10.33。
// v218（2026-11-08）：勾選「group 啟用」按保存時，寫入端一律改成「塊級」{gpX}…{/gpX}，
//       不再逐行補行尾標記。新增「＋☐ 加入子事件」整批包成一個塊級群；編輯既有內容區塊時
//       舊的行尾式群就地升級（剝掉每行行尾標記、沿用原群名包成塊級）。
//       編輯「單個 CheckBox 子事件」維持行尾式（target 只是群內局部行，包塊會巢狀）。
//       便利貼新增後切成「整塊編輯」並把整段原文放進編輯框，避免再按 ⌘S 把行尾標記補回來。
//       三端 *WrapGpFence + *ResolveGroupText/*GroupMd(fenceWrap) 同步。?v 戳刷為
//       lite-gpfence-write-20261108；APP_VERSION/manifest 1.10.33→1.10.34。
// v219（2026-11-08）：手機 LITE 的 VIEW 便利貼補上「排序」功能（與桌面 desktop-note.js 同口徑）。
//       sticky-notes.js 新增 VIEW 貼專屬下拉（原序／升冪／降冪）＋排序引擎：鍵＝max(cr,cp) 取最晚、
//       組鍵＝組內最大單元日期、穩定排序、原序還原；模式按 identity 存 localStorage（不進設定簽名）。
//       style.css 加 .cal-sticky-view-sort；⚠️ index.html 的 sticky-notes.js 是獨立 ?v 戳，必須一併刷，
//       否則手機只會重拉四個主資源、仍用舊 sticky-notes.js。?v 戳刷為 lite-viewsort-20261108；
//       APP_VERSION/manifest 1.10.34→1.10.35。共享 /vsr.js 零改動。
// v220（2026-11-08）：小事件存檔 cr/cp 日期標記追加「本機 HH:mm」（24H、無秒）＋ VIEW 排序改用 date+time。
//       三端寫入工具 tlFmtDateTime／calendarFmtDateTime／localTimeString；所有 cr/cp 正則放寬為
//       YYYY-MM-DD(?: HH:mm)?；VIEW 規則 dateCondMatch 仍只取日曆日比較；桌面／LITE 排序鍵正規化成
//       "YYYY-MM-DD HH:mm"（舊標記無時間＝當天 00:00），對外回傳仍保留原始標記值。⚠️ 改了
//       sticky-notes.js 與共享 /vsr.js，故四個主 ?v 戳＋sticky-notes.js 獨立戳都要刷為
//       lite-datetime-20261108；APP_VERSION/manifest 1.10.35→1.10.36。
// v221（2026-11-08）：cr / dl / cp 日期標記改渲染成「一顆長徽標」＝圖示＋月-日（小字），
//       完整「日期+時間」放 title（hover tooltip）與 data-date（VIEW 排序讀取）；底稿 [[...]] 原文零改動。
//       三端 tlDateMarkHtml / calDateMarkHtml / noteDateMarkElement 同口徑；便利貼兜底
//       normalizeViewNoteMarkers 改成插入 DOM 元素；三端 CSS 加 .ev-date-mark / .ev-date-mark-md；
//       排序補一條從 .ev-date-mark[data-date] 讀完整 date+time 的路徑（dl 不參與）。
//       ?v 戳刷為 lite-datebadge-20261108；APP_VERSION/manifest 1.10.36→1.10.37。
// v222（2026-11-08）：術語語法擴充 [[term:釋義:領域:發行]]，第 4 段「發行」渲染成青綠小膠囊
//       .tl-term-release（首發／發布等創作節點，便於整理作品開發履歷）；桌面／LITE 解析與
//       Glossary 完整度、搜尋 haystack 同步；三端 CSS 加樣式。四主 ?v 戳＋sticky-notes.js
//       獨立戳刷為 lite-termrelease-20261108；APP_VERSION/manifest 1.10.37→1.10.38。
// v223（2026-11-11）：鬧鈴標記 [[alert:內容:下次提醒:間隔:是/否]] 改渲染成「⏰ 徽標＋提醒內容原文＋
//       提醒時間（月-日 時:分）＋☐未完成／☑已完成」——原本它落到術語膠囊路徑，畫面顯示成「alert 1m 是」
//       這種記號名稱＋參數、把使用者寫的內容吞進 tooltip；現在 calRenderTermDefs 先攔 alert: 走
//       calAlertBadgeHtml（桌面 tlAlertBadgeHtml 同口径），間隔與完整年份改放 title，並把 alert 從術語
//       字典（calCollectTerms）排除；已完成整顆徽標壓低飽和與不透明度。
//       calendar-editor.js/style.css 改，bump 讓手機重拉；APP_VERSION/manifest 1.10.38→1.10.39。
// v224（2026-11-12）：alert 闹铃标记新格式将时间写为 YYYY-MM-DD HHmm（字段内不含冒号），
//       只解析 HHmm；新建、稍后提醒和完成操作统一写 HHmm，徽标显示仍格式化为 HH:mm。
//       calendar-editor.js 改，index.html 资源戳和 APP_VERSION/manifest 1.10.39→1.10.40。
// v225（2026-11-12）：alert 徽标显示每日/星期循环时间；calendar-editor.js 改，缓存版本升级。
// v226（2026-11-13）：alert 支持 anniversary YYYY-MM-DD HHmm 年度循环，徽标显示每年日期时间；
//       calendar-editor.js 与 index.html 资源戳更新，升级缓存确保 PWA 载入新版解析器。
// v227（2026-11-13）：alert 支持 w1,w3,w5 这类自选星期循环规则。
// v228（2026-11-14）：唯讀（include / ro）行程的围栏小事件群补挂 data-gp-rail，
//       让轨道外框（[data-gp-rail]::after mask trick）在日程事件视图与便利贴一致显示；
//       桌面 tlRenderNotes / LITE calRenderNotes 同口径。四主 ?v 戳＋sticky-notes.js 独立戳
//       刷为 lite-gprorail-20261114；APP_VERSION/manifest 1.10.41→1.10.42。
// v229（2026-11-15）：術語語法擴充到第 5 段「父阶」——[[term:釋義:領域:發行:父阶]]，解析改成
//       一律從末尾數（≥4 段＝末段父阶／倒二發行／倒三領域／其餘併回釋義；≤3 段沿用舊口徑零回歸）。
//       父阶不佔膠囊本體（不加第三顆小膠囊），只在 tooltip 尾端掛「↑ 父阶：X」，避免被誤讀成另一條釋義。
//       LITE 順手把 calRenderTermDefs 與 calCollectTerms 兩份內聯解析抽成單一 calParseTermToken
//       （對齊桌面 tlParseTermToken 的單一可信來源）；副作用一則：字典不再收裸 [[alert]]（與桌面同口徑）。
//       桌面側同步 tlTermCompleteness（父阶權重 8）＋ tlCollectTerms 改成「逐欄位補，不整條覆蓋」
//       （否則只寫父阶的一條會抹掉別處的釋義／領域／發行）＋ tlGlossHaystack 併入父阶（搜得上）＋
//       便利貼 SHIFT「📖 術語解釋」表單加第 5 欄。CSS 三端零改動。calendar-editor.js 改，bump 讓手機重拉。
// v230（2026-11-15）：围栏小事件群支援「名稱屬性」NAME=…——五族解析器（utils/tl/cal/note/view）attrs 段與
//       term 段都收 NAME，右上角徽標區多一顆 🏷️ 名稱膠囊（.gp-badge-name）；编辑内容区块對話框新增「圍欄名稱」
//       輸入框（group 啟用勾選後顯示，回填既有 NAME，保存寫入 term 段、清空＝移除）。順手修復 tl/cal group 保存
//       會丟掉整個 term 段（TERM+NAME）的既有 bug：BuildGpOpenLine 三端對齊保留 raw term，close 行同步新 key。
//       雙軌制：gpApplyName 純字串手術，attrs 段中文色名原样保留不轉色。calendar-editor.js/index.html/style.css 改，
//       四主 ?v 戳刷为 lite-gpname-20261115，bump 讓手機重拉。
// v231（2026-11-16）：gp 围栏「名稱」膠囊由右上角小字改为上边框正中央、字号比内容大一号（1.15em），
//       并用 :has(.gp-badge-name) 给「有名称的围栏」补 margin-top/padding-top 避免与上下内容重叠；
//       TERM／ALERT 徽标仍留右上。三端 CSS（桌面 index.html／便利贴 desktop-note.html／LITE style.css）同源同步，
//       HTML 生成链与 parse/fenceScan 零改。纯 style.css 改，五处 ?v 戳刷为 lite-gpname-center-20261116，bump 讓手機重拉。
// v232（2026-11-16）：新增 {include name="NAME"} 模板语法——在语法所在位置插入「所有 NAME=NAME 的围栏内部内容」
//       （同名全部按底稿原顺序）。底稿原文不改；插入内容只读（checkbox 不挂 uid/data-line/onclick），绝不回写错误行；
//       递归展开上限 8 层＋访问集合防环，代码围栏内不解析，找不到名称保留原字面量。
//       四端同步：桌面 calendar-editor.js（tlExpandGpIncludes）／LITE calendar-editor.js（calExpandGpIncludes）／
//       VIEW view-sticky-rules.js（gpIncludeIndexFromEvents + gpExpandIncludesText + taskLineHtml/nonTaskUnitHtml 接入）／
//       便利贴窗收主窗渲染 HTML 零改。五处 ?v 戳刷为 lite-gpinclude-20261116，APP_VERSION/manifest 1.10.43→1.10.44。
//       2026-11-16 再 bump：include 改就地插入 + .gp-include-box 虚线框（预渲染避免 <ul>／巢状 <p>），VIEW 占位符法保 data-text。
// v247（2026-11-18）：cr/dl/cp 日期標記去掉金色膠囊外框，改為「徽標＋日期」整段下方一條虛線底線
//       （border-bottom: 1px dashed currentColor，與桌面雙端口徑一致）；純 CSS 外觀調整，DOM／data-date／排序零改動。
//       style.css 改，bump 讓手機重拉；五處 ?v 戳刷為 lite-datemark-underline-20261118，APP_VERSION/manifest 1.10.58→1.10.59。
// v248（2026-11-18）：cr/dl/cp 日期標記由「虛線底線」改為「四邊 1px 虛線外框」（border-radius: 3px）；
//       不設任何背景色 → 露出便利貼／{gp} 圍欄的 var(--gp-bg) 背景；color: inherit 讓字色同時跟隨
//       便利貼字色與圍欄 var(--gp-fg, inherit)，框線 currentColor 跟字色。純 CSS，DOM／排序零改動。
//       style.css 改，bump 讓手機重拉；五處 ?v 戳刷為 lite-datemark-outline-20261118，APP_VERSION/manifest 1.10.59→1.10.60。
// v249：{include TERM/NAME} 新增 folded=true/false 默认折叠开关（三端 parse/expand/box 同步）；
//       渲染端 input 带 data-gp-fold-default 标记，主进程注入跳过指令控制框。calendar-editor.js 改，
//       五处 ?v 戳刷为 lite-include-fold-20261119，APP_VERSION/manifest 1.10.60→1.10.61。
// v250：{list NAME} 列出全部具名围栏名称清单（三端 parse/collect/box 同步，复用 .gp-include-box + folded + .gp-name-ref 跳转）；
//       calRenderWithIncludes/calTaskLineWithIncludes 挂链 + style.css 清单样式。calendar-editor.js/style.css 改，
//       五处 ?v 戳刷为 lite-namelist-20261120，APP_VERSION/manifest 1.10.61→1.10.62。
// v251：{list NAME="*关键字*"} 万用字元查询（* 通配、多段 AND、大小写不敏感、纯词＝包含）；
//       三端 parse/collect/filter/box 同步，空结果提示带查询词。calendar-editor.js 改，
//       五处 ?v 戳刷为 lite-namelist-wildcard-20261120，APP_VERSION/manifest 1.10.62→1.10.63。
// v252：{pmenu NAME} 围栏内容弹出式选单（与 list 同通配语法；select 菜单选中后在虚线框显示该围栏内容）；
//       三端 render 链 + change 委派 + style.css 选单样式。calendar-editor.js/style.css 改，
//       五处 ?v 戳刷为 lite-pmenu-20261121，APP_VERSION/manifest 1.10.63→1.10.64。
// v253：{list TERM} 术语清单（三端同口径；数据源含 [[term]] 与围栏 TERM=，showCount/folded 与 list NAME 一致）；
//       calParseListToken 增 key 参数，三份渲染链加占位符。calendar-editor.js 改，
//       五处 ?v 戳刷为 lite-termlist-20261121，APP_VERSION/manifest 1.10.64→1.10.65。
// v254：围栏小事件群名称徽标的小图标由 🏷️ 改为花刮号 { }（三端同口径，CSS 深绿＋金描边）；
//       calendar-editor.js/style.css 改，五处 ?v 戳刷为 lite-brace-badge-20261122，APP_VERSION/manifest 1.10.65→1.10.66。
// v255：花刮号徽标扩到全部「名称」徽标（{NAME=X} 引用、list NAME 清单、include/p菜单的 is-name 徽标）；
//       三端同口径，CSS .gp-brace-mark 改全域生效。五处 ?v 刷为 lite-brace-badge-all-20261122，APP_VERSION/manifest 1.10.66→1.10.67。
// v256：{list TERM} 中「有 TERM= 围栏详细说明」的术语，📖 徽标后加花刮号 { }（代表内容写在围栏小事件群中）；
//       三端同口径（hasFence 标记）。calendar-editor.js 改，五处 ?v 刷为 lite-term-fence-brace-20261122，APP_VERSION/manifest 1.10.67→1.10.68。
// v257：{list TERM} 花刮号术语胶囊点击 → 跳转定位到 TERM 围栏小事件群（等同花刮号名称跳转）。
//       三端同口径（data-gp-term-nav + data-gp-term 锚点）。calendar-editor.js 改，
//       五处 ?v 刷为 lite-term-nav-20261122，APP_VERSION/manifest 1.10.68→1.10.69。
// v258：新增 {pmenu TERM folded=false}——参考 {pmenu NAME}，按围栏 TERM= 建菜单，选中显示该术语围栏正文。
//       三端同口径（parse/collect/box 加 kind）。calendar-editor.js 改，
//       五处 ?v 刷为 lite-pmenu-term-20261122，APP_VERSION/manifest 1.10.69→1.10.70。
// v259：{pmenu TERM all=true}——列出全部术语（含只有 [[term]] 无围栏者），有围栏说明者选项前加花刮号 { }，
//       无围栏者选中显示术语资讯（释义/领域/首发/父阶）。三端同口径。calendar-editor.js 改，
//       五处 ?v 刷为 lite-pmenu-term-all-20261122，APP_VERSION/manifest 1.10.70→1.10.71。
// v260：{pmenu NAME/TERM} 选框旁加「定位」按钮——选中项有围栏说明才显示，点击等同花刮号名称/术语胶囊跳转
//       （三端：桌面主窗调 tlJumpToGpName/Term，便利贴发 IPC，LITE 就地滚到 data-gp-name/data-gp-term 围栏）。
//       五处 ?v 刷为 lite-pmenu-locate-20261122，APP_VERSION/manifest 1.10.71→1.10.72。
// v261：正文 [[term]] 术语胶囊也按 {list TERM} 口径显示花刮号徽标——有 TERM="该名称" 围栏者才加，
//       判定复用 tlCollectGpTermList / calCollectGpTermList 的 hasFence（覆盖便利贴正文，因 HTML 由主窗渲染）。
//       五处 ?v 刷为 lite-termcap-brace-20261122，APP_VERSION/manifest 1.10.72→1.10.73。
// v262：正文 TERM 胶囊在花刮号前补回 📖（与 {list TERM} 同款「📖 { } 术语」），避免与具名围栏的「{ } 名称」混淆。
//       五处 ?v 刷为 lite-termcap-book-20261122，APP_VERSION/manifest 1.10.73→1.10.74。
// v263：正文带花刮号的 TERM 胶囊补 data-gp-term-nav——三端点击跳转委托只认此属性，
//       只加花刮号外观会丢掉「跳到 TERM 围栏小事件群」的功能。
//       五处 ?v 刷为 lite-termcap-nav-20261122，APP_VERSION/manifest 1.10.74→1.10.75。
// v264：性能修复——calCollectGpTermList / tlCollectTerms 加内容指纹缓存，消除渲染热路径 O(N²) 全量扫描
//       （基准 100 事件×30 行×400 次：183ms→2ms）；指纹含短串逐字符哈希，避免同长度原地改漏失效。
//       五处 ?v 刷为 lite-perf-cache-20261122，APP_VERSION/manifest 1.10.75→1.10.76。
// v265：pmenu 花刮号结果框加临时参数过滤（关键字输入框 + TERM all 开关），只切 option.hidden，
//       不写 .md、不写 pmenuSelectState；三端 DOM/委派/CSS 同口径。
//       五处 ?v 刷为 lite-pmenu-temp-filter-20261122，APP_VERSION/manifest 1.10.76→1.10.77。
// v266：list NAME / list TERM 也比照 pmenu 加临时关键字过滤；三端初值按指令 pattern 隐藏，
//       输入只切 li.hidden 与计数，⛔不写 .md/store。
//       五处 ?v 刷为 lite-list-temp-filter-20261122，APP_VERSION/manifest 1.10.77→1.10.78。
// v267：结果框指令全部可用参数临时设定（include showLabel/showDirective；list showCount；pmenu all/pattern），
//       三端统一 data-gp-temp-param 控件，值由主进程会话缓存跨翻页保持，⛔不写 .md。
//       五处 ?v 刷为 lite-all-params-20261122，APP_VERSION/manifest 1.10.78→1.10.79。
// v268：补齐遗漏的 folded 参数临时设定；include/list NAME/list TERM/pmenu 全部结果框统一带「折叠」控件，
//       参数栏与 legend 折叠箭头共用同一会话缓存（主进程下发前同步 checked），⛔不写 .md。
//       五处 ?v 刷为 lite-folded-param-20261122，APP_VERSION/manifest 1.10.79→1.10.80。
// v269：list NAME/TERM 与 pmenu NAME/TERM 支持 showDirective；省略＝维持原行为显示指令，
//       显式 false 才隐藏；三端参数栏加「显示指令」临时开关，⛔不写 .md。
//       五处 ?v 刷为 lite-showdirective-20261122，APP_VERSION/manifest 1.10.80→1.10.81。
// v270：临时参数复选框标签字号统一——font-size: .8em 从 .gp-temp-param-bar 移到 .gp-temp-toggle，
//       include/list/pmenu 三端同字号，解决 list/pmenu 标签偏大的视觉不一致。
//       五处 ?v 刷为 lite-temp-label-size-20261122，APP_VERSION/manifest 1.10.81→1.10.82。
// v271：list/pmenu 万用字元匹配改为锚点口径——无 * 完全符合；*X* 包含；*X 结尾；X* 开头。
//       临时关键字输入框同口径（提示改为「可用 * 通配」），三端共用 helper，⛔不写 .md。
//       五处 ?v 刷为 lite-wildcard-anchor-20261122，APP_VERSION/manifest 1.10.82→1.10.83。
// v272：每个花刮号结果框的参数控件改为「固定把手 + 可拖动抽屉」；开合/位置存 sessionStorage（仅本会话），
//       include/list NAME/list TERM/pmenu NAME/pmenu TERM 三端一致，⛔不写 .md。
//       五处 ?v 刷为 lite-param-drawer-20261122，APP_VERSION/manifest 1.10.83→1.10.84。
// v273：属性抽屉改为不透明立体浮动框；背景/字色优先 --gp-bg/--gp-fg/--gp-border，
//       未设群色时退回 --note-bg/--note-fg（LITE --cal-sticky-bg/--cal-sticky-fg）；把手改 ⚙ 小徽标。
//       五处 ?v 刷为 lite-drawer-badge-20261122，APP_VERSION/manifest 1.10.84→1.10.85。
// v274：⚙ 徽标移到结果框右上角框线上（right/top: -.75em，圆心压住虚线边框），不再落在框内。
//       五处 ?v 刷为 lite-drawer-corner-badge-20261122，APP_VERSION/manifest 1.10.85→1.10.86。
// v275：⚙ 徽标缩小（1.1em / .72em），right/top 同步改 -.55em 保持圆心压在框线上。
//       五处 ?v 刷为 lite-drawer-badge-small-20261122，APP_VERSION/manifest 1.10.86→1.10.87。
// v276：属性抽屉顶部显示「当前指令」——按临时控件实时拼出 include/list/pmenu 花刮号指令（不写 .md）。
//       五处 ?v 刷为 lite-directive-preview-20261123，APP_VERSION/manifest 1.10.87→1.10.88。
// v277：当前指令成为真正执行条件——临时 pattern 是唯一过滤条件（清空＝全部）；输入框用原指令 pattern 初始化。
//       五处 ?v 刷为 lite-directive-authoritative-20261123，APP_VERSION/manifest 1.10.88→1.10.89。
// v278：showDirective=true 时结果框同时显示原文本指令与「当前执行：」组字指令（随临时参数同步）。
//       五处 ?v 刷为 lite-exec-directive-display-20261123，APP_VERSION/manifest 1.10.89→1.10.90。
// v279：三下 Shift 插字浮层新增花刮号指令：include（NAME/TERM/picture）、list NAME/TERM、pmenu NAME/TERM。
//       五处 ?v 刷为 lite-shift-gp-directive-20261123，APP_VERSION/manifest 1.10.90→1.10.91。
// v280：修正 include 总入口正则漏 i → 大写 NAME（三连 Shift 组字结果）被当普通文字；picture 入口同步大小写不敏感。
//       五处 ?v 刷为 lite-include-name-casefix-20261123，APP_VERSION/manifest 1.10.91→1.10.92。
// v281：三下 Shift 的 {include} 名称栏改为下拉选单（NAME/TERM 从全量围栏收，picture 维持路径输入）。
//       五处 ?v 刷为 lite-shift-include-name-select-20261123，APP_VERSION/manifest 1.10.92→1.10.93。
// v282：结果框「属性调整」抽屉也加 include 名称下拉（NAME/TERM），切换即更新当前执行指令并跨翻页缓存。
//       五处 ?v 刷为 lite-drawer-include-name-select-20261123，APP_VERSION/manifest 1.10.93→1.10.94。
// v283：属性抽屉切换 include 名称后按当前指令重取正文并重渲染结果框（不再只改指令文字、沿用旧正文）。
//       五处 ?v 刷为 lite-drawer-include-name-rerender-20261123，APP_VERSION/manifest 1.10.94→1.10.95。
// v284：便利贴窗没有主窗内存 index → 渲染链下发 [data-gp-include-bodies] 正文映射，抽屉改名从 DOM 读取重渲染。
//       五处 ?v 刷为 lite-drawer-include-embedded-bodies-20261123，APP_VERSION/manifest 1.10.95→1.10.96。
// v285：主进程临时参数注入补 select/option[selected]，翻页后 includeName 缓存能恢复并触发正文重渲染。
//       五处 ?v 刷为 lite-drawer-include-name-persist-20261123，APP_VERSION/manifest 1.10.96→1.10.97。
// v286：三下 Shift 改为按选区里的花刮号指令智能识别，直接开对应插字表单并预填（不必再从清单挑）。
//       五处 ?v 刷为 lite-shift-smart-select-directive-20261123，APP_VERSION/manifest 1.10.97→1.10.98。
// v287：便利贴菜单加「今日事件自动开临时便利贴」开关；今日/跨天/显示在今天的普通行程本会话临时开窗。
//       五处 ?v 刷为 lite-auto-temp-today-20261123，APP_VERSION/manifest 1.10.98→1.10.99。
// v288：移除当日临时贴开关，改固化逻辑：date=今天 且（endDate=今天 或 空白）的普通行程默认临时贴。
//       五处 ?v 刷为 lite-auto-temp-today-fixed-20261123，APP_VERSION/manifest 1.10.99→1.10.100。
// v289：无围栏 TERM 胶囊仍显示 📖 TERM 徽标，但只有有围栏时才加 { } 详细说明徽标。
//       五处 ?v 刷为 lite-termcap-nofence-book-20261123，APP_VERSION/manifest 1.10.100→1.10.101。
// v290：{include NAME="X"} 找不到围栏时不再退回裸指令文字，改为显示完整结果框＋「找不到资料」说明。
//       五处 ?v 刷为 lite-include-missing-box-20261123，APP_VERSION/manifest 1.10.101→1.10.102。
// v291：list NAME/TERM、pmenu 命中 0 笔时不再留空结果框，正文区写清楚找不到资料。
//       五处 ?v 刷为 lite-list-empty-message-20261123，APP_VERSION/manifest 1.10.102→1.10.103。
// v292：便利贴插字表单 include/list/pmenu 三态参数下拉改为 checkbox（未指定/true/false）。
//       五处 ?v 刷为 lite-marker-bool-checkbox-20261123，APP_VERSION/manifest 1.10.103→1.10.104。
// v293：便利贴「刷新」完成后显示明确结果（目标名称、同步数量、完成时间）。
//       五处 ?v 刷为 lite-sticky-refresh-done-20261124，APP_VERSION/manifest 1.10.104→1.10.105。
// v294：便利贴刷新完成讯息改为常驻（带 × 关闭），避免用户错过自动消失的提示。
//       五处 ?v 刷为 lite-sticky-refresh-persistent-done-20261124，APP_VERSION/manifest 1.10.105→1.10.106。
// v295：底部浮动刷新按钮加按下即反馈、捕获监听、异常/15 秒超时兜底；setupControls 重入不重复绑定。
//       五处 ?v 刷为 lite-sticky-refresh-click-feedback-20261124，APP_VERSION/manifest 1.10.106→1.10.107。
// v296：10:27 外部同步把三个插件档还原成已提交版本；从 .trae-html-share-packages 恢复刷新修复，done-* 讯息改直接常驻＋×。
//       五处 ?v 刷为 lite-sticky-refresh-restored-20261124，APP_VERSION/manifest 1.10.107→1.10.108。
// v297：刷新讯息统一 2 秒自动关闭；使用者点了讯息框则取消计时转常驻并显示 × 自行关闭。
//       五处 ?v 刷为 lite-sticky-refresh-auto-close-2s-20261124，APP_VERSION/manifest 1.10.108→1.10.109。
// v298：whereuse/list NAME/TERM 等返回定位与隐藏 payload 修正（桌面/VIEW/LITE 同口径）。
// v299：{list TERM onlyFenced=true} → 只列有 TERM= 围栏详细说明的术语；三端同口径。
//       五处 ?v 刷为 lite-onlyfenced-20261129，APP_VERSION/manifest 1.10.110→1.10.111。
// v300：属性调整抽屉加「↺ 原文初始化」按钮——读 .gp-include-directive 原文重置全部临时控件并立即执行；三端同口径。
//       五处 ?v 刷为 lite-drawer-reset-20261130，APP_VERSION/manifest 1.10.111→1.10.112。
// v301：属性抽屉加「文本中的指令」显示区与「保存设定」按钮；LITE 写回编辑缓冲仍需按保存落盘。
//       五处 ?v 刷为 lite-drawer-save-20261130，APP_VERSION/manifest 1.10.112→1.10.113。
// v302：新增 {locate STICKY/DATE/LINE} 手动定位花刮号；三端共用解析/渲染口径，LITE 就地定位。calendar-editor.js/style.css 改，
//       五处 ?v 刷为 lite-gp-locate-20261130，APP_VERSION/manifest 1.10.113→1.10.114。
// v303：编辑小圆点原位显示很小项次（纯 CSS counter 角标，不改布局）；style.css 改，
//       五处 ?v 刷为 lite-gp-editdot-seq-20261130，APP_VERSION/manifest 1.10.114→1.10.115。
// v304：唯读分支的 hr/gp 补 roDot 与 .md-unit 包壳，与便利贴 forceEditable 分支项次一致；calendar-editor.js/style.css 改，
//       五处 ?v 刷为 lite-hr-editdot-20261201，APP_VERSION/manifest 1.10.115→1.10.116。
// v305：三端编辑小圆点项次统一（只读分支按同批 block 计数、实体文字编号）；五处 ?v 刷为 lite-rodot-seq-20261201，
//       APP_VERSION/manifest 1.10.116→1.10.117。
// v306：修复 {whereuse TEXT=...} 渲染时调用不存在的 calTermsFingerprint() 导致启动「讀取失敗」；改用 LITE 既有的
//       calTermListFingerprint()；五处 ?v 刷为 lite-whereuse-text-fix-20261201，APP_VERSION/manifest 1.10.117→1.10.118。
// v307：LITE 本地「返回原位／手动定位点」combo——主窗与便利贴各一份栈、只在当下视图定位、不跨视图联动；
//       找不到目标时显示明确提示引导去另一个视图。calendar-editor.js/sticky-notes.js/style.css/app.js 改，
//       五处 ?v 刷为 lite-return-stack-20261201，APP_VERSION/manifest 1.10.118→1.10.119。
// v308：返回工具组讯息统一改走全局轻提示 toast（.toast 提高 z-index 到便利贴之上并允许长讯息换行）；
//       窄屏便利贴翻页列左移预留 combo 宽度，避免重叠。style.css/calendar-editor.js 改，
//       五处 ?v 刷为 lite-toast-layout-20261201，APP_VERSION/manifest 1.10.119→1.10.120。
// v309：修复两处 LITE 定位失效——canEdit 分支补 data-gp-name/data-gp-term（便利贴内围栏名称链接可定位）；
//       删除 calLocateByFields 中「把定位按钮自己当目标」的错误捷径（{locate} 点击不再只闪按钮）。
//       五处 ?v 刷为 lite-nav-fix-20261201，APP_VERSION/manifest 1.10.120→1.10.121。
// v310：{locate} 在便利贴视图内先翻到目标那张便利贴再按行号定位（过去只在当前贴乱找相似行）；
//       找不到目标贴时显示明确讯息。五处 ?v 刷为 lite-locate-flip-20261201，APP_VERSION/manifest 1.10.121→1.10.122。
// v311：闪烁 class 改用 LITE 实际定义的 .cal-jump-flash（原 tl-jump-flash 无样式）；
//       返回点来源行号按 DOM 文档序回推（locate/whereuse 按钮不再一律记第 1 行）。
//       五处 ?v 刷为 lite-flash-return-20261201，APP_VERSION/manifest 1.10.122→1.10.123。
// v312：返回点来源行号不再取 DOM 前一个带行号元素，改为按 data-gp-locate-directive /
//       {whereuse ...} 指令原文在 note.notes 中精确反查 1-based 行，消除「返回偏上几行」。
//       五处 ?v 刷为 lite-return-source-20261201，APP_VERSION/manifest 1.10.123→1.10.124。
// v313：右下角 combo 的手动定位点角标移到 + 按钮上方，与返回点角标水平分离，避免两个数字互相遮挡。
//       五处 ?v 刷为 lite-badge-sep-20261201，APP_VERSION/manifest 1.10.124→1.10.125。
// v314：返回清单按桌面口径用徽标区分——返回点显示连续编号，手动点显示图钉 +「手動」标签与来源胶囊。
//       五处 ?v 刷为 lite-return-list-badge-20261201，APP_VERSION/manifest 1.10.125→1.10.126。
// v315：返回清单整行可点击（桌面 gp-return-list-row 同口径），不再只认徽标按钮；✕ 删除仍优先且不触发返回。
//       五处 ?v 刷为 lite-return-row-click-20261201，APP_VERSION/manifest 1.10.126→1.10.127。
// v316：返回目标行按记录行号精确命中围栏内 {locate} 指令 chip（对齐桌面 tl/noteGpBoxAnchorForLine），
//       ⛔不再因指令行无 data-line 而回退到上一个有行号的行（实测 180→175）。
//       五处 ?v 刷为 lite-locate-target-line-20261201，APP_VERSION/manifest 1.10.127→1.10.128。
// v317：v316 的序号推断在便利贴可编辑分支失效（.md-unit-edit 无 data-start/data-end），
//       越界后走原文兜底误命中第192行。改为渲染时把指令自身行号写成 data-gp-src-line，
//       返回时直接按行号命中 chip；可编辑分支同步补 data-start/data-end。
//       五处 ?v 刷为 lite-locate-src-line-20261201，APP_VERSION/manifest 1.10.128→1.10.129。
// v318：备注/子事件编辑弹窗(.cal-md-edit-overlay) 与返回 combo 同为 z-index 2600，
//       combo 后插入 body → 盖住底部「保存」钮。弹窗层级提到 2650（combo 2600 < 弹窗 2650 < toast 2700）。
//       五处 ?v 刷为 lite-edit-dialog-layer-20261201，APP_VERSION/manifest 1.10.129→1.10.130。
// v319：whereuse 结果框没有指令自身行号 → 返回点行号靠 directive 原文反查 + 出现序号猜，
//       同名指令重复时算错。三种 whereuse(TERM/NAME/TEXT) 渲染时写入 data-gp-src-line；
//       并把 v317 的 locate chip 行号统一成 0-based（与 .gp-name-ref / calReturnLineOf 同口径）。
//       五处 ?v 刷为 lite-whereuse-src-line-20261202，APP_VERSION/manifest 1.10.130→1.10.131。
// v320：围栏内正文 [[TERM]] 胶囊 / {NAME=...} 引用写的是「块内相对行号」，返回点按 DOM 邻行
//       取到围栏头（实测第105行→103）。calRenderTermDefs / calRenderNameRefs 加 baseLine 参数，
//       写入全局 0-based 自身行号（对齐桌面 tlSrcLineOfNameRef 的原文行→DOM 行映射）。
//       五处 ?v 刷为 lite-ref-src-line-20261202，APP_VERSION/manifest 1.10.131→1.10.132。
// v321：记录行号对了（105），但返回锚点 bySrcLine 只查 locate/whereuse，查不到 TERM 胶囊 →
//       回退到上一个有行号的行（实测 105→82）。改为查所有 [data-gp-src-line] 元素。
//       五处 ?v 刷为 lite-return-anchor-20261202，APP_VERSION/manifest 1.10.132→1.10.133。
// v322：checkbox task 行的 TERM 胶囊经 calNoteCheckLineHtml → calRenderInlineMarkdown →
//       calRenderTermDefs，整条链没传行号 → src-line=0 → 返回点记成第 1 行（实测「花刮号指令」）。
//       calRenderInlineMarkdown / calNoteCheckLineHtml 传 lineNo；围栏 TERM 徽标传 b.start。
//       五处 ?v 刷为 lite-task-term-src-20261202，APP_VERSION/manifest 1.10.133→1.10.134。
// v323：{list NAME/TERM} 结果项指向其它便利贴页的围栏时，LITE 过去只查当前页 DOM 就报
//       「這張便利貼內找不到圍欄」。新增 calGpFenceNameInText 从 calStickyPages[].notes 原文
//       找目标围栏所在页，必要时 calStickyRenderPage 翻页后在「同一便利贴视图」内定位闪避。
//       五处 ?v 刷为 lite-cross-page-fence-20261202，APP_VERSION/manifest 1.10.134→1.10.135。
// v324：{list NAME} 结果项里的 .gp-name-ref 没有指令自身行号，calGpDirectiveLineFromRef 返回 0，
//       calReturnLineOf 退回 DOM 前一个 data-line → 实测第106行指令误记成第103行。
//       calExpandGpLists 用 replace offset + baseLine 算 srcLine，结果框写 data-gp-src-line；
//       来源反查优先读 list 框（whereuse NAME 先判，避免两种结果框互抢），对齐桌面 tlLocateFromListNameRef。
//       五处 ?v 刷为 lite-list-name-src-line-20261202，APP_VERSION/manifest 1.10.135→1.10.136。
// v325：点 {list NAME} 结果项跳到相邻围栏（实测「如何设定与使用围栏的名称?」跳到上一块
//       「TERM的第五个属性」）。LITE 过去只按 data-gp-name 选 DOM 里第一个命中，且用 smooth
//       滚动，翻页/重绘会把它停在相邻块。改为 calGpFenceLocateByName 从原文索引取围栏起始行，
//       calLocateByFields 精确落位；跨围栏跳转改立即滚动 + 下一帧补滚；探测失败静默，保留最终提示。
//       五处 ?v 刷为 lite-fence-start-line-20261202，APP_VERSION/manifest 1.10.136→1.10.137。
// v326：whereuse「定位」结果属于另一张便利贴时，calWhereuseNav 只比当前页 uid 就报「不在这张」；
//       改为按 uid → 标题+日期在 calStickyPages 找页并翻页。另：命中后原本闪 card 整页，
//       改为只闪命中行（block 命中优先用 a.line 找块内具体行），滚动改立即定位。
//       五处 ?v 刷为 lite-whereuse-cross-page-20261202，APP_VERSION/manifest 1.10.137→1.10.138。
// v327：whereuse 的 block 命中（目标在围栏小事件群里某一行）仍闪整块 .md-unit。
//       围栏内 checkbox 行没有 data-line 且原文/渲染形态不同（[[term]]/[[cp:...]] → 胶囊/emoji），
//       v326 找不到行级锚点就退整块。新增 compactHit 归一化，按 a.text 在块内找具体行再闪。
//       五处 ?v 刷为 lite-whereuse-exact-line-20261202，APP_VERSION/manifest 1.10.138→1.10.139。
// v328：whereuse 命中围栏设定行（{gpG|TERM="今日临时便利贴"}）时，LITE 旧锚点 kind:'check'
//       但该行没有 data-line，calWhereuseNav 局部查找落空 → 退成 flash(card) 闪整张便利贴
//       （用户实测第184行跳到 whereuse 清单顶部）。桌面早把 whereuse 锚点统一成手动定位点同款，
//       定位全交给内容定位核心；LITE 现在也把有行号的命中统一交给 calLocateByFields，
//       由「行级 data-line → 指令行 src-line → 围栏锚点 → 原文文字」精确落位。
//       五处 ?v 刷为 lite-whereuse-fence-line-20261202，APP_VERSION/manifest 1.10.139→1.10.140。
// v329：{locate} 指向围栏内表格第50行却落到第42行。表格原文 `| 5 | ... |` 与 DOM <tr><td>5</td>…
//       在 calLocateByFields 的 byText 里归一化不同（竖线/空白），精确行落空 → 向上回退到
//       上一段落。新增 calLocateCompact（与桌面 tlManualLineCompact 同口径去竖线/空白/花括号），
//       byText 两侧统一用它，先取精确命中再考虑包含，表格行即可精确落位。
//       五处 ?v 刷为 lite-locate-table-row-20261202，APP_VERSION/manifest 1.10.140→1.10.141。
// v330：便利贴左下角 ✎ 进入 textarea 编辑态时，右下角返回 combo 不应显示（只在渲染页需要），
//       且窄屏底栏原本为 combo 预留 196px 右间距，挤掉了编辑用按钮。新增「✕ 退出编辑」按钮，
//       走既有 calStickySetEditMode(false) 脏守门（未保存先确认，取消＝留在编辑）；编辑态给 body
//       加 cal-sticky-editing，CSS 隐藏 dock 并收回底栏右间距。
//       五处 ?v 刷为 lite-sticky-edit-exit-20261202，APP_VERSION/manifest 1.10.141→1.10.142。
// v331：v330 的「退出编辑」按钮在用户机上出现「按了没反应」——直接绑在 calStickyInit 里的
//       监听器依赖 init 时机（提前 return / 绑定漏掉即成死键）。改为文档级捕获委托，
//       ⛔不再依赖 init；退出成功给 toast，按了必有可见反馈。
//       五处 ?v 刷为 lite-sticky-exit-delegate-20261202，APP_VERSION/manifest 1.10.142→1.10.143。
// v332：编辑态底栏加了「退出编辑」后共 6 个按钮会超宽；v330 把底栏改成 justify-content:center，
//       flex 居中溢出会把左侧按钮裁进不可滚动区域 → 退出/上一张按了没反应，只有最右的下一张可点。
//       改回 flex-start（右侧溢出可横向滚动），并缩小编辑态按钮间距与左右内边距。
//       五处 ?v 刷为 lite-sticky-edit-foot-20261202，APP_VERSION/manifest 1.10.143→1.10.144。
// v333：手机上「退出编辑」仍无反应，底栏其它按钮表现也不一致。为排除 JS 缓存/绑定层，
//       退出按钮改在 HTML 上直接 inline onclick（HTML 已加载就必定能调），文档级委托只在旧 HTML
//       没有 inline onclick 时兜底。请同时核对状态栏版本是否为 v1.10.145 / sw v333。
//       五处 ?v 刷为 lite-sticky-exit-inline-20261202，APP_VERSION/manifest 1.10.144→1.10.145。
// v334：截图确认按钮可见且未禁用，问题指向 window.confirm 在手机 WebView 被吞掉 → 退出编辑/
//       翻页的脏守门停在确认这一步，表现为「按了没反应」。改为未保存直接先保存再退出/翻页
//       （保存非破坏性，不会丢数据；失败才中止并提示），退出成功 toast 由函数自身发出。
//       五处 ?v 刷为 lite-sticky-exit-noconfirm-20261202，APP_VERSION/manifest 1.10.145→1.10.146。
// v335：用户精确定位——第一次进入编辑，明明没改任何文字却必须先按「保存」才能退出；
//       说明进入编辑的初始化（行号条 / 完成项折叠）把 dirty 误置了。进入分支末尾再清一次脏标记。
//       五处 ?v 刷为 lite-sticky-enter-clean-20261202，APP_VERSION/manifest 1.10.146→1.10.147。
// v336：v335 后用户在 v1.10.147 上仍复现「第一次进编辑必须先保存才能退出」——需要可观测数据，
//       退出按钮 inline onclick 先弹一条诊断 toast（dirty/mode 值）再退出，据此区分「点击未触发」
//       还是「状态判断挡住」，不再盲改。
//       五处 ?v 刷为 lite-sticky-exit-probe-20261202，APP_VERSION/manifest 1.10.147→1.10.148。
// v337：找到确定性根因——HTML inline onclick 读不到脚本顶层 let 变量（calStickyEditDirty /
//       calStickyEditMode），v336 的诊断 toast 在第一行就抛 ReferenceError，连带退出没执行；
//       而委托又因 onclick 属性存在而跳过，形成「完全没反应」。改为 inline 只调用普通函数
//       calStickyExitEditClick()（函数声明可挂在 window 上），诊断与退出都在脚本内部完成。
//       五处 ?v 刷为 lite-sticky-exit-fn-20261202，APP_VERSION/manifest 1.10.148→1.10.149。
// v338：v337 之后仍取不到点击诊断 → 判定手机端 click 事件本身可能没派发（触摸链被吞）。
//       退出按钮同时挂 onpointerdown 与 onclick，统一调用带 400ms 去抖的 calStickyExitEditClick()；
//       文档级委托也改调同一入口，确保任一条事件链到达都能退出且不重复执行。
//       五处 ?v 刷为 lite-sticky-exit-pointer-20261202，APP_VERSION/manifest 1.10.149→1.10.150。
// v339：用户确认版本正确、无键盘、连点两次也无反应——放弃在底栏一排按钮上继续排错，
//       按用户建议把编辑态所有操作收进「☰ 编辑操作」下拉菜单（保存/保存并返回/退出编辑/
//       上一张/下一张），底栏旧按钮在编辑态一律隐藏，只留菜单触发器与页码。菜单用文档级委托，
//       pointerdown + click 双通道，250ms 去抖。
//       五处 ?v 刷为 lite-sticky-edit-menu-20261202，APP_VERSION/manifest 1.10.150→1.10.151。
// v340：用户反馈编辑态点「上一张/下一张」不应退出编辑，只换页。新增 calStickyStepInEdit()：
//       有改动先保存 → calStickyRenderPage 换页 → textarea 换成新页原文 → 清脏/折叠/行号条，
//       全程保持 calStickyEditMode=true；菜单翻页、键盘 ←/→、触摸滑动都改走它。
//       五处 ?v 刷为 lite-edit-page-stay-20261202，APP_VERSION/manifest 1.10.151→1.10.152。
// v341：桌面便利贴编辑态翻页同样只换页、不换模式（对齐 LITE v340）。renderFlipPage 不再固定
//       editMode=false：有未保存改动先 saveNoteEdit，换页后把 editArea 换成新页原文并重置折叠/行号条。
//       五处 ?v 刷为 desktop-edit-page-stay-20261202，APP_VERSION/manifest 1.10.152→1.10.153。
// v342：桌面返回定位清单（主窗 + 便利贴）在每行直接显示「名称 · 日期 · 第 N 行」，与手机版同口径；
//       ⌧ 抽屉仍保留更详细的锚点/事件/显示日。
//       五处 ?v 刷为 desktop-return-line-info-20261202，APP_VERSION/manifest 1.10.153→1.10.154。
// v343：v342 明细行重复显示了标题（第一行 label 已有「便利贴『标题』」）；改为只显示日期+行号。
//       五处 ?v 刷为 desktop-return-no-dup-20261202，APP_VERSION/manifest 1.10.154→1.10.155。
// v344：桌面与手机版进入文本编辑时，编辑框自动滚到渲染视图当前可见位置对应的原文行
//       （先取首个可见 .ev-md-edit/.ev-cb/.md-unit-edit 的 data-line / data-start，再按行高换算 scrollTop）。
//       五处 ?v 刷为 edit-scroll-sync-20261202，APP_VERSION/manifest 1.10.155→1.10.156。
// v345：v344 实测无效——渲染视图底部的可见 data-line 锚点取不到，回退到 scrollTop=0。
//       改为滚动比例做主锚点（底部→编辑框底部），行号锚点只在接近比例时精修。
//       五处 ?v 刷为 edit-scroll-ratio-20261202，APP_VERSION/manifest 1.10.156→1.10.157。
// v346：v345 仍无效——scrollTop 在 textarea 仍 display:none 时被赋值，浏览器丢弃；
//       把滚动移到 .editing 生效且折叠初始化完成之后（桌面/手机版同改）。
//       五处 ?v 刷为 edit-scroll-visible-20261202，APP_VERSION/manifest 1.10.157→1.10.158。
// v347：v346 能滚动但位置对不上——比例把渲染高度当成原文行高。改为取渲染视图最上方可见
//       内容元素的文字，用 noteLineCompact / calLocateCompact 去原文精确找同一行；比例仅兜底。
//       五处 ?v 刷为 edit-scroll-text-anchor-20261202，APP_VERSION/manifest 1.10.158→1.10.159。
// v348：桌面编辑小圆点右键菜单（子事件 / 区块两套）加只读信息项，直接显示对应原文行号
//       （与「切换编辑行程并定位」同一 data-line / data-start 口径，从 1 开始）。
//       五处 ?v 刷为 dot-menu-line-info-20261202，APP_VERSION/manifest 1.10.159→1.10.160。
// v349：用户指定——进入编辑的滚动锚点取「当前画面第一个可见编辑小圆点」的 data-line / data-start，
//       文字锚点与滚动比例都降为兜底；同时过滤 display:none / visibility:hidden / opacity:0 的圆点。
//       五处 ?v 刷为 edit-scroll-dot-first-20261202，APP_VERSION/manifest 1.10.160→1.10.161。
// v350：v349 仍落到 110 行——过滤条件把 opacity:0 的 hover 小圆点全排除了，退回比例法。
//       去掉 opacity 过滤，只保留 display:none / visibility:hidden 判断。
//       五处 ?v 刷为 edit-dot-opacity-20261202，APP_VERSION/manifest 1.10.161→1.10.162。
// v351：新增「跳转到行号」——编辑态行号条右键菜单，第一项输入行号后精确滚动并落光标；
//       自动定位与菜单共用同一跳转核心（桌面 gotoEditLine / 手机版 calGotoEditLine）。
//       五处 ?v 刷为 goto-line-menu-20261202，APP_VERSION/manifest 1.10.162→1.10.163。
// v352：行号条 pointer-events:none 导致右键穿透到 textarea，菜单不出现。
//       改为监听编辑区容器，按 X 坐标是否落在行号条宽度内判断（桌面/手机版同改）。
//       五处 ?v 刷为 goto-line-pointer-20261202，APP_VERSION/manifest 1.10.163→1.10.164。
// v353：Electron 不支持 window.prompt，点「跳转到行号…」后没有任何输入界面。
//       改为菜单内嵌输入框 + 跳转按钮（Enter 亦可提交），桌面/手机版同改。
//       五处 ?v 刷为 goto-line-form-20261202，APP_VERSION/manifest 1.10.164→1.10.165。
// v354：跳转后光标对了但画面不滚——原文大量自动折行，行号×行高算不准。
//       行号条工厂暴露 lineTop(i)（镜像逐行真实像素位置），gotoEditLine / calGotoEditLine 改用它。
//       五处 ?v 刷为 goto-line-real-top-20261202，APP_VERSION/manifest 1.10.165→1.10.166。
// v355：围栏小事件群编辑弹窗的编辑框加块内行号（从 1 开始，与便利贴原文行号无关）；
//       复用 createLineGutter，新增 addCheckGutter 实例并在 tlOpenEditBlockDialog 启动。
//       五处 ?v 刷为 block-edit-gutter-20261202，APP_VERSION/manifest 1.10.166→1.10.167。
// v356：桌面便利贴 combo 增加「历史定位讯息」清单——定位前记录目标便利贴/事件与行号，
//       每条带 ✕ 可删除；locate / whereuse 命中才记（有三栏才不会记错行）。
//       五处 ?v 刷为 locate-history-20261202，APP_VERSION/manifest 1.10.167→1.10.168。
// v357：手机版实现同款「历史定位讯息」——locate / whereuse 定位前记录目标三栏，
//       combo 返回清单下方列出历史项，每条带 ✕ 可删；与桌面共用 localStorage 分端 key。
//       五处 ?v 刷为 cal-locate-history-20261202，APP_VERSION/manifest 1.10.168→1.10.169。
// v358：手机版翻页按钮收进底栏「☰ 翻页」下拉菜单（仿编辑操作菜单），并取消左右滑翻页避免误触。
//       五处 ?v 刷为 nav-menu-no-swipe-20261202，APP_VERSION/manifest 1.10.169→1.10.170。
// v359：手机版翻页菜单在「上一张 / 下一张」后面显示相邻便利贴名称（循环翻页同口径）。
//       五处 ?v 刷为 nav-menu-name-20261202，APP_VERSION/manifest 1.10.170→1.10.171。
// v360：翻页菜单名称去掉 <BIG>/# 等 MD 装饰（calStripTitleDecor），长度 18→22；
//       编辑操作菜单的上一张/下一张也带同样名称。
//       五处 ?v 刷为 nav-menu-name-clean-20261202，APP_VERSION/manifest 1.10.171→1.10.172。
// v361：定位找不到便利贴时先询问是否将该日程事件设为临时便利贴（仅本会话），同意后重建目录并重试定位。
//       五处 ?v 刷为 temp-sticky-offer-20261202，APP_VERSION/manifest 1.10.172→1.10.173。
// v362：桌面版也实现定位失败询问临时便利贴——主窗 tlOfferTempStickyForLocate 共用，
//       locate / whereuse 请求在继续定位前先询问并 tlOpenEventAsTempSticky。
//       五处 ?v 刷为 temp-sticky-desktop-20261202，APP_VERSION/manifest 1.10.173→1.10.174。
// v363：编辑框块内行号只在「编辑内容区块」显示；普通「编辑子事件（CheckBox）」不显示行号条。
//       五处 ?v 刷为 block-gutter-only-20261202，APP_VERSION/manifest 1.10.174→1.10.175。
// v364：行号条不可见时清空残留节点/宽度并 display:none，避免首次打开空白、再开残留旧数字。
//       五处 ?v 刷为 gutter-clear-hidden-20261202，APP_VERSION/manifest 1.10.175→1.10.176。
// v365：普通子事件编辑框仍残留行号——改用 CSS class .is-block 明确控制，打开/互切时立即切换。
//       五处 ?v 刷为 gutter-mode-class-20261202，APP_VERSION/manifest 1.10.176→1.10.177。
// v366：块内行号进一步限定 type==='gp'（围栏小事件群）；列表/分隔线/段落等区块不显示行号。
//       五处 ?v 刷为 gp-gutter-only-20261202，APP_VERSION/manifest 1.10.177→1.10.178。
// v367：手机版补上同款块内行号——编辑弹窗只有围栏分组(type=gp)显示，列表/分隔线/子事件不显示。
//       五处 ?v 刷为 mobile-gp-gutter-20261202，APP_VERSION/manifest 1.10.178→1.10.179。
// v368：历史定位讯息改为只在本次运行内存中保存，重启即清空（⛔不再写 localStorage）。
//       五处 ?v 刷为 history-memory-only-20261202，APP_VERSION/manifest 1.10.179→1.10.180。
// v369：历史定位讯息空列表也显示区块标题与占位提示，避免看起来像功能被取消。
//       五处 ?v 刷为 history-section-placeholder-20261202，APP_VERSION/manifest 1.10.180→1.10.181。
// v370：桌面便利贴来源行号优先用 checkbox 的权威 .ev-cb[data-line]（0-based），修正第12行记成13行。
//       五处 ?v 刷为 source-line-cb-authority-20261202，APP_VERSION/manifest 1.10.181→1.10.182。
// v371：v370 仍被 .md-unit 抢先；改为在 noteLocateFromRef 里直接取 .ev-md-check 内的 .ev-cb[data-line]。
//       五处 ?v 刷为 source-line-evcb-authority-20261202，APP_VERSION/manifest 1.10.182→1.10.183。
// v372：桌面名称/术语胶囊跳转也先询问临时便利贴（此前只有 locate/whereuse 接了）。
//       五处 ?v 刷为 temp-sticky-name-jump-20261202，APP_VERSION/manifest 1.10.183→1.10.184。
// v373：名称胶囊 / TERM 胶囊跳转也写入「历史定位讯息」（目标围栏起始行），两端同口径。
//       五处 ?v 刷为 history-gp-name-term-20261202，APP_VERSION/manifest 1.10.184→1.10.185。
// v374：桌面历史记录改为扫 sticky-note-order.events 全量事件（不再只扫已存在便利贴），
//       解决第一次目标还不是便利贴时不记录的问题；异步补记后重绘返回清单。
//       五处 ?v 刷为 history-all-events-20261202，APP_VERSION/manifest 1.10.185→1.10.186。
// v375：「历史定位讯息」每行加上序号（桌面+手机版）。
//       五处 ?v 刷为 history-numbered-20261202，APP_VERSION/manifest 1.10.186→1.10.187。
// v376：自动标示术语只加 [[ ]] 外框，不再把 TERM 说明一起写进正文（两端同口径）。
//       五处 ?v 刷为 autoterm-plain-marker-20261202，APP_VERSION/manifest 1.10.187→1.10.188。
// v377：桌面便利贴编辑态内容刷新时保留 textarea 游标与滚动位置，避免 Enter 后输入点跳回开头。
//       五处 ?v 刷为 caret-keep-20261202，APP_VERSION/manifest 1.10.188→1.10.189。
// v378：桌面便利贴编辑态 Enter 换行时锁定游标画面位置（只下移一行；底部时只上推刚好可见）。
//       五处 ?v 刷为 enter-caret-stable-20261202，APP_VERSION/manifest 1.10.189→1.10.190。
// v379：桌面便利贴退出编辑改为三选弹窗：保存并退出 / 放弃改动并退出 / 留在编辑。
//       五处 ?v 刷为 discard-edit-exit-20261202，APP_VERSION/manifest 1.10.190→1.10.191。
// v388：手机版行号圈示渲染态编辑小圆点（主编辑区/便利贴/区块弹层共用 createLineGutter.dotLines）；
//       五处 ?v 刷为 note-dot-gutter-20261206，APP_VERSION/manifest 1.10.199→1.10.200。
// v389：补可编辑 checkbox ✎ 圆点的全局 data-line（原先只有 ro 分支写），否则任务行收不进行号圈选快照；
//       五处 ?v 刷为 note-dot-task-line-20261206，APP_VERSION/manifest 1.10.200→1.10.201。
// v396：Lite 快捷插字入口覆盖主编辑区、行程备注、内容区块与便利贴；共享桌面插字引擎由 serve.py 代理并预缓存。
// v397：花括号指令属性调整改为点击「确认」后才应用，输入过程中不重复处理；更新 LITE 抽屉资源缓存。
//       资源查询戳刷为 gp-drawer-confirm-20261207，APP_VERSION/manifest 1.10.208→1.10.209。
// v398：新增 {list SCHEDULE} 日程清单、便利贴筛选及 UID 精确跳转；同步 LITE 渲染器与样式缓存。
//       资源查询戳刷为 gp-schedule-list-20261208，APP_VERSION/manifest 1.10.209→1.10.210。
// v399：SCHEDULE 清单所有日程均可点击；非便利贴可确认临时开启，并同时定位主窗与便利贴、写入历史定位讯息；修正按 UID 精确打开与返回定位。
//       资源查询戳刷为 gp-schedule-jump-20261208，APP_VERSION/manifest 1.10.210→1.10.211。
// v400：SCHEDULE 结果改为逐项换行并加可见序号；过滤结果重新连续编号。
//       资源查询戳刷为 gp-schedule-numbered-20261208，APP_VERSION/manifest 1.10.211→1.10.212。
// v401：{list STICKY} 与 {list SCHEDULE} 通用、{locate SCHEDULE} 与 {locate STICKY} 通用；
//       日程清单结果内容字号与 {list NAME} 结果内容一致（.85em）；抽屉保存设定保留原文头字。
//       资源查询戳刷为 enum-items-editor-20261209，APP_VERSION/manifest 1.10.212→1.10.213。
// v402：三下 Shift 快捷插字也认 {locate SCHEDULE}／{list STICKY}（原先只读 attrs.sticky，SCHEDULE 写法标题栏空白）；
//       并保留原文头字写回。共享插字引擎 /marker-quick-insert-main.js 同步刷戳。
//       APP_VERSION/manifest 1.10.213→1.10.214。
// v403：{enum} 支持 STICKY/SCHEDULE 日程标的（参考 {locate STICKY}：可带 DATE=/LINE=），chip 改用日程徽标 📅；
//       三下 Shift 插字表单同步可读写日程项。资源查询戳刷为 enum-items-editor-20261209。
// v404：修 {enum} 日程项「定位」被 pmenu 的名称/术语跳转委托抢先（那颗钮同时带 .gp-pmenu-nav-btn 与 .gp-locate-go），
//       三端 pmenu 委托一律让位给 {locate} 定位链。资源查询戳刷为 enum-items-editor-20261209。
// v405：{enum} 选单式枚举项目编辑器（表单＋抽屉两处；类型＋名称下拉按类型分池＋日期＋行号；可加入／删除），
//       并把排版重排（label 移到项目上方、名称独占一行、候选窗加宽）。
//       资源查询戳刷为 enum-items-editor-20261209，APP_VERSION/manifest 1.10.216→1.10.217。
// v406：{enum} 选中项「本次运行内保持、重启才清」——LITE 主窗加 calEnumSelectMemory＋MutationObserver 静默回填；
//       chip 加 data-enum-idx、apply 加 opts.restore 守卫（回填不触发 action=jump 跳转）；
//       共享 /vsr.js 同步改（便利贴渲染走它）。资源查询戳刷为 enum-select-persist-20261209，
//       APP_VERSION/manifest 1.10.217→1.10.218。
// v407：修 v406 的回归——主进程注入把抽屉 data-gp-temp-param（layout/action）的 option[selected] 一起清掉，
//       渲染端 gpGpDrawerHydrate 判「控件≠data-gp-enum-layout」→ 整块重建菜单 → 翻页回来横式变直式且选择消失。
//       改为只动 pmenu/enum 自己的 select；gpGpEnumRerender 另加「重建前记选中项、重建后静默回填」。
//       共享 /vsr.js 改 → 资源查询戳刷为 enum-layout-keep-20261209，APP_VERSION/manifest 1.10.218→1.10.219。
// v408：{enum} 新增第三种排列 layout=menu —— 全部项目排成一行、可左右滑动（不换行），看得到画面外的项目；
//       三端 parse/渲染/抽屉控件/快捷插字表单同步；菜单结构与横式同为 chips（选中记忆与回填全复用），
//       定位钮留在滑动容器外。资源查询戳刷为 enum-layout-menu-20261209，APP_VERSION/manifest 1.10.219→1.10.220。
// v409：选中的 {enum} 胶囊用粗一点的边框线描边（border-width:2px + 实色），与未选中项目区别；
//       三端 apply 同步选中态（is-selected class + data-gp-enum-selected 双写，旧的清掉）。
//       资源查询戳刷为 enum-chip-selected-20261209，APP_VERSION/manifest 1.10.220→1.10.221。
// v410：滑动菜单的滚动条压住文字（macOS overlay 滚动条浮在内容上）→ 改用 ::-webkit-scrollbar 细条（height .35em）
//       ＋底部留白；⛔移除 scrollbar-width: thin（新版 Chromium 会用它覆盖 ::-webkit-scrollbar 自定义样式）。
//       只改 CSS → 资源查询戳刷为 enum-menu-scrollbar-20261209，APP_VERSION/manifest 1.10.221→1.10.222。
// v411：滚动条再细（视觉约 3px）：命中区 .6em ＋ thumb 上下各 .17em 透明 border ＋ background-clip: content-box。
//       资源查询戳刷为 enum-menu-scrollbar2-20261209，APP_VERSION/manifest 1.10.222→1.10.223。
// v412：新增 {menu} 横式选单指令（嵌套花刮号解析、三端渲染、点选框内替换、便利贴选择记忆）。
//       资源查询戳刷为 menu-directive-20261210，APP_VERSION/manifest 1.10.223→1.10.224。
// v413：跨行 {menu} 在分块前先保护整颗 token（桌面主窗与 LITE 同修），避免内层指令被拆成独立块直接渲染。
//       资源查询戳刷为 menu-directive-crossline-20261210，APP_VERSION/manifest 1.10.224→1.10.225。
// v415（2026-12-11）：{menu} 外层 showDirective/folded 临时切换写入「当前指令」；原文初始化用 menu parser，
//       不再抓内层同名参数。桌面/VIEW/LITE 三端同修；/vsr.js 共享引擎改动，bump 让手机重拉。
//       APP_VERSION/manifest 1.10.226→1.10.227。
// v416（2026-12-11）：所有会渲染结果框的花刮号指令新增 icon=🪴（折叠成图标，点击展开/收起）。
//       三端渲染／属性抽屉／快捷插字同修；style.css 与共享引擎改动，bump 让手机重拉。
//       APP_VERSION/manifest 1.10.227→1.10.228。
// v417（2026-12-11）：折叠参数由 icon=🪴 改为 emoji=:herb:，原文只存短代码、显示转字符；
//       复用既有 gemoji 标准表（herb → 🌿），新增可搜索的 emoji 网格选择器。
//       APP_VERSION/manifest 1.10.228→1.10.229。
// v418（2026-12-11）：emoji 折叠态改为本次执行内保持（模块级记忆，翻页重绘回填、重启清空）；
//       同时折叠时隐藏结果框外框并加展开/关闭角标。五处资源戳同步刷新。
//       APP_VERSION/manifest 1.10.229→1.10.230。
// v419（2026-12-11）：新增 emojiOpen=true 存盘设定（抽屉勾选「重启后默认展开」），
//       指令原文保存展开预设；本次执行的点击仍只覆盖临时状态。资源戳同步刷新。
//       APP_VERSION/manifest 1.10.230→1.10.231。
// v420（2026-12-11）：emoji 折叠钮改插到结果框 legend 首位，与标题同一行左上角；
//       折叠时保留 legend 容器、只隐藏其余内容。资源戳同步刷新。
//       APP_VERSION/manifest 1.10.231→1.10.232。
// v421（2026-12-11）：属性抽屉 emoji 设定行加 flex-wrap，避免「重启后默认展开」勾选溢出面板。
//       APP_VERSION/manifest 1.10.232→1.10.233。
// v422（2026-12-11）：emoji 选择器去掉 300 条上限，渲染 gemoji 全表并显示结果条数。
//       APP_VERSION/manifest 1.10.233→1.10.234。
// v423（2026-12-11）：所有花刮号指令通用 Caption="..." 参数；显示在 emoji 后／无 emoji 时也显示。
//       抽屉、快捷插字、结果框与跳转型胶囊全接线。资源戳同步刷新。
//       APP_VERSION/manifest 1.10.234→1.10.235。
// v424（2026-12-11）：Caption 输入栏在启动/翻页时同步原文值（同 emoji 口径），
//       临时编辑用 data-gp-caption-touched 标记保护，原文初始化会清除该标记。资源戳同步刷新。
//       APP_VERSION/manifest 1.10.235→1.10.236。
// v425（2026-12-11）：emojiOpen 勾选框启动时同步原文参数（同 emoji/caption 口径），
//       临时勾选打 data-gp-emoji-open-touched，原文初始化清除。资源戳同步刷新。
//       APP_VERSION/manifest 1.10.236→1.10.237。
// v426（2026-12-11）：修正 emoji 设定行 checkbox 被 7em 输入框宽度撑开的问题；
//       「重启后默认展开」文案简化为「重启后展开」。资源戳同步刷新。
//       APP_VERSION/manifest 1.10.237→1.10.238。
// v427（2026-12-11）：hover emoji / Caption 时用 tooltip 显示「当前执行」的花刮号指令内容。
//       抽屉临时改设定后 tooltip 同步更新。资源戳同步刷新。
//       APP_VERSION/manifest 1.10.238→1.10.239。
// v428（2026-12-11）：whereuse NAME/TERM/TEXT 读取改为「引号后接属性或 } 才收尾」，
//       不再把 showCount/emoji/Caption 等尾参数吞进查询词造成当前指令重复。资源戳同步刷新。
//       APP_VERSION/manifest 1.10.239→1.10.240。
// v429（2026-12-20）：手机 LITE 补齐 {macro} 宏调用——宏定义库扫描、就地展开（Caption 不覆写内层）、
//       gpMacroNote 徽标 + 点击跳宏定义并支持返回 + 错误框；与桌面 tl* 宏族同口径。
//       calendar-editor.js / style.css / index.html 改，bump + 刷新主资源 ?v 戳让手机重拉；
//       APP_VERSION/manifest 1.10.240→1.10.241。marker-quick-insert-main.js 未改，其 ?v 戳不动。
// v430（2026-12-20）：三下 Shift 选区反查的 Caption 回填不再被 emoji 字段白名单挡住；
//       {macro} 也能带出原文 Caption。仅共享插字引擎 marker-quick-insert-main.js 改，
//       其 ?v 戳刷为 macro-caption-20261220；APP_VERSION/manifest 1.10.241→1.10.242。
// v431（2026-12-20）：嵌套宏展开时最外层调用的 Caption/来源优先，
//       不再被宏体里内层宏的 gpMacroNote 覆盖（calendar-editor.js 改，两端同口径）。
//       APP_VERSION/manifest 1.10.242→1.10.243。
// v432（2026-12-20）：宏调用徽标加上宏名称——宏调用：<别名>(<Caption>)，
//       alias 从 gpMacroFrom 剥出并在输出 HTML 前 escape（calendar-editor.js 两端同口径）。
//       APP_VERSION/manifest 1.10.243→1.10.244。
// v433（2026-12-20）：嵌套宏定位修正——徽标名字是最外层宏，gpLoc* 也要跟着换，
//       不再跳到宏体里内层宏的定义（calendar-editor.js 两端同口径）。
//       APP_VERSION/manifest 1.10.244→1.10.245。
// v437（2026-12-23）：简写 {宏="别名"} ≡ {macro NAME="别名"}，渲染前归一（calendar-editor.js 两端同口径）。
//       APP_VERSION/manifest 1.10.248→1.10.249。
// v438（2026-12-23）：{menu} 选项预览区内的嵌套 menu 禁止被同 key 记忆跨位置自动回填（calendar-editor.js 两端同口径）。
//       APP_VERSION/manifest 1.10.249→1.10.250。
// v447（2026-12-26）：{include SCHEDULE="标题" DATE="YYYY-MM-DD"} 插入对应日程事件的备注正文
//       （SCHEDULE/STICKY 等价、DATE 可选、属性抽屉与快捷插字同步；三端 tl/cal/gp 同口径）。
//       APP_VERSION/manifest 1.10.258→1.10.259。
// v448（2026-12-26）：结果框新增「▶ 展开结果 / ▼ 折叠结果」文字按钮（与旧 ▾ 箭头共享 checked，
//       会话内内存记忆、⛔不写回 .md；tl/cal/gp/desktop-note 四端同口径）。
//       APP_VERSION/manifest 1.10.259→1.10.260。
// v449（2026-12-26）：Markdown 表格超出围栏/容器时提供水平滚动条（renderMarkdown 末尾统一包 .md-table-scroll，
//       复用 .json-table-wrapper 与 .gp-enum-chips.is-menu 细滚动条口径；桌面+LITE 同口径）。
//       APP_VERSION/manifest 1.10.260→1.10.261。
// v450（2026-12-26）：表格水平延展上限＝显示器宽度 ×1.5（--gp-screen-w 由 gpSyncScreenWidth 四端写入，
//       min-width:100% + max-width:calc(var(--gp-screen-w,100vw)*1.5) + 单元格自动换行；桌面+LITE 同口径）。
//       APP_VERSION/manifest 1.10.261→1.10.262。
// v451（2026-12-26）：表格宽度上限改为纯内存动态循环（默认 1×，便利贴同宽→0.6→0.8→1→1.2→1.5→循环；
//       每张表带「↔ 1×」胶囊、点任一颗统一切换全窗；⛔不写回 .md / 不 localStorage；桌面+LITE 同口径）。
//       APP_VERSION/manifest 1.10.262→1.10.263。
// v452（2026-12-26）：性能修复——window.resize 时 screen.width 未变不再写 :root，倍率直接解析成 px，
//       避免启动/拖窗期间全文档表格反复重排（实测 40 表 ~65ms/次）；桌面+LITE 同口径。
//       APP_VERSION/manifest 1.10.263→1.10.264。
// v453（2026-12-27）：{locate NAME="X"} / {locate TERM="X"} 四端同口径——沿用 .gp-locate-go
//       新增 data-gp-locate-kind/name，点击走 list NAME/TERM 胶囊同款围栏定位链；
//       calendar-editor.js 与 /vsr.js 改动，bump 让手机重拉；APP_VERSION/manifest 1.10.264→1.10.265。
// v454（2026-12-27）：三下 Shift 快捷插字支持 {locate NAME/TERM} 自动感知与定位类型下拉
//       （STICKY/SCHEDULE/NAME/TERM）；calendar-editor.js / marker-quick-insert-lite.js /
//       /marker-quick-insert-main.js 改动，bump 让手机重拉；APP_VERSION/manifest 1.10.265→1.10.266。
// v455（2026-12-27）：{locate NAME/TERM} 定位按钮补 .gp-brace-mark 花括号（与 list NAME/TERM 胶囊同款）；
//       calendar-editor.js 与 /vsr.js 改动，bump 让手机重拉；APP_VERSION/manifest 1.10.266→1.10.267。
// v456（2026-12-27）：{pmenu}/{enum} 选单正文改走完整 include 展开链，修复 TERM 围栏 MD 表格中
//       嵌套 {include} 不渲染／列错位；calendar-editor.js 与 /vsr.js 改动，bump 让手机重拉；
//       APP_VERSION/manifest 1.10.267→1.10.268。
// v457（2026-12-27）：修复 v456 引发的启动性能回归——{pmenu}/{enum} 选项正文改「单层 include 展开」，
//       只展开选项正文（含 MD 表格单元格）里的 {include}，禁嵌套 pmenu/enum 递归；
//       calendar-editor.js 与 /vsr.js 改动，bump 让手机重拉；APP_VERSION/manifest 1.10.268→1.10.269。
// v459（2026-12-28）：全懒渲染——移除 data-content 预渲染与 8K 截断，点选/右键按需现算，
//       whereuse hits 的 anchor.gpManualLines 按 uid 去重到 linesByUid，消除数千万字符 DOM 属性。
//       calendar-editor.js 与 /vsr.js 改动，bump 让手机重拉；APP_VERSION/manifest 1.10.270→1.10.271。
// v460（2026-12-29）：三下 Shift {menu} 表单改「选单式项目编辑器」——标签＋内层指令两栏均带 ▼ 下拉清单，
//       非标准旧写法原样保留可删除；共享 /marker-quick-insert-main.js 与 style.css 改动，
//       资源查询戳刷为 lite-menu-items-editor-20261229；APP_VERSION/manifest 1.10.271→1.10.272。
// v461（2026-12-29）：属性调整框与三下 Shift 表单共用 gp-directive-schema.js 参数定义表——
//       新增 /gp-directive-schema.js 跨目录代理，calendar-editor.js / /vsr.js / /marker-quick-insert-main.js
//       的布尔参数组、栏位顺序、文案与组字全改读同一份表；资源查询戳刷为 lite-schema-20261229；
//       APP_VERSION/manifest 1.10.272→1.10.273。
// v462（2026-12-29）：属性调整框与三下 Shift 过滤／查询栏新增「输入框＋▼ 候选清单」——
//       NAME／TERM 复用围栏名称池，SCHEDULE 沿用 locate 日程候选窗；候选仅点 ▼ 时现算。
//       /gp-directive-schema.js、calendar-editor.js、/vsr.js、/marker-quick-insert-main.js 与 style.css 改动，
//       并修 {menu} 嵌套指令编辑：重选标示保留回填回调＋{list STICKY} 识别为日程清单表单；
//       资源查询戳刷为 lite-menu-edit-20261229；APP_VERSION/manifest 1.10.273→1.10.274。
// v463（2026-12-29）：{list SCHEDULE/STICKY} 结果排序＝「同名分组 + 组内日期降序」——
//       共享 gp-directive-schema.js 新增 sortScheduleRows，三端 *CollectGpScheduleList 统一接入；
//       资源查询戳刷为 lite-sched-sort-20261229；APP_VERSION/manifest 1.10.274→1.10.275。
// v464（2026-12-29）：{menu} 项目「指令原文」新增 ▼ 花指令框架下拉（精简骨架 20 项，四处同口径）——
//       /gp-directive-schema.js 新增 DIRECTIVE_SKELETONS / openDirectivePick / wrapDirectivePickInput；
//       资源查询戳刷为 lite-dir-pick-20261229；APP_VERSION/manifest 1.10.275→1.10.276。
// v465（2026-12-29）：修复 {menu} 未保存项目编辑在正文重建时丢失（点「✎ 指令」触发 sticky-note-order
//       → sticky-note-refresh）；/vsr.js 新增 captureDirtyMenus / restoreDirtyMenus，便利贴窗重建前后套用。
//       资源查询戳刷为 lite-menu-dirty-20261229；APP_VERSION/manifest 1.10.276→1.10.277。
// v466（2026-12-30）：三下 Shift {menu} 表单「✎ 指令」改为打开完整参数子窗体（同属性调整），
//       确认回填并恢复外层表单，取消/Esc 无损返回；资源查询戳刷为 lite-menu-subform-20261230；
//       APP_VERSION/manifest 1.10.277→1.10.278。
// v468（2026-12-30）：属性调整框 ▼ 候选清单与三下 Shift 同口径——输入部分字 180ms 防抖现算过滤，
//       逐输入栏序号丢弃乱序回包，清空时收起旧清单。资源查询戳 lite-view-sticky-20261230；
//       APP_VERSION/manifest 1.10.279→1.10.280。
// v469（2026-12-30）：共享 schema 增加 VIEW 虚拟日程行归一/排序/标签/属性/查找，
// v495（2027-01-01）：两栏差异高亮粒度改词元级 LCS（行内差异段再做词元对齐，相同 folded=/emoji=/空格不高亮，只高亮真正不同的值；相邻差异词元合并一段；修正行内多片段误插换行保 textContent 原样）；资源戳 lite-dirfold2-20270101；1.10.306→1.10.307。

// v494（2027-01-01）：属性调整框两栏「文本中的指令／当前指令」差异高亮——vsr gpGpDrawerSync 用 gpDirDiffHighlight（行级 LCS＋行内公共前后缀裁剪＋词边界吸附，复用 <mark> 先切原文逐段 esc 口径）仅把不同片段包 <mark class="gp-dir-diff">，data-raw 与 textContent 保真；gp-content.css / style.css 同口径红底高亮；资源戳 lite-dirfold2-20270101；1.10.305→1.10.306。

// v493（2027-01-01）：修复 --sticky 便利贴窗画面消失——vsr 的 GP_DRAWER_WIDTH_STEPS 声明晚于 gpSyncScreenWidth 调用（提前声明）＋59 个 vsr 内部函数未导出（marker/desktop-note 复制版调用→ReferenceError 中断整份脚本）；批量导出到 window；资源戳 lite-dirfold2-20270101；1.10.304→1.10.305。

// v492（2027-01-01）：修复 marker/desktop-note 两份顶层脚本崩溃（误从 vsr 复制进 global.gpGpDrawerConfirmTemp 暴露行——浏览器无 global→整份脚本 ReferenceError 中断＝三下 Shift 表单引擎全灭）＋GP_WHEREUSE_TEXT_RE_ANY 正则截断（缺 /i;）；扫描器与缩进函数内联进两份表单文件（window 有 vsr 新导出用之，否则走本地同款兜底＝不再依赖 vsr 版本）；资源戳 lite-dirfold2-20270101；1.10.303→1.10.304。

// v491（2027-01-01）：三下 Shift {menu} 表单预览去掉「将插入：」重复前缀（v488 改抽屉同款壳后 bar 已有「将插入」标签，正文再写前缀＝两次重复；tlMk/noteMarker 两处 UpdatePreview 同步）；资源戳 lite-dirfold2-20270101；1.10.302→1.10.303。

// v490（2027-01-01）：修复三下 Shift {menu} 表单读不回自己输出的单行指令（build 压单行插入，旧解析只认「一行一项」→ 重新编辑时整条单行只拆出 1 项）；vsr 新增 gpMenuItemsScan 字符扫描器（单行/多行通吃，与 calendar-editor tlParseMenuToken 同口径：引号整段跳过＋{} depth 配平＋{标签}={指令}；尾部 menu 自身参数作 tail 拼回最后一项 directive 保字节序），tlMk/noteMarker 两份 ParseMenuItemsText 扫描优先、扫不出回退旧逐行；LITE 经 /vsr.js 与 /marker-quick-insert-main.js 代理自动同款；资源戳 lite-dirfold2-20270101；1.10.301→1.10.302。

// v489（2027-01-01）：修复三下 Shift 指令选单预览框巨大空隙（nm-preview 复用抽屉壳后被旧规则 white-space:pre-wrap 咬到——markup 内 div 间换行缩进空白文本节点各渲染成空行；三端覆盖规则 .nm-preview.gp-drawer-source-wrap 追加 white-space:normal，code 自带 pre-wrap 不受影响＝pretty 缩进保持；desktop-note.html / index.html / style.css 三处各一行）；资源戳 lite-dirfold2-20270101；1.10.300→1.10.301。

//       所有接受 STICKY/SCHEDULE 的指令（list/toMenu/enum/include/locate）同口径；
//       LITE 无 __view__ 投影贴，函数名/签名对齐返回空。资源戳 lite-view-sticky-20261230；
//       APP_VERSION/manifest 1.10.280→1.10.281。
// v488（2027-01-01）：三下 Shift 指令选单预览框支持宽度倍率切换（markup 改抽屉同款壳：.nm-preview.gp-drawer-source-wrap[data-gp-drawer-box=mk] + .gp-drawer-bar（将插入 + gp-drawer-width-btn）+ .gp-drawer-scroll>code#tlMkPreview，复用 vsr gpCycleDrawerWidth 全局捕获点击与现成 CSS＝JS 零改动；CSS 三处加 wrap 13px / code 错误态 / [hidden] 兜底）；资源戳 lite-dirfold2-20270101；1.10.299→1.10.300。
// v487（2027-01-01）：三下 Shift 指令选单「将插入」预览按嵌套缩进显示（vsr 暴露 window.gpGpPrettyDirective 单点复用；marker-quick-insert-main.js tlMkUpdatePreview / desktop-note.js noteMarkerUpdatePreview 两处预览改 pretty——纯显示层，非花刮号指令原样返回，⛔「插入」仍是 build 原文单行；.nm-preview 本就 pre-wrap 无需改 CSS）；资源戳 lite-dirfold2-20270101；1.10.298→1.10.299。
// v486（2027-01-01）：游标落在某配对定界符上 → 该对两端按配对深度色加重高亮（gp-indent-pair，底色 .5＋实色描边，与徽标同色系；bOn 关着也生效，仅 {} 配对，[ ( 仍走金色高亮；m 改为 bOn||iOn 时计算）；资源戳 lite-dirfold2-20270101；1.10.297→1.10.298。
// v485（2027-01-01）：用户反馈缩进参考线无意义 → 改为花刮号配对数字徽标（每对 { } 右上角各一枚小徽标，两端同号同色，数字＝嵌套深度 6 色循环；badgeAt 钉字符右上角；⛔参考线/底色块已移除，gpIndentScan 保留）；资源戳 lite-dirfold2-20270101；1.10.296→1.10.297。
// v484（2027-01-01）：编辑框嵌套缩进参考线（cfg.indent 子系统，与配对高亮共用 mirror/overlay/rAF：每对 { } 一条竖向参考线（x=开括号左缘）+ 按深度着色的括号高亮块；gpIndentScan 与 gpFindBracketMatch 同口径跳引号；三份 createLineGutter 工厂同步，LITE 实例不启用=零行为变化）；资源戳 lite-dirfold2-20270101；1.10.295→1.10.296。
// v483（2027-01-01）：展开结果框 legend 新增「指令」折叠按钮（与「结果」按钮并列，文案缩短为 结果/指令；独立 .gp-include-dirfold-cb 折叠两段指令，纯 CSS :has，与结果折叠互不影响；view-sticky-rules.js / calendar-editor.js / style.css 三端同口径）；资源戳 lite-dirfold2-20270101；1.10.294→1.10.295。
// v482（2027-01-01）：展开结果框两段指令（文本中的指令／当前执行）按嵌套缩进显示（pretty 镜像元素 + 原节点保留原文由 CSS 隐藏，与属性抽屉两栏同口径；view-sticky-rules.js 统一实现）；资源戳 lite-dirfold2-20270101；1.10.293→1.10.294。
// v481（2027-01-01）：属性抽屉两栏标题移到框上方（不再左侧占宽）、每框加宽度倍率胶囊（原框同宽→0.4×→0.6×→1×→1.5×，只改内容宽不改框/面板宽，超宽在框内横向滚动；view-sticky-rules.js 统一实现）；资源戳 lite-drawer-width-20270101；1.10.292→1.10.293。
// v480（2027-01-01）：属性调整抽屉两栏（文本中的指令／当前指令）按嵌套缩进显示（纯显示层，data-raw 留单行原文供 tooltip）；资源戳 lite-dir-indent-20270101；1.10.291→1.10.292。
// v479（2027-01-01）：花刮号配对高亮（matching delimiters）——三份 createLineGutter 同步内置 bracket 子系统（离屏 mirror 量测 + overlay 高亮，{} [] () 嵌套 + 同行引号跳过，配不上标红）；LITE 工厂代码同步但实例不启用（零行为变化）；资源戳 lite-bracket-match-20270101；1.10.290→1.10.291。
// v477（2026-12-31）：修复嵌套 {menu} 属性调整写回报「原文指令已变动」（三端递归扫描所有 menu token）；资源戳 lite-nested-menu-20261231；1.10.288→1.10.289。
// v476（2026-12-31）：修复 {include SCHEDULE="标题"} 取清单行不含 notes 导致误报「没有备注内容」（三端按 uid 回查完整事件）；资源戳 lite-include-sched-20261231；1.10.287→1.10.288。
// v475（2026-12-31）：宽档滚动区上内边距 1.6em，避免名称徽标被 overflow 裁切；资源戳 lite-fence-badge-20261231；1.10.286→1.10.287。
// v474（2026-12-31）：宽度胶囊再下移贴紧 TERM/名称徽标（任意徽标围栏 margin-top .3em）；资源戳 lite-fence-tight-20261231；1.10.285→1.10.286。
// v473（2026-12-31）：宽度胶囊下移贴紧名称/TERM 胶囊；资源戳 lite-fence-gap-20261231；1.10.284→1.10.285。
// v472（2026-12-31）：围栏小事件群支持显示宽度倍率（与 MD 表格共用 GP_TABLE_WIDTH_STEPS 六档，独立状态默认「便利贴同宽」）；
//       /vsr.js 新增 gpFenceWidthShellHtml / gpApplyFenceWidth / gpCycleFenceWidth 与捕获点击委托，
//       style.css / calendar-editor.js / /vsr.js 改动；资源查询戳刷为 lite-fence-width-20261231；
//       APP_VERSION/manifest 1.10.283→1.10.284。
// v471（2026-12-31）：{include} 新增 onlyUndone（只看未完成，CSS :has 作用域）与 sort=orig|asc|desc（VIEW 小事件排序，
//       与便利贴 viewSortContainer 同口径）；共享 /gp-directive-schema.js 新增 SELECT_PARAMS 与视图排序工具，
//       calendar-editor.js / /vsr.js / marker-quick-insert-main.js 与 style.css 改动；
//       资源查询戳刷为 lite-include-params-20261231；APP_VERSION/manifest 1.10.282→1.10.283。
// v470（2026-12-30）：include 结果框/独立窗体透传 VIEW .vsr-display 页签 HTML 并套用共享页签默认，
//       stripViewPayload 加剥 data-gp-whereuse-hits；LITE 无 __view__，函数名/签名对齐。
//       资源戳 lite-view-tabs-20261230；APP_VERSION/manifest 1.10.281→1.10.282。
// v496（2027-01-01）：修复 showDirective=false 时结果框「指令」按钮展开仍看不到指令——两段指令（.gp-include-directive / .gp-exec-directive）⛔不再输出 hidden、常驻 DOM，showDirective 只决定 .gp-include-dirfold-cb 的默认 checked（checked＝展开显示指令，与「▶ 指令/▼ 指令」文案一致），运行时切换仅存会话内内存 Map、不写回 .md；*FoldControlHtml/*ExecDirectiveHtml/*ApplyGpParams 五端同口径，CSS :checked → :not(:checked)；资源戳 lite-dirfold2-20270101；1.10.307→1.10.308。
// v497（2027-01-01）：结果框展开「指令」后上下两段（文本中的指令／当前执行）差异高亮——三端 gpDirDiffApplyPair 复用 vsr gpDirDiffHighlight＋gpDirDiffKeyOf（FNV-1a 短指纹幂等），只写 pretty 镜像 innerHTML，⛔不动原节点 textContent/data-raw/.md；CSS 三端（gp-content.css／主窗 index.html 补齐／LITE style.css）同口径；资源戳 lite-pairdiff-20270101；1.10.308→1.10.309。
// v498（2027-01-01）：三下 Shift 指令感知修改框加宽 1/3（便利贴 #noteMarkerBox 380→calc(380*4/3)≈506.7px、主窗 #tlMkBox 410→546.7px、LITE #tlMkBox 460→613.3px；三端同口径，内部 .nm-preview 宽度倍率逻辑不变）；资源戳 lite-mkwidth-20270101；1.10.309→1.10.310。
// v499（2027-01-01）：修复三下 Shift {menu} 表单预览尾部参数重复——preset.raw 经 *MenuStripOwnTail 只留菜单项目（menu 自身参数由表单字段/build 重建），*ParseMenuItemsText 不再把 gpMenuItemsScan 的 tail 拼回最后一项；未闭合与含裸文本时原样保留防丢字；主窗/便利贴两端同步；资源戳 lite-menutail-20270101；1.10.310→1.10.311。
// v500（2027-01-01）：花刮号指令执行结果「项目胶囊右上角指令类型角标」——取胶囊对应指令首字母（{list}/{locate}→l、{include}→i、{menu}→m、{pmenu}→p、{enum}→e、{term}→t），复用 .gp-indent-badge 小徽标与 d1..d6 色板，data-gp-chip-type 纯显示层⛔不写回 .md；四端 CSS/JS 同口径；资源戳 lite-chiptype-20270101；1.10.311→1.10.312。
// v501（2027-01-01）：胶囊角标配色调整——字色改跟随便利贴正文色链（--gp-fg/--note-fg/--cal-sticky-fg/--ev-text），背景透明、去白描边与按字母上色；四端 CSS 同口径；资源戳 lite-chiptype2-20270101；1.10.312→1.10.313。
// v512（2027-01-02）：include 合成指令保留原文显式默认值（onlyUndone=false／sort=orig）——未动控件的原生框「当前执行」不再丢 onlyUndone=false（与宏调用框原文一致、消除误报差异）；三端 build 同口径；资源戳 lite-onlyundone-explicit-20270102；1.10.323→1.10.324。
// v511（2027-01-02）：紧急修复 v510 引入的全量 include 渲染崩溃——gpGpExecDirectiveHtml 误用局部依赖 D.esc（该函数作用域无 D → ReferenceError → 原生/宏调用全部兜成 missing），改用同 IIFE 顶层 escapeHtml；资源戳 lite-exec-escfix-20270102；1.10.322→1.10.323。
// v510（2027-01-02）：宏调用框「当前执行」仍空白的根治——三端 ExecDirectiveHtml 加 execText 参数，渲染源头直接填充（剥离宏标记版指令），懒渲染/预渲染回填的 HTML 天然带内容（不再依赖 hydrate/observer 时序）；27 处调用点传参；hydrate 补丁保留兜底；资源戳 lite-exec-fill-20270102；1.10.321→1.10.322。
// v509（2027-01-02）：宏调用框指令区显示层剥离宏来源标记（gpMacroFrom/gpMacroNote/gpLoc*）——四端 dirHtml 构造点包 tlGpMacroDisplayDirective 同名 helper（esc 包裹保留），显示与原生指令一致；解析/执行/徽标跳转仍用完整 token；资源戳 lite-macro-disp-20270102；1.10.320→1.10.321。
// v508（2027-01-02）：宏调用框「当前执行：」空白修复——四端 hydrate 对无属性抽屉的 box（宏调用框只输出徽标）补填当前执行＝原文指令；资源戳 lite-macro-exec-20270102；1.10.319→1.10.320。
// v507（2027-01-02）：宏调用 include 误报「找不到围栏小事件群「X"」」修复——三端 parseIncludeToken 改属性感知解析（attrRe quoted 值整体消费），gpMacroFrom="macro name=X" 值内的 name=X 不再被误读成 NAME 参数；回归 51 场景全过；资源戳 lite-inc-attr-20270102；1.10.318→1.10.319。
// v506（2027-01-02）：chip 三角方向语义全端统一——▼＝展开中、▶＝折叠中（结果 chip 原本展开态显示▶与围栏相反）；fold/dirfold 两个 checkbox 语义相反故方向规则拆分；资源戳 lite-fold-dir-20270102；1.10.317→1.10.318。
// v505（2027-01-02）：三个折叠三角统一「同一字形＋rotate」口径——fence 圆点/emoji 角标/chip 三角均单一 \25B6(或\25B8) 字形旋转，展开折叠形状一致；chip 文字与三角形分离（JS builder ×5 去 glyph 前缀＋CSS ::before）；资源戳 lite-fold-tri-20270102；1.10.316→1.10.317。
// v504（2027-01-02）：{gp} 折叠圆点改挂左上角编辑小圆点右侧（CSS absolute left:17px）＋图标改常用实心三角（▼ 展开／▶ 折叠）；三端 Apply 注入点同步；资源戳 lite-fold-dot-20270102；1.10.315→1.10.316。
// v503（2027-01-02）：{gp} 围栏小事件群「折叠到左上角小圆点」——folded= 参数默认值（三态）＋运行中点击切换（会话内存）；calParseGpAttrs/calGpFenceScan/calSplitMdBlocks/unit html＋calFenceFold 引擎；style.css/vsr.js 同步；资源戳 lite-fence-fold-20270102；1.10.314→1.10.315。
// v502（2027-01-01）：胶囊角标补回圆圈描边——背景保持透明，改 1px currentColor 细线（与字色/便利贴正文同色），圆角 5.5px 容器恢复可见圆圈；四端 CSS 同口径；资源戳 lite-chiptype3-20270101；1.10.313→1.10.314。
const CACHE_NAME = 'md-editor-lite-v512';
const ASSETS = [
  './',
  './index.html',
  './style.css?v=lite-onlyundone-explicit-20270102',
  './lunar.js',
  './almanac-s2t.js',
  './app.js',
  './md-renderer.js?v=lite-table-perf-20261226',
  './md-table-grid.js',
  './calendar-editor.js?v=lite-onlyundone-explicit-20270102',
  '/vsr.js?v=lite-onlyundone-explicit-20270102',
  './marker-quick-insert-lite.js?v=lite-locate-quick-20261227',
  './sticky-settings.js',
  './sticky-notes.js',
  '/marker-quick-insert-main.js?v=lite-chiptype3-20270101',
  '/gp-directive-schema.js?v=lite-chiptype3-20270101',
  './manifest.json',
  './icon.svg',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  // 🆕 2026-11-18：渲染依赖本地化（原 CDN 在大陆网络加载失败 → markdown/花括号指令全失效）。
  './vendor/marked.min.js',
  './vendor/marked-emoji.min.js',
  './vendor/gemoji-data.js',
  './vendor/katex.min.css',
  './vendor/katex.min.js',
  './vendor/hljs-common.min.js',
  './vendor/hljs-github.min.css'
];

// 網絡超時上限（ms）：超過就視為「連不上」，立刻回退快取，避免內網不可達時無限等待。
const FETCH_TIMEOUT = 3000;

// 包一層帶超時的 fetch：到時間未完成 → 拋錯（觸發回退快取）
function fetchWithTimeout(req, timeout) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), timeout);
    fetch(req)
      .then((res) => { clearTimeout(timer); resolve(res); })
      .catch((err) => { clearTimeout(timer); reject(err); });
  });
}

// 安裝事件 - 預緩存資源
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        console.log('緩存資源...');
        return cache.addAll(ASSETS);
      })
      .then(() => self.skipWaiting())
  );
});

// 激活事件 - 清理舊緩存
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    }).then(() => self.clients.claim())
  );
});

// 請求事件 - 緩存優先 + 後台更新；CDN 資源只緩存 GET 成功響應
self.addEventListener('fetch', (event) => {
  const req = event.request;

  // 只處理 GET 請求（POST/PUT 等直接放行）
  if (req.method !== 'GET') return;

  // 只處理同源資源或 https 的 CDN（其它跨域請求直接放行，避免干擾）
  const url = new URL(req.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isCdn = /cdn\.jsdelivr\.net$/.test(url.hostname) || /unpkg\.com$/.test(url.hostname);
  if (!isSameOrigin && !isCdn) return;

  event.respondWith(
    (async () => {
      const cached = await caches.match(req);

      // 後台更新：有快取也要嘗試拉新（不阻塞回應），成功則覆寫快取
      const networkUpdate = fetchWithTimeout(req, FETCH_TIMEOUT)
        .then((response) => {
          if (response && response.status === 200 && (response.type === 'basic' || response.type === 'cors')) {
            const responseClone = response.clone();
            caches.open(CACHE_NAME)
              .then((cache) => cache.put(req, responseClone))
              .catch(() => {});
          }
          return response;
        })
        .catch(() => null); // 網絡失敗/超時 → 忽略，繼續用快取

      // 若有快取：立即回傳快取，同時讓網絡更新在背景跑（stale-while-revalidate）
      if (cached) {
        event.waitUntil(networkUpdate);
        return cached;
      }

      // 無快取：只能等網絡，失敗則 SPA 兜底到首頁
      try {
        return await networkUpdate;
      } catch (_) {
        if (req.mode === 'navigate') {
          const indexHtml = await caches.match('./index.html');
          if (indexHtml) return indexHtml;
        }
        return Response.error();
      }
    })()
  );
});

// 消息事件 - 處理來自頁面的消息
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  // 回報自身版本（CACHE_NAME 尾碼），頁面狀態列拿來顯示 sw.js 版本
  if (event.data && event.data.type === 'GET_VERSION') {
    const reply = { type: 'VERSION', cacheName: CACHE_NAME };
    if (event.ports && event.ports[0]) event.ports[0].postMessage(reply);
    else if (event.source) event.source.postMessage(reply);
  }
});
