import { useEffect, useState } from 'react'
import { partGeometry } from './materials'
import * as THREE from 'three'
import { BUILDERS, partsForItem, materialParams, partStyle } from './catalog'
import { DEFAULT_COLORS, DEFAULT_SIZES, KINDS, VARIANTS, type Item, type Kind } from '../shared/schema'

/** Bump when the furniture builders change, so cached previews are re-rendered. */
const VERSION = 5
const CACHE_KEY = `builder3d.thumbs.v${VERSION}`
const SIZE = 192

/** Keys are a kind, or "kind:variant" for variants. */
export type Thumbs = Partial<Record<string, string>>

const WALL_MOUNTED = new Set<Kind>(['picture', 'mirror', 'window', 'door', 'curtain', 'tv'])

export function sampleItem(kind: Kind, variant?: string): Item {
  const v = variant ? VARIANTS[kind]?.find((x) => x.id === variant) : undefined
  return {
    id: 'thumb', kind, name: kind, position: [0, 0, 0], rotationY: 0, size: v?.size ?? DEFAULT_SIZES[kind],
    color: v?.color ?? DEFAULT_COLORS[kind], material: v?.material ?? (kind === 'sofa' || kind === 'armchair' || kind === 'chair' ? 'fabric' : 'matte'),
    ...(variant ? { variant } : {}),
  }
}

/** Renders one preview per library kind with an offscreen renderer. */
function renderAll(): Thumbs {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(1)
  renderer.setSize(SIZE, SIZE)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.outputColorSpace = THREE.SRGBColorSpace

  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a7f74', 2.2))
  const sun = new THREE.DirectionalLight('#ffffff', 2.4)
  sun.position.set(3, 5, 4)
  scene.add(sun)
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100)
  const box = new THREE.BoxGeometry(1, 1, 1)
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 24)
  const sph = new THREE.SphereGeometry(1, 20, 14)

  const out: Thumbs = {}
  const jobs: [Exclude<Kind, 'model'>, string | undefined][] = []
  for (const kind of KINDS) {
    if (kind === 'model') continue
    jobs.push([kind, undefined])
    for (const v of VARIANTS[kind] ?? []) jobs.push([kind, v.id])
  }
  for (const [kind, variant] of jobs) {
    const item = sampleItem(kind, variant)
    const [w, h, d] = item.size
    const group = new THREE.Group()
    const mats = new Map<string, THREE.MeshStandardMaterial>()
    for (const p of BUILDERS[kind](w, h, d, { variant })) {
      let m = mats.get(p.c)
      if (!m) {
        const st = partStyle(item, p.c)
        const mp = materialParams(st.material)
        m = new THREE.MeshStandardMaterial({ color: st.color, roughness: mp.roughness, metalness: mp.metalness * 0.6, transparent: !!mp.transparent, opacity: mp.opacity ?? 1 })
        if (p.c === 'glow') {
          m.emissive.set(st.color)
          m.emissiveIntensity = 0.8
        }
        mats.set(p.c, m)
      }
      const mesh = new THREE.Mesh(p.t === 'box' ? box : p.t === 'cyl' ? cyl : p.t === 'sph' ? sph : partGeometry(p.t, p.s), m)
      mesh.position.set(...p.p)
      mesh.scale.set(...p.s)
      if (p.r) mesh.rotation.set(...p.r)
      group.add(mesh)
    }
    scene.add(group)

    // Frame the object: three-quarter view, flatter for wall-mounted items.
    const b = new THREE.Box3().setFromObject(group)
    const center = b.getCenter(new THREE.Vector3())
    const radius = b.getSize(new THREE.Vector3()).length() / 2
    const dir = WALL_MOUNTED.has(kind) ? new THREE.Vector3(0.35, 0.15, 1) : new THREE.Vector3(0.9, 0.7, 1.1)
    if (kind === 'rug') dir.set(0.4, 1.4, 1)
    if (kind === 'downlight' || kind === 'linear_light' || kind === 'led_strip') dir.set(0.5, -0.9, 1)
    const dist = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.02
    camera.position.copy(center).addScaledVector(dir.normalize(), dist)
    camera.lookAt(center)
    renderer.render(scene, camera)
    out[variant ? `${kind}:${variant}` : kind] = renderer.domElement.toDataURL('image/webp', 0.85)

    scene.remove(group)
    mats.forEach((m) => m.dispose())
  }
  box.dispose(); cyl.dispose(); sph.dispose()
  renderer.dispose()
  renderer.forceContextLoss()
  return out
}

let cache: Thumbs | null = null

