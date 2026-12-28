import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { Html, OrbitControls, TransformControls, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import type { WebGLPathTracer } from 'three-gpu-pathtracer'
import { computePose, describePose, sceneBounds, type CameraSpec, type Pose } from './camera'
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'
import { DEFAULT_LIGHTING, lensToFov, lightOf, type LightSpec, type LightingSettings } from '../shared/schema'
import { effectiveLumens, kelvinToHex, lightEmitters, type Emitter } from './lighting'
import { openingOfItem, roomWalls } from './plan'
import { BuildLayer } from './BuildLayer'

RectAreaLightUniformsLib.init()
import { QUALITY, editingCeiling, useStore, type WallMode } from './store'
import { makeSkyTexture, skyModel, sunDirection, sunOf } from './sky'
import { partsForItem, partStyle, type Role } from './catalog'
import { CeilingsView, RoofsView } from './CeilingRoofView'
import { applyOverrides, makeMaterial, onTexturesChanged, partGeometry, useMaterials } from './materials'
import type { FloorType, Item, Room, SceneData, Wall, WallFinish, Zone } from '../shared/schema'
import { showMenu3d } from './contextMenu'
import { itemMenu } from './menus'
import { nextFrames as nextFramesLimited } from './frames'
import { showMenu } from './contextMenu'
import { editItemInModelMode, useStudio } from './modelStudio'

// ---------- Bridge used by UI panels ----------
export interface ViewShot {
  image?: string
  error?: string
  pose?: ReturnType<typeof describePose>
  /** Numbers drawn on the image, when annotated. */
  legend?: { n: number; id: string; name: string; kind: string }[]
}

export const viewportApi = {
  /** Returns a PNG data URL of the current canvas with editing helpers hidden. */
  capture: async (): Promise<string> => '',
  /** Current camera position and target. */
  cameraState: (): { position: [number, number, number]; target: [number, number, number] } | null => null,
  /**
   * Items seen by the current camera, largest first, with their screen box as fractions
   * of the frame (x0, y0, x1, y1; 0,0 = top left). Items hidden behind walls or other items are left out.
   */
  visibleItems: (): { id: string; box: [number, number, number, number]; area: number }[] => [],
  /** Rooms seen by the current camera, most visible first (floor samples not hidden by walls). */
  visibleZones: (): { id: string; share: number }[] => [],
  /** Moves the camera to each view (or keeps it), renders, and returns JPEG shots for the agent. */
  captureViews: async (_views: CameraSpec[], _opts?: { annotate?: boolean; maxWidth?: number; walls?: WallMode }): Promise<ViewShot[]> => [],
}

// Dev-only handle for automated UI checks.
if (import.meta.env.DEV) (window as any).__viewportApi = viewportApi

/** False when an item's geometry is hidden (e.g. a picture while walls are cut down). */
function itemShown(g: THREE.Object3D) {
  let shown = false
  g.traverse((o) => {
    if (shown || !(o as THREE.Mesh).isMesh) return
    for (let x: THREE.Object3D | null = o; x; x = x.parent) if (!x.visible) return
    shown = true
  })
  return shown
}

const nextFrames = () => nextFramesLimited(2)

/** Copies the WebGL canvas into a downscaled JPEG, drawing room names and optional item numbers. */
function snapshot(
  src: HTMLCanvasElement,
  maxWidth: number,
  camera: THREE.PerspectiveCamera,
  scene3d: THREE.Scene,
  data: SceneData,
  annotate: boolean,
): { image: string; legend: ViewShot['legend'] } {
  const k = Math.min(1, maxWidth / src.width)
  const c = document.createElement('canvas')
  c.width = Math.round(src.width * k)
  c.height = Math.round(src.height * k)
  const g = c.getContext('2d')!
  g.drawImage(src, 0, 0, c.width, c.height)

  const toScreen = (v: THREE.Vector3) => {
    const p = v.clone().project(camera)
    if (p.z > 1 || p.z < -1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null
    return { x: (p.x + 1) / 2 * c.width, y: (1 - p.y) / 2 * c.height }
  }
  const pill = (text: string, x: number, y: number, bg: string, fg: string, size: number) => {
    g.font = `600 ${size}px system-ui, sans-serif`
    const w = g.measureText(text).width + size * 0.9
    const h = size * 1.5
    g.fillStyle = bg
    g.beginPath()
    g.roundRect(x - w / 2, y - h / 2, w, h, h / 2)
    g.fill()
    g.fillStyle = fg
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text, x, y + 1)
  }

  for (const z of data.zones ?? []) {
    const s = toScreen(new THREE.Vector3(z.center[0], 0.05, z.center[1]))
    if (s) pill(z.name, s.x, s.y, 'rgba(255,255,255,0.85)', '#1d232b', 13)
  }

  const legend: NonNullable<ViewShot['legend']> = []
  if (annotate) {
    const ray = new THREE.Raycaster()
    const owner = (o: THREE.Object3D | null): string | null => {
      for (let x = o; x; x = x.parent) if (x.name && data.items.some((i) => i.id === x!.name)) return x.name
      return null
    }
    data.items.forEach((it) => {
      const g = scene3d.getObjectByName(it.id)
      if (g && !itemShown(g)) return
      const top = new THREE.Vector3(it.position[0], it.position[1] + it.size[1] * 0.75, it.position[2])
      const s = toScreen(top)
      if (!s) return
      // Skip items hidden behind something else.
      const dir = top.clone().sub(camera.position)
      const dist = dir.length()
      ray.set(camera.position, dir.normalize())
      ray.far = dist + 0.5
      // Raycasting ignores visibility, so skip anything hidden itself or through a parent (e.g. cut-away walls).
      const shown = (o: THREE.Object3D | null) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true }
      const hit = ray.intersectObjects(scene3d.children, true).find((h) => (h.object as THREE.Mesh).isMesh && shown(h.object))
      if (hit && hit.distance < dist - 0.15 && owner(hit.object) !== it.id) return
      const n = legend.length + 1
      legend.push({ n, id: it.id, name: it.name, kind: it.kind })
      pill(String(n), s.x, s.y, 'rgba(229,72,77,0.92)', '#fff', 12)
    })
  }
  return { image: c.toDataURL('image/jpeg', 0.85), legend: annotate ? legend : undefined }
}

// ---------- Shared geometry & materials ----------
const BOX = new THREE.BoxGeometry(1, 1, 1)

const HIGHLIGHT = new THREE.Color('#2f7fd6')

/** One material per part role, honoring per-part overrides (finish, fine-tuning, textures). */
function makeMaterials(item: Item, roles: Role[]): Partial<Record<Role, THREE.MeshPhysicalMaterial>> {
  const out: Partial<Record<Role, THREE.MeshPhysicalMaterial>> = {}
  for (const r of roles) {
    const st = partStyle(item, r)
    const m = makeMaterial(st)
    if (r === 'glow') {
      m.emissive.set(st.color)
      m.emissiveIntensity = 1.6
    }
    out[r] = m
  }
  return out
}

/** Tints the picked part in edit mode (restores the style's own glow otherwise). */
function setHighlight(m: THREE.MeshStandardMaterial, on: boolean, glow = false) {
  if (glow) return
  const g = m.userData.style?.glow ?? 0
  if (on) { m.emissive.copy(HIGHLIGHT); m.emissiveIntensity = 0.45 }
  else if (g > 0) { m.emissive.set(m.userData.style.color); m.emissiveIntensity = g * 2.2 }
  else { m.emissive.set(0, 0, 0); m.emissiveIntensity = 1 }
}

