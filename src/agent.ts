import { reviewModel } from './modelReview'
import { api, pfetch } from './api'
import { pruneGroups, QUALITY, useStore } from './store'
import { accentSpots, aimItem, coveStrips, downlightGrid, pictureLights } from './lighting'
import { ensureWalls, fitRoom } from './plan'
import { runAiRender } from './render'
import { optionsFor, productKey, toIllustration, useIllustrations } from './illustrations'
import { cornerShot, eyeLevel, levelCamera, runBatch, setHeight } from './cameraShots'
import { setSun } from './panels/SunControls'
import { solarPosition, sunOf } from './sky'
import { FINISH_PRESETS, searchPolyHaven, textureById, useMaterials } from './materials'
import { catalogEntries } from './libraryCatalog'
import { placeObject, useCollections, useObjects } from './objects'
import { searchStock } from './illustrations'
import { itemSlots } from './catalog'
import {
  SHAPES, addMeshPart, addPart, addSlot, editMesh, booleanParts, closeModelMode, commit as studioCommit, convertToMesh, describeModel, duplicateParts, extrudeFaces,
  addCushion, fitInside, inflatePart, alignParts, anchorPoint, rimCurvePart, editLoftSections, rebuildLoft, normalizeRefImage, type LoftEdit, arrayParts, bakeParts, bevelPart, resolveSelection, exportModel, groupNames, groupParts, importModel, isolateParts, listAnchors, lockedNames, loopCutPart, makeSheet, setPartState, setPartUV, snapPart, splitFacesPart, type Anchor, compareSize, compareWithReference, deformPart, mirrorMergePart, radialArrayParts, shellPart, deleteCheckpoint, describeSelection, fitToSize, historyInfo, inUndoStep, moveStoredSelection, redoSteps, resizeStoredSelection, restoreCheckpoint, saveCheckpoint, selectOnPart, subdividePart, undoSteps, cutPartByPlane, cutPartByProfile, dropGroupToFloor, worldBox, faceByDirection, insetFaces, measureParts, mirrorKeys, mirrorParts, seatLegs, legFittings, type CopyVariant, moveVertices, setRefImage, newModel, openInModelMode, draftState, removeParts, renameSlot, saveModel, setSlotStyle,
  studioApi, updatePart as studioUpdatePart, useStudio, LIGHT_PRESETS, type CaptureCamera, type CaptureLight,
} from './modelStudio'
import { viewportApi } from './Viewport'
import * as MM from './modelMesh'
import { checkParams, modelGuide } from './modelGuide'
import { searchTools } from '../shared/modelTools'
import type { CameraSpec } from './camera'
import { goToView, saveCurrentView, uploadReference } from './references'
import { findZone } from './camera'
import { assignBand, assignSelection, assignSide, clearZones } from './modelZones'
import { pipingPart, seamPart } from './modelTrim'
import { currentProfile, rimProfileCurve } from './modelRim'
import { latticeEdit } from './modelLattice'
import { roofBaseY, roofRect, roofShape } from '../shared/roof'
import { DEFAULT_LIGHTING, DEFAULT_SIZES, KINDS, type Ceiling, type Roof, lightOf, newId, sanitizeScene, WHOLE_SCENE, type Group, type Item, type PartStyle, type ResolvedStyle, type Reference, type SavedView, type SceneData, type Vec3, sanitizeStyleExtras, MATERIALS } from '../shared/schema'

// ---------- Attachments ----------

export type Attachment =
  /** Images are kept in the project (url); file/dataUrl exist while the page is open. */
  | { id: string; name: string; kind: 'image'; url: string; file?: File; dataUrl: string }
  | { id: string; name: string; kind: 'model'; url: string }

/** The image as a File (re-downloaded from the project after a reload). */
async function attachmentFile(a: Extract<Attachment, { kind: 'image' }>): Promise<File> {
  if (a.file) return a.file
  const blob = await (await fetch(a.url)).blob()
  a.file = new File([blob], a.name, { type: blob.type || 'image/jpeg' })
  return a.file
}

const attachments = new Map<string, Attachment>()
let attCounter = 0

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']
export const ACCEPT = '.png,.jpg,.jpeg,.webp,.glb'

/** Downscales an image so the model gets enough detail without a huge payload. */
function toModelImage(file: File, max = 2048): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k)
      c.height = Math.round(img.height * k)
      const g = c.getContext('2d')!
      g.fillStyle = '#fff' // floor plans with transparency read better on white
      g.fillRect(0, 0, c.width, c.height)
      g.drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url)
      resolve(c.toDataURL('image/jpeg', 0.9))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(`Could not read ${file.name}`))
    }
    img.src = url
  })
}

