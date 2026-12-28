/**
 * Objects for the Toyota Soc Trang layout (showroom, service center, site).
 * Each object is a list of Model mode parts (the same format as source.json), so it reopens in Model mode.
 * Units: meters. Front of an object is +z. Run with scripts/toyota-models/seed.html (see seed.ts).
 */
import type { MPart } from '../../src/modelStudio'
import type { ResolvedStyle } from '../../shared/schema'

type V = [number, number, number]
export interface ObjectDef { name: string; category: string; spaces: string[]; materials: Record<string, ResolvedStyle>; parts: MPart[] }

let seq = 0
const part = (name: string, shape: MPart['shape'], params: Record<string, number>, position: V, material: string, rotation: V = [0, 0, 0], extra: Partial<MPart> = {}): MPart =>
  ({ id: `p_${(++seq).toString(36)}${Math.random().toString(36).slice(2, 5)}`, name, shape, params, position, rotation, scale: [1, 1, 1], material, ...extra })
/** Box standing on y0, centered on x and z. */
const bx = (name: string, m: string, cx: number, y0: number, cz: number, w: number, h: number, d: number, bevel = 0) => part(name, 'box', { w, h, d, bevel }, [cx, y0 + h / 2, cz], m)
/** Box by its center, with rotation in degrees. */
const BX = (name: string, m: string, pos: V, size: V, rot: V, bevel = 0) => part(name, 'box', { w: size[0], h: size[1], d: size[2], bevel }, pos, m, rot)
/** Upright cylinder standing on y0. */
const cy = (name: string, m: string, cx: number, y0: number, cz: number, r: number, h: number, rBottom = r, seg = 28) => part(name, 'cylinder', { rTop: r, rBottom, h, segments: seg }, [cx, y0 + h / 2, cz], m)
/** Cylinder by its center, with rotation (an axle along x: rot [0,0,90]; along z: [90,0,0]). */
const CY = (name: string, m: string, pos: V, r: number, h: number, rot: V, seg = 28) => part(name, 'cylinder', { rTop: r, rBottom: r, h, segments: seg }, pos, m, rot)
const sp = (name: string, m: string, pos: V, r: number, scale: V = [1, 1, 1], seg = 24) => part(name, 'sphere', { r, segments: seg }, pos, m, [0, 0, 0], { scale })
const ring = (name: string, m: string, pos: V, R: number, tube: number, rot: V, seg = 32) => part(name, 'torus', { R, tube, segments: seg }, pos, m, rot)
/** Outline (x, y) extruded along z. rot [0,-90,0] turns it into a side view with +x at the front (+z). */
const ex = (name: string, m: string, points: [number, number][], depth: number, pos: V, rot: V, bevel = 0) => part(name, 'extrude', { depth, bevel, plane: 1 }, pos, m, rot, { points })

const S = (color: string, material: ResolvedStyle['material'], more: Partial<ResolvedStyle> = {}): ResolvedStyle => ({ color, material, ...more })

// ---------- Vehicles ----------
interface CarSpec { name: string; L: number; W: number; wheelR: number; wheelZ: number; body: [number, number][]; cabin: [number, number][]; roofY: number; roofFrom: number; roofTo: number; rail?: boolean; mirrorY: number; mirrorZ: number; lightY: number; tailY: number }
function car(c: CarSpec): ObjectDef {
  const hw = c.W / 2
  const wheelX = hw - 0.05
  const tireW = 0.24
  const parts: MPart[] = [
    bx('Underbody', 'Trim', 0, c.wheelR * 0.7, 0, c.W - 0.3, 0.12, c.L - 0.3),
    ex('Body', 'Paint', c.body, c.W, [0, 0, 0], [0, -90, 0], 0.03),
    ex('Cabin glass', 'Glass', c.cabin, c.W - 0.22, [0, 0, 0], [0, -90, 0]),
    bx('Roof', 'Paint', 0, c.roofY, (c.roofFrom + c.roofTo) / 2, c.W - 0.28, 0.05, c.roofFrom - c.roofTo, 0.01),
    bx('Grille', 'Trim', 0, c.wheelR + 0.05, c.L / 2 + 0.035, c.W * 0.55, 0.2, 0.05),
    bx('Lower intake', 'Trim', 0, c.wheelR * 0.75, c.L / 2 + 0.035, c.W * 0.75, 0.1, 0.05),
    bx('Rear bumper trim', 'Trim', 0, c.wheelR * 0.75, -c.L / 2 - 0.035, c.W * 0.8, 0.1, 0.05),
  ]
  for (const s of [-1, 1]) {
    parts.push(
      bx('Head light', 'Head light', s * (hw - 0.3), c.lightY, c.L / 2 + 0.03, 0.42, 0.1, 0.05),
      bx('Tail light', 'Tail light', s * (hw - 0.3), c.tailY, -c.L / 2 - 0.03, 0.42, 0.1, 0.05),
      bx('Mirror', 'Paint', s * (hw + 0.07), c.mirrorY, c.mirrorZ, 0.14, 0.1, 0.22, 0.02),
      bx('Pillar', 'Paint', s * (hw - 0.12), c.body[2][1], (c.roofFrom + c.roofTo) / 2 - 0.2, 0.05, c.roofY - c.body[2][1], 0.1),
    )
    if (c.rail) parts.push(bx('Roof rail', 'Trim', s * (hw - 0.3), c.roofY + 0.05, (c.roofFrom + c.roofTo) / 2, 0.04, 0.04, c.roofFrom - c.roofTo - 0.2))
    for (const z of [-c.wheelZ, c.wheelZ]) {
      parts.push(
        CY('Tire', 'Tire', [s * wheelX, c.wheelR, z], c.wheelR, tireW, [0, 0, 90]),
        CY('Rim', 'Rim', [s * (wheelX + 0.003), c.wheelR, z], c.wheelR * 0.68, tireW + 0.01, [0, 0, 90]),
        CY('Hub', 'Trim', [s * (wheelX + 0.006), c.wheelR, z], c.wheelR * 0.18, tireW + 0.012, [0, 0, 90], 16),
      )
    }
  }
  return {
    name: c.name, category: 'Vehicle', spaces: ['Showroom', 'Outdoor'],
    materials: {
      Paint: S('#14161a', 'glossy', { clearcoat: 1, roughness: 0.12 }), Glass: S('#1d2731', 'glass', { opacity: 0.6 }), Tire: S('#101112', 'matte'),
      Rim: S('#c4c7cc', 'metal'), Trim: S('#25272b', 'matte'), 'Head light': S('#fff6d8', 'glossy', { glow: 0.6 }), 'Tail light': S('#d3202a', 'glossy', { glow: 0.5 }),
    },
    parts,
  }
}
const sedan = car({
  name: 'Sedan', L: 4.7, W: 1.8, wheelR: 0.31, wheelZ: 1.45, roofY: 1.42, roofFrom: 0.45, roofTo: -0.8, mirrorY: 0.98, mirrorZ: 0.7, lightY: 0.62, tailY: 0.72,
  body: [[2.35, 0.3], [2.35, 0.66], [2.22, 0.78], [1.0, 0.9], [-1.5, 0.95], [-2.3, 0.92], [-2.35, 0.7], [-2.35, 0.3]],
  cabin: [[1.0, 0.9], [0.45, 1.42], [-0.8, 1.42], [-1.45, 0.95]],
})
const suv = car({
  name: 'SUV', L: 4.8, W: 1.86, wheelR: 0.36, wheelZ: 1.5, roofY: 1.75, roofFrom: 0.5, roofTo: -2.2, mirrorY: 1.2, mirrorZ: 0.7, lightY: 0.82, tailY: 0.95, rail: true,
  body: [[2.4, 0.4], [2.4, 0.85], [2.3, 0.98], [1.1, 1.08], [-2.3, 1.12], [-2.4, 0.98], [-2.4, 0.4]],
  cabin: [[1.1, 1.08], [0.5, 1.75], [-2.2, 1.75], [-2.3, 1.12]],
})
const platform: ObjectDef = {
  name: 'Car display platform', category: 'Showroom', spaces: ['Showroom'],
  materials: { Platform: S('#d9dbde', 'glossy'), Glow: S('#cfe6ff', 'glossy', { glow: 0.8 }), Base: S('#2a2c30', 'matte') },
  parts: [bx('Base', 'Base', 0, 0, 0, 5.4, 0.03, 2.6), bx('Glow strip', 'Glow', 0, 0.03, 0, 5.62, 0.04, 2.82, 0.015), bx('Platform', 'Platform', 0, 0.07, 0, 5.6, 0.08, 2.8, 0.02)],
}

