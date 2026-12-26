// 伴生：手机里养着的那几位。选谁说话，写回的是手机的那份设置。
import React, { useEffect, useState } from 'react'
import type { AssistantSummary, Conn } from '../types'
import { getAssistants, switchAssistant } from '../api'
import { Empty, Fail, Frame, Loading } from './Frame'

type Props = {
  conn: Conn | null
  offline: boolean
  onBack: () => void
  wallpaper?: string | null
  wallOpacity?: number
  onSwitched?: () => void
}

export function CompanionPage({ conn, offline, onBack, wallpaper, wallOpacity, onSwitched }: Props) {
  const [items, setItems] = useState<AssistantSummary[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'fail'>('loading')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  async function load() {
    if (!conn) return
    setState('loading')
    try {
      setItems(await getAssistants(conn))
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
              </div>
              <div className="card-foot">
                <span className="card-meta">
                  {a.systemPromptLength ? `系统提示词 ${a.systemPromptLength} 字` : '没写系统提示词'}
                </span>
                <button className="ghost tiny" disabled={a.isCurrent || busy === a.id} onClick={() => void pick(a)}>
                  {a.isCurrent ? '当前' : busy === a.id ? '切换…' : '换成这位'}
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : null}
      <div className="page-tail">改提示词、改模型、删助手这些事仍然在手机上做，电脑这边只是换人说话。</div>
    </Frame>
  )
}