/** Validates and prepares a dropped/pasted/picked file. GLB files are uploaded right away. */
export async function prepareAttachment(file: File): Promise<Attachment> {
  const id = `att_${++attCounter}`
  let a: Attachment
  if (IMAGE_TYPES.includes(file.type)) {
    if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name} is larger than 25 MB`)
    // Keep the original image in the project's attachments folder.
    const form = new FormData()
    form.append('image', file, file.name || 'image.png')
    const r = await pfetch('/api/attachments', { method: 'POST', body: form })
    const body = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(body?.error || `Could not save ${file.name}`)
    a = { id, name: file.name || 'image.png', kind: 'image', url: body.url, file, dataUrl: await toModelImage(file) }
  } else if (/\.glb$/i.test(file.name)) {
    const r = await api.uploadModel(file)
    a = { id, name: file.name, kind: 'model', url: r.url }
  } else {
    throw new Error(`${file.name}: only PNG, JPG, WEBP images and .glb models are supported`)
  }
  attachments.set(id, a)
  return a
}

// ---------- Tools (run in the browser, against the app state) ----------

type Args = Record<string, any>
const st = () => useStore.getState()

function ensureEditMode() {
  if (st().renderMode !== 'edit') st().setRenderMode('edit')
}

function apply(next: SceneData) {
  ensureEditMode()
  st().agentApply(next)
}

function toSpec(a: Args): CameraSpec {
  const view = ['fit', 'plan', 'item', 'zone', 'orbit'].includes(a?.view) ? a.view : 'fit'
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  return {
    view,
    item_id: typeof a?.item_id === 'string' ? a.item_id : undefined,
    zone: typeof a?.zone === 'string' ? a.zone : undefined,
    azimuth: num(a?.azimuth),
    elevation: num(a?.elevation),
    distance: num(a?.distance),
    target: Array.isArray(a?.target) && a.target.length === 3 && a.target.every((n: unknown) => typeof n === 'number')
      ? (a.target as [number, number, number])
      : undefined,
  }
}

const finite = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const vec3 = (v: unknown, d: Vec3): Vec3 => (Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (v as Vec3) : d)

function sceneForModel(s: SceneData) {
  const slots = st().modelSlots
  return {
    room: s.room, walls: s.walls ?? [], zones: s.zones ?? [], ceilings: s.ceilings ?? [], roofs: s.roofs ?? [],
    items: s.items.map(({ modelUrl: _m, ...rest }) => (rest.kind === 'model' && slots[rest.id] ? { ...rest, slots: slots[rest.id].map((x) => x.slot) } : rest)),
    groups: s.groups ?? [],
    lighting: s.lighting ?? null,
    references: (s.references ?? []).map(({ url: _u, ...r }) => r),
    views: (s.views ?? []).map(({ thumb: _t, ...v }) => v),
  }
}

/** Room names or ids from the model -> zone ids. "*" / "whole" means the whole space. */
function resolveZones(list: unknown): { ids: string[]; unknown: string[] } {
  const scene = st().scene
  const ids: string[] = []
  const unknown: string[] = []
  for (const raw of Array.isArray(list) ? list : []) {
    const k = String(raw).trim()
    if (k === WHOLE_SCENE || /^(whole|all|everywhere|whole space)$/i.test(k)) { ids.push(WHOLE_SCENE); continue }
    const z = findZone(scene, k)
    if (z) ids.push(z.id)
    else unknown.push(k)
  }
  // Without rooms, everything applies to the whole space.
  if (!scene.zones?.length && (ids.length || unknown.length)) return { ids: [WHOLE_SCENE], unknown: [] }
  return { ids: [...new Set(ids)], unknown }
}

/** Fetches a stored reference and returns a JPEG data URL small enough for the model. */
async function refAsDataUrl(url: string, max = 1024): Promise<string> {
  const blob = await (await fetch(url)).blob()
  const bmp = await createImageBitmap(blob)
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85)
}

function knownItems(list: unknown) {
  const ids = new Set(st().scene.items.map((i) => i.id))
  const all = Array.isArray(list) ? list.map(String) : []
  return { ok: [...new Set(all.filter((x) => ids.has(x)))], missing: all.filter((x) => !ids.has(x)) }
}

function patchScene(fn: (s: SceneData) => SceneData) {
  st().agentApply(fn(st().scene))
}

function modelItem(url: string, a: Args, fallbackName: string): Item {
  return {
    id: newId(),
    kind: 'model',
    name: typeof a.name === 'string' && a.name ? a.name.slice(0, 60) : fallbackName,
    position: vec3(a.position, [0, 0, 0]),
    rotationY: finite(a.rotationY, 0),
    size: [0, 0, 0], // fitted after the model loads
    color: '#ffffff',
    material: 'matte',
    modelUrl: url,
    targetSize: Math.min(30, Math.max(0.05, finite(a.longest_side, 1))),
  }
}

function place(a: Args) {
  return {
    ...(a.name ? { name: String(a.name).slice(0, 60) } : {}),
    ...(Array.isArray(a.position) ? { position: vec3(a.position, [0, 0, 0]) } : {}),
    ...(typeof a.rotationY === 'number' ? { rotationY: a.rotationY } : {}),
    ...(typeof a.longest_side === 'number' ? { targetSize: a.longest_side } : {}),
  }
}

/** Finish preset + explicit fields -> a part style patch. */
function stylePatch(a: Args): { style: PartStyle } | { error: string } {
  const style: PartStyle = {}
  if (a.finish) {
    const f = FINISH_PRESETS.find((p) => p.id === a.finish || p.id === String(a.finish).replace(/^gloss$/, 'gloss'))
    if (!f) return { error: `Unknown finish ${a.finish}` }
    Object.assign(style, f.style)
  }
  if (a.texture === null) Object.assign(style, { texture: undefined, scale: undefined, rotation: undefined })
  else if (typeof a.texture === 'string') {
    const t = textureById(a.texture) ?? textureById(`ph_${a.texture}`)
    if (!t) return { error: `No texture ${a.texture} in the library (see list_textures, or import_texture)` }
    Object.assign(style, { texture: t.id, color: '#ffffff', ...(a.finish || a.material ? {} : { material: t.base }) })
  }
  if (typeof a.color === 'string' && /^#[0-9a-f]{6}$/i.test(a.color)) style.color = a.color
  if (typeof a.material === 'string' && (MATERIALS as readonly string[]).includes(a.material)) style.material = a.material as PartStyle['material']
  if (typeof a.scale_cm === 'number') style.scale = a.scale_cm / 100
  for (const k of ['roughness', 'metalness', 'opacity', 'clearcoat', 'sheen', 'glow', 'bump', 'rotation', 'stretch'] as const) if (typeof a[k] === 'number') (style as any)[k] = a[k]
  if (typeof a.sheen_roughness === 'number') style.sheenRoughness = a.sheen_roughness
  if (typeof a.sheen_color === 'string' && /^#[0-9a-f]{6}$/i.test(a.sheen_color)) style.sheenColor = a.sheen_color
  if (Array.isArray(a.shift) && a.shift.length === 2 && a.shift.every((n: unknown) => typeof n === 'number')) { style.shiftU = a.shift[0]; style.shiftV = a.shift[1] }
  if (typeof a.mirror === 'boolean') style.mirror = a.mirror ? true : undefined
  const clean = sanitizeStyleExtras(style)
  return { style: { ...style, ...clean } }
}
const optVec3 = (v: unknown): Vec3 | undefined => (Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (v as Vec3) : undefined)
const numParams = (v: unknown): Record<string, number> | undefined =>
  v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, n]) => typeof n === 'number' && Number.isFinite(n)) as [string, number][]) : undefined
const pointList = (v: unknown): [number, number][] | undefined =>
  Array.isArray(v) ? v.filter((p) => Array.isArray(p) && p.length >= 2 && p.every((n: unknown) => typeof n === 'number' && Number.isFinite(n))).map((p) => [p[0], p[1]] as [number, number]).slice(0, 200) : undefined

/** A vertex region from tool arguments: { x: [min, max], y: [...], z: [...], near: { center, radius } }; null = open end. */
function regionOf(v: unknown): MM.Region | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Args
  const unknown = Object.keys(o).filter((k) => !['x', 'y', 'z', 'ax', 'ay', 'az', 'near', 'plane'].includes(k))
  if (unknown.length) throw new Error(`Unknown region key(s) ${unknown.join(', ')}. A region is {x:[min,max], y:[min,max], z:[min,max], ax/ay/az: [min,max] on the absolute value (both sides), near:{center:[x,y,z], radius}, plane:{point, normal, side, thickness}}`)
  const end = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : null)
  const rg = (r: unknown): MM.Range | undefined => (Array.isArray(r) && r.length === 2 ? [end(r[0]), end(r[1])] : undefined)
  const out: MM.Region = {}
  for (const k of ['x', 'y', 'z'] as const) { const r = rg(o[k]); if (r) out[k] = r }
  const c = optVec3(o.near?.center)
  if (c && typeof o.near?.radius === 'number') out.near = { center: c, radius: o.near.radius }
  for (const k of ['ax', 'ay', 'az'] as const) { const r = rg(o[k]); if (r) out[k] = r }
  if (o.plane) out.plane = MM.regionFromSpec('plane', o.plane).plane
  return Object.keys(out).length ? out : undefined
}
/** Part ids a tool call would change, so locked parts can be refused before anything happens. */
function touchedIds(name: string, a: Args): string[] {
  const one = (v: unknown) => (typeof v === 'string' ? [v] : [])
  const many = (v: unknown) => (Array.isArray(v) ? v.map(String) : [])
  switch (name) {
    case 'model_update_part': return Object.keys(a).some((k) => !['id', 'name', 'material', 'hidden', 'locked', 'group'].includes(k)) ? one(a.id) : []
    case 'model_remove_parts': return many(a.ids)
    case 'model_edit_mesh': return one(a.id)
    case 'model_boolean': return [...one(a.a), ...one(a.b)]
    case 'model_cut_plane': case 'model_cut_curve': return one(a.id)
    case 'model_bake': return a.all ? useStudio.getState().doc.parts.map((p) => p.id) : many(a.ids)
    case 'model_subdivide': case 'model_bevel': case 'model_shell': case 'model_deform': case 'model_loop_cut': case 'model_split_faces': case 'model_snap': case 'model_rim_curve': case 'model_edit_loft_section': case 'model_lattice': return one(a.part_id)
    case 'model_seat_legs': return many(a.leg_ids)
    case 'model_mirror': return a.merge ? one(a.part_id) : []
    case 'model_move_selection': { try { return [resolveSelection(typeof a.selection === 'string' ? a.selection : undefined).part.id] } catch { return [] } }
    case 'model_set_uv': return []
    default: return []
  }
}
function lockProblem(name: string, a: Args) {
  const ids = touchedIds(name, a)
  const locked = ids.length ? lockedNames(ids) : []
  return locked.length ? { error: `${locked.map((n) => `"${n}"`).join(', ')} ${locked.length === 1 ? 'is' : 'are'} locked, so this change was not made. Unlock with model_set_state {ids, locked:false}.` } : null
}
/** An outline for loft and sweep: [[a, b], ...] points, or {rx, rz, n} (ellipse / rounded square). */
function outlineOf(v: unknown, where: string): MM.Outline {
  if (Array.isArray(v)) {
    const pts = pointList(v)
    if (!pts || pts.length < 3 || pts.length !== v.length) throw new Error(`${where}: points must be at least 3 pairs [a, b] of numbers`)
    return pts
  }
  if (v && typeof v === 'object' && typeof (v as Args).rx === 'number' && (v as Args).rx > 0) {
    const o = v as Args
    const arc = Array.isArray(o.arc) && o.arc.length === 2 && o.arc.every((n: unknown) => typeof n === 'number') ? ([o.arc[0], o.arc[1]] as [number, number]) : undefined
    if (o.arc !== undefined && !arc) throw new Error(`${where}.arc must be [from, to] in degrees`)
    return { rx: o.rx, ...(typeof o.rz === 'number' ? { rz: o.rz } : {}), ...(typeof o.n === 'number' ? { n: o.n } : {}), ...(arc ? { arc } : {}) }
  }
  throw new Error(`${where}: give a list of points [[a,b],...] or {rx, rz, n}`)
}
/**
 * Where a reference picture comes from: image can be an attachment id (att_1), "latest" (the newest picture attached or pasted in the chat),
 * a saved reference id, a data URL, raw base64, an http(s) URL or an app path. A file path on this computer is read by the MCP server
 * before the call gets here (so it arrives as a data URL).
 */
async function referenceSource(a: Args): Promise<{ url?: string; name: string; how?: string } | { error: string }> {
  let image: unknown = a.image
  if (image === undefined) { if (a.attachment_id) image = a.attachment_id; else if (a.ref_id) image = a.ref_id; else if (a.url) image = a.url }
  if (image === undefined) return { name: 'reference' }
  if (typeof image !== 'string' || !image.trim()) return { error: 'image must be text: a file path, a data URL, base64, an attachment id, "latest" or a URL' }
  const v = image.trim()
  const fromAtt = (att: Attachment | undefined) => {
    if (!att || att.kind !== 'image') return { error: `Unknown image attachment ${v}. Attached images: ${[...attachments.values()].filter((x) => x.kind === 'image').map((x) => x.id).join(', ') || 'none'}` }
    return { url: att.dataUrl || att.url, name: att.name, how: `attachment ${att.id}` }
  }
  if (v === 'latest' || v === 'last') {
    const imgs = [...attachments.values()].filter((x) => x.kind === 'image')
    return imgs.length ? fromAtt(imgs[imgs.length - 1]) : { error: 'No picture has been attached or pasted in the chat yet. Paste one, or give a file path.' }
  }
  if (/^att_\d+$/.test(v)) return fromAtt(attachments.get(v))
  const ref = st().scene.references?.find((r) => r.id === v)
  if (ref) return { url: ref.url, name: ref.name, how: 'saved reference' }
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(v)) return { url: v, name: String(a.image_name ?? 'pasted picture'), how: 'pasted picture' }
  if (/^[A-Za-z0-9+/=\s]{200,}$/.test(v)) {
    const head = v.replace(/\s/g, '').slice(0, 8)
    const mime = head.startsWith('iVBOR') ? 'image/png' : head.startsWith('/9j/') ? 'image/jpeg' : head.startsWith('UklGR') ? 'image/webp' : head.startsWith('R0lGO') ? 'image/gif' : ''
    if (!mime) return { error: 'The base64 text is not a PNG, JPEG, WEBP or GIF picture' }
    return { url: `data:${mime};base64,${v.replace(/\s/g, '')}`, name: String(a.image_name ?? 'pasted picture'), how: 'pasted picture (base64)' }
  }
  if (/^(https?:\/\/|\/(uploads|library|files|collections|exports)\/)/.test(v)) return { url: v, name: v.split('?')[0].split('/').pop() || 'picture', how: 'url' }
  if (/^(file:|~\/|\/|[A-Za-z]:[\\/])/.test(v)) return { error: `"${v.slice(0, 80)}" looks like a file path, but only the MCP connection can read files on this computer. Attach the picture in the app (att_1), paste it, or call this through MCP.` }
  return { error: `Could not tell what image "${v.slice(0, 60)}" is. Use a file path, a data URL, base64, an attachment id (att_1), "latest", a saved reference id or a URL.` }
}
/** Sections of a loft from tool arguments: outline, position, rotation, scale (a number or [across, along]), tilt (degrees). */
function loftSectionsOf(v: unknown): MM.LoftSection[] {
  if (!Array.isArray(v) || v.length < 2) throw new Error('sections needs at least 2 items, each {outline, position, rotation, scale, tilt}')
  return v.map((x: Args, i: number) => {
    const sc = x.scale
    if (sc !== undefined && !(typeof sc === 'number' && sc > 0) && !(Array.isArray(sc) && sc.length === 2 && sc.every((n: unknown) => typeof n === 'number' && n > 0))) throw new Error(`sections[${i}].scale must be a number above 0 or [across, along]`)
    if (x.tilt !== undefined && typeof x.tilt !== 'number') throw new Error(`sections[${i}].tilt must be a number (degrees)`)
    return { outline: outlineOf(x.outline, `sections[${i}].outline`), position: optVec3(x.position), rotation: optVec3(x.rotation), ...(sc !== undefined ? { scale: sc } : {}), ...(x.tilt !== undefined ? { tilt: x.tilt } : {}) }
  })
}
/** [w, h, d] from size_cm or size_m (null = skip an axis), in meters. */
function sizeArg(a: Args, base: 'size' | 'target'): [number | null, number | null, number | null] | null {
  const read = (v: unknown, k: number) => (Array.isArray(v) && v.length === 3 && v.every((n) => n === null || (typeof n === 'number' && Number.isFinite(n) && n > 0)) ? (v.map((n) => (n === null ? null : n * k)) as [number | null, number | null, number | null]) : null)
  return read(a[`${base}_cm`], 0.01) ?? read(a[`${base}_m`], 1)
}
const dist3 = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
/** The result of a cut or boolean: where the part is now, in meters, so nobody has to recompute positions. Optionally lands it on the floor. */
function solidResult(r: any, a: Args, note: string) {
  let dropped = 0
  if (a.drop_to_floor) dropped = dropGroupToFloor([r.id], false)
  return { id: r.id, faces: r.mesh?.f.length, position: useStudio.getState().doc.parts.find((p) => p.id === r.id)?.position, world: worldBox(r.id), ...(dropped ? { dropped_by_m: dropped } : {}), note }
}
/** Collections, their product types and spaces, and what the open model still needs before model_save works. */
function modelCollectionsInfo() {
  const doc = useStudio.getState().doc
  const cols = useCollections.getState().list
  const col = cols.find((c) => c.id === doc.collection)
  const missing: string[] = []
  if (!col) missing.push('collection')
  else if (!col.editable) missing.push('collection (read-only: pick another)')
  if (!doc.category) missing.push('category (product type)')
  else if (col && !col.types.includes(doc.category)) missing.push(`category (not allowed here; use one of ${col.types.join(', ')})`)
  if (!doc.spaces.length) missing.push('spaces (at least one)')
  else if (col && doc.spaces.some((x) => !col.spaces.includes(x))) missing.push(`spaces (use only ${col.spaces.join(', ')})`)
  const editable = cols.filter((c) => c.editable)
  return {
    collections: cols.map((c) => ({ id: c.id, name: c.name, editable: c.editable, objects: c.count, types: c.types, spaces: c.spaces })),
    // Only a hint: nothing is chosen for the user. Pass it to model_save once they agree.
    ...(!col && editable.length === 1 ? { suggestion: `"${editable[0].id}" is the only editable collection. Valid categories: ${editable[0].types.join(', ')}. Valid spaces: ${editable[0].spaces.join(', ')}.` } : {}),
    valid_for_current: col ? { categories: col.types, spaces: col.spaces } : undefined,
    current: { collection: doc.collection || null, category: doc.category || null, spaces: doc.spaces },
    ready_to_save: !missing.length && doc.parts.some((p) => !p.hidden),
    missing,
    how: 'Set them with model_open or model_save (collection = id or name, category = one type, spaces = list). Ask the user if you do not know which to use.',
  }
}
/** Reads the camera argument of model_capture. Returns the camera, undefined when not given, or an error text. */
function parseCaptureCamera(v: unknown): CaptureCamera | undefined | string {
  if (v === undefined || v === null) return undefined
  const o = v as { position?: unknown; target?: unknown; fov?: unknown }
  const vec = (x: unknown): Vec3 | null => Array.isArray(x) && x.length === 3 && x.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1000) ? [x[0], x[1], x[2]] : null
  const position = vec(o?.position), target = vec(o?.target)
  if (!position || !target) return 'camera needs position [x, y, z] and target [x, y, z] in meters (y is up)'
  if (Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2]) < 0.05) return 'camera position and target are too close; move the camera at least 5 cm away from the target'
  if (o.fov !== undefined && (typeof o.fov !== 'number' || !(o.fov >= 5 && o.fov <= 120))) return 'camera.fov is the vertical field of view in degrees, 5 to 120 (default 40)'
  return { position, target, fov: typeof o.fov === 'number' ? o.fov : 40 }
}
/** Reads the light argument of model_capture: a preset plus optional overrides. */
function parseCaptureLight(v: unknown): CaptureLight | undefined | string {
  if (v === undefined || v === null) return undefined
  const o = v as Record<string, unknown>
  if (typeof o !== 'object' || Array.isArray(o)) return 'light must be an object'
  const preset = o.preset === undefined ? 'default' : String(o.preset)
  if (!(preset in LIGHT_PRESETS)) return `Unknown light preset ${preset}. Presets: ${Object.keys(LIGHT_PRESETS).join(', ')}`
  const out: CaptureLight = { ...LIGHT_PRESETS[preset] }
  for (const k of ['sun', 'ambient', 'environment'] as const) {
    if (o[k] === undefined) continue
    if (typeof o[k] !== 'number' || !(o[k] as number >= 0 && o[k] as number <= 10)) return `light.${k} must be a number from 0 to 10`
    out[k] = o[k] as number
  }
  if (o.shadows !== undefined) { if (typeof o.shadows !== 'boolean') return 'light.shadows must be true or false'; out.shadows = o.shadows }
  if (o.background !== undefined) { if (typeof o.background !== 'string' || !/^#[0-9a-f]{6}$/i.test(o.background)) return 'light.background must be a color like "#ffffff"'; out.background = o.background }
  return Object.keys(out).length ? out : undefined
}
const TOOLS: Record<string, (a: Args) => unknown | Promise<unknown>> = {
  get_scene: () => sceneForModel(st().scene),

  set_room: (a) => {
    const s = st().scene
    apply(sanitizeScene({ ...s, room: { ...s.room, ...a } }, s))
    return { ok: true, room: st().scene.room }
  },

  set_floor_plan: (a) => {
    const s = st().scene
    const next = sanitizeScene({ ...s, room: { ...s.room, ...(a.room ?? {}) }, walls: a.walls ?? [], zones: a.zones ?? [] }, s)
    apply(next)
    return { ok: true, walls: next.walls?.length ?? 0, zones: next.zones?.length ?? 0, room: next.room }
  },

  add_items: (a) => {
    const s = st().scene
    // "group" names in this call become new groups.
    const newGroups = new Map<string, Group>()
    const incoming = (Array.isArray(a.items) ? a.items : []).slice(0, 200).map((it: Args) => {
      const kind = KINDS.includes(it.kind) && it.kind !== 'model' ? it.kind : 'box'
      const { group, groupId: _g, ...rest } = it
      let gid: string | undefined
      if (typeof group === 'string' && group.trim()) {
        const key = group.trim()
        if (!newGroups.has(key)) newGroups.set(key, { id: newId('g'), name: key.slice(0, 80) })
        gid = newGroups.get(key)!.id
      }
      return { size: DEFAULT_SIZES[kind as keyof typeof DEFAULT_SIZES], ...rest, kind, id: newId(), ...(gid ? { groupId: gid } : {}) }
    })
    apply(sanitizeScene({ ...s, items: [...s.items, ...incoming], groups: [...(s.groups ?? []), ...newGroups.values()] }, s))
    return {
      added: incoming.map((i: Args) => ({ id: i.id, kind: i.kind, name: i.name ?? i.kind, ...(i.groupId ? { groupId: i.groupId } : {}) })),
      ...(newGroups.size ? { groups: [...newGroups.values()] } : {}),
    }
  },

  add_walls: (a) => {
    const s = st().scene
    const list = Array.isArray(a.walls) ? a.walls : []
    if (!list.length) return { error: 'walls is empty' }
    const next = fitRoom(sanitizeScene({ ...s, walls: [...ensureWalls(s), ...list] }, s))
    apply(next)
    return { walls: next.walls?.length ?? 0, added: list.length }
  },

  set_ceilings: (a) => {
    const s = st().scene
    const missing: string[] = []
    const ceilings: Ceiling[] = []
    for (const c of Array.isArray(a.ceilings) ? a.ceilings : []) {
      const key = typeof c.zone === 'string' ? c.zone : WHOLE_SCENE
      const z = key === WHOLE_SCENE || key === '' ? null : findZone(s, key)
      if (key !== WHOLE_SCENE && key !== '' && !z) { missing.push(key); continue }
      const { zone: _z, ...rest } = c
      ceilings.push({ ...rest, id: newId('c'), zoneId: z?.id ?? WHOLE_SCENE })
    }
    apply(sanitizeScene({ ...s, ceilings }, s))
    const out = st().scene.ceilings ?? []
    return { ok: true, ceilings: out.map((c) => ({ zoneId: c.zoneId, underside_m: c.levels.map((l) => Math.round((st().scene.room.height - l.drop) * 1000) / 1000) })), ...(missing.length ? { not_found: missing } : {}) }
  },
  set_roofs: (a) => {
    const s = st().scene
    const missing: string[] = []
    const roofs: Roof[] = []
    for (const r of Array.isArray(a.roofs) ? a.roofs : []) {
      const { zone, ...rest } = r
      const z = typeof zone === 'string' && zone ? findZone(s, zone) : undefined
      if (typeof zone === 'string' && zone && !z) { missing.push(zone); continue }
      roofs.push({ ...rest, id: newId('rf'), ...(z ? { zoneId: z.id } : {}) })
    }
    apply(sanitizeScene({ ...s, roofs }, s))
    // A roof the user asked for should be seen: leave Auto alone, but undo an earlier Hide.
    if (roofs.length && st().roofView === 'hide') st().setRoofView('auto')
    return { ok: true, roofs: (st().scene.roofs ?? []).map((r) => ({ id: r.id, type: r.type, top_m: roofShape(r, roofRect(st().scene, r), roofBaseY(st().scene)).topY })), ...(missing.length ? { not_found: missing } : {}) }
  },
  update_zones: (a) => {
    const s = st().scene
    const missing: string[] = []
    let zones = s.zones ?? []
    for (const u of Array.isArray(a.updates) ? a.updates : []) {
      const z = findZone(s, String(u.zone))
      if (!z) { missing.push(String(u.zone)); continue }
      zones = zones.map((x) => (x.id === z.id ? { ...x, ...(u.name ? { name: String(u.name) } : {}), ...(u.floorType ? { floorType: u.floorType } : {}), ...(u.floorColor ? { floorColor: u.floorColor } : {}) } : x))
    }
    apply(sanitizeScene({ ...s, zones }, s))
    return { ok: true, ...(missing.length ? { not_found: missing } : {}) }
  },

  lighting_layout: (a) => {
    const s = st().scene
    const zone = a.zone ? findZone(s, String(a.zone)) : undefined
    if (a.zone && !zone && s.zones?.length) return { error: `No room named ${a.zone}` }
    const opts = { spacing: a.spacing, margin: a.margin, lumens: a.lumens, kelvin: a.kelvin, beam: a.beam }
    let added: Item[] = []
    let removed: string[] = []
    if (a.action === 'downlights') ({ added, removed } = downlightGrid(s, zone, opts))
    else if (a.action === 'cove') ({ added } = coveStrips(s, zone, { lumensPerMeter: a.lumens, kelvin: a.kelvin }))
    else if (a.action === 'picture_lights') ({ added } = pictureLights(s, Array.isArray(a.item_ids) && a.item_ids.length ? a.item_ids : undefined))
    else if (a.action === 'accent_spots') {
      if (!Array.isArray(a.item_ids) || !a.item_ids.length) return { error: 'accent_spots needs item_ids' }
      ;({ added } = accentSpots(s, a.item_ids, opts))
    } else return { error: 'Unknown action' }
    apply({ ...s, items: [...s.items.filter((i) => !removed.includes(i.id)), ...added] })
    return { added: added.map((i) => ({ id: i.id, kind: i.kind, position: i.position })), ...(removed.length ? { replaced: removed.length } : {}) }
  },

  set_lights: (a) => {
    const s = st().scene
    const zone = a.zone ? findZone(s, String(a.zone)) : undefined
    const ids = new Set<string>(Array.isArray(a.ids) ? a.ids.map(String) : [])
    const targets = s.items.filter((i) => {
      const sp = lightOf(i)
      if (!sp) return false
      if (ids.size) return ids.has(i.id)
      if (a.circuit && sp.circuit !== a.circuit) return false
      if (zone && !(Math.abs(i.position[0] - zone.center[0]) <= zone.width / 2 && Math.abs(i.position[2] - zone.center[1]) <= zone.depth / 2)) return false
      return !!(a.circuit || zone)
    })
    if (!targets.length) return { error: 'No lights matched (give ids, a circuit or a room)' }
    const patch: Record<string, unknown> = {}
    for (const k of ['on', 'kelvin', 'lumens', 'beam', 'tilt', 'dim'] as const) if (a[k] !== undefined) patch[k] = a[k]
    if (a.set_circuit) patch.circuit = a.set_circuit
    const tids = new Set(targets.map((t) => t.id))
    apply(sanitizeScene({ ...s, items: s.items.map((i) => (tids.has(i.id) ? { ...i, light: { ...i.light, ...patch } } : i)) }, s))
    return { updated: targets.length }
  },

  aim_light: (a) => {
    const s = st().scene
    const light = s.items.find((i) => i.id === a.id)
    if (!light || !lightOf(light)) return { error: `No light ${a.id}` }
    let to: Vec3 | null = null
    if (a.target_item_id) {
      const t = s.items.find((i) => i.id === a.target_item_id)
      if (!t) return { error: `No item ${a.target_item_id}` }
      to = [t.position[0], t.position[1] + t.size[1] * 0.6, t.position[2]]
    } else if (Array.isArray(a.point)) to = vec3(a.point, [0, 0, 0])
    if (!to) return { error: 'Give target_item_id or point' }
    const aim = aimItem(light, to)
    apply({ ...s, items: s.items.map((i) => (i.id === light.id ? { ...i, rotationY: aim.rotationY, light: { ...i.light, tilt: aim.tilt } } : i)) })
    return { ok: true, rotationY: aim.rotationY, tilt: aim.tilt }
  },

  set_lighting: (a) => {
    const s = st().scene
    const l = s.lighting ?? DEFAULT_LIGHTING
    let next = { ...l }
    if (a.daylight) next.daylight = a.daylight
    if (typeof a.exposure === 'number') next.exposure = a.exposure
    if (typeof a.scene === 'string' && a.scene.trim()) {
      const name = a.scene.trim()
      let sc = next.scenes.find((x) => x.name.toLowerCase() === name.toLowerCase() || x.id === name)
      if (!sc) {
        sc = { id: newId('ls'), name: name.slice(0, 40), levels: { ...(next.scenes.find((x) => x.id === next.activeScene) ?? next.scenes[0]).levels } }
        next.scenes = [...next.scenes, sc]
      }
      if (a.levels && typeof a.levels === 'object') {
        const id = sc.id
        next.scenes = next.scenes.map((x) => (x.id === id ? { ...x, levels: { ...x.levels, ...a.levels } } : x))
      }
      next.activeScene = sc.id
    }
    const clean = sanitizeScene({ ...s, lighting: next }, s).lighting!
    apply({ ...s, lighting: clean })
    return { ok: true, daylight: clean.daylight, exposure: clean.exposure, active_scene: clean.scenes.find((x) => x.id === clean.activeScene)?.name }
  },

  group_items: (a) => {
    const s = st().scene
    const ids = new Set<string>((Array.isArray(a.ids) ? a.ids : []).map(String))
    const found = s.items.filter((i) => ids.has(i.id))
    if (found.length < 2) return { error: 'Need at least 2 existing item ids' }
    const g: Group = { id: newId('g'), name: String(a.name || 'Group').slice(0, 80) }
    apply(pruneGroups({ ...s, items: s.items.map((i) => (ids.has(i.id) ? { ...i, groupId: g.id } : i)), groups: [...(s.groups ?? []), g] }))
    return { group_id: g.id, members: found.length, ...(found.length < ids.size ? { not_found: [...ids].filter((id) => !found.some((f) => f.id === id)) } : {}) }
  },

  // ---------- Materials ----------
  set_material: (a) => {
    const s = st().scene
    const ids = new Set<string>((Array.isArray(a.item_ids) ? a.item_ids : []).map(String))
    const found = s.items.filter((i) => ids.has(i.id))
    if (!found.length) return { error: 'No items with those ids' }
    const patch = stylePatch(a)
    if ('error' in patch) return patch
    const results: Record<string, unknown> = {}
    const items = s.items.map((i) => {
      if (!ids.has(i.id)) return i
      const slots = i.kind === 'model' ? (st().modelSlots[i.id] ?? []).map((m) => m.slot) : itemSlots(i).map((x) => x.slot)
      const want = String(a.part ?? 'main')
      const pick = want === 'all' ? slots : slots.filter((x) => x === want || x === `mat:${want}` || x.toLowerCase() === want.toLowerCase())
      if (!pick.length) { results[i.id] = { error: `No part "${want}"`, parts: slots }; return i }
      const parts = { ...(i.parts ?? {}) }
      for (const slot of pick) parts[slot] = { ...(a.reset ? {} : parts[slot]), ...patch.style }
      results[i.id] = { parts: pick }
      return { ...i, parts }
    })
    apply({ ...s, items })
    return { results }
  },
  list_textures: async (a) => {
    await useMaterials.getState().load().catch(() => {})
    const cat = a.category ? String(a.category) : ''
    const lib = useMaterials.getState().list.filter((t) => !cat || t.category === cat)
      .map((t) => ({ id: t.id, name: t.name, category: t.category, tile_cm: Math.round(t.size * 100), base: t.base }))
    const q = typeof a.query === 'string' ? a.query.trim() : ''
    const ql = q.toLowerCase()
    const out: any = { library: ql ? lib.filter((t) => `${t.name} ${t.category}`.toLowerCase().includes(ql)) : lib }
    if (q) out.polyhaven = (await searchPolyHaven(q, cat).catch(() => [])).slice(0, 15).map((h) => ({ polyhaven_id: h.id, name: h.name, tile_cm: Math.round(h.size * 100), in_library: lib.some((t) => t.id === `ph_${h.id}`) }))
    return out
  },
  import_texture: async (a) => {
    // The user's own photo (a fabric weave, a leather grain): becomes a texture that keeps its proportions.
    if (a.image !== undefined || a.attachment_id !== undefined) {
      const src = await referenceSource(a)
      if ('error' in src) return { error: src.error }
      if (!src.url) return { error: 'Give image: an attachment id (att_1), "latest", or a pasted picture' }
      try {
        const blob = await (await fetch(src.url)).blob()
        const bmp = await createImageBitmap(blob)
        const aspect = bmp.width / bmp.height
        bmp.close()
        const category = ['wood', 'stone', 'tile', 'concrete', 'fabric', 'leather', 'metal', 'brick', 'other'].includes(String(a.category)) ? String(a.category) : 'fabric'
        const size = typeof a.size_cm === 'number' && a.size_cm > 0 ? a.size_cm / 100 : 0.6
        const name = String(a.name ?? src.name ?? 'My texture').replace(/\.\w+$/, '').slice(0, 60)
        const file = new File([blob], `${name}.${blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg'}`, { type: blob.type || 'image/jpeg' })
        const t = await useMaterials.getState().upload(file, { name, category: category as any, size, aspect })
        return { id: t.id, name: t.name, category: t.category, tile_cm: Math.round(t.size * 100), aspect: Math.round(aspect * 100) / 100, note: 'Use this id as texture in set_material or model_material. Add mirror:true to hide the seams of the photo, bump for relief, stretch / shift / rotation to adjust.' }
      } catch (e: any) { return { error: e?.message || String(e) } }
    }
    if (!a.polyhaven_id) return { error: 'Give polyhaven_id (a Poly Haven texture) or image (the user\'s photo: att_1, "latest")' }
    const t = await useMaterials.getState().importPolyHaven(String(a.polyhaven_id))
    return { id: t.id, name: t.name, category: t.category, tile_cm: Math.round(t.size * 100) }
  },

  // ---------- Library ----------
  library_products: (a) => {
    const ills = useIllustrations.getState().list
    const q = typeof a.query === 'string' ? a.query.toLowerCase() : ''
    const products = catalogEntries()
      .filter((e) => (!a.section || e.section === a.section) && (!q || `${e.label} ${e.section} ${e.key}`.toLowerCase().includes(q)))
      .map((e) => ({ key: e.key, name: e.label, section: e.section, size: e.size, photos: optionsFor(ills, e.key).length }))
    const mine = useObjects.getState().list
      .filter((o) => (!a.section || a.section === 'My objects') && (!q || o.name.toLowerCase().includes(q)))
      .map((o) => ({ key: `custom:${o.id}`, object_id: o.id, name: o.name, section: 'My objects', collection: o.collection, spaces: o.spaces, category: o.category, size: o.size, parts: o.slots, photos: optionsFor(ills, `custom:${o.id}`).length }))
    return { products: products.slice(0, 120), my_objects: mine }
  },
  product_photos: async (a) => {
    const key = String(a.key ?? '')
    const lib = useIllustrations.getState()
    const list = () => useIllustrations.getState().list.filter((e) => e.key === key).map((e, i) => ({ id: e.id, title: e.title, default: i === 0, creator: e.creator, license: e.license }))
    if (a.action === 'list') return { photos: list() }
    if (a.action === 'search') return { results: (await searchStock(String(a.query || key.replace(/[:_]/g, ' ')))).slice(0, 12).map((h) => ({ title: h.id, name: h.title, license: h.license, creator: h.creator })) }
    if (a.action === 'add') {
      if (!a.title) return { error: 'title (a Commons "File:..." title from search) is required' }
      await lib.importStock(key, { id: String(a.title), title: String(a.title), license: '', thumb: '' })
      return { photos: list() }
    }
    if (a.action === 'remove') { await lib.remove(String(a.photo_id)); return { photos: list() } }
    if (a.action === 'make_default') { await lib.makeDefault(String(a.photo_id)); return { photos: list() } }
    return { error: 'action must be list, search, add, remove or make_default' }
  },
  place_object: async (a) => {
    const o = useObjects.getState().list.find((x) => x.id === a.object_id)
    if (!o) return { error: `No library object ${a.object_id}` }
    const extra: Partial<Item> = {}
    if (Array.isArray(a.position) && a.position.length === 3) extra.position = a.position as Vec3
    if (typeof a.rotationY === 'number') extra.rotationY = a.rotationY
    if (st().modelMode) closeModelMode()
    const id = await placeObject(o, extra)
    return { added: id, size: o.size }
  },
  open_library: (a) => {
    st().setLibraryOpen(true, typeof a.key === 'string' ? a.key : null)
    return { ok: true }
  },

  // ---------- Model mode ----------
  model_open: async (a) => {
    if (a.object_id) await openInModelMode(String(a.object_id))
    else {
      if (a.new) newModel()
      await openInModelMode()
    }
    const warnings: string[] = []
    if (typeof a.name === 'string' || typeof a.category === 'string' || typeof a.collection === 'string' || Array.isArray(a.spaces)) {
      // Collection by id or name; type and spaces are checked against what that collection allows. Nothing is guessed: a wrong value is reported and left out.
      const cols = useCollections.getState().list
      const cur = useStudio.getState().doc
      let colId = cur.collection
      if (typeof a.collection === 'string') {
        const f = cols.find((c) => c.id === a.collection) ?? cols.find((c) => c.name.toLowerCase() === String(a.collection).toLowerCase())
        if (f) colId = f.id; else warnings.push(`No collection "${a.collection}". Ids: ${cols.map((c) => c.id).join(', ')}.`)
      }
      const col = cols.find((c) => c.id === colId)
      const changed = colId !== cur.collection
      let category = changed ? '' : cur.category
      if (typeof a.category === 'string') {
        if (!col || col.types.includes(a.category)) category = a.category
        else warnings.push(`Type "${a.category}" is not allowed in ${col.name}. Use one of: ${col.types.join(', ')}.`)
      }
      let spaces = changed ? [] : cur.spaces
      if (Array.isArray(a.spaces)) {
        const want = a.spaces.filter((x): x is string => typeof x === 'string')
        const okSp = col ? want.filter((x) => col.spaces.includes(x)) : want
        if (okSp.length < want.length) warnings.push(`Spaces not allowed in ${col?.name}: ${want.filter((x) => !okSp.includes(x)).join(', ')}. Use: ${col?.spaces.join(', ')}.`)
        spaces = okSp
      }
      studioCommit((d) => ({ ...d, ...(typeof a.name === 'string' ? { name: a.name.slice(0, 60) } : {}), collection: colId, category, spaces }))
    }
    const libraryHints = () => {
      const info = modelCollectionsInfo()
      const col = useCollections.getState().list.find((c) => c.id === useStudio.getState().doc.collection)
      return {
        library: { missing: info.missing, ready_to_save: info.ready_to_save, collection: col?.id ?? null, ...(col ? { categories: col.types, spaces: col.spaces } : { collections: info.collections.filter((c) => c.editable).map((c) => ({ id: c.id, types: c.types, spaces: c.spaces })) }), how: 'Set collection, category and spaces here (model_open) or in model_save. Ask the user which ones to use.' },
        ...(warnings.length ? { warnings } : {}),
      }
    }
    const note = draftState.note
    draftState.note = ''
    return { ...describeModel(), ...(note ? { restored_draft: note } : {}), ...libraryHints() }
  },
  model_get: (a) => {
    const d = describeModel()
    if (!a.part_id) return d
    const p = useStudio.getState().doc.parts.find((x) => x.id === a.part_id)
    if (!p) return { error: `No part ${a.part_id}` }
    if (!p.mesh) return { error: 'That part is not a mesh (use model_edit_mesh op "convert" first)' }
    // Vertices in the part's own space, optionally only those in a region, so they can be moved by index.
    const where = regionOf(a.where)
    const ids = where ? MM.selectVertices(p.mesh, where, 0) : p.mesh.v.map((_, i) => i)
    const max = Math.min(300, Math.max(1, Number(a.limit) || 150))
    return { part: p.name, ...d.parts.find((x) => x.id === p.id), matching: ids.length, vertices: ids.slice(0, max).map((i) => ({ i, p: p.mesh!.v[i] })) }
  },
  model_add_part: (a) => {
    if (!st().modelMode) return { error: 'Model mode is not open. Call model_open first.' }
    if (a.shape !== 'loft' && a.shape !== 'sweep' && !(a.shape in SHAPES)) return { error: `Unknown shape ${a.shape}. Shapes: ${[...Object.keys(SHAPES), 'loft', 'sweep'].join(', ')}` }
    if (a.shape === 'loft' || a.shape === 'sweep') {
      if (a.params && Object.keys(a.params).length) return { error: `${a.shape} has no "params". ${a.shape === 'loft' ? 'Use sections, segments, caps, axis' : 'Use path, radii, segments, caps, curve_samples'} (see model_guide topic "${a.shape}").` }
    } else {
      const bad = checkParams(a.shape, a.params)
      if (bad) return { error: bad }
      const stray = ['radius', 'height', 'width', 'depth', 'r', 'h', 'w', 'd'].filter((k) => k in a)
      if (stray.length) return { error: `Put ${stray.join(', ')} inside "params" (for ${a.shape}: ${SHAPES[a.shape as keyof typeof SHAPES].params.map((x) => x.key).join(', ')}). Top-level fields are shape, name, params, points, plane, position, rotation, scale, material.` }
    }
    if (a.material && !useStudio.getState().doc.materials[a.material]) addSlot(String(a.material))
    if (a.shape === 'loft' || a.shape === 'sweep') {
      try {
        const axis = a.axis === 'x' || a.axis === 'z' ? a.axis : 'y'
        const mesh = a.shape === 'loft'
          ? MM.loftMesh((Array.isArray(a.sections) ? a.sections : []).map((x: Args) => ({
            y: Number(x.t ?? x.y), rx: Number(x.rx ?? x.r ?? 0.1), rz: Number(x.rz ?? x.rx ?? x.r ?? 0.1), cx: Number(x.cx ?? 0), cz: Number(x.cz ?? 0),
            ...(x.n !== undefined ? { n: Number(x.n) } : {}),
            ...(Array.isArray(x.points) ? { points: pointList(x.points) } : {}),
          })), Number(a.segments ?? 32), a.caps ?? 'both', axis)
          : MM.sweepMesh((Array.isArray(a.path) ? a.path : []).filter((q: unknown) => Array.isArray(q) && q.length === 3).map((q: number[]) => [Number(q[0]), Number(q[1]), Number(q[2])] as MM.V3), (a.radii ?? 0.02) as any, Number(a.segments ?? 16), a.caps !== 'none' && a.caps !== false, Number(a.curve_samples ?? 0) || 0)
        const p = addMeshPart(String(a.name ?? (a.shape === 'loft' ? 'Loft' : 'Sweep')), mesh, { material: a.material, position: optVec3(a.position), rotation: optVec3(a.rotation) })
        return { id: p.id, name: p.name, faces: mesh.f.length, bounds: MM.bounds(mesh), note: 'Mesh vertices are in model space: the part sits at [0,0,0].' }
      } catch (e: any) { return { error: e?.message || String(e) } }
    }
    const p = addPart(a.shape, {
      name: a.name, params: numParams(a.params), points: pointList(a.points), plane: a.plane,
      position: optVec3(a.position), rotation: optVec3(a.rotation), scale: optVec3(a.scale), material: a.material,
    })
    return { id: p.id, name: p.name, position: p.position, params: p.params }
  },
  model_update_part: (a) => {
    const p = useStudio.getState().doc.parts.find((x) => x.id === a.id)
    if (!p) return { error: `No part ${a.id}` }
    if (a.params) {
      const bad = p.shape === 'mesh' ? 'This part is a mesh and has no size params. Resize it with scale, or edit it with model_edit_mesh.' : checkParams(p.shape, a.params)
      if (bad) return { error: bad }
    }
    if (a.material && !useStudio.getState().doc.materials[a.material]) addSlot(String(a.material))
    const patch: any = {}
    if (typeof a.name === 'string') patch.name = a.name.slice(0, 40)
    if (a.params) patch.params = numParams(a.params)
    if (a.points) patch.points = pointList(a.points)
    for (const k of ['position', 'rotation', 'scale'] as const) { const v = optVec3(a[k]); if (v) patch[k] = v }
    if (typeof a.material === 'string') patch.material = a.material
    if (typeof a.hidden === 'boolean') patch.hidden = a.hidden
    if (typeof a.locked === 'boolean') patch.locked = a.locked
    if (typeof a.group === 'string') patch.group = a.group.replace(/[^\w .-]/g, '').trim().slice(0, 30) || undefined
    studioUpdatePart(p.id, patch, '')
    const q = useStudio.getState().doc.parts.find((x) => x.id === p.id)!
    return { ok: true, params: q.params, position: q.position, rotation: q.rotation, scale: q.scale }
  },
  model_remove_parts: (a) => { removeParts((Array.isArray(a.ids) ? a.ids : []).map(String)); return { ok: true, parts: useStudio.getState().doc.parts.length } },
  model_copy_parts: (a) => {
    const ids = (Array.isArray(a.ids) ? a.ids : []).map(String)
    const known = new Set(useStudio.getState().doc.parts.map((p) => p.id))
    const missing = ids.filter((i) => !known.has(i))
    if (!ids.length || missing.length) return { error: missing.length ? `No part ${missing.join(', ')}` : 'ids is required' }
    const AXES = { x: 0, y: 1, z: 2 } as const
    let out
    if (a.mirror) {
      const list = (Array.isArray(a.mirror) ? a.mirror : [a.mirror]).map(String)
      const bad = list.filter((m) => !(m in AXES))
      if (bad.length) return { error: `mirror must be "x", "y" or "z" (or a list of them), got ${bad.join(', ')}` }
      const axes = list.map((m) => AXES[m as 'x' | 'y' | 'z'])
      const keys = mirrorKeys(axes)
      const variants: Record<string, CopyVariant> = {}
      if (a.copies !== undefined && (typeof a.copies !== 'object' || a.copies === null || Array.isArray(a.copies))) return { error: `copies must be an object keyed by copy: ${keys.join(', ')}` }
      for (const [k, raw] of Object.entries((a.copies ?? {}) as Record<string, any>)) {
        if (!keys.includes(k)) return { error: `copies has no "${k}". With mirror ${JSON.stringify(list)} the copies are: ${keys.join(', ')}` }
        const v: CopyVariant = {}
        if (raw?.mirror !== undefined) v.mirror = raw.mirror !== false
        if (raw?.rotate !== undefined) { v.rotate = optVec3(raw.rotate); if (!v.rotate) return { error: `copies.${k}.rotate must be [x, y, z] degrees` } }
        if (raw?.offset !== undefined) { v.offset = optVec3(raw.offset); if (!v.offset) return { error: `copies.${k}.offset must be [x, y, z] meters` } }
        if (raw?.pivot !== undefined) {
          const pv = optVec3(raw.pivot) ?? raw.pivot
          if (!(Array.isArray(pv) || ['top', 'center', 'bottom'].includes(pv))) return { error: `copies.${k}.pivot must be "top", "center", "bottom" or [x, y, z]` }
          v.pivot = pv
        }
        variants[k] = v
      }
      try { out = mirrorParts(ids, axes, Number(a.about ?? 0) || 0, variants) } catch (e: any) { return { error: e.message } }
      return { copies: out.map((p, i) => ({ id: p.id, name: p.name, copy: keys[i % keys.length], position: p.position, rotation: p.rotation, shape: p.shape })) }
    } else if (Number(a.count) > 1) {
      const off = optVec3(a.offset)
      if (!off) return { error: 'count needs an offset [x, y, z] between copies' }
      out = arrayParts(ids, Number(a.count) - 1, off)
    } else out = duplicateParts(ids, optVec3(a.offset) ?? [0.1, 0, 0.1])
    return { copies: out.map((p) => ({ id: p.id, name: p.name, position: p.position, shape: p.shape })) }
  },
  model_seat_legs: (a) => {
    const ids = (Array.isArray(a.leg_ids) ? a.leg_ids : []).map(String)
    if (!ids.length || typeof a.shell_id !== 'string') return { error: 'leg_ids (the legs) and shell_id (the part they hang from) are required' }
    try { return seatLegs(ids, a.shell_id, { sink: typeof a.sink === 'number' ? a.sink : undefined, keepFoot: typeof a.keep_foot === 'boolean' ? a.keep_foot : undefined }) } catch (e: any) { return { error: e.message } }
  },
  model_leg_fittings: (a) => {
    const ids = (Array.isArray(a.leg_ids) ? a.leg_ids : []).map(String)
    if (!ids.length) return { error: 'leg_ids is required' }
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
    const cap = a.cap === false ? false : a.cap && typeof a.cap === 'object' ? { radius: num(a.cap.radius), height: num(a.cap.height), material: typeof a.cap.material === 'string' ? a.cap.material : undefined } : undefined
    const plate = a.plate === false ? false : a.plate && typeof a.plate === 'object' ? { radius: num(a.plate.radius), thickness: num(a.plate.thickness), material: typeof a.plate.material === 'string' ? a.plate.material : undefined } : undefined
    if (cap === false && plate === false) return { error: 'Nothing to add: cap and plate are both false' }
    try { return legFittings(ids, typeof a.shell_id === 'string' ? a.shell_id : undefined, { cap, plate, sink: num(a.sink) }) } catch (e: any) { return { error: e.message } }
  },
  model_material: (a) => {
    const slot = String(a.slot ?? '').trim()
    if (!slot) return { error: 'slot is required' }
    let name = slot
    if (!useStudio.getState().doc.materials[slot]) name = addSlot(slot)
    const patch = stylePatch(a)
    if ('error' in patch) return patch
    setSlotStyle(name, patch.style as any)
    if (typeof a.rename_to === 'string' && renameSlot(name, a.rename_to)) name = a.rename_to
    return { slot: name, style: useStudio.getState().doc.materials[name] }
  },
  model_edit_mesh: (a) => {
    const id = String(a.id)
    const p = useStudio.getState().doc.parts.find((x) => x.id === id)
    if (!p) return { error: `No part ${id}` }
    if (a.op === 'convert') { const m = convertToMesh(id); return { ok: true, faces: m?.mesh?.f.length, vertices: m?.mesh?.v.length } }
    const mesh = (p.shape === 'mesh' ? p : convertToMesh(id))?.mesh
    if (!mesh) return { error: 'Could not make a mesh' }
    const faces = (Array.isArray(a.faces) ? a.faces : []).map((f: unknown) => (typeof f === 'number' ? f : faceByDirection(mesh, String(f)))).filter((f: number) => f >= 0)
    const where = regionOf(a.where)
    const soft = Math.max(0, Number(a.soft ?? 0)) || 0
    const axis = (v: unknown, d: MM.Axis): MM.Axis => (v === 'x' || v === 'y' || v === 'z' ? v : d)
    const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
    const pair = (v: unknown): [number, number] | undefined => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number') ? [v[0], v[1]] : undefined)
    const NEW_OPS = ['subdivide', 'shading', 'solidify', 'delete_faces', 'select', 'transform', 'grab', 'bevel', 'round_edges', 'bend', 'taper', 'twist', 'displace', 'relax', 'smooth_region', 'refine', 'clamp']
    if (NEW_OPS.includes(a.op)) {
      try {
        let out: unknown = {}
        if (a.op === 'select') {
          const ids = MM.selectVertices(mesh, where, soft)
          const sel = { v: ids.map((i) => mesh.v[i]), f: [] as number[][] }
          return { count: ids.length, vertices: ids.slice(0, 300), ...(ids.length ? { bounds: MM.bounds(sel) } : {}), mesh_bounds: MM.bounds(mesh) }
        }
        const run = (fn: (m: NonNullable<typeof mesh>) => NonNullable<typeof mesh>) => { const r = editMesh(id, fn, ''); if (!r) throw new Error('Could not edit the mesh') }
        switch (a.op) {
          case 'subdivide': {
            // keep_creases / crease_angle / crease_selection keep chosen folds crisp; everything else rounds off.
            const r = subdividePart(id, Number(a.levels ?? 1), { keepCreases: !!a.keep_creases, creaseAngle: typeof a.crease_angle === 'number' ? a.crease_angle : undefined, creaseSelection: typeof a.crease_selection === 'string' ? a.crease_selection : undefined })
            out = { creased_edges: r.creased_edges }; break
          }
          case 'refine': {
            if (!where) return { error: 'refine needs a where region: only the faces inside it get split' }
            let res: ReturnType<typeof MM.refineRegion> | undefined
            run((m) => { res = MM.refineRegion(m, where, Number(a.levels ?? 1)); return res.mesh })
            if (!res || !res.faces) return { error: 'No faces inside that where region' }
            out = { split_faces: res.faces, new_points: res.added }; break
          }
          case 'shading': run((m) => ({ ...m, smooth: a.smooth !== false })); break
          case 'solidify': run((m) => MM.solidify(m, Number(a.thickness ?? 0.02), Number(a.offset ?? -1))); break
          case 'delete_faces': {
            const list = faces.length ? faces : where ? MM.selectFaces(mesh, where) : []
            if (!list.length) return { error: 'Give faces (indices or "+y"...) or a where region' }
            run((m) => MM.deleteFaces(m, list)); out = { deleted: list.length }; break
          }
          case 'transform': {
            const sm = Math.min(5, Math.max(0, Math.round(Number(a.smooth ?? 0)) || 0))
            run((m) => { const t = MM.transformRegion(m, { region: where, soft, delta: optVec3(a.delta), scale: optVec3(a.scale), rotate: optVec3(a.rotate), pivot: optVec3(a.pivot) }); return sm ? MM.relax(t, { iterations: sm, region: where, soft: soft || 0.05 }) : t })
            break
          }
          case 'grab': {
            const c = optVec3(a.center)
            if (!c) return { error: 'grab needs center [x, y, z] (in the part space; see bounds in model_get)' }
            if (!a.delta && !a.scale && !a.rotate) return { error: 'grab needs delta, scale or rotate' }
            const radius = Math.max(0, Number(a.radius ?? 0)) || 0, fall = a.soft === undefined ? 0.1 : Math.max(0.001, Number(a.soft) || 0.1)
            const region: MM.Region = { near: { center: c, radius } }
            // preserve_shape (default on) smooths the pulled area afterwards (4 passes unless smooth says otherwise), so no ripples stay behind.
            const sm = typeof a.smooth === 'number' ? Math.min(12, Math.max(0, Math.round(a.smooth))) : a.preserve_shape === false ? 0 : 4
            const refine = Math.min(2, Math.max(0, Math.round(Number(a.refine ?? 0)) || 0))
            const before = MM.selectVertices(mesh, region, fall).length
            if (!before) return { error: 'No vertices near that point. Check center against the part bounds (model_get), or raise soft/radius.' }
            const reach: MM.Region = { near: { center: c, radius: radius + fall } }
            run((m) => {
              const base = refine ? MM.refineRegion(m, reach, refine).mesh : m
              const t = MM.transformRegion(base, { region, soft: fall, delta: optVec3(a.delta), scale: optVec3(a.scale), rotate: optVec3(a.rotate), pivot: optVec3(a.pivot) ?? c })
              return sm ? MM.relax(t, { iterations: sm, strength: 0.5, region, soft: fall, creaseAngle: typeof a.crease_angle === 'number' ? a.crease_angle : undefined }) : t
            })
            out = { moved_vertices: before, smoothing_passes: sm, ...(refine ? { refined: refine } : {}) }
            break
          }
          case 'bevel': run((m) => MM.bevelEdges(m, Number(a.width ?? 0.01), Number(a.segments ?? 1))); break
          case 'round_edges': run((m) => MM.roundEdges(m, Number(a.width ?? 0.01), Number(a.levels ?? 2))); break
          case 'bend': run((m) => MM.bend(m, { axis: axis(a.axis, 'y'), toward: axis(a.toward, 'z'), angle: Number(a.angle ?? 0), from: num(a.from), to: num(a.to), center: num(a.center), region: where, soft })); break
          case 'taper': run((m) => MM.taper(m, { axis: axis(a.axis, 'y'), fromScale: Number(a.from_scale ?? 1), toScale: Number(a.to_scale ?? 1), from: num(a.from), to: num(a.to), center: pair(a.center), region: where, soft })); break
          case 'twist': run((m) => MM.twist(m, { axis: axis(a.axis, 'y'), angle: Number(a.angle ?? 0), from: num(a.from), to: num(a.to), center: pair(a.center) })); break
          case 'displace': run((m) => MM.displace(m, { axis: axis(a.axis, 'y'), by: a.by === 'radial' ? 'radial' : axis(a.by, 'x'), amount: Number(a.amount ?? 0), power: num(a.power), extent: num(a.extent), signed: !!a.signed, center: pair(a.center), region: where, soft })); break
          case 'relax': run((m) => MM.relax(m, { iterations: num(a.iterations), strength: num(a.strength), region: where, soft, keepSize: !!a.keep_size, pinBorder: !!a.pin_border, pinOpenEdges: !!a.pin_open_edges, creaseAngle: num(a.crease_angle) })); break
          case 'smooth_region':
            if (!where) return { error: 'smooth_region needs a where region' }
            run((m) => MM.smoothRegion(m, { region: where, iterations: num(a.iterations), strength: num(a.strength), soft, creaseAngle: num(a.crease_angle), keepSize: !!a.keep_size })); break
          case 'clamp': run((m) => MM.clampAxis(m, { axis: axis(a.axis, 'y'), min: num(a.min), max: num(a.max), region: where, soft })); break
        }
        const m = useStudio.getState().doc.parts.find((x) => x.id === id)?.mesh
        // Smoothing reports what it did: how rough the area was before and after, and the largest move, so "nothing changed" is visible.
        let smoothing: object | undefined
        if (m && (a.op === 'relax' || a.op === 'smooth_region' || a.op === 'grab')) {
          const area = a.op === 'grab' ? ({ near: { center: optVec3(a.center) as MM.V3, radius: Math.max(0, Number(a.radius ?? 0)) + (a.soft === undefined ? 0.1 : Number(a.soft) || 0.1) } } as MM.Region) : where
          const moved = m.v.length === mesh.v.length ? Math.max(0, ...m.v.map((p, i) => Math.hypot(p[0] - mesh.v[i][0], p[1] - mesh.v[i][1], p[2] - mesh.v[i][2]))) : undefined
          const r0 = MM.roughness(mesh, area), r1 = MM.roughness(m, area)
          smoothing = { roughness_mm: [Math.round(r0 * 10000) / 10, Math.round(r1 * 10000) / 10], ...(moved !== undefined ? { max_move_mm: Math.round(moved * 10000) / 10 } : {}), ...(r1 > r0 * 0.9 && a.op !== 'grab' ? { note: 'Little changed. More iterations (up to 60), strength 0.8-1, or keep_size false remove longer waves; a crease_angle keeps folds (a shell rim is a fold) fixed.' } : {}) }
        }
        return { ok: true, faces: m?.f.length, vertices: m?.v.length, ...(m ? { bounds: MM.bounds(m) } : {}), ...(out as object), ...(smoothing ? { smoothing } : {}) }
      } catch (e: any) { return { error: e?.message || String(e) } }
    }
    if (a.op === 'extrude') { if (!faces.length) return { error: 'faces are required' }; extrudeFaces(id, faces, Number(a.distance ?? 0.05)) }
    else if (a.op === 'inset') { if (!faces.length) return { error: 'faces are required' }; insetFaces(id, faces, Number(a.amount ?? 0.02)) }
    else if (a.op === 'move_vertices') {
      const d = optVec3(a.delta)
      if (!d || !Array.isArray(a.vertices)) return { error: 'vertices and delta are required' }
      moveVertices(id, a.vertices.map(Number), d, '')
    } else return { error: `Unknown op ${a.op}. Ops: convert, extrude, inset, move_vertices, ${NEW_OPS.join(', ')}` }
    const m = useStudio.getState().doc.parts.find((x) => x.id === id)?.mesh
    return { ok: true, faces: m?.f.length, vertices: m?.v.length, faces_used: faces }
  },
  model_boolean: (a) => {
    if (a.op !== 'union' && a.op !== 'subtract' && a.op !== 'intersect') return { error: 'op must be union, subtract or intersect' }
    if (a.a === a.b) return { error: 'a and b must be different parts' }
    const r: any = booleanParts(String(a.a), String(a.b), a.op)
    if (!r) return { error: 'Unknown part ids' }
    if (r.error) return r
    return solidResult(r, a, 'Position, rotation and scale of both parts were applied. The result keeps the position of part a.')
  },
  model_cut_plane: (a) => {
    const part = useStudio.getState().doc.parts.find((x) => x.id === a.id)
    if (!part) return { error: `No part ${a.id}` }
    let point = optVec3(a.point ?? a.plane?.origin), normal = optVec3(a.normal ?? a.plane?.normal)
    if (a.axis !== undefined) {
      if (a.axis !== 'x' && a.axis !== 'y' && a.axis !== 'z') return { error: 'axis must be x, y or z' }
      if (typeof a.at !== 'number') return { error: 'axis needs at (the position of the plane on that axis, meters, model space)' }
      const i = { x: 0, y: 1, z: 2 }[a.axis as 'x' | 'y' | 'z']
      point = [0, 0, 0]; point[i] = a.at
      normal = [0, 0, 0]; normal[i] = 1
    }
    if (!point || !normal) return { error: 'Give axis + at, or point [x,y,z] + normal [x,y,z] (model space, meters)' }
    if (a.keep !== 'above' && a.keep !== 'below' && a.keep !== 'both') return { error: 'keep must be "below" (keep the side opposite the normal), "above" (the side it points to) or "both" (two parts)' }
    const r: any = cutPartByPlane(part.id, point, normal, a.keep)
    if (r?.error) return r
    const res: any = solidResult(r, a, a.keep === 'both' ? 'Two parts now: this one keeps the side the normal points to; "other" is the other side.' : 'The part keeps its position, so the rest of the model still lines up.')
    if (r.otherId) res.other = { id: r.otherId, name: useStudio.getState().doc.parts.find((p) => p.id === r.otherId)?.name, world: worldBox(r.otherId) }
    return res
  },
  model_cut_curve: (a) => {
    const part = useStudio.getState().doc.parts.find((x) => x.id === a.id)
    if (!part) return { error: `No part ${a.id}` }
    if (a.plane !== 'xy' && a.plane !== 'yz' && a.plane !== 'xz') return { error: 'plane must be "yz" (side view: scoops and notches), "xy" (front view) or "xz" (plan view)' }
    const pts = pointList(a.points)
    if (!pts || pts.length < 3) return { error: 'points needs at least 3 [a, b] pairs on that plane (model space, meters)' }
    if (a.mode !== undefined && a.mode !== 'remove' && a.mode !== 'keep') return { error: 'mode must be "remove" (default) or "keep"' }
    try {
      const r: any = cutPartByProfile(part.id, a.plane, pts, a.mode === 'keep' ? 'keep' : 'remove', a.smooth !== false)
      if (r?.error) return r
      return solidResult(r, a, 'The outline was pushed straight through the whole part. Make it bigger than the part where the cut should run out of the edge.')
    } catch (e: any) { return { error: e?.message || String(e) } }
  },
  model_drop_to_floor: (a) => {
    const ids = Array.isArray(a.ids) ? a.ids.map(String) : undefined
    const moved = dropGroupToFloor(ids, a.each !== true)
    return { moved_by_m: moved, size_m: describeModel().size_m, measure: measureParts(ids) }
  },
  model_vertices: (a) => {
    const part = useStudio.getState().doc.parts.find((x) => x.id === a.part_id)
    if (!part) return { error: `No part ${a.part_id}` }
    if (!part.mesh) return { error: 'That part is not a mesh. model_edit_mesh op "convert" makes it one.' }
    let where: MM.Region | undefined
    try { where = regionOf(a.where) } catch (e: any) { return { error: e?.message } }
    const near = optVec3(a.nearest)
    let ids = where ? MM.selectVertices(part.mesh, where, 0) : part.mesh.v.map((_, i) => i)
    if (near) ids = [...ids].sort((i, j) => dist3(part.mesh!.v[i], near) - dist3(part.mesh!.v[j], near))
    const limit = Math.min(300, Math.max(1, Number(a.limit) || 60)), skip = Math.max(0, Number(a.offset) || 0)
    return {
      part: part.name, vertices_total: part.mesh.v.length, matching: ids.length, offset: skip,
      bounds: MM.bounds(part.mesh), space: 'part space (position/rotation/scale of the part not applied)',
      vertices: ids.slice(skip, skip + limit).map((i) => ({ i, p: part.mesh!.v[i], ...(near ? { distance: Math.round(dist3(part.mesh!.v[i], near) * 1000) / 1000 } : {}) })),
    }
  },
  model_collections: () => modelCollectionsInfo(),
  model_find_tool: (a) => {
    const q = String(a.query ?? '').trim()
    if (!q) return { error: 'query is required: say what you want to do, for example "round the edges" or "four legs"' }
    const limit = Math.min(10, Math.max(1, Number(a.limit) || 5))
    const hits = searchTools(q)
    if (!hits.length) return { matches: [], note: 'No tool matches. Try other words (round, copy, cut, size, texture, import, undo), or call model_guide for the full guide.' }
    return { matches: hits.slice(0, limit).map((t) => ({ name: t.label, does: t.desc, tools: t.tools, ...(t.example ? { example: t.example } : {}), group: t.group, in_app: `${t.side} panel, ${t.tab} tab` })) }
  },
  model_loop_cut: (a) => {
    const near = optVec3(a.near)
    const at = a.at && ['x', 'y', 'z'].includes(a.at.axis) && typeof a.at.value === 'number' ? { axis: a.at.axis, value: a.at.value } : undefined
    if (a.at !== undefined && !at) return { error: 'at must be {axis: "x"|"y"|"z", value: meters in the part space}' }
    if (a.position !== undefined && !(typeof a.position === 'number' && a.position > 0 && a.position < 1)) return { error: 'position must be between 0 and 1 (along the starting edge)' }
    try {
      return loopCutPart(String(a.part_id), { edge: typeof a.edge === 'number' ? a.edge : undefined, selection: typeof a.selection === 'string' ? a.selection : undefined, near, count: typeof a.count === 'number' ? a.count : undefined, position: a.position, at })
    } catch (e: any) { return { error: e.message } }
  },
  model_split_faces: (a) => {
    let where: MM.Region | undefined
    try { where = regionOf(a.where) } catch (e: any) { return { error: e.message } }
    try { return splitFacesPart(String(a.part_id), { selection: typeof a.selection === 'string' ? a.selection : undefined, region: where, levels: typeof a.levels === 'number' ? a.levels : undefined }) } catch (e: any) { return { error: e.message } }
  },
  model_align: (a) => {
    const ids = a.all ? useStudio.getState().doc.parts.map((p) => p.id) : (Array.isArray(a.ids) ? a.ids : []).map(String)
    if (!ids.length) return { error: 'Give ids (the parts to line up), or all: true' }
    if (!['x', 'y', 'z'].includes(a.axis)) return { error: 'axis must be "x", "y" or "z"' }
    if (!['min', 'center', 'max'].includes(a.mode)) return { error: 'mode must be "min" (lowest side), "center" or "max" (highest side)' }
    const to = a.to === undefined ? 'group' : typeof a.to === 'number' ? a.to : String(a.to)
    try { return alignParts(ids, a.axis, a.mode, to) } catch (e: any) { return { error: e.message } }
  },
  model_cushion: (a) => {
    if (!st().modelMode) return { error: 'Model mode is not open. Call model_open first.' }
    const t = Number(a.thickness)
    if (!(t > 0)) return { error: 'thickness is required, in meters (a seat cushion is about 0.08-0.14)' }
    let outline: MM.CushionSpec['outline']
    if (Array.isArray(a.outline)) {
      const pts = pointList(a.outline)
      if (!pts || pts.length < 3) return { error: 'outline points must be at least 3 pairs [x, z] (plan view, +z = front)' }
      outline = pts
    } else if (a.outline && typeof a.outline === 'object' && Number(a.outline.rx) > 0 && Number(a.outline.rz) > 0) {
      const o = a.outline as Args
      const n = (k: string) => (typeof o[k] === 'number' && Number.isFinite(o[k]) ? o[k] : undefined)
      outline = { rx: o.rx, rz: o.rz, n: n('n'), flat_sides: n('flat_sides'), flat_front: n('flat_front'), flat_back: n('flat_back'), taper: n('taper'), skew: n('skew') }
    } else return { error: 'outline is required: {rx, rz} half width and half depth in meters (with n, flat_sides, flat_front, flat_back, taper, skew), or points [[x, z], ...]' }
    if (a.profile !== undefined && a.profile !== 'dome' && a.profile !== 'pillow') return { error: 'profile must be "dome" (round top) or "pillow" (flat middle, rolls off at the edge)' }
    const at = optVec3(a.at)
    try {
      if (a.material && !useStudio.getState().doc.materials[a.material]) addSlot(String(a.material))
      const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
      const r = addCushion({ outline, thickness: t, edge: num(a.edge), dome: num(a.dome), dome_bottom: num(a.dome_bottom), profile: a.profile, segments: num(a.segments), edge_steps: num(a.edge_steps), rings: num(a.rings), at }, { name: typeof a.name === 'string' ? a.name : undefined, material: a.material })
      return { ...r, note: `Bottom at y = ${at?.[1] ?? 0}. Put it in a shell with model_fit_inside {part_id: "${r.id}", container_id, gap}.` }
    } catch (e: any) { return { error: e?.message || String(e) } }
  },
  model_inflate: (a) => {
    if (a.axis !== undefined && !['x', 'y', 'z'].includes(a.axis)) return { error: 'axis must be "x", "y" or "z" (the direction the surface rises; y for a seat top)' }
    if (a.side !== undefined && a.side !== 'max' && a.side !== 'min') return { error: 'side must be "max" (the +axis side, the top for y) or "min" (the underside)' }
    if (a.profile !== undefined && a.profile !== 'dome' && a.profile !== 'pillow') return { error: 'profile must be "dome" or "pillow"' }
    if (a.keep !== undefined && !(typeof a.keep === 'number' && a.keep >= 0 && a.keep < 0.9)) return { error: 'keep must be 0 to 0.9: the outer band (share of the radius) that stays flat' }
    try { return inflatePart(String(a.part_id), { amount: Number(a.amount), axis: a.axis, side: a.side, profile: a.profile, keep: a.keep }) } catch (e: any) { return { error: e.message } }
  },
  model_fit_inside: (a) => {
    const n = (v: unknown, what: string) => { if (v === undefined) return undefined; if (typeof v === 'number' && Number.isFinite(v)) return v; throw new Error(`${what} must be a number in meters`) }
    try {
      const gap = n(a.gap, 'gap')
      if (gap !== undefined && gap < 0) return { error: 'gap must be 0 or more (meters between the cushion and the walls)' }
      return fitInside(String(a.part_id), String(a.container_id), { gap, lift: n(a.lift, 'lift'), center: a.center, shrink: a.shrink, fill: a.fill, find_seat: a.find_seat })
    } catch (e: any) { return { error: e.message } }
  },
  model_snap: (a) => {
    const anchor = (v: any, who: string): Anchor => {
      if (typeof v === 'string') v = { type: v }
      const types = ['center', 'top', 'bottom', 'left', 'right', 'front', 'back', 'corner', 'vertex', 'edge_mid', 'face_center', 'point']
      if (!v || !types.includes(v.type)) throw new Error(`${who} needs a type: ${types.join(', ')}`)
      return { type: v.type, corner: v.corner, near: optVec3(v.near), point: optVec3(v.point) }
    }
    try {
      const axes = Array.isArray(a.axes) ? a.axes.filter((x: unknown) => x === 'x' || x === 'y' || x === 'z') : undefined
      return snapPart(String(a.part_id), anchor(a.from, 'from'), String(a.to_part), anchor(a.to, 'to'), { axes, offset: optVec3(a.offset) })
    } catch (e: any) { return { error: e.message } }
  },
  model_anchors: (a) => { try { return listAnchors(String(a.part_id), optVec3(a.near)) } catch (e: any) { return { error: e.message } } },
  model_group: (a) => {
    const ids = (Array.isArray(a.ids) ? a.ids : []).map(String)
    if (!ids.length) return { error: 'ids is required' }
    const known = new Set(useStudio.getState().doc.parts.map((p) => p.id))
    const missing = ids.filter((i: string) => !known.has(i))
    if (missing.length) return { error: `No part ${missing.join(', ')}` }
    const name = groupParts(ids, typeof a.name === 'string' ? a.name : '')
    return { group: name || null, parts: ids.length, groups: groupNames(), note: name ? undefined : 'The parts left their group.' }
  },
  model_set_state: (a) => {
    const st: { hidden?: boolean; locked?: boolean; reference?: boolean } = {}
    for (const k of ['hidden', 'locked', 'reference'] as const) if (a[k] !== undefined) { if (typeof a[k] !== 'boolean') return { error: `${k} must be true or false` }; st[k] = a[k] }
    if (!Object.keys(st).length) return { error: 'Give hidden, locked or reference (true/false)' }
    if (!Array.isArray(a.ids) && typeof a.group !== 'string') return { error: 'Give ids or group' }
    try {
      const done = setPartState({ ids: Array.isArray(a.ids) ? a.ids.map(String) : undefined, group: typeof a.group === 'string' ? a.group : undefined }, st)
      return { changed: done.length, ...st, parts: useStudio.getState().doc.parts.map((p) => ({ id: p.id, name: p.name, hidden: !!p.hidden, locked: !!p.locked, ...(p.group ? { group: p.group } : {}) })) }
    } catch (e: any) { return { error: e.message } }
  },
  model_isolate: (a) => {
    if (a.clear) { const n = isolateParts(null); return { shown_again: n } }
    const ids = (Array.isArray(a.ids) ? a.ids : []).map(String)
    const groups = typeof a.group === 'string' ? useStudio.getState().doc.parts.filter((p) => p.group === a.group).map((p) => p.id) : []
    if (!ids.length && !groups.length) return { error: 'Give ids (or group) to keep visible, or clear: true to show everything again' }
    return { hidden: isolateParts([...ids, ...groups]), note: 'The others are hidden (and not saved) until model_isolate {clear:true}.' }
  },
  model_set_uv: (a) => {
    const ids = a.all ? useStudio.getState().doc.parts.map((p) => p.id) : (Array.isArray(a.ids) ? a.ids : []).map(String)
    if (!ids.length) return { error: 'Give ids, or all: true' }
    const known = new Set(useStudio.getState().doc.parts.map((p) => p.id))
    const missing = ids.filter((i: string) => !known.has(i))
    if (missing.length) return { error: `No part ${missing.join(', ')}` }
    if (a.reset) { setPartUV(ids, null); return { reset: ids.length } }
    const ax = (v: unknown, what: string) => { if (v === undefined) return undefined; if (v === 'x' || v === 'y' || v === 'z') return v; throw new Error(`${what} must be "x", "y" or "z"`) }
    const pair = (v: unknown, what: string): [number, number] | undefined => { if (v === undefined) return undefined; if (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n))) return [v[0], v[1]]; throw new Error(`${what} must be [u, v]`) }
    try {
      if (a.mode !== undefined && !['box', 'planar', 'wrap'].includes(a.mode)) return { error: 'mode must be "box" (each face on its own), "planar" (one direction for the whole part) or "wrap" (around an axis)' }
      const uv = { ...(a.mode ? { mode: a.mode } : {}), ...(ax(a.axis, 'axis') ? { axis: ax(a.axis, 'axis') } : {}), ...(ax(a.grain, 'grain') ? { grain: ax(a.grain, 'grain') } : {}), ...(typeof a.rotation === 'number' ? { rotation: a.rotation } : {}), ...(pair(a.scale, 'scale') ? { scale: pair(a.scale, 'scale') } : {}), ...(pair(a.offset, 'offset') ? { offset: pair(a.offset, 'offset') } : {}) } as any
      if (!Object.keys(uv).length) return { error: 'Give at least one of mode, axis, grain, rotation, scale, offset (or reset: true)' }
      // Keep what was set before and change only what is given.
      for (const id of ids) { const p = useStudio.getState().doc.parts.find((x) => x.id === id)!; setPartUV([id], { ...(p.uv ?? {}), ...uv }) }
      return { parts: ids.length, uv }
    } catch (e: any) { return { error: e.message } }
  },
  model_import: async (a) => {
    if (!st().modelMode) return { error: 'Model mode is not open. Call model_open first.' }
    let url: string | undefined, name = String(a.name ?? '')
    if (a.attachment_id) {
      const att = attachments.get(String(a.attachment_id))
      if (!att) return { error: `Unknown attachment ${a.attachment_id}` }
      if (att.kind !== 'model') return { error: `${att.id} is an image. Use model_reference for pictures; model_import takes .glb or .obj files.` }
      url = att.url; name = name || att.name
    } else if (typeof a.url === 'string') {
      if (!/^(https?:\/\/|\/)/.test(a.url)) return { error: 'url must be http(s) or a path served by this app (for example /uploads/...)' }
      url = a.url; name = name || a.url.split('?')[0].split('/').pop() || 'model.glb'
    } else return { error: 'Give attachment_id (a .glb attached in the app) or url (a .glb or .obj file)' }
    const file = a.format ? `x.${a.format}` : name
    if (!/\.(glb|obj)$/i.test(file)) return { error: 'Only .glb and .obj files can be imported (give format "glb" or "obj" if the name has no extension)' }
    try {
      const r = await fetch(url)
      if (!r.ok) return { error: `Could not download the file (${r.status})` }
      const size = Array.isArray(a.size_m) && a.size_m.length === 3 && a.size_m.every((n: unknown) => n === null || (typeof n === 'number' && n > 0)) ? (a.size_m as [number | null, number | null, number | null]) : undefined
      if (a.size_m !== undefined && !size) return { error: 'size_m must be [width, height, depth] in meters (null for an axis that follows the others)' }
      return await importModel(await r.arrayBuffer(), file.startsWith('x.') ? `${name.replace(/\.[^.]+$/, '')}.${a.format}` : name, {
        as: a.as === 'parts' ? 'parts' : 'reference', longestSide: typeof a.longest_side_m === 'number' ? a.longest_side_m : undefined, size,
        at: Array.isArray(a.at) && a.at.length === 2 ? [Number(a.at[0]), Number(a.at[1])] : undefined, name: typeof a.name === 'string' ? a.name : undefined,
      })
    } catch (e: any) { return { error: e?.message || String(e) } }
  },
  model_export: async (a) => {
    if (a.format !== 'glb' && a.format !== 'usdz') return { error: 'format must be "glb" or "usdz"' }
    if (!st().modelMode) return { error: 'Model mode is not open. Call model_open first.' }
    try {
      const f = await exportModel(a.format, !!a.textured)
      let bin = ''
      const bytes = new Uint8Array(f.data)
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      const r = await fetch('/api/model-exports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: f.name, data: btoa(bin) }) })
      const body = await r.json().catch(() => ({}))
      if (!r.ok) return { error: body?.error || `Could not save the file (${r.status})` }
      return { file: body.path, url: body.url, bytes: bytes.length, format: a.format, size_m: f.size_m, note: 'Saved on this computer in the exports folder. The Export buttons in Model mode download the same file.' }
    } catch (e: any) { return { error: e?.message || String(e) } }
  },

  model_bevel: (a) => {
    const width = Number(a.width)
    if (!(width > 0)) return { error: 'width is required: how far each edge is cut back, in meters (for example 0.01)' }
    const segments = Math.round(Number(a.segments ?? 1))
    if (!(segments >= 1 && segments <= 8)) return { error: 'segments must be 1 to 8 (1 = a flat chamfer, 3 or more = a round edge)' }
    try { return { ...bevelPart(String(a.part_id), width, segments, typeof a.selection === 'string' ? a.selection : undefined), note: 'Selections of this part are out of date now. A bevel that stops in the middle of a surface leaves a small bump; select whole edge loops.' } } catch (e: any) { return { error: e.message } }
  },
  model_shell: (a) => {
    const dir = a.direction ?? 'in'
    if (!['in', 'out', 'both'].includes(dir)) return { error: 'direction must be "in", "out" or "both"' }
    const part = useStudio.getState().doc.parts.find((x) => x.id === a.part_id)
    if (!part) return { error: `No part ${a.part_id}` }
    try {
      let open: number[] = []
      if (Array.isArray(a.open) && a.open.length) {
        const m = (part.shape === 'mesh' ? part : convertToMesh(part.id))?.mesh
        if (!m) return { error: 'Could not make a mesh of that part' }
        open = a.open.map((f: unknown) => (typeof f === 'number' ? f : faceByDirection(m, String(f)))).filter((f: number) => f >= 0)
      }
      if (typeof a.open_selection === 'string') {
        const r = resolveSelection(a.open_selection)
        if (r.part.id !== part.id || r.kind !== 'face') return { error: 'open_selection must be a selection of faces of this part' }
        open = [...open, ...r.items]
      }
      if (a.rim !== undefined && a.rim !== 'round' && a.rim !== 'flat') return { error: 'rim must be "round" (a rolled half-round edge) or "flat"' }
      for (const k of ['rim_thickness', 'blend'] as const) if (a[k] !== undefined && !(typeof a[k] === 'number' && a[k] > 0)) return { error: `${k} must be a number of meters above 0` }
      const before = worldBox(part.id)
      const res: any = shellPart(part.id, Number(a.thickness), dir, [...new Set(open)], { rimThickness: a.rim_thickness, blend: a.blend, round: a.rim === 'round', segments: typeof a.rim_segments === 'number' ? a.rim_segments : undefined })
      // A surface whose normals point inward makes "in" grow outward (and the reverse). Say so, with the numbers, so the caller can undo and flip.
      const after = worldBox(part.id)
      if (before && after && dir !== 'both' && !res?.error) {
        const grew = (after.size[0] + after.size[2]) - (before.size[0] + before.size[2])
        const t = Number(a.thickness) * 2
        if (dir === 'in' && grew > t * 0.6) res.warning = `direction "in" made the part ${Math.round(grew * 1000) / 10} cm wider (width + depth): the wall grew OUTWARD because this surface's normals point inward. model_undo, then repeat with direction "out".`
        else if (dir === 'out' && grew < -t * 0.6) res.warning = `direction "out" made the part ${Math.round(-grew * 1000) / 10} cm narrower: the wall grew INWARD. model_undo, then repeat with direction "in".`
      }
      return res
    } catch (e: any) { return { error: e.message } }
  },
  model_deform: (a) => {
    if (!['taper', 'bend', 'twist', 'stretch'].includes(a.type)) return { error: 'type must be "taper", "bend", "twist" or "stretch"' }
    if (!['x', 'y', 'z'].includes(a.axis)) return { error: 'axis must be "x", "y" or "z" (the direction along the part)' }
    if (typeof a.amount !== 'number' || !Number.isFinite(a.amount)) return { error: 'amount is required (taper: 0.4 = far end 60% size; bend, twist: degrees; stretch: 0.2 = 20% longer)' }
    const r = Array.isArray(a.range) && a.range.length === 2 ? ([typeof a.range[0] === 'number' ? a.range[0] : null, typeof a.range[1] === 'number' ? a.range[1] : null] as [number | null, number | null]) : undefined
    if (a.range !== undefined && !r) return { error: 'range must be [from, to] along the axis in the part space (null = open end)' }
    if (a.toward !== undefined && (!['x', 'y', 'z'].includes(a.toward) || a.toward === a.axis)) return { error: 'toward must be an axis different from axis' }
    try { return deformPart(String(a.part_id), { type: a.type, axis: a.axis, amount: a.amount, range: r, toward: a.toward, narrowAt: a.end === 'min' ? 'min' : 'max' }) } catch (e: any) { return { error: e.message } }
  },
  model_mirror: (a) => {
    if (!['x', 'y', 'z'].includes(a.axis)) return { error: 'axis must be "x" (left/right), "y" or "z" (front/back)' }
    const part = useStudio.getState().doc.parts.find((x) => x.id === a.part_id)
    if (!part) return { error: `No part ${a.part_id}` }
    const about = Number(a.about ?? 0) || 0
    try {
      if (a.merge) return { ...mirrorMergePart(part.id, a.axis, about), note: 'The part is now one mesh: the original plus its mirror image, joined along the plane. Faces flat on the plane were dropped.' }
      const out = mirrorParts([part.id], { x: 0, y: 1, z: 2 }[a.axis as 'x' | 'y' | 'z'] as 0 | 1 | 2, about)
      return { copies: out.map((p) => ({ id: p.id, name: p.name, world: worldBox(p.id) })) }
    } catch (e: any) { return { error: e.message } }
  },
  model_array: (a) => {
    const ids = (Array.isArray(a.ids) ? a.ids : typeof a.part_id === 'string' ? [a.part_id] : []).map(String)
    const known = new Set(useStudio.getState().doc.parts.map((p) => p.id))
    const missing = ids.filter((i: string) => !known.has(i))
    if (!ids.length || missing.length) return { error: missing.length ? `No part ${missing.join(', ')}` : 'ids (or part_id) is required' }
    const count = Math.round(Number(a.count))
    if (!(count >= 2 && count <= 60)) return { error: 'count must be 2 to 60 (the total, including the original)' }
    try {
      if (a.around_axis) {
        const o = a.around_axis
        if (!['x', 'y', 'z'].includes(o.axis)) return { error: 'around_axis.axis must be "x", "y" or "z"' }
        const out = radialArrayParts(ids, count, o.axis, optVec3(o.center) ?? [0, 0, 0], typeof o.angle === 'number' ? o.angle : 360)
        return { copies: out.map((p) => ({ id: p.id, name: p.name, position: p.position })) }
      }
      const off = optVec3(a.offset)
      if (!off) return { error: 'Give offset [x, y, z] (the step between copies) or around_axis {axis, center, angle}' }
      const out = arrayParts(ids, count - 1, off)
      return { copies: out.map((p) => ({ id: p.id, name: p.name, position: p.position })) }
    } catch (e: any) { return { error: e.message } }
  },
  model_compare: async (a) => {
    if (!st().modelMode) return { error: 'Model mode is not open. Call model_open first.' }
    if (a.view !== 'front' && a.view !== 'side' && a.view !== 'top') return { error: 'view must be front, side or top' }
    try {
      const r = await compareWithReference(a.view)
      const imgs = [...(r.diff ? [r.diff] : []), r.overlay, r.side_by_side]
      const names = [...(r.diff ? ['difference (green: agree, red: only the model, blue: only the picture, yellow: model outline, magenta: picture outline)'] : []), 'overlay (reference behind the model, same camera)', 'side by side (reference left, model right)']
      return { view: a.view, images: names, ...(r.score ? { score: r.score } : { score: null, score_note: 'No score: the reference picture was not found in the view (move it with model_reference offset / width_m).' }), size_m: describeModel().size_m, reference: describeModel().references[a.view], _images: imgs }
    } catch (e: any) { return { error: e?.message || String(e) } }
  },

  model_select: (a) => {
    const part = useStudio.getState().doc.parts.find((x) => x.id === a.part_id)
    if (!part) return { error: `No part ${a.part_id}` }
    const by = a.by
    if (!['box', 'sphere', 'plane', 'sharp_edges', 'boundary', 'side', 'slot', 'all'].includes(by)) return { error: 'by must be "box", "sphere", "plane", "sharp_edges", "boundary" (the open rim of a shell), "side" (inner / outer skin of a shell), "slot" (faces of a material slot) or "all"' }
    if (by === 'side' && !['inner', 'outer', 'rim'].includes(a.side)) return { error: 'side must be "inner", "outer" or "rim"' }
    const kind = by === 'side' || by === 'slot' ? 'face' : a.kind ?? (by === 'boundary' ? 'edge' : 'vertex')
    if (!['vertex', 'edge', 'face'].includes(kind)) return { error: 'kind must be "vertex", "edge" or "face"' }
    const mode = a.mode ?? 'replace'
    if (!['replace', 'add', 'subtract'].includes(mode)) return { error: 'mode must be "replace", "add" or "subtract"' }
    try {
      const region = by === 'box' || by === 'sphere' || by === 'plane' ? MM.regionFromSpec(by, a.region) : undefined
      const loop = a.loop ?? a.region?.loop ?? 'all'
      if (by === 'boundary' && !(['highest', 'lowest', 'all'].includes(loop) || Number.isInteger(loop))) return { error: 'loop must be "highest", "lowest", "all" or a loop number (the open edges form loops: the top rim, the bottom opening...)' }
      return selectOnPart(part.id, { kind, by, region, angle: typeof a.angle === 'number' ? a.angle : undefined, loop, side: by === 'side' ? a.side : undefined, slot: typeof a.slot === 'string' ? a.slot : undefined, mode, base: typeof a.selection === 'string' ? a.selection : undefined })
    } catch (e: any) { return { error: e?.message || String(e) } }
  },
  model_assign_material: (a) => {
    const partId = String(a.part_id ?? '')
    if (!useStudio.getState().doc.parts.some((p) => p.id === partId)) return { error: `No part ${partId}` }
    const slot = typeof a.slot === 'string' ? a.slot.trim() : ''
    try {
      if (a.clear) return { ...clearZones(partId, slot || undefined), note: 'Those faces use the part\'s own material again.' }
      if (!slot) return { error: 'slot is required: the material slot the faces should use (a new name creates it)' }
      const patch = stylePatch(a)
      if ('error' in patch) return patch
      const style = patch.style as Partial<ResolvedStyle>
      let r
      if (typeof a.selection === 'string') {
        if (resolveSelection(a.selection).part.id !== partId) return { error: 'That selection belongs to another part' }
        r = assignSelection(a.selection, slot, style)
      } else if (a.side) {
        if (!['inner', 'outer', 'rim'].includes(a.side)) return { error: 'side must be "inner", "outer" or "rim"' }
        r = typeof a.band_width === 'number' && a.band_width > 0 ? assignBand(partId, a.side, a.band_width, slot, style) : assignSide(partId, a.side, slot, style)
      } else return { error: 'Say which faces: side ("inner", "outer", "rim" of a shell) or selection (faces from model_select)' }
      if (Object.keys(style).length) setSlotStyle(r.slot, style)
      return { ...r, style: useStudio.getState().doc.materials[r.slot] }
    } catch (e: any) { return { error: e?.message || String(e) } }
  },
  model_seam: (a) => {
    const width = Number(a.width), depth = Number(a.depth)
    if (!(width > 0)) return { error: 'width is required: the groove width in meters (0.008 = 8 mm)' }
    if (!(depth > 0)) return { error: 'depth is required: how deep to press, in meters (0.003 = 3 mm)' }
    if (a.side !== undefined && !['inner', 'outer'].includes(a.side)) return { error: 'side must be "inner" or "outer"' }
    const path = a.path === undefined ? undefined : (Array.isArray(a.path) ? a.path : []).filter((q: unknown) => Array.isArray(q) && q.length === 3 && q.every((n) => typeof n === 'number')) as MM.V3[]
    const color = typeof a.color === 'string' && /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : undefined
    const lineSrc = (): { region?: { by: 'box' | 'sphere' | 'plane'; spec: unknown }; cutPlane?: { point: MM.V3; normal: MM.V3 } } | { error: string } => {
      const out: { region?: { by: 'box' | 'sphere' | 'plane'; spec: unknown }; cutPlane?: { point: MM.V3; normal: MM.V3 } } = {}
      if (a.by !== undefined) {
        if (!['box', 'sphere', 'plane'].includes(a.by)) return { error: 'by must be "box", "sphere" or "plane" (with region, like model_select)' }
        out.region = { by: a.by, spec: a.region }
      }
      if (a.cut_plane !== undefined) {
        const c = a.cut_plane
        if (!c || !Array.isArray(c.point) || c.point.length !== 3 || !Array.isArray(c.normal) || c.normal.length !== 3 || ![...c.point, ...c.normal].every((n: unknown) => typeof n === 'number' && Number.isFinite(n)) || !c.normal.some((n: number) => n !== 0)) return { error: 'cut_plane needs point [x,y,z] and a normal [x,y,z] that is not zero' }
        out.cutPlane = { point: c.point, normal: c.normal }
      }
      return out
    }
    const ls = lineSrc()
    if ('error' in ls) return ls
    try { return seamPart(String(a.part_id), { ...ls, path, closed: !!a.closed, selection: typeof a.selection === 'string' ? a.selection : undefined, width, depth, side: a.side, slot: typeof a.slot === 'string' && a.slot.trim() ? a.slot : undefined, style: color ? { color } : undefined }) } catch (e: any) { return { error: e?.message || String(e) } }
  },
  model_piping: (a) => {
    const radius = Number(a.radius)
    if (!(radius > 0)) return { error: 'radius is required: the cord radius in meters (0.004 = 8 mm thick)' }
    if (a.side !== undefined && !['inner', 'outer'].includes(a.side)) return { error: 'side must be "inner" or "outer"' }
    if (a.rim !== undefined && !['outer', 'inner', 'middle'].includes(a.rim)) return { error: 'rim must be "outer", "inner" or "middle"' }
    const path = a.path === undefined ? undefined : (Array.isArray(a.path) ? a.path : []).filter((q: unknown) => Array.isArray(q) && q.length === 3 && q.every((n) => typeof n === 'number')) as MM.V3[]
    const color = typeof a.color === 'string' && /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : undefined
    const lineSrc = (): { region?: { by: 'box' | 'sphere' | 'plane'; spec: unknown }; cutPlane?: { point: MM.V3; normal: MM.V3 } } | { error: string } => {
      const out: { region?: { by: 'box' | 'sphere' | 'plane'; spec: unknown }; cutPlane?: { point: MM.V3; normal: MM.V3 } } = {}
      if (a.by !== undefined) {
        if (!['box', 'sphere', 'plane'].includes(a.by)) return { error: 'by must be "box", "sphere" or "plane" (with region, like model_select)' }
        out.region = { by: a.by, spec: a.region }
      }
      if (a.cut_plane !== undefined) {
        const c = a.cut_plane
        if (!c || !Array.isArray(c.point) || c.point.length !== 3 || !Array.isArray(c.normal) || c.normal.length !== 3 || ![...c.point, ...c.normal].every((n: unknown) => typeof n === 'number' && Number.isFinite(n)) || !c.normal.some((n: number) => n !== 0)) return { error: 'cut_plane needs point [x,y,z] and a normal [x,y,z] that is not zero' }
        out.cutPlane = { point: c.point, normal: c.normal }
      }
      return out
    }
    const ls = lineSrc()
    if ('error' in ls) return ls
    try { return pipingPart(String(a.part_id), { ...ls, path, closed: !!a.closed, selection: typeof a.selection === 'string' ? a.selection : undefined, rim: a.rim, radius, offset: typeof a.offset === 'number' ? a.offset : undefined, side: a.side, slot: typeof a.slot === 'string' && a.slot.trim() ? a.slot : undefined, style: color ? { color } : undefined, name: typeof a.name === 'string' ? a.name : undefined, segments: typeof a.segments === 'number' ? Math.round(a.segments) : undefined }) } catch (e: any) { return { error: e?.message || String(e) } }
  },
  model_list_selection: (a) => {
    try { return describeSelection(typeof a.selection === 'string' ? a.selection : undefined, Math.min(300, Math.max(1, Number(a.limit) || 60)), Math.max(0, Number(a.offset) || 0)) } catch (e: any) { return { error: e.message } }
  },
  model_grow_selection: (a) => {
    try { return resizeStoredSelection(typeof a.selection === 'string' ? a.selection : undefined, Math.max(1, Math.round(Number(a.steps ?? 1)) || 1)) } catch (e: any) { return { error: e.message } }
  },
  model_shrink_selection: (a) => {
    try { return resizeStoredSelection(typeof a.selection === 'string' ? a.selection : undefined, -Math.max(1, Math.round(Number(a.steps ?? 1)) || 1)) } catch (e: any) { return { error: e.message } }
  },
  model_move_selection: (a) => {
    const delta = optVec3(a.delta)
    if (!delta) return { error: 'delta [dx, dy, dz] in meters is required' }
    const falloff = a.falloff ?? 'smooth'
    if (!['smooth', 'linear', 'sharp', 'none'].includes(falloff)) return { error: 'falloff must be "smooth", "linear", "sharp" or "none"' }
    const radius = a.radius === undefined ? 0.1 : Number(a.radius)
    if (!Number.isFinite(radius) || radius < 0) return { error: 'radius must be a number of meters >= 0 (how far the pull reaches around the selection)' }
    try { return moveStoredSelection(typeof a.selection === 'string' ? a.selection : undefined, delta, falloff, radius, Number(a.smooth ?? 0) || 0) } catch (e: any) { return { error: e.message } }
  },
  model_subdivide: (a) => {
    const level = Math.round(Number(a.level ?? 1))
    if (!(level >= 1 && level <= 3)) return { error: 'level must be 1, 2 or 3' }
    try { return subdividePart(String(a.part_id), level, { keepCreases: !!a.keep_creases, creaseAngle: typeof a.crease_angle === 'number' ? a.crease_angle : undefined, creaseSelection: typeof a.crease_selection === 'string' ? a.crease_selection : undefined }) } catch (e: any) { return { error: e.message } }
  },
  model_loft: (a) => {
    if (!st().modelMode) return { error: 'Model mode is not open. Call model_open first.' }
    try {
      const sections = loftSectionsOf(a.sections)
      const opts = { segments: Number(a.segments ?? 32), closed: !!a.closed, smooth: a.smooth, caps: a.caps !== false, open: !!a.open }
      const mesh = MM.loftSections(sections, opts)
      if (a.material && !useStudio.getState().doc.materials[a.material]) addSlot(String(a.material))
      const p = addMeshPart(String(a.name ?? 'Loft'), mesh, { material: a.material, loft: { sections, opts } })
      return { id: p.id, name: p.name, faces: mesh.f.length, sections: sections.length, bounds: MM.bounds(mesh), world: worldBox(p.id), note: 'Vertices are in model space; the part sits at [0,0,0]. Change one section later with model_edit_loft_section.' }
    } catch (e: any) { return { error: e?.message || String(e) } }
  },
  model_loft_sections: (a) => {
    const p = useStudio.getState().doc.parts.find((x) => x.id === a.part_id)
    if (!p) return { error: `No part ${a.part_id}` }
    if (!p.loft) return { error: 'This part has no loft sections (not made with model_loft, or its mesh was edited afterwards)' }
    return { part: p.name, options: p.loft.opts, sections: p.loft.sections.map((s, i) => ({ index: i, outline: Array.isArray(s.outline) ? { points: s.outline.length } : s.outline, position: s.position ?? [0, 0, 0], rotation: s.rotation ?? [0, 0, 0], tilt: s.tilt ?? 0, scale: s.scale ?? 1 })) }
  },
  model_edit_loft_section: (a) => {
    const p = useStudio.getState().doc.parts.find((x) => x.id === a.part_id)
    if (!p) return { error: `No part ${a.part_id}` }
    const which = a.section === 'all' || a.section === undefined ? 'all' : Array.isArray(a.section) ? a.section.map(Number) : Number(a.section)
    if (a.section === undefined && !a.all) return { error: 'section is required: a number, a list of numbers, or "all" (model_loft_sections lists them)' }
    try {
      const edit: LoftEdit = {}
      if (a.position !== undefined) { const v = optVec3(a.position); if (!v) return { error: 'position must be [x, y, z]' }; edit.position = v }
      if (a.rotation !== undefined) { const v = optVec3(a.rotation); if (!v) return { error: 'rotation must be [x, y, z] degrees' }; edit.rotation = v }
      if (a.scale !== undefined) { const sc = a.scale; if (typeof sc === 'number' && sc > 0) edit.scale = sc; else if (Array.isArray(sc) && sc.length === 2 && sc.every((n: unknown) => typeof n === 'number' && n > 0)) edit.scale = [sc[0], sc[1]]; else return { error: 'scale must be a number above 0, or [across, along]' } }
      for (const k of ['tilt', 'rx', 'rz', 'n'] as const) if (a[k] !== undefined) { if (typeof a[k] !== 'number') return { error: `${k} must be a number` }; (edit as any)[k] = a[k] }
      if (a.arc !== undefined) { if (!Array.isArray(a.arc) || a.arc.length !== 2 || a.arc.some((n: unknown) => typeof n !== 'number')) return { error: 'arc must be [from, to] in degrees' }; edit.arc = [a.arc[0], a.arc[1]] }
      if (a.outline !== undefined) edit.outline = outlineOf(a.outline, 'outline')
      if (a.add) {
        const ad = a.add
        edit.add = {}
        if (ad.position !== undefined) { const v = optVec3(ad.position); if (!v) return { error: 'add.position must be [x, y, z]' }; edit.add.position = v }
        if (ad.rotation !== undefined) { const v = optVec3(ad.rotation); if (!v) return { error: 'add.rotation must be [x, y, z]' }; edit.add.rotation = v }
        if (typeof ad.tilt === 'number') edit.add.tilt = ad.tilt
        if (typeof ad.scale === 'number' && ad.scale > 0) edit.add.scale = ad.scale
      }
      if (!Object.keys(edit).length) return { error: 'Nothing to change. Give position, rotation, scale, tilt, rx, rz, n, arc, outline, or add {position, rotation, tilt, scale}' }
      return editLoftSections(p.id, which as any, edit, !!a.ramp)
    } catch (e: any) { return { error: e?.message || String(e) } }
  },
  model_rim_curve: (a) => {
    const part = useStudio.getState().doc.parts.find((x) => x.id === a.part_id)
    if (!part) return { error: `No part ${a.part_id}` }
    if (a.profile !== undefined) {
      // Plain numbers instead of points: wing, back, front heights (m), front_width 0-1, wing_shift degrees.
      const pr = a.profile as Record<string, unknown>
      const n = (k: string) => (typeof pr?.[k] === 'number' && Number.isFinite(pr[k] as number) ? (pr[k] as number) : undefined)
      const cur = part.mesh ?? (part.shape === 'mesh' ? undefined : convertToMesh(part.id)?.mesh)
      if (!cur) return { error: 'That part is not a mesh' }
      const have = currentProfile(cur)
      if (!have) return { error: 'This part has no open edge (rim). Open a face first, or shell a surface that is already open.' }
      const prof = { wing: n('wing') ?? have.wing, back: n('back') ?? have.back, front: n('front') ?? have.front, frontWidth: n('front_width') ?? 0.5, wingShift: n('wing_shift') ?? 0 }
      const r = rimProfileCurve(cur, prof, a.loop === undefined ? 'highest' : a.loop)
      if (!r) return { error: 'No rim loop found (loop must be "highest", "lowest" or a loop number)' }
      try { return { profile: prof, ...rimCurvePart(part.id, r.curve, { loop: a.loop === undefined ? 'highest' : a.loop, reach: typeof a.reach === 'number' ? a.reach : 0.2, smooth: a.smooth }) } } catch (e: any) { return { error: e?.message || String(e) } }
    }
    const curve = (Array.isArray(a.curve) ? a.curve : []).filter((q: unknown) => Array.isArray(q) && q.length === 3 && q.every((n) => typeof n === 'number' && Number.isFinite(n))) as Vec3[]
    if (curve.length < 2 || curve.length !== (a.curve ?? []).length) return { error: 'Give profile {wing, back, front} (meters), or curve: it needs at least 2 points [x, y, z] (part space, meters; only the height y of the curve is used to set the rim, x and z say where)' }
    const loop = a.loop === undefined ? 'highest' : a.loop
    if (!(['highest', 'lowest', 'all'].includes(loop) || Number.isInteger(loop))) return { error: 'loop must be "highest", "lowest", "all" or a loop number' }
    if (a.mode !== undefined && a.mode !== 'absolute' && a.mode !== 'offset') return { error: 'mode must be "absolute" (curve heights are the rim heights) or "offset" (added to the rim)' }
    try { return rimCurvePart(part.id, curve, { loop, reach: typeof a.reach === 'number' ? a.reach : undefined, mode: a.mode, smooth: a.smooth }) } catch (e: any) { return { error: e?.message || String(e) } }
  },
  model_lattice: (a) => {
    const part = useStudio.getState().doc.parts.find((x) => x.id === a.part_id)
    if (!part) return { error: `No part ${a.part_id}` }
    const vec = (q: unknown) => (Array.isArray(q) && q.length === 3 && q.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (q as MM.V3) : undefined)
    if (a.grid !== undefined && !(Array.isArray(a.grid) && a.grid.length === 3 && a.grid.every((n: unknown) => typeof n === 'number'))) return { error: 'grid must be [nx, ny, nz]: control points along x, y and z (2-8 each)' }
    if (a.mirror !== undefined && !['x', 'y', 'z'].includes(a.mirror)) return { error: 'mirror must be "x", "y" or "z"' }
    const moves = (Array.isArray(a.moves) ? a.moves : []).map((m: any) => ({ at: vec(m?.at), index: vec(m?.index) as [number, number, number] | undefined, delta: m?.delta as MM.V3, radius: typeof m?.radius === 'number' ? m.radius : undefined }))
    try { return latticeEdit(part.id, { grid: a.grid, moves, mirror: a.mirror, refine: typeof a.refine === 'number' ? a.refine : undefined, list: !!a.list }) } catch (e: any) { return { error: e?.message || String(e) } }
  },
  model_sweep: (a) => {
    if (!st().modelMode) return { error: 'Model mode is not open. Call model_open first.' }
    try {
      const path = (Array.isArray(a.path) ? a.path : []).filter((q: unknown) => Array.isArray(q) && q.length === 3 && q.every((n) => typeof n === 'number')) as MM.V3[]
      if (path.length < 2) return { error: 'path needs at least 2 points [x, y, z]' }
      const sa = Array.isArray(a.scale_along) && a.scale_along.length === 2 && a.scale_along.every((n: unknown) => typeof n === 'number' && n > 0) ? (a.scale_along as [number, number]) : undefined
      if (a.scale_along !== undefined && !sa) return { error: 'scale_along must be [size factor at the start, at the end], both above 0' }
      const mesh = MM.sweepProfile(outlineOf(a.profile, 'profile'), path, { scaleAlong: sa, twist: typeof a.twist === 'number' ? a.twist : 0, closed: !!a.closed, segments: Number(a.segments ?? 24), caps: a.caps !== false, curveSamples: Number(a.curve_samples ?? 0) || 0 })
      if (a.material && !useStudio.getState().doc.materials[a.material]) addSlot(String(a.material))
      const p = addMeshPart(String(a.name ?? 'Sweep'), mesh, { material: a.material })
      return { id: p.id, name: p.name, faces: mesh.f.length, bounds: MM.bounds(mesh), world: worldBox(p.id), note: 'Vertices are in model space; the part sits at [0,0,0].' }
    } catch (e: any) { return { error: e?.message || String(e) } }
  },
  model_undo: (a) => {
    const done = undoSteps(Number(a.steps ?? 1) || 1)
    return { undone: done, ...historyInfo(), size_m: describeModel().size_m, parts: useStudio.getState().doc.parts.length, ...(done === 0 ? { note: 'Nothing to undo.' } : {}) }
  },
  model_redo: (a) => {
    const done = redoSteps(Number(a.steps ?? 1) || 1)
    return { redone: done, ...historyInfo(), size_m: describeModel().size_m, parts: useStudio.getState().doc.parts.length }
  },
  model_checkpoint: (a) => {
    try {
      if (a.delete && a.name) return { deleted: deleteCheckpoint(String(a.name)), ...historyInfo() }
      if (!a.name) return historyInfo()
      return { saved: saveCheckpoint(String(a.name)), ...historyInfo() }
    } catch (e: any) { return { error: e.message } }
  },
  model_restore: (a) => {
    if (!a.name) return { error: `Say which checkpoint to restore.`, ...historyInfo() }
    try { return { ...restoreCheckpoint(String(a.name)), restored: a.name, size_m: describeModel().size_m, ...historyInfo(), note: 'The restore is one undo step.' } } catch (e: any) { return { error: e.message, ...historyInfo() } }
  },
  model_fit_to_size: (a) => {
    const size = sizeArg(a, 'size')
    if (!size) return { error: 'Give size_cm [width, height, depth] (null keeps an axis), or size_m' }
    const ids = a.all ? undefined : Array.isArray(a.ids) ? a.ids.map(String) : typeof a.part_id === 'string' ? [a.part_id] : null
    if (ids === null) return { error: 'Give part_id, ids, or all: true' }
    if (a.mode !== undefined && a.mode !== 'stretch' && a.mode !== 'fit') return { error: 'mode must be "stretch" (each axis on its own) or "fit" (keep proportions)' }
    const known = new Set(useStudio.getState().doc.parts.map((p) => p.id))
    const missing = (ids ?? []).filter((i: string) => !known.has(i))
    if (missing.length) return { error: `No part ${missing.join(', ')}` }
    try { return fitToSize(ids, size, a.mode === 'fit' ? 'fit' : 'stretch') } catch (e: any) { return { error: e.message } }
  },

  model_bake: (a) => {
    const all = useStudio.getState().doc.parts
    const ids = a.all ? all.map((p) => p.id) : (Array.isArray(a.ids) ? a.ids : []).map(String)
    if (!ids.length) return { error: 'Give ids, or all: true' }
    const missing = ids.filter((i: string) => !all.some((p) => p.id === i))
    if (missing.length) return { error: `No part ${missing.join(', ')}` }
    const done = bakeParts(ids, { rotation: !!a.include_rotation })
    return { baked: done, skipped: ids.filter((i: string) => !done.includes(i)), note: 'Scale is now 1; sizes are real. Primitives became meshes.', size_m: describeModel().size_m }
  },
  model_measure: (a) => {
    const ids = Array.isArray(a.ids) ? a.ids.map(String) : typeof a.part_id === 'string' ? [a.part_id] : undefined
    const known = new Set(useStudio.getState().doc.parts.map((p) => p.id))
    const missing = (ids ?? []).filter((i: string) => !known.has(i))
    if (missing.length) return { error: `No part ${missing.join(', ')}` }
    const m = measureParts(ids)
    const target = sizeArg(a, 'target')
    if ((a.target_cm !== undefined || a.target_m !== undefined) && !target) return { error: 'target_cm must be [width, height, depth] with numbers above 0 or null' }
    return { ...m, ...(m.total ? { size_cm: m.total.size.map((n: number) => Math.round(n * 1000) / 10), order: '[width (x), height (y), depth (z)]' } : {}), ...(target && m.total ? { compare: compareSize(m.total.size, target) } : {}) }
  },
  model_review: (a) => {
    const t = sizeArg(a, 'target')
    if ((a.target_cm !== undefined || a.target_m !== undefined) && !t) return { error: 'target_cm must be [width, height, depth] with numbers above 0 or null' }
    return reviewModel(t ? t.map((n: number | null) => (n == null ? null : n * 100)) : null)
  },
  model_guide: (a) => modelGuide(typeof a.topic === 'string' ? a.topic : undefined),
  model_reference: async (a) => {
    if (!st().modelMode) return { error: 'Model mode is not open. Call model_open first.' }
    if (a.view !== 'front' && a.view !== 'side' && a.view !== 'top') return { error: 'view must be front, side or top' }
    const view = a.view as 'front' | 'side' | 'top'
    if (a.clear) { setRefImage(view, null); return { ok: true, cleared: view } }
    const cur = useStudio.getState().refs[view]
    const src = await referenceSource(a)
    if ('error' in src) return { error: src.error }
    if (!src.url && !cur) return { error: 'Give image (a file path, a pasted picture, an attachment id like att_1, "latest", a saved reference id or a URL) - or only change an existing picture with width_m, offset, opacity, flip' }
    const patch: Record<string, unknown> = {}
    if (src.url) {
      try { patch.url = await normalizeRefImage(src.url) } catch (e: any) { return { error: e?.message || String(e) } }
      patch.name = src.name
    }
    if (typeof a.width_m === 'number' && a.width_m > 0) patch.width = a.width_m
    else if (typeof a.scale === 'number' && a.scale > 0 && cur) patch.width = cur.width * a.scale
    if (Array.isArray(a.offset) && a.offset.length === 2 && a.offset.every((n: unknown) => typeof n === 'number')) patch.offset = a.offset
    if (typeof a.opacity === 'number') patch.opacity = a.opacity
    if (typeof a.flip === 'boolean') patch.flip = a.flip
    // Side drawings: say which way the object's front faces in the picture. The model's front is on the left of the side view, so a picture that faces right is mirrored.
    if (a.front !== undefined) {
      if (view !== 'side') return { error: 'front only applies to the side view. For other views use flip.' }
      if (a.front !== 'left' && a.front !== 'right') return { error: 'front must be "left" or "right": the side of the picture the object\'s front (the seat edge, the face) points to' }
      patch.flip = a.front === 'right'
    } else if (view === 'side' && src.url && typeof a.flip !== 'boolean' && !cur) patch.flip = true
    if (src.url && patch.width === undefined && !cur) {
      const size = describeModel().size_m
      patch.width = Math.max(0.3, view === 'side' ? size[2] : size[0]) || 1
    }
    setRefImage(view, patch as any)
    useStudio.setState({ view: { name: view, nonce: Date.now() } })
    const r = useStudio.getState().refs[view]
    return { ok: true, view, from: src.how, name: r?.name, width_m: r?.width, offset: r?.offset, opacity: r?.opacity, flip: !!r?.flip, ...(view === 'side' ? { front_faces: r?.flip ? 'right' : 'left', note: 'In the side view the front of the object must point the same way as in the picture. If it is the other way, call again with front "left" or "right".' } : {}) }
  },
  model_capture: async (a) => {
    if (!st().modelMode) return { error: 'Model mode is not open' }
    const ok = ['iso', 'front', 'side', 'top']
    const own = parseCaptureCamera(a.camera)
    if (typeof own === 'string') return { error: own }
    const light = parseCaptureLight(a.light)
    if (typeof light === 'string') return { error: light }
    const given = Array.isArray(a.views) && a.views.length
    // A camera alone gives one picture; views next to it add the preset angles.
    const asked: string[] = (given ? a.views : own ? [] : ['iso', 'front']).map(String)
    const bad = asked.filter((v) => !ok.includes(v))
    if (bad.length) return { error: `Unknown view ${bad.join(', ')}. Views: ${ok.join(', ')}` }
    const views = [...new Set(asked)].slice(0, own ? 3 : 4) as ('iso' | 'front' | 'side' | 'top')[]
    const perView = Math.min(20, Math.max(2, Number(a.timeout_s ?? 8) || 8)) * 1000
    const grid = a.grid === undefined || a.grid === false ? false : typeof a.grid_step_m === 'number' && a.grid_step_m > 0 ? a.grid_step_m : true
    const got: { view: string; url: string }[] = []
    const failed: string[] = []
    // All pictures together stay under the tool limit, so a slow tab returns what it has instead of nothing.
    const deadline = Date.now() + CAPTURE_TIMEOUT_MS - 6000
    const jobs: { name: string; run: () => Promise<string> }[] = [
      ...(own ? [{ name: 'custom', run: () => studioApi.capture(undefined, { camera: own, light, grid }) }] : []),
      ...views.map((v) => ({ name: v, run: () => studioApi.capture(v, { reference: !!a.reference, ortho: !!a.ortho || !!a.reference, grid, light }) })),
    ]
    for (const j of jobs) {
      const left = deadline - Date.now()
      if (left < 1500) { failed.push(`${j.name}: skipped, the time limit for the whole call was reached`); continue }
      try {
        // Each picture has its own time limit, so one stuck view cannot hold back the rest.
        got.push({ view: j.name, url: await withTimeout(j.run(), Math.min(perView, left), `capture of the ${j.name} view`) })
      } catch (e: any) {
        failed.push(`${j.name}: ${e?.message || e}`)
        // Put the camera, lights and selection back even if the picture never finished.
        studioApi.abort()
      }
    }
    if (!got.length) return { error: `Could not capture: ${failed.join('; ')}${document.hidden ? ' The 3D Builder tab is in the background; bring it to the front.' : ''}` }
    const d = describeModel()
    const note = `${d.name}: ${d.size_m.map((n: number) => Math.round(n * 1000) / 10).join(' x ')} cm (w x h x d)${grid ? `, grid ${typeof grid === 'number' ? Math.round(grid * 100) : 'auto'} cm` : ''}`
    const images = a.sheet ? [await makeSheet(got.map((g) => ({ label: g.view, url: g.url })), note)] : got.map((g) => g.url)
    return { views: got.map((g) => g.view), size_m: d.size_m, ...(own ? { camera: own } : {}), ...(light ? { light } : {}), ...(a.sheet ? { sheet: true } : {}), ...(failed.length ? { failed } : {}), ...(document.hidden ? { warning: 'The 3D Builder tab is in the background; pictures may be stale. Bring it to the front.' } : {}), ...(a.measure ? { measure: measureParts() } : {}), _images: images }
  },
  model_save: async (a) => {
    if (typeof a.name === 'string' || typeof a.category === 'string' || typeof a.collection === 'string' || Array.isArray(a.spaces)) {
      studioCommit((d) => ({
        ...d,
        ...(typeof a.name === 'string' ? { name: a.name.slice(0, 60) } : {}),
        ...(typeof a.category === 'string' ? { category: a.category } : {}),
        ...(typeof a.collection === 'string' ? { collection: a.collection } : {}),
        ...(Array.isArray(a.spaces) ? { spaces: a.spaces.filter((x): x is string => typeof x === 'string') } : {}),
      }))
    }
    {
      // Accept a collection name as well as its id, and say what is missing instead of failing late.
      const d0 = useStudio.getState().doc
      const cols = useCollections.getState().list
      const byName = cols.find((c) => c.id === d0.collection) ?? cols.find((c) => c.name.toLowerCase() === d0.collection.toLowerCase())
      if (byName && byName.id !== d0.collection) studioCommit((d) => ({ ...d, collection: byName.id }))
      const info = modelCollectionsInfo()
      if (info.missing.length) return { error: `Cannot save yet. Missing: ${info.missing.join('; ')}.`, ...info }
    }
    const meta = await saveModel({ addToScene: !!a.add_to_scene, asNew: !!a.as_new })
    const placed = a.add_to_scene ? st().scene.items[st().scene.items.length - 1]?.id : undefined
    return { object_id: meta.id, name: meta.name, size: meta.size, ...(placed ? { placed_item: placed } : {}) }
  },
  model_close: () => { closeModelMode(); return { ok: true } },
  set_illustration: (a) => {
    const s = st().scene
    const list = useIllustrations.getState().list
    const choice = String(a.choice ?? '').trim().toLowerCase()
    const pick = (key: string) => {
      const opts = optionsFor(list, key)
      const n = Number(choice)
      return Number.isInteger(n) && n >= 1 && n <= opts.length ? toIllustration(opts[n - 1]) : null
    }
    const optionNames = (key: string) => optionsFor(list, key).map((e, i) => `${i + 1}: ${e.title}`)
    if (a.group_id) {
      const g = s.groups?.find((x) => x.id === a.group_id)
      if (!g) return { error: `No group ${a.group_id}` }
      const key = productKey(s.items.find((i) => i.groupId === g.id) ?? { kind: 'cabinet' })
      const ill = choice === 'none' || choice === 'default' ? undefined : pick(key)
      if (ill === null) return { error: `Pick an option 1-${optionsFor(list, key).length}`, options: optionNames(key) }
      apply({ ...s, groups: (s.groups ?? []).map((x) => (x.id === g.id ? (ill ? { ...x, illustration: ill } : (({ illustration: _i, ...rest }) => rest)(x)) : x)) })
      return { ok: true, group: g.name, illustration: ill?.label ?? 'members use their own', options: optionNames(key) }
    }
    const ids = new Set<string>((Array.isArray(a.item_ids) ? a.item_ids : []).map(String))
    const found = s.items.filter((i) => ids.has(i.id))
    if (!found.length) return { error: 'Pass item_ids or group_id' }
    const results: Record<string, unknown> = {}
    const items = s.items.map((i) => {
      if (!ids.has(i.id)) return i
      const key = productKey(i)
      const ill = choice === 'none' ? null : choice === 'default' ? undefined : pick(key)
      if (ill === null && choice !== 'none') { results[i.id] = { error: 'no such option', options: optionNames(key) }; return i }
      results[i.id] = { illustration: ill === null ? 'off' : ill?.label ?? 'default', options: optionNames(key) }
      return { ...i, illustration: ill }
    })
    apply({ ...s, items })
    return { updated: found.length, results }
  },
  convert_to_cabinet: (a) => {
    const s = st().scene
    const ids = Array.isArray(a.ids) && a.ids.length ? a.ids.map(String) : a.group_id ? s.items.filter((i) => i.groupId === a.group_id).map((i) => i.id) : st().selectedIds
    if (!ids.length) return { error: 'Pass group_id or ids' }
    const r = st().convertToCabinet(ids)
    return 'error' in r ? r : { ok: true, item_id: r.id, ...r.stats, note: 'Open it with Cabinet Mode in the inspector to edit bays, doors, shelves and drawers.' }
  },
  ungroup: (a) => {
    const s = st().scene
    if (!s.groups?.some((g) => g.id === a.group_id)) return { error: `No group ${a.group_id}` }
    apply(pruneGroups({ ...s, items: s.items.map((i) => (i.groupId === a.group_id ? (({ groupId: _g, ...rest }) => rest)(i) : i)) }))
    if (st().selectedGroupId === a.group_id) st().select(null)
    return { ok: true }
  },

  move_group: (a) => {
    const s = st().scene
    const g = s.groups?.find((x) => x.id === a.group_id)
    if (!g) return { error: `No group ${a.group_id}` }
    const members = s.items.filter((i) => i.groupId === g.id)
    const off = vec3(a.offset, [0, 0, 0])
    const deg = finite(a.rotate, 0)
    const xs = members.map((m) => m.position[0]), zs = members.map((m) => m.position[2])
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2
    const c = Math.cos((deg * Math.PI) / 180), sn = Math.sin((deg * Math.PI) / 180)
    const r = (n: number) => Math.round(n * 1000) / 1000
    const moved = new Map(members.map((m) => {
      const dx = m.position[0] - cx, dz = m.position[2] - cz
      return [m.id, {
        position: [r(cx + dx * c + dz * sn + off[0]), r(m.position[1] + off[1]), r(cz - dx * sn + dz * c + off[2])] as Vec3,
        rotationY: r(m.rotationY + deg),
      }]
    }))
    apply({
      ...s,
      items: s.items.map((i) => (moved.has(i.id) ? { ...i, ...moved.get(i.id)! } : i)),
      groups: typeof a.name === 'string' && a.name.trim() ? s.groups!.map((x) => (x.id === g.id ? { ...x, name: a.name.trim().slice(0, 80) } : x)) : s.groups,
    })
    return { ok: true, members: members.length }
  },

  update_items: (a) => {
    const s = st().scene
    const patches = new Map<string, Args>((Array.isArray(a.updates) ? a.updates : []).map((u: Args) => [String(u.id), u]))
    const missing = [...patches.keys()].filter((id) => !s.items.some((i) => i.id === id))
    const items = s.items.map((i) => {
      const p = patches.get(i.id)
      if (!p) return i
      const { id: _id, kind: _kind, modelUrl: _u, parts, ...rest } = p
      // Part overrides merge with existing ones; pass null for a slot to reset it.
      const merged = parts && typeof parts === 'object' ? { ...(i.parts ?? {}), ...parts } : i.parts
      for (const k of Object.keys(merged ?? {})) if (merged![k] === null) delete merged![k]
      return { ...i, ...rest, ...(merged ? { parts: merged } : {}) }
    })
    apply(sanitizeScene({ ...s, items }, s))
    return { updated: patches.size - missing.length, ...(missing.length ? { not_found: missing } : {}) }
  },

  delete_items: (a) => {
    const s = st().scene
    const ids = new Set<string>((Array.isArray(a.ids) ? a.ids : []).map(String))
    const items = s.items.filter((i) => !ids.has(i.id))
    apply(pruneGroups({ ...s, items }))
    if (st().selectedId && ids.has(st().selectedId!)) st().select(null)
    return { deleted: s.items.length - items.length }
  },

  clear_scene: (a) => {
    const s = st().scene
    st().select(null)
    // References and pinned views are inspiration, not geometry: keep them.
    apply({
      room: s.room,
      items: a.include_models ? [] : s.items.filter((i) => i.kind === 'model').map(({ groupId: _g, ...rest }) => rest),
      ...(s.references ? { references: s.references } : {}),
      ...(s.views ? { views: s.views } : {}),
    })
    return { ok: true }
  },

  select_item: (a) => {
    const id = a.id ?? null
    if (id && st().scene.groups?.some((g) => g.id === id)) {
      ensureEditMode()
      st().selectGroup(id)
      return { ok: true }
    }
    if (id && !st().scene.items.some((i) => i.id === id)) return { error: `No item with id ${id}` }
    ensureEditMode()
    st().select(id)
    return { ok: true }
  },

  set_camera: (a) => {
    const spec = toSpec(a)
    if (spec.view === 'item' && !st().scene.items.some((i) => i.id === spec.item_id)) return { error: `No item with id ${spec.item_id}` }
    if (typeof a.lens === 'number') st().setLens(a.lens)
    st().setCamera(spec)
    return { ok: true, lens: st().lens }
  },
  camera_shot: async (a) => {
    if (typeof a.lens === 'number') st().setLens(a.lens)
    if (a.shot === 'eye_level') eyeLevel(typeof a.height === 'number' ? a.height : 1.5)
    else if (a.shot === 'height') { if (typeof a.height !== 'number') return { error: 'height is required' }; setHeight(a.height) }
    else if (a.shot === 'straighten') levelCamera()
    else if (a.shot === 'corner') {
      const z = findZone(st().scene, a.zone)
      if (!z) return { error: `No room ${a.zone}` }
      cornerShot(z, (([1, 2, 3, 4].includes(a.corner) ? a.corner : 1) - 1) as 0 | 1 | 2 | 3, typeof a.height === 'number' ? a.height : 1.5)
    } else return { error: 'shot must be eye_level, corner, height or straighten' }
    await new Promise((r) => setTimeout(r, 80))
    return { ok: true, camera: viewportApi.cameraState(), lens: st().lens }
  },
  render_batch: async (a) => {
    const ids: string[] = Array.isArray(a.view_ids) ? a.view_ids.map(String) : []
    const views = (st().scene.views ?? []).filter((v) => ids.includes(v.id))
    if (!views.length) return { error: 'No saved cameras with those ids' }
    const types: string[] = Array.isArray(a.types) ? a.types : []
    st().setLeftTab('camera')
    const results = await runBatch(views, { ai: types.includes('ai'), pathtrace: types.includes('pathtrace'), samples: a.samples, quality: a.quality, style: a.style })
    return { results, note: 'Renders are saved in the media library.' }
  },

  set_wall_mode: (a) => {
    if (!['up', 'cutaway', 'half', 'down'].includes(a.mode)) return { error: 'mode must be up, cutaway, half or down' }
    st().setWallMode(a.mode)
    return { ok: true }
  },

  capture_view: async (a) => {
    const views: CameraSpec[] = (Array.isArray(a.views) ? a.views : []).slice(0, 4).map(toSpec)
    const walls = ['up', 'cutaway', 'half', 'down'].includes(a.walls) ? a.walls : undefined
    const shots = await viewportApi.captureViews(views, { annotate: !!a.annotate, walls })
    const images = shots.flatMap((s) => (s.image ? [s.image] : []))
    if (!images.length) return { error: shots.map((s) => s.error).filter(Boolean).join('; ') || 'Nothing was captured' }
    return {
      views: shots.map((s, i) => ({ index: i + 1, ...(s.error ? { error: s.error } : { camera: s.pose }), ...(s.legend ? { numbers: s.legend } : {}) })),
      _images: images,
    }
  },

  import_model: (a) => {
    const att = attachments.get(String(a.attachment_id))
    if (!att) return { error: `Unknown attachment ${a.attachment_id}` }
    if (att.kind !== 'model') return { error: `${att.id} is an image, not a .glb model. Use tripo_image_to_3d to make a model from it.` }
    const s = st().scene
    const item = modelItem(att.url, a, att.name.replace(/\.glb$/i, ''))
    apply({ ...s, items: [...s.items, item] })
    return { added: item.id }
  },

  tripo_image_to_3d: async (a) => {
    if (!st().config?.tripo) return { error: 'Tripo Studio is not connected. Ask the user to connect it in Settings.' }
    let file: File
    let label: string
    if (a.ref_id) {
      const ref = st().scene.references?.find((r) => r.id === a.ref_id)
      if (!ref) return { error: `No reference ${a.ref_id}` }
      const blob = await (await fetch(ref.url)).blob()
      file = new File([blob], `${ref.name}.jpg`, { type: blob.type || 'image/jpeg' })
      label = ref.name
    } else {
      const att = attachments.get(String(a.attachment_id))
      if (!att) return { error: `Unknown attachment ${a.attachment_id}` }
      if (att.kind !== 'image') return { error: `${att.id} is not an image` }
      file = await attachmentFile(att)
      label = att.name
    }
    const { taskId } = await api.tripoFromImage(file)
    st().upsertTask({ id: taskId, label: a.name || label, status: 'queued', progress: 0, place: place(a) })
    st().setLeftTab('library')
    return { started: taskId, note: 'Runs in the background; the model is added to the scene when ready.' }
  },

  tripo_text_to_3d: async (a) => {
    if (!st().config?.tripo) return { error: 'Tripo Studio is not connected. Ask the user to connect it in Settings.' }
    const prompt = String(a.prompt || '').trim()
    if (!prompt) return { error: 'prompt is required' }
    const { taskId } = await api.tripoFromText(prompt)
    st().upsertTask({ id: taskId, label: a.name || prompt.slice(0, 40), status: 'queued', progress: 0, place: place(a) })
    st().setLeftTab('library')
    return { started: taskId, note: 'Runs in the background; the model is added to the scene when ready.' }
  },

  add_reference: async (a) => {
    const att = attachments.get(String(a.attachment_id))
    if (!att) return { error: `Unknown attachment ${a.attachment_id}` }
    if (att.kind !== 'image') return { error: `${att.id} is not an image` }
    const items = knownItems(a.items)
    const { ids, unknown } = Array.isArray(a.zones) && a.zones.length ? resolveZones(a.zones) : { ids: items.ok.length ? [] : resolveZones(['*']).ids, unknown: [] as string[] }
    const url = await uploadReference(await attachmentFile(att))
    const ref: Reference = {
      id: newId('ref'), name: String(a.name || att.name.replace(/\.[a-z]+$/i, '')).slice(0, 60), url, note: String(a.note ?? '').slice(0, 400), zones: ids,
      ...(items.ok.length ? { items: items.ok } : {}),
    }
    patchScene((s) => ({ ...s, references: [...(s.references ?? []), ref] }))
    st().setLeftTab('references')
    return { added: ref.id, pinned_to: ids, ...(items.ok.length ? { objects: items.ok } : {}), ...(unknown.length ? { unknown_rooms: unknown } : {}), ...(items.missing.length ? { unknown_items: items.missing } : {}) }
  },

  update_reference: (a) => {
    const ref = st().scene.references?.find((r) => r.id === a.ref_id)
    if (!ref) return { error: `No reference ${a.ref_id}` }
    const z = a.zones !== undefined ? resolveZones(a.zones) : null
    const items = a.items !== undefined ? knownItems(a.items) : null
    patchScene((s) => ({
      ...s,
      references: (s.references ?? []).map((r) => r.id !== ref.id ? r : {
        ...r,
        ...(typeof a.name === 'string' ? { name: a.name.slice(0, 60) } : {}),
        ...(typeof a.note === 'string' ? { note: a.note.slice(0, 400) } : {}),
        ...(z ? { zones: z.ids } : {}),
        ...(items ? { items: items.ok } : {}),
      }),
    }))
    return { ok: true, ...(z?.unknown.length ? { unknown_rooms: z.unknown } : {}), ...(items?.missing.length ? { unknown_items: items.missing } : {}) }
  },

  remove_reference: (a) => {
    if (!st().scene.references?.some((r) => r.id === a.ref_id)) return { error: `No reference ${a.ref_id}` }
    patchScene((s) => ({
      ...s,
      references: (s.references ?? []).filter((r) => r.id !== a.ref_id),
      views: (s.views ?? []).map((v) => ({ ...v, refIds: v.refIds.filter((x) => x !== a.ref_id) })),
    }))
    return { ok: true }
  },

  view_references: async (a) => {
    const scene = st().scene
    const all = scene.references ?? []
    let refs: Reference[] = []
    if (Array.isArray(a.ref_ids) && a.ref_ids.length) refs = all.filter((r) => a.ref_ids.includes(r.id))
    else if (a.item_id) {
      if (!scene.items.some((i) => i.id === a.item_id)) return { error: `No item ${a.item_id}` }
      refs = all.filter((r) => r.items?.includes(a.item_id))
    } else if (a.zone) {
      const z = findZone(scene, String(a.zone))
      if (!z && scene.zones?.length) return { error: `No room named ${a.zone}` }
      refs = all.filter((r) => r.zones.includes(WHOLE_SCENE) || (z ? r.zones.includes(z.id) : false))
    } else refs = all
    if (!refs.length) return { references: [], note: 'No references for this request.' }
    refs = refs.slice(0, 6)
    const images = await Promise.all(refs.map((r) => refAsDataUrl(r.url)))
    return { references: refs.map(({ url: _u, ...r }, i) => ({ image: i + 1, ...r })), _images: images }
  },

  save_view: async (a) => {
    if (a.camera) {
      st().setCamera(toSpec(a.camera))
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    }
    const known = new Set((st().scene.references ?? []).map((r) => r.id))
    const refIds = (Array.isArray(a.ref_ids) ? a.ref_ids : []).filter((id: string) => known.has(id))
    if (typeof a.lens === 'number') st().setLens(a.lens)
    const v = await saveCurrentView(String(a.name || 'View'), refIds, { silent: true })
    if (!v) return { error: 'Could not read the camera' }
    st().setLeftTab('references')
    return { saved: v.id, position: v.position, target: v.target, ref_ids: refIds }
  },

  update_view: async (a) => {
    const v = st().scene.views?.find((x) => x.id === a.view_id)
    if (!v) return { error: `No saved view ${a.view_id}` }
    const known = new Set((st().scene.references ?? []).map((r) => r.id))
    let pose: Partial<SavedView> = {}
    if (a.recapture) {
      const cam = viewportApi.cameraState()
      const shots = await viewportApi.captureViews([], { maxWidth: 320 })
      if (cam) pose = { position: cam.position, target: cam.target, lens: st().lens, thumb: shots[0]?.image ?? v.thumb }
    }
    patchScene((s) => ({
      ...s,
      views: (s.views ?? []).map((x) => x.id !== v.id ? x : {
        ...x,
        ...pose,
        ...(typeof a.name === 'string' ? { name: a.name.slice(0, 60) } : {}),
        ...(typeof a.lens === 'number' ? { lens: Math.round(Math.min(135, Math.max(12, a.lens))) } : {}),
        ...(Array.isArray(a.ref_ids) ? { refIds: a.ref_ids.filter((id: string) => known.has(id)) } : {}),
      }),
    }))
    return { ok: true }
  },

  go_to_view: (a) => {
    const v = st().scene.views?.find((x) => x.id === a.view_id)
    if (!v) return { error: `No saved view ${a.view_id}` }
    goToView(v)
    return { ok: true }
  },

  path_trace: async (a) => {
    if (a.action === 'stop') {
      st().setRenderMode('edit')
      return { ok: true }
    }
    const patch: any = {}
    if (a.quality && a.quality in QUALITY) patch.quality = a.quality
    if (typeof a.ev === 'number') patch.ev = Math.max(-3, Math.min(3, a.ev))
    if (a.tone) patch.tone = a.tone
    if (typeof a.dof === 'boolean') patch.dof = a.dof
    if (typeof a.f_stop === 'number') patch.fStop = a.f_stop
    if (a.interior) patch.interior = a.interior
    if (Object.keys(patch).length) st().setPro(patch)
    if (typeof a.samples === 'number') st().setPtTarget(Math.max(16, Math.min(8192, Math.round(a.samples))))
    if (a.view_id) {
      const v = st().scene.views?.find((x) => x.id === a.view_id)
      if (!v) return { error: `No saved view ${a.view_id}` }
      if (st().renderMode === 'pathtrace') st().setRenderMode('edit')
      goToView(v)
      await new Promise((r) => setTimeout(r, 200))
    }
    st().setRenderOpen(true)
    if (st().renderMode === 'pathtrace') st().setRenderMode('edit')
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    st().setRenderMode('pathtrace')
    const info = { quality: st().pro.quality, samples: st().ptTarget }
    if (!a.wait) return { ok: true, ...info, note: 'Rendering; it is saved to Media when finished. Editing resumes when the user or you stop it.' }
    const start = Date.now()
    while (st().ptSamples < st().ptTarget && st().renderMode === 'pathtrace' && Date.now() - start < 8 * 60_000) await new Promise((r) => setTimeout(r, 500))
    const shot = await viewportApi.capture()
    return { ok: true, ...info, reached: st().ptSamples, seconds: Math.round((Date.now() - start) / 1000), _images: [shot] }
  },
  set_sun: (a) => {
    const patch: Record<string, number> = {}
    for (const k of ['time', 'month', 'latitude', 'north', 'clouds', 'strength']) if (typeof a[k] === 'number') patch[k] = a[k]
    setSun(patch)
    const s = sunOf(st().scene.lighting)
    const p = solarPosition(s.latitude, s.month, s.time)
    return { sun: s, elevation: Math.round(p.elevation), bearing: Math.round(p.azimuth), daylight: st().scene.lighting?.daylight }
  },

  ai_render: async (a) => {
    st().setRenderOpen(true)
    if (a.view_id) {
      const v = st().scene.views?.find((x) => x.id === a.view_id)
      if (!v) return { error: `No saved view ${a.view_id}` }
      goToView(v)
      await new Promise((r) => setTimeout(r, 120))
    }
    const r = await runAiRender(a.style ?? '', a.size ?? st().renderSize, a.quality ?? 'high', a.use_references !== false)
    st().pushChat({ role: 'assistant', text: r.refs.length ? `Rendered with ${r.refs.length} reference(s): ${r.refs.join('; ')}` : 'Rendered image:', image: r.image })
    return { ok: true, references_used: r.refs, note: 'The image is shown to the user in the chat and the Render panel.' }
  },

  open_panel: (a) => {
    if (a.panel === 'render') st().setRenderOpen(true)
    else if (a.panel === 'settings') st().setSettingsOpen(true)
    else if (a.panel === 'objects' || a.panel === 'library') st().setLeftTab(a.panel)
    return { ok: true }
  },
}