// ---------- Floor texture ----------
function rng(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Small preview image of a floor finish (for swatches). */
export function floorSwatchUrl(floorType: FloorType, floorColor: string) {
  const t = makeFloorTexture({ floorType, floorColor, width: 1, depth: 1 })
  const src = t.image as HTMLCanvasElement
  const c = document.createElement('canvas')
  c.width = c.height = 96
  c.getContext('2d')!.drawImage(src, 0, 0, 256, 256, 0, 0, 96, 96)
  t.dispose()
  return c.toDataURL('image/jpeg', 0.85)
}

function makeFloorTexture(room: { floorColor: string; floorType: FloorType; width: number; depth: number }) {
  const N = 512
  const c = document.createElement('canvas')
  c.width = c.height = N
  const g = c.getContext('2d')!
  const base = new THREE.Color(room.floorColor)
  const rand = rng(7)
  const shade = (l: number) => '#' + base.clone().offsetHSL(0, 0, l).getHexString()
  g.fillStyle = shade(0)
  g.fillRect(0, 0, N, N)
  if (room.floorType === 'wood') {
    const pw = N / 6
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 3; j++) {
        const off = ((i * 37) % 3) * (N / 9)
        g.fillStyle = shade((rand() - 0.5) * 0.08)
        g.fillRect(i * pw, ((j * N) / 3 + off) % N, pw, N / 3)
        g.fillStyle = shade(-0.12)
        g.fillRect(i * pw, ((j * N) / 3 + off) % N, pw, 2)
      }
      g.fillStyle = shade(-0.14)
      g.fillRect(i * pw, 0, 2, N)
    }
  } else if (room.floorType === 'tile') {
    const k = 4
    g.fillStyle = shade(-0.1)
    for (let i = 0; i < k; i++) {
      g.fillRect((i * N) / k, 0, 3, N)
      g.fillRect(0, (i * N) / k, N, 3)
    }
  } else if (room.floorType === 'herringbone') {
    // 45° planks in alternating rows (tiles seamlessly at 512 px).
    const pw = N / 8, pl = pw * 4
    g.save()
    g.translate(N / 2, N / 2)
    g.rotate(Math.PI / 4)
    for (let i = -12; i < 12; i++) for (let j = -12; j < 12; j++) {
      g.fillStyle = shade((rand() - 0.5) * 0.1)
      const x = i * pw * 2, y = j * pl + (i % 2) * pw * 2
      g.fillRect(x, y, pw, pl)
      g.fillRect(x + pw, y + pw, pl, pw)
      g.fillStyle = shade(-0.14)
      g.fillRect(x, y, pw, 1.5); g.fillRect(x, y, 1.5, pl)
    }
    g.restore()
  } else if (room.floorType === 'marble') {
    // Big slabs with soft veins.
    for (let v = 0; v < 18; v++) {
      g.strokeStyle = shade(-0.08 - rand() * 0.12)
      g.globalAlpha = 0.25 + rand() * 0.35
      g.lineWidth = 0.6 + rand() * 1.8
      g.beginPath()
      let x = rand() * N, y = rand() * N
      g.moveTo(x, y)
      for (let k = 0; k < 8; k++) { x += (rand() - 0.3) * 90; y += (rand() - 0.5) * 70; g.lineTo(x, y) }
      g.stroke()
    }
    g.globalAlpha = 1
    g.fillStyle = shade(-0.06)
    g.fillRect(0, 0, N, 2); g.fillRect(0, 0, 2, N)
  } else if (room.floorType === 'terrazzo') {
    for (let i = 0; i < 1400; i++) {
      const r = 1 + rand() * 4
      g.fillStyle = rand() < 0.2 ? shade(-0.35) : rand() < 0.5 ? shade(0.15) : shade(-0.15 - rand() * 0.15)
      g.beginPath(); g.arc(rand() * N, rand() * N, r, 0, Math.PI * 2); g.fill()
    }
  } else if (room.floorType === 'stone') {
    // Irregular rectangular flags.
    const rows = [0, 140, 300, 420, N]
    for (let r = 0; r < rows.length - 1; r++) {
      let x = 0
      while (x < N) {
        const w = 110 + rand() * 120
        g.fillStyle = shade((rand() - 0.5) * 0.12)
        g.fillRect(x, rows[r], w, rows[r + 1] - rows[r])
        g.fillStyle = shade(-0.18)
        g.fillRect(x, rows[r], 3, rows[r + 1] - rows[r]); g.fillRect(x, rows[r], w, 3)
        x += w
      }
    }
  } else {
    for (let i = 0; i < 6000; i++) {
      g.fillStyle = shade((rand() - 0.5) * (room.floorType === 'carpet' ? 0.14 : 0.08))
      g.fillRect(rand() * N, rand() * N, 2, 2)
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  const tile = room.floorType === 'tile' ? 2 : room.floorType === 'herringbone' ? 2.4 : room.floorType === 'marble' ? 2.4 : room.floorType === 'stone' ? 3.2 : 3
  tex.repeat.set(room.width / tile, room.depth / tile)
  return tex
}

const FLOOR_ROUGHNESS: Partial<Record<FloorType, number>> = { tile: 0.35, marble: 0.18, terrazzo: 0.35, concrete: 0.8, carpet: 1, stone: 0.7 }

// ---------- Room ----------
function RoomView({ room }: { room: Room }) {
  const floorTex = useMemo(() => makeFloorTexture(room), [room.floorColor, room.floorType, room.width, room.depth])
  const { width: W, depth: D } = room
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[W, D]} />
        <meshStandardMaterial map={floorTex} roughness={FLOOR_ROUGHNESS[room.floorType] ?? 0.7} />
      </mesh>
    </group>
  )
}

// ---------- Floor plan: walls with openings, zones ----------
type Piece = { x: number; y: number; w: number; h: number; glass?: boolean }

/** Splits a wall into solid boxes around its openings (local x along the wall, centered). */
function wallPieces(w: Wall): Piece[] {
  const L = Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1])
  const H = w.height
  const ops = [...w.openings]
    .map((o) => ({ ...o, a: Math.max(0, o.offset - o.width / 2), b: Math.min(L, o.offset + o.width / 2) }))
    .filter((o) => o.b > o.a)
    .sort((p, q) => p.a - q.a)
  const out: Piece[] = []
  let cursor = 0
  for (const o of ops) {
    const a = Math.max(o.a, cursor)
    if (a > cursor) out.push({ x: (cursor + a) / 2 - L / 2, y: H / 2, w: a - cursor, h: H })
    const b = Math.max(o.b, a)
    const mid = (a + b) / 2 - L / 2
    const top = Math.min(H, o.sill + o.height)
    if (o.sill > 0) out.push({ x: mid, y: o.sill / 2, w: b - a, h: o.sill })
    if (top < H) out.push({ x: mid, y: (top + H) / 2, w: b - a, h: H - top })
    if (o.type === 'window') out.push({ x: mid, y: o.sill + (top - o.sill) / 2, w: b - a, h: top - o.sill, glass: true })
    cursor = Math.max(cursor, b)
  }
  if (cursor < L) out.push({ x: (cursor + L) / 2 - L / 2, y: H / 2, w: L - cursor, h: H })
  return out.filter((p) => p.w > 0.001 && p.h > 0.001)
}

const GLASS = new THREE.MeshStandardMaterial({ color: '#bfe3ff', roughness: 0.05, transparent: true, opacity: 0.25 })
const FROSTED = new THREE.MeshStandardMaterial({ color: '#eef3f6', roughness: 0.6, transparent: true, opacity: 0.72 })
const FRAME = new THREE.MeshStandardMaterial({ color: '#2a2c30', roughness: 0.4, metalness: 0.8 })
const SLAT = new THREE.MeshStandardMaterial({ color: '#8a6040', roughness: 0.65 })
const wallColorMats = new Map<string, THREE.MeshStandardMaterial>()
/** Roughness / metalness per paint finish. */
const FINISH_LOOK: Record<WallFinish, { roughness: number; metalness: number }> = {
  matte: { roughness: 0.95, metalness: 0 }, eggshell: { roughness: 0.7, metalness: 0 }, satin: { roughness: 0.45, metalness: 0 },
  gloss: { roughness: 0.15, metalness: 0.05 }, plaster: { roughness: 1, metalness: 0 }, concrete: { roughness: 0.85, metalness: 0.1 },
}
const colorMat = (c: string, finish: WallFinish = 'matte') => {
  const key = `${c}|${finish}`
  let m = wallColorMats.get(key)
  if (!m) wallColorMats.set(key, (m = new THREE.MeshStandardMaterial({ color: c, ...FINISH_LOOK[finish] })))
  return m
}

type Block = { x: number; y: number; z: number; w: number; h: number; d: number; mat: 'wall' | 'glass' | 'frosted' | 'frame' | 'wood' | 'cap' }

/** Turns one wall piece into blocks for the wall's style (solid, glass, frosted glass or slats). */
function styledPieces(w: Wall, p: Piece & { cap?: boolean }): Block[] {
  const t = w.thickness
  if (p.cap) return [{ x: p.x, y: p.y, z: 0, w: p.w, h: p.h, d: t + 0.004, mat: 'cap' }]
  if (p.glass) return [{ x: p.x, y: p.y, z: 0, w: p.w, h: p.h, d: 0.01, mat: 'glass' }]
  const style = w.style ?? 'solid'
  if (style === 'glass' || style === 'frosted') {
    // Metal frame along top and bottom and at the ends, glass in between.
    const f = 0.04
    const out: Block[] = [{ x: p.x, y: p.y, z: 0, w: p.w, h: p.h - 2 * f, d: 0.012, mat: style === 'glass' ? 'glass' : 'frosted' }]
    out.push({ x: p.x, y: p.y - p.h / 2 + f / 2, z: 0, w: p.w, h: f, d: Math.max(0.04, t), mat: 'frame' })
    out.push({ x: p.x, y: p.y + p.h / 2 - f / 2, z: 0, w: p.w, h: f, d: Math.max(0.04, t), mat: 'frame' })
    const mullions = Math.max(0, Math.floor(p.w / 1.2))
    for (let i = 0; i <= mullions + 1; i++) {
      const x = p.x - p.w / 2 + (p.w * i) / (mullions + 1)
      out.push({ x: Math.min(p.x + p.w / 2 - 0.015, Math.max(p.x - p.w / 2 + 0.015, x)), y: p.y, z: 0, w: 0.03, h: p.h, d: Math.max(0.04, t), mat: 'frame' })
    }
    return out
  }
  if (style === 'slat') {
    const out: Block[] = []
    const slat = 0.04, gap = 0.04
    const n = Math.max(1, Math.floor((p.w + gap) / (slat + gap)))
    const span = n * slat + (n - 1) * gap
    for (let i = 0; i < n; i++) out.push({ x: p.x - span / 2 + slat / 2 + i * (slat + gap), y: p.y, z: 0, w: slat, h: p.h, d: Math.max(0.04, t), mat: 'wood' })
    return out
  }
  return [{ x: p.x, y: p.y, z: 0, w: p.w, h: p.h, d: t, mat: 'wall' }]
}

