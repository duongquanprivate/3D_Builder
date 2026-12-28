/**
 * Creates the Toyota Soc Trang objects through the app's own save path (same GLB, thumbnail and source as Model mode).
 * Needs `npm run dev` running and a browser with WebGL. Open http://localhost:5173/scripts/toyota-models/seed.html
 * (or run it headless, see docs). Safe to repeat: objects that already exist (same collection and name) are skipped.
 */
import { AUTOMOBILE_SPACES, AUTOMOBILE_TYPES, LANDSCAPE_SPACES, LANDSCAPE_TYPES } from '../../shared/collections'
import { useObjects } from '../../src/objects'
import { saveModel, useStudio } from '../../src/modelStudio'
import { AUTOMOBILE_OBJECTS, BASIC_OBJECTS, LANDSCAPE_OBJECTS, type ObjectDef } from './defs'

const out = document.getElementById('out')!
const log = (s: string) => { out.textContent += `\n${s}` }
const AUTOMOBILE_ID = 'automobile-model'
const LANDSCAPE_ID = 'landscape'

async function run() {
  await useObjects.getState().load()
  const { useCollections } = await import('../../src/objects')
  const ensure = async (id: string, body: Record<string, unknown>) => {
    if (useCollections.getState().list.some((c) => c.id === id)) return
    const r = await fetch('/api/collections', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!r.ok) throw new Error(`create collection ${id}: ${(await r.json().catch(() => ({}))).error ?? r.status}`)
    log(`collection ${id} created`)
    await useObjects.getState().load()
  }
  await ensure(AUTOMOBILE_ID, { name: 'Automobile Model', description: 'Car showroom and service center objects (Toyota Soc Trang layout).', types: AUTOMOBILE_TYPES, spaces: AUTOMOBILE_SPACES })
  await ensure(LANDSCAPE_ID, { name: 'Landscape', description: 'Trees, street furniture, site lighting, signs, fences and gates.', types: LANDSCAPE_TYPES, spaces: LANDSCAPE_SPACES })
  const save = async (collection: string, d: ObjectDef) => {
    if (useObjects.getState().list.some((o) => o.collection === collection && o.name === d.name)) { log(`skip   ${collection}/${d.name}`); return }
    useStudio.setState({ doc: { name: d.name, collection, category: d.category, spaces: d.spaces, parts: d.parts, materials: d.materials }, selected: [], isolated: false })
    try { const m = await saveModel(); log(`ok     ${collection}/${d.name}  ${m.size.join(' x ')}`) } catch (e: any) { log(`FAIL   ${collection}/${d.name}: ${e.message}`) }
  }
  for (const d of AUTOMOBILE_OBJECTS) await save(AUTOMOBILE_ID, d)
  for (const d of LANDSCAPE_OBJECTS) await save(LANDSCAPE_ID, d)
  for (const d of BASIC_OBJECTS) await save('basic-objects', d)
  log('DONE')
}
run().catch((e) => log(`ERROR ${e.message}`))