// Dev-only handle for automated checks of the tools.
if (import.meta.env.DEV) (window as any).__agentTools = TOOLS

function summarize(name: string, args: Args, result: any): string {
  if (result?.error) return `${name}: ${result.error}`
  switch (name) {
    case 'add_items': return `Added ${result.added?.length ?? 0} item(s)${result.groups?.length ? ` in ${result.groups.length} group(s): ${result.groups.map((g: Group) => g.name).join(', ')}` : ''}`
    case 'add_walls': return `Added ${result.added} wall(s)/partition(s)`
    case 'update_zones': return 'Updated rooms'
    case 'set_ceilings': return `Set ${result.ceilings?.length ?? 0} ceilings`
    case 'set_roofs': return `Set ${result.roofs?.length ?? 0} roofs`
    case 'lighting_layout': return `${({ downlights: 'Downlight grid', cove: 'Cove LED', picture_lights: 'Picture lights', accent_spots: 'Accent spots' } as Record<string, string>)[args.action] ?? 'Lights'}: added ${result.added?.length ?? 0}${result.replaced ? `, replaced ${result.replaced}` : ''}`
    case 'set_lights': return `Adjusted ${result.updated} light(s)`
    case 'aim_light': return 'Aimed light'
    case 'set_lighting': return `Lighting: ${result.daylight}, scene ${result.active_scene ?? ''}`
    case 'group_items': return `Grouped ${result.members} items as "${args.name}"`
    case 'convert_to_cabinet': return result.error ? 'Could not convert to a cabinet' : `Converted to a cabinet (${result.bays} bays, ${result.shelves} shelves)`
    case 'ungroup': return 'Ungrouped'
    case 'set_material': return `Set materials on ${Object.keys(result.results ?? {}).length} item(s)`
    case 'list_textures': return `Looked at ${result.library?.length ?? 0} textures${result.polyhaven ? ` and ${result.polyhaven.length} on Poly Haven` : ''}`
    case 'import_texture': return `Added texture "${result.name}"`
    case 'library_products': return `Looked at ${result.products?.length ?? 0} products`
    case 'product_photos': return `Product photos: ${args.action} (${args.key})`
    case 'place_object': return 'Placed a library object'
    case 'open_library': return 'Opened the library'
    case 'model_open': return `Model mode: ${result.name}`
    case 'model_get': return 'Read the model'
    case 'model_add_part': return `Added part "${result.name}"`
    case 'model_update_part': return 'Changed a part'
    case 'model_remove_parts': return 'Removed parts'
    case 'model_seat_legs': return `Seated ${result.seated?.length ?? 0} leg(s) on the shell`
    case 'model_leg_fittings': return `Added ${result.added?.length ?? 0} leg fitting(s)`
    case 'model_copy_parts': return `Copied ${result.copies?.length ?? 0} part(s)`
    case 'model_material': return `Material "${result.slot}"`
    case 'model_edit_mesh': return `Mesh edit: ${args.op}${result.deleted ? ` (${result.deleted} faces)` : ''}`
    case 'model_boolean': return `Boolean ${args.op}`
    case 'model_cut_plane': return 'Cut a part with a plane'
    case 'model_cut_curve': return 'Cut a part with a curve'
    case 'model_drop_to_floor': return 'Set the model on the floor'
    case 'model_vertices': return `Listed ${result.vertices?.length ?? 0} points`
    case 'model_collections': return 'Looked at collections'
    case 'model_select': return `Selected ${result.count ?? 0} ${result.kind ?? 'point'}(s)`
    case 'model_list_selection': return 'Looked at the selection'
    case 'model_grow_selection': return `Grew the selection to ${result.count}`
    case 'model_shrink_selection': return `Shrank the selection to ${result.count}`
    case 'model_move_selection': return `Moved ${result.moved_points} point(s) with ${args.falloff ?? 'smooth'} falloff`
    case 'model_subdivide': return `Subdivided to ${result.faces} faces`
    case 'model_loft': return `Lofted "${result.name}"`
    case 'model_sweep': return `Swept "${result.name}"`
    case 'model_undo': return `Undid ${result.undone} step(s)`
    case 'model_redo': return `Redid ${result.redone} step(s)`
    case 'model_checkpoint': return args.name ? `Checkpoint "${args.name}"` : 'Listed checkpoints'
    case 'model_restore': return `Restored "${args.name}"`
    case 'model_fit_to_size': return 'Fitted to size'
    case 'model_bevel': return `Beveled edges (${result.faces} faces)`
    case 'model_shell': return `Shell ${args.direction ?? 'in'}, ${Math.round(Number(args.thickness) * 1000) / 10} cm`
    case 'model_deform': return `Deformed: ${args.type}`
    case 'model_mirror': return args.merge ? 'Mirrored and joined into one mesh' : 'Mirrored copy'
    case 'model_array': return `Made ${result.copies?.length ?? 0} copies`
    case 'model_compare': return `Compared the ${args.view} view with its reference`
    case 'model_loop_cut': return `Loop cut (${result.new_points} new points)`
    case 'model_split_faces': return `Split faces (${result.faces} faces)`
    case 'model_align': return `Aligned ${result.moved?.length ?? 0} part(s)`
    case 'model_snap': return 'Snapped a part to another'
    case 'model_cushion': return `Added cushion "${result.name}"`
    case 'model_inflate': return `Domed ${Math.round(Number(args.amount) * 1000) / 10} cm (${result.moved_points} points)`
    case 'model_fit_inside': return `Fitted into the shell${result.scale_across && result.scale_across !== 1 ? `, ${Math.round(result.scale_across * 100)}% size` : ''}`
    case 'model_anchors': return 'Looked at anchor points'
    case 'model_group': return result.group ? `Grouped as "${result.group}"` : 'Removed from group'
    case 'model_set_state': return 'Changed hide / lock'
    case 'model_isolate': return args.clear ? 'Showed all parts' : 'Isolated parts'
    case 'model_set_uv': return args.reset ? 'Reset texture direction' : 'Set texture direction'
    case 'model_import': return `Imported ${result.parts?.length ?? 0} part(s) as ${result.as}`
    case 'model_export': return `Exported ${result.format}`
    case 'model_find_tool': return `Looked for a tool: ${args.query}`
    case 'model_rim_curve': return `Shaped the rim (${result.rim_low_m} to ${result.rim_high_m} m)`
    case 'model_loft_sections': return 'Listed loft sections'
    case 'model_edit_loft_section': return `Changed ${result.changed?.length ?? 0} loft section(s)`
    case 'model_bake': return `Baked ${result.baked?.length ?? 0} part(s)`
    case 'model_measure': return `Measured ${result.parts?.length ?? 0} part(s)`
    case 'model_review': return `Reviewed the model: ${result.verdict}`
    case 'model_guide': return 'Read the Model mode guide'
    case 'model_reference': return result.cleared ? `Removed the ${args.view} reference` : `Set the ${args.view} reference`
    case 'model_capture': return `Looked at the model (${(result.views ?? []).join(', ')})`
    case 'model_save': return `Saved "${result.name}" to the Library`
    case 'model_close': return 'Left Model mode'
    case 'set_illustration': return args.group_id ? 'Set the group illustration' : `Set the illustration of ${result.updated ?? 0} item(s)`
    case 'move_group': return 'Moved group'
    case 'update_items': return `Updated ${result.updated} item(s)`
    case 'delete_items': return `Deleted ${result.deleted} item(s)`
    case 'set_floor_plan': return `Drew floor plan: ${result.walls} walls, ${result.zones} rooms`
    case 'set_room': return 'Changed room settings'
    case 'clear_scene': return 'Cleared the scene'
    case 'set_camera': return `Camera: ${args.view}${args.zone ? ` (${args.zone})` : ''}`
    case 'capture_view': return `Looked at ${result.views?.length ?? 1} view(s)${args.annotate ? ' with item numbers' : ''}${args.walls ? `, walls ${args.walls}` : ''}`
    case 'set_wall_mode': return `Walls: ${args.mode}`
    case 'select_item': return args.id ? `Selected ${args.id}` : 'Cleared selection'
    case 'import_model': return 'Imported model'
    case 'tripo_image_to_3d':
    case 'tripo_text_to_3d': return 'Started Tripo Studio generation'
    case 'path_trace': return args.action === 'stop' ? 'Stopped the photoreal render' : `Photoreal render (${result.quality}, ${result.samples} samples)${result.seconds ? ` in ${result.seconds}s` : ''}`
    case 'set_sun': return `Sun: ${result.sun ? `${Math.floor(result.sun.time)}:${String(Math.round((result.sun.time % 1) * 60)).padStart(2, '0')}, ${result.elevation}° high` : ''}`
    case 'ai_render': return 'AI render finished'
    case 'open_panel': return `Opened ${args.panel}`
    case 'get_scene': return 'Read the scene'
    case 'add_reference': {
      const where = [
        ...(result.pinned_to ?? []).map((z: string) => (z === WHOLE_SCENE ? 'the whole space' : st().scene.zones?.find((x) => x.id === z)?.name ?? z)),
        ...(result.objects ?? []).map((id: string) => st().scene.items.find((i) => i.id === id)?.name ?? id),
      ]
      return `Saved reference${where.length ? ' for ' + where.join(', ') : ''}`
    }
    case 'update_reference': return 'Updated reference'
    case 'remove_reference': return 'Removed reference'
    case 'view_references': return `Looked at ${result.references?.length ?? 0} reference(s)${args.item_id ? ` for ${st().scene.items.find((i) => i.id === args.item_id)?.name ?? args.item_id}` : ''}`
    case 'save_view': return `Pinned view "${args.name}"`
    case 'update_view': return 'Updated pinned view'
    case 'go_to_view': return 'Moved to pinned view'
    case 'camera_shot': return `Camera: ${String(args.shot).replace('_', ' ')}${args.zone ? ` (${args.zone})` : ''}`
    case 'render_batch': return `Batch render: ${result.results?.filter((r: any) => r.ok).length ?? 0} of ${result.results?.length ?? 0} done`
    default: return name
  }
}

