/**
 * Mesh tools for organic shapes in Model mode: lofted shells, swept tubes, subdivision, shell thickness,
 * and deformers (soft move, scale, bend, taper, twist, displace, relax). Pure functions on PolyMesh,
 * no store, so the Model editor and the agent share them.
 */
import * as THREE from 'three'
import type { PolyMesh } from './modelStudio'
import { tagShell } from './modelFaces'

export type V3 = [number, number, number]
const r4 = (n: number) => Math.round(n * 10000) / 10000
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = (a: V3) => Math.hypot(a[0], a[1], a[2])
const norm = (a: V3): V3 => { const l = len(a); return l > 1e-12 ? mul(a, 1 / l) : [0, 1, 0] }
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
const AX = { x: 0, y: 1, z: 2 } as const
export type Axis = keyof typeof AX
const clone = (m: PolyMesh): PolyMesh => ({ v: m.v.map((p) => [...p] as V3), f: m.f.map((f) => [...f]), ...(m.smooth ? { smooth: true } : {}), ...(m.side?.length === m.f.length ? { side: [...m.side] } : {}), ...(m.slot?.length === m.f.length ? { slot: [...m.slot] } : {}) })
const round = (m: PolyMesh): PolyMesh => ({ ...m, v: m.v.map((p) => [r4(p[0]), r4(p[1]), r4(p[2])] as V3) })

/** Face normal (Newell) of a vertex loop. */
function faceNormal(m: PolyMesh, f: number[]): V3 {
  let x = 0, y = 0, z = 0
  for (let i = 0; i < f.length; i++) {
    const a = m.v[f[i]], b = m.v[f[(i + 1) % f.length]]
    x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1])
  }
  return norm([x, y, z])
}
const centroid = (m: PolyMesh, f: number[]): V3 => mul(f.reduce((s, i) => add(s, m.v[i]), [0, 0, 0] as V3), 1 / f.length)

export function bounds(m: PolyMesh) {
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity]
  for (const p of m.v) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], p[a]); max[a] = Math.max(max[a], p[a]) }
  return { min: min.map(r4) as V3, max: max.map(r4) as V3, size: [0, 1, 2].map((a) => r4(max[a] - min[a])) as V3 }
}

// ---------- Shapes ----------
export interface Section {
  /** Position along the loft axis (meters). For axis "y" this is the height. */
  y: number
  /** Half size along the first / second in-plane axis (axis y: x and z; axis z: x and y; axis x: y and z). */
  rx: number
  rz: number
  cx?: number
  cz?: number
  /** Superellipse exponent: 2 = ellipse, 4 = rounded square, <2 = pinched. */
  n?: number
  /** A free outline instead of an ellipse: closed polygon [[a, b], ...] in the section plane (same axes as rx, rz). Sections may have different point counts. */
  points?: [number, number][]
}
export type Caps = 'both' | 'top' | 'bottom' | 'none'
export type LoftAxis = 'x' | 'y' | 'z'

/** Resamples a closed outline to `seg` points, counter-clockwise, starting where the ray from its center along +a crosses it. */
function resampleOutline(pts: [number, number][], seg: number): [number, number][] {
  let p = pts.filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1]))
  if (p.length > 1 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p = p.slice(0, -1)
  if (p.length < 3) throw new Error('A section outline needs at least 3 points')
  let area = 0
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; area += a[0] * b[1] - b[0] * a[1] }
  if (area < 0) p = [...p].reverse()
  const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cy = p.reduce((s, q) => s + q[1], 0) / p.length
  // Arc-length position of the start (ray crossing upward through b = cy at a > cx).
  const lens: number[] = []
  let total = 0
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; lens.push(Math.hypot(b[0] - a[0], b[1] - a[1])); total += lens[i] }
  if (total < 1e-9) throw new Error('A section outline is degenerate')
  let start = 0, bestA = -Infinity, acc = 0
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length]
    if (a[1] <= cy && b[1] > cy) {
      const u = (cy - a[1]) / (b[1] - a[1])
      const x = a[0] + (b[0] - a[0]) * u
      if (x >= cx && x > bestA) { bestA = x; start = acc + lens[i] * u }
    }
    acc += lens[i]
  }
  const at = (d: number): [number, number] => {
    let t = ((d % total) + total) % total
    for (let i = 0; i < p.length; i++) {
      if (t <= lens[i] || i === p.length - 1) {
        const a = p[i], b = p[(i + 1) % p.length], u = lens[i] > 0 ? Math.min(1, t / lens[i]) : 0
        return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
      }
      t -= lens[i]
    }
    return p[0]
  }
  return Array.from({ length: seg }, (_, k) => at(start + (total * k) / seg))
}

/**
 * A smooth shell through cross-sections, in order along the axis. Each section is a superellipse (rx, rz, n)
 * or a free outline (points), so a bowl, a seat shell, a vase, a tapered pillow or a high wrap-around backrest
 * is a handful of numbers. axis "y" (default) lofts upward with sections in the x-z plane; axis "z" lofts front
 * to back with sections in the x-y plane (a backrest, an arm); axis "x" lofts side to side with sections in y-z.
 */
export function loftMesh(sections: Section[], segments = 32, caps: Caps = 'both', axis: LoftAxis = 'y'): PolyMesh {
  const secs = [...sections].filter((s) => Number.isFinite(s.y)).sort((a, b) => a.y - b.y)
  if (secs.length < 2) throw new Error('A loft needs at least 2 sections')
  const seg = clamp(Math.round(segments), 6, 96)
  const v: V3[] = []
  for (const s of secs) {
    const ca = s.cx ?? 0, cb = s.cz ?? 0
    if (s.points) {
      for (const [a, b] of resampleOutline(s.points, seg)) v.push([ca + a, s.y, cb + b])
      continue
    }
    const e = 2 / clamp(s.n ?? 2, 0.5, 20)
    const rx = Math.max(0.002, Math.abs(s.rx)), rz = Math.max(0.002, Math.abs(s.rz))
    for (let k = 0; k < seg; k++) {
      const t = (2 * Math.PI * k) / seg
      const c = Math.cos(t), sn = Math.sin(t)
      v.push([ca + rx * Math.sign(c) * Math.abs(c) ** e, s.y, cb + rz * Math.sign(sn) * Math.abs(sn) ** e])
    }
  }
  const f: number[][] = []
  for (let i = 0; i < secs.length - 1; i++) {
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg
      f.push([i * seg + k, (i + 1) * seg + k, (i + 1) * seg + k2, i * seg + k2])
    }
  }
  const ring = (i: number) => Array.from({ length: seg }, (_, k) => i * seg + k)
  const mesh: PolyMesh = { v, f, smooth: true }
  if (caps === 'both' || caps === 'bottom') f.push(ring(0).reverse())
  if (caps === 'both' || caps === 'top') f.push(ring(secs.length - 1))
  // Make the side walls point outward (away from their own section's center), then the caps along the axis.
  const q = mesh.f[0]
  const cq = centroid(mesh, q)
  const ringCenter = centroid(mesh, ring(0))
  if (dot(faceNormal(mesh, q), sub(cq, [ringCenter[0], cq[1], ringCenter[2]])) < 0) mesh.f = mesh.f.map((x) => [...x].reverse())
  const sideCount = (secs.length - 1) * seg
  mesh.f = mesh.f.map((face, i) => {
    if (i < sideCount) return face
    const up = dot(faceNormal(mesh, face), [0, 1, 0])
    const isTop = centroid(mesh, face)[1] > (secs[0].y + secs[secs.length - 1].y) / 2
    return (isTop ? up < 0 : up > 0) ? [...face].reverse() : face
  })
  if (axis === 'y') return round(mesh)
  // Swap coordinates to put the loft along another axis; a swap mirrors the mesh, so the faces are flipped back.
  const swapped: V3[] = mesh.v.map((p) => (axis === 'z' ? [p[0], p[2], p[1]] : [p[1], p[0], p[2]]) as V3)
  return round({ ...mesh, v: swapped, f: mesh.f.map((x) => [...x].reverse()) })
}

/** Catmull-Rom curve through the points, sampled at `samples` evenly spaced parameters (a smooth bent leg from 3-4 points). */
export function smoothPath(path: V3[], samples: number): V3[] {
  const n = path.length
  if (n < 3) return path
  const m = clamp(Math.round(samples), n, 200)
  const P = (i: number) => path[clamp(i, 0, n - 1)]
  return Array.from({ length: m }, (_, k) => {
    const t = (k / (m - 1)) * (n - 1)
    const i = Math.min(n - 2, Math.floor(t)), u = t - i
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2)
    return [0, 1, 2].map((a) => 0.5 * (2 * p1[a] + (-p0[a] + p2[a]) * u + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * u * u + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * u ** 3)) as V3
  })
}

/** A tube along a 3D path with a radius per point (number, or [rx, rz] for an oval): legs, rails, handles, curved arms. */
export function sweepMesh(path0: V3[], radii: number | (number | [number, number])[] = 0.02, segments = 16, caps = true, curveSamples = 0): PolyMesh {
  if (path0.length < 2) throw new Error('A sweep needs at least 2 path points')
  // curveSamples > 0 bends the path through its points as a smooth curve; radii given per point follow the curve.
  const path = curveSamples > 0 ? smoothPath(path0, curveSamples) : path0
  const seg = clamp(Math.round(segments), 4, 64)
  const n = path.length
  const rAt = (i: number): [number, number] => {
    let r: number | [number, number]
    if (typeof radii === 'number') r = radii
    else if (radii.length === n) r = radii[i]
    else { const t = i / (n - 1) * (radii.length - 1); const a = Math.floor(t), b = Math.min(radii.length - 1, a + 1); const u = t - a
      const ra = radii[a], rb = radii[b]
      const pa: [number, number] = typeof ra === 'number' ? [ra, ra] : ra, pb: [number, number] = typeof rb === 'number' ? [rb, rb] : rb
      return [pa[0] + (pb[0] - pa[0]) * u, pa[1] + (pb[1] - pa[1]) * u].map((x) => Math.max(0.001, x)) as [number, number] }
    return typeof r === 'number' ? [Math.max(0.001, r), Math.max(0.001, r)] : [Math.max(0.001, r[0]), Math.max(0.001, r[1])]
  }
  const T = path.map((p, i) => norm(sub(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)]) as V3))
  // Parallel transport keeps the rings from twisting.
  let N: V3 = Math.abs(T[0][1]) < 0.95 ? norm(cross(T[0], [0, 1, 0])) : norm(cross(T[0], [1, 0, 0]))
  const v: V3[] = []
  for (let i = 0; i < n; i++) {
    if (i > 0) N = norm(sub(N, mul(T[i], dot(N, T[i]))))
    const B = cross(T[i], N)
    const [rx, rz] = rAt(i)
    for (let k = 0; k < seg; k++) {
      const t = (2 * Math.PI * k) / seg
      v.push(add(path[i], add(mul(N, rx * Math.cos(t)), mul(B, rz * Math.sin(t)))))
    }
  }
  const f: number[][] = []
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) { const k2 = (k + 1) % seg; f.push([i * seg + k, (i + 1) * seg + k, (i + 1) * seg + k2, i * seg + k2]) }
  const mesh: PolyMesh = { v, f, smooth: true }
  const q = f[0]
  const cq = centroid(mesh, q)
  if (dot(faceNormal(mesh, q), sub(cq, path[0])) < 0) mesh.f = mesh.f.map((x) => [...x].reverse())
  if (caps) {
    const ringIdx = (i: number) => Array.from({ length: seg }, (_, k) => i * seg + k)
    const start = ringIdx(0), end = ringIdx(n - 1)
    const sOut = mul(T[0], -1), eOut = T[n - 1]
    for (const [loop, out] of [[start, sOut], [end, eOut]] as [number[], V3][]) {
      mesh.f.push(dot(faceNormal(mesh, loop), out) < 0 ? [...loop].reverse() : loop)
    }
  }
  return round(mesh)
}

