/**
 * Upholstery detail on a polygon mesh: a stitched seam (a small groove pressed into the surface along a line) and piping (a thin
 * cord swept along an edge). Pure functions, no store; the panel and the agent call them through modelTrim.ts.
 */
import { boundaryLoops, meshEdges, splitFaces, sweepProfile } from './modelMesh'
import { SIDE_CODE, hasSides, type SideName } from './modelFaces'
import type { PolyMesh } from './modelStudio'
export type V3 = [number, number, number]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a: V3) => Math.hypot(a[0], a[1], a[2])
const norm = (a: V3): V3 => { const l = len(a); return l > 1e-12 ? mul(a, 1 / l) : [0, 1, 0] }
const r4 = (n: number) => Math.round(n * 10000) / 10000
/** A line along the surface: its points in order, and whether it comes back to its start. */
export interface Chain { pts: V3[]; verts: number[]; closed: boolean }
const ekey = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`)
/** Faces on each side of every edge (key a_b with a < b). */
function edgeFaces(m: PolyMesh) {
  const out = new Map<string, number[]>()
  m.f.forEach((f, fi) => f.forEach((a, i) => { const k = ekey(a, f[(i + 1) % f.length]); const l = out.get(k); if (l) l.push(fi); else out.set(k, [fi]) }))
  return out
}
/** Orders edges (numbers from meshEdges) into lines: open ones start at a free end, the rest are loops. */
export function edgeChains(m: PolyMesh, edgeIds: number[]): Chain[] {
  const all = meshEdges(m)
  const next = new Map<number, number[]>()
  for (const id of new Set(edgeIds)) {
    const e = all[id]
    if (!e) continue
    next.set(e[0], [...(next.get(e[0]) ?? []), e[1]]); next.set(e[1], [...(next.get(e[1]) ?? []), e[0]])
  }
  const used = new Set<string>()
  const chains: Chain[] = []
  const walk = (start: number) => {
    const verts = [start]
    let cur = start, closed = false
    for (let guard = 0; guard < 200000; guard++) {
      const nb = (next.get(cur) ?? []).find((x) => !used.has(ekey(cur, x)))
      if (nb === undefined) break
      used.add(ekey(cur, nb))
      if (nb === start) { closed = true; break }
      verts.push(nb); cur = nb
    }
    if (verts.length >= 2) chains.push({ verts, pts: verts.map((i) => m.v[i]), closed })
  }
  for (const [v, ns] of next) if (ns.length === 1) walk(v)
  for (const [v] of next) if ((next.get(v) ?? []).some((x) => !used.has(ekey(v, x)))) walk(v)
  return chains
}
/** Edges where a set of faces ends: one side inside the set, the other not (and, with `within`, in that set of faces). */
export function faceBorderEdges(m: PolyMesh, faces: number[], within?: number[]): number[] {
  const inside = new Set(faces), ok = within ? new Set(within) : null
  const ef = edgeFaces(m)
  const out: number[] = []
  meshEdges(m).forEach(([a, b], id) => {
    const fs = ef.get(ekey(a, b)) ?? []
    if (fs.length !== 2) return
    const n = fs.filter((f) => inside.has(f)).length
    if (n === 1 && (!ok || fs.every((f) => ok.has(f)))) out.push(id)
  })
  return out
}
/** Edges between faces of two sides of a shell (outer|rim = the outer edge of the rim wall, inner|rim = the inner edge). */
export function sideEdges(m: PolyMesh, a: SideName, b: SideName): number[] {
  if (!hasSides(m)) return []
  const ef = edgeFaces(m)
  const ca = SIDE_CODE[a], cb = SIDE_CODE[b]
  const out: number[] = []
  meshEdges(m).forEach(([x, y], id) => {
    const fs = ef.get(ekey(x, y)) ?? []
    if (fs.length === 2 && ((m.side![fs[0]] === ca && m.side![fs[1]] === cb) || (m.side![fs[0]] === cb && m.side![fs[1]] === ca))) out.push(id)
  })
  return out
}
/** Where a plane cuts the surface, as lines lying exactly on it (only `faces` when given). */
export function planeSection(m: PolyMesh, point: V3, normal: V3, faces?: number[]): Chain[] {
  const nn = norm(normal)
  const dist = (p: V3) => { const d = dot(sub(p, point), nn); return Math.abs(d) < 1e-9 ? 1e-9 : d }
  const key = (p: V3) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)}`
  const pos = new Map<string, V3>()
  const nbr = new Map<string, Set<string>>()
  const link = (a: V3, b: V3) => {
    const ka = key(a), kb = key(b)
    if (ka === kb) return
    pos.set(ka, a); pos.set(kb, b)
    ;(nbr.get(ka) ?? nbr.set(ka, new Set()).get(ka)!).add(kb)
    ;(nbr.get(kb) ?? nbr.set(kb, new Set()).get(kb)!).add(ka)
  }
  const cross = (a: V3, b: V3, da: number, db: number): V3 => add(a, mul(sub(b, a), da / (da - db)))
  for (const fi of faces ?? m.f.map((_, i) => i)) {
    const f = m.f[fi]
    for (let i = 1; i < f.length - 1; i++) {
      const t = [m.v[f[0]], m.v[f[i]], m.v[f[i + 1]]], d = t.map(dist)
      const pts: V3[] = []
      for (let k = 0; k < 3; k++) { const j = (k + 1) % 3; if (d[k] * d[j] < 0) pts.push(cross(t[k], t[j], d[k], d[j])) }
      if (pts.length === 2) link(pts[0], pts[1])
    }
  }
  const done = new Set<string>()
  const chains: Chain[] = []
  const walk = (start: string) => {
    const ks = [start]
    let cur = start, closed = false
    for (let guard = 0; guard < 200000; guard++) {
      const nx = [...(nbr.get(cur) ?? [])].find((k) => !done.has(`${cur}|${k}`) && !done.has(`${k}|${cur}`))
      if (nx === undefined) break
      done.add(`${cur}|${nx}`)
      if (nx === start) { closed = true; break }
      ks.push(nx); cur = nx
    }
    if (ks.length >= 2) chains.push({ verts: [], pts: ks.map((k) => pos.get(k)!), closed })
  }
  for (const [k, ns] of nbr) if (ns.size === 1) walk(k)
  for (const [k] of nbr) if ([...(nbr.get(k) ?? [])].some((x) => !done.has(`${k}|${x}`) && !done.has(`${x}|${k}`))) walk(k)
  return chains
}
/**
 * The faces of a region, with the faces along its border split smaller (up to 3 times, until about 1.5 widths across), so the
 * border follows the region closely instead of stepping along big faces. `pick` selects the faces of a mesh by the region.
 */
