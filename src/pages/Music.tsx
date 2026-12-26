// 音乐：两架唱片。
// 「私语唱片」放你电脑里的歌（自己往里加），「雾室」是手机 assets 里那六条氛围声。
// 只有一个播放器，两架共用，切过去就停上一首。
import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { Conn } from '../types'
import { assetUrl } from '../api'
import { localMusic, type LocalTrack } from '../localMusic'
import { Frame } from './Frame'

type Props = {
  conn: Conn | null
  offline: boolean
  onBack: () => void
  wallpaper?: string | null
  wallOpacity?: number
  /** 手机上的 AI 点过来的指令（播放 / 暂停 / 停），带 n 保证每回都触发 */
  cmd?: { kind: 'play' | 'pause' | 'stop'; id?: string; title?: string; n: number } | null
}

const AMBIENT = [
  { key: 'rain', cn: '雨', en: 'RAIN', note: '窗外的雨落了一夜，屋里没开灯' },
  { key: 'forest', cn: '林', en: 'FOREST', note: '松针与风，很远的地方有鸟' },
  { key: 'sea', cn: '海', en: 'SEA', note: '退潮之后，滩上留着水声' },
  { key: 'cafe', cn: '咖啡', en: 'CAFE', note: '杯子碰盘的细响，人声压得很低' },
  { key: 'thunder', cn: '雷', en: 'THUNDER', note: '雨前的闷雷，一趟一趟逼近' },
  { key: 'train', cn: '车站', en: 'STATION', note: '末班车进站，风把报站吹散' },
]

type NowPlaying = { kind: 'local'; id: string; title: string } | { kind: 'ambient'; key: string; cn: string }

