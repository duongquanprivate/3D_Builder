import { newId, sanitizeCabinet, type DoorPanel, type DoorSpec, type Item, type PartStyle } from '../shared/schema'
/**
 * Turns the loose pieces of a built-in unit (boxes put together by the AI or by hand, or one imported model) into one cabinet
 * that Cabinet Mode can edit. It reads the pieces like a carpenter would: tall thin boards inside are dividers, flat boards
 * inside are shelves, thin pieces on the front are doors or slats. Anything it cannot read stays at the defaults.
 */
const STRUCTURE = new Set(['box', 'cabinet', 'wardrobe', 'bookshelf', 'tv_stand', 'kitchen_cabinet', 'kitchen_counter', 'model'])
export const isCabinetPiece = (i: Item) => STRUCTURE.has(i.kind)
interface Box { item: Item; x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0 }
const rad = (d: number) => (d * Math.PI) / 180
/** Each piece as a box in the frame turned by `deg` (so a unit built at 90° still reads as width, height, depth). */
function boxesIn(items: Item[], deg: number): Box[] {
  const c = Math.cos(rad(deg)), s = Math.sin(rad(deg))
  return items.map((item) => {
    const x = item.position[0] * c - item.position[2] * s, z = item.position[0] * s + item.position[2] * c
    const r = rad(item.rotationY - deg), [w, h, d] = item.size
    const ex = Math.abs(w * Math.cos(r)) + Math.abs(d * Math.sin(r)), ez = Math.abs(w * Math.sin(r)) + Math.abs(d * Math.cos(r))
    return { item, x0: x - ex / 2, x1: x + ex / 2, y0: item.position[1], y1: item.position[1] + h, z0: z - ez / 2, z1: z + ez / 2 }
  })
}
const ext = (b: Box) => ({ ex: b.x1 - b.x0, ey: b.y1 - b.y0, ez: b.z1 - b.z0 })
export interface Converted { item: Item; used: string[]; stats: { bays: number; shelves: number; doors: number; slats: number } }
export function inferCabinet(items: Item[], name?: string): Converted | { error: string } {
  const pieces = items.filter(isCabinetPiece)
  if (!pieces.length) return { error: 'Nothing to convert: select boxes, a group of boxes or a model.' }
  // The unit's own direction: the turn most pieces share.
  const counts = new Map<number, number>()
  for (const p of pieces) { const k = Math.round(((p.rotationY % 360) + 360) % 360); counts.set(k, (counts.get(k) ?? 0) + 1) }
  let theta = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
  // The front is the side with more thin pieces (doors, slats) touching it. With a tie it stays toward +Z.
  const frontCount = (deg: number) => {
    const bs = boxesIn(pieces, deg), maxZ = Math.max(...bs.map((b) => b.z1))
    return bs.filter((b) => ext(b).ez <= 0.08 && b.z1 >= maxZ - 0.03).length
  }
  if (pieces.length > 1 && frontCount(theta + 180) > frontCount(theta)) theta = (theta + 180) % 360
  const boxes = boxesIn(pieces, theta)
  const minX = Math.min(...boxes.map((b) => b.x0)), maxX = Math.max(...boxes.map((b) => b.x1))
  const minY = Math.min(...boxes.map((b) => b.y0)), maxY = Math.max(...boxes.map((b) => b.y1))
  const minZ = Math.min(...boxes.map((b) => b.z0)), maxZ = Math.max(...boxes.map((b) => b.z1))
  const W = maxX - minX, H = maxY - minY, D = maxZ - minZ
  if (W < 0.1 || H < 0.1 || D < 0.05) return { error: 'The selection is too small to be a cabinet.' }
  const round = (v: number) => Math.round(v * 1000) / 1000
  const inside = (b: Box) => b.x0 > minX + 0.03 && b.x1 < maxX - 0.03
  const dividers = boxes.filter((b) => { const e = ext(b); return pieces.length > 1 && e.ey >= 0.6 * H && e.ez >= 0.5 * D && e.ex <= 0.08 && inside(b) })
  const shelfBoards = boxes.filter((b) => { const e = ext(b), cy = (b.y0 + b.y1) / 2 - minY; return pieces.length > 1 && e.ey <= 0.06 && e.ex >= 0.15 && e.ez >= 0.5 * D && cy > 0.05 && cy < H - 0.05 })
  const fronts = boxes.filter((b) => { const e = ext(b); return pieces.length > 1 && e.ez <= 0.08 && e.ez < 0.5 * D && b.z1 >= maxZ - 0.06 && e.ex * e.ey >= 0.004 })
  // Bays: between dividers; or, with none, from the runs of front pieces and the open gaps between them.
  let cuts: number[] = []
  const dividerX = dividers.map((b) => (b.x0 + b.x1) / 2).sort((a, b) => a - b)
  for (const x of dividerX) if (!cuts.length || x - cuts[cuts.length - 1] > 0.05) cuts.push(x)
  if (!cuts.length && fronts.length) {
    const runs: [number, number][] = []
    for (const f of [...fronts].sort((a, b) => a.x0 - b.x0)) {
      const last = runs[runs.length - 1]
      if (last && f.x0 <= last[1] + 0.05) last[1] = Math.max(last[1], f.x1)
      else runs.push([f.x0, f.x1])
    }
    for (let i = 0; i < runs.length; i++) {
      if (i > 0) cuts.push((runs[i][0] + runs[i - 1][1]) / 2)
    }
  }
  if (cuts.length + 1 > 8) cuts = []
  const edges = [minX, ...cuts, maxX]
  const bays = edges.length - 1
  const thick = median([...dividers.map((b) => ext(b).ex), ...shelfBoards.map((b) => ext(b).ey)])
  const thickness = thick >= 0.012 && thick <= 0.04 ? round(thick) : 0.018
  const inner = H - 2 * thickness
  const bayOf = (cx: number) => Math.max(0, Math.min(bays - 1, edges.findIndex((e, i) => i < bays && cx >= e && cx < edges[i + 1])))
  const shelves: number[][] = Array.from({ length: bays }, () => [])
  for (const b of shelfBoards) {
    const e = ext(b), cx = (b.x0 + b.x1) / 2, i = bayOf(cx)
    if (e.ex < 0.5 * (edges[i + 1] - edges[i])) continue
    shelves[i].push(Math.max(0.02, Math.min(0.98, ((b.y0 + b.y1) / 2 - minY - thickness) / inner)))
  }
  let slatCount = 0, doorCount = 0
  const bayDoors: DoorSpec[] = []
  const doorColors: PartStyle[] = []
  for (let i = 0; i < bays; i++) {
    const pieceList = fronts.filter((f) => bayOf((f.x0 + f.x1) / 2) === i)
    const width = edges[i + 1] - edges[i]
    if (!pieceList.length) { bayDoors.push({ style: 'none', handle: 'none', panel: 'solid', pitch: 0.05, gap: 0.012, frame: 0.07 }); continue }
    doorCount++
    const upright = pieceList.filter((f) => ext(f).ex <= 0.1 && ext(f).ey >= 0.5 * H)
    const level = pieceList.filter((f) => ext(f).ey <= 0.1 && ext(f).ex >= 0.5 * width)
    let panel: DoorPanel = pieceList.every((f) => f.item.material === 'glass') ? 'glass' : 'solid', pitch = 0.05, gap = 0.012
    if (upright.length >= 3) {
      const xs = upright.map((f) => (f.x0 + f.x1) / 2).sort((a, b) => a - b)
      pitch = Math.max(0.02, median(xs.slice(1).map((x, k) => x - xs[k]))); gap = Math.max(0.004, pitch - median(upright.map((f) => ext(f).ex)))
      panel = 'slat-v'; slatCount += upright.length
    } else if (level.length >= 3) {
      const ys = level.map((f) => (f.y0 + f.y1) / 2).sort((a, b) => a - b)
      pitch = Math.max(0.02, median(ys.slice(1).map((y, k) => y - ys[k]))); gap = Math.max(0.004, pitch - median(level.map((f) => ext(f).ey)))
      panel = 'slat-h'; slatCount += level.length
    }
    const slatted = panel === 'slat-v' || panel === 'slat-h'
    bayDoors.push({ style: width > 0.7 ? 'double' : i % 2 === 0 ? 'left' : 'right', handle: slatted ? 'edge' : 'bar', panel, pitch: Math.min(0.3, pitch), gap: Math.min(0.15, gap), frame: 0.07 })
    const biggest = [...pieceList].sort((a, b) => ext(b).ex * ext(b).ey - ext(a).ex * ext(a).ey)[0].item
    doorColors.push({ color: biggest.color, material: biggest.material })
  }
  // One lone piece (an imported model) tells nothing about its insides: start from the standard layout.
  const cabinet = pieces.length === 1 ? sanitizeCabinet({ thickness }) : sanitizeCabinet({
    thickness, backThickness: 0.006, shelves: shelves.map((s) => s.sort((a, b) => a - b)), interiors: [], leds: [],
    bayWidths: edges.slice(1).map((e, i) => e - edges[i]), bayDoors, doors: doorCount > 0,
  })
  // The cabinet body takes the color of its biggest piece that is not a front piece.
  const frontIds = new Set(fronts.map((f) => f.item.id))
  const body = [...boxes].filter((b) => !frontIds.has(b.item.id)).sort((a, b) => { const x = ext(a), y = ext(b); return y.ex * y.ey * y.ez - x.ex * x.ey * x.ez })[0]?.item ?? pieces[0]
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2, c = Math.cos(rad(theta)), s = Math.sin(rad(theta))
  const first = pieces[0]
  const item: Item = {
    id: newId(), kind: H >= 1.6 ? 'wardrobe' : 'cabinet', name: (name || first.name || 'Tủ').slice(0, 80),
    position: [round(cx * c + cz * s), round(minY), round(-cx * s + cz * c)], rotationY: theta, size: [round(W), round(H), round(D)],
    color: body.color, material: body.material, cabinet,
    ...(doorColors.length ? { parts: { wood: doorColors[0] } } : {}),
  }
  return { item, used: pieces.map((p) => p.id), stats: { bays, shelves: shelves.reduce((a, b) => a + b.length, 0), doors: doorCount, slats: slatCount } }
}
