import { cabinetParts as customCabinetParts } from './cabinet'
import type { Item, Kind, MaterialType, ResolvedStyle, Vec3 } from '../shared/schema'
import { applianceParts, cabinetParts, doorParts, windowParts } from './catalogVariants'

/** Which color/material a part uses. `main` is the item's color; others derive from it or are fixed. */
export type Role = 'main' | 'dark' | 'light' | 'accent' | 'wood' | 'metal' | 'glass' | 'green' | 'screen' | 'mirror' | 'glow' | 'stone'

export interface Part {
  /** box, cylinder, sphere, or the chair's own smooth shapes: shell (cupped back and arms), pad (rounded seat). */
  t: 'box' | 'cyl' | 'sph' | 'shell' | 'pad'
  /** Center, relative to the item's bottom-center. */
  p: Vec3
  /** box: [w,h,d]. cyl: [radius, height, radius]. sph: [rx, ry, rz]. */
  s: Vec3
  c: Role
  /** Optional rotation (radians, XYZ) around the part's center. */
  r?: Vec3
}

const B = (x: number, y: number, z: number, w: number, h: number, d: number, c: Role): Part => ({ t: 'box', p: [x, y, z], s: [w, h, d], c })
const C = (x: number, y: number, z: number, r: number, h: number, c: Role): Part => ({ t: 'cyl', p: [x, y, z], s: [r, h, r], c })
const S = (x: number, y: number, z: number, rx: number, ry: number, rz: number, c: Role): Part => ({ t: 'sph', p: [x, y, z], s: [rx, ry, rz], c })

/** opts.tilt: beam tilt in degrees, so heads of adjustable fixtures point where they shine. */
type Builder = (w: number, h: number, d: number, opts?: { tilt?: number; variant?: string }) => Part[]

const sofa: Builder = (w, h, d) => {
  const a = Math.min(0.16, w * 0.14)
  const legH = 0.08 * h
  const parts: Part[] = [
    B(0, legH + 0.14 * h, 0, w, 0.28 * h, d, 'dark'),
    B(-(w / 2 - a / 2), legH + 0.3 * h, 0, a, 0.5 * h - legH, d, 'main'),
    B(w / 2 - a / 2, legH + 0.3 * h, 0, a, 0.5 * h - legH, d, 'main'),
    B(0, 0.62 * h, -d * 0.4, w - 2 * a, 0.5 * h, d * 0.2, 'main'),
  ]
  const n = w > 1.5 ? 3 : w > 1.1 ? 2 : 1
  const cw = (w - 2 * a) / n
  for (let i = 0; i < n; i++) {
    parts.push(B(-(w - 2 * a) / 2 + cw * (i + 0.5), legH + 0.34 * h, d * 0.08, cw - 0.01, 0.14 * h, d * 0.68, 'accent'))
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(B(sx * (w / 2 - 0.08), legH / 2, sz * (d / 2 - 0.08), 0.05, legH, 0.05, 'wood'))
  return parts
}

/** A slim box from a to b (its length runs along y before it is turned). */
const bar = (a: Vec3, b: Vec3, t: number, u: number, c: Role): Part => {
  const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const len = Math.hypot(v[0], v[1], v[2])
  const rz = -Math.asin(v[0] / len), rx = Math.atan2(v[2], v[1])
  return { t: 'box', p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], s: [t, len, u], c, r: [rx, 0, rz] }
}
/**
 * Dining chair with a cupped upholstered shell (back and arms in one piece, see chairGeo.ts) on a rounded seat pad
 * and four splayed metal legs joined under the seat. Made after the ASB1 chair: 60 x 60 cm, 79 cm high. Front faces +z.
 */
