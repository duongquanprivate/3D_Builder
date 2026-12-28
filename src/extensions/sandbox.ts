import type { InstalledInfo, Permission } from '../../shared/extensions'
import { runExternalTool } from '../agent'
import { alertDialog, confirmDialog, promptDialog } from '../dialogs'
import { useStore } from '../store'
/**
 * Runs the script of an extension in a Web Worker. The worker is loaded from /api/extensions/:id/worker.js, which the server
 * sends with a policy that forbids network access and loading more code. Everything the script can do reaches the app through
 * the calls below, and each call is checked against the permissions the user accepted for that extension.
 */
type Json = unknown
const WRITE_TOOLS = new Set(['add_items', 'update_items', 'delete_items', 'group_items', 'ungroup', 'move_group', 'set_material', 'select_item', 'convert_to_cabinet'])
const MAX_SCENE_ITEMS = 2000
const need = (ext: InstalledInfo, p: Permission) => { if (!ext.grants.includes(p)) throw new Error(`The extension was not given the "${p}" permission`) }
async function handle(ext: InstalledInfo, method: string, args: any): Promise<Json> {
  const st = useStore.getState()
  switch (method) {
    case 'scene.read': {
      need(ext, 'scene:read')
      const s = st.scene
      return {
        project: st.project?.name ?? '',
        selection: st.selectedIds.slice(0, MAX_SCENE_ITEMS),
        groups: (s.groups ?? []).map((g) => ({ id: g.id, name: g.name })),
        room: { width: s.room?.width, depth: s.room?.depth, height: s.room?.height },
        items: s.items.slice(0, MAX_SCENE_ITEMS).map((i) => ({ id: i.id, kind: i.kind, name: i.name, position: i.position, rotationY: i.rotationY, size: i.size, color: i.color, material: i.material, groupId: i.groupId ?? null, variant: i.variant ?? null })),
      }
    }
    case 'scene.tool': {
      const name = String(args?.name)
      if (!WRITE_TOOLS.has(name)) throw new Error(`Tool "${name}" is not available to extensions`)
      need(ext, 'scene:write')
      const r = await runExternalTool(name, (args?.args && typeof args.args === 'object' ? args.args : {}) as Record<string, any>)
      if (r.error) throw new Error(r.error)
      return r.result ?? { ok: true }
    }
    case 'ui.notify': need(ext, 'ui'); void alertDialog({ title: ext.manifest.name, message: String(args?.text ?? '').slice(0, 1000), tone: args?.kind === 'error' ? 'error' : 'info' }); return true
    case 'ui.prompt': need(ext, 'ui'); return promptDialog({ title: String(args?.title ?? ext.manifest.name).slice(0, 80), message: args?.message ? String(args.message).slice(0, 400) : undefined, label: args?.label ? String(args.label).slice(0, 80) : undefined, defaultValue: String(args?.defaultValue ?? '').slice(0, 200), maxLength: 200 })
    case 'ui.confirm': need(ext, 'ui'); return confirmDialog({ title: String(args?.title ?? ext.manifest.name).slice(0, 80), message: String(args?.message ?? '').slice(0, 400), danger: !!args?.danger })
    case 'net.fetch': {
      need(ext, 'network')
      const r = await fetch(`/api/extensions/${ext.manifest.id}/net`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: args?.url, init: args?.init }) })
      const body = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(body?.error || `Request failed (${r.status})`)
      return body
    }
    default: throw new Error(`Unknown call ${method}`)
  }
}
export class ExtWorker {
  private worker: Worker | null = null
  private runs = new Map<number, { resolve: (v: Json) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>()
  private seq = 0
  private ready: Promise<void> | null = null
  constructor(private ext: () => InstalledInfo | undefined, private id: string) {}
  private start() {
    if (this.ready) return this.ready
    this.ready = new Promise<void>((resolve, reject) => {
      const w = new Worker(`/api/extensions/${this.id}/worker.js`, { name: `ext:${this.id}` })
      this.worker = w
      const timer = setTimeout(() => { this.stop(); reject(new Error('The extension did not start')) }, 8000)
      w.onerror = (e) => { clearTimeout(timer); this.stop(); reject(new Error(e.message || 'The extension script failed to load')) }
      w.onmessage = async (e: MessageEvent) => {
        const m = e.data
        if (!m || typeof m !== 'object') return
        if (m.t === 'ready') { clearTimeout(timer); resolve() }
        else if (m.t === 'call') {
          const ext = this.ext()
          try {
            if (!ext || !ext.enabled) throw new Error('The extension is turned off')
            w.postMessage({ t: 'result', id: m.id, value: await handle(ext, String(m.method), m.args) })
          } catch (err: any) { w.postMessage({ t: 'result', id: m.id, error: String(err?.message ?? err) }) }
        } else if (m.t === 'done') {
          const run = this.runs.get(m.id)
          if (!run) return
          clearTimeout(run.timer); this.runs.delete(m.id)
          if (m.error) run.reject(new Error(m.error)); else run.resolve(m.value)
        }
      }
    })
    return this.ready
  }
  /** Runs a registered command or render provider and waits for its answer. */
  async run(kind: 'command' | 'provider', id: string, arg: Json, timeoutMs: number): Promise<Json> {
    await this.start()
    return new Promise((resolve, reject) => {
      const runId = ++this.seq
      const timer = setTimeout(() => { this.runs.delete(runId); reject(new Error('The extension took too long')); this.stop() }, timeoutMs)
      this.runs.set(runId, { resolve, reject, timer })
      this.worker!.postMessage({ t: 'run', kind, id, arg, runId })
    })
  }
  stop() {
    this.worker?.terminate(); this.worker = null; this.ready = null
    for (const r of this.runs.values()) { clearTimeout(r.timer); r.reject(new Error('The extension was stopped')) }
    this.runs.clear()
  }
}