// ---------- Conversation loop ----------

let history: any[] = []
let controller: AbortController | null = null
const MAX_STEPS = 16

export function resetConversation() {
  controller?.abort()
  history = []
  st().clearChat()
  chatChanged()
}

/** Called whenever the conversation changes, so the project can save it. */
let onChange: () => void = () => {}
export function onAgentChange(fn: () => void) { onChange = fn }
const chatChanged = () => onChange()

/** Everything needed to continue the conversation after the project is reopened. */
export function agentState() {
  return {
    history,
    attachments: [...attachments.values()].map((a) => ({ id: a.id, name: a.name, kind: a.kind, url: a.url })),
    counter: attCounter,
  }
}

export function restoreAgentState(saved: { history?: any[]; attachments?: { id: string; name: string; kind: 'image' | 'model'; url: string }[]; counter?: number } | null) {
  controller?.abort()
  history = Array.isArray(saved?.history) ? saved!.history : []
  attachments.clear()
  for (const a of saved?.attachments ?? []) {
    if (a.kind === 'image') attachments.set(a.id, { id: a.id, name: a.name, kind: 'image', url: a.url, dataUrl: '' })
    else attachments.set(a.id, { id: a.id, name: a.name, kind: 'model', url: a.url })
  }
  attCounter = Math.max(attCounter, saved?.counter ?? 0)
}

