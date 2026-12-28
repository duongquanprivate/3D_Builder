import type { Interior, InteriorType } from '../shared/schema'
/**
 * What can be dropped into a bay. Several entries share one interior type and differ by variant:
 * a jewelry tray, a watch drawer and a sock drawer are all drawers with a different insert.
 */
export type AddKind =
  | 'shelf' | 'glass' | 'divider' | 'desk' | 'mirror'
  | 'rod' | 'pants' | 'tie' | 'valet' | 'hook' | 'shoe' | 'hamper' | 'safe'
  | 'drawer' | 'drawer-ext' | 'basket' | 'drawer-socks' | 'drawer-jewelry' | 'drawer-watch'
  | 'drawer-cutlery' | 'drawer-plates' | 'bottle' | 'carousel' | 'bin' | 'app-oven' | 'app-micro' | 'app-dish'
export type ItemGroup = 'Chung' | 'Quần áo' | 'Ngăn kéo' | 'Trang sức' | 'Bếp'
export interface AddSpec {
  kind: AddKind; label: string; icon: string; hint: string; group: ItemGroup
  /** Interior type; `shelf` is not an interior (shelves live in their own list). */
  type?: InteriorType
  external?: boolean; variant?: string; height?: number; depth?: number
}
export const ITEMS: AddSpec[] = [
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
export const ITEM_GROUPS: ItemGroup[] = ['Chung', 'Quần áo', 'Ngăn kéo', 'Trang sức', 'Bếp']
export const itemSpec = (kind: AddKind) => ITEMS.find((i) => i.kind === kind)!
/** Name of an interior item as people say it. */
export function interiorName(v: Interior): string {
  if (v.type === 'drawer') {
    const base = v.external ? 'Ngăn kéo ngoài' : 'Ngăn kéo'
    const tag = v.variant === 'jewelry' ? 'trang sức' : v.variant === 'watch' ? 'đồng hồ' : v.variant === 'cutlery' ? 'dao nĩa' : v.variant === 'plates' ? 'bát đĩa' : v.variant === 'socks' ? 'tất, đồ lót' : ''
    return tag ? `${base} ${tag}` : base
  }
  if (v.type === 'appliance') return v.variant === 'microwave' ? 'Lò vi sóng' : v.variant === 'dishwasher' ? 'Máy rửa chén' : 'Lò nướng'
  const names: Record<string, string> = {
    rod: 'Thanh treo', basket: 'Rổ kéo', pants: 'Giá quần kéo', shoe: 'Giá giày', divider: 'Vách đứng', desk: 'Mặt bàn', mirror: 'Gương',
    tie: 'Giá cà vạt', valet: 'Thanh valet', hook: 'Thanh móc', safe: 'Két sắt', glass: 'Đợt kính', hamper: 'Rổ đồ giặt', bottle: 'Kéo chai lọ', carousel: 'Kệ xoay', bin: 'Thùng rác âm',
  }
  return names[v.type] ?? v.type
}
/** Types whose `height` the user can set, with the allowed range in mm. */
export const SIZED: Partial<Record<InteriorType, [number, number]>> = {
  drawer: [50, 600], basket: [80, 600], divider: [100, 2000], mirror: [200, 2000], safe: [150, 600], hamper: [200, 700], bottle: [250, 1800], carousel: [300, 1000], bin: [200, 600], appliance: [200, 1000],
}
