import { useEffect, useRef, useState, type JSX } from 'react'
import { Viewport } from './Viewport'
import { LeftPanel } from './panels/LeftPanel'
import { Inspector } from './panels/Inspector'
import { RenderPanel } from './panels/RenderPanel'
import { SettingsModal } from './panels/SettingsModal'
import { AgentDock } from './panels/AgentDock'
import { MediaLibrary } from './panels/MediaLibrary'
import { MaterialEditorPanel } from './panels/MaterialEditor'
import { LibraryBrowser } from './panels/LibraryBrowser'
import { ModelStudio } from './panels/ModelStudio'
import { Icon } from './icons'
import { roomWalls } from './plan'
import { ProjectsModal } from './panels/ProjectsModal'
import { ProjectMenu } from './panels/ProjectMenu'
import { DialogHost, dialogOpen, showError } from './dialogs'
import { bootProjects, flushSave, startAutosave } from './project'
import { roofShown, useStore, WALL_MODES, type WallMode } from './store'
import { api } from './api'
import { startMcpBridge } from './mcpBridge'
import { ContextMenuHost, ctxArea, useGlobalContextGuard } from './contextMenu'
import { sceneMenu } from './menus'
import { saveViewToLibrary } from './render'

const DONE = new Set(['success', 'failed', 'cancelled', 'banned', 'expired', 'unknown', 'added'])

