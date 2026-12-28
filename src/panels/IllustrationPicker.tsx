import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { uploadReference } from '../references'
import {
  illustrationOf, libraryEntry, optionsFor, previewBrandPage, productKey, searchBrand, searchStock, toIllustration, useIllustrations, type BrandCandidate, type BrandPreview, type BrandProduct, type StockHit,
} from '../illustrations'
import { hasIllustrations, queryFor, type LibraryIllustration } from '../../shared/illustrations'
import type { Illustration, Item } from '../../shared/schema'
import { confirmDialog } from '../dialogs'

/** "Photo: Jane Doe · CC BY 4.0" with a link to the source page. */
function Credit({ e }: { e?: LibraryIllustration }) {
  if (!e) return <span className="muted small">Uploaded to this project</span>
  if (e.provider === 'upload') return <span className="muted small">Your upload</span>
  if (e.provider === 'brand') {
    return (
      <span className="muted small ellipsis" title={e.title}>
        Photo: {e.sourceUrl ? <a className="link" href={e.sourceUrl} target="_blank" rel="noreferrer noopener">{e.brand ?? 'brand'}{e.product ? ` · ${e.product}` : ''}</a> : e.brand}
      </span>
    )
  }
  const text = [e.creator, e.license].filter(Boolean).join(' · ')
  return (
    <span className="muted small ellipsis" title={`${e.title}${text ? ` (${text})` : ''}`}>
      Photo: {e.sourceUrl ? <a className="link" href={e.sourceUrl} target="_blank" rel="noreferrer noopener">{text || 'source'}</a> : text}
    </span>
  )
}

interface PickerProps {
  current: Illustration | null
  /** Why this image applies: shown under it. */
  status: string
  options: LibraryIllustration[]
  /** Product key that uploads and imports are filed under. */
  libraryKey: string
  /** Groups keep their own uploads in the project instead of the shared library. */
  projectUploads?: boolean
  onPick: (ill: Illustration) => void
  extra?: React.ReactNode
  /** Library management: stock photos can be removed too. */
  allowDelete?: boolean
  /** Called for new uploads and imports instead of onPick. */
  onAdded?: (ill: Illustration) => void
}

