// 咒文：模式注入与世界书。桌面端只摊开给你看，改内容仍然回手机。
import React, { useEffect, useState } from 'react'
import type { Conn, Rites } from '../types'
import { getRites } from '../api'
import { Empty, Fail, Frame, Loading } from './Frame'

type Props = {
  conn: Conn | null
  offline: boolean
  onBack: () => void
  wallpaper?: string | null
  wallOpacity?: number
}

export function RitePage({ conn, offline, onBack, wallpaper, wallOpacity }: Props) {
  const [rites, setRites] = useState<Rites | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'fail'>('loading')
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  async function load() {
    if (!conn) return
    setState('loading')
    try {
      setRites(await getRites(conn))
      setState('ready')
    } catch (e) {
      setError(String(e))
      setState('fail')
    }
  }

  useEffect(() => {
    if (offline) {
      setState('fail')
      setError('离线快照里没有咒文。')
      return
    }
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn?.base, offline])

  const total = (rites?.modeInjections.length ?? 0) + (rites?.lorebooks.length ?? 0)

  return (
    <Frame
      title="咒文"
      en="RITES"
      note={state === 'ready' ? `${rites?.modeInjections.length ?? 0} 条注入 · ${rites?.lorebooks.length ?? 0} 本世界书` : undefined}
      onBack={onBack}
      wallpaper={wallpaper}
      wallOpacity={wallOpacity}
    >
      {state === 'loading' ? <Loading /> : null}
      {state === 'fail' ? <Fail text={error} onRetry={offline ? undefined : load} /> : null}
      {state === 'ready' && total === 0 ? <Empty text="还没有咒文。在手机的「咒文」页里写第一条注入。" /> : null}

      {state === 'ready' && rites?.modeInjections.length ? (
        <section className="rite-sec">
          <div className="sec-head">
            <span className="sec-cn">模式注入</span>
            <span className="sec-en">INJECTION</span>
          </div>
          {rites.modeInjections.map((r) => (
            <article className={`rite${open === r.id ? ' open' : ''}`} key={r.id}>
              <button className="rite-head" onClick={() => setOpen(open === r.id ? null : r.id)}>
                <span className="rite-name">{r.name || '未命名'}</span>
                <span className="rite-where">{r.position}</span>
                {r.enabled ? null : <span className="rite-off">已停用</span>}
              </button>
              {open === r.id ? <pre className="rite-text">{r.content || '（空）'}</pre> : null}
            </article>
          ))}
        </section>
      ) : null}

      {state === 'ready' && rites?.lorebooks.length ? (
        <section className="rite-sec">
          <div className="sec-head">
            <span className="sec-cn">世界书</span>
            <span className="sec-en">LOREBOOK</span>
          </div>
          {rites.lorebooks.map((b) => (
            <article className={`rite${open === b.id ? ' open' : ''}`} key={b.id}>
              <button className="rite-head" onClick={() => setOpen(open === b.id ? null : b.id)}>
                <span className="rite-name">{b.name || '未命名'}</span>
                <span className="rite-where">{b.entries.length} 条目</span>
                {b.enabled ? null : <span className="rite-off">已停用</span>}
              </button>
              {open === b.id ? (
                <div className="rite-book">
                  {b.description ? <div className="rite-desc">{b.description}</div> : null}
                  {b.entries.map((e) => (
                    <div className="rite-entry" key={e.id}>
                      <div className="rite-entry-head">
                        <span>{e.name || '未命名'}</span>
                        {e.keywords.length ? <span className="rite-kw">{e.keywords.join(' / ')}</span> : null}
                      </div>
                      <pre className="rite-text">{e.content || '（空）'}</pre>
                    </div>
                  ))}
                </div>
              ) : null}
            </article>
          ))}
        </section>
      ) : null}

      <div className="page-tail">桌面端只读。哪条注入挂在哪位伴生身上，可以在「伴生」页里看数字，改还是回手机。</div>
    </Frame>
  )
}
