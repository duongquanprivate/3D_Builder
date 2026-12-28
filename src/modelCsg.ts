/**
 * Solid operations for Model mode (union, subtract, intersect, cut by a plane). Pure functions on three.js
 * geometry, no store. The transform of each part (position, rotation in degrees, scale) is baked into its
 * triangles first, so a scaled, rotated or mirrored part cuts exactly where it appears.
 */
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg'

export type V3 = [number, number, number]
export interface Placed { geometry: THREE.BufferGeometry; position: V3; rotation: V3; scale: V3 }
const DEG = Math.PI / 180

/** Geometry with the part's transform applied (model space). Mirrored scales get their winding fixed. */
export function bakedGeometry(p: Placed): THREE.BufferGeometry {
  const g = p.geometry.clone()
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k)
  if (!g.getAttribute('normal')) g.computeVertexNormals()
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...p.position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rotation[0] * DEG, p.rotation[1] * DEG, p.rotation[2] * DEG, 'XYZ')),
    new THREE.Vector3(...p.scale),
  )
  g.applyMatrix4(m)
  if (m.determinant() < 0) {
    if (!g.index) g.setIndex([...Array(g.getAttribute('position').count).keys()])
    const idx = g.index!
    for (let i = 0; i < idx.count; i += 3) { const t = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, t) }
  }
  return g.index ? g : mergeVertices(g, 1e-6)
}
const brushOf = (g: THREE.BufferGeometry) => { const b = new Brush(g); b.updateMatrixWorld(true); return b }
function evaluate(a: THREE.BufferGeometry, b: THREE.BufferGeometry, op: 'union' | 'subtract' | 'intersect') {
  const ev = new Evaluator()
  ev.attributes = ['position', 'normal']
  ev.useGroups = false
  return ev.evaluate(brushOf(a), brushOf(b), op === 'union' ? ADDITION : op === 'subtract' ? SUBTRACTION : INTERSECTION).geometry
}
/** a (op) b, both given with their transforms. The result is in model space. */
export function csg(a: Placed, b: Placed, op: 'union' | 'subtract' | 'intersect'): THREE.BufferGeometry {
  return evaluate(bakedGeometry(a), bakedGeometry(b), op)
}
/**
 * Cuts a solid with a plane through `point` whose normal is `normal`. keep = "below" keeps the side the
 * normal points away from (the cut-off side is the one it points into); "above" keeps the other side.
 * The cut face is closed, so the result is still a solid.
 */
export function cutByPlane(a: Placed, point: V3, normal: V3, keep: 'above' | 'below'): THREE.BufferGeometry {
  const g = bakedGeometry(a)
  g.computeBoundingBox()
  const n = new THREE.Vector3(...normal)
  if (n.lengthSq() < 1e-12) throw new Error('normal must not be zero')
  n.normalize()
  // The cutter must reach past the part even when the plane is far away from it.
  const gap = Math.abs(g.boundingBox!.getCenter(new THREE.Vector3()).sub(new THREE.Vector3(...point)).dot(n))
  const size = Math.max(1, (g.boundingBox!.getSize(new THREE.Vector3()).length() + gap) * 4)
  const box = new THREE.BoxGeometry(size, size, size)
  box.deleteAttribute('uv')
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)
  const c = new THREE.Vector3(...point).addScaledVector(n, keep === 'below' ? size / 2 : -size / 2)
  box.applyMatrix4(new THREE.Matrix4().compose(c, q, new THREE.Vector3(1, 1, 1)))
  return evaluate(g, mergeVertices(box, 1e-6), 'subtract')
}

/** A closed Catmull-Rom curve through the points (a smooth outline from a few clicks). */
export function smoothClosed(pts: [number, number][], perSegment = 8): [number, number][] {
  const n = pts.length
  if (n < 3) return pts
  const out: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n]
    for (let k = 0; k < perSegment; k++) {
      const u = k / perSegment
      out.push([0, 1].map((a) => 0.5 * (2 * p1[a] + (-p0[a] + p2[a]) * u + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * u * u + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * u ** 3)) as [number, number])
    }
  }
  return out
}
/**
 * Cuts a solid with a profile drawn on one plane and pushed straight through the whole part:
 * plane "yz" = a side view (a scoop in front of a seat, a notch), "xy" = a front view, "xz" = a plan view.
 * mode "remove" cuts the profile away, "keep" keeps only what is inside it. smooth turns the corners into a curve.
 * Points are (a, b) in the plane's two axes, in model space, meters.
 */
export function cutByProfile(a: Placed, plane: 'xy' | 'yz' | 'xz', points: [number, number][], mode: 'remove' | 'keep', smooth = false): THREE.BufferGeometry {
  if (points.length < 3) throw new Error('A cutting profile needs at least 3 points')
  const g = bakedGeometry(a)
  g.computeBoundingBox()
  const bb = g.boundingBox!
  const axis = plane === 'xy' ? 2 : plane === 'yz' ? 0 : 1
  const lo = bb.min.getComponent(axis) - 0.1, span = bb.max.getComponent(axis) - bb.min.getComponent(axis) + 0.2
  const pts = (smooth ? smoothClosed(points) : points).map(([u, v]) => new THREE.Vector2(u, v))
  const cut = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: span, bevelEnabled: false, curveSegments: 1 })
  for (const k of Object.keys(cut.attributes)) if (k !== 'position' && k !== 'normal') cut.deleteAttribute(k)
  cut.translate(0, 0, lo)
  // Local (u, v, depth) -> model axes.
  const m = new THREE.Matrix4()
  if (plane === 'xy') m.identity()
  else if (plane === 'yz') m.makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0))
  else m.makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0))
  cut.applyMatrix4(m)
  if (m.determinant() < 0) {
    const idx = cut.index
    if (idx) for (let i = 0; i < idx.count; i += 3) { const t = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, t) }
    else { const p = cut.getAttribute('position') as THREE.BufferAttribute; for (let i = 0; i < p.count; i += 3) { const x = p.getX(i + 1), y = p.getY(i + 1), z = p.getZ(i + 1); p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)); p.setXYZ(i + 2, x, y, z) } }
    cut.computeVertexNormals()
  }
  return evaluate(g, cut.index ? cut : mergeVertices(cut, 1e-6), mode === 'remove' ? 'subtract' : 'intersect')
}
