import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { Edges, GizmoHelper, GizmoViewport, Grid, Line, OrbitControls, TransformControls } from '@react-three/drei'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { useStore } from '../store'
import { zoneMaterials } from '../modelFaces'
import { useCollections } from '../objects'
import { downscaleImage } from '../references'
import { setPartState } from '../modelStudio'
import { ctx, ctxArea, showMenu3d } from '../contextMenu'
import { faceMenu, materialMenu, partMenu, studioMenu } from '../menusModel'
import { GettingStarted, SelectPrompt, StartersIfHidden, TabGuide } from './studioGuide'
import { FinderButton, Help, ToolFinder, Tabs, useFinderKeys, useTab } from './studioUi'
import { Num, Row, Sec } from './ModelTools'
import { PipingSection, SeamSection, ZonesSection } from './ModelDetail'
import { RimShapeSection } from './ModelRim'
import { LatticeHandles, SoftGridSection } from './ModelLattice'
import { SculptEditor, SculptOverlay, SculptPanel, enterSculpt, exitSculpt, sculptActive, useSculpt } from './ModelSculpt'
import { useLattice } from '../modelLattice'
import type { Score } from '../modelCompare'
import { LoftEditSection, RimCurveSection } from './ModelTools'
import { CushionBuilder, FitInsideSection, AlignSection, CopiesSection, LegFitSection, CutSection, DeformSection, FitSection, GroupsSection, ImportExportSection, LoopCutSection, PartStateSection, SnapSection, TextureDirectionSection, HistorySection, LoftSweepBuilders, MeshToolsSection, MoveSelectionSection, SelectSection, ShapeBuilders, SizeFloorSection, SubdivideSection } from './ModelTools'
import { Icon } from '../icons'
import { AgentDock } from './AgentDock'
import { MaterialEditorBody, Sphere } from './MaterialEditor'
import { makeMaterial, onTexturesChanged, applyStyle, useMaterials } from '../materials'
import { deleteFaces, relax, solidify, subdivide } from '../modelMesh'
import {
  SHAPES, SHAPE_ORDER, snapCandidate, addPart, addSlot, booleanParts, closeModelMode, commit, convertToMesh, dropToFloor, duplicateParts, editMesh, extrudeFaces,
  faceVerts, insetFaces, mirrorParts, modelBounds, moveVertices, newModel, partGeometry, polyToGeometry, redo, removeParts, removeSlot,
  compareWithReference, renameSlot, saveModel, setAdvanced, setRefImage, setSlotStyle, setStudio, studioApi, undo, updatePart, useStudio, type MPart, type RefView, type Shape,
} from '../modelStudio'
import type { Vec3 } from '../../shared/schema'
import { confirmDialog } from '../dialogs'

const DEG = Math.PI / 180
const SHAPE_ICONS: Record<Shape, () => JSX.Element> = {
  box: Icon.box, cylinder: Icon.cylinder, sphere: Icon.sphere, cone: Icon.cone, torus: Icon.torus, tube: Icon.tube, wedge: Icon.wedge,
  plane: Icon.planeShape, extrude: Icon.pen, lathe: Icon.lathe, mesh: Icon.cube,
}


// ---------- Canvas ----------
function StudioEnv() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const invalidate = useThree((s) => s.invalidate)
  const light = useStudio((s) => s.lightForce)
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl)
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = env
    return () => { env.dispose(); pm.dispose() }
  }, [gl, scene])
  // Picture light settings change the reflections and the background only while a picture is taken.
  useEffect(() => {
    scene.environmentIntensity = light?.environment ?? 0.75
    scene.background = new THREE.Color(light?.background ?? '#2a2e35')
    invalidate()
  }, [scene, light, invalidate])
  useEffect(() => onTexturesChanged(() => invalidate()), [invalidate])
  return null
}

/** One material per slot, kept in sync with the slot styles. */
function useSlotMaterials() {
  const materials = useStudio((s) => s.doc.materials)
  const textures = useMaterials((s) => s.list)
  const cache = useRef(new Map<string, THREE.MeshPhysicalMaterial>())
  return useMemo(() => {
    const out = new Map<string, THREE.MeshPhysicalMaterial>()
    for (const [name, st] of Object.entries(materials)) {
      let m = cache.current.get(name)
      if (!m) m = makeMaterial(st)
      else applyStyle(m, st)
      out.set(name, m)
    }
    cache.current = out
    return out
  }, [materials, textures])
}

const GHOST = new THREE.MeshBasicMaterial({ color: '#7fb3ff', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide })
function PartMesh({ part, mat, mats, selected, faceMode }: { part: MPart; mat?: THREE.Material; mats?: Map<string, THREE.Material>; selected: boolean; faceMode: boolean }) {
  const geo = partGeometry(part)
  // Faces with their own material slot (inner and outer skin of a shell) draw with that slot's material.
  const material = part.reference ? GHOST : mat && mats ? zoneMaterials(geo, (slot) => mats.get(slot), mat) : mat
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    const st = useStudio.getState()
    if (st.tool === 'draw') return
    e.stopPropagation()
    if (sculptActive()) return
    if (faceMode && selected && part.mesh) {
      const map: number[] | undefined = (e.object as THREE.Mesh).geometry.userData.triFace
      const fi = e.faceIndex != null && map ? map[e.faceIndex] : undefined
      if (fi === undefined) return
      const cur = st.selFaces
      setStudio({ selFaces: e.nativeEvent.shiftKey ? (cur.includes(fi) ? cur.filter((x) => x !== fi) : [...cur, fi]) : [fi] })
      return
    }
    if (st.mode !== 'object' && st.selected[0] !== part.id) setStudio({ mode: 'object', selVerts: [], selFaces: [] })
    const sel = e.nativeEvent.shiftKey ? (st.selected.includes(part.id) ? st.selected.filter((x) => x !== part.id) : [...st.selected, part.id]) : [part.id]
    setStudio({ selected: sel, selVerts: [], selFaces: [] })
  }
  return (
    <mesh name={part.id} geometry={geo} material={material} position={part.position} rotation={[part.rotation[0] * DEG, part.rotation[1] * DEG, part.rotation[2] * DEG]}
      scale={part.scale} castShadow={!part.reference} receiveShadow={!part.reference} onClick={onClick}
      onDoubleClick={(e) => { if (useStudio.getState().tool === 'draw' || part.locked || part.reference) return; e.stopPropagation(); enterSculpt(part.id) }}
      onContextMenu={(e) => { if (useStudio.getState().tool === 'draw') return; showMenu3d(e, () => (faceMode && selected && part.mesh && useStudio.getState().selFaces.length ? faceMenu(part.id) : partMenu(part.id))) }} raycast={part.locked ? () => null : undefined} renderOrder={part.reference ? 2 : 0}>
      {selected && <Edges color="#4da3ff" threshold={25} />}
    </mesh>
  )
}

/** A dot where the part being dragged snapped to another part. */
function SnapMarker() {
  const g = useStudio((s) => s.snapGuide)
  if (!g) return null
  return <mesh position={g} renderOrder={10}><sphereGeometry args={[0.012, 16, 12]} /><meshBasicMaterial color="#ffb020" depthTest={false} /></mesh>
}
/** Gizmo for the selected part(s) in object mode. Several parts move together. */
function PartGizmo() {
  const selected = useStudio((s) => s.selected)
  const parts = useStudio((s) => s.doc.parts)
  const gizmo = useStudio((s) => s.gizmo)
  const snap = useStudio((s) => s.snap)
  const snapParts = useStudio((s) => s.snapParts)
  const scene = useThree((s) => s.scene)
  const pivot = useRef<THREE.Object3D>(new THREE.Object3D())
  const last = useRef(new THREE.Vector3())
  const sel = parts.filter((p) => selected.includes(p.id) && !p.hidden && !p.locked)
  const single = sel.length === 1 ? sel[0] : null
  const target = single ? scene.getObjectByName(single.id) : null
  // Several parts: a pivot at their center (move only).
  const center = useMemo(() => {
    const c = new THREE.Vector3()
    sel.forEach((p) => c.add(new THREE.Vector3(...p.position)))
    return sel.length ? c.multiplyScalar(1 / sel.length) : c
  }, [sel.map((p) => p.position.join()).join('|')])
  useEffect(() => { pivot.current.position.copy(center); last.current.copy(center) }, [center])
  if (!sel.length) return null
  if (single && target) {
    return (
      <TransformControls object={target} mode={gizmo} size={0.8}
        translationSnap={snap ? 0.01 : null} rotationSnap={snap ? 15 * DEG : null} scaleSnap={snap ? 0.05 : null}
        onMouseUp={() => setStudio({ snapGuide: null })}
        onObjectChange={() => {
          const o = target
          // Snap to the boxes of the other parts (centers, sides, corners) when close.
          if (snapParts && gizmo === 'translate') {
            o.updateMatrixWorld(true)
            const hit = snapCandidate(new THREE.Box3().setFromObject(o), [single.id])
            if (hit) { o.position.add(hit.delta); o.updateMatrixWorld(true); setStudio({ snapGuide: [hit.at.x, hit.at.y, hit.at.z] }) } else if (useStudio.getState().snapGuide) setStudio({ snapGuide: null })
          }
          const r = (n: number) => Math.round(n * 10000) / 10000
          updatePart(single.id, {
            position: [r(o.position.x), r(o.position.y), r(o.position.z)],
            rotation: [r(o.rotation.x / DEG), r(o.rotation.y / DEG), r(o.rotation.z / DEG)],
            scale: [r(Math.max(0.01, o.scale.x)), r(Math.max(0.01, o.scale.y)), r(Math.max(0.01, o.scale.z))],
          }, `xform:${single.id}`)
        }} />
    )
  }
  return (
    <>
      <primitive object={pivot.current} />
      <TransformControls object={pivot.current} mode="translate" size={0.8} translationSnap={snap ? 0.01 : null}
        onMouseDown={() => last.current.copy(pivot.current.position)}
        onObjectChange={() => {
          const d = pivot.current.position.clone().sub(last.current)
          last.current.copy(pivot.current.position)
          if (d.lengthSq() < 1e-12) return
          const ids = new Set(selected)
          commit((doc) => ({ ...doc, parts: doc.parts.map((p) => (ids.has(p.id) ? { ...p, position: [p.position[0] + d.x, p.position[1] + d.y, p.position[2] + d.z].map((n) => Math.round(n * 10000) / 10000) as Vec3 } : p)) }), 'xform:multi')
        }} />
    </>
  )
}

