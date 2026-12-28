import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { ctx, head, SEP } from '../contextMenu'
import { Icon } from '../icons'
import { flushSave, newProject, openProject, projectsApi, renameProject, type ProjectInfo } from '../project'
import { sanitizeScene } from '../../shared/schema'
import { NEW_PROJECT_EVENT } from './ProjectMenu'
import { confirmDialog, showError } from '../dialogs'

const size = (n: number) => (n > 1024 * 1024 * 1024 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n > 1024 * 1024 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`
  return new Date(iso).toLocaleDateString()
}
type Sort = 'recent' | 'name' | 'size'

export function ProjectsModal() {
  const open = useStore((s) => s.projectsOpen)
  const setOpen = useStore((s) => s.setProjectsOpen)
  const current = useStore((s) => s.project)
  const [list, setList] = useState<ProjectInfo[] | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [backupsFor, setBackupsFor] = useState<string | null>(null)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('Untitled project')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('recent')
  const [importOpen, setImportOpen] = useState(false)
  const zipRef = useRef<HTMLInputElement>(null)
  const jsonRef = useRef<HTMLInputElement>(null)
  const refresh = async () => {
    try {
      await flushSave()
      setList(await projectsApi.list())
    } catch (e: any) {
      setError(e.message)
    }
  }
  useEffect(() => { if (open) { setError(''); setQuery(''); setMenuFor(null); setBackupsFor(null); refresh() } else setCreating(false) }, [open])
  // "New project" from the top bar opens this popup with the name form ready.
  useEffect(() => {
    const on = () => { setCreating(true); setNewName('Untitled project') }
    window.addEventListener(NEW_PROJECT_EVENT, on)
    return () => window.removeEventListener(NEW_PROJECT_EVENT, on)
  }, [])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || editing) return
      if (menuFor || importOpen || creating) { setMenuFor(null); setImportOpen(false); setCreating(false) } else setOpen(false)
    }
    const onDown = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.menu-anchor')) { setMenuFor(null); setImportOpen(false) } }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onDown) }
  }, [open, editing, menuFor, importOpen, creating, setOpen])
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const l = (list ?? []).filter((p) => !q || p.name.toLowerCase().includes(q))
    return l.sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'size' ? b.size - a.size : b.updatedAt.localeCompare(a.updatedAt)))
  }, [list, query, sort])
  if (!open) return null
  const run = async (label: string, fn: () => Promise<unknown>, close = false) => {
    setBusy(label)
    setError('')
    try {
      await fn()
      if (close) setOpen(false)
      else await refresh()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }
  const create = () => {
    const n = newName.trim() || 'Untitled project'
    run('Creating', () => newProject(n), true)
  }
  const importScene = async (f: File) => {
    // An older scene .json (from the previous Export button) goes into the open project.
    const raw = JSON.parse(await f.text())
    useStore.getState().replaceScene(sanitizeScene(raw, raw))
  }
  const openIt = (p: ProjectInfo) => (current?.id === p.id ? setOpen(false) : run('Opening', () => openProject(p.id), true))
  const startRename = (p: ProjectInfo) => { setMenuFor(null); setEditing(p.id); setName(p.name) }
  const empty = list !== null && list.length === 0
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="modal projects-modal" role="dialog" aria-modal="true" aria-labelledby="projects-title">
        <header className="modal-head">
          <h3 id="projects-title">Projects</h3>
          <button className="ghost" onClick={() => setOpen(false)}>Close</button>
        </header>
        <div className="proj-toolbar">
          <label className="proj-search"><Icon.search /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search projects" aria-label="Search projects" /></label>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort projects">
            <option value="recent">Recently edited</option>
            <option value="name">Name</option>
            <option value="size">Size</option>
          </select>
          <span className="spacer" />
          {busy && <span className="hint">{busy}…</span>}
          <div className="menu-anchor">
            <button onClick={() => setImportOpen((v) => !v)} aria-haspopup="menu" aria-expanded={importOpen} disabled={!!busy}>Import <Icon.chevron /></button>
            {importOpen && (
              <div className="menu" role="menu">
                <button className="menu-row" role="menuitem" onClick={() => { setImportOpen(false); zipRef.current?.click() }}><Icon.folder /><span className="pm-text">Project (.zip)<span className="muted small">Open a project exported from this app</span></span></button>
                <button className="menu-row" role="menuitem" disabled={!current} onClick={() => { setImportOpen(false); jsonRef.current?.click() }}><Icon.copy /><span className="pm-text">Scene JSON<span className="muted small">Replaces the scene in the open project</span></span></button>
              </div>
            )}
          </div>
          <button className="primary" onClick={() => { setCreating(true); setNewName('Untitled project') }} disabled={!!busy}><Icon.plus /> New project</button>
          <input ref={zipRef} type="file" accept=".zip,application/zip" hidden onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) run('Importing', async () => { const p = await projectsApi.importZip(f); await openProject(p.id) }, true)
          }} />
          <input ref={jsonRef} type="file" accept="application/json,.json" hidden onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) run('Importing scene', () => importScene(f), true)
          }} />
        </div>
        <div className="modal-body">
          {error && <p className="error">{error}</p>}
          {creating && (
            <form className="proj-new" onSubmit={(e) => { e.preventDefault(); create() }}>
              <div className="grow">
                <label className="field-label" htmlFor="new-project-name">Name your project</label>
                <input id="new-project-name" autoFocus onFocus={(e) => e.target.select()} value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={80} />
                <p className="hint">You start with an empty room. Everything saves automatically in <code>projects/</code>.</p>
              </div>
              <button type="button" onClick={() => setCreating(false)}>Cancel</button>
              <button className="primary" type="submit" disabled={!!busy}>Create</button>
            </form>
          )}
          {list === null && !error && <p className="hint">Loading projects…</p>}
          {empty && !creating && (
            <div className="proj-empty">
              <Icon.folder />
              <strong>No projects yet</strong>
              <span className="muted">Create your first project to start designing.</span>
              <button className="primary" onClick={() => setCreating(true)}><Icon.plus /> New project</button>
            </div>
          )}
          {list && list.length > 0 && shown.length === 0 && <p className="hint">No project matches “{query}”.</p>}
          <div className="project-grid">
            {shown.map((p) => {
              const isCurrent = current?.id === p.id
              return (
                <div key={p.id} className={`project-card ${isCurrent ? 'current' : ''}`} {...ctx(() => [
                  head(p.name),
                  { label: isCurrent ? 'Back to this project' : 'Open', run: () => openIt(p) },
                  { label: 'Rename', run: () => startRename(p) },
                  { label: 'Duplicate', run: () => run('Duplicating', () => projectsApi.duplicate(p.id)) },
                  { label: 'Export .zip', run: () => { flushSave(); window.location.href = projectsApi.exportUrl(p.id) } },
                  { label: 'Backups', run: () => setBackupsFor(backupsFor === p.id ? null : p.id) },
                  SEP,
                  { label: 'Delete…', danger: true, disabled: isCurrent ? 'Open another project first' : false, run: async () => { if (await confirmDialog({ title: `Delete "${p.name}"?`, message: 'The project folder is moved to projects/.trash. You can recover it from there.', confirmLabel: 'Delete', danger: true })) run('Deleting', () => projectsApi.remove(p.id)) } },
                ])}>
                  <button className="project-thumb" onClick={() => openIt(p)} title={isCurrent ? 'Back to this project' : 'Open'}>
                    {p.thumb ? <img src={p.thumb} alt="" /> : <span className="muted"><Icon.cube /></span>}
                    {isCurrent && <span className="kind-badge ai">Open</span>}
                  </button>
                  <div className="project-meta">
                    <div className="grow">
                      {editing === p.id ? (
                        <input
                          autoFocus
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          onBlur={() => { setEditing(null); if (name.trim() && name.trim() !== p.name) run('Renaming', () => renameProject(p.id, name.trim())) }}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(null) }}
                          aria-label="Project name"
                        />
                      ) : (
                        <button className="project-name ellipsis" onClick={() => openIt(p)} onDoubleClick={() => startRename(p)} title={p.name}>{p.name}</button>
                      )}
                      <span className="muted small">Edited {ago(p.updatedAt)} · {p.items} objects · {p.media} renders · {size(p.size)}</span>
                    </div>
                    <div className="menu-anchor">
                      <button className="icon" aria-label={`Actions for ${p.name}`} aria-haspopup="menu" aria-expanded={menuFor === p.id} onClick={() => setMenuFor(menuFor === p.id ? null : p.id)}><Icon.dots /></button>
                      {menuFor === p.id && (
                        <div className="menu compact" role="menu">
                          {!isCurrent && <button className="menu-row" role="menuitem" onClick={() => { setMenuFor(null); openIt(p) }}>Open</button>}
                          <button className="menu-row" role="menuitem" onClick={() => startRename(p)}>Rename</button>
                          <button className="menu-row" role="menuitem" onClick={() => { setMenuFor(null); run('Duplicating', () => projectsApi.duplicate(p.id)) }}>Duplicate</button>
                          <a className="menu-row" role="menuitem" href={projectsApi.exportUrl(p.id)} onClick={() => { flushSave(); setMenuFor(null) }} download>Export .zip</a>
                          <button className="menu-row" role="menuitem" onClick={() => { setMenuFor(null); setBackupsFor(backupsFor === p.id ? null : p.id) }}>Backups</button>
                          <span className="menu-sep" />
                          <button
                            className="menu-row danger"
                            role="menuitem"
                            disabled={isCurrent}
                            title={isCurrent ? 'Open another project first' : 'Move to projects/.trash'}
                            onClick={async () => { setMenuFor(null); if (await confirmDialog({ title: `Delete "${p.name}"?`, message: 'The project folder is moved to projects/.trash. You can recover it from there.', confirmLabel: 'Delete', danger: true })) run('Deleting', () => projectsApi.remove(p.id)) }}
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  {backupsFor === p.id && <Backups id={p.id} isCurrent={isCurrent} onRestored={() => setOpen(false)} />}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
function Backups({ id, isCurrent, onRestored }: { id: string; isCurrent: boolean; onRestored: () => void }) {
  const [items, setItems] = useState<{ file: string; savedAt: string; size: number }[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { projectsApi.backups(id).then(setItems).catch((e) => setError(e.message)) }, [id])
  const restore = async (file: string) => {
    if (!isCurrent) await openProject(id)
    const scene = await projectsApi.backup(id, file)
    // Restoring is a normal edit: it saves automatically and can be undone.
    useStore.getState().replaceScene(sanitizeScene(scene, scene))
    onRestored()
  }
  if (error) return <p className="error">{error}</p>
  if (!items) return <p className="hint">Loading backups...</p>
  if (!items.length) return <p className="hint">No backups yet. A snapshot is kept every 5 minutes while you work (last 30).</p>
  return (
    <ul className="backup-list">
      {items.map((b) => (
        <li key={b.file}>
          <span>{new Date(b.savedAt).toLocaleString()}</span>
          <span className="muted small">{size(b.size)}</span>
          <button className="small-btn" onClick={async () => { if (await confirmDialog({ title: 'Restore this version?', message: 'The current scene is replaced. Cmd+Z undoes it.', confirmLabel: 'Restore' })) restore(b.file).catch((e) => showError(e)) }}>Restore</button>
        </li>
      ))}
    </ul>
  )
}
