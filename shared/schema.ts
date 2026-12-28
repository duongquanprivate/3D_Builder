// Scene schema shared by the browser app and the Node server.
import { KIT_KEY_RE } from './kitKey'
// Units: meters. X right, Y up, Z toward the viewer. Room is centered on the origin.

export const KINDS = [
  'sofa', 'armchair', 'chair', 'stool', 'dining_table', 'coffee_table', 'side_table', 'desk',
  'bed', 'wardrobe', 'cabinet', 'bookshelf', 'tv_stand', 'tv', 'floor_lamp', 'table_lamp',
  'ceiling_lamp', 'plant', 'rug', 'kitchen_counter', 'door', 'window', 'picture', 'mirror',
  'curtain', 'box',
  // Lighting fixtures
  'kitchen_cabinet', 'appliance',
  'downlight', 'spotlight', 'track_light', 'picture_light', 'wall_sconce', 'led_strip', 'linear_light', 'pendant', 'step_light',
  'model',
] as const
export type Kind = (typeof KINDS)[number]

export const MATERIALS = ['matte', 'wood', 'metal', 'fabric', 'glossy', 'glass'] as const
export type MaterialType = (typeof MATERIALS)[number]

export const FLOOR_TYPES = ['wood', 'tile', 'concrete', 'carpet', 'herringbone', 'marble', 'terrazzo', 'stone'] as const
export type FloorType = (typeof FLOOR_TYPES)[number]

export type Vec3 = [number, number, number]

/** Per-part override of color and/or material, plus optional fine-tuning (see the material editor). */
export interface PartStyle {
  color?: string
  material?: MaterialType
  /** Texture from the shared material library (library/materials), mapped at real-world scale. */
  texture?: string
  /** Size of one texture tile in meters (default: the texture's own). */
  scale?: number
  /** Texture rotation in degrees. */
  rotation?: number
  /** 0 = mirror smooth, 1 = fully matte (default from the material type). */
  roughness?: number
  /** 0 = dielectric, 1 = metal. */
  metalness?: number
  /** 1 = solid, lower = see-through (glass, tulle). */
  opacity?: number
  /** Relief of the texture's surface detail (normal map strength, 0-2). */
  bump?: number
  /** Clear lacquer coat on top (0-1): piano lacquer, varnished wood, car paint. */
  clearcoat?: number
  /** Soft fabric sheen (0-1): velvet, satin. */
  sheen?: number
  /** How soft the sheen is (0-1): low = a tight bright rim, high = a broad soft glow. Velvet: 0.3 to 0.5. */
  sheenRoughness?: number
  /** Color of the sheen glow (default: a lighter tone of the color). */
  sheenColor?: string
  /** Stretches the texture along its height (1 = as photographed, 2 = twice as tall). */
  stretch?: number
  /** Slides the texture sideways / up by a fraction of one tile (0-1). */
  shiftU?: number
  shiftV?: number
  /** Mirror every other tile so the seams of a photo disappear. */
  mirror?: boolean
  /** Self-illumination (0-1) in the part's color: LED panels, screens. */
  glow?: number
}
/** A part's final style: color and material always set. */
export type ResolvedStyle = PartStyle & { color: string; material: MaterialType }
/** Fine-tuning fields of PartStyle and their allowed ranges. */
export const STYLE_RANGES = {
  scale: [0.02, 10], rotation: [-360, 360], roughness: [0, 1], metalness: [0, 1], opacity: [0.05, 1],
  bump: [0, 2], clearcoat: [0, 1], sheen: [0, 1], glow: [0, 1], sheenRoughness: [0, 1], stretch: [0.25, 4], shiftU: [0, 1], shiftV: [0, 1],
} as const
export const TEXTURE_ID = /^[a-z0-9][\w-]{1,79}$/

/** Lighting circuits (layers) that scenes dim together. */
export const CIRCUITS = ['general', 'accent', 'ambient', 'task', 'decorative'] as const
export type Circuit = (typeof CIRCUITS)[number]

/**
 * Photometric settings of a light fixture.
 * tilt: degrees the beam turns from straight down toward the fixture's front (+z);
 * negative aims back (e.g. a picture light aiming at the wall), 180 points up (cove light).
 */
export interface LightSpec {
  on: boolean
  /** Color temperature in Kelvin (1800-6500). */
  kelvin: number
  /** Luminous flux in lumens at 100%. */
  lumens: number
  /** Full beam angle in degrees (spot-type fixtures). */
  beam: number
  tilt: number
  /** Dimmer 0-100. */
  dim: number
  circuit: Circuit
}

export interface LightingScene {
  id: string
  name: string
  /** Level per circuit, 0-100. */
  levels: Record<Circuit, number>
}

export type Daylight = 'day' | 'dusk' | 'night'

export interface LightingSettings {
  scenes: LightingScene[]
  activeScene: string
  daylight: Daylight
  /** Overall brightness multiplier for electric light (0.25-4). */
  exposure: number
  /** Real sun: place, date, time and orientation of the plan. Missing = from the daylight preset. */
  sun?: SunSettings
}
export interface SunSettings {
  /** Local solar time, hours (5-21). */
  time: number
  /** 1-12. */
  month: number
  /** Degrees north (Ho Chi Minh City 10.8, Hanoi 21). */
  latitude: number
  /** Compass bearing of the plan's "up" (-z): 0 = up is north, 90 = up is east. */
  north: number
  /** Cloud cover 0 (clear) - 1 (overcast). */
  clouds: number
  /** Overall daylight strength multiplier. */
  strength: number
}
export const DEFAULT_SUN: SunSettings = { time: 10.5, month: 6, latitude: 10.8, north: 0, clouds: 0.15, strength: 1 }
function sanitizeSun(raw: any): SunSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r2 = (n: number) => Math.round(n * 100) / 100
  return {
    time: r2(num(raw.time, DEFAULT_SUN.time, 0, 24)),
    month: Math.round(num(raw.month, DEFAULT_SUN.month, 1, 12)),
    latitude: r2(num(raw.latitude, DEFAULT_SUN.latitude, -66, 66)),
    north: Math.round(((num(raw.north, 0, -720, 720) % 360) + 360) % 360),
    clouds: r2(num(raw.clouds, DEFAULT_SUN.clouds, 0, 1)),
    strength: r2(num(raw.strength, 1, 0.1, 4)),
  }
}