/** Dark top of cut walls in half / down mode, like The Sims. */
const WALL_CAP = new THREE.MeshStandardMaterial({ color: '#3b4048', roughness: 0.8 })

/** Shown wall height for a wall mode (null = full height). */
export function shownWallHeight(mode: WallMode, fullHeight: number): number | null {
  if (mode === 'half') return Math.min(1.1, fullHeight)
  if (mode === 'down') return Math.min(0.15, fullHeight)
  return null
}

export { roomWalls } from './plan'

/** Cuts wall pieces at the shown height and adds a dark cap on each cut top. */
function clipPieces(pieces: Piece[], maxH: number | null): (Piece & { cap?: boolean })[] {
  if (maxH === null) return pieces
  const out: (Piece & { cap?: boolean })[] = []
  for (const p of pieces) {
    const bottom = p.y - p.h / 2
    const top = Math.min(p.y + p.h / 2, maxH)
    if (top - bottom <= 0.005) continue
    out.push({ ...p, y: (bottom + top) / 2, h: top - bottom })
    if (!p.glass && p.y + p.h / 2 > maxH - 0.001) out.push({ x: p.x, y: top + 0.01, w: p.w, h: 0.02, cap: true })
  }
  return out
}

function WallsView({ walls, room }: { walls: Wall[]; room: Room }) {
  const groups = useRef<(THREE.Group | null)[]>([])
  const camera = useThree((s) => s.camera)
  const mode = useStore((s) => s.renderMode)
  const wallMode = useStore((s) => s.wallMode)
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: room.wallColor, roughness: 0.95 }), [room.wallColor])
  useEffect(() => () => mat.dispose(), [mat])

  // Plan center and size, used to tell exterior walls from interior ones.
  const info = useMemo(() => {
    const xs = walls.flatMap((w) => [w.start[0], w.end[0]])
    const zs = walls.flatMap((w) => [w.start[1], w.end[1]])
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2
    const cz = (Math.min(...zs) + Math.max(...zs)) / 2
    const ext = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs))
    return walls.map((w) => {
      const dx = w.end[0] - w.start[0]
      const dz = w.end[1] - w.start[1]
      const L = Math.hypot(dx, dz)
      const mx = (w.start[0] + w.end[0]) / 2
      const mz = (w.start[1] + w.end[1]) / 2
      let nx = -dz / L
      let nz = dx / L
      const side = (mx - cx) * nx + (mz - cz) * nz
      if (side < 0) { nx = -nx; nz = -nz }
      return { mx, mz, nx, nz, angle: Math.atan2(dz, dx), outer: Math.abs(side) > ext * 0.3 }
    })
  }, [walls])

  // Cutaway: hide exterior walls between the camera and the plan so the interior stays visible.
  useFrame(() => {
    const p = camera.position
    hiddenWalls.length = 0
    info.forEach((w, i) => {
      const g = groups.current[i]
      if (!g) return
      if (wallMode !== 'cutaway') {
        g.visible = true
        return
      }
      const facing = (p.x - w.mx) * w.nx + (p.z - w.mz) * w.nz
      const horizontal = Math.hypot(p.x - w.mx, p.z - w.mz)
      g.visible = !(w.outer && facing > 0 && facing > horizontal * 0.2 && p.y < horizontal * 3)
      if (!g.visible) {
        const wall = walls[i]
        hiddenWalls.push({ mx: w.mx, mz: w.mz, dx: Math.cos(w.angle), dz: Math.sin(w.angle), half: Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]) / 2, thick: wall.thickness })
      }
    })
  }, -2)

  return (
    <group>
      {walls.map((w, i) => (
        <group
          key={w.id}
          ref={(el) => { groups.current[i] = el }}
          userData={{ wall: true }}
          position={[info[i].mx, 0, info[i].mz]}
          rotation={[0, -info[i].angle, 0]}
        >
          {clipPieces(wallPieces(w), shownWallHeight(wallMode, w.height)).flatMap((p, j) =>
            styledPieces(w, p).map((q, k) => (
              <mesh
                key={`${j}-${k}`}
                geometry={BOX}
                material={q.mat === 'cap' ? WALL_CAP : q.mat === 'glass' ? GLASS : q.mat === 'frosted' ? FROSTED : q.mat === 'frame' ? FRAME : q.mat === 'wood' ? SLAT : w.color || w.finish ? colorMat(w.color ?? room.wallColor, w.finish) : mat}
                position={[q.x, q.y, q.z]}
                scale={[q.w, q.h, q.d]}
                castShadow={q.mat !== 'glass' && q.mat !== 'frosted' && q.mat !== 'cap' && mode === 'edit'}
                receiveShadow
                userData={{ wallId: w.id }}
                onPointerDown={q.mat === 'cap' ? undefined : (e) => {
                  // Select this wall by clicking its surface (Build tab, Select tool); ignore walls hidden by the cutaway.
                  const st = useStore.getState()
                  if (st.buildTool !== 'select' || e.nativeEvent.button !== 0 || !e.object.parent?.visible) return
                  e.stopPropagation()
                  st.selectWall(w.id)
                }}
              />
            )),
          )}
        </group>
      ))}
    </group>
  )
}

function ZonesView({ zones, showLabels }: { zones: Zone[]; showLabels: boolean }) {
  // Mount labels after the canvas wrapper exists; mounting earlier makes <Html> remount and React warn.
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(id)
  }, [])
  return (
    <group>
      {zones.map((z) => (
        <ZoneFloor key={z.id} zone={z} showLabel={showLabels} mountLabel={ready} />
      ))}
    </group>
  )
}

function ZoneFloor({ zone, showLabel, mountLabel }: { zone: Zone; showLabel: boolean; mountLabel: boolean }) {
  const tex = useMemo(() => makeFloorTexture(zone), [zone.floorColor, zone.floorType, zone.width, zone.depth])
  useEffect(() => () => tex.dispose(), [tex])
  const picking = useStore((s) => editingCeiling(s) && s.renderMode === 'edit')
  const hot = useStore((s) => (s.hoveredZone === zone.id || s.focusedZone === zone.id || s.selectedZoneEdit === zone.id || (picking && s.ceilingSel === zone.id)) && s.renderMode === 'edit' && !s.hideHelpers)
  const pick = () => useStore.getState().setCeilingSel(zone.id)
  const outline = useMemo(() => {
    const w = zone.width / 2, d = zone.depth / 2
    return new THREE.BufferGeometry().setFromPoints([[-w, -d], [w, -d], [w, d], [-w, d], [-w, -d]].map(([x, z]) => new THREE.Vector3(x, 0.02, z)))
  }, [zone.width, zone.depth])
  useEffect(() => () => outline.dispose(), [outline])
  return (
    <group position={[zone.center[0], 0, zone.center[1]]}>
      <mesh rotation-x={-Math.PI / 2} position-y={0.003} receiveShadow onClick={picking ? (e) => { e.stopPropagation(); pick() } : undefined}>
        <planeGeometry args={[zone.width, zone.depth]} />
        {/* The 3 mm lift alone z-fights with the room floor beyond ~30 m (24-bit depth); the offset pulls the zone toward the camera at any distance. */}
        <meshStandardMaterial map={tex} roughness={FLOOR_ROUGHNESS[zone.floorType] ?? 0.75} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-4} />
      </mesh>
      {hot && (
        <>
          <mesh rotation-x={-Math.PI / 2} position-y={0.012} raycast={() => null}>
            <planeGeometry args={[zone.width, zone.depth]} />
            <meshBasicMaterial color="#4da3ff" transparent opacity={0.18} depthWrite={false} />
          </mesh>
          <line>
            <primitive object={outline} attach="geometry" />
            <lineBasicMaterial color="#4da3ff" />
          </line>
        </>
      )}
      {/* Kept mounted and hidden with CSS: unmounting <Html> during a render makes React warn. */}
      {mountLabel && (
        <Html position={[0, 0.05, 0]} center zIndexRange={[5, 0]} className={`zone-label ${hot ? 'hot' : ''} ${picking ? 'pick' : ''}`} style={{ visibility: showLabel ? 'visible' : 'hidden' }}>
          <span className="zone-hit" onClick={picking ? pick : undefined}>{zone.name}<span className="zone-area">{fmtArea(zone.width * zone.depth)}</span></span>
        </Html>
      )}
    </group>
  )
}

