/**
 * Shared pieces of the Model mode panels: remembered open/closed sections and tabs, the "?" and "i" help
 * popovers, tab bars, and the tool finder (Ctrl/Cmd+K) that jumps to any tool.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { MODEL_TOOLS, searchTools, type ToolEntry } from '../../shared/modelTools'
import { useStudio } from '../modelStudio'

// ---------- Remembered UI state ----------
const KEY = 'builder3d.studioUi'
interface Saved { open: Record<string, boolean>; tabs: Record<string, string>; recent: string[] }
const load = (): Saved => { try { return { open: {}, tabs: {}, recent: [], ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return { open: {}, tabs: {}, recent: [] } } }
interface UiState extends Saved {
  finder: boolean
  /** Asks a section to open, scroll into view and flash. */
  jump: { id: string; nonce: number } | null
  note: string
  setOpen: (id: string, v: boolean) => void
  setTab: (panel: 'left' | 'right', tab: string) => void
  setFinder: (v: boolean) => void
  go: (t: ToolEntry) => void
}
export const useStudioUi = create<UiState>((set, get) => ({
  ...load(), finder: false, jump: null, note: '',
  setOpen: (id, v) => { set({ open: { ...get().open, [id]: v } }); persist() },
  setTab: (panel, tab) => { set({ tabs: { ...get().tabs, [panel]: tab } }); persist() },
  setFinder: (v) => set({ finder: v, note: '' }),
  go: (t) => {
    const s = get()
    set({ tabs: { ...s.tabs, [t.side]: t.tab }, open: { ...s.open, [t.id]: true }, recent: [t.id, ...s.recent.filter((x) => x !== t.id)].slice(0, 5), jump: { id: t.id, nonce: Date.now() }, finder: false })
    persist()
  },
}))
function persist() {
  const { open, tabs, recent } = useStudioUi.getState()
  try { localStorage.setItem(KEY, JSON.stringify({ open, tabs, recent })) } catch { /* private mode */ }
}
export const useTab = (panel: 'left' | 'right', fallback: string) => {
  const tab = useStudioUi((s) => s.tabs[panel]) ?? fallback
  return [tab, (t: string) => useStudioUi.getState().setTab(panel, t)] as const
}

// ---------- Help popover: "?" explains how, "i" gives background ----------
/** A small round "?" (how to use) or "i" (background) button. Hover, focus or click shows the text; Esc or a click elsewhere closes it. */
export function Help({ children, title, kind = 'help', tools, label }: { children: ReactNode; title?: string; kind?: 'help' | 'info'; tools?: string[]; label?: string }) {
  const [hover, setHover] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [pos, setPos] = useState({ left: 8, top: 8 })
  const btn = useRef<HTMLButtonElement>(null)
  const id = useId()
  const show = hover || pinned
  useLayoutEffect(() => {
    if (!show || !btn.current) return
    const r = btn.current.getBoundingClientRect()
    const w = 264
    setPos({ left: Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2)), top: Math.min(window.innerHeight - 40, r.bottom + 8) })
  }, [show])
  useEffect(() => {
    if (!pinned) return
    const off = (e: MouseEvent) => { if (!btn.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('.help-pop')) setPinned(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPinned(false); setHover(false) } }
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc) }
  }, [pinned])
  const name = label ?? (kind === 'info' ? 'More information' : 'How this works')
  return (
    <>
      <button ref={btn} type="button" className={`help-dot ${kind} ${show ? 'on' : ''}`} aria-label={name} aria-expanded={show} aria-describedby={show ? id : undefined}
        onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} onFocus={() => setHover(true)} onBlur={() => setHover(false)}
        onClick={(e) => { e.stopPropagation(); setPinned((v) => !v) }}>{kind === 'info' ? 'i' : '?'}</button>
      {show && createPortal(
        <div id={id} role="tooltip" className="help-pop" style={{ left: pos.left, top: pos.top }} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
          {title && <h5>{title}</h5>}
          <div className="help-body">{children}</div>
          {!!tools?.length && <div className="help-tools"><span>Agent tools</span>{tools.map((t) => <code key={t}>{t}</code>)}</div>}
        </div>, document.body)}
    </>
  )
}

// ---------- Tabs ----------
export function Tabs<T extends string>({ value, onChange, tabs, label }: { value: T; onChange: (v: T) => void; tabs: { v: T; label: string; badge?: number; hint?: string }[]; label: string }) {
  const onKey = (e: React.KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.v === value)
    if (e.key === 'ArrowRight') { onChange(tabs[(i + 1) % tabs.length].v); e.preventDefault() }
    if (e.key === 'ArrowLeft') { onChange(tabs[(i - 1 + tabs.length) % tabs.length].v); e.preventDefault() }
  }
  return (
    <div className="studio-tabs" role="tablist" aria-label={label} onKeyDown={onKey}>
      {tabs.map((t) => (
        <button key={t.v} type="button" role="tab" id={`tab-${label}-${t.v}`} aria-selected={value === t.v} title={t.hint} tabIndex={value === t.v ? 0 : -1} className={value === t.v ? 'on' : ''} onClick={() => onChange(t.v)}>
          {t.label}{!!t.badge && <em>{t.badge}</em>}
        </button>
      ))}
    </div>
  )
}

