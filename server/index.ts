import 'dotenv/config'
import express from 'express'
import multer from 'multer'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { buildMessages } from './scenePrompt'
import { AGENT_TOOLS, agentInstructions, buildAgentInput, passBack, validateInput } from './agent'
import { mountMcp } from './mcp'
import { downloadBrandImage, previewPage, searchProducts } from './brandImages'
import { buildRenderInstruction } from '../shared/renderPrompt'
import { sanitizeScene, type SceneData } from '../shared/schema'
import { execFile } from 'node:child_process'
import { MediaLibrary } from './media'
import { Projects } from './projects'
import { IllustrationLibrary, LIBRARY_URL } from './illustrations'
import { MaterialLibrary, MATERIALS_URL, TEXTURE_CATEGORIES } from './materials'
import { CollectionStore, COLLECTIONS_URL, LEGACY_OBJECTS_URL, OBJECT_URL_RE } from './collections'
import { ExtensionStore, mountExtensions } from './extensions'
import { TripoStudio, dig, first, fitArgs, taskLookupTool, taskStatus, type Job } from './tripoStudio'
import { SETTINGS, TRIPO_PROFILES, getSetting, publicSettings, testOpenAI, validate, writeSettings, type SettingKey, type TripoProfile } from './settings'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const UPLOAD_DIR = path.resolve(__dirname, '../uploads')
fs.mkdirSync(UPLOAD_DIR, { recursive: true })

const PORT = Number(process.env.PORT || 8787)
const ENV_PATH = path.resolve(__dirname, '../.env')
const projects = new Projects(process.env.PROJECTS_DIR ? path.resolve(process.env.PROJECTS_DIR) : path.resolve(__dirname, '../projects'))

/** The project a request works on (sent by the browser in the X-Project-Id header). */
function projectOf(req: express.Request) {
  const id = String(req.get('x-project-id') ?? '')
  if (!id) throw new HttpError(400, 'No project is open')
  projects.dir(id) // validates and checks it exists
  return id
}
const illustrations = new IllustrationLibrary(path.resolve(__dirname, '../library/illustrations'))
const materials = new MaterialLibrary(path.resolve(__dirname, '../library/materials'))
const collections = new CollectionStore(path.resolve(__dirname, '../collections'), materials)
const extensions = new ExtensionStore(path.resolve(__dirname, '../extensions'), collections, materials, path.resolve(__dirname, '../extensions/registry'))
collections.ensureDefault()
projects.libraries = [
  { pattern: /\/library\/illustrations\/[\w-]{1,80}\.(?:jpg|png|webp)/g, fileFromUrl: (u) => illustrations.fileFromUrl(u), dest: 'assets/references' },
  { pattern: OBJECT_URL_RE, fileFromUrl: (u) => collections.fileFromUrl(u), dest: 'assets/models' },
  { pattern: /\/library\/objects\/obj_[a-z0-9]{6,20}\.glb(?:\?v=[a-z0-9]+)?/g, fileFromUrl: (u) => collections.fileFromUrl(u), dest: 'assets/models' },
]
const STUDIO_FILE = path.resolve(__dirname, '../.tripo-studio.json')
const CALLBACK_URL = `http://127.0.0.1:${PORT}/api/tripo-studio/callback`
const studio = new TripoStudio(STUDIO_FILE, CALLBACK_URL)
const OPENAI_KEY = () => getSetting('OPENAI_API_KEY')
const OPENAI_MODEL = () => getSetting('OPENAI_MODEL')
const OPENAI_IMAGE_MODEL = () => getSetting('OPENAI_IMAGE_MODEL')
const MAX_MODEL_BYTES = 100 * 1024 * 1024

const app = express()
app.use(express.json({ limit: '80mb' }))
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }))
app.use(MATERIALS_URL, (req, res, next) => (/^\/[\w-]{1,100}\.(jpg|png|webp)$/.test(req.path) ? express.static(materials.dir, { maxAge: '30d', dotfiles: 'deny' })(req, res, next) : res.status(404).end()))
const sendObjectFile = (res: express.Response, file: string) => res.sendFile(path.relative(collections.dir, file), { root: collections.dir, maxAge: '1h', dotfiles: 'deny' })
app.get(`${COLLECTIONS_URL}:cid/:id/:file`, (req, res) => {
  try { sendObjectFile(res, collections.file(String(req.params.cid), String(req.params.id), String(req.params.file))) } catch { res.status(404).end() }
})
app.get(`${LEGACY_OBJECTS_URL}:file`, (req, res) => {
  try { sendObjectFile(res, collections.fileFromUrl(`${LEGACY_OBJECTS_URL}${String(req.params.file)}`)) } catch { res.status(404).end() }
})
app.use(LIBRARY_URL, (req, res, next) => (/^\/[\w-]{1,80}\.(jpg|png|webp)$/.test(req.path) ? express.static(illustrations.dir, { maxAge: '30d', dotfiles: 'deny' })(req, res, next) : res.status(404).end()))
// Project files: only the assets and media folders are served.
app.use('/files/:id', (req, res, next) => {
  const id = String(req.params.id)
  let dir: string
  try {
    dir = projects.dir(id)
  } catch {
    return res.status(404).end()
  }
  if (!/^\/(assets\/(models|references|attachments)|media)\/[\w.-]+$/.test(req.path)) return res.status(404).end()
  express.static(dir, { maxAge: '7d', dotfiles: 'deny' })(req, res, next)
})

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MODEL_BYTES } })

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

