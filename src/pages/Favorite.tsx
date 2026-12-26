// 收藏：手机上收起来的那些句。点一下就回原会话，且停在那一页。
import React, { useEffect, useState } from 'react'
import type { Conn, FavoriteItem } from '../types'
import { deleteFavorite, getFavorites, updateFavorite } from '../api'
import { Empty, Fail, Frame, Loading } from './Frame'

type Props = {
  conn: Conn | null
  offline: boolean
  onBack: () => void
  wallpaper?: string | null
  wallOpacity?: number
  onOpen: (conversationId: string, nodeId: string) => void
}

function title(f: FavoriteItem) {
  if (f.customName) return f.customName
  const t = f.previewText.trim()
  return t ? t.slice(0, 14) : f.title || '未命名'
}

export function FavoritePage({ conn, offline, onBack, wallpaper, wallOpacity, onOpen }: Props) {
  const [items, setItems] = useState<FavoriteItem[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'fail'>('loading')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [naming, setNaming] = useState<{ id: string; text: string } | null>(null)
  const [tagging, setTagging] = useState<{ id: string; text: string } | null>(null)

  async function load() {
    if (!conn) return
    setState('loading')
    try {
      setItems(await getFavorites(conn))
      setState('ready')
    } catch (e) {
      setError(String(e))
      setState('fail')
    }
  }

  useEffect(() => {
    if (offline) {
      setState('fail')
      setError('离线快照里没有收藏。')
      return
    }
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn?.base, offline])

  async function rename(f: FavoriteItem, name: string) {
    if (!conn) return
    setBusy(f.id)
    try {
      if (await updateFavorite(conn, f.id, { customName: name.trim() })) {
        setItems((list) => list.map((x) => (x.id === f.id ? { ...x, customName: name.trim() || null } : x)))
        setNaming(null)
      }
    } finally {
      setBusy(null)
    }
  }

  async function setTags(f: FavoriteItem, tags: string[]) {
    if (!conn) return
    setBusy(f.id)
    try {
      if (await updateFavorite(conn, f.id, { tags })) {
        setItems((list) => list.map((x) => (x.id === f.id ? { ...x, tags } : x)))
        setTagging(null)
      }
    } finally {
      setBusy(null)
    }
  }

  async function remove(f: FavoriteItem) {
    if (!conn) return
    setBusy(f.id)
    try {
      const ok = await deleteFavorite(conn, f.id)
      if (ok) setItems((list) => list.filter((x) => x.id !== f.id))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Frame
      title="收藏"
      en="FAVORITE"
      note={state === 'ready' ? `${items.length} 件` : undefined}
      onBack={onBack}
      wallpaper={wallpaper}
      wallOpacity={wallOpacity}
    >
      {state === 'loading' ? <Loading /> : null}
      {state === 'fail' ? <Fail text={error} onRetry={offline ? undefined : load} /> : null}
      {state === 'ready' && items.length === 0 ? <Empty text="还没有收起来的句。在手机上长按一条回复就能收藏。" /> : null}
      {state === 'ready' && items.length ? (
        <div className="cards">
          {items.map((f) => (
            <article className="card fav" key={f.id}>
              <button className="fav-hit" onClick={() => onOpen(f.conversationId, f.nodeId)}>
                <div className="card-head">
                  <span className="fav-title">{title(f)}</span>
                  {f.tags.length ? <span className="fav-tags">{f.tags.join(' · ')}</span> : null}
                </div>
                <div className="fav-text">{f.previewText || '（这条没有文字预览）'}</div>
                <div className="fav-from">来自《{f.title || '未命名'}》</div>
              </button>
              {naming?.id === f.id ? (
                <div className="inline-write">
                  <input
                    autoFocus
                    value={naming.text}
                    placeholder="起个名（留空就回到默认）"
                    onChange={(e) => setNaming({ id: f.id, text: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void rename(f, naming.text)
                    }}
                  />
                  <button className="ghost save" onClick={() => void rename(f, naming.text)}>
                    存回手机
                  </button>
                  <button className="ghost" onClick={() => setNaming(null)}>
                    算了
                  </button>
                </div>
              ) : null}
              {tagging?.id === f.id ? (
                <div className="inline-write">
                  <input
                    autoFocus
                    value={tagging.text}
                    placeholder="加一个标签，回车就挂上"
                    onChange={(e) => setTagging({ id: f.id, text: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && tagging.text.trim()) {
                        void setTags(f, [...f.tags.filter((t) => t !== tagging.text.trim()), tagging.text.trim()])
                      }
                    }}
                  />
                  <button className="ghost" onClick={() => setTagging(null)}>
                    收起
                  </button>
                </div>
              ) : null}
              {f.tags.length ? (
                <div className="tag-row">
                  {f.tags.map((t) => (
                    <button
                      key={t}
                      className="ghost tiny"
                      title="点掉这个标签"
                      onClick={() => void setTags(f, f.tags.filter((x) => x !== t))}
                    >
                      {t} ×
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="card-foot">
                <span className="card-meta">{new Date(f.createdAt).toLocaleDateString('zh-CN')}</span>
                <span className="comp-keys">
                  <button className="ghost tiny" disabled={busy === f.id} onClick={() => setNaming({ id: f.id, text: f.customName ?? '' })}>
                    改名
                  </button>
                  <button className="ghost tiny" disabled={busy === f.id} onClick={() => setTagging({ id: f.id, text: '' })}>
                    标签
                  </button>
                  <button className="ghost tiny" disabled={busy === f.id} onClick={() => void remove(f)}>
                    {busy === f.id ? '删…' : '删掉'}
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
