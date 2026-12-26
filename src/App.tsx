import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  authHeaders,
  deleteConversation,
  fetchToken,
  getAssistant,
  loadBackground,
  getConversation,
  listConversations,
  normalizeBase,
  probe,
  regenerateAt,
  renameConversation,
  searchMessages,
  selectNode,
  sendText,
  stopGeneration,
  pinConversation,
  watchConversation,
  watchInvalidate,
  xinchaoDrives,
  xinchaoNow,
  offline,
} from './api'
import type { Conn, Conversation, ConversationListItem, Drive, ImportStats, Now } from './types'
import type { AssistantInfo, MessageHit } from './api'
import { Markdown } from './md'
import { parsePair } from './pairing'
import { Home } from './Home'
import { MemoryPage } from './pages/Memory'
import { LedgerPage } from './pages/Ledger'
import { CompanionPage } from './pages/Companion'
import { FavoritePage } from './pages/Favorite'
import { MusicPage } from './pages/Music'
import { RitePage } from './pages/Rite'
import { TidePage } from './pages/Tide'
import { Scan } from './Scan'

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
  // 失效流断线后每隔几秒重新挂一次，靠它把「断开」自己修回来
  const [liveNonce, setLiveNonce] = useState(0)
  const [now, setNow] = useState<Now | null>(null)
  const [drives, setDrives] = useState<Drive[]>([])
  const [mode, setMode] = useState<'live' | 'offline'>('live')
  const [fresh, setFresh] = useState<string | null>(null)
  const [streamNonce, setStreamNonce] = useState(0)
  const [view, setView] = useState<
    'home' | 'chat' | 'memory' | 'ledger' | 'companion' | 'favorite' | 'music' | 'rite' | 'tide'
  >('home')
  const searchRef = useRef<HTMLInputElement | null>(null)
  const modeRef = useRef<'live' | 'offline'>('live')
  const [assistant, setAssistant] = useState<AssistantInfo | null>(null)
  const [wallpaper, setWallpaper] = useState<string | null>(null)
  const [imported, setImported] = useState<{ importedAt: number; stats: ImportStats; source: string } | null>(null)
  const [importBusy, setImportBusy] = useState(false)
  const [pairCode, setPairCode] = useState('')
  const [scanning, setScanning] = useState(false)
  const [searchMode, setSearchMode] = useState<'title' | 'body'>('title')
  const [hits, setHits] = useState<MessageHit[]>([])
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')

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

  // 列表失效信号：手机端每次会话内容变化都会推 invalidate。
  // 断了就自己重来：手机可能锁屏、切网、或者在重启 Web 服务，
  // 不能因为一条流断了就让桌面端一直显示「断开」。
  useEffect(() => {
    if (!conn || mode !== 'live') return
    let retry: number | null = null
    const off = watchInvalidate(
      conn,
      () => {
        void refreshList()
      },
      (s) => {
        setLive(s)
        if (s === 'closed' || s === 'error') {
          if (retry) window.clearTimeout(retry)
          retry = window.setTimeout(() => setLiveNonce((n) => n + 1), 4000)
        }
      },
    )
    return () => {
      if (retry) window.clearTimeout(retry)
      off()
    }
  }, [conn, refreshList, mode, liveNonce])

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

  // 从正文搜索结果点进来：滚到那条消息
  useEffect(() => {
    const id = pendingNode.current
    if (!conv || !id) return
    pendingNode.current = null
    const el = document.querySelector(`[data-node="${id}"]`)
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [conv])

  // 当前会话挂一条 SSE：手机端推 snapshot / node_update / error（ConversationRoutes.kt:330+）
  useEffect(() => {
    // 新对话在手机端落库前没有这个 id，先不订阅（否则手机端回 404，订阅直接断掉）
    if (!conn || modeRef.current === 'offline' || !activeId || fresh === activeId) return
    const off = watchConversation(
      conn,
      activeId,
      (e) => {
        if (e.type === 'snapshot') {
          setConv(e.conversation)
          setSending(e.conversation.isGenerating)
        } else if (e.type === 'node_update') {
          setConv((prev) => {
            if (!prev || prev.id !== activeId) return prev
            const nodes = prev.messages.slice()
            const at = nodes.findIndex((n) => n.id === e.nodeId)
            if (at >= 0) nodes[at] = e.node
            else if (e.nodeIndex >= 0 && e.nodeIndex < nodes.length) nodes[e.nodeIndex] = e.node
            else nodes.push(e.node)
            return { ...prev, messages: nodes, updateAt: e.updateAt, isGenerating: e.isGenerating }
          })
          setSending(e.isGenerating)
        } else {
          setNote(`生成出错：${e.message}`)
          setSending(false)
        }
      },
      (st) => {
        if (st === 'error') setLive('error')
        else if (st === 'closed') setLive('closed')
      },
    )
    return off
  }, [conn, activeId, fresh, streamNonce])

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
    if (wasFresh) {
      // 手机端已落库：解掉"新对话"标记，重新挂上会话流（拿 snapshot 补回整条会话）
      setFresh(null)
      setStreamNonce((n) => n + 1)
      window.setTimeout(() => void refreshList(), 1200)
    }
  }, [conn, activeId, draft, sending, fresh, refreshList])

  const pendingNode = useRef<string | null>(null)
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const runSearch = useCallback(
    async (q: string) => {
      if (!conn) return
      const kw = q.trim()
      if (!kw) {
        setHits([])
        return
      }
      try {
        const r = await searchMessages(conn, kw)
        setHits(r.slice(0, 40))
      } catch {
        setHits([])
      }
    },
    [conn],
  )

  const stopNow = useCallback(async () => {
    if (!conn || !activeId) return
    await stopGeneration(conn, activeId)
  }, [conn, activeId])

  const againAt = useCallback(
    async (messageId: string) => {
      if (!conn || !activeId) return
      const ok = await regenerateAt(conn, activeId, messageId)
      if (!ok) setNote('重新生成被拒')
      else {
        setSending(true)
        setNote('')
      }
    },
    [conn, activeId],
  )

  const beginTitle = useCallback(() => {
    setTitleDraft(conv?.title || '')
    setEditingTitle(true)
  }, [conv?.title])

  const commitTitle = useCallback(async () => {
    const id = conv?.id
    const title = titleDraft.trim()
    setEditingTitle(false)
    if (!conn || !id || !title || title === conv?.title) return
    const ok = await renameConversation(conn, id, title)
    if (!ok) return setNote('改名被拒')
    setConv((prev) => (prev ? { ...prev, title } : prev))
    void refreshList()
  }, [conn, conv?.id, conv?.title, titleDraft, refreshList])

  const togglePin = useCallback(async () => {
    if (!conn || !conv?.id) return
    const ok = await pinConversation(conn, conv.id)
    if (!ok) return setNote('置顶被拒')
    setConv((prev) => (prev ? { ...prev, isPinned: !prev.isPinned } : prev))
    void refreshList()
  }, [conn, conv?.id, refreshList])

  const pickBranch = useCallback(
    async (nodeId: string, index: number) => {
      if (!conn || !activeId) return
      await selectNode(conn, activeId, nodeId, index)
    },
    [conn, activeId],
  )

  // 心潮：独立服务，单独地址与令牌
  const pullXinchao = useCallback(async () => {
    if (!saved.xBase || !saved.xToken) return
    const [n, d] = await Promise.all([xinchaoNow(saved.xBase, saved.xToken), xinchaoDrives(saved.xBase, saved.xToken)])
    console.log(`[emyth] xinchao now=${n ? 'ok' : 'fail'} drives=${d.length}`)
    if (n) setNow(n)
    if (d.length) setDrives(d)
  }, [saved.xBase, saved.xToken])

  // 助手（名字 / 壁纸）：换人说话以后要重新拉一次，壁纸跟着换
  const loadAssistant = useCallback(async (target: Conn | null) => {
    if (!target) {
      setAssistant(null)
      setWallpaper(null)
      return
    }
    try {
      const a = await getAssistant(target)
      setAssistant(a)
      setWallpaper(await loadBackground(target, a))
    } catch {
      setAssistant(null)
      setWallpaper(null)
    }
  }, [])

  useEffect(() => {
    if (!conn || mode !== 'live') return
    void loadAssistant(conn)
  }, [conn, mode, loadAssistant])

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
        return msg ? { node, msg } : null
      })
      .filter(Boolean) as { node: Conversation['messages'][number]; msg: Conversation['messages'][number]['messages'][number] }[]
  }, [conv])

  if (!conn && mode === 'live') {
    return (
      <div className="connect">
        {scanning ? (
          <Scan
            onClose={() => setScanning(false)}
            onCode={(code) => {
              setScanning(false)
              setPairCode(code)
              void connectByCode(code)
            }}
          />
        ) : null}
        <div className="connect-card">
          <div className="wordmark">Silvermint</div>
          <div className="tagline">桌面端不复制数据，只连你自己的手机。</div>
          <label className="field">
            <span>连接码（手机端「Web 服务器 → 连接电脑」里复制的那段 silvermint://pair/… ）</span>
            <input
              value={pairCode}
              placeholder="silvermint://pair/v1/… 或 emyth://pair/v1/…"
              onChange={(e) => setPairCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void connectByCode(pairCode)
              }}
            />
          </label>
          <div className="pair-actions">
            <button className="primary" disabled={busy || !pairCode.trim()} onClick={() => void connectByCode(pairCode)}>
              {busy ? '连接中…' : '用连接码连接'}
            </button>
            <button className="ghost" onClick={() => setScanning(true)}>
              扫一扫
            </button>
          </div>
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

  const wallAlpha = assistant ? Math.min(0.42, Math.max(0.1, assistant.backgroundOpacity * 0.42)) : 0

  if (view !== 'home' && view !== 'chat') {
    const common = {
      conn: mode === 'live' ? conn : null,
      offline: mode === 'offline',
      onBack: () => setView('home'),
      wallpaper: wallpaper,
      wallOpacity: wallAlpha,
    }
    const liveConn = mode === 'live' ? conn : null
    if (view === 'memory') return <MemoryPage {...common} />
    if (view === 'ledger') return <LedgerPage {...common} />
    if (view === 'favorite')
      return (
        <FavoritePage
          {...common}
          onOpen={(conversationId, nodeId) => {
            pendingNode.current = nodeId
            setFresh(null)
            setActiveId(conversationId)
            setView('chat')
          }}
        />
      )
    if (view === 'companion')
      return (
        <CompanionPage
          {...common}
          onSwitched={() => {
            void loadAssistant(liveConn)
          }}
        />
      )
    if (view === 'music') return <MusicPage {...common} />
    if (view === 'rite') return <RitePage {...common} />
    if (view === 'tide')
      return (
        <TidePage
          {...common}
          xBase={saved.xBase}
          xToken={saved.xToken}
          onOpenSettings={() => {
            setConn(null)
            setNote('')
          }}
        />
      )
  }

  if (view === 'home') {
    return (
      <Home
        mode={mode}
        live={live}
        count={items.length}
        note={note}
        imported={imported ? imported.stats.conversations : null}
        importBusy={importBusy}
        offlineReady={offline.available()}
        assistantName={assistant?.name ?? ''}
        onEnterChat={() => {
          const last = items[0]
          if (last) {
            setFresh(null)
            setActiveId(last.id)
            setView('chat')
          } else {
            startNew()
            setView('chat')
          }
        }}
        onNew={() => {
          startNew()
          setView('chat')
        }}
        onConnect={() => {
          setConn(null)
          setNote('')
        }}
        onImport={() => void runImport()}
        onSearch={() => {
          setView('chat')
          window.setTimeout(() => searchRef.current?.focus(), 60)
        }}
        onTile={(key) => {
          if (key === 'pact') {
            setConn(null)
            setNote('')
            return
          }
          setView(key as 'memory' | 'ledger' | 'companion' | 'favorite' | 'music' | 'rite' | 'tide')
        }}
        wallpaper={wallpaper}
        wallOpacity={wallAlpha}
      />
    )
  }

  return (
    <div className={`shell${wallpaper && mode === 'live' ? ' has-wp' : ''}`}>
      {wallpaper && mode === 'live' ? (
        <div className="wp" style={{ backgroundImage: `url("${wallpaper}")`, opacity: wallAlpha }} />
      ) : null}
      <aside className="side">
        <div className="side-head">
          <button className="wordmark small wordmark-key" onClick={() => setView('home')} title="回主页">
            Silvermint
          </button>
          <span className={`dot ${mode === 'offline' ? 'closed' : live}`} title={mode === 'offline' ? '离线' : live} />
        </div>
        <input
          ref={searchRef}
          className="search"
          value={query}
          placeholder={searchMode === 'title' ? '搜索标题' : '搜索正文'}
          onChange={(e) => {
            setQuery(e.target.value)
            if (searchMode === 'title') {
              void refreshList(e.target.value)
            } else if (searchTimer.current) {
              clearTimeout(searchTimer.current)
            }
            if (searchMode === 'body') {
              searchTimer.current = setTimeout(() => void runSearch(e.target.value), 260)
            }
          }}
        />
        <div className="search-modes">
          <button
            className={`mode ${searchMode === 'title' ? 'on' : ''}`}
            onClick={() => setSearchMode('title')}
          >
            标题
          </button>
          <button
            className={`mode ${searchMode === 'body' ? 'on' : ''}`}
            onClick={() => {
              setSearchMode('body')
              void runSearch(query)
            }}
          >
            正文
          </button>
        </div>
        {mode === 'live' ? (
          <button className="new-chat" onClick={() => {
            startNew()
            setView('chat')
          }}>
            ＋ 新对话
          </button>
        ) : null}
        <div className="list">
          {searchMode === 'body'
            ? hits.map((h) => (
                <button
                  key={`${h.conversationId}-${h.messageId}`}
                  className={`row hit ${h.conversationId === activeId ? 'on' : ''}`}
                  onClick={() => {
                    pendingNode.current = h.nodeId
                    setActiveId(h.conversationId)
                    setView('chat')
                  }}
                >
                  <span className="row-title">{h.title || '未命名'}</span>
                  <span className="row-meta">{rel(h.updateAt)}</span>
                  <span className="hit-snippet">{h.snippet}</span>
                </button>
              ))
            : items.map((it) => (
            <button
              key={it.id}
              className={`row ${it.id === activeId ? 'on' : ''}`}
              onClick={() => {
                setFresh(null)
                setActiveId(it.id)
                setView('chat')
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
          <button className="ghost" onClick={() => setView('home')}>
            回主页
          </button>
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
              <div className="head-row">
                {editingTitle ? (
                  <input
                    className="title-input"
                    autoFocus
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onBlur={() => void commitTitle()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitTitle()
                      if (e.key === 'Escape') setEditingTitle(false)
                    }}
                  />
                ) : (
                  <div className="title" onDoubleClick={() => mode === 'live' && beginTitle()}>
                    {conv?.title || (fresh ? '新对话' : '未命名')}
                  </div>
                )}
                {conv && mode === 'live' ? (
                  <div className="head-keys">
                    <button className="ghost" onClick={beginTitle}>
                      改名
                    </button>
                    <button className="ghost" onClick={() => void togglePin()}>
                      {conv.isPinned ? '取消置顶' : '置顶'}
                    </button>
                  </div>
                ) : null}
              </div>
              <div className="sub">
                {conv?.isGenerating ? '正在生成' : `${rows.length} 段`} ·{' '}
                {mode === 'offline' ? '备份快照 · 只读' : `手机端计算${assistant?.name ? ` · ${assistant.name}` : ''}`}
              </div>
            </header>
            <div className="thread">
              {rows.map(({ node, msg }, rowIndex) => (
                <article key={node.id} data-node={node.id} className={`msg ${msg.role}`}>
                  <div className="who">
                    {msg.role === 'user' ? '你' : msg.role === 'assistant' ? '她' : msg.role}
                    {node.messages.length > 1 ? (
                      <span className="branches">
                        <button
                          className="branch-key"
                          disabled={mode !== 'live' || node.selectIndex <= 0}
                          onClick={() => void pickBranch(node.id, node.selectIndex - 1)}
                        >
                          ‹
                        </button>
                        <span className="branch-num">
                          {node.selectIndex + 1}/{node.messages.length}
                        </span>
                        <button
                          className="branch-key"
                          disabled={mode !== 'live' || node.selectIndex >= node.messages.length - 1}
                          onClick={() => void pickBranch(node.id, node.selectIndex + 1)}
                        >
                          ›
                        </button>
                      </span>
                    ) : null}
                  </div>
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
                    {mode === 'live' && msg.role === 'assistant' && rowIndex === rows.length - 1 && !conv?.isGenerating ? (
                      <button className="again" onClick={() => void againAt(msg.id)}>
                        再来一次
                      </button>
                    ) : null}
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
              {sending ? (
                <button className="ghost stop" onClick={() => void stopNow()}>
                  停下
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={mode === 'offline' || !draft.trim()}
                  onClick={() => void doSend()}
                >
                  寄出
                </button>
              )}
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
