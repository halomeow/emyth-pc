// 生成一段连接码：node scripts/make-pair-code.mjs http://192.168.1.23:8080 4f7a2c [ttl秒] [手机名]
// 手机端实现时按同样的形状产出即可（v1 + base64url(JSON)）。
import { encodePair } from '../src/pairing.ts'

const [, , endpoint = '192.168.1.23:8080', password = '4f7a2c', ttl = '600', name = ''] = process.argv
const code = encodePair({
  endpoints: [endpoint],
  password,
  ttlSec: Number(ttl),
  name,
})
console.log(code)
console.log(`长度 ${code.length} 字节`)
