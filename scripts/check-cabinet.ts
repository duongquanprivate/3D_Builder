import assert from 'node:assert/strict'
import { cabinetBoards, cabinetErrors, cabinetParts, boardArea } from '../src/cabinet'
import { sanitizeCabinet, sanitizeScene, type Item } from '../shared/schema'

const config = sanitizeCabinet({ shelves: [[0.25, 0.75], [0.5]], thickness: .018, backThickness: .006 })
const size: [number, number, number] = [1, 2, .5]
const boards = cabinetBoards(size, config)
assert.equal(boards.length, 11)
assert.equal(boards.filter((b) => b.name.startsWith('Đợt')).length, 3)
assert.equal(boards.filter((b) => b.front).length, 2)
assert.ok(boards.every((b) => boardArea(b) > 0))
const shelf = boards.find((b) => b.name === 'Đợt 1.1')!
assert.ok(Math.abs(shelf.size[0] - .473) < 1e-9)
assert.ok(Math.abs(shelf.position[1] - .509) < 1e-9)
assert.equal(cabinetErrors(size, config).length, 0)
assert.ok(cabinetErrors(size, { ...config, shelves: [[.5, .5]] }).length)
assert.ok(cabinetErrors([.1, .1, .1], { ...config, thickness: .04, shelves: [[], []] }).length)
const item: Item = { id: 'cab', kind: 'cabinet', name: 'Test', position: [0, 0, 0], rotationY: 0, size, color: '#ffffff', material: 'matte', cabinet: { ...config, open: true } }
assert.equal(cabinetParts(item).length, boards.length - 2)
const reloaded = sanitizeScene({ items: [item] })
assert.deepEqual(reloaded.items[0].cabinet, item.cabinet)
assert.equal(cabinetBoards(reloaded.items[0].size, reloaded.items[0].cabinet!).length, boards.length)
const withInterior = sanitizeCabinet({ shelves: [[], []], doors: false, interiors: [{ type: 'drawer', bay: 0, position: .2, height: .18 }, { type: 'rod', bay: 1, position: .75, height: .18 }] })
const interiorBoards = cabinetBoards(size, withInterior)
assert.equal(interiorBoards.filter((b) => b.name.startsWith('Ngăn kéo')).length, 5)
assert.equal(cabinetErrors(size, withInterior).length, 0)
const interiorItem = { ...item, cabinet: withInterior }
assert.equal(cabinetParts(interiorItem).filter((p) => p.t === 'cyl').length, 1)
assert.deepEqual(sanitizeScene({ items: [interiorItem] }).items[0].cabinet, withInterior)
assert.ok(cabinetErrors(size, { ...withInterior, shelves: [[.2], []] }).length)
assert.ok(cabinetErrors(size, { ...withInterior, interiors: [...withInterior.interiors, { type: 'drawer', bay: 0, position: .2, height: .18 }] }).length)
assert.equal(sanitizeCabinet({ shelves: [[]], interiors: [{ type: 'rod', bay: 7 }, { type: 'unknown', bay: 0 }] }).interiors.length, 0)
console.log('Cabinet geometry, validation, open doors and scene round-trip passed.')