/** Moves the camera when the store asks for it (toolbar buttons or the agent). */
function CameraRig() {
  const cmd = useStore((s) => s.cameraCmd)
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const controls = useThree((s) => s.controls) as any
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    if (!cmd || !controls) return
    const pose = computePose(cmd.spec, useStore.getState().scene, camera)
    if (!pose) return
    applyPose(pose, camera, controls)
    invalidate()
  }, [cmd, controls, camera, invalidate])
  return null
}

function applyPose(pose: Pose, camera: THREE.PerspectiveCamera, controls: any) {
  controls.target.copy(pose.target)
  camera.position.copy(pose.position)
  camera.updateProjectionMatrix()
  controls.update()
}

// ---------- Items ----------
function Procedural({ item, pickedPart, glow }: { item: Item; pickedPart: string | null; glow?: { color: string; level: number } }) {
  const parts = useMemo(() => partsForItem(item), [item.kind, item.size, item.light?.tilt, item.variant, item.cabinet])
  const roles = useMemo(() => [...new Set(parts.map((p) => p.c))], [parts])
  const textures = useMaterials((s) => s.list)
  const mats = useMemo(() => makeMaterials(item, roles), [item.color, item.material, item.parts, roles, textures])
  useEffect(() => () => Object.values(mats).forEach((m) => m?.dispose()), [mats])
  useEffect(() => {
    for (const [r, m] of Object.entries(mats)) setHighlight(m!, r === pickedPart, r === 'glow')
    // Light fixtures: the lens glows with the light's color and level (dark when off).
    const g = mats.glow
    if (g && glow) {
      g.emissive.set(glow.color)
      g.emissiveIntensity = 0.15 + 2.2 * glow.level
      g.color.set(glow.level > 0 ? glow.color : '#888888')
    }
  }, [mats, pickedPart, glow?.color, glow?.level])
  return (
    <>
      {parts.map((p, i) => (
        <mesh
          key={i}
          geometry={partGeometry(p.t, p.s)}
          material={mats[p.c]}
          position={p.p}
          scale={p.s}
          rotation={p.r ?? [0, 0, 0]}
          castShadow={p.c !== 'glow' && partStyle(item, p.c).material !== 'glass'}
          receiveShadow
          userData={{ slot: p.c }}
        />
      ))}
    </>
  )
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(e: unknown) {
    console.error('Model failed to load', e)
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

function ModelContent({ item, pickedPart }: { item: Item; pickedPart: string | null }) {
  const gltf = useGLTF(item.modelUrl!)
  const textures = useMaterials((s) => s.list)
  const fitItem = useStore((s) => s.fitItem)
  const setModelSlots = useStore((s) => s.setModelSlots)
  // Clone the scene and its materials (so overrides don't leak into the shared GLTF cache).
  // Each distinct material becomes a part slot "mat:<name>".
  const { root, slots } = useMemo(() => {
    const c = gltf.scene.clone(true)
    const byUuid = new Map<string, { slot: string; label: string; base: THREE.MeshStandardMaterial; mat: THREE.MeshStandardMaterial }>()
    const used = new Set<string>()
    c.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.castShadow = true
      mesh.receiveShadow = true
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      const next = list.map((orig) => {
        let e = byUuid.get(orig.uuid)
        if (!e) {
          const base = (orig as THREE.MeshStandardMaterial).isMeshStandardMaterial
            ? (orig as THREE.MeshStandardMaterial).clone()
            : new THREE.MeshStandardMaterial({ color: (orig as any).color ?? 0xffffff, map: (orig as any).map ?? null })
          // Unique, schema-safe slot key; duplicate names get " 2", " 3"...
          const baseLabel = orig.name || mesh.name || `Material ${byUuid.size + 1}`
          const key = (l: string) => `mat:${l}`.slice(0, 80).replace(/[^\w:.\- ]/g, '_')
          let label = baseLabel
          for (let n = 2; used.has(key(label)); n++) label = `${baseLabel} ${n}`
          const slot = key(label)
          used.add(slot)
          e = { slot, label, base, mat: base.clone() }
          byUuid.set(orig.uuid, e)
        }
        return e.mat
      })
      mesh.material = Array.isArray(mesh.material) ? next : next[0]
      mesh.userData.slot = byUuid.get(list[0].uuid)!.slot
    })
    return { root: c, slots: [...byUuid.values()] }
  }, [gltf])

  useEffect(() => {
    setModelSlots(item.id, slots.map((s) => ({ slot: s.slot, label: s.label, color: '#' + s.base.color.getHexString() })))
  }, [slots, item.id, setModelSlots])

  // Apply overrides on top of each material's original values.
  useEffect(() => {
    for (const s of slots) {
      s.mat.copy(s.base)
      const o = item.parts?.[s.slot]
      if (o) applyOverrides(s.mat, o)
      if (s.slot === pickedPart) {
        s.mat.emissive.copy(HIGHLIGHT)
        s.mat.emissiveIntensity = 0.45
      }
      s.mat.needsUpdate = true
    }
  }, [slots, item.parts, pickedPart, textures])
  useEffect(() => () => slots.forEach((s) => { s.mat.dispose(); s.base.dispose() }), [slots])
  const { min, size } = useMemo(() => {
    const b = new THREE.Box3().setFromObject(root)
    return { min: b.min.clone().add(b.max).multiplyScalar(0.5).setY(b.min.y), size: b.getSize(new THREE.Vector3()) }
  }, [root])

  const needsFit = item.size.some((v) => v <= 0)
  useEffect(() => {
    if (!needsFit) return
    const k = (item.targetSize ?? 1) / Math.max(size.x, size.y, size.z, 1e-4)
    const r = (n: number) => Math.round(n * 1000) / 1000
    fitItem(item.id, [r(size.x * k), r(size.y * k), r(size.z * k)])
  }, [needsFit, size, item.id, item.targetSize, fitItem])
  if (needsFit) return null

  const sx = item.size[0] / Math.max(size.x, 1e-4)
  const sy = item.size[1] / Math.max(size.y, 1e-4)
  const sz = item.size[2] / Math.max(size.z, 1e-4)
  return (
    <group scale={[sx, sy, sz]} position={[-min.x * sx, -min.y * sy, -min.z * sz]}>
      <primitive object={root} />
    </group>
  )
}

/** Walls hidden by the cutaway this frame (written by WallsView before items update). */
const hiddenWalls: { mx: number; mz: number; dx: number; dz: number; half: number; thick: number }[] = []

/** True when a wall-hung item sits on a wall that the cutaway hides right now. */
function onHiddenWall(x: number, z: number) {
  for (const w of hiddenWalls) {
    const rx = x - w.mx, rz = z - w.mz
    const along = rx * w.dx + rz * w.dz
    const across = Math.abs(-rx * w.dz + rz * w.dx)
    if (Math.abs(along) <= w.half + 0.05 && across <= w.thick / 2 + 0.35) return true
  }
  return false
}

export const fmtArea = (m2: number) => `${m2 >= 100 ? Math.round(m2) : m2.toFixed(1)} m²`

const HUNG_KINDS = new Set<Item['kind']>([
  'picture', 'mirror', 'curtain', 'window', 'door', 'ceiling_lamp',
  'downlight', 'spotlight', 'track_light', 'picture_light', 'wall_sconce', 'led_strip', 'linear_light', 'pendant',
])

/** Lights the edit view renders (the brightest ones); the path tracer uses every light. */
const MAX_EDIT_LIGHTS = 40
let allowedCache: { items: Item[]; lighting: LightingSettings | undefined; set: Set<string> } | null = null
function allowedLights(scene: SceneData): Set<string> {
  if (allowedCache && allowedCache.items === scene.items && allowedCache.lighting === scene.lighting) return allowedCache.set
  const lighting = scene.lighting ?? DEFAULT_LIGHTING
  const ranked = scene.items
    .map((i) => ({ id: i.id, lm: ((sp) => (sp ? effectiveLumens(sp, lighting) : 0))(lightOf(i)) }))
    .filter((x) => x.lm > 0)
    .sort((a, b) => b.lm - a.lm)
  const set = new Set(ranked.slice(0, MAX_EDIT_LIGHTS).map((x) => x.id))
  allowedCache = { items: scene.items, lighting: scene.lighting, set }
  return set
}

/** The three.js lights of one fixture (spot, point or area), placed in the fixture's local space. */
function FixtureLight({ item, spec, lumens }: { item: Item; spec: LightSpec; lumens: number }) {
  const emitters = useMemo(() => lightEmitters(item, spec, lumens), [item.kind, item.size, spec, lumens])
  return <>{emitters.map((e, i) => <Emitter3D key={i} e={e} />)}</>
}

