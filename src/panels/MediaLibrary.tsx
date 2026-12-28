import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { ctx, head, SEP } from '../contextMenu'
import { api, download, type MediaItem } from '../api'
import { uploadReference } from '../references'
import { newId, type Reference } from '../../shared/schema'
import { confirmDialog } from '../dialogs'

type Filter = 'all' | 'ai' | 'pathtrace' | 'viewport' | 'favorites'
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'ai', label: 'AI renders' },
  { id: 'pathtrace', label: 'Path traced' },
  { id: 'viewport', label: 'Viewport' },
  { id: 'favorites', label: '★ Favorites' },
]
const KIND_LABEL: Record<MediaItem['kind'], string> = { ai: 'AI render', pathtrace: 'Path traced', viewport: 'Viewport' }

const fileName = (m: MediaItem) => `${m.title?.replace(/[^\w-]+/g, '-') || m.kind}-${m.createdAt.slice(0, 19).replace(/[:T]/g, '-')}.${m.url.split('.').pop()}`

async function asFile(m: MediaItem) {
  const blob = await (await fetch(m.url)).blob()
  return new File([blob], fileName(m), { type: blob.type || 'image/png' })
}

/** Lets other parts of the app hand files to the chat composer. */
export function attachToChat(files: File[]) {
  window.dispatchEvent(new CustomEvent('builder:attach', { detail: files }))
}

