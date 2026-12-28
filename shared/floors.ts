/**
 * Floor finish presets, grouped the way Vietnamese flooring shops sell them.
 * Colors are approximations of each wood species or common laminate tone (sampled from typical
 * product photos), not official manufacturer color codes.
 */
import type { FloorType } from './schema'

export type FloorGroup = 'natural' | 'laminate' | 'spc' | 'parquet' | 'stone' | 'other'
export const FLOOR_GROUPS: { id: FloorGroup; label: string }[] = [
  { id: 'natural', label: 'Natural wood (gỗ tự nhiên)' },
  { id: 'laminate', label: 'Laminate (gỗ công nghiệp)' },
  { id: 'spc', label: 'SPC / vinyl' },
  { id: 'parquet', label: 'Herringbone & chevron' },
  { id: 'stone', label: 'Stone & tile' },
  { id: 'other', label: 'Concrete & carpet' },
]
export interface FloorPreset { id: string; label: string; vi?: string; group: FloorGroup; type: FloorType; color: string }

export const FLOOR_PRESETS: FloorPreset[] = [
  // Natural wood species common in Vietnam
  { id: 'oak_light', label: 'Light oak', vi: 'Sồi sáng', group: 'natural', type: 'wood', color: '#c9a57a' },
  { id: 'white_oak', label: 'White oak', vi: 'Sồi trắng (Sồi Mỹ)', group: 'natural', type: 'wood', color: '#c8a47c' },
  { id: 'red_oak', label: 'Red oak', vi: 'Sồi đỏ', group: 'natural', type: 'wood', color: '#b97f5c' },
  { id: 'ash', label: 'Ash', vi: 'Tần bì', group: 'natural', type: 'wood', color: '#d6bf98' },
  { id: 'walnut', label: 'Walnut', vi: 'Óc chó', group: 'natural', type: 'wood', color: '#6b4a33' },
  { id: 'walnut_dark', label: 'Dark walnut', vi: 'Óc chó đậm', group: 'natural', type: 'wood', color: '#4e3424' },
  { id: 'pyinkado', label: 'Pyinkado', vi: 'Căm xe', group: 'natural', type: 'wood', color: '#8a4b2c' },
  { id: 'doussie', label: 'Doussie (red)', vi: 'Gõ đỏ', group: 'natural', type: 'wood', color: '#9c4f2e' },
  { id: 'chiu_liu', label: 'Chiu liu', vi: 'Chiu liu', group: 'natural', type: 'wood', color: '#7d4a30' },
  { id: 'teak', label: 'Teak', vi: 'Giá tỵ', group: 'natural', type: 'wood', color: '#a8743f' },
  { id: 'lim', label: 'Ironwood', vi: 'Lim', group: 'natural', type: 'wood', color: '#5f3b26' },
  { id: 'merbau', label: 'Merbau', vi: 'Gõ Lào / Merbau', group: 'natural', type: 'wood', color: '#7a3f25' },
  { id: 'kempas', label: 'Kempas', vi: 'Chò chỉ', group: 'natural', type: 'wood', color: '#a0613d' },
  { id: 'xoan_dao', label: 'Cherry tone', vi: 'Xoan đào', group: 'natural', type: 'wood', color: '#a35d45' },
  { id: 'pomu', label: 'Fujian cypress', vi: 'Pơ mu', group: 'natural', type: 'wood', color: '#c49a62' },
  { id: 'maple', label: 'Maple', vi: 'Gỗ thích', group: 'natural', type: 'wood', color: '#e0c49c' },
  { id: 'cherry', label: 'American cherry', vi: 'Anh đào', group: 'natural', type: 'wood', color: '#9a5838' },
  // Laminate (industrial wood) tones sold in Vietnam
  { id: 'lam_natural_oak', label: 'Natural oak laminate', vi: 'Sồi tự nhiên', group: 'laminate', type: 'wood', color: '#bf9668' },
  { id: 'lam_honey_oak', label: 'Honey oak', vi: 'Sồi vàng mật ong', group: 'laminate', type: 'wood', color: '#c58c4e' },
  { id: 'lam_smoked_oak', label: 'Smoked oak', vi: 'Sồi khói', group: 'laminate', type: 'wood', color: '#8a6a4e' },
  { id: 'lam_grey_oak', label: 'Grey oak', vi: 'Sồi xám', group: 'laminate', type: 'wood', color: '#9b9286' },
  { id: 'lam_ash_grey', label: 'Ash grey', vi: 'Xám tro', group: 'laminate', type: 'wood', color: '#b3aca2' },
  { id: 'lam_white_wash', label: 'Whitewashed oak', vi: 'Sồi trắng muối', group: 'laminate', type: 'wood', color: '#ddd3c3' },
  { id: 'lam_cream', label: 'Cream oak', vi: 'Kem sữa', group: 'laminate', type: 'wood', color: '#d8c3a0' },
  { id: 'lam_walnut', label: 'Walnut laminate', vi: 'Óc chó công nghiệp', group: 'laminate', type: 'wood', color: '#76553c' },
  { id: 'lam_espresso', label: 'Espresso', vi: 'Nâu cà phê', group: 'laminate', type: 'wood', color: '#4a3528' },
  { id: 'lam_red_brown', label: 'Red-brown', vi: 'Nâu đỏ (giả gõ)', group: 'laminate', type: 'wood', color: '#8c4a32' },
  { id: 'lam_charcoal', label: 'Charcoal oak', vi: 'Sồi đen than', group: 'laminate', type: 'wood', color: '#3d3833' },
  // SPC / vinyl (stone-plastic composite), popular for apartments
  { id: 'spc_light_oak', label: 'SPC light oak', vi: 'SPC sồi sáng', group: 'spc', type: 'wood', color: '#cfb08a' },
  { id: 'spc_beige', label: 'SPC beige', vi: 'SPC vân gỗ be', group: 'spc', type: 'wood', color: '#c7b49a' },
  { id: 'spc_grey', label: 'SPC grey wood', vi: 'SPC vân gỗ xám', group: 'spc', type: 'wood', color: '#8f8a84' },
  { id: 'spc_brown', label: 'SPC brown', vi: 'SPC nâu', group: 'spc', type: 'wood', color: '#7f5e45' },
  { id: 'spc_marble', label: 'SPC marble', vi: 'SPC vân đá', group: 'spc', type: 'marble', color: '#e2dfd9' },
  // Herringbone and chevron
  { id: 'herring_oak', label: 'Herringbone oak', vi: 'Xương cá sồi', group: 'parquet', type: 'herringbone', color: '#b88a5a' },
  { id: 'herring_smoked', label: 'Smoked herringbone', vi: 'Xương cá sồi khói', group: 'parquet', type: 'herringbone', color: '#7a5a40' },
  { id: 'herring_white', label: 'White herringbone', vi: 'Xương cá trắng', group: 'parquet', type: 'herringbone', color: '#d9cbb4' },
  { id: 'herring_walnut', label: 'Walnut herringbone', vi: 'Xương cá óc chó', group: 'parquet', type: 'herringbone', color: '#5f4130' },
  { id: 'herring_teak', label: 'Teak herringbone', vi: 'Xương cá giá tỵ', group: 'parquet', type: 'herringbone', color: '#a06c3c' },
  { id: 'herring_grey', label: 'Grey herringbone', vi: 'Xương cá xám', group: 'parquet', type: 'herringbone', color: '#9a9288' },
  // Stone and tile
  { id: 'marble_white', label: 'White marble', vi: 'Đá trắng', group: 'stone', type: 'marble', color: '#ecebe7' },
  { id: 'marble_beige', label: 'Beige marble', vi: 'Đá kem', group: 'stone', type: 'marble', color: '#e0d2bc' },
  { id: 'marble_grey', label: 'Grey marble', vi: 'Đá xám', group: 'stone', type: 'marble', color: '#a9a7a4' },
  { id: 'marble_dark', label: 'Nero marble', vi: 'Đá đen', group: 'stone', type: 'marble', color: '#2f2f33' },
  { id: 'granite_black', label: 'Black granite', vi: 'Đá granite đen', group: 'stone', type: 'stone', color: '#3a3a3c' },
  { id: 'stone', label: 'Limestone', vi: 'Đá vôi', group: 'stone', type: 'stone', color: '#cbbfa8' },
  { id: 'terrazzo', label: 'Terrazzo', vi: 'Đá mài', group: 'stone', type: 'terrazzo', color: '#d9d4cc' },
  { id: 'terrazzo_grey', label: 'Grey terrazzo', vi: 'Đá mài xám', group: 'stone', type: 'terrazzo', color: '#a7a49f' },
  { id: 'tile_white', label: 'White tile', vi: 'Gạch trắng', group: 'stone', type: 'tile', color: '#e8e6e1' },
  { id: 'tile_grey', label: 'Grey tile 60×60', vi: 'Gạch xám 60×60', group: 'stone', type: 'tile', color: '#9a9ea3' },
  { id: 'tile_beige', label: 'Beige tile 80×80', vi: 'Gạch kem 80×80', group: 'stone', type: 'tile', color: '#d6cbb8' },
  { id: 'tile_terracotta', label: 'Terracotta', vi: 'Gạch nung đỏ', group: 'stone', type: 'tile', color: '#b8643f' },
  { id: 'tile_cement', label: 'Cement tile', vi: 'Gạch bông', group: 'stone', type: 'tile', color: '#8b9a95' },
  // Concrete and carpet
  { id: 'concrete', label: 'Polished concrete', vi: 'Bê tông mài', group: 'other', type: 'concrete', color: '#a3a19c' },
  { id: 'concrete_dark', label: 'Dark microcement', vi: 'Xi măng xám đậm', group: 'other', type: 'concrete', color: '#6e6c69' },
  { id: 'concrete_warm', label: 'Warm microcement', vi: 'Xi măng màu be', group: 'other', type: 'concrete', color: '#bfb3a3' },
  { id: 'carpet', label: 'Wool carpet', vi: 'Thảm len', group: 'other', type: 'carpet', color: '#b9b0a3' },
  { id: 'carpet_grey', label: 'Grey carpet', vi: 'Thảm xám', group: 'other', type: 'carpet', color: '#7d7b78' },
  { id: 'carpet_blue', label: 'Navy carpet', vi: 'Thảm xanh navy', group: 'other', type: 'carpet', color: '#3c4a63' },
]
