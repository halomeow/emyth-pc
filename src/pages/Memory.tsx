// 记忆柜：助手记下来的事，一条一条摊在桌面上。
// 只读 + 删除；新增记忆这件事仍然归手机端（它知道上下文）。
import React, { useEffect, useMemo, useState } from 'react'
import type { Conn, MemoryItem } from '../types'
import { deleteMemory, getMemories } from '../api'
import { Empty, Fail, Frame, Loading } from './Frame'

type Props = {
  conn: Conn | null
  offline: boolean
  onBack: () => void
  wallpaper?: string | null
  wallOpacity?: number
}

export function MemoryPage({ conn, offline, onBack, wallpaper, wallOpacity }: Props) {
  const [items, setItems] = useState<MemoryItem[]>([])
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'fail'>('idle')
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState<number | null>(null)

  async function load() {
    if (!conn) return
    setState('loading')
    try {
      const list = await getMemories(conn)
      setItems(list)
      setState('ready')
    } catch (e) {
      setError(String(e))
      setState('fail')
    }
  }

  useEffect(() => {
    if (offline) {
      setState('fail')
      setError('离线快照里没有记忆柜。回主页连上手机再看。')
      return
    }
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn?.base, offline])

  const shown = useMemo(() => {
    const t = q.trim()
    if (!t) return items
    return items.filter((m) => m.content.includes(t))
  }, [items, q])

  async function remove(id: number) {
    if (!conn) return
    setBusy(id)
    try {
      const ok = await deleteMemory(conn, id)
      if (ok) setItems((list) => list.filter((m) => m.id !== id))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Frame
      title="记忆柜"
      en="MEMORY"
      note={state === 'ready' ? `${shown.length} / ${items.length} 条` : undefined}
      onBack={onBack}
      wallpaper={wallpaper}
      wallOpacity={wallOpacity}
      actions={
        state === 'ready' ? (
          <input className="search inline" value={q} placeholder="在这一柜里翻找" onChange={(e) => setQ(e.target.value)} />
        ) : null
      }
    >
      {state === 'loading' ? <Loading /> : null}
      {state === 'fail' ? <Fail text={error} onRetry={offline ? undefined : load} /> : null}
      {state === 'ready' && shown.length === 0 ? (
        <Empty text={items.length ? '没有符合的条目' : '这一柜还是空的。等助手把值得记住的事放进去，它会出现在这儿。'} />
      ) : null}
      {state === 'ready' && shown.length ? (
        <div className="cards">
          {shown.map((m) => (
            <article className="card" key={m.id}>
              <div className="card-text">{m.content}</div>
              <div className="card-foot">
                <span className="card-meta">#{m.id}</span>
                <button className="ghost tiny" disabled={busy === m.id} onClick={() => void remove(m.id)}>
                  {busy === m.id ? '删…' : '删掉'}
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </Frame>
  )
}
