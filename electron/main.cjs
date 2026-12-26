// Silvermint 桌面版主进程：所有网络请求走这里，避开浏览器跨域限制
// （手机端内置 Ktor API 没有开 CORS，渲染进程直接 fetch 会被拦）
const { app, BrowserWindow, ipcMain, dialog, session, protocol } = require('electron')
const { spawn } = require('node:child_process')
const path = require('path')
const fs = require('fs')
const { Readable } = require('node:stream')
const importer = require('./importer.cjs')
const mcp = require('./mcp.cjs')

// 私语唱片：歌都在你自己的硬盘上，这里只记「哪首在哪」和标题。
// 音频本体用 silkmedia:// 协议流回渲染进程（支持 Range，进度条才拖得动）。
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'silkmedia',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true },
  },
])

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
  registerMediaProtocol()
  createWindow()
  void startMcp()
  setupUpdates()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  for (const c of sseControllers.values()) c.abort()
  if (process.platform !== 'darwin') app.quit()
})

// ——— 私语唱片：本地曲库 + 流媒体协议 ———

const AUDIO_EXT = ['mp3', 'm4a', 'flac', 'wav', 'ogg', 'opus', 'aac', 'ape', 'wma']
const MIME = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  flac: 'audio/flac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  aac: 'audio/aac',
  ape: 'audio/x-ape',
  wma: 'audio/x-ms-wma',
}

function musicFile() {
  return path.join(app.getPath('userData'), 'silvermint-music.json')
}

function loadMusic() {
  try {
    const raw = JSON.parse(fs.readFileSync(musicFile(), 'utf8'))
    if (Array.isArray(raw.tracks)) return { tracks: raw.tracks }
  } catch {
    /* 第一次打开，没有库 */
  }
  return { tracks: [] }
}

function saveMusic(store) {
  fs.writeFileSync(musicFile(), JSON.stringify({ version: 1, tracks: store.tracks }, null, 2))
}

function titleOf(file) {
  return path.basename(file, path.extname(file))
}

function addPaths(store, paths) {
  let added = 0
  for (const p of paths) {
    const ext = path.extname(p).replace('.', '').toLowerCase()
    if (!AUDIO_EXT.includes(ext)) continue
    if (store.tracks.some((t) => t.path === p)) continue
    store.tracks.push({
      id: require('node:crypto').randomUUID(),
      path: p,
      title: titleOf(p),
      ext,
      addedAt: Date.now(),
    })
    added += 1
  }
  return added
}

function walkAudio(dir, out, depth = 0) {
  if (depth > 4 || out.length > 4000) return
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) walkAudio(full, out, depth + 1)
    else if (AUDIO_EXT.includes(path.extname(e.name).replace('.', '').toLowerCase())) out.push(full)
  }
}

ipcMain.handle('silk:music:list', async () => {
  const store = loadMusic()
  // 顺手标出已经不在了的歌（文件被挪走/删掉）
  const tracks = store.tracks.map((t) => ({ ...t, missing: !fs.existsSync(t.path) }))
  return { ok: true, tracks }
})

ipcMain.handle('silk:music:add', async (_e, { mode = 'files' } = {}) => {
  const store = loadMusic()
  const owner = BrowserWindow.getFocusedWindow() ?? win
  const picked = await dialog.showOpenDialog(owner ?? undefined, {
    title: mode === 'folder' ? '选一个装着歌的文件夹' : '选几首歌',
    properties: mode === 'folder' ? ['openDirectory'] : ['openFile', 'multiSelections'],
    filters: mode === 'folder' ? undefined : [{ name: '音频', extensions: AUDIO_EXT }],
  })
  if (picked.canceled || !picked.filePaths.length) return { ok: true, added: 0, tracks: store.tracks }
  const paths = []
  for (const p of picked.filePaths) {
    if (mode === 'folder') walkAudio(p, paths)
    else paths.push(p)
  }
  const added = addPaths(store, paths)
  saveMusic(store)
  console.log(`[music] +${added} 首（${mode}）`)
  return { ok: true, added, tracks: store.tracks }
})

