/**
 * Material previews: a small sphere rendered with the material (studio lights and reflections),
 * so a part's finish can be judged at a glance. One shared offscreen renderer; results are cached.
 */
import { useEffect, useState } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { makeMaterial, onTexturesChanged, stylesReady, useMaterials } from './materials'
import type { ResolvedStyle } from '../shared/schema'

let ctx: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; sphere: THREE.Mesh; floor: THREE.Mesh } | null = null
function setup() {
  if (ctx) return ctx
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(1)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.outputColorSpace = THREE.SRGBColorSpace
  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.9
  const key = new THREE.DirectionalLight('#ffffff', 1.6)
  key.position.set(-2, 3, 2.5)
  scene.add(key)
  // Sphere of 0.5 m radius: textures show at real scale (about 1.6 m around the visible half).
  const geo = new THREE.SphereGeometry(0.5, 64, 40)
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI, uv.getY(i) * Math.PI * 0.5)
  const sphere = new THREE.Mesh(geo)
  scene.add(sphere)
  // Soft contact shadow under the sphere.
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32)
  grad.addColorStop(0, 'rgba(0,0,0,0.45)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.5
  scene.add(floor)
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20)
  camera.position.set(0, 0.55, 2.05)
  camera.lookAt(0, -0.03, 0)
  return (ctx = { renderer, scene, camera, sphere, floor })
}

const cache = new Map<string, string>()
const keyOf = (st: ResolvedStyle, size: number) => `${size}|${JSON.stringify(st)}`
let queue = Promise.resolve()

/** PNG data URL of a sphere in this material. */
export function renderSphere(st: ResolvedStyle, size = 96): Promise<string> {
  const k = keyOf(st, size)
  const hit = cache.get(k)
  if (hit) return Promise.resolve(hit)
  // One at a time: the renderer and sphere are shared.
  const job = queue.then(async () => {
    const again = cache.get(k)
    if (again) return again
    const ready = await Promise.race([stylesReady([st]).then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 4000))])
    const { renderer, scene, camera, sphere } = setup()
    renderer.setSize(size, size, false)
    const m = makeMaterial(st)
    sphere.material = m
    renderer.render(scene, camera)
    const url = renderer.domElement.toDataURL('image/png')
    m.dispose()
    // Without its textures yet: show it, but render again next time.
    if (ready) cache.set(k, url)
    return url
  })
  queue = job.then(() => undefined, () => undefined)
  return job
}

/** Sphere preview of a style, re-rendered when it changes (debounced) or its textures arrive. */
export function useSphere(st: ResolvedStyle | null, size = 96, delay = 60) {
  const [url, setUrl] = useState<string | undefined>(() => (st ? cache.get(keyOf(st, size)) : undefined))
  const textures = useMaterials((s) => s.list)
  const [tick, setTick] = useState(0)
  useEffect(() => onTexturesChanged(() => setTick((n) => n + 1)), [])
  const key = st ? keyOf(st, size) : ''
  useEffect(() => {
    if (!st) return setUrl(undefined)
    const cached = cache.get(key)
    if (cached) return setUrl(cached)
    let alive = true
    const t = setTimeout(() => renderSphere(st, size).then((u) => alive && setUrl(u)).catch(() => {}), delay)
    return () => { alive = false; clearTimeout(t) }
  }, [key, textures, tick])
  return url
}