// ---------- Subdivision ----------
/** Adds points without changing the shape: every face is split into quads around its center and edge midpoints. */
export function subdivideFlat(mesh: PolyMesh, levels = 1): PolyMesh {
  let m = clone(mesh)
  for (let lv = 0; lv < clamp(Math.round(levels), 1, 3); lv++) {
    if (m.f.reduce((s, f) => s + f.length, 0) > 80000) throw new Error('The mesh is already dense; adding more points would be too heavy')
    const v = m.v.map((p) => [...p] as V3)
    const mids = new Map<string, number>()
    const midOf = (a: number, b: number) => {
      const k = a < b ? `${a}_${b}` : `${b}_${a}`
      let i = mids.get(k)
      if (i === undefined) { i = v.length; v.push(mul(add(m.v[a], m.v[b]), 0.5)); mids.set(k, i) }
      return i
    }
    const f: number[][] = []
    const side: NonNullable<PolyMesh['side']> = [], slot: string[] = []
    const hasSide = m.side?.length === m.f.length, hasSlot = m.slot?.length === m.f.length
    m.f.forEach((face, fi) => {
      const c = v.length
      v.push(centroid(m, face))
      const mid = face.map((a, i) => midOf(a, face[(i + 1) % face.length]))
      face.forEach((a, i) => {
        f.push([a, mid[i], c, mid[(i - 1 + face.length) % face.length]])
        if (hasSide) side.push(m.side![fi])
        if (hasSlot) slot.push(m.slot![fi])
      })
    })
    m = { v, f, ...(m.smooth ? { smooth: true } : {}), ...(hasSide ? { side } : {}), ...(hasSlot ? { slot } : {}) }
  }
  return round(m)
}
/** Catmull-Clark subdivision: every level quadruples the faces and rounds the surface (open edges stay put). */
export function subdivide(mesh: PolyMesh, levels = 1, creases?: Set<string>): PolyMesh {
  let m = clone(mesh)
  // Creased edges ('a_b', a < b) stay sharp: they are treated like open edges at every level.
  let cr = new Set(creases ?? [])
  for (let lv = 0; lv < clamp(Math.round(levels), 1, 4); lv++) {
    if (m.f.length * 4 > 80000) throw new Error('The mesh is already dense; subdividing again would be too heavy')
    const nv = m.v.length
    const facePt = m.f.map((f) => centroid(m, f))
    const edges = new Map<string, { a: number; b: number; faces: number[]; k: string }>()
    const key = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`)
    m.f.forEach((f, fi) => f.forEach((a, i) => {
      const b = f[(i + 1) % f.length]
      const k = key(a, b)
      const e = edges.get(k) ?? { a, b, faces: [], k }
      e.faces.push(fi)
      edges.set(k, e)
    }))
    const edgeIdx = new Map<string, number>()
    const nv2: V3[] = m.v.map((p) => p)
    const facePtIdx = m.f.map((_, fi) => nv + fi)
    nv2.push(...facePt)
    for (const [k, e] of edges) {
      const mid = mul(add(m.v[e.a], m.v[e.b]), 0.5)
      const p = e.faces.length === 2 && !cr.has(k) ? mul(add(add(m.v[e.a], m.v[e.b]), add(facePt[e.faces[0]], facePt[e.faces[1]])), 0.25) : mid
      edgeIdx.set(k, nv2.length)
      nv2.push(p)
    }
    // Move the original vertices.
    const vf: number[][] = m.v.map(() => []), ve: string[][] = m.v.map(() => [])
    m.f.forEach((f, fi) => f.forEach((a) => vf[a].push(fi)))
    for (const [k, e] of edges) { ve[e.a].push(k); ve[e.b].push(k) }
    const moved = m.v.map((P, i) => {
      const es = ve[i].map((k) => edges.get(k)!)
      const boundary = es.filter((e) => e.faces.length !== 2 || cr.has(e.k))
      if (boundary.length >= 3) return P
      if (boundary.length === 2) {
        const nb = boundary.map((e) => m.v[e.a === i ? e.b : e.a])
        return mul(add(mul(P, 6), add(nb[0], nb[1])), 1 / 8)
      }
      if ((boundary.length === 1 && boundary[0].faces.length !== 2) || !vf[i].length) return P
      const n = vf[i].length
      const Q = mul(vf[i].reduce((s, fi) => add(s, facePt[fi]), [0, 0, 0] as V3), 1 / n)
      const R = mul(es.reduce((s, e) => add(s, mul(add(m.v[e.a], m.v[e.b]), 0.5)), [0, 0, 0] as V3), 1 / es.length)
      return mul(add(add(Q, mul(R, 2)), mul(P, n - 3)), 1 / n)
    })
    for (let i = 0; i < nv; i++) nv2[i] = moved[i]
    const faces: number[][] = []
    m.f.forEach((f, fi) => f.forEach((a, i) => {
      const prev = f[(i - 1 + f.length) % f.length], next = f[(i + 1) % f.length]
      faces.push([a, edgeIdx.get(key(a, next))!, facePtIdx[fi], edgeIdx.get(key(prev, a))!])
    }))
    const next = new Set<string>()
    for (const k of cr) { const e = edges.get(k); if (!e) continue; const mi = edgeIdx.get(k)!; next.add(key(e.a, mi)); next.add(key(e.b, mi)) }
    cr = next
    // Each new quad belongs to the face it grew from, so the inner/outer side and the material zone carry over exactly.
    const parent = m.f.flatMap((f, fi) => f.map(() => fi))
    m = { v: nv2, f: faces, smooth: true, ...(m.side ? { side: parent.map((i) => m.side![i]) } : {}), ...(m.slot ? { slot: parent.map((i) => m.slot![i]) } : {}) }
  }
  return round(m)
}

// ---------- Thickness and faces ----------
/** Vertex normals, area weighted. */
function vertexNormals(m: PolyMesh): V3[] {
  const n: V3[] = m.v.map(() => [0, 0, 0])
  for (const f of m.f) {
    let x = 0, y = 0, z = 0
    for (let i = 0; i < f.length; i++) { const a = m.v[f[i]], b = m.v[f[(i + 1) % f.length]]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]) }
    for (const i of f) n[i] = add(n[i], [x, y, z])
  }
  return n.map(norm)
}
/**
 * Gives a surface thickness (upholstery shell, bowl wall, cushion skin). offset: -1 grows inward from the
 * surface, 1 outward, 0 both ways. Open edges get a rim wall; a closed mesh becomes hollow.
 */
export function solidify(mesh: PolyMesh, thickness: number, offset = -1): PolyMesh {
  const t = Math.max(0.001, Math.abs(thickness))
  const o = clamp(offset, -1, 1)
  const out = t * (o + 1) / 2
  const inn = out - t
  const N = vertexNormals(mesh)
  const nv = mesh.v.length
  const v: V3[] = [...mesh.v.map((p, i) => add(p, mul(N[i], out))), ...mesh.v.map((p, i) => add(p, mul(N[i], inn)))]
  const f: number[][] = [...mesh.f.map((x) => [...x]), ...mesh.f.map((x) => [...x].reverse().map((i) => i + nv))]
  const directed = new Set<string>()
  for (const face of mesh.f) face.forEach((a, i) => directed.add(`${a}_${face[(i + 1) % face.length]}`))
  for (const face of mesh.f) face.forEach((a, i) => {
    const b = face[(i + 1) % face.length]
    if (!directed.has(`${b}_${a}`)) f.push([b, a, a + nv, b + nv])
  })
  return tagShell(mesh, round({ v, f, smooth: mesh.smooth }))
}
/** Removes faces (open a sphere into a bowl) and any vertices no face uses. */
export function deleteFaces(mesh: PolyMesh, faces: number[]): PolyMesh {
  const gone = new Set(faces)
  const keep = mesh.f.filter((_, i) => !gone.has(i))
  const used = new Map<number, number>()
  const v: V3[] = []
  const f = keep.map((face) => face.map((i) => {
    if (!used.has(i)) { used.set(i, v.length); v.push(mesh.v[i]) }
    return used.get(i)!
  }))
  return { v, f, smooth: mesh.smooth }
}

// ---------- Rims: boundary loops, a thick rolled edge, a rim shaped by a curve ----------
export interface BoundaryLoop { /** Points in order around the loop. */ verts: number[]; /** Edge numbers (see meshEdges) of the loop. */ edges: number[] }
/** The open edges of a surface, as closed loops (the mouth of a bowl, the rim of a shell). Empty for a closed solid. */
export function boundaryLoops(m: PolyMesh): BoundaryLoop[] {
  const directed = new Set<string>()
  for (const f of m.f) f.forEach((a, i) => directed.add(`${a}_${f[(i + 1) % f.length]}`))
  const next = new Map<number, number[]>()
  for (const f of m.f) f.forEach((a, i) => { const b = f[(i + 1) % f.length]; if (!directed.has(`${b}_${a}`)) next.set(a, [...(next.get(a) ?? []), b]) })
  const edgeIdx = new Map<string, number>()
  meshEdges(m).forEach(([a, b], i) => edgeIdx.set(`${a}_${b}`, i))
  const used = new Set<string>()
  const loops: BoundaryLoop[] = []
  for (const [start, outs] of next) {
    for (const first of outs) {
      if (used.has(`${start}_${first}`)) continue
      const verts = [start], edges: number[] = []
      let a = start, b = first
      for (let guard = 0; guard < 100000; guard++) {
        used.add(`${a}_${b}`)
        edges.push(edgeIdx.get(a < b ? `${a}_${b}` : `${b}_${a}`) ?? -1)
        if (b === start) break
        verts.push(b)
        const nx = (next.get(b) ?? []).find((c) => !used.has(`${b}_${c}`))
        if (nx === undefined) break
        a = b; b = nx
      }
      if (verts.length >= 3) loops.push({ verts, edges: edges.filter((e) => e >= 0) })
    }
  }
  return loops
}
/** Picks loops: "highest" / "lowest" by average height, a loop number, or "all". */
export function pickLoops(m: PolyMesh, which: 'highest' | 'lowest' | 'all' | number = 'all'): BoundaryLoop[] {
  const loops = boundaryLoops(m)
  if (which === 'all') return loops
  if (typeof which === 'number') return loops[which] ? [loops[which]] : []
  const h = (l: BoundaryLoop) => l.verts.reduce((s, i) => s + m.v[i][1], 0) / l.verts.length
  const sorted = [...loops].sort((a, b) => h(b) - h(a))
  return sorted.length ? [which === 'highest' ? sorted[0] : sorted[sorted.length - 1]] : []
}
const smoothStep = (t: number) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u) }
/** For each point, the distance to the nearest point of `targets` (up to `limit`; beyond it Infinity), and which one it is. */
function nearestTo(m: PolyMesh, targets: number[], limit: number): { d: number[]; who: number[] } {
  const cell = Math.max(limit, 1e-4)
  const grid = new Map<string, number[]>()
  const cellOf = (p: V3) => p.map((c) => Math.floor(c / cell))
  for (const i of targets) { const k = cellOf(m.v[i]).join(','); const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]) }
  const d: number[] = [], who: number[] = []
  m.v.forEach((p) => {
    const [cx, cy, cz] = cellOf(p)
    let best = Infinity, bi = -1
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) for (const j of grid.get(`${cx + x},${cy + y},${cz + z}`) ?? []) { const dd = len(sub(p, m.v[j])); if (dd < best) { best = dd; bi = j } }
    d.push(best <= limit ? best : Infinity); who.push(bi)
  })
  return { d, who }
}
/**
 * Gives a surface thickness like solidify, with a thick rolled rim: the wall grows from `thickness` to `rimThickness` over `blend`
 * meters toward the open edge, and rim "round" closes the edge with a half-round roll (`segments` steps) instead of a flat cut.
 */
export function solidifyEx(mesh: PolyMesh, thickness: number, offset = -1, o: { rimThickness?: number; blend?: number; rim?: 'flat' | 'round'; segments?: number } = {}): PolyMesh {
  const t0 = Math.max(0.001, Math.abs(thickness))
  const off = clamp(offset, -1, 1)
  const N = vertexNormals(mesh)
  const nv = mesh.v.length
  const loops = boundaryLoops(mesh)
  const rimVerts = [...new Set(loops.flatMap((l) => l.verts))]
  const tv: number[] = new Array(nv).fill(t0)
  const rimT = o.rimThickness !== undefined ? Math.max(0.001, Math.abs(o.rimThickness)) : t0
  if (rimT !== t0 && rimVerts.length) {
    const blend = Math.max(0.005, o.blend ?? 0.08)
    const { d } = nearestTo(mesh, rimVerts, blend)
    mesh.v.forEach((_, i) => { tv[i] = t0 + (rimT - t0) * smoothStep(1 - (Number.isFinite(d[i]) ? d[i] / blend : 1)) })
  }
  const outer = mesh.v.map((p, i) => add(p, mul(N[i], tv[i] * (off + 1) / 2)))
  const inner = mesh.v.map((p, i) => add(p, mul(N[i], tv[i] * (off + 1) / 2 - tv[i])))
  const v: V3[] = [...outer, ...inner]
  const f: number[][] = [...mesh.f.map((x) => [...x]), ...mesh.f.map((x) => [...x].reverse().map((i) => i + nv))]
  const directed = new Set<string>()
  for (const face of mesh.f) face.forEach((a, i) => directed.add(`${a}_${face[(i + 1) % face.length]}`))
  const segs = o.rim === 'round' ? clamp(Math.round(o.segments ?? 4), 2, 12) : 1
  // The roll: points on a half circle from the outer to the inner point, bulging away from the surface.
  const roll = new Map<number, number[]>()
  if (segs > 1) {
    const nb: number[][] = mesh.v.map(() => [])
    for (const [a, b] of meshEdges(mesh)) { nb[a].push(b); nb[b].push(a) }
    const onRim = new Set(rimVerts)
    // The roll leans away from the surface, across the edge. That direction comes from the loop itself (the normal crossed with the
    // loop's tangent), flipped to point out of the surface, then averaged along the loop so a jagged cut edge gives a smooth roll.
    const dirOf = new Map<number, V3>()
    for (const loop of loops) {
      const L = loop.verts, n = L.length
      let E: V3[] = L.map((i, k) => {
        const tan = sub(mesh.v[L[(k + 1) % n]], mesh.v[L[(k - 1 + n) % n]])
        let e = cross(N[i], tan)
        e = len(e) > 1e-12 ? norm(e) : ([0, 1, 0] as V3)
        let inward: V3 = [0, 0, 0]
        for (const j of nb[i]) if (!onRim.has(j)) inward = add(inward, sub(mesh.v[j], mesh.v[i]))
        if (len(inward) < 1e-9) { const c = L.reduce((q, x) => add(q, mesh.v[x]), [0, 0, 0] as V3); inward = sub(mul(c, 1 / n), mesh.v[i]) }
        return dot(e, inward) > 0 ? mul(e, -1) : e
      })
      // Flipped neighbors would cancel each other, so each one is first turned to agree with the previous point.
      for (let pass = 0; pass < 6; pass++) {
        E = E.map((e, k) => {
          const a = E[(k - 1 + n) % n], c = E[(k + 1) % n]
          const s2 = add(add(mul(e, 2), a), c)
          return len(s2) > 1e-9 ? norm(s2) : e
        })
      }
      L.forEach((i, k) => dirOf.set(i, E[k]))
    }
    for (const i of rimVerts) {
      const centre = mul(add(v[i], v[i + nv]), 0.5), half = sub(v[i], centre)
      const e0 = dirOf.get(i) ?? norm(cross(N[i], [0, 1, 0]))
      const e = norm(sub(e0, mul(norm(half), dot(e0, norm(half)))))
      const r = len(half)
      const pts: number[] = []
      for (let j = 1; j < segs; j++) {
        const th = (Math.PI * j) / segs
        v.push(add(centre, add(mul(half, Math.cos(th)), mul(e, r * Math.sin(th)))))
        pts.push(v.length - 1)
      }
      roll.set(i, pts)
    }
  }
  const ring = (i: number) => [i, ...(roll.get(i) ?? []), i + nv]
  for (const face of mesh.f) face.forEach((a, i) => {
    const b = face[(i + 1) % face.length]
    if (directed.has(`${b}_${a}`)) return
    const A = ring(a), B = ring(b)
    for (let j = 0; j < A.length - 1; j++) f.push([B[j], A[j], A[j + 1], B[j + 1]])
  })
  return tagShell(mesh, round({ v, f, smooth: segs > 1 ? true : mesh.smooth }))
}
/** Height of a curve at a plan position (x, z): inverse-distance blend of the curve's points, so an open or closed curve both give a smooth height field. */
function heightFromCurve(samples: V3[], x: number, z: number, power = 2) {
  let sw = 0, sy = 0
  for (const s of samples) {
    const d2 = (s[0] - x) ** 2 + (s[2] - z) ** 2
    if (d2 < 1e-10) return s[1]
    const w = 1 / d2 ** (power / 2)
    sw += w; sy += w * s[1]
  }
  return sy / sw
}
/**
 * Shapes a rim by a 3D curve: every point of the chosen open-edge loop is set to the height the curve has at its position
 * (viewed from above), and the surface below follows, fading out over `reach` meters. mode "offset" adds the curve's height to
 * the present rim height instead. Good for a seat shell: high at the wings, a U-shaped dip at the front.
 */
export function fitRimToCurve(m: PolyMesh, curve: V3[], o: { loop?: 'highest' | 'lowest' | 'all' | number; reach?: number; mode?: 'absolute' | 'offset'; smooth?: boolean } = {}) {
  if (curve.length < 2) throw new Error('The curve needs at least 2 points [x, y, z]')
  const loops = pickLoops(m, o.loop ?? 'highest')
  if (!loops.length) throw new Error('This part has no open edge (rim). Open a face first (delete the top face of a closed shape), or select a loop with model_select by "boundary"')
  const samples = o.smooth !== false && curve.length >= 3 ? smoothPath(curve, 96) : curve
  const rim = [...new Set(loops.flatMap((l) => l.verts))]
  const delta = new Map<number, number>()
  for (const i of rim) {
    const h = heightFromCurve(samples, m.v[i][0], m.v[i][2])
    delta.set(i, o.mode === 'offset' ? h : h - m.v[i][1])
  }
  const reach = Math.max(0, o.reach ?? 0.12)
  const v: V3[] = m.v.map((p) => [...p] as V3)
  rim.forEach((i) => { v[i][1] += delta.get(i)! })
  if (reach > 0) {
    const { d, who } = nearestTo(m, rim, reach)
    m.v.forEach((_, i) => { if (delta.has(i) || !Number.isFinite(d[i]) || who[i] < 0) return; v[i][1] += delta.get(who[i])! * smoothStep(1 - d[i] / reach) })
  }
  const ys = rim.map((i) => v[i][1])
  return { mesh: round({ ...m, v }), rim_points: rim.length, rim_low: r4(Math.min(...ys)), rim_high: r4(Math.max(...ys)) }
}

// ---------- Regions and deformers ----------
export type Range = [number | null, number | null]
/** Which vertices an edit touches: ranges per axis (null = open end) and/or a sphere. Coordinates are in the part's own space. */
export interface Region {
  x?: Range; y?: Range; z?: Range
  /** Ranges on the absolute value of a coordinate: ax [0.2, null] = both sides, at least 20 cm from the middle. */
  ax?: Range; ay?: Range; az?: Range
  near?: { center: V3; radius: number }
  /** Half-space of a plane. side "above" = where the normal points; thickness limits it to a slab around the plane. */
  plane?: { point: V3; normal: V3; side?: 'above' | 'below' | 'both'; thickness?: number }
}
const smooth01 = (t: number) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u) }
/** Weight 0..1 of a point in a region; `soft` meters of fade-out outside the edges makes proportional (soft) edits. */
function weightOf(p: V3, r: Region | undefined, soft: number): number {
  if (!r) return 1
  let w = 1
  const fade = (d: number) => (d <= 0 ? 1 : soft > 0 ? smooth01(1 - d / soft) : 0)
  for (const a of ['x', 'y', 'z'] as const) {
    const rg = r[a]
    if (!rg) continue
    const c = p[AX[a]]
    const d = Math.max(rg[0] === null || rg[0] === undefined ? -Infinity : rg[0] - c, rg[1] === null || rg[1] === undefined ? -Infinity : c - rg[1], 0)
    w = Math.min(w, fade(d))
  }
  for (const a of ['ax', 'ay', 'az'] as const) {
    const rg = r[a]
    if (!rg) continue
    const c = Math.abs(p[AX[a[1] as Axis]])
    const d = Math.max(rg[0] === null || rg[0] === undefined ? -Infinity : rg[0] - c, rg[1] === null || rg[1] === undefined ? -Infinity : c - rg[1], 0)
    w = Math.min(w, fade(d))
  }
  if (r.near) w = Math.min(w, fade(len(sub(p, r.near.center)) - r.near.radius))
  if (r.plane) {
    const n = norm(r.plane.normal), sd = dot(sub(p, r.plane.point), n)
    const side = r.plane.side ?? 'above'
    let d = side === 'above' ? -sd : side === 'below' ? sd : 0
    if (r.plane.thickness !== undefined) d = Math.max(d, Math.abs(sd) - r.plane.thickness)
    w = Math.min(w, fade(Math.max(0, d)))
  }
  return w
}
export function selectVertices(mesh: PolyMesh, region: Region | undefined, soft = 0): number[] {
  const out: number[] = []
  mesh.v.forEach((p, i) => { if (weightOf(p, region, soft) > (soft > 0 ? 0.001 : 0.5)) out.push(i) })
  return out
}
export function regionCenter(mesh: PolyMesh, r?: Region): V3 {
  const b = bounds(mesh)
  const c: V3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]
  if (r?.near) return r.near.center
  for (const a of ['x', 'y', 'z'] as const) {
    const rg = r?.[a]
    if (rg) c[AX[a]] = ((rg[0] ?? b.min[AX[a]]) + (rg[1] ?? b.max[AX[a]])) / 2
  }
  return c
}
const mapV = (m: PolyMesh, fn: (p: V3, i: number) => V3): PolyMesh => round({ ...m, v: m.v.map(fn) })

/** Move, scale and/or rotate the vertices in a region; `soft` fades the edit out around its edges. */
export function transformRegion(m: PolyMesh, o: { region?: Region; soft?: number; delta?: V3; scale?: V3; rotate?: V3; pivot?: V3 }): PolyMesh {
  const pivot = o.pivot ?? regionCenter(m, o.region)
  return mapV(m, (p) => {
    const w = weightOf(p, o.region, o.soft ?? 0)
    if (w <= 0) return p
    let q: V3 = [...p]
    if (o.scale) q = add(pivot, [(q[0] - pivot[0]) * (1 + (o.scale[0] - 1) * w), (q[1] - pivot[1]) * (1 + (o.scale[1] - 1) * w), (q[2] - pivot[2]) * (1 + (o.scale[2] - 1) * w)])
    if (o.rotate) {
      const d = mul(o.rotate, (Math.PI / 180) * w)
      let r = sub(q, pivot)
      let c = Math.cos(d[0]), s = Math.sin(d[0]); r = [r[0], r[1] * c - r[2] * s, r[1] * s + r[2] * c]
      c = Math.cos(d[1]); s = Math.sin(d[1]); r = [r[0] * c + r[2] * s, r[1], -r[0] * s + r[2] * c]
      c = Math.cos(d[2]); s = Math.sin(d[2]); r = [r[0] * c - r[1] * s, r[0] * s + r[1] * c, r[2]]
      q = add(pivot, r)
    }
    if (o.delta) q = add(q, mul(o.delta, w))
    return q
  })
}
/** Bends along `axis` by `angle` degrees toward `toward` (the other axis the shape curls into). Dense meshes bend smoothly. */
export function bend(m: PolyMesh, o: { axis: Axis; toward: Axis; angle: number; from?: number; to?: number; center?: number; region?: Region; soft?: number }): PolyMesh {
  const L = AX[o.axis], D = AX[o.toward]
  if (L === D) throw new Error('axis and toward must differ')
  const b = bounds(m)
  const lo = o.from ?? b.min[L], hi = o.to ?? b.max[L]
  const k = ((o.angle * Math.PI) / 180) / Math.max(1e-6, hi - lo)
  if (Math.abs(k) < 1e-7) return m
  const R = 1 / k, mid = (lo + hi) / 2, c0 = o.center ?? 0
  return mapV(m, (p) => {
    const w = weightOf(p, o.region, o.soft ?? 0)
    if (w <= 0) return p
    const a = p[L], bb = p[D] - c0
    const aa = clamp(a, lo, hi)
    const phi = k * (aa - mid)
    const na = mid + (R - bb) * Math.sin(phi) + (a - aa) * Math.cos(phi)
    const nb = R - (R - bb) * Math.cos(phi) + (a - aa) * Math.sin(phi) + c0
    const q: V3 = [...p]
    q[L] = p[L] + (na - a) * w
    q[D] = p[D] + (nb - p[D]) * w
    return q
  })
}
/** Scales the other two axes progressively along `axis`: factor `from_scale` at the start, `to_scale` at the end (tapered legs, flared rims). */
export function taper(m: PolyMesh, o: { axis: Axis; fromScale: number; toScale: number; from?: number; to?: number; center?: [number, number]; region?: Region; soft?: number }): PolyMesh {
  const L = AX[o.axis]
  const others = [0, 1, 2].filter((a) => a !== L)
  const b = bounds(m)
  const lo = o.from ?? b.min[L], hi = o.to ?? b.max[L]
  const c = o.center ?? [(b.min[others[0]] + b.max[others[0]]) / 2, (b.min[others[1]] + b.max[others[1]]) / 2]
  return mapV(m, (p) => {
    const w = weightOf(p, o.region, o.soft ?? 0)
    if (w <= 0) return p
    const t = clamp((p[L] - lo) / Math.max(1e-6, hi - lo), 0, 1)
    const s = 1 + (o.fromScale + (o.toScale - o.fromScale) * t - 1) * w
    const q: V3 = [...p]
    q[others[0]] = c[0] + (p[others[0]] - c[0]) * s
    q[others[1]] = c[1] + (p[others[1]] - c[1]) * s
    return q
  })
}
/** Rotates slices around `axis` by up to `angle` degrees along its length. */
export function twist(m: PolyMesh, o: { axis: Axis; angle: number; from?: number; to?: number; center?: [number, number] }): PolyMesh {
  const L = AX[o.axis]
  const [a0, a1] = [0, 1, 2].filter((a) => a !== L)
  const b = bounds(m)
  const lo = o.from ?? b.min[L], hi = o.to ?? b.max[L]
  const c = o.center ?? [(b.min[a0] + b.max[a0]) / 2, (b.min[a1] + b.max[a1]) / 2]
  return mapV(m, (p) => {
    const t = clamp((p[L] - lo) / Math.max(1e-6, hi - lo), 0, 1)
    const ang = (o.angle * Math.PI / 180) * t
    const x = p[a0] - c[0], z = p[a1] - c[1]
    const q: V3 = [...p]
    q[a0] = c[0] + x * Math.cos(ang) - z * Math.sin(ang)
    q[a1] = c[1] + x * Math.sin(ang) + z * Math.cos(ang)
    return q
  })
}
/**
 * Offsets one axis by an amount that grows with another coordinate: delta = amount * (|c| / extent) ^ power.
 * Example: lift the rim at the sides of a shell (axis y, by x, power 2) so it dips in the middle like a saddle.
 */
export function displace(m: PolyMesh, o: { axis: Axis; by: Axis | 'radial'; amount: number; power?: number; extent?: number; signed?: boolean; center?: [number, number]; region?: Region; soft?: number }): PolyMesh {
  const T = AX[o.axis]
  const b = bounds(m)
  const cx = o.center?.[0] ?? (b.min[0] + b.max[0]) / 2, cz = o.center?.[1] ?? (b.min[2] + b.max[2]) / 2
  const coord = (p: V3) => (o.by === 'radial' ? Math.hypot(p[0] - cx, p[2] - cz) : p[AX[o.by]] - (o.by === 'x' ? cx : o.by === 'z' ? cz : 0))
  const ext = o.extent ?? Math.max(1e-6, o.by === 'radial' ? Math.max(b.size[0], b.size[2]) / 2 : b.size[AX[o.by]] / 2)
  const pw = o.power ?? 2
  return mapV(m, (p) => {
    const w = weightOf(p, o.region, o.soft ?? 0)
    if (w <= 0) return p
    const c = coord(p)
    const d = o.amount * (Math.abs(c) / ext) ** pw * (o.signed ? Math.sign(c) : 1) * w
    const q: V3 = [...p]
    q[T] += d
    return q
  })
}
export interface RelaxOptions {
  iterations?: number; strength?: number; region?: Region; soft?: number
  /** Taubin shrink compensation: keeps the size but lets long, low waves through. Off by default, so waves do flatten. */
  keepSize?: boolean
  /** Points on the edge of the region (a neighbor outside it) stay where they are, so the rim of the smoothed patch does not move. */
  pinBorder?: boolean
  /** Points on a fold sharper than this many degrees stay where they are (a seam stays crisp). */
  creaseAngle?: number
  /** Old behavior: points on the open edge of a surface never move. Off by default: the open edge is smoothed along itself (a wavy rim straightens, its shape and length stay). */
  pinOpenEdges?: boolean
}
/**
 * Smooths vertex positions (Laplacian), removing bumps, waves and kinks left by other edits. Open edges stay put.
 * Each iteration moves a point `strength` of the way to the average of its neighbors, so more iterations flatten longer waves.
 */
export function relax(m: PolyMesh, o: RelaxOptions = {}): PolyMesh {
  const nb: Set<number>[] = m.v.map(() => new Set())
  const directed = new Set<string>()
  for (const f of m.f) f.forEach((a, i) => { const b = f[(i + 1) % f.length]; nb[a].add(b); nb[b].add(a); directed.add(`${a}_${b}`) })
  const fixed = new Set<number>()
  // Open edge: either pinned (old behavior) or smoothed along the edge itself, using only the neighbors on the edge.
  const border: Set<number>[] = m.v.map(() => new Set())
  for (const f of m.f) f.forEach((a, i) => { const b = f[(i + 1) % f.length]; if (!directed.has(`${b}_${a}`)) { if (o.pinOpenEdges) { fixed.add(a); fixed.add(b) } else { border[a].add(b); border[b].add(a) } } })
  const wt = m.v.map((p) => weightOf(p, o.region, o.soft ?? 0))
  if (o.pinBorder && o.region) nb.forEach((set, i) => { if (wt[i] > 0 && [...set].some((j) => wt[j] <= 0)) fixed.add(i) })
  if (o.creaseAngle !== undefined && o.creaseAngle > 0) {
    const edges = meshEdges(m)
    for (const e of sharpEdges(m, o.creaseAngle)) { fixed.add(edges[e][0]); fixed.add(edges[e][1]) }
  }
  let v = m.v.map((p) => [...p] as V3)
  const k = clamp(o.strength ?? 0.5, 0, 1)
  const pass = (src: V3[], f: number, onlyBorder = false) => src.map((p, i) => {
    const onEdge = border[i].size > 0
    if (fixed.has(i) || !nb[i].size || (onlyBorder && !onEdge)) return p
    const w = wt[i] * f
    if (w === 0) return p
    const ring = onEdge ? border[i] : nb[i]
    const avg = mul([...ring].reduce((s, j) => add(s, src[j]), [0, 0, 0] as V3), 1 / ring.size)
    return add(p, mul(sub(avg, p), w))
  })
  const hasEdge = border.some((b) => b.size > 0)
  for (let it = 0; it < clamp(Math.round(o.iterations ?? 3), 1, 60); it++) {
    if (o.keepSize) v = pass(pass(v, k), -k * 1.05)
    else {
      v = pass(v, k)
      // A smoothed loop shrinks like a rubber band; a small push back keeps the rim's size.
      if (hasEdge) v = pass(v, -k * 1.02, true)
    }
  }
  return round({ ...m, v })
}
/** Smooths only inside a region and leaves its rim (and, optionally, sharp folds) untouched. */
export function smoothRegion(m: PolyMesh, o: { region: Region; iterations?: number; strength?: number; soft?: number; creaseAngle?: number; keepSize?: boolean }): PolyMesh {
  return relax(m, { iterations: o.iterations ?? 8, strength: o.strength ?? 0.5, region: o.region, soft: o.soft, creaseAngle: o.creaseAngle, keepSize: o.keepSize, pinBorder: !(o.soft && o.soft > 0) })
}
/** Flattens: vertices beyond `value` on an axis are pulled back to it (cut a rim level, flatten a base). */
export function clampAxis(m: PolyMesh, o: { axis: Axis; min?: number; max?: number; region?: Region; soft?: number }): PolyMesh {
  const A = AX[o.axis]
  return mapV(m, (p) => {
    const w = weightOf(p, o.region, o.soft ?? 0)
    if (w <= 0) return p
    const c = clamp(p[A], o.min ?? -Infinity, o.max ?? Infinity)
    const q: V3 = [...p]
    q[A] = p[A] + (c - p[A]) * w
    return q
  })
}
/** Faces whose center is inside a region. */
export function selectFaces(m: PolyMesh, region: Region | undefined): number[] {
  const out: number[] = []
  m.f.forEach((f, i) => { if (weightOf(centroid(m, f), region, 0) > 0.5) out.push(i) })
  return out
}

// ---------- Baking, mirroring, edge rounding ----------
const det3 = (s: V3) => s[0] * s[1] * s[2]
/** Applies scale, then rotation (degrees, XYZ), then position to every vertex, so the part can sit at identity. Faces are flipped when the scale mirrors the shape. */
export function bakeTransform(m: PolyMesh, t: { position?: V3; rotation?: V3; scale?: V3 }): PolyMesh {
  const sc = t.scale ?? [1, 1, 1], rot = t.rotation ?? [0, 0, 0], pos = t.position ?? [0, 0, 0]
  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0] * Math.PI / 180, rot[1] * Math.PI / 180, rot[2] * Math.PI / 180, 'XYZ')),
    new THREE.Vector3(...sc),
  )
  const p = new THREE.Vector3()
  const v = m.v.map((q) => { p.set(...q).applyMatrix4(mat); return [p.x, p.y, p.z] as V3 })
  const flip = det3(sc) < 0
  return round({ ...m, v, f: flip ? m.f.map((f) => [...f].reverse()) : m.f.map((f) => [...f]) })
}
/** Reflects a mesh across the plane axis = about (faces are reversed so they keep pointing outward). */
export function mirrorMesh(m: PolyMesh, axis: Axis, about = 0): PolyMesh {
  const A = AX[axis]
  return round({ ...m, v: m.v.map((p) => { const q: V3 = [...p]; q[A] = 2 * about - p[A]; return q }), f: m.f.map((f) => [...f].reverse()) })
}
/**
 * Bevels edges: the faces next to a chosen edge are cut back by `width`, and a strip (flat for 1 segment, a rounded
 * arc for more) takes the place of the edge. Without `edges` every edge shared by two faces is beveled; with `edges`
 * (edge numbers, see meshEdges) only those, and a bevel that ends in the middle of a face tapers to a point.
 * Open (boundary) and non-manifold edges are never beveled.
 */
export function bevelMesh(m: PolyMesh, width: number, o: { edges?: number[]; segments?: number } = {}): PolyMesh {
  const w = Math.max(0.0005, Math.abs(width))
  const segs = clamp(Math.round(o.segments ?? 1), 1, 8)
  const key = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`)
  const directed = new Map<string, [number, number] | null>()
  m.f.forEach((f, fi) => f.forEach((a, i) => { const k = `${a}_${f[(i + 1) % f.length]}`; directed.set(k, directed.has(k) ? null : [fi, i]) }))
  const interior = new Map<string, { lo: number; hi: number; F: [number, number]; G: [number, number] }>()
  for (const [k, ent] of directed) {
    if (!ent) continue
    const [a, b] = k.split('_').map(Number)
    if (a > b) continue
    const other = directed.get(`${b}_${a}`)
    if (other) interior.set(k, { lo: a, hi: b, F: ent, G: other })
  }
  let sel: Set<string>
  if (o.edges) { const all = meshEdges(m); sel = new Set(o.edges.map((i) => all[i]).filter(Boolean).map(([a, b]) => `${a}_${b}`).filter((k) => interior.has(k))) }
  else sel = new Set(interior.keys())
  if (!sel.size) throw new Error('No edge to bevel: only edges shared by two faces can be beveled')
  // Corner ids, merged across edges that are not beveled (those corners stay one point).
  const off: number[] = []
  let total = 0
  m.f.forEach((f) => { off.push(total); total += f.length })
  const parent = Array.from({ length: total }, (_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const union = (a: number, b: number) => { parent[find(a)] = find(b) }
  const cid = (f: number, k: number) => off[f] + ((k % m.f[f].length) + m.f[f].length) % m.f[f].length
  for (const [k, e] of interior) {
    if (sel.has(k)) continue
    union(cid(e.F[0], e.F[1]), cid(e.G[0], e.G[1] + 1))
    union(cid(e.F[0], e.F[1] + 1), cid(e.G[0], e.G[1]))
  }
  // How far each corner moves: along the beveled edges' inward sides.
  const shift: (V3 | null)[] = new Array(total).fill(null)
  m.f.forEach((f, fi) => {
    const n = faceNormal(m, f), c = centroid(m, f), L = f.length
    const inward = f.map((a, i) => norm(cross(n, sub(m.v[f[(i + 1) % L]], m.v[a]))))
    f.forEach((a, k) => {
      const prevSel = sel.has(key(f[(k - 1 + L) % L], a)), nextSel = sel.has(key(a, f[(k + 1) % L]))
      if (!prevSel && !nextSel) return
      let d: V3
      if (prevSel && nextSel) { const i1 = inward[(k - 1 + L) % L], i2 = inward[k]; d = mul(add(i1, i2), w / Math.max(0.2, 1 + dot(i1, i2))) }
      else {
        const inE = prevSel ? inward[(k - 1 + L) % L] : inward[k]
        const u = norm(sub(m.v[f[prevSel ? (k + 1) % L : (k - 1 + L) % L]], m.v[a]))
        const den = dot(u, inE)
        d = den > 0.2 ? mul(u, w / den) : mul(inE, w)
      }
      const reach = len(sub(c, m.v[a])) * 0.45
      if (len(d) > reach && len(d) > 1e-12) d = mul(d, reach / len(d))
      shift[cid(fi, k)] = d
    })
  })
  const sum = new Map<number, { s: V3; n: number }>()
  shift.forEach((d, i) => { if (!d) return; const r = find(i); const e = sum.get(r) ?? { s: [0, 0, 0] as V3, n: 0 }; e.s = add(e.s, d); e.n++; sum.set(r, e) })
  const v: V3[] = []
  const ids = new Map<string, number>()
  const vIdx = (f: number, k: number) => {
    const root = find(cid(f, k)), g = sum.get(root), orig = m.f[f][((k % m.f[f].length) + m.f[f].length) % m.f[f].length]
    const kk = g ? `g${root}` : `v${orig}`
    let i = ids.get(kk)
    if (i === undefined) { i = v.length; v.push(g ? add(m.v[orig], mul(g.s, 1 / g.n)) : [...m.v[orig]] as V3); ids.set(kk, i) }
    return i
  }
  const clean = (loop: number[]) => { const out = loop.filter((x, i) => x !== loop[(i - 1 + loop.length) % loop.length]); return out.length >= 3 ? out : null }
  const out: number[][] = []
  m.f.forEach((f, fi) => { const poly = clean(f.map((_, k) => vIdx(fi, k))); if (poly) out.push(poly) })
  // Strips, with `segs` rows; the arc points are kept so the corner polygons can use them too.
  const arcs = new Map<string, number[]>()
  const arc = (a: number, b: number, vert: number) => {
    if (a === b || segs === 1) return [] as number[]
    const P0 = v[a], P1 = v[b], C = m.v[vert]
    return Array.from({ length: segs - 1 }, (_, j) => { const t = (j + 1) / segs; v.push(add(add(mul(P0, (1 - t) ** 2), mul(C, 2 * t * (1 - t))), mul(P1, t * t))); return v.length - 1 })
  }
  for (const k of sel) {
    const e = interior.get(k)!
    const a0 = vIdx(e.F[0], e.F[1]), a1 = vIdx(e.G[0], e.G[1] + 1), b0 = vIdx(e.F[0], e.F[1] + 1), b1 = vIdx(e.G[0], e.G[1])
    const aa = arc(a0, a1, e.lo), bb = arc(b0, b1, e.hi)
    arcs.set(`${k}|${e.lo}`, aa); arcs.set(`${k}|${e.hi}`, bb)
    const rowA = a0 === a1 ? Array(segs + 1).fill(a0) : [a0, ...aa, a1], rowB = b0 === b1 ? Array(segs + 1).fill(b0) : [b0, ...bb, b1]
    for (let j = 0; j < segs; j++) { const q = clean([rowB[j], rowA[j], rowA[j + 1], rowB[j + 1]]); if (q) out.push(q) }
  }
  // A polygon where the strips meet at a corner (a triangle at a cube corner), when the fan of faces is closed.
  const seen = new Set<string>()
  m.f.forEach((f, fi) => f.forEach((_, k0) => {
    if (seen.has(`${fi}_${k0}`)) return
    const seq: number[] = []
    let cf = fi, ck = k0, closed = false
    for (let guard = 0; guard < 96; guard++) {
      seen.add(`${cf}_${ck}`)
      seq.push(vIdx(cf, ck))
      const face = m.f[cf], vert = face[ck], nxtV = face[(ck + 1) % face.length]
      const nxt = directed.get(`${nxtV}_${vert}`)
      if (!nxt) break
      const kk = key(vert, nxtV)
      if (sel.has(kk)) { const pts = arcs.get(`${kk}|${vert}`) ?? []; seq.push(...(vert < nxtV ? pts : [...pts].reverse())) }
      cf = nxt[0]; ck = (nxt[1] + 1) % m.f[cf].length
      if (cf === fi && ck === k0) { closed = true; break }
    }
    if (!closed) return
    const poly = clean(seq)
    if (poly) out.push(poly.reverse())
  }))
  return round({ v, f: out, smooth: segs > 1 ? true : m.smooth })
}
/** Bevels every edge (see bevelMesh). */
export const bevelEdges = (m: PolyMesh, width: number, segments = 1) => bevelMesh(m, width, { segments })
/** Soft rounded edges: bevel every edge by `width`, then subdivide `levels` times (1-3). */
export function roundEdges(m: PolyMesh, width: number, levels = 2): PolyMesh {
  return subdivide(bevelEdges(m, width), clamp(Math.round(levels), 1, 3))
}
/** Stretches the part of the shape between `from` and `to` along an axis by `factor`; what lies beyond `to` moves along, what lies before `from` stays. */
export function stretchAxis(m: PolyMesh, o: { axis: Axis; factor: number; from?: number; to?: number }): PolyMesh {
  const A = AX[o.axis], b = bounds(m)
  const lo = o.from ?? b.min[A], hi = o.to ?? b.max[A]
  if (!(o.factor > 0)) throw new Error('stretch needs a factor above 0')
  return mapV(m, (p) => { const q: V3 = [...p], c = p[A]; q[A] = c <= lo ? c : c < hi ? lo + (c - lo) * o.factor : c + (hi - lo) * (o.factor - 1); return q })
}
/**
 * Completes a half: adds the mirror image across the plane axis = about and joins the two where they touch.
 * Points on the plane are shared, and faces lying flat on the plane (the closing cap of a half) are dropped, so the result is one seamless mesh.
 */
export function mirrorMerge(m: PolyMesh, axis: Axis, about = 0, eps = 1e-4): PolyMesh {
  const A = AX[axis]
  const on = m.v.map((p) => Math.abs(p[A] - about) <= eps)
  const v: V3[] = m.v.map((p, i) => (on[i] ? ([...p] as V3).map((c, a) => (a === A ? about : c)) as V3 : [...p] as V3))
  const mi = m.v.map((p, i) => { if (on[i]) return i; const q: V3 = [...p]; q[A] = 2 * about - p[A]; v.push(q); return v.length - 1 })
  const f: number[][] = []
  for (const face of m.f) {
    if (face.every((i) => on[i])) continue
    f.push([...face])
    f.push(face.map((i) => mi[i]).reverse())
  }
  return round({ v, f, smooth: m.smooth })
}

// ---------- Selections (points, edges, faces) ----------
export type SelKind = 'vertex' | 'edge' | 'face'
/** Every edge once, as [a, b] with a < b. The order depends only on the faces, so an edge number stays valid while the topology does. */
export function meshEdges(m: PolyMesh): [number, number][] {
  const seen = new Set<string>()
  const out: [number, number][] = []
  for (const f of m.f) f.forEach((a, i) => {
    const b = f[(i + 1) % f.length]
    const lo = Math.min(a, b), hi = Math.max(a, b), k = `${lo}_${hi}`
    if (!seen.has(k)) { seen.add(k); out.push([lo, hi]) }
  })
  return out
}
/** Where an element is for the purpose of picking it: the point, the middle of an edge, the center of a face. */
function elementPoint(m: PolyMesh, kind: SelKind, i: number, edges: [number, number][]): V3 {
  if (kind === 'vertex') return m.v[i]
  if (kind === 'edge') return mul(add(m.v[edges[i][0]], m.v[edges[i][1]]), 0.5)
  return centroid(m, m.f[i])
}
export const elementCount = (m: PolyMesh, kind: SelKind) => (kind === 'vertex' ? m.v.length : kind === 'face' ? m.f.length : meshEdges(m).length)
/** Elements (point numbers, edge numbers or face numbers) inside a region (box, sphere, plane, or a mix). */
export function selectElements(m: PolyMesh, kind: SelKind, region: Region | undefined): number[] {
  const edges = kind === 'edge' ? meshEdges(m) : []
  const n = elementCount(m, kind)
  const out: number[] = []
  for (let i = 0; i < n; i++) if (weightOf(elementPoint(m, kind, i, edges), region, 0) > 0.5) out.push(i)
  return out
}
export function combineSelection(base: number[], found: number[], mode: 'replace' | 'add' | 'subtract'): number[] {
  if (mode === 'replace') return [...found]
  const set = new Set(base)
  if (mode === 'add') found.forEach((i) => set.add(i))
  else found.forEach((i) => set.delete(i))
  return [...set].sort((a, b) => a - b)
}
/** The points a selection of any kind touches. */
export function selectionVertices(m: PolyMesh, kind: SelKind, items: number[]): number[] {
  if (kind === 'vertex') return [...new Set(items)].filter((i) => i >= 0 && i < m.v.length)
  if (kind === 'face') return [...new Set(items.flatMap((i) => m.f[i] ?? []))]
  const edges = meshEdges(m)
  return [...new Set(items.flatMap((i) => edges[i] ?? []))]
}
/** Edges whose two faces meet at more than `angle` degrees (the folds of a box), as edge numbers. */
export function sharpEdges(m: PolyMesh, angle: number): number[] {
  const normals = m.f.map((f) => faceNormal(m, f))
  const first = new Map<string, number>()
  const sharp = new Set<string>()
  m.f.forEach((f, fi) => f.forEach((a, i) => {
    const b = f[(i + 1) % f.length], k = a < b ? `${a}_${b}` : `${b}_${a}`
    const other = first.get(k)
    if (other === undefined) first.set(k, fi)
    else if (Math.acos(clamp(dot(normals[fi], normals[other]), -1, 1)) * 180 / Math.PI > angle) sharp.add(k)
  }))
  const out: number[] = []
  meshEdges(m).forEach(([a, b], i) => { if (sharp.has(`${a}_${b}`)) out.push(i) })
  return out
}
/** Grows (steps > 0) or shrinks (steps < 0) a selection by whole rings of neighbors. */
export function resizeSelection(m: PolyMesh, kind: SelKind, items: number[], steps: number): number[] {
  let cur = new Set(items)
  const edges = meshEdges(m)
  const verts = (set: Set<number>) => new Set(selectionVertices(m, kind, [...set]))
  const all = (): number[] => Array.from({ length: elementCount(m, kind) }, (_, i) => i)
  const touching = (vs: Set<number>): Set<number> => {
    if (kind === 'vertex') return vs
    return new Set(all().filter((i) => (kind === 'face' ? m.f[i] : edges[i]).some((v) => vs.has(v))))
  }
  // For points: neighbors along edges.
  const neighbors = (vs: Set<number>) => { const out = new Set(vs); for (const [a, b] of edges) { if (vs.has(a)) out.add(b); if (vs.has(b)) out.add(a) } return out }
  for (let s = 0; s < Math.min(20, Math.abs(Math.round(steps))); s++) {
    if (steps > 0) cur = kind === 'vertex' ? neighbors(cur) : touching(verts(cur))
    else {
      const outside = new Set(all().filter((i) => !cur.has(i)))
      if (kind === 'vertex') cur = new Set([...cur].filter((v) => !edges.some(([a, b]) => (a === v && outside.has(b)) || (b === v && outside.has(a)))))
      else { const touched = verts(outside); cur = new Set([...cur].filter((i) => !(kind === 'face' ? m.f[i] : edges[i]).some((v) => touched.has(v)))) }
    }
  }
  return [...cur].sort((a, b) => a - b)
}
export type Falloff = 'smooth' | 'linear' | 'sharp' | 'none'
const FALLOFF: Record<Falloff, (t: number) => number> = {
  smooth: (t) => smooth01(1 - t), linear: (t) => 1 - t, sharp: (t) => (1 - t) ** 3, none: () => 0,
}
/**
 * Moves the selected points by delta; points within `radius` meters of them follow by a fading share, like
 * pushing clay. smooth = gentle S-curve, linear = even fade, sharp = a narrow bump near the selection.
 */
export function moveSelection(m: PolyMesh, verts: number[], delta: V3, falloff: Falloff = 'smooth', radius = 0.1): PolyMesh {
  const sel = new Set(verts)
  const r = falloff === 'none' ? 0 : Math.max(0, radius)
  const cell = Math.max(r, 1e-4)
  const grid = new Map<string, V3[]>()
  const cellOf = (p: V3) => p.map((c) => Math.floor(c / cell))
  if (r > 0) for (const i of sel) { const k = cellOf(m.v[i]).join(','); (grid.get(k) ?? grid.set(k, []).get(k)!).push(m.v[i]) }
  const f = FALLOFF[falloff]
  return mapV(m, (p, i) => {
    if (sel.has(i)) return add(p, delta)
    if (r <= 0) return p
    const [cx, cy, cz] = cellOf(p)
    let best = Infinity
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      const list = grid.get(`${cx + x},${cy + y},${cz + z}`)
      if (list) for (const q of list) best = Math.min(best, len(sub(p, q)))
    }
    if (best >= r) return p
    return add(p, mul(delta, f(best / r)))
  })
}

// ---------- Outlines, loft along any path, sweep of any profile ----------
/** A closed outline as points, or an ellipse / rounded square {rx, rz, n}; with arc [from, to] degrees (0 = +a axis, 90 = +b axis) only that part of it, as an open band. */
export type Outline = [number, number][] | { rx: number; rz?: number; n?: number; arc?: [number, number] }
/** `seg` points on a closed outline, keeping every corner when there is room (so a rectangle stays a rectangle). */
function ringKeepingCorners(pts: [number, number][], seg: number): [number, number][] {
  let p = pts.filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1]))
  if (p.length > 1 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p = p.slice(0, -1)
  if (p.length < 3) throw new Error('An outline needs at least 3 points')
  let area = 0
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; area += a[0] * b[1] - b[0] * a[1] }
  if (area < 0) p = [...p].reverse()
  const n = p.length
  const lens = p.map((a, i) => { const b = p[(i + 1) % n]; return Math.hypot(b[0] - a[0], b[1] - a[1]) })
  const total = lens.reduce((s, x) => s + x, 0)
  if (total < 1e-9) throw new Error('An outline is degenerate')
  const count = Math.max(seg, n)
  // One sample per edge at least, the rest by length (largest remainder).
  const extra = count - n
  const share = lens.map((l) => (l / total) * extra)
  const per = share.map((x) => 1 + Math.floor(x))
  let left = count - per.reduce((s, x) => s + x, 0)
  share.map((x, i) => [x - Math.floor(x), i] as [number, number]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { per[i]++; left-- } })
  const out: [number, number][] = []
  p.forEach((a, i) => { const b = p[(i + 1) % n]; for (let k = 0; k < per[i]; k++) out.push([a[0] + (b[0] - a[0]) * (k / per[i]), a[1] + (b[1] - a[1]) * (k / per[i])]) })
  return out
}
function superRing(o: { rx: number; rz?: number; n?: number; arc?: [number, number] }, seg: number): [number, number][] {
  const e = 2 / clamp(o.n ?? 2, 0.5, 20)
  const rx = Math.max(0.002, Math.abs(o.rx)), rz = Math.max(0.002, Math.abs(o.rz ?? o.rx))
  const pt = (t: number) => { const c = Math.cos(t), s = Math.sin(t); return [rx * Math.sign(c) * Math.abs(c) ** e, rz * Math.sign(s) * Math.abs(s) ** e] as [number, number] }
  if (o.arc) {
    const a0 = (o.arc[0] * Math.PI) / 180, a1 = (o.arc[1] * Math.PI) / 180
    return Array.from({ length: seg + 1 }, (_, k) => pt(a0 + ((a1 - a0) * k) / seg))
  }
  return Array.from({ length: seg }, (_, k) => pt((2 * Math.PI * k) / seg))
}
/** `count` points spread evenly by length along an open polyline. */
function resampleOpenLine(pts: [number, number][], count: number): [number, number][] {
  const p = pts.filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1]))
  if (p.length < 2) throw new Error('An open outline needs at least 2 points')
  const lens = p.slice(1).map((b, i) => Math.hypot(b[0] - p[i][0], b[1] - p[i][1]))
  const total = lens.reduce((s, x) => s + x, 0)
  if (total < 1e-9) throw new Error('An outline is degenerate')
  return Array.from({ length: count }, (_, k) => {
    let d = (total * k) / (count - 1)
    for (let i = 0; i < lens.length; i++) {
      if (d <= lens[i] || i === lens.length - 1) { const u = lens[i] > 0 ? Math.min(1, d / lens[i]) : 0; return [p[i][0] + (p[i + 1][0] - p[i][0]) * u, p[i][1] + (p[i + 1][1] - p[i][1]) * u] as [number, number] }
      d -= lens[i]
    }
    return p[p.length - 1]
  })
}
/** Several outlines to rings with the same number of points. Equal-length point lists keep their corners and their order. open = bands (arcs or open lines), not closed rings. */
function ringsOf(outlines: Outline[], segments: number, open = false): [number, number][][] {
  if (open) return outlines.map((o) => (Array.isArray(o) ? resampleOpenLine(o, segments + 1) : superRing({ ...o, arc: o.arc ?? [0, 360] }, segments)))
  const lists = outlines.filter(Array.isArray) as [number, number][][]
  const same = lists.length === outlines.length && lists.every((l) => l.length === lists[0].length)
  const seg = same ? Math.max(segments, lists[0].length) : segments
  return outlines.map((o) => (Array.isArray(o) ? (same ? ringKeepingCorners(o, seg) : resampleOutline(o, seg)) : superRing({ ...o, arc: undefined }, seg)))
}
export interface LoftSection {
  outline: Outline
  position?: V3
  rotation?: V3
  /** Size factor, or [across (a), along (b)]. */
  scale?: number | [number, number]
  /** Degrees about the section's own a axis, on top of rotation: leans the section back (negative) or forward. */
  tilt?: number
}
const quatOf = (r: V3 = [0, 0, 0]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] * Math.PI / 180, r[1] * Math.PI / 180, r[2] * Math.PI / 180, 'XYZ'))
/** Winds the quads of a ring-to-ring surface so they face away from their own ring, and the caps away from the body. */
function orientRings(mesh: PolyMesh, ringCount: number, seg: number, closed: boolean, caps: boolean) {
  const sides = (closed ? ringCount : ringCount - 1) * seg
  const q = mesh.f[0]
  const c = centroid(mesh, q)
  const ringC = centroid(mesh, Array.from({ length: seg }, (_, k) => k))
  if (dot(faceNormal(mesh, q), sub(c, ringC)) < 0) mesh.f = mesh.f.map((f) => [...f].reverse())
  if (caps && !closed) {
    const first = Array.from({ length: seg }, (_, k) => k), last = Array.from({ length: seg }, (_, k) => (ringCount - 1) * seg + k)
    const cf = centroid(mesh, first), cl = centroid(mesh, last)
    const nextC = centroid(mesh, Array.from({ length: seg }, (_, k) => seg + k)), prevC = centroid(mesh, Array.from({ length: seg }, (_, k) => (ringCount - 2) * seg + k))
    for (const [loop, away] of [[first, sub(cf, nextC)], [last, sub(cl, prevC)]] as [number[], V3][]) mesh.f.push(dot(faceNormal(mesh, loop), away) < 0 ? [...loop].reverse() : loop)
  }
  void sides
}
/**
 * Joins outlines placed anywhere in space into one surface. A section's outline lives in its own plane (a, b = x, z of
 * the section; the plane faces up unless rotated), placed at position and turned by rotation (degrees).
 * closed joins the last section back to the first (a ring, a frame). smooth bends the surface smoothly through the sections.
 */
