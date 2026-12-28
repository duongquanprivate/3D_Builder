// Render provider "Bút chì": turns the captured view into a pencil sketch. It runs in the extension sandbox,
// uses only OffscreenCanvas, and needs no network.
function dataUrlToBytes(url) {
  const comma = url.indexOf(',')
  const bin = atob(url.slice(comma + 1))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
async function blobToDataUrl(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer())
  let s = ''
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000))
  return 'data:' + blob.type + ';base64,' + btoa(s)
}
builder.render.registerProvider('pencil', async (req) => {
  const bitmap = await createImageBitmap(new Blob([dataUrlToBytes(req.image)]))
  const w = bitmap.width, h = bitmap.height
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d')
  ctx.drawImage(bitmap, 0, 0)
  const src = ctx.getImageData(0, 0, w, h)
  const gray = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) gray[i] = 0.3 * src.data[i * 4] + 0.59 * src.data[i * 4 + 1] + 0.11 * src.data[i * 4 + 2]
  const out = ctx.createImageData(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const xl = x > 0 ? x - 1 : x, xr = x < w - 1 ? x + 1 : x, yu = y > 0 ? y - 1 : y, yd = y < h - 1 ? y + 1 : y
      const gx = gray[y * w + xr] - gray[y * w + xl], gy = gray[yd * w + x] - gray[yu * w + x]
      const edge = Math.min(1, Math.sqrt(gx * gx + gy * gy) / 60)
      const dark = 1 - gray[i] / 255
      let ink = Math.min(1, edge * 0.95 + dark * 0.3)
      if (dark > 0.45 && (x + y) % 5 === 0) ink = Math.min(1, ink + 0.25)
      const v = 247 - ink * 215
      out.data[i * 4] = v; out.data[i * 4 + 1] = v - 2; out.data[i * 4 + 2] = v - 6; out.data[i * 4 + 3] = 255
    }
  }
  ctx.putImageData(out, 0, 0)
  return { image: await blobToDataUrl(await canvas.convertToBlob({ type: 'image/png' })) }
})