export const DOOR_STYLES = ['none', 'left', 'right', 'double', 'sliding'] as const
export type DoorStyle = (typeof DOOR_STYLES)[number]
export const HANDLE_STYLES = ['bar', 'knob', 'edge', 'none'] as const
export type HandleStyle = (typeof HANDLE_STYLES)[number]
/** Door faces: plain board, clear / fluted glass, mirror, wood slats (lam), CNC-grooved board, shaker frame, aluminium frame with glass. */
export const DOOR_PANELS = ['solid', 'glass', 'ribbed', 'mirror', 'slat-v', 'slat-h', 'cnc-v', 'cnc-h', 'shaker', 'frame-glass'] as const
export type BuiltInPanel = (typeof DOOR_PANELS)[number]
/** A built-in face, or one an extension added (`x:<extension>:<kit>`). */
export type DoorPanel = BuiltInPanel | `x:${string}`
export const isDoorPanel = (v: unknown): v is DoorPanel => typeof v === 'string' && ((DOOR_PANELS as readonly string[]).includes(v) || KIT_KEY_RE.test(v))
/** Starting pitch (center to center of slats or grooves), gap and frame width, in meters, for each door face. */
const PANEL_BUILTIN_DEFAULTS: Record<BuiltInPanel, { pitch: number; gap: number; frame: number }> = {
  solid: { pitch: 0.05, gap: 0.012, frame: 0.07 }, glass: { pitch: 0.05, gap: 0.012, frame: 0.07 }, mirror: { pitch: 0.05, gap: 0.012, frame: 0.07 },
  ribbed: { pitch: 0.02, gap: 0.004, frame: 0.07 }, 'slat-v': { pitch: 0.05, gap: 0.02, frame: 0.07 }, 'slat-h': { pitch: 0.05, gap: 0.02, frame: 0.07 },
  'cnc-v': { pitch: 0.04, gap: 0.006, frame: 0.07 }, 'cnc-h': { pitch: 0.04, gap: 0.006, frame: 0.07 }, shaker: { pitch: 0.05, gap: 0.012, frame: 0.07 }, 'frame-glass': { pitch: 0.05, gap: 0.012, frame: 0.03 },
}
export const PANEL_DEFAULTS = (p: DoorPanel) => PANEL_BUILTIN_DEFAULTS[p as BuiltInPanel] ?? { pitch: 0.05, gap: 0.012, frame: 0.07 }
/** The door of one bay: how it opens (left or right hinge, two leaves, or sliding), its handle, and what the face looks like. */
export interface DoorSpec { style: DoorStyle; handle: HandleStyle; panel: DoorPanel; pitch: number; gap: number; frame: number; /** Values for the parameters of an extension face. */ params?: Record<string, number> }
/** Things inside a bay. `position` is the center height as a fraction of the clear height. */
export const INTERIOR_TYPES = [
  'rod', 'drawer', 'basket', 'pants', 'shoe', 'divider', 'mirror', 'desk',
  // Wardrobe fittings
  'tie', 'valet', 'hook', 'safe', 'glass', 'hamper',
  // Kitchen fittings
  'bottle', 'carousel', 'bin', 'appliance',
] as const
export type BuiltInInterior = (typeof INTERIOR_TYPES)[number]
/** A built-in thing, or one an extension added (`x:<extension>:<kit>`). */
export type InteriorType = BuiltInInterior | `x:${string}`
export const isInteriorType = (v: unknown): v is InteriorType => typeof v === 'string' && ((INTERIOR_TYPES as readonly string[]).includes(v) || KIT_KEY_RE.test(v))
/** Drawer inserts and appliance kinds, for `Interior.variant`. */
export const DRAWER_VARIANTS = ['plain', 'jewelry', 'watch', 'cutlery', 'plates', 'socks'] as const
export const APPLIANCE_VARIANTS = ['oven', 'microwave', 'dishwasher'] as const
export interface Interior {
  type: InteriorType; bay: number; position: number; height: number
  /** Drawers only: the front sits in the door plane and stays visible with the doors shut. */
  external?: boolean
  /** Desk or ledge only: how far the board reaches back from the front, in meters. */
  depth?: number
  /** Drawers: what the inside holds (jewelry tray, watch cushions, cutlery tray, plate pegs, sock grid). Appliances: oven, microwave or dishwasher. */
  variant?: string
  /** Values for the parameters of an extension kit. */
  params?: Record<string, number>
}
export const INTERIOR_HEIGHT: Record<BuiltInInterior, number> = {
  rod: 0.18, drawer: 0.18, basket: 0.18, pants: 0.1, shoe: 0.1, divider: 0.35, mirror: 1.2, desk: 0.04,
  tie: 0.08, valet: 0.08, hook: 0.06, safe: 0.3, glass: 0.008, hamper: 0.4, bottle: 0.6, carousel: 0.6, bin: 0.35, appliance: 0.6,
}
export const interiorHeight = (type: InteriorType) => INTERIOR_HEIGHT[type as BuiltInInterior] ?? 0.2
/** Kitchen cabinets: where the cabinet sits in a run and what sits on it. */
export const KITCHEN_ROLES = ['base', 'wall', 'tall', 'island'] as const
export type KitchenRole = (typeof KITCHEN_ROLES)[number]
export interface KitchenSpec {
  role: KitchenRole
  /** Height of the plinth (kickboard) under the carcass, in meters. */
  plinth: number
  /** How far the plinth stands back from the front. */
  plinthSetback: number
  /** A worktop on top. The cabinet's height includes the plinth and the worktop. */
  counter: boolean
  counterThickness: number
  /** How far the worktop reaches past the front, the back (islands) and the sides. */
  overhang: number
  backOverhang: number
  sideOverhang: number
  /** Height of the upstand along the back of the worktop; 0 for none. */
  backsplash: number
  sinks: { bay: number; bowls: 1 | 2; faucet: boolean }[]
  hobs: { bay: number; kind: 'induction' | 'gas' }[]
}
export const KITCHEN_DEFAULTS: Record<KitchenRole, KitchenSpec> = {
  base: { role: 'base', plinth: 0.1, plinthSetback: 0.05, counter: true, counterThickness: 0.03, overhang: 0.02, backOverhang: 0, sideOverhang: 0, backsplash: 0, sinks: [], hobs: [] },
  wall: { role: 'wall', plinth: 0, plinthSetback: 0.05, counter: false, counterThickness: 0.03, overhang: 0, backOverhang: 0, sideOverhang: 0, backsplash: 0, sinks: [], hobs: [] },
  tall: { role: 'tall', plinth: 0.1, plinthSetback: 0.05, counter: false, counterThickness: 0.03, overhang: 0, backOverhang: 0, sideOverhang: 0, backsplash: 0, sinks: [], hobs: [] },
  island: { role: 'island', plinth: 0.1, plinthSetback: 0.05, counter: true, counterThickness: 0.04, overhang: 0.3, backOverhang: 0.05, sideOverhang: 0.02, backsplash: 0, sinks: [], hobs: [] },
}
/** Bay widths are shares of the clear width; none may drop below this. */
export const MIN_BAY_SHARE = 0.06
export function normalizeBayWidths(raw: unknown, count: number): number[] {
  let ws = Array.isArray(raw) && raw.length === count ? raw.map((x) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 1)) : Array.from({ length: count }, () => 1)
  for (let pass = 0; pass < 3; pass++) {
    const sum = ws.reduce((a, b) => a + b, 0)
    ws = ws.map((x) => Math.max(MIN_BAY_SHARE, x / sum))
  }
  const sum = ws.reduce((a, b) => a + b, 0)
  return ws.map((x) => x / sum)
}
/** Where an LED strip runs inside a bay. */
export const LED_ROUTES = ['top', 'shelf', 'sides', 'side-left', 'side-right', 'back', 'loop'] as const
export type LedRoute = (typeof LED_ROUTES)[number]
export interface LedRun { bay: number; route: LedRoute; /** Shelf index in the bay for the "shelf" route; -1 means every shelf. */ shelf: number; on: boolean }
/** Cabinet construction: shelf positions are fractions of the clear height, per bay. */
export interface CabinetConfig {
  thickness: number
  backThickness: number
  shelves: number[][]
  /** Share of the clear width of each bay (they add up to 1). Equal by default. */
  bayWidths: number[]
  interiors: Interior[]
  leds: LedRun[]
  /** Set for kitchen cabinets: plinth, worktop, sink, hob. Wardrobes have none. */
  kitchen?: KitchenSpec
  doors: boolean
  /** One door spec per bay. `doors: false` hides all doors whatever this says. */
  bayDoors: DoorSpec[]
  open: boolean
  sheetWidth: number
  sheetHeight: number
  waste: number
}
/** Values for kit parameters: a few short names with finite numbers. */
function cleanParams(raw: any): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(raw).slice(0, 8)) if (/^[a-z][A-Za-z0-9]{0,11}$/.test(k) && typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(-100, Math.min(100, v))
  return Object.keys(out).length ? out : undefined
}
function sanitizeKitchen(raw: any, bayCount: number): KitchenSpec {
  const n = (v: unknown, fallback: number, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback
  const role: KitchenRole = KITCHEN_ROLES.includes(raw?.role) ? raw.role : 'base'
  const d = KITCHEN_DEFAULTS[role]
  const bay = (v: any) => Number.isInteger(v?.bay) && v.bay >= 0 && v.bay < bayCount
  return {
    role, plinth: n(raw.plinth, d.plinth, 0, 0.3), plinthSetback: n(raw.plinthSetback, d.plinthSetback, 0, 0.15),
    counter: raw.counter === undefined ? d.counter : raw.counter === true, counterThickness: n(raw.counterThickness, d.counterThickness, 0.01, 0.08),
    overhang: n(raw.overhang, d.overhang, 0, 0.6), backOverhang: n(raw.backOverhang, d.backOverhang, 0, 0.6), sideOverhang: n(raw.sideOverhang, d.sideOverhang, 0, 0.2), backsplash: n(raw.backsplash, d.backsplash, 0, 0.8),
    sinks: Array.isArray(raw.sinks) ? raw.sinks.slice(0, 4).filter(bay).map((v: any) => ({ bay: v.bay, bowls: v.bowls === 2 ? 2 : 1, faucet: v.faucet !== false })) : [],
    hobs: Array.isArray(raw.hobs) ? raw.hobs.slice(0, 4).filter(bay).map((v: any) => ({ bay: v.bay, kind: v.kind === 'gas' ? 'gas' : 'induction' })) : [],
  }
}
export function sanitizeCabinet(raw: any): CabinetConfig {
  const n = (v: unknown, fallback: number, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback
  const bays = Array.isArray(raw?.shelves) && raw.shelves.length ? raw.shelves.slice(0, 8) : [[0.33, 0.66], [0.5]]
  const door = (v: any, i: number): DoorSpec => {
    const panel: DoorPanel = isDoorPanel(v?.panel) ? v.panel : v?.glass === true ? 'glass' : 'solid'
    const d = PANEL_DEFAULTS(panel)
    return {
      style: DOOR_STYLES.includes(v?.style) ? v.style : i % 2 === 0 ? 'left' : 'right',
      handle: HANDLE_STYLES.includes(v?.handle) ? v.handle : 'bar',
      panel, pitch: n(v?.pitch, d.pitch, 0.01, 0.3), gap: n(v?.gap, d.gap, 0.002, 0.15), frame: n(v?.frame, d.frame, 0.02, 0.2),
      ...(cleanParams(v?.params) ? { params: cleanParams(v?.params) } : {}),
    }
  }
  const validBay = (v: any) => Number.isInteger(v?.bay) && v.bay >= 0 && v.bay < bays.length
  return {
    bayWidths: normalizeBayWidths(raw?.bayWidths, bays.length),
    bayDoors: bays.map((_: unknown, i: number) => door(Array.isArray(raw?.bayDoors) ? raw.bayDoors[i] : undefined, i)),
    thickness: n(raw?.thickness, 0.018, 0.006, 0.04), backThickness: n(raw?.backThickness, 0.006, 0.003, 0.02),
    shelves: bays.map((bay: unknown) => Array.isArray(bay) ? bay.slice(0, 15).map((x: unknown) => n(x, 0.5, 0.02, 0.98)).sort((a: number, b: number) => a - b) : []),
    interiors: Array.isArray(raw?.interiors) ? raw.interiors.slice(0, 80).filter((v: any) => isInteriorType(v?.type) && validBay(v)).map((v: any) => ({
      type: v.type, bay: v.bay, position: n(v.position, 0.5, 0, 1), height: n(v.height, interiorHeight(v.type), 0.005, 2), ...(v.type === 'drawer' && v.external === true ? { external: true } : {}), ...(v.type === 'desk' ? { depth: n(v.depth, 0.45, 0.1, 1.5) } : {}),
      ...(v.type === 'drawer' && (DRAWER_VARIANTS as readonly string[]).includes(v.variant) && v.variant !== 'plain' ? { variant: v.variant } : {}),
      ...(cleanParams(v.params) ? { params: cleanParams(v.params) } : {}),
      ...(v.type === 'appliance' ? { variant: (APPLIANCE_VARIANTS as readonly string[]).includes(v.variant) ? v.variant : 'oven' } : {}),
    })) : [],
    leds: Array.isArray(raw?.leds) ? raw.leds.slice(0, 40).filter((v: any) => LED_ROUTES.includes(v?.route) && validBay(v)).map((v: any) => ({ bay: v.bay, route: v.route, shelf: Number.isInteger(v.shelf) ? Math.max(-1, Math.min(14, v.shelf)) : -1, on: v.on !== false })) : [],
    ...(raw?.kitchen && typeof raw.kitchen === 'object' ? { kitchen: sanitizeKitchen(raw.kitchen, bays.length) } : {}),
    doors: raw?.doors !== false, open: raw?.open === true,
    sheetWidth: n(raw?.sheetWidth, 1.22, 0.1, 5), sheetHeight: n(raw?.sheetHeight, 2.44, 0.1, 5), waste: n(raw?.waste, 10, 0, 100),
  }
}
export interface Item {
  id: string
  kind: Kind
  name: string
  /** Center of the footprint at the item's base (y = elevation of the bottom). */
  position: Vec3
  /** Degrees. At 0 the item's front faces +Z. */
  rotationY: number
  /** Width (x), height (y), depth (z) in meters, before rotation. */
  size: Vec3
  color: string
  material: MaterialType
  /**
   * Overrides per part, keyed by slot: a part role for library items (e.g. "main", "wood", "metal"),
   * or "mat:<name>" for a material of an imported model. Parts without an override follow color/material.
   */
  parts?: Record<string, PartStyle>
  /** Only for kind === 'model': URL of a .glb served by the local server. */
  modelUrl?: string
  /** Only for kind === 'model' before it has loaded: longest side in meters to fit it to (default 1). */
  targetSize?: number
  /** Group this item belongs to (several items that form one object, e.g. a slat wall). */
  groupId?: string
  /** Design variant of the kind (see VARIANTS), e.g. a "french" door or a "fridge" appliance. */
  variant?: string
  /** Light output, for fixtures and lamps (defaults per kind when missing). */
  light?: Partial<LightSpec>
  /** Product photo the AI render must match. Missing = the product's default stock image; null = none. */
  illustration?: Illustration | null
  /** For kind 'model': the custom library object (Model mode) it was placed from. */
  customId?: string
  /** Custom panel construction for supported cabinet objects. */
  cabinet?: CabinetConfig
}

/** Several items treated as one object (selected, moved and listed together). */
export interface Group {
  id: string
  name: string
  /** One illustration for the whole group (e.g. a dining set); overrides the members' own. */
  illustration?: Illustration
}
/** Product photo attached to an item or group (see shared/illustrations.ts). */
export interface Illustration { url: string; libId?: string; label?: string }
const ILL_URL = /^\/(library\/illustrations|files\/[a-z0-9-]+\/assets\/references)\/[\w.-]{1,120}$/
/** Keeps a valid illustration, null (explicitly none), or undefined (use the default). */
export function sanitizeIllustration(v: any, old?: Illustration | null): Illustration | null | undefined {
  if (v === null) return null
  if (v === undefined) return old
  if (!v || typeof v.url !== 'string' || !ILL_URL.test(v.url)) return old
  return {
    url: v.url,
    ...(typeof v.libId === 'string' && /^[\w-]{1,60}$/.test(v.libId) ? { libId: v.libId } : {}),
    ...(typeof v.label === 'string' && v.label.trim() ? { label: v.label.trim().slice(0, 120) } : {}),
  }
}

export const OPENING_TYPES = ['door', 'window', 'opening'] as const
export type OpeningType = (typeof OPENING_TYPES)[number]

export interface Opening {
  type: OpeningType
  /** Distance in meters from the wall's start point to the opening's center. */
  offset: number
  width: number
  height: number
  /** Height of the bottom edge above the floor (0 for doors and open passages). */
  sill: number
}

export const WALL_STYLES = ['solid', 'glass', 'frosted', 'slat'] as const
export type WallStyle = (typeof WALL_STYLES)[number]

/** Paint finishes for a wall, from flat to glossy. */
export const WALL_FINISHES = ['matte', 'eggshell', 'satin', 'gloss', 'plaster', 'concrete'] as const
export type WallFinish = (typeof WALL_FINISHES)[number]
/** A straight wall segment on the floor plan, in plan coordinates [x, z]. */
export interface Wall {
  id: string
  start: [number, number]
  end: [number, number]
  thickness: number
  height: number
  openings: Opening[]
  /** A partition (interior divider) rather than a structural wall. */
  partition?: boolean
  /** How it is built: solid (plaster/drywall), glass, frosted glass or wood slats. */
  style?: WallStyle
  /** Own color; defaults to the room's wall color. */
  color?: string
  /** Paint finish; defaults to matte. */
  finish?: WallFinish
  /** Paint brand and name the color was picked from, e.g. "Jotun 0552 Tudor". */
  paint?: string
}

/** Design variants per kind: default size, elevation (y of the base) and label. */
export interface VariantSpec { id: string; label: string; size: Vec3; y?: number; color?: string; material?: MaterialType; /** Brand or collection, shown as its own section in pickers. */ group?: string }
export const VARIANTS: Partial<Record<Kind, VariantSpec[]>> = {
  door: [
    { id: 'flush', label: 'Flush door', size: [0.9, 2.1, 0.1] },
    { id: 'panel', label: 'Four-panel door', size: [0.9, 2.1, 0.1] },
    { id: 'half_glass', label: 'Half-glass door', size: [0.9, 2.1, 0.1] },
    { id: 'full_glass', label: 'Glass door', size: [0.9, 2.1, 0.1] },
    { id: 'french', label: 'French doors', size: [1.5, 2.1, 0.1] },
    { id: 'double', label: 'Double panel doors', size: [1.5, 2.1, 0.1] },
    { id: 'barn', label: 'Sliding barn door', size: [1.0, 2.2, 0.12] },
    { id: 'bifold', label: 'Bifold door', size: [1.2, 2.1, 0.1] },
    { id: 'pivot', label: 'Pivot door', size: [1.2, 2.4, 0.1] },
    { id: 'arched', label: 'Arched door', size: [1.0, 2.3, 0.1] },
    // Rimadesio (Italy): sliding glass systems and coplanar / minimal swing doors.
    { id: 'rim_velaria', label: 'Rimadesio Velaria', group: 'Rimadesio', size: [1.2, 2.6, 0.1], color: '#3a3936', material: 'metal' },
    { id: 'rim_velaria_2', label: 'Rimadesio Velaria double', group: 'Rimadesio', size: [1.8, 2.6, 0.1], color: '#3a3936', material: 'metal' },
    { id: 'rim_siparium', label: 'Rimadesio Siparium', group: 'Rimadesio', size: [2.4, 2.6, 0.14], color: '#2a2a2a', material: 'metal' },
    { id: 'rim_stripe', label: 'Rimadesio Stripe', group: 'Rimadesio', size: [1.1, 2.6, 0.1], color: '#3a3936', material: 'metal' },
    { id: 'rim_moon', label: 'Rimadesio Moon', group: 'Rimadesio', size: [0.9, 2.6, 0.12], color: '#ece7df', material: 'matte' },
    { id: 'rim_luxor', label: 'Rimadesio Luxor', group: 'Rimadesio', size: [0.9, 2.4, 0.12], color: '#6b4a33', material: 'wood' },
    { id: 'rim_vela', label: 'Rimadesio Vela', group: 'Rimadesio', size: [0.9, 2.4, 0.1], color: '#3a3936', material: 'metal' },
    { id: 'rim_aura', label: 'Rimadesio Aura', group: 'Rimadesio', size: [0.9, 2.4, 0.1], color: '#d9d6cf', material: 'matte' },
    { id: 'rim_even', label: 'Rimadesio Even', group: 'Rimadesio', size: [0.9, 2.4, 0.1], color: '#3a3936', material: 'metal' },
    { id: 'rim_spin', label: 'Rimadesio Spin', group: 'Rimadesio', size: [0.9, 2.4, 0.1], color: '#4a4f55', material: 'glossy' },
    { id: 'rim_link', label: 'Rimadesio Link+', group: 'Rimadesio', size: [0.9, 2.4, 0.1], color: '#8c8f86', material: 'glossy' },
  ],
  window: [
    { id: 'casement', label: 'Casement', size: [1.4, 1.2, 0.1], y: 0.9 },
    { id: 'fixed', label: 'Fixed picture', size: [1.4, 1.2, 0.1], y: 0.9 },
    { id: 'sliding', label: 'Sliding', size: [1.6, 1.2, 0.12], y: 0.9 },
    { id: 'double_hung', label: 'Double-hung', size: [0.9, 1.5, 0.1], y: 0.8 },
    { id: 'awning', label: 'Awning', size: [1.0, 0.6, 0.1], y: 1.4 },
    { id: 'grid', label: 'Grid (colonial)', size: [1.2, 1.4, 0.1], y: 0.85 },
    { id: 'arched', label: 'Arched', size: [1.0, 1.6, 0.1], y: 0.8 },
    { id: 'round', label: 'Round', size: [0.7, 0.7, 0.1], y: 1.3 },
    { id: 'louvered', label: 'Louvered glass', size: [0.8, 1.2, 0.1], y: 1.0 },
    { id: 'panoramic', label: 'Floor-to-ceiling', size: [2.4, 2.5, 0.1], y: 0.05 },
  ],
  kitchen_cabinet: [
    { id: 'base_doors', label: 'Base cabinet', size: [0.8, 0.9, 0.62] },
    { id: 'base_drawers', label: 'Drawer base', size: [0.6, 0.9, 0.62] },
    { id: 'sink_base', label: 'Sink base', size: [0.9, 0.9, 0.62] },
    { id: 'corner_base', label: 'Corner (L) base', size: [1.0, 0.9, 1.0] },
    { id: 'wall_cabinet', label: 'Wall cabinet', size: [0.8, 0.7, 0.35], y: 1.45 },
    { id: 'wall_glass', label: 'Glass wall cabinet', size: [0.8, 0.7, 0.35], y: 1.45 },
    { id: 'open_shelves', label: 'Open shelves', size: [0.9, 0.6, 0.28], y: 1.45 },
    { id: 'tall_pantry', label: 'Tall pantry', size: [0.6, 2.2, 0.62] },
    { id: 'oven_tower', label: 'Oven tower', size: [0.6, 2.2, 0.62] },
    { id: 'island', label: 'Kitchen island', size: [1.8, 0.92, 0.9] },
  ],
  appliance: [
    { id: 'fridge', label: 'Refrigerator', size: [0.7, 1.85, 0.68], material: 'metal' },
    { id: 'french_fridge', label: 'French-door fridge', size: [0.9, 1.8, 0.72], material: 'metal' },
    { id: 'range', label: 'Range cooker', size: [0.6, 0.92, 0.62], material: 'metal' },
    { id: 'cooktop', label: 'Induction hob', size: [0.6, 0.05, 0.52], y: 0.9, color: '#1a1b1f', material: 'glossy' },
    { id: 'hood', label: 'Chimney hood', size: [0.9, 1.0, 0.5], y: 1.55, material: 'metal' },
    { id: 'wall_oven', label: 'Built-in oven', size: [0.6, 0.6, 0.56], y: 0.85, color: '#1f2024', material: 'glossy' },
    { id: 'microwave', label: 'Microwave', size: [0.5, 0.3, 0.4], y: 0.92, material: 'metal' },
    { id: 'dishwasher', label: 'Dishwasher', size: [0.6, 0.82, 0.58], y: 0.02, material: 'metal' },
    { id: 'sink', label: 'Sink & faucet', size: [0.8, 0.45, 0.5], y: 0.72, material: 'metal' },
    { id: 'coffee_machine', label: 'Coffee machine', size: [0.3, 0.4, 0.4], y: 0.92, color: '#2b2b2e', material: 'matte' },
  ],
}
export const variantOf = (kind: Kind, id?: string) => VARIANTS[kind]?.find((v) => v.id === id) ?? VARIANTS[kind]?.[0]

/** A named area of the plan (a room), drawn as a floor patch. Axis-aligned rectangle. */
export interface Zone {
  id: string
  name: string
  /** Center [x, z]. */
  center: [number, number]
  width: number
  depth: number
  floorType: FloorType
  floorColor: string
}

export interface Room {
  width: number
  depth: number
  height: number
  wallColor: string
  floorColor: string
  floorType: FloorType
}

/** Special zone id meaning "the whole scene" (used when there is no floor plan). */
export const WHOLE_SCENE = '*'

/** An inspiration image, pinned to rooms so the agent and AI render follow it there. */
export interface Reference {
  id: string
  name: string
  /** Served by the local server: /uploads/ref_<id>.<ext> */
  url: string
  /** What to take from it (style, palette, materials, a specific piece...). */
  note: string
  /** Zone ids this reference applies to; WHOLE_SCENE for everywhere. */
  zones: string[]
  /** Item ids this reference shows exactly (e.g. this sofa should look like the photo). */
  items?: string[]
}

/** A saved camera ("pinned view") with the references to use when rendering it. */
export interface SavedView {
  id: string
  name: string
  position: Vec3
  target: Vec3
  /** Explicit references for this view. Empty = use the references of the rooms it sees. */
  refIds: string[]
  /** Small JPEG data URL preview. */
  thumb?: string
  /** Lens focal length in mm (35 mm full-frame equivalent). Missing = the default lens. */
  lens?: number
}
/** Default lens: matches the editor's 45° vertical field of view. */
export const DEFAULT_LENS = 29
export const LENS_RANGE = [12, 135] as const
/** Vertical field of view (degrees) of a full-frame lens. */
export const lensToFov = (mm: number) => (2 * Math.atan(12 / mm) * 180) / Math.PI

// ---------- Gypsum ceilings (drop levels) and roofs ----------
/** Lowest allowed underside of a ceiling, in meters above the floor. */
export const MIN_CLEAR_HEIGHT = 2
/** Thickness of the gypsum board plate, in meters. */
export const CEILING_PLATE = 0.02
/**
 * One level of a stepped ceiling. `inset` is the distance from the room edge to where this level starts
 * (0 for the outermost); `drop` is how far its underside hangs below the structural slab (room height).
 */
export interface CeilingLevel { inset: number; drop: number }
/** A gypsum ceiling over one room (or the whole space), made of 1 to 4 nested levels. */
export interface Ceiling {
  id: string
  /** A zone id, or WHOLE_SCENE for the whole rectangular room. One ceiling per zone. */
  zoneId: string
  color: string
  /** Outermost level first; each next level is inset further and covers the middle. */
  levels: CeilingLevel[]
  /** LED cove strip on every step. */
  cove?: boolean
  coveKelvin?: number
}
export const MAX_CEILING_LEVELS = 4
export const CEILING_PRESETS: { id: string; label: string; vi: string; levels: CeilingLevel[]; cove: boolean }[] = [
  { id: 'flat', label: 'Flat', vi: 'Trần phẳng', levels: [{ inset: 0, drop: 0.15 }], cove: false },
  { id: 'perimeter', label: 'Perimeter drop', vi: 'Thả viền / giật cấp', levels: [{ inset: 0, drop: 0.35 }, { inset: 0.5, drop: 0.15 }], cove: true },
  { id: 'center', label: 'Center drop', vi: 'Thả giữa', levels: [{ inset: 0, drop: 0.12 }, { inset: 0.8, drop: 0.3 }], cove: false },
  { id: 'two_step', label: 'Two steps', vi: 'Giật 2 cấp', levels: [{ inset: 0, drop: 0.4 }, { inset: 0.4, drop: 0.25 }, { inset: 0.8, drop: 0.1 }], cove: true },
]
export const ROOF_TYPES = ['flat', 'shed', 'gable', 'hip'] as const
export type RoofType = (typeof ROOF_TYPES)[number]
export const ROOF_MATERIALS = ['tile', 'metal', 'concrete', 'shingle'] as const
export type RoofMaterial = (typeof ROOF_MATERIALS)[number]
export const ROOF_COLORS: Record<RoofMaterial, string> = { tile: '#a5452b', metal: '#7d8890', concrete: '#9a9893', shingle: '#4b4f55' }
/** A roof over the whole building (no zoneId) or over one room. Sits on top of the walls. */
export interface Roof {
  id: string
  name?: string
  zoneId?: string
  type: RoofType
  material: RoofMaterial
  color: string
  /** Slope in degrees (ignored by flat roofs). */
  pitch: number
  /** How far the roof reaches past the walls, in meters. */
  overhang: number
  /** Thickness of the roof slab, in meters. */
  thickness: number
  /** Direction the ridge runs: along x, along z, or the longer side. Hip roofs always use the longer side. */
  ridge: 'auto' | 'x' | 'z'
  /** Height of the parapet around a flat roof, 0 for none. */
  parapet: number
}
export const ROOF_DEFAULT: Omit<Roof, 'id'> = { type: 'gable', material: 'tile', color: ROOF_COLORS.tile, pitch: 30, overhang: 0.6, thickness: 0.1, ridge: 'auto', parapet: 0 }
export interface Rect2 { cx: number; cz: number; w: number; d: number }
/** The floor rectangle a ceiling covers: its room, or the whole rectangular room. */
export function ceilingRect(scene: Pick<SceneData, 'room' | 'zones'>, zoneId: string): Rect2 {
  const z = zoneId !== WHOLE_SCENE ? scene.zones?.find((x) => x.id === zoneId) : undefined
  return z ? { cx: z.center[0], cz: z.center[1], w: z.width, d: z.depth } : { cx: 0, cz: 0, w: scene.room.width, d: scene.room.depth }
}
/** Underside height of the ceiling at a plan point, or null when no ceiling covers it. */
export function ceilingYAt(scene: Pick<SceneData, 'room' | 'zones' | 'ceilings'>, x: number, z: number): number | null {
  let best: number | null = null
  for (const c of scene.ceilings ?? []) {
    const r = ceilingRect(scene, c.zoneId)
    if (Math.abs(x - r.cx) > r.w / 2 || Math.abs(z - r.cz) > r.d / 2) continue
    let y = scene.room.height - c.levels[0].drop
    for (const l of c.levels) if (Math.abs(x - r.cx) <= r.w / 2 - l.inset && Math.abs(z - r.cz) <= r.d / 2 - l.inset) y = scene.room.height - l.drop
    best = best === null ? y : Math.min(best, y)
  }
  return best === null ? null : Math.round(best * 1000) / 1000
}
export interface SceneData {
  room: Room
  items: Item[]
  /** When non-empty, these walls replace the four walls of the rectangular room. */
  walls?: Wall[]
  zones?: Zone[]
  /** Gypsum ceilings, one per room at most. */
  ceilings?: Ceiling[]
  /** Roofs on top of the walls. */
  roofs?: Roof[]
  references?: Reference[]
  views?: SavedView[]
  groups?: Group[]
  lighting?: LightingSettings
}

export const DEFAULT_SIZES: Record<Kind, Vec3> = {
  sofa: [2.0, 0.85, 0.95],
  armchair: [0.9, 0.85, 0.9],
  chair: [0.6, 0.79, 0.6],
  stool: [0.4, 0.65, 0.4],
  dining_table: [1.6, 0.75, 0.9],
  coffee_table: [1.0, 0.4, 0.6],
  side_table: [0.5, 0.5, 0.5],
  desk: [1.4, 0.75, 0.7],
  bed: [1.6, 1.0, 2.0],
  wardrobe: [1.5, 2.2, 0.6],
  cabinet: [1.0, 0.9, 0.45],
  bookshelf: [0.9, 1.9, 0.35],
  tv_stand: [1.6, 0.45, 0.4],
  tv: [1.2, 0.7, 0.06],
  floor_lamp: [0.4, 1.6, 0.4],
  table_lamp: [0.3, 0.45, 0.3],
  ceiling_lamp: [0.6, 0.3, 0.6],
  plant: [0.6, 1.2, 0.6],
  rug: [2.4, 0.02, 1.6],
  kitchen_counter: [2.4, 0.9, 0.62],
  door: [0.9, 2.1, 0.1],
  window: [1.4, 1.2, 0.1],
  picture: [0.8, 0.6, 0.04],
  mirror: [0.7, 1.4, 0.04],
  curtain: [1.8, 2.4, 0.08],
  box: [0.5, 0.5, 0.5],
  kitchen_cabinet: [0.8, 0.9, 0.62],
  appliance: [0.7, 1.85, 0.68],
  downlight: [0.1, 0.03, 0.1],
  spotlight: [0.09, 0.1, 0.09],
  track_light: [1.2, 0.14, 0.06],
  picture_light: [0.5, 0.08, 0.14],
  wall_sconce: [0.14, 0.3, 0.12],
  led_strip: [2, 0.02, 0.04],
  linear_light: [1.2, 0.06, 0.08],
  pendant: [0.35, 0.9, 0.35],
  step_light: [0.12, 0.06, 0.03],
  model: [0, 0, 0],
}

export const DEFAULT_COLORS: Record<Kind, string> = {
  sofa: '#8a8f98', armchair: '#b08968', chair: '#cdb9a6', stool: '#c8a77a', dining_table: '#b88a5a',
  coffee_table: '#a8794d', side_table: '#a8794d', desk: '#b88a5a', bed: '#d9d4cc', wardrobe: '#d8c3a5',
  cabinet: '#d8c3a5', bookshelf: '#a8794d', tv_stand: '#6b5444', tv: '#15171c', floor_lamp: '#f2e6c9',
  table_lamp: '#f2e6c9', ceiling_lamp: '#f5f0e0', plant: '#c9b79c', rug: '#c9c2b6', kitchen_counter: '#e8e4dc',
  door: '#c8a77a', window: '#f2f2f2', picture: '#4f6d7a', mirror: '#2b2b2b', curtain: '#e3dccd',
  box: '#cccccc', kitchen_cabinet: '#e8e2d6', appliance: '#cfd2d6', downlight: '#f2f2f2', spotlight: '#1f1f22', track_light: '#1f1f22', picture_light: '#b8913a',
  wall_sconce: '#e8e2d6', led_strip: '#d8d8d8', linear_light: '#1f1f22', pendant: '#d9cbb0', step_light: '#2b2b2e',
  model: '#ffffff',
}

export const DEFAULT_ROOM: Room = {
  width: 5, depth: 4, height: 2.8,
  wallColor: '#ece7df', floorColor: '#b88a5a', floorType: 'wood',
}

/** ceilingY: underside of the ceiling where the item goes, when a gypsum ceiling is there. */
export function defaultElevation(kind: Kind, room: Room, size: Vec3, ceilingY?: number | null): number {
  const top = ceilingY ?? room.height
  if (kind === 'window') return 0.9
  if (kind === 'picture') return 1.3
  if (kind === 'mirror') return 0.5
  if (kind === 'tv') return 0.5
  if (kind === 'ceiling_lamp' || kind === 'downlight' || kind === 'spotlight' || kind === 'track_light' || kind === 'linear_light' || kind === 'pendant') return top - size[1]
  if (kind === 'picture_light') return 1.85
  if (kind === 'wall_sconce') return 1.65
  if (kind === 'led_strip') return top - 0.15
  if (kind === 'step_light') return 0.25
  return 0
}

const HEX = /^#[0-9a-fA-F]{6}$/
const num = (v: unknown, d: number, min = -1e4, max = 1e4) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v))
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d
}
const hex = (v: unknown, d: string) => (typeof v === 'string' && HEX.test(v) ? v : d)
const round = (n: number) => Math.round(n * 1000) / 1000

