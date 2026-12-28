import type express from 'express'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { AGENT_TOOLS, agentInstructions } from './agent'

/**
 * MCP server for 3D Builder, for local use (no OAuth: the server only listens on 127.0.0.1).
 *
 * An outside AI (Claude Code, Kiro, Cursor, ...) connects to http://127.0.0.1:PORT/mcp and calls the same
 * tools the built-in assistant has. The scene lives in the browser, so each call is forwarded to the open
 * 3D Builder tab over Server-Sent Events, the tab runs it and posts the result back. The outside AI pays
 * for its own tokens; the app's OpenAI key is not used (except by the few tools that call image or 3D APIs).
 */

const CALL_TIMEOUT_MS = 10 * 60 * 1000
/** Ordinary tools answer within seconds; if one does not, fail it so the AI client does not hang. Paid and long tools keep the long limit. */
const SHORT_CALL_TIMEOUT_MS = 90 * 1000
/** Screenshots: the browser gives up on a stuck picture after 50 s, so the server waits a little longer than that and no more. */
const CAPTURE_TOOLS = new Set(['capture_view', 'model_capture', 'model_compare'])
const CAPTURE_CALL_TIMEOUT_MS = 60 * 1000
const LONG_TOOLS = new Set(['ai_render', 'tripo_image_to_3d', 'tripo_text_to_3d', 'path_trace', 'render_batch'])
type Pending = { resolve: (v: BridgeResult) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
export interface BridgeResult { result?: any; images?: string[]; error?: string }
interface TabInfo { id: string; res: express.Response; visible: boolean; focused: boolean; /** when the page was opened (not when it connected), so a server restart picks the same tab again */ born: number }
const tabs = new Map<string, TabInfo>()
const pending = new Map<string, Pending>()
/** The tab that runs the calls. It stays the same until it closes, or goes to the background while another tab is in front, so Model mode state does not jump between tabs. */
let activeId = ''
function chooseTab(): TabInfo | undefined {
  const all = [...tabs.values()]
  if (!all.length) return undefined
  const cur = tabs.get(activeId)
  if (cur && (cur.visible || !all.some((t) => t.visible))) return cur
  const pool = all.some((t) => t.visible) ? all.filter((t) => t.visible) : all
  const next = pool.sort((x, y) => Number(y.focused) - Number(x.focused) || x.born - y.born)[0]
  activeId = next.id
  return next
}
/** Tells every tab whether it is the one being driven, so an extra tab can say so. */
function announce() {
  const act = chooseTab()
  for (const t of tabs.values()) t.res.write(`event: role\ndata: ${JSON.stringify({ active: t.id === act?.id, count: tabs.size })}\n\n`)
}
const tabNote = () => (tabs.size > 1 ? `${tabs.size} 3D Builder tabs are open. Calls go to one of them (the one in front; it stays the same until it closes). Close the extra tabs so the Model state is not split.` : undefined)
/** Runs a tool in the active 3D Builder tab. */
function callBrowser(tool: string, args: unknown): Promise<BridgeResult> {
  const info = chooseTab()
  const tab = info?.res
  if (!tab) return Promise.reject(new Error('3D Builder is not open in a browser. Open http://localhost:5173, then try again.'))
  // A picture needs a tab the browser is drawing. A hidden tab would only answer after the 60 s limit, so say so at once.
  if (CAPTURE_TOOLS.has(tool) && info && !info.visible) return Promise.reject(new Error(`${tool} needs the 3D Builder tab in front: the browser does not draw a tab in the background. Bring http://localhost:5173 to the front (keep it there until the picture comes back), then call again. Other model_* tools work in the background.`))
  const id = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    const limit = LONG_TOOLS.has(tool) ? CALL_TIMEOUT_MS : CAPTURE_TOOLS.has(tool) ? CAPTURE_CALL_TIMEOUT_MS : SHORT_CALL_TIMEOUT_MS
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Tool ${tool} did not answer within ${limit / 1000} s. ${info && !info.visible ? 'The tab is in the background, so the browser slows it down: bring it to the front. ' : ''}Is the 3D Builder tab open and not frozen? Try app_status, then call again.${tabNote() ? ' ' + tabNote() : ''}`)) }, limit)
    pending.set(id, { resolve, reject, timer })
    tab.write(`event: call\ndata: ${JSON.stringify({ id, tool, args })}\n\n`)
  })
}

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }
const MAX_IMAGE_BYTES = 15 * 1024 * 1024
/** A path on this computer (not a link, not a picture the app already serves). */
const looksLikeFilePath = (v: string) => /^(file:\/\/|~[\\/]|[A-Za-z]:[\\/])/.test(v) || (v.startsWith('/') && !/^\/(uploads|library|files|collections|exports|api)\//.test(v))
/** Reads a picture file for the AI: only image files, up to 15 MB. Returns a data URL the browser tab can use. */
function readLocalImage(raw: string): { dataUrl: string; name: string } | { error: string } {
  let p = raw.trim()
  if (p.startsWith('file://')) { try { p = decodeURIComponent(new URL(p).pathname) } catch { return { error: `"${raw.slice(0, 80)}" is not a valid file link` } } }
  if (p.startsWith('~')) p = path.join(os.homedir(), p.slice(1))
  p = path.resolve(p)
  const mime = IMAGE_TYPES[path.extname(p).toLowerCase()]
  if (!mime) return { error: `Only picture files can be read (png, jpg, jpeg, webp, gif). "${path.basename(p)}" is not one.` }
  let st: fs.Stats
  try { st = fs.statSync(p) } catch { return { error: `No file at ${p}. Check the path (it must be an absolute path on the computer running 3D Builder).` } }
  if (!st.isFile()) return { error: `${p} is not a file` }
  if (st.size > MAX_IMAGE_BYTES) return { error: `${path.basename(p)} is ${(st.size / 1048576).toFixed(1)} MB; the limit is 15 MB. Save a smaller copy.` }
  try { return { dataUrl: `data:${mime};base64,${fs.readFileSync(p).toString('base64')}`, name: path.basename(p) } } catch (e: any) { return { error: `Could not read ${p}: ${e?.message || e}` } }
}
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i
/** Blocks other websites (DNS rebinding, cross-site requests) from reaching the unauthenticated endpoints. */
function localOnly(req: express.Request, res: express.Response, next: express.NextFunction) {
  const origin = req.get('origin')
  if (!LOCAL_HOST.test(req.get('host') ?? '') || (origin && !LOCAL_ORIGIN.test(origin))) {
    res.status(403).json({ error: 'Local access only' })
    return
  }
  next()
}

const EXTRA_TOOLS = [
  {
    name: 'app_status',
    description: 'Is the 3D Builder browser tab connected? Returns the open project, scene counts, and what the user is doing. Call this first.',
    inputSchema: { type: 'object' as const, properties: {}, additionalProperties: false },
  },
  {
    name: 'list_tools',
    description: 'The tools this server offers right now, with a version number. Use it when your own tool list may be old (newer tools missing): compare "version" with the one you saw, and read a tool\'s full parameters with name. Tools that your client did not load can still be run with call_tool.',
    inputSchema: { type: 'object' as const, properties: { name: { type: 'string', description: 'one tool: return its description and parameters' }, filter: { type: 'string', description: 'only tools whose name contains this text, e.g. "model_"' } }, additionalProperties: false },
  },
  {
    name: 'call_tool',
    description: 'Run any tool by name, even one that is missing from your own tool list (the list is cached by many clients and can be older than the server). Same arguments as the tool itself. Use list_tools to see names and parameters.',
    inputSchema: { type: 'object' as const, properties: { name: { type: 'string' }, arguments: { type: 'object', description: 'the tool\'s arguments' } }, required: ['name'], additionalProperties: false },
  },
  {
    name: 'say',
    description: 'Show a short message to the user in the 3D Builder chat panel (for example a summary of what you did).',
    inputSchema: { type: 'object' as const, properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  },
]
const PAID = new Set(['ai_render', 'tripo_image_to_3d', 'tripo_text_to_3d'])
const TOOL_LIST = [
  ...EXTRA_TOOLS,
  ...AGENT_TOOLS.map((t) => ({
    name: t.name,
    description: PAID.has(t.name) ? `${t.description} (Spends the app's own API credits, unlike the other tools.)` : t.description,
    inputSchema: t.parameters as { type: 'object'; properties: Record<string, unknown> },
  })),
]
/** Changes whenever a tool is added, removed or described differently. */
const TOOLS_VERSION = crypto.createHash('sha1').update(JSON.stringify(TOOL_LIST.map((t) => [t.name, t.description, t.inputSchema]))).digest('hex').slice(0, 10)
const NAMES = new Set(TOOL_LIST.map((t) => t.name))
const PROPS = new Map(TOOL_LIST.map((t) => [t.name, new Set(Object.keys((t.inputSchema as { properties?: Record<string, unknown> }).properties ?? {}))]))
/** Model tools used to ignore arguments they did not know (radius, height...). Name them in an error instead. */
function unknownArgs(tool: string, args: Record<string, unknown>) {
  if (!tool.startsWith('model_')) return null
  const known = PROPS.get(tool)
  const bad = Object.keys(args).filter((k) => !known?.has(k))
  return bad.length ? `Unknown argument(s) for ${tool}: ${bad.join(', ')}. Valid arguments: ${[...known!].join(', ')}. (Shape sizes go inside "params"; call model_guide for exact names.)` : null
}