export function loftSections(sections: LoftSection[], o: { segments?: number; closed?: boolean; smooth?: boolean; caps?: boolean; open?: boolean } = {}): PolyMesh {
  if (sections.length < 2) throw new Error('A loft needs at least 2 sections')
  if (sections.length > 40) throw new Error('A loft takes up to 40 sections')
  const seg = clamp(Math.round(o.segments ?? 32), 6, 96)
  const closed = !!o.closed
  if (closed && sections.length < 3) throw new Error('A closed loft needs at least 3 sections')
  const open = !!o.open
  if (open && closed) throw new Error('A loft cannot be both open (a band) and closed (a loop of sections)')
  const rings = ringsOf(sections.map((s) => s.outline), seg, open)
  const n = rings[0].length
  type Frame = { pos: V3; q: THREE.Quaternion; ring: [number, number][]; k: [number, number] }
  const kOf = (sc: LoftSection['scale']): [number, number] => (Array.isArray(sc) ? [sc[0], sc[1]] : [sc ?? 1, sc ?? 1])
  let frames: Frame[] = sections.map((s, i) => ({ pos: s.position ?? [0, 0, 0], q: quatOf(s.rotation).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), ((s.tilt ?? 0) * Math.PI) / 180)), ring: rings[i], k: kOf(s.scale) }))
  if (o.smooth !== false && frames.length >= 3 || (o.smooth && frames.length === 2)) {
    // Extra sections between the given ones, along a Catmull-Rom curve through the positions.
    const m = frames.length, sub3 = 3, out: Frame[] = []
    const P = (i: number) => frames[closed ? ((i % m) + m) % m : clamp(i, 0, m - 1)]
    for (let i = 0; i < (closed ? m : m - 1); i++) {
      for (let j = 0; j < sub3; j++) {
        const u = j / sub3, a = P(i), b = P(i + 1), p0 = P(i - 1).pos, p3 = P(i + 2).pos
        const pos = [0, 1, 2].map((c) => 0.5 * (2 * a.pos[c] + (-p0[c] + b.pos[c]) * u + (2 * p0[c] - 5 * a.pos[c] + 4 * b.pos[c] - p3[c]) * u * u + (-p0[c] + 3 * a.pos[c] - 3 * b.pos[c] + p3[c]) * u ** 3)) as V3
        out.push({ pos, q: a.q.clone().slerp(b.q, u), ring: a.ring.map((pt, k) => [pt[0] + (b.ring[k][0] - pt[0]) * u, pt[1] + (b.ring[k][1] - pt[1]) * u] as [number, number]), k: [a.k[0] + (b.k[0] - a.k[0]) * u, a.k[1] + (b.k[1] - a.k[1]) * u] as [number, number] })
      }
    }
    if (!closed) out.push(frames[m - 1])
    frames = out
  }
  const v: V3[] = []
  const t = new THREE.Vector3()
  for (const fr of frames) for (const [a, b] of fr.ring) { t.set(a * fr.k[0], 0, b * fr.k[1]).applyQuaternion(fr.q); v.push([fr.pos[0] + t.x, fr.pos[1] + t.y, fr.pos[2] + t.z]) }
  const f: number[][] = []
  const rc = frames.length
  for (let i = 0; i < (closed ? rc : rc - 1); i++) for (let k = 0; k < (open ? n - 1 : n); k++) { const i2 = (i + 1) % rc, k2 = (k + 1) % n; f.push([i * n + k, i2 * n + k, i2 * n + k2, i * n + k2]) }
  const mesh: PolyMesh = { v, f, smooth: o.smooth !== false }
  orientRings(mesh, rc, n, closed, o.caps !== false && !open)
  return round(mesh)
}
/** Closed Catmull-Rom curve through 3D points (a loop path). */
function smoothLoop(path: V3[], samples: number): V3[] {
  const n = path.length
  const per = Math.max(2, Math.ceil(samples / n))
  const out: V3[] = []
  for (let i = 0; i < n; i++) for (let j = 0; j < per; j++) {
    const u = j / per, p0 = path[(i - 1 + n) % n], p1 = path[i], p2 = path[(i + 1) % n], p3 = path[(i + 2) % n]
    out.push([0, 1, 2].map((c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * u + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * u * u + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * u ** 3)) as V3)
  }
  return out
}
/**
 * Runs any outline along a path: bars, frames, handles, a tapered leg with a flat foot. The outline's a axis runs
 * across the path (the first side direction), b along the other. scaleAlong = [at the start, at the end] size factor,
 * twist = total degrees the outline turns along the path, closed = the path is a loop.
 */
