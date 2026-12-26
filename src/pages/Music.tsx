// 音乐：手机 assets 里那六条雾室里的氛围声，桌面上可以直接放。
// 「私语唱片」放的是手机本地的歌，那些歌没跟着过来，这一页只管雾室。
import React, { useEffect, useRef, useState } from 'react'
import type { Conn } from '../types'
import { assetUrl } from '../api'
import { Fail, Frame } from './Frame'

type Props = {
  conn: Conn | null
  offline: boolean
  onBack: () => void
  wallpaper?: string | null
  wallOpacity?: number
}

const RECORDS = [
  { key: 'rain', cn: '雨', en: 'RAIN', note: '窗外的雨落了一夜，屋里没开灯' },
  { key: 'forest', cn: '林', en: 'FOREST', note: '松针与风，很远的地方有鸟' },
  { key: 'sea', cn: '海', en: 'SEA', note: '退潮之后，滩上留着水声' },
  { key: 'cafe', cn: '咖啡', en: 'CAFE', note: '杯子碰盘的细响，人声压得很低' },
  { key: 'thunder', cn: '雷', en: 'THUNDER', note: '雨前的闷雷，一趟一趟逼近' },
  { key: 'train', cn: '车站', en: 'STATION', note: '末班车进站，风把报站吹散' },
]

export function MusicPage({ conn, offline, onBack, wallpaper, wallOpacity }: Props) {
  const audio = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const [vol, setVol] = useState(0.6)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!audio.current) return
    audio.current.volume = vol
  }, [vol, playing])

  function play(key: string) {
    if (!conn) return
    const el = audio.current
    if (!el) return
    if (playing === key) {
      el.pause()
      setPlaying(null)
      return
    }
    setError('')
    el.src = assetUrl(conn, `ambient/${key}.m4a`)
    el.volume = vol
    el.play()
      .then(() => setPlaying(key))
      .catch((e) => {
        setError(`放不出声：${String(e)}`)
        setPlaying(null)
      })
  }

  if (offline) {
    return (
      <Frame title="音乐" en="MUSIC" onBack={onBack} wallpaper={wallpaper} wallOpacity={wallOpacity}>
        <Fail text="离线快照里没有音轨。雾室的声音是从手机那边流过来的。" />
      </Frame>
    )
  }

  return (
    <Frame
      title="音乐"
      en="MUSIC"
      note="雾室 · 六张"
      onBack={onBack}
      wallpaper={wallpaper}
      wallOpacity={wallOpacity}
      actions={
        <div className="vol">
          <span className="vol-cap">音量</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={vol}
            onChange={(e) => setVol(Number(e.target.value))}
          />
        </div>
      }
    >
      <audio ref={audio} onEnded={() => setPlaying(null)} />
      {error ? <div className="page-tail warn">{error}</div> : null}
      <div className="records">
        {RECORDS.map((r) => (
          <button
            key={r.key}
            className={`record${playing === r.key ? ' spinning' : ''}`}
            onClick={() => play(r.key)}
          >
            <span className="disc">
              <span className="disc-hole" />
            </span>
            <span className="record-copy">
              <span className="record-cn">{r.cn}</span>
              <span className="record-en">{r.en}</span>
              <span className="record-note">{playing === r.key ? '正在唱 · 再点一下停住' : r.note}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="page-tail">
        「私语唱片」里放的是手机本地的歌，那些文件留在手机上；桌面这版只有雾室这六张。
      </div>
    </Frame>
  )
}
