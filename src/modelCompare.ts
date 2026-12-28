/**
 * Comparing a picture of the model with a reference picture, as shapes: how much of one lies on the other, how far
 * the sizes and positions are off, and a picture that shows the difference. Pure functions on pixel masks.
 */
export interface Mask { w: number; h: number; /** 1 = part of the object */ data: Uint8Array }
export interface BBox { x0: number; y0: number; x1: number; y1: number }

/** The model's silhouette from a picture rendered white on black. */
export function maskFromWhite(rgba: ArrayLike<number>, w: number, h: number): Mask {
  const data = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) data[i] = rgba[i * 4] > 127 ? 1 : 0
  return { w, h, data }
}
/**
 * The object in a drawing or a photo: the picture's background is the typical color of its border; everything the border
 * background cannot reach (flooding in from the border) is the object, so the inside of a drawn outline counts too.
 * tol = how different (0-255) a pixel must be from the background to stop the flood.
 */
export function maskFromReference(rgba: ArrayLike<number>, w: number, h: number, tol = 38): { mask: Mask; background: [number, number, number] } {
  const border: number[][] = [[], [], []]
  const take = (x: number, y: number) => { const i = (y * w + x) * 4; for (let c = 0; c < 3; c++) border[c].push(rgba[i + c]) }
  for (let x = 0; x < w; x++) { take(x, 0); take(x, h - 1) }
  for (let y = 1; y < h - 1; y++) { take(0, y); take(w - 1, y) }
  const bg = border.map((l) => { l.sort((a, b) => a - b); return l[Math.floor(l.length / 2)] }) as [number, number, number]
  const like = (p: number) => Math.max(Math.abs(rgba[p * 4] - bg[0]), Math.abs(rgba[p * 4 + 1] - bg[1]), Math.abs(rgba[p * 4 + 2] - bg[2])) < tol
  const outside = new Uint8Array(w * h)
  const stack: number[] = []
  const push = (p: number) => { if (!outside[p] && like(p)) { outside[p] = 1; stack.push(p) } }
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1) }
  while (stack.length) {
    const p = stack.pop()!, x = p % w, y = (p - x) / w
    if (x > 0) push(p - 1)
    if (x < w - 1) push(p + 1)
    if (y > 0) push(p - w)
    if (y < h - 1) push(p + w)
  }
  const data = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) data[i] = outside[i] ? 0 : 1
  return { mask: { w, h, data }, background: bg }
}
export function bboxOf(m: Mask): BBox | null {
  let x0 = m.w, y0 = m.h, x1 = -1, y1 = -1
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.data[y * m.w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 }
}
const area = (m: Mask) => { let n = 0; for (let i = 0; i < m.data.length; i++) n += m.data[i]; return n }
const r1 = (n: number) => Math.round(n * 10) / 10
export interface Score {
  /** Share of the combined shape where model and picture agree (intersection over union), 0-100. */
  match_pct: number
  mismatch_pct: number
  /** Share of the combined shape that only the model covers / only the picture covers. */
  only_model_pct: number
  only_reference_pct: number
  model_size_cm: [number, number] | null
  reference_size_cm: [number, number] | null
  /** Model minus picture, in cm: positive = the model is wider / taller. */
  delta_cm: { width: number; height: number } | null
  /** How far the model's middle is from the picture's middle: x positive = right, y positive = up. */
  shift_cm: { x: number; y: number } | null
  verdict: string
  advice: string[]
  warning?: string
}
/** Scores two masks of the same size; cmPerPx turns pixels into centimeters. */
export function scoreMasks(model: Mask, ref: Mask, cmPerPx: number): Score {
  if (model.w !== ref.w || model.h !== ref.h) throw new Error('The two masks must have the same size')
  let both = 0, onlyM = 0, onlyR = 0
  for (let i = 0; i < model.data.length; i++) { const a = model.data[i], b = ref.data[i]; if (a && b) both++; else if (a) onlyM++; else if (b) onlyR++ }
  const union = both + onlyM + onlyR
  const mb = bboxOf(model), rb = bboxOf(ref)
  const size = (b: BBox | null): [number, number] | null => (b ? [r1((b.x1 - b.x0) * cmPerPx), r1((b.y1 - b.y0) * cmPerPx)] : null)
  const ms = size(mb), rs = size(rb)
  const delta = ms && rs ? { width: r1(ms[0] - rs[0]), height: r1(ms[1] - rs[1]) } : null
  const shift = mb && rb ? { x: r1((((mb.x0 + mb.x1) - (rb.x0 + rb.x1)) / 2) * cmPerPx), y: r1((((rb.y0 + rb.y1) - (mb.y0 + mb.y1)) / 2) * cmPerPx) } : null
  const match = union ? (both / union) * 100 : 0
  const advice: string[] = []
  if (delta) {
    if (Math.abs(delta.width) >= 1) advice.push(`The model is ${Math.abs(delta.width)} cm too ${delta.width > 0 ? 'wide' : 'narrow'} in this view.`)
    if (Math.abs(delta.height) >= 1) advice.push(`The model is ${Math.abs(delta.height)} cm too ${delta.height > 0 ? 'tall' : 'short'} in this view.`)
  }
  if (shift) {
    if (Math.abs(shift.x) >= 1) advice.push(`It sits ${Math.abs(shift.x)} cm too far ${shift.x > 0 ? 'right' : 'left'} of the picture (or move the picture).`)
    if (Math.abs(shift.y) >= 1) advice.push(`It sits ${Math.abs(shift.y)} cm too ${shift.y > 0 ? 'high' : 'low'}.`)
  }
  if (union && onlyM / union > 0.04) advice.push(`${r1((onlyM / union) * 100)}% of the shape is only in the model (red in the picture): the model sticks out there.`)
  if (union && onlyR / union > 0.04) advice.push(`${r1((onlyR / union) * 100)}% of the shape is only in the picture (blue): the model is missing material there.`)
  const verdict = match >= 92 ? 'very close' : match >= 80 ? 'close, small differences' : match >= 60 ? 'roughly right, clear differences' : 'far off'
  const total = ref.data.length
  const refShare = (area(ref) / total) * 100
  const warning = refShare < 0.5 ? 'The object was not found in the picture (almost everything looks like background). Use a picture with a plain background and a closed outline.' : refShare > 97 ? 'The picture has no plain background around the object, so its outline could not be found.' : undefined
  return {
    match_pct: r1(match), mismatch_pct: r1(100 - match), only_model_pct: union ? r1((onlyM / union) * 100) : 0, only_reference_pct: union ? r1((onlyR / union) * 100) : 0,
    model_size_cm: ms, reference_size_cm: rs, delta_cm: delta, shift_cm: shift, verdict, advice, ...(warning ? { warning } : {}),
  }
}
/**
 * A picture of the difference: green where model and picture agree, red where only the model is, blue where only the picture is,
 * the model's outline in yellow and the picture's outline in magenta. `base` (RGBA of the same size) is shown faintly underneath.
 */
