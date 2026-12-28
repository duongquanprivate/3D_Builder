import { create } from 'zustand'
import { pfetch } from '../api'
import { confirmDialog } from '../dialogs'
import { useMaterials } from '../materials'
import { useObjects } from '../objects'
import { PERMISSION_TEXT, type CommandKit, type InstalledInfo, type MarketSource, type Permission, type PresetKit, type ProviderKit, type RegistrySource, type RenderStyleKit } from '../../shared/extensions'
import { kitKey } from '../../shared/kitKey'
import { setKits, type ActiveKits, type Owned } from './kits'
import { ExtWorker } from './sandbox'
type Tagged<T> = T & { ext: string; extName: string }
interface ExtState {
  list: InstalledInfo[]
  sources: RegistrySource[]
  loaded: boolean
  error: string
  market: MarketSource[] | null
  busy: string
  presets: Tagged<PresetKit>[]
  renderStyles: Tagged<RenderStyleKit>[]
  commands: Tagged<CommandKit>[]
  providers: Tagged<ProviderKit>[]
  load: () => Promise<void>
  loadMarket: () => Promise<void>
  installFile: (file: File, accept: boolean) => Promise<string[]>
  installFromRegistry: (source: string, id: string, accept: boolean) => Promise<string[]>
  setEnabled: (id: string, on: boolean) => Promise<void>
  grant: (id: string, perms: Permission[]) => Promise<void>
  uninstall: (id: string, removeContent: boolean) => Promise<void>
  addSource: (url: string, name: string) => Promise<void>
  removeSource: (id: string) => Promise<void>
  runCommand: (ext: string, id: string) => Promise<void>
  runProvider: (ext: string, id: string, req: Record<string, unknown>) => Promise<{ image: string }>
}
async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await pfetch(url, init)
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body?.error || `Request failed (${r.status})`)
  return body as T
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const workers = new Map<string, ExtWorker>()
const workerFor = (id: string) => {
  let w = workers.get(id)
  if (!w) { w = new ExtWorker(() => useExtensions.getState().list.find((e) => e.manifest.id === id), id); workers.set(id, w) }
  return w
}
/** A kit in a function may say "@wine-rack" for a kit of the same package. */
const resolveType = (ext: string, t: string) => (t.startsWith('@') ? kitKey(ext, t.slice(1)) : t)
/** Gathers what every turned-on extension contributes, and hands the cabinet kits to the cabinet code. */
function contributions(list: InstalledInfo[]) {
  const kits: ActiveKits = { interiors: new Map(), panels: new Map(), functions: new Map() }
  const out = { presets: [] as Tagged<PresetKit>[], renderStyles: [] as Tagged<RenderStyleKit>[], commands: [] as Tagged<CommandKit>[], providers: [] as Tagged<ProviderKit>[] }
  for (const e of list) {
    if (!e.enabled) continue
    const m = e.manifest, c = m.contributes, tag = { ext: m.id, extName: m.name }
    for (const k of c.cabinet?.interiors ?? []) { const key = kitKey(m.id, k.id); kits.interiors.set(key, { ...k, ext: m.id, key }) }
    for (const k of c.cabinet?.doorPanels ?? []) { const key = kitKey(m.id, k.id); kits.panels.set(key, { ...k, ext: m.id, key }) }
    for (const k of c.cabinet?.functions ?? []) { const key = kitKey(m.id, k.id); kits.functions.set(key, { ...k, interiors: k.interiors.map((x) => ({ ...x, type: resolveType(m.id, x.type) })), ext: m.id, key } as Owned<typeof k>) }
    out.presets.push(...(c.presets ?? []).map((p) => ({ ...p, ...tag })))
    out.renderStyles.push(...(c.renderStyles ?? []).map((p) => ({ ...p, ...tag })))
    out.commands.push(...(c.commands ?? []).map((p) => ({ ...p, ...tag })))
    // Providers only appear once the extension has the permission they need.
    if (e.grants.includes('render')) out.providers.push(...(c.renderProviders ?? []).map((p) => ({ ...p, ...tag })))
  }
  setKits(kits)
  return out
}
export const useExtensions = create<ExtState>((set, get) => {
  const apply = (list: InstalledInfo[], sources?: RegistrySource[]) => {
    for (const [id, w] of workers) if (!list.some((e) => e.manifest.id === id && e.enabled)) { w.stop(); workers.delete(id) }
    set({ list, loaded: true, ...(sources ? { sources } : {}), ...contributions(list) })
  }
  /** After an install or removal: the material library and the object collections may have changed. */
  const refreshContent = () => { void useMaterials.getState().load().catch(() => {}); void useObjects.getState().load().catch(() => {}) }
  const guard = async <T>(id: string, f: () => Promise<T>): Promise<T> => { set({ busy: id }); try { return await f() } finally { set({ busy: '' }) } }
  return {
    list: [], sources: [], loaded: false, error: '', market: null, busy: '', presets: [], renderStyles: [], commands: [], providers: [],
    load: async () => {
      try { const r = await call<{ extensions: InstalledInfo[]; sources: RegistrySource[] }>('/api/extensions'); apply(r.extensions, r.sources); set({ error: '' }) } catch (e: any) { set({ error: e.message, loaded: true }) }
    },
    loadMarket: async () => { set({ market: (await call<{ sources: MarketSource[] }>('/api/extensions/market')).sources }) },
    installFile: (file, accept) => guard(file.name, async () => {
      const fd = new FormData()
      fd.append('file', file); fd.append('accept', accept ? '1' : '0')
      const r = await call<{ warnings: string[] }>('/api/extensions/install-file', { method: 'POST', body: fd })
      await get().load(); refreshContent()
      return r.warnings
    }),
    installFromRegistry: (source, id, accept) => guard(id, async () => {
      const r = await call<{ warnings: string[] }>('/api/extensions/install', json('POST', { source, id, accept }))
      await Promise.all([get().load(), get().loadMarket()]); refreshContent()
      return r.warnings
    }),
    setEnabled: (id, on) => guard(id, async () => { await call(`/api/extensions/${id}/enable`, json('POST', { enabled: on })); await get().load() }),
    grant: (id, perms) => guard(id, async () => { await call(`/api/extensions/${id}/grant`, json('POST', { permissions: perms })); await get().load() }),
    uninstall: (id, removeContent) => guard(id, async () => { await call(`/api/extensions/${id}?content=${removeContent ? 1 : 0}`, { method: 'DELETE' }); await get().load(); if (get().market) await get().loadMarket(); refreshContent() }),
    addSource: async (url, name) => { await call('/api/extensions/registries', json('POST', { url, name })); await get().load(); await get().loadMarket() },
    removeSource: async (id) => { await call(`/api/extensions/registries/${id}`, { method: 'DELETE' }); await get().load(); await get().loadMarket() },
    runCommand: async (extId, id) => {
      const e = get().list.find((x) => x.manifest.id === extId)
      if (!e || !e.enabled) throw new Error('The extension is turned off')
      if (e.needsGrant.length) {
        const ok = await confirmDialog({ title: `Cho phép "${e.manifest.name}"?`, message: e.needsGrant.map((p) => `• ${PERMISSION_TEXT[p]}`).join('\n'), confirmLabel: 'Cho phép' })
        if (!ok) return
        await get().grant(extId, e.needsGrant)
      }
      await workerFor(extId).run('command', id, null, 10 * 60_000)
    },
    runProvider: async (extId, id, req) => {
      const e = get().list.find((x) => x.manifest.id === extId)
      if (!e || !e.enabled || !e.grants.includes('render')) throw new Error('The extension has no permission to render')
      const out = await workerFor(extId).run('provider', id, req, 5 * 60_000) as { image?: unknown } | null
      const image = out && typeof out.image === 'string' ? out.image : ''
      if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 40 * 1024 * 1024) throw new Error('The extension did not return a picture')
      return { image }
    },
  }
})
export const startExtensions = () => { void useExtensions.getState().load() }
