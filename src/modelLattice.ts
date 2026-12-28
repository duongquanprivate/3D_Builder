/**
 * Soft grid (free-form lattice): a box of control points around a part. Move a few points and the whole surface follows
 * smoothly, the way clay follows a cage. Good for the big shape of a shell: a rounder back, a deeper bowl, wings that lean out.
 *
 * The surface is not touched until a point moves. The mesh is always rebuilt from the mesh as it was when the grid was
 * made, so dragging a point back restores the shape exactly.
 */
import { create } from 'zustand'
import type { PolyMesh } from './modelStudio'
import { updatePart, useStudio, convertToMesh } from './modelStudio'
import { refineRegion, type V3 } from './modelMesh'

export * from './modelLatticeMath'
import { applyLattice, boxOf, clamp, moveControlPoints, pointIndex, r4, restPoints, type Grid, type LatticeBox } from './modelLatticeMath'
// ---------- Live grid on a part (the editor in the 3D view) ----------
interface LatticeState {
  partId: string | null
  grid: Grid
  box: LatticeBox
  rest: V3[]
  pts: V3[]
  /** The mesh when the grid was made. */
  base: PolyMesh | null
  sel: number[]
  /** How far neighbors follow (m). */
  soft: number
  mirror: boolean
  start: (partId: string, grid?: Grid) => void
  select: (ids: number[]) => void
  setSoft: (v: number) => void
  setMirror: (v: boolean) => void
  /** Moves the selected points. */
  move: (delta: V3) => void
  reset: () => void
  /** Keeps the shape and closes the grid. */
  done: () => void
  /** Puts the part back as it was and closes the grid. */
  cancel: () => void
}
export const useLattice = create<LatticeState>((set, get) => ({
  partId: null, grid: [4, 4, 4], box: { min: [0, 0, 0], size: [1, 1, 1] }, rest: [], pts: [], base: null, sel: [], soft: 0.15, mirror: true,
  start: (partId, grid = [4, 4, 4]) => {
    const p0 = useStudio.getState().doc.parts.find((x) => x.id === partId)
    if (!p0 || p0.locked) throw new Error(p0 ? 'That part is locked' : `No part ${partId}`)
    const p = p0.shape === 'mesh' ? p0 : convertToMesh(partId)
    if (!p?.mesh) throw new Error('Could not make a mesh of that part')
    const g: Grid = [clamp(Math.round(grid[0]), 2, 8), clamp(Math.round(grid[1]), 2, 8), clamp(Math.round(grid[2]), 2, 8)]
    const box = boxOf(p.mesh)
    const rest = restPoints(box, g)
    const spacing = Math.max(...box.size.map((s, a) => s / (g[a] - 1)))
    set({ partId, grid: g, box, rest, pts: rest.map((q) => [...q] as V3), base: p.mesh, sel: [], soft: r4(spacing * 1.1) })
  },
  select: (ids) => set({ sel: ids }),
  setSoft: (soft) => set({ soft }),
  setMirror: (mirror) => set({ mirror }),
  move: (delta) => {
    const s = get()
    if (!s.partId || !s.base || !s.sel.length) return
    const pts = moveControlPoints(s.rest, s.pts, s.box, s.sel, delta, s.soft, s.mirror ? 0 : undefined)
    set({ pts })
    updatePart(s.partId, { mesh: applyLattice(s.base, s.box, s.grid, pts) }, `lattice:${s.partId}`)
  },
  reset: () => {
    const s = get()
    if (!s.partId || !s.base) return
    const pts = s.rest.map((q) => [...q] as V3)
    set({ pts })
    updatePart(s.partId, { mesh: s.base })
  },
  done: () => set({ partId: null, base: null, sel: [], rest: [], pts: [] }),
  cancel: () => { get().reset(); set({ partId: null, base: null, sel: [], rest: [], pts: [] }) },
}))
/** Number of control points that have moved. */
export const movedCount = (rest: V3[], pts: V3[]) => pts.filter((p, i) => Math.hypot(p[0] - rest[i][0], p[1] - rest[i][1], p[2] - rest[i][2]) > 1e-6).length

