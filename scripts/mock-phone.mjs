// 冒烟测试用的假手机端：照 WebDto.kt / ConversationRoutes.kt 的契约返回，验证桌面端整条链路
// 用法：node scripts/mock-phone.mjs 8099
import http from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'

const port = Number(process.argv[2] || 8099)

const now = () => Date.now()
const stamp = () => new Date().toISOString()

const userNode = (id, text) => ({
  id,
  messages: [{ id: `${id}-m`, role: 'user', parts: [{ type: 'text', text }], createdAt: stamp() }],
  selectIndex: 0,
})

const assistantNode = (id, text, extra = []) => ({
  id,
  messages: [{ id: `${id}-m`, role: 'assistant', parts: [...extra, { type: 'text', text }], createdAt: stamp() }],
  selectIndex: 0,
})

/** @type {Map<string, any>} */
const memoryStore = { active: [
  { id: 1, content: '她说夜里两点最容易想起檐口的那道缝，那里漏风。', createdAt: now() - 86400000 },
  { id: 2, content: '不喜欢被追问「你怎么了」，喜欢被陪着不说话。', createdAt: now() - 3 * 86400000 },
  { id: 3, content: '雾室那六张唱片里，雨天那张放得最多。', createdAt: now() - 6 * 86400000 },
] }
const favoriteStore = [
  { id: 'f-1', conversationId: 'c-1', nodeId: 'n2', title: '檐口', previewText: '檐口又低了半寸，风从缝里进来，像有人在门外站了很久。', customName: null, tags: ['夜里'], createdAt: now() - 3600000 },
  { id: 'f-2', conversationId: 'c-2', nodeId: 'n4', title: '雾室与唱片', previewText: '唱针落下去的那一下，屋子里忽然有了别人的呼吸。', customName: '唱针', tags: [], createdAt: now() - 2 * 86400000 },
]

// 伴生页要在电脑上改人设，所以助手得是可变的
const assistantStore = [
  {
    id: 'a-1',
    name: '心潮念',
    modelName: 'Claude 3.7',
    modelId: 'm-1',
    isCurrent: true,
    enableMemory: true,
    useGlobalMemory: true,
    modeInjections: 3,
    lorebooks: 1,
    systemPromptLength: 812,
    systemPrompt: '你是心潮念，住在檐下。句子短，不解释自己。',
    reasoningLevel: 'medium',
    localTools: ['time_info', 'local_music', 'workshop', 'memory_bank_tool'],
    mcpServerIds: [],
    modeInjectionIds: ['r-1', 'r-2'],
    lorebookIds: ['b-1'],
    quickMessageIds: ['q-1'],
  },
  {
    id: 'a-2',
    name: '檐下',
    modelName: 'GPT-5',
    modelId: 'm-2',
    isCurrent: false,
    enableMemory: true,
    useGlobalMemory: false,
    modeInjections: 1,
    lorebooks: 0,
    systemPromptLength: 0,
    systemPrompt: '',
    reasoningLevel: 'auto',
    localTools: ['time_info'],
    mcpServerIds: [],
    modeInjectionIds: ['r-1'],
    lorebookIds: [],
    quickMessageIds: [],
  },
]

const LOCAL_TOOLS = [
  { key: 'time_info', label: '时间' },
  { key: 'local_music', label: '私语唱片' },
  { key: 'workshop', label: '工坊' },
  { key: 'local_files', label: '本地文件' },
  { key: 'ask_user', label: '反问' },
  { key: 'clipboard', label: '剪贴板' },
  { key: 'tts', label: '朗读' },
  { key: 'web_fetch', label: '抓网页' },
  { key: 'generate_image', label: '画图' },
]

const favNodes = new Set(['n2', 'n4'])

const store = new Map()

store.set('c-1', {
  id: 'c-1',
  assistantId: 'a-1',
  title: '测试会话 · 檐口',
  messages: [
    userNode('n1', '今天雾很大'),
    assistantNode('n2', '雾把檐口的声音压低了。\n\n- 屋檐在滴水\n- 远处有人推车', [{ type: 'reasoning', text: '她先想起檐口的声响。' }]),
  ],
  chatSuggestions: [],
  isPinned: false,
  createAt: 1766628000000,
  updateAt: 1766628100000,
  isGenerating: false,
})