// 直接给路径加歌（拖拽 / 冒烟测试用，也留给以后的「从命令行加」）
ipcMain.handle('silk:music:addPaths', async (_e, { paths = [] } = {}) => {
  const store = loadMusic()
  const added = addPaths(store, paths)
  saveMusic(store)
  return { ok: true, added, tracks: store.tracks }
})

ipcMain.handle('silk:music:remove', async (_e, { id }) => {
  const store = loadMusic()
  store.tracks = store.tracks.filter((t) => t.id !== id)
  saveMusic(store)
  return { ok: true, tracks: store.tracks }
})

ipcMain.handle('silk:music:rename', async (_e, { id, title }) => {
  const store = loadMusic()
  for (const t of store.tracks) {
    if (t.id === id) t.title = String(title || '').trim() || titleOf(t.path)
  }
  saveMusic(store)
  return { ok: true, tracks: store.tracks }
})

function mediaPath(request) {
  // silkmedia://local/<base64url(绝对路径)>
  const u = new URL(request.url)
  const key = u.pathname.replace(/^\/+/, '')
  try {
    return Buffer.from(key, 'base64url').toString('utf8')
  } catch {
    return ''
  }
}

function registerMediaProtocol() {
  protocol.handle('silkmedia', (request) => {
    const file = mediaPath(request)
    if (!file || !fs.existsSync(file)) return new Response('not found', { status: 404 })
    let stat
    try {
      stat = fs.statSync(file)
    } catch {
      return new Response('not readable', { status: 403 })
    }
    const type = MIME[path.extname(file).replace('.', '').toLowerCase()] || 'application/octet-stream'
    const range = request.headers.get('range')
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range)
      if (m) {
        const start = m[1] ? Number(m[1]) : 0
        const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1
        if (start <= end) {
          const stream = fs.createReadStream(file, { start, end })
          return new Response(Readable.toWeb(stream), {
            status: 206,
            headers: {
              'Content-Type': type,
              'Content-Length': String(end - start + 1),
              'Content-Range': `bytes ${start}-${end}/${stat.size}`,
              'Accept-Ranges': 'bytes',
            },
          })
        }
      }
    }
    return new Response(Readable.toWeb(fs.createReadStream(file)), {
      status: 200,
      headers: { 'Content-Type': type, 'Content-Length': String(stat.size), 'Accept-Ranges': 'bytes' },
    })
  })
}

// ——— 语音输入：借 Windows 自带的听写（SAPI / System.Speech），不往外发音频 ———
// Electron 里 webkitSpeechRecognition 不可用，所以走系统那套：听一段、回一句文字。
// 中文听写要有中文语音包（设置 → 时间和语言 → 语音）；没装会说听不出。
const DICTATE_PS = `
Add-Type -AssemblyName System.Speech
$r = New-Object System.Speech.Recognition.SpeechRecognitionEngine
try { $r.SetInputToDefaultAudioDevice() } catch { Write-Output "__NOMIC__"; exit 0 }
$r.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
$r.InitialSilenceTimeout = [TimeSpan]::FromSeconds(4)
$r.BabbleTimeout = [TimeSpan]::FromSeconds(4)
$r.EndSilenceTimeout = [TimeSpan]::FromSeconds(1.2)
$res = $r.Recognize([TimeSpan]::FromSeconds([int]$env:SM_DICTATE_SECONDS))
if ($res -ne $null) { Write-Output $res.Text }
`

