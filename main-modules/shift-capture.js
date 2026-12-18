/**
 * 全局「连按 4 下 Shift」→ 全屏截屏（仅主显示器）→ 存桌面。
 *
 * 为什么单独一个模块：
 *  - Electron globalShortcut 不支持纯修饰键（Shift×N 注册不了），要「App 不在前台也能截」
 *    只能走系统级键盘监听（uiohook-napi / libuiohook）。
 *  - 计数口径与渲染端「三下 Shift 快捷插字」对齐（相邻两下 ≤ SHIFT_TAP_GAP 才连续计数），
 *    主进程只认「第 4 下」，绝不触发插字菜单；3 下的事仍归渲染端，两边各数各的、互不重复触发。
 *
 * macOS 权限（缺任何一个都会静默不生效，不是 bug）：
 *  - 系统设置 › 隐私与安全性 › 辅助功能（/输入监控）→ 勾选本应用：监听全局按键
 *  - 系统设置 › 隐私与安全性 › 屏幕录制 → 勾选本应用：screencapture 才抓得到画面
 *  授权后需重启 App。
 */

const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { app, ipcMain, Notification, systemPreferences } = require('electron');

const SHIFT_TAP_GAP = 400;    // 相邻两下 Shift 的最大间隔（ms），与渲染端 TL_MK_TAP_GAP / NOTE_MARKER_TAP_GAP 同口径
const SHIFT_TAP_COUNT = 4;    // 满 4 下才截屏

let hook = null;              // uIOhook 实例
let armed = false;            // 全局监听是否成功启动；渲染端据此决定「第 4 下要不要取消插字菜单」
let armedReason = 'not-started';
let taps = [];                // 最近几下的时间戳
const downShift = new Set();  // 已按下未抬起的 Shift 键码：长按自动重复不计数

function pad2(n) { return String(n).padStart(2, '0'); }

// 档名时间戳＝本机时间 YYYYMMDD-HHMMSS
function fileStamp(d) {
  return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' +
         pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
}

function notify(title, body) {
  try {
    if (Notification && Notification.isSupported()) new Notification({ title, body }).show();
  } catch (_) { /* 通知失败不影响截屏结果 */ }
}

// 截主显示器整屏 → 桌面；档名撞名自动加序号，绝不覆盖既有档案。
function captureFullScreen() {
  if (process.platform !== 'darwin') {
    return { success: false, error: '仅支持 macOS 系统' };
  }
  const dir = app.getPath('desktop');
  const stamp = fileStamp(new Date());
  let out = path.join(dir, '截屏-' + stamp + '.png');
  let n = 1;
  while (fs.existsSync(out)) {
    out = path.join(dir, '截屏-' + stamp + '-' + (n++) + '.png');
  }
  // -x 不播快门声；-m 只抓主显示器。用 execFile 传数组，不拼 shell 字串（免引号/注入问题）。
  try {
    execFileSync('screencapture', ['-x', '-m', out], { timeout: 15000 });
  } catch (e) {
    return {
      success: false,
      error: (e && e.message) || String(e),
      hint: '请到 系统设置 › 隐私与安全性 › 屏幕录制 勾选本应用后重启'
    };
  }
  if (!fs.existsSync(out)) {
    return { success: false, error: '截屏档案未生成', hint: '请确认已授权「屏幕录制」' };
  }
  return { success: true, file: out };
}

function runCapture() {
  const r = captureFullScreen();
  if (r.success) {
    console.log('[ShiftCapture] 已截屏 →', r.file);
    notify('截屏已存到桌面', path.basename(r.file));
  } else {
    console.log('[ShiftCapture] 截屏失败：' + r.error + (r.hint ? '（' + r.hint + '）' : ''));
    notify('截屏失败', r.error + (r.hint ? '\n' + r.hint : ''));
  }
  return r;
}