export function newId(prefix = 'i'): string {
  return prefix + '_' + Math.random().toString(36).slice(2, 9)
}

const OPENING_DEFAULTS: Record<OpeningType, { width: number; height: number; sill: number }> = {
  door: { width: 0.9, height: 2.1, sill: 0 },
  window: { width: 1.2, height: 1.2, sill: 0.9 },
  opening: { width: 1.0, height: 2.1, sill: 0 },
}

function sanitizeWalls(raw: unknown, roomHeight: number): Wall[] {
  if (!Array.isArray(raw)) return []
  const out: Wall[] = []
  const seen = new Set<string>()
  for (const w of raw.slice(0, 400)) {
    const s = Array.isArray(w?.start) ? w.start : []
    const e = Array.isArray(w?.end) ? w.end : []
    const start: [number, number] = [round(num(s[0], NaN, -100, 100)), round(num(s[1], NaN, -100, 100))]
    const end: [number, number] = [round(num(e[0], NaN, -100, 100)), round(num(e[1], NaN, -100, 100))]
    if (![...start, ...end].every(Number.isFinite)) continue
    const length = Math.hypot(end[0] - start[0], end[1] - start[1])
    if (length < 0.05) continue
    const height = round(num(w?.height, roomHeight, 0.3, 8))
    let id = typeof w?.id === 'string' && w.id ? w.id.slice(0, 40) : newId('w')
    if (seen.has(id)) id = newId('w')
    seen.add(id)
    const openings: Opening[] = []
    for (const o of Array.isArray(w?.openings) ? w.openings.slice(0, 20) : []) {
      const type: OpeningType = (OPENING_TYPES as readonly string[]).includes(o?.type) ? o.type : 'opening'
      const d = OPENING_DEFAULTS[type]
      const width = round(num(o?.width, d.width, 0.2, Math.max(0.2, length)))
      const sill = round(num(o?.sill, d.sill, 0, height - 0.1))
      const oh = round(num(o?.height, d.height, 0.1, height - sill))
      const offset = round(num(o?.offset, length / 2, width / 2, Math.max(width / 2, length - width / 2)))
      openings.push({ type, offset, width, height: oh, sill })
    }
    out.push({
      id, start, end, thickness: round(num(w?.thickness, 0.12, 0.02, 1)), height, openings,
      ...(w?.partition === true ? { partition: true } : {}),
      ...((WALL_STYLES as readonly string[]).includes(w?.style) && w.style !== 'solid' ? { style: w.style } : {}),
      ...(typeof w?.color === 'string' && HEX.test(w.color) ? { color: w.color } : {}),
      ...(typeof w?.paint === 'string' && w.paint.trim() ? { paint: w.paint.trim().slice(0, 80) } : {}),
      ...((WALL_FINISHES as readonly string[]).includes(w?.finish) && w.finish !== 'matte' ? { finish: w.finish } : {}),
    })
  }
  return out
}