ipcMain.handle('silk:dictate', async (_e, { seconds = 8 } = {}) => {
  if (process.platform !== 'win32') {
    return { ok: false, error: '语音输入用的是 Windows 自带听写，这台机器不是 Windows' }
  }
  const b64 = Buffer.from(DICTATE_PS, 'utf8').toString('base64')
  return await new Promise((resolve) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', b64], {
      env: { ...process.env, SM_DICTATE_SECONDS: String(Math.max(3, Math.min(30, Number(seconds) || 8))) },
      windowsHide: true,
    })
    let out = ''
    const timer = setTimeout(() => {
      try {
        ps.kill()
      } catch {
        /* 已经退了 */
      }
    }, (Math.max(3, Math.min(30, Number(seconds) || 8)) + 8) * 1000)
    ps.stdout.on('data', (d) => (out += d.toString()))
    ps.stderr.on('data', (d) => (out += d.toString()))
    ps.on('error', (e) => {
      clearTimeout(timer)
      resolve({ ok: false, error: `叫不动 PowerShell：${e}` })
    })
    ps.on('close', () => {
      clearTimeout(timer)
      const text = out.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).join('')
      if (text.includes('__NOMIC__')) return resolve({ ok: false, error: '没听到麦克风：确认它接着、没被别的应用占着' })
      if (!text) return resolve({ ok: true, text: '' })
      if (/exception|error|失败/i.test(text) && text.length > 120) {
        return resolve({ ok: false, error: '听写出错：检查系统是否装了中文语音包' })
      }
      resolve({ ok: true, text })
    })
  })
})

// ——— 电脑这侧的 MCP：把本地曲库挂成手机 AI 能调的工具 ———
const mcpState = { running: false, port: 0, token: '', url: '', error: '' }

function mcpFile() {
  return path.join(app.getPath('userData'), 'silvermint-mcp.json')
}

function loadMcpToken() {
  try {
    const raw = JSON.parse(fs.readFileSync(mcpFile(), 'utf8'))
    if (raw.token) return raw.token
  } catch {
    /* 第一次，造一个 */
  }
  const token = require('node:crypto').randomBytes(16).toString('hex')
  try {
    fs.writeFileSync(mcpFile(), JSON.stringify({ token }, null, 2))
  } catch {
    /* 写不了就只活这一次 */
  }
  return token
}

async function startMcp() {
  mcpState.token = loadMcpToken()
  const base = Number(process.env.SILVERMINT_MCP_PORT || 18080)
  for (let i = 0; i < 8; i++) {
    const port = base + i
    const r = await mcp.start({
      port,
      token: mcpState.token,
      getTracks: () => {
        const store = loadMusic()
        return store.tracks.map((t) => ({ ...t, missing: !fs.existsSync(t.path) }))
      },
      onCommand: (cmd) => {
        if (win && !win.isDestroyed()) win.webContents.send('silk:music:cmd', cmd)
      },
    })
    if (r.ok) {
      mcpState.running = true
      mcpState.port = port
      mcpState.error = ''
      const host = mcp.lanAddress()
      mcpState.url = `http://${host}:${port}/mcp`
      mcpState.ip = host
      console.log(`[mcp] 手机那边填这个：${mcpState.url}`)
      return
    }
    mcpState.error = r.error || ''
  }
  mcpState.running = false
  console.log(`[mcp] 起不来：${mcpState.error}`)
}

ipcMain.handle('silk:mcp:info', async () => ({
  running: mcpState.running,
  port: mcpState.port,
  url: mcpState.url,
  ip: mcpState.ip || mcp.lanAddress(),
  token: mcpState.token,
  error: mcpState.error,
}))

