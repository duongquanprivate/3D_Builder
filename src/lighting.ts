import { DEFAULT_LIGHTING, DEFAULT_SIZES, ceilingYAt, lightOf, newId, type Item, type LightSpec, type LightingSettings, type SceneData, type Vec3, type Zone } from '../shared/schema'
import { KIND_LABELS } from './catalog'
import { clock, solarPosition, sunDirection, sunOf } from './sky'

/**
 * Lumens -> three.js units. The scene is not photometrically calibrated (the sun is ~2.4),
 * so physical candela / nits are scaled down to sit well next to daylight. Exposure tunes it further.
 */
const SCALE = 0.08

/** Lumens a light gives right now: dimmer x circuit level of the active scene x exposure (0 when off). */
export function effectiveLumens(spec: LightSpec, lighting: LightingSettings = DEFAULT_LIGHTING) {
  if (!spec.on) return 0
  const scene = lighting.scenes.find((s) => s.id === lighting.activeScene) ?? lighting.scenes[0]
  const level = (scene?.levels[spec.circuit] ?? 100) / 100
  return spec.lumens * (spec.dim / 100) * level * lighting.exposure
}

/** Black-body color for a temperature (Tanner Helland approximation). */
export function kelvinToHex(k: number) {
  const t = Math.min(40000, Math.max(1000, k)) / 100
  let r: number, g: number, b: number
  if (t <= 66) {
    r = 255
    g = 99.4708025861 * Math.log(t) - 161.1195681661
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592)
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492)
    b = 255
  }
  const c = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')
  return `#${c(r)}${c(g)}${c(b)}`
}

export type Emitter =
  | { type: 'spot'; position: Vec3; target: Vec3; color: string; intensity: number; angle: number; penumbra: number }
  | { type: 'point'; position: Vec3; color: string; intensity: number; angle?: undefined }
  | { type: 'rect'; position: Vec3; rotation: Vec3; width: number; height: number; color: string; intensity: number; angle?: undefined }

/** Beam direction in the fixture's local space: tilt turns it from straight down toward +z. */
export function beamDir(tiltDeg: number): Vec3 {
  const t = (tiltDeg * Math.PI) / 180
  return [0, -Math.cos(t), Math.sin(t)]
}

const spotCd = (lm: number, beamDeg: number) => lm / (2 * Math.PI * (1 - Math.cos(((beamDeg / 2) * Math.PI) / 180))) * SCALE
const pointCd = (lm: number) => (lm / (4 * Math.PI)) * SCALE
const rectNits = (lm: number, area: number) => (lm / (Math.PI * Math.max(area, 1e-4))) * SCALE

/** Where a fixture emits light and how, in its local space (origin at the base center, front +z). */
export function lightEmitters(item: Item, spec: LightSpec, lumens: number): Emitter[] {
  const [w, h, d] = item.size
  const color = kelvinToHex(spec.kelvin)
  const dir = beamDir(spec.tilt)
  const spot = (pos: Vec3, lm: number, beam = spec.beam): Emitter => ({
    type: 'spot', position: pos, target: [pos[0] + dir[0] * 3, pos[1] + dir[1] * 3, pos[2] + dir[2] * 3],
    color, intensity: spotCd(lm, beam), angle: Math.min(Math.PI / 2 - 0.01, ((beam / 2) * Math.PI) / 180), penumbra: 0.45,
  })
  const point = (pos: Vec3, lm: number): Emitter => ({ type: 'point', position: pos, color, intensity: pointCd(lm) })
  const rect = (pos: Vec3, width: number, height: number, lm: number): Emitter => ({
    // A RectAreaLight shines along its local -Z; rotate it about X so -Z matches the beam direction.
    type: 'rect', position: pos, rotation: [(-(90 + spec.tilt) * Math.PI) / 180, 0, 0], width, height, color, intensity: rectNits(lm, width * height),
  })
  switch (item.kind) {
    case 'downlight': return [spot([0, -0.01, 0], lumens)]
    case 'spotlight': return [spot([0, h * 0.3, 0.02], lumens)]
    case 'track_light': return [-0.35, 0, 0.35].map((f) => spot([w * f, h * 0.3, 0.03], lumens / 3))
    case 'picture_light': return [spot([0, h * 0.25, d * 0.3], lumens)]
    case 'step_light': return [spot([0, h * 0.35, d / 2 + 0.01], lumens)]
    case 'led_strip': return [rect([0, spec.tilt > 90 ? h + 0.01 : -0.01, 0], w, Math.max(0.03, d * 0.8), lumens)]
    case 'linear_light': return [rect([0, -0.01, 0], w, Math.max(0.03, d * 0.7), lumens)]
    case 'pendant': return [point([0, h * 0.1, 0], lumens)]
    case 'wall_sconce': return [point([0, h / 2, d * 0.15], lumens)]
    case 'floor_lamp': return [point([0, h * 0.85, 0], lumens)]
    case 'table_lamp': return [point([0, h * 0.8, 0], lumens)]
    case 'ceiling_lamp': return [point([0, h * 0.1, 0], lumens)]
    default: return []
  }
}

