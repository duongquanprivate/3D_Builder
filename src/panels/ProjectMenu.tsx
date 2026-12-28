import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { Icon } from '../icons'
import { flushSave, openProject, projectsApi, renameProject, type ProjectInfo } from '../project'
import { showError } from '../dialogs'

/** Asks the Projects popup to open with its "new project" form ready. */
export const NEW_PROJECT_EVENT = 'builder:new-project'
export function startNewProject() {
  useStore.getState().setProjectsOpen(true)
  window.dispatchEvent(new Event(NEW_PROJECT_EVENT))
}

/** Project switcher in the top bar: rename, switch between recent projects, start a new one. */
export function ProjectMenu() {
  const project = useStore((s) => s.project)
  const setProjectsOpen = useStore((s) => s.setProjectsOpen)
  const [open, setOpen] = useState(false)
  const [recent, setRecent] = useState<ProjectInfo[]>([])
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    setName(project?.name ?? '')
    setError('')
    flushSave().then(() => projectsApi.list()).then((l) => setRecent(l.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))).catch((e) => setError(e.message))
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', key) }
  }, [open])
  const rename = () => {
    const n = name.trim()
    if (project && n && n !== project.name) renameProject(project.id, n).catch((e) => setError(e.message))
  }
  const go = (fn: () => void) => { setOpen(false); fn() }
  const others = recent.filter((p) => p.id !== project?.id).slice(0, 5)
  return (
    <div className="menu-anchor" ref={ref}>
      <button className={`project-btn ${open ? 'active' : ''}`} onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} title="Projects: switch, create, rename">
        <Icon.folder /><span className="ellipsis">{project?.name ?? 'Opening…'}</span><Icon.chevron />
      </button>
      {open && (
        <div className="menu left project-menu" role="menu">
          <label className="pm-name">
            <span className="field-label">Project name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} maxLength={80} aria-label="Project name" />
          </label>
          <button className="menu-row accent" role="menuitem" onClick={() => go(startNewProject)}><Icon.plus /> New project</button>
          {others.length > 0 && <span className="menu-label">Recent</span>}
          {others.map((p) => (
            <button key={p.id} className="menu-row" role="menuitem" onClick={() => go(() => { openProject(p.id).catch((e) => showError(e)) })}>
              <span className="pm-thumb">{p.thumb ? <img src={p.thumb} alt="" /> : <Icon.cube />}</span>
              <span className="pm-text"><span className="ellipsis">{p.name}</span><span className="muted small">{new Date(p.updatedAt).toLocaleDateString()} · {p.items} objects</span></span>
            </button>
          ))}
          <span className="menu-sep" />
          <button className="menu-row" role="menuitem" onClick={() => go(() => setProjectsOpen(true))}><Icon.grid /> All projects…</button>
          {project && <a className="menu-row" role="menuitem" href={projectsApi.exportUrl(project.id)} onClick={() => { flushSave(); setOpen(false) }} download><Icon.copy /> Export this project (.zip)</a>}
          {error && <p className="error small">{error}</p>}
        </div>
      )}
    </div>
  )
}
