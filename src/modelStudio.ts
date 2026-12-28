/**
 * Model mode: build a custom object from shapes, then save it to the shared Library.
 *
 * Basic mode: primitives (box, cylinder, sphere, cone, torus, tube, wedge, plane), extruded outlines,
 * lathed profiles, transforms and material slots. Advanced mode: editable polygon meshes (move
 * vertices, extrude or inset faces) and booleans (union, subtract, intersect).
 * Everything here is plain functions on one store, so the UI and the agent share the same operations.
 */
import * as THREE from 'three'
import { create } from 'zustand'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { useStore } from './store'
import { partsForItem, itemSlots, partStyle } from './catalog'
import { getObject, placeObject, useCollections, useObjects } from './objects'
import { makeMaterial, partGeometry as catalogGeometry, styleValues } from './materials'
import type { Item, ResolvedStyle, Vec3 } from '../shared/schema'
import { cushionMesh, fitInsidePlan, fitTransform, inflate as inflateMesh, type CushionSpec, type FitInsideOptions } from './modelMesh'
import { boundaryLoops, fitRimToCurve, legEnds, rayHits, loftSections, pickLoops, solidifyEx, type LoftSection, loopCut, splitFaces, bakeTransform, bevelMesh, bend as bendMesh, bounds as meshBounds, combineSelection, deleteFaces, mirrorMerge, selectionEdges, solidify as solidifyMesh, stretchAxis, taper as taperMesh, twist as twistMesh, mirrorMesh, moveSelection, relax, resizeSelection, selectElements, selectionVertices, sharpEdges, meshEdges, subdivide as subdivideMesh, type Falloff, type Region, type SelKind } from './modelMesh'
import { csg, cutByPlane, cutByProfile, type Placed } from './modelCsg'
import { applyUV, geometryToPoly, meterUVs, newell, polyToGeometry, type UVSettings } from './modelGeo'
import { detectSkins } from './modelSkins'
import { SIDE_CODE, carryTags, faceSlotNames, facesBySide, facesBySlot, hasSides, hasZones, padTags, partSlots, replaceSlot, sideCounts, splitByZone, zoneMaterials, zoneSummary, type SideName } from './modelFaces'
import { maskFromReference, maskFromWhite, projectMask, scoreMasks, diffRgba, type Score } from './modelCompare'
import { MAX_IMPORT_TRIANGLES, parseGlb, parseObj, placeImported, type ImportedMesh } from './modelIO'
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js'
export { geometryToPoly, polyToGeometry }
export type { UVSettings }

// ---------- Types ----------
export type Shape = 'box' | 'cylinder' | 'sphere' | 'cone' | 'torus' | 'tube' | 'wedge' | 'plane' | 'extrude' | 'lathe' | 'mesh'
/** Polygon mesh: vertices and faces (loops of vertex indices, counter-clockwise seen from outside). */
export interface PolyMesh {
  v: [number, number, number][]
  f: number[][]
  smooth?: boolean
  /** Per face: 'o' outer skin, 'i' inner skin, 'r' rim wall of a shell (see modelFaces.ts). Same length as f, or ignored. */
  side?: ('o' | 'i' | 'r' | '')[]
  /** Per face: material slot of a zone ('' = the part's own slot). Same length as f, or ignored. */
  slot?: string[]
}
export interface LoftDef { sections: LoftSection[]; opts: { segments?: number; closed?: boolean; smooth?: boolean; caps?: boolean; open?: boolean } }
export interface MPart {
  id: string
  name: string
  shape: Shape
  params: Record<string, number>
  /** Outline for extrude (x, z on the floor or x, y on the front plane) or profile for lathe (radius, y). */
  points?: [number, number][]
  mesh?: PolyMesh
  position: Vec3
  /** Degrees, XYZ. */
  rotation: Vec3
  scale: Vec3
  /** Material slot name. */
  material: string
  hidden?: boolean
  /** Locked parts cannot be moved, edited or deleted (and are not picked in the viewport) until unlocked. */
  locked?: boolean
  /** Name of the group this part belongs to (hide, show, lock and select a group together). */
  group?: string
  /** An imported model shown as a guide: not exported, not measured, not saved. */
  reference?: boolean
  /** How a lofted part was made, so single sections can be changed later (dropped when the mesh is edited some other way). */
  loft?: LoftDef
  /** How the material's texture lies on the part (grain direction, mapping, rotation). */
  uv?: UVSettings
}
export interface ModelDoc {
  /** Library id when editing a saved object. */
  id?: string
  name: string
  /** Collection the object is saved into. Must be chosen before saving. */
  collection: string
  /** Product type. Must be chosen before saving. */
  category: string
  /** Rooms the object suits. At least one before saving. */
  spaces: string[]
  parts: MPart[]
  materials: Record<string, ResolvedStyle>
}

interface ParamSpec { key: string; label: string; min: number; max: number; step: number; def: number; unit?: 'm' | '°' | '' }
const M = (key: string, label: string, def: number, min = 0.005, max = 10, step = 0.005): ParamSpec => ({ key, label, def, min, max, step, unit: 'm' })
const N = (key: string, label: string, def: number, min: number, max: number): ParamSpec => ({ key, label, def, min, max, step: 1, unit: '' })
export const SHAPES: Record<Exclude<Shape, 'mesh'>, { label: string; params: ParamSpec[]; hint: string }> = {
  box: { label: 'Box', hint: 'Panels, tops, cushions, legs', params: [M('w', 'Width', 0.6), M('h', 'Height', 0.4), M('d', 'Depth', 0.4), M('bevel', 'Rounded edges', 0, 0, 0.2)] },
  cylinder: { label: 'Cylinder', hint: 'Legs, poles, round tops', params: [M('rTop', 'Top radius', 0.2, 0), M('rBottom', 'Bottom radius', 0.2, 0), M('h', 'Height', 0.5), N('segments', 'Smoothness', 32, 3, 96)] },
  sphere: { label: 'Sphere', hint: 'Knobs, lamp shades, decor', params: [M('r', 'Radius', 0.25), N('segments', 'Smoothness', 32, 6, 96)] },
  cone: { label: 'Cone', hint: 'Lamp shades, feet', params: [M('r', 'Radius', 0.25), M('h', 'Height', 0.5), N('segments', 'Smoothness', 32, 3, 96)] },
  torus: { label: 'Ring', hint: 'Handles, rims, rings', params: [M('R', 'Ring radius', 0.3), M('tube', 'Thickness', 0.05), N('segments', 'Smoothness', 32, 6, 96)] },
  tube: { label: 'Tube', hint: 'Pipes, hollow shades, pots', params: [M('r', 'Radius', 0.2), M('thickness', 'Wall', 0.02, 0.002, 1), M('h', 'Height', 0.5), N('segments', 'Smoothness', 32, 3, 96)] },
  wedge: { label: 'Wedge', hint: 'Slopes, backrests, ramps', params: [M('w', 'Width', 0.6), M('h', 'Height', 0.4), M('d', 'Depth', 0.4)] },
  plane: { label: 'Plane', hint: 'Thin sheets, glass panes', params: [M('w', 'Width', 1), M('d', 'Depth', 1)] },
  extrude: { label: 'Extruded shape', hint: 'Draw an outline, give it thickness', params: [M('depth', 'Thickness', 0.05, 0.002), M('bevel', 'Rounded edges', 0, 0, 0.1)] },
  lathe: { label: 'Turned shape', hint: 'Draw half a profile, spin it: vases, legs, lamps', params: [N('segments', 'Smoothness', 48, 6, 128)] },
}
export const SHAPE_ORDER: Exclude<Shape, 'mesh' | 'extrude' | 'lathe'>[] = ['box', 'cylinder', 'sphere', 'cone', 'torus', 'tube', 'wedge', 'plane']

export const DEFAULT_MATERIALS: Record<string, ResolvedStyle> = {
  Main: { color: '#d9d2c6', material: 'matte' },
}

/** Handle the agent uses to look at the model (set by the Model mode canvas). */
/** Light settings for one picture. Every field is optional; missing ones keep the editor's own value. */
export interface CaptureLight {
  /** Strength of the main (sun) light. 0 turns it off. Editor default 1.5. */
  sun?: number
  /** Strength of the fill light. Editor default 0.2. */
  ambient?: number
  /** Strength of the room reflections that tint every surface. Editor default 0.75. */
  environment?: number
  /** Cast shadows from the sun onto the floor. Editor default true. */
  shadows?: boolean
  /** Background color, e.g. "#ffffff". Editor default "#2a2e35". */
  background?: string
}
/** Named light setups for model_capture. */
export const LIGHT_PRESETS: Record<string, CaptureLight> = {
  default: {},
  /** No direction, no shadow: colors read close to the real material color. */
  flat: { sun: 0, ambient: 1.2, environment: 0.35, shadows: false, background: '#ffffff' },
  /** One strong sun with soft fill and a visible shadow. */
  daylight: { sun: 2.6, ambient: 0.35, environment: 0.3, shadows: true, background: '#e9edf2' },
  /** Even light all around with a soft shadow, close to a product photo. */
  studio: { sun: 1.0, ambient: 0.5, environment: 1.0, shadows: true, background: '#f4f4f4' },
}
/** A camera placed by the caller, in meters. */
export interface CaptureCamera { position: Vec3; target: Vec3; fov: number }
export interface CaptureOpts {
  reference?: boolean; ortho?: boolean; grid?: boolean | number
  /** Own camera instead of a preset view (then `view` is ignored). */
  camera?: CaptureCamera
  light?: CaptureLight
  /** Draw only the parts, white on black (a silhouette to measure against a picture). */
  mask?: boolean
  /** With a reference view: remember where the reference picture (with this height/width) falls in the picture, in studioApi.lastRect. */
  refAspect?: number
}
export const studioApi = {
  /** reference: draw the reference image of that view behind the model in the picture. */
  capture: async (_view?: 'front' | 'side' | 'top' | 'iso', _opts?: CaptureOpts): Promise<string> => '',
  /** Puts the camera, the lights and the selection back after a picture that did not finish. Safe to call at any time. */
  abort: (): void => {},
  /** Where the reference picture fell in the last picture taken with refAspect (pixels of that picture). */
  lastRect: null as null | { x0: number; y0: number; x1: number; y1: number; w: number; h: number },
}

// ---------- Reference images (front, side, top) ----------
export type RefView = 'front' | 'side' | 'top'
export interface RefImage {
  url: string
  name: string
  /** Real-world width of the whole picture, in meters (its height follows the picture's proportions). */
  width: number
  /** Where the picture sits: front/side = [sideways, bottom edge height]; top = [x, z] of its center. */
  offset: [number, number]
  opacity: number
  /** Mirror left-right (a side drawing that faces the other way). */
  flip?: boolean
}

// ---------- Store ----------
export type EditMode = 'object' | 'vertex' | 'face'
interface StudioState {
  doc: ModelDoc
  past: ModelDoc[]
  future: ModelDoc[]
  selected: string[]
  mode: EditMode
  selVerts: number[]
  selFaces: number[]
  tool: 'select' | 'draw'
  drawKind: 'extrude' | 'lathe'
  drawPlane: 'floor' | 'front'
  draft: [number, number][]
  gizmo: 'translate' | 'rotate' | 'scale'
  advanced: boolean
  snap: boolean
  matEdit: string | null
  dirty: boolean
  /** Bumps to ask the canvas to frame the model. */
  frameNonce: number
  /** Camera request from the toolbar or the agent. */
  view: { name: 'front' | 'side' | 'top' | 'iso'; nonce: number } | null
  /** Reference pictures to model against; shown behind the model in the matching view. Not saved with the object. */
  refs: Partial<Record<RefView, RefImage>>
  /** Show a reference even though the camera is not in its view (set while capturing). */
  refForce: RefView | null
  /** Light settings used only while a picture is taken (null: the editor's own lights). */
  lightForce: CaptureLight | null
  /** Named selections made by the Select tool (or the agent): points, edges or faces of one part. */
  selections: Record<string, StoredSel>
  selCurrent: string | null
  /** Saved states of the parts and materials, to come back to. */
  checkpoints: Record<string, { doc: ModelDoc; at: number }>
  /** True while "Isolate" hides the other parts. */
  isolated: boolean
  /** Where the moving part snapped to another part (shown as a dot), and whether dragging snaps to other parts. */
  snapGuide: [number, number, number] | null
  snapParts: boolean
}
export interface StoredSel { part: string; kind: SelKind; items: number[]; /** vertex and face counts when made; the selection is stale after a topology change */ sig: string }
const LAST_COLLECTION = 'builder3d.lastCollection'
/** A new object starts in the collection used last; type and spaces are left empty so the user must choose them. */
const newDoc = (): ModelDoc => {
  const editable = useCollections.getState().list.filter((c) => c.editable)
  const last = localStorage.getItem(LAST_COLLECTION)
  const collection = editable.find((c) => c.id === last)?.id ?? (editable.length === 1 ? editable[0].id : '')
  return { name: 'New object', collection, category: '', spaces: [], parts: [], materials: { ...DEFAULT_MATERIALS } }
}
export const useStudio = create<StudioState>(() => ({
  doc: newDoc(), past: [], future: [], selected: [], mode: 'object', selVerts: [], selFaces: [],
  tool: 'select', drawKind: 'extrude', drawPlane: 'floor', draft: [], gizmo: 'translate',
  advanced: localStorage.getItem('builder3d.studioAdvanced') === '1', snap: true, matEdit: null, dirty: false, frameNonce: 0, view: null, refs: {}, refForce: null, lightForce: null, selections: {}, selCurrent: null, checkpoints: {}, isolated: false, snapGuide: null, snapParts: true,
}))
const S = () => useStudio.getState()
let batch: { pushed: boolean } | null = null
/** Everything one tool call changes becomes a single undo step. */
export async function inUndoStep<T>(fn: () => T | Promise<T>): Promise<T> {
  if (batch) return fn()
  batch = { pushed: false }
  try { return await fn() } finally { batch = null }
}
let lastKey = ''
let lastAt = 0
/** Changes the document with an undo step (rapid edits of the same field merge). */
export function commit(fn: (d: ModelDoc) => ModelDoc, key = '') {
  const now = Date.now()
  const merge = (batch?.pushed ?? false) || (key !== '' && key === lastKey && now - lastAt < 800)
  if (batch) batch.pushed = true
  lastKey = key
  lastAt = now
  const st = S()
  useStudio.setState({ doc: fn(st.doc), past: merge ? st.past : [...st.past.slice(-79), st.doc], future: [], dirty: true })
}
export function undo() {
  const st = S()
  if (!st.past.length) return
  useStudio.setState({ doc: st.past[st.past.length - 1], past: st.past.slice(0, -1), future: [st.doc, ...st.future], selVerts: [], selFaces: [] })
}
export function redo() {
  const st = S()
  if (!st.future.length) return
  useStudio.setState({ doc: st.future[0], future: st.future.slice(1), past: [...st.past, st.doc], selVerts: [], selFaces: [] })
}
export const setStudio = (patch: Partial<StudioState>) => useStudio.setState(patch)
export function setAdvanced(v: boolean) {
  localStorage.setItem('builder3d.studioAdvanced', v ? '1' : '0')
  useStudio.setState({ advanced: v, ...(v ? {} : { mode: 'object' as EditMode, selVerts: [], selFaces: [] }) })
}

