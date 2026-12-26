// 服务商与发声：手机上那几栏配置，这里照同一份字段渲染。
// 电话那侧只报「有哪些栏、值是什么」，电脑不猜类型，密钥一律打码显示。
import React, { useEffect, useState } from 'react'
import type { Conn, ConfigField, Provider, SpeechProvider } from '../types'
import { getProviders, getSpeech, updateProvider, updateSpeech } from '../api'
import { Empty, Fail, Frame, Loading } from './Frame'

type Props = {
  conn: Conn | null
  offline: boolean
  onBack: () => void
  wallpaper?: string | null
  wallOpacity?: number
}

type Row = {
  id: string
  type: string
  name: string
  on: boolean
  onLabel: string
  fields: ConfigField[]
}

function draftsOf(rows: Row[]) {
  const out: Record<string, { name: string; on: boolean; fields: Record<string, string> }> = {}
  for (const r of rows) {
    out[r.id] = { name: r.name, on: r.on, fields: Object.fromEntries(r.fields.map((f) => [f.key, f.value])) }
  }
  return out
}

function Shell({
  kind,
  conn,
  offline,
  onBack,
  wallpaper,
  wallOpacity,
}: Props & { kind: 'providers' | 'speech' }) {
  const isSpeech = kind === 'speech'
  const [rows, setRows] = useState<Row[]>([])
  const [drafts, setDrafts] = useState<Record<string, { name: string; on: boolean; fields: Record<string, string> }>>({})
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'fail'>('idle')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  async function load() {
    if (!conn) return
    setState('loading')
    try {
      const list = isSpeech ? await getSpeech(conn) : await getProviders(conn)
      const mapped: Row[] = isSpeech
        ? (list as SpeechProvider[]).map((p) => ({
            id: p.id,
            type: p.type,
            name: p.name,
            on: p.selected,
            onLabel: p.selected ? '正在用' : '用这个',
            fields: p.fields,
          }))
        : (list as Provider[]).map((p) => ({
            id: p.id,
            type: p.type,
            name: p.name,
            on: p.enabled,
            onLabel: p.enabled ? '开着' : '关着',
            fields: p.fields,
          }))
      setRows(mapped)
      setDrafts(draftsOf(mapped))
      setState('ready')
    } catch (e) {
      setError(String(e))
      setState('fail')
    }
  }

  useEffect(() => {
    if (offline) {
      setState('fail')
      setError('离线快照里没有这些配置。回主页连上手机再看。')
      return
    }
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn?.base, offline, kind])

  function setDraft(id: string, patch: Partial<{ name: string; on: boolean; fields: Record<string, string> }>) {
    setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }))
  }

  async function save(r: Row) {
    if (!conn) return
    const d = drafts[r.id]
    if (!d) return
    setBusy(r.id)
    try {
      if (isSpeech) {
        const changed: Record<string, string> = {}
        for (const f of r.fields) if (f.value !== d.fields[f.key]) changed[f.key] = d.fields[f.key]
        const ok = await updateSpeech(conn, r.id, { name: d.name, fields: changed, select: d.on && !r.on })
        if (ok) {
          setSaved(r.id)
          await load()
        }
      } else {
        const changed: Record<string, string> = {}
        for (const f of r.fields) if (f.value !== d.fields[f.key]) changed[f.key] = d.fields[f.key]
        const ok = await updateProvider(conn, r.id, { name: d.name, enabled: d.on, fields: changed })
        if (ok) {
          setSaved(r.id)
          await load()
        }
      }
    } finally {
      setBusy(null)
    }
  }

  return (
    <Frame
      title={isSpeech ? '发声' : '服务商'}
      en={isSpeech ? 'SPEECH' : 'PROVIDER'}
      note={state === 'ready' ? `${rows.length} 家` : undefined}
      onBack={onBack}
      wallpaper={wallpaper}
      wallOpacity={wallOpacity}
    >
      {state === 'loading' ? <Loading /> : null}
      {state === 'fail' ? <Fail text={error} onRetry={offline ? undefined : load} /> : null}
      {state === 'ready' && rows.length === 0 ? <Empty text="手机那边还没配。" /> : null}
      {state === 'ready'
        ? rows.map((r) => {
            const d = drafts[r.id] ?? { name: r.name, on: r.on, fields: {} }
            return (
              <section className="provider" key={r.id}>
                <div className="provider-head">
                  <span className="provider-type">{r.type}</span>
                  <input
                    className="provider-name"
                    value={d.name}
                    onChange={(e) => setDraft(r.id, { name: e.target.value })}
                  />
                  <button className="ghost tiny mode" onClick={() => setDraft(r.id, { on: !d.on })}>
                    {isSpeech ? (d.on ? '正在用' : '用这个') : d.on ? '开着' : '关着'}
                  </button>
                </div>
                {r.fields.map((f) => (
                  <label className="field" key={f.key}>
                    <span>{f.label}</span>
                    <input
                      type={f.secret ? 'password' : 'text'}
                      value={d.fields[f.key] ?? ''}
                      placeholder={f.secret ? '没填' : ''}
                      onChange={(e) => setDraft(r.id, { fields: { ...d.fields, [f.key]: e.target.value } })}
                    />
                  </label>
                ))}
                {r.fields.length === 0 ? <div className="opt-hint">这家没有可以在电脑上改的栏。</div> : null}
                <div className="msg-edit-keys">
                  <button className="ghost save" disabled={busy === r.id} onClick={() => void save(r)}>
                    {busy === r.id ? '写回中…' : '存回手机'}
                  </button>
                  {saved === r.id ? <span className="edit-note">写回手机了</span> : null}
                </div>
              </section>
            )
          })
        : null}
      <div className="page-tail">
        {isSpeech
          ? '改的是手机那台的发声设置；电脑上的朗读仍走 Chrome 自带的那把嗓子，两处各管各的。'
          : '密钥与地址都写回手机；电脑不留副本。'}
      </div>
    </Frame>
  )
}

export function ProvidersPage(props: Props) {
  return <Shell {...props} kind="providers" />
}

export function SpeechPage(props: Props) {
  return <Shell {...props} kind="speech" />
}
