import type { ReactNode } from 'react'
/** Segmented control: a row of exclusive choices. */
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; label: string }) {
  return <div className="cb-seg" role="radiogroup" aria-label={label}>{options.map((o) => <button key={o.value} role="radio" aria-checked={o.value === value} className={o.value === value ? 'on' : ''} title={o.title} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>
}
/** Picture tile for a choice: a small drawing above a caption. */
export function Tile({ on, label, onClick, children, title }: { on: boolean; label: string; onClick: () => void; children: ReactNode; title?: string }) {
  return <button className={'cb-tile' + (on ? ' on' : '')} onClick={onClick} title={title ?? label} aria-pressed={on}>{children}<span>{label}</span></button>
}
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <label className="cb-switch"><input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>{label}</span></label>
}
