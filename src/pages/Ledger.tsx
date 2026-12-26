// 烛火账：这一路点过多少盏灯。数字全部现算自手机那一份，桌面不另记。
import React, { useEffect, useState } from 'react'
import type { Conn, Stats } from '../types'
import { getStats } from '../api'
import { Fail, Frame, Loading } from './Frame'

type Props = {
  conn: Conn | null
  offline: boolean
  onBack: () => void
  wallpaper?: string | null
  wallOpacity?: number
}

function day(ts: number | null) {
  if (!ts) return '—'
  return new Date(ts).toLocaleDateString('zh-CN')
}

export function LedgerPage({ conn, offline, onBack, wallpaper, wallOpacity }: Props) {
  const [stats, setStats] = useState<Stats | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'fail'>('loading')
  const [error, setError] = useState('')

  async function load() {
    if (!conn) return
    setState('loading')
    try {
      setStats(await getStats(conn))
      setState('ready')
    } catch (e) {
      setError(String(e))
      setState('fail')
    }
  }

  useEffect(() => {
    if (offline) {
      setState('fail')
      setError('离线快照里没有烛火账。')
      return
    }
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn?.base, offline])

  const peak = Math.max(1, ...(stats?.recentDays.map((d) => d.messages) ?? [1]))

  return (
    <Frame
      title="烛火账"
      en="LEDGER"
      note={stats ? `自 ${day(stats.firstAt)} 起` : undefined}
      onBack={onBack}
      wallpaper={wallpaper}
      wallOpacity={wallOpacity}
    >
      {state === 'loading' ? <Loading /> : null}
      {state === 'fail' ? <Fail text={error} onRetry={offline ? undefined : load} /> : null}
      {state === 'ready' && stats ? (
        <div className="ledger">
          <section className="figures">
            <div className="figure">
              <span className="figure-num">{stats.conversations}</span>
              <span className="figure-cap">段对话</span>
            </div>
            <div className="figure">
              <span className="figure-num">{stats.messages}</span>
              <span className="figure-cap">句来回</span>
            </div>
            <div className="figure">
              <span className="figure-num">{stats.days}</span>
              <span className="figure-cap">天有灯</span>
            </div>
            <div className="figure">
              <span className="figure-num">{stats.memories}</span>
              <span className="figure-cap">条记忆</span>
            </div>
            <div className="figure">
              <span className="figure-num">{stats.favorites}</span>
              <span className="figure-cap">件收藏</span>
            </div>
            <div className="figure">
              <span className="figure-num">{stats.pinned}</span>
              <span className="figure-cap">枚钉住</span>
            </div>
          </section>

          <section className="trend">
            <div className="sec-head">
              <span className="sec-cn">近来的火苗</span>
              <span className="sec-en">LAST 30 DAYS</span>
            </div>
            {stats.recentDays.length ? (
              <div className="bars">
                {stats.recentDays.map((d, i, all) => (
                  <div className="bar-col" key={d.date} title={`${d.date} · ${d.messages} 句`}>
                    <span className="bar" style={{ height: `${Math.max(2, (d.messages / peak) * 100)}%` }} />
                    {i % 5 === 0 || i === all.length - 1 ? <span className="bar-day">{d.date.slice(5)}</span> : null}
                  </div>
                ))}
              </div>
            ) : (
              <div className="page-empty quiet">还没有点过的日子</div>
            )}
          </section>

          <section className="ledger-foot">
            <span>最后一盏 {day(stats.lastAt)}</span>
            <span className="foot-rule" />
            <span>这些数字每一页都现算，手机那边才是账本</span>
          </section>
        </div>
      ) : null}
    </Frame>
  )
}
