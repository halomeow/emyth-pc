// 桌面端主页：一屏看清「接着哪一段」「新开一段」「最近发生过什么」。
// 数据全部来自手机端（或备份快照），这里不另存一份。
import React from 'react'
import type { ConversationListItem, Drive, Now } from './types'

function rel(ts: number) {
  const d = Date.now() - ts
  const m = Math.floor(d / 60000)
  if (m < 1) return '刚刚'
  if (m < 60) return `${m} 分钟前`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} 小时前`
  const day = Math.floor(h / 24)
  if (day < 30) return `${day} 天前`
  return new Date(ts).toLocaleDateString('zh-CN')
}

type Props = {
  items: ConversationListItem[]
  mode: 'live' | 'offline'
  live: 'open' | 'closed' | 'error' | 'idle'
  imported: number | null
  onOpen: (id: string) => void
  onNew: () => void
  onConnect: () => void
  onImport: () => void
  onSearch: () => void
  importBusy: boolean
  offlineReady: boolean
  note: string
  now: Now | null
  drives: Drive[]
  wallpaper: string | null
  wallOpacity: number
}

export function Home({
  items,
  mode,
  live,
  imported,
  onOpen,
  onNew,
  onConnect,
  onImport,
  onSearch,
  importBusy,
  offlineReady,
  note,
  now,
  drives,
  wallpaper,
  wallOpacity,
}: Props) {
  const pinned = items.filter((i) => i.isPinned)
  const recent = items.filter((i) => !i.isPinned).slice(0, 8)
  const last = items[0]

  return (
    <div className="home">
      {wallpaper ? <div className="wp" style={{ backgroundImage: `url("${wallpaper}")`, opacity: wallOpacity }} /> : null}
      <header className="home-top">
        <div className="wordmark">Emyth</div>
        <div className="home-state">
          <span className={`dot ${mode === 'offline' ? 'closed' : live}`} />
          {mode === 'offline' ? '备份快照 · 只读' : live === 'open' ? '手机端 · 已连' : '手机端 · 断开'}
        </div>
        <div className="home-keys">
          <button className="ghost" onClick={onSearch} disabled={mode === 'offline'}>
            查找
          </button>
          <button className="ghost" onClick={onConnect}>
            连接设置
          </button>
          {offlineReady ? (
            <button className="ghost" onClick={onImport} disabled={importBusy}>
              {importBusy ? '导入中…' : imported ? '换备份' : '导入备份'}
            </button>
          ) : null}
        </div>
      </header>

      <main className="home-body">
        <section className="home-hero">
          <div className="hero-eyebrow">THE QUIET ROOM · 檐下</div>
          <div className="hero-line">今晚接着哪一段</div>
          <div className="hero-sub">
            电脑上说的每一句都直接落回手机那一份。
            <br />
            这里没有第二份数据，也不需要合并。
          </div>
          <div className="hero-xin">
            <div className="sec-head tight">
              <span className="sec-cn">心潮 · 此刻</span>
              <span className="sec-en">TIDE</span>
            </div>
            {now ? (
              <pre className="xin-text">{now.text}</pre>
            ) : (
              <div className="xin-off">连不上心潮（地址与令牌在「连接设置」里）</div>
            )}
            {drives.length ? (
              <div className="xin-drives">
                {drives.map((d) => (
                  <div className="xin-drive" key={d.key}>
                    <span className="xin-name">{d.name}</span>
                    <span className="xin-bar">
                      <i style={{ width: `${Math.min(100, Math.max(0, (d.level ?? 0) * 100))}%` }} />
                    </span>
                    <span className="xin-lv">{Math.round((d.level ?? 0) * 100)}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="hero-plates">
            <button className="plate" onClick={() => (last ? onOpen(last.id) : onNew())} disabled={mode === 'offline' && !last}>
              <span className="plate-script">Enter the Dream</span>
              <span className="plate-note">
                {last ? `进入 · ${last.title || '未命名'}` : '开始第一段'}
              </span>
            </button>
            <button className="plate thin" onClick={onNew} disabled={mode === 'offline'}>
              <span className="plate-thin">新开一段</span>
              <span className="plate-note">手机端会一起建</span>
            </button>
          </div>
          {note && !note.startsWith('已连上') ? <div className="hint home-hint">{note}</div> : null}
        </section>

        <section className="home-recent">
          <div className="sec-head">
            <span className="sec-cn">近来的</span>
            <span className="sec-en">RECENT</span>
            <span className="sec-count">{items.length} 段</span>
          </div>

          {pinned.length ? (
            <div className="pin-strip">
              {pinned.map((it) => (
                <button key={it.id} className="pin-chip" onClick={() => onOpen(it.id)}>
                  <span className="pin-mark">钉</span>
                  {it.title || '未命名'}
                </button>
              ))}
            </div>
          ) : null}

          {recent.length ? (
            recent.map((it) => (
              <button key={it.id} className="recent-row" onClick={() => onOpen(it.id)}>
                <span className="recent-title">{it.title || '未命名'}</span>
                <span className="recent-meta">
                  {it.isGenerating ? '正在写…' : rel(it.updateAt)}
                </span>
              </button>
            ))
          ) : (
            <div className="home-empty">
              {mode === 'offline' ? '这份备份里没有会话' : '还没有会话。点「新开一段」，它会在手机上一起建好。'}
            </div>
          )}
        </section>
      </main>

      <footer className="home-foot">
        <span>同一局域网 · 同一份真源</span>
        <span className="foot-rule" />
        <span>{mode === 'offline' ? '只读快照' : '手机端计算，电脑只是另一扇窗'}</span>
      </footer>
    </div>
  )
}
