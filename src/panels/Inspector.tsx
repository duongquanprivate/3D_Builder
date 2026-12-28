import { CabinetMode } from './CabinetMode'
import { supportsCabinet } from '../cabinet'
import { isCabinetPiece } from '../cabinetConvert'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { FLOOR_TYPES, MATERIALS, newId, type Item, type Reference, type Vec3 } from '../../shared/schema'
import { uploadReference } from '../references'
import { fmtArea } from '../Viewport'
import { CIRCUITS, DEFAULT_LIGHTING, VARIANTS, lightOf, type LightSpec } from '../../shared/schema'
import { aimItem, effectiveLumens, kelvinToHex } from '../lighting'
import { CIRCUIT_LABELS } from './LightingPanel'
import { GroupIllustration, ItemIllustration } from './IllustrationPicker'
import { resolvedPartStyle, Sphere } from './MaterialEditor'
import { textureById, useMaterials } from '../materials'
import { KIND_LABELS, itemSlots, partStyle, type Role } from '../catalog'
import { ColorPopover } from './ColorPicker'
import { ColorField, Help, IconButton, NumField, Row, Section, SelectField } from './ui'
import { Icon } from '../icons'
import { RoomList } from './RoomList'
import { confirmDialog } from '../dialogs'

// Stable empty value: a new [] in a store selector re-renders forever.
const NO_REFS: Reference[] = []
const THREE_DEG = Math.PI / 180
const r3 = (n: number) => Math.round(n * 1000) / 1000

export function Inspector() {
  const selectedId = useStore((s) => s.selectedId)
  const count = useStore((s) => s.selectedIds.length)
  const planSelected = useStore((s) => s.planSelected)
  const item = useStore((s) => s.scene.items.find((i) => i.id === selectedId))
  const groupId = useStore((s) => s.selectedGroupId)
  return (
    <aside id="inspector-panel" className="panel inspector pp">
      {groupId ? <GroupInspector key={groupId} gid={groupId} /> : count > 1 || planSelected ? <MultiInspector /> : item ? <ItemInspector key={item.id} item={item} /> : <RoomInspector />}
    </aside>
  )
}

/** Focuses the agent prompt; the selection is already mentioned there. */
function AskAgent() {
  return <IconButton label="Ask the agent about the selection (it is mentioned in the prompt below)" onClick={() => window.dispatchEvent(new Event('builder:focus-agent'))}><Icon.sparkle /></IconButton>
}

/** Three axis fields in one row. */
function Vec3Row({ label, value, prefixes, onChange, step = 0.01, min, help }: {
  label: string; value: Vec3; prefixes: [string, string, string]; onChange: (i: 0 | 1 | 2, v: number) => void; step?: number; min?: number; help?: string
}) {
  return (
    <Row label={label} help={help}>
      <div className="pp-trio">
        {prefixes.map((p, i) => <NumField key={p} prefix={p} value={value[i]} step={step} min={min} onChange={(v) => onChange(i as 0 | 1 | 2, v)} title={`${label} ${p} (m)`} />)}
      </div>
    </Row>
  )
}

