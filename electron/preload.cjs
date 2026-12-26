const { contextBridge, ipcRenderer } = require('electron')
const { Buffer } = require('node:buffer')

// 调试用：允许用环境变量预置连接参数，便于无人值守冒烟测试
// 新名字优先，旧 EMYTH_* 继续认，免得老脚本一夜失效
const envOf = (key) => process.env[`SILVERMINT_${key}`] ?? process.env[`EMYTH_${key}`] ?? ''

const boot = {
  phoneBase: envOf('PHONE'),
  password: envOf('PASSWORD'),
  xBase: envOf('X'),
  xToken: envOf('X_TOKEN'),
  pair: envOf('PAIR'),
}

// 私语唱片：本地曲库（歌在你自己硬盘上，主进程只记路径）+ silkmedia:// 取流地址
const music = {
  list: () => ipcRenderer.invoke('silk:music:list'),
  add: (mode) => ipcRenderer.invoke('silk:music:add', { mode }),
  addPaths: (paths) => ipcRenderer.invoke('silk:music:addPaths', { paths }),
  remove: (id) => ipcRenderer.invoke('silk:music:remove', { id }),
  rename: (id, title) => ipcRenderer.invoke('silk:music:rename', { id, title }),
  url: (filePath) => `silkmedia://local/${Buffer.from(filePath, 'utf8').toString('base64url')}`,
}

contextBridge.exposeInMainWorld('silk', {
  music,
  mcpInfo: () => ipcRenderer.invoke('silk:mcp:info'),
  dictate: (payload) => ipcRenderer.invoke('silk:dictate', payload),
  onMusicCmd: (handler) => {
    const listener = (_e, cmd) => handler(cmd)
    ipcRenderer.on('silk:music:cmd', listener)
    return () => ipcRenderer.removeListener('silk:music:cmd', listener)
  },
  attach: (payload) => ipcRenderer.invoke('silk:attach', payload),
  saveText: (payload) => ipcRenderer.invoke('silk:saveText', payload),
})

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
