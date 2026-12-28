/**
 * Material zones of a part: give some faces (the inner or outer skin of a shell, a selection) their own material slot.
 * Store-level functions shared by the panel and the agent; the pure parts live in modelFaces.ts.
 */
import { addSlot, convertToMesh, resolveSelection, updatePart, useStudio, type MPart } from './modelStudio'
import type { ResolvedStyle } from '../shared/schema'
import { assignSlot, facesBySide, hasSides, hasZones, sideCounts, zoneSummary, type SideName } from './modelFaces'
import { detectSkins } from './modelSkins'
const S = () => useStudio.getState()
const partOf = (id: string): MPart => {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) throw new Error(`No part ${id}`)
  if (p.locked) throw new Error(`${p.name} is locked. Unlock it first.`)
  return p
}
/** A slot by name: the existing one, or a new one (with the given look). */
export function ensureSlot(name: string, style?: Partial<ResolvedStyle>): string {
  const clean = name.replace(/[^\w .-]/g, '').trim().slice(0, 30)
  if (!clean) throw new Error('slot needs a name')
  return S().doc.materials[clean] ? clean : addSlot(clean, style)
}
/** What a part has: its sides (shell skins) and zones (faces with their own slot). */
export function zoneInfo(p: MPart) {
  const m = p.mesh
  return {
    sides: m && hasSides(m) ? sideCounts(m) : null,
    zones: m && hasZones(m) ? zoneSummary(m, p.material) : [],
    faces: m?.f.length ?? 0,
  }
}
/** Gives these faces the slot. A name that does not exist yet becomes a new slot. slot '' puts them back on the part's own slot. */
export function assignFaces(partId: string, faces: number[], slot: string, style?: Partial<ResolvedStyle>) {
  const p = partOf(partId)
  const part = p.shape === 'mesh' ? p : convertToMesh(partId)
  if (!part?.mesh) throw new Error('Could not make a mesh of that part')
  const list = [...new Set(faces)].filter((f) => f >= 0 && f < part.mesh!.f.length)
  if (!list.length) throw new Error('No faces to give a material: select faces first (or choose a side)')
  const name = slot ? ensureSlot(slot, style) : ''
  updatePart(partId, { mesh: assignSlot(part.mesh, list, name) })
  const now = S().doc.parts.find((x) => x.id === partId)!
  return { part: now.name, faces: list.length, slot: name || now.material, zones: zoneInfo(now).zones }
}
/** Gives the faces of a stored selection (kind face) the slot. */
export function assignSelection(selectionId: string | undefined, slot: string, style?: Partial<ResolvedStyle>) {
  const r = resolveSelection(selectionId)
  if (r.kind !== 'face') throw new Error('Select faces (model_select kind "face", or by "side") to give them a material')
  return assignFaces(r.part.id, r.items, slot, style)
}
/**
 * Finds the inner and outer skin of a mesh that was not made with Shell (imported, a boolean result, a hollow built by hand):
 * faces that look opposite ways across a thin wall are a pair, and the one with open space in front is the outside.
 */
export function detectSides(partId: string) {
  const p = partOf(partId)
  const part = p.shape === 'mesh' ? p : convertToMesh(partId)
  if (!part?.mesh) throw new Error('Could not make a mesh of that part')
  const found = detectSkins(part.mesh)
  if (!found) throw new Error('No inner and outer skin found: this part is one surface or a solid without a hollow. Make a shell first (model_shell).')
  updatePart(partId, { mesh: { ...part.mesh, side: found.side } })
  return { outer: found.outer, inner: found.inner, rim: found.rim }
}
/** The inner, outer or rim skin of a shell gets the slot (the skins are looked for when the part has none yet). */
export function assignSide(partId: string, side: SideName, slot: string, style?: Partial<ResolvedStyle>) {
  let p = partOf(partId)
  if (!p.mesh || !hasSides(p.mesh)) { detectSides(partId); p = partOf(partId) }
  return assignFaces(partId, facesBySide(p.mesh!, side), slot, style)
}
/**
 * A band along the rim: the faces of one skin that lie within `width` meters (straight line) of the thin wall around the opening.
 * The fabric that wraps over the edge and down the outside, for example.
 */
export function assignBand(partId: string, side: SideName, width: number, slot: string, style?: Partial<ResolvedStyle>) {
  let p = partOf(partId)
  if (!p.mesh || !hasSides(p.mesh)) { detectSides(partId); p = partOf(partId) }
  const m = p.mesh!
  const rim = facesBySide(m, 'rim')
  if (!rim.length) throw new Error('This part has no rim wall (an edge around an opening). Make it with model_shell first.')
  const cen = (f: number[]) => { const c = [0, 0, 0]; for (const i of f) { c[0] += m.v[i][0]; c[1] += m.v[i][1]; c[2] += m.v[i][2] } return c.map((x) => x / f.length) }
  const rc = rim.map((i) => cen(m.f[i]))
  // Grid of the rim points, so every face looks only at the cells near it.
  const cell = Math.max(width, 0.01), key = (x: number, y: number, z: number) => `${Math.floor(x / cell)}_${Math.floor(y / cell)}_${Math.floor(z / cell)}`
  const grid = new Map<string, number[][]>()
  for (const c of rc) { const k = key(c[0], c[1], c[2]); (grid.get(k) ?? grid.set(k, []).get(k)!).push(c) }
  const w2 = width * width
  const near = (c: number[]) => {
    const gx = Math.floor(c[0] / cell), gy = Math.floor(c[1] / cell), gz = Math.floor(c[2] / cell)
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const q of grid.get(`${gx + dx}_${gy + dy}_${gz + dz}`) ?? []) if ((q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2 + (q[2] - c[2]) ** 2 <= w2) return true
    }
    return false
  }
  const faces = facesBySide(m, side).filter((i) => near(cen(m.f[i])))
  if (!faces.length) throw new Error('No faces within that distance of the rim. Try a wider band.')
  return assignFaces(partId, faces, slot, style)
}
/** Back to one material for the whole part (all zones, or just those of one slot). */
export function clearZones(partId: string, slot?: string) {
  const p = partOf(partId)
  if (!p.mesh || !hasZones(p.mesh)) return { cleared: 0 }
  const faces = p.mesh.slot!.flatMap((s, i) => (s && (!slot || s === slot) ? [i] : []))
  updatePart(partId, { mesh: assignSlot(p.mesh, faces, '') })
  return { cleared: faces.length }
}

// Dev-only handle for automated UI checks.
if (import.meta.env.DEV) (window as any).__zones = { assignBand, assignFaces, assignSelection, assignSide, clearZones, zoneInfo, detectSides }
