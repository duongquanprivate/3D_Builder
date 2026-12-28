/**
 * Shared material (texture) library, used by every project.
 *
 *   library/materials/index.json        entries: id, name, category, base material, tile size, map URLs
 *   library/materials/<id>_<map>.jpg    color (sRGB), normal (OpenGL) and roughness maps, 1K
 *
 * Stock textures come from Poly Haven (CC0), seeded from server/material-seed.json on first start.
 * The user can import more from Poly Haven or upload a photo of a surface (color map only).
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { MaterialType } from '../shared/schema'
import { TEXTURE_CATEGORIES, type PolyHavenHit, type TextureAsset, type TextureCategory } from '../shared/library'

export const MATERIALS_URL = '/library/materials/'
export { TEXTURE_CATEGORIES }
const FILE_RE = /^[\w-]{1,100}\.(jpg|png|webp)$/
const PH_ID = /^[a-z0-9_]{2,80}$/
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
const MAX_BYTES = 12 * 1024 * 1024
const UA = { 'User-Agent': '3D-Builder-local/1.0 (personal interior design tool)' }
const err = (status: number, message: string) => Object.assign(new Error(message), { status })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const BASE_OF: Record<string, MaterialType> = { wood: 'wood', stone: 'glossy', tile: 'glossy', concrete: 'matte', fabric: 'fabric', leather: 'fabric', metal: 'metal', brick: 'matte', other: 'matte' }

/** Poly Haven category -> ours. */
function categoryOf(cats: string[]): TextureCategory {
  const has = (c: string) => cats.includes(c)
  if (has('leather')) return 'leather'
  if (has('fabric') || has('woven')) return 'fabric'
  if (has('wood')) return 'wood'
  if (has('metal')) return 'metal'
  if (has('brick')) return 'brick'
  if (has('tiles')) return 'tile'
  if (has('rock') || has('sandstone') || has('cobblestone')) return 'stone'
  if (has('concrete') || has('plaster') || has('plaster-concrete')) return 'concrete'
  return 'other'
}

