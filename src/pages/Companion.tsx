// 伴生：手机里养着的那几位。
// 这一页不只看，还能改：名字、系统提示词、模型、思考档位、记忆开关、
// 本地工具、注入与世界书。全部写回手机那份设置，电脑不存第二份。
import React, { useEffect, useMemo, useState } from 'react'
import type { AssistantSummary, ChatModel, Conn, LocalTool, QuickMessage, Rites } from '../types'
import {
  getAssistants,
  getLocalTools,
  getModels,
  getQuickMessages,
  getRites,
  saveAssistantProfile,
  setAssistantInjections,
  setAssistantModel,
  switchAssistant,
} from '../api'
import { Empty, Fail, Frame, Loading } from './Frame'

type Props = {
  conn: Conn | null
  offline: boolean
  onBack: () => void
  wallpaper?: string | null
  wallOpacity?: number
  onSwitched?: () => void
}

type Draft = {
  name: string
  systemPrompt: string
  modelId: string
  reasoningLevel: string
  enableMemory: boolean
  useGlobalMemory: boolean
  tools: string[]
  modeInjectionIds: string[]
  lorebookIds: string[]
  quickMessageIds: string[]
}

const LEVELS = [
  { key: 'off', label: '不想' },
  { key: 'auto', label: '自动' },
  { key: 'low', label: '浅' },
  { key: 'medium', label: '中' },
  { key: 'high', label: '深' },
  { key: 'xhigh', label: '很深' },
]

function draftOf(a: AssistantSummary): Draft {
  return {
    name: a.name ?? '',
    systemPrompt: a.systemPrompt ?? '',
    modelId: a.modelId ?? '',
    reasoningLevel: a.reasoningLevel || 'auto',
    enableMemory: a.enableMemory,
    useGlobalMemory: a.useGlobalMemory,
    tools: a.localTools ?? [],
    modeInjectionIds: a.modeInjectionIds ?? [],
    lorebookIds: a.lorebookIds ?? [],
    quickMessageIds: a.quickMessageIds ?? [],
  }
}

function same(a: string[], b: string[]) {
  if (a.length !== b.length) return false
  const set = new Set(a)
  return b.every((x) => set.has(x))
}

