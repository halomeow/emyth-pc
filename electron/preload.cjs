const { contextBridge, ipcRenderer } = require('electron')

// 调试用：允许用环境变量预置连接参数，便于无人值守冒烟测试
const boot = {
  phoneBase: process.env.EMYTH_PHONE || '',
  password: process.env.EMYTH_PASSWORD || '',
  xBase: process.env.EMYTH_X || '',
  xToken: process.env.EMYTH_X_TOKEN || '',
  pair: process.env.EMYTH_PAIR || '',
}

contextBridge.exposeInMainWorld('emyth', {
  boot,
  request: (payload) => ipcRenderer.invoke('emyth:request', payload),
  image: (payload) => ipcRenderer.invoke('emyth:image', payload),
  sseStart: (payload) => ipcRenderer.invoke('emyth:sse:start', payload),
  sseStop: (payload) => ipcRenderer.invoke('emyth:sse:stop', payload),
  onSse: (handler) => {
    const listener = (_e, msg) => handler(msg)
    ipcRenderer.on('emyth:sse', listener)
    return () => ipcRenderer.removeListener('emyth:sse', listener)
  },
  importData: {
    pick: () => ipcRenderer.invoke('emyth:import:pick'),
    run: (payload) => ipcRenderer.invoke('emyth:import:run', payload),
    state: () => ipcRenderer.invoke('emyth:import:state'),
    list: () => ipcRenderer.invoke('emyth:import:list'),
    get: (payload) => ipcRenderer.invoke('emyth:import:get', payload),
    clear: () => ipcRenderer.invoke('emyth:import:clear'),
  },
})
