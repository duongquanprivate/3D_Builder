/**
 * Property-panel building blocks (design-tool style, like Figma / Rive / Jitter):
 * compact sections with a help icon, label + control rows, scrubbable number fields, color fields.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ColorPopover } from './ColorPicker'

/** "?" icon; hovering or focusing it shows the explanation in a floating tooltip. */
export function Help({ text, side = 'left' }: { text: ReactNode; side?: 'left' | 'right' }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const show = () => {
    const r = ref.current?.getBoundingClientRect()
    if (r) setPos({ x: side === 'left' ? r.right : r.left, y: r.bottom + 6 })
  }
  return (
    <>
      <span ref={ref} className="pp-help" tabIndex={0} role="button" aria-label="Help" onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={show} onBlur={() => setPos(null)}>?</span>
      {pos && createPortal(
        <div className={`pp-tip ${side}`} role="tooltip" style={side === 'left' ? { right: window.innerWidth - pos.x, top: pos.y } : { left: pos.x, top: pos.y }}>{text}</div>,
        document.body,
      )}
    </>
  )
}

/** Collapsible section: title, optional count, help and header actions. */
export function Section({ title, count, help, actions, children, defaultOpen = true }: {
  title: string; count?: number; help?: ReactNode; actions?: ReactNode; children: ReactNode; defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className={`pp-section ${open ? 'open' : ''}`}>
      <header className="pp-head">
        <button className="pp-title" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <span className="pp-caret" aria-hidden>›</span>
          {title}
          {count !== undefined && <span className="pp-count">{count}</span>}
        </button>
        {help && <Help text={help} />}
        <span className="pp-actions">{actions}</span>
      </header>
      {open && <div className="pp-body">{children}</div>}
    </section>
  )
}

/** Label on the left, controls on the right. */
export function Row({ label, children, help }: { label: ReactNode; children: ReactNode; help?: ReactNode }) {
  return (
    <div className="pp-row">
      <span className="pp-label">{label}{help && <Help text={help} />}</span>
      <div className="pp-ctrl">{children}</div>
    </div>
  )
}

/**
 * Number field with a small prefix (X, W, °...). Drag the prefix left/right to change the value
 * (Shift = 10x, Alt = 0.1x), or type a value.
 */
export function NumField({ prefix, value, onChange, step = 0.01, min, max, suffix, title, digits = 3 }: {
  prefix?: ReactNode; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; suffix?: string; title?: string; digits?: number
}) {
  const [text, setText] = useState<string | null>(null)
  const drag = useRef<{ x: number; v: number } | null>(null)
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v))
  const k = 10 ** digits
  const shown = Number.isFinite(value) ? String(Math.round(value * k) / k) : '0'
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!drag.current) return
      const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1
      const v = drag.current.v + Math.round((e.clientX - drag.current.x) / 2) * step * mult
      onChange(clamp(Math.round(v * k) / k))
    }
    const up = () => { drag.current = null; document.body.classList.remove('scrubbing') }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  }, [onChange, step, min, max])
  const commit = () => {
    if (text === null) return
    const v = parseFloat(text.replace(',', '.'))
    if (Number.isFinite(v)) onChange(clamp(v))
    setText(null)
  }
  return (
    <label className="pp-field pp-num" title={title}>
      {prefix !== undefined && (
        <span className="pp-prefix" onPointerDown={(e) => { e.preventDefault(); drag.current = { x: e.clientX, v: value }; document.body.classList.add('scrubbing') }} title="Drag to change">{prefix}</span>
      )}
      <input
        inputMode="decimal"
        value={text ?? shown}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { commit(); (e.target as HTMLInputElement).blur() }
          else if (e.key === 'Escape') { setText(null); (e.target as HTMLInputElement).blur() }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const d = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)
            onChange(clamp(Math.round((value + d) * k) / k)); setText(null)
          }
        }}
        aria-label={typeof prefix === 'string' ? prefix : title}
      />
      {suffix && <span className="pp-suffix">{suffix}</span>}
    </label>
  )
}

/** Color chip + hex value; the chip opens the color popover (swatch libraries, picker, eyedropper). */
export function ColorField({ value, onChange, label = 'Color', paint }: { value: string; onChange: (hex: string, paint?: string) => void; label?: string; paint?: string }) {
  const [text, setText] = useState<string | null>(null)
  const commit = () => {
    if (text === null) return
    const t = text.trim().replace(/^#?/, '#')
    if (/^#[0-9a-f]{6}$/i.test(t)) onChange(t.toLowerCase())
    else if (/^#[0-9a-f]{3}$/i.test(t)) onChange(('#' + t.slice(1).split('').map((c) => c + c).join('')).toLowerCase())
    setText(null)
  }
  return (
    <ColorPopover value={value} paint={paint} onChange={onChange} title={label}>
      {(open) => (
        <span className="pp-field pp-color">
          <button type="button" className="pp-chip" style={{ background: value }} onClick={open} aria-label={`${label}: open picker`} />
          {paint ? <button type="button" className="pp-paint ellipsis" onClick={open} title={paint}>{paint}</button> : (
            <input className="pp-hex" value={text ?? value.replace('#', '').toUpperCase()} onChange={(e) => setText(e.target.value)} onBlur={commit}
              onKeyDown={(e) => { if (e.key === 'Enter') { commit(); (e.target as HTMLInputElement).blur() } }} aria-label={`${label} hex`} spellCheck={false} />
          )}
        </span>
      )}
    </ColorPopover>
  )
}
/** Compact select styled like the other fields. */
export function SelectField<T extends string>({ value, options, onChange, label, className = '' }: {
  value: T; options: readonly (T | { value: T; label: string })[]; onChange: (v: T) => void; label: string; className?: string
}) {
  return (
    <select className={`pp-field pp-select ${className}`} value={value} onChange={(e) => onChange(e.target.value as T)} aria-label={label}>
      {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
    </select>
  )
}

/** Small square icon button for section headers and rows. */
export function IconButton({ label, onClick, children, active, disabled, danger }: { label: string; onClick: () => void; children: ReactNode; active?: boolean; disabled?: boolean; danger?: boolean }) {
  return <button className={`pp-icon ${active ? 'on' : ''} ${danger ? 'danger-text' : ''}`} onClick={onClick} title={label} aria-label={label} disabled={disabled}>{children}</button>
}
