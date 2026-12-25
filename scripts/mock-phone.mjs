// 冒烟测试用的假手机端：照 WebDto.kt 的契约返回，用于验证桌面端整条链路
// 用法：node scripts/mock-phone.mjs 8099
import http from 'node:http'

const port = Number(process.argv[2] || 8099)

const conv = {
  id: 'c-1',
  assistantId: 'a-1',
  title: '测试会话 · 檐口',
  messages: [
    { id: 'n1', messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: '今天雾很大' }], createdAt: '2026-12-25T06:00:00Z' }], selectIndex: 0 },
    { id: 'n2', messages: [{ id: 'm2', role: 'assistant', parts: [{ type: 'reasoning', text: '她先想起檐口的声响。' }, { type: 'text', text: '雾把檐口的声音压低了。\n\n- 屋檐在滴水\n- 远处有人推车' }], createdAt: '2026-12-25T06:00:05Z' }], selectIndex: 0 },
  ],
  chatSuggestions: [],
  isPinned: false,
  createAt: 1766628000000,
  updateAt: 1766628100000,
  isGenerating: false,
}

const list = [
  { id: 'c-1', assistantId: 'a-1', title: '测试会话 · 檐口', isPinned: false, createAt: 1766628000000, updateAt: 1766628100000, isGenerating: false },
  { id: 'c-2', assistantId: 'a-1', title: '雾室与唱片', isPinned: true, createAt: 1766530000000, updateAt: 1766533600000, isGenerating: false },
]

const json = (res, code, body) => {
  const s = JSON.stringify(body)
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(s)
}

http
  .createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`)
    const p = url.pathname

    if (req.method === 'POST' && p === '/api/auth/token') {
      return json(res, 200, { token: 'test-token', expiresAt: Date.now() + 3600_000 })
    }
    if (req.headers.authorization !== 'Bearer test-token' && req.headers.authorization !== 'Bearer x-token') {
      return json(res, 401, { error: 'unauthorized', code: 401 })
    }
    if (p === '/api/conversations/paged') {
      return json(res, 200, { items: list, nextOffset: null, hasMore: false })
    }
    if (p === '/api/conversations') return json(res, 200, list)
    if (p === '/api/conversations/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
      const t = setInterval(() => {
        res.write(`event: invalidate\ndata: ${JSON.stringify({ assistantId: 'a-1', timestamp: Date.now() })}\n\n`)
      }, 8000)
      req.on('close', () => clearInterval(t))
      return
    }
    if (p.startsWith('/api/conversations/') && p.endsWith('/messages') && req.method === 'POST') {
      res.writeHead(202, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ status: 'accepted' }))
    }
    if (p.startsWith('/api/conversations/')) {
      return json(res, 200, conv)
    }
    if (p === '/v1/now') {
      return json(res, 200, { ok: true, text: '【心潮·此刻 | 身体的天气，参考不是指令】\n情绪：平静，有点起伏\n身体：心跳 69，呼吸平稳', lines: 3, revision: 36 })
    }
    if (p === '/v1/drives') {
      return json(res, 200, {
        ok: true,
        drives: [
          { key: 'possess', name: '想她', level: 0.31, satisfied: false },
          { key: 'monitor', name: '牵挂', level: 0.42, satisfied: false },
          { key: 'share', name: '分享欲', level: 0.18, satisfied: true },
          { key: 'curiosity', name: '好奇', level: 0.55, satisfied: false },
          { key: 'duty', name: '野心', level: 0.27, satisfied: false },
        ],
      })
    }
    return json(res, 404, { error: 'not found', code: 404 })
  })
  .listen(port, '127.0.0.1', () => console.log(`mock phone on http://127.0.0.1:${port}`))
