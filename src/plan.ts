/** Floor plan editing: walls, partitions, rooms, openings. Pure functions over SceneData. */
import { DEFAULT_ROOM, newId, variantOf, type FloorType, type Item, type Opening, type Room, type SceneData, type Wall, type WallStyle, type Zone } from '../shared/schema'

export type P2 = [number, number]
const rd = (n: number) => Math.round(n * 1000) / 1000
const len = (a: P2, b: P2) => Math.hypot(b[0] - a[0], b[1] - a[1])

/** The rectangular room as four thick walls whose inner faces sit on the room edges. */
export function roomWalls(room: Room): Wall[] {
  const t = 0.12
  const x = room.width / 2 + t / 2
  const z = room.depth / 2 + t / 2
  const w = (id: string, start: P2, end: P2): Wall => ({ id, start, end, thickness: t, height: room.height, openings: [] })
  return [
    w('room_back', [rd(-x - t / 2), rd(-z)], [rd(x + t / 2), rd(-z)]),
    w('room_front', [rd(-x - t / 2), rd(z)], [rd(x + t / 2), rd(z)]),
    w('room_left', [rd(-x), rd(-z)], [rd(-x), rd(z)]),
    w('room_right', [rd(x), rd(-z)], [rd(x), rd(z)]),
  ]
}

/** Walls to edit: the plan's walls, or the rectangular room turned into real walls. */
export function ensureWalls(s: SceneData): Wall[] {
  return s.walls?.length ? s.walls : roomWalls(s.room)
}

/** Grows the floor (room width/depth, centered on the origin) to cover every wall and room. */
export function fitRoom(s: SceneData): SceneData {
  let mx = 0, mz = 0
  for (const w of s.walls ?? []) for (const p of [w.start, w.end]) { mx = Math.max(mx, Math.abs(p[0]) + w.thickness / 2); mz = Math.max(mz, Math.abs(p[1]) + w.thickness / 2) }
  for (const z of s.zones ?? []) { mx = Math.max(mx, Math.abs(z.center[0]) + z.width / 2); mz = Math.max(mz, Math.abs(z.center[1]) + z.depth / 2) }
  const width = Math.max(s.room.width, rd(mx * 2 + 0.1)), depth = Math.max(s.room.depth, rd(mz * 2 + 0.1))
  return width === s.room.width && depth === s.room.depth ? s : { ...s, room: { ...s.room, width, depth } }
}

export interface SnapResult { p: P2; kind: 'endpoint' | 'angle' | 'grid' | 'free' }

/**
 * Snaps a floor point: to wall endpoints (and the chain start), then to 45° steps from the
 * previous point with the length on a 5 cm grid, otherwise to a 5 cm grid. free = no snapping.
 */
export function snapPoint(raw: P2, walls: Wall[], prev: P2 | null, extra: P2[] = [], free = false): SnapResult {
  if (free) return { p: [rd(raw[0]), rd(raw[1])], kind: 'free' }
  let best: P2 | null = null, bd = 0.18
  for (const q of [...walls.flatMap((w) => [w.start, w.end]), ...extra]) {
    const d = len(raw, q)
    if (d < bd) { bd = d; best = q }
  }
  if (best) return { p: [best[0], best[1]], kind: 'endpoint' }
  const g = (n: number) => Math.round(n / 0.05) * 0.05
  if (prev) {
    const dx = raw[0] - prev[0], dz = raw[1] - prev[1]
    const step = Math.PI / 4
    const a = Math.round(Math.atan2(dz, dx) / step) * step
    const l = g(Math.hypot(dx, dz))
    return { p: [rd(prev[0] + Math.cos(a) * l), rd(prev[1] + Math.sin(a) * l)], kind: 'angle' }
  }
  return { p: [rd(g(raw[0])), rd(g(raw[1]))], kind: 'grid' }
}

/** Nearest wall to a floor point: distance to its centerline and the offset along it. */
export function nearestWall(walls: Wall[], p: P2) {
  let best: { wall: Wall; offset: number; dist: number; length: number } | null = null
  for (const w of walls) {
    const L = len(w.start, w.end)
    if (L < 1e-6) continue
    const ux = (w.end[0] - w.start[0]) / L, uz = (w.end[1] - w.start[1]) / L
    const rx = p[0] - w.start[0], rz = p[1] - w.start[1]
    const t = Math.max(0, Math.min(L, rx * ux + rz * uz))
    const dist = Math.hypot(rx - ux * t, rz - uz * t)
    if (!best || dist < best.dist) best = { wall: w, offset: t, dist, length: L }
  }
  return best
}

export interface WallOpts { thickness: number; height: number; partition?: boolean; style?: WallStyle; color?: string }