export function refineToRegion(m: PolyMesh, pick: (m: PolyMesh) => number[], allow: number[] | undefined, width: number): { mesh: PolyMesh; faces: number[] } {
  let mesh = m
  let allowed = allow ? new Set(allow) : null
  let sel = pick(mesh).filter((f) => !allowed || allowed.has(f))
  for (let level = 0; level < 3 && sel.length; level++) {
    const edges = meshEdges(mesh)
    const ef = edgeFaces(mesh)
    const border = faceBorderEdges(mesh, sel, allowed ? [...allowed] : undefined)
    const adj = new Set<number>()
    for (const id of border) for (const f of ef.get(ekey(edges[id][0], edges[id][1])) ?? []) adj.add(f)
    if (!adj.size) break
    const size = [...adj].reduce((s, f) => s + faceSize(mesh, mesh.f[f]), 0) / adj.size
    if (size <= width * 1.5) break
    if (mesh.f.length + adj.size * 4 > 90000) break
    const r = splitWithParents(mesh, [...adj])
    if (allowed) { const was = allowed; allowed = new Set(r.parents.flatMap((p, i) => (was.has(p) ? [i] : []))) }
    mesh = r.mesh
    sel = pick(mesh).filter((f) => !allowed || allowed.has(f))
  }
  return { mesh, faces: sel }
}
// ---------- Seam: a groove along a line ----------
export interface GrooveOptions {
  /** Width of the groove in meters (the whole dip, edge to edge). */
  width: number
  /** How deep it is pressed in, meters. */
  depth: number
  /** Only these faces are pressed (one skin of a shell); default every face. */
  faces?: number[]
  /** Material slot for the faces in the groove (a darker thread), if any. */
  slot?: string
  /** Pull the line onto the surface first (for a path drawn in space). */
  snap?: boolean
}
function triCloser(p: V3, a: V3, b: V3, c: V3): V3 {
  // Closest point on a triangle (Ericson, Real-Time Collision Detection).
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a)
  const d1 = dot(ab, ap), d2 = dot(ac, ap)
  if (d1 <= 0 && d2 <= 0) return a
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp)
  if (d3 >= 0 && d4 <= d3) return b
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, mul(ab, d1 / (d1 - d3)))
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp)
  if (d6 >= 0 && d5 <= d6) return c
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, mul(ac, d2 / (d2 - d6)))
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return add(b, mul(sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6))))
  const den = 1 / (va + vb + vc)
  return add(a, add(mul(ab, vb * den), mul(ac, vc * den)))
}
/** The point of the allowed faces nearest to p. */
function nearestOnSurface(m: PolyMesh, p: V3, faces: number[]): V3 {
  let best: V3 = p, bd = Infinity
  for (const fi of faces) {
    const f = m.f[fi]
    for (let i = 1; i < f.length - 1; i++) {
      const q = triCloser(p, m.v[f[0]], m.v[f[i]], m.v[f[i + 1]])
      const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2
      if (d < bd) { bd = d; best = q }
    }
  }
  return best
}
/** Points every `step` meters along a line (closed lines come back to the start). */
export function densify(pts: V3[], closed: boolean, step: number): V3[] {
  const line = closed ? [...pts, pts[0]] : pts
  const out: V3[] = []
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1], n = Math.max(1, Math.ceil(len(sub(b, a)) / step))
    for (let k = 0; k < n; k++) out.push(add(a, mul(sub(b, a), k / n)))
  }
  if (!closed) out.push(line[line.length - 1])
  return out
}
/** Rounds the corners of a line (Chaikin): a border that steps along face edges becomes a smooth curve. Open lines keep their ends. */
export function smoothChain(pts: V3[], closed: boolean, rounds = 2): V3[] {
  let p = pts
  for (let r = 0; r < rounds; r++) {
    if (p.length < 3) break
    const out: V3[] = []
    const n = p.length, last = closed ? n : n - 1
    if (!closed) out.push(p[0])
    for (let i = 0; i < last; i++) {
      const a = p[i], b = p[(i + 1) % n]
      out.push(add(mul(a, 0.75), mul(b, 0.25)), add(mul(a, 0.25), mul(b, 0.75)))
    }
    if (!closed) out.push(p[n - 1])
    p = out
  }
  return p
}
/** Splits faces and says which old face every new face came from (so sides and zones follow exactly). */
export function splitWithParents(m: PolyMesh, faces: number[]): { mesh: PolyMesh; parents: number[] } {
  const chosen = new Set(faces.filter((i) => m.f[i]))
  const r = splitFaces(m, [...chosen]).mesh
  const parents = m.f.flatMap((f, fi) => (chosen.has(fi) ? f.map(() => fi) : [fi]))
  return { mesh: { ...r, ...(m.side?.length === m.f.length ? { side: parents.map((p) => m.side![p]) } : {}), ...(m.slot?.length === m.f.length ? { slot: parents.map((p) => m.slot![p]) } : {}) }, parents }
}
class Grid {
  private cells = new Map<string, V3[]>()
  constructor(pts: V3[], private cell: number) { for (const p of pts) { const k = this.key(p); const l = this.cells.get(k); if (l) l.push(p); else this.cells.set(k, [p]) } }
  private key(p: V3) { return `${Math.floor(p[0] / this.cell)},${Math.floor(p[1] / this.cell)},${Math.floor(p[2] / this.cell)}` }
  /** The nearest point within `reach` and its distance (else distance Infinity). */
  nearest(p: V3, reach: number): { d: number; q: V3 } {
    const c = this.cell, x = Math.floor(p[0] / c), y = Math.floor(p[1] / c), z = Math.floor(p[2] / c), r = Math.ceil(reach / c)
    let best = Infinity, who: V3 = p
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) for (const q of this.cells.get(`${x + i},${y + j},${z + k}`) ?? []) {
      const d = len(sub(p, q))
      if (d < best) { best = d; who = q }
    }
    return best <= reach ? { d: best, q: who } : { d: Infinity, q: p }
  }
  /** Distance to the nearest point within `reach` (else Infinity). */
  near(p: V3, reach: number): number { return this.nearest(p, reach).d }
}
const faceSize = (m: PolyMesh, f: number[]) => { let s = 0; f.forEach((a, i) => { s = Math.max(s, len(sub(m.v[a], m.v[f[(i + 1) % f.length]]))) }); return s }
const faceCenter = (m: PolyMesh, f: number[]): V3 => mul(f.reduce((s, i) => add(s, m.v[i]), [0, 0, 0] as V3), 1 / f.length)
/**
 * Presses a groove along lines on the surface: the faces near the line are split until they are small enough to show a groove of
 * this width, then the points within half the width are pushed inward, deepest on the line and fading smoothly to the sides.
 * Only the allowed faces move, so one skin of a shell can be sewn while the other stays smooth.
 */
