import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { itemSlots, partStyle, type Role } from '../catalog'
import {
  CATEGORY_LABELS, FINISH_PRESETS, searchPolyHaven, styleValues, textureById, useMaterials, type PolyHavenHit, type TextureCategory,
  reliefOf,
} from '../materials'
import { ColorField, Help } from './ui'
import { useSphere } from '../materialPreview'
import { useExtensions } from '../extensions/store'
import { MATERIALS, type PartStyle, type ResolvedStyle } from '../../shared/schema'
import { TEXTURE_CATEGORIES } from '../../shared/library'

/** Small sphere swatch of a style. */
export function Sphere({ style, size = 24, title, onClick, active }: { style: ResolvedStyle; size?: number; title?: string; onClick?: () => void; active?: boolean }) {
  const url = useSphere(style, Math.max(48, size * 2))
  const img = url ? <img src={url} alt="" width={size} height={size} /> : <span className="sphere-skel" style={{ width: size, height: size, background: style.color }} />
  return onClick ? (
    <button className={`sphere-btn ${active ? 'on' : ''}`} onClick={onClick} title={title} aria-label={title} style={{ width: size + 6, height: size + 6 }}>{img}</button>
  ) : <span className="sphere" title={title}>{img}</span>
}

function Slider({ label, hint, help, value, min = 0, max = 1, step = 0.01, onChange, format }: {
  label: string; hint?: string; help?: string; value: number; min?: number; max?: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string
}) {
  return (
    <label className="mat-slider" title={hint}>
      <span className="mat-slider-head"><span>{label}{help && <Help side="left" text={help} />}</span><span className="muted">{format ? format(value) : `${Math.round(((value - min) / (max - min)) * 100)}%`}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

export interface MaterialEditorProps {
  title: string
  subtitle?: string
  /** The part's final style (defaults filled in). */
  style: ResolvedStyle
  onChange: (patch: Partial<PartStyle>) => void
  onReset?: () => void
  onClose?: () => void
  /** Model mode keeps the editor inline (no close button). */
  inline?: boolean
}

/** Material editor: one-click finishes, texture library, color, fine-tuning and texture mapping. */
export function MaterialEditorBody({ title, subtitle, style, onChange, onReset, onClose, inline }: MaterialEditorProps) {
  const textures = useMaterials((s) => s.list)
  const extPresets = useExtensions((s) => s.presets)
  const extFinishes = extPresets.filter((p) => p.category === 'finish').map((p) => ({ id: p.ext + ':' + p.id, label: p.label, style: p.style }))
  const loaded = useMaterials((s) => s.loaded)
  const big = useSphere(style, 280, 30)
  const [cat, setCat] = useState<TextureCategory | ''>('')
  const [find, setFind] = useState(false)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<PolyHavenHit[] | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [upload, setUpload] = useState<{ file: File; name: string; size: number; category: TextureCategory; aspect: number; preview: string; mirror: boolean } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!loaded) useMaterials.getState().load().catch(() => {}) }, [loaded])
  const tex = textureById(style.texture)
  const v = styleValues(style)
  const shown = textures.filter((t) => !cat || t.category === cat)
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setError('')
    try { await fn() } catch (e: any) { setError(e.message) } finally { setBusy('') }
  }
  const pickTexture = (id: string, extra: Partial<PartStyle> = {}) => {
    const t = textureById(id)
    // A texture shows its own colors: start untinted, with the finish of its kind.
    onChange({ texture: id, color: '#ffffff', ...(t ? { material: t.base } : {}), scale: undefined, rotation: undefined, stretch: undefined, shiftU: undefined, shiftV: undefined, mirror: undefined, ...extra })
  }
  const choosePhoto = async (f: File) => {
    // Read the photo's proportions so a photo that is not square is not stretched.
    const bmp = await createImageBitmap(f).catch(() => null)
    const aspect = bmp ? bmp.width / bmp.height : 1
    bmp?.close()
    setUpload({ file: f, name: f.name.replace(/\.\w+$/, '').slice(0, 60), size: 0.6, category: style.material === 'fabric' ? 'fabric' : tex?.category ?? 'other', aspect, preview: URL.createObjectURL(f), mirror: true })
  }

  return (
    <div className={`mat-editor-body ${inline ? 'inline' : ''}`}>
      <div className="mat-head">
        <div className="mat-preview">{big ? <img src={big} alt="Material preview" /> : <span className="sphere-skel big" style={{ background: style.color }} />}</div>
        <div className="mat-title">
          <strong className="ellipsis" title={title}>{title}</strong>
          {subtitle && <span className="muted small ellipsis">{subtitle}</span>}
          <span className="small">{[tex?.name, style.material].filter(Boolean).join(' · ')}</span>
          <div className="row">
            {onReset && <button className="small-btn" onClick={onReset} title="Back to the object's default for this part">Reset</button>}
            {onClose && <button className="small-btn" onClick={onClose}>Done</button>}
          </div>
        </div>
      </div>

      <section className="mat-sec">
        <span className="field-label">Finish</span>
        <div className="finish-grid">
          {[...FINISH_PRESETS, ...extFinishes].map((p) => {
            const preview: ResolvedStyle = { ...style, ...p.style, color: style.color }
            return (
              <button key={p.id} className="finish-chip" onClick={() => onChange(p.style)} title={p.label}>
                <Sphere style={preview} size={30} />
                <span>{p.label}</span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="mat-sec">
        <div className="mat-sec-head">
          <span className="field-label">Texture</span>
          {tex && <button className="linkbtn small" onClick={() => onChange({ texture: undefined, scale: undefined, rotation: undefined, bump: undefined })}>Remove texture</button>}
        </div>
        {tex && (
          <div className="tex-current">
            <img src={tex.maps.color} alt="" />
            <div className="ill-meta">
              <span className="ellipsis">{tex.name}</span>
              <span className="muted small">{CATEGORY_LABELS[tex.category]} · tile {Math.round((style.scale ?? tex.size) * 100)} cm</span>
              <span className="muted small ellipsis">{tex.provider === 'upload' ? 'Your upload' : <>Poly Haven{tex.creator ? ` · ${tex.creator}` : ''} · <a className="link" href={tex.sourceUrl} target="_blank" rel="noreferrer">CC0</a></>}</span>
            </div>
          </div>
        )}
        <div className="chip-row">
          <button className={`fchip ${cat === '' ? 'on' : ''}`} onClick={() => setCat('')}>All</button>
          {TEXTURE_CATEGORIES.filter((c) => textures.some((t) => t.category === c)).map((c) => (
            <button key={c} className={`fchip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{CATEGORY_LABELS[c]}</button>
          ))}
        </div>
        <div className="tex-grid">
          {shown.map((t) => (
            <button key={t.id} className={`tex-opt ${style.texture === t.id ? 'on' : ''}`} onClick={() => pickTexture(t.id)} title={`${t.name} (${Math.round(t.size * 100)} cm tile)`}>
              <img src={t.maps.color} alt={t.name} loading="lazy" />
              <span className="ellipsis">{t.name}</span>
            </button>
          ))}
          {!textures.length && <p className="hint">{loaded ? 'No textures yet. They download in the background the first time the app runs.' : 'Loading...'}</p>}
        </div>
        <div className="row">
          <button className={`grow ${find ? 'active' : ''}`} onClick={() => setFind((x) => !x)}>Find more</button>
          <button className="grow" onClick={() => fileRef.current?.click()}>Upload photo</button>
        </div>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) choosePhoto(f)
        }} />
        {upload && (
          <div className="tex-upload">
            <div className="row"><img className="tex-preview" src={upload.preview} alt="Your photo" /><p className="hint grow">A flat, evenly lit photo works best. How wide is the area in the photo?</p></div>
            <input value={upload.name} onChange={(e) => setUpload({ ...upload, name: e.target.value })} aria-label="Texture name" />
            <div className="row">
              <select value={upload.category} onChange={(e) => setUpload({ ...upload, category: e.target.value as TextureCategory })} aria-label="Category">
                {TEXTURE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
              </select>
              <label className="num grow"><span>Width (cm)</span>
                <input type="number" min={5} max={2000} value={Math.round(upload.size * 100)} onChange={(e) => setUpload({ ...upload, size: Math.max(0.05, Number(e.target.value) / 100) })} />
              </label>
            </div>
            {Math.abs(upload.aspect - 1) > 0.02 && <span className="muted small">{Math.round(upload.size * 100)} × {Math.round((upload.size / upload.aspect) * 100)} cm: the photo keeps its proportions</span>}
            <label className="check"><input type="checkbox" checked={upload.mirror} onChange={(e) => setUpload({ ...upload, mirror: e.target.checked })} /> Mirror the repeats (hides the seams of a photo)</label>
            <div className="row">
              <button className="grow" onClick={() => setUpload(null)}>Cancel</button>
              <button className="grow primary" disabled={!!busy} onClick={() => run('Uploading...', async () => {
                const t = await useMaterials.getState().upload(upload.file, { name: upload.name, category: upload.category, size: upload.size, aspect: upload.aspect })
                URL.revokeObjectURL(upload.preview)
                setUpload(null)
                pickTexture(t.id, upload.mirror ? { mirror: true } : {})
              })}>{busy === 'Uploading...' ? busy : 'Add texture'}</button>
            </div>
          </div>
        )}
        {find && (
          <div className="ill-search">
            <form className="row" onSubmit={(e) => { e.preventDefault(); run('Searching...', async () => setHits(await searchPolyHaven(q, cat))) }}>
              <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. walnut, travertine, boucle" aria-label="Search textures" />
              <button type="submit" disabled={!!busy}>{busy === 'Searching...' ? '...' : 'Search'}</button>
            </form>
            <div className="row"><span className="muted small grow">Poly Haven · free CC0{cat ? ` · ${CATEGORY_LABELS[cat]}` : ''}</span><Help side="left" text="Click a texture to download it and use it." /></div>
            {hits && !hits.length && <p className="hint">Nothing found. Try another word.</p>}
            {hits && hits.length > 0 && (
              <div className="tex-grid">
                {hits.map((h) => {
                  const have = textures.find((t) => t.id === `ph_${h.id}`)
                  return (
                    <button key={h.id} className="tex-opt" disabled={!!busy} title={`${h.name}${have ? ' (in your library)' : ''}`}
                      onClick={() => run('Adding...', async () => pickTexture((have ?? await useMaterials.getState().importPolyHaven(h.id)).id))}>
                      <img src={h.thumb} alt={h.name} loading="lazy" />
                      <span className="ellipsis">{have ? '✓ ' : ''}{h.name}</span>
                    </button>
                  )
                })}
              </div>
            )}
            {busy === 'Adding...' && <p className="hint">Downloading texture...</p>}
          </div>
        )}
        {error && <p className="error">{error}</p>}
      </section>

      <section className="mat-sec">
        <span className="field-label">Color</span>
        <div className="row">
          <ColorField value={style.color} onChange={(c) => onChange({ color: c })} label="Color" />
          <select value={style.material} onChange={(e) => onChange({ material: e.target.value as ResolvedStyle['material'] })} aria-label="Material type" title="Base material type">
            {MATERIALS.map((m) => <option key={m}>{m}</option>)}
          </select>
        </div>
        {tex && style.color.toLowerCase() !== '#ffffff' && <button className="linkbtn small" onClick={() => onChange({ color: '#ffffff' })}>Use the texture's own colors</button>}
        {tex && <p className="hint">With a texture, the color tints it. White keeps its real colors.</p>}
      </section>

      <section className="mat-sec">
        <span className="field-label">Fine-tune</span>
        <Slider label="Shine" hint="Matte (left) to mirror-like (right)" value={1 - v.roughness} onChange={(x) => onChange({ roughness: Math.round((1 - x) * 100) / 100 })} />
        <Slider label="Metal" hint="How metallic the surface is" value={v.metalness} onChange={(x) => onChange({ metalness: x })} />
        <Slider label="See-through" hint="0 = solid, high = glass or sheer fabric" value={1 - v.opacity} max={0.95} onChange={(x) => onChange({ opacity: Math.round((1 - x) * 100) / 100 })} />
        <Slider label="Lacquer coat" hint="A clear glossy coat on top: varnish, piano lacquer" value={v.clearcoat} onChange={(x) => onChange({ clearcoat: x })} />
        <Slider label="Fabric sheen" hint="Soft shine at the edges: velvet, satin" value={v.sheen} onChange={(x) => onChange({ sheen: x })} />
        {v.sheen > 0 && (
          <>
            <Slider label="Sheen softness" hint="Low = a tight bright rim (velvet), high = a broad soft glow (linen)" value={style.sheenRoughness ?? 0.7} onChange={(x) => onChange({ sheenRoughness: Math.round(x * 100) / 100 })} />
            <div className="row">
              <span className="muted small grow">Sheen color</span>
              <ColorField value={style.sheenColor ?? style.color} label="Sheen color" onChange={(c) => onChange({ sheenColor: c })} />
              {style.sheenColor && <button className="linkbtn small plain-link" onClick={() => onChange({ sheenColor: undefined })}>Auto</button>}
            </div>
          </>
        )}
        <Slider label="Glow" hint="Light coming from the surface: LED panels, screens" value={v.glow} onChange={(x) => onChange({ glow: x })} />
      </section>

      {tex && (
        <section className="mat-sec">
          <span className="field-label">Texture mapping</span>
          <Slider label="Pattern size" hint="Width of one repeat of the texture on the object" help="Width of one repeat of the texture. It is mapped at real size, so a 1 m oak plank looks the same on a small stool and a long table." value={Math.round((style.scale ?? tex.size) * 100)} min={5} max={400} step={1}
            format={(x) => `${x} cm`} onChange={(x) => onChange({ scale: x / 100 })} />
          <Slider label="Angle" hint="Turns the grain or pattern" value={style.rotation ?? 0} min={0} max={180} step={1} format={(x) => `${x}°`} onChange={(x) => onChange({ rotation: x })} />
          <div className="row">
            {[0, 45, 90].map((a) => <button key={a} className={`small-btn grow ${(style.rotation ?? 0) === a ? 'active' : ''}`} onClick={() => onChange({ rotation: a })}>{a}°</button>)}
          </div>
          <Slider label="Stretch" hint="Make the pattern taller or squatter without changing its width" value={style.stretch ?? 1} min={0.25} max={4} step={0.05} format={(x) => `${x.toFixed(2)}×`} onChange={(x) => onChange({ stretch: x === 1 ? undefined : x })} />
          <Slider label="Slide sideways" hint="Move the pattern left or right, as a share of one repeat" value={style.shiftU ?? 0} format={(x) => `${Math.round(x * 100)}%`} onChange={(x) => onChange({ shiftU: x || undefined })} />
          <Slider label="Slide up" hint="Move the pattern up or down, as a share of one repeat" value={style.shiftV ?? 0} format={(x) => `${Math.round(x * 100)}%`} onChange={(x) => onChange({ shiftV: x || undefined })} />
          <label className="check"><input type="checkbox" checked={!!style.mirror} onChange={(e) => onChange({ mirror: e.target.checked || undefined })} /> Mirror every other repeat (hides seams)</label>
          <Slider label="Relief" hint="Depth of grain, weave or joints. A photo gets its relief from its own brightness." value={reliefOf(tex, style)} max={2} onChange={(x) => onChange({ bump: x })} format={(x) => `${Math.round(x * 100)}%`} />
        </section>
      )}
    </div>
  )
}

/** Floating editor for the part picked in the inspector (scene objects). */
export function MaterialEditorPanel() {
  const edit = useStore((s) => s.materialEdit)
  const item = useStore((s) => (edit ? s.scene.items.find((i) => i.id === edit.itemId) : undefined))
  const modelSlots = useStore((s) => (edit ? s.modelSlots[edit.itemId] : undefined))
  const setEdit = useStore((s) => s.setMaterialEdit)
  const updatePart = useStore((s) => s.updatePart)
  const selectedId = useStore((s) => s.selectedId)
  // Close when another object is selected or this one is gone.
  useEffect(() => { if (edit && (!item || selectedId !== edit.itemId)) setEdit(null) }, [edit, item, selectedId, setEdit])
  if (!edit || !item) return null
  const style = resolvedPartStyle(item, edit.slot, modelSlots)
  const label = item.kind === 'model'
    ? modelSlots?.find((m) => m.slot === edit.slot)?.label ?? edit.slot.replace(/^mat:/, '')
    : itemSlots(item).find((s) => s.slot === edit.slot)?.label ?? edit.slot
  return (
    <div className="mat-editor" role="dialog" aria-label="Material editor">
      <MaterialEditorBody
        title={label}
        subtitle={item.name}
        style={style}
        onChange={(patch) => updatePart(item.id, edit.slot, patch)}
        onReset={() => updatePart(item.id, edit.slot, null)}
        onClose={() => setEdit(null)}
      />
    </div>
  )
}

/** Final style of a part of a scene item (library part role, or a material of an imported model). */
export function resolvedPartStyle(item: import('../../shared/schema').Item, slot: string, modelSlots?: { slot: string; color: string }[]): ResolvedStyle {
  if (item.kind !== 'model') return partStyle(item, slot as Role)
  const o = item.parts?.[slot]
  const base = modelSlots?.find((m) => m.slot === slot)?.color ?? '#cccccc'
  return { ...o, color: o?.color ?? (o?.texture ? '#ffffff' : base), material: o?.material ?? 'matte' }
}
