/**
 * Shapes for the variant kinds: doors, windows, kitchen cabinets and kitchen appliances.
 * Same convention as catalog.ts: parts are boxes, cylinders and spheres relative to the
 * item's bottom-center, front facing +z.
 */
import type { Part, Role } from './catalog'
import type { Vec3 } from '../shared/schema'

const B = (x: number, y: number, z: number, w: number, h: number, d: number, c: Role, r?: Vec3): Part => ({ t: 'box', p: [x, y, z], s: [w, h, d], c, ...(r ? { r } : {}) })
const C = (x: number, y: number, z: number, rad: number, h: number, c: Role, r?: Vec3): Part => ({ t: 'cyl', p: [x, y, z], s: [rad, h, rad], c, ...(r ? { r } : {}) })
/** A disc facing +z (cylinder turned onto its side). */
const D = (x: number, y: number, z: number, rad: number, depth: number, c: Role): Part => ({ t: 'cyl', p: [x, y, z], s: [rad, depth, rad], c, r: [Math.PI / 2, 0, 0] })

/** A circular frame (or its upper half) made of short segments, facing +z. */
function ring(cx: number, cy: number, r: number, f: number, depth: number, c: Role, half = false): Part[] {
  const n = half ? 14 : 28
  const from = half ? 0 : 0, to = half ? Math.PI : Math.PI * 2
  const seg = ((to - from) / n) * (r - f / 2) * 1.08
  return Array.from({ length: n }, (_, i) => {
    const a = from + ((i + 0.5) * (to - from)) / n
    return B(cx + Math.cos(a) * (r - f / 2), cy + Math.sin(a) * (r - f / 2), 0, seg, f, depth, c, [0, 0, a + Math.PI / 2])
  })
}

// ---------- Doors ----------

function doorFrame(w: number, h: number, d: number, f = 0.06): Part[] {
  return [B(-(w / 2 - f / 2), h / 2, 0, f, h, d, 'dark'), B(w / 2 - f / 2, h / 2, 0, f, h, d, 'dark'), B(0, h - f / 2, 0, w, f, d, 'dark')]
}

/** A glazed leaf: stiles, rails and glass, centered at x. */
function glassLeaf(x: number, lw: number, lh: number, t: number, bars = 0): Part[] {
  const s = 0.08
  const parts: Part[] = [
    B(x - lw / 2 + s / 2, lh / 2, 0, s, lh, t, 'main'), B(x + lw / 2 - s / 2, lh / 2, 0, s, lh, t, 'main'),
    B(x, lh - s / 2, 0, lw, s, t, 'main'), B(x, 0.1, 0, lw, 0.2, t, 'main'),
    B(x, (lh + 0.2 - s) / 2, 0, lw - 2 * s, lh - 0.2 - s, 0.01, 'glass'),
  ]
  for (let i = 1; i <= bars; i++) parts.push(B(x, 0.2 + ((lh - 0.2 - s) * i) / (bars + 1), 0, lw - 2 * s, 0.025, t * 0.6, 'main'))
  return parts
}

function panelLeaf(x: number, lw: number, lh: number, t: number, rows = 2, cols = 2): Part[] {
  const parts: Part[] = [B(x, lh / 2, 0, lw, lh, t, 'main')]
  const pw = (lw - 0.12 - (cols - 1) * 0.08) / cols
  const ph = (lh - 0.2 - (rows - 1) * 0.1) / rows
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const px = x - lw / 2 + 0.06 + pw / 2 + c * (pw + 0.08)
    const py = 0.1 + ph / 2 + r * (ph + 0.1)
    parts.push(B(px, py, t / 2 + 0.006, pw, ph, 0.012, 'accent'))
  }
  return parts
}

const handle = (x: number, t: number): Part[] => [B(x, 1.0, t / 2 + 0.03, 0.12, 0.025, 0.025, 'metal'), B(x - 0.05, 1.0, t / 2 + 0.012, 0.02, 0.02, 0.025, 'metal')]

