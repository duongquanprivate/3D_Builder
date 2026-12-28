import { api, fitImage, imageSize, makeThumb, type MediaItem } from './api'
import { useStore } from './store'
import { activeReferences, refLabel, sceneDetails } from './references'
import { planRenderRefs, useIllustrations } from './illustrations'
import { viewportApi } from './Viewport'
import { buildRenderInstruction } from '../shared/renderPrompt'
import { RENDER_SIZES } from './render'

/**
 * "Render with ChatGPT" without the API: the app prepares the three things to paste into a ChatGPT chat
 * (the 3D view, one numbered sheet with the reference images, the prompt) and takes the finished photo back.
 */
export interface ChatGptKit { view: Blob; sheet: Blob | null; prompt: string; refCount: number }

const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the image'))), 'image/png'))
const dataUrlToBlob = async (u: string) => (await fetch(u)).blob()
const loadImage = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not load a reference image')); i.src = src })

/** Reference images in a grid; the badge on each tile is its number in the prompt ("image 2", "image 3", ...). */
async function referenceSheet(urls: string[]): Promise<Blob> {
  const cols = urls.length <= 1 ? 1 : urls.length <= 4 ? 2 : 3
  const rows = Math.ceil(urls.length / cols)
  const tile = cols === 1 ? 1024 : cols === 2 ? 768 : 560
  const gap = 12
  const c = document.createElement('canvas')
  c.width = cols * tile + (cols + 1) * gap
  c.height = rows * tile + (rows + 1) * gap
  const g = c.getContext('2d')!
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, c.width, c.height)
  const imgs = await Promise.all(urls.map(loadImage))
  imgs.forEach((img, i) => {
    const x = gap + (i % cols) * (tile + gap), y = gap + Math.floor(i / cols) * (tile + gap)
    // Fit the whole image inside the tile (no cropping).
    const k = Math.min(tile / img.naturalWidth, tile / img.naturalHeight)
    const w = img.naturalWidth * k, h = img.naturalHeight * k
    g.fillStyle = '#f2f2f2'
    g.fillRect(x, y, tile, tile)
    g.drawImage(img, x + (tile - w) / 2, y + (tile - h) / 2, w, h)
    g.fillStyle = '#111'
    g.beginPath(); g.arc(x + 30, y + 30, 22, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#fff'; g.font = 'bold 26px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'
    g.fillText(String(i + 2), x + 30, y + 31)
  })
  return toBlob(c)
}

export async function buildChatGptKit(style: string, size: string, useRefs: boolean, detailed: boolean): Promise<ChatGptKit> {
  const st = useStore.getState()
  const [w, h] = size.split('x').map(Number)
  const active = activeReferences(st.scene, st.activeViewId)
  const visible = new Set(active.zones.map((z) => z.id))
  const { refs, imageOf, swatchOf } = planRenderRefs(st.scene, active, useIllustrations.getState().list, useRefs, (r) => refLabel(st.scene, r, visible))
  const details = detailed ? sceneDetails(st.scene, active, imageOf, swatchOf) : ''
  const view = await dataUrlToBlob(await fitImage(await viewportApi.capture(), w, h))
  const sheet = refs.length ? await referenceSheet(refs.map((r) => r.url)) : null
  const ratio = RENDER_SIZES.find((s) => s.value === size)?.label ?? size
  const intro = refs.length
    ? 'I am attaching two images. Image 1 is the 3D layout view. The second attachment is a sheet of reference pictures; the number on each tile is its image number (2, 3, ...).'
    : 'I am attaching one image: the 3D layout view (image 1).'
  const prompt = `${intro}\n\n${buildRenderInstruction(refs, details, style)}\n\nOutput one image, ${ratio}.`
  return { view, sheet, prompt, refCount: refs.length }
}

/** Puts an image on the clipboard (paste it into the chat with Cmd/Ctrl+V). */
export const copyImage = (blob: Blob) => navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
export const copyText = (text: string) => navigator.clipboard.writeText(text)

/** Saves a photo made in ChatGPT as an AI render in the media library. */
export async function importChatGptResult(file: Blob, style: string, size: string): Promise<MediaItem> {
  const image = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file) })
  const [{ width, height }, thumb] = await Promise.all([imageSize(image), makeThumb(image)])
  const st = useStore.getState()
  const view = st.scene.views?.find((v) => v.id === st.activeViewId)
  const camera = viewportApi.cameraState()
  const item = await api.addMedia(image, { kind: 'ai', title: 'ChatGPT render', prompt: style, size, width, height, ...(camera ? { camera } : {}), ...(view ? { viewName: view.name } : {}) }, thumb)
  st.upsertMedia(item)
  return item
}
