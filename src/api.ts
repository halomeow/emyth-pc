import type {
  AssistantSummary,
  Conn,
  Conversation,
  ConversationListItem,
  Drive,
  FavoriteItem,
  ImportStats,
  MemoryItem,
  Now,
  Paged,
  Part,
  Rites,
  Stats,
  ChatModel,
  LocalTool,
  UploadedFile,
  QuickMessage,
  Provider,
  SpeechProvider,
} from './types'

type Req = {
  url: string
  method?: string
  headers?: Record<string, string>
  body?: string | null
  timeout?: number
}
type Res = { ok: boolean; status: number; text: string; error?: string }

declare global {
  interface Window {
    emyth?: {
      boot?: { phoneBase: string; password: string; xBase: string; xToken: string; pair?: string }
      request: (p: Req) => Promise<Res>
      importData?: {
        pick: () => Promise<{ ok: boolean; canceled?: boolean; path?: string }>
        run: (p: { zipPath: string }) => Promise<{ ok: boolean; stats?: ImportStats; error?: string; source?: string }>
        state: () => Promise<{ exists: boolean; importedAt?: number; stats?: ImportStats; source?: string }>
        list: () => Promise<{ items: ConversationListItem[] }>
        get: (p: { id: string }) => Promise<{ ok: boolean; conversation?: Conversation; error?: string }>
        clear: () => Promise<{ ok: boolean }>
      }
      image: (p: { url: string; headers?: Record<string, string> }) => Promise<{ ok: boolean; dataUrl?: string; error?: string }>
      sseStart: (p: { id: string; url: string; headers?: Record<string, string> }) => Promise<{ ok: boolean }>
      sseStop: (p: { id: string }) => Promise<{ ok: boolean }>
      onSse: (h: (m: { id: string; kind: string; event?: string; data?: string; status?: number }) => void) => () => void
    }
  }
}

// 浏览器直连只在开发时兜底；正式桌面端一律走主进程，绕开手机 API 没有 CORS 的问题
async function raw(req: Req): Promise<Res> {
  if (window.emyth) return window.emyth.request(req)
  try {
    const r = await fetch(req.url, {
      method: req.method ?? 'GET',
      headers: req.headers,
      body: req.body ?? undefined,
    })
    return { ok: true, status: r.status, text: await r.text() }
  } catch (e) {
    return { ok: false, status: 0, text: '', error: String(e) }
  }
}

export function normalizeBase(input: string): string {
  const t = input.trim()
  if (!t) return ''
  const withScheme = /^http(s)?:\/\//i.test(t) ? t : `http://${t}`
  return withScheme.replace(/\/+$/, '')
}