/** Vertex and face editing of one mesh part (advanced mode). */
function MeshEditor({ part }: { part: MPart }) {
  const mode = useStudio((s) => s.mode)
  const selVerts = useStudio((s) => s.selVerts)
  const selFaces = useStudio((s) => s.selFaces)
  const snap = useStudio((s) => s.snap)
  const pivot = useRef(new THREE.Object3D())
  const last = useRef(new THREE.Vector3())
  const m = part.mesh!
  const matrix = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(...part.position)
    o.rotation.set(part.rotation[0] * DEG, part.rotation[1] * DEG, part.rotation[2] * DEG)
    o.scale.set(...part.scale)
    o.updateMatrixWorld(true)
    return o.matrixWorld.clone()
  }, [part.position, part.rotation, part.scale])
  const moving = mode === 'vertex' ? selVerts : mode === 'face' ? faceVerts(m, selFaces) : []
  const center = useMemo(() => {
    const c = new THREE.Vector3()
    moving.forEach((i) => c.add(new THREE.Vector3(...m.v[i])))
    return moving.length ? c.multiplyScalar(1 / moving.length).applyMatrix4(matrix) : c
  }, [moving.join(), m, matrix])
  useEffect(() => { pivot.current.position.copy(center); last.current.copy(center) }, [center])
  const overlay = useMemo(() => (mode === 'face' && selFaces.length ? polyToGeometry({ v: m.v, f: selFaces.map((f) => m.f[f]).filter(Boolean) }) : null), [mode, selFaces, m])
  const dot = useMemo(() => new THREE.SphereGeometry(1, 8, 6), [])
  const radius = useMemo(() => {
    const b = new THREE.Box3().setFromPoints(m.v.map((v) => new THREE.Vector3(...v)))
    return Math.max(0.004, Math.min(0.015, b.getSize(new THREE.Vector3()).length() * 0.012))
  }, [m])
  return (
    <>
      {mode === 'vertex' && (
        <group matrixAutoUpdate={false} matrix={matrix}>
          {m.v.slice(0, 3000).map((v, i) => (
            <mesh key={i} geometry={dot} position={v} scale={radius / Math.max(...part.scale.map(Math.abs), 0.01)}
              onClick={(e) => { e.stopPropagation(); setStudio({ selVerts: e.nativeEvent.shiftKey ? (selVerts.includes(i) ? selVerts.filter((x) => x !== i) : [...selVerts, i]) : [i] }) }}>
              <meshBasicMaterial color={selVerts.includes(i) ? '#ffb020' : '#4da3ff'} depthTest={false} />
            </mesh>
          ))}
        </group>
      )}
      {overlay && (
        <mesh geometry={overlay} matrixAutoUpdate={false} matrix={matrix} renderOrder={2}>
          <meshBasicMaterial color="#ffb020" transparent opacity={0.45} depthTest={false} side={THREE.DoubleSide} />
        </mesh>
      )}
      {moving.length > 0 && (
        <>
          <primitive object={pivot.current} />
          <TransformControls object={pivot.current} mode="translate" size={0.7} translationSnap={snap ? 0.005 : null}
            onMouseDown={() => last.current.copy(pivot.current.position)}
            onObjectChange={() => {
              const dWorld = pivot.current.position.clone().sub(last.current)
              last.current.copy(pivot.current.position)
              if (dWorld.lengthSq() < 1e-12) return
              // World offset -> the part's own space (undo rotation and scale).
              const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(part.rotation[0] * DEG, part.rotation[1] * DEG, part.rotation[2] * DEG))
              const d = dWorld.applyQuaternion(q.invert()).divide(new THREE.Vector3(...part.scale))
              moveVertices(part.id, moving, [d.x, d.y, d.z])
            }} />
        </>
      )}
    </>
  )
}

/** Click on the floor (or the front plane) to draw an outline / profile. */
function DrawLayer() {
  const tool = useStudio((s) => s.tool)
  const kind = useStudio((s) => s.drawKind)
  const plane = useStudio((s) => (s.drawKind === 'lathe' ? 'front' : s.drawPlane))
  const draft = useStudio((s) => s.draft)
  const snap = useStudio((s) => s.snap)
  const [hover, setHover] = useState<[number, number] | null>(null)
  if (tool !== 'draw') return null
  const step = snap ? 0.01 : 0.001
  const q = (n: number) => Math.round(n / step) * step
  const to3 = ([a, b]: [number, number]): [number, number, number] => (plane === 'floor' ? [a, 0.002, b] : [a, b, 0.002])
  const pick = (e: ThreeEvent<PointerEvent | MouseEvent>): [number, number] => {
    const p = e.point
    const pt: [number, number] = plane === 'floor' ? [q(p.x), q(p.z)] : [q(kind === 'lathe' ? Math.max(0, p.x) : p.x), q(p.y)]
    return pt
  }
  const near = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.025
  const pts = hover ? [...draft, hover] : draft
  return (
    <>
      <mesh rotation={plane === 'floor' ? [-Math.PI / 2, 0, 0] : [0, 0, 0]} position={[0, plane === 'floor' ? 0 : 1, 0]}
        onPointerMove={(e) => { e.stopPropagation(); setHover(pick(e)) }}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          e.stopPropagation()
          const p = pick(e)
          if (kind === 'extrude' && draft.length >= 3 && near(p, draft[0])) return finishDraw()
          if (draft.length && near(p, draft[draft.length - 1])) return
          setStudio({ draft: [...draft, p] })
        }}
        onDoubleClick={(e) => { e.stopPropagation(); finishDraw() }}>
        <planeGeometry args={[20, 20]} />
        <meshBasicMaterial transparent opacity={plane === 'front' ? 0.06 : 0} color="#4da3ff" side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {kind === 'lathe' && <Line points={[[0, -5, 0.002], [0, 5, 0.002]]} color="#ffb020" dashed dashSize={0.03} gapSize={0.02} lineWidth={1} />}
      {pts.length > 1 && <Line points={pts.map(to3)} color="#4da3ff" lineWidth={2} />}
      {kind === 'extrude' && draft.length >= 3 && hover && near(hover, draft[0]) && <Line points={[to3(hover), to3(draft[0])]} color="#ffb020" lineWidth={2} />}
      {pts.map((p, i) => (
        <mesh key={i} position={to3(p)}>
          <sphereGeometry args={[i === 0 ? 0.012 : 0.008, 10, 8]} />
          <meshBasicMaterial color={i === 0 ? '#ffb020' : '#4da3ff'} depthTest={false} />
        </mesh>
      ))}
    </>
  )
}
/** Turns the drawn points into an extruded or lathed part. */
export function finishDraw() {
  const st = useStudio.getState()
  const pts = st.draft
  if (st.drawKind === 'extrude') {
    if (pts.length < 3) return cancelDraw()
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length
    const local = pts.map(([a, b]) => [a - cx, b - cy] as [number, number])
    const depth = 0.05
    if (st.drawPlane === 'floor') addPart('extrude', { points: local, plane: 'floor', params: { depth }, position: [cx, depth / 2, cy] })
    else addPart('extrude', { points: local, plane: 'front', params: { depth }, position: [cx, cy, 0] })
  } else {
    if (pts.length < 2) return cancelDraw()
    const ys = pts.map((p) => p[1])
    const mid = (Math.min(...ys) + Math.max(...ys)) / 2
    addPart('lathe', { points: pts, position: [0, mid, 0] })
  }
  setStudio({ tool: 'select', draft: [] })
}
export function cancelDraw() { setStudio({ tool: 'select', draft: [] }) }
export function startDraw(kind: 'extrude' | 'lathe', plane: 'floor' | 'front' = 'floor') {
  setStudio({ tool: 'draw', drawKind: kind, drawPlane: kind === 'lathe' ? 'front' : plane, draft: [], selected: [], mode: 'object', view: { name: kind === 'lathe' || plane === 'front' ? 'front' : 'top', nonce: Date.now() } })
}

/**
 * Draws a measuring grid over a picture of the model: lines every `step` meters on the plane through the model's center
 * (front: x-y, side: z-y, top: x-z; 3D view: the floor), labeled in centimeters, plus the overall size.
 */
