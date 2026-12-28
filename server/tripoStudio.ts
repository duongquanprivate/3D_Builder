/**
 * Tripo Studio connection over MCP (https://msapi.tripo3d.ai/mcp) with OAuth 2.1 + DCR + PKCE.
 * Uses the user's Studio account and Studio credits; no API key.
 *
 * OAuth state (client registration, tokens, PKCE verifier) is stored in a local file with mode 600.
 */
import fs from 'node:fs'
import crypto from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { auth, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'

export const TRIPO_MCP_URL = 'https://msapi.tripo3d.ai/mcp'
const SCOPES = 'asset:read asset:download asset:upload asset:create task:read offline_access'

interface Stored {
  client?: OAuthClientInformationMixed
  tokens?: OAuthTokens
  verifier?: string
  state?: string
}

class FileOAuthProvider implements OAuthClientProvider {
  /** Set by redirectToAuthorization; the browser is sent here. */
  pendingUrl: URL | null = null

  constructor(private file: string, private callbackUrl: string) {}

  private read(): Stored {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'))
    } catch {
      return {}
    }
  }
  private write(patch: Partial<Stored>) {
    const next = { ...this.read(), ...patch }
    for (const k of Object.keys(next) as (keyof Stored)[]) if (next[k] === undefined) delete next[k]
    fs.writeFileSync(this.file, JSON.stringify(next, null, 2), { mode: 0o600 })
    fs.chmodSync(this.file, 0o600)
  }

  get redirectUrl() {
    return this.callbackUrl
  }
  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: '3D Builder (local)',
      redirect_uris: [this.callbackUrl],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: SCOPES,
    }
  }
  state() {
    const s = crypto.randomBytes(16).toString('hex')
    this.write({ state: s })
    return s
  }
  expectedState() {
    return this.read().state
  }
  clientInformation() {
    return this.read().client
  }
  saveClientInformation(client: OAuthClientInformationMixed) {
    this.write({ client })
  }
  tokens() {
    return this.read().tokens
  }
  saveTokens(tokens: OAuthTokens) {
    this.write({ tokens, verifier: undefined, state: undefined })
  }
  redirectToAuthorization(url: URL) {
    this.pendingUrl = url
  }
  saveCodeVerifier(verifier: string) {
    this.write({ verifier })
  }
  codeVerifier() {
    const v = this.read().verifier
    if (!v) throw new Error('No sign-in in progress. Click Connect again.')
    return v
  }
  invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery') {
    if (scope === 'all') this.write({ client: undefined, tokens: undefined, verifier: undefined, state: undefined })
    else if (scope === 'client') this.write({ client: undefined })
    else if (scope === 'tokens') this.write({ tokens: undefined })
    else if (scope === 'verifier') this.write({ verifier: undefined })
  }
}

export interface ToolInfo {
  name: string
  description?: string
  inputSchema: { properties?: Record<string, any>; required?: string[] }
}

export class TripoStudio {
  private provider: FileOAuthProvider
  private client: Client | null = null
  private connecting: Promise<Client> | null = null
  private tools: ToolInfo[] | null = null

  constructor(file: string, callbackUrl: string) {
    this.provider = new FileOAuthProvider(file, callbackUrl)
  }

  isSignedIn() {
    return !!this.provider.tokens()?.access_token
  }

  /** Starts sign-in. Returns the URL to open, or null if already authorized. */
  async beginSignIn(): Promise<string | null> {
    this.provider.pendingUrl = null
    const r = await auth(this.provider, { serverUrl: TRIPO_MCP_URL, scope: SCOPES })
    if (r === 'AUTHORIZED') return null
    // auth() sets pendingUrl through redirectToAuthorization, which TypeScript cannot see.
    const url = this.provider.pendingUrl as URL | null
    if (!url) throw new Error('Tripo did not return a sign-in URL')
    return url.toString()
  }

  async finishSignIn(code: string, state: string | undefined) {
    const expected = this.provider.expectedState()
    if (!expected || state !== expected) throw new Error('Sign-in state mismatch. Start again from Settings.')
    const r = await auth(this.provider, { serverUrl: TRIPO_MCP_URL, authorizationCode: code })
    if (r !== 'AUTHORIZED') throw new Error('Tripo sign-in did not complete')
    await this.reset()
  }

  async signOut() {
    await this.reset()
    this.provider.invalidateCredentials('tokens')
  }

  private async reset() {
    const c = this.client
    this.client = null
    this.connecting = null
    this.tools = null
    await c?.close().catch(() => {})
  }

