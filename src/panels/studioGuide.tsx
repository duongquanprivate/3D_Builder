/**
 * First-run help for the Model mode panels: a "Getting started" checklist (left) and an empty state
 * with a part picker (right). Progress is worked out from the document, plus two remembered flags.
 * Longer explanations stay in the "?" and "i" popovers.
 */
import { useEffect, type JSX } from 'react'
import { create } from 'zustand'
import { useCollections } from '../objects'
import { addPart, setStudio, useStudio } from '../modelStudio'
import { Help, useStudioUi } from './studioUi'
import { startDraw } from './ModelStudio'

const KEY = 'builder3d.studioGuide'
interface G { picked: boolean; look: boolean; hidden: boolean; collapsed: boolean }
const load = (): G => { try { return { picked: false, look: false, hidden: false, collapsed: false, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return { picked: false, look: false, hidden: false, collapsed: false } } }
const useGuide = create<G>(() => load())
useGuide.subscribe((s) => { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private mode */ } })
const patch = (p: Partial<G>) => useGuide.setState(p)

let wired = false
/** Marks steps as done when the user selects a part or opens the Look tab. Runs once. */
function wire() {
  if (wired) return
  wired = true
  const check = () => {
    const st = useStudio.getState()
    if (!st.doc.parts.length) { if (useGuide.getState().picked || useGuide.getState().look) patch({ picked: false, look: false }); return }
    if (st.selected.length) {
      if (!useGuide.getState().picked) patch({ picked: true })
      if (useStudioUi.getState().tabs.right === 'look' && !useGuide.getState().look) patch({ look: true })
    }
  }
  useStudio.subscribe(check)
  useStudioUi.subscribe(check)
}

const Tick = () => <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m3.5 8.5 3 3 6-7" /></svg>

const STARTERS: { id: 'box' | 'extrude' | 'lathe'; label: string; sub: string; svg: JSX.Element }[] = [
  { id: 'box', label: 'Box', sub: 'Seat, shelf, block', svg: <path d="M4 8 12 4l8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8" /> },
  { id: 'extrude', label: 'Outline', sub: 'Draw a top or panel', svg: <path d="M5 17 8 6l8 2 3 9zM5 17" strokeDasharray="2 2.5" /> },
  { id: 'lathe', label: 'Turn', sub: 'Vase, round leg', svg: <path d="M9 4c-3 3 2 5-1 8s-1 5 0 8M15 4c-3 3 2 5-1 8s-1 5 0 8" /> },
]
function pickStarter(id: 'box' | 'extrude' | 'lathe') { if (id === 'box') addPart('box'); else startDraw(id) }

/** Starter shapes as cards, shown when the object has no parts. */
export function StarterCards() {
  return (
    <div className="starter-grid" role="group" aria-label="Start with a shape">
      {STARTERS.map((s) => (
        <button key={s.id} type="button" className="starter" onClick={() => pickStarter(s.id)}>
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden>{s.svg}</svg>
          <b>{s.label}</b><small>{s.sub}</small>
        </button>
      ))}
    </div>
  )
}

/** Starter cards on their own, for when the checklist is hidden. */
export function StartersIfHidden() { return useGuide((g) => g.hidden) ? <StarterCards /> : null }

