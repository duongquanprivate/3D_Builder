/** Custom objects made in Model mode (shared library): list, open, save, delete, place in the scene. */
import { create } from 'zustand'
import { pfetch } from './api'
import { useStore } from './store'
import type { CustomObjectMeta } from '../shared/library'
import type { CollectionInfo } from '../shared/collections'
import type { Item, PartStyle } from '../shared/schema'
export type { CustomObjectMeta }

async function parse(r: Response) {
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body?.error || `Request failed (${r.status})`)
  return body
}

interface ObjState {
  list: CustomObjectMeta[]
  loaded: boolean
  load: () => Promise<void>
  save: (body: { id?: string; collection: string; name: string; category: string; spaces: string[]; size: [number, number, number]; slots: string[]; source: unknown; glb: string; thumb?: string }) => Promise<CustomObjectMeta>
  remove: (id: string) => Promise<void>
}
interface ColState {
  list: CollectionInfo[]
  /** Objects or collections the last scan skipped, with the reason. */
  warnings: string[]
  /** Re-reads the collections folder (after copying a collection folder in by hand). */
  rescan: () => Promise<void>
  create: (name: string) => Promise<void>
  remove: (id: string) => Promise<void>
  /** conflict "ask" throws an error with status 409 when the collection id already exists. */
  importZip: (file: File, conflict?: 'ask' | 'replace' | 'copy') => Promise<{ collection: CollectionInfo; warnings: string[] }>
}
const apply = (snap: { collections: CollectionInfo[]; objects: CustomObjectMeta[]; warnings: string[] }) => {
  useObjects.setState({ list: snap.objects, loaded: true })
  useCollections.setState({ list: snap.collections, warnings: snap.warnings })
}
const post = (url: string, body?: unknown) => pfetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }).then(parse)
export const useCollections = create<ColState>(() => ({
  list: [],
  warnings: [],
  rescan: async () => apply(await post('/api/collections/rescan')),
  create: async (name) => { await post('/api/collections', { name }); await useObjects.getState().load() },
  remove: async (id) => { await pfetch(`/api/collections/${id}`, { method: 'DELETE' }).then(parse); await useObjects.getState().load() },
  importZip: async (file, conflict = 'ask') => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('conflict', conflict)
    const out = await pfetch('/api/collections/import', { method: 'POST', body: fd }).then(async (r) => {
      const body = await r.json().catch(() => ({}))
      if (!r.ok) throw Object.assign(new Error(body?.error || `Request failed (${r.status})`), { status: r.status })
      return body
    })
    await useObjects.getState().load()
    return out
  },
}))
export const useObjects = create<ObjState>((set, get) => ({
  list: [],
  loaded: false,
  load: async () => apply(await pfetch('/api/collections').then(parse)),
  save: async (body) => {
    const meta: CustomObjectMeta = await pfetch('/api/objects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(parse)
    const list = get().list
    set({ list: list.some((x) => x.id === meta.id) ? list.map((x) => (x.id === meta.id ? meta : x)) : [...list, meta] })
    await get().load()
    return meta
  },
  remove: async (id) => {
    await pfetch(`/api/objects/${id}`, { method: 'DELETE' }).then(parse)
    set({ list: get().list.filter((x) => x.id !== id) })
    await get().load()
  },
}))
export const getObject = (id: string): Promise<{ meta: CustomObjectMeta; source: any }> => pfetch(`/api/objects/${id}`).then(parse)

/** Places a custom object in the scene; its material slots carry the styles chosen in Model mode. */
export async function placeObject(meta: CustomObjectMeta, extra: Partial<Item> = {}) {
  let parts: Record<string, PartStyle> | undefined
  try {
    const { source } = await getObject(meta.id)
    const mats: Record<string, PartStyle> = source?.materials ?? {}
    // Only fine-tuning and textures need copying: the GLB already has the base colors.
    const entries = Object.entries(mats).filter(([, st]) => st.texture || st.clearcoat || st.sheen || st.glow || st.roughness !== undefined || st.metalness !== undefined)
    if (entries.length) parts = Object.fromEntries(entries.map(([slot, st]) => [`mat:${slot}`, st]))
  } catch { /* place without extras */ }
  return useStore.getState().addItem('model', {
    modelUrl: meta.glb, name: meta.name, size: meta.size, customId: meta.id, ...(parts ? { parts } : {}), ...extra,
  })
}
