/**
 * Builds the "Toyota Soc Trang" project from the floor plan (dimensions in mm on the drawing).
 *
 *   npx tsx scripts/toyota-models/build-scene.ts [--server http://127.0.0.1:8787]
 *
 * Plan coordinates (u, v) are meters from the top-left corner of the drawing; the scene is centered on the origin.
 * Site 135.56 m x 45.0 m: parking 18.32 | workshop 67.34 | showroom 26.0 | lane 11.0 | edge 12.9.
 * Bands from the top: 13.25 (outdoor stalls) | 13.24 (body and paint stalls) | 18.51 (workshop bays and rooms).
 * Sizes read off the drawing are approximate (about +/- 0.5 m); the dimensioned ones are exact.
 * There is no limit on the number of zones. Needs the app server and the Automobile Model collection (see seed.ts). Run again to rebuild the same project.
 */
import { DEFAULT_COLORS, DEFAULT_SIZES, newId, type FloorType, type Item, type Kind, type MaterialType, type Opening, type SceneData, type Vec3, type Wall, type Zone } from '../../shared/schema'

const args = process.argv.slice(2)
const at = args.indexOf('--server')
const SERVER = (at >= 0 ? args[at + 1] : 'http://127.0.0.1:8787').replace(/\/$/, '')
const PROJECT = 'Toyota Sóc Trăng'

const SITE_W = 135.56, SITE_D = 45
const r3 = (n: number) => Math.round(n * 1000) / 1000
const X = (u: number) => r3(u - SITE_W / 2)
const Z = (v: number) => r3(v - SITE_D / 2)

// ---------- Zones (floors) ----------
const zones: Zone[] = []
function zone(name: string, u0: number, v0: number, u1: number, v1: number, floorType: FloorType, floorColor: string) {
  zones.push({ id: newId('z'), name, center: [X((u0 + u1) / 2), Z((v0 + v1) / 2)], width: r3(u1 - u0), depth: r3(v1 - v0), floorType, floorColor })
}

// ---------- Walls ----------
const walls: Wall[] = []
interface Op { at: number; w?: number; h?: number; type?: 'door' | 'opening' | 'window'; sill?: number }
interface WallOpts { h?: number; t?: number; part?: boolean; glass?: boolean; color?: string; ops?: Op[] }
const OUTER_H = 5, PART_H = 3.4
function wall(a: [number, number], b: [number, number], o: WallOpts = {}) {
  const horizontal = Math.abs(a[1] - b[1]) < 1e-6
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  const openings: Opening[] = (o.ops ?? []).map((p) => {
    const type = p.type ?? 'door'
    const width = p.w ?? (type === 'door' ? 0.9 : 3.4)
    const height = p.h ?? (type === 'door' ? 2.1 : 3.8)
    return { type, offset: r3(Math.abs(p.at - (horizontal ? a[0] : a[1]))), width, height, sill: p.sill ?? 0 }
  })
  walls.push({
    id: newId('w'), start: [X(a[0]), Z(a[1])], end: [X(b[0]), Z(b[1])], thickness: o.t ?? (o.part ? 0.1 : 0.2), height: o.h ?? (o.part ? PART_H : OUTER_H), openings,
    ...(o.part ? { partition: true } : {}), ...(o.glass ? { style: 'glass' as const } : {}), ...(o.color ? { color: o.color } : {}),
  })
  void length
}

