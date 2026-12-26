# Silvermint · 桌面端

Silvermint 的 PC 客户端（下文把 Android 那半叫 **app**，这半边叫 **pc**）。**不复制数据、不做双库合并**：会话、模型、记忆、心潮都还在你手机上跑，桌面端只是第二个客户端，通过手机内置的 Web API 读写同一份数据。

这个选择来自对手机端的实测：`WebApiModule.kt:142-186` 已经暴露 `/api`（JWT 或密码两种鉴权），`ConversationRoutes.kt:241` 能远程发消息、`:132` 有 SSE 失效流。桌面端因此只需要一个壳 + 一套界面，不需要新的同步协议。

## 当前范围

- 主页只是「进来」+「柜子菜单」，不铺任何聊天内容；点哪块牌子进哪一页
- 连接手机（地址 + 访问密码换 JWT），断线可见
- 会话列表 / 标题搜索 / SSE 自动刷新；电脑上「新对话」消息直接写回手机
- 手机不在线时的兜底：导入备份 zip 只读浏览（只在连接页出现，不是一个模式）
- 打开会话、渲染节点树（按 `selectIndex` 取当前分支）、发消息、分支出图
- 会话里：附件（图片 / 声音 / 文件走 `POST /api/files/upload`）、单条收藏、编辑重发（存成新的一版）、另开一支（fork）、删单条、导出 markdown、朗读、工具调用卡片与「允许 / 不许」审批
- 柜子：记忆柜（读 + 删）、烛火账（现算的账）、伴生（看 + 换人 + **改人设并写回手机**：名字、系统提示词、模型、思考档、记忆、本地工具、咒文）、收藏（读 + 删 + 点回原会话）、咒文（只读注入与世界书）、心潮（`/v1/now` + 驱力）
- 音乐：两架唱片 ——「私语唱片」放你电脑里的歌（自己加，曲库只存路径）；「雾室」是 app `assets/ambient` 六条氛围声，流过来播
- 电脑的歌能被手机上的 AI 点到：主进程起一个小 MCP 服务器（见下一节）
- 银调衬线排版，无圆角、无阴影、只用发丝线分隔

**刻意不做**：健康/Gadgetbridge 数据、悬浮球、灵动岛、无障碍触发、语音通话、工坊（proot 工作区跑在 Android 上）、玩具箱（本地 html 玩具）、「私语唱片」里手机本地的歌（文件留在手机）。

## 电脑本地曲库给手机的 AI 用（MCP）

AI 只跑在手机上，pc 是客户端，所以「让 AI 放电脑上的歌」不能靠 pc 自己发指令，得让手机把 pc 当成一个工具端。做法是主进程开一个只放四件工具的小 MCP 服务器（`electron/mcp.cjs`，默认 `0.0.0.0:18080`，占用了就往后找）：

| 工具 | 作用 |
| --- | --- |
| `pc_music_list` | 列出电脑本地曲库（标题 / id / 文件是否还在） |
| `pc_music_play` | 放某一首（`id` 精确，`title` 按包含匹配；都不给就放第一首没丢的） |
| `pc_music_pause` | 暂停 |
| `pc_music_stop` | 停下并清空当前曲目 |

传输是流式 HTTP 的 JSON-RPC：`POST /mcp`，`initialize` / `tools/list` / `tools/call`。鉴权是 `Authorization: Bearer <token>`（也认 `x-silvermint-token`），令牌首次运行随机生成、存在 `userData/silvermint-mcp.json`。地址与令牌在「音乐」页底部直接写出来，粘到手机的 MCP 设置里就能用。

收到 `pc_music_play` 后，主进程通过 `silk:music:cmd` 把指令交给渲染进程；界面会自己翻到「音乐」页，用那一页的播放器真的放出来（`silkmedia://` 流，进度条能拖）。同一条指令带单调递增的 `n`，不会因为曲库晚一步读回来而重复播。

## 电脑上开的新对话，直接落回手机

