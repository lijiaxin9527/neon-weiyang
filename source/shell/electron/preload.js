// preload：把主进程能力以最小面暴露给游戏。
// 游戏代码只看到 window.neonBridge，不接触 Node / ipcRenderer。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('neonBridge', {
  kind: 'steam',
  storage: {
    read: (key) => ipcRenderer.sendSync('save:read', key),
    write: (key, value) => ipcRenderer.send('save:write', key, value),
    remove: (key) => ipcRenderer.send('save:remove', key),
  },
  isFullscreen: () => ipcRenderer.sendSync('window:isFullscreen'),
  setFullscreen: (on) => ipcRenderer.send('window:fullscreen', Boolean(on)),
  quit: () => ipcRenderer.send('app:quit'),
  unlock: (id) => ipcRenderer.send('steam:unlock', id),
});
