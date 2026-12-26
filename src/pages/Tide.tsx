// 心潮：那台跑在手机上的服务，此刻的念与五条驱力。
import React, { useEffect, useState } from 'react'
import type { Drive, Now } from '../types'
import { xinchaoDrives, xinchaoNow } from '../api'
import { Fail, Frame, Loading } from './Frame'

type Props = {
  xBase: string
  xToken: string
  onBack: () => void
  wallpaper?: string | null
  wallOpacity?: number
  onOpenSettings: () => void
}

export function TidePage({ xBase, xToken, onBack, wallpaper, wallOpacity, onOpenSettings }: Props) {
  const [now, setNow] = useState<Now | null>(null)
  const [drives, setDrives] = useState<Drive[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'fail'>('loading')

  useEffect(() => {
    let alive = true
    async function load() {
      if (!xBase.trim()) {
        setState('fail')
        return
      }
      const n = await xinchaoNow(xBase, xToken)
      const d = await xinchaoDrives(xBase, xToken)
      if (!alive) return
      setNow(n)
      setDrives(d)
      setState(n ? 'ready' : 'fail')
    }
    void load()
    const t = window.setInterval(() => void load(), 30000)
    return () => {
      alive = false
      window.clearInterval(t)
    }
  }, [xBase, xToken])

  return (
    <Frame
      title="心潮"
      en="TIDE"
      note={xBase ? xBase.replace(/^http:\/\//, '') : '未配置'}
      onBack={onBack}
      wallpaper={wallpaper}
      wallOpacity={wallOpacity}
    >
      {state === 'loading' ? <Loading text="正在问心潮…" /> : null}
      {state === 'fail' ? (
        <Fail text="连不上心潮。地址与令牌在「机枢」里填，服务通常跑在手机 18110 端口。" onRetry={onOpenSettings} />
      ) : null}
      {state === 'ready' && now ? (
        <div className="tide">
          <div className="tide-eyebrow">此刻的念</div>
          <pre className="tide-text">{now.text}</pre>
          {drives.length ? (
            <div className="tide-drives">
              {drives.map((d) => (
                <div className="tide-drive" key={d.key}>
                  <span className="tide-name">{d.name}</span>
                  <span className="tide-bar">
                    <i style={{ width: `${Math.min(100, Math.max(0, (d.level ?? 0) * 100))}%` }} />
                  </span>
                  <span className="tide-lv">{Math.round((d.level ?? 0) * 100)}</span>
                </div>
              ))}
            </div>
          ) : null}
          {drives.some((d) => d.line) ? (
            <div className="tide-lines">
              {drives
                .filter((d) => d.line)
                .map((d) => (
                  <div className="tide-line" key={`${d.key}-line`}>
                    <span className="tide-line-name">{d.name}</span>
                    <span>{d.line}</span>
                  </div>
                ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </Frame>
  )
}