没有「在线 / 离线」两套模式，只有一个应用：**所有写操作都打到手机那份真源上**，所以电脑上聊的东西天然就在手机里，不需要导出，也就不会出现两份数据要合并的问题。

新建会话的做法：电脑端本地铸一个 uuid，把第一条消息 `POST /api/conversations/{uuid}/messages`。手机端 `ChatService.initializeConversation`（`ChatService.kt:384-406`）遇到未知 id 会用它现建一条会话、带上当前助手与预设消息，然后照常生成回复。所以**手机端不需要任何改动**就能接收电脑上新建的会话。

合并为什么不能做：`MessageNode` 没有 parentId，`nodeIndex` 是本地下标（`ConversationRepository.kt:283`），两边各写一份再合并必然错位——写通比事后合并可靠。

## 备份快照（手机不在线时的兜底）

手机在线不是 always-on（Termux/Boot 被回收、出差没网、手机静音省电都会掉线），所以桌面端另有第二条读路径：**导入手机端导出的备份 zip 当只读快照**。

备份包结构（`S3Sync.kt:117-186`）：`settings.json` + `rikka_hub.db`（Room 库，库名 `rikka_hub`，可能带 `-wal`/`-shm`）+ `upload/` + `skills/`。手机端**没有会话的 JSON 导出**（`ExportSerializer.kt` 只实现了 `mode_injection` 与 `lorebook`），所以桌面端直接读 SQLite：

- `adm-zip` 解包 → `sql.js`（WASM，免原生编译）打开 `rikka_hub.db`
- 活动节点在 `message_node` 表（`id / conversation_id / node_index / messages / select_index`），按 `node_index` 升序拼成与在线 API 同构的会话结构
- 没有 `message_node` 表时回退解 `conversationentity.nodes` 里的旧节点树
- 结果落 `userData/emyth-import.json`，之后离线秒开，不碰手机

备份快照是只读浏览（不显示心潮栏、不能发消息、不能删会话），**写操作永远只发生在手机那份真源上**。

已知边界：zip 里的 db 如果是 WAL 未 checkpoint 的状态，主库文件可能少了最近几条；导出前让 App 正常退出一次即可。

造测试包：`node scripts/make-fake-backup.mjs /tmp/fake-backup.zip`（用 `sql.js` 生成同构的 `conversationentity` + `message_node`）。

## 运行

```bash
npm install
npm run build
npm start          # 打包后的渲染层 + Electron 主进程
# 或开发时：
npm run dev:web    # 浏览器预览（会撞 CORS，仅看布局）
EMYTH_DEV=1 npm run electron
```

手机侧准备：设置里打开「Web 服务器」，记下端口（默认 8080）；两端在同一局域网；如需鉴权在设置里设访问密码。

## 连接码（手机 → 电脑）

连接页第一格是「连接码」：手机端显示一段 `emyth://pair/v1/…`（app 那边的前缀暂时没改），电脑端粘贴即可——解析同时收 `silvermint://pair/` 与 `emyth://pair/` 两种前缀，所以手里已经在用的老码不会作废，不用记 IP、不用手输口令。格式是前缀 + base64url(JSON)，字段与约束见 [docs/pairing-code.md](docs/pairing-code.md)；口令随码一次性、10 分钟过期，换 JWT 后作废。

- 解析在 `src/pairing.ts`（无依赖，base64/zlib 都是平台内置），断言 `npm run test:pairing`（19 条，含"手机端未设口令 → 空串"）
- 手工生成一段码：`npm run pair-code -- 192.168.1.23:8080 4f7a2c 600`
- 连接页的「扫一扫」用摄像头认手机屏幕上那张码（`getUserMedia` + jsQR，在 `src/Scan.tsx`）；没摄像头或认不出时会明说，粘贴那条路照旧
- 手机端那半截已在设置页（「连接电脑」卡片，`f11f6c4`），下次打包一起带

## 私语唱片（本地曲库）