app.get('/api/config', (_req, res) => {
  res.json({ openai: !!OPENAI_KEY(), tripo: studio.isSignedIn() })
})

// ---------- Settings (stored in the local .env file) ----------
app.get('/api/settings', (_req, res) => res.json(publicSettings()))

app.put('/api/settings', (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>
  const patch: Partial<Record<SettingKey, string | null>> = {}
  for (const k of Object.keys(SETTINGS) as SettingKey[]) {
    if (!(k in body) || body[k] === undefined) continue
    const v = body[k]
    if (v === null || v === '') {
      patch[k] = null
      continue
    }
    if (typeof v !== 'string') throw new HttpError(400, `${k} must be a string`)
    const err = validate(k, v.trim())
    if (err) throw new HttpError(400, err)
    patch[k] = v.trim()
  }
  writeSettings(ENV_PATH, patch)
  res.json(publicSettings())
})

const netFail = (e: any) => ({ ok: false, message: `Network error: ${e?.cause?.code || e?.message || 'unknown'}` })

app.post('/api/settings/test', async (req, res) => {
  const { service, key } = (req.body ?? {}) as { service?: string; key?: string }
  const candidate = typeof key === 'string' && key.trim() ? key.trim() : ''
  if (service === 'openai') {
    const k = candidate || OPENAI_KEY()
    if (!k) return res.json({ ok: false, message: 'No OpenAI API key entered.' })
    return res.json(await testOpenAI(k, [OPENAI_MODEL(), OPENAI_IMAGE_MODEL()]).catch(netFail))
  }
  throw new HttpError(400, 'service must be openai')
})

// ---------- Prompt -> scene (OpenAI chat) ----------
app.post('/api/scene/generate', async (req, res) => {
  if (!OPENAI_KEY()) throw new HttpError(400, 'OpenAI API key is missing. Add it in Settings.')
  const { prompt, scene, focusId } = req.body as { prompt?: string; scene?: SceneData; focusId?: string }
  if (!prompt || typeof prompt !== 'string') throw new HttpError(400, 'prompt is required')

  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${OPENAI_KEY()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OPENAI_MODEL(),
      // Sol is a reasoning model: it does not accept temperature, and rejects reasoning_effort "none".
      reasoning_effort: 'medium',
      response_format: { type: 'json_object' },
      messages: buildMessages(prompt, scene, focusId),
    }),
  })
  const body: any = await r.json().catch(() => ({}))
  if (!r.ok) throw new HttpError(502, `OpenAI: ${body?.error?.message || r.statusText}`)
  const text = body?.choices?.[0]?.message?.content
  let parsed: any
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new HttpError(502, 'The model returned invalid JSON. Try again.')
  }
  const out = sanitizeScene(parsed, scene)
  res.json({ scene: out, notes: typeof parsed?.notes === 'string' ? parsed.notes : '' })
})

// ---------- Agent (one model step; the browser runs the tools and loops) ----------
/** { itemId: ["mat:Fabric", ...] } from the browser; anything else is dropped. */
function cleanModelSlots(raw: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [id, v] of Object.entries(raw as Record<string, unknown>).slice(0, 200)) {
    if (Array.isArray(v)) out[id.slice(0, 40)] = v.filter((x): x is string => typeof x === 'string').slice(0, 60).map((x) => x.slice(0, 80))
  }
  return out
}

app.post('/api/agent/step', async (req, res) => {
  if (!OPENAI_KEY()) throw new HttpError(400, 'OpenAI API key is missing. Add it in Settings.')
  const { input, scene, effort, modelSlots, review } = req.body as { input?: unknown; scene?: SceneData; effort?: string; modelSlots?: unknown; review?: boolean }
  let items: any[]
  try {
    items = validateInput(input)
  } catch (e: any) {
    throw new HttpError(400, e.message)
  }
  // Passing the scene as "existing" keeps imported models as kind "model" (their URLs are stripped before prompting).
  const current = sanitizeScene(scene ?? {}, scene && Array.isArray(scene.items) ? scene : undefined)
  const r = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${OPENAI_KEY()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OPENAI_MODEL(),
      instructions: agentInstructions(review !== false),
      input: buildAgentInput(items, current, cleanModelSlots(modelSlots)),
      tools: AGENT_TOOLS,
      reasoning: { effort: effort === 'high' ? 'high' : 'medium' },
      // Stateless: the browser keeps the conversation; reasoning is returned encrypted so it can be sent back.
      store: false,
      include: ['reasoning.encrypted_content'],
    }),
  })
  const body: any = await r.json().catch(() => ({}))
  if (!r.ok) throw new HttpError(502, `OpenAI: ${body?.error?.message || r.statusText}`)
  const output: any[] = Array.isArray(body.output) ? body.output : []
  const text = output
    .filter((o) => o.type === 'message')
    .flatMap((o) => o.content ?? [])
    .filter((c: any) => c.type === 'output_text')
    .map((c: any) => c.text)
    .join('\n')
    .trim()
  const calls = output.filter((o) => o.type === 'function_call').map((o) => ({ call_id: o.call_id, name: o.name, arguments: o.arguments }))
  res.json({ output: passBack(output), text, calls, status: body.status, usage: body.usage })
})

