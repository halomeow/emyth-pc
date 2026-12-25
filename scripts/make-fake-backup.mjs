// 造一个"手机端备份包"给冒烟测试用：schema 与 ConversationEntity / MessageNodeEntity 一致
// 用法：node scripts/make-fake-backup.mjs /tmp/fake-backup.zip
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import AdmZip from 'adm-zip'

const require = createRequire(import.meta.url)
const initSqlJs = require('sql.js')

const out = process.argv[2] || '/tmp/fake-backup.zip'
const sqlDir = path.dirname(require.resolve('sql.js'))

const SQL = await initSqlJs({ locateFile: (f) => path.join(sqlDir, f) })
const db = new SQL.Database()

db.run(`
  CREATE TABLE conversationentity (
    id TEXT PRIMARY KEY, assistant_id TEXT, title TEXT, nodes TEXT,
    create_at INTEGER, update_at INTEGER, suggestions TEXT, is_pinned INTEGER,
    custom_system_prompt TEXT, folder_id TEXT
  );
  CREATE TABLE message_node (
    id TEXT PRIMARY KEY, conversation_id TEXT, node_index INTEGER,
    messages TEXT, select_index INTEGER
  );
`)

const msg = (id, role, text) =>
  JSON.stringify([{ id, role, parts: [{ type: 'text', text }], createdAt: '2026-12-20T10:00:00Z', finishedAt: null }])

db.run(
  `INSERT INTO conversationentity VALUES ('c-off-1','a-1','离线导入 · 檐口','[]',1766000000000,1766200000000,'[]',0,'',''),
                                         ('c-off-2','a-1','雾室与唱片','[]',1765900000000,1765950000000,'[]',1,'','')`,
)
db.run(
  `INSERT INTO message_node VALUES ('n1','c-off-1',0,?,0), ('n2','c-off-1',1,?,0), ('n3','c-off-1',2,?,0),
                                   ('n4','c-off-2',0,?,0)`,
  [
    msg('m1', 'user', '檐口那截，你还记得吗'),
    msg('m2', 'assistant', '记得。**雾很薄**，滴水声比说话响。\n\n- 铁皮卷边\n- 有人在楼下推车'),
    msg('m3', 'assistant', '我把它收在唱片里了。'),
    msg('m4', 'user', '雾室的雨还在放吗'),
  ],
)

const bytes = db.export()
db.close()

const zip = new AdmZip()
zip.addFile('settings.json', Buffer.from(JSON.stringify({ assistantId: 'a-1', themeId: 'silver', selectModelId: 'dots' }), 'utf8'))
zip.addFile('rikka_hub.db', Buffer.from(bytes))
zip.addFile('upload/note.txt', Buffer.from('附件占位', 'utf8'))
zip.writeZip(out)
console.log(`wrote ${out} (${fs.statSync(out).size} bytes)`)
