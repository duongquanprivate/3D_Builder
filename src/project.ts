import { pfetch, setApiProject } from './api'
import { useIllustrations } from './illustrations'
import { useMaterials } from './materials'
import { useObjects } from './objects'
import { legacyScene, LEGACY_SCENE_KEY, useStore } from './store'
import { agentState, onAgentChange, resetConversation, restoreAgentState } from './agent'
import { sanitizeScene, type SceneData } from '../shared/schema'
import { alertDialog } from './dialogs'

export interface ProjectInfo {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  items: number
  media: number
  size: number
  thumb?: string
}

const LAST_KEY = 'builder3d.lastProject'
const cacheKey = (id: string) => `builder3d.cache.${id}`
const st = () => useStore.getState()

async function json<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body?.error || `Request failed (${r.status})`)
  return body as T
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * fetch that waits while the local API server is (re)starting: the dev watcher restarts it
 * when files change, and the Vite proxy answers 502/503/504 or the connection fails meanwhile.
 */
async function patientFetch(url: string, init?: RequestInit, waitMs = 90_000): Promise<Response> {
  const until = Date.now() + waitMs
  for (let i = 0; ; i++) {
    let r: Response | null = null
    try { r = await fetch(url, init) } catch { /* not reachable yet */ }
    if (r && r.status !== 502 && r.status !== 503 && r.status !== 504) return r
    if (Date.now() > until) throw new Error('The local server is not responding. Check that "npm run dev" is running.')
    useStore.setState({ saveState: 'error' })
    await sleep(Math.min(3000, 500 + i * 300))
  }
}

