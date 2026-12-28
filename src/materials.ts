/**
 * Materials at runtime: the shared texture library, three.js materials built from a part's style
 * (finish, fine-tuning, textures at real-world scale), geometry with UVs in meters, and the
 * finish presets offered in the material editor.
 */
import { chairShell, seatPad } from './chairGeo'
import * as THREE from 'three'
import { create } from 'zustand'
import { pfetch } from './api'
import { materialParams } from './catalog'
import { normalFromHeight } from './reliefMap'
import type { PartStyle, ResolvedStyle } from '../shared/schema'
import type { PolyHavenHit, TextureAsset, TextureCategory } from '../shared/library'
export type { TextureAsset, TextureCategory, PolyHavenHit }

async function parse(r: Response) {
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body?.error || `Request failed (${r.status})`)
  return body
}

// ---------- Library ----------
interface MatState {
  list: TextureAsset[]
  loaded: boolean
  load: () => Promise<void>
  importPolyHaven: (id: string) => Promise<TextureAsset>
  upload: (file: File, meta: { name: string; category: TextureCategory; size: number; aspect?: number }) => Promise<TextureAsset>
  update: (id: string, patch: { name?: string; size?: number; category?: TextureCategory }) => Promise<void>
  remove: (id: string) => Promise<void>
}
export const useMaterials = create<MatState>((set, get) => ({
  list: [],
  loaded: false,
  load: async () => set({ list: await pfetch('/api/materials').then(parse), loaded: true }),
  importPolyHaven: async (id) => {
    const e: TextureAsset = await pfetch('/api/materials/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).then(parse)
    if (!get().list.some((x) => x.id === e.id)) set({ list: [...get().list, e] })
    return e
  },
  upload: async (file, meta) => {
    const f = new FormData()
    f.append('image', file)
    f.append('name', meta.name)
    f.append('category', meta.category)
    f.append('size', String(meta.size))
    if (meta.aspect) f.append('aspect', String(meta.aspect))
    const e: TextureAsset = await pfetch('/api/materials/upload', { method: 'POST', body: f }).then(parse)
    set({ list: [...get().list, e] })
    return e
  },
  update: async (id, patch) => {
    const e: TextureAsset = await pfetch(`/api/materials/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }).then(parse)
    set({ list: get().list.map((x) => (x.id === id ? e : x)) })
    textureListeners.forEach((f) => f())
  },
  remove: async (id) => {
    await pfetch(`/api/materials/${id}`, { method: 'DELETE' }).then(parse)
    set({ list: get().list.filter((x) => x.id !== id) })
  },
}))
export const searchPolyHaven = (q: string, category = ''): Promise<PolyHavenHit[]> =>
  pfetch(`/api/materials/search?${new URLSearchParams({ q, category })}`).then(parse)
export const textureById = (id?: string) => (id ? useMaterials.getState().list.find((t) => t.id === id) : undefined)

export const CATEGORY_LABELS: Record<TextureCategory, string> = {
  wood: 'Wood', stone: 'Stone & marble', tile: 'Tiles', concrete: 'Plaster & concrete', fabric: 'Fabric', leather: 'Leather', metal: 'Metal', brick: 'Brick', other: 'Other',
}

// ---------- Textures ----------
const loader = new THREE.TextureLoader()
const baseTextures = new Map<string, { tex: THREE.Texture; ready: Promise<void> }>()
const transformed = new Map<string, THREE.Texture>()
const textureListeners = new Set<() => void>()
/** Called when a texture finished loading (canvases re-render). */
export function onTexturesChanged(fn: () => void) {
  textureListeners.add(fn)
  return () => { textureListeners.delete(fn) }
}
function base(url: string, srgb: boolean) {
  let e = baseTextures.get(url)
  if (!e) {
    let done!: () => void
    const ready = new Promise<void>((r) => (done = r))
    const tex = loader.load(url, () => { done(); textureListeners.forEach((f) => f()) }, undefined, () => done())
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.anisotropy = 8
    e = { tex, ready }
    baseTextures.set(url, e)
  }
  return e
}
/** A texture repeated every `tile` meters and rotated (on geometry whose UVs are in meters). Shared per setting. */
function textureFor(url: string, srgb: boolean, tile: number, rotationDeg: number, look: TexLook = {}) {
  const key = `${url}|${tile.toFixed(3)}|${rotationDeg.toFixed(1)}|${lookKey(look)}`
  let t = transformed.get(key)
  if (!t) {
    const b = base(url, srgb).tex
    t = b.clone()
    // Clones share the image; they need their own upload flag once it arrives.
    base(url, srgb).ready.then(() => { t!.needsUpdate = true })
    place(t, tile, rotationDeg, look)
    transformed.set(key, t)
  }
  return t
}
/** Strength of the relief: the style's own, else a gentle 50% for an uploaded photo (it has only colors), else 100%. */
export const reliefOf = (tex: TextureAsset | undefined, st: PartStyle) => st.bump ?? (tex && !tex.maps.normal && tex.provider === 'upload' ? 0.5 : 1)
const wantsRelief = (tex: TextureAsset, st: PartStyle) => !tex.maps.normal && (st.bump !== undefined ? st.bump > 0 : tex.provider === 'upload')
/** How a photo lies on a surface besides its size and turn: its proportions, stretch, shift and mirrored tiles (all optional). */
export interface TexLook { aspect?: number; stretch?: number; shiftU?: number; shiftV?: number; mirror?: boolean }
const lookOf = (tex: TextureAsset, st: PartStyle): TexLook => ({ aspect: tex.aspect, stretch: st.stretch, shiftU: st.shiftU, shiftV: st.shiftV, mirror: st.mirror })
const lookKey = (l: TexLook) => [l.aspect?.toFixed(3) ?? '', l.stretch ?? '', l.shiftU ?? '', l.shiftV ?? '', l.mirror ? 'm' : ''].join(',')
/** One tile is `tile` m wide and tile / aspect * stretch m high. UVs are in meters; three turns them first, then scales per axis. */
function place(t: THREE.Texture, tile: number, rotationDeg: number, l: TexLook) {
  t.repeat.set(1 / tile, (l.aspect ?? 1) / ((l.stretch ?? 1) * tile))
  t.rotation = THREE.MathUtils.degToRad(rotationDeg)
  t.center.set(0.5, 0.5)
  t.offset.set(l.shiftU ?? 0, l.shiftV ?? 0)
  t.wrapS = t.wrapT = l.mirror ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping
  t.needsUpdate = true
}
// A photo has only colors. For relief (the bump slider) a normal map is made from its brightness: threads and weave read as bumps.
const normalCanvases = new Map<string, HTMLCanvasElement>()
const derivedNormals = new Map<string, THREE.CanvasTexture>()
/** Brightness of the photo as height, turned into a normal map (OpenGL style, wraps at the edges so tiles join). */
export function heightToNormal(img: CanvasImageSource & { width: number; height: number }, strength = 3): HTMLCanvasElement {
  const k = Math.min(1, 512 / Math.max(img.width, img.height))
  const w = Math.max(2, Math.round(img.width * k)), h = Math.max(2, Math.round(img.height * k))
  const src = document.createElement('canvas')
  src.width = w; src.height = h
  const sg = src.getContext('2d', { willReadFrequently: true })!
  sg.drawImage(img, 0, 0, w, h)
  const d = sg.getImageData(0, 0, w, h).data
  const H = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) H[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255
  const out = document.createElement('canvas')
  out.width = w; out.height = h
  const og = out.getContext('2d')!
  const img2 = og.createImageData(w, h)
  img2.data.set(normalFromHeight(H, w, h, strength / 5))
  og.putImageData(img2, 0, 0)
  return out
}
/** The relief map of a color photo, placed like the photo; null until the photo has loaded. */
function derivedNormalFor(url: string, tile: number, rotationDeg: number, look: TexLook): THREE.Texture | null {
  const img = base(url, true).tex.image as (CanvasImageSource & { width: number; height: number }) | undefined
  if (!img || !img.width) return null
  const key = `${url}|${tile.toFixed(3)}|${rotationDeg.toFixed(1)}|${lookKey(look)}`
  let t = derivedNormals.get(key)
  if (!t) {
    let c = normalCanvases.get(url)
    if (!c) { c = heightToNormal(img); normalCanvases.set(url, c) }
    t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.NoColorSpace
    t.anisotropy = 8
    place(t, tile, rotationDeg, look)
    derivedNormals.set(key, t)
  }
  return t
}
/** Gives the material the relief of its photo (now, or as soon as the photo has loaded, if the style did not change meanwhile). */
function reliefFromPhoto(m: THREE.MeshStandardMaterial, still: () => boolean, url: string, tile: number, rot: number, look: TexLook) {
  m.normalMap = derivedNormalFor(url, tile, rot, look)
  if (!m.normalMap) base(url, true).ready.then(() => {
    const t = still() ? derivedNormalFor(url, tile, rot, look) : null
    if (t) { m.normalMap = t; m.needsUpdate = true; textureListeners.forEach((f) => f()) }
  })
}
/** Resolves when every texture this style uses has loaded (for previews). */
export function stylesReady(styles: PartStyle[]) {
  const urls: Promise<void>[] = []
  for (const s of styles) {
    const a = textureById(s.texture)
    if (!a) continue
    urls.push(base(a.maps.color, true).ready)
    if (a.maps.normal) urls.push(base(a.maps.normal, false).ready)
    if (a.maps.rough) urls.push(base(a.maps.rough, false).ready)
  }
  return Promise.all(urls)
}

// ---------- Materials ----------
/** Final numbers a style renders with (type defaults + fine-tuning). */
export function styleValues(st: ResolvedStyle) {
  const p = materialParams(st.material)
  return {
    roughness: st.roughness ?? p.roughness,
    metalness: st.metalness ?? p.metalness,
    opacity: st.opacity ?? p.opacity ?? 1,
    clearcoat: st.clearcoat ?? 0,
    sheen: st.sheen ?? (st.material === 'fabric' ? 0.25 : 0),
    bump: st.bump ?? 1,
    glow: st.glow ?? 0,
  }
}

/** New three.js material for a style. Physical, so lacquer and fabric sheen render (also in the path tracer). */
export function makeMaterial(st: ResolvedStyle) {
  const m = new THREE.MeshPhysicalMaterial()
  applyStyle(m, st)
  return m
}

/** Applies a style to a material: color, finish, fine-tuning and textures. */
export function applyStyle(m: THREE.MeshPhysicalMaterial, st: ResolvedStyle) {
  const v = styleValues(st)
  const tex = textureById(st.texture)
  m.color.set(st.color)
  m.roughness = v.roughness
  m.metalness = v.metalness
  m.opacity = v.opacity
  m.transparent = v.opacity < 0.999
  m.depthWrite = !m.transparent
  m.clearcoat = v.clearcoat
  m.clearcoatRoughness = 0.06
  m.sheen = v.sheen
  m.sheenRoughness = st.sheenRoughness ?? 0.7
  m.sheenColor.set(st.sheenColor ?? st.color).lerp(new THREE.Color('#ffffff'), st.sheenColor ? 0 : 0.4)
  m.emissive.set(v.glow > 0 ? st.color : '#000000')
  m.emissiveIntensity = v.glow > 0 ? v.glow * 2.2 : 1
  if (tex) {
    const tile = st.scale ?? tex.size
    const rot = st.rotation ?? 0
    const look = lookOf(tex, st)
    m.map = textureFor(tex.maps.color, true, tile, rot, look)
    if (tex.maps.normal) m.normalMap = textureFor(tex.maps.normal, false, tile, rot, look)
    // A photo without a normal map gets its relief from its own brightness once the Relief slider is used.
    else if (wantsRelief(tex, st)) reliefFromPhoto(m, () => m.userData.style === st, tex.maps.color, tile, rot, look)
    else m.normalMap = null
    m.normalScale.set(reliefOf(tex, st), reliefOf(tex, st))
    m.roughnessMap = tex.maps.rough ? textureFor(tex.maps.rough, false, tile, rot, look) : null
    // The roughness map holds the detail; the slider scales it (1 = as scanned).
    if (m.roughnessMap && st.roughness === undefined) m.roughness = 1
  } else {
    m.map = null
    m.normalMap = null
    m.roughnessMap = null
  }
  m.userData.style = st
  m.needsUpdate = true
}

/**
 * Overrides on top of an imported model's own material: only the fields the user set.
 * A texture replaces the model's color map (mapped on the model's own UVs, repeated every `scale` m).
 */
export function applyOverrides(m: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial, o: PartStyle) {
  if (o.material) {
    const p = materialParams(o.material)
    m.roughness = p.roughness
    m.metalness = p.metalness
    if (p.transparent) { m.transparent = true; m.opacity = p.opacity ?? 1 }
  }
  if (o.color) m.color.set(o.color)
  if (o.roughness !== undefined) m.roughness = o.roughness
  if (o.metalness !== undefined) m.metalness = o.metalness
  if (o.opacity !== undefined) { m.opacity = o.opacity; m.transparent = o.opacity < 0.999; m.depthWrite = !m.transparent }
  if (o.glow) { m.emissive.set(o.color ?? m.color); m.emissiveIntensity = o.glow * 2.2 }
  const phys = m as THREE.MeshPhysicalMaterial
  if (phys.isMeshPhysicalMaterial) {
    if (o.clearcoat !== undefined) { phys.clearcoat = o.clearcoat; phys.clearcoatRoughness = 0.06 }
    if (o.sheen !== undefined) { phys.sheen = o.sheen; phys.sheenRoughness = o.sheenRoughness ?? 0.7 }
    else if (o.sheenRoughness !== undefined) phys.sheenRoughness = o.sheenRoughness
    if (o.sheenColor) phys.sheenColor.set(o.sheenColor)
  }
  const tex = textureById(o.texture)
  if (tex) {
    const tile = o.scale ?? tex.size
    const rot = o.rotation ?? 0
    const look = lookOf(tex, o)
    m.map = textureFor(tex.maps.color, true, tile, rot, look)
    if (tex.maps.normal) m.normalMap = textureFor(tex.maps.normal, false, tile, rot, look)
    else if (wantsRelief(tex, o)) { m.userData.override = o; reliefFromPhoto(m, () => m.userData.override === o, tex.maps.color, tile, rot, look) }
    else m.normalMap = null
    m.roughnessMap = tex.maps.rough ? textureFor(tex.maps.rough, false, tile, rot, look) : null
    m.normalScale.set(reliefOf(tex, o), reliefOf(tex, o))
    if (!o.color) m.color.set('#ffffff')
  }
  m.needsUpdate = true
}

// ---------- Geometry with UVs in meters ----------
const geoCache = new Map<string, THREE.BufferGeometry>()
/**
 * Unit geometry (box 1x1x1, cylinder r=1 h=1, sphere r=1) for a part scaled by `s`, with UVs in meters,
 * so a texture tiles at the same real size on every part whatever its size.
 */
export function partGeometry(t: 'box' | 'cyl' | 'sph' | 'shell' | 'pad', s: [number, number, number]) {
  const q = (n: number) => Math.max(0.005, Math.round(Math.abs(n) * 200) / 200)
  const [sx, sy, sz] = [q(s[0]), q(s[1]), q(s[2])]
  const key = `${t}:${sx}:${sy}:${sz}`
  let g = geoCache.get(key)
  if (g) return g
  if (t === 'box') {
    g = new THREE.BoxGeometry(1, 1, 1)
    const uv = g.getAttribute('uv') as THREE.BufferAttribute
    // Faces in order +x, -x, +y, -y, +z, -z; 4 vertices each. u/v sizes per face in meters.
    const dims: [number, number][] = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]]
    for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
      const i = f * 4 + k
      uv.setXY(i, uv.getX(i) * dims[f][0], uv.getY(i) * dims[f][1])
    }
  } else if (t === 'cyl') {
    g = new THREE.CylinderGeometry(1, 1, 1, 24)
    const uv = g.getAttribute('uv') as THREE.BufferAttribute
    const pos = g.getAttribute('position') as THREE.BufferAttribute
    const nor = g.getAttribute('normal') as THREE.BufferAttribute
    const circ = Math.PI * (sx + sz)
    for (let i = 0; i < uv.count; i++) {
      if (Math.abs(nor.getY(i)) > 0.5) uv.setXY(i, pos.getX(i) * sx + 0.5, pos.getZ(i) * sz + 0.5)
      else uv.setXY(i, uv.getX(i) * circ, uv.getY(i) * sy)
    }
  } else if (t === 'shell') {
    g = chairShell(sx, sy, sz)
  } else if (t === 'pad') {
    g = seatPad(sx, sy, sz)
  } else {
    g = new THREE.SphereGeometry(1, 20, 14)
    const uv = g.getAttribute('uv') as THREE.BufferAttribute
    const r = (sx + sy + sz) / 3
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * r, uv.getY(i) * Math.PI * r)
  }
  geoCache.set(key, g)
  return g
}

// ---------- Finish presets (one click for non-3D users) ----------
export interface FinishPreset { id: string; label: string; style: PartStyle }
export const FINISH_PRESETS: FinishPreset[] = [
  { id: 'matte', label: 'Matte paint', style: { material: 'matte', roughness: 0.9, metalness: 0, clearcoat: 0, sheen: 0, opacity: 1 } },
  { id: 'satin', label: 'Satin', style: { material: 'matte', roughness: 0.5, metalness: 0, clearcoat: 0, sheen: 0, opacity: 1 } },
  { id: 'gloss', label: 'High gloss', style: { material: 'glossy', roughness: 0.12, metalness: 0, clearcoat: 0.6, sheen: 0, opacity: 1 } },
  { id: 'lacquer', label: 'Piano lacquer', style: { material: 'glossy', roughness: 0.05, metalness: 0, clearcoat: 1, sheen: 0, opacity: 1 } },
  { id: 'oiled_wood', label: 'Oiled wood', style: { material: 'wood', roughness: 0.65, metalness: 0, clearcoat: 0, opacity: 1 } },
  { id: 'varnished', label: 'Varnished wood', style: { material: 'wood', roughness: 0.4, metalness: 0, clearcoat: 0.5, opacity: 1 } },
  { id: 'linen', label: 'Linen / cotton', style: { material: 'fabric', roughness: 1, metalness: 0, sheen: 0.2, sheenRoughness: 0.85, clearcoat: 0, opacity: 1 } },
  { id: 'velvet', label: 'Velvet', style: { material: 'fabric', roughness: 0.9, metalness: 0, sheen: 1, sheenRoughness: 0.35, clearcoat: 0, opacity: 1 } },
  { id: 'leather', label: 'Leather', style: { material: 'fabric', roughness: 0.55, metalness: 0, sheen: 0.15, sheenRoughness: 0.6, clearcoat: 0.1, opacity: 1 } },
  { id: 'brushed', label: 'Brushed metal', style: { material: 'metal', roughness: 0.38, metalness: 1, clearcoat: 0, opacity: 1 } },
  { id: 'polished', label: 'Polished metal', style: { material: 'metal', roughness: 0.08, metalness: 1, clearcoat: 0, opacity: 1 } },
  { id: 'clear_glass', label: 'Clear glass', style: { material: 'glass', roughness: 0.03, metalness: 0, opacity: 0.25 } },
  { id: 'frosted', label: 'Frosted glass', style: { material: 'glass', roughness: 0.55, metalness: 0, opacity: 0.6 } },
  { id: 'stone_polished', label: 'Polished stone', style: { material: 'glossy', roughness: 0.15, metalness: 0, clearcoat: 0.4, opacity: 1 } },
  { id: 'stone_honed', label: 'Honed stone', style: { material: 'matte', roughness: 0.6, metalness: 0, clearcoat: 0, opacity: 1 } },
  { id: 'led', label: 'Glowing (LED)', style: { material: 'matte', roughness: 0.6, metalness: 0, glow: 0.8, opacity: 1 } },
]

/** Plain words for the AI render ("walnut veneer texture, satin varnish"). */
export function describeStyle(st: ResolvedStyle) {
  const v = styleValues(st)
  const tex = textureById(st.texture)
  const finish =
    st.material === 'glass' ? (v.roughness > 0.35 ? 'frosted glass' : 'clear glass')
      : v.metalness > 0.6 ? (v.roughness < 0.2 ? 'polished metal' : 'brushed metal')
      : v.clearcoat > 0.7 ? 'high-gloss lacquer' : v.clearcoat > 0.25 ? 'varnished'
      : v.sheen > 0.7 ? 'velvet' : v.roughness < 0.25 ? 'glossy' : v.roughness < 0.6 ? 'satin' : 'matte'
  return [tex ? `${tex.name.toLowerCase()} (${tex.category})` : null, finish, v.glow > 0.2 ? 'glowing' : null].filter(Boolean).join(', ')
}
// Dev-only handle for automated UI checks.
if (import.meta.env.DEV) (window as any).__mats = { useMaterials, makeMaterial, applyStyle, heightToNormal, textureById }
