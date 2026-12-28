/** Checks for shell sides, material zones, fabric, seams and piping (no browser needed). Run: npm run check:detail */
import * as THREE from 'three'
import { geometryToPoly, polyToGeometry } from '../src/modelGeo'
import { deleteFaces, solidify, solidifyEx, subdivide, splitFaces, mirrorMerge, bounds, meshEdges } from '../src/modelMesh'
import { assignSlot, carryTags, faceSlotNames, facesBySide, facesBySlot, hasSides, hasZones, padTags, partSlots, replaceSlot, sideCounts, splitByZone, tagShell, zoneMaterials, zoneSummary } from '../src/modelFaces'
import { edgeChains, faceBorderEdges, grooveAlong, pipingMesh, planeSection, refineToRegion, rimChains, sideEdges, smoothChain, splitWithParents, type V3 } from '../src/modelDetail'
import { detectSkins } from '../src/modelSkins'
import { csg } from '../src/modelCsg'
import { fineDetail, normalFromHeight } from '../src/reliefMap'
import { bakeTransform, regionFromSpec, selectFaces } from '../src/modelMesh'
import type { PolyMesh } from '../src/modelStudio'
function watertightMesh(m: PolyMesh) { const d = new Map<string, number>(); for (const f of m.f) f.forEach((a, i) => { const k = `${a}_${f[(i + 1) % f.length]}`; d.set(k, (d.get(k) ?? 0) + 1) }); for (const [k, n] of d) { const [a, b] = k.split('_'); if (n !== 1 || d.get(`${b}_${a}`) !== 1) return false } return true }
let failed = 0
const ok = (cond: boolean, msg: string) => { if (!cond) { failed++; console.error('FAIL', msg) } else console.log('ok  ', msg) }
const near = (a: number, b: number, e = 1e-3) => Math.abs(a - b) <= e
/** A bowl-ish open surface: a box with the top face removed. */
const openBox = (): PolyMesh => {
  const m = geometryToPoly(new THREE.BoxGeometry(0.4, 0.2, 0.4))
  const top = m.f.findIndex((f) => f.every((i) => near(m.v[i][1], 0.1)))
  return deleteFaces(m, [top])
}
// ---- shell sides (feature 12)
const surface = openBox()
const shell = solidify(surface, 0.02, -1)
ok(hasSides(shell), 'solidify marks the inner and outer skin')
const c = sideCounts(shell)
ok(c.outer === surface.f.length && c.inner === surface.f.length && c.rim > 0, `shell has ${c.outer} outer, ${c.inner} inner, ${c.rim} rim faces`)
// outer faces face away from the middle, inner faces toward it
const faceNormal = (m: PolyMesh, fi: number) => { const pts = m.f[fi].map((i) => new THREE.Vector3(...m.v[i])); const n = new THREE.Vector3(); pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; n.x += (a.y - b.y) * (a.z + b.z); n.y += (a.z - b.z) * (a.x + b.x); n.z += (a.x - b.x) * (a.y + b.y) }); return { n: n.normalize(), c: pts.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length) } }
const mid = new THREE.Vector3(0, 0, 0)
const pointsOut = (m: PolyMesh, fi: number) => { const f = faceNormal(m, fi); return f.n.dot(f.c.clone().sub(mid)) > 0 }
ok(facesBySide(shell, 'outer').every((i) => pointsOut(shell, i)), 'every outer face points away from the middle')
ok(facesBySide(shell, 'inner').every((i) => !pointsOut(shell, i)), 'every inner face points toward the middle')
const ex = solidifyEx(surface, 0.02, -1, { rimThickness: 0.03, blend: 0.05, rim: 'round', segments: 3 })
ok(hasSides(ex) && sideCounts(ex).outer === surface.f.length, 'a rolled rim shell is tagged the same way')
ok(!hasSides(surface), 'a plain surface has no sides')
// ---- zones (feature 11)
const zoned = assignSlot(shell, facesBySide(shell, 'inner'), 'Velvet')
ok(hasZones(zoned) && zoneSummary(zoned, 'Leather').length === 2, 'inner faces get Velvet, the rest keep the part slot')
ok(JSON.stringify(zoneSummary(zoned, 'Leather').map((z) => z.slot).sort()) === '["Leather","Velvet"]', 'zone summary lists both slots')
ok(partSlots({ material: 'Leather', mesh: zoned }).join() === 'Leather,Velvet', 'the part uses both slots')
ok(facesBySlot(zoned, 'Velvet', 'Leather').length === sideCounts(shell).inner, 'select by slot finds the Velvet faces')
const cleared = assignSlot(zoned, facesBySlot(zoned, 'Velvet', 'Leather'), '')
ok(!hasZones(cleared), 'clearing every zone removes the list')
ok(!hasZones(replaceSlot(zoned, 'Velvet', '')), 'deleting a slot puts its faces back on the part slot')
ok(replaceSlot(zoned, 'Velvet', 'Silk').slot!.includes('Silk'), 'renaming a slot renames the zone')
// ---- one group per slot
const g = splitByZone(polyToGeometry(zoned), faceSlotNames(zoned, 'Leather'))
ok(g.groups.length === 2 && JSON.stringify([...g.userData.zones].sort()) === '["Leather","Velvet"]', 'geometry has one group per slot')
ok(g.groups.reduce((n, x) => n + x.count, 0) === g.getAttribute('position').count, 'groups cover every triangle')
const mats = zoneMaterials(g, (slot) => new THREE.MeshBasicMaterial({ name: slot }), new THREE.MeshBasicMaterial({ name: 'x' })) as THREE.Material[]
ok(Array.isArray(mats) && mats.map((m) => m.name).join() === g.userData.zones.join(), 'materials follow the group order')
const tf: number[] = g.userData.triFace
ok(g.groups.every((grp) => { const z = g.userData.zones[grp.materialIndex]; return Array.from({ length: grp.count / 3 }, (_, k) => tf[grp.start / 3 + k]).every((f) => faceSlotNames(zoned, 'Leather')[f] === z) }), 'each group holds only faces of its slot (picking stays right)')
// ---- tags survive edits that rebuild the faces
const sub = subdivide(zoned, 1)
const carried = carryTags(zoned, sub)
ok(hasZones(carried) && hasSides(carried), 'subdivide keeps zones and sides once carried over')
const inn = facesBySide(carried, 'inner'), out = facesBySide(carried, 'outer')
const quads = facesBySide(shell, 'inner').reduce((n, i) => n + shell.f[i].length, 0) // a face with k corners becomes k quads
ok(inn.length === quads && out.length === quads, `subdivided faces keep their side (${inn.length} inner, ${out.length} outer)`)
ok(inn.every((i) => carried.slot![i] === 'Velvet') && out.every((i) => !carried.slot![i]), 'inner faces stay Velvet, outer stay on the part slot')
const split = splitFaces(zoned, facesBySide(zoned, 'inner').slice(0, 3)).mesh
const cs = carryTags(zoned, split)
ok(sideCounts(cs).inner > sideCounts(zoned).inner && facesBySide(cs, 'inner').every((i) => cs.slot![i] === 'Velvet'), 'split faces keep side and slot')
ok(!hasZones(padTags({ ...zoned, slot: undefined })), 'padding does nothing without tags')
const grown = padTags({ ...zoned, f: [...zoned.f, zoned.f[0]] })
ok(grown.slot!.length === grown.f.length && grown.side!.length === grown.f.length && grown.slot![grown.f.length - 1] === '', 'faces added at the end get an empty tag')
const mm = mirrorMerge(carried, 'x')
ok(!hasZones(mm) || mm.slot!.length === mm.f.length, 'mirror keeps tag lists the same length as the faces or drops them')
// a stale list (wrong length) is ignored
ok(!hasZones({ ...zoned, f: zoned.f.slice(1) }), 'an out-of-date list is ignored, never applied to the wrong faces')
ok(JSON.stringify(tagShell(surface, surface)) === JSON.stringify(surface), 'tagShell leaves a mesh that is not a shell alone')