function drawMeasureGrid(ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, w: number, h: number, view: 'front' | 'side' | 'top' | 'iso', box: THREE.Box3, stepIn: number | true) {
  if (box.isEmpty()) return
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3())
  const big = Math.max(size.x, size.y, size.z)
  const steps = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1]
  const step = stepIn === true ? steps.find((s) => big / s <= 14) ?? 1 : stepIn
  const ax = view === 'front' ? ['x', 'y'] : view === 'side' ? ['z', 'y'] : ['x', 'z']
  const lo = (k: string) => Math.floor(((view === 'iso' ? Math.min(box.min.getComponent('xyz'.indexOf(k)), -0) : box.min.getComponent('xyz'.indexOf(k))) - step) / step) * step
  const hi = (k: string) => Math.ceil((box.max.getComponent('xyz'.indexOf(k)) + step) / step) * step
  const depth = view === 'front' ? c.z : view === 'side' ? c.x : view === 'top' ? 0 : 0
  const pt = (a: number, b: number) => {
    const v = new THREE.Vector3()
    if (view === 'front') v.set(a, b, depth); else if (view === 'side') v.set(depth, b, a); else v.set(a, depth, b)
    v.project(camera)
    return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h] as const
  }
  ctx.save()
  ctx.font = '11px sans-serif'
  const [A, B] = ax
  const a0 = lo(A), a1 = hi(A), b0 = view === 'iso' ? lo('z') : lo(B), b1 = hi(B)
  const major = Math.round(step * 1000) % 100 === 0 ? 1 : 5
  for (let a = a0, i = 0; a <= a1 + 1e-9; a += step, i++) {
    const [x0, y0] = pt(a, b0), [x1, y1] = pt(a, b1)
    const isMajor = Math.abs(Math.round(a / step) % major) < 1e-9
    ctx.strokeStyle = Math.abs(a) < 1e-9 ? 'rgba(220,60,60,.85)' : isMajor ? 'rgba(20,90,200,.5)' : 'rgba(20,90,200,.22)'
    ctx.lineWidth = Math.abs(a) < 1e-9 ? 1.5 : 1
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke()
    if (isMajor || step >= 0.1) { ctx.fillStyle = 'rgba(10,50,140,.95)'; ctx.fillText(`${Math.round(a * 100)}`, Math.min(w - 24, Math.max(2, x0 + 2)), Math.min(h - 3, Math.max(11, Math.max(y0, y1) - 3))) }
  }
  for (let b = b0; b <= b1 + 1e-9; b += step) {
    const [x0, y0] = pt(a0, b), [x1, y1] = pt(a1, b)
    const isMajor = Math.abs(Math.round(b / step) % major) < 1e-9
    ctx.strokeStyle = Math.abs(b) < 1e-9 ? 'rgba(60,170,60,.85)' : isMajor ? 'rgba(20,90,200,.5)' : 'rgba(20,90,200,.22)'
    ctx.lineWidth = Math.abs(b) < 1e-9 ? 1.5 : 1
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke()
    if (isMajor || step >= 0.1) { ctx.fillStyle = 'rgba(10,50,140,.95)'; ctx.fillText(`${Math.round(b * 100)}`, Math.max(2, Math.min(x0, x1) + 2), Math.min(h - 3, Math.max(11, y0 - 2))) }
  }
  const label = `${Math.round(size.x * 1000) / 10} x ${Math.round(size.y * 1000) / 10} x ${Math.round(size.z * 1000) / 10} cm (w x h x d) · grid ${Math.round(step * 1000) / 10} cm`
  ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(0, 0, ctx.measureText(label).width + 12, 18)
  ctx.fillStyle = '#111'; ctx.fillText(label, 6, 13)
  ctx.restore()
}
/** Camera presets, framing, and the capture hook for the agent. */
function StudioCamera() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const controls = useThree((s) => s.controls) as any
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const invalidate = useThree((s) => s.invalidate)
  const view = useStudio((s) => s.view)
  const frame = useStudio((s) => s.frameNonce)
  const aim = (name: 'front' | 'side' | 'top' | 'iso', fov?: number) => {
    if (fov) { camera.fov = fov; camera.updateProjectionMatrix() }
    const b = modelBounds(useStudio.getState().doc)
    const c = b.isEmpty() ? new THREE.Vector3(0, 0.4, 0) : b.getCenter(new THREE.Vector3())
    const r = b.isEmpty() ? 0.8 : Math.max(0.25, b.getSize(new THREE.Vector3()).length() / 2)
    const d = (r / Math.sin((camera.fov / 2) * DEG)) * 1.15
    const dir = name === 'front' ? new THREE.Vector3(0, 0.02, 1) : name === 'side' ? new THREE.Vector3(1, 0.02, 0) : name === 'top' ? new THREE.Vector3(0, 1, 0.0001) : new THREE.Vector3(0.9, 0.65, 1.1)
    camera.position.copy(c).addScaledVector(dir.normalize(), d)
    controls?.target.copy(c)
    camera.lookAt(c)
    controls?.update()
    invalidate()
  }
  useEffect(() => { if (view) aim(view.name) }, [view?.nonce])
  useEffect(() => { if (frame) aim('iso') }, [frame])
  useEffect(() => {
    if (import.meta.env.DEV) (window as any).__studioR3f = { camera, gl }
    // Only one picture at a time uses the camera. `restore` puts everything back and is run at most once per picture,
    // by the picture itself or by abort() when the caller gave up waiting.
    let restore: (() => void) | null = null
    studioApi.abort = () => { const u = restore; restore = null; u?.() }
    /** Only the parts, white on black: every helper (floor, grid, gizmo, outlines, reference picture) is hidden. Returns the undo. */
    const applyMask = () => {
      const ids = new Set(useStudio.getState().doc.parts.filter((p) => !p.hidden && !p.reference).map((p) => p.id))
      const hidden: THREE.Object3D[] = []
      scene.traverse((o) => {
        const x = o as any
        if ((x.isMesh || x.isLine || x.isPoints || x.isSprite) && o.visible && !ids.has(o.name)) { o.visible = false; hidden.push(o) }
      })
      const bg = scene.background, over = scene.overrideMaterial
      scene.background = new THREE.Color(0x000000)
      scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false })
      return () => { hidden.forEach((o) => { o.visible = true }); scene.background = bg; (scene.overrideMaterial as THREE.Material | null)?.dispose(); scene.overrideMaterial = over }
    }
    /** Pixels the reference picture covers in the picture just rendered (it hangs behind the model, as StudioRefs draws it). */
    const refRect = (v: 'front' | 'side' | 'top', aspect: number, W: number, H: number) => {
      const r = useStudio.getState().refs[v]
      if (!r) return null
      const b = modelBounds(useStudio.getState().doc)
      const lo = b.isEmpty() ? new THREE.Vector3(-0.3, 0, -0.3) : b.min
      const w = r.width, h = r.width * aspect
      const pts: [number, number, number][] = v === 'front'
        ? [[r.offset[0] - w / 2, r.offset[1], lo.z - 0.01], [r.offset[0] + w / 2, r.offset[1] + h, lo.z - 0.01]]
        : v === 'side'
          ? [[lo.x - 0.01, r.offset[1], -r.offset[0] - w / 2], [lo.x - 0.01, r.offset[1] + h, -r.offset[0] + w / 2]]
          : [[r.offset[0] - w / 2, 0.002, r.offset[1] - h / 2], [r.offset[0] + w / 2, 0.002, r.offset[1] + h / 2]]
      const px = pts.map((q) => { const p = new THREE.Vector3(...q).project(camera); return [((p.x + 1) / 2) * W, ((1 - p.y) / 2) * H] })
      return { x0: Math.min(px[0][0], px[1][0]), y0: Math.min(px[0][1], px[1][1]), x1: Math.max(px[0][0], px[1][0]), y1: Math.max(px[0][1], px[1][1]), w: W, h: H }
    }
    studioApi.capture = async (v, opts) => {
      if (gl.getContext().isContextLost()) throw new Error('The 3D view lost its graphics context. Reload the 3D Builder tab, then try again.')
      studioApi.abort()
      const prev = { p: camera.position.clone(), t: controls?.target.clone(), fov: camera.fov }
      const sel = useStudio.getState().selected
      let moved = false
      const mine = () => {
        if (camera.fov !== prev.fov) { camera.fov = prev.fov; camera.updateProjectionMatrix() }
        if (moved) { camera.position.copy(prev.p); if (prev.t) controls?.target.copy(prev.t); camera.lookAt(prev.t ?? new THREE.Vector3()); controls?.update() }
        setStudio({ selected: sel, refForce: null, lightForce: null })
        invalidate()
      }
      restore = mine
      let undoMask: (() => void) | null = null
      try {
        setStudio({ selected: [], refForce: opts?.reference && v && !opts.camera && v !== 'iso' ? v : null, lightForce: opts?.light ?? null })
        // A background tab never fires animation frames, so do not wait for them for long.
        await new Promise<void>((done) => { let fired = false; const fin = () => { if (!fired) { fired = true; done() } }; requestAnimationFrame(() => requestAnimationFrame(fin)); setTimeout(fin, 300) })
        if (restore !== mine) throw new Error('The picture was cancelled')
        if (opts?.camera) {
          const { position: p, target: t, fov } = opts.camera
          moved = true
          camera.fov = fov; camera.updateProjectionMatrix()
          camera.position.set(p[0], p[1], p[2])
          controls?.target.set(t[0], t[1], t[2])
          camera.lookAt(t[0], t[1], t[2])
          controls?.update()
        } else if (v) {
          // A very narrow lens makes the picture nearly flat, so the model lines up with a drawing.
          moved = true
          aim(v, opts?.ortho && v !== 'iso' ? 6 : undefined)
        }
        if (opts?.mask) undoMask = applyMask()
        gl.render(scene, camera)
        if (!gl.domElement.width || !gl.domElement.height) throw new Error('The 3D view has no size (is the Model mode panel visible?)')
        const c = document.createElement('canvas')
        const k = Math.min(1, 960 / gl.domElement.width)
        c.width = Math.max(1, Math.round(gl.domElement.width * k))
        c.height = Math.max(1, Math.round(gl.domElement.height * k))
        const ctx = c.getContext('2d')!
        ctx.drawImage(gl.domElement, 0, 0, c.width, c.height)
        if (opts?.grid) drawMeasureGrid(ctx, camera, c.width, c.height, opts.camera ? 'iso' : v ?? 'iso', modelBounds(useStudio.getState().doc), opts.grid === true ? true : opts.grid)
        studioApi.lastRect = opts?.refAspect && v && v !== 'iso' && !opts.camera ? refRect(v, opts.refAspect, c.width, c.height) : null
        return opts?.mask ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.85)
      } finally {
        undoMask?.(); undoMask = null
        if (restore === mine) { restore = null; mine() }
      }
    }
  }, [camera, controls, gl, scene])
  return null
}