// ---------- Asset import ----------
function isGlb(buf: Buffer) {
  return buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'glTF'
}
function saveGlb(pid: string, buf: Buffer, prefix = 'model') {
  if (!isGlb(buf)) throw new HttpError(400, 'Only binary glTF (.glb) files are supported.')
  return projects.saveFile(pid, 'assets/models', `${prefix}_${crypto.randomUUID().slice(0, 8)}.glb`, buf)
}

app.post('/api/assets/upload', upload.single('file'), (req, res) => {
  if (!req.file) throw new HttpError(400, 'file is required')
  res.json({ url: saveGlb(projectOf(req), req.file.buffer, 'upload'), name: req.file.originalname })
})

app.post('/api/assets/from-url', async (req, res) => {
  const pid = projectOf(req)
  const { url } = req.body as { url?: string }
  let u: URL
  try {
    u = new URL(String(url))
  } catch {
    throw new HttpError(400, 'Invalid URL')
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new HttpError(400, 'Only http(s) URLs are allowed')
  const r = await fetch(u, { redirect: 'follow' })
  if (!r.ok) throw new HttpError(502, `Download failed: HTTP ${r.status}`)
  const len = Number(r.headers.get('content-length') || 0)
  if (len > MAX_MODEL_BYTES) throw new HttpError(413, 'File is larger than 100 MB')
  const buf = Buffer.from(await r.arrayBuffer())
  if (buf.length > MAX_MODEL_BYTES) throw new HttpError(413, 'File is larger than 100 MB')
  if (!isGlb(buf)) throw new HttpError(400, 'That URL is not a direct link to a .glb file.')
  res.json({ url: saveGlb(pid, buf, 'web'), name: path.basename(u.pathname) || 'model.glb' })
})

// ---------- Projects ----------
const pidParam = (req: express.Request) => {
  const id = String(req.params.id)
  projects.dir(id)
  return id
}
app.get('/api/projects', (_req, res) => res.json(projects.list()))
app.post('/api/projects', (req, res) => {
  const { name, scene } = (req.body ?? {}) as { name?: string; scene?: unknown }
  res.json(projects.create(String(name ?? 'Untitled project'), scene && typeof scene === 'object' ? sanitizeScene(scene) : undefined))
})
app.post('/api/projects/migrate-legacy', (req, res) => {
  const { name, scene } = (req.body ?? {}) as { name?: string; scene?: unknown }
  res.json(projects.migrateLegacy(UPLOAD_DIR, scene && typeof scene === 'object' ? scene : { room: {}, items: [] }, String(name ?? 'My first project')))
})
app.post('/api/projects/import', multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 * 1024 } }).single('file'), (req, res) => {
  if (!req.file) throw new HttpError(400, 'file is required')
  res.json(projects.importZip(new Uint8Array(req.file.buffer)))
})
app.get('/api/projects/:id', (req, res) => res.json(projects.open(pidParam(req))))
app.put('/api/projects/:id/scene', (req, res) => {
  const id = pidParam(req)
  const { scene, thumb, expectedVersion } = (req.body ?? {}) as { scene?: unknown; thumb?: string; expectedVersion?: string }
  if (!scene || typeof scene !== 'object') throw new HttpError(400, 'scene is required')
  if (typeof expectedVersion !== 'string') throw new HttpError(428, 'This page is out of date. Reload it before saving so another tab cannot overwrite the project.')
  res.json(projects.saveScene(id, scene, thumb, expectedVersion))
})
app.patch('/api/projects/:id', (req, res) => {
  const name = String(req.body?.name ?? '').trim()
  if (!name) throw new HttpError(400, 'name is required')
  res.json(projects.rename(pidParam(req), name))
})
app.post('/api/projects/:id/duplicate', (req, res) => res.json(projects.duplicate(pidParam(req))))
app.delete('/api/projects/:id', (req, res) => {
  projects.remove(pidParam(req))
  res.json({ ok: true })
})
app.get('/api/projects/:id/export', (req, res) => {
  const id = pidParam(req)
  const zip = projects.exportZip(id)
  const name = projects.open(id).meta.name.replace(/[^\w.-]+/g, '_').slice(0, 60) || id
  res.setHeader('Content-Type', 'application/zip')
  res.setHeader('Content-Disposition', `attachment; filename="${name}.3dbuilder.zip"`)
  res.send(Buffer.from(zip))
})
app.get('/api/projects/:id/chat', (req, res) => res.json(projects.chatForClient(pidParam(req))))
app.put('/api/projects/:id/chat', (req, res) => {
  projects.saveChat(pidParam(req), req.body ?? {})
  res.json({ ok: true })
})
app.get('/api/projects/:id/backups', (req, res) => res.json(projects.backups(pidParam(req))))
app.get('/api/projects/:id/backups/:file', (req, res) => res.json(projects.readBackup(pidParam(req), String(req.params.file))))

