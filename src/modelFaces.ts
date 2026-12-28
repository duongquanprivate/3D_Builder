/**
 * Faces with a side and a material zone. Pure helpers (no store, no browser), shared by the editor, the agent and the checks.
 *
 * A mesh may carry two optional lists with one entry per face:
 *   side: which side of a shell a face is: 'o' outer (faces along the surface it was made from), 'i' inner (the other skin), 'r' rim
 *         (the thin wall around an open edge). Set by Shell (solidify).
 *   slot: the material slot of that face ('' = the part's own slot). Assign "velvet inside, leather outside" with it.
 * A list whose length is not the number of faces is out of date and ignored, so an edit that rebuilds the faces can never
 * paint the wrong faces; carryTags() then puts the tags back by looking at where the faces are.
 */
import * as THREE from 'three'
import type { PolyMesh } from './modelStudio'
export type FaceSide = 'o' | 'i' | 'r' | ''
export type SideName = 'outer' | 'inner' | 'rim'
export const SIDE_CODE: Record<SideName, FaceSide> = { outer: 'o', inner: 'i', rim: 'r' }
type V3 = [number, number, number]
const okLen = (m: PolyMesh, a: unknown) => Array.isArray(a) && a.length === m.f.length
export const hasSides = (m: PolyMesh | undefined): boolean => !!m && okLen(m, m.side) && m.side!.some(Boolean)
export const hasZones = (m: PolyMesh | undefined): boolean => !!m && okLen(m, m.slot) && m.slot!.some(Boolean)
/** Faces of one side of a shell. */
export function facesBySide(m: PolyMesh, side: SideName): number[] {
  if (!hasSides(m)) return []
  const c = SIDE_CODE[side]
  return m.side!.flatMap((s, i) => (s === c ? [i] : []))
}
export function sideCounts(m: PolyMesh) {
  const n = { outer: 0, inner: 0, rim: 0 }
  if (hasSides(m)) for (const s of m.side!) { if (s === 'o') n.outer++; else if (s === 'i') n.inner++; else if (s === 'r') n.rim++ }
  return n
}
/** The material slot of every face (the part's own slot where the face has none). */
export function faceSlotNames(m: PolyMesh, partSlot: string): string[] {
  const z = hasZones(m) ? m.slot! : null
  return m.f.map((_, i) => (z && z[i]) || partSlot)
}
export function facesBySlot(m: PolyMesh, slot: string, partSlot: string): number[] {
  return faceSlotNames(m, partSlot).flatMap((s, i) => (s === slot ? [i] : []))
}
/** Every slot a part uses: its own, then the ones of its zones. */
export function partSlots(p: { material: string; mesh?: PolyMesh }): string[] {
  return [...new Set([p.material, ...(p.mesh && hasZones(p.mesh) ? p.mesh.slot!.filter(Boolean) : [])])]
}
/** Slots with their face counts, most faces first. Empty when the part has no zones. */
export function zoneSummary(m: PolyMesh, partSlot: string): { slot: string; faces: number }[] {
  if (!hasZones(m)) return []
  const n = new Map<string, number>()
  for (const s of faceSlotNames(m, partSlot)) n.set(s, (n.get(s) ?? 0) + 1)
  return [...n].map(([slot, faces]) => ({ slot, faces })).sort((a, b) => b.faces - a.faces)
}
const dropEmpty = (m: PolyMesh): PolyMesh => {
  if (m.slot && !m.slot.some(Boolean)) { const { slot: _s, ...rest } = m; return rest }
  return m
}
/** Gives faces a material slot ('' puts them back on the part's own slot). */
export function assignSlot(m: PolyMesh, faces: number[], slot: string): PolyMesh {
  const cur = okLen(m, m.slot) ? [...m.slot!] : m.f.map(() => '')
  for (const f of faces) if (f >= 0 && f < cur.length) cur[f] = slot
  return dropEmpty({ ...m, slot: cur })
}
/** After a slot was renamed (to = a name) or deleted (to = ''). */
export function replaceSlot(m: PolyMesh, from: string, to: string): PolyMesh {
  if (!hasZones(m)) return m
  return dropEmpty({ ...m, slot: m.slot!.map((s) => (s === from ? to : s)) })
}
/** Marks the result of a shell: the first copy of the faces is the outer skin, the second (reversed) the inner skin, the rest the rim wall. */
export function tagShell(source: PolyMesh, shell: PolyMesh): PolyMesh {
  const n = source.f.length
  if (shell.f.length < 2 * n) return shell
  const side: FaceSide[] = shell.f.map((_, i) => (i < n ? 'o' : i < 2 * n ? 'i' : 'r'))
  if (!hasZones(source)) return { ...shell, side }
  const slot = shell.f.map((_, i) => (i < n ? source.slot![i] : i < 2 * n ? source.slot![i - n] : ''))
  return dropEmpty({ ...shell, side, slot })
}
/** After faces were added at the end (extrude, inset): the new ones get no tag. */
export function padTags(m: PolyMesh): PolyMesh {
  const pad = <T,>(a: T[] | undefined, fill: T): T[] | undefined => (a && a.length < m.f.length ? [...a, ...Array<T>(m.f.length - a.length).fill(fill)] : a)
  const side = pad<FaceSide>(m.side, ''), slot = pad<string>(m.slot, '')
  return { ...m, ...(side ? { side } : {}), ...(slot ? { slot } : {}) }
}
/** Center and unit normal of every face. */
export function faceGeom(m: PolyMesh): { c: V3; n: V3 }[] {
  return m.f.map((f) => {
    let cx = 0, cy = 0, cz = 0, x = 0, y = 0, z = 0
    f.forEach((a, i) => {
      const p = m.v[a], q = m.v[f[(i + 1) % f.length]]
      cx += p[0]; cy += p[1]; cz += p[2]
      x += (p[1] - q[1]) * (p[2] + q[2]); y += (p[2] - q[2]) * (p[0] + q[0]); z += (p[0] - q[0]) * (p[1] + q[1])
    })
    const l = Math.hypot(x, y, z) || 1
    return { c: [cx / f.length, cy / f.length, cz / f.length] as V3, n: [x / l, y / l, z / l] as V3 }
  })
}
/**
 * Puts the side and slot tags of `old` on the faces of `next` when an edit rebuilt the faces and lost them (subdivide, cut, bevel,
 * split, mirror...). Each new face takes the tag of the nearest old face that looks the same way, so the two skins of a thin shell
 * are never mixed up.
 */