// ---------- Layout helpers ----------

type Rect = { cx: number; cz: number; w: number; d: number }
const rectOf = (scene: SceneData, zone?: Zone): Rect =>
  zone ? { cx: zone.center[0], cz: zone.center[1], w: zone.width, d: zone.depth } : { cx: 0, cz: 0, w: scene.room.width, d: scene.room.depth }
const inside = (r: Rect, x: number, z: number) => Math.abs(x - r.cx) <= r.w / 2 + 0.01 && Math.abs(z - r.cz) <= r.d / 2 + 0.01
const rd = (n: number) => Math.round(n * 1000) / 1000

function fixture(kind: Item['kind'], name: string, position: Vec3, rotationY: number, light: Partial<LightSpec>, size?: Vec3): Item {
  return { id: newId(), kind, name, position, rotationY, size: size ?? DEFAULT_SIZES[kind], color: kind === 'downlight' ? '#f2f2f2' : '#1f1f22', material: 'metal', light }
}

/**
 * A regular downlight grid for a room: rows and columns spaced about `spacing` apart,
 * `margin` from the walls. Existing downlights in that room are replaced.
 */
export function downlightGrid(scene: SceneData, zone: Zone | undefined, opts: { spacing?: number; margin?: number; lumens?: number; kelvin?: number; beam?: number } = {}) {
  const r = rectOf(scene, zone)
  const spacing = Math.min(4, Math.max(0.6, opts.spacing ?? 1.2))
  const margin = Math.min(r.w / 2, r.d / 2, Math.max(0.2, opts.margin ?? 0.6))
  const axis = (len: number) => {
    const usable = Math.max(0, len - 2 * margin)
    const n = Math.max(1, Math.round(usable / spacing) + 1)
    return Array.from({ length: n }, (_, i) => (n === 1 ? 0 : -usable / 2 + (usable * i) / (n - 1)))
  }
  const h = DEFAULT_SIZES.downlight[1]
  const label = zone?.name ? `${zone.name} • ` : ''
  const added: Item[] = []
  for (const x of axis(r.w)) for (const z of axis(r.d)) {
    // Under a stepped gypsum ceiling each light sits on the level above it.
    const y = (ceilingYAt(scene, r.cx + x, r.cz + z) ?? scene.room.height) - h
    added.push(fixture('downlight', `${label}Downlight ${added.length + 1}`, [rd(r.cx + x), rd(y), rd(r.cz + z)], 0, {
      ...(opts.lumens ? { lumens: opts.lumens } : {}), ...(opts.kelvin ? { kelvin: opts.kelvin } : {}), ...(opts.beam ? { beam: opts.beam } : {}),
    }))
  }
  const removed = scene.items.filter((i) => i.kind === 'downlight' && inside(r, i.position[0], i.position[2])).map((i) => i.id)
  return { added, removed }
}

