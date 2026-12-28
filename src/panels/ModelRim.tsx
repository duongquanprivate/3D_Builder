/**
 * "Rim shape": shape the top edge of a shell with five sliders and a drawing of the result, as seen from the front.
 * Same function as the agent tool model_rim_curve with profile.
 */
import { useEffect, useMemo, useState } from 'react'
import { Sec } from './ModelTools'
import { rimCurvePart, useStudio, type MPart } from '../modelStudio'
import { boundaryLoops } from '../modelMesh'
import { currentProfile, rimHeightAt, rimProfileCurve, type RimProfile } from '../modelRim'
const CM = (m: number) => Math.round(m * 1000) / 10
/** The rim seen from the front: the front edge (solid) and the back edge (dashed), height by sideways position. */
function RimDrawing({ p, floor, top }: { p: RimProfile; floor: number; top: number }) {
  const W = 232, H = 92, pad = 8
  const span = Math.max(0.05, top - floor)
  const y = (h: number) => H - pad - ((h - floor) / span) * (H - 2 * pad)
  const x = (c: number) => pad + ((c + 1) / 2) * (W - 2 * pad)
  const line = (front: boolean) => {
    const pts: string[] = []
    for (let d = 0; d <= 180; d += 4) {
      const a = front ? d : -d
      pts.push(`${x(Math.cos((a * Math.PI) / 180)).toFixed(1)},${y(rimHeightAt(p, a)).toFixed(1)}`)
    }
    return pts.join(' ')
  }
  return (
    <svg className="rim-draw" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The rim seen from the front">
      <line x1={pad} x2={W - pad} y1={y(floor)} y2={y(floor)} className="rd-floor" />
      <polyline points={line(false)} className="rd-back" />
      <polyline points={line(true)} className="rd-front" />
    </svg>
  )
}
function Slide({ label, value, min, max, step = 1, unit = 'cm', help, onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; help?: string; onChange: (v: number) => void }) {
  return (
    <div className="slide-row" title={help}>
      <div className="slide-head"><span>{label}</span><b>{value}{unit}</b></div>
      <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  )
}
export function RimShapeSection({ part }: { part: MPart }) {
  const m = part.mesh
  const hasEdge = !!m && boundaryLoops(m).length > 0
  const start = useMemo(() => (m ? currentProfile(m) : null), [part.id])
  const [p, setP] = useState<RimProfile | null>(start)
  const [reach, setReach] = useState(25)
  const [live, setLive] = useState(true)
  const [err, setErr] = useState('')
  useEffect(() => { setP(start); setErr('') }, [part.id])
  const apply = (next: RimProfile) => {
    try {
      const cur = useStudio.getState().doc.parts.find((x) => x.id === part.id)?.mesh
      const r = cur && rimProfileCurve(cur, next)
      if (!r) return
      rimCurvePart(part.id, r.curve, { loop: 'highest', reach: reach / 100, smooth: true })
      setErr('')
    } catch (e: any) { setErr(e.message) }
  }
  if (!hasEdge || !p) return null
  const set = (patch: Partial<RimProfile>) => {
    const next = { ...p, ...patch }
    setP(next)
    if (live) apply(next)
  }
  const floor = Math.max(0, Math.min(p.front, p.back) - 0.1)
  return (
    <Sec id="rimshape" title="Rim shape" hint="wings, back, front" defaultOpen
      help="Shapes the top edge of a shell. Wings = the highest points at the two sides. Back and Front = the height in the middle. Front dip width = how wide the dip at the front is. The drawing shows the edge as seen from the front: solid = front edge, dashed = back edge. With Live on, the 3D model follows the sliders.">
      <RimDrawing p={p} floor={floor} top={p.wing + 0.04} />
      <Slide label="Wing height" value={CM(p.wing)} min={20} max={120} onChange={(v) => set({ wing: v / 100 })} />
      <Slide label="Back height" value={CM(p.back)} min={20} max={120} onChange={(v) => set({ back: v / 100 })} />
      <Slide label="Front height" value={CM(p.front)} min={15} max={120} onChange={(v) => set({ front: v / 100 })} />
      <Slide label="Front dip width" value={Math.round((p.frontWidth ?? 0.5) * 100)} min={0} max={100} step={5} unit="%" help="Narrow dip (0) to a broad scoop (100)" onChange={(v) => set({ frontWidth: v / 100 })} />
      <Slide label="Wings toward back" value={p.wingShift ?? 0} min={0} max={40} unit="°" help="Moves the highest points backward" onChange={(v) => set({ wingShift: v })} />
      <Slide label="Surface follows" value={reach} min={0} max={50} help="How far below the rim the shell bends with it" onChange={setReach} />
      <label className="check"><input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} /> Live</label>
      {!live && <button type="button" className="full" onClick={() => apply(p)}>Apply</button>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}
