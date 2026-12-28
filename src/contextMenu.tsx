/**
 * Right-click menus for the whole app. One menu component, many places that fill it:
 *
 *   <li {...ctx(() => [ {label: 'Duplicate', shortcut: 'Mod+D', run: ...}, SEP, {label: 'Delete', danger: true, run: ...} ])}>
 *
 * Conventions taken from design tools (Figma, Canva, Miro, Sketch):
 *  - The menu opens on right-click, but a right-DRAG still pans the 3D view (on a Mac the contextmenu event arrives on mouse down,
 *    so the menu waits for the button to be released without moving).
 *  - Right-clicking something selects it first (done by the caller), so the menu always acts on what you see highlighted.
 *  - Groups are split by lines; shortcuts sit on the right; the destructive action is last and red; submenus open to the side.
 *  - Arrow keys, Enter, Esc and typing a letter work; Shift + right-click gives the browser's own menu; text fields keep theirs.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'

export interface MenuAction {
  label: string
  icon?: ReactNode
  /** "Mod+D", "Mod+Shift+G", "Backspace", "W". Mod is Cmd on a Mac and Ctrl elsewhere. */
  shortcut?: string
  /** true, or the reason it cannot be used (shown as a tooltip). */
  disabled?: boolean | string
  danger?: boolean
  /** A tick in front: for settings that are on or off, or the current choice in a list. */
  checked?: boolean
  run?: () => void
  /** A submenu. */
  children?: MenuEntry[]
}
export interface MenuSep { kind: 'sep' }
/** A small section title ("DOCUMENT"). */
export interface MenuHead { kind: 'head'; label: string }
export type MenuEntry = MenuAction | MenuSep | MenuHead | false | null | undefined
export const SEP: MenuSep = { kind: 'sep' }
export const head = (label: string): MenuHead => ({ kind: 'head', label })

const isSep = (e: MenuEntry): e is MenuSep => !!e && (e as MenuSep).kind === 'sep'
const isHead = (e: MenuEntry): e is MenuHead => !!e && (e as MenuHead).kind === 'head'
const isAction = (e: MenuEntry): e is MenuAction => !!e && !isSep(e) && !isHead(e)
/** Drops empty entries, doubled and leading and trailing separators, and sections without actions. */
export function tidy(entries: MenuEntry[]): MenuEntry[] {
  const out: MenuEntry[] = []
  for (const e of entries) {
    if (!e) continue
    if (isAction(e) && e.children) { const kids = tidy(e.children); if (!kids.some(isAction)) continue; out.push({ ...e, children: kids }); continue }
    if (isSep(e) && (!out.length || isSep(out[out.length - 1]))) continue
    out.push(e)
  }
  while (out.length && isSep(out[out.length - 1])) out.pop()
  return out
}

interface MenuState { open: { x: number; y: number; entries: MenuEntry[]; from: HTMLElement | null } | null; show: (x: number, y: number, entries: MenuEntry[]) => void; hide: () => void }
export const useMenu = create<MenuState>((set) => ({
  open: null,
  show: (x, y, entries) => set({ open: { x, y, entries: tidy(entries), from: document.activeElement as HTMLElement | null } }),
  hide: () => set({ open: null }),
}))
export const hideMenu = () => useMenu.getState().hide()

const handled = new WeakSet<Event>()
const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
/** "Mod+Shift+G" as it is shown on this computer. */
export function formatShortcut(s: string): string {
  const keys = s.split('+')
  const map: Record<string, string> = isMac
    ? { Mod: '⌘', Shift: '⇧', Alt: '⌥', Ctrl: '⌃', Backspace: '⌫', Delete: '⌫', Enter: '↵', Esc: '⎋' }
    : { Mod: 'Ctrl', Shift: 'Shift', Alt: 'Alt', Ctrl: 'Ctrl', Backspace: 'Del', Delete: 'Del', Enter: 'Enter', Esc: 'Esc' }
  const parts = keys.map((k) => map[k] ?? k.toUpperCase())
  return isMac ? parts.join('') : parts.join('+')
}
type Pointerish = { clientX: number; clientY: number; preventDefault: () => void; stopPropagation?: () => void; nativeEvent?: Event; buttons?: number; shiftKey?: boolean; pointerType?: string }
let pending: (() => void) | null = null
/**
 * Opens the menu for a contextmenu event (React or react-three-fiber). Entries may be a function, so they are only worked out when needed.
 * Returns false when the browser's own menu was asked for (Shift + right-click).
 */