「添加歌曲」选几首、「添加文件夹」递归扫一层（最多四层、4000 首封顶），支持 mp3 / m4a / flac / wav / ogg / opus / aac / ape / wma。曲库记在 `userData/silvermint-music.json`，**只存路径和标题**，音频本体不动、也不往手机同步。

播放走主进程注册的 `silkmedia://` 协议（`electron/main.cjs` 的 `registerMediaProtocol`）：按 `Range` 返回 206，进度条才拖得动；MIME 按扩展名给（`m4a → audio/mp4`）。文件被挪走时列表会标「文件不在了」，不会静默失败。

同名控件都在一处：上一首 / 停一下 / 下一首 / 定时停播（15 → 30 → 60 → 关，到点自己停），音量在最右上。切到雾室就把本地那首停掉——只有一个播放器。

## 主页（檐下）

打开就是主页，但**主页只是一张目录**：不列会话、不铺聊天内容。

- 左边只留三块牌子：`Enter the Dream`（进对话层，默认落在最近一段）、`新开一段`、`查找`
- 右上「柜子」八格：记忆柜 / 烛火账 / 伴生 / 收藏 / 音乐 / 咒文 / 心潮 / 机枢（机枢就是连接设置）
- 底部一行「同一局域网 · 同一份真源」（备份模式写成「只读快照」）
- 每页顶部只有一颗「←」回主页，正文用同一种纸面卡片，不掺会话列表

截图：[docs/screenshot-home-menu.png](docs/screenshot-home-menu.png)

## 柜子（都只读手机那一份，pc 不落库）

| 页 | 做什么 | 端点 |
| --- | --- | --- |
| 记忆柜 | 列出当前伴生记住的事，可删；可本地过滤 | `GET /api/memory`、`POST /api/memory/{id}/delete` |
| 烛火账 | 会话数、来回句数、有灯天数、记忆/收藏/钉住数、近 30 天柱状 | `GET /api/stats` |
| 伴生 | 列助手（模型、记忆范围、注入/世界书数），可换当前伴生说话 | `GET /api/assistants`、`POST /api/settings/assistant` |
| 收藏 | 收藏的句子，点一下回原会话并滚到那个节点 | `GET /api/favorites`、`POST /api/favorites/{id}/delete` |
| 咒文 | 模式注入 + 世界书条目（只读展开） | `GET /api/rites` |
| 音乐 | 私语唱片（本地）+ 雾室六张（手机）：`assets/ambient/{rain,forest,sea,cafe,thunder,train}.m4a` | 本地走 `silkmedia://`；手机走 `GET /api/assets/…`（`access_token` 走 query） |
| 心潮 | `/v1/now` 与五条驱力，30 秒一拉 | 心潮服务（18110） |

app 侧这批端点在新文件 `web/routes/LibraryRoutes.kt`（DTO 在 `web/dto/LibraryDto.kt`），装配在 `WebApiModule.kt` 两处分支；顺带给 `assetsRoutes` 补了 `audio/mp4`、`audio/mpeg` 这类 Content-Type，否则 `.m4a` 会以 `octet-stream` 发出来、`<audio>` 不肯放。

截图：[docs/screenshot-memory.png](docs/screenshot-memory.png)、[docs/screenshot-ledger.png](docs/screenshot-ledger.png)、[docs/screenshot-companion.png](docs/screenshot-companion.png)、[docs/screenshot-rite.png](docs/screenshot-rite.png)、[docs/screenshot-music.png](docs/screenshot-music.png)

## 聊天能做什么

订阅 `GET /api/conversations/{id}/stream`，由手机端推 `snapshot` / `node_update`，所以不再 1.2 秒轮询一次：

- 发送后边写边到（`node_update` 逐节点替换），生成中可「停下」
- 最后一条回答旁「再来一次」→ `POST /{id}/regenerate`，自增版本
- 消息行 `‹ n/N ›` 切分支 → `POST /{id}/nodes/{nodeId}/select`
- 标题双击或「改名」→ `POST /{id}/title`；「置顶」→ `POST /{id}/pin`
- 搜索分「标题」「正文」两模式，正文走 `GET /api/conversations/search?query=`，点命中直接滚到那条消息

