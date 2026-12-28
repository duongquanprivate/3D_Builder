/**
 * Extensions: packages that add to the app without changing its source.
 * The browser and the server both read this file, so a package is checked the same way before it is installed and before it is used.
 * The full contract is in docs/EXTENSIONS.md.
 */
import { checkExpr } from './expr'
import { MATERIALS, STYLE_RANGES, type PartStyle } from './schema'
export const EXT_SCHEMA_VERSION = 1
/** Version of the extension API this app offers. A package says which version it was written for. */
export const EXT_API_VERSION = 1
export const PERMISSIONS = ['scene:read', 'scene:write', 'ui', 'render', 'network'] as const
export type Permission = (typeof PERMISSIONS)[number]
export const PERMISSION_TEXT: Record<Permission, string> = {
  'scene:read': 'Đọc cảnh: xem danh sách vật thể, kích thước và vật liệu',
  'scene:write': 'Sửa cảnh: thêm, di chuyển, đổi hoặc xóa vật thể (cùng công cụ mà trợ lý AI dùng)',
  ui: 'Hiện hộp thoại hỏi và thông báo',
  render: 'Nhận ảnh chụp khung nhìn để tạo ảnh render',
  network: 'Gửi yêu cầu mạng tới các máy chủ đã khai báo trong gói',
}
export const ROLES = ['main', 'dark', 'light', 'accent', 'wood', 'metal', 'glass', 'green', 'screen', 'mirror', 'glow', 'stone'] as const
export type KitRole = (typeof ROLES)[number]
export const PRESET_CATEGORIES = ['wood', 'glass', 'stone', 'metal', 'mirror', 'led', 'finish'] as const
export type PresetCategory = (typeof PRESET_CATEGORIES)[number]
export const PRESET_CATEGORY_LABEL: Record<PresetCategory, string> = { wood: 'Gỗ và bề mặt', glass: 'Các loại kính', stone: 'Đá và mặt bếp', metal: 'Kim loại', mirror: 'Gương', led: 'Ánh sáng LED', finish: 'Lớp hoàn thiện' }
/** A number, or an expression over named values (see shared/expr.ts). */
export type KitNum = number | string
export interface KitPart {
  t: 'box' | 'cyl' | 'sph'
  p: [KitNum, KitNum, KitNum]
  s: [KitNum, KitNum, KitNum]
  c: KitRole
  r?: [KitNum, KitNum, KitNum]
  /** Marks small repeated parts (slats, wires): not outlined, not picked one by one. */
  fine?: boolean
  /** Repeats the part with `var` going 0, 1, 2 … count-1. */
  repeat?: { var: string; count: KitNum }
  /** Adds the part to the cut list under this name (box only). `{i}` becomes the repeat index plus one. */
  board?: string
}
export interface KitParam { id: string; label: string; default: number; min: number; max: number; step?: number; unit?: 'mm' | 'count' | '' }
/** A new thing to put in a cabinet bay. Names available to expressions: see INTERIOR_VARS. */
export interface InteriorKit {
  id: string; label: string; icon?: string; group?: string; hint?: string
  /** Default height in meters, and the range the user may set (meters). */
  height: number; heightRange?: [number, number]
  /** Slides out a third of its depth when the bay's door is open. */
  pull?: boolean
  /** Half of the vertical room it takes in the bay, for collision checks (default: half the height). */
  half?: KitNum
  params?: KitParam[]
  parts: KitPart[]
}
/** A new face for a cabinet door. Names: see PANEL_VARS. */
export interface DoorPanelKit {
  id: string; label: string; hint?: string
  /** What the cut list counts it as. */
  sheet?: 'wood' | 'glass' | 'mirror'
  /** Picture in the picker: a flat color with optional stripes. */
  swatch?: { color: string; stripes?: 'vertical' | 'horizontal' | 'grid'; stripe?: string }
  params?: KitParam[]
  parts: KitPart[]
}
/** A ready layout for a whole bay. `at` is the center height in meters from the bottom of the bay; names: innerH. */
export interface FunctionKit {
  id: string; label: string; hint?: string; group?: 'wardrobe' | 'kitchen'
  shelves?: KitNum[]
  interiors: { type: string; at: KitNum; height?: KitNum; external?: boolean; variant?: string; params?: Record<string, number> }[]
}
export interface PresetKit { id: string; category: PresetCategory; label: string; style: PartStyle & { color: string; material: PartStyle['material'] } }
export interface RenderStyleKit { id: string; label: string; prompt: string; size?: string; quality?: string }
export interface CommandKit { id: string; title: string; description?: string; when?: 'always' | 'selection' }
export interface ProviderKit { id: string; label: string; description?: string }
export interface Contributes {
  /** Folder in the package with `textures.json` and the images (same layout as `_textures` in a collection). */
  materials?: { dir: string }
  /** `.collection.zip` files in the package. Installed through the object collections. */
  collections?: { file: string }[]
  presets?: PresetKit[]
  cabinet?: { interiors?: InteriorKit[]; doorPanels?: DoorPanelKit[]; functions?: FunctionKit[] }
  renderStyles?: RenderStyleKit[]
  renderProviders?: ProviderKit[]
  commands?: CommandKit[]
}
export interface ExtensionManifest {
  schemaVersion: 1
  /** `publisher.name`, lower case. */
  id: string
  name: string
  version: string
  description: string
  author: string
  license?: string
  homepage?: string
  /** Picture file in the package (png, jpg or webp). */
  icon?: string
  /** Extension API version the package was written for. */
  api: number
  permissions: Permission[]
  /** Hosts the package may reach, when it has the `network` permission. */
  network?: string[]
  /** Script that runs in a sandbox: commands and render providers. */
  main?: string
  contributes: Contributes
}
export const EXT_ID_RE = /^[a-z0-9][a-z0-9-]{1,30}(\.[a-z0-9][a-z0-9-]{1,30}){1,2}$/
export const KIT_ID_RE = /^[a-z0-9][a-z0-9-]{1,40}$/
const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.-]{1,20})?$/
const HOST_RE = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/
const HEX_RE = /^#[0-9a-fA-F]{6}$/
export const MAX_KIT_PARTS = 60
export const MAX_REPEAT = 200
export const MAX_PARTS_PER_ITEM = 600
/** Names expressions can use inside an interior kit (plus the kit's own parameters and repeat variables). */
export const INTERIOR_VARS = ['cw', 'x', 'y', 'z', 'zf', 'zb', 'h', 'depth', 'd', 'innerD', 'innerH', 't', 'b', 'dz'] as const
export const PANEL_VARS = ['W', 'H', 't', 'pitch', 'gap', 'frame'] as const
/** Variable names a kit part uses to repeat itself. */
const VAR_RE = /^[a-z][A-Za-z0-9]{0,11}$/
export const safeRelPath = (p: unknown): p is string => typeof p === 'string' && p.length > 0 && p.length <= 160 && !p.startsWith('/') && !p.includes('\\') && !p.split('/').some((s) => s === '..' || s === '' || s.startsWith('.')) && !/^[a-zA-Z]:/.test(p)
const str = (v: unknown, max: number, min = 1) => typeof v === 'string' && v.trim().length >= min && v.length <= max
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
function checkParams(params: unknown, where: string, errors: string[]): Set<string> {
  const ids = new Set<string>()
  if (params === undefined) return ids
  if (!Array.isArray(params) || params.length > 8) { errors.push(`${where}: params must be a list of up to 8`); return ids }
  for (const [k, p] of params.entries()) {
    if (!isObj(p) || typeof p.id !== 'string' || !VAR_RE.test(p.id) || ids.has(p.id)) { errors.push(`${where}: param ${k + 1} needs a unique short id (letters and digits)`); continue }
    if (!str(p.label, 40)) errors.push(`${where}: param ${p.id} needs a label`)
    for (const f of ['default', 'min', 'max'] as const) if (typeof p[f] !== 'number' || !Number.isFinite(p[f])) errors.push(`${where}: param ${p.id}.${f} must be a number`)
    if (typeof p.min === 'number' && typeof p.max === 'number' && (p.min > p.max || p.default < p.min || p.default > p.max)) errors.push(`${where}: param ${p.id} needs min <= default <= max`)
    ids.add(p.id)
  }
  return ids
}
function checkParts(parts: unknown, allowed: Set<string>, where: string, errors: string[]) {
  if (!Array.isArray(parts) || !parts.length || parts.length > MAX_KIT_PARTS) { errors.push(`${where}: parts must be a list of 1 to ${MAX_KIT_PARTS}`); return }
  parts.forEach((p, k) => {
    const w = `${where} part ${k + 1}`
    if (!isObj(p)) { errors.push(`${w}: not an object`); return }
    if (!['box', 'cyl', 'sph'].includes(p.t)) errors.push(`${w}: t must be box, cyl or sph`)
    if (!(ROLES as readonly string[]).includes(p.c)) errors.push(`${w}: c must be one of ${ROLES.join(', ')}`)
    const names = new Set(allowed)
    if (p.repeat !== undefined) {
      if (!isObj(p.repeat) || typeof p.repeat.var !== 'string' || !VAR_RE.test(p.repeat.var) || allowed.has(p.repeat.var)) errors.push(`${w}: repeat needs a new variable name and a count`)
      else {
        const e = checkExpr(p.repeat.count, allowed)
        if (e) errors.push(`${w}: repeat count ${e}`)
        names.add(p.repeat.var)
      }
    }
    for (const f of ['p', 's', 'r'] as const) {
      if (f === 'r' && p.r === undefined) continue
      if (!Array.isArray(p[f]) || p[f].length !== 3) { errors.push(`${w}: ${f} must have 3 values`); continue }
      p[f].forEach((v: unknown, i: number) => { const e = checkExpr(v, names); if (e) errors.push(`${w}: ${f}[${i}] ${e}`) })
    }
    if (p.board !== undefined && (!str(p.board, 60) || p.t !== 'box')) errors.push(`${w}: board must be a name, and only boxes can be boards`)
  })
}
function checkInterior(k: any, i: number, errors: string[]) {
  const w = `cabinet.interiors[${i}]`
  if (!isObj(k)) { errors.push(`${w}: not an object`); return }
  if (!KIT_ID_RE.test(k.id ?? '')) errors.push(`${w}: id must be lower case letters, digits and dashes`)
  if (!str(k.label, 40)) errors.push(`${w}: label is required`)
  if (typeof k.height !== 'number' || !(k.height > 0 && k.height <= 2)) errors.push(`${w}: height must be between 0 and 2 meters`)
  const params = checkParams(k.params, w, errors)
  const allowed = new Set<string>([...INTERIOR_VARS, ...params])
  if (k.half !== undefined) { const e = checkExpr(k.half, allowed); if (e) errors.push(`${w}: half ${e}`) }
  checkParts(k.parts, allowed, w, errors)
}
function checkPanel(k: any, i: number, errors: string[]) {
  const w = `cabinet.doorPanels[${i}]`
  if (!isObj(k)) { errors.push(`${w}: not an object`); return }
  if (!KIT_ID_RE.test(k.id ?? '')) errors.push(`${w}: id must be lower case letters, digits and dashes`)
  if (!str(k.label, 40)) errors.push(`${w}: label is required`)
  if (k.sheet !== undefined && !['wood', 'glass', 'mirror'].includes(k.sheet)) errors.push(`${w}: sheet must be wood, glass or mirror`)
  if (k.swatch !== undefined && (!isObj(k.swatch) || !HEX_RE.test(k.swatch.color ?? ''))) errors.push(`${w}: swatch needs a color like #aa8855`)
  const params = checkParams(k.params, w, errors)
  checkParts(k.parts, new Set<string>([...PANEL_VARS, ...params]), w, errors)
}
function checkFunction(k: any, i: number, errors: string[]) {
  const w = `cabinet.functions[${i}]`
  if (!isObj(k)) { errors.push(`${w}: not an object`); return }
  if (!KIT_ID_RE.test(k.id ?? '')) errors.push(`${w}: id must be lower case letters, digits and dashes`)
  if (!str(k.label, 40)) errors.push(`${w}: label is required`)
  const allowed = new Set<string>(['innerH'])
  if (k.shelves !== undefined) {
    if (!Array.isArray(k.shelves) || k.shelves.length > 15) errors.push(`${w}: shelves must be a list of up to 15`)
    else k.shelves.forEach((v: unknown, j: number) => { const e = checkExpr(v, allowed); if (e) errors.push(`${w}: shelves[${j}] ${e}`) })
  }
  if (!Array.isArray(k.interiors) || k.interiors.length > 40) { errors.push(`${w}: interiors must be a list of up to 40`); return }
  k.interiors.forEach((it: any, j: number) => {
    if (!isObj(it) || typeof it.type !== 'string' || it.type.length > 90) { errors.push(`${w}: interiors[${j}] needs a type`); return }
    const e = checkExpr(it.at, allowed); if (e) errors.push(`${w}: interiors[${j}].at ${e}`)
    if (it.height !== undefined) { const e2 = checkExpr(it.height, allowed); if (e2) errors.push(`${w}: interiors[${j}].height ${e2}`) }
  })
}
function checkPreset(p: any, i: number, errors: string[]) {
  const w = `presets[${i}]`
  if (!isObj(p) || !KIT_ID_RE.test(p.id ?? '') || !str(p.label, 40) || !(PRESET_CATEGORIES as readonly string[]).includes(p.category)) { errors.push(`${w}: needs id, label and category (${PRESET_CATEGORIES.join(', ')})`); return }
  const s = p.style
  if (!isObj(s) || !HEX_RE.test(s.color ?? '') || !(MATERIALS as readonly string[]).includes(s.material)) { errors.push(`${w}: style needs color (#rrggbb) and material (${MATERIALS.join(', ')})`); return }
  for (const [k, [lo, hi]] of Object.entries(STYLE_RANGES)) if (s[k] !== undefined && (typeof s[k] !== 'number' || s[k] < lo || s[k] > hi)) errors.push(`${w}: style.${k} must be ${lo} to ${hi}`)
}
export type ManifestResult = { ok: true; manifest: ExtensionManifest } | { ok: false; errors: string[] }
/** Checks a parsed manifest.json. Returns the cleaned manifest, or every problem found. */
export function validateManifest(raw: unknown): ManifestResult {
  const errors: string[] = []
  if (!isObj(raw)) return { ok: false, errors: ['manifest.json must be an object'] }
  if (raw.schemaVersion !== EXT_SCHEMA_VERSION) errors.push(`schemaVersion must be ${EXT_SCHEMA_VERSION}`)
  if (!EXT_ID_RE.test(raw.id ?? '')) errors.push('id must look like "publisher.name" (lower case letters, digits and dashes)')
  if (!str(raw.name, 60)) errors.push('name is required (60 characters at most)')
  if (!VERSION_RE.test(raw.version ?? '')) errors.push('version must look like 1.0.0')
  if (!str(raw.description, 400, 0)) errors.push('description is too long (400 characters at most)')
  if (!str(raw.author, 80)) errors.push('author is required')
  if (raw.api !== undefined && (typeof raw.api !== 'number' || raw.api > EXT_API_VERSION)) errors.push(`api ${raw.api} is newer than this app offers (${EXT_API_VERSION}). Update the app`)
  const perms = raw.permissions === undefined ? [] : raw.permissions
  if (!Array.isArray(perms) || perms.some((p: unknown) => !(PERMISSIONS as readonly string[]).includes(p as string))) errors.push(`permissions must be a list of: ${PERMISSIONS.join(', ')}`)
  const network = raw.network === undefined ? [] : raw.network
  if (!Array.isArray(network) || network.length > 10 || network.some((h: unknown) => typeof h !== 'string' || !HOST_RE.test(h))) errors.push('network must be a list of up to 10 host names such as "api.example.com"')
  else if (network.length && !(perms as string[]).includes('network')) errors.push('network hosts need the "network" permission')
  if (raw.icon !== undefined && (!safeRelPath(raw.icon) || !/\.(png|jpe?g|webp)$/i.test(raw.icon))) errors.push('icon must be a png, jpg or webp file inside the package')
  if (raw.main !== undefined && (!safeRelPath(raw.main) || !/\.js$/.test(raw.main))) errors.push('main must be a .js file inside the package')
  for (const f of ['license', 'homepage'] as const) if (raw[f] !== undefined && !str(raw[f], 200)) errors.push(`${f} is too long`)
  const c = raw.contributes === undefined ? {} : raw.contributes
  if (!isObj(c)) errors.push('contributes must be an object')
  else {
    for (const k of Object.keys(c)) if (!['materials', 'collections', 'presets', 'cabinet', 'renderStyles', 'renderProviders', 'commands'].includes(k)) errors.push(`contributes.${k} is not something this app knows`)
    if (c.materials !== undefined && (!isObj(c.materials) || !safeRelPath(c.materials.dir))) errors.push('contributes.materials.dir must be a folder inside the package')
    if (c.collections !== undefined) {
      if (!Array.isArray(c.collections) || c.collections.length > 10 || c.collections.some((x: any) => !isObj(x) || !safeRelPath(x.file) || !/\.zip$/.test(x.file))) errors.push('contributes.collections must be a list of up to 10 { "file": "x.collection.zip" }')
    }
    if (c.presets !== undefined) { if (!Array.isArray(c.presets) || c.presets.length > 100) errors.push('contributes.presets must be a list of up to 100'); else c.presets.forEach((p: unknown, i: number) => checkPreset(p, i, errors)) }
    if (c.cabinet !== undefined) {
      if (!isObj(c.cabinet)) errors.push('contributes.cabinet must be an object')
      else {
        const { interiors, doorPanels, functions } = c.cabinet
        for (const [name, list, fn] of [['interiors', interiors, checkInterior], ['doorPanels', doorPanels, checkPanel], ['functions', functions, checkFunction]] as const) {
          if (list === undefined) continue
          if (!Array.isArray(list) || list.length > 40) errors.push(`contributes.cabinet.${name} must be a list of up to 40`)
          else { list.forEach((k: unknown, i: number) => (fn as (k: unknown, i: number, e: string[]) => void)(k, i, errors)); if (new Set(list.map((k: any) => k?.id)).size !== list.length) errors.push(`contributes.cabinet.${name} has a repeated id`) }
        }
      }
    }
    if (c.renderStyles !== undefined) {
      if (!Array.isArray(c.renderStyles) || c.renderStyles.length > 40 || c.renderStyles.some((s: any) => !isObj(s) || !KIT_ID_RE.test(s.id ?? '') || !str(s.label, 40) || !str(s.prompt, 800))) errors.push('contributes.renderStyles must be a list of up to 40 { id, label, prompt (800 characters at most) }')
    }
    for (const [name, list] of [['commands', c.commands], ['renderProviders', c.renderProviders]] as const) {
      if (list === undefined) continue
      if (!Array.isArray(list) || list.length > 40 || list.some((s: any) => !isObj(s) || !KIT_ID_RE.test(s.id ?? '') || !str(s.title ?? s.label, 60))) errors.push(`contributes.${name} must be a list of up to 40 with an id and a ${name === 'commands' ? 'title' : 'label'}`)
      else if (list.length && !raw.main) errors.push(`contributes.${name} needs "main" (the script that implements them)`)
    }
    if (Array.isArray(c.renderProviders) && c.renderProviders.length && !(perms as string[]).includes('render')) errors.push('render providers need the "render" permission')
  }
  if (errors.length) return { ok: false, errors }
  const m = raw as unknown as ExtensionManifest
  return { ok: true, manifest: { ...m, api: m.api ?? EXT_API_VERSION, permissions: [...new Set(perms as Permission[])], ...(network.length ? { network } : {}), contributes: (c ?? {}) as Contributes } }
}
export { KIT_KEY_RE, kitKey, parseKitKey } from './kitKey'
/** A package listed by a registry (the marketplace). */
export interface RegistryEntry {
  id: string; name: string; version: string; description: string; author: string
  tags?: string[]; icon?: string
  /** Where to get the .b3dx file: a URL, or a path next to the registry's index.json. */
  download: string
  sha256?: string; size?: number
  permissions?: Permission[]
  provides?: string[]
}
export interface RegistryIndex { schemaVersion: 1; name: string; extensions: RegistryEntry[] }
/** An extension as the app lists it. */
export interface InstalledInfo {
  manifest: ExtensionManifest
  enabled: boolean
  /** Permissions the user accepted. */
  grants: Permission[]
  /** Permissions the package asks for that were not accepted yet. */
  needsGrant: Permission[]
  version: string; installedAt: string; source: string; sha256?: string; hasIcon: boolean
  content: { collections: string[]; textures: string[] }
}
export interface RegistrySource { id: string; name: string; url: string; builtin?: boolean }
export interface MarketEntry extends RegistryEntry { source: string; installedVersion?: string; updatable?: boolean; verified: boolean }
export interface MarketSource { id: string; name: string; builtin: boolean; entries: MarketEntry[]; error?: string }
