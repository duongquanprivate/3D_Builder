/** What the Library offers: sections, room tags, and a flat list of every product (for the full-screen browser). */
import { KINDS, VARIANTS, DEFAULT_SIZES, type Kind, type Vec3 } from '../shared/schema'
import { KIND_LABELS } from './catalog'
import { SPACES } from '../shared/collections'

export const GROUPS: { label: string; kinds: Kind[] }[] = [
  { label: 'Seating', kinds: ['sofa', 'armchair', 'chair', 'stool'] },
  { label: 'Tables', kinds: ['dining_table', 'coffee_table', 'side_table', 'desk'] },
  { label: 'Storage & beds', kinds: ['bed', 'wardrobe', 'cabinet', 'bookshelf', 'tv_stand', 'kitchen_counter'] },
  { label: 'Lighting', kinds: ['downlight', 'spotlight', 'track_light', 'picture_light', 'wall_sconce', 'led_strip', 'linear_light', 'pendant', 'step_light', 'ceiling_lamp', 'floor_lamp', 'table_lamp'] },
  { label: 'Decor', kinds: ['tv', 'plant', 'rug', 'picture', 'mirror', 'curtain'] },
  { label: 'Architecture', kinds: ['box'] },
]

/** Library sections made of design variants (10 each). */
export const VARIANT_GROUPS: { label: string; kind: Kind; rooms: RoomName[] }[] = [
  { label: 'Doors', kind: 'door', rooms: [] },
  { label: 'Windows', kind: 'window', rooms: [] },
  { label: 'Kitchen cabinets', kind: 'kitchen_cabinet', rooms: ['Kitchen & dining'] },
  { label: 'Kitchen appliances', kind: 'appliance', rooms: ['Kitchen & dining'] },
]

export const ROOMS = SPACES
export type RoomName = (typeof ROOMS)[number]
const ALL_ROOMS: RoomName[] = [...ROOMS]

/** Which rooms each library item suits. */
export const ROOM_TAGS: Record<Exclude<Kind, 'model'>, RoomName[]> = {
  sofa: ['Living room'],
  armchair: ['Living room', 'Bedroom', 'Office'],
  chair: ['Kitchen & dining', 'Office'],
  stool: ['Kitchen & dining', 'Bathroom'],
  dining_table: ['Kitchen & dining'],
  coffee_table: ['Living room'],
  side_table: ['Living room', 'Bedroom'],
  desk: ['Office', 'Bedroom'],
  bed: ['Bedroom'],
  wardrobe: ['Bedroom'],
  cabinet: ['Living room', 'Bedroom', 'Kitchen & dining', 'Bathroom', 'Office'],
  bookshelf: ['Living room', 'Office'],
  tv_stand: ['Living room', 'Bedroom'],
  tv: ['Living room', 'Bedroom'],
  floor_lamp: ['Living room', 'Bedroom', 'Office'],
  table_lamp: ['Living room', 'Bedroom', 'Office'],
  ceiling_lamp: ALL_ROOMS,
  plant: ALL_ROOMS,
  rug: ['Living room', 'Bedroom', 'Office', 'Kitchen & dining'],
  kitchen_counter: ['Kitchen & dining'],
  door: ALL_ROOMS,
  window: ALL_ROOMS,
  picture: ['Living room', 'Bedroom', 'Kitchen & dining', 'Office'],
  mirror: ['Bedroom', 'Bathroom', 'Living room'],
  curtain: ['Living room', 'Bedroom', 'Office'],
  box: ALL_ROOMS,
  kitchen_cabinet: ['Kitchen & dining'],
  appliance: ['Kitchen & dining'],
  downlight: ALL_ROOMS,
  spotlight: ['Living room', 'Bedroom', 'Kitchen & dining', 'Office'],
  track_light: ['Living room', 'Kitchen & dining', 'Office'],
  picture_light: ['Living room', 'Bedroom', 'Office', 'Kitchen & dining'],
  wall_sconce: ['Living room', 'Bedroom', 'Bathroom'],
  led_strip: ALL_ROOMS,
  linear_light: ['Kitchen & dining', 'Office', 'Living room'],
  pendant: ['Kitchen & dining', 'Living room', 'Bedroom'],
  step_light: ['Living room', 'Bathroom', 'Bedroom'],
}

// Every library kind must appear in exactly one group.
if (import.meta.env.DEV) {
  const listed = [...GROUPS.flatMap((g) => g.kinds), 'door', 'window', 'kitchen_cabinet', 'appliance']
  const missing = KINDS.filter((k) => k !== 'model' && !listed.includes(k))
  if (missing.length) console.warn('Library kinds missing from GROUPS:', missing)
}


export interface CatalogEntry {
  /** Product key: kind, or kind:variant. */
  key: string
  kind: Kind
  variant?: string
  label: string
  section: string
  /** Brand or collection inside a section (e.g. Rimadesio). */
  collection?: string
  size: Vec3
  rooms: RoomName[]
}
/** Every library product, in Library order. */
export function catalogEntries(): CatalogEntry[] {
  const out: CatalogEntry[] = []
  for (const g of GROUPS) for (const k of g.kinds) out.push({ key: k, kind: k, label: KIND_LABELS[k], section: g.label, size: DEFAULT_SIZES[k], rooms: ROOM_TAGS[k as Exclude<Kind, 'model'>] })
  for (const g of VARIANT_GROUPS) for (const v of VARIANTS[g.kind] ?? []) {
    out.push({ key: `${g.kind}:${v.id}`, kind: g.kind, variant: v.id, label: v.label, section: g.label, collection: v.group, size: v.size, rooms: g.rooms.length ? g.rooms : ROOM_TAGS[g.kind as Exclude<Kind, 'model'>] })
  }
  return out
}
export const SECTIONS = [...GROUPS.map((g) => g.label), ...VARIANT_GROUPS.map((g) => g.label)]
