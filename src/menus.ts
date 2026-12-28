/**
 * What the right-click menus of the scene (3D view and left panel) contain. Each function reads the app state when the menu opens,
 * so the entries always match what is selected now. The menu component itself is in contextMenu.tsx.
 */
import { useStore, WALL_MODES } from './store'
import { editItemInModelMode, openInModelMode, useStudio } from './modelStudio'
import { placeObject, useCollections, useObjects, type CustomObjectMeta as CustomObject } from './objects'
import { head, SEP, type MenuEntry } from './contextMenu'
import { ensureWalls } from './plan'
import { isCabinetPiece } from './cabinetConvert'
import { confirmDialog, promptDialog, showError } from './dialogs'
import { useExtensions } from './extensions/store'

const st = () => useStore.getState()
const WALL_LABEL: Record<(typeof WALL_MODES)[number], string> = { up: 'Walls up', cutaway: 'Cutaway', half: 'Half height', down: 'Walls down' }
const editing = () => st().renderMode === 'edit'
/** The commands extensions offer, as a submenu ("Tiện ích"). Commands that work on a selection show only when something is selected. */
function extensionEntries(): MenuEntry[] {
  const ex = useExtensions.getState(), selected = st().selectedIds.length > 0
  const cmds = ex.commands.filter((c) => c.when !== 'selection' || selected)
  if (!cmds.length) return []
  return [SEP, { label: 'Tiện ích', children: cmds.map((c): MenuEntry => ({ label: c.title, run: () => { ex.runCommand(c.ext, c.id).catch((e) => void showError(e, c.extName)) } })) }]
}

/** Makes the right-clicked item the selection (unless it is already part of it), like every design tool. */
function selectForMenu(id: string) {
  const s = st()
  if (s.selectedIds.includes(id)) return
  const item = s.scene.items.find((i) => i.id === id)
  if (item?.groupId) s.selectGroup(item.groupId)
  else s.select(id)
}

/** The menu of one object, or of the whole selection. */
export function itemMenu(id: string): MenuEntry[] {
  if (!editing()) return []
  if (st().buildTool) return sceneMenu()
  selectForMenu(id)
  const s = st()
  const item = s.scene.items.find((i) => i.id === id)
  if (!item) return []
  const n = s.selectedIds.length
  const group = s.selectedGroupId ? s.scene.groups?.find((g) => g.id === s.selectedGroupId) : undefined
  const title = group ? `${group.name} (group)` : n > 1 ? `${n} objects` : item.name
  const one = n === 1 ? undefined : 'Select one object'
  const rotate = (deg: number) => { const sel = st(); sel.selectedIds.forEach((sid) => { const it = sel.scene.items.find((i) => i.id === sid); if (it) sel.updateItem(sid, { rotationY: (((it.rotationY + deg) % 360) + 360) % 360 }) }) }
  const tool = (t: 'translate' | 'rotate' | 'scale', label: string, key: string): MenuEntry => ({ label, shortcut: key, checked: s.tool === t, run: () => st().setTool(t) })
  return [
    head(title),
    { label: 'Duplicate', shortcut: 'Mod+D', run: () => st().duplicateSelection() },
    { label: 'Rotate 90° right', run: () => rotate(90), disabled: n === 1 || !!group ? false : 'Select one object' },
    { label: 'Rotate 90° left', run: () => rotate(-90), disabled: n === 1 || !!group ? false : 'Select one object' },
    { label: 'Tool', children: [tool('translate', 'Move', 'W'), tool('rotate', 'Rotate', 'E'), tool('scale', 'Resize', 'R')] },
    SEP,
    n > 1 && !s.selectedGroupId ? { label: 'Group', shortcut: 'Mod+G', run: () => st().groupSelection() } : false,
    s.selectedGroupId ? { label: 'Ungroup', shortcut: 'Mod+Shift+G', run: () => st().ungroup(s.selectedGroupId!) } : false,
    !s.scene.items.some((i) => s.selectedIds.includes(i.id) && i.cabinet) && s.scene.items.some((i) => s.selectedIds.includes(i.id) && isCabinetPiece(i)) ? {
      label: 'Convert to cabinet', run: () => { const r = st().convertToCabinet(); if ('error' in r) void showError(new Error(r.error)) },
    } : false,
    { label: 'Frame in view', disabled: one, run: () => st().setCamera('item', id) },
    item.kind === 'model' && !item.customId ? false : {
      label: 'Edit object', disabled: one, run: async () => {
        const sd = useStudio.getState()
        if (sd.dirty && sd.doc.parts.length && !(await confirmDialog({ title: 'Replace unsaved changes?', message: 'Model mode has unsaved changes. Opening this object replaces them.', confirmLabel: 'Replace', danger: true }))) return
        try { await editItemInModelMode(item) } catch (err) { void showError(err) }
      },
    },
    SEP,
    { label: 'Delete', shortcut: 'Backspace', danger: true, run: () => st().removeSelection() },
    ...extensionEntries(),
  ]
}