// ---------- Items ----------
const items: Item[] = []
interface Meta { id: string; name: string; glb: string; size: Vec3 }
let library = new Map<string, Meta>()
interface CatOpts { size?: Vec3; color?: string; material?: MaterialType; y?: number; variant?: string }
function cat(kind: Kind, name: string, u: number, v: number, rot = 0, o: CatOpts = {}) {
  items.push({
    id: newId(), kind, name, position: [X(u), o.y ?? 0, Z(v)], rotationY: rot, size: o.size ?? DEFAULT_SIZES[kind],
    color: o.color ?? DEFAULT_COLORS[kind], material: o.material ?? (kind === 'chair' || kind === 'sofa' || kind === 'armchair' ? 'fabric' : 'matte'), ...(o.variant ? { variant: o.variant } : {}),
  })
}
function model(name: string, u: number, v: number, rot = 0) {
  const m = library.get(name)
  if (!m) throw new Error(`Library object "${name}" not found. Run the seed first.`)
  items.push({ id: newId(), kind: 'model', name, position: [X(u), 0, Z(v)], rotationY: rot, size: m.size, color: '#ffffff', material: 'matte', modelUrl: m.glb, customId: m.id })
}
/** A flat white strip on the ground (parking and stall lines). */
function line(u0: number, v0: number, u1: number, v1: number, w = 0.1) {
  const horizontal = Math.abs(v1 - v0) < 1e-6
  items.push({
    id: newId(), kind: 'box', name: 'Line', position: [X((u0 + u1) / 2), 0.004, Z((v0 + v1) / 2)], rotationY: 0,
    size: horizontal ? [r3(u1 - u0), 0.012, w] : [w, 0.012, r3(v1 - v0)], color: '#f4f4f2', material: 'matte',
  })
}
/** A desk with a chair on its south side facing it. */
function deskSet(u: number, v: number, name = 'Desk') {
  cat('desk', name, u, v, 0)
  cat('chair', 'Chair', u, v + 0.85, 180)
}