function useTripoPolling() {
  const busy = useRef(new Set<string>())
  useEffect(() => {
    const timer = setInterval(async () => {
      const { tasks, upsertTask, addItem } = useStore.getState()
      for (const t of tasks) {
        if (DONE.has(t.status) || t.error || busy.current.has(t.id)) continue
        busy.current.add(t.id)
        try {
          const r = await api.tripoTask(t.id)
          if (r.status === 'success' && r.url) {
            upsertTask({ ...t, status: 'added', progress: 100 })
            addItem('model', { modelUrl: r.url, name: t.label.replace(/\.[a-z0-9]+$/i, ''), size: [0, 0, 0], ...t.place })
          } else {
            upsertTask({ ...t, status: r.status, progress: r.progress })
          }
        } catch (e: any) {
          upsertTask({ ...t, status: 'failed', error: e.message })
        } finally {
          busy.current.delete(t.id)
        }
      }
    }, 3000)
    return () => clearInterval(timer)
  }, [])
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialogOpen() || document.querySelector('.cab-modal')) return
      const el = e.target as HTMLElement
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return
      const s = useStore.getState()
      if (s.renderMode !== 'edit' || s.settingsOpen || s.mediaOpen || s.projectsOpen || s.modelMode || s.libraryOpen) return
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? s.redo() : s.undo() }
      else if (mod && k === 'y') { e.preventDefault(); s.redo() }
      else if (mod && k === 's') { e.preventDefault(); void flushSave().catch((e) => showError(e, 'Could not save project')) }
      else if (mod && k === 'a') { e.preventDefault(); s.selectAll() }
      else if (mod && k === 'g' && e.shiftKey) { e.preventDefault(); if (s.selectedGroupId) s.ungroup(s.selectedGroupId) }
      else if (mod && k === 'g') { e.preventDefault(); if (s.selectedIds.length > 1 && !s.selectedGroupId) s.groupSelection() }
      else if (mod && k === 'd' && s.selectedIds.length) { e.preventDefault(); s.duplicateSelection() }
      else if (mod && k === ',') { e.preventDefault(); s.openSettings() }
      else if ((k === 'delete' || k === 'backspace') && s.buildTool && (s.selectedWall || s.selectedZoneEdit)) {
        e.preventDefault()
        const w = s.selectedWall, z = s.selectedZoneEdit
        s.updateScene((sc) => (w ? { ...sc, walls: (sc.walls?.length ? sc.walls : roomWalls(sc.room)).filter((x) => x.id !== w) } : { ...sc, zones: (sc.zones ?? []).filter((x) => x.id !== z) }))
        s.selectWall(null); s.selectZoneEdit(null)
      }
      else if ((k === 'delete' || k === 'backspace') && (s.selectedIds.length || s.planSelected)) { e.preventDefault(); s.removeSelection() }
      else if (!mod && k === 'w') s.setTool('translate')
      else if (!mod && k === 'e') s.setTool('rotate')
      else if (!mod && k === 'r') s.setTool('scale')
      else if (!mod && k === 'h') s.cycleWallMode()
      else if (k === 'escape' && s.buildTool) { s.selectWall(null); s.selectZoneEdit(null) }
      else if (k === 'escape') s.selectedPart ? s.setSelectedPart(null) : s.select(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

/** Transform tools, top-left of the viewport (like Krea's Move / Rotate / Resize). */
function TransformBar() {
  const tool = useStore((s) => s.tool)
  const setTool = useStore((s) => s.setTool)
  const snap = useStore((s) => s.snap)
  const setSnap = useStore((s) => s.setSnap)
  const tools = [
    { id: 'translate', label: 'Move', key: 'W', icon: Icon.move },
    { id: 'rotate', label: 'Rotate', key: 'E', icon: Icon.rotate },
    { id: 'scale', label: 'Scale', key: 'R', icon: Icon.scale },
  ] as const
  return (
    <div className="vp-bar left" role="toolbar" aria-label="Transform tools">
      {tools.map((t) => (
        <button key={t.id} className={`vp-btn ${tool === t.id ? 'active' : ''}`} onClick={() => setTool(t.id)} title={`${t.label} (${t.key})`} aria-label={t.label} aria-pressed={tool === t.id}>
          <t.icon /><kbd>{t.key}</kbd>
        </button>
      ))}
      <span className="sep" />
      <button className={`vp-btn ${snap ? 'active' : ''}`} onClick={() => setSnap(!snap)} title="Snap to 5 cm and 15°" aria-label="Snap" aria-pressed={snap}>
        <Icon.magnet />
      </button>
    </div>
  )
}

const WALL_LABELS: Record<WallMode, { label: string; title: string; icon: () => JSX.Element }> = {
  up: { label: 'Walls up', title: 'Every wall at full height', icon: Icon.wallUp },
  cutaway: { label: 'Cutaway', title: 'Hide the walls between the camera and the room', icon: Icon.wallCut },
  half: { label: 'Half walls', title: 'Walls cut to 1.1 m; wall decor and ceiling lamps hidden', icon: Icon.wallHalf },
  down: { label: 'Walls down', title: 'Only the base of the walls, to arrange the layout', icon: Icon.wallDown },
}

/** Camera and wall display, top-right of the viewport. */
function ViewBar() {
  const setCamera = useStore((s) => s.setCamera)
  const mode = useStore((s) => s.wallMode)
  const setMode = useStore((s) => s.setWallMode)
  const hasRoof = useStore((s) => !!s.scene.roofs?.length)
  const showRoof = useStore((s) => roofShown(s))
  const setRoofView = useStore((s) => s.setRoofView)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])
  const Cur = WALL_LABELS[mode].icon
  return (
    <div className="vp-bar right" role="toolbar" aria-label="View">
      <button className="vp-btn" onClick={() => setCamera('fit')} title="3D view: frame the whole scene" aria-label="3D view"><Icon.cube /></button>
      <button className="vp-btn" onClick={() => setCamera('plan')} title="Plan view: look straight down" aria-label="Plan view"><Icon.plan /></button>
      {hasRoof && <button className={`vp-btn ${showRoof ? 'active' : ''}`} onClick={() => setRoofView(showRoof ? 'hide' : 'show')} title={showRoof ? 'Hide the roof' : 'Show the roof'} aria-label="Roof" aria-pressed={showRoof}><Icon.roof /></button>}
      <span className="sep" />
      <div className="menu-anchor" ref={ref}>
        <button className={`vp-btn wide ${open ? 'active' : ''}`} onClick={() => setOpen((v) => !v)} title={`Walls: ${WALL_LABELS[mode].label} (H to cycle)`} aria-haspopup="menu" aria-expanded={open}>
          <Cur /><span className="vp-text">{WALL_LABELS[mode].label}</span><Icon.chevron />
        </button>
        {open && (
          <div className="menu" role="menu">
            {WALL_MODES.map((m) => {
              const I = WALL_LABELS[m].icon
              return (
                <button key={m} role="menuitemradio" aria-checked={mode === m} className={`menu-item ${mode === m ? 'on' : ''}`} onClick={() => { setMode(m); setOpen(false) }}>
                  <I /><span><strong>{WALL_LABELS[m].label}</strong><span className="muted small">{WALL_LABELS[m].title}</span></span>
                </button>
              )
            })}
            <span className="menu-foot muted small">Press H to cycle</span>
          </div>
        )}
      </div>
    </div>
  )
}