// ---- seams (feature 14)
/** An n x n grid of quads in the plane z = 0, facing +z, spanning -0.5..0.5. */
const grid = (n: number): PolyMesh => {
  const v: V3[] = [], f: number[][] = []
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) v.push([-0.5 + i / n, -0.5 + j / n, 0])
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; f.push([a, a + 1, a + n + 2, a + n + 1]) }
  return { v, f }
}
const flat = grid(4)
const line: V3[] = [[-0.5, 0.1, 0], [0.5, 0.1, 0]]
const g1 = grooveAlong(flat, [{ pts: line }], { width: 0.02, depth: 0.006, slot: 'Thread' })
ok(g1.refined > 0 && g1.mesh.f.length > flat.f.length, `the faces near the line are split (${flat.f.length} -> ${g1.mesh.f.length} faces)`)
ok(near(Math.min(...g1.mesh.v.map((p) => p[2])), -0.006, 5e-4), `the groove is 6 mm deep (deepest point z = ${Math.min(...g1.mesh.v.map((p) => p[2])).toFixed(4)})`)
ok(g1.mesh.v.filter((p) => Math.abs(p[1] - 0.1) > 0.011).every((p) => Math.abs(p[2]) < 1e-9), 'nothing farther than half the width from the line moves')
ok(g1.mesh.v.filter((p) => Math.abs(p[1] - 0.1) < 0.002).every((p) => p[2] < -0.0045), 'points on the line are pressed in')
ok(g1.grooveFaces > 0 && g1.mesh.slot!.length === g1.mesh.f.length && g1.mesh.slot!.filter(Boolean).length === g1.grooveFaces, `the faces in the groove take the Thread slot (${g1.grooveFaces})`)
ok(g1.mesh.v.slice(0, flat.v.length).every((p, i) => p[0] === flat.v[i][0] && p[1] === flat.v[i][1]), 'the original points keep their numbers')
let threw = ''
try { grooveAlong(flat, [{ pts: [[-0.5, 0.1, 0.3], [0.5, 0.1, 0.3]] }], { width: 0.02, depth: 0.006 }) } catch (e: any) { threw = e.message }
ok(/not on the surface/.test(threw), 'a line in the air does nothing and says so')
const snapped = grooveAlong(flat, [{ pts: [[-0.5, 0.1, 0.05], [0.5, 0.1, 0.05]] }], { width: 0.02, depth: 0.006, snap: true })
ok(near(Math.min(...snapped.mesh.v.map((p) => p[2])), -0.006, 5e-4), 'snap pulls a line drawn in the air onto the surface')
threw = ''
try { grooveAlong(flat, [{ pts: line }], { width: 0.01, depth: 0.05 }) } catch (e: any) { threw = e.message }
ok(/tear/.test(threw), 'a groove far deeper than wide is refused')
const half = grooveAlong(flat, [{ pts: line }], { width: 0.02, depth: 0.006, faces: flat.f.map((_, i) => i).filter((i) => (i % 4) < 2) })
ok(half.mesh.v.filter((p) => p[0] > 0.01).every((p) => Math.abs(p[2]) < 1e-9) && half.mesh.v.some((p) => p[0] < -0.01 && p[2] < -0.004), 'only the allowed faces are pressed')
const loop = grooveAlong(flat, [{ pts: [[-0.25, -0.25, 0], [0.25, -0.25, 0], [0.25, 0.25, 0], [-0.25, 0.25, 0]], closed: true }], { width: 0.02, depth: 0.005 })
ok(loop.moved > 20 && near(Math.min(...loop.mesh.v.map((p) => p[2])), -0.005, 5e-4), 'a closed line makes a closed groove')
// on one skin of a shell
const outerOnly = grooveAlong(shell, [{ pts: [[-0.2, -0.1, 0.2], [0.2, -0.1, 0.2]] }], { width: 0.016, depth: 0.004, faces: facesBySide(shell, 'outer') })
const innerFaceVerts = new Set(facesBySide(shell, 'inner').flatMap((i) => shell.f[i]))
const outerFaceVerts = new Set(facesBySide(shell, 'outer').flatMap((i) => shell.f[i]))
let movedInner = 0, movedOuter = 0
shell.v.forEach((p, i) => { const q = outerOnly.mesh.v[i]; const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (d > 1e-6) { if (innerFaceVerts.has(i) && !outerFaceVerts.has(i)) movedInner++; if (outerFaceVerts.has(i)) movedOuter++ } })
ok(movedOuter > 0 && movedInner === 0, `a seam on the outer skin leaves the inner skin alone (${movedOuter} outer points moved, ${movedInner} inner)`)
ok(sideCounts(outerOnly.mesh).inner === sideCounts(shell).inner && sideCounts(outerOnly.mesh).outer > sideCounts(shell).outer, 'splitting keeps the sides of the faces')
const wp = splitWithParents(zoned, [0, 1])
ok(wp.mesh.slot!.length === wp.mesh.f.length && wp.parents.length === wp.mesh.f.length, 'split with parents keeps the tag lists in step with the faces')
// chains
const rowEdges = meshEdges(flat).map((e, id) => ({ e, id })).filter(({ e }) => flat.v[e[0]][1] === 0 && flat.v[e[1]][1] === 0).map(({ id }) => id)
const ch = edgeChains(flat, rowEdges)
ok(ch.length === 1 && !ch[0].closed && ch[0].pts.length === 5, 'a row of edges is one open line of 5 points')
const block = [5, 6, 9, 10] // the 2 x 2 faces in the middle
const border = faceBorderEdges(flat, block)
const bc = edgeChains(flat, border)
ok(border.length === 8 && bc.length === 1 && bc[0].closed && bc[0].pts.length === 8, 'the border of a block of faces is one closed line of 8 edges')
const sq: V3[] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]]
const rounded = smoothChain(sq, true, 2)
ok(rounded.length === 16 && rounded.every((p) => p[0] > -1e-9 && p[0] < 1 + 1e-9), 'smoothing a square gives a rounded loop of 16 points inside it')
const openLine: V3[] = [[0, 0, 0], [1, 0, 0], [1, 1, 0]]
const sm = smoothChain(openLine, false, 2)
ok(sm[0][0] === 0 && sm[sm.length - 1][1] === 1 && sm.length > openLine.length, 'an open line keeps its two ends')
// ---- piping (feature 15)
const outerRim = rimChains(shell, 'outer'), innerRim = rimChains(shell, 'inner'), midRim = rimChains(shell, 'middle')
ok(outerRim.length === 1 && outerRim[0].closed && innerRim.length === 1 && innerRim[0].closed, 'a shell has an outer and an inner rim line')
ok(sideEdges(shell, 'outer', 'rim').length === outerRim[0].pts.length, 'the outer rim line follows the edges between the outer skin and the rim wall')
const yOuter = outerRim[0].pts.map((p) => p[1]), yInner = innerRim[0].pts.map((p) => p[1])
ok(near(Math.max(...yOuter), 0.1, 1e-3) && near(Math.max(...yInner), 0.1, 1e-3), 'both rim lines sit at the top of the wall')
const xOut = Math.max(...outerRim[0].pts.map((p) => Math.abs(p[0]))), xIn = Math.max(...innerRim[0].pts.map((p) => Math.abs(p[0]))), xMid = Math.max(...midRim[0].pts.map((p) => Math.abs(p[0])))
ok(xIn < xMid && xMid < xOut + 1e-6 && near(xMid, (xOut + xIn) / 2, 2e-3), `the middle line runs between them (${xIn.toFixed(3)} < ${xMid.toFixed(3)} < ${xOut.toFixed(3)})`)
const cord = pipingMesh(shell, outerRim, { radius: 0.005 })
const cb = bounds(cord)
ok(near(cb.max[1], 0.105, 2e-3) && near(cb.min[1] , outerRim[0].pts.reduce((a, p) => Math.min(a, p[1]), 1) - 0.005, 2e-3), `the cord is 1 cm thick around the rim (top ${cb.max[1]})`)
ok(cord.f.length >= outerRim[0].pts.length * 12, 'one ring of faces per point along the line')
ok(watertightMesh(cord), 'a closed piping loop is watertight')
const pushed = pipingMesh(shell, outerRim, { radius: 0.005, offset: 0.02 })
ok(bounds(pushed).max[0] > bounds(cord).max[0] + 0.01, 'offset moves the cord out of the surface')
const open = pipingMesh(flat, edgeChains(flat, rowEdges), { radius: 0.004, segments: 8 })
ok(open.f.length > 0 && bounds(open).size[0] > 0.99, 'an open line gets a capped cord')
threw = ''
try { pipingMesh(flat, [], { radius: 0.004 }) } catch (e: any) { threw = e.message }
ok(/No edge/.test(threw), 'no line, no piping: it says so')
threw = ''
try { rimChains(flat, 'outer') } catch (e: any) { threw = e.message }
ok(rimChains(grid(2), 'outer').length === 1 && threw === '', 'an open surface uses its open edge as the rim')
threw = ''
try { rimChains(geometryToPoly(new THREE.BoxGeometry(1, 1, 1)), 'outer') } catch (e: any) { threw = e.message }
ok(/no rim/.test(threw), 'a closed solid has no rim and says so')

