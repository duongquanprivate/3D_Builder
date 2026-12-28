import type { Interior, InteriorType } from '../shared/schema'
import { getKits } from './extensions/kits'
/**
 * What can be dropped into a bay. Several entries share one interior type and differ by variant:
 * a jewelry tray, a watch drawer and a sock drawer are all drawers with a different insert.
 */
export type AddKind =
  | `x:${string}`
  | 'shelf' | 'glass' | 'divider' | 'desk' | 'mirror'
  | 'rod' | 'pants' | 'tie' | 'valet' | 'hook' | 'shoe' | 'hamper' | 'safe'
  | 'drawer' | 'drawer-ext' | 'basket' | 'drawer-socks' | 'drawer-jewelry' | 'drawer-watch'
  | 'drawer-cutlery' | 'drawer-plates' | 'bottle' | 'carousel' | 'bin' | 'app-oven' | 'app-micro' | 'app-dish'
export type ItemGroup = 'Chung' | 'Quần áo' | 'Ngăn kéo' | 'Trang sức' | 'Bếp' | (string & {})
export interface AddSpec {
  kind: AddKind; label: string; icon: string; hint: string; group: ItemGroup
  /** Interior type; `shelf` is not an interior (shelves live in their own list). */
  type?: InteriorType
  external?: boolean; variant?: string; height?: number; depth?: number
}
export const BUILTIN_ITEMS: AddSpec[] = [
  { kind: 'shelf', label: 'Đợt kệ', icon: '▤', hint: 'Tấm ván ngang', group: 'Chung' },
  { kind: 'glass', label: 'Đợt kính', icon: '◇', hint: 'Đợt kính 8 mm để trưng bày', group: 'Chung', type: 'glass' },
  { kind: 'divider', label: 'Vách đứng', icon: '▯', hint: 'Vách chia nhỏ trong khoang', group: 'Chung', type: 'divider' },
  { kind: 'desk', label: 'Mặt bàn', icon: '▬', hint: 'Mặt bàn hoặc kệ nổi, chỉnh được độ sâu', group: 'Chung', type: 'desk', depth: 0.45 },
  { kind: 'mirror', label: 'Gương', icon: '◫', hint: 'Gương gắn lưng tủ', group: 'Chung', type: 'mirror' },
  { kind: 'rod', label: 'Thanh treo', icon: '━', hint: 'Thanh treo áo', group: 'Quần áo', type: 'rod' },
  { kind: 'pants', label: 'Giá quần', icon: '☰', hint: 'Giá treo quần kéo ra', group: 'Quần áo', type: 'pants' },
  { kind: 'tie', label: 'Giá cà vạt', icon: '⫼', hint: 'Giá kéo ra cho cà vạt, thắt lưng, khăn', group: 'Quần áo', type: 'tie' },
  { kind: 'valet', label: 'Thanh valet', icon: '╤', hint: 'Thanh móc nhỏ kéo ra bên cạnh để chọn đồ nhanh', group: 'Quần áo', type: 'valet' },
  { kind: 'hook', label: 'Thanh móc', icon: '⌒', hint: 'Thanh móc treo túi, thắt lưng gắn lưng tủ', group: 'Quần áo', type: 'hook' },
  { kind: 'shoe', label: 'Giá giày', icon: '◢', hint: 'Đợt nghiêng để giày', group: 'Quần áo', type: 'shoe' },
  { kind: 'hamper', label: 'Rổ đồ giặt', icon: '▥', hint: 'Rổ đồ giặt kéo ra', group: 'Quần áo', type: 'hamper' },
  { kind: 'drawer', label: 'Ngăn kéo', icon: '▱', hint: 'Ngăn kéo trong, sau cánh', group: 'Ngăn kéo', type: 'drawer' },
  { kind: 'drawer-ext', label: 'Kéo ngoài', icon: '▭', hint: 'Mặt ngăn kéo lộ ra ngoài cánh', group: 'Ngăn kéo', type: 'drawer', external: true, height: 0.22 },
  { kind: 'basket', label: 'Rổ kéo', icon: '▦', hint: 'Rổ lưới kéo ra', group: 'Ngăn kéo', type: 'basket' },
  { kind: 'drawer-socks', label: 'Tất, đồ lót', icon: '▩', hint: 'Ngăn kéo chia ô cho tất và đồ lót', group: 'Ngăn kéo', type: 'drawer', variant: 'socks', height: 0.14 },
  { kind: 'drawer-jewelry', label: 'Trang sức', icon: '◈', hint: 'Khay lót nhung có ô cho nhẫn, dây chuyền, lắc', group: 'Trang sức', type: 'drawer', variant: 'jewelry', height: 0.1 },
  { kind: 'drawer-watch', label: 'Đồng hồ', icon: '◔', hint: 'Ngăn kéo có gối đồng hồ lót nhung', group: 'Trang sức', type: 'drawer', variant: 'watch', height: 0.1 },
  { kind: 'safe', label: 'Két sắt', icon: '▣', hint: 'Két sắt điện tử gắn trong tủ', group: 'Trang sức', type: 'safe' },
  { kind: 'drawer-cutlery', label: 'Dao nĩa', icon: '⋮', hint: 'Ngăn kéo có khay chia dao, muỗng, nĩa', group: 'Bếp', type: 'drawer', variant: 'cutlery', height: 0.12 },
  { kind: 'drawer-plates', label: 'Bát đĩa', icon: '◍', hint: 'Ngăn kéo sâu có chốt cắm bát đĩa', group: 'Bếp', type: 'drawer', variant: 'plates', height: 0.2 },
  { kind: 'bottle', label: 'Kéo chai lọ', icon: '▮', hint: 'Giá kéo cao cho chai, lọ, gia vị', group: 'Bếp', type: 'bottle' },
  { kind: 'carousel', label: 'Kệ xoay', icon: '◎', hint: 'Kệ xoay hai tầng cho tủ góc', group: 'Bếp', type: 'carousel' },
  { kind: 'bin', label: 'Thùng rác', icon: '◫', hint: 'Hai thùng rác âm kéo ra', group: 'Bếp', type: 'bin' },
  { kind: 'app-oven', label: 'Lò nướng', icon: '▢', hint: 'Hốc lò nướng âm tủ, rộng 600', group: 'Bếp', type: 'appliance', variant: 'oven', height: 0.6 },
  { kind: 'app-micro', label: 'Lò vi sóng', icon: '▢', hint: 'Hốc lò vi sóng âm tủ', group: 'Bếp', type: 'appliance', variant: 'microwave', height: 0.38 },
  { kind: 'app-dish', label: 'Máy rửa chén', icon: '▤', hint: 'Hốc máy rửa chén âm tủ', group: 'Bếp', type: 'appliance', variant: 'dishwasher', height: 0.8 },
]
export const BUILTIN_GROUPS: ItemGroup[] = ['Chung', 'Quần áo', 'Ngăn kéo', 'Trang sức', 'Bếp']
/** Built-in items, then the ones extensions add (each in its own group, "Tiện ích" when the kit names none). */
export function allItems(): AddSpec[] {
  const ext = [...getKits().interiors.values()].map((k): AddSpec => ({ kind: k.key as AddKind, label: k.label, icon: k.icon ?? '◆', hint: k.hint ?? k.label, group: k.group ?? 'Tiện ích', type: k.key as InteriorType, height: k.height }))
  return [...BUILTIN_ITEMS, ...ext]
}
export const itemGroups = (): ItemGroup[] => [...new Set<ItemGroup>([...BUILTIN_GROUPS, ...allItems().map((i) => i.group)])]
export const itemSpec = (kind: AddKind) => allItems().find((i) => i.kind === kind) ?? BUILTIN_ITEMS[0]
/** Name of an interior item as people say it. */
export function interiorName(v: Interior): string {
  if (v.type === 'drawer') {
    const base = v.external ? 'Ngăn kéo ngoài' : 'Ngăn kéo'
    const tag = v.variant === 'jewelry' ? 'trang sức' : v.variant === 'watch' ? 'đồng hồ' : v.variant === 'cutlery' ? 'dao nĩa' : v.variant === 'plates' ? 'bát đĩa' : v.variant === 'socks' ? 'tất, đồ lót' : ''
    return tag ? `${base} ${tag}` : base
  }
  if (v.type === 'appliance') return v.variant === 'microwave' ? 'Lò vi sóng' : v.variant === 'dishwasher' ? 'Máy rửa chén' : 'Lò nướng'
  const kit = getKits().interiors.get(v.type)
  if (kit) return kit.label
  if (v.type.startsWith('x:')) return 'Mục của tiện ích đã gỡ'
  const names: Record<string, string> = {
    rod: 'Thanh treo', basket: 'Rổ kéo', pants: 'Giá quần kéo', shoe: 'Giá giày', divider: 'Vách đứng', desk: 'Mặt bàn', mirror: 'Gương',
    tie: 'Giá cà vạt', valet: 'Thanh valet', hook: 'Thanh móc', safe: 'Két sắt', glass: 'Đợt kính', hamper: 'Rổ đồ giặt', bottle: 'Kéo chai lọ', carousel: 'Kệ xoay', bin: 'Thùng rác âm',
  }
  return names[v.type] ?? v.type
}
/** Types whose `height` the user can set, with the allowed range in mm. */
const SIZED_BUILTIN: Partial<Record<string, [number, number]>> = {
  drawer: [50, 600], basket: [80, 600], divider: [100, 2000], mirror: [200, 2000], safe: [150, 600], hamper: [200, 700], bottle: [250, 1800], carousel: [300, 1000], bin: [200, 600], appliance: [200, 1000],
}
/** Height range (mm) the user may give an item, or undefined when its height is fixed. */
export function sizedRange(type: InteriorType): [number, number] | undefined {
  const kit = getKits().interiors.get(type)
  if (kit) return kit.heightRange ? [Math.round(kit.heightRange[0] * 1000), Math.round(kit.heightRange[1] * 1000)] : undefined
  return SIZED_BUILTIN[type]
}