// ——— 增量更新：只在装好的包里、且配了更新地址时才动 ———
// 私有仓直接拉 latest.yml 要鉴权，所以走「自己指定一个 generic 源」：
// 把 electron-builder 出的 latest.yml / .exe / .blockmap 放到能被匿名读的地方，
// 用 SILVERMINT_UPDATE_URL 指过去。没配就不检查，开发时也不会弹。
function setupUpdates() {
  const feed = process.env.SILVERMINT_UPDATE_URL
  if (!app.isPackaged || !feed) return
  try {
    const { autoUpdater } = require('electron-updater')
    autoUpdater.setFeedURL({ provider: 'generic', url: feed })
    autoUpdater.autoDownload = true
    autoUpdater.on('error', (e) => console.log('[update] ' + e))
    autoUpdater.on('update-downloaded', async (info) => {
      const r = await dialog.showMessageBox({
        type: 'info',
        message: `Silvermint ${info.version} 已经下好了`,
        detail: '只下了变过的那几块，重启就换成新版。',
        buttons: ['现在重启', '下次再说'],
        defaultId: 0,
        cancelId: 1,
      })
      if (r.response === 0) autoUpdater.quitAndInstall()
    })
    autoUpdater.checkForUpdates().catch((e) => console.log('[update] ' + e))
  } catch (e) {
    console.log('[update] 没装上 electron-updater：' + e)
  }
}

/** 给渲染进程用的 silkmedia URL（preload 里也拼一份，主进程这份留给日志/调试） */
function mediaUrl(file) {
  return `silkmedia://local/${Buffer.from(file, 'utf8').toString('base64url')}`
}

// 单次请求：GET / POST，明文返回，状态码透传给渲染进程
ipcMain.handle('emyth:request', async (_e, { url, method = 'GET', headers = {}, body = null, timeout = 15000 }) => {
  try {
    // 连接探测没超时的话，地址不可达时会干等几十秒才报"连不上"，看着就像在传数据
    const res = await fetch(url, {
      method,
      headers,
      body: body ?? undefined,
      cache: 'no-store',
      redirect: 'follow',
      signal: AbortSignal.timeout(Math.max(1500, Math.min(120000, timeout))),
    })
    const text = await res.text()
    return { ok: true, status: res.status, text }
  } catch (err) {
    const msg = String(err && err.message ? err.message : err)
    const friendly = /timeout|aborted/i.test(msg) ? `超时 ${Math.round(timeout / 1000)} 秒没应答` : msg
    return { ok: false, status: 0, text: '', error: friendly }
  }
})

// 附件：弹文件框、读盘、multipart 发给手机。手机那份才是真源，
// 回来只带 id / url / 名字，电脑不另存一份。
const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.zip': 'application/zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
}

ipcMain.handle('silk:attach', async (_e, { base, token, paths = null }) => {
  try {
    let picked = paths
    if (!picked) {
      const r = await dialog.showOpenDialog(win, {
        title: '选要发过去的文件',
        properties: ['openFile', 'multiSelections'],
      })
      if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true }
      picked = r.filePaths
    }

    const form = new FormData()
    const previews = {}
    for (const filePath of picked) {
      const buf = await fs.promises.readFile(filePath)
      const name = path.basename(filePath)
      const mime = MIME_BY_EXT[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
      form.append('file', new Blob([buf], { type: mime }), name)
      if (mime.startsWith('image/') && buf.length < 6 * 1024 * 1024) {
        previews[name] = `data:${mime};base64,${buf.toString('base64')}`
      }
    }

    const res = await fetch(`${base}/api/files/upload`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    })
    const text = await res.text()
    if (res.status !== 200) return { ok: false, error: `HTTP ${res.status} ${text.slice(0, 120)}` }
    const json = JSON.parse(text)
    return { ok: true, files: json.files || [], previews }
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) }
  }
})

// 导出：把渲染进程拼好的 markdown 落到你选的路径
ipcMain.handle('silk:saveText', async (_e, { defaultName, text }) => {
  try {
    const r = await dialog.showSaveDialog(win, {
      title: '导出到',
      defaultPath: defaultName,
      filters: [
        { name: 'Markdown', extensions: ['md'] },
        { name: '纯文本', extensions: ['txt'] },
      ],
    })
    if (r.canceled || !r.filePath) return { ok: false, canceled: true }
    await fs.promises.writeFile(r.filePath, text, 'utf8')
    return { ok: true, path: r.filePath }
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) }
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
