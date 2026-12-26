// 各功能页共用的页面框：一条细顶栏 + 页面正文。
// 顶栏只放「回来」、页名、以及这一页自己的动作，不掺聊天内容。
import React from 'react'

type Props = {
  title: string
  en: string
  note?: string
  onBack: () => void
  actions?: React.ReactNode
  wallpaper?: string | null
  wallOpacity?: number
  children: React.ReactNode
}

export function Frame({ title, en, note, onBack, actions, wallpaper, wallOpacity, children }: Props) {
  return (
    <div className="page">
      {wallpaper ? <div className="wp" style={{ backgroundImage: `url("${wallpaper}")`, opacity: wallOpacity }} /> : null}
      <header className="page-top">
        <button className="back" onClick={onBack} title="回主页">
          ←
        </button>
        <div className="page-title">
          <span className="sec-cn">{title}</span>
          <span className="sec-en">{en}</span>
        </div>
        {note ? <span className="page-note">{note}</span> : null}
        <div className="page-actions">{actions}</div>
      </header>
      <main className="page-body">{children}</main>
    </div>
  )
}

export function Empty({ text }: { text: string }) {
  return <div className="page-empty">{text}</div>
}

export function Loading({ text = '正在从手机取…' }: { text?: string }) {
  return <div className="page-empty quiet">{text}</div>
}

export function Fail({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="page-empty">
      {text}
      {onRetry ? (
        <button className="ghost inline" onClick={onRetry}>
          再试一次
        </button>
      ) : null}
    </div>
  )
}
