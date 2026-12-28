/**
 * Right-click menus of Model mode: a part (in the 3D view or the list), a material, the empty 3D view, selected faces.
 * Same rules as the scene menus (see menus.ts): the thing under the cursor is selected first, entries are worked out when the menu opens.
 */
import { head, SEP, type MenuEntry } from './contextMenu'
import {
  SHAPES, SHAPE_ORDER, addPart, addSlot, commit, convertToMesh, dropToFloor, editMesh, duplicateParts, extrudeFaces, insetFaces, isolateParts, mirrorParts, removeParts,
  removeSlot, redo, setAdvanced, setPartState, setStudio, undo, updatePart, useStudio,
} from './modelStudio'
import { deleteFaces } from './modelMesh'
import { showError } from './dialogs'

const S = () => useStudio.getState()
/** Asks the part list to start renaming (it owns the text box). */
export const requestRename = (key: string) => window.dispatchEvent(new CustomEvent('studio-rename', { detail: key }))

function selectPart(id: string) {
  const s = S()
  if (s.selected.includes(id)) return
  setStudio({ selected: [id], selVerts: [], selFaces: [], mode: 'object' })
}
const guard = (fn: () => void) => () => { try { fn() } catch (e) { void showError(e) } }

/** A part, or all selected parts. */
export function partMenu(id: string): MenuEntry[] {
  selectPart(id)
  const s = S()
  const parts = s.doc.parts.filter((p) => s.selected.includes(p.id))
  if (!parts.length) return []
  const ids = parts.map((p) => p.id)
  const n = parts.length
  const one = parts[0]
  const locked = parts.every((p) => p.locked)
  const hidden = parts.every((p) => p.hidden)
  const anyLocked = parts.some((p) => p.locked)
  const why = anyLocked ? 'Unlock it first' : false
  const gizmo = (g: 'translate' | 'rotate' | 'scale', label: string, key: string): MenuEntry => ({ label, shortcut: key, checked: s.gizmo === g, run: () => setStudio({ gizmo: g }) })
  const materials = Object.keys(s.doc.materials)
  return [
    head(n > 1 ? `${n} parts` : one.name),
    { label: 'Duplicate', shortcut: 'Mod+D', disabled: why, run: guard(() => { duplicateParts(ids) }) },
    { label: 'Rename…', disabled: n === 1 ? false : 'Select one part', run: () => requestRename(one.id) },
    { label: 'Mirror copy', disabled: why, children: [
      { label: 'Left to right', run: guard(() => { mirrorParts(ids, 0) }) },
      { label: 'Front to back', run: guard(() => { mirrorParts(ids, 2) }) },
    ] },
    { label: 'Tool', children: [gizmo('translate', 'Move', 'W'), gizmo('rotate', 'Rotate', 'E'), gizmo('scale', 'Resize', 'R')] },
    SEP,
    { label: 'Material', children: materials.map((m): MenuEntry => ({ label: m, checked: parts.every((p) => p.material === m), run: () => ids.forEach((pid) => updatePart(pid, { material: m })) })) },
    { label: 'Drop to floor', disabled: why, run: guard(() => { dropToFloor(ids) }) },
    parts.some((p) => p.shape !== 'mesh') ? { label: 'Make editable mesh', disabled: n === 1 ? why : 'Select one part', run: guard(() => { convertToMesh(one.id) }) } : false,
    SEP,
    { label: hidden ? 'Show' : 'Hide', run: guard(() => { setPartState({ ids }, { hidden: !hidden }) }) },
    { label: locked ? 'Unlock' : 'Lock', run: guard(() => { setPartState({ ids }, { locked: !locked }) }) },
    { label: s.isolated ? 'Show all parts' : 'Isolate', run: () => { if (S().isolated) isolateParts(null); else isolateParts(ids) } },
    SEP,
    { label: 'Delete', shortcut: 'Backspace', danger: true, disabled: why, run: guard(() => { removeParts(ids) }) },
  ]
}

/** Faces selected on an editable part (face mode). */
export function faceMenu(partId: string): MenuEntry[] {
  const s = S()
  const faces = s.selFaces
  if (!faces.length) return partMenu(partId)
  return [
    head(`${faces.length} face${faces.length === 1 ? '' : 's'}`),
    { label: 'Extrude', run: guard(() => { extrudeFaces(partId, faces, 0.05) }) },
    { label: 'Inset', run: guard(() => { insetFaces(partId, faces, 0.02) }) },
    SEP,
    { label: 'Select part instead', run: () => setStudio({ mode: 'object', selVerts: [], selFaces: [] }) },
    { label: 'Clear selection', run: () => setStudio({ selFaces: [] }) },
    SEP,
    { label: 'Delete faces', danger: true, run: guard(() => { editMesh(partId, (m) => deleteFaces(m, faces), ''); setStudio({ selFaces: [] }) }) },
  ]
}

/** A material of the object. */
export function materialMenu(name: string): MenuEntry[] {
  const s = S()
  const users = s.doc.parts.filter((p) => p.material === name)
  const count = Object.keys(s.doc.materials).length
  return [
    head(name),
    { label: 'Edit color and finish', run: () => setStudio({ matEdit: name }) },
    { label: 'Rename…', run: () => requestRename(`mat:${name}`) },
    { label: `Select its parts (${users.length})`, disabled: users.length ? false : 'No part uses it', run: () => setStudio({ selected: users.map((p) => p.id), selVerts: [], selFaces: [], mode: 'object' }) },
    { label: 'Add a new material', run: () => { const n = addSlot('Material'); setStudio({ matEdit: n }) } },
    SEP,
    { label: 'Remove', danger: true, disabled: count > 1 ? false : 'An object needs at least one material', run: guard(() => { removeSlot(name) }) },
  ]
}

/** The empty 3D view of Model mode. */
export function studioMenu(): MenuEntry[] {
  const s = S()
  const view = (name: 'iso' | 'front' | 'side' | 'top', label: string): MenuEntry => ({ label, checked: s.view?.name === name, run: () => setStudio({ view: { name, nonce: Date.now() } }) })
  return [
    { label: 'Undo', shortcut: 'Mod+Z', disabled: !s.past.length, run: () => undo() },
    { label: 'Redo', shortcut: 'Mod+Shift+Z', disabled: !s.future.length, run: () => redo() },
    SEP,
    { label: 'Add shape', children: SHAPE_ORDER.map((k): MenuEntry => ({ label: SHAPES[k].label, run: guard(() => { addPart(k) }) })) },
    { label: 'Select all', disabled: s.doc.parts.length ? false : 'No parts yet', run: () => setStudio({ selected: s.doc.parts.filter((p) => !p.hidden).map((p) => p.id), selVerts: [], selFaces: [], mode: 'object' }) },
    { label: 'Clear selection', disabled: s.selected.length ? false : 'Nothing is selected', run: () => setStudio({ selected: [], selVerts: [], selFaces: [], mode: 'object' }) },
    SEP,
    { label: 'View', children: [view('iso', '3D'), view('front', 'Front'), view('side', 'Side'), view('top', 'Top'), SEP, { label: 'Frame the object', run: () => setStudio({ frameNonce: Date.now() }) }] },
    { label: 'Snap while moving', checked: s.snap, run: () => setStudio({ snap: !S().snap }) },
    { label: 'Advanced tools (points and faces)', checked: s.advanced, run: () => setAdvanced(!S().advanced) },
    s.isolated ? { label: 'Show all parts', run: () => isolateParts(null) } : false,
  ]
}
void commit
