/** Checks for the cushion tools (dome, uneven oval cushion, fit inside a shell). Run: npx tsx scripts/check-cushion.ts */
import { bakeTransform, bounds, cushionMesh, deleteFaces, findSeat, fitInsidePlan, fitTransform, inflate, loftMesh, ovalOutline, rayHits, selectFaces, solidify, subdivide, type V3 } from '../src/modelMesh'
import type { PolyMesh } from '../src/modelStudio'
let failed = 0
const ok = (cond: boolean, msg: string) => { if (!cond) { failed++; console.error('FAIL', msg) } else console.log('ok  ', msg) }
const volume = (m: PolyMesh) => { let v = 0; for (const f of m.f) for (let i = 1; i < f.length - 1; i++) { const a = m.v[f[0]], b = m.v[f[i]], c = m.v[f[i + 1]]; v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6 } return v }
const watertight = (m: PolyMesh) => { const d = new Map<string, number>(); for (const f of m.f) f.forEach((a, i) => { const k = `${a}_${f[(i + 1) % f.length]}`; d.set(k, (d.get(k) ?? 0) + 1) }); for (const [k, n] of d) { const [a, b] = k.split('_'); if (n !== 1 || d.get(`${b}_${a}`) !== 1) return false } return true }

// 17. Uneven oval outline and cushion
const plain = ovalOutline({ rx: 0.3, rz: 0.25 }, 64), flat = ovalOutline({ rx: 0.3, rz: 0.25, flat_sides: 0.6 }, 64)
const xAt = (o: [number, number][], z: number) => Math.max(...o.filter((p) => Math.abs(p[1] - z) < 0.04).map((p) => Math.abs(p[0])))
ok(xAt(flat, 0.15) > xAt(plain, 0.15) + 0.01, 'flat_sides makes the sides straighter (wider away from the middle)')
const tap = ovalOutline({ rx: 0.3, rz: 0.25, taper: 0.3 }, 64)
ok(xAt(tap, 0.18) > xAt(tap, -0.18) + 0.03, 'taper makes the front wider than the back')
const c = cushionMesh({ outline: { rx: 0.3, rz: 0.25, n: 2.4, flat_sides: 0.3, taper: 0.1 }, thickness: 0.1, edge: 0.04, dome: 0.02, at: [0, 0.4, 0] })
const cb = bounds(c)
ok(watertight(c), 'cushion is watertight')
ok(volume(c) > 0, 'cushion faces point outward')
ok(Math.abs(cb.min[1] - 0.4) < 1e-3 && Math.abs(cb.max[1] - 0.52) < 2e-3, `cushion spans y 0.40 to 0.52 (thickness + dome), got ${cb.min[1]}..${cb.max[1]}`)
ok(Math.abs(cb.size[0] - 0.6) < 0.08, `cushion width about 0.6 (taper widens the front), got ${cb.size[0]}`)
const rimTop = Math.max(...c.v.filter((v) => Math.hypot(v[0] / 0.3, v[2] / 0.25) > 0.95).map((v) => v[1]))
ok(Math.abs(rimTop - 0.5) < 2e-3, `the rim stays at the thickness (dome only in the middle), got ${rimTop}`)
let threw = false; try { cushionMesh({ outline: { rx: 0.05, rz: 0.05 }, thickness: 0.2, edge: 0.1 }) } catch { threw = true }
ok(threw, 'an edge radius larger than the cushion is refused')