const chair: Builder = (w, h, d) => {
  const parts: Part[] = [
    { t: 'shell', p: [0, 0, 0], s: [w, h, d], c: 'main' },
    { t: 'pad', p: [0, 0.555 * h, 0.12 * d], s: [0.43 * w, 0.1 * h, 0.36 * d], c: 'main' },
  ]
  // Legs taper from the top plate to a thin foot; each is three bars along one line.
  const topY = 0.5 * h, fx = 0.355 * w, fz = 0.32 * d, tx = 0.12 * w, tz = 0.09 * d, zc = 0.07 * d
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const A: Vec3 = [sx * fx, 0.003, zc + sz * fz], B: Vec3 = [sx * tx, topY, zc + sz * tz]
    const at = (t: number): Vec3 => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]
    const n = 6
    for (let i = 0; i < n; i++) { const k = (i + 0.5) / n; parts.push(bar(at(i / n), at((i + 1) / n + 0.01 > 1 ? 1 : (i + 1) / n + 0.01), 0.026 + 0.014 * k, 0.022 + 0.01 * k, 'metal')) }
  }
  for (const s of [-1, 1]) parts.push(bar([-tx, topY - 0.012, zc - s * tz], [tx, topY - 0.012, zc + s * tz], 0.03, 0.022, 'metal'))
  return parts
}
const stool: Builder = (w, h) => {
  const parts: Part[] = [C(0, h - 0.03, 0, w / 2, 0.06, 'main')]
  for (const a of [0, 1, 2, 3]) {
    const x = Math.cos((a * Math.PI) / 2 + Math.PI / 4) * w * 0.32
    const z = Math.sin((a * Math.PI) / 2 + Math.PI / 4) * w * 0.32
    parts.push(B(x, (h - 0.06) / 2, z, 0.035, h - 0.06, 0.035, 'wood'))
  }
  return parts
}

const table: Builder = (w, h, d) => {
  const t = 0.04
  const inset = 0.06
  const parts: Part[] = [B(0, h - t / 2, 0, w, t, d, 'main')]
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(B(sx * (w / 2 - inset), (h - t) / 2, sz * (d / 2 - inset), 0.06, h - t, 0.06, 'wood'))
  return parts
}

const desk: Builder = (w, h, d) => [
  ...table(w, h, d),
  B(w / 2 - 0.25, h - 0.2, 0, 0.4, 0.3, d - 0.12, 'dark'),
]

const bed: Builder = (w, h, d) => [
  B(0, 0.15 * h, 0, w, 0.3 * h, d, 'wood'),
  B(0, 0.4 * h, 0.01, w * 0.96, 0.2 * h, d * 0.96, 'light'),
  B(0, 0.5 * h, d * 0.14, w * 0.98, 0.07 * h, d * 0.68, 'main'),
  B(-w * 0.22, 0.56 * h, -d * 0.38, w * 0.36, 0.1 * h, d * 0.14, 'light'),
  B(w * 0.22, 0.56 * h, -d * 0.38, w * 0.36, 0.1 * h, d * 0.14, 'light'),
  B(0, 0.5 * h, -d / 2 + 0.04, w, h, 0.08, 'wood'),
]

const wardrobe: Builder = (w, h, d) => [
  B(0, h / 2, 0, w, h, d, 'main'),
  B(0, h / 2, d / 2 + 0.003, 0.012, h * 0.96, 0.006, 'dark'),
  B(-0.06, h * 0.5, d / 2 + 0.02, 0.025, 0.25, 0.03, 'metal'),
  B(0.06, h * 0.5, d / 2 + 0.02, 0.025, 0.25, 0.03, 'metal'),
]

const cabinet: Builder = (w, h, d) => [
  B(0, h / 2 + 0.04, 0, w, h - 0.08, d, 'main'),
  ...[-1, 1].map((sx) => B(sx * (w / 2 - 0.05), 0.04, sx * 0 + (d / 2 - 0.05), 0.05, 0.08, 0.05, 'wood')),
  ...[-1, 1].map((sx) => B(sx * (w / 2 - 0.05), 0.04, -(d / 2 - 0.05), 0.05, 0.08, 0.05, 'wood')),
  B(0, h / 2 + 0.04, d / 2 + 0.003, 0.012, h - 0.12, 0.006, 'dark'),
  B(-0.06, h * 0.55, d / 2 + 0.02, 0.025, 0.12, 0.03, 'metal'),
  B(0.06, h * 0.55, d / 2 + 0.02, 0.025, 0.12, 0.03, 'metal'),
]

