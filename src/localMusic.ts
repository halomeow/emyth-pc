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
