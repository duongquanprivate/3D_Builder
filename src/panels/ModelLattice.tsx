/**
 * Soft grid: the panel (Shape tab) and the handles in the 3D view. A grid of dots surrounds the part; click a dot (Shift for
 * several), drag the arrows, and the surface bends smoothly with it.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Line, TransformControls } from '@react-three/drei'
import { Sec, Seg } from './ModelTools'
import { useStudio, type MPart } from '../modelStudio'
import { movedCount, pointIndex, useLattice } from '../modelLattice'
const DEG = Math.PI / 180
/** Dots, lines and the move arrows of the open grid. */
export function LatticeHandles() {
  const L = useLattice()
  const part = useStudio((s) => s.doc.parts.find((p) => p.id === L.partId))
  const snap = useStudio((s) => s.snap)
  const pivot = useRef(new THREE.Object3D())
  const last = useRef(new THREE.Vector3())
  const matrix = useMemo(() => {
    const o = new THREE.Object3D()
    if (part) { o.position.set(...part.position); o.rotation.set(part.rotation[0] * DEG, part.rotation[1] * DEG, part.rotation[2] * DEG); o.scale.set(...part.scale) }
    o.updateMatrixWorld(true)
    return o.matrixWorld.clone()
  }, [part?.position, part?.rotation, part?.scale])
  const dot = useMemo(() => new THREE.SphereGeometry(1, 10, 8), [])
  const size = Math.max(0.006, Math.min(0.02, Math.max(...L.box.size) * 0.018))
  const center = useMemo(() => {
    const c = new THREE.Vector3()
    L.sel.forEach((i) => c.add(new THREE.Vector3(...(L.pts[i] ?? [0, 0, 0]))))
    return L.sel.length ? c.multiplyScalar(1 / L.sel.length).applyMatrix4(matrix) : c
  }, [L.sel.join(), L.pts, matrix])
  useEffect(() => { pivot.current.position.copy(center); last.current.copy(center) }, [center.x, center.y, center.z])
  const lines = useMemo(() => {
    const [nx, ny, nz] = L.grid
    const out: [number, number, number][][] = []
    const P = (i: number, j: number, k: number) => L.pts[pointIndex(L.grid, i, j, k)]
    if (!L.pts.length) return out
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (i < nx - 1) out.push([P(i, j, k), P(i + 1, j, k)])
      if (j < ny - 1) out.push([P(i, j, k), P(i, j + 1, k)])
      if (k < nz - 1) out.push([P(i, j, k), P(i, j, k + 1)])
    }
    return out
  }, [L.pts, L.grid])
  if (!L.partId || !part) return null
  const moved = (i: number) => Math.hypot(L.pts[i][0] - L.rest[i][0], L.pts[i][1] - L.rest[i][1], L.pts[i][2] - L.rest[i][2]) > 1e-6
  return (
    <>
      <group matrixAutoUpdate={false} matrix={matrix}>
        {lines.map((seg, n) => <Line key={n} points={seg} color="#4da3ff" lineWidth={0.8} transparent opacity={0.35} depthTest={false} />)}
        {L.pts.map((p, i) => (
          <mesh key={i} geometry={dot} position={p} scale={size * (L.sel.includes(i) ? 1.4 : 1)} renderOrder={5}
            onClick={(e) => { e.stopPropagation(); L.select(e.nativeEvent.shiftKey ? (L.sel.includes(i) ? L.sel.filter((x) => x !== i) : [...L.sel, i]) : [i]) }}>
            <meshBasicMaterial color={L.sel.includes(i) ? '#ffb020' : moved(i) ? '#7ee787' : '#4da3ff'} depthTest={false} />
          </mesh>
        ))}
      </group>
      {L.sel.length > 0 && (
        <>
          <primitive object={pivot.current} />
          <TransformControls object={pivot.current} mode="translate" size={0.7} translationSnap={snap ? 0.005 : null}
            onMouseDown={() => last.current.copy(pivot.current.position)}
            onObjectChange={() => {
              const dWorld = pivot.current.position.clone().sub(last.current)
              last.current.copy(pivot.current.position)
              if (dWorld.lengthSq() < 1e-12) return
              const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(part.rotation[0] * DEG, part.rotation[1] * DEG, part.rotation[2] * DEG))
              const d = dWorld.applyQuaternion(q.invert()).divide(new THREE.Vector3(...part.scale))
              L.move([d.x, d.y, d.z])
            }} />
        </>
      )}
    </>
  )
}
const CM = (m: number) => Math.round(m * 1000) / 10
/** The panel: start a grid on the selected part, set how soft it is, finish. */
export function SoftGridSection({ part }: { part: MPart }) {
  const L = useLattice()
  const [res, setRes] = useState<'coarse' | 'normal' | 'fine'>('normal')
  const [err, setErr] = useState('')
  const open = L.partId === part.id
  useEffect(() => { if (L.partId && L.partId !== part.id) L.done() }, [part.id])
  useEffect(() => () => { if (useLattice.getState().partId) useLattice.getState().done() }, [])
  const start = () => {
    try { L.start(part.id, res === 'coarse' ? [3, 3, 3] : res === 'fine' ? [6, 5, 6] : [4, 4, 4]); setErr('') } catch (e: any) { setErr(e.message) }
  }
  const n = open ? movedCount(L.rest, L.pts) : 0
  return (
    <Sec id="softgrid" title="Soft grid" hint="bend the whole shape" defaultOpen={false}
      help="Puts a grid of dots around the part. Click a dot (Shift+click for more), drag the arrows, and the whole surface bends smoothly, like clay inside a cage. Use it for the big shape: a rounder back, a deeper bowl, wings that lean out. Softness = how far the neighbors follow. Mirror left/right moves the opposite dot the other way, so a chair stays symmetric. Reset puts the shape back; Done keeps what you made. A coarse surface bends in steps, so use Subdivide first if it looks faceted.">
      {!open ? (
        <>
          <Seg label="Grid detail" value={res} onChange={setRes} options={[{ v: 'coarse', label: 'Few dots', title: '3 x 3 x 3' }, { v: 'normal', label: 'Normal', title: '4 x 4 x 4' }, { v: 'fine', label: 'Many dots', title: '6 x 5 x 6' }]} />
          <button type="button" className="full" disabled={!part.mesh && part.shape === 'mesh'} onClick={start}>Show the grid</button>
        </>
      ) : (
        <>
          <p className="muted small">{L.sel.length ? `${L.sel.length} dot${L.sel.length === 1 ? '' : 's'} selected. Drag the arrows.` : 'Click a dot to select it.'}{n ? ` ${n} moved.` : ''}</p>
          <div className="slide-row">
            <div className="slide-head"><span>Softness</span><b>{CM(L.soft)}cm</b></div>
            <input type="range" min={0} max={60} step={1} value={Math.round(L.soft * 100)} aria-label="Softness" onChange={(e) => L.setSoft(Number(e.target.value) / 100)} />
          </div>
          <label className="check"><input type="checkbox" checked={L.mirror} onChange={(e) => L.setMirror(e.target.checked)} /> Mirror left / right</label>
          <div className="row">
            <button type="button" className="grow" onClick={() => L.reset()} disabled={!n}>Reset</button>
            <button type="button" className="grow" onClick={() => L.cancel()}>Cancel</button>
            <button type="button" className="grow primary" onClick={() => L.done()}>Done</button>
          </div>
        </>
      )}
      {err && <p className="error">{err}</p>}
    </Sec>
  )
}