/** One picture light above each picture (skipping pictures that already have one). */
export function pictureLights(scene: SceneData, ids?: string[]) {
  const pics = scene.items.filter((i) => i.kind === 'picture' && (!ids || ids.includes(i.id)))
  const lights = scene.items.filter((i) => i.kind === 'picture_light')
  const added: Item[] = []
  for (const p of pics) {
    const a = (p.rotationY * Math.PI) / 180
    const fx = Math.sin(a), fz = Math.cos(a)
    const top = p.position[1] + p.size[1]
    const has = lights.some((l) => Math.hypot(l.position[0] - p.position[0], l.position[2] - p.position[2]) < 0.4 && Math.abs(l.position[1] - top) < 0.5)
    if (has) continue
    const size = [rd(Math.min(0.9, Math.max(0.3, p.size[0] * 0.6))), DEFAULT_SIZES.picture_light[1], DEFAULT_SIZES.picture_light[2]] as Vec3
    // The back plate sits on the wall the picture hangs on.
    const off = size[2] / 2 - p.size[2] / 2
    added.push(fixture('picture_light', `Picture light – ${p.name.replace(/^.*?•\s*/, '')}`.slice(0, 60),
      [rd(p.position[0] + fx * off), rd(top + 0.06), rd(p.position[2] + fz * off)], p.rotationY,
      { tilt: -25, beam: 80, lumens: Math.round(200 + p.size[0] * 200) }, size))
    added[added.length - 1].color = '#b8913a'
  }
  return { added, skipped: pics.length - added.length }
}

/** Cove LED strips along the four walls of a room, just under the ceiling, shining up. */
export function coveStrips(scene: SceneData, zone: Zone | undefined, opts: { inset?: number; lumensPerMeter?: number; kelvin?: number } = {}) {
  const r = rectOf(scene, zone)
  const inset = Math.max(0.05, opts.inset ?? 0.15)
  const y = scene.room.height - 0.15
  const perM = Math.max(50, opts.lumensPerMeter ?? 400)
  const label = zone?.name ? `${zone.name} • ` : ''
  const sides: [string, number, number, number, number][] = [
    ['back', r.cx, r.cz - r.d / 2 + inset, r.w - 2 * inset, 0],
    ['front', r.cx, r.cz + r.d / 2 - inset, r.w - 2 * inset, 0],
    ['left', r.cx - r.w / 2 + inset, r.cz, r.d - 2 * inset, 90],
    ['right', r.cx + r.w / 2 - inset, r.cz, r.d - 2 * inset, 90],
  ]
  const added = sides.filter(([, , , len]) => len > 0.3).map(([side, x, z, len, rot]) =>
    fixture('led_strip', `${label}Cove LED ${side}`, [rd(x), rd(y), rd(z)], rot,
      { tilt: 180, lumens: Math.round(perM * len), ...(opts.kelvin ? { kelvin: opts.kelvin } : {}) },
      [rd(len), DEFAULT_SIZES.led_strip[1], DEFAULT_SIZES.led_strip[2]]))
  added.forEach((a) => (a.color = '#d8d8d8'))
  return { added }
}

/** Rotation and tilt that point a fixture at a world point. */
export function aimAt(from: Vec3, to: Vec3) {
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2]
  const horiz = Math.hypot(dx, dz)
  return {
    rotationY: rd((Math.atan2(dx, dz) * 180) / Math.PI),
    tilt: rd((Math.atan2(horiz, -dy) * 180) / Math.PI),
  }
}

