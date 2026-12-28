/**
 * Roof geometry as plain data (no three.js), so it can be tested and described by the agent.
 * Each solid is a convex set of vertices and faces; the renderer orients the faces outward.
 */
import type { Rect2, Roof, SceneData, Vec3 } from './schema'
export interface RoofSolid {
  /** roof: the sloped or flat slab. infill: gable ends and eave closures, painted like the walls. */
  role: 'roof' | 'infill' | 'parapet'
  verts: Vec3[]
  faces: number[][]
}
const r3 = (n: number) => Math.round(n * 1000) / 1000
/** A convex plate: `top` polygon plus a copy dropped by `t`, with side faces. */
function plate(top: Vec3[], t: number, role: RoofSolid['role']): RoofSolid {
  const n = top.length
  const verts = [...top, ...top.map((p): Vec3 => [p[0], p[1] - t, p[2]])]
  const faces = [top.map((_, i) => i), top.map((_, i) => n + i)]
  for (let i = 0; i < n; i++) faces.push([i, (i + 1) % n, n + ((i + 1) % n), n + i])
  return { role, verts, faces }
}
/** A vertical polygon thickened by `t` along `dir` (a unit vector), centered on the polygon. */
function extrude(poly: Vec3[], dir: Vec3, t: number): RoofSolid {
  const n = poly.length
  const h = t / 2
  const verts = [...poly.map((p): Vec3 => [p[0] - dir[0] * h, p[1] - dir[1] * h, p[2] - dir[2] * h]), ...poly.map((p): Vec3 => [p[0] + dir[0] * h, p[1] + dir[1] * h, p[2] + dir[2] * h])]
  const faces = [poly.map((_, i) => i), poly.map((_, i) => n + i)]
  for (let i = 0; i < n; i++) faces.push([i, (i + 1) % n, n + ((i + 1) % n), n + i])
  return { role: 'infill', verts, faces }
}
/** An axis-aligned box from two corners. */
function box(a: Vec3, b: Vec3, role: RoofSolid['role']): RoofSolid {
  const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])]
  const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])]
  const [z0, z1] = [Math.min(a[2], b[2]), Math.max(a[2], b[2])]
  return plate([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], y1 - y0, role)
}
export interface RoofShape {
  solids: RoofSolid[]
  /** Highest point of the roof above the floor, in meters. */
  topY: number
}
/**
 * Builds a roof over `rect` (the walls' footprint), resting on `baseY` (top of the walls).
 * The ridge runs along the longer side unless the roof says otherwise (hip roofs always do).
 */
