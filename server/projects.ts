/**
 * Projects: each project is a folder holding everything it needs.
 *
 *   projects/<id>/project.json        scene + metadata (asset URLs stored as "@project/...")
 *   projects/<id>/chat.json           agent conversation
 *   projects/<id>/assets/models/      .glb files (uploads, web imports, Tripo)
 *   projects/<id>/assets/references/  inspiration images
 *   projects/<id>/assets/attachments/ images attached in the chat
 *   projects/<id>/media/              renders (+ media.json index)
 *   projects/<id>/backups/            timed scene snapshots
 *
 * In the browser, project files are served at /files/<id>/...; on disk the scene uses
 * "@project/..." so a project folder (or its .zip) can be moved or renamed freely.
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { MediaLibrary } from './media'

export const ID_RE = /^[a-z0-9][a-z0-9-]{2,60}$/
const PLACEHOLDER = '@project/'
const MAX_BACKUPS = 30
const BACKUP_EVERY_MS = 5 * 60 * 1000

export interface ProjectMeta {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}

const sceneVersion = (scene: unknown) => crypto.createHash('sha256').update(JSON.stringify(scene ?? null)).digest('hex')

const err = (status: number, message: string) => Object.assign(new Error(message), { status })

const slug = (name: string) =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'project'

/** Replaces served URLs of a project with the portable placeholder, and back. */
function deepReplace<T>(value: T, from: string, to: string): T {
  return JSON.parse(JSON.stringify(value).split(from).join(to))
}

export class Projects {
  private media = new Map<string, MediaLibrary>()
  /** Shared libraries (illustrations, custom objects); the files a project uses are packed into its .zip. */
  libraries: { pattern: RegExp; fileFromUrl(url: string): string; dest: 'assets/references' | 'assets/models' }[] = []

  constructor(public root: string) {
    fs.mkdirSync(root, { recursive: true })
  }

  dir(id: string) {
    if (!ID_RE.test(id)) throw err(400, 'Invalid project id')
    const d = path.join(this.root, id)
    if (!fs.existsSync(path.join(d, 'project.json'))) throw err(404, `Project not found: ${id}`)
    return d
  }

  urlBase(id: string) {
    return `/files/${id}/`
  }

  /** Absolute path of a file inside a project's assets or media, from its served URL; never outside. */
  fileFromUrl(id: string, url: string, sub: 'assets/models' | 'assets/references' | 'assets/attachments' | 'media') {
    const base = this.urlBase(id) + sub + '/'
    if (typeof url !== 'string' || !url.startsWith(base)) throw err(400, `Not a file of this project: ${url}`)
    const name = url.slice(base.length)
    if (!/^[\w.-]{1,120}$/.test(name) || name.startsWith('.')) throw err(400, 'Bad file name')
    const file = path.join(this.dir(id), sub, name)
    if (!fs.existsSync(file)) throw err(404, `File not found: ${url}`)
    return file
  }

  /** Writes a file into a project folder and returns its served URL. */
  saveFile(id: string, sub: 'assets/models' | 'assets/references' | 'assets/attachments', name: string, buf: Buffer | Uint8Array) {
    if (!/^[\w.-]{1,120}$/.test(name)) throw err(400, 'Bad file name')
    const d = path.join(this.dir(id), sub)
    fs.mkdirSync(d, { recursive: true })
    fs.writeFileSync(path.join(d, name), buf)
    return `${this.urlBase(id)}${sub}/${name}`
  }

  mediaOf(id: string) {
    let m = this.media.get(id)
    if (!m) {
      m = new MediaLibrary(path.join(this.dir(id), 'media'), `${this.urlBase(id)}media`)
      this.media.set(id, m)
    }
    return m
  }