function sanitizeZones(raw: unknown, room: Room, existing: Zone[] = []): Zone[] {
  if (!Array.isArray(raw)) return []
  const out: Zone[] = []
  const used = new Set<string>()
  for (const z of raw) {
    // A redrawn plan usually comes without ids; reuse the old id of a room with the same name
    // so references pinned to it stay attached.
    if (!(typeof z?.id === 'string' && z.id)) {
      const same = existing.find((e) => !used.has(e.id) && typeof z?.name === 'string' && e.name.toLowerCase() === z.name.trim().toLowerCase())
      if (same) z.id = same.id
    }
    if (typeof z?.id === 'string') used.add(z.id)
    const c = Array.isArray(z?.center) ? z.center : []
    const center: [number, number] = [round(num(c[0], 0, -100, 100)), round(num(c[1], 0, -100, 100))]
    out.push({
      id: typeof z?.id === 'string' && z.id ? z.id.slice(0, 40) : newId('z'),
      name: typeof z?.name === 'string' && z.name ? z.name.slice(0, 40) : 'Room',
      center,
      width: round(num(z?.width, 3, 0.3, 100)),
      depth: round(num(z?.depth, 3, 0.3, 100)),
      floorType: (FLOOR_TYPES as readonly string[]).includes(z?.floorType) ? z.floorType : room.floorType,
      floorColor: hex(z?.floorColor, room.floorColor),
    })
  }
  return out
}

