import { runExternalTool } from './agent'
import './modelDraft'
/**
 * Connects this tab to the local server so outside AIs (via the /mcp endpoint) can drive the app.
 * The server pushes tool calls here; we run them and post the result back.
 * Each tab has an id and reports whether it is in front, so the server sends calls to one tab and keeps to it.
 */
const TAB = (globalThis.crypto?.randomUUID?.() ?? String(Math.random()).slice(2))
const BORN = Date.now()
const state = () => ({ tab: TAB, visible: document.visibilityState === 'visible', focused: document.hasFocus() })
export function startMcpBridge() {
  if (typeof EventSource === 'undefined') return () => {}
  let es: EventSource | null = null
  let stopped = false
  let retry: ReturnType<typeof setTimeout> | undefined
  const report = () => { void post('/api/bridge/state', state()) }
  const connect = () => {
    if (stopped) return
    const s = state()
    es = new EventSource(`/api/bridge/events?tab=${TAB}&born=${BORN}&visible=${s.visible ? 1 : 0}&focused=${s.focused ? 1 : 0}`)
    es.addEventListener('call', async (ev) => {
      let id = ''
      try {
        const msg = JSON.parse((ev as MessageEvent).data)
        id = msg.id
        const out = await runExternalTool(msg.tool, msg.args ?? {})
        await post('/api/bridge/result', { id, ...out })
      } catch (e: any) {
        if (id) await post('/api/bridge/result', { id, error: e?.message || String(e) })
      }
    })
    es.addEventListener('role', (ev) => {
      try { showRole(JSON.parse((ev as MessageEvent).data)) } catch { /* ignore */ }
    })
    es.addEventListener('close', () => { stopped = true; clearTimeout(retry); es?.close(); closedByOther() })
    es.addEventListener('open', report)
    // While the server restarts it can answer with an error. The browser then gives up for good, so connect again by hand.
    es.addEventListener('error', () => {
      if (es && es.readyState === EventSource.CLOSED && !stopped) { es.close(); clearTimeout(retry); retry = setTimeout(connect, 2000) }
    })
  }
  connect()
  document.addEventListener('visibilitychange', report)
  window.addEventListener('focus', report)
  window.addEventListener('blur', report)
  return () => { stopped = true; clearTimeout(retry); es?.close(); document.removeEventListener('visibilitychange', report); window.removeEventListener('focus', report); window.removeEventListener('blur', report); banner?.remove() }
}
let banner: HTMLDivElement | null = null
const DISMISS_KEY = 'builder3d.tabNoticeDismissed'
const BTN = 'margin-left:6px;padding:2px 8px;border-radius:6px;border:1px solid currentColor;background:transparent;color:inherit;font:inherit;cursor:pointer'
const button = (label: string, onClick: () => void, title?: string) => {
  const b = document.createElement('button')
  b.textContent = label
  if (title) b.title = title
  b.style.cssText = BTN
  b.onclick = onClick
  return b
}
/** Another tab asked this one to close. Browsers only allow that for tabs a script opened, so otherwise show a page that says so. */
function closedByOther() {
  banner?.remove(); banner = null
  window.close()
  setTimeout(() => {
    const o = document.createElement('div')
    o.style.cssText = 'position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;gap:12px;align-items:center;justify-content:center;background:#111317;color:#e7e9ed;font:14px/1.5 system-ui,sans-serif;text-align:center;padding:24px'
    const t = document.createElement('div')
    t.textContent = 'This tab was closed from another 3D Builder tab. You can close it.'
    o.append(t, button('Use this tab instead', () => location.reload()))
    document.body.appendChild(o)
  }, 150)
}
/** Several tabs share one app: the extra ones show a notice so nobody edits a Model that the AI is not looking at. */
function showRole(r: { active: boolean; count: number }) {
  if (r.count < 2) { banner?.remove(); banner = null; try { sessionStorage.removeItem(DISMISS_KEY) } catch { /* ignore */ } return }
  let dismissed = false
  try { dismissed = sessionStorage.getItem(DISMISS_KEY) === '1' } catch { /* ignore */ }
  if (dismissed) { banner?.remove(); banner = null; return }
  if (!banner) {
    banner = document.createElement('div')
    banner.setAttribute('role', 'status')
    banner.style.cssText = 'position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:9999;max-width:min(640px,94vw);padding:8px 10px 8px 12px;border-radius:8px;font:12px/1.5 system-ui,sans-serif;background:#2b2412;color:#f0d28a;border:1px solid #f0b429;box-shadow:0 4px 18px rgba(0,0,0,.4);display:flex;flex-wrap:wrap;align-items:center;gap:4px 0'
    document.body.appendChild(banner)
  }
  banner.replaceChildren()
  const msg = document.createElement('span')
  msg.textContent = r.active
    ? `${r.count} 3D Builder tabs are open. The AI drives this one. Close the others so the model is not split.`
    : `${r.count} 3D Builder tabs are open. The AI drives another tab, so its changes do not appear here.`
  banner.append(msg)
  if (r.active) banner.append(button('Close other tabs', () => { void post('/api/bridge/close-others', { tab: TAB }) }, 'Close every 3D Builder tab except this one'))
  else banner.append(button('Drive this tab instead', () => { void post('/api/bridge/claim', { tab: TAB }) }))
  banner.append(button('Dismiss', () => {
    try { sessionStorage.setItem(DISMISS_KEY, '1') } catch { /* ignore */ }
    banner?.remove(); banner = null
  }, 'Hide this notice until the tabs are closed'))
  banner.style.background = r.active ? '#1d2b22' : '#2b2412'
  banner.style.color = r.active ? '#9fd8b4' : '#f0d28a'
  banner.style.borderColor = r.active ? '#3aa86a' : '#f0b429'
}
const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {})
