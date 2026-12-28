/**
 * Finds the two skins of a shell in a mesh that was never made with Shell (an imported model, a result of a boolean, a hollow
 * made by hand): a face and the face across the wall that looks the opposite way are a pair. Of each pair, the face with more
 * open space in front of it is the outside; the one looking into a hollow is the inside. Pure (no store).
 */
import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { polyToGeometry } from './modelGeo'
import { faceGeom, type FaceSide } from './modelFaces'
import type { PolyMesh } from './modelStudio'
export interface Skins { side: FaceSide[]; pairs: number; outer: number; inner: number; rim: number }
/** Unit directions in a cone around +z: the axis, then two rings. */
const CONE = (() => {
  const d: [number, number, number][] = [[0, 0, 1]]
  for (const [deg, n] of [[35, 6], [65, 6]] as const) for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + (deg === 65 ? Math.PI / n : 0); d.push([Math.sin((deg * Math.PI) / 180) * Math.cos(a), Math.sin((deg * Math.PI) / 180) * Math.sin(a), Math.cos((deg * Math.PI) / 180)]) }
  return d
})()
export function detectSkins(m: PolyMesh, o: { maxThickness?: number } = {}): Skins | null {
  if (m.f.length < 2 || m.f.length > 30000) return null
  const g = polyToGeometry(m)
  const triFace: number[] = g.userData.triFace
  // indirect: the triangles keep their order, so a hit maps back to its face through triFace.
  const bvh = new MeshBVH(g, { indirect: true })
  const fg = faceGeom(m)
  const box = new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute)
  const diag = box.getSize(new THREE.Vector3()).length()
  const eps = Math.max(1e-4, diag * 1e-4)
  const maxT = o.maxThickness ?? Math.min(0.2, diag / 4)
  const ray = new THREE.Ray()
  const hitFace = (origin: THREE.Vector3, dir: THREE.Vector3) => {
    ray.origin.copy(origin); ray.direction.copy(dir)
    const h = bvh.raycastFirst(ray, THREE.DoubleSide)
    return h ? { face: triFace[h.faceIndex!], d: h.distance } : null
  }
  // 1. The face across the wall: look into the material, and the first face met must look back at us.
  const partner = new Array<number>(m.f.length).fill(-1)
  const c = new THREE.Vector3(), n = new THREE.Vector3(), back = new THREE.Vector3()
  m.f.forEach((_, f) => {
    c.set(...fg[f].c); n.set(...fg[f].n)
    const h = hitFace(c.clone().addScaledVector(n, -eps), back.copy(n).negate())
    if (!h || h.face === f || h.d > maxT) return
    const q = fg[h.face].n
    if (q[0] * n.x + q[1] * n.y + q[2] * n.z < -0.5) partner[f] = h.face
  })
  // 2. How open is the space in front of each paired face: the share of rays that leave without hitting anything.
  const open = new Array<number>(m.f.length).fill(0)
  const u = new THREE.Vector3(), v = new THREE.Vector3(), dir = new THREE.Vector3(), org = new THREE.Vector3()
  m.f.forEach((_, f) => {
    if (partner[f] < 0) return
    c.set(...fg[f].c); n.set(...fg[f].n)
    u.copy(Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).cross(n).normalize()
    v.crossVectors(n, u)
    org.copy(c).addScaledVector(n, eps)
    let free = 0
    for (const [a, b, k] of CONE) { dir.set(0, 0, 0).addScaledVector(u, a).addScaledVector(v, b).addScaledVector(n, k); if (!hitFace(org, dir)) free++ }
    open[f] = free / CONE.length
  })
  const side: FaceSide[] = m.f.map(() => '')
  let pairs = 0
  m.f.forEach((f, i) => {
    const j = partner[i]
    if (j < 0) return
    // Both ways agree, or the nearer partner decides.
    const outer = open[i] > open[j] || (open[i] === open[j] && i < j)
    side[i] = outer ? 'o' : 'i'
    if (partner[j] === i && i < j) pairs++
    void f
  })
  // 3. A wall that joins an outer face to an inner one is the rim.
  const edgeSides = new Map<string, Set<FaceSide>>()
  m.f.forEach((f, i) => f.forEach((a, k) => { const b = f[(k + 1) % f.length]; const key = a < b ? `${a}_${b}` : `${b}_${a}`; (edgeSides.get(key) ?? edgeSides.set(key, new Set()).get(key)!).add(side[i]) }))
  m.f.forEach((f, i) => {
    if (side[i]) return
    const seen = new Set<FaceSide>()
    f.forEach((a, k) => { const b = f[(k + 1) % f.length]; for (const s of edgeSides.get(a < b ? `${a}_${b}` : `${b}_${a}`) ?? []) seen.add(s) })
    if (seen.has('o') && seen.has('i')) side[i] = 'r'
  })
  const count = (s: FaceSide) => side.filter((x) => x === s).length
  const outer = count('o'), inner = count('i')
  if (!outer || !inner) return null
  return { side, pairs, outer, inner, rim: count('r') }
}