export function authHeaders(token: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/** 用访问密码换 JWT；服务端没开 JWT 时返回 null 表示"无令牌可用但也许能直连" */
export async function fetchToken(base: string, password: string): Promise<string | null> {
  if (!password.trim()) return null
  const r = await raw({
    url: `${base}/api/auth/token`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
    timeout: 5000,
  })
  if (r.status !== 200) return null
  try {
    const j = JSON.parse(r.text) as { token?: string }
    return j.token ?? null
  } catch {
    return null
  }
}

async function getJson<T>(conn: Conn, path: string): Promise<T> {
  const r = await raw({ url: `${conn.base}${path}`, headers: authHeaders(conn.token) })
  if (r.status !== 200) throw new Error(`HTTP ${r.status} ${path}`)
  return JSON.parse(r.text) as T
}

export async function probe(conn: Conn): Promise<{ ok: boolean; note: string }> {
  const r = await raw({ url: `${conn.base}/api/conversations`, headers: authHeaders(conn.token), timeout: 5000 })
  if (r.status === 200) return { ok: true, note: '已连上手机端' }
  if (r.status === 401) return { ok: false, note: '令牌被拒：检查访问密码 / JWT 开关' }
  if (r.status === 0) return { ok: false, note: `连不上（${r.error ?? '无应答'}）：确认同一局域网、手机 Web 服务器已开启` }
  return { ok: false, note: `服务返回 ${r.status}` }
}

/** 当前助手：名字、壁纸（相对 filesDir）、透明度。壁纸走 /api/files/path/<相对路径> */
export type AssistantInfo = {
  id: string
  name: string
  background: string | null
  backgroundOpacity: number
}

export function getAssistant(conn: Conn) {
  return getJson<AssistantInfo>(conn, '/api/settings/assistant')
}

/** 把助手壁纸拼成可直接加载的 URL（已是 http 开头就原样返回） */
export function backgroundUrl(conn: Conn, info: AssistantInfo | null): string | null {
  const bg = info?.background?.trim()
  if (!bg) return null
  if (/^https?:\/\//i.test(bg)) return bg
  return `${conn.base}/api/files/path/${bg.split('/').map(encodeURIComponent).join('/')}`
}

/** 取壁纸：鉴权头在 <img> 上加不了，走主进程转 data URL */
export async function loadBackground(conn: Conn, info: AssistantInfo | null): Promise<string | null> {
  const url = backgroundUrl(conn, info)
  if (!url) return null
  if (!window.emyth) return url
  const r = await window.emyth.image({ url, headers: authHeaders(conn.token) })
  return r.ok && r.dataUrl ? r.dataUrl : null
}

export function listConversations(conn: Conn, offset = 0, limit = 30, query = '') {
  const q = new URLSearchParams({ offset: String(offset), limit: String(limit) })
  if (query.trim()) q.set('query', query.trim())
  return getJson<Paged<ConversationListItem>>(conn, `/api/conversations/paged?${q}`)
}

export function getConversation(conn: Conn, id: string) {
  return getJson<Conversation>(conn, `/api/conversations/${id}`)
}

export async function sendParts(conn: Conn, id: string, parts: Part[]): Promise<boolean> {
  const r = await raw({
    url: `${conn.base}/api/conversations/${id}/messages`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(conn.token) },
    body: JSON.stringify({ parts }),
  })
  return r.status === 202 || r.status === 200
}

export const sendText = (conn: Conn, id: string, text: string) =>
  sendParts(conn, id, [{ type: 'text', text }])

export async function deleteConversation(conn: Conn, id: string): Promise<boolean> {
  const r = await raw({
    url: `${conn.base}/api/conversations/${id}`,
    method: 'DELETE',
    headers: authHeaders(conn.token),
  })
  return r.status === 204 || r.status === 200
}

/** SSE：会话列表失效信号。事件名是 invalidate（ConversationRoutes.kt:159） */
export function watchInvalidate(
  conn: Conn,
  onEvent: () => void,
  onState: (s: 'open' | 'closed' | 'error') => void,
): () => void {
  const id = `invalidate-${Math.random().toString(36).slice(2)}`
  if (window.emyth) {
    const off = window.emyth.onSse((m) => {
      if (m.id !== id) return
      if (m.kind === 'event' && m.event === 'invalidate') onEvent()
      else if (m.kind === 'closed') onState('closed')
      else if (m.kind === 'error') onState('error')
    })
    window.emyth.sseStart({ id, url: `${conn.base}/api/conversations/stream`, headers: authHeaders(conn.token) })
    onState('open')
    return () => {
      off()
      window.emyth?.sseStop({ id })
    }
  }
  onState('error')
  return () => {}
}

// ——— 会话级实时流 ———

/** 手机端 `/api/conversations/{id}/stream` 的三种事件（ConversationRoutes.kt:330-410） */
export type ConvStreamEvent =
  | { type: 'snapshot'; seq: number; conversation: Conversation }
  | {
      type: 'node_update'
      seq: number
      nodeId: string
      nodeIndex: number
      node: Conversation['messages'][number]
      updateAt: number
      isGenerating: boolean
    }
  | { type: 'error'; message: string }

export function watchConversation(
  conn: Conn,
  id: string,
  onEvent: (e: ConvStreamEvent) => void,
  onState: (s: 'open' | 'closed' | 'error') => void,
): () => void {
  const sid = `conv-${id.slice(0, 8)}-${Math.random().toString(36).slice(2)}`
  if (!window.emyth) {
    onState('error')
    return () => {}
  }
  const off = window.emyth.onSse((m) => {
    if (m.id !== sid) return
    if (m.kind === 'closed') return onState('closed')
    if (m.kind === 'error') return onState('error')
    if (m.kind !== 'event' || !m.data) return
    let payload: unknown
    try {
      payload = JSON.parse(m.data)
    } catch {
      return
    }
    if (m.event === 'snapshot') {
      const p = payload as { seq: number; conversation: Conversation }
      if (p?.conversation?.id === id) onEvent({ type: 'snapshot', seq: p.seq, conversation: p.conversation })
    } else if (m.event === 'node_update') {
      onEvent({ type: 'node_update', ...(payload as Omit<Extract<ConvStreamEvent, { type: 'node_update' }>, 'type'>) })
    } else if (m.event === 'error') {
      const p = payload as { message?: string }
      onEvent({ type: 'error', message: p?.message ?? '生成出错' })
    }
  })
  window.emyth.sseStart({ id: sid, url: `${conn.base}/api/conversations/${id}/stream`, headers: authHeaders(conn.token) })
  onState('open')
  return () => {
    off()
    window.emyth?.sseStop({ id: sid })
  }
}

async function postAction(conn: Conn, path: string, body?: unknown, okCodes = [200, 202]): Promise<boolean> {
  const r = await raw({
    url: `${conn.base}${path}`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(conn.token) },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return okCodes.includes(r.status)
}

export const stopGeneration = (conn: Conn, id: string) => postAction(conn, `/api/conversations/${id}/stop`)
export const regenerateAt = (conn: Conn, id: string, messageId: string) =>
  postAction(conn, `/api/conversations/${id}/regenerate`, { messageId })
export const selectNode = (conn: Conn, id: string, nodeId: string, selectIndex: number) =>
  postAction(conn, `/api/conversations/${id}/nodes/${nodeId}/select`, { selectIndex })
export const renameConversation = (conn: Conn, id: string, title: string) =>
  postAction(conn, `/api/conversations/${id}/title`, { title })
export const pinConversation = (conn: Conn, id: string) => postAction(conn, `/api/conversations/${id}/pin`)

export type MessageHit = {
  nodeId: string
  messageId: string
  conversationId: string
  title: string
  updateAt: number
  snippet: string
}

export function searchMessages(conn: Conn, query: string) {
  const q = new URLSearchParams({ query })
  return getJson<MessageHit[]>(conn, `/api/conversations/search?${q}`)
}

// ——— 离线模式：读导入的手机端备份包（走主进程，纯 JS 解析 zip + sqlite）———

type ImportPick = { ok: boolean; canceled?: boolean; path?: string }
type ImportRun = { ok: boolean; stats?: ImportStats; error?: string; source?: string }
type ImportState = { exists: boolean; importedAt?: number; stats?: ImportStats; source?: string }
type ImportList = { items: ConversationListItem[] }
type ImportGet = { ok: boolean; conversation?: Conversation; error?: string }

const bridge = () => window.emyth?.importData

export const offline = {
  available: () => Boolean(bridge()),
  pick: async (): Promise<ImportPick> => (await bridge()?.pick()) ?? { ok: false, canceled: true },
  run: async (zipPath: string): Promise<ImportRun> =>
    (await bridge()?.run({ zipPath })) ?? { ok: false, error: '离线导入只在桌面端可用' },
  state: async (): Promise<ImportState> => (await bridge()?.state()) ?? { exists: false },
  list: async (): Promise<ImportList> => (await bridge()?.list()) ?? { items: [] },
  get: async (id: string): Promise<ImportGet> =>
    (await bridge()?.get({ id })) ?? { ok: false, error: '离线导入只在桌面端可用' },
  clear: async (): Promise<{ ok: boolean }> => (await bridge()?.clear()) ?? { ok: false },
}

// ——— 心潮（独立服务，默认 18110，Bearer 令牌与服务端 SERVICE_TOKEN 一致）———

export async function xinchaoNow(base: string, token: string): Promise<Now | null> {
  const r = await raw({ url: `${normalizeBase(base)}/v1/now`, headers: authHeaders(token) })
  if (r.status !== 200) return null
  try {
    return JSON.parse(r.text) as Now
  } catch {
    return null
  }
}

export async function xinchaoDrives(base: string, token: string): Promise<Drive[]> {
  const r = await raw({ url: `${normalizeBase(base)}/v1/drives`, headers: authHeaders(token) })
  if (r.status !== 200) return []
  try {
    const j = JSON.parse(r.text) as { drives?: Drive[] }
    return j.drives ?? []
  } catch {
    return []
  }
}


// ——— 记忆柜 / 收藏 / 烛火账 / 伴生 / 咒文（全部来自手机，桌面不落库）———

export const getMemories = (conn: Conn) => getJson<MemoryItem[]>(conn, '/api/memory')
export const deleteMemory = (conn: Conn, id: number) => postAction(conn, `/api/memory/${id}/delete`)
export const addMemory = (conn: Conn, content: string) => postAction(conn, '/api/memory/add', { content })
export const updateMemory = (conn: Conn, id: number, content: string) =>
  postAction(conn, `/api/memory/${id}/update`, { content })

export const getFavorites = (conn: Conn) => getJson<FavoriteItem[]>(conn, '/api/favorites')
export const deleteFavorite = (conn: Conn, id: string) => postAction(conn, '/api/favorites/delete', { id })
export const updateFavorite = (conn: Conn, id: string, patch: { customName?: string; tags?: string[] }) =>
  postAction(conn, '/api/favorites/update', { id, ...patch })

export const getStats = (conn: Conn) => getJson<Stats>(conn, '/api/stats')
export const getAssistants = (conn: Conn) => getJson<AssistantSummary[]>(conn, '/api/assistants')
export const getRites = (conn: Conn) => getJson<Rites>(conn, '/api/rites')
export const patchRite = (
  conn: Conn,
  patch: {
    kind: 'mode' | 'lorebook' | 'entry'
    id: string
    entryId?: string
    name?: string
    description?: string
    enabled?: boolean
    content?: string
  },
) => postAction(conn, '/api/rites/patch', patch)

export const getQuickMessages = (conn: Conn) => getJson<QuickMessage[]>(conn, '/api/quick-messages')

export const getProviders = (conn: Conn) => getJson<Provider[]>(conn, '/api/providers')
export const updateProvider = (
  conn: Conn,
  id: string,
  patch: { name?: string; enabled?: boolean; fields?: Record<string, string> },
) => postAction(conn, '/api/providers/update', { id, ...patch })

export const getSpeech = (conn: Conn) => getJson<SpeechProvider[]>(conn, '/api/speech')
export const updateSpeech = (
  conn: Conn,
  id: string,
  patch: { select?: boolean; name?: string; fields?: Record<string, string> },
) => postAction(conn, '/api/speech/update', { id, ...patch })

export const regenerateTitle = (conn: Conn, id: string) =>
  postAction(conn, `/api/conversations/${id}/regenerate-title`)
export const moveConversation = (conn: Conn, id: string, assistantId: string) =>
  postAction(conn, `/api/conversations/${id}/move`, { assistantId })
export const switchAssistant = (conn: Conn, assistantId: string) =>
  postAction(conn, '/api/settings/assistant', { assistantId })

export const getModels = (conn: Conn) => getJson<ChatModel[]>(conn, '/api/models')
export const getLocalTools = (conn: Conn) => getJson<LocalTool[]>(conn, '/api/local-tools')

export type AssistantProfile = {
  assistantId: string
  name?: string
  systemPrompt?: string
  enableMemory?: boolean
  useGlobalMemory?: boolean
  reasoningLevel?: string
  localTools?: string[]
}

export const saveAssistantProfile = (conn: Conn, p: AssistantProfile) =>
  postAction(conn, '/api/assistant/profile', p)

export const setAssistantModel = (conn: Conn, assistantId: string, modelId: string) =>
  postAction(conn, '/api/settings/assistant/model', { assistantId, modelId })

export const setAssistantReasoning = (conn: Conn, assistantId: string, reasoningLevel: string) =>
  postAction(conn, '/api/settings/assistant/thinking-budget', { assistantId, reasoningLevel })

export type InjectionSets = {
  assistantId: string
  modeInjectionIds: string[]
  lorebookIds: string[]
  quickMessageIds: string[]
}

export const setAssistantInjections = (conn: Conn, p: InjectionSets) =>
  postAction(conn, '/api/settings/assistant/injections', p)

/** 收藏 / 取消收藏一条消息，返回收藏后的状态 */
export async function toggleNodeFavorite(conn: Conn, conversationId: string, nodeId: string) {
  const r = await raw({
    url: `${conn.base}/api/favorites/node`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(conn.token) },
    body: JSON.stringify({ conversationId, nodeId }),
  })
  if (r.status !== 200) return null
  try {
    return JSON.parse(r.text) as { favorited: boolean; id?: string | null }
  } catch {
    return null
  }
}

export const toolApproval = (
  conn: Conn,
  id: string,
  p: { toolCallId: string; approved: boolean; reason?: string; answer?: string },
) => postAction(conn, `/api/conversations/${id}/tool-approval`, p)

export const editMessage = (conn: Conn, id: string, messageId: string, parts: Part[]) =>
  postAction(conn, `/api/conversations/${id}/messages/${messageId}/edit`, { parts })

export async function forkConversation(conn: Conn, id: string, messageId: string): Promise<string | null> {
  const r = await raw({
    url: `${conn.base}/api/conversations/${id}/fork`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(conn.token) },
    body: JSON.stringify({ messageId }),
  })
  if (r.status !== 201 && r.status !== 200) return null
  try {
    return (JSON.parse(r.text) as { conversationId?: string }).conversationId ?? null
  } catch {
    return null
  }
}

