// Electron 主进程：Steam 版外壳。
// 职责只有三件：开窗口、把存档读写落到用户目录、桥接 Steamworks。
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const APP_DIR = path.join(__dirname, '..', 'app');          // Vite 产物 dist/
const SAVE_DIR = app.getPath('userData');                    // Steam Cloud 同步这个目录
const SAVE_FILE = path.join(SAVE_DIR, 'save.json');

app.commandLine.appendSwitch('in-process-gpu');              // Steam Overlay 注入需要
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

let steam = null;
function initSteam() {
  if (process.env.NEON_NO_STEAM === '1') return;
  try {
    // steamworks.js 是可选依赖：没装或不在 Steam 环境里时游戏照常运行
    const steamworks = require('steamworks.js');
    const appId = Number(process.env.STEAM_APP_ID || 480);
    steam = steamworks.init(appId);
    console.log('[steam] 已连接，用户:', steam.localplayer.getName());
  } catch (err) {
    console.warn('[steam] 未初始化（不影响单机运行）:', err && err.message);
  }
}

function readSave() {
  try {
    if (steam) {
      const raw = steam.cloud.readFile('save.json');
      if (raw) return raw.toString('utf8');
    }
  } catch (err) {
    console.warn('[cloud] 读取失败，回退本地文件', err && err.message);
  }
  try {
    return fs.readFileSync(SAVE_FILE, 'utf8');
  } catch {
    return null;
  }
}

function writeSave(text) {
  fs.mkdirSync(SAVE_DIR, { recursive: true });
  fs.writeFileSync(SAVE_FILE, text, 'utf8');
  try {
    if (steam) steam.cloud.writeFile('save.json', Buffer.from(text, 'utf8'));
  } catch (err) {
    console.warn('[cloud] 写入失败', err && err.message);
  }
}

function removeSave() {
  try {
    fs.rmSync(SAVE_FILE, { force: true });
  } catch {
    /* ignore */
  }
  try {
    if (steam) steam.cloud.deleteFile('save.json');
  } catch {
    /* ignore */
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#05040b',
    autoHideMenuBar: true,
    title: '霓虹未央',
    icon: path.join(APP_DIR, 'favicon.svg'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(APP_DIR, 'index.html'));

  win.on('enter-full-screen', () => win.webContents.send('fullscreen-changed', true));
  win.on('leave-full-screen', () => win.webContents.send('fullscreen-changed', false));

  // 外链走系统浏览器，不在游戏窗口里开
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  return win;
}

ipcMain.on('save:read', (event, key) => {
  event.returnValue = key === 'save' ? readSave() : null;
});
ipcMain.on('save:write', (_event, key, value) => {
  if (key === 'save') writeSave(String(value));
});
ipcMain.on('save:remove', (_event, key) => {
  if (key === 'save') removeSave();
});
ipcMain.on('window:fullscreen', (event, on) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) win.setFullScreen(Boolean(on));
});
ipcMain.handle('window:isFullscreen', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  return win ? win.isFullScreen() : false;
});
ipcMain.on('app:quit', () => {
  app.quit();
});
ipcMain.on('steam:unlock', (_event, id) => {
  try {
    if (steam) {
      steam.achievement.activate(String(id));
      console.log('[steam] 解锁成就', id);
    }
  } catch (err) {
    console.warn('[steam] 解锁成就失败', err && err.message);
  }
});

app.whenReady().then(() => {
  // 开发期用 steam_appid.txt 指定 AppID（480 = Spacewar 测试应用）
  initSteam();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  app.quit();
});
