// 桌面端主页：只放「进来」和「去哪」两件事。
// 不列会话、不铺聊天内容——想看哪一柜，点那块牌子进那一页。
// 数据全部来自手机那一份，这里不另存。
import React from 'react'

type Tile = {
  key: string
  cn: string
  en: string
  note: string
}

const TILES: Tile[] = [
  { key: 'memory', cn: '记忆柜', en: 'MEMORY', note: '助手记下的事' },
  { key: 'ledger', cn: '烛火账', en: 'LEDGER', note: '点过多少盏灯' },
  { key: 'companion', cn: '伴生', en: 'COMPANION', note: '谁在说话' },
  { key: 'favorite', cn: '收藏', en: 'FAVORITE', note: '收起来的句' },
  { key: 'music', cn: '音乐', en: 'MUSIC', note: '私语唱片 + 雾室' },
  { key: 'rite', cn: '咒文', en: 'RITES', note: '注入与世界书' },
  { key: 'tide', cn: '心潮', en: 'TIDE', note: '此刻的念' },
  { key: 'providers', cn: '服务商', en: 'PROVIDER', note: '密钥与地址' },
  { key: 'speech', cn: '发声', en: 'SPEECH', note: '语速与音色' },
  { key: 'pact', cn: '机枢', en: 'PACT', note: '连接与设置' },
]

type Props = {
  mode: 'live' | 'offline'
  live: 'open' | 'closed' | 'error' | 'idle'
  count: number
  note: string
  imported: number | null
  importBusy: boolean
  offlineReady: boolean
  wallpaper: string | null
  wallOpacity: number
  assistantName: string
  onEnterChat: () => void
  onNew: () => void
  onSearch: () => void
  onConnect: () => void
  onImport: () => void
  onTile: (key: string) => void
}

export function Home({
  mode,
  live,
  count,
  note,
  imported,
  importBusy,
  offlineReady,
  wallpaper,
  wallOpacity,
  assistantName,
  onEnterChat,
  onNew,
  onSearch,
  onConnect,
  onImport,
  onTile,
}: Props) {
  return (
    <div className="home">
      {wallpaper ? <div className="wp" style={{ backgroundImage: `url("${wallpaper}")`, opacity: wallOpacity }} /> : null}
      <header className="home-top">
        <div className="wordmark">Silvermint</div>
        <div className="home-state">
          <span className={`dot ${mode === 'offline' ? 'closed' : live}`} />
          {mode === 'offline' ? '备份快照 · 只读' : live === 'open' ? `${assistantName || '手机端'} · 已连` : '手机端 · 断开'}
        </div>
        <div className="home-keys">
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
          <div className="hero-line">
            {count > 0 ? `那里存着 ${count} 段` : '还空着，等你开第一段'}
          </div>
          <div className="hero-sub">
            电脑上说的每一句都直接落回手机那一份。
            <br />
            这里没有第二份数据，也不需要合并。
          </div>

          <div className="hero-plates">
            <button className="plate" onClick={onEnterChat} disabled={mode === 'offline' && count === 0}>
              <span className="plate-script">Enter the Dream</span>
              <span className="plate-note">进入对话层</span>
            </button>
            <button className="plate thin" onClick={onNew} disabled={mode === 'offline'}>
              <span className="plate-thin">新开一段</span>
              <span className="plate-note">手机端会一起建</span>
            </button>
            <button className="plate thin" onClick={onSearch} disabled={mode === 'offline'}>
              <span className="plate-thin">查找</span>
              <span className="plate-note">标题与正文</span>
            </button>
          </div>
          {note && !note.startsWith('已连上') ? <div className="hint home-hint">{note}</div> : null}
        </section>

        <section className="home-menu">
          <div className="sec-head">
            <span className="sec-cn">柜子</span>
            <span className="sec-en">THE CABINETS</span>
          </div>
          <div className="tiles">
            {TILES.map((t) => (
              <button className="tile" key={t.key} onClick={() => onTile(t.key)}>
                <span className="tile-cn">{t.cn}</span>
                <span className="tile-en">{t.en}</span>
                <span className="tile-note">{t.note}</span>
              </button>
            ))}
          </div>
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