  private readJson(file: string, fallback: any) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      return fallback
    }
  }

  private writeJson(file: string, data: unknown) {
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data))
    fs.renameSync(tmp, file)
  }

  private folderSize(d: string): number {
    let n = 0
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      n += e.isDirectory() ? this.folderSize(p) : fs.statSync(p).size
    }
    return n
  }

  list() {
    const out: (ProjectMeta & { items: number; media: number; size: number; thumb?: string })[] = []
    for (const e of fs.readdirSync(this.root, { withFileTypes: true })) {
      if (!e.isDirectory() || !ID_RE.test(e.name)) continue
      const file = path.join(this.root, e.name, 'project.json')
      if (!fs.existsSync(file)) continue
      const p = this.readJson(file, null)
      if (!p?.id) continue
      const media = this.mediaOf(p.id).list()
      out.push({
        id: p.id, name: p.name, createdAt: p.createdAt, updatedAt: p.updatedAt,
        items: Array.isArray(p.scene?.items) ? p.scene.items.length : 0,
        media: media.length,
        size: this.folderSize(path.join(this.root, e.name)),
        ...(media[0] ? { thumb: media[0].thumbUrl ?? media[0].url } : p.thumb ? { thumb: deepReplace(p.thumb, PLACEHOLDER, this.urlBase(p.id)) } : {}),
      })
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  private newId(name: string) {
    let id = `${slug(name)}-${crypto.randomBytes(3).toString('hex')}`
    while (fs.existsSync(path.join(this.root, id))) id = `${slug(name)}-${crypto.randomBytes(3).toString('hex')}`
    return id
  }

  create(name: string, scene: unknown = { room: {}, items: [] }): ProjectMeta {
    const clean = (name || 'Untitled project').trim().slice(0, 80) || 'Untitled project'
    const id = this.newId(clean)
    const d = path.join(this.root, id)
    for (const sub of ['assets/models', 'assets/references', 'assets/attachments', 'media', 'backups']) fs.mkdirSync(path.join(d, sub), { recursive: true })
    const now = new Date().toISOString()
    const meta: ProjectMeta = { id, name: clean, createdAt: now, updatedAt: now }
    this.writeJson(path.join(d, 'project.json'), { version: 1, ...meta, scene })
    return meta
  }

  open(id: string) {
    const d = this.dir(id)
    const p = this.readJson(path.join(d, 'project.json'), null)
    if (!p) throw err(500, 'project.json is unreadable')
    const base = this.urlBase(id)
    return { meta: { id: p.id, name: p.name, createdAt: p.createdAt, updatedAt: p.updatedAt, sceneVersion: sceneVersion(p.scene) } as ProjectMeta & { sceneVersion: string }, scene: deepReplace(p.scene ?? { room: {}, items: [] }, PLACEHOLDER, base) }
  }

  saveScene(id: string, scene: unknown, thumb?: string, expectedVersion?: string) {
    const d = this.dir(id)
    const file = path.join(d, 'project.json')
    const p = this.readJson(file, {})
    if (expectedVersion !== undefined && expectedVersion !== sceneVersion(p.scene)) throw err(409, 'Project was changed in another tab. Your unsaved changes remain in this browser; reload or recover them before saving.')
    const portable = deepReplace(scene, this.urlBase(id), PLACEHOLDER)
    // Keep a timed snapshot of the previous version before overwriting.
    const backups = path.join(d, 'backups')
    fs.mkdirSync(backups, { recursive: true })
    const existing = fs.readdirSync(backups).filter((f) => f.endsWith('.json')).sort()
    const last = existing.length ? fs.statSync(path.join(backups, existing[existing.length - 1])).mtimeMs : 0
    if (p.scene && Date.now() - last > BACKUP_EVERY_MS) {
      fs.writeFileSync(path.join(backups, `scene-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify(p.scene))
      for (const old of existing.slice(0, Math.max(0, existing.length + 1 - MAX_BACKUPS))) fs.rmSync(path.join(backups, old), { force: true })
    }
    p.scene = portable
    p.updatedAt = new Date().toISOString()
    if (typeof thumb === 'string' && thumb.startsWith('data:image/jpeg;base64,') && thumb.length < 120000) p.thumb = thumb
    this.writeJson(file, p)
    return { updatedAt: p.updatedAt as string, sceneVersion: sceneVersion(portable) }
  }

  rename(id: string, name: string) {
    const file = path.join(this.dir(id), 'project.json')
    const p = this.readJson(file, {})
    p.name = name.trim().slice(0, 80) || p.name
    p.updatedAt = new Date().toISOString()
    this.writeJson(file, p)
    return { id, name: p.name }
  }

  /** Moves a project to projects/.trash so it can be recovered by hand. */
  remove(id: string) {
    const d = this.dir(id)
    const trash = path.join(this.root, '.trash')
    fs.mkdirSync(trash, { recursive: true })
    fs.renameSync(d, path.join(trash, `${id}-${Date.now()}`))
    this.media.delete(id)
  }

  readChat(id: string) {
    return this.readJson(path.join(this.dir(id), 'chat.json'), { entries: [], history: [], attachments: [] })
  }

  saveChat(id: string, chat: unknown) {
    this.writeJson(path.join(this.dir(id), 'chat.json'), deepReplace(chat, this.urlBase(id), PLACEHOLDER))
  }

  chatForClient(id: string) {
    return deepReplace(this.readChat(id), PLACEHOLDER, this.urlBase(id))
  }

  backups(id: string) {
    const b = path.join(this.dir(id), 'backups')
    if (!fs.existsSync(b)) return []
    return fs.readdirSync(b).filter((f) => /^scene-[\w-]+\.json$/.test(f)).sort().reverse()
      .map((f) => ({ file: f, savedAt: fs.statSync(path.join(b, f)).mtime.toISOString(), size: fs.statSync(path.join(b, f)).size }))
  }

  readBackup(id: string, file: string) {
    if (!/^scene-[\w-]+\.json$/.test(file)) throw err(400, 'Bad backup name')
    const f = path.join(this.dir(id), 'backups', file)
    if (!fs.existsSync(f)) throw err(404, 'Backup not found')
    return deepReplace(JSON.parse(fs.readFileSync(f, 'utf8')), PLACEHOLDER, this.urlBase(id))
  }

  // ---------- Packaging ----------

  /** The whole project (without backups) as a .zip. */
  exportZip(id: string): Uint8Array {
    const d = this.dir(id)
    const files: Zippable = {}
    const walk = (rel: string) => {
      for (const e of fs.readdirSync(path.join(d, rel), { withFileTypes: true })) {
        const r = rel ? `${rel}/${e.name}` : e.name
        if (e.name.startsWith('.') || r === 'backups' || e.name.endsWith('.tmp')) continue
        if (e.isDirectory()) walk(r)
        else files[r] = [new Uint8Array(fs.readFileSync(path.join(d, r))), { level: /\.(png|jpe?g|webp|glb)$/i.test(e.name) ? 0 : 6 }]
      }
    }
    walk('')
    // Library files live outside the project: copy the used ones in.
    const pj = files['project.json'] as [Uint8Array, object] | undefined
    if (pj && this.libraries.length) {
      let text = Buffer.from(pj[0]).toString('utf8')
      for (const lib of this.libraries) {
        const used = new Set(text.match(lib.pattern) ?? [])
        for (const url of used) {
          try {
            const seg = url.split('?')[0].split('/')
            // Collection files are all called model.glb, so the object id (the folder) makes the name unique.
            const name = `lib_${seg[seg.length - 1] === 'model.glb' ? `${seg[seg.length - 2]}.glb` : seg[seg.length - 1]}`
            files[`${lib.dest}/${name}`] = [new Uint8Array(fs.readFileSync(lib.fileFromUrl(url))), { level: 0 }]
            text = text.split(url).join(`${PLACEHOLDER}${lib.dest}/${name}`)
          } catch { /* missing file: leave the URL as it is */ }
        }
      }
      files['project.json'] = [strToU8(text), { level: 6 }]
    }
    return zipSync(files)
  }

  /** Creates a new project from a .zip made by exportZip (only known folders and safe names are extracted). */
  importZip(buf: Uint8Array, nameOverride?: string): ProjectMeta {
    let entries: Record<string, Uint8Array>
    try {
      entries = unzipSync(buf)
    } catch {
      throw err(400, 'This is not a valid project .zip')
    }
    // Accept zips with the project in a top-level folder too.
    const keys = Object.keys(entries).filter((k) => !k.endsWith('/'))
    const rootFile = keys.find((k) => /(^|\/)project\.json$/.test(k) && k.split('/').length <= 2)
    if (!rootFile) throw err(400, 'project.json is missing from the .zip')
    const prefix = rootFile.slice(0, -'project.json'.length)
    let project: any
    try {
      project = JSON.parse(new TextDecoder().decode(entries[rootFile]))
    } catch {
      throw err(400, 'project.json is not valid JSON')
    }
    const meta = this.create(nameOverride || project.name || 'Imported project', project.scene ?? { room: {}, items: [] })
    const d = path.join(this.root, meta.id)
    const ALLOWED = /^(chat\.json|assets\/(models|references|attachments)\/[\w.-]{1,120}|media\/[\w.-]{1,120})$/
    let total = 0
    for (const k of keys) {
      if (!k.startsWith(prefix)) continue
      const rel = k.slice(prefix.length)
      if (rel === 'project.json' || !ALLOWED.test(rel) || rel.includes('..')) continue
      total += entries[k].length
      if (total > 2 * 1024 * 1024 * 1024) throw err(413, 'Project is larger than 2 GB')
      fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true })
      fs.writeFileSync(path.join(d, rel), entries[k])
    }
    const p = this.readJson(path.join(d, 'project.json'), {})
    if (project.thumb) p.thumb = project.thumb
    this.writeJson(path.join(d, 'project.json'), p)
    this.media.delete(meta.id)
    return meta
  }

  duplicate(id: string): ProjectMeta {
    const src = this.open(id)
    const zip = this.exportZip(id)
    const meta = this.importZip(zip, `${src.meta.name} copy`)
    return meta
  }

  /**
   * Builds a project from the pre-project setup: the scene from the browser plus the files it uses
   * from uploads/ (models, references) and the old media library.
   */
  migrateLegacy(uploadDir: string, scene: any, name: string): ProjectMeta {
    const meta = this.create(name, { room: {}, items: [] })
    const base = this.urlBase(meta.id)
    let json = JSON.stringify(scene ?? { room: {}, items: [] })
    const urls = new Set(json.match(/\/uploads\/[\w.-]+/g) ?? [])
    for (const u of urls) {
      const name = u.slice('/uploads/'.length)
      const src = path.join(uploadDir, name)
      if (!/^[\w.-]+$/.test(name) || !fs.existsSync(src)) continue
      const sub = name.startsWith('ref_') ? 'assets/references' : name.endsWith('.glb') ? 'assets/models' : 'assets/attachments'
      fs.copyFileSync(src, path.join(this.root, meta.id, sub, name))
      json = json.split(u).join(`${base}${sub}/${name}`)
    }
    // Old media library -> this project's media.
    const oldMedia = path.join(uploadDir, 'media')
    if (fs.existsSync(path.join(oldMedia, 'media.json'))) {
      const dst = path.join(this.root, meta.id, 'media')
      for (const f of fs.readdirSync(oldMedia)) if (/^[\w.-]+$/.test(f)) fs.copyFileSync(path.join(oldMedia, f), path.join(dst, f))
      const idx = this.readJson(path.join(dst, 'media.json'), [])
      this.writeJson(path.join(dst, 'media.json'), deepReplace(idx, '/uploads/media/', `${base}media/`))
    }
    this.saveScene(meta.id, JSON.parse(json))
    return meta
  }

  static strToU8 = strToU8
}
