/**
 * Object collections. Read docs/COLLECTIONS.md first; this file is the only code that touches the folders.
 *
 *   collections/<collection-id>/collection.json              manifest (decides how the collection behaves)
 *   collections/<collection-id>/<type>/<obj_id>/object.json   metadata (type, spaces, size, slots)
 *                                              source.json    editable source, reopened in Model mode
 *                                              model.glb      mesh placed in scenes
 *                                              thumb.png|jpg  preview
 *   collections/<collection-id>/_textures/                    textures the objects use (copied from the material library)
 *
 * No index file: the list is built by scanning, so copying a collection folder in and calling rescan() is enough.
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { unzipSync, zipSync } from 'fflate'
import {
  COLLECTION_ID_RE, COLLECTION_SCHEMA, OBJECT_SCHEMA, parseManifest, slug,
  type CollectionInfo, type CollectionManifest,
} from '../shared/collections'
import type { CustomObjectMeta } from '../shared/library'
import type { MaterialLibrary } from './materials'
export const COLLECTIONS_URL = '/collections/'
/** URLs saved in scenes before collections existed. Still served. */
export const LEGACY_OBJECTS_URL = '/library/objects/'
export const OBJECT_URL_RE = /\/collections\/[a-z0-9][a-z0-9-]{1,40}\/obj_[a-z0-9]{6,20}\/model\.glb(?:\?v=[a-z0-9]+)?/g
const ID_RE = /^obj_[a-z0-9]{6,20}$/
const FILE_RE = /^(model\.glb|thumb\.(png|jpg))$/
const MAX_GLB = 40 * 1024 * 1024
const MAX_ZIP_FILES = 5000
const MAX_ZIP_BYTES = 600 * 1024 * 1024
const TEXTURES_DIR = '_textures'
const err = (status: number, message: string) => Object.assign(new Error(message), { status })
const newObjectId = () => `obj_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
const readJson = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'))
const writeJson = (file: string, v: unknown, space?: number) => {
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(v, null, space))
  fs.renameSync(tmp, file)
}
const subdirs = (dir: string) => fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('_')).map((d) => d.name)
interface Loaded { meta: CustomObjectMeta; dir: string }
export class CollectionStore {
  private cols = new Map<string, { manifest: CollectionManifest; dir: string }>()
  private objs = new Map<string, Loaded>()
  /** Problems found by the last scan (a bad object or collection is skipped, never fatal). */
  warnings: string[] = []
  constructor(public dir: string, private materials: MaterialLibrary) {
    fs.mkdirSync(dir, { recursive: true })
    this.rescan()
  }
  // ---------- reading ----------
  /** Reads every collection folder again. Call after copying a folder in by hand. */
  rescan() {
    this.cols.clear(); this.objs.clear(); this.warnings = []
    for (const name of subdirs(this.dir)) this.loadCollection(name)
    return this.snapshot()
  }
  private loadCollection(name: string) {
    const dir = path.join(this.dir, name)
    let manifest: CollectionManifest
    try {
      manifest = parseManifest(readJson(path.join(dir, 'collection.json')))
      if (manifest.id !== name) throw new Error(`"id" (${manifest.id}) must equal the folder name`)
    } catch (e: any) {
      this.warnings.push(`${name}: skipped, ${e?.code === 'ENOENT' ? 'no collection.json' : e.message}`)
      return
    }
    this.cols.set(manifest.id, { manifest, dir })
    try { this.adoptTextures(dir) } catch (e: any) { this.warnings.push(`${name}: textures not loaded (${e.message})`) }
    for (const type of subdirs(dir)) {
      for (const id of subdirs(path.join(dir, type))) {
        const od = path.join(dir, type, id)
        try {
          const meta = this.readObject(manifest, od, id)
          const dup = this.objs.get(meta.id)
          if (dup) throw new Error(`id already used by collection "${dup.meta.collection}"`)
          this.objs.set(meta.id, { meta, dir: od })
        } catch (e: any) {
          this.warnings.push(`${name}/${type}/${id}: skipped, ${e.message}`)
        }
      }
    }
  }
  /** Reads and validates one object folder. object.json is the source of truth; the folder names are only for people. */
  private readObject(manifest: CollectionManifest, od: string, folderName: string): CustomObjectMeta {
    const o = readJson(path.join(od, 'object.json'))
    if (o.schemaVersion !== OBJECT_SCHEMA) throw new Error(`unsupported object schemaVersion ${o.schemaVersion}`)
    if (o.id !== folderName || !ID_RE.test(o.id)) throw new Error('"id" must equal the folder name (obj_...)')
    if (typeof o.name !== 'string' || !o.name.trim()) throw new Error('"name" is required')
    if (!manifest.types.includes(o.type)) throw new Error(`type "${o.type}" is not in the collection's types`)
    const spaces = Array.isArray(o.spaces) ? o.spaces.filter((s: unknown): s is string => typeof s === 'string' && manifest.spaces.includes(s)) : []
    if (!spaces.length) throw new Error('needs at least one space listed in the collection')
    if (!Array.isArray(o.size) || o.size.length !== 3 || !o.size.every((n: unknown) => typeof n === 'number' && n > 0 && n < 50)) throw new Error('"size" must be 3 positive numbers')
    const glb = path.join(od, 'model.glb')
    const fd = fs.openSync(glb, 'r')
    const head = Buffer.alloc(4)
    try { fs.readSync(fd, head, 0, 4, 0) } finally { fs.closeSync(fd) }
    if (head.toString('ascii') !== 'glTF') throw new Error('model.glb is not a binary glTF')
    const base = `${COLLECTIONS_URL}${manifest.id}/${o.id}/`
    const v = Math.floor(fs.statSync(glb).mtimeMs).toString(36)
    const thumbFile = ['thumb.png', 'thumb.jpg'].find((f) => fs.existsSync(path.join(od, f)))
    return {
      id: o.id, collection: manifest.id, name: o.name.trim().slice(0, 60), category: o.type, spaces, size: o.size,
      glb: `${base}model.glb?v=${v}`, thumb: thumbFile ? `${base}${thumbFile}?v=${v}` : undefined,
      slots: Array.isArray(o.slots) ? o.slots.filter((x: unknown): x is string => typeof x === 'string' && /^[\w .-]{1,40}$/.test(x)).slice(0, 40) : [],
      createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date(0).toISOString(),
      updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : new Date(0).toISOString(),
    }
  }
  /** Textures shipped with a collection join the shared material library when the app does not have them. */
  private adoptTextures(colDir: string) {
    const td = path.join(colDir, TEXTURES_DIR)
    const file = path.join(td, 'textures.json')
    if (!fs.existsSync(file)) return
    const list = readJson(file)
    if (Array.isArray(list)) for (const t of list) this.materials.adopt(t, td)
  }
  list() { return [...this.objs.values()].map((x) => x.meta) }
  collections(): CollectionInfo[] {
    const n = new Map<string, number>()
    for (const { meta } of this.objs.values()) n.set(meta.collection, (n.get(meta.collection) ?? 0) + 1)
    return [...this.cols.values()].map(({ manifest }) => ({ ...manifest, count: n.get(manifest.id) ?? 0 }))
  }
  snapshot() { return { collections: this.collections(), objects: this.list(), warnings: this.warnings } }
  get(id: string) {
    if (!ID_RE.test(id)) throw err(400, 'Invalid object id')
    const o = this.objs.get(id)
    if (!o) throw err(404, 'Object not found')
    let source: unknown = null
    try { source = readJson(path.join(o.dir, 'source.json')) } catch { /* no source */ }
    return { meta: o.meta, source }
  }
  /** Absolute path of a served object file, by collection id, object id and file name. */
  file(cid: string, id: string, file: string) {
    const o = this.objs.get(id)
    if (!o || o.meta.collection !== cid || !FILE_RE.test(file)) throw err(404, 'Not found')
    const p = path.join(o.dir, file)
    if (!fs.existsSync(p)) throw err(404, 'Not found')
    return p
  }
  /** Path for a scene URL (current or legacy form). */
  fileFromUrl(url: string) {
    if (typeof url !== 'string') throw err(400, 'Not a library object file')
    const clean = url.split('?')[0]
    let m = /^\/collections\/([a-z0-9-]+)\/(obj_[a-z0-9]{6,20})\/([\w.]+)$/.exec(clean)
    if (m) return this.file(m[1], m[2], m[3])
    m = /^\/library\/objects\/(obj_[a-z0-9]{6,20})\.(glb|png|jpg)$/.exec(clean)
    if (!m) throw err(400, 'Not a library object file')
    const o = this.objs.get(m[1])
    if (!o) throw err(404, `Object file not found: ${url}`)
    return this.file(o.meta.collection, m[1], m[2] === 'glb' ? 'model.glb' : `thumb.${m[2]}`)
  }
  // ---------- objects ----------
  private editable(cid: string) {
    const c = this.cols.get(cid)
    if (!c) throw err(400, 'Choose a collection')
    if (!c.manifest.editable) throw err(403, `Collection "${c.manifest.name}" is read-only (editable: false in its collection.json)`)
    return c
  }
  /** Creates or replaces an object. glb: base64 (binary glTF); thumb: PNG/JPEG data URL. */
  put(body: { id?: string; collection?: unknown; name?: unknown; category?: unknown; spaces?: unknown; size?: unknown; slots?: unknown; source?: unknown; glb?: unknown; thumb?: unknown }) {
    const col = this.editable(String(body.collection ?? ''))
    const { manifest } = col
    const type = String(body.category ?? '')
    if (!manifest.types.includes(type)) throw err(400, `Choose a product type (${manifest.types.join(', ')})`)
    const spaces = Array.isArray(body.spaces) ? [...new Set(body.spaces.filter((s): s is string => typeof s === 'string' && manifest.spaces.includes(s)))] : []
    if (!spaces.length) throw err(400, 'Choose at least one space')
    if (typeof body.glb !== 'string') throw err(400, 'glb is required')
    const glb = Buffer.from(body.glb, 'base64')
    if (glb.length < 20 || glb.length > MAX_GLB || glb.toString('ascii', 0, 4) !== 'glTF') throw err(400, 'glb must be a binary glTF under 40 MB')
    const size = Array.isArray(body.size) && body.size.length === 3 && body.size.every((n) => typeof n === 'number' && n > 0 && n < 50)
      ? (body.size.map((n: number) => Math.round(n * 1000) / 1000) as [number, number, number]) : [1, 1, 1] as [number, number, number]
    if (body.source !== undefined && JSON.stringify(body.source).length > 4_000_000) throw err(413, 'Object source is too large')
    const id = typeof body.id === 'string' && ID_RE.test(body.id) ? body.id : newObjectId()
    const old = this.objs.get(id)
    const dir = path.join(col.dir, slug(type), id)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'model.glb'), glb)
    writeJson(path.join(dir, 'source.json'), body.source ?? null)
    const m = typeof body.thumb === 'string' ? /^data:image\/(png|jpeg);base64,(.+)$/.exec(body.thumb) : null
    if (m) {
      for (const f of ['thumb.png', 'thumb.jpg']) fs.rmSync(path.join(dir, f), { force: true })
      fs.writeFileSync(path.join(dir, m[1] === 'png' ? 'thumb.png' : 'thumb.jpg'), Buffer.from(m[2], 'base64'))
    } else if (old && old.dir !== dir) {
      for (const f of ['thumb.png', 'thumb.jpg']) if (fs.existsSync(path.join(old.dir, f))) fs.copyFileSync(path.join(old.dir, f), path.join(dir, f))
    }
    const now = new Date().toISOString()
    writeJson(path.join(dir, 'object.json'), {
      schemaVersion: OBJECT_SCHEMA, id, name: typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 60) : 'My object',
      type, spaces, size,
      slots: Array.isArray(body.slots) ? body.slots.filter((x): x is string => typeof x === 'string' && /^[\w .-]{1,40}$/.test(x)).slice(0, 40) : [],
      createdAt: old?.meta.createdAt ?? now, updatedAt: now,
    }, 1)
    // Moved to another type or collection: remove the old folder only after the new one is complete.
    if (old && old.dir !== dir) this.removeDir(old.dir)
    this.copyTextures(col.dir, body.source)
    const meta = this.readObject(manifest, dir, id)
    this.objs.set(id, { meta, dir })
    return meta
  }
  /** Copies the textures the object's materials use into the collection, so the collection stands alone. */
  private copyTextures(colDir: string, source: any) {
    const ids = new Set<string>()
    for (const st of Object.values<any>(source?.materials ?? {})) if (typeof st?.texture === 'string') ids.add(st.texture)
    if (!ids.size) return
    const td = path.join(colDir, TEXTURES_DIR)
    const file = path.join(td, 'textures.json')
    let list: any[] = []
    try { const j = readJson(file); if (Array.isArray(j)) list = j } catch { /* new */ }
    let changed = false
    for (const id of ids) {
      const t = this.materials.get(id)
      if (!t) continue
      fs.mkdirSync(td, { recursive: true })
      const maps: Record<string, string> = {}
      for (const [k, url] of Object.entries(t.maps)) {
        if (!url) continue
        const name = path.basename(url)
        fs.copyFileSync(this.materials.fileFromUrl(url), path.join(td, name))
        maps[k] = name
      }
      list = [...list.filter((x) => x?.id !== id), { ...t, maps }]
      changed = true
    }
    if (changed) writeJson(file, list, 1)
  }
  private removeDir(dir: string) {
    fs.rmSync(dir, { recursive: true, force: true })
    const parent = path.dirname(dir)
    try { if (!fs.readdirSync(parent).length) fs.rmdirSync(parent) } catch { /* parent is gone or not empty */ }
  }
  remove(id: string) {
    const { meta } = this.get(id)
    this.editable(meta.collection)
    this.removeDir(this.objs.get(id)!.dir)
    this.objs.delete(id)
    return meta
  }
  // ---------- collections ----------
  create(body: { name?: unknown; description?: unknown; author?: unknown; types?: unknown; spaces?: unknown }) {
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : ''
    if (!name) throw err(400, 'Collection name is required')
    let id = slug(name)
    if (!COLLECTION_ID_RE.test(id)) id = `collection-${id}`.slice(0, 41)
    const base = id
    for (let i = 2; this.cols.has(id) || fs.existsSync(path.join(this.dir, id)); i++) id = `${base.slice(0, 36)}-${i}`
    const manifest = parseManifest({ schemaVersion: COLLECTION_SCHEMA, id, name, description: body.description, author: body.author, types: body.types, spaces: body.spaces })
    fs.mkdirSync(path.join(this.dir, id))
    writeJson(path.join(this.dir, id, 'collection.json'), manifest, 2)
    this.rescan()
    return this.cols.get(id)!.manifest
  }
  /** Collections are never deleted for good: the folder moves to collections/.trash. */
  removeCollection(id: string) {
    const c = this.cols.get(id)
    if (!c) throw err(404, 'Collection not found')
    const trash = path.join(this.dir, '.trash')
    fs.mkdirSync(trash, { recursive: true })
    fs.renameSync(c.dir, path.join(trash, `${id}-${Date.now()}`))
    this.rescan()
    return c.manifest
  }
  /** The default collection every install has. Created on first start when there are no collections. */
  ensureDefault() {
    if (this.cols.size) return
    fs.mkdirSync(path.join(this.dir, 'basic-objects'), { recursive: true })
    writeJson(path.join(this.dir, 'basic-objects', 'collection.json'), parseManifest({ schemaVersion: COLLECTION_SCHEMA, id: 'basic-objects', name: 'Basic Object Collection' }), 2)
    this.rescan()
  }
  // ---------- export / import ----------
  exportZip(id: string) {
    const c = this.cols.get(id)
    if (!c) throw err(404, 'Collection not found')
    const files: Record<string, Uint8Array> = {}
    const walk = (dir: string, rel: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith('.') || e.name.endsWith('.tmp')) continue
        if (e.isDirectory()) walk(path.join(dir, e.name), `${rel}/${e.name}`)
        else if (e.isFile()) files[`${rel}/${e.name}`] = fs.readFileSync(path.join(dir, e.name))
      }
    }
    walk(c.dir, id)
    return Buffer.from(zipSync(files, { level: 1 }))
  }
  /** conflict: what to do when a collection with the same id exists. */
  importZip(buf: Buffer, conflict: 'ask' | 'replace' | 'copy' = 'ask') {
    let total = 0, count = 0
    let entries: Record<string, Uint8Array>
    try {
      entries = unzipSync(new Uint8Array(buf), {
        filter: (f) => {
          total += f.originalSize
          if (++count > MAX_ZIP_FILES || total > MAX_ZIP_BYTES) throw err(413, 'Collection zip is too large')
          return !f.name.endsWith('/')
        },
      })
    } catch (e: any) {
      throw e?.status ? e : err(400, 'Not a valid collection zip')
    }
    const files = new Map<string, Uint8Array>()
    for (const [raw, data] of Object.entries(entries)) {
      const name = raw.replace(/\\/g, '/')
      const parts = name.split('/')
      if (name.startsWith('/') || /^[a-zA-Z]:/.test(name) || parts.includes('..')) throw err(400, `Unsafe path in zip: ${raw}`)
      if (parts.some((p) => p.startsWith('.') || p === '__MACOSX')) continue
      files.set(name, data)
    }
    const rootManifest = [...files.keys()].find((k) => k === 'collection.json' || /^[^/]+\/collection\.json$/.test(k))
    if (!rootManifest) throw err(400, 'No collection.json at the top of the zip')
    const prefix = rootManifest.slice(0, rootManifest.length - 'collection.json'.length)
    let manifest: CollectionManifest
    try { manifest = parseManifest(JSON.parse(Buffer.from(files.get(rootManifest)!).toString('utf8'))) } catch (e: any) { throw err(400, e.message) }
    const exists = this.cols.has(manifest.id) || fs.existsSync(path.join(this.dir, manifest.id))
    let replacing = false
    if (exists) {
      if (conflict === 'ask') throw Object.assign(err(409, `A collection with id "${manifest.id}" already exists`), { code: 'collection_exists', id: manifest.id })
      if (conflict === 'replace') replacing = true
      else {
        const base = manifest.id.slice(0, 36)
        let id = manifest.id
        for (let i = 2; this.cols.has(id) || fs.existsSync(path.join(this.dir, id)); i++) id = `${base}-${i}`
        manifest = { ...manifest, id, name: `${manifest.name} (copy)`.slice(0, 60) }
      }
    }
    const tmp = path.join(this.dir, `.import-${crypto.randomUUID().slice(0, 8)}`)
    try {
      for (const [name, data] of files) {
        if (!name.startsWith(prefix)) continue
        const rel = name.slice(prefix.length)
        if (rel === 'collection.json') continue
        const dest = path.join(tmp, rel)
        if (!dest.startsWith(tmp + path.sep)) throw err(400, `Unsafe path in zip: ${name}`)
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        fs.writeFileSync(dest, data)
      }
      fs.mkdirSync(tmp, { recursive: true })
      writeJson(path.join(tmp, 'collection.json'), manifest, 2)
      // Objects whose id is taken by another collection get a new id, so nothing is overwritten.
      const taken = new Set([...this.objs.values()].filter((o) => !(replacing && o.meta.collection === manifest.id)).map((o) => o.meta.id))
      for (const type of subdirs(tmp)) for (const id of subdirs(path.join(tmp, type))) {
        if (!taken.has(id)) continue
        const nid = newObjectId()
        const od = path.join(tmp, type, id)
        try {
          const o = readJson(path.join(od, 'object.json'))
          writeJson(path.join(od, 'object.json'), { ...o, id: nid }, 1)
        } catch { /* a broken object is reported by the scan below */ }
        fs.renameSync(od, path.join(tmp, type, nid))
      }
      const final = path.join(this.dir, manifest.id)
      if (replacing) {
        const trash = path.join(this.dir, '.trash')
        fs.mkdirSync(trash, { recursive: true })
        fs.renameSync(final, path.join(trash, `${manifest.id}-${Date.now()}`))
      }
      fs.renameSync(tmp, final)
    } catch (e) {
      fs.rmSync(tmp, { recursive: true, force: true })
      throw e
    }
    this.rescan()
    return { collection: this.collections().find((c) => c.id === manifest.id)!, warnings: this.warnings.filter((w) => w.startsWith(`${manifest.id}`)) }
  }
}
