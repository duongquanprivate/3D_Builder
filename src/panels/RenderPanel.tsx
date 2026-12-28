import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { download } from '../api'
import { RENDER_SIZES as SIZES, runAiRender, runProviderRender, saveViewToLibrary } from '../render'
import { useExtensions } from '../extensions/store'
import { QUALITY, type RenderQuality } from '../store'
import { SunControls } from './SunControls'
import { Help, Row, SelectField } from './ui'
import { activeReferences, goToView, refLabel, sceneDetails, type ActiveRefs } from '../references'
import { planRenderRefs, useIllustrations } from '../illustrations'
import { buildChatGptKit, copyImage, copyText, importChatGptResult, type ChatGptKit } from '../chatgptKit'
import type { SavedView } from '../../shared/schema'

const Ico = {
  aperture: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="m14.3 8.1 5.4 9.3M9.7 8.1h10.7M7.4 12 12 3.9M9.7 15.9 4.3 6.6M14.3 15.9H3.6M16.6 12 12 20.1" /></svg>,
  spark: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></svg>,
  images: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="1.6" /><path d="m21 15-4.5-4.5L6 21" /></svg>,
}
/** Pill switch with a label. */
function Switch({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="sw-row">
      <span className="sw-label">{children}</span>
      <input type="checkbox" role="switch" className="sw" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}
const QUALITY_OPTS: [string, string][] = [['low', 'Low'], ['medium', 'Med'], ['high', 'High'], ['xhigh', 'X-High'], ['max', 'Max'], ['auto', 'Auto']]
const ratioOf = (v: string) => { const [w, h] = v.split('x').map(Number); return { w, h, label: `${Math.round((w / Math.min(w, h)) * 100) / 100}`, } }
const shortRatio = (label: string) => label.match(/\d+:\d+/)?.[0] ?? label
// Stable empty value: a new [] in a store selector re-renders forever.
const NO_VIEWS: SavedView[] = []

/** References the AI render will use for the current camera; refreshed while the panel is open. */
function useActiveRefs(): ActiveRefs {
  const scene = useStore((s) => s.scene)
  const viewId = useStore((s) => s.activeViewId)
  const [state, setState] = useState<ActiveRefs>(() => activeReferences(scene, viewId))
  useEffect(() => {
    const tick = () => setState(activeReferences(useStore.getState().scene, useStore.getState().activeViewId))
    tick()
    const t = window.setInterval(tick, 1500)
    return () => window.clearInterval(t)
  }, [scene, viewId])
  return state
}

/** Which camera to render: the current one or a saved camera (with its lens). */
function CameraSelect() {
  const views = useStore((s) => s.scene.views ?? NO_VIEWS)
  const activeViewId = useStore((s) => s.activeViewId)
  const pt = useStore((s) => s.renderMode === 'pathtrace')
  return (
    <div className="row">
      <select
        className="grow"
        value={activeViewId ?? ''}
        disabled={pt}
        onChange={(e) => { const v = views.find((x) => x.id === e.target.value); if (v) goToView(v); else useStore.getState().setActiveViewId(null) }}
        aria-label="Camera"
      >
        <option value="">Current camera</option>
        {views.map((v) => <option key={v.id} value={v.id}>{v.name} · {v.lens ?? 29} mm</option>)}
      </select>
      <button className="small-btn" onClick={() => useStore.getState().setLeftTab('camera')} title="Set up and save cameras, or render several at once">Cameras…</button>
    </div>
  )
}

/** Photoreal GPU render: quality, sun, camera look (exposure, tone, depth of field), progress. */
function StudioRenderColumn({ saveView, saving }: { saveView: (download: boolean) => void; saving: string }) {
  const mode = useStore((s) => s.renderMode)
  const setMode = useStore((s) => s.setRenderMode)
  const pro = useStore((s) => s.pro)
  const setPro = useStore((s) => s.setPro)
  const ptError = useStore((s) => s.ptError)
  const openSettings = useStore((s) => s.openSettings)
  const pt = mode === 'pathtrace'
  return (
    <div className="render-col studio-col">
      <div className="col-head">
        <span className="col-ico studio">{Ico.aperture}</span>
        <div className="col-title"><h4>Photoreal render</h4><span>GPU path tracing</span></div>
        <Help text="Traces real light: sun and sky through the windows, every lamp, reflections, glass, soft shadows and textures. It runs on your graphics card and gets cleaner the longer it runs. Editing is paused while it renders; orbiting restarts it." />
      </div>
      <CameraSelect />
      <div className="quality-chips" role="radiogroup" aria-label="Quality">
        {(Object.keys(QUALITY) as RenderQuality[]).map((q) => (
          <button key={q} role="radio" aria-checked={pro.quality === q} className={pro.quality === q ? 'on' : ''} onClick={() => setPro({ quality: q })} title={`${QUALITY[q].hint} · ${QUALITY[q].samples} samples, ${QUALITY[q].bounces} bounces`}>
            <strong>{QUALITY[q].label}</strong><span>{QUALITY[q].samples}</span>
          </button>
        ))}
      </div>
      <SunControls compact />
      <button className="linkbtn small" onClick={() => openSettings('render')}>Render settings: exposure, tone, depth of field…</button>
      <button className="render-cta" onClick={() => setMode('pathtrace')}>{Ico.aperture} Render photoreal</button>
      {ptError && !pt && <p className="error">{ptError}</p>}
      <div className="row">
        <button className="grow primary-outline" onClick={() => saveView(false)} title="Save what the viewport shows to the media library">{pt ? 'Save render to Media' : 'Save view to Media'}</button>
        <button onClick={() => saveView(true)} title="Save to Media and download a PNG">PNG</button>
      </div>
      {saving && <p className="hint">{saving}</p>}
    </div>
  )
}

/** Manual route: copy the view, the reference sheet and the prompt into a ChatGPT chat, then bring the photo back. */
function ChatGptKitCard({ style, size, useRefs, detailed }: { style: string; size: string; useRefs: boolean; detailed: boolean }) {
  const [kit, setKit] = useState<ChatGptKit | null>(null)
  const [urls, setUrls] = useState<{ view: string; sheet: string | null }>({ view: '', sheet: null })
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<Record<string, boolean>>({})
  const [msg, setMsg] = useState('')
  const upsert = useStore((s) => s.upsertMedia)
  const openMedia = useStore((s) => s.setMediaOpen)
  const fileRef = useRef<HTMLInputElement>(null)
  useEffect(() => () => { URL.revokeObjectURL(urls.view); if (urls.sheet) URL.revokeObjectURL(urls.sheet) }, [urls])
  const prepare = async () => {
    setBusy(true); setMsg(''); setDone({})
    try {
      const k = await buildChatGptKit(style, size, useRefs, detailed)
      setKit(k)
      setUrls({ view: URL.createObjectURL(k.view), sheet: k.sheet ? URL.createObjectURL(k.sheet) : null })
    } catch (e: any) { setMsg(e.message) } finally { setBusy(false) }
  }
  const copy = async (key: string, fn: () => Promise<void>) => {
    try { await fn(); setDone((d) => ({ ...d, [key]: true })); setMsg('') } catch (e: any) { setMsg(`Could not copy: ${e.message}. Use "Download files" instead.`) }
  }
  const save = (blob: Blob, name: string) => { const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 2000) }
  const importFile = async (f: Blob | null | undefined) => {
    if (!f) return
    setBusy(true)
    try { const m = await importChatGptResult(f, style, size); upsert(m); setMsg('Saved to the media library.'); openMedia(true, m.id) } catch (e: any) { setMsg(e.message) } finally { setBusy(false) }
  }
  const pasteResult = async () => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'))
        if (type) return importFile(await item.getType(type))
      }
      setMsg('No image on the clipboard. In ChatGPT, copy the picture first (right-click > Copy image).')
    } catch (e: any) { setMsg(`Could not read the clipboard: ${e.message}`) }
  }
  const step = (n: number, title: string, ok: boolean) => <span className={`kit-n ${ok ? 'ok' : ''}`}>{ok ? '✓' : n}<b>{title}</b></span>
  return (
    <div className="kit" onPaste={(e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); importFile(f) } }} tabIndex={-1}>
      <p className="hint">Uses your ChatGPT plan, not the API. Prepare, copy each part into a ChatGPT chat, then bring the photo back.</p>
      <button className="render-cta chatgpt" disabled={busy} onClick={prepare}>{busy && !kit ? <><span className="spin" /> Preparing…</> : kit ? 'Prepare again from current view' : 'Prepare from current view'}</button>
      {kit && (
        <ol className="kit-steps">
          <li>
            {step(1, 'Layout view', !!done.view)}
            <div className="kit-row"><img src={urls.view} alt="3D view" /><button className="small-btn" onClick={() => copy('view', () => copyImage(kit.view))}>Copy image</button></div>
          </li>
          {kit.sheet && (
            <li>
              {step(2, `References (${kit.refCount})`, !!done.sheet)}
              <div className="kit-row"><img src={urls.sheet!} alt="References" /><button className="small-btn" onClick={() => copy('sheet', () => copyImage(kit.sheet!))}>Copy sheet</button></div>
            </li>
          )}
          <li>
            {step(kit.sheet ? 3 : 2, 'Prompt', !!done.prompt)}
            <div className="kit-row"><p className="kit-prompt">{kit.prompt}</p><button className="small-btn" onClick={() => copy('prompt', () => copyText(kit.prompt))}>Copy text</button></div>
          </li>
          <li className="kit-actions">
            <a className="small-btn" href="https://chatgpt.com/" target="_blank" rel="noreferrer">Open ChatGPT ↗</a>
            <button className="small-btn" onClick={() => { save(kit.view, 'view.png'); if (kit.sheet) save(kit.sheet, 'references.png'); save(new Blob([kit.prompt], { type: 'text/plain' }), 'prompt.txt') }}>Download files</button>
          </li>
        </ol>
      )}
      <div className="kit-result">
        {step(kit ? (kit.sheet ? 4 : 3) : 4, 'Bring the photo back', false)}
        <div className="kit-row">
          <button className="small-btn" disabled={busy} onClick={pasteResult}>Paste image</button>
          <button className="small-btn" disabled={busy} onClick={() => fileRef.current?.click()}>Choose file…</button>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = '' }} />
        </div>
        <span className="muted small">Or press Cmd/Ctrl+V while this card is focused.</span>
      </div>
      {msg && <p className="hint">{msg}</p>}
    </div>
  )
}

