// 收藏：手机上收起来的那些句。点一下就回原会话，且停在那一页。
import React, { useEffect, useState } from 'react'
import type { Conn, FavoriteItem } from '../types'
import { deleteFavorite, getFavorites } from '../api'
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
              <div className="card-foot">
                <span className="card-meta">{new Date(f.createdAt).toLocaleDateString('zh-CN')}</span>
                <button className="ghost tiny" disabled={busy === f.id} onClick={() => void remove(f)}>
                  {busy === f.id ? '删…' : '删掉'}
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </Frame>
  )
}