/** Darkens what the render will crop away (the render is center-cropped to its aspect ratio). */
function FrameGuide() {
  const on = useStore((s) => s.frameGuide)
  const size = useStore((s) => s.renderSize)
  const lens = useStore((s) => s.lens)
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current?.parentElement
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [on])
  if (!on) return null
  const [rw, rh] = size.split('x').map(Number)
  const k = Math.min(box.w / rw, box.h / rh)
  const fw = rw * k, fh = rh * k
  const x = (box.w - fw) / 2, y = (box.h - fh) / 2
  return (
    <div ref={ref} className="frame-guide" aria-hidden>
      <div className="fg-frame" style={{ left: x, top: y, width: fw, height: fh }}>
        <span className="fg-label">{rw}×{rh} · {lens} mm</span>
        <i className="fg-third v1" /><i className="fg-third v2" /><i className="fg-third h1" /><i className="fg-third h2" />
      </div>
    </div>
  )
}

/** Let the user export a browser copy that could not safely be applied to a project. */
function RecoveryCopies() {
  const [keys, setKeys] = useState<string[]>([])
  useEffect(() => {
    const refresh = () => {
      const found = new Set<string>()
      for (const storage of [sessionStorage, localStorage]) {
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i)
          if (!key?.startsWith('builder3d.cache.') || !key.includes('.conflict.')) continue
          found.add(key)
          if (storage === sessionStorage && !localStorage.getItem(key)) {
            try { localStorage.setItem(key, storage.getItem(key)!) } catch { /* the tab still has the copy */ }
          }
        }
      }
      setKeys([...found])
    }
    refresh()
    window.addEventListener('builder:recovery-copies', refresh)
    return () => window.removeEventListener('builder:recovery-copies', refresh)
  }, [])
  if (!keys.length) return null
  const download = (key: string) => {
    const raw = localStorage.getItem(key) ?? sessionStorage.getItem(key)
    if (!raw) return
    let content = raw
    try { const cached = JSON.parse(raw); if (cached?.scene) content = JSON.stringify(cached.scene, null, 2) } catch { /* keep the original copy */ }
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
    const link = document.createElement('a'); link.href = url; link.download = `${key}.json`; link.click(); URL.revokeObjectURL(url)
  }
  return <details className="recovery-copies"><summary>Unsaved copies ({keys.length})</summary><div>{keys.map((key) => <button key={key} onClick={() => download(key)}>Download {key.replace('builder3d.cache.', '')}</button>)}</div></details>
}