export function roofShape(roof: Roof, rect: Rect2, baseY: number): RoofShape {
  const ovh = roof.overhang
  const alongX = roof.type === 'hip' ? rect.w >= rect.d : roof.ridge === 'x' ? true : roof.ridge === 'z' ? false : rect.w >= rect.d
  // Local frame: the ridge runs along local x. Local (x, z) maps to world (x, z) or swaps when the ridge runs along z.
  const hx = (alongX ? rect.w : rect.d) / 2 + ovh
  const hz = (alongX ? rect.d : rect.w) / 2 + ovh
  const toWorld = (x: number, y: number, z: number): Vec3 => (alongX ? [r3(rect.cx + x), r3(y), r3(rect.cz + z)] : [r3(rect.cx + z), r3(y), r3(rect.cz + x)])
  const W = (pts: [number, number, number][]) => pts.map((p) => toWorld(p[0], p[1], p[2]))
  const t = roof.thickness
  const xDir = ((a, b): Vec3 => [b[0] - a[0], 0, b[2] - a[2]])(toWorld(0, 0, 0), toWorld(1, 0, 0))
  const endPlate = (pts: [number, number, number][]) => extrude(W(pts), xDir, 0.12)
  const tan = Math.tan((roof.pitch * Math.PI) / 180)
  const tv = t / Math.cos((roof.pitch * Math.PI) / 180) // vertical thickness of a sloped slab
  const solids: RoofSolid[] = []
  const zw = Math.max(0.05, hz - ovh), xw = Math.max(0.05, hx - ovh) // the wall lines
  let topY = baseY
  if (roof.type === 'flat') {
    const y = baseY + t
    solids.push(plate(W([[-hx, y, -hz], [hx, y, -hz], [hx, y, hz], [-hx, y, hz]]), t, 'roof'))
    topY = y
    const p = roof.parapet
    if (p > 0.05) {
      const pt = Math.min(0.15, hx, hz)
      const mk = (x0: number, z0: number, x1: number, z1: number) => {
        const a = toWorld(x0, y, z0), b = toWorld(x1, y + p, z1)
        solids.push(box(a, b, 'parapet'))
      }
      mk(-hx, -hz, hx, -hz + pt); mk(-hx, hz - pt, hx, hz)
      mk(-hx, -hz + pt, -hx + pt, hz - pt); mk(hx - pt, -hz + pt, hx, hz - pt)
      topY = y + p
    }
  } else {
    const e = baseY + tv - ovh * tan // top surface at the eave tip: the underside meets baseY at the wall line
    const under = (top: number) => top - tv
    const slab = (pts: [number, number, number][]) => solids.push(plate(W(pts), tv, 'roof'))
    const fill = (a: Vec3, b: Vec3) => solids.push(box(a, b, 'infill'))
    if (roof.type === 'shed') {
      // Low edge at +z, high edge at -z.
      const hi = e + 2 * hz * tan
      slab([[-hx, e, hz], [hx, e, hz], [hx, hi, -hz], [-hx, hi, -hz]])
      const topAt = (z: number) => e + (hz - z) * tan
      const yLow = under(topAt(zw)), yHigh = under(topAt(-zw))
      // High wall closure and the two ends (a trapezoid, built from stacked thin boxes).
      solids.push(...pieces(toWorld, [[-xw, baseY, -zw - 0.06], [xw, yHigh, -zw + 0.06]]))
      for (const sx of [-1, 1]) solids.push(endPlate([[sx * xw, baseY, -zw], [sx * xw, yHigh, -zw], [sx * xw, yLow, zw], [sx * xw, baseY, zw]]))
      solids.push(...pieces(toWorld, [[-xw, baseY, zw - 0.06], [xw, yLow, zw + 0.06]]))
      topY = hi
    } else if (roof.type === 'gable') {
      const yr = e + hz * tan
      slab([[-hx, e, hz], [hx, e, hz], [hx, yr, 0], [-hx, yr, 0]])
      slab([[-hx, e, -hz], [hx, e, -hz], [hx, yr, 0], [-hx, yr, 0]])
      const yEave = under(e + (hz - zw) * tan)
      // Gable ends: a pentagon under the ridge at each end wall.
      for (const sx of [-1, 1]) solids.push(endPlate([[sx * xw, baseY, -zw], [sx * xw, yEave, -zw], [sx * xw, under(yr), 0], [sx * xw, yEave, zw], [sx * xw, baseY, zw]]))
      for (const sz of [-1, 1]) solids.push(...pieces(toWorld, [[-xw, baseY, sz * zw - 0.06], [xw, yEave, sz * zw + 0.06]]))
      topY = yr
    } else {
      // Hip: four planes that all rise at the same pitch. The ridge is hx - hz long (a point for a square plan).
      const L = Math.max(0, hx - hz)
      const yr = e + hz * tan
      slab([[-hx, e, hz], [hx, e, hz], [L, yr, 0], [-L, yr, 0]])
      slab([[-hx, e, -hz], [hx, e, -hz], [L, yr, 0], [-L, yr, 0]])
      slab([[hx, e, hz], [hx, e, -hz], [L, yr, 0]])
      slab([[-hx, e, hz], [-hx, e, -hz], [-L, yr, 0]])
      const yEave = under(e + (hz - zw) * tan)
      for (const sz of [-1, 1]) solids.push(...pieces(toWorld, [[-xw, baseY, sz * zw - 0.06], [xw, yEave, sz * zw + 0.06]]))
      for (const sx of [-1, 1]) solids.push(...pieces(toWorld, [[sx * xw - 0.06, baseY, -zw], [sx * xw + 0.06, yEave, zw]]))
      topY = yr
    }
  }
  return { solids, topY: r3(topY) }
}
/** Boxes given in local coordinates become world boxes (corners map through the frame swap). */
function pieces(toWorld: (x: number, y: number, z: number) => Vec3, corners: [[number, number, number], [number, number, number]]): RoofSolid[] {
  const [a, b] = corners
  if (Math.abs(b[1] - a[1]) < 0.005) return []
  return [box(toWorld(a[0], a[1], a[2]), toWorld(b[0], b[1], b[2]), 'infill')]
}

/** Top of the walls: the roof sits here. */
export function roofBaseY(scene: Pick<SceneData, 'room' | 'walls'>) {
  return scene.walls?.length ? Math.max(...scene.walls.map((w) => w.height)) : scene.room.height
}
/** The outer rectangle of the walls a roof covers: its room, or the whole building. */
export function roofRect(scene: Pick<SceneData, 'room' | 'zones' | 'walls'>, roof: Pick<Roof, 'zoneId'>): Rect2 {
  const z = roof.zoneId ? scene.zones?.find((x) => x.id === roof.zoneId) : undefined
  if (z) return { cx: z.center[0], cz: z.center[1], w: z.width + 0.2, d: z.depth + 0.2 }
  if (scene.walls?.length) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (const w of scene.walls) for (const p of [w.start, w.end]) {
      x0 = Math.min(x0, p[0] - w.thickness / 2); x1 = Math.max(x1, p[0] + w.thickness / 2)
      z0 = Math.min(z0, p[1] - w.thickness / 2); z1 = Math.max(z1, p[1] + w.thickness / 2)
    }
    return { cx: r3((x0 + x1) / 2), cz: r3((z0 + z1) / 2), w: r3(x1 - x0), d: r3(z1 - z0) }
  }
  return { cx: 0, cz: 0, w: scene.room.width + 0.24, d: scene.room.depth + 0.24 }
}
/** Roof surface in square meters: the footprint with the overhang, stretched by the slope. */
export function roofArea(roof: Roof, rect: Rect2) {
  const a = (rect.w + 2 * roof.overhang) * (rect.d + 2 * roof.overhang)
  const slope = roof.type === 'flat' ? 1 : 1 / Math.cos((roof.pitch * Math.PI) / 180)
  return Math.round(a * slope * 10) / 10
}