/** Reference pictures (front, side, top) drawn behind the model, shown when the camera looks at them. */
function StudioRefs() {
  const refs = useStudio((s) => s.refs)
  const force = useStudio((s) => s.refForce)
  const view = useStudio((s) => s.view?.name)
  const parts = useStudio((s) => s.doc.parts)
  const invalidate = useThree((s) => s.invalidate)
  const camera = useThree((s) => s.camera)
  const [tex, setTex] = useState<Record<string, THREE.Texture>>({})
  // A drawing is flat, so it only makes sense when the camera looks straight at it. Turning to a corner view hides it
  // (otherwise it stands next to the model like a wall). Within about 15 degrees of the view axis it stays.
  const [looking, setLooking] = useState<'front' | 'side' | 'top' | null>(null)
  useFrame(() => {
    const d = camera.getWorldDirection(new THREE.Vector3())
    const L = 0.966
    const now = d.z < -L ? 'front' : d.x < -L ? 'side' : d.y < -L ? 'top' : null
    if (now !== looking) setLooking(now)
  })
  const key = (['front', 'side', 'top'] as const).map((v) => refs[v]?.url ?? '').join('|')
  useEffect(() => {
    let dead = false
    const loader = new THREE.TextureLoader()
    for (const v of ['front', 'side', 'top'] as const) {
      const r = refs[v]
      if (!r) { setTex((t) => { if (!t[v]) return t; const { [v]: _x, ...rest } = t; return rest }); continue }
      loader.load(r.url, (t) => { if (dead) return; t.colorSpace = THREE.SRGBColorSpace; setTex((o) => ({ ...o, [v]: t })); invalidate() }, undefined, () => {})
    }
    return () => { dead = true }
  }, [key])
  const b = useMemo(() => modelBounds(useStudio.getState().doc), [parts])
  const lo = b.isEmpty() ? new THREE.Vector3(-0.3, 0, -0.3) : b.min
  return (
    <>
      {(['front', 'side', 'top'] as const).map((v) => {
        const r = refs[v], t = tex[v]
        if (!r || !t || !(force === v || (!force && view === v && looking === v))) return null
        const img = t.image as { width: number; height: number }
        const w = r.width, h = r.width * (img.height / img.width)
        const flip = r.flip ? -1 : 1
        const props = v === 'front'
          ? { position: [r.offset[0], r.offset[1] + h / 2, lo.z - 0.01] as Vec3, rotation: [0, 0, 0] as Vec3 }
          : v === 'side'
            ? { position: [lo.x - 0.01, r.offset[1] + h / 2, -r.offset[0]] as Vec3, rotation: [0, Math.PI / 2, 0] as Vec3 }
            : { position: [r.offset[0], 0.002, r.offset[1]] as Vec3, rotation: [-Math.PI / 2, 0, 0] as Vec3 }
        return (
          <mesh key={v} {...props} scale={[flip, 1, 1]} renderOrder={-1} raycast={() => null}>
            <planeGeometry args={[w, v === 'top' ? h : h]} />
            <meshBasicMaterial map={t} transparent opacity={r.opacity} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
          </mesh>
        )
      })}
    </>
  )
}
function StudioCanvas() {
  const parts = useStudio((s) => s.doc.parts)
  const selected = useStudio((s) => s.selected)
  const mode = useStudio((s) => s.mode)
  const tool = useStudio((s) => s.tool)
  const mats = useSlotMaterials()
  const latticeOn = useLattice((l) => !!l.partId)
  const editPart = parts.find((p) => p.id === selected[0] && selected.length === 1 && p.shape === 'mesh')
  const sculptId = useSculpt((s) => s.partId)
  const sculpting = !!editPart && editPart.id === sculptId && mode === 'vertex'
  const light = useStudio((s) => s.lightForce)
  const sun = light?.sun ?? 1.5
  const shadows = light?.shadows ?? true
  return (
    <Canvas shadows dpr={[1, 2]} frameloop="demand" camera={{ position: [1.6, 1.2, 1.9], fov: 40, near: 0.01, far: 100 }}
      gl={{ preserveDrawingBuffer: true, antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}
      onPointerMissed={() => { if (useStudio.getState().tool !== 'draw' && !sculptActive()) setStudio({ selected: [], selVerts: [], selFaces: [], mode: 'object' }) }}>
      <StudioEnv />
      <StudioCamera />
      <StudioRefs />
      <SnapMarker />
      <directionalLight position={[2.5, 4, 3]} intensity={sun} visible={sun > 0} castShadow={shadows} shadow-mapSize={[2048, 2048]} shadow-bias={-0.0003}
        shadow-camera-left={-3} shadow-camera-right={3} shadow-camera-top={3} shadow-camera-bottom={-3} />
      <ambientLight intensity={light?.ambient ?? 0.2} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.0005, 0]} receiveShadow visible={shadows && sun > 0}>
        <planeGeometry args={[30, 30]} />
        <shadowMaterial opacity={0.28} />
      </mesh>
      <Grid args={[20, 20]} cellSize={0.1} sectionSize={1} cellColor="#3d434d" sectionColor="#5b6472" fadeDistance={12} infiniteGrid position={[0, 0, 0]} />
      {parts.filter((p) => !p.hidden).map((p) => (
        <PartMesh key={p.id} part={p} mat={mats.get(p.material) ?? mats.values().next().value} mats={mats} selected={selected.includes(p.id)} faceMode={mode === 'face'} />
      ))}
      {tool === 'select' && mode === 'object' && !latticeOn && <PartGizmo />}
      <LatticeHandles />
      {editPart && mode !== 'object' && (sculpting ? <SculptEditor part={editPart} /> : <MeshEditor part={editPart} />)}
      <DrawLayer />
      <OrbitControls makeDefault target={[0, 0.4, 0]} />
      <GizmoHelper alignment="bottom-right" margin={[60, 130]}>
        <GizmoViewport axisColors={['#e5484d', '#3fb950', '#4da3ff']} labelColor="#fff" />
      </GizmoHelper>
    </Canvas>
  )
}