export async function deleteMessage(conn: Conn, id: string, messageId: string): Promise<boolean> {
  const r = await raw({
    url: `${conn.base}/api/conversations/${id}/messages/${messageId}`,
    method: 'DELETE',
    headers: authHeaders(conn.token),
  })
  return r.status === 200
}

/** 附件：主进程弹文件框、读盘、multipart 发给手机，回来的是手机那份文件的 id/url */
export const attach = async (conn: Conn) => {
  const bridge = window.silk?.attach
  if (!bridge) return { ok: false, error: '附件只在桌面端可用' } as const
  return bridge({ base: conn.base, token: conn.token })
}

/** 导出会话：主进程弹保存框，把 markdown 落到你选的路径 */
export const saveText = async (defaultName: string, text: string) => {
  const bridge = window.silk?.saveText
  if (!bridge) return { ok: false, error: '导出只在桌面端可用' } as const
  return bridge({ defaultName, text })
}

/** 手机 assets 里的音频：<audio> 加不了鉴权头，用 query 令牌（服务端认 access_token 参数） */
export function assetUrl(conn: Conn, path: string): string {
  const q = conn.token ? `?access_token=${encodeURIComponent(conn.token)}` : ''
  return `${conn.base}/api/assets/${path.split('/').map(encodeURIComponent).join('/')}${q}`
}
