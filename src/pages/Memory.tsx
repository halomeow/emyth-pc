// 记忆柜：助手记下来的事。电脑上也能写一条、改一条——写回的是手机那份。
import React, { useEffect, useMemo, useState } from 'react'
import type { Conn, MemoryItem } from '../types'
import { addMemory, deleteMemory, getMemories, updateMemory } from '../api'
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
  const [fresh, setFresh] = useState('')
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null)

  async function load() {
    if (!conn) return
    setState('loading')
    try {
      setItems(await getMemories(conn))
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

  async function add() {
    if (!conn || !fresh.trim() || saving) return
    setSaving(true)
    try {
      if (await addMemory(conn, fresh.trim())) {
        setFresh('')
        await load()
      }
    } finally {
      setSaving(false)
    }
  }

  async function commitEdit() {
    if (!conn || !editing) return
    const text = editing.text.trim()
    if (!text) return
    setBusy(editing.id)
    try {
      if (await updateMemory(conn, editing.id, text)) {
        setItems((list) => list.map((m) => (m.id === editing.id ? { ...m, content: text } : m)))
        setEditing(null)
      }
    } finally {
      setBusy(null)
    }
  }

  async function remove(id: number) {
    if (!conn) return
    setBusy(id)
    try {
      if (await deleteMemory(conn, id)) setItems((list) => list.filter((m) => m.id !== id))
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

      {state === 'ready' ? (
        <section className="write">
          <textarea
            className="write-area"
            rows={2}
            value={fresh}
            placeholder="往里添一条：她该一直记得的事。"
            onChange={(e) => setFresh(e.target.value)}
          />
          <div className="write-foot">
            <button className="ghost save" disabled={!fresh.trim() || saving} onClick={() => void add()}>
              {saving ? '写回中…' : '记下'}
            </button>
            <span className="edit-note">写回手机那一份；撤销要去手机上删。</span>
          </div>
        </section>
      ) : null}

      {state === 'ready' && shown.length === 0 ? (
        <Empty text={items.length ? '没有符合的条目' : '这一柜还是空的。上面写一条，或者等助手把值得记住的事放进去。'} />
      ) : null}
      {state === 'ready' && shown.length ? (
        <div className="cards">
          {shown.map((m) => (
            <article className="card" key={m.id}>
              {editing?.id === m.id ? (
                <div className="card-edit">
                  <textarea
                    value={editing.text}
                    rows={3}
                    onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                  />
                  <div className="msg-edit-keys">
                    <button className="ghost save" disabled={busy === m.id} onClick={() => void commitEdit()}>
                      存回手机
                    </button>
                    <button className="ghost" onClick={() => setEditing(null)}>
                      算了
                    </button>
                  </div>
                </div>
              ) : (
                <div className="card-text">{m.content}</div>
              )}
              <div className="card-foot">
                <span className="card-meta">#{m.id}</span>
                <span className="comp-keys">
                  {editing?.id === m.id ? null : (
                    <button className="ghost tiny" onClick={() => setEditing({ id: m.id, text: m.content })}>
                      改
                    </button>
                  )}
                  <button className="ghost tiny" disabled={busy === m.id} onClick={() => void remove(m.id)}>
                    {busy === m.id ? '删…' : '删掉'}
                  </button>
                </span>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </Frame>
  )
}
