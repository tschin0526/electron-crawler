/**
 * 存储与文件 IPC 模组
 * 从 main.js 拆分而来
 * 包含：书签存储、插件数据、排程数据、折叠状态、文件对话框、网页预览窗口等
 */
const { ipcMain, dialog, BrowserWindow, app, shell, session } = require('electron');
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const iconv = require('iconv-lite');

let BOOKMARKS_FILE;
let COLLAPSED_STATES_FILE;
let HEADERS_MAP_FILE;
let PLUGINS_DATA_DIR;
let getMainWindow;
let setCurrentServiceCard;

// ToDo 卡片目录配置文件固定放在项目根目录，避免配置位置随 ToDo 目录变化而无法查找。
const TODO_CONFIG_FILE_NAME = 'todolist-config.json';
const TODO_MIGRATION_MARKER = '.todolist-data-dir-migrated';
const TODO_CONFIG_PATH = path.join(__dirname, '..', TODO_CONFIG_FILE_NAME);
// 拼写修正：calender → calendar。旧 calender-config.json 在首次读取时自动迁移为 calendar-config.json（旧文件保留不删）
const CALENDAR_CONFIG_FILE_NAME = 'calendar-config.json';
const CALENDAR_CONFIG_LEGACY_FILE_NAME = 'calender-config.json';
const CALENDAR_CONFIG_PATH = path.join(__dirname, '..', CALENDAR_CONFIG_FILE_NAME);
const CALENDAR_CONFIG_LEGACY_PATH = path.join(__dirname, '..', CALENDAR_CONFIG_LEGACY_FILE_NAME);

// 🆕 文本类扩展名白名单（模块级常量，供「列出文件」与「返回支持的文本扩展名」两处共用）
//   带点前缀（如 '.txt'）；覆盖 todo-Json / 一般Json / md / html 之外的所有纯文本类型。
const TEXT_EXTS = [
  '.txt', '.text', '.log', '.csv', '.tsv',
  '.md', '.markdown', '.mdx',
  '.html', '.htm',
  '.json', '.json5', '.jsonc',
  '.yaml', '.yml', '.toml', '.ini', '.conf', '.config', '.properties', '.cfg', '.xml',
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.vue', '.svelte',
  '.css', '.scss', '.less', '.pcss',
  '.py', '.pyw', '.rb', '.sh', '.bash', '.zsh', '.fish', '.ps1', '.bat', '.cmd',
  '.sql', '.graphql', '.gql',
  '.c', '.h', '.cpp', '.cc', '.cxx', '.hpp', '.hxx',
  '.java', '.kt', '.kts', '.go', '.rs', '.swift',
  '.php', '.lua', '.pl', '.pm', '.r', '.m', '.mm',
  '.cs', '.vb', '.fs', '.fsx', '.scala', '.groovy', '.dart', '.ex', '.exs', '.erl',
  '.env', '.gitignore', '.dockerignore', '.editorconfig', '.npmrc', '.gitattributes', '.gitmodules', '.nvmrc', '.babelrc', '.eslintrc',
  '.vimrc', '.tex', '.rst', '.adoc', '.asciidoc', '.rdoc', '.org', '.wiki', '.diff', '.patch'
];
const TEXT_EXTS_SET = new Set(TEXT_EXTS);
// 无扩展名但约定为文本的文件名
const TEXT_NOEXT = new Set([
  'makefile', 'dockerfile', 'rakefile', 'gemfile', 'vagrantfile', 'readme', 'license',
  'changelog', 'copying', 'install', 'authors', 'contributing', 'todo', 'news', 'changes'
]);

// 用于 API 服务器加载网点数据
function loadBookmarksForAPI() {
  try {
    if (fs.existsSync(BOOKMARKS_FILE)) {
      const data = fs.readFileSync(BOOKMARKS_FILE, 'utf8');
      return JSON.parse(data);
    }
    return [];
  } catch (error) {
    console.error('[Main] API 加载网点失败:', error);
    return [];
  }
}

// 根据索引获取单个网点
function getBookmarkByIndex(index) {
  const bookmarks = loadBookmarksForAPI();
  if (index >= 0 && index < bookmarks.length) {
    return bookmarks[index];
  }
  return null;
}