export function addWall(s: SceneData, a: P2, b: P2, o: WallOpts): { scene: SceneData; id: string } | null {
  if (len(a, b) < 0.05) return null
  const id = newId('w')
  const wall: Wall = {
    id, start: a, end: b, thickness: o.thickness, height: o.height, openings: [],
    ...(o.partition ? { partition: true } : {}), ...(o.style && o.style !== 'solid' ? { style: o.style } : {}), ...(o.color ? { color: o.color } : {}),
  }
  return { scene: fitRoom({ ...s, walls: [...ensureWalls(s), wall] }), id }
}

/** Moves wall endpoints that sit at `from` to `to` (keeps corners joined). */
export function moveEndpoint(walls: Wall[], from: P2, to: P2): Wall[] {
  const same = (q: P2) => len(q, from) < 0.01
  return walls.map((w) => (same(w.start) || same(w.end) ? { ...w, start: same(w.start) ? to : w.start, end: same(w.end) ? to : w.end } : w))
}

export function wallLength(w: Wall) {
  return len(w.start, w.end)
}

/** Sets a wall's length, keeping its start point and direction. */
export function setWallLength(walls: Wall[], id: string, L: number): Wall[] {
  const w = walls.find((x) => x.id === id)
  if (!w || L < 0.05) return walls
  const cur = wallLength(w)
  const to: P2 = [rd(w.start[0] + ((w.end[0] - w.start[0]) / cur) * L), rd(w.start[1] + ((w.end[1] - w.start[1]) / cur) * L)]
  return moveEndpoint(walls, w.end, to)
}

export function addZone(s: SceneData, a: P2, b: P2, name: string, floorType: FloorType, floorColor: string): { scene: SceneData; id: string } | null {
  const w = Math.abs(b[0] - a[0]), d = Math.abs(b[1] - a[1])
  if (w < 0.3 || d < 0.3) return null
  const id = newId('z')
  const zone: Zone = { id, name: name.slice(0, 40) || 'Room', center: [rd((a[0] + b[0]) / 2), rd((a[1] + b[1]) / 2)], width: rd(w), depth: rd(d), floorType, floorColor }
  return { scene: fitRoom({ ...s, zones: [...(s.zones ?? []), zone] }), id }
}

/** Wall angle in plan (radians) and the rotation that lays an item's width along it. */
export function wallFrame(w: Wall) {
  const a = Math.atan2(w.end[1] - w.start[1], w.end[0] - w.start[0])
  return { angle: a, rotationY: rd((-a * 180) / Math.PI) }
}

/**
 * Cuts an opening in a wall and fits a door or window item into it.
 * Windows use a plain opening (the item supplies frame and glass).
 */
export function insertOpening(s: SceneData, wallId: string, offset: number, kind: 'door' | 'window', variantId: string, widthOverride?: number): { scene: SceneData; itemId: string } | { error: string } {
  const walls = ensureWalls(s)
  const wall = walls.find((w) => w.id === wallId)
  if (!wall) return { error: 'Wall not found' }
  const v = variantOf(kind, variantId)!
  const L = wallLength(wall)
  const gap = openingAt(wall, offset)
  if (gap >= 0) return fillOpening(s, walls, wall, gap, kind, v.id)
  const width = Math.min(widthOverride ?? v.size[0], L - 0.1)
  if (width < 0.3) return { error: 'This wall is too short for that opening' }
  const height = Math.min(v.size[1], wall.height - 0.05)
  const sill = kind === 'door' ? 0 : Math.min(v.y ?? 0.9, wall.height - height - 0.02)
  const off = rd(Math.max(width / 2 + 0.02, Math.min(L - width / 2 - 0.02, offset)))
  const clash = wall.openings.some((o) => Math.abs(o.offset - off) < (o.width + width) / 2 - 0.01)
  if (clash) return { error: 'Overlaps another opening on this wall' }
  const opening = { type: kind === 'door' ? ('door' as const) : ('opening' as const), offset: off, width: rd(width), height: rd(height), sill: rd(sill) }
  const ux = (wall.end[0] - wall.start[0]) / L, uz = (wall.end[1] - wall.start[1]) / L
  const { rotationY } = wallFrame(wall)
  const item: Item = {
    id: newId(), kind, variant: v.id, name: v.label,
    position: [rd(wall.start[0] + ux * off), rd(sill), rd(wall.start[1] + uz * off)],
    rotationY, size: [rd(width), rd(height), rd(Math.max(v.size[2], wall.thickness))],
    color: v.color ?? (kind === 'door' ? '#c8a77a' : '#f2f2f2'), material: v.material ?? 'matte',
  }
  const nextWalls = walls.map((w) => (w.id === wall.id ? { ...w, openings: [...w.openings, opening] } : w))
  return { scene: fitRoom({ ...s, walls: nextWalls, items: [...s.items, item] }), itemId: item.id }
}

