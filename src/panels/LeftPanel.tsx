import { useMemo, useRef, useState, type JSX } from 'react'
import { commonName, useStore } from '../store'
import { useShallow } from 'zustand/react/shallow'
import { Icon } from '../icons'
import { api } from '../api'
import { KIND_LABELS } from '../catalog'
import { renderItemsPreview, useThumbnails } from '../thumbnails'
import { illustrationOf, optionsFor, useIllustrations } from '../illustrations'
import { placeObject, useObjects } from '../objects'
import { ctx } from '../contextMenu'
import { itemMenu, libraryKindMenu, libraryObjectMenu } from '../menus'
import { ReferencesPanel } from './ReferencesPanel'
import { LightingPanel } from './LightingPanel'
import { BuildPanel, TOOL_HINTS } from './BuildPanel'
import { Help } from './ui'
import { CeilingPanel } from './CeilingPanel'
import { CameraPanel } from './CameraPanel'
import { GROUPS, ROOMS, ROOM_TAGS, VARIANT_GROUPS, type RoomName } from '../libraryCatalog'
import { VARIANTS, lightOf, type Group, type Item, type Kind, type Zone } from '../../shared/schema'

/** Searchable, filterable grid of library objects with 3D previews. */
function Catalog() {
  const addItem = useStore((s) => s.addItem)
  const thumbs = useThumbnails()
  const ills = useIllustrations((s) => s.list)
  const photo = (key: string) => {
    const o = optionsFor(ills, key)
    return o.length ? <img className="obj-photo" src={o[0].url} alt="" title={`${o.length} product photo${o.length === 1 ? '' : 's'}`} draggable={false} loading="lazy" /> : null
  }
  const [query, setQuery] = useState('')
  const [room, setRoom] = useState<RoomName | ''>('')
  const [type, setType] = useState('')

  const q = query.trim().toLowerCase()
  const groups = GROUPS.filter((g) => !type || g.label === type)
    .map((g) => ({
      ...g,
      kinds: g.kinds.filter(
        (k) =>
          (!room || ROOM_TAGS[k as Exclude<Kind, 'model'>].includes(room)) &&
          (!q || KIND_LABELS[k].toLowerCase().includes(q) || k.includes(q)),
      ),
    }))
    .filter((g) => g.kinds.length)
  const variantGroups = VARIANT_GROUPS.filter((g) => (!type || g.label === type) && (!room || !g.rooms.length || g.rooms.includes(room as RoomName)))
    .map((g) => ({ ...g, list: (VARIANTS[g.kind] ?? []).filter((v) => !q || v.label.toLowerCase().includes(q) || g.label.toLowerCase().includes(q)) }))
    .filter((g) => g.list.length)
  const customs = useObjects((s) => s.list).filter((o) => (!type || type === 'My objects') && (!room || o.spaces.includes(room)) && (!q || o.name.toLowerCase().includes(q) || o.category.toLowerCase().includes(q)))
  const total = groups.reduce((n, g) => n + g.kinds.length, 0) + variantGroups.reduce((n, g) => n + g.list.length, 0) + customs.length

  return (
    <>
      <div className="filter-row">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search furniture" aria-label="Search furniture" />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Filter by type">
          <option value="">All types</option>
          {[...GROUPS, ...VARIANT_GROUPS].map((g) => <option key={g.label}>{g.label}</option>)}
          <option>My objects</option>
        </select>
      </div>
      <div className="chip-row" role="group" aria-label="Filter by room">
        <button className={`fchip ${room === '' ? 'on' : ''}`} onClick={() => setRoom('')}>All rooms</button>
        {ROOMS.map((r) => (
          <button key={r} className={`fchip ${room === r ? 'on' : ''}`} onClick={() => setRoom(room === r ? '' : r)}>{r}</button>
        ))}
      </div>
      {(room || type || q) && (
        <p className="hint">
          {total} item{total === 1 ? '' : 's'}
          {' · '}<button className="linkbtn" onClick={() => { setRoom(''); setType(''); setQuery('') }}>Clear filters</button>
        </p>
      )}
      {customs.length > 0 && (
        <div>
          <label className="field-label">My objects <span className="muted">{customs.length}</span></label>
          <div className="card-grid">
            {customs.map((o) => (
              <button key={o.id} className="obj-card" {...ctx(() => libraryObjectMenu(o))} onClick={() => placeObject(o)} title={`Add ${o.name} (${o.size.map((n) => n.toFixed(2)).join(' × ')} m)`}>
                <span className="obj-thumb">{o.thumb ? <img src={o.thumb} alt="" draggable={false} /> : <span className="thumb-skeleton" />}{photo(`custom:${o.id}`)}</span>
                <span className="obj-name">{o.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {groups.map((g) => (
        <div key={g.label}>
          <label className="field-label">{g.label}</label>
          <div className="card-grid">
            {g.kinds.map((k) => (
              <button key={k} className="obj-card" onClick={() => addItem(k)} title={`Add ${KIND_LABELS[k]} (${ROOM_TAGS[k as Exclude<Kind, 'model'>].join(', ')})`}>
                <span className="obj-thumb">{thumbs[k] ? <img src={thumbs[k]} alt="" draggable={false} /> : <span className="thumb-skeleton" />}{photo(k)}</span>
                <span className="obj-name">{KIND_LABELS[k]}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      {variantGroups.map((g) => (
        <div key={g.label}>
          <label className="field-label">{g.label} <span className="muted">{g.list.length}</span></label>
          <div className="card-grid">
            {g.list.map((v) => (
              <button key={v.id} className="obj-card" onClick={() => addItem(g.kind, { variant: v.id })} title={`Add ${v.label} (${v.size.map((n) => n.toFixed(2)).join(' × ')} m)`}>
                <span className="obj-thumb">{thumbs[`${g.kind}:${v.id}`] ? <img src={thumbs[`${g.kind}:${v.id}`]} alt="" draggable={false} /> : <span className="thumb-skeleton" />}{photo(`${g.kind}:${v.id}`)}</span>
                <span className="obj-name">{v.label}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      {!groups.length && !variantGroups.length && <p className="hint">Nothing matches. Try another room or type, or ask the agent to create it with Tripo.</p>}
    </>
  )
}

const TABS = [
  { id: 'build', label: 'Build', icon: Icon.hammer },
  { id: 'ceiling', label: 'Ceiling', icon: Icon.ceiling },
  { id: 'library', label: 'Library', icon: Icon.library },
  { id: 'objects', label: 'Objects', icon: Icon.layers },
  { id: 'references', label: 'References', icon: Icon.image },
  { id: 'lighting', label: 'Lighting', icon: Icon.bulb },
  { id: 'camera', label: 'Camera', icon: Icon.camera },
] as const

/** Icon rail (like Figma or Weavy) plus the panel of the chosen tool. */
export function LeftPanel({ onOpen }: { onOpen?: () => void }) {
  const tab = useStore((s) => s.leftTab)
  const setTab = useStore((s) => s.setLeftTab)
  const counts = useStore(useShallow((s) => ({
    objects: s.scene.items.length,
    references: s.scene.references?.length ?? 0,
    lighting: s.scene.items.filter((i) => !!lightOf(i)).length,
    camera: s.scene.views?.length ?? 0,
  })))
  const current = TABS.find((t) => t.id === tab)!
  const buildTool = useStore((s) => s.buildTool)
  const ceilingMode = useStore((s) => s.ceilingMode)
  /** What the tab does, kept out of the panel body. */
  const help = tab === 'build' ? TOOL_HINTS[buildTool ?? 'select']
    : tab === 'ceiling' ? (ceilingMode === 'ceiling' ? 'Pick a room, choose a style, then set the heights. While this tab is open, ceilings show from above with their heights written on them.' : 'Choose a roof shape. The roof sits on top of your walls and hides the rooms from above unless set to Auto.')
    : tab === 'references' ? 'Pin inspiration images to rooms, or to one object (select it, then use "+ object name"). The agent follows them, and the AI render uses the ones in view. A saved camera can use its own references: set that in the Camera tab.'
    : tab === 'camera' ? 'Frame a shot you like, then save it. Saved cameras keep their lens and can be rendered one by one or all together.'
    : undefined
  return (
    <aside id="tools-panel" className="panel left">
      <nav className="rail" aria-label="Tools">
        {TABS.map((t) => {
          const n = t.id === 'library' || t.id === 'build' || t.id === 'ceiling' ? 0 : counts[t.id]
          return (
            <button key={t.id} className={`rail-btn ${tab === t.id ? 'active' : ''}`} onClick={() => { setTab(t.id); onOpen?.() }} title={t.label} aria-label={t.label} aria-pressed={tab === t.id}>
              <t.icon />
              <span className="rail-label">{t.label}</span>
              {n > 0 && <span className="rail-count">{n > 999 ? '999+' : n}</span>}
            </button>
          )
        })}
      </nav>
      <div className="panel-main">
        <header className="panel-title">
          <h3>{current.label}</h3>
          {help && <Help side="right" text={help} />}
          {tab !== 'library' && tab !== 'build' && tab !== 'ceiling' && counts[tab as 'objects'] > 0 && <span className="muted small">{counts[tab as 'objects']}</span>}
          {tab === 'library' && (
            <span className="panel-title-actions">
              <button className="small-btn" onClick={() => useStore.getState().setModelMode(true)} title="Model a new object from shapes and save it to the Library"><Icon.shapes /> Model</button>
              <button className="icon-btn" onClick={() => useStore.getState().setLibraryOpen(true)} title="Open the full-screen library" aria-label="Expand library"><Icon.expand /></button>
            </span>
          )}
        </header>
        <div className="panel-scroll">
          <div className="panel-body">{tab === 'library' ? <Library /> : tab === 'objects' ? <Objects /> : tab === 'references' ? <ReferencesPanel /> : tab === 'build' ? <BuildPanel /> : tab === 'ceiling' ? <CeilingPanel /> : tab === 'camera' ? <CameraPanel /> : <LightingPanel />}</div>
        </div>
      </div>
    </aside>
  )
}

function Library() {
  const addItem = useStore((s) => s.addItem)
  const upsertTask = useStore((s) => s.upsertTask)
  const tasks = useStore((s) => s.tasks)
  const removeTask = useStore((s) => s.removeTask)
  const tripo = useStore((s) => s.config?.tripo ?? true)
  const openSettings = useStore((s) => s.setSettingsOpen)
  const [url, setUrl] = useState('')
  const [tripoText, setTripoText] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const glbRef = useRef<HTMLInputElement>(null)
  const imgRef = useRef<HTMLInputElement>(null)

  const addModel = (modelUrl: string, name: string) => addItem('model', { modelUrl, name, size: [0, 0, 0] })

  const guard = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setError('')
    try {
      await fn()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }

  const onGlb = (f?: File) => f && guard('upload', async () => {
    const r = await api.uploadModel(f)
    addModel(r.url, f.name.replace(/\.glb$/i, ''))
  })

  const onUrl = () => guard('url', async () => {
    const r = await api.modelFromUrl(url.trim())
    addModel(r.url, r.name.replace(/\.glb$/i, '') || 'Web model')
    setUrl('')
  })

  const startTripo = (label: string, start: () => Promise<{ taskId: string }>) => guard('tripo', async () => {
    const { taskId } = await start()
    upsertTask({ id: taskId, label, status: 'queued', progress: 0 })
  })

  return (
    <>
      <Catalog />

      <div className="divider" />
      <label className="field-label">Import 3D model (.glb)</label>
      <input ref={glbRef} type="file" accept=".glb" hidden onChange={(e) => { onGlb(e.target.files?.[0]); e.target.value = '' }} />
      <button className="full" disabled={!!busy} onClick={() => glbRef.current?.click()}>
        {busy === 'upload' ? 'Uploading...' : 'Upload .glb file'}
      </button>
      <div className="row">
        <input className="grow" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && url.trim() && onUrl()} placeholder="Paste a direct .glb link" />
        <button disabled={!!busy || !url.trim()} onClick={onUrl}>{busy === 'url' ? '...' : 'Import'}</button>
      </div>

      <div className="divider" />
      <label className="field-label">Tripo Studio</label>
      {!tripo && (
        <p className="warn">Tripo Studio is not connected. <button className="linkbtn" onClick={() => openSettings(true)}>Open Settings</button></p>
      )}
      <input ref={imgRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f) startTripo(f.name, () => api.tripoFromImage(f))
      }} />
      <button className="full" disabled={!!busy || !tripo} onClick={() => imgRef.current?.click()}>Image to 3D (upload photo)</button>
      <div className="row">
        <input
          className="grow"
          value={tripoText}
          onChange={(e) => setTripoText(e.target.value)}
          placeholder="Text to 3D, e.g. green velvet armchair"
        />
        <button disabled={!!busy || !tripo || !tripoText.trim()} onClick={() => { startTripo(tripoText.trim(), () => api.tripoFromText(tripoText.trim())); setTripoText('') }}>Go</button>
      </div>
      {tasks.map((t) => (
        <div key={t.id} className="task">
          <div className="task-head">
            <span className="ellipsis">{t.label}</span>
            <span className={`status ${t.error ? 'failed' : t.status}`}>{t.error ? 'failed' : t.status}</span>
            {(t.status === 'added' || !!t.error) && <button className="x" onClick={() => removeTask(t.id)} aria-label="Dismiss">×</button>}
          </div>
          <div className="bar"><div style={{ width: `${t.progress}%` }} /></div>
          {t.error && <p className="error">{t.error}</p>}
        </div>
      ))}
      {error && <p className="error">{error}</p>}
    </>
  )
}

// Stable empty value: a new [] in a store selector re-renders forever.
const NO_ZONES: Zone[] = []

/** The scene room (zone) an item stands in, by its footprint center. */
function zoneOf(item: Item, zones: Zone[]): Zone | undefined {
  const [x, , z] = item.position
  return zones.find((zn) => Math.abs(x - zn.center[0]) <= zn.width / 2 + 0.05 && Math.abs(z - zn.center[1]) <= zn.depth / 2 + 0.05)
}

const typeOf = (k: Kind) => (k === 'model' ? 'Imported models' : GROUPS.find((g) => g.kinds.includes(k))?.label ?? 'Other')

function Objects() {
  const items = useStore((s) => s.scene.items)
  const zones = useStore((s) => s.scene.zones ?? NO_ZONES)
  const references = useStore((s) => s.scene.references)
  const withRefs = new Set((references ?? []).flatMap((r) => r.items ?? []))
  const selectedIds = useStore((s) => s.selectedIds)
  const thumbs = useThumbnails()
  const select = useStore((s) => s.select)
  const toggleSelect = useStore((s) => s.toggleSelect)
  const removeItem = useStore((s) => s.removeItem)
  const groups = useStore((s) => s.scene.groups)
  const selectedGroupId = useStore((s) => s.selectedGroupId)
  const ills = useIllustrations((s) => s.list)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')
  const [zoneId, setZoneId] = useState('')
  const [type, setType] = useState('')
  if (!items.length) return <p className="hint">The scene is empty. Ask the agent below or add furniture from the Library.</p>

  const q = filter.trim().toLowerCase()
  const rows = items.map((i) => ({ item: i, zone: zoneOf(i, zones) }))
  const types = [...new Set(rows.map((r) => typeOf(r.item.kind)))]
  const shown = rows.filter(
    ({ item, zone }) =>
      (!zoneId || (zoneId === '_none' ? !zone : zone?.id === zoneId)) &&
      (!type || typeOf(item.kind) === type) &&
      (!q || item.name.toLowerCase().includes(q) || KIND_LABELS[item.kind].toLowerCase().includes(q)),
  )
  const unzoned = zones.length > 0 && rows.some((r) => !r.zone)

  // Groups are listed once, at the position of their first member; their members go inside.
  type Row = { item: Item; zone?: Zone }
  const groupsById = new Map((groups ?? []).map((g) => [g.id, g]))
  const shownIds = new Set(shown.map((r) => r.item.id))
  const entries: ({ type: 'item'; row: Row } | { type: 'group'; group: Group; members: Row[]; zone?: Zone })[] = []
  const seenGroups = new Set<string>()
  for (const r of rows) {
    const g = r.item.groupId ? groupsById.get(r.item.groupId) : undefined
    if (!g) {
      if (shownIds.has(r.item.id)) entries.push({ type: 'item', row: r })
      continue
    }
    if (seenGroups.has(g.id)) continue
    seenGroups.add(g.id)
    const members = rows.filter((x) => x.item.groupId === g.id)
    // A group is listed when any member matches the filters (or its own name matches the search).
    if (!members.some((m) => shownIds.has(m.item.id)) && !(q && g.name.toLowerCase().includes(q))) continue
    const zoneCounts = new Map<string, number>()
    members.forEach((m) => m.zone && zoneCounts.set(m.zone.id, (zoneCounts.get(m.zone.id) ?? 0) + 1))
    const zid = [...zoneCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
    entries.push({ type: 'group', group: g, members, zone: zones.find((z) => z.id === zid) })
  }

  const itemRow = ({ item: i, zone }: Row, nested: boolean) => (
    <li
      key={i.id}
      className={`${selectedIds.includes(i.id) && !(nested && selectedGroupId) ? 'active' : ''} ${nested ? 'nested' : ''}`}
      {...ctx(() => itemMenu(i.id))}
      onClick={(e) => (e.shiftKey || e.metaKey || e.ctrlKey ? toggleSelect(i.id) : select(i.id))}
    >
      {(() => { const t = thumbs[i.variant ? `${i.kind}:${i.variant}` : i.kind] ?? thumbs[i.kind]; return t ? <img className="list-thumb" src={t} alt="" /> : <span className="list-thumb model-thumb">3D</span> })()}
      <span className="list-text">
        <span className="ellipsis">{shortName(i.name, zone)}{withRefs.has(i.id) && <span className="list-ref-badge" title="Has object references">REF</span>}</span>
        <span className="list-sub ellipsis">{[nested ? null : zone?.name, KIND_LABELS[i.kind]].filter(Boolean).join(' · ')}</span>
      </span>
      {(() => { const eff = illustrationOf(i, groups, ills); return eff ? <img className="ill-thumb" src={eff.ill.url} alt="" title={`Illustration: ${eff.ill.label ?? 'product photo'}${eff.source === 'group' ? ' (from its group)' : ''}`} loading="lazy" /> : null })()}
      <button className="x row-action" onClick={(e) => { e.stopPropagation(); removeItem(i.id) }} aria-label={`Delete ${i.name}`} title="Delete">×</button>
    </li>
  )
  // Names often start with the room ("Bedroom 1 • oak bed"); the room is shown separately, so drop it.
  const shortName = (name: string, zone?: Zone) => (zone && name.startsWith(zone.name) ? name.slice(zone.name.length).replace(/^\s*[•·:\-–]\s*/, '') || name : name)

  return (
    <>
      <div className="filter-row">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter objects" aria-label="Filter objects" />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Filter by type">
          <option value="">All types</option>
          {types.map((t) => <option key={t}>{t}</option>)}
        </select>
      </div>
      {zones.length > 0 && (
        <div className="chip-row" role="group" aria-label="Filter by room">
          <button className={`fchip ${zoneId === '' ? 'on' : ''}`} onClick={() => setZoneId('')}>All rooms</button>
          {zones.map((z) => (
            <button key={z.id} className={`fchip ${zoneId === z.id ? 'on' : ''}`} onClick={() => setZoneId(zoneId === z.id ? '' : z.id)}>
              {z.name} <span className="muted">{rows.filter((r) => r.zone?.id === z.id).length}</span>
            </button>
          ))}
          {unzoned && <button className={`fchip ${zoneId === '_none' ? 'on' : ''}`} onClick={() => setZoneId(zoneId === '_none' ? '' : '_none')}>No room</button>}
        </div>
      )}
      <div className="row list-actions">
        <span className="hint grow">{shown.length} of {items.length}{groups?.length ? ` · ${groups.length} group${groups.length === 1 ? '' : 's'}` : ''}</span>
        <button
          className="small-btn"
          disabled={!shown.length}
          onClick={() => {
            const st = useStore.getState()
            if (shown.length === items.length) return st.selectAll()
            st.select(null)
            shown.forEach((r) => st.toggleSelect(r.item.id))
          }}
          title="Select the listed objects (Cmd/Ctrl+A selects everything)"
        >
          Select {shown.length === items.length ? 'all' : 'these'}
        </button>
      </div>
      <GroupSuggestions rows={rows} />
      <ul className="list">
        {entries.map((e) =>
          e.type === 'group' ? (
            <GroupRow
              key={e.group.id}
              group={e.group}
              members={e.members}
              zone={e.zone}
              expanded={expanded.has(e.group.id)}
              onToggle={() => setExpanded((x) => { const n = new Set(x); n.has(e.group.id) ? n.delete(e.group.id) : n.add(e.group.id); return n })}
              renderItem={(r) => itemRow(r, true)}
            />
          ) : (
            itemRow(e.row, false)
          ),
        )}
      </ul>
      {!shown.length && <p className="hint">No objects match these filters.</p>}
    </>
  )
}

/** One row for a group: preview of all members, name, count; expands to its members. */
function GroupRow({ group, members, zone, expanded, onToggle, renderItem }: {
  group: Group
  members: { item: Item; zone?: Zone }[]
  zone?: Zone
  expanded: boolean
  onToggle: () => void
  renderItem: (r: { item: Item; zone?: Zone }) => JSX.Element
}) {
  const selected = useStore((s) => s.selectedGroupId === group.id)
  const partly = useStore((s) => !s.selectedGroupId && members.some((m) => s.selectedIds.includes(m.item.id)))
  const preview = useMemo(() => renderItemsPreview(members.map((m) => m.item)), [members])
  return (
    <>
      <li className={`group-row ${selected ? 'active' : partly ? 'partly' : ''}`} onClick={() => useStore.getState().selectGroup(group.id)} {...ctx(() => itemMenu(members[0].item.id))}>
        <button className="disclosure" aria-expanded={expanded} aria-label={expanded ? 'Collapse group' : 'Expand group'} onClick={(e) => { e.stopPropagation(); onToggle() }}>
          {expanded ? '▾' : '▸'}
        </button>
        <img className="list-thumb" src={preview} alt="" />
        <span className="list-text">
          <span className="ellipsis">{group.name}</span>
          <span className="list-sub ellipsis">{[zone?.name, `Group · ${members.length} parts`].filter(Boolean).join(' · ')}</span>
        </span>
        {group.illustration && <img className="ill-thumb" src={group.illustration.url} alt="" title={`Group illustration: ${group.illustration.label ?? 'product photo'}`} />}
        <button
          className="x row-action"
          title="Delete group"
          aria-label={`Delete ${group.name}`}
          onClick={(e) => { e.stopPropagation(); const st = useStore.getState(); st.selectGroup(group.id); st.removeSelection() }}
        >×</button>
      </li>
      {expanded && members.map((m) => renderItem(m))}
    </>
  )
}

/** Proposes groups for runs of similar items, e.g. "Lam đứng 01" ... "Lam đứng 11". */
function GroupSuggestions({ rows }: { rows: { item: Item; zone?: Zone }[] }) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const clusters = useMemo(() => {
    const byKey = new Map<string, Item[]>()
    for (const { item, zone } of rows) {
      if (item.groupId) continue
      // Same name once numbers are removed, same kind, same room.
      const key = `${zone?.id ?? ''}|${item.kind}|${item.name.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()}`
      if (!/#/.test(key)) continue
      byKey.set(key, [...(byKey.get(key) ?? []), item])
    }
    return [...byKey.entries()].filter(([, list]) => list.length >= 3).map(([key, list]) => ({ key, list, name: commonName(list.map((i) => i.name)) || list[0].name }))
  }, [rows])
  const visible = clusters.filter((c) => !dismissed.has(c.key))
  if (!visible.length) return null
  return (
    <div className="group-suggest">
      {visible.slice(0, 4).map((c) => (
        <div key={c.key} className="group-suggest-row">
          <span className="ellipsis">Group <strong>{c.list.length}</strong> × “{c.name}”?</span>
          <button
            className="small-btn primary"
            onClick={() => {
              const st = useStore.getState()
              st.select(null)
              c.list.forEach((i) => useStore.getState().toggleSelect(i.id))
              useStore.getState().groupSelection(c.name)
            }}
          >
            Group
          </button>
          <button className="x" title="Dismiss" onClick={() => setDismissed((d) => new Set(d).add(c.key))}>×</button>
        </div>
      ))}
    </div>
  )
}
