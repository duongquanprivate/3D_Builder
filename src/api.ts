import type { SceneData } from '../shared/schema'

let currentProject = ''
/** The open project; every API call works inside it. */
export function setApiProject(id: string) { currentProject = id }
export function apiProject() { return currentProject }

/** fetch for /api routes: adds the open project's id. */
export function pfetch(url: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  if (currentProject) headers.set('x-project-id', currentProject)
  return fetch(url, { ...init, headers })
}

async function parse(r: Response) {
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body?.error || `Request failed (${r.status})`)
  return body
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * GET for read-only endpoints. Retries while the local API server is restarting
 * (dev watcher restarts make the Vite proxy answer 502/504 or refuse the connection).
 */
async function getJson(url: string, attempts = 6) {
  for (let i = 0; ; i++) {
    let r: Response | null = null
    try {
      r = await pfetch(url)
    } catch {
      /* network error: retry */
    }
    if (r && r.status !== 502 && r.status !== 503 && r.status !== 504) return parse(r)
    if (i >= attempts - 1) {
      throw new Error('The local API server is not responding. Check that "npm run dev" is still running, then retry.')
    }
    await sleep(600 + i * 400)
  }
}

const json = (data: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
})

export type SettingKey = 'OPENAI_API_KEY' | 'OPENAI_MODEL' | 'OPENAI_IMAGE_MODEL' | 'TRIPO_PROFILE'
export type Settings = Record<SettingKey, { set: boolean; preview?: string; value?: string }> & { tripoProfiles: Record<string, string> }
export interface Config { openai: boolean; tripo: boolean }

export interface MediaItem {
  id: string
  kind: 'ai' | 'pathtrace' | 'viewport'
  createdAt: string
  url: string
  thumbUrl?: string
  width?: number
  height?: number
  title?: string
  favorite?: boolean
  prompt?: string
  quality?: string
  size?: string
  samples?: number
  viewName?: string
  refs?: string[]
  camera?: { position: [number, number, number]; target: [number, number, number] }
}

export const api = {
  listMedia: (): Promise<MediaItem[]> => getJson('/api/media'),
  addMedia: (image: string, meta: Record<string, unknown>, thumb?: string): Promise<MediaItem> => pfetch('/api/media', json({ image, meta, thumb })).then(parse),
  updateMedia: (id: string, patch: { favorite?: boolean; title?: string; thumb?: string }): Promise<MediaItem> =>
    pfetch(`/api/media/${id}`, { ...json(patch), method: 'PATCH' }).then(parse),
  deleteMedia: (id: string): Promise<{ ok: boolean }> => pfetch(`/api/media/${id}`, { method: 'DELETE' }).then(parse),

  settings: (): Promise<Settings> => getJson('/api/settings'),
  saveSettings: (patch: Partial<Record<SettingKey, string | null>>): Promise<Settings> =>
    pfetch('/api/settings', { ...json(patch), method: 'PUT' }).then(parse),
  testConnection: (service: 'openai', key?: string): Promise<{ ok: boolean; message: string }> =>
    pfetch('/api/settings/test', json({ service, key })).then(parse),

  studioStatus: (): Promise<{ connected: boolean }> => getJson('/api/tripo-studio/status'),
  studioConnect: (): Promise<{ url?: string; connected?: boolean }> => pfetch('/api/tripo-studio/connect', json({})).then(parse),
  studioDisconnect: (): Promise<{ connected: boolean }> => pfetch('/api/tripo-studio/disconnect', json({})).then(parse),

  config: (): Promise<Config> => getJson('/api/config'),

  generateScene: (prompt: string, scene?: SceneData, focusId?: string): Promise<{ scene: SceneData; notes: string }> =>
    pfetch('/api/scene/generate', json({ prompt, scene, focusId })).then(parse),

  agentStep: (
    input: unknown[], scene: SceneData, effort: string, modelSlots: Record<string, string[]>, review: boolean, signal?: AbortSignal,
  ): Promise<{ output: any[]; text: string; calls: { call_id: string; name: string; arguments: string }[]; status?: string }> =>
    pfetch('/api/agent/step', { ...json({ input, scene, effort, modelSlots, review }), signal }).then(parse),

  uploadModel: (file: File): Promise<{ url: string; name: string }> => {
    const f = new FormData()
    f.append('file', file)
    return pfetch('/api/assets/upload', { method: 'POST', body: f }).then(parse)
  },

  modelFromUrl: (url: string): Promise<{ url: string; name: string }> => pfetch('/api/assets/from-url', json({ url })).then(parse),

  tripoFromImage: (file: File): Promise<{ taskId: string }> => {
    const f = new FormData()
    f.append('image', file)
    return pfetch('/api/tripo/image', { method: 'POST', body: f }).then(parse)
  },

  tripoFromText: (prompt: string): Promise<{ taskId: string }> => pfetch('/api/tripo/text', json({ prompt })).then(parse),

  tripoTask: (id: string): Promise<{ status: string; progress: number; url?: string }> =>
    pfetch(`/api/tripo/task/${id}`).then(parse),

  aiRender: (
    image: string, prompt: string, size: string, quality: string, refs: { url: string; label: string; kind?: 'object' | 'style' | 'material' }[] = [], details = '', meta: Record<string, unknown> = {},
  ): Promise<{ image: string; media: MediaItem }> =>
    pfetch('/api/render/ai', json({ image, prompt, size, quality, refs, details, meta })).then(parse),
}

/** Small JPEG preview for the media library grid. */
export function makeThumb(dataUrl: string, maxWidth = 420): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const k = Math.min(1, maxWidth / img.width)
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k)
      c.height = Math.round(img.height * k)
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
      resolve(c.toDataURL('image/jpeg', 0.8))
    }
    img.onerror = () => reject(new Error('Could not read the image'))
    img.src = dataUrl
  })
}

/** Image size of a data URL. */
export function imageSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve({ width: img.width, height: img.height })
    img.onerror = () => resolve({ width: 0, height: 0 })
    img.src = dataUrl
  })
}

/** Crop-to-fill a data URL image to an exact pixel size and return a PNG data URL. */
export function fitImage(dataUrl: string, w: number, h: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')!
      const scale = Math.max(w / img.width, h / img.height)
      const sw = w / scale
      const sh = h / scale
      ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, w, h)
      resolve(c.toDataURL('image/png'))
    }
    img.onerror = () => reject(new Error('Could not read the viewport image'))
    img.src = dataUrl
  })
}

export function download(dataUrl: string, filename: string) {
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = filename
  a.click()
}