// ---------- Media library (saved renders) ----------
const mediaId = (req: express.Request) => {
  const id = String(req.params.id)
  if (!MediaLibrary.validId(id)) throw new HttpError(400, 'bad media id')
  return id
}
app.get('/api/media', (req, res) => res.json(projects.mediaOf(projectOf(req)).list()))
app.post('/api/media', (req, res) => {
  const { image, thumb, meta } = (req.body ?? {}) as { image?: string; thumb?: string; meta?: Record<string, unknown> }
  if (typeof image !== 'string') throw new HttpError(400, 'image is required')
  res.json(projects.mediaOf(projectOf(req)).add(image, meta ?? {}, typeof thumb === 'string' ? thumb : undefined))
})
app.patch('/api/media/:id', (req, res) => {
  const item = projects.mediaOf(projectOf(req)).update(mediaId(req), req.body ?? {})
  if (!item) throw new HttpError(404, 'Not found')
  res.json(item)
})
app.delete('/api/media/:id', (req, res) => {
  if (!projects.mediaOf(projectOf(req)).remove(mediaId(req))) throw new HttpError(404, 'Not found')
  res.json({ ok: true })
})

// ---------- References (inspiration images) ----------
const REF_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

app.post('/api/references', upload.single('image'), (req, res) => {
  const f = req.file
  if (!f) throw new HttpError(400, 'image is required')
  const ext = REF_TYPES[f.mimetype]
  if (!ext) throw new HttpError(400, 'Reference must be JPG, PNG or WEBP')
  if (f.size > 15 * 1024 * 1024) throw new HttpError(413, 'Reference images are limited to 15 MB')
  res.json({ url: projects.saveFile(projectOf(req), 'assets/references', `ref_${crypto.randomUUID()}.${ext}`, f.buffer) })
})