export function stopAgent() {
  controller?.abort()
}

/** Older images are replaced by a note so each request stays small. */
function forRequest(h: any[]) {
  const userIdx = h.map((m, i) => (m.role === 'user' ? i : -1)).filter((i) => i >= 0)
  const keepImagesFrom = userIdx.length > 3 ? userIdx[userIdx.length - 3] : 0
  // Keep at most the last 10 user turns (cut only at a user message, so call/output pairs stay intact).
  const start = userIdx.length > 10 ? userIdx[userIdx.length - 10] : 0
  // Only the 3 latest viewport captures keep their images.
  const shotIdx = h.map((m, i) => (m.type === 'function_call_output' && Array.isArray(m.output) ? i : -1)).filter((i) => i >= 0)
  const keepShots = new Set(shotIdx.slice(-3))
  return h.slice(start).map((m, j) => {
    const i = j + start
    if (m.type === 'function_call_output' && Array.isArray(m.output) && !keepShots.has(i)) {
      return { ...m, output: m.output.map((p: any) => (p.type === 'input_image' ? { type: 'input_text', text: '[earlier screenshot omitted]' } : p)) }
    }
    if (m.role !== 'user' || i >= keepImagesFrom || !Array.isArray(m.content)) return m
    return { ...m, content: m.content.map((p: any) => (p.type === 'input_image' ? { type: 'input_text', text: '[earlier image omitted]' } : p)) }
  })
}