const fmtTime = (n: number) => (n >= 60 ? `${Math.floor(n / 60)}m ${String(Math.round(n % 60)).padStart(2, '0')}s` : `${Math.round(n)}s`)
const useTick = (on: boolean) => { const [, set] = useState(0); useEffect(() => { if (!on) return; const t = window.setInterval(() => set((n) => n + 1), 1000); return () => window.clearInterval(t) }, [on]) }

/** Centered dialog while the photoreal render runs: percent, time left, stop or save. */
function PathTraceProgress({ saveView, saving, onHide }: { saveView: (download: boolean) => void; saving: string; onHide: () => void }) {
  const samples = useStore((s) => s.ptSamples)
  const target = useStore((s) => s.ptTarget)
  const started = useStore((s) => s.ptStartedAt)
  const setMode = useStore((s) => s.setRenderMode)
  const dpr = useStore((s) => s.ptDpr)
  const ceiling = useStore((s) => s.ptCeiling)
  const size = useStore((s) => s.renderSize)
  const quality = useStore((s) => s.pro.quality)
  const done = samples >= target
  useTick(!done)
  const secs = (Date.now() - started) / 1000
  const eta = samples > 4 && !done ? Math.max(0, Math.round((secs / samples) * (target - samples))) : null
  const pct = samples ? Math.min(100, Math.floor((samples / target) * 100)) : 0
  return (
    <div className="modal render-progress" role="dialog" aria-label="Photoreal render" aria-live="polite">
      <div className="rp-body">
        <span className={`rp-ico ${done ? 'done' : ''}`}>{done ? '✓' : Ico.aperture}</span>
        <h3>{done ? 'Render complete' : samples ? 'Rendering photoreal' : 'Preparing the scene…'}</h3>
        <div className="rp-pct">{done ? 100 : pct}<small>%</small></div>
        <div className="bar big"><div style={{ width: `${done ? 100 : pct}%` }} /></div>
        <div className="rp-line">
          <span>{done ? `${samples} samples in ${fmtTime(secs)}` : samples ? `${samples} / ${target} samples` : 'Starting the GPU'}</span>
          <span>{!done && eta !== null ? `about ${fmtTime(eta)} left` : ''}</span>
        </div>
        <span className="muted small">{size.replace('x', '×')} · {QUALITY[quality].label} · {dpr > 1 ? `${dpr}× resolution` : 'screen resolution'}{ceiling ? ' · interior' : ''}</span>
        <p className="hint">{done ? 'Save it to Media, or keep refining by orbiting the camera.' : 'Editing is paused. Orbit the camera behind this window to restart. Hide this window to watch the render.'}</p>
        {saving && <p className="hint ok">{saving}</p>}
      </div>
      <div className="modal-foot rp-foot">
        <button onClick={() => setMode('edit')}>{done ? 'Back to editing' : 'Stop'}</button>
        {!done && <button onClick={onHide}>Hide</button>}
        <span className="grow" />
        {done && <button onClick={() => saveView(true)}>Save + PNG</button>}
        {done && <button className="primary" onClick={() => saveView(false)}>Save to Media</button>}
      </div>
    </div>
  )
}