async function api(path: string, init?: RequestInit) {
  const r = await fetch(SERVER + path, init)
  const j: any = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${path}: ${j?.error ?? r.status}`)
  return j
}

// =====================================================================
async function build() {
  const all = await api('/api/objects')
  library = new Map<string, Meta>()
  for (const o of (all.objects ?? all) as any[]) library.set(o.name, { id: o.id, name: o.name, glb: o.glb, size: o.size })

  const ASPHALT = '#6f7378', LIGHT = '#a3a7ac', EPOXY = '#8d9298', ROOM = '#c9ccd0'

  // ---------- Outdoor ----------
  zone('Customer parking', 0, 0, 18.32, 45, 'concrete', ASPHALT)
  // Landscape: lawn verges around the site, a paved sidewalk on the north side, and the east driveway.
  const LAWN = '#5b8f46'
  zone('East driveway', 117.78, -6, 128, 45, 'concrete', ASPHALT)
  zone('East lawn', 128, -6, 139.56, 45, 'carpet', LAWN)
  zone('North verge', -4, -6, 117.78, 0, 'carpet', LAWN)
  zone('West verge', -4, 0, 0, 45, 'carpet', LAWN)
  zone('South verge', -4, 45, 139.56, 49.4, 'carpet', LAWN)
  zone('North sidewalk', 18.32, 0, 117.78, 1.8, 'tile', '#c9c4b8')
  zone('Delivery stalls (workshop)', 69, 6, 78.6, 12.8, 'concrete', LIGHT)
  zone('Delivery and reception stalls', 87.9, 6, 111.66, 12.8, 'concrete', LIGHT)
  zone('Waiting bays', 39.7, 7.4, 67, 12.9, 'concrete', LIGHT)

  // Parking: 4 columns x 17 rows.
  const rows = 17, rowH = SITE_D / rows, colW = 18.32 / 4
  for (let i = 0; i <= rows; i++) line(0, i * rowH, 18.32, i * rowH)
  for (let c = 0; c <= 4; c++) line(c * colW, 0, c * colW, SITE_D)
  for (let i = 0; i < rows; i++) {
    const v = (i + 0.5) * rowH
    model('Wheel stop', 0.7, v, 90); model('Wheel stop', colW * 2 + 0.7, v, 90)
    model('Wheel stop', colW * 2 - 0.7, v, 90); model('Wheel stop', 18.32 - 0.7, v, 90)
  }
  // Outdoor stalls: workshop delivery (3), showroom delivery (2) and reception (5), waiting bays (12).
  for (let i = 0; i <= 3; i++) line(69 + i * 3.2, 6, 69 + i * 3.2, 12.8)
  for (let i = 0; i <= 7; i++) line(87.9 + i * (23.76 / 7), 6, 87.9 + i * (23.76 / 7), 12.8)
  for (let i = 0; i <= 12; i++) line(39.7 + i * (27.3 / 12), 7.4, 39.7 + i * (27.3 / 12), 12.9, 0.06)
  for (let i = 0; i < 3; i++) model('Wheel stop', 69 + 1.6 + i * 3.2, 6.5, 0)
  for (let i = 0; i < 7; i++) model('Wheel stop', 87.9 + 1.7 + i * (23.76 / 7), 6.5, 0)

  // ---------- Body and paint block (u 31.9-80, v 13.4-21.2) ----------
  const MID = { u0: 31.9, u1: 80, v0: 13.4, v1: 21.2 }
  const midStalls: [string, number, number][] = [
    ['Washing stall 1', 31.9, 35.6], ['Washing stall 2', 35.6, 39.3], ['Putty stall 1', 39.3, 43.1], ['Putty stall 2', 43.1, 46.9], ['Putty stall 3', 46.9, 50.7],
    ['TBS stall', 50.7, 56.7], ['ACC stall', 56.7, 61.7], ['General repair bay (north)', 61.7, 80],
  ]
  for (const [n, a, b] of midStalls) zone(n, a, MID.v0, b, MID.v1, 'concrete', n.startsWith('Washing') ? '#7d8f9c' : EPOXY)
  const liftX = [65, 69, 73, 77]
  wall([MID.u0, MID.v0], [MID.u1, MID.v0])
  wall([MID.u0, MID.v0], [MID.u0, MID.v1]); wall([MID.u1, MID.v0], [MID.u1, MID.v1])
  wall([MID.u0, MID.v1], [MID.u1, MID.v1], {
    ops: [...[33.75, 37.45, 41.2, 45, 48.8, 53.7, 59.2].map((c) => ({ at: c, type: 'opening' as const })), ...liftX.map((c) => ({ at: c, type: 'opening' as const, w: 3.4 }))],
  })
  for (const u of [35.6, 39.3, 43.1, 46.9, 50.7, 56.7, 61.7]) wall([u, MID.v0], [u, MID.v1], { part: true })
  // Equipment
  model('Pressure washer station', 33.75, 14.2); model('Pressure washer station', 37.45, 14.2)
  for (const u of [41.2, 45, 48.8]) { model('Workbench', u - 0.5, 14.4); model('Roller tool cabinet', u + 1.2, 14.4) }
  model('Roller tool cabinet', 52.2, 14.2); model('Roller tool cabinet', 55.2, 14.2)
  model('Workbench', 58.0, 14.4); model('Workbench', 60.2, 14.4)
  for (const u of liftX) model('Two-post lift', u, 17.3)

  // ---------- Workshop block (u 29.7-85.66, v 26.5-41.4) ----------
  const WB = { u0: 29.7, u1: 85.66, v0: 26.5, v1: 41.4, split: 35.2 }
  const bays: [string, number, number][] = [
    ['Paint booth bay', 29.7, 38.9], ['Frame repair', 38.9, 45], ['Body stall 1', 45, 48.95], ['Body stall 2', 48.95, 52.9], ['Polishing stall 1', 52.9, 56.8], ['Polishing stall 2', 56.8, 60.7],
    ['Final inspection', 60.7, 64.3], ['General repair bay (south)', 64.3, 80],
  ]
  for (const [n, a, b] of bays) zone(n, a, WB.v0, b, WB.split, 'concrete', n.startsWith('Polishing') || n === 'Final inspection' ? '#9aa0a6' : EPOXY)
  const rooms: [string, number, number, number, number, FloorType, string][] = [
    ['Waste storage', 29.7, 34, WB.split, WB.v1, 'concrete', ROOM], ['Electric room', 34, 38.9, WB.split, WB.v1, 'concrete', ROOM], ['Fire pump room', 38.9, 45.5, WB.split, WB.v1, 'concrete', ROOM],
    ['Compressor and paint mixing room', 45.5, 50.3, WB.split, WB.v1, 'concrete', ROOM], ['WC and locker', 50.3, 53.6, WB.split, WB.v1, 'tile', '#dfe3e6'],
    ['Removed part storage', 53.6, 60.5, WB.split, WB.v1, 'concrete', ROOM], ['Unit repair room', 60.5, 67.7, WB.split, WB.v1, 'concrete', ROOM],
    ['Warranty part room', 67.7, 73.5, WB.split, 38.3, 'concrete', ROOM], ['Oil storage', 67.7, 73.5, 38.3, WB.v1, 'concrete', '#a99f8f'], ['Part storage', 73.5, 80, WB.split, WB.v1, 'concrete', ROOM],
  ]
  for (const [n, a, b, v0, v1, ft, col] of rooms) zone(n, a, v0, b, v1, ft, col)
  zone('Foreman room', 80, 26.5, 85.66, 30.4, 'wood', '#b88a5a')
  zone('Training room', 80, 30.4, 85.66, 36.2, 'carpet', '#8f9aa8')
  zone('WC men', 80, 36.2, 85.66, 38.8, 'tile', '#dfe3e6')
  zone('WC women', 80, 38.8, 85.66, 41.4, 'tile', '#e6dfe3')
  // Outer walls and partitions
  // The general repair bay is one open space with four roller doors and no walls between the lifts.
  const bayDoors = bays.flatMap(([n, a, b]) => n.startsWith('General') ? [66.25, 70.15, 74.05, 78].map((at) => ({ at, type: 'opening' as const, w: 3.4 })) : [{ at: (a + b) / 2, type: 'opening' as const, w: n === 'Paint booth bay' ? 4.2 : n === 'Frame repair' ? 4.6 : 3.4 }])
  wall([WB.u0, WB.v0], [80, WB.v0], { ops: bayDoors }); wall([80, WB.v0], [WB.u1, WB.v0])
  wall([WB.u0, WB.v1], [WB.u1, WB.v1]); wall([WB.u0, WB.v0], [WB.u0, WB.v1])
  for (const [, a] of bays.slice(1)) wall([a, WB.v0], [a, WB.split], { part: true })
  const doorsAt = rooms.map(([, a, b]) => ({ at: (a + b) / 2, w: 1.0 }))
  wall([WB.u0, WB.split], [80, WB.split], { part: true, ops: doorsAt.filter((d, i) => rooms[i][3] === WB.split) })
  for (const u of [34, 38.9, 45.5, 50.3, 53.6, 60.5, 67.7, 73.5]) wall([u, WB.split], [u, WB.v1], { part: true })
  wall([67.7, 38.3], [73.5, 38.3], { part: true, ops: [{ at: 70.6, w: 1.0 }] })
  wall([80, WB.v0], [80, WB.v1], { part: true, ops: [{ at: 28.4 }, { at: 33.3, w: 1.2 }, { at: 40.1 }] })
  for (const v of [30.4, 36.2, 38.8]) wall([80, v], [85.66, v], { part: true })
  // Equipment
  model('Spray booth', 34.3, 30.85); model('Frame straightener', 41.95, 30.85)
  model('Scissor lift', 47, 30.85); model('Scissor lift', 50.95, 30.85); model('Scissor lift', 62.5, 30.85)
  model('Roller tool cabinet', 56.2, 27.2); model('Roller tool cabinet', 60.1, 27.2)
  for (const u of [66.25, 70.15, 74.05, 78]) model('Two-post lift', u, 30.85)
  model('Tire changer', 65.2, 34.2); model('Wheel balancer', 69.2, 34.3)
  model('Waste container', 31.2, 39); model('Waste container', 33, 39)
  for (let i = 0; i < 4; i++) model('Electrical cabinet', 35 + i * 1.0, 40.9, 180)
  model('Fire pump set', 42.2, 38.6)
  model('Air compressor', 47, 39.8); model('Workbench', 48.9, 36.2)
  model('Locker bank', 51.5, 40.9, 180); model('Toilet', 52.9, 36.6); model('Wash basin', 52.9, 38.4, 0)
  for (const v of [36.4, 38.4, 40.2]) model('Parts rack', 57.05, v)
  for (const u of [62, 64.1, 66.2]) model('Workbench', u, 40.9, 180)
  model('Roller tool cabinet', 61.3, 36.3); model('Roller tool cabinet', 66.9, 36.3)
  model('Parts rack', 70.6, 36.8)
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) model('Oil drum', 68.5 + i * 0.7, 39.2 + j * 0.8)
  for (const v of [36.4, 38.5, 40.4]) { model('Parts rack', 75.1, v); model('Parts rack', 78.1, v) }
  // Foreman, training, WCs
  deskSet(83.2, 27.2, 'Foreman desk')
  cat('dining_table', 'Trainer table', 83, 31.2, 0, { size: [1.6, 0.75, 0.7] })
  for (const v of [32.6, 33.8, 35]) for (const u of [80.9, 82.1, 83.3, 84.5]) cat('chair', 'Training chair', u, v, 180)
  model('Urinal', 81, 36.5); model('Urinal', 82.4, 36.5); model('Toilet', 84.2, 37.4, 270)
  model('Toilet', 84.4, 39.5, 270); model('Toilet', 84.4, 40.7, 270); model('Wash basin', 81.2, 39.6, 0)

  // ---------- Showroom building (u 85.66-111.66, v 13.25-41.4) ----------
  const SR = { u0: 85.66, u1: 111.66, v0: 13.25, v1: 41.4, south: 36.7 }
  const tiles: [string, number, number, number, number, FloorType, string][] = [
    ['Service waiting', 85.66, 17.4, 95, 13.25, 'tile', '#e5e0d8'], ['Service office', 85.66, 26.5, 95, 17.4, 'carpet', '#8f9aa8'], ['Cashier', 95, 19.4, 100.7, 13.25, 'wood', '#b88a5a'],
    ['Service manager', 95, 22.4, 100.7, 19.4, 'wood', '#b88a5a'], ['CRM', 95, 26.5, 100.7, 22.4, 'wood', '#b88a5a'], ['Pantry', 100.7, 18.5, 106, 13.25, 'tile', '#d7d3cb'],
    ['Entrance lobby', 106, 18.5, 111.66, 13.25, 'marble', '#ebe8e2'], ['Showroom hall', 100.7, 36.7, 111.66, 18.5, 'marble', '#ebe8e2'],
    ['Customer lounge', 85.66, 36.7, 92.9, 26.5, 'carpet', '#b9b2a6'], ['Sales area', 92.9, 36.7, 100.7, 26.5, 'marble', '#ebe8e2'],
    ['Tea room', 85.66, 41.4, 89.5, 36.7, 'tile', '#d7d3cb'], ['Storage', 89.5, 41.4, 92.5, 36.7, 'concrete', ROOM], ['Director room', 92.5, 41.4, 95.4, 36.7, 'wood', '#b88a5a'],
    ['Meeting room', 95.4, 41.4, 102.5, 36.7, 'carpet', '#8f9aa8'], ['IT room', 102.5, 41.4, 106, 36.7, 'carpet', '#8f9aa8'], ['New car delivery', 106, 41.4, 111.66, 36.7, 'marble', '#ebe8e2'],
  ]
  for (const [n, a, v1, b, v0, ft, col] of tiles) zone(n, a, v0, b, v1, ft, col)
  // Outer walls: glass on the east side (cars on display), a car door for new car delivery.
  wall([SR.u0, SR.v0], [SR.u1, SR.v0], { ops: [{ at: 90.3, w: 1.8 }, { at: 108.8, w: 2.4 }] })
  wall([SR.u1, SR.v0], [SR.u1, SR.south], { glass: true })
  wall([SR.u1, SR.south], [SR.u1, SR.v1], { ops: [{ at: 39.05, type: 'opening', w: 3.6, h: 3 }] })
  wall([SR.u0, SR.v1], [SR.u1, SR.v1])
  wall([SR.u0, SR.v0], [SR.u0, SR.v1], { ops: [{ at: 28.4 }, { at: 33.3, w: 1.2 }, { at: 37.5 }, { at: 40.1 }] })
  // Offices (glass partitions)
  wall([95, SR.v0], [95, 26.5], { part: true, glass: true, ops: [{ at: 15.3, w: 1.6 }, { at: 24.5, w: 1.0 }] })
  wall([95, 19.4], [100.7, 19.4], { part: true, glass: true }); wall([95, 22.4], [100.7, 22.4], { part: true, glass: true })
  wall([100.7, SR.v0], [100.7, 26.5], { part: true, glass: true, ops: [{ at: 20.9 }, { at: 24.4 }] })
  wall([100.7, 18.5], [106, 18.5], { part: true, ops: [{ at: 103.3 }] }); wall([106, SR.v0], [106, 18.5], { part: true })
  wall([SR.u0, 26.5], [100.7, 26.5], { part: true, glass: true, ops: [{ at: 92, w: 1.2 }] })
  // South rooms
  wall([SR.u0, SR.south], [106, SR.south], { part: true, ops: [{ at: 87.6 }, { at: 91 }, { at: 93.95 }, { at: 98.95, w: 1.6 }, { at: 104.2 }] })
  for (const u of [89.5, 92.5, 95.4, 102.5, 106]) wall([u, SR.south], [u, SR.v1], { part: true })
  // Furniture: service waiting (4 small tables)
  for (const [u, v] of [[87.4, 15.4], [90.4, 15.4], [93.4, 15.4]]) { cat('dining_table', 'Waiting table', u, v, 0, { size: [1, 0.75, 1] }); cat('chair', 'Chair', u, v - 0.8, 0); cat('chair', 'Chair', u, v + 0.8, 180) }
  // Service office: 3 x 3 service advisor desks
  for (const v of [19.1, 22.1, 25.1]) for (const u of [87.1, 90.1, 93.1]) { model('Service advisor desk', u, v); cat('chair', 'Chair', u, v + 0.9, 180) }
  // Cashier, pantry, managers
  model('Reception counter', 98, 16.2); cat('chair', 'Cashier chair', 98, 14.6, 0)
  cat('kitchen_counter', 'Pantry counter', 103.3, 13.8, 0); cat('appliance', 'Fridge', 105.4, 13.8, 0, { variant: 'fridge', size: [0.7, 1.85, 0.68], material: 'metal' })
  cat('dining_table', 'Pantry table', 103.3, 16.3, 0, { size: [1.2, 0.75, 0.8] }); cat('stool', 'Stool', 102.7, 17.0); cat('stool', 'Stool', 103.9, 17.0)
  deskSet(97.9, 20.0, 'Service manager desk'); cat('bookshelf', 'Shelf', 100.4, 20.9, 270)
  deskSet(96.6, 23.2, 'CRM desk'); deskSet(99.2, 23.2, 'CRM desk')
  // Lounge, sales, hall
  cat('sofa', 'Lounge sofa', 88.8, 28.8, 0); cat('coffee_table', 'Coffee table', 88.8, 30.6); cat('sofa', 'Lounge sofa', 88.8, 32.4, 180)
  cat('armchair', 'Armchair', 87.0, 35, 0); cat('armchair', 'Armchair', 90.6, 35, 0); cat('side_table', 'Side table', 88.8, 35.2); cat('plant', 'Plant', 92.2, 27.2)
  for (const v of [28.4, 31.4, 34.4]) for (const u of [94.2, 96.8, 99.4]) { cat('desk', 'Sales desk', u, v, 0); cat('chair', 'Sales chair', u, v + 0.85, 180); cat('chair', 'Customer chair', u, v - 0.75, 0) }
  const showCars = ['Sedan', 'SUV', 'Sedan', 'SUV', 'Sedan']
  showCars.forEach((c, i) => model(c, 104.2 + i * 1.15, 21 + i * 3.3, 150))
  cat('plant', 'Plant', 101.6, 19.4); cat('plant', 'Plant', 101.6, 35.6); cat('plant', 'Plant', 110.2, 14.2)
  model('Brochure rack', 101.2, 28.6, 90)
  // South rooms
  cat('dining_table', 'Tea table', 87.5, 39.2, 0, { size: [1.6, 0.75, 0.9] }); for (const u of [86.8, 88.2]) { cat('chair', 'Chair', u, 38.2, 0); cat('chair', 'Chair', u, 40.2, 180) }
  cat('bookshelf', 'Storage shelf', 90.4, 41.0, 180); cat('bookshelf', 'Storage shelf', 91.6, 41.0, 180)
  deskSet(93.95, 38.0, 'Director desk'); cat('bookshelf', 'Shelf', 93.95, 41.0, 180)
  cat('dining_table', 'Meeting table', 98.95, 39.05, 0, { size: [4.2, 0.75, 1.4] })
  for (let i = 0; i < 5; i++) { cat('chair', 'Meeting chair', 97.2 + i * 0.85, 37.8, 0); cat('chair', 'Meeting chair', 97.2 + i * 0.85, 40.3, 180) }
  deskSet(103.2, 37.6, 'IT desk'); deskSet(104.9, 37.6, 'IT desk'); cat('cabinet', 'Server cabinet', 104.2, 41.0, 180)
  model('Sedan', 108.8, 39.05, 270)

  // ---------- Canteen building (below the site: u 43.6-79.3, v 49.7-55.7) ----------
  const CB = { u0: 43.6, u1: 79.3, v0: 49.7, v1: 55.7 }
  const cantRooms: [string, number, number, FloorType, string][] = [
    ['Storage (canteen block)', 43.6, 52.1, 'concrete', ROOM], ['Technician lounge', 52.1, 61.4, 'carpet', '#8f9aa8'], ['Office staff lounge', 61.4, 68.6, 'carpet', '#b9b2a6'], ['Canteen', 68.6, 79.3, 'tile', '#e5e0d8'],
  ]
  for (const [n, a, b, ft, col] of cantRooms) zone(n, a, CB.v0, b, CB.v1, ft, col)
  wall([CB.u0, CB.v0], [CB.u1, CB.v0], { h: 3.6, ops: cantRooms.map(([, a, b]) => ({ at: (a + b) / 2, w: 1.2 })) }); wall([CB.u0, CB.v1], [CB.u1, CB.v1], { h: 3.6 })
  wall([CB.u0, CB.v0], [CB.u0, CB.v1], { h: 3.6 }); wall([CB.u1, CB.v0], [CB.u1, CB.v1], { h: 3.6 })
  for (const u of [52.1, 61.4, 68.6]) wall([u, CB.v0], [u, CB.v1], { part: true, h: 3.6 })
  for (let i = 0; i < 3; i++) cat('bookshelf', 'Storage shelf', 44.6 + i * 1.3, 55.3, 180)
  model('Parts rack', 48.5, 52.3)
  cat('sofa', 'Lounge sofa', 55, 51.2, 0); cat('coffee_table', 'Coffee table', 55, 52.9); cat('sofa', 'Lounge sofa', 55, 54.5, 180)
  model('Locker bank', 58.2, 55.2, 180); model('Locker bank', 59.5, 55.2, 180)
  cat('sofa', 'Lounge sofa', 64, 51.2, 0); cat('coffee_table', 'Coffee table', 64, 52.9); cat('armchair', 'Armchair', 66.5, 54.2, 0); cat('plant', 'Plant', 67.9, 50.6)
  for (const [u, v] of [[71.2, 51.6], [74.4, 51.6], [77.6, 51.6], [71.2, 54.2], [74.4, 54.2], [77.6, 54.2]]) {
    cat('dining_table', 'Canteen table', u, v, 0, { size: [1.6, 0.75, 0.9] })
    model('Canteen bench', u, v - 0.78, 0); model('Canteen bench', u, v + 0.78, 180)
  }

  // ---------- Site entrance ----------
  model('Guard booth', 120.7, 6.5); model('Barrier gate', 119, 10.6, 0)

  // ---------- Landscape ----------
  const treeKinds = ['Shade tree', 'Round tree', 'Palm tree', 'Round tree']
  for (let i = 0, u = 6; u < 118; i++, u += 8) model(treeKinds[i % 4], u, -3)            // north verge
  for (let i = 0, u = 5; u < 135; i++, u += 9) model(i % 2 ? 'Round tree' : 'Shade tree', u, 47.2) // south verge
  for (let v = 3; v < 44; v += 7) model('Palm tree', -2, v)                                // west verge
  for (let i = 0, v = 3; v < 44; i++, v += 7) model(i % 2 ? 'Shade tree' : 'Round tree', 133.5, v) // east lawn
  for (let u = 0.5; u < 43.4; u += 2) model('Hedge', u + 0.5, 45.9, 0)                     // hedge row south of the workshop
  for (let u = 80.5; u < 135; u += 2) model('Hedge', u + 0.5, 45.9, 0)
  for (let u = 30; u < 86; u += 4) model('Shrub', u, 42.2)                                   // beds along the workshop and showroom
  for (let u = 86; u < 112; u += 3) model('Shrub', u, 42.2)
  for (let u = 45; u < 79; u += 5) model('Shrub', u, 56.6)
  model('Planter box', 114.3, 21, 90); model('Planter box', 114.3, 27, 90); model('Planter box', 114.3, 33, 90); model('Planter box', 108.8, 14.6, 0); model('Planter box', 112.8, 14.6, 0)
  // Site lighting
  for (let u = 24; u < 117; u += 15) model('Street light', u, 2.6, 270)
  for (const v of [5, 16, 28, 40]) model('Parking light', 9.16, v)
  for (const v of [4, 18, 32, 43]) model('Street light', 129, v, 180)
  for (let v = 20; v <= 34; v += 7) model('Bollard light', 115.6, v)
  // Bollards along the showroom glass
  for (let v = 16; v <= 36; v += 2) model('Bollard', 112.8, v)
  // Signs and flags
  model('Pylon sign', 110, 3.4, 180); model('Pylon sign', 126.8, 11, 180)
  for (const v of [15, 16.6, 18.2]) model('Flagpole', 115.2, v)
  model('Parking sign', 18.9, 4, 0); model('Parking sign', 18.9, 41, 0)
  // Street furniture
  model('Park bench', 113.7, 24, 270); model('Park bench', 113.7, 30, 270); model('Trash bin', 113.9, 27); model('Trash bin', 113.9, 36.8)
  model('Park bench', 66, 47.4, 0); model('Park bench', 76, 47.4, 0); model('Trash bin', 71, 47.4)
  model('Motorbike shelter', 126.4, 19.5, 90); model('Motorbike shelter', 126.4, 25.5, 90)
  // Boundary fence (with a sliding gate on the north side for the driveway) and a gate house
  for (let c = -1.5; c < 139.6; c += 5) if (Math.abs(c - 123) > 6) model('Fence panel', c, -6.3, 0)
  model('Sliding gate', 123, -6.3, 0)
  for (let v = 2; v < 49.4; v += 5) { model('Fence panel', -4.3, v, 90); model('Fence panel', 139.8, v, 90) }
  for (let c = -1.5; c < 43; c += 5) model('Fence panel', c, 49.6, 0)
  for (let c = 82.5; c < 139.6; c += 5) model('Fence panel', c, 49.6, 0)

  // ---------- Check ----------
  for (let i = 0; i < zones.length; i++) for (let j = i + 1; j < zones.length; j++) {
    const a = zones[i], b = zones[j]
    const ox = Math.min(a.center[0] + a.width / 2, b.center[0] + b.width / 2) - Math.max(a.center[0] - a.width / 2, b.center[0] - b.width / 2)
    const oz = Math.min(a.center[1] + a.depth / 2, b.center[1] + b.depth / 2) - Math.max(a.center[1] - a.depth / 2, b.center[1] - b.depth / 2)
    if (ox > 0.02 && oz > 0.02) console.warn(`zones overlap: ${a.name} / ${b.name} (${ox.toFixed(2)} x ${oz.toFixed(2)} m)`)
  }

  const scene: SceneData = {
    room: { width: 100, depth: 70, height: OUTER_H, wallColor: '#e9e9e7', floorColor: ASPHALT, floorType: 'concrete' },
    items, walls, zones,
    views: [
      { id: newId('v'), name: 'Site overview', position: [0, 105, 60], target: [0, 0, 0], refIds: [] },
      { id: newId('v'), name: 'Showroom', position: [40, 16, 34], target: [40, 1.2, 4], refIds: [] },
      { id: newId('v'), name: 'Workshop', position: [-10, 28, 40], target: [-10, 1, 5], refIds: [] },
    ],
  }
  console.log(`${zones.length} zones, ${walls.length} walls, ${items.length} items`)

  const projects: any[] = await api('/api/projects')
  let id: string = projects.find((p) => p.name === PROJECT)?.id
  if (!id) id = (await api('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: PROJECT }) })).id
  const current = await api(`/api/projects/${id}`)
  await api(`/api/projects/${id}/scene`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene, expectedVersion: current.meta.sceneVersion }) })
  console.log(`saved project "${PROJECT}" (${id})`)
}
build().catch((e) => { console.error(e.message); process.exit(1) })