const bookshelf: Builder = (w, h, d) => {
  const t = 0.03
  const parts: Part[] = [
    B(-(w / 2 - t / 2), h / 2, 0, t, h, d, 'main'),
    B(w / 2 - t / 2, h / 2, 0, t, h, d, 'main'),
    B(0, h / 2, -d / 2 + 0.01, w, h, 0.02, 'dark'),
  ]
  const shelves = Math.max(3, Math.round(h / 0.38))
  const roles: Role[] = ['dark', 'accent', 'light', 'wood']
  for (let i = 0; i <= shelves; i++) {
    const y = (i / shelves) * (h - t) + t / 2
    parts.push(B(0, y, 0, w - 2 * t, t, d, 'main'))
    if (i < shelves) {
      const gap = h / shelves
      let x = -w / 2 + t + 0.04
      let k = 0
      while (x < w / 2 - t - 0.1 && k < 12) {
        const bw = 0.03 + ((i * 7 + k * 3) % 4) * 0.008
        const bh = gap * (0.55 + (((i + k) * 5) % 4) * 0.1)
        parts.push(B(x + bw / 2, y + t / 2 + bh / 2, 0, bw, bh, d * 0.7, roles[(i + k) % 4]))
        x += bw + 0.004
        k++
        if ((k + i) % 5 === 4) x += 0.18
      }
    }
  }
  return parts
}

const tvStand: Builder = (w, h, d) => [
  B(0, h / 2 + 0.04, 0, w, h - 0.08, d, 'main'),
  ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => B(sx * (w / 2 - 0.06), 0.04, sz * (d / 2 - 0.06), 0.04, 0.08, 0.04, 'wood'))),
  B(0, h / 2 + 0.04, d / 2 + 0.003, 0.01, h - 0.14, 0.006, 'dark'),
]

const tv: Builder = (w, h, d) => [
  B(0, h / 2, 0, w, h, d, 'dark'),
  B(0, h / 2, d / 2 + 0.001, w * 0.97, h * 0.94, 0.002, 'screen'),
]

const floorLamp: Builder = (w, h) => [
  C(0, 0.015, 0, w * 0.32, 0.03, 'metal'),
  C(0, h * 0.5, 0, 0.012, h, 'metal'),
  C(0, h - 0.16, 0, w * 0.45, 0.32, 'glow'),
]

const tableLamp: Builder = (w, h) => [
  C(0, 0.02, 0, w * 0.28, 0.04, 'metal'),
  C(0, h * 0.3, 0, 0.012, h * 0.55, 'metal'),
  C(0, h - 0.11, 0, w * 0.45, 0.22, 'glow'),
]

const ceilingLamp: Builder = (w, h) => [
  C(0, h - 0.01, 0, 0.03, 0.02, 'metal'),
  C(0, h * 0.5, 0, 0.008, h, 'metal'),
  C(0, 0.1 * h, 0, w / 2, 0.2 * h + 0.04, 'glow'),
]

const plant: Builder = (w, h) => [
  C(0, h * 0.11, 0, w * 0.32, h * 0.22, 'accent'),
  C(0, h * 0.4, 0, 0.012, h * 0.4, 'wood'),
  S(0, h * 0.62, 0, w * 0.45, h * 0.25, w * 0.45, 'green'),
  S(w * 0.14, h * 0.82, w * 0.05, w * 0.3, h * 0.16, w * 0.3, 'green'),
  S(-w * 0.15, h * 0.74, -w * 0.08, w * 0.28, h * 0.15, w * 0.28, 'green'),
]

const rug: Builder = (w, h, d) => [
  B(0, h / 2, 0, w, h, d, 'main'),
  B(0, h + 0.001, 0, w * 0.88, 0.002, d * 0.88, 'light'),
]

const kitchen: Builder = (w, h, d) => [
  B(0, (h - 0.04) / 2 + 0.06, 0, w, h - 0.1, d - 0.04, 'main'),
  B(0, 0.03, -0.01, w - 0.06, 0.06, d - 0.1, 'dark'),
  B(0, h - 0.02, 0.01, w + 0.02, 0.04, d, 'light'),
  ...Array.from({ length: Math.max(2, Math.round(w / 0.6)) - 1 }, (_, i): Part =>
    B(-w / 2 + ((i + 1) * w) / Math.max(2, Math.round(w / 0.6)), (h - 0.04) / 2 + 0.06, d / 2 - 0.015, 0.01, h - 0.14, 0.006, 'dark')),
]

const door: Builder = (w, h, d) => [
  B(-(w / 2 - 0.03), h / 2, 0, 0.06, h, d, 'dark'),
  B(w / 2 - 0.03, h / 2, 0, 0.06, h, d, 'dark'),
  B(0, h - 0.03, 0, w, 0.06, d, 'dark'),
  B(0, (h - 0.06) / 2, 0, w - 0.12, h - 0.06, d * 0.6, 'main'),
  B(w / 2 - 0.12, h * 0.48, d * 0.5 + 0.02, 0.03, 0.03, 0.06, 'metal'),
]