/** Turns the selected pieces (boxes of a group, or one model) into a cabinet that Cabinet Mode can edit. */
function ConvertToCabinet({ ids, hint }: { ids?: string[]; hint?: string }) {
  const convert = useStore((s) => s.convertToCabinet)
  const [error, setError] = useState('')
  return (
    <div className="pp-cta">
      <button className="accent-outline full" title={hint ?? 'Read the boards, shelves and doors of this piece and make it one cabinet'} onClick={() => { const r = convert(ids); setError('error' in r ? r.error : '') }}>Chuyển thành tủ · mở Cabinet Mode</button>
      {error && <p className="error">{error}</p>}
    </div>
  )
}
/** One group: name, transform of the whole group, shared finishes, members. */
function GroupInspector({ gid }: { gid: string }) {
  const group = useStore((s) => s.scene.groups?.find((g) => g.id === gid))
  const allItems = useStore((s) => s.scene.items)
  const members = allItems.filter((i) => i.groupId === gid)
  const renameGroup = useStore((s) => s.renameGroup)
  const ungroup = useStore((s) => s.ungroup)
  const transformGroup = useStore((s) => s.transformGroup)
  const updateScene = useStore((s) => s.updateScene)
  const removeSelection = useStore((s) => s.removeSelection)
  const duplicateSelection = useStore((s) => s.duplicateSelection)
  const select = useStore((s) => s.select)
  if (!group || !members.length) return null

  // Group "position" = center of the members' footprint at floor level of the lowest one.
  const xs = members.map((m) => m.position[0]), zs = members.map((m) => m.position[2])
  const center: Vec3 = [(Math.min(...xs) + Math.max(...xs)) / 2, Math.min(...members.map((m) => m.position[1])), (Math.min(...zs) + Math.max(...zs)) / 2]
  const moveTo = (axis: 0 | 1 | 2, v: number) => {
    const d = v - center[axis]
    transformGroup(gid, members.map((m) => {
      const p = [...m.position] as Vec3
      p[axis] = r3(p[axis] + d)
      return { id: m.id, position: p, rotationY: m.rotationY }
    }))
  }
  const rotate = (deg: number) => {
    const a = THREE_DEG * deg
    const c = Math.cos(a), s = Math.sin(a)
    transformGroup(gid, members.map((m) => {
      // Rotation about Y by +deg maps (x, z) -> (x cos + z sin, -x sin + z cos), matching rotationY.
      const dx = m.position[0] - center[0], dz = m.position[2] - center[2]
      return { id: m.id, position: [r3(center[0] + dx * c + dz * s), m.position[1], r3(center[2] - dx * s + dz * c)], rotationY: r3(m.rotationY + deg) }
    }))
  }
  const setAll = (patch: Partial<Item>) =>
    updateScene((sc) => ({ ...sc, items: sc.items.map((i) => (i.groupId === gid ? { ...i, ...patch, ...(patch.color || patch.material ? { parts: undefined } : {}) } : i)) }), `group-style:${gid}:${Object.keys(patch).join(',')}`)
  const kinds = [...new Set(members.map((m) => m.kind))]
  const styled = members.find((m) => m.kind !== 'model')
  return (
    <>
      <div className="pp-header">
        <div className="pp-header-main">
          <input className="pp-name" value={group.name} onChange={(e) => renameGroup(gid, e.target.value)} aria-label="Group name" />
          <span className="pp-kind">Group · {members.length} parts · {kinds.map((k) => KIND_LABELS[k]).join(', ')}</span>
        </div>
        <div className="pp-header-actions">
          <AskAgent />
          <IconButton label="Duplicate (Cmd/Ctrl+D)" onClick={duplicateSelection}><Icon.copy /></IconButton>
          <IconButton label="Ungroup (Cmd/Ctrl+Shift+G)" onClick={() => ungroup(gid)}><Icon.layers /></IconButton>
          <IconButton label="Delete" danger onClick={removeSelection}><Icon.trash /></IconButton>
        </div>
      </div>
      {members.some(isCabinetPiece) && <ConvertToCabinet hint="Đọc các tấm ván, đợt và cánh trong nhóm này rồi gộp thành một cái tủ" />}
      <Section title="Transform" help="Moves and turns every part together around the group's center. You can also drag the gizmo in the 3D view.">
        <Vec3Row label="Position" value={center} prefixes={['X', 'Y', 'Z']} onChange={moveTo} />
        <Row label="Rotate">
          <div className="pp-seg">
            <button onClick={() => rotate(-90)} title="Turn 90° left">↺ 90°</button>
            <button onClick={() => rotate(-15)} title="Turn 15° left">↺ 15°</button>
            <button onClick={() => rotate(15)} title="Turn 15° right">↻ 15°</button>
            <button onClick={() => rotate(90)} title="Turn 90° right">↻ 90°</button>
          </div>
        </Row>
      </Section>
      <Section title="Illustration" help="One product photo for the whole group (a dining set, a kitchen run). In AI renders it replaces the members' own photos.">
        <GroupIllustration gid={gid} />
      </Section>
      {styled && (
        <Section title="Finish" help="Applies one color and material to every part and clears their per-part overrides. Double-click a part in the 3D view to edit it alone.">
          <Row label="Color">
            <div className="pp-pair">
              <ColorField value={styled.color} onChange={(c) => setAll({ color: c })} />
              <SelectField value={styled.material} options={MATERIALS} onChange={(m) => setAll({ material: m })} label="Material" />
            </div>
          </Row>
        </Section>
      )}
      <Section title="Parts" count={members.length} defaultOpen={false}>
        <ul className="pp-list">
          {members.map((m) => (
            <li key={m.id}><button className="pp-list-btn" onClick={() => select(m.id)}><span className="ellipsis">{m.name}</span><span className="muted small">{KIND_LABELS[m.kind]}</span></button></li>
          ))}
        </ul>
      </Section>
    </>
  )
}

