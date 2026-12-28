import { useMemo, useState, type JSX } from 'react'
import { useStore, type BuildTool } from '../store'
import { Icon } from '../icons'
import { ensureWalls, fillOpening, fitRoom, itemsInOpening, updateOpening, FLOOR_GROUPS, FLOOR_PRESETS, setWallLength, wallLength } from '../plan'
import { floorSwatchUrl } from '../Viewport'
import { useThumbnails } from '../thumbnails'
import { ColorField, Help } from './ui'
import { VARIANTS, WALL_FINISHES, type Opening, type SceneData, type VariantSpec, type Wall, type WallFinish, type WallStyle } from '../../shared/schema'
import { confirmDialog } from '../dialogs'

const TOOLS: { id: BuildTool; label: string; icon: () => JSX.Element; hint: string }[] = [
  { id: 'select', label: 'Select', icon: Icon.pointer, hint: 'Click a wall or a room to edit it. Drag the white dots to move wall ends.' },
  { id: 'wall', label: 'Wall', icon: Icon.wall, hint: 'Click to start, click again for each corner. Click the first point, double-click or press Enter to finish. Hold Alt to turn snapping off.' },
  { id: 'partition', label: 'Partition', icon: Icon.partition, hint: 'Draw like a wall. Choose drywall, glass, frosted glass or wood slats and a height below.' },
  { id: 'room', label: 'Floor area', icon: Icon.roomRect, hint: 'Drag a rectangle on the floor to make a room with its own floor finish.' },
  { id: 'door', label: 'Door', icon: Icon.door, hint: 'Pick a door style, then click on a wall to cut the opening and fit the door.' },
  { id: 'window', label: 'Window', icon: Icon.window, hint: 'Pick a window style, then click on a wall to place it at its usual height.' },
]

const PARTITIONS: { id: WallStyle; label: string }[] = [
  { id: 'solid', label: 'Drywall' }, { id: 'glass', label: 'Glass' }, { id: 'frosted', label: 'Frosted glass' }, { id: 'slat', label: 'Wood slats' },
]

/** Variants split into the standard set ('' = no heading) and brand collections. */
function variantGroups(list: VariantSpec[]): [string, VariantSpec[]][] {
  const out = new Map<string, VariantSpec[]>()
  for (const v of list) out.set(v.group ?? '', [...(out.get(v.group ?? '') ?? []), v])
  return [...out]
}
function useSwatches() {
  return useMemo(() => Object.fromEntries(FLOOR_PRESETS.map((f) => [f.id, floorSwatchUrl(f.type, f.color)])), [])
}