// ---------- Rimadesio ----------
// 'main' is the aluminium profile (or the lacquered leaf on solid doors), so its color and finish are editable.
/** Glass panel with a thin perimeter profile, optional horizontal crosspieces (Stripe / Even). */
function alGlass(x: number, y0: number, pw: number, ph: number, z: number, t: number, f = 0.022, bars = 0): Part[] {
  const parts: Part[] = [
    B(x - pw / 2 + f / 2, y0 + ph / 2, z, f, ph, t, 'main'), B(x + pw / 2 - f / 2, y0 + ph / 2, z, f, ph, t, 'main'),
    B(x, y0 + ph - f / 2, z, pw, f, t, 'main'), B(x, y0 + f / 2, z, pw, f, t, 'main'),
    B(x, y0 + ph / 2, z, pw - 2 * f, ph - 2 * f, 0.008, 'glass'),
  ]
  for (let i = 1; i <= bars; i++) {
    const y = y0 + (ph * i) / (bars + 1)
    parts.push(B(x, y, z + t / 2 + 0.004, pw - 2 * f, 0.03, 0.008, 'main'), B(x, y, z - t / 2 - 0.004, pw - 2 * f, 0.03, 0.008, 'main'))
  }
  return parts
}
/** Slim aluminium jamb around a swing door. */
const slimJamb = (w: number, h: number, d: number, f = 0.025): Part[] => [
  B(-(w / 2 - f / 2), h / 2, 0, f, h, d, 'metal'), B(w / 2 - f / 2, h / 2, 0, f, h, d, 'metal'), B(0, h - f / 2, 0, w, f, d, 'metal'),
]
/** Wall-mounted sliding track with end caps, on the +z face. */
const track = (w: number, h: number, d: number, span: number, depth = 0.05): Part[] => [B(0, h - 0.035, d / 2 + depth / 2, span, 0.07, depth, 'main')]
function rimadesio(variant: string, w: number, h: number, d: number): Part[] | null {
  const lh = h - 0.075
  switch (variant) {
    case 'rim_velaria': {
      const pw = w + 0.08
      return [...track(w, h, d, w * 2 + 0.1), ...alGlass(0, 0.008, pw, lh, d / 2 + 0.03, 0.03), B(-pw / 2 + 0.05, lh / 2, d / 2 + 0.05, 0.018, lh * 0.9, 0.012, 'main')]
    }
    case 'rim_velaria_2': {
      const pw = w / 2 + 0.05
      return [
        ...track(w, h, d, w * 2 + 0.1),
        ...alGlass(-pw / 2 + 0.01, 0.008, pw, lh, d / 2 + 0.03, 0.03), ...alGlass(pw / 2 - 0.01, 0.008, pw, lh, d / 2 + 0.03, 0.03),
        B(-0.06, lh / 2, d / 2 + 0.05, 0.018, lh * 0.9, 0.012, 'main'), B(0.06, lh / 2, d / 2 + 0.05, 0.018, lh * 0.9, 0.012, 'main'),
      ]
    }
    case 'rim_siparium': {
      // Three panels on three tracks, slightly overlapped.
      const n = 3, pw = w / n + 0.05
      const parts: Part[] = [...track(w, h, d, w + 0.1, 0.1)]
      for (let i = 0; i < n; i++) parts.push(...alGlass(-w / 2 + (w * (i + 0.5)) / n, 0.008, pw, lh, d / 2 + 0.02 + i * 0.03, 0.02, 0.018))
      return parts
    }
    case 'rim_stripe': {
      const pw = w + 0.08
      return [...track(w, h, d, w * 2 + 0.1), ...alGlass(0, 0.008, pw, lh, d / 2 + 0.03, 0.03, 0.022, Math.max(3, Math.round(lh / 0.45) - 1))]
    }
    case 'rim_moon':
    case 'rim_luxor': {
      // Coplanar: the leaf sits flush with the wall face, no visible frame, only a shadow gap.
      const g = 0.004, t = Math.min(0.05, d * 0.5), z = d / 2 - t / 2
      return [
        B(0, (h - g) / 2, z, w - 2 * g, h - g, t, 'main'),
        B(-w / 2 + g / 2, h / 2, z, g, h, t * 0.9, 'dark'), B(w / 2 - g / 2, h / 2, z, g, h, t * 0.9, 'dark'), B(0, h - g / 2, z, w, g, t * 0.9, 'dark'),
        B(w / 2 - 0.09, 1.05, d / 2 + 0.002, 0.02, 0.16, 0.006, 'metal'),
      ]
    }
    case 'rim_vela': {
      // Glass leaf pivoting in the middle of the jamb, long pull handle.
      const lw = w - 0.06, ph = h - 0.04
      return [...slimJamb(w, h, d, 0.03), ...alGlass(0, 0.006, lw, ph - 0.006, 0, 0.035, 0.03), B(lw / 2 - 0.12, ph * 0.5, 0.045, 0.02, ph * 0.55, 0.02, 'metal'), B(lw / 2 - 0.12, ph * 0.5, -0.045, 0.02, ph * 0.55, 0.02, 'metal')]
    }
    case 'rim_aura': {
      const lw = w - 0.04, ph = h - 0.022
      return [...slimJamb(w, h, d, 0.02), B(0, ph / 2, 0, lw, ph, 0.04, 'main'), B(lw / 2 - 0.004, ph / 2, 0, 0.006, ph, 0.042, 'dark'), B(lw / 2 - 0.08, 1.05, 0.025, 0.012, 0.12, 0.012, 'metal')]
    }
    case 'rim_even': {
      const lw = w - 0.05, ph = h - 0.03
      return [...slimJamb(w, h, d), ...alGlass(0, 0.005, lw, ph - 0.005, 0, 0.04, 0.025, Math.max(3, Math.round(ph / 0.45) - 1)), B(lw / 2 - 0.08, 1.05, 0.04, 0.02, 0.2, 0.02, 'metal')]
    }
    case 'rim_spin':
    case 'rim_link': {
      // Lacquered glass leaf in a thin aluminium perimeter; Link+ has the handle block built into the edge.
      const lw = w - 0.05, ph = h - 0.03, f = 0.012, t = 0.042
      const parts: Part[] = [
        ...slimJamb(w, h, d),
        B(0, ph / 2, 0, lw - 2 * f, ph - 2 * f, t * 0.8, 'main'),
        B(-lw / 2 + f / 2, ph / 2, 0, f, ph, t, 'metal'), B(lw / 2 - f / 2, ph / 2, 0, f, ph, t, 'metal'),
        B(0, ph - f / 2, 0, lw, f, t, 'metal'), B(0, f / 2, 0, lw, f, t, 'metal'),
      ]
      if (variant === 'rim_link') parts.push(B(lw / 2 - 0.05, 1.05, 0, 0.07, 0.3, t + 0.004, 'metal'))
      else parts.push(B(lw / 2 - 0.09, 1.05, t / 2 + 0.03, 0.14, 0.02, 0.02, 'metal'), B(lw / 2 - 0.09, 1.05, -t / 2 - 0.03, 0.14, 0.02, 0.02, 'metal'))
      return parts
    }
  }
  return null
}
export function doorParts(variant: string, w: number, h: number, d: number): Part[] {
  const f = 0.06
  const lw = w - 2 * f
  const lh = h - f
  const t = d * 0.45
  const rim = rimadesio(variant, w, h, d)
  if (rim) return rim
  switch (variant) {
    case 'panel':
      return [...doorFrame(w, h, d), ...panelLeaf(0, lw, lh, t), ...handle(lw / 2 - 0.1, t)]
    case 'half_glass': {
      const s = 0.1
      return [
        ...doorFrame(w, h, d),
        B(0, lh * 0.25, 0, lw, lh * 0.5, t, 'main'),
        B(-lw / 2 + s / 2, lh * 0.75, 0, s, lh * 0.5, t, 'main'), B(lw / 2 - s / 2, lh * 0.75, 0, s, lh * 0.5, t, 'main'),
        B(0, lh - s / 2, 0, lw, s, t, 'main'),
        B(0, lh * 0.75 - s / 2, 0, lw - 2 * s, lh * 0.5 - s, 0.01, 'glass'),
        ...handle(lw / 2 - 0.1, t),
      ]
    }
    case 'full_glass':
      return [...doorFrame(w, h, d), ...glassLeaf(0, lw, lh, t), ...handle(lw / 2 - 0.1, t)]
    case 'french':
      return [...doorFrame(w, h, d), ...glassLeaf(-lw / 4, lw / 2 - 0.005, lh, t, 3), ...glassLeaf(lw / 4, lw / 2 - 0.005, lh, t, 3), ...handle(-0.07, t), ...handle(0.07, t)]
    case 'double':
      return [...doorFrame(w, h, d), ...panelLeaf(-lw / 4, lw / 2 - 0.005, lh, t, 3, 1), ...panelLeaf(lw / 4, lw / 2 - 0.005, lh, t, 3, 1), ...handle(-0.08, t), ...handle(0.08, t)]
    case 'barn': {
      const z = d / 2 + 0.04
      const ah = h - 0.1
      const diag = Math.atan2(ah - 0.3, w - 0.2)
      const len = Math.hypot(ah - 0.3, w - 0.2)
      return [
        B(0, h - 0.03, d / 2 + 0.015, w * 2, 0.04, 0.02, 'metal'),
        B(-w * 0.3, h - 0.06, z, 0.05, 0.1, 0.01, 'metal'), B(w * 0.3, h - 0.06, z, 0.05, 0.1, 0.01, 'metal'),
        B(0, ah / 2, z, w, ah, 0.04, 'main'),
        ...Array.from({ length: 5 }, (_, i) => B(-w / 2 + (w * (i + 0.5)) / 5, ah / 2, z + 0.021, 0.006, ah, 0.003, 'dark')),
        B(0, ah - 0.09, z + 0.025, w, 0.12, 0.012, 'accent'), B(0, 0.09, z + 0.025, w, 0.12, 0.012, 'accent'),
        B(0, ah / 2, z + 0.03, len, 0.1, 0.012, 'accent', [0, 0, diag]),
        B(w / 2 - 0.12, 1.0, z + 0.05, 0.025, 0.4, 0.025, 'metal'),
      ]
    }
    case 'bifold': {
      const n = 4
      const pw = lw / n - 0.01
      const parts: Part[] = [...doorFrame(w, h, d)]
      for (let i = 0; i < n; i++) {
        const x = -lw / 2 + (lw * (i + 0.5)) / n
        const turn = i % 2 ? -0.12 : 0.12
        parts.push(B(x, lh / 2, Math.sin(Math.abs(turn)) * pw * 0.5 * (i % 2 ? 1 : 0), pw, lh, t * 0.7, 'main', [0, turn, 0]))
        parts.push(B(x, lh / 2, t * 0.5, pw * 0.7, lh * 0.85, 0.006, 'accent', [0, turn, 0]))
      }
      parts.push(B(-lw / 2 + 0.06, 1.0, t / 2 + 0.03, 0.025, 0.12, 0.025, 'metal'))
      return parts
    }
    case 'pivot': {
      const ff = 0.035
      return [
        ...doorFrame(w, h, d, ff),
        B(0, (h - ff) / 2, 0, w - 2 * ff, h - ff, t * 1.2, 'main'),
        B((w - 2 * ff) / 2 - 0.14, h * 0.45, t * 0.6 + 0.05, 0.03, h * 0.6, 0.03, 'metal'),
        B((w - 2 * ff) / 2 - 0.14, h * 0.25, t * 0.6 + 0.025, 0.02, 0.02, 0.05, 'metal'),
        B((w - 2 * ff) / 2 - 0.14, h * 0.65, t * 0.6 + 0.025, 0.02, 0.02, 0.05, 'metal'),
      ]
    }
    case 'arched': {
      const r = w / 2
      const hs = h - r
      return [
        B(-(w / 2 - f / 2), hs / 2, 0, f, hs, d, 'dark'), B(w / 2 - f / 2, hs / 2, 0, f, hs, d, 'dark'),
        D(0, hs, -0.005, r, t * 0.8, 'dark'),
        B(0, hs / 2, 0, lw, hs, t, 'main'),
        D(0, hs, 0, lw / 2, t, 'main'),
        B(0, hs * 0.5, t / 2 + 0.006, lw * 0.6, hs * 0.6, 0.012, 'accent'),
        ...handle(lw / 2 - 0.1, t),
      ]
    }
    default: // flush
      return [...doorFrame(w, h, d), B(0, lh / 2, 0, lw, lh, t, 'main'), ...handle(lw / 2 - 0.1, t)]
  }
}