const windowB: Builder = (w, h, d) => {
  const f = 0.06
  return [
    B(-(w / 2 - f / 2), h / 2, 0, f, h, d, 'main'),
    B(w / 2 - f / 2, h / 2, 0, f, h, d, 'main'),
    B(0, h - f / 2, 0, w, f, d, 'main'),
    B(0, f / 2, 0, w, f, d, 'main'),
    B(0, h / 2, 0, 0.04, h - 2 * f, d * 0.6, 'main'),
    B(0, h / 2, 0, w - 2 * f, h - 2 * f, 0.01, 'glass'),
  ]
}

const picture: Builder = (w, h, d) => [
  B(0, h / 2, 0, w, h, d, 'dark'),
  B(0, h / 2, d / 2 + 0.001, w * 0.86, h * 0.86, 0.004, 'main'),
  B(-w * 0.12, h * 0.42, d / 2 + 0.004, w * 0.36, h * 0.3, 0.004, 'accent'),
]

const mirror: Builder = (w, h, d) => [
  B(0, h / 2, 0, w, h, d, 'dark'),
  B(0, h / 2, d / 2 + 0.001, w - 0.08, h - 0.08, 0.004, 'mirror'),
]

const curtain: Builder = (w, h, d) => [
  B(0, h - 0.03, 0, w + 0.2, 0.025, 0.025, 'metal'),
  B(-w * 0.27, h / 2 - 0.03, 0, w * 0.46, h - 0.06, d, 'main'),
  B(w * 0.27, h / 2 - 0.03, 0, w * 0.46, h - 0.06, d, 'main'),
  ...[-0.4, -0.2, 0.1, 0.35].map((f) => B(w * f, h / 2 - 0.03, d / 2 + 0.004, 0.012, h - 0.1, 0.004, 'dark')),
]

const box: Builder = (w, h, d) => [B(0, h / 2, 0, w, h, d, 'main')]

const rad = (deg: number) => (deg * Math.PI) / 180

// Recessed ceiling downlight: metal trim ring with a glowing disc, seen from below.
const downlight: Builder = (w, h) => [
  C(0, h / 2, 0, w / 2, h, 'metal'),
  C(0, 0.002, 0, w * 0.36, 0.004, 'glow'),
]

// Gimbal spotlight: ceiling base and a tilted cylindrical head.
const spotlight: Builder = (w, h, _d, o) => {
  const t = rad(o?.tilt ?? 25)
  const head = h * 0.7
  return [
    C(0, h - 0.008, 0, w / 2, 0.016, 'main'),
    { t: 'cyl', p: [0, head / 2, Math.sin(t) * head * 0.15], s: [w * 0.38, head, w * 0.38], c: 'main', r: [t, 0, 0] },
    { t: 'cyl', p: [0, 0.01, Math.sin(t) * head * 0.45], s: [w * 0.3, 0.006, w * 0.3], c: 'glow', r: [t, 0, 0] },
  ]
}

// Ceiling track with three adjustable heads.
const trackLight: Builder = (w, h, d, o) => {
  const t = rad(o?.tilt ?? 30)
  const parts: Part[] = [B(0, h - 0.015, 0, w, 0.03, d * 0.5, 'main')]
  for (const f of [-0.35, 0, 0.35]) {
    parts.push(B(w * f, h - 0.05, 0, 0.012, 0.05, 0.012, 'metal'))
    parts.push({ t: 'cyl', p: [w * f, h * 0.35, Math.sin(t) * 0.02], s: [0.032, 0.09, 0.032], c: 'main', r: [t, 0, 0] })
    parts.push({ t: 'cyl', p: [w * f, h * 0.35 - Math.cos(t) * 0.046, Math.sin(t) * 0.066], s: [0.026, 0.004, 0.026], c: 'glow', r: [t, 0, 0] })
  }
  return parts
}

