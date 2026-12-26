// 连接码：手机端生成一段文本，电脑端粘贴即可连上。
// 形式照 Operit2 的 connect code（前缀 + base64url(JSON)），但不做 SPAKE2：
// 局域网里口令只在连接码里出现一次、10 分钟过期，换 JWT 后即作废。
//
//   emyth://pair/v1/<base64url({"v":1,"e":[...],"c":"...","x":epoch秒,"n":"手机名","i":"邀请id"})>
//
/** 新前缀；老码（手机 build-148 上生成的）也照收，见 ACCEPTED_SCHEMES */
export const PAIR_SCHEME = 'emyth://pair/'
export const PAIR_SCHEMES = ['silvermint://pair/', 'emyth://pair/']
export const PAIR_VERSION = 1
export const PAIR_TTL_SEC = 600
const MAX_CODE_BYTES = 2048
const MAX_ENDPOINTS = 8

export type PairResult =
  | { ok: true; endpoints: string[]; password: string; name: string; expiresAt: number; id: string }
  | { ok: false; error: string; code: 'format' | 'version' | 'decode' | 'expired' | 'incomplete' }

function b64url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function unb64url(s: string): Uint8Array | null {
  const body = s.replace(/-/g, '+').replace(/_/g, '/')
  const pad = body.length % 4 === 0 ? '' : '='.repeat(4 - (body.length % 4))
  try {
    const bin = atob(body + pad)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

// 允许只写 192.168.1.23:8080；统一成 http://host:port
function normalizeEndpoint(raw: string): string | null {
  const t = raw.trim()
  if (!t || t.length > 300) return null
  const withScheme = /^[a-z]+:\/\//i.test(t) ? t : `http://${t}`
  try {
    const u = new URL(withScheme)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    if (!u.hostname) return null
    return `${u.protocol}//${u.host}`
  } catch {
    return null
  }
}

export function encodePair(input: {
  endpoints: string[]
  password: string
  name?: string
  id?: string
  ttlSec?: number
  now?: number
}): string {
  const nowSec = Math.floor((input.now ?? Date.now()) / 1000)
  const payload = {
    v: PAIR_VERSION,
    e: input.endpoints,
    c: input.password,
    x: nowSec + (input.ttlSec ?? PAIR_TTL_SEC),
    ...(input.name ? { n: input.name } : {}),
    ...(input.id ? { i: input.id } : {}),
  }
  const bytes = new TextEncoder().encode(JSON.stringify(payload))
  return `${PAIR_SCHEME}v${PAIR_VERSION}/${b64url(bytes)}`
}

export function parsePair(input: string, nowMs = Date.now()): PairResult {
  const text = (input || '').replace(/\s+/g, '')
  if (!text) return { ok: false, code: 'format', error: '连接码是空的' }
  if (text.length > MAX_CODE_BYTES) return { ok: false, code: 'format', error: '连接码太长，可能没复制全' }
  if (/^operit:\/\//i.test(text)) return { ok: false, code: 'format', error: '这是 Operit2 的连接码，Emyth 认不了' }
  const lower = text.toLowerCase()
  const scheme = PAIR_SCHEMES.find((x) => lower.startsWith(x))
  if (!scheme) {
    return { ok: false, code: 'format', error: '不是 Silvermint 的连接码（应以 silvermint://pair/ 或 emyth://pair/ 开头）' }
  }

  const rest = text.slice(scheme.length)
  const slash = rest.indexOf('/')
  if (slash < 0) return { ok: false, code: 'format', error: '连接码缺版本段' }
  const versionTag = rest.slice(0, slash)
  const m = /^v(\d+)$/.exec(versionTag)
  if (!m) return { ok: false, code: 'format', error: '连接码版本段格式不对' }
  const version = Number(m[1])
  if (version !== PAIR_VERSION) {
    return { ok: false, code: 'version', error: `连接码是 v${version}，这一版客户端只懂 v${PAIR_VERSION}` }
  }

  const bytes = unb64url(rest.slice(slash + 1))
  if (!bytes || !bytes.length) return { ok: false, code: 'decode', error: '连接码损坏（base64 解不开）' }

  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return { ok: false, code: 'decode', error: '连接码里的内容不是合法 JSON' }
  }
  if (!raw || typeof raw !== 'object') return { ok: false, code: 'incomplete', error: '连接码内容为空' }
  const p = raw as Record<string, unknown>

  if (p.v !== PAIR_VERSION) return { ok: false, code: 'incomplete', error: '连接码内容版本不符' }
  // 手机端没设访问口令时，码里的 c 就是空串——不能因此判死，否则局域网无口令场景永远配不上
  if (typeof p.c !== 'string' || p.c.length > 64) {
    return { ok: false, code: 'incomplete', error: '连接码里没有口令字段' }
  }
  if (typeof p.x !== 'number' || !Number.isFinite(p.x)) {
    return { ok: false, code: 'incomplete', error: '连接码里没有有效期' }
  }
  if (Math.floor(nowMs / 1000) > p.x) {
    return { ok: false, code: 'expired', error: `连接码已过期（在 ${new Date(p.x * 1000).toLocaleTimeString('zh-CN')} 失效），手机端再生成一段` }
  }
  if (!Array.isArray(p.e) || !p.e.length || p.e.length > MAX_ENDPOINTS) {
    return { ok: false, code: 'incomplete', error: '连接码里没有可用地址' }
  }

  const endpoints: string[] = []
  for (const item of p.e) {
    if (typeof item !== 'string') continue
    const norm = normalizeEndpoint(item)
    if (norm && !endpoints.includes(norm)) endpoints.push(norm)
  }
  if (!endpoints.length) return { ok: false, code: 'incomplete', error: '连接码里的地址都不合法' }

  return {
    ok: true,
    endpoints,
    password: p.c,
    name: typeof p.n === 'string' ? p.n.slice(0, 40) : '',
    expiresAt: p.x * 1000,
    id: typeof p.i === 'string' ? p.i.slice(0, 60) : '',
  }
}