export function showMenu(e: Pointerish, entries: MenuEntry[] | (() => MenuEntry[])): boolean {
  const native = (e.nativeEvent ?? (e as unknown as Event)) as MouseEvent
  if (native.shiftKey) return false
  e.preventDefault()
  e.stopPropagation?.()
  handled.add(native)
  pending?.()
  const x = e.clientX, y = e.clientY
  const open = () => useMenu.getState().show(x, y, typeof entries === 'function' ? entries() : entries)
  // Mac: the event comes while the button is still down. A drag is a pan, a plain click opens the menu on release.
  if (native.buttons && (native.buttons & 2)) {
    const up = (u: MouseEvent) => { cancel(); if (Math.hypot(u.clientX - x, u.clientY - y) < 5) open() }
    const cancel = () => { window.removeEventListener('mouseup', up, true); window.removeEventListener('blur', cancel); pending = null }
    window.addEventListener('mouseup', up, true)
    window.addEventListener('blur', cancel)
    pending = cancel
  } else open()
  return true
}
/** Marks a right-click as dealt with (so the browser menu and the area menu stay away) without showing a menu. */
export const claim = (e: Event) => { handled.add(e) }
/** Props for a wide area (the 3D view): opens only when nothing inside it (a 3D object, a button) has opened its own menu, and only on the canvas itself. */
export function ctxArea(entries: MenuEntry[] | (() => MenuEntry[]), onlyOn = 'CANVAS') {
  return { onContextMenu: (e: React.MouseEvent) => { if (handled.has(e.nativeEvent) || (e.target as HTMLElement).tagName !== onlyOn) return; showMenu(e, entries) } }
}
/** For a react-three-fiber event (a 3D object was right-clicked). A drag (a pan) does not open it. */
export function showMenu3d(e: { nativeEvent: MouseEvent; stopPropagation: () => void; delta?: number }, entries: MenuEntry[] | (() => MenuEntry[])) {
  e.stopPropagation()
  if ((e.delta ?? 0) > 4) return
  showMenu({ clientX: e.nativeEvent.clientX, clientY: e.nativeEvent.clientY, preventDefault: () => e.nativeEvent.preventDefault(), nativeEvent: e.nativeEvent }, entries)
}
/** Props for any element: `<li {...ctx(() => [...])}>`. */
export function ctx(entries: MenuEntry[] | (() => MenuEntry[])) {
  return { onContextMenu: (e: React.MouseEvent) => { showMenu(e, entries) } }
}