// ---------- Tool finder ----------
/** The search box that opens the finder. Shows the shortcut. */
export function FinderButton() {
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  return (
    <button type="button" className="finder-btn" onClick={() => useStudioUi.getState().setFinder(true)} aria-label="Find a tool">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <span>Find a tool…</span><kbd>{isMac ? '⌘' : 'Ctrl'} K</kbd>
    </button>
  )
}
/** Opens on Ctrl/Cmd+K (or "/" outside text fields) and closes on Esc. */
export function useFinderKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); useStudioUi.getState().setFinder(!useStudioUi.getState().finder) }
      else if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); useStudioUi.getState().setFinder(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
/** Why a tool cannot be used right now, or null. */
function blocker(t: ToolEntry, parts: number): string | null {
  if (t.needs && parts < 1) return 'Select a part first'
  return null
}
export function ToolFinder() {
  const open = useStudioUi((s) => s.finder)
  const recent = useStudioUi((s) => s.recent)
  const note = useStudioUi((s) => s.note)
  const selected = useStudio((s) => s.selected.length)
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (open) { setQ(''); setI(0); setTimeout(() => input.current?.focus(), 0) } }, [open])
  const rows = useMemo(() => {
    if (q.trim()) return [{ group: 'Results', items: searchTools(q) }].filter((g) => g.items.length)
    const rec = recent.map((id) => MODEL_TOOLS.find((t) => t.id === id)).filter((t): t is ToolEntry => !!t)
    const sugg = (selected ? ['select', 'move', 'bevel', 'snap'] : ['softshapes', 'loftsweep', 'files', 'reference']).map((id) => MODEL_TOOLS.find((t) => t.id === id)!).filter((t) => !rec.includes(t))
    const out: { group: string; items: ToolEntry[] }[] = []
    if (rec.length) out.push({ group: 'Recent', items: rec })
    out.push({ group: selected ? 'Suggested for this part' : 'Suggested to start', items: sugg })
    for (const g of ['Build', 'Place', 'Shape', 'Look', 'Review', 'Files'] as const) out.push({ group: g, items: MODEL_TOOLS.filter((t) => t.group === g && !rec.includes(t) && !sugg.includes(t)) })
    return out.filter((g) => g.items.length)
  }, [q, recent, selected])
  const flat = rows.flatMap((g) => g.items)
  const pick = (t: ToolEntry) => {
    const why = blocker(t, selected)
    if (why) { useStudioUi.setState({ note: `${t.label}: ${why}, then open it again.` }); return }
    useStudioUi.getState().go(t)
  }
  if (!open) return null
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { setI((x) => Math.min(flat.length - 1, x + 1)); e.preventDefault() }
    else if (e.key === 'ArrowUp') { setI((x) => Math.max(0, x - 1)); e.preventDefault() }
    else if (e.key === 'Enter' && flat[i]) { pick(flat[i]); e.preventDefault() }
    else if (e.key === 'Escape') { useStudioUi.getState().setFinder(false); e.preventDefault() }
  }
  let n = -1
  return createPortal(
    <div className="finder-back" onMouseDown={(e) => { if (e.target === e.currentTarget) useStudioUi.getState().setFinder(false) }}>
      <div className="finder" role="dialog" aria-label="Find a tool" onKeyDown={onKey}>
        <div className="finder-input">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setI(0) }} placeholder="What do you want to do? (round edges, mirror, leg, snap…)" aria-label="Search tools" role="combobox" aria-expanded aria-controls="finder-list" />
          <kbd>Esc</kbd>
        </div>
        <div className="finder-list" id="finder-list" role="listbox">
          {!flat.length && <p className="finder-empty">No tool matches “{q}”. Try another word, like “round”, “copy”, “cut” or “size”.</p>}
          {rows.map((g) => (
            <div key={g.group}>
              <div className="finder-group">{g.group}</div>
              {g.items.map((t) => {
                n++
                const idx = n
                const why = blocker(t, selected)
                return (
                  <button key={t.id} type="button" role="option" aria-selected={idx === i} className={`finder-item ${idx === i ? 'on' : ''} ${why ? 'off' : ''}`} onMouseMove={() => setI(idx)} onClick={() => pick(t)}>
                    <span className="fi-main"><b>{t.label}</b><span>{t.desc}</span></span>
                    <span className="fi-side">{why ? <em>{why}</em> : <small>{t.side === 'left' ? 'Left panel' : 'Right panel'}</small>}</span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
        <div className="finder-foot">{note ? <span className="warn-text">{note}</span> : <span><kbd>↑</kbd> <kbd>↓</kbd> choose · <kbd>Enter</kbd> open · each tool also exists as an agent tool</span>}</div>
      </div>
    </div>, document.body)
}
