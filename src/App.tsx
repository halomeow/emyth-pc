import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  authHeaders,
  deleteConversation,
  fetchToken,
  getConversation,
  listConversations,
  normalizeBase,
  probe,
  sendText,
  watchInvalidate,
  xinchaoDrives,
  xinchaoNow,
  offline,
} from './api'
import type { Conn, Conversation, ConversationListItem, Drive, ImportStats, Now } from './types'
import { Markdown } from './md'
import { parsePair } from './pairing'

type Saved = {
  phoneBase: string
  password: string
  xBase: string
  xToken: string
}

const STORE_KEY = 'emyth-pc.settings.v1'

function loadSaved(): Saved {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (raw) return { phoneBase: '', password: '', xBase: 'http://127.0.0.1:18110', xToken: '', ...JSON.parse(raw) }
  } catch {
    /* 忽略坏数据 */
  }
  return { phoneBase: '', password: '', xBase: 'http://127.0.0.1:18110', xToken: '' }
}

function rel(ts: number) {
  const d = Date.now() - ts
  const m = Math.floor(d / 60000)
  if (m < 1) return '刚刚'
  if (m < 60) return `${m} 分钟`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} 小时`
  const day = Math.floor(h / 24)
  if (day < 30) return `${day} 天`
  return new Date(ts).toLocaleDateString('zh-CN')
}

function initialSaved(): Saved {
  const base = loadSaved()
  const boot = window.emyth?.boot
  if (boot?.phoneBase) {
    return {
      phoneBase: boot.phoneBase,
      password: boot.password || base.password,
      xBase: boot.xBase || base.xBase,
      xToken: boot.xToken || base.xToken,
    }
  }
  return base
}

export default function App() {
  const [saved, setSaved] = useState<Saved>(initialSaved)
  const [conn, setConn] = useState<Conn | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [items, setItems] = useState<ConversationListItem[]>([])
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState<string | null>(null)
  const [conv, setConv] = useState<Conversation | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [live, setLive] = useState<'open' | 'closed' | 'error' | 'idle'>('idle')
  const [now, setNow] = useState<Now | null>(null)
  const [drives, setDrives] = useState<Drive[]>([])
  const pollRef = useRef<number | null>(null)
  const [mode, setMode] = useState<'live' | 'offline'>('live')
  const [fresh, setFresh] = useState<string | null>(null)
  const modeRef = useRef<'live' | 'offline'>('live')
  const [imported, setImported] = useState<{ importedAt: number; stats: ImportStats; source: string } | null>(null)
  const [importBusy, setImportBusy] = useState(false)
  const [pairCode, setPairCode] = useState('')

  const persist = useCallback((next: Saved) => {
    setSaved(next)
    localStorage.setItem(STORE_KEY, JSON.stringify(next))
  }, [])

  const connectAt = useCallback(
    async (s: Saved, rawBase: string) => {
      const base = normalizeBase(rawBase)
      if (!base) {
        setNote('先填手机地址，例如 192.168.1.23:8080')
        return false
      }
      setBusy(true)
      setNote('正在连接…')
      const token = await fetchToken(base, s.password)
      const c: Conn = { base, token }
      const p = await probe(c)
      setBusy(false)
      if (!p.ok) {
        setNote(`${base}：${p.note}`)
        setConn(null)
        return false
      }
      setConn(c)
      setNote(p.note)
      const page = await listConversations(c)
      setItems(page.items)
      console.log(`[emyth] connected ${base} conversations=${page.items.length}`)
      const first = page.items[0]
      if (first) {
        setActiveId(first.id)
      }
      return true
    },
    [],
  )

  const connect = useCallback((s: Saved) => connectAt(s, s.phoneBase), [connectAt])

  // 粘贴连接码：逐个地址试，第一个通的就用它，并把口令存进设置
  const pairIn = useRef('')
  const [pairNote, setPairNote] = useState('')
  const connectByCode = useCallback(
    async (code: string) => {
      const r = parsePair(code)
      if (!r.ok) {
        setPairNote(r.error)
        return false
      }
      setPairNote(`连接码有效，${r.name ? `${r.name} · ` : ''}有效期到 ${new Date(r.expiresAt).toLocaleTimeString('zh-CN')}`)
      const next: Saved = { ...saved, password: r.password }
      persist(next)
      for (const endpoint of r.endpoints) {
        const done = await connectAt(next, endpoint)
        if (done) {
          if (modeRef.current === 'offline') {
            modeRef.current = 'live'
            setMode('live')
          }
          setPairNote(`已连上 ${endpoint}`)
          return true
        }
      }
      setPairNote('连接码有效，但每个地址都连不上：确认同一 WiFi、手机端 Web 服务器在运行')
      return false
    },
    [saved, persist, connectAt],
  )

  // 首次进入：先读有没有导入过手机备份；没有手机地址时直接进离线
  useEffect(() => {
    const bootPair = window.emyth?.boot?.pair
    void (async () => {
      const st = await offline.state()
      if (st.exists && st.stats && st.importedAt) {
        setImported({ importedAt: st.importedAt, stats: st.stats, source: st.source ?? '' })
        if (!saved.phoneBase && !bootPair) {
          modeRef.current = 'offline'
          setMode('offline')
          const r = await offline.list()
          setItems(r.items)
          setActiveId(r.items[0]?.id ?? null)
        }
      }
      if (bootPair) {
        setPairCode(bootPair)
        void connectByCode(bootPair)
        return
      }
      if (saved.phoneBase) void connect(saved)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 导入手机端备份包（zip：settings.json + rikka_hub.db）
  const runImport = useCallback(async () => {
    const p = await offline.pick()
    if (!p.ok || !p.path) return
    setImportBusy(true)
    const r = await offline.run(p.path)
    setImportBusy(false)
    if (!r.ok) {
      setNote(r.error ?? '导入失败')
      return
    }
    const st = await offline.state()
    if (st.exists && st.stats && st.importedAt) {
      setImported({ importedAt: st.importedAt, stats: st.stats, source: st.source ?? '' })
    }
    modeRef.current = 'offline'
    setMode('offline')
    const list = await offline.list()
    setItems(list.items)
    setActiveId(list.items[0]?.id ?? null)
    setConv(null)
    setNote(`已导入 ${r.stats?.conversations ?? 0} 段 / ${r.stats?.messages ?? 0} 条消息`)
    console.log(`[emyth] imported conv=${r.stats?.conversations} msg=${r.stats?.messages}`)
  }, [])

  const refreshList = useCallback(
    async (q = query) => {
      if (modeRef.current === 'offline') {
        const r = await offline.list()
        const kw = q.trim()
        setItems(kw ? r.items.filter((i) => (i.title || '').includes(kw)) : r.items)
        return
      }
      if (!conn) return
      try {
        const page = await listConversations(conn, 0, 30, q)
        setItems(page.items)
      } catch {
        /* 列表刷新失败不打扰 */
      }
    },
    [conn, query],
  )

  const switchMode = useCallback(
    async (m: 'live' | 'offline') => {
      if (m === 'offline' && !imported) return
      modeRef.current = m
      setMode(m)
      setConv(null)
      if (m === 'offline') {
        const r = await offline.list()
        setItems(r.items)
        setActiveId(r.items[0]?.id ?? null)
      } else {
        setActiveId(null)
        if (conn) await refreshList()
      }
    },
    [conn, imported, refreshList],
  )

  // 列表失效信号：手机端每次会话内容变化都会推 invalidate
  useEffect(() => {
    if (!conn) return
    const off = watchInvalidate(
      conn,
      () => {
        void refreshList()
      },
      (s) => setLive(s),
    )
    return off
  }, [conn, refreshList])

  const loadConv = useCallback(
    async (id: string) => {
      if (modeRef.current === 'offline') {
        const r = await offline.get(id)
        setConv(r.ok && r.conversation ? r.conversation : null)
        if (r.ok && r.conversation) {
          console.log(`[emyth] offline conv ${r.conversation.id} nodes=${r.conversation.messages.length}`)
        }
        return
      }
      if (!conn) return
      try {
        const c = await getConversation(conn, id)
        setConv(c)
        console.log(`[emyth] conv ${c.id} nodes=${c.messages.length}`)
      } catch {
        setConv(null)
      }
    },
    [conn],
  )

  useEffect(() => {
    if (activeId) void loadConv(activeId)
    else setConv(null)
  }, [activeId, loadConv])

  // 发送后：手机在算，轮询直到 isGenerating 落回 false
  const pollUntilDone = useCallback(
    (id: string) => {
      if (pollRef.current) window.clearInterval(pollRef.current)
      let ticks = 0
      pollRef.current = window.setInterval(async () => {
        ticks++
        if (!conn) return
        const c = await getConversation(conn, id).catch(() => null)
        if (c) {
          setConv(c)
          if (!c.isGenerating) {
            window.clearInterval(pollRef.current!)
            pollRef.current = null
            setSending(false)
          }
        }
        if (ticks > 120) {
          window.clearInterval(pollRef.current!)
          pollRef.current = null
          setSending(false)
        }
      }, 1200)
    },
    [conn],
  )

  useEffect(() => () => {
    if (pollRef.current) window.clearInterval(pollRef.current)
  }, [])

  // 电脑上开新对话：本地先铸一个 uuid，第一条消息 POST 到 /api/conversations/{uuid}/messages，
  // 手机端 initializeConversation 会用它现建一条会话（ChatService.kt:396-405）——所以电脑聊的
  // 天然就在手机那份真源里，不需要导出、不需要合并。
  const startNew = useCallback(() => {
    if (!conn || modeRef.current === 'offline') return
    const id = crypto.randomUUID()
    setFresh(id)
    setActiveId(id)
    setConv(null)
    setDraft('')
  }, [conn])

  const doSend = useCallback(async () => {
    if (!conn || !activeId || !draft.trim() || sending) return
    const text = draft.trim()
    setDraft('')
    setSending(true)
    const wasFresh = fresh === activeId
    const ok = await sendText(conn, activeId, text)
    if (!ok) {
      setSending(false)
      setNote('发送被拒：检查连接或令牌')
      return
    }
    if (wasFresh) setFresh(null)
    pollUntilDone(activeId)
    if (wasFresh) window.setTimeout(() => void refreshList(), 1600)
  }, [conn, activeId, draft, sending, pollUntilDone, fresh, refreshList])

  // 心潮：独立服务，单独地址与令牌
  const pullXinchao = useCallback(async () => {
    if (!saved.xBase || !saved.xToken) return
    const [n, d] = await Promise.all([xinchaoNow(saved.xBase, saved.xToken), xinchaoDrives(saved.xBase, saved.xToken)])
    console.log(`[emyth] xinchao now=${n ? 'ok' : 'fail'} drives=${d.length}`)
    if (n) setNow(n)
    if (d.length) setDrives(d)
  }, [saved.xBase, saved.xToken])

  useEffect(() => {
    if (!conn) return
    void pullXinchao()
    const t = window.setInterval(() => void pullXinchao(), 30000)
    return () => window.clearInterval(t)
  }, [conn, pullXinchao])

  const rows = useMemo(() => {
    if (!conv) return []
    return conv.messages
      .map((node) => {
        const msg = node.messages[node.selectIndex] ?? node.messages[node.messages.length - 1]
        return msg ? { nodeId: node.id, msg } : null
      })
      .filter(Boolean) as { nodeId: string; msg: Conversation['messages'][number]['messages'][number] }[]
  }, [conv])

  if (!conn && mode === 'live') {
    return (
      <div className="connect">
        <div className="connect-card">
          <div className="wordmark">Emyth</div>
          <div className="tagline">桌面端不复制数据，只连你自己的手机。</div>
          <label className="field">
            <span>连接码（手机端「Web 服务器 → 连接电脑」里复制的 emyth://pair/… ）</span>
            <input
              value={pairCode}
              placeholder="emyth://pair/v1/…"
              onChange={(e) => setPairCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void connectByCode(pairCode)
              }}
            />
          </label>
          <button className="primary" disabled={busy || !pairCode.trim()} onClick={() => void connectByCode(pairCode)}>
            {busy ? '连接中…' : '用连接码连接'}
          </button>
          {pairNote ? <div className="hint">{pairNote}</div> : null}
          <div className="split">或者手动填写</div>
          <label className="field">
            <span>手机地址</span>
            <input
              value={saved.phoneBase}
              placeholder="192.168.1.23:8080"
              onChange={(e) => persist({ ...saved, phoneBase: e.target.value })}
            />
          </label>
          <label className="field">
            <span>访问密码（手机端开了 JWT 才需要）</span>
            <input
              type="password"
              value={saved.password}
              placeholder="留空表示未设密码"
              onChange={(e) => persist({ ...saved, password: e.target.value })}
            />
          </label>
          <label className="field">
            <span>心潮地址</span>
            <input
              value={saved.xBase}
              placeholder="http://192.168.1.23:18110"
              onChange={(e) => persist({ ...saved, xBase: e.target.value })}
            />
          </label>
          <label className="field">
            <span>心潮令牌</span>
            <input
              value={saved.xToken}
              placeholder="与服务端 SERVICE_TOKEN 相同"
              onChange={(e) => persist({ ...saved, xToken: e.target.value })}
            />
          </label>
          <button className="ghost" disabled={busy} onClick={() => void connect(saved)}>
            {busy ? '连接中…' : '手动连接'}
          </button>
          {note ? <div className="hint">{note}</div> : null}
          {offline.available() ? (
            <div className="alt">
              <div className="alt-title">手机不在线？从备份里看</div>
              <div className="alt-sub">
                手机端「设置 → 备份」导出包含数据库的 zip，这里直接读里面的 rikka_hub.db。
              </div>
              <div className="alt-row">
                <button className="ghost" disabled={importBusy} onClick={() => void runImport()}>
                  {importBusy ? '导入中…' : imported ? '换一个备份包' : '选备份包'}
                </button>
                {imported ? (
                  <button className="ghost" onClick={() => void switchMode('offline')}>
                    只看备份 · {imported.stats.conversations} 段
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
          <div className="foot">
            手机端需打开「Web 服务器」；两端同一局域网。健康、浮窗、灵动岛、语音这些 Android 专属能力不在桌面端。
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="shell">
      <aside className="side">
        <div className="side-head">
          <span className="wordmark small">Emyth</span>
          <span className={`dot ${mode === 'offline' ? 'closed' : live}`} title={mode === 'offline' ? '离线' : live} />
        </div>
        <input
          className="search"
          value={query}
          placeholder="搜索标题"
          onChange={(e) => {
            setQuery(e.target.value)
            void refreshList(e.target.value)
          }}
        />
        {mode === 'live' ? (
          <button className="new-chat" onClick={startNew}>
            ＋ 新对话
          </button>
        ) : null}
        <div className="list">
          {items.map((it) => (
            <button
              key={it.id}
              className={`row ${it.id === activeId ? 'on' : ''}`}
              onClick={() => {
                setFresh(null)
                setActiveId(it.id)
              }}
            >
              <span className="row-title">{it.title || '未命名'}</span>
              <span className="row-meta">
                {it.isGenerating ? '正在写…' : rel(it.updateAt)}
                {it.isPinned ? ' · 钉' : ''}
              </span>
            </button>
          ))}
          {!items.length ? (
            <div className="empty">{mode === 'offline' ? '这份备份里没有会话' : '还没有会话，点上面「新对话」'}</div>
          ) : null}
        </div>
        {note && !note.startsWith('已连上') ? <div className="hint side-note">{note}</div> : null}
        <div className="side-foot">
          <button
            className="ghost"
            onClick={() => {
              setConn(null)
              setNote('')
            }}
          >
            连接设置
          </button>
          {offline.available() ? (
            <button className="ghost" disabled={importBusy} onClick={() => void runImport()}>
              {importBusy ? '导入中…' : '导入数据'}
            </button>
          ) : null}
          {activeId && mode === 'live' ? (
            <button
              className="ghost"
              onClick={async () => {
                if (!conn) return
                if (!window.confirm('删除这段会话？手机端会一起删。')) return
                await deleteConversation(conn, activeId)
                setActiveId(null)
                setConv(null)
                void refreshList()
              }}
            >
              删除
            </button>
          ) : null}
        </div>
      </aside>

      <main className="main">
        {conv || (fresh && fresh === activeId) ? (
          <>
            <header className="chat-head">
              <div className="title">{conv?.title || (fresh ? '新对话' : '未命名')}</div>
              <div className="sub">
                {conv?.isGenerating ? '正在生成' : `${rows.length} 段`} ·{' '}
                {mode === 'offline' ? '备份快照 · 只读' : '手机端计算'}
              </div>
            </header>
            <div className="thread">
              {rows.map(({ nodeId, msg }) => (
                <article key={nodeId} className={`msg ${msg.role}`}>
                  <div className="who">{msg.role === 'user' ? '你' : msg.role === 'assistant' ? '她' : msg.role}</div>
                  <div className="body">
                    {msg.parts.map((p, i) => {
                      if (p.type === 'text') return <Markdown key={i} text={String(p.text ?? '')} />
                      if (p.type === 'image' && p.url)
                        return <img key={i} className="part-img" src={String(p.url)} alt="" />
                      if (p.type === 'reasoning')
                        return (
                          <details key={i} className="reason">
                            <summary>她的思考</summary>
                            <Markdown text={String((p as { text?: string }).text ?? '')} />
                          </details>
                        )
                      return null
                    })}
                  </div>
                </article>
              ))}
            </div>
            <div className="composer">
              <textarea
                value={draft}
                disabled={mode === 'offline' || !activeId}
                placeholder={
                  mode === 'offline'
                    ? '备份快照只读 —— 连上手机才能接着聊'
                    : activeId
                      ? '写点什么…（Enter 发送，Shift+Enter 换行）'
                      : '先点左边「新对话」'
                }
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void doSend()
                  }
                }}
              />
              <button
                className="primary"
                disabled={mode === 'offline' || sending || !draft.trim()}
                onClick={() => void doSend()}
              >
                {sending ? '等她说…' : '寄出'}
              </button>
            </div>
          </>
        ) : (
          <div className="blank">
            <div className="blank-word">选一段会话</div>
            <div className="blank-sub">左边列表就是手机上的那些，电脑新开的也会写回去</div>
            {mode === 'live' ? (
              <button className="ghost blank-new" onClick={startNew}>
                ＋ 新对话
              </button>
            ) : null}
          </div>
        )}
      </main>

      {mode === 'live' ? (
        <aside className="river">
          <div className="river-head">心潮</div>
        {now ? (
          <div className="now">{now.text}</div>
        ) : (
          <div className="river-empty">连不上心潮，检查地址与令牌</div>
        )}
        <div className="drives">
          {drives.map((d) => (
            <div className="drive" key={d.key}>
              <div className="drive-top">
                <span className="drive-name">{d.name}</span>
                <span className="drive-lv">{Math.round((d.level ?? 0) * 100)}</span>
              </div>
              <div className="bar">
                <div
                  className={`fill ${d.satisfied ? 'sat' : ''}`}
                  style={{ width: `${Math.min(100, Math.max(0, (d.level ?? 0) * 100))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
        </aside>
      ) : null}
    </div>
  )
}
