import { ctx } from '../contextMenu'
import { roomMenu } from '../menus'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { fmtArea } from '../Viewport'
import type { Zone } from '../../shared/schema'
/** What kind of room a name describes (Vietnamese and English), for the icon, the color and the groups. */
export interface RoomKind { id: string; label: string; color: string }
const KINDS: RoomKind[] = [
  { id: 'living', label: 'Living', color: '#4da3ff' },
  { id: 'kitchen', label: 'Kitchen & dining', color: '#f0b429' },
  { id: 'sleep', label: 'Bedrooms', color: '#a78bfa' },
  { id: 'work', label: 'Work', color: '#34d399' },
  { id: 'wet', label: 'Bathrooms', color: '#22d3ee' },
  { id: 'circulation', label: 'Entrance & halls', color: '#94a3b8' },
  { id: 'outdoor', label: 'Outdoor', color: '#84cc16' },
  { id: 'other', label: 'Other', color: '#64748b' },
]
const kindById = (id: string) => KINDS.find((k) => k.id === id)!
export function roomKind(name: string): RoomKind {
  const n = name.toLowerCase()
  if (/wc|bath|tắm|vệ sinh|toilet/.test(n)) return kindById('wet')
  if (/bếp|kitchen|pantry|ăn|dining/.test(n)) return kindById('kitchen')
  if (/ngủ|bed/.test(n)) return kindById('sleep')
  if (/làm việc|study|office|học/.test(n)) return kindById('work')
  if (/khách|living|lounge|sinh hoạt/.test(n)) return kindById('living')
  if (/lối|hall|corridor|entr|sảnh|hành lang/.test(n)) return kindById('circulation')
  if (/ban công|balcony|terrace|lô gia|logia/.test(n)) return kindById('outdoor')
  return kindById('other')
}
/** Icon for a room by its name. */
export function roomIcon(name: string): string {
  const n = name.toLowerCase()
  if (/wc|bath|tắm|vệ sinh|toilet/.test(n)) return '🛁'
  if (/bếp|kitchen|pantry/.test(n)) return '🍳'
  if (/ăn|dining/.test(n)) return '🍽'
  if (/ngủ|bed/.test(n)) return '🛏'
  if (/làm việc|study|office|học/.test(n)) return '💻'
  if (/khách|living|lounge|sinh hoạt/.test(n)) return '🛋'
  if (/lối|hall|corridor|entr|sảnh|hành lang/.test(n)) return '🚪'
  if (/ban công|balcony|terrace|lô gia|logia/.test(n)) return '🌿'
  return '▢'
}
type Sort = 'area' | 'name' | 'objects' | 'plan'
interface Prefs { sort: Sort; group: boolean; dense: boolean | null }
const PREFS_KEY = 'builder3d.roomList'
const loadPrefs = (): Prefs => {
  try { return { sort: 'area', group: false, dense: null, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') } } catch { return { sort: 'area', group: false, dense: null } }
}
const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase()
interface Row { z: Zone; area: number; objects: number; kind: RoomKind }
/**
 * The rooms of the floor plan, built to stay readable with many rooms:
 * a share bar, search, sort, groups by room type, and a one-line row density.
 */
export function RoomList() {
  const scene = useStore((s) => s.scene)
  const focused = useStore((s) => s.focusedZone)
  const focusZone = useStore((s) => s.focusZone)
  const setHovered = useStore((s) => s.setHoveredZone)
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs)
  const [query, setQuery] = useState('')
  const [menu, setMenu] = useState(false)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const [hot, setHot] = useState<string | null>(null)
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const zones = scene.zones ?? []
  const save = (p: Partial<Prefs>) => setPrefs((old) => { const n = { ...old, ...p }; localStorage.setItem(PREFS_KEY, JSON.stringify(n)); return n })
  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false) }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc) }
  }, [menu])
  const rows: Row[] = useMemo(() => {
    const counts = new Map<string, number>()
    for (const i of scene.items) {
      const z = zones.find((z) => Math.abs(i.position[0] - z.center[0]) <= z.width / 2 && Math.abs(i.position[2] - z.center[1]) <= z.depth / 2)
      if (z) counts.set(z.id, (counts.get(z.id) ?? 0) + 1)
    }
    return zones.map((z) => ({ z, area: z.width * z.depth, objects: counts.get(z.id) ?? 0, kind: roomKind(z.name) }))
  }, [scene.items, zones])
  const many = rows.length > 6
  const dense = prefs.dense ?? many
  const total = rows.reduce((n, r) => n + r.area, 0)
  const maxArea = Math.max(...rows.map((r) => r.area), 1)
  const q = fold(query.trim())
  const shown = rows.filter((r) => !q || fold(r.z.name).includes(q) || fold(r.kind.label).includes(q))
  const order = (a: Row, b: Row) => (prefs.sort === 'name' ? a.z.name.localeCompare(b.z.name, 'vi') : prefs.sort === 'objects' ? b.objects - a.objects || b.area - a.area : prefs.sort === 'plan' ? rows.indexOf(a) - rows.indexOf(b) : b.area - a.area)
  const sorted = [...shown].sort(order)
  const groups = prefs.group
    ? KINDS.map((k) => ({ kind: k, rows: sorted.filter((r) => r.kind.id === k.id) })).filter((g) => g.rows.length)
    : [{ kind: null as RoomKind | null, rows: sorted }]
  const hover = (id: string | null, el?: HTMLElement, text?: string) => {
    setHot(id); setHovered(id)
    if (id && el && text) { const r = el.getBoundingClientRect(); setTip({ text, x: r.left - 8, y: r.top + r.height / 2 }) } else setTip(null)
  }
  // Arrow keys move between rows, like a layers panel.
  const onKey = (e: React.KeyboardEvent) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('.rl-row') ?? [])]
    const i = items.indexOf(document.activeElement as HTMLElement)
    if (i < 0) return
    e.preventDefault()
    items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus()
  }
  const optionsActive = prefs.sort !== 'area' || prefs.group || prefs.dense !== null
  const seg = <T extends string>(label: string, value: T, opts: [T, string][], on: (v: T) => void) => (
    <div className="rl-opt-row">
      <span>{label}</span>
      <div className="seg" role="radiogroup" aria-label={label}>
        {opts.map(([v, text]) => <button key={v} role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => on(v)}>{text}</button>)}
      </div>
    </div>
  )
  const rowEl = (r: Row) => {
    const dim = `${r.z.width.toFixed(2)} × ${r.z.depth.toFixed(2)} m`
    return (
      <button
        key={r.z.id} role="listitem"
        className={`rl-row ${dense ? 'dense' : ''} ${focused === r.z.id ? 'active' : ''} ${hot === r.z.id ? 'hot' : ''}`}
        onClick={() => focusZone(focused === r.z.id ? null : r.z.id)}
        {...ctx(() => roomMenu(r.z.id))}
        onMouseEnter={(e) => hover(r.z.id, e.currentTarget, dim)}
        onFocus={(e) => hover(r.z.id, e.currentTarget, dim)}
        onBlur={() => hover(null)}
        aria-label={`${r.z.name}, ${fmtArea(r.area)}, ${dim}, ${r.objects} objects`}
      >
        <span className="rl-icon" aria-hidden>{roomIcon(r.z.name)}</span>
        <span className="rl-text">
          <span className="ellipsis">{r.z.name}</span>
          {!dense && <span className="rl-sub">{r.objects} objects · {r.z.floorType}</span>}
        </span>
        {dense && <span className="rl-objs" title={`${r.objects} objects`}>{r.objects}</span>}
        <span className="rl-area">{fmtArea(r.area)}</span>
        <span className="rl-bar" style={{ width: `${(r.area / maxArea) * 100}%`, background: r.kind.color }} aria-hidden />
      </button>
    )
  }
  return (
    <div className="rl" onMouseLeave={() => hover(null)}>
      <div className="rl-share" role="group" aria-label="Share of the floor area by room">
        {[...rows].sort((a, b) => b.area - a.area).map((r) => (
          <button
            key={r.z.id} type="button" className={`${hot === r.z.id || focused === r.z.id ? 'on' : ''} ${q && !shown.includes(r) ? 'off' : ''}`}
            style={{ flexGrow: r.area, background: r.kind.color }}
            title={`${r.z.name} · ${fmtArea(r.area)} · ${Math.round((r.area / total) * 100)}%`}
            aria-label={`${r.z.name}, ${Math.round((r.area / total) * 100)}% of the plan`}
            onMouseEnter={() => hover(r.z.id)} onClick={() => focusZone(focused === r.z.id ? null : r.z.id)}
          />
        ))}
      </div>
      {rows.length > 3 && (
        <div className="rl-tools">
          {many && (
            <label className="rl-search">
              <span aria-hidden>⌕</span>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search rooms" aria-label="Search rooms" />
            </label>
          )}
          <div className="rl-menu-anchor" ref={menuRef}>
            <button type="button" className={`rl-opt ${optionsActive ? 'is-set' : ''}`} aria-haspopup="dialog" aria-expanded={menu} aria-label="Sort, group and density" title="Sort, group and density" onClick={() => setMenu((v) => !v)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>
            </button>
            {menu && (
              <div className="rl-pop" role="dialog" aria-label="List options">
                {seg<Sort>('Sort', prefs.sort, [['area', 'Area'], ['name', 'A–Z'], ['objects', 'Objects'], ['plan', 'Plan']], (v) => save({ sort: v }))}
                {seg<'on' | 'off'>('Group by type', prefs.group ? 'on' : 'off', [['off', 'Off'], ['on', 'On']], (v) => save({ group: v === 'on' }))}
                {seg<'comfortable' | 'compact'>('Rows', dense ? 'compact' : 'comfortable', [['comfortable', 'Roomy'], ['compact', 'Compact']], (v) => save({ dense: v === 'compact' }))}
                {optionsActive && <button type="button" className="linkbtn small plain-link" onClick={() => { save({ sort: 'area', group: false, dense: null }); setClosed(new Set()) }}>Reset to default</button>}
              </div>
            )}
          </div>
        </div>
      )}
      {q && (
        <div className="rl-count">
          <span>Showing {shown.length} of {rows.length}</span>
          <button type="button" className="linkbtn small plain-link" onClick={() => setQuery('')}>Clear</button>
        </div>
      )}
      {dense && shown.length > 0 && (
        <div className="rl-head" aria-hidden>
          <span /><span>Room</span><span>Objects</span><span>Area</span>
        </div>
      )}
      <div className={`rl-scroll ${many ? 'tall' : ''}`} ref={listRef} role="list" onKeyDown={onKey}>
        {groups.map((g) => {
          const open = !g.kind || !closed.has(g.kind.id)
          return (
            <div key={g.kind?.id ?? 'all'} className="rl-group">
              {g.kind && (
                <button type="button" className="rl-group-head" aria-expanded={open} onClick={() => setClosed((c) => { const n = new Set(c); if (n.has(g.kind!.id)) n.delete(g.kind!.id); else n.add(g.kind!.id); return n })}>
                  <span className="rl-caret" aria-hidden>›</span>
                  <span className="rl-swatch" style={{ background: g.kind.color }} aria-hidden />
                  <span className="grow">{g.kind.label}</span>
                  <span className="muted small">{g.rows.length} · {fmtArea(g.rows.reduce((n, r) => n + r.area, 0))}</span>
                </button>
              )}
              {open && <div className="rl-rows">{g.rows.map(rowEl)}</div>}
            </div>
          )
        })}
        {!shown.length && <p className="hint">No room matches “{query}”.</p>}
      </div>
      {tip && <div className="float-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}><span className="muted">W × D</span> {tip.text}</div>}
    </div>
  )
}
