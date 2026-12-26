// 咒文：模式注入与世界书。桌面端只摊开给你看，改内容仍然回手机。
import React, { useEffect, useState } from 'react'
import type { Conn, Rites } from '../types'
import { getRites, patchRite } from '../api'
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
  const [draft, setDraft] = useState<{ kind: 'mode' | 'lorebook' | 'entry'; id: string; entryId?: string; name: string; content: string } | null>(null)
  const [saving, setSaving] = useState(false)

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

  function begin(kind: 'mode' | 'lorebook' | 'entry', id: string, name: string, content: string, entryId?: string) {
    setDraft({ kind, id, entryId, name, content })
  }

  async function saveDraft() {
    if (!conn || !draft) return
    setSaving(true)
    try {
      const ok = await patchRite(conn, {
        kind: draft.kind,
        id: draft.id,
        entryId: draft.entryId,
        name: draft.name,
        content: draft.content,
      })
      if (ok) {
        setDraft(null)
        await load()
      }
    } finally {
      setSaving(false)
    }
  }

  async function toggle(kind: 'mode' | 'lorebook' | 'entry', id: string, enabled: boolean, entryId?: string) {
    if (!conn) return
    await patchRite(conn, { kind, id, entryId, enabled })
    await load()
  }

  const editing = (kind: string, id: string, entryId?: string) =>
    draft && draft.kind === kind && draft.id === id && (entryId ? draft.entryId === entryId : !draft.entryId)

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
              {open === r.id ? (
                editing('mode', r.id) ? (
                  <div className="rite-edit">
                    <input
                      className="rite-name-input"
                      value={draft!.name}
                      placeholder="名字"
                      onChange={(e) => setDraft({ ...draft!, name: e.target.value })}
                    />
                    <textarea
                      className="prompt-area"
                      rows={5}
                      value={draft!.content}
                      onChange={(e) => setDraft({ ...draft!, content: e.target.value })}
                    />
                    <div className="msg-edit-keys">
                      <button className="ghost save" disabled={saving} onClick={() => void saveDraft()}>
                        存回手机
                      </button>
                      <button className="ghost" onClick={() => setDraft(null)}>
                        算了
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rite-edit">
                    <pre className="rite-text">{r.content || '（空）'}</pre>
                    <div className="msg-edit-keys">
                      <button className="ghost tiny" onClick={() => begin('mode', r.id, r.name, r.content)}>
                        改
                      </button>
                      <button className="ghost tiny" onClick={() => void toggle('mode', r.id, !r.enabled)}>
                        {r.enabled ? '停用' : '启用'}
                      </button>
                    </div>
                  </div>
                )
              ) : null}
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
                  <div className="msg-edit-keys">
                    <button className="ghost tiny" onClick={() => begin('lorebook', b.id, b.name, b.description)}>
                      改这本题解
                    </button>
                    <button className="ghost tiny" onClick={() => void toggle('lorebook', b.id, !b.enabled)}>
                      {b.enabled ? '停用' : '启用'}
                    </button>
                  </div>
                  {b.description ? <div className="rite-desc">{b.description}</div> : null}
                  {b.entries.map((e) => (
                    <div className="rite-entry" key={e.id}>
                      <div className="rite-entry-head">
                        <span>{e.name || '未命名'}</span>
                        {e.keywords.length ? <span className="rite-kw">{e.keywords.join(' / ')}</span> : null}
                      </div>
                      {editing('entry', b.id, e.id) ? (
                        <div className="rite-edit">
                          <input
                            className="rite-name-input"
                            value={draft!.name}
                            onChange={(ev) => setDraft({ ...draft!, name: ev.target.value })}
                          />
                          <textarea
                            className="prompt-area"
                            rows={5}
                            value={draft!.content}
                            onChange={(ev) => setDraft({ ...draft!, content: ev.target.value })}
                          />
                          <div className="msg-edit-keys">
                            <button className="ghost save" disabled={saving} onClick={() => void saveDraft()}>
                              存回手机
                            </button>
                            <button className="ghost" onClick={() => setDraft(null)}>
                              算了
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <pre className="rite-text">{e.content || '（空）'}</pre>
                          <div className="msg-edit-keys">
                            <button className="ghost tiny" onClick={() => begin('entry', b.id, e.name, e.content, e.id)}>
                              改
                            </button>
                            <button className="ghost tiny" onClick={() => void toggle('entry', b.id, !e.enabled, e.id)}>
                              {e.enabled ? '停用' : '启用'}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              ) : null}
            </article>
          ))}
        </section>
      ) : null}

      <div className="page-tail">改的是手机那份；哪条注入挂在哪位伴生身上，在「伴生」页里选。条目要新加、关键词要改，仍回手机。</div>
    </Frame>
  )
}