export const projectsApi = {
  list: () => patientFetch('/api/projects').then((r) => json<ProjectInfo[]>(r)),
  create: (name: string, scene?: SceneData) =>
    fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, scene }) }).then((r) => json<{ id: string; name: string }>(r)),
  rename: (id: string, name: string) =>
    fetch(`/api/projects/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }).then((r) => json<{ id: string; name: string }>(r)),
  duplicate: (id: string) => fetch(`/api/projects/${id}/duplicate`, { method: 'POST' }).then((r) => json<{ id: string; name: string }>(r)),
  remove: (id: string) => fetch(`/api/projects/${id}`, { method: 'DELETE' }).then((r) => json<{ ok: boolean }>(r)),
  importZip: (file: File) => {
    const f = new FormData()
    f.append('file', file)
    return fetch('/api/projects/import', { method: 'POST', body: f }).then((r) => json<{ id: string; name: string }>(r))
  },
  backups: (id: string) => fetch(`/api/projects/${id}/backups`).then((r) => json<{ file: string; savedAt: string; size: number }[]>(r)),
  backup: (id: string, file: string) => fetch(`/api/projects/${id}/backups/${file}`).then((r) => json<SceneData>(r)),
  exportUrl: (id: string) => `/api/projects/${id}/export`,
}

// ---------- Open / save ----------

let saveTimer: number | null = null
let chatTimer: number | null = null
let opening = false
let saveInFlight: Promise<void> | null = null
let openInFlight: Promise<void> = Promise.resolve()
let dirty = false
let sceneVersion = ''

/** Serialize project switches so a slower request cannot replace the latest selection. */
export function openProject(id: string): Promise<void> {
  const task = openInFlight.catch(() => {}).then(() => openProjectNow(id))
  openInFlight = task
  return task
}
async function openProjectNow(id: string) {
  await flushSave()
  const r = await patientFetch(`/api/projects/${id}`).then((x) => json<{ meta: { id: string; name: string; updatedAt: string; sceneVersion: string }; scene: SceneData }>(x))
  const [media, chat] = await Promise.all([
    fetch('/api/media', { headers: { 'x-project-id': id } }).then((x) => json<any[]>(x)).catch(() => []),
    fetch(`/api/projects/${id}/chat`).then((x) => json<any>(x)).catch(() => null),
  ])
  // The user may have edited while the requests were in flight.
  await flushSave()
  opening = true
  try {
    let scene = sanitizeScene(r.scene, r.scene as SceneData)
    let recovered = false
    try {
      // Per-tab recovery copies prevent one tab from deleting another tab's unsaved work.
      let rawCache = sessionStorage.getItem(cacheKey(id))
      if (!rawCache) {
        const legacy = localStorage.getItem(cacheKey(id))
        if (legacy) { sessionStorage.setItem(cacheKey(id), legacy); localStorage.removeItem(cacheKey(id)); rawCache = legacy }
      }
      const cached = JSON.parse(rawCache || 'null')
      if (cached?.savedAt && cached.scene && cached.savedAt > r.meta.updatedAt) {
        if (cached.baseVersion === r.meta.sceneVersion) {
          scene = sanitizeScene(cached.scene, cached.scene)
          recovered = true
        } else {
          // Keep both copies. A stale browser copy must never replace a newer server scene.
          const conflictKey = `${cacheKey(id)}.conflict.${Date.now()}`
          sessionStorage.setItem(conflictKey, rawCache!)
          try { localStorage.setItem(conflictKey, rawCache!) } catch { /* the current tab retains the copy */ }
          sessionStorage.removeItem(cacheKey(id))
          window.dispatchEvent(new Event('builder:recovery-copies'))
          void alertDialog({ title: 'Unsaved project copy needs review', message: `A browser copy of “${r.meta.name}” differs from the saved project. It was preserved as ${conflictKey}; the saved project was opened without overwriting it.` })
        }
      }
    } catch { /* Keep a broken or uncopyable cache untouched. */ }
    setApiProject(id)
    sceneVersion = r.meta.sceneVersion
    dirty = recovered
    st().loadScene(scene, { id, name: r.meta.name })
    st().setSaveState(recovered ? 'idle' : 'saved', r.meta.updatedAt)
    localStorage.setItem(LAST_KEY, id)
    st().setCamera('fit')
    st().setMedia(media)
    useIllustrations.getState().load().catch(() => {})
    useMaterials.getState().load().catch(() => {})
    useObjects.getState().load().catch(() => {})
    resetConversation()
    restoreAgentState(chat)
    useStore.setState({ chat: Array.isArray(chat?.entries) ? chat.entries : [] })
  } finally {
    opening = false
    if (dirty) queueSave()
  }
}

/** Finish all pending writes before a project switch. Failure leaves the current project open. */
export async function flushSave() {
  if (saveTimer) { window.clearTimeout(saveTimer); saveTimer = null }
  while (saveInFlight || dirty) {
    if (saveInFlight) await saveInFlight
    else await saveScene()
  }
  if (chatTimer) {
    window.clearTimeout(chatTimer)
    chatTimer = null
    await saveChat()
  }
}

function saveScene(): Promise<void> {
  if (saveInFlight) return saveInFlight
  const p = st().project
  if (!p || !dirty) return Promise.resolve()
  const snapshot = st().scene
  const expectedVersion = sceneVersion
  st().setSaveState('saving')
  const request = (async () => {
    try {
      const r = await pfetch(`/api/projects/${p.id}/scene`, {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scene: snapshot, expectedVersion }),
      }).then((x) => json<{ updatedAt: string; sceneVersion: string }>(x))
      if (st().project?.id !== p.id) return
      sceneVersion = r.sceneVersion
      if (st().scene === snapshot) {
        dirty = false
        sessionStorage.removeItem(cacheKey(p.id))
        st().setSaveState('saved', r.updatedAt)
      } else {
        // Edits made during the request are still unsaved and based on the new version.
        dirty = true
        try { sessionStorage.setItem(cacheKey(p.id), JSON.stringify({ savedAt: new Date().toISOString(), baseVersion: sceneVersion, scene: st().scene })) } catch { /* storage full */ }
        st().setSaveState('idle')
        queueSave()
      }
    } catch (e) {
      st().setSaveState('error')
      throw e
    }
  })()
  saveInFlight = request.finally(() => { saveInFlight = null })
  return saveInFlight
}

async function saveChat() {
  const p = st().project
  if (!p) return
  const body = JSON.stringify({ entries: st().chat, ...agentState() })
  await pfetch(`/api/projects/${p.id}/chat`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body }).catch(() => {})
}

function queueSave(delay = 1200) {
  if (saveTimer) window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => { saveTimer = null; void saveScene().catch(() => {}) }, delay)
}

function queueChatSave() {
  if (chatTimer) window.clearTimeout(chatTimer)
  chatTimer = window.setTimeout(() => { chatTimer = null; void saveChat() }, 1500)
}

/** Starts autosave: every scene change is saved to the project a moment later. */
export function startAutosave() {
  useStore.subscribe((s, prev) => {
    if (opening || !s.project || s.project.id !== prev.project?.id || s.scene === prev.scene) return
    dirty = true
    // A copy in the browser covers the gap until the server confirms the save.
    try {
      sessionStorage.setItem(cacheKey(s.project.id), JSON.stringify({ savedAt: new Date().toISOString(), baseVersion: sceneVersion, scene: s.scene }))
    } catch { /* storage full: the server copy still saves */ }
    if (s.saveState !== 'saving') s.setSaveState('idle')
    queueSave()
  })
  useStore.subscribe((s, prev) => {
    if (!opening && s.project && s.chat !== prev.chat) queueChatSave()
  })
  onAgentChange(() => { if (!opening) queueChatSave() })
  window.addEventListener('beforeunload', (e) => {
    if (dirty || saveInFlight || saveTimer || st().saveState === 'saving') {
      // The browser copy is already written; ask before leaving so the server copy can finish.
      e.preventDefault()
    }
  })
}

/**
 * First start: open the last project, or make one. Scenes and files from before projects
 * (browser storage + uploads/) become the first project.
 */
export async function bootProjects() {
  const list = await projectsApi.list()
  const last = localStorage.getItem(LAST_KEY)
  if (last && list.some((p) => p.id === last)) return openProject(last)
  if (list.length) return openProject(list[0].id)
  const legacy = legacyScene()
  const r = await patientFetch('/api/projects/migrate-legacy', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: legacy?.items.length ? 'My first project' : 'Untitled project', scene: legacy ?? { room: {}, items: [] } }),
  }).then((x) => json<{ id: string }>(x))
  if (legacy) localStorage.setItem(`${LEGACY_SCENE_KEY}.migrated`, localStorage.getItem(LEGACY_SCENE_KEY) ?? '')
  localStorage.removeItem(LEGACY_SCENE_KEY)
  return openProject(r.id)
}

export async function newProject(name: string) {
  await flushSave()
  const p = await projectsApi.create(name)
  await openProject(p.id)
}

export async function renameProject(id: string, name: string) {
  const r = await projectsApi.rename(id, name)
  if (st().project?.id === id) st().setProject({ id, name: r.name })
}
