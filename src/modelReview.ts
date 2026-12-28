/**
 * model_review: looks at the open model the way a modeler checking someone's work would, and says what to fix and with which tool.
 * It never changes the model. Every finding names the part, the measured number and the tool call that fixes it.
 */
import * as THREE from 'three'
import { isSolid, partGeometry, partObject, useStudio, type MPart } from './modelStudio'

export interface Finding { part?: string; name?: string; issue: string; fix: string }
const cm = (n: number) => Math.round(n * 1000) / 10
const FLAT = new Set(['box', 'plane', 'wedge'])

/** Triangle count and the typical edge length (m) of a part, in world scale. */
function density(p: MPart) {
  const g = partGeometry(p)
  const pos = g.getAttribute('position')
  const idx = g.index
  const tris = (idx ? idx.count : pos.count) / 3
  const m = new THREE.Matrix4().compose(new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(...p.scale))
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  const at = (v: THREE.Vector3, i: number) => v.fromBufferAttribute(pos, i).applyMatrix4(m)
  let area = 0
  const step = Math.max(1, Math.floor(tris / 4000))
  let n = 0
  for (let t = 0; t < tris; t += step) {
    const i0 = idx ? idx.getX(t * 3) : t * 3, i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
    area += new THREE.Triangle(at(a, i0), at(b, i1), at(c, i2)).getArea()
    n++
  }
  const mean = n ? area / n : 0
  return { tris, edge: Math.sqrt((4 * mean) / Math.sqrt(3)) }
}

