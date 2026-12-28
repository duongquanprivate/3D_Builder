import { useState, type ReactNode } from 'react'
import { kelvinToHex } from '../lighting'
import { Help } from './ui'
import { CEILING_PRESETS, type Ceiling, type CeilingLevel, type RoofType } from '../../shared/schema'
/** Small building blocks of the Ceiling tab. No 3D knowledge needed to read any of them. */
export const fmtM = (n: number) => `${n.toFixed(2)} m`
const r3 = (n: number) => Math.round(n * 1000) / 1000
/** Numbered heading: the tab reads top to bottom as a short recipe. */
export function StepTitle({ n, title, vi, right, help }: { n: number; title: string; vi?: string; right?: ReactNode; help?: ReactNode }) {
  return (
    <div className="ceil-step">
      <span className="ceil-num" aria-hidden>{n}</span>
      <strong>{title}</strong>
      {vi && <span className="muted small">{vi}</span>}
      {help && <Help side="right" text={help} />}
      <span className="grow" />
      {right}
    </div>
  )
}
/** A highlighted note: what to do first, or what just happened. */
export function Callout({ children, tone = 'info', action }: { children: ReactNode; tone?: 'info' | 'warn' | 'ok'; action?: ReactNode }) {
  return <div className={`ceil-callout ${tone}`} role={tone === 'warn' ? 'alert' : undefined}><span className="grow">{children}</span>{action}</div>
}
/**
 * A number with minus and plus buttons, a unit, one line of plain explanation, and a message when a value
 * had to be corrected. `scale` shows meters as centimeters (scale 100).
 */
export function Stepper({ label, help, value, onChange, min, max, step, unit, scale = 1, digits = 0 }: {
  label: string; /** Short explanation, shown in a ? tooltip next to the label. */ help?: ReactNode; value: number; onChange: (v: number) => void; min: number; max: number; step: number; unit: string; scale?: number; digits?: number
}) {
  const [text, setText] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const show = (v: number) => `${(v * scale).toFixed(digits)} ${unit}`
  const commit = (shown: number) => {
    if (!Number.isFinite(shown)) { setText(null); return }
    let v = r3(shown / scale)
    let n = ''
    if (v < min) { v = min; n = `Lowest allowed: ${show(min)}` } else if (v > max) { v = max; n = `Highest allowed: ${show(max)}` }
    setNote(n)
    setText(null)
    onChange(v)
  }
  return (
    <div className="ceil-field">
      <span className="ceil-label">{label}{help && <Help side="right" text={help} />}</span>
      <div className="ceil-stepper">
        <button type="button" aria-label={`Decrease ${label}`} onClick={() => commit(value * scale - step)}>−</button>
        <input
          inputMode="decimal" aria-label={label}
          value={text ?? (value * scale).toFixed(digits)}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => text !== null && commit(parseFloat(text.replace(',', '.')))}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
        />
        <span className="ceil-unit">{unit}</span>
        <button type="button" aria-label={`Increase ${label}`} onClick={() => commit(value * scale + step)}>+</button>
      </div>
      {note && <span className="ceil-note">{note}</span>}
    </div>
  )
}
/** A tappable card with a picture, a name, and a one-line description (the staging style picker of Zillow). */
export function PickCard({ on, onClick, picture, title, vi, desc }: { on: boolean; onClick: () => void; picture: ReactNode; title: string; vi?: string; desc?: string }) {
  return (
    <button type="button" className={`ceil-card ${on ? 'on' : ''}`} onClick={onClick} aria-pressed={on} title={desc ? `${title}: ${desc}` : title}>
      <span className="ceil-pic">{picture}</span>
      <span className="ceil-card-title">{title}</span>
      {vi && <span className="ceil-card-vi">{vi}</span>}
    </button>
  )
}
/** Which preset a ceiling still is, or null once the user changed a number. */
export function presetOf(levels: CeilingLevel[]) {
  const same = (a: CeilingLevel[], b: CeilingLevel[]) => a.length === b.length && a.every((l, i) => Math.abs(l.inset - b[i].inset) < 0.001 && Math.abs(l.drop - b[i].drop) < 0.001)
  return CEILING_PRESETS.find((p) => same(p.levels, levels))?.id ?? null
}
/** A plain name for what the levels make. */
export function ceilingName(c: Ceiling) {
  const p = presetOf(c.levels)
  if (p) return CEILING_PRESETS.find((x) => x.id === p)!.label
  if (c.levels.length === 1) return 'Flat'
  if (c.levels.length === 2) return c.levels[0].drop > c.levels[1].drop ? 'Perimeter drop' : 'Center drop'
  return 'Stepped'
}
/**
 * A side cut through a room: slab on top, the ceiling profile under it, every level labeled with its height
 * above the floor. This is the picture the numbers describe.
 */
