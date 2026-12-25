// 用 CDP 驱动 Electron 做端到端冒烟：点「新对话」→ 输入 → 寄出 → 等手机端落库
// 用法：先起 mock，再 `electron . --remote-debugging-port=9333`，然后 node scripts/cdp-smoke.mjs
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const targets = await (await fetch('http://127.0.0.1:9333/json')).json()
const page = targets.find((t) => t.type === 'page')
if (!page) throw new Error('no page target')

const ws = new WebSocket(page.webSocketDebuggerUrl)
let seq = 0
const pending = new Map()
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data)
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg)
    pending.delete(msg.id)
  }
})
await new Promise((r) => ws.addEventListener('open', r))

const evalJs = (expression) =>
  new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, (m) => {
      if (m.error) return reject(new Error(JSON.stringify(m.error)))
      resolve(m.result?.result?.value)
    })
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
  })

// 1. 点新对话
await evalJs(`document.querySelector('.new-chat').click(); 'clicked'`)
await sleep(300)
console.log('head:', await evalJs(`document.querySelector('.chat-head .title')?.textContent ?? '(none)'`))

// 2. 往输入框塞字（React 受控组件要走原生 setter + input 事件）
const text = '从电脑这边开的一句'
await evalJs(`(() => {
  const ta = document.querySelector('.composer textarea')
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  setter.call(ta, ${JSON.stringify(text)})
  ta.dispatchEvent(new Event('input', { bubbles: true }))
  return ta.value
})()`)
await sleep(200)

// 3. 寄出
await evalJs(`document.querySelector('.composer button.primary').click(); 'sent'`)
await sleep(4200)

console.log('title:', await evalJs(`document.querySelector('.chat-head .title')?.textContent ?? '(none)'`))
console.log('sub:', await evalJs(`document.querySelector('.chat-head .sub')?.textContent ?? '(none)'`))
console.log('list rows:', await evalJs(`[...document.querySelectorAll('.row-title')].map(e=>e.textContent).join(' | ')`))
console.log('thread:', await evalJs(`[...document.querySelectorAll('.msg .body')].map(e=>e.innerText.replace(/\\n/g,' / ')).join(' || ')`))
console.log('shot:', await evalJs(`(() => { const b = document.querySelector('canvas'); return 'ok' })()`))
ws.close()
