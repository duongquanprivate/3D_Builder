import * as THREE from 'three'
import type { SceneData, Zone } from '../shared/schema'

export type CameraView = 'fit' | 'plan' | 'item' | 'zone' | 'orbit' | 'pose'

/**
 * A camera request. Angles in degrees.
 * azimuth: 0 = camera on the front (+z) side looking toward -z, 90 = on the +x side.
 * elevation: 0 = level, 90 = straight down.
 */
export interface CameraSpec {
  view: CameraView
  item_id?: string
  /** Zone id or name (case-insensitive). */
  zone?: string
  azimuth?: number
  elevation?: number
  /** Meters from the target; omitted = fit the subject. */
  distance?: number
  target?: [number, number, number]
  /** For view "pose": exact camera position (with target). */
  position?: [number, number, number]
}

export interface Pose { position: THREE.Vector3; target: THREE.Vector3 }

export function sceneBounds(scene: SceneData) {
  const b = new THREE.Box3()
  const { width: W, depth: D, height: H } = scene.room
  if (scene.walls?.length) {
    for (const w of scene.walls) {
      b.expandByPoint(new THREE.Vector3(w.start[0], 0, w.start[1]))
      b.expandByPoint(new THREE.Vector3(w.end[0], w.height, w.end[1]))
    }
  } else {
    b.set(new THREE.Vector3(-W / 2, 0, -D / 2), new THREE.Vector3(W / 2, H, D / 2))
  }
  return b
}

export function findZone(scene: SceneData, key?: string): Zone | undefined {
  if (!key) return undefined
  const k = key.trim().toLowerCase()
  return scene.zones?.find((z) => z.id.toLowerCase() === k) ?? scene.zones?.find((z) => z.name.toLowerCase() === k)
    ?? scene.zones?.find((z) => z.name.toLowerCase().includes(k))
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function dirFrom(azimuthDeg: number, elevationDeg: number) {
  const az = THREE.MathUtils.degToRad(azimuthDeg)
  const el = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(elevationDeg, 2, 89.9))
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
}

/** Distance at which a sphere of this radius fills the view. */
function fitDistance(radius: number, camera: THREE.PerspectiveCamera) {
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
  return (radius / Math.sin(Math.atan(t * Math.min(1, camera.aspect)))) * 1.02
}

/** Where the camera should be for a request. Returns null if the subject does not exist. */
export function computePose(spec: CameraSpec, scene: SceneData, camera: THREE.PerspectiveCamera): Pose | null {
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
  const b = sceneBounds(scene)
  const center = b.getCenter(new THREE.Vector3())
  const size = b.getSize(new THREE.Vector3())

  if (spec.view === 'pose') {
    if (!spec.position?.every(finite) || !spec.target?.every(finite)) return null
    return { position: new THREE.Vector3(...spec.position), target: new THREE.Vector3(...spec.target) }
  }

  if (spec.view === 'plan') {
    // Looking down: screen height shows z, screen width shows x. Fit the wall tops, which are closest.
    const d = Math.max(size.z / 2 / t, size.x / 2 / (t * camera.aspect)) * 1.3 + size.y
    const target = new THREE.Vector3(center.x, 0, center.z)
    return { target, position: target.clone().add(new THREE.Vector3(0, d, 0.001)) }
  }

  // Subject: an item, a zone, or the whole scene.
  let target: THREE.Vector3
  let radius: number
  let az = 32
  let el = 38
  if (spec.view === 'item') {
    const it = scene.items.find((i) => i.id === spec.item_id)
    if (!it) return null
    target = new THREE.Vector3(it.position[0], it.position[1] + it.size[1] / 2, it.position[2])
    radius = Math.max(new THREE.Vector3(...it.size).length() / 2, 0.6) * 1.6
    // Default: from the item's front, high enough to see over walls between rooms.
    az = it.rotationY
    el = 55
  } else if (spec.view === 'zone') {
    const z = findZone(scene, spec.zone)
    if (!z) return null
    const h = scene.room.height
    target = new THREE.Vector3(z.center[0], 0.5, z.center[1])
    // Frame the floor area tightly and look from high up, so this room (not its neighbors) fills the shot.
    radius = Math.hypot(z.width, z.depth) / 2 * 0.95 + h * 0.15
    el = 62
  } else {
    target = new THREE.Vector3(center.x, Math.min(1, size.y / 3), center.z)
    radius = size.length() / 2
  }

  if (spec.target && spec.target.every(finite)) target = new THREE.Vector3(...spec.target)
  if (finite(spec.azimuth)) az = spec.azimuth
  if (finite(spec.elevation)) el = spec.elevation
  const d = finite(spec.distance) && spec.distance > 0.2 ? Math.min(spec.distance, 200) : fitDistance(radius, camera)
  return { target, position: target.clone().addScaledVector(dirFrom(az, el), d) }
}

/** Describes the current camera in the same terms as CameraSpec (for the agent). */
export function describePose(position: THREE.Vector3, target: THREE.Vector3) {
  const v = position.clone().sub(target)
  const d = v.length()
  const r = (n: number) => Math.round(n * 100) / 100
  return {
    azimuth: r(((THREE.MathUtils.radToDeg(Math.atan2(v.x, v.z)) % 360) + 360) % 360),
    elevation: r(THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(v.y / d, -1, 1)))),
    distance: r(d),
    target: [r(target.x), r(target.y), r(target.z)] as [number, number, number],
  }
}
