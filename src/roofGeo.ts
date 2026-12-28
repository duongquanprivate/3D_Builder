import * as THREE from 'three'
import type { RoofSolid } from '../shared/roof'
import { CEILING_PLATE, ceilingRect, type Ceiling, type SceneData } from '../shared/schema'
/** Merges convex solids into one geometry, turning every face outward and shading it flat. */
export function solidsGeometry(solids: RoofSolid[]) {
  const pos: number[] = []
  const v = (p: number[]) => new THREE.Vector3(p[0], p[1], p[2])
  for (const s of solids) {
    const center = s.verts.reduce((a, p) => a.add(v(p)), new THREE.Vector3()).divideScalar(s.verts.length)
    for (const f of s.faces) {
      const pts = f.map((i) => v(s.verts[i]))
      const fc = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(pts.length)
      // Newell's normal of the polygon, flipped when it points into the solid.
      const n = new THREE.Vector3()
      pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length]
        n.x += (a.y - b.y) * (a.z + b.z)
        n.y += (a.z - b.z) * (a.x + b.x)
        n.z += (a.x - b.x) * (a.y + b.y)
      })
      const ring = n.dot(fc.clone().sub(center)) >= 0 ? pts : [...pts].reverse()
      for (let k = 1; k < ring.length - 1; k++) pos.push(ring[0].x, ring[0].y, ring[0].z, ring[k].x, ring[k].y, ring[k].z, ring[k + 1].x, ring[k + 1].y, ring[k + 1].z)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}
export interface Slab { x: number; y: number; z: number; w: number; h: number; d: number; /** Index of the ceiling level this plate belongs to. */ lv?: number }
/** Boxes that make up one ceiling: a plate per level (a frame around the next level) and a riser between levels. */
export function ceilingSlabs(c: Ceiling, scene: Pick<SceneData, 'room' | 'zones'>) {
  const r = ceilingRect(scene, c.zoneId)
  const H = scene.room.height
  const T = CEILING_PLATE
  const plates: Slab[] = [], risers: Slab[] = [], cove: Slab[] = []
  /** One spot per level, where its height is written when editing. */
  const labels: { x: number; y: number; z: number; lv: number; height: number }[] = []
  const ring = (cx: number, cz: number, w: number, d: number, y: number, h: number, t: number, out: Slab[]) => {
    out.push({ x: cx, y, z: cz - d / 2, w: w + t, h, d: t }, { x: cx, y, z: cz + d / 2, w: w + t, h, d: t })
    out.push({ x: cx - w / 2, y, z: cz, w: t, h, d: d - t }, { x: cx + w / 2, y, z: cz, w: t, h, d: d - t })
  }
  c.levels.forEach((l, i) => {
    const w = r.w - 2 * l.inset, d = r.d - 2 * l.inset
    const y = H - l.drop
    const next = c.levels[i + 1]
    if (!next) {
      labels.push({ x: r.cx, y: y + T, z: r.cz, lv: i, height: H - l.drop })
      plates.push({ x: r.cx, y: y + T / 2, z: r.cz, w, h: T, d, lv: i })
      return
    }
    // Frame between this level's edge and the next level's edge.
    const w1 = r.w - 2 * next.inset, d1 = r.d - 2 * next.inset
    const bandZ = (d - d1) / 2, bandX = (w - w1) / 2
    labels.push({ x: r.cx, y: y + T, z: r.cz - d1 / 2 - bandZ / 2, lv: i, height: H - l.drop })
    plates.push(
      { x: r.cx, y: y + T / 2, z: r.cz - d1 / 2 - bandZ / 2, w, h: T, d: bandZ, lv: i },
      { x: r.cx, y: y + T / 2, z: r.cz + d1 / 2 + bandZ / 2, w, h: T, d: bandZ, lv: i },
      { x: r.cx - w1 / 2 - bandX / 2, y: y + T / 2, z: r.cz, w: bandX, h: T, d: d1, lv: i },
      { x: r.cx + w1 / 2 + bandX / 2, y: y + T / 2, z: r.cz, w: bandX, h: T, d: d1, lv: i },
    )
    // The step between the two levels, along the edge of the next one.
    const yNext = H - next.drop
    const lo = Math.min(y, yNext), hi = Math.max(y, yNext) + T
    ring(r.cx, r.cz, w1, d1, (lo + hi) / 2, hi - lo, T, risers)
    // LED cove on the face of the step, just under the higher plate.
    if (c.cove && hi - lo > 0.07) {
      const innerHigher = next.drop < l.drop
      const off = T / 2 + 0.015
      ring(r.cx, r.cz, w1 + (innerHigher ? -2 : 2) * off, d1 + (innerHigher ? -2 : 2) * off, Math.max(y, yNext) - 0.03, 0.02, 0.025, cove)
    }
  })
  return { plates, risers, cove, labels }
}

const round1 = (n: number) => Math.round(n * 10) / 10
/** What to buy for one ceiling: gypsum board (flat plates plus the vertical steps) and the length of LED cove. */
export function ceilingQuantities(c: Ceiling, scene: Pick<SceneData, 'room' | 'zones'>) {
  const s = ceilingSlabs(c, scene)
  const plates = s.plates.reduce((a, p) => a + p.w * p.d, 0)
  const steps = s.risers.reduce((a, p) => a + Math.max(p.w, p.d) * p.h, 0)
  const cove = s.cove.reduce((a, p) => a + Math.max(p.w, p.d), 0)
  return { boardArea: round1(plates + steps), coveLength: round1(cove) }
}
