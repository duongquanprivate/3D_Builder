import { create } from 'zustand'
import type { Config, MediaItem } from './api'
import {
  DEFAULT_COLORS, DEFAULT_LENS, DEFAULT_ROOM, DEFAULT_SIZES, VARIANTS, ceilingYAt, defaultElevation, newId,
  type Group, type Item, type Kind, type PartStyle, type Room, type SceneData,
} from '../shared/schema'

/** Drops groups that have fewer than one member left. */
export function pruneGroups(s: SceneData): SceneData {
  if (!s.groups?.length) return s
  const used = new Set(s.items.map((i) => i.groupId).filter(Boolean))
  const groups = s.groups.filter((g) => used.has(g.id))
  if (groups.length === s.groups.length) return s
  const { groups: _g, ...rest } = s
  return groups.length ? { ...rest, groups } : rest
}

export const groupMembers = (s: SceneData, gid: string) => s.items.filter((i) => i.groupId === gid)

/** A part of an imported model, discovered when the GLB loads (not saved). */
export interface ModelSlot { slot: string; label: string; color: string }

export type Tool = 'translate' | 'rotate' | 'scale'

export interface TripoTask {
  id: string
  label: string
  status: string
  progress: number
  error?: string
  /** Where to put the model when it is ready (set by the agent). */
  place?: Partial<Pick<Item, 'position' | 'rotationY' | 'name' | 'targetSize'>>
}

import type { CameraSpec, CameraView } from './camera'
import { inferCabinet } from './cabinetConvert'
export interface CameraCmd { spec: CameraSpec; nonce: number }

export type BuildTool = 'select' | 'wall' | 'partition' | 'room' | 'door' | 'window'
export interface BuildSettings {
  wallThickness: number
  /** null = room height */
  wallHeight: number | null
  partitionStyle: 'solid' | 'glass' | 'frosted' | 'slat'
  partitionThickness: number
  partitionHeight: number | null
  roomName: string
  floorPreset: string
  doorVariant: string
  windowVariant: string
}
const DEFAULT_BUILD: BuildSettings = {
  wallThickness: 0.12, wallHeight: null, partitionStyle: 'solid', partitionThickness: 0.08, partitionHeight: null,
  roomName: 'Room', floorPreset: 'oak_light', doorVariant: 'flush', windowVariant: 'casement',
}

export const WALL_MODES = ['up', 'cutaway', 'half', 'down'] as const
export type WallMode = (typeof WALL_MODES)[number]
const savedWallMode = localStorage.getItem('builder3d.wallMode') as WallMode | null

/** One entry in the agent conversation as shown in the UI. */
export interface ChatEntry {
  id: string
  role: 'user' | 'assistant' | 'activity' | 'error'
  text: string
  attachments?: { id: string; name: string; kind: 'image' | 'model'; thumb?: string }[]
  /** Objects the user pointed at (selected in the 3D view) when sending. */
  mentions?: { id: string; name: string; kind: string }[]
  image?: string
  /** Small previews, e.g. viewport shots the agent took. */
  images?: string[]
}

/** Key of the scene saved by versions before projects; read once to migrate it. */
export const LEGACY_SCENE_KEY = 'builder3d.scene.v1'

export function legacyScene(): SceneData | null {
  try {
    const raw = localStorage.getItem(LEGACY_SCENE_KEY)
    if (raw) {
      const s = JSON.parse(raw)
      if (s?.room && Array.isArray(s?.items)) return s
    }
  } catch { /* ignore */ }
  return null
}

interface State {
  scene: SceneData
  past: SceneData[]
  future: SceneData[]
  /** Primary selection (shown in the inspector and gizmo). */
  selectedId: string | null
  /** All selected items, including the primary one. */
  selectedIds: string[]
  /** Select-all also selects the floor plan (walls and zones), so Delete clears the whole space. */
  planSelected: boolean
  /** Set when a whole group is selected (its members are in selectedIds). */
  selectedGroupId: string | null
  /** Part slot of the primary item picked in the viewport or inspector. */
  selectedPart: string | null
  modelSlots: Record<string, ModelSlot[]>
  tool: Tool
  snap: boolean
  renderMode: 'edit' | 'pathtrace'
  ptSamples: number
  ptTarget: number
  hideHelpers: boolean
  tasks: TripoTask[]
  /** null until the server answers. */
  config: Config | null
  settingsOpen: boolean
  settingsTab: SettingsTab
  renderOpen: boolean

