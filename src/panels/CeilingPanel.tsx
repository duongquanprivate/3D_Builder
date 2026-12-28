import { useEffect, useRef, useState } from 'react'
import { useStore, type RoofView } from '../store'
import { ColorField, Help } from './ui'
import { Callout, CeilingSection, PickCard, RoofPicture, StepTitle, Stepper, ceilingName, fmtM, presetOf } from './CeilingParts'
import { downlightGrid } from '../lighting'
import { ceilingQuantities } from '../roofGeo'
import {
  CEILING_PRESETS, MAX_CEILING_LEVELS, MIN_CLEAR_HEIGHT, ROOF_COLORS, ROOF_DEFAULT, ROOF_MATERIALS, ROOF_TYPES, WHOLE_SCENE, ceilingRect, newId, sanitizeScene,
  type Ceiling, type CeilingLevel, type Roof, type RoofMaterial, type RoofType, type SceneData,
} from '../../shared/schema'
import { roofArea, roofBaseY, roofRect, roofShape } from '../../shared/roof'
const CEILING_STYLE_TEXT: Record<string, string> = {
  flat: 'One flat level.',
  perimeter: 'A lower band around the edge, higher in the middle. Hides a light line.',
  center: 'A lower panel in the middle, for example over a dining table.',
  two_step: 'Three levels stepping up to the center.',
}
const CEILING_COLORS = [{ hex: '#f4f2ee', name: 'White' }, { hex: '#efe6d6', name: 'Warm white' }, { hex: '#e8dcc4', name: 'Cream' }, { hex: '#d9dadc', name: 'Light grey' }]
const COVE_LIGHT = [{ k: 2700, name: 'Warm' }, { k: 3000, name: 'Soft' }, { k: 4000, name: 'Neutral' }]
const ROOF_TEXT: Record<RoofType, { label: string; vi: string; desc: string }> = {
  gable: { label: 'Gable', vi: 'Mái 2 dốc', desc: 'Two slopes meeting at a ridge.' },
  hip: { label: 'Hip', vi: 'Mái 4 dốc', desc: 'Four slopes, rain runs off every side.' },
  shed: { label: 'Shed', vi: 'Mái 1 dốc', desc: 'One slope.' },
  flat: { label: 'Flat', vi: 'Mái bằng', desc: 'Level slab, optional low wall around it.' },
}
const MATERIAL_TEXT: Record<RoofMaterial, { label: string; vi: string }> = {
  tile: { label: 'Tile', vi: 'Ngói' }, metal: { label: 'Metal sheet', vi: 'Tôn' }, concrete: { label: 'Concrete', vi: 'BTCT' }, shingle: { label: 'Shingle', vi: 'Ngói bitum' },
}
/** The text of a ? tooltip that explains a set of choices. */
const list = (items: [string, string][]) => <ul>{items.map(([a, b]) => <li key={a}><b>{a}</b> {b}</li>)}</ul>
const SLOPES = [{ deg: 15, name: 'Gentle' }, { deg: 30, name: 'Standard' }, { deg: 40, name: 'Steep' }]
const OVERHANGS = [{ m: 0, name: 'None' }, { m: 0.3, name: 'Small' }, { m: 0.6, name: 'Standard' }, { m: 1, name: 'Wide' }]
/** Ceiling and roof editor. Each part reads as: pick, choose a style, adjust, see the result. */
export function CeilingPanel() {
  const mode = useStore((s) => s.ceilingMode)
  const setMode = useStore((s) => s.setCeilingMode)
  return (
    <div className="build-panel ceil">
      <div className="seg" role="tablist" aria-label="Ceiling or roof">
        <button role="tab" aria-selected={mode === 'ceiling'} className={mode === 'ceiling' ? 'on' : ''} onClick={() => setMode('ceiling')}>Ceiling <span className="muted small">trần</span></button>
        <button role="tab" aria-selected={mode === 'roof'} className={mode === 'roof' ? 'on' : ''} onClick={() => setMode('roof')}>Roof <span className="muted small">mái</span></button>
      </div>
      {mode === 'ceiling' ? <CeilingTab /> : <RoofTab />}
    </div>
  )
}
/** Applies an edit to a list and lets sanitizeScene clamp it (heights, insets, one ceiling per room). */
const useSceneEdit = () => {
  const updateScene = useStore((s) => s.updateScene)
  return {
    ceilings: (fn: (list: Ceiling[]) => Ceiling[], key?: string) => updateScene((s: SceneData) => sanitizeScene({ ...s, ceilings: fn(s.ceilings ?? []) }, s), key),
    roofs: (fn: (list: Roof[]) => Roof[], key?: string) => updateScene((s: SceneData) => sanitizeScene({ ...s, roofs: fn(s.roofs ?? []) }, s), key),
  }
}
function CeilingTab() {
  const scene = useStore((s) => s.scene)
  const sel0 = useStore((s) => s.ceilingSel)
  const setSel = useStore((s) => s.setCeilingSel)
  const setCamera = useStore((s) => s.setCamera)
  const setTab = useStore((s) => s.setLeftTab)
  const updateScene = useStore((s) => s.updateScene)
  const edit = useSceneEdit()
  const [msg, setMsg] = useState('')
  const [copyOpen, setCopyOpen] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const H = scene.room.height
  const rooms = scene.zones?.length ? scene.zones.map((z) => ({ id: z.id, name: z.name })) : [{ id: WHOLE_SCENE, name: 'Whole space' }]
  const sel = rooms.some((r) => r.id === sel0) ? sel0! : rooms[0].id
  useEffect(() => { if (sel !== sel0) setSel(sel) }, [sel, sel0, setSel])
  useEffect(() => { setMsg(''); setCopyOpen(false); setPicked(new Set()) }, [sel])
  const roomName = rooms.find((r) => r.id === sel)!.name
  const rows: RoomRow[] = rooms.map((r) => {
    const z = scene.zones?.find((x) => x.id === r.id)
    return { id: r.id, name: r.name, area: z ? z.width * z.depth : scene.room.width * scene.room.depth, ceiling: scene.ceilings?.find((x) => x.zoneId === r.id) }
  })
  const c = scene.ceilings?.find((x) => x.zoneId === sel)
  const rect = ceilingRect(scene, sel)
  const maxInset = Math.max(0.1, Math.min(rect.w, rect.d) / 2 - 0.2)
  const patch = (p: Partial<Ceiling>, key?: string) => c && edit.ceilings((l) => l.map((x) => (x.id === c.id ? { ...x, ...p } : x)), key)
  const pickRoom = (id: string) => {
    setSel(id)
    if (id !== WHOLE_SCENE) setCamera({ view: 'zone', zone: id, elevation: 80 })
  }
  const pickStyle = (id: string) => {
    const p = CEILING_PRESETS.find((x) => x.id === id)!
    if (c) patch({ levels: p.levels, ...(p.cove ? { cove: true, coveKelvin: c.coveKelvin ?? 3000 } : {}) })
    else edit.ceilings((l) => [...l, { id: newId('c'), zoneId: sel, color: '#f4f2ee', levels: p.levels, ...(p.cove ? { cove: true, coveKelvin: 3000 } : {}) }])
  }
  const setLevel = (i: number, p: Partial<CeilingLevel>, key: string) => c && patch({ levels: c.levels.map((l, j) => (j === i ? { ...l, ...p } : l)) }, key)
  const levelName = (i: number, n: number) => (n === 1 ? 'Whole ceiling' : i === 0 ? 'Outer edge' : i === n - 1 ? 'Center' : `Step ${i + 1}`)
  const q = c ? ceilingQuantities(c, scene) : null
  const addLights = () => {
    let n = 0
    updateScene((s) => {
      const r = downlightGrid(s, s.zones?.find((z) => z.id === sel))
      n = r.added.length
      return { ...s, items: [...s.items.filter((i) => !r.removed.includes(i.id)), ...r.added] }
    })
    setMsg(`Placed ${n} downlights.`)
  }
  const standInside = () => setCamera({ view: 'pose', position: [rect.cx + rect.w * 0.38, 1.5, rect.cz + rect.d * 0.38], target: [rect.cx - rect.w * 0.3, 1.45, rect.cz - rect.d * 0.3] })
  return (
    <>
      {!scene.zones?.length && (
        <Callout action={<button className="small-btn" onClick={() => setTab('build')}>Open Build</button>}>
          No rooms yet: one ceiling for the whole space.
        </Callout>
      )}
      <StepTitle n={1} title="Room" vi="Chọn phòng" help="Pick the room to edit. You can also click a room name in the 3D view. To give each room its own ceiling, draw rooms in Build with Floor area." />
      {scene.zones?.length ? (
        <RoomPicker rows={rows} sel={sel} onPick={pickRoom} />
      ) : (
        <span className="ceil-hint">Whole space</span>
      )}
      <StepTitle n={2} title="Style" vi="Chọn kiểu trần" help={list(CEILING_PRESETS.map((p) => [p.label, CEILING_STYLE_TEXT[p.id]]))} right={c && !presetOf(c.levels) ? <span className="sel-badge" title="You changed the numbers, so this no longer matches a ready-made style">Custom</span> : undefined} />
      <div className="ceil-grid">
        <PickCard on={!c} onClick={() => c && edit.ceilings((l) => l.filter((x) => x.id !== c.id))} title="None" vi="Không trần" picture={<span className="ceil-none">—</span>} />
        {CEILING_PRESETS.map((p) => (
          <PickCard key={p.id} on={!!c && presetOf(c.levels) === p.id} onClick={() => pickStyle(p.id)} title={p.label} vi={p.vi} desc={CEILING_STYLE_TEXT[p.id]}
            picture={<CeilingSection mini H={H} width={rect.w} levels={p.levels.map((l) => ({ ...l, inset: Math.min(l.inset, maxInset) }))} cove={p.cove} />} />
        ))}
      </div>
      {c && q && (
        <>
          <div className="ceil-figure">
            <CeilingSection H={H} width={rect.w} levels={c.levels} color={c.color} cove={c.cove} kelvin={c.coveKelvin} />
            <span className="ceil-caption">Side cut · {rect.w.toFixed(1)} m wide</span>
          </div>
          <div className="row">
            <button className="small-btn grow" onClick={() => (sel === WHOLE_SCENE ? setCamera('plan') : setCamera({ view: 'zone', zone: sel, elevation: 82 }))} title="Look straight down at the ceiling plan, with the height of every level written on it">Ceiling plan</button>
            <button className="small-btn grow" onClick={standInside} title="Stand inside the room and look across it">Stand inside</button>
          </div>
          <StepTitle n={3} title="Heights" vi="Cao độ trần" help={`Height is measured from the floor to the underside of the ceiling. A lower number hangs lower. The lowest allowed is ${fmtM(MIN_CLEAR_HEIGHT)}. The drawing above is a side cut through the room.`} />
          {c.levels.map((l, i) => (
            <div key={i} className="ceil-level">
              <div className="ceil-level-head">
                <b>{levelName(i, c.levels.length)}</b>
                {i > 0 && <button type="button" className="linkbtn small plain-link" onClick={() => patch({ levels: c.levels.filter((_, j) => j !== i) })}>Remove step</button>}
              </div>
              <div className="ceil-two">
                <Stepper label="Height" unit="m" digits={2} step={0.05} min={MIN_CLEAR_HEIGHT} max={H - 0.02} value={H - l.drop} onChange={(h) => setLevel(i, { drop: H - h }, `ceil-h:${c.id}:${i}`)} />
                {i > 0 && (
                  <Stepper label="Starts from wall" unit="cm" scale={100} step={5} min={c.levels[i - 1].inset + 0.05} max={maxInset} value={l.inset} onChange={(v) => setLevel(i, { inset: v }, `ceil-in:${c.id}:${i}`)} help="Distance from the wall to where this step begins." />
                )}
              </div>
            </div>
          ))}
          {c.levels.length < MAX_CEILING_LEVELS && (
            <button className="small-btn" onClick={() => { const last = c.levels[c.levels.length - 1]; patch({ levels: [...c.levels, { inset: Math.min(maxInset, last.inset + 0.4), drop: Math.max(0.05, last.drop - 0.1) }] }) }}>+ Add a step</button>
          )}
          <StepTitle n={4} title="Look" vi="Màu và đèn hắt" />
          <div className="ceil-swatches" role="radiogroup" aria-label="Ceiling color">
            {CEILING_COLORS.map((x) => (
              <button key={x.hex} role="radio" aria-checked={c.color === x.hex} className={`ceil-swatch ${c.color === x.hex ? 'on' : ''}`} onClick={() => patch({ color: x.hex })} title={x.name}>
                <span style={{ background: x.hex }} /><em>{x.name}</em>
              </button>
            ))}
            <ColorField value={c.color} label="Custom ceiling color" onChange={(hex) => patch({ color: hex }, `ceil-c:${c.id}`)} />
          </div>
          <label className={`check ${c.levels.length < 2 ? 'off' : ''}`}>
            <input type="checkbox" disabled={c.levels.length < 2} checked={!!c.cove} onChange={(e) => patch(e.target.checked ? { cove: true, coveKelvin: c.coveKelvin ?? 3000 } : { cove: undefined })} />
            Hidden LED light line (đèn hắt)
            <Help side="right" text="The light hides in the step, so it needs at least two levels." />
          </label>
          {c.cove && (
            <div className="chip-row" role="radiogroup" aria-label="Light color">
              {COVE_LIGHT.map((x) => <button key={x.k} role="radio" aria-checked={(c.coveKelvin ?? 3000) === x.k} className={`fchip ${(c.coveKelvin ?? 3000) === x.k ? 'on' : ''}`} onClick={() => patch({ coveKelvin: x.k })}>{x.name} {x.k}K</button>)}
            </div>
          )}
          <div className="ceil-facts" aria-label="Quantities">
            <div><b>{q.boardArea} m²</b><span>gypsum board, approx.</span></div>
            {c.cove && <div><b>{q.coveLength} m</b><span>LED strip, approx.</span></div>}
            <div><b>{c.levels.length}</b><span>{c.levels.length === 1 ? 'level' : 'levels'}</span></div>
          </div>
          <div className="ceil-next">
            <span className="sel-title">Next</span>
            <button className="ceil-action" onClick={addLights}><b>Add downlights</b><span>Recessed grid, on the right level</span></button>
            {rooms.length > 1 && (
              <>
                <button className="ceil-action" aria-expanded={copyOpen} onClick={() => setCopyOpen((v) => !v)}>
                  <b>Copy to other rooms…</b><span>Same style, heights and color</span>
                </button>
                {copyOpen && (
                  <div className="ceil-copy">
                    <div className="row">
                      <button className="small-btn" onClick={() => setPicked(new Set(rows.filter((r) => r.id !== sel && !r.ceiling).map((r) => r.id)))}>Without ceiling</button>
                      <button className="small-btn" onClick={() => setPicked(new Set(rows.filter((r) => r.id !== sel).map((r) => r.id)))}>All</button>
                      <button className="small-btn" onClick={() => setPicked(new Set())}>None</button>
                    </div>
                    <div className="ceil-copy-list">
                      {rows.filter((r) => r.id !== sel).map((r) => (
                        <label key={r.id} className="check">
                          <input type="checkbox" checked={picked.has(r.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n })} />
                          <span className="grow">{r.name}</span><span className="muted small">{r.ceiling ? ceilingName(r.ceiling) : 'none yet'}</span>
                        </label>
                      ))}
                    </div>
                    {rows.some((r) => picked.has(r.id) && r.ceiling) && <span className="ceil-note">{rows.filter((r) => picked.has(r.id) && r.ceiling).length} will be replaced.</span>}
                    <button className="primary" disabled={!picked.size} onClick={() => {
                      const n = picked.size
                      edit.ceilings((l) => [...l.filter((x) => !picked.has(x.zoneId)), ...[...picked].map((zoneId) => ({ ...c, id: newId('c'), zoneId }))])
                      setPicked(new Set()); setCopyOpen(false); setMsg(`Copied to ${n} ${n === 1 ? 'room' : 'rooms'}.`)
                    }}>Copy to {picked.size} {picked.size === 1 ? 'room' : 'rooms'}</button>
                  </div>
                )}
              </>
            )}
          </div>
          {msg && <Callout tone="ok">{msg}</Callout>}
        </>
      )}
      {!c && <p className="hint">Pick a style to add a ceiling.</p>}
    </>
  )
}
interface RoomRow { id: string; name: string; area: number; ceiling?: Ceiling }
const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase()
const area = (m2: number) => `${m2.toFixed(1)} m²`
/**
 * One room at a time: previous and next arrows, a searchable list, and a count of how many rooms are done.
 * Scales to any number of rooms; clicking a room name in the 3D view works too.
 */
