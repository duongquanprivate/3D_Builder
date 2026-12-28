import { useEffect, useMemo, useRef } from 'react'
import { Edges, Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { editingCeiling, editingRoof, roofShown, useStore } from './store'
import { kelvinToHex } from './lighting'
import { roofBaseY, roofRect, roofShape, type RoofSolid } from '../shared/roof'
import type { RoofMaterial } from '../shared/schema'
import { ceilingSlabs, solidsGeometry, type Slab } from './roofGeo'
const BOX = new THREE.BoxGeometry(1, 1, 1)
const ROOF_LOOK: Record<RoofMaterial, { roughness: number; metalness: number }> = {
  tile: { roughness: 0.8, metalness: 0 }, metal: { roughness: 0.45, metalness: 0.6 }, concrete: { roughness: 0.95, metalness: 0 }, shingle: { roughness: 0.9, metalness: 0 },
}
const slabProps = (s: Slab) => ({ position: [s.x, s.y, s.z] as [number, number, number], scale: [Math.max(0.001, s.w), Math.max(0.001, s.h), Math.max(0.001, s.d)] as [number, number, number] })
/**
 * Gypsum ceilings. They hide when the camera is above the slab (so the room stays visible from outside)
 * and in half / down wall modes; path tracing shows them for interior shots.
 */
export function CeilingsView() {
  const scene = useStore((s) => s.scene)
  const mode = useStore((s) => s.renderMode)
  const wallMode = useStore((s) => s.wallMode)
  const ptCeiling = useStore((s) => s.ptCeiling)
  const editing = useStore(editingCeiling)
  const sel = useStore((s) => s.ceilingSel)
  const camera = useThree((s) => s.camera)
  const invalidate = useThree((s) => s.invalidate)
  const group = useRef<THREE.Group>(null)
  const H = scene.room.height
  useFrame(() => {
    const g = group.current
    if (!g) return
    const show = mode === 'pathtrace' ? ptCeiling : editing || ((wallMode === 'up' || wallMode === 'cutaway') && camera.position.y < H - 0.02)
    if (g.visible !== show) g.visible = show
  }, -2)
  useEffect(() => invalidate(), [scene.ceilings, wallMode, editing, sel, invalidate])
  const list = useMemo(() => (scene.ceilings ?? []).map((c) => ({ c, s: ceilingSlabs(c, scene) })), [scene.ceilings, scene.zones, scene.room])
  if (!list.length) return null
  const shadow = mode === 'pathtrace'
  return (
    <group ref={group}>
      {list.map(({ c, s }) => {
        // While editing, a lower level is tinted bluer and every plate is outlined, so the steps read from above.
        const drops = c.levels.map((l) => l.drop)
        const lo = Math.min(...drops), hi = Math.max(...drops)
        const tint = (lv?: number) => (editing && lv !== undefined && hi > lo ? new THREE.Color(c.color).lerp(new THREE.Color('#4da3ff'), ((c.levels[lv].drop - lo) / (hi - lo)) * 0.5) : new THREE.Color(c.color))
        const picked = sel === c.zoneId
        return (
          <group key={c.id} userData={{ ceiling: c.id }}>
            {s.plates.map((p, i) => (
              <mesh key={i} geometry={BOX} {...slabProps(p)} castShadow={shadow} receiveShadow raycast={() => null}>
                <meshStandardMaterial color={tint(p.lv)} roughness={0.92} />
                {editing && <Edges color={picked ? '#4da3ff' : '#5b6572'} />}
              </mesh>
            ))}
            {s.risers.map((p, i) => (
              <mesh key={`r${i}`} geometry={BOX} {...slabProps(p)} castShadow={shadow} receiveShadow raycast={() => null}>
                <meshStandardMaterial color={c.color} roughness={0.92} />
              </mesh>
            ))}
            {s.cove.map((p, i) => (
              <mesh key={`c${i}`} geometry={BOX} {...slabProps(p)} raycast={() => null}>
                <meshStandardMaterial color="#000000" emissive={kelvinToHex(c.coveKelvin ?? 3000)} emissiveIntensity={4} toneMapped={false} />
              </mesh>
            ))}
            {editing && picked && s.labels.map((l) => (
              <Html key={l.lv} center position={[l.x, l.y + 0.02, l.z]} className="build-label">{l.height.toFixed(2)} m</Html>
            ))}
          </group>
        )
      })}
    </group>
  )
}
/** Roofs on top of the walls. Hidden with half / down walls, and by the Roof switch. */
export function RoofsView() {
  const scene = useStore((s) => s.scene)
  const mode = useStore((s) => s.renderMode)
  const wallMode = useStore((s) => s.wallMode)
  const shown = useStore(roofShown)
  const editing = useStore(editingRoof)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [scene.roofs, shown, editing, wallMode, invalidate])
  const baseY = roofBaseY(scene)
  const key = JSON.stringify([scene.roofs, scene.zones, baseY, scene.walls?.map((w) => [w.start, w.end, w.thickness]), scene.room.width, scene.room.depth])
  const parts = useMemo(
    () => (scene.roofs ?? []).map((r) => {
      const shape = roofShape(r, roofRect(scene, r), baseY)
      const by = (role: RoofSolid['role']) => shape.solids.filter((s) => s.role === role)
      return { roof: r, roofGeo: solidsGeometry(by('roof')), infill: solidsGeometry(by('infill')), parapet: solidsGeometry(by('parapet')) }
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  )
  useEffect(() => () => parts.forEach((p) => { p.roofGeo.dispose(); p.infill.dispose(); p.parapet.dispose() }), [parts])
  const show = shown && (mode === 'pathtrace' || editing || wallMode === 'up' || wallMode === 'cutaway')
  if (!show || !parts.length) return null
  const shadow = mode === 'pathtrace'
  return (
    <group>
      {parts.map(({ roof, roofGeo, infill, parapet }) => (
        <group key={roof.id} userData={{ roof: roof.id }}>
          <mesh geometry={roofGeo} castShadow={shadow} receiveShadow raycast={() => null}><meshStandardMaterial color={roof.color} {...ROOF_LOOK[roof.material]} /></mesh>
          <mesh geometry={infill} castShadow={shadow} receiveShadow raycast={() => null}><meshStandardMaterial color={scene.room.wallColor} roughness={0.95} /></mesh>
          <mesh geometry={parapet} castShadow={shadow} receiveShadow raycast={() => null}><meshStandardMaterial color={roof.color} roughness={0.95} /></mesh>
        </group>
      ))}
    </group>
  )
}