export class MaterialLibrary {
  private entries: TextureAsset[]
  private phList: { at: number; data: Record<string, any> } | null = null
  constructor(public dir: string) {
    fs.mkdirSync(dir, { recursive: true })
    try {
      this.entries = JSON.parse(fs.readFileSync(this.indexFile, 'utf8'))
    } catch {
      this.entries = []
    }
  }
  private get indexFile() { return path.join(this.dir, 'index.json') }
  private save() {
    const tmp = this.indexFile + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(this.entries, null, 1))
    fs.renameSync(tmp, this.indexFile)
  }
  list() { return this.entries }
  get(id: string) { return this.entries.find((e) => e.id === id) }
  fileFromUrl(url: string) {
    if (typeof url !== 'string' || !url.startsWith(MATERIALS_URL)) throw err(400, 'Not a material image')
    const name = url.slice(MATERIALS_URL.length)
    if (!FILE_RE.test(name)) throw err(400, 'Bad file name')
    const file = path.join(this.dir, name)
    if (!fs.existsSync(file)) throw err(404, `Texture not found: ${url}`)
    return file
  }
  private write(name: string, buf: Buffer) {
    fs.writeFileSync(path.join(this.dir, name), buf)
    return MATERIALS_URL + name
  }

  // ---------- Poly Haven ----------
  private async phAssets() {
    if (this.phList && Date.now() - this.phList.at < 3600_000) return this.phList.data
    const r = await fetch('https://api.polyhaven.com/assets?t=textures', { headers: UA, signal: AbortSignal.timeout(20000) })
    if (!r.ok) throw err(502, `Poly Haven: ${r.statusText}`)
    this.phList = { at: Date.now(), data: await r.json() as Record<string, any> }
    return this.phList.data
  }
  /** Textures on Poly Haven matching the words (name, tags, categories), interior ones first. */
  async search(q: string, category = ''): Promise<PolyHavenHit[]> {
    const data = await this.phAssets()
    const words = String(q ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6)
    const hits: (PolyHavenHit & { score: number })[] = []
    for (const [id, a] of Object.entries(data)) {
      const cats: string[] = a.categories ?? []
      if (category && categoryOf(cats) !== category) continue
      const hay = `${id} ${a.name} ${(a.tags ?? []).join(' ')} ${cats.join(' ')}`.toLowerCase()
      if (words.some((w) => !hay.includes(w))) continue
      const score = (cats.includes('indoor') ? 2 : 0) + (cats.includes('outdoor') ? -1 : 0) + (a.download_count ?? 0) / 1e6
      hits.push({ id, name: a.name, categories: cats, size: Math.round(a.dimensions?.[0] ?? 1000) / 1000, thumb: `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=256&height=256`, score })
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, 60).map(({ score: _s, ...h }) => h)
  }
  /** Downloads a Poly Haven texture (1K color, normal and roughness maps) into the library. */
  async importPolyHaven(phId: string, opts: { category?: TextureCategory; base?: MaterialType; name?: string; size?: number; authors?: string } = {}) {
    if (!PH_ID.test(phId)) throw err(400, 'Invalid Poly Haven id')
    const id = `ph_${phId}`
    const existing = this.get(id)
    if (existing) return existing
    const files: any = await (await fetch(`https://api.polyhaven.com/files/${phId}`, { headers: UA, signal: AbortSignal.timeout(20000) })).json()
    const url = (k: string) => files?.[k]?.['1k']?.jpg?.url as string | undefined
    if (!url('Diffuse')) throw err(404, 'That texture has no color map')
    let meta: any = null
    if (!opts.name || !opts.size) meta = (await this.phAssets())[phId]
    const cats: string[] = meta?.categories ?? []
    const category = opts.category ?? categoryOf(cats)
    const maps: TextureAsset['maps'] = { color: '' }
    for (const [k, key, name] of [['Diffuse', 'color', 'color'], ['nor_gl', 'normal', 'normal'], ['Rough', 'rough', 'rough']] as const) {
      const u = url(k)
      if (!u) continue
      const img = await download(u)
      ;(maps as any)[key] = this.write(`${id}_${name}.jpg`, img.buf)
    }
    const entry: TextureAsset = {
      id, name: (opts.name ?? meta?.name ?? phId).slice(0, 80), category, base: opts.base ?? BASE_OF[category],
      size: Math.max(0.05, Math.min(20, opts.size ?? Math.round(meta?.dimensions?.[0] ?? 1000) / 1000)),
      maps, provider: 'polyhaven', creator: opts.authors ?? (meta ? Object.keys(meta.authors ?? {}).join(', ') : undefined),
      license: 'CC0', sourceUrl: `https://polyhaven.com/a/${phId}`, createdAt: new Date().toISOString(),
    }
    this.entries.push(entry)
    this.save()
    return entry
  }
  /**
   * Registers a texture that arrived inside an object collection (maps are bare file names in `srcDir`).
   * Does nothing when the id is already known. Returns true when it was added.
   */
  adopt(raw: any, srcDir: string) {
    const id = raw?.id
    if (typeof id !== 'string' || !/^[\w-]{1,60}$/.test(id) || this.get(id)) return false
    const maps: TextureAsset['maps'] = { color: '' }
    for (const k of ['color', 'normal', 'rough'] as const) {
      const name = typeof raw.maps?.[k] === 'string' ? path.basename(raw.maps[k]) : ''
      if (!FILE_RE.test(name)) continue
      const src = path.join(srcDir, name)
      if (!fs.existsSync(src)) continue
      fs.copyFileSync(src, path.join(this.dir, name))
      ;(maps as any)[k] = MATERIALS_URL + name
    }
    if (!maps.color) return false
    const category = (TEXTURE_CATEGORIES as readonly string[]).includes(raw.category) ? (raw.category as TextureCategory) : 'other'
    this.entries.push({
      id, name: String(raw.name ?? id).slice(0, 80), category, base: BASE_OF[category],
      size: Math.max(0.05, Math.min(20, Number(raw.size) || 1)), maps,
      ...(Number.isFinite(raw.aspect) && raw.aspect > 0.2 && raw.aspect < 5 ? { aspect: raw.aspect } : {}),
      provider: raw.provider === 'upload' ? 'upload' : 'polyhaven',
      creator: typeof raw.creator === 'string' ? raw.creator.slice(0, 120) : undefined,
      license: typeof raw.license === 'string' ? raw.license.slice(0, 60) : undefined,
      sourceUrl: typeof raw.sourceUrl === 'string' ? raw.sourceUrl.slice(0, 200) : undefined,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    })
    this.save()
    return true
  }
  /** A photo of a surface as a texture (color map only). */
  upload(buf: Buffer, mime: string, meta: { name: string; category: TextureCategory; size: number; aspect?: number }) {
    const ext = TYPES[mime]
    if (!ext) throw err(400, 'Texture must be JPG, PNG or WEBP')
    if (buf.length > MAX_BYTES) throw err(413, 'Image is too large (12 MB max)')
    const id = `up_${crypto.randomUUID().slice(0, 12)}`
    const category = (TEXTURE_CATEGORIES as readonly string[]).includes(meta.category) ? meta.category : 'other'
    const entry: TextureAsset = {
      id, name: meta.name.slice(0, 80) || 'My texture', category, base: BASE_OF[category],
      size: Math.max(0.05, Math.min(20, Number(meta.size) || 1)), maps: { color: this.write(`${id}_color.${ext}`, buf) },
      ...(Number.isFinite(meta.aspect) && meta.aspect! > 0 && Math.abs(meta.aspect! - 1) > 0.01 ? { aspect: Math.round(Math.min(5, Math.max(0.2, meta.aspect!)) * 1000) / 1000 } : {}),
      provider: 'upload', createdAt: new Date().toISOString(),
    }
    this.entries.push(entry)
    this.save()
    return entry
  }
  update(id: string, patch: { name?: string; size?: number; category?: string }) {
    const e = this.get(id)
    if (!e) throw err(404, 'Not found')
    if (typeof patch.name === 'string' && patch.name.trim()) e.name = patch.name.trim().slice(0, 80)
    if (typeof patch.size === 'number' && Number.isFinite(patch.size)) e.size = Math.max(0.05, Math.min(20, patch.size))
    if (typeof patch.category === 'string' && (TEXTURE_CATEGORIES as readonly string[]).includes(patch.category)) e.category = patch.category as TextureCategory
    this.save()
    return e
  }
  remove(id: string) {
    const e = this.get(id)
    if (!e) throw err(404, 'Not found')
    this.entries = this.entries.filter((x) => x !== e)
    this.save()
    for (const u of Object.values(e.maps)) { try { if (u) fs.unlinkSync(this.fileFromUrl(u)) } catch { /* gone */ } }
    return e
  }
  /** First start: downloads the curated stock textures in the background (skips ones present). */
  async seed(seedFile: string, log: (m: string) => void = console.log) {
    const marker = path.join(this.dir, '.seeded')
    if (fs.existsSync(marker) || !fs.existsSync(seedFile)) return
    const list: { id: string; category: TextureCategory; base: MaterialType; name: string; size: number; authors?: string }[] = JSON.parse(fs.readFileSync(seedFile, 'utf8'))
    let added = 0, failed = 0
    for (const s of list) {
      if (this.get(`ph_${s.id}`)) continue
      try {
        await this.importPolyHaven(s.id, { category: s.category, base: s.base, name: s.name, size: s.size, authors: s.authors })
        added++
      } catch (e: any) {
        failed++
        log(`materials: could not fetch ${s.id} (${e?.message})`)
      }
      await sleep(400)
    }
    // Keep the curated order (by category) regardless of download order.
    const rank = new Map(list.map((s, i) => [`ph_${s.id}`, i]))
    this.entries.sort((a, b) => (rank.get(a.id) ?? 1e6) - (rank.get(b.id) ?? 1e6))
    this.save()
    if (!failed) fs.writeFileSync(marker, new Date().toISOString())
    log(`materials: seeded ${added} textures${failed ? `, ${failed} failed (retried next start)` : ''}`)
  }
}

async function download(url: string): Promise<{ buf: Buffer; mime: string }> {
  if (!/^https:\/\/dl\.polyhaven\.org\//.test(url)) throw err(400, 'Textures can only come from Poly Haven')
  for (let i = 1; ; i++) {
    const r = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(60000) })
    if (r.status === 429 && i < 3) { await sleep(5000 * i); continue }
    if (!r.ok) throw err(502, `Download failed (${r.status})`)
    const buf = Buffer.from(await r.arrayBuffer())
    if (buf.length > MAX_BYTES) throw err(413, 'Texture is too large')
    return { buf, mime: 'image/jpeg' }
  }
}
