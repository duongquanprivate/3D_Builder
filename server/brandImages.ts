/**
 * Brand photos for the illustration library (Molteni&C): find a product on the brand's own website
 * and import its photos as the reference image for an object. Only the brand's hosts are contacted,
 * and only for URLs the user picks; nothing is crawled in bulk.
 */
const err = (status: number, message: string) => Object.assign(new Error(message), { status })
const UA = { 'User-Agent': '3D-Builder-local/1.0 (authorised distributor tool)', Accept: 'text/html,application/xml,image/*' }
const PAGE_HOSTS = new Set(['www.molteni.it', 'molteni.it', ...String(process.env.BRAND_PAGE_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean)])
/** Where brand images may be downloaded from. */
const IMAGE_PREFIXES = ['https://res.cloudinary.com/molteni/', 'https://www.molteni.it/', ...String(process.env.BRAND_IMAGE_PREFIXES ?? '').split(',').map((h) => h.trim()).filter(Boolean)]
const SITEMAP = 'https://www.molteni.it/sitemap-xml/en-ap/products.xml'
const MAX_BYTES = 8 * 1024 * 1024
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

export function pageUrl(raw: unknown): URL {
  let u: URL
  try { u = new URL(String(raw)) } catch { throw err(400, 'That is not a valid link') }
  if (u.protocol !== 'https:' || !PAGE_HOSTS.has(u.hostname)) throw err(400, 'Only molteni.it product pages can be used')
  return u
}
const clean = (s: string) => s.replace(/\\u0026/g, '&').replace(/\\\//g, '/').replace(/&amp;/g, '&')
const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const prettify = (slug: string) => slug.replace(/[-_]+/g, ' ').replace(/\b(d)(\d{3,4})\b/gi, (_m, d: string, n: string) => `${d.toUpperCase()}.${n.length === 4 ? `${n.slice(0, 3)}.${n[3]}` : n}`).replace(/\b\w/g, (c) => c.toUpperCase())

let sitemap: { at: number; slugs: string[] } | null = null
/** Products of the brand site (from its public sitemap), filtered by the words typed. */
export async function searchProducts(q: string) {
  if (!sitemap || Date.now() - sitemap.at > 12 * 3600_000) {
    const r = await fetch(SITEMAP, { headers: UA, signal: AbortSignal.timeout(30000) })
    if (!r.ok) throw err(502, `Molteni site did not answer (${r.status})`)
    const slugs = [...(await r.text()).matchAll(/<loc>(https:\/\/www\.molteni\.it\/en\/ap\/product\/([^<]+))<\/loc>/g)].map((m) => m[2]).filter((s) => !/test/i.test(s))
    sitemap = { at: Date.now(), slugs }
  }
  const words = q.toLowerCase().split(/[\s,]+/).map(alnum).filter(Boolean)
  const hits = sitemap.slugs.filter((s) => words.every((w) => alnum(s).includes(w)))
  return hits.slice(0, 30).map((slug) => ({ slug, name: prettify(slug), url: `https://www.molteni.it/en/ap/product/${slug}` }))
}

const GENERIC = new Set(['armchair', 'armchairs', 'sofa', 'sofas', 'table', 'tables', 'chair', 'chairs', 'outdoor', 'indoor', 'bed', 'beds', 'bookcase', 'bookcases', 'bookshelf', 'bookshelves', 'coffee', 'coffeetable', 'side', 'dining', 'low', 'high', 'the', 'and', 'with', 'rug', 'rugs', 'stool', 'stools', 'wall', 'walls', 'unit', 'units', 'sideboard', 'sideboards', 'single', 'system', 'systems', 'kitchen', 'kitchens', 'night', 'outdoor', 'parasol', 'pouf', 'bench', 'desk', 'up'])
export interface BrandCandidate { url: string; thumb: string; name: string; kind: 'photo' | 'drawing' | 'other'; match: boolean }
/** The product photos on one product page, best first. */
/** `prefer`: words of the wanted kind ("Armchairs", "Beds"); photos named with them rank first. */
export async function previewPage(raw: unknown, prefer: unknown = []) {
  const want = (Array.isArray(prefer) ? prefer : []).map((w) => alnum(String(w))).filter((w) => w.length >= 3).slice(0, 8)
  const u = pageUrl(raw)
  const r = await fetch(u, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(40000) })
  if (!r.ok) throw err(502, `Could not open the page (${r.status})`)
  const html = clean(await r.text())
  const title = (/<title>([^<]*)<\/title>/i.exec(html)?.[1] ?? '').replace(/^Molteni&amp;C\s*\|\s*/i, '').replace(/^Molteni&C\s*\|\s*/i, '').trim()
  const slug = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() ?? '')
  const parts = slug.split(/[-_]+/).map(alnum).filter((t) => t.length >= 3 && !GENERIC.has(t))
  const tokens = [...new Set([parts.join(''), ...parts].filter((t) => t.length >= 3))]
  const urls = [...new Set(html.match(/https:\/\/res\.cloudinary\.com\/molteni\/image\/upload\/[^"'\\\s<>)]+?\.(?:jpe?g|png|webp)/gi) ?? [])]
  const all: (BrandCandidate & { score: number })[] = urls.map((url, i) => {
    const name = decodeURIComponent(url.split('/').pop() ?? '')
    const flat = alnum(name)
    // Longer (more specific) product words count more: "greenpoint" beats "green".
    const hit = tokens.filter((t) => flat.includes(t)).reduce((n, t) => n + t.length, 0)
    const match = hit > 0
    const kind = /_PH_/i.test(name) ? 'photo' : /_TD_/i.test(name) ? 'drawing' : 'other'
    const kindHit = want.some((w) => flat.includes(w))
    const score = (match ? 100 + hit * 5 : 0) + (kindHit ? 40 : 0) + (kind === 'photo' ? 20 : kind === 'other' ? 5 : 0) + (/cover/i.test(name) ? 4 : 0) + (/indoor/i.test(name) ? 2 : 0) - i / 1000
    return { url, thumb: sized(url, 360), name, kind, match, score }
  })
  const matched = all.filter((c) => c.match)
  const pool = matched.length ? matched : all.slice(0, 24)
  const candidates = pool.sort((a, b) => b.score - a.score).slice(0, 40).map(({ score: _s, ...c }) => c)
  return { title: title || prettify(slug), product: prettify(slug), pageUrl: u.toString(), matched: matched.length > 0, candidates }
}
/** Cloudinary resize: long edge at most `w` px, sent as JPEG. */
function sized(url: string, w: number) {
  return url.replace('/image/upload/', `/image/upload/c_limit,w_${w},f_jpg,q_auto:good/`)
}
export async function downloadBrandImage(raw: unknown): Promise<{ buf: Buffer; mime: string; url: string }> {
  const url = String(raw ?? '')
  if (!IMAGE_PREFIXES.some((p) => url.startsWith(p))) throw err(400, 'Images can only come from the brand website')
  // Do not let a redirect leave the brand's hosts.
  const r = await fetch(sized(url, 1800), { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(40000) })
  if (!r.ok) throw err(502, `Download failed (${r.status})`)
  const final = r.url
  if (!IMAGE_PREFIXES.some((p) => final.startsWith(p))) throw err(400, 'The image moved to another site')
  const mime = (r.headers.get('content-type') ?? '').split(';')[0].trim()
  if (!TYPES.has(mime)) throw err(400, `Not an image (${mime || 'unknown type'})`)
  const buf = Buffer.from(await r.arrayBuffer())
  if (buf.length > MAX_BYTES) throw err(413, 'Image is too large')
  return { buf, mime, url }
}
