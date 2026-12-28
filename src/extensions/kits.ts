import { compileExpr, type Vars } from '../../shared/expr'
import { MAX_PARTS_PER_ITEM, MAX_REPEAT, type DoorPanelKit, type FunctionKit, type InteriorKit, type KitNum, type KitParam, type KitPart, type KitRole } from '../../shared/extensions'
/**
 * The kits (cabinet interiors, door faces, bay functions) of the extensions that are on. Plain data with no code in it:
 * parts are described with numbers and small expressions, which expandKit turns into boxes, cylinders and spheres.
 * cabinet.ts reads this module and nothing else from the extension system, so scenes keep working when the extensions are gone.
 */
export type Owned<T> = T & { ext: string; key: string }
export interface ActiveKits {
  interiors: Map<string, Owned<InteriorKit>>
  panels: Map<string, Owned<DoorPanelKit>>
  functions: Map<string, Owned<FunctionKit>>
}
let kits: ActiveKits = { interiors: new Map(), panels: new Map(), functions: new Map() }
let version = 0
const listeners = new Set<() => void>()
export const getKits = () => kits
export const kitsVersion = () => version
export function setKits(next: ActiveKits) { kits = next; version++; listeners.forEach((l) => l()) }
export function onKitsChange(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } }
export interface ExpandedPart { t: 'box' | 'cyl' | 'sph'; p: [number, number, number]; s: [number, number, number]; c: KitRole; r?: [number, number, number]; fine?: boolean; board?: string }
const num = (v: KitNum, vars: Vars) => compileExpr(v).run(vars)
/** The values of a kit's parameters: what the user set, kept inside the allowed range, else the default. */
export function paramValues(params: KitParam[] | undefined, given: Record<string, number> | undefined): Vars {
  const out: Vars = {}
  for (const p of params ?? []) { const v = given?.[p.id]; out[p.id] = Math.max(p.min, Math.min(p.max, typeof v === 'number' && Number.isFinite(v) ? v : p.default)) }
  return out
}
/** Turns kit parts into numbers. Never throws: a part that cannot be computed is left out. */
export function expandKit(parts: KitPart[], vars: Vars): ExpandedPart[] {
  const out: ExpandedPart[] = []
  for (const part of parts) {
    let count = 1
    try { if (part.repeat) count = Math.max(0, Math.min(MAX_REPEAT, Math.floor(num(part.repeat.count, vars)))) } catch { continue }
    for (let i = 0; i < count && out.length < MAX_PARTS_PER_ITEM; i++) {
      const v = part.repeat ? { ...vars, [part.repeat.var]: i } : vars
      try {
        const e: ExpandedPart = { t: part.t, p: [num(part.p[0], v), num(part.p[1], v), num(part.p[2], v)], s: [num(part.s[0], v), num(part.s[1], v), num(part.s[2], v)], c: part.c }
        if (e.s.some((x) => !(x > 0))) continue
        if (part.r) e.r = [num(part.r[0], v), num(part.r[1], v), num(part.r[2], v)]
        if (part.fine || part.repeat) e.fine = true
        if (part.board) e.board = part.board.replace('{i}', String(i + 1))
        out.push(e)
      } catch { /* skip */ }
    }
  }
  return out
}