// ---------- Windows ----------

function windowFrame(w: number, h: number, d: number, f = 0.06): Part[] {
  return [B(-(w / 2 - f / 2), h / 2, 0, f, h, d, 'main'), B(w / 2 - f / 2, h / 2, 0, f, h, d, 'main'), B(0, h - f / 2, 0, w, f, d, 'main'), B(0, f / 2, 0, w, f, d * 1.3, 'main')]
}

function sash(x: number, y: number, z: number, ww: number, hh: number): Part[] {
  const s = 0.04
  return [
    B(x - ww / 2 + s / 2, y, z, s, hh, 0.04, 'main'), B(x + ww / 2 - s / 2, y, z, s, hh, 0.04, 'main'),
    B(x, y + hh / 2 - s / 2, z, ww, s, 0.04, 'main'), B(x, y - hh / 2 + s / 2, z, ww, s, 0.04, 'main'),
    B(x, y, z, ww - 2 * s, hh - 2 * s, 0.01, 'glass'),
  ]
}

export function windowParts(variant: string, w: number, h: number, d: number): Part[] {
  const f = 0.06
  const gw = w - 2 * f
  const gh = h - 2 * f
  const glass = B(0, h / 2, 0, gw, gh, 0.01, 'glass')
  switch (variant) {
    case 'fixed':
      return [...windowFrame(w, h, d), glass]
    case 'sliding':
      return [...windowFrame(w, h, d), ...sash(-gw / 4 + 0.015, h / 2, -0.02, gw / 2 + 0.03, gh), ...sash(gw / 4 - 0.015, h / 2, 0.02, gw / 2 + 0.03, gh)]
    case 'double_hung':
      return [...windowFrame(w, h, d), ...sash(0, f + gh * 0.75, -0.015, gw, gh / 2 + 0.02), ...sash(0, f + gh * 0.25, 0.015, gw, gh / 2 + 0.02)]
    case 'awning': {
      const a = 0.28
      const cy = h - f - (gh / 2) * Math.cos(a)
      const cz = (gh / 2) * Math.sin(a)
      return [...windowFrame(w, h, d), B(0, cy, cz, gw, gh, 0.035, 'main', [-a, 0, 0]), B(0, cy + 0.006 * Math.sin(a), cz + 0.02 * Math.cos(a), gw - 0.07, gh - 0.07, 0.008, 'glass', [-a, 0, 0])]
    }
    case 'grid': {
      const parts = [...windowFrame(w, h, d), glass]
      for (const fx of [1 / 3, 2 / 3]) parts.push(B(-gw / 2 + gw * fx, h / 2, 0.006, 0.022, gh, 0.02, 'main'))
      for (const fy of [1 / 3, 2 / 3]) parts.push(B(0, f + gh * fy, 0.006, gw, 0.022, 0.02, 'main'))
      return parts
    }
    case 'arched': {
      const r = w / 2
      const hs = h - r
      return [
        B(-(w / 2 - f / 2), hs / 2, 0, f, hs, d, 'main'), B(w / 2 - f / 2, hs / 2, 0, f, hs, d, 'main'), B(0, f / 2, 0, w, f, d * 1.3, 'main'),
        ...ring(0, hs, r, f, d, 'main', true),
        B(0, (hs + f) / 2, 0, gw, hs - f, 0.01, 'glass'),
        D(0, hs, 0, r - f + 0.005, 0.01, 'glass'),
        B(0, hs, 0.008, gw, 0.03, 0.02, 'main'),
        B(0, hs + (r - f) / 2, 0.008, 0.025, r - f, 0.02, 'main'),
      ]
    }
    case 'round': {
      const r = Math.min(w, h) / 2
      return [...ring(0, h / 2, r, 0.07, d, 'main'), D(0, h / 2, 0, r - 0.065, 0.01, 'glass'), B(0, h / 2, 0.006, (r - 0.06) * 2, 0.02, 0.02, 'main'), B(0, h / 2, 0.006, 0.02, (r - 0.06) * 2, 0.02, 'main')]
    }
    case 'louvered': {
      const n = Math.max(4, Math.round(gh / 0.13))
      const parts = [...windowFrame(w, h, d)]
      for (let i = 0; i < n; i++) parts.push(B(0, f + (gh * (i + 0.5)) / n, 0, gw, gh / n + 0.02, 0.006, 'glass', [-0.45, 0, 0]))
      return parts
    }
    case 'panoramic': {
      const ff = 0.04
      return [
        ...windowFrame(w, h, d, ff),
        B(-w / 6, h / 2, 0, 0.04, h - 2 * ff, d * 0.7, 'main'), B(w / 6, h / 2, 0, 0.04, h - 2 * ff, d * 0.7, 'main'),
        B(0, h / 2, 0, w - 2 * ff, h - 2 * ff, 0.01, 'glass'),
      ]
    }
    default: // casement
      return [...windowFrame(w, h, d), B(0, h / 2, 0, 0.04, gh, d * 0.6, 'main'), glass]
  }
}