function Emitter3D({ e }: { e: Emitter }) {
  const target = useMemo(() => new THREE.Object3D(), [])
  const spot = useRef<THREE.SpotLight>(null)
  useEffect(() => {
    if (spot.current) spot.current.target = target
  }, [target])
  if (e.type === 'spot') {
    return (
      <>
        <primitive object={target} position={e.target} />
        <spotLight ref={spot} position={e.position} color={e.color} intensity={e.intensity} angle={e.angle} penumbra={e.penumbra} decay={2} distance={0} />
      </>
    )
  }
  if (e.type === 'rect') {
    return <rectAreaLight position={e.position} rotation={e.rotation} width={e.width} height={e.height} color={e.color} intensity={e.intensity} />
  }
  return <pointLight position={e.position} color={e.color} intensity={e.intensity} decay={2} distance={0} />
}

/** Translucent cone showing where a selected light shines. */
function BeamHelper({ item, spec }: { item: Item; spec: LightSpec }) {
  const emitters = useMemo(() => lightEmitters(item, spec, 1), [item.kind, item.size, spec])
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: kelvinToHex(spec.kelvin), transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }), [spec.kelvin])
  useEffect(() => () => mat.dispose(), [mat])
  return (
    <>
      {emitters.filter((e) => e.type === 'spot').map((e, i) => {
        const from = new THREE.Vector3(...e.position)
        const dir = new THREE.Vector3(...e.target).sub(from).normalize()
        // Stop the cone at the floor (in world space, approximated with the fixture height).
        const worldY = item.position[1] + from.y
        const len = dir.y < -0.05 ? Math.min(6, worldY / -dir.y) : 2.5
        const radius = Math.tan((e.angle ?? 0.5)) * len
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir)
        const mid = from.clone().addScaledVector(dir, len / 2)
        return (
          <mesh key={i} position={mid} quaternion={q} material={mat} raycast={() => null}>
            <coneGeometry args={[radius, len, 32, 1, true]} />
          </mesh>
        )
      })}
    </>
  )
}

function ItemView({ item }: { item: Item }) {
  const selected = useStore((s) => s.selectedIds.includes(item.id))
  const primary = useStore((s) => s.selectedId === item.id && s.selectedIds.length === 1)
  const pickedPart = useStore((s) => (s.selectedId === item.id && !s.hideHelpers && s.renderMode === 'edit' ? s.selectedPart : null))
  const edit = useStore((s) => s.renderMode === 'edit')
  const hideHelpers = useStore((s) => s.hideHelpers)
  const wallMode = useStore((s) => s.wallMode)
  const roomHeight = useStore((s) => s.scene.room.height)
  const [w, h, d] = item.size
  const spec = lightOf(item)
  const lighting = useStore((s) => s.scene.lighting) ?? DEFAULT_LIGHTING
  const lumens = spec ? effectiveLumens(spec, lighting) : 0
  const lightAllowed = useStore((s) => s.renderMode === 'pathtrace' || allowedLights(s.scene).has(item.id))
  const selectedLight = useStore((s) => !!spec && s.selectedId === item.id && s.selectedIds.length === 1 && s.renderMode === 'edit' && !s.hideHelpers)
  // With cut walls, things hung on walls or the ceiling would float, so hide them (like The Sims).
  const cutAt = shownWallHeight(wallMode, roomHeight)
  const hung = HUNG_KINDS.has(item.kind) || (item.kind === 'tv' && item.position[1] > 0.8)
  const hiddenByWalls = cutAt !== null && hung && item.position[1] + h > cutAt + 0.05
  // Cutaway: things hung on a wall that is hidden from this camera hide with it (ceiling fixtures stay).
  const hungRef = useRef<THREE.Group>(null)
  const wallHung = hung && !['downlight', 'spotlight', 'track_light', 'linear_light', 'pendant', 'ceiling_lamp'].includes(item.kind)
  useFrame(() => {
    const g = hungRef.current
    if (!g || hiddenByWalls) return
    const hide = wallMode === 'cutaway' && wallHung && onHiddenWall(item.position[0], item.position[2])
    if (g.visible === hide) g.visible = !hide
  }, -1)

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (!edit || e.delta > 4) return
    if (useStore.getState().buildTool) {
      // In the Build tab, clicking a door or window selects its wall and opening for editing.
      if (useStore.getState().buildTool !== 'select') return
      const hit = openingOfItem(useStore.getState().scene, item)
      if (!hit) return
      e.stopPropagation()
      useStore.getState().selectWall(hit.wallId)
      useStore.getState().selectOpening(hit.index)
      return
    }
    e.stopPropagation()
    const st = useStore.getState()
    const ne = e.nativeEvent
    if (ne.shiftKey || ne.metaKey || ne.ctrlKey) {
      // Grouped items are added or removed as a whole group.
      const ids = item.groupId ? st.scene.items.filter((i) => i.groupId === item.groupId).map((i) => i.id) : [item.id]
      const on = ids.every((id) => st.selectedIds.includes(id))
      ids.forEach((id) => { if (on || !useStore.getState().selectedIds.includes(id)) useStore.getState().toggleSelect(id) })
      return
    }
    // A second click on the selected item picks the part under the cursor.
    const slot = (e.object.userData?.slot as string | undefined) ?? null
    if (primary && slot) return st.setSelectedPart(st.selectedPart === slot ? null : slot)
    // Clicking a member selects its whole group (double-click selects just the member).
    if (item.groupId && st.selectedGroupId !== item.groupId && !st.selectedIds.includes(item.id)) return st.selectGroup(item.groupId)
    if (item.groupId && st.selectedGroupId === item.groupId) return
    st.select(item.id)
  }

  const onDoubleClick = (e: ThreeEvent<MouseEvent>) => {
    if (!edit || !item.groupId || useStore.getState().buildTool) return
    e.stopPropagation()
    useStore.getState().select(item.id)
  }

  return (
    <group name={item.id} position={item.position} rotation={[0, THREE.MathUtils.degToRad(item.rotationY), 0]} onClick={hiddenByWalls ? undefined : onClick} onDoubleClick={hiddenByWalls ? undefined : onDoubleClick}
      onContextMenu={hiddenByWalls || !edit ? undefined : (e) => showMenu3d(e, () => itemMenu(item.id))}>
      {/* Only the geometry hides with cut walls; lamp light stays so the room does not go dark. */}
      <group visible={!hiddenByWalls} ref={hungRef}>
      {item.kind === 'model' ? (
        item.modelUrl && (
          <Boundary>
            <Suspense fallback={null}>
              <ModelContent item={item} pickedPart={pickedPart} />
            </Suspense>
          </Boundary>
        )
      ) : (
        <Procedural item={item} pickedPart={pickedPart} glow={spec ? { color: kelvinToHex(spec.kelvin), level: Math.min(1, lumens / Math.max(1, spec.lumens)) } : undefined} />
      )}
      </group>
      {spec && lumens > 0 && lightAllowed && <FixtureLight item={item} spec={spec} lumens={lumens} />}
      {selectedLight && spec && <BeamHelper item={item} spec={spec} />}
      {selected && edit && !hideHelpers && w > 0 && (
        <mesh position={[0, h / 2, 0]} scale={[w + 0.02, h + 0.02, d + 0.02]} raycast={() => null}>
          <boxGeometry />
          <meshBasicMaterial color="#4da3ff" wireframe />
        </mesh>
      )}
    </group>
  )
}

// ---------- Transform gizmo ----------
function Gizmo({ item }: { item: Item }) {
  const scene = useThree((s) => s.scene)
  const tool = useStore((s) => s.tool)
  const snap = useStore((s) => s.snap)
  const updateItem = useStore((s) => s.updateItem)
  const obj = scene.getObjectByName(item.id)
  if (!obj) return null

  const onMouseUp = () => {
    const o = obj
    o.updateMatrix()
    const e = o.matrix.elements
    const yaw = Math.atan2(e[8], e[10])
    const r = (n: number) => Math.round(n * 1000) / 1000
    const patch: Partial<Item> = {
      position: [r(o.position.x), r(o.position.y), r(o.position.z)],
      rotationY: r(THREE.MathUtils.radToDeg(yaw)),
    }
    if (tool === 'scale') {
      patch.size = [r(item.size[0] * o.scale.x), r(item.size[1] * o.scale.y), r(item.size[2] * o.scale.z)]
    }
    o.scale.set(1, 1, 1)
    o.rotation.set(0, yaw, 0)
    updateItem(item.id, patch)
  }

  return (
    <TransformControls
      object={obj}
      mode={tool}
      translationSnap={snap ? 0.05 : null}
      rotationSnap={snap ? Math.PI / 12 : null}
      scaleSnap={snap ? 0.05 : null}
      showX={tool !== 'rotate'}
      showZ={tool !== 'rotate'}
      onMouseUp={onMouseUp}
    />
  )
}

