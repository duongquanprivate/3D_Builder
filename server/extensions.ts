/**
 * Extensions: installing, listing, serving and removing packages (.b3dx files), and the marketplace registries.
 * The contract is in docs/EXTENSIONS.md. Packages are untrusted input: paths and sizes are checked, file types are limited,
 * nothing is overwritten silently (a replaced or removed package moves to extensions/.trash), and a package only gets the
 * permissions the user accepted. Objects and textures a package carries go through the collection store and the material
 * library, never straight to their folders.
 */
import crypto from 'node:crypto'
import dns from 'node:dns/promises'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import express from 'express'
import multer from 'multer'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { EXT_ID_RE, PERMISSIONS, safeRelPath, validateManifest, type ExtensionManifest, type InstalledInfo, type MarketEntry, type MarketSource, type Permission, type RegistryEntry, type RegistryIndex, type RegistrySource } from '../shared/extensions'
import type { CollectionStore } from './collections'
import type { MaterialLibrary } from './materials'
import { WORKER_PRELUDE } from './extensionWorker'
const err = (status: number, message: string) => Object.assign(new Error(message), { status })
const MAX_ZIP_BYTES = 60 * 1024 * 1024
const MAX_UNPACKED = 150 * 1024 * 1024
const MAX_FILES = 1500
const MAX_SCRIPT = 400 * 1024
const MAX_JSON = 2 * 1024 * 1024
const ALLOWED_EXT = new Set(['.json', '.js', '.md', '.txt', '.png', '.jpg', '.jpeg', '.webp', '.zip'])
const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }
export interface InstalledRecord { version: string; installedAt: string; source: string; sha256?: string; content: { collections: string[]; textures: string[] } }
interface State { enabled: Record<string, boolean>; grants: Record<string, Permission[]>; installed: Record<string, InstalledRecord>; registries: RegistrySource[] }
// ---------- Network safety ----------
function privateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
  }
  const v = ip.toLowerCase()
  if (v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb')) return true
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  return mapped ? privateIp(mapped[1]) : false
}
/** Public hosts only: https, no localhost, no private or link-local addresses (best effort; a host can still change its answer between this check and the request). */
async function assertPublic(u: URL) {
  if (u.protocol !== 'https:') throw err(400, 'Only https addresses are allowed')
  if (u.username || u.password) throw err(400, 'Addresses with a user name are not allowed')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) throw err(400, 'Local addresses are not allowed')
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => { throw err(502, `Cannot find ${host}`) })).map((a) => a.address)
  if (!ips.length || ips.some(privateIp)) throw err(400, 'Private network addresses are not allowed')
}
async function safeFetch(url: string, o: { maxBytes: number; timeoutMs?: number; init?: RequestInit }): Promise<{ status: number; headers: Headers; body: Buffer; truncated: boolean }> {
  let target = new URL(url)
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(target)
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 20_000)
    try {
      const res = await fetch(target, { ...o.init, redirect: 'manual', signal: ctl.signal })
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { target = new URL(res.headers.get('location')!, target); continue }
      const chunks: Buffer[] = []
      let size = 0, truncated = false
      if (res.body) {
        const reader = res.body.getReader()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          size += value.length
          if (size > o.maxBytes) { truncated = true; await reader.cancel(); break }
          chunks.push(Buffer.from(value))
        }
      }
      return { status: res.status, headers: res.headers, body: Buffer.concat(chunks), truncated }
    } catch (e: any) {
      throw e?.status ? e : err(502, e?.name === 'AbortError' ? 'The server took too long to answer' : `Could not reach ${target.hostname}`)
    } finally { clearTimeout(timer) }
  }
  throw err(502, 'Too many redirects')
}
const hostAllowed = (host: string, list: string[]) => list.some((h) => (h.startsWith('*.') ? host.endsWith(h.slice(1)) && host.length > h.length - 1 : host === h))
// ---------- Store ----------
export class ExtensionStore {
  private state: State
  constructor(public dir: string, private collections: CollectionStore, private materials: MaterialLibrary, private builtinRegistry: string) {
    fs.mkdirSync(path.join(dir, 'installed'), { recursive: true })
    let st: Partial<State> = {}
    try { st = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')) } catch { /* first start */ }
    this.state = { enabled: st.enabled ?? {}, grants: st.grants ?? {}, installed: st.installed ?? {}, registries: (st.registries ?? []).filter((r) => !r.builtin) }
  }
  private get stateFile() { return path.join(this.dir, 'state.json') }
  private save() {
    const tmp = this.stateFile + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 1))
    fs.renameSync(tmp, this.stateFile)
  }
  private home(id: string) {
    if (!EXT_ID_RE.test(id)) throw err(400, 'Bad extension id')
    return path.join(this.dir, 'installed', id)
  }
  private manifestOf(id: string): ExtensionManifest | null {
    try {
      const r = validateManifest(JSON.parse(fs.readFileSync(path.join(this.home(id), 'manifest.json'), 'utf8')))
      return r.ok ? r.manifest : null
    } catch { return null }
  }
  private info(id: string): InstalledInfo | null {
    const manifest = this.manifestOf(id), rec = this.state.installed[id]
    if (!manifest || !rec) return null
    const grants = (this.state.grants[id] ?? []).filter((p) => manifest.permissions.includes(p))
    return {
      manifest, enabled: this.state.enabled[id] !== false, grants, needsGrant: manifest.permissions.filter((p) => !grants.includes(p)),
      version: manifest.version, installedAt: rec.installedAt, source: rec.source, sha256: rec.sha256,
      hasIcon: !!manifest.icon && fs.existsSync(path.join(this.home(id), manifest.icon)), content: rec.content,
    }
  }
  list(): InstalledInfo[] {
    return Object.keys(this.state.installed).map((id) => this.info(id)).filter((x): x is InstalledInfo => !!x).sort((a, b) => a.manifest.name.localeCompare(b.manifest.name))
  }
  get(id: string) {
    const i = this.info(id)
    if (!i) throw err(404, 'Extension is not installed')
    return i
  }
  // ----- install -----
  install(buf: Buffer, o: { source: string; expectSha?: string; expectId?: string; accept?: boolean }): { extension: InstalledInfo; warnings: string[] } {
    if (buf.length > MAX_ZIP_BYTES) throw err(413, 'Package is too large (60 MB at most)')
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex')
    if (o.expectSha && o.expectSha.toLowerCase() !== sha256) throw err(400, 'The package does not match its checksum. It was changed or damaged. Nothing was installed')
    let total = 0, count = 0
    let entries: Record<string, Uint8Array>
    try {
      entries = unzipSync(new Uint8Array(buf), { filter: (f) => { total += f.originalSize; if (++count > MAX_FILES || total > MAX_UNPACKED) throw err(413, 'Package has too many or too large files'); return !f.name.endsWith('/') } })
    } catch (e: any) { throw e?.status ? e : err(400, 'Not a valid extension package (.b3dx is a zip file)') }
    const files = new Map<string, Uint8Array>()
    for (const [raw, data] of Object.entries(entries)) {
      const name = raw.replace(/\\/g, '/')
      const parts = name.split('/')
      if (name.startsWith('/') || /^[a-zA-Z]:/.test(name) || parts.includes('..')) throw err(400, `Unsafe path in package: ${raw}`)
      if (parts.some((p) => p.startsWith('.') || p === '__MACOSX')) continue
      files.set(name, data)
    }
    const mkey = [...files.keys()].find((k) => k === 'manifest.json' || /^[^/]+\/manifest\.json$/.test(k))
    if (!mkey) throw err(400, 'No manifest.json at the top of the package')
    const prefix = mkey.slice(0, mkey.length - 'manifest.json'.length)
    const rel = new Map<string, Uint8Array>()
    for (const [name, data] of files) {
      if (!name.startsWith(prefix)) continue
      const r = name.slice(prefix.length)
      if (!ALLOWED_EXT.has(path.extname(r).toLowerCase())) throw err(400, `File type not allowed in a package: ${r}`)
      if ((r.endsWith('.js') && data.length > MAX_SCRIPT) || (r.endsWith('.json') && data.length > MAX_JSON)) throw err(413, `${r} is too large`)
      rel.set(r, data)
    }
    let parsed: unknown
    try { parsed = JSON.parse(Buffer.from(rel.get('manifest.json')!).toString('utf8')) } catch { throw err(400, 'manifest.json is not valid JSON') }
    const v = validateManifest(parsed)
    if (!v.ok) throw err(400, `manifest.json has problems:\n- ${v.errors.slice(0, 12).join('\n- ')}`)
    const m = v.manifest
    if (o.expectId && o.expectId !== m.id) throw err(400, 'The package is not the extension the registry listed')
    const need = [m.main, m.icon, m.contributes.materials && `${m.contributes.materials.dir}/textures.json`, ...(m.contributes.collections ?? []).map((c) => c.file)].filter((x): x is string => !!x)
    for (const f of need) if (!rel.has(f)) throw err(400, `The manifest names ${f} but it is not in the package`)
    const home = this.home(m.id), tmp = path.join(this.dir, `.install-${crypto.randomUUID().slice(0, 8)}`)
    const previous = this.state.installed[m.id]
    try {
      for (const [r, data] of rel) {
        const dest = path.join(tmp, r)
        if (!dest.startsWith(tmp + path.sep)) throw err(400, `Unsafe path in package: ${r}`)
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        fs.writeFileSync(dest, data)
      }
      if (fs.existsSync(home)) this.toTrash(home, m.id)
      fs.renameSync(tmp, home)
    } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); throw e }
    // Content that lives in other stores: textures and object collections. A clash is skipped, never overwritten.
    const warnings: string[] = []
    const content: InstalledRecord['content'] = { collections: [], textures: [] }
    if (m.contributes.materials) {
      try {
        const dir = path.join(home, m.contributes.materials.dir)
        const list = JSON.parse(fs.readFileSync(path.join(dir, 'textures.json'), 'utf8'))
        for (const raw of Array.isArray(list) ? list.slice(0, 200) : []) if (this.materials.adopt({ provider: 'upload', ...raw }, dir)) content.textures.push(String(raw.id))
      } catch (e: any) { warnings.push(`Textures were not added: ${e.message}`) }
    }
    for (const c of m.contributes.collections ?? []) {
      try {
        const r = this.collections.importZip(Buffer.from(rel.get(c.file)!), 'ask')
        content.collections.push(r.collection.id)
      } catch (e: any) { warnings.push(e?.code === 'collection_exists' ? `Collection "${e.id}" already exists, so it was kept as it is` : `${c.file}: ${e.message}`) }
    }
    const grants = new Set<Permission>((this.state.grants[m.id] ?? []).filter((p) => m.permissions.includes(p)))
    if (o.accept) m.permissions.forEach((p) => grants.add(p))
    this.state.grants[m.id] = [...grants]
    if (this.state.enabled[m.id] === undefined) this.state.enabled[m.id] = true
    this.state.installed[m.id] = {
      version: m.version, installedAt: new Date().toISOString(), source: o.source, sha256,
      content: { collections: [...new Set([...(previous?.content.collections ?? []), ...content.collections])], textures: [...new Set([...(previous?.content.textures ?? []), ...content.textures])] },
    }
    this.save()
    return { extension: this.get(m.id), warnings }
  }
  private toTrash(dir: string, id: string) {
    const trash = path.join(this.dir, '.trash')
    fs.mkdirSync(trash, { recursive: true })
    fs.renameSync(dir, path.join(trash, `${id}-${Date.now()}`))
  }
  /** Removes the package. Its textures and collections stay unless `removeContent` is set (they go to the trash, not away for good). */
  uninstall(id: string, removeContent: boolean) {
    const info = this.get(id)
    if (removeContent) {
      for (const t of info.content.textures) { try { this.materials.remove(t) } catch { /* already gone */ } }
      for (const c of info.content.collections) { try { this.collections.removeCollection(c) } catch { /* already gone */ } }
    }
    this.toTrash(this.home(id), id)
    delete this.state.installed[id]; delete this.state.enabled[id]; delete this.state.grants[id]
    this.save()
    return { ok: true }
  }
  setEnabled(id: string, on: boolean) { this.get(id); this.state.enabled[id] = on; this.save(); return this.get(id) }
  grant(id: string, perms: unknown) {
    const info = this.get(id)
    const asked = (Array.isArray(perms) ? perms : []).filter((p): p is Permission => (PERMISSIONS as readonly string[]).includes(p) && info.manifest.permissions.includes(p as Permission))
    this.state.grants[id] = [...new Set([...info.grants, ...asked])]
    this.save()
    return this.get(id)
  }
  iconFile(id: string) {
    const m = this.get(id).manifest
    if (!m.icon) throw err(404, 'No icon')
    return { file: path.join(this.home(id), m.icon), mime: MIME[path.extname(m.icon).toLowerCase()] ?? 'application/octet-stream' }
  }
  /** The sandbox script for one extension: the fixed prelude, then the package's own script. */
  workerScript(id: string) {
    const info = this.get(id)
    if (!info.enabled) throw err(403, 'Extension is turned off')
    if (!info.manifest.main) throw err(404, 'This extension has no script')
    const code = fs.readFileSync(path.join(this.home(id), info.manifest.main), 'utf8')
    return `${WORKER_PRELUDE}\n;(function () {\n'use strict';\n${code}\n})();\n//# sourceURL=extension:${id}\n`
  }
  // ----- network for sandboxed scripts -----
  async proxy(id: string, body: { url?: unknown; init?: { method?: unknown; headers?: unknown; body?: unknown } }) {
    const info = this.get(id)
    if (!info.enabled) throw err(403, 'Extension is turned off')
    if (!info.grants.includes('network')) throw err(403, 'This extension was not given network access')
    let u: URL
    try { u = new URL(String(body.url)) } catch { throw err(400, 'Bad address') }
    if (!hostAllowed(u.hostname.toLowerCase(), info.manifest.network ?? [])) throw err(403, `${u.hostname} is not in this extension's list of hosts`)
    const method = String(body.init?.method ?? 'GET').toUpperCase()
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) throw err(400, 'Method not allowed')
    const headers: Record<string, string> = {}
    for (const [k, v] of Object.entries((body.init?.headers as Record<string, unknown>) ?? {}).slice(0, 20)) {
      if (!/^[A-Za-z0-9-]{1,40}$/.test(k) || /^(host|cookie|origin|referer|content-length|connection|transfer-encoding)$/i.test(k)) continue
      headers[k] = String(v).slice(0, 2000)
    }
    const data = typeof body.init?.body === 'string' ? body.init.body : undefined
    if (data && data.length > 10 * 1024 * 1024) throw err(413, 'Request is too large')
    const r = await safeFetch(u.toString(), { maxBytes: 20 * 1024 * 1024, timeoutMs: 60_000, init: { method, headers, ...(data && method !== 'GET' ? { body: data } : {}) } })
    return { status: r.status, contentType: r.headers.get('content-type') ?? '', base64: r.body.toString('base64'), truncated: r.truncated }
  }
  // ----- marketplace -----
  sources(): RegistrySource[] {
    return [{ id: 'bundled', name: 'Gói đi kèm', url: 'bundled', builtin: true }, ...this.state.registries]
  }
  addSource(url: unknown, name: unknown) {
    let u: URL
    try { u = new URL(String(url)) } catch { throw err(400, 'Bad address') }
    if (u.protocol !== 'https:') throw err(400, 'A registry must use https')
    if (this.state.registries.length >= 8) throw err(400, 'Too many registries')
    const id = `r_${crypto.createHash('sha1').update(u.toString()).digest('hex').slice(0, 8)}`
    if (this.sources().some((s) => s.id === id)) throw err(409, 'This registry is already added')
    this.state.registries.push({ id, name: String(name || u.hostname).slice(0, 60), url: u.toString() })
    this.save()
    return this.sources()
  }
  removeSource(id: string) {
    this.state.registries = this.state.registries.filter((r) => r.id !== id)
    this.save()
    return this.sources()
  }
  private async readIndex(s: RegistrySource): Promise<RegistryIndex> {
    let text: string
    if (s.builtin) text = fs.readFileSync(path.join(this.builtinRegistry, 'index.json'), 'utf8')
    else text = (await safeFetch(s.url, { maxBytes: 2 * 1024 * 1024, timeoutMs: 10_000 })).body.toString('utf8')
    const raw = JSON.parse(text)
    if (raw?.schemaVersion !== 1 || !Array.isArray(raw.extensions)) throw err(502, 'Not a registry index')
    const ok = (e: any): e is RegistryEntry => e && EXT_ID_RE.test(e.id ?? '') && typeof e.name === 'string' && typeof e.version === 'string' && typeof e.download === 'string' && typeof e.author === 'string'
    return { schemaVersion: 1, name: String(raw.name ?? s.name).slice(0, 60), extensions: raw.extensions.filter(ok).slice(0, 500).map((e: RegistryEntry) => ({ ...e, name: e.name.slice(0, 60), description: String(e.description ?? '').slice(0, 400), author: e.author.slice(0, 80) })) }
  }
  async market(): Promise<MarketSource[]> {
    const out: MarketSource[] = []
    for (const s of this.sources()) {
      try {
        const idx = await this.readIndex(s)
        out.push({ id: s.id, name: s.name, builtin: !!s.builtin, entries: idx.extensions.map((e): MarketEntry => {
          const have = this.state.installed[e.id]
          return { ...e, source: s.id, installedVersion: have?.version, updatable: !!have && have.version !== e.version, verified: !!e.sha256 }
        }) })
      } catch (e: any) { out.push({ id: s.id, name: s.name, builtin: !!s.builtin, entries: [], error: e.message }) }
    }
    return out
  }
  async installFromRegistry(sourceId: string, extId: string, accept: boolean) {
    const s = this.sources().find((x) => x.id === sourceId)
    if (!s) throw err(404, 'Unknown registry')
    const entry = (await this.readIndex(s)).extensions.find((e) => e.id === extId)
    if (!entry) throw err(404, 'This registry does not list that extension')
    let buf: Buffer
    if (s.builtin) {
      if (!safeRelPath(entry.download)) throw err(400, 'Bad download path')
      const file = path.resolve(this.builtinRegistry, entry.download)
      if (!file.startsWith(path.resolve(this.builtinRegistry) + path.sep)) throw err(400, 'Bad download path')
      buf = fs.readFileSync(file)
    } else {
      const u = new URL(entry.download, s.url)
      buf = (await safeFetch(u.toString(), { maxBytes: MAX_ZIP_BYTES, timeoutMs: 60_000 })).body
    }
    return this.install(buf, { source: s.builtin ? 'bundled' : s.url, expectSha: entry.sha256, expectId: entry.id, accept })
  }
}
/** Packs a folder's files into a .b3dx buffer (used by scripts/ext.ts). */
export function packFolder(files: Record<string, Uint8Array>) {
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v])), { level: 6 }))
}
export { strToU8 }
/** Routes under /api/extensions. */
export function mountExtensions(app: express.Express, store: ExtensionStore) {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ZIP_BYTES } })
  const id = (req: express.Request) => String(req.params.id)
  app.get('/api/extensions', (_req, res) => res.json({ extensions: store.list(), sources: store.sources() }))
  app.get('/api/extensions/market', async (_req, res, next) => { try { res.json({ sources: await store.market() }) } catch (e) { next(e) } })
  app.post('/api/extensions/registries', (req, res) => res.json({ sources: store.addSource(req.body?.url, req.body?.name) }))
  app.delete('/api/extensions/registries/:id', (req, res) => res.json({ sources: store.removeSource(id(req)) }))
  app.post('/api/extensions/install-file', upload.single('file'), (req, res) => {
    if (!req.file) throw err(400, 'file is required')
    res.json(store.install(req.file.buffer, { source: `file:${String(req.file.originalname).slice(0, 80)}`, accept: req.body?.accept === '1' }))
  })
  app.post('/api/extensions/install', async (req, res, next) => {
    try { res.json(await store.installFromRegistry(String(req.body?.source ?? ''), String(req.body?.id ?? ''), req.body?.accept === true)) } catch (e) { next(e) }
  })
  app.post('/api/extensions/:id/enable', (req, res) => res.json(store.setEnabled(id(req), req.body?.enabled !== false)))
  app.post('/api/extensions/:id/grant', (req, res) => res.json(store.grant(id(req), req.body?.permissions)))
  app.delete('/api/extensions/:id', (req, res) => res.json(store.uninstall(id(req), req.query.content === '1')))
  app.get('/api/extensions/:id/icon', (req, res) => {
    try { const { file, mime } = store.iconFile(id(req)); res.setHeader('Content-Type', mime); res.setHeader('Cache-Control', 'no-cache'); res.send(fs.readFileSync(file)) } catch { res.status(404).end() }
  })
  // The worker script carries its own policy: no network, no more code. The browser applies it to the worker.
  app.get('/api/extensions/:id/worker.js', (req, res) => {
    try {
      const code = store.workerScript(id(req))
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8')
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-eval'; connect-src 'none'")
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cache-Control', 'no-store')
      res.send(code)
    } catch (e: any) { res.status(e?.status ?? 404).type('text/plain').send(String(e?.message ?? 'Not found')) }
  })
  app.post('/api/extensions/:id/net', async (req, res, next) => { try { res.json(await store.proxy(id(req), req.body ?? {})) } catch (e) { next(e) } })
}
