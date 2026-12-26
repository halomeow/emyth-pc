# 连接码 v1（手机 → 电脑的配对格式）

手机端生成一段文本，电脑端粘贴即可连上。形式照 Operit2 的 connect code（前缀 + base64url(JSON)）取最小子集：**不做 SPAKE2，不做多地址路由协商**，口令随码一次性使用、10 分钟过期，换到 JWT 后即作废。

```
emyth://pair/v1/<base64url(JSON)>
```

JSON 字段（均为短键，和 Operit2 的 e/i/s/x 习惯一致）：

| 键 | 类型 | 说明 |
|---|---|---|
| `v` | number | 固定 `1` |
| `e` | string[] | 1–8 个地址，可写 `192.168.1.23:8080` 或完整 `http://…`；电脑端逐个试，第一个通的就用 |
| `c` | string | 访问口令（手机端 `webServerAccessPassword`），0–64 字符；手机端没设口令时给空串 |
| `x` | number | 过期时间，epoch **秒**；默认 `now + 600` |
| `n` | string? | 设备名，仅用于界面提示（≤40 字） |
| `i` | string? | 邀请 id，留作以后做「一次一码」审计 |

约束：整段 ≤ 2048 字节；base64 走 URL-safe 无填充（`-` `_`，去掉 `=`）；JSON 用 UTF-8，中文设备名直接放。

## 电脑端行为（已实现，`src/pairing.ts`）

1. 去掉所有空白后校验前缀；`operit://` 的码给明确提示，不说“格式错误”。
2. 版本段 `v1` 不符 → 报「只懂 v1」，不静默失败。
3. base64 解不开 / JSON 不合法 / 缺口令 / 缺地址 / 已过期，各给独立文案；过期文案带上失效时刻。
4. 解出的地址统一成 `http(s)://host:port`，重复地址去重。
5. 逐个 endpoint 尝试 `POST /api/auth/token` → `probe`，第一个成功即连上，并把口令写进本地设置。

断言在 `scripts/test-pairing.mjs`（18 条，含过期、版本不符、base64 损坏、超长、UTF-8 设备名），生成示例码用 `scripts/make-pair-code.mjs`。

## 手机端要做的事（待实现，下次打包带上）

- 位置：设置 → Web 服务器 → 一块「连接电脑」。
- 内容：一行等宽文本显示连接码（可选再渲染成二维码，给有摄像头的场景），外加「重新生成」按钮。
- 生成逻辑（Kotlin 侧等价实现，勿照抄成明文口令以外的格式）：

```kotlin
val payload = JSONObject()
  .put("v", 1)
  .put("e", JSONArray(listOf("192.168.1.23:$port")))
  .put("c", accessPassword)          // 空口令时也必须给一个随机短码，不能留空
  .put("x", System.currentTimeMillis() / 1000 + 600)
  .put("n", deviceName)
val code = "emyth://pair/v1/" + Base64.encodeToString(
  payload.toString().toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
)
```

- 地址列表要带上手机当前的局域网 IP（`WifiManager` / `LinkProperties`），不要把 `127.0.0.1` 放进去——那是给手机自己用的。
- 口令为空时不能生成“无口令”的码：临时铸一个 6 位随机码，并在限定时间内允许用它换 JWT，避免电脑端拿到一个空口令就直接连上。