// ---------- Showroom and service reception ----------
const reception: ObjectDef = {
  name: 'Reception counter', category: 'Showroom', spaces: ['Showroom', 'Service reception'],
  materials: { Front: S('#f1f1f0', 'matte'), Top: S('#e6e3de', 'glossy'), Accent: S('#eb0a1e', 'glossy'), Shelf: S('#8c8f94', 'matte') },
  parts: [
    bx('Front panel', 'Front', 0, 0, 0.3, 2.6, 1.0, 0.1), bx('Left side', 'Front', -1.25, 0, 0, 0.1, 1.0, 0.7), bx('Right side', 'Front', 1.25, 0, 0, 0.1, 1.0, 0.7),
    bx('Back panel', 'Front', 0, 0, -0.3, 2.6, 0.75, 0.05), bx('Counter top', 'Top', 0, 1.0, 0.02, 2.7, 0.05, 0.78, 0.01),
    bx('Work surface', 'Top', 0, 0.74, -0.08, 2.4, 0.04, 0.5), bx('Red strip', 'Accent', 0, 0.45, 0.356, 2.6, 0.06, 0.012),
    bx('Lower shelf', 'Shelf', 0, 0.2, -0.05, 2.4, 0.03, 0.5),
  ],
}
const advisor: ObjectDef = {
  name: 'Service advisor desk', category: 'Showroom', spaces: ['Service reception', 'Showroom'],
  materials: { Top: S('#f2f0ec', 'matte'), Frame: S('#3b3e43', 'metal'), Screen: S('#0b0d12', 'glossy'), Divider: S('#8e9aa8', 'fabric') },
  parts: [
    bx('Desk top', 'Top', 0, 0.72, 0, 1.4, 0.04, 0.7, 0.005), bx('Left leg panel', 'Frame', -0.66, 0, 0, 0.04, 0.72, 0.62), bx('Right leg panel', 'Frame', 0.66, 0, 0, 0.04, 0.72, 0.62),
    bx('Modesty panel', 'Frame', 0, 0.25, -0.28, 1.28, 0.45, 0.03), bx('Divider', 'Divider', 0, 0.76, -0.34, 1.4, 0.4, 0.04, 0.01),
    bx('Divider left', 'Divider', -0.68, 0.76, -0.1, 0.04, 0.4, 0.5, 0.01), bx('Monitor stand', 'Frame', 0, 0.76, -0.12, 0.2, 0.02, 0.14), bx('Monitor neck', 'Frame', 0, 0.78, -0.14, 0.04, 0.16, 0.03),
    bx('Monitor', 'Screen', 0, 0.9, -0.14, 0.56, 0.32, 0.03, 0.005), bx('Keyboard', 'Frame', 0, 0.76, 0.12, 0.4, 0.015, 0.14),
  ],
}
const brochure: ObjectDef = {
  name: 'Brochure rack', category: 'Showroom', spaces: ['Showroom', 'Service reception'],
  materials: { Frame: S('#e9e9ea', 'matte'), Accent: S('#eb0a1e', 'matte'), Paper: S('#f7f7f4', 'matte') },
  parts: [
    bx('Base', 'Frame', 0, 0, 0, 0.5, 0.05, 0.35, 0.01), bx('Back', 'Frame', 0, 0.05, -0.15, 0.5, 1.5, 0.04), bx('Header', 'Accent', 0, 1.4, -0.12, 0.5, 0.15, 0.03),
    ...[0.25, 0.55, 0.85, 1.15].flatMap((y, i) => [BX(`Pocket ${i + 1}`, 'Frame', [0, y, -0.03], [0.5, 0.02, 0.2], [-30, 0, 0]), BX(`Leaflets ${i + 1}`, 'Paper', [0, y + 0.07, -0.08], [0.42, 0.14, 0.01], [-12, 0, 0])]),
  ],
}

