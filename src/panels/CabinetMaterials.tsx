import { useState, type ReactNode } from 'react'
import type { Item, PartStyle, ResolvedStyle } from '../../shared/schema'
import { itemSlots, partStyle, type Role } from '../catalog'
import { textureById, useMaterials } from '../materials'
import { MaterialEditorBody, Sphere } from './MaterialEditor'
import { ColorPopover } from './ColorPicker'
import { MATERIALS } from '../../shared/schema'
import { IconButton, Section } from './ui'
import { useExtensions } from '../extensions/store'
import { PRESET_CATEGORY_LABEL, type PresetCategory } from '../../shared/extensions'
type Preset = { label: string; style: PartStyle & { color: string; material: ResolvedStyle['material'] } }
const WOOD: Preset[] = [
  { label: 'Óc chó', style: { color: '#5b3a29', material: 'wood', roughness: 0.55, clearcoat: 0.15 } },
  { label: 'Sồi', style: { color: '#c8a074', material: 'wood', roughness: 0.62 } },
  { label: 'Tần bì', style: { color: '#dcc7a1', material: 'wood', roughness: 0.62 } },
  { label: 'Teak', style: { color: '#a06a3b', material: 'wood', roughness: 0.58 } },
  { label: 'Maple', style: { color: '#e6cfa3', material: 'wood', roughness: 0.6 } },
  { label: 'Anh đào', style: { color: '#9a5a3c', material: 'wood', roughness: 0.55, clearcoat: 0.2 } },
  { label: 'Wenge', style: { color: '#3a2a22', material: 'wood', roughness: 0.5, clearcoat: 0.2 } },
  { label: 'Melamine trắng', style: { color: '#f1efe9', material: 'matte', roughness: 0.7 } },
  { label: 'Acrylic xám', style: { color: '#8b8e92', material: 'glossy', roughness: 0.15, clearcoat: 0.6 } },
  { label: 'Đen mờ', style: { color: '#26272b', material: 'matte', roughness: 0.85 } },
]
const GLASS: Preset[] = [
  { label: 'Kính trong', style: { color: '#d6ecf7', material: 'glass', roughness: 0.03, opacity: 0.25 } },
  { label: 'Kính mờ', style: { color: '#e8f2f7', material: 'glass', roughness: 0.55, opacity: 0.6 } },
  { label: 'Kính khói', style: { color: '#3b4249', material: 'glass', roughness: 0.05, opacity: 0.5 } },
  { label: 'Kính trà', style: { color: '#8a6a4a', material: 'glass', roughness: 0.05, opacity: 0.45 } },
  { label: 'Kính xanh nhạt', style: { color: '#bfe6d8', material: 'glass', roughness: 0.05, opacity: 0.32 } },
  { label: 'Kính ép vân', style: { color: '#dcecf3', material: 'glass', roughness: 0.3, opacity: 0.5, clearcoat: 0.4 } },
]
const STONE: Preset[] = [
  { label: 'Quartz trắng', style: { color: '#ecebe8', material: 'glossy', roughness: 0.15, clearcoat: 0.4 } },
  { label: 'Marble', style: { color: '#e4e3e1', material: 'glossy', roughness: 0.12, clearcoat: 0.5 } },
  { label: 'Granite đen', style: { color: '#2a2b2d', material: 'glossy', roughness: 0.2, clearcoat: 0.4 } },
  { label: 'Bê tông', style: { color: '#9a9a98', material: 'matte', roughness: 0.7 } },
  { label: 'Đá xám', style: { color: '#8d8e90', material: 'matte', roughness: 0.45 } },
  { label: 'Gỗ butcher', style: { color: '#b98a56', material: 'wood', roughness: 0.5 } },
]
const METAL: Preset[] = [
  { label: 'Inox xước', style: { color: '#c9ccd0', material: 'metal', roughness: 0.38, metalness: 1 } },
  { label: 'Đồng', style: { color: '#b87333', material: 'metal', roughness: 0.25, metalness: 1 } },
  { label: 'Vàng chải', style: { color: '#c9a24a', material: 'metal', roughness: 0.3, metalness: 1 } },
  { label: 'Đen mờ', style: { color: '#222326', material: 'metal', roughness: 0.45, metalness: 0.8 } },
  { label: 'Nickel', style: { color: '#b9bbbd', material: 'metal', roughness: 0.12, metalness: 1 } },
]
const MIRROR: Preset[] = [
  { label: 'Gương trong', style: { color: '#e8eef2', material: 'metal', roughness: 0.04, metalness: 1 } },
  { label: 'Gương khói', style: { color: '#7d858c', material: 'metal', roughness: 0.05, metalness: 1 } },
  { label: 'Gương trà', style: { color: '#8a7560', material: 'metal', roughness: 0.06, metalness: 1 } },
]
const LED: Preset[] = [
  { label: 'Ấm 2700K', style: { color: '#ffb866', material: 'matte', roughness: 0.6, glow: 0.9 } },
  { label: 'Trung tính', style: { color: '#fff2d8', material: 'matte', roughness: 0.6, glow: 0.9 } },
  { label: 'Lạnh 6000K', style: { color: '#dbe9ff', material: 'matte', roughness: 0.6, glow: 0.9 } },
]
const CATEGORY_OF: Partial<Record<Role, PresetCategory>> = { main: 'wood', wood: 'wood', dark: 'wood', light: 'wood', accent: 'wood', glass: 'glass', stone: 'stone', metal: 'metal', mirror: 'mirror', glow: 'led' }
const PRESETS: Partial<Record<Role, { title: string; list: Preset[] }>> = {
  main: { title: 'Gỗ và bề mặt', list: WOOD }, wood: { title: 'Gỗ và bề mặt', list: WOOD }, dark: { title: 'Gỗ và bề mặt', list: WOOD }, light: { title: 'Gỗ và bề mặt', list: WOOD }, accent: { title: 'Gỗ và bề mặt', list: WOOD },
  glass: { title: 'Các loại kính', list: GLASS }, stone: { title: 'Đá và mặt bếp', list: STONE }, metal: { title: 'Kim loại', list: METAL }, mirror: { title: 'Gương', list: MIRROR }, glow: { title: 'Ánh sáng LED', list: LED },
}
/** Material slots of the cabinet like in Object edit mode: a sphere per part, click it for the full editor. Changes stay in `parts` until the design is applied. */
export function CabinetMaterials({ draft, setParts, children }: { draft: Item; setParts: (f: (p: Record<string, PartStyle>) => Record<string, PartStyle>) => void; children?: ReactNode }) {
  const [slot, setSlot] = useState<Role | null>(null)
  useMaterials((s) => s.list)
  const extPresets = useExtensions((s) => s.presets)
  const slots = itemSlots(draft)
  const patch = (role: string, style: PartStyle | null) => setParts((p) => {
    const next = { ...p }
    if (style === null) delete next[role]
    else next[role] = { ...next[role], ...style }
    return next
  })
  if (slot && slots.some((s) => s.slot === slot)) {
    const label = slots.find((s) => s.slot === slot)!.label, style = partStyle(draft, slot), base = PRESETS[slot], cat = CATEGORY_OF[slot]
    // Presets from extensions join the built-in ones for the same kind of surface.
    const more: Preset[] = cat ? extPresets.filter((p) => p.category === cat).map((p) => ({ label: p.label, style: p.style as Preset['style'] })) : []
    const presets = base || more.length ? { title: base?.title ?? PRESET_CATEGORY_LABEL[cat!], list: [...(base?.list ?? []), ...more] } : undefined
    return <>
      <div className="cb-back"><button onClick={() => setSlot(null)}>‹ Vật liệu</button><span>{label}</span></div>
      {presets && (
        <Section title={presets.title}>
          <div className="cb-spheres">
            {presets.list.map((pr) => <button key={pr.label} className="cb-sphere-btn" title={pr.label} onClick={() => patch(slot, { ...pr.style, texture: undefined })}><Sphere style={pr.style} size={34} /><span>{pr.label}</span></button>)}
          </div>
        </Section>
      )}
      <div className="cb-editor"><MaterialEditorBody inline title={label} subtitle={draft.name} style={style} onChange={(s) => patch(slot, s)} onReset={() => patch(slot, null)} /></div>
    </>
  }
  return <>
    <Section title="Vật liệu" count={slots.length} help="Mỗi phần của tủ có vật liệu riêng. Bấm vào quả cầu để mở bộ chỉnh vật liệu: lớp hoàn thiện, thư viện vân gỗ và đá, màu và cách vân trải trên bề mặt. Thay đổi được lưu khi bạn nhấn Áp dụng.">
      {slots.map((r) => {
        const st = partStyle(draft, r.slot as Role), o = draft.parts?.[r.slot], tex = textureById(o?.texture)
        return (
          <div key={r.slot} className="pp-part">
            <Sphere style={st} size={26} title={`Chỉnh vật liệu ${r.label.toLowerCase()}`} onClick={() => setSlot(r.slot as Role)} />
            <button className="pp-part-name" onClick={() => setSlot(r.slot as Role)} title={tex ? `${r.label} · ${tex.name}` : r.label}>
              <span className="ellipsis">{r.label}</span>
              {tex && <span className="pp-sub ellipsis">{tex.name}</span>}
            </button>
            <ColorPopover value={st.color} title={`Màu ${r.label.toLowerCase()}`} onChange={(c) => patch(r.slot, { color: c })}>{(open) => <button type="button" className="pp-chip small" style={{ background: st.color }} onClick={open} aria-label={`Màu ${r.label}`} />}</ColorPopover>
            <select className="pp-field pp-select tiny" value={st.material} aria-label={`Loại vật liệu ${r.label}`} onChange={(e) => patch(r.slot, { material: e.target.value as ResolvedStyle['material'] })}>
              {MATERIALS.map((m) => <option key={m}>{m}</option>)}
            </select>
            <IconButton label="Đặt lại phần này" disabled={!o} onClick={() => patch(r.slot, null)}>↺</IconButton>
          </div>
        )
      })}
    </Section>
    {children}
  </>
}
