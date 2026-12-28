/**
 * Shared illustration library: product photos per catalog product, used by every project.
 *
 *   library/illustrations/index.json   entries (key, file, title, author, license, source)
 *   library/illustrations/<id>.<ext>   the images, served at /library/illustrations/<file>
 *
 * Stock entries come from Wikimedia Commons (openly licensed photos, with attribution kept),
 * seeded from server/illustration-seed.json; the user can search for or upload more per product.
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { LibraryIllustration } from '../shared/illustrations'

export const LIBRARY_URL = '/library/illustrations/'
const KEY_RE = /^[a-z_]{2,30}(:[a-z0-9_]{2,30})?$/
const FILE_RE = /^[\w-]{1,80}\.(jpg|png|webp)$/
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
const MAX_BYTES = 8 * 1024 * 1024
const err = (status: number, message: string) => Object.assign(new Error(message), { status })

export interface StockHit {
  /** Commons file title, passed back to import it. */
  id: string; title: string; creator?: string; license: string; licenseUrl?: string
  sourceUrl?: string; thumb: string; image: string; width?: number; height?: number
}

export class IllustrationLibrary {
  private entries: LibraryIllustration[]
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
  forKey(key: string) { return this.entries.filter((e) => e.key === key) }
  validKey(key: unknown): string {
    if (typeof key !== 'string' || !KEY_RE.test(key)) throw err(400, 'Invalid product key')
    return key
  }
  /** Absolute path of a library image from its served URL (never outside the folder). */
  fileFromUrl(url: string) {
    if (typeof url !== 'string' || !url.startsWith(LIBRARY_URL)) throw err(400, 'Not a library image')
    const name = url.slice(LIBRARY_URL.length)
    if (!FILE_RE.test(name)) throw err(400, 'Bad file name')
    const file = path.join(this.dir, name)
    if (!fs.existsSync(file)) throw err(404, `Image not found: ${url}`)
    return file
  }
  add(key: string, buf: Buffer, mime: string, meta: Omit<LibraryIllustration, 'id' | 'key' | 'url' | 'createdAt'>) {
    const ext = TYPES[mime]
    if (!ext) throw err(400, 'Image must be JPG, PNG or WEBP')
    if (buf.length > MAX_BYTES) throw err(413, 'Image is too large (8 MB max)')
    const id = `ill_${crypto.randomUUID().slice(0, 12)}`
    fs.writeFileSync(path.join(this.dir, `${id}.${ext}`), buf)
    const entry: LibraryIllustration = { id, key: this.validKey(key), url: `${LIBRARY_URL}${id}.${ext}`, createdAt: new Date().toISOString(), ...meta }
    this.entries.push(entry)
    this.save()
    return entry
  }
  remove(id: string) {
    const e = this.entries.find((x) => x.id === id)
    if (!e) throw err(404, 'Not found')
    this.entries = this.entries.filter((x) => x.id !== id)
    this.save()
    try { fs.unlinkSync(this.fileFromUrl(e.url)) } catch { /* already gone */ }
    return e
  }
  /** Moves an entry to the front of its product's list, which makes it the default for new objects. */
  /** Removes the Wikimedia stock photos of one product (keeps brand photos and uploads). */
  removeStock(key: string) {
    const gone = this.entries.filter((e) => e.key === key && e.provider === 'commons')
    this.entries = this.entries.filter((e) => !gone.includes(e))
    this.save()
    for (const e of gone) { try { fs.unlinkSync(this.fileFromUrl(e.url)) } catch { /* already gone */ } }
    return gone.length
  }
  makeDefault(id: string) {
    const e = this.entries.find((x) => x.id === id)
    if (!e) throw err(404, 'Not found')
    this.entries = [e, ...this.entries.filter((x) => x !== e)]
    this.save()
    return e
  }

