import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/* ---------- color math ---------- */
type HSV = { h: number; s: number; v: number }
const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n))
export function hexToRgb(hex: string): [number, number, number] {
  const h = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#000000'
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
}
const rgbToHex = (r: number, g: number, b: number) => '#' + [r, g, b].map((n) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0')).join('')
function rgbToHsv([r, g, b]: [number, number, number]): HSV {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b)
  let h = 0
  if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: h * 60, s: max ? d / max : 0, v: max }
}
function hsvToHex({ h, s, v }: HSV) {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)) }
  return rgbToHex(f(5) * 255, f(3) * 255, f(1) * 255)
}
const normHex = (t: string) => {
  t = t.trim().replace(/^#?/, '#')
  if (/^#[0-9a-f]{3}$/i.test(t)) t = '#' + t.slice(1).split('').map((c) => c + c).join('')
  return /^#[0-9a-f]{6}$/i.test(t) ? t.toLowerCase() : null
}

/* ---------- paint libraries (Dulux, Jotun) ---------- */
/** [name, code, hex]; Dulux has no code. */
type Swatch = [string, string, string]
const BASIC: Swatch[] = [
  '#ffffff', '#f5f3ee', '#ece7df', '#d9d2c5', '#c9b79c', '#b8a07e', '#8a6a4a', '#6b4f3a', '#3e2f26', '#1c1c1e',
  '#d8b4a6', '#c97b63', '#b5483a', '#e0a526', '#b9c4b5', '#7d9b7a', '#4d6b57', '#a9bccb', '#6f93b5', '#3d5a80',
  '#8a8f98', '#5c616b', '#3b4048', '#c9c9c9',
].map((h) => [h, '', h])
const LIBS = {
  basic: { label: 'Basic', load: async () => BASIC },
  dulux: { label: 'Dulux', load: async () => (await import('../data/dulux.json')).default as Swatch[] },
  jotun: { label: 'Jotun', load: async () => (await import('../data/jotun.json')).default as Swatch[] },
} as const
type LibId = keyof typeof LIBS
const paintLabel = (lib: LibId, s: Swatch) => `${LIBS[lib].label}${s[1] ? ` ${s[1]}` : ''} ${s[0]}`.trim()
const PAGE = 400

const RECENT_KEY = 'color-picker-recent'
const loadRecent = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') } catch { return [] } }
const pushRecent = (hex: string) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify([hex, ...loadRecent().filter((c) => c !== hex)].slice(0, 14))) } catch { /* storage unavailable */ } }

/* ---------- drag helper ---------- */
function useDrag(onMove: (x: number, y: number) => void) {
  const ref = useRef<HTMLDivElement>(null)
  const apply = (e: RPointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    onMove(clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height))
  }
  return {
    ref,
    onPointerDown: (e: RPointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); apply(e) },
    onPointerMove: (e: RPointerEvent) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) apply(e) },
  }
}

/* ---------- popover ---------- */
interface PopProps { value: string; paint?: string; onChange: (hex: string, paint?: string) => void; title?: string }

