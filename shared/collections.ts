/**
 * Object collections: the contract between the server, the app and the files on disk.
 * Read docs/COLLECTIONS.md before changing anything here.
 */
export const COLLECTION_SCHEMA = 1
export const OBJECT_SCHEMA = 1
/** Rooms an object can belong to. An object may belong to several. */
export const SPACES = ['Living room', 'Bedroom', 'Kitchen & dining', 'Bathroom', 'Office'] as const
/** Product types ("category" in the code). Each is a folder inside the collection. */
export const OBJECT_TYPES = ['Furniture', 'Seating', 'Tables', 'Storage', 'Lighting', 'Decor', 'Kitchen', 'Bathroom', 'Architecture', 'Other'] as const
/** Types and spaces of the "Automobile Model" collection (car showroom and service center). Only that collection allows them. */
export const AUTOMOBILE_TYPES = ['Vehicle', 'Showroom', 'Workshop', 'Parts & storage', 'Facility'] as const
export const AUTOMOBILE_SPACES = ['Showroom', 'Service reception', 'Workshop', 'Parts warehouse', 'Outdoor'] as const
/** Types and spaces of the "Landscape" collection (trees, street furniture, site lighting, signs, fences). */
export const LANDSCAPE_TYPES = ['Trees & plants', 'Street furniture', 'Site lighting', 'Signage', 'Fencing'] as const
export const LANDSCAPE_SPACES = ['Outdoor', 'Parking lot', 'Entrance'] as const
export const COLLECTION_ID_RE = /^[a-z0-9][a-z0-9-]{1,40}$/
export const LABEL_RE = /^[\w &-]{1,30}$/
/** collection.json: the manifest. It alone decides how the collection behaves. */
export interface CollectionManifest {
  schemaVersion: number
  /** Same as the folder name. */
  id: string
  name: string
  description?: string
  author?: string
  version?: string
  /** false: objects can be placed but not saved over or deleted. */
  editable: boolean
  /** Spaces objects of this collection may use. */
  spaces: string[]
  /** Product types objects of this collection may use. */
  types: string[]
}
export interface CollectionInfo extends CollectionManifest {
  count: number
}
/** Folder name for a type ("Kitchen & dining" -> "kitchen-and-dining"). */
export function slug(s: string) {
  return (
    s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'other'
  )
}
function labels(v: unknown, def: readonly string[], what: string) {
  if (v === undefined) return [...def]
  if (!Array.isArray(v) || !v.length || v.length > 30 || !v.every((x) => typeof x === 'string' && LABEL_RE.test(x))) throw new Error(`${what} must be a list of 1 to 30 short names`)
  return [...new Set(v as string[])]
}
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)
/** Validates collection.json. Throws an Error with a readable message. */
export function parseManifest(raw: unknown): CollectionManifest {
  const m = raw as Record<string, unknown> | null
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('collection.json must be an object')
  if (m.schemaVersion !== COLLECTION_SCHEMA) throw new Error(`Unsupported collection schemaVersion: ${String(m.schemaVersion)} (this app reads ${COLLECTION_SCHEMA})`)
  if (typeof m.id !== 'string' || !COLLECTION_ID_RE.test(m.id)) throw new Error('collection.json: "id" must be 2 to 41 characters of a-z, 0-9 and "-"')
  const name = text(m.name, 60)
  if (!name) throw new Error('collection.json: "name" is required')
  return {
    schemaVersion: COLLECTION_SCHEMA, id: m.id, name,
    description: text(m.description, 400), author: text(m.author, 60), version: text(m.version, 20),
    editable: m.editable !== false,
    spaces: labels(m.spaces, SPACES, '"spaces"'),
    types: labels(m.types, OBJECT_TYPES, '"types"'),
  }
}
