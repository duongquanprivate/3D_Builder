import { ctx } from '../contextMenu'
import { libraryKindMenu, libraryObjectMenu } from '../menus'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { useThumbnails, sampleItem } from '../thumbnails'
import { catalogEntries, ROOMS, SECTIONS, type CatalogEntry, type RoomName } from '../libraryCatalog'
import { itemSlots, partStyle, type Role } from '../catalog'
import { optionsFor, useIllustrations } from '../illustrations'
import { placeObject, useCollections, useObjects, type CustomObjectMeta } from '../objects'
import { useMaterials } from '../materials'
import { Sphere } from './MaterialEditor'
import { LibraryPhotos } from './IllustrationPicker'
import { ProductPreview } from './ProductPreview'
import { Icon } from '../icons'
import { openInModelMode } from '../modelStudio'
import { choiceDialog, confirmDialog, promptDialog } from '../dialogs'

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
type Sel = { type: 'product'; entry: CatalogEntry } | { type: 'custom'; obj: CustomObjectMeta }

/** Full-screen library: browse every product, see its properties and manage its shared product photos. */
export function LibraryBrowser() {
  const open = useStore((s) => s.libraryOpen)
  const focus = useStore((s) => s.libraryFocus)
  const setOpen = useStore((s) => s.setLibraryOpen)
  const thumbs = useThumbnails()
  const ills = useIllustrations((s) => s.list)
  const customs = useObjects((s) => s.list)
  const [collection, setCollection] = useState('')
  const [section, setSection] = useState<string>('')
  const [room, setRoom] = useState<RoomName | ''>('')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<Sel | null>(null)
  const entries = useMemo(() => catalogEntries(), [])
  useEffect(() => {
    if (!open) return
    if (!ills.length) useIllustrations.getState().load().catch(() => {})
    if (focus) {
      const e = entries.find((x) => x.key === focus)
      const c = customs.find((x) => `custom:${x.id}` === focus)
      setSel(e ? { type: 'product', entry: e } : c ? { type: 'custom', obj: c } : null)
    }
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, focus])
  if (!open) return null

  const fq = fold(q.trim())
  const shownProducts = entries.filter((e) => (!section || e.section === section) && (!room || e.rooms.includes(room)) && (!fq || fold(`${e.label} ${e.section} ${e.collection ?? ''} ${e.kind}`).includes(fq)))
  const shownCustoms = customs.filter((o) => (!section || section === 'My objects') && (!collection || o.collection === collection) && (!room || o.spaces.includes(room)) && (!fq || fold(`${o.name} ${o.category}`).includes(fq)))
  const count = (sec: string) => (sec === 'My objects' ? customs.length : entries.filter((e) => e.section === sec).length)
  const photoCount = (key: string) => optionsFor(ills, key).length
  const selKey = sel ? (sel.type === 'product' ? sel.entry.key : `custom:${sel.obj.id}`) : ''

  const card = (key: string, label: string, thumb: string | undefined, sub: string, onSelect: () => void) => {
    const photo = optionsFor(ills, key)[0]
    return (
      <button key={key} className={`lib-card ${selKey === key ? 'on' : ''}`} {...ctx(() => {
        onSelect()
        const own = key.startsWith('custom:') ? customs.find((c) => `custom:${c.id}` === key) : undefined
        return own ? libraryObjectMenu(own) : libraryKindMenu(label, () => addSelected(key))
      })} onClick={onSelect} onDoubleClick={() => addSelected(key)} title={`${label} (double-click to add)`}>
        <span className="lib-thumb">
          {thumb ? <img src={thumb} alt="" draggable={false} /> : <span className="thumb-skeleton" />}
          {photo && <img className="obj-photo" src={photo.url} alt="" loading="lazy" />}
        </span>
        <span className="lib-name ellipsis">{label}</span>
        <span className="muted small ellipsis">{sub}</span>
      </button>
    )
  }
  function addSelected(key: string) {
    const e = entries.find((x) => x.key === key)
    if (e) useStore.getState().addItem(e.kind, e.variant ? { variant: e.variant } : {})
    const c = customs.find((x) => `custom:${x.id}` === key)
    if (c) placeObject(c)
    setOpen(false)
  }
  const sizeText = (s: number[]) => s.map((n) => `${Math.round(n * 100)}`).join(' × ') + ' cm'

  return (
    <div className="modal-backdrop lib-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="lib-browser" role="dialog" aria-modal="true" aria-label="Library">
        <aside className="lib-side">
          <h3>Library</h3>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" aria-label="Search products" autoFocus />
          <nav className="lib-sections">
            <button className={section === '' ? 'on' : ''} onClick={() => setSection('')}>All <span className="muted">{entries.length + customs.length}</span></button>
            <button className={section === 'My objects' ? 'on' : ''} onClick={() => setSection('My objects')}>My objects <span className="muted">{customs.length}</span></button>
            {SECTIONS.map((s) => <button key={s} className={section === s ? 'on' : ''} onClick={() => setSection(s)}>{s} <span className="muted">{count(s)}</span></button>)}
          </nav>
          <CollectionsBar value={collection} onChange={setCollection} />
          <span className="field-label">Room</span>
          <div className="chip-row">
            <button className={`fchip ${room === '' ? 'on' : ''}`} onClick={() => setRoom('')}>Any</button>
            {ROOMS.map((r) => <button key={r} className={`fchip ${room === r ? 'on' : ''}`} onClick={() => setRoom(room === r ? '' : r)}>{r}</button>)}
          </div>
          <button className="primary full lib-model-btn" onClick={() => { setOpen(false); useStore.getState().setModelMode(true) }}><Icon.shapes /> Model a new object</button>
        </aside>

        <main className="lib-main">
          <header className="lib-main-head">
            <span className="muted">{shownProducts.length + shownCustoms.length} products</span>
            <span className="spacer" />
            <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close library" title="Close (Esc)">✕</button>
          </header>
          <div className="lib-scroll">
            {shownCustoms.length > 0 && (
              <>
                <h4 className="lib-sec-title">My objects</h4>
                <div className="lib-grid">
                  {shownCustoms.map((o) => card(`custom:${o.id}`, o.name, o.thumb, `${o.category} · ${photoCount(`custom:${o.id}`)} photos`, () => setSel({ type: 'custom', obj: o })))}
                </div>
              </>
            )}
            {[...new Set(shownProducts.map((e) => e.section))].map((sec) => (
              <section key={sec}>
                <h4 className="lib-sec-title">{sec}</h4>
                <div className="lib-grid">
                  {shownProducts.filter((e) => e.section === sec).map((e) => card(e.key, e.label, thumbs[e.key] ?? thumbs[e.kind], `${e.collection ? `${e.collection} · ` : ''}${photoCount(e.key)} photos`, () => setSel({ type: 'product', entry: e })))}
                </div>
              </section>
            ))}
            {!shownProducts.length && !shownCustoms.length && <p className="hint">Nothing matches. Try another word or section.</p>}
          </div>
        </main>

        <aside className="lib-detail">
          {sel ? <Detail key={selKey} sel={sel} onAdd={() => addSelected(selKey)} sizeText={sizeText} /> : (
            <div className="lib-empty">
              <Icon.library />
              <p>Select a product to see its properties and manage its product photos.</p>
              <p className="hint">Product photos are shared by every project. The AI render uses them so each object looks like the real product.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

const collectionName = (id: string) => useCollections.getState().list.find((c) => c.id === id)?.name ?? id
/** Filter by collection, plus create, import, export and rescan. */
function CollectionsBar({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const cols = useCollections((s) => s.list)
  const warnings = useCollections((s) => s.warnings)
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const run = async (fn: () => Promise<string | void>) => {
    setMsg('')
    try { setMsg((await fn()) || '') } catch (e: any) { setMsg(e.message) }
  }
  const current = cols.find((c) => c.id === value)
  const onFile = (f?: File) => run(async () => {
    if (!f) return
    const st = useCollections.getState()
    try {
      const r = await st.importZip(f)
      return `Imported "${r.collection.name}" (${r.collection.count} objects)`
    } catch (e: any) {
      if (e.status !== 409) throw e
      const choice = await choiceDialog({ title: 'This collection already exists', message: `${e.message}.\n\nReplace it (the old one goes to collections/.trash) or keep both by importing a copy.`, choices: [{ id: 'copy', label: 'Import as copy' }, { id: 'replace', label: 'Replace', danger: true }] })
      if (!choice) return 'Import cancelled'
      const replace = choice === 'replace'
      const r = await st.importZip(f, replace ? 'replace' : 'copy')
      return `Imported "${r.collection.name}" (${r.collection.count} objects)`
    }
  })
  return (
    <>
      <span className="field-label">Collection</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Filter by collection">
        <option value="">All collections</option>
        {cols.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.count})</option>)}
      </select>
      <div className="row">
        <button className="small-btn" onClick={async () => { const n = await promptDialog({ title: 'New collection', label: 'Collection name', confirmLabel: 'Create' }); if (n) run(async () => { await useCollections.getState().create(n) }) }}>New</button>
        <button className="small-btn" onClick={() => fileRef.current?.click()}>Import</button>
        <button className="small-btn" disabled={!current} onClick={() => current && window.open(`/api/collections/${current.id}/export`)} title={current ? `Export ${current.name} as a .zip` : 'Pick a collection to export'}>Export</button>
        <button className="small-btn" onClick={() => run(async () => { await useCollections.getState().rescan(); return 'Collections reloaded' })} title="Read the collections folder again">Rescan</button>
      </div>
      <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = '' }} />
      {msg && <p className="hint">{msg}</p>}
      {warnings.length > 0 && <details className="hint"><summary>{warnings.length} skipped</summary>{warnings.map((w) => <div key={w}>{w}</div>)}</details>}
    </>
  )
}
function Detail({ sel, onAdd, sizeText }: { sel: Sel; onAdd: () => void; sizeText: (s: number[]) => string }) {
  useMaterials((s) => s.list)
  const [busy, setBusy] = useState(false)
  if (sel.type === 'custom') {
    const o = sel.obj
    const editable = useCollections.getState().list.find((c) => c.id === o.collection)?.editable !== false
    return (
      <div className="lib-detail-body">
        <div className="lib-preview"><ProductPreview glb={o.glb} /></div>
        <h3>{o.name}</h3>
        <dl className="lib-props">
          <dt>Collection</dt><dd>{collectionName(o.collection)}</dd>
          <dt>Type</dt><dd>{o.category}</dd>
          <dt>Spaces</dt><dd>{o.spaces.join(', ')}</dd>
          <dt>Size</dt><dd>{sizeText(o.size)}</dd>
          <dt>Parts</dt><dd>{o.slots.length ? o.slots.join(', ') : '—'}</dd>
          <dt>Updated</dt><dd>{new Date(o.updatedAt).toLocaleString()}</dd>
        </dl>
        <div className="row">
          <button className="primary grow" onClick={onAdd}>Add to scene</button>
          {editable && <button className="grow" onClick={() => { useStore.getState().setLibraryOpen(false); openInModelMode(o.id) }}>Edit in Model mode</button>}
        </div>
        <span className="field-label">Product photos</span>
        <LibraryPhotos productKey={`custom:${o.id}`} />
        {editable && <button className="linkbtn danger-text small" disabled={busy} onClick={async () => {
          if (!(await confirmDialog({ title: `Delete "${o.name}"?`, message: 'It is removed from the library. Objects already placed in projects keep working only in projects that were exported.', confirmLabel: 'Delete', danger: true }))) return
          setBusy(true)
          try { await useObjects.getState().remove(o.id) } finally { setBusy(false) }
        }}>Delete this object</button>}
      </div>
    )
  }
  const e = sel.entry
  const item = sampleItem(e.kind, e.variant)
  const slots = itemSlots(item)
  return (
    <div className="lib-detail-body">
      <div className="lib-preview"><ProductPreview item={item} /></div>
      <h3>{e.label}</h3>
      <dl className="lib-props">
        <dt>Section</dt><dd>{e.section}{e.collection ? ` · ${e.collection}` : ''}</dd>
        <dt>Default size</dt><dd>{sizeText(e.size)} <span className="muted">(W × H × D)</span></dd>
        <dt>Rooms</dt><dd>{e.rooms.join(', ')}</dd>
      </dl>
      <span className="field-label">Parts and default materials</span>
      <div className="lib-parts">
        {slots.map((s) => {
          const st = partStyle(item, s.slot as Role)
          return (
            <div key={s.slot} className="lib-part"><Sphere style={st} size={26} /><span className="grow">{s.label}</span><span className="muted small">{st.material}</span></div>
          )
        })}
      </div>
      <p className="hint">Change materials per object after adding it: select it and click a part's sphere.</p>
      <button className="primary full" onClick={onAdd}>Add to scene</button>
      <span className="field-label">Product photos (all projects)</span>
      <LibraryPhotos productKey={e.key} />
    </div>
  )
}