function Panel({ value, paint, onChange, title, onClose }: PopProps & { onClose: () => void }) {
  const [tab, setTab] = useState<'paint' | 'custom'>('paint')
  const [hsv, setHsv] = useState<HSV>(() => rgbToHsv(hexToRgb(value)))
  const [lib, setLib] = useState<LibId>('dulux')
  const [data, setData] = useState<Swatch[]>([])
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [hover, setHover] = useState<string | null>(null)
  const [recent, setRecent] = useState(loadRecent)
  const [hex, setHex] = useState<string | null>(null)
  // Keep hue when the color is grey, but follow outside changes (e.g. undo, swatch click).
  useEffect(() => { if (hsvToHex(hsv).toLowerCase() !== value.toLowerCase()) setHsv(rgbToHsv(hexToRgb(value))) }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let live = true; setData([]); setLimit(PAGE); LIBS[lib].load().then((d) => live && setData(d)); return () => { live = false } }, [lib])
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? data.filter((s) => s[0].toLowerCase().includes(q) || s[1].includes(q) || s[2].includes(q)) : data
  }, [data, query])
  const commit = (hexv: string, p?: string) => { onChange(hexv, p); setRecent((r) => [hexv, ...r.filter((c) => c !== hexv)].slice(0, 14)); pushRecent(hexv) }
  const setH = (n: HSV) => { setHsv(n); onChange(hsvToHex(n)) }
  const sat = useDrag((x, y) => setH({ ...hsv, s: x, v: 1 - y }))
  const hue = useDrag((x) => setH({ ...hsv, h: x * 360 }))
  const [r, g, b] = hexToRgb(value)
  const setChannel = (i: number, t: string) => { const n = parseInt(t, 10); if (Number.isNaN(n)) return; const c: [number, number, number] = [r, g, b]; c[i] = clamp(n, 0, 255); commit(rgbToHex(...c)) }
  const eyedrop = async () => {
    try { const res = await new (window as any).EyeDropper().open(); commit(res.sRGBHex.toLowerCase()) } catch { /* cancelled */ }
  }
  const hasEyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window
  const hoverIs = hover ?? (paint || value)
  return (
    <div className="cp" role="dialog" aria-label={title ?? 'Color picker'}>
      <div className="cp-head">
        <div className="cp-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'paint'} className={tab === 'paint' ? 'on' : ''} onClick={() => setTab('paint')}>Swatches</button>
          <button role="tab" aria-selected={tab === 'custom'} className={tab === 'custom' ? 'on' : ''} onClick={() => setTab('custom')}>Custom</button>
        </div>
        <button className="cp-x" onClick={onClose} aria-label="Close">×</button>
      </div>
      {tab === 'custom' ? (
        <div className="cp-body">
          <div className="cp-sat" {...sat} style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}>
            <div className="cp-knob" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: value }} />
          </div>
          <div className="cp-hue" {...hue}><div className="cp-knob" style={{ left: `${(hsv.h / 360) * 100}%`, top: '50%', background: `hsl(${hsv.h} 100% 50%)` }} /></div>
          <div className="cp-inputs">
            <label className="cp-in wide"><span>Hex</span><input value={hex ?? value.slice(1).toUpperCase()} spellCheck={false}
              onChange={(e) => { setHex(e.target.value); const n = normHex(e.target.value); if (n) onChange(n) }}
              onBlur={() => { const n = normHex(hex ?? value); if (n) commit(n); setHex(null) }} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /></label>
            {['R', 'G', 'B'].map((k, i) => <label key={k} className="cp-in"><span>{k}</span><input inputMode="numeric" value={[r, g, b][i]} onChange={(e) => setChannel(i, e.target.value)} /></label>)}
            {hasEyeDropper && <button className="cp-eye" onClick={eyedrop} title="Pick a color from the screen" aria-label="Eyedropper">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m2 22 1-1h3l9-9M3 21v-3l9-9" /><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3z" /></svg>
            </button>}
          </div>
        </div>
      ) : (
        <div className="cp-body">
          <div className="cp-seg" role="tablist">
            {(Object.keys(LIBS) as LibId[]).map((id) => <button key={id} className={lib === id ? 'on' : ''} onClick={() => setLib(id)}>{LIBS[id].label}</button>)}
          </div>
          {lib !== 'basic' && (
            <div className="cp-search">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
              <input placeholder={`Search ${LIBS[lib].label} by name, code or hex`} value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE) }} />
            </div>
          )}
          <div className="cp-grid" onMouseLeave={() => setHover(null)}>
            {shown.slice(0, limit).map((s, i) => {
              const l = paintLabel(lib, s)
              const on = lib === 'basic' ? value.toLowerCase() === s[2] && !paint : paint === l
              return <button key={`${s[1]}${s[0]}${i}`} className={`cp-sw ${on ? 'on' : ''}`} style={{ background: s[2] }} aria-label={l} onMouseEnter={() => setHover(lib === 'basic' ? s[2].toUpperCase() : `${l} · ${s[2].toUpperCase()}`)} onClick={() => commit(s[2], lib === 'basic' ? undefined : l)} />
            })}
            {!data.length && <span className="muted small cp-empty">Loading…</span>}
            {data.length > 0 && !shown.length && <span className="muted small cp-empty">No colors found</span>}
            {shown.length > limit && <button className="cp-more" onClick={() => setLimit(limit + PAGE)}>Show more ({shown.length - limit})</button>}
          </div>
          {recent.length > 0 && (
            <div className="cp-recent">
              <span className="cp-label">Recent</span>
              <div className="cp-row">{recent.map((c) => <button key={c} className={`cp-sw ${value.toLowerCase() === c && !paint ? 'on' : ''}`} style={{ background: c }} aria-label={c} onMouseEnter={() => setHover(c.toUpperCase())} onMouseLeave={() => setHover(null)} onClick={() => onChange(c)} />)}</div>
            </div>
          )}
        </div>
      )}
      <div className="cp-foot"><span className="cp-cur" style={{ background: value }} /><span className="cp-name ellipsis">{hoverIs}</span></div>
    </div>
  )
}

/** Wraps any trigger; opens the color popover anchored below it. */
export function ColorPopover({ value, paint, onChange, title, children }: PopProps & { children: (open: () => void, isOpen: boolean) => ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    if (!open || !anchor.current) return
    const a = anchor.current.getBoundingClientRect()
    const h = pop.current?.offsetHeight ?? 380, w = 276
    const top = a.bottom + 6 + h > innerHeight - 8 ? Math.max(8, a.top - 6 - h) : a.bottom + 6
    setPos({ left: clamp(a.right - w, 8, innerWidth - w - 8), top })
  }, [open])
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (!pop.current?.contains(e.target as Node) && !anchor.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key, true) }
  }, [open])
  return (
    <span ref={anchor} className="cp-anchor">
      {children(() => { setPos(null); setOpen((o) => !o) }, open)}
      {open && createPortal(
        <div ref={pop} className="cp-pop" style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }}>
          <Panel value={value} paint={paint} onChange={onChange} title={title} onClose={() => setOpen(false)} />
        </div>, document.body)}
    </span>
  )
}
