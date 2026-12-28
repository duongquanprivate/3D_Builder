import { useEffect, useRef, useState, type JSX } from 'react'
import { api, type SettingKey, type Settings } from '../api'
import { RENDER_SIZES } from '../render'
import { QUALITY, useStore, WALL_MODES, type SettingsTab } from '../store'
import { Icon } from '../icons'
import { Row, SelectField } from './ui'
import { ExtensionsTab } from './ExtensionsPanel'
import { getThemeMode, setThemeMode, subscribeTheme, THEME_MODES, type ThemeMode } from '../theme'

type Test = { state: 'idle' | 'testing' | 'ok' | 'fail'; message?: string }

const CHAT_MODELS = ['gpt-6.2-sol']
const IMAGE_MODELS = ['gpt-image-2.5-sunburst', 'gpt-image-2.5-flare']

function TestResult({ t }: { t: Test }) {
  if (t.state === 'idle') return null
  if (t.state === 'testing') return <p className="hint">Testing...</p>
  return <p className={t.state === 'ok' ? 'ok-text' : 'error'}>{t.message}</p>
}

/** Model picker. An empty value means the server default; a saved model that is not in the list stays selectable. */
function ModelField({ label, id, value, onChange, options }: { label: string; id: string; value: string; onChange: (v: string) => void; options: string[] }) {
  const list = value && !options.includes(value) ? [value, ...options] : options
  return (
    <div className="grow">
      <label className="field-label" htmlFor={id}>{label}</label>
      <select id={id} className="mono" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Default ({options[0]})</option>
        {list.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  )
}
function OpenAICard({ saved, onSaved }: { saved: Settings | null; onSaved: (msg: string, patch: Partial<Record<SettingKey, string | null>>) => Promise<boolean> }) {
  const [key, setKey] = useState('')
  const [show, setShow] = useState(false)
  const [chatModel, setChatModel] = useState('')
  const [imageModel, setImageModel] = useState('')
  const [test, setTest] = useState<Test>({ state: 'idle' })

  useEffect(() => {
    setChatModel(saved?.OPENAI_MODEL.value || '')
    setImageModel(saved?.OPENAI_IMAGE_MODEL.value || '')
    setKey('')
  }, [saved])

  const dirty =
    !!key.trim() ||
    chatModel.trim() !== (saved?.OPENAI_MODEL.value || '') ||
    imageModel.trim() !== (saved?.OPENAI_IMAGE_MODEL.value || '')

  const save = () => {
    const patch: Partial<Record<SettingKey, string | null>> = {}
    if (key.trim()) patch.OPENAI_API_KEY = key.trim()
    if (chatModel.trim() !== (saved?.OPENAI_MODEL.value || '')) patch.OPENAI_MODEL = chatModel.trim() || null
    if (imageModel.trim() !== (saved?.OPENAI_IMAGE_MODEL.value || '')) patch.OPENAI_IMAGE_MODEL = imageModel.trim() || null
    onSaved('OpenAI settings saved.', patch)
  }

  const runTest = async () => {
    setTest({ state: 'testing' })
    try {
      const r = await api.testConnection('openai', key)
      setTest({ state: r.ok ? 'ok' : 'fail', message: r.message })
    } catch (e: any) {
      setTest({ state: 'fail', message: e.message })
    }
  }

  const k = saved?.OPENAI_API_KEY
  return (
    <section className="card">
      <div className="card-head">
        <h4>OpenAI</h4>
        <span className={`pill ${k?.set ? 'on' : ''}`}>{k?.set ? 'Key saved' : 'Not set'}</span>
      </div>
      <p className="hint">Room generation and object edits use the scene model. The AI photoreal render uses the image model.</p>
      <div className="field">
        <label className="field-label" htmlFor="openai-key">API key</label>
        <div className="row">
          <input
            id="openai-key"
            className="grow mono"
            type={show ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={k?.set ? `Saved ${k.preview}. Type to replace.` : 'sk-...'}
          />
          <button className="ghost" onClick={() => setShow((v) => !v)}>{show ? 'Hide' : 'Show'}</button>
          {k?.set && <button className="ghost danger" onClick={() => onSaved('OpenAI key removed.', { OPENAI_API_KEY: null })}>Remove</button>}
        </div>
      </div>
      <div className="row">
        <ModelField label="Scene model" id="chat-model" value={chatModel} onChange={setChatModel} options={CHAT_MODELS} />
        <ModelField label="Image model" id="image-model" value={imageModel} onChange={setImageModel} options={IMAGE_MODELS} />
      </div>
      <div className="row">
        <button onClick={runTest} disabled={test.state === 'testing'} title="Checks the key and that both models are available">Test connection</button>
        <a className="link" href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">Get a key</a>
        <div className="grow" />
        <button className="primary" disabled={!dirty} onClick={save}>Save</button>
      </div>
      <TestResult t={test} />
    </section>
  )
}

function TripoStudioCard({ saved, onSaved }: { saved: Settings | null; onSaved: (msg: string, patch: Partial<Record<SettingKey, string | null>>) => Promise<boolean> }) {
  const setConfig = useStore((s) => s.setConfig)
  const [connected, setConnected] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const poll = useRef<number | null>(null)

  const refresh = async () => {
    const s = await api.studioStatus()
    setConnected(s.connected)
    api.config().then(setConfig).catch(() => {})
    return s.connected
  }

  const stopPolling = () => {
    if (poll.current) window.clearInterval(poll.current)
    poll.current = null
  }

  useEffect(() => {
    refresh().catch((e) => setError(e.message))
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type !== 'tripo-studio') return
      stopPolling()
      setBusy(false)
      refresh()
    }
    window.addEventListener('message', onMsg)
    return () => {
      window.removeEventListener('message', onMsg)
      stopPolling()
    }
  }, [])

  const connect = async () => {
    setBusy(true)
    setError('')
    // Open the window synchronously so the browser does not block it as a popup.
    const win = window.open('about:blank', 'tripo-studio-oauth', 'width=520,height=720')
    try {
      const r = await api.studioConnect()
      if (r.connected || !r.url) {
        win?.close()
        await refresh()
        setBusy(false)
        return
      }
      if (win) win.location.href = r.url
      else window.location.href = r.url
      // Fallback in case postMessage does not arrive (e.g. the window was closed).
      stopPolling()
      poll.current = window.setInterval(async () => {
        if ((await refresh().catch(() => false)) || win?.closed) {
          stopPolling()
          setBusy(false)
          refresh().catch(() => {})
        }
      }, 1500)
    } catch (e: any) {
      win?.close()
      setError(e.message)
      setBusy(false)
    }
  }

  const disconnect = async () => {
    setBusy(true)
    try {
      await api.studioDisconnect()
      await refresh()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <h4>Tripo Studio</h4>
        <span className={`pill ${connected ? 'on' : ''}`}>{connected === null ? 'Checking...' : connected ? 'Connected' : 'Not connected'}</span>
      </div>
      <p className="hint">Image-to-3D and text-to-3D run on your Tripo Studio account and use its credits. Sign in with OAuth; no API key needed.</p>
      <div className="row">
        {connected ? (
          <button className="danger" disabled={busy} onClick={disconnect}>Disconnect</button>
        ) : (
          <button className="primary" disabled={busy || connected === null} onClick={connect}>{busy ? 'Waiting for sign-in...' : 'Connect Tripo Studio'}</button>
        )}
        {busy && !connected && <button className="ghost" onClick={() => { stopPolling(); setBusy(false) }}>Cancel</button>}
        <a className="link" href="https://studio.tripo3d.ai" target="_blank" rel="noreferrer">Open Studio</a>
      </div>
      {saved && (
        <div>
          <label className="field-label" htmlFor="tripo-profile">Generation quality</label>
          <select
            id="tripo-profile"
            value={saved.TRIPO_PROFILE.value}
            onChange={(e) => onSaved('Tripo generation quality saved.', { TRIPO_PROFILE: e.target.value })}
          >
            {Object.entries(saved.tripoProfiles).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <p className="hint">Credit numbers are Tripo's reference estimates. Your Studio plan decides the actual charge and export limits.</p>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  )
}

const TABS: { id: SettingsTab; label: string; hint: string; icon: () => JSX.Element }[] = [
  { id: 'general', label: 'General', hint: 'Editor and camera', icon: Icon.gear },
  { id: 'render', label: 'Render', hint: 'Photoreal output', icon: Icon.camera },
  { id: 'connections', label: 'Connections', hint: 'OpenAI and Tripo', icon: Icon.sparkle },
  { id: 'extensions', label: 'Tiện ích', hint: 'Gói mở rộng và marketplace', icon: Icon.shapes },
  { id: 'storage', label: 'Files & backup', hint: 'Where your work lives', icon: Icon.folder },
  { id: 'shortcuts', label: 'Shortcuts', hint: 'Keyboard', icon: Icon.pointer },
]
const WALL_LABEL: Record<(typeof WALL_MODES)[number], string> = { up: 'Walls up', cutaway: 'Cutaway', half: 'Half walls', down: 'Walls down' }
const MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
const MOD = MAC ? '⌘' : 'Ctrl'
/** Each shortcut lists alternative key combos; "Mod" is Cmd on a Mac and Ctrl elsewhere. */
const SHORTCUTS: { title: string; items: { label: string; combos: string[][] }[] }[] = [
  { title: 'Tools', items: [
    { label: 'Move', combos: [['W']] },
    { label: 'Rotate', combos: [['E']] },
    { label: 'Scale', combos: [['R']] },
    { label: 'Cycle wall display', combos: [['H']] },
  ] },
  { title: 'Edit', items: [
    { label: 'Undo', combos: [['Mod', 'Z']] },
    { label: 'Redo', combos: [['Mod', 'Shift', 'Z']] },
    { label: 'Duplicate', combos: [['Mod', 'D']] },
    { label: 'Select all', combos: [['Mod', 'A']] },
    { label: 'Group', combos: [['Mod', 'G']] },
    { label: 'Ungroup', combos: [['Mod', 'Shift', 'G']] },
    { label: 'Delete', combos: [['Delete'], ['⌫']] },
    { label: 'Deselect', combos: [['Esc']] },
  ] },
  { title: 'App', items: [
    { label: 'Save now', combos: [['Mod', 'S']] },
    { label: 'Open Settings', combos: [['Mod', ',']] },
  ] },
]
function Keys({ combos }: { combos: string[][] }) {
  return (
    <span className="keys">
      {combos.map((c, i) => (
        <span key={i} className="combo">
          {i > 0 && <em>or</em>}
          {c.map((k) => <kbd key={k}>{k === 'Mod' ? MOD : k === 'Shift' && MAC ? '⇧' : k}</kbd>)}
        </span>
      ))}
    </span>
  )
}
function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="set-group">
      <h4>{title}</h4>
      {hint && <p className="hint">{hint}</p>}
      <div className="set-rows">{children}</div>
    </section>
  )
}
function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="set-row">
      <span><strong>{label}</strong>{hint && <span className="muted small">{hint}</span>}</span>
      <input type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}
function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="set-row">
      <span><strong>{label}</strong>{hint && <span className="muted small">{hint}</span>}</span>
      {children}
    </div>
  )
}
const THEME_LABEL: Record<ThemeMode, string> = { system: 'System', light: 'Light', dark: 'Dark' }
function GeneralTab() {
  const [theme, setTheme] = useState<ThemeMode>(getThemeMode)
  useEffect(() => subscribeTheme(() => setTheme(getThemeMode())), [])
  const snap = useStore((s) => s.snap)
  const setSnap = useStore((s) => s.setSnap)
  const wallMode = useStore((s) => s.wallMode)
  const setWallMode = useStore((s) => s.setWallMode)
  const lens = useStore((s) => s.lens)
  const setLens = useStore((s) => s.setLens)
  const frameGuide = useStore((s) => s.frameGuide)
  const setFrameGuide = useStore((s) => s.setFrameGuide)
  const size = useStore((s) => s.renderSize)
  const setSize = useStore((s) => s.setRenderSize)
  return (
    <>
      <Group title="Appearance">
        <Field label="Theme" hint="System follows your device. Light and Dark override it.">
          <select value={theme} onChange={(e) => setThemeMode(e.target.value as ThemeMode)} aria-label="Theme">
            {THEME_MODES.map((m) => <option key={m} value={m}>{THEME_LABEL[m]}</option>)}
          </select>
        </Field>
      </Group>
      <Group title="Editing">
        <Toggle label="Snap" hint="Move in 5 cm steps and rotate in 15° steps." checked={snap} onChange={setSnap} />
        <Field label="Walls" hint="How walls show while you edit. Press H to cycle.">
          <select value={wallMode} onChange={(e) => setWallMode(e.target.value as typeof wallMode)} aria-label="Wall display">
            {WALL_MODES.map((m) => <option key={m} value={m}>{WALL_LABEL[m]}</option>)}
          </select>
        </Field>
      </Group>
      <Group title="Camera and frame">
        <Field label="Lens" hint="Focal length of the editor camera (12 to 135 mm).">
          <input type="number" min={12} max={135} value={lens} onChange={(e) => setLens(Number(e.target.value) || lens)} aria-label="Lens in millimeters" />
        </Field>
        <Field label="Output size" hint="Size of saved renders. The frame guide shows this crop.">
          <select value={size} onChange={(e) => setSize(e.target.value)} aria-label="Render size">
            {RENDER_SIZES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </Field>
        <Toggle label="Show the render frame" hint="Darkens what the render will crop away." checked={frameGuide} onChange={setFrameGuide} />
      </Group>
    </>
  )
}
function RenderTab() {
  const pro = useStore((s) => s.pro)
  const setPro = useStore((s) => s.setPro)
  const target = useStore((s) => s.ptTarget)
  const setTarget = useStore((s) => s.setPtTarget)
  return (
    <>
      <Group title="Quality" hint="Photoreal GPU render. More samples means less noise and a longer wait.">
        <Field label="Preset">
          <select value={pro.quality} onChange={(e) => setPro({ quality: e.target.value as typeof pro.quality })} aria-label="Quality">
            {(Object.keys(QUALITY) as (keyof typeof QUALITY)[]).map((q) => <option key={q} value={q}>{QUALITY[q].label} · {QUALITY[q].samples} samples</option>)}
          </select>
        </Field>
        <Field label="Samples" hint="Set by the preset; change it for this session.">
          <SelectField value={String(target) as any} options={['64', '128', '256', '512', '1024', '2048', '4096']} onChange={(v) => setTarget(Number(v))} label="Samples" className="tiny" />
        </Field>
        <Toggle label="Denoise while rendering" checked={pro.denoise} onChange={(v) => setPro({ denoise: v })} />
      </Group>
      <Group title="Camera look">
        <Row label="Exposure" help="Brightness in stops (EV). +1 is twice as bright.">
          <div className="pp-pair"><input className="pp-range" type="range" min={-3} max={3} step={0.1} value={pro.ev} onChange={(e) => setPro({ ev: Number(e.target.value) })} aria-label="Exposure" /><span className="muted small tabular">{pro.ev > 0 ? '+' : ''}{pro.ev.toFixed(1)} EV</span></div>
        </Row>
        <Field label="Tone" hint="How bright light rolls off into white.">
          <SelectField value={pro.tone} options={[{ value: 'agx', label: 'Natural (AgX)' }, { value: 'aces', label: 'Filmic (ACES)' }, { value: 'neutral', label: 'Neutral' }]} onChange={(t) => setPro({ tone: t })} label="Tone mapping" />
        </Field>
        <Toggle label="Depth of field" hint="Soften what is nearer or farther than the focus." checked={pro.dof} onChange={(v) => setPro({ dof: v })} />
        {pro.dof && (
          <Field label="Aperture" hint="Lower f-numbers blur more.">
            <SelectField value={String(pro.fStop) as any} options={['1.4', '2', '2.8', '4', '5.6', '8'].map((f) => ({ value: f, label: `f/${f}` }))} onChange={(f) => setPro({ fStop: Number(f) })} label="Aperture" className="tiny" />
          </Field>
        )}
        <Field label="Interior mode" hint="Closes the ceiling and raises walls when the camera is inside a room.">
          <SelectField value={pro.interior} options={[{ value: 'auto', label: 'Auto' }, { value: 'on', label: 'Always' }, { value: 'off', label: 'Off (as edited)' }]} onChange={(v) => setPro({ interior: v })} label="Interior mode" />
        </Field>
      </Group>
      <Group title="After rendering">
        <Toggle label="Save to Media when finished" checked={pro.autoSave} onChange={(v) => setPro({ autoSave: v })} />
      </Group>
    </>
  )
}
function StorageTab() {
  const project = useStore((s) => s.project)
  const saveState = useStore((s) => s.saveState)
  const setProjectsOpen = useStore((s) => s.setProjectsOpen)
  const setOpen = useStore((s) => s.setSettingsOpen)
  return (
    <>
      <Group title="Current project">
        <Field label={project?.name ?? 'Opening…'} hint={saveState === 'saved' ? 'All changes are saved.' : saveState === 'saving' ? 'Saving…' : 'Saving automatically.'}>
          <button onClick={() => { setOpen(false); setProjectsOpen(true) }}>Manage projects</button>
        </Field>
      </Group>
      <Group title="Where files live" hint="Everything stays on this computer.">
        <Field label="Projects" hint="Scene, models, references, chat attachments, renders and backups."><code>projects/&lt;name&gt;/</code></Field>
        <Field label="Deleted projects" hint="Moved here, never erased. Copy a folder back to restore it."><code>projects/.trash/</code></Field>
        <Field label="Backups" hint="A snapshot every 5 minutes while you work (last 30). Restore from Projects, then Backups."><code>projects/&lt;name&gt;/backups/</code></Field>
        <Field label="Object collections"><code>collections/</code></Field>
      </Group>
    </>
  )
}
function ShortcutsTab() {
  return (
    <div className="sc-grid">
      {SHORTCUTS.map((g) => (
        <section key={g.title} className="set-group">
          <h4>{g.title}</h4>
          <div className="sc-list">
            {g.items.map((it) => (
              <div key={it.label} className="sc-row"><span>{it.label}</span><Keys combos={it.combos} /></div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
export function SettingsModal() {
  const open = useStore((s) => s.settingsOpen)
  const setOpen = useStore((s) => s.setSettingsOpen)
  const tab = useStore((s) => s.settingsTab)
  const setTab = (t: SettingsTab) => useStore.setState({ settingsTab: t })
  const setConfig = useStore((s) => s.setConfig)
  const config = useStore((s) => s.config)
  const [saved, setSaved] = useState<Settings | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loadTick, setLoadTick] = useState(0)
  const [loadError, setLoadError] = useState('')
  useEffect(() => {
    if (!open || tab !== 'connections') return
    setError('')
    setNotice('')
    setLoadError('')
    api.settings().then(setSaved).catch((e) => setLoadError(e.message))
  }, [open, tab, loadTick])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, setOpen])
  if (!open) return null
  const save = async (msg: string, patch: Partial<Record<SettingKey, string | null>>) => {
    setError('')
    setNotice('')
    try {
      setSaved(await api.saveSettings(patch))
      api.config().then(setConfig).catch(() => {})
      setNotice(msg)
      return true
    } catch (e: any) {
      setError(e.message)
      return false
    }
  }
  const current = TABS.find((t) => t.id === tab) ?? TABS[0]
  const needsSetup = !config?.openai || !config?.tripo
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <nav className="set-nav" aria-label="Settings sections">
          <h3 id="settings-title">Settings</h3>
          {TABS.map((t) => (
            <button key={t.id} className={`set-tab ${tab === t.id ? 'active' : ''}`} aria-current={tab === t.id} onClick={() => setTab(t.id)}>
              <t.icon /><span>{t.label}</span>
              {t.id === 'connections' && needsSetup && <i className="set-dot" title="Not fully connected" />}
            </button>
          ))}
        </nav>
        <div className="set-main">
          <header className="modal-head">
            <div><h3>{current.label}</h3><span className="muted small">{current.hint}</span></div>
            <button className="ghost" onClick={() => setOpen(false)} aria-label="Close">Close</button>
          </header>
          <div className="modal-body">
            {tab === 'general' && <GeneralTab />}
            {tab === 'render' && <RenderTab />}
            {tab === 'storage' && <StorageTab />}
            {tab === 'extensions' && <ExtensionsTab />}
            {tab === 'shortcuts' && <ShortcutsTab />}
            {tab === 'connections' && (
              <>
                <p className="hint">Stored on this computer: the OpenAI key in <code>.env</code>, the Tripo Studio sign-in in <code>.tripo-studio.json</code>. The browser never receives them.</p>
                {loadError && <p className="error">{loadError} <button className="linkbtn" onClick={() => setLoadTick((n) => n + 1)}>Retry</button></p>}
                <OpenAICard saved={saved} onSaved={save} />
                <TripoStudioCard key={loadTick} saved={saved} onSaved={save} />
                {error && <p className="error">{error}</p>}
                {notice && <p className="ok-text">{notice}</p>}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