// Picture light: wall plate, arm, and a bar whose underside glows.
const pictureLight: Builder = (w, h, d) => [
  B(0, h * 0.5, -d / 2 + 0.006, 0.08, h * 0.8, 0.012, 'main'),
  B(0, h * 0.7, -d * 0.1, 0.014, 0.014, d * 0.8, 'main'),
  { t: 'cyl', p: [0, h * 0.55, d * 0.3], s: [h * 0.32, w, h * 0.32], c: 'main', r: [0, 0, Math.PI / 2] },
  B(0, h * 0.3, d * 0.3, w * 0.94, 0.004, h * 0.3, 'glow'),
]

// Wall sconce: back plate and an up/down cylinder shade.
const wallSconce: Builder = (w, h, d) => [
  B(0, h / 2, -d / 2 + 0.008, w * 0.5, h * 0.55, 0.016, 'metal'),
  C(0, h / 2, d * 0.1, w / 2, h, 'glow'),
]

// LED strip in an aluminum channel (cove or under-cabinet).
const ledStrip: Builder = (w, h, d) => [
  B(0, h / 2, 0, w, h, d, 'metal'),
  B(0, h + 0.001, 0, w * 0.995, 0.002, d * 0.5, 'glow'),
  B(0, -0.001, 0, w * 0.995, 0.002, d * 0.5, 'glow'),
]

// Linear (profile) light: slim body with a diffuser underneath.
const linearLight: Builder = (w, h, d) => [
  B(0, h / 2 + 0.004, 0, w, h - 0.008, d, 'main'),
  B(0, 0.003, 0, w * 0.98, 0.006, d * 0.7, 'glow'),
]

// Pendant: cord from the ceiling and a drum shade.
const pendant: Builder = (w, h) => [
  C(0, h - 0.01, 0, 0.04, 0.02, 'metal'),
  C(0, h * 0.6 + 0.1, 0, 0.004, h * 0.8 - 0.2, 'dark'),
  C(0, h * 0.12, 0, w / 2, h * 0.24, 'main'),
  C(0, 0.004, 0, w * 0.44, 0.006, 'glow'),
]

// Step light: small wall box with a louvered opening.
const stepLight: Builder = (w, h, d, o) => {
  const t = rad(o?.tilt ?? 30)
  return [
    B(0, h / 2, 0, w, h, d, 'main'),
    { t: 'box', p: [0, h * 0.35, d / 2 + 0.001], s: [w * 0.8, h * 0.35, 0.002], c: 'glow', r: [Math.PI / 2 - t, 0, 0] },
  ]
}

const doorV: Builder = (w, h, d, o) => doorParts(o?.variant ?? 'flush', w, h, d)
const windowV: Builder = (w, h, d, o) => windowParts(o?.variant ?? 'casement', w, h, d)
const cabinetV: Builder = (w, h, d, o) => cabinetParts(o?.variant ?? 'base_doors', w, h, d)
const applianceV: Builder = (w, h, d, o) => applianceParts(o?.variant ?? 'fridge', w, h, d)

export const BUILDERS: Record<Exclude<Kind, 'model'>, Builder> = {
  sofa, armchair: sofa, chair, stool,
  dining_table: table, coffee_table: table, side_table: table, desk,
  bed, wardrobe, cabinet, bookshelf, tv_stand: tvStand, tv,
  floor_lamp: floorLamp, table_lamp: tableLamp, ceiling_lamp: ceilingLamp,
  plant, rug, kitchen_counter: kitchen, door: doorV, window: windowV, picture, mirror, curtain, box,
  kitchen_cabinet: cabinetV, appliance: applianceV,
  downlight, spotlight, track_light: trackLight, picture_light: pictureLight, wall_sconce: wallSconce,
  led_strip: ledStrip, linear_light: linearLight, pendant, step_light: stepLight,
}

export const LAMP_KINDS: ReadonlySet<Kind> = new Set<Kind>(['floor_lamp', 'table_lamp', 'ceiling_lamp'])
export const FIXTURE_KINDS: Kind[] = ['downlight', 'spotlight', 'track_light', 'picture_light', 'wall_sconce', 'led_strip', 'linear_light', 'pendant', 'step_light']