export function CompanionPage({ conn, offline, onBack, wallpaper, wallOpacity, onSwitched }: Props) {
  const [items, setItems] = useState<AssistantSummary[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'fail'>('loading')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const [models, setModels] = useState<ChatModel[]>([])
  const [tools, setTools] = useState<LocalTool[]>([])
  const [rites, setRites] = useState<Rites>({ modeInjections: [], lorebooks: [] })
  const [quick, setQuick] = useState<QuickMessage[]>([])

  // 正在改的那位，以及他手机上的原样（用来判断哪些没改）
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [origin, setOrigin] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState('')

  const current = useMemo(() => items.find((a) => a.isCurrent) ?? null, [items])

  async function load() {
    if (!conn) return
    setState('loading')
    try {
      const [as, ms, ts, rs, qm] = await Promise.all([
        getAssistants(conn),
        getModels(conn).catch(() => [] as ChatModel[]),
        getLocalTools(conn).catch(() => [] as LocalTool[]),
        getRites(conn).catch(() => ({ modeInjections: [], lorebooks: [] }) as Rites),
        getQuickMessages(conn).catch(() => [] as QuickMessage[]),
      ])
      setQuick(qm)
      setItems(as)
      setModels(ms)
      setTools(ts)
      setRites(rs)
      setState('ready')
    } catch (e) {
      setError(String(e))
      setState('fail')
    }
  }

  useEffect(() => {
    if (offline) {
      setState('fail')
      setError('离线快照里看不到伴生列表。')
      return
    }
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn?.base, offline])

  async function pick(a: AssistantSummary) {
    if (!conn || a.isCurrent) return
    setBusy(a.id)
    try {
      const ok = await switchAssistant(conn, a.id)
      if (ok) {
        setItems((list) => list.map((x) => ({ ...x, isCurrent: x.id === a.id })))
        onSwitched?.()
      }
    } finally {
      setBusy(null)
    }
  }

  function beginEdit(a: AssistantSummary) {
    setEditing(a.id)
    setSaved('')
    const d = draftOf(a)
    setDraft(d)
    setOrigin(d)
  }

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((d) => (d ? { ...d, [key]: value } : d))
  }

  function flip(key: 'tools' | 'modeInjectionIds' | 'lorebookIds' | 'quickMessageIds', item: string) {
    setDraft((d) => {
      if (!d) return d
      const list = d[key]
      return { ...d, [key]: list.includes(item) ? list.filter((x) => x !== item) : [...list, item] }
    })
  }

  const dirty = Boolean(
    draft &&
      origin &&
      (draft.name !== origin.name ||
        draft.systemPrompt !== origin.systemPrompt ||
        draft.modelId !== origin.modelId ||
        draft.reasoningLevel !== origin.reasoningLevel ||
        draft.enableMemory !== origin.enableMemory ||
        draft.useGlobalMemory !== origin.useGlobalMemory ||
        !same(draft.tools, origin.tools) ||
        !same(draft.modeInjectionIds, origin.modeInjectionIds) ||
        !same(draft.lorebookIds, origin.lorebookIds)),
  )

  async function save() {
    if (!conn || !editing || !draft || !origin) return
    setSaving(true)
    setSaved('')
    try {
      const steps: boolean[] = []
      steps.push(
        await saveAssistantProfile(conn, {
          assistantId: editing,
          name: draft.name,
          systemPrompt: draft.systemPrompt,
          enableMemory: draft.enableMemory,
          useGlobalMemory: draft.useGlobalMemory,
          reasoningLevel: draft.reasoningLevel,
          localTools: draft.tools,
        }),
      )
      if (draft.modelId && draft.modelId !== origin.modelId) {
        steps.push(await setAssistantModel(conn, editing, draft.modelId))
      }
      if (!same(draft.modeInjectionIds, origin.modeInjectionIds) || !same(draft.lorebookIds, origin.lorebookIds)) {
        steps.push(
          await setAssistantInjections(conn, {
            assistantId: editing,
            modeInjectionIds: draft.modeInjectionIds,
            lorebookIds: draft.lorebookIds,
            quickMessageIds: draft.quickMessageIds,
          }),
        )
      }
      if (steps.every(Boolean)) {
        setSaved('写回手机了')
        setOrigin(draft)
        await load()
        onSwitched?.()
      } else {
        setSaved('有一处没写进去，检查手机那边的设置')
      }
    } finally {
      setSaving(false)
    }
  }

  const editingItem = items.find((a) => a.id === editing) ?? null

  return (
    <Frame
      title="伴生"
      en="COMPANION"
      note={state === 'ready' ? `${items.length} 位` : undefined}
      onBack={onBack}
      wallpaper={wallpaper}
      wallOpacity={wallOpacity}
    >
      {state === 'loading' ? <Loading /> : null}
      {state === 'fail' ? <Fail text={error} onRetry={offline ? undefined : load} /> : null}
      {state === 'ready' && items.length === 0 ? <Empty text="手机里还没有助手" /> : null}

      {state === 'ready' && items.length ? (
        <div className="cards">
          {items.map((a) => (
            <article className={`card companion${a.isCurrent ? ' on' : ''}`} key={a.id}>
              <div className="card-head">
                <span className="comp-name">{a.name || '未命名'}</span>
                {a.isCurrent ? <span className="comp-tag">此刻在说话</span> : null}
              </div>
              <div className="comp-meta">
                <span>{a.modelName ?? '跟随默认模型'}</span>
                <span className="comp-dot">·</span>
                <span>{a.enableMemory ? (a.useGlobalMemory ? '共用全局记忆' : '各有各的记忆') : '不记'}</span>
                <span className="comp-dot">·</span>
                <span>
                  {a.modeInjections} 条注入 · {a.lorebooks} 本世界书
                </span>
                <span className="comp-dot">·</span>
                <span>{a.localTools?.length ?? 0} 件本地工具</span>
              </div>
              <div className="card-foot">
                <span className="card-meta">
                  {a.systemPromptLength ? `系统提示词 ${a.systemPromptLength} 字` : '没写系统提示词'}
                </span>
                <span className="comp-keys">
                  <button className="ghost tiny" onClick={() => beginEdit(a)}>
                    改这位
                  </button>
                  <button className="ghost tiny" disabled={a.isCurrent || busy === a.id} onClick={() => void pick(a)}>
                    {a.isCurrent ? '正在说话' : busy === a.id ? '切换…' : '换成这位'}
                  </button>
                </span>
              </div>
            </article>
          ))}
        </div>
      ) : null}

      {editingItem && draft && origin ? (
        <section className="edit">
          <div className="sec-head">
            <span className="sec-cn">改这位</span>
            <span className="sec-en">COMPOSE</span>
            <span className="sec-count">{editingItem.name || '未命名'}</span>
          </div>

          <label className="field">
            <span>名字</span>
            <input value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="她在你手机里叫什么" />
          </label>

          <label className="field">
            <span>系统提示词</span>
            <textarea
              className="prompt-area"
              value={draft.systemPrompt}
              onChange={(e) => set('systemPrompt', e.target.value)}
              placeholder="没写就是没有。写在这里的会覆盖手机上的那份。"
              rows={4}
            />
          </label>

          <div className="opt-row">
            <span className="opt-cap">模型</span>
            <select className="opt-select" value={draft.modelId} onChange={(e) => set('modelId', e.target.value)}>
              <option value="">跟随默认模型</option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.provider ? ` · ${m.provider}` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="opt-row">
            <span className="opt-cap">思考</span>
            <div className="opt-keys">
              {LEVELS.map((l) => (
                <button
                  key={l.key}
                  className={`mode${draft.reasoningLevel === l.key ? ' on' : ''}`}
                  onClick={() => set('reasoningLevel', l.key)}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>

          <div className="opt-row">
            <span className="opt-cap">记忆</span>
            <div className="opt-keys">
              <button className={`mode${draft.enableMemory ? ' on' : ''}`} onClick={() => set('enableMemory', true)}>
                记着
              </button>
              <button className={`mode${!draft.enableMemory ? ' on' : ''}`} onClick={() => set('enableMemory', false)}>
                不记
              </button>
              <span className="opt-gap" />
              <button
                className={`mode${draft.useGlobalMemory ? ' on' : ''}`}
                disabled={!draft.enableMemory}
                onClick={() => set('useGlobalMemory', true)}
              >
                共用全局
              </button>
              <button
                className={`mode${!draft.useGlobalMemory ? ' on' : ''}`}
                disabled={!draft.enableMemory}
                onClick={() => set('useGlobalMemory', false)}
              >
                各记各的
              </button>
            </div>
          </div>

          <div className="opt-block">
            <div className="opt-cap">本地工具</div>
            <div className="opt-tools">
              {tools.map((t) => (
                <button
                  key={t.key}
                  className={`mode${draft.tools.includes(t.key) ? ' on' : ''}`}
                  onClick={() => flip('tools', t.key)}
                >
                  {t.label}
                </button>
              ))}
              {tools.length === 0 ? <span className="opt-hint">手机上没读到工具清单</span> : null}
            </div>
            <div className="opt-hint">开着「私语唱片」「雾室」的助手才点得动唱片页。</div>
          </div>

          <div className="opt-block">
            <div className="opt-cap">快捷消息</div>
            <div className="opt-tools">
              {quick.map((q) => (
                <button
                  key={q.id}
                  className={`mode${draft.quickMessageIds.includes(q.id) ? ' on' : ''}`}
                  title={q.content}
                  onClick={() => flip('quickMessageIds', q.id)}
                >
                  {q.title || q.content.slice(0, 8)}
                </button>
              ))}
              {quick.length === 0 ? <span className="opt-hint">手机上还没有快捷消息</span> : null}
            </div>
            <div className="opt-hint">点中的会出现在聊天页输入框上方，点一下填进这句话。</div>
          </div>

          <div className="opt-block">
            <div className="opt-cap">咒文</div>
            <div className="opt-tools">
              {rites.modeInjections.map((r) => (
                <button
                  key={r.id}
                  className={`mode${draft.modeInjectionIds.includes(r.id) ? ' on' : ''}`}
                  onClick={() => flip('modeInjectionIds', r.id)}
                >
                  {r.name}
                </button>
              ))}
              {rites.lorebooks.map((b) => (
                <button
                  key={b.id}
                  className={`mode${draft.lorebookIds.includes(b.id) ? ' on' : ''}`}
                  onClick={() => flip('lorebookIds', b.id)}
                >
                  {b.name}
                </button>
              ))}
              {!rites.modeInjections.length && !rites.lorebooks.length ? (
                <span className="opt-hint">手机上没有注入，也没有世界书</span>
              ) : null}
            </div>
            <div className="opt-hint">点一下就是挂上，再点一下摘掉；正文仍然回手机改。</div>
          </div>

          <div className="edit-foot">
            <button className="ghost save" disabled={!dirty || saving} onClick={() => void save()}>
              {saving ? '写回中…' : '存回手机'}
            </button>
            <button className="ghost" onClick={() => beginEdit(editingItem)}>
              还原
            </button>
            <span className="edit-note">
              {saved || (dirty ? '改过还没写回' : editingItem.isCurrent ? '正在说话的这一位' : '')}
            </span>
          </div>
        </section>
      ) : null}

      {current ? (
        <div className="page-tail">现在说话的是「{current.name || '未命名'}」。换人或改人设都写回手机那一份。</div>
      ) : null}
    </Frame>
  )
}
