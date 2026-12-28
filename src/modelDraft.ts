import { draftState, useStudio, type ModelDoc } from './modelStudio'
/**
 * Keeps the Model being built in this browser (localStorage) so a reload, a crash or a dev-server refresh does not lose it.
 * It comes back as it was; "New object" or an empty model clears it. Reference pictures and undo history are not kept.
 */
const KEY = 'builder3d.modelDraft'
const MAX_BYTES = 4_000_000
const DAY = 24 * 3600 * 1000
function restore() {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return
    const d = JSON.parse(raw) as { at: number; doc: ModelDoc }
    if (!d?.doc || !Array.isArray(d.doc.parts) || !d.doc.parts.length || Date.now() - d.at > 7 * DAY) return
    useStudio.setState({ doc: d.doc, dirty: true })
    draftState.restored = true
    draftState.at = d.at
  } catch { /* a broken draft is ignored */ }
}
let timer: ReturnType<typeof setTimeout> | undefined
function save() {
  const doc = useStudio.getState().doc
  try {
    if (!doc.parts.length) { localStorage.removeItem(KEY); return }
    const text = JSON.stringify({ at: Date.now(), doc })
    if (text.length > MAX_BYTES) return
    localStorage.setItem(KEY, text)
  } catch { /* storage full or private mode */ }
}
let last = useStudio.getState().doc
restore()
last = useStudio.getState().doc
useStudio.subscribe((s) => {
  if (s.doc === last) return
  last = s.doc
  clearTimeout(timer)
  timer = setTimeout(save, 600)
})
window.addEventListener('pagehide', () => { clearTimeout(timer); save() })
