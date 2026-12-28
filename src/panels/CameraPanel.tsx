import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { Icon } from '../icons'
import { viewportApi } from '../Viewport'
import { goToView, saveCurrentView } from '../references'
import { LENS_PRESETS, cancelBatch, cornerShot, eyeLevel, levelCamera, runBatch, setHeight } from '../cameraShots'
import { Help } from './ui'
import { DEFAULT_LENS, LENS_RANGE, type SavedView } from '../../shared/schema'

const NO_VIEWS: SavedView[] = []

/** Current camera pose, refreshed while the panel is open. */
function useCameraPose() {
  const [pose, setPose] = useState(() => viewportApi.cameraState())
  useEffect(() => {
    const t = window.setInterval(() => setPose(viewportApi.cameraState()), 400)
    return () => window.clearInterval(t)
  }, [])
  return pose
}

const lensName = (mm: number) => [...LENS_PRESETS].reverse().find((p) => mm >= p.mm - 4)?.label ?? 'Ultra wide'

/** Camera tab: lens, height and photographer presets; saved cameras; batch rendering. */
export function CameraPanel() {
  const lens = useStore((s) => s.lens)
  const setLens = useStore((s) => s.setLens)
  const views = useStore((s) => s.scene.views ?? NO_VIEWS)
  const refs = useStore((s) => s.scene.references)
  const zones = useStore((s) => s.scene.zones)
  const activeViewId = useStore((s) => s.activeViewId)
  const updateScene = useStore((s) => s.updateScene)
  const setCamera = useStore((s) => s.setCamera)
  const batch = useStore((s) => s.batch)
  const openai = useStore((s) => s.config?.openai ?? true)
  const pose = useCameraPose()
  const [name, setName] = useState('')
  const [zoneId, setZoneId] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [kinds, setKinds] = useState({ pathtrace: true, ai: false })
  const [samples, setSamples] = useState(256)
  const [quality, setQuality] = useState('high')
  const [openRefs, setOpenRefs] = useState<string | null>(null)
  const [error, setError] = useState('')
  const zone = zones?.find((z) => z.id === zoneId) ?? zones?.[0]
  const height = pose ? pose.position[1] : 1.5

  const patchView = (id: string, patch: Partial<SavedView>, key?: string) =>
    updateScene((s) => ({ ...s, views: (s.views ?? []).map((v) => (v.id === id ? { ...v, ...patch } : v)) }), key)
  const save = async () => {
    await saveCurrentView(name.trim() || `Camera ${views.length + 1}`)
    setName('')
  }
  /** Re-saves a camera at the current pose and lens (keeps its name and references). */
  const update = async (v: SavedView) => {
    const cam = viewportApi.cameraState()
    if (!cam) return
    const shots = await viewportApi.captureViews([], { maxWidth: 320 })
    patchView(v.id, { position: cam.position, target: cam.target, lens: useStore.getState().lens, thumb: shots[0]?.image ?? v.thumb })
  }
  const start = async () => {
    setError('')
    const list = views.filter((v) => picked.has(v.id))
    try {
      await runBatch(list, { ...kinds, samples, quality })
    } catch (e: any) {
      setError(e.message)
    }
  }
  const running = !!batch?.running
  const done = batch?.jobs.filter((j) => j.status === 'done' || j.status === 'failed').length ?? 0

  return (
    <div className="camera-panel">
      <section className="cam-card">
        <div className="cam-head">
          <span className="field-label">Lens<Help side="right" text="Small numbers show more of the room; large numbers zoom in on details." /></span>
          <span className="cam-value">{lens} mm <span className="muted">· {lensName(lens)}</span>{lens !== DEFAULT_LENS && <> <button className="linkbtn small" onClick={() => setLens(DEFAULT_LENS)}>Reset</button></>}</span>
        </div>
        <div className="lens-chips" role="group" aria-label="Lens presets">
          {LENS_PRESETS.map((p) => (
            <button key={p.mm} className={`lens-chip ${lens === p.mm ? 'on' : ''}`} onClick={() => setLens(p.mm)} title={`${p.label}: ${p.hint}`}>
              <strong>{p.mm}</strong><span>{p.label}</span>
            </button>
          ))}
        </div>
        <input type="range" min={LENS_RANGE[0]} max={LENS_RANGE[1]} value={lens} onChange={(e) => setLens(Number(e.target.value))} aria-label="Focal length" />

        <div className="cam-head">
          <span className="field-label">Camera height</span>
          <span className="cam-value">{height.toFixed(2)} m</span>
        </div>
        <input type="range" min={0.3} max={3.2} step={0.05} value={Math.min(3.2, Math.max(0.3, height))} onChange={(e) => setHeight(Number(e.target.value))} aria-label="Camera height" />
        <div className="cam-actions">
          <button onClick={() => eyeLevel()} title="Move to 1.5 m and look level, like a photographer standing in the room">Eye level</button>
          <button onClick={levelCamera} title="Remove the tilt so vertical lines stay straight">Straighten</button>
          <button onClick={() => setCamera('plan')} title="Look straight down">Top-down</button>
          <button onClick={() => setCamera('fit')} title="Frame the whole space">Whole space</button>
        </div>
      </section>

      {!!zones?.length && (
        <section className="cam-card">
          <div className="cam-head">
            <span className="field-label">Room shots<Help side="right" text="Pick a corner to shoot the room from there at eye level. Use a wide lens (16-24 mm) for small rooms." /></span>
            <select value={zone?.id ?? ''} onChange={(e) => setZoneId(e.target.value)} aria-label="Room">
              {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
            </select>
          </div>
          <div className="corner-pad" role="group" aria-label="Shoot from a corner">
            {([0, 1, 3, 2] as const).map((c) => (
              <button key={c} onClick={() => zone && cornerShot(zone, c)} title="Shoot from this corner at eye level" aria-label={`Corner ${c + 1}`}>
                <span className={`corner-dot c${c}`} />
              </button>
            ))}
            <button className="corner-center" onClick={() => zone && setCamera({ view: 'zone', zone: zone.id })} title="Overview of this room from above">Overview</button>
          </div>
        </section>
      )}

      <section className="cam-card">
        <div className="row">
          <input className="grow" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} placeholder="Name, e.g. Living room from entrance" aria-label="Camera name" />
          <button className="primary" onClick={save}>Save camera</button>
        </div>
      </section>

      <div className="cam-list-head">
        <span className="field-label">Saved cameras <span className="muted">{views.length}</span></span>
        {views.length > 1 && (
          <button className="linkbtn small" onClick={() => setPicked(picked.size === views.length ? new Set() : new Set(views.map((v) => v.id)))}>
            {picked.size === views.length ? 'Clear' : 'Select all'}
          </button>
        )}
      </div>
      {views.map((v) => {
        const on = picked.has(v.id)
        const job = batch?.jobs.filter((j) => j.viewId === v.id)
        return (
          <div key={v.id} className={`cam-shot ${activeViewId === v.id ? 'active' : ''} ${on ? 'picked' : ''}`}>
            <button className="cam-thumb" onClick={() => goToView(v)} title="Look through this camera">
              {v.thumb ? <img src={v.thumb} alt="" /> : <span>Go</span>}
              <span className="lens-badge">{v.lens ?? DEFAULT_LENS} mm</span>
            </button>
            <div className="cam-body">
              <div className="row">
                <input type="checkbox" checked={on} onChange={() => setPicked((p) => { const n = new Set(p); n.has(v.id) ? n.delete(v.id) : n.add(v.id); return n })} aria-label={`Include ${v.name} in the batch render`} title="Include in batch render" />
                <input className="grow" value={v.name} onChange={(e) => patchView(v.id, { name: e.target.value }, `view-name:${v.id}`)} aria-label="Camera name" />
              </div>
              <div className="row cam-row-actions">
                <button className="small-btn" onClick={() => update(v)} title="Replace with the current camera and lens">Update</button>
                <button className="small-btn" onClick={() => setOpenRefs(openRefs === v.id ? null : v.id)} title="References used when rendering this camera">
                  Refs {v.refIds.length ? v.refIds.length : 'auto'}
                </button>
                <button className="small-btn danger-text icon-only" onClick={() => updateScene((s) => ({ ...s, views: (s.views ?? []).filter((x) => x.id !== v.id) }))} title="Delete camera" aria-label="Delete camera"><Icon.trash /></button>
              </div>
              {job?.length ? <span className="muted small">{job.map((j) => `${j.kind === 'ai' ? 'AI' : 'Path traced'}: ${j.status}${j.error ? ` (${j.error})` : ''}`).join(' · ')}</span> : null}
              {openRefs === v.id && (
                <>
                  <span className="hint">{v.refIds.length ? 'Uses only these references:' : 'Uses the references of the rooms it shows. Pick some to use these instead:'}</span>
                  {refs?.length ? (
                    <div className="ref-pick">
                      {refs.map((r) => (
                        <button key={r.id} className={v.refIds.includes(r.id) ? 'on' : ''} title={r.name}
                          onClick={() => patchView(v.id, { refIds: v.refIds.includes(r.id) ? v.refIds.filter((x) => x !== r.id) : [...v.refIds, r.id] })}>
                          <img src={r.url} alt={r.name} />
                        </button>
                      ))}
                    </div>
                  ) : <span className="hint">No references in this project yet.</span>}
                </>
              )}
            </div>
          </div>
        )
      })}
      {!views.length && <p className="hint">No saved cameras yet.</p>}

      {views.length > 0 && (
        <section className="cam-card batch">
          <span className="field-label">Batch render</span>
          <div className="batch-row">
            <label className="check"><input type="checkbox" checked={kinds.pathtrace} onChange={(e) => setKinds({ ...kinds, pathtrace: e.target.checked })} /> Path traced</label>
            <select value={samples} onChange={(e) => setSamples(Number(e.target.value))} disabled={!kinds.pathtrace} aria-label="Samples per camera">
              {[64, 128, 256, 512, 1024].map((n) => <option key={n} value={n}>{n} samples</option>)}
            </select>
          </div>
          <div className="batch-row">
            <label className="check"><input type="checkbox" checked={kinds.ai} disabled={!openai} onChange={(e) => setKinds({ ...kinds, ai: e.target.checked })} /> AI photoreal</label>
            <select value={quality} onChange={(e) => setQuality(e.target.value)} disabled={!kinds.ai} aria-label="AI quality">
              <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
            </select>
          </div>
          {running ? (
            <>
              <div className="bar"><div style={{ width: `${(done / Math.max(1, batch!.jobs.length)) * 100}%` }} /></div>
              <div className="row">
                <span className="hint grow">Rendering {Math.min(done + 1, batch!.jobs.length)} of {batch!.jobs.length}...</span>
                <button className="small-btn" onClick={cancelBatch} disabled={batch?.cancel}>{batch?.cancel ? 'Stopping...' : 'Cancel'}</button>
              </div>
            </>
          ) : (
            <button className="primary full" disabled={!picked.size || (!kinds.ai && !kinds.pathtrace)} onClick={start}>
              Render {picked.size || 'selected'} camera{picked.size === 1 ? '' : 's'}{kinds.ai && kinds.pathtrace ? ' (both types)' : ''}
            </button>
          )}
          {!running && batch && <p className="hint">Last batch: {batch.jobs.filter((j) => j.status === 'done').length} of {batch.jobs.length} done. Results are in <button className="linkbtn" onClick={() => useStore.getState().setMediaOpen(true)}>Media</button>.</p>}
          {kinds.ai && <p className="hint">AI renders use credits: one image per camera.</p>}
          {error && <p className="error">{error}</p>}
        </section>
      )}
    </div>
  )
}
