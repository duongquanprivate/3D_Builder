import { api, fitImage, imageSize, makeThumb, type MediaItem } from './api'
import { useStore } from './store'
import { viewportApi } from './Viewport'
import { activeReferences, refLabel, sceneDetails } from './references'
import { planRenderRefs, useIllustrations } from './illustrations'
import { useExtensions } from './extensions/store'

export const RENDER_SIZES = [
  { label: 'Landscape 3:2', value: '1536x1024' },
  { label: 'Square 1:1', value: '1024x1024' },
  { label: 'Portrait 2:3', value: '1024x1536' },
  { label: 'Landscape 16:9 (2K)', value: '2560x1440' },
  { label: 'Portrait 9:16 (2K)', value: '1440x2560' },
]

/**
 * Captures the current view and sends it to the image model with the references
 * that apply to this view (pinned on the saved view, or of the rooms it shows).
 */
export async function runAiRender(
  style = '', size = '1536x1024', quality = 'high', useRefs = true, detailed = true,
): Promise<{ image: string; refs: string[] }> {
  const [w, h] = size.split('x').map(Number)
  const st = useStore.getState()
  const active = activeReferences(st.scene, st.activeViewId)
  const visible = new Set(active.zones.map((z) => z.id))
  // Exact-object references, then the product illustrations of the objects in view, then style references.
  const { refs, imageOf, swatchOf } = planRenderRefs(st.scene, active, useIllustrations.getState().list, useRefs, (r) => refLabel(st.scene, r, visible))
  const details = detailed ? sceneDetails(st.scene, active, imageOf, swatchOf) : ''
  const shot = await fitImage(await viewportApi.capture(), w, h)
  const r = await api.aiRender(shot, style, size, quality, refs, details, renderMeta())
  // The server already saved it; add a small preview for the library grid.
  st.upsertMedia(r.media)
  makeThumb(r.image).then((thumb) => api.updateMedia(r.media.id, { thumb })).then((m) => useStore.getState().upsertMedia(m)).catch(() => {})
  return { image: r.image, refs: refs.map((x) => x.label) }
}

/**
 * Renders with a provider an extension added. The extension gets the captured view and the style text and returns a picture,
 * which is saved to the media library like any other render.
 */
export async function runProviderRender(ext: string, provider: string, style: string, size: string, quality: string): Promise<{ image: string }> {
  const [w, h] = size.split('x').map(Number)
  const shot = await fitImage(await viewportApi.capture(), w, h)
  const r = await useExtensions.getState().runProvider(ext, provider, { image: shot, prompt: style, size, width: w, height: h, quality })
  const [{ width, height }, thumb] = await Promise.all([imageSize(r.image), makeThumb(r.image)])
  const item = await api.addMedia(r.image, { kind: 'ai', width, height, ...renderMeta() }, thumb)
  useStore.getState().upsertMedia(item)
  return { image: r.image }
}
/** Camera and pinned view of the current shot, saved with each render. */
function renderMeta() {
  const st = useStore.getState()
  const view = st.scene.views?.find((v) => v.id === st.activeViewId)
  const camera = viewportApi.cameraState()
  return { ...(camera ? { camera } : {}), ...(view ? { viewName: view.name } : {}) }
}

/** Saves what the viewport shows (path-traced or edit view) to the media library. */
export async function saveViewToLibrary(): Promise<{ item: MediaItem; image: string }> {
  const st = useStore.getState()
  const pathtraced = st.renderMode === 'pathtrace'
  let image = await viewportApi.capture()
  // Photoreal renders are cropped to the output size (the frame guide shows the crop).
  if (pathtraced) {
    const [w, h] = st.renderSize.split('x').map(Number)
    image = await fitImage(image, w, h)
  }
  const [{ width, height }, thumb] = await Promise.all([imageSize(image), makeThumb(image)])
  const item = await api.addMedia(image, { kind: pathtraced ? 'pathtrace' : 'viewport', width, height, ...(pathtraced ? { samples: st.ptSamples, quality: st.pro.quality } : {}), ...renderMeta() }, thumb)
  st.upsertMedia(item)
  return { item, image }
}