/** The menu of empty space in the 3D view. */
export function sceneMenu(): MenuEntry[] {
  const s = st()
  if (!editing()) return []
  const n = s.scene.items.length
  return [
    { label: 'Undo', shortcut: 'Mod+Z', disabled: !s.past.length, run: () => st().undo() },
    { label: 'Redo', shortcut: 'Mod+Shift+Z', disabled: !s.future.length, run: () => st().redo() },
    SEP,
    { label: 'Select all', shortcut: 'Mod+A', disabled: !n, run: () => st().selectAll() },
    { label: 'Add object…', run: () => st().setLeftTab('library') },
    SEP,
    {
      label: 'View', children: [
        { label: 'Fit everything', run: () => st().setCamera('fit') },
        { label: 'Plan (from above)', run: () => st().setCamera('plan') },
        SEP,
        ...WALL_MODES.map((m): MenuEntry => ({ label: WALL_LABEL[m], checked: s.wallMode === m, shortcut: s.wallMode === m ? 'H' : undefined, run: () => st().setWallMode(m) })),
      ],
    },
    { label: 'Snap to grid', checked: s.snap, run: () => st().setSnap(!st().snap) },
    SEP,
    ...extensionEntries(),
    { label: 'Settings…', shortcut: 'Mod+,', run: () => st().setSettingsOpen(true) },
  ]
}

/** One room of the room list. */
export function roomMenu(zoneId: string): MenuEntry[] {
  const s = st()
  const z = s.scene.zones?.find((x) => x.id === zoneId)
  if (!z) return []
  const inside = s.scene.items.filter((i) => Math.abs(i.position[0] - z.center[0]) <= z.width / 2 && Math.abs(i.position[2] - z.center[1]) <= z.depth / 2)
  return [
    head(z.name),
    { label: s.focusedZone === z.id ? 'Show all rooms' : 'Focus this room', run: () => st().focusZone(s.focusedZone === z.id ? null : z.id) },
    { label: 'Frame in view', run: () => st().setCamera({ view: 'zone', zone: z.id }) },
    { label: 'Select its objects', disabled: inside.length ? false : 'This room has no objects', run: () => useStore.setState({ selectedId: inside[0]?.id ?? null, selectedIds: inside.map((i) => i.id), selectedGroupId: null }) },
    SEP,
    { label: 'Rename…', run: async () => { const name = (await promptDialog({ title: 'Rename room', label: 'Room name', defaultValue: z.name, confirmLabel: 'Rename' }))?.trim(); if (name) st().updateScene((sc) => ({ ...sc, zones: (sc.zones ?? []).map((q) => (q.id === z.id ? { ...q, name: name.slice(0, 60) } : q)) })) } },
  ]
}

/** A card of "My objects" in the library. */
export function libraryObjectMenu(o: CustomObject): MenuEntry[] {
  const editable = useCollections.getState().list.find((c) => c.id === o.collection)?.editable !== false
  return [
    head(o.name),
    { label: 'Add to scene', run: () => placeObject(o) },
    { label: 'Edit in Model mode', disabled: editable ? false : 'This collection is read-only', run: () => { st().setLibraryOpen(false); void openInModelMode(o.id) } },
    { label: 'Show details', run: () => st().setLibraryOpen(true, `custom:${o.id}`) },
    SEP,
    {
      label: 'Delete from library…', danger: true, disabled: editable ? false : 'This collection is read-only',
      run: async () => { if (await confirmDialog({ title: `Delete "${o.name}"?`, message: 'It is removed from the library. Objects already placed in projects keep working only in projects that were exported.', confirmLabel: 'Delete', danger: true })) void useObjects.getState().remove(o.id) },
    },
  ]
}

/** A standard object of the library catalog (sofa, chair…). */
export function libraryKindMenu(label: string, add: () => void, details?: () => void): MenuEntry[] {
  return [head(label), { label: 'Add to scene', run: add }, details ? { label: 'Show details', run: details } : false]
}

/** Build tab, select tool: a wall or a room outline under the cursor. */
export function buildMenu(wallId?: string, zoneId?: string): MenuEntry[] {
  const s = st()
  if (wallId) s.selectWall(wallId); else if (zoneId) s.selectZoneEdit(zoneId); else { s.selectWall(null); s.selectZoneEdit(null) }
  const zone = zoneId ? s.scene.zones?.find((z) => z.id === zoneId) : undefined
  return [
    wallId ? head('Wall') : zone ? head(zone.name) : false,
    wallId ? { label: 'Delete wall', shortcut: 'Backspace', danger: true, run: () => { st().updateScene((sc) => ({ ...sc, walls: ensureWalls(sc).filter((w) => w.id !== wallId) })); st().selectWall(null) } } : false,
    !wallId && zone ? { label: 'Delete room outline', shortcut: 'Backspace', danger: true, run: () => { st().updateScene((sc) => ({ ...sc, zones: (sc.zones ?? []).filter((z) => z.id !== zoneId) })); st().selectZoneEdit(null) } } : false,
    wallId || zone ? SEP : false,
    { label: 'Undo', shortcut: 'Mod+Z', disabled: !s.past.length, run: () => st().undo() },
    { label: 'Redo', shortcut: 'Mod+Shift+Z', disabled: !s.future.length, run: () => st().redo() },
    SEP,
    { label: 'Back to select tool', disabled: s.buildTool === 'select', run: () => st().setBuildTool('select') },
  ]
}