/** The checklist at the top of Object. Hides itself once dismissed; "Getting started" brings it back. */
export function GettingStarted() {
  wire()
  const g = useGuide()
  const doc = useStudio((s) => s.doc)
  const selected = useStudio((s) => s.selected)
  const col = useCollections((s) => s.list).find((c) => c.id === doc.collection)
  useEffect(() => { wire() }, [])
  const complete = !!col && !!doc.category && doc.spaces.length > 0
  const steps = [
    { t: 'Add a shape', s: 'Pick one below, or ask the agent.', done: doc.parts.length > 0 },
    { t: 'Select it', s: 'Click it in the 3D view or the list.', done: g.picked, act: doc.parts.length ? { label: 'Select', run: () => setStudio({ selected: [doc.parts[0].id], selVerts: [], selFaces: [], mode: 'object' }) } : undefined },
    { t: 'Choose its look', s: 'Open the Look tab on the right.', done: g.look, act: selected.length ? { label: 'Open Look', run: () => useStudioUi.getState().setTab('right', 'look') } : undefined },
    { t: 'Fill in the library details', s: 'Collection, type and room.', done: complete, act: { label: 'Fill in', run: () => { const u = useStudioUi.getState(); useStudioUi.setState({ tabs: { ...u.tabs, left: 'object' }, open: { ...u.open, details: true }, jump: { id: 'details', nonce: Date.now() } }) } } },
    { t: 'Save it', s: 'Use Save to Library below.', done: !!doc.id },
  ]
  const n = steps.filter((x) => x.done).length
  const cur = steps.findIndex((x) => !x.done)
  if (g.hidden) return <button type="button" className="linkbtn small gs-reopen" onClick={() => patch({ hidden: false, collapsed: false })}>Show getting started ({n}/{steps.length})</button>
  return (
    <section className="gs" aria-label="Getting started">
      <div className="gs-head">
        <button type="button" className="gs-toggle" aria-expanded={!g.collapsed} onClick={() => patch({ collapsed: !g.collapsed })}>
          <b>{n === steps.length ? 'All done' : 'Getting started'}</b><span>{n} of {steps.length}</span>
        </button>
        <Help title="Getting started" label="About the checklist">Five steps from an empty object to a saved one. Steps tick themselves as you go. You can do them in any order, and the tool finder (<kbd>/</kbd>) reaches everything else.</Help>
        <button type="button" className="gs-x" onClick={() => patch({ hidden: true })} aria-label="Hide getting started" title="Hide">×</button>
      </div>
      <div className="gs-bar" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={n}><i style={{ width: `${(n / steps.length) * 100}%` }} /></div>
      {!g.collapsed && (
        <ol className="gs-list">
          {steps.map((x, i) => (
            <li key={x.t} className={`${x.done ? 'done' : ''} ${i === cur ? 'now' : ''}`}>
              <span className="gs-dot" aria-hidden>{x.done ? <Tick /> : i + 1}</span>
              <span className="gs-text"><b>{x.t}{i === cur && !x.act && <em>Start here</em>}</b>{i === cur && <small>{x.s}</small>}</span>
              {i === cur && x.act && <button type="button" className="small-btn" onClick={x.act.run}>{x.act.label}</button>}
            </li>
          ))}
        </ol>
      )}
      {!g.collapsed && !doc.parts.length && <StarterCards />}
    </section>
  )
}

/** Right panel with nothing selected: say what to do, and offer the parts as quick picks. */
export function SelectPrompt() {
  const doc = useStudio((s) => s.doc)
  const none = !doc.parts.length
  return (
    <div className="select-prompt">
      <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden><path d="m5 3 14 7-6 2-2 6z" /></svg>
      <b>{none ? 'Nothing to edit yet' : 'Make a selection'}</b>
      <span>{none ? 'Add a shape from the left panel or the toolbar.' : 'Click a part in the 3D view to edit it here.'}</span>
      {!none && (
        <div className="sp-chips" role="group" aria-label="Pick a part">
          {doc.parts.slice(0, 8).map((p) => <button key={p.id} type="button" className="fchip" onClick={() => setStudio({ selected: [p.id], selVerts: [], selFaces: [], mode: 'object' })}>{p.name}</button>)}
          {doc.parts.length > 8 && <span className="muted small">+{doc.parts.length - 8} more in the list</span>}
        </div>
      )}
    </div>
  )
}

/** "?" that says what each tab is for. */
export function TabGuide({ items }: { items: [string, string][] }) {
  return (
    <Help title="What the tabs do" label="What the tabs do">
      <ul className="tab-guide">{items.map(([a, b]) => <li key={a}><b>{a}</b> {b}</li>)}</ul>
    </Help>
  )
}