export function sweepProfile(profile: Outline, path0: V3[], o: { scaleAlong?: [number, number]; twist?: number; closed?: boolean; segments?: number; caps?: boolean; curveSamples?: number } = {}): PolyMesh {
  if (path0.length < 2) throw new Error('A sweep needs at least 2 path points')
  const closed = !!o.closed
  if (closed && path0.length < 3) throw new Error('A closed path needs at least 3 points')
  const samples = o.curveSamples ?? 0
  let path = samples > 0 ? (closed ? smoothLoop(path0, samples) : smoothPath(path0, samples)) : path0
  // A twist needs a ring every few degrees, or the surface folds over itself.
  const wanted = Math.ceil(Math.abs(o.twist ?? 0) / 8) + 1
  if (path.length < wanted) {
    const segs = path.length - (closed ? 0 : 1), per = Math.ceil((wanted - (closed ? 0 : 1)) / segs)
    const dense: V3[] = []
    for (let i = 0; i < segs; i++) { const a = path[i], b = path[(i + 1) % path.length]; for (let k = 0; k < per; k++) dense.push(add(a, mul(sub(b, a), k / per))) }
    if (!closed) dense.push(path[path.length - 1])
    path = dense
  }
  const seg = clamp(Math.round(o.segments ?? 24), 4, 96)
  const ring = ringsOf([profile], seg)[0]
  const n = path.length, m = ring.length
  const T = path.map((_, i) => {
    const a = closed ? path[(i - 1 + n) % n] : path[Math.max(0, i - 1)], b = closed ? path[(i + 1) % n] : path[Math.min(n - 1, i + 1)]
    return norm(sub(b, a))
  })
  let N: V3 = Math.abs(T[0][1]) < 0.95 ? norm(cross(T[0], [0, 1, 0])) : norm(cross(T[0], [1, 0, 0]))
  const frames: { N: V3; B: V3 }[] = []
  for (let i = 0; i < n; i++) {
    if (i > 0) N = norm(sub(N, mul(T[i], dot(N, T[i]))))
    frames.push({ N, B: cross(T[i], N) })
  }
  // A loop must meet itself: spread the leftover turn over the whole path.
  let fix = 0
  if (closed) {
    let Ne = norm(sub(frames[n - 1].N, mul(T[0], dot(frames[n - 1].N, T[0]))))
    fix = Math.atan2(dot(Ne, frames[0].B), dot(Ne, frames[0].N))
    Ne = Ne
  }
  const [s0, s1] = o.scaleAlong ?? [1, 1]
  const tw = ((o.twist ?? 0) * Math.PI) / 180
  const v: V3[] = []
  for (let i = 0; i < n; i++) {
    const u = closed ? i / n : i / (n - 1)
    const sc = Math.max(0.001, s0 + (s1 - s0) * u)
    const ang = tw * u - fix * u
    const c = Math.cos(ang), s = Math.sin(ang)
    for (const [a, b] of ring) {
      const x = (a * c - b * s) * sc, y = (a * s + b * c) * sc
      v.push(add(path[i], add(mul(frames[i].N, x), mul(frames[i].B, y))))
    }
  }
  const f: number[][] = []
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < m; k++) { const i2 = (i + 1) % n, k2 = (k + 1) % m; f.push([i * m + k, i2 * m + k, i2 * m + k2, i * m + k2]) }
  const mesh: PolyMesh = { v, f, smooth: true }
  orientRings(mesh, n, m, closed, o.caps !== false)
  return round(mesh)
}

