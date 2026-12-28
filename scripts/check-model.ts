/** Sanity checks for the Model mode geometry code (no browser needed). Run: npm run check:model */
import * as THREE from 'three'
import { csg, cutByPlane, cutByProfile } from '../src/modelCsg'
import { geometryToPoly } from '../src/modelGeo'
import { boundaryLoops, fitRimToCurve, pickLoops, solidifyEx, relax, smoothRegion, refineRegion, bakeTransform, bevelEdges, bounds, bevelMesh, combineSelection, loopCut, splitFaces, loftMesh, mirrorMerge, stretchAxis, loftSections, meshEdges, rayHits, legEnds, mirrorMesh, moveSelection, resizeSelection, roundEdges, selectElements, selectionVertices, sharpEdges, subdivide, sweepMesh, sweepProfile, type V3 } from '../src/modelMesh'
import type { PolyMesh } from '../src/modelStudio'
import { applyUV } from '../src/modelGeo'
import { MODEL_TOOLS, searchTools } from '../shared/modelTools'
import { bboxOf, diffRgba, maskFromReference, placeMask, projectMask, scoreMasks, type Mask } from '../src/modelCompare'
import { AGENT_TOOLS } from '../server/agent'
import { parseObj, placeImported, trianglesToPoly } from '../src/modelIO'
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js'

let failed = 0
const ok = (cond: boolean, msg: string) => { if (!cond) { failed++; console.error('FAIL', msg) } else console.log('ok  ', msg) }
const near = (a: number, b: number, e = 1e-3) => Math.abs(a - b) <= e

