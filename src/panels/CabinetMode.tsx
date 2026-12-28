import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent, ReactNode } from 'react'
import { DOOR_PANELS, DOOR_STYLES, HANDLE_STYLES, interiorHeight, KITCHEN_DEFAULTS, LED_ROUTES, MIN_BAY_SHARE, PANEL_DEFAULTS, sanitizeCabinet, type CabinetConfig, type DoorPanel, type DoorSpec, type DoorStyle, type HandleStyle, type Interior, type InteriorType, type LedRoute, type LedRun, type Item, type PartStyle, type Vec3 } from '../../shared/schema'
import { allFunctions, bayGeometry, bayLayout, boardArea, boardFace, cabinetErrors, cabinetModel, defaultCabinetFor, doorSpan, layoutOf, packDrawers, refBounds, restackExternal, type BayFunction, type CabinetRef } from '../cabinet'
import { Icon } from '../icons'
import { useStore } from '../store'
import { CabinetStage, type StageAnchor, type StageApi, type StageSel, type StageView } from './CabinetStage'
import { CabinetDock, HANDLE_LABEL, type DropPayload } from './CabinetDock'
import { allItems, itemGroups, sizedRange, interiorName, itemSpec, type AddKind } from '../cabinetItems'
import { Seg, Switch, Tile } from './cabinetUi'
import { KitchenSections } from './CabinetKitchen'
import { CabinetMaterials } from './CabinetMaterials'
import { PBtn, PMenu, Pill, PSep } from './CabinetPill'
import { SEP, head as menuHead, type MenuEntry } from '../contextMenu'
import { LED_LABEL, LedThumb, PanelThumb, STYLE_LABEL, StyleThumb, allPanels, panelLabel } from './cabinetThumbs'
import { useKitsVersion } from '../extensions/useKits'
import { getKits, paramValues } from '../extensions/kits'
import type { KitParam } from '../../shared/extensions'
import { IconButton, NumField, Row, Section, SelectField } from './ui'
const mm = (v: number) => Math.round(v * 1000)
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
type Sel = CabinetRef | { type: 'bay'; bay: number }
type Snapshot = { config: CabinetConfig; size: Vec3 }
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
/** Fields for the parameters an extension kit offers (number of bottles, rib width, …). */
function KitParamFields({ params, values, onChange, compact }: { params: KitParam[]; values: Record<string, number> | undefined; onChange: (next: Record<string, number>) => void; compact?: boolean }) {
  const now = paramValues(params, values)
  return <>{params.map((p) => {
    const unitMm = p.unit === 'mm', shown = unitMm ? Math.round(now[p.id] * 1000) : now[p.id]
    const set = (x: number) => onChange({ ...now, [p.id]: unitMm ? x / 1000 : x })
    const field = <NumField prefix={compact ? p.label.slice(0, 7) : undefined} value={shown} digits={unitMm ? 0 : 2} step={p.step ?? (unitMm ? 5 : 1)} suffix={unitMm ? 'mm' : undefined} title={p.label} min={unitMm ? p.min * 1000 : p.min} max={unitMm ? p.max * 1000 : p.max} onChange={set} />
    return compact ? <span key={p.id}>{field}</span> : <Row key={p.id} label={p.label}>{field}</Row>
  })}</>
}
export function CabinetMode({ item, onClose }: { item: Item; onClose: () => void }) {
  useKitsVersion()
  const update = useStore((s) => s.updateItem)
  const [config, setConfigRaw] = useState<CabinetConfig>(() => sanitizeCabinet(item.cabinet ?? defaultCabinetFor(item)))
  const [size, setSize] = useState<Vec3>(() => [...item.size])
  /** Material overrides edited here; they reach the scene when the design is applied. */
  const [parts, setParts] = useState<Record<string, PartStyle>>(() => ({ ...(item.parts ?? {}) }))
  const sizeRef = useRef(size)
  sizeRef.current = size
  /** Every edit goes through here so external drawers stay stacked from the bottom. */
  const setConfig = useCallback((u: CabinetConfig | ((p: CabinetConfig) => CabinetConfig)) => setConfigRaw((prev) => (() => { const next = typeof u === 'function' ? u(prev) : u; return restackExternal(next, layoutOf(sizeRef.current, next).carcass) })()), [])
  const [sel, setSel] = useState<Sel>({ type: 'body' })
  const [bay, setBay] = useState(0)
  const [tab, setTab] = useState<'props' | 'materials'>('props')
  const [openBays, setOpenBays] = useState<boolean[]>(() => Array.from({ length: config.shelves.length }, () => config.open))
  const [view, setView] = useState<StageView>({ view: 'front', nonce: 0 })
  const [dims, setDims] = useState(true)
  const [leftOpen, setLeftOpen] = useState(false)
  const [rightOpen, setRightOpen] = useState(true)
  const [pillMenu, setPillMenu] = useState<string | null>(null)
  const [anchor, setAnchor] = useState<StageAnchor | null>(null)
  const [dropHint, setDropHint] = useState<{ bay: number; y?: number } | null>(null)
  const dragRef = useRef<DropPayload | null>(null)
  const stageApi = useRef<StageApi | null>(null)
  const [w] = size, t = config.thickness, n = config.shelves.length
  const lay = layoutOf(size, config), h = lay.carcass, hTotal = size[1], innerH = h - 2 * t
  useEffect(() => { setConfigRaw((p) => restackExternal(p, layoutOf(size, p).carcass)) }, [size, config.kitchen?.plinth, config.kitchen?.counter, config.kitchen?.counterThickness])
  const patch = (v: Partial<CabinetConfig>) => setConfig((prev) => ({ ...prev, ...v }))
  const model = useMemo(() => cabinetModel(size, config, Array.from({ length: n }, (_, i) => !!openBays[i])), [size, config, openBays, n])
  const boards = useMemo(() => cabinetModel(size, config).boards, [size, config])
  const errors = cabinetErrors(size, config)
  const draft = useMemo<Item>(() => ({ ...item, size, cabinet: config, parts: Object.keys(parts).length ? parts : undefined }), [item, size, config, parts])
  const selBay = sel.type === 'bay' || sel.type === 'door' || sel.type === 'shelf' ? sel.bay : sel.type === 'wall' ? sel.index : sel.type === 'interior' ? config.interiors[sel.index]?.bay ?? bay : sel.type === 'led' ? config.leds[sel.index]?.bay ?? bay : bay
  const pick = (s: Sel) => {
    setSel(s)
    if (s.type === 'bay' || s.type === 'door' || s.type === 'shelf') setBay(s.bay)
    else if (s.type === 'interior' && config.interiors[s.index]) setBay(config.interiors[s.index].bay)
    else if (s.type === 'led' && config.leds[s.index]) setBay(config.leds[s.index].bay)
  }
  // ---- Undo and redo: snapshots of the design, close edits merged into one step.
  const hist = useRef<Snapshot[]>([{ config, size }])
  const pos = useRef(0)
  const skip = useRef(false)
  const lastEdit = useRef(0)
  const [, bump] = useState(0)
  useEffect(() => {
    if (skip.current) { skip.current = false; return }
    const now = Date.now(), top = hist.current[pos.current]
    if (top.config === config && top.size === size) return
    hist.current = hist.current.slice(0, pos.current + 1)
    if (now - lastEdit.current < 450 && pos.current > 0) hist.current[pos.current] = { config, size }
    else { hist.current.push({ config, size }); if (hist.current.length > 100) hist.current.shift(); pos.current = hist.current.length - 1 }
    lastEdit.current = now
    bump((v) => v + 1)
  }, [config, size])
  const go = (to: number) => {
    const s = hist.current[to]
    if (!s) return
    pos.current = to; skip.current = true; lastEdit.current = 0
    setConfigRaw(s.config); setSize(s.size); setSel({ type: 'body' }); bump((v) => v + 1)
  }
  const canUndo = pos.current > 0, canRedo = pos.current < hist.current.length - 1
  // ---- Editing
  const addItem = (kind: AddKind, targetBay = selBay, at?: number) => {
    const taken = [0, ...config.shelves[targetBay], ...config.interiors.filter((v) => v.bay === targetBay).map((v) => v.position), 1].sort((a, b) => a - b)
    let gap = 0
    for (let i = 1; i < taken.length - 1; i++) if (taken[i + 1] - taken[i] > taken[gap + 1] - taken[gap]) gap = i
    const position = at ?? (taken[gap] + taken[gap + 1]) / 2
    if (kind === 'shelf') {
      if (config.shelves[targetBay].length >= 15) return
      const shelves = config.shelves.map((v, i) => i === targetBay ? [...v, position].sort((a, b) => a - b) : v)
      patch({ shelves }); pick({ type: 'shelf', bay: targetBay, index: shelves[targetBay].indexOf(position) })
      return
    }
    if (config.interiors.length >= 80) return
    const spec = itemSpec(kind)
    if (!spec.type) return
    const height = spec.height ?? interiorHeight(spec.type)
    const flush = spec.type === 'mirror' || spec.type === 'carousel' || spec.type === 'bottle'
    patch({ interiors: [...config.interiors, {
      type: spec.type, bay: targetBay, position: flush ? 0.5 : position, height,
      ...(spec.external ? { external: true } : {}), ...(spec.depth ? { depth: spec.depth } : {}), ...(spec.variant ? { variant: spec.variant } : {}),
    }] })
    pick({ type: 'interior', index: config.interiors.length })
  }
  const removeInterior = (index: number) => { const b = config.interiors[index]?.bay ?? bay; patch({ interiors: config.interiors.filter((_, j) => j !== index) }); pick({ type: 'bay', bay: b }) }
  const removeLed = (index: number) => { const b = config.leds[index]?.bay ?? bay; patch({ leds: config.leds.filter((_, j) => j !== index) }); pick({ type: 'bay', bay: b }) }
  /** Deletes a shelf, interior item or LED run. Takes the target as an argument so menus can use it right after a right-click. */
  const removeRef = (ref: CabinetRef) => {
    if (ref.type === 'shelf') { patch({ shelves: config.shelves.map((v, i) => i === ref.bay ? v.filter((_, j) => j !== ref.index) : v) }); pick({ type: 'bay', bay: ref.bay }) }
    else if (ref.type === 'interior') removeInterior(ref.index)
    else if (ref.type === 'led') removeLed(ref.index)
  }
  const removeSel = () => removeRef(sel as CabinetRef)
  const duplicateRef = (ref: CabinetRef) => {
    if (ref.type === 'shelf') {
      const p = config.shelves[ref.bay]?.[ref.index]
      if (p === undefined || config.shelves[ref.bay].length >= 15) return
      const next = clamp(p + 0.09 / innerH, 0.02, 0.98)
      const shelves = config.shelves.map((v, i) => i === ref.bay ? [...v, next].sort((a, b) => a - b) : v)
      patch({ shelves }); pick({ type: 'shelf', bay: ref.bay, index: shelves[ref.bay].indexOf(next) })
    } else if (ref.type === 'interior') {
      const v = config.interiors[ref.index]
      if (!v || config.interiors.length >= 80) return
      patch({ interiors: [...config.interiors, { ...v, position: clamp(v.position + (v.height + 0.02) / innerH, 0.02, 0.98) }] }); pick({ type: 'interior', index: config.interiors.length })
    } else if (ref.type === 'led') {
      const v = config.leds[ref.index]
      if (!v || config.leds.length >= 40) return
      patch({ leds: [...config.leds, { ...v }] }); pick({ type: 'led', index: config.leds.length })
    }
  }
  /** Bay widths are shares of the clear width. These keep them adding up while one changes. */
  const clearTotal = w - (n + 1) * t
  const setBayClear = (i: number, valueMm: number) => setConfig((prev) => {
    const ws = prev.bayWidths, count = ws.length
    if (count < 2) return prev
    const share = clamp(valueMm / 1000 / clearTotal, MIN_BAY_SHARE, 1 - MIN_BAY_SHARE * (count - 1))
    const others = ws.reduce((a, b, k) => (k === i ? a : a + b), 0)
    return { ...prev, bayWidths: ws.map((x, k) => k === i ? share : (x * (1 - share)) / others) }
  })
  const moveWall = useCallback((i: number, x: number) => setConfig((prev) => {
    const ws = prev.bayWidths, tt = prev.thickness, nn = ws.length
    const total = sizeRef.current[0] - (nn + 1) * tt, xl0 = -sizeRef.current[0] / 2 + tt
    const lo = ws.slice(0, i - 1).reduce((a, b) => a + b, 0), hi = lo + ws[i - 1] + ws[i]
    const cum = clamp((x + tt / 2 - xl0 - i * tt) / total, lo + MIN_BAY_SHARE, hi - MIN_BAY_SHARE)
    return { ...prev, bayWidths: ws.map((v, k) => k === i - 1 ? cum - lo : k === i ? hi - cum : v) }
  }), [setConfig])
  const setWallPair = (i: number, leftMm: number) => setConfig((prev) => {
    const ws = prev.bayWidths, pair = ws[i - 1] + ws[i], left = clamp(leftMm / 1000 / clearTotal, MIN_BAY_SHARE, pair - MIN_BAY_SHARE)
    return { ...prev, bayWidths: ws.map((v, k) => k === i - 1 ? left : k === i ? pair - left : v) }
  })
  const equalize = () => patch({ bayWidths: Array.from({ length: n }, () => 1 / n) })
  const setBays = (count: number) => {
    const c = Math.max(1, Math.min(8, Math.round(count)))
    setConfig((prev) => sanitizeCabinet({ ...prev, shelves: Array.from({ length: c }, (_, i) => prev.shelves[i] ?? []), interiors: prev.interiors.filter((v) => v.bay < c), leds: prev.leds.filter((v) => v.bay < c), bayDoors: Array.from({ length: c }, (_, i) => prev.bayDoors[i]), bayWidths: undefined }))
    setOpenBays((o) => Array.from({ length: c }, (_, i) => !!o[i]))
    setBay((b) => Math.min(b, c - 1)); setSel({ type: 'body' })
  }
  const setDoor = (i: number, v: Partial<DoorSpec>) => patch({ bayDoors: config.bayDoors.map((d, j) => j === i ? { ...d, ...v } : d) })
  const setInterior = (index: number, v: Partial<Interior>) => patch({ interiors: config.interiors.map((a, j) => j === index ? { ...a, ...v } : a) })
  const setLed = (index: number, v: Partial<LedRun>) => patch({ leds: config.leds.map((a, j) => j === index ? { ...a, ...v } : a) })
  const addLed = (route: LedRoute, target = selBay) => { if (config.leds.length >= 40) return; patch({ leds: [...config.leds, { bay: target, route, shelf: -1, on: true }] }); pick({ type: 'led', index: config.leds.length }) }
  const applyFunction = (target: number, fn: BayFunction) => {
    const layout = bayLayout(fn, innerH)
    const k = config.kitchen
    // Sinks and hobs live on the worktop: choosing the function also puts one above this bay.
    const kitchen = k && k.counter && (layout.sink || layout.hob)
      ? { ...k, sinks: layout.sink && !k.sinks.some((x) => x.bay === target) ? [...k.sinks, { bay: target, bowls: (geo.clear[target] >= 0.8 ? 2 : 1) as 1 | 2, faucet: true }] : k.sinks, hobs: layout.hob && !k.hobs.some((x) => x.bay === target) ? [...k.hobs, { bay: target, kind: 'induction' as const }] : k.hobs }
      : k
    patch({ shelves: config.shelves.map((s, i) => i === target ? layout.shelves : s), interiors: [...config.interiors.filter((v) => v.bay !== target), ...layout.interiors.map((v) => ({ ...v, bay: target }))], ...(kitchen ? { kitchen } : {}) })
    pick({ type: 'bay', bay: target })
  }
  const moveTo = (ref: CabinetRef, position: number, targetBay: number) => {
    if (ref.type === 'shelf') setConfig((prev) => ({ ...prev, shelves: prev.shelves.map((v, i) => i === ref.bay ? v.map((x, j) => j === ref.index ? position : x) : v) }))
    else if (ref.type === 'interior') setConfig((prev) => {
      const cur = prev.interiors[ref.index]
      if (!cur) return prev
      // External drawers keep their stacked height; everything can change bay by dragging sideways.
      return { ...prev, interiors: prev.interiors.map((v, i) => i === ref.index ? { ...v, bay: Math.min(targetBay, prev.shelves.length - 1), ...(v.external ? {} : { position }) } : v) }
    })
  }
  const latest = useRef({ config, sel })
  latest.current = { config, sel }
  /** After a drag, keep each bay's shelves in order and follow the shelf the user moved. */
  const sortShelves = useCallback(() => {
    const { config: c, sel: s } = latest.current
    if (s.type !== 'shelf') return
    const value = c.shelves[s.bay]?.[s.index]
    if (value === undefined) return
    const sorted = [...c.shelves[s.bay]].sort((a, b) => a - b)
    setConfig({ ...c, shelves: c.shelves.map((v, i) => i === s.bay ? sorted : v) })
    setSel({ type: 'shelf', bay: s.bay, index: sorted.indexOf(value) })
  }, [setConfig])
  const toggleDoor = (i: number) => setOpenBays((o) => Array.from({ length: n }, (_, j) => j === i ? !o[j] : !!o[j]))
  const allOpen = config.doors && Array.from({ length: n }, (_, i) => !!openBays[i] || config.bayDoors[i].style === 'none').every(Boolean)
  const toggleAll = () => setOpenBays(Array.from({ length: n }, () => !allOpen))
  // ---- Keys: Esc closes, Delete removes, Cmd/Ctrl+Z undoes.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); onClose(); return }
    if (typing(e.target)) return
    if ((e.key === 'Delete' || e.key === 'Backspace') && (sel.type === 'shelf' || sel.type === 'interior' || sel.type === 'led')) { e.preventDefault(); removeSel() }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd' && (sel.type === 'shelf' || sel.type === 'interior' || sel.type === 'led')) { e.preventDefault(); duplicateRef(sel) }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); go(e.shiftKey ? pos.current + 1 : pos.current - 1) }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); go(pos.current + 1) }
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e)
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [])
  /** One entry point for everything that can be dragged from the dock (or clicked there): where it lands decides which bay it changes. */
  const applyPayload = (pl: DropPayload, targetBay: number = selBay, position?: number) => {
    const b = clamp(targetBay, 0, n - 1)
    const door = config.bayDoors[b]
    const ensureDoors = () => { if (!config.doors) patch({ doors: true }) }
    if (pl.kind === 'item') addItem(pl.value, b, position)
    else if (pl.kind === 'panel') { ensureDoors(); setDoor(b, { panel: pl.value, ...PANEL_DEFAULTS(pl.value), ...(door.style === 'none' ? { style: 'left' as DoorStyle } : {}) }); pick({ type: 'door', bay: b }) }
    else if (pl.kind === 'style') { ensureDoors(); setDoor(b, { style: pl.value }); pick({ type: 'door', bay: b }) }
    else if (pl.kind === 'handle') { ensureDoors(); setDoor(b, { handle: pl.value }); pick({ type: 'door', bay: b }) }
    else if (pl.kind === 'fn') applyFunction(b, pl.value)
    else if (pl.kind === 'led') addLed(pl.value, b)
  }
  const readPayload = (e: DragEvent): DropPayload | null => {
    if (dragRef.current) return dragRef.current
    try { return JSON.parse(e.dataTransfer.getData('application/x-cabinet-drop')) as DropPayload } catch { return null }
  }
  const onDragOver = (e: DragEvent) => {
    const pl = dragRef.current
    if (!pl) return
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy'
    const at = stageApi.current?.locate(e.clientX, e.clientY)
    setDropHint(at ? { bay: at.bay, ...(pl.kind === 'item' && pl.value !== 'drawer-ext' ? { y: at.position } : {}) } : null)
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault(); setDropHint(null)
    const pl = readPayload(e), at = stageApi.current?.locate(e.clientX, e.clientY)
    dragRef.current = null
    if (pl && at) applyPayload(pl, at.bay, pl.kind === 'item' ? at.position : undefined)
  }
  // ---- Right-click menu on the 3D view
  const menuFor = (ref: CabinetRef | null): MenuEntry[] => {
    if (!ref || ref.type === 'body') return [
      menuHead('Tủ'),
      { label: 'Thêm khoang', run: () => setBays(n + 1), disabled: n >= 8 },
      { label: 'Bớt khoang', run: () => setBays(n - 1), disabled: n <= 1 },
      { label: 'Chia đều bề rộng các khoang', run: equalize },
      SEP,
      { label: config.doors ? 'Tắt cánh' : 'Bật cánh', run: () => patch({ doors: !config.doors }) },
      { label: 'Mở hoặc đóng thử mọi cánh', run: toggleAll, disabled: !config.doors },
    ]
    if (ref.type === 'wall') return [menuHead(`Vách ngăn ${ref.index}`), { label: 'Chia đều bề rộng các khoang', run: equalize }]
    if (ref.type === 'door') {
      const d = config.bayDoors[ref.bay]
      return [
        menuHead(`Cánh · Khoang ${ref.bay + 1}`),
        { label: openBays[ref.bay] ? 'Đóng cánh thử' : 'Mở cánh thử', run: () => toggleDoor(ref.bay), disabled: d.style === 'none' },
        { label: 'Kiểu mở', children: DOOR_STYLES.map((x) => ({ label: STYLE_LABEL[x], checked: d.style === x, run: () => setDoor(ref.bay, { style: x }) })) },
        { label: 'Mặt cánh', children: allPanels().map((x) => ({ label: panelLabel(x), checked: d.panel === x, run: () => setDoor(ref.bay, { panel: x, ...PANEL_DEFAULTS(x) }) })) },
        { label: 'Tay nắm', children: HANDLE_STYLES.map((x) => ({ label: HANDLE_LABEL[x], checked: d.handle === x, run: () => setDoor(ref.bay, { handle: x }) })) },
        SEP,
        { label: 'Áp dụng kiểu này cho mọi khoang', run: () => patch({ bayDoors: config.bayDoors.map((x, j) => j === ref.bay ? x : { ...d, style: d.style === 'left' || d.style === 'right' ? (j % 2 === 0 ? 'left' : 'right') : d.style }) }) },
      ]
    }
    const name = ref.type === 'shelf' ? `Đợt ${ref.index + 1}` : ref.type === 'interior' ? (config.interiors[ref.index] ? interiorName(config.interiors[ref.index]) : 'Nội thất') : 'Đường LED'
    const it = ref.type === 'interior' ? config.interiors[ref.index] : undefined
    return [
      menuHead(name),
      { label: 'Nhân đôi', shortcut: 'Mod+D', run: () => duplicateRef(ref) },
      it?.type === 'drawer' ? { label: it.external ? 'Chuyển vào trong cánh' : 'Chuyển ra ngoài cánh', run: () => setInterior(ref.index, { external: !it.external }) } : false,
      ref.type === 'led' ? { label: config.leds[ref.index]?.on ? 'Tắt LED' : 'Bật LED', run: () => setLed(ref.index, { on: !config.leds[ref.index]?.on }) } : false,
      SEP,
      { label: 'Xóa', shortcut: 'Backspace', danger: true, run: () => removeRef(ref) },
    ]
  }
  // ---- Floating tools: where the selection is, in the 3D view
  const anchorWorld = useMemo<{ top: Vec3; bottom: Vec3 } | null>(() => {
    const d = size[2], g = bayGeometry(size, config)
    if (sel.type === 'body') return { top: [0, hTotal, d / 2], bottom: [0, 0, d / 2] }
    if (sel.type === 'bay') return g.center[sel.bay] === undefined ? null : { top: [g.center[sel.bay], lay.plinth + h, d / 2], bottom: [g.center[sel.bay], lay.plinth, d / 2] }
    const b = refBounds(model.parts, sel)
    if (!b) return null
    const cx = (b.min[0] + b.max[0]) / 2
    return { top: [cx, b.max[1], b.max[2]], bottom: [cx, b.min[1], b.max[2]] }
  }, [sel, model.parts, size, config, h, hTotal, lay.plinth])
  const selKey = JSON.stringify(sel)
  useEffect(() => { setPillMenu(null) }, [selKey])
  const elevation = (position: number) => mm(lay.plinth + t + position * innerH)
  const fromElevation = (v: number) => innerH > 0 ? clamp((v / 1000 - lay.plinth - t) / innerH, 0.02, 0.98) : 0.5
  const geo = bayGeometry(size, config)
  const ledText = (r: LedRun) => `${LED_LABEL[r.route]}${r.route === 'shelf' ? (r.shelf < 0 ? ' · mọi đợt' : ` · đợt ${r.shelf + 1}`) : ''}`
  // ---- Outliner
  const row = (key: string, depth: number, active: boolean, label: string, meta: string | undefined, on: () => void, del?: () => void, dim = false) => (
    <div key={key} className={'cab-node' + (active ? ' on' : '') + (dim ? ' dim' : '')} style={{ paddingLeft: 8 + depth * 14 }} onClick={on} role="treeitem" aria-selected={active}>
      <span className="cab-node-label">{label}</span>{meta && <span className="cab-node-meta">{meta}</span>}
      {del && <button className="cab-node-del" onClick={(e) => { e.stopPropagation(); del() }} aria-label={`Xóa ${label}`} title="Xóa"><Icon.trash /></button>}
    </div>
  )
  const outline = [
    row('body', 0, sel.type === 'body', item.name || 'Tủ', `${mm(w)} × ${mm(hTotal)} × ${mm(size[2])}`, () => pick({ type: 'body' })),
    ...config.shelves.flatMap((shelves, i) => [
      row(`b${i}`, 1, sel.type === 'bay' && sel.bay === i, `Khoang ${i + 1}`, `${mm(geo.clear[i])} mm`, () => pick({ type: 'bay', bay: i })),
      row(`d${i}`, 2, sel.type === 'door' && sel.bay === i, config.doors ? `Cánh · ${STYLE_LABEL[config.bayDoors[i].style]}${config.bayDoors[i].style !== 'none' ? ' · ' + panelLabel(config.bayDoors[i].panel) : ''}` : 'Không cánh', undefined, () => pick({ type: 'door', bay: i }), undefined, !config.doors),
      ...shelves.map((p, j) => row(`s${i}.${j}`, 2, sel.type === 'shelf' && sel.bay === i && sel.index === j, `Đợt ${j + 1}`, `${elevation(p)} mm`, () => pick({ type: 'shelf', bay: i, index: j }),
        () => { patch({ shelves: config.shelves.map((v, k) => k === i ? v.filter((_, m) => m !== j) : v) }); pick({ type: 'bay', bay: i }) })),
      ...config.interiors.flatMap((v, k) => v.bay !== i ? [] : [row(`i${k}`, 2, sel.type === 'interior' && sel.index === k, interiorName(v), sizedRange(v.type) && v.type !== 'divider' && v.type !== 'mirror' ? `${mm(v.height)} mm` : `${elevation(v.position)} mm`, () => pick({ type: 'interior', index: k }), () => removeInterior(k))]),
      ...config.leds.flatMap((v, k) => v.bay !== i ? [] : [row(`l${k}`, 2, sel.type === 'led' && sel.index === k, `LED · ${ledText(v)}`, v.on ? undefined : 'tắt', () => pick({ type: 'led', index: k }), () => removeLed(k), !v.on)]),
    ]),
  ]
  // ---- Materials
  const sheet = (r: string) => r === 'main' || r === 'wood'
  const groups = [...new Set(boards.filter((b) => sheet(b.role)).map((b) => b.thickness))].sort((a, b) => b - a).map((thickness) => {
    const list = boards.filter((b) => sheet(b.role) && b.thickness === thickness), area = list.reduce((sum, b) => sum + boardArea(b), 0)
    const tooLarge = list.filter((b) => { const [x, y] = boardFace(b); return !((x <= config.sheetWidth && y <= config.sheetHeight) || (y <= config.sheetWidth && x <= config.sheetHeight)) })
    return { thickness, area, sheets: Math.ceil(area * (1 + config.waste / 100) / (config.sheetWidth * config.sheetHeight)), tooLarge }
  })
  const glassArea = boards.filter((b) => b.role === 'glass').reduce((sum, b) => sum + boardArea(b), 0)
  const mirrorArea = boards.filter((b) => b.role === 'mirror').reduce((sum, b) => sum + boardArea(b), 0)
  const exportCsv = () => {
    const rows = [['Chi tiết', 'Dài (mm)', 'Rộng (mm)', 'Dày (mm)'], ...boards.map((b) => { const [a, z] = boardFace(b); return [b.name, String(mm(a)), String(mm(z)), String(mm(b.thickness))] })]
    const csv = '\ufeff' + rows.map((r) => r.map((v) => `"${v.replaceAll('"', '""')}"`).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); const a = document.createElement('a'); a.href = url; a.download = 'cabinet-cut-list.csv'; a.click(); URL.revokeObjectURL(url)
  }
  // ---- Inspector: header (what is selected) and body (its settings)
  const head = (() => {
    if (sel.type === 'shelf') return { icon: <span className="cb-glyph">▤</span>, title: `Đợt ${sel.index + 1}`, sub: `Khoang ${sel.bay + 1}`, del: removeSel }
    if (sel.type === 'interior') { const v = config.interiors[sel.index]; return { icon: <span className="cb-glyph">▱</span>, title: v ? interiorName(v) : 'Nội thất', sub: v ? `Khoang ${v.bay + 1}` : '', del: removeSel } }
    if (sel.type === 'led') { const v = config.leds[sel.index]; return { icon: <Icon.bulb />, title: 'Đường LED', sub: v ? `Khoang ${v.bay + 1} · ${ledText(v)}` : '', del: removeSel } }
    if (sel.type === 'door') return { icon: <Icon.door />, title: `Cánh · Khoang ${sel.bay + 1}`, sub: config.doors ? `${STYLE_LABEL[config.bayDoors[sel.bay].style]} · ${panelLabel(config.bayDoors[sel.bay].panel)}` : 'Đang tắt cánh', del: undefined }
    if (sel.type === 'wall') return { icon: <span className="cb-glyph">┃</span>, title: `Vách ngăn ${sel.index}`, sub: `Giữa khoang ${sel.index} và ${sel.index + 1}`, del: undefined }
    if (sel.type === 'bay') return { icon: <Icon.layers />, title: `Khoang ${sel.bay + 1}`, sub: `Rộng lọt lòng ${mm(geo.clear[sel.bay])} mm`, del: undefined }
    return { icon: <Icon.cube />, title: item.name || 'Tủ', sub: `${n} khoang · ván ${mm(t)} mm`, del: undefined }
  })()
  const ledList = (target: number | null) => config.leds.map((r, i) => ({ r, i })).filter(({ r }) => target === null || r.bay === target)
  const ledBlock = (target: number | null) => (
    <Section title="LED trong tủ" count={ledList(target).length} help="Chọn đường đi của dải LED: dưới nóc, dưới từng đợt, dọc hai bên vách, dọc hậu hoặc viền quanh khoang." actions={<IconButton label="Thêm đường LED" onClick={() => addLed('top', target ?? selBay)}><Icon.plus /></IconButton>}>
      {ledList(target).length === 0 && <p className="hint">Chưa có LED. Chọn một đường đi bên dưới.</p>}
      {ledList(target).map(({ r, i }) => (
        <div key={i} className={'cb-item' + (sel.type === 'led' && sel.index === i ? ' on' : '')} onClick={() => pick({ type: 'led', index: i })}>
          <span className="cb-item-thumb"><LedThumb route={r.route} /></span>
          <span className="cb-item-text"><strong>{ledText(r)}</strong><span>Khoang {r.bay + 1}</span></span>
          <input type="checkbox" role="switch" className="switch" checked={r.on} onClick={(e) => e.stopPropagation()} onChange={(e) => setLed(i, { on: e.target.checked })} aria-label="Bật LED" />
        </div>
      ))}
      <div className="cb-tiles c4">{LED_ROUTES.map((r) => <Tile key={r} on={false} label={LED_LABEL[r]} onClick={() => addLed(r, target ?? selBay)} title={`Thêm LED: ${LED_LABEL[r]}`}><LedThumb route={r} /></Tile>)}</div>
    </Section>
  )
  /** Bay functions, the group that fits this cabinet first (kitchen or wardrobe). */
  const fnTiles = (pickFn: (id: BayFunction) => void) => (config.kitchen ? (['kitchen', 'wardrobe'] as const) : (['wardrobe', 'kitchen'] as const)).map((gr) => (
    <div key={gr} className="cb-fn-group"><span>{gr === 'wardrobe' ? 'Tủ quần áo' : 'Tủ bếp'}</span>
      <div className="cb-tiles c2">{allFunctions().filter((f) => f.group === gr).map((f) => <button key={f.id} className="cb-fn" onClick={() => pickFn(f.id)} title={f.hint}><strong>{f.label}</strong><span>{f.hint}</span></button>)}</div>
    </div>
  ))
  const inspector = (() => {
    if (sel.type === 'wall') {
      const i = sel.index, g = bayGeometry(size, config)
      if (g.clear[i] === undefined) return null
      return <Section title="Chia bề rộng">
        <div className="cb-grid2">
          <NumField prefix={`K${i}`} value={mm(g.clear[i - 1])} digits={0} step={10} suffix="mm" title={`Rộng khoang ${i}`} min={80} onChange={(x) => setWallPair(i, x)} />
          <NumField prefix={`K${i + 1}`} value={mm(g.clear[i])} digits={0} step={10} suffix="mm" title={`Rộng khoang ${i + 1}`} min={80} onChange={(x) => setWallPair(i, mm(g.clear[i - 1] + g.clear[i]) - x)} />
        </div>
        <p className="hint">Kéo vách ngăn sang trái hoặc phải trong khung 3D để đổi bề rộng hai khoang cạnh nhau.</p>
        <button className="cb-wide" onClick={equalize}>Chia đều bề rộng các khoang</button>
      </Section>
    }
    if (sel.type === 'shelf') {
      const p = config.shelves[sel.bay]?.[sel.index]
      if (p === undefined) return null
      return <Section title="Vị trí">
        <Row label="Cao độ"><NumField prefix="Y" value={elevation(p)} digits={0} step={10} suffix="mm" title="Cao độ" min={mm(lay.plinth + t)} max={Math.max(mm(lay.plinth + t), mm(lay.plinth + h - t))} onChange={(v) => { const next = [...config.shelves[sel.bay]]; next[sel.index] = fromElevation(v); patch({ shelves: config.shelves.map((s, i) => i === sel.bay ? next : s) }) }} /></Row>
        <p className="hint">Cao độ tính từ đáy tủ. Kéo đợt lên xuống trong khung 3D, rồi nhập số để chỉnh chính xác.</p>
      </Section>
    }
    if (sel.type === 'interior') {
      const v = config.interiors[sel.index]
      if (!v) return null
      const set = (x: Partial<Interior>) => setInterior(sel.index, x)
      const range = sizedRange(v.type), hasHeight = !!range
      const [lo, hi] = range ?? [80, 600]
      return <>
        {v.type === 'drawer' && <Section title="Kiểu ngăn kéo">
          <Seg label="Vị trí ngăn kéo" value={v.external ? 'out' : 'in'} options={[{ value: 'in', label: 'Trong cánh', title: 'Ngăn kéo nằm sau cánh' }, { value: 'out', label: 'Ngoài cánh', title: 'Mặt ngăn kéo nằm cùng mặt phẳng cánh và luôn nhìn thấy' }]} onChange={(x) => set({ external: x === 'out', ...(x === 'out' ? { height: Math.max(v.height, 0.15) } : {}) })} />
          {v.external && <p className="hint">Ngăn kéo ngoài tự xếp từ đáy lên. Cánh của khoang bắt đầu ngay phía trên chúng.</p>}
        </Section>}
        <Section title="Kích thước và vị trí">
          {v.type === 'desk' && <Row label="Sâu"><NumField prefix="S" value={mm(v.depth ?? 0.45)} digits={0} step={10} suffix="mm" title="Độ sâu mặt bàn" min={100} max={1500} onChange={(x) => set({ depth: x / 1000 })} /></Row>}
          {hasHeight && <Row label="Cao"><NumField prefix="C" value={mm(v.height)} digits={0} step={10} suffix="mm" title="Chiều cao" min={lo} max={hi} onChange={(x) => set({ height: x / 1000 })} /></Row>}
          {(v.type === 'drawer' || v.type === 'basket' || v.type === 'bin' || v.type === 'hamper') && <div className="cb-chips">{[120, 150, 200, 250, 300].map((c) => <button key={c} className={mm(v.height) === c ? 'on' : ''} onClick={() => set({ height: c / 1000 })}>{c}</button>)}</div>}
          <Row label="Cao độ">{v.type === 'drawer' && v.external ? <span className="pp-value muted">Tự xếp</span> : <NumField prefix="Y" value={elevation(v.position)} digits={0} step={10} suffix="mm" title="Cao độ tâm" min={mm(lay.plinth + t)} max={Math.max(mm(lay.plinth + t), mm(lay.plinth + h - t))} onChange={(x) => set({ position: fromElevation(x) })} />}</Row>
          <Row label="Khoang"><SelectField label="Khoang" value={String(v.bay)} options={config.shelves.map((_, i) => ({ value: String(i), label: `Khoang ${i + 1}` }))} onChange={(x) => { set({ bay: Number(x) }); setBay(Number(x)) }} /></Row>
        </Section>
        {getKits().interiors.get(v.type)?.params?.length ? <Section title="Thông số của tiện ích"><KitParamFields params={getKits().interiors.get(v.type)!.params!} values={v.params} onChange={(next) => set({ params: next })} /></Section> : null}
      </>
    }
    if (sel.type === 'led') {
      const r = config.leds[sel.index]
      if (!r) return null
      return <>
        <Section title="Đường đi">
          <div className="cb-tiles c4">{LED_ROUTES.map((x) => <Tile key={x} on={r.route === x} label={LED_LABEL[x]} onClick={() => setLed(sel.index, { route: x })}><LedThumb route={x} /></Tile>)}</div>
          {r.route === 'shelf' && <Row label="Đợt"><SelectField label="Đợt" value={String(r.shelf)} options={[{ value: '-1', label: 'Mọi đợt trong khoang' }, ...(config.shelves[r.bay] ?? []).map((_, j) => ({ value: String(j), label: `Đợt ${j + 1}` }))]} onChange={(x) => setLed(sel.index, { shelf: Number(x) })} /></Row>}
        </Section>
        <Section title="Khoang">
          <Row label="Khoang"><SelectField label="Khoang" value={String(r.bay)} options={config.shelves.map((_, i) => ({ value: String(i), label: `Khoang ${i + 1}` }))} onChange={(x) => { setLed(sel.index, { bay: Number(x), shelf: -1 }); setBay(Number(x)) }} /></Row>
          <Switch checked={r.on} onChange={(v) => setLed(sel.index, { on: v })} label="Bật dải LED này" />
        </Section>
      </>
    }
    if (sel.type === 'door') {
      const i = sel.bay, d = config.bayDoors[i], span = doorSpan(config, i, h)
      const hasExt = config.interiors.some((v) => v.type === 'drawer' && v.external && v.bay === i)
      const slatted = d.panel === 'slat-v' || d.panel === 'slat-h' || d.panel === 'cnc-v' || d.panel === 'cnc-h' || d.panel === 'ribbed'
      const framed = d.panel === 'shaker' || d.panel === 'frame-glass'
      return <>
        {!config.doors && <p className="notice"><span>!</span>Tủ đang tắt cánh. <button className="linkbtn" onClick={() => patch({ doors: true })}>Bật cánh</button></p>}
        <Section title="Kiểu mở">
          <div className="cb-tiles c5">{DOOR_STYLES.map((s: DoorStyle) => <Tile key={s} on={d.style === s} label={STYLE_LABEL[s]} onClick={() => setDoor(i, { style: s })}><StyleThumb style={s} /></Tile>)}</div>
        </Section>
        {d.style !== 'none' && <>
          <Section title="Mặt cánh" help="Lam là các thanh gỗ đặt trên lưng tối. CNC là tấm ván phay rãnh. Kính ép vân là kính có các gân nổi.">
            <div className="cb-tiles c3">{allPanels().map((p: DoorPanel) => <Tile key={p} on={d.panel === p} label={panelLabel(p)} onClick={() => setDoor(i, { panel: p, ...PANEL_DEFAULTS(p) })}><PanelThumb panel={p} /></Tile>)}</div>
            {slatted && <>
              <div className="cb-grid2">
                <NumField prefix="Bước" value={mm(d.pitch)} digits={1} step={1} suffix="mm" title="Bước lam" min={10} max={300} onChange={(x) => setDoor(i, { pitch: x / 1000, gap: Math.min(d.gap, x / 1000 - 0.004) })} />
                <NumField prefix="Khe" value={mm(d.gap)} digits={1} step={1} suffix="mm" title="Khe hở" min={2} max={Math.max(2, mm(d.pitch) - 4)} onChange={(x) => setDoor(i, { gap: x / 1000 })} />
              </div>
              <p className="hint">Bản lam rộng {Math.max(6, mm(d.pitch - d.gap))} mm, cách nhau {mm(d.pitch)} mm tim đến tim.</p>
            </>}
            {framed && <Row label="Khung"><NumField prefix="W" value={mm(d.frame)} digits={0} step={5} suffix="mm" title="Bề rộng khung" min={20} max={200} onChange={(x) => setDoor(i, { frame: x / 1000 })} /></Row>}
            {getKits().panels.get(d.panel)?.params?.length ? <KitParamFields params={getKits().panels.get(d.panel)!.params!} values={d.params} onChange={(next) => setDoor(i, { params: next })} /> : null}
          </Section>
          <Section title="Tay nắm">
            <Seg label="Tay nắm" value={d.handle} options={HANDLE_STYLES.map((s) => ({ value: s, label: HANDLE_LABEL[s] }))} onChange={(s) => setDoor(i, { handle: s })} />
          </Section>
        </>}
        <Section title="Xem thử">
          <Switch checked={!!openBays[i]} onChange={() => toggleDoor(i)} label="Mở cánh này" />
          <button className="cb-wide" onClick={() => patch({ bayDoors: config.bayDoors.map((x, j) => j === i ? x : { ...d, style: d.style === 'left' || d.style === 'right' ? (j % 2 === 0 ? 'left' : 'right') : d.style }) })}>Áp dụng kiểu này cho mọi khoang</button>
          {hasExt && <p className="hint">Cánh chỉ cao {mm(span.hgt)} mm vì ngăn kéo ngoài giữ phần dưới mặt tủ.</p>}
          <p className="hint">Nhấp đúp vào cánh trong khung 3D để mở thử. Màu ván, kính và khung chỉnh ở Vật liệu của vật thể trong cảnh.</p>
        </Section>
      </>
    }
    if (sel.type === 'bay') {
      const i = sel.bay
      const drawers = config.interiors.map((v, k) => ({ v, k })).filter(({ v }) => v.bay === i && (v.type === 'drawer' || v.type === 'basket')).sort((a, b) => b.v.position - a.v.position)
      return <>
        <Section title="Bề rộng">
          <Row label="Rộng lọt lòng"><NumField prefix="R" value={mm(bayGeometry(size, config).clear[i] ?? 0)} digits={0} step={10} suffix="mm" title="Bề rộng khoang" min={80} onChange={(x) => setBayClear(i, x)} /></Row>
        </Section>
        <Section title="Công năng" help="Chọn một bố cục mẫu cho khoang. Bố cục thay toàn bộ nội thất hiện có của khoang và có thể hoàn tác.">
          {fnTiles((id) => applyFunction(i, id))}
        </Section>
        {drawers.length > 0 && (
          <Section title="Ngăn kéo" count={drawers.length} actions={<button className="small-btn" onClick={() => setConfig(packDrawers(config, i, h))} title="Dồn các ngăn kéo trong cánh sát nhau từ đáy lên">Xếp sát</button>}>
            {drawers.map(({ v, k }) => (
              <div key={k} className="cb-drawer">
                <button className="cb-drawer-name" onClick={() => pick({ type: 'interior', index: k })}>{interiorName(v)}</button>
                <NumField prefix="C" value={mm(v.height)} digits={0} step={10} suffix="mm" title={`Chiều cao ${interiorName(v)}`} min={80} max={600} onChange={(x) => setInterior(k, { height: x / 1000 })} />
                {v.type === 'drawer' && <label className="cb-mini" title="Mặt ngăn kéo nằm ngoài cánh"><input type="checkbox" checked={!!v.external} onChange={(e) => setInterior(k, { external: e.target.checked })} />Ngoài</label>}
                <IconButton label="Xóa" danger onClick={() => removeInterior(k)}><Icon.trash /></IconButton>
              </div>
            ))}
          </Section>
        )}
        <Section title="Thêm vào khoang">
          {itemGroups().map((gr) => <div key={gr} className="cb-add-group"><span>{gr}</span><div>{allItems().filter((it) => it.group === gr).map((it) => <button key={it.kind} onClick={() => addItem(it.kind, i)} title={it.hint}>+ {it.label}</button>)}</div></div>)}
        </Section>
        {ledBlock(i)}
      </>
    }
    return <>
      <KitchenSections config={config} size={size} patch={patch} setSize={setSize} />
      <Section title="Kích thước">
        <div className="cb-grid3">{(['R', 'C', 'S'] as const).map((label, i) => <NumField key={label} prefix={label} value={mm(size[i])} digits={0} step={10} title={['Rộng', 'Cao', 'Sâu'][i]} min={100} max={30000} onChange={(x) => setSize((s) => s.map((v, j) => j === i ? x / 1000 : v) as Vec3)} />)}</div>
        <p className="hint">Rộng · Cao · Sâu, tính bằng mm. Kéo chữ cái để thay đổi nhanh.</p>
        <Row label="Số khoang">
          <div className="cb-stepper"><button onClick={() => setBays(n - 1)} disabled={n <= 1} aria-label="Bớt khoang">−</button><span>{n}</span><button onClick={() => setBays(n + 1)} disabled={n >= 8} aria-label="Thêm khoang">+</button></div>
        </Row>
      </Section>
      {new Set(config.bayWidths.map((x) => Math.round(x * 1000))).size > 1 && <Section title="Bề rộng khoang"><button className="cb-wide" onClick={equalize}>Chia đều bề rộng các khoang</button></Section>}
      <Section title="Ván">
        <div className="cb-grid2">
          <NumField prefix="Thân" value={mm(t)} digits={0} step={1} suffix="mm" title="Dày ván" min={6} max={40} onChange={(x) => patch({ thickness: x / 1000 })} />
          <NumField prefix="Hậu" value={mm(config.backThickness)} digits={0} step={1} suffix="mm" title="Dày hậu" min={3} max={20} onChange={(x) => patch({ backThickness: x / 1000 })} />
        </div>
      </Section>
      <Section title="Cánh tủ">
        <Switch checked={config.doors} onChange={(v) => patch({ doors: v })} label="Có cánh tủ" />
        <Switch checked={config.open} onChange={(v) => patch({ open: v })} label="Mở cánh trong cảnh 3D" />
        <p className="hint">Chọn một cánh trong khung 3D hoặc ở danh sách để đổi kiểu mở, mặt cánh và tay nắm.</p>
      </Section>
      {ledBlock(null)}
      {!item.cabinet && <p className="hint cab-note">Áp dụng sẽ chuyển mẫu tủ hiện tại thành tủ ván chữ nhật theo cấu hình này.</p>}
    </>
  })()
  const estimate = <>
    <Section title="Dự toán vật liệu" defaultOpen={false}>
      <div className="cb-grid2">
        <NumField prefix="Rộng" value={mm(config.sheetWidth)} digits={0} step={10} suffix="mm" title="Rộng tấm" min={100} max={5000} onChange={(v) => patch({ sheetWidth: v / 1000 })} />
        <NumField prefix="Dài" value={mm(config.sheetHeight)} digits={0} step={10} suffix="mm" title="Dài tấm" min={100} max={5000} onChange={(v) => patch({ sheetHeight: v / 1000 })} />
      </div>
      <Row label="Hao hụt"><NumField value={config.waste} digits={0} step={1} suffix="%" title="Hao hụt" min={0} max={100} onChange={(v) => patch({ waste: v })} /></Row>
      {groups.map((g) => <div className="cab-total" key={g.thickness}><strong>Ván {mm(g.thickness)} mm</strong><span>{g.area.toFixed(2)} m² · tối thiểu theo diện tích: {g.sheets} tấm</span>{g.tooLarge.length > 0 && <span className="cab-error">Chi tiết lớn hơn tấm: {g.tooLarge.map((b) => b.name).join(', ')}</span>}</div>)}
      {glassArea > 0 && <div className="cab-total"><strong>Kính</strong><span>{glassArea.toFixed(2)} m²</span></div>}
      {mirrorArea > 0 && <div className="cab-total"><strong>Gương</strong><span>{mirrorArea.toFixed(2)} m²</span></div>}
      {config.interiors.some((v) => v.type === 'rod') && <div className="cab-total"><strong>Thanh treo</strong><span>{config.interiors.filter((v) => v.type === 'rod').length} thanh · dài mỗi thanh theo bề rộng khoang</span></div>}
      {config.leds.some((r) => r.on) && <div className="cab-total"><strong>LED</strong><span>{config.leds.filter((r) => r.on).length} đường · cần kiểm tra chiều dài thực tế khi lắp</span></div>}
      <p className="hint">Số tấm là ước tính theo diện tích và hao hụt, không phải sơ đồ cắt; số thực tế có thể cao hơn. Cánh lam và CNC tính như một tấm đặc. Chưa tính nẹp cạnh, vân gỗ, đường cưa và phụ kiện. Cánh phủ ngoài; hậu lọt lòng.</p>
    </Section>
    <Section title="Danh sách chi tiết" defaultOpen={false} count={boards.length} actions={<button className="small-btn" onClick={exportCsv} disabled={!boards.length}>Xuất CSV</button>}>
      <div className="cab-table"><table><thead><tr><th>Chi tiết</th><th>Dài × rộng × dày (mm)</th></tr></thead><tbody>{boards.map((b) => { const [a, z] = boardFace(b); return <tr key={b.name}><td>{b.name}</td><td>{mm(a)} × {mm(z)} × {mm(b.thickness)}</td></tr> })}</tbody></table></div>
    </Section>
  </>
  const materials = <CabinetMaterials draft={draft} setParts={setParts}>{estimate}</CabinetMaterials>
  // ---- The floating toolbar: the few controls you need for what is selected, next to it
  const pillBody = (): ReactNode => {
    const nudge = (deltaMm: number) => {
      if (sel.type === 'shelf') { const p = config.shelves[sel.bay]?.[sel.index]; if (p !== undefined) { const next = [...config.shelves[sel.bay]]; next[sel.index] = fromElevation(elevation(p) + deltaMm); patch({ shelves: config.shelves.map((x, i) => i === sel.bay ? next : x) }) } }
      else if (sel.type === 'interior') { const v = config.interiors[sel.index]; if (v && !v.external) setInterior(sel.index, { position: fromElevation(elevation(v.position) + deltaMm) }) }
    }
    const dupDel = (ref: CabinetRef) => <><PSep /><PBtn title="Nhân đôi (Cmd/Ctrl+D)" onClick={() => duplicateRef(ref)}><Icon.copy /></PBtn><PBtn title="Xóa (Delete)" danger onClick={() => removeRef(ref)}><Icon.trash /></PBtn></>
    if (sel.type === 'door') {
      const i = sel.bay, d = config.bayDoors[i]
      if (!config.doors) return <button className="cb-ptext" onClick={() => patch({ doors: true })}>Bật cánh tủ</button>
      const slatted = ['slat-v', 'slat-h', 'cnc-v', 'cnc-h', 'ribbed'].includes(d.panel), framed = d.panel === 'shaker' || d.panel === 'frame-glass'
      return <>
        {DOOR_STYLES.map((x) => <PBtn key={x} title={STYLE_LABEL[x]} on={d.style === x} onClick={() => setDoor(i, { style: x })}><span className="cb-pico"><StyleThumb style={x} /></span></PBtn>)}
        {d.style !== 'none' && <>
          <PSep />
          <PMenu id="panel" open={pillMenu} setOpen={setPillMenu} title="Mặt cánh" width={360} label={<><span className="cb-pico"><PanelThumb panel={d.panel} /></span>{panelLabel(d.panel)}</>}>
            <div className="cb-tiles c5">{allPanels().map((x) => <Tile key={x} on={d.panel === x} label={panelLabel(x)} onClick={() => { setDoor(i, { panel: x, ...PANEL_DEFAULTS(x) }); setPillMenu(null) }}><PanelThumb panel={x} /></Tile>)}</div>
          </PMenu>
          {slatted && <>
            <NumField prefix="Bước" value={mm(d.pitch)} digits={1} step={1} title="Bước lam" min={10} max={300} onChange={(x) => setDoor(i, { pitch: x / 1000, gap: Math.min(d.gap, x / 1000 - 0.004) })} />
            <NumField prefix="Khe" value={mm(d.gap)} digits={1} step={1} title="Khe hở" min={2} max={Math.max(2, mm(d.pitch) - 4)} onChange={(x) => setDoor(i, { gap: x / 1000 })} />
          </>}
          {framed && <NumField prefix="Khung" value={mm(d.frame)} digits={0} step={5} title="Bề rộng khung" min={20} max={200} onChange={(x) => setDoor(i, { frame: x / 1000 })} />}
          {getKits().panels.get(d.panel)?.params?.length ? <KitParamFields compact params={getKits().panels.get(d.panel)!.params!} values={d.params} onChange={(next) => setDoor(i, { params: next })} /> : null}
          <PMenu id="handle" open={pillMenu} setOpen={setPillMenu} title="Tay nắm" width={150} label={`Tay nắm: ${HANDLE_LABEL[d.handle]}`}>
            <div className="cb-plist">{HANDLE_STYLES.map((x) => <button key={x} className={d.handle === x ? 'on' : ''} onClick={() => { setDoor(i, { handle: x }); setPillMenu(null) }}>{HANDLE_LABEL[x]}</button>)}</div>
          </PMenu>
          <PSep />
          <PBtn title={openBays[i] ? 'Đóng cánh thử' : 'Mở cánh thử (hoặc nhấp đúp vào cánh)'} on={!!openBays[i]} onClick={() => toggleDoor(i)}><Icon.door /></PBtn>
        </>}
      </>
    }
    if (sel.type === 'shelf') {
      const p = config.shelves[sel.bay]?.[sel.index]
      if (p === undefined) return null
      return <>
        <PBtn title="Nâng lên 10 mm" onClick={() => nudge(10)}>▲</PBtn>
        <NumField prefix="Y" value={elevation(p)} digits={0} step={10} suffix="mm" title="Cao độ" min={mm(lay.plinth + t)} max={Math.max(mm(lay.plinth + t), mm(lay.plinth + h - t))} onChange={(x) => { const next = [...config.shelves[sel.bay]]; next[sel.index] = fromElevation(x); patch({ shelves: config.shelves.map((v, k) => k === sel.bay ? next : v) }) }} />
        <PBtn title="Hạ xuống 10 mm" onClick={() => nudge(-10)}>▼</PBtn>
        {dupDel(sel)}
      </>
    }
    if (sel.type === 'interior') {
      const v = config.interiors[sel.index]
      if (!v) return null
      const range = sizedRange(v.type), sized = !!range
      return <>
        {!(v.type === 'drawer' && v.external) && <PBtn title="Nâng lên 10 mm" onClick={() => nudge(10)}>▲</PBtn>}
        {!(v.type === 'drawer' && v.external) && <NumField prefix="Y" value={elevation(v.position)} digits={0} step={10} suffix="mm" title="Cao độ" min={mm(lay.plinth + t)} max={Math.max(mm(lay.plinth + t), mm(lay.plinth + h - t))} onChange={(x) => setInterior(sel.index, { position: fromElevation(x) })} />}
        {!(v.type === 'drawer' && v.external) && <PBtn title="Hạ xuống 10 mm" onClick={() => nudge(-10)}>▼</PBtn>}
        {sized && <NumField prefix="Cao" value={mm(v.height)} digits={0} step={10} suffix="mm" title="Chiều cao" min={range?.[0] ?? 80} max={range?.[1] ?? 600} onChange={(x) => setInterior(sel.index, { height: x / 1000 })} />}
        {getKits().interiors.get(v.type)?.params?.length ? <KitParamFields compact params={getKits().interiors.get(v.type)!.params!} values={v.params} onChange={(next) => setInterior(sel.index, { params: next })} /> : null}
        {v.type === 'desk' && <NumField prefix="Sâu" value={mm(v.depth ?? 0.45)} digits={0} step={10} suffix="mm" title="Độ sâu" min={100} max={1500} onChange={(x) => setInterior(sel.index, { depth: x / 1000 })} />}
        {v.type === 'drawer' && <PBtn title={v.external ? 'Đang ở ngoài cánh. Nhấn để đưa vào trong' : 'Đưa mặt ngăn kéo ra ngoài cánh'} on={!!v.external} onClick={() => setInterior(sel.index, { external: !v.external })}><span className="cb-ptext-in">Ngoài cánh</span></PBtn>}
        {dupDel(sel)}
      </>
    }
    if (sel.type === 'led') {
      const r = config.leds[sel.index]
      if (!r) return null
      return <>
        <PMenu id="route" open={pillMenu} setOpen={setPillMenu} title="Đường đi của LED" width={330} label={<><span className="cb-pico"><LedThumb route={r.route} /></span>{ledText(r)}</>}>
          <div className="cb-tiles c4">{LED_ROUTES.map((x) => <Tile key={x} on={r.route === x} label={LED_LABEL[x]} onClick={() => { setLed(sel.index, { route: x }); setPillMenu(null) }}><LedThumb route={x} /></Tile>)}</div>
        </PMenu>
        {r.route === 'shelf' && (config.shelves[r.bay]?.length ?? 0) > 0 && <SelectField label="Đợt" className="cb-pselect" value={String(r.shelf)} options={[{ value: '-1', label: 'Mọi đợt' }, ...config.shelves[r.bay].map((_, j) => ({ value: String(j), label: `Đợt ${j + 1}` }))]} onChange={(x) => setLed(sel.index, { shelf: Number(x) })} />}
        <PBtn title={r.on ? 'Tắt LED' : 'Bật LED'} on={r.on} onClick={() => setLed(sel.index, { on: !r.on })}><Icon.bulb /></PBtn>
        {dupDel(sel)}
      </>
    }
    if (sel.type === 'wall') {
      const i = sel.index
      return <>
        <NumField prefix={`K${i}`} value={mm(geo.clear[i - 1] ?? 0)} digits={0} step={10} suffix="mm" title={`Rộng khoang ${i}`} min={80} onChange={(x) => setWallPair(i, x)} />
        <NumField prefix={`K${i + 1}`} value={mm(geo.clear[i] ?? 0)} digits={0} step={10} suffix="mm" title={`Rộng khoang ${i + 1}`} min={80} onChange={(x) => setWallPair(i, mm((geo.clear[i - 1] ?? 0) + (geo.clear[i] ?? 0)) - x)} />
        <PSep /><PBtn title="Chia đều bề rộng các khoang" onClick={equalize}><span className="cb-ptext-in">Chia đều</span></PBtn>
      </>
    }
    if (sel.type === 'bay') {
      const i = sel.bay
      return <>
        <PMenu id="fn" open={pillMenu} setOpen={setPillMenu} title="Công năng của khoang" width={380} label="Công năng">
          <div className="cb-pop-scroll">{fnTiles((id) => { applyFunction(i, id); setPillMenu(null) })}</div>
        </PMenu>
        <PMenu id="add" open={pillMenu} setOpen={setPillMenu} title="Thêm nội thất vào khoang" width={250} label="＋ Thêm">
          <div className="cb-pop-scroll">{itemGroups().map((gr) => <div key={gr} className="cb-plist-group"><span>{gr}</span><div className="cb-plist">{allItems().filter((it) => it.group === gr).map((it) => <button key={it.kind} onClick={() => { addItem(it.kind, i); setPillMenu(null) }}><span className="cb-plist-ico">{it.icon}</span>{it.label}</button>)}</div></div>)}</div>
        </PMenu>
        <PMenu id="led" open={pillMenu} setOpen={setPillMenu} title="Thêm đường LED" width={330} label="LED">
          <div className="cb-tiles c4">{LED_ROUTES.map((x) => <Tile key={x} on={false} label={LED_LABEL[x]} onClick={() => { addLed(x, i); setPillMenu(null) }}><LedThumb route={x} /></Tile>)}</div>
        </PMenu>
        <PSep />
        <NumField prefix="R" value={mm(geo.clear[i] ?? 0)} digits={0} step={10} suffix="mm" title="Bề rộng khoang" min={80} onChange={(x) => setBayClear(i, x)} />
      </>
    }
    return <>
      <span className="cb-plabel">Khoang</span>
      <div className="cb-stepper"><button onClick={() => setBays(n - 1)} disabled={n <= 1} aria-label="Bớt khoang">−</button><span>{n}</span><button onClick={() => setBays(n + 1)} disabled={n >= 8} aria-label="Thêm khoang">+</button></div>
      <PSep />
      {(['R', 'C', 'S'] as const).map((label, i) => <NumField key={label} prefix={label} value={mm(size[i])} digits={0} step={10} title={['Rộng', 'Cao', 'Sâu'][i]} min={100} max={30000} onChange={(x) => setSize((z) => z.map((v, j) => j === i ? x / 1000 : v) as Vec3)} />)}
      <PSep />
      <PBtn title={config.doors ? 'Tắt cánh tủ' : 'Bật cánh tủ'} on={config.doors} onClick={() => patch({ doors: !config.doors })}><Icon.door /></PBtn>
    </>
  }
  const pillTop = anchor && anchor.visible ? anchor : null
  const pillBelow = !!pillTop && pillTop.top.y < 186
  const stageSel = sel.type === 'bay' ? null : sel
  return <div className="modal-backdrop cab-backdrop" role="presentation">
    <div className="modal cab-modal" role="dialog" aria-modal="true" aria-label="Cabinet Mode">
      <div className="modal-head cab-head">
        <div><h3>Cabinet Mode</h3><span className="muted small">{item.name} · Thiết kế tủ</span></div>
        <span className="cab-dim">{mm(w)} × {mm(hTotal)} × {mm(size[2])} mm</span>
        <button className="cab-close" onClick={onClose} aria-label="Đóng Cabinet Mode">✕</button>
      </div>
      <div className="cab-body" style={{ gridTemplateColumns: `${leftOpen ? '250px' : '0px'} minmax(0, 1fr) ${rightOpen ? '348px' : '0px'}` }}>
        <aside className={'cab-left' + (leftOpen ? '' : ' closed')}>
          <Section title="Cấu trúc"><div className="cab-tree" role="tree">{outline}</div></Section>
        </aside>
        <div className={'cab-viewport' + (dropHint ? ' is-over' : '')} onDragOver={onDragOver} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropHint(null) }} onDrop={onDrop} onContextMenu={(e) => e.preventDefault()}>
          <div className="studio-toolbar cab-toolbar" role="toolbar" aria-label="Công cụ xem tủ">
            <button className={`vp-btn wide ${view.view === 'front' ? 'active' : ''}`} onClick={() => setView((v) => ({ view: 'front', nonce: v.nonce + 1 }))} title="Nhìn thẳng từ phía trước"><Icon.frame /><span className="vp-text">Mặt trước</span></button>
            <button className={`vp-btn wide ${view.view === 'angle' ? 'active' : ''}`} onClick={() => setView((v) => ({ view: 'angle', nonce: v.nonce + 1 }))} title="Góc nhìn nghiêng"><Icon.cube /><span className="vp-text">Góc nghiêng</span></button>
            <button className={`vp-btn wide ${view.view === 'top' ? 'active' : ''}`} onClick={() => setView((v) => ({ view: 'top', nonce: v.nonce + 1 }))} title="Nhìn từ trên xuống: thấy mặt bếp, chậu và bếp"><Icon.plan /><span className="vp-text">Từ trên</span></button>
            <span className="sep" />
            <button className={`vp-btn wide ${allOpen ? 'active' : ''}`} onClick={toggleAll} disabled={!config.doors} title="Mở hoặc đóng thử mọi cánh. Ngăn kéo trượt ra khi cánh mở."><Icon.door /><span className="vp-text">Mở cánh</span></button>
            <button className={`vp-btn ${dims ? 'active' : ''}`} onClick={() => setDims((v) => !v)} title="Hiện kích thước" aria-label="Kích thước"><Icon.expand /></button>
            <span className="sep" />
            <button className="vp-btn" onClick={() => go(pos.current - 1)} disabled={!canUndo} title="Hoàn tác (Cmd/Ctrl+Z)" aria-label="Hoàn tác"><Icon.undo /></button>
            <button className="vp-btn" onClick={() => go(pos.current + 1)} disabled={!canRedo} title="Làm lại (Cmd/Ctrl+Shift+Z)" aria-label="Làm lại"><Icon.redo /></button>
          </div>
          <CabinetStage item={draft} parts={model.parts} selected={stageSel} onSelect={(r) => pick(r && r.type !== 'body' ? r : { type: 'body' })} onToggleDoor={toggleDoor} onMove={moveTo} onMoveWall={moveWall} onDragEnd={sortShelves} cmd={view} dims={dims} api={stageApi} anchor={anchorWorld} onAnchor={setAnchor} dropHint={dropHint} bayMark={sel.type === 'bay' ? sel.bay : null} menuFor={menuFor} />
          <div className="cb-bays" role="toolbar" aria-label="Chọn khoang">
            <button className={sel.type === 'body' ? 'on' : ''} onClick={() => pick({ type: 'body' })} title="Chọn cả tủ">Tủ<small>{mm(w)}</small></button>
            {config.shelves.map((_, i) => <button key={i} className={(sel.type === 'bay' && sel.bay === i) ? 'on' : ''} onClick={() => pick({ type: 'bay', bay: i })} title={`Chọn khoang ${i + 1} (hoặc nhấp vào bên trong khoang)`}>K{i + 1}<small>{mm(geo.clear[i])}</small></button>)}
          </div>
          <div className="cb-pill-layer">
            {pillTop && <Pill x={pillBelow ? pillTop.bottom.x : pillTop.top.x} y={pillBelow ? pillTop.bottom.y + 14 : pillTop.top.y - 14} below={pillBelow}>{pillBody()}</Pill>}
          </div>
          <CabinetDock dragRef={dragRef} onApply={(pl) => applyPayload(pl)} left={leftOpen} right={rightOpen} onLeft={() => setLeftOpen((v) => !v)} onRight={() => setRightOpen((v) => !v)} />
        </div>
        <aside className={'cab-right' + (rightOpen ? '' : ' closed')}>
          <div className="cb-head">
            <span className="cb-chip">{head.icon}</span>
            <div className="cb-head-text"><strong>{head.title}</strong><span>{head.sub}</span></div>
            {head.del && <IconButton label="Xóa (Delete)" danger onClick={head.del}><Icon.trash /></IconButton>}
          </div>
          <div className="cb-tabs" role="tablist"><button role="tab" aria-selected={tab === 'props'} className={tab === 'props' ? 'on' : ''} onClick={() => setTab('props')}>Thiết kế</button><button role="tab" aria-selected={tab === 'materials'} className={tab === 'materials' ? 'on' : ''} onClick={() => setTab('materials')}>Vật liệu</button></div>
          <div className="cab-right-scroll">{tab === 'props' ? inspector : materials}</div>
        </aside>
      </div>
      {errors.length > 0 && <div className="cab-errors" role="alert">{errors.map((e) => <p className="cab-error" key={e}>{e}</p>)}</div>}
      <div className="modal-foot"><button onClick={onClose}>Hủy</button><button className="primary" disabled={errors.length > 0} onClick={() => { update(item.id, { size, cabinet: sanitizeCabinet(config), parts: Object.keys(parts).length ? parts : undefined }); onClose() }}>Áp dụng vào cảnh</button></div>
    </div>
  </div>
}