  // ---------- Wikimedia Commons (openly licensed photos, attribution kept) ----------
  async search(q: string, page = 1): Promise<StockHit[]> {
    const query = String(q ?? '').trim().slice(0, 120)
    if (!query) throw err(400, 'Search text is required')
    const pg = Math.max(1, Math.min(20, page))
    const d = await commons({
      generator: 'search', gsrsearch: `filetype:bitmap ${query}`, gsrnamespace: '6', gsrlimit: '24', gsroffset: String((pg - 1) * 24),
      prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '480', iiextmetadatafilter: 'LicenseShortName|Artist|LicenseUrl',
    })
    const pages: any[] = Object.values(d.query?.pages ?? {}).sort((a: any, b: any) => (a.index ?? 0) - (b.index ?? 0))
    return pages.map((p) => toHit(p)).filter((h): h is StockHit => !!h)
  }
  /** Downloads a Commons photo into the library (looked up by file title, so the browser can't point us at any URL). */
  async importCommons(key: string, title: string) {
    if (!/^File:[^|#<>[\]{}]{1,240}\.(jpe?g|png|webp)$/i.test(title)) throw err(400, 'Invalid Commons file title')
    const existing = this.entries.find((e) => e.key === key && e.commonsTitle === title)
    if (existing) return existing
    const d = await commons({ titles: title, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1280', iiextmetadatafilter: 'LicenseShortName|Artist|LicenseUrl' })
    const hit = toHit(Object.values(d.query?.pages ?? {})[0], true)
    if (!hit) throw err(404, 'That file is not an openly licensed photo')
    const img = await download(hit.image)
    return this.add(key, img.buf, img.mime, {
      title: hit.title, creator: hit.creator, license: hit.license, licenseUrl: hit.licenseUrl, sourceUrl: hit.sourceUrl, provider: 'commons', commonsTitle: title,
    })
  }
  /**
   * Fills the library with the curated stock photos (3 per product) the first time the server runs.
   * Runs in the background; entries already present are skipped, and a marker file stops it from
   * re-adding photos the user deleted later.
   */
  async seed(seedFile: string, log: (msg: string) => void = console.log) {
    const marker = path.join(this.dir, '.seeded')
    if (fs.existsSync(marker) || !fs.existsSync(seedFile)) return
    const list: SeedEntry[] = JSON.parse(fs.readFileSync(seedFile, 'utf8'))
    let added = 0, failed = 0
    for (const s of list) {
      if (this.entries.some((e) => e.key === s.key && e.sourceUrl === s.sourceUrl)) continue
      try {
        const img = await download(s.image, 3)
        this.add(s.key, img.buf, img.mime, {
          title: s.title, creator: s.creator, license: s.license, licenseUrl: s.licenseUrl, sourceUrl: s.sourceUrl, provider: 'commons',
          commonsTitle: s.sourceUrl ? decodeURIComponent(s.sourceUrl.split('/wiki/')[1] ?? '').replace(/_/g, ' ') || undefined : undefined,
        })
        added++
      } catch (e: any) {
        failed++
        log(`illustrations: could not fetch ${s.key} (${e?.message})`)
      }
      await sleep(1200)
    }
    this.reorderLike(list)
    if (!failed) fs.writeFileSync(marker, new Date().toISOString())
    log(`illustrations: seeded ${added} stock photos${failed ? `, ${failed} failed (retried next start)` : ''}`)
  }
  /** Keeps each product's curated order (the first is its default), whatever order downloads finished in. */
  private reorderLike(list: SeedEntry[]) {
    const rank = new Map(list.map((s, i) => [`${s.key}|${s.sourceUrl}`, i]))
    const r = (e: LibraryIllustration) => rank.get(`${e.key}|${e.sourceUrl}`) ?? Infinity
    this.entries = this.entries.map((e, i) => ({ e, i })).sort((a, b) => (a.e.key === b.e.key ? r(a.e) - r(b.e) || a.i - b.i : a.i - b.i)).map((x) => x.e)
    this.save()
  }
}
interface SeedEntry { key: string; title: string; creator?: string; license?: string; licenseUrl?: string; sourceUrl?: string; image: string }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const UA = { 'User-Agent': '3D-Builder-local/1.0 (personal interior design tool)' }
const strip = (h: unknown) => String(h ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 100)
async function commons(params: Record<string, string>) {
  const r = await fetch('https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({ action: 'query', format: 'json', ...params }), { headers: UA, signal: AbortSignal.timeout(20000) })
  const t = await r.text()
  if (r.status === 429 || !t.startsWith('{')) throw err(429, 'Wikimedia Commons is busy. Try again in a minute.')
  return JSON.parse(t)
}
function toHit(pg: any, big = false): StockHit | null {
  const ii = pg?.imageinfo?.[0]
  const m = ii?.extmetadata ?? {}
  const license = strip(m.LicenseShortName?.value)
  if (!ii?.thumburl || !/jpeg|png|webp/.test(ii.mime ?? '') || !license || /fair use|non-free|copyrighted/i.test(license)) return null
  if (!big && (ii.width < 500 || ii.height < 350)) return null
  return {
    id: String(pg.title), title: String(pg.title).replace(/^File:/, '').replace(/\.\w+$/, '').replace(/_/g, ' ').slice(0, 120),
    creator: strip(m.Artist?.value) || undefined, license, licenseUrl: m.LicenseUrl?.value || undefined,
    sourceUrl: ii.descriptionurl, thumb: ii.thumburl, image: ii.thumburl, width: ii.width, height: ii.height,
  }
}
const IMAGE_HOSTS = /^https:\/\/(upload|thumb)\.wikimedia\.org\//
async function download(url: unknown, tries = 1): Promise<{ buf: Buffer; mime: string }> {
  if (typeof url !== 'string' || !IMAGE_HOSTS.test(url)) throw err(400, 'Images can only come from Wikimedia Commons')
  for (let i = 1; ; i++) {
    const r = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(30000) })
    if (r.status === 429 && i < tries) { await sleep(8000 * i); continue }
    if (!r.ok) throw err(502, `Download failed (${r.status})`)
    const mime = (r.headers.get('content-type') ?? '').split(';')[0].trim()
    if (!TYPES[mime]) throw err(400, `Not an image (${mime || 'unknown type'})`)
    if (Number(r.headers.get('content-length') ?? 0) > MAX_BYTES) throw err(413, 'Image is too large')
    const buf = Buffer.from(await r.arrayBuffer())
    if (buf.length > MAX_BYTES) throw err(413, 'Image is too large')
    return { buf, mime }
  }
}
