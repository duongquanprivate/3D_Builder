import { useRef, useState, type DragEvent } from 'react'
import { useStore } from '../store'
import { uploadReference } from '../references'
import { newId, WHOLE_SCENE, type Reference } from '../../shared/schema'

export function ReferencesPanel() {
  const scene = useStore((s) => s.scene)
  const updateScene = useStore((s) => s.updateScene)
  const refs = scene.references ?? []
  const zones = scene.zones ?? []
  const [busy, setBusy] = useState(0)
  const [error, setError] = useState('')
  const [drag, setDrag] = useState(false)
  const selectedId = useStore((s) => (s.selectedIds.length === 1 ? s.selectedId : null))
  const selected = scene.items.find((i) => i.id === selectedId)
  const select = useStore((s) => s.select)
  const toggleItem = (r: Reference, id: string) =>
    updateScene((s) => ({
      ...s,
      references: (s.references ?? []).map((x) => {
        if (x.id !== r.id) return x
        const items = x.items?.includes(id) ? x.items.filter((i) => i !== id) : [...(x.items ?? []), id]
        const { items: _i, ...rest } = x
        return items.length ? { ...rest, items } : rest
      }),
    }))
  const fileRef = useRef<HTMLInputElement>(null)

  const addFiles = async (files: File[]) => {
    setError('')
    const imgs = files.filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type))
    if (!imgs.length) return setError('Use PNG, JPG or WEBP images.')
    setBusy((n) => n + imgs.length)
    for (const f of imgs) {
      try {
        const url = await uploadReference(f)
        const ref: Reference = { id: newId('ref'), name: f.name.replace(/\.[a-z]+$/i, '').slice(0, 60) || 'Reference', url, note: '', zones: zones.length ? [] : [WHOLE_SCENE] }
        updateScene((s) => ({ ...s, references: [...(s.references ?? []), ref] }))
      } catch (e: any) {
        setError(e.message)
      } finally {
        setBusy((n) => n - 1)
      }
    }
  }

  const patchRef = (id: string, patch: Partial<Reference>, key?: string) =>
    updateScene((s) => ({ ...s, references: (s.references ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r)) }), key)
  const removeRef = (id: string) =>
    updateScene((s) => ({
      ...s,
      references: (s.references ?? []).filter((r) => r.id !== id),
      views: (s.views ?? []).map((v) => ({ ...v, refIds: v.refIds.filter((x) => x !== id) })),
    }))
  const toggleZone = (r: Reference, zid: string) =>
    patchRef(r.id, { zones: r.zones.includes(zid) ? r.zones.filter((z) => z !== zid) : [...r.zones.filter((z) => zid === WHOLE_SCENE ? false : z !== WHOLE_SCENE), zid] })


  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDrag(false)
    addFiles(Array.from(e.dataTransfer.files))
  }

  return (
    <div
      className={`refs-panel ${drag ? 'drag' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false) }}
      onDrop={onDrop}
    >
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
      <button className="full" onClick={() => fileRef.current?.click()}>{busy ? `Uploading ${busy}...` : 'Add references (or drop images here)'}</button>
      {error && <p className="error">{error}</p>}

      {refs.map((r) => (
        <div key={r.id} className={`ref-card ${r.zones.length || r.items?.length ? '' : 'unpinned'}`}>
          <img src={r.url} alt={r.name} />
          <div className="ref-body">
            <div className="row">
              <input className="grow" value={r.name} onChange={(e) => patchRef(r.id, { name: e.target.value }, `ref-name:${r.id}`)} aria-label="Reference name" />
              <button className="x" title="Delete reference" onClick={() => removeRef(r.id)}>×</button>
            </div>
            <input value={r.note} onChange={(e) => patchRef(r.id, { note: e.target.value }, `ref-note:${r.id}`)} placeholder="What to take: palette, materials, the sofa..." aria-label="Reference note" />
            <div className="chip-row">
              <button className={`fchip ${r.zones.includes(WHOLE_SCENE) ? 'on' : ''}`} onClick={() => toggleZone(r, WHOLE_SCENE)}>Whole space</button>
              {zones.map((z) => (
                <button key={z.id} className={`fchip ${r.zones.includes(z.id) ? 'on' : ''}`} onClick={() => toggleZone(r, z.id)}>{z.name}</button>
              ))}
            </div>
            {(r.items?.length || selected) ? (
              <div className="chip-row">
                {(r.items ?? []).map((id) => {
                  const it = scene.items.find((i) => i.id === id)
                  return it ? (
                    <span key={id} className="fchip on obj-chip">
                      <button className="linkbtn plain" onClick={() => select(id)} title="Select this object">{it.name.replace(/^.*?•\s*/, '')}</button>
                      <button className="x" title="Unpin from this object" onClick={() => toggleItem(r, id)}>×</button>
                    </span>
                  ) : null
                })}
                {selected && !r.items?.includes(selected.id) && (
                  <button className="fchip" onClick={() => toggleItem(r, selected.id)} title="Pin this reference to the selected object">+ {selected.name.replace(/^.*?•\s*/, '').slice(0, 24)}</button>
                )}
              </div>
            ) : null}
            {!r.zones.length && !r.items?.length && <span className="warn">Not pinned to a room or object yet</span>}
            {r.zones.some((z) => z !== WHOLE_SCENE && !zones.some((x) => x.id === z)) && (
              <span className="warn">Pinned to {r.zones.filter((z) => z !== WHOLE_SCENE && !zones.some((x) => x.id === z)).length} room(s) that no longer exist</span>
            )}
          </div>
        </div>
      ))}
      {!refs.length && <p className="hint">No references yet. You can paste an image in the chat too.</p>}

      {zones.length === 0 && refs.length > 0 && <p className="hint">No rooms yet: references apply to the whole space.</p>}
    </div>
  )
}
