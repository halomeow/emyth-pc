// 导入手机端备份包：zip(settings.json + rikka_hub.db) -> 归一化成与在线 API 相同的会话结构
// 全部走纯 JS（adm-zip + sql.js WASM），不依赖原生编译，跨平台一致
const fs = require('fs')
const path = require('path')
const AdmZip = require('adm-zip')
const initSqlJs = require('sql.js')

function safeJson(text, fallback) {
  try {
    return JSON.parse(text)
  } catch {
    return fallback
  }
}

function rowsOf(db, sql) {
  const res = db.exec(sql)
  if (!res.length) return []
  const cols = res[0].columns
  return res[0].values.map((v) => Object.fromEntries(cols.map((c, i) => [c, v[i]])))
}

function tableExists(db, name) {
  const r = db.exec(`SELECT name FROM sqlite_master WHERE type='table' AND name='${name}'`)
  return Boolean(r.length && r[0].values.length)
}

/**
 * @param {string} zipPath
 * @param {string} sqlDir  sql-wasm 所在目录
 */
async function parseBackup(zipPath, sqlDir) {
  const zip = new AdmZip(zipPath)
  const names = zip.getEntries().map((e) => e.entryName)

  const settingsEntry = zip.getEntry('settings.json')
  const settings = settingsEntry ? safeJson(settingsEntry.getData().toString('utf8'), null) : null

  const dbEntry = zip.getEntry('rikka_hub.db')
  if (!dbEntry) {
    throw new Error('这个备份包里没有 rikka_hub.db —— 备份时要把「数据库」勾上')
  }

  const SQL = await initSqlJs({ locateFile: (f) => path.join(sqlDir, f) })
  const db = new SQL.Database(dbEntry.getData())

  const hasConv = tableExists(db, 'conversationentity')
  if (!hasConv) throw new Error('数据库里没有 conversationentity 表，像是别的 App 的备份')

  const convRows = rowsOf(
    db,
    'SELECT id, assistant_id, title, nodes, suggestions, is_pinned, create_at, update_at FROM conversationentity',
  )

  const nodeByConv = new Map()
  if (tableExists(db, 'message_node')) {
    const nodeRows = rowsOf(
      db,
      'SELECT id, conversation_id, node_index, messages, select_index FROM message_node ORDER BY node_index ASC',
    )
    for (const r of nodeRows) {
      const list = nodeByConv.get(r.conversation_id) ?? []
      list.push({
        id: r.id,
        messages: safeJson(r.messages, []),
        selectIndex: Number(r.select_index) || 0,
      })
      nodeByConv.set(r.conversation_id, list)
    }
  }

  const conversations = convRows.map((r) => {
    // 活动节点在 message_node；老备份没有这张表时，退回读 conversationentity.nodes（迁移前的整棵节点树）
    const fromTable = nodeByConv.get(r.id) ?? []
    const legacy = fromTable.length ? [] : safeJson(r.nodes, []).map((n) => ({
      id: n.id,
      messages: n.messages ?? [],
      selectIndex: n.selectIndex ?? 0,
    }))
    const nodes = (fromTable.length ? fromTable : legacy).filter((n) => n.messages && n.messages.length)
    return {
      id: r.id,
      assistantId: r.assistant_id,
      title: r.title || '',
      messages: nodes,
      chatSuggestions: safeJson(r.suggestions, []),
      isPinned: Boolean(r.is_pinned),
      createAt: Number(r.create_at) || 0,
      updateAt: Number(r.update_at) || 0,
      isGenerating: false,
    }
  })

  db.close()

  const stats = {
    conversations: conversations.length,
    nodes: conversations.reduce((a, c) => a + c.messages.length, 0),
    messages: conversations.reduce(
      (a, c) => a + c.messages.reduce((b, n) => b + n.messages.length, 0),
      0,
    ),
    files: names.filter((n) => n.startsWith('upload/')).length,
    hasSettings: Boolean(settings),
    entries: names.length,
  }

  return {
    version: 1,
    importedAt: Date.now(),
    source: path.basename(zipPath),
    stats,
    settingsSummary: settings
      ? { assistantId: settings.assistantId ?? '', themeId: settings.themeId ?? '', model: settings.selectModelId ?? '' }
      : null,
    conversations: conversations.sort((a, b) => b.updateAt - a.updateAt),
  }
}

function storePath(userDataDir) {
  return path.join(userDataDir, 'emyth-import.json')
}

function saveImport(userDataDir, data) {
  fs.mkdirSync(userDataDir, { recursive: true })
  fs.writeFileSync(storePath(userDataDir), JSON.stringify(data))
}

function loadImport(userDataDir) {
  const p = storePath(userDataDir)
  if (!fs.existsSync(p)) return null
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'))
  } catch {
    return null
  }
}

function clearImport(userDataDir) {
  const p = storePath(userDataDir)
  if (fs.existsSync(p)) fs.unlinkSync(p)
}

module.exports = { parseBackup, saveImport, loadImport, clearImport }