/** Centered dialog while the AI render runs (the API gives no progress, so the time is an estimate). */
function AiProgress() {
  const [t0] = useState(Date.now())
  useTick(true)
  const secs = (Date.now() - t0) / 1000
  return (
    <div className="modal render-progress" role="dialog" aria-label="AI render" aria-live="polite">
      <div className="rp-body">
        <span className="rp-ico spinning">{Ico.spark}</span>
        <h3>Creating your AI render</h3>
        <div className="bar big indeterminate"><div /></div>
        <div className="rp-line"><span>{fmtTime(secs)} elapsed</span><span>usually under 2 min</span></div>
        <p className="hint">Keep this tab open until it finishes. The image is saved to Media automatically.</p>
      </div>
    </div>
  )
}
export function RenderPanel() {
  const openai = useStore((s) => s.config?.openai ?? true)
  const openSettings = useStore((s) => s.setSettingsOpen)
  const mode = useStore((s) => s.renderMode)
  const setRenderOpen = useStore((s) => s.setRenderOpen)
  const [tab, setTab] = useState<'studio' | 'ai'>('studio')

  const [style, setStyle] = useState('')
  const styles = useExtensions((s) => s.renderStyles)
  const providers = useExtensions((s) => s.providers)
  const [provider, setProvider] = useState('')
  const size = useStore((s) => s.renderSize)
  const setSize = useStore((s) => s.setRenderSize)
  const [quality, setQuality] = useState('high')
  const [useRefs, setUseRefs] = useState(true)
  const [via, setVia] = useState<'api' | 'chatgpt'>('api')
  const [detailed, setDetailed] = useState(true)
  const [showDetails, setShowDetails] = useState(false)
  const sceneData = useStore((s) => s.scene)
  const active = useActiveRefs()
  const ills = useIllustrations((s) => s.list)
  const plan = planRenderRefs(sceneData, active, ills, useRefs, (r) => refLabel(sceneData, r))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const media = useStore((s) => s.media)
  const openMedia = useStore((s) => s.setMediaOpen)
  const [saving, setSaving] = useState('')

  const pt = mode === 'pathtrace'
  const close = () => setRenderOpen(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const saveView = async (alsoDownload: boolean) => {
    setSaving('Saving...')
    try {
      const { item, image } = await saveViewToLibrary()
      if (alsoDownload) download(image, `${item.kind}-${item.createdAt.slice(0, 19).replace(/[:T]/g, '-')}.png`)
      setSaving('Saved to Media')
    } catch (e: any) {
      setSaving(e.message)
    }
    setTimeout(() => setSaving(''), 2000)
  }

  const runAi = async () => {
    setBusy(true)
    setError('')
    try {
      const p = providers.find((x) => x.ext + ':' + x.id === provider)
      if (p) await runProviderRender(p.ext, p.id, style, size, quality)
      else await runAiRender(style, size, quality, useRefs, detailed)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (pt) {
    return (
      <div className="modal-backdrop render-backdrop live">
        <PathTraceProgress saveView={saveView} saving={saving} onHide={close} />
      </div>
    )
  }

  return (
    <div className="modal-backdrop render-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) close() }}>
    <div className="modal render-modal" role="dialog" aria-label="Render">
      <div className="modal-head">
        <div className="rm-title"><h3>Render</h3><span>Pick a method, then render the current view.</span></div>
        <button className="icon" onClick={close} aria-label="Close" title="Close (Esc)">✕</button>
      </div>
      <div className="render-modal-body">
      <div className="render-main">
      <div className="seg rm-tabs" role="tablist" aria-label="Render method">
        <button role="tab" aria-selected={tab === 'studio'} className={tab === 'studio' ? 'on' : ''} onClick={() => setTab('studio')}>{Ico.aperture} Photoreal <small>GPU</small></button>
        <button role="tab" aria-selected={tab === 'ai'} className={tab === 'ai' ? 'on' : ''} onClick={() => setTab('ai')}>{Ico.spark} AI <small>GPT-Image</small></button>
      </div>
      {tab === 'studio' && <StudioRenderColumn saveView={saveView} saving={saving} />}

      {tab === 'ai' && <div className="render-col ai-col">
        <div className="col-head">
          <span className="col-ico ai">{Ico.spark}</span>
          <div className="col-title"><h4>AI photoreal render</h4><span>{via === 'api' ? 'GPT-Image 2.5 Sunburst · API' : 'ChatGPT · your plan'}</span></div>
        </div>
        <div className="seg" role="radiogroup" aria-label="How to render">
          <button role="radio" aria-checked={via === 'api'} className={via === 'api' ? 'on' : ''} onClick={() => setVia('api')}>API (automatic)</button>
          <button role="radio" aria-checked={via === 'chatgpt'} className={via === 'chatgpt' ? 'on' : ''} onClick={() => setVia('chatgpt')}>ChatGPT (copy &amp; paste)</button>
        </div>
        {via === 'api' && !openai && <p className="warn">OpenAI is not connected. <button className="linkbtn" onClick={() => openSettings(true)}>Open Settings</button></p>}
        <CameraSelect />
        <div className="refs-in-use">
          <Switch checked={useRefs} onChange={setUseRefs}>Use references</Switch>
          {plan.uses.length > 0 && (
            <>
              <span className="hint">Product photos for objects in view ({plan.uses.length}):</span>
              <div className="ref-strip">
                {plan.uses.map((u) => (
                  <img key={u.url} src={u.url} alt={u.title ?? ''} title={`Image ${u.image}: ${u.groupName ? `group "${u.groupName}"` : u.items.map((v) => v.item.name).join(', ')}`} />
                ))}
              </div>
            </>
          )}
          {plan.swatches.length > 0 && (
            <>
              <span className="hint">Material textures in view ({plan.swatches.length}):</span>
              <div className="ref-strip">
                {plan.swatches.map((w) => <img key={w.id} src={w.url} alt={w.name} title={`${w.name} → ${w.targets.map((t) => `${t.kind} ${t.part}`).join(', ')}`} />)}
              </div>
            </>
          )}
          {useRefs && active.objectRefs.length > 0 && (
            <>
              <span className="hint">Objects with references in view:</span>
              <div className="ref-strip">
                {active.objectRefs.slice(0, 8).map(({ ref, items }) => (
                  <img key={ref.id} src={ref.url} alt={ref.name} title={`${ref.name} → ${items.map((v) => v.item.name).join(', ')}`} />
                ))}
              </div>
            </>
          )}
          {useRefs && (active.refs.length ? (
            <>
              <span className="hint">
                {active.source === 'view' ? `Pinned on "${active.view?.name}"` : `From rooms in view: ${active.zones.map((z) => z.name).join(', ') || 'whole space'}`}
              </span>
              <div className="ref-strip">
                {active.refs.slice(0, 8).map((r) => <img key={r.id} src={r.url} alt={r.name} title={`${r.name}${r.note ? ` · ${r.note}` : ''}`} />)}
              </div>
            </>
          ) : (
            active.objectRefs.length === 0 && plan.uses.length === 0 && <span className="hint">No references for this view. Add them in the References tab.</span>
          ))}
          <Switch checked={detailed} onChange={setDetailed}>Describe every visible object <button type="button" className="linkbtn plain-link" onClick={(e) => { e.preventDefault(); setShowDetails((v) => !v) }}>{showDetails ? 'hide' : 'preview'}</button></Switch>
          {showDetails && <p className="details-preview">{sceneDetails(sceneData, active, plan.imageOf, plan.swatchOf)}</p>}
        </div>
        <div className="composer">
          <textarea rows={2} value={style} onChange={(e) => setStyle(e.target.value)} placeholder="Describe the mood: warm evening light, oak floor, linen sofa…" />
          {styles.length > 0 && (
            <div className="ext-style-row" role="group" aria-label="Phong cách từ tiện ích">
              {styles.map((st) => <button key={st.ext + ':' + st.id} className="ghost small-btn" title={st.prompt + ' · ' + st.extName} onClick={() => { setStyle(st.prompt); if (st.size) setSize(st.size); if (st.quality) setQuality(st.quality) }}>{st.label}</button>)}
            </div>
          )}
          {providers.length > 0 && (
            <label className="ext-provider"><span>Công cụ render</span>
              <select value={provider} onChange={(e) => setProvider(e.target.value)} aria-label="Công cụ render">
                <option value="">Mặc định (AI)</option>
                {providers.map((p) => <option key={p.ext + ':' + p.id} value={p.ext + ':' + p.id}>{p.label} · {p.extName}</option>)}
              </select>
            </label>
          )}
          <div className="ratio-row" role="radiogroup" aria-label="Aspect ratio">
            {SIZES.map((sz) => {
              const r = ratioOf(sz.value)
              const k = 16 / Math.max(r.w, r.h)
              return (
                <button key={sz.value} role="radio" aria-checked={size === sz.value} className={`ratio ${size === sz.value ? 'on' : ''}`} onClick={() => setSize(sz.value)} title={sz.label}>
                  <span className="ratio-box"><i style={{ width: r.w * k, height: r.h * k }} /></span>
                  <span>{shortRatio(sz.label)}</span>
                </button>
              )
            })}
          </div>
          {via === 'api' && <div className="seg" role="radiogroup" aria-label="Quality">
            {QUALITY_OPTS.map(([v, l]) => <button key={v} role="radio" aria-checked={quality === v} className={quality === v ? 'on' : ''} onClick={() => setQuality(v)}>{l}</button>)}
          </div>}
        </div>
        {via === 'chatgpt' ? <ChatGptKitCard style={style} size={size} useRefs={useRefs} detailed={detailed} /> : (
          <>
        <button className="render-cta ai" disabled={busy || !openai} onClick={runAi}>
          {busy ? <><span className="spin" /> Rendering… up to 2 min</> : <>{Ico.spark} Render from current view</>}
        </button>
        <p className="hint">Uses what the viewport shows now (edit view or path-traced), cropped to the chosen ratio.</p>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>}
      </div>
      <div className="render-results">
        <div className="render-results-head">
          <div className="col-head">
            <span className="col-ico gallery">{Ico.images}</span>
            <div className="col-title"><h4>Recent renders</h4><span>{media.length} in library</span></div>
          </div>
          <button className="small-btn" onClick={() => openMedia(true)}>Open library</button>
        </div>
        <div className="render-results-strip">
          {media.slice(0, 12).map((m) => (
            <button key={m.id} className="recent-render" onClick={() => openMedia(true, m.id)} title={`${m.kind === 'ai' ? 'AI render' : m.kind === 'pathtrace' ? 'Path traced' : 'Viewport'} · ${new Date(m.createdAt).toLocaleString()}`}>
              <img src={m.thumbUrl ?? m.url} alt="" loading="lazy" />
              <span className={`kind-badge ${m.kind}`}>{m.kind === 'ai' ? 'AI' : m.kind === 'pathtrace' ? 'Path traced' : 'View'}</span>
              <span className="recent-time">{new Date(m.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
            </button>
          ))}
          {!media.length && <div className="render-empty">{Ico.images}<span>Renders you make are saved here automatically.</span></div>}
        </div>
      </div>
      </div>
      {busy && <div className="rm-busy"><AiProgress /></div>}
    </div>
    </div>
  )
}