/** Moves, rotates or scales all members of a group around the group's base center. */
function GroupGizmo({ gid }: { gid: string }) {
  const scene = useThree((s) => s.scene)
  const tool = useStore((s) => s.tool)
  const snap = useStore((s) => s.snap)
  const allItems = useStore((s) => s.scene.items)
  const members = useMemo(() => allItems.filter((i) => i.groupId === gid), [allItems, gid])
  const pivot = useMemo(() => new THREE.Object3D(), [])
  const start = useRef<{ inv: THREE.Matrix4; objs: { obj: THREE.Object3D; m: THREE.Matrix4; item: Item }[] } | null>(null)
  const [ready, setReady] = useState(false)

  // Pivot at the center of the members' footprint, on their lowest point.
  useEffect(() => {
    const b = new THREE.Box3()
    for (const m of members) {
      const o = scene.getObjectByName(m.id)
      if (o) b.expandByObject(o)
    }
    if (b.isEmpty()) return
    const c = b.getCenter(new THREE.Vector3())
    pivot.position.set(c.x, b.min.y, c.z)
    pivot.rotation.set(0, 0, 0)
    pivot.scale.set(1, 1, 1)
    pivot.updateMatrixWorld()
    setReady(true)
  }, [members, scene, pivot])

  const onMouseDown = () => {
    pivot.updateMatrixWorld()
    start.current = {
      inv: pivot.matrixWorld.clone().invert(),
      objs: members.flatMap((item) => {
        const obj = scene.getObjectByName(item.id)
        if (!obj) return []
        obj.updateMatrixWorld()
        return [{ obj, m: obj.matrixWorld.clone(), item }]
      }),
    }
  }

  // Live preview: move the members' 3D objects with the pivot (the store is updated on release).
  const onObjectChange = () => {
    const st = start.current
    if (!st) return
    pivot.updateMatrixWorld()
    const delta = pivot.matrixWorld.clone().multiply(st.inv)
    for (const { obj, m } of st.objs) {
      const next = delta.clone().multiply(m)
      next.decompose(obj.position, obj.quaternion, obj.scale)
    }
  }

  const onMouseUp = () => {
    const st = start.current
    start.current = null
    if (!st) return
    const r = (n: number) => Math.round(n * 1000) / 1000
    const patches = st.objs.map(({ obj, item }) => {
      const yaw = new THREE.Euler().setFromQuaternion(obj.quaternion, 'YXZ').y
      const scaled = tool === 'scale'
      const patch = {
        id: item.id,
        position: [r(obj.position.x), r(obj.position.y), r(obj.position.z)] as Item['position'],
        rotationY: r(THREE.MathUtils.radToDeg(yaw)),
        ...(scaled ? { size: [r(item.size[0] * obj.scale.x), r(item.size[1] * obj.scale.y), r(item.size[2] * obj.scale.z)] as Item['size'] } : {}),
      }
      obj.scale.set(1, 1, 1)
      return patch
    })
    useStore.getState().transformGroup(gid, patches)
  }

  return (
    <>
      <primitive object={pivot} />
      {ready && (
        <TransformControls
          object={pivot}
          mode={tool}
          translationSnap={snap ? 0.05 : null}
          rotationSnap={snap ? Math.PI / 12 : null}
          scaleSnap={snap ? 0.05 : null}
          showX={tool !== 'rotate'}
          showZ={tool !== 'rotate'}
          onMouseDown={onMouseDown}
          onObjectChange={onObjectChange}
          onMouseUp={onMouseUp}
        />
      )}
    </>
  )
}

// ---------- Lighting ----------
/** Sun and sky. Edit view: sky without the sun disk + a shadow-casting sun light. Path tracing: the HDR sky with the sun in it. */
function Lighting({ room }: { room: Room }) {
  const scene = useThree((s) => s.scene)
  const invalidate = useThree((s) => s.invalidate)
  const lighting = useStore((s) => s.scene.lighting)
  const pt = useStore((s) => s.renderMode === 'pathtrace')
  const sun = sunOf(lighting)
  const key = JSON.stringify(sun)
  const model = useMemo(() => skyModel(sun), [key])
  const { dir } = useMemo(() => sunDirection(sun), [key])
  // The editor needs a small sky; the path tracer a detailed one with the sun disk.
  const env = useMemo(() => makeSkyTexture(sun, pt, pt ? 1024 : 128, pt ? 512 : 64), [key, pt])
  useEffect(() => () => env.dispose(), [env])
  useEffect(() => {
    scene.environment = env
    scene.environmentIntensity = 1
    scene.background = pt ? env : new THREE.Color().copy(model.horizon).lerp(model.zenith, 0.35).convertLinearToSRGB().multiplyScalar(1)
    if (!pt && scene.background instanceof THREE.Color) {
      // Keep the edit background calm: a light grey-blue by day, dark at night.
      const c = scene.background
      const l = Math.min(1, Math.max(0.08, (c.r + c.g + c.b) / 3))
      c.lerp(new THREE.Color('#d9e1ea').multiplyScalar(l), 0.6)
    }
    invalidate()
  }, [scene, env, pt, model, invalidate])
  useEffect(() => () => { scene.environment = null; scene.background = null }, [scene])
  const R = Math.max(room.width, room.depth)
  if (pt || model.sunE <= 0.001) return null
  const pos = dir.clone().multiplyScalar(R * 2.2)
  return (
    <directionalLight
      position={[pos.x, Math.max(0.5, pos.y), pos.z]}
      intensity={model.sunE}
      color={model.sunColor}
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-bias={-0.0004}
      shadow-normalBias={0.02}
      shadow-camera-left={-R}
      shadow-camera-right={R}
      shadow-camera-top={R}
      shadow-camera-bottom={-R}
      shadow-camera-near={0.5}
      shadow-camera-far={R * 6}
    />
  )
}

/** Flat white ceiling over the plan, for interior path-traced shots. */
function Ceiling() {
  const on = useStore((s) => s.ptCeiling && s.renderMode === 'pathtrace')
  const scene$ = useStore((s) => s.scene)
  const box = useMemo(() => sceneBounds(scene$), [scene$.walls, scene$.room])
  if (!on) return null
  const size = box.getSize(new THREE.Vector3())
  const c = box.getCenter(new THREE.Vector3())
  const h = Math.max(...(scene$.walls?.length ? scene$.walls.map((w) => w.height) : [scene$.room.height]))
  return (
    <mesh position={[c.x, h + 0.03, c.z]} receiveShadow castShadow>
      <boxGeometry args={[size.x + 0.4, 0.06, size.z + 0.4]} />
      <meshStandardMaterial color="#f2f0ec" roughness={0.92} />
    </mesh>
  )
}

/**
 * Prepares a photoreal render: interior shots get walls up and a ceiling; the canvas renders above
 * screen resolution for the chosen output size. Undone when leaving path tracing.
 */
function StudioSetup() {
  const mode = useStore((s) => s.renderMode)
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const prevWalls = useRef<WallMode | null>(null)
  useEffect(() => {
    const st = useStore.getState()
    if (mode !== 'pathtrace') {
      if (prevWalls.current) { useStore.setState({ wallMode: prevWalls.current }); prevWalls.current = null }
      useStore.setState({ ptCeiling: false, ptDpr: 1 })
      return
    }
    const { pro, scene, renderSize } = st
    const b = sceneBounds(scene)
    const p = camera.position
    const inside = p.y < scene.room.height * 0.97 && p.x > b.min.x && p.x < b.max.x && p.z > b.min.z && p.z < b.max.z
    const interior = pro.interior === 'on' || (pro.interior === 'auto' && inside)
    if (interior) {
      if (st.wallMode !== 'up') { prevWalls.current = st.wallMode; useStore.setState({ wallMode: 'up' }) }
      useStore.setState({ ptCeiling: true })
    }
    // Output size: the render is center-cropped to the output aspect, so size the crop to it.
    const [tw, th] = renderSize.split('x').map(Number)
    const el = gl.domElement
    const cw = el.clientWidth || 1, ch = el.clientHeight || 1
    const k = Math.min(cw / tw, ch / th)
    const need = Math.max(tw / (tw * k), 1)
    useStore.setState({ ptDpr: Math.round(Math.min(QUALITY[pro.quality].maxDpr, need, 3) * 100) / 100 })
  }, [mode])
  return null
}