function load(): Thumbs {
  if (cache) return cache
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
    if (saved && typeof saved === 'object') return (cache = saved)
  } catch { /* re-render */ }
  try {
    cache = renderAll()
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
  } catch (e) {
    console.warn('Could not render library previews', e)
    cache = {}
  }
  return cache
}

/** Library previews, rendered once after the first paint and cached in localStorage. */
export function useThumbnails(): Thumbs {
  const [thumbs, setThumbs] = useState<Thumbs>(() => cache ?? {})
  useEffect(() => {
    if (cache) return setThumbs(cache)
    const id = requestAnimationFrame(() => setThumbs(load()))
    return () => cancelAnimationFrame(id)
  }, [])
  return thumbs
}

// ---------- Group previews ----------

let groupRenderer: THREE.WebGLRenderer | null = null
const groupCache = new Map<string, string>()

/** Renders several items together (as placed in the scene) into a small preview. */
export function renderItemsPreview(items: Item[]): string {
  const key = JSON.stringify(items.map((i) => [i.kind, i.size, i.color, i.material, i.parts, i.position, i.rotationY]))
  const hit = groupCache.get(key)
  if (hit) return hit
  if (!groupRenderer) {
    groupRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    groupRenderer.setPixelRatio(1)
    groupRenderer.setSize(SIZE, SIZE)
    groupRenderer.toneMapping = THREE.ACESFilmicToneMapping
    groupRenderer.outputColorSpace = THREE.SRGBColorSpace
  }
  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a7f74', 2.2))
  const sun = new THREE.DirectionalLight('#ffffff', 2.4)
  sun.position.set(3, 5, 4)
  scene.add(sun)
  const box = new THREE.BoxGeometry(1, 1, 1)
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 20)
  const sph = new THREE.SphereGeometry(1, 16, 12)
  const mats: THREE.Material[] = []
  for (const it of items) {
    const g = new THREE.Group()
    g.position.set(...it.position)
    g.rotation.y = THREE.MathUtils.degToRad(it.rotationY)
    if (it.kind === 'model') {
      // Imported models are drawn as their bounding box here.
      const m = new THREE.MeshStandardMaterial({ color: '#b9bcc4', roughness: 0.8 })
      mats.push(m)
      const mesh = new THREE.Mesh(box, m)
      mesh.scale.set(...it.size)
      mesh.position.y = it.size[1] / 2
      g.add(mesh)
    } else {
      const [w, h, d] = it.size
      const byRole = new Map<string, THREE.MeshStandardMaterial>()
      for (const p of partsForItem(it)) {
        let m = byRole.get(p.c)
        if (!m) {
          const st = partStyle(it, p.c)
          const mp = materialParams(st.material)
          m = new THREE.MeshStandardMaterial({ color: st.color, roughness: mp.roughness, metalness: mp.metalness * 0.6, transparent: !!mp.transparent, opacity: mp.opacity ?? 1 })
          byRole.set(p.c, m)
          mats.push(m)
        }
        const mesh = new THREE.Mesh(p.t === 'box' ? box : p.t === 'cyl' ? cyl : p.t === 'sph' ? sph : partGeometry(p.t, p.s), m)
        mesh.position.set(...p.p)
        mesh.scale.set(...p.s)
        if (p.r) mesh.rotation.set(...p.r)
        g.add(mesh)
      }
    }
    scene.add(g)
  }
  const b = new THREE.Box3().setFromObject(scene)
  const center = b.getCenter(new THREE.Vector3())
  const radius = Math.max(b.getSize(new THREE.Vector3()).length() / 2, 0.05)
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 500)
  // Face the group's front: average facing direction of its members.
  const yaw = Math.atan2(items.reduce((a, i) => a + Math.sin(THREE.MathUtils.degToRad(i.rotationY)), 0), items.reduce((a, i) => a + Math.cos(THREE.MathUtils.degToRad(i.rotationY)), 0))
  const dir = new THREE.Vector3(Math.sin(yaw) + 0.5 * Math.cos(yaw), 0.55, Math.cos(yaw) - 0.5 * Math.sin(yaw)).normalize()
  camera.position.copy(center).addScaledVector(dir, (radius / Math.sin(THREE.MathUtils.degToRad(15))) * 1.02)
  camera.lookAt(center)
  groupRenderer.render(scene, camera)
  const url = groupRenderer.domElement.toDataURL('image/webp', 0.85)
  box.dispose(); cyl.dispose(); sph.dispose()
  mats.forEach((m) => m.dispose())
  if (groupCache.size > 200) groupCache.clear()
  groupCache.set(key, url)
  return url
}