/** Every function_call must have an output, or the next request is rejected. */
function closeOpenCalls(reason: string) {
  const done = new Set(history.filter((m) => m.type === 'function_call_output').map((m) => m.call_id))
  for (const m of [...history]) {
    if (m.type === 'function_call' && !done.has(m.call_id)) {
      history.push({ type: 'function_call_output', call_id: m.call_id, output: JSON.stringify({ error: reason }) })
    }
  }
}

/** Something selected in the editor that the user's message is about. */
export interface Mention { type: 'item' | 'group' | 'part'; id: string; name: string; kind: string; memberIds?: string[] }

/** One line per mentioned object, with what the agent needs to edit it. */
function mentionNote(ms: Mention[]) {
  if (!ms.length) return ''
  if (ms[0].type === 'part') {
    const parts = useStudio.getState().doc.parts
    return `[The user selected these model parts; their message is about them: ${ms.map((m) => {
      const p = parts.find((x) => x.id === m.id)
      return p ? `${p.id} "${p.name}" (${p.shape}, at ${p.position.join(', ')}, material ${p.material})` : m.id
    }).join('; ')}. Use the model_* tools on these ids.]`
  }
  const items = st().scene.items
  const groups = st().scene.groups ?? []
  const line = (m: Mention) => {
    if (m.type === 'group') {
      const g = groups.find((x) => x.id === m.id)
      return `group ${m.id} "${g?.name ?? m.name}" with ${m.memberIds?.length ?? 0} parts (${(m.memberIds ?? []).slice(0, 30).join(', ')})`
    }
    const it = items.find((i) => i.id === m.id)
    if (!it) return m.id
    return `${it.id} "${it.name}" (${it.kind}${it.variant ? `:${it.variant}` : ''}, at ${it.position.join(', ')}, size ${it.size.join(' x ')} m, rotation ${it.rotationY}°)`
  }
  return `[The user selected ${ms.length === 1 ? 'this object' : `these ${ms.length} objects`} in the 3D view; their message is about ${ms.length === 1 ? 'it' : 'them'} unless it says otherwise: ${ms.map(line).join('; ')}. Change only these unless asked.]`
}

