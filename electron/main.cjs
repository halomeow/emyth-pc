// Silvermint 桌面版主进程：所有网络请求走这里，避开浏览器跨域限制
// （手机端内置 Ktor API 没有开 CORS，渲染进程直接 fetch 会被拦）
const { app, BrowserWindow, ipcMain, dialog, session } = require('electron')
const path = require('path')
const importer = require('./importer.cjs')

const DEV_URL = process.env.EMYTH_DEV === '1' ? 'http://localhost:5199' : null
let win = null
const sseControllers = new Map()

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 880,
    minHeight: 600,
    backgroundColor: '#f5f5f3',
    title: 'Silvermint',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })
  if (DEV_URL) {
    win.loadURL(DEV_URL)
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }
  // 冒烟测试可观测：把渲染进程日志透到主进程 stdout
  win.webContents.on('console-message', (_e, _level, message) => {
    console.log(`[renderer] ${message}`)
  })
  // 截图验证：EMYTH_SHOT=/tmp/a.png，等渲染稳定后抓图并退出
  if (process.env.EMYTH_SHOT) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const img = await win.webContents.capturePage()
          require('fs').writeFileSync(process.env.EMYTH_SHOT, img.toPNG())
          console.log(`[shot] saved ${process.env.EMYTH_SHOT}`)
        } catch (err) {
          console.log(`[shot] failed ${err}`)
        }
        app.quit()
      }, Number(process.env.EMYTH_SHOT_DELAY || 6000))
    })
  }
  win.on('closed', () => {
    win = null
  })
}

app.whenReady().then(async () => {
  // 连接页的「扫一扫」要摄像头：file:// 起的渲染进程默认拿不到 media 权限
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(permission === 'media')
  })
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media')

  // 冒烟测试：EMYTH_IMPORT=/path/backup.zip 时先导入，再开窗
  if (process.env.EMYTH_IMPORT) {
    try {
      const d = await importer.parseBackup(process.env.EMYTH_IMPORT, sqlDir)
      importer.saveImport(app.getPath('userData'), d)
      console.log(`[import] boot ${d.stats.conversations} 段 / ${d.stats.messages} 条`)
    } catch (err) {
      console.log(`[import] boot failed ${err && err.message ? err.message : err}`)
    }
  }
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  for (const c of sseControllers.values()) c.abort()
  if (process.platform !== 'darwin') app.quit()
})

// 单次请求：GET / POST，明文返回，状态码透传给渲染进程
ipcMain.handle('emyth:request', async (_e, { url, method = 'GET', headers = {}, body = null }) => {
  try {
    const res = await fetch(url, {
      method,
      headers,
      body: body ?? undefined,
      cache: 'no-store',
      redirect: 'follow',
    })
    const text = await res.text()
    return { ok: true, status: res.status, text }
  } catch (err) {
    return { ok: false, status: 0, text: '', error: String(err && err.message ? err.message : err) }
  }
})

// 图片（助手壁纸）：渲染进程的 <img> 发不出鉴权头，这里取完转成 data URL 再回去
const imgCache = new Map()
ipcMain.handle('emyth:image', async (_e, { url, headers = {} }) => {
  if (imgCache.has(url)) return { ok: true, dataUrl: imgCache.get(url) }
  try {
    const res = await fetch(url, { headers, cache: 'no-store' })
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` }
    const type = res.headers.get('content-type') || 'image/png'
    const buf = Buffer.from(await res.arrayBuffer())
    const dataUrl = `data:${type};base64,${buf.toString('base64')}`
    imgCache.set(url, dataUrl)
    return { ok: true, dataUrl }
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) }
  }
})

// SSE：主进程读流并解析，逐事件推给渲染进程
ipcMain.handle('emyth:sse:start', async (event, { id, url, headers = {} }) => {
  const stop = () => {
    const c = sseControllers.get(id)
    if (c) {
      c.abort()
      sseControllers.delete(id)
    }
  }
  stop()
  const controller = new AbortController()
  sseControllers.set(id, controller)
  const sender = event.sender

  ;(async () => {
    try {
      const res = await fetch(url, {
        headers: { Accept: 'text/event-stream', ...headers },
        signal: controller.signal,
        cache: 'no-store',
      })
      if (!res.ok || !res.body) {
        sender.send('emyth:sse', { id, kind: 'error', status: res.status })
        return
      }
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        // 事件以空行分隔
        let sep = buf.indexOf('\n\n')
        while (sep !== -1) {
          const chunk = buf.slice(0, sep)
          buf = buf.slice(sep + 2)
          let name = 'message'
          let data = ''
          for (const line of chunk.split('\n')) {
            if (line.startsWith('event:')) name = line.slice(6).trim()
            else if (line.startsWith('data:')) data += line.slice(5).trim()
          }
          if (data) sender.send('emyth:sse', { id, kind: 'event', event: name, data })
          sep = buf.indexOf('\n\n')
        }
      }
      sender.send('emyth:sse', { id, kind: 'closed' })
    } catch (err) {
      if (!controller.signal.aborted) {
        sender.send('emyth:sse', { id, kind: 'error', status: 0 })
      }
    } finally {
      sseControllers.delete(id)
    }
  })()
  return { ok: true }
})

ipcMain.handle('emyth:sse:stop', async (_e, { id }) => {
  const c = sseControllers.get(id)
  if (c) {
    c.abort()
    sseControllers.delete(id)
  }
  return { ok: true }
})

// ——— 导入手机端备份包（离线可用）———
const sqlDir = path.dirname(require.resolve('sql.js'))

ipcMain.handle('emyth:import:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '选择手机端备份包',
    filters: [{ name: '备份包', extensions: ['zip'] }],
    properties: ['openFile'],
  })
  if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true }
  return { ok: true, path: r.filePaths[0] }
})

ipcMain.handle('emyth:import:run', async (_e, { zipPath }) => {
  try {
    const data = await importer.parseBackup(zipPath, sqlDir)
    importer.saveImport(app.getPath('userData'), data)
    console.log(`[import] ${zipPath} -> ${data.stats.conversations} 段 / ${data.stats.messages} 条`)
    return { ok: true, stats: data.stats, importedAt: data.importedAt, source: data.source }
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) }
  }
})

ipcMain.handle('emyth:import:state', async () => {
  const data = importer.loadImport(app.getPath('userData'))
  if (!data) return { exists: false }
  return { exists: true, importedAt: data.importedAt, stats: data.stats, source: data.source }
})

ipcMain.handle('emyth:import:list', async () => {
  const data = importer.loadImport(app.getPath('userData'))
  if (!data) return { items: [] }
  return {
    items: data.conversations.map((c) => ({
      id: c.id,
      assistantId: c.assistantId,
      title: c.title,
      isPinned: c.isPinned,
      createAt: c.createAt,
      updateAt: c.updateAt,
      isGenerating: false,
    })),
  }
})

ipcMain.handle('emyth:import:get', async (_e, { id }) => {
  const data = importer.loadImport(app.getPath('userData'))
  if (!data) return { ok: false, error: '还没导入数据' }
  const conv = data.conversations.find((c) => c.id === id)
  return conv ? { ok: true, conversation: conv } : { ok: false, error: '找不到这段会话' }
})

ipcMain.handle('emyth:import:clear', async () => {
  importer.clearImport(app.getPath('userData'))
  return { ok: true }
})
