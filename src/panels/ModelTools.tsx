import { Icon } from '../icons'
/**
 * Model mode tool sections (right and left panels): size and floor, copies, cuts, soft edits, edge rounding,
 * point numbers, and builders for soft shells and tapered legs. Each one calls the same functions as the agent tools.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import {
  addCushion, fitInside, inflatePart, addMeshPart, alignParts, editLoftSections, rimCurvePart, arrayParts, bakeParts, downloadFile, exportModel, groupNames, groupParts, importModel, isolateParts, loopCutPart, makeSheet, setPartState, setPartUV, snapPart, splitFacesPart, studioApi, type Anchor, type AnchorType, type ExportFormat, bevelPart, faceByDirection, convertToMesh, compareSize, deformPart, mirrorMergePart, radialArrayParts, shellPart, type DeformType, cutPartByPlane, cutPartByProfile, deleteCheckpoint, dropGroupToFloor, editMesh, fitToSize, mirrorParts, legFittings, seatLegs, worldBox, moveStoredSelection, partObject,
  redoSteps, resizeStoredSelection, restoreCheckpoint, saveCheckpoint, selectOnPart, subdividePart, undoSteps, useStudio, type MPart, type SelectBy,
} from '../modelStudio'
import { boundaryLoops, bounds, loftMesh, loftSections, regionFromSpec, relax, roundEdges, subdivide, sweepMesh, sweepProfile, type Falloff, type Outline, type SelKind, type V3 } from '../modelMesh'
import type { Vec3 } from '../../shared/schema'
import { MODEL_TOOLS } from '../../shared/modelTools'
import { Help, useStudioUi } from './studioUi'

const r3 = (n: number) => Math.round(n * 1000) / 1000
const num = (s: string, d: number) => { const v = parseFloat(s.replace(',', '.')); return Number.isFinite(v) ? v : d }

/**
 * A collapsible group of tools. Its open state is remembered, the finder can open and flash it (id), and the "?" explains it:
 * help text if given, otherwise the one-line description of the tool, with the agent tools that do the same job.
 */
export function Sec({ id, title, hint, help, defaultOpen = true, children }: { id?: string; title: string; hint?: string; help?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  const key = id ?? title
  const stored = useStudioUi((s) => s.open[key])
  const open = stored ?? defaultOpen
  const jump = useStudioUi((s) => s.jump)
  const ref = useRef<HTMLElement>(null)
  const [flash, setFlash] = useState(false)
  useEffect(() => {
    if (!id || !jump || jump.id !== id || Date.now() - jump.nonce > 2000) return
    const t0 = setTimeout(() => ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60)
    setFlash(true)
    const t1 = setTimeout(() => setFlash(false), 1600)
    return () => { clearTimeout(t0); clearTimeout(t1) }
  }, [jump?.nonce])
  const tool = MODEL_TOOLS.find((t) => t.id === id)
  return (
    <section ref={ref} id={id ? `sec-${id}` : undefined} className={`sec ${open ? 'open' : ''} ${flash ? 'flash' : ''}`}>
      <div className="sec-bar">
        <button type="button" className="sec-head" onClick={() => useStudioUi.getState().setOpen(key, !open)} aria-expanded={open}>
          <span className="sec-chev" aria-hidden>›</span>
          <span className="sec-title">{title}</span>
          {hint && <span className="sec-hint">{hint}</span>}
        </button>
        {(help || tool) && <Help title={title} tools={tool?.tools}>{help ?? tool?.desc}</Help>}
      </div>
      {open && <div className="sec-body">{children}</div>}
    </section>
  )
}
/** Label on the left, control on the right; help adds a small "?" after the label. */
export function Row({ label, children, title, help }: { label: string; children: ReactNode; title?: string; help?: ReactNode }) {
  return <div className="prop-row" title={title}><span className="prop-label">{label}{help && <Help kind="info" label={`About ${label}`}>{help}</Help>}</span><div className="prop-ctl">{children}</div></div>
}
export function Num({ value, onChange, step = 0.01, min, max, unit, label }: { value: number; onChange: (n: number) => void; step?: number; min?: number; max?: number; unit?: string; label: string }) {
  return (
    <label className="num-chip">
      <input type="number" step={step} min={min} max={max} value={r3(value)} aria-label={label} onChange={(e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) onChange(v) }} />
      {unit && <span>{unit}</span>}
    </label>
  )
}
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; label: string; title?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg-ctl" role="group" aria-label={label}>
      {options.map((o) => <button key={o.v} type="button" title={o.title} className={value === o.v ? 'on' : ''} aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.label}</button>)}
    </div>
  )
}
const worldSize = (p: MPart) => { const b = new THREE.Box3().setFromObject(partObject(p)); return { min: b.min, max: b.max, size: b.getSize(new THREE.Vector3()) } }
const cm = (n: number) => `${Math.round(n * 1000) / 10}`

/** Real size of the selected parts, bake, and put on the floor. */
export function SizeFloorSection({ parts }: { parts: MPart[] }) {
  const ids = parts.map((p) => p.id)
  const [msg, setMsg] = useState('')
  const p = parts.length === 1 ? parts[0] : null
  const w = p ? worldSize(p) : null
  const scaled = parts.some((x) => x.scale.some((n) => n !== 1))
  return (
    <Sec id="size" title="Size & floor" help={"Shows the real size of this part in cm and where it sits above the floor. Bake size makes the current scale the real size (do this before cutting or editing). Set on floor lowers the selected parts so the lowest point touches the floor; Floor: whole model does it for everything, keeping the parts in place relative to each other."}>
      {w && (
        <div className="size-card" aria-label="Size of this part">
          {(['Width', 'Height', 'Depth'] as const).map((l, i) => <div key={l}><b>{cm(w.size.getComponent(i))}</b><span>{l} cm</span></div>)}
        </div>
      )}
      {w && <p className="hint">Bottom at {cm(w.min.y)} cm, top at {cm(w.max.y)} cm from the floor.</p>}
      <div className="btn-grid">
        <button type="button" disabled={!scaled && parts.every((x) => x.rotation.every((n) => n === 0))} onClick={() => { const n = bakeParts(ids, { rotation: false }); setMsg(n.length ? `Baked ${n.length} part(s): scale is now 1.` : 'Nothing to bake.') }} title="Make the current size the real size (scale becomes 1). Do this before cutting.">Bake size</button>
        <button type="button" onClick={() => { const d = dropGroupToFloor(ids, true); setMsg(d ? `Moved ${Math.round(d * 1000) / 10} cm.` : 'Already on the floor.') }} title="Lowest point goes to the floor; parts keep their place relative to each other">Set on floor</button>
        <button type="button" onClick={() => { dropGroupToFloor(undefined, true); setMsg('The whole model is on the floor.') }} title="Lowest point of the whole model goes to the floor">Floor: whole model</button>
      </div>
      {scaled && <p className="notice"><span aria-hidden>!</span> Scaled part <Help kind="info" label="About scaled parts">This part is scaled, so its size is not its real shape size. Bake size makes the size real before you cut or edit it.</Help></p>}
      {msg && <p className="hint ok-text">{msg}</p>}
    </Sec>
  )
}