// ---- two skins found in a mesh that was never shelled
{
  const bare: PolyMesh = { v: shell.v, f: shell.f, smooth: shell.smooth } // the same shell with its tags removed
  const d = detectSkins(bare)
  ok(!!d && d.outer > 0 && d.inner > 0, 'the two skins of a shell are found without tags')
  const agree = d ? shell.side!.filter((s, i) => (s === 'o' || s === 'i') && d.side[i] === s).length : 0
  ok(agree >= (sideCounts(shell).outer + sideCounts(shell).inner) * 0.9, `outer and inner agree with the real ones (${agree} of ${sideCounts(shell).outer + sideCounts(shell).inner})`)
  ok(!!d && d.rim === sideCounts(shell).rim, `the rim wall is found too (${d?.rim})`)
  // a hollow cube made by hand: the outer cube faces outward, the cavity faces inward
  const cube = (h: number, flip: boolean) => { const g = geometryToPoly(new THREE.BoxGeometry(2 * h, 2 * h, 2 * h)); return flip ? { ...g, f: g.f.map((f) => [...f].reverse()) } : g }
  const a = cube(0.5, false), b = cube(0.4, true)
  const hollow: PolyMesh = { v: [...a.v, ...b.v], f: [...a.f, ...b.f.map((f) => f.map((i) => i + a.v.length))] }
  const h = detectSkins(hollow)
  ok(!!h && h.side.slice(0, a.f.length).every((x) => x === 'o') && h.side.slice(a.f.length).every((x) => x === 'i'), 'a closed hollow cube: the outside is outer, the cavity is inner')
  // a curved bowl: a half sphere, 2 cm wall
  const ball = geometryToPoly(new THREE.SphereGeometry(0.3, 20, 14), true)
  const cut = ball.f.map((f, i) => ({ f, i })).filter(({ f }) => f.reduce((s, k) => s + ball.v[k][1], 0) / f.length > 0.12).map(({ i }) => i)
  const bowl = solidify(deleteFaces(ball, cut), 0.02, -1)
  const bowlBare: PolyMesh = { v: bowl.v, f: bowl.f, smooth: true }
  const bd = detectSkins(bowlBare)
  const total = sideCounts(bowl).outer + sideCounts(bowl).inner
  const same = bd ? bowl.side!.filter((s, i) => (s === 'o' || s === 'i') && bd.side[i] === s).length : 0
  ok(!!bd && same >= total * 0.95, `a curved bowl: ${same} of ${total} faces get their real side`)
  ok(detectSkins(cube(0.5, false)) === null, 'a plain solid has no two skins and says so (null)')
}