/** One-line how-to for each build tool; shown in the ? next to the panel title. */
export const TOOL_HINTS = Object.fromEntries(TOOLS.map((t) => [t.id, t.hint])) as Record<BuildTool, string>
export function BuildPanel() {
  const tool = useStore((s) => s.buildTool) ?? 'select'
  const setTool = useStore((s) => s.setBuildTool)
  const build = useStore((s) => s.build)
  const setBuild = useStore((s) => s.setBuild)
  const roomH = useStore((s) => s.scene.room.height)
  const thumbs = useThumbnails()
  const swatches = useSwatches()

  return (
    <div className="build-panel">
      <div className="tool-grid" role="radiogroup" aria-label="Build tools">
        {TOOLS.map((t) => (
          <button key={t.id} role="radio" aria-checked={tool === t.id} className={`tool-btn ${tool === t.id ? 'active' : ''}`} onClick={() => setTool(t.id)} title={t.hint}>
            <t.icon /><span>{t.label}</span>
          </button>
        ))}
      </div>

      {tool === 'wall' && (
        <div className="tool-settings">
          <label className="field-label">Thickness</label>
          <div className="chip-row">
            {[0.1, 0.12, 0.2, 0.25].map((t) => <button key={t} className={`fchip ${build.wallThickness === t ? 'on' : ''}`} onClick={() => setBuild({ wallThickness: t })}>{t * 100} cm</button>)}
          </div>
          <label className="field-label">Height</label>
          <HeightChips value={build.wallHeight} room={roomH} onChange={(v) => setBuild({ wallHeight: v })} />
        </div>
      )}

      {tool === 'partition' && (
        <div className="tool-settings">
          <label className="field-label">Type</label>
          <div className="chip-row">
            {PARTITIONS.map((p) => <button key={p.id} className={`fchip ${build.partitionStyle === p.id ? 'on' : ''}`} onClick={() => setBuild({ partitionStyle: p.id })}>{p.label}</button>)}
          </div>
          <label className="field-label">Thickness</label>
          <div className="chip-row">
            {[0.05, 0.08, 0.1].map((t) => <button key={t} className={`fchip ${build.partitionThickness === t ? 'on' : ''}`} onClick={() => setBuild({ partitionThickness: t })}>{t * 100} cm</button>)}
          </div>
          <label className="field-label">Height</label>
          <HeightChips value={build.partitionHeight} room={roomH} onChange={(v) => setBuild({ partitionHeight: v })} extra={[1.1, 2.1]} />
        </div>
      )}
      {tool === 'room' && (
        <div className="tool-settings">
          <label className="field-label">Room name</label>
          <input value={build.roomName} onChange={(e) => setBuild({ roomName: e.target.value })} placeholder="e.g. Phòng ngủ 3" />
          <label className="field-label">Floor</label>
          <FloorPicker value={build.floorPreset} swatches={swatches} onPick={(id) => setBuild({ floorPreset: id })} />
        </div>
      )}
      {(tool === 'door' || tool === 'window') && (
        <div className="tool-settings">
          <label className="field-label">{tool === 'door' ? 'Door style' : 'Window style'}<Help side="right" text={`Click inside an existing gap in a wall to fit the ${tool} to it, or anywhere else on a wall to cut a new opening.`} /></label>
          {variantGroups(VARIANTS[tool] ?? []).map(([group, list]) => (
            <div key={group} className="tool-settings">
              {group && <label className="field-label">{group}</label>}
              <div className="card-grid">
                {list.map((v) => {
                  const picked = (tool === 'door' ? build.doorVariant : build.windowVariant) === v.id
                  return (
                    <button key={v.id} className={`obj-card ${picked ? 'picked' : ''}`} onClick={() => setBuild(tool === 'door' ? { doorVariant: v.id } : { windowVariant: v.id })} title={`${v.label} · ${v.size[0]} × ${v.size[1]} m`}>
                      <span className="obj-thumb">{thumbs[`${tool}:${v.id}`] ? <img src={thumbs[`${tool}:${v.id}`]} alt="" /> : <span className="thumb-skeleton" />}</span>
                      <span className="obj-name">{group ? v.label.replace(`${group} `, '') : v.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      {tool === 'select' && <Selection swatches={swatches} />}
      <WholeFloor swatches={swatches} />
    </div>
  )
}
/** Height chips: ceiling height or a fixed value. */
function HeightChips({ value, room, onChange, extra = [] }: { value: number | null; room: number; onChange: (v: number | null) => void; extra?: number[] }) {
  return (
    <div className="chip-row">
      <button className={`fchip ${value === null ? 'on' : ''}`} onClick={() => onChange(null)}>Ceiling ({room} m)</button>
      {extra.map((h) => <button key={h} className={`fchip ${value === h ? 'on' : ''}`} onClick={() => onChange(h)}>{h} m</button>)}
    </div>
  )
}
const normSearch = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase()
/** Floor finish picker: search plus collapsible groups of swatches. */
function FloorPicker({ value, swatches, onPick }: { value?: string; swatches: Record<string, string>; onPick: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const current = FLOOR_PRESETS.find((f) => f.id === value)
  const [open, setOpen] = useState<string | null>(current?.group ?? 'natural')
  const q = normSearch(query.trim())
  const found = q ? FLOOR_PRESETS.filter((f) => normSearch(`${f.label} ${f.vi ?? ''} ${f.type}`).includes(q)) : null
  const grid = (list: typeof FLOOR_PRESETS) => (
    <div className="floor-grid">
      {list.map((f) => (
        <button key={f.id} className={`floor-swatch ${value === f.id ? 'on' : ''}`} onClick={() => onPick(f.id)} title={f.vi ? `${f.label} · ${f.vi} · ${f.color}` : `${f.label} · ${f.color}`}>
          <img src={swatches[f.id]} alt="" />
          <span className="ellipsis">{f.label}</span>
          {f.vi && <span className="ellipsis floor-vi">{f.vi}</span>}
        </button>
      ))}
    </div>
  )
  return (
    <div className="floor-picker">
      <input className="floor-search" type="search" placeholder="Search floors (oak, căm xe, marble…)" value={query} onChange={(e) => setQuery(e.target.value)} />
      {found ? (found.length ? grid(found) : <div className="muted small">No floor matches “{query}”.</div>) : FLOOR_GROUPS.map((g) => {
        const list = FLOOR_PRESETS.filter((f) => f.group === g.id)
        const isOpen = open === g.id
        return (
          <div key={g.id} className="floor-group">
            <button className="floor-group-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : g.id)}>
              <span>{g.label}</span>
              <span className="muted">{current?.group === g.id ? '● ' : ''}{list.length}</span>
            </button>
            {isOpen && grid(list)}
          </div>
        )
      })}
    </div>
  )
}
const FINISH_LABELS: Record<WallFinish, string> = { matte: 'Matte', eggshell: 'Eggshell', satin: 'Satin', gloss: 'Gloss', plaster: 'Plaster', concrete: 'Concrete' }
const FINISH_HINTS: Record<WallFinish, string> = { matte: 'Flat, no shine', eggshell: 'Barely-there sheen', satin: 'Soft sheen, easy to wipe', gloss: 'High shine, reflective', plaster: 'Rough textured plaster', concrete: 'Grey mottled concrete' }
const presetOf = (type: string, color: string) => FLOOR_PRESETS.find((f) => f.type === type && f.color.toLowerCase() === color.toLowerCase())?.id
/** Editor for the selected wall or room. */
function Selection({ swatches }: { swatches: Record<string, string> }) {
  const scene = useStore((s) => s.scene)
  const wallId = useStore((s) => s.selectedWall)
  const zoneId = useStore((s) => s.selectedZoneEdit)
  const updateScene = useStore((s) => s.updateScene)
  const walls = ensureWalls(scene)
  const wall = walls.find((w) => w.id === wallId)
  const zone = scene.zones?.find((z) => z.id === zoneId)
  const openingSel = useStore((s) => s.selectedOpening)
  const selectOpening = useStore((s) => s.selectOpening)
  const thumbs = useThumbnails()
  const [openErr, setOpenErr] = useState('')
  const patchWall = (patch: Partial<Wall>, key?: string) =>
    updateScene((s) => fitRoom({ ...s, walls: ensureWalls(s).map((w) => (w.id === wallId ? { ...w, ...patch } : w)) }), key)
  const removeWall = () => { updateScene((s) => ({ ...s, walls: ensureWalls(s).filter((w) => w.id !== wallId) })); useStore.getState().selectWall(null) }
  if (wall) {
    const L = wallLength(wall)
    return (
      <section className="sel-card">
        <div className="sel-head">
          <span className="sel-ico"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="1" /><path d="M3 9h18M3 15h18M9 3v6M15 9v6M9 15v6" /></svg></span>
          <strong className="grow">{wall.partition ? 'Partition' : 'Wall'}</strong>
          <span className="sel-badge">{L.toFixed(2)} m</span>
        </div>
        <div className="sel-group">
          <span className="sel-title">Size</span>
          <div className="row3">
            <label className="num"><span>Length</span><input type="number" step={0.05} min={0.1} value={Number(L.toFixed(3))} onChange={(e) => { const v = parseFloat(e.target.value); if (v > 0.05) updateScene((s) => fitRoom({ ...s, walls: setWallLength(ensureWalls(s), wall.id, v) }), `wall-len:${wall.id}`) }} /></label>
            <label className="num"><span>Thickness</span><input type="number" step={0.01} min={0.02} value={wall.thickness} onChange={(e) => { const v = parseFloat(e.target.value); if (v >= 0.02) patchWall({ thickness: v }, `wall-t:${wall.id}`) }} /></label>
            <label className="num"><span>Height</span><input type="number" step={0.05} min={0.3} value={wall.height} onChange={(e) => { const v = parseFloat(e.target.value); if (v >= 0.3) patchWall({ height: v }, `wall-h:${wall.id}`) }} /></label>
          </div>
          </div>
        <div className="sel-group">
          <span className="sel-title">Construction</span>
          <div className="seg">
            <button className={!wall.partition ? 'on' : ''} onClick={() => patchWall({ partition: undefined, style: undefined })}>Wall</button>
            <button className={wall.partition ? 'on' : ''} onClick={() => patchWall({ partition: true })}>Partition</button>
          </div>
          {wall.partition && (
            <div className="seg">
              {PARTITIONS.map((p) => <button key={p.id} className={(wall.style ?? 'solid') === p.id ? 'on' : ''} onClick={() => patchWall({ partition: true, style: p.id === 'solid' ? undefined : p.id })}>{p.label.replace('Frosted glass', 'Frosted').replace('Wood slats', 'Slats')}</button>)}
            </div>
          )}
        </div>
        {(wall.style ?? 'solid') === 'solid' && (
          <div className="sel-group">
            <span className="sel-title">Paint</span>
            <ColorField value={wall.color ?? scene.room.wallColor} paint={wall.paint} label="Wall paint" onChange={(hex, paint) => patchWall({ color: hex, paint }, `wall-c:${wall.id}`)} />
            {wall.color && <button className="linkbtn small plain-link" onClick={() => patchWall({ color: undefined, paint: undefined })}>Reset to room color</button>}
            <span className="sel-sub">Finish</span>
            <div className="finish-grid">
              {WALL_FINISHES.map((f) => (
                <button key={f} className={`finish ${(wall.finish ?? 'matte') === f ? 'on' : ''}`} onClick={() => patchWall({ finish: f === 'matte' ? undefined : f })} title={FINISH_HINTS[f]}>
                  <span className={`finish-ball f-${f}`} style={{ ['--c' as string]: wall.color ?? scene.room.wallColor }} />
                  <span>{FINISH_LABELS[f]}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {wall.openings.length > 0 && (
          <div className="open-card">
            <div className="open-head"><span className="sel-title">Doors & windows</span><span className="sel-badge">{wall.openings.length}</span></div>
            <ul className="open-list">
              {wall.openings.map((o, i) => {
                const items = itemsInOpening(scene.items, wall, o)
                const item = items[0]
                const kind: 'door' | 'window' | null = item ? (item.kind as 'door' | 'window') : o.type === 'door' ? 'door' : o.sill > 0.3 ? 'window' : null
                const open = openingSel === i
                const patchOpening = (patch: Partial<Pick<Opening, 'width' | 'height' | 'sill' | 'offset'>>, key: string) => {
                  const r = updateOpening(useStore.getState().scene, wall.id, i, patch)
                  if ('error' in r) return setOpenErr(r.error)
                  setOpenErr('')
                  updateScene(() => r.scene, key)
                }
                const fit = (k: 'door' | 'window', variant: string) => {
                  const r = fillOpening(useStore.getState().scene, ensureWalls(useStore.getState().scene), wall, i, k, variant)
                  if ('error' in r) return setOpenErr(r.error)
                  setOpenErr('')
                  updateScene(() => r.scene)
                }
                const num = (label: string, value: number, min: number, step: number, field: 'width' | 'height' | 'sill' | 'offset') => (
                  <label className="num"><span>{label}</span><input type="number" step={step} min={min} value={Number(value.toFixed(3))} onChange={(e) => { const v = parseFloat(e.target.value); if (!Number.isNaN(v)) patchOpening({ [field]: v }, `open-${field}:${wall.id}:${i}`) }} /></label>
                )
                return (
                  <li key={i} className={open ? 'open' : ''}>
                    <div className="open-row" onClick={() => { setOpenErr(''); selectOpening(open ? null : i) }} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && selectOpening(open ? null : i)}>
                      <span className={`open-ico ${o.type}`}>
                        {kind === 'window' || (!kind && o.sill > 0.3)
                          ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="4" width="16" height="16" rx="1" /><path d="M12 4v16M4 12h16" /></svg>
                          : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M4 21h16" /><circle cx="14.5" cy="12.5" r=".8" fill="currentColor" /></svg>}
                      </span>
                      <span className="grow"><b>{item?.name ?? (kind === 'door' ? 'Door' : kind === 'window' ? 'Window' : 'Opening')}</b><span className="muted small"> {o.width.toFixed(2)} × {o.height.toFixed(2)} m</span></span>
                      <span className="open-chev">{open ? '▾' : '▸'}</span>
                    </div>
                    {open && (
                      <div className="open-edit">
                        <div className="row3">
                          {num('Width', o.width, 0.2, 0.05, 'width')}
                          {num('Height', o.height, 0.2, 0.05, 'height')}
                          {num(kind === 'door' ? 'Threshold' : 'Sill', o.sill, 0, 0.05, 'sill')}
                        </div>
                        <label className="num"><span>Distance from wall start (m)</span><input type="number" step={0.05} value={Number(o.offset.toFixed(3))} onChange={(e) => { const v = parseFloat(e.target.value); if (!Number.isNaN(v)) patchOpening({ offset: v }, `open-offset:${wall.id}:${i}`) }} /></label>
                        {kind ? (
                          <>
                            <span className="sel-sub">Style</span>
                            {variantGroups(VARIANTS[kind] ?? []).map(([group, list]) => (
                              <div key={group} className="open-styles">
                                {group && <span className="sel-sub">{group}</span>}
                                <div className="card-grid">
                                  {list.map((v) => (
                                    <button key={v.id} className={`obj-card ${item?.variant === v.id ? 'picked' : ''}`} onClick={() => fit(kind, v.id)} title={`${v.label} · ${v.size[0]} × ${v.size[1]} m`}>
                                      <span className="obj-thumb">{thumbs[`${kind}:${v.id}`] ? <img src={thumbs[`${kind}:${v.id}`]} alt="" /> : <span className="thumb-skeleton" />}</span>
                                      <span className="obj-name">{group ? v.label.replace(`${group} `, '') : v.label}</span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </>
                        ) : (
                          <div className="seg">
                            <button onClick={() => fit('door', useStore.getState().build.doorVariant)}>Fit a door</button>
                            <button onClick={() => fit('window', useStore.getState().build.windowVariant)}>Fit a window</button>
                          </div>
                        )}
                        {item && <p className="muted small">To recolor or change the material, select the {kind} in Edit mode.</p>}
                        {openErr && <p className="error small">{openErr}</p>}
                        <button className="danger" onClick={() => { selectOpening(null); updateScene((sc) => fitRoom({ ...sc, walls: ensureWalls(sc).map((w) => (w.id === wall.id ? { ...w, openings: w.openings.filter((_, j) => j !== i) } : w)), items: sc.items.filter((x) => !items.some((y) => y.id === x.id)) })) }}>Remove {kind ?? 'opening'}</button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        <button className="danger" onClick={removeWall}>Delete {wall.partition ? 'partition' : 'wall'}</button>
      </section>
    )
  }

  if (zone) {
    const patchZone = (patch: Partial<typeof zone>, key?: string) =>
      updateScene((s) => fitRoom({ ...s, zones: (s.zones ?? []).map((z) => (z.id === zone.id ? { ...z, ...patch } : z)) }), key)
    return (
      <section className="sel-card">
        <input className="title-input" value={zone.name} onChange={(e) => patchZone({ name: e.target.value }, `zone-name:${zone.id}`)} aria-label="Room name" />
        <span className="muted small">{(zone.width * zone.depth).toFixed(1)} m² · {zone.width.toFixed(2)} × {zone.depth.toFixed(2)} m</span>
        <div className="row3">
          <label className="num"><span>Width</span><input type="number" step={0.05} min={0.3} value={zone.width} onChange={(e) => { const v = parseFloat(e.target.value); if (v >= 0.3) patchZone({ width: v }, `zone-w:${zone.id}`) }} /></label>
          <label className="num"><span>Depth</span><input type="number" step={0.05} min={0.3} value={zone.depth} onChange={(e) => { const v = parseFloat(e.target.value); if (v >= 0.3) patchZone({ depth: v }, `zone-d:${zone.id}`) }} /></label>
          <span />
        </div>
        <label className="field-label">Floor</label>
        <FloorPicker value={presetOf(zone.floorType, zone.floorColor)} swatches={swatches} onPick={(id) => { const f = FLOOR_PRESETS.find((x) => x.id === id)!; patchZone({ floorType: f.type, floorColor: f.color }) }} />
        <div className="row"><span className="muted small">Custom color</span><ColorField value={zone.floorColor} label="Floor color" onChange={(c) => patchZone({ floorColor: c }, `zone-c:${zone.id}`)} /></div>
        <button className="danger" onClick={() => { updateScene((s) => ({ ...s, zones: (s.zones ?? []).filter((z) => z.id !== zone.id) })); useStore.getState().selectZoneEdit(null) }}>Delete room</button>
      </section>
    )
  }
  return null
}

/** The base floor (under all rooms). */
function WholeFloor({ swatches }: { swatches: Record<string, string> }) {
  const room = useStore((s) => s.scene.room)
  const hasWalls = useStore((s) => !!s.scene.walls?.length)
  const updateScene = useStore((s) => s.updateScene)
  return (
    <section className="sel-card subtle">
      <strong>Base floor</strong>
      <FloorPicker value={presetOf(room.floorType, room.floorColor)} swatches={swatches} onPick={(id) => { const f = FLOOR_PRESETS.find((x) => x.id === id)!; updateScene((s: SceneData) => ({ ...s, room: { ...s.room, floorType: f.type, floorColor: f.color } })) }} />
      {hasWalls && (
        <button className="linkbtn small" onClick={async () => { if (await confirmDialog({ title: 'Remove all walls?', message: 'Every wall and partition is removed. Rooms and furniture stay. Cmd+Z undoes it.', confirmLabel: 'Remove', danger: true })) updateScene((s) => { const { walls: _w, ...rest } = s; return { ...rest, walls: [] } }) }}>
          Remove all walls
        </button>
      )}
    </section>
  )
}
