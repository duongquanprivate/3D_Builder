/**
 * Upholstery detail tools of the Look tab: a material for the inner and outer skin of a shell (and any set of faces),
 * stitched seams and piping. Each button calls the same function as the agent tool of the same name.
 */
import { useState } from 'react'
import { Num, Row, Sec, Seg } from './ModelTools'
import { Sphere } from './MaterialEditor'
import { addSlot, convertToMesh, selectOnPart, useStudio, type MPart } from '../modelStudio'
import { pipingPart, seamPart } from '../modelTrim'
import { boundaryLoops } from '../modelMesh'
import { assignFaces, assignSide, clearZones, detectSides, zoneInfo } from '../modelZones'
import { faceSlotNames, facesBySide, facesBySlot, hasSides, type SideName } from '../modelFaces'
const NEW = '__new'
const SIDES: { id: SideName; label: string; help: string }[] = [
  { id: 'inner', label: 'Inside', help: 'The skin that faces the hollow: the seat of an armchair shell, the inside of a bowl.' },
  { id: 'outer', label: 'Outside', help: 'The skin you see from outside.' },
  { id: 'rim', label: 'Edge', help: 'The thin wall around the opening.' },
]
/** The slot all faces of a side use, '' when the side has none, 'mixed' when they differ. */
function sideSlot(p: MPart, side: SideName): string {
  const m = p.mesh
  if (!m) return ''
  const faces = facesBySide(m, side)
  if (!faces.length) return ''
  const names = faceSlotNames(m, p.material)
  const set = new Set(faces.map((f) => names[f]))
  return set.size === 1 ? [...set][0] : 'mixed'
}
/** Material of the inner and outer skin of a shell, and of any selected faces. */
export function ZonesSection({ part }: { part: MPart }) {
  const materials = useStudio((s) => s.doc.materials)
  const selFaces = useStudio((s) => s.selFaces)
  const mode = useStudio((s) => s.mode)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const m = part.mesh
  const slots = Object.keys(materials)
  const zi = zoneInfo(part)
  const faces = mode === 'face' ? selFaces : []
  const run = (fn: () => { faces: number; slot: string }, what: string) => {
    try {
      const r = fn()
      setErr(''); setInfo(`${r.faces} face${r.faces === 1 ? '' : 's'}${what ? ` ${what}` : ''}: ${r.slot}`)
    } catch (e: any) { setErr(e.message); setInfo('') }
  }
  const pick = (v: string, go: (slot: string) => void) => {
    if (v === NEW) { const n = addSlot('Material'); useStudio.setState({ matEdit: n }); go(n); return }
    go(v)
  }
  const sideSelect = (side: SideName, label: string, help: string) => {
    const n = m ? facesBySide(m, side).length : 0
    if (!n) return null
    const cur = sideSlot(part, side)
    return (
      <Row key={side} label={label} help={help}>
        <select className="grow" value={cur === 'mixed' ? '' : cur} aria-label={`${label} material`} onChange={(e) => pick(e.target.value, (slot) => run(() => assignSide(part.id, side, slot), `of the ${label.toLowerCase()} skin`))}>
          {cur === 'mixed' && <option value="">Mixed</option>}
          {slots.map((k) => <option key={k} value={k}>{k}</option>)}
          <option value={NEW}>+ New material…</option>
        </select>
        <button type="button" className="linkbtn small plain-link" onClick={() => { try { const r = selectOnPart(part.id, { by: 'side', side }); setErr(''); setInfo(`${r.count} ${label.toLowerCase()} faces selected`) } catch (e: any) { setErr(e.message) } }} title={`Select the ${label.toLowerCase()} faces`}>Select</button>
      </Row>
    )
  }
  return (
    <Sec id="zones" title="Material by side" hint={zi.zones.length ? `${zi.zones.length} zones` : undefined} defaultOpen
      help="Give the inside and the outside of a shell different materials: velvet inside, leather outside. Make the shell first (Shape > Shell); its two skins then show here. For any other faces, select them in Points & faces and give them a material below.">
      {!m && (
        <>
          <p className="muted small">Material zones need an editable mesh.</p>
          <button type="button" className="full" onClick={() => convertToMesh(part.id)}>Make editable mesh</button>
        </>
      )}
      {m && !hasSides(m) && (
        <>
          <p className="muted small">No inside and outside yet. Make a shell (Shape &gt; Shell), or look for them if this part is already hollow.</p>
          <button type="button" className="small-btn" title="For an imported or hand-built hollow: finds the two skins by looking across the wall" onClick={() => { try { const r = detectSides(part.id); setErr(''); setInfo(`Found ${r.outer} outer and ${r.inner} inner faces`) } catch (e: any) { setErr(e.message); setInfo('') } }}>Find inside and outside</button>
        </>
      )}
      {m && SIDES.map((s) => sideSelect(s.id, s.label, s.help))}
      {m && (
        <>
          <Row label={faces.length ? `${faces.length} selected` : 'Selected faces'} help="Select faces in Points & faces (Faces mode), or with Select > Faces, then give them a material.">
            <select className="grow" value="" disabled={!faces.length} aria-label="Material for the selected faces" onChange={(e) => e.target.value && pick(e.target.value, (slot) => run(() => assignFaces(part.id, faces, slot), 'selected'))}>
              <option value="">{faces.length ? 'Give them…' : 'Select faces first'}</option>
              {slots.map((k) => <option key={k} value={k}>{k}</option>)}
              <option value={NEW}>+ New material…</option>
            </select>
          </Row>
          {zi.zones.length > 0 && (
            <ul className="zone-list" aria-label="Material zones">
              {zi.zones.map((z) => (
                <li key={z.slot}>
                  {materials[z.slot] && <Sphere style={materials[z.slot]} size={18} />}
                  <span className="grow ellipsis">{z.slot}{z.slot === part.material ? ' (part)' : ''}</span>
                  <span className="muted small">{z.faces}</span>
                  <button type="button" className="linkbtn small plain-link" onClick={() => { try { const r = selectOnPart(part.id, { by: 'slot', slot: z.slot }); setErr(''); setInfo(`${r.count} faces of ${z.slot} selected`) } catch (e: any) { setErr(e.message) } }}>Select</button>
                  {z.slot !== part.material && <button type="button" className="linkbtn small plain-link" onClick={() => { clearZones(part.id, z.slot); setInfo(`${z.slot} faces use ${part.material} again`) }}>Reset</button>}
                </li>
              ))}
            </ul>
          )}
          {zi.zones.length > 0 && <button type="button" className="small-btn" onClick={() => { clearZones(part.id); setInfo(`The whole part uses ${part.material} again`) }}>One material for the whole part</button>}
        </>
      )}
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}

type SideChoice = 'any' | 'outer' | 'inner'
/** What the next line would follow: the faces being picked, or the stored selection of this part. */
function useLineSource(part: MPart) {
  const mode = useStudio((s) => s.mode)
  const selFaces = useStudio((s) => s.selFaces)
  const cur = useStudio((s) => s.selCurrent)
  const rec = useStudio((s) => (s.selCurrent ? s.selections[s.selCurrent] : undefined))
  if (mode === 'face' && selFaces.length) return { selection: undefined as string | undefined, text: `${selFaces.length} selected face${selFaces.length === 1 ? '' : 's'}: the line follows their border` }
  if (rec && rec.part === part.id && rec.kind !== 'vertex' && rec.items.length) return { selection: cur ?? undefined, text: `${rec.items.length} ${rec.kind === 'face' ? 'face' : 'edge'}${rec.items.length === 1 ? '' : 's'} selected (${cur})${rec.kind === 'face' ? ': the line follows their border' : ''}` }
  return { selection: undefined, text: '' }
}
/** A small stitched groove along the border of some faces or along chosen edges. */
export function SeamSection({ part }: { part: MPart }) {
  const src = useLineSource(part)
  const [width, setWidth] = useState(8)
  const [depth, setDepth] = useState(3)
  const [side, setSide] = useState<SideChoice>('any')
  const [thread, setThread] = useState(true)
  const [from, setFrom] = useState<'selection' | 'plane'>('selection')
  const [axis, setAxis] = useState<'x' | 'y' | 'z'>('x')
  const [at, setAt] = useState(0)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const sides = !!part.mesh && hasSides(part.mesh)
  const run = () => {
    try {
      if (from === 'selection' && !src.text) throw new Error('Select the faces of one side of the seam first (Shape > Select > Faces, or click faces in Points & faces), or select edges.')
      const point: [number, number, number] = [0, 0, 0], normal: [number, number, number] = [0, 0, 0]
      const k = { x: 0, y: 1, z: 2 }[axis]
      point[k] = at / 100; normal[k] = 1
      const r = seamPart(part.id, { ...(from === 'plane' ? { cutPlane: { point, normal } } : { selection: src.selection ?? undefined }), width: width / 1000, depth: depth / 1000, side: side === 'any' ? undefined : side, slot: thread ? 'Thread' : undefined })
      setErr(''); setInfo(`Seam added along ${r.lines} line${r.lines === 1 ? '' : 's'} (${r.pressed_points} points pressed in)`)
    } catch (e: any) { setErr(e.message); setInfo('') }
  }
  return (
    <Sec id="seam" title="Seam" hint="stitched groove" defaultOpen={false}
      help="Presses a small groove along a line: the curved join between a wing and the body. Select the faces on one side of the join (for example the wing); the seam follows their border. Or select edges. Width 6 to 10 mm and depth 2 to 4 mm look like a real seam. The surface gets finer along the line only.">
      <Row label="Along"><Seg label="Seam source" value={from} onChange={setFrom} options={[{ v: 'selection', label: 'Selection' }, { v: 'plane', label: 'Cut plane' }]} /></Row>
      {from === 'selection' ? (
        <p className={`muted small ${src.text ? 'ok-text' : ''}`}>{src.text || 'Select faces or edges first (Shape > Select).'}</p>
      ) : (
        <>
          <Row label="Plane"><Seg label="Plane axis" value={axis} onChange={setAxis} options={[{ v: 'x', label: 'X' }, { v: 'y', label: 'Y' }, { v: 'z', label: 'Z' }]} /></Row>
          <Row label="Position" help="Where the plane cuts the part, in cm from its middle. The seam runs along that cut."><Num label="Plane position (cm)" value={at} step={1} unit="cm" onChange={setAt} /></Row>
        </>
      )}
      <Row label="Width"><Num label="Seam width (mm)" value={width} step={1} min={1} max={40} unit="mm" onChange={setWidth} /></Row>
      <Row label="Depth"><Num label="Seam depth (mm)" value={depth} step={0.5} min={0.5} max={20} unit="mm" onChange={setDepth} /></Row>
      {sides && <Row label="Skin"><Seg label="Skin" value={side} onChange={setSide} options={[{ v: 'any', label: 'Both' }, { v: 'outer', label: 'Outside' }, { v: 'inner', label: 'Inside' }]} /></Row>}
      <label className="check"><input type="checkbox" checked={thread} onChange={(e) => setThread(e.target.checked)} /> Darker thread in the groove</label>
      <button type="button" className="full" onClick={run}>Add seam</button>
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}
/** A thin cord along the border of faces, chosen edges, or the rim of a shell. */
export function PipingSection({ part }: { part: MPart }) {
  const src = useLineSource(part)
  const [from, setFrom] = useState<'selection' | 'rim'>('rim')
  const [rim, setRim] = useState<'outer' | 'inner' | 'middle'>('outer')
  const [radius, setRadius] = useState(4)
  const [offset, setOffset] = useState(0)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const m = part.mesh
  const hasRim = !!m && (hasSides(m) || boundaryLoops(m).length > 0)
  const mode = from === 'rim' && hasRim ? 'rim' : 'selection'
  const run = () => {
    try {
      const r = mode === 'rim' ? pipingPart(part.id, { rim, radius: radius / 1000, offset: offset / 1000 }) : pipingPart(part.id, { selection: src.selection, radius: radius / 1000, offset: offset / 1000 })
      useStudio.setState({ selected: [r.id], mode: 'object', selVerts: [], selFaces: [] })
      setErr(''); setInfo(`Piping added: ${r.length_m} m along ${r.lines} line${r.lines === 1 ? '' : 's'}`)
    } catch (e: any) { setErr(e.message); setInfo('') }
  }
  return (
    <Sec id="piping" title="Piping" hint="cord along an edge" defaultOpen={false}
      help="Lays a thin cord (piping) along an edge as a new part, in the same material unless you change it. Rim: around the opening of a shell or bowl. Selection: along the border of the faces you selected, for example the top of a cushion. A radius of 4 mm makes a cord 8 mm thick; push it out by half the radius to sit on top of the edge.">
      {hasRim && <Row label="Along"><Seg label="Source" value={mode} onChange={setFrom} options={[{ v: 'rim', label: 'Rim' }, { v: 'selection', label: 'Selection' }]} /></Row>}
      {mode === 'rim' ? (
        <Row label="Rim line"><Seg label="Rim line" value={rim} onChange={setRim} options={[{ v: 'outer', label: 'Outer' }, { v: 'middle', label: 'Middle' }, { v: 'inner', label: 'Inner' }]} /></Row>
      ) : (
        <p className={`muted small ${src.text ? 'ok-text' : ''}`}>{src.text || 'Select faces or edges first (Shape > Select).'}</p>
      )}
      <Row label="Radius"><Num label="Cord radius (mm)" value={radius} step={0.5} min={0.5} max={30} unit="mm" onChange={setRadius} /></Row>
      <Row label="Out of surface" help="0 centers the cord on the edge. Half the radius sits it on top."><Num label="Offset (mm)" value={offset} step={0.5} min={-20} max={40} unit="mm" onChange={setOffset} /></Row>
      <button type="button" className="full" disabled={mode === 'selection' && !src.text} onClick={run}>Add piping</button>
      {info && <p className="hint ok-text">{info}</p>}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}
