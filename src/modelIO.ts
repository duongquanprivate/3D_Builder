/**
 * Reading outside models into Model mode (OBJ, GLB) and writing the model out. Pure functions: no store.
 */
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { PolyMesh } from './modelStudio'

export const MAX_IMPORT_TRIANGLES = 60000
export interface ImportedMesh { name: string; mesh: PolyMesh }
const r4 = (n: number) => Math.round(n * 10000) / 10000

/** Wavefront OBJ text -> meshes (one per "o" or "g" group). Faces keep their corner count; negative indices work; uv and normals are ignored. */
export function parseObj(text: string): ImportedMesh[] {
  const pos: [number, number, number][] = []
  const groups: { name: string; f: number[][] }[] = [{ name: 'Imported', f: [] }]
  const lines = text.split(/\r?\n/)
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line[0] === '#') continue
    const t = line.split(/\s+/)
    if (t[0] === 'v') {
      const p = [Number(t[1]), Number(t[2]), Number(t[3])]
      if (!p.every(Number.isFinite)) throw new Error('The OBJ file has a point that is not a number')
      pos.push(p as [number, number, number])
    } else if (t[0] === 'o' || t[0] === 'g') {
      const name = t.slice(1).join(' ').trim() || 'Part'
      const cur = groups[groups.length - 1]
      if (!cur.f.length) cur.name = name
      else groups.push({ name, f: [] })
    } else if (t[0] === 'f') {
      const ids = t.slice(1).map((x) => { const i = parseInt(x.split('/')[0], 10); if (!Number.isFinite(i) || i === 0) throw new Error('The OBJ file has a bad face'); return i > 0 ? i - 1 : pos.length + i })
      if (ids.length >= 3 && ids.every((i) => i >= 0 && i < pos.length)) groups[groups.length - 1].f.push(ids)
    }
  }
  const out: ImportedMesh[] = []
  for (const g of groups) {
    if (!g.f.length) continue
    const used = new Map<number, number>()
    const v: [number, number, number][] = []
    const f = g.f.map((face) => face.map((i) => { if (!used.has(i)) { used.set(i, v.length); v.push(pos[i]) } return used.get(i)! }))
    out.push({ name: g.name.slice(0, 40), mesh: { v: v.map((p) => [r4(p[0]), r4(p[1]), r4(p[2])]), f } })
  }
  if (!out.length) throw new Error('The OBJ file has no faces')
  return out
}
/** A triangle geometry (any transform already applied) -> polygon mesh with shared points. */
export function trianglesToPoly(src: THREE.BufferGeometry): PolyMesh {
  const g0 = src.clone()
  for (const k of Object.keys(g0.attributes)) if (k !== 'position') g0.deleteAttribute(k)
  const g = mergeVertices(g0, 1e-5)
  const p = g.getAttribute('position') as THREE.BufferAttribute
  const idx = g.index ? Array.from(g.index.array) : [...Array(p.count).keys()]
  const v: [number, number, number][] = []
  for (let i = 0; i < p.count; i++) v.push([r4(p.getX(i)), r4(p.getY(i)), r4(p.getZ(i))])
  const f: number[][] = []
  for (let i = 0; i < idx.length; i += 3) if (idx[i] !== idx[i + 1] && idx[i + 1] !== idx[i + 2] && idx[i] !== idx[i + 2]) f.push([idx[i], idx[i + 1], idx[i + 2]])
  return { v, f }
}
/** GLB bytes -> meshes in the file's own units (meters), world transforms applied. */
export async function parseGlb(buf: ArrayBuffer): Promise<ImportedMesh[]> {
  const gltf = await new Promise<{ scene: THREE.Group }>((res, rej) => new GLTFLoader().parse(buf, '', res as any, (e) => rej(new Error(`Could not read the GLB: ${(e as any)?.message ?? e}`))))
  gltf.scene.updateMatrixWorld(true)
  const out: ImportedMesh[] = []
  let tris = 0
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || !m.geometry) return
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld)
    tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3
    if (tris > MAX_IMPORT_TRIANGLES) throw new Error(`The model has more than ${MAX_IMPORT_TRIANGLES.toLocaleString()} triangles. Model mode takes lighter models; reduce it in another program first.`)
    out.push({ name: (m.name || 'Part').slice(0, 40), mesh: trianglesToPoly(g) })
  })
  if (!out.length) throw new Error('The GLB has no meshes')
  return out
}
/** Bounding box of several meshes. */
export function boxOf(list: ImportedMesh[]) {
  const b = new THREE.Box3()
  for (const { mesh } of list) for (const p of mesh.v) b.expandByPoint(new THREE.Vector3(...p))
  return b
}
/**
 * Scales (to a longest side or a [w, h, d] size), and puts the model on the floor with its footprint centered at `at` = [x, z].
 * Returns copies; the factor is what was applied.
 */
export function placeImported(list: ImportedMesh[], o: { longestSide?: number; size?: [number | null, number | null, number | null]; at?: [number, number] } = {}) {
  const b = boxOf(list), sz = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3())
  let k: [number, number, number] = [1, 1, 1]
  if (o.size) k = o.size.map((s, i) => (s && sz.getComponent(i) > 1e-9 ? s / sz.getComponent(i) : NaN)) as [number, number, number]
  if (o.size && k.some(Number.isNaN)) { const f = k.find((x) => !Number.isNaN(x)) ?? 1; k = k.map((x) => (Number.isNaN(x) ? f : x)) as [number, number, number] }
  else if (o.longestSide) { const f = o.longestSide / Math.max(sz.x, sz.y, sz.z, 1e-9); k = [f, f, f] }
  const at = o.at ?? [0, 0]
  const moved = list.map(({ name, mesh }) => ({
    name,
    mesh: { ...mesh, v: mesh.v.map((p) => [r4((p[0] - c.x) * k[0] + at[0]), r4((p[1] - b.min.y) * k[1]), r4((p[2] - c.z) * k[2] + at[1])] as [number, number, number]) },
  }))
  return { list: moved, factor: k, size: [sz.x * k[0], sz.y * k[1], sz.z * k[2]].map(r4) }
}