/** A ceiling spotlight for each target item, about 30° off vertical, aimed at the item's upper half. */
export function accentSpots(scene: SceneData, targetIds: string[], opts: { lumens?: number; beam?: number; kelvin?: number } = {}) {
  const H = scene.room.height
  const h = DEFAULT_SIZES.spotlight[1]
  const added: Item[] = []
  for (const id of targetIds) {
    const t = scene.items.find((i) => i.id === id)
    if (!t) continue
    const aim: Vec3 = [t.position[0], t.position[1] + t.size[1] * 0.6, t.position[2]]
    // Stand off from the object toward its front, so the light hits the side people see.
    const a = (t.rotationY * Math.PI) / 180
    const drop = H - h - aim[1]
    const off = Math.max(0.3, drop * Math.tan(Math.PI / 6))
    const pos: Vec3 = [rd(aim[0] + Math.sin(a) * off), rd(H - h), rd(aim[2] + Math.cos(a) * off)]
    const { rotationY, tilt } = aimAt([pos[0], pos[1] + h * 0.3, pos[2]], aim)
    added.push(fixture('spotlight', `Accent spot – ${t.name.replace(/^.*?•\s*/, '')}`.slice(0, 60), pos, rotationY,
      { tilt, ...(opts.lumens ? { lumens: opts.lumens } : {}), ...(opts.beam ? { beam: opts.beam } : {}), ...(opts.kelvin ? { kelvin: opts.kelvin } : {}) }))
  }
  return { added }
}

/** Points an existing fixture at a world point by changing its rotation and tilt. */
export function aimItem(light: Item, to: Vec3) {
  const h = light.size[1]
  return aimAt([light.position[0], light.position[1] + h * 0.3, light.position[2]], to)
}

// ---------- Description for renders ----------

/** Plain-language lighting description for the image model. */
export function lightingSummary(scene: SceneData) {
  const lighting = scene.lighting ?? DEFAULT_LIGHTING
  const groups = new Map<string, { n: number; on: number; kelvin: number[]; level: number[] }>()
  for (const i of scene.items) {
    const sp = lightOf(i)
    if (!sp) continue
    const lm = effectiveLumens(sp, lighting)
    const g = groups.get(i.kind) ?? { n: 0, on: 0, kelvin: [], level: [] }
    g.n++
    if (lm > 0) { g.on++; g.kelvin.push(sp.kelvin); g.level.push(lm / Math.max(1, sp.lumens)) }
    groups.set(i.kind, g)
  }
  const sun = sunOf(lighting)
  const sp = solarPosition(sun.latitude, sun.month, sun.time)
  const { dir } = sunDirection(sun)
  // Where sunlight comes from in the picture is easier to follow than a compass bearing.
  const side = Math.abs(dir.x) > Math.abs(dir.z) ? (dir.x > 0 ? 'the +x side (right in plan view)' : 'the -x side (left in plan view)') : dir.z > 0 ? 'the +z side (bottom of the plan)' : 'the -z side (top of the plan)'
  const day = sp.elevation > 0
    ? `${clock(sun.time)} sun ${Math.round(sp.elevation)}° high coming from ${side}${sun.clouds > 0.6 ? ', overcast soft light' : sun.clouds > 0.3 ? ', some clouds' : ', clear sky'}; ${sp.elevation < 15 ? 'warm low sunlight with long shadows' : 'natural daylight through the windows with crisp sun patches'}`
    : { day: 'bright daylight through the windows', dusk: 'dusk: low warm sun, dim sky', night: 'night: dark outside, only electric light' }[lighting.daylight]
  const parts = [...groups.entries()].filter(([, g]) => g.on > 0).map(([kind, g]) => {
    const k = Math.round(g.kelvin.reduce((a, b) => a + b, 0) / g.kelvin.length / 100) * 100
    const lvl = Math.round((g.level.reduce((a, b) => a + b, 0) / g.level.length) * 100)
    return `${g.on} ${KIND_LABELS[kind as Item['kind']].toLowerCase()}${g.on > 1 ? 's' : ''} at ${k}K${lvl < 95 ? `, dimmed to ${lvl}%` : ''}`
  })
  const off = [...groups.values()].reduce((n, g) => n + (g.n - g.on), 0)
  const scene0 = lighting.scenes.find((s) => s.id === lighting.activeScene)
  return `Lighting${scene0 ? ` (scene "${scene0.name}")` : ''}: ${day}. ${parts.length ? `Lights on: ${parts.join('; ')}.` : 'No electric lights on.'}${off ? ` ${off} light(s) off.` : ''} Show each light's glow, beam and pools of light where the fixtures are.`
}