/** Legs on a curved shell: seat them on its underside, add a foot cap and a top plate. Select the legs and the shell; the biggest selected part is the shell. */
export function LegFitSection({ ids }: { ids: string[] }) {
  const [cap, setCap] = useState(true)
  const [plate, setPlate] = useState(true)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const split = () => {
    const parts = useStudio.getState().doc.parts.filter((p) => ids.includes(p.id))
    if (parts.length < 2) throw new Error('Select the legs and the shell (at least two parts)')
    const vol = (id: string) => { const b = worldBox(id); return b ? b.size[0] * b.size[1] * b.size[2] : 0 }
    const shell = parts.reduce((a, b) => (vol(b.id) > vol(a.id) ? b : a))
    return { shell: shell.id, legs: parts.filter((p) => p.id !== shell.id).map((p) => p.id) }
  }
  const run = (fn: (legs: string[], shell: string) => string) => { try { const { shell, legs } = split(); setNote(fn(legs, shell)); setErr('') } catch (e: any) { setErr(e.message); setNote('') } }
  return (
    <Sec id="legfit" title="Leg fitting" hint="seat, cap, plate" defaultOpen={false} help={"Select the legs and the shell they hang from (the biggest selected part is the shell). Seat on shell slides each leg in height until its top touches the curved underside. Add fittings puts a round cap under each foot and a small plate on the shell under each leg top."}>
      <button type="button" className="full" onClick={() => run((l, s) => { const r = seatLegs(l, s); return `Seated ${r.seated.length} leg(s)${r.skipped.length ? `, skipped ${r.skipped.map((k) => k.name).join(', ')}` : ''}` })}>Seat legs on shell</button>
      <label className="check"><input type="checkbox" checked={cap} onChange={(e) => setCap(e.target.checked)} /> Foot cap</label>
      <label className="check"><input type="checkbox" checked={plate} onChange={(e) => setPlate(e.target.checked)} /> Top plate</label>
      <button type="button" className="full" disabled={!cap && !plate} onClick={() => run((l, s) => { const r = legFittings(l, s, { cap: cap ? undefined : false, plate: plate ? undefined : false }); return `Added ${r.added.length} part(s)${r.warnings.length ? `. ${r.warnings.join(' ')}` : ''}` })}>Add fittings</button>
      {note && <p className="hint">{note}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}
/** Mirrored copies, rows and circles. */
export function CopiesSection({ ids }: { ids: string[] }) {
  const [count, setCount] = useState(3)
  const [off, setOff] = useState<Vec3>([0.2, 0, 0])
  const [merge, setMerge] = useState(false)
  const [ring, setRing] = useState({ axis: 'y' as 'x' | 'y' | 'z', n: 4, angle: 360, cx: 0, cz: 0 })
  const [err, setErr] = useState('')
  const one = ids.length === 1
  const mirror = (axis: 0 | 1 | 2) => { try { if (merge && one) mirrorMergePart(ids[0], (['x', 'y', 'z'] as const)[axis]); else mirrorParts(ids, axis); setErr('') } catch (e: any) { setErr(e.message) } }
  return (
    <Sec id="copies" title="Copies" hint="mirror, row, circle" defaultOpen={false} help={"Mirror makes a copy on the other side. All 4 corners turns one leg into four. Join into one mesh (one part selected) fuses a half and its mirror image into one seamless piece: build half a chair, get a whole one. Row repeats the part with a gap; Circle repeats it around an axis."}>
      <div className="btn-grid">
        <button type="button" onClick={() => mirror(0)} title="Mirror to the other side">Left ↔ right</button>
        <button type="button" onClick={() => mirror(2)} title="Mirror front to back">Front ↕ back</button>
        <button type="button" disabled={merge} onClick={() => mirrorParts(ids, [0, 2])} title="Three copies: one in each other corner. One leg becomes four.">All 4 corners</button>
      </div>
      <label className="check" title="Build half, get a whole: the part and its mirror image become one seamless mesh"><input type="checkbox" disabled={!one} checked={merge && one} onChange={(e) => setMerge(e.target.checked)} /> Join into one mesh {one ? '' : '(select one part)'}</label>
      <span className="prop-group">Row</span>
      <Row label="Row of"><Num label="Count" value={count} step={1} min={2} max={40} onChange={(n) => setCount(Math.max(2, Math.round(n)))} /></Row>
      <Row label="Gap (m)">
        {(['X', 'Y', 'Z'] as const).map((l, i) => <Num key={l} label={`Gap ${l}`} value={off[i]} onChange={(n) => { const v = [...off] as Vec3; v[i] = n; setOff(v) }} />)}
      </Row>
      <button type="button" className="full" onClick={() => arrayParts(ids, count - 1, off)}>Make the row</button>
      <span className="prop-group">Circle</span>
      <Row label="Around"><Seg label="Axis" value={ring.axis} onChange={(a) => setRing({ ...ring, axis: a })} options={[{ v: 'x', label: 'X' }, { v: 'y', label: 'Y (up)' }, { v: 'z', label: 'Z' }]} /></Row>
      <Row label="Count / angle"><Num label="Count" value={ring.n} step={1} min={2} max={60} onChange={(n) => setRing({ ...ring, n: Math.max(2, Math.round(n)) })} /><Num label="Angle" value={ring.angle} step={15} min={10} max={360} unit="°" onChange={(n) => setRing({ ...ring, angle: n })} /></Row>
      <Row label="Center x / z"><Num label="Center a" value={ring.cx} onChange={(n) => setRing({ ...ring, cx: n })} /><Num label="Center b" value={ring.cz} onChange={(n) => setRing({ ...ring, cz: n })} /></Row>
      <button type="button" className="full" onClick={() => { try { radialArrayParts(ids, ring.n, ring.axis, ring.axis === 'y' ? [ring.cx, 0, ring.cz] : ring.axis === 'x' ? [0, ring.cx, ring.cz] : [ring.cx, ring.cz, 0], ring.angle); setErr('') } catch (e: any) { setErr(e.message) } }}>Make the circle</button>
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}

/** Cut with a flat plane or with a drawn outline. */
export function CutSection({ part }: { part: MPart }) {
  const w = worldSize(part)
  const [axis, setAxis] = useState<'x' | 'y' | 'z'>('y')
  const [at, setAt] = useState<number | null>(null)
  const [keep, setKeep] = useState<'below' | 'above' | 'both'>('below')
  const [floor, setFloor] = useState(false)
  const [plane, setPlane] = useState<'yz' | 'xy' | 'xz'>('yz')
  const [mode, setMode] = useState<'remove' | 'keep'>('remove')
  const [smooth, setSmooth] = useState(true)
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const i = { x: 0, y: 1, z: 2 }[axis]
  const mid = (w.min.getComponent(i) + w.max.getComponent(i)) / 2
  const value = at ?? mid
  const done = (r: any) => {
    if (r?.error) { setErr(r.error); return }
    setErr('')
    if (floor && r?.id) dropGroupToFloor([r.id], false)
  }
  const fillScoop = () => {
    const t = 0.04
    const pts = plane === 'yz' ? [[w.max.y - t, w.max.z - 0.15], [w.max.y - t, w.max.z + 0.1], [w.max.y + 0.1, w.max.z + 0.1], [w.max.y + 0.1, w.max.z - 0.15]]
      : plane === 'xy' ? [[w.min.x + 0.05, w.max.y - t], [w.max.x - 0.05, w.max.y - t], [w.max.x - 0.05, w.max.y + 0.1], [w.min.x + 0.05, w.max.y + 0.1]]
        : [[w.min.x - 0.1, w.max.z - 0.1], [w.max.x + 0.1, w.max.z - 0.1], [w.max.x + 0.1, w.max.z + 0.1], [w.min.x - 0.1, w.max.z + 0.1]]
    setText(pts.map((q) => q.map(r3).join(', ')).join('\n'))
  }
  const runCurve = () => {
    const pts = text.split('\n').map((l) => l.split(/[,;\s]+/).filter(Boolean).map(Number)).filter((q) => q.length >= 2 && q.every(Number.isFinite)).map((q) => [q[0], q[1]] as [number, number])
    if (pts.length < 3) { setErr('Write at least 3 points, one per line: "a, b" in meters.'); return }
    try { done(cutPartByProfile(part.id, plane, pts, mode, smooth)) } catch (e: any) { setErr(e.message) }
  }
  const labels = { yz: ['y (height)', 'z (depth)'], xy: ['x (width)', 'y (height)'], xz: ['x (width)', 'z (depth)'] }[plane]
  return (
    <Sec id="cut" title="Cut" hint="flat or curved" defaultOpen={false} help={"Flat plane: pick the axis and where the plane sits, then which side to keep (Both makes two parts). Curved outline: one point per line, as height and depth for the side view. The outline is pushed straight through the whole part, so make it bigger than the part where the cut should run out through the edge. Positions are in meters from the model origin."}>
      <span className="prop-group">Flat plane</span>
      <Row label="Axis"><Seg label="Axis" value={axis} onChange={(a) => { setAxis(a); setAt(null) }} options={[{ v: 'x', label: 'X' }, { v: 'y', label: 'Y' }, { v: 'z', label: 'Z' }]} /></Row>
      <Row label="Position"><Num label="Plane position (m)" value={value} onChange={setAt} unit="m" /></Row>
      <Row label="Keep"><Seg label="Keep" value={keep} onChange={setKeep} options={[{ v: 'below', label: axis === 'y' ? 'Below' : 'Low side' }, { v: 'above', label: axis === 'y' ? 'Above' : 'High side' }, { v: 'both', label: 'Both', title: 'Split into two parts' }]} /></Row>
      <label className="check"><input type="checkbox" checked={floor} onChange={(e) => setFloor(e.target.checked)} /> Put on the floor afterwards</label>
      <button type="button" className="full" onClick={() => { const n: Vec3 = [0, 0, 0]; n[i] = 1; const p: Vec3 = [0, 0, 0]; p[i] = value; done(cutPartByPlane(part.id, p, n, keep)) }}>Cut with plane</button>
      <span className="prop-group">Curved outline</span>
      <Row label="View"><Seg label="View" value={plane} onChange={setPlane} options={[{ v: 'yz', label: 'Side', title: 'Points are (height, depth): scoops and notches' }, { v: 'xy', label: 'Front' }, { v: 'xz', label: 'Plan' }]} /></Row>
      <Row label="Mode"><Seg label="Mode" value={mode} onChange={setMode} options={[{ v: 'remove', label: 'Cut away' }, { v: 'keep', label: 'Keep inside' }]} /></Row>
      <textarea className="pts" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={`One point per line: ${labels[0]}, ${labels[1]}`} aria-label="Outline points" spellCheck={false} />
      <label className="check"><input type="checkbox" checked={smooth} onChange={(e) => setSmooth(e.target.checked)} /> Round the corners into a curve</label>
      <div className="btn-grid two">
        <button type="button" onClick={fillScoop} title="Fill in an outline along the front top edge">Example</button>
        <button type="button" onClick={runCurve}>Cut with outline</button>
      </div>
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}

/** Soft move of the selected points, edge rounding, and the numbers of the selected points. */
export function MeshToolsSection({ part }: { part: MPart }) {
  const selVerts = useStudio((s) => s.selVerts)
  const mode = useStudio((s) => s.mode)
  const [width, setWidth] = useState(0.01)
  const [segments, setSegments] = useState(3)
  const [scope, setScope] = useState<'all' | 'sel'>('all')
  const levels = 2
  const cur = useStudio((s) => s.selCurrent)
  const rec = useStudio((s) => (s.selCurrent ? s.selections[s.selCurrent] : undefined))
  const edgeSel = !!rec && rec.part === part.id && !!cur
  const [err, setErr] = useState('')
  const mesh = part.mesh!
  const guard = (fn: () => void) => { try { fn(); setErr('') } catch (e: any) { setErr(e.message) } }
  return (
    <>
      <Sec id="bevel" title="Bevel" hint="round the edges" defaultOpen={false} help={"Bevel cuts sharp edges back by the width. 1 segment is a flat chamfer; 3 or 4 segments make a round edge that catches the light. Choose \u201cSelected\u201d to bevel only the edges you picked in Select \u2192 Edges. Select whole edge loops: a bevel that stops in the middle of a surface leaves a small bump."}>
        <Row label="Width (m)"><Num label="Edge width" value={width} min={0.001} step={0.005} unit="m" onChange={setWidth} /></Row>
        <Row label="Segments"><Seg label="Segments" value={String(segments) as '1' | '2' | '3' | '4'} onChange={(v) => setSegments(Number(v))} options={[{ v: '1', label: '1', title: '1 = flat chamfer' }, { v: '2', label: '2' }, { v: '3', label: '3' }, { v: '4', label: '4', title: '4 = round edge' }]} /></Row>
        <Row label="Edges"><Seg label="Which edges" value={scope} onChange={setScope} options={[{ v: 'all', label: 'Whole part' }, { v: 'sel', label: edgeSel ? `Selected (${rec!.items.length})` : 'Selected', title: edgeSel ? 'Only the selected edges' : 'Select edges first (Select → Edges)' }]} /></Row>
        <button type="button" className="full primary" disabled={scope === 'sel' && !edgeSel} onClick={() => guard(() => { bevelPart(part.id, width, segments, scope === 'sel' ? cur! : undefined) })}>Bevel</button>
        <div className="btn-grid two">
          <button type="button" onClick={() => guard(() => { editMesh(part.id, (m) => roundEdges(m, width, levels), '') })} title="Bevel every edge, then smooth: soft upholstered edges">Soft all edges</button>
          <button type="button" onClick={() => guard(() => { editMesh(part.id, (m) => relax(m, { iterations: 2, strength: 0.5 }), '') })}>Relax bumps</button>
        </div>
      </Sec>
      <ShellSection part={part} />
      <InflateSection part={part} />
      {mode === 'vertex' && part.mesh && (
        <Sec title="Point numbers" hint={`${selVerts.length} picked`} defaultOpen={false}>
          {!selVerts.length && <p className="hint">Click points to see their numbers and positions. Mesh bounds: {bounds(mesh).min.join(', ')} to {bounds(mesh).max.join(', ')} m.</p>}
          <ul className="pt-list">
            {selVerts.slice(0, 24).map((i) => <li key={i}><b>#{i}</b><span>{mesh.v[i].map(r3).join(', ')}</span></li>)}
          </ul>
          {selVerts.length > 24 && <p className="hint">+{selVerts.length - 24} more</p>}
          {!!selVerts.length && <button type="button" className="small-btn" onClick={() => navigator.clipboard?.writeText(selVerts.join(', ')).catch(() => {})}>Copy numbers</button>}
        </Sec>
      )}
      {err && <p className="error">{err}</p>}
    </>
  )
}

// ---------- Cushions ----------
/** Builds a seat cushion: an uneven oval (or rounded square), a rounded edge, a domed top. */
export function CushionBuilder() {
  const [c, setC] = useState({ w: 0.6, d: 0.52, t: 0.1, edge: 0.04, dome: 0.02, n: 2.4, flatSides: 0.3, taper: 0.1, skew: 0, y: 0.38, z: 0.04, pillow: false })
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const C = (k: keyof typeof c) => (n: number) => setC({ ...c, [k]: n })
  const add = () => {
    try {
      const r = addCushion({ outline: { rx: c.w / 2, rz: c.d / 2, n: c.n, flat_sides: c.flatSides, taper: c.taper, skew: c.skew }, thickness: c.t, edge: c.edge, dome: c.dome, profile: c.pillow ? 'pillow' : 'dome', at: [0, c.y, c.z] })
      setErr(''); setInfo(`Added "${r.name}". Select it and the shell, then Place → Fit inside.`)
    } catch (e: any) { setErr(e.message); setInfo('') }
  }
  return (
    <Sec id="cushion" title="Cushion" hint="oval, round edge, dome" defaultOpen={false} help={"A seat cushion in one piece. Width and depth set the plan size; squareness 2 is an oval, 4 a rounded square. Flat sides squeezes the left and right, taper makes the front wider (+) or narrower (-), skew moves the widest point forward (+) or back (-). Edge is the radius of the rounded edge; dome lifts the middle of the top while the rim stays put. Pillow keeps the middle flat and rolls off at the edge."}>
      <Row label="Width / depth"><Num label="Cushion width" value={c.w} onChange={C('w')} /><Num label="Cushion depth" value={c.d} onChange={C('d')} /></Row>
      <Row label="Thickness / edge"><Num label="Thickness" value={c.t} step={0.005} min={0.01} onChange={C('t')} /><Num label="Edge radius" value={c.edge} step={0.005} min={0.001} onChange={C('edge')} /></Row>
      <Row label="Dome"><Num label="Dome height" value={c.dome} step={0.005} unit="m" onChange={C('dome')} /></Row>
      <Row label="Squareness"><Num label="Squareness (2 oval, 4 rounded square)" value={c.n} step={0.2} min={1.2} max={8} onChange={C('n')} /></Row>
      <Row label="Flat sides / taper"><Num label="Flat sides (0-1)" value={c.flatSides} step={0.05} min={0} max={1} onChange={C('flatSides')} /><Num label="Taper (-0.5 to 0.5)" value={c.taper} step={0.05} min={-0.5} max={0.5} onChange={C('taper')} /></Row>
      <Row label="Skew"><Num label="Skew (-0.5 to 0.5)" value={c.skew} step={0.05} min={-0.5} max={0.5} onChange={C('skew')} /></Row>
      <Row label="Place y / z"><Num label="Bottom height" value={c.y} onChange={C('y')} /><Num label="Forward" value={c.z} onChange={C('z')} /></Row>
      <label className="check"><input type="checkbox" checked={c.pillow} onChange={(e) => setC({ ...c, pillow: e.target.checked })} /> Pillow (flat middle, rolled edge)</label>
      <button type="button" className="full primary" onClick={add}>Add cushion</button>
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}
/** Domes the top (or another side) of the selected part. */
export function InflateSection({ part }: { part: MPart }) {
  const [amount, setAmount] = useState(0.02)
  const [side, setSide] = useState<'top' | 'bottom'>('top')
  const [pillow, setPillow] = useState(false)
  const [keep, setKeep] = useState(0)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const run = () => {
    try {
      const r = inflatePart(part.id, { amount, axis: 'y', side: side === 'top' ? 'max' : 'min', profile: pillow ? 'pillow' : 'dome', keep })
      setErr(''); setInfo(`${r.moved_points} points moved${r.note ? `. ${r.note}` : ''}`)
    } catch (e: any) { setErr(e.message); setInfo('') }
  }
  return (
    <Sec id="inflate" title="Dome" hint="puff a cushion top" defaultOpen={false} help={"Pushes the middle of the top up by the amount while the rim stays where it is, like a filled cushion. Keep holds an outer band flat (0.2 = the outer 20%). A coarse part (a plain cylinder) has no points in the middle: subdivide it first."}>
      <Row label="Rise (m)"><Num label="Dome height" value={amount} step={0.005} unit="m" onChange={setAmount} /></Row>
      <Row label="Side"><Seg label="Side" value={side} onChange={setSide} options={[{ v: 'top', label: 'Top' }, { v: 'bottom', label: 'Underside' }]} /></Row>
      <Row label="Keep rim flat"><Num label="Flat outer band (0-0.9)" value={keep} step={0.05} min={0} max={0.9} onChange={setKeep} /></Row>
      <label className="check"><input type="checkbox" checked={pillow} onChange={(e) => setPillow(e.target.checked)} /> Pillow shape (flat middle)</label>
      <button type="button" className="full primary" disabled={!!part.locked} onClick={run}>Dome</button>
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}
/** Seats the selected part (a cushion) inside another part (the shell). */
export function FitInsideSection({ part }: { part: MPart }) {
  const all = useStudio((s) => s.doc.parts)
  const others = all.filter((p) => p.id !== part.id && !p.hidden && !p.reference)
  const [target, setTarget] = useState('')
  const [gap, setGap] = useState(0.01)
  const [lift, setLift] = useState(0)
  const [fill, setFill] = useState(false)
  const [seat, setSeat] = useState(false)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const tid = target || others[0]?.id || ''
  const run = () => {
    try {
      const r = fitInside(part.id, tid, { gap, lift, fill, find_seat: seat })
      setErr('')
      setInfo([r.moved_to_seat ? 'Moved to the seat' : '', r.gap_to_walls_cm ? `Gap to the walls ${r.gap_to_walls_cm.min}–${r.gap_to_walls_cm.max} cm` : '', r.scale_across !== 1 ? `size ${Math.round(r.scale_across * 100)}%` : '', ...(r.warnings ?? [])].filter(Boolean).join('. '))
    } catch (e: any) { setErr(e.message); setInfo('') }
  }
  return (
    <Sec id="fitinside" title="Fit inside" hint="cushion into a shell" defaultOpen={false} help={"Seats this part (a cushion) in the hollow of another (the shell): it rests on the seat surface without sinking in, moves to the middle of the hollow and gets smaller if needed so it keeps the gap from the walls. Fill also makes it bigger, up to the gap. Lift raises it; a small negative lift lets a soft cushion sink in a little. It finds the seat by itself when the part is not over the shell, and it works for a turned or tilted part too."}>
      <Row label="Into"><select value={tid} aria-label="Shell" onChange={(e) => setTarget(e.target.value)}>{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Row>
      <Row label="Gap / lift (m)"><Num label="Gap to the walls" value={gap} step={0.005} min={0} unit="m" onChange={setGap} /><Num label="Lift" value={lift} step={0.005} unit="m" onChange={setLift} /></Row>
      <label className="check"><input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} /> Fill the hollow (grow up to the gap)</label>
      <label className="check"><input type="checkbox" checked={seat} onChange={(e) => setSeat(e.target.checked)} /> Go to the seat first (even if already over the shell)</label>
      <button type="button" className="full primary" disabled={!tid || !!part.locked} onClick={run}>Fit inside</button>
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}
/** Builders for the two shapes that are hard to get from boxes: a tapered, splayed, bent leg and a soft shell. */
export function ShapeBuilders() {
  const [leg, setLeg] = useState({ h: 0.43, rTop: 0.016, rBottom: 0.009, x: 0.2, z: 0.2, splay: 0.04, bend: 0, four: true })
  const [shell, setShell] = useState({ w: 0.5, d: 0.5, h: 0.12, y: 0.4, base: 0.85, n: 3.5, soft: true })
  const [err, setErr] = useState('')
  const L = (k: keyof typeof leg) => (n: number) => setLeg({ ...leg, [k]: n })
  const S = (k: keyof typeof shell) => (n: number) => setShell({ ...shell, [k]: n })
  const addLeg = () => {
    try {
      const sx = Math.sign(leg.x) || 1, sz = Math.sign(leg.z) || 1
      const top: V3 = [leg.x, leg.h, leg.z], foot: V3 = [leg.x + sx * leg.splay, 0, leg.z + sz * leg.splay]
      const mid: V3 = [(top[0] + foot[0]) / 2 + sx * leg.bend, leg.h / 2, (top[2] + foot[2]) / 2 + sz * leg.bend]
      const path = leg.bend ? [top, mid, foot] : [top, foot]
      const m = sweepMesh(path, [leg.rTop, leg.rBottom], 16, true, leg.bend ? 24 : 0)
      const p = addMeshPart('Leg', m)
      if (leg.four) mirrorParts([p.id], [0, 2])
      setErr('')
    } catch (e: any) { setErr(e.message) }
  }
  const addShell = () => {
    try {
      const rx = shell.w / 2, rz = shell.d / 2
      let m = loftMesh([{ y: shell.y, rx: rx * shell.base, rz: rz * shell.base, n: shell.n }, { y: shell.y + shell.h * 0.5, rx, rz, n: shell.n }, { y: shell.y + shell.h, rx: rx * 0.97, rz: rz * 0.97, n: shell.n }], 40)
      if (shell.soft) m = subdivide(m, 1)
      addMeshPart('Shell', m)
      setErr('')
    } catch (e: any) { setErr(e.message) }
  }
  return (
    <Sec id="softshapes" title="Soft shapes" hint="legs, cushions" defaultOpen={false} help={"Two quick builders. Tapered leg: set the height, the radius at the top and at the foot, how far the foot splays out and an optional bend; tick \u201call 4 legs\u201d to place one in every corner. Soft shell: a seat or cushion with a base, a wider body and a rim; soften the edges for upholstery."}>
      <span className="prop-group">Tapered leg</span>
      <Row label="Height"><Num label="Leg height" value={leg.h} onChange={L('h')} unit="m" /></Row>
      <Row label="Radius top / foot"><Num label="Top radius" value={leg.rTop} step={0.002} min={0.002} onChange={L('rTop')} /><Num label="Foot radius" value={leg.rBottom} step={0.002} min={0.002} onChange={L('rBottom')} /></Row>
      <Row label="Place x / z"><Num label="Leg x" value={leg.x} onChange={L('x')} /><Num label="Leg z" value={leg.z} onChange={L('z')} /></Row>
      <Row label="Splay out"><Num label="Splay" value={leg.splay} onChange={L('splay')} unit="m" /></Row>
      <Row label="Bend"><Num label="Bend" value={leg.bend} step={0.005} onChange={L('bend')} unit="m" /></Row>
      <label className="check"><input type="checkbox" checked={leg.four} onChange={(e) => setLeg({ ...leg, four: e.target.checked })} /> Make all 4 legs</label>
      <button type="button" className="full" onClick={addLeg}>Add leg</button>
      <span className="prop-group">Soft shell (seat, cushion)</span>
      <Row label="Width / depth"><Num label="Width" value={shell.w} onChange={S('w')} /><Num label="Depth" value={shell.d} onChange={S('d')} /></Row>
      <Row label="Height / from"><Num label="Shell height" value={shell.h} onChange={S('h')} /><Num label="Bottom height" value={shell.y} onChange={S('y')} /></Row>
      <Row label="Base size"><Num label="Base size (1 = same as top)" value={shell.base} step={0.05} min={0.3} max={1.5} onChange={S('base')} /></Row>
      <Row label="Squareness"><Num label="Squareness (2 round, 4 square)" value={shell.n} step={0.5} min={1} max={10} onChange={S('n')} /></Row>
      <label className="check"><input type="checkbox" checked={shell.soft} onChange={(e) => setShell({ ...shell, soft: e.target.checked })} /> Soften edges</label>
      <button type="button" className="full" onClick={addShell}>Add shell</button>
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}


// ---------- Selection by region ----------
const txt = (s: string): number | null => { const v = parseFloat(s.replace(',', '.')); return Number.isFinite(v) ? v : null }
function OptNum({ value, onChange, label, placeholder = '–' }: { value: string; onChange: (s: string) => void; label: string; placeholder?: string }) {
  return <label className="num-chip"><input type="text" inputMode="decimal" value={value} placeholder={placeholder} aria-label={label} onChange={(e) => onChange(e.target.value)} /></label>
}
/** Pick points, edges or faces by a box, a sphere or a plane. The result is also what Move, Subdivide creases and the manual tools act on. */
export function SelectSection({ part }: { part: MPart }) {
  const selVerts = useStudio((s) => s.selVerts)
  const selFaces = useStudio((s) => s.selFaces)
  const mode0 = useStudio((s) => s.mode)
  const cur = useStudio((s) => s.selCurrent)
  const rec = useStudio((s) => (s.selCurrent ? s.selections[s.selCurrent] : undefined))
  const [by, setBy] = useState<SelectBy>('box')
  const [loop, setLoop] = useState<'all' | 'highest' | 'lowest'>('highest')
  const [kind, setKind] = useState<SelKind>('vertex')
  const [mode, setMode] = useState<'replace' | 'add' | 'subtract'>('replace')
  const [box, setBox] = useState({ x: ['', ''], y: ['', ''], z: ['', ''], bx: false, by: false, bz: false })
  const [sph, setSph] = useState({ c: ['0', '0.4', '0'], r: '0.2' })
  const [pl, setPl] = useState({ axis: 'y' as 'x' | 'y' | 'z', at: '0.4', side: 'above' as 'above' | 'below' | 'both', thick: '' })
  const [angle, setAngle] = useState(40)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const live = mode0 === 'face' ? selFaces.length : mode0 === 'vertex' ? selVerts.length : 0
  const spec = () => {
    if (by === 'box') {
      const r: Record<string, [number | null, number | null]> = {}
      for (const [k, v, abs] of [['x', box.x, box.bx], ['y', box.y, box.by], ['z', box.z, box.bz]] as const) {
        const lo = txt(v[0]), hi = txt(v[1])
        if (lo !== null || hi !== null) r[abs ? `a${k}` : k] = [lo, hi]
      }
      return r
    }
    if (by === 'sphere') return { center: sph.c.map((n) => txt(n) ?? 0), radius: txt(sph.r) ?? 0 }
    const n: V3 = [0, 0, 0]; n[{ x: 0, y: 1, z: 2 }[pl.axis]] = 1
    const pt: V3 = [0, 0, 0]; pt[{ x: 0, y: 1, z: 2 }[pl.axis]] = txt(pl.at) ?? 0
    const th = txt(pl.thick)
    return { point: pt, normal: n, side: pl.side, ...(th !== null ? { thickness: th } : {}) }
  }
  const run = (m: 'replace' | 'add' | 'subtract' = mode) => {
    try {
      const region = by === 'box' || by === 'sphere' || by === 'plane' ? regionFromSpec(by, spec()) : undefined
      const r = selectOnPart(part.id, { kind: by === 'boundary' && kind === 'vertex' ? 'edge' : kind, by, region, angle, loop, mode: m })
      setErr(''); setInfo(`${r.count} ${r.kind === 'vertex' ? 'point' : r.kind}${r.count === 1 ? '' : 's'} selected (${r.id})`)
    } catch (e: any) { setErr(e.message); setInfo('') }
  }
  const resize = (steps: number) => { try { const r = resizeStoredSelection(undefined, steps); setErr(''); setInfo(`${r.count} selected (was ${r.was})`) } catch (e: any) { setErr(e.message) } }
  const b = part.mesh ? bounds(part.mesh) : null
  const axisRow = (k: 'x' | 'y' | 'z', label: string) => (
    <Row label={label} title="Empty = no limit. |·| tests the distance from the middle, so it picks both sides.">
      <OptNum label={`${label} min`} value={box[k][0]} onChange={(v) => setBox({ ...box, [k]: [v, box[k][1]] })} placeholder="min" />
      <OptNum label={`${label} max`} value={box[k][1]} onChange={(v) => setBox({ ...box, [k]: [box[k][0], v] })} placeholder="max" />
      <button type="button" className={`mini-toggle ${box[`b${k}` as 'bx'] ? 'on' : ''}`} aria-pressed={box[`b${k}` as 'bx']} onClick={() => setBox({ ...box, [`b${k}`]: !box[`b${k}` as 'bx'] })} title="Both sides: use the distance from the middle">|·|</button>
    </Row>
  )
  return (
    <Sec id="select" title="Select" hint={live ? `${live} picked` : rec ? `${rec.items.length} in ${cur}` : undefined} help={"Pick points, edges or faces by a region instead of clicking them one by one. Box: ranges per axis; |\u00b7| tests the distance from the middle, so it picks both sides at once. Sphere and Plane work the same way; Folds picks the sharp edges. Combine with Add or Remove, then Grow or Shrink to widen or narrow the selection."}>
      <Row label="Pick"><Seg label="Element" value={kind} onChange={setKind} options={[{ v: 'vertex', label: 'Points' }, { v: 'edge', label: 'Edges' }, { v: 'face', label: 'Faces' }]} /></Row>
      <Row label="By"><Seg label="Region type" value={by} onChange={setBy} options={[{ v: 'box', label: 'Box' }, { v: 'sphere', label: 'Ball', title: 'Everything within a distance of a point' }, { v: 'plane', label: 'Plane' }, { v: 'sharp_edges', label: 'Folds', title: 'Edges where the surface bends sharply' }, { v: 'boundary', label: 'Rim', title: 'The open edge of a shell or bowl' }]} /></Row>
      {by === 'box' && <>{axisRow('x', 'X (width)')}{axisRow('y', 'Y (height)')}{axisRow('z', 'Z (depth)')}</>}
      {by === 'sphere' && (
        <>
          <Row label="Center (m)">{sph.c.map((v, i) => <OptNum key={i} label={`Center ${'XYZ'[i]}`} value={v} onChange={(n) => setSph({ ...sph, c: sph.c.map((x, j) => (j === i ? n : x)) })} />)}</Row>
          <Row label="Radius (m)"><OptNum label="Radius" value={sph.r} onChange={(n) => setSph({ ...sph, r: n })} /></Row>
        </>
      )}
      {by === 'plane' && (
        <>
          <Row label="Plane"><Seg label="Plane axis" value={pl.axis} onChange={(a) => setPl({ ...pl, axis: a })} options={[{ v: 'x', label: 'X' }, { v: 'y', label: 'Y' }, { v: 'z', label: 'Z' }]} /><OptNum label="Plane position" value={pl.at} onChange={(n) => setPl({ ...pl, at: n })} /></Row>
          <Row label="Side"><Seg label="Side" value={pl.side} onChange={(v) => setPl({ ...pl, side: v })} options={[{ v: 'above', label: 'Above' }, { v: 'below', label: 'Below' }, { v: 'both', label: 'Near' }]} /></Row>
          {pl.side === 'both' && <Row label="Thickness"><OptNum label="Thickness" value={pl.thick} onChange={(n) => setPl({ ...pl, thick: n })} placeholder="0.01" /></Row>}
        </>
      )}
      {by === 'boundary' && <Row label="Which rim" help="The open edge loops of a shell: Highest is the mouth, Lowest the opening underneath. Closed solids have no rim."><Seg label="Which rim loop" value={loop} onChange={setLoop} options={[{ v: 'highest', label: 'Top' }, { v: 'lowest', label: 'Bottom' }, { v: 'all', label: 'All' }]} /></Row>}
      {by === 'sharp_edges' && <Row label="Sharper than"><Num label="Angle" value={angle} step={5} min={1} max={179} unit="°" onChange={setAngle} /></Row>}
      <Row label="Combine"><Seg label="Combine" value={mode} onChange={setMode} options={[{ v: 'replace', label: 'New' }, { v: 'add', label: 'Add' }, { v: 'subtract', label: 'Remove' }]} /></Row>
      <button type="button" className="full primary" onClick={() => run()}>Select</button>
      <div className="btn-grid">
        <button type="button" onClick={() => resize(1)} title="Add the ring of neighbors around the selection">Grow</button>
        <button type="button" onClick={() => resize(-1)} title="Remove the outer ring">Shrink</button>
        <button type="button" onClick={() => { useStudio.setState({ selVerts: [], selFaces: [], selCurrent: null }); setInfo('') }}>Clear</button>
      </div>
      {b && <p className="hint">Part size runs from {b.min.join(', ')} to {b.max.join(', ')} m.</p>}
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}

/** Pull the selection; the area around it follows. */
export function MoveSelectionSection() {
  const [delta, setDelta] = useState<Vec3>([0, 0.05, 0])
  const [falloff, setFalloff] = useState<Falloff>('smooth')
  const [radius, setRadius] = useState(0.15)
  const [smooth, setSmooth] = useState(1)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  return (
    <Sec id="move" title="Move selection" hint="soft, like clay" help={"Pulls the selected points; the area around them follows, fading out over the Reach distance. Smooth is a gentle fade, Linear an even one, Sharp a narrow bump, None moves only the selection. Smooth passes relax the result afterwards."}>
      <Row label="Move (m)">{(['X', 'Y', 'Z'] as const).map((l, i) => <Num key={l} label={`Move ${l}`} value={delta[i]} onChange={(n) => { const v = [...delta] as Vec3; v[i] = n; setDelta(v) }} />)}</Row>
      <Row label="Falloff"><Seg label="Falloff" value={falloff} onChange={setFalloff} options={[{ v: 'smooth', label: 'Soft', title: 'Gentle S-shaped fade' }, { v: 'linear', label: 'Linear' }, { v: 'sharp', label: 'Sharp' }, { v: 'none', label: 'None' }]} /></Row>
      <div className="falloff-preview" aria-hidden><svg viewBox="0 0 100 28" preserveAspectRatio="none"><path d={falloffPath(falloff)} /></svg><span>selection</span><span>{falloff === 'none' ? 'no spread' : `${Math.round(radius * 100)} cm`}</span></div>
      <Row label="Reach (m)"><Num label="Reach" value={radius} min={0} step={0.01} unit="m" onChange={(n) => setRadius(Math.max(0, n))} /></Row>
      <Row label="Smooth"><Num label="Smoothing passes" value={smooth} step={1} min={0} max={5} onChange={(n) => setSmooth(Math.max(0, Math.min(5, Math.round(n))))} /></Row>
      <button type="button" className="full primary" onClick={() => { try { const r = moveStoredSelection(undefined, delta, falloff === 'none' ? 'none' : falloff, radius, smooth); setErr(''); setInfo(`Moved ${r.moved_points} points`) } catch (e: any) { setErr(e.message); setInfo('') } }}>Move</button>
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}
function falloffPath(f: Falloff) {
  const pts = Array.from({ length: 21 }, (_, i) => {
    const t = i / 20, u = 1 - t
    const w = f === 'smooth' ? u * u * (3 - 2 * u) : f === 'linear' ? u : f === 'sharp' ? u ** 3 : t === 0 ? 1 : 0
    return `${i === 0 ? 'M' : 'L'}${(t * 100).toFixed(1)},${(26 - w * 24).toFixed(1)}`
  })
  return pts.join(' ')
}

/** Round the mesh into a smooth surface; keep chosen folds crisp. */
export function SubdivideSection({ part }: { part: MPart }) {
  const [level, setLevel] = useState<1 | 2 | 3>(1)
  const [keep, setKeep] = useState(false)
  const [angle, setAngle] = useState(40)
  const [useSel, setUseSel] = useState(false)
  const rec = useStudio((s) => (s.selCurrent ? s.selections[s.selCurrent] : undefined))
  const cur = useStudio((s) => s.selCurrent)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const edgeSel = rec && rec.kind === 'edge' && rec.part === part.id ? cur : null
  return (
    <Sec id="subdivide" title="Subdivide" hint="smooth surface" defaultOpen={false} help={"Turns a rough mesh into a smooth surface. Each level makes four times the faces. Do it before bending or sculpting. Keep sharp folds crisp keeps the folds sharper than the angle (a box edge) while the rest rounds."}>
      <Row label="Level"><Seg label="Level" value={String(level) as '1' | '2' | '3'} onChange={(v) => setLevel(Number(v) as 1 | 2 | 3)} options={[{ v: '1', label: '1' }, { v: '2', label: '2' }, { v: '3', label: '3' }]} /></Row>
      <label className="check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep sharp folds crisp</label>
      {keep && <Row label="Sharper than"><Num label="Fold angle" value={angle} step={5} min={1} max={179} unit="°" onChange={setAngle} /></Row>}
      <label className="check" title="Select edges first (Select → Edges)"><input type="checkbox" disabled={!edgeSel} checked={useSel && !!edgeSel} onChange={(e) => setUseSel(e.target.checked)} /> Keep the selected edges crisp {edgeSel ? `(${edgeSel})` : ''}</label>
      <button type="button" className="full" onClick={() => { try { const r = subdividePart(part.id, level, { keepCreases: keep, creaseAngle: angle, creaseSelection: useSel && edgeSel ? edgeSel : undefined }); setErr(''); setInfo(`${r.faces} faces${r.creased_edges ? `, ${r.creased_edges} crisp edges` : ''}`) } catch (e: any) { setErr(e.message); setInfo('') } }}>Subdivide</button>
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}

// ---------- Size check and fit ----------
/** Target size next to the actual size, the difference per axis, and a fit button. */
export function FitSection({ parts }: { parts: MPart[] }) {
  const [t, setT] = useState(['', '', ''])
  const [mode, setMode] = useState<'stretch' | 'fit'>('stretch')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const all = useStudio((s) => s.doc.parts)
  const list = (parts.length ? parts : all).filter((p) => !p.hidden)
  const box = new THREE.Box3()
  list.forEach((p) => box.union(new THREE.Box3().setFromObject(partObject(p))))
  const size = box.isEmpty() ? [0, 0, 0] : box.getSize(new THREE.Vector3()).toArray()
  const target = t.map((v) => { const n = txt(v); return n !== null && n > 0 ? n / 100 : null })
  const cmp = compareSize(size, target)
  const labels = ['Width', 'Height', 'Depth']
  return (
    <Sec id="fit" title="Target size" hint={parts.length ? `${parts.length} part${parts.length === 1 ? '' : 's'}` : 'whole model'} defaultOpen={false} help={"Type the size you need in cm. The table shows how far the model is off. Leave an axis empty to keep it. Fit scales the model about the middle of its footprint, so it stays standing where it is."}>
      <div className="size-fields">
        {labels.map((l, i) => (
          <label key={l}><span>{l}</span><OptNum label={`${l} target (cm)`} value={t[i]} onChange={(v) => setT(t.map((x, j) => (j === i ? v : x)))} placeholder={String(cmp.axes[i].actual_cm)} /></label>
        ))}
        <span className="size-unit">cm</span>
      </div>
      <table className="cmp"><tbody>
        {cmp.axes.map((a: any) => (
          <tr key={a.axis}><td>{a.axis}</td><td>{a.actual_cm}</td><td>{a.target_cm ?? '–'}</td><td className={a.delta_cm === undefined ? '' : a.ok ? 'ok-text' : 'warn-text'}>{a.delta_cm === undefined ? '' : a.ok ? '✓' : `${a.delta_cm > 0 ? '+' : ''}${a.delta_cm}`}</td></tr>
        ))}
      </tbody></table>
      <Row label="Scale"><Seg label="Fit mode" value={mode} onChange={setMode} options={[{ v: 'stretch', label: 'Each axis', title: 'Stretch width, height and depth on their own' }, { v: 'fit', label: 'Keep shape', title: 'Keep the proportions' }]} /></Row>
      <button type="button" className="full" disabled={!target.some((x) => x !== null) || !list.length} onClick={() => { try { const r = fitToSize(parts.map((p) => p.id), target as [number | null, number | null, number | null], mode); setErr(''); setMsg(r.compare.summary); setT(['', '', '']) } catch (e: any) { setErr(e.message); setMsg('') } }}>Fit to size</button>
      {msg && <p className="hint ok-text">{msg}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}

// ---------- History and checkpoints ----------
/** Undo and redo, and named checkpoints: pick one in the list, then restore it. */
export function HistorySection() {
  const past = useStudio((s) => s.past.length)
  const future = useStudio((s) => s.future.length)
  const cps = useStudio((s) => s.checkpoints)
  const [name, setName] = useState('')
  const [pick, setPick] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [err, setErr] = useState('')
  const list = Object.entries(cps).sort((a, b) => b[1].at - a[1].at)
  const save = () => { try { const n = saveCheckpoint(name.trim() || `Step ${list.length + 1}`); setName(''); setPick(n); setErr('') } catch (e: any) { setErr(e.message) } }
  const time = (n: number) => new Date(n).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  return (
    <Sec id="history" title="History" hint={`${past} step${past === 1 ? '' : 's'}`} defaultOpen={false} help={"Undo and redo step back through your edits (Ctrl/Cmd+Z). A checkpoint saves the parts and materials under a name: save one before a risky edit, then restore it if it looks wrong. Restoring is one undo step."}>
      <div className="btn-grid two">
        <button type="button" disabled={!past} onClick={() => undoSteps(1)} title="Cmd/Ctrl+Z"><Icon.undo /> Undo</button>
        <button type="button" disabled={!future} onClick={() => redoSteps(1)} title="Cmd/Ctrl+Shift+Z"><Icon.redo /> Redo</button>
      </div>
      <span className="prop-group">Checkpoints</span>
      <div className="row"><input className="grow" value={name} placeholder="Name (e.g. Before wings)" maxLength={30} aria-label="Checkpoint name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save() }} /><button type="button" onClick={save}>Save</button></div>
      <ul className="ver-list" role="listbox" aria-label="Checkpoints">
        {list.map(([n, c], i) => (
          <li key={n} role="option" aria-selected={pick === n} className={pick === n ? 'on' : ''} onClick={() => { setPick(n); setConfirm(false) }}>
            <div><b>{n}</b>{i === 0 && <em>latest</em>}</div>
            <span>{time(c.at)} · {c.doc.parts.length} parts</span>
            <button type="button" className="ol-btn" aria-label={`Delete ${n}`} title="Delete" onClick={(e) => { e.stopPropagation(); deleteCheckpoint(n); if (pick === n) setPick(null) }}>×</button>
          </li>
        ))}
      </ul>
      {confirm && pick ? (
        <div className="confirm-box" role="alertdialog" aria-label="Restore checkpoint">
          <p>Replace the current parts with “{pick}”? You can still undo it.</p>
          <div className="btn-grid two"><button type="button" className="primary" onClick={() => { try { restoreCheckpoint(pick); setConfirm(false); setErr('') } catch (e: any) { setErr(e.message) } }}>Restore</button><button type="button" onClick={() => setConfirm(false)}>Cancel</button></div>
        </div>
      ) : <button type="button" className="full" disabled={!pick} onClick={() => setConfirm(true)}>Restore this checkpoint</button>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}

// ---------- Loft and sweep ----------
interface Row6 { y: string; rx: string; rz: string; n: string; cx: string; cz: string; tilt: string }
const LOFT_START: Row6[] = [
  { y: '0.38', rx: '0.12', rz: '0.12', n: '2', cx: '0', cz: '0', tilt: '0' },
  { y: '0.50', rx: '0.28', rz: '0.25', n: '3', cx: '0', cz: '0', tilt: '0' },
  { y: '0.62', rx: '0.32', rz: '0.29', n: '3', cx: '0', cz: '0.02', tilt: '0' },
]
/** A back that wraps around the sitter: arcs on the back side, the top one smaller and leaning. */
const BACK_START: Row6[] = [
  { y: '0.45', rx: '0.30', rz: '0.25', n: '2', cx: '0', cz: '0', tilt: '0' },
  { y: '0.65', rx: '0.30', rz: '0.25', n: '2', cx: '0', cz: '-0.02', tilt: '-6' },
  { y: '0.85', rx: '0.24', rz: '0.21', n: '2', cx: '0', cz: '0.04', tilt: '-14' },
]
/** Loft through sections you list, and sweep a profile along a path. Same functions as model_loft and model_sweep. */
export function LoftSweepBuilders() {
  const [rows, setRows] = useState<Row6[]>(LOFT_START)
  const [smooth, setSmooth] = useState(true)
  const [caps, setCaps] = useState(true)
  const [prof, setProf] = useState<'round' | 'rect'>('round')
  const [pa, setPa] = useState('0.016'), [pb, setPb] = useState('0.016')
  const [path, setPath] = useState('0.2, 0.43, 0.2\n0.23, 0.22, 0.23\n0.26, 0, 0.26')
  const [sc, setSc] = useState(['1', '0.55'])
  const [twist, setTwist] = useState('0')
  const [curve, setCurve] = useState(true)
  const [closed, setClosed] = useState(false)
  const [band, setBand] = useState(false)
  const [arc, setArc] = useState(['-150', '-30'])
  const [err, setErr] = useState('')
  const edit = (i: number, k: keyof Row6, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const addLoft = () => {
    try {
      const arcR: [number, number] = [txt(arc[0]) ?? -150, txt(arc[1]) ?? -30]
      const secs = rows.map((r) => ({ outline: { rx: txt(r.rx) ?? 0.1, rz: txt(r.rz) ?? txt(r.rx) ?? 0.1, n: txt(r.n) ?? 2, ...(band ? { arc: arcR } : {}) }, position: [txt(r.cx) ?? 0, txt(r.y) ?? 0, txt(r.cz) ?? 0] as V3, ...(txt(r.tilt) ? { tilt: txt(r.tilt)! } : {}) }))
      const opts = { smooth, caps, open: band, segments: 32 }
      addMeshPart(band ? 'Back' : 'Loft', loftSections(secs, opts), { loft: { sections: secs, opts } })
      setErr('')
    } catch (e: any) { setErr(e.message) }
  }
  const addSweep = () => {
    try {
      const pts = path.split('\n').map((l) => l.split(/[,;\s]+/).filter(Boolean).map(Number)).filter((q) => q.length === 3 && q.every(Number.isFinite)) as V3[]
      const a = txt(pa) ?? 0.02, b = txt(pb) ?? a
      const profile: Outline = prof === 'round' ? { rx: a, rz: b } : [[-a, -b], [a, -b], [a, b], [-a, b]]
      const s0 = txt(sc[0]) ?? 1, s1 = txt(sc[1]) ?? 1
      addMeshPart('Sweep', sweepProfile(profile, pts, { scaleAlong: [s0, s1], twist: txt(twist) ?? 0, closed, curveSamples: curve ? 24 : 0 }))
      setErr('')
    } catch (e: any) { setErr(e.message) }
  }
  return (
    <Sec id="loftsweep" title="Loft & sweep" hint="shells, legs, frames" defaultOpen={false} help={"Loft joins outlines at different heights into one smooth surface: each row is one section (height, half width, half depth, squareness 2 = round, 4 = square). Sweep runs a round or rectangular profile along a path of x, y, z points, with a size at the start and end: legs, rails, frames."}>
      <span className="prop-group">Loft: join outlines</span>
      <div className="grid-table" role="table" aria-label="Loft sections">
        <div className="gt-head" role="row"><span>Height</span><span>½ width</span><span>½ depth</span><span>Square</span><span>Shift x</span><span>Shift z</span><span>Lean °</span><span /></div>
        {rows.map((r, i) => (
          <div className="gt-row" role="row" key={i}>
            {(['y', 'rx', 'rz', 'n', 'cx', 'cz', 'tilt'] as const).map((k) => <OptNum key={k} label={`Section ${i + 1} ${k}`} value={r[k]} onChange={(v) => edit(i, k, v)} />)}
            <button type="button" className="ol-btn" aria-label={`Remove section ${i + 1}`} disabled={rows.length <= 2} onClick={() => setRows(rows.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
      </div>
      <div className="btn-grid two">
        <button type="button" onClick={() => setRows([...rows, { ...rows[rows.length - 1], y: String(Math.round(((txt(rows[rows.length - 1].y) ?? 0) + 0.1) * 100) / 100) }])}>+ Section</button>
        <button type="button" onClick={() => { setRows(LOFT_START); setBand(false); setCaps(true) }} title="Round base, wide body, flared rim">Example shell</button>
        <button type="button" onClick={() => { setRows(BACK_START); setBand(true); setCaps(false) }} title="A curved back that wraps around the sitter">Example back</button>
      </div>
      <label className="check" title="Arcs instead of closed rings: a backrest or an arm, not a tube"><input type="checkbox" checked={band} onChange={(e) => { setBand(e.target.checked); if (e.target.checked) setCaps(false) }} /> Open band (a curved back)</label>
      {band && <Row label="Arc from / to (°)" help="Which part of each oval is used: 0° is the right side, 90° the front, −90° the back. −150 to −30 is a band wrapping the back; widen it to hug the sitter more."><OptNum label="Arc from" value={arc[0]} onChange={(v) => setArc([v, arc[1]])} /><OptNum label="Arc to" value={arc[1]} onChange={(v) => setArc([arc[0], v])} /></Row>}
      <label className="check"><input type="checkbox" checked={smooth} onChange={(e) => setSmooth(e.target.checked)} /> Smooth between sections</label>
      <label className="check"><input type="checkbox" checked={caps && !band} disabled={band} onChange={(e) => setCaps(e.target.checked)} /> Close the ends</label>
      <button type="button" className="full" onClick={addLoft}>Add loft</button>
      <span className="prop-group">Sweep: profile along a path</span>
      <Row label="Profile"><Seg label="Profile" value={prof} onChange={setProf} options={[{ v: 'round', label: 'Round / oval' }, { v: 'rect', label: 'Rectangle' }]} /></Row>
      <Row label="Half size (m)"><OptNum label="Half size a" value={pa} onChange={setPa} /><OptNum label="Half size b" value={pb} onChange={setPb} /></Row>
      <textarea className="pts" rows={4} value={path} onChange={(e) => setPath(e.target.value)} aria-label="Path points" spellCheck={false} placeholder="x, y, z per line" />
      <Row label="Size along"><OptNum label="Size at start" value={sc[0]} onChange={(v) => setSc([v, sc[1]])} /><OptNum label="Size at end" value={sc[1]} onChange={(v) => setSc([sc[0], v])} /></Row>
      <Row label="Twist (°)"><OptNum label="Twist" value={twist} onChange={setTwist} /></Row>
      <label className="check"><input type="checkbox" checked={curve} onChange={(e) => setCurve(e.target.checked)} /> Curve through the points</label>
      <label className="check"><input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} /> Path is a loop (frame)</label>
      <button type="button" className="full" onClick={addSweep}>Add sweep</button>
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}

/** Even wall thickness, with an optional opening. */
export function ShellSection({ part }: { part: MPart }) {
  const [t, setT] = useState(0.03)
  const [dir, setDir] = useState<'in' | 'out' | 'both'>('in')
  const [openTop, setOpenTop] = useState(true)
  const [rimOn, setRimOn] = useState(false)
  const [rimT, setRimT] = useState(0.05)
  const [blend, setBlend] = useState(0.07)
  const [round, setRound] = useState(true)
  const [segs, setSegs] = useState(4)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const selFaces = useStudio((s) => s.selFaces)
  const mode = useStudio((s) => s.mode)
  const [useSel, setUseSel] = useState(false)
  const faces = mode === 'face' ? selFaces : []
  const hasRim = !!part.mesh && boundaryLoops(part.mesh).length > 0
  const run = () => {
    try {
      const m = (part.mesh ?? convertToMesh(part.id)?.mesh)!
      const open = new Set<number>()
      if (openTop && !hasRim) { const f = faceByDirection(m, '+y'); if (f >= 0) open.add(f) }
      if (useSel) faces.forEach((f) => open.add(f))
      const r = shellPart(part.id, t, dir, [...open], rimOn ? { rimThickness: rimT, blend, round, segments: segs } : {})
      setErr(''); setInfo(`${r.faces} faces${r.opened_faces ? `, ${r.opened_faces} opened` : ''}${rimOn ? ', thick rim' : ''}`)
    } catch (e: any) { setErr(e.message); setInfo('') }
  }
  return (
    <Sec id="shell" title="Shell" hint="even thickness, rolled rim" defaultOpen={false} help={"Gives a surface an even wall thickness. A closed shape becomes a hollow one: open the top face (or faces you selected) to see the wall around the opening. Inward grows the wall inside the surface, Outward grows it outside. A thick rim makes the wall grow toward the open edge, and Round closes that edge with a soft half-round roll instead of a sharp cut, like a thin shell with a padded lip. A rim needs an open edge."}>
      <Row label="Thickness"><Num label="Wall thickness" value={t} min={0.002} step={0.005} unit="m" onChange={setT} /></Row>
      <Row label="Grow"><Seg label="Direction" value={dir} onChange={setDir} options={[{ v: 'in', label: 'Inward' }, { v: 'both', label: 'Both' }, { v: 'out', label: 'Outward' }]} /></Row>
      <label className="check"><input type="checkbox" disabled={hasRim} checked={openTop && !hasRim} onChange={(e) => setOpenTop(e.target.checked)} /> Open the top face first{hasRim ? ' (already open)' : ''}</label>
      <label className="check" title="Select faces first (Select → Faces)"><input type="checkbox" disabled={!faces.length} checked={useSel && !!faces.length} onChange={(e) => setUseSel(e.target.checked)} /> Open the {faces.length || 'selected'} selected face{faces.length === 1 ? '' : 's'}</label>
      <label className="check"><input type="checkbox" checked={rimOn} onChange={(e) => setRimOn(e.target.checked)} /> Thicker, rolled rim</label>
      {rimOn && (
        <>
          <Row label="Rim thickness"><Num label="Rim thickness" value={rimT} min={0.005} step={0.005} unit="m" onChange={setRimT} /></Row>
          <Row label="Grows over" help="How far from the edge the wall takes to grow from the wall thickness to the rim thickness."><Num label="Blend distance" value={blend} min={0.01} step={0.01} unit="m" onChange={setBlend} /></Row>
          <Row label="Edge"><Seg label="Edge shape" value={round ? 'round' : 'flat'} onChange={(v) => setRound(v === 'round')} options={[{ v: 'round', label: 'Round roll' }, { v: 'flat', label: 'Flat cut' }]} /></Row>
          {round && <Row label="Roundness"><Seg label="Roll steps" value={String(segs) as '3' | '4' | '6'} onChange={(v) => setSegs(Number(v))} options={[{ v: '3', label: 'Low' }, { v: '4', label: 'Medium' }, { v: '6', label: 'High' }]} /></Row>}
        </>
      )}
      <button type="button" className="full" onClick={run}>Make shell</button>
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}

const deformHelp = (type: DeformType) => `${{ taper: 'Taper: 0.4 makes the far end 60% of the size; a negative amount flares it. Choose which end gets narrower.', stretch: 'Stretch: 0.2 makes the part 20% longer along the axis.', bend: 'Bend curls the part toward another axis by the angle you type.', twist: 'Twist turns the far end by the angle you type.' }[type]} Along is the direction of the part (Y for a leg). Range limits it to part of the length. Bend and twist need many points: Subdivide first, or the result looks angular.`
/** Taper, bend, twist and stretch of the whole part. */
export function DeformSection({ part }: { part: MPart }) {
  const [type, setType] = useState<DeformType>('taper')
  const [axis, setAxis] = useState<'x' | 'y' | 'z'>('y')
  const [amount, setAmount] = useState(0.4)
  const [range, setRange] = useState(['', ''])
  const [toward, setToward] = useState<'x' | 'y' | 'z'>('z')
  const [end, setEnd] = useState<'min' | 'max'>('min')
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const unit = type === 'taper' ? 'narrower' : type === 'stretch' ? 'longer' : '°'
  const defaults: Record<DeformType, number> = { taper: 0.4, bend: 20, twist: 45, stretch: 0.2 }
  const b = part.mesh ? bounds(part.mesh) : null
  const A = { x: 0, y: 1, z: 2 }[axis]
  const run = () => {
    try {
      const lo = txt(range[0]), hi = txt(range[1])
      const r = deformPart(part.id, { type, axis, amount, range: lo !== null || hi !== null ? [lo, hi] : undefined, toward: toward === axis ? undefined : toward, narrowAt: end })
      setErr(''); setInfo(r.note ?? 'Done')
    } catch (e: any) { setErr(e.message); setInfo('') }
  }
  return (
    <Sec id="deform" title="Deform" hint="taper, bend, twist" help={deformHelp(type)} defaultOpen={false}>
      <Row label="Type"><Seg label="Deform type" value={type} onChange={(v) => { setType(v); setAmount(defaults[v]) }} options={[{ v: 'taper', label: 'Taper' }, { v: 'bend', label: 'Bend' }, { v: 'twist', label: 'Twist' }, { v: 'stretch', label: 'Stretch' }]} /></Row>
      <Row label="Along"><Seg label="Axis" value={axis} onChange={setAxis} options={[{ v: 'x', label: 'X' }, { v: 'y', label: 'Y (up)' }, { v: 'z', label: 'Z' }]} /></Row>
      <Row label="Amount"><Num label="Amount" value={amount} step={type === 'taper' || type === 'stretch' ? 0.05 : 5} onChange={setAmount} unit={unit} /></Row>
      {type === 'taper' && <Row label="Narrow end"><Seg label="Narrow end" value={end} onChange={setEnd} options={[{ v: 'min', label: 'Low end (foot)' }, { v: 'max', label: 'High end' }]} /></Row>}
      {type === 'bend' && <Row label="Curl toward"><Seg label="Bend direction" value={toward} onChange={setToward} options={[{ v: 'x', label: 'X' }, { v: 'y', label: 'Y' }, { v: 'z', label: 'Z' }]} /></Row>}
      <Row label="Range (m)" title="Leave empty for the whole part"><OptNum label="Range from" value={range[0]} onChange={(v) => setRange([v, range[1]])} placeholder={b ? String(b.min[A]) : 'from'} /><OptNum label="Range to" value={range[1]} onChange={(v) => setRange([range[0], v])} placeholder={b ? String(b.max[A]) : 'to'} /></Row>
      <button type="button" className="full primary" onClick={run}>Apply {type}</button>
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}


// ---------- More points to pull: loop cut and face split ----------
/** A loop of edges through a strip of quads, and splitting faces into smaller ones. */
export function LoopCutSection({ part }: { part: MPart }) {
  const edgeSel = useStudio((s) => { const r = s.selCurrent ? s.selections[s.selCurrent] : undefined; return r && r.part === part.id && r.kind === 'edge' ? s.selCurrent : null })
  const mode = useStudio((s) => s.mode)
  const selFaces = useStudio((s) => s.selFaces)
  const [count, setCount] = useState(1)
  const [pos, setPos] = useState(0.5)
  const [from, setFrom] = useState<'edge' | 'near'>('near')
  const [near, setNear] = useState(['0', '0.2', '0'])
  const [lv, setLv] = useState(1)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const run = () => {
    try {
      const r = loopCutPart(part.id, from === 'edge' && edgeSel ? { selection: edgeSel, count, position: count === 1 ? pos : undefined } : { near: near.map((n) => txt(n) ?? 0) as Vec3, count, position: count === 1 && pos !== 0.5 ? pos : undefined })
      setErr(''); setInfo(`${r.new_points} new points (selected), ${r.faces} faces`)
    } catch (e: any) { setErr(e.message); setInfo('') }
  }
  return (
    <Sec id="loopcut" title="Add points" hint="loop cut, split faces" defaultOpen={false} help={"Loop cut adds a ring of edges across a strip of quad faces so you get points exactly where you need them. Start near a point (type its position) or from the first selected edge. Split faces cuts the selected faces (or all) into smaller ones without changing the shape. The new points are selected, ready for Move selection."}>
      <span className="prop-group">Loop cut</span>
      <Row label="Start at"><Seg label="Where to cut" value={from} onChange={setFrom} options={[{ v: 'near', label: 'Near a point' }, { v: 'edge', label: edgeSel ? 'Selected edge' : 'Selected edge', title: edgeSel ? 'First edge of the edge selection' : 'Select edges first (Select → Edges)' }]} /></Row>
      {from === 'near' && <Row label="Point (m)">{near.map((v, i) => <OptNum key={i} label={`Near ${'XYZ'[i]}`} value={v} onChange={(n) => setNear(near.map((x, j) => (j === i ? n : x)))} />)}</Row>}
      <Row label="Loops"><Seg label="Loops" value={String(count) as '1' | '2' | '3' | '4'} onChange={(v) => setCount(Number(v))} options={[{ v: '1', label: '1' }, { v: '2', label: '2' }, { v: '3', label: '3' }, { v: '4', label: '4' }]} /></Row>
      {count === 1 && <Row label="Position"><input type="range" min={0.05} max={0.95} step={0.05} value={pos} aria-label="Position along the edge" onChange={(e) => setPos(parseFloat(e.target.value))} /><span className="range-val">{Math.round(pos * 100)}%</span></Row>}
      <button type="button" className="full" disabled={from === 'edge' && !edgeSel} onClick={run}>Cut loop</button>
      <span className="prop-group">Split faces</span>
      <Row label="Levels"><Seg label="Levels" value={String(lv) as '1' | '2' | '3'} onChange={(v) => setLv(Number(v))} options={[{ v: '1', label: '1' }, { v: '2', label: '2' }, { v: '3', label: '3' }]} /></Row>
      <button type="button" className="full" onClick={() => { try { const sel = useStudio.getState().selCurrent; const rec = sel ? useStudio.getState().selections[sel] : undefined; const r = splitFacesPart(part.id, { selection: rec && rec.part === part.id && rec.kind === 'face' ? sel! : undefined, levels: lv }); setErr(''); setInfo(`${r.faces} faces`) } catch (e: any) { setErr(e.message); setInfo('') } }}>Split selected faces</button>
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}

// ---------- Align and snap ----------
/** Line parts up on an axis. */
export function AlignSection({ parts }: { parts: MPart[] }) {
  const all = useStudio((s) => s.doc.parts)
  const [to, setTo] = useState('group')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const ids = parts.map((p) => p.id)
  const go = (axis: 'x' | 'y' | 'z', mode: 'min' | 'center' | 'max') => {
    try { const r = alignParts(ids, axis, mode, to === 'group' ? 'group' : to); setErr(''); setMsg(r.moved.length ? `Moved ${r.moved.length} part(s)` : 'Already lined up') } catch (e: any) { setErr(e.message); setMsg('') }
  }
  const others = all.filter((p) => !ids.includes(p.id) && !p.hidden && !p.reference)
  const rows: [string, 'x' | 'y' | 'z', string[]][] = [['X', 'x', ['Left', 'Middle', 'Right']], ['Y', 'y', ['Bottom', 'Middle', 'Top']], ['Z', 'z', ['Back', 'Middle', 'Front']]]
  return (
    <Sec id="align" title="Align" hint={parts.length > 1 ? `${parts.length} parts` : 'to another part'} help={"Lines parts up by their outer boxes: lowest side, middle or highest side, to the selected parts as a group or to one other part. Locked parts stay where they are."} defaultOpen={false}>
      <Row label="Line up to"><select value={to} aria-label="Align to" onChange={(e) => setTo(e.target.value)}><option value="group">The selected parts</option>{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Row>
      {rows.map(([l, ax, names]) => (
        <Row key={l} label={`Along ${l}`}>
          <div className="seg-ctl" role="group" aria-label={`Align along ${l}`}>
            {(['min', 'center', 'max'] as const).map((m, i) => <button key={m} type="button" onClick={() => go(ax, m)}>{names[i]}</button>)}
          </div>
        </Row>
      ))}
      {msg && <p className="hint ok-text">{msg}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}
const ANCHORS: { v: AnchorType; label: string }[] = [
  { v: 'center', label: 'Center' }, { v: 'top', label: 'Top' }, { v: 'bottom', label: 'Bottom' }, { v: 'left', label: 'Left side' }, { v: 'right', label: 'Right side' }, { v: 'front', label: 'Front' }, { v: 'back', label: 'Back' },
]
/** Put one part exactly on a point of another part. */
export function SnapSection({ part }: { part: MPart }) {
  const all = useStudio((s) => s.doc.parts)
  const snapParts = useStudio((s) => s.snapParts)
  const others = all.filter((p) => p.id !== part.id && !p.hidden && !p.reference)
  const [mine, setMine] = useState<AnchorType>('top')
  const [target, setTarget] = useState('')
  const [theirs, setTheirs] = useState<AnchorType>('bottom')
  const [axes, setAxes] = useState({ x: false, y: true, z: false })
  const [gap, setGap] = useState(0)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const tid = target || others[0]?.id || ''
  const run = () => {
    try {
      const list = (['x', 'y', 'z'] as const).filter((k) => axes[k])
      const off: Vec3 = [0, gap, 0]
      const r = snapPart(part.id, { type: mine } as Anchor, tid, { type: theirs } as Anchor, { axes: list.length ? list : undefined, offset: gap ? off : undefined })
      setErr(''); setInfo(`Moved ${r.moved_by.map((n) => Math.round(n * 1000) / 10).join(', ')} cm`)
    } catch (e: any) { setErr(e.message); setInfo('') }
  }
  return (
    <Sec id="snap" title="Snap" hint="exact fit" defaultOpen={false} help={"Puts a point of this part exactly on a point of another part. A leg's Top onto the shell's Bottom, moving along Y only, sits the leg under the shell without sliding it sideways. While dragging a part you can also snap to other parts (toggle above)."}>
      <label className="check"><input type="checkbox" checked={snapParts} onChange={(e) => useStudio.setState({ snapParts: e.target.checked })} /> Snap to other parts while dragging <span className="muted small">(centers, sides, corners)</span></label>
      <span className="prop-group">Put a point of this part on another part</span>
      <Row label="This part's"><select value={mine} aria-label="Point of this part" onChange={(e) => setMine(e.target.value as AnchorType)}>{ANCHORS.map((a) => <option key={a.v} value={a.v}>{a.label}</option>)}</select></Row>
      <Row label="onto part"><select value={tid} aria-label="Target part" onChange={(e) => setTarget(e.target.value)}>{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Row>
      <Row label="its"><select value={theirs} aria-label="Point of the target" onChange={(e) => setTheirs(e.target.value as AnchorType)}>{ANCHORS.map((a) => <option key={a.v} value={a.v}>{a.label}</option>)}</select></Row>
      <Row label="Move along">
        {(['x', 'y', 'z'] as const).map((k) => <button key={k} type="button" className={`mini-toggle ${axes[k] ? 'on' : ''}`} aria-pressed={axes[k]} onClick={() => setAxes({ ...axes, [k]: !axes[k] })}>{k.toUpperCase()}</button>)}
      </Row>
      <Row label="Gap (m)"><Num label="Gap in height" value={gap} step={0.005} unit="m" onChange={setGap} /></Row>
      <button type="button" className="full primary" disabled={!tid} onClick={run}>Snap</button>
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}

// ---------- Lock, hide, group ----------
/** Lock, hide and group the selected parts. */
export function PartStateSection({ parts }: { parts: MPart[] }) {
  const ids = parts.map((p) => p.id)
  const allParts = useStudio((s) => s.doc.parts)
  const groups = [...new Set(allParts.map((p) => p.group).filter((g): g is string => !!g))]
  const [name, setName] = useState('')
  const locked = parts.every((p) => p.locked), hidden = parts.every((p) => p.hidden)
  return (
    <Sec id="state" title="Lock, hide, group" defaultOpen={false} help={"A locked part cannot be moved, edited or deleted until you unlock it (lock the legs while you shape the seat). A hidden part is not exported or saved. A group lets you hide, lock or select several parts at once."}>
      <div className="btn-grid two">
        <button type="button" className={locked ? 'on' : ''} aria-pressed={locked} onClick={() => setPartState({ ids }, { locked: !locked })} title="A locked part cannot be moved, edited or deleted">{locked ? '🔒 Locked' : 'Lock'}</button>
        <button type="button" className={hidden ? 'on' : ''} aria-pressed={hidden} onClick={() => setPartState({ ids }, { hidden: !hidden })} title="Hidden parts are not exported or saved">{hidden ? 'Hidden' : 'Hide'}</button>
      </div>
      <Row label="Group"><input list="studio-groups" value={name} placeholder={parts[0]?.group ?? 'Name a group'} maxLength={30} aria-label="Group name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { groupParts(ids, name); setName('') } }} /><datalist id="studio-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></Row>
      <div className="btn-grid two">
        <button type="button" disabled={!name.trim()} onClick={() => { groupParts(ids, name); setName('') }}>Put in group</button>
        <button type="button" disabled={!parts.some((p) => p.group)} onClick={() => groupParts(ids, '')}>Leave group</button>
      </div>
    </Sec>
  )
}
/** Groups of the model: show, hide, lock or select a whole group; isolate the selection. */
export function GroupsSection() {
  const parts = useStudio((s) => s.doc.parts)
  const selected = useStudio((s) => s.selected)
  const isolated = useStudio((s) => s.isolated)
  const names = [...new Set(parts.map((p) => p.group).filter((g): g is string => !!g))]
  return (
    <Sec id="groups" title="Groups & visibility" hint={isolated ? 'isolated' : names.length ? `${names.length} group${names.length === 1 ? '' : 's'}` : undefined} defaultOpen={false} help={"Isolate selected hides every other part so you can work on one piece. Group parts (for example \u201cLegs\u201d or \u201cCushions\u201d) in the part panel, then hide, lock or select the whole group here."}>
      <div className="btn-grid two">
        <button type="button" disabled={!selected.length} onClick={() => isolateParts(selected)} title="Hide every other part">Isolate selected</button>
        <button type="button" onClick={() => { isolateParts(null); setPartState({ ids: parts.map((p) => p.id) }, { hidden: false }) }} title="Show every part again">Show all</button>
      </div>
      {isolated && <p className="hint warn-text">Other parts are hidden. Show all before saving.</p>}
      <ul className="ver-list" aria-label="Groups">
        {names.map((g) => {
          const members = parts.filter((p) => p.group === g)
          const hid = members.every((p) => p.hidden), lock = members.every((p) => p.locked)
          return (
            <li key={g} onClick={() => useStudio.setState({ selected: members.filter((p) => !p.hidden && !p.locked).map((p) => p.id), mode: 'object', selVerts: [], selFaces: [] })}>
              <div><b>{g}</b></div>
              <span>{members.length} part{members.length === 1 ? '' : 's'}</span>
              <div className="grp-btns" onClick={(e) => e.stopPropagation()}>
                <button type="button" className={`ol-btn ${hid ? 'off' : ''}`} aria-label={hid ? `Show ${g}` : `Hide ${g}`} title={hid ? 'Show' : 'Hide'} onClick={() => setPartState({ group: g }, { hidden: !hid })}>{hid ? '◌' : '◉'}</button>
                <button type="button" className={`ol-btn ${lock ? '' : 'off'}`} aria-label={lock ? `Unlock ${g}` : `Lock ${g}`} title={lock ? 'Unlock' : 'Lock'} onClick={() => setPartState({ group: g }, { locked: !lock })}>{lock ? '🔒' : '🔓'}</button>
              </div>
            </li>
          )
        })}
      </ul>
    </Sec>
  )
}

// ---------- Texture direction ----------
/** Direction of the texture on the selected parts: thread or grain direction, mapping, rotation. */
export function TextureDirectionSection({ parts }: { parts: MPart[] }) {
  const uv = parts[0]?.uv ?? {}
  const ids = parts.map((p) => p.id)
  const set = (patch: Partial<NonNullable<MPart['uv']>>) => setPartUV(ids, { ...uv, ...patch })
  const mode = uv.mode ?? 'box'
  const grain = uv.grain ?? 'auto'
  const [su, sv] = uv.scale ?? [1, 1], [ou, ov] = uv.offset ?? [0, 0]
  return (
    <Sec id="texture" title="Texture direction" hint={uv.grain ? `grain ${uv.grain.toUpperCase()}` : 'fabric, wood grain'} defaultOpen={false} help={"Grain is the axis the threads or wood fibers run along. Box maps each face on its own, Flat projects the whole part one way, Wrap goes around an axis like a label on a can. Texture size is set in the material (Scale)."}>
      <Row label="Mapping"><Seg label="Mapping" value={mode} onChange={(v) => set({ mode: v })} options={[{ v: 'box', label: 'Box', title: 'Each face on its own' }, { v: 'planar', label: 'Flat', title: 'One direction for the whole part' }, { v: 'wrap', label: 'Wrap', title: 'Around an axis, like a label on a can' }]} /></Row>
      {mode !== 'box' && <Row label="Around / along"><Seg label="Projection axis" value={uv.axis ?? 'y'} onChange={(v) => set({ axis: v })} options={[{ v: 'x', label: 'X' }, { v: 'y', label: 'Y' }, { v: 'z', label: 'Z' }]} /></Row>}
      <Row label="Threads / grain"><Seg label="Grain direction" value={grain as 'auto' | 'x' | 'y' | 'z'} onChange={(v) => { const { grain: _g, ...rest } = uv; setPartUV(ids, v === 'auto' ? rest : { ...rest, grain: v }) }} options={[{ v: 'auto', label: 'Auto' }, { v: 'x', label: 'X' }, { v: 'y', label: 'Y' }, { v: 'z', label: 'Z' }]} /></Row>
      <Row label="Rotate (°)"><Num label="Rotation" value={uv.rotation ?? 0} step={15} unit="°" onChange={(n) => set({ rotation: n })} /><button type="button" className="mini-toggle" style={{ flex: '0 0 44px' }} onClick={() => set({ rotation: (((uv.rotation ?? 0) + 90) % 360) })} title="Turn a quarter">+90</button></Row>
      <Row label="Stretch u / v"><Num label="Stretch u" value={su} step={0.1} min={0.1} onChange={(n) => set({ scale: [Math.max(0.1, n), sv] })} /><Num label="Stretch v" value={sv} step={0.1} min={0.1} onChange={(n) => set({ scale: [su, Math.max(0.1, n)] })} /></Row>
      <Row label="Shift u / v (m)"><Num label="Shift u" value={ou} step={0.01} onChange={(n) => set({ offset: [n, ov] })} /><Num label="Shift v" value={ov} step={0.01} onChange={(n) => set({ offset: [ou, n] })} /></Row>
      <button type="button" className="full" disabled={!parts.some((p) => p.uv)} onClick={() => setPartUV(ids, null)}>Reset direction</button>
    </Sec>
  )
}

// ---------- Import and export ----------
/** Bring in GLB / OBJ models, write GLB / USDZ files, save a measured sheet of views. */
export function ImportExportSection() {
  const [as, setAs] = useState<'reference' | 'parts'>('reference')
  const [side, setSide] = useState('1')
  const [textured, setTextured] = useState(false)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [views, setViews] = useState({ iso: true, front: true, side: true, top: true })
  const [grid, setGrid] = useState(true)
  const [sheet, setSheet] = useState<string | null>(null)
  const fail = (e: any) => { setErr(e?.message || String(e)); setMsg('') }
  const onFile = async (file: File | undefined) => {
    if (!file) return
    setBusy('import'); setErr(''); setMsg('')
    try {
      const r = await importModel(await file.arrayBuffer(), file.name, { as, longestSide: txt(side) ?? undefined })
      setMsg(`Imported ${r.parts.length} part(s) as ${as}, ${r.size_m.map((n) => Math.round(n * 1000) / 10).join(' × ')} cm`)
    } catch (e) { fail(e) } finally { setBusy('') }
  }
  const out = async (f: ExportFormat) => {
    setBusy(f); setErr(''); setMsg('')
    try { const r = await exportModel(f, textured); downloadFile(r.data, r.name, r.mime); setMsg(`Saved ${r.name}`) } catch (e) { fail(e) } finally { setBusy('') }
  }
  const takeSheet = async () => {
    setBusy('sheet'); setErr(''); setMsg('')
    try {
      const picked = (['iso', 'front', 'side', 'top'] as const).filter((v) => views[v])
      if (!picked.length) throw new Error('Pick at least one view')
      const got: { label: string; url: string }[] = []
      const failed: string[] = []
      for (const v of picked) {
        try { got.push({ label: v, url: await Promise.race([studioApi.capture(v, { grid, ortho: v !== 'iso' }), new Promise<string>((_, rej) => setTimeout(() => rej(new Error('timed out after 10 s')), 10000))]) }) } catch (e: any) { failed.push(`${v}: ${e.message}`) }
      }
      if (!got.length) throw new Error(failed.join('; '))
      setSheet(await makeSheet(got, useStudio.getState().doc.name))
      if (failed.length) setErr(`Missing: ${failed.join('; ')}`)
    } catch (e) { fail(e) } finally { setBusy('') }
  }
  return (
    <Sec id="files" title="Import & export" hint="GLB, OBJ, USDZ" defaultOpen={false} help={"Import a .glb or .obj model as a guide (a locked ghost to model against, never saved) or as editable parts. Download the model as GLB (Blender, web) or USDZ (Apple AR Quick Look). Take pictures makes one sheet of views with a measuring grid in cm."}>
      <span className="prop-group">Import</span>
      <Row label="Use as"><Seg label="Use imported model as" value={as} onChange={setAs} options={[{ v: 'reference', label: 'Guide', title: 'A locked ghost to model against; not saved or exported' }, { v: 'parts', label: 'Editable parts' }]} /></Row>
      <Row label="Longest side"><Num label="Longest side" value={txt(side) ?? 1} min={0.05} step={0.1} unit="m" onChange={(n) => setSide(String(n))} /></Row>
      <label className="small-btn file-btn">{busy === 'import' ? 'Reading…' : 'Choose .glb or .obj file'}<input type="file" accept=".glb,.obj" hidden disabled={!!busy} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = '' }} /></label>
      <span className="prop-group">Export</span>
      <label className="check"><input type="checkbox" checked={textured} onChange={(e) => setTextured(e.target.checked)} /> Include material textures</label>
      <div className="btn-grid two">
        <button type="button" disabled={!!busy} onClick={() => out('glb')} title="For Blender, Unity, web viewers">{busy === 'glb' ? 'Writing…' : 'Download GLB'}</button>
        <button type="button" disabled={!!busy} onClick={() => out('usdz')} title="For Apple Quick Look and AR">{busy === 'usdz' ? 'Writing…' : 'Download USDZ'}</button>
      </div>
      <span className="prop-group">Picture sheet</span>
      <div className="btn-grid">
        {(['iso', 'front', 'side', 'top'] as const).map((v) => <button key={v} type="button" className={`mini-toggle ${views[v] ? 'on' : ''}`} style={{ flex: 'initial' }} aria-pressed={views[v]} onClick={() => setViews({ ...views, [v]: !views[v] })}>{v === 'iso' ? '3D' : v[0].toUpperCase() + v.slice(1)}</button>)}
      </div>
      <label className="check"><input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> Measuring grid (cm)</label>
      <button type="button" className="full" disabled={!!busy} onClick={takeSheet}>{busy === 'sheet' ? 'Taking pictures…' : 'Take pictures'}</button>
      {sheet && (
        <div className="cmp-card">
          <img src={sheet} alt="Sheet of views with measuring grid" />
          <button type="button" className="small-btn" onClick={() => fetch(sheet).then((r) => r.arrayBuffer()).then((b) => downloadFile(b, `${useStudio.getState().doc.name || 'model'} sheet.jpg`, 'image/jpeg'))}>Download picture</button>
        </div>
      )}
      {msg && <p className="hint ok-text">{msg}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}


// ---------- Rim curve ----------
/** The rim of an open shell follows a 3D curve: high at the wings, a U-shaped dip at the front. */
export function RimCurveSection({ part }: { part: MPart }) {
  const [text, setText] = useState('')
  const [loop, setLoop] = useState<'highest' | 'lowest' | 'all'>('highest')
  const [reach, setReach] = useState(0.12)
  const [mode, setMode] = useState<'absolute' | 'offset'>('absolute')
  const [wing, setWing] = useState(0.06)
  const [dip, setDip] = useState(0.06)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const loops = part.mesh ? boundaryLoops(part.mesh) : []
  /** A saddle drawn from the rim itself: around the loop, higher toward the sides (x), lower at the front (+z). */
  const fill = () => {
    const m = part.mesh
    const lp = m ? boundaryLoops(m) : []
    if (!m || !lp.length) { setErr('This part has no open edge. Open a face first (Shell → Open the top face).'); return }
    const ring = lp.map((l) => ({ l, y: l.verts.reduce((s2, i) => s2 + m.v[i][1], 0) / l.verts.length })).sort((a, b) => b.y - a.y)[0]
    const pts = ring.l.verts.map((i) => m.v[i])
    const xmax = Math.max(...pts.map((p) => Math.abs(p[0])), 1e-3), zmax = Math.max(...pts.map((p) => p[2]), 1e-3)
    const take = pts.filter((_, i) => i % Math.max(1, Math.round(pts.length / 20)) === 0)
    setText(take.map((p) => {
      const side = (Math.abs(p[0]) / xmax) ** 2
      const front = p[2] > 0 ? Math.exp(-((p[0] / (0.55 * xmax)) ** 2)) * (p[2] / zmax) : 0
      return [p[0], ring.y + wing * side - dip * front, p[2]].map((n) => Math.round(n * 1000) / 1000).join(', ')
    }).join('\n'))
    setErr('')
  }
  const run = () => {
    const curve = text.split('\n').map((l) => l.split(/[,;\s]+/).filter(Boolean).map(Number)).filter((q) => q.length === 3 && q.every(Number.isFinite)) as Vec3[]
    if (curve.length < 2) { setErr('Write at least 2 points, one per line: x, y, z in meters. y is the rim height there.'); return }
    try { const r = rimCurvePart(part.id, curve, { loop, reach, mode }); setErr(''); setInfo(`Rim now from ${r.rim_low_m} to ${r.rim_high_m} m`) } catch (e: any) { setErr(e.message); setInfo('') }
  }
  return (
    <Sec id="rim" title="Rim curve" hint={loops.length ? `${loops.length} open edge${loops.length === 1 ? '' : 's'}` : 'needs an open edge'} defaultOpen={false}
      help="Shapes the open edge of a shell (the mouth of a seat) by a 3D curve. Each line is a point x, y, z in meters: x and z say where around the rim, y is how high the rim is there. The rim takes the height of the curve at its position and the shell below follows, fading out over the reach. “Fill a saddle” draws one from the rim itself: raise the wings, dip the front. Needs an open edge: open the top face with Shell first.">
      {!loops.length && <div className="empty-card"><b>No open edge yet</b><small>Open a face first: Shell → “Open the top face first”, or make the part with Loft & sweep and leave the ends open.</small></div>}
      <Row label="Wings up (m)"><Num label="Wing height" value={wing} step={0.01} unit="m" onChange={setWing} /></Row>
      <Row label="Front dip (m)"><Num label="Front dip" value={dip} step={0.01} unit="m" onChange={setDip} /></Row>
      <button type="button" className="full" disabled={!loops.length} onClick={fill}>Fill a saddle from the rim</button>
      <textarea className="pts" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={'x, y, z per line\n-0.3, 0.55, 0\n0, 0.42, 0.3\n0.3, 0.55, 0'} aria-label="Rim curve points" spellCheck={false} />
      <Row label="Rim"><Seg label="Which rim" value={loop} onChange={setLoop} options={[{ v: 'highest', label: 'Top' }, { v: 'lowest', label: 'Bottom' }, { v: 'all', label: 'All' }]} /></Row>
      <Row label="Heights are"><Seg label="Height mode" value={mode} onChange={setMode} options={[{ v: 'absolute', label: 'The rim height' }, { v: 'offset', label: 'Added to it' }]} /></Row>
      <Row label="Shell follows"><Num label="Follow distance" value={reach} min={0} step={0.02} unit="m" onChange={setReach} /></Row>
      <button type="button" className="full primary" disabled={!loops.length} onClick={run}>Shape the rim</button>
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}

// ---------- Loft sections of the selected part ----------
/** Each section of a lofted part, editable: height, front-back shift, lean, size. */
export function LoftEditSection({ part }: { part: MPart }) {
  const def = part.loft
  const [ramp, setRamp] = useState(-8)
  const [top, setTop] = useState(0.9)
  const [err, setErr] = useState('')
  if (!def) return null
  const guard = (fn: () => void) => { try { fn(); setErr('') } catch (e: any) { setErr(e.message) } }
  const n = def.sections.length
  const num = (v: string, d: number) => { const x = parseFloat(v.replace(',', '.')); return Number.isFinite(x) ? x : d }
  return (
    <Sec id="loftedit" title="Loft sections" hint={`${n} sections${def.opts.open ? ', open band' : ''}`} defaultOpen
      help="This part was made by lofting. Change a section at its own height: Height moves it up or down, Back/front shifts it, Lean tilts it (negative leans the top back), Size scales it. A back that curls inward: shift the top sections forward a little and lean them. Editing the mesh with other tools (bevel, subdivide…) ends this: the sections are then no longer editable.">
      <div className="grid-table lofts" role="table" aria-label="Sections of this loft">
        <div className="gt-head" role="row"><span>#</span><span>Height</span><span>Forward</span><span>Lean °</span><span>Size</span></div>
        {def.sections.map((s, i) => {
          const pos = s.position ?? [0, 0, 0]
          const sc = Array.isArray(s.scale) ? s.scale[0] : s.scale ?? 1
          return (
            <div className="gt-row" role="row" key={i}>
              <b className="gt-idx">{i}</b>
              <input type="text" inputMode="decimal" aria-label={`Section ${i} height`} defaultValue={pos[1]} key={`y${i}${pos[1]}`} onBlur={(e) => guard(() => { editLoftSections(part.id, i, { position: [pos[0], num(e.target.value, pos[1]), pos[2]] }) })} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
              <input type="text" inputMode="decimal" aria-label={`Section ${i} shift forward (negative: back)`} defaultValue={pos[2]} key={`z${i}${pos[2]}`} onBlur={(e) => guard(() => { editLoftSections(part.id, i, { position: [pos[0], pos[1], num(e.target.value, pos[2])] }) })} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
              <input type="text" inputMode="decimal" aria-label={`Section ${i} lean`} defaultValue={s.tilt ?? 0} key={`t${i}${s.tilt ?? 0}`} onBlur={(e) => guard(() => { editLoftSections(part.id, i, { tilt: num(e.target.value, s.tilt ?? 0) }) })} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
              <input type="text" inputMode="decimal" aria-label={`Section ${i} size`} defaultValue={sc} key={`s${i}${sc}`} onBlur={(e) => guard(() => { editLoftSections(part.id, i, { scale: Math.max(0.05, num(e.target.value, sc)) }) })} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
            </div>
          )
        })}
      </div>
      <span className="prop-group">Over several sections</span>
      <Row label="Lean more by (°)" help="Adds lean to the sections, none at the lowest and the full amount at the top, so the back leans more and more."><Num label="Lean per top section" value={ramp} step={2} unit="°" onChange={setRamp} /><button type="button" className="small-btn" onClick={() => guard(() => { editLoftSections(part.id, 'all', { add: { tilt: ramp } }, true) })}>Apply</button></Row>
      <Row label="Top size ×" help="Scales the sections, none at the lowest and this factor at the top: below 1 narrows the top (the back closes in on the sitter), above 1 opens it."><Num label="Top size factor" value={top} step={0.05} min={0.2} onChange={setTop} /><button type="button" className="small-btn" onClick={() => guard(() => { editLoftSections(part.id, 'all', { add: { scale: top } }, true) })}>Apply</button></Row>
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}
