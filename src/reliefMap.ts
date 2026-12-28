/**
 * Relief of a photo (no browser needed). A fabric photo has only colors; its brightness is read as height. Uneven light across
 * the photo (a lamp on one side, a darker corner) would read as one big slope and tilt every tile, so the slow changes are removed
 * first and only the fine pattern (threads, weave, grain) is kept, scaled to the same strength for every photo.
 */
/** Average over a (2r+1) wide window, wrapping at the edges so tiles join (two passes of a running sum). */
function blurWrap(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length)
  const n = 2 * r + 1
  for (let y = 0; y < h; y++) {
    let sum = 0
    for (let k = -r; k <= r; k++) sum += src[y * w + ((k + w) % w)]
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = sum / n
      sum += src[y * w + ((x + r + 1) % w)] - src[y * w + ((x - r + w) % w)]
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0
    for (let k = -r; k <= r; k++) sum += tmp[((k + h) % h) * w + x]
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / n
      sum += tmp[((y + r + 1) % h) * w + x] - tmp[((y - r + h) % h) * w + x]
    }
  }
  return out
}
/** The fine detail of a height field: what is left after the slow changes are taken away, scaled so its spread is 1 (0 for a flat photo). */
export function fineDetail(gray: Float32Array, w: number, h: number): Float32Array {
  const radius = Math.max(2, Math.round(Math.min(w, h) * 0.05))
  const low = blurWrap(blurWrap(gray, w, h, radius), w, h, radius)
  const d = new Float32Array(gray.length)
  let mean = 0
  for (let i = 0; i < d.length; i++) { d[i] = gray[i] - low[i]; mean += d[i] }
  mean /= d.length
  let v = 0
  for (let i = 0; i < d.length; i++) { d[i] -= mean; v += d[i] * d[i] }
  const sd = Math.sqrt(v / d.length)
  if (sd < 0.004) return new Float32Array(gray.length) // a flat photo has no relief
  for (let i = 0; i < d.length; i++) d[i] = Math.max(-3, Math.min(3, d[i] / sd))
  return d
}
/** RGBA bytes of an OpenGL-style normal map (green up) from a height field. strength 0.6 tilts a typical thread about 30 degrees. */
export function normalFromHeight(gray: Float32Array, w: number, h: number, strength = 0.6): Uint8ClampedArray {
  const d = fineDetail(gray, w, h)
  const at = (x: number, y: number) => d[((y + h) % h) * w + ((x + w) % w)]
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * 0.5 * strength, dy = (at(x, y + 1) - at(x, y - 1)) * 0.5 * strength
    const l = Math.hypot(dx, dy, 1)
    const i = (y * w + x) * 4
    out[i] = Math.round(((-dx / l) * 0.5 + 0.5) * 255)
    out[i + 1] = Math.round(((dy / l) * 0.5 + 0.5) * 255)
    out[i + 2] = Math.round(((1 / l) * 0.5 + 0.5) * 255)
    out[i + 3] = 255
  }
  return out
}