// ---------- Illustrations (shared product photo library) ----------
app.get('/api/illustrations', (_req, res) => res.json(illustrations.list()))
app.get('/api/illustrations/search', async (req, res) => res.json(await illustrations.search(String(req.query.q ?? ''), Number(req.query.page) || 1)))
app.post('/api/illustrations/import', async (req, res) => {
  const { key, title } = req.body ?? {}
  res.json(await illustrations.importCommons(illustrations.validKey(key), String(title ?? '')))
})
app.post('/api/illustrations/upload', upload.single('image'), (req, res) => {
  const f = req.file
  if (!f) throw new HttpError(400, 'image is required')
  const title = String(req.body?.title ?? '').trim().slice(0, 120) || 'My photo'
  const brand = String(req.body?.brand ?? '').trim().slice(0, 60)
  const product = String(req.body?.product ?? '').trim().slice(0, 100)
  const e = illustrations.add(illustrations.validKey(req.body?.key), f.buffer, f.mimetype, brand
    ? { title: product ? `${brand} ${product}` : title, provider: 'brand', brand, ...(product ? { product } : {}), creator: brand }
    : { title, provider: 'upload' })
  if (brand && req.body?.makeDefault !== '0') illustrations.makeDefault(e.id)
  res.json(e)
})
// Brand photos (Molteni&C): search the brand's product list, look at a product page's photos, import one.
app.get('/api/illustrations/brand/search', async (req, res) => res.json(await searchProducts(String(req.query.q ?? '').slice(0, 80))))
app.post('/api/illustrations/brand/preview', async (req, res) => res.json(await previewPage(req.body?.url, req.body?.prefer)))
app.post('/api/illustrations/brand/import', async (req, res) => {
  const { key, imageUrl, product, pageUrl: page, makeDefault = true } = req.body ?? {}
  const brand = String(req.body?.brand ?? 'Molteni&C').trim().slice(0, 60) || 'Molteni&C'
  const k = illustrations.validKey(key)
  const dup = illustrations.forKey(k).find((e) => e.originUrl === imageUrl)
  if (dup) { if (makeDefault) illustrations.makeDefault(dup.id); return res.json(dup) }
  const img = await downloadBrandImage(imageUrl)
  const name = String(product ?? '').trim().slice(0, 100)
  const e = illustrations.add(k, img.buf, img.mime, {
    title: name ? `${brand} ${name}` : brand, provider: 'brand', brand, ...(name ? { product: name } : {}), creator: brand,
    ...(typeof page === 'string' && page.startsWith('https://') ? { sourceUrl: page.slice(0, 300) } : {}), originUrl: String(imageUrl).slice(0, 400),
  })
  if (makeDefault) illustrations.makeDefault(e.id)
  res.json(e)
})
app.post('/api/illustrations/remove-stock', (req, res) => res.json({ removed: illustrations.removeStock(illustrations.validKey(req.body?.key)) }))
app.post('/api/illustrations/:id/default', (req, res) => res.json(illustrations.makeDefault(String(req.params.id))))
app.delete('/api/illustrations/:id', (req, res) => res.json(illustrations.remove(String(req.params.id))))
// ---------- Materials (shared texture library) ----------
app.get('/api/materials', (_req, res) => res.json(materials.list()))
app.get('/api/materials/search', async (req, res) => res.json(await materials.search(String(req.query.q ?? ''), String(req.query.category ?? ''))))
app.post('/api/materials/import', async (req, res) => {
  const { id, category } = req.body ?? {}
  res.json(await materials.importPolyHaven(String(id ?? ''), (TEXTURE_CATEGORIES as readonly string[]).includes(category) ? { category } : {}))
})
app.post('/api/materials/upload', upload.single('image'), (req, res) => {
  const f = req.file
  if (!f) throw new HttpError(400, 'image is required')
  res.json(materials.upload(f.buffer, f.mimetype, { name: String(req.body?.name ?? '').trim(), category: req.body?.category, size: Number(req.body?.size), aspect: Number(req.body?.aspect) }))
})
app.patch('/api/materials/:id', (req, res) => res.json(materials.update(String(req.params.id), req.body ?? {})))
app.delete('/api/materials/:id', (req, res) => res.json(materials.remove(String(req.params.id))))
// ---------- Object collections (Model mode saves into them) ----------
app.get('/api/collections', (_req, res) => res.json(collections.snapshot()))
app.post('/api/collections', (req, res) => res.json(collections.create(req.body ?? {})))
app.post('/api/collections/rescan', (_req, res) => res.json(collections.rescan()))
app.post('/api/collections/import', upload.single('file'), (req, res) => {
  if (!req.file) throw new HttpError(400, 'file is required')
  const c = String(req.body?.conflict ?? 'ask')
  res.json(collections.importZip(req.file.buffer, c === 'replace' || c === 'copy' ? c : 'ask'))
})
app.get('/api/collections/:id/export', (req, res) => {
  const id = String(req.params.id)
  const buf = collections.exportZip(id)
  res.setHeader('Content-Type', 'application/zip')
  res.setHeader('Content-Disposition', `attachment; filename="${id}.collection.zip"`)
  res.send(buf)
})
app.delete('/api/collections/:id', (req, res) => res.json(collections.removeCollection(String(req.params.id))))
mountExtensions(app, extensions)
app.get('/api/objects', (_req, res) => res.json(collections.list()))
app.get('/api/objects/:id', (req, res) => res.json(collections.get(String(req.params.id))))
app.post('/api/objects', (req, res) => res.json(collections.put(req.body ?? {})))
app.delete('/api/objects/:id', (req, res) => res.json(collections.remove(String(req.params.id))))
// ---------- Model exports (GLB and USDZ files written from Model mode, for other programs) ----------
const EXPORT_DIR = path.resolve(__dirname, '../exports')
app.use('/exports', (req, res, next) => (/^\/[\w .-]{1,100}\.(glb|usdz)$/.test(decodeURIComponent(req.path)) ? express.static(EXPORT_DIR, { maxAge: 0, dotfiles: 'deny' })(req, res, next) : res.status(404).end()))
app.post('/api/model-exports', (req, res) => {
  const name = String(req.body?.name ?? '')
  const m = /^([\w .-]{1,80})\.(glb|usdz)$/.exec(name)
  if (!m || m[1].startsWith('.')) throw new HttpError(400, 'name must be a plain file name ending in .glb or .usdz')
  const data = Buffer.from(String(req.body?.data ?? ''), 'base64')
  if (data.length < 16) throw new HttpError(400, 'data (base64) is required')
  fs.mkdirSync(EXPORT_DIR, { recursive: true })
  // Never overwrite an earlier export: add a number.
  let file = `${m[1]}.${m[2]}`
  for (let i = 2; fs.existsSync(path.join(EXPORT_DIR, file)); i++) file = `${m[1]} ${i}.${m[2]}`
  fs.writeFileSync(path.join(EXPORT_DIR, file), data)
  res.json({ path: path.join(EXPORT_DIR, file), url: `/exports/${encodeURIComponent(file)}`, bytes: data.length })
})
/** Reads a reference image of the project, or a library illustration, by its served URL (never an arbitrary path). */
function readReference(pid: string, url: string) {
  const file = url.startsWith(LIBRARY_URL) ? illustrations.fileFromUrl(url) : url.startsWith(MATERIALS_URL) ? materials.fileFromUrl(url) : projects.fileFromUrl(pid, url, 'assets/references')
  const ext = file.split('.').pop()!.toLowerCase()
  return { buf: fs.readFileSync(file), type: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg', ext }
}

// Images attached in the chat are kept with the project.
app.post('/api/attachments', upload.single('image'), (req, res) => {
  const f = req.file
  if (!f) throw new HttpError(400, 'image is required')
  const ext = REF_TYPES[f.mimetype]
  if (!ext) throw new HttpError(400, 'Attachment must be JPG, PNG or WEBP')
  res.json({ url: projects.saveFile(projectOf(req), 'assets/attachments', `att_${crypto.randomUUID().slice(0, 12)}.${ext}`, f.buffer) })
})

// ---------- Tripo Studio (MCP + OAuth) ----------
app.get('/api/tripo-studio/status', (_req, res) => res.json({ connected: studio.isSignedIn() }))

app.post('/api/tripo-studio/connect', async (_req, res) => {
  const url = await studio.beginSignIn()
  res.json(url ? { url } : { connected: true })
})

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const callbackPage = (ok: boolean, message: string) => `<!doctype html><meta charset="utf-8"><title>Tripo Studio</title>
<body style="font-family:system-ui;background:#111317;color:#e7e9ed;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center"><h2>${ok ? 'Tripo Studio connected' : 'Connection failed'}</h2><p>${escapeHtml(message)}</p><p style="color:#8b93a1">You can close this window.</p></div>
<script>try{window.opener&&window.opener.postMessage({type:'tripo-studio',ok:${ok}},'*')}catch(e){}${ok ? 'setTimeout(()=>window.close(),800)' : ''}</script></body>`

app.get('/api/tripo-studio/callback', async (req, res) => {
  const { code, state, error, error_description } = req.query as Record<string, string | undefined>
  if (error) return res.status(400).send(callbackPage(false, error_description || error))
  if (!code) return res.status(400).send(callbackPage(false, 'Missing authorization code.'))
  try {
    await studio.finishSignIn(code, state)
    res.send(callbackPage(true, 'Return to 3D Builder.'))
  } catch (e: any) {
    res.status(400).send(callbackPage(false, e?.message || 'Unknown error'))
  }
})

app.post('/api/tripo-studio/disconnect', async (_req, res) => {
  await studio.signOut()
  res.json({ connected: false })
})

/** Lists the tools and schemas the connected Studio account offers (for troubleshooting). */
app.get('/api/tripo-studio/tools', async (_req, res) => {
  const tools = await studio.listTools()
  res.json(tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })))
})

