import { useStore } from './store'
import { pfetch } from './api'
import { viewportApi } from './Viewport'
import { DEFAULT_LENS, newId, WHOLE_SCENE, type Item, type Reference, type SavedView, type SceneData } from '../shared/schema'
import { KIND_LABELS, itemSlots, partStyle, type Role } from './catalog'
import { lightingSummary } from './lighting'
import { describeStyle } from './materials'

/** Downscales an image file to a JPEG (max 1600 px, white behind transparency). */
export function downscaleImage(file: File): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k)
      c.height = Math.round(img.height * k)
      const g = c.getContext('2d')!
      g.fillStyle = '#fff'
      g.fillRect(0, 0, c.width, c.height)
      g.drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url)
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), 'image/jpeg', 0.88)
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Could not read ${file.name}`)) }
    img.src = url
  })
}

/** Downscales an image file and stores it with the project's references. */
export async function uploadReference(file: File): Promise<string> {
  const blob = await downscaleImage(file)
  const form = new FormData()
  form.append('image', blob, 'reference.jpg')
  const r = await pfetch('/api/references', { method: 'POST', body: form })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body?.error || `Upload failed (${r.status})`)
  return body.url as string
}

export function zoneName(scene: SceneData, id: string) {
  if (id === WHOLE_SCENE) return 'Whole space'
  return scene.zones?.find((z) => z.id === id)?.name ?? 'Removed room'
}

/** References pinned to a zone (including whole-space ones). */
export function refsForZone(scene: SceneData, zoneId: string | null): Reference[] {
  return (scene.references ?? []).filter((r) => r.zones.includes(WHOLE_SCENE) || (zoneId !== null && r.zones.includes(zoneId)))
}

export interface VisibleItem { item: Item; box: [number, number, number, number]; area: number }

export interface ActiveRefs {
  /** Style references: pinned on the view, or of the rooms in view. */
  refs: Reference[]
  /** "view": pinned on the saved view; "rooms": from the rooms the camera sees. */
  source: 'view' | 'rooms' | 'none'
  zones: { id: string; name: string; share: number }[]
  view?: SavedView
  /** Exact-object references for items that are visible, largest on screen first. */
  objectRefs: { ref: Reference; items: VisibleItem[] }[]
  visibleItems: VisibleItem[]
}

/** Which references apply to what the camera shows now. */
export function activeReferences(scene: SceneData, viewId: string | null): ActiveRefs {
  const all = scene.references ?? []
  const view = viewId ? scene.views?.find((v) => v.id === viewId) : undefined
  const zones = viewportApi.visibleZones().map((z) => ({ ...z, name: zoneName(scene, z.id) }))
  const byId = new Map(scene.items.map((i) => [i.id, i]))
  const visibleItems: VisibleItem[] = viewportApi.visibleItems().flatMap((v) => (byId.has(v.id) ? [{ item: byId.get(v.id)!, box: v.box, area: v.area }] : []))
  const visIdx = new Map(visibleItems.map((v) => [v.item.id, v]))
  const objectRefs = all
    .map((r) => ({ ref: r, items: (r.items ?? []).map((id) => visIdx.get(id)).filter((v): v is VisibleItem => !!v) }))
    .filter((o) => o.items.length)
    .sort((a, b) => Math.max(...b.items.map((i) => i.area)) - Math.max(...a.items.map((i) => i.area)))
  const objectRefIds = new Set(objectRefs.map((o) => o.ref.id))
  if (view?.refIds.length) {
    const refs = view.refIds.map((id) => all.find((r) => r.id === id)!).filter((r) => r && !objectRefIds.has(r.id))
    return { refs, source: 'view', zones, view, objectRefs, visibleItems }
  }
  const ids = new Set(zones.map((z) => z.id))
  const refs = all.filter((r) => !objectRefIds.has(r.id) && (r.zones.includes(WHOLE_SCENE) || r.zones.some((z) => ids.has(z))))
  // Order by how much of the frame each reference's rooms take.
  const weight = (r: Reference) => Math.max(r.zones.includes(WHOLE_SCENE) ? 0.01 : 0, ...zones.filter((z) => r.zones.includes(z.id)).map((z) => z.share))
  refs.sort((a, b) => weight(b) - weight(a))
  return { refs, source: refs.length ? 'rooms' : 'none', zones, view, objectRefs, visibleItems }
}

/** "left / center / right" + "top / middle / bottom" plus exact percentages, for the image model. */
export function screenRegion(box: [number, number, number, number]) {
  const [x0, y0, x1, y1] = box
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  const h = cx < 0.36 ? 'left' : cx > 0.64 ? 'right' : 'center'
  const v = cy < 0.36 ? 'upper' : cy > 0.64 ? 'lower' : 'middle'
  const pct = (n: number) => Math.round(n * 100)
  return `${v} ${h} of the frame (x ${pct(x0)}-${pct(x1)}%, y ${pct(y0)}-${pct(y1)}%)`
}

const NAMED: [string, number, number, number][] = [
  ['white', 245, 245, 242], ['off-white', 236, 230, 218], ['cream', 241, 229, 209], ['beige', 216, 200, 175], ['sand', 201, 183, 156],
  ['taupe', 150, 135, 120], ['light grey', 200, 200, 200], ['grey', 140, 143, 148], ['charcoal', 55, 57, 60], ['black', 22, 22, 24],
  ['light oak', 200, 160, 110], ['oak', 168, 121, 77], ['walnut', 100, 66, 44], ['cognac', 150, 87, 52], ['terracotta', 180, 90, 60],
  ['brick red', 140, 59, 42], ['burgundy', 110, 30, 40], ['rust orange', 189, 104, 72], ['mustard', 200, 160, 60], ['olive', 110, 115, 70],
  ['sage green', 140, 160, 125], ['forest green', 55, 90, 60], ['teal', 40, 110, 110], ['light blue', 160, 195, 220], ['dusty blue', 110, 140, 170],
  ['navy', 30, 45, 80], ['blush pink', 225, 180, 170], ['lavender', 180, 165, 200], ['brass', 180, 150, 80], ['silver', 190, 190, 195],
]
function toLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
  const R = lin(r), G = lin(g), B = lin(b)
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const x = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047)
  const y = f(R * 0.2126 + G * 0.7152 + B * 0.0722)
  const z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}
const NAMED_LAB = NAMED.map(([n, r, g, b]) => [n, toLab(r, g, b)] as const)
const METALS: [string, number, number, number][] = [
  ['brushed brass', 184, 145, 70], ['gold', 212, 175, 55], ['bronze', 140, 100, 60], ['copper', 184, 115, 51],
  ['silver', 192, 192, 196], ['chrome', 220, 222, 226], ['gunmetal', 85, 88, 92], ['black', 25, 25, 27], ['white', 240, 240, 238],
]
const METAL_LAB = METALS.map(([n, r, g, b]) => [n, toLab(r, g, b)] as const)

/** Nearest plain-English color name (perceptual CIELAB distance); image models follow names better than hex. */
export function colorName(hex: string, material?: string) {
  const n = parseInt(hex.slice(1), 16)
  const [L, A, B] = toLab((n >> 16) & 255, (n >> 8) & 255, n & 255)
  const table = material === 'metal' ? METAL_LAB : NAMED_LAB
  let best = table[0][0], d = Infinity
  for (const [name, [l, a, b]] of table) {
    const e = (L - l) ** 2 + (A - a) ** 2 + (B - b) ** 2
    if (e < d) { d = e; best = name }
  }
  return best
}

const MATERIAL_WORDS: Record<string, string> = { matte: 'matte', wood: 'wood', metal: 'metal', fabric: 'fabric', glossy: 'glossy lacquer', glass: 'glass' }

/** One line per visible item: what it is, its part finishes, and where it is in the frame. */
export function describeItem(v: VisibleItem, image?: number, swatchOf?: Map<string, number>) {
  const it = v.item
  const kind = KIND_LABELS[it.kind].toLowerCase()
  let finish = ''
  if (it.kind === 'model') {
    const custom = Object.entries(it.parts ?? {}).map(([slot, o]) => {
      const n = o.texture ? swatchOf?.get(o.texture) : undefined
      return o.texture || o.color ? `${slot.replace(/^mat:/, '').toLowerCase()} ${o.texture ? describeStyle({ ...o, color: o.color ?? '#ffffff', material: o.material ?? 'matte' }) : colorName(o.color!, o.material)}${n ? ` (texture image ${n})` : ''}` : ''
    }).filter(Boolean)
    finish = custom.length ? `custom object; ${custom.slice(0, 4).join(', ')}` : 'imported 3D model; keep its look'
  } else {
    const parts = itemSlots(it)
      .filter((p) => !['glass', 'glow', 'screen', 'mirror'].includes(p.slot) || it.parts?.[p.slot])
      .slice(0, 4)
      .map((p) => {
        const st = partStyle(it, p.slot as Role)
        const o = it.parts?.[p.slot]
        // Textured or fine-tuned parts: name the texture and finish (and its swatch image).
        if (o && (o.texture || o.clearcoat || o.sheen || o.roughness !== undefined || o.metalness !== undefined || o.glow)) {
          const n = o.texture ? swatchOf?.get(o.texture) : undefined
          const tint = o.texture && st.color.toLowerCase() !== '#ffffff' ? `${colorName(st.color, st.material)}-tinted ` : !o.texture ? `${colorName(st.color, st.material)} ` : ''
          return `${p.label.toLowerCase()} ${tint}${describeStyle(st)}${n ? ` (texture image ${n})` : ''}`
        }
        return `${p.label.toLowerCase()} ${colorName(st.color, st.material)} ${MATERIAL_WORDS[st.material]}`
      })
    finish = parts.join(', ')
  }
  const name = it.name && it.name.toLowerCase() !== kind ? ` "${it.name.replace(/^.*?•\s*/, '')}"` : ''
  return `${kind}${name}: ${finish}; ${screenRegion(v.box)}${image ? `; must look exactly like the product in image ${image}` : ''}`
}

/** Text the AI render gets about what is in the frame (largest items first). */
export function sceneDetails(scene: SceneData, active: ActiveRefs, imageOf?: Map<string, number>, swatchOf?: Map<string, number>, maxItems = 24) {
  const lines: string[] = []
  const rooms = active.zones.length
    ? active.zones.map((z) => {
        const zone = scene.zones?.find((x) => x.id === z.id)
        return zone ? `${zone.name}: ${colorName(zone.floorColor)} ${zone.floorType} floor` : ''
      }).filter(Boolean)
    : [`${colorName(scene.room.floorColor)} ${scene.room.floorType} floor`]
  lines.push(`Walls: ${colorName(scene.room.wallColor)}. ${rooms.join('; ')}.`)
  lines.push(lightingSummary(scene))
  const items = active.visibleItems.filter((v) => v.area > 0.002).slice(0, maxItems)
  if (items.length) lines.push('Visible objects (keep each where it is): ' + items.map((v, i) => `${i + 1}) ${describeItem(v, imageOf?.get(v.item.id), swatchOf)}`).join('; ') + '.')
  return lines.join(' ')
}

/** How a reference is described to the image model: where it applies and what to take from it. */
export function refLabel(scene: SceneData, r: Reference, visibleZoneIds?: Set<string>) {
  const where = r.zones.includes(WHOLE_SCENE)
    ? 'the whole space'
    : r.zones.filter((z) => !visibleZoneIds || visibleZoneIds.has(z)).map((z) => zoneName(scene, z)).join(' and ') || r.zones.map((z) => zoneName(scene, z)).join(' and ') || 'this view'
  return `${r.name} (for ${where}${r.note ? `; ${r.note}` : ''})`
}

/** Saves the current camera as a pinned view with a small preview. */
export async function saveCurrentView(name: string, refIds: string[] = [], opts: { silent?: boolean } = {}): Promise<SavedView | null> {
  const cam = viewportApi.cameraState()
  if (!cam) return null
  const shots = await viewportApi.captureViews([], { maxWidth: 320 })
  const view: SavedView = { id: newId('view'), name: name.trim().slice(0, 60) || 'View', position: cam.position, target: cam.target, refIds, thumb: shots[0]?.image, lens: useStore.getState().lens }
  const st = useStore.getState()
  const add = (s: SceneData) => ({ ...s, views: [...(s.views ?? []), view] })
  // The agent records its whole turn as one undo step, so it saves silently.
  if (opts.silent) st.agentApply(add(st.scene))
  else st.updateScene(add)
  st.setActiveViewId(view.id)
  return view
}

export function goToView(view: SavedView) {
  const st = useStore.getState()
  st.setLens(view.lens ?? DEFAULT_LENS)
  st.setCamera({ view: 'pose', position: view.position, target: view.target })
  // Set after the camera command so the controls' "start" event does not clear it.
  setTimeout(() => st.setActiveViewId(view.id), 0)
}
