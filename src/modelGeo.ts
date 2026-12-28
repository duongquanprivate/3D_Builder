/**
 * Pure geometry helpers for Model mode (no store, no browser APIs): polygon mesh <-> three.js geometry.
 * Kept separate from modelStudio.ts so they can be used and tested without the app state.
 */
import * as THREE from 'three'
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { PolyMesh } from './modelStudio'
const r4 = (n: number) => Math.round(n * 10000) / 10000
/** UVs in meters: each triangle projected on its dominant axis (box mapping), so textures keep real scale. */
export function meterUVs(g: THREE.BufferGeometry) {
  const geo = g.index ? g.toNonIndexed() : g
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const uv = new Float32Array(pos.count * 2)
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3()
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2)
    n.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b))
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z)
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? a : k === 1 ? b : c
      const [u, v] = ax >= ay && ax >= az ? [p.z, p.y] : ay >= az ? [p.x, p.z] : [p.x, p.y]
      uv[(i + k) * 2] = u
      uv[(i + k) * 2 + 1] = v
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return geo
}
/** Triangulates a polygon mesh (concave faces too) into flat or creased-smooth triangles. */
export function polyToGeometry(m: PolyMesh) {
  const pos: number[] = []
  const triFace: number[] = []
  m.f.forEach((f, fi) => {
    if (f.length < 3) return
    const pts = f.map((i) => new THREE.Vector3(...m.v[i]))
    const n = newell(pts)
    const tris = triangulate(pts, n)
    for (const t of tris) {
      for (const k of t) pos.push(pts[k].x, pts[k].y, pts[k].z)
      triFace.push(fi)
    }
  })
  let g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g = meterUVs(g)
  g = toCreasedNormals(g, m.smooth ? Math.PI / 3 : Math.PI / 10)
  // Triangle -> face, for picking faces in the editor.
  g.userData.triFace = triFace
  return g
}
export function newell(pts: THREE.Vector3[]) {
  const n = new THREE.Vector3()
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]
    n.x += (a.y - b.y) * (a.z + b.z)
    n.y += (a.z - b.z) * (a.x + b.x)
    n.z += (a.x - b.x) * (a.y + b.y)
  }
  return n.lengthSq() > 1e-16 ? n.normalize() : n.set(0, 1, 0)
}
function triangulate(pts: THREE.Vector3[], n: THREE.Vector3): number[][] {
  if (pts.length === 3) return [[0, 1, 2]]
  const u = new THREE.Vector3(), v = new THREE.Vector3()
  u.copy(Math.abs(n.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).cross(n).normalize()
  v.crossVectors(n, u)
  const flat = pts.map((p) => new THREE.Vector2(p.dot(u), p.dot(v)))
  const tris = THREE.ShapeUtils.triangulateShape(flat, [])
  // ShapeUtils returns CCW triangles in 2D; keep the face's winding.
  const ccw = !THREE.ShapeUtils.isClockWise(flat)
  return tris.map((t) => (ccw ? t : [t[0], t[2], t[1]]))
}

/** Turns any geometry into a polygon mesh: shared vertices, coplanar neighbor triangles merged into faces. */
export function geometryToPoly(src: THREE.BufferGeometry, smooth = false): PolyMesh {
  const g0 = src.clone()
  for (const k of Object.keys(g0.attributes)) if (k !== 'position') g0.deleteAttribute(k)
  const g = mergeVertices(g0, 1e-5)
  const pos = g.getAttribute('position') as THREE.BufferAttribute
  const idx = g.index ? Array.from(g.index.array) : [...Array(pos.count).keys()]
  const v: [number, number, number][] = []
  for (let i = 0; i < pos.count; i++) v.push([r4(pos.getX(i)), r4(pos.getY(i)), r4(pos.getZ(i))])
  const tris: number[][] = []
  for (let i = 0; i < idx.length; i += 3) {
    const t = [idx[i], idx[i + 1], idx[i + 2]]
    if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) tris.push(t)
  }
  const V = (i: number) => new THREE.Vector3(...v[i])
  const normals = tris.map((t) => new THREE.Vector3().subVectors(V(t[2]), V(t[1])).cross(new THREE.Vector3().subVectors(V(t[0]), V(t[1]))).normalize())
  const planeD = tris.map((t, i) => normals[i].dot(V(t[0])))
  // Triangles sharing an edge.
  const edgeTris = new Map<string, number[]>()
  tris.forEach((t, ti) => { for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; const key = a < b ? `${a}_${b}` : `${b}_${a}`; edgeTris.set(key, [...(edgeTris.get(key) ?? []), ti]) } })
  const group = new Array(tris.length).fill(-1)
  let gid = 0
  for (let i = 0; i < tris.length; i++) {
    if (group[i] >= 0) continue
    const stack = [i]
    group[i] = gid
    while (stack.length) {
      const ti = stack.pop()!
      const t = tris[ti]
      for (let k = 0; k < 3; k++) {
        const a = t[k], b = t[(k + 1) % 3]
        for (const tj of edgeTris.get(a < b ? `${a}_${b}` : `${b}_${a}`) ?? []) {
          if (group[tj] >= 0 || normals[tj].dot(normals[i]) < 0.9999 || Math.abs(planeD[tj] - planeD[i]) > 1e-4) continue
          group[tj] = gid
          stack.push(tj)
        }
      }
    }
    gid++
  }
  const faces: number[][] = []
  for (let gI = 0; gI < gid; gI++) {
    const members = tris.filter((_, i) => group[i] === gI)
    if (members.length === 1) { faces.push(members[0]); continue }
    const directed = new Set<string>()
    for (const t of members) for (let k = 0; k < 3; k++) directed.add(`${t[k]}_${t[(k + 1) % 3]}`)
    const next = new Map<number, number>()
    let ok = true
    for (const e of directed) {
      const [a, b] = e.split('_').map(Number)
      if (directed.has(`${b}_${a}`)) continue
      if (next.has(a)) { ok = false; break }
      next.set(a, b)
    }
    // One clean boundary loop -> one polygon; holes or odd topology keep their triangles.
    const start = next.keys().next().value
    const loop: number[] = []
    if (ok && start !== undefined) {
      let cur: number | undefined = start
      while (cur !== undefined && loop.length <= next.size) {
        loop.push(cur)
        cur = next.get(cur)
        if (cur === start) break
      }
      if (cur !== start || loop.length !== next.size) ok = false
    }
    if (ok && loop.length >= 3) faces.push(dropCollinear(loop, v))
    else faces.push(...members)
  }
  return { v, f: faces, ...(smooth ? { smooth } : {}) }
}
function dropCollinear(loop: number[], v: [number, number, number][]) {
  const out = loop.filter((cur, i) => {
    const a = new THREE.Vector3(...v[loop[(i - 1 + loop.length) % loop.length]]), b = new THREE.Vector3(...v[cur]), c = new THREE.Vector3(...v[loop[(i + 1) % loop.length]])
    return new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, b)).length() > 1e-7
  })
  return out.length >= 3 ? out : loop
}

