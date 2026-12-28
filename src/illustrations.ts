/**
 * Client side of product illustrations: the shared photo library, the image each object
 * uses, and the illustration references an AI render sends for what the camera shows.
 */
import { create } from 'zustand'
import { pfetch } from './api'
import { downscaleImage, screenRegion, type ActiveRefs, type VisibleItem } from './references'
import { KIND_LABELS, itemSlots } from './catalog'
import { textureById } from './materials'
import { effectiveIllustration, productKey, type LibraryIllustration } from '../shared/illustrations'
import type { Group, Illustration, Item, SceneData } from '../shared/schema'

export interface StockHit {
  id: string; title: string; creator?: string; license: string; licenseUrl?: string; sourceUrl?: string; thumb: string; width?: number; height?: number
}

export interface BrandProduct { slug: string; name: string; url: string }
export interface BrandCandidate { url: string; thumb: string; name: string; kind: 'photo' | 'drawing' | 'other'; match: boolean }
export interface BrandPreview { title: string; product: string; pageUrl: string; matched: boolean; candidates: BrandCandidate[] }
async function parse(r: Response) {
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body?.error || `Request failed (${r.status})`)
  return body
}
const post = (url: string, data: unknown) => pfetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }).then(parse)

interface IllState {
  list: LibraryIllustration[]
  loaded: boolean
  load: () => Promise<void>
  upload: (key: string, file: File) => Promise<LibraryIllustration>
  importStock: (key: string, hit: StockHit) => Promise<LibraryIllustration>
  importBrand: (key: string, c: BrandCandidate, product: string, pageUrl: string) => Promise<LibraryIllustration>
  removeStock: (key: string) => Promise<number>
  makeDefault: (id: string) => Promise<void>
  remove: (id: string) => Promise<void>
}

export const useIllustrations = create<IllState>((set, get) => ({
  list: [],
  loaded: false,
  load: async () => {
    const list: LibraryIllustration[] = await pfetch('/api/illustrations').then(parse)
    set({ list, loaded: true })
  },
  upload: async (key, file) => {
    const form = new FormData()
    form.append('image', await downscaleImage(file), 'illustration.jpg')
    form.append('key', key)
    form.append('title', file.name.replace(/\.\w+$/, '').slice(0, 120))
    const e: LibraryIllustration = await pfetch('/api/illustrations/upload', { method: 'POST', body: form }).then(parse)
    set({ list: [...get().list, e] })
    return e
  },
  importStock: async (key, hit) => {
    const e: LibraryIllustration = await post('/api/illustrations/import', { key, title: hit.id })
    if (!get().list.some((x) => x.id === e.id)) set({ list: [...get().list, e] })
    return e
  },
  importBrand: async (key, c, product, pageUrl) => {
    const e: LibraryIllustration = await post('/api/illustrations/brand/import', { key, imageUrl: c.url, product, pageUrl, brand: 'Molteni&C' })
    // The new photo is the product's default: first in its list.
    set({ list: [e, ...get().list.filter((x) => x.id !== e.id)] })
    return e
  },
  removeStock: async (key) => {
    const { removed } = await post('/api/illustrations/remove-stock', { key })
    set({ list: get().list.filter((x) => !(x.key === key && x.provider === 'commons')) })
    return removed as number
  },
  makeDefault: async (id) => {
    await post(`/api/illustrations/${id}/default`, {})
    const e = get().list.find((x) => x.id === id)
    if (e) set({ list: [e, ...get().list.filter((x) => x !== e)] })
  },
  remove: async (id) => {
    await pfetch(`/api/illustrations/${id}`, { method: 'DELETE' }).then(parse)
    set({ list: get().list.filter((x) => x.id !== id) })
  },
}))

export const searchStock = (q: string, page = 1): Promise<StockHit[]> =>
  pfetch(`/api/illustrations/search?${new URLSearchParams({ q, page: String(page) })}`).then(parse)

export const searchBrand = (q: string): Promise<BrandProduct[]> => pfetch(`/api/illustrations/brand/search?${new URLSearchParams({ q })}`).then(parse)
export const previewBrandPage = (url: string): Promise<BrandPreview> => post('/api/illustrations/brand/preview', { url })
export const toIllustration = (e: LibraryIllustration): Illustration => ({ url: e.url, libId: e.id, label: e.title })