// ---------- The menu itself ----------
const actionsOf = (list: MenuEntry[]) => list.map((e, i) => (isAction(e) && !e.disabled ? i : -1)).filter((i) => i >= 0)
interface Anchor { x: number; y: number; right: number }
function Panel({ entries, level, anchor, path, depth, setPath, openSub, close }: {
  entries: MenuEntry[]; level: number; anchor: Anchor; path: number[]; depth: number
  setPath: (p: number[], depth: number) => void; openSub: (level: number, index: number, el: HTMLElement, now?: boolean) => void; close: () => void
}) {
  const ref = useRef<HTMLUListElement>(null)
  const [pos, setPos] = useState({ left: anchor.x, top: anchor.y, ready: false })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const W = window.innerWidth, H = window.innerHeight, m = 6
    let left = anchor.x, top = anchor.y
    if (level > 0) { if (left + r.width > W - m) left = Math.max(m, anchor.right - r.width - 4 - (anchor.right - anchor.x)) }
    else if (left + r.width > W - m) left = Math.max(m, W - r.width - m)
    if (top + r.height > H - m) top = Math.max(m, level > 0 ? H - r.height - m : top - r.height >= m ? top - r.height : H - r.height - m)
    setPos({ left, top, ready: true })
  }, [anchor.x, anchor.y, level, entries])
  const active = path[level] ?? -1
  return (
    <ul ref={ref} className={`ctx-menu ${pos.ready ? 'ready' : ''}`} role="menu" aria-orientation="vertical" style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}>
      {entries.map((e, i) => {
        if (isSep(e)) return <li key={i} className="ctx-sep" role="separator" />
        if (isHead(e)) return <li key={i} className="ctx-head" role="presentation">{e.label}</li>
        if (!e) return null
        const off = !!e.disabled
        const sub = !!e.children
        return (
          <li key={i} role={e.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'} aria-checked={e.checked} aria-disabled={off || undefined} aria-haspopup={sub || undefined} aria-expanded={sub ? depth > level + 1 && active === i : undefined}
            className={`ctx-item ${active === i ? 'on' : ''} ${off ? 'off' : ''} ${e.danger ? 'danger' : ''}`}
            title={typeof e.disabled === 'string' ? e.disabled : undefined}
            onMouseEnter={(ev) => { if (off) { setPath([...path.slice(0, level), -1], level + 1); return } openSub(level, i, ev.currentTarget) }}
            onClick={(ev) => { ev.stopPropagation(); if (off) return; if (sub) { openSub(level, i, ev.currentTarget, true); return } close(); e.run?.() }}>
            <span className="ctx-mark" aria-hidden>{e.checked ? '✓' : e.icon ?? ''}</span>
            <span className="ctx-label">{e.label}</span>
            {e.shortcut && <span className="ctx-key">{formatShortcut(e.shortcut)}</span>}
            {sub && <span className="ctx-arrow" aria-hidden>›</span>}
          </li>
        )
      })}
    </ul>
  )
}
/** Mount once, near the root of the app. */
export function ContextMenuHost() {
  const open = useMenu((s) => s.open)
  const [path, setPathState] = useState<number[]>([])
  const [depth, setDepth] = useState(1)
  const [anchors, setAnchors] = useState<Anchor[]>([])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const typed = useRef({ text: '', at: 0 })
  const root = useRef<HTMLDivElement>(null)
  const close = () => { clearTimeout(timer.current); useMenu.getState().hide() }
  useEffect(() => {
    if (!open) return
    setPathState([]); setDepth(1); setAnchors([{ x: open.x, y: open.y, right: open.x }])
    root.current?.focus({ preventScroll: true })
    const off = (e: Event) => { if (!(e.target as HTMLElement)?.closest?.('.ctx-menu')) close() }
    const onScroll = (e: Event) => { if (!(e.target as HTMLElement)?.closest?.('.ctx-menu')) close() }
    const away = () => close()
    window.addEventListener('mousedown', off, true)
    window.addEventListener('wheel', onScroll, { capture: true, passive: true })
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', away)
    window.addEventListener('blur', away)
    return () => {
      window.removeEventListener('mousedown', off, true); window.removeEventListener('wheel', onScroll, true); window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', away); window.removeEventListener('blur', away)
      clearTimeout(timer.current)
      // Focus goes back to where it was, unless that element is gone.
      const from = open.from
      if (from && document.contains(from) && from !== document.body) from.focus?.({ preventScroll: true })
    }
  }, [open])
  if (!open) return null
  // The entries shown in each open panel.
  const lists: MenuEntry[][] = [open.entries]
  for (let l = 0; l < depth - 1; l++) {
    const e = lists[l]?.[path[l]]
    lists.push(isAction(e) && e.children ? e.children : [])
  }
  const setPath = (p: number[], d: number) => { setPathState(p); setDepth(d) }
  const openSub = (level: number, index: number, el: HTMLElement, now = false) => {
    clearTimeout(timer.current)
    const e = lists[level][index]
    const hasSub = isAction(e) && !!e.children
    const next = [...path.slice(0, level), index]
    if (!hasSub) { setPath(next, level + 1); return }
    const go = () => {
      const r = el.getBoundingClientRect()
      const a = anchors.slice(0, level + 1)
      a[level + 1] = { x: r.right - 2, y: r.top - 5, right: r.left }
      setAnchors(a)
      setPath(next, level + 2)
    }
    if (now) go(); else { setPath(next, level + 1); timer.current = setTimeout(go, 140) }
  }
  const onKey = (e: React.KeyboardEvent) => {
    const L = depth - 1
    const list = lists[L] ?? []
    const ok = actionsOf(list)
    const cur = path[L] ?? -1
    const step = (dir: 1 | -1) => {
      if (!ok.length) return
      const at = ok.indexOf(cur)
      const n = at < 0 ? (dir > 0 ? 0 : ok.length - 1) : (at + dir + ok.length) % ok.length
      setPath([...path.slice(0, L), ok[n]], depth)
    }
    const k = e.key
    if (k === 'ArrowDown') { e.preventDefault(); step(1) }
    else if (k === 'ArrowUp') { e.preventDefault(); step(-1) }
    else if (k === 'Home') { e.preventDefault(); if (ok.length) setPath([...path.slice(0, L), ok[0]], depth) }
    else if (k === 'End') { e.preventDefault(); if (ok.length) setPath([...path.slice(0, L), ok[ok.length - 1]], depth) }
    else if (k === 'ArrowRight' || k === 'Enter' || k === ' ') {
      e.preventDefault()
      const it = list[cur]
      if (!isAction(it) || it.disabled) { if (cur < 0) step(1); return }
      if (it.children) {
        const kids = actionsOf(it.children)
        const li = (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.ctx-menu')[L]?.querySelectorAll<HTMLElement>('.ctx-item')
        const el = li ? [...li].find((x) => x.classList.contains('on')) : undefined
        const r = el?.getBoundingClientRect()
        const a = anchors.slice(0, L + 1)
        a[L + 1] = { x: (r?.right ?? open.x) - 2, y: (r?.top ?? open.y) - 5, right: r?.left ?? open.x }
        setAnchors(a)
        setPath([...path.slice(0, L), cur, kids[0] ?? -1], depth + 1)
      } else if (k !== 'ArrowRight') { close(); it.run?.() }
    }
    else if (k === 'ArrowLeft') { e.preventDefault(); if (depth > 1) setPath(path.slice(0, L), depth - 1) }
    else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); if (depth > 1) setPath(path.slice(0, L), depth - 1); else close() }
    else if (k === 'Tab') { e.preventDefault(); close() }
    else if (k.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      // Type a few letters to jump to an entry.
      const now = Date.now()
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + k.toLowerCase(), at: now }
      const hit = ok.find((i) => { const it = list[i]; return isAction(it) && it.label.toLowerCase().startsWith(typed.current.text) })
      if (hit !== undefined) setPath([...path.slice(0, L), hit], depth)
    }
  }
  return createPortal(
    <div ref={root} className="ctx-root" tabIndex={-1} onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}>
      {lists.map((list, level) => (
        <Panel key={level} entries={list} level={level} anchor={anchors[level] ?? anchors[0] ?? { x: open.x, y: open.y, right: open.x }} path={path} depth={depth}
          setPath={setPath} openSub={openSub} close={close} />
      ))}
    </div>, document.body)
}

/** Stops the browser's own menu everywhere that has no menu of its own (text fields keep it; Shift + right-click always gives it). */
export function useGlobalContextGuard() {
  useEffect(() => {
    const on = (e: MouseEvent) => {
      if (e.shiftKey) return
      const t = e.target as HTMLElement | null
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (window.getSelection()?.toString()) return
      if (!handled.has(e)) e.preventDefault()
      if (!handled.has(e)) hideMenu()
    }
    document.addEventListener('contextmenu', on)
    return () => document.removeEventListener('contextmenu', on)
  }, [])
}
