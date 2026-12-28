/**
 * One-time move of the old flat library (library/objects) into collections/basic-objects.
 *   npm run migrate:collections
 * Every object gets the type "Decor" and all spaces (edit object.json later to refine). Object ids are kept,
 * so scenes keep working. The old folder is renamed to library/objects.migrated, not deleted.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CollectionStore } from '../server/collections'
import { MaterialLibrary } from '../server/materials'
import { SPACES } from '../shared/collections'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const oldDir = path.join(root, 'library/objects')
if (!fs.existsSync(path.join(oldDir, 'index.json'))) {
  console.log('Nothing to migrate (library/objects/index.json not found).')
  process.exit(0)
}
const store = new CollectionStore(path.join(root, 'collections'), new MaterialLibrary(path.join(root, 'library/materials')))
store.ensureDefault()
const list: any[] = JSON.parse(fs.readFileSync(path.join(oldDir, 'index.json'), 'utf8'))
let moved = 0
for (const o of list) {
  try {
    const read = (ext: string) => path.join(oldDir, `${o.id}.${ext}`)
    const thumbExt = ['png', 'jpg'].find((e) => fs.existsSync(read(e)))
    store.put({
      id: o.id, collection: 'basic-objects', name: o.name, category: 'Decor', spaces: [...SPACES], size: o.size, slots: o.slots,
      source: JSON.parse(fs.readFileSync(read('json'), 'utf8')),
      glb: fs.readFileSync(read('glb')).toString('base64'),
      thumb: thumbExt ? `data:image/${thumbExt === 'png' ? 'png' : 'jpeg'};base64,${fs.readFileSync(read(thumbExt)).toString('base64')}` : undefined,
    })
    moved++
  } catch (e: any) {
    console.error(`Could not migrate ${o.id}: ${e.message}`)
  }
}
console.log(`Migrated ${moved} of ${list.length} objects into collections/basic-objects.`)
if (moved === list.length) {
  fs.renameSync(oldDir, `${oldDir}.migrated`)
  console.log('Old folder renamed to library/objects.migrated.')
}
