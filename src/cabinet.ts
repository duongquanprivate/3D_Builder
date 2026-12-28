import { KITCHEN_DEFAULTS, interiorHeight, sanitizeCabinet, type CabinetConfig, type DoorSpec, type Interior, type Item, type KitchenRole, type LedRun, type Vec3 } from '../shared/schema'
import type { Part, Role } from './catalog'
import { compileExpr } from '../shared/expr'
import { expandKit, getKits, paramValues } from './extensions/kits'
/** What a board or part is in the design, so the editor can select it. */
export type CabinetRef =
  | { type: 'body' }
  | { type: 'door'; bay: number }
  | { type: 'shelf'; bay: number; index: number }
  | { type: 'interior'; index: number }
  | { type: 'led'; index: number }
  | { type: 'wall'; index: number }
export interface CabinetBoard { name: string; size: Vec3; position: Vec3; thickness: number; role: 'main' | 'wood' | 'glass' | 'mirror' | 'stone' | 'dark'; front?: boolean; /** Turn around the vertical axis (a door that is open). */ rotY?: number; /** Tilt (a shoe shelf). */ rotX?: number; ref?: CabinetRef }
/** `fine` marks slats, ribs and wire bars: too small to outline or to pick one by one. */
export type CabinetPart = Part & { ref?: CabinetRef; fine?: boolean }
export const supportsCabinet = (item: Item) => ['cabinet', 'wardrobe', 'kitchen_cabinet'].includes(item.kind)
export const defaultCabinet = () => sanitizeCabinet({})
/** Where each bay sits: clear width, left edge and center of the opening, and the edges of the door regions (outer edges of the cabinet at both ends). */
export interface BayGeo { clear: number[]; left: number[]; center: number[]; edge: number[] }
export function bayGeometry(size: Vec3, c: CabinetConfig): BayGeo {
  const w = size[0], t = c.thickness, n = c.shelves.length, total = w - (n + 1) * t
  const clear = c.bayWidths.map((f) => f * total), left: number[] = [], center: number[] = []
  let x = -w / 2 + t
  for (let i = 0; i < n; i++) { left.push(x); center.push(x + clear[i] / 2); x += clear[i] + t }
  return { clear, left, center, edge: [-w / 2, ...Array.from({ length: n - 1 }, (_, k) => left[k + 1] - t / 2), w / 2] }
}
const OPEN_ANGLE = (100 * Math.PI) / 180
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
/** Per-bay open state: one flag for every bay, or one per bay. */
const isOpen = (open: boolean | boolean[] | undefined, bay: number) => Array.isArray(open) ? !!open[bay] : !!open
const rot = (x: number, z: number, a: number): [number, number] => [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)]
interface Leaf { name: string; cx: number; cz: number; width: number; rotY: number; /** Where the handle sits across the leaf, from its center (0 = no handle on this leaf). */ gripX: number }
/** The leaves of one bay's door, closed or open, in cabinet coordinates. Hinged leaves swing about their hinge; sliding ones glide over each other. */
function doorLeaves(spec: DoorSpec, bay: number, x0: number, x1: number, t: number, zFront: number, open: boolean): Leaf[] {
  const span = x1 - x0, full = span - 0.002, name = `Cánh ${bay + 1}`
  const hinged = (hingeX: number, width: number, left: boolean, label: string): Leaf => {
    const ox = left ? width / 2 : -width / 2
    const gripX = (left ? 1 : -1) * (width / 2 - 0.045)
    if (!open) return { name: label, cx: hingeX + ox, cz: zFront, width, rotY: 0, gripX }
    const phi = left ? -OPEN_ANGLE : OPEN_ANGLE
    const [dx, dz] = rot(ox, 0, phi)
    return { name: label, cx: hingeX + dx, cz: zFront + dz, width, rotY: phi, gripX }
  }
  if (spec.style === 'left') return [hinged(x0 + 0.001, full, true, name)]
  if (spec.style === 'right') return [hinged(x1 - 0.001, full, false, name)]
  if (spec.style === 'double') {
    const lw = span / 2 - 0.0015
    return [hinged(x0 + 0.001, lw, true, `${name} · trái`), hinged(x1 - 0.001, lw, false, `${name} · phải`)]
  }
  if (spec.style === 'sliding') {
    const pw = span / 2 + 0.02
    const back = open ? x1 - pw / 2 : x0 + pw / 2
    return [
      { name: `${name} · trượt trong`, cx: back, cz: zFront, width: pw, rotY: 0, gripX: 0 },
      { name: `${name} · trượt ngoài`, cx: x1 - pw / 2, cz: zFront + t + 0.004, width: pw, rotY: 0, gripX: -(pw / 2 - 0.045) },
    ]
  }
  return []
}
/** Centers of evenly spaced strips along a span, centered, each `pitch - gap` wide. */
function strips(span: number, pitch: number, gap: number, margin = 0): { centers: number[]; width: number } {
  const width = Math.max(0.006, pitch - gap), usable = span - 2 * margin
  const count = Math.min(220, Math.max(0, Math.floor((usable + gap) / pitch)))
  const total = count * pitch - gap, first = -total / 2 + width / 2
  return { centers: Array.from({ length: count }, (_, i) => first + i * pitch), width }
}
/** The face of one door leaf as boxes: a board, glass, fluted glass, slats, a CNC-grooved board, or a frame around a panel. */
function panelParts(spec: DoorSpec, leaf: Leaf, yc: number, hgt: number, t: number, ref: CabinetRef): CabinetPart[] {
  const out: CabinetPart[] = []
  const put = (lx: number, ly: number, lz: number, s: Vec3, c: Role, fine = false) => {
    const [dx, dz] = rot(lx, lz, leaf.rotY)
    out.push({ t: 'box', p: [leaf.cx + dx, yc + ly, leaf.cz + dz], s, c, r: leaf.rotY ? [0, leaf.rotY, 0] : undefined, ref, fine: fine || undefined })
  }
  const W = leaf.width, H = hgt - 0.004
  const kit = getKits().panels.get(spec.panel)
  if (kit) {
    const vars = { W, H, t, pitch: spec.pitch, gap: spec.gap, frame: spec.frame, ...paramValues(kit.params, spec.params) }
    for (const e of expandKit(kit.parts, vars)) {
      const [dx, dz] = rot(e.p[0], e.p[2], leaf.rotY)
      out.push({ t: e.t, p: [leaf.cx + dx, yc + e.p[1], leaf.cz + dz], s: e.s, c: e.c as Role, r: e.r || leaf.rotY ? [e.r?.[0] ?? 0, (e.r?.[1] ?? 0) + leaf.rotY, e.r?.[2] ?? 0] : undefined, ref, fine: e.fine || undefined })
    }
    return out
  }
  switch (spec.panel) {
    case 'glass': put(0, 0, 0, [W, H, t * 0.5], 'glass'); break
    case 'mirror': put(0, 0, 0, [W, H, t * 0.5], 'mirror'); break
    case 'ribbed': {
      put(0, 0, -t * 0.25, [W, H, t * 0.4], 'glass')
      const s = strips(W, spec.pitch, spec.gap)
      for (const x of s.centers) put(x, 0, t * 0.15, [s.width, H, t * 0.6], 'glass', true)
      break
    }
    case 'slat-v': case 'slat-h': {
      const vertical = spec.panel === 'slat-v'
      put(0, 0, -t * 0.4, [W, H, t * 0.2], 'dark')
      const s = strips(vertical ? W : H, spec.pitch, spec.gap)
      for (const c of s.centers) put(vertical ? c : 0, vertical ? 0 : c, t * 0.1, vertical ? [s.width, H, t * 0.8] : [W, s.width, t * 0.8], 'wood', true)
      break
    }
    case 'cnc-v': case 'cnc-h': {
      const vertical = spec.panel === 'cnc-v', edge = 0.035
      put(0, 0, -t * 0.25, [W, H, t * 0.5], 'wood')
      const s = strips(vertical ? W : H, spec.pitch, spec.gap, edge)
      for (const c of s.centers) put(vertical ? c : 0, vertical ? 0 : c, t * 0.25, vertical ? [s.width, H - 2 * edge, t * 0.5] : [W - 2 * edge, s.width, t * 0.5], 'wood', true)
      break
    }
    case 'shaker': {
      const f = Math.min(spec.frame, W / 3, H / 3)
      put(0, H / 2 - f / 2, 0, [W, f, t], 'wood'); put(0, -H / 2 + f / 2, 0, [W, f, t], 'wood')
      put(-W / 2 + f / 2, 0, 0, [f, H - 2 * f, t], 'wood'); put(W / 2 - f / 2, 0, 0, [f, H - 2 * f, t], 'wood')
      put(0, 0, -t * 0.25, [W - 2 * f + 0.004, H - 2 * f + 0.004, t * 0.5], 'wood')
      break
    }
    case 'frame-glass': {
      const f = Math.min(spec.frame, W / 3, H / 3)
      put(0, H / 2 - f / 2, 0, [W, f, t], 'metal'); put(0, -H / 2 + f / 2, 0, [W, f, t], 'metal')
      put(-W / 2 + f / 2, 0, 0, [f, H - 2 * f, t], 'metal'); put(W / 2 - f / 2, 0, 0, [f, H - 2 * f, t], 'metal')
      put(0, 0, 0, [W - 2 * f + 0.004, H - 2 * f + 0.004, t * 0.3], 'glass')
      break
    }
    default: put(0, 0, 0, [W, H, t], 'wood')
  }
  return out
}
/** Handle for a leaf, on the front face at `leaf.gripX` across the leaf. */
function handleParts(spec: DoorSpec, leaf: Leaf, y: number, hgt: number, t: number, ref: CabinetRef): CabinetPart[] {
  if (spec.handle === 'none' || spec.handle === 'edge' || !leaf.gripX) return []
  const lz = t / 2 + (spec.handle === 'bar' ? 0.018 : 0.014)
  const [dx, dz] = rot(leaf.gripX, lz, leaf.rotY)
  const p: [number, number, number] = [leaf.cx + dx, y, leaf.cz + dz]
  if (spec.handle === 'knob') return [{ t: 'sph', p, s: [0.016, 0.016, 0.013], c: 'metal', r: [0, leaf.rotY, 0], ref }]
  return [{ t: 'box', p, s: [0.012, Math.max(0.12, Math.min(0.3, hgt * 0.1)), 0.02], c: 'metal', r: [0, leaf.rotY, 0], ref }]
}
/** The height a bay's door covers. Drawers marked "external" keep the lower part of the front; the door starts above them. */
export function doorSpan(c: CabinetConfig, bay: number, h: number): { y0: number; hgt: number } {
  const t = c.thickness, inner = h - 2 * t
  const ext = c.interiors.filter((v) => v.type === 'drawer' && v.external && v.bay === bay)
  const top = ext.reduce((m, v) => Math.max(m, t + v.position * inner + v.height / 2), 0)
  const y0 = ext.length ? top + 0.002 : 0.002
  return { y0, hgt: Math.max(0.05, h - 0.002 - y0) }
}
/** One LED strip run as thin glowing boxes inside its bay. */
function ledParts(run: LedRun, index: number, c: CabinetConfig, size: Vec3): CabinetPart[] {
  if (!run.on) return []
  const [, h, d] = size, t = c.thickness, g = bayGeometry(size, c), clearW = g.clear[run.bay], innerH = h - 2 * t
  const x0 = g.left[run.bay], x1 = x0 + clearW, cx = (x0 + x1) / 2
  const ref: CabinetRef = { type: 'led', index }, out: CabinetPart[] = []
  const strip = (p: Vec3, s: Vec3) => out.push({ t: 'box', p, s, c: 'glow', ref, fine: true })
  const zIn = d / 2 - 0.03
  const horizontal = (y: number) => strip([cx, y, zIn], [clearW - 0.02, 0.006, 0.018])
  const vertical = (x: number) => strip([x, t + innerH / 2, d / 2 - 0.02], [0.006, innerH - 0.02, 0.018])
  const top = () => horizontal(h - t - 0.002)
  if (run.route === 'top') top()
  if (run.route === 'loop') { top(); vertical(x0 + 0.002); vertical(x1 - 0.002) }
  if (run.route === 'sides' || run.route === 'side-left') vertical(x0 + 0.002)
  if (run.route === 'sides' || run.route === 'side-right') vertical(x1 - 0.002)
  if (run.route === 'back') strip([cx, t + innerH / 2, -d / 2 + c.backThickness + 0.004], [0.018, innerH - 0.02, 0.006])
  if (run.route === 'shelf') {
    const list = c.shelves[run.bay] ?? []
    list.forEach((p, j) => { if (run.shelf < 0 || run.shelf === j) horizontal(t + p * innerH - t / 2 - 0.002) })
  }
  return out
}
/** Heights of a cabinet from the floor: plinth, carcass (where doors and fittings are), worktop. The item's height is the total. */
export interface Layout { plinth: number; counterT: number; carcass: number; total: number }
export function layoutOf(size: Vec3, c: CabinetConfig): Layout {
  const total = size[1], k = c.kitchen
  const plinth = k ? Math.min(k.plinth, total * 0.3) : 0
  const counterT = k && k.counter ? Math.min(k.counterThickness, total * 0.2) : 0
  return { plinth, counterT, carcass: Math.max(0.05, total - plinth - counterT), total }
}
/** Overlay back and doors, with top/bottom and dividers captured between full-height sides. */
export function cabinetBoards(size: Vec3, config: CabinetConfig, open?: boolean | boolean[]): CabinetBoard[] {
  return cabinetModel(size, config, open).boards
}
type Push = (p: CabinetPart) => void
/** What a drawer holds: a velvet jewelry tray, watch cushions, a cutlery tray, plate pegs or a sock grid. */
function drawerInsert(variant: string | undefined, x: number, yFloor: number, zc: number, iw: number, id: number, dh: number, ref: CabinetRef, push: Push) {
  if (!variant || iw < 0.06 || id < 0.08) return
  const hh = Math.max(0.01, Math.min(0.045, dh - 0.035))
  const bit = (px: number, py: number, pz: number, s: Vec3, c: Role) => push({ t: 'box', p: [px, py, pz], s, c, ref, fine: true })
  if (variant === 'jewelry') {
    bit(x, yFloor + 0.003, zc, [iw - 0.004, 0.006, id - 0.004], 'dark')
    const cols = Math.max(2, Math.min(8, Math.floor(iw / 0.09)))
    for (let k = 1; k < cols; k++) bit(x - iw / 2 + (k * iw) / cols, yFloor + 0.006 + hh / 2, zc, [0.004, hh, id - 0.01], 'accent')
    for (const r of [1, 2]) bit(x, yFloor + 0.006 + hh / 2, zc - id / 2 + (r * id) / 3, [iw - 0.01, hh, 0.004], 'accent')
  } else if (variant === 'watch') {
    bit(x, yFloor + 0.003, zc, [iw - 0.004, 0.006, id - 0.004], 'dark')
    const count = Math.max(2, Math.min(8, Math.floor(iw / 0.08))), rows = id > 0.35 ? 2 : 1
    for (let r = 0; r < rows; r++) for (let k = 0; k < count; k++) bit(x - iw / 2 + ((k + 0.5) * iw) / count, yFloor + 0.006 + 0.02, zc - id / 2 + ((r + 0.5) * id) / rows, [Math.min(0.065, iw / count - 0.012), 0.04, Math.min(0.08, id / rows - 0.02)], 'light')
  } else if (variant === 'cutlery') {
    bit(x, yFloor + 0.002, zc, [iw - 0.01, 0.004, id - 0.01], 'light')
    for (const k of [-1, 1]) bit(x + (k * iw) / 6, yFloor + 0.004 + hh / 2, zc, [0.005, hh, id - 0.02], 'light')
    bit(x, yFloor + 0.004 + hh / 2, zc - id * 0.18, [iw - 0.02, hh, 0.005], 'light')
  } else if (variant === 'plates') {
    const peg = Math.max(0.02, Math.min(0.1, dh - 0.03)), count = Math.max(3, Math.min(12, Math.floor((id - 0.04) / 0.045)))
    for (const k of [-1, 0, 1]) for (let m = 0; m < count; m++) push({ t: 'cyl', p: [x + (k * iw) / 3, yFloor + peg / 2, zc - id / 2 + 0.03 + (m * (id - 0.06)) / (count - 1)], s: [0.005, peg, 0.005], c: 'wood', ref, fine: true })
  } else if (variant === 'socks') {
    const cols = Math.max(3, Math.min(8, Math.floor(iw / 0.09)))
    for (let k = 1; k < cols; k++) bit(x - iw / 2 + (k * iw) / cols, yFloor + 0.004 + hh / 2, zc, [0.004, hh, id - 0.01], 'light')
    for (const r of [1, 2]) bit(x, yFloor + 0.004 + hh / 2, zc - id / 2 + (r * id) / 3, [iw - 0.01, hh, 0.004], 'light')
  }
}
export function cabinetModel(size: Vec3, config: CabinetConfig, open?: boolean | boolean[]): { boards: CabinetBoard[]; parts: CabinetPart[] } {
  const [w, , d] = size, c = sanitizeCabinet(config), t = c.thickness, b = c.backThickness, n = c.shelves.length
  const lay = layoutOf(size, c), h = lay.carcass
  if (w <= (n + 1) * t || h <= 2 * t || d <= b) return { boards: [], parts: [] }
  const g = bayGeometry(size, c), innerH = h - 2 * t, innerD = d - b
  const boards: CabinetBoard[] = []
  const parts: CabinetPart[] = []
  const bayX = (bay: number) => g.center[bay]
  const add = (name: string, s: Vec3, p: Vec3, thickness: number, ref: CabinetRef, o: { role?: CabinetBoard['role']; front?: boolean; rotY?: number; rotX?: number } = {}) => {
    const role = o.role ?? 'main'
    boards.push({ name, size: s, position: p, thickness, role, front: o.front, rotY: o.rotY, rotX: o.rotX, ref })
    parts.push({ t: 'box', p, s, c: role, r: o.rotX || o.rotY ? [o.rotX ?? 0, o.rotY ?? 0, 0] : undefined, ref })
  }
  const push: Push = (p) => parts.push(p)
  const bar = (p: Vec3, s: Vec3, ref: CabinetRef, c: Role = 'metal') => parts.push({ t: 'box', p, s, c, ref, fine: true })
  const body: CabinetRef = { type: 'body' }
  add('Vách trái', [t, h, d], [-w / 2 + t / 2, h / 2, 0], t, body)
  add('Vách phải', [t, h, d], [w / 2 - t / 2, h / 2, 0], t, body)
  add('Đáy', [w - 2 * t, t, d], [0, t / 2, 0], t, body)
  add('Nóc', [w - 2 * t, t, d], [0, h - t / 2, 0], t, body)
  // The back is inset between sides, top and bottom.
  add('Hậu', [w - 2 * t, innerH, b], [0, h / 2, -d / 2 + b / 2], b, body)
  for (let i = 1; i < n; i++) add(`Vách ngăn ${i}`, [t, innerH, innerD], [g.left[i] - t / 2, h / 2, b / 2], t, { type: 'wall', index: i })
  for (let i = 0; i < n; i++) {
    const x = bayX(i)
    for (let j = 0; j < c.shelves[i].length; j++) {
      const y = t + c.shelves[i][j] * innerH
      add(`Đợt ${i + 1}.${j + 1}`, [g.clear[i], t, innerD], [x, y, b / 2], t, { type: 'shelf', bay: i, index: j })
    }
    const spec = c.bayDoors[i]
    if (c.doors && spec.style !== 'none') {
      const ref: CabinetRef = { type: 'door', bay: i }, zFront = d / 2 + t / 2
      const { y0, hgt } = doorSpan(c, i, h), yc = y0 + hgt / 2
      const gripY = clamp(Math.min(h * 0.5, 1.05), y0 + 0.12, h - 0.12)
      const role: CabinetBoard['role'] = spec.panel === 'mirror' ? 'mirror' : ['glass', 'ribbed', 'frame-glass'].includes(spec.panel) ? 'glass' : getKits().panels.get(spec.panel)?.sheet ?? 'wood'
      for (const leaf of doorLeaves(spec, i, g.edge[i], g.edge[i + 1], t, zFront, isOpen(open, i))) {
        // The cut list holds one board per leaf; the 3D view draws its face (slats, grooves, frame) from smaller parts.
        boards.push({ name: leaf.name, size: [leaf.width, hgt - 0.004, t], position: [leaf.cx, yc, leaf.cz], thickness: t, role, front: true, rotY: leaf.rotY || undefined, ref })
        parts.push(...panelParts(spec, leaf, yc, hgt, t, ref), ...handleParts(spec, leaf, gripY, hgt, t, ref))
      }
    }
  }
  c.interiors.forEach((it, i) => {
    const ref: CabinetRef = { type: 'interior', index: i }
    const cw = g.clear[it.bay], x = bayX(it.bay), y = t + it.position * innerH
    const depth = innerD - 0.03, z = b / 2, width = cw - 0.026
    // With the bay's door open, drawers and baskets slide out a third of their depth.
    const dz = isOpen(open, it.bay) ? depth * 0.35 : 0
    const zc = z + dz
    switch (it.type) {
      case 'rod':
        parts.push({ t: 'cyl', p: [x, y, 0], s: [0.012, cw, 0.012], c: 'metal', r: [0, 0, Math.PI / 2], ref })
        break
      case 'drawer': {
        const dh = it.height
        if (depth <= 2 * t || width <= 2 * t || dh <= 2 * t) return
        if (it.external) {
          const fw = g.edge[it.bay + 1] - g.edge[it.bay] - 0.004, fh = dh - 0.003, cx = (g.edge[it.bay] + g.edge[it.bay + 1]) / 2, bodyH = Math.max(2 * t + 0.02, dh - 0.05)
          add(`Mặt ngăn kéo ngoài ${i + 1}`, [fw, fh, t], [cx, y, d / 2 + t / 2 + dz], t, ref, { role: 'wood', front: true })
          add(`Ngăn kéo ${i + 1} · trái`, [t, bodyH, depth - 0.01], [x - width / 2 + t / 2, y, zc - 0.005], t, ref)
          add(`Ngăn kéo ${i + 1} · phải`, [t, bodyH, depth - 0.01], [x + width / 2 - t / 2, y, zc - 0.005], t, ref)
          add(`Ngăn kéo ${i + 1} · sau`, [width - 2 * t, bodyH, t], [x, y, zc - depth / 2 + t / 2], t, ref)
          add(`Ngăn kéo ${i + 1} · đáy`, [width - 2 * t, t, depth - 0.01 - t], [x, y - bodyH / 2 + t / 2, zc - 0.005 - t / 2], t, ref)
          drawerInsert(it.variant, x, y - bodyH / 2 + t, zc - 0.005 - t / 2, width - 2 * t, depth - 0.01 - 2 * t, bodyH, ref, push)
          const hs = c.bayDoors[it.bay]?.handle
          if (hs === 'bar') parts.push({ t: 'box', p: [cx, y + fh / 2 - 0.035, d / 2 + t + 0.018 + dz], s: [Math.min(0.24, fw * 0.4), 0.012, 0.02], c: 'metal', ref })
          else if (hs === 'knob') parts.push({ t: 'sph', p: [cx, y + fh / 2 - 0.035, d / 2 + t + 0.014 + dz], s: [0.016, 0.016, 0.013], c: 'metal', ref })
          return
        }
        add(`Ngăn kéo ${i + 1} · trái`, [t, dh, depth], [x - width / 2 + t / 2, y, zc], t, ref)
        add(`Ngăn kéo ${i + 1} · phải`, [t, dh, depth], [x + width / 2 - t / 2, y, zc], t, ref)
        add(`Ngăn kéo ${i + 1} · trước`, [width - 2 * t, dh, t], [x, y, zc + depth / 2 - t / 2], t, ref, { role: 'wood' })
        add(`Ngăn kéo ${i + 1} · sau`, [width - 2 * t, dh, t], [x, y, zc - depth / 2 + t / 2], t, ref)
        add(`Ngăn kéo ${i + 1} · đáy`, [width - 2 * t, t, depth - 2 * t], [x, y - dh / 2 + t / 2, zc], t, ref)
        drawerInsert(it.variant, x, y - dh / 2 + t, zc, width - 2 * t, depth - 2 * t, dh, ref, push)
        parts.push({ t: 'box', p: [x, y, zc + depth / 2 + 0.012], s: [Math.min(0.12, width * 0.4), 0.012, 0.02], c: 'metal', ref })
        break
      }
      case 'basket': {
        const bw = cw - 0.03, bd = depth - 0.02, bh = it.height, k = 0.008
        for (const yy of [y - bh / 2 + k / 2, y + bh / 2 - k / 2]) {
          for (const sz of [-1, 1]) bar([x, yy, zc + sz * (bd / 2 - k / 2)], [bw, k, k], ref)
          for (const sx of [-1, 1]) bar([x + sx * (bw / 2 - k / 2), yy, zc], [k, k, bd], ref)
        }
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) bar([x + sx * (bw / 2 - k / 2), y, zc + sz * (bd / 2 - k / 2)], [k, bh, k], ref)
        for (let m = 1; m <= 6; m++) bar([x, y - bh / 2 + k / 2, zc - bd / 2 + (m * bd) / 7], [bw, k * 0.8, k * 0.8], ref)
        parts.push({ t: 'box', p: [x, y, zc + bd / 2 + t / 2], s: [cw - 0.01, bh, t], c: 'wood', ref })
        break
      }
      case 'pants': {
        const bw = cw - 0.04, bd = depth - 0.04
        for (const sx of [-1, 1]) bar([x + sx * (bw / 2), y, zc], [0.02, 0.02, bd], ref)
        for (let m = 0; m < 8; m++) bar([x, y + 0.012, zc - bd / 2 + 0.03 + (m * (bd - 0.06)) / 7], [bw, 0.008, 0.008], ref)
        parts.push({ t: 'box', p: [x, y, zc + bd / 2 + 0.01], s: [bw + 0.02, 0.04, 0.02], c: 'wood', ref })
        break
      }
      case 'tie': {
        const bw = cw - 0.04, bd = depth - 0.05, count = Math.max(4, Math.min(14, Math.floor(bw / 0.03)))
        for (const sx of [-1, 1]) bar([x + sx * (bw / 2), y, zc], [0.014, 0.014, bd], ref)
        for (let m = 0; m < count; m++) bar([x - bw / 2 + 0.02 + (m * (bw - 0.04)) / (count - 1), y + 0.01, zc], [0.007, 0.007, bd - 0.02], ref)
        parts.push({ t: 'box', p: [x, y, zc + bd / 2 + 0.01], s: [bw + 0.02, 0.05, 0.02], c: 'wood', ref })
        break
      }
      case 'valet': {
        const bd = (depth - 0.05) * 0.85, vx = x - cw / 2 + 0.05
        parts.push({ t: 'cyl', p: [vx, y, zc - depth * 0.05], s: [0.008, bd, 0.008], c: 'metal', r: [Math.PI / 2, 0, 0], ref })
        for (let m = 0; m < 5; m++) bar([vx, y - 0.025, zc - depth * 0.05 - bd / 2 + 0.05 + (m * (bd - 0.1)) / 4], [0.004, 0.04, 0.012], ref)
        parts.push({ t: 'sph', p: [vx, y, zc - depth * 0.05 + bd / 2 + 0.01], s: [0.016, 0.016, 0.013], c: 'metal', ref })
        break
      }
      case 'hook': {
        const zb = -d / 2 + b, count = Math.max(2, Math.min(10, Math.floor((cw - 0.1) / 0.08)))
        parts.push({ t: 'box', p: [x, y, zb + 0.0075], s: [cw - 0.06, 0.05, 0.015], c: 'wood', ref })
        for (let m = 0; m < count; m++) bar([x - (cw - 0.12) / 2 + (m * (cw - 0.12)) / Math.max(1, count - 1), y - 0.005, zb + 0.015 + 0.025], [0.01, 0.01, 0.05], ref)
        break
      }
      case 'safe': {
        const sw = Math.min(cw - 0.08, 0.45), sd = Math.min(innerD - 0.1, 0.4), sh = it.height, zs = -d / 2 + b + sd / 2 + 0.01
        parts.push({ t: 'box', p: [x, y, zs], s: [sw, sh, sd], c: 'dark', ref })
        parts.push({ t: 'box', p: [x, y, zs + sd / 2 + 0.006], s: [sw - 0.02, sh - 0.02, 0.012], c: 'metal', ref })
        parts.push({ t: 'box', p: [x + sw * 0.25, y + sh * 0.12, zs + sd / 2 + 0.014], s: [0.07, 0.1, 0.006], c: 'screen', ref })
        parts.push({ t: 'cyl', p: [x - sw * 0.2, y, zs + sd / 2 + 0.018], s: [0.03, 0.012, 0.03], c: 'dark', r: [Math.PI / 2, 0, 0], ref })
        break
      }
      case 'glass':
        add(`Đợt kính ${i + 1}`, [cw - 0.004, 0.008, innerD - 0.02], [x, y, b / 2], 0.008, ref, { role: 'glass' })
        break
      case 'hamper': {
        const bw = cw - 0.03, bd = depth - 0.03, bh = it.height
        parts.push({ t: 'box', p: [x, y, zc], s: [bw, bh, bd], c: 'light', ref })
        parts.push({ t: 'box', p: [x, y, zc + bd / 2 + t / 2], s: [cw - 0.01, bh, t], c: 'wood', ref })
        parts.push({ t: 'box', p: [x, y + bh / 2 - 0.04, zc + bd / 2 + t + 0.01], s: [Math.min(0.15, bw * 0.4), 0.012, 0.02], c: 'metal', ref })
        break
      }
      case 'bottle': {
        const bw = cw - 0.03, bd = depth - 0.06, fh = it.height, k = 0.006, levels = Math.max(2, Math.floor(fh / 0.2))
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) bar([x + sx * (bw / 2 - k / 2), y, zc + sz * (bd / 2 - k / 2)], [k, fh, k], ref)
        for (let l = 0; l < levels; l++) {
          const yy = y - fh / 2 + k / 2 + (l * (fh - k)) / (levels - 1)
          for (const sz of [-1, 1]) bar([x, yy, zc + sz * (bd / 2 - k / 2)], [bw, k, k], ref)
          for (const sx of [-1, 1]) bar([x + sx * (bw / 2 - k / 2), yy, zc], [k, k, bd], ref)
          parts.push({ t: 'box', p: [x, yy - k, zc], s: [bw - 0.01, 0.004, bd - 0.01], c: 'wood', ref, fine: true })
        }
        parts.push({ t: 'box', p: [x, y, zc + bd / 2 + t / 2], s: [cw - 0.01, fh, t], c: 'wood', ref })
        break
      }
      case 'carousel': {
        const r = Math.max(0.1, Math.min(cw, depth) / 2 - 0.02), fh = it.height
        parts.push({ t: 'cyl', p: [x, y, z], s: [0.015, fh, 0.015], c: 'metal', ref })
        for (const k of [-1, 1]) parts.push({ t: 'cyl', p: [x, y + (k * fh) / 4, z], s: [r, 0.014, r], c: 'accent', ref })
        break
      }
      case 'bin': {
        const bw2 = (cw - 0.05) / 2, bd = depth - 0.06, bh = it.height
        for (const k of [-1, 1]) parts.push({ t: 'box', p: [x + k * (bw2 / 2 + 0.004), y, zc], s: [bw2, bh, bd], c: 'dark', ref })
        parts.push({ t: 'box', p: [x, y, zc + bd / 2 + t / 2], s: [cw - 0.01, bh + 0.02, t], c: 'wood', ref })
        break
      }
      case 'appliance': {
        const aw = Math.min(cw - 0.02, 0.6), ah = it.height, ad = Math.min(innerD - 0.05, 0.55), zf = d / 2 - 0.02
        parts.push({ t: 'box', p: [x, y, zf - ad / 2], s: [aw, ah, ad], c: 'dark', ref })
        if (it.variant === 'dishwasher') {
          parts.push({ t: 'box', p: [x, y, zf + 0.01], s: [aw, ah, 0.02], c: 'metal', ref })
          parts.push({ t: 'box', p: [x, y + ah / 2 - 0.05, zf + 0.03], s: [aw * 0.8, 0.016, 0.02], c: 'metal', ref })
        } else {
          parts.push({ t: 'box', p: [x, y, zf + 0.01], s: [aw, ah, 0.02], c: 'screen', ref })
          parts.push({ t: 'box', p: [x, y + ah / 2 - 0.05, zf + 0.021], s: [aw - 0.02, 0.05, 0.004], c: 'metal', ref })
          parts.push({ t: 'box', p: [x, y - ah * 0.08, zf + 0.021], s: [aw * 0.8, ah * 0.55, 0.004], c: 'glass', ref })
          parts.push({ t: 'box', p: [x, y + ah * 0.2, zf + 0.035], s: [aw * 0.8, 0.014, 0.02], c: 'metal', ref })
        }
        break
      }
      case 'shoe':
        add(`Giá giày ${i + 1}`, [cw, t, innerD * 0.92], [x, y, b / 2], t, ref, { rotX: 0.26 })
        parts.push({ t: 'box', p: [x, y - Math.sin(0.26) * innerD * 0.46 + 0.012, b / 2 + Math.cos(0.26) * innerD * 0.46], s: [cw, 0.03, t], c: 'main', ref })
        break
      case 'divider':
        add(`Vách đứng ${i + 1}`, [t, it.height, innerD - 0.02], [x, y, z - 0.01], t, ref)
        break
      case 'mirror':
        add(`Gương ${i + 1}`, [cw - 0.02, it.height, 0.006], [x, y, -d / 2 + b + 0.004], 0.006, ref, { role: 'mirror' })
        break
      case 'desk': {
        const dd = it.depth ?? 0.45
        add(`Mặt bàn ${i + 1}`, [cw, 0.04, dd], [x, y, d / 2 - dd / 2], 0.04, ref)
        break
      }
      default: {
        // An item from an extension. Without the extension (uninstalled or turned off) a grey block keeps its place, and the data stays in the scene.
        const kit = getKits().interiors.get(it.type)
        if (!kit) { parts.push({ t: 'box', p: [x, y, z], s: [Math.max(0.02, cw * 0.8), Math.min(0.3, Math.max(0.02, it.height)), Math.max(0.05, depth * 0.6)], c: 'accent', ref, fine: true }); break }
        const vars = { cw, x, y, z: zc, zf: d / 2, zb: -d / 2 + b, h: it.height, depth, d, innerD, innerH, t, b, dz: kit.pull ? dz : 0, ...paramValues(kit.params, it.params) }
        if (!kit.pull) vars.z = z
        for (const e of expandKit(kit.parts, vars)) {
          const part: CabinetPart = { t: e.t, p: e.p, s: e.s, c: e.c as Role, r: e.r, ref, fine: e.fine || undefined }
          parts.push(part)
          if (e.board && e.t === 'box') boards.push({ name: e.board, size: e.s, position: e.p, thickness: Math.min(...e.s), role: (['main', 'wood', 'glass', 'mirror', 'stone', 'dark'] as const).find((r) => r === e.c) ?? 'main', ref })
        }
      }
    }
  })
  c.leds.forEach((run, i) => parts.push(...ledParts(run, i, c, size)))
  // Everything above was built from the bottom of the carcass; a plinth lifts it all.
  const lift = (p: Vec3): Vec3 => [p[0], p[1] + lay.plinth, p[2]]
  const outBoards = boards.map((bd) => ({ ...bd, position: lift(bd.position) }))
  const outParts = parts.map((pt) => ({ ...pt, p: lift(pt.p) }))
  if (c.kitchen) kitchenParts(size, c, g, lay, outBoards, outParts)
  return { boards: outBoards, parts: outParts }
}
/** Plinth, worktop (with real sink openings), sinks and taps, hobs and the upstand, in cabinet coordinates (floor at 0). */
function kitchenParts(size: Vec3, c: CabinetConfig, g: BayGeo, lay: Layout, boards: CabinetBoard[], parts: CabinetPart[]) {
  const k = c.kitchen!, [w, , d] = size
  const body: CabinetRef = { type: 'body' }
  if (lay.plinth > 0.01) {
    const s: Vec3 = [w - 0.02, lay.plinth - 0.004, 0.018], p: Vec3 = [0, lay.plinth / 2, d / 2 - k.plinthSetback - 0.009]
    boards.push({ name: 'Ốp chân tủ', size: s, position: p, thickness: 0.018, role: 'dark', ref: body })
    parts.push({ t: 'box', p, s, c: 'dark', ref: body })
  }
  if (!k.counter || lay.counterT <= 0) return
  const ct = lay.counterT, top = lay.plinth + lay.carcass + ct, yc = top - ct / 2
  const X0 = -w / 2 - k.sideOverhang, X1 = w / 2 + k.sideOverhang, Z0 = -d / 2 - k.backOverhang, Z1 = d / 2 + k.overhang, zMid = (Z0 + Z1) / 2 - 0.02
  const slab = (xa: number, xb: number, za: number, zb: number) => { if (xb - xa > 1e-4 && zb - za > 1e-4) parts.push({ t: 'box', p: [(xa + xb) / 2, yc, (za + zb) / 2], s: [xb - xa, ct, zb - za], c: 'stone', ref: body }) }
  boards.push({ name: 'Mặt bếp', size: [X1 - X0, ct, Z1 - Z0], position: [0, yc, (Z0 + Z1) / 2], thickness: ct, role: 'stone', ref: body })
  const sinks = k.sinks.filter((s) => g.center[s.bay] !== undefined).map((s) => {
    const cw = g.clear[s.bay], sw = s.bowls === 2 ? clamp(cw - 0.08, 0.5, 0.9) : clamp(cw - 0.1, 0.3, 0.6), sd = 0.45, x = g.center[s.bay]
    return { s, x, sw, sd, x0: x - sw / 2, x1: x + sw / 2, z0: zMid - sd / 2, z1: zMid + sd / 2 }
  }).sort((a, b) => a.x0 - b.x0)
  let cursor = X0
  for (const h of sinks) {
    slab(cursor, h.x0, Z0, Z1); slab(h.x0, h.x1, h.z1, Z1); slab(h.x0, h.x1, Z0, h.z0)
    cursor = Math.max(cursor, h.x1)
  }
  slab(cursor, X1, Z0, Z1)
  const m = (p: Vec3, s: Vec3, role: Role = 'metal') => parts.push({ t: 'box', p, s, c: role, ref: body, fine: true })
  for (const h of sinks) {
    const depth = 0.2, wall = 0.004
    m([h.x, top - depth, zMid], [h.sw - 0.01, wall, h.sd - 0.01], 'metal')
    for (const sz of [-1, 1]) m([h.x, top - depth / 2, zMid + sz * (h.sd / 2 - wall / 2)], [h.sw, depth, wall])
    for (const sx of [-1, 1]) m([h.x + sx * (h.sw / 2 - wall / 2), top - depth / 2, zMid], [wall, depth, h.sd])
    if (h.s.bowls === 2) m([h.x, top - depth * 0.42, zMid], [wall, depth * 0.85, h.sd])
    for (const sz of [-1, 1]) m([h.x, top + 0.002, zMid + sz * (h.sd / 2 + 0.006)], [h.sw + 0.03, 0.004, 0.016])
    for (const sx of [-1, 1]) m([h.x + sx * (h.sw / 2 + 0.006), top + 0.002, zMid], [0.016, 0.004, h.sd + 0.02])
    if (h.s.faucet) {
      const fz = h.z0 - 0.05
      parts.push({ t: 'cyl', p: [h.x, top + 0.015, fz], s: [0.022, 0.03, 0.022], c: 'metal', ref: body })
      parts.push({ t: 'cyl', p: [h.x, top + 0.16, fz], s: [0.012, 0.26, 0.012], c: 'metal', ref: body })
      m([h.x, top + 0.285, fz + 0.09], [0.018, 0.018, 0.2])
      m([h.x + 0.04, top + 0.12, fz], [0.05, 0.012, 0.012])
    }
  }
  for (const hb of k.hobs) {
    if (g.center[hb.bay] === undefined) continue
    const hx = g.center[hb.bay], hw = clamp(g.clear[hb.bay] - 0.04, 0.3, 0.6), hd = Math.min(0.52, Z1 - Z0 - 0.1)
    parts.push({ t: 'box', p: [hx, top + 0.003, zMid], s: [hw, 0.006, hd], c: 'screen', ref: body })
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const px = hx + sx * hw * 0.23, pz = zMid + sz * hd * 0.2
      if (hb.kind === 'induction') parts.push({ t: 'cyl', p: [px, top + 0.0066, pz], s: [sz > 0 ? 0.07 : 0.085, 0.0016, sz > 0 ? 0.07 : 0.085], c: 'metal', ref: body, fine: true })
      else parts.push({ t: 'cyl', p: [px, top + 0.016, pz], s: [0.035, 0.02, 0.035], c: 'metal', ref: body, fine: true })
    }
    if (hb.kind === 'gas') for (const sz of [-1, 1]) m([hx, top + 0.03, zMid + sz * hd * 0.2], [hw - 0.04, 0.012, 0.01], 'dark')
  }
  if (k.backsplash > 0 && k.role !== 'island') parts.push({ t: 'box', p: [(X0 + X1) / 2, top + k.backsplash / 2, Z0 + 0.006], s: [X1 - X0, k.backsplash, 0.012], c: 'stone', ref: body })
}
/** The 3D parts of a cabinet for the scene. With `open` on, every door stands open. */
export function cabinetParts(item: Item): Part[] {
  const c = sanitizeCabinet(item.cabinet)
  return cabinetModel(item.size, c, c.open).parts
}
/** External drawers stack from the bottom of their bay, so the door above them starts at a clean line. `h` is the carcass height. */
export function restackExternal(c: CabinetConfig, h: number): CabinetConfig {
  const t = c.thickness, inner = h - 2 * t
  if (inner <= 0) return c
  let changed = false
  const interiors: Interior[] = c.interiors.slice()
  for (let bay = 0; bay < c.shelves.length; bay++) {
    const idx = interiors.map((v, i) => (v.type === 'drawer' && v.external && v.bay === bay ? i : -1)).filter((i) => i >= 0).sort((a, b) => interiors[a].position - interiors[b].position)
    let y = 0.002
    for (const i of idx) {
      const v = interiors[i], position = clamp((y + v.height / 2 - t) / inner, 0, 1)
      if (Math.abs(position - v.position) > 1e-6) { interiors[i] = { ...v, position }; changed = true }
      y += v.height + 0.003
    }
  }
  return changed ? { ...c, interiors } : c
}
/** Packs the plain drawers of a bay one above the other from the bottom, closing the gaps between them. */
export function packDrawers(c: CabinetConfig, bay: number, h: number): CabinetConfig {
  const t = c.thickness, inner = h - 2 * t
  if (inner <= 0) return c
  const interiors = c.interiors.slice()
  const idx = interiors.map((v, i) => (v.type === 'drawer' && !v.external && v.bay === bay ? i : -1)).filter((i) => i >= 0).sort((a, b) => interiors[a].position - interiors[b].position)
  let y = 0
  for (const i of idx) { interiors[i] = { ...interiors[i], position: clamp((y + interiors[i].height / 2) / inner, 0.0, 1) }; y += interiors[i].height + 0.004 }
  return { ...c, interiors }
}
export type BayFunction =
  | `x:${string}`
  | 'empty' | 'hanging' | 'double-hang' | 'shelves' | 'drawers' | 'ext-drawers' | 'mixed' | 'shoes' | 'dresser' | 'jewelry' | 'accessories'
  | 'k-cutlery' | 'k-pots' | 'k-plates' | 'k-sink' | 'k-hob' | 'k-corner' | 'k-bottle' | 'k-oven' | 'k-dishwasher' | 'k-pantry'
