import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

/** A saved render in the media library. Files live in uploads/media; the index is media.json. */
export interface MediaItem {
  id: string
  kind: 'ai' | 'pathtrace' | 'viewport'
  createdAt: string
  url: string
  thumbUrl?: string
  width?: number
  height?: number
  title?: string
  favorite?: boolean
  /** Style prompt the user typed for an AI render. */
  prompt?: string
  quality?: string
  size?: string
  samples?: number
  viewName?: string
  /** Labels of the references sent with an AI render. */
  refs?: string[]
  camera?: { position: [number, number, number]; target: [number, number, number] }
}

const ID_RE = /^m_[a-f0-9]{16}$/
const DATA_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)
const vec3 = (v: unknown): [number, number, number] | undefined =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (v as [number, number, number]) : undefined

export class MediaLibrary {
  private dir: string
  private indexFile: string
  private items: MediaItem[]

  /** dir: folder holding the images and media.json; urlBase: where that folder is served (no trailing slash). */
  constructor(dir: string, private urlBase: string) {
    this.dir = dir
    fs.mkdirSync(this.dir, { recursive: true })
    this.indexFile = path.join(this.dir, 'media.json')
    try {
      const raw = JSON.parse(fs.readFileSync(this.indexFile, 'utf8'))
      // URLs are rebuilt from file names, so a copied or imported project points at its own files.
      const at = (u?: string) => (u ? `${this.urlBase}/${path.basename(u)}` : undefined)
      this.items = Array.isArray(raw) ? raw.map((i: MediaItem) => ({ ...i, url: at(i.url)!, ...(i.thumbUrl ? { thumbUrl: at(i.thumbUrl) } : {}) })) : []
    } catch {
      this.items = []
    }
  }

  private persist() {
    // Write to a temp file and rename, so a crash never leaves a half-written index.
    const tmp = `${this.indexFile}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(this.items, null, 1))
    fs.renameSync(tmp, this.indexFile)
  }

  private writeImage(name: string, dataUrl: string) {
    const m = DATA_RE.exec(dataUrl)
    if (!m) throw Object.assign(new Error('image must be a PNG, JPEG or WEBP data URL'), { status: 400 })
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1]
    const file = `${name}.${ext}`
    fs.writeFileSync(path.join(this.dir, file), Buffer.from(m[2], 'base64'))
    return `${this.urlBase}/${file}`
  }

  list() {
    return [...this.items].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  get(id: string) {
    return this.items.find((i) => i.id === id)
  }

  /** Saves an image with metadata. Untrusted metadata is validated field by field. */
  add(image: string, meta: Record<string, any> = {}, thumb?: string): MediaItem {
    const id = `m_${crypto.randomBytes(8).toString('hex')}`
    const kind = meta.kind === 'pathtrace' || meta.kind === 'viewport' ? meta.kind : 'ai'
    const item: MediaItem = {
      id,
      kind,
      createdAt: new Date().toISOString(),
      url: this.writeImage(id, image),
      ...(thumb ? { thumbUrl: this.writeImage(`${id}_thumb`, thumb) } : {}),
      ...(Number.isInteger(meta.width) ? { width: meta.width } : {}),
      ...(Number.isInteger(meta.height) ? { height: meta.height } : {}),
      ...(str(meta.title, 120) ? { title: str(meta.title, 120) } : {}),
      ...(str(meta.prompt, 1000) ? { prompt: str(meta.prompt, 1000) } : {}),
      ...(str(meta.quality, 20) ? { quality: str(meta.quality, 20) } : {}),
      ...(str(meta.size, 20) ? { size: str(meta.size, 20) } : {}),
      ...(Number.isInteger(meta.samples) ? { samples: meta.samples } : {}),
      ...(str(meta.viewName, 80) ? { viewName: str(meta.viewName, 80) } : {}),
      ...(Array.isArray(meta.refs) ? { refs: meta.refs.map((r: unknown) => str(r, 300)).filter(Boolean).slice(0, 12) as string[] } : {}),
      ...(vec3(meta.camera?.position) && vec3(meta.camera?.target)
        ? { camera: { position: vec3(meta.camera.position)!, target: vec3(meta.camera.target)! } }
        : {}),
    }
    this.items.push(item)
    this.persist()
    return item
  }

  update(id: string, patch: Record<string, any>) {
    const item = this.get(id)
    if (!item) return null
    if (typeof patch.favorite === 'boolean') item.favorite = patch.favorite
    if (patch.title !== undefined) {
      const t = str(patch.title, 120)
      if (t) item.title = t
      else delete item.title
    }
    if (typeof patch.thumb === 'string') item.thumbUrl = this.writeImage(`${id}_thumb`, patch.thumb)
    this.persist()
    return item
  }

  remove(id: string) {
    const item = this.get(id)
    if (!item) return false
    for (const u of [item.url, item.thumbUrl]) {
      if (!u) continue
      const file = path.join(this.dir, path.basename(u))
      if (file.startsWith(this.dir)) fs.rmSync(file, { force: true })
    }
    this.items = this.items.filter((i) => i.id !== id)
    this.persist()
    return true
  }

  static validId(id: string) {
    return ID_RE.test(id)
  }
}