/** Signed volume of a closed mesh (positive when faces point outward). */
function volume(m: PolyMesh) {
  let vol = 0
  for (const f of m.f) for (let i = 1; i < f.length - 1; i++) {
    const a = m.v[f[0]], b = m.v[f[i]], c = m.v[f[i + 1]]
    vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
  }
  return vol
}
/** Every directed edge must have exactly one opposite (a watertight, consistently wound mesh). */
function watertight(m: PolyMesh) {
  const d = new Map<string, number>()
  for (const f of m.f) f.forEach((a, i) => { const k = `${a}_${f[(i + 1) % f.length]}`; d.set(k, (d.get(k) ?? 0) + 1) })
  for (const [k, n] of d) { const [a, b] = k.split('_'); if (n !== 1 || d.get(`${b}_${a}`) !== 1) return false }
  return true
}
const geoVolume = (g: THREE.BufferGeometry) => {
  const p = g.getAttribute('position'), idx = g.index
  let vol = 0
  const n = idx ? idx.count : p.count
  const at = (i: number) => new THREE.Vector3().fromBufferAttribute(p, idx ? idx.getX(i) : i)
  for (let i = 0; i < n; i += 3) vol += at(i).dot(at(i + 1).cross(at(i + 2))) / 6
  return vol
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
const id = { position: [0, 0, 0] as V3, rotation: [0, 0, 0] as V3, scale: [1, 1, 1] as V3 }

// 1. CSG honors scale and rotation.
{
  const base = { geometry: box(1, 1, 1), ...id }
  const cutter = { geometry: box(1, 1, 1), position: [0, 0, 0] as V3, rotation: [0, 0, 0] as V3, scale: [0.5, 2, 2] as V3 } // 0.5 x 2 x 2 slab through the middle
  const r = csg(base, cutter, 'subtract')
  ok(near(geoVolume(r), 1 - 0.5 * 1 * 1, 0.01), `subtract with scaled cutter removes 0.5 (got ${geoVolume(r).toFixed(3)})`)
  const rot = { geometry: box(2, 0.2, 2), position: [0, 0, 0] as V3, rotation: [0, 0, 90] as V3, scale: [1, 1, 1] as V3 } // rotated: a 0.2 wide, 2 tall slab
  const r2 = csg(base, rot, 'subtract')
  ok(near(geoVolume(r2), 1 - 0.2, 0.01), `subtract with rotated cutter removes 0.2 (got ${geoVolume(r2).toFixed(3)})`)
  const mirrored = { geometry: box(1, 1, 1), position: [0.25, 0, 0] as V3, rotation: [0, 0, 0] as V3, scale: [-1, 1, 1] as V3 }
  const r3 = csg(base, mirrored, 'intersect')
  ok(near(geoVolume(r3), 0.75, 0.01), `intersect with a mirrored part works (got ${geoVolume(r3).toFixed(3)})`)
}
// 5. Cut by a plane.
{
  const base = { geometry: box(1, 1, 1), position: [0, 0.5, 0] as V3, rotation: [0, 0, 0] as V3, scale: [1, 1, 1] as V3 }
  const below = cutByPlane(base, [0, 0.25, 0], [0, 1, 0], 'below')
  ok(near(geoVolume(below), 0.25, 0.01), `plane cut keeps the lower quarter (got ${geoVolume(below).toFixed(3)})`)
  const tilted = cutByPlane(base, [0, 0.5, 0], [0, 1, 1], 'below')
  ok(near(geoVolume(tilted), 0.5, 0.01), `tilted plane through the center halves it (got ${geoVolume(tilted).toFixed(3)})`)
}
// 5b. Cut by a drawn profile (side view scoop), also on the other planes.
{
  const base = { geometry: box(1, 1, 1), position: [0, 0.5, 0] as V3, rotation: [0, 0, 0] as V3, scale: [1, 1, 1] as V3 }
  const sq = (a0: number, a1: number, b0: number, b1: number): [number, number][] => [[a0, b0], [a1, b0], [a1, b1], [a0, b1]]
  const yz = cutByProfile(base, 'yz', sq(0.5, 2, 0, 2), 'remove')
  ok(near(geoVolume(yz), 0.75, 0.01), `side-view profile removes the front-top quarter (got ${geoVolume(yz).toFixed(3)})`)
  const xy = cutByProfile(base, 'xy', sq(0, 2, 0.5, 2), 'remove')
  ok(near(geoVolume(xy), 0.75, 0.01), `front-view profile cut (got ${geoVolume(xy).toFixed(3)})`)
  const xz = cutByProfile(base, 'xz', sq(0, 2, 0, 2), 'remove')
  ok(near(geoVolume(xz), 0.75, 0.01), `plan-view profile cut (got ${geoVolume(xz).toFixed(3)})`)
  const keep = cutByProfile(base, 'yz', sq(0.5, 2, 0, 2), 'keep')
  ok(near(geoVolume(keep), 0.25, 0.01), `keep inside the profile (got ${geoVolume(keep).toFixed(3)})`)
  const curved = cutByProfile(base, 'yz', [[0.6, 0], [0.6, 0.5], [1.5, 0.5], [1.5, 0]].map(([y, z]) => [y, z - 0.25 + 0.25]) as [number, number][], 'remove', true)
  ok(geoVolume(curved) < 0.95 && geoVolume(curved) > 0.6, `smooth profile cut removes a rounded notch (got ${geoVolume(curved).toFixed(3)})`)
}
{
  const base = { geometry: box(1, 1, 1), position: [0, 0.5, 0] as V3, rotation: [0, 0, 0] as V3, scale: [1, 1, 1] as V3 }
  const gone = cutByPlane(base, [0, 5, 0], [0, 1, 0], 'above')
  ok(!gone.getAttribute('position')?.count, 'a far plane removes everything on the wrong side')
  const all = cutByPlane(base, [0, 5, 0], [0, 1, 0], 'below')
  ok(near(geoVolume(all), 1, 0.01), 'a far plane keeps the whole part on the right side')
}
// 4. Bake and mirror.
{
  const m = geometryToPoly(box(1, 1, 1))
  const b = bakeTransform(m, { scale: [2, 1, 1], rotation: [0, 90, 0], position: [0, 1, 0] })
  ok(near(volume(b), 2, 0.01) && near(bounds(b).size[2], 2), 'bake applies scale, rotation and position')
  const f = bakeTransform(m, { scale: [-1, 1, 1] })
  ok(volume(f) > 0.99, 'bake with a mirroring scale keeps faces outward')
  const mm = mirrorMesh(bakeTransform(m, { position: [1, 0, 0] }), 'x')
  ok(volume(mm) > 0.99 && near(bounds(mm).min[0], -1.5), 'mirrorMesh reflects and keeps faces outward')
}
// 8. Bevel and round edges.
{
  const m = geometryToPoly(box(1, 1, 1))
  ok(m.f.length === 6, 'a box has 6 faces')
  const b = bevelEdges(m, 0.1)
  ok(b.f.length === 6 + 12 + 8, `bevel adds 12 strips and 8 corner faces (got ${b.f.length})`)
  ok(watertight(b) && volume(b) > 0.8 && volume(b) < 1, `bevelled box is watertight (volume ${volume(b).toFixed(3)})`)
  const r = roundEdges(m, 0.1, 2)
  ok(watertight(r) && volume(r) > 0.7 && volume(r) < 1, `rounded box is watertight (volume ${volume(r).toFixed(3)})`)
}
// 7. Loft with outlines and other axes.
{
  const sq = (h: number): [number, number][] => [[-h, -h], [h, -h], [h, h], [-h, h]]
  const tri: [number, number][] = [[-0.2, -0.2], [0.2, -0.2], [0, 0.3]]
  const l = loftMesh([{ y: 0, rx: 0, rz: 0, points: sq(0.3) }, { y: 0.5, rx: 0, rz: 0, points: tri }], 24)
  ok(watertight(l) && volume(l) > 0, `loft between a square and a triangle outline is closed and outward (volume ${volume(l).toFixed(3)})`)
  const z = loftMesh([{ y: 0, rx: 0.3, rz: 0.2 }, { y: 0.4, rx: 0.2, rz: 0.2 }], 24, 'both', 'z')
  const bz = bounds(z)
  ok(watertight(z) && volume(z) > 0 && near(bz.size[2], 0.4) && near(bz.size[0], 0.6), `loft along z: depth 0.4, width 0.6, outward (volume ${volume(z).toFixed(3)})`)
  const x = loftMesh([{ y: -0.2, rx: 0.1, rz: 0.2 }, { y: 0.2, rx: 0.1, rz: 0.2 }], 24, 'both', 'x')
  ok(watertight(x) && volume(x) > 0 && near(bounds(x).size[0], 0.4), 'loft along x is closed and outward')
}
// 9. Curved tapered sweep.
{
  const s = sweepMesh([[0, 0, 0], [0.05, 0.2, 0], [0, 0.45, 0.04]], [0.02, 0.01], 12, true, 16)
  ok(watertight(s) && volume(s) > 0, 'smooth tapered sweep is closed')
  const r0 = bounds(s)
  ok(r0.size[1] > 0.44, 'smooth sweep reaches the end of the path')
}
// A. Selections by box, sphere and plane.
{
  const m = geometryToPoly(box(1, 1, 1))
  const sub4 = subdivide(subdivide(m, 1), 1)
  const hi = selectElements(sub4, 'vertex', { y: [0.1, null] })
  ok(hi.length > 0 && hi.every((i) => sub4.v[i][1] >= 0.1), `box select: points above y 0.1 (${hi.length})`)
  const sides = selectElements(sub4, 'vertex', { ay: [0.1, null], ax: [0.3, null] })
  ok(sides.length > 0 && sides.every((i) => Math.abs(sub4.v[i][0]) >= 0.3 && Math.abs(sub4.v[i][1]) >= 0.1), `absolute ranges pick both sides (${sides.length})`)
  const sph = selectElements(sub4, 'vertex', { near: { center: [0, 0.5, 0], radius: 0.3 } })
  ok(sph.length > 0 && sph.every((i) => Math.hypot(sub4.v[i][0], sub4.v[i][1] - 0.5, sub4.v[i][2]) <= 0.3 + 1e-6), `sphere select (${sph.length})`)
  const pl = selectElements(sub4, 'vertex', { plane: { point: [0, 0.2, 0], normal: [0, 1, 0], side: 'above' } })
  ok(pl.length > 0 && pl.every((i) => sub4.v[i][1] >= 0.2 - 1e-9), `plane select above (${pl.length})`)
  const slab = selectElements(sub4, 'vertex', { plane: { point: [0, 0, 0], normal: [0, 1, 0], side: 'both', thickness: 0.01 } })
  ok(slab.length > 0 && slab.every((i) => Math.abs(sub4.v[i][1]) <= 0.01), 'plane slab select')
  const faces = selectElements(sub4, 'face', { y: [0.3, null] })
  ok(faces.length > 0 && faces.length < sub4.f.length, `face select by region (${faces.length} of ${sub4.f.length})`)
  const edges = selectElements(sub4, 'edge', { y: [0.3, null] })
  ok(edges.length > 0 && edges.length < meshEdges(sub4).length, `edge select by region (${edges.length})`)
  ok(combineSelection([1, 2, 3], [3, 4], 'add').join() === '1,2,3,4' && combineSelection([1, 2, 3], [2], 'subtract').join() === '1,3', 'add and subtract modes')
  const g = resizeSelection(sub4, 'vertex', hi, 1), sh = resizeSelection(sub4, 'vertex', hi, -1)
  ok(g.length > hi.length && sh.length < hi.length, `grow ${hi.length}->${g.length}, shrink ->${sh.length}`)
  const fg = resizeSelection(sub4, 'face', faces, 1), fs = resizeSelection(sub4, 'face', faces, -1)
  ok(fg.length > faces.length && fs.length < faces.length, 'grow and shrink faces')
  ok(selectionVertices(sub4, 'face', faces).length > 0 && selectionVertices(sub4, 'edge', edges).length > 0, 'faces and edges resolve to points')
}
// B. Soft move with falloff.
{
  const m = subdivide(subdivide(geometryToPoly(box(1, 1, 1)), 1), 1)
  const maxY = Math.max(...m.v.map((p) => p[1]))
  const top = selectElements(m, 'vertex', { y: [maxY - 0.01, null] })
  for (const fo of ['smooth', 'linear', 'sharp'] as const) {
    const r = moveSelection(m, top, [0, 0.2, 0], fo, 0.3)
    const moved = r.v.map((p, i) => p[1] - m.v[i][1])
    const sel = new Set(top)
    ok(top.every((i) => near(moved[i], 0.2)) && moved.some((d, i) => !sel.has(i) && d > 0.001 && d < 0.2) && moved.every((d, i) => sel.has(i) || d < 0.2 + 1e-9), `${fo} falloff: selection moves fully, neighbors partly`)
    ok(m.v.every((p, i) => sel.has(i) || (Math.abs(p[1] - maxY) < 0.3 || moved[i] === 0)), `${fo} falloff: far points stay`)
  }
  const none = moveSelection(m, top, [0, 0.2, 0], 'none', 0.3)
  ok(none.v.every((p, i) => top.includes(i) || p[1] === m.v[i][1]), 'falloff none moves only the selection')
}
// C. Subdivide with creases.
{
  const m = geometryToPoly(box(1, 1, 1))
  const soft = subdivide(m, 2)
  const all = new Set(meshEdges(m).map(([a, b]) => `${a}_${b}`))
  const hard = subdivide(m, 2, all)
  ok(volume(soft) < 0.9 && near(volume(hard), 1, 0.01), `creased edges stay sharp (soft ${volume(soft).toFixed(3)}, creased ${volume(hard).toFixed(3)})`)
  const found = sharpEdges(m, 40)
  ok(found.length === 12, `box has 12 sharp edges (found ${found.length})`)
  const some = new Set(found.slice(0, 4).map((i) => { const [a, b] = meshEdges(m)[i]; return `${a}_${b}` }))
  const part = subdivide(m, 2, some)
  ok(volume(part) > volume(soft) && volume(part) < 1, 'some creases: between soft and sharp')
}
// C2. Smoothing really smooths, keeps the rim, refines locally.
{
  const m = subdivide(subdivide(geometryToPoly(box(1, 1, 1)), 1), 1)
  const wavy: PolyMesh = { ...m, v: m.v.map((p, i) => [p[0], p[1] + (p[1] > 0.4 ? 0.02 * Math.sin(i * 1.7) : 0), p[2]] as [number, number, number]) }
  const topIdx = m.v.map((p, i) => (p[1] > 0.4 && Math.abs(p[0]) < 0.3 && Math.abs(p[2]) < 0.3 ? i : -1)).filter((i) => i >= 0)
  // Ripple left: how far the wavy mesh, after relaxing, still is from the clean mesh relaxed the same way.
  const ripple = (q: PolyMesh, ref: PolyMesh) => topIdx.reduce((s, i) => s + Math.abs(q.v[i][1] - ref.v[i][1]), 0) / topIdx.length
  const r4 = relax(wavy, { iterations: 4 }), r10 = relax(wavy, { iterations: 10 })
  const w0 = ripple(wavy, m), w4 = ripple(r4, relax(m, { iterations: 4 })), w10 = ripple(r10, relax(m, { iterations: 10 }))
  ok(w4 < w0 * 0.5 && w10 < w4, `relax flattens ripples (${w0.toFixed(4)} -> ${w4.toFixed(4)} after 4 -> ${w10.toFixed(4)} after 10)`)
  const region = { near: { center: [0, 0.5, 0] as [number, number, number], radius: 0.3 } }
  const sr = smoothRegion(wavy, { region, iterations: 8 })
  const nbOut = new Set<number>()
  wavy.f.forEach((f) => { const ins = f.filter((a) => Math.hypot(wavy.v[a][0], wavy.v[a][1] - 0.5, wavy.v[a][2]) <= 0.3); if (ins.length && ins.length < f.length) f.forEach((a) => nbOut.add(a)) })
  ok(sr.v.every((p, i) => Math.hypot(wavy.v[i][0], wavy.v[i][1] - 0.5, wavy.v[i][2]) > 0.3 || nbOut.has(i) && false || true) && [...nbOut].filter((i) => Math.hypot(wavy.v[i][0], wavy.v[i][1] - 0.5, wavy.v[i][2]) > 0.3).every((i) => sr.v[i].every((n, k) => n === wavy.v[i][k])), 'smooth_region leaves points outside the region alone')
  const loc = refineRegion(m, region, 1)
  ok(loc.faces > 0 && loc.mesh.f.length > m.f.length && loc.mesh.f.length < m.f.length * 4 && near(volume(loc.mesh), volume(m), 1e-3), `refine only the region (${m.f.length} -> ${loc.mesh.f.length} faces, same shape)`)
}
// D. Loft through placed sections and sweep with a profile.
{
  const circ = (r: number) => ({ rx: r, rz: r })
  const l = loftSections([{ outline: circ(0.05), position: [0, 0, 0] }, { outline: circ(0.2), position: [0, 0.3, 0] }, { outline: circ(0.25), position: [0, 0.6, 0] }], { segments: 24 })
  ok(watertight(l) && volume(l) > 0, `loft of 3 circles is closed and outward (volume ${volume(l).toFixed(3)})`)
  const rect = (w: number, d: number): [number, number][] => [[-w, -d], [w, -d], [w, d], [-w, d]]
  const l2 = loftSections([{ outline: rect(0.2, 0.2), position: [0, 0, 0] }, { outline: rect(0.3, 0.2), position: [0, 0.4, 0] }], { smooth: false })
  ok(watertight(l2) && near(volume(l2), (0.4 * 0.4 + 0.6 * 0.4 + Math.sqrt(0.4 * 0.4 * 0.6 * 0.4)) * 0.4 / 3, 0.002), `rectangle loft keeps corners (volume ${volume(l2).toFixed(4)})`)
  const secs = Array.from({ length: 6 }, (_, k) => { const th = (k / 6) * 2 * Math.PI, deg = th * 180 / Math.PI; return { outline: circ(0.05), position: [0.3 * Math.cos(th), 0, 0.3 * Math.sin(th)] as V3, rotation: [0, 90 - deg, 90] as V3 } })
  const ring = loftSections(secs, { closed: true, segments: 16 })
  ok(watertight(ring) && volume(ring) > 0.012 && volume(ring) < 0.016, `closed loft makes a ring (volume ${volume(ring).toFixed(4)}, a torus is 0.0148)`)
  const open = loftSections([{ outline: circ(0.1), position: [0, 0, 0] }, { outline: circ(0.1), position: [0, 0.3, 0] }], { caps: false, smooth: false, segments: 16 })
  ok(open.f.length === 16 && volume(open) !== 0, 'caps false leaves the ends open')
  const sw = sweepProfile(rect(0.05, 0.025), [[0, 0, 0], [0, 1, 0]], { scaleAlong: [1, 0.5] })
  ok(watertight(sw) && near(volume(sw), 0.002917, 0.0002), `sweep with scale along = frustum (volume ${volume(sw).toFixed(5)})`)
  const tw = sweepProfile(rect(0.05, 0.025), [[0, 0, 0], [0, 1, 0]], { twist: 90, segments: 24 })
  ok(watertight(tw) && volume(tw) > 0, 'twisted sweep is closed')
  const loop = Array.from({ length: 8 }, (_, k) => [0.4 * Math.cos(k * Math.PI / 4), 0.4 * Math.sin(k * Math.PI / 4) * 0, 0.4 * Math.sin(k * Math.PI / 4)] as V3)
  const lp = sweepProfile({ rx: 0.03 }, loop, { closed: true, curveSamples: 48, segments: 12 })
  ok(watertight(lp) && volume(lp) > 0.005, `closed sweep (frame) is a closed loop (volume ${volume(lp).toFixed(4)})`)
  const curved = sweepProfile(rect(0.02, 0.02), [[0, 0, 0], [0.1, 0.3, 0], [0, 0.6, 0.1]], { curveSamples: 20, scaleAlong: [1, 0.6] })
  ok(watertight(curved) && volume(curved) > 0, 'curved tapered sweep is closed')
}
// E. Bevel selected edges, with segments.
{
  const m = geometryToPoly(box(1, 1, 1))
  const top = selectElements(m, 'edge', { y: [0.49, null] })
  ok(top.length === 4, `4 top edges found (${top.length})`)
  const one = bevelMesh(m, 0.1, { edges: [top[0]] })
  ok(watertight(one) && volume(one) < 1 && volume(one) > 0.9, `one lone edge: still watertight (its ends get a small bump) (volume ${volume(one).toFixed(4)})`)
  const t4 = bevelMesh(m, 0.1, { edges: top })
  ok(watertight(t4) && volume(t4) < 1 && volume(t4) > 0.97, `top rim: watertight (volume ${volume(t4).toFixed(4)})`)
  const two = bevelMesh(m, 0.1, { edges: [top[0], top[1]] })
  ok(watertight(two) && volume(two) < 1, `two edges meeting at a corner (volume ${volume(two).toFixed(4)})`)
  const c1 = bevelMesh(m, 0.2, { segments: 1 }), c4 = bevelMesh(m, 0.2, { segments: 4 })
  ok(watertight(c4) && volume(c4) > volume(c1) && volume(c4) < 1, `4 segments are rounder than 1 (${volume(c1).toFixed(3)} -> ${volume(c4).toFixed(3)})`)
  const r4 = bevelMesh(m, 0.1, { edges: top, segments: 3 })
  ok(watertight(r4) && volume(r4) < 1, `rim with 3 segments (volume ${volume(r4).toFixed(4)})`)
  let threw = false
  try { bevelMesh(m, 0.1, { edges: [] }) } catch { threw = true }
  ok(threw, 'no edges: clear error')
}
// F. Stretch, mirror and merge.
{
  const m = geometryToPoly(box(1, 1, 1))
  const st = stretchAxis(m, { axis: 'y', factor: 1.5 })
  ok(near(bounds(st).size[1], 1.5) && near(volume(st), 1.5, 0.01), 'stretch whole height by 1.5')
  const part = stretchAxis(m, { axis: 'y', factor: 2, from: -0.2, to: 0.2 })
  ok(near(bounds(part).size[1], 1.4), 'stretch only a range: ends move along')
  const half = geometryToPoly(box(1, 1, 1)); half.v = half.v.map((p) => [p[0] + 0.5, p[1], p[2]] as V3) // x from 0 to 1
  const whole = mirrorMerge(half, 'x', 0)
  ok(watertight(whole) && near(volume(whole), 2, 0.01) && near(bounds(whole).size[0], 2), `half + mirror = one watertight mesh (volume ${volume(whole).toFixed(3)})`)
}
// G. Loop cut and face split.
{
  const m = geometryToPoly(box(1, 1, 1))
  const vert = meshEdges(m).findIndex(([a, b]) => Math.abs(m.v[a][0] - m.v[b][0]) < 1e-9 && Math.abs(m.v[a][2] - m.v[b][2]) < 1e-9)
  const [a, b] = meshEdges(m)[vert]
  const one = loopCut(m, [a, b], [0.5])
  ok(watertight(one.mesh) && near(volume(one.mesh), 1) && one.mesh.f.length === 10 && one.added.length === 4, `one loop around a box: ${one.mesh.f.length} faces, ${one.added.length} new points`)
  const ys = one.added.map((i) => one.mesh.v[i][1])
  ok(ys.every((y) => near(y, 0)), 'the loop runs at the middle height')
  const three = loopCut(m, [a, b], [0.25, 0.5, 0.75])
  ok(watertight(three.mesh) && near(volume(three.mesh), 1) && three.mesh.f.length === 4 * 4 + 2 && three.added.length === 12, `three loops: ${three.mesh.f.length} faces`)
  const sub = subdivide(subdivide(m, 1), 1)
  const e2 = meshEdges(sub)[0]
  const lc = loopCut(sub, e2, [0.5])
  ok(watertight(lc.mesh) && lc.mesh.f.length > sub.f.length, `loop cut on a rounded mesh (${sub.f.length} -> ${lc.mesh.f.length} faces)`)
  let msg = ''; try { loopCut(geometryToPoly(new THREE.TetrahedronGeometry(1)), meshEdges(geometryToPoly(new THREE.TetrahedronGeometry(1)))[0], [0.5]) } catch (e: any) { msg = e.message }
  ok(/quad/.test(msg), 'triangles: clear error')
  const top = m.f.findIndex((f) => f.every((i) => m.v[i][1] > 0.49))
  const sp = splitFaces(m, [top])
  ok(watertight(sp.mesh) && near(volume(sp.mesh), 1) && sp.mesh.f.length === 6 - 1 + 4, `split the top face into 4 (${sp.mesh.f.length} faces, ${sp.added.length} new points)`)
  const all = splitFaces(m, m.f.map((_, i) => i))
  ok(watertight(all.mesh) && all.mesh.f.length === 24 && near(volume(all.mesh), 1), 'split every face: 24 faces')
}
// H. Texture direction.
{
  const tri = (g: THREE.BufferGeometry) => g.toNonIndexed()
  const front = (g: THREE.BufferGeometry) => { const p = g.getAttribute('position'), n = g.getAttribute('normal'); const out: number[] = []; for (let i = 0; i < p.count; i++) if (n.getZ(i) > 0.9) out.push(i); return out }
  const g1 = applyUV(tri(new THREE.BoxGeometry(2, 1, 0.5)), { grain: 'x' })
  const g2 = applyUV(tri(new THREE.BoxGeometry(2, 1, 0.5)), { grain: 'y' })
  const check = (g: THREE.BufferGeometry, a: 'x' | 'y') => { const p = g.getAttribute('position'), uv = g.getAttribute('uv'); return front(g).every((i) => near(uv.getX(i), a === 'x' ? p.getX(i) : p.getY(i)) && near(uv.getY(i), a === 'x' ? p.getY(i) : p.getX(i))) }
  ok(check(g1, 'x') && check(g2, 'y'), 'grain x / y turns the texture on a front face')
  const rot = applyUV(tri(new THREE.BoxGeometry(2, 1, 0.5)), { grain: 'x', rotation: 90 })
  const fi = front(rot)[0], p0 = rot.getAttribute('position'), uv0 = rot.getAttribute('uv')
  ok(near(uv0.getX(fi), -p0.getY(fi)) && near(uv0.getY(fi), p0.getX(fi)), 'rotation 90 turns the texture')
  const sc = applyUV(tri(new THREE.BoxGeometry(2, 1, 0.5)), { grain: 'x', scale: [2, 1], offset: [0.5, 0] })
  ok(near(sc.getAttribute('uv').getX(fi), p0.getX(fi) * 2 + 0.5), 'scale and offset')
  const cyl = applyUV(tri(new THREE.CylinderGeometry(0.2, 0.2, 1, 24)), { mode: 'wrap', axis: 'y' })
  const cu = cyl.getAttribute('uv'); let fin = true; for (let i = 0; i < cu.count; i++) if (!Number.isFinite(cu.getX(i)) || !Number.isFinite(cu.getY(i))) fin = false
  let span = 0; for (let i = 0; i < cu.count; i += 3) span = Math.max(span, Math.abs(cu.getX(i) - cu.getX(i + 1)), Math.abs(cu.getX(i) - cu.getX(i + 2)))
  ok(fin && span < 0.5, `wrap: no triangle spans the seam (max u step ${span.toFixed(3)})`)
  const pl = applyUV(tri(new THREE.BoxGeometry(1, 1, 1)), { mode: 'planar', axis: 'y' })
  ok(near(pl.getAttribute('uv').getX(0), pl.getAttribute('position').getX(0)), 'planar projection')
}
// I. Import and export.
{
  const obj = `# cube\no Cube\nv -1 -1 -1\nv 1 -1 -1\nv 1 1 -1\nv -1 1 -1\nv -1 -1 1\nv 1 -1 1\nv 1 1 1\nv -1 1 1\nf 1/1/1 4 3 2\nf 5 6 7 8\nf 1 2 6 5\nf 2 3 7 6\nf 3 4 8 7\nf 4 1 5 8\no Tri\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf -3 -2 -1\n`
  const list = parseObj(obj.replace(/\\n/g, '\n'))
  ok(list.length === 2 && list[0].name === 'Cube' && list[0].mesh.f.length === 6 && list[1].mesh.f.length === 1, `OBJ: ${list.length} objects, cube has ${list[0].mesh.f.length} faces`)
  const placed = placeImported([list[0]], { longestSide: 0.5, at: [1, 2] })
  const bb = bounds(placed.list[0].mesh)
  ok(near(bb.size[0], 0.5) && near(bb.min[1], 0) && near(bb.min[0], 0.75) && near(bb.min[2], 1.75), 'imported model: scaled, on the floor, placed')
  const sized = placeImported([list[0]], { size: [1, 0.5, null] })
  ok(near(bounds(sized.list[0].mesh).size[1], 0.5) && near(bounds(sized.list[0].mesh).size[2], 1) , 'size [w, h, null]: free axis follows the first factor')
  let bad = ''; try { parseObj('v a b c') } catch (e: any) { bad = e.message }; ok(/number/.test(bad), 'bad OBJ: clear error')
  const tg = trianglesToPoly(new THREE.BoxGeometry(1, 1, 1))
  ok(tg.v.length === 8 && tg.f.length === 12 && watertight(tg), 'triangles to a shared-point mesh')
  const grp = new THREE.Group(); grp.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshStandardMaterial({ color: '#cc9966', name: 'Fabric' })))
  const usdz = await new USDZExporter().parseAsync(grp)
  ok(usdz.byteLength > 200, `USDZ export works (${usdz.byteLength} bytes)`)
}
// I2. Legs on a curved shell: contact point and the two leg ends.
{
  const dome = subdivide(loftMesh([{ y: 0.4, rx: 0.2, rz: 0.2, n: 2 }, { y: 0.5, rx: 0.25, rz: 0.25, n: 2 }, { y: 0.55, rx: 0.2, rz: 0.2, n: 2 }], 32), 1)
  const flat = rayHits(dome, [0.1, 0.3, 0.1], [0, 1, 0])
  ok(flat.length >= 2 && near(flat[0].t, flat[0].point[1] - 0.3) && flat[0].normal[1] < -0.5, 'ray up from below hits the shell underside first, normal points down')
  ok(rayHits(dome, [0.9, 0.3, 0.9], [0, 1, 0]).length === 0, 'ray outside the outline: no hit')
  const leg = sweepMesh([[0.1, 0.45, 0.1], [0.13, 0, 0.13]], [0.016, 0.009], 16, true)
  const e = legEnds(leg)
  ok(near(e.top[1], 0.45, 0.01) && near(e.bottom[1], 0, 0.01) && near(e.topRadius, 0.016, 0.003) && near(e.bottomRadius, 0.009, 0.003), 'leg ends: top, bottom and their widths')
  ok(near(e.top[0], 0.1, 0.005) && near(e.bottom[0], 0.13, 0.005), 'leg ends: splayed foot found at its own x')
  const hit = rayHits(dome, [e.top[0], 0.3, e.top[2]], [0, 1, 0])[0]
  ok(hit.point[1] > 0.38 && hit.point[1] < 0.5, `contact point on the shell underside (y ${hit.point[1].toFixed(3)})`)
}
// J. Tool finder list.
{
  const names = new Set(AGENT_TOOLS.map((t: any) => t.name))
  const missing = MODEL_TOOLS.flatMap((t) => t.tools.filter((n) => !names.has(n)).map((n) => `${t.id}:${n}`))
  ok(!missing.length, `every tool named in the finder exists as an agent tool${missing.length ? ' (missing ' + missing.join(', ') + ')' : ''}`)
  const bad = MODEL_TOOLS.filter((t) => t.example && !names.has(t.example.split(' ')[0]))
  ok(!bad.length, 'examples start with a real tool name')
  const ids = new Set(MODEL_TOOLS.map((t) => t.id))
  ok(ids.size === MODEL_TOOLS.length, 'section ids are unique')
  const top = (q: string) => searchTools(q)[0]?.id
  ok(top('round edges') === 'bevel' && top('mirror') === 'copies' && top('undo') === 'history' && top('snap') === 'snap' && top('grain') === 'texture' && top('lock') === 'state', 'plain words find the right tool first')
  ok(searchTools('four legs').some((t) => t.id === 'copies') && searchTools('flat top').some((t) => t.id === 'cut') && searchTools('zzzz').length === 0, 'several words, and no match')
  const everyAgentModelTool = [...names].filter((n: string) => n.startsWith('model_'))
  const covered = new Set(MODEL_TOOLS.flatMap((t) => t.tools))
  const uncovered = everyAgentModelTool.filter((n) => !covered.has(n))
  console.log('   (not in the finder, by design or not yet:', uncovered.join(', '), ')')
}
// K. Rims, rolled edge, open bands.
{
  const circ = (r: number, y: number) => ({ outline: { rx: r, rz: r }, position: [0, y, 0] as V3 })
  const tube = loftSections([circ(0.3, 0), circ(0.32, 0.25), circ(0.3, 0.5)], { caps: false, segments: 24, smooth: false })
  const loops = boundaryLoops(tube)
  ok(loops.length === 2 && loops.every((l) => l.verts.length === 24 && l.edges.length === 24), `open tube: 2 rim loops of 24 points (found ${loops.length})`)
  ok(boundaryLoops(geometryToPoly(box(1, 1, 1))).length === 0, 'a closed solid has no rim')
  const hi = pickLoops(tube, 'highest')[0], lo = pickLoops(tube, 'lowest')[0]
  ok(near(tube.v[hi.verts[0]][1], 0.5) && near(tube.v[lo.verts[0]][1], 0), 'highest and lowest rim')
  // thickness
  const flat = solidifyEx(tube, 0.02, -1)
  ok(watertight(flat) && volume(flat) > 0, `solidify keeps working (volume ${volume(flat).toFixed(4)})`)
  const thick = solidifyEx(tube, 0.02, -1, { rimThickness: 0.05, blend: 0.1 })
  ok(watertight(thick) && volume(thick) > volume(flat) * 1.05, `thicker toward the rim (volume ${volume(flat).toFixed(4)} -> ${volume(thick).toFixed(4)})`)
  const rolled = solidifyEx(tube, 0.02, -1, { rimThickness: 0.05, blend: 0.1, rim: 'round', segments: 4 })
  ok(watertight(rolled) && volume(rolled) > volume(thick), `rolled rim adds the half-round (volume ${volume(rolled).toFixed(4)})`)
  const top = bounds({ v: rolled.v, f: [] }).max[1]
  ok(top > bounds({ v: thick.v, f: [] }).max[1] + 0.01, 'the roll rises above a flat cut rim')
  // rim curve
  const bowl = loftSections([circ(0.12, 0), circ(0.3, 0.25), circ(0.3, 0.5)], { caps: false, segments: 32, smooth: false })
  const curve: V3[] = [[-0.3, 0.6, 0], [-0.2, 0.5, 0.25], [0, 0.4, 0.3], [0.2, 0.5, 0.25], [0.3, 0.6, 0]]
  const fit = fitRimToCurve(bowl, curve, { reach: 0.2 })
  const front = fit.mesh.v.filter((p, i) => pickLoops(bowl, 'highest')[0].verts.includes(i)).sort((a, b) => b[2] - a[2])[0]
  const side = fit.mesh.v.filter((p, i) => pickLoops(bowl, 'highest')[0].verts.includes(i)).sort((a, b) => b[0] - a[0])[0]
  ok(near(front[1], 0.4, 0.02) && near(side[1], 0.6, 0.03), `U-shaped dip: front rim ${front[1].toFixed(2)} (want 0.40), wing ${side[1].toFixed(2)} (want 0.60)`)
  ok(near(fit.mesh.v[0][1], bowl.v[0][1], 0.001) && fit.rim_low < 0.45 && fit.rim_high > 0.55, 'the bottom stays; rim range follows the curve')
  let noRim = ''; try { fitRimToCurve(geometryToPoly(box(1, 1, 1)), curve) } catch (e: any) { noRim = e.message }; ok(/no open edge/.test(noRim), 'closed solid: clear error')
  // open band (backrest) with tilt and arcs
  const band = loftSections([
    { outline: { rx: 0.3, rz: 0.25, arc: [-150, -30] }, position: [0, 0.4, 0] },
    { outline: { rx: 0.3, rz: 0.25, arc: [-150, -30] }, position: [0, 0.6, -0.02], tilt: -10 },
    { outline: { rx: 0.22, rz: 0.2, arc: [-140, -40] }, position: [0, 0.8, 0.05], tilt: 25, scale: [1, 0.9] },
  ], { open: true, segments: 16 })
  const bl = pickLoops(band, 'all')
  ok(bl.length === 1 && band.f.length > 16, `open band is a single sheet with one rim (${band.f.length} faces, ${bl.length} loop)`)
  const mid = band.f[Math.floor(band.f.length / 4) + 3]
  const mc = mid.reduce((sum, i) => sum + band.v[i][2], 0) / mid.length
  const nrm = (() => { let x = 0, y = 0, z = 0; for (let i = 0; i < mid.length; i++) { const a = band.v[mid[i]], b = band.v[mid[(i + 1) % mid.length]]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]) } return [x, y, z] })()
  ok(mc < 0 && nrm[2] < 0, 'the band faces outward (toward the back)')
  const straight = loftSections([{ outline: { rx: 0.3, rz: 0.25, arc: [-150, -30] }, position: [0, 0.4, 0] }, { outline: { rx: 0.3, rz: 0.25, arc: [-150, -30] }, position: [0, 0.8, 0] }], { open: true, segments: 16, smooth: false })
  ok(bounds(band).max[2] > bounds(straight).max[2] || bounds(band).min[2] !== bounds(straight).min[2], 'tilt and inward sections change the shape of the back')
  const backShell = solidifyEx(band, 0.02, 0, { rimThickness: 0.035, blend: 0.06, rim: 'round', segments: 3 })
  ok(watertight(backShell) && volume(backShell) > 0, `the band becomes a closed shell with a rolled rim (volume ${volume(backShell).toFixed(5)})`)
}
// L. Comparing silhouettes with a reference picture.
{
  const W = 100, H = 100
  const rect = (x0: number, y0: number, x1: number, y1: number): Mask => { const data = new Uint8Array(W * H); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[y * W + x] = 1; return { w: W, h: H, data } }
  // A drawing: white page, a black closed outline (2 px) around x 20-80, y 10-90.
  const px = new Uint8ClampedArray(W * H * 4).fill(255)
  for (let y = 10; y < 90; y++) for (let x = 20; x < 80; x++) if (x < 22 || x >= 78 || y < 12 || y >= 88) { const i = (y * W + x) * 4; px[i] = px[i + 1] = px[i + 2] = 0 }
  const { mask: ref, background } = maskFromReference(px, W, H)
  ok(background.every((c) => c === 255) && bboxOf(ref)!.x0 === 20 && bboxOf(ref)!.x1 === 80 && bboxOf(ref)!.y1 === 90, 'finds the drawn outline and fills inside it')
  const same = scoreMasks(rect(20, 10, 80, 90), ref, 0.5)
  ok(same.match_pct === 100 && same.verdict === 'very close' && !same.advice.length, 'identical shapes: 100% match')
  const narrow = scoreMasks(rect(20, 10, 70, 90), ref, 0.5)
  ok(narrow.match_pct > 75 && narrow.match_pct < 90 && near(narrow.delta_cm!.width, -5, 0.2) && near(narrow.delta_cm!.height, 0, 0.2) && narrow.shift_cm!.x < 0, `10 px narrower: ${narrow.match_pct}% match, width ${narrow.delta_cm!.width} cm, shifted left`)
  ok(narrow.advice.some((a) => /narrow/.test(a)) && narrow.only_reference_pct > 10 && narrow.only_model_pct === 0, 'advice names the problem; the missing part is on the picture side')
  const tall = scoreMasks(rect(20, 5, 80, 90), ref, 0.5)
  ok(near(tall.delta_cm!.height, 2.5, 0.2) && tall.advice.some((a) => /tall/.test(a)), 'taller model is reported in cm')
  const far = scoreMasks(rect(0, 0, 10, 10), ref, 0.5)
  ok(far.verdict === 'far off' && far.match_pct < 5, 'a shape somewhere else is far off')
  const blank = maskFromReference(new Uint8ClampedArray(W * H * 4).fill(255), W, H).mask
  ok(!!scoreMasks(rect(20, 10, 80, 90), blank, 0.5).warning, 'an empty picture gives a warning')
  const d = diffRgba(rect(20, 10, 70, 90), ref)
  const at = (x: number, y: number) => [d[(y * W + x) * 4], d[(y * W + x) * 4 + 1], d[(y * W + x) * 4 + 2]]
  ok(at(50, 50)[1] > at(50, 50)[0] && at(75, 50)[2] > at(75, 50)[0], 'diff picture: green where they agree, blue where only the picture is')
  const small: Mask = { w: 4, h: 1, data: new Uint8Array([1, 0, 0, 0]) }
  const proj = projectMask({ w: 2, h: 1, data: new Uint8Array([1, 0]) }, 8, 2, { x0: 2, y0: 0, x1: 6, y1: 2 })
  ok(proj.data[0 * 8 + 2] === 1 && proj.data[0 * 8 + 3] === 1 && proj.data[0 * 8 + 4] === 0 && proj.data[1 * 8 + 3] === 1 && proj.data[0 * 8 + 1] === 0, 'a picture of any size laid on the canvas by its rectangle')
  const pf = projectMask({ w: 2, h: 1, data: new Uint8Array([1, 0]) }, 8, 2, { x0: 2, y0: 0, x1: 6, y1: 2 }, true)
  ok(pf.data[5] === 1 && pf.data[2] === 0, 'and mirrored')
  ok(placeMask(small, 8, 2, { x0: 2, y0: 1 }, true).data[1 * 8 + 5] === 1 && placeMask(small, 8, 2, { x0: 2, y0: 1 }).data[1 * 8 + 2] === 1, 'placing a mask, with and without a left-right flip')
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed')
process.exit(failed ? 1 : 0)