function sanitizeCeilings(raw: unknown, scene: Pick<SceneData, 'room' | 'zones'>): Ceiling[] {
  if (!Array.isArray(raw)) return []
  const out: Ceiling[] = []
  const maxDrop = Math.max(0.02, scene.room.height - MIN_CLEAR_HEIGHT)
  for (const c of raw) {
    const zoneId = typeof c?.zoneId === 'string' ? c.zoneId : WHOLE_SCENE
    // A ceiling needs its room; one ceiling per room.
    if (zoneId !== WHOLE_SCENE && !scene.zones?.some((z) => z.id === zoneId)) continue
    if (out.some((x) => x.zoneId === zoneId)) continue
    const r = ceilingRect(scene, zoneId)
    const maxInset = Math.max(0, Math.min(r.w, r.d) / 2 - 0.2)
    const rawLevels: any[] = Array.isArray(c?.levels) ? c.levels.slice(0, MAX_CEILING_LEVELS) : []
    let levels: CeilingLevel[] = rawLevels
      .map((l) => ({ inset: round(num(l?.inset, 0, 0, maxInset)), drop: round(num(l?.drop, 0.15, 0.02, maxDrop)) }))
      .sort((a, b) => a.inset - b.inset)
    if (!levels.length) levels = [{ inset: 0, drop: Math.min(0.15, maxDrop) }]
    levels[0] = { ...levels[0], inset: 0 }
    // Equal insets would make a level of zero width.
    levels = levels.filter((l, i) => i === 0 || l.inset - levels[i - 1].inset >= 0.05)
    out.push({
      id: typeof c?.id === 'string' && ID_RE.test(c.id) && !out.some((x) => x.id === c.id) ? c.id : newId('c'),
      zoneId, color: hex(c?.color, '#f4f2ee'), levels,
      ...(c?.cove ? { cove: true, coveKelvin: Math.round(num(c?.coveKelvin, 3000, 1800, 6500)) } : {}),
    })
  }
  return out
}
function sanitizeRoofs(raw: unknown, zones: Zone[] | undefined): Roof[] {
  if (!Array.isArray(raw)) return []
  const out: Roof[] = []
  for (const r of raw.slice(0, 20)) {
    const zoneId = typeof r?.zoneId === 'string' && zones?.some((z) => z.id === r.zoneId) ? r.zoneId : undefined
    // A roof meant for a room that no longer exists is dropped; one without zoneId covers the building.
    if (typeof r?.zoneId === 'string' && r.zoneId !== WHOLE_SCENE && !zoneId) continue
    const material: RoofMaterial = (ROOF_MATERIALS as readonly string[]).includes(r?.material) ? r.material : ROOF_DEFAULT.material
    out.push({
      id: typeof r?.id === 'string' && ID_RE.test(r.id) && !out.some((x) => x.id === r.id) ? r.id : newId('rf'),
      ...(typeof r?.name === 'string' && r.name.trim() ? { name: r.name.trim().slice(0, 40) } : {}),
      ...(zoneId ? { zoneId } : {}),
      type: (ROOF_TYPES as readonly string[]).includes(r?.type) ? r.type : ROOF_DEFAULT.type,
      material, color: hex(r?.color, ROOF_COLORS[material]),
      pitch: round(num(r?.pitch, ROOF_DEFAULT.pitch, 3, 60)),
      overhang: round(num(r?.overhang, ROOF_DEFAULT.overhang, 0, 3)),
      thickness: round(num(r?.thickness, ROOF_DEFAULT.thickness, 0.04, 0.6)),
      ridge: r?.ridge === 'x' || r?.ridge === 'z' ? r.ridge : 'auto',
      parapet: round(num(r?.parapet, 0, 0, 1.5)),
    })
  }
  return out
}
/** Reference images live in the project folder (older scenes used /uploads). */
const REF_URL_RE = /^(\/files\/[a-z0-9][a-z0-9-]{2,60}\/assets\/references|\/uploads)\/ref_[\w-]{6,64}\.(jpg|jpeg|png|webp)$/
const ID_RE = /^[\w*.-]{1,40}$/
const vec3 = (v: unknown): Vec3 | null =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? [round(v[0]), round(v[1]), round(v[2])] : null

