/** Soft grid maths (pure functions, no app state): control points, smooth deformation by a lattice, soft moves, mirror. */
import type { PolyMesh } from './modelStudio'
import type { V3 } from './modelMesh'
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const r4 = (n: number) => Math.round(n * 10000) / 10000
export type Grid = [number, number, number]
export interface LatticeBox { min: V3; size: V3 }
/** Control points of a grid over a box, x fastest then y then z. Index = i + nx * (j + ny * k). */
export function restPoints(box: LatticeBox, grid: Grid): V3[] {
  const [nx, ny, nz] = grid
  const out: V3[] = []
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    out.push([box.min[0] + (box.size[0] * i) / (nx - 1), box.min[1] + (box.size[1] * j) / (ny - 1), box.min[2] + (box.size[2] * k) / (nz - 1)])
  }
  return out
}
export const pointIndex = (grid: Grid, i: number, j: number, k: number) => i + grid[0] * (j + grid[1] * k)
/** A box around the mesh, a little larger so no point sits exactly on the border of the grid. */
export function boxOf(m: PolyMesh, pad = 0.01): LatticeBox {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity]
  for (const p of m.v) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]) }
  const min: V3 = [lo[0] - pad, lo[1] - pad, lo[2] - pad]
  return { min, size: [Math.max(1e-3, hi[0] - lo[0] + 2 * pad), Math.max(1e-3, hi[1] - lo[1] + 2 * pad), Math.max(1e-3, hi[2] - lo[2] + 2 * pad)] }
}
/** Bernstein weights of degree n at t. */
function bern(n: number, t: number): number[] {
  const w = new Array(n + 1).fill(0)
  w[0] = 1
  for (let d = 1; d <= n; d++) for (let i = d; i >= 0; i--) w[i] = (i < d ? w[i] * (1 - t) : 0) + (i > 0 ? w[i - 1] * t : 0)
  return w
}
/** The mesh carried by the grid: every point is placed by its position in the box, then by where the control points are now. */
export function applyLattice(m: PolyMesh, box: LatticeBox, grid: Grid, pts: V3[]): PolyMesh {
  const [nx, ny, nz] = grid
  const v = m.v.map((p) => {
    const bx = bern(nx - 1, clamp((p[0] - box.min[0]) / box.size[0], 0, 1))
    const by = bern(ny - 1, clamp((p[1] - box.min[1]) / box.size[1], 0, 1))
    const bz = bern(nz - 1, clamp((p[2] - box.min[2]) / box.size[2], 0, 1))
    let x = 0, y = 0, z = 0
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) {
      const wjk = by[j] * bz[k]
      for (let i = 0; i < nx; i++) {
        const w = bx[i] * wjk
        const q = pts[i + nx * (j + ny * k)]
        x += w * q[0]; y += w * q[1]; z += w * q[2]
      }
    }
    return [r4(x), r4(y), r4(z)] as V3
  })
  return { ...m, v }
}
/** Weight of a soft move: 1 at the point, 0 at `radius`, smooth in between. radius 0 = only the point itself. */
export const softWeight = (d: number, radius: number) => (d <= 1e-9 ? 1 : radius <= 0 || d >= radius ? 0 : 0.5 * (1 + Math.cos((Math.PI * d) / radius)))
/** The point opposite to a point across the middle plane of the box (for symmetric shapes), or -1. */
export function mirrorIndex(rest: V3[], box: LatticeBox, i: number, axis: 0 | 1 | 2): number {
  const c = box.min[axis] + box.size[axis] / 2
  const q = [...rest[i]] as V3
  q[axis] = 2 * c - q[axis]
  let best = -1, bd = Infinity
  rest.forEach((p, j) => { const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (d < bd) { bd = d; best = j } })
  return bd < 1e-6 + 1e-3 * Math.max(...box.size) ? best : -1
}
/** Moves control points `ids` by `delta`, with neighbors following by distance (soft) and, if asked, the mirror image moving the opposite way. */
export function moveControlPoints(rest: V3[], pts: V3[], box: LatticeBox, ids: number[], delta: V3, soft: number, mirror?: 0 | 1 | 2): V3[] {
  const out = pts.map((p) => [...p] as V3)
  const add = (center: number, d: V3) => {
    const c = rest[center]
    rest.forEach((p, j) => {
      const w = softWeight(Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]), soft)
      if (w > 0) { out[j][0] += d[0] * w; out[j][1] += d[1] * w; out[j][2] += d[2] * w }
    })
  }
  const done = new Set<number>()
  for (const i of ids) {
    if (done.has(i)) continue
    done.add(i)
    add(i, delta)
    if (mirror !== undefined) {
      const mi = mirrorIndex(rest, box, i, mirror)
      if (mi >= 0 && mi !== i && !ids.includes(mi) && !done.has(mi)) { done.add(mi); const d: V3 = [delta[0], delta[1], delta[2]]; d[mirror] = -d[mirror]; add(mi, d) }
    }
  }
  return out
}