export function carryTags(old: PolyMesh | undefined, next: PolyMesh): PolyMesh {
  if (!old || old === next) return next
  const needSide = hasSides(old) && !okLen(next, next.side)
  const needSlot = hasZones(old) && !okLen(next, next.slot)
  if (!needSide && !needSlot) return next
  const og = faceGeom(old), ng = faceGeom(next)
  if (!og.length || !ng.length) return next
  let size = 0
  old.f.forEach((f, i) => { let r = 0; for (const a of f) r = Math.max(r, Math.hypot(old.v[a][0] - og[i].c[0], old.v[a][1] - og[i].c[1], old.v[a][2] - og[i].c[2])); size += r })
  const cell = Math.max(1e-3, (size / og.length) * 2)
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`
  const cellOf = (c: V3) => [Math.floor(c[0] / cell), Math.floor(c[1] / cell), Math.floor(c[2] / cell)]
  const grid = new Map<string, number[]>()
  og.forEach((g, i) => { const [x, y, z] = cellOf(g.c); const k = key(x, y, z); const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]) })
  const find = (g: { c: V3; n: V3 }, ring: number, needNormal: boolean) => {
    const [cx, cy, cz] = cellOf(g.c)
    let best = -1, bd = Infinity
    for (let x = -ring; x <= ring; x++) for (let y = -ring; y <= ring; y++) for (let z = -ring; z <= ring; z++) for (const i of grid.get(key(cx + x, cy + y, cz + z)) ?? []) {
      const o = og[i]
      if (needNormal && o.n[0] * g.n[0] + o.n[1] * g.n[1] + o.n[2] * g.n[2] < 0.2) continue
      const d = (o.c[0] - g.c[0]) ** 2 + (o.c[1] - g.c[1]) ** 2 + (o.c[2] - g.c[2]) ** 2
      if (d < bd) { bd = d; best = i }
    }
    return best
  }
  const parent = ng.map((g) => { let i = find(g, 1, true); if (i < 0) i = find(g, 2, true); if (i < 0) i = find(g, 1, false); return i })
  const out: PolyMesh = { ...next }
  if (needSide) out.side = parent.map((i) => (i >= 0 ? old.side![i] : ''))
  if (needSlot) out.slot = parent.map((i) => (i >= 0 ? old.slot![i] : ''))
  return dropEmpty(out)
}
/**
 * Splits a triangle soup (with userData.triFace: triangle -> face) into one group per material slot, so a mesh can draw with one
 * material per zone. Triangles are reordered by zone; userData.zones lists the slot names in group order, triFace follows the new order.
 */
export function splitByZone(g: THREE.BufferGeometry, faceNames: string[]): THREE.BufferGeometry {
  const triFace: number[] | undefined = g.userData.triFace
  if (!triFace || g.index) return g
  const zones = [...new Set(faceNames)]
  const byZone = zones.map(() => [] as number[])
  triFace.forEach((f, t) => { byZone[zones.indexOf(faceNames[f] ?? zones[0])].push(t) })
  const order = byZone.flat()
  const out = new THREE.BufferGeometry()
  for (const [name, attr] of Object.entries(g.attributes)) {
    const a = attr as THREE.BufferAttribute
    const sz = a.itemSize
    const arr = new Float32Array(order.length * 3 * sz)
    order.forEach((t, k) => { for (let j = 0; j < 3 * sz; j++) arr[k * 3 * sz + j] = a.array[t * 3 * sz + j] })
    out.setAttribute(name, new THREE.BufferAttribute(arr, sz, a.normalized))
  }
  let start = 0
  byZone.forEach((tris, k) => { out.addGroup(start * 3, tris.length * 3, k); start += tris.length })
  out.userData.triFace = order.map((t) => triFace[t])
  out.userData.zones = zones
  return out
}
/** The material (or materials, one per group) a part draws with: the slot of each zone, the fallback where a slot is missing. */
export function zoneMaterials<M extends THREE.Material>(g: THREE.BufferGeometry, pick: (slot: string) => M | undefined, fallback: M): M | M[] {
  const zones: string[] | undefined = g.userData.zones
  return zones ? zones.map((z) => pick(z) ?? fallback) : fallback
}