// 16. Inflate: a flat-topped, subdivided slab domes in the middle, rim stays
const slab = subdivide(cushionMesh({ outline: { rx: 0.3, rz: 0.25 }, thickness: 0.1, edge: 0.03 }), 1)
const before = bounds(slab)
const { mesh: domed, moved } = inflate(slab, { amount: 0.03 })
const after = bounds(domed)
ok(moved > 20, `many top points move (${moved})`)
ok(Math.abs(after.max[1] - (before.max[1] + 0.03)) < 3e-3, `the middle rises by 0.03 (top ${before.max[1]} -> ${after.max[1]})`)
ok(Math.abs(after.min[1] - before.min[1]) < 1e-6, 'the underside does not move')
const rimMoved = Math.max(...slab.v.map((v, i) => (Math.hypot(v[0] / 0.3, v[2] / 0.25) > 0.97 ? Math.abs(domed.v[i][1] - v[1]) : 0)))
ok(rimMoved < 0.004, `the rim stays (moved at most ${rimMoved} m)`)
ok(volume(domed) > volume(slab), 'the dome adds volume')
const pillow = inflate(slab, { amount: 0.03, profile: 'pillow' }).mesh
const midRing = (m: PolyMesh) => Math.max(...m.v.filter((v) => { const r = Math.hypot(v[0] / 0.3, v[2] / 0.25); return r > 0.45 && r < 0.6 && v[1] > 0.05 }).map((v) => v[1]))
ok(midRing(pillow) > midRing(domed), 'pillow keeps the middle fuller than dome halfway out')

