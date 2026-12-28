import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { useStore } from '../store'
import { setSun, SunControls } from './SunControls'
import { CIRCUITS, DEFAULT_LIGHTING, lightOf, newId, type Circuit, type Daylight, type Item, type LightSpec, type LightingSettings, type SceneData, type Zone } from '../../shared/schema'
import { FIXTURE_KINDS, KIND_LABELS } from '../catalog'
import { accentSpots, coveStrips, downlightGrid, effectiveLumens, kelvinToHex, pictureLights } from '../lighting'
import { useThumbnails } from '../thumbnails'
import { Icon } from '../icons'
import { confirmDialog, promptDialog } from '../dialogs'

export const CIRCUIT_LABELS: Record<Circuit, string> = {
  general: 'General', accent: 'Accent', ambient: 'Ambient / cove', task: 'Task', decorative: 'Decorative',
}

const DAYLIGHT: { id: Daylight; label: string; icon: () => JSX.Element }[] = [
  { id: 'day', label: 'Day', icon: Icon.sun },
  { id: 'dusk', label: 'Dusk', icon: Icon.sunset },
  { id: 'night', label: 'Night', icon: Icon.moon },
]

type Fixture = { item: Item; spec: LightSpec }

const inZone = (z: Zone | undefined, i: Item) =>
  !z || (Math.abs(i.position[0] - z.center[0]) <= z.width / 2 + 0.05 && Math.abs(i.position[2] - z.center[1]) <= z.depth / 2 + 0.05)

/** Color swatch of a scene: warm and bright where its circuits are high. */
function sceneSwatch(levels: Record<Circuit, number>) {
  const avg = CIRCUITS.reduce((n, c) => n + levels[c], 0) / CIRCUITS.length
  const a = 0.25 + (avg / 100) * 0.75
  const accent = levels.accent / 100, ambient = levels.ambient / 100
  return `radial-gradient(circle at 35% 30%, rgba(255,226,170,${a}) 0%, rgba(240,160,80,${0.25 + accent * 0.6}) 45%, rgba(120,70,40,${0.35 + ambient * 0.4}) 100%)`
}

