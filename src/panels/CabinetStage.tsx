import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { Edges, Environment, Html, Lightformer, OrbitControls } from '@react-three/drei'
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import * as THREE from 'three'
import { sanitizeCabinet, type Item, type Vec3 } from '../../shared/schema'
import { bayGeometry, layoutOf, sameRef, type CabinetPart, type CabinetRef } from '../cabinet'
import { partStyle, type Role } from '../catalog'
import { showMenu3d, type MenuEntry } from '../contextMenu'
import { makeMaterial, partGeometry, useMaterials } from '../materials'
/** Where a point on the front of the cabinet lands: which bay, and the height as a fraction of the clear height. */
export interface StageApi { locate: (clientX: number, clientY: number) => { bay: number; position: number } | null }
export type StageView = { view: 'front' | 'angle' | 'top'; nonce: number }
/** What a click in the 3D view can select: a part, or a whole bay (a click on the empty inside of one). */
export type StageSel = CabinetRef | { type: 'bay'; bay: number }
/** The selection's top and bottom middle on screen (px inside the canvas), so floating tools can sit next to it. */
export interface StageAnchor { top: { x: number; y: number }; bottom: { x: number; y: number }; visible: boolean }
/** Looks at the cabinet from the front (or a three-quarter angle) and fits it in the view. */
function CameraRig({ size, cmd }: { size: Vec3; cmd: StageView }) {
  const { camera, controls, size: px, invalidate } = useThree()
  const [w, h, d] = size
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera
    const half = Math.tan((cam.fov * Math.PI) / 360)
    const dist = Math.max((h * 1.35) / (2 * half), (w * 1.5) / ((px.width / px.height) * 2 * half)) + d / 2
    const at = new THREE.Vector3(0, h * 0.5, 0)
    cam.position.copy(cmd.view === 'front' ? new THREE.Vector3(0, h * 0.52, dist) : cmd.view === 'top' ? new THREE.Vector3(0, h * 0.5 + dist * 0.95, dist * 0.42) : new THREE.Vector3(dist * 0.52, h * 0.66, dist * 0.82))
    cam.lookAt(at)
    const c = controls as unknown as { target: THREE.Vector3; update: () => void } | null
    if (c) { c.target.copy(at); c.update() }
    invalidate()
    // Fit again only when asked or when the cabinet changes size, not when the window resizes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cmd.view, cmd.nonce, w, h, d, !!controls])
  return null
}
interface SceneProps {
  item: Item; parts: CabinetPart[]; selected: CabinetRef | null
  onSelect: (r: StageSel | null) => void; onToggleDoor: (bay: number) => void
  onMove: (r: CabinetRef, position: number, bay: number) => void; onMoveWall: (index: number, x: number) => void; onDragEnd: () => void
  dims: boolean; api: MutableRefObject<StageApi | null>
  /** World points (top and bottom middle of the selection) to follow on screen. */
  anchor: { top: Vec3; bottom: Vec3 } | null; onAnchor: (a: StageAnchor | null) => void
  dropHint: { bay: number; y?: number } | null
  /** The bay selected as a whole, to outline it. */
  bayMark: number | null
  menuFor: (r: CabinetRef | null) => MenuEntry[]
}
function Scene({ item, parts, selected, onSelect, onToggleDoor, onMove, onMoveWall, onDragEnd, dims, api, anchor, onAnchor, dropHint, bayMark, menuFor, hover, setHover, setDragging }: SceneProps & {
  hover: CabinetRef | null; setHover: (r: CabinetRef | null) => void; setDragging: (v: boolean) => void
}) {
  const { camera, gl, invalidate, controls, size: px } = useThree()
  const [w, h, d] = item.size
  const cab = useMemo(() => sanitizeCabinet(item.cabinet), [item.cabinet])
  const g = useMemo(() => bayGeometry(item.size, cab), [item.size, cab])
  const lay = useMemo(() => layoutOf(item.size, cab), [item.size, cab])
  const t = cab.thickness, innerH = lay.carcass - 2 * t, yBase = lay.plinth + t
  const textures = useMaterials((s) => s.list)
  const roles = useMemo(() => [...new Set(parts.map((p) => p.c))] as Role[], [parts])
  const sets = useMemo(() => {
    const make = (tint: number) => Object.fromEntries(roles.map((r) => {
      const m = makeMaterial(partStyle(item, r))
      if (tint) { m.emissive = new THREE.Color('#2f7fd6'); m.emissiveIntensity = tint }
      return [r, m]
    })) as Record<Role, THREE.MeshPhysicalMaterial>
    return { base: make(0), hover: make(0.18), pick: make(0.3) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.color, item.material, item.parts, roles, textures])
  useEffect(() => () => { for (const set of Object.values(sets)) Object.values(set).forEach((m) => m.dispose()) }, [sets])
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 0, 1), -d / 2), [d])
  const hit = (clientX: number, clientY: number) => {
    const r = gl.domElement.getBoundingClientRect()
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera)
    const p = new THREE.Vector3()
    return ray.ray.intersectPlane(plane, p) ? p : null
  }
  const bayAt = (x: number) => { let b = 0; for (let i = 0; i < g.center.length; i++) if (x >= g.edge[i]) b = i; return b }
  const fraction = (y: number) => Math.max(0.02, Math.min(0.98, (y - yBase) / innerH))
  api.current = {
    locate: (x, y) => {
      const p = hit(x, y)
      if (!p || innerH <= 0 || p.x < -w / 2 + t || p.x > w / 2 - t || p.y < 0 || p.y > h) return null
      return { bay: bayAt(p.x), position: fraction(p.y) }
    },
  }
  const startDrag = (ref: CabinetRef, e: ThreeEvent<PointerEvent>) => {
    if (ref.type !== 'shelf' && ref.type !== 'interior' && ref.type !== 'wall') return
    setDragging(true)
    // Stop the orbit controls at once, before React turns them off, so the drag does not also turn the view.
    if (controls) (controls as unknown as { enabled: boolean }).enabled = false
    const move = (ev: PointerEvent) => {
      const p = hit(ev.clientX, ev.clientY)
      if (!p || innerH <= 0) return
      if (ref.type === 'wall') onMoveWall(ref.index, p.x)
      else onMove(ref, fraction(p.y), bayAt(p.x))
    }
    const up = () => { setDragging(false); onDragEnd(); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    e.stopPropagation()
  }
  // Follow the selection on screen. The canvas draws on demand, so this runs whenever the view or the selection changes.
  const last = useRef('')
  const project = (v: Vec3) => { const p = new THREE.Vector3(...v).project(camera); return { x: (p.x * 0.5 + 0.5) * px.width, y: (-p.y * 0.5 + 0.5) * px.height, z: p.z } }
  useFrame(() => {
    if (!anchor) { if (last.current) { last.current = ''; onAnchor(null) } return }
    const a = project(anchor.top), b = project(anchor.bottom)
    const key = `${Math.round(a.x)}:${Math.round(a.y)}:${Math.round(b.x)}:${Math.round(b.y)}`
    if (key === last.current) return
    last.current = key
    onAnchor({ top: { x: a.x, y: a.y }, bottom: { x: b.x, y: b.y }, visible: a.z < 1 && b.z < 1 })
  })
  useEffect(() => { last.current = ''; invalidate() }, [anchor, invalidate])
  const mm = (v: number) => Math.round(v * 1000)
  return (
    <>
      <hemisphereLight args={['#ffffff', '#cdbfae', 0.7]} />
      <directionalLight position={[w * 0.5, h * 2.4, d * 6]} intensity={1.7} castShadow shadow-mapSize={[2048, 2048]} shadow-radius={6} shadow-bias={-0.0004} shadow-normalBias={0.01}
        shadow-camera-left={-w * 1.2} shadow-camera-right={w * 1.2} shadow-camera-top={h * 1.4} shadow-camera-bottom={-h * 0.3} shadow-camera-near={0.1} shadow-camera-far={Math.max(12, h * 6 + d * 6)} />
      <directionalLight position={[-w * 2, h, d * 3]} intensity={0.5} />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={2.2} position={[0, 3, 4]} scale={[8, 3, 1]} />
        <Lightformer form="rect" intensity={1} position={[-4, 1.5, 1]} scale={[3, 4, 1]} rotation-y={Math.PI / 3} />
        <Lightformer form="rect" intensity={0.8} position={[4, 1.5, 1]} scale={[3, 4, 1]} rotation-y={-Math.PI / 3} />
      </Environment>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.001} receiveShadow><planeGeometry args={[40, 40]} /><shadowMaterial opacity={0.22} /></mesh>
      <gridHelper args={[8, 32, '#8a93a1', '#8a93a1']} position-y={-0.002} material-transparent material-opacity={0.12} />
      <group>
        {parts.map((p, i) => {
          const isPick = sameRef(p.ref, selected), isHover = !isPick && sameRef(p.ref, hover)
          const glassy = p.c === 'glass'
          const movable = p.ref && (p.ref.type === 'shelf' || p.ref.type === 'interior' || p.ref.type === 'wall')
          return (
            <mesh
              key={i}
              geometry={partGeometry(p.t, p.s)}
              material={(isPick ? sets.pick : isHover ? sets.hover : sets.base)[p.c]}
              position={p.p} scale={p.s} rotation={p.r ?? [0, 0, 0]}
              castShadow={!glassy && p.c !== 'glow'} receiveShadow
              onPointerOver={(e) => { e.stopPropagation(); if (p.ref && p.ref.type !== 'body') setHover(p.ref); gl.domElement.style.cursor = !movable ? 'pointer' : p.ref?.type === 'wall' ? 'ew-resize' : 'ns-resize' }}
              onPointerOut={() => { setHover(null); gl.domElement.style.cursor = '' }}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.stopPropagation()
                // The back, top and bottom of a bay belong to the bay: clicking inside selects it.
                if ((!p.ref || p.ref.type === 'body') && Math.abs(e.point.x) < w / 2 - t - 0.001 && e.point.y > lay.plinth + 0.001 && e.point.y < lay.plinth + lay.carcass) { onSelect({ type: 'bay', bay: bayAt(e.point.x) }); return }
                onSelect(p.ref ?? { type: 'body' } as CabinetRef); if (p.ref) startDrag(p.ref, e)
              }}
              onDoubleClick={(e) => { if (p.ref?.type === 'door') { e.stopPropagation(); onToggleDoor(p.ref.bay) } }}
              onContextMenu={(e) => { onSelect(p.ref ?? { type: 'body' } as CabinetRef); showMenu3d(e, () => menuFor(p.ref ?? { type: 'body' })) }}
            >
              {p.t === 'box' && !glassy && !p.fine && p.c !== 'glow' && <Edges threshold={20} color="#000000" opacity={0.28} transparent />}
            </mesh>
          )
        })}
      </group>
      {dropHint && g.center[dropHint.bay] !== undefined && (
        <>
          <mesh position={[g.center[dropHint.bay], yBase + innerH / 2, 0]} renderOrder={5} raycast={() => null}><boxGeometry args={[g.clear[dropHint.bay], innerH, d + 0.02]} /><meshBasicMaterial color="#2f7fd6" transparent opacity={0.16} depthWrite={false} /></mesh>
          {dropHint.y !== undefined && <mesh position={[g.center[dropHint.bay], yBase + dropHint.y * innerH, d / 2 + 0.01]} renderOrder={6}><boxGeometry args={[g.clear[dropHint.bay], 0.008, 0.02]} /><meshBasicMaterial color="#2f7fd6" depthTest={false} /></mesh>}
        </>
      )}
      {bayMark !== null && !dropHint && g.center[bayMark] !== undefined && (
        <mesh position={[g.center[bayMark], yBase + innerH / 2, 0]} renderOrder={4} raycast={() => null}>
          <boxGeometry args={[g.clear[bayMark], innerH, d + 0.01]} /><meshBasicMaterial color="#2f7fd6" transparent opacity={0.09} depthWrite={false} />
          <Edges color="#2f7fd6" />
        </mesh>
      )}
      {dims && (
        <>
          <Html position={[0, -0.07, d / 2]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}><span className="cab-dimtag">{mm(w)}</span></Html>
          <Html position={[-w / 2 - 0.09, h / 2, d / 2]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}><span className="cab-dimtag">{mm(h)}</span></Html>
          <Html position={[w / 2 + 0.09, 0.05, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}><span className="cab-dimtag">{mm(d)}</span></Html>
        </>
      )}
    </>
  )
}
export function CabinetStage(props: SceneProps & { cmd: StageView }) {
  const [hover, setHover] = useState<CabinetRef | null>(null)
  const [dragging, setDragging] = useState(false)
  const ctl = useRef(null)
  const { cmd, ...scene } = props
  return (
    <Canvas shadows="soft" dpr={[1, 2]} frameloop="demand" camera={{ position: [0, 1.2, 4], fov: 28, near: 0.05, far: 100 }} gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }} onPointerMissed={() => props.onSelect(null)}>
      <CameraRig size={props.item.size} cmd={cmd} />
      <Scene {...scene} hover={hover} setHover={setHover} setDragging={setDragging} />
      <OrbitControls ref={ctl} makeDefault enabled={!dragging} enableDamping={false} enablePan minDistance={0.6} maxDistance={20} maxPolarAngle={Math.PI * 0.5} mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }} />
    </Canvas>
  )
}