  /** Saved renders (media library), newest first. */
  media: MediaItem[]
  mediaOpen: boolean
  /** Media item shown large in the library. */
  mediaFocus: string | null
  cameraCmd: CameraCmd | null
  chat: ChatEntry[]
  agentBusy: boolean
  leftTab: LeftTab
  /** Lens of the editor camera (mm, full-frame equivalent). */
  lens: number
  setLens: (mm: number) => void
  /** Output size of renders ("WxH"); the camera's frame guide shows this crop. */
  renderSize: string
  setRenderSize: (s: string) => void
  frameGuide: boolean
  setFrameGuide: (v: boolean) => void
  /** Photoreal GPU render (path tracer) settings. */
  pro: ProRender
  setPro: (patch: Partial<ProRender>) => void
  /** Pixel ratio while path tracing (renders above screen size for the output resolution). */
  ptDpr: number
  /** A ceiling is added for interior shots while path tracing. */
  ptCeiling: boolean
  /** Why the last photoreal render stopped, if it failed. */
  ptError: string
  /** When the current path trace started (for the ETA). */
  ptStartedAt: number
  /** Batch render of several saved cameras. */
  batch: BatchState | null
  setBatch: (b: BatchState | null) => void
  /** Part whose material is open in the material editor. */
  materialEdit: { itemId: string; slot: string } | null
  setMaterialEdit: (v: { itemId: string; slot: string } | null) => void
  /** Full-screen library browser. */
  libraryOpen: boolean
  libraryFocus: string | null
  setLibraryOpen: (v: boolean, focus?: string | null) => void
  /** Model mode: build a custom library object from shapes. */
  modelMode: boolean
  setModelMode: (v: boolean) => void

  setMedia: (m: MediaItem[]) => void
  upsertMedia: (m: MediaItem) => void
  removeMediaItem: (id: string) => void
  setMediaOpen: (v: boolean, focus?: string | null) => void
  setCamera: (view: CameraView | CameraSpec, itemId?: string) => void
  /** Agent takes viewport shots to check its own work. */
  /** Floor plan build mode: the active tool (null = normal editing). */
  buildTool: BuildTool | null
  build: BuildSettings
  selectedWall: string | null
  /** Index of the selected door/window opening on the selected wall. */
  selectedOpening: number | null
  selectOpening: (i: number | null) => void
  selectedZoneEdit: string | null
  setBuildTool: (t: BuildTool | null) => void
  setBuild: (patch: Partial<BuildSettings>) => void
  selectWall: (id: string | null) => void
  selectZoneEdit: (id: string | null) => void
  /** Room hovered in the room list (highlighted in 3D) and the room the camera is focused on. */
  hoveredZone: string | null
  focusedZone: string | null
  setHoveredZone: (id: string | null) => void
  focusZone: (id: string | null) => void
  /** The pinned view the camera is at (cleared when the user orbits away). */
  activeViewId: string | null
  setActiveViewId: (id: string | null) => void
  /** Applies a scene change as one undo step (used by the References panel). */
  updateScene: (fn: (s: SceneData) => SceneData, key?: string) => void
  agentReview: boolean
  setAgentReview: (v: boolean) => void
  /** How walls are shown: full, auto-hide the ones facing the camera, half height, or just their base (like The Sims). */
  /** Roofs hide the rooms when seen from above. auto: shown only while editing a roof and in path-traced renders. */
  roofView: RoofView
  setRoofView: (v: RoofView) => void
  /** Which part of the Ceiling tab is open, and the room being edited there. */
  ceilingMode: 'ceiling' | 'roof'
  setCeilingMode: (m: 'ceiling' | 'roof') => void
  ceilingSel: string | null
  setCeilingSel: (id: string | null) => void
  wallMode: WallMode
  setWallMode: (m: WallMode) => void
  cycleWallMode: () => void
  pushChat: (e: Omit<ChatEntry, 'id'>) => void
  clearChat: () => void
  setAgentBusy: (v: boolean) => void
  setLeftTab: (t: LeftTab) => void
  /** Agent edits: change the scene without a history entry... */
  agentApply: (s: SceneData) => void
  /** Sets the measured size of a freshly loaded model without an undo step. */
  fitItem: (id: string, size: [number, number, number]) => void
  /** ...then record the whole agent turn as one undo step. */
  agentCommit: (before: SceneData) => void

