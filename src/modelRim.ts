/**
 * Rim shape by a few plain numbers instead of a list of points: how high the wings are, how low the back and the front dip,
 * how wide the front dip is, and how far the wings sit toward the back. It is turned into a curve that follows the open edge.
 */
import { pickLoops, type V3 } from './modelMesh'
import type { PolyMesh } from './modelStudio'
export interface RimProfile {
  /** Height (m) at the two sides (the highest points). */
  wing: number
  /** Height (m) at the middle of the back. */
  back: number
  /** Height (m) at the middle of the front (the lowest point). */
  front: number
  /** 0 = a narrow dip, 1 = a broad one (0-1, default 0.5). */
  frontWidth?: number
  /** Degrees the wings move toward the back (0-40, default 0). */
  wingShift?: number
}
export const DEFAULT_PROFILE: RimProfile = { wing: 0.74, back: 0.64, front: 0.42, frontWidth: 0.5, wingShift: 0 }
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
/** Rim height at an angle around the opening: 0 = right wing, 90 = middle of the front, 180 = left wing, 270 = middle of the back. */
export function rimHeightAt(p: RimProfile, deg: number): number {
  const w = clamp(p.frontWidth ?? 0.5, 0, 1)
  const s = Math.sin((deg + (p.wingShift ?? 0)) * Math.PI / 180)
  if (s >= 0) return p.wing + (p.front - p.wing) * Math.pow(s, 2.4 - 1.6 * w)
  return p.wing + (p.back - p.wing) * Math.pow(-s, 2)
}
/** Angle of a point seen from above, in the frame of the opening: 90 = front (+z). */
const angleOf = (x: number, z: number, cx: number, cz: number, rx: number, rz: number) => (Math.atan2((z - cz) / rz, (x - cx) / rx) * 180) / Math.PI
/** The rim curve [x, y, z] along the chosen open edge, for model_rim_curve. null when the mesh has no open edge. */
export function rimProfileCurve(m: PolyMesh, p: RimProfile, which: 'highest' | 'lowest' | number = 'highest'): { curve: V3[]; low: number; high: number } | null {
  const loop = pickLoops(m, which)[0]
  if (!loop) return null
  const pts = loop.verts.map((i) => m.v[i])
  const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[2])
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2
  const rx = Math.max(1e-3, (Math.max(...xs) - Math.min(...xs)) / 2), rz = Math.max(1e-3, (Math.max(...zs) - Math.min(...zs)) / 2)
  const curve = pts.map((q) => [q[0], rimHeightAt(p, angleOf(q[0], q[2], cx, cz, rx, rz)), q[2]] as V3)
  const hs = curve.map((q) => q[1])
  return { curve: [...curve, curve[0]], low: Math.min(...hs), high: Math.max(...hs) }
}
/** The profile the rim has now, read from the open edge: wings = highest point, front = lowest in front, back = height at the middle of the back. */
export function currentProfile(m: PolyMesh, which: 'highest' | 'lowest' | number = 'highest'): RimProfile | null {
  const loop = pickLoops(m, which)[0]
  if (!loop) return null
  const pts = loop.verts.map((i) => m.v[i])
  const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[2])
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2
  const rx = Math.max(1e-3, (Math.max(...xs) - Math.min(...xs)) / 2), rz = Math.max(1e-3, (Math.max(...zs) - Math.min(...zs)) / 2)
  let wing = -Infinity, front = Infinity, back = 0, bd = Infinity
  for (const q of pts) {
    const a = angleOf(q[0], q[2], cx, cz, rx, rz)
    wing = Math.max(wing, q[1])
    if (a > 30 && a < 150) front = Math.min(front, q[1])
    const d = Math.abs(((a + 90 + 540) % 360) - 180)
    if (d < bd) { bd = d; back = q[1] }
  }
  if (!Number.isFinite(front)) front = wing
  return { wing: Math.round(wing * 1000) / 1000, back: Math.round(back * 1000) / 1000, front: Math.round(front * 1000) / 1000, frontWidth: 0.5, wingShift: 0 }
}
