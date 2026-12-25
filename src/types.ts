// 与手机端 web/dto/WebDto.kt 的契约一一对应（只声明用得到的字段）
export type Part = {
  type: string
  text?: string
  url?: string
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
