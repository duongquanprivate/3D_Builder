/**
 * Seams and piping on a part: store-level functions shared by the panel and the agent. The geometry lives in modelDetail.ts.
 * A seam presses a groove into the part itself; piping is a new part (a cord) laid along an edge.
 */
import * as THREE from 'three'
import { addMeshPart, convertToMesh, editMesh, resolveSelection, useStudio, type MPart } from './modelStudio'
import { ensureSlot } from './modelZones'
import { edgeChains, faceBorderEdges, grooveAlong, pipingMesh, planeSection, refineToRegion, rimChains, smoothChain, type Chain, type V3 } from './modelDetail'
import { regionFromSpec, selectFaces } from './modelMesh'
import { facesBySide, hasSides, type SideName } from './modelFaces'
import type { ResolvedStyle } from '../shared/schema'
const S = () => useStudio.getState()
/**
 * Where the line runs. One of:
 *  path       points in the part's own space (pulled onto the surface);
 *  selection  a stored selection: edges, or faces (the line follows their border);
 *  region     the border of a region (box, sphere or plane, like model_select): exact, the surface is split finer along it;
 *  cutPlane   where a plane cuts the surface: a straight, exact cut line;
 *  rim        the rim of a shell, or the open edge of a surface.
 */
export interface LineSource {
  path?: V3[]; closed?: boolean; selection?: string; rim?: 'outer' | 'inner' | 'middle'
  region?: { by: 'box' | 'sphere' | 'plane'; spec: unknown }
  cutPlane?: { point: V3; normal: V3 }
}
type Mesh = NonNullable<MPart['mesh']>
function meshOf(id: string): { part: MPart; mesh: Mesh } {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) throw new Error(`No part ${id}`)
  if (p.locked) throw new Error(`${p.name} is locked. Unlock it first.`)
  const part = p.shape === 'mesh' ? p : convertToMesh(id)
  if (!part?.mesh) throw new Error('Could not make a mesh of that part')
  return { part, mesh: part.mesh }
}
const skin = (mesh: Mesh, side?: SideName) => {
  if (!side) return undefined
  if (!hasSides(mesh)) throw new Error('This part has no inner and outer skin yet. Make a shell first (model_shell), or leave side out.')
  return facesBySide(mesh, side)
}
interface Found {
  /** The mesh the lines belong to (finer than the part's when a region border was refined). */
  mesh: Mesh
  chains: Chain[]
  /** Pull the points back onto the surface (smoothed lines drift off it). */
  snap: boolean
  /** Round off the steps of a border that follows faces. */
  smooth: boolean
  from: string
}
function chainsOf(part: MPart, mesh: Mesh, src: LineSource, side: SideName | undefined, width: number): Found {
  const within = (m: Mesh) => skin(m, side)
  if (src.path) {
    const pts = src.path.filter((q) => Array.isArray(q) && q.length === 3 && q.every((n) => Number.isFinite(n)))
    if (pts.length < 2) throw new Error('path needs at least 2 points [x, y, z] in the part\'s own space')
    return { mesh, chains: [{ pts, verts: [], closed: !!src.closed }], snap: true, smooth: false, from: 'path' }
  }
  if (src.cutPlane) {
    const chains = planeSection(mesh, src.cutPlane.point, src.cutPlane.normal, within(mesh))
    if (!chains.length) throw new Error('The plane does not cut the surface (or the skin you chose): move it through the part')
    return { mesh, chains, snap: false, smooth: false, from: 'cut plane' }
  }
  if (src.region) {
    const { by, spec } = src.region
    const region = regionFromSpec(by, spec)
    const r = refineToRegion(mesh, (m) => selectFaces(m, region), within(mesh), width)
    if (!r.faces.length) throw new Error('The region contains no faces of this part: check the numbers (model_get gives the part bounds)')
    const ids = faceBorderEdges(r.mesh, r.faces, within(r.mesh))
    if (!ids.length) throw new Error('The region covers the whole surface (or the skin you chose), so it has no border to follow')
    return { mesh: r.mesh, chains: edgeChains(r.mesh, ids), snap: true, smooth: true, from: 'region border' }
  }
  if (src.rim) return { mesh, chains: rimChains(mesh, src.rim), snap: false, smooth: false, from: `${src.rim} rim` }
  // A stored selection, or the one on screen.
  const r = resolveSelection(src.selection)
  if (r.part.id !== part.id) throw new Error('That selection belongs to another part')
  if (r.kind === 'vertex') throw new Error('Select edges (model_select kind "edge") or faces (the line runs along their border), not points')
  const ids = r.kind === 'edge' ? r.items : faceBorderEdges(mesh, r.items, within(mesh))
  if (!ids.length) throw new Error(r.kind === 'face' ? 'The selected faces have no border to follow (they cover the whole surface, or the side you chose)' : 'The selection has no edges')
  return { mesh, chains: edgeChains(mesh, ids), snap: false, smooth: r.kind === 'face', from: r.kind === 'edge' ? 'edges' : 'face border' }
}
/** Presses a small groove along a line on the part. slot gives the groove its own (darker) material. */
export function seamPart(id: string, o: LineSource & { width: number; depth: number; side?: SideName; slot?: string; style?: Partial<ResolvedStyle> }) {
  const { part, mesh } = meshOf(id)
  skin(mesh, o.side)
  const f = chainsOf(part, mesh, o, o.side, o.width)
  const slot = o.slot ? ensureSlot(o.slot, { color: '#241c17', material: 'fabric', roughness: 1, ...(o.style ?? {}) }) : undefined
  // The border of a block of faces steps along their edges; sew it as a smooth curve, pulled back onto the surface.
  const lines = f.chains.map((c) => ({ pts: f.smooth ? smoothChain(c.pts, c.closed, 3) : c.pts, closed: c.closed }))
  const r = grooveAlong(f.mesh, lines, { width: o.width, depth: o.depth, faces: skin(f.mesh, o.side), slot, snap: f.snap || f.smooth })
  editMesh(id, () => r.mesh, '')
  const now = S().doc.parts.find((x) => x.id === id)!.mesh!
  return { part: part.name, from: f.from, lines: f.chains.length, faces: now.f.length, split_faces: r.refined, pressed_points: r.moved, ...(slot ? { thread_slot: slot, thread_faces: r.grooveFaces } : {}), note: 'Older selections of this part are out of date.' }
}
/** Lays a thin cord along a line as a new part (same material as the part unless told). */
export function pipingPart(id: string, o: LineSource & { radius: number; offset?: number; side?: SideName; slot?: string; style?: Partial<ResolvedStyle>; name?: string; segments?: number }) {
  const { part, mesh } = meshOf(id)
  skin(mesh, o.side)
  const f = chainsOf(part, mesh, o, o.side, Math.max(0.004, o.radius * 2))
  const cord = pipingMesh(f.mesh, f.chains, { radius: o.radius, offset: o.offset, segments: o.segments, faces: skin(f.mesh, o.side) })
  // The cord was made in the part's own space; the model is in model space.
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...part.position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler((part.rotation[0] * Math.PI) / 180, (part.rotation[1] * Math.PI) / 180, (part.rotation[2] * Math.PI) / 180, 'XYZ')),
    new THREE.Vector3(...part.scale),
  )
  const p = new THREE.Vector3()
  const v = cord.v.map((q) => { p.set(...q).applyMatrix4(m); return [Math.round(p.x * 10000) / 10000, Math.round(p.y * 10000) / 10000, Math.round(p.z * 10000) / 10000] as V3 })
  const flip = part.scale[0] * part.scale[1] * part.scale[2] < 0
  const out = { ...cord, v, f: flip ? cord.f.map((x) => [...x].reverse()) : cord.f }
  const doc = S().doc
  const slot = ensureSlot(o.slot ?? 'Piping', o.slot && doc.materials[o.slot] ? undefined : { ...(doc.materials[part.material] ?? {}), ...(o.style ?? {}) })
  const piece = addMeshPart(o.name ?? 'Piping', out, { material: slot })
  const length = f.chains.reduce((n, c) => n + c.pts.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - c.pts[i - 1][0], q[1] - c.pts[i - 1][1], q[2] - c.pts[i - 1][2]) : s), 0), 0)
  return { id: piece.id, name: piece.name, from: f.from, lines: f.chains.length, length_m: Math.round(length * 100) / 100, faces: out.f.length, slot, note: 'A new part in model space. Change its look with model_material (slot), or move it with model_update_part.' }
}
// Dev-only handle for automated UI checks.
if (import.meta.env.DEV) (window as any).__trim = { seamPart, pipingPart }
