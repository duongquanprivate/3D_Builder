/**
 * Camera helpers for the Camera tab and the agent: photographer presets (eye level, room corners),
 * and batch rendering of saved cameras with the path tracer and/or the AI renderer.
 */
import { useStore, type BatchJob } from './store'
import { nextFrames as nextFramesLimited } from './frames'
import { viewportApi } from './Viewport'
import { goToView } from './references'
import { runAiRender, saveViewToLibrary } from './render'
import type { SavedView, Zone } from '../shared/schema'

export const LENS_PRESETS = [
  { mm: 16, label: 'Ultra wide', hint: 'Small rooms, bathrooms' },
  { mm: 24, label: 'Wide', hint: 'Classic interior shot' },
  { mm: 35, label: 'Natural', hint: 'Close to what the eye sees' },
  { mm: 50, label: 'Detail', hint: 'Vignettes, a corner' },
  { mm: 85, label: 'Close-up', hint: 'Materials and details' },
]

const r3 = (n: number) => Math.round(n * 1000) / 1000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const frames = (n = 2) => nextFramesLimited(n)

/** Moves the camera to an exact pose. */
export function setPose(position: [number, number, number], target: [number, number, number]) {
  useStore.getState().setCamera({ view: 'pose', position: position.map(r3) as any, target: target.map(r3) as any })
}

/** Camera at a person's eye height (default 1.5 m), looking level: straight verticals, like interior photography. */
export function eyeLevel(height = 1.5) {
  const cam = viewportApi.cameraState()
  if (!cam) return
  const [px, , pz] = cam.position
  const [tx, , tz] = cam.target
  // Keep the direction on the floor; if the camera looked straight down, look along -z.
  const flat = Math.hypot(tx - px, tz - pz) < 0.2 ? [px, pz - 2] : [tx, tz]
  setPose([px, height, pz], [flat[0], height - 0.05, flat[1]])
}

/** Corner shot of a room: from inside one corner at eye level, looking at the opposite corner. */
export function cornerShot(zone: Zone, corner: 0 | 1 | 2 | 3, height = 1.5) {
  const [cx, cz] = zone.center
  const sx = corner === 0 || corner === 3 ? -1 : 1
  const sz = corner < 2 ? -1 : 1
  const inset = Math.min(0.35, zone.width * 0.12, zone.depth * 0.12)
  const px = cx + sx * (zone.width / 2 - inset), pz = cz + sz * (zone.depth / 2 - inset)
  // Aim a little past the center toward the far corner.
  const tx = cx - sx * zone.width * 0.15, tz = cz - sz * zone.depth * 0.15
  setPose([px, height, pz], [tx, height - 0.25, tz])
}

/** Raises or lowers the camera, keeping where it looks. */
export function setHeight(height: number) {
  const cam = viewportApi.cameraState()
  if (!cam) return
  const dy = height - cam.position[1]
  setPose([cam.position[0], height, cam.position[2]], [cam.target[0], cam.target[1] + dy * 0.85, cam.target[2]])
}

/** Makes the camera look level (no tilt), so vertical lines stay vertical. */
export function levelCamera() {
  const cam = viewportApi.cameraState()
  if (!cam) return
  setPose(cam.position, [cam.target[0], cam.position[1] - 0.05, cam.target[2]])
}

// ---------- Batch render ----------

export interface BatchOptions {
  ai: boolean
  pathtrace: boolean
  style?: string
  quality?: string
  /** Path tracing samples per camera. */
  samples?: number
}

const patchJob = (i: number, patch: Partial<BatchJob>) => {
  const b = useStore.getState().batch
  if (!b) return
  useStore.getState().setBatch({ ...b, jobs: b.jobs.map((j, k) => (k === i ? { ...j, ...patch } : j)) })
}

async function pathTraceShot(samples: number) {
  const st = useStore.getState()
  st.setPtTarget(samples)
  st.setPtSamples(0)
  if (st.renderMode !== 'pathtrace') st.setRenderMode('pathtrace')
  // Wait until the tracer restarted for this camera, then until it reaches the target.
  await sleep(600)
  const start = Date.now()
  while (useStore.getState().ptSamples < samples) {
    if (useStore.getState().batch?.cancel) throw new Error('Cancelled')
    if (useStore.getState().renderMode !== 'pathtrace') throw new Error('Path tracing was stopped')
    if (Date.now() - start > 10 * 60_000) break
    await sleep(400)
  }
  const { item } = await saveViewToLibrary()
  return item.id
}

/** Renders each saved camera in turn (path traced and/or AI). Results go to the media library. */
export async function runBatch(views: SavedView[], opts: BatchOptions) {
  const st = useStore.getState()
  if (st.batch?.running) throw new Error('A batch render is already running')
  if (!views.length) throw new Error('Pick at least one saved camera')
  if (!opts.ai && !opts.pathtrace) throw new Error('Pick a render type')
  const jobs: BatchJob[] = views.flatMap((v) => [
    ...(opts.pathtrace ? [{ viewId: v.id, kind: 'pathtrace' as const, status: 'queued' as const }] : []),
    ...(opts.ai ? [{ viewId: v.id, kind: 'ai' as const, status: 'queued' as const }] : []),
  ])
  st.setBatch({ jobs, running: true })
  const results: { view: string; kind: string; ok: boolean; error?: string; mediaId?: string }[] = []
  try {
    for (let i = 0; i < jobs.length; i++) {
      if (useStore.getState().batch?.cancel) break
      const job = jobs[i]
      const view = views.find((v) => v.id === job.viewId)!
      patchJob(i, { status: 'running' })
      try {
        // Edit mode for the AI shot (it captures the edit view); the tracer restarts per camera anyway.
        if (job.kind === 'ai' && useStore.getState().renderMode !== 'edit') useStore.getState().setRenderMode('edit')
        goToView(view)
        await frames(3)
        await sleep(150)
        let mediaId: string | undefined
        if (job.kind === 'pathtrace') mediaId = await pathTraceShot(opts.samples ?? 256)
        else {
          await runAiRender(opts.style ?? '', useStore.getState().renderSize, opts.quality ?? 'high', true, true)
          mediaId = useStore.getState().media[0]?.id
        }
        patchJob(i, { status: 'done', mediaId })
        results.push({ view: view.name, kind: job.kind, ok: true, mediaId })
      } catch (e: any) {
        patchJob(i, { status: 'failed', error: e.message })
        results.push({ view: view.name, kind: job.kind, ok: false, error: e.message })
      }
    }
  } finally {
    if (useStore.getState().renderMode === 'pathtrace') useStore.getState().setRenderMode('edit')
    const b = useStore.getState().batch
    if (b) useStore.getState().setBatch({ ...b, running: false, cancel: false })
  }
  return results
}

export function cancelBatch() {
  const b = useStore.getState().batch
  if (b?.running) useStore.getState().setBatch({ ...b, cancel: true })
}