// ---------- Texture direction ----------
/**
 * How a texture lies on a part. mode "box" (default): each face is projected along its dominant axis; "planar": the whole part
 * is projected along `axis`; "wrap": the texture wraps around `axis` like a label on a can. grain = the axis the fibers or
 * wood grain should run along (the texture's horizontal direction); rotation in degrees; scale stretches u, v; offset shifts in meters.
 */
export interface UVSettings { mode?: 'box' | 'planar' | 'wrap'; axis?: 'x' | 'y' | 'z'; grain?: 'x' | 'y' | 'z'; rotation?: number; scale?: [number, number]; offset?: [number, number] }
const AXI = { x: 0, y: 1, z: 2 } as const
/** Rewrites the uv attribute of a non-indexed geometry (UVs are in meters, so the texture scale of the material keeps its real size). */
export function applyUV(g: THREE.BufferGeometry, uv: UVSettings | undefined) {
  if (!uv) return g
  const pos = g.getAttribute('position') as THREE.BufferAttribute
  const out = new Float32Array(pos.count * 2)
  const mode = uv.mode ?? 'box'
  const grain = uv.grain ? AXI[uv.grain] : -1
  const rot = ((uv.rotation ?? 0) * Math.PI) / 180, cs = Math.cos(rot), sn = Math.sin(rot)
  const [sx, sy] = uv.scale ?? [1, 1], [ox, oy] = uv.offset ?? [0, 0]
  const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  g.computeBoundingBox()
  const bb = g.boundingBox!
  const R = Math.max(0.01, Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) / 2)
  const ca = AXI[uv.axis ?? 'y']
  // Which two axes form the picture plane, and which of them is horizontal (u).
  const pick = (a: number, b: number): [number, number] => (grain === b ? [b, a] : grain === a ? [a, b] : [a, b])
  for (let i = 0; i < pos.count; i += 3) {
    P.forEach((p, k) => p.fromBufferAttribute(pos, i + k))
    const n = new THREE.Vector3().subVectors(P[2], P[1]).cross(new THREE.Vector3().subVectors(P[0], P[1]))
    const dom = Math.abs(n.x) >= Math.abs(n.y) && Math.abs(n.x) >= Math.abs(n.z) ? 0 : Math.abs(n.y) >= Math.abs(n.z) ? 1 : 2
    let pair: [number, number] | null = null
    if (mode === 'planar') pair = pick(...(ca === 0 ? [2, 1] : ca === 1 ? [0, 2] : [0, 1]) as [number, number])
    else if (mode === 'box') {
      const def: [number, number] = dom === 0 ? [2, 1] : dom === 1 ? [0, 2] : [0, 1]
      pair = def.includes(grain) ? pick(def[0], def[1]) : def
    }
    const tri: [number, number][] = []
    if (pair) P.forEach((p) => tri.push([p.getComponent(pair![0]), p.getComponent(pair![1])]))
    else {
      // Wrap: angle around the axis times a fixed radius, shifted by whole turns so a triangle never spans the seam.
      // A point on the axis (a cap center) has no angle of its own, so it takes the average of the others.
      const [a, b] = ca === 0 ? [1, 2] : ca === 1 ? [2, 0] : [0, 1]
      const rad = P.map((p) => Math.hypot(p.getComponent(a), p.getComponent(b)))
      const angs: (number | null)[] = P.map((p, k) => (rad[k] > 1e-6 ? Math.atan2(p.getComponent(b), p.getComponent(a)) : null))
      const base = angs.find((x) => x !== null) ?? 0
      const fixed = angs.map((x) => { if (x === null) return null; let d = x; while (d - base > Math.PI) d -= 2 * Math.PI; while (d - base < -Math.PI) d += 2 * Math.PI; return d })
      const have = fixed.filter((x): x is number => x !== null)
      const mean = have.length ? have.reduce((s, x) => s + x, 0) / have.length : 0
      P.forEach((p, k) => { const ang = fixed[k] ?? mean; tri.push(grain === ca ? [p.getComponent(ca), ang * R] : [ang * R, p.getComponent(ca)]) })
    }
    tri.forEach(([u, v], k) => {
      const uu = (u * cs - v * sn) * sx + ox, vv = (u * sn + v * cs) * sy + oy
      out[(i + k) * 2] = uu; out[(i + k) * 2 + 1] = vv
    })
  }
  g.setAttribute('uv', new THREE.BufferAttribute(out, 2))
  return g
}