function RoomPicker({ rows, sel, onPick }: { rows: RoomRow[]; sel: string; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc) }
  }, [open])
  const n = rows.length
  const i = Math.max(0, rows.findIndex((r) => r.id === sel))
  const cur = rows[i]
  const list = rows.filter((r) => fold(r.name).includes(fold(q.trim())))
  const done = rows.filter((r) => r.ceiling).length
  const nextTodo = () => { for (let k = 1; k <= n; k++) { const r = rows[(i + k) % n]; if (!r.ceiling) return r } return undefined }
  const go = (r?: RoomRow) => { if (r) onPick(r.id) }
  return (
    <div className="ceil-picker" ref={ref}>
      <div className="ceil-picker-bar">
        <button type="button" aria-label="Previous room" disabled={n < 2} onClick={() => go(rows[(i - 1 + n) % n])}>‹</button>
        <button type="button" className="ceil-picker-main" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className="grow"><b>{cur.name}</b><em>{area(cur.area)} · {cur.ceiling ? ceilingName(cur.ceiling) : 'no ceiling yet'}</em></span>
          <span aria-hidden>▾</span>
        </button>
        <button type="button" aria-label="Next room" disabled={n < 2} onClick={() => go(rows[(i + 1) % n])}>›</button>
      </div>
      {open && (
        <div className="ceil-pop" role="listbox" aria-label="Rooms">
          {n > 6 && <input type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search rooms" aria-label="Search rooms" />}
          <div className="ceil-pop-list">
            {list.map((r) => (
              <button key={r.id} type="button" role="option" aria-selected={r.id === sel} className={r.id === sel ? 'on' : ''} onClick={() => { onPick(r.id); setOpen(false); setQ('') }}>
                <span className={`ceil-state ${r.ceiling ? 'on' : ''}`} aria-hidden />
                <span className="grow">{r.name}</span>
                <span className="muted small">{r.ceiling ? ceilingName(r.ceiling) : area(r.area)}</span>
              </button>
            ))}
            {!list.length && <span className="ceil-hint">No room matches “{q}”.</span>}
          </div>
        </div>
      )}
      <div className="ceil-progress" aria-label={`${done} of ${n} rooms have a ceiling`}>
        <span className="ceil-bar"><span style={{ width: `${(done / n) * 100}%` }} /></span>
        <span className="ceil-hint">{done} of {n} rooms have a ceiling</span>
        {done < n && <button type="button" className="linkbtn small plain-link" onClick={() => go(nextTodo())}>Next without ceiling →</button>}
      </div>
    </div>
  )
}
const VIEWS: { id: RoofView; label: string; text: string }[] = [
  { id: 'auto', label: 'Auto', text: 'Shown while you edit the roof and in photoreal renders, so it never hides your rooms.' },
  { id: 'show', label: 'Show', text: 'Always on. From above it hides the rooms.' },
  { id: 'hide', label: 'Hide', text: 'Never drawn.' },
]
function RoofTab() {
  const scene = useStore((s) => s.scene)
  const view = useStore((s) => s.roofView)
  const setView = useStore((s) => s.setRoofView)
  const setCamera = useStore((s) => s.setCamera)
  const edit = useSceneEdit()
  const roofs = scene.roofs ?? []
  const [selId, setSelId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const r = roofs.find((x) => x.id === selId) ?? roofs[0]
  useEffect(() => { if (r && r.id !== selId) setSelId(r.id) }, [r, selId])
  const add = (type: RoofType) => {
    const id = newId('rf')
    edit.roofs((l) => [...l, { ...ROOF_DEFAULT, id, type, ...typeDefaults(type, ROOF_DEFAULT.pitch, ROOF_DEFAULT.overhang) }])
    setSelId(id)
    setAdding(false)
    setCamera({ view: 'fit', elevation: 25, azimuth: 35 })
  }
  const shapes = (onPick: (t: RoofType) => void, current?: RoofType) => (
    <div className="ceil-grid">
      {ROOF_TYPES.map((t) => <PickCard key={t} on={current === t} onClick={() => onPick(t)} title={ROOF_TEXT[t].label} vi={ROOF_TEXT[t].vi} picture={<RoofPicture type={t} />} />)}
    </div>
  )
  return (
    <>
      <StepTitle n={1} title="Visibility" vi="Hiện / ẩn mái" help={list(VIEWS.map((v) => [v.label, v.text]))} />
      <div className="seg" role="radiogroup" aria-label="Roof visibility">
        {VIEWS.map((v) => <button key={v.id} role="radio" aria-checked={view === v.id} className={view === v.id ? 'on' : ''} onClick={() => setView(v.id)}>{v.label}</button>)}
      </div>
      {roofs.length > 0 && (
        <div className="row">
          <button className="small-btn grow" onClick={() => setCamera({ view: 'fit', elevation: 25, azimuth: 35 })}>See the roof from outside</button>
        </div>
      )}
      {!roofs.length || adding ? (
        <>
          <StepTitle n={2} title={adding ? 'Add another roof' : 'Pick a shape'} vi="Chọn kiểu mái" help={list(ROOF_TYPES.map((t) => [ROOF_TEXT[t].label, ROOF_TEXT[t].desc]))} right={adding ? <button className="linkbtn small plain-link" onClick={() => setAdding(false)}>Cancel</button> : undefined} />
          {shapes(add)}
        </>
      ) : (
        <>
          <div className="chip-row" role="radiogroup" aria-label="Roofs">
            {roofs.map((x) => <button key={x.id} role="radio" aria-checked={x.id === r.id} className={`fchip ${x.id === r.id ? 'on' : ''}`} onClick={() => setSelId(x.id)}>{ROOF_TEXT[x.type].label}<span className="muted"> {scene.zones?.find((z) => z.id === x.zoneId)?.name ?? 'whole building'}</span></button>)}
            <button className="fchip" onClick={() => setAdding(true)}>+ Add roof</button>
          </div>
          <RoofEditor r={r} scene={scene} />
        </>
      )}
    </>
  )
}
/** Sensible slope, overhang and parapet when the roof shape changes. */
function typeDefaults(type: RoofType, pitch: number, overhang: number): Partial<Roof> {
  if (type === 'flat') return { overhang: Math.min(overhang, 0.2), parapet: 0.3 }
  if (type === 'shed') return { pitch: Math.min(pitch, 15), overhang: Math.max(overhang, 0.3), parapet: 0 }
  return { pitch: Math.max(pitch, 20), overhang: Math.max(overhang, 0.3), parapet: 0 }
}
function RoofEditor({ r, scene }: { r: Roof; scene: SceneData }) {
  const edit = useSceneEdit()
  const [customSlope, setCustomSlope] = useState(false)
  const [customOvh, setCustomOvh] = useState(false)
  const patch = (p: Partial<Roof>, key?: string) => edit.roofs((l) => l.map((x) => (x.id === r.id ? { ...x, ...p } : x)), key)
  const rect = roofRect(scene, r)
  const shape = roofShape(r, rect, roofBaseY(scene))
  const slopeCustom = customSlope || !SLOPES.some((s) => s.deg === r.pitch)
  const ovhCustom = customOvh || !OVERHANGS.some((o) => o.m === r.overhang)
  const rise = Math.round(Math.tan((r.pitch * Math.PI) / 180) * 100)
  // Common sense from local practice: clay tile wants a steeper roof than metal sheet.
  const slopeTip = r.type !== 'flat' && r.material === 'tile' && r.pitch < 25 ? 'Tile under 25° can leak.'
    : r.type !== 'flat' && r.material === 'metal' && r.pitch > 35 ? 'Metal sheet is usually 8° to 25°.' : ''
  return (
    <>
      <StepTitle n={2} title="Shape" vi="Kiểu mái" help={list(ROOF_TYPES.map((t) => [ROOF_TEXT[t].label, ROOF_TEXT[t].desc]))} />
      <div className="ceil-grid">
        {ROOF_TYPES.map((t) => <PickCard key={t} on={r.type === t} onClick={() => patch({ type: t, ...typeDefaults(t, r.pitch, r.overhang) })} title={ROOF_TEXT[t].label} vi={ROOF_TEXT[t].vi} picture={<RoofPicture type={t} />} />)}
      </div>
      {!!scene.zones?.length && (
        <>
          <StepTitle n={3} title="Covers" vi="Phủ phần nào" help="Cover the whole building, or only one room." />
          <div className="seg" role="radiogroup" aria-label="Roof covers">
            <button role="radio" aria-checked={!r.zoneId} className={!r.zoneId ? 'on' : ''} onClick={() => patch({ zoneId: undefined })}>Whole building</button>
            <button role="radio" aria-checked={!!r.zoneId} className={r.zoneId ? 'on' : ''} onClick={() => patch({ zoneId: scene.zones![0].id })}>One room</button>
          </div>
          {r.zoneId && (
            <select value={r.zoneId} onChange={(e) => patch({ zoneId: e.target.value })} aria-label="Room under this roof">
              {scene.zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
            </select>
          )}
        </>
      )}
      {r.type !== 'flat' && (
        <>
          <StepTitle n={4} title="Steepness" vi="Độ dốc" help="Gentle, Standard or Steep, or set the angle yourself with Custom." />
          <div className="chip-row" role="radiogroup" aria-label="Steepness">
            {SLOPES.map((s) => <button key={s.deg} role="radio" aria-checked={!slopeCustom && r.pitch === s.deg} className={`fchip ${!slopeCustom && r.pitch === s.deg ? 'on' : ''}`} onClick={() => { setCustomSlope(false); patch({ pitch: s.deg }) }}>{s.name} {s.deg}°</button>)}
            <button role="radio" aria-checked={slopeCustom} className={`fchip ${slopeCustom ? 'on' : ''}`} onClick={() => setCustomSlope(true)}>Custom</button>
          </div>
          {slopeCustom && <Stepper label="Slope" unit="°" step={1} min={3} max={60} value={r.pitch} onChange={(v) => patch({ pitch: v }, `roof-p:${r.id}`)} />}
          <span className="ceil-hint">Rises {rise} cm per 1 m</span>
          {slopeTip && <Callout tone="warn">{slopeTip}</Callout>}
        </>
      )}
      <StepTitle n={5} title="Overhang" vi="Mái vươn ra" help="How far the roof reaches past the walls." />
      <div className="chip-row" role="radiogroup" aria-label="Overhang">
        {OVERHANGS.map((o) => <button key={o.m} role="radio" aria-checked={!ovhCustom && r.overhang === o.m} className={`fchip ${!ovhCustom && r.overhang === o.m ? 'on' : ''}`} onClick={() => { setCustomOvh(false); patch({ overhang: o.m }) }}>{o.name}{o.m ? ` ${o.m * 100} cm` : ''}</button>)}
        <button role="radio" aria-checked={ovhCustom} className={`fchip ${ovhCustom ? 'on' : ''}`} onClick={() => setCustomOvh(true)}>Custom</button>
      </div>
      {ovhCustom && <Stepper label="Overhang" unit="cm" scale={100} step={5} min={0} max={3} value={r.overhang} onChange={(v) => patch({ overhang: v }, `roof-o:${r.id}`)} />}
      <StepTitle n={6} title="Material" vi="Vật liệu" />
      <div className="ceil-grid four">
        {ROOF_MATERIALS.map((m) => (
          <PickCard key={m} on={r.material === m} onClick={() => patch({ material: m, color: ROOF_COLORS[m] })} title={MATERIAL_TEXT[m].label} vi={MATERIAL_TEXT[m].vi} picture={<span className="ceil-dot" style={{ background: ROOF_COLORS[m] }} />} />
        ))}
      </div>
      <div className="row"><span className="muted small grow">Color</span><ColorField value={r.color} label="Roof color" onChange={(hex) => patch({ color: hex }, `roof-c:${r.id}`)} /></div>
      <div className="ceil-facts" aria-label="Roof facts">
        <div><b>{fmtM(shape.topY)}</b><span>top of roof above floor</span></div>
        <div><b>{roofArea(r, rect)} m²</b><span>roof surface, approx.</span></div>
      </div>
      <details className="ceil-more">
        <summary>More options <span className="muted small">tùy chọn thêm</span></summary>
        <Stepper label="Roof thickness" unit="cm" scale={100} step={1} min={0.04} max={0.6} value={r.thickness} onChange={(v) => patch({ thickness: v }, `roof-t:${r.id}`)} help="Thickness of the roof edge you see from outside." />
        {(r.type === 'gable' || r.type === 'shed') && (
          <div className="ceil-field">
            <span className="ceil-label">Top edge runs along<Help side="right" text="The ridge is the highest line of the roof. A gable roof is usually built along the longer side." /></span>
            <div className="seg" role="radiogroup" aria-label="Ridge direction">
              {(['auto', 'x', 'z'] as const).map((d) => <button key={d} role="radio" aria-checked={r.ridge === d} className={r.ridge === d ? 'on' : ''} onClick={() => patch({ ridge: d })}>{d === 'auto' ? 'Longer side' : d === 'x' ? 'Width' : 'Depth'}</button>)}
            </div>
          </div>
        )}
        {r.type === 'flat' && <Stepper label="Low wall around the edge" unit="cm" scale={100} step={5} min={0} max={1.5} value={r.parapet} onChange={(v) => patch({ parapet: v }, `roof-pa:${r.id}`)} help="Tường chắn mái. 0 for none." />}
      </details>
      <button className="danger" onClick={() => edit.roofs((l) => l.filter((x) => x.id !== r.id))}>Remove this roof</button>
    </>
  )
}