export async function sendToAgent(text: string, atts: Attachment[], mentions: Mention[] = []) {
  if (st().agentBusy) return
  const body = text.trim()
  if (!body && !atts.length) return

  const notes = atts.map((a) =>
    a.kind === 'image' ? `Attachment ${a.id}: image "${a.name}" (shown below)` : `Attachment ${a.id}: 3D model "${a.name}" (.glb, use import_model)`,
  )
  const mNote = mentionNote(mentions)
  if (mNote) notes.push(mNote)
  // Tell the agent when the user is in Model mode (building a custom object).
  if (st().modelMode) {
    const d = useStudio.getState().doc
    notes.push(`[Model mode is open: "${d.name}", ${d.parts.length} part(s)${d.id ? `, editing library object ${d.id}` : ', not saved yet'}. Use the model_* tools; call model_get first if you need the details.]`)
  }
  const content: any[] = [{ type: 'input_text', text: [body || '(no text)', ...notes].join('\n') }]
  for (const a of atts) if (a.kind === 'image') content.push({ type: 'input_image', image_url: a.dataUrl, detail: 'high' })
  history.push({ role: 'user', content })
  st().pushChat({
    role: 'user',
    text: body,
    attachments: atts.map((a) => ({ id: a.id, name: a.name, kind: a.kind, thumb: a.kind === 'image' ? a.dataUrl : undefined })),
    ...(mentions.length ? { mentions: mentions.map((m) => ({ id: m.id, name: m.name, kind: m.kind })) } : {}),
  })

  const before = st().scene
  const effort = atts.some((a) => a.kind === 'image') ? 'high' : 'medium'
  controller = new AbortController()
  const signal = controller.signal
  st().setAgentBusy(true)
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const slots = Object.fromEntries(Object.entries(st().modelSlots).map(([id, list]) => [id, list.map((x) => x.slot)]))
      const r = await api.agentStep(forRequest(history), st().scene, effort, slots, st().agentReview, signal)
      history.push(...r.output)
      if (r.text) st().pushChat({ role: 'assistant', text: r.text })
      if (!r.calls.length) return
      for (const call of r.calls) {
        if (signal.aborted) {
          closeOpenCalls('cancelled by the user')
          st().pushChat({ role: 'activity', text: 'Stopped.' })
          return
        }
        let args: Args = {}
        let result: any
        try {
          args = JSON.parse(call.arguments || '{}')
          const run = TOOLS[call.name]
          result = run ? (lockProblem(call.name, args) ?? await (call.name.startsWith('model_') ? inUndoStep(() => run(args)) : run(args))) : { error: `Unknown tool ${call.name}` }
        } catch (e: any) {
          result = { error: e?.message || String(e) }
        }
        const images: string[] | undefined = result?._images
        if (images) delete result._images
        st().pushChat({ role: result?.error ? 'error' : 'activity', text: summarize(call.name, args, result), images })
        const text = JSON.stringify(result ?? { ok: true }).slice(0, 20000)
        history.push({
          type: 'function_call_output',
          call_id: call.call_id,
          // Tool results can carry images, so the model sees the screenshots it asked for.
          output: images?.length
            ? [{ type: 'input_text', text }, ...images.map((url) => ({ type: 'input_image', image_url: url, detail: 'high' }))]
            : text,
        })
      }
    }
    st().pushChat({ role: 'error', text: `Stopped after ${MAX_STEPS} steps. Send another message to continue.` })
  } catch (e: any) {
    if (e?.name === 'AbortError') st().pushChat({ role: 'activity', text: 'Stopped.' })
    else st().pushChat({ role: 'error', text: e?.message || String(e) })
    closeOpenCalls('interrupted')
  } finally {
    st().agentCommit(before)
    st().setAgentBusy(false)
    controller = null
    chatChanged()
  }
}
// ---------- Tools called from outside (MCP) ----------
let externalQueue: Promise<unknown> = Promise.resolve()
const TOOL_TIMEOUT_MS = 60_000
/** A screenshot takes about a second; if it does not come back in half a minute something is stuck. */
const CAPTURE_TIMEOUT_MS = 50_000
/** Tools that legitimately run for minutes (paid APIs, path tracing). */
const SLOW_TOOLS = new Set(['ai_render', 'tripo_image_to_3d', 'tripo_text_to_3d', 'path_trace', 'render_batch'])
function withTimeout<T>(p: Promise<T>, ms: number, name: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${name} did not finish within ${ms / 1000} s and was stopped, so the next calls can run. The 3D Builder tab may be in the background or busy; bring it to the front and try again.`)), ms) })
  return Promise.race([p, limit]).finally(() => clearTimeout(timer))
}
/**
 * Runs one tool for an outside AI connected over MCP. Calls run one at a time, show up in the chat
 * panel, and each one is a single undo step.
 */
export function runExternalTool(name: string, args: Args): Promise<{ result?: any; images?: string[]; error?: string }> {
  const job = externalQueue.then(async () => {
    if (name === 'say') {
      st().pushChat({ role: 'assistant', text: String(args.text ?? '').slice(0, 4000) })
      chatChanged()
      return { result: { ok: true } }
    }
    if (name === 'app_status') {
      const s = st()
      return {
        result: {
          connected: true,
          project: s.project,
          items: s.scene.items.length,
          walls: s.scene.walls?.length ?? 0,
          zones: s.scene.zones?.length ?? 0,
          renderMode: s.renderMode,
          leftTab: s.leftTab,
          internalAgentBusy: s.agentBusy,
        },
      }
    }
    const run = TOOLS[name]
    if (!run) return { error: `Unknown tool ${name}` }
    const before = st().scene
    let result: any
    try {
      // A call that never finishes (a background tab, a lost graphics context) must not block every call after it.
      result = lockProblem(name, args) ?? (SLOW_TOOLS.has(name) ? await run(args) : await withTimeout(Promise.resolve().then(() => (name.startsWith('model_') ? inUndoStep(() => run(args)) : run(args))), name === 'model_capture' || name === 'capture_view' || name === 'model_compare' ? CAPTURE_TIMEOUT_MS : TOOL_TIMEOUT_MS, name))
    } catch (e: any) {
      result = { error: e?.message || String(e) }
    }
    const images: string[] | undefined = result?._images
    if (images) delete result._images
    st().pushChat({ role: result?.error ? 'error' : 'activity', text: `MCP · ${summarize(name, args, result ?? {})}`, images })
    st().agentCommit(before)
    chatChanged()
    return result?.error ? { error: String(result.error), images } : { result: result ?? { ok: true }, images }
  })
  externalQueue = job.catch(() => undefined)
  return job
}