/** A region from a tool or panel: by "box" ({x,y,z,ax,ay,az} ranges), "sphere" ({center, radius}) or "plane" ({point, normal, side, thickness}). Throws a readable error. */
export function regionFromSpec(by: 'box' | 'sphere' | 'plane', spec: unknown): Region {
  const o = (spec && typeof spec === 'object' ? spec : {}) as Record<string, any>
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
  const vec = (v: unknown): v is V3 => Array.isArray(v) && v.length === 3 && v.every(num)
  const allowed = { box: ['x', 'y', 'z', 'ax', 'ay', 'az'], sphere: ['center', 'radius'], plane: ['point', 'normal', 'side', 'thickness'] }[by]
  if (!allowed) throw new Error('by must be "box", "sphere" or "plane"')
  const bad = Object.keys(o).filter((k) => !allowed.includes(k))
  if (bad.length) throw new Error(`Unknown region key(s) for ${by}: ${bad.join(', ')}. Use: ${allowed.join(', ')}`)
  if (by === 'sphere') {
    if (!vec(o.center) || !num(o.radius) || o.radius <= 0) throw new Error('sphere needs center [x,y,z] and radius > 0 (meters, part space)')
    return { near: { center: o.center, radius: o.radius } }
  }
  if (by === 'plane') {
    if (!vec(o.point) || !vec(o.normal) || len(o.normal) < 1e-9) throw new Error('plane needs point [x,y,z] and a non-zero normal [x,y,z]')
    if (o.side !== undefined && !['above', 'below', 'both'].includes(o.side)) throw new Error('side must be above, below or both')
    if (o.thickness !== undefined && !(num(o.thickness) && o.thickness >= 0)) throw new Error('thickness must be a number >= 0')
    return { plane: { point: o.point, normal: o.normal, ...(o.side ? { side: o.side } : {}), ...(o.thickness !== undefined ? { thickness: o.thickness } : {}) } }
  }
  const out: Region = {}
  for (const k of allowed as ('x' | 'y' | 'z' | 'ax' | 'ay' | 'az')[]) {
    const r = o[k]
    if (r === undefined) continue
    if (!Array.isArray(r) || r.length !== 2 || !r.every((q: unknown) => q === null || num(q))) throw new Error(`${k} must be [min, max] in meters (null = no limit)`)
    out[k] = [r[0], r[1]]
  }
  if (!Object.keys(out).length) throw new Error('box needs at least one range: x, y, z (or ax, ay, az for |value|), each [min, max] with null for no limit')
  return out
}