/** Library photos for a product (its own first; a variant with none falls back to its kind's). */
export function optionsFor(list: LibraryIllustration[], key: string) {
  const own = list.filter((e) => e.key === key)
  return own.length || !key.includes(':') ? own : list.filter((e) => e.key === key.split(':')[0])
}

/** Default photo per product key: the first in the library list. */
export function defaultsOf(list: LibraryIllustration[]) {
  const cache = new Map<string, Illustration | undefined>()
  return (key: string) => {
    if (!cache.has(key)) {
      const e = optionsFor(list, key)[0]
      cache.set(key, e ? toIllustration(e) : undefined)
    }
    return cache.get(key)
  }
}

/** The illustration an item shows and renders with, given the current library. */
export function illustrationOf(it: Item, groups: Group[] | undefined, list: LibraryIllustration[]): ReturnType<typeof effectiveIllustration> {
  const defaults = defaultsOf(list)
  const eff = effectiveIllustration(it, groups, defaults)
  // A library photo that was deleted (e.g. old stock photos replaced by brand photos) falls back to the product's default.
  if (eff && eff.ill.url.startsWith('/library/') && !list.some((e) => e.url === eff.ill.url)) {
    // A group's photo is gone: the item shows its own choice or the default.
    if (eff.source === 'group') return illustrationOf({ ...it, groupId: undefined }, undefined, list)
    const d = defaults(productKey(it))
    return d ? { ill: d, source: 'default' as const } : null
  }
  return eff
}

export function libraryEntry(list: LibraryIllustration[], ill: Illustration | null | undefined) {
  return ill ? list.find((e) => e.id === ill.libId || e.url === ill.url) : undefined
}

export { productKey }

export type RenderRef = { url: string; label: string; kind: 'object' | 'style' | 'material' }
export interface IllustrationUse { url: string; title?: string; groupName?: string; items: VisibleItem[]; image?: number }

/** "the 2 dining chairs" / "the sofa" */
function nameOf(items: VisibleItem[]) {
  const kinds = new Map<string, number>()
  for (const v of items) {
    const k = KIND_LABELS[v.item.kind].toLowerCase()
    kinds.set(k, (kinds.get(k) ?? 0) + 1)
  }
  return [...kinds].map(([k, n]) => (n > 1 ? `the ${n} ${k}s` : `the ${k}`)).join(' and ')
}
/** Bounding box of several screen boxes. */
function unionBox(items: VisibleItem[]): [number, number, number, number] {
  return [Math.min(...items.map((v) => v.box[0])), Math.min(...items.map((v) => v.box[1])), Math.max(...items.map((v) => v.box[2])), Math.max(...items.map((v) => v.box[3]))]
}

/**
 * Everything the AI render sends besides the viewport, in image order (image 2, 3, ...):
 * exact-object references, then product illustrations of the objects in view (one image per
 * photo, a group counts once), then style references. At most `max` images in total.
 */