// 18. Fit inside a bowl-shaped seat shell
let shell = loftMesh([{ y: 0.25, rx: 0.3, rz: 0.26, n: 2.2 }, { y: 0.4, rx: 0.42, rz: 0.36, n: 2.4 }, { y: 0.7, rx: 0.48, rz: 0.4, n: 2.6 }], 40)
shell = deleteFaces(shell, selectFaces(shell, { y: [0.69, null] }))
shell = solidify(subdivide(shell, 1), 0.03, -1)
const local = cushionMesh({ outline: { rx: 0.4, rz: 0.36, n: 2.4 }, thickness: 0.1, edge: 0.04, dome: 0.015 })
const world = (position: V3, scale: V3 = [1, 1, 1], rotation: V3 = [0, 0, 0]) => bakeTransform(local, { position, scale, rotation })
/** Points of a mesh inside the shell's material (odd crossing count above them). */
const poking = (m: PolyMesh) => m.v.filter((v) => { const ys = rayHits(shell, [v[0], v[1] + 1e-4, v[2]], [0, -1, 0]).map((h) => h.point[1]); return ys.filter((y, i) => i === 0 || ys[i - 1] - y > 1e-6).length % 2 === 1 }).length
const mid = (m: PolyMesh) => { const b = bounds(m); return [(b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2] }
const sameMesh = (a: PolyMesh, b: PolyMesh) => a.v.length === b.v.length && a.v.every((p, i) => Math.hypot(p[0] - b.v[i][0], p[1] - b.v[i][1], p[2] - b.v[i][2]) < 2e-3)

// Off center, too big, and sunk 3 cm into the seat.
const part1 = { position: [0.06, 0.24, -0.04] as V3, scale: [1, 1, 1] as V3 }
const r = fitInsidePlan(shell, world(part1.position), { gap: 0.01 })
const fb = bounds(r.mesh)
console.log('     result', JSON.stringify({ off: r.moved_by, scale: r.scale_across, gap: r.gap_to_walls_cm, rests: r.rests_on_points, warnings: r.warnings }))
ok(r.scale_across < 1, `the cushion got smaller to fit (${r.scale_across})`)
ok(Math.abs(mid(r.mesh)[0]) < 0.012 && Math.abs(mid(r.mesh)[1]) < 0.015, `it is centered in the hollow (${mid(r.mesh).map((n) => n.toFixed(3)).join(', ')})`)
ok(!!r.gap_to_walls_cm && r.gap_to_walls_cm.min >= 0.7 && r.gap_to_walls_cm.min <= 2.5, `it keeps about 1 cm from the walls (min ${r.gap_to_walls_cm?.min} cm)`)
ok(poking(r.mesh) === 0, `no point of the cushion is inside the shell (${poking(r.mesh)})`)
ok(r.rests_on_points > 10, `it rests on the seat (${r.rests_on_points} support points)`)
ok(!r.warnings?.some((w) => w.includes('moved to the seat')), 'a cushion already over the seat is not moved to the seat first')
// The part transform (position and scale) gives exactly the planned mesh.
const t1 = fitTransform(part1, r)
ok(sameMesh(world(t1.position, t1.scale), r.mesh), 'position and scale from fitTransform give the planned mesh')
const grown = fitInsidePlan(shell, world([0, 0.3, 0], [0.5, 1, 0.5]), { gap: 0.01, fill: true })
ok(grown.scale_across > 1.2, `fill grows a small cushion to the walls (${grown.scale_across})`)

// Limit 1 fixed: a cushion turned about the vertical axis and scaled unevenly still maps to a part transform.
const yawed = { position: [0.05, 0.3, 0.02] as V3, scale: [1.1, 1, 0.9] as V3 }
const ry = fitInsidePlan(shell, world(yawed.position, yawed.scale, [0, 35, 0]), { gap: 0.01 })
const ty = fitTransform(yawed, ry)
ok(sameMesh(world(ty.position, ty.scale, [0, 35, 0]), ry.mesh), `a cushion turned 35 degrees about y: part transform equals the plan (scale ${ry.scale_across})`)
ok(poking(ry.mesh) === 0 && !!ry.gap_to_walls_cm && ry.gap_to_walls_cm.min > 0.5, 'the turned cushion also sits inside with a gap')

// Limit 1 fixed: a cushion tilted back 12 degrees gets scaled horizontally in the world, not along its own tilted axes.
const tilt = fitInsidePlan(shell, world([0.02, 0.32, 0], [1, 1, 1], [-12, 0, 0]), { gap: 0.01 })
const tb = bounds(tilt.mesh)
ok(poking(tilt.mesh) === 0 && !!tilt.gap_to_walls_cm && tilt.gap_to_walls_cm.min > 0.4, `a tilted cushion fits too (min gap ${tilt.gap_to_walls_cm?.min} cm)`)
const untilted = bounds(world([0.02, 0.32, 0], [1, 1, 1], [-12, 0, 0]))
ok(Math.abs(tb.size[1] - untilted.size[1]) < 1e-3, 'scaling kept its height (only x and z change), so the tilt is not distorted')

// Limit 2 fixed: a cushion that is not over the shell goes to the seat by itself.
const away = fitInsidePlan(shell, world([1.5, 0.9, -0.8]), { gap: 0.01 })
ok(away.moved_to_seat && !!away.warnings?.some((w) => w.includes('moved to the seat')), 'a far-away cushion is moved to the seat')
ok(poking(away.mesh) === 0 && Math.abs(mid(away.mesh)[0]) < 0.03 && Math.abs(mid(away.mesh)[1]) < 0.03, `...and ends up centered in the hollow (${mid(away.mesh).map((n) => n.toFixed(3)).join(', ')})`)
ok(!!away.gap_to_walls_cm && away.gap_to_walls_cm.min > 0.5, `...with a gap to the walls (min ${away.gap_to_walls_cm?.min} cm)`)
const seat = findSeat(shell)
ok(!!seat && Math.abs(seat.x) < 0.05 && Math.abs(seat.z) < 0.05 && seat.y < 0.35, `the seat is found at the bottom of the bowl (${seat?.x.toFixed(2)}, ${seat?.y.toFixed(2)}, ${seat?.z.toFixed(2)})`)
const forced = fitInsidePlan(shell, world([0.2, 0.3, 0.15]), { gap: 0.01, find_seat: true })
ok(forced.moved_to_seat && Math.abs(mid(forced.mesh)[0]) < 0.03, 'find_seat sends a cushion to the seat even when it is over the shell already')
// A shell that is lopsided: the seat is not at the origin.
const offShell = bakeTransform(shell, { position: [0.3, 0, -0.2] })
const offLocal = fitInsidePlan(offShell, world([-1, 0.5, 1]), { gap: 0.01 })
ok(poking === undefined || (offLocal.moved_to_seat && Math.abs(mid(offLocal.mesh)[0] - 0.3) < 0.04 && Math.abs(mid(offLocal.mesh)[1] + 0.2) < 0.04), `it finds the seat of a shell that is off to one side (${mid(offLocal.mesh).map((n) => n.toFixed(2)).join(', ')})`)
if (failed) { console.error(`${failed} check(s) failed`); process.exit(1) }
console.log('all cushion checks passed')
