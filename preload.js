/**
 * 无限空间·AI智控台 - 预加载脚本
 * 
 * 功能：
 * 1. 在渲染进程和主进程之间搭建桥梁
 * 2. 暴露安全的 API 给渲染进程使用
 */

const { contextBridge, ipcRenderer, shell } = require('electron');

// 暴露 API 到渲染进程
contextBridge.exposeInMainWorld('electronAPI', {
  // 爬取网页
  crawlPage: (url) => ipcRenderer.invoke('crawl-page', url),
  
  // 保存数据
  saveData: (data, filename) => ipcRenderer.invoke('save-data', data, filename),
  
  // 获取应用信息
  getAppInfo: () => ipcRenderer.invoke('get-app-info'),
  
  // 启动 API 服务器
  startAPIServer: () => ipcRenderer.invoke('start-api-server'),
  
  // 停止 API 服务器
  stopAPIServer: () => ipcRenderer.invoke('stop-api-server'),
  
  // 获取 API 服务器状态
  getAPIStatus: () => ipcRenderer.invoke('get-api-status'),
  
  // 加载常用爬取网点
  loadBookmarks: () => ipcRenderer.invoke('load-bookmarks'),
  
  // 保存常用爬取网点
  saveBookmarks: (bookmarks) => ipcRenderer.invoke('save-bookmarks', bookmarks),

  // 加载卡片折叠状态
  loadCollapsedStates: () => ipcRenderer.invoke('load-collapsed-states'),

  // 保存卡片折叠状态
  saveCollapsedStates: (collapsedStates) => ipcRenderer.invoke('save-collapsed-states', collapsedStates),

  // 加载自定义 Headers Map
  loadHeadersMap: () => ipcRenderer.invoke('load-headers-map'),

  // 保存自定义 Headers Map
  saveHeadersMap: (headersMap) => ipcRenderer.invoke('save-headers-map', headersMap),

  // 打开网页预览新窗口
  openWebPreview: (url) => ipcRenderer.invoke('open-web-preview', url),
  
  // 打开外部浏览器窗口（解决千问等 SPA 兼容性问题）
  openExternalBrowser: (url) => ipcRenderer.invoke('openExternalBrowser', url),
  
  // 使用系统默认浏览器打开
  openExternal: (url) => shell.openExternal(url),
  
  // 打开元素查看器
  openElementViewer: (data) => ipcRenderer.invoke('open-element-viewer', data),
  
  // 打开邮件详情窗口
  openEmailDetail: (url) => ipcRenderer.invoke('open-email-detail', url),
  
  // 刷新元素查看器数据
  refreshElementViewer: () => ipcRenderer.invoke('refresh-element-viewer'),
  
  // 发送刷新数据到主进程
  sendElementRefreshData: (data) => ipcRenderer.send('element-refresh-data', data),
  
  // 监听主进程的刷新请求
  onElementRefreshRequest: (callback) => {
    ipcRenderer.on('request-element-refresh', () => callback());
  },
  
  // 监听测试选择器请求
  onTestSelector: (callback) => {
    ipcRenderer.on('test-selector', (event, selector) => callback(selector));
  },
  
  // 监听元素查看器数据更新
  onElementViewerUpdate: (callback) => {
    ipcRenderer.on('set-element-data', (event, data) => callback(data));
  },
  
  // 移除元素查看器监听
  removeElementViewerUpdateListener: (callback) => {
    ipcRenderer.removeListener('set-element-data', callback);
  },
  
  // 打开 AI 回复查看器
  openAiResponseViewer: (data) => ipcRenderer.invoke('open-ai-response-viewer', data),
  
  // 设置 AI 回复查看器加载状态
  setAiResponseLoading: (message) => ipcRenderer.invoke('set-ai-response-loading', message),
  
  // 设置 AI 回复查看器数据
  setAiResponseData: (data) => ipcRenderer.invoke('set-ai-response-data', data),
  
  // 设置 AI 回复查看器错误
  setAiResponseError: (errorMessage) => ipcRenderer.invoke('set-ai-response-error', errorMessage),
  
  // 设置 AI 回复查看器选择器
  setAiResponseSelector: (selector) => ipcRenderer.invoke('set-ai-response-selector', selector),
  
  // 发送任意 IPC 消息到主进程（用于附件上传等）
  send: (channel, data) => {
    const validChannels = ['set-pending-attachment', 'element-refresh-data', 'email-response', 'sticky-note-refresh', 'sticky-note-sync'];
    if (validChannels.includes(channel)) {
      ipcRenderer.send(channel, data);
    }
  },

  // 🆕 向宿主页面发送消息（webview 内使用，触发宿主 webview 元素的 ipc-message 事件）
  sendToHost: (channel, data) => {
    ipcRenderer.sendToHost(channel, data);
  },

  // 🆕 将 Base64 图片数据写入系统剪贴板（用于 Kimi 等平台）
  writeImageToClipboard: (base64Data, imageName) => ipcRenderer.invoke('write-image-to-clipboard', base64Data, imageName),
  
  // 🆕 将文本写入系统剪贴板（用于桌面APP脚本执行前准备消息）
  writeTextToClipboard: (text) => ipcRenderer.invoke('write-text-to-clipboard', text),
  
  // 🆕 激活主窗口（脚本执行完毕后回到主程式画面）
  activateMainWindow: () => ipcRenderer.invoke('activate-main-window'),
  
  // 通用 invoke 方法
  invoke: (channel, data) => {
    return ipcRenderer.invoke(channel, data);
  },
  
  // 🆕 打开 Emoji 速查表窗体（完整列出全部短码与图样，可搜索/分类/点击写入编辑器）
  openEmojiCheatSheet: (dark) => ipcRenderer.invoke('open-emoji-cheatsheet', { dark }),

  // 🆕 Emoji 速查表选中的表情 → 转发给本窗体，由编辑器插入到光标处
  pickEmoji: (text) => ipcRenderer.invoke('emoji-pick', { text }),

  // 🆕 监听 Emoji 速查表的插入请求（主进程转发），回调收到 { text }
  onEmojiPick: (callback) => {
    ipcRenderer.on('emoji-pick-request', (event, payload) => callback(payload));
  },

  // 🆕 --sticky 启动时主窗 show:false，主窗真正显示后通知渲染端补一次完整日历渲染
  onMainWindowShown: (callback) => {
    ipcRenderer.on('main-window-shown', (event, payload) => callback(payload));
  },

  // 桌面便利贴「在主程式打开」：主进程转发事件 key
  onStickyOpenEvent: (callback) => {
    ipcRenderer.on('open-sticky-event', (event, payload) => callback(payload));
  },

  // 桌面便利贴「滚动定位」：主进程转发事件 key（只滚动定位，不打开编辑框）
  onStickyScrollToEvent: (callback) => {
    ipcRenderer.on('scroll-sticky-event', (event, payload) => callback(payload));
  },

  // 🆕 桌面便利贴右键 TERM 胶囊「显示子／父节点」：主进程转发 {term, mode} → 开 📖 术语表并套父阶过滤
  onTermGlossaryRequest: (callback) => {
    ipcRenderer.on('open-term-glossary', (event, payload) => callback(payload));
  },

  // 🆕 桌面便利贴 {NAME=X} 名称胶囊点击：主进程转发 {name,fromKey,fromIdx} → 主窗全局搜索同名围栏并跳转＋滚动＋闪烁
  onGpNameRefRequest: (callback) => {
    ipcRenderer.on('gp-name-ref-jump', (event, payload) => callback(payload));
  },

  // 🆕 2026-11-22：便利贴 {list TERM} 花刮号胶囊点击 → 主进程转发 → 主窗跳到 TERM 围栏
  onGpTermRefRequest: (callback) => {
    ipcRenderer.on('gp-term-ref-jump', (event, payload) => callback(payload));
  },

  // 🆕 2026-11-24：便利贴 {whereuse TERM} 位置清单「定位」→ 主进程转发命中数据 → 主窗跳转
  onGpWhereuseRequest: (callback) => {
    ipcRenderer.on('gp-whereuse-jump', (event, payload) => callback(payload));
  },

  // 🆕 2026-11-30：便利贴 {locate STICKY/DATE/LINE} → 主窗记跳转层返回点并按三栏定位
  onGpLocateRequest: (callback) => {
    ipcRenderer.on('gp-locate-jump', (event, payload) => callback(payload));
  },

  onGpScheduleRequest: (callback) => {
    ipcRenderer.on('gp-schedule-jump', (event, payload) => callback(payload));
  },

  // 🆕 2026-11-22：calendar 关闭时，便利贴 TERM 胶囊本地查找围栏
  onGpLocalTermJump: (callback) => {
    ipcRenderer.on('gp-local-term-jump', (event, payload) => callback(payload));
  },

  // 🆕 2026-11-20：{NAME=X} 跳转后的「返回」悬浮按钮 —— 主进程广播显示/隐藏（主窗＋所有便利贴同时收）
  onGpReturnShow: (callback) => {
    ipcRenderer.on('gp-return-show', (event, payload) => callback(payload));
  },
  onGpReturnHide: (callback) => {
    ipcRenderer.on('gp-return-hide', (event, payload) => callback(payload));
  },
  // 🆕 主窗收到来源快照 → 还原滚动位置（origin.type==='main' 时由主进程定向发来）
  onGpReturnRestore: (callback) => {
    ipcRenderer.on('gp-return-restore', (event, payload) => callback(payload));
  },
  // 🆕 手动设定主窗返回定位点：主进程要求 renderer 抓一份当前滚动快照，保持与返回栈等长
  onGpReturnCapture: (callback) => {
    ipcRenderer.on('gp-return-capture', () => callback());
  },
  // 🆕 2026-11-21：手动点专属——抓「可过 IPC 的」滚动快照，带 token 回传给主进程按 token 认领
  onGpReturnCaptureManual: (callback) => {
    ipcRenderer.on('gp-return-capture-manual', (event, payload) => callback(payload));
  },
  // 🆕 2026-11-21：清单点选手动点返回——只用「事件识别 + 事件内相对锚点」还原主窗
  onGpReturnRestoreAnchor: (callback) => {
    ipcRenderer.on('gp-return-restore-anchor', (event, payload) => callback(payload));
  },
  // 🆕 便利贴定位完成回告（串行化：主窗等它滚完再滚自己）
  onGpJumpDone: (callback) => {
    ipcRenderer.on('gp-jump-done', (event, payload) => callback(payload));
  },

  // 🆕 桌面便利贴「新建便利贴」：Calendar 渲染端接收新建请求（浮层在便利贴窗内，这里只负责收/回）
  onNewStickyNoteRequest: (callback) => {
    ipcRenderer.on('new-sticky-note-request', (event, payload) => callback(payload));
  },

  // 🆕 桌面便利贴「建立 calendar 档案」：Calendar 渲染端接收「自动勾选 include」请求（新建档落盘后，由主进程转发来这里写回 ## INCLUDE 区块）
  onNewCalendarIncludeRequest: (callback) => {
    ipcRenderer.on('new-calendar-include-request', (event, payload) => callback(payload));
  },

  // 🗑 桌面便利贴「删除便利贴」：Calendar 渲染端接收删除请求（删块在 Calendar 这一处统一处理）
  onDeleteStickyNoteRequest: (callback) => {
    ipcRenderer.on('delete-sticky-note-request', (event, payload) => callback(payload));
  },

  // 桌面便利贴「手动刷新」：便利贴窗请求主程式重新渲染该张并推送最新内容
  onStickyRefreshRequest: (callback) => {
    ipcRenderer.on('sticky-note-refresh-request', (event, payload) => callback(payload));
  },

  // 桌面便利贴「全懒渲染」：单条选项内容按需现算请求（主窗渲染端响应）
  onGpLazyPreviewRequest: (callback) => {
    ipcRenderer.on('gp-lazy-preview-request', (event, payload) => callback(payload));
  },

  // 桌面便利贴：从便利贴窗请求切换「分体显示 / 翻页显示」模式（主进程转发给主程式渲染端执行）
  onStickySetMode: (callback) => {
    ipcRenderer.on('sticky-set-mode', (event, payload) => callback(payload));
  },

  onStickyStateChanged: (callback) => {
    ipcRenderer.on('sticky-note-state-changed', (event, payload) => callback(payload));
  },

  // 🧩 自定义「VIEW 便利贴」规则变更：主进程存完档通知日历窗重算投影贴清单
  onViewStickyRulesChanged: (callback) => {
    ipcRenderer.on('view-sticky-rules-changed', (event, payload) => callback(payload));
  },

  // 桌面便利贴「编辑模式」回写：主进程转发请求给 Calendar 渲染进程，由其按既有流程写回 calendar.md
  onStickyEdit: (callback) => {
    ipcRenderer.on('sticky-note-edit', (event, payload) => callback(payload));
  },

  // 行程回馈式闹铃：同步未完成提醒并接收需写回行程的操作
  syncAlarms: (alarms) => ipcRenderer.invoke('alarm-sync', alarms),
  alarmAction: (action, alarmId, note) => ipcRenderer.invoke('alarm-action', { action, alarmId, note }),
  loadAlarmSettings: () => ipcRenderer.invoke('alarm-load-settings'),
  saveAlarmSettings: (settings) => ipcRenderer.invoke('alarm-save-settings', settings),
  onAlarmShow: (callback) => {
    ipcRenderer.on('alarm-show', (event, payload) => callback(payload));
  },
  onAlarmUpdate: (callback) => {
    ipcRenderer.on('alarm-update', (event, payload) => callback(payload));
  },
  onAlarmActionError: (callback) => {
    ipcRenderer.on('alarm-action-error', (event, payload) => callback(payload));
  },
  onAlarmActionRequest: (callback) => {
    ipcRenderer.on('alarm-action-request', (event, payload) => callback(payload));
  },
  respondToAlarmAction: (requestId, result) =>
    ipcRenderer.invoke('alarm-action-result', { requestId, result }),

  // 打开 DOM 树查看器
  openDomTreeView: (data) => ipcRenderer.invoke('open-dom-tree-viewer', data),
  
  // 刷新 DOM 树
  refreshDomTree: () => ipcRenderer.invoke('refresh-dom-tree'),
  
  // 发送 DOM 树刷新数据
  sendDomTreeRefreshData: (data) => ipcRenderer.send('dom-tree-refresh-data', data),
  
  // 监听 DOM 树刷新请求
  onDomTreeRefreshRequest: (callback) => {
    ipcRenderer.on('request-dom-tree-refresh', () => callback());
  },
  
  // 监听事件
  onCrawlComplete: (callback) => {
    ipcRenderer.on('crawl-complete', (event, data) => callback(data));
  },
  
  // 移除事件监听
  removeCrawlCompleteListener: (callback) => {
    ipcRenderer.removeListener('crawl-complete', callback);
  },

  // 🆕 v1.0.0-45: 通知主进程记录当前服务卡片（用于"识别后台服务"功能）
  setCurrentServiceCard: (index) => ipcRenderer.invoke('set-current-service-card', index),

  // 🆕 监听全局快捷键触发的浮动视窗切换（卡片页签）
  onToggleFloatingWindow: (callback) => {
    ipcRenderer.on('toggle-floating-window', () => callback());
  },

  // 🆕 监听全局快捷键触发的浮动视窗切换（通用页签）
  onToggleFloatingWindowGeneral: (callback) => {
    ipcRenderer.on('toggle-floating-window-general', () => callback());
  },

  // 🆕 移除浮动视窗切换监听
  removeToggleFloatingWindowListener: (callback) => {
    ipcRenderer.removeListener('toggle-floating-window', callback);
  },

  // ========== 排程设定相关 API ==========
  loadSchedules: () => ipcRenderer.invoke('load-schedules'),
  saveSchedules: (schedules) => ipcRenderer.invoke('save-schedules', schedules),
  loadSchedulerLogs: () => ipcRenderer.invoke('load-scheduler-logs'),
  saveSchedulerLogs: (logs) => ipcRenderer.invoke('save-scheduler-logs', logs),

  // ========== 桌面APP自动化相关 API ==========
  desktopAppSendMessage: (data) => ipcRenderer.invoke('desktop-app-send-message', data),
  desktopAppActivate: (appName) => ipcRenderer.invoke('desktop-app-activate', appName),
  desktopAppMoveToCopyBtn: (data) => ipcRenderer.invoke('desktop-app-move-copy-btn', data),
  desktopAppCaptureTemplate: (data) => ipcRenderer.invoke('desktop-app-capture-template-v2', data),
  desktopAppFindTemplate: (data) => ipcRenderer.invoke('desktop-app-find-template', data),
  desktopAppCopyMarkdownByImage: (data) => ipcRenderer.invoke('desktop-app-copy-markdown-by-image', data),
  desktopAppCheckExists: (appName) => ipcRenderer.invoke('desktop-app-check-exists', appName),
  desktopAppGetUIElements: (appName) => ipcRenderer.invoke('desktop-app-get-ui-elements', appName),
  desktopAppRecordAnchor: (data) => ipcRenderer.invoke('desktop-app-record-anchor', data),
  desktopAppReplayAnchor: (data) => ipcRenderer.invoke('desktop-app-replay-anchor', data),
  desktopAppGetWindowInfo: (appName) => ipcRenderer.invoke('desktop-app-get-window-info', appName),
  desktopAppSetWindowInfo: (data) => ipcRenderer.invoke('desktop-app-set-window-info', data),
  desktopAppRunScript: (data) => ipcRenderer.invoke('run-automation-script', data),
  // 🆕 区域截图与可视化框选
  desktopAppCaptureRegion: (data) => ipcRenderer.invoke('desktop-app-capture-region', data),
  desktopAppSelectRegion: (data) => ipcRenderer.invoke('desktop-app-select-region', data),
  desktopAppPreviewCaptureRegion: (data) => ipcRenderer.invoke('desktop-app-preview-capture-region', data),
  resolveSelectRegion: (result) => ipcRenderer.send('desktop-app-select-region-result', result),
  minimizeMainWindow: () => ipcRenderer.invoke('minimize-main-window'),
  restoreMainWindow: () => ipcRenderer.invoke('restore-main-window'),
  // 🆕 脚本数据独立存储
  loadScriptsData: () => ipcRenderer.invoke('load-scripts-data'),
  saveScriptsData: (data) => ipcRenderer.invoke('save-scripts-data', data),
 // 打开文件对话框
  openFileDialog: (options) => ipcRenderer.invoke('open-file-dialog', options),
  previewFile: (filePath) => ipcRenderer.invoke('preview-file', filePath),
  
  // 插件数据存储（JSON 文件）
  loadPluginData: (pluginName) => ipcRenderer.invoke('load-plugin-data', pluginName),
  savePluginData: (pluginName, data) => ipcRenderer.invoke('save-plugin-data', pluginName, data),

  // ToDo 卡片独立文件存储
  loadTodos: () => ipcRenderer.invoke('load-todos'),
  saveTodos: (todos) => ipcRenderer.invoke('save-todos', todos),
  deleteTodoFile: (todoId) => ipcRenderer.invoke('delete-todo-file', todoId),
  archiveTodo: (todoId) => ipcRenderer.invoke('archive-todo', todoId),
  getArchivedCount: () => ipcRenderer.invoke('get-archived-count'),
  renameTodoFile: (oldId, newId) => ipcRenderer.invoke('rename-todo-file', oldId, newId),
  // 📋 列出 todos 资料目录下所有 todo-{id}.json 的文件元数据（前端「文件列表」下拉）
  listTodoFiles: () => ipcRenderer.invoke('list-todo-files'),
  getDataDir: () => ipcRenderer.invoke('get-data-dir'),
  getTodoDataDir: () => ipcRenderer.invoke('get-todo-data-dir'),
  saveTodoDataDirConfig: (dir) => ipcRenderer.invoke('save-todo-data-dir-config', dir),
  getCalendarDataDir: () => ipcRenderer.invoke('get-calendar-data-dir'),
  saveCalendarDataDirConfig: (dir) => ipcRenderer.invoke('save-calendar-data-dir-config', dir),
  openDirDialog: () => ipcRenderer.invoke('open-dir-dialog'),
  listAllFilesInDir: (dir) => ipcRenderer.invoke('list-all-files-in-dir', dir),
  getTextExtensions: () => ipcRenderer.invoke('get-text-extensions'),
  readFileByPath: (absolutePath) => ipcRenderer.invoke('read-file-by-path', absolutePath),
  checkFileExists: (absolutePath) => ipcRenderer.invoke('check-file-exists', absolutePath),
  createFileByPathIfAbsent: (absolutePath, content) => ipcRenderer.invoke('create-file-by-path-if-absent', absolutePath, content),
  saveFileByPath: (absolutePath, content) => ipcRenderer.invoke('save-file-by-path', absolutePath, content),
  deleteFileByPath: (absolutePath, allowedRoot) => ipcRenderer.invoke('delete-file-by-path', absolutePath, allowedRoot),
  // ✏️ 通用文件改名（按绝对路径，MD/JSON/HTML/任意文本共用；守卫见主进程 rename-file-by-path）
  renameFileByPath: (oldAbsolutePath, newAbsolutePath, allowedRoot) => ipcRenderer.invoke('rename-file-by-path', oldAbsolutePath, newAbsolutePath, allowedRoot),

  // todo 卡片：按 id 实时重读单个卡片文件（打开卡片前同步 iCloud/外部变更）
  readTodoFile: (id) => ipcRenderer.invoke('read-todo-file', id),

  // MD 纯文本文件存储（与 todo 卡片完全分离，不进 Gallery）
  listMdFiles: () => ipcRenderer.invoke('list-md-files'),
  readMdFile: (id) => ipcRenderer.invoke('read-md-file', id),
  saveMdFile: (id, content) => ipcRenderer.invoke('save-md-file', id, content),
  deleteMdFile: (id) => ipcRenderer.invoke('delete-md-file', id),

  // 一般 JSON 文件存储（与 todo 卡片 / MD 纯文本 完全分离；排除 todo-*.json）
  listJsonFiles: () => ipcRenderer.invoke('list-json-files'),
  readJsonFile: (id) => ipcRenderer.invoke('read-json-file', id),
  saveJsonFile: (id, content) => ipcRenderer.invoke('save-json-file', id, content),
  deleteJsonFile: (id) => ipcRenderer.invoke('delete-json-file', id),

  // HTML 文件存储（与 todo 卡片 / MD / JSON 完全分离）
  listHtmlFiles: () => ipcRenderer.invoke('list-html-files'),
  readHtmlFile: (id) => ipcRenderer.invoke('read-html-file', id),
  saveHtmlFile: (id, content) => ipcRenderer.invoke('save-html-file', id, content),
  deleteHtmlFile: (id) => ipcRenderer.invoke('delete-html-file', id),

  // 读取股票配置（HTTP Get 智能识别用）
  readStockConfig: () => ipcRenderer.invoke('read-stock-config'),

  // HTTP GET API 调用
  apiCall: (config) => ipcRenderer.invoke('api-call', config)
});

console.log('[Preload] 预加载脚本已加载');