const INSTRUCTIONS = `${agentInstructions(false)}

MCP notes
- You are an outside assistant driving the 3D Builder app through MCP. The user sees every change live in the app. There is no automatic scene JSON per step: call get_scene before editing and after big changes.
- Call app_status first. It shows whether the app is open, how many browser tabs are connected (use one) and the tool-list version. Many clients cache the tool list: if a tool you expect (model_seam, model_piping, model_seat_legs...) is missing, call list_tools and run it with call_tool. capture_view returns screenshots you can look at.
- Reply to the user in the chat of your own client; use "say" only for a short note that should stay in the app.`

type ToolReply = { isError?: boolean; content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[] }
const fail = (text: string): ToolReply => ({ isError: true, content: [{ type: 'text', text }] })
const ok = (value: unknown): ToolReply => ({ content: [{ type: 'text', text: JSON.stringify(value).slice(0, 100_000) }] })
async function runTool(name: string, args: Record<string, unknown>, depth = 0): Promise<ToolReply> {
  if (name === 'list_tools') {
    const one = typeof args.name === 'string' ? TOOL_LIST.find((t) => t.name === args.name) : undefined
    if (typeof args.name === 'string') return one ? ok({ version: TOOLS_VERSION, tool: one }) : fail(`No tool ${args.name}`)
    const f = typeof args.filter === 'string' ? args.filter : ''
    return ok({ version: TOOLS_VERSION, count: TOOL_LIST.length, tools: TOOL_LIST.filter((t) => t.name.includes(f)).map((t) => ({ name: t.name, description: t.description.slice(0, 160) })) })
  }
  if (name === 'call_tool') {
    const inner = String(args.name ?? '')
    if (depth || inner === 'call_tool') return fail('call_tool cannot call itself')
    return runTool(inner, (args.arguments ?? {}) as Record<string, unknown>, 1)
  }
  if (!NAMES.has(name)) return fail(`Unknown tool ${name}. list_tools shows the tools this server has.`)
  const unknown = unknownArgs(name, args)
  if (unknown) return fail(unknown)
  try {
    let callArgs = args
    // A picture given as a file path is read here, because only this server can see the computer's files.
    if (name === 'model_reference' && typeof callArgs.image === 'string' && looksLikeFilePath(callArgs.image)) {
      const f = readLocalImage(callArgs.image)
      if ('error' in f) return fail(f.error)
      callArgs = { ...callArgs, image: f.dataUrl, image_name: callArgs.image_name ?? f.name }
    }
    const r = await callBrowser(name, callArgs)
    if (r.error) return fail(r.error + (tabNote() ? `\n(${tabNote()})` : ''))
    let result = r.result
    if (name === 'app_status' && result && typeof result === 'object') result = { ...result, tabs: tabs.size, tools: { count: TOOL_LIST.length, version: TOOLS_VERSION, note: 'If your tool list has fewer tools or another version, call list_tools, then run new tools with call_tool.' } }
    const note = tabNote()
    if (note && result && typeof result === 'object' && !Array.isArray(result)) result = { ...result, warning_tabs: note }
    const content: ToolReply['content'] = [{ type: 'text', text: JSON.stringify(result ?? { ok: true }).slice(0, 100_000) }]
    for (const url of r.images ?? []) {
      const m = /^data:(image\/[\w+.-]+);base64,(.+)$/s.exec(url)
      if (m) content.push({ type: 'image', mimeType: m[1], data: m[2] })
    }
    return { content, ...(r.result?.error ? { isError: true } : {}) }
  } catch (e: any) {
    return fail(e?.message || String(e))
  }
}
function buildServer() {
  const server = new Server({ name: '3d-builder', version: '0.1.0' }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOL_LIST }))
  server.setRequestHandler(CallToolRequestSchema, async (req) => runTool(req.params.name, (req.params.arguments ?? {}) as Record<string, unknown>))
  return server
}
export function mountMcp(app: express.Express) {
  if (process.env.MCP_ENABLED === '0') return false
  // The browser tab listens here and runs the calls.
  app.get('/api/bridge/events', localOnly, (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' })
    res.write('retry: 2000\n\n')
    const id = String(req.query.tab || crypto.randomUUID())
    tabs.get(id)?.res.end()
    tabs.set(id, { id, res, visible: req.query.visible !== '0', focused: req.query.focused === '1', born: Number(req.query.born) || Date.now() })
    announce()
    const ping = setInterval(() => res.write(': ping\n\n'), 20_000)
    req.on('close', () => { clearInterval(ping); if (tabs.get(id)?.res === res) { tabs.delete(id); if (activeId === id) activeId = '' } announce() })
  })
  // "Drive this tab": the user picks which tab the AI works in.
  app.post('/api/bridge/claim', localOnly, (req, res) => {
    const t = tabs.get(String(req.body?.tab))
    if (t) { activeId = t.id; announce() }
    res.json({ ok: !!t })
  })
  // "Close the other tabs": every tab except the sender is told to close. The browser may refuse, so the tab also disconnects.
  app.post('/api/bridge/close-others', localOnly, (req, res) => {
    const keep = tabs.get(String(req.body?.tab))
    if (!keep) { res.json({ ok: false }); return }
    activeId = keep.id
    let n = 0
    for (const t of [...tabs.values()]) if (t.id !== keep.id) { t.res.write('event: close\ndata: {}\n\n'); n++ }
    res.json({ ok: true, closing: n })
  })
  // A tab says when it goes to the front or the background, so calls reach the tab the user is looking at.
  app.post('/api/bridge/state', localOnly, (req, res) => {
    const t = tabs.get(String(req.body?.tab))
    if (t) { t.visible = !!req.body.visible; t.focused = !!req.body.focused; announce() }
    res.json({ ok: !!t })
  })
  app.post('/api/bridge/result', localOnly, (req, res) => {
    const { id, result, images, error } = req.body ?? {}
    const p = pending.get(String(id))
    if (p) {
      clearTimeout(p.timer)
      pending.delete(String(id))
      p.resolve({ result, images, error })
    }
    res.json({ ok: !!p })
  })
  // Streamable HTTP, stateless: one short-lived server per request.
  app.post('/mcp', localOnly, async (req, res) => {
    const server = buildServer()
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => { transport.close(); server.close() })
    try {
      await server.connect(transport)
      await transport.handleRequest(req, res, req.body)
    } catch (e: any) {
      console.error('mcp:', e)
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null })
    }
  })
  const notAllowed = (_req: express.Request, res: express.Response) =>
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed. Use POST.' }, id: null })
  app.get('/mcp', localOnly, notAllowed)
  app.delete('/mcp', localOnly, notAllowed)
  return true
}