// ---------- Kitchen cabinets ----------

const PLINTH = 0.1
const TOP = 0.04

/** Base unit: plinth, carcass, worktop; fronts drawn on the front face (z = front). */
function baseUnit(w: number, h: number, d: number, top = true): { parts: Part[]; front: number; y0: number; y1: number } {
  const front = d / 2 - 0.02
  const parts: Part[] = [
    B(0, PLINTH / 2, -0.04, w - 0.02, PLINTH, d - 0.1, 'dark'),
    B(0, PLINTH + (h - PLINTH - (top ? TOP : 0)) / 2, -0.01, w, h - PLINTH - (top ? TOP : 0), d - 0.02, 'main'),
  ]
  if (top) parts.push(B(0, h - TOP / 2, 0.005, w + 0.01, TOP, d + 0.01, 'light'))
  return { parts, front: front - 0.01 + 0.001, y0: PLINTH, y1: h - (top ? TOP : 0) }
}

const vGap = (x: number, y0: number, y1: number, z: number): Part => B(x, (y0 + y1) / 2, z, 0.006, y1 - y0 - 0.01, 0.004, 'dark')
const hGap = (y: number, w: number, z: number, x = 0): Part => B(x, y, z, w - 0.01, 0.006, 0.004, 'dark')
const vHandle = (x: number, y: number, z: number, len = 0.14): Part => B(x, y, z + 0.015, 0.012, len, 0.02, 'metal')
const hHandle = (y: number, z: number, len = 0.16, x = 0): Part => B(x, y, z + 0.015, len, 0.012, 0.02, 'metal')