export function grooveAlong(m: PolyMesh, lines: { pts: V3[]; closed?: boolean }[], o: GrooveOptions): { mesh: PolyMesh; refined: number; moved: number; grooveFaces: number } {
  if (!(o.width > 0.0005)) throw new Error('width must be above 0.5 mm (0.001 = 1 mm)')
  if (!(o.depth > 0)) throw new Error('depth must be above 0')
  if (o.depth > o.width * 2) throw new Error('A groove deeper than twice its width would tear the surface: use a smaller depth or a wider groove')
  if (!lines.length || lines.every((l) => l.pts.length < 2)) throw new Error('The line needs at least 2 points')
  const half = o.width / 2
  let mesh: PolyMesh = { ...m, v: m.v.map((p) => [...p] as V3), f: m.f.map((f) => [...f]) }
  let allowed = new Set(o.faces ?? m.f.map((_, i) => i))
  if (!allowed.size) throw new Error('No faces to press the groove into')
  // 1. The line as dense points lying on the surface.
  let samples: V3[] = []
  const step = Math.max(o.width / 4, 0.0015)
  for (const l of lines) if (l.pts.length >= 2) samples.push(...densify(l.pts, !!l.closed, step))
  if (samples.length > 6000) throw new Error('The line is too long for this groove width; use a wider groove or a shorter line')
  if (o.snap) { const fl = [...allowed]; samples = samples.map((p) => nearestOnSurface(mesh, p, fl)) }
  const grid = new Grid(samples, Math.max(half * 2, 0.004))
  // 2. Small faces near the line, so the groove has points to move.
  const target = Math.max(o.width * 0.5, 0.003)
  let refined = 0
  for (let level = 0; level < 5; level++) {
    const pick: number[] = []
    mesh.f.forEach((f, fi) => {
      if (!allowed.has(fi)) return
      const size = faceSize(mesh, f)
      if (size <= target) return
      if (grid.near(faceCenter(mesh, f), half * 2 + size) !== Infinity) pick.push(fi)
    })
    if (!pick.length) break
    if (mesh.f.length + pick.length * 4 > 90000) throw new Error('The surface would get too dense: use a wider groove, or a shorter line')
    const r = splitWithParents(mesh, pick)
    const was = allowed
    allowed = new Set(r.parents.flatMap((p, i) => (was.has(p) ? [i] : [])))
    mesh = r.mesh
    refined += pick.length
  }
  // 3. Push the points near the line inward along the surface normal (of the allowed faces only).
  const normal: V3[] = mesh.v.map(() => [0, 0, 0] as V3)
  for (const fi of allowed) {
    const f = mesh.f[fi]
    let x = 0, y = 0, z = 0
    f.forEach((a, i) => { const p = mesh.v[a], q = mesh.v[f[(i + 1) % f.length]]; x += (p[1] - q[1]) * (p[2] + q[2]); y += (p[2] - q[2]) * (p[0] + q[0]); z += (p[0] - q[0]) * (p[1] + q[1]) })
    for (const i of f) normal[i] = add(normal[i], [x, y, z])
  }
  const used = new Set<number>()
  for (const fi of allowed) for (const i of mesh.f[fi]) used.add(i)
  const weight = new Map<number, number>()
  const v = mesh.v.map((p) => [...p] as V3)
  let moved = 0
  // Points close to the line are drawn onto it first, so the bottom of the groove is a real line of points (and reaches the full depth).
  const snapR = Math.min(half * 0.8, target * 0.5)
  for (const i of used) {
    const { d: d0, q } = grid.nearest(mesh.v[i], snapR)
    if (d0 !== Infinity) { v[i] = q; mesh.v[i] = q }
  }
  for (const i of used) {
    const d = grid.near(mesh.v[i], half)
    if (d === Infinity) continue
    const t = d / half
    const w = 0.5 * (1 + Math.cos(Math.PI * t))
    if (w < 0.02) continue
    const n = norm(normal[i])
    v[i] = add(mesh.v[i], mul(n, -o.depth * w)).map(r4) as V3
    weight.set(i, w); moved++
  }
  if (!moved) throw new Error('The line is not on the surface (or not on the chosen side): no points were close enough to press in')
  let out: PolyMesh = { ...mesh, v, smooth: true }
  // 4. The faces down in the groove get their own material (a darker thread).
  let grooveFaces = 0
  if (o.slot) {
    const slot = out.slot?.length === out.f.length ? [...out.slot] : out.f.map(() => '')
    for (const fi of allowed) {
      const w = out.f[fi].reduce((s, i) => s + (weight.get(i) ?? 0), 0) / out.f[fi].length
      if (w > 0.45) { slot[fi] = o.slot; grooveFaces++ }
    }
    out = { ...out, slot }
  }
  return { mesh: out, refined, moved, grooveFaces }
}
// ---------- Piping: a cord along an edge ----------
/** Outward normal of every vertex from the faces around it (only `faces` when given). */
export function vertexOutward(m: PolyMesh, faces?: number[]): V3[] {
  const n: V3[] = m.v.map(() => [0, 0, 0] as V3)
  for (const fi of faces ?? m.f.map((_, i) => i)) {
    const f = m.f[fi]
    let x = 0, y = 0, z = 0
    f.forEach((a, i) => { const p = m.v[a], q = m.v[f[(i + 1) % f.length]]; x += (p[1] - q[1]) * (p[2] + q[2]); y += (p[2] - q[2]) * (p[0] + q[0]); z += (p[0] - q[0]) * (p[1] + q[1]) })
    for (const i of f) n[i] = add(n[i], [x, y, z])
  }
  return n.map(norm)
}
/** The rim of a shell as lines: the outer edge, the inner edge, or the middle of the wall. Open surfaces use their open edge. */
export function rimChains(m: PolyMesh, which: 'outer' | 'inner' | 'middle'): Chain[] {
  if (!hasSides(m)) {
    const loops = boundaryLoops(m)
    if (!loops.length) throw new Error('This part has no rim: it needs an open edge, or a shell (model_shell) with its opening')
    return loops.map((l) => ({ verts: l.verts, pts: l.verts.map((i) => m.v[i]), closed: true }))
  }
  const outer = edgeChains(m, sideEdges(m, 'outer', 'rim')), inner = edgeChains(m, sideEdges(m, 'inner', 'rim'))
  if (which === 'outer') return outer
  if (which === 'inner') return inner
  const pool = inner.flatMap((c) => c.pts)
  if (!pool.length) return outer
  return outer.map((c) => ({ ...c, pts: c.pts.map((p) => { let best = pool[0], bd = Infinity; for (const q of pool) { const d = len(sub(p, q)); if (d < bd) { bd = d; best = q } } return mul(add(p, best), 0.5) }) }))
}
export interface PipingOptions {
  /** Radius of the cord, meters (0.004 = a 8 mm cord). */
  radius: number
  /** How far it sits out of the surface along the normal, meters (0 = centered on the edge). */
  offset?: number
  /** Sides around the cord (default 12). */
  segments?: number
  /** Faces whose normals decide which way is out (one skin); default all. */
  faces?: number[]
}
/** One mesh with a cord along every line. Points are in the mesh's own space. */
export function pipingMesh(m: PolyMesh, chains: Chain[], o: PipingOptions): PolyMesh {
  if (!(o.radius > 0.0004)) throw new Error('radius must be above 0.4 mm (0.004 = a cord 8 mm thick)')
  if (!chains.length) throw new Error('No edge to run the piping along')
  const n = vertexOutward(m, o.faces)
  const parts: PolyMesh[] = []
  for (const c of chains) {
    const pts = c.pts.map((p, k) => (o.offset ? add(p, mul(n[c.verts[k]] ?? [0, 0, 0], o.offset)) : p).map(r4) as V3)
    if (pts.length < (c.closed ? 3 : 2)) continue
    parts.push(sweepProfile({ rx: o.radius, rz: o.radius }, pts, { closed: c.closed, segments: o.segments ?? 12, caps: !c.closed, curveSamples: 0 }))
  }
  if (!parts.length) throw new Error('The line is too short for piping')
  const v: V3[] = [], f: number[][] = []
  for (const p of parts) { const base = v.length; v.push(...p.v); f.push(...p.f.map((x) => x.map((i) => i + base))) }
  return { v, f, smooth: true }
}