/** Opens Model mode, empty or with a saved library object. */
/** Set by modelDraft when the model was brought back after a reload; model_open reports it once. */
export const draftState = { restored: false, at: 0, note: '' }
export async function openInModelMode(id?: string) {
  if (id) {
    draftState.restored = false
    const { meta, source } = await getObject(id)
    const doc: ModelDoc = source && Array.isArray(source.parts)
      ? { id: meta.id, name: meta.name, collection: meta.collection, category: meta.category, spaces: meta.spaces, parts: source.parts, materials: { ...DEFAULT_MATERIALS, ...(source.materials ?? {}) } }
      : { ...newDoc(), id: meta.id, name: meta.name, collection: meta.collection, category: meta.category, spaces: meta.spaces }
    useStudio.setState({ doc, past: [], future: [], selected: [], mode: 'object', selVerts: [], selFaces: [], draft: [], tool: 'select', dirty: false, frameNonce: Date.now(), selections: {}, selCurrent: null, checkpoints: {}, isolated: false })
  } else if ((!S().doc.parts.length || S().doc.id) && !draftState.restored) {
    useStudio.setState({ doc: newDoc(), past: [], future: [], selected: [], mode: 'object', selVerts: [], selFaces: [], draft: [], tool: 'select', dirty: false })
  }
  if (draftState.restored) draftState.note = `Brought back the draft you had before the page reloaded (${S().doc.parts.length} parts, saved ${new Date(draftState.at).toLocaleTimeString()}). Use model_open with new:true to start over.`
  draftState.restored = false
  useStore.getState().setModelMode(true)
}
/**
 * Opens a scene item in Model mode.
 * - A custom library object reopens its source. If its collection is read-only it opens as a new, unsaved copy.
 * - A built-in catalog item (sofa, chair...) is rebuilt from its parts with the item's size and colors, as a new unsaved object,
 *   so the collection, type and spaces are chosen on save. The scene item itself is not changed.
 */
export async function editItemInModelMode(item: Item) {
  if (item.customId) {
    await openInModelMode(item.customId)
    const col = useCollections.getState().list.find((c) => c.id === S().doc.collection)
    if (col && !col.editable) useStudio.setState({ doc: { ...S().doc, id: undefined, name: `${S().doc.name} copy`, collection: '', category: '', spaces: [] }, dirty: true })
    return
  }
  if (item.kind === 'model') throw new Error('This model has no editable source')
  const [w, h, d] = item.size
  const labels = new Map(itemSlots(item).map((x) => [x.slot as string, x.label]))
  const materials: Record<string, ResolvedStyle> = {}
  const slotOf = (role: string) => { const n = labels.get(role) ?? role; materials[n] ??= partStyle(item, role as any); return n }
  const doc: ModelDoc = { name: item.name || 'New object', collection: '', category: '', spaces: [], parts: [], materials }
  const last = localStorage.getItem(LAST_COLLECTION)
  const ed = useCollections.getState().list.filter((c) => c.editable)
  doc.collection = ed.find((c) => c.id === last)?.id ?? (ed.length === 1 ? ed[0].id : '')
  const deg = (r: number) => Math.round((r * 180 / Math.PI) * 1000) / 1000
  partsForItem(item).forEach((p, i) => {
    const base = { id: uid(), name: uniqueName(doc, `${labels.get(p.c) ?? p.c} ${i + 1}`), position: p.p.map(r4) as Vec3, rotation: (p.r ?? [0, 0, 0]).map(deg) as Vec3, material: slotOf(p.c) }
    if (p.t === 'box') doc.parts.push({ ...base, shape: 'box', params: { ...defaults('box'), w: p.s[0], h: p.s[1], d: p.s[2] }, scale: [1, 1, 1] })
    else if (p.t === 'cyl') doc.parts.push({ ...base, shape: 'cylinder', params: { ...defaults('cylinder'), rTop: p.s[0], rBottom: p.s[0], h: p.s[1] }, scale: [1, 1, p.s[2] / (p.s[0] || 1)] })
    else if (p.t === 'shell' || p.t === 'pad') {
      const g = catalogGeometry(p.t, p.s).clone()
      g.scale(...p.s)
      doc.parts.push({ ...base, shape: 'mesh', params: {}, mesh: geometryToPoly(g, true), scale: [1, 1, 1] })
    } else doc.parts.push({ ...base, shape: 'sphere', params: { ...defaults('sphere'), r: p.s[0] }, scale: [1, p.s[1] / (p.s[0] || 1), p.s[2] / (p.s[0] || 1)] })
  })
  draftState.restored = false
  useStudio.setState({ doc, past: [], future: [], selected: [], mode: 'object', selVerts: [], selFaces: [], draft: [], tool: 'select', dirty: true, frameNonce: Date.now(), selections: {}, selCurrent: null, checkpoints: {}, isolated: false })
  useStore.getState().setModelMode(true)
}
export function newModel() {
  draftState.restored = false
  useStudio.setState({ doc: newDoc(), past: [], future: [], selected: [], mode: 'object', selVerts: [], selFaces: [], draft: [], tool: 'select', dirty: false, matEdit: null, refs: {}, selections: {}, selCurrent: null, checkpoints: {}, isolated: false })
}
export function closeModelMode() {
  useStudio.setState({ tool: 'select', draft: [], matEdit: null })
  useStore.getState().setModelMode(false)
}

/** Sets, changes or (patch = null) removes a reference picture. */
export function setRefImage(view: RefView, patch: Partial<RefImage> | null) {
  const cur = S().refs[view]
  const refs = { ...S().refs }
  if (patch === null) delete refs[view]
  else {
    const next = { url: '', name: view, width: 1, offset: (view === 'top' ? [0, 0] : [0, 0]) as [number, number], opacity: 0.5, ...cur, ...patch }
    if (!next.url) return
    refs[view] = { ...next, width: Math.max(0.05, Math.min(20, next.width)), opacity: Math.max(0.05, Math.min(1, next.opacity)) }
  }
  useStudio.setState({ refs })
}