  /** The open project. */
  project: { id: string; name: string } | null
  saveState: 'idle' | 'saving' | 'saved' | 'error'
  savedAt: string | null
  projectsOpen: boolean
  setProject: (p: { id: string; name: string } | null) => void
  setSaveState: (s: State['saveState'], at?: string) => void
  setProjectsOpen: (v: boolean) => void
  /** Replaces the scene when a project opens: no undo across projects. */
  loadScene: (s: SceneData, project: { id: string; name: string }) => void

  setConfig: (c: Config) => void
  setSettingsOpen: (v: boolean) => void
  /** Opens the Settings popup, optionally on one tab. */
  openSettings: (tab?: SettingsTab) => void
  setRenderOpen: (v: boolean) => void
  select: (id: string | null) => void
  toggleSelect: (id: string) => void
  selectGroup: (gid: string) => void
  /** Groups the selected items (2+) into one object. Returns the group id. */
  groupSelection: (name?: string) => string | null
  ungroup: (gid: string) => void
  /** Turns the selected pieces (or the given ids) into one cabinet and asks the inspector to open Cabinet Mode on it. */
  convertToCabinet: (ids?: string[]) => { id: string; stats: { bays: number; shelves: number; doors: number; slats: number } } | { error: string }
  cabinetRequest: string | null
  clearCabinetRequest: () => void
  renameGroup: (gid: string, name: string) => void
  /** Moves/rotates the members of a group around a pivot as one undo step. */
  transformGroup: (gid: string, patches: { id: string; position: Item['position']; rotationY: number; size?: Item['size'] }[]) => void
  selectAll: () => void
  removeSelection: () => void
  duplicateSelection: () => void
  setSelectedPart: (slot: string | null) => void
  setModelSlots: (id: string, slots: ModelSlot[]) => void
  /** Sets or clears (null) the style override of one part. */
  updatePart: (id: string, slot: string, style: PartStyle | null) => void
  setTool: (t: Tool) => void
  setSnap: (v: boolean) => void
  setRenderMode: (m: 'edit' | 'pathtrace') => void
  setPtSamples: (n: number) => void
  setPtTarget: (n: number) => void
  setHideHelpers: (v: boolean) => void

  replaceScene: (s: SceneData) => void
  updateItem: (id: string, patch: Partial<Item>) => void
  updateRoom: (patch: Partial<Room>) => void
  addItem: (kind: Kind, extra?: Partial<Item>) => string
  removeItem: (id: string) => void
  duplicateItem: (id: string) => void
  undo: () => void
  redo: () => void

  upsertTask: (t: TripoTask) => void
  removeTask: (id: string) => void
}

export type RenderQuality = 'preview' | 'good' | 'high' | 'ultra'
export const QUALITY: Record<RenderQuality, { label: string; samples: number; bounces: number; maxDpr: number; hint: string }> = {
  preview: { label: 'Preview', samples: 64, bounces: 4, maxDpr: 1, hint: 'A few seconds; check light and composition' },
  good: { label: 'Good', samples: 256, bounces: 6, maxDpr: 1, hint: 'Clean enough to share' },
  high: { label: 'High', samples: 1024, bounces: 8, maxDpr: 1.5, hint: 'Sharp, little noise (minutes)' },
  ultra: { label: 'Ultra', samples: 2048, bounces: 10, maxDpr: 2, hint: 'Final images, full output size (slow)' },
}
export interface ProRender {
  quality: RenderQuality
  /** Exposure in stops (EV), applied by the camera tone mapping. */
  ev: number
  tone: 'agx' | 'aces' | 'neutral'
  denoise: boolean
  /** Depth of field (blurred foreground/background). */
  dof: boolean
  /** Aperture f-number (lower = more blur). */
  fStop: number
  /** Interior shots: walls up and a ceiling when the camera is inside the room. */
  interior: 'auto' | 'on' | 'off'
  autoSave: boolean
}
const DEFAULT_PRO: ProRender = { quality: 'good', ev: 0, tone: 'agx', denoise: true, dof: false, fStop: 2.8, interior: 'auto', autoSave: true }
const savedPro = (() => { try { return { ...DEFAULT_PRO, ...JSON.parse(localStorage.getItem('builder3d.pro') || '{}') } as ProRender } catch { return DEFAULT_PRO } })()
export type SettingsTab = 'general' | 'render' | 'connections' | 'extensions' | 'storage' | 'shortcuts'
export type RoofView = 'auto' | 'show' | 'hide'
/** True while the Ceiling tab is open on the ceiling part: ceilings show from every angle, with outlines and heights. */
export const editingCeiling = (s: Pick<State, 'leftTab' | 'ceilingMode'>) => s.leftTab === 'ceiling' && s.ceilingMode === 'ceiling'
export const editingRoof = (s: Pick<State, 'leftTab' | 'ceilingMode'>) => s.leftTab === 'ceiling' && s.ceilingMode === 'roof'
/** Whether roofs are drawn right now (auto = only while editing a roof, and in path-traced renders). */
export const roofShown = (s: Pick<State, 'roofView' | 'leftTab' | 'ceilingMode' | 'renderMode'>) =>
  s.roofView === 'show' || (s.roofView === 'auto' && (s.renderMode === 'pathtrace' || editingRoof(s)))
