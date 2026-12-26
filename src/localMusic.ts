import type { UploadedFile } from './types'

// 私语唱片：歌在你自己的硬盘上，桌面端只记「哪首在哪」。
// 音频本体走主进程的 silkmedia:// 协议（带 Range，进度条才拖得动）。
export type LocalTrack = {
  id: string
  path: string
  title: string
  ext: string
  addedAt: number
  missing?: boolean
}

type AddResult = { ok: boolean; added?: number; tracks?: LocalTrack[]; error?: string }
type ListResult = { ok: boolean; tracks?: LocalTrack[]; error?: string }

declare global {
  interface Window {
    silk?: {
      music: {
        list: () => Promise<ListResult>
        add: (mode?: 'files' | 'folder') => Promise<AddResult>
        remove: (id: string) => Promise<AddResult>
        rename: (id: string, title: string) => Promise<AddResult>
        url: (filePath: string) => string
      }
      /** 附件：主进程读取本地文件后 multipart 送去手机 */
      attach?: (p: { base: string; token: string | null; paths?: string[] }) => Promise<{
        ok: boolean
        canceled?: boolean
        files?: UploadedFile[]
        previews?: Record<string, string>
        error?: string
      }>
      /** Windows 自带听写：录一段、回一句文字 */
      dictate?: (p: { seconds?: number }) => Promise<{ ok: boolean; text?: string; error?: string }>
      /** 电脑这侧的 MCP 端点：手机把 AI 的曲库工具接到这里 */
      mcpInfo: () => Promise<{ running: boolean; port: number; url: string; ip: string; token: string; error: string }>
      /** AI 从手机下过来的「放 / 停 / 暂停」 */
      onMusicCmd: (handler: (cmd: { kind: 'play' | 'pause' | 'stop'; id?: string; title?: string }) => void) => () => void
      /** 导出：主进程弹保存框写文件 */
      saveText?: (p: { defaultName: string; text: string }) => Promise<{ ok: boolean; canceled?: boolean; path?: string; error?: string }>
    }
  }
}

export const localMusic = {
  available: () => Boolean(window.silk?.music),
  list: async (): Promise<LocalTrack[]> => (await window.silk?.music.list())?.tracks ?? [],
  add: async (mode: 'files' | 'folder' = 'files'): Promise<AddResult> =>
    (await window.silk?.music.add(mode)) ?? { ok: false, error: '本地曲库只在桌面端可用' },
  remove: async (id: string): Promise<AddResult> => (await window.silk?.music.remove(id)) ?? { ok: false },
  rename: async (id: string, title: string): Promise<AddResult> =>
    (await window.silk?.music.rename(id, title)) ?? { ok: false },
  url: (filePath: string): string => window.silk?.music.url(filePath) ?? '',
}