// ---------- Parts ----------
/** Parts that count: visible and not a reference guide. */
export const isSolid = (p: MPart) => !p.hidden && !p.reference
const uid = () => `p_${Math.random().toString(36).slice(2, 9)}`
const r4 = (n: number) => Math.round(n * 10000) / 10000
const defaults = (shape: Exclude<Shape, 'mesh'>) => Object.fromEntries(SHAPES[shape].params.map((p) => [p.key, p.def]))
const uniqueName = (doc: ModelDoc, base: string) => {
  const names = new Set(doc.parts.map((p) => p.name))
  if (!names.has(base)) return base
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`
}
/** Height of a part's shape (to stand it on the floor). */
function shapeHalfHeight(part: Pick<MPart, 'shape' | 'params' | 'points' | 'mesh'>) {
  const g = partGeometry(part as MPart)
  g.computeBoundingBox()
  return -g.boundingBox!.min.y
}

export interface AddPartOptions {
  name?: string
  params?: Record<string, number>
  points?: [number, number][]
  position?: Vec3
  rotation?: Vec3
  scale?: Vec3
  material?: string
  plane?: 'floor' | 'front'
}
export function addPart(shape: Exclude<Shape, 'mesh'>, o: AddPartOptions = {}) {
  const doc = S().doc
  const params = { ...defaults(shape), ...(o.params ?? {}), ...(shape === 'extrude' ? { plane: o.plane === 'front' ? 1 : (o.params?.plane ?? 0) } : {}) }
  const base: MPart = {
    id: uid(), name: o.name?.slice(0, 40) || uniqueName(doc, SHAPES[shape].label), shape, params,
    ...(o.points ? { points: o.points.map(([a, b]) => [r4(a), r4(b)] as [number, number]) } : {}),
    position: [0, 0, 0], rotation: o.rotation ?? [0, 0, 0], scale: o.scale ?? [1, 1, 1],
    material: o.material && doc.materials[o.material] ? o.material : (S().selected.length ? doc.parts.find((p) => p.id === S().selected[0])?.material : undefined) ?? Object.keys(doc.materials)[0] ?? 'Main',
  }
  // New parts stand on the floor at the center unless placed.
  base.position = o.position ?? [0, r4(shapeHalfHeight(base) * base.scale[1]), 0]
  commit((d) => ({ ...d, parts: [...d.parts, base] }))
  useStudio.setState({ selected: [base.id], mode: 'object', selVerts: [], selFaces: [] })
  return base
}
const FREE_KEYS = ['locked', 'hidden', 'group', 'name', 'material', 'reference', 'uv']
/** Names of the locked parts among ids (empty when all are free). */
export function lockedNames(ids: string[]) { return S().doc.parts.filter((p) => ids.includes(p.id) && p.locked).map((p) => p.name) }
export function updatePart(id: string, patch: Partial<MPart>, key?: string) {
  // An edit that rebuilt the faces (subdivide, cut, bevel...) keeps the inner/outer sides and material zones of the faces it came from.
  if (patch.mesh) { const old = S().doc.parts.find((p) => p.id === id)?.mesh; if (old && patch.mesh !== old) patch = { ...patch, mesh: carryTags(old, patch.mesh) } }
  // A mesh edited by any other tool no longer matches its loft sections.
  if ('mesh' in patch && !('loft' in patch)) patch = { ...patch, loft: undefined }
  // A locked part only takes changes that leave its shape and place alone (lock, hide, group, name, material, texture direction).
  if (S().doc.parts.find((p) => p.id === id)?.locked && Object.keys(patch).some((k) => !FREE_KEYS.includes(k))) return
  commit((d) => ({ ...d, parts: d.parts.map((p) => (p.id === id ? { ...p, ...patch, params: patch.params ? { ...p.params, ...patch.params } : p.params } : p)) }), key ?? `part:${id}:${Object.keys(patch).join(',')}`)
}
export function removeParts(ids: string[]) {
  const set = new Set(ids.filter((id) => !S().doc.parts.find((p) => p.id === id)?.locked))
  commit((d) => ({ ...d, parts: d.parts.filter((p) => !set.has(p.id)) }))
  useStudio.setState({ selected: S().selected.filter((x) => !set.has(x)), selVerts: [], selFaces: [] })
}
export function duplicateParts(ids: string[], offset: Vec3 = [0.1, 0, 0.1]) {
  const doc = S().doc
  const copies = doc.parts.filter((p) => ids.includes(p.id)).map((p) => ({
    ...structuredClone(p), id: uid(), name: uniqueName(doc, p.name.replace(/ \d+$/, '')),
    position: [r4(p.position[0] + offset[0]), r4(p.position[1] + offset[1]), r4(p.position[2] + offset[2])] as Vec3,
  }))
  commit((d) => ({ ...d, parts: [...d.parts, ...copies] }))
  useStudio.setState({ selected: copies.map((c) => c.id) })
  return copies
}
/** Primitives that look the same mirrored across their own axes; the others are baked into a mirrored mesh. */
const SYMMETRIC = new Set<Shape>(['box', 'cylinder', 'sphere', 'cone', 'torus', 'tube', 'plane', 'lathe'])
/** A mirrored copy of one part across the plane axis = about (model space). */
function mirrored(p: MPart, axis: 0 | 1 | 2, about: number, name: string): MPart {
  const q: MPart = { ...structuredClone(p), id: uid(), name }
  const A = (['x', 'y', 'z'] as const)[axis]
  if (SYMMETRIC.has(p.shape) && !(p.scale.some((n) => n < 0))) {
    q.position = [...p.position] as Vec3
    q.position[axis] = r4(2 * about - p.position[axis])
    const rot = [...p.rotation] as Vec3
    // Mirroring flips the rotation around the other two axes.
    for (let a = 0; a < 3; a++) if (a !== axis) rot[a] = -rot[a]
    q.rotation = rot
    return q
  }
  // Anything else (meshes, wedges, outlines): apply the transform, reflect the vertices, sit at the origin.
  const src = p.shape === 'mesh' && p.mesh ? p.mesh : geometryToPoly(partGeometry(p), SMOOTH_SHAPES.has(p.shape))
  q.shape = 'mesh'; q.params = {}; q.points = undefined
  q.mesh = mirrorMesh(bakeTransform(src, { position: p.position, rotation: p.rotation, scale: p.scale }), A, about)
  q.position = [0, 0, 0]; q.rotation = [0, 0, 0]; q.scale = [1, 1, 1]
  return q
}
/** What one mirrored copy may do differently from a plain mirror image. */
export interface CopyVariant {
  /** false: do not reflect the shape, only carry it across the plane (same lean as the original). Default true. */
  mirror?: boolean
  /** Extra turn in degrees (world axes, XYZ) applied after mirroring: a back leg that leans more than a front leg. */
  rotate?: Vec3
  /** What the turn pivots on: the top of the part (default, a leg stays on the shell), its center or bottom, or a world point. */
  pivot?: 'top' | 'center' | 'bottom' | Vec3
  /** Extra shift in meters (world). */
  offset?: Vec3
}
/** The copies mirrorParts makes for these axes, in order: ["x"] -> x; ["x","z"] -> x, z, xz. A key names the axes the copy was reflected across. */
export function mirrorKeys(axes: (0 | 1 | 2)[]): string[] {
  const L = [...new Set(axes)].sort().map((a) => (['x', 'y', 'z'] as const)[a])
  const keys: string[] = []
  for (let m = 1; m < 1 << L.length; m++) keys.push(L.filter((_, i) => m & (1 << i)).join(''))
  return keys.sort((a, b) => a.length - b.length || L.indexOf(a[0] as any) - L.indexOf(b[0] as any))
}
/** A copy carried across the plane axis = about without reflecting it (it keeps the lean of the original). */
function carried(p: MPart, axis: 0 | 1 | 2, about: number): MPart {
  const q: MPart = { ...structuredClone(p), id: uid() }
  const c = worldBoxOf(p).getCenter(new THREE.Vector3()).getComponent(axis)
  q.position = [...p.position] as Vec3
  q.position[axis] = r4(p.position[axis] + 2 * (about - c))
  return q
}
/** Turns a part by `deg` (world axes, XYZ order) around a world point; its position and rotation are updated, its shape is untouched. */
function turnAbout(p: MPart, pivot: Vec3, deg: Vec3) {
  const rad = (d: number) => (d * Math.PI) / 180
  const R = new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(deg[0]), rad(deg[1]), rad(deg[2]), 'XYZ'))
  const at = new THREE.Vector3(...pivot)
  const pos = new THREE.Vector3(...p.position).sub(at).applyQuaternion(R).add(at)
  const q = R.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(p.rotation[0]), rad(p.rotation[1]), rad(p.rotation[2]), 'XYZ')))
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ')
  p.position = [r4(pos.x), r4(pos.y), r4(pos.z)]
  p.rotation = [r4((e.x * 180) / Math.PI), r4((e.y * 180) / Math.PI), r4((e.z * 180) / Math.PI)]
}
/**
 * Mirrors parts across the model's center plane (as copies, like a pair of legs). `axes` can have several:
 * ["x", "z"] makes the left/right, front/back and diagonal copies of each part (4 legs from 1).
 * `variants` changes single copies by key ("x", "z", "xz"): not reflected, turned by their own angles, shifted.
 */
export function mirrorParts(ids: string[], axis: 0 | 1 | 2 | (0 | 1 | 2)[], about = 0, variants: Record<string, CopyVariant> = {}) {
  const doc = S().doc
  const axes = Array.isArray(axis) ? [...new Set(axis)] : [axis]
  const keys = mirrorKeys(axes)
  const bad = Object.keys(variants).filter((k) => !keys.includes(k))
  if (bad.length) throw new Error(`No copy "${bad.join('", "')}" here. The copies are: ${keys.join(', ')}`)
  const src = doc.parts.filter((p) => ids.includes(p.id))
  const names = new Set(doc.parts.map((p) => p.name))
  const out: MPart[] = []
  for (const p of src) {
    for (const key of keys) {
      const v = variants[key] ?? {}
      let q: MPart = p
      for (const ch of key) {
        const ax = ({ x: 0, y: 1, z: 2 } as const)[ch as 'x' | 'y' | 'z']
        q = v.mirror === false ? carried(q, ax, about) : mirrored(q, ax, about, q.name)
      }
      if (v.rotate?.some((n) => n)) {
        const box = worldBoxOf(q), c = box.getCenter(new THREE.Vector3())
        const pivot: Vec3 = Array.isArray(v.pivot) ? v.pivot : v.pivot === 'center' ? [c.x, c.y, c.z] : v.pivot === 'bottom' ? [c.x, box.min.y, c.z] : [c.x, box.max.y, c.z]
        turnAbout(q, pivot, v.rotate)
      }
      if (v.offset) q.position = [r4(q.position[0] + v.offset[0]), r4(q.position[1] + v.offset[1]), r4(q.position[2] + v.offset[2])]
      const base = `${p.name.replace(/ \d+$/, '')} mirrored`
      let n = base
      for (let k = 2; names.has(n); k++) n = `${base} ${k}`
      names.add(n)
      q.name = n
      out.push(q)
    }
  }
  commit((d) => ({ ...d, parts: [...d.parts, ...out] }))
  useStudio.setState({ selected: out.map((o) => o.id) })
  return out
}
/** Repeats parts `count` more times, each copy shifted by one more `offset` (a row of seats, slats, drawer fronts). */
export function arrayParts(ids: string[], count: number, offset: Vec3) {
  const doc = S().doc
  const src = doc.parts.filter((p) => ids.includes(p.id))
  const names = new Set(doc.parts.map((p) => p.name))
  const out: MPart[] = []
  for (let k = 1; k <= Math.min(40, Math.max(1, Math.round(count))); k++) {
    for (const p of src) {
      const base = p.name.replace(/ \d+$/, '')
      let n = base
      for (let i = 2; names.has(n); i++) n = `${base} ${i}`
      names.add(n)
      out.push({ ...structuredClone(p), id: uid(), name: n, position: [r4(p.position[0] + offset[0] * k), r4(p.position[1] + offset[1] * k), r4(p.position[2] + offset[2] * k)] as Vec3 })
    }
  }
  commit((d) => ({ ...d, parts: [...d.parts, ...out] }))
  useStudio.setState({ selected: out.map((o) => o.id) })
  return out
}
/** Places parts on the floor (their lowest point at y = 0). */
export function dropToFloor(ids: string[]) {
  const doc = S().doc
  commit((d) => ({
    ...d,
    parts: d.parts.map((p) => {
      if (!ids.includes(p.id)) return p
      const b = new THREE.Box3().setFromObject(partObject(p))
      return { ...p, position: [p.position[0], r4(p.position[1] - b.min.y), p.position[2]] as Vec3 }
    }),
  }))
  void doc
}

// ---------- Materials ----------
export function setSlotStyle(slot: string, patch: Partial<ResolvedStyle> | null) {
  commit((d) => {
    const cur = d.materials[slot] ?? DEFAULT_MATERIALS.Main
    return { ...d, materials: { ...d.materials, [slot]: patch === null ? { ...DEFAULT_MATERIALS.Main } : { ...cur, ...patch } } }
  }, patch ? `mat:${slot}:${Object.keys(patch).join(',')}` : '')
}
export function addSlot(name: string, style?: Partial<ResolvedStyle>) {
  const clean = name.replace(/[^\w .-]/g, '').trim().slice(0, 30) || 'Material'
  let n = clean
  for (let i = 2; S().doc.materials[n]; i++) n = `${clean} ${i}`
  commit((d) => ({ ...d, materials: { ...d.materials, [n]: { ...DEFAULT_MATERIALS.Main, ...(style ?? {}) } } }))
  return n
}
export function renameSlot(from: string, to: string) {
  const clean = to.replace(/[^\w .-]/g, '').trim().slice(0, 30)
  if (!clean || clean === from || S().doc.materials[clean]) return false
  commit((d) => {
    const materials = Object.fromEntries(Object.entries(d.materials).map(([k, v]) => [k === from ? clean : k, v]))
    return { ...d, materials, parts: d.parts.map((p) => { const q = p.mesh ? { ...p, mesh: replaceSlot(p.mesh, from, clean) } : p; return q.material === from ? { ...q, material: clean } : q }) }
  })
  if (S().matEdit === from) useStudio.setState({ matEdit: clean })
  return true
}
export function removeSlot(name: string) {
  const doc = S().doc
  const keys = Object.keys(doc.materials)
  if (keys.length < 2) return false
  const fallback = keys.find((k) => k !== name)!
  commit((d) => {
    const { [name]: _gone, ...materials } = d.materials
    return { ...d, materials, parts: d.parts.map((p) => { const q = p.mesh ? { ...p, mesh: replaceSlot(p.mesh, name, '') } : p; return q.material === name ? { ...q, material: fallback } : q }) }
  })
  return true
}

// ---------- Geometry ----------
const geoCache = new Map<string, THREE.BufferGeometry>()
/** Geometry of a part in its own space (centered on the origin), cached by shape data. */
export function partGeometry(p: MPart) {
  const zoned = p.shape === 'mesh' && hasZones(p.mesh)
  const key = JSON.stringify([p.shape, p.params, p.points, p.mesh, p.uv, zoned ? p.material : 0])
  let g = geoCache.get(key)
  if (g) return g
  g = buildGeometry(p)
  if (p.uv) { if (g.index) g = g.toNonIndexed(); applyUV(g, p.uv) }
  // Faces with their own material: one group per slot, so the part draws with one material per zone.
  if (zoned) g = splitByZone(g, faceSlotNames(p.mesh!, p.material))
  g.computeBoundingBox()
  g.computeBoundingSphere()
  if (geoCache.size > 400) geoCache.clear()
  geoCache.set(key, g)
  return g
}
function buildGeometry(p: MPart): THREE.BufferGeometry {
  const q = p.params
  const seg = Math.round(q.segments ?? 32)
  switch (p.shape) {
    case 'box': {
      const bevel = Math.min(q.bevel ?? 0, q.w / 2 - 0.001, q.h / 2 - 0.001, q.d / 2 - 0.001)
      return meterUVs(bevel > 0.001 ? new RoundedBoxGeometry(q.w, q.h, q.d, 4, bevel) : new THREE.BoxGeometry(q.w, q.h, q.d))
    }
    case 'cylinder': return meterUVs(new THREE.CylinderGeometry(q.rTop, q.rBottom, q.h, seg))
    case 'sphere': return meterUVs(new THREE.SphereGeometry(q.r, seg, Math.max(4, Math.round(seg * 0.65))))
    case 'cone': return meterUVs(new THREE.ConeGeometry(q.r, q.h, seg))
    case 'torus': return meterUVs(new THREE.TorusGeometry(q.R, q.tube, Math.max(6, Math.round(seg / 2)), seg))
    case 'tube': {
      const r = q.r, t = Math.min(q.thickness, r - 0.001), h = q.h
      const prof = [new THREE.Vector2(r - t, -h / 2), new THREE.Vector2(r, -h / 2), new THREE.Vector2(r, h / 2), new THREE.Vector2(r - t, h / 2), new THREE.Vector2(r - t, -h / 2)]
      return meterUVs(new THREE.LatheGeometry(prof, seg))
    }
    case 'wedge': {
      const s = new THREE.Shape([new THREE.Vector2(-q.d / 2, -q.h / 2), new THREE.Vector2(q.d / 2, -q.h / 2), new THREE.Vector2(-q.d / 2, q.h / 2)])
      const g = new THREE.ExtrudeGeometry(s, { depth: q.w, bevelEnabled: false })
      g.translate(0, 0, -q.w / 2)
      g.rotateY(-Math.PI / 2)
      return meterUVs(g)
    }
    case 'plane': {
      const g = new THREE.BoxGeometry(q.w, 0.004, q.d)
      return meterUVs(g)
    }
    case 'extrude': {
      const pts = p.points?.length && p.points.length >= 3 ? p.points : [[-0.3, -0.2], [0.3, -0.2], [0.3, 0.2], [-0.3, 0.2]] as [number, number][]
      const front = q.plane === 1
      // Floor outline: (x, z) -> shape (x, -z), extruded up. Front outline: (x, y), extruded toward +z.
      const shape = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, front ? b : -b)))
      const bevel = Math.min(q.bevel ?? 0, q.depth / 2 - 0.001)
      const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, q.depth - (bevel > 0 ? 2 * bevel : 0)), bevelEnabled: bevel > 0.0005, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 12 })
      if (bevel > 0.0005) g.translate(0, 0, bevel)
      g.translate(0, 0, -q.depth / 2)
      if (!front) g.rotateX(-Math.PI / 2)
      return meterUVs(g)
    }
    case 'lathe': {
      const pts = p.points?.length && p.points.length >= 2 ? p.points : [[0, -0.3], [0.15, -0.3], [0.1, 0], [0.18, 0.3], [0, 0.3]] as [number, number][]
      const ys = pts.map(([, y]) => y)
      const mid = (Math.min(...ys) + Math.max(...ys)) / 2
      return meterUVs(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y - mid)), seg))
    }
    case 'mesh': return p.mesh ? polyToGeometry(p.mesh) : new THREE.BoxGeometry(0.1, 0.1, 0.1)
  }
}
const DEG = Math.PI / 180
/** A three.js mesh for a part with its transform (no material). */
export function partObject(p: MPart, material?: THREE.Material | THREE.Material[]) {
  const m = new THREE.Mesh(partGeometry(p), material)
  m.position.set(...p.position)
  m.rotation.set(p.rotation[0] * DEG, p.rotation[1] * DEG, p.rotation[2] * DEG)
  m.scale.set(...p.scale)
  m.updateMatrixWorld(true)
  return m
}

// ---------- Advanced: polygon editing ----------
const SMOOTH_SHAPES = new Set<Shape>(['sphere', 'cylinder', 'cone', 'torus', 'tube', 'lathe'])
/** Converts a shape part into an editable polygon mesh (same look; its size sliders go away). */
export function convertToMesh(id: string) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) return null
  if (p.shape === 'mesh') return p
  const mesh = geometryToPoly(partGeometry(p), SMOOTH_SHAPES.has(p.shape))
  updatePart(id, { shape: 'mesh', mesh, params: {}, points: undefined })
  return S().doc.parts.find((x) => x.id === id)!
}
export function faceInfo(m: PolyMesh, fi: number) {
  const pts = m.f[fi].map((i) => new THREE.Vector3(...m.v[i]))
  const c = pts.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(1 / pts.length)
  return { normal: newell(pts), center: c, pts }
}
/** Face of a mesh whose normal points most along a direction ("+y" = the top face). */
export function faceByDirection(m: PolyMesh, dir: string) {
  const d = new THREE.Vector3(dir.endsWith('x') ? 1 : 0, dir.endsWith('y') ? 1 : 0, dir.endsWith('z') ? 1 : 0).multiplyScalar(dir.startsWith('-') ? -1 : 1)
  let best = -1, score = -Infinity
  m.f.forEach((_, i) => {
    const { normal, center } = faceInfo(m, i)
    const s = normal.dot(d) * 10 + center.dot(d)
    if (s > score) { score = s; best = i }
  })
  return best
}
/** Pushes faces out along their normals by `distance` (negative pushes in), adding side walls. */
export function extrudeFaces(id: string, faces: number[], distance: number) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p?.mesh || !faces.length || !Number.isFinite(distance) || Math.abs(distance) < 1e-5) return null
  const m: PolyMesh = structuredClone(p.mesh)
  const newFaces: number[] = []
  for (const fi of [...faces].sort((a, b) => b - a)) {
    if (!m.f[fi]) continue
    const { normal, center } = faceInfo(m, fi)
    const loop = m.f[fi]
    const top = loop.map((vi) => {
      const q = new THREE.Vector3(...m.v[vi]).addScaledVector(normal, distance)
      m.v.push([r4(q.x), r4(q.y), r4(q.z)])
      return m.v.length - 1
    })
    m.f[fi] = top
    for (let k = 0; k < loop.length; k++) {
      const a = loop[k], b = loop[(k + 1) % loop.length]
      let quad = [a, b, top[(k + 1) % loop.length], top[k]]
      // Side walls face away from the face center.
      const qn = newell(quad.map((i) => new THREE.Vector3(...m.v[i])))
      const qc = quad.map((i) => new THREE.Vector3(...m.v[i])).reduce((s, x) => s.add(x), new THREE.Vector3()).multiplyScalar(0.25)
      if (qn.dot(qc.sub(center).addScaledVector(normal, -distance / 2)) < 0) quad = quad.reverse()
      m.f.push(quad)
    }
    newFaces.push(fi)
  }
  updatePart(id, { mesh: padTags(m) })
  useStudio.setState({ selFaces: newFaces })
  return newFaces
}
/** Insets faces: a smaller copy of each face inside it, joined by a ring (panels, drawer fronts, frames). */
export function insetFaces(id: string, faces: number[], amount: number) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p?.mesh || !faces.length || amount <= 0) return null
  const m: PolyMesh = structuredClone(p.mesh)
  for (const fi of faces) {
    if (!m.f[fi]) continue
    const { center } = faceInfo(m, fi)
    const loop = m.f[fi]
    const inner = loop.map((vi) => {
      const q = new THREE.Vector3(...m.v[vi])
      const toC = center.clone().sub(q)
      q.addScaledVector(toC.normalize(), Math.min(amount, toC.length() * 0.95 || 0))
      m.v.push([r4(q.x), r4(q.y), r4(q.z)])
      return m.v.length - 1
    })
    m.f[fi] = inner
    for (let k = 0; k < loop.length; k++) m.f.push([loop[k], loop[(k + 1) % loop.length], inner[(k + 1) % loop.length], inner[k]])
  }
  updatePart(id, { mesh: padTags(m) })
  return faces
}
/** Moves vertices of a mesh part by an offset (in the part's own space). */
export function moveVertices(id: string, verts: number[], delta: Vec3, key?: string) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p?.mesh) return
  const m: PolyMesh = { ...p.mesh, v: p.mesh.v.map((x, i) => (verts.includes(i) ? [r4(x[0] + delta[0]), r4(x[1] + delta[1]), r4(x[2] + delta[2])] : x)) }
  updatePart(id, { mesh: m }, key ?? `verts:${id}`)
}
/** Adds a ready-made mesh (loft, sweep) as a part. Its vertices are in model space, so the part sits at the origin. */
export function addMeshPart(name: string, mesh: PolyMesh, o: { material?: string; position?: Vec3; rotation?: Vec3; loft?: LoftDef } = {}) {
  const doc = S().doc
  const part: MPart = {
    id: uid(), name: name.slice(0, 40) || uniqueName(doc, 'Shape'), shape: 'mesh', params: {}, mesh,
    position: o.position ?? [0, 0, 0], rotation: o.rotation ?? [0, 0, 0], scale: [1, 1, 1],
    material: o.material && doc.materials[o.material] ? o.material : Object.keys(doc.materials)[0] ?? 'Main',
    ...(o.loft ? { loft: o.loft } : {}),
  }
  commit((d) => ({ ...d, parts: [...d.parts, part] }))
  useStudio.setState({ selected: [part.id], mode: 'object', selVerts: [], selFaces: [] })
  return part
}
/** Replaces the mesh of a part with the result of an edit (converting a primitive to a mesh first). */
export function editMesh(id: string, fn: (m: PolyMesh) => PolyMesh, key?: string) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p || p.locked) return null
  const part = p.shape === 'mesh' ? p : convertToMesh(id)
  if (!part?.mesh) return null
  const mesh = fn(part.mesh)
  updatePart(id, { mesh }, key ?? `mesh:${id}`)
  return mesh
}
/** Vertices used by faces. */
export const faceVerts = (m: PolyMesh, faces: number[]) => [...new Set(faces.flatMap((f) => m.f[f] ?? []))]

const placed = (p: MPart): Placed => ({ geometry: partGeometry(p), position: p.position, rotation: p.rotation, scale: p.scale })
/**
 * Replaces part `id` with a mesh built from solid geometry in model space. The part keeps its position
 * (its pivot does not jump to the middle of the cut shape), so the rest of the model still lines up.
 */
function replaceWithSolid(id: string, geo: THREE.BufferGeometry, template: MPart, smooth: boolean, removeId?: string) {
  if (template.locked || S().doc.parts.find((p) => p.id === removeId)?.locked) return { error: 'A locked part cannot be cut or joined. Unlock it first.' }
  geo.computeBoundingBox()
  if (!geo.boundingBox || geo.boundingBox.isEmpty() || !geo.getAttribute('position')?.count) return { error: 'The result is empty (the shapes do not overlap, or everything was cut away)' }
  geo.translate(-template.position[0], -template.position[1], -template.position[2])
  let mesh = geometryToPoly(geo, smooth)
  if (!mesh.f.length) return { error: 'The result is empty (the shapes do not overlap, or everything was cut away)' }
  // The result has new faces: they take the inner/outer side and the material zone of the nearest old face (the old mesh is first
  // put in the same space as the result: scale and rotation applied, position taken off).
  const old = template.mesh
  if (old && (hasSides(old) || hasZones(old))) mesh = carryTags(bakeTransform(old, { rotation: template.rotation, scale: template.scale }), mesh)
  const merged: MPart = { ...template, shape: 'mesh', mesh, params: {}, points: undefined, position: [...template.position] as Vec3, rotation: [0, 0, 0], scale: [1, 1, 1] }
  commit((d) => ({ ...d, parts: d.parts.filter((p) => p.id !== removeId).map((p) => (p.id === id ? merged : p)) }))
  useStudio.setState({ selected: [id], selVerts: [], selFaces: [] })
  return merged
}
/** World-space box of a part (after position, rotation and scale), rounded, for results the agent can read directly. */
export function worldBox(id: string) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) return null
  const b = new THREE.Box3().setFromObject(partObject(p))
  return { min: b.min.toArray().map(r4), max: b.max.toArray().map(r4), size: b.getSize(new THREE.Vector3()).toArray().map(r4) }
}
/**
 * Lowers (or raises) parts so the lowest point is on the floor (y = 0). Together keeps their positions relative to
 * each other (the whole chair stands on its legs); each puts every part on the floor on its own.
 * Returns how far everything moved.
 */
export function dropGroupToFloor(ids?: string[], together = true) {
  const parts = S().doc.parts.filter((p) => isSolid(p) && !p.locked && (!ids?.length || ids.includes(p.id)))
  if (!parts.length) return 0
  const minY = new Map(parts.map((p) => [p.id, new THREE.Box3().setFromObject(partObject(p)).min.y]))
  const lowest = Math.min(...minY.values())
  commit((d) => ({ ...d, parts: d.parts.map((p) => (minY.has(p.id) ? { ...p, position: [p.position[0], r4(p.position[1] - (together ? lowest : minY.get(p.id)!)), p.position[2]] as Vec3 } : p)) }))
  return r4(-lowest)
}

/**
 * Union, subtract or intersect two parts into one mesh part (the first keeps its name and material).
 * Each part's position, rotation and scale are applied first, so the cut is where the parts appear.
 */
export function booleanParts(aId: string, bId: string, op: 'union' | 'subtract' | 'intersect') {
  const doc = S().doc
  const a = doc.parts.find((p) => p.id === aId), b = doc.parts.find((p) => p.id === bId)
  if (!a || !b) return null
  return replaceWithSolid(aId, csg(placed(a), placed(b), op), a, SMOOTH_SHAPES.has(a.shape) || SMOOTH_SHAPES.has(b.shape), bId)
}
/**
 * Cuts a part with a plane (model space): keep "below" keeps the side opposite the normal, "above" the side the
 * normal points to. The cut is closed with a flat face, so a seat can get a flat top, a notch or a slanted front.
 */
export function cutPartByPlane(id: string, point: Vec3, normal: Vec3, keep: 'above' | 'below' | 'both') {
  const a = S().doc.parts.find((p) => p.id === id)
  if (!a) return null
  if (keep === 'both') {
    // Two parts: the original keeps the side the normal points to, a copy gets the other.
    const ga = cutByPlane(placed(a), point, normal, 'above'), gb = cutByPlane(placed(a), point, normal, 'below')
    const none = (g: THREE.BufferGeometry) => !g.getAttribute('position')?.count
    if (none(ga) || none(gb)) return { error: 'The plane does not pass through the part, so there is nothing to split. Use keep "above" or "below".' }
    const smooth = a.shape === 'mesh' ? !!a.mesh?.smooth : SMOOTH_SHAPES.has(a.shape)
    const copy: MPart = { ...structuredClone(a), id: uid(), name: uniqueName(S().doc, `${a.name} (below)`) }
    commit((d) => ({ ...d, parts: [...d.parts, copy] }))
    replaceWithSolid(copy.id, gb, copy, smooth)
    const above = replaceWithSolid(id, ga, a, smooth)
    return Object.assign({}, above, { otherId: copy.id })
  }
  return replaceWithSolid(id, cutByPlane(placed(a), point, normal, keep), a, a.shape === 'mesh' ? !!a.mesh?.smooth : SMOOTH_SHAPES.has(a.shape))
}
/** Cuts a part with a profile (points on one plane, pushed through the whole part): a scoop, a notch, a curved front. */
export function cutPartByProfile(id: string, plane: 'xy' | 'yz' | 'xz', points: [number, number][], mode: 'remove' | 'keep', smooth: boolean) {
  const a = S().doc.parts.find((p) => p.id === id)
  if (!a) return null
  return replaceWithSolid(id, cutByProfile(placed(a), plane, points, mode, smooth), a, a.shape === 'mesh' ? !!a.mesh?.smooth : SMOOTH_SHAPES.has(a.shape))
}
/**
 * "Bakes" parts: scale (and optionally rotation) is applied to the shape itself and reset to 1 (0), so the size
 * shown is the real size. Primitives become editable meshes. Do this after scaling and before cutting or editing.
 */
export function bakeParts(ids: string[], opts: { rotation?: boolean } = {}) {
  const out: string[] = []
  for (const id of ids) {
    const p = S().doc.parts.find((x) => x.id === id)
    if (!p) continue
    const noScale = p.scale.every((n) => n === 1)
    const noRot = !opts.rotation || p.rotation.every((n) => n === 0)
    if (noScale && noRot && p.shape === 'mesh') continue
    const part = p.shape === 'mesh' ? p : convertToMesh(id)
    if (!part?.mesh) continue
    const mesh = bakeTransform(part.mesh, { scale: part.scale, ...(opts.rotation ? { rotation: part.rotation } : {}) })
    updatePart(id, { mesh, scale: [1, 1, 1], ...(opts.rotation ? { rotation: [0, 0, 0] as Vec3 } : {}) })
    out.push(id)
  }
  return out
}
/** Axis-aligned size of each part as it appears in the model (after position, rotation and scale), in meters. */
export function measureParts(ids?: string[]) {
  const doc = S().doc
  const parts = doc.parts.filter((p) => isSolid(p) && (!ids?.length || ids.includes(p.id)))
  const row = (b: THREE.Box3) => ({ min: b.min.toArray().map(r4), max: b.max.toArray().map(r4), size: b.getSize(new THREE.Vector3()).toArray().map(r4), center: b.getCenter(new THREE.Vector3()).toArray().map(r4) })
  const boxes = parts.map((p) => ({ p, b: new THREE.Box3().setFromObject(partObject(p)) }))
  const all = new THREE.Box3()
  boxes.forEach((x) => all.union(x.b))
  return { total: boxes.length ? row(all) : null, parts: boxes.map(({ p, b }) => ({ id: p.id, name: p.name, material: p.material, ...row(b) })) }
}

// ---------- Selections: points, edges, faces ----------
const sigOf = (m: PolyMesh) => `${m.v.length}:${m.f.length}`
export type SelectBy = 'box' | 'sphere' | 'plane' | 'sharp_edges' | 'boundary' | 'side' | 'slot' | 'all'
function showSelection(partId: string, kind: SelKind, items: number[], mesh: PolyMesh) {
  const verts = kind === 'face' ? [] : selectionVertices(mesh, kind, items)
  useStudio.setState({ selected: [partId], mode: kind === 'face' ? 'face' : 'vertex', selVerts: verts, selFaces: kind === 'face' ? items : [], advanced: true })
}
/** Reads a stored selection, or the one on screen. Throws a readable error when it no longer fits the mesh. */
export function resolveSelection(id?: string) {
  const st = S()
  let rec: StoredSel | undefined, key = id ?? null
  if (id) { rec = st.selections[id]; if (!rec) throw new Error(`No selection ${id}. Make one with model_select (model_list_selection shows the current one).`) }
  else {
    const part = st.doc.parts.find((p) => p.id === st.selected[0])
    if (part?.mesh && st.mode === 'face' && st.selFaces.length) rec = { part: part.id, kind: 'face', items: st.selFaces, sig: sigOf(part.mesh) }
    else if (part?.mesh && st.mode === 'vertex' && st.selVerts.length) rec = { part: part.id, kind: 'vertex', items: st.selVerts, sig: sigOf(part.mesh) }
    else if (st.selCurrent && st.selections[st.selCurrent]) { key = st.selCurrent; rec = st.selections[st.selCurrent] }
    else throw new Error('Nothing is selected. Use model_select first.')
  }
  const part = st.doc.parts.find((p) => p.id === rec!.part)
  if (!part?.mesh) throw new Error('The part of this selection is gone or is no longer a mesh. Select again.')
  if (sigOf(part.mesh) !== rec.sig) throw new Error('This selection is out of date: the mesh was rebuilt (subdivide, extrude, cut...) after it was made. Select again.')
  return { id: key, part, mesh: part.mesh, kind: rec.kind, items: rec.items }
}
/**
 * Select points, edges or faces of a part by a region: a box (ranges per axis, ax/ay/az on the absolute value for "both sides"),
 * a sphere, a plane, or the sharp edges. mode replace / add / subtract combines with the selection `base` (default the one on screen).
 */
export function selectOnPart(partId: string, o: { kind?: SelKind; by: SelectBy; region?: Region; angle?: number; loop?: 'highest' | 'lowest' | 'all' | number; side?: SideName; slot?: string; mode?: 'replace' | 'add' | 'subtract'; base?: string }) {
  const p = S().doc.parts.find((x) => x.id === partId)
  if (!p) throw new Error(`No part ${partId}`)
  const part = p.shape === 'mesh' ? p : convertToMesh(partId)
  if (!part?.mesh) throw new Error('Could not make a mesh of that part')
  // A mesh that was not made with Shell (imported, a boolean result, a hollow built by hand): find its two skins now.
  if (o.by === 'side' && !hasSides(part.mesh)) {
    const found = detectSkins(part.mesh)
    if (found) updatePart(partId, { mesh: { ...part.mesh, side: found.side } })
  }
  const mesh = S().doc.parts.find((x) => x.id === partId)?.mesh ?? part.mesh
  const kind: SelKind = o.by === 'side' || o.by === 'slot' ? 'face' : o.by === 'sharp_edges' || (o.by === 'boundary' && !o.kind) ? 'edge' : (o.kind ?? 'vertex')
  const rimLoops = o.by === 'boundary' ? pickLoops(mesh, o.loop ?? 'all') : []
  if (o.by === 'boundary' && !rimLoops.length) throw new Error('This part has no open edge (rim): it is a closed solid. Open a face first (model_shell with open, or delete faces).')
  if (o.by === 'side' && !hasSides(mesh)) throw new Error('No inner and outer skin found: this part is one surface or a solid without a hollow. Make a shell first (model_shell), then pick a side.')
  if (o.by === 'side' && !(o.side && SIDE_CODE[o.side])) throw new Error('side must be "inner", "outer" or "rim"')
  if (o.by === 'slot' && !o.slot) throw new Error('slot is required: the material slot to select the faces of')
  const found = o.by === 'side' ? facesBySide(mesh, o.side!)
    : o.by === 'slot' ? facesBySlot(mesh, o.slot!, part.material)
    : o.by === 'boundary' ? boundarySelection(mesh, kind, rimLoops)
    : o.by === 'sharp_edges' ? sharpEdges(mesh, o.angle ?? 40)
    : o.by === 'all' ? selectElements(mesh, kind, undefined)
      : selectElements(mesh, kind, o.region)
  const mode = o.mode ?? 'replace'
  let base: number[] = []
  if (mode !== 'replace') {
    try { const b = resolveSelection(o.base); if (b.part.id === partId && b.kind === kind) base = b.items } catch { /* nothing to combine with */ }
  }
  const items = combineSelection(base, found, mode)
  const st = S()
  const ids = Object.keys(st.selections)
  const next = `sel_${(Number(ids.map((k) => k.slice(4)).sort((a, b) => Number(b) - Number(a))[0]) || 0) + 1}`
  const selections = { ...st.selections, [next]: { part: partId, kind, items, sig: sigOf(mesh) } }
  for (const k of Object.keys(selections).slice(0, Math.max(0, Object.keys(selections).length - 40))) delete selections[k]
  useStudio.setState({ selections, selCurrent: next })
  showSelection(partId, kind, items, mesh)
  return { id: next, part: part.name, kind, count: items.length, found: found.length, bounds: items.length ? selectionBounds(mesh, kind, items) : null, mesh_bounds: meshBounds(mesh) }
}
/** The rim loops as points, edges, or the faces that touch them. */
function boundarySelection(mesh: PolyMesh, kind: SelKind, loops: ReturnType<typeof boundaryLoops>): number[] {
  if (kind === 'vertex') return [...new Set(loops.flatMap((l) => l.verts))].sort((a, b) => a - b)
  if (kind === 'edge') return [...new Set(loops.flatMap((l) => l.edges))].sort((a, b) => a - b)
  const rim = new Set(loops.flatMap((l) => l.edges))
  const edges = meshEdges(mesh)
  const key = new Map(edges.map(([a, b], i) => [`${a}_${b}`, i]))
  const out: number[] = []
  mesh.f.forEach((f, fi) => { if (f.some((a, i) => { const b = f[(i + 1) % f.length]; return rim.has(key.get(a < b ? `${a}_${b}` : `${b}_${a}`) ?? -1) })) out.push(fi) })
  return out
}
function selectionBounds(mesh: PolyMesh, kind: SelKind, items: number[]) {
  const vs = selectionVertices(mesh, kind, items)
  return meshBounds({ v: vs.map((i) => mesh.v[i]), f: [] })
}
/** Grows (steps > 0) or shrinks (steps < 0) a selection by rings of neighbors; returns the new selection id. */
export function resizeStoredSelection(id: string | undefined, steps: number) {
  const r = resolveSelection(id)
  const items = resizeSelection(r.mesh, r.kind, r.items, steps)
  const st = S()
  const next = r.id && st.selections[r.id] ? r.id : `sel_${Object.keys(st.selections).length + 1}`
  useStudio.setState({ selections: { ...st.selections, [next]: { part: r.part.id, kind: r.kind, items, sig: sigOf(r.mesh) } }, selCurrent: next })
  showSelection(r.part.id, r.kind, items, r.mesh)
  return { id: next, kind: r.kind, count: items.length, was: r.items.length }
}
/** Lists a selection with positions (points) or the points of its edges and faces. */
export function describeSelection(id: string | undefined, limit = 60, offset = 0) {
  const r = resolveSelection(id)
  const edges = r.kind === 'edge' ? meshEdges(r.mesh) : []
  const shown = r.items.slice(offset, offset + limit)
  return {
    id: r.id, part: r.part.name, kind: r.kind, count: r.items.length, bounds: r.items.length ? selectionBounds(r.mesh, r.kind, r.items) : null, offset,
    items: shown.map((i) => (r.kind === 'vertex' ? { i, p: r.mesh.v[i] } : r.kind === 'edge' ? { i, points: edges[i], a: r.mesh.v[edges[i][0]], b: r.mesh.v[edges[i][1]] } : { i, points: r.mesh.f[i] })),
  }
}
/** Moves a selection; the area around it follows by `falloff` out to `radius` meters (like pushing clay). */
export function moveStoredSelection(id: string | undefined, delta: Vec3, falloff: Falloff, radius: number, smoothPasses = 0) {
  const r = resolveSelection(id)
  const verts = selectionVertices(r.mesh, r.kind, r.items)
  if (!verts.length) throw new Error('The selection is empty')
  editMesh(r.part.id, (m) => {
    let out = moveSelection(m, verts, delta, falloff, radius)
    if (smoothPasses > 0) {
      const pts = verts.map((i) => out.v[i])
      const c = pts.reduce((a, q) => [a[0] + q[0], a[1] + q[1], a[2] + q[2]], [0, 0, 0]).map((n) => n / pts.length) as Vec3
      const reach = Math.max(...pts.map((q) => Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]))) + radius
      out = relax(out, { iterations: Math.min(5, smoothPasses), region: { near: { center: c, radius: reach } }, soft: Math.max(0.02, radius * 0.5) })
    }
    return out
  }, '')
  return { moved_points: verts.length, bounds: meshBounds(S().doc.parts.find((p) => p.id === r.part.id)!.mesh!) }
}
/** Subdivide with sharp folds kept: all folds sharper than `creaseAngle` degrees, and/or the edges of a selection. */
export function subdividePart(id: string, level: number, o: { keepCreases?: boolean; creaseAngle?: number; creaseSelection?: string } = {}) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) throw new Error(`No part ${id}`)
  const part = p.shape === 'mesh' ? p : convertToMesh(id)
  if (!part?.mesh) throw new Error('Could not make a mesh of that part')
  const edges = meshEdges(part.mesh)
  const keys = new Set<string>()
  if (o.keepCreases) for (const i of sharpEdges(part.mesh, o.creaseAngle ?? 40)) keys.add(`${edges[i][0]}_${edges[i][1]}`)
  if (o.creaseSelection) {
    const r = resolveSelection(o.creaseSelection)
    if (r.part.id !== id) throw new Error('crease_selection belongs to another part')
    if (r.kind !== 'edge') throw new Error('crease_selection must be a selection of edges (model_select kind "edge" or by "sharp_edges")')
    for (const i of r.items) keys.add(`${edges[i][0]}_${edges[i][1]}`)
  }
  editMesh(id, (m) => subdivideMesh(m, level, keys), '')
  const m = S().doc.parts.find((x) => x.id === id)!.mesh!
  return { faces: m.f.length, vertices: m.v.length, creased_edges: keys.size }
}

// ---------- Bevel, shell, deform, mirror, array ----------
/** Bevels edges of a part: all of them, or those of a selection (edges, or the edges around faces / between points). */
export function bevelPart(id: string, width: number, segments = 1, selectionId?: string) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) throw new Error(`No part ${id}`)
  const part = p.shape === 'mesh' ? p : convertToMesh(id)
  if (!part?.mesh) throw new Error('Could not make a mesh of that part')
  let edges: number[] | undefined
  if (selectionId) {
    const r = resolveSelection(selectionId)
    if (r.part.id !== id) throw new Error('That selection belongs to another part')
    edges = selectionEdges(r.mesh, r.kind, r.items)
    if (!edges.length) throw new Error('The selection has no edges (select edges, faces, or several points that share edges)')
  }
  editMesh(id, (m) => bevelMesh(m, width, { edges, segments }), '')
  const m = S().doc.parts.find((x) => x.id === id)!.mesh!
  return { faces: m.f.length, vertices: m.v.length, beveled_edges: edges?.length ?? 'all' }
}
/**
 * Gives a surface an even thickness. direction "in" grows inward from the surface, "out" outward, "both" half each side.
 * open = faces to remove first (the top of a bowl, the front of a shell), so the wall shows around the opening.
 */
export function shellPart(id: string, thickness: number, direction: 'in' | 'out' | 'both', openFaces: number[] = [], rim: { rimThickness?: number; blend?: number; round?: boolean; segments?: number } = {}) {
  if (!(thickness > 0)) throw new Error('thickness must be above 0 (meters)')
  if (rim.rimThickness !== undefined && !(rim.rimThickness > 0)) throw new Error('rim_thickness must be above 0 (meters)')
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) throw new Error(`No part ${id}`)
  const part = p.shape === 'mesh' ? p : convertToMesh(id)
  if (!part?.mesh) throw new Error('Could not make a mesh of that part')
  const offset = direction === 'in' ? -1 : direction === 'out' ? 1 : 0
  const wantsRim = rim.rimThickness !== undefined || rim.round
  if (wantsRim && !openFaces.length && !boundaryLoops(part.mesh).length) throw new Error('A thick or rolled rim needs an open edge: say which faces to open (open: ["+y"]), or shell a surface that is already open')
  editMesh(id, (m) => {
    const base = openFaces.length ? deleteFaces(m, openFaces) : m
    return wantsRim ? solidifyEx(base, thickness, offset, { rimThickness: rim.rimThickness, blend: rim.blend, rim: rim.round ? 'round' : 'flat', segments: rim.segments }) : solidifyMesh(base, thickness, offset)
  }, '')
  const m = S().doc.parts.find((x) => x.id === id)!.mesh!
  return { faces: m.f.length, opened_faces: openFaces.length, bounds: meshBounds(m), ...(wantsRim ? { rim: { thickness: rim.rimThickness ?? thickness, blend_m: rim.blend ?? 0.08, round: !!rim.round } } : {}) }
}
/** Shapes the rim of an open surface by a 3D curve (height as seen from above), the surface below following over `reach` meters. */
export function rimCurvePart(id: string, curve: Vec3[], o: { loop?: 'highest' | 'lowest' | 'all' | number; reach?: number; mode?: 'absolute' | 'offset'; smooth?: boolean } = {}) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) throw new Error(`No part ${id}`)
  const part = p.shape === 'mesh' ? p : convertToMesh(id)
  if (!part?.mesh) throw new Error('Could not make a mesh of that part')
  const r = fitRimToCurve(part.mesh, curve, o)
  updatePart(id, { mesh: r.mesh })
  return { rim_points: r.rim_points, rim_low_m: r.rim_low, rim_high_m: r.rim_high, bounds: meshBounds(r.mesh), note: 'Older selections of this part are out of date.' }
}
// ---------- Lofted parts you can edit section by section ----------
/** Rebuilds a lofted part from its sections (and changed options). */
export function rebuildLoft(id: string, def: LoftDef) {
  const mesh = loftSections(def.sections, def.opts)
  updatePart(id, { mesh, loft: def })
  return mesh
}
export type LoftEdit = {
  position?: Vec3; rotation?: Vec3; scale?: number | [number, number]; tilt?: number
  /** Added to the present values. */
  add?: { position?: Vec3; rotation?: Vec3; tilt?: number; scale?: number }
  outline?: LoftSection['outline']
  rx?: number; rz?: number; n?: number; arc?: [number, number]
}
/**
 * Changes sections of a lofted part: tilt, shift, shrink or open them at their own height, then rebuilds the surface.
 * `which` = a section number, a list, or "all". `ramp` (with `which` "all" or a list) spreads an added value over the
 * sections from none at the first to the full amount at the last (a back that leans more and more toward the top).
 */
export function editLoftSections(id: string, which: number | number[] | 'all', edit: LoftEdit, ramp = false) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) throw new Error(`No part ${id}`)
  if (!p.loft) throw new Error('This part has no loft sections (it was not made with model_loft, or its mesh was edited afterwards). Make it again with model_loft.')
  const n = p.loft.sections.length
  const idx = which === 'all' ? [...Array(n).keys()] : (Array.isArray(which) ? which : [which])
  const bad = idx.filter((i) => !Number.isInteger(i) || i < 0 || i >= n)
  if (bad.length) throw new Error(`No section ${bad.join(', ')}. This loft has sections 0 to ${n - 1}.`)
  const sections = p.loft.sections.map((s, i) => {
    const at = idx.indexOf(i)
    if (at < 0) return s
    const t = ramp && idx.length > 1 ? at / (idx.length - 1) : 1
    const q: LoftSection = { ...s }
    if (edit.position) q.position = edit.position
    if (edit.rotation) q.rotation = edit.rotation
    if (edit.scale !== undefined) q.scale = edit.scale
    if (edit.tilt !== undefined) q.tilt = edit.tilt
    if (edit.outline) q.outline = edit.outline
    if ((edit.rx !== undefined || edit.rz !== undefined || edit.n !== undefined || edit.arc) && !Array.isArray(q.outline)) q.outline = { ...q.outline, ...(edit.rx !== undefined ? { rx: edit.rx } : {}), ...(edit.rz !== undefined ? { rz: edit.rz } : {}), ...(edit.n !== undefined ? { n: edit.n } : {}), ...(edit.arc ? { arc: edit.arc } : {}) }
    const ad = edit.add
    if (ad?.position) { const b = q.position ?? [0, 0, 0]; q.position = [b[0] + ad.position[0] * t, b[1] + ad.position[1] * t, b[2] + ad.position[2] * t].map(r4) as Vec3 }
    if (ad?.rotation) { const b = q.rotation ?? [0, 0, 0]; q.rotation = [b[0] + ad.rotation[0] * t, b[1] + ad.rotation[1] * t, b[2] + ad.rotation[2] * t].map(r4) as Vec3 }
    if (ad?.tilt !== undefined) q.tilt = r4((q.tilt ?? 0) + ad.tilt * t)
    if (ad?.scale !== undefined) { const b = Array.isArray(q.scale) ? q.scale : [q.scale ?? 1, q.scale ?? 1]; const f = 1 + (ad.scale - 1) * t; q.scale = [r4(b[0] * f), r4(b[1] * f)] }
    return q
  })
  rebuildLoft(id, { ...p.loft, sections })
  const m = S().doc.parts.find((x) => x.id === id)!.mesh!
  return { sections: sections.length, changed: idx, bounds: meshBounds(m), world: worldBox(id) }
}
export type DeformType = 'taper' | 'bend' | 'twist' | 'stretch'
/**
 * One call for the whole-shape deformers. amount: taper = how much narrower the far end is (0.4 = 60% size, negative flares);
 * bend and twist = degrees; stretch = extra length as a fraction (0.2 = 20% longer). range = [from, to] along the axis (part space).
 */
export function deformPart(id: string, o: { type: DeformType; axis: 'x' | 'y' | 'z'; amount: number; range?: [number | null, number | null]; toward?: 'x' | 'y' | 'z'; narrowAt?: 'min' | 'max' }) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) throw new Error(`No part ${id}`)
  const part = p.shape === 'mesh' ? p : convertToMesh(id)
  if (!part?.mesh) throw new Error('Could not make a mesh of that part')
  const from = o.range?.[0] ?? undefined, to = o.range?.[1] ?? undefined
  const toward = o.toward ?? (o.axis === 'y' ? 'z' : o.axis === 'z' ? 'y' : 'z')
  editMesh(id, (m) => {
    switch (o.type) {
      case 'taper': {
        if (!(o.amount < 1)) throw new Error('taper amount must be below 1 (0.4 = the far end is 60% of the size)')
        const far = 1 - o.amount
        return taperMesh(m, { axis: o.axis, fromScale: o.narrowAt === 'min' ? far : 1, toScale: o.narrowAt === 'min' ? 1 : far, from, to })
      }
      case 'bend': return bendMesh(m, { axis: o.axis, toward, angle: o.amount, from, to })
      case 'twist': return twistMesh(m, { axis: o.axis, angle: o.amount, from, to })
      case 'stretch': return stretchAxis(m, { axis: o.axis, factor: 1 + o.amount, from, to })
    }
  }, '')
  const mesh = S().doc.parts.find((x) => x.id === id)!.mesh!
  return { vertices: mesh.v.length, bounds: meshBounds(mesh), ...(mesh.v.length < 200 && (o.type === 'bend' || o.type === 'twist') ? { note: 'This mesh has few points, so the bend or twist looks angular. Run model_subdivide first, then deform.' } : {}) }
}
/**
 * Mirrors a part across a plane. merge joins the original and its mirror image into ONE seamless mesh (build half a chair, get a
 * whole one); the part keeps its place in the model. Without merge the mirror image is a separate copy (see mirrorParts).
 */
export function mirrorMergePart(id: string, axis: 'x' | 'y' | 'z', about = 0) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) throw new Error(`No part ${id}`)
  const src = p.shape === 'mesh' && p.mesh ? p.mesh : geometryToPoly(partGeometry(p), SMOOTH_SHAPES.has(p.shape))
  const baked = bakeTransform(src, { position: p.position, rotation: p.rotation, scale: p.scale })
  const mesh = mirrorMerge(baked, axis, about)
  updatePart(id, { shape: 'mesh', mesh, params: {}, points: undefined, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
  return { faces: mesh.f.length, bounds: meshBounds(mesh), world: worldBox(id) }
}
/** Copies parts around an axis (chairs around a table, legs of a star base). angle is the total sweep; 360 = a full circle. */
export function radialArrayParts(ids: string[], count: number, axis: 'x' | 'y' | 'z', center: Vec3 = [0, 0, 0], angle = 360) {
  const doc = S().doc
  const src = doc.parts.filter((p) => ids.includes(p.id))
  const n = Math.min(60, Math.max(2, Math.round(count)))
  const step = angle >= 360 ? 360 / n : angle / (n - 1)
  const A = { x: 0, y: 1, z: 2 }[axis]
  const names = new Set(doc.parts.map((p) => p.name))
  const out: MPart[] = []
  for (let i = 1; i < n; i++) {
    const deg = step * i
    const rot: Vec3 = [0, 0, 0]; rot[A] = deg
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG, 'XYZ'))
    const c = new THREE.Vector3(...center)
    const shift = c.clone().sub(c.clone().applyQuaternion(q))
    for (const p of src) {
      const base = p.name.replace(/ \d+$/, '')
      let name = base
      for (let k = 2; names.has(name); k++) name = `${base} ${k}`
      names.add(name)
      const c2: MPart = { ...structuredClone(p), id: uid(), name }
      if (axis === 'y' && p.rotation[0] === 0 && p.rotation[2] === 0) {
        const pos = new THREE.Vector3(...p.position).applyQuaternion(q).add(shift)
        c2.position = [r4(pos.x), r4(pos.y), r4(pos.z)]
        c2.rotation = [0, r4(p.rotation[1] + deg), 0]
      } else {
        const src0 = p.shape === 'mesh' && p.mesh ? p.mesh : geometryToPoly(partGeometry(p), SMOOTH_SHAPES.has(p.shape))
        const w = bakeTransform(src0, { position: p.position, rotation: p.rotation, scale: p.scale })
        c2.shape = 'mesh'; c2.params = {}; c2.points = undefined
        c2.mesh = bakeTransform(w, { rotation: rot, position: [shift.x, shift.y, shift.z] })
        c2.position = [0, 0, 0]; c2.rotation = [0, 0, 0]; c2.scale = [1, 1, 1]
      }
      out.push(c2)
    }
  }
  commit((d) => ({ ...d, parts: [...d.parts, ...out] }))
  useStudio.setState({ selected: out.map((o) => o.id) })
  return out
}

/**
 * Loads a picture for a reference and returns it as a JPEG data URL of at most 1600 px (white behind transparency), so a
 * pasted or file picture is kept with the model in a sensible size. Pictures that cannot be redrawn (blocked by their site) stay as they are.
 */
export async function normalizeRefImage(url: string): Promise<string> {
  const im = new Image()
  if (/^https?:/i.test(url)) im.crossOrigin = 'anonymous'
  await new Promise<void>((res, rej) => { im.onload = () => res(); im.onerror = () => rej(new Error('Could not load that picture. Check the path or link, and that it is a PNG, JPEG or WEBP image.')); im.src = url })
  if (!im.width || !im.height) throw new Error('The picture is empty')
  const k = Math.min(1, 1600 / Math.max(im.width, im.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k))
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.drawImage(im, 0, 0, c.width, c.height)
  try { return c.toDataURL('image/jpeg', 0.9) } catch { return url }
}

// ---------- Compare with the reference picture ----------
export const loadImage = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Could not load the reference picture')); im.src = src })
/**
 * Two pictures of the model against its reference of one view: overlay (the reference drawn behind the model, same camera) and
 * side_by_side (the reference on the left, the model on the right). The camera is nearly flat (very narrow lens), so sizes match the drawing.
 */
export async function compareWithReference(view: RefView) {
  const ref = S().refs[view]
  if (!ref) throw new Error(`There is no ${view} reference picture. Add one with model_reference (or the Reference images panel) first.`)
  const ri = await loadImage(ref.url)
  const aspect = ri.height / ri.width
  const overlay = await studioApi.capture(view, { reference: true, ortho: true })
  const plain = await studioApi.capture(view, { ortho: true })
  const maskUrl = await studioApi.capture(view, { ortho: true, mask: true, refAspect: aspect })
  const rect = studioApi.lastRect
  const [mi, mk] = await Promise.all([loadImage(plain), loadImage(maskUrl)])
  const H = Math.min(720, Math.max(360, mi.height))
  const rw = Math.round(ri.width * (H / ri.height)), mw = Math.round(mi.width * (H / mi.height))
  const c = document.createElement('canvas')
  c.width = rw + mw + 12; c.height = H + 24
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.save()
  if (ref.flip) { g.translate(rw, 0); g.scale(-1, 1) }
  g.drawImage(ri, 0, 24, rw, H)
  g.restore()
  g.drawImage(mi, rw + 12, 24, mw, H)
  g.fillStyle = '#222'; g.font = '14px sans-serif'
  g.fillText(`Reference (${view})`, 8, 16); g.fillText(`Model (${view})`, rw + 20, 16)
  const out: { overlay: string; side_by_side: string; diff?: string; score?: Score } = { overlay, side_by_side: c.toDataURL('image/jpeg', 0.85) }
  if (rect && rect.x1 - rect.x0 > 4) {
    // Shapes: the model's silhouette against the object found in the picture, on the same canvas.
    const W = mk.width, Hh = mk.height
    const read = (im: HTMLImageElement, w: number, h: number) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h); return x.getImageData(0, 0, w, h).data }
    const model = maskFromWhite(read(mk, W, Hh), W, Hh)
    const k = Math.min(1, 900 / Math.max(ri.width, ri.height))
    const sw = Math.max(8, Math.round(ri.width * k)), sh = Math.max(8, Math.round(ri.height * k))
    const found = maskFromReference(read(ri, sw, sh), sw, sh)
    const refMask = projectMask(found.mask, W, Hh, rect, !!ref.flip)
    const score = scoreMasks(model, refMask, (ref.width * 100) / (rect.x1 - rect.x0))
    const dc = document.createElement('canvas'); dc.width = W; dc.height = Hh
    const dx = dc.getContext('2d')!
    const px = diffRgba(model, refMask, read(mi, W, Hh))
    const img = dx.createImageData(W, Hh)
    img.data.set(px)
    dx.putImageData(img, 0, 0)
    dx.font = '12px sans-serif'; dx.fillStyle = 'rgba(255,255,255,.88)'; dx.fillRect(0, 0, 300, 20)
    dx.fillStyle = '#111'; dx.fillText(`Match ${score.match_pct}%  ·  red: only model  ·  blue: only picture`, 6, 14)
    out.diff = dc.toDataURL('image/jpeg', 0.9)
    out.score = score
  }
  return out
}

// ---------- History and checkpoints ----------
export function undoSteps(n: number) { let done = 0; for (let i = 0; i < Math.min(100, Math.max(1, Math.round(n))); i++) { if (!S().past.length) break; undo(); done++ } return done }
export function redoSteps(n: number) { let done = 0; for (let i = 0; i < Math.min(100, Math.max(1, Math.round(n))); i++) { if (!S().future.length) break; redo(); done++ } return done }
export const historyInfo = () => ({ can_undo: S().past.length, can_redo: S().future.length, checkpoints: Object.entries(S().checkpoints).map(([name, c]) => ({ name, parts: c.doc.parts.length, at: new Date(c.at).toISOString() })) })
export function saveCheckpoint(name: string) {
  const clean = name.replace(/[^\w .-]/g, '').trim().slice(0, 30)
  if (!clean) throw new Error('Give the checkpoint a short name')
  const cps = { ...S().checkpoints, [clean]: { doc: S().doc, at: Date.now() } }
  const names = Object.keys(cps)
  if (names.length > 30) delete cps[names.sort((a, b) => cps[a].at - cps[b].at)[0]]
  useStudio.setState({ checkpoints: cps })
  return clean
}
export function deleteCheckpoint(name: string) {
  const { [name]: gone, ...rest } = S().checkpoints
  useStudio.setState({ checkpoints: rest })
  return !!gone
}
/** Brings back the parts and materials of a checkpoint (name, collection and type stay). It is one undo step, so the restore itself can be undone. */
export function restoreCheckpoint(name: string) {
  const cp = S().checkpoints[name]
  if (!cp) throw new Error(`No checkpoint "${name}". Saved: ${Object.keys(S().checkpoints).join(', ') || 'none'}`)
  commit((d) => ({ ...d, parts: cp.doc.parts, materials: cp.doc.materials }))
  useStudio.setState({ selected: [], selVerts: [], selFaces: [], mode: 'object', selections: {}, selCurrent: null })
  return { parts: cp.doc.parts.length }
}

// ---------- Size check and fit ----------
export type SizeTarget = [number | null, number | null, number | null]
/** Actual size against a target [width, height, depth] in meters: the difference per axis, and a one-line summary. */
export function compareSize(actual: number[], target: (number | null | undefined)[]) {
  const names = ['width', 'height', 'depth'] as const
  const cmv = (n: number) => Math.round(n * 1000) / 10
  const axes = names.map((name, i) => {
    const t = target[i]
    return t == null ? { axis: name, actual_cm: cmv(actual[i]) } : { axis: name, actual_cm: cmv(actual[i]), target_cm: cmv(t), delta_cm: cmv(actual[i] - t), ok: Math.abs(actual[i] - t) < 0.005 }
  })
  const off = axes.filter((a) => 'delta_cm' in a && !a.ok).map((a: any) => `${a.axis} ${a.delta_cm > 0 ? '+' : ''}${a.delta_cm} cm`)
  return { axes, summary: `${axes.map((a) => `${a.axis} ${a.actual_cm}`).join(', ')} cm. ${off.length ? `Off target: ${off.join(', ')}.` : target.some((t) => t != null) ? 'On target.' : ''}` }
}
/**
 * Scales parts so their combined box has the given size [width, height, depth] in meters (null keeps an axis).
 * stretch scales each axis on its own; fit keeps proportions and fits inside the smallest asked factor.
 * It scales about the middle of the footprint at the floor level of those parts, so they stay standing where they are.
 */
export function fitToSize(ids: string[] | undefined, size: SizeTarget, mode: 'stretch' | 'fit' = 'stretch') {
  const parts = S().doc.parts.filter((p) => isSolid(p) && !p.locked && (!ids?.length || ids.includes(p.id)))
  if (!parts.length) throw new Error('No parts to fit (locked parts and reference models are left alone)')
  const box = new THREE.Box3()
  parts.forEach((p) => box.union(new THREE.Box3().setFromObject(partObject(p))))
  const cur = box.getSize(new THREE.Vector3()).toArray()
  const asked = size.map((t, i) => (t == null ? null : t / Math.max(1e-6, cur[i])))
  if (asked.some((f) => f !== null && (!(f > 0) || f > 50))) throw new Error('Sizes must be positive and at most 50 times the current size')
  const factors = mode === 'fit' ? (() => { const k = Math.min(...asked.filter((f): f is number => f !== null)); return asked.some((f) => f !== null) ? [k, k, k] : [1, 1, 1] })() : asked.map((f) => f ?? 1)
  const anchor = [(box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2]
  const f = factors
  const baked: string[] = []
  commit((d) => ({
    ...d,
    parts: d.parts.map((p) => {
      if (!parts.some((x) => x.id === p.id)) return p
      const upright = p.rotation.every((n) => Math.abs(n % 360) < 1e-6)
      if (upright) {
        return { ...p, position: [0, 1, 2].map((a) => r4(anchor[a] + (p.position[a] - anchor[a]) * f[a])) as Vec3, scale: [0, 1, 2].map((a) => r4(p.scale[a] * f[a])) as Vec3 }
      }
      // A turned part cannot take a per-axis scale in its own axes: bake it into model space, then scale the points.
      baked.push(p.name)
      const src = p.shape === 'mesh' && p.mesh ? p.mesh : geometryToPoly(partGeometry(p), SMOOTH_SHAPES.has(p.shape))
      const w = bakeTransform(src, { position: p.position, rotation: p.rotation, scale: p.scale })
      const mesh = { ...w, v: w.v.map((q) => [0, 1, 2].map((a) => r4(anchor[a] + (q[a] - anchor[a]) * f[a])) as [number, number, number]) }
      return { ...p, shape: 'mesh' as Shape, mesh, params: {}, points: undefined, position: [0, 0, 0] as Vec3, rotation: [0, 0, 0] as Vec3, scale: [1, 1, 1] as Vec3 }
    }),
  }))
  const after = new THREE.Box3()
  S().doc.parts.filter((p) => parts.some((x) => x.id === p.id)).forEach((p) => after.union(new THREE.Box3().setFromObject(partObject(p))))
  const size_after = after.getSize(new THREE.Vector3()).toArray().map(r4)
  return { before_m: cur.map(r4), after_m: size_after, factors: factors.map(r4), ...(baked.length ? { baked_into_mesh: baked } : {}), compare: compareSize(size_after, size) }
}

// ---------- Loop cut and face split ----------
/**
 * Adds loops of edges across a strip of quads. The strip starts at an edge: edge number, the first edge of an edge selection,
 * or the edge nearest to a point (near, in the part space). position (0-1) is measured along that edge from its first point; with
 * near and no position, the loop goes through the point. count > 1 spreads that many loops evenly. at {axis, value} places it by a coordinate.
 */
export function loopCutPart(id: string, o: { edge?: number; selection?: string; near?: Vec3; count?: number; position?: number; at?: { axis: 'x' | 'y' | 'z'; value: number } }) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) throw new Error(`No part ${id}`)
  if (p.locked) throw new Error(`"${p.name}" is locked`)
  const part = p.shape === 'mesh' ? p : convertToMesh(id)
  if (!part?.mesh) throw new Error('Could not make a mesh of that part')
  const mesh = part.mesh
  const edges = meshEdges(mesh)
  let ei = o.edge
  if (ei === undefined && o.selection) {
    const r = resolveSelection(o.selection)
    if (r.part.id !== id) throw new Error('That selection belongs to another part')
    const list = r.kind === 'edge' ? r.items : selectionEdges(mesh, r.kind, r.items)
    if (!list.length) throw new Error('The selection has no edge to start from')
    ei = list[0]
  }
  if (ei === undefined && o.near) {
    let best = Infinity
    edges.forEach(([a, b], i) => {
      const A = new THREE.Vector3(...mesh.v[a]), B = new THREE.Vector3(...mesh.v[b]), P = new THREE.Vector3(...o.near!)
      const ab = B.clone().sub(A), t = Math.max(0, Math.min(1, P.clone().sub(A).dot(ab) / Math.max(1e-12, ab.lengthSq())))
      const d = A.clone().addScaledVector(ab, t).distanceTo(P)
      if (d < best) { best = d; ei = i }
    })
  }
  if (ei === undefined || !edges[ei]) throw new Error('Say where to cut: edge (a number), selection (an edge selection) or near [x, y, z] (a point close to the edge)')
  const [a, b] = edges[ei]
  const A = mesh.v[a], B = mesh.v[b]
  const count = Math.min(12, Math.max(1, Math.round(o.count ?? 1)))
  let positions: number[]
  if (count > 1) positions = Array.from({ length: count }, (_, k) => (k + 1) / (count + 1))
  else if (o.position !== undefined) positions = [o.position]
  else if (o.at) {
    const ax = { x: 0, y: 1, z: 2 }[o.at.axis], span = B[ax] - A[ax]
    if (Math.abs(span) < 1e-6) throw new Error(`That edge does not run along ${o.at.axis}, so a position on ${o.at.axis} cannot be used. Pick another edge or use position (0-1).`)
    positions = [(o.at.value - A[ax]) / span]
    if (positions[0] <= 0 || positions[0] >= 1) throw new Error(`${o.at.axis} = ${o.at.value} is outside that edge (${A[ax]} to ${B[ax]})`)
  } else if (o.near) {
    const Av = new THREE.Vector3(...A), ab = new THREE.Vector3(...B).sub(Av)
    positions = [new THREE.Vector3(...o.near).sub(Av).dot(ab) / Math.max(1e-12, ab.lengthSq())]
  } else positions = [0.5]
  const r = loopCut(mesh, [a, b], positions)
  updatePart(id, { mesh: r.mesh })
  const st = S()
  const next = `sel_${Object.keys(st.selections).length + 1}`
  useStudio.setState({ selections: { ...st.selections, [next]: { part: id, kind: 'vertex', items: r.added.sort((x, y) => x - y), sig: sigOf(r.mesh) } }, selCurrent: next })
  showSelection(id, 'vertex', r.added, r.mesh)
  return { loops: positions.length, new_points: r.added.length, faces: r.mesh.f.length, selection: next, note: 'The new points are selected: move them with model_move_selection. Older selections of this part are out of date.' }
}
/** Splits faces (a selection of faces, or those inside a region) into smaller quads; same shape, more points to pull. */
export function splitFacesPart(id: string, o: { selection?: string; region?: Region; levels?: number }) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) throw new Error(`No part ${id}`)
  if (p.locked) throw new Error(`"${p.name}" is locked`)
  const part = p.shape === 'mesh' ? p : convertToMesh(id)
  if (!part?.mesh) throw new Error('Could not make a mesh of that part')
  let faces: number[]
  if (o.selection) {
    const r = resolveSelection(o.selection)
    if (r.part.id !== id || r.kind !== 'face') throw new Error('selection must be a selection of faces of this part')
    faces = r.items
  } else if (o.region) faces = selectElements(part.mesh, 'face', o.region)
  else faces = part.mesh.f.map((_, i) => i)
  if (!faces.length) throw new Error('No faces in that selection or region')
  let mesh = part.mesh, added: number[] = [], cur = faces
  for (let lv = 0; lv < Math.min(3, Math.max(1, Math.round(o.levels ?? 1))); lv++) {
    if (mesh.f.length > 40000) throw new Error('The mesh is dense enough already')
    const r = splitFaces(mesh, cur)
    mesh = r.mesh; added = [...added, ...r.added]; cur = r.derived
  }
  updatePart(id, { mesh })
  const st = S()
  const next = `sel_${Object.keys(st.selections).length + 1}`
  useStudio.setState({ selections: { ...st.selections, [next]: { part: id, kind: 'vertex', items: added.sort((x, y) => x - y), sig: sigOf(mesh) } }, selCurrent: next })
  showSelection(id, 'vertex', added, mesh)
  return { faces: mesh.f.length, new_points: added.length, selection: next }
}

// ---------- Align and snap ----------
const worldBoxOf = (p: MPart) => new THREE.Box3().setFromObject(partObject(p))
/** Lines parts up on one axis (world): their lowest, middle or highest side to a common value, a reference part, or a number. */
export function alignParts(ids: string[], axis: 'x' | 'y' | 'z', mode: 'min' | 'center' | 'max', to: 'group' | string | number = 'group') {
  const A = { x: 0, y: 1, z: 2 }[axis]
  const parts = S().doc.parts.filter((p) => ids.includes(p.id) && isSolid(p))
  if (!parts.length) throw new Error('No parts to align')
  const side = (b: THREE.Box3) => (mode === 'min' ? b.min.getComponent(A) : mode === 'max' ? b.max.getComponent(A) : (b.min.getComponent(A) + b.max.getComponent(A)) / 2)
  let target: number, anchorId: string | null = null
  if (typeof to === 'number') target = to
  else if (to === 'group') {
    const all = new THREE.Box3()
    parts.forEach((p) => all.union(worldBoxOf(p)))
    target = side(all)
  } else {
    const ref = S().doc.parts.find((p) => p.id === to)
    if (!ref) throw new Error(`No part ${to} to align to`)
    target = side(worldBoxOf(ref)); anchorId = ref.id
  }
  const moves = new Map<string, number>()
  for (const p of parts) { if (p.locked || p.id === anchorId) continue; const d = target - side(worldBoxOf(p)); if (Math.abs(d) > 1e-6) moves.set(p.id, d) }
  if (moves.size) commit((d) => ({ ...d, parts: d.parts.map((p) => { const m = moves.get(p.id); if (m === undefined) return p; const pos = [...p.position] as Vec3; pos[A] = r4(pos[A] + m); return { ...p, position: pos } }) }))
  return { target: r4(target), moved: [...moves].map(([id, d]) => ({ id, name: S().doc.parts.find((p) => p.id === id)?.name, by_m: r4(d) })), skipped_locked: parts.filter((p) => p.locked).map((p) => p.name) }
}
export type AnchorType = 'center' | 'top' | 'bottom' | 'left' | 'right' | 'front' | 'back' | 'corner' | 'vertex' | 'edge_mid' | 'face_center' | 'point'
export interface Anchor { type: AnchorType; corner?: { x?: 'min' | 'max'; y?: 'min' | 'max'; z?: 'min' | 'max' }; near?: Vec3; point?: Vec3 }
const FACE_SIDES: Partial<Record<AnchorType, [number, 'min' | 'max']>> = { top: [1, 'max'], bottom: [1, 'min'], left: [0, 'min'], right: [0, 'max'], front: [2, 'max'], back: [2, 'min'] }
/** The point of a part (world space, meters) an anchor stands for: box center, middle of a side, a box corner, or the nearest mesh point, edge middle or face center to `near`. */
export function anchorPoint(partId: string, a: Anchor): Vec3 {
  const p = S().doc.parts.find((x) => x.id === partId)
  if (!p) throw new Error(`No part ${partId}`)
  const box = worldBoxOf(p), c = box.getCenter(new THREE.Vector3())
  const out = (v: THREE.Vector3): Vec3 => [r4(v.x), r4(v.y), r4(v.z)]
  if (a.type === 'point') { if (!a.point) throw new Error('A "point" anchor needs point [x, y, z]'); return a.point }
  if (a.type === 'center') return out(c)
  const side = FACE_SIDES[a.type]
  if (side) { const v = c.clone(); v.setComponent(side[0], side[1] === 'min' ? box.min.getComponent(side[0]) : box.max.getComponent(side[0])); return out(v) }
  if (a.type === 'corner') {
    const v = c.clone()
    for (const [k, i] of [['x', 0], ['y', 1], ['z', 2]] as const) { const w = a.corner?.[k]; if (w) v.setComponent(i, w === 'min' ? box.min.getComponent(i) : box.max.getComponent(i)) }
    return out(v)
  }
  if (!a.near) throw new Error(`A "${a.type}" anchor needs near [x, y, z] (a world point close to it)`)
  const near = new THREE.Vector3(...a.near)
  const poly = p.shape === 'mesh' && p.mesh ? p.mesh : geometryToPoly(partGeometry(p), false)
  const m = partObject(p).matrixWorld
  const world = (q: number[]) => new THREE.Vector3(...(q as [number, number, number])).applyMatrix4(m)
  let best: THREE.Vector3 | null = null, bd = Infinity
  const consider = (v: THREE.Vector3) => { const d = v.distanceTo(near); if (d < bd) { bd = d; best = v } }
  if (a.type === 'vertex') poly.v.forEach((q) => consider(world(q)))
  else if (a.type === 'edge_mid') meshEdges(poly).forEach(([i, j]) => consider(world(poly.v[i]).add(world(poly.v[j])).multiplyScalar(0.5)))
  else poly.f.forEach((f) => consider(f.reduce((s, i) => s.add(world(poly.v[i])), new THREE.Vector3()).multiplyScalar(1 / f.length)))
  if (!best) throw new Error('That part has no points')
  return out(best)
}
/** The useful anchors of a part: its box, and (with near) the nearest point, edge middle and face center. */
export function listAnchors(partId: string, near?: Vec3) {
  const p = S().doc.parts.find((x) => x.id === partId)
  if (!p) throw new Error(`No part ${partId}`)
  const box = worldBoxOf(p)
  const a: Record<string, unknown> = { part: p.name, center: anchorPoint(partId, { type: 'center' }) }
  for (const k of Object.keys(FACE_SIDES)) a[k] = anchorPoint(partId, { type: k as AnchorType })
  a.box = { min: box.min.toArray().map(r4), max: box.max.toArray().map(r4) }
  if (near) for (const t of ['vertex', 'edge_mid', 'face_center'] as const) a[`nearest_${t}`] = anchorPoint(partId, { type: t, near })
  return a
}
/** Moves a part so one of its anchors lands exactly on an anchor of another part (a leg's top on the shell's underside). axes limits which coordinates move. */
export function snapPart(id: string, from: Anchor, toId: string, to: Anchor, o: { axes?: ('x' | 'y' | 'z')[]; offset?: Vec3 } = {}) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) throw new Error(`No part ${id}`)
  if (p.locked) throw new Error(`"${p.name}" is locked`)
  if (id === toId) throw new Error('Pick two different parts')
  const f = anchorPoint(id, from), t = anchorPoint(toId, to)
  const axes = o.axes?.length ? o.axes : (['x', 'y', 'z'] as const)
  const pos = [...p.position] as Vec3
  const moved: Vec3 = [0, 0, 0]
  ;(['x', 'y', 'z'] as const).forEach((k, i) => { if ((axes as readonly string[]).includes(k)) { moved[i] = r4(t[i] - f[i] + (o.offset?.[i] ?? 0)); pos[i] = r4(pos[i] + moved[i]) } })
  updatePart(id, { position: pos })
  return { moved_by: moved, from: f, to: t, world: worldBox(id) }
}
// ---------- Legs on a shell ----------
/** A part's faces in world space (its position, rotation and scale applied), for ray tests. */
function worldPoly(p: MPart): PolyMesh {
  const src = p.shape === 'mesh' && p.mesh ? p.mesh : geometryToPoly(partGeometry(p), SMOOTH_SHAPES.has(p.shape))
  return bakeTransform(src, { position: p.position, rotation: p.rotation, scale: p.scale })
}
/** Where straight up from (x, z) first meets the shell: its underside there, with the surface normal pointing down and out. */
function undersideAt(shell: PolyMesh, x: number, z: number) {
  const low = Math.min(...shell.v.map((v) => v[1]))
  const hit = rayHits(shell, [x, low - 0.05, z], [0, 1, 0])[0]
  return hit ? { point: hit.point, normal: hit.normal } : null
}
function legAndShell(legIds: string[], shellId: string) {
  const shell = S().doc.parts.find((p) => p.id === shellId)
  if (!shell) throw new Error(`No part ${shellId}`)
  const legs = legIds.map((id) => { const p = S().doc.parts.find((x) => x.id === id); if (!p) throw new Error(`No part ${id}`); return p })
  if (!legs.length) throw new Error('Give at least one leg')
  if (legs.some((l) => l.id === shellId)) throw new Error('The shell cannot be one of the legs')
  return { shell, legs }
}
/**
 * Sets each leg's top on the underside of a shell: finds where straight up from the leg top meets the shell surface and
 * slides the leg up or down (only in height) until its top touches that curved surface. `sink` pushes the top that far
 * into the shell, so no gap shows. A leg whose top is outside the shell's outline is reported and left alone.
 */
export function seatLegs(legIds: string[], shellId: string, o: { sink?: number; keepFoot?: boolean } = {}) {
  const { shell, legs } = legAndShell(legIds, shellId)
  const sink = Math.min(0.02, Math.max(0, o.sink ?? 0.002))
  const sp = worldPoly(shell)
  const seated: { id: string; name: string; moved_y: number; top: Vec3; foot_y: number; normal: Vec3; how: 'moved' | 'stretched'; warning?: string }[] = []
  const skipped: { id: string; name: string; reason: string }[] = []
  for (const leg of legs) {
    if (leg.locked) { skipped.push({ id: leg.id, name: leg.name, reason: 'locked' }); continue }
    const e = legEnds(worldPoly(leg))
    const hit = undersideAt(sp, e.top[0], e.top[2])
    if (!hit) { skipped.push({ id: leg.id, name: leg.name, reason: `straight above its top (x ${r4(e.top[0])}, z ${r4(e.top[2])}) there is no shell. Move the leg under the shell first.` }); continue }
    const dy = r4(hit.point[1] - e.top[1] + sink)
    // A foot that stands on the floor stays there: the leg gets longer or shorter instead of sliding down through the floor.
    // (Only for an unrotated leg; the stretch is along the height, about the foot.)
    const onFloor = Math.abs(e.bottom[1]) < 0.01
    const straight = leg.rotation.every((n) => Math.abs(n) < 1e-6)
    const len = e.top[1] - e.bottom[1]
    const stretch = (o.keepFoot ?? onFloor) && straight && len > 0.02 && len + dy > 0.02
    let warning: string | undefined
    if (stretch) {
      const sy = (len + dy) / len
      updatePart(leg.id, { scale: [leg.scale[0], r4(leg.scale[1] * sy), leg.scale[2]], position: [leg.position[0], r4(e.bottom[1] - sy * (e.bottom[1] - leg.position[1])), leg.position[2]] })
    } else {
      updatePart(leg.id, { position: [leg.position[0], r4(leg.position[1] + dy), leg.position[2]] })
      if (o.keepFoot && !straight) warning = 'The leg is rotated, so it was moved, not stretched. Its foot is now at y = ' + r4(e.bottom[1] + dy) + '; use model_drop_to_floor or rebuild the leg with the right length.'
      else if (Math.abs(e.bottom[1] + dy) > 0.003 && onFloor) warning = 'The foot is no longer on the floor (foot_y). Use model_drop_to_floor or stretch the leg.'
    }
    seated.push({ id: leg.id, name: leg.name, moved_y: dy, top: [r4(e.top[0]), r4(e.top[1] + dy), r4(e.top[2])], foot_y: r4(stretch ? e.bottom[1] : e.bottom[1] + dy), normal: [r4(hit.normal[0]), r4(hit.normal[1]), r4(hit.normal[2])], how: stretch ? 'stretched' : 'moved', ...(warning ? { warning } : {}) })
  }
  if (!seated.length) throw new Error(skipped.map((k) => `${k.name}: ${k.reason}`).join('; '))
  return { seated, skipped }
}
export interface FootCap { radius?: number; height?: number; material?: string }
export interface TopPlate { radius?: number; thickness?: number; material?: string }
/**
 * Adds the small parts of a metal leg: a round cap at the foot (a flat dome under the leg end, wider than the leg) and,
 * with a shell, a small round plate on the shell underside under the leg top, tilted to the surface there. The plate sits
 * deep enough that its rim meets the curved surface too. A plate needs the leg to be seated first (see seatLegs).
 */
export function legFittings(legIds: string[], shellId: string | undefined, o: { cap?: FootCap | false; plate?: TopPlate | false; sink?: number } = {}) {
  const shell = shellId ? S().doc.parts.find((p) => p.id === shellId) : undefined
  if (shellId && !shell) throw new Error(`No part ${shellId}`)
  const legs = legIds.map((id) => { const p = S().doc.parts.find((x) => x.id === id); if (!p) throw new Error(`No part ${id}`); return p })
  if (!legs.length) throw new Error('Give at least one leg')
  if (o.plate !== false && !shell) throw new Error('A top plate needs shell_id (the part the legs hang from). Use plate: false for a foot cap only.')
  const sink = Math.min(0.02, Math.max(0, o.sink ?? 0.0015))
  const sp = shell ? worldPoly(shell) : null
  const added: { id: string; name: string; kind: 'cap' | 'plate'; position: Vec3 }[] = []
  const warnings: string[] = []
  const matOf = (leg: MPart, m?: string) => (m && S().doc.materials[m] ? m : leg.material)
  const tag = (part: MPart, leg: MPart) => { if (leg.group) updatePart(part.id, { group: leg.group }) }
  for (const leg of legs) {
    const poly = worldPoly(leg)
    const e = legEnds(poly)
    if (o.cap !== false) {
      const c = o.cap ?? {}
      const radius = Math.min(0.1, Math.max(0.003, c.radius ?? e.bottomRadius * 1.3))
      const height = Math.min(0.1, Math.max(0.003, c.height ?? radius * 0.8))
      const low = Math.min(...poly.v.map((v) => v[1]))
      const part = addPart('sphere', { name: `${leg.name} cap`, params: { r: radius, segments: 24 }, scale: [1, r4(height / 2 / radius), 1], position: [r4(e.bottom[0]), r4(low + height / 2), r4(e.bottom[2])], material: matOf(leg, c.material) })
      tag(part, leg)
      added.push({ id: part.id, name: part.name, kind: 'cap', position: part.position })
    }
    if (o.plate !== false && sp) {
      const pl = o.plate ?? {}
      const hit = undersideAt(sp, e.top[0], e.top[2])
      if (!hit) { warnings.push(`${leg.name}: no shell above the leg top, no plate`); continue }
      const gap = Math.abs(hit.point[1] - e.top[1])
      if (gap > 0.03) warnings.push(`${leg.name}: the top is ${r4(gap * 100)} cm from the shell. Run model_seat_legs first; the plate was still placed on the surface above it.`)
      const radius = Math.min(0.15, Math.max(0.005, pl.radius ?? Math.max(0.015, e.topRadius * 2.2)))
      const t = Math.min(0.05, Math.max(0.002, pl.thickness ?? 0.005))
      const n = new THREE.Vector3(...hit.normal)
      // Rim points of the plate: where the curved surface is, along the plate's own plane.
      const u = new THREE.Vector3().crossVectors(n, Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(), w = new THREE.Vector3().crossVectors(n, u).normalize()
      let a = -sink
      for (const d of [u, w, u.clone().negate(), w.clone().negate()]) {
        const r = undersideAt(sp, hit.point[0] + d.x * radius, hit.point[2] + d.z * radius)
        if (r) a = Math.min(a, new THREE.Vector3(...r.point).sub(new THREE.Vector3(...hit.point)).dot(n) - sink)
      }
      a = Math.max(a, -0.02)
      const center = new THREE.Vector3(...hit.point).addScaledVector(n, a + t / 2)
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n)
      const eul = new THREE.Euler().setFromQuaternion(q, 'XYZ')
      const part = addPart('cylinder', { name: `${leg.name} plate`, params: { rTop: radius, rBottom: radius, h: t, segments: 32 }, position: [r4(center.x), r4(center.y), r4(center.z)], rotation: [r4((eul.x * 180) / Math.PI), r4((eul.y * 180) / Math.PI), r4((eul.z * 180) / Math.PI)], material: matOf(leg, pl.material) })
      tag(part, leg)
      added.push({ id: part.id, name: part.name, kind: 'plate', position: part.position })
    }
  }
  return { added, warnings }
}
/** While dragging: the closest pair of box anchors (centers, side centers, corners) between the moving part and the others, if within `reach` meters. */
export function snapCandidate(moving: THREE.Box3, movingId: string[], reach = 0.04): { delta: THREE.Vector3; at: THREE.Vector3 } | null {
  const pts = (b: THREE.Box3) => {
    const c = b.getCenter(new THREE.Vector3()), out: THREE.Vector3[] = [c]
    for (let i = 0; i < 3; i++) for (const w of [b.min, b.max]) { const v = c.clone(); v.setComponent(i, w.getComponent(i)); out.push(v) }
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) out.push(new THREE.Vector3(x, y, z))
    return out
  }
  const mine = pts(moving)
  let best: { delta: THREE.Vector3; at: THREE.Vector3 } | null = null, bd = reach
  for (const p of S().doc.parts) {
    if (movingId.includes(p.id) || !isSolid(p)) continue
    for (const q of pts(worldBoxOf(p))) for (const m of mine) { const d = q.distanceTo(m); if (d < bd) { bd = d; best = { delta: q.clone().sub(m), at: q } } }
  }
  return best
}

// ---------- Groups, hide, lock ----------
/** Puts parts in a named group; an empty name takes them out of their group. */
export function groupParts(ids: string[], name: string) {
  const clean = name.replace(/[^\w .-]/g, '').trim().slice(0, 30)
  commit((d) => ({ ...d, parts: d.parts.map((p) => (ids.includes(p.id) ? { ...p, group: clean || undefined } : p)) }))
  return clean
}
export const groupNames = () => [...new Set(S().doc.parts.map((p) => p.group).filter((g): g is string => !!g))]
/** Hide, show, lock or unlock parts by id or by group; reference lets a reference model become a real part (false) or the other way round. */
export function setPartState(sel: { ids?: string[]; group?: string }, st: { hidden?: boolean; locked?: boolean; reference?: boolean }) {
  const ids = new Set(S().doc.parts.filter((p) => sel.ids?.includes(p.id) || (sel.group !== undefined && p.group === sel.group)).map((p) => p.id))
  if (!ids.size) throw new Error(sel.group !== undefined ? `No part is in the group "${sel.group}". Groups: ${groupNames().join(', ') || 'none'}` : 'No such parts')
  commit((d) => ({ ...d, parts: d.parts.map((p) => (ids.has(p.id) ? { ...p, ...(st.hidden !== undefined ? { hidden: st.hidden } : {}), ...(st.locked !== undefined ? { locked: st.locked } : {}), ...(st.reference !== undefined ? { reference: st.reference || undefined } : {}) } : p)) }))
  if (st.hidden === true) useStudio.setState({ selected: S().selected.filter((x) => !ids.has(x)) })
  return [...ids]
}
/** Hides every part except the given ones (to work on the shell without the cushions in the way). null brings back what it hid. */
let isolatedIds: string[] = []
export function isolateParts(ids: string[] | null) {
  if (ids === null) {
    const back = new Set(isolatedIds)
    isolatedIds = []
    if (back.size) commit((d) => ({ ...d, parts: d.parts.map((p) => (back.has(p.id) ? { ...p, hidden: false } : p)) }))
    useStudio.setState({ isolated: false })
    return back.size
  }
  const keep = new Set(ids)
  const hide = S().doc.parts.filter((p) => !keep.has(p.id) && !p.hidden).map((p) => p.id)
  isolatedIds = [...new Set([...isolatedIds, ...hide])]
  commit((d) => ({ ...d, parts: d.parts.map((p) => (hide.includes(p.id) ? { ...p, hidden: true } : p)) }))
  useStudio.setState({ isolated: isolatedIds.length > 0 })
  return hide.length
}

// ---------- Texture direction ----------
/** Sets how the material's texture lies on parts (grain direction, mapping, rotation, scale, offset); reset clears it. */
export function setPartUV(ids: string[], uv: UVSettings | null) {
  commit((d) => ({ ...d, parts: d.parts.map((p) => (ids.includes(p.id) ? { ...p, uv: uv ?? undefined } : p)) }))
}

// ---------- Import and export ----------
/**
 * Reads a GLB or OBJ file into Model mode. as "reference" shows it as a locked guide (not exported or saved); as "parts" makes editable
 * mesh parts, one per object. The model is scaled (size or longest side, in meters) and put on the floor.
 */
export async function importModel(bytes: ArrayBuffer, filename: string, o: { as?: 'reference' | 'parts'; longestSide?: number; size?: [number | null, number | null, number | null]; at?: [number, number]; name?: string } = {}) {
  const ext = (/\.(glb|obj)$/i.exec(filename)?.[1] ?? '').toLowerCase()
  if (!ext) throw new Error('Only .glb and .obj files can be imported')
  let list: ImportedMesh[] = ext === 'obj' ? parseObj(new TextDecoder().decode(bytes)) : await parseGlb(bytes)
  const tris = list.reduce((n, m) => n + m.mesh.f.reduce((k, f) => k + Math.max(1, f.length - 2), 0), 0)
  if (tris > MAX_IMPORT_TRIANGLES) throw new Error(`The model has ${tris.toLocaleString()} triangles; Model mode takes up to ${MAX_IMPORT_TRIANGLES.toLocaleString()}. Reduce it in another program first.`)
  const placedModel = placeImported(list, { longestSide: o.longestSide, size: o.size, at: o.at })
  list = placedModel.list
  const as = o.as ?? 'reference'
  const doc = S().doc
  const base = (o.name ?? filename.replace(/\.[^.]+$/, '')).slice(0, 30)
  const mat = Object.keys(doc.materials)[0] ?? 'Main'
  const parts: MPart[] = list.map((m) => ({
    id: uid(), name: (list.length > 1 ? `${base} ${m.name}` : base).slice(0, 40),
    shape: 'mesh', params: {}, mesh: m.mesh, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], material: mat,
    ...(as === 'reference' ? { reference: true, locked: true, group: 'Reference' } : {}),
  }))
  // Unique names within the batch.
  const seen = new Set(doc.parts.map((p) => p.name))
  for (const p of parts) { let n = p.name, k = 2; while (seen.has(n)) n = `${p.name.slice(0, 36)} ${k++}`; p.name = n; seen.add(n) }
  commit((d) => ({ ...d, parts: [...d.parts, ...parts] }))
  useStudio.setState({ selected: as === 'parts' ? parts.map((p) => p.id) : [] })
  return { as, parts: parts.map((p) => ({ id: p.id, name: p.name, faces: p.mesh!.f.length })), size_m: placedModel.size, scale_applied: placedModel.factor.map(r4) }
}
export type ExportFormat = 'glb' | 'usdz'
/** The model as a file: GLB (with materials) or USDZ (for Apple Quick Look, AR). Hidden parts and reference models are left out. */
export async function exportModel(format: ExportFormat, textured = false) {
  const doc = S().doc
  if (!doc.parts.some(isSolid)) throw new Error('There is nothing to export: add a shape first (hidden parts and reference models are not exported)')
  const { group, size, mats } = exportGroup(doc, textured)
  try {
    const data: ArrayBuffer = format === 'glb'
      ? await new GLTFExporter().parseAsync(group, { binary: true }) as ArrayBuffer
      : (await new USDZExporter().parseAsync(group) as Uint8Array).slice().buffer
    const name = `${doc.name.replace(/[^\w .-]/g, '').trim().slice(0, 40) || 'object'}.${format}`
    return { data, name, mime: format === 'glb' ? 'model/gltf-binary' : 'model/vnd.usdz+zip', size_m: [size.x, size.y, size.z].map(r4) }
  } finally { mats.forEach((m) => m.dispose()) }
}
/** Browser download of an exported file. */
export function downloadFile(data: ArrayBuffer, name: string, mime: string) {
  const url = URL.createObjectURL(new Blob([data], { type: mime }))
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
/** Several pictures on one sheet, each with a title (a contact sheet of views). */
export async function makeSheet(items: { label: string; url: string }[], note = '') {
  const imgs = await Promise.all(items.map((i) => loadImage(i.url)))
  const cols = imgs.length > 1 ? 2 : 1, rows = Math.ceil(imgs.length / cols)
  const cw = Math.max(...imgs.map((i) => i.width)), ch = Math.max(...imgs.map((i) => i.height))
  const head = note ? 26 : 0
  const c = document.createElement('canvas')
  c.width = cols * cw + (cols + 1) * 8; c.height = head + rows * (ch + 24) + (rows + 1) * 8
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = '#222'; g.font = '13px sans-serif'
  if (note) g.fillText(note, 10, 18)
  imgs.forEach((im, i) => {
    const x = 8 + (i % cols) * (cw + 8), y = head + 8 + Math.floor(i / cols) * (ch + 24 + 8)
    g.fillText(items[i].label, x, y + 14)
    g.drawImage(im, x, y + 20, im.width, im.height)
  })
  return c.toDataURL('image/jpeg', 0.88)
}

// ---------- Export and save ----------
/** Bounding box of the visible parts. */
export function modelBounds(doc: ModelDoc) {
  const b = new THREE.Box3()
  for (const p of doc.parts) if (isSolid(p)) b.expandByObject(partObject(p))
  return b
}
/** The model as a three.js group, its base centered on the origin, one material per slot (named after it). */
function exportGroup(doc: ModelDoc, textured: boolean) {
  const g = new THREE.Group()
  const mats = new Map<string, THREE.Material>()
  for (const [name, st] of Object.entries(doc.materials)) {
    if (textured) {
      const m = makeMaterial(st)
      m.name = name
      mats.set(name, m)
    } else {
      const v = styleValues(st)
      const m = new THREE.MeshStandardMaterial({ name, color: st.texture ? '#ffffff' : st.color, roughness: v.roughness, metalness: v.metalness, transparent: v.opacity < 0.999, opacity: v.opacity })
      if (st.texture && st.color.toLowerCase() !== '#ffffff') m.color.set(st.color)
      if (v.glow > 0) { m.emissive.set(st.color); m.emissiveIntensity = v.glow * 2.2 }
      mats.set(name, m)
    }
  }
  for (const p of doc.parts) {
    if (!isSolid(p)) continue
    const first = mats.values().next().value as THREE.Material
    const mesh = partObject(p, zoneMaterials(partGeometry(p), (slot) => mats.get(slot), mats.get(p.material) ?? first))
    mesh.name = p.name
    g.add(mesh)
  }
  const b = new THREE.Box3().setFromObject(g)
  const c = b.getCenter(new THREE.Vector3())
  for (const ch of g.children) ch.position.sub(new THREE.Vector3(c.x, b.min.y, c.z))
  g.updateMatrixWorld(true)
  return { group: g, size: b.getSize(new THREE.Vector3()), mats }
}
async function toBase64(buf: ArrayBuffer) {
  const blob = new Blob([buf])
  const url: string = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(blob) })
  return url.slice(url.indexOf(',') + 1)
}
/** PNG preview of the model (three-quarter view). */
export async function renderThumb(doc: ModelDoc, size = 384) {
  const { group, mats } = exportGroup(doc, true)
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  try {
    renderer.setSize(size, size, false)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.outputColorSpace = THREE.SRGBColorSpace
    const scene = new THREE.Scene()
    const pm = new THREE.PMREMGenerator(renderer)
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environmentIntensity = 0.8
    const sun = new THREE.DirectionalLight('#ffffff', 1.5)
    sun.position.set(3, 5, 4)
    scene.add(sun, group)
    const b = new THREE.Box3().setFromObject(group)
    const center = b.getCenter(new THREE.Vector3())
    const radius = Math.max(0.05, b.getSize(new THREE.Vector3()).length() / 2)
    const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 100)
    cam.position.copy(center).addScaledVector(new THREE.Vector3(0.9, 0.65, 1.1).normalize(), (radius / Math.sin(15 * DEG)) * 1.05)
    cam.lookAt(center)
    // Give textures a moment to load.
    await new Promise((r) => setTimeout(r, 300))
    renderer.render(scene, cam)
    const url = renderer.domElement.toDataURL('image/png')
    pm.dispose()
    return url
  } finally {
    mats.forEach((m) => m.dispose())
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
/** Saves the model to the Library (new or update). Optionally adds it to the scene. */
export async function saveModel(opts: { addToScene?: boolean; asNew?: boolean } = {}) {
  const doc = S().doc
  const visible = doc.parts.filter(isSolid)
  if (!visible.length) throw new Error('Add at least one shape first')
  if (S().isolated) throw new Error('Some parts are hidden by Isolate. Show all parts first, or the saved object would miss them.')
  const col = useCollections.getState().list.find((c) => c.id === doc.collection)
  if (!col) throw new Error('Choose a collection first')
  if (!doc.category) throw new Error('Choose a product type first')
  if (!doc.spaces.length) throw new Error('Choose at least one space first')
  const { group, size } = exportGroup(doc, false)
  const glb = await new GLTFExporter().parseAsync(group, { binary: true }) as ArrayBuffer
  const thumb = await renderThumb(doc)
  const used = [...new Set(visible.flatMap((p) => partSlots(p)))].filter((k) => doc.materials[k])
  const meta = await useObjects.getState().save({
    id: opts.asNew ? undefined : doc.id,
    collection: doc.collection, name: doc.name, category: doc.category, spaces: doc.spaces,
    size: [size.x, size.y, size.z].map((n) => Math.max(0.01, r4(n))) as [number, number, number],
    slots: used,
    source: { parts: doc.parts, materials: Object.fromEntries(used.map((k) => [k, doc.materials[k]])) },
    glb: await toBase64(glb), thumb,
  })
  localStorage.setItem(LAST_COLLECTION, meta.collection)
  useStudio.setState({ doc: { ...S().doc, id: meta.id, collection: meta.collection }, dirty: false })
  if (opts.addToScene) {
    closeModelMode()
    await placeObject(meta)
  }
  return meta
}

/** Compact description of the model for the agent. */
export function describeModel() {
  const { doc, selected } = S()
  const b = modelBounds(doc)
  const size = b.isEmpty() ? [0, 0, 0] : b.getSize(new THREE.Vector3()).toArray().map(r4)
  return {
    id: doc.id ?? null, name: doc.name, collection: doc.collection, category: doc.category, spaces: doc.spaces, size_m: size, selected,
    materials: doc.materials,
    references: Object.fromEntries(Object.entries(S().refs).map(([k, r]) => [k, { name: r.name, width_m: r.width, offset: r.offset, opacity: r.opacity, flip: !!r.flip }])),
    parts: doc.parts.map((p) => ({
      id: p.id, name: p.name, shape: p.shape, params: p.params, ...(p.points ? { points: p.points } : {}),
      ...(p.mesh ? { mesh: { vertices: p.mesh.v.length, faces: p.mesh.f.length, smooth: !!p.mesh.smooth, bounds_min: meshBounds(p.mesh).min, bounds_max: meshBounds(p.mesh).max, ...(hasSides(p.mesh) ? { sides: sideCounts(p.mesh) } : {}), ...(hasZones(p.mesh) ? { zones: zoneSummary(p.mesh, p.material) } : {}) } } : {}),
      position: p.position, rotation: p.rotation, scale: p.scale, material: p.material, ...(p.hidden ? { hidden: true } : {}),
      ...(p.locked ? { locked: true } : {}), ...(p.group ? { group: p.group } : {}), ...(p.reference ? { reference: true } : {}), ...(p.uv ? { uv: p.uv } : {}),
    })),
    groups: groupNames(),
  }
}

// ---------- Cushions: dome, uneven oval, fit into a shell ----------
/** Adds a seat cushion (rounded edge, optional dome) as one mesh part. */
export function addCushion(spec: CushionSpec, o: { name?: string; material?: string } = {}) {
  const mesh = cushionMesh(spec)
  const p = addMeshPart(o.name ?? 'Seat cushion', mesh, { material: o.material })
  return { id: p.id, name: p.name, faces: mesh.f.length, bounds: meshBounds(mesh), world: worldBox(p.id) }
}
/** Domes one side of a part (the top of a cushion by default); the rim stays where it is. Dense meshes dome smoothly. */
export function inflatePart(id: string, o: { amount: number; axis?: 'x' | 'y' | 'z'; side?: 'max' | 'min'; profile?: 'dome' | 'pillow'; keep?: number }) {
  const p = S().doc.parts.find((x) => x.id === id)
  if (!p) throw new Error(`No part ${id}`)
  if (p.locked) throw new Error(`"${p.name}" is locked`)
  if (!Number.isFinite(o.amount) || o.amount === 0) throw new Error('amount is required: how far the middle rises, in meters (for example 0.02)')
  let moved = 0
  editMesh(id, (m) => { const r = inflateMesh(m, o); moved = r.moved; return r.mesh }, '')
  const mesh = S().doc.parts.find((x) => x.id === id)!.mesh!
  return {
    moved_points: moved, bounds: meshBounds(mesh), world: worldBox(id),
    ...(moved < 12 ? { note: 'Few points moved, so the dome is coarse. Run model_subdivide (level 2) or model_split_faces on the top first, then inflate again.' } : {}),
  }
}
/**
 * Fits a part (a cushion) into the hollow of another (a seat shell): it comes to rest on the surface under it without sinking
 * in, moves sideways to the middle of the hollow at its height, and gets smaller (or, with fill, as large as fits) so it keeps
 * `gap` from the walls all round. lift raises it above the surface (negative = sinks in a little, like a soft cushion).
 */
export function fitInside(id: string, containerId: string, o: FitInsideOptions = {}) {
  const p = S().doc.parts.find((x) => x.id === id)
  const box = S().doc.parts.find((x) => x.id === containerId)
  if (!p) throw new Error(`No part ${id}`)
  if (!box) throw new Error(`No part ${containerId}`)
  if (id === containerId) throw new Error('Pick two different parts: the cushion and the shell it goes into')
  if (p.locked) throw new Error(`"${p.name}" is locked`)
  const r = fitInsidePlan(worldPoly(box), worldPoly(p), o, { part: p.name, container: box.name })
  const near = (a: number) => Math.abs(((a % 360) + 540) % 360 - 180) < 0.01 || Math.abs(((a % 360) + 360) % 360) < 0.01
  const tilted = !(near(p.rotation[0]) && near(p.rotation[2]))
  const { scale: s, center, offset, mesh, ...info } = r
  if (!tilted || Math.abs(s - 1) < 1e-6) {
    updatePart(id, fitTransform(p, { scale: s, center, offset }))
  } else {
    // Tilted part: its own x and z are not horizontal, so the fitted world mesh becomes the part's shape.
    updatePart(id, { shape: 'mesh', mesh: mesh, params: {}, points: undefined, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
  }
  return { ...info, scale_across: r4(s), moved_by: offset, ...(tilted && Math.abs(s - 1) >= 1e-6 ? { baked: true } : {}), world: worldBox(id) }
}
// Dev-only handle for automated UI checks.
if (import.meta.env.DEV) (window as any).__studio = { useStudio, addPart, convertToMesh, extrudeFaces, booleanParts, saveModel, describeModel, shellPart, selectOnPart, subdividePart, partGeometry }