// ---------- Path tracer ----------
/** Path-tracing look for glass: real transmission instead of see-through blending (restored after). */
function glassForPathTracing(scene: THREE.Scene) {
  const swaps: { mesh: THREE.Mesh; mat: THREE.Material | THREE.Material[] }[] = []
  const cache = new Map<THREE.Material, THREE.Material>()
  const toGlass = (m: THREE.Material) => {
    const sm = m as THREE.MeshStandardMaterial
    const isGlass = sm.isMeshStandardMaterial && sm.transparent && sm.opacity < 0.8 && !sm.map
    if (!isGlass) return m
    let g = cache.get(m)
    if (!g) {
      const pm = new THREE.MeshPhysicalMaterial({ color: sm.color.clone().lerp(new THREE.Color('#ffffff'), 0.6), roughness: Math.min(0.6, sm.roughness), metalness: 0, transmission: 1, ior: 1.5, thickness: 0.01, transparent: false, opacity: 1 })
      pm.userData.ptGlass = true
      cache.set(m, (g = pm))
    }
    return g
  }
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || !mesh.material) return
    const next = Array.isArray(mesh.material) ? mesh.material.map(toGlass) : toGlass(mesh.material)
    const changed = Array.isArray(next) ? next.some((x, i) => x !== (mesh.material as THREE.Material[])[i]) : next !== mesh.material
    if (!changed) return
    swaps.push({ mesh, mat: mesh.material })
    mesh.material = next
  })
  return () => {
    for (const s of swaps) s.mesh.material = s.mat
    cache.forEach((m) => m.dispose())
  }
}
const TONE = { agx: THREE.AgXToneMapping, aces: THREE.ACESFilmicToneMapping, neutral: THREE.NeutralToneMapping } as const

function PathTracer() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const controls = useThree((s) => s.controls) as any
  const invalidate = useThree((s) => s.invalidate)
  const pro = useStore((s) => s.pro)
  const ptRef = useRef<WebGLPathTracer | null>(null)
  const physRef = useRef<any>(null)
  const lastCam = useRef(new THREE.Matrix4())
  const lastFov = useRef(0)
  const lastEnv = useRef<THREE.Texture | null>(null)
  const lastDof = useRef('')
  const doneRef = useRef(false)
  // The GPU gave up (driver reset): stop and say so instead of showing a blank canvas.
  useEffect(() => {
    const el = gl.domElement
    const lost = (e: Event) => {
      e.preventDefault()
      useStore.setState({ ptError: 'The graphics card stopped the render (too heavy). Try a lower quality or a smaller output size.' })
      useStore.getState().setRenderMode('edit')
    }
    el.addEventListener('webglcontextlost', lost)
    return () => el.removeEventListener('webglcontextlost', lost)
  }, [gl])
  useEffect(() => {
    let cancelled = false
    let pt: WebGLPathTracer | null = null
    let restoreGlass: (() => void) | null = null
    const prevTone = gl.toneMapping, prevExp = gl.toneMappingExposure
    // Loaded on demand so the editor starts faster.
    import('three-gpu-pathtracer')
      .then(async ({ WebGLPathTracer, PhysicalCamera, DenoiseMaterial }) => {
        if (cancelled) return
        // Let the interior setup (walls up, ceiling, pixel ratio) reach the scene first.
        for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r))
        if (cancelled) return
        const { FullScreenQuad } = await import('three/examples/jsm/postprocessing/Pass.js')
        const q = QUALITY[useStore.getState().pro.quality]
        pt = new WebGLPathTracer(gl)
        pt.bounces = q.bounces
        pt.transmissiveBounces = Math.max(6, q.bounces)
        pt.renderDelay = 0
        pt.minSamples = 1
        pt.fadeDuration = 0
        pt.rasterizeScene = false
        pt.dynamicLowRes = false
        pt.filterGlossyFactor = 0.5
        pt.multipleImportanceSampling = true
        // Smaller tiles at higher resolution keep each GPU frame short (long frames lose the WebGL context).
        const t = Math.ceil(2 * Math.max(1, gl.getPixelRatio()))
        pt.tiles.set(t, t)
        // Denoised display (edge-aware blur that fades as samples add up).
        const denoise = new FullScreenQuad(new DenoiseMaterial({ blending: THREE.NoBlending, premultipliedAlpha: true }))
        pt.renderToCanvasCallback = (target, renderer, quad) => {
          const p = useStore.getState().pro
          if (!p.denoise) {
            const ac = renderer.autoClear; renderer.autoClear = false; quad.render(renderer); renderer.autoClear = ac
            return
          }
          const m = denoise.material as any
          m.map = target.texture
          // Strong early, light once the image has converged.
          const n = pt?.samples ?? 1
          m.sigma = Math.max(1.2, 5 * Math.pow(8 / Math.max(8, n), 0.5))
          m.threshold = Math.max(0.01, 0.08 * Math.pow(8 / Math.max(8, n), 0.6))
          m.kSigma = 1
          const ac = renderer.autoClear; renderer.autoClear = false; denoise.render(renderer); renderer.autoClear = ac
        }
        restoreGlass = glassForPathTracing(scene)
        const phys = new PhysicalCamera(camera.fov, camera.aspect, camera.near, camera.far)
        physRef.current = phys
        syncPhys(phys, camera, controls, useStore.getState().pro)
        pt.setScene(scene, phys)
        lastCam.current.copy(camera.matrixWorld)
        lastEnv.current = scene.environment
        ptRef.current = pt
      })
      .catch((e) => {
        console.error('Path tracer setup failed', e)
        if (!cancelled) useStore.getState().setRenderMode('edit')
      })
    return () => {
      cancelled = true
      ptRef.current = null
      restoreGlass?.()
      gl.toneMapping = prevTone
      gl.toneMappingExposure = prevExp
      try {
        pt?.dispose()
      } catch { /* dispose of older builds can throw on partially built state */ }
      invalidate()
    }
  }, [gl, scene, camera, invalidate])
  // Tone mapping and exposure apply to the displayed result (no restart needed).
  useEffect(() => {
    gl.toneMapping = TONE[pro.tone]
    gl.toneMappingExposure = Math.pow(2, pro.ev)
  }, [gl, pro.tone, pro.ev])
  useEffect(() => {
    const pt = ptRef.current
    if (!pt) return
    const q = QUALITY[pro.quality]
    pt.bounces = q.bounces
    pt.transmissiveBounces = Math.max(6, q.bounces)
    pt.reset()
  }, [pro.quality])
  useFrame(() => {
    const pt = ptRef.current
    const phys = physRef.current
    if (!pt || !phys) return
    camera.updateMatrixWorld()
    const p = useStore.getState().pro
    const dofKey = `${p.dof}|${p.fStop}`
    if (!lastCam.current.equals(camera.matrixWorld) || lastFov.current !== camera.fov || lastDof.current !== dofKey) {
      lastCam.current.copy(camera.matrixWorld)
      lastFov.current = camera.fov
      lastDof.current = dofKey
      syncPhys(phys, camera, controls, p)
      pt.updateCamera()
    }
    // The sun or sky changed: rebuild the environment sampling.
    if (scene.environment !== lastEnv.current) {
      lastEnv.current = scene.environment
      pt.updateEnvironment()
    }
    const target = useStore.getState().ptTarget
    pt.pausePathTracing = pt.samples >= target
    pt.renderSample()
    const n = Math.floor(pt.samples)
    if (n !== useStore.getState().ptSamples) {
      useStore.getState().setPtSamples(n)
      // Finished: let the app save it (once per run).
      if (n >= target && !doneRef.current) { doneRef.current = true; requestAnimationFrame(() => window.dispatchEvent(new Event('builder:pt-done'))) }
      if (n < target) doneRef.current = false
    }
  }, 1)
  return null
}
/** Copies the editor camera into the path tracer's physical camera (with depth of field). */
function syncPhys(phys: any, camera: THREE.PerspectiveCamera, controls: any, pro: { dof: boolean; fStop: number }) {
  phys.position.copy(camera.position)
  phys.quaternion.copy(camera.quaternion)
  phys.fov = camera.fov
  phys.aspect = camera.aspect
  phys.near = camera.near
  phys.far = camera.far
  // Focus on what the camera looks at; f-stop sets the blur (full-frame sensor, focal length from fov).
  phys.focusDistance = controls?.target ? camera.position.distanceTo(controls.target) : 3
  // bokehSize (aperture, scene units = meters) = focal length / fStop, and the focal length is in mm:
  // scale by 1000 so f/2.8 on a 29 mm lens gives a 10 mm aperture.
  phys.fStop = pro.dof ? pro.fStop * 1000 : 1e9
  phys.apertureBlades = pro.dof ? 7 : 0
  phys.updateProjectionMatrix()
  phys.updateMatrixWorld(true)
}
// ---------- Canvas helpers ----------
/** Applies the chosen lens (focal length) to the camera. */
function LensSync() {
  const lens = useStore((s) => s.lens)
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    camera.fov = lensToFov(lens)
    camera.updateProjectionMatrix()
    invalidate()
  }, [lens, camera, invalidate])
  return null
}
function Bridge() {
  const { gl, scene, camera, invalidate, advance } = useThree()
  const controls = useThree((s) => s.controls) as any
  const scene$ = useStore((s) => s.scene)
  const hide = useStore((s) => s.hideHelpers)
  const wallMode = useStore((s) => s.wallMode)
  useEffect(() => invalidate(), [scene$, hide, wallMode, invalidate])
  useEffect(() => onTexturesChanged(() => invalidate()), [invalidate])
  useEffect(() => {
    viewportApi.capture = async () => {
      const st = useStore.getState()
      st.setHideHelpers(true)
      await nextFramesLimited(2)
      if (useStore.getState().renderMode === 'edit') gl.render(scene, camera)
      const url = gl.domElement.toDataURL('image/png')
      st.setHideHelpers(false)
      return url
    }
    if (import.meta.env.DEV) (window as any).__r3f = { camera, scene, gl }
    viewportApi.cameraState = () => {
      const r = (n: number) => Math.round(n * 1000) / 1000
      const t = controls?.target ?? new THREE.Vector3()
      return { position: [r(camera.position.x), r(camera.position.y), r(camera.position.z)], target: [r(t.x), r(t.y), r(t.z)] }
    }
    viewportApi.visibleItems = () => {
      const data = useStore.getState().scene
      camera.updateMatrixWorld()
      const ray = new THREE.Raycaster()
      const shown = (o: THREE.Object3D | null) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true }
      const meshes: THREE.Object3D[] = []
      scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.parent && shown(o)) meshes.push(o) })
      const owner = (o: THREE.Object3D | null): string | null => {
        for (let x = o; x; x = x.parent) if (x.name && data.items.some((i) => i.id === x!.name)) return x.name
        return null
      }
      const out: { id: string; box: [number, number, number, number]; area: number }[] = []
      for (const it of data.items) {
        const g = scene.getObjectByName(it.id)
        if (!g || !itemShown(g)) continue
        const b = new THREE.Box3().setFromObject(g)
        if (b.isEmpty()) continue
        // Screen box from the 8 corners of the world box (clipped to the frame).
        let x0 = 1, y0 = 1, x1 = 0, y1 = 0, inFront = false
        for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
          const p = new THREE.Vector3(x, y, z).project(camera)
          if (p.z > 1) continue
          inFront = true
          const sx = (p.x + 1) / 2, sy = (1 - p.y) / 2
          x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy)
        }
        if (!inFront) continue
        x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(1, x1); y1 = Math.min(1, y1)
        if (x1 - x0 < 0.01 || y1 - y0 < 0.01) continue
        // Visible if any of a few points on it can be seen from the camera.
        const c = b.getCenter(new THREE.Vector3())
        const probes = [c, new THREE.Vector3(c.x, b.max.y - 0.02, c.z), new THREE.Vector3(c.x, b.min.y + (b.max.y - b.min.y) * 0.7, c.z)]
        const seen = probes.some((pt) => {
          const ndc = pt.clone().project(camera)
          if (ndc.z > 1 || Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) return false
          const dir = pt.clone().sub(camera.position)
          const dist = dir.length()
          ray.set(camera.position, dir.normalize())
          ray.far = dist + 0.5
          const hit = ray.intersectObjects(meshes, false)[0]
          return !hit || hit.distance >= dist - 0.25 || owner(hit.object) === it.id
        })
        if (!seen) continue
        const r = (n: number) => Math.round(n * 1000) / 1000
        out.push({ id: it.id, box: [r(x0), r(y0), r(x1), r(y1)], area: r((x1 - x0) * (y1 - y0)) })
      }
      return out.sort((a, b) => b.area - a.area)
    }
    viewportApi.visibleZones = () => {
      const data = useStore.getState().scene
      const zones = data.zones ?? []
      if (!zones.length) return []
      camera.updateMatrixWorld()
      const ray = new THREE.Raycaster()
      const shown = (o: THREE.Object3D | null) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true }
      const meshes: THREE.Object3D[] = []
      scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.parent && shown(o)) meshes.push(o) })
      // Sample each floor on a grid; a visible sample counts for the screen area it covers
      // (its floor area, larger when closer to the camera).
      const counts = zones.map((z) => {
        const nx = Math.max(3, Math.min(12, Math.round(z.width / 0.4)))
        const nz = Math.max(3, Math.min(12, Math.round(z.depth / 0.4)))
        const cell = (z.width * z.depth) / (nx * nz)
        let weight = 0
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
          const p = new THREE.Vector3(z.center[0] + ((i + 0.5) / nx - 0.5) * z.width * 0.95, 0.05, z.center[1] + ((j + 0.5) / nz - 0.5) * z.depth * 0.95)
          const ndc = p.clone().project(camera)
          if (ndc.z > 1 || Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) continue
          const dir = p.clone().sub(camera.position)
          const dist = dir.length()
          ray.set(camera.position, dir.normalize())
          ray.far = dist
          // Only walls hide a room; furniture standing on the floor does not.
          const blocked = ray.intersectObjects(meshes, false).some((h) => h.distance < dist - 0.1 && h.object.parent?.userData?.wall)
          if (!blocked) weight += cell / (dist * dist)
        }
        return { id: z.id, weight }
      })
      const total = counts.reduce((n, c) => n + c.weight, 0)
      if (!total) return []
      const ranked = counts.map((c) => ({ id: c.id, share: c.weight / total })).sort((a, b) => b.share - a.share)
      // Keep rooms that take a real part of the frame, not ones peeking in at an edge.
      const top = ranked[0].share
      return ranked
        .filter((c, i) => i === 0 || (c.share >= 0.1 && c.share >= top * 0.25))
        .map((c) => ({ id: c.id, share: Math.round(c.share * 100) / 100 }))
    }
    viewportApi.captureViews = async (views, opts = {}) => {
      const st = useStore.getState()
      if (st.renderMode !== 'edit') st.setRenderMode('edit')
      // Optionally look with another wall mode for these shots, then restore the user's.
      const prevWalls = st.wallMode
      if (opts.walls && opts.walls !== prevWalls) useStore.setState({ wallMode: opts.walls })
      st.setHideHelpers(true)
      await nextFrames()
      const cam = camera as THREE.PerspectiveCamera
      const out: ViewShot[] = []
      try {
        for (const spec of views.length ? views : [null]) {
          const data = useStore.getState().scene
          if (spec) {
            const pose = computePose(spec, data, cam)
            if (!pose) {
              out.push({ error: `Nothing to frame for ${JSON.stringify(spec)}` })
              continue
            }
            if (controls) applyPose(pose, cam, controls)
            else { cam.position.copy(pose.position); cam.lookAt(pose.target) }
          }
          // advance() runs frame callbacks (wall cutaway for the new camera) and renders.
          advance(performance.now())
          const shot = snapshot(gl.domElement, opts.maxWidth ?? 1280, cam, scene, data, !!opts.annotate)
          out.push({ ...shot, pose: describePose(cam.position, controls?.target ?? new THREE.Vector3()) })
        }
      } finally {
        if (opts.walls && opts.walls !== prevWalls) useStore.setState({ wallMode: prevWalls })
        st.setHideHelpers(false)
        invalidate()
      }
      return out
    }
  }, [gl, scene, camera, controls, advance, invalidate])
  return null
}