const jobs = new Map<string, Job>()
const IMG_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

function taskIdOf(r: any): string {
  const id = dig(r, ['task_id']) ?? r?.task?.id
  if (!id) throw new HttpError(502, `Tripo accepted the request but returned no task id: ${JSON.stringify(r).slice(0, 300)}`)
  return String(id)
}

const jobProject = new Map<string, string>()
function newJob(id: string, taskId: string, pid: string): Job {
  jobProject.set(id, pid)
  const job: Job = { id, stage: 'generating', progress: 0, taskId }
  jobs.set(job.id, job)
  return job
}

/** Generation arguments for the selected preset. */
function profileArgs() {
  const p = TRIPO_PROFILES[getSetting('TRIPO_PROFILE') as TripoProfile] ?? TRIPO_PROFILES.hd31
  return { family: p.family, model_version: p.model_version, face_limit: p.face_limit, texture: true, ...(p.pbr ? { pbr: true } : {}) }
}

app.post('/api/tripo/image', upload.single('image'), async (req, res) => {
  const pid = projectOf(req)
  const f = req.file
  if (!f) throw new HttpError(400, 'image is required')
  if (!IMG_TYPES.has(f.mimetype)) throw new HttpError(400, 'Image must be JPG, PNG or WEBP')

  const grantTool = await studio.tool('tripo_create_image_upload_grant')
  if (f.size > 20 * 1024 * 1024) throw new HttpError(400, 'Tripo accepts images up to 20 MB')
  const g = await studio.call(grantTool.name, fitArgs(grantTool, { content_type: f.mimetype, size_bytes: f.size }))
  const grant = g?.upload_grant ?? g
  const uploadUrl = dig(grant, ['upload_url'])
  const objectKey = dig(grant, ['object_key'])
  if (!uploadUrl || !objectKey) throw new HttpError(502, 'Tripo returned an incomplete upload grant')
  const headers: Record<string, string> = { 'Content-Type': f.mimetype, ...(dig(grant, ['required_headers']) ?? {}) }
  const put = await fetch(uploadUrl, { method: 'PUT', headers, body: new Uint8Array(f.buffer), redirect: 'manual' })
  if (!put.ok) throw new HttpError(502, `Image upload to Tripo failed: HTTP ${put.status}`)

  const genTool = await studio.tool('tripo_image_to_model')
  const id = crypto.randomUUID()
  const r = await studio.call(genTool.name, fitArgs(genTool, { idempotency_key: id, image_key: objectKey, ...profileArgs() }))
  res.json({ taskId: newJob(id, taskIdOf(r), pid).id })
})