export function planRenderRefs(
  scene: SceneData, active: ActiveRefs, list: LibraryIllustration[], useRefs: boolean, refLabel: (r: ActiveRefs['refs'][number]) => string, max = 12,
) {
  if (!useRefs) return { refs: [] as RenderRef[], uses: [] as IllustrationUse[], imageOf: new Map<string, number>(), swatchOf: new Map<string, number>(), swatches: [] as SwatchUse[] }
  const exact = active.objectRefs.map(({ ref, items }) => ({
    url: ref.url,
    kind: 'object' as const,
    label: `${ref.name}: make ${items.map((v) => `the ${KIND_LABELS[v.item.kind].toLowerCase()} at the ${screenRegion(v.box)}`).join(' and ')} look exactly like the object in this reference (same design, shape, materials and color)${ref.note ? `; ${ref.note}` : ''}`,
    items,
  }))
  const exactIds = new Set(exact.flatMap((e) => e.items.map((v) => v.item.id)))
  // One entry per image: a group's photo stands for the whole group; equal photos are merged.
  const byUrl = new Map<string, IllustrationUse>()
  for (const v of active.visibleItems) {
    if (v.area < 0.0015 || exactIds.has(v.item.id)) continue
    const eff = illustrationOf(v.item, scene.groups, list)
    if (!eff) continue
    // The same stock photo can sit under several products; send it once.
    const id = libraryEntry(list, eff.ill)?.sourceUrl ?? eff.ill.url
    const u = byUrl.get(id) ?? { url: eff.ill.url, title: eff.ill.label, groupName: eff.source === 'group' ? eff.group?.name : undefined, items: [] }
    u.items.push(v)
    byUrl.set(id, u)
  }
  const area = (u: IllustrationUse) => u.items.reduce((s, v) => s + v.area, 0)
  const uses = [...byUrl.values()].sort((a, b) => area(b) - area(a))
  const styles = active.refs.map((r) => ({ url: r.url, label: refLabel(r), kind: 'style' as const }))
  const swatchAll = textureSwatches(active.visibleItems)
  const objectBudget = Math.max(0, max - Math.min(styles.length, 3) - Math.min(swatchAll.length, 3))
  const exactRefs = exact.slice(0, objectBudget)
  const usedUses = uses.slice(0, Math.max(0, objectBudget - exactRefs.length))
  const usedSwatches = swatchAll.slice(0, Math.max(0, Math.min(3, max - exactRefs.length - usedUses.length - Math.min(styles.length, 3))))
  const ills: RenderRef[] = usedUses.map((u) => {
    const where = u.groupName
      ? `the "${u.groupName}" group (${nameOf(u.items)}) at the ${screenRegion(unionBox(u.items))}`
      : u.items.slice(0, 4).map((v) => `the ${KIND_LABELS[v.item.kind].toLowerCase()} at the ${screenRegion(v.box)}`).join(', ') + (u.items.length > 4 ? ` and ${u.items.length - 4} more like it` : '')
    return { url: u.url, kind: 'object', label: `product photo${u.title ? ` "${u.title.slice(0, 60)}"` : ''} for ${where}` }
  })
  const swatchRefs: RenderRef[] = usedSwatches.map((w) => ({
    url: w.url, kind: 'material',
    label: `${w.name} texture (${w.category}, one repeat = ${Math.round(w.tile * 100)} cm) for ${w.targets.slice(0, 4).map((t) => `the ${t.part} of the ${t.kind} at the ${screenRegion(t.box)}`).join(', ')}${w.targets.length > 4 ? ` and ${w.targets.length - 4} more surfaces` : ''}`,
  }))
  const refs: RenderRef[] = [...exactRefs.map(({ items: _i, ...r }) => r), ...ills, ...swatchRefs]
  refs.push(...styles.slice(0, max - refs.length))
  // Image numbers as the server counts them: the viewport is image 1.
  const imageOf = new Map<string, number>()
  exactRefs.forEach((e, i) => e.items.forEach((v) => imageOf.set(v.item.id, i + 2)))
  usedUses.forEach((u, i) => {
    u.image = exactRefs.length + i + 2
    u.items.forEach((v) => imageOf.set(v.item.id, u.image!))
  })
  const swatchOf = new Map<string, number>()
  usedSwatches.forEach((w, i) => swatchOf.set(w.id, exactRefs.length + usedUses.length + i + 2))
  return { refs, uses: usedUses, imageOf, swatchOf, swatches: usedSwatches }
}

export interface SwatchUse { id: string; url: string; name: string; category: string; tile: number; targets: { kind: string; part: string; box: [number, number, number, number] }[]; area: number }
/** Textures on the objects in view, the ones covering most of the frame first. */
function textureSwatches(visible: VisibleItem[]): SwatchUse[] {
  const by = new Map<string, SwatchUse>()
  for (const v of visible) {
    if (v.area < 0.002 || !v.item.parts) continue
    const labels = new Map(itemSlots(v.item).map((x) => [x.slot, x.label.toLowerCase()]))
    for (const [slot, st] of Object.entries(v.item.parts)) {
      const tex = textureById(st.texture)
      if (!tex) continue
      const w = by.get(tex.id) ?? { id: tex.id, url: tex.maps.color, name: tex.name, category: tex.category, tile: st.scale ?? tex.size, targets: [], area: 0 }
      w.targets.push({ kind: KIND_LABELS[v.item.kind].toLowerCase(), part: labels.get(slot) ?? slot.replace(/^mat:/, ''), box: v.box })
      w.area += v.area
      by.set(tex.id, w)
    }
  }
  return [...by.values()].sort((a, b) => b.area - a.area)
}