/** The edge numbers a selection of points, edges or faces covers: an edge selection as it is, the edges around chosen faces, the edges between chosen points. */
export function selectionEdges(m: PolyMesh, kind: SelKind, items: number[]): number[] {
  if (kind === 'edge') return [...new Set(items)]
  const edges = meshEdges(m)
  if (kind === 'face') { const set = new Set<string>(); for (const i of items) { const f = m.f[i]; f?.forEach((a, k) => { const b = f[(k + 1) % f.length]; set.add(a < b ? `${a}_${b}` : `${b}_${a}`) }) } return edges.map(([a, b], i) => (set.has(`${a}_${b}`) ? i : -1)).filter((i) => i >= 0) }
  const vs = new Set(items)
  return edges.map(([a, b], i) => (vs.has(a) && vs.has(b) ? i : -1)).filter((i) => i >= 0)
}

// ---------- Loop cut and face split ----------
/**
 * Adds loops of new edges across a strip of quads, starting at `edge` ([a, b] point numbers) and running through
 * every quad on the way until the strip ends or comes back to its start. `positions` are fractions (0-1) from a to b
 * along the starting edge; each one makes one new loop. Faces at the end of a strip get the new points on their
 * edge (they become n-gons), so the mesh stays closed.
 */
export function loopCut(m: PolyMesh, edge: [number, number], positions: number[]): { mesh: PolyMesh; added: number[]; split: number } {
  const ts = [...new Set(positions.map((t) => clamp(t, 0.02, 0.98)))].sort((a, b) => a - b)
  if (!ts.length) throw new Error('A loop cut needs at least one position between 0 and 1')
  const key = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`)
  const edgeFaces = new Map<string, number[]>()
  m.f.forEach((f, fi) => f.forEach((a, i) => { const k = key(a, f[(i + 1) % f.length]); edgeFaces.set(k, [...(edgeFaces.get(k) ?? []), fi]) }))
  if (!edgeFaces.has(key(edge[0], edge[1]))) throw new Error('That edge does not exist on the mesh')
  const v: V3[] = m.v.map((p) => [...p] as V3)
  const added: number[] = []
  // New points of one edge, ordered from its "a side" vertex.
  const ringEdge = new Map<string, { from: number; verts: number[] }>()
  const edgePoints = (a: number, b: number) => {
    const k = key(a, b)
    let e = ringEdge.get(k)
    if (!e) {
      e = { from: a, verts: ts.map((t) => { v.push(add(m.v[a], mul(sub(m.v[b], m.v[a]), t)) as V3); added.push(v.length - 1); return v.length - 1 }) }
      ringEdge.set(k, e)
    }
    return e.from === a ? e.verts : [...e.verts].reverse()
  }
  const jobs = new Map<number, { forward: boolean; a: number; b: number; a2: number; b2: number }>()
  const walk = (start: number, a0: number, b0: number) => {
    let f = start, a = a0, b = b0
    for (let guard = 0; guard < 4000; guard++) {
      const face = m.f[f]
      if (face.length !== 4 || jobs.has(f)) return
      const i = face.findIndex((x, k) => (x === a && face[(k + 1) % 4] === b) || (x === b && face[(k + 1) % 4] === a))
      if (i < 0) return
      const forward = face[i] === a
      const a2 = forward ? face[(i + 3) % 4] : face[(i + 2) % 4], b2 = forward ? face[(i + 2) % 4] : face[(i + 3) % 4]
      jobs.set(f, { forward, a, b, a2, b2 })
      edgePoints(a, b); edgePoints(a2, b2)
      const next = (edgeFaces.get(key(a2, b2)) ?? []).filter((x) => x !== f)
      if (next.length !== 1) return
      f = next[0]; a = a2; b = b2
    }
  }
  const first = edgeFaces.get(key(edge[0], edge[1]))!
  for (const f of first) walk(f, edge[0], edge[1])
  if (!jobs.size) throw new Error('Loop cut needs quad faces next to the edge. Use split faces first, or pick another edge.')
  const faces: number[][] = []
  m.f.forEach((face, fi) => {
    const job = jobs.get(fi)
    if (job) {
      const A = [job.a, ...edgePoints(job.a, job.b), job.b], X = [job.a2, ...edgePoints(job.a2, job.b2), job.b2]
      for (let k = 0; k <= ts.length; k++) faces.push(job.forward ? [A[k], A[k + 1], X[k + 1], X[k]] : [A[k + 1], A[k], X[k], X[k + 1]])
      return
    }
    // A face outside the strip that shares a cut edge gets the new points on that edge.
    const out: number[] = []
    face.forEach((a, i) => {
      const b = face[(i + 1) % face.length]
      out.push(a)
      if (ringEdge.has(key(a, b))) out.push(...edgePoints(a, b))
    })
    faces.push(out)
  })
  return { mesh: round({ v, f: faces, smooth: m.smooth }), added, split: jobs.size }
}
/**
 * Splits the chosen faces into smaller ones: every corner of a face becomes its own quad around a new center point.
 * Neighbors get the new points on their shared edges, so nothing opens up. More points to pull, no change of shape.
 */
export function splitFaces(m: PolyMesh, faces: number[]): { mesh: PolyMesh; added: number[]; derived: number[] } {
  const chosen = new Set(faces.filter((i) => m.f[i]))
  if (!chosen.size) throw new Error('No faces to split')
  const key = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`)
  const v: V3[] = m.v.map((p) => [...p] as V3)
  const added: number[] = []
  const mid = new Map<string, number>()
  const midOf = (a: number, b: number) => {
    const k = key(a, b)
    let i = mid.get(k)
    if (i === undefined) { v.push(mul(add(m.v[a], m.v[b]), 0.5) as V3); i = v.length - 1; mid.set(k, i); added.push(i) }
    return i
  }
  for (const fi of chosen) m.f[fi].forEach((a, i) => midOf(a, m.f[fi][(i + 1) % m.f[fi].length]))
  const out: number[][] = []
  const derived: number[] = []
  m.f.forEach((f, fi) => {
    const n = f.length
    if (chosen.has(fi)) {
      v.push(centroid(m, f)); const c = v.length - 1; added.push(c)
      for (let i = 0; i < n; i++) derived.push(out.length), out.push([f[i], mid.get(key(f[i], f[(i + 1) % n]))!, c, mid.get(key(f[(i - 1 + n) % n], f[i]))!])
      return
    }
    const loop: number[] = []
    f.forEach((a, i) => { loop.push(a); const k = key(a, f[(i + 1) % n]); if (mid.has(k)) loop.push(mid.get(k)!) })
    out.push(loop)
  })
  return { mesh: round({ v, f: out, smooth: m.smooth }), added, derived }
}