// ---- zones survive a boolean cut
{
  const g = polyToGeometry(zoned)
  const cutter = new THREE.BoxGeometry(0.1, 0.5, 0.1)
  const id3: [number, number, number] = [0, 0, 0]
  const cutGeo = csg({ geometry: g, position: id3, rotation: id3, scale: [1, 1, 1] }, { geometry: cutter, position: [0.15, 0, 0.15], rotation: id3, scale: [1, 1, 1] }, 'subtract')
  const raw = geometryToPoly(cutGeo, false)
  const kept = carryTags(bakeTransform(zoned, { rotation: id3, scale: [1, 1, 1] }), raw)
  ok(!hasZones(raw) && hasZones(kept) && hasSides(kept), 'a boolean result has lost its tags, and carryTags puts them back')
  const innerVelvet = facesBySide(kept, 'inner').filter((i) => kept.slot![i] === 'Velvet').length
  ok(innerVelvet >= facesBySide(kept, 'inner').length * 0.9, `inner faces stay Velvet after the cut (${innerVelvet} of ${facesBySide(kept, 'inner').length})`)
  ok(facesBySide(kept, 'outer').filter((i) => !kept.slot![i]).length >= facesBySide(kept, 'outer').length * 0.9, 'outer faces stay on the part material after the cut')
}
// ---- relief from a photo
{
  const W = 64, Hh = 48
  const weave = (gradient: number) => { const g = new Float32Array(W * Hh); for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) g[y * W + x] = 0.45 + (((x >> 1) + (y >> 1)) % 2 ? 0.12 : -0.12) + gradient * (x / W); return g }
  const meanNx = (px: Uint8ClampedArray) => { let s = 0; for (let i = 0; i < W * Hh; i++) s += px[i * 4] / 255 * 2 - 1; return s / (W * Hh) }
  const spread = (px: Uint8ClampedArray) => { let s = 0, m = meanNx(px); for (let i = 0; i < W * Hh; i++) s += (px[i * 4] / 255 * 2 - 1 - m) ** 2; return Math.sqrt(s / (W * Hh)) }
  const lit = normalFromHeight(weave(0.5), W, Hh), even = normalFromHeight(weave(0), W, Hh)
  ok(Math.abs(meanNx(lit)) < 0.03 && Math.abs(meanNx(even)) < 0.03, `uneven light does not tilt the tiles (mean slope ${meanNx(lit).toFixed(3)} with a lamp on one side, ${meanNx(even).toFixed(3)} even)`)
  ok(Math.abs(spread(lit) - spread(even)) < 0.05 && spread(even) > 0.1, `the weave itself still shows as relief (${spread(even).toFixed(2)})`)
  const flat = normalFromHeight(new Float32Array(W * Hh).fill(0.5), W, Hh)
  ok(flat.every((v, i) => (i % 4 === 0 || i % 4 === 1 ? Math.abs(v - 128) <= 1 : i % 4 === 2 ? v >= 254 : true)), 'a flat photo gives a flat normal map')
  const dull = new Float32Array(W * Hh); for (let i = 0; i < dull.length; i++) dull[i] = 0.5 + 0.3 * weave(0)[i] - 0.15
  ok(near(spread(normalFromHeight(dull, W, Hh)), spread(even), 0.03), 'a low-contrast photo gets the same strength as a contrasty one')
  ok(fineDetail(weave(0), W, Hh).every((v) => Math.abs(v) <= 3.0001), 'extreme spots are limited')
}
// ---- exact seam lines: a cut plane, and the border of a region
{
  const cut = planeSection(flat, [0.2, 0, 0], [1, 0, 0])
  ok(cut.length === 1 && !cut[0].closed && cut[0].pts.every((p) => near(p[0], 0.2, 1e-6)) && near(Math.min(...cut[0].pts.map((p) => p[1])), -0.5, 1e-6) && near(Math.max(...cut[0].pts.map((p) => p[1])), 0.5, 1e-6), 'a plane cuts the surface along one straight open line, exactly on the plane')
  const ball2 = geometryToPoly(new THREE.SphereGeometry(0.3, 16, 12), true)
  const ring = planeSection(ball2, [0, 0.05, 0], [0, 1, 0])
  ok(ring.length === 1 && ring[0].closed && ring[0].pts.every((p) => near(p[1], 0.05, 1e-6)), 'a plane through a ball gives one closed line')
  const sewn = grooveAlong(flat, cut.map((c) => ({ pts: c.pts, closed: c.closed })), { width: 0.02, depth: 0.005 })
  const deep = sewn.mesh.v.filter((p) => p[2] < -0.0025)
  ok(deep.length > 8 && deep.every((p) => Math.abs(p[0] - 0.2) < 0.0101) && near(Math.min(...sewn.mesh.v.map((p) => p[2])), -0.005, 5e-4), 'a seam along the cut line lies on the plane')
  const circle = (m: PolyMesh, ids: number[]) => { const cs = edgeChains(m, ids); let dev = 0; for (const c of cs) for (const p of c.pts) dev = Math.max(dev, Math.abs(Math.hypot(p[0], p[1]) - 0.3)); return { dev, lines: cs.length } }
  const big = grid(6)
  const region = regionFromSpec('sphere', { center: [0, 0, 0], radius: 0.3 })
  const coarseFaces = selectFaces(big, region)
  const coarse = circle(big, faceBorderEdges(big, coarseFaces))
  const fine = refineToRegion(big, (m) => selectFaces(m, region), undefined, 0.02)
  const refinedB = circle(fine.mesh, faceBorderEdges(fine.mesh, fine.faces))
  ok(fine.mesh.f.length > big.f.length && fine.faces.length > 0, `the faces along the border are split (${big.f.length} -> ${fine.mesh.f.length})`)
  ok(refinedB.dev < coarse.dev * 0.45 && refinedB.dev < 0.03 && refinedB.lines === 1, `the border follows the region closely (off by ${(coarse.dev * 100).toFixed(1)} cm before, ${(refinedB.dev * 100).toFixed(1)} cm after)`)
  const sides = shell
  const regSide = refineToRegion(sides, (m) => selectFaces(m, regionFromSpec('plane', { point: [0, 0, 0], normal: [1, 0, 0], side: 'above' })), facesBySide(sides, 'outer'), 0.02)
  ok(regSide.faces.every((i) => regSide.mesh.side![i] === 'o'), 'a region limited to one skin keeps to that skin')
}
void bounds; void meshEdges
if (failed) { console.error(`\n${failed} check(s) failed`); process.exit(1) }
console.log('\nAll detail checks passed')