// ---------- One call for the agent ----------
export interface LatticeMove { at?: V3; index?: [number, number, number]; delta: V3; radius?: number }
/**
 * Builds a grid around a part, applies the moves and keeps the result (no grid stays open).
 * Each move names a control point by `at` (the nearest one to that place, in the part's space) or `index` [i, j, k]; `radius`
 * lets points around it follow softly.
 */
export function latticeEdit(partId: string, o: { grid?: Grid; moves?: LatticeMove[]; mirror?: 'x' | 'y' | 'z'; refine?: number; list?: boolean }) {
  const p0 = useStudio.getState().doc.parts.find((x) => x.id === partId)
  if (!p0) throw new Error(`No part ${partId}`)
  if (p0.locked) throw new Error('That part is locked')
  const part = p0.shape === 'mesh' ? p0 : convertToMesh(partId)
  if (!part?.mesh) throw new Error('Could not make a mesh of that part')
  let base = part.mesh
  const refine = clamp(Math.round(o.refine ?? 0), 0, 2)
  if (refine) {
    const b = boxOf(base, 0)
    base = refineRegion(base, undefined, refine).mesh
    void b
  }
  const grid: Grid = o.grid ? [clamp(Math.round(o.grid[0]), 2, 8), clamp(Math.round(o.grid[1]), 2, 8), clamp(Math.round(o.grid[2]), 2, 8)] : [4, 4, 4]
  const box = boxOf(base)
  const rest = restPoints(box, grid)
  const axis = o.mirror === undefined ? undefined : ({ x: 0, y: 1, z: 2 } as const)[o.mirror]
  let pts = rest.map((q) => [...q] as V3)
  const used: { index: [number, number, number]; at: V3; delta: V3 }[] = []
  for (const mv of o.moves ?? []) {
    if (!Array.isArray(mv.delta) || mv.delta.length !== 3 || mv.delta.some((n) => typeof n !== 'number' || !Number.isFinite(n))) throw new Error('Each move needs delta [dx, dy, dz] in meters')
    let id = -1
    if (mv.index) {
      const [i, j, k] = mv.index
      if (![i, j, k].every((n, a) => Number.isInteger(n) && n >= 0 && n < grid[a])) throw new Error(`index [i, j, k] must be inside the grid ${grid.join('x')} (0-based)`)
      id = pointIndex(grid, i, j, k)
    } else if (mv.at) {
      let bd = Infinity
      rest.forEach((q, n) => { const d = Math.hypot(q[0] - mv.at![0], q[1] - mv.at![1], q[2] - mv.at![2]); if (d < bd) { bd = d; id = n } })
    } else throw new Error('Each move needs at [x, y, z] (the nearest control point is used) or index [i, j, k]')
    const spacing = Math.max(...box.size.map((s, a) => s / (grid[a] - 1)))
    pts = moveControlPoints(rest, pts, box, [id], mv.delta, typeof mv.radius === 'number' ? Math.max(0, mv.radius) : 0, axis)
    used.push({ index: [id % grid[0], Math.floor(id / grid[0]) % grid[1], Math.floor(id / (grid[0] * grid[1]))], at: rest[id].map(r4) as V3, delta: mv.delta })
    void spacing
  }
  const mesh = (o.moves ?? []).length ? applyLattice(base, box, grid, pts) : base
  if (o.moves?.length || refine) updatePart(partId, { mesh })
  const spacing = box.size.map((s, a) => r4(s / (grid[a] - 1)))
  return {
    grid, spacing_m: spacing, box: { min: box.min.map(r4), size: box.size.map(r4) }, moved_points: movedCount(rest, pts), moves: used, ...(refine ? { refined: refine } : {}),
    ...(o.list ? { points: rest.map((q, n) => ({ index: [n % grid[0], Math.floor(n / grid[0]) % grid[1], Math.floor(n / (grid[0] * grid[1]))], at: q.map(r4) })) } : {}),
    note: 'Control points are on a grid over the part box (x, then y, then z). Moving one bends the whole surface smoothly; radius lets nearby points follow. mirror "x" moves the opposite point the other way.',
  }
}