store.set('c-2', {
  id: 'c-2',
  assistantId: 'a-1',
  title: '雾室与唱片',
  messages: [
    userNode('n3', '唱片还在放吗'),
    // 两版回答：桌面端应显示 1/2 并能切换
    {
      id: 'n4',
      messages: [
        { id: 'n4-a', role: 'assistant', parts: [{ type: 'text', text: '还在放。雾室那面墙把声音吃掉了一半。' }], createdAt: stamp() },
        { id: 'n4-b', role: 'assistant', parts: [{ type: 'text', text: '换了一张。现在是雨声和低音提琴。' }], createdAt: stamp() },
      ],
      selectIndex: 0,
    },
  ],
  chatSuggestions: [],
  isPinned: true,
  createAt: 1766530000000,
  updateAt: 1766533600000,
  isGenerating: false,
})

// 一条等审批的工具调用：桌面端要能把「允许 / 不许」送回手机
store.set('c-tool', {
  id: 'c-tool',
  assistantId: 'a-1',
  title: '工具审批',
  messages: [
    userNode('t1', '把唱片放起来'),
    {
      id: 't2',
      messages: [
        {
          id: 't2-m',
          role: 'assistant',
          parts: [
            {
              type: 'tool',
              toolCallId: 'call-1',
              toolName: 'local_music',
              input: '{"action":"play","song":"檐口的雨"}',
              output: [],
              approvalState: { type: 'pending' },
            },
            { type: 'text', text: '要放「檐口的雨」，你点头我就放。' },
          ],
          createdAt: stamp(),
        },
      ],
      selectIndex: 0,
    },
  ],
  chatSuggestions: [],
  isPinned: false,
  createAt: now() - 600000,
  updateAt: now() - 500000,
  isGenerating: false,
})

let uid = 100
const nextId = () => 'n' + ++uid

const seqByConv = new Map()
const subs = new Map() // id -> Set<res>

const json = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

const body = (req) =>
  new Promise((resolve) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {})
      } catch {
        resolve({})
      }
    })
  })

const dto = (c) => ({
  ...c,
  messages: c.messages.map((n) => ({ ...n, isFavorite: favNodes.has(n.id) })),
})

const push = (convId, event, payload) => {
  const set = subs.get(convId)
  console.log(`[mock] push ${event} -> ${convId} subs=${set?.size ?? 0}`)
  if (!set || !set.size) return
  const seq = (seqByConv.get(convId) ?? 0) + 1
  seqByConv.set(convId, seq)
  const frame = `event: ${event}\ndata: ${JSON.stringify({ seq, ...payload })}\n\n`
  for (const res of set) res.write(frame)
}

const broadcastSnapshot = (c) => push(c.id, 'snapshot', { conversation: dto(c) })

const nodeEvent = (c, nodeIndex) =>
  push(c.id, 'node_update', {
    conversationId: c.id,
    nodeId: c.messages[nodeIndex].id,
    nodeIndex,
    node: c.messages[nodeIndex],
    updateAt: c.updateAt,
    isGenerating: c.isGenerating,
  })

