import { Suspense, useEffect, useMemo } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Bounds, OrbitControls, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { BUILDERS, partStyle } from '../catalog'
import { makeMaterial, partGeometry, useMaterials } from '../materials'
import type { Item } from '../../shared/schema'

function Studio() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl)
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = env
    scene.environmentIntensity = 0.8
    return () => { env.dispose(); pm.dispose() }
  }, [gl, scene])
  return null
}

function ProceduralModel({ item }: { item: Item }) {
  const textures = useMaterials((s) => s.list)
  const [w, h, d] = item.size
  const parts = useMemo(() => BUILDERS[item.kind as keyof typeof BUILDERS](w, h, d, { variant: item.variant }), [item.kind, w, h, d, item.variant])
  const mats = useMemo(() => {
    const m = new Map<string, THREE.MeshPhysicalMaterial>()
    for (const p of parts) if (!m.has(p.c)) m.set(p.c, makeMaterial(partStyle(item, p.c)))
    return m
  }, [parts, item, textures])
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats])
  return (
    <group position={[0, -h / 2, 0]}>
      {parts.map((p, i) => (
        <mesh key={i} geometry={partGeometry(p.t, p.s)} material={mats.get(p.c)} position={p.p} scale={p.s} rotation={p.r ?? [0, 0, 0]} castShadow />
      ))}
    </group>
  )
}

function GlbModel({ url }: { url: string }) {
  const gltf = useGLTF(url)
  const root = useMemo(() => {
    const c = gltf.scene.clone(true)
    const b = new THREE.Box3().setFromObject(c)
    const center = b.getCenter(new THREE.Vector3())
    c.position.sub(center)
    return c
  }, [gltf])
  return <primitive object={root} />
}

/** Turntable 3D preview of a library product (drag to orbit). */
export function ProductPreview({ item, glb }: { item?: Item; glb?: string }) {
  const key = glb ?? `${item?.kind}:${item?.variant ?? ''}:${item?.size.join('x')}`
  return (
    <Canvas key={key} className="product-canvas" camera={{ position: [2.2, 1.5, 2.6], fov: 32 }} gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }} dpr={[1, 2]}>
      <Studio />
      <directionalLight position={[3, 5, 4]} intensity={1.6} />
      <ambientLight intensity={0.3} />
      <Suspense fallback={null}>
        <Bounds fit clip observe margin={1.25}>
          {glb ? <GlbModel url={glb} /> : item ? <ProceduralModel item={item} /> : null}
        </Bounds>
      </Suspense>
      <OrbitControls makeDefault autoRotate autoRotateSpeed={1.2} enablePan={false} />
    </Canvas>
  )
}