export type LeftTab = 'library' | 'objects' | 'references' | 'camera' | 'lighting' | 'build' | 'ceiling'
export interface BatchJob { viewId: string; kind: 'ai' | 'pathtrace'; status: 'queued' | 'running' | 'done' | 'failed'; error?: string; mediaId?: string }
export interface BatchState { jobs: BatchJob[]; running: boolean; cancel?: boolean }
let lastKey = ''

/** Shared beginning of names, trimmed of numbers and separators ("Lam đứng 01 – gỗ" + "Lam đứng 02 – gỗ" -> "Lam đứng"). */
export function commonName(names: string[]) {
  if (!names.length) return ''
  let p = names[0]
  for (const n of names.slice(1)) {
    let i = 0
    while (i < p.length && i < n.length && p[i] === n[i]) i++
    p = p.slice(0, i)
  }
  return p.replace(/[\s\d#.,:;–—\-•·(]+$/u, '').trim()
}
let lastAt = 0

export const useStore = create<State>((set, get) => {
  /** Apply a scene change and record history. Rapid edits of the same field are merged. */
  const commit = (next: SceneData, key = '') => {
    const now = Date.now()
    const merge = key !== '' && key === lastKey && now - lastAt < 800
    lastKey = key
    lastAt = now
    set((s) => ({
      scene: next,
      past: merge ? s.past : [...s.past.slice(-99), s.scene],
      future: [],
    }))
  }

  return {
    scene: { room: DEFAULT_ROOM, items: [] },
    past: [],
    future: [],
    selectedId: null,
    selectedIds: [],
    selectedGroupId: null,
    planSelected: false,
    selectedPart: null,
    modelSlots: {},
    tool: 'translate',
    snap: true,
    renderMode: 'edit',
    ptSamples: 0,
    ptTarget: QUALITY[savedPro.quality].samples,
    hideHelpers: false,
    tasks: [],
    config: null,
    settingsOpen: false,
    settingsTab: 'general',
    renderOpen: false,

    media: [],
    mediaOpen: false,
    mediaFocus: null,
    cameraCmd: null,
    chat: [],
    agentBusy: false,
    leftTab: 'library',
    lens: DEFAULT_LENS,
    setLens: (mm) => set({ lens: Math.round(Math.min(135, Math.max(12, mm))) }),
    renderSize: localStorage.getItem('builder3d.renderSize') || '1536x1024',
    setRenderSize: (renderSize) => { localStorage.setItem('builder3d.renderSize', renderSize); set({ renderSize }) },
    frameGuide: localStorage.getItem('builder3d.frameGuide') === '1',
    setFrameGuide: (frameGuide) => { localStorage.setItem('builder3d.frameGuide', frameGuide ? '1' : '0'); set({ frameGuide }) },
    pro: savedPro,
    setPro: (patch) => {
      const pro = { ...get().pro, ...patch }
      localStorage.setItem('builder3d.pro', JSON.stringify(pro))
      set({ pro, ...(patch.quality ? { ptTarget: QUALITY[patch.quality].samples } : {}) })
    },
    ptDpr: 1,
    ptCeiling: false,
    ptStartedAt: 0,
    ptError: '',
    batch: null,
    setBatch: (batch) => set({ batch }),
    materialEdit: null,
    setMaterialEdit: (materialEdit) => set({ materialEdit }),
    libraryOpen: false,
    libraryFocus: null,
    setLibraryOpen: (libraryOpen, libraryFocus = null) => set({ libraryOpen, libraryFocus }),
    modelMode: false,
    setModelMode: (modelMode) => set({ modelMode, ...(modelMode ? { selectedId: null, selectedIds: [], selectedGroupId: null, buildTool: null, renderMode: 'edit' as const } : {}) }),

    setMedia: (media) => set({ media }),
    upsertMedia: (m) => set((s) => ({ media: s.media.some((x) => x.id === m.id) ? s.media.map((x) => (x.id === m.id ? m : x)) : [m, ...s.media] })),
    removeMediaItem: (id) => set((s) => ({ media: s.media.filter((x) => x.id !== id), mediaFocus: s.mediaFocus === id ? null : s.mediaFocus })),
    setMediaOpen: (mediaOpen, focus = null) => set({ mediaOpen, mediaFocus: focus }),
    setCamera: (view, itemId) =>
      set({ cameraCmd: { spec: typeof view === 'string' ? { view, item_id: itemId } : view, nonce: Date.now() + Math.random() } }),
    buildTool: null,
    build: DEFAULT_BUILD,
    selectedWall: null,
    selectedOpening: null,
    selectOpening: (selectedOpening) => set({ selectedOpening }),
    selectedZoneEdit: null,
    setBuildTool: (buildTool) => set({ buildTool, ...(buildTool ? { selectedId: null, selectedIds: [], selectedGroupId: null } : { selectedWall: null, selectedZoneEdit: null }) }),
    setBuild: (patch) => set((s) => ({ build: { ...s.build, ...patch } })),
    selectWall: (selectedWall) => set({ selectedWall, selectedOpening: null, ...(selectedWall ? { selectedZoneEdit: null } : {}) }),
    selectZoneEdit: (selectedZoneEdit) => set({ selectedZoneEdit, ...(selectedZoneEdit ? { selectedWall: null } : {}) }),
    hoveredZone: null,
    focusedZone: null,
    setHoveredZone: (hoveredZone) => { if (get().hoveredZone !== hoveredZone) set({ hoveredZone }) },
    focusZone: (id) => {
      set({ focusedZone: id })
      if (id) get().setCamera({ view: 'zone', zone: id })
      else get().setCamera('fit')
    },
    activeViewId: null,
    setActiveViewId: (activeViewId) => { if (get().activeViewId !== activeViewId) set({ activeViewId }) },
    updateScene: (fn, key) => commit(fn(get().scene), key ?? ''),
    roofView: ((v) => (v === 'show' || v === 'hide' ? v : 'auto'))(localStorage.getItem('builder3d.roofView')),
    setRoofView: (roofView) => { localStorage.setItem('builder3d.roofView', roofView); set({ roofView }) },
    ceilingMode: 'ceiling',
    setCeilingMode: (ceilingMode) => set({ ceilingMode }),
    ceilingSel: null,
    setCeilingSel: (ceilingSel) => set({ ceilingSel }),
    wallMode: savedWallMode && (WALL_MODES as readonly string[]).includes(savedWallMode) ? savedWallMode : 'cutaway',
    setWallMode: (wallMode) => {
      localStorage.setItem('builder3d.wallMode', wallMode)
      set({ wallMode })
    },
    cycleWallMode: () => {
      const i = WALL_MODES.indexOf(get().wallMode)
      get().setWallMode(WALL_MODES[(i + 1) % WALL_MODES.length])
    },
    agentReview: localStorage.getItem('builder3d.agentReview') !== 'off',
    setAgentReview: (agentReview) => {
      localStorage.setItem('builder3d.agentReview', agentReview ? 'on' : 'off')
      set({ agentReview })
    },
    pushChat: (e) => set((s) => ({ chat: [...s.chat, { ...e, id: newId('c') }] })),
    clearChat: () => set({ chat: [] }),
    setAgentBusy: (agentBusy) => set({ agentBusy }),
    // Leaving the Build tab ends build mode; entering it starts with the Select tool.
    setLeftTab: (leftTab) => set((s) => ({ leftTab, buildTool: leftTab === 'build' ? s.buildTool ?? 'select' : null, ...(leftTab !== 'build' ? { selectedWall: null, selectedZoneEdit: null } : {}) })),
    agentApply: (scene) => set({ scene }),
    fitItem: (id, size) =>
      set((s) => ({
        scene: { ...s.scene, items: s.scene.items.map((i) => (i.id === id ? (({ targetSize: _t, ...rest }) => ({ ...rest, size }))(i) : i)) },
      })),
    agentCommit: (before) => {
      const { scene, past } = get()
      if (scene === before) return
      lastKey = ''
      set({ past: [...past.slice(-99), before], future: [] })
    },

    project: null,
    saveState: 'idle',
    savedAt: null,
    projectsOpen: false,
    setProject: (project) => set({ project }),
    setSaveState: (saveState, at) => set({ saveState, ...(at ? { savedAt: at } : {}) }),
    setProjectsOpen: (projectsOpen) => set({ projectsOpen }),
    loadScene: (scene, project) => {
      lastKey = ''
      set({ scene, project, past: [], future: [], selectedId: null, selectedIds: [], selectedGroupId: null, planSelected: false, selectedPart: null, activeViewId: null, modelSlots: {}, selectedWall: null, selectedOpening: null, selectedZoneEdit: null, focusedZone: null, hoveredZone: null })
    },

    setConfig: (config) => set({ config }),
    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
    openSettings: (tab) => set((s) => ({ settingsOpen: true, settingsTab: tab ?? s.settingsTab })),
    setRenderOpen: (renderOpen) => set({ renderOpen }),
    select: (id) => set({ selectedId: id, selectedIds: id ? [id] : [], selectedGroupId: null, planSelected: false, selectedPart: null }),
    selectGroup: (gid) => {
      const ids = groupMembers(get().scene, gid).map((i) => i.id)
      if (!ids.length) return
      set({ selectedIds: ids, selectedId: null, selectedGroupId: gid, planSelected: false, selectedPart: null })
    },
    groupSelection: (name) => {
      const { scene, selectedIds } = get()
      if (selectedIds.length < 2) return null
      const ids = new Set(selectedIds)
      const gid = newId('g')
      const first = scene.items.find((i) => ids.has(i.id))!
      // Default name: what the members have in common, e.g. "Lam đứng" from "Lam đứng 01 – gỗ óc chó".
      const base = name?.trim() || commonName(scene.items.filter((i) => ids.has(i.id)).map((i) => i.name)) || `${first.name} group`
      const group: Group = { id: gid, name: base.slice(0, 80) }
      lastKey = ''
      commit(pruneGroups({ ...scene, items: scene.items.map((i) => (ids.has(i.id) ? { ...i, groupId: gid } : i)), groups: [...(scene.groups ?? []), group] }))
      get().selectGroup(gid)
      return gid
    },
    cabinetRequest: null,
    clearCabinetRequest: () => set({ cabinetRequest: null }),
    convertToCabinet: (ids) => {
      const { scene, selectedIds } = get()
      const pick = new Set(ids ?? selectedIds)
      const items = scene.items.filter((i) => pick.has(i.id))
      const gids = new Set(items.map((i) => i.groupId))
      const groupName = gids.size === 1 && items[0]?.groupId ? scene.groups?.find((g) => g.id === items[0].groupId)?.name : undefined
      const r = inferCabinet(items, groupName)
      if ('error' in r) return r
      const used = new Set(r.used)
      lastKey = ''
      commit(pruneGroups({ ...scene, items: [...scene.items.filter((i) => !used.has(i.id)), r.item] }))
      set({ selectedId: r.item.id, selectedIds: [r.item.id], selectedGroupId: null, planSelected: false, selectedPart: null, cabinetRequest: r.item.id })
      return { id: r.item.id, stats: r.stats }
    },
    ungroup: (gid) => {
      const { scene } = get()
      const members = groupMembers(scene, gid).map((i) => i.id)
      lastKey = ''
      commit(pruneGroups({ ...scene, items: scene.items.map((i) => (i.groupId === gid ? (({ groupId: _g, ...rest }) => rest)(i) : i)) }))
      set({ selectedIds: members, selectedId: null, selectedGroupId: null })
    },
    renameGroup: (gid, name) => {
      const { scene } = get()
      commit({ ...scene, groups: (scene.groups ?? []).map((g) => (g.id === gid ? { ...g, name: name.slice(0, 80) } : g)) }, `group-name:${gid}`)
    },
    transformGroup: (gid, patches) => {
      const { scene } = get()
      const byId = new Map(patches.map((p) => [p.id, p]))
      lastKey = ''
      commit({
        ...scene,
        items: scene.items.map((i) => {
          const p = i.groupId === gid ? byId.get(i.id) : undefined
          return p ? { ...i, position: p.position, rotationY: p.rotationY, ...(p.size ? { size: p.size } : {}) } : i
        }),
      })
    },
    toggleSelect: (id) => {
      const { selectedIds } = get()
      const ids = selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]
      set({ selectedIds: ids, selectedId: ids[ids.length - 1] ?? null, selectedGroupId: null, planSelected: false, selectedPart: null })
    },
    selectAll: () => {
      const { scene } = get()
      const ids = scene.items.map((i) => i.id)
      const plan = !!(scene.walls?.length || scene.zones?.length)
      set({ selectedIds: ids, selectedId: ids.length === 1 ? ids[0] : null, selectedGroupId: null, planSelected: plan, selectedPart: null })
    },
    removeSelection: () => {
      const { scene, selectedIds, planSelected } = get()
      if (!selectedIds.length && !planSelected) return
      const ids = new Set(selectedIds)
      const next: SceneData = { room: scene.room, items: scene.items.filter((i) => !ids.has(i.id)) }
      // Inspiration references and pinned views are not part of the space; keep them.
      if (scene.references) next.references = scene.references
      if (scene.views) next.views = scene.views
      if (scene.groups) next.groups = scene.groups
      if (!planSelected) {
        if (scene.walls) next.walls = scene.walls
        if (scene.zones) next.zones = scene.zones
        if (scene.ceilings) next.ceilings = scene.ceilings
        if (scene.roofs) next.roofs = scene.roofs
      }
      lastKey = ''
      commit(pruneGroups(next))
      set({ selectedId: null, selectedIds: [], selectedGroupId: null, planSelected: false, selectedPart: null })
    },
    duplicateSelection: () => {
      const { scene, selectedIds } = get()
      const src = scene.items.filter((i) => selectedIds.includes(i.id))
      if (!src.length) return
      // Members of a group get a new group, so the copy is a separate object.
      const newGroups = new Map<string, Group>()
      for (const i of src) {
        if (!i.groupId || newGroups.has(i.groupId)) continue
        const g = scene.groups?.find((x) => x.id === i.groupId)
        newGroups.set(i.groupId, { id: newId('g'), name: `${g?.name ?? 'Group'} copy`.slice(0, 80) })
      }
      const copies = src.map((i) => ({
        ...i, id: newId(), name: i.groupId ? i.name : `${i.name} copy`,
        position: [i.position[0] + 0.4, i.position[1], i.position[2] + 0.4] as Item['position'],
        ...(i.groupId ? { groupId: newGroups.get(i.groupId)!.id } : {}),
      }))
      lastKey = ''
      commit({ ...scene, items: [...scene.items, ...copies], ...(newGroups.size ? { groups: [...(scene.groups ?? []), ...newGroups.values()] } : {}) })
      const ids = copies.map((c) => c.id)
      const onlyGroup = newGroups.size === 1 && copies.every((c) => c.groupId) ? [...newGroups.values()][0].id : null
      set({ selectedIds: ids, selectedId: onlyGroup ? null : ids[ids.length - 1], selectedGroupId: onlyGroup, planSelected: false, selectedPart: null })
    },
    setSelectedPart: (selectedPart) => set({ selectedPart }),
    setModelSlots: (id, slots) => set((s) => ({ modelSlots: { ...s.modelSlots, [id]: slots } })),
    updatePart: (id, slot, style) => {
      const { scene } = get()
      const items = scene.items.map((i) => {
        if (i.id !== id) return i
        const parts = { ...(i.parts ?? {}) }
        if (style === null) delete parts[slot]
        else parts[slot] = { ...parts[slot], ...style }
        const { parts: _old, ...rest } = i
        return Object.keys(parts).length ? { ...rest, parts } : rest
      })
      commit({ ...scene, items }, `part:${id}:${slot}:${style ? Object.keys(style).join(',') : 'reset'}`)
    },
    setTool: (tool) => set({ tool }),
    setSnap: (snap) => set({ snap }),
    setRenderMode: (renderMode) =>
      set(renderMode === 'pathtrace'
        ? { renderMode, ptSamples: 0, ptStartedAt: Date.now(), ptError: '', selectedId: null, selectedIds: [], selectedGroupId: null, planSelected: false, selectedPart: null }
        : { renderMode, ptSamples: 0 }),
    setPtSamples: (ptSamples) => set({ ptSamples }),
    setPtTarget: (ptTarget) => set({ ptTarget }),
    setHideHelpers: (hideHelpers) => set({ hideHelpers }),

    replaceScene: (s) => {
      lastKey = ''
      commit(s)
      set({ selectedId: null, selectedIds: [], selectedGroupId: null, planSelected: false, selectedPart: null })
    },

    updateItem: (id, patch) => {
      const { scene } = get()
      commit(
        { ...scene, items: scene.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) },
        `item:${id}:${Object.keys(patch).join(',')}`,
      )
    },

    updateRoom: (patch) => {
      const { scene } = get()
      commit({ ...scene, room: { ...scene.room, ...patch } }, `room:${Object.keys(patch).join(',')}`)
    },

    addItem: (kind, extra = {}) => {
      const { scene } = get()
      // Variants bring their own size, height above the floor, color and material.
      const v = extra.variant ? VARIANTS[kind]?.find((x) => x.id === extra.variant) : undefined
      if (v) extra = { size: v.size, ...(v.color ? { color: v.color } : {}), ...(v.material ? { material: v.material } : {}), ...(v.y !== undefined ? { position: [0, v.y, 0] } : {}), name: v.label, ...extra }
      const size = extra.size ?? DEFAULT_SIZES[kind]
      const item: Item = {
        id: newId(),
        kind,
        name: kind.replace('_', ' '),
        position: [0, defaultElevation(kind, scene.room, size, ceilingYAt(scene, 0, 0)), 0],
        rotationY: 0,
        size,
        color: DEFAULT_COLORS[kind],
        material: kind === 'chair' ? 'fabric' : 'matte',
        ...extra,
      }
      lastKey = ''
      commit({ ...scene, items: [...scene.items, item] })
      set({ selectedId: item.id, selectedIds: [item.id], planSelected: false, selectedPart: null })
      return item.id
    },

    removeItem: (id) => {
      const { scene } = get()
      lastKey = ''
      commit(pruneGroups({ ...scene, items: scene.items.filter((i) => i.id !== id) }))
      set((s) => ({ selectedId: null, selectedIds: s.selectedIds.filter((x) => x !== id), selectedGroupId: null, selectedPart: null }))
    },

    duplicateItem: (id) => {
      const { scene } = get()
      const src = scene.items.find((i) => i.id === id)
      if (!src) return
      const copy: Item = { ...src, id: newId(), name: `${src.name} copy`, position: [src.position[0] + 0.4, src.position[1], src.position[2] + 0.4] }
      lastKey = ''
      commit({ ...scene, items: [...scene.items, copy] })
      set({ selectedId: copy.id, selectedIds: [copy.id], planSelected: false, selectedPart: null })
    },

    undo: () => {
      const { past, scene, future } = get()
      if (!past.length) return
      lastKey = ''
      set({ scene: past[past.length - 1], past: past.slice(0, -1), future: [scene, ...future], selectedId: null, selectedIds: [], selectedGroupId: null, planSelected: false, selectedPart: null })
    },

    redo: () => {
      const { past, scene, future } = get()
      if (!future.length) return
      lastKey = ''
      set({ scene: future[0], past: [...past, scene], future: future.slice(1), selectedId: null, selectedIds: [], selectedGroupId: null, planSelected: false, selectedPart: null })
    },

    upsertTask: (t) =>
      set((s) => ({
        tasks: s.tasks.some((x) => x.id === t.id) ? s.tasks.map((x) => (x.id === t.id ? { ...x, ...t } : x)) : [...s.tasks, t],
      })),
    removeTask: (id) => set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) })),
  }
})


// Dev-only handle for automated UI checks.
if (import.meta.env.DEV) (window as any).__store = useStore