  private async getClient(): Promise<Client> {
    if (this.client) return this.client
    if (!this.isSignedIn()) throw Object.assign(new Error('Tripo Studio is not connected. Connect it in Settings.'), { status: 400 })
    this.connecting ??= (async () => {
      const client = new Client({ name: '3d-builder', version: '0.1.0' })
      const transport = new StreamableHTTPClientTransport(new URL(TRIPO_MCP_URL), { authProvider: this.provider })
      try {
        await client.connect(transport)
      } catch (e: any) {
        this.connecting = null
        if (/unauthori[sz]ed|401/i.test(String(e?.message))) {
          this.provider.invalidateCredentials('tokens')
          throw Object.assign(new Error('Tripo Studio session expired. Connect again in Settings.'), { status: 401 })
        }
        throw e
      }
      this.client = client
      return client
    })()
    return this.connecting
  }

  async listTools(): Promise<ToolInfo[]> {
    if (this.tools) return this.tools
    const c = await this.getClient()
    const out: ToolInfo[] = []
    let cursor: string | undefined
    do {
      const r = await c.listTools(cursor ? { cursor } : undefined)
      out.push(...(r.tools as ToolInfo[]))
      cursor = r.nextCursor
    } while (cursor)
    this.tools = out
    return out
  }

  async tool(name: string) {
    const t = (await this.listTools()).find((x) => x.name === name)
    if (!t) throw new Error(`Tripo Studio does not offer the tool "${name}"`)
    return t
  }

  /** Calls a tool and returns its structured result (or parsed JSON text). Throws on tool errors. */
  async call(name: string, args: Record<string, unknown>): Promise<any> {
    const c = await this.getClient()
    let r: any
    try {
      r = await c.callTool({ name, arguments: args })
    } catch (e: any) {
      if (/unauthori[sz]ed|401/i.test(String(e?.message))) {
        await this.reset()
        throw Object.assign(new Error('Tripo Studio session expired. Connect again in Settings.'), { status: 401 })
      }
      throw e
    }
    const text = (r.content ?? []).filter((p: any) => p.type === 'text').map((p: any) => p.text).join('\n')
    let data = r.structuredContent
    if (data === undefined && text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = { text }
      }
    }
    if (r.isError) {
      const msg = data?.error?.message || data?.message || text || 'unknown error'
      throw Object.assign(new Error(`Tripo ${name}: ${String(msg).slice(0, 400)}`), { status: 502 })
    }
    return data ?? {}
  }
}

// ---------- Generation jobs ----------

/** Finds the first value for any of the given keys, searching nested objects (breadth-first). */
export function dig(obj: any, keys: string[]): any {
  const queue = [obj]
  const seen = new Set<any>()
  while (queue.length) {
    const cur = queue.shift()
    if (!cur || typeof cur !== 'object' || seen.has(cur)) continue
    seen.add(cur)
    for (const k of keys) if (cur[k] !== undefined && cur[k] !== null && cur[k] !== '') return cur[k]
    for (const v of Object.values(cur)) if (v && typeof v === 'object') queue.push(v)
  }
  return undefined
}

const first = (v: any) => (Array.isArray(v) ? v[0] : v)

/** Keeps only arguments the tool's schema declares, and reports missing required ones clearly. */
export function fitArgs(tool: ToolInfo, wanted: Record<string, unknown>) {
  const props = tool.inputSchema?.properties ?? {}
  const args: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(wanted)) if (k in props && v !== undefined) args[k] = v
  const missing = (tool.inputSchema?.required ?? []).filter((k) => !(k in args))
  if (missing.length) {
    throw new Error(`Tripo ${tool.name} needs ${missing.join(', ')}; this app does not supply it yet. Schema fields: ${Object.keys(props).join(', ')}`)
  }
  return args
}

export type JobStage = 'generating' | 'exporting' | 'downloading' | 'success' | 'failed'
export interface Job {
  id: string
  stage: JobStage
  progress: number
  taskId?: string
  modelId?: string
  exportTaskId?: string
  exportId?: string
  url?: string
  error?: string
}

const TERMINAL_FAIL = /^(fail|failed|error|expire|expired|cancel|cancelled|canceled|banned)$/i
const TERMINAL_OK = /^(success|succeeded|completed|done|finished)$/i

export function taskStatus(r: any) {
  const task = r?.task ?? r
  const status = String(dig(task, ['status', 'state']) ?? 'unknown')
  const p = Number(dig(task, ['progress']) ?? 0)
  return { status, ok: TERMINAL_OK.test(status), failed: TERMINAL_FAIL.test(status), progress: Number.isFinite(p) ? p : 0, task }
}

/** Picks the tool used to look up model tasks (name differs across server versions). */
export async function taskLookupTool(studio: TripoStudio) {
  const tools = await studio.listTools()
  const t =
    tools.find((x) => x.name === 'tripo_get_model_task') ||  // current Studio MCP name
    tools.find((x) => x.name === 'tripo_get_task') ||
    tools.find((x) => /^tripo_get_.*task$/.test(x.name) && !/image|motion/.test(x.name))
  if (!t) throw new Error(`Tripo Studio has no task lookup tool. Tools: ${tools.map((x) => x.name).join(', ')}`)
  return t
}

export { first }