export function MediaLibrary() {
  const open = useStore((s) => s.mediaOpen)
  const focusId = useStore((s) => s.mediaFocus)
  const setOpen = useStore((s) => s.setMediaOpen)
  const media = useStore((s) => s.media)
  const [filter, setFilter] = useState<Filter>('all')

  const shown = media.filter((m) => (filter === 'all' ? true : filter === 'favorites' ? m.favorite : m.kind === filter))
  const focus = focusId ? media.find((m) => m.id === focusId) : undefined

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return
      if (e.key === 'Escape') return focus ? setOpen(true, null) : setOpen(false)
      if (!focus || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
      const list = shown.some((m) => m.id === focus.id) ? shown : media
      const i = list.findIndex((m) => m.id === focus.id)
      const next = list[(i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length]
      if (next) setOpen(true, next.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, focus, shown, media, setOpen])

  if (!open) return null

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="modal media-modal" role="dialog" aria-modal="true" aria-labelledby="media-title">
        <header className="modal-head">
          <h3 id="media-title">Media library <span className="muted small">{media.length} item{media.length === 1 ? '' : 's'}</span></h3>
          <button className="ghost" onClick={() => setOpen(false)} aria-label="Close">Close</button>
        </header>
        {focus ? (
          <MediaDetail item={focus} onBack={() => setOpen(true, null)} />
        ) : (
          <div className="modal-body">
            <div className="chip-row">
              {FILTERS.map((f) => (
                <button key={f.id} className={`fchip ${filter === f.id ? 'on' : ''}`} onClick={() => setFilter(f.id)}>
                  {f.label} <span className="muted">{media.filter((m) => (f.id === 'all' ? true : f.id === 'favorites' ? m.favorite : m.kind === f.id)).length}</span>
                </button>
              ))}
            </div>
            <div className="media-grid">
              {shown.map((m) => (
                <div key={m.id} className="media-card" {...ctx(() => [
                  head(m.title ?? KIND_LABEL[m.kind]),
                  { label: 'Open', run: () => setOpen(true, m.id) },
                  { label: m.favorite ? 'Remove from favorites' : 'Add to favorites', run: () => { void api.updateMedia(m.id, { favorite: !m.favorite }).then((u) => useStore.getState().upsertMedia(u)) } },
                  { label: 'Download', run: () => download(m.url, fileName(m)) },
                  SEP,
                  { label: 'Delete…', danger: true, run: async () => { if (await confirmDialog({ title: 'Delete this image?', message: 'It is removed from the media library. This cannot be undone.', confirmLabel: 'Delete', danger: true })) void api.deleteMedia(m.id).then(() => useStore.getState().removeMediaItem(m.id)) } },
                ])}>
                  <button className="media-thumb" onClick={() => setOpen(true, m.id)} title="Open">
                    <img src={m.thumbUrl ?? m.url} alt={m.title ?? KIND_LABEL[m.kind]} loading="lazy" />
                    <span className={`kind-badge ${m.kind}`}>{m.kind === 'ai' ? 'AI' : m.kind === 'pathtrace' ? 'PT' : 'View'}</span>
                  </button>
                  <div className="media-meta">
                    <span className="ellipsis">{m.title || m.viewName || KIND_LABEL[m.kind]}</span>
                    <FavButton item={m} />
                  </div>
                  <span className="muted small">{new Date(m.createdAt).toLocaleString()}</span>
                </div>
              ))}
            </div>
            {!shown.length && (
              <p className="hint">{media.length ? 'Nothing matches this filter.' : 'No renders yet. AI renders are saved automatically; use "Save view to Media" in the Render panel for viewport and path-traced shots.'}</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function FavButton({ item }: { item: MediaItem }) {
  const upsert = useStore((s) => s.upsertMedia)
  return (
    <button
      className={`fav ${item.favorite ? 'on' : ''}`}
      aria-pressed={!!item.favorite}
      title={item.favorite ? 'Remove from favorites' : 'Add to favorites'}
      onClick={() => api.updateMedia(item.id, { favorite: !item.favorite }).then(upsert)}
    >
      {item.favorite ? '★' : '☆'}
    </button>
  )
}

function MediaDetail({ item, onBack }: { item: MediaItem; onBack: () => void }) {
  const upsert = useStore((s) => s.upsertMedia)
  const remove = useStore((s) => s.removeMediaItem)
  const setOpen = useStore((s) => s.setMediaOpen)
  const [title, setTitle] = useState(item.title ?? '')
  const [status, setStatus] = useState('')
  useEffect(() => { setTitle(item.title ?? ''); setStatus('') }, [item.id])

  const run = async (label: string, fn: () => Promise<void>) => {
    setStatus(`${label}...`)
    try {
      await fn()
      setStatus(`${label}: done`)
    } catch (e: any) {
      setStatus(e.message)
    }
  }

  const goToCamera = () => {
    if (!item.camera) return
    const st = useStore.getState()
    if (st.renderMode !== 'edit') st.setRenderMode('edit')
    st.setCamera({ view: 'pose', position: item.camera.position, target: item.camera.target })
    setOpen(false)
  }

  const useAsReference = () => run('Adding reference', async () => {
    const url = await uploadReference(await asFile(item))
    const ref: Reference = { id: newId('ref'), name: (item.title || item.viewName || `${KIND_LABEL[item.kind]} ${new Date(item.createdAt).toLocaleDateString()}`).slice(0, 60), url, note: '', zones: [] }
    const st = useStore.getState()
    st.updateScene((s) => ({ ...s, references: [...(s.references ?? []), ref] }))
    st.setLeftTab('references')
  })

  const attach = () => run('Attaching', async () => {
    attachToChat([await asFile(item)])
    setOpen(false)
  })

  const del = async () => {
    if (!(await confirmDialog({ title: 'Delete this image?', message: 'It is removed from the media library. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return
    run('Deleting', async () => {
      await api.deleteMedia(item.id)
      remove(item.id)
      onBack()
    })
  }

  const saveTitle = () => {
    if ((item.title ?? '') === title.trim()) return
    api.updateMedia(item.id, { title: title.trim() }).then(upsert).catch((e) => setStatus(e.message))
  }

  return (
    <div className="modal-body media-detail">
      <div className="media-detail-img">
        <img src={item.url} alt={item.title ?? KIND_LABEL[item.kind]} />
      </div>
      <aside className="media-side">
        <button className="linkbtn" onClick={onBack}>← All media</button>
        <div className="row">
          <input className="grow" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} onKeyDown={(e) => e.key === 'Enter' && saveTitle()} placeholder="Title" aria-label="Title" />
          <FavButton item={item} />
        </div>
        <dl className="media-facts">
          <dt>Type</dt><dd>{KIND_LABEL[item.kind]}{item.samples ? ` · ${item.samples} samples` : ''}</dd>
          <dt>Saved</dt><dd>{new Date(item.createdAt).toLocaleString()}</dd>
          {item.width ? (<><dt>Size</dt><dd>{item.width} × {item.height}{item.quality ? ` · ${item.quality} quality` : ''}</dd></>) : null}
          {item.viewName && (<><dt>View</dt><dd>{item.viewName}</dd></>)}
          {item.prompt && (<><dt>Prompt</dt><dd>{item.prompt}</dd></>)}
          {item.refs?.length ? (<><dt>References</dt><dd><ul>{item.refs.map((r, i) => <li key={i}>{r}</li>)}</ul></dd></>) : null}
        </dl>
        <div className="media-actions">
          <button className="primary" onClick={() => download(item.url, fileName(item))}>Download</button>
          <button disabled={!item.camera} onClick={goToCamera} title={item.camera ? 'Move the camera to where this was rendered' : 'No camera saved with this image'}>Go to this camera</button>
          <button onClick={useAsReference} title="Add this image to the References tab">Use as reference</button>
          <button onClick={attach} title="Attach to the agent chat">Attach to chat</button>
          <button className="danger" onClick={del}>Delete</button>
        </div>
        {status && <p className="hint">{status}</p>}
        <p className="hint small">← / → to browse · Esc to go back</p>
      </aside>
    </div>
  )
}