app.post('/api/tripo/text', async (req, res) => {
  const pid = projectOf(req)
  const prompt = String(req.body?.prompt || '').trim().slice(0, 1000)
  if (!prompt) throw new HttpError(400, 'prompt is required')
  const genTool = await studio.tool('tripo_text_to_model')
  const id = crypto.randomUUID()
  const r = await studio.call(genTool.name, fitArgs(genTool, { idempotency_key: id, prompt_text: prompt, ...profileArgs() }))
  res.json({ taskId: newJob(id, taskIdOf(r), pid).id })
})

/** Downloads a signed GLB. Falls back to HTTP/2 curl on 403, as Tripo's delivery guide advises. */
async function downloadGlb(url: string, dest: string) {
  if (!/^https:\/\//.test(url)) throw new Error('Tripo returned a non-HTTPS download link')
  const r = await fetch(url)
  if (r.ok) {
    const buf = Buffer.from(await r.arrayBuffer())
    if (!isGlb(buf)) throw new Error('Tripo export is not a GLB file')
    fs.writeFileSync(dest, buf)
    return
  }
  if (r.status !== 403) throw new Error(`Could not download the model: HTTP ${r.status}`)
  await new Promise<void>((resolve, reject) => {
    const p = execFile('curl', ['--disable', '--http2', '--fail', '--silent', '--show-error', '--output', dest, '--config', '-'], (err) =>
      err ? reject(new Error(`Could not download the model: ${err.message}`)) : resolve(),
    )
    p.stdin?.end(`url = "${url.replace(/["\\]/g, '')}"\n`)
  })
  if (!isGlb(fs.readFileSync(dest))) {
    fs.rmSync(dest, { force: true })
    throw new Error('Tripo export is not a GLB file')
  }
}

/** Moves a job one step forward: generate -> export GLB -> download. */
async function advance(job: Job) {
  const lookup = await taskLookupTool(studio)
  if (job.stage === 'generating') {
    const st = taskStatus(await studio.call(lookup.name, fitArgs(lookup, { task_id: job.taskId })))
    if (st.failed) throw new Error(`Tripo task ${st.status}`)
    job.progress = Math.min(80, Math.round(st.progress * 0.8))
    if (!st.ok) return
    job.modelId = first(dig(st.task, ['model_ids', 'model_id']))
    if (!job.modelId) throw new Error('Tripo task finished without a model id')
    const exp = await studio.tool('tripo_export_model')
    const r = await studio.call(exp.name, fitArgs(exp, { idempotency_key: `${job.id}-glb`, source_model_id: job.modelId, format: 'glb' }))
    job.exportId = first(dig(r, ['export_id', 'export_ids']))
    job.exportTaskId = job.exportId ? undefined : first(dig(r, ['task_id']))
    job.stage = 'exporting'
    job.progress = 85
    return
  }
  if (job.stage === 'exporting') {
    if (!job.exportId) {
      const st = taskStatus(await studio.call(lookup.name, fitArgs(lookup, { task_id: job.exportTaskId })))
      if (st.failed) throw new Error(`Tripo export ${st.status}`)
      if (!st.ok) return
      job.exportId = first(dig(st.task, ['export_id', 'export_ids']))
      if (!job.exportId) throw new Error('Tripo export finished without an export id')
    }
    const getExp = await studio.tool('tripo_get_model_export')
    const r = await studio.call(getExp.name, fitArgs(getExp, { export_id: job.exportId }))
    const url = dig(r, ['download_url', 'url'])
    if (!url) return // not ready yet
    job.stage = 'downloading'
    job.progress = 95
    const name = `tripo_${job.id.slice(0, 8)}.glb`
    const pid = jobProject.get(job.id)!
    const tmp = path.join(projects.dir(pid), 'assets', 'models', `${name}.download`)
    await downloadGlb(String(url), tmp)
    job.url = projects.saveFile(pid, 'assets/models', name, fs.readFileSync(tmp))
    fs.rmSync(tmp, { force: true })
    job.stage = 'success'
    job.progress = 100
  }
}

const advancing = new Set<string>()
app.get('/api/tripo/task/:id', async (req, res) => {
  const job = jobs.get(String(req.params.id))
  if (!job) throw new HttpError(404, 'Job not found. The server may have restarted; start the generation again.')
  if (job.stage !== 'success' && job.stage !== 'failed' && !advancing.has(job.id)) {
    advancing.add(job.id)
    try {
      await advance(job)
    } catch (e: any) {
      job.stage = 'failed'
      job.error = e?.message || 'Unknown error'
      if (e?.status === 401) throw e
    } finally {
      advancing.delete(job.id)
    }
  }
  if (job.stage === 'failed') throw new HttpError(502, job.error || 'Tripo job failed')
  res.json({ status: job.stage === 'success' ? 'success' : job.stage, progress: job.progress, url: job.url })
})

// ---------- AI photoreal render (OpenAI image edit) ----------
const RENDER_SIZES = new Set(['1024x1024', '1536x1024', '1024x1536', '2560x1440', '1440x2560'])
/** The image API takes up to 16 input images; the first is the viewport. */
const MAX_REFS = 12
const RENDER_QUALITY = new Set(['low', 'medium', 'high', 'xhigh', 'max', 'auto'])

app.post('/api/render/ai', async (req, res) => {
  if (!OPENAI_KEY()) throw new HttpError(400, 'OpenAI API key is missing. Add it in Settings.')
  const { image, prompt = '', size = '1536x1024', quality = 'medium', refs = [], details = '', meta = {} } = req.body as {
    image?: string; prompt?: string; size?: string; quality?: string; refs?: { url: string; label: string }[]; details?: string
    meta?: Record<string, unknown>
  }
  const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(image || '')
  if (!m) throw new HttpError(400, 'image must be a base64 data URL')
  if (!RENDER_SIZES.has(size) || !RENDER_QUALITY.has(quality)) throw new HttpError(400, 'bad size or quality')

  if (!Array.isArray(refs) || refs.length > MAX_REFS) throw new HttpError(400, `refs must be an array of at most ${MAX_REFS} references`)
  const pid = projectOf(req)
  const refFiles = refs.map((r: any) => ({
    ...readReference(pid, String(r?.url)),
    label: String(r?.label ?? '').replace(/\s+/g, ' ').slice(0, 600),
    object: r?.kind === 'object',
    material: r?.kind === 'material',
  }))
  const instruction = buildRenderInstruction(refFiles.map((r) => ({ label: r.label, kind: r.object ? 'object' : r.material ? 'material' : 'style' })), typeof details === 'string' ? details : '', prompt)
  const form = new FormData()
  form.append('model', OPENAI_IMAGE_MODEL())
  form.append('prompt', instruction)
  form.append('size', size)
  form.append('quality', quality)
  form.append('n', '1')
  // The first image is edited; additional images are references.
  form.append('image[]', new Blob([new Uint8Array(Buffer.from(m[2], 'base64'))], { type: `image/${m[1]}` }), `view.${m[1] === 'jpeg' ? 'jpg' : m[1]}`)
  refFiles.forEach((r, i) => form.append('image[]', new Blob([new Uint8Array(r.buf)], { type: r.type }), `reference-${i + 1}.${r.ext}`))

  const r = await fetch('https://api.openai.com/v1/images/edits', {
    method: 'POST',
    headers: { Authorization: `Bearer ${OPENAI_KEY()}` },
    body: form,
  })
  const body: any = await r.json().catch(() => ({}))
  if (!r.ok) throw new HttpError(502, `OpenAI: ${body?.error?.message || r.statusText}`)
  const b64 = body?.data?.[0]?.b64_json
  if (!b64) throw new HttpError(502, 'OpenAI returned no image')
  const result = `data:image/png;base64,${b64}`
  // Every AI render goes to the media library right away, so a paid render is never lost.
  const [w, h] = size.split('x').map(Number)
  const saved = projects.mediaOf(pid).add(result, { ...meta, kind: 'ai', prompt, quality, size, width: w, height: h, refs: refFiles.map((r) => r.label) })
  res.json({ image: result, media: saved })
})

// ---------- Errors ----------
const mcpOn = mountMcp(app)
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const status = err instanceof HttpError ? err.status : typeof err?.status === 'number' ? err.status : err?.code === 'LIMIT_FILE_SIZE' ? 413 : 500
  if (status === 500) console.error(err)
  res.status(status).json({ error: err?.message || 'Server error' })
})

// Bind to loopback only: this server can read and write API keys.
app.listen(PORT, '127.0.0.1', () => {
  if (mcpOn) console.log(`MCP on http://127.0.0.1:${PORT}/mcp  (local only, no auth)`)
  console.log(`API on http://127.0.0.1:${PORT}  (openai: ${!!OPENAI_KEY()}, tripo: ${!!process.env.TRIPO_API_KEY})`)
  illustrations.seed(path.resolve(__dirname, 'illustration-seed.json'))
    .then(() => materials.seed(path.resolve(__dirname, 'material-seed.json')))
    .catch((e) => console.error('library seed:', e))
})