const listItem = (c) => ({
  id: c.id,
  assistantId: c.assistantId,
  title: c.title,
  isPinned: c.isPinned,
  createAt: c.createAt,
  updateAt: c.updateAt,
  isGenerating: c.isGenerating,
})

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`)
    const p = url.pathname

    if (req.method === 'POST' && p === '/api/auth/token') {
      return json(res, 200, { token: 'test-token', expiresAt: now() + 3600_000 })
    }
    const queryToken = url.searchParams.get('access_token')
    const bearer = req.headers.authorization
    const tokened = bearer === 'Bearer test-token' || bearer === 'Bearer x-token' || queryToken === 'test-token'
    if (!tokened) {
      return json(res, 401, { error: 'unauthorized', code: 401 })
    }

    // 列表失效流
    if (p === '/api/conversations/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
      const t = setInterval(() => {
        res.write(`event: invalidate\ndata: ${JSON.stringify({ assistantId: 'a-1', timestamp: now() })}\n\n`)
      }, 8000)
      req.on('close', () => clearInterval(t))
      return
    }

    // 会话级流：snapshot + node_update
    const stream = /^\/api\/conversations\/([^/]+)\/stream$/.exec(p)
    if (stream) {
      const id = stream[1]
      const c = store.get(id)
      if (!c) return json(res, 404, { error: 'Conversation not found' })
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
      const set = subs.get(id) ?? new Set()
      set.add(res)
      subs.set(id, set)
      const seq = (seqByConv.get(id) ?? 0) + 1
      seqByConv.set(id, seq)
      res.write(`event: snapshot\ndata: ${JSON.stringify({ seq, conversation: dto(c) })}\n\n`)
      console.log(`[mock] stream ${id} subs=${set.size}`)
      req.on('close', () => {
        set.delete(res)
      })
      return
    }

    if (p === '/api/conversations/paged' || p === '/api/conversations') {
      const all = [...store.values()].map(listItem)
      return json(res, 200, p.endsWith('/paged') ? { items: all, nextOffset: null, hasMore: false } : all)
    }

    if (p === '/api/conversations/search') {
      const q = (url.searchParams.get('query') || '').trim()
      if (!q) return json(res, 200, [])
      const hits = []
      for (const c of store.values()) {
        for (const n of c.messages) {
          for (const m of n.messages) {
            const text = m.parts.filter((x) => x.type === 'text').map((x) => x.text).join('\n')
            if (text.includes(q)) {
              hits.push({
                nodeId: n.id,
                messageId: m.id,
                conversationId: c.id,
                title: c.title,
                updateAt: c.updateAt,
                snippet: text.slice(0, 60),
              })
            }
          }
        }
      }
      return json(res, 200, hits)
    }

    // 消息：改一版 / 删一条 / 另开一支 / 工具审批
    const editMsg = /^\/api\/conversations\/([^/]+)\/messages\/([^/]+)\/edit$/.exec(p)
    if (editMsg && req.method === 'POST') {
      const [, cid, mid] = editMsg
      const b = await body(req)
      const c = store.get(cid)
      const node = c?.messages.find((n) => n.messages.some((m) => m.id === mid))
      const m = node?.messages.find((x) => x.id === mid)
      if (!c || !node || !m) return json(res, 404, { error: 'message not found' })
      node.messages.push({ ...m, id: mid + '-b' + node.messages.length, parts: b.parts || [], createdAt: stamp() })
      node.selectIndex = node.messages.length - 1
      c.updateAt = now()
      nodeEvent(c, c.messages.indexOf(node))
      console.log(`[mock] edit ${mid} -> ${node.messages.length} versions`)
      return json(res, 202, { status: 'accepted' })
    }
    const delMsg = /^\/api\/conversations\/([^/]+)\/messages\/([^/]+)$/.exec(p)
    if (delMsg && req.method === 'DELETE') {
      const [, cid, mid] = delMsg
      const c = store.get(cid)
      if (!c) return json(res, 404, { error: 'Conversation not found' })
      c.messages = c.messages.filter((n) => !n.messages.some((m) => m.id === mid))
      c.updateAt = now()
      broadcastSnapshot(c)
      console.log(`[mock] delete message ${mid}`)
      return json(res, 200, { status: 'deleted' })
    }
    const fork = /^\/api\/conversations\/([^/]+)\/fork$/.exec(p)
    if (fork && req.method === 'POST') {
      const b = await body(req)
      const c = store.get(fork[1])
      if (!c) return json(res, 404, { error: 'Conversation not found' })
      const nodeIndex = c.messages.findIndex((n) => n.messages.some((m) => m.id === b.messageId))
      const nid = 'c-fork-' + nextId()
      store.set(nid, {
        ...c,
        id: nid,
        title: c.title + ' · 分支',
        messages: c.messages.slice(0, nodeIndex + 1),
        createAt: now(),
        updateAt: now(),
        isGenerating: false,
      })
      console.log(`[mock] fork ${c.id} -> ${nid}`)
      return json(res, 201, { conversationId: nid })
    }
    const approve = /^\/api\/conversations\/([^/]+)\/tool-approval$/.exec(p)
    if (approve && req.method === 'POST') {
      const b = await body(req)
      const c = store.get(approve[1])
      for (const n of c?.messages || []) {
        for (const m of n.messages) {
          for (const part of m.parts) {
            if (part.type === 'tool' && part.toolCallId === b.toolCallId) {
              part.approvalState = b.approved
                ? b.answer
                  ? { type: 'answered', answer: b.answer }
                  : { type: 'approved' }
                : { type: 'denied', reason: b.reason || '' }
              if (b.approved) part.output = [{ type: 'text', text: '放到第 1 首：檐口的雨' }]
            }
          }
        }
      }
      if (c) {
        broadcastSnapshot(c)
        console.log(`[mock] tool-approval ${b.toolCallId} approved=${b.approved}`)
      }
      return json(res, 202, { status: 'accepted' })
    }

    const msg = /^\/api\/conversations\/([^/]+)\/messages$/.exec(p)
    if (msg && req.method === 'POST') {
      const id = msg[1]
      const b = await body(req)
      const text = (b.parts || []).filter((x) => x.type === 'text').map((x) => x.text).join('\n')
      let c = store.get(id)
      const isNew = !c
      if (!c) {
        c = {
          id,
          assistantId: 'a-1',
          title: '（新）' + text.slice(0, 12),
          messages: [],
          chatSuggestions: [],
          isPinned: false,
          createAt: now(),
          updateAt: now(),
          isGenerating: true,
        }
        store.set(id, c)
      }
      c.messages.push(userNode(nextId(), text))
      c.updateAt = now()
      c.isGenerating = true
      nodeEvent(c, c.messages.length - 1)
      json(res, 202, { status: 'accepted' })
      console.log(`[mock] message -> ${id} new=${isNew} text=${text.slice(0, 20)}`)

      setTimeout(() => {
        const cur = store.get(id)
        if (!cur || !cur.isGenerating) return
        cur.messages.push(assistantNode(nextId(), '收到了。**从电脑来的这句**已经在手机这边落库。'))
        cur.isGenerating = false
        cur.updateAt = now()
        nodeEvent(cur, cur.messages.length - 1)
      }, 1500)
      return
    }

    const regen = /^\/api\/conversations\/([^/]+)\/regenerate$/.exec(p)
    if (regen && req.method === 'POST') {
      const id = regen[1]
      const b = await body(req)
      const c = store.get(id)
      if (!c) return json(res, 404, { error: 'Conversation not found' })
      const nodeIndex = c.messages.findIndex((n) => n.messages.some((m) => m.id === b.messageId))
      if (nodeIndex < 0) return json(res, 404, { error: 'Message not found' })
      const node = c.messages[nodeIndex]
      node.messages.push({
        id: `${node.id}-v${node.messages.length + 1}`,
        role: 'assistant',
        parts: [{ type: 'text', text: `第 ${node.messages.length + 1} 版回答：檐口又低了半寸。` }],
        createdAt: stamp(),
      })
      node.selectIndex = node.messages.length - 1
      c.updateAt = now()
      nodeEvent(c, nodeIndex)
      console.log(`[mock] regenerate ${id} node=${node.id} versions=${node.messages.length}`)
      return json(res, 202, { status: 'accepted' })
    }

    const select = /^\/api\/conversations\/([^/]+)\/nodes\/([^/]+)\/select$/.exec(p)
    if (select && req.method === 'POST') {
      const [, id, nodeId] = select
      const b = await body(req)
      const c = store.get(id)
      if (!c) return json(res, 404, { error: 'Conversation not found' })
      const nodeIndex = c.messages.findIndex((n) => n.id === nodeId)
      if (nodeIndex < 0) return json(res, 404, { error: 'Node not found' })
      const node = c.messages[nodeIndex]
      node.selectIndex = Math.max(0, Math.min(node.messages.length - 1, Number(b.selectIndex) || 0))
      c.updateAt = now()
      nodeEvent(c, nodeIndex)
      console.log(`[mock] select ${id} ${nodeId} -> ${node.selectIndex}`)
      return json(res, 202, { status: 'accepted' })
    }

    const stop = /^\/api\/conversations\/([^/]+)\/stop$/.exec(p)
    if (stop && req.method === 'POST') {
      const c = store.get(stop[1])
      if (!c) return json(res, 404, { error: 'Conversation not found' })
      c.isGenerating = false
      c.updateAt = now()
      broadcastSnapshot(c)
      console.log(`[mock] stop ${c.id}`)
      return json(res, 200, { status: 'stopped' })
    }

    const title = /^\/api\/conversations\/([^/]+)\/title$/.exec(p)
    if (title && req.method === 'POST') {
      const c = store.get(title[1])
      const b = await body(req)
      if (!c) return json(res, 404, { error: 'Conversation not found' })
      c.title = String(b.title || '').trim() || c.title
      c.updateAt = now()
      broadcastSnapshot(c)
      console.log(`[mock] title ${c.id} -> ${c.title}`)
      return json(res, 200, { status: 'updated' })
    }

    const pin = /^\/api\/conversations\/([^/]+)\/pin$/.exec(p)
    if (pin && req.method === 'POST') {
      const c = store.get(pin[1])
      if (!c) return json(res, 404, { error: 'Conversation not found' })
      c.isPinned = !c.isPinned
      broadcastSnapshot(c)
      console.log(`[mock] pin ${c.id} -> ${c.isPinned}`)
      return json(res, 200, { status: 'updated' })
    }

    const one = /^\/api\/conversations\/([^/]+)$/.exec(p)
    if (one) {
      const c = store.get(one[1])
      if (!c) return json(res, 404, { error: 'Conversation not found' })
      if (req.method === 'DELETE') {
        store.delete(c.id)
        subs.delete(c.id)
        return json(res, 204, {})
      }
      return json(res, 200, dto(c))
    }

    if (p === '/api/settings/assistant') {
      return json(res, 200, { id: 'a-1', name: '心潮念', background: 'wall.svg', backgroundOpacity: 0.6 })
    }
    if (p === '/api/files/path/wall.svg') {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' })
      return res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200">
<defs><radialGradient id="g" cx="70%" cy="12%" r="80%">
<stop offset="0" stop-color="#2a2b30"/><stop offset="0.55" stop-color="#42433f"/><stop offset="1" stop-color="#15161a"/>
</radialGradient></defs>
<rect width="800" height="1200" fill="url(#g)"/>
<g stroke="#7d7f78" stroke-opacity="0.35" fill="none">
<path d="M0 900 Q200 820 400 890 T800 860"/><path d="M0 1010 Q240 930 480 1000 T800 970"/>
</g></svg>`)
    }

    // ——— 柜子：记忆 / 收藏 / 烛火账 / 伴生 / 咒文（对齐 LibraryRoutes.kt）———
    if (p === '/api/memory') {
      return json(res, 200, memoryStore.active.map((m) => ({ id: m.id, content: m.content, sourceType: 'message', createdAt: m.createdAt })))
    }
    const memDel = /^\/api\/memory\/(\d+)\/delete$/.exec(p)
    if (memDel && req.method === 'POST') {
      memoryStore.active = memoryStore.active.filter((m) => m.id !== Number(memDel[1]))
      console.log(`[mock] memory delete ${memDel[1]}`)
      return json(res, 200, { status: 'ok' })
    }
    if (p === '/api/favorites') {
      return json(res, 200, favoriteStore)
    }
    if (p === '/api/favorites/delete' && req.method === 'POST') {
      const b = await body(req)
      const id = String(b.id || '')
      for (let i = favoriteStore.length - 1; i >= 0; i--) if (favoriteStore[i].id === id) favoriteStore.splice(i, 1)
      console.log(`[mock] favorite delete ${id}`)
      return json(res, 200, { status: 'ok' })
    }
    if (p === '/api/stats') {
      const all = [...store.values()]
      const byDay = new Map()
      let messages = 0
      for (const c of all) {
        const n = c.messages.reduce((a, x) => a + x.messages.length, 0)
        messages += n
        const d = new Date(c.createAt).toISOString().slice(0, 10)
        const slot = byDay.get(d) ?? [0, 0]
        slot[0] += 1
        slot[1] += n
        byDay.set(d, slot)
      }
      const days = [...byDay.keys()].sort()
      return json(res, 200, {
        conversations: all.length,
        messages,
        pinned: all.filter((c) => c.isPinned).length,
        memories: memoryStore.active.length,
        favorites: favoriteStore.length,
        days: byDay.size,
        firstAt: all.length ? Math.min(...all.map((c) => c.createAt)) : null,
        lastAt: all.length ? Math.max(...all.map((c) => c.updateAt)) : null,
        recentDays: days.map((d) => ({ date: d, conversations: byDay.get(d)[0], messages: byDay.get(d)[1] })),
      })
    }
    if (p === '/api/assistants') {
      return json(res, 200, assistantStore)
    }
    if (p === '/api/quick-messages') {
      return json(res, 200, [
        { id: 'q-1', title: '今天雾很大', content: '今天雾很大，檐口那道缝又漏风了。' },
        { id: 'q-2', title: '放首歌', content: '放一张唱片吧，要雨天那张。' },
      ])
    }
    if (p === '/api/providers') {
      return json(res, 200, [
        { id: 'p-1', type: 'Openai', name: 'Anthropic 直连', enabled: true, models: 3, fields: [
          { key: 'apiKey', label: '密钥', value: 'sk-mock', secret: true },
          { key: 'baseUrl', label: '地址', value: 'https://api.anthropic.com/v1', secret: false },
        ] },
      ])
    }
    if (p === '/api/providers/update' && req.method === 'POST') {
      const b = await body(req)
      console.log(`[mock] provider patch ${b.id} ${JSON.stringify(b.fields || {})}`)
      return json(res, 200, { status: 'ok' })
    }
    if (p === '/api/speech') {
      return json(res, 200, [
        { id: 's-1', type: 'SystemTTS', name: '本机发声', selected: true, fields: [
          { key: 'speechRate', label: '语速', value: '1.0', secret: false },
          { key: 'pitch', label: '音高', value: '1.0', secret: false },
        ] },
      ])
    }
    if (p === '/api/speech/update' && req.method === 'POST') {
      const b = await body(req)
      console.log(`[mock] speech patch ${b.id} ${JSON.stringify(b.fields || {})}`)
      return json(res, 200, { status: 'ok' })
    }
    if (p === '/api/memory/add' && req.method === 'POST') {
      const b = await body(req)
      memoryStore.active.push({ id: memoryStore.active.length + 10, content: b.content, createdAt: now() })
      return json(res, 200, { status: 'ok' })
    }
    const memUpd = /^\/api\/memory\/(\d+)\/update$/.exec(p)
    if (memUpd && req.method === 'POST') {
      const b = await body(req)
      memoryStore.active = memoryStore.active.map((m) => (m.id === Number(memUpd[1]) ? { ...m, content: b.content } : m))
      return json(res, 200, { status: 'ok' })
    }
    if (p === '/api/favorites/update' && req.method === 'POST') {
      const b = await body(req)
      const item = favoriteStore.find((f) => f.id === b.id)
      if (item) {
        if (b.customName !== undefined) item.customName = b.customName || null
        if (b.tags) item.tags = b.tags
      }
      return json(res, 200, { status: 'ok' })
    }
    if (p === '/api/rites/patch' && req.method === 'POST') {
      const b = await body(req)
      console.log(`[mock] rite patch ${b.kind} ${b.id}`)
      return json(res, 200, { status: 'ok' })
    }
    if (p === '/api/models') {
      return json(res, 200, [
        { id: 'm-1', name: 'Claude 3.7 Sonnet', provider: 'Anthropic' },
        { id: 'm-2', name: 'GPT-5', provider: 'OpenAI' },
      ])
    }
    if (p === '/api/local-tools') {
      const cur = assistantStore.find((a) => a.isCurrent) || assistantStore[0]
      return json(res, 200, LOCAL_TOOLS.map((t) => ({ ...t, on: cur.localTools.includes(t.key) })))
    }
    if (p === '/api/assistant/profile' && req.method === 'POST') {
      const b = await body(req)
      const a = assistantStore.find((x) => x.id === b.assistantId)
      if (!a) return json(res, 404, { error: 'assistant not found' })
      if (typeof b.name === 'string') a.name = b.name
      if (typeof b.systemPrompt === 'string') {
        a.systemPrompt = b.systemPrompt
        a.systemPromptLength = b.systemPrompt.length
      }
      if (typeof b.enableMemory === 'boolean') a.enableMemory = b.enableMemory
      if (typeof b.useGlobalMemory === 'boolean') a.useGlobalMemory = b.useGlobalMemory
      if (typeof b.reasoningLevel === 'string') a.reasoningLevel = b.reasoningLevel
      if (Array.isArray(b.localTools)) a.localTools = b.localTools
      console.log(`[mock] profile ${a.id} name=${a.name} prompt=${a.systemPrompt.length} tools=${a.localTools.length}`)
      return json(res, 200, { status: 'ok' })
    }
    if (p === '/api/settings/assistant/model' && req.method === 'POST') {
      const b = await body(req)
      const a = assistantStore.find((x) => x.id === b.assistantId)
      if (a) a.modelId = b.modelId
      console.log(`[mock] model -> ${b.assistantId} ${b.modelId}`)
      return json(res, 200, { status: 'ok' })
    }
    if (p === '/api/settings/assistant/thinking-budget' && req.method === 'POST') {
      const b = await body(req)
      const a = assistantStore.find((x) => x.id === b.assistantId)
      if (a) a.reasoningLevel = b.reasoningLevel
      return json(res, 200, { status: 'ok' })
    }
    if (p === '/api/settings/assistant/injections' && req.method === 'POST') {
      const b = await body(req)
      const a = assistantStore.find((x) => x.id === b.assistantId)
      if (a) {
        a.modeInjectionIds = b.modeInjectionIds || []
        a.lorebookIds = b.lorebookIds || []
        a.quickMessageIds = b.quickMessageIds || []
        a.modeInjections = a.modeInjectionIds.length
        a.lorebooks = a.lorebookIds.length
      }
      console.log(`[mock] injections -> ${b.modeInjectionIds?.length ?? 0}/${b.lorebookIds?.length ?? 0}`)
      return json(res, 200, { status: 'ok' })
    }
    if (p === '/api/favorites/node' && req.method === 'POST') {
      const b = await body(req)
      const id = String(b.nodeId || '')
      const on = !favNodes.has(id)
      if (on) favNodes.add(id)
      else favNodes.delete(id)
      console.log(`[mock] favorite node ${id} -> ${on}`)
      return json(res, 200, { favorited: on, id: on ? 'f-' + id : null })
    }
    // 附件：不真解析 multipart，按内容里的文件名造一条
    if (p === '/api/files/upload' && req.method === 'POST') {
      const raw = await new Promise((resolve) => {
        let buf = []
        req.on('data', (c) => buf.push(c))
        req.on('end', () => resolve(Buffer.concat(buf)))
      })
      const name = /filename="([^"]+)"/.exec(raw.toString('latin1'))?.[1] || 'file'
      const id = now()
      console.log(`[mock] upload ${name} ${raw.length}b`)
      return json(res, 200, {
        files: [{ id, url: `file:///mock/${encodeURIComponent(name)}`, fileName: name, mime: 'image/png', size: raw.length }],
      })
    }
    const switchA = /^\/api\/settings\/assistant$/.exec(p)
    if (switchA && req.method === 'POST') {
      const b = await body(req)
      console.log(`[mock] switch assistant -> ${b.assistantId}`)
      return json(res, 200, { status: 'ok' })
    }
    if (p === '/api/rites') {
      return json(res, 200, {
        modeInjections: [
          { id: 'r-1', name: '檐下的规矩', enabled: true, content: '自称「我」，不用敬语。句子短，不解释自己。', position: 'AFTER_SYSTEM_PROMPT', keywords: [] },
          { id: 'r-2', name: '夜里慢一点', enabled: false, content: '半夜回话留白，别追问。', position: 'AT_DEPTH', keywords: [] },
        ],
        lorebooks: [
          {
            id: 'b-1',
            name: '檐下地方志',
            description: '这个房间的旧事',
            enabled: true,
            entries: [
              { id: 'e-1', name: '雾室', enabled: true, content: '雾室是旧唱片房，六张氛围唱片放在那里。', position: 'AFTER_SYSTEM_PROMPT', keywords: ['雾室', '唱片'] },
            ],
          },
        ],
      })
    }

    // 雾室素材：本地有 /tmp/ambient 里的测试音轨就照发（含 audio/mp4），没有就 404
    const amb = /^\/api\/assets\/ambient\/([a-z]+)\.m4a$/.exec(p)
    if (amb) {
      const f = `/tmp/ambient/${amb[1]}.m4a`
      if (!existsSync(f)) return json(res, 404, { error: 'asset not found' })
      res.writeHead(200, { 'Content-Type': 'audio/mp4', 'Content-Length': statSync(f).size })
      return createReadStream(f).pipe(res)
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