// ---------- Workshop ----------
const twoPostLift: ObjectDef = {
  name: 'Two-post lift', category: 'Workshop', spaces: ['Workshop'],
  materials: { Column: S('#2e5aa8', 'glossy'), Carriage: S('#f2a900', 'matte'), Steel: S('#6d7178', 'metal'), Rubber: S('#18191b', 'matte') },
  parts: [-1, 1].flatMap((s) => [
    bx('Floor plate', 'Steel', s * 1.5, 0, 0, 0.7, 0.03, 0.8), bx('Column', 'Column', s * 1.5, 0.03, -0.05, 0.3, 2.7, 0.42, 0.02), bx('Cap', 'Steel', s * 1.5, 2.73, -0.05, 0.32, 0.04, 0.44),
    bx('Carriage', 'Carriage', s * 1.34, 0.45, 0, 0.14, 0.36, 0.46), ...[-0.22, 0.22].flatMap((z) => [bx('Arm', 'Steel', s * 0.92, 0.5, z, 0.9, 0.08, 0.12, 0.01), cy('Pad', 'Rubber', s * 0.5, 0.58, z, 0.075, 0.06)]),
  ]),
}
const scissorLift: ObjectDef = {
  name: 'Scissor lift', category: 'Workshop', spaces: ['Workshop'],
  materials: { Runway: S('#f2a900', 'matte'), Steel: S('#4b4f56', 'metal'), Base: S('#2c2e32', 'matte') },
  parts: [-1, 1].flatMap((s) => [
    bx('Base rail', 'Base', s * 0.7, 0, 0, 0.5, 0.04, 1.6), bx('Runway', 'Runway', s * 0.7, 0.55, 0, 0.62, 0.1, 4.4, 0.01),
    BX('Scissor A', 'Steel', [s * 0.7, 0.3, 0], [0.1, 1.0, 0.07], [60, 0, 0]), BX('Scissor B', 'Steel', [s * 0.7, 0.3, 0], [0.1, 1.0, 0.07], [-60, 0, 0]),
    bx('Ramp', 'Runway', s * 0.7, 0.35, 2.55, 0.62, 0.05, 0.7, 0.01),
  ]),
}
const frameMachine: ObjectDef = {
  name: 'Frame straightener', category: 'Workshop', spaces: ['Workshop'],
  materials: { Rail: S('#3a3d42', 'metal'), Tower: S('#c8102e', 'glossy'), Clamp: S('#f2a900', 'matte'), Steel: S('#8a8f96', 'metal') },
  parts: [
    ...[-0.55, 0.55].map((x) => bx('Rail', 'Rail', x, 0.12, 0, 0.26, 0.2, 5.2, 0.01)),
    ...[-2.2, -1.1, 0, 1.1, 2.2].map((z) => bx('Cross member', 'Rail', 0, 0.02, z, 1.5, 0.1, 0.2)),
    bx('Tower', 'Tower', 1.05, 0.12, 0, 0.4, 1.8, 0.4, 0.02), bx('Boom', 'Tower', 0.55, 1.5, 0, 1.0, 0.14, 0.16), CY('Hydraulic ram', 'Steel', [0.6, 0.9, 0], 0.05, 1.3, [0, 0, 20]),
    ...[-1.0, 1.0].flatMap((z) => [-1, 1].map((s) => bx('Clamp', 'Clamp', s * 0.76, 0.32, z, 0.2, 0.14, 0.4))),
  ],
}
const washUnit: ObjectDef = {
  name: 'Pressure washer station', category: 'Workshop', spaces: ['Workshop', 'Outdoor'],
  materials: { Body: S('#1f5fae', 'glossy'), Steel: S('#b3b7bd', 'metal'), Hose: S('#e8b40f', 'matte'), Dark: S('#1b1c1f', 'matte') },
  parts: [
    bx('Cabinet', 'Body', 0, 0, -0.05, 0.6, 1.3, 0.3, 0.03), bx('Foot', 'Dark', 0, 0, -0.05, 0.64, 0.05, 0.34), ring('Hose reel', 'Hose', [0, 0.85, 0.15], 0.17, 0.035, [0, 0, 0]),
    CY('Hub', 'Steel', [0, 0.85, 0.12], 0.05, 0.1, [90, 0, 0], 16), CY('Gun', 'Dark', [0.22, 0.45, 0.14], 0.025, 0.3, [0, 0, 90], 16), bx('Gun handle', 'Dark', 0.3, 0.3, 0.14, 0.04, 0.16, 0.04),
    cy('Lance', 'Steel', -0.22, 0.2, 0.16, 0.012, 0.6, 0.012, 12), bx('Control panel', 'Dark', 0, 1.08, 0.11, 0.4, 0.14, 0.03),
  ],
}
const sprayBooth: ObjectDef = {
  name: 'Spray booth', category: 'Workshop', spaces: ['Workshop'],
  materials: { Panel: S('#eef0f2', 'matte'), Frame: S('#8d939b', 'metal'), Glass: S('#a9c7e0', 'glass'), Light: S('#ffffff', 'glossy', { glow: 0.8 }), Floor: S('#3a3d42', 'metal') },
  parts: [
    bx('Floor grating', 'Floor', 0, 0, 0, 3.6, 0.04, 6.8),
    ...[-1, 1].flatMap((s) => [
      bx('Lower wall', 'Panel', s * 2.2, 0, 0, 0.12, 1.0, 7.0), bx('Window', 'Glass', s * 2.2, 1.0, 0, 0.06, 1.2, 6.4), bx('Upper wall', 'Panel', s * 2.2, 2.2, 0, 0.12, 0.8, 7.0),
      ...[-3.4, -1.15, 1.15, 3.4].map((z) => bx('Column', 'Frame', s * 2.2, 0, z, 0.2, 3.0, 0.2)),
      bx('Roof light', 'Light', s * 1.1, 2.94, 0, 0.5, 0.04, 6.0),
    ]),
    bx('Roof', 'Panel', 0, 3.0, 0, 4.6, 0.25, 7.0), ...[-3.45, 3.45].map((z) => bx('Door header', 'Frame', 0, 2.7, z, 4.4, 0.3, 0.2)),
  ],
}
const balancer: ObjectDef = {
  name: 'Wheel balancer', category: 'Workshop', spaces: ['Workshop'],
  materials: { Body: S('#d8dce1', 'glossy'), Dark: S('#232529', 'matte'), Steel: S('#9ea3aa', 'metal'), Screen: S('#0b0d12', 'glossy'), Accent: S('#eb0a1e', 'matte') },
  parts: [
    bx('Cabinet', 'Body', 0, 0, -0.05, 0.62, 0.95, 0.55, 0.03), bx('Red band', 'Accent', 0, 0.5, 0.226, 0.62, 0.05, 0.01), bx('Shaft housing', 'Dark', 0, 0.78, 0.25, 0.3, 0.2, 0.3, 0.02),
    CY('Shaft', 'Steel', [0, 0.88, 0.55], 0.03, 0.4, [90, 0, 0], 16), part('Wheel guard', 'tube', { r: 0.4, thickness: 0.015, h: 0.18, segments: 36 }, [0, 1.22, 0.1], 'Body', [90, 0, 0]),
    bx('Display', 'Screen', 0, 0.97, -0.28, 0.4, 0.3, 0.04, 0.005), bx('Display neck', 'Dark', 0, 0.95, -0.27, 0.06, 0.1, 0.04),
  ],
}
const tireChanger: ObjectDef = {
  name: 'Tire changer', category: 'Workshop', spaces: ['Workshop'],
  materials: { Body: S('#2b3a4d', 'glossy'), Steel: S('#b0b5bc', 'metal'), Dark: S('#1c1d20', 'matte'), Accent: S('#f2a900', 'matte') },
  parts: [
    bx('Base', 'Body', 0, 0, 0, 0.95, 0.32, 0.85, 0.03), cy('Turntable', 'Steel', 0, 0.32, 0.05, 0.38, 0.05), cy('Hub', 'Dark', 0, 0.37, 0.05, 0.07, 0.06),
    ...[0, 90, 180, 270].map((a) => BX('Jaw', 'Accent', [Math.sin((a * Math.PI) / 180) * 0.3, 0.42, 0.05 + Math.cos((a * Math.PI) / 180) * 0.3], [0.1, 0.06, 0.1], [0, a, 0])),
    bx('Column', 'Body', 0.5, 0.32, -0.25, 0.16, 1.25, 0.16, 0.02), bx('Arm', 'Body', 0.3, 1.4, -0.25, 0.7, 0.1, 0.12), cy('Tool head', 'Steel', 0.02, 1.0, -0.25, 0.03, 0.4), bx('Pedal', 'Dark', -0.3, 0.02, 0.5, 0.3, 0.05, 0.12),
  ],
}
const toolCabinet: ObjectDef = {
  name: 'Roller tool cabinet', category: 'Workshop', spaces: ['Workshop'],
  materials: { Body: S('#c8102e', 'glossy'), Top: S('#8f949b', 'metal'), Handle: S('#d5d8dc', 'metal'), Gap: S('#1c1d20', 'matte') },
  parts: [
    bx('Body', 'Body', 0, 0.1, 0, 0.72, 0.8, 0.46, 0.01), bx('Worktop', 'Top', 0, 0.9, 0, 0.78, 0.04, 0.52, 0.005),
    ...[0, 1, 2, 3, 4, 5].flatMap((i) => [bx('Drawer gap', 'Gap', 0, 0.18 + i * 0.12, 0.231, 0.68, 0.006, 0.01), bx('Handle', 'Handle', 0, 0.23 + i * 0.12, 0.25, 0.4, 0.015, 0.02)]),
    ...[[-0.3, -0.18], [0.3, -0.18], [-0.3, 0.18], [0.3, 0.18]].map(([x, z]) => cy('Caster', 'Gap', x, 0, z, 0.05, 0.1)),
  ],
}
const workbench: ObjectDef = {
  name: 'Workbench', category: 'Workshop', spaces: ['Workshop'],
  materials: { Top: S('#a47551', 'wood'), Frame: S('#3b3e43', 'metal'), Board: S('#c9ccd1', 'metal'), Vise: S('#2e5aa8', 'glossy') },
  parts: [
    bx('Top', 'Top', 0, 0.84, 0, 1.8, 0.05, 0.75, 0.005), bx('Lower shelf', 'Top', 0, 0.2, 0, 1.7, 0.03, 0.65),
    ...[[-0.85, -0.33], [0.85, -0.33], [-0.85, 0.33], [0.85, 0.33]].map(([x, z]) => bx('Leg', 'Frame', x, 0, z, 0.06, 0.84, 0.06)),
    bx('Pegboard', 'Board', 0, 1.0, -0.36, 1.8, 0.8, 0.03), bx('Vise', 'Vise', 0.65, 0.89, 0.2, 0.16, 0.12, 0.2, 0.01), bx('Vise jaw', 'Frame', 0.65, 0.89, 0.34, 0.16, 0.1, 0.06),
  ],
}
const compressor: ObjectDef = {
  name: 'Air compressor', category: 'Workshop', spaces: ['Workshop'],
  materials: { Tank: S('#1e6f9a', 'glossy'), Steel: S('#a8adb4', 'metal'), Dark: S('#232529', 'matte'), Motor: S('#c8102e', 'glossy') },
  parts: [
    CY('Tank', 'Tank', [0, 0.68, 0], 0.3, 1.3, [0, 0, 90], 36), sp('Tank cap L', 'Tank', [-0.65, 0.68, 0], 0.3, [0.25, 1, 1]), sp('Tank cap R', 'Tank', [0.65, 0.68, 0], 0.3, [0.25, 1, 1]),
    ...[-0.5, 0.5].flatMap((x) => [bx('Foot', 'Dark', x, 0, 0, 0.12, 0.4, 0.5), bx('Foot rail', 'Dark', x, 0.38, 0, 0.1, 0.04, 0.5)]),
    CY('Motor', 'Motor', [-0.1, 1.15, 0], 0.15, 0.4, [0, 0, 90]), bx('Pump head', 'Dark', 0.22, 1.0, 0, 0.26, 0.28, 0.26, 0.02), sp('Gauge', 'Steel', [0.6, 1.0, 0.1], 0.06),
    cy('Outlet', 'Steel', 0.62, 0.95, -0.1, 0.02, 0.15),
  ],
}
// ---------- Parts and storage ----------
const partsRack: ObjectDef = {
  name: 'Parts rack', category: 'Parts & storage', spaces: ['Parts warehouse'],
  materials: { Upright: S('#1f4e9c', 'matte'), Beam: S('#f08a00', 'matte'), Deck: S('#b9bdc2', 'metal'), Carton: S('#b98d5d', 'matte'), Tote: S('#2f6fb3', 'matte') },
  parts: [
    ...[-1.35, 0, 1.35].flatMap((x) => [-0.4, 0.4].map((z) => bx('Upright', 'Upright', x, 0, z, 0.07, 2.4, 0.07))),
    ...[0.3, 0.9, 1.5, 2.1].flatMap((y, i) => [
      bx('Beam', 'Beam', 0, y, -0.4, 2.7, 0.1, 0.05), bx('Beam', 'Beam', 0, y, 0.4, 2.7, 0.1, 0.05), bx('Deck', 'Deck', 0, y + 0.1, 0, 2.64, 0.025, 0.8),
      ...[-0.95, -0.15, 0.7].map((x, j) => bx(i % 2 ? 'Tote' : 'Carton', i % 2 ? 'Tote' : 'Carton', x + (j % 2) * 0.05, y + 0.125, 0, 0.6 + (j % 2) * 0.12, 0.3 + ((i + j) % 3) * 0.06, 0.55, 0.01)),
    ]),
  ],
}
const drum: ObjectDef = {
  name: 'Oil drum', category: 'Parts & storage', spaces: ['Parts warehouse', 'Workshop'],
  materials: { Drum: S('#1d5fb3', 'glossy'), Steel: S('#9a9fa6', 'metal'), Cap: S('#e8b40f', 'matte') },
  parts: [
    cy('Drum', 'Drum', 0, 0, 0, 0.29, 0.88, 0.29, 40), ...[0.1, 0.44, 0.78].map((y) => ring('Rib', 'Drum', [0, y, 0], 0.292, 0.012, [90, 0, 0], 40)),
    cy('Rim', 'Steel', 0, 0.88, 0, 0.3, 0.02), cy('Bung', 'Cap', 0.12, 0.9, 0.08, 0.025, 0.02, 0.025, 16), cy('Bung', 'Steel', -0.1, 0.9, -0.08, 0.02, 0.02, 0.02, 16),
  ],
}
// ---------- Facility ----------
const electricalPanel: ObjectDef = {
  name: 'Electrical cabinet', category: 'Facility', spaces: ['Workshop', 'Outdoor'],
  materials: { Body: S('#a9b1ba', 'metal'), Gap: S('#202226', 'matte'), Warn: S('#f2c200', 'matte'), Handle: S('#d5d8dc', 'metal') },
  parts: [
    bx('Cabinet', 'Body', 0, 0.05, 0, 0.8, 1.95, 0.4, 0.01), bx('Plinth', 'Gap', 0, 0, 0, 0.84, 0.05, 0.44), bx('Door gap', 'Gap', 0, 0.1, 0.201, 0.006, 1.85, 0.01),
    bx('Vent', 'Gap', -0.2, 1.5, 0.202, 0.28, 0.2, 0.01), bx('Vent', 'Gap', 0.2, 1.5, 0.202, 0.28, 0.2, 0.01), bx('Handle', 'Handle', 0.05, 0.95, 0.215, 0.025, 0.14, 0.025), bx('Warning plate', 'Warn', -0.2, 1.1, 0.202, 0.14, 0.14, 0.008),
  ],
}
const firePump: ObjectDef = {
  name: 'Fire pump set', category: 'Facility', spaces: ['Workshop', 'Outdoor'],
  materials: { Red: S('#c1121f', 'glossy'), Steel: S('#a8adb4', 'metal'), Dark: S('#232529', 'matte'), Gauge: S('#f1f1f0', 'glossy') },
  parts: [
    bx('Skid', 'Dark', 0, 0, 0, 1.9, 0.1, 0.7, 0.01), CY('Motor', 'Red', [-0.45, 0.42, 0], 0.27, 0.85, [0, 0, 90], 36), bx('Motor foot', 'Dark', -0.45, 0.1, 0, 0.6, 0.1, 0.4),
    CY('Coupling', 'Steel', [0.1, 0.42, 0], 0.08, 0.2, [0, 0, 90], 20), sp('Pump casing', 'Red', [0.5, 0.42, 0], 0.26, [1.2, 1, 1]),
    cy('Outlet', 'Steel', 0.55, 0.6, 0, 0.07, 0.6), cy('Flange', 'Steel', 0.55, 1.15, 0, 0.12, 0.04), CY('Inlet', 'Steel', [0.9, 0.42, 0], 0.09, 0.2, [0, 0, 90], 20), sp('Gauge', 'Gauge', [0.2, 0.85, 0.2], 0.06),
  ],
}
const wasteBin: ObjectDef = {
  name: 'Waste container', category: 'Facility', spaces: ['Outdoor', 'Workshop'],
  materials: { Body: S('#2f6b3e', 'glossy'), Rim: S('#25272b', 'matte'), Lid: S('#1f4a2b', 'matte') },
  parts: [
    ex('Body', 'Body', [[-0.6, 0.12], [0.6, 0.12], [0.72, 1.0], [-0.72, 1.0]], 1.2, [0, 0, 0], [0, 0, 0]),
    bx('Rim', 'Rim', 0, 1.0, 0, 1.5, 0.05, 1.28), ...[-0.5, 0.5].flatMap((x) => [-0.5, 0.5].map((z) => cy('Caster', 'Rim', x, 0, z, 0.06, 0.12))),
  ],
}
const guardBooth: ObjectDef = {
  name: 'Guard booth', category: 'Facility', spaces: ['Outdoor'],
  materials: { Wall: S('#e9ebee', 'matte'), Glass: S('#9ec1dc', 'glass'), Frame: S('#3b3e43', 'metal'), Roof: S('#c8102e', 'glossy'), Floor: S('#8f9399', 'matte') },
  parts: [
    bx('Floor', 'Floor', 0, 0, 0, 1.6, 0.15, 1.6), ...[[0, 0.78], [0, -0.78]].map(([x, z]) => bx('Lower wall', 'Wall', x, 0.15, z, 1.6, 0.85, 0.04)), ...[-0.78, 0.78].map((x) => bx('Lower wall', 'Wall', x, 0.15, 0, 0.04, 0.85, 1.52)),
    ...[[0, 0.78], [0, -0.78]].map(([x, z]) => bx('Window', 'Glass', x, 1.0, z, 1.5, 1.2, 0.03)), ...[-0.78, 0.78].map((x) => bx('Window', 'Glass', x, 1.0, 0, 0.03, 1.2, 1.5)),
    ...[-0.78, 0.78].flatMap((x) => [-0.78, 0.78].map((z) => bx('Post', 'Frame', x, 0.15, z, 0.07, 2.25, 0.07))), bx('Roof', 'Roof', 0, 2.4, 0, 1.9, 0.1, 1.9, 0.02), bx('Roof cap', 'Frame', 0, 2.5, 0, 1.4, 0.04, 1.4),
  ],
}
const barrier: ObjectDef = {
  name: 'Barrier gate', category: 'Facility', spaces: ['Outdoor'],
  materials: { Housing: S('#f2c200', 'glossy'), Red: S('#d3202a', 'matte'), White: S('#f4f4f2', 'matte'), Dark: S('#232529', 'matte') },
  parts: [
    bx('Housing', 'Housing', 0, 0, 0, 0.32, 1.0, 0.3, 0.02), bx('Cap', 'Dark', 0, 1.0, 0, 0.34, 0.04, 0.32), bx('Boom hinge', 'Dark', 0.2, 0.9, 0, 0.1, 0.1, 0.1),
    ...Array.from({ length: 7 }, (_, i) => bx('Boom', i % 2 ? 'White' : 'Red', 0.25 + 0.5 * i + 0.25, 0.9, 0, 0.5, 0.08, 0.06)),
  ],
}
const wheelStop: ObjectDef = {
  name: 'Wheel stop', category: 'Facility', spaces: ['Outdoor'],
  materials: { Concrete: S('#9a9d9f', 'matte'), Stripe: S('#f2c200', 'matte') },
  parts: [bx('Block', 'Concrete', 0, 0, 0, 0.9, 0.12, 0.16, 0.03), bx('Stripe', 'Stripe', -0.3, 0.1, 0, 0.12, 0.025, 0.14), bx('Stripe', 'Stripe', 0.3, 0.1, 0, 0.12, 0.025, 0.14)],
}