/** Current photo, the options for this product, upload and a stock photo search. */
function Picker({ current, status, options, libraryKey, projectUploads, onPick, extra, allowDelete, onAdded }: PickerProps) {
  const added = onAdded ?? onPick
  const list = useIllustrations((s) => s.list)
  const { upload, importStock, makeDefault, remove } = useIllustrations.getState()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [searching, setSearching] = useState(false)
  const [q, setQ] = useState(() => queryFor(libraryKey))
  const [hits, setHits] = useState<StockHit[] | null>(null)
  const [source, setSource] = useState<'brand' | 'stock'>('brand')
  const [bq, setBq] = useState('')
  const [products, setProducts] = useState<BrandProduct[] | null>(null)
  const [preview, setPreview] = useState<BrandPreview | null>(null)
  const [drawings, setDrawings] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const entry = libraryEntry(list, current)

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setError('')
    try { await fn() } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }
  const addFile = (f: File | undefined) => {
    if (!f) return
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return setError('Use a JPG, PNG or WEBP image.')
    run('Uploading...', async () => {
      if (projectUploads) onPick({ url: await uploadReference(f), label: f.name.replace(/\.\w+$/, '').slice(0, 80) })
      else added(toIllustration(await upload(libraryKey, f)))
    })
  }
  const search = () => run('Searching...', async () => setHits(await searchStock(q)))
  const findProducts = () => run('Searching...', async () => { setPreview(null); setProducts(await searchBrand(bq)) })
  const openProduct = (url: string) => run('Loading...', async () => { setProducts(null); setPreview(await previewBrandPage(url)) })
  const importBrand = (c: BrandCandidate) => run('Adding...', async () => {
    const e = await useIllustrations.getState().importBrand(libraryKey, c, preview?.product ?? '', preview?.pageUrl ?? '')
    added(toIllustration(e))
  })
  const hasBrand = options.some((o) => o.provider === 'brand')
  const hasStock = options.some((o) => o.provider === 'commons' && o.key === libraryKey)

  return (
    <div className="ill-picker">
      {current ? (
        <div className="ill-current">
          <a href={current.url} target="_blank" rel="noreferrer" title="Open full size"><img src={current.url} alt={current.label ?? 'Illustration'} /></a>
          <div className="ill-meta">
            <span className="ellipsis" title={current.label}>{current.label || 'Product photo'}</span>
            <Credit e={entry} />
            <span className="muted small">{status}</span>
          </div>
        </div>
      ) : (
        <p className="pp-empty-note">{status}</p>
      )}
      {options.length > 0 && (
        <div className="ill-grid" role="listbox" aria-label="Illustration options">
          {options.map((o) => {
            const on = current?.url === o.url
            return (
              <div key={o.id} className={`ill-opt ${on ? 'on' : ''}`}>
                <button role="option" aria-selected={on} onClick={() => onPick(toIllustration(o))} title={`${o.title}${o.creator ? ` · ${o.creator}` : ''}`}>
                  <img src={o.url} alt={o.title} loading="lazy" />
                </button>
                {options[0] === o && o.key === libraryKey ? (
                  <span className="ill-badge" title="Default photo for new objects of this product">Default</span>
                ) : o.key === libraryKey ? (
                  <button className="ill-act star" title="Make this the default for this product" onClick={() => run('', () => makeDefault(o.id))}>★</button>
                ) : null}
                {(o.provider === 'upload' || allowDelete) && (
                  <button className="ill-act x" title="Delete this photo from the library" onClick={async () => { if (await confirmDialog({ title: `Delete "${o.title}"?`, message: 'It is removed from the photo library. Objects using it fall back to the default.', confirmLabel: 'Delete', danger: true })) run('', () => remove(o.id)) }}>×</button>
                )}
              </div>
            )
          })}
        </div>
      )}
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { addFile(e.target.files?.[0]); e.target.value = '' }} />
      <div className="row">
        <button className="grow" disabled={!!busy} onClick={() => fileRef.current?.click()}>{busy === 'Uploading...' ? busy : 'Upload photo'}</button>
        <button className={`grow ${searching ? 'active' : ''}`} onClick={() => setSearching((v) => !v)}>Find more</button>
      </div>
      {extra}
      {searching && (
        <div className="ill-search">
          <div className="seg" role="tablist" aria-label="Photo source">
            <button role="tab" aria-selected={source === 'brand'} className={source === 'brand' ? 'on' : ''} onClick={() => setSource('brand')}>Molteni&amp;C</button>
            <button role="tab" aria-selected={source === 'stock'} className={source === 'stock' ? 'on' : ''} onClick={() => setSource('stock')}>Stock (Wikimedia)</button>
          </div>
          {source === 'brand' ? (
            <>
              <form className="row" onSubmit={(e) => { e.preventDefault(); findProducts() }}>
                <input className="grow" value={bq} onChange={(e) => setBq(e.target.value)} aria-label="Search Molteni&C products" placeholder="Product: d154, pacific, monk..." />
                <button type="submit" disabled={!!busy || !bq.trim()}>{busy === 'Searching...' ? '...' : 'Search'}</button>
              </form>
              <p className="muted small">Photos from molteni.it for the authorised distributor. You can also paste a product page link.</p>
              {bq.startsWith('https://') && <button className="small-btn" disabled={!!busy} onClick={() => openProduct(bq)}>Open this page</button>}
              {products && !products.length && <p className="hint">No product found. Try the product code (d154) or a name.</p>}
              {products && products.length > 0 && (
                <div className="chip-row">
                  {products.map((p) => <button key={p.slug} className="fchip" disabled={!!busy} onClick={() => openProduct(p.url)}>{p.name}</button>)}
                </div>
              )}
              {busy === 'Loading...' && <p className="hint">Loading photos...</p>}
              {preview && (
                <>
                  <div className="row"><strong className="grow ellipsis">{preview.title}</strong>
                    <label className="check small"><input type="checkbox" checked={drawings} onChange={(e) => setDrawings(e.target.checked)} /> drawings</label></div>
                  {!preview.matched && <p className="hint">No photo is named after this product on the page; showing the first images found.</p>}
                  <div className="ill-grid">
                    {preview.candidates.filter((c) => drawings || c.kind !== 'drawing').map((c) => (
                      <div key={c.url} className="ill-opt">
                        <button disabled={!!busy} title={c.name} onClick={() => importBrand(c)}>
                          <img src={c.thumb} alt={c.name} loading="lazy" referrerPolicy="no-referrer" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <p className="muted small">Click a photo to use it as this object's reference (it becomes the default).</p>
                </>
              )}
            </>
          ) : (
            <>
          <form className="row" onSubmit={(e) => { e.preventDefault(); search() }}>
            <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search photos" placeholder="e.g. walnut sideboard" />
            <button type="submit" disabled={!!busy || !q.trim()}>{busy === 'Searching...' ? '...' : 'Search'}</button>
          </form>
          <p className="muted small">Wikimedia Commons · openly licensed. Click to add.</p>
          {hits && !hits.length && <p className="hint">No photos found. Try other words.</p>}
          {hits && hits.length > 0 && (
            <div className="ill-grid">
              {hits.map((h) => (
                <div key={h.id} className="ill-opt">
                  <button disabled={!!busy} title={`${h.title} · ${[h.creator, h.license].filter(Boolean).join(' · ')}`} onClick={() => run('Adding...', async () => added(toIllustration(await importStock(libraryKey, h))))}>
                    <img src={h.thumb} alt={h.title} loading="lazy" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {busy === 'Adding...' && <p className="hint">Adding photo...</p>}
            </>
          )}
        </div>
      )}
      {hasBrand && hasStock && <button className="linkbtn small plain-link" onClick={async () => { if (await confirmDialog({ title: 'Delete the stock photos?', message: 'The Wikimedia photos of this product are removed. Brand photos and your uploads stay.', confirmLabel: 'Delete', danger: true })) run('', async () => { await useIllustrations.getState().removeStock(libraryKey) }) }}>Remove the Wikimedia photos of this product</button>}
      {error && <p className="error">{error}</p>}
    </div>
  )
}

/** Keeps the library list fresh while a picker is open (stock photos download in the background on first run). */
function useLibrary(key: string) {
  const loaded = useIllustrations((s) => s.loaded)
  const count = useIllustrations((s) => s.list.filter((e) => e.key === key).length)
  useEffect(() => {
    if (!loaded || count < 3) useIllustrations.getState().load().catch(() => {})
  }, [key, loaded, count < 3])
}

/** Illustration of one object: the product photo the AI render must match. */
export function ItemIllustration({ item }: { item: Item }) {
  const list = useIllustrations((s) => s.list)
  const groups = useStore((s) => s.scene.groups)
  const updateItem = useStore((s) => s.updateItem)
  const selectGroup = useStore((s) => s.selectGroup)
  const key = productKey(item)
  useLibrary(key)
  const eff = illustrationOf(item, groups, list)

  if (eff?.source === 'group') {
    return (
      <div className="ill-picker">
        <div className="ill-current">
          <img src={eff.ill.url} alt={eff.ill.label ?? 'Group illustration'} />
          <div className="ill-meta">
            <span className="ellipsis">{eff.ill.label || 'Group photo'}</span>
            <span className="muted small">Shared by the group "{eff.group?.name}".</span>
            <button className="linkbtn small" onClick={() => selectGroup(eff.group!.id)}>Edit the group's photo</button>
          </div>
        </div>
      </div>
    )
  }
  const eligible = hasIllustrations(item.kind) || !!item.customId
  const options = eligible ? optionsFor(list, key) : list.filter((e) => e.key === key)
  const off = item.illustration === null
  const status = off
    ? 'Turned off: the render uses the 3D look only'
    : !eff ? 'No photo yet'
      : eff.source === 'item' ? 'Chosen for this object' : 'Default for this product'
  return (
    <Picker
      current={off ? null : eff?.ill ?? null}
      status={status}
      options={options}
      libraryKey={key}
      onPick={(ill) => updateItem(item.id, { illustration: ill })}
      extra={
        <div className="row">
          {item.illustration && <button className="grow ghost" onClick={() => updateItem(item.id, { illustration: undefined })}>Use default</button>}
          <button className="grow ghost" onClick={() => updateItem(item.id, { illustration: off ? undefined : null })}>{off ? 'Turn on' : 'No illustration'}</button>
        </div>
      }
    />
  )
}

/** One photo for a whole group (a dining set, a kitchen run): it replaces the members' own in renders. */
export function GroupIllustration({ gid }: { gid: string }) {
  const list = useIllustrations((s) => s.list)
  const group = useStore((s) => s.scene.groups?.find((g) => g.id === gid))
  const items = useStore((s) => s.scene.items)
  const updateScene = useStore((s) => s.updateScene)
  const members = items.filter((i) => i.groupId === gid)
  const keys = [...new Set(members.map(productKey))]
  useLibrary(keys[0] ?? '')
  if (!group) return null
  const setIll = (ill: Illustration | undefined) =>
    updateScene((s) => ({ ...s, groups: (s.groups ?? []).map((g) => (g.id === gid ? (ill ? { ...g, illustration: ill } : (({ illustration: _i, ...rest }) => rest)(g)) : g)) }))
  const options = [...new Map(keys.flatMap((k) => optionsFor(list, k)).map((e) => [e.id, e])).values()]
  const own = members.filter((m) => illustrationOf({ ...m, groupId: undefined }, undefined, list)).length
  return (
    <Picker
      current={group.illustration ?? null}
      status={group.illustration ? `Used for all ${members.length} parts` : `Not set · ${own} of ${members.length} parts use their own photo`}
      options={options}
      libraryKey={keys[0] ?? 'cabinet'}
      projectUploads
      onPick={setIll}
      extra={group.illustration ? <button className="ghost full" onClick={() => setIll(undefined)}>Use the parts' own photos</button> : null}
    />
  )
}

/** Product photos of one library product (shared by every project): default, add, remove. */
export function LibraryPhotos({ productKey: key }: { productKey: string }) {
  const list = useIllustrations((s) => s.list)
  useLibrary(key)
  const options = list.filter((e) => e.key === key)
  const def = options[0]
  return (
    <Picker
      current={def ? toIllustration(def) : null}
      status={def ? `Default · ${options.length} option${options.length === 1 ? '' : 's'} (click one to make it the default)` : 'No photos yet'}
      options={options}
      libraryKey={key}
      allowDelete
      onAdded={() => {}}
      onPick={(ill) => { if (ill.libId) useIllustrations.getState().makeDefault(ill.libId).catch(() => {}) }}
    />
  )
}