端到端冒烟：`node scripts/mock-phone.mjs 8099` 起假手机端，再起桌面端加 `--remote-debugging-port=9333`，然后 `node scripts/cdp-v2.mjs`（依次验分支切换、重生成、停下、改名、置顶、正文命中）。截图见 [docs/screenshot-v2.png](docs/screenshot-v2.png)。

## 为什么网络请求走主进程

手机端 Ktor 服务**没有开 CORS**，渲染进程直接 `fetch` 会被浏览器拦。所以 `electron/main.cjs` 提供两个 IPC：

- `emyth:request` —— 单次 GET/POST/DELETE，透传状态码
- `emyth:sse:start` —— 主进程读 SSE 流并解析，逐事件推回渲染进程

`src/api.ts` 里保留了一条浏览器 `fetch` 兜底分支，只为开发时看布局。

## 目录

```
electron/main.cjs     主进程：窗口 + HTTP/SSE 代理 + 备份导入
electron/importer.cjs 备份包解析（adm-zip + sql.js → 会话结构）
electron/preload.cjs  contextBridge 暴露 emyth（网络）/ silk（本地曲库）/ importData
scripts/mock-phone.mjs      假手机 API（含 SSE 与心潮端），冒烟用
scripts/make-fake-backup.mjs 生成同构备份包，离线冒烟用
src/api.ts            手机 API + 心潮 API 客户端
src/types.ts          与 WebDto.kt 对应的类型
src/md.tsx            极简 markdown 渲染（零依赖）
src/pages/            柜子各页：Frame（页面框）+ Memory / Ledger / Companion / Favorite / Music / Rite / Tide
src/localMusic.ts     私语唱片 ↔ 主进程曲库的桥（window.silk.music）
src/Home.tsx          主页：三块牌子 + 八格柜子菜单
src/App.tsx           连接页 / 会话列表 / 聊天 / 柜子路由
src/styles.css        银调衬线视觉
```

## 下一步（按依赖顺序）

0. 手机端加一张「连接电脑」二维码（地址 + 口令），省掉手输 IP；需要改 Android 一次
0. 用真实的手机备份包验证一次导入（本轮只用同构假包冒烟，真实包的列名/WAL 状态未实测）
1. 真机验证：手机 API 的路径与 DTO 是否与 `WebDto.kt` 完全一致（本轮是按源码契约写的，未实测）
2. 消息流式体验：现在靠 1.2s 轮询，可换成手机端 SSE 增量（需要手机侧新增按会话的流式端点）
3. 设置页：把模型、助手、记忆搬到桌面可读可改
4. 打包：`electron-builder` 出 dmg / exe / AppImage
5. 真源迁移：把手机端这套 API 抽成 `:core-api` 纯 JVM 模块，跑在常驻服务上，桌面端不再依赖手机在线

## 装包与以后更新

```bash
npm i            # 会顺带装 electron-builder / electron-updater（约 200 MB）
npm run pack:win # 出 release/Silvermint-Setup-0.1.0.exe + .blockmap + latest.yml
```

- 安装包是 NSIS：可选安装目录、桌面快捷方式；`signAndEditExecutable: false` 让 Linux 上出包不必装 Wine
- 以后更新只下差异：把 `latest.yml` / `.exe` / `.blockmap` 放到任意能匿名读的地方，运行时设 `SILVERMINT_UPDATE_URL` 指过去，启动时会静默检查；私有 GitHub 仓直接读要鉴权，所以不默认走 GitHub
- `package.json` 的 `version` 每发一版要加一，否则不会触发更新

## 包名换了，数据怎么过去

`applicationId` 已改成 `dev.silvermint.app`，手机装上去是一个新应用，旧数据不会自动跟过来：

1. 旧 app（`dev.emyth.app`）里「设置 → 备份」导出 zip
2. 装新的 Silvermint，用同一份 zip 导入恢复

桌面端的导入器也能读同一份 zip（连接页「手机不在线？从备份里看」）。