/** Index of the opening on this wall that contains the offset (meters along the wall), or -1. */
export function openingAt(wall: Wall, offset: number): number {
  return wall.openings.findIndex((o) => Math.abs(o.offset - offset) <= o.width / 2 + 0.03)
}
/** Door or window items standing in an opening (centered on it, within the wall's thickness). */
export function itemsInOpening(items: Item[], wall: Wall, o: { offset: number; width: number }): Item[] {
  const L = wallLength(wall)
  const ux = (wall.end[0] - wall.start[0]) / L, uz = (wall.end[1] - wall.start[1]) / L
  return items.filter((i) => {
    if (i.kind !== 'door' && i.kind !== 'window') return false
    const dx = i.position[0] - wall.start[0], dz = i.position[2] - wall.start[1]
    const along = dx * ux + dz * uz, across = Math.abs(-dx * uz + dz * ux)
    return Math.abs(along - o.offset) < o.width / 2 && across < wall.thickness / 2 + 0.15
  })
}
/**
 * Puts a door or window into an existing gap: the item takes the gap's exact size, and any door or
 * window already standing in it is replaced.
 */
export function fillOpening(s: SceneData, walls: Wall[], wall: Wall, index: number, kind: 'door' | 'window', variantId: string): { scene: SceneData; itemId: string } | { error: string } {
  const o = wall.openings[index]
  if (kind === 'door' && o.sill > 0.3) return { error: 'That gap is a window opening. Use the Window tool there.' }
  const v = variantOf(kind, variantId)!
  const L = wallLength(wall)
  const ux = (wall.end[0] - wall.start[0]) / L, uz = (wall.end[1] - wall.start[1]) / L
  const old = new Set(itemsInOpening(s.items, wall, o).map((i) => i.id))
  const item: Item = {
    id: newId(), kind, variant: v.id, name: v.label,
    position: [rd(wall.start[0] + ux * o.offset), rd(o.sill), rd(wall.start[1] + uz * o.offset)],
    rotationY: wallFrame(wall).rotationY, size: [rd(o.width), rd(o.height), rd(Math.max(v.size[2], wall.thickness))],
    color: v.color ?? (kind === 'door' ? '#c8a77a' : '#f2f2f2'), material: v.material ?? 'matte',
  }
  // The item brings its own glass, so the gap becomes a plain opening (doors keep the "door" type).
  const type = kind === 'door' ? ('door' as const) : ('opening' as const)
  const nextWalls = walls.map((w) => (w.id === wall.id ? { ...w, openings: w.openings.map((x, i) => (i === index ? { ...x, type } : x)) } : w))
  return { scene: { ...s, walls: nextWalls, items: [...s.items.filter((i) => !old.has(i.id)), item] }, itemId: item.id }
}

export { FLOOR_PRESETS, FLOOR_GROUPS, type FloorPreset } from '../shared/floors'

export const DEFAULT_WALL_HEIGHT = DEFAULT_ROOM.height

/** The wall and opening index a door or window item stands in, if any. */
export function openingOfItem(s: SceneData, item: Item): { wallId: string; index: number } | null {
  if (item.kind !== 'door' && item.kind !== 'window') return null
  for (const w of ensureWalls(s)) {
    const i = w.openings.findIndex((o) => itemsInOpening([item], w, o).length > 0)
    if (i >= 0) return { wallId: w.id, index: i }
  }
  return null
}
/**
 * Edits one opening (width, height, sill, position along the wall). The door or window standing in it
 * follows: same size, same place. Returns an error text when the change would not fit.
 */
export function updateOpening(s: SceneData, wallId: string, index: number, patch: Partial<Pick<Opening, 'width' | 'height' | 'sill' | 'offset'>>): { scene: SceneData } | { error: string } {
  const walls = ensureWalls(s)
  const wall = walls.find((w) => w.id === wallId)
  const o = wall?.openings[index]
  if (!wall || !o) return { error: 'Opening not found' }
  const L = wallLength(wall)
  const width = rd(Math.max(0.2, Math.min(patch.width ?? o.width, L - 0.04)))
  const sill = rd(Math.max(0, Math.min(patch.sill ?? o.sill, wall.height - 0.2)))
  const height = rd(Math.max(0.2, Math.min(patch.height ?? o.height, wall.height - sill)))
  const offset = rd(Math.max(width / 2 + 0.02, Math.min(patch.offset ?? o.offset, L - width / 2 - 0.02)))
  const clash = wall.openings.some((x, i) => i !== index && Math.abs(x.offset - offset) < (x.width + width) / 2 - 0.01)
  if (clash) return { error: 'Overlaps another opening on this wall' }
  const old = new Set(itemsInOpening(s.items, wall, o).map((i) => i.id))
  const ux = (wall.end[0] - wall.start[0]) / L, uz = (wall.end[1] - wall.start[1]) / L
  const items = s.items.map((i) => old.has(i.id)
    ? { ...i, position: [rd(wall.start[0] + ux * offset), sill, rd(wall.start[1] + uz * offset)] as Item['position'], size: [width, height, i.size[2]] as Item['size'] }
    : i)
  const nextWalls = walls.map((w) => (w.id === wallId ? { ...w, openings: w.openings.map((x, i) => (i === index ? { ...x, width, height, sill, offset } : x)) } : w))
  return { scene: { ...s, walls: nextWalls, items } }
}