/** Splits only the faces inside a region (levels 1-3), so the area being sculpted gets more points and the rest stays light. Same shape. */
export function refineRegion(m: PolyMesh, region: Region | undefined, levels = 1): { mesh: PolyMesh; added: number; faces: number } {
  let mesh = m, cur = region ? selectFaces(m, region) : m.f.map((_, i) => i), added = 0
  const total = cur.length
  if (!total) return { mesh: m, added: 0, faces: 0 }
  for (let lv = 0; lv < clamp(Math.round(levels), 1, 3); lv++) {
    if (mesh.f.length > 40000) throw new Error('The mesh is dense enough already')
    const r = splitFaces(mesh, cur)
    mesh = r.mesh; added += r.added.length; cur = r.derived
  }
  return { mesh, added, faces: total }
}

// ---------- Contact points (legs on a shell) ----------

/** Every place a ray crosses the faces of a mesh (Möller–Trumbore on a triangle fan per face), nearest first. The normal faces against the ray. */
export function rayHits(m: PolyMesh, origin: V3, dir: V3): { t: number; point: V3; normal: V3 }[] {
  const d = norm(dir), out: { t: number; point: V3; normal: V3 }[] = []
  for (const f of m.f) {
    for (let i = 1; i < f.length - 1; i++) {
      const a = m.v[f[0]], b = m.v[f[i]], c = m.v[f[i + 1]]
      const e1 = sub(b, a), e2 = sub(c, a), h = cross(d, e2), det = dot(e1, h)
      if (Math.abs(det) < 1e-12) continue
      const s = sub(origin, a), u = dot(s, h) / det
      if (u < -1e-9 || u > 1 + 1e-9) continue
      const q = cross(s, e1), v = dot(d, q) / det
      if (v < -1e-9 || u + v > 1 + 1e-9) continue
      const t = dot(e2, q) / det
      if (t < 0) continue
      let n = norm(cross(e1, e2))
      if (dot(n, d) > 0) n = mul(n, -1)
      out.push({ t, point: add(origin, mul(d, t)), normal: n })
    }
  }
  return out.sort((p, q) => p.t - q.t)
}
/**
 * The two ends of a leg-like mesh (world space): the middle of the vertices within `band` of the highest point, and of the
 * lowest point, with how wide each end is. Works for a straight, splayed or bent leg because only the ends are read.
 */
export function legEnds(m: PolyMesh, band = 0.004): { top: V3; bottom: V3; topRadius: number; bottomRadius: number } {
  if (!m.v.length) throw new Error('That part has no points')
  const ys = m.v.map((p) => p[1]), hi = Math.max(...ys), lo = Math.min(...ys)
  const w = Math.max(band, (hi - lo) * 0.02)
  const end = (pick: (p: V3) => boolean) => {
    const ps = m.v.filter(pick), c = ps.reduce((s, p) => add(s, p), [0, 0, 0] as V3)
    const mid = mul(c, 1 / ps.length)
    return { mid, r: Math.max(...ps.map((p) => Math.hypot(p[0] - mid[0], p[2] - mid[2]))) }
  }
  const t = end((p) => p[1] >= hi - w), b = end((p) => p[1] <= lo + w)
  return { top: t.mid, bottom: b.mid, topRadius: t.r, bottomRadius: b.r }
}

// ---------- Cushions: dome (inflate), uneven ovals, rounded edges ----------
/**
 * Plan outline of a cushion, [x, z] points (+z = front). An ellipse / rounded square (rx, rz, n) that can be made
 * uneven: flat_sides flattens the left and right (0..1), flat_front / flat_back flatten one end (0..1), taper makes the
 * front wider (+) or narrower (-) than the back (-0.5..0.5), skew pushes the widest point forward (+) or back (-).
 */
export interface OvalSpec { rx: number; rz: number; n?: number; flat_sides?: number; flat_front?: number; flat_back?: number; taper?: number; skew?: number }
export function ovalOutline(o: OvalSpec, seg = 64): [number, number][] {
  const rx = Math.max(0.01, Math.abs(o.rx)), rz = Math.max(0.01, Math.abs(o.rz))
  const n = clamp(o.n ?? 2, 1.2, 12)
  const fs = clamp(o.flat_sides ?? 0, 0, 1), ff = clamp(o.flat_front ?? 0, 0, 1), fb = clamp(o.flat_back ?? 0, 0, 1)
  const taper = clamp(o.taper ?? 0, -0.6, 0.6), skew = clamp(o.skew ?? 0, -0.6, 0.6)
  // A flatter side is a higher superellipse exponent on that side only.
  const ex = (side: number) => 2 / (side === 0 ? n + fs * 8 : n)
  const out: [number, number][] = []
  for (let k = 0; k < seg; k++) {
    const t = (2 * Math.PI * k) / seg
    const c = Math.cos(t), s = Math.sin(t)
    const flatZ = s > 0 ? ff : fb
    const x = rx * Math.sign(c) * Math.abs(c) ** ex(0)
    let z = rz * Math.sign(s) * Math.abs(s) ** (2 / (n + flatZ * 8))
    // Widest point moves forward or back: z is pushed while x keeps its value.
    z += skew * rz * (1 - (z / rz) ** 2) * 0.5
    const w = 1 + taper * (z / rz)
    out.push([x * w, z])
  }
  return out
}
/** Moves a closed outline inward (d > 0) along its normals; good for smooth outlines and small d. */
function offsetOutline(p: [number, number][], d: number): [number, number][] {
  const n = p.length
  let area = 0
  for (let i = 0; i < n; i++) { const a = p[i], b = p[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1] }
  const sgn = area >= 0 ? 1 : -1
  return p.map((q, i) => {
    const a = p[(i - 1 + n) % n], b = p[(i + 1) % n]
    const tx = b[0] - a[0], tz = b[1] - a[1]
    const l = Math.hypot(tx, tz) || 1
    // Inward normal of a counter-clockwise outline is (-tz, tx).
    return [q[0] + (-tz / l) * d * sgn, q[1] + (tx / l) * d * sgn] as [number, number]
  })
}
export interface CushionSpec {
  /** Plan outline: [x, z] points, or an oval spec. */
  outline: [number, number][] | OvalSpec
  thickness: number
  /** Radius of the rounded edge (default 40% of the thickness; at most half of it). */
  edge?: number
  /** How much the top rises in the middle (m); the rim stays where it is. */
  dome?: number
  /** Dome on the underside too (a loose pillow), m. */
  dome_bottom?: number
  /** dome = round top, pillow = flat middle that rolls off at the edge. */
  profile?: 'dome' | 'pillow'
  segments?: number
  /** Points across the rounded edge (default 4). */
  edge_steps?: number
  /** Rings on the top and bottom (default 6). */
  rings?: number
  /** Center [x, y_bottom, z] of the cushion in model space. */
  at?: V3
}
/** Weight of a dome at relative distance r (0 = middle, 1 = rim). */
const domeWeight = (r: number, profile: 'dome' | 'pillow') => { const u = clamp(r, 0, 1); return profile === 'pillow' ? 1 - u ** 4 : 1 - u * u }
/**
 * A seat cushion as one smooth closed mesh: flat or domed top and bottom, a rounded edge all round, any plan outline.
 * Rings run from the middle of the bottom, over the edge, to the middle of the top, so a dome is smooth.
 */
export function cushionMesh(o: CushionSpec): PolyMesh {
  const seg = clamp(Math.round(o.segments ?? 48), 12, 128)
  const base: [number, number][] = Array.isArray(o.outline) ? resampleOutline(o.outline, seg) : ovalOutline(o.outline, seg)
  const t = Math.max(0.01, o.thickness)
  const r = clamp(o.edge ?? t * 0.4, 0.001, t / 2)
  const steps = clamp(Math.round(o.edge_steps ?? 4), 1, 12)
  const ringsN = clamp(Math.round(o.rings ?? 6), 2, 20)
  const profile = o.profile ?? 'dome'
  const at = o.at ?? [0, 0, 0]
  const cx = base.reduce((s, q) => s + q[0], 0) / base.length, cz = base.reduce((s, q) => s + q[1], 0) / base.length
  const ext = Math.min(...[0, 1].map((a) => { const vals = base.map((q) => q[a]); return (Math.max(...vals) - Math.min(...vals)) / 2 }))
  if (r * 2 >= ext) throw new Error('The rounded edge is larger than the cushion; lower edge or make the outline bigger')
  const inner = offsetOutline(base, r)
  // Section profile: [inset from the outline, height]; bottom rings (inside out), bottom arc, side, top arc, top rings.
  type Ring = { pts: [number, number][]; y: number; scale: number; top?: boolean; bottom?: boolean }
  const rings: Ring[] = []
  const scaled = (pts: [number, number][], s: number) => pts.map(([x, z]) => [cx + (x - cx) * s, cz + (z - cz) * s] as [number, number])
  for (let i = 1; i < ringsN; i++) { const s = i / ringsN; rings.push({ pts: scaled(inner, s), y: 0, scale: s, bottom: true }) }
  for (let k = 0; k <= steps; k++) {
    const phi = -Math.PI / 2 + (Math.PI / 2) * (k / steps)
    const off = r * (1 - Math.cos(phi))
    rings.push({ pts: offsetOutline(base, off), y: r + r * Math.sin(phi), scale: 1 })
  }
  for (let k = 0; k <= steps; k++) {
    const phi = (Math.PI / 2) * (k / steps)
    if (k === 0 && t - 2 * r < 1e-4) continue
    const off = r * (1 - Math.cos(phi))
    rings.push({ pts: offsetOutline(base, off), y: t - r + r * Math.sin(phi), scale: 1 })
  }
  for (let i = ringsN - 1; i >= 1; i--) { const s = i / ringsN; rings.push({ pts: scaled(inner, s), y: t, scale: s, top: true }) }
  const v: V3[] = []
  const lift = (ring: Ring) => (ring.top ? (o.dome ?? 0) * domeWeight(ring.scale, profile) : ring.bottom ? -(o.dome_bottom ?? 0) * domeWeight(ring.scale, profile) : 0)
  v.push([cx, -(o.dome_bottom ?? 0), cz])
  for (const ring of rings) for (const [x, z] of ring.pts) v.push([x, ring.y + lift(ring), z])
  v.push([cx, t + (o.dome ?? 0), cz])
  const f: number[][] = []
  const ringStart = (i: number) => 1 + i * seg
  for (let k = 0; k < seg; k++) f.push([0, ringStart(0) + ((k + 1) % seg), ringStart(0) + k])
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < seg; k++) {
    const k2 = (k + 1) % seg
    f.push([ringStart(i) + k, ringStart(i) + k2, ringStart(i + 1) + k2, ringStart(i + 1) + k])
  }
  const last = ringStart(rings.length - 1), top = v.length - 1
  for (let k = 0; k < seg; k++) f.push([top, last + k, last + ((k + 1) % seg)])
  let mesh: PolyMesh = { v: v.map((p) => [p[0] + at[0], p[1] + at[1], p[2] + at[2]] as V3), f, smooth: true }
  // Faces must point outward: a positive volume.
  let vol = 0
  for (const face of mesh.f) { const a = mesh.v[face[0]]; for (let i = 1; i + 1 < face.length; i++) vol += dot(a, cross(mesh.v[face[i]], mesh.v[face[i + 1]])) }
  if (vol < 0) mesh = { ...mesh, f: mesh.f.map((x) => [...x].reverse()) }
  return round(mesh)
}
/**
 * Pushes the middle of one side of a part out (a domed cushion top) while its rim stays put. side max = the +axis side
 * (the top for y). Only points whose surface faces that way move; their distance from the middle, measured against the
 * part's own outline in that direction, decides how much (1 at the middle, 0 at the rim).
 */