export interface FunctionInfo { id: BayFunction; label: string; hint: string; group: 'wardrobe' | 'kitchen' }
export const BUILTIN_FUNCTIONS: FunctionInfo[] = [
  { id: 'hanging', label: 'Treo áo', hint: 'Thanh treo dưới một đợt trên cùng', group: 'wardrobe' },
  { id: 'double-hang', label: 'Treo đôi', hint: 'Hai thanh treo cho áo sơ mi, áo khoác ngắn', group: 'wardrobe' },
  { id: 'shelves', label: 'Kệ', hint: 'Các đợt cách đều nhau', group: 'wardrobe' },
  { id: 'drawers', label: 'Ngăn kéo', hint: 'Chồng ngăn kéo cao 200 mm', group: 'wardrobe' },
  { id: 'ext-drawers', label: 'Ngăn kéo ngoài', hint: 'Ba ngăn kéo lộ mặt ngoài, cánh và thanh treo ở trên', group: 'wardrobe' },
  { id: 'mixed', label: 'Treo + ngăn kéo', hint: 'Ba ngăn kéo ở dưới, thanh treo ở trên', group: 'wardrobe' },
  { id: 'dresser', label: 'Tủ ngăn kéo', hint: 'Ngăn sâu cho quần áo gấp, ngăn nông chia ô cho tất và đồ lót', group: 'wardrobe' },
  { id: 'jewelry', label: 'Trang sức, đồng hồ', hint: 'Ngăn kéo lót nhung cho trang sức và đồng hồ, đợt kính trưng bày, thanh móc', group: 'wardrobe' },
  { id: 'accessories', label: 'Phụ kiện', hint: 'Giá cà vạt, thanh valet, thanh móc, giá quần và rổ đồ giặt', group: 'wardrobe' },
  { id: 'shoes', label: 'Giá giày', hint: 'Các đợt nghiêng để giày', group: 'wardrobe' },
  { id: 'k-cutlery', label: 'Dao nĩa + ngăn sâu', hint: 'Khay dao nĩa ở trên, hai ngăn kéo sâu cho nồi, chảo', group: 'kitchen' },
  { id: 'k-pots', label: 'Ngăn kéo nồi chảo', hint: 'Ba ngăn kéo sâu', group: 'kitchen' },
  { id: 'k-plates', label: 'Bát đĩa', hint: 'Ngăn kéo sâu có chốt cắm bát đĩa', group: 'kitchen' },
  { id: 'k-sink', label: 'Tủ chậu rửa', hint: 'Không đợt giữa, thùng rác âm bên dưới, chậu rửa và vòi ở mặt bếp', group: 'kitchen' },
  { id: 'k-hob', label: 'Tủ bếp nấu', hint: 'Hai ngăn kéo bên dưới, bếp từ ở mặt bếp', group: 'kitchen' },
  { id: 'k-corner', label: 'Tủ góc xoay', hint: 'Kệ xoay hai tầng', group: 'kitchen' },
  { id: 'k-bottle', label: 'Kéo chai lọ', hint: 'Giá kéo cao cho gia vị, chai lọ', group: 'kitchen' },
  { id: 'k-oven', label: 'Cột lò nướng', hint: 'Ngăn kéo, lò nướng và lò vi sóng âm tủ', group: 'kitchen' },
  { id: 'k-dishwasher', label: 'Máy rửa chén', hint: 'Hốc máy rửa chén âm tủ', group: 'kitchen' },
  { id: 'k-pantry', label: 'Tủ kho kéo', hint: 'Các rổ kéo xếp tầng cho đồ khô', group: 'kitchen' },
  { id: 'empty', label: 'Trống', hint: 'Xóa mọi nội thất của khoang', group: 'wardrobe' },
]
/** Built-in bay functions, then the ones extensions add. */
export function allFunctions(): FunctionInfo[] {
  return [...BUILTIN_FUNCTIONS, ...[...getKits().functions.values()].map((k): FunctionInfo => ({ id: k.key as BayFunction, label: k.label, hint: k.hint ?? k.label, group: k.group ?? 'wardrobe' }))]
}
export type LayoutInterior = Pick<Interior, 'type' | 'position' | 'height'> & { external?: boolean; variant?: string; depth?: number; params?: Record<string, number> }
export interface BayPreset { shelves: number[]; interiors: LayoutInterior[]; /** Also put a sink or a hob on the worktop above this bay. */ sink?: boolean; hob?: boolean }
/** Shelf and interior layout for a bay, as fractions of the clear height (what CabinetConfig stores). `innerH` is the clear height of the carcass. */
export function bayLayout(fn: BayFunction, innerH: number): BayPreset {
  const f = (m: number) => Math.max(0, Math.min(1, m / innerH))
  const kit = getKits().functions.get(fn)
  if (kit) {
    const v = { innerH }
    const at = (e: number | string) => { try { return compileExpr(e).run(v) } catch { return 0 } }
    return {
      shelves: (kit.shelves ?? []).map((e) => Math.max(0.02, Math.min(0.98, at(e) / innerH))),
      interiors: kit.interiors.map((x): LayoutInterior => ({
        type: x.type as Interior['type'], position: f(at(x.at)), height: x.height !== undefined ? Math.max(0.005, at(x.height)) : interiorHeight(x.type as Interior['type']),
        ...(x.external ? { external: true } : {}), ...(x.variant ? { variant: x.variant } : {}), ...(x.params ? { params: x.params } : {}),
      })),
    }
  }
  const fit = (list: { h: number; type?: InteriorKind; variant?: string; external?: boolean }[]): LayoutInterior[] => {
    // Stack from the bottom; shrink all heights together when they do not fit.
    const gap = 0.004, total = list.reduce((a, x) => a + x.h + gap, 0), k = total > innerH - 0.02 ? (innerH - 0.02 - gap * list.length) / list.reduce((a, x) => a + x.h, 0) : 1
    let y = 0.002
    return list.map((x) => { const hh = Math.max(0.06, x.h * k), out: LayoutInterior = { type: x.type ?? 'drawer', position: f(y + hh / 2), height: hh, ...(x.variant ? { variant: x.variant } : {}), ...(x.external ? { external: true } : {}) }; y += hh + gap; return out })
  }
  const plain = (n: number) => Array.from({ length: n }, (_, k) => ({ h: 0.2, type: 'drawer' as const, variant: undefined as string | undefined, k }))
  switch (fn) {
    case 'hanging': return innerH > 1.1 ? { shelves: [f(innerH - 0.35)], interiors: [{ type: 'rod', position: f(innerH - 0.42), height: 0.18 }] } : { shelves: [], interiors: [{ type: 'rod', position: f(innerH - 0.07), height: 0.18 }] }
    case 'double-hang': return innerH > 1.5 ? { shelves: [], interiors: [{ type: 'rod', position: f(innerH - 0.07), height: 0.18 }, { type: 'rod', position: f(innerH - 0.07 - 0.9), height: 0.18 }] } : bayLayout('hanging', innerH)
    case 'shelves': { const k = Math.max(1, Math.round(innerH / 0.35) - 1); return { shelves: Array.from({ length: k }, (_, i) => (i + 1) / (k + 1)), interiors: [] } }
    case 'drawers': return { shelves: [], interiors: fit(plain(Math.max(1, Math.min(8, Math.floor(innerH / 0.212))))) }
    case 'ext-drawers': return { shelves: [], interiors: [...[0, 1, 2].map((k): LayoutInterior => ({ type: 'drawer', position: f(0.1 + k * 0.223), height: 0.22, external: true })), { type: 'rod', position: f(innerH - 0.07), height: 0.18 }] }
    case 'mixed': return { shelves: [f(0.66)], interiors: [...fit(plain(3)), { type: 'rod', position: f(innerH - 0.07), height: 0.18 }] }
    case 'dresser': { const stack = fit([{ h: 0.24 }, { h: 0.24 }, { h: 0.14, variant: 'socks' }, { h: 0.14, variant: 'socks' }, { h: 0.14, variant: 'socks' }]); return { shelves: [], interiors: stack } }
    case 'jewelry': {
      const stack = fit([{ h: 0.1, variant: 'jewelry' }, { h: 0.1, variant: 'watch' }, { h: 0.1, variant: 'jewelry' }])
      const extra: LayoutInterior[] = innerH > 1 ? [{ type: 'glass', position: f(0.55), height: 0.008 }, { type: 'glass', position: f(0.85), height: 0.008 }, { type: 'hook', position: f(innerH - 0.12), height: 0.06 }] : []
      return { shelves: [], interiors: [...stack, ...extra] }
    }
    case 'accessories': return innerH > 1.2
      ? { shelves: [], interiors: [{ type: 'tie', position: f(innerH - 0.08), height: 0.08 }, { type: 'valet', position: f(innerH - 0.22), height: 0.08 }, { type: 'hook', position: f(innerH - 0.38), height: 0.06 }, { type: 'pants', position: f(innerH - 0.62), height: 0.1 }, { type: 'hamper', position: f(0.22), height: 0.4 }] }
      : { shelves: [], interiors: [{ type: 'tie', position: f(innerH - 0.08), height: 0.08 }, { type: 'valet', position: f(innerH / 2), height: 0.08 }] }
    case 'shoes': { const k = Math.max(2, Math.min(8, Math.floor(innerH / 0.22))); return { shelves: [], interiors: Array.from({ length: k }, (_, i): LayoutInterior => ({ type: 'shoe', position: f(0.12 + i * 0.2), height: 0.1 })) } }
    case 'k-cutlery': return { shelves: [], interiors: fit([{ h: 0.26 }, { h: 0.22 }, { h: 0.12, variant: 'cutlery' }]) }
    case 'k-pots': return { shelves: [], interiors: fit([{ h: 0.28 }, { h: 0.24 }, { h: 0.2 }]) }
    case 'k-plates': return { shelves: [], interiors: fit([{ h: 0.26, variant: 'plates' }, { h: 0.26, variant: 'plates' }]) }
    case 'k-sink': return { shelves: [], interiors: [{ type: 'bin', position: f(0.2), height: Math.min(0.35, innerH * 0.5) }], sink: true }
    case 'k-hob': return { shelves: [], interiors: fit([{ h: 0.26 }, { h: 0.22 }]), hob: true }
    case 'k-corner': return { shelves: [], interiors: [{ type: 'carousel', position: 0.5, height: Math.max(0.2, Math.min(0.7, innerH - 0.1)) }] }
    case 'k-bottle': return { shelves: [], interiors: [{ type: 'bottle', position: 0.5, height: Math.max(0.2, innerH - 0.08) }] }
    case 'k-oven': {
      const list: LayoutInterior[] = [{ type: 'drawer', position: f(0.12), height: 0.22 }]
      if (innerH > 1.2) list.push({ type: 'appliance', variant: 'oven', position: f(0.22 + 0.35 + 0.3), height: 0.6 })
      if (innerH > 1.8) list.push({ type: 'appliance', variant: 'microwave', position: f(0.22 + 0.7 + 0.2), height: 0.38 })
      return { shelves: [], interiors: list }
    }
    case 'k-dishwasher': { const ah = Math.min(0.8, innerH - 0.02); return { shelves: [], interiors: [{ type: 'appliance', variant: 'dishwasher', position: f(ah / 2 + 0.005), height: ah }] } }
    case 'k-pantry': { const k = Math.max(2, Math.min(7, Math.floor(innerH / 0.3))); return { shelves: [], interiors: Array.from({ length: k }, (_, i): LayoutInterior => ({ type: 'basket', position: f(0.12 + i * 0.3), height: 0.2 })) } }
    default: return { shelves: [], interiors: [] }
  }
}
type InteriorKind = Interior['type']
export function cabinetErrors(size: Vec3, c: CabinetConfig): string[] {
  const [w, , d] = size, t = c.thickness, lay = layoutOf(size, c), h = lay.carcass, inner = h - 2 * t
  const errors: string[] = []
  if (!cabinetBoards(size, c).length) errors.push('Kích thước tủ quá nhỏ so với độ dày ván hoặc số khoang.')
  if (inner > 0 && c.shelves.some((bay) => bay.some((p, i) => p * inner < t / 2 || (1 - p) * inner < t / 2 || (i > 0 && (p - bay[i - 1]) * inner < t)))) errors.push('Các đợt đang chạm nhau hoặc chạm nóc/đáy. Hãy điều chỉnh cao độ.')
  const g = bayGeometry(size, c)
  if (g.clear.some((cw) => cw < 0.08)) errors.push('Có khoang quá hẹp (dưới 80 mm). Hãy tăng bề rộng khoang hoặc giảm số khoang.')
  const drawerLike = (v: Interior) => v.type === 'drawer' || v.type === 'basket'
  if (c.interiors.some((v) => drawerLike(v) && (g.clear[v.bay] - 0.026 <= 2 * t || d - c.backThickness - 0.03 <= 2 * t || v.height <= 2 * t))) errors.push('Khoang quá nhỏ để đặt ngăn kéo với độ dày ván hiện tại.')
  // Things that take room in the bay and must not overlap. Dividers, mirrors, wall hooks and the safe sit against a wall and are not counted.
  const half = (v: Interior): number => {
    const kit = getKits().interiors.get(v.type)
    if (kit?.half !== undefined) { try { return Math.abs(compileExpr(kit.half).run({ h: v.height, innerH: inner, ...paramValues(kit.params, v.params) })) } catch { /* use the height */ } }
    return builtinHalf(v)
  }
  const builtinHalf = (v: Interior) => v.type === 'rod' ? 0.012 : v.type === 'shoe' ? 0.04 : v.type === 'pants' || v.type === 'tie' || v.type === 'valet' ? 0.03 : v.type === 'desk' ? 0.025 : v.type === 'glass' ? 0.006 : v.height / 2
  const spaced = c.interiors.filter((v) => v.type !== 'divider' && v.type !== 'mirror' && v.type !== 'hook' && v.type !== 'safe')
  const lowest = (v: Interior) => v.type === 'drawer' && v.external ? -t : 0
  if (inner > 0 && spaced.some((v, i) => {
    const hf = half(v), y = v.position * inner
    return y - hf < lowest(v) - 1e-6 || y + hf > inner + 1e-6 || c.shelves[v.bay].some((s) => Math.abs(s * inner - y) < hf + t / 2 - 1e-6) || spaced.some((other, j) => j < i && other.bay === v.bay && Math.abs(other.position * inner - y) < hf + half(other) - 1e-6)
  })) errors.push('Nội thất đang chạm đợt, nóc, đáy hoặc nội thất khác. Hãy điều chỉnh vị trí.')
  if (c.doors) {
    const bad = c.shelves.findIndex((_, bay) => c.bayDoors[bay].style !== 'none' && doorSpan(c, bay, h).hgt < 0.2)
    if (bad >= 0) errors.push(`Ngăn kéo ngoài ở khoang ${bad + 1} che gần hết cánh. Giảm chiều cao ngăn kéo hoặc bớt ngăn.`)
  }
  if (c.kitchen && h < 0.3) errors.push('Tủ bếp quá thấp so với chân tủ và mặt bếp. Tăng chiều cao hoặc giảm chân tủ.')
  return errors
}
/** Panel face area. A sheet count based on area is a lower bound, not a cutting layout. */
export function boardArea(board: CabinetBoard) {
  const [x, y, z] = board.size
  if (Math.abs(x - board.thickness) < 1e-8) return y * z
  if (Math.abs(y - board.thickness) < 1e-8) return x * z
  return x * y
}
export function boardFace(board: CabinetBoard): [number, number] {
  const [x, y, z] = board.size
  if (Math.abs(x - board.thickness) < 1e-8) return [y, z]
  if (Math.abs(y - board.thickness) < 1e-8) return [x, z]
  return [x, y]
}
/** A starting design for an object: the standard two bays, or for a kitchen cabinet a design that fits its variant (sink base, drawers, wall, tall, island). */
export function defaultCabinetFor(item: Item): CabinetConfig {
  if (item.kind !== 'kitchen_cabinet') return defaultCabinet()
  const v = item.variant ?? 'base_doors', w = item.size[0]
  const role: KitchenRole = v === 'wall_cabinet' || v === 'wall_glass' || v === 'open_shelves' ? 'wall' : v === 'tall_pantry' || v === 'oven_tower' ? 'tall' : v === 'island' ? 'island' : 'base'
  const bays = v === 'oven_tower' || v === 'corner_base' ? 1 : Math.max(1, Math.min(6, Math.round(w / (role === 'island' ? 0.7 : 0.6))))
  const kitchen = { ...KITCHEN_DEFAULTS[role], ...(v === 'sink_base' ? { sinks: [{ bay: 0, bowls: (w >= 0.9 ? 2 : 1) as 1 | 2, faucet: true }] } : {}) }
  const base = sanitizeCabinet({
    thickness: 0.018, shelves: Array.from({ length: bays }, () => []), kitchen, doors: v !== 'open_shelves',
    bayDoors: Array.from({ length: bays }, (_, i) => ({ style: i % 2 === 0 ? 'left' : 'right', handle: 'bar', panel: v === 'wall_glass' ? 'frame-glass' : 'solid' })),
  })
  const inner = layoutOf(item.size, base).carcass - 2 * base.thickness
  const fn = (b: number): BayFunction => v === 'base_drawers' || v === 'island' ? 'k-pots' : v === 'sink_base' ? (b === 0 ? 'k-sink' : 'shelves') : v === 'corner_base' ? 'k-corner' : v === 'tall_pantry' ? 'k-pantry' : v === 'oven_tower' ? 'k-oven' : 'shelves'
  const shelves: number[][] = [], interiors: Interior[] = []
  for (let b = 0; b < bays; b++) {
    const p = bayLayout(role === 'wall' || fn(b) === 'shelves' ? 'shelves' : fn(b), inner)
    const wallShelves = role === 'wall' ? [0.5] : p.shelves
    shelves.push(v === 'base_doors' ? [0.5] : wallShelves)
    p.interiors.forEach((it) => interiors.push({ ...it, bay: b }))
  }
  return sanitizeCabinet({ ...base, shelves, interiors })
}
export function sameRef(a: CabinetRef | null | undefined, b: CabinetRef | null | undefined) {
  if (!a || !b || a.type !== b.type) return false
  if (a.type === 'door' && b.type === 'door') return a.bay === b.bay
  if (a.type === 'shelf' && b.type === 'shelf') return a.bay === b.bay && a.index === b.index
  if ((a.type === 'interior' && b.type === 'interior') || (a.type === 'led' && b.type === 'led') || (a.type === 'wall' && b.type === 'wall')) return a.index === (b as { index: number }).index
  return false
}
/** The box around the parts that belong to a selection (turns of open doors are ignored), for placing floating tools next to it. */
export function refBounds(parts: CabinetPart[], ref: CabinetRef): { min: Vec3; max: Vec3 } | null {
  const own = parts.filter((p) => sameRef(p.ref, ref))
  if (!own.length) return null
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const p of own) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p.p[k] - p.s[k] / 2); max[k] = Math.max(max[k], p.p[k] + p.s[k] / 2) }
  return { min, max }
}