export function LightingPanel() {
  const lighting = useStore((s) => s.scene.lighting) ?? DEFAULT_LIGHTING
  const items = useStore((s) => s.scene.items)
  const zones = useStore((s) => s.scene.zones) ?? NO_ZONES
  const updateScene = useStore((s) => s.updateScene)
  const select = useStore((s) => s.select)
  const selectedIds = useStore((s) => s.selectedIds)
  const [zoneId, setZoneId] = useState('')
  const [editScene, setEditScene] = useState(false)
  const [openKinds, setOpenKinds] = useState<Set<string>>(new Set())
  const [msg, setMsg] = useState('')
  const zone = zones.find((z) => z.id === zoneId)
  const active = lighting.scenes.find((s) => s.id === lighting.activeScene) ?? lighting.scenes[0]

  const setLighting = (fn: (l: LightingSettings) => LightingSettings, key?: string) =>
    updateScene((s) => ({ ...s, lighting: fn(s.lighting ?? DEFAULT_LIGHTING) }), key)

  const fixtures: Fixture[] = useMemo(
    () => items.filter((i) => inZone(zone, i)).map((i) => ({ item: i, spec: lightOf(i)! })).filter((f) => !!f.spec),
    [items, zone],
  )
  const lmOn = Math.round(fixtures.reduce((n, f) => n + effectiveLumens(f.spec, lighting), 0))
  const anyOn = fixtures.some((f) => f.spec.on)
  const avgDim = fixtures.length ? Math.round(fixtures.reduce((n, f) => n + f.spec.dim, 0) / fixtures.length) : 100
  const onFixtures = fixtures.filter((f) => f.spec.on)
  const avgKelvin = onFixtures.length ? onFixtures.reduce((n, f) => n + f.spec.kelvin, 0) / onFixtures.length : 2700

  // Changes to many lights at once (a room or a kind), as one undo step.
  const patchLights = (ids: Set<string>, patch: Partial<LightSpec>, key?: string) =>
    updateScene((s) => ({ ...s, items: s.items.map((i) => (ids.has(i.id) ? { ...i, light: { ...i.light, ...patch } } : i)) }), key)
  const roomIds = new Set(fixtures.map((f) => f.item.id))

  const byKind = useMemo(() => {
    const m = new Map<Item['kind'], Fixture[]>()
    for (const f of fixtures) m.set(f.item.kind, [...(m.get(f.item.kind) ?? []), f])
    return [...m.entries()]
  }, [fixtures])

  const addScene = async () => {
    const name = (await promptDialog({ title: 'New lighting scene', label: 'Scene name', defaultValue: 'My scene', confirmLabel: 'Create', maxLength: 40 }))?.trim()
    if (!name) return
    const id = newId('ls')
    setLighting((l) => ({ ...l, scenes: [...l.scenes, { id, name: name.slice(0, 40), levels: { ...active.levels } }], activeScene: id }))
    setEditScene(true)
  }

  return (
    <div className="lighting-panel">
      {/* Room scope + master card (Philips Hue style) */}
      <div className="light-room" style={{ background: anyOn ? `linear-gradient(135deg, ${kelvinToHex(avgKelvin)}33, transparent 70%), var(--panel2)` : undefined }}>
        <div className="row">
          {zones.length > 0 ? (
            <select className="grow room-select" value={zoneId} onChange={(e) => setZoneId(e.target.value)} aria-label="Room">
              <option value="">All rooms</option>
              {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
            </select>
          ) : <strong className="grow">Whole space</strong>}
          <button
            className={`power ${anyOn ? 'on' : ''}`}
            disabled={!fixtures.length}
            onClick={() => patchLights(roomIds, { on: !anyOn })}
            title={anyOn ? 'Turn all lights here off' : 'Turn all lights here on'}
            aria-pressed={anyOn}
          >
            <Icon.power />
          </button>
        </div>
        <span className="muted small">{fixtures.length} light{fixtures.length === 1 ? '' : 's'} · {lmOn.toLocaleString()} lm on</span>
        <input
          type="range" min={0} max={100} step={5} value={avgDim} disabled={!fixtures.length}
          onChange={(e) => patchLights(roomIds, { dim: Number(e.target.value) }, `room-dim:${zoneId}`)}
          aria-label="Dim all lights here" title={`Dimmer for all lights here: ${avgDim}%`}
          style={{ accentColor: kelvinToHex(avgKelvin) }}
        />
      </div>

      <div className="light-world">
        <div className="segmented wide icon-seg" role="radiogroup" aria-label="Daylight">
          {DAYLIGHT.map((d) => (
            <button key={d.id} role="radio" aria-checked={lighting.daylight === d.id} className={lighting.daylight === d.id ? 'active' : ''} onClick={() => setSun({ time: d.id === 'day' ? 10.5 : d.id === 'dusk' ? 17.6 : 20.5 })} title={d.label}>
              <d.icon /> {d.label}
            </button>
          ))}
        </div>
        <label className="exposure" title="Overall brightness of electric light">
          <span className="muted small">Exposure</span>
          <input type="range" min={0.25} max={4} step={0.05} value={lighting.exposure} onChange={(e) => setLighting((l) => ({ ...l, exposure: Number(e.target.value) }), 'exposure')} />
          <span className="muted small tabular">×{lighting.exposure.toFixed(1)}</span>
        </label>
      </div>

      <div className="section-label"><span>Sun & sky</span></div>
      <SunControls />
      <div className="section-label">
        <span>Scenes</span>
        <AddMenu zone={zone} selectedIds={selectedIds} onDone={setMsg} />
      </div>
      <div className="scene-tiles">
        {lighting.scenes.map((s) => (
          <button
            key={s.id}
            className={`scene-tile ${s.id === active.id ? 'on' : ''}`}
            onClick={() => (s.id === active.id ? setEditScene((v) => !v) : setLighting((l) => ({ ...l, activeScene: s.id })))}
            title={s.id === active.id ? 'Click to edit its levels' : `Switch to ${s.name}`}
          >
            <span className="scene-swatch" style={{ background: sceneSwatch(s.levels) }} />
            <span className="ellipsis">{s.name}</span>
          </button>
        ))}
        <button className="scene-tile add" onClick={addScene} title="New scene from the current levels"><Icon.plus /><span>New</span></button>
      </div>
      {editScene && (
        <div className="scene-edit">
          <div className="row">
            <strong className="grow small">{active.name}: levels per circuit</strong>
            {lighting.scenes.length > 1 && (
              <button className="linkbtn" onClick={async () => {
                if (!(await confirmDialog({ title: `Delete the scene "${active.name}"?`, confirmLabel: 'Delete', danger: true }))) return
                setLighting((l) => {
                  const scenes = l.scenes.filter((x) => x.id !== active.id)
                  return { ...l, scenes, activeScene: scenes[0].id }
                })
              }}>Delete scene</button>
            )}
          </div>
          {CIRCUITS.map((c) => (
            <label key={c} className="circuit-row">
              <span className="circuit-name">{CIRCUIT_LABELS[c]} <span className="muted">{fixtures.filter((f) => f.spec.circuit === c).length}</span></span>
              <input type="range" min={0} max={100} step={5} value={active.levels[c]} onChange={(e) => setLighting((l) => ({ ...l, scenes: l.scenes.map((x) => (x.id === active.id ? { ...x, levels: { ...x.levels, [c]: Number(e.target.value) } } : x)) }), `level:${active.id}:${c}`)} aria-label={`${CIRCUIT_LABELS[c]} level`} />
              <span className="circuit-val">{active.levels[c]}%</span>
            </label>
          ))}
        </div>
      )}
      {msg && <p className="hint">{msg} · <button className="linkbtn" onClick={() => { useStore.getState().undo(); setMsg('') }}>Undo</button></p>}

      <div className="section-label"><span>Lights</span></div>
      {byKind.map(([kind, list]) => {
        const ids = new Set(list.map((f) => f.item.id))
        const on = list.filter((f) => f.spec.on)
        const lm = list.reduce((n, f) => n + effectiveLumens(f.spec, lighting), 0)
        const open = openKinds.has(kind) || list.length === 1
        const k = on.length ? Math.round(on.reduce((n, f) => n + f.spec.kelvin, 0) / on.length) : list[0].spec.kelvin
        const lvl = list[0].spec.lumens ? Math.round((lm / list.reduce((n, f) => n + f.spec.lumens, 0)) * 100) : 0
        return (
          <div key={kind} className={`light-kind ${on.length ? 'on' : ''}`} style={on.length ? { ['--glow' as string]: kelvinToHex(k) } : undefined}>
            <div className="light-kind-head" onClick={() => list.length > 1 && setOpenKinds((x) => { const n = new Set(x); n.has(kind) ? n.delete(kind) : n.add(kind); return n })}>
              <KindThumb kind={kind} />
              <span className="list-text">
                <span className="ellipsis">{KIND_LABELS[kind]}{list.length > 1 ? ` ×${list.length}` : ''}</span>
                <span className="list-sub ellipsis">{on.length ? `${on.length === list.length ? 'On' : `${on.length} on`} · ${lvl}% · ${k}K` : 'Off'} · {CIRCUIT_LABELS[list[0].spec.circuit]}</span>
              </span>
              <button className={`power small ${on.length ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); patchLights(ids, { on: !on.length }) }} aria-pressed={!!on.length} title={on.length ? 'Turn off' : 'Turn on'}><Icon.power /></button>
            </div>
            {open && (
              <ul className="light-items">
                {list.map(({ item, spec }) => (
                  <li key={item.id} className={selectedIds.includes(item.id) ? 'active' : ''} onClick={() => select(item.id)}>
                    <span className="light-dot" style={{ background: spec.on ? kelvinToHex(spec.kelvin) : 'transparent', borderColor: kelvinToHex(spec.kelvin) }} />
                    <span className="ellipsis grow">{item.name.replace(/^.*?•\s*/, '')}</span>
                    <span className="muted small tabular">{Math.round(effectiveLumens(spec, lighting))} lm</span>
                    <button className={`light-toggle ${spec.on ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); useStore.getState().updateItem(item.id, { light: { ...item.light, on: !spec.on } }) }} aria-pressed={spec.on}>{spec.on ? 'On' : 'Off'}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
      {!fixtures.length && <p className="hint">No lights {zone ? `in ${zone.name}` : 'yet'}. Use <strong>+ Add</strong>.</p>}
    </div>
  )
}

const NO_ZONES: Zone[] = []

function KindThumb({ kind }: { kind: Item['kind'] }) {
  const thumbs = useThumbnails()
  return thumbs[kind] ? <img className="list-thumb" src={thumbs[kind]} alt="" /> : <span className="list-thumb" />
}

/** One menu for everything that adds light: layouts first, then single fixtures (like Magnific's "+ Add"). */
function AddMenu({ zone, selectedIds, onDone }: { zone?: Zone; selectedIds: string[]; onDone: (msg: string) => void }) {
  const [open, setOpen] = useState(false)
  const [spacing, setSpacing] = useState(1.2)
  const ref = useRef<HTMLDivElement>(null)
  const thumbs = useThumbnails()
  const updateScene = useStore((s) => s.updateScene)
  const addItem = useStore((s) => s.addItem)
  const items = useStore((s) => s.scene.items)
  const targets = selectedIds.filter((id) => { const i = items.find((x) => x.id === id); return i && !lightOf(i) })
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  const apply = (label: string, fn: (s: SceneData) => { added: Item[]; removed?: string[]; skipped?: number }) => {
    let r = { added: 0, removed: 0, skipped: 0 }
    updateScene((s) => {
      const out = fn(s)
      r = { added: out.added.length, removed: out.removed?.length ?? 0, skipped: out.skipped ?? 0 }
      return { ...s, items: [...s.items.filter((i) => !out.removed?.includes(i.id)), ...out.added] }
    })
    onDone(`${label}: added ${r.added}${r.removed ? `, replaced ${r.removed}` : ''}${r.skipped ? `, ${r.skipped} already lit` : ''}`)
    setOpen(false)
  }
  const where = zone ? zone.name : 'the room'

  return (
    <div className="menu-anchor panel-wide" ref={ref}>
      <button className={`add-btn ${open ? 'active' : ''}`} onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}><Icon.plus /> Add</button>
      {open && (
        <div className="menu add-menu" role="menu">
          <span className="menu-title">Layouts for {where}</span>
          <div className="menu-item">
            <Icon.grid />
            <span className="grow">
              <strong>Downlight grid</strong>
              <span className="muted small">Even ceiling lights, 0.6 m from walls. Replaces existing downlights here.</span>
              <span className="row inline">
                <span className="muted small">every</span>
                <input type="number" min={0.6} max={4} step={0.1} value={spacing} onChange={(e) => setSpacing(Number(e.target.value) || 1.2)} aria-label="Spacing in meters" />
                <span className="muted small">m</span>
                <button className="small-btn primary" onClick={() => apply('Downlights', (s) => downlightGrid(s, zone, { spacing }))}>Place</button>
              </span>
            </span>
          </div>
          <button className="menu-item" onClick={() => apply('Cove LED', (s) => coveStrips(s, zone))}>
            <Icon.cove /><span><strong>Cove LED</strong><span className="muted small">Strips along every wall, shining up at the ceiling</span></span>
          </button>
          <button className="menu-item" onClick={() => apply('Picture lights', (s) => pictureLights(s))}>
            <Icon.frame /><span><strong>Light all pictures</strong><span className="muted small">A picture light above each artwork</span></span>
          </button>
          <button className="menu-item" disabled={!targets.length} onClick={() => apply('Accent spots', (s) => accentSpots(s, targets))}>
            <Icon.target /><span><strong>Accent spot on selection{targets.length ? ` (${targets.length})` : ''}</strong><span className="muted small">{targets.length ? 'A ceiling spot aimed at each selected object' : 'Select objects in the 3D view first'}</span></span>
          </button>
          <span className="menu-title">Single fixture</span>
          <div className="fixture-grid">
            {FIXTURE_KINDS.map((k) => (
              <button key={k} className="fixture-pick" onClick={() => { addItem(k); setOpen(false) }} title={`Add ${KIND_LABELS[k]}`}>
                {thumbs[k] ? <img src={thumbs[k]} alt="" /> : <span />}
                <span className="ellipsis">{KIND_LABELS[k]}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