// keydown 到达即计数；keyup 只用来复位「长按」状态。
function onShiftTap() {
  const now = Date.now();
  if (taps.length && now - taps[taps.length - 1] > SHIFT_TAP_GAP) taps = [];
  taps.push(now);
  if (taps.length < SHIFT_TAP_COUNT) return;
  taps = [];
  runCapture();
}

function init() {
  // 渲染端启动时问一次：全局截屏是否已启用（未启用＝渲染端维持原「三下即弹」行为，不做延迟判定）
  ipcMain.handle('screen-capture-status', () => ({ armed, reason: armedReason }));
  // 手动触发（验证用；与连按 4 下走同一套截屏逻辑）
  ipcMain.handle('screen-capture-full', () => runCapture());

  // ① 辅助功能（监听全局按键）——没授权就完全不启动 hook：启动也只是空转，且会刷原生错误日志。
  let trusted = false;
  try { trusted = !!systemPreferences.isTrustedAccessibilityClient(false); } catch (_) { trusted = false; }
  if (!trusted) {
    armed = false;
    armedReason = 'no-accessibility-permission';
    console.log('[ShiftCapture] 未获「辅助功能」授权 → 全局监听未启用（三下 Shift 插字维持原行为）。' +
                '授权路径：系统设置 › 隐私与安全性 › 辅助功能 → 勾选本应用，授权后需重启 App');
    promptAccessibilityOnce();
    return;
  }
  // ② 屏幕录制（screencapture 抓画面）——只提示，不阻断：没授权时截屏会失败并弹通知说明。
  try {
    const rec = systemPreferences.getMediaAccessStatus('screen');
    if (rec && rec !== 'granted') {
      console.log('[ShiftCapture] 「屏幕录制」状态 = ' + rec + '（未授权时截屏会失败）；' +
                  '授权路径：系统设置 › 隐私与安全性 › 屏幕录制 → 勾选本应用，授权后需重启 App');
    }
  } catch (_) { /* 旧版 Electron 无此 API，忽略 */ }

  try {
    const { uIOhook, UiohookKey } = require('uiohook-napi');
    const shiftCodes = new Set([UiohookKey.Shift, UiohookKey.ShiftRight]);
    hook = uIOhook;
    hook.on('keydown', (e) => {
      if (!e || !shiftCodes.has(e.keycode)) return;
      if (downShift.has(e.keycode)) return;   // 长按自动重复
      downShift.add(e.keycode);
      onShiftTap();
    });
    hook.on('keyup', (e) => {
      if (e && shiftCodes.has(e.keycode)) downShift.delete(e.keycode);
    });
    hook.start();
    armed = true;
    armedReason = 'ok';
    console.log('[ShiftCapture] 全局监听已启动（连按 ' + SHIFT_TAP_COUNT + ' 下 Shift → 截主屏存桌面）');
  } catch (e) {
    hook = null;
    armed = false;
    armedReason = (e && e.message) || String(e);
    console.log('[ShiftCapture] 全局监听未启用：' + armedReason + '（三下 Shift 插字维持原行为）');
  }
}

// 只在第一次启动时弹一次系统授权框（isTrustedAccessibilityClient(true) 会带出「打开系统设置」对话框）；
// 之后靠 marker 档不再打扰，用户自行到系统设置授权即可。
function promptAccessibilityOnce() {
  try {
    const marker = path.join(app.getPath('userData'), 'shift-capture-access-prompted');
    if (fs.existsSync(marker)) return;
    fs.writeFileSync(marker, new Date().toISOString());
    systemPreferences.isTrustedAccessibilityClient(true);
  } catch (_) { /* 弹框失败不影响启动 */ }
}

function stop() {
  try { if (hook) hook.stop(); } catch (_) { /* 退出时的清理失败可忽略 */ }
  hook = null;
  armed = false;
  taps = [];
  downShift.clear();
}

module.exports = { init, stop, captureFullScreen, isArmed: () => armed };