export const AUTOMOBILE_OBJECTS: ObjectDef[] = [
  sedan, suv, platform, reception, advisor, brochure, twoPostLift, scissorLift, frameMachine, washUnit, sprayBooth, balancer, tireChanger, toolCabinet, workbench, compressor,
  partsRack, drum, electricalPanel, firePump, wasteBin, guardBooth, barrier, wheelStop,
]

// ---------- General objects missing from the basic collection ----------
const toilet: ObjectDef = {
  name: 'Toilet', category: 'Bathroom', spaces: ['Bathroom'],
  materials: { Ceramic: S('#f6f7f8', 'glossy'), Button: S('#c9ccd1', 'metal') },
  parts: [
    bx('Pedestal', 'Ceramic', 0, 0, -0.02, 0.26, 0.32, 0.4, 0.04), sp('Bowl', 'Ceramic', [0, 0.38, 0.1], 0.2, [1, 0.55, 1.5]), part('Seat', 'cylinder', { rTop: 0.2, rBottom: 0.2, h: 0.03, segments: 32 }, [0, 0.47, 0.1], 'Ceramic', [0, 0, 0], { scale: [1, 1, 1.4] }),
    bx('Tank', 'Ceramic', 0, 0.3, -0.25, 0.38, 0.45, 0.17, 0.03), cy('Button', 'Button', 0, 0.75, -0.25, 0.03, 0.02),
  ],
}
const basin: ObjectDef = {
  name: 'Wash basin', category: 'Bathroom', spaces: ['Bathroom'],
  materials: { Ceramic: S('#f6f7f8', 'glossy'), Chrome: S('#cfd3d8', 'metal'), Inner: S('#e3e6e8', 'glossy') },
  parts: [
    cy('Pedestal', 'Ceramic', 0, 0, -0.04, 0.07, 0.78, 0.09), bx('Bowl', 'Ceramic', 0, 0.78, 0, 0.55, 0.12, 0.42, 0.05), bx('Dish', 'Inner', 0, 0.9, 0.02, 0.4, 0.005, 0.28, 0.002),
    cy('Faucet', 'Chrome', 0, 0.9, -0.15, 0.015, 0.16), bx('Spout', 'Chrome', 0, 1.04, -0.09, 0.025, 0.025, 0.13), bx('Handle', 'Chrome', 0, 1.04, -0.17, 0.1, 0.02, 0.02),
  ],
}
const urinal: ObjectDef = {
  name: 'Urinal', category: 'Bathroom', spaces: ['Bathroom'],
  materials: { Ceramic: S('#f6f7f8', 'glossy'), Chrome: S('#cfd3d8', 'metal') },
  parts: [
    bx('Body', 'Ceramic', 0, 0, 0, 0.4, 1.0, 0.3, 0.12), bx('Lip', 'Ceramic', 0, 0.35, 0.12, 0.36, 0.2, 0.1, 0.05), bx('Flush pipe', 'Chrome', 0, 1.0, -0.05, 0.04, 0.2, 0.04), bx('Drain', 'Chrome', 0, 0.2, 0.17, 0.12, 0.02, 0.02),
  ],
}
const lockers: ObjectDef = {
  name: 'Locker bank', category: 'Storage', spaces: ['Office'],
  materials: { Door: S('#6f8aa6', 'metal'), Vent: S('#1f2226', 'matte'), Handle: S('#d5d8dc', 'metal'), Plinth: S('#2c2e32', 'matte') },
  parts: [
    bx('Plinth', 'Plinth', 0, 0, 0, 1.2, 0.1, 0.46),
    ...[-0.4, 0, 0.4].flatMap((x) => [0, 1].flatMap((t) => [
      bx('Door', 'Door', x, 0.1 + t * 0.9, 0, 0.395, 0.88, 0.46, 0.005), bx('Vent', 'Vent', x, 0.78 + t * 0.9, 0.232, 0.28, 0.012, 0.01), bx('Vent', 'Vent', x, 0.74 + t * 0.9, 0.232, 0.28, 0.012, 0.01), bx('Handle', 'Handle', x + 0.12, 0.45 + t * 0.9, 0.24, 0.025, 0.12, 0.02),
    ])),
  ],
}
const bench: ObjectDef = {
  name: 'Canteen bench', category: 'Seating', spaces: ['Office', 'Kitchen & dining'],
  materials: { Seat: S('#a47551', 'wood'), Frame: S('#3b3e43', 'metal') },
  parts: [
    bx('Seat', 'Seat', 0, 0.42, 0, 1.5, 0.04, 0.32, 0.005), ...[-0.65, 0.65].flatMap((x) => [bx('Leg', 'Frame', x, 0, -0.12, 0.04, 0.42, 0.04), bx('Leg', 'Frame', x, 0, 0.12, 0.04, 0.42, 0.04), bx('Brace', 'Frame', x, 0.15, 0, 0.03, 0.03, 0.26)]),
  ],
}
export const BASIC_OBJECTS: ObjectDef[] = [toilet, basin, urinal, lockers, bench]