function SaveStatus() {
  const state = useStore((s) => s.saveState)
  const at = useStore((s) => s.savedAt)
  const label =
    state === 'saving' ? 'Saving…' : state === 'error' ? 'Not saved · press Cmd/Ctrl+S for details' : state === 'idle' ? 'Unsaved changes' : at ? `Saved ${new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''
  return <span className={`muted small save-status ${state}`} title={`${label}. Changes save to the project folder automatically (Cmd/Ctrl+S saves now)`}>{label}</span>
}

export default function App() {
  useEffect(() => startMcpBridge(), [])
  const undo = useStore((s) => s.undo)
  const redo = useStore((s) => s.redo)
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const mode = useStore((s) => s.renderMode)
  const config = useStore((s) => s.config)
  const setConfig = useStore((s) => s.setConfig)
  const renderOpen = useStore((s) => s.renderOpen)
  const setRenderOpen = useStore((s) => s.setRenderOpen)
  const openSettings = useStore((s) => s.openSettings)
  const needsSetup = useStore((s) => !!s.config && (!s.config.openai || !s.config.tripo))
  const mediaCount = useStore((s) => s.media.length)
  const setMediaOpen = useStore((s) => s.setMediaOpen)
  const [toolsOpen, setToolsOpen] = useState(() => window.innerWidth >= 1250)
  const [inspectorOpen, setInspectorOpen] = useState(() => window.innerWidth >= 1500)
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1500px)')
    const medium = window.matchMedia('(min-width: 1250px)')
    const update = () => { setToolsOpen(medium.matches); setInspectorOpen(wide.matches) }
    wide.addEventListener('change', update); medium.addEventListener('change', update)
    return () => { wide.removeEventListener('change', update); medium.removeEventListener('change', update) }
  }, [])
  const showTools = () => { setToolsOpen(true); if (window.innerWidth <= 900) setInspectorOpen(false) }
  const toggleTools = () => { if (!toolsOpen && window.innerWidth <= 900) setInspectorOpen(false); setToolsOpen(!toolsOpen) }
  const toggleInspector = () => { if (!inspectorOpen && window.innerWidth <= 900) setToolsOpen(false); setInspectorOpen(!inspectorOpen) }
  const [bootError, setBootError] = useState('')
  // Open the last project (or migrate older data into a first project), then autosave.
  const boot = () => { setBootError(''); bootProjects().catch((e) => setBootError(e.message)) }
  useEffect(() => {
    startAutosave()
    boot()
  }, [])

  useTripoPolling()
  useShortcuts()
  // Photoreal render finished: save it to Media (batch renders save their own).
  useEffect(() => {
    const onDone = () => {
      const st = useStore.getState()
      if (!st.pro.autoSave || st.batch?.running || st.renderMode !== 'pathtrace') return
      saveViewToLibrary().catch((e) => console.warn('Auto-save failed', e))
    }
    window.addEventListener('builder:pt-done', onDone)
    return () => window.removeEventListener('builder:pt-done', onDone)
  }, [])
  useEffect(() => {
    api.config()
      .then((c) => {
        setConfig(c)
        // First run: guide the user to enter keys.
        if (!c.openai && !c.tripo) openSettings('connections')
      })
      .catch(() => setConfig({ openai: false, tripo: false }))
  }, [setConfig, openSettings])

  const locked = mode === 'pathtrace'
  const buildActive = useStore((s) => !!s.buildTool)
  const modelMode = useStore((s) => s.modelMode)
  const sideOpen = useStore((s) => !!s.materialEdit)
  useGlobalContextGuard()
  return (
    <div className="app">
      <ContextMenuHost />
      <header className="topbar">
        <strong className="brand">3D Builder</strong>
        <ProjectMenu />
        <div className="group">
          <button className="icon" onClick={undo} disabled={!canUndo || locked} title="Undo (Ctrl/Cmd+Z)" aria-label="Undo"><Icon.undo /></button>
          <button className="icon" onClick={redo} disabled={!canRedo || locked} title="Redo (Ctrl/Cmd+Shift+Z)" aria-label="Redo"><Icon.redo /></button>
        </div>
        <SaveStatus />
        <RecoveryCopies />
        <details className="mobile-actions">
          <summary aria-label="More actions" title="More actions">⋯</summary>
          <div className="mobile-actions-menu">
            <button onClick={undo} disabled={!canUndo || locked}>Undo</button>
            <button onClick={redo} disabled={!canRedo || locked}>Redo</button>
            <button onClick={() => setMediaOpen(true)}>Media{mediaCount ? ` (${mediaCount})` : ''}</button>
            <button onClick={() => openSettings()}>Settings</button>
          </div>
        </details>
        <div className="spacer" />
        <button className="with-icon" onClick={() => setMediaOpen(true)} title="Saved renders"><Icon.image /> Media {mediaCount > 0 && <span className="count">{mediaCount}</span>}</button>
        <button className="icon gear" onClick={() => openSettings()} title="Settings (Ctrl/Cmd+,)" aria-label="Settings">
          <Icon.gear />{needsSetup && <i className="set-dot" title="AI connections need setup" />}
        </button>
        <button className={renderOpen ? 'primary' : 'accent-outline'} onClick={() => setRenderOpen(!renderOpen)}>Render</button>
      </header>

      <main className={`main ${locked ? 'locked' : ''} ${modelMode ? 'studio' : ''} ${toolsOpen ? '' : 'tools-collapsed'} ${inspectorOpen ? '' : 'inspector-collapsed'}`}>
        <button className="panel-edge-toggle tools-edge-toggle" onClick={toggleTools} aria-expanded={toolsOpen} aria-controls="tools-panel" aria-label={toolsOpen ? 'Hide tools panel' : 'Show tools panel'} title={toolsOpen ? 'Hide tools panel' : 'Show tools panel'}>{toolsOpen ? '‹' : '›'}</button>
        <button className="panel-edge-toggle inspector-edge-toggle" onClick={toggleInspector} aria-expanded={inspectorOpen} aria-controls="inspector-panel" aria-label={inspectorOpen ? 'Hide properties panel' : 'Show properties panel'} title={inspectorOpen ? 'Hide properties panel' : 'Show properties panel'}>{inspectorOpen ? '›' : '‹'}</button>
        {modelMode ? <ModelStudio /> : (
          <>
            <LeftPanel onOpen={showTools} />
            <section className={`viewport ${sideOpen ? 'with-side' : ''}`} {...ctxArea(() => sceneMenu())}>
              <Viewport />
              <FrameGuide />
              <MaterialEditorPanel />
              {locked ? <div className="badge">Path tracing preview. Editing is locked.</div> : <>{!buildActive && <TransformBar />}<ViewBar /></>}
              <AgentDock />
            </section>
            <Inspector />
          </>
        )}
      </main>

      {renderOpen && <RenderPanel />}
      <SettingsModal />
      <MediaLibrary />
      <LibraryBrowser />
      <ProjectsModal />
      <DialogHost />
      {bootError && (
        <div className="boot-error">
          Could not open the project: {bootError} <button className="small-btn" onClick={boot}>Try again</button>
        </div>
      )}
    </div>
  )
}
