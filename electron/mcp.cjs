// 电脑这边开一个小小的 MCP 服务器，只放「私语唱片」几件工具。
// 手机上的 AI 通过 MCP（流式 HTTP / JSON-RPC）连过来，就能点电脑硬盘上的歌。
// 之所以不做成反向通道：手机是唯一的 AI 运行时，pc 只是它的一个工具端，用 MCP 是最省事的既有协议。
const http = require('node:http')
const os = require('node:os')

const PROTOCOL = '2024-11-05'

function lanAddress() {
  const list = os.networkInterfaces()
  const all = []
  for (const key of Object.keys(list)) {
    for (const item of list[key] || []) {
      if (item.family === 'IPv4' && !item.internal) all.push(item.address)
    }
  }
  // 家里路由给的通常是 192.168 / 10 / 172.16–31；169.254 那种自动地址手机连不上，排最后
  const rank = (ip) =>
    ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : ip.startsWith('169.254.') ? 9 : 3
  all.sort((a, b) => rank(a) - rank(b))
  return all[0] || '127.0.0.1'
}

const TOOLS = [
  {
    name: 'pc_music_list',
    description: '列出这台电脑本地曲库里的歌（电脑上「私语唱片」里的那些）。',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'pc_music_play',
    description: '让这台电脑播放本地曲库的一首歌；给 title 就按名字找（包含即可），给 id 就精确放。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '歌名或其中一段' },
        id: { type: 'string', description: '曲目 id（pc_music_list 返回的那个）' },
      },
      required: [],
    },
  },
  { name: 'pc_music_pause', description: '暂停电脑上正在放的那首。', inputSchema: { type: 'object', properties: {} } },
  { name: 'pc_music_stop', description: '停掉电脑上的播放，并清空当前曲目。', inputSchema: { type: 'object', properties: {} } },
]

function start({ port, token, getTracks, onCommand, log = console.log }) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${port}`)
    if (url.pathname !== '/mcp') {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ error: 'not found', hint: 'MCP 端点在 /mcp' }))
    }
    if (req.method === 'GET') {
      // 有些客户端先 GET 探活
      res.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST' })
      return res.end(JSON.stringify({ error: 'use POST' }))
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    const auth = req.headers.authorization || ''
    const alt = req.headers['x-silvermint-token']
    const ok = auth === `Bearer ${token}` || alt === token
    if (!ok) {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message: '令牌不对' } }))
    }

    let raw = ''
    for await (const chunk of req) raw += chunk
    let msg
    try {
      msg = JSON.parse(raw || '{}')
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }))
    }

    const reply = (body, code = 200) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(body))
    }

    // 通知不需要回话
    if (typeof msg.method === 'string' && msg.method.startsWith('notifications/')) {
      res.writeHead(202).end()
      return
    }

    const id = msg.id ?? null
    const method = msg.method
    if (method === 'initialize') {
      log('[mcp] initialize')
      return reply({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: PROTOCOL,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'silvermint-pc-music', version: '1.0.0' },
        },
      })
    }
    if (method === 'ping') return reply({ jsonrpc: '2.0', id, result: {} })
    if (method === 'tools/list') {
      return reply({ jsonrpc: '2.0', id, result: { tools: TOOLS } })
    }
    if (method === 'tools/call') {
      const name = msg.params?.name
      const args = msg.params?.arguments || {}
      const tracks = getTracks().map((t) => ({ id: t.id, title: t.title, missing: t.missing }))
      const say = (text) => reply({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } })
      const fail = (text) => reply({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError: true } })
      try {
        if (name === 'pc_music_list') {
          if (!tracks.length) return say('电脑的曲库还是空的。')
          const lines = tracks.map((t, i) => `${i + 1}. ${t.title}${t.missing ? '（文件已经不在了）' : ''} · ${t.id}`)
          return say(`电脑本地曲库 ${tracks.length} 首：\n${lines.join('\n')}`)
        }
        if (name === 'pc_music_play') {
          let pick = null
          if (args.id) pick = tracks.find((t) => t.id === args.id) || null
          if (!pick && args.title) {
            const q = String(args.title).trim().toLowerCase()
            pick =
              tracks.find((t) => t.title.toLowerCase() === q) ||
              tracks.find((t) => t.title.toLowerCase().includes(q)) ||
              null
          }
          if (!pick && !args.title && !args.id && tracks.length) pick = tracks.find((t) => !t.missing) || null
          if (!pick) return fail(`曲库里没有这首${args.title ? `「${args.title}」` : ''}。`)
          if (pick.missing) return fail(`「${pick.title}」的文件已经不在了。`)
          onCommand({ kind: 'play', id: pick.id, title: pick.title })
          log(`[mcp] play ${pick.title}`)
          return say(`已让电脑放《${pick.title}》。`)
        }
        if (name === 'pc_music_pause') {
          onCommand({ kind: 'pause' })
          return say('电脑上的播放已暂停。')
        }
        if (name === 'pc_music_stop') {
          onCommand({ kind: 'stop' })
          return say('电脑上的播放已停下。')
        }
        return fail(`没有这件工具：${name}`)
      } catch (e) {
        return fail(String(e))
      }
    }
    return reply({ jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method}` } })
  })

  return new Promise((resolve) => {
    server.on('error', (e) => resolve({ ok: false, error: String(e) }))
    server.listen(port, '0.0.0.0', () => {
      log(`[mcp] listening 0.0.0.0:${port}`)
      resolve({ ok: true, server, port })
    })
  })
}

module.exports = { start, lanAddress }