export function inflate(m: PolyMesh, o: { axis?: Axis; side?: 'max' | 'min'; amount: number; profile?: 'dome' | 'pillow'; keep?: number; center?: [number, number] }): { mesh: PolyMesh; moved: number } {
  const A = AX[o.axis ?? 'y']
  const [a0, a1] = [0, 1, 2].filter((i) => i !== A)
  const dir = o.side === 'min' ? -1 : 1
  const N = vertexNormals(m)
  const b = bounds(m)
  const c: [number, number] = o.center ?? [(b.min[a0] + b.max[a0]) / 2, (b.min[a1] + b.max[a1]) / 2]
  // Outline radius per direction (from all points), so an oval or a squarish cushion domes evenly to its own rim.
  const BINS = 90
  const rim = new Array(BINS).fill(0)
  const binOf = (x: number, z: number) => Math.floor(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * BINS) % BINS
  for (const p of m.v) { const x = p[a0] - c[0], z = p[a1] - c[1]; const k = binOf(x, z); rim[k] = Math.max(rim[k], Math.hypot(x, z)) }
  // Fill empty bins from their neighbours.
  for (let pass = 0; pass < BINS; pass++) for (let k = 0; k < BINS; k++) if (!rim[k]) rim[k] = Math.max(rim[(k + 1) % BINS], rim[(k - 1 + BINS) % BINS])
  const rimAt = (x: number, z: number) => {
    const t = ((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * BINS - 0.5
    const k0 = ((Math.floor(t) % BINS) + BINS) % BINS, k1 = (k0 + 1) % BINS, u = t - Math.floor(t)
    return Math.max(1e-6, rim[k0] * (1 - u) + rim[k1] * u)
  }
  const keep = clamp(o.keep ?? 0, 0, 0.9)
  const profile = o.profile ?? 'dome'
  let moved = 0
  const v = m.v.map((p, i) => {
    if (N[i][A] * dir < 0.35) return p
    const x = p[a0] - c[0], z = p[a1] - c[1]
    const rr = Math.hypot(x, z) / rimAt(x, z)
    // keep: the outer band (as a share of the radius) stays flat.
    const w = domeWeight(rr / (1 - keep), profile)
    if (w <= 0) return p
    moved++
    const q: V3 = [...p]
    q[A] += dir * o.amount * w
    return q
  })
  return { mesh: round({ ...m, v }), moved }
}
export interface FitInsideOptions {
  gap?: number; lift?: number; center?: boolean; shrink?: boolean; fill?: boolean
  /** Find the seat in the container first (the lowest flat part inside it), wherever the part is now. Default: only when the part is not over the container. */
  find_seat?: boolean
}
/**
 * The seat of a container: the middle (x, z) of the lowest flat floor seen from above, e.g. the bottom of a bowl-shaped chair
 * shell. Scans a grid over the container; the lowest top surface is the floor, and its flat neighbours give the middle.
 */
export function findSeat(K: PolyMesh): { x: number; z: number; y: number } | null {
  const b = bounds(K), top = b.max[1] + 0.05
  const N = 28
  const pts: { x: number; z: number; y: number }[] = []
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = b.min[0] + ((i + 0.5) / N) * b.size[0], z = b.min[2] + ((j + 0.5) / N) * b.size[2]
    const h = rayHits(K, [x, top, z], [0, -1, 0])[0]
    if (h) pts.push({ x, z, y: h.point[1] })
  }
  if (!pts.length) return null
  const low = Math.min(...pts.map((p) => p.y))
  // The seat floor: points within 3 cm (or 6% of the height) of the lowest top surface; the largest connected area would be
  // best, but one floor is the usual case, so their middle is used.
  const tol = Math.max(0.03, b.size[1] * 0.06)
  const floor = pts.filter((p) => p.y <= low + tol)
  const cx = floor.reduce((s, p) => s + p.x, 0) / floor.length, cz = floor.reduce((s, p) => s + p.z, 0) / floor.length
  return { x: cx, z: cz, y: low }
}
/**
 * Where a part (a cushion) must go to sit in the hollow of a container (a seat shell), both in world space. `part` is the part's
 * world mesh as it is now. The result is a horizontal scale s (about the middle of the part's footprint, only x and z) and an
 * offset to add: the part is centered in the hollow, rests on the surface under it (the highest support, so nothing sinks in),
 * and is the largest size (up to the current one, or 1.5x with fill) that keeps `gap` from the walls and does not go into the
 * shell. If it is not over the container, it first moves to the container's seat. Works for a tilted part too, because the
 * scaling is done on the world mesh, not on the part's own axes.
 */
export function fitInsidePlan(K: PolyMesh, part: PolyMesh, o: FitInsideOptions = {}, names = { part: 'the part', container: 'the container' }) {
  const gap = Math.max(0, o.gap ?? 0.01), lift = o.lift ?? 0
  const kb = bounds(K)
  const top = kb.max[1] + 0.05
  const warnings: string[] = []
  const pb = bounds(part)
  const c0: [number, number] = [(pb.min[0] + pb.max[0]) / 2, (pb.min[2] + pb.max[2]) / 2]
  /** The part scaled across by s about its footprint middle, then moved by off. */
  const worldAt = (s: number, off: V3): PolyMesh => ({ ...part, v: part.v.map((v) => [c0[0] + (v[0] - c0[0]) * s + off[0], v[1] + off[1], c0[1] + (v[2] - c0[1]) * s + off[2]] as V3) })
  const sample = (list: V3[], n: number) => { const step = Math.max(1, Math.floor(list.length / n)); return list.filter((_, i) => i % step === 0) }
  /** Heights where a vertical line through (x, z) crosses the container, top down (an edge shared by two triangles counts once). */
  const column = (x: number, z: number) => {
    const ys = rayHits(K, [x, top, z], [0, -1, 0]).map((h) => h.point[1])
    return ys.filter((y, i) => i === 0 || ys[i - 1] - y > 1e-6)
  }
  /**
   * How far the part must move up to rest: for each underside point, the surface it stands on. A point in the open stands on the
   * next crossing below; one inside the shell's material, or under it, is pushed up to the top of that layer.
   */
  const restLift = (m: PolyMesh, core = false) => {
    const b = bounds(m), h = b.size[1]
    const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, hx = b.size[0] / 2 || 1, hz = b.size[2] / 2 || 1
    // core: the middle of the underside only, so a part that is still too wide is not perched on the rim while it is sized.
    const low = sample(m.v.filter((v) => v[1] <= b.min[1] + Math.max(0.004, h * 0.3) && (!core || Math.hypot((v[0] - cx) / hx, (v[2] - cz) / hz) < 0.55)), 120)
    let need = -Infinity, hits = 0, missed = 0
    for (const v of low) {
      const ys = column(v[0], v[2])
      if (!ys.length) { missed++; continue }
      const above = ys.filter((y) => y > v[1] + 1e-6), below = ys.filter((y) => y <= v[1] + 1e-6)
      const support = above.length % 2 === 1 ? above[above.length - 1] : below.length ? below[0] : above[above.length - 2]
      if (support === undefined) { missed++; continue }
      need = Math.max(need, support - v[1])
      hits++
    }
    return { need: hits ? need : 0, hits, missed }
  }
  /** Points of the part inside the container's material. */
  const inside = (m: PolyMesh) => sample(m.v, 2500).filter((v) => column(v[0], v[2]).filter((y) => y > v[1] + 1e-4).length % 2 === 1).length
  const DIRS = 36
  const dirs = Array.from({ length: DIRS }, (_, k) => { const a = (2 * Math.PI * k) / DIRS; return [Math.cos(a), 0, Math.sin(a)] as V3 })
  const binOf = (x: number, z: number) => Math.round((((Math.atan2(z, x) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI)) * DIRS) % DIRS
  /** Room left (wall distance - gap - reach) per direction around the part's middle, the least of slices at its bottom, middle and top. */
  const clearance = (m: PolyMesh) => {
    const b = bounds(m), cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, h = b.size[1]
    const out = dirs.map((d) => ({ d, room: Infinity, walled: false }))
    for (const f of [0.15, 0.5, 0.85]) {
      const y = b.min[1] + h * f, band = Math.max(0.004, h * 0.18)
      const r = new Array(DIRS).fill(0)
      for (const v of m.v) if (Math.abs(v[1] - y) <= band) { const x = v[0] - cx, z = v[2] - cz; const k = binOf(x, z); r[k] = Math.max(r[k], Math.hypot(x, z)) }
      for (let pass = 0; pass < 4; pass++) for (let k = 0; k < DIRS; k++) if (!r[k]) r[k] = Math.max(r[(k + 1) % DIRS], r[(k - 1 + DIRS) % DIRS])
      dirs.forEach((d, k) => {
        const hit = rayHits(K, [cx, y, cz], d)[0]
        if (!hit || !r[k]) return
        out[k].walled = true
        out[k].room = Math.min(out[k].room, hit.t - gap - r[k])
      })
    }
    return out
  }
  const add3 = (p: V3, d: V3): V3 => [r4(p[0] + d[0]), r4(p[1] + d[1]), r4(p[2] + d[2])]
  // Start: over the container, or at its seat.
  let start: V3 = [0, 0, 0]
  const overContainer = restLift(part, true).hits > 0
  let seat: { x: number; z: number; y: number } | null = null
  if (!overContainer || o.find_seat) {
    seat = findSeat(K)
    if (!seat) throw new Error(`"${names.container}" has nothing to sit in: no surface seen from above`)
    start = [seat.x - c0[0], 0, seat.z - c0[1]]
    if (!overContainer) warnings.push(`"${names.part}" was not over "${names.container}", so it was moved to the seat first.`)
  }
  /** Places the part at scale s: rested, centered, rested again. */
  const placeAt = (s: number) => {
    let off = start
    let rest = restLift(worldAt(s, off), true)
    if (!rest.hits) rest = restLift(worldAt(s, off))
    if (!rest.hits) return null
    off = add3(off, [0, rest.need + lift, 0])
    for (let i = 0; i < 4; i++) {
      const cl = clearance(worldAt(s, off)).filter((x) => x.walled)
      if (o.center === false || cl.length < DIRS / 3) break
      let sx = 0, sz = 0
      cl.forEach((x) => { sx += x.d[0] * x.room; sz += x.d[2] * x.room })
      sx = (2 * sx) / cl.length; sz = (2 * sz) / cl.length
      if (Math.hypot(sx, sz) < 0.001) break
      off = add3(off, [sx, 0, sz])
      rest = restLift(worldAt(s, off), true)
      if (!rest.hits) return null
      off = add3(off, [0, rest.need + lift, 0])
    }
    // Rest on the whole underside (in a bowl the outer edge of the underside carries it).
    const full = restLift(worldAt(s, off))
    if (full.hits) off = add3(off, [0, full.need + lift, 0])
    const m = worldAt(s, off)
    const cl = clearance(m).filter((x) => x.walled)
    const room = cl.length ? Math.min(...cl.map((x) => x.room)) : Infinity
    const poking = inside(m)
    const aboveRim = bounds(m).min[1] >= kb.max[1] - 0.005
    return { off, s, room, walled: cl.length, poking, rest: full, ok: room >= -0.002 && poking === 0 && cl.length >= DIRS / 3 && !aboveRim, clear: cl.map((x) => x.room + gap) }
  }
  const first = placeAt(1)
  if (!first) throw new Error(`Nothing of "${names.container}" is under "${names.part}", even at its seat. Is "${names.container}" the right shell?`)
  let best = first
  // Too big to sit in the hollow, it perches on the rim above the walls: try a small size before deciding there are no walls.
  const open = first.walled < DIRS / 3 && (placeAt(0.3)?.walled ?? 0) < DIRS / 3
  if (open) warnings.push(`"${names.container}" has no walls around it at its height, so only its place and height were fitted.`)
  else if (o.fill || (!first.ok && o.shrink !== false)) {
    // Largest size that fits (bisection on the scale across).
    let lo = 0.05, hi = o.fill ? 1.5 : 1
    let found: typeof first | null = first.ok && !o.fill ? first : null
    if (o.fill && first.ok) lo = 1, found = first
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2, r = placeAt(mid)
      if (r?.ok) { lo = mid; found = r } else hi = mid
    }
    if (!found) throw new Error(`"${names.part}" cannot fit inside "${names.container}" with a ${Math.round(gap * 1000) / 10} cm gap`)
    best = found
  } else if (!first.ok) warnings.push(`It does not fit at this size: ${first.poking ? `${first.poking} points go into the shell` : first.room < 0 ? `${Math.round(-first.room * 1000) / 10} cm too wide` : 'its edge rests on the rim'} (shrink is off).`)
  if (best.rest.missed) warnings.push(`${best.rest.missed} points of its underside are not over "${names.container}".`)
  return {
    /** Scale across about the footprint middle `center`, then move by `offset`. */
    scale: r4(best.s), center: c0, offset: best.off,
    moved_by: best.off, scale_across: r4(best.s), rests_on_points: best.rest.hits, moved_to_seat: !!seat,
    gap_to_walls_cm: best.clear.length ? { min: Math.round(Math.min(...best.clear) * 1000) / 10, max: Math.round(Math.max(...best.clear) * 1000) / 10 } : null,
    ...(best.walled && best.walled < DIRS ? { open_directions: DIRS - best.walled } : {}), ...(warnings.length ? { warnings } : {}),
    /** The part's world mesh after the fit. */
    mesh: worldAt(best.s, best.off),
  }
}
/**
 * The part transform that gives the result of fitInsidePlan, for a part that is upright (no tilt about x or z): its own x and z
 * scale by s, which scales the world footprint about the part's position; the extra shift moves that to the footprint middle.
 */
export function fitTransform(part: { position: V3; scale: V3 }, r: { scale: number; center: [number, number]; offset: V3 }): { position: V3; scale: V3 } {
  const s = r.scale
  return {
    position: [r4(part.position[0] + r.offset[0] + (1 - s) * (r.center[0] - part.position[0])), r4(part.position[1] + r.offset[1]), r4(part.position[2] + r.offset[2] + (1 - s) * (r.center[1] - part.position[2]))],
    scale: [r4(part.scale[0] * s), part.scale[1], r4(part.scale[2] * s)],
  }
}

/**
 * How rough a surface is: the average distance (m) between a point and the center of its neighbors, over the points in a region
 * (all points when none). Open-edge points compare with their neighbors along the edge. Lower is smoother; a flat or evenly curved
 * surface is close to 0. Used to report whether a smoothing really changed something.
 */
export function roughness(m: PolyMesh, region?: Region, soft = 0): number {
  const nb: Set<number>[] = m.v.map(() => new Set())
  const border: Set<number>[] = m.v.map(() => new Set())
  const directed = new Set<string>()
  for (const f of m.f) f.forEach((a, i) => directed.add(`${a}_${f[(i + 1) % f.length]}`))
  for (const f of m.f) f.forEach((a, i) => { const b = f[(i + 1) % f.length]; nb[a].add(b); nb[b].add(a); if (!directed.has(`${b}_${a}`)) { border[a].add(b); border[b].add(a) } })
  let sum = 0, n = 0
  m.v.forEach((p, i) => {
    if (weightOf(p, region, soft) <= 0) return
    const ring = border[i].size ? border[i] : nb[i]
    if (!ring.size) return
    const avg = mul([...ring].reduce((q, j) => add(q, m.v[j]), [0, 0, 0] as V3), 1 / ring.size)
    sum += len(sub(avg, p)); n++
  })
  return n ? sum / n : 0
}
