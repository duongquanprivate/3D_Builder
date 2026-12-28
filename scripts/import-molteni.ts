/**
 * Bulk import of Molteni&C reference photos into the illustration library.
 *
 *   npm run import:molteni -- library/molteni-map.csv [--replace] [--server http://127.0.0.1:8787]
 *
 * The CSV has one product per line:  key,product page link[,photo number]
 *   armchair,https://www.molteni.it/en/ap/product/d1542
 *   custom:obj_398ddb4f6ba4,https://www.molteni.it/en/ap/product/d1542,2
 * "key" is the library product (sofa, armchair, door:rim_moon...) or custom:<object id> for your own objects
 * (the id is the file name in library/objects). The photo number picks another photo from the page (default 1).
 * --replace deletes the Wikimedia stock photos of each product after its brand photo is in.
 * The app's server must be running (npm run dev).
 */
import fs from 'node:fs'

const args = process.argv.slice(2)
const serverAt = args.indexOf('--server')
const file = args.find((a, i) => !a.startsWith('--') && (serverAt < 0 || i !== serverAt + 1))
const replace = args.includes('--replace')
const server = (serverAt >= 0 ? args[serverAt + 1] : 'http://127.0.0.1:8787').replace(/\/$/, '')
if (!file || !fs.existsSync(file)) {
  console.error('Usage: npm run import:molteni -- <map.csv> [--replace] [--server http://127.0.0.1:8787]')
  process.exit(1)
}
const post = async (path: string, body: unknown) => {
  const r = await fetch(server + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j: any = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`)
  return j
}
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
/** Words Molteni uses in photo names for each kind, so a page with several products gives the right one. */
const PREFER: Record<string, string[]> = {
  sofa: ['Sofas'], armchair: ['Armchairs'], chair: ['Chairs'], stool: ['Stools'], dining_table: ['Tables'], coffee_table: ['Small-Tables'],
  side_table: ['Small-Tables'], bed: ['Beds'], wardrobe: ['Wardrobe'], cabinet: ['Single-Units', 'Sideboard', 'Drawer'], bookshelf: ['Bookcase', 'Single-Units', 'Wall-Units'],
  tv_stand: ['Wall-Units', 'Single-Units'], rug: ['Rugs'], kitchen_counter: ['Kitchens'], kitchen_cabinet: ['Kitchens'], desk: ['Desks'], mirror: ['Mirrors'],
}
type Row = { key: string; url: string; nth: number }
const rows: Row[] = lines.map((l) => l.split(',').map((x) => x.trim())).filter(([k, u]) => k && k !== 'key' && u?.startsWith('https://')).map(([key, url, n]) => ({ key, url, nth: Number(n) || 1 }))
const byKey = new Map<string, Row[]>()
for (const r of rows) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r])
const pages = new Map<string, any>() // per key, since the preferred kind differs
let ok = 0, failed = 0
for (const [key, list] of byKey) {
  pages.clear()
  let done = 0
  // The photos are added last to first, so the first line of a product ends up as its default.
  for (const row of [...list].reverse()) {
    try {
      if (!pages.has(row.url)) { pages.set(row.url, await post('/api/illustrations/brand/preview', { url: row.url, prefer: PREFER[key] ?? PREFER[key.split(':')[0]] ?? [] })); await new Promise((r) => setTimeout(r, 1500)) }
      const pv = pages.get(row.url)
      const photos = pv.candidates.filter((c: any) => c.kind !== 'drawing')
      const pick = photos[Math.min(photos.length, row.nth) - 1]
      if (!pick) throw new Error('no photo found on the page')
      await post('/api/illustrations/brand/import', { key, imageUrl: pick.url, product: pv.product, pageUrl: pv.pageUrl })
      console.log(`ok   ${key}  <-  ${pv.product}  (${pick.name})`)
      ok++; done++
    } catch (e: any) {
      console.log(`FAIL ${key}  ${row.url}  ${e.message}`)
      failed++
    }
  }
  // Old stock photos go only when at least one brand photo is in.
  if (replace && done) await post('/api/illustrations/remove-stock', { key }).catch((e) => console.log(`FAIL ${key}  removing old photos: ${e.message}`))
}
console.log(`${ok} imported, ${failed} failed`)