export function CeilingSection({ H, width, levels, color = '#e8e4dc', cove, kelvin = 3000, mini }: {
  H: number; width: number; levels: CeilingLevel[]; color?: string; cove?: boolean; kelvin?: number; mini?: boolean
}) {
  const VW = mini ? 120 : 280, VH = mini ? 64 : 140
  const x0 = mini ? 8 : 38, x1 = VW - (mini ? 8 : 12)
  const slabY = mini ? 8 : 16, floorY = VH - (mini ? 6 : 14)
  const sy = (h: number) => floorY - (h / H) * (floorY - slabY)
  const sx = (m: number) => x0 + (m / width) * (x1 - x0)
  const half = width / 2
  const L = levels.map((l) => ({ inset: Math.min(l.inset, half - 0.05), h: H - l.drop }))
  const pts: [number, number][] = []
  L.forEach((l, i) => { if (i > 0) pts.push([l.inset, L[i - 1].h]); pts.push([l.inset, l.h]) })
  for (let i = L.length - 1; i >= 0; i--) { pts.push([width - L[i].inset, L[i].h]); if (i > 0) pts.push([width - L[i].inset, L[i - 1].h]) }
  const path = pts.map(([x, h]) => `${sx(x)},${sy(h)}`).join(' ')
  const sw = mini ? 2 : 3.2
  const labels = L.map((l, i) => ({ x: (l.inset + (L[i + 1]?.inset ?? half)) / 2, h: l.h, w: ((L[i + 1]?.inset ?? half) - l.inset) / width * (x1 - x0) }))
  return (
    <svg className={mini ? 'ceil-svg mini' : 'ceil-svg'} viewBox={`0 0 ${VW} ${VH}`} role="img" aria-label={`Ceiling heights: ${L.map((l) => fmtM(l.h)).join(', ')}`}>
      <rect x={x0 - 4} y={slabY - (mini ? 5 : 8)} width={x1 - x0 + 8} height={mini ? 5 : 8} className="ceil-slab" />
      <polygon points={`${sx(0)},${slabY} ${path} ${sx(width)},${slabY}`} className="ceil-void" />
      <rect x={x0 - 4} y={slabY} width={4} height={floorY - slabY} className="ceil-wall" />
      <rect x={x1} y={slabY} width={4} height={floorY - slabY} className="ceil-wall" />
      <line x1={x0 - 4} x2={x1 + 4} y1={floorY} y2={floorY} className="ceil-floor" />
      <polyline points={path} fill="none" stroke={color} strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round" />
      {cove && L.slice(1).flatMap((l, i) => {
        const hi = Math.max(L[i].h, l.h)
        return [l.inset, width - l.inset].map((x, k) => <circle key={`${i}-${k}`} cx={sx(x) + (k ? -3 : 3) * (l.h > L[i].h ? 1 : -1)} cy={sy(hi) + (mini ? 3 : 5)} r={mini ? 1.6 : 2.4} fill={kelvinToHex(kelvin)} />)
      })}
      {!mini && (
        <>
          {labels.filter((l) => l.w > 24).map((l, i) => (
            <text key={i} x={sx(l.x)} y={sy(l.h) + 14} textAnchor="middle" className="ceil-dim">{l.h.toFixed(2)}</text>
          ))}
          <line x1={20} x2={20} y1={slabY} y2={floorY} className="ceil-dimline" />
          <text x={16} y={(slabY + floorY) / 2} textAnchor="middle" className="ceil-dim" transform={`rotate(-90 16 ${(slabY + floorY) / 2})`}>{H.toFixed(2)} m</text>
          <text x={x1} y={slabY - 10} textAnchor="end" className="ceil-cap">structural slab · sàn trên</text>
          <text x={x0} y={floorY + 11} className="ceil-cap">floor</text>
        </>
      )}
    </svg>
  )
}
/** Side view of a roof type, drawn on a block of wall. */
export function RoofPicture({ type }: { type: RoofType }) {
  const shape: Record<RoofType, ReactNode> = {
    gable: <polygon points="6,28 40,8 74,28" />,
    hip: <polygon points="6,28 22,10 58,10 74,28" />,
    shed: <polygon points="6,28 74,12 74,28" />,
    flat: <><rect x="6" y="22" width="68" height="6" /><rect x="6" y="16" width="5" height="6" /><rect x="69" y="16" width="5" height="6" /></>,
  }
  return (
    <svg className="ceil-svg roofpic" viewBox="0 0 80 46" role="img" aria-label={`${type} roof`}>
      <g className="ceil-roofshape">{shape[type]}</g>
      <rect x="12" y="28" width="56" height="14" className="ceil-wallblock" />
    </svg>
  )
}