function MultiInspector() {
  const ids = useStore((s) => s.selectedIds)
  const planSelected = useStore((s) => s.planSelected)
  const items = useStore((s) => s.scene.items)
  const removeSelection = useStore((s) => s.removeSelection)
  const duplicateSelection = useStore((s) => s.duplicateSelection)
  const select = useStore((s) => s.select)
  const toggleSelect = useStore((s) => s.toggleSelect)
  const chosen = items.filter((i) => ids.includes(i.id))
  return (
    <>
      <div className="pp-header">
        <div className="pp-header-main">
          <span className="pp-name static">{chosen.length} objects</span>
          <span className="pp-kind">{planSelected ? 'Including the floor plan' : 'Shift/Cmd+click to add or remove'}</span>
        </div>
        <div className="pp-header-actions">
          <AskAgent />
          <IconButton label="Duplicate" onClick={duplicateSelection} disabled={!chosen.length}><Icon.copy /></IconButton>
          <IconButton label={planSelected ? 'Delete everything selected' : 'Delete all selected'} danger onClick={removeSelection}><Icon.trash /></IconButton>
        </div>
      </div>
      <div className="pp-cta">
        <button className="primary full" disabled={chosen.length < 2} onClick={() => useStore.getState().groupSelection()} title="Make these one object (Ctrl/Cmd+G)">Group into one object</button>
        <button className="ghost full" onClick={() => select(null)}>Clear selection <kbd>Esc</kbd></button>
      </div>
      {chosen.some(isCabinetPiece) && <ConvertToCabinet ids={chosen.map((i) => i.id)} />}
      <Section title="Selection" count={chosen.length}>
        <ul className="pp-list">
          {chosen.slice(0, 60).map((i) => (
            <li key={i.id}>
              <span className="ellipsis grow">{i.name}</span>
              <IconButton label="Remove from selection" onClick={() => toggleSelect(i.id)}>×</IconButton>
            </li>
          ))}
          {chosen.length > 60 && <li className="muted">and {chosen.length - 60} more</li>}
        </ul>
      </Section>
    </>
  )
}