export const KIND_LABELS: Record<Kind, string> = {
  sofa: 'Sofa', armchair: 'Armchair', chair: 'Chair', stool: 'Stool', dining_table: 'Dining table',
  coffee_table: 'Coffee table', side_table: 'Side table', desk: 'Desk', bed: 'Bed', wardrobe: 'Wardrobe',
  cabinet: 'Cabinet', bookshelf: 'Bookshelf', tv_stand: 'TV stand', tv: 'TV', floor_lamp: 'Floor lamp',
  table_lamp: 'Table lamp', ceiling_lamp: 'Ceiling lamp', plant: 'Plant', rug: 'Rug',
  kitchen_counter: 'Kitchen counter', door: 'Door', window: 'Window', picture: 'Picture', mirror: 'Mirror',
  curtain: 'Curtain', box: 'Box', kitchen_cabinet: 'Kitchen cabinet', appliance: 'Appliance', downlight: 'Downlight', spotlight: 'Spotlight', track_light: 'Track light',
  picture_light: 'Picture light', wall_sconce: 'Wall sconce', led_strip: 'LED strip', linear_light: 'Linear light',
  pendant: 'Pendant', step_light: 'Step light', model: 'Imported model',
}

// ---------- Parts & materials ----------


const GENERIC_LABELS: Record<Role, string> = {
  main: 'Body', dark: 'Dark trim', light: 'Light trim', accent: 'Accent', wood: 'Wood', metal: 'Metal',
  glass: 'Glass', green: 'Foliage', screen: 'Screen', mirror: 'Mirror', glow: 'Lamp shade', stone: 'Stone',
}

/** Human names for each part role, per kind. Roles a kind does not use are ignored. */
export const PART_LABELS: Partial<Record<Kind, Partial<Record<Role, string>>>> = {
  sofa: { main: 'Upholstery', accent: 'Seat cushions', dark: 'Base', wood: 'Legs' },
  armchair: { main: 'Upholstery', accent: 'Seat cushion', dark: 'Base', wood: 'Legs' },
  chair: { main: 'Upholstery', metal: 'Legs' },
  stool: { main: 'Seat', wood: 'Legs' },
  dining_table: { main: 'Table top', wood: 'Legs' },
  coffee_table: { main: 'Table top', wood: 'Legs' },
  side_table: { main: 'Table top', wood: 'Legs' },
  desk: { main: 'Desk top', wood: 'Legs', dark: 'Drawer unit' },
  bed: { wood: 'Frame & headboard', light: 'Mattress & pillows', main: 'Duvet' },
  wardrobe: { main: 'Body & doors', dark: 'Door gaps', metal: 'Handles' },
  cabinet: { main: 'Body & doors', wood: 'Legs', dark: 'Door gap', metal: 'Handles' },
  bookshelf: { main: 'Frame & shelves', dark: 'Back panel & books', accent: 'Books (accent)', light: 'Books (light)', wood: 'Books (wood)' },
  tv_stand: { main: 'Body', wood: 'Legs', dark: 'Door gap' },
  tv: { dark: 'Bezel', screen: 'Screen' },
  floor_lamp: { metal: 'Stand', glow: 'Shade' },
  table_lamp: { metal: 'Stand', glow: 'Shade' },
  ceiling_lamp: { metal: 'Rod', glow: 'Shade' },
  plant: { accent: 'Pot', wood: 'Stem', green: 'Foliage' },
  rug: { main: 'Rug', light: 'Inner border' },
  kitchen_counter: { main: 'Cabinets', dark: 'Plinth & gaps', light: 'Worktop' },
  door: { main: 'Door leaf', dark: 'Frame', metal: 'Hardware', glass: 'Glass', accent: 'Panels & trim' },
  window: { main: 'Frame & sash', glass: 'Glass' },
  kitchen_cabinet: { main: 'Fronts & carcass', light: 'Worktop', dark: 'Plinth & gaps', metal: 'Handles & tap', glass: 'Glass', wood: 'Shelves', screen: 'Appliance glass', accent: 'Decor' },
  appliance: { main: 'Body', metal: 'Handles & burners', screen: 'Glass & display', dark: 'Trim', light: 'Light & controls', accent: 'Cooking zones' },
  picture: { dark: 'Frame', main: 'Artwork', accent: 'Artwork detail' },
  mirror: { dark: 'Frame', mirror: 'Mirror glass' },
  curtain: { main: 'Fabric', metal: 'Rod', dark: 'Folds' },
  box: { main: 'Box' },
  downlight: { metal: 'Trim', glow: 'Lens' },
  spotlight: { main: 'Housing', glow: 'Lens' },
  track_light: { main: 'Track & heads', metal: 'Stems', glow: 'Lenses' },
  picture_light: { main: 'Body', glow: 'Diffuser' },
  wall_sconce: { metal: 'Wall plate', glow: 'Shade' },
  led_strip: { metal: 'Channel', glow: 'LED' },
  linear_light: { main: 'Body', glow: 'Diffuser' },
  pendant: { main: 'Shade', metal: 'Canopy', dark: 'Cord', glow: 'Diffuser' },
  step_light: { main: 'Housing', glow: 'Louver' },
}

