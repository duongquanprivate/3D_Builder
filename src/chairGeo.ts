/**
 * Smooth shapes for the catalog chair: a cupped upholstered shell (back and arms in one piece, open at the front)
 * and a rounded seat pad. Both are built in unit space and scaled by the part's size, like the other catalog shapes.
 */
import * as THREE from 'three'

const ease = (t: number) => t * t * (3 - 2 * t)
/** Outline of the shell at height v (0 bottom, 1 top): center z, half width, half depth. */
function level(v: number) {
  const f = Math.pow(v, 0.8)
  const mix = (a: number, b: number) => a + (b - a) * f
  return { z0: mix(0.12, -0.07), rx: mix(0.46, 0.497), rz: mix(0.37, 0.43) }
}
const REACH = Math.PI
const BOTTOM = 0.52
/** Squarer than an ellipse: |t|^(2/n) with n = 2.6. */
const sq = (t: number) => Math.sign(t) * Math.pow(Math.abs(t), 2 / 2.6)
/** Top edge of the shell: a diagonal from the high back (u = 0) down to the seat at the front (|u| = 1), as seen from the side. */
const topAt = (u: number) => {
  const L = level(1)
  const z = L.z0 - L.rz * sq(Math.cos(u * REACH))
  const t = Math.min(1, Math.max(0, (z + 0.5) / (L.z0 + L.rz + 0.5)))
  return 0.6 + 0.4 * Math.pow(1 - t, 1.15)
}

/** Unit chair shell: x -0.5..0.5, y 0..1, z -0.5..0.5 (front +z). sx, sy, sz (meters) give the texture its real scale. */
export function chairShell(sx: number, sy: number, sz: number): THREE.BufferGeometry {
  const J = 180, K = 56, wall = 0.075
  const pos: number[] = [], uv: number[] = [], idx: number[] = []
  const at = (u: number, v: number, inset: number): [number, number, number] => {
    const phi = u * REACH
    const L = level(v)
    const rx = L.rx - inset, rz = L.rz - inset
    // The top edge of the inner skin sits a little lower so the rim rolls over.
    const y = BOTTOM + v * (topAt(u) - BOTTOM)
    return [rx * sq(Math.sin(phi)), y, L.z0 - rz * sq(Math.cos(phi))]
  }
  const out = (u: number, v: number): [number, number, number] => { const L = level(v), p = u * REACH; return [Math.sin(p), 0, -Math.cos(p) + 0 * L.z0] }
  const addV = (p: [number, number, number], tu: number, tv: number) => { pos.push(...p); uv.push(tu, tv); return pos.length / 3 - 1 }
  /** Pushes a triangle, turned so that its normal faces `ref`. */
  const tri = (a: number, b: number, c: number, ref: [number, number, number]) => {
    const P = (i: number) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])
    const n = P(b).sub(P(a)).cross(P(c).sub(P(a)))
    if (n.x * ref[0] + n.y * ref[1] + n.z * ref[2] >= 0) idx.push(a, b, c); else idx.push(a, c, b)
  }
  const grid = (inset: number, sign: 1 | -1) => {
    const base = pos.length / 3
    for (let k = 0; k <= K; k++) for (let j = 0; j <= J; j++) {
      const u = -1 + (2 * j) / J, v = k / K
      addV(at(u, v, inset), (u * REACH * (sx + sz)) / 2, v * (topAt(u) - BOTTOM) * sy)
    }
    for (let k = 0; k < K; k++) for (let j = 0; j < J; j++) {
      const a = base + k * (J + 1) + j, b = a + 1, c = a + J + 1, d = c + 1
      const u = -1 + (2 * (j + 0.5)) / J, o = out(u, (k + 0.5) / K)
      const ref: [number, number, number] = [o[0] * sign, 0, o[2] * sign]
      tri(a, b, c, ref); tri(b, d, c, ref)
    }
  }
  grid(0, 1)
  grid(wall, -1)
  // Rim: the top edge and the two arm ends join the outer and inner skins in a rounded lip.
  const M = 8
  const strip = (pts: { o: [number, number, number]; i: [number, number, number] }[], lift: (n: number) => [number, number, number]) => {
    const base = pos.length / 3
    pts.forEach((p, n) => {
      const up = lift(n)
      for (let m = 0; m <= M; m++) {
        const t = m / M, bulge = Math.sin(Math.PI * t) * wall * 0.5
        addV([p.o[0] + (p.i[0] - p.o[0]) * t + up[0] * bulge, p.o[1] + (p.i[1] - p.o[1]) * t + up[1] * bulge, p.o[2] + (p.i[2] - p.o[2]) * t + up[2] * bulge], n * 0.02, t * 0.05)
      }
    })
    for (let n = 0; n < pts.length - 1; n++) for (let m = 0; m < M; m++) {
      const a = base + n * (M + 1) + m, b = a + 1, c = a + M + 1, d = c + 1
      const r = lift(n)
      tri(a, b, c, r); tri(b, d, c, r)
    }
  }
  const top = Array.from({ length: J + 1 }, (_, j) => { const u = -1 + (2 * j) / J; return { o: at(u, 1, 0), i: at(u, 1, wall) } })
  strip(top, () => [0, 1, 0])
  for (const e of [-1, 1]) {
    const ends = Array.from({ length: K + 1 }, (_, k) => ({ o: at(e, k / K, 0), i: at(e, k / K, wall) }))
    const t = new THREE.Vector3(...at(e, 0.5, 0)).sub(new THREE.Vector3(...at(e * 0.97, 0.5, 0))).normalize()
    strip(ends, () => [t.x, t.y, t.z])
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** Unit seat pad: radius 1, height 1 (y -0.5..0.5), with rounded top and bottom edges. */
export function seatPad(sx: number, sy: number, sz: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = []
  const edge = Math.min(0.45, 0.04 / Math.max(sy, 0.01) * 1.6)
  const rr = 0.07 // edge radius, in unit radius
  pts.push(new THREE.Vector2(0, -0.5))
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * (Math.PI / 2); pts.push(new THREE.Vector2(1 - rr + rr * Math.sin(a), -0.5 + edge - edge * Math.cos(a))) }
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * (Math.PI / 2); pts.push(new THREE.Vector2(1 - rr + rr * Math.cos(a), 0.5 - edge + edge * Math.sin(a))) }
  pts.push(new THREE.Vector2(0, 0.5))
  const g = new THREE.LatheGeometry(pts, 48)
  const uv = g.getAttribute('uv') as THREE.BufferAttribute
  const circ = Math.PI * (sx + sz)
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * circ, uv.getY(i) * sy * 2)
  return g
}