/** Photometry of a light fixture or lamp. */
function LightSection({ item }: { item: Item }) {
  const updateItem = useStore((s) => s.updateItem)
  const allItems = useStore((s) => s.scene.items)
  const lighting = useStore((s) => s.scene.lighting) ?? DEFAULT_LIGHTING
  const spec = lightOf(item)
  if (!spec) return null
  const set = (patch: Partial<LightSpec>) => updateItem(item.id, { light: { ...item.light, ...patch } })
  const lm = Math.round(effectiveLumens(spec, lighting))
  const aimable = ['spotlight', 'track_light', 'picture_light', 'downlight', 'step_light'].includes(item.kind)
  const targets = allItems.filter((i) => i.id !== item.id && !lightOf(i))
    .map((i) => ({ i, d: Math.hypot(i.position[0] - item.position[0], i.position[2] - item.position[2]) }))
    .sort((a, b) => a.d - b.d).slice(0, 20)
  const KELVINS = [2200, 2700, 3000, 3500, 4000, 5000, 6500]
  return (
    <Section title="Light" help={`Gives ${lm} lumens now (after the dimmer, the active lighting scene and the exposure). The circuit decides which scene levels apply.`}
      actions={<button className={`pp-toggle ${spec.on ? 'on' : ''}`} aria-pressed={spec.on} onClick={() => set({ on: !spec.on })}>{spec.on ? 'On' : 'Off'}</button>}>
      <Row label="Circuit">
        <SelectField value={spec.circuit} options={CIRCUITS.map((c) => ({ value: c, label: CIRCUIT_LABELS[c] }))} onChange={(c) => set({ circuit: c })} label="Circuit" />
      </Row>
      <Row label="Warmth">
        <div className="pp-stack">
          <input className="pp-range" type="range" min={1800} max={6500} step={100} value={spec.kelvin} onChange={(e) => set({ kelvin: Number(e.target.value) })} style={{ accentColor: kelvinToHex(spec.kelvin) }} aria-label="Color temperature" />
          <div className="pp-kelvins">
            {KELVINS.map((k) => (
              <button key={k} className={spec.kelvin === k ? 'on' : ''} onClick={() => set({ kelvin: k })} title={`${k} K`}><span style={{ background: kelvinToHex(k) }} /></button>
            ))}
            <span className="muted small">{spec.kelvin} K</span>
          </div>
        </div>
      </Row>
      <Row label="Output">
        <div className="pp-trio">
          <NumField prefix="lm" value={spec.lumens} step={50} min={0} digits={0} onChange={(v) => set({ lumens: Math.round(v) })} title="Lumens" />
          <NumField prefix="%" value={spec.dim} step={1} min={0} max={100} digits={0} onChange={(v) => set({ dim: Math.round(v) })} title="Dimmer %" />
          <NumField prefix="∠" value={spec.beam} step={1} min={5} max={170} digits={0} onChange={(v) => set({ beam: v })} title="Beam angle °" />
        </div>
      </Row>
      {aimable && (
        <>
          <Row label="Tilt" help="0° points straight down; positive tilts toward the fixture's front.">
            <div className="pp-pair">
              <input className="pp-range" type="range" min={-90} max={90} step={1} value={spec.tilt} onChange={(e) => set({ tilt: Number(e.target.value) })} aria-label="Tilt" />
              <NumField prefix="°" value={spec.tilt} step={1} min={-90} max={90} digits={0} onChange={(v) => set({ tilt: v })} />
            </div>
          </Row>
          <Row label="Aim at">
            <select className="pp-field pp-select" value="" onChange={(e) => {
              const t = allItems.find((i) => i.id === e.target.value)
              if (!t) return
              const a = aimItem(item, [t.position[0], t.position[1] + t.size[1] * 0.6, t.position[2]])
              updateItem(item.id, { rotationY: a.rotationY, light: { ...item.light, tilt: Math.max(-90, Math.min(90, a.tilt)) } })
            }} aria-label="Aim at an object">
              <option value="">Choose an object…</option>
              {targets.map(({ i, d }) => <option key={i.id} value={i.id}>{i.name.replace(/^.*?•\s*/, '')} ({d.toFixed(1)} m)</option>)}
            </select>
          </Row>
        </>
      )}
    </Section>
  )
}

