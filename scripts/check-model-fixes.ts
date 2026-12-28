/** Checks for rolled rims, smoothing of rims, and reference views (no browser needed). Run: npm run check:fixes */
import { applyLattice, boxOf, mirrorIndex, moveControlPoints, pointIndex, restPoints, type Grid } from '../src/modelLatticeMath'
import { currentProfile, rimHeightAt, rimProfileCurve } from '../src/modelRim'
import { regionFromSpec, boundaryLoops, deleteFaces, loftSections, relax, roughness, smoothRegion, solidifyEx, transformRegion, type V3 } from '../src/modelMesh'
import type { PolyMesh } from '../src/modelStudio'
let failed = 0
const ok = (cond: boolean, msg: string) => { if (!cond) { failed++; console.error('FAIL', msg) } else console.log('ok  ', msg) }
// A curved backrest band whose top edge was cut in steps.
const arcs = [0.3, 0.5, 0.7, 0.9].map((y) => ({ outline: { rx: 0.3, rz: 0.25, arc: [-150, -30] as [number, number] }, position: [0, y, 0] as V3 }))
const full = loftSections(arcs as any, { open: true, caps: false, smooth: true } as any)
const cen = (m: PolyMesh, f: number[]): V3 => [0, 1, 2].map((a) => f.reduce((s, i) => s + m.v[i][a], 0) / f.length) as V3
const del = full.f.map((f, i) => ({ i, c: cen(full, f) })).filter((x) => x.c[1] > 0.62 + 0.25 * Math.sin(x.c[0] * 6)).map((x) => x.i)
const band = deleteFaces(full, del)
// ---- rolled rim on a jagged cut edge
{
  const segs = 4
  const r = solidifyEx(band, 0.02, 0, { rimThickness: 0.035, blend: 0.06, rim: 'round', segments: segs })
  const nv = band.v.length
  const loops = boundaryLoops(band)
  const rimVerts = [...new Set(loops.flatMap((l) => l.verts))]
  const dirs = new Map<number, number[]>()
  rimVerts.forEach((i, k) => {
    const c = [0, 1, 2].map((a) => (r.v[i][a] + r.v[i + nv][a]) / 2)
    const p = r.v[2 * nv + k * (segs - 1) + 1]
    const d = [0, 1, 2].map((a) => p[a] - c[a]); const l = Math.hypot(d[0], d[1], d[2]) || 1
    dirs.set(i, d.map((x) => x / l))
  })
  let worst = 0
  for (const L of loops) for (let k = 0; k < L.verts.length; k++) {
    const a = dirs.get(L.verts[k])!, b = dirs.get(L.verts[(k + 1) % L.verts.length])!
    worst = Math.max(worst, Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180 / Math.PI)
  }
  ok(loops.length === 1 && worst < 50, `the roll turns smoothly along a jagged cut edge (largest jump between neighbors ${worst.toFixed(0)} degrees, was 143)`)
}
// ---- smoothing the rim itself
{
  // A clean cut at one height, then ripples added along the rim.
  const clean = deleteFaces(full, full.f.map((f, i) => i).filter((i) => cen(full, full.f[i])[1] > 0.7))
  const loop = boundaryLoops(clean)[0].verts
  const wavy: PolyMesh = { ...clean, v: clean.v.map((p) => [...p] as V3) }
  loop.forEach((i, k) => { wavy.v[i][1] += 0.012 * Math.sin(k * 1.7) })
  const before = roughness(wavy)
  const pinned = relax(wavy, { iterations: 12, pinOpenEdges: true })
  const open = relax(wavy, { iterations: 12 })
  ok(roughness(pinned) > before * 0.5, 'with the open edge pinned (old behavior) the rim ripple stays')
  ok(roughness(open) < before * 0.4, `relax smooths the rim waves (roughness ${(before * 1000).toFixed(1)} -> ${(roughness(open) * 1000).toFixed(1)} mm)`)
  const sizeOf = (m: PolyMesh) => loop.reduce((s, i, k) => { const q = m.v[loop[(k + 1) % loop.length]]; return s + Math.hypot(q[0] - m.v[i][0], q[1] - m.v[i][1], q[2] - m.v[i][2]) }, 0)
  const ripple = { ...band }
  console.log('length ratio', (sizeOf(open) / sizeOf(clean)).toFixed(3), (sizeOf(wavy) / sizeOf(clean)).toFixed(3))
  ok(sizeOf(open) > sizeOf(clean) * 0.93, 'the smoothed rim keeps its length (does not shrink)')
  const region = regionFromSpec('box', { y: [0.5, 1.0] })
  const sr = smoothRegion(wavy, { region, iterations: 12 })
    ok(roughness(sr, region) < roughness(wavy, region) * 0.5, 'smooth_region works on the rim of a shell')
  void ripple; void transformRegion
}
// ---- rim by plain numbers
{
  const open = loftSections([0.3, 0.6, 0.9].map((y) => ({ outline: { rx: 0.5, rz: 0.35, n: 2 }, position: [0, y, 0] as V3 })) as any, { closed: false, caps: false, segments: 48 } as any)
  const prof = { wing: 0.9, back: 0.8, front: 0.6, frontWidth: 0.5, wingShift: 0 }
  const r = rimProfileCurve(open, prof)
  ok(!!r && Math.abs(r.high - 0.9) < 0.01 && Math.abs(r.low - 0.6) < 0.01, `the rim profile has the wing and front heights (high ${r?.high.toFixed(3)}, low ${r?.low.toFixed(3)})`)
  const cur = currentProfile(open)
  ok(!!cur && cur.wing > 0.85, 'the present rim is read back as a profile')
  ok(rimHeightAt(prof, 90) === 0.6 && rimHeightAt(prof, 0) === 0.9 && rimHeightAt(prof, 270) === 0.8, 'front, wing and back heights are exact at 90, 0 and 270 degrees')
  ok(rimHeightAt({ ...prof, frontWidth: 1 }, 45) < rimHeightAt({ ...prof, frontWidth: 0 }, 45), 'a broader dip is lower away from the middle')
}
// ---- soft grid
{
  const sq = loftSections([0, 0.2, 0.4, 0.6].map((y) => ({ outline: { rx: 0.3, rz: 0.2, n: 2 }, position: [0, y, 0] as V3 })) as any, { closed: false, caps: false, segments: 32 } as any)
  const box = boxOf(sq), grid: Grid = [4, 4, 4], rest = restPoints(box, grid)
  const same = applyLattice(sq, box, grid, rest)
  const dev = Math.max(...sq.v.map((p, i) => Math.hypot(p[0] - same.v[i][0], p[1] - same.v[i][1], p[2] - same.v[i][2])))
  ok(dev < 2e-4, `an untouched grid leaves the mesh as it was (largest change ${(dev * 1000).toFixed(2)} mm)`)
  const top = pointIndex(grid, 3, 3, 3)
  const pts = moveControlPoints(rest, rest, box, [top], [0.1, 0, 0], 0)
  const moved = applyLattice(sq, box, grid, pts)
  const shift = (i: number) => Math.hypot(moved.v[i][0] - sq.v[i][0], moved.v[i][1] - sq.v[i][1], moved.v[i][2] - sq.v[i][2])
  const far = sq.v.reduce((b, p, i) => (p[0] + p[1] < sq.v[b][0] + sq.v[b][1] ? i : b), 0), nearI = sq.v.reduce((b, p, i) => (p[0] + p[1] + p[2] > sq.v[b][0] + sq.v[b][1] + sq.v[b][2] ? i : b), 0)
  ok(shift(nearI) > 0.01 && shift(far) < shift(nearI) * 0.2, `moving one corner point bends the near side most (${(shift(nearI) * 100).toFixed(1)} cm near, ${(shift(far) * 100).toFixed(1)} cm far)`)
  const mir = moveControlPoints(rest, rest, box, [top], [0.1, 0.05, 0], 0, 0)
  const mi = mirrorIndex(rest, box, top, 0)
  ok(mi >= 0 && Math.abs(mir[mi][0] - rest[mi][0] + 0.1) < 1e-9 && Math.abs(mir[mi][1] - rest[mi][1] - 0.05) < 1e-9, 'mirror moves the opposite point the other way across x')
  const soft = moveControlPoints(rest, rest, box, [top], [0, 0.1, 0], 0.5)
  ok(soft.filter((p, i) => Math.abs(p[1] - rest[i][1]) > 1e-9).length > 1, 'a soft move pulls neighboring points along')
}
if (failed) { console.error(`\n${failed} check(s) failed`); process.exit(1) }
console.log('\nAll fix checks passed')