function sanitizeReferences(raw: unknown): Reference[] {
  if (!Array.isArray(raw)) return []
  const out: Reference[] = []
  for (const r of raw.slice(0, 80)) {
    if (!r || typeof r.url !== 'string' || !REF_URL_RE.test(r.url)) continue
    const id = typeof r.id === 'string' && ID_RE.test(r.id) ? r.id : newId('ref')
    if (out.some((x) => x.id === id)) continue
    out.push({
      id,
      url: r.url,
      name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : 'Reference',
      note: typeof r.note === 'string' ? r.note.slice(0, 400) : '',
      zones: Array.isArray(r.zones)
        ? [...new Set<string>(r.zones.filter((z: unknown): z is string => typeof z === 'string' && ID_RE.test(z)))].slice(0, 30)
        : [],
      ...((items) => (items.length ? { items } : {}))(
        Array.isArray(r.items) ? [...new Set<string>(r.items.filter((z: unknown): z is string => typeof z === 'string' && ID_RE.test(z)))].slice(0, 30) : [],
      ),
    })
  }
  return out
}

function sanitizeViews(raw: unknown): SavedView[] {
  if (!Array.isArray(raw)) return []
  const out: SavedView[] = []
  for (const v of raw.slice(0, 40)) {
    const position = vec3(v?.position)
    const target = vec3(v?.target)
    if (!position || !target) continue
    out.push({
      id: typeof v.id === 'string' && ID_RE.test(v.id) ? v.id : newId('view'),
      name: typeof v.name === 'string' && v.name.trim() ? v.name.trim().slice(0, 60) : 'View',
      position, target,
      refIds: Array.isArray(v.refIds) ? v.refIds.filter((x: unknown): x is string => typeof x === 'string' && ID_RE.test(x)).slice(0, 12) : [],
      ...(typeof v.thumb === 'string' && v.thumb.startsWith('data:image/jpeg;base64,') && v.thumb.length < 80000 ? { thumb: v.thumb } : {}),
      ...(typeof v.lens === 'number' && Number.isFinite(v.lens) ? { lens: Math.round(Math.min(LENS_RANGE[1], Math.max(LENS_RANGE[0], v.lens))) } : {}),
    })
  }
  return out
}