// ---------- Toolbars ----------
function StudioToolbar() {
  const gizmo = useStudio((s) => s.gizmo)
  const tool = useStudio((s) => s.tool)
  const drawKind = useStudio((s) => s.drawKind)
  const advanced = useStudio((s) => s.advanced)
  const snap = useStudio((s) => s.snap)
  const canUndo = useStudio((s) => s.past.length > 0)
  const canRedo = useStudio((s) => s.future.length > 0)
  const gz = [
    { id: 'translate', label: 'Move', key: 'W', icon: Icon.move },
    { id: 'rotate', label: 'Rotate', key: 'E', icon: Icon.rotate },
    { id: 'scale', label: 'Scale', key: 'R', icon: Icon.scale },
  ] as const
  return (
    <div className="studio-toolbar" role="toolbar" aria-label="Model tools">
      {gz.map((t) => (
        <button key={t.id} className={`vp-btn ${gizmo === t.id && tool === 'select' ? 'active' : ''}`} onClick={() => setStudio({ gizmo: t.id, tool: 'select', draft: [] })} title={`${t.label} (${t.key})`} aria-label={t.label}><t.icon /></button>
      ))}
      <span className="sep" />
      {SHAPE_ORDER.map((s) => {
        const I = SHAPE_ICONS[s]
        return <button key={s} className="vp-btn" onClick={() => addPart(s)} title={`Add ${SHAPES[s].label.toLowerCase()}: ${SHAPES[s].hint}`} aria-label={`Add ${SHAPES[s].label}`}><I /></button>
      })}
      <span className="sep" />
      <button className={`vp-btn wide ${tool === 'draw' && drawKind === 'extrude' ? 'active' : ''}`} onClick={() => (tool === 'draw' && drawKind === 'extrude' ? cancelDraw() : startDraw('extrude'))} title="Draw an outline on the floor, then give it thickness (tabletops, panels, frames)"><Icon.pen /><span className="vp-text">Outline</span></button>
      <button className={`vp-btn wide ${tool === 'draw' && drawKind === 'lathe' ? 'active' : ''}`} onClick={() => (tool === 'draw' && drawKind === 'lathe' ? cancelDraw() : startDraw('lathe'))} title="Draw half a profile and spin it (vases, lamp bases, turned legs)"><Icon.lathe /><span className="vp-text">Turn</span></button>
      <span className="sep" />
      <button className="vp-btn" onClick={undo} disabled={!canUndo} title="Undo (Cmd/Ctrl+Z)" aria-label="Undo"><Icon.undo /></button>
      <button className="vp-btn" onClick={redo} disabled={!canRedo} title="Redo (Cmd/Ctrl+Shift+Z)" aria-label="Redo"><Icon.redo /></button>
      <button className={`vp-btn ${snap ? 'active' : ''}`} onClick={() => setStudio({ snap: !snap })} title="Snap to 1 cm and 15°" aria-label="Snap"><Icon.magnet /></button>
      <span className="sep" />
      <div className="seg" role="group" aria-label="Mode">
        <button className={!advanced ? 'on' : ''} onClick={() => setAdvanced(false)} title="Shapes, outlines and transforms">Basic</button>
        <button className={advanced ? 'on' : ''} onClick={() => setAdvanced(true)} title="Edit polygons: move vertices, extrude faces, booleans">Advanced</button>
      </div>
    </div>
  )
}

function StudioViewBar() {
  const v = (name: 'front' | 'side' | 'top' | 'iso') => setStudio({ view: { name, nonce: Date.now() } })
  return (
    <div className="vp-bar right studio-views" role="toolbar" aria-label="View">
      <button className="vp-btn wide" onClick={() => v('iso')} title="3D view"><Icon.cube /><span className="vp-text">3D</span></button>
      <button className="vp-btn wide" onClick={() => v('front')} title="Front view"><span className="vp-text">Front</span></button>
      <button className="vp-btn wide" onClick={() => v('side')} title="Side view"><span className="vp-text">Side</span></button>
      <button className="vp-btn wide" onClick={() => v('top')} title="Top view"><span className="vp-text">Top</span></button>
    </div>
  )
}

function DrawHint() {
  const tool = useStudio((s) => s.tool)
  const kind = useStudio((s) => s.drawKind)
  const plane = useStudio((s) => s.drawPlane)
  const n = useStudio((s) => s.draft.length)
  if (tool !== 'draw') return null
  return (
    <div className="draw-hint">
      {kind === 'extrude'
        ? <>Click to add corners on the {plane === 'floor' ? 'floor (top view)' : 'front plane'}. Click the first point or press <kbd>Enter</kbd> to close. {n} point{n === 1 ? '' : 's'}.</>
        : <>Draw the right half of the profile (left of the orange axis is the center). Press <kbd>Enter</kbd> to spin it. {n} point{n === 1 ? '' : 's'}.</>}
      {kind === 'extrude' && (
        <span className="seg small-seg">
          <button className={plane === 'floor' ? 'on' : ''} onClick={() => startDraw('extrude', 'floor')}>Floor</button>
          <button className={plane === 'front' ? 'on' : ''} onClick={() => startDraw('extrude', 'front')}>Front</button>
        </span>
      )}
      <button className="small-btn" onClick={() => setStudio({ draft: useStudio.getState().draft.slice(0, -1) })} disabled={!n}>Undo point</button>
      <button className="small-btn primary" onClick={finishDraw} disabled={n < (kind === 'extrude' ? 3 : 2)}>Finish</button>
      <button className="small-btn" onClick={cancelDraw}>Cancel</button>
    </div>
  )
}

// ---------- Left: outliner ----------
/** Pictures to model against: front, side and top drawings or photos, shown behind the model in that view. */
function ReferencePanel() {
  const refs = useStudio((s) => s.refs)
  const [err, setErr] = useState('')
  const [cmp, setCmp] = useState<{ view: RefView; overlay: string; side: string; diff?: string; score?: Score; tab: 'diff' | 'overlay' | 'side' } | null>(null)
  const [busy, setBusy] = useState<RefView | null>(null)
  const compare = async (view: RefView) => {
    setBusy(view); setErr('')
    try { const r = await compareWithReference(view); setCmp({ view, overlay: r.overlay, side: r.side_by_side, diff: r.diff, score: r.score, tab: r.diff ? 'diff' : 'overlay' }) } catch (e: any) { setErr(e.message) } finally { setBusy(null) }
  }
  const load = async (view: RefView, file: File | undefined) => {
    if (!file) return
    setErr('')
    try {
      const blob = await downscaleImage(file)
      const url: string = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = () => rej(new Error('Could not read the file')); r.readAsDataURL(blob) })
      const b = modelBounds(useStudio.getState().doc)
      const size = b.isEmpty() ? new THREE.Vector3(1, 1, 1) : b.getSize(new THREE.Vector3())
      setRefImage(view, { url, name: file.name, width: refs[view]?.width ?? Math.max(0.3, view === 'side' ? size.z : size.x), ...(refs[view] ? {} : { offset: [0, 0] }) })
      setStudio({ view: { name: view, nonce: Date.now() } })
    } catch (e: any) { setErr(e.message) }
  }
  return (
    <Sec id="reference" title="Reference pictures" hint={Object.keys(refs).length ? `${Object.keys(refs).length} added` : 'front, side, top'} defaultOpen
      help="Add a front, side or top picture (your drawing or a photo). It shows behind the model whenever the camera looks from that side. Set the picture's real width in meters so it lines up with your model, then use Compare to see the model over the picture and next to it.">
      {(['front', 'side', 'top'] as const).map((v) => {
        const r = refs[v]
        return (
          <div key={v} className={`ref-card ${r ? 'has' : ''}`}>
            <div className="ref-head">
              <span className="ref-thumb" aria-hidden>{r ? <img src={r.url} alt="" /> : <span>{v[0].toUpperCase()}</span>}</span>
              <div className="grow"><b>{v[0].toUpperCase() + v.slice(1)} view</b><small>{r ? r.name : 'No picture yet'}</small></div>
              <label className="small-btn" style={{ cursor: 'pointer' }}>{r ? 'Replace' : 'Add'}<input type="file" accept="image/*" hidden onChange={(e) => { void load(v, e.target.files?.[0]); e.target.value = '' }} /></label>
            </div>
            {r && (
              <>
                <Row label="Width"><Num label="Picture width (m)" value={r.width} step={0.05} min={0.05} unit="m" onChange={(n) => setRefImage(v, { width: n })} /></Row>
                <Row label={v === 'top' ? 'Center x / z' : 'Sideways / bottom'}><Num label={v === 'top' ? 'Center x' : 'Sideways'} value={r.offset[0]} step={0.01} onChange={(n) => setRefImage(v, { offset: [n, r.offset[1]] })} /><Num label={v === 'top' ? 'Center z' : 'Bottom edge height'} value={r.offset[1]} step={0.01} onChange={(n) => setRefImage(v, { offset: [r.offset[0], n] })} /></Row>
                <Row label="Opacity"><input type="range" min={0.05} max={1} step={0.05} value={r.opacity} aria-label="Opacity" onChange={(e) => setRefImage(v, { opacity: parseFloat(e.target.value) })} /></Row>
                <label className="check"><input type="checkbox" checked={!!r.flip} onChange={(e) => setRefImage(v, { flip: e.target.checked })} /> {v === 'side' ? 'Front points right' : 'Mirror left-right'}</label>
                <div className="btn-grid two">
                  <button type="button" disabled={busy === v} onClick={() => compare(v)}>{busy === v ? 'Comparing…' : 'Compare'}</button>
                  <button type="button" onClick={() => setRefImage(v, null)}>Remove</button>
                </div>
              </>
            )}
          </div>
        )
      })}
      {cmp && (
        <div className="cmp-card">
          <div className="row">
            <strong className="grow">{cmp.view[0].toUpperCase() + cmp.view.slice(1)} compare</strong>
            <div className="seg-ctl" role="group" aria-label="Compare view">
              {cmp.diff && <button type="button" className={cmp.tab === 'diff' ? 'on' : ''} onClick={() => setCmp({ ...cmp, tab: 'diff' })}>Difference</button>}
              <button type="button" className={cmp.tab === 'overlay' ? 'on' : ''} onClick={() => setCmp({ ...cmp, tab: 'overlay' })}>Overlay</button>
              <button type="button" className={cmp.tab === 'side' ? 'on' : ''} onClick={() => setCmp({ ...cmp, tab: 'side' })}>Beside</button>
            </div>
            <button type="button" className="ol-btn" aria-label="Close compare" onClick={() => setCmp(null)}>×</button>
          </div>
          {cmp.score && (
            <div className="score" aria-label="How close the model is to the picture">
              <div className={`score-ring ${cmp.score.match_pct >= 92 ? 'good' : cmp.score.match_pct >= 80 ? 'ok' : 'low'}`}><b>{Math.round(cmp.score.match_pct)}%</b><span>match</span></div>
              <div className="score-text">
                <b>{cmp.score.verdict}</b>
                {cmp.score.advice.slice(0, 3).map((t) => <span key={t}>{t}</span>)}
                {cmp.score.warning && <span className="warn-text">{cmp.score.warning}</span>}
              </div>
              <Help kind="info" title="How the score works" label="About the score">The model's outline is laid over the outline of the object in the picture. Match is the share of the combined shape where they agree. Red shows where only the model is, blue where only the picture is. It needs a plain background and a closed outline in the picture, and the picture's real width set so sizes are right.</Help>
            </div>
          )}
          <img src={cmp.tab === 'diff' && cmp.diff ? cmp.diff : cmp.tab === 'side' ? cmp.side : cmp.overlay} alt={`Model compared with the ${cmp.view} reference`} />
        </div>
      )}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}
