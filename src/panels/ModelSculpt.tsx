/**
 * Sculpt mode: double-click a part to open its mesh. A focus panel adds points (flat or smooth), points are picked by
 * click, lasso or box (like Blender), and moved with the gizmo, optionally with a soft falloff so the surface follows like clay.
 */
import { useEffect, useMemo, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import { TransformControls } from '@react-three/drei'
import * as THREE from 'three'
import { create } from 'zustand'
import { convertToMesh, editMesh, setAdvanced, setStudio, updatePart, useStudio, type MPart, type PolyMesh } from '../modelStudio'
import { meshEdges, moveSelection, subdivide, subdivideFlat, type Falloff } from '../modelMesh'
import { Num, Row, Seg } from './ModelTools'

const DEG = Math.PI / 180
type Pt = [number, number]
interface SculptState {
  partId: string | null
  pick: 'click' | 'lasso' | 'box'
  /** Only points facing the camera can be picked. */
  frontOnly: boolean
  soft: boolean
  radius: number
  falloff: Falloff
  /** The lasso or box being drawn, in pixels inside the canvas. */
  lasso: Pt[] | null
  error: string
}
export const useSculpt = create<SculptState>(() => ({ partId: null, pick: 'lasso', frontOnly: false, soft: false, radius: 0.15, falloff: 'smooth', lasso: null, error: '' }))
const set = (p: Partial<SculptState>) => useSculpt.setState(p)

/** True while a part is open for sculpting. */
export function sculptActive() {
  const sc = useSculpt.getState(), st = useStudio.getState()
  return !!sc.partId && st.mode === 'vertex' && st.selected.length === 1 && st.selected[0] === sc.partId
}
export function enterSculpt(id: string) {
  const part = useStudio.getState().doc.parts.find((p) => p.id === id)
  if (!part || part.locked || part.reference) return
  if (part.shape !== 'mesh' && !convertToMesh(id)) return
  setAdvanced(true)
  set({ partId: id, lasso: null, error: '' })
  setStudio({ selected: [id], mode: 'vertex', selVerts: [], selFaces: [], tool: 'select' })
}
export function exitSculpt() { set({ partId: null, lasso: null, error: '' }) }
const done = () => { exitSculpt(); setStudio({ mode: 'object', selVerts: [], selFaces: [] }) }

function partMatrix(part: MPart) {
  const o = new THREE.Object3D()
  o.position.set(...part.position)
  o.rotation.set(part.rotation[0] * DEG, part.rotation[1] * DEG, part.rotation[2] * DEG)
  o.scale.set(...part.scale)
  o.updateMatrixWorld(true)
  return o.matrixWorld.clone()
}
/** Vertex normals (mesh space), for "front points only". */
function vertexNormals(m: PolyMesh): Float32Array {
  const n = new Float32Array(m.v.length * 3)
  for (const f of m.f) {
    let x = 0, y = 0, z = 0
    for (let i = 0; i < f.length; i++) {
      const a = m.v[f[i]], b = m.v[f[(i + 1) % f.length]]
      x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1])
    }
    for (const i of f) { n[i * 3] += x; n[i * 3 + 1] += y; n[i * 3 + 2] += z }
  }
  return n
}
function inPoly(p: Pt, poly: Pt[]) {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

/** Wire, points, picking and the move gizmo for the part open in Sculpt mode. */
export function SculptEditor({ part }: { part: MPart }) {
  const { camera, gl, invalidate } = useThree()
  const orbit = useThree((s) => s.controls) as { enabled: boolean } | null
  const selVerts = useStudio((s) => s.selVerts)
  const snap = useStudio((s) => s.snap)
  const m = part.mesh!
  const matrix = useMemo(() => partMatrix(part), [part.position, part.rotation, part.scale])
  const gizmo = useRef<any>(null)
  const pivot = useRef(new THREE.Object3D())
  const base = useRef<{ mesh: PolyMesh; start: THREE.Vector3 } | null>(null)
  const live = useRef({ m, matrix, selVerts })
  live.current = { m, matrix, selVerts }
  const wire = useMemo(() => {
    const e = meshEdges(m)
    const pos = new Float32Array(e.length * 6)
    e.forEach(([a, b], i) => { pos.set(m.v[a], i * 6); pos.set(m.v[b], i * 6 + 3) })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    return g
  }, [m])
  const dots = useMemo(() => {
    const sel = new Set(selVerts)
    const pos = new Float32Array(m.v.length * 3), col = new Float32Array(m.v.length * 3)
    const hi = new THREE.Color('#ffb020'), lo = new THREE.Color('#4da3ff')
    m.v.forEach((v, i) => { pos.set(v, i * 3); (sel.has(i) ? hi : lo).toArray(col, i * 3) })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    return g
  }, [m, selVerts])
  useEffect(() => () => wire.dispose(), [wire])
  useEffect(() => () => dots.dispose(), [dots])
  const center = useMemo(() => {
    const c = new THREE.Vector3()
    selVerts.forEach((i) => c.add(new THREE.Vector3(...m.v[i])))
    return selVerts.length ? c.multiplyScalar(1 / selVerts.length).applyMatrix4(matrix) : c
  }, [selVerts, m, matrix])
  useEffect(() => { pivot.current.position.copy(center) }, [center])

  // Picking: click, lasso or box on the canvas. Alt + drag is left to the orbit controls.
  useEffect(() => {
    const el = gl.domElement
    let start: { x: number; y: number } | null = null
    let path: Pt[] = []
    let moved = false
    const local = (e: PointerEvent): Pt => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
    const screenPoints = () => {
      const { m, matrix } = live.current
      const r = el.getBoundingClientRect()
      const front = useSculpt.getState().frontOnly
      const nor = front ? vertexNormals(m) : null
      const nm = new THREE.Matrix3().getNormalMatrix(matrix)
      const out: { i: number; p: Pt }[] = []
      const v = new THREE.Vector3(), n = new THREE.Vector3()
      m.v.forEach((q, i) => {
        v.set(...q).applyMatrix4(matrix)
        if (nor) {
          n.set(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]).applyMatrix3(nm)
          if (n.dot(camera.position.clone().sub(v)) <= 0) return
        }
        v.project(camera)
        if (v.z < -1 || v.z > 1) return
        out.push({ i, p: [((v.x + 1) / 2) * r.width, ((1 - v.y) / 2) * r.height] })
      })
      return out
    }
    const apply = (hit: number[], e: PointerEvent) => {
      const cur = live.current.selVerts
      const sub = e.metaKey || e.ctrlKey
      const next = e.shiftKey ? [...new Set([...cur, ...hit])] : sub ? cur.filter((i) => !hit.includes(i)) : hit
      setStudio({ selVerts: next })
    }
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || e.altKey || gizmo.current?.axis) return
      start = { x: e.clientX, y: e.clientY }
      path = [local(e)]
      moved = false
      if (useSculpt.getState().pick !== 'click' && orbit) orbit.enabled = false
    }
    const move = (e: PointerEvent) => {
      if (!start) return
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) moved = true
      const kind = useSculpt.getState().pick
      if (!moved || kind === 'click') return
      const p = local(e)
      if (kind === 'lasso') path.push(p)
      set({ lasso: kind === 'lasso' ? [...path] : [path[0], p] })
    }
    const up = (e: PointerEvent) => {
      if (!start) return
      const kind = useSculpt.getState().pick
      start = null
      if (orbit) orbit.enabled = true
      set({ lasso: null })
      const pts = screenPoints()
      if (moved && kind !== 'click') {
        let poly: Pt[] = path
        if (kind === 'box') { const [a, b] = [path[0], local(e)]; poly = [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]] }
        if (poly.length >= 3) apply(pts.filter((q) => inPoly(q.p, poly)).map((q) => q.i), e)
      } else if (!moved) {
        const [x, y] = local(e)
        let best = -1, bd = 12
        for (const q of pts) { const d = Math.hypot(q.p[0] - x, q.p[1] - y); if (d < bd) { bd = d; best = q.i } }
        if (best >= 0) {
          const cur = live.current.selVerts
          setStudio({ selVerts: e.shiftKey ? (cur.includes(best) ? cur.filter((i) => i !== best) : [...cur, best]) : e.metaKey || e.ctrlKey ? cur.filter((i) => i !== best) : [best] })
        } else if (!e.shiftKey && !e.metaKey && !e.ctrlKey) setStudio({ selVerts: [] })
      }
      invalidate()
    }
    el.addEventListener('pointerdown', down, true)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      el.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (orbit) orbit.enabled = true
      set({ lasso: null })
    }
  }, [gl, camera, invalidate, orbit])

  return (
    <>
      <group matrixAutoUpdate={false} matrix={matrix}>
        <lineSegments geometry={wire} renderOrder={3}><lineBasicMaterial color="#8fb8ff" transparent opacity={0.55} depthTest={false} /></lineSegments>
        <points geometry={dots} renderOrder={4}><pointsMaterial vertexColors size={6} sizeAttenuation={false} depthTest={false} /></points>
      </group>
      {selVerts.length > 0 && (
        <>
          <primitive object={pivot.current} />
          <TransformControls ref={gizmo} object={pivot.current} mode="translate" size={0.7} translationSnap={snap ? 0.005 : null}
            onMouseDown={() => { base.current = { mesh: live.current.m, start: pivot.current.position.clone() } }}
            onObjectChange={() => {
              const b = base.current
              if (!b) return
              const dWorld = pivot.current.position.clone().sub(b.start)
              const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(part.rotation[0] * DEG, part.rotation[1] * DEG, part.rotation[2] * DEG))
              const d = dWorld.applyQuaternion(q.invert()).divide(new THREE.Vector3(...part.scale))
              const sc = useSculpt.getState()
              const mesh = moveSelection(b.mesh, live.current.selVerts, [d.x, d.y, d.z], sc.soft ? sc.falloff : 'none', sc.radius)
              updatePart(part.id, { mesh }, `sculpt:${part.id}`)
            }}
            onMouseUp={() => { base.current = null }} />
        </>
      )}
    </>
  )
}