export function diffRgba(model: Mask, ref: Mask, base?: ArrayLike<number>): Uint8ClampedArray {
  const { w, h } = model
  const out = new Uint8ClampedArray(w * h * 4)
  const edge = (m: Mask, x: number, y: number) => {
    if (!m.data[y * w + x]) return false
    return x === 0 || y === 0 || x === w - 1 || y === h - 1 || !m.data[y * w + x - 1] || !m.data[y * w + x + 1] || !m.data[(y - 1) * w + x] || !m.data[(y + 1) * w + x]
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, i = p * 4
    const a = model.data[p], b = ref.data[p]
    let r = 245, g = 246, bl = 248
    if (base) { r = 245 * 0.7 + base[i] * 0.3; g = 245 * 0.7 + base[i + 1] * 0.3; bl = 245 * 0.7 + base[i + 2] * 0.3 }
    const mix = (c: [number, number, number], k: number) => { r = r * (1 - k) + c[0] * k; g = g * (1 - k) + c[1] * k; bl = bl * (1 - k) + c[2] * k }
    if (a && b) mix([60, 175, 95], 0.4)
    else if (a) mix([225, 60, 60], 0.65)
    else if (b) mix([60, 110, 230], 0.65)
    if (edge(ref, x, y)) mix([200, 40, 200], 0.95)
    if (edge(model, x, y)) mix([245, 190, 20], 0.95)
    out[i] = r; out[i + 1] = g; out[i + 2] = bl; out[i + 3] = 255
  }
  return out
}
/** Pastes a mask made for a rectangle into a larger mask (outside the rectangle stays empty), optionally mirrored left to right. */
export function placeMask(small: Mask, w: number, h: number, at: { x0: number; y0: number }, flip = false): Mask {
  const data = new Uint8Array(w * h)
  for (let y = 0; y < small.h; y++) for (let x = 0; x < small.w; x++) {
    const X = at.x0 + x, Y = at.y0 + y
    if (X < 0 || Y < 0 || X >= w || Y >= h) continue
    data[Y * w + X] = small.data[y * small.w + (flip ? small.w - 1 - x : x)]
  }
  return { w, h, data }
}
/**
 * A mask of a picture (any size) laid onto a W x H canvas where the picture covers the rectangle `rect` (pixels, may reach
 * outside the canvas); optionally mirrored left to right. Pixels outside the rectangle are empty.
 */
export function projectMask(small: Mask, W: number, H: number, rect: BBox, flip = false): Mask {
  const data = new Uint8Array(W * H)
  const rw = rect.x1 - rect.x0, rh = rect.y1 - rect.y0
  if (rw < 1 || rh < 1) return { w: W, h: H, data }
  for (let y = Math.max(0, Math.floor(rect.y0)); y < Math.min(H, Math.ceil(rect.y1)); y++) {
    const v = Math.min(small.h - 1, Math.max(0, Math.floor(((y + 0.5 - rect.y0) / rh) * small.h)))
    for (let x = Math.max(0, Math.floor(rect.x0)); x < Math.min(W, Math.ceil(rect.x1)); x++) {
      let u = Math.min(small.w - 1, Math.max(0, Math.floor(((x + 0.5 - rect.x0) / rw) * small.w)))
      if (flip) u = small.w - 1 - u
      data[y * W + x] = small.data[v * small.w + u]
    }
  }
  return { w: W, h: H, data }
}