function StudioLeft() {
  const doc = useStudio((s) => s.doc)
  const selected = useStudio((s) => s.selected)
  const matEdit = useStudio((s) => s.matEdit)
  const dirty = useStudio((s) => s.dirty)
  const [renaming, setRenaming] = useState<string | null>(null)
  useEffect(() => {
    const on = (e: Event) => setRenaming((e as CustomEvent<string>).detail)
    window.addEventListener('studio-rename', on)
    return () => window.removeEventListener('studio-rename', on)
  }, [])
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [tab, setTab] = useTab('left', 'object')
  useMaterials((s) => s.list)
  const collections = useCollections((s) => s.list)
  const col = collections.find((c) => c.id === doc.collection)
  const missing = [!col && 'collection', !doc.category && 'type', !doc.spaces.length && 'space'].filter(Boolean) as string[]
  const save = async (addToScene: boolean, asNew = false) => {
    setBusy(addToScene ? 'add' : 'save'); setMsg('')
    try {
      const m = await saveModel({ addToScene, asNew })
      setMsg(addToScene ? '' : `Saved "${m.name}" to ${col?.name ?? 'the collection'}`)
    } catch (e: any) { setMsg(e.message) } finally { setBusy('') }
  }
  return (
    <aside id="tools-panel" className="panel studio-left">
      <div className="studio-head">
        <button className="small-btn" onClick={async () => { if (!dirty || await confirmDialog({ title: 'Leave Model mode?', message: 'Unsaved changes stay here until you start a new object.', confirmLabel: 'Leave' })) closeModelMode() }} title="Back to the scene">← Scene</button>
        <strong>Model mode</strong>
      </div>
      <div className="studio-top">
        <div className="top-row"><FinderButton /><TabGuide items={[['Object', 'name, where it is saved, parts and materials.'], ['Build', 'make new parts: legs, cushions, lofts, sweeps.'], ['Review', 'reference pictures, groups, history, import and export.']]} /></div>
        <Tabs label="Model panel" value={tab as 'object' | 'build' | 'review'} onChange={setTab} tabs={[{ v: 'object', label: 'Object', badge: doc.parts.length || undefined, hint: 'Name, parts, materials' }, { v: 'build', label: 'Build', hint: 'Make new parts' }, { v: 'review', label: 'Review', hint: 'References, history, files' }]} />
      </div>
      <div className="studio-scroll" role="tabpanel" aria-labelledby={`tab-Model panel-${tab}`}>
        {tab === 'object' && (
          <>
            <GettingStarted />
            <Sec id="details" title="Library details" hint={missing.length ? `needs ${missing.join(', ')}` : col?.name} help={<>Where the object is saved. A collection, one product type and at least one space are needed before <b>Save to Library</b>. The agent can set them too (model_collections shows the choices).</>} defaultOpen>
              <Row label="Name"><input value={doc.name} onChange={(e) => commit((d) => ({ ...d, name: e.target.value.slice(0, 60) }), 'doc:name')} aria-label="Object name" /></Row>
              <Row label="Collection"><select value={doc.collection} onChange={(e) => commit((d) => ({ ...d, collection: e.target.value, category: '', spaces: [] }))} aria-label="Collection">
                <option value="" disabled>Choose…</option>
                {collections.filter((c) => c.editable || c.id === doc.collection).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></Row>
              <Row label="Product type"><select value={doc.category} disabled={!col} onChange={(e) => commit((d) => ({ ...d, category: e.target.value }))} aria-label="Product type">
                <option value="" disabled>Choose…</option>
                {(col?.types ?? []).map((c) => <option key={c}>{c}</option>)}
              </select></Row>
              <Row label="Spaces" help="The rooms this object suits. Pick at least one.">
                <div className="chip-row" role="group" aria-label="Spaces">
                  {(col?.spaces ?? []).map((r) => {
                    const on = doc.spaces.includes(r)
                    return <button key={r} type="button" className={`fchip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => commit((d) => ({ ...d, spaces: on ? d.spaces.filter((x) => x !== r) : [...d.spaces, r] }))}>{r}</button>
                  })}
                  {!col && <span className="muted small">Choose a collection first</span>}
                </div>
              </Row>
            </Sec>
            <div className="list-head">
              <span className="field-label">Parts <span className="muted">{doc.parts.length}</span></span>
              <Help title="Parts" label="How parts work">Click a part to select it (Shift+click for more, double-click a name to rename). Add shapes from the toolbar above the 3D view: Box, Cylinder and more, <b>Outline</b> to draw a tabletop or panel, <b>Turn</b> for vases and turned legs. Or ask the agent: “model a 3-seat sofa with wooden legs”.</Help>
            </div>
            {!doc.parts.length && <StartersIfHidden />}
            <ul className="outliner">
              {doc.parts.map((p) => {
                const I = SHAPE_ICONS[p.shape]
                const on = selected.includes(p.id)
                return (
                  <li key={p.id} className={on ? 'active' : ''} {...ctx(() => partMenu(p.id))} onClick={(e) => setStudio({ selected: e.shiftKey || e.metaKey ? (on ? selected.filter((x) => x !== p.id) : [...selected, p.id]) : [p.id], selVerts: [], selFaces: [], mode: 'object' })}>
                    <span className="ol-icon"><I /></span>
                    {renaming === p.id ? (
                      <input autoFocus defaultValue={p.name} onBlur={(e) => { updatePart(p.id, { name: e.target.value.slice(0, 40) || p.name }); setRenaming(null) }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} onClick={(e) => e.stopPropagation()} />
                    ) : <span className="grow ellipsis" onDoubleClick={() => setRenaming(p.id)} title="Double-click to rename">{p.name}</span>}
                    <Sphere style={doc.materials[p.material] ?? { color: '#ccc', material: 'matte' }} size={14} title={p.material} />
                    {p.reference && <span className="ol-tag" title="A guide model: not exported or saved">guide</span>}
                    {p.group && <span className="ol-tag mute" title={`Group: ${p.group}`}>{p.group}</span>}
                    <button className={`ol-btn ${p.locked ? '' : 'off'}`} onClick={(e) => { e.stopPropagation(); updatePart(p.id, { locked: !p.locked }) }} title={p.locked ? 'Unlock' : 'Lock'} aria-label={p.locked ? 'Unlock part' : 'Lock part'}>{p.locked ? '🔒' : '🔓'}</button>
                    <button className={`ol-btn ${p.hidden ? 'off' : ''}`} onClick={(e) => { e.stopPropagation(); updatePart(p.id, { hidden: !p.hidden }) }} title={p.hidden ? 'Show' : 'Hide'} aria-label={p.hidden ? 'Show part' : 'Hide part'}><Icon.eye /></button>
                  </li>
                )
              })}
            </ul>
            <div className="list-head">
              <span className="field-label">Materials <span className="muted">{Object.keys(doc.materials).length}</span></span>
              <Help kind="info" label="About materials">Parts with the same material change together. In the scene, each material becomes a part you can restyle. Click one to edit its color and texture; double-click to rename.</Help>
              <button className="linkbtn small push" onClick={() => { const n = addSlot('Material'); setStudio({ matEdit: n }) }}>+ Add</button>
            </div>
            <ul className="outliner">
              {Object.entries(doc.materials).map(([name, st]) => (
                <li key={name} className={matEdit === name ? 'active' : ''} {...ctx(() => materialMenu(name))} onClick={() => setStudio({ matEdit: matEdit === name ? null : name })}>
                  <Sphere style={st} size={18} />
                  {renaming === `mat:${name}` ? (
                    <input autoFocus defaultValue={name} onBlur={(e) => { renameSlot(name, e.target.value); setRenaming(null) }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} onClick={(e) => e.stopPropagation()} />
                  ) : <span className="grow ellipsis" onDoubleClick={(e) => { e.stopPropagation(); setRenaming(`mat:${name}`) }} title="Click to edit, double-click to rename">{name}</span>}
                  <span className="muted small">{doc.parts.filter((p) => p.material === name).length}</span>
                  {Object.keys(doc.materials).length > 1 && <button className="ol-btn" onClick={(e) => { e.stopPropagation(); removeSlot(name) }} title="Remove material" aria-label="Remove material"><Icon.trash /></button>}
                </li>
              ))}
            </ul>
          </>
        )}
        {tab === 'build' && (
          <>
            <ShapeBuilders />
            <CushionBuilder />
            <LoftSweepBuilders />
            <p className="tab-foot">Basic shapes (box, cylinder, sphere…) are in the toolbar above the 3D view. <Help kind="info" label="About building">Everything here makes a new part. Use Select, Bevel, Deform and the other shape tools in the right panel to refine it. Press <kbd>/</kbd> to search every tool.</Help></p>
          </>
        )}
        {tab === 'review' && (
          <>
            <ReferencePanel />
            <GroupsSection />
            <HistorySection />
            <ImportExportSection />
          </>
        )}
      </div>
      <div className="studio-foot">
        {msg && <p className={msg.startsWith('Saved') ? 'hint ok-text' : 'error'}>{msg}</p>}
        {!!missing.length && !!doc.parts.length && <p className="notice"><span aria-hidden>!</span> Choose {missing.join(', ')} to save <Help kind="info" label="Why saving is blocked">An object needs a collection, a product type and at least one space before it can be saved. They are in Object → Library details.</Help></p>}
        <button className="primary full" disabled={!!busy || !doc.parts.length || !!missing.length} onClick={() => save(false)}>{busy === 'save' ? 'Saving...' : doc.id ? 'Save changes to Library' : 'Save to Library'}</button>
        <div className="row">
          <button className="grow" disabled={!!busy || !doc.parts.length || !!missing.length} onClick={() => save(true)}>{busy === 'add' ? 'Adding...' : 'Save & add to scene'}</button>
          {doc.id && <button className="grow" disabled={!!busy || !!missing.length} onClick={() => save(false, true)} title="Keep the original and save this as a new object">Save as new</button>}
        </div>
        <button className="ghost full" onClick={async () => { if (!dirty || await confirmDialog({ title: 'Start a new object?', message: 'Unsaved changes will be lost.', confirmLabel: 'Start new', danger: true })) newModel() }}>New object</button>
      </div>
    </aside>
  )
}
// ---------- Right: inspector ----------
function NumField({ label, value, onChange, step = 0.01, min, max, unit }: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; unit?: string }) {
  return (
    <label className="num">
      <span>{label}{unit ? ` (${unit})` : ''}</span>
      <input type="number" step={step} min={min} max={max} value={Number.isFinite(value) ? Math.round(value * 1000) / 1000 : 0}
        onChange={(e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) onChange(v) }} />
    </label>
  )
}

const SHORTCUTS = (
  <ul className="howto">
    <li>Click a part to select it, <kbd>Shift</kbd>+click to add more.</li>
    <li>Drag the arrows to move; <kbd>W</kbd> <kbd>E</kbd> <kbd>R</kbd> switch move, rotate, size.</li>
    <li><kbd>Cmd/Ctrl</kbd>+<kbd>D</kbd> duplicates, <kbd>Delete</kbd> removes, <kbd>Cmd/Ctrl</kbd>+<kbd>Z</kbd> undoes.</li>
    <li><kbd>/</kbd> or <kbd>Cmd/Ctrl</kbd>+<kbd>K</kbd> finds any tool.</li>
    <li>Advanced mode edits points and faces of a mesh.</li>
  </ul>
)
function StudioRight() {
  const doc = useStudio((s) => s.doc)
  const selected = useStudio((s) => s.selected)
  const advanced = useStudio((s) => s.advanced)
  const mode = useStudio((s) => s.mode)
  const selFaces = useStudio((s) => s.selFaces)
  const selVerts = useStudio((s) => s.selVerts)
  const [tab, setTab] = useTab('right', 'part')
  const [dist, setDist] = useState(0.05)
  const [inset, setInset] = useState(0.03)
  const [err, setErr] = useState('')
  const sel = doc.parts.filter((p) => selected.includes(p.id))
  const p = sel.length === 1 ? sel[0] : null
  const lockedSel = sel.some((x) => x.locked)
  const b = modelBounds(doc)
  const size = b.isEmpty() ? null : b.getSize(new THREE.Vector3())
  if (!sel.length) {
    return (
      <aside id="inspector-panel" className="panel inspector studio-right">
        <div className="inspector-head"><span className="title-input">{doc.name}</span><span className="muted">{doc.parts.length} parts</span><Help title="Working in Model mode" label="Tips and shortcuts">{SHORTCUTS}</Help></div>
        <div className="studio-top"><FinderButton /></div>
        <SelectPrompt />
        <Sec id="overall" title="Overall size" help="Width × height × depth of the whole object. It keeps this real size when you place it in a room." defaultOpen>
          <div className="size-card">
            {(['Width', 'Height', 'Depth'] as const).map((l, i) => <div key={l}><b>{size ? Math.round(size.getComponent(i) * 1000) / 10 : '–'}</b><span>{l} cm</span></div>)}
          </div>
        </Sec>
        <FitSection parts={[]} />
      </aside>
    )
  }
  const tabs = [{ v: 'part', label: 'Part', hint: 'Name, size, lock' }, { v: 'place', label: 'Place', hint: 'Move, align, copy' }, { v: 'shape', label: 'Shape', hint: 'Reshape points and faces' }, { v: 'look', label: 'Look', hint: 'Material and color' }]
  const cur = (tabs.some((t) => t.v === tab) ? tab : 'part') as 'part' | 'place' | 'shape' | 'look'
  return (
    <aside id="inspector-panel" className="panel inspector studio-right">
      {p ? (
        <div className="inspector-head">
          <input className="title-input" value={p.name} onChange={(e) => updatePart(p.id, { name: e.target.value.slice(0, 40) })} aria-label="Part name" />
          <span className="muted">{p.shape === 'mesh' ? 'Editable mesh' : SHAPES[p.shape].label}{p.mesh ? ` · ${p.mesh.f.length} faces` : ''}</span>
          <Help title="Working in Model mode" label="Tips and shortcuts">{SHORTCUTS}</Help>
        </div>
      ) : (
        <div className="inspector-head"><span className="title-input">{sel.length} parts</span><Help title="Working in Model mode" label="Tips and shortcuts">{SHORTCUTS}</Help></div>
      )}
      <div className="studio-top">
        <div className="top-row"><FinderButton /><TabGuide items={[['Part', 'name, size, hide or lock the selected part.'], ['Place', 'move, align, copy and snap it into position.'], ['Shape', 'pick points, edges or faces and reshape them.'], ['Look', 'material, color, fabric, seams and piping.']]} /></div>
        <Tabs label="Part tools" value={cur} onChange={setTab} tabs={tabs} />
      </div>
      {lockedSel && (
        <div className="lock-banner" role="status">
          <span>{sel.length === 1 ? 'This part is locked.' : 'Some selected parts are locked.'}</span>
          <button type="button" className="small-btn" onClick={() => setPartState({ ids: sel.map((x) => x.id) }, { locked: false })}>Unlock</button>
        </div>
      )}
      <div className="studio-scroll" role="tabpanel" aria-labelledby={`tab-Part tools-${cur}`}>
        {cur === 'part' && (
          <>
            <PartStateSection parts={sel} />
            <fieldset className="fs-reset" disabled={lockedSel}>
              {p && p.shape !== 'mesh' && (
                <Sec id="params" title="Shape" hint={SHAPES[p.shape].label} help={<>{SHAPES[p.shape].hint}. Drag a slider or type a size in meters.{p.shape === 'extrude' ? ` This outline has ${p.points?.length ?? 4} corners; draw a new one with Outline in the toolbar.` : ''}</>}>
                  {SHAPES[p.shape].params.map((ps) => (
                    <div key={ps.key} className="param-row">
                      <span className="grow">{ps.label}</span>
                      <input type="range" min={ps.min} max={Math.min(ps.max, ps.unit === 'm' ? Math.max(2, (p.params[ps.key] ?? ps.def) * 2) : ps.max)} step={ps.step} value={p.params[ps.key] ?? ps.def}
                        onChange={(e) => updatePart(p.id, { params: { [ps.key]: Number(e.target.value) } })} aria-label={ps.label} />
                      <input type="number" className="param-num" step={ps.step} min={ps.min} max={ps.max} value={Math.round((p.params[ps.key] ?? ps.def) * 1000) / 1000}
                        onChange={(e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) updatePart(p.id, { params: { [ps.key]: Math.min(ps.max, Math.max(ps.min, v)) } }) }} aria-label={`${ps.label} value`} />
                    </div>
                  ))}
                </Sec>
              )}
              {p && (
                <Sec id="transform" title="Position, rotation, scale" help="Position is the center of the part in meters (the floor is y = 0). Rotation is in degrees. Scale stretches the part; Bake size (Place tab) makes a scale permanent before cutting.">
                  <span className="prop-group">Position (m)</span>
                  <div className="row3">{(['X', 'Y', 'Z'] as const).map((l, i) => <NumField key={l} label={l} value={p.position[i]} onChange={(v) => { const n = [...p.position] as Vec3; n[i] = v; updatePart(p.id, { position: n }) }} />)}</div>
                  <span className="prop-group">Rotation (°)</span>
                  <div className="row3">{(['X', 'Y', 'Z'] as const).map((l, i) => <NumField key={l} label={l} step={5} value={p.rotation[i]} onChange={(v) => { const n = [...p.rotation] as Vec3; n[i] = v; updatePart(p.id, { rotation: n }) }} />)}</div>
                  <span className="prop-group">Scale</span>
                  <div className="row3">{(['X', 'Y', 'Z'] as const).map((l, i) => <NumField key={l} label={l} step={0.05} min={0.01} value={p.scale[i]} onChange={(v) => { const n = [...p.scale] as Vec3; n[i] = Math.max(0.01, v); updatePart(p.id, { scale: n }) }} />)}</div>
                </Sec>
              )}
              <div className="btn-grid two part-actions">
                <button type="button" onClick={() => duplicateParts(selected)} title="Cmd/Ctrl+D">Duplicate</button>
                <button type="button" className="danger" onClick={() => removeParts(selected)} title="Delete">Delete</button>
              </div>
            </fieldset>
          </>
        )}
        {cur === 'place' && (
          <fieldset className="fs-reset" disabled={lockedSel}>
            <SizeFloorSection parts={sel} />
            <AlignSection parts={sel} />
            {p && <SnapSection part={p} />}
            {p && <FitInsideSection part={p} />}
            <CopiesSection ids={selected} />
            <LegFitSection ids={selected} />
            <FitSection parts={sel} />
          </fieldset>
        )}
        {cur === 'shape' && (
          <fieldset className="fs-reset" disabled={lockedSel}>
            {sel.length === 2 && (
              <Sec id="combine" title="Join or cut two parts" hint="union, subtract, intersect" defaultOpen
                help={<>Union joins both into one shape. Subtract cuts the second selected part (<b>{sel[1].name}</b>) out of the first (<b>{sel[0].name}</b>). Intersect keeps only the overlap. Each part's position, rotation and scale count.</>}>
                <div className="btn-grid">
                  <button type="button" onClick={() => { const r: any = booleanParts(sel[0].id, sel[1].id, 'union'); setErr(r?.error ?? '') }}>Union</button>
                  <button type="button" onClick={() => { const r: any = booleanParts(sel[0].id, sel[1].id, 'subtract'); setErr(r?.error ?? '') }}>Subtract</button>
                  <button type="button" onClick={() => { const r: any = booleanParts(sel[0].id, sel[1].id, 'intersect'); setErr(r?.error ?? '') }}>Intersect</button>
                </div>
                {err && <p className="error">{err}</p>}
              </Sec>
            )}
            {!p && <div className="empty-card"><b>Shape tools work on one part</b><small>Select a single part to select points, bevel, deform or cut it.{sel.length > 2 ? ' You have several selected.' : ''}</small></div>}
            {p && (
              <>
                <SelectSection part={p} />
                <MoveSelectionSection />
                <LoopCutSection part={p} />
                <SubdivideSection part={p} />
                <LoftEditSection part={p} />
                <MeshToolsSection part={p} />
                <SoftGridSection part={p} />
                <RimShapeSection part={p} />
                <RimCurveSection part={p} />
                <DeformSection part={p} />
                <CutSection part={p} />
                <Sec id="polygons" title="Points & faces" hint="manual" defaultOpen={false}
                  help="Click points or faces in the 3D view and drag the arrows to move them, push faces out (arms, legs) or inset them (drawer fronts, panels: inset, then push in a negative distance). Shift+click adds more. This is the hands-on way; Select and Move selection do the same by region.">
                  {!advanced && <><p className="muted small">Hands-on editing of points and faces is in Advanced mode.</p><button type="button" className="full" onClick={() => setAdvanced(true)}>Turn on Advanced mode</button></>}
                  {advanced && p.shape !== 'mesh' && <button type="button" className="full" onClick={() => { convertToMesh(p.id); setStudio({ mode: 'face', selFaces: [] }) }}>Convert to editable mesh</button>}
                  {advanced && p.shape === 'mesh' && (
                    <>
                      <div className="seg-ctl" role="group" aria-label="Edit">
                        {(['object', 'vertex', 'face'] as const).map((m) => <button key={m} type="button" className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => setStudio({ mode: m, selVerts: [], selFaces: [] })}>{m === 'object' ? 'Object' : m === 'vertex' ? 'Points' : 'Faces'}</button>)}
                      </div>
                      {mode === 'face' && (
                        <>
                          <p className="muted small">{selFaces.length ? `${selFaces.length} face(s) selected` : 'Click a face of the part'}</p>
                          <Row label="Push out"><Num label="Extrude distance (m)" value={dist} step={0.01} unit="m" onChange={setDist} /><button type="button" className="small-btn" disabled={!selFaces.length} onClick={() => extrudeFaces(p.id, selFaces, dist)}>Go</button></Row>
                          <Row label="Inset"><Num label="Inset (m)" value={inset} step={0.005} min={0.001} unit="m" onChange={setInset} /><button type="button" className="small-btn" disabled={!selFaces.length} onClick={() => insetFaces(p.id, selFaces, inset)}>Go</button></Row>
                          <button type="button" className="small-btn" disabled={!selFaces.length} onClick={() => { editMesh(p.id, (m) => deleteFaces(m, selFaces), ''); setStudio({ selFaces: [] }) }}>Delete selected faces (open the shell)</button>
                        </>
                      )}
                      {mode === 'vertex' && <p className="muted small">{selVerts.length ? `${selVerts.length} point(s) selected` : 'Click points (Shift+click for more)'}</p>}
                      <label className="check"><input type="checkbox" checked={!!p.mesh?.smooth} onChange={(e) => updatePart(p.id, { mesh: { ...p.mesh!, smooth: e.target.checked } })} /> Smooth shading</label>
                    </>
                  )}
                  {err && <p className="error">{err}</p>}
                </Sec>
              </>
            )}
          </fieldset>
        )}
        {cur === 'look' && (
          <>
            <Sec id="material" title="Material" hint={p?.material} help="Parts with the same material change together. In the scene, each material becomes a part you can restyle. Click the ball to edit color, finish and texture." defaultOpen>
              <div className="row">
                {p && <Sphere style={doc.materials[p.material] ?? { color: '#ccc', material: 'matte' }} size={26} onClick={() => setStudio({ matEdit: p.material })} title="Edit this material" />}
                <select className="grow" value={p?.material ?? ''} onChange={(e) => {
                  const v = e.target.value
                  if (v === '__new') { const n = addSlot('Material'); sel.forEach((x) => updatePart(x.id, { material: n })); setStudio({ matEdit: n }); return }
                  sel.forEach((x) => updatePart(x.id, { material: v }))
                }} aria-label="Material slot">
                  {!p && <option value="">Mixed</option>}
                  {Object.keys(doc.materials).map((k) => <option key={k} value={k}>{k}</option>)}
                  <option value="__new">+ New material…</option>
                </select>
              </div>
            </Sec>
            {p && sel.length === 1 && <ZonesSection part={p} />}
            {p && sel.length === 1 && <SeamSection part={p} />}
            {p && sel.length === 1 && <PipingSection part={p} />}
            <TextureDirectionSection parts={sel} />
          </>
        )}
      </div>
    </aside>
  )
}
/** Material editor for a slot of the model. */
function SlotEditor() {
  const slot = useStudio((s) => s.matEdit)
  const style = useStudio((s) => (s.matEdit ? s.doc.materials[s.matEdit] : undefined))
  const count = useStudio((s) => (s.matEdit ? s.doc.parts.filter((p) => p.material === s.matEdit).length : 0))
  if (!slot || !style) return null
  return (
    <div className="mat-editor" role="dialog" aria-label="Material editor">
      <MaterialEditorBody title={slot} subtitle={`${count} part${count === 1 ? '' : 's'} use this material`} style={style}
        onChange={(patch) => setSlotStyle(slot, patch)} onReset={() => setSlotStyle(slot, null)} onClose={() => setStudio({ matEdit: null })} />
    </div>
  )
}

/** Keyboard shortcuts in Model mode. */
function useStudioKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return
      const st = useStudio.getState()
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo() }
      else if (mod && k === 'd' && st.selected.length) { e.preventDefault(); duplicateParts(st.selected) }
      else if ((k === 'delete' || k === 'backspace') && st.selected.length && st.mode === 'object') { e.preventDefault(); removeParts(st.selected) }
      else if (k === 'enter' && st.tool === 'draw') { e.preventDefault(); finishDraw() }
      else if (k === 'escape') { if (st.tool === 'draw') cancelDraw(); else if (st.mode !== 'object') { exitSculpt(); setStudio({ mode: 'object', selVerts: [], selFaces: [] }) } else setStudio({ selected: [], matEdit: null }) }
      else if (!mod && k === 'w') setStudio({ gizmo: 'translate' })
      else if (!mod && k === 'e') setStudio({ gizmo: 'rotate' })
      else if (!mod && k === 'r') setStudio({ gizmo: 'scale' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

/** Model mode: replaces the editor's three columns while open. */
export function ModelStudio() {
  useStudioKeys()
  useFinderKeys()
  useEffect(() => { if (!useMaterials.getState().loaded) useMaterials.getState().load().catch(() => {}) }, [])
  const open = useStore((s) => s.modelMode)
  if (!open) return null
  return (
    <>
      <StudioLeft />
      <section className="viewport studio-viewport" {...ctxArea(() => studioMenu())}>
        <StudioCanvas />
        <SculptOverlay />
        <SculptPanel />
        <StudioToolbar />
        <StudioViewBar />
        <DrawHint />
        <SlotEditor />
        <AgentDock />
      </section>
      <StudioRight />
      <ToolFinder />
    </>
  )
}