function doors(w: number, y0: number, y1: number, z: number, handleY: number): Part[] {
  if (w <= 0.65) return [vHandle(w / 2 - 0.06, handleY, z)]
  return [vGap(0, y0, y1, z), vHandle(-0.04, handleY, z), vHandle(0.04, handleY, z)]
}

export function cabinetParts(variant: string, w: number, h: number, d: number): Part[] {
  switch (variant) {
    case 'base_drawers': {
      const u = baseUnit(w, h, d)
      const span = u.y1 - u.y0
      const ys = [u.y0 + span * 0.38, u.y0 + span * 0.7]
      return [...u.parts, ...ys.map((y) => hGap(y, w, u.front)), hHandle(u.y0 + span * 0.2, u.front), hHandle(u.y0 + span * 0.54, u.front), hHandle(u.y0 + span * 0.86, u.front)]
    }
    case 'sink_base': {
      const u = baseUnit(w, h, d)
      return [
        ...u.parts, ...doors(w, u.y0, u.y1, u.front, u.y1 - 0.08),
        B(0, h - 0.004, 0.02, w * 0.62, 0.006, d * 0.55, 'dark'),
        C(0, h + 0.13, -d * 0.32, 0.016, 0.26, 'metal'),
        B(0, h + 0.25, -d * 0.32 + 0.09, 0.024, 0.024, 0.2, 'metal'),
      ]
    }
    case 'corner_base': {
      const run = 0.62
      const back = baseUnit(w, h, run)
      const side = baseUnit(run, h, d - run)
      const shift = (ps: Part[], dx: number, dz: number) => ps.map((p) => ({ ...p, p: [p.p[0] + dx, p.p[1], p.p[2] + dz] as Vec3 }))
      return [
        ...shift(back.parts, 0, -d / 2 + run / 2),
        ...shift(side.parts, -w / 2 + run / 2, run / 2),
        ...shift(doors(w - run, back.y0, back.y1, back.front, back.y1 - 0.08), run / 2, -d / 2 + run / 2),
        ...shift(doors(run, side.y0, side.y1, side.front, side.y1 - 0.08), -w / 2 + run / 2, run / 2),
      ]
    }
    case 'wall_cabinet': {
      const z = d / 2 + 0.001
      return [B(0, h / 2, 0, w, h, d, 'main'), ...(w > 0.65 ? [vGap(0, 0, h, z)] : []), vHandle(w > 0.65 ? -0.04 : w / 2 - 0.06, 0.1, z, 0.1), ...(w > 0.65 ? [vHandle(0.04, 0.1, z, 0.1)] : [])]
    }
    case 'wall_glass': {
      const t = 0.018
      const z = d / 2 - 0.01
      return [
        B(0, h / 2, -d / 2 + t / 2, w, h, t, 'main'),
        B(-w / 2 + t / 2, h / 2, 0, t, h, d, 'main'), B(w / 2 - t / 2, h / 2, 0, t, h, d, 'main'),
        B(0, t / 2, 0, w, t, d, 'main'), B(0, h - t / 2, 0, w, t, d, 'main'),
        B(0, h / 2, -0.01, w - 2 * t, t, d - 0.04, 'wood'),
        ...[-1, 1].flatMap((sgn) => {
          const x = (sgn * w) / 4
          return [
            B(x - w / 4 + 0.025, h / 2, z, 0.03, h, 0.02, 'main'), B(x + w / 4 - 0.025, h / 2, z, 0.03, h, 0.02, 'main'),
            B(x, h - 0.015, z, w / 2, 0.03, 0.02, 'main'), B(x, 0.015, z, w / 2, 0.03, 0.02, 'main'),
            B(x, h / 2, z, w / 2 - 0.06, h - 0.06, 0.006, 'glass'),
          ]
        }),
        B(0.03, 0.1, z + 0.015, 0.012, 0.1, 0.02, 'metal'), B(-0.03, 0.1, z + 0.015, 0.012, 0.1, 0.02, 'metal'),
      ]
    }
    case 'open_shelves': {
      const parts: Part[] = []
      for (const y of [0.015, h / 2, h - 0.015]) {
        parts.push(B(0, y, 0, w, 0.03, d, 'wood'))
        parts.push(B(-w * 0.35, y - 0.06, -d / 2 + 0.015, 0.02, 0.1, 0.03, 'metal'), B(w * 0.35, y - 0.06, -d / 2 + 0.015, 0.02, 0.1, 0.03, 'metal'))
      }
      // A few jars and plates on the shelves.
      parts.push(C(-w * 0.3, 0.1, 0, 0.05, 0.16, 'light'), C(-w * 0.15, 0.08, 0.02, 0.04, 0.12, 'accent'), B(w * 0.25, h / 2 + 0.11, -0.05, 0.22, 0.2, 0.02, 'light'), C(0.05, h / 2 + 0.07, 0, 0.045, 0.11, 'dark'))
      return parts
    }
    case 'tall_pantry': {
      const u = baseUnit(w, h, d, false)
      const split = 0.9
      return [...u.parts, hGap(split, w, u.front), ...doors(w, u.y0, split, u.front, split - 0.08), ...doors(w, split, u.y1, u.front, split + 0.12)]
    }
    case 'oven_tower': {
      const u = baseUnit(w, h, d, false)
      const z = u.front
      return [
        ...u.parts,
        hGap(0.84, w, z), hGap(1.48, w, z), hGap(1.86, w, z),
        vHandle(w / 2 - 0.06, 0.72, z),
        B(0, 1.16, z + 0.004, w - 0.06, 0.56, 0.01, 'screen'), B(0, 1.4, z + 0.03, w - 0.16, 0.022, 0.025, 'metal'),
        B(-0.05, 1.67, z + 0.004, w - 0.2, 0.3, 0.01, 'screen'), B(w / 2 - 0.08, 1.67, z + 0.004, 0.08, 0.3, 0.01, 'dark'),
        vHandle(w / 2 - 0.06, 1.98, z),
      ]
    }
    case 'island': {
      const body = d - 0.28
      const u = baseUnit(w, h, body, false)
      const zf = body / 2 - 0.01
      const parts: Part[] = [...u.parts.map((p) => ({ ...p, p: [p.p[0], p.p[1], p.p[2] - 0.12] as Vec3 })), B(0, h - 0.025, 0, w + 0.06, 0.05, d, 'light')]
      const n = Math.max(2, Math.round(w / 0.6))
      for (let i = 1; i < n; i++) parts.push(vGap(-w / 2 + (w * i) / n, u.y0, h - 0.05, -0.12 - zf))
      for (let i = 0; i < n; i++) parts.push(hHandle(h - 0.12, -0.12 - zf - 0.03, 0.14, -w / 2 + (w * (i + 0.5)) / n))
      return parts
    }
    default: { // base_doors
      const u = baseUnit(w, h, d)
      return [...u.parts, ...doors(w, u.y0, u.y1, u.front, u.y1 - 0.08)]
    }
  }
}