/** The part slots a library item has, in display order. */
export function partsForItem(item: Item): Part[] {
  if (item.cabinet && ['cabinet', 'wardrobe', 'kitchen_cabinet'].includes(item.kind)) return customCabinetParts(item)
  const [w, h, d] = item.size
  return BUILDERS[item.kind as Exclude<Kind, 'model'>](w, h, d, { variant: item.variant, tilt: item.light?.tilt })
}

export function itemSlots(item: Item): { slot: string; label: string }[] {
  if (item.kind === 'model') return []
  const roles = [...new Set(partsForItem(item).map((p) => p.c))]
  const labels = item.cabinet ? { main: 'Thân và đợt', wood: 'Cánh tủ, lam, mặt ngăn kéo', glass: 'Kính', metal: 'Tay nắm, thanh treo', dark: 'Lưng cánh lam, lót nhung', light: 'Vải, đệm, khay lót', accent: 'Vách chia, đĩa xoay', mirror: 'Gương', glow: 'LED', stone: 'Mặt bếp, ốp tường', screen: 'Mặt kính thiết bị' } : PART_LABELS[item.kind] ?? {}
  return roles.map((r) => ({ slot: r, label: labels[r] ?? GENERIC_LABELS[r] }))
}

/** Color and material a role gets when it has no override. Derived from the item's main color. */
export function roleDefault(role: Role, mainHex: string, mainMat: MaterialType): ResolvedStyle {
  const mix = (a: string, b: string, t: number) => {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16)
    const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t)
    return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)
  }
  switch (role) {
    case 'main': return { color: mainHex, material: mainMat }
    case 'accent': return { color: mix(mainHex, '#ffffff', 0.12), material: mainMat }
    case 'dark': return { color: mix(mainHex, '#000000', 0.45), material: 'matte' }
    case 'light': return { color: mix(mainHex, '#ffffff', 0.5), material: 'fabric' }
    case 'wood': return { color: '#a47551', material: 'wood' }
    case 'metal': return { color: '#b8b8bc', material: 'metal' }
    case 'glass': return { color: '#bfe3ff', material: 'glass' }
    case 'green': return { color: '#3f7d3a', material: 'matte' }
    case 'screen': return { color: '#0b0d12', material: 'glossy' }
    case 'mirror': return { color: '#e8eef2', material: 'metal' }
    case 'glow': return { color: mix(mainHex, '#ffe2b0', 0.55), material: 'fabric' }
    case 'stone': return { color: '#d9d6cf', material: 'glossy' }
  }
}

/** Kinds whose parts are a different material than the role default (e.g. a stone worktop, not fabric). */
const KIND_ROLE_MATERIAL: Partial<Record<Kind, Partial<Record<Role, MaterialType>>>> = {
  kitchen_counter: { light: 'glossy' },
  picture: { main: 'matte', accent: 'matte' },
}

/** Final style of one part: override first, then the role default. */
export function partStyle(item: Item, role: Role): ResolvedStyle {
  const d = roleDefault(role, item.color, item.material)
  const km = KIND_ROLE_MATERIAL[item.kind]?.[role]
  if (km) d.material = km
  const o = item.parts?.[role]
  return { ...o, color: o?.color ?? d.color, material: o?.material ?? d.material }
}

/** three.js MeshStandardMaterial parameters for a material type. */
export function materialParams(kind: MaterialType): { roughness: number; metalness: number; transparent?: boolean; opacity?: number } {
  switch (kind) {
    case 'matte': return { roughness: 0.9, metalness: 0 }
    case 'wood': return { roughness: 0.6, metalness: 0 }
    case 'metal': return { roughness: 0.3, metalness: 1 }
    case 'fabric': return { roughness: 1, metalness: 0 }
    case 'glossy': return { roughness: 0.15, metalness: 0 }
    case 'glass': return { roughness: 0.05, metalness: 0, transparent: true, opacity: 0.3 }
  }
}