function clock(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export function MusicPage({ conn, offline, onBack, wallpaper, wallOpacity, cmd }: Props) {
  const audio = useRef<HTMLAudioElement | null>(null)
  const [tracks, setTracks] = useState<LocalTrack[]>([])
  const [now, setNow] = useState<NowPlaying | null>(null)
  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState(0)
  const [dur, setDur] = useState(0)
  const [vol, setVol] = useState(0.65)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // 定时停播：手机端那套 15 → 30 → 60 → 关，这里一样
  const [sleepStep, setSleepStep] = useState(0)
  const [sleepLeft, setSleepLeft] = useState(0)
  const sleepEnd = useRef<number | null>(null)
  const doneCmd = useRef(0)
  const [mcpInfo, setMcpInfo] = useState<{ running: boolean; port: number; url: string; ip: string; token: string; error: string } | null>(null)

  const localReady = localMusic.available()
  const index = useMemo(() => tracks.findIndex((t) => t.id === (now?.kind === 'local' ? now.id : '')), [tracks, now])

  async function reload() {
    if (!localReady) return
    setTracks(await localMusic.list())
  }

  useEffect(() => {
    void reload()
    void window.silk?.mcpInfo?.().then(setMcpInfo)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // AI 从手机上点的歌：直接在电脑这边放出来
  // 翻到这一页时曲库可能还没读回来，所以等 tracks 到位再放，且同一条指令只执行一次
  useEffect(() => {
    if (!cmd) return
    if (cmd.kind === 'play') {
      if (!tracks.length || doneCmd.current === cmd.n) return
      const hit =
        (cmd.id ? tracks.find((t) => t.id === cmd.id) : null) ||
        (cmd.title
          ? tracks.find((t) => t.title.toLowerCase() === cmd.title!.toLowerCase()) ||
            tracks.find((t) => t.title.toLowerCase().includes(cmd.title!.toLowerCase()))
          : null)
      if (!hit) return
      doneCmd.current = cmd.n
      startLocal(hit)
      return
    }
    if (doneCmd.current === cmd.n) return
    doneCmd.current = cmd.n
    audio.current?.pause()
    setPlaying(false)
    if (cmd.kind === 'stop') setNow(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cmd?.n, tracks.length])

  useEffect(() => {
    const el = audio.current
    if (el) el.volume = vol
  }, [vol, now])

  // 倒计时到点就暂停
  useEffect(() => {
    if (sleepStep === 0) {
      sleepEnd.current = null
      setSleepLeft(0)
      return
    }
    const mins = [0, 15, 30, 60][sleepStep]
    sleepEnd.current = Date.now() + mins * 60000
    const t = window.setInterval(() => {
      const left = Math.max(0, Math.floor(((sleepEnd.current ?? 0) - Date.now()) / 1000))
      setSleepLeft(left)
      if (left === 0) {
        audio.current?.pause()
        setPlaying(false)
        setSleepStep(0)
        window.clearInterval(t)
      }
    }, 1000)
    return () => window.clearInterval(t)
  }, [sleepStep])

  function startLocal(track: LocalTrack) {
    const el = audio.current
    if (!el) return
    setError('')
    el.src = localMusic.url(track.path)
    el.volume = vol
    el.play()
      .then(() => {
        setNow({ kind: 'local', id: track.id, title: track.title })
        setPlaying(true)
      })
      .catch((e) => {
        setError(`放不出声：${String(e)}（这个文件可能已经不在原处了）`)
        setPlaying(false)
      })
  }

  function startAmbient(item: (typeof AMBIENT)[number]) {
    if (!conn) return
    const el = audio.current
    if (!el) return
    setError('')
    el.src = assetUrl(conn, `ambient/${item.key}.m4a`)
    el.volume = vol
    el.play()
      .then(() => {
        setNow({ kind: 'ambient', key: item.key, cn: item.cn })
        setPlaying(true)
      })
      .catch((e) => {
        setError(`放不出声：${String(e)}`)
        setPlaying(false)
      })
  }

  function toggle() {
    const el = audio.current
    if (!el || !now) return
    if (playing) {
      el.pause()
      setPlaying(false)
    } else {
      el.play()
        .then(() => setPlaying(true))
        .catch(() => setPlaying(false))
    }
  }

  function step(dir: 1 | -1) {
    if (!tracks.length || now?.kind !== 'local') return
    const i = index < 0 ? 0 : index
    const next = (i + dir + tracks.length) % tracks.length
    startLocal(tracks[next])
  }

  async function add(mode: 'files' | 'folder') {
    setBusy(true)
    try {
      const r = await localMusic.add(mode)
      if (r.tracks) setTracks(r.tracks)
      if (!r.ok) setError(r.error ?? '加不进去')
      else if (r.added === 0) setError('没挑到音频文件（mp3 / m4a / flac / wav / ogg 都行）')
    } finally {
      setBusy(false)
    }
  }

  async function remove(t: LocalTrack) {
    const r = await localMusic.remove(t.id)
    if (r.tracks) setTracks(r.tracks)
    if (now?.kind === 'local' && now.id === t.id) {
      audio.current?.pause()
      setPlaying(false)
      setNow(null)
    }
  }

  const body = (ok: boolean) => (
    <>
      <audio
        ref={audio}
        onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDur(e.currentTarget.duration)}
        onEnded={() => {
          if (now?.kind === 'local') step(1)
          else setPlaying(false)
        }}
        onPause={() => setPlaying(false)}
        onPlay={() => setPlaying(true)}
      />
      {error ? <div className="page-tail warn">{error}</div> : null}

      <section className="shelf">
        <div className="sec-head">
          <span className="sec-cn">私语唱片</span>
          <span className="sec-en">WHISPER</span>
          <span className="sec-count">{tracks.length} 首 · 本地</span>
        </div>
        <div className="shelf-tools">
          <button className="ghost" disabled={busy} onClick={() => void add('files')}>
            {busy ? '挑选中…' : '添加歌曲'}
          </button>
          <button className="ghost" disabled={busy} onClick={() => void add('folder')}>
            添加文件夹
          </button>
          <span className="shelf-hint">歌留在你自己的硬盘上，桌面端只记路径</span>
        </div>

        {tracks.length ? (
          <div className="tracks">
            {tracks.map((t, i) => (
              <div
                key={t.id}
                className={`track${now?.kind === 'local' && now.id === t.id ? ' on' : ''}${t.missing ? ' gone' : ''}`}
              >
                <button className="track-main" onClick={() => startLocal(t)}>
                  <span className="track-no">{String(i + 1).padStart(2, '0')}</span>
                  <span className="track-title">{t.title}</span>
                  <span className="track-ext">{t.ext}</span>
                  {t.missing ? <span className="track-gone">文件不在了</span> : null}
                </button>
                <button className="ghost tiny" onClick={() => void remove(t)}>
                  移出
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="page-empty quiet">还没有歌。点「添加歌曲」或「添加文件夹」，从你电脑里挑。</div>
        )}
      </section>

      <section className="shelf">
        <div className="sec-head">
          <span className="sec-cn">雾室</span>
          <span className="sec-en">FOG ROOM</span>
          <span className="sec-count">{conn && ok ? '六张 · 来自手机' : '手机不在线'}</span>
        </div>
        {ok ? (
          <div className="records">
            {AMBIENT.map((r) => (
              <button
                key={r.key}
                className={`record${now?.kind === 'ambient' && now.key === r.key && playing ? ' spinning' : ''}`}
                onClick={() => startAmbient(r)}
              >
                <span className="disc">
                  <span className="disc-hole" />
                </span>
                <span className="record-copy">
                  <span className="record-cn">{r.cn}</span>
                  <span className="record-en">{r.en}</span>
                  <span className="record-note">{r.note}</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="page-empty quiet">雾室的音轨在手机 assets 里，连上手机才能放；私语唱片不受影响。</div>
        )}
      </section>
    </>
  )

  return (
    <Frame
      title="音乐"
      en="MUSIC"
      note={now ? (now.kind === 'local' ? now.title.slice(0, 18) : `雾室 · ${now.cn}`) : undefined}
      onBack={() => {
        audio.current?.pause()
        onBack()
      }}
      wallpaper={wallpaper}
      wallOpacity={wallOpacity}
      actions={
        <div className="vol">
          <span className="vol-cap">音量</span>
          <input type="range" min={0} max={1} step={0.02} value={vol} onChange={(e) => setVol(Number(e.target.value))} />
        </div>
      }
    >
      {now ? (
        <div className="player">
          <div className="player-line">
            <span className="player-title">{now.kind === 'local' ? now.title : `雾室 · ${now.cn}`}</span>
            <span className="player-time">
              {clock(pos)} / {clock(dur)}
            </span>
          </div>
          <div className="player-bar">
            <input
              type="range"
              min={0}
              max={Math.max(1, dur || 1)}
              step={0.5}
              value={Math.min(pos, dur || 1)}
              onChange={(e) => {
                const el = audio.current
                const v = Number(e.target.value)
                if (el) el.currentTime = v
                setPos(v)
              }}
            />
          </div>
          <div className="player-keys">
            <button className="ghost" onClick={() => step(-1)} disabled={now.kind !== 'local' || tracks.length < 2}>
              上一首
            </button>
            <button className="player-toggle" onClick={toggle}>
              {playing ? '停一下' : '接着放'}
            </button>
            <button className="ghost" onClick={() => step(1)} disabled={now.kind !== 'local' || tracks.length < 2}>
              下一首
            </button>
            <button
              className="ghost sleep"
              onClick={() => setSleepStep((s) => (s + 1) % 4)}
              title="放一会儿就自己停"
            >
              {sleepStep === 0 ? '定时停播' : sleepLeft > 0 ? `${Math.ceil(sleepLeft / 60)} 分钟后停` : '定时停播'}
            </button>
          </div>
        </div>
      ) : null}

      {body(Boolean(conn) && !offline)}

      {localReady ? (
        <section className="sec">
          <div className="sec-head">
            <span className="sec-cn">手机那边的 AI 也能点</span>
            <span className="sec-en">MCP</span>
          </div>
          <div className="mcp-line">
            <span className="opt-cap">地址</span>
            <span className="mcp-val">{mcpInfo?.running ? mcpInfo.url : mcpInfo ? `没起来：${mcpInfo.error}` : '…'}</span>
            {mcpInfo?.running ? (
              <button
                className="ghost tiny"
                onClick={() => void navigator.clipboard?.writeText(`${mcpInfo.url}\n令牌：${mcpInfo.token}`)}
              >
                复制
              </button>
            ) : null}
          </div>
          {mcpInfo?.running ? (
            <div className="mcp-line">
              <span className="opt-cap">令牌</span>
              <span className="mcp-val">{mcpInfo.token}</span>
            </div>
          ) : null}
          <div className="page-tail">
            在手机「MCP 设置」里添一个服务器，粘上面这行地址、填令牌，就能让手机上的 AI 直接点这台电脑上的歌。只有这台电脑的曲库走这条路，「雾室」还是手机里那六条。
          </div>
        </section>
      ) : null}

      <div className="page-tail">
        「私语唱片」的曲目只存在这台电脑上，不往手机同步；「雾室」反过来，是手机里的六条，流过来听。心跳与健康、工坊、玩具箱那些仍是手机专属。
      </div>
    </Frame>
  )
}