// ---------- Landscape ----------
const OUT = ['Outdoor']
const bark = S('#6b4f3a', 'wood'), leaf = S('#3f7d3a', 'matte'), leaf2 = S('#4f9446', 'matte'), steel = S('#6e747b', 'metal')
const shadeTree: ObjectDef = {
  name: 'Shade tree', category: 'Trees & plants', spaces: [...OUT, 'Parking lot'],
  materials: { Bark: bark, Leaves: leaf, 'Leaves light': leaf2 },
  parts: [
    cy('Trunk', 'Bark', 0, 0, 0, 0.14, 3.2, 0.2, 14), sp('Canopy', 'Leaves', [0, 5.0, 0], 2.3, [1, 0.8, 1]),
    sp('Canopy side', 'Leaves light', [1.5, 4.4, 0.5], 1.5, [1, 0.8, 1]), sp('Canopy side', 'Leaves light', [-1.4, 4.5, -0.6], 1.6, [1, 0.8, 1]), sp('Canopy top', 'Leaves', [0.1, 6.0, 0.1], 1.4),
  ],
}
const roundTree: ObjectDef = {
  name: 'Round tree', category: 'Trees & plants', spaces: [...OUT, 'Entrance'],
  materials: { Bark: bark, Leaves: leaf2 },
  parts: [cy('Trunk', 'Bark', 0, 0, 0, 0.07, 1.6, 0.09, 12), sp('Canopy', 'Leaves', [0, 2.6, 0], 1.1)],
}
const palm: ObjectDef = {
  name: 'Palm tree', category: 'Trees & plants', spaces: [...OUT, 'Entrance'],
  materials: { Trunk: S('#b9ae9b', 'matte'), Fronds: S('#3d7a3c', 'matte'), Crown: S('#5b8a3a', 'matte') },
  parts: [
    cy('Trunk', 'Trunk', 0, 0, 0, 0.18, 6.4, 0.28, 16), cy('Crown shaft', 'Crown', 0, 6.4, 0, 0.17, 0.6, 0.17, 12),
    ...Array.from({ length: 8 }, (_, k) => {
      const a = (k * 45 * Math.PI) / 180
      return part('Frond', 'sphere', { r: 1, segments: 12 }, [Math.sin(a) * 1.15, 6.8 - (k % 2) * 0.1, Math.cos(a) * 1.15], 'Fronds', [0, k * 45, 0], { scale: [0.32, 0.06, 1.35] })
    }),
    ...Array.from({ length: 8 }, (_, k) => {
      const a = ((k * 45 + 22.5) * Math.PI) / 180
      return part('Frond low', 'sphere', { r: 1, segments: 12 }, [Math.sin(a) * 1.3, 6.45, Math.cos(a) * 1.3], 'Fronds', [0, k * 45 + 22.5, 0], { scale: [0.28, 0.06, 1.25] })
    }),
  ],
}
const shrub: ObjectDef = {
  name: 'Shrub', category: 'Trees & plants', spaces: OUT,
  materials: { Leaves: leaf, 'Leaves light': leaf2, Flowers: S('#e8508a', 'matte') },
  parts: [
    sp('Mass', 'Leaves', [0, 0.45, 0], 0.5, [1.1, 0.9, 1.1]), sp('Mass', 'Leaves light', [0.4, 0.32, 0.2], 0.38), sp('Mass', 'Leaves', [-0.38, 0.3, -0.2], 0.4),
    ...[[0.2, 0.85, 0.2], [-0.25, 0.75, 0.25], [0.05, 0.9, -0.3], [-0.4, 0.55, -0.25], [0.45, 0.6, -0.1]].map(([x, y, z]) => sp('Flower', 'Flowers', [x, y, z] as V, 0.07, [1, 1, 1], 10)),
  ],
}
const hedge: ObjectDef = {
  name: 'Hedge', category: 'Trees & plants', spaces: OUT,
  materials: { Leaves: S('#356b33', 'matte') },
  parts: [bx('Hedge', 'Leaves', 0, 0, 0, 2.0, 1.1, 0.7, 0.12)],
}
const planter: ObjectDef = {
  name: 'Planter box', category: 'Trees & plants', spaces: [...OUT, 'Entrance'],
  materials: { Concrete: S('#b4b7ba', 'matte'), Soil: S('#4a3a2c', 'matte'), Leaves: leaf, Flowers: S('#f2b632', 'matte') },
  parts: [
    bx('Box', 'Concrete', 0, 0, 0, 1.2, 0.5, 0.6, 0.02), bx('Soil', 'Soil', 0, 0.46, 0, 1.1, 0.06, 0.5),
    sp('Shrub', 'Leaves', [-0.3, 0.75, 0], 0.28, [1, 0.9, 1]), sp('Shrub', 'Leaves', [0.05, 0.8, 0.05], 0.32), sp('Shrub', 'Leaves', [0.38, 0.72, -0.05], 0.26),
    ...[[-0.3, 1.0, 0.1], [0.1, 1.08, 0], [0.4, 0.95, 0.05]].map(([x, y, z]) => sp('Flower', 'Flowers', [x, y, z] as V, 0.06, [1, 1, 1], 10)),
  ],
}
const parkBench: ObjectDef = {
  name: 'Park bench', category: 'Street furniture', spaces: [...OUT, 'Entrance'],
  materials: { Wood: S('#a47551', 'wood'), Steel: S('#3b3e43', 'metal') },
  parts: [
    ...[0, 1, 2].map((i) => bx('Seat slat', 'Wood', 0, 0.42, -0.1 + i * 0.12, 1.8, 0.04, 0.1)),
    ...[0, 1].map((i) => BX('Back slat', 'Wood', [0, 0.72 + i * 0.14, -0.27], [1.8, 0.1, 0.03], [-12, 0, 0])),
    ...[-0.8, 0.8].flatMap((x) => [bx('Leg', 'Steel', x, 0, 0.05, 0.05, 0.42, 0.4), BX('Back post', 'Steel', [x, 0.65, -0.24], [0.05, 0.5, 0.04], [-12, 0, 0]), bx('Arm', 'Steel', x, 0.62, 0.05, 0.05, 0.04, 0.34)]),
  ],
}
const trashBin: ObjectDef = {
  name: 'Trash bin', category: 'Street furniture', spaces: [...OUT, 'Entrance'],
  materials: { Body: S('#3d4a3f', 'metal'), Lid: S('#25272b', 'matte'), Band: S('#c8102e', 'matte') },
  parts: [cy('Body', 'Body', 0, 0, 0, 0.26, 0.85, 0.24, 24), cy('Band', 'Band', 0, 0.55, 0, 0.255, 0.06, 0.255, 24), cy('Lid', 'Lid', 0, 0.85, 0, 0.27, 0.06, 0.27, 24), cy('Opening', 'Body', 0, 0.91, 0, 0.08, 0.03, 0.08, 16)],
}
const bollard: ObjectDef = {
  name: 'Bollard', category: 'Street furniture', spaces: [...OUT, 'Entrance', 'Parking lot'],
  materials: { Steel: S('#b7bcc2', 'metal'), Band: S('#f2c200', 'matte') },
  parts: [cy('Post', 'Steel', 0, 0, 0, 0.075, 0.9, 0.075, 20), sp('Cap', 'Steel', [0, 0.9, 0], 0.075, [1, 0.6, 1], 16), cy('Band', 'Band', 0, 0.6, 0, 0.078, 0.1, 0.078, 20)],
}
const motoShelter: ObjectDef = {
  name: 'Motorbike shelter', category: 'Street furniture', spaces: [...OUT, 'Parking lot'],
  materials: { Roof: S('#5f7f9b', 'metal'), Post: S('#3b3e43', 'metal'), Rail: S('#8f949b', 'metal') },
  parts: [
    ...[-2.3, 2.3].flatMap((x) => [-1.0, 1.0].map((z) => bx('Post', 'Post', x, 0, z, 0.1, 2.4, 0.1))),
    bx('Roof', 'Roof', 0, 2.4, 0, 5.0, 0.08, 2.5, 0.01), bx('Beam', 'Post', 0, 2.3, 0, 5.0, 0.1, 0.08),
    ...[-1.8, -0.6, 0.6, 1.8].map((x) => bx('Stand rail', 'Rail', x, 0, 0, 0.05, 0.12, 1.9)),
  ],
}
const flagpole: ObjectDef = {
  name: 'Flagpole', category: 'Street furniture', spaces: [...OUT, 'Entrance'],
  materials: { Pole: S('#d5d8dc', 'metal'), Flag: S('#eb0a1e', 'matte'), Base: S('#6e747b', 'metal') },
  parts: [cy('Base', 'Base', 0, 0, 0, 0.16, 0.2, 0.2, 20), cy('Pole', 'Pole', 0, 0.2, 0, 0.05, 7.8, 0.07, 16), sp('Finial', 'Pole', [0, 8.05, 0], 0.08), bx('Flag', 'Flag', 0.78, 6.4, 0, 1.5, 1.0, 0.015)],
}
const streetLight: ObjectDef = {
  name: 'Street light', category: 'Site lighting', spaces: [...OUT, 'Entrance'],
  materials: { Pole: steel, Lamp: S('#fff3d0', 'glossy', { glow: 0.9 }), Base: S('#4b4f56', 'metal') },
  parts: [cy('Base', 'Base', 0, 0, 0, 0.18, 0.4, 0.2, 16), cy('Pole', 'Pole', 0, 0.4, 0, 0.06, 6.6, 0.09, 16), bx('Arm', 'Pole', 0.6, 6.9, 0, 1.3, 0.08, 0.1), bx('Lamp head', 'Pole', 1.15, 6.82, 0, 0.55, 0.1, 0.25, 0.03), bx('Lamp', 'Lamp', 1.15, 6.76, 0, 0.45, 0.04, 0.18)],
}
const parkingLight: ObjectDef = {
  name: 'Parking light', category: 'Site lighting', spaces: ['Parking lot', 'Outdoor'],
  materials: { Pole: steel, Lamp: S('#fff3d0', 'glossy', { glow: 0.9 }), Base: S('#4b4f56', 'metal') },
  parts: [
    cy('Base', 'Base', 0, 0, 0, 0.2, 0.5, 0.22, 16), cy('Pole', 'Pole', 0, 0.5, 0, 0.07, 7.5, 0.1, 16), bx('Cross arm', 'Pole', 0, 8.0, 0, 2.4, 0.08, 0.1),
    ...[-1, 1].flatMap((s) => [bx('Lamp head', 'Pole', s * 1.1, 7.92, 0, 0.6, 0.1, 0.28, 0.03), bx('Lamp', 'Lamp', s * 1.1, 7.86, 0, 0.5, 0.04, 0.2)]),
  ],
}
const bollardLight: ObjectDef = {
  name: 'Bollard light', category: 'Site lighting', spaces: [...OUT, 'Entrance'],
  materials: { Body: S('#4b4f56', 'metal'), Lens: S('#fff3d0', 'glossy', { glow: 0.8 }) },
  parts: [cy('Body', 'Body', 0, 0, 0, 0.09, 0.8, 0.09, 20), cy('Lens', 'Lens', 0, 0.55, 0, 0.092, 0.12, 0.092, 20), cy('Cap', 'Body', 0, 0.8, 0, 0.1, 0.03, 0.1, 20)],
}
const pylonSign: ObjectDef = {
  name: 'Pylon sign', category: 'Signage', spaces: ['Entrance', 'Outdoor'],
  materials: { Pillar: S('#e8e9ea', 'metal'), Face: S('#ffffff', 'glossy', { glow: 0.55 }), Red: S('#eb0a1e', 'glossy'), Base: S('#4b4f56', 'matte'), Steel: S('#6e747b', 'metal') },
  parts: [
    bx('Base', 'Base', 0, 0, 0, 1.6, 0.4, 0.8, 0.02), bx('Pillar', 'Pillar', 0, 0.4, 0, 0.9, 6.4, 0.4, 0.03), bx('Sign box', 'Pillar', 0, 6.8, 0, 2.8, 2.6, 0.5, 0.04),
    bx('Sign face', 'Face', 0, 6.95, 0.26, 2.5, 2.3, 0.02), bx('Brand strip', 'Red', 0, 6.95, 0.275, 2.5, 0.5, 0.012),
    part('Logo outer', 'torus', { R: 0.55, tube: 0.05, segments: 40 }, [0, 8.0, 0.285], 'Red', [0, 0, 0], { scale: [1.5, 1, 0.4] }),
    part('Logo inner', 'torus', { R: 0.3, tube: 0.04, segments: 32 }, [0, 8.0, 0.285], 'Red', [0, 0, 0], { scale: [0.9, 1.6, 0.4] }),
    part('Logo bar', 'torus', { R: 0.3, tube: 0.04, segments: 32 }, [0, 8.0, 0.285], 'Red', [0, 0, 0], { scale: [1.7, 0.55, 0.4] }),
    bx('Pillar band', 'Red', 0, 1.5, 0.205, 0.9, 0.12, 0.01),
  ],
}
const parkingSign: ObjectDef = {
  name: 'Parking sign', category: 'Signage', spaces: ['Parking lot', 'Entrance'],
  materials: { Pole: steel, Blue: S('#1c5fb4', 'matte'), White: S('#f4f4f2', 'matte') },
  parts: [cy('Pole', 'Pole', 0, 0, 0, 0.03, 2.3, 0.03, 12), bx('Panel', 'Blue', 0, 1.7, 0.03, 0.6, 0.6, 0.03, 0.02), bx('P stem', 'White', -0.07, 1.82, 0.05, 0.08, 0.36, 0.01), bx('P bowl', 'White', 0.03, 2.0, 0.05, 0.2, 0.16, 0.01, 0.03)],
}
function fenceParts(len: number, h: number, picket: number): MPart[] {
  const n = Math.round(len / picket)
  return [
    ...[-1, 0, 1].map((k) => bx('Post', 'Frame', (k * len) / 2 - (k === 1 ? 0.03 : k === -1 ? -0.03 : 0), 0, 0, 0.06, h + 0.1, 0.06)),
    bx('Top rail', 'Frame', 0, h - 0.05, 0, len, 0.05, 0.04), bx('Bottom rail', 'Frame', 0, 0.12, 0, len, 0.05, 0.04),
    ...Array.from({ length: n }, (_, i) => bx('Picket', 'Panel', -len / 2 + picket / 2 + i * picket, 0.05, 0, 0.025, h - 0.05, 0.025)),
  ]
}
const fence: ObjectDef = {
  name: 'Fence panel', category: 'Fencing', spaces: OUT,
  materials: { Frame: S('#2a2c30', 'metal'), Panel: S('#3b3e43', 'metal') },
  parts: fenceParts(5, 1.8, 0.2),
}
const gate: ObjectDef = {
  name: 'Sliding gate', category: 'Fencing', spaces: ['Entrance', 'Outdoor'],
  materials: { Frame: S('#2a2c30', 'metal'), Panel: S('#3b3e43', 'metal'), Rail: S('#8f949b', 'metal') },
  parts: [...fenceParts(6, 1.8, 0.16), bx('Track', 'Rail', 0, 0, 0, 6.4, 0.04, 0.1), bx('Diagonal', 'Frame', 0, 0.9, 0.0, 0.03, 0.03, 0.03), cy('Wheel', 'Rail', -2.4, 0, 0.1, 0.07, 0.06), cy('Wheel', 'Rail', 2.4, 0, 0.1, 0.07, 0.06)],
}
export const LANDSCAPE_OBJECTS: ObjectDef[] = [
  shadeTree, roundTree, palm, shrub, hedge, planter, parkBench, trashBin, bollard, motoShelter, flagpole,
  streetLight, parkingLight, bollardLight, pylonSign, parkingSign, fence, gate,
]
