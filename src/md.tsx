import React from 'react'

// 极简 markdown：代码块 / 标题 / 列表 / 粗体斜体。刻意不引入第三方依赖，
// 桌面端第一版只需要"读得舒服"，完整渲染留给后续接 web-ui 的组件。
function inline(text: string, keyBase: string): React.ReactNode[] {
  const out: React.ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const raw = m[0]
    const key = `${keyBase}-${i++}`
    if (raw.startsWith('**')) out.push(<strong key={key}>{raw.slice(2, -2)}</strong>)
    else if (raw.startsWith('`')) out.push(<code key={key}>{raw.slice(1, -1)}</code>)
    else out.push(<em key={key}>{raw.slice(1, -1)}</em>)
    last = m.index + raw.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const blocks: React.ReactNode[] = []
  let i = 0
  let k = 0

  while (i < lines.length) {
    const line = lines[i]
    if (line.trimStart().startsWith('```')) {
      const lang = line.trim().slice(3).trim()
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) body.push(lines[i++])
      i++
      blocks.push(
        <pre key={k++} className="md-code" data-lang={lang || undefined}>
          <code>{body.join('\n')}</code>
        </pre>,
      )
      continue
    }
    if (/^#{1,6}\s/.test(line)) {
      const level = line.match(/^#+/)![0].length
      const content = line.replace(/^#+\s*/, '')
      blocks.push(
        <div key={k++} className={`md-h md-h${level}`}>
          {inline(content, `h${k}`)}
        </div>,
      )
      i++
      continue
    }
    if (/^[-*]\s/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^[-*]\s/.test(lines[i])) items.push(lines[i++].replace(/^[-*]\s*/, ''))
      blocks.push(
        <ul key={k++} className="md-ul">
          {items.map((it, idx) => (
            <li key={idx}>{inline(it, `li${k}-${idx}`)}</li>
          ))}
        </ul>,
      )
      continue
    }
    if (line.trim() === '') {
      i++
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() !== '' && !/^(#{1,6}\s|[-*]\s|```)/.test(lines[i])) para.push(lines[i++])
    blocks.push(
      <p key={k++} className="md-p">
        {inline(para.join('\n'), `p${k}`)}
      </p>,
    )
  }
  return <div className="md">{blocks}</div>
}
