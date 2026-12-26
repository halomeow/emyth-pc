// 连接码解析的断言测试：node scripts/test-pairing.mjs
import { encodePair, parsePair } from '../src/pairing.ts'

let pass = 0
let fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) {
    pass++
    console.log(`  ✓ ${name}`)
  } else {
    fail++
    console.log(`  ✗ ${name} ${extra}`)
  }
}

const now = 1766628000000

console.log('正常路径')
{
  const code = encodePair({ endpoints: ['192.168.1.23:8080'], password: '4f7a2c', name: '檐口', now })
  const r = parsePair(code, now)
  ok('能解出地址', r.ok && r.endpoints[0] === 'http://192.168.1.23:8080', JSON.stringify(r))
  ok('口令还原', r.ok && r.password === '4f7a2c')
  ok('有效期 10 分钟', r.ok && r.expiresAt === (Math.floor(now / 1000) + 600) * 1000)
  ok('设备名还原（UTF-8）', r.ok && r.name === '檐口')
  ok('带空白也能解', parsePair(`  ${code.slice(0, 30)} \n ${code.slice(30)} `, now).ok)
}
{
  const multi = encodePair({ endpoints: ['192.168.1.23:8080', 'https://10.0.0.5:8443'], password: 'x', now })
  const r = parsePair(multi, now)
  ok('多地址', r.ok && r.endpoints.length === 2 && r.endpoints[1] === 'https://10.0.0.5:8443')
}
{
  const dup = encodePair({ endpoints: ['192.168.1.23:8080', '192.168.1.23:8080'], password: 'x', now })
  const r = parsePair(dup, now)
  ok('重复地址去重', r.ok && r.endpoints.length === 1)
}

console.log('失败路径')
const cases = [
  ['空', '', '连接码是空的'],
  ['不是 emyth', 'http://1.2.3.4:8080', '不是 Emyth'],
  ['operit 的码', 'operit://connect/v2/eyJ4IjoxfQ', 'Operit2'],
  ['版本不符', 'emyth://pair/v2/eyJ2IjoyfQ', '只懂 v1'],
  ['缺版本段', 'emyth://pair/abc', '缺版本段'],
  ['base64 坏', 'emyth://pair/v1/!!!!', 'base64 解不开'],
]
for (const [name, input, expect] of cases) {
  const r = parsePair(input, now)
  ok(`${name} → 报错`, !r.ok && r.error.includes(expect), r.ok ? 'unexpected ok' : r.error)
}
{
  const r = parsePair('emyth://pair/v1/' + btoa('not json'), now)
  ok('非 JSON 内容 → 报错', !r.ok && r.error.includes('JSON'), r.ok ? 'ok' : r.error)
}
{
  const expired = encodePair({ endpoints: ['1.2.3.4:8080'], password: 'x', ttlSec: 60, now: now - 120000 })
  const r = parsePair(expired, now)
  ok('过期 → 报错并给时间', !r.ok && r.code === 'expired' && /已过期/.test(r.error), r.ok ? 'ok' : r.error)
}
{
  const noPass = 'emyth://pair/v1/' + btoa(JSON.stringify({ v: 1, e: ['1.2.3.4:8080'], x: 99999999999 }))
  const r = parsePair(noPass, now)
  ok('缺口令字段 → 报错', !r.ok && r.error.includes('口令'), r.ok ? 'ok' : r.error)
}
{
  const emptyPass = encodePair({ endpoints: ['1.2.3.4:8080'], password: '', now })
  const r = parsePair(emptyPass, now)
  ok('无口令场景（空串）→ 可解析', r.ok && r.password === '', r.ok ? 'ok' : r.error)
}
{
  const noAddr = 'emyth://pair/v1/' + btoa(JSON.stringify({ v: 1, e: [], c: 'x', x: 99999999999 }))
  const r = parsePair(noAddr, now)
  ok('没地址 → 报错', !r.ok && r.error.includes('地址'), r.ok ? 'ok' : r.error)
}
{
  const tooLong = 'emyth://pair/v1/' + 'A'.repeat(2100)
  const r = parsePair(tooLong, now)
  ok('超长 → 提示没复制全', !r.ok && r.error.includes('太长'), r.ok ? 'ok' : r.error)
}

console.log(`\n${pass} 过 / ${fail} 挂`)
process.exit(fail ? 1 : 0)