/** Exact-look references for one object: pick existing ones or add new images. */
function ItemReferences({ item }: { item: Item }) {
  const refs = useStore((s) => s.scene.references) ?? NO_REFS
  const updateScene = useStore((s) => s.updateScene)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const mine = refs.filter((r) => r.items?.includes(item.id))
  const others = refs.filter((r) => !r.items?.includes(item.id))

  const setPinned = (refId: string, on: boolean) =>
    updateScene((s) => ({
      ...s,
      references: (s.references ?? []).map((r) => {
        if (r.id !== refId) return r
        const items = on ? [...new Set([...(r.items ?? []), item.id])] : (r.items ?? []).filter((x) => x !== item.id)
        const { items: _i, ...rest } = r
        return items.length ? { ...rest, items } : rest
      }),
    }))
  const addFiles = async (files: File[]) => {
    setBusy(true)
    setError('')
    try {
      for (const f of files.filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type))) {
        const url = await uploadReference(f)
        const ref: Reference = { id: newId('ref'), name: `${item.name} reference`.slice(0, 60), url, note: '', zones: [], items: [item.id] }
        updateScene((s) => ({ ...s, references: [...(s.references ?? []), ref] }))
      }
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Section title="References" count={mine.length} defaultOpen={mine.length > 0}
      help="Images of the exact piece. The AI render makes this object look like them, and the agent matches them when it edits it."
      actions={<>
        {others.length > 0 && <IconButton label="Use an existing reference" active={picking} onClick={() => setPicking((v) => !v)}><Icon.image /></IconButton>}
        <IconButton label={busy ? 'Uploading…' : 'Add image'} disabled={busy} onClick={() => fileRef.current?.click()}><Icon.plus /></IconButton>
      </>}>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
      {mine.map((r) => (
        <div key={r.id} className="pp-ref">
          <img src={r.url} alt={r.name} />
          <div className="pp-ref-body">
            <span className="ellipsis">{r.name}</span>
            <input className="pp-field" value={r.note} placeholder="Details: fabric, legs, cushions…"
              onChange={(e) => updateScene((s) => ({ ...s, references: (s.references ?? []).map((x) => (x.id === r.id ? { ...x, note: e.target.value } : x)) }), `ref-note:${r.id}`)} aria-label="Reference note" />
          </div>
          <IconButton label="Unpin from this object" onClick={() => setPinned(r.id, false)}>×</IconButton>
        </div>
      ))}
      {!mine.length && !picking && <button className="pp-empty" onClick={() => fileRef.current?.click()}>{busy ? 'Uploading…' : '+ Add a photo of the exact piece'}</button>}
      {picking && (
        <div className="ref-pick">
          {others.map((r) => (
            <button key={r.id} onClick={() => setPinned(r.id, true)} title={`Pin "${r.name}" to this object`}><img src={r.url} alt={r.name} /></button>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </Section>
  )
}

/** Color and material for every part of the selected item. */
function PartsSection({ item }: { item: Item }) {
  const modelSlots = useStore((s) => s.modelSlots[item.id])
  const picked = useStore((s) => s.selectedPart)
  const setPicked = useStore((s) => s.setSelectedPart)
  const updatePart = useStore((s) => s.updatePart)
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const editing = useStore((s) => s.materialEdit)
  const setEditing = useStore((s) => s.setMaterialEdit)
  useMaterials((s) => s.list)
  useEffect(() => {
    if (picked) rowRefs.current[picked]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [picked])
  const rows =
    item.kind === 'model'
      ? (modelSlots ?? []).map((m) => ({ slot: m.slot, label: m.label, color: item.parts?.[m.slot]?.color ?? m.color, material: item.parts?.[m.slot]?.material ?? '' }))
      : itemSlots(item).map((s) => ({ slot: s.slot, label: s.label, ...partStyle(item, s.slot as Role) }))
  if (!rows.length) return null
  return (
    <Section title="Parts" count={rows.length}
      help={<>Each part can have its own material. Click a sphere to open the material editor: finishes, textures (wood, marble, fabric…) and how they map onto the object.<br /><br />Click a part in the 3D view to jump to it.</>}>
      {rows.map((r) => {
        const o = item.parts?.[r.slot]
        const tex = textureById(o?.texture)
        const on = editing?.slot === r.slot && editing.itemId === item.id
        return (
          <div key={r.slot} ref={(el) => { rowRefs.current[r.slot] = el }} className={`pp-part ${picked === r.slot ? 'active' : ''}`} onMouseDown={() => setPicked(r.slot)}>
            <Sphere style={resolvedPartStyle(item, r.slot, modelSlots)} size={22} active={on} title={`Edit the ${r.label.toLowerCase()} material`} onClick={() => setEditing(on ? null : { itemId: item.id, slot: r.slot })} />
            <button className="pp-part-name" onClick={() => setEditing({ itemId: item.id, slot: r.slot })} title={tex ? `${r.label} · ${tex.name}` : r.label}>
              <span className="ellipsis">{r.label}</span>
              {tex && <span className="pp-sub ellipsis">{tex.name}</span>}
            </button>
            <ColorPopover value={r.color} title={`${r.label} color`} onChange={(c) => updatePart(item.id, r.slot, { color: c })}>{(open) => <button type="button" className="pp-chip small" style={{ background: r.color }} onClick={open} aria-label={`${r.label} color`} />}</ColorPopover>
            <select className="pp-field pp-select tiny" value={r.material} aria-label={`${r.label} material`} onChange={(e) => updatePart(item.id, r.slot, e.target.value ? { material: e.target.value as Item['material'] } : null)}>
              {item.kind === 'model' && <option value="">original</option>}
              {MATERIALS.map((m) => <option key={m}>{m}</option>)}
            </select>
            <IconButton label="Reset this part" disabled={!o} onClick={() => updatePart(item.id, r.slot, null)}>↺</IconButton>
          </div>
        )
      })}
    </Section>
  )
}

function ItemInspector({ item }: { item: Item }) {
  const [cabinetOpen, setCabinetOpen] = useState(false)
  // Converting pieces into a cabinet asks for Cabinet Mode on the new item.
  const request = useStore((s) => s.cabinetRequest)
  useEffect(() => { if (request === item.id) { setCabinetOpen(true); useStore.getState().clearCabinetRequest() } }, [request, item.id])
  const updateItem = useStore((s) => s.updateItem)
  const removeItem = useStore((s) => s.removeItem)
  const duplicateItem = useStore((s) => s.duplicateItem)
  const editing = useStore((s) => s.materialEdit)
  const setEditing = useStore((s) => s.setMaterialEdit)
  const updatePart = useStore((s) => s.updatePart)
  useMaterials((s) => s.list)
  const setVec = (key: 'position' | 'size', i: number, v: number) => {
    const next = [...item[key]] as Vec3
    next[i] = key === 'size' ? Math.max(0.01, v) : v
    updateItem(item.id, { [key]: next })
  }
  const hasMain = item.kind !== 'model' && itemSlots(item).some((s) => s.slot === 'main')
  const mainStyle = item.kind !== 'model' ? partStyle(item, 'main') : null
  const mainOpen = editing?.itemId === item.id && editing.slot === 'main'
  return (
    <>
      <div className="pp-header">
        <div className="pp-header-main">
          <input className="pp-name" value={item.name} onChange={(e) => updateItem(item.id, { name: e.target.value })} aria-label="Object name" />
          <div className="pp-kind-row">
            <span className="pp-kind">{item.customId ? 'My object' : KIND_LABELS[item.kind]}</span>
            {VARIANTS[item.kind] && !item.cabinet && (
              <select className="pp-field pp-select tiny" value={item.variant ?? VARIANTS[item.kind]![0].id} onChange={(e) => {
                const v = VARIANTS[item.kind]!.find((x) => x.id === e.target.value)!
                // Doors and windows keep their size (they fit an opening); other kinds take the new default size.
                updateItem(item.id, { variant: v.id, ...(item.kind === 'door' || item.kind === 'window' ? {} : { size: v.size }) })
              }} aria-label="Style">
                {VARIANTS[item.kind]!.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
            )}
          </div>
        </div>
        <div className="pp-header-actions">
          <AskAgent />
          <IconButton label="Duplicate (Cmd/Ctrl+D)" onClick={() => duplicateItem(item.id)}><Icon.copy /></IconButton>
          <IconButton label="Delete (Delete key)" danger onClick={() => removeItem(item.id)}><Icon.trash /></IconButton>
        </div>
      </div>

      {(item.kind === 'model' || item.kind === 'box') && !item.cabinet && <ConvertToCabinet ids={[item.id]} />}
      {supportsCabinet(item) && <div className="cab-entry"><button className="primary" onClick={() => setCabinetOpen(true)}>Cabinet Mode · Thiết kế ngăn tủ</button>{cabinetOpen && <CabinetMode item={item} onClose={() => setCabinetOpen(false)} />}</div>}

      <Section title="Transform" help={<>Meters. Drag a letter (X, W…) left or right to change the value; hold Shift for bigger steps. Arrow keys nudge.<br /><br />Shortcuts: <kbd>W</kbd> move, <kbd>E</kbd> rotate, <kbd>R</kbd> scale.</>}>
        <Vec3Row label="Position" value={item.position} prefixes={['X', 'Y', 'Z']} onChange={(i, v) => setVec('position', i, v)} />
        <Vec3Row label="Size" value={item.size} prefixes={['W', 'H', 'D']} min={0.01} onChange={(i, v) => setVec('size', i, v)} />
        <Row label="Rotation">
          <div className="pp-pair">
            <NumField prefix="↻" value={item.rotationY} step={1} digits={1} suffix="°" onChange={(v) => updateItem(item.id, { rotationY: v })} title="Rotation (degrees)" />
            <div className="pp-seg">
              <button onClick={() => updateItem(item.id, { rotationY: item.rotationY - 90 })} title="Turn 90° left">↺ 90°</button>
              <button onClick={() => updateItem(item.id, { rotationY: item.rotationY + 90 })} title="Turn 90° right">↻ 90°</button>
            </div>
          </div>
        </Row>
      </Section>

      {item.kind !== 'model' && mainStyle && (
        <Section title="Material" help="The object's main color and material. The other parts follow it unless you change them below. Click the sphere for textures, finishes and fine-tuning.">
          <Row label="Main">
            <div className="pp-mat">
              <Sphere style={mainStyle} size={24} active={mainOpen} title={hasMain ? 'Open the material editor' : 'Material preview'} onClick={hasMain ? () => setEditing(mainOpen ? null : { itemId: item.id, slot: 'main' }) : undefined} />
              {/* The material editor may have set the main part itself; edit what is actually shown. */}
              <ColorField value={mainStyle.color} onChange={(c) => (item.parts?.main?.color ? updatePart(item.id, 'main', { color: c }) : updateItem(item.id, { color: c }))} />
              <SelectField value={mainStyle.material} options={MATERIALS} onChange={(m) => (item.parts?.main?.material ? updatePart(item.id, 'main', { material: m }) : updateItem(item.id, { material: m }))} label="Material" className="tiny" />
            </div>
          </Row>
          {item.parts?.main?.texture && <Row label="Texture"><span className="pp-value ellipsis">{textureById(item.parts.main.texture)?.name ?? 'Texture'}</span></Row>}
        </Section>
      )}

      <Section title="Illustration" help={<>Product photo the AI render must match for this object. Each product has at least 3 stock options; upload your own or find more.<br /><br />Placeholder boxes have no stock photo: upload one, or group them and give the group a photo.</>}>
        <ItemIllustration item={item} />
      </Section>

      <LightSection item={item} />
      <PartsSection item={item} />
      <ItemReferences item={item} />

    </>
  )
}

/** The floor plan: total area, then the room list (share bar, search, sort, groups). */
function FloorPlanSection() {
  const scene = useStore((s) => s.scene)
  const replaceScene = useStore((s) => s.replaceScene)
  const focused = useStore((s) => s.focusedZone)
  const focusZone = useStore((s) => s.focusZone)
  const walls = scene.walls?.length ?? 0
  const zones = scene.zones ?? []
  if (!walls && !zones.length) return null
  const total = zones.reduce((n, z) => n + z.width * z.depth, 0)
  return (
    <Section title="Floor plan" help="Click a room to focus the camera on it. Hover to see width × depth. The sliders button sorts, groups and changes row size."
      actions={<IconButton label="Remove floor plan (walls and rooms)" danger onClick={async () => { if (await confirmDialog({ title: 'Remove the floor plan?', message: 'All walls and rooms are removed. Furniture stays. Cmd+Z undoes it.', confirmLabel: 'Remove', danger: true })) { const { walls: _w, zones: _z, ...rest } = scene; replaceScene(rest) } }}><Icon.trash /></IconButton>}>
      <div className="plan-total">
        <span className="plan-total-value">{fmtArea(total)}</span>
        <span className="muted small">{zones.length} rooms · {walls} walls</span>
      </div>
      <RoomList />
      {focused && <button className="linkbtn small" onClick={() => focusZone(null)}>Show the whole plan</button>}
    </Section>
  )
}
function RoomInspector() {
  const room = useStore((s) => s.scene.room)
  const update = useStore((s) => s.updateRoom)
  return (
    <>
      <div className="pp-header">
        <div className="pp-header-main">
          <span className="pp-name static">Scene</span>
          <span className="pp-kind">Nothing selected</span>
        </div>
        <Help text="Click an object in the 3D view or in the Objects list to edit it. Shift/Cmd+click selects several." />
      </div>
      <FloorPlanSection />
      <Section title="Room" help="The base room used when there is no floor plan, and the default wall and floor finishes.">
        <Row label="Size">
          <div className="pp-trio">
            <NumField prefix="W" step={0.1} min={1.5} value={room.width} onChange={(v) => update({ width: Math.max(1.5, v) })} title="Width (m)" />
            <NumField prefix="D" step={0.1} min={1.5} value={room.depth} onChange={(v) => update({ depth: Math.max(1.5, v) })} title="Depth (m)" />
            <NumField prefix="H" step={0.1} min={2} value={room.height} onChange={(v) => update({ height: Math.max(2, v) })} title="Height (m)" />
          </div>
        </Row>
        <Row label="Walls"><ColorField value={room.wallColor} onChange={(c) => update({ wallColor: c })} label="Wall color" /></Row>
        <Row label="Floor">
          <div className="pp-pair">
            <ColorField value={room.floorColor} onChange={(c) => update({ floorColor: c })} label="Floor color" />
            <SelectField value={room.floorType} options={FLOOR_TYPES} onChange={(f) => update({ floorType: f })} label="Floor type" className="tiny" />
          </div>
        </Row>
      </Section>
      <Section title="Shortcuts" defaultOpen={false}>
        <ul className="shortcuts">
          <li><kbd>W</kbd> <kbd>E</kbd> <kbd>R</kbd> Move, rotate, scale</li>
          <li><kbd>H</kbd> Walls: up, cutaway, half, down</li>
          <li><kbd>⌘/Ctrl</kbd> <kbd>Z</kbd> Undo, add <kbd>Shift</kbd> to redo</li>
          <li><kbd>⌘/Ctrl</kbd> <kbd>D</kbd> Duplicate</li>
          <li><kbd>⌘/Ctrl</kbd> <kbd>G</kbd> Group, add <kbd>Shift</kbd> to ungroup</li>
          <li>Double-click a grouped part to edit it alone</li>
          <li><kbd>⌘/Ctrl</kbd> <kbd>A</kbd> Select everything</li>
          <li><kbd>Shift</kbd>/<kbd>⌘</kbd> click Add to selection</li>
          <li><kbd>Delete</kbd> Remove selected</li>
          <li><kbd>Esc</kbd> Deselect</li>
        </ul>
      </Section>
    </>
  )
}
