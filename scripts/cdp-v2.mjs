// 桌面端 v2 功能冒烟：分支切换 / 重生成 / 停止 / 改名 / 置顶 / 正文搜索
// 前置：node scripts/mock-phone.mjs 8099，再 electron . --remote-debugging-port=9333
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const targets = await (await fetch('http://127.0.0.1:9333/json')).json()
const page = targets.find((t) => t.type === 'page')
if (!page) throw new Error('no page target')

const ws = new WebSocket(page.webSocketDebuggerUrl)
let seq = 0
const pending = new Map()
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data)
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m)
    pending.delete(m.id)
  }
})
await new Promise((r) => ws.addEventListener('open', r))

const js = (expression) =>
  new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, (m) => (m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result?.result?.value)))
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
  })

const log = (label, got) => console.log(`${label}: ${got}`)

// 0. 主页现在只是菜单：先回主页，再进对话层（Enter the Dream）
await js(`document.querySelector('.back')?.click(); 'ok'`)
await sleep(900)
await js(`document.querySelector('.plate').click(); 'ok'`)
await sleep(1400)

// 1. 打开有两条分支的会话
await js(`[...document.querySelectorAll('.row')].find(r => r.textContent.includes('雾室与唱片')).click(); 'ok'`)
await sleep(1200)
log('分支数', await js(`document.querySelector('.branch-num')?.textContent ?? '(无分支)'`))
log('当前正文', await js(`document.querySelectorAll('.msg.assistant .body')[0]?.innerText.split('\\n')[0] ?? ''`))

// 2. 切到第 2 版
await js(`[...document.querySelectorAll('.branch-key')][1].click(); 'ok'`)
await sleep(900)
log('切换后', await js(`document.querySelector('.branch-num')?.textContent + ' / ' + document.querySelectorAll('.msg.assistant .body')[0]?.innerText.split('\\n')[0]`))

// 3. 再来一次 → 第 3 版
await js(`document.querySelector('.again')?.click(); 'ok'`)
await sleep(1200)
log('重生成后', await js(`document.querySelector('.branch-num')?.textContent + ' / ' + document.querySelectorAll('.msg.assistant .body')[1]?.innerText.split('\\n')[0]`))

// 4. 发送 → 出现「停下」→ 点停下
await js(`(() => {
  const ta = document.querySelector('.composer textarea')
  const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  set.call(ta, '电脑这边发一句')
  ta.dispatchEvent(new Event('input', { bubbles: true }))
  return 'typed'
})()`)
await sleep(150)
await js(`document.querySelector('.composer button.primary').click(); 'sent'`)
await sleep(350)
log('发送中有停下键', await js(`Boolean(document.querySelector('.composer .stop'))`))
await js(`document.querySelector('.composer .stop')?.click(); 'stopped'`)
await sleep(700)
log('停后副标题', await js(`document.querySelector('.chat-head .sub')?.textContent ?? ''`))
log('消息条数', await js(`document.querySelectorAll('.thread .msg').length`))

// 5. 改名
await js(`[...document.querySelectorAll('.head-keys .ghost')].find(b => b.textContent.trim() === '改名').click(); 'ok'`)
await sleep(200)
await js(`(() => {
  const inp = document.querySelector('.title-input')
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  set.call(inp, '檐口 · 改过的名字')
  inp.dispatchEvent(new Event('input', { bubbles: true }))
  inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  return inp.value
})()`)
await sleep(700)
log('改名后标题', await js(`document.querySelector('.chat-head .title')?.textContent ?? ''`))
log('列表标题', await js(`[...document.querySelectorAll('.row-title')].map(e => e.textContent).join(' | ')`))

// 6. 置顶
log('置顶前', await js(`[...document.querySelectorAll('.head-keys .ghost')].map(b => b.textContent.trim()).join(' / ')`))
await js(`[...document.querySelectorAll('.head-keys .ghost')].find(b => /置顶/.test(b.textContent)).click(); 'ok'`)
await sleep(600)
log('置顶后', await js(`[...document.querySelectorAll('.head-keys .ghost')].map(b => b.textContent.trim()).join(' / ')`))

// 7. 正文搜索
await js(`[...document.querySelectorAll('.search-modes .mode')].find(b => b.textContent.trim() === '正文').click(); 'ok'`)
await sleep(300)
await js(`(() => {
  const inp = document.querySelector('.search')
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  set.call(inp, '檐口')
  inp.dispatchEvent(new Event('input', { bubbles: true }))
  return 'q'
})()`)
await sleep(600)
log('正文命中', await js(`[...document.querySelectorAll('.hit')].map(h => h.querySelector('.row-title').textContent + ' ▸ ' + (h.querySelector('.hit-snippet')?.textContent ?? '').slice(0, 24)).join(' // ') || '(空)'`))

ws.close()