/** Kinds that emit light, with their default photometry. */
export const LIGHT_DEFAULTS: Partial<Record<Kind, LightSpec>> = {
  downlight: { on: true, kelvin: 2700, lumens: 800, beam: 60, tilt: 0, dim: 100, circuit: 'general' },
  spotlight: { on: true, kelvin: 3000, lumens: 500, beam: 30, tilt: 25, dim: 100, circuit: 'accent' },
  track_light: { on: true, kelvin: 3000, lumens: 1200, beam: 30, tilt: 30, dim: 100, circuit: 'accent' },
  picture_light: { on: true, kelvin: 2700, lumens: 300, beam: 80, tilt: -25, dim: 100, circuit: 'accent' },
  wall_sconce: { on: true, kelvin: 2700, lumens: 400, beam: 120, tilt: 0, dim: 100, circuit: 'decorative' },
  led_strip: { on: true, kelvin: 2700, lumens: 900, beam: 120, tilt: 180, dim: 100, circuit: 'ambient' },
  linear_light: { on: true, kelvin: 3500, lumens: 2000, beam: 110, tilt: 0, dim: 100, circuit: 'general' },
  pendant: { on: true, kelvin: 2700, lumens: 700, beam: 120, tilt: 0, dim: 100, circuit: 'decorative' },
  step_light: { on: true, kelvin: 2700, lumens: 60, beam: 90, tilt: 30, dim: 100, circuit: 'decorative' },
  floor_lamp: { on: true, kelvin: 2700, lumens: 1200, beam: 120, tilt: 0, dim: 100, circuit: 'decorative' },
  table_lamp: { on: true, kelvin: 2700, lumens: 450, beam: 120, tilt: 0, dim: 100, circuit: 'task' },
  ceiling_lamp: { on: true, kelvin: 3000, lumens: 1600, beam: 120, tilt: 0, dim: 100, circuit: 'general' },
}
export const isLightKind = (k: Kind) => !!LIGHT_DEFAULTS[k]

/** Full light settings of an item (its own values over the kind's defaults). */
export function lightOf(item: Item): LightSpec | null {
  const d = LIGHT_DEFAULTS[item.kind]
  return d ? { ...d, ...item.light } : null
}

function sanitizeLight(raw: unknown, old?: Partial<LightSpec>): Partial<LightSpec> | undefined {
  if (raw === undefined) return old
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  const out: Partial<LightSpec> = { ...(old ?? {}) }
  if (typeof r.on === 'boolean') out.on = r.on
  if (r.kelvin !== undefined) out.kelvin = Math.round(num(r.kelvin, 2700, 1800, 6500))
  if (r.lumens !== undefined) out.lumens = Math.round(num(r.lumens, 800, 0, 20000))
  if (r.beam !== undefined) out.beam = round(num(r.beam, 40, 5, 170))
  if (r.tilt !== undefined) out.tilt = round(num(r.tilt, 0, -180, 180))
  if (r.dim !== undefined) out.dim = Math.round(num(r.dim, 100, 0, 100))
  if ((CIRCUITS as readonly string[]).includes(r.circuit as string)) out.circuit = r.circuit as Circuit
  return Object.keys(out).length ? out : undefined
}

export const DEFAULT_LIGHTING: LightingSettings = {
  scenes: [
    { id: 'all', name: 'All on', levels: { general: 100, accent: 100, ambient: 100, task: 100, decorative: 100 } },
    { id: 'evening', name: 'Evening', levels: { general: 35, accent: 80, ambient: 90, task: 40, decorative: 100 } },
    { id: 'night', name: 'Night', levels: { general: 0, accent: 30, ambient: 60, task: 0, decorative: 50 } },
    { id: 'movie', name: 'Movie', levels: { general: 0, accent: 15, ambient: 35, task: 0, decorative: 0 } },
  ],
  activeScene: 'all',
  daylight: 'day',
  exposure: 1,
}

function sanitizeLighting(raw: any): LightingSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const scenes: LightingScene[] = []
  for (const sc of Array.isArray(raw.scenes) ? raw.scenes.slice(0, 20) : []) {
    if (!sc || typeof sc.id !== 'string' || !ID_RE.test(sc.id) || scenes.some((x) => x.id === sc.id)) continue
    const levels = {} as Record<Circuit, number>
    for (const c of CIRCUITS) levels[c] = Math.round(num(sc.levels?.[c], 100, 0, 100))
    scenes.push({ id: sc.id, name: typeof sc.name === 'string' && sc.name.trim() ? sc.name.trim().slice(0, 40) : 'Scene', levels })
  }
  if (!scenes.length) scenes.push(...DEFAULT_LIGHTING.scenes)
  return {
    scenes,
    activeScene: scenes.some((x) => x.id === raw.activeScene) ? raw.activeScene : scenes[0].id,
    daylight: raw.daylight === 'dusk' || raw.daylight === 'night' ? raw.daylight : 'day',
    exposure: round(num(raw.exposure, 1, 0.25, 4)),
    ...((sun) => (sun ? { sun } : {}))(sanitizeSun(raw.sun)),
  }
}