// ---------- Kitchen appliances ----------

export function applianceParts(variant: string, w: number, h: number, d: number): Part[] {
  const z = d / 2 + 0.002
  switch (variant) {
    case 'french_fridge':
      return [
        B(0, h / 2, 0, w, h, d, 'main'),
        B(0, h * 0.68, z, 0.006, h * 0.62, 0.004, 'dark'), B(0, h * 0.36, z, w, 0.008, 0.004, 'dark'),
        B(-0.04, h * 0.65, z + 0.025, 0.02, h * 0.32, 0.03, 'metal'), B(0.04, h * 0.65, z + 0.025, 0.02, h * 0.32, 0.03, 'metal'),
        B(0, h * 0.3, z + 0.025, w * 0.6, 0.02, 0.03, 'metal'),
        B(w * 0.25, h * 0.8, z + 0.001, 0.08, 0.1, 0.004, 'screen'),
      ]
    case 'range': {
      const parts: Part[] = [
        B(0, h / 2, 0, w, h, d, 'main'),
        B(0, h * 0.4, z, w * 0.84, h * 0.42, 0.01, 'screen'),
        B(0, h * 0.66, z + 0.03, w * 0.75, 0.022, 0.025, 'metal'),
        B(0, h - 0.01, 0, w, 0.02, d, 'dark'),
        B(0, h + 0.06, -d / 2 + 0.02, w, 0.12, 0.04, 'main'),
      ]
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(C(sx * w * 0.23, h + 0.006, sz * d * 0.2, 0.065, 0.012, 'metal'))
      for (let i = 0; i < 5; i++) parts.push({ t: 'cyl', p: [-w * 0.36 + (w * 0.72 * i) / 4, h * 0.84, z + 0.012], s: [0.018, 0.02, 0.018], c: 'dark', r: [Math.PI / 2, 0, 0] })
      return parts
    }
    case 'cooktop': {
      const parts: Part[] = [B(0, h / 2, 0, w, h, d, 'main')]
      for (const [sx, sz, r] of [[-1, -1, 0.09], [1, -1, 0.07], [-1, 1, 0.07], [1, 1, 0.09]] as const) parts.push(C(sx * w * 0.23, h + 0.001, sz * d * 0.22, r, 0.002, 'accent'))
      parts.push(B(0, h + 0.001, d / 2 - 0.04, w * 0.4, 0.002, 0.03, 'light'))
      return parts
    }
    case 'hood': {
      const ch = h - 0.36
      return [
        B(0, 0.04, 0, w, 0.08, d, 'main'),
        B(0, 0.005, 0.02, w * 0.85, 0.008, d * 0.75, 'light'),
        B(0, 0.2, -d * 0.12, w * 0.55, 0.24, d * 0.6, 'main'),
        B(0, 0.36 + ch / 2, -d * 0.2, w * 0.3, ch, d * 0.35, 'main'),
        B(w * 0.3, 0.04, d / 2 + 0.003, 0.12, 0.02, 0.004, 'dark'),
      ]
    }
    case 'wall_oven':
      return [
        B(0, h / 2, 0, w, h, d, 'main'),
        B(0, h * 0.45, z, w * 0.9, h * 0.7, 0.01, 'screen'),
        B(0, h * 0.85, z + 0.03, w * 0.7, 0.022, 0.025, 'metal'),
        B(0, h * 0.94, z, w * 0.9, h * 0.08, 0.006, 'dark'),
        B(0, h * 0.94, z + 0.004, 0.08, h * 0.04, 0.004, 'light'),
      ]
    case 'microwave':
      return [
        B(0, h / 2, 0, w, h, d, 'main'),
        B(-w * 0.12, h / 2, z, w * 0.66, h * 0.76, 0.01, 'screen'),
        B(w * 0.36, h / 2, z, w * 0.22, h * 0.84, 0.006, 'dark'),
        ...[0.68, 0.52, 0.36].map((fy) => B(w * 0.36, h * fy, z + 0.005, w * 0.14, 0.02, 0.004, 'light')),
      ]
    case 'dishwasher':
      return [
        B(0, 0.04, -0.02, w - 0.02, 0.08, d - 0.06, 'dark'),
        B(0, 0.08 + (h - 0.08) / 2, 0, w, h - 0.08, d, 'main'),
        B(0, h - 0.04, z, w, 0.06, 0.006, 'dark'),
        B(0, h - 0.11, z + 0.03, w * 0.7, 0.022, 0.025, 'metal'),
      ]
    case 'sink':
      return [
        B(0, 0.1, 0, w * 0.88, 0.17, d * 0.78, 'dark'),
        B(0, 0.18, 0, w, 0.006, d, 'main'),
        C(w * 0.2, 0.17, d * 0.05, 0.03, 0.01, 'metal'),
        C(0, 0.18 + 0.13, -d * 0.4, 0.016, 0.26, 'metal'),
        B(0, 0.18 + 0.25, -d * 0.4 + 0.1, 0.024, 0.024, 0.22, 'metal'),
        C(0.06, 0.18 + 0.05, -d * 0.4, 0.012, 0.08, 'metal'),
      ]
    case 'coffee_machine':
      return [
        B(0, h / 2, -d * 0.1, w, h, d * 0.8, 'main'),
        B(0, h * 0.85, d * 0.1, w, h * 0.3, d * 0.4, 'main'),
        B(0, h * 0.45, d * 0.12, w * 0.7, h * 0.36, d * 0.3, 'dark'),
        B(0, 0.02, d * 0.15, w * 0.8, 0.03, d * 0.4, 'metal'),
        C(0, h * 0.65, d * 0.22, 0.02, 0.05, 'metal'),
        B(0, h * 0.9, d * 0.3 + 0.001, w * 0.5, h * 0.08, 0.004, 'screen'),
      ]
    default: // fridge
      return [
        B(0, h / 2, 0, w, h, d, 'main'),
        B(0, h * 0.62, z, w, 0.008, 0.004, 'dark'),
        B(w / 2 - 0.07, h * 0.78, z + 0.025, 0.02, h * 0.24, 0.03, 'metal'),
        B(w / 2 - 0.07, h * 0.45, z + 0.025, 0.02, h * 0.2, 0.03, 'metal'),
      ]
  }
}
