import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { useStore } from './store'
import { claim, showMenu3d } from './contextMenu'
import { buildMenu } from './menus'
import { addWall, addZone, ensureWalls, FLOOR_PRESETS, insertOpening, itemsInOpening, openingAt, moveEndpoint, nearestWall, snapPoint, wallFrame, wallLength, type P2 } from './plan'
import { variantOf, type SceneData } from '../shared/schema'

const st = () => useStore.getState()
const fmt = (m: number) => `${m.toFixed(2)} m`

/** Floor-plan tools in the viewport: draw walls and partitions, drag rooms, place doors and windows, edit walls. */
export function BuildLayer() {
  const tool = useStore((s) => s.buildTool)
  const controls = useThree((s) => s.controls) as any
  const scene = useStore((s) => s.scene)
  const selectedWall = useStore((s) => s.selectedWall)
  const selectedOpening = useStore((s) => s.selectedOpening)
  const snapOn = useStore((s) => s.snap)
  const build = useStore((s) => s.build)
  const [chain, setChain] = useState<P2[]>([])
  const [cursor, setCursor] = useState<{ p: P2; kind: string } | null>(null)
  const [rectStart, setRectStart] = useState<P2 | null>(null)
  const [hint, setHint] = useState<{ wallId: string; offset: number } | null>(null)
  const drag = useRef<{ from: P2; before: SceneData } | null>(null)
  const walls = useMemo(() => (tool ? ensureWalls(scene) : []), [scene, tool])

  // Left button draws while a drawing tool is active; orbit with the right button, pan with the middle one.
  useEffect(() => {
    if (!controls) return
    const drawing = tool && tool !== 'select'
    controls.mouseButtons = drawing
      ? { LEFT: -1, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }
      : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
    return () => { controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN } }
  }, [controls, tool])

  useEffect(() => { setChain([]); setRectStart(null); setHint(null) }, [tool])

  // Enter / Esc finish the wall chain; Esc again leaves the tool.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'TEXTAREA') return
      if (e.key === 'Escape' || e.key === 'Enter') {
        if (chain.length || rectStart) { setChain([]); setRectStart(null); e.stopPropagation() }
        else if (e.key === 'Escape' && st().buildTool && st().buildTool !== 'select') st().setBuildTool('select')
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [chain.length, rectStart])

  // Endpoint drag ends wherever the mouse is released.
  useEffect(() => {
    const up = () => {
      if (!drag.current) return
      st().agentCommit(drag.current.before)
      drag.current = null
      if (controls) controls.enabled = true
    }
    window.addEventListener('pointerup', up)
    return () => window.removeEventListener('pointerup', up)
  }, [controls])

  const [flash, setFlash] = useState('')
  useEffect(() => { if (flash) { const t = setTimeout(() => setFlash(''), 2200); return () => clearTimeout(t) } }, [flash])

  if (!tool) return null

  const wallOpts = () => {
    const b = st().build
    const H = st().scene.room.height
    return tool === 'partition'
      ? { thickness: b.partitionThickness, height: b.partitionHeight ?? H, partition: true, style: b.partitionStyle }
      : { thickness: b.wallThickness, height: b.wallHeight ?? H }
  }

  const floorPoint = (e: ThreeEvent<PointerEvent | MouseEvent>): P2 => [e.point.x, e.point.z]
  const snap = (raw: P2, prev: P2 | null, e: { altKey: boolean }) => snapPoint(raw, walls, prev, chain.slice(0, 1), !snapOn || e.altKey)

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    const raw = floorPoint(e)
    if (drag.current) {
      const r = snapPoint(raw, walls.filter((w) => !(w.start[0] === drag.current!.from[0] && w.start[1] === drag.current!.from[1]) && !(w.end[0] === drag.current!.from[0] && w.end[1] === drag.current!.from[1])), null, [], !snapOn || e.altKey)
      const s = st().scene
      st().agentApply({ ...s, walls: moveEndpoint(ensureWalls(s), drag.current.from, r.p) })
      drag.current.from = r.p
      setCursor({ p: r.p, kind: r.kind })
      return
    }
    if (tool === 'door' || tool === 'window') {
      const n = nearestWall(walls, raw)
      setHint(n && n.dist < n.wall.thickness / 2 + 0.5 ? { wallId: n.wall.id, offset: n.offset } : null)
      return
    }
    if (tool === 'select') return
    const r = snap(raw, tool === 'room' ? null : chain[chain.length - 1] ?? null, e.nativeEvent)
    setCursor({ p: r.p, kind: r.kind })
  }

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.nativeEvent.button !== 0) return
    const raw = floorPoint(e)
    if (tool === 'room') {
      setRectStart(snap(raw, null, e.nativeEvent).p)
      return
    }
    if (tool === 'select') {
      const n = nearestWall(walls, raw)
      if (n && n.dist < n.wall.thickness / 2 + 0.15) return st().selectWall(n.wall.id)
      const z = st().scene.zones?.find((z) => Math.abs(raw[0] - z.center[0]) <= z.width / 2 && Math.abs(raw[1] - z.center[1]) <= z.depth / 2)
      if (z) return st().selectZoneEdit(z.id)
      st().selectWall(null)
      st().selectZoneEdit(null)
      return
    }
    if (tool === 'door' || tool === 'window') {
      if (!hint) return
      const b = st().build
      const r = insertOpening(st().scene, hint.wallId, hint.offset, tool, tool === 'door' ? b.doorVariant : b.windowVariant)
      if ('error' in r) return setFlash(r.error)
      st().updateScene(() => r.scene)
      return
    }
    // wall / partition
    const prev = chain[chain.length - 1] ?? null
    const p = snap(raw, prev, e.nativeEvent).p
    if (!prev) return setChain([p])
    const r = addWall(st().scene, prev, p, wallOpts())
    if (r) st().updateScene(() => r.scene)
    const closed = chain.length > 1 && Math.hypot(p[0] - chain[0][0], p[1] - chain[0][1]) < 0.01
    setChain(closed ? [] : [...chain, p])
  }

  const onUp = (e: ThreeEvent<PointerEvent>) => {
    if (tool !== 'room' || !rectStart) return
    const end = snap(floorPoint(e), null, e.nativeEvent).p
    const b = st().build
    const preset = FLOOR_PRESETS.find((f) => f.id === b.floorPreset) ?? FLOOR_PRESETS[0]
    const n = (st().scene.zones?.length ?? 0) + 1
    const r = addZone(st().scene, rectStart, end, b.roomName === 'Room' ? `Room ${n}` : b.roomName, preset.type, preset.color)
    setRectStart(null)
    if (r) { st().updateScene(() => r.scene); st().setBuildTool('select'); st().selectZoneEdit(r.id) }
  }

  const last = chain[chain.length - 1]
  const preview = last && cursor && (tool === 'wall' || tool === 'partition') ? { a: last, b: cursor.p } : null
  const opts = tool === 'partition' ? { t: build.partitionThickness, h: build.partitionHeight ?? scene.room.height } : { t: build.wallThickness, h: build.wallHeight ?? scene.room.height }
  const sel = walls.find((w) => w.id === selectedWall)

  // Opening preview on the hovered wall.
  let openingPreview: JSX.Element | null = null
  if ((tool === 'door' || tool === 'window') && hint) {
    const w = walls.find((x) => x.id === hint.wallId)
    if (w) {
      const v = variantOf(tool, tool === 'door' ? build.doorVariant : build.windowVariant)!
      const L = wallLength(w)
      // Inside an existing gap the item takes the gap's size; elsewhere it cuts a new opening.
      const gap = w.openings[openingAt(w, hint.offset)]
      const width = gap ? gap.width : Math.min(v.size[0], L - 0.1)
      const off = gap ? gap.offset : Math.max(width / 2 + 0.02, Math.min(L - width / 2 - 0.02, hint.offset))
      const ux = (w.end[0] - w.start[0]) / L, uz = (w.end[1] - w.start[1]) / L
      const h = gap ? gap.height : Math.min(v.size[1], w.height - 0.05)
      const y0 = gap ? gap.sill : tool === 'door' ? 0 : v.y ?? 0.9
      const filled = gap ? itemsInOpening(scene.items, w, gap).length > 0 : false
      const action = gap ? (filled ? 'Replace' : 'Fit into gap') : ''
      openingPreview = (
        <group position={[w.start[0] + ux * off, y0 + h / 2, w.start[1] + uz * off]} rotation={[0, -wallFrame(w).angle, 0]}>
          <mesh raycast={() => null}>
            <boxGeometry args={[width, h, w.thickness + 0.04]} />
            <meshBasicMaterial color="#4da3ff" transparent opacity={0.35} depthTest={false} />
          </mesh>
          <Html center position={[0, h / 2 + 0.15, 0]} className="build-label">{action ? `${action}: ` : ''}{v.label} · {fmt(width)}</Html>
        </group>
      )
    }
  }

  return (
    <group>
      {/* Invisible floor that catches the pointer for every tool. */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.001} onPointerMove={onMove} onPointerDown={onDown} onPointerUp={onUp} onContextMenu={(e) => {
        // Drawing: right-click stops the line. Select tool: a menu for the wall or room outline under the cursor.
        if (chain.length || tool !== 'select') { claim(e.nativeEvent); e.stopPropagation(); e.nativeEvent.preventDefault(); setChain([]); return }
        const raw = floorPoint(e)
        const n = nearestWall(walls, raw)
        const wallId = n && n.dist < n.wall.thickness / 2 + 0.15 ? n.wall.id : undefined
        const z = st().scene.zones?.find((q) => Math.abs(raw[0] - q.center[0]) <= q.width / 2 && Math.abs(raw[1] - q.center[1]) <= q.depth / 2)
        showMenu3d(e, () => buildMenu(wallId, wallId ? undefined : z?.id))
      }}>
        <planeGeometry args={[400, 400]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {cursor && tool !== 'select' && tool !== 'door' && tool !== 'window' && (
        <mesh position={[cursor.p[0], 0.03, cursor.p[1]]} raycast={() => null}>
          <sphereGeometry args={[0.06, 16, 12]} />
          <meshBasicMaterial color={cursor.kind === 'endpoint' ? '#3fb950' : '#4da3ff'} depthTest={false} />
        </mesh>
      )}
      {chain[0] && <mesh position={[chain[0][0], 0.03, chain[0][1]]} raycast={() => null}><sphereGeometry args={[0.05, 12, 10]} /><meshBasicMaterial color="#f0b429" depthTest={false} /></mesh>}

      {preview && (() => {
        const L = Math.hypot(preview.b[0] - preview.a[0], preview.b[1] - preview.a[1])
        if (L < 0.01) return null
        const a = Math.atan2(preview.b[1] - preview.a[1], preview.b[0] - preview.a[0])
        return (
          <group position={[(preview.a[0] + preview.b[0]) / 2, 0, (preview.a[1] + preview.b[1]) / 2]} rotation={[0, -a, 0]}>
            <mesh position={[0, opts.h / 2, 0]} raycast={() => null}>
              <boxGeometry args={[L, opts.h, opts.t]} />
              <meshBasicMaterial color={tool === 'partition' ? '#a8d1ff' : '#4da3ff'} transparent opacity={0.4} />
            </mesh>
            <Html center position={[0, opts.h + 0.15, 0]} className="build-label">{fmt(L)}</Html>
          </group>
        )
      })()}

      {rectStart && cursor && (() => {
        const w = Math.abs(cursor.p[0] - rectStart[0]), d = Math.abs(cursor.p[1] - rectStart[1])
        return (
          <group position={[(cursor.p[0] + rectStart[0]) / 2, 0.02, (cursor.p[1] + rectStart[1]) / 2]}>
            <mesh rotation-x={-Math.PI / 2} raycast={() => null}><planeGeometry args={[Math.max(w, 0.01), Math.max(d, 0.01)]} /><meshBasicMaterial color="#4da3ff" transparent opacity={0.3} depthWrite={false} /></mesh>
            <Html center className="build-label">{w.toFixed(2)} × {d.toFixed(2)} m · {(w * d).toFixed(1)} m²</Html>
          </group>
        )
      })()}

      {openingPreview}

      {/* Selected wall: highlight, length, draggable endpoints. */}
      {tool === 'select' && sel && (() => {
        const L = wallLength(sel)
        const { angle } = wallFrame(sel)
        return (
          <>
            <group position={[(sel.start[0] + sel.end[0]) / 2, 0, (sel.start[1] + sel.end[1]) / 2]} rotation={[0, -angle, 0]}>
              <mesh position={[0, sel.height / 2, 0]} raycast={() => null}>
                <boxGeometry args={[L + 0.02, sel.height + 0.02, sel.thickness + 0.02]} />
                <meshBasicMaterial color="#4da3ff" transparent opacity={0.25} depthWrite={false} />
              </mesh>
              {selectedOpening !== null && sel.openings[selectedOpening] && (() => {
                const o = sel.openings[selectedOpening]
                return (
                  <mesh position={[o.offset - L / 2, o.sill + o.height / 2, 0]} raycast={() => null}>
                    <boxGeometry args={[o.width + 0.04, o.height + 0.04, sel.thickness + 0.06]} />
                    <meshBasicMaterial color="#f0b429" transparent opacity={0.4} depthWrite={false} depthTest={false} />
                  </mesh>
                )
              })()}
              <Html center position={[0, sel.height + 0.18, 0]} className="build-label">{fmt(L)}</Html>
            </group>
            {[sel.start, sel.end].map((p, i) => (
              <mesh
                key={i}
                position={[p[0], 0.06, p[1]]}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  drag.current = { from: p, before: st().scene }
                  if (controls) controls.enabled = false
                }}
              >
                <sphereGeometry args={[0.09, 16, 12]} />
                <meshBasicMaterial color="#ffffff" depthTest={false} />
              </mesh>
            ))}
          </>
        )
      })()}

      {flash && <Html fullscreen className="build-flash-wrap"><div className="build-flash">{flash}</div></Html>}
    </group>
  )
}