export function Viewport() {
  const sceneData = useStore((s) => s.scene)
  const ptDpr = useStore((s) => s.ptDpr)
  const selectedId = useStore((s) => s.selectedId)
  const mode = useStore((s) => s.renderMode)
  const hide = useStore((s) => s.hideHelpers)
  const select = useStore((s) => s.select)
  const single = useStore((s) => s.selectedIds.length === 1 && !s.selectedGroupId)
  const selectedGroupId = useStore((s) => s.selectedGroupId)
  const selected = single ? sceneData.items.find((i) => i.id === selectedId) : undefined

  return (
    <Canvas
      shadows="soft"
      dpr={mode === 'pathtrace' ? ptDpr : [1, 2]}
      frameloop={mode === 'pathtrace' ? 'always' : 'demand'}
      camera={{ position: [6.5, 5, 7.5], fov: 45, near: 0.05, far: 200 }}
      gl={{ preserveDrawingBuffer: true, antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}
      onPointerMissed={() => { if (!useStore.getState().buildTool) select(null) }}
    >
      <Bridge />
      <LensSync />
      <Lighting room={sceneData.room} />
      <StudioSetup />
      <Ceiling />
      <CeilingsView />
      <RoofsView />
      <RoomView room={sceneData.room} />
      <WallsView walls={sceneData.walls?.length ? sceneData.walls : roomWalls(sceneData.room)} room={sceneData.room} />
      {!!sceneData.zones?.length && <ZonesView zones={sceneData.zones} showLabels={mode === 'edit' && !hide} />}
      <CameraRig />
      {mode === 'edit' && <BuildLayer />}
      {sceneData.items.map((it) => (
        <ItemView key={it.id} item={it} />
      ))}
      {mode === 'edit' && selected && !hide && <Gizmo item={selected} />}
      {mode === 'edit' && selectedGroupId && !hide && <GroupGizmo key={selectedGroupId} gid={selectedGroupId} />}
      <OrbitControls makeDefault target={[0, 1, 0]} maxPolarAngle={Math.PI * 0.499} onStart={() => { const st = useStore.getState(); st.setActiveViewId(null); if (st.focusedZone) useStore.setState({ focusedZone: null }) }} />
      {mode === 'pathtrace' && <PathTracer />}
    </Canvas>
  )
}