export function reviewModel(targetCm?: (number | null)[] | null) {
  const doc = useStudio.getState().doc
  const parts = doc.parts.filter(isSolid)
  const fixes: Finding[] = []
  const notes: Finding[] = []
  if (!parts.length) return { verdict: 'empty', fixes: [{ issue: 'The model has no parts.', fix: 'Call model_guide topic "quality", then build the main form first.' }] }
  const boxes = parts.map((p) => ({ p, b: new THREE.Box3().setFromObject(partObject(p)) }))
  const all = new THREE.Box3()
  boxes.forEach((x) => all.union(x.b))
  const size = all.getSize(new THREE.Vector3())

  // 1. Size against the drawing.
  if (targetCm) {
    const axes = ['width', 'height', 'depth'] as const
    const have = [size.x, size.y, size.z].map((v) => cm(v))
    targetCm.forEach((t, i) => {
      if (t == null) return
      const d = Math.round((have[i] - t) * 10) / 10
      if (Math.abs(d) > 1) fixes.push({ issue: `${axes[i]} is ${have[i]} cm, the drawing says ${t} cm (${d > 0 ? '+' : ''}${d} cm).`, fix: `Change the shapes that set the ${axes[i]} (model_update_part or model_edit_loft_section), not model_fit_to_size: scaling everything hides the real mistake.` })
    })
  }
  // 2. Floor.
  if (Math.abs(all.min.y) > 0.005) fixes.push({ issue: `The lowest point is at y = ${cm(all.min.y)} cm, not on the floor.`, fix: 'model_drop_to_floor {} (keeps the parts together).' })
  // 3. Float: a part that touches nothing.
  if (parts.length > 1) for (const { p, b } of boxes) {
    let best = Infinity
    for (const o of boxes) {
      if (o.p === p) continue
      const gx = Math.max(0, b.min.x - o.b.max.x, o.b.min.x - b.max.x), gy = Math.max(0, b.min.y - o.b.max.y, o.b.min.y - b.max.y), gz = Math.max(0, b.min.z - o.b.max.z, o.b.min.z - b.max.z)
      best = Math.min(best, Math.hypot(gx, gy, gz))
    }
    if (best > 0.005) fixes.push({ part: p.id, name: p.name, issue: `"${p.name}" floats ${cm(best)} cm away from every other part.`, fix: 'Move it until it touches or overlaps a little (model_snap, model_align, or model_update_part position).' })
  }
  // 4. Points and edges.
  let totalTris = 0
  for (const { p, b } of boxes) {
    const d = density(p)
    totalTris += d.tris
    const big = b.getSize(new THREE.Vector3()).length()
    if (p.shape === 'box' && !(p.params.bevel > 0.001) && Math.min(...b.getSize(new THREE.Vector3()).toArray()) > 0.015)
      fixes.push({ part: p.id, name: p.name, issue: `"${p.name}" is a box with sharp edges.`, fix: 'Round it: model_update_part params {bevel: 0.004 to 0.01}, or model_bevel for a mesh. Real objects never have knife edges.' })
    else if (!FLAT.has(p.shape) && big > 0.15 && d.edge > 0.03)
      fixes.push({ part: p.id, name: p.name, issue: `"${p.name}" is coarse: about ${cm(d.edge)} cm between points (${Math.round(d.tris)} triangles) on a part ${cm(big)} cm across. Curves will look faceted.`, fix: 'More points where it curves: model_subdivide {level 1}, model_loop_cut, or model_edit_mesh refine. For a loft set segments 64 or more. Aim for 1 to 1.5 cm between points on visible curves.' })
    else if (!FLAT.has(p.shape) && d.edge < 0.002 && d.tris > 60000)
      notes.push({ part: p.id, name: p.name, issue: `"${p.name}" has ${Math.round(d.tris)} triangles, about ${cm(d.edge)} cm apart. Heavier than it needs to be.`, fix: 'Not a mistake, but the scene gets slow. Fewer points on flat and straight areas.' })
  }
  if (totalTris > 250000) fixes.push({ issue: `The model has ${Math.round(totalTris)} triangles in total, too heavy for a scene.`, fix: 'Keep dense points only on curved visible surfaces; 20,000 to 60,000 triangles is enough for a chair.' })
  // 5. Materials.
  const slots = new Set(parts.map((p) => p.material))
  const onlyDefault = slots.size === 1 && slots.has('Main') && doc.materials.Main?.color === '#d9d2c6'
  if (parts.length > 1 && onlyDefault) fixes.push({ issue: 'Every part still uses the default grey "Main" material.', fix: 'One material per real material: model_material for the fabric or wood, a second slot for the metal legs, model_assign_material to move parts into it.' })
  else if (parts.length > 1 && slots.size === 1) notes.push({ issue: 'All parts share one material.', fix: 'Correct if the object really is one material. If it has legs, trim, glass or fabric, give each its own slot.' })
  // 6. Names.
  const generic = parts.filter((p) => /^(Box|Cylinder|Sphere|Cone|Ring|Tube|Wedge|Plane|Shape|Loft|Sweep)( \d+)?$/i.test(p.name))
  if (parts.length > 3 && generic.length > parts.length / 2) notes.push({ issue: `${generic.length} of ${parts.length} parts still have their default names.`, fix: 'Name them for what they are (Seat, Shell, Leg front left): the agent and the user find them faster. model_update_part {name}.' })
  // 7. Library data.
  const missing = [!doc.collection && 'collection', !doc.category && 'category', !doc.spaces.length && 'spaces'].filter(Boolean)
  if (missing.length) notes.push({ issue: `Not ready to save: ${missing.join(', ')} not set.`, fix: 'model_open or model_save with collection, category and spaces (model_collections lists the allowed values).' })
  const verdict = fixes.length ? 'needs work' : 'looks good'
  return {
    verdict,
    size_cm: [cm(size.x), cm(size.y), cm(size.z)],
    triangles: Math.round(totalTris),
    fixes,
    notes,
    next: fixes.length
      ? 'Fix the first items (they are ordered by importance), then call model_review again. Also compare against the picture with model_capture + model_compare: this review cannot see whether the shape matches.'
      : 'Nothing structural left. Compare side, front and top against the picture (model_capture, model_compare) and fix the largest difference.',
  }
}
