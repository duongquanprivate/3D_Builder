import { KITCHEN_DEFAULTS, type CabinetConfig, type KitchenRole, type KitchenSpec, type Vec3 } from '../../shared/schema'
import { Icon } from '../icons'
import { IconButton, NumField, Row, Section, SelectField } from './ui'
import { Seg, Switch } from './cabinetUi'
const mm = (v: number) => Math.round(v * 1000)
export type CabinetType = 'wardrobe' | KitchenRole
export const TYPE_LABEL: Record<CabinetType, string> = { wardrobe: 'Tủ quần áo', base: 'Bếp dưới', wall: 'Bếp trên', tall: 'Tủ cột', island: 'Đảo bếp' }
/** Common sizes (width is kept): worktop height with plinth about 900, base depth 600, wall depth 350, tall 2200. */
const STANDARD: Record<KitchenRole, (w: number) => Vec3> = { base: (w) => [w, 0.9, 0.6], wall: (w) => [w, 0.72, 0.35], tall: (w) => [w, 2.2, 0.6], island: (w) => [w, 0.9, 0.9] }
/** What makes a kitchen cabinet different: its type, plinth, worktop, sinks and hobs. */
export function KitchenSections({ config, size, patch, setSize }: { config: CabinetConfig; size: Vec3; patch: (v: Partial<CabinetConfig>) => void; setSize: (s: Vec3) => void }) {
  const k = config.kitchen
  const type: CabinetType = k?.role ?? 'wardrobe'
  const bays = config.shelves.map((_, i) => ({ value: String(i), label: `Khoang ${i + 1}` }))
  const set = (v: Partial<KitchenSpec>) => k && patch({ kitchen: { ...k, ...v } })
  const choose = (next: CabinetType) => {
    if (next === 'wardrobe') { patch({ kitchen: undefined }); return }
    patch({ kitchen: { ...KITCHEN_DEFAULTS[next], sinks: next === 'base' || next === 'island' ? k?.sinks ?? [] : [], hobs: next === 'base' || next === 'island' ? k?.hobs ?? [] : [] } })
  }
  return <>
    <Section title="Loại tủ" help="Tủ bếp có chân tủ, mặt bếp, chậu rửa và bếp nấu. Tủ quần áo thì không. Chọn loại để nội thất gợi ý đúng cho nó.">
      <Seg label="Loại tủ" value={type} options={(Object.keys(TYPE_LABEL) as CabinetType[]).map((x) => ({ value: x, label: TYPE_LABEL[x] }))} onChange={choose} />
      {k && k.role && <button className="cb-wide" onClick={() => setSize(STANDARD[k.role](size[0]))} title="Giữ bề rộng, đặt cao và sâu theo kích thước thường dùng">Đặt kích thước chuẩn ({mm(STANDARD[k.role](size[0])[1])} × {mm(STANDARD[k.role](size[0])[2])} mm)</button>}
    </Section>
    {k && k.role !== 'wall' && (
      <Section title="Chân tủ và mặt bếp" help="Chiều cao của tủ gồm chân tủ, thân tủ và mặt bếp. Mặt bếp chìa ra phía trước, hai bên và (với đảo bếp) phía sau.">
        <Row label="Chân tủ"><NumField prefix="C" value={mm(k.plinth)} digits={0} step={5} suffix="mm" title="Cao chân tủ" min={0} max={300} onChange={(x) => set({ plinth: x / 1000 })} /></Row>
        {k.role !== 'tall' && <Switch checked={k.counter} onChange={(v) => set({ counter: v })} label="Có mặt bếp" />}
        {k.counter && <>
          <Row label="Dày mặt"><NumField prefix="D" value={mm(k.counterThickness)} digits={0} step={5} suffix="mm" title="Dày mặt bếp" min={10} max={80} onChange={(x) => set({ counterThickness: x / 1000 })} /></Row>
          <div className="cb-grid3">
            <NumField prefix="Trước" value={mm(k.overhang)} digits={0} step={5} title="Mặt bếp chìa ra phía trước" min={0} max={600} onChange={(x) => set({ overhang: x / 1000 })} />
            <NumField prefix="Sau" value={mm(k.backOverhang)} digits={0} step={5} title="Mặt bếp chìa ra phía sau" min={0} max={600} onChange={(x) => set({ backOverhang: x / 1000 })} />
            <NumField prefix="Bên" value={mm(k.sideOverhang)} digits={0} step={5} title="Mặt bếp chìa ra hai bên" min={0} max={200} onChange={(x) => set({ sideOverhang: x / 1000 })} />
          </div>
          {k.role !== 'island' && <Row label="Ốp tường"><NumField prefix="C" value={mm(k.backsplash)} digits={0} step={10} suffix="mm" title="Cao tấm ốp sau mặt bếp" min={0} max={800} onChange={(x) => set({ backsplash: x / 1000 })} /></Row>}
        </>}
      </Section>
    )}
    {k && k.counter && (
      <Section title="Chậu rửa" count={k.sinks.length} actions={<IconButton label="Thêm chậu rửa" onClick={() => set({ sinks: [...k.sinks, { bay: 0, bowls: 1, faucet: true }] })} disabled={k.sinks.length >= 4}><Icon.plus /></IconButton>}>
        {k.sinks.length === 0 && <p className="hint">Chưa có chậu. Mặt bếp sẽ được khoét lỗ theo chậu.</p>}
        {k.sinks.map((s, i) => (
          <div key={i} className="cb-item static">
            <span className="cb-item-text"><SelectField label="Khoang" value={String(s.bay)} options={bays} onChange={(v) => set({ sinks: k.sinks.map((x, j) => j === i ? { ...x, bay: Number(v) } : x) })} /></span>
            <Seg label="Số hố" value={String(s.bowls) as '1' | '2'} options={[{ value: '1', label: '1 hố' }, { value: '2', label: '2 hố' }]} onChange={(v) => set({ sinks: k.sinks.map((x, j) => j === i ? { ...x, bowls: v === '2' ? 2 : 1 } : x) })} />
            <label className="cb-mini"><input type="checkbox" checked={s.faucet} onChange={(e) => set({ sinks: k.sinks.map((x, j) => j === i ? { ...x, faucet: e.target.checked } : x) })} />Vòi</label>
            <IconButton label="Xóa chậu" danger onClick={() => set({ sinks: k.sinks.filter((_, j) => j !== i) })}><Icon.trash /></IconButton>
          </div>
        ))}
      </Section>
    )}
    {k && k.counter && (
      <Section title="Bếp nấu" count={k.hobs.length} actions={<IconButton label="Thêm bếp nấu" onClick={() => set({ hobs: [...k.hobs, { bay: 0, kind: 'induction' }] })} disabled={k.hobs.length >= 4}><Icon.plus /></IconButton>}>
        {k.hobs.length === 0 && <p className="hint">Chưa có bếp. Thêm bếp từ hoặc bếp gas lên mặt bếp.</p>}
        {k.hobs.map((hb, i) => (
          <div key={i} className="cb-item static">
            <span className="cb-item-text"><SelectField label="Khoang" value={String(hb.bay)} options={bays} onChange={(v) => set({ hobs: k.hobs.map((x, j) => j === i ? { ...x, bay: Number(v) } : x) })} /></span>
            <Seg label="Loại bếp" value={hb.kind} options={[{ value: 'induction', label: 'Từ' }, { value: 'gas', label: 'Gas' }]} onChange={(v) => set({ hobs: k.hobs.map((x, j) => j === i ? { ...x, kind: v } : x) })} />
            <IconButton label="Xóa bếp" danger onClick={() => set({ hobs: k.hobs.filter((_, j) => j !== i) })}><Icon.trash /></IconButton>
          </div>
        ))}
      </Section>
    )}
  </>
}
