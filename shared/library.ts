/** Types of the shared libraries (textures and custom objects), used by the server and the app. */
import type { MaterialType } from './schema'

export const TEXTURE_CATEGORIES = ['wood', 'stone', 'tile', 'concrete', 'fabric', 'leather', 'metal', 'brick', 'other'] as const
export type TextureCategory = (typeof TEXTURE_CATEGORIES)[number]
export interface TextureAsset {
  id: string
  name: string
  category: TextureCategory
  /** Material type it behaves like (roughness, metalness defaults). */
  base: MaterialType
  /** Real-world width of one tile, in meters. */
  size: number
  /** Photo width / height, when the image is not square (an uploaded fabric photo). Default 1. */
  aspect?: number
  maps: { color: string; normal?: string; rough?: string }
  provider: 'polyhaven' | 'upload'
  creator?: string
  license?: string
  sourceUrl?: string
  createdAt: string
}
export interface PolyHavenHit { id: string; name: string; categories: string[]; size: number; thumb: string }

export interface CustomObjectMeta {
  id: string
  /** Collection folder this object lives in. */
  collection: string
  name: string
  /** Product type (a folder inside the collection). */
  category: string
  /** Rooms the object suits; at least one. */
  spaces: string[]
  /** Bounding box W, H, D in meters. */
  size: [number, number, number]
  glb: string
  thumb?: string
  /** Material slots the object exposes (part names in the scene's material editor). */
  slots: string[]
  createdAt: string
  updatedAt: string
}