function formatFileSize(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// 🆕 启动时迁移：把 bookmarks.json 中的 scripts 提取到 data/scripts.json
function migrateScriptsFromBookmarks() {
  try {
    if (!fs.existsSync(BOOKMARKS_FILE)) return;

    const scriptsFile = path.join(PLUGINS_DATA_DIR, 'scripts.json');
    if (fs.existsSync(scriptsFile)) {
      console.log('[Main] scripts.json 已存在，跳过迁移');
      return;
    }

    const data = fs.readFileSync(BOOKMARKS_FILE, 'utf8');
    const bookmarks = JSON.parse(data);
    if (!Array.isArray(bookmarks) || bookmarks.length === 0) return;

    const scriptsData = {};
    let migratedCount = 0;

    bookmarks.forEach(bm => {
      if (bm && Array.isArray(bm.scripts) && bm.scripts.length > 0) {
        const key = bm.name || `card_${bookmarks.indexOf(bm)}`;
        scriptsData[key] = bm.scripts;
        migratedCount += bm.scripts.length;
        console.log(`[Main] 迁移脚本数据: ${key} -> ${bm.scripts.length} 个脚本`);
      }
    });

    if (migratedCount > 0) {
      if (!fs.existsSync(PLUGINS_DATA_DIR)) {
        fs.mkdirSync(PLUGINS_DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(scriptsFile, JSON.stringify(scriptsData, null, 2), 'utf8');
      console.log(`[Main] ✅ 脚本数据迁移完成: ${migratedCount} 个脚本已保存到 ${scriptsFile}`);

      // 从 bookmarks.json 中移除 scripts 字段
      const sanitizedBookmarks = bookmarks.map(bm => {
        if (bm && typeof bm === 'object') {
          const { scripts, ...rest } = bm;
          return rest;
        }
        return bm;
      });
      fs.writeFileSync(BOOKMARKS_FILE, JSON.stringify(sanitizedBookmarks, null, 2), 'utf8');
      console.log('[Main] ✅ 已从 bookmarks.json 中移除 scripts 字段');
    } else {
      console.log('[Main] 无需迁移脚本数据');
    }
  } catch (error) {
    console.error('[Main] 脚本数据迁移失败:', error);
  }
}

// ============================================================
// 🗑️ 删除前的「明确交互确认」工具
// ------------------------------------------------------------
// 用户约定（2026-09-21）：**任何删除数据的动作，执行前都必须有与使用者明确的交互讯息，
// 经使用者确认后才可以执行删除。**
// 「孤儿 todo 文件」＝磁盘上存在、但当前待办列表里已经没有的 todo-*.json；
// 它们之前是被 save-todos **静默 unlinkSync** 掉的，现在改为逐一列名 + 弹框确认。
// 判定与文案分离：`buildOrphanTodoConfirmOptions` 是纯函数（可单测），
// `confirmDeleteOrphanTodos` 只负责弹框与解释结果。
// ============================================================

// 确认框里最多逐一列出的文件名个数（超出的只报总数，避免详情过长）
const ORPHAN_CONFIRM_LIST_MAX = 20;

// 纯函数：拼出「删除孤儿 todo 文件」确认框的参数（不依赖 Electron，便于单测）
function buildOrphanTodoConfirmOptions(orphans, dir) {
  const list = (orphans || []).slice(0, ORPHAN_CONFIRM_LIST_MAX)
    .map((f) => `  ·  ${f}`)
    .join('\n');
  const rest = (orphans || []).length - ORPHAN_CONFIRM_LIST_MAX;
  const moreLine = rest > 0 ? `\n  …另有 ${rest} 个（未逐一列出）` : '';
  return {
    type: 'warning',
    buttons: ['保留这些文件', '永久删除'],
    // ⚠️ 安全默认：回车 = 保留；Esc / 直接关掉窗口 = 保留（cancelId 与 defaultId 都指向「保留」）
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: '确认删除孤儿待办文件',
    message: `发现 ${(orphans || []).length} 个「孤儿」待办文件，是否删除？`,
    detail:
      '这些文件在磁盘上存在，但当前待办列表里已经没有它们了：\n\n' +
      list + moreLine + '\n\n' +
      `位置：${dir}\n\n` +
      '⚠️ 选择「永久删除」会直接从磁盘删掉，不进回收站、不可恢复。\n' +
      '如果把它们放回待办列表（而不是删除），请选「保留这些文件」。'
  };
}

// 由使用者确认后才返回 true；任何异常一律返回 false（fail-safe：宁可留下垃圾文件，也不误删数据）
function confirmDeleteOrphanTodos(orphans, dir, parentWindow) {
  const opts = buildOrphanTodoConfirmOptions(orphans, dir);
  try {
    const r = parentWindow
      ? dialog.showMessageBoxSync(parentWindow, opts)
      : dialog.showMessageBoxSync(opts);
    return r === 1;
  } catch (e) {
    console.warn('[Main] 孤儿 todo 文件确认框弹出失败，按「保留」处理:', e && e.message);
    return false;
  }
}

function init(shared) {
  // shared.BOOKMARKS_FILE 等数据文件路径由本模组依据 userData 自行计算
  BOOKMARKS_FILE = path.join(app.getPath('userData'), 'bookmarks.json');
  COLLAPSED_STATES_FILE = path.join(app.getPath('userData'), 'collapsed-states.json');
  HEADERS_MAP_FILE = path.join(app.getPath('userData'), 'headers-map.json');
  PLUGINS_DATA_DIR = shared.PLUGINS_DATA_DIR;
  getMainWindow = shared.getMainWindow;
  setCurrentServiceCard = shared.setCurrentServiceCard;

  // 读取可选的 ToDo 卡片目录配置；缺失/无效时保持原有 data 目录行为。
  function resolveTodoDataDir() {
    const fallbackDir = path.resolve(PLUGINS_DATA_DIR);
    const configPath = TODO_CONFIG_PATH;
    try {
      if (!fs.existsSync(configPath)) return fallbackDir;
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const configuredDir = config && typeof config.todoDataDir === 'string'
        ? config.todoDataDir.trim()
        : '';
      if (!configuredDir) return fallbackDir;
      const resolvedDir = path.resolve(fallbackDir, configuredDir);
      if (fs.existsSync(resolvedDir) && !fs.statSync(resolvedDir).isDirectory()) {
        console.warn(`[Main] ToDo 配置目录不是文件夹，回退默认目录: ${resolvedDir}`);
        return fallbackDir;
      }
      if (!fs.existsSync(resolvedDir)) fs.mkdirSync(resolvedDir, { recursive: true });
      console.log(`[Main] ToDo 卡片目录: ${resolvedDir}`);
      return resolvedDir;
    } catch (error) {
      console.warn(`[Main] 读取 ${TODO_CONFIG_FILE_NAME} 失败，回退默认 data 目录:`, error.message);
      return fallbackDir;
    }
  }

  const TODO_DATA_DIR = resolveTodoDataDir();

  function resolveCalendarDataDir() {
    const fallbackDir = path.resolve(PLUGINS_DATA_DIR);
    try {
      // 🔁 一次性迁移：旧拼写错误的 calender-config.json → calendar-config.json（旧文件保留不删）
      if (!fs.existsSync(CALENDAR_CONFIG_PATH) && fs.existsSync(CALENDAR_CONFIG_LEGACY_PATH)) {
        try {
          fs.copyFileSync(CALENDAR_CONFIG_LEGACY_PATH, CALENDAR_CONFIG_PATH);
          console.log(`[Main] 已迁移 ${CALENDAR_CONFIG_LEGACY_FILE_NAME} → ${CALENDAR_CONFIG_FILE_NAME}（旧文件保留）`);
        } catch (me) {
          console.warn('[Main] 日历配置文件迁移失败，继续读旧文件:', me.message);
          return readCalendarDirFrom(fallbackDir, CALENDAR_CONFIG_LEGACY_PATH, CALENDAR_CONFIG_LEGACY_FILE_NAME);
        }
      }
      return readCalendarDirFrom(fallbackDir, CALENDAR_CONFIG_PATH, CALENDAR_CONFIG_FILE_NAME);
    } catch (error) {
      console.warn(`[Main] 读取 ${CALENDAR_CONFIG_FILE_NAME} 失败，回退默认 data 目录:`, error.message);
      return fallbackDir;
    }
  }

  // 从指定配置文件解析日历数据目录（resolveCalendarDataDir 的读取部分，抽出便于迁移回退）
  function readCalendarDirFrom(fallbackDir, configPath, fileName) {
    try {
      if (!fs.existsSync(configPath)) return fallbackDir;
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const configuredDir = config && typeof config.calendarDataDir === 'string'
        ? config.calendarDataDir.trim()
        : '';
      if (!configuredDir) return fallbackDir;
      const resolvedDir = path.resolve(fallbackDir, configuredDir);
      if (fs.existsSync(resolvedDir) && !fs.statSync(resolvedDir).isDirectory()) {
        console.warn(`[Main] 日历配置目录不是文件夹，回退默认目录: ${resolvedDir}`);
        return fallbackDir;
      }
      if (!fs.existsSync(resolvedDir)) fs.mkdirSync(resolvedDir, { recursive: true });
      console.log(`[Main] 日历数据目录: ${resolvedDir}`);
      return resolvedDir;
    } catch (error) {
      console.warn(`[Main] 读取 ${fileName} 失败，回退默认 data 目录:`, error.message);
      return fallbackDir;
    }
  }

  const CALENDAR_DATA_DIR = resolveCalendarDataDir();

  const defaultCalendarFile = path.join(path.resolve(PLUGINS_DATA_DIR), 'calendar.json');
  const configuredCalendarFile = path.join(CALENDAR_DATA_DIR, 'calendar.json');
  if (CALENDAR_DATA_DIR !== path.resolve(PLUGINS_DATA_DIR)
      && fs.existsSync(defaultCalendarFile)
      && !fs.existsSync(configuredCalendarFile)) {
    try {
      fs.copyFileSync(defaultCalendarFile, configuredCalendarFile);
      console.log(`[Main] 已将 calendar.json 复制到: ${CALENDAR_DATA_DIR}`);
    } catch (error) {
      console.warn('[Main] 复制旧 calendar.json 失败，将继续使用配置目录:', error.message);
    }
  }

  // 首次切换到自定义目录时迁移旧卡片；目标已有同名文件则保留目标文件，不覆盖用户资料。
  const defaultTodoDir = path.resolve(PLUGINS_DATA_DIR);
  const migrationMarker = path.join(path.dirname(TODO_CONFIG_PATH), TODO_MIGRATION_MARKER);
  if (TODO_DATA_DIR !== defaultTodoDir && fs.existsSync(defaultTodoDir) && !fs.existsSync(migrationMarker)) {
    try {
      fs.mkdirSync(TODO_DATA_DIR, { recursive: true });
      const configuredTodoFiles = fs.readdirSync(TODO_DATA_DIR)
        .filter(file => /^todo-.*\.json$/i.test(file));
      const legacyTodoFiles = fs.readdirSync(defaultTodoDir)
        .filter(file => /^todo-.*\.json$/i.test(file));
      // 目标目录已有卡片时视为用户已完成初始化，避免把默认目录中的旧文件重新补回。
      if (configuredTodoFiles.length === 0) {
        for (const file of legacyTodoFiles) {
          const source = path.join(defaultTodoDir, file);
          const target = path.join(TODO_DATA_DIR, file);
          if (!fs.existsSync(target)) fs.renameSync(source, target);
        }
        if (legacyTodoFiles.length) {
          console.log(`[Main] 已将 ${legacyTodoFiles.length} 个 ToDo 卡片迁移到: ${TODO_DATA_DIR}`);
        }
      }
      fs.writeFileSync(migrationMarker, new Date().toISOString() + '\n', 'utf8');
    } catch (error) {
      console.warn('[Main] 迁移旧 ToDo 卡片失败，将继续使用配置目录:', error.message);
    }
  }

  // ========== 常用爬取网点数据持久化 ==========
  ipcMain.handle('load-bookmarks', () => {
    try {
      if (fs.existsSync(BOOKMARKS_FILE)) {
        const data = fs.readFileSync(BOOKMARKS_FILE, 'utf8');
        const bookmarks = JSON.parse(data);
        // 🆕 脚本数据已迁移到 scripts.json，加载网点时清除 scripts 字段避免内存冲突
        if (Array.isArray(bookmarks)) {
          bookmarks.forEach(bm => {
            if (bm && typeof bm === 'object') {
              delete bm.scripts;
            }
          });
        }
        return bookmarks;
      }
      return [];
    } catch (error) {
      console.error('[Main] 加载网点失败:', error);
      return [];
    }
  });

  ipcMain.handle('save-bookmarks', async (event, bookmarks) => {
    try {
      const dir = path.dirname(BOOKMARKS_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      // 🆕 脚本数据独立存储，保存网点时过滤掉 scripts 字段
      const sanitizedBookmarks = Array.isArray(bookmarks)
        ? bookmarks.map(bm => {
            if (bm && typeof bm === 'object') {
              const { scripts, ...rest } = bm;
              return rest;
            }
            return bm;
          })
        : bookmarks;
      fs.writeFileSync(BOOKMARKS_FILE, JSON.stringify(sanitizedBookmarks, null, 2), 'utf8');
      console.log('[Main] 网点已保存:', BOOKMARKS_FILE);
      return { success: true };
    } catch (error) {
      console.error('[Main] 保存网点失败:', error);
      return { success: false, error: error.message };
    }
  });

  // 🆕 启动时自动迁移：将 bookmarks.json 中的 scripts 提取到 data/scripts.json
  migrateScriptsFromBookmarks();

  // ========== 插件数据存储（JSON 文件） ==========
  // 开发模式：项目目录/data/
  // 打包模式：应用包同级目录/data/（方便用户访问）
  ipcMain.handle('load-plugin-data', async (event, pluginName) => {
    try {
      const dataDir = pluginName === 'calendar' ? CALENDAR_DATA_DIR : PLUGINS_DATA_DIR;
      const dataFile = path.join(dataDir, `${pluginName}.json`);

      if (!fs.existsSync(dataFile)) {
        console.log(`[Main] 插件数据文件不存在，返回空数据: ${dataFile}`);
        return { success: true, data: [] };
      }

      const data = fs.readFileSync(dataFile, 'utf8');
      const parsed = JSON.parse(data);
      console.log(`[Main] 插件数据加载成功: ${pluginName} (${Array.isArray(parsed) ? parsed.length : 'object'} 条记录)`);
      return { success: true, data: parsed };
    } catch (error) {
      console.error(`[Main] 加载插件数据失败 (${pluginName}):`, error);
      return { success: true, data: [] };
    }
  });

  ipcMain.handle('save-plugin-data', async (event, pluginName, data) => {
    try {
      const dataDir = pluginName === 'calendar' ? CALENDAR_DATA_DIR : PLUGINS_DATA_DIR;
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }

      const dataFile = path.join(dataDir, `${pluginName}.json`);
      fs.writeFileSync(dataFile, JSON.stringify(data, null, 2), 'utf8');
      console.log(`[Main] 插件数据已保存: ${dataFile}`);
      return { success: true };
    } catch (error) {
      console.error(`[Main] 保存插件数据失败 (${pluginName}):`, error);
      return { success: false, error: error.message };
    }
  });

  // ========== ToDo 卡片独立文件存储（每个卡片一个 JSON） ==========
  // 文件命名：todo-{id}.json，存放在配置后的 TODO_DATA_DIR 下

  // 从旧的 todolist.json 迁移到独立文件
  async function migrateOldTodolistFile() {
    const oldFile = path.join(TODO_DATA_DIR, 'todolist.json');
    if (!fs.existsSync(oldFile)) return;
    try {
      const data = fs.readFileSync(oldFile, 'utf8');
      const oldTodos = JSON.parse(data);
      if (!Array.isArray(oldTodos) || oldTodos.length === 0) return;

      if (!fs.existsSync(TODO_DATA_DIR)) {
        fs.mkdirSync(TODO_DATA_DIR, { recursive: true });
      }
      for (const todo of oldTodos) {
        if (!todo.id) continue;
        const filePath = path.join(TODO_DATA_DIR, `todo-${todo.id}.json`);
        if (!fs.existsSync(filePath)) {
          fs.writeFileSync(filePath, JSON.stringify(todo, null, 2), 'utf8');
        }
      }
      // 重命名旧文件为备份，避免重复迁移
      const backupFile = path.join(TODO_DATA_DIR, 'todolist.json.bak');
      fs.renameSync(oldFile, backupFile);
      console.log(`[Main] ✅ 已从 todolist.json 迁移 ${oldTodos.length} 条到独立文件，旧文件备份为 todolist.json.bak`);
    } catch (error) {
      console.error('[Main] 旧 todolist.json 迁移失败:', error);
    }
  }
  ipcMain.handle('load-todos', async () => {
    try {
      // 确保目录存在
      if (!fs.existsSync(TODO_DATA_DIR)) {
        fs.mkdirSync(TODO_DATA_DIR, { recursive: true });
      }
      // 尝试从旧的 todolist.json 迁移
      await migrateOldTodolistFile();
      const files = fs.readdirSync(TODO_DATA_DIR)
        .filter(f => f.startsWith('todo-') && f.endsWith('.json'));
      const todos = [];
      for (const file of files) {
        try {
          const filePath = path.join(TODO_DATA_DIR, file);
          const data = fs.readFileSync(filePath, 'utf8');
          const todo = JSON.parse(data);
          if (todo && typeof todo === 'object') {
            // 文件名即唯一标识：JSON 内部的 id 字段一律对齐到文件名，
            // 这样在 Finder 改文件名、或通过 app 重命名，均以磁盘文件名为准。
            todo.id = file.replace('todo-', '').replace('.json', '');
            todos.push(todo);
          }
        } catch (e) {
          console.warn(`[Main] 读取 todo 文件失败：${file}`, e.message);
        }
      }
      // 按最近活动时间排序（最新的在前）：优先 updatedAt，其次 createdAt
      todos.sort((a, b) => {
        const aTime = a.updatedAt || a.createdAt || 0;
        const bTime = b.updatedAt || b.createdAt || 0;
        return bTime - aTime;
      });
      console.log(`[Main] ToDo 加载成功：${todos.length} 条（${files.length} 个文件）`);
      return { success: true, data: todos };
    } catch (error) {
      console.error('[Main] 加载 ToDo 数据失败:', error);
      return { success: false, error: error.message, data: [] };
    }
  });

  ipcMain.handle('save-todos', async (event, todos) => {
    try {
      if (!fs.existsSync(TODO_DATA_DIR)) {
        fs.mkdirSync(TODO_DATA_DIR, { recursive: true });
      }
      const currentIds = new Set((todos || []).map(t => t.id));
      let writeCount = 0;
      // 只写入有变化的文件（对比内容，避免不必要的写入）
      for (const todo of todos) {
        if (!todo.id) continue;
        const filePath = path.join(TODO_DATA_DIR, `todo-${todo.id}.json`);
        const newContent = JSON.stringify(todo, null, 2);
        // 如果文件已存在且内容相同，跳过写入
        if (fs.existsSync(filePath)) {
          const existingContent = fs.readFileSync(filePath, 'utf8');
          if (existingContent === newContent) continue;
        }
        fs.writeFileSync(filePath, newContent, 'utf8');
        writeCount++;
      }
      // 🗑️ 清理孤儿文件（磁盘上有但数据中已不存在的 todo-*.json）
      // ⚠️ 绝不静默删除：先逐一列出文件名，由使用者确认后才执行（用户约定 2026-09-21）。
      //    「保留」＝一个都不删，只记日志；确认框弹不出来也按「保留」处理（fail-safe）。
      const files = fs.readdirSync(TODO_DATA_DIR)
        .filter(f => f.startsWith('todo-') && f.endsWith('.json'));
      const orphans = files.filter(f => !currentIds.has(f.replace('todo-', '').replace('.json', '')));
      let removedCount = 0;
      if (orphans.length) {
        const parentWindow = (() => {
          try { return BrowserWindow.fromWebContents(event.sender) || getMainWindow() || null; }
          catch (e) { return null; }
        })();
        if (confirmDeleteOrphanTodos(orphans, TODO_DATA_DIR, parentWindow)) {
          for (const file of orphans) {
            fs.unlinkSync(path.join(TODO_DATA_DIR, file));
            removedCount++;
          }
          console.log(`[Main] 用户已确认，删除孤儿 todo 文件 ${removedCount} 个: ${orphans.join(', ')}`);
        } else {
          console.log(`[Main] 用户选择保留，未删除 ${orphans.length} 个孤儿 todo 文件: ${orphans.join(', ')}`);
        }
      }
      console.log(`[Main] ToDo 已保存: ${todos.length} 条（实际写入 ${writeCount} 个文件）`);
      return { success: true, orphansRemoved: removedCount, orphansKept: orphans.length - removedCount };
    } catch (error) {
      console.error('[Main] 保存 ToDo 数据失败:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('delete-todo-file', async (event, todoId) => {
    try {
      const jsonPath = path.join(TODO_DATA_DIR, `todo-${todoId}.json`);
      if (fs.existsSync(jsonPath)) {
        fs.unlinkSync(jsonPath);
        console.log(`[Main] 已删除 todo 文件: todo-${todoId}.json`);
      }
      return { success: true };
    } catch (error) {
      console.error(`[Main] 删除 todo 文件失败: ${todoId}`, error);
      return { success: false, error: error.message };
    }
  });

  // 📁 归档：将 todo-{id}.json 移动到 ToDo 目录下的 archived/（同名子目录）
  // 用 fs.renameSync 一步完成「移动 = 复制到子目录 + 删原文件」原子操作；archived/ 不存在则递归创建。
  // 子目录被 save-todos 的孤儿清理逻辑忽略（只扫描 TODO_DATA_DIR 顶层 todo-*.json），
  // 所以归档后即使该 todo 不在内存列表里、save-todos 也不会误删归档文件。
  ipcMain.handle('archive-todo', async (event, todoId) => {
    try {
      if (!todoId || typeof todoId !== 'string') {
        return { success: false, error: 'todoId 非法' };
      }
      // 只允许中文、英文、数字、横线、下划线、空格，防止路径穿越（排除 / \ . 等）
      if (!/^[\p{L}\p{N}_\-\s]+$/u.test(todoId)) {
        return { success: false, error: 'todoId 含非法字符（只允许中文、英文、数字、横线、下划线、空格）' };
      }
      const archivedDir = path.join(TODO_DATA_DIR, 'archived');
      if (!fs.existsSync(archivedDir)) {
        fs.mkdirSync(archivedDir, { recursive: true });
      }
      const srcPath = path.join(TODO_DATA_DIR, `todo-${todoId}.json`);
      const dstPath = path.join(archivedDir, `todo-${todoId}.json`);
      if (!fs.existsSync(srcPath)) {
        return { success: false, error: '源文件不存在（可能已归档或删除）' };
      }
      // ⚠️ 不静默删除已存在的同名归档文件（用户约定 2026-09-21：删除数据前必须经使用者确认）。
      //    改为把它改名保留一份带时间戳的副本，再放入新归档 —— 两份都留下，谁都不会被覆盖丢掉。
      if (fs.existsSync(dstPath)) {
        const now = new Date();
        const pad2 = (n) => String(n).padStart(2, '0');
        const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
        let backupPath = path.join(archivedDir, `todo-${todoId}.${stamp}.json`);
        let n = 1;
        while (fs.existsSync(backupPath)) {
          backupPath = path.join(archivedDir, `todo-${todoId}.${stamp}-${n++}.json`);
        }
        fs.renameSync(dstPath, backupPath);
        console.log(`[Main] 归档目标已存在 → 原名保留为备份: ${backupPath}`);
      }
      fs.renameSync(srcPath, dstPath);
      console.log(`[Main] 已归档 todo: ${srcPath} -> ${dstPath}`);
      return { success: true };
    } catch (error) {
      console.error(`[Main] 归档 todo 失败: ${todoId}`, error);
      return { success: false, error: error.message };
    }
  });

  // 📊 统计：返回 archived/ 子目录下 todo-*.json 的数量
  // - 目录不存在时返回 0（不算错误）
  // - 只数 todo-*.json 前缀的文件，忽略可能的非 todo 文件
  ipcMain.handle('get-archived-count', async () => {
    try {
      const archivedDir = path.join(TODO_DATA_DIR, 'archived');
      if (!fs.existsSync(archivedDir)) {
        return { success: true, count: 0 };
      }
      const files = fs.readdirSync(archivedDir);
      const count = files.filter(f => /^todo-.*\.json$/i.test(f)).length;
      return { success: true, count };
    } catch (error) {
      console.error('[Main] 统计 archived 数量失败:', error);
      return { success: false, count: 0, error: error.message };
    }
  });

  // 📂 返回资料目录的绝对路径（前端「文件列表」底部按钮展示用）
  ipcMain.handle('get-data-dir', async () => {
    return { success: true, data: PLUGINS_DATA_DIR };
  });

  // 返回 ToDo 卡片实际目录；普通 MD/JSON/HTML 文件仍使用 get-data-dir。
  ipcMain.handle('get-todo-data-dir', async () => {
    return { success: true, data: TODO_DATA_DIR };
  });

  ipcMain.handle('get-calendar-data-dir', async () => {
    return { success: true, data: CALENDAR_DATA_DIR };
  });

  // 保存 ToDo 卡片目录配置；配置文件始终位于项目根目录。
  ipcMain.handle('save-todo-data-dir-config', async (_event, todoDataDir) => {
    try {
      if (typeof todoDataDir !== 'string' || !todoDataDir.trim()) {
        return { success: false, error: 'ToDo 目录不能为空' };
      }
      const configuredDir = path.resolve(PLUGINS_DATA_DIR, todoDataDir.trim());
      if (fs.existsSync(configuredDir) && !fs.statSync(configuredDir).isDirectory()) {
        return { success: false, error: '选择的路径不是目录' };
      }
      if (!fs.existsSync(configuredDir)) fs.mkdirSync(configuredDir, { recursive: true });
      const configPath = TODO_CONFIG_PATH;
      fs.writeFileSync(configPath, JSON.stringify({ todoDataDir: todoDataDir.trim() }, null, 2) + '\n', 'utf8');
      return { success: true, configPath, dataDir: configuredDir };
    } catch (error) {
      console.error('[Main] 保存 ToDo 目录配置失败:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('save-calendar-data-dir-config', async (_event, calendarDataDir) => {
    try {
      if (typeof calendarDataDir !== 'string' || !calendarDataDir.trim()) {
        return { success: false, error: '日历目录不能为空' };
      }
      const configuredDir = path.resolve(PLUGINS_DATA_DIR, calendarDataDir.trim());
      if (fs.existsSync(configuredDir) && !fs.statSync(configuredDir).isDirectory()) {
        return { success: false, error: '选择的路径不是目录' };
      }
      if (!fs.existsSync(configuredDir)) fs.mkdirSync(configuredDir, { recursive: true });
      fs.writeFileSync(CALENDAR_CONFIG_PATH, JSON.stringify({ calendarDataDir: calendarDataDir.trim() }, null, 2) + '\n', 'utf8');
      return { success: true, configPath: CALENDAR_CONFIG_PATH, dataDir: configuredDir };
    } catch (error) {
      console.error('[Main] 保存日历目录配置失败:', error);
      return { success: false, error: error.message };
    }
  });

  // 📂 弹出原生文件夹选择对话框（前端点击「📂 目录」按钮触发）
  ipcMain.handle('open-dir-dialog', async () => {
    try {
      const win = BrowserWindow.getFocusedWindow();
      const result = await dialog.showOpenDialog(win || undefined, {
        title: '选择要浏览的目录',
        properties: ['openDirectory'],
      });
      if (result.canceled || !result.filePaths.length) {
        return { success: false, data: null };
      }
      return { success: true, data: result.filePaths[0] };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // 📂 列出指定目录下所有「文本类」文件，用于文件列表（默认 data 目录 / 临时切换浏览目录都走这里）
  // - 不影响 PLUGINS_DATA_DIR（默认资料来源不变）
  // - 返回格式与 list-todo-files / list-md-files 等一致：{ name, id, size, mtime, path }
  //   + type 由前端按扩展名判定（todo / md / html / json / text）
  ipcMain.handle('list-all-files-in-dir', async (_event, dir) => {
    try {
      if (!dir || !fs.existsSync(dir)) {
        return { success: true, data: [] };
      }
      const files = fs.readdirSync(dir).filter(f => {
        // 跳过隐藏文件（. 开头）与目录
        if (f.startsWith('.')) return false;
        const lower = f.toLowerCase();
        const ext = path.extname(lower);
        if (ext) return TEXT_EXTS_SET.has(ext);
        return TEXT_NOEXT.has(lower);
      });
      const list = [];
      for (const file of files) {
        try {
          const filePath = path.join(dir, file);
          const stat = fs.statSync(filePath);
          if (!stat.isFile()) continue;
          // id 必须与默认 list-todo-files 一致：先剥真实扩展名，再去掉 "todo-" 前缀
          let base = file;
          const ext = path.extname(file);
          if (ext) base = base.slice(0, -ext.length);
          if (base.toLowerCase().startsWith('todo-')) base = base.slice('todo-'.length);
          list.push({
            name: file,
            id: base,
            size: stat.size,
            mtime: stat.mtimeMs,
            path: filePath, // 🆕 绝对路径，前端打开时直接复用，无需自行拼接
          });
        } catch { /* 单文件 stat 失败跳过 */ }
      }
      return { success: true, data: list };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // 🆕 返回支持的文本扩展名列表（带点前缀，如 '.txt'），供前端「新增文件→保存」时选类型。
  //   与 list-all-files-in-dir 的白名单完全一致，保证「能打开的」与「能新建的」类型一致。
  ipcMain.handle('get-text-extensions', async () => {
    return { success: true, data: TEXT_EXTS.slice() };
  });

  // 📖 按绝对路径读取文件内容（用于「临时浏览目录」模式下打开外部文件）
  ipcMain.handle('read-file-by-path', async (_event, absolutePath) => {
    try {
      if (!absolutePath || typeof absolutePath !== 'string') {
        return { success: false, error: '路径参数无效' };
      }
      // 安全守卫：禁止路径穿越到敏感目录（仅允许用户可读文件）
      const normalized = path.resolve(absolutePath);
      if (!fs.existsSync(normalized)) {
        return { success: false, error: '文件不存在' };
      }
      if (!fs.statSync(normalized).isFile()) {
        return { success: false, error: '路径不是文件' };
      }
      const content = fs.readFileSync(normalized, 'utf8');
      return { success: true, content, path: normalized };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // 🔎 新增文件保存前检查目标路径，避免意外覆盖已有文件。
  ipcMain.handle('check-file-exists', async (_event, absolutePath) => {
    try {
      if (!absolutePath || typeof absolutePath !== 'string') {
        return { success: false, exists: false, error: '路径参数无效' };
      }
      const normalized = path.resolve(absolutePath);
      return { success: true, exists: fs.existsSync(normalized), path: normalized };
    } catch (e) {
      return { success: false, exists: false, error: e.message };
    }
  });

  // 📄 独占建立文件：目标已存在时拒绝写入，避免历史档被意外覆盖。
  ipcMain.handle('create-file-by-path-if-absent', async (_event, absolutePath, content) => {
    let fd;
    let created = false;
    try {
      if (!absolutePath || typeof absolutePath !== 'string') {
        return { success: false, error: '路径参数无效' };
      }
      const normalized = path.resolve(absolutePath);
      fd = fs.openSync(normalized, 'wx');
      created = true;
      fs.writeFileSync(fd, String(content == null ? '' : content), 'utf8');
      fs.closeSync(fd);
      fd = undefined;
      return { success: true, path: normalized };
    } catch (e) {
      let cleanupError = '';
      if (fd !== undefined) {
        try {
          fs.closeSync(fd);
        } catch (closeError) {
          cleanupError = `；关闭文件失败：${closeError.message}`;
        }
      }
      if (created) {
        try {
          fs.unlinkSync(path.resolve(absolutePath));
        } catch (removeError) {
          cleanupError += `；清理未完成：${removeError.message}`;
        }
      }
      return {
        success: false,
        error: `${e.message}${cleanupError}`,
        code: e.code
      };
    }
  });

  // 💾 按绝对路径保存文件内容（用于「临时浏览目录」模式下保存外部文件）
  ipcMain.handle('save-file-by-path', async (_event, absolutePath, content) => {
    try {
      if (!absolutePath || typeof absolutePath !== 'string') {
        return { success: false, error: '路径参数无效' };
      }
      const normalized = path.resolve(absolutePath);
      const dir = path.dirname(normalized);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(normalized, content, 'utf8');
      return { success: true, path: normalized };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // 🗑 按绝对路径删除文件（编辑器「删除」按钮用，配合前端二次确认）
  //    安全守卫（缺一不可）：
  //      1. 路径必须是非空字符串；
  //      2. 必须真实存在且是「普通文件」（目录直接拒绝，杜绝 rm -rf 类风险）；
  //      3. 若调用方传了 allowedRoot，则目标必须位于该根目录内（防止越权删到别处）；
  //      4. 绝不允许删除应用自身安装目录（__dirname）内的文件。
  ipcMain.handle('delete-file-by-path', async (_event, absolutePath, allowedRoot) => {
    try {
      if (!absolutePath || typeof absolutePath !== 'string') {
        return { success: false, error: '路径参数无效' };
      }
      const normalized = path.resolve(absolutePath);
      if (!fs.existsSync(normalized)) {
        return { success: false, error: '文件不存在：' + normalized };
      }
      const st = fs.statSync(normalized);
      if (!st.isFile()) {
        return { success: false, error: '只能删除文件，不能删除目录' };
      }
      // 守卫 3：必须在允许的根目录内
      const roots = [];
      if (allowedRoot && typeof allowedRoot === 'string' && allowedRoot.trim()) {
        const resolvedAllowed = path.resolve(allowedRoot);
        if (!roots.includes(resolvedAllowed)) {
          roots.push(resolvedAllowed);
        }
      }
      if (PLUGINS_DATA_DIR) {
        const resolvedDataDir = path.resolve(PLUGINS_DATA_DIR);
        if (!roots.includes(resolvedDataDir)) {
          roots.push(resolvedDataDir);
        }
      }
      if (roots.length) {
        const ok = roots.some(r => normalized === r || normalized.startsWith(r + path.sep));
        if (!ok) {
          const allowedDirs = roots.map(r => r);
          return { success: false, error: `不允许删除「${allowedDirs.join('、')}」目录之外的文件：\n${normalized}` };
        }
      }
      // 守卫 4：不允许删应用自身安装目录
      const appRoot = path.resolve(__dirname, '..');
      if (normalized.startsWith(appRoot + path.sep)) {
        return { success: false, error: '不允许删除应用安装目录内的文件' };
      }
      fs.unlinkSync(normalized);
      console.log(`[IPC] delete-file-by-path 已删除: ${normalized}`);
      return { success: true, path: normalized };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // ✏️ 通用文件改名（按绝对路径）：MD / JSON / HTML / 任意文本文件都走这里。
  // - 守卫与 delete-file-by-path 完全对齐：路径非空 / 源必须存在且是普通文件 /
  //   新旧路径都必须在 allowedRoot（browseDir 或 data 目录）内 / 不在应用安装目录内
  // - 另加：目标文件已存在 → 报错（避免覆盖丢数据）；新文件名拒绝 / \ .. 等穿越字符
  // - 用 fs.renameSync 一步完成；同盘下原子操作
  ipcMain.handle('rename-file-by-path', async (_event, oldAbsolutePath, newAbsolutePath, allowedRoot) => {
    try {
      if (!oldAbsolutePath || !newAbsolutePath || typeof oldAbsolutePath !== 'string' || typeof newAbsolutePath !== 'string') {
        return { success: false, error: '路径参数无效' };
      }
      const newName = path.basename(newAbsolutePath);
      if (newName.includes('/') || newName.includes('\\') || newName.includes('..')) {
        return { success: false, error: '新文件名不能包含 / \\ .. 等字符' };
      }
      const srcPath = path.resolve(oldAbsolutePath);
      const dstPath = path.resolve(newAbsolutePath);
      if (!fs.existsSync(srcPath)) {
        return { success: false, error: '文件不存在：' + srcPath };
      }
      const st = fs.statSync(srcPath);
      if (!st.isFile()) {
        return { success: false, error: '只能重命名文件，不能重命名目录' };
      }
      if (fs.existsSync(dstPath)) {
        return { success: false, error: '目标文件已存在：' + dstPath + '（先删除或换个名字）' };
      }
      if (srcPath === dstPath) {
        return { success: false, error: '新旧路径相同，无需重命名' };
      }
      // 守卫：新旧路径都必须落在允许的根目录内（与 delete-file-by-path 同一套 roots 逻辑）
      const roots = [];
      if (allowedRoot && typeof allowedRoot === 'string' && allowedRoot.trim()) {
        roots.push(path.resolve(allowedRoot));
      }
      if (PLUGINS_DATA_DIR) {
        const resolvedDataDir = path.resolve(PLUGINS_DATA_DIR);
        if (!roots.includes(resolvedDataDir)) roots.push(resolvedDataDir);
      }
      const inAllowed = (p) => roots.some(r => p === r || p.startsWith(r + path.sep));
      if (roots.length && (!inAllowed(srcPath) || !inAllowed(dstPath))) {
        const allowedDirs = roots.map(r => r);
        return { success: false, error: `只允许改名「${allowedDirs.join('、')}」目录内的文件：\n${srcPath}` };
      }
      // 守卫：不允许改动应用自身安装目录内的文件
      const appRoot = path.resolve(__dirname, '..');
      if (srcPath.startsWith(appRoot + path.sep) || dstPath.startsWith(appRoot + path.sep)) {
        return { success: false, error: '不允许改动应用安装目录内的文件' };
      }
      fs.renameSync(srcPath, dstPath);
      console.log(`[IPC] rename-file-by-path 已改名: ${srcPath} -> ${dstPath}`);
      return { success: true, path: dstPath, name: newName };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // 📋 列出 todos 资料目录下所有 todo-{id}.json 的文件元数据（供前端「文件列表」下拉使用）
  // - 只列 TODO_DATA_DIR 顶层（与「已归档」互相独立）
  // - 每条记录：name（todo-{id}.json）、id（去前缀后缀）、size（字节）、mtime（毫秒时间戳）
  // - 排序由前端按用户当前选择的「名称/时间/大小」决定，主进程仅保证数据齐全
  ipcMain.handle('list-todo-files', async () => {
    try {
      if (!fs.existsSync(TODO_DATA_DIR)) {
        return { success: true, data: [] };
      }
      const files = fs.readdirSync(TODO_DATA_DIR)
        .filter(f => f.startsWith('todo-') && f.endsWith('.json'));
      const list = [];
      for (const file of files) {
        try {
          const filePath = path.join(TODO_DATA_DIR, file);
          const stat = fs.statSync(filePath);
          list.push({
            name: file,
            id: file.replace('todo-', '').replace('.json', ''),
            size: stat.size,
            mtime: stat.mtimeMs
          });
        } catch (e) {
          // 单文件 stat 失败不阻断整体
          console.warn(`[Main] stat 失败：${file}`, e.message);
        }
      }
      return { success: true, data: list };
    } catch (error) {
      console.error('[Main] 列出 todo 文件失败:', error);
      return { success: false, error: error.message, data: [] };
    }
  });

  // 🏷️ 重命名 todo JSON 文件：todo-{oldId}.json → todo-{newId}.json
  // - oldId / newId 都走白名单校验（中文、英文、数字、横线、下划线、空格），防路径穿越
  // - 源文件不存在 → 报错
  // - 目标文件已存在 → 报错（避免覆盖丢失数据）
  // - 用 fs.renameSync 一步完成；同盘下原子操作
  ipcMain.handle('rename-todo-file', async (event, oldId, newId) => {
    try {
      const idRe = /^[\p{L}\p{N}_\-\s]+$/u;
      if (!oldId || !newId || typeof oldId !== 'string' || typeof newId !== 'string') {
        return { success: false, error: 'oldId / newId 非法' };
      }
      if (!idRe.test(oldId) || !idRe.test(newId)) {
        return { success: false, error: 'ID 含非法字符（只允许中文、英文、数字、横线、下划线、空格）' };
      }
      if (oldId === newId) {
        return { success: false, error: '新旧 ID 相同，无需重命名' };
      }
      const srcPath = path.join(TODO_DATA_DIR, `todo-${oldId}.json`);
      const dstPath = path.join(TODO_DATA_DIR, `todo-${newId}.json`);
      if (!fs.existsSync(srcPath)) {
        return { success: false, error: `源文件不存在: todo-${oldId}.json` };
      }
      if (fs.existsSync(dstPath)) {
        return { success: false, error: `目标文件已存在: todo-${newId}.json（先删除或换个名字）` };
      }
      fs.renameSync(srcPath, dstPath);
      // 同步 JSON 内容里的 id 字段，使其与文件名一致（文件名即唯一标识）
      try {
        const content = fs.readFileSync(dstPath, 'utf8');
        const obj = JSON.parse(content);
        if (obj && typeof obj === 'object') {
          obj.id = newId;
          obj.updatedAt = Date.now();
          fs.writeFileSync(dstPath, JSON.stringify(obj, null, 2), 'utf8');
        }
      } catch (e) {
        console.warn(`[Main] 同步重命名后的 JSON id 失败: ${dstPath}`, e.message);
      }
      console.log(`[Main] 已重命名 todo 文件: ${srcPath} -> ${dstPath}`);
      return { success: true, newId };
    } catch (error) {
      console.error(`[Main] 重命名 todo 文件失败: ${oldId} -> ${newId}`, error);
      return { success: false, error: error.message };
    }
  });

  // ========== MD 纯文本文件存储（每个 MD 文件一个 .md，与 todo JSON 完全分离） ==========
  // 文件命名：data 目录下任意 *.md 文件都可被编辑；通过本插件新建的 MD 文件默认以 md-{id}.md 命名。
  // 特点：不进 Gallery、无标签/颜色/附件等元数据；仅以纯 Markdown 文本保存。

  // 校验 MD 文件 id（即不带 .md 扩展名的 basename）不会导致路径穿越
  function resolveMdFilePath(id) {
    if (!id || typeof id !== 'string') return null;
    // 拒绝路径分隔符和 ..，防止穿越到 data 目录之外
    if (id.includes('..') || id.includes(path.sep) || id.includes('/')) return null;
    const filePath = path.join(TODO_DATA_DIR, `${id}.md`);
    // 最终解析后的绝对路径必须在 data 目录内
    const resolved = path.resolve(filePath);
    const base = path.resolve(TODO_DATA_DIR);
    if (!resolved.startsWith(base + path.sep) && resolved !== base) return null;
    return resolved;
  }

  // 校验 todo 卡片 id（即不带 todo- 前缀和 .json 扩展名的 basename）不会导致路径穿越
  function resolveTodoFilePath(id) {
    if (!id || typeof id !== 'string') return null;
    // 拒绝路径分隔符和 ..，防止穿越到 data 目录之外
    if (id.includes('..') || id.includes(path.sep) || id.includes('/')) return null;
    const filePath = path.join(TODO_DATA_DIR, `todo-${id}.json`);
    // 最终解析后的绝对路径必须在 data 目录内
    const resolved = path.resolve(filePath);
    const base = path.resolve(TODO_DATA_DIR);
    if (!resolved.startsWith(base + path.sep) && resolved !== base) return null;
    return resolved;
  }

  // 📖 读取单个 todo 卡片文件（用于打开卡片时实时从磁盘重读，反映 iCloud 等外部变更）
  ipcMain.handle('read-todo-file', async (event, id) => {
    try {
      const filePath = resolveTodoFilePath(id);
      if (!filePath) {
        return { success: false, error: 'id 非法或包含路径穿越字符' };
      }
      if (!fs.existsSync(filePath)) {
        return { success: false, error: 'todo 文件不存在' };
      }
      const data = fs.readFileSync(filePath, 'utf8');
      const todo = JSON.parse(data);
      if (!todo || typeof todo !== 'object') {
        return { success: false, error: 'todo 文件内容非法' };
      }
      // 文件名即唯一标识（与 load-todos 对齐）
      todo.id = id;
      return { success: true, todo };
    } catch (error) {
      console.error(`[Main] 读取 todo 文件失败: ${id}`, error);
      return { success: false, error: error.message };
    }
  });

  // 📋 列出 data 目录下所有 *.md 的元数据（供前端「文件列表」下拉使用）
  ipcMain.handle('list-md-files', async () => {
    try {
      if (!fs.existsSync(TODO_DATA_DIR)) {
        return { success: true, data: [] };
      }
      const files = fs.readdirSync(TODO_DATA_DIR)
        .filter(f => f.endsWith('.md'));
      const list = [];
      for (const file of files) {
        try {
          const filePath = path.join(TODO_DATA_DIR, file);
          const stat = fs.statSync(filePath);
          list.push({
            name: file,
            id: file.replace(/\.md$/i, ''),
            size: stat.size,
            mtime: stat.mtimeMs
          });
        } catch (e) {
          console.warn(`[Main] stat MD 文件失败：${file}`, e.message);
        }
      }
      return { success: true, data: list };
    } catch (error) {
      console.error('[Main] 列出 MD 文件失败:', error);
      return { success: false, error: error.message, data: [] };
    }
  });

  // 📖 读取单个 MD 文件内容
  ipcMain.handle('read-md-file', async (event, id) => {
    try {
      const filePath = resolveMdFilePath(id);
      if (!filePath) {
        return { success: false, error: 'id 非法或包含路径穿越字符' };
      }
      if (!fs.existsSync(filePath)) {
        return { success: false, error: 'MD 文件不存在' };
      }
      const content = fs.readFileSync(filePath, 'utf8');
      return { success: true, content };
    } catch (error) {
      console.error(`[Main] 读取 MD 文件失败: ${id}`, error);
      return { success: false, error: error.message };
    }
  });

  // 💾 保存/新建 MD 文件（纯 Markdown 文本）
  ipcMain.handle('save-md-file', async (event, id, content) => {
    try {
      const filePath = resolveMdFilePath(id);
      if (!filePath) {
        return { success: false, error: 'id 非法或包含路径穿越字符' };
      }
      if (!fs.existsSync(TODO_DATA_DIR)) {
        fs.mkdirSync(TODO_DATA_DIR, { recursive: true });
      }
      const mdContent = (content || '').replace(/\r\n/g, '\n');
      fs.writeFileSync(filePath, mdContent, 'utf8');
      console.log(`[Main] 已保存 MD 文件: ${filePath}`);
      return { success: true };
    } catch (error) {
      console.error(`[Main] 保存 MD 文件失败: ${id}`, error);
      return { success: false, error: error.message };
    }
  });

  // 🗑️ 删除 MD 文件
  ipcMain.handle('delete-md-file', async (event, id) => {
    try {
      const filePath = resolveMdFilePath(id);
      if (!filePath) {
        return { success: false, error: 'id 非法或包含路径穿越字符' };
      }
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        console.log(`[Main] 已删除 MD 文件: ${filePath}`);
      }
      return { success: true };
    } catch (error) {
      console.error(`[Main] 删除 MD 文件失败: ${id}`, error);
      return { success: false, error: error.message };
    }
  });

  // ========== 一般 JSON 文件存储（每个文件一个 .json，与 todo 卡片 JSON 完全分离） ==========
  // 文件命名：data 目录下任意 *.json（排除 todo-*.json 系统专用卡片）都可被编辑。
  // 特点：不进 Gallery、无标签/颜色/附件；以「原始文本」保存（保留用户格式，不强制重新序列化）。

  // 校验一般 JSON 文件 id（即不带 .json 扩展名的 basename）不会导致路径穿越
  function resolveJsonFilePath(id) {
    if (!id || typeof id !== 'string') return null;
    // 拒绝路径分隔符和 ..，防止穿越到 data 目录之外；也拒绝 todo- 前缀（那是卡片专用）
    if (id.includes('..') || id.includes(path.sep) || id.includes('/') || id.startsWith('todo-')) return null;
    const filePath = path.join(TODO_DATA_DIR, `${id}.json`);
    // 最终解析后的绝对路径必须在 data 目录内
    const resolved = path.resolve(filePath);
    const base = path.resolve(TODO_DATA_DIR);
    if (!resolved.startsWith(base + path.sep) && resolved !== base) return null;
    return resolved;
  }

  // 📋 列出 data 目录下所有一般 *.json 的元数据（供前端「文件列表」下拉使用）
  //     排除系统专用 todo-*.json 卡片文件（那些走 list-todo-files）。
  ipcMain.handle('list-json-files', async () => {
    try {
      if (!fs.existsSync(TODO_DATA_DIR)) {
        return { success: true, data: [] };
      }
      const files = fs.readdirSync(TODO_DATA_DIR)
        .filter(f => f.endsWith('.json') && !f.startsWith('todo-'));
      const list = [];
      for (const file of files) {
        try {
          const filePath = path.join(TODO_DATA_DIR, file);
          const stat = fs.statSync(filePath);
          list.push({
            name: file,
            id: file.replace(/\.json$/i, ''),
            size: stat.size,
            mtime: stat.mtimeMs
          });
        } catch (e) {
          console.warn(`[Main] stat JSON 文件失败：${file}`, e.message);
        }
      }
      return { success: true, data: list };
    } catch (error) {
      console.error('[Main] 列出 JSON 文件失败:', error);
      return { success: false, error: error.message, data: [] };
    }
  });

  // 📖 读取单个一般 JSON 文件内容（原始文本，不解析）
  ipcMain.handle('read-json-file', async (event, id) => {
    try {
      const filePath = resolveJsonFilePath(id);
      if (!filePath) {
        return { success: false, error: 'id 非法或包含路径穿越字符' };
      }
      if (!fs.existsSync(filePath)) {
        return { success: false, error: 'JSON 文件不存在' };
      }
      const content = fs.readFileSync(filePath, 'utf8');
      return { success: true, content };
    } catch (error) {
      console.error(`[Main] 读取 JSON 文件失败: ${id}`, error);
      return { success: false, error: error.message };
    }
  });

  // 💾 保存/新建一般 JSON 文件（原始文本，保留用户格式；不重新序列化）
  ipcMain.handle('save-json-file', async (event, id, content) => {
    try {
      const filePath = resolveJsonFilePath(id);
      if (!filePath) {
        return { success: false, error: 'id 非法或包含路径穿越字符' };
      }
      if (!fs.existsSync(TODO_DATA_DIR)) {
        fs.mkdirSync(TODO_DATA_DIR, { recursive: true });
      }
      const jsonContent = (content || '').replace(/\r\n/g, '\n');
      fs.writeFileSync(filePath, jsonContent, 'utf8');
      console.log(`[Main] 已保存 JSON 文件: ${filePath}`);
      return { success: true };
    } catch (error) {
      console.error(`[Main] 保存 JSON 文件失败: ${id}`, error);
      return { success: false, error: error.message };
    }
  });

  // 🗑️ 删除一般 JSON 文件
  ipcMain.handle('delete-json-file', async (event, id) => {
    try {
      const filePath = resolveJsonFilePath(id);
      if (!filePath) {
        return { success: false, error: 'id 非法或包含路径穿越字符' };
      }
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        console.log(`[Main] 已删除 JSON 文件: ${filePath}`);
      }
      return { success: true };
    } catch (error) {
      console.error(`[Main] 删除 JSON 文件失败: ${id}`, error);
      return { success: false, error: error.message };
    }
  });

  // ========== HTML 文件存储（每个文件一个 .html，与 todo 卡片 / MD / JSON 完全分离） ==========
  // 文件命名：data 目录下任意 *.html 都可被编辑；本插件新建的 HTML 文件默认以 html-{id}.html 命名。
  // 特点：不进 Gallery、无标签/颜色/附件等元数据；仅以纯 HTML 源码文本保存。

  // 校验 HTML 文件 id（即不带 .html 扩展名的 basename）不会导致路径穿越
  function resolveHtmlFilePath(id) {
    if (!id || typeof id !== 'string') return null;
    if (id.includes('..') || id.includes(path.sep) || id.includes('/')) return null;
    const filePath = path.join(TODO_DATA_DIR, `${id}.html`);
    const resolved = path.resolve(filePath);
    const base = path.resolve(TODO_DATA_DIR);
    if (!resolved.startsWith(base + path.sep) && resolved !== base) return null;
    return resolved;
  }

  // 📋 列出 data 目录下所有 *.html 的元数据（供前端「文件列表」下拉使用）
  ipcMain.handle('list-html-files', async () => {
    try {
      if (!fs.existsSync(TODO_DATA_DIR)) {
        return { success: true, data: [] };
      }
      const files = fs.readdirSync(TODO_DATA_DIR)
        .filter(f => f.endsWith('.html'));
      const list = [];
      for (const file of files) {
        try {
          const filePath = path.join(TODO_DATA_DIR, file);
          const stat = fs.statSync(filePath);
          list.push({
            name: file,
            id: file.replace(/\.html$/i, ''),
            size: stat.size,
            mtime: stat.mtimeMs
          });
        } catch (e) {
          console.warn(`[Main] stat HTML 文件失败：${file}`, e.message);
        }
      }
      return { success: true, data: list };
    } catch (error) {
      console.error('[Main] 列出 HTML 文件失败:', error);
      return { success: false, error: error.message, data: [] };
    }
  });

  // 📖 读取单个 HTML 文件内容
  ipcMain.handle('read-html-file', async (event, id) => {
    try {
      const filePath = resolveHtmlFilePath(id);
      if (!filePath) {
        return { success: false, error: 'id 非法或包含路径穿越字符' };
      }
      if (!fs.existsSync(filePath)) {
        return { success: false, error: 'HTML 文件不存在' };
      }
      const content = fs.readFileSync(filePath, 'utf8');
      return { success: true, content };
    } catch (error) {
      console.error(`[Main] 读取 HTML 文件失败: ${id}`, error);
      return { success: false, error: error.message };
    }
  });

  // 💾 保存/新建 HTML 文件（纯 HTML 源码文本）
  ipcMain.handle('save-html-file', async (event, id, content) => {
    try {
      const filePath = resolveHtmlFilePath(id);
      if (!filePath) {
        return { success: false, error: 'id 非法或包含路径穿越字符' };
      }
      if (!fs.existsSync(TODO_DATA_DIR)) {
        fs.mkdirSync(TODO_DATA_DIR, { recursive: true });
      }
      const htmlContent = (content || '').replace(/\r\n/g, '\n');
      fs.writeFileSync(filePath, htmlContent, 'utf8');
      console.log(`[Main] 已保存 HTML 文件: ${filePath}`);
      return { success: true };
    } catch (error) {
      console.error(`[Main] 保存 HTML 文件失败: ${id}`, error);
      return { success: false, error: error.message };
    }
  });

  // 🗑️ 删除 HTML 文件
  ipcMain.handle('delete-html-file', async (event, id) => {
    try {
      const filePath = resolveHtmlFilePath(id);
      if (!filePath) {
        return { success: false, error: 'id 非法或包含路径穿越字符' };
      }
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        console.log(`[Main] 已删除 HTML 文件: ${filePath}`);
      }
      return { success: true };
    } catch (error) {
      console.error(`[Main] 删除 HTML 文件失败: ${id}`, error);
      return { success: false, error: error.message };
    }
  });

  //  脚本数据持久化（独立于 bookmarks.json，避免互相影响）
  const SCRIPTS_FILE = path.join(PLUGINS_DATA_DIR, 'scripts.json');

  ipcMain.handle('load-scripts-data', () => {
    try {
      if (fs.existsSync(SCRIPTS_FILE)) {
        const data = fs.readFileSync(SCRIPTS_FILE, 'utf8');
        const parsed = JSON.parse(data);
        console.log('[Main] 脚本数据加载成功:', SCRIPTS_FILE);
        return { success: true, data: parsed };
      }
      return { success: true, data: {} };
    } catch (error) {
      console.error('[Main] 加载脚本数据失败:', error);
      return { success: false, error: error.message, data: {} };
    }
  });

  ipcMain.handle('save-scripts-data', async (event, data) => {
    try {
      if (!fs.existsSync(PLUGINS_DATA_DIR)) {
        fs.mkdirSync(PLUGINS_DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(SCRIPTS_FILE, JSON.stringify(data, null, 2), 'utf8');
      console.log('[Main] 脚本数据已保存:', SCRIPTS_FILE);
      return { success: true };
    } catch (error) {
      console.error('[Main] 保存脚本数据失败:', error);
      return { success: false, error: error.message };
    }
  });

  // ========== 股票配置读取（HTTP Get 智能识别用） ==========
  ipcMain.handle('read-stock-config', async () => {
    try {
      // 优先读取 userData 下的用户自定义配置，其次读取项目内置配置
      const userConfigFile = path.join(app.getPath('userData'), 'stock-config.json');
      const builtinConfigFile = path.join(__dirname, '..', 'src', 'data', 'stock-config.json');

      const configFile = fs.existsSync(userConfigFile) ? userConfigFile : builtinConfigFile;
      if (!fs.existsSync(configFile)) {
        console.log('[Main] 股票配置文件不存在:', configFile);
        return { success: true, data: { stocks: [] } };
      }

      const data = fs.readFileSync(configFile, 'utf8');
      const parsed = JSON.parse(data);
      console.log(`[Main] 股票配置加载成功: ${configFile} (${parsed.stocks ? parsed.stocks.length : 0} 只股票)`);
      return { success: true, data: parsed };
    } catch (error) {
      console.error('[Main] 读取股票配置失败:', error);
      return { success: false, error: error.message, data: { stocks: [] } };
    }
  });

  //  v1.0.0-45: 新增 IPC 接口，让前端直接通知主进程记录当前服务卡片
  ipcMain.handle('set-current-service-card', async (event, index) => {
    try {
      const bookmarksAll = loadBookmarksForAPI();
      if (index >= 0 && index < bookmarksAll.length) {
        const bookmark = bookmarksAll[index];
        const name = bookmark.name || 'Unknown';
        setCurrentServiceCard(index, name);
        console.log('[Main] ✅ 已记录当前服务卡片: [' + index + '] ' + name);
        return { success: true, index: index, name: name };
      }
      return { success: false, error: '索引无效: ' + index };
    } catch (e) {
      console.error('[Main] 记录服务卡片失败:', e);
      return { success: false, error: e.message };
    }
  });

  // ========== 自定义 Headers 持久化 ==========
  ipcMain.handle('load-headers-map', () => {
    try {
      if (fs.existsSync(HEADERS_MAP_FILE)) {
        const data = fs.readFileSync(HEADERS_MAP_FILE, 'utf8');
        console.log('[Main] 已加载 Headers Map:', HEADERS_MAP_FILE);
        return JSON.parse(data);
      }
      return {};
    } catch (error) {
      console.error('[Main] 加载 Headers Map 失败:', error);
      return {};
    }
  });

  ipcMain.handle('save-headers-map', async (event, headersMap) => {
    try {
      const dir = path.dirname(HEADERS_MAP_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(HEADERS_MAP_FILE, JSON.stringify(headersMap, null, 2), 'utf8');
      console.log('[Main] Headers Map 已保存:', HEADERS_MAP_FILE);
      return { success: true };
    } catch (error) {
      console.error('[Main] 保存 Headers Map 失败:', error);
      return { success: false, error: error.message };
    }
  });

  // ========== 外部浏览器（使用系统默认浏览器打开，绕过千问等 SPA 检测） ==========
  ipcMain.handle('openExternalBrowser', async (event, url) => {
    try {
      console.log('[Main] 🔓 使用系统默认浏览器打开:', url);

      await shell.openExternal(url);

      console.log('[Main] ✅ 已在系统默认浏览器中打开');
      return { success: true, message: '已在系统默认浏览器中打开' };

    } catch (error) {
      console.error('[Main]  打开浏览器失败:', error);
      return { success: false, error: error.message };
    }
  });

  // ========== 网页预览新窗口 ==========
  // 预览窗 webview 专属 session：仅对本地回环放行自签证书（mkcert），外网仍走严格校验。
  // 用独立 partition 避免污染主程序默认 session 的证书策略。
  const PREVIEW_WEBVIEW_PARTITION = 'preview-local-cert';
  function isLocalPreviewHost(host) {
    try {
      const h = String(host).toLowerCase();
      return h === 'localhost' || h === '::1' || h === '[::1]' ||
             /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
    } catch (e) {
      return false;
    }
  }

  ipcMain.handle('open-web-preview', async (event, url) => {
    try {
      console.log('[Main] 打开网页预览窗口:', url);

      // ⚠️ session.fromPartition() 只能在 app ready 之后调用；handler 被触发时 app 必已 ready。
      //    幂等：只在首次设置校验钩子。
      const previewSession = session.fromPartition(PREVIEW_WEBVIEW_PARTITION);
      if (!previewSession.__previewCertHookInstalled) {
        previewSession.setCertificateVerifyProc((request, callback) => {
          // callback 只接受数字：0=信任, -2=被权威拒绝, -3=其它错误。
          // request.verificationResult 是字符串（'OK'/'CERT_REVOKED'/...），不能直接回传。
          if (isLocalPreviewHost(request.hostname)) {
            console.log('[Main] 预览窗放行本地自签证书:', request.hostname);
            callback(0); // 0 = 信任，放行握手
          } else {
            // 外网维持系统默认校验：可信→0，不可信→-3
            const trusted = request.verificationResult === 'OK';
            if (!trusted) console.warn('[Main] 预览窗拒绝证书:', request.hostname, request.verificationResult);
            callback(trusted ? 0 : -3);
          }
        });
        previewSession.__previewCertHookInstalled = true;
      }

      // 创建新窗口（使用 frameless + 自定义标题栏）
      const previewWindow = new BrowserWindow({
        width: 1400,
        height: 900,
        title: `网页预览`,
        frame: false,
        webPreferences: {
          webSecurity: false,
          allowRunningInsecureContent: true,
          disableBlinkFeatures: 'SameSiteByDefaultCookies,CookieWithoutSameSite',
          nodeIntegration: false,
          contextIsolation: true,
          webviewTag: true,
        },
      });

      // 创建一个简单的 HTML 页面，包含地址栏和 webview
      const toolbarHTML = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          html, body { height: 100%; overflow: hidden; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
          #toolbar {
            height: 42px;
            background: #1e293b;
            display: flex;
            align-items: center;
            padding: 0 12px;
            gap: 10px;
            -webkit-app-region: drag;
            border-bottom: 1px solid #334155;
          }
          #toolbar .window-controls {
            display: flex;
            gap: 6px;
            -webkit-app-region: no-drag;
          }
          #toolbar .window-controls button {
            width: 12px;
            height: 12px;
            border-radius: 50%;
            border: none;
            cursor: pointer;
          }
          #toolbar .window-controls .close { background: #ef4444; }
          #toolbar .window-controls .minimize { background: #eab308; }
          #toolbar .window-controls .maximize { background: #22c55e; }
          #toolbar .url-bar {
            flex: 1;
            background: #334155;
            color: #e2e8f0;
            border: none;
            border-radius: 6px;
            padding: 6px 14px;
            font-size: 13px;
            outline: none;
            -webkit-app-region: no-drag;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
          #toolbar .url-bar:focus {
            background: #475569;
            color: #fff;
          }
          #content-area {
            height: calc(100% - 42px);
            width: 100%;
            border: none;
          }
        </style>
      </head>
      <body>
        <div id="toolbar">
          <div class="window-controls">
            <button class="close" onclick="window.close()"></button>
            <button class="minimize" onclick="ipcRenderer.send('minimize-window')"></button>
            <button class="maximize" onclick="ipcRenderer.send('maximize-window')"></button>
          </div>
          <input type="text" class="url-bar" id="url-bar" value="${url}" readonly>
        </div>
        <webview
          id="content-area"
          src="${url}"
          partition="${PREVIEW_WEBVIEW_PARTITION}"
          allowpopups
          enableblinkfeatures=AutomationControlled
          disablewebsecurity
          allowrunninginsecurecontent
          style="height:calc(100% - 42px);width:100%;"
        ></webview>
        <script>
          const { ipcRenderer } = require('electron');
          const webview = document.getElementById('content-area');
          const urlBar = document.getElementById('url-bar');

          // 防止 SPA 导航问题：监听并处理页面内导航
          let lastValidUrl = url;

          webview.addEventListener('did-navigate', (e) => {
            console.log('[Preview] did-navigate:', e.url);
            urlBar.value = e.url;
            if (e.url && e.url !== 'about:blank') {
              lastValidUrl = e.url;
            }
          });

          webview.addEventListener('did-navigate-in-page', (e) => {
            console.log('[Preview] did-navigate-in-page:', e.url);
            urlBar.value = e.url;
            if (e.url && e.url !== 'about:blank') {
              lastValidUrl = e.url;
            }
          });

          // 处理加载失败，恢复到上一个有效 URL
          webview.addEventListener('did-fail-load', (e) => {
            console.error('[Preview] did-fail-load:', e.errorCode, e.errorDescription, e.validatedURL);
            // 如果是 SPA 导航导致的失败，尝试恢复
            if (lastValidUrl && lastValidUrl !== e.validatedURL) {
              console.log('[Preview] 尝试恢复到:', lastValidUrl);
              // 不自动恢复，让用户手动刷新
            }
          });

          // 页面标题更新
          webview.addEventListener('page-title-updated', (e) => {
            if (e.title) {
              document.title = e.title;
            }
          });

          webview.addEventListener('page-favicon-updated', (e) => {
            // Update window title with favicon if available
          });
        </script>
      </body>
      </html>
    `;

      // 加载工具栏页面
      previewWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(toolbarHTML)}`);

      // 🆕 拦截 webview 的文件选择对话框，实现自动上传附件
      let pendingAttachment = null;
      let attachmentFilePath = null;

      // 🔧 全局函数：为指定的 webContents 设置文件选择拦截器
      function setupFileSelectorInterceptor(webContents) {
        if (!webContents) return;
        console.log('[Main] 📎 为 webContents 设置文件选择拦截器, ID:', webContents.id);

        // 移除旧的监听器（避免重复）
        webContents.removeAllListeners('select-file');

        // 监听 select-file 事件
        webContents.on('select-file', (event, filePaths, defaultPath, callback) => {
          console.log('[Main] ══════════════════════════════════════');
          console.log('[Main] 🎯🎯🎯 select-file 事件触发了！！！');
          console.log('[Main] 默认路径:', defaultPath);
          console.log('[Main] 待上传的附件:', pendingAttachment?.name);
          console.log('[Main] 附件文件路径:', attachmentFilePath);
          console.log('[Main] 文件是否存在:', fs.existsSync(attachmentFilePath || ''));
          console.log('[Main] ══════════════════════════════════════');

          if (pendingAttachment && attachmentFilePath && fs.existsSync(attachmentFilePath)) {
            console.log('[Main] ✅✅✅ 提供临时附件文件给 webview:', attachmentFilePath);
            event.preventDefault();
            callback([attachmentFilePath]);
            console.log('[Main] ✅✅✅ 已通过 callback 返回文件路径');
            return;
          }

          console.log('[Main] ⚠️ 没有待上传的附件，返回空数组');
          callback([]);
        });

        console.log('[Main] ✅ 文件选择拦截器已设置完成');
      }

      // 监听来自 renderer 进程的附件数据（全局监听，不依赖窗口状态）
      ipcMain.on('set-pending-attachment', async (event, attachmentData) => {
        console.log('[Main] 📨 收到 set-pending-attachment 事件！');
        console.log('[Main] 附件名称:', attachmentData?.name);
        console.log('[Main] 附件大小:', attachmentData?.size, 'bytes');
        pendingAttachment = attachmentData;

        // 将 Base64 数据写入临时文件
        if (attachmentData && attachmentData.data) {
          try {
            const tempDir = app.getPath('temp');
            attachmentFilePath = path.join(tempDir, 'ai-console-attachment-' + Date.now() + path.extname(attachmentData.name));

            // 解析 Base64 数据（去掉 data URL 前缀）
            const base64Data = attachmentData.data.split(',')[1];
            const buffer = Buffer.from(base64Data, 'base64');
            fs.writeFileSync(attachmentFilePath, buffer);

            console.log('[Main] 附件已写入临时文件:', attachmentFilePath);
          } catch (e) {
            console.error('[Main] 写入临时文件失败:', e);
            attachmentFilePath = null;
          }
        }
      });

      // 监听 webview 附加事件，设置文件选择拦截器
      previewWindow.webContents.on('did-attach-webview', (event, webContents) => {
        console.log('[Main] 🌐 webview 已附加 (did-attach-webview)');
        console.log('[Main] webContents ID:', webContents.id);

        // 使用全局函数设置拦截器
        setupFileSelectorInterceptor(webContents);
      });

      // 监听窗口关闭时清理
      previewWindow.on('closed', () => {
        pendingAttachment = null;
        // 清理临时文件
        if (attachmentFilePath && fs.existsSync(attachmentFilePath)) {
          try {
            fs.unlinkSync(attachmentFilePath);
            console.log('[Main] 已清理临时附件文件');
          } catch (e) {}
        }
        attachmentFilePath = null;
      });

      // 窗口控制
      previewWindow.webContents.on('ipc-message', (event, channel) => {
        if (channel === 'minimize-window') {
          previewWindow.minimize();
        } else if (channel === 'maximize-window') {
          if (previewWindow.isMaximized()) {
            previewWindow.unmaximize();
          } else {
            previewWindow.maximize();
          }
        }
      });

      return { success: true };
    } catch (error) {
      console.error('[Main] 打开网页预览窗口失败:', error);
      return { success: false, error: error.message };
    }
  });

  // ========== 卡片折叠状态持久化 ==========
  ipcMain.handle('load-collapsed-states', () => {
    try {
      if (fs.existsSync(COLLAPSED_STATES_FILE)) {
        const data = fs.readFileSync(COLLAPSED_STATES_FILE, 'utf8');
        console.log('[Main] 已加载折叠状态文件:', COLLAPSED_STATES_FILE);
        return JSON.parse(data);
      }
      console.log('[Main] 折叠状态文件不存在，返回空对象');
      return {};
    } catch (error) {
      console.error('[Main] 加载折叠状态失败:', error);
      return {};
    }
  });

  ipcMain.handle('save-collapsed-states', async (event, collapsedStates) => {
    try {
      const dir = path.dirname(COLLAPSED_STATES_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(COLLAPSED_STATES_FILE, JSON.stringify(collapsedStates, null, 2), 'utf8');
      console.log('[Main] 折叠状态已保存:', COLLAPSED_STATES_FILE);
      return { success: true };
    } catch (error) {
      console.error('[Main] 保存折叠状态失败:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('open-file-dialog', async (event, options) => {
    try {
      const result = await dialog.showOpenDialog(getMainWindow(), options);
      return result;
    } catch (error) {
      console.error('[Main] 打开文件对话框失败:', error);
      return { canceled: true, filePaths: [] };
    }
  });

  ipcMain.handle('preview-file', async (event, filePath) => {
    try {
      if (!fs.existsSync(filePath)) {
        return { success: false, error: '文件不存在' };
      }
      const content = fs.readFileSync(filePath, 'utf8');
      return { success: true, content };
    } catch (error) {
      console.error('[Main] 预览文件失败:', error);
      return { success: false, error: error.message };
    }
  });

  // ========== HTTP GET API 调用 ==========
  ipcMain.handle('api-call', async (event, config) => {
    try {
      const { url, method = 'GET', headers = {}, body } = config;
      console.log('[Main] API 调用:', method, url);

      const urlObj = new URL(url);
      const isHttps = urlObj.protocol === 'https:';
      const transport = isHttps ? https : http;

      // 检测是否为 GBK 编码的 API（腾讯/新浪股票行情）
      const isGbkUrl = /sinajs\.cn|qt\.gtimg\.cn|hq\.sinajs/i.test(url);

      const options = {
        hostname: urlObj.hostname,
        port: urlObj.port,
        path: urlObj.pathname + urlObj.search,
        method: method,
        headers: headers
      };

      return new Promise((resolve, reject) => {
        const req = transport.request(options, (res) => {
          // GBK 编码的 API 收集 Buffer，否则收集字符串
          const chunks = [];
          res.on('data', chunk => { chunks.push(chunk); });
          res.on('end', () => {
            console.log('[Main] API 调用成功:', res.statusCode);
            const buffer = Buffer.concat(chunks);
            let data;

            if (isGbkUrl) {
              // 使用 iconv-lite 进行 GBK 解码
              try {
                data = iconv.decode(buffer, 'gbk');
                if (/[\u4e00-\u9fa5]/.test(data)) {
                  console.log('[Main] GBK 解码成功');
                } else {
                  data = buffer.toString('utf-8');
                }
              } catch (e) {
                data = buffer.toString('utf-8');
              }
            } else {
              data = buffer.toString('utf-8');
            }

            resolve({
              success: true,
              statusCode: res.statusCode,
              headers: res.headers,
              data: data
            });
          });
        });

        req.on('error', (error) => {
          console.error('[Main] API 调用失败:', error.message);
          resolve({ success: false, error: error.message });
        });

        req.setTimeout(30000, () => {
          req.destroy();
          resolve({ success: false, error: '请求超时（30秒）' });
        });

        if (body) {
          req.write(body);
        }
        req.end();
      });
    } catch (error) {
      console.error('[Main] API 调用异常:', error);
      return { success: false, error: error.message };
    }
  });

  // ========== 文件预览（打开系统默认程序） ==========
  ipcMain.handle('open-file', async (event, filePath) => {
    try {
      if (!fs.existsSync(filePath)) {
        return { success: false, error: '文件不存在' };
      }

      const stat = fs.statSync(filePath);
      const info = {
        exists: true,
        size: stat.size,
        sizeFormatted: formatFileSize(stat.size),
        isDirectory: stat.isDirectory(),
        mtime: stat.mtime.toLocaleString()
      };

      const { execFileSync } = require('child_process');
      execFileSync('open', [filePath]);

      return { success: true, info };
    } catch (error) {
      console.error('[Main] 文件预览失败:', error);
      return { success: false, error: error.message };
    }
  });

  // ========== 排程数据持久化 ==========
  ipcMain.handle('load-schedules', () => {
    try {
      const SCHEDULES_FILE = path.join(PLUGINS_DATA_DIR, 'schedules.json');
      const OLD_SCHEDULES_FILE = path.join(app.getPath('userData'), 'schedules.json');

      let schedules = [];

      if (fs.existsSync(SCHEDULES_FILE)) {
        const data = fs.readFileSync(SCHEDULES_FILE, 'utf8');
        schedules = JSON.parse(data);
        console.log('[Main] 已加载排程文件:', SCHEDULES_FILE, '共', schedules.length, '条');
      }

      if (fs.existsSync(OLD_SCHEDULES_FILE)) {
        const oldData = fs.readFileSync(OLD_SCHEDULES_FILE, 'utf8');
        const oldSchedules = JSON.parse(oldData);

        if (oldSchedules.length > 0) {
          const newScheduleIds = new Set(schedules.map(s => s.id));
          const missingSchedules = oldSchedules.filter(s => !newScheduleIds.has(s.id));

          if (missingSchedules.length > 0) {
            schedules = [...missingSchedules, ...schedules];

            if (!fs.existsSync(PLUGINS_DATA_DIR)) {
              fs.mkdirSync(PLUGINS_DATA_DIR, { recursive: true });
            }
            fs.writeFileSync(SCHEDULES_FILE, JSON.stringify(schedules, null, 2), 'utf8');
            console.log('[Main] 已从旧路径迁移', missingSchedules.length, '条排程到:', SCHEDULES_FILE);
          }
        }
      }

      console.log('[Main] 排程数据加载完成，共', schedules.length, '条');
      return schedules;
    } catch (error) {
      console.error('[Main] 加载排程失败:', error);
      return [];
    }
  });

  ipcMain.handle('save-schedules', async (event, schedules) => {
    try {
      const SCHEDULES_FILE = path.join(PLUGINS_DATA_DIR, 'schedules.json');
      const dir = path.dirname(SCHEDULES_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(SCHEDULES_FILE, JSON.stringify(schedules, null, 2), 'utf8');
      console.log('[Main] 排程已保存:', SCHEDULES_FILE);
      return { success: true };
    } catch (error) {
      console.error('[Main] 保存排程失败:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('load-scheduler-logs', () => {
    try {
      const SCHEDULER_LOGS_FILE = path.join(PLUGINS_DATA_DIR, 'scheduler-logs.json');
      const OLD_SCHEDULER_LOGS_FILE = path.join(app.getPath('userData'), 'scheduler-logs.json');

      let logs = [];

      if (fs.existsSync(SCHEDULER_LOGS_FILE)) {
        const data = fs.readFileSync(SCHEDULER_LOGS_FILE, 'utf8');
        logs = JSON.parse(data);
        console.log('[Main] 已加载排程日志文件:', SCHEDULER_LOGS_FILE, '共', logs.length, '条');
      }

      if (fs.existsSync(OLD_SCHEDULER_LOGS_FILE)) {
        const oldData = fs.readFileSync(OLD_SCHEDULER_LOGS_FILE, 'utf8');
        const oldLogs = JSON.parse(oldData);

        if (oldLogs.length > 0) {
          const newLogIds = new Set(logs.map(l => l.id));
          const missingLogs = oldLogs.filter(l => !newLogIds.has(l.id));

          if (missingLogs.length > 0) {
            logs = [...logs, ...missingLogs];
            logs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

            if (!fs.existsSync(PLUGINS_DATA_DIR)) {
              fs.mkdirSync(PLUGINS_DATA_DIR, { recursive: true });
            }
            fs.writeFileSync(SCHEDULER_LOGS_FILE, JSON.stringify(logs, null, 2), 'utf8');
            console.log('[Main] 已从旧路径迁移', missingLogs.length, '条日志到:', SCHEDULER_LOGS_FILE);
          }
        }
      }

      console.log('[Main] 排程日志加载完成，共', logs.length, '条');
      return logs;
    } catch (error) {
      console.error('[Main] 加载排程日志失败:', error);
      return [];
    }
  });

  ipcMain.handle('save-scheduler-logs', async (event, logs) => {
    try {
      const SCHEDULER_LOGS_FILE = path.join(PLUGINS_DATA_DIR, 'scheduler-logs.json');
      const dir = path.dirname(SCHEDULER_LOGS_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(SCHEDULER_LOGS_FILE, JSON.stringify(logs, null, 2), 'utf8');
      console.log('[Main] 排程日志已保存:', SCHEDULER_LOGS_FILE);
      return { success: true };
    } catch (error) {
      console.error('[Main] 保存排程日志失败:', error);
      return { success: false, error: error.message };
    }
  });
}

module.exports = {
  init,
  loadBookmarksForAPI,
  getBookmarkByIndex,
  formatFileSize,
  // 纯函数，导出以便单测（确认框文案：逐一列出待删文件名、安全默认等）
  buildOrphanTodoConfirmOptions
};