const SLOT_RE = /^[\w:.\- ]{1,80}$/
/** Texture and fine-tuning fields of a part style, clamped to their ranges. */
export function sanitizeStyleExtras(v: any): Partial<PartStyle> {
  const out: Partial<PartStyle> = {}
  if (!v || typeof v !== 'object') return out
  if (typeof v.texture === 'string' && TEXTURE_ID.test(v.texture)) out.texture = v.texture
  if (typeof v.sheenColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.sheenColor)) out.sheenColor = v.sheenColor
  if (v.mirror === true) out.mirror = true
  for (const [k, [lo, hi]] of Object.entries(STYLE_RANGES)) {
    const n = v[k]
    if (typeof n === 'number' && Number.isFinite(n)) (out as any)[k] = Math.round(Math.min(hi, Math.max(lo, n)) * 1000) / 1000
  }
  return out
}

function sanitizeParts(raw: unknown, old?: Record<string, PartStyle>): Record<string, PartStyle> | undefined {
  if (raw === undefined) return old
  if (!raw || typeof raw !== 'object') return undefined
  const out: Record<string, PartStyle> = {}
  for (const [k, v] of Object.entries(raw as Record<string, any>).slice(0, 60)) {
    if (!SLOT_RE.test(k) || !v || typeof v !== 'object') continue
    const style: PartStyle = {}
    if (typeof v.color === 'string' && HEX.test(v.color)) style.color = v.color
    if ((MATERIALS as readonly string[]).includes(v.material)) style.material = v.material
    Object.assign(style, sanitizeStyleExtras(v))
    if (Object.keys(style).length) out[k] = style
  }
  return Object.keys(out).length ? out : undefined
}

/** Coerces untrusted JSON (LLM output, imported file) into a valid SceneData. */
export function sanitizeScene(raw: any, existing?: SceneData): SceneData {
  const r = raw?.room ?? {}
  // Missing room fields fall back to the defaults (a new project starts with an empty room object).
  const base: Room = { ...DEFAULT_ROOM, ...(existing?.room ?? {}) }
  const room: Room = {
    width: round(num(r.width, base.width, 1.5, 100)),
    depth: round(num(r.depth, base.depth, 1.5, 100)),
    height: round(num(r.height, base.height, 2, 8)),
    wallColor: hex(r.wallColor, base.wallColor),
    floorColor: hex(r.floorColor, base.floorColor),
    floorType: (FLOOR_TYPES as readonly string[]).includes(r.floorType) ? r.floorType : base.floorType,
  }

  const prev = new Map((existing?.items ?? []).map((i) => [i.id, i]))
  const seen = new Set<string>()
  const items: Item[] = []
  for (const it of Array.isArray(raw?.items) ? raw.items : []) {
    let kind: Kind = (KINDS as readonly string[]).includes(it?.kind) ? it.kind : 'box'
    let id = typeof it?.id === 'string' && it.id ? it.id : newId()
    if (seen.has(id)) id = newId()
    const old = prev.get(id)
    let modelUrl: string | undefined
    if (kind === 'model') {
      modelUrl = old?.modelUrl
      if (!modelUrl) kind = 'box' // the model URL cannot be invented
    }
    const def = DEFAULT_SIZES[kind]
    const sizeIn = Array.isArray(it?.size) ? it.size : []
    const posIn = Array.isArray(it?.position) ? it.position : []
    const size: Vec3 = [
      round(num(sizeIn[0], old?.size[0] ?? def[0], 0.01, 30)),
      round(num(sizeIn[1], old?.size[1] ?? def[1], 0.01, 30)),
      round(num(sizeIn[2], old?.size[2] ?? def[2], 0.01, 30)),
    ]
    seen.add(id)
    items.push({
      id,
      kind,
      name: typeof it?.name === 'string' && it.name ? it.name.slice(0, 60) : kind.replace('_', ' '),
      position: [round(num(posIn[0], 0)), round(num(posIn[1], 0, -1, 10)), round(num(posIn[2], 0))],
      rotationY: round(num(it?.rotationY, 0, -3600, 3600)),
      size,
      color: hex(it?.color, old?.color ?? DEFAULT_COLORS[kind]),
      material: (MATERIALS as readonly string[]).includes(it?.material) ? it.material : old?.material ?? 'matte',
      ...((parts) => (parts ? { parts } : {}))(sanitizeParts(it?.parts, old?.parts)),
      ...((v) => (v ? { variant: v } : {}))(
        VARIANTS[kind]?.some((x) => x.id === it?.variant) ? it.variant : VARIANTS[kind]?.some((x) => x.id === old?.variant) ? old!.variant : undefined,
      ),
      ...((l) => (l && LIGHT_DEFAULTS[kind] ? { light: l } : {}))(sanitizeLight(it?.light, old?.light)),
      ...((g) => (g ? { groupId: g } : {}))(
        it?.groupId === null ? undefined : typeof it?.groupId === 'string' && ID_RE.test(it.groupId) ? it.groupId : old?.groupId,
      ),
      ...((ill) => (ill !== undefined ? { illustration: ill } : {}))(sanitizeIllustration(it?.illustration, old?.illustration)),
      ...((it?.cabinet ?? old?.cabinet) && ['cabinet', 'wardrobe', 'kitchen_cabinet'].includes(kind) ? { cabinet: sanitizeCabinet(it?.cabinet ?? old?.cabinet) } : {}),
      ...(modelUrl ? { modelUrl } : {}),
      ...((c) => (kind === 'model' && c ? { customId: c } : {}))(typeof it?.customId === 'string' && /^obj_[a-z0-9]{6,20}$/.test(it.customId) ? it.customId : old?.customId),
      ...(kind === 'model' && (it?.targetSize ?? old?.targetSize)
        ? { targetSize: round(num(it?.targetSize ?? old?.targetSize, 1, 0.05, 30)) }
        : {}),
    })
  }
  // Imported models can't be recreated by an LLM, so never lose them.
  for (const old of existing?.items ?? []) {
    if (old.kind === 'model' && !seen.has(old.id)) items.push(old)
  }
  // Walls and zones are kept unless the input explicitly provides them.
  const walls = raw && 'walls' in raw ? sanitizeWalls(raw.walls, room.height) : existing?.walls ?? []
  const zones = raw && 'zones' in raw ? sanitizeZones(raw.zones, room, existing?.zones) : existing?.zones ?? []
  const ceilings = sanitizeCeilings(raw && 'ceilings' in raw ? raw.ceilings : existing?.ceilings, { room, zones })
  const roofs = sanitizeRoofs(raw && 'roofs' in raw ? raw.roofs : existing?.roofs, zones)
  // Groups: keep the ones that still have members; drop memberships of unknown groups.
  const rawGroups = raw && 'groups' in raw ? raw.groups : existing?.groups
  const groups: Group[] = []
  for (const g of Array.isArray(rawGroups) ? rawGroups.slice(0, 200) : []) {
    if (!g || typeof g.id !== 'string' || !ID_RE.test(g.id) || groups.some((x) => x.id === g.id)) continue
    const prevGroup = existing?.groups?.find((x) => x.id === g.id)
    const ill = sanitizeIllustration(g.illustration, prevGroup?.illustration)
    groups.push({ id: g.id, name: typeof g.name === 'string' && g.name.trim() ? g.name.trim().slice(0, 80) : 'Group', ...(ill ? { illustration: ill } : {}) })
  }
  const groupIds = new Set(groups.map((g) => g.id))
  for (const it of items) if (it.groupId && !groupIds.has(it.groupId)) delete it.groupId
  const usedGroups = groups.filter((g) => items.some((i) => i.groupId === g.id))

  const itemIds = new Set(items.map((i) => i.id))
  const references = (raw && 'references' in raw ? sanitizeReferences(raw.references) : existing?.references ?? []).map((r) => {
    if (!r.items) return r
    const kept = r.items.filter((id) => itemIds.has(id))
    const { items: _i, ...rest } = r
    return kept.length ? { ...rest, items: kept } : rest
  })
  const refIds = new Set(references.map((r) => r.id))
  const views = (raw && 'views' in raw ? sanitizeViews(raw.views) : existing?.views ?? []).map((v) => ({ ...v, refIds: v.refIds.filter((id) => refIds.has(id)) }))
  return {
    room, items,
    ...(walls.length ? { walls } : {}), ...(zones.length ? { zones } : {}),
    ...(ceilings.length ? { ceilings } : {}), ...(roofs.length ? { roofs } : {}),
    ...(references.length ? { references } : {}), ...(views.length ? { views } : {}),
    ...(usedGroups.length ? { groups: usedGroups } : {}),
    ...((l) => (l ? { lighting: l } : {}))(raw && 'lighting' in raw ? sanitizeLighting(raw.lighting) : existing?.lighting),
  }
}