/** The lasso or box outline while it is drawn. */
export function SculptOverlay() {
  const lasso = useSculpt((s) => s.lasso)
  const pick = useSculpt((s) => s.pick)
  if (!lasso || lasso.length < 2) return null
  const pts = pick === 'box' ? (() => { const [a, b] = lasso; return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]] as Pt[] })() : lasso
  return (
    <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 4 }}>
      <polygon points={pts.map((p) => p.join(',')).join(' ')} fill="rgba(77,163,255,.12)" stroke="#8fb8ff" strokeWidth={1.5} strokeDasharray="5 4" />
    </svg>
  )
}

/** The focus panel: add points, choose how to select, soft move. */
export function SculptPanel() {
  const sc = useSculpt()
  const selVerts = useStudio((s) => s.selVerts)
  const part = useStudio((s) => s.doc.parts.find((p) => p.id === sc.partId))
  const mode = useStudio((s) => s.mode)
  const selected = useStudio((s) => s.selected)
  if (!part?.mesh || mode !== 'vertex' || selected[0] !== part.id) return null
  const m = part.mesh
  const run = (fn: (m: PolyMesh) => PolyMesh) => {
    try { editMesh(part.id, fn, ''); setStudio({ selVerts: [] }); set({ error: '' }) } catch (e: any) { set({ error: e.message }) }
  }
  const all = () => setStudio({ selVerts: m.v.map((_, i) => i) })
  const invert = () => { const s = new Set(selVerts); setStudio({ selVerts: m.v.map((_, i) => i).filter((i) => !s.has(i)) }) }
  return (
    <div className="sculpt-panel" role="dialog" aria-label="Sculpt" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div className="sculpt-head">
        <b className="ellipsis">Sculpt: {part.name}</b>
        <button type="button" className="small-btn primary" onClick={done}>Done</button>
      </div>
      <p className="muted small">{m.v.length} points · {m.f.length} faces · {selVerts.length} selected</p>
      <Row label="Add points">
        <button type="button" className="small-btn" title="Splits every face into smaller ones. The shape stays the same." onClick={() => run((x) => subdivideFlat(x, 1))}>Keep shape</button>
        <button type="button" className="small-btn" title="Adds points and rounds the surface (Catmull-Clark)." onClick={() => run((x) => subdivide(x, 1))}>Smooth</button>
      </Row>
      <Row label="Select">
        <Seg label="Selection tool" value={sc.pick} onChange={(v) => set({ pick: v })} options={[{ v: 'click', label: 'Click', title: 'Click a point. Drag to orbit.' }, { v: 'lasso', label: 'Lasso', title: 'Drag a free outline around points' }, { v: 'box', label: 'Box' }]} />
      </Row>
      <div className="btn-grid three">
        <button type="button" className="small-btn" onClick={all}>All</button>
        <button type="button" className="small-btn" onClick={() => setStudio({ selVerts: [] })}>None</button>
        <button type="button" className="small-btn" onClick={invert}>Invert</button>
      </div>
      <label className="check" title="Skip points on the far side of the part"><input type="checkbox" checked={sc.frontOnly} onChange={(e) => set({ frontOnly: e.target.checked })} /> Front points only</label>
      <label className="check" title="Points near the selection follow, fading with distance"><input type="checkbox" checked={sc.soft} onChange={(e) => set({ soft: e.target.checked })} /> Soft move (like clay)</label>
      {sc.soft && (
        <>
          <Row label="Reach"><Num label="Soft move radius (m)" value={sc.radius} step={0.01} min={0.01} max={3} unit="m" onChange={(n) => set({ radius: n })} /></Row>
          <Row label="Falloff"><Seg label="Falloff" value={sc.falloff === 'none' ? 'smooth' : sc.falloff} onChange={(v) => set({ falloff: v })} options={[{ v: 'smooth', label: 'Smooth' }, { v: 'linear', label: 'Linear' }, { v: 'sharp', label: 'Sharp' }]} /></Row>
        </>
      )}
      <label className="check"><input type="checkbox" checked={!!m.smooth} onChange={(e) => updatePart(part.id, { mesh: { ...m, smooth: e.target.checked } })} /> Smooth shading</label>
      <p className="muted small">Click or drag to select. Shift adds, Ctrl/Cmd removes. Alt+drag orbits, right-drag pans. Esc leaves.</p>
      {sc.error && <p className="error">{sc.error}</p>}
    </div>
  )
}
