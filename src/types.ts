// 与手机端 web/dto/WebDto.kt 的契约一一对应（只声明用得到的字段）
export type ApprovalState =
  | { type: 'auto' }
  | { type: 'pending' }
  | { type: 'approved' }
  | { type: 'denied'; reason?: string }
  | { type: 'answered'; answer?: string }

export type Part = {
  type: string
  text?: string
  /** reasoning 的正文 */
  reasoning?: string
  url?: string
  fileName?: string
  mime?: string
  duration?: number
  /** tool：手机端 UIMessagePart.Tool */
  toolCallId?: string
  toolName?: string
  input?: string
  output?: Part[]
  approvalState?: ApprovalState
  metadata?: unknown
  [k: string]: unknown
}

export type Msg = {
  id: string
  role: 'user' | 'assistant' | 'system' | 'tool' | string
  parts: Part[]
  createdAt: string
  finishedAt?: string | null
  modelId?: string | null
  translation?: string | null
}

export type Node = {
  id: string
  messages: Msg[]
  selectIndex: number
  isFavorite?: boolean
}

export type Conversation = {
  id: string
  assistantId: string
  title: string
  messages: Node[]
  chatSuggestions: string[]
  isPinned: boolean
  createAt: number
  updateAt: number
  isGenerating: boolean
}

export type ConversationListItem = {
  id: string
  assistantId: string
  title: string
  isPinned: boolean
  createAt: number
  updateAt: number
  isGenerating: boolean
}

export type Paged<T> = { items: T[]; nextOffset: number | null; hasMore: boolean }

export type Drive = { key: string; name: string; level: number; satisfied: boolean; line?: string }

export type Now = { ok: boolean; text: string; revision?: number; digest?: string }

export type Conn = { base: string; token: string | null }

export type ImportStats = {
  conversations: number
  nodes: number
  messages: number
  files: number
  hasSettings: boolean
  entries: number
}

// ——— 桌面端各个「柜子」用的契约（对应手机端 web/dto/LibraryDto.kt）———

export type MemoryItem = {
  id: number
  content: string
  sourceType: string
  createdAt: number
}

export type FavoriteItem = {
  id: string
  conversationId: string
  nodeId: string
  title: string
  previewText: string
  customName?: string | null
  tags: string[]
  createdAt: number
}

export type StatDay = { date: string; conversations: number; messages: number }

export type Stats = {
  conversations: number
  messages: number
  pinned: number
  memories: number
  favorites: number
  days: number
  firstAt: number | null
  lastAt: number | null
  recentDays: StatDay[]
}

export type AssistantSummary = {
  id: string
  name: string
  modelName?: string | null
  modelId?: string | null
  isCurrent: boolean
  enableMemory: boolean
  useGlobalMemory: boolean
  modeInjections: number
  lorebooks: number
  systemPromptLength: number
  systemPrompt?: string
  reasoningLevel?: string
  localTools?: string[]
  mcpServerIds?: string[]
  modeInjectionIds?: string[]
  lorebookIds?: string[]
  quickMessageIds?: string[]
}

export type ChatModel = { id: string; name: string; provider?: string | null }

export type LocalTool = { key: string; label: string; on: boolean }

export type UploadedFile = { id: number; url: string; fileName: string; mime: string; size: number }

export type Rite = {
  id: string
  name: string
  enabled: boolean
  content: string
  position: string
  keywords: string[]
}

export type Lorebook = {
  id: string
  name: string
  description: string
  enabled: boolean
  entries: Rite[]
}

export type Rites = { modeInjections: Rite[]; lorebooks: Lorebook[] }

export type QuickMessage = { id: string; title: string; content: string }

/** 服务商 / 发声器上可改的一栏；secret 表示打码显示 */
export type ConfigField = { key: string; label: string; value: string; secret: boolean }

export type Provider = {
  id: string
  type: string
  name: string
  enabled: boolean
  models: number
  fields: ConfigField[]
}

export type SpeechProvider = {
  id: string
  type: string
  name: string
  selected: boolean
  fields: ConfigField[]
}
