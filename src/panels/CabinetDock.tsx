import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { DOOR_STYLES, HANDLE_STYLES, LED_ROUTES, type DoorPanel, type DoorStyle, type HandleStyle, type LedRoute } from '../../shared/schema'
import { allItems, itemGroups, type AddKind } from '../cabinetItems'
import { useKitsVersion } from '../extensions/useKits'
import { allFunctions, type BayFunction } from '../cabinet'
import { Icon } from '../icons'
import { LED_LABEL, LedThumb, PanelThumb, STYLE_LABEL, StyleThumb, allPanels, panelLabel } from './cabinetThumbs'
/** What a tile carries when it is dragged onto the cabinet (or clicked). */
export type DropPayload =
  | { kind: 'item'; value: AddKind }
  | { kind: 'panel'; value: DoorPanel }
  | { kind: 'style'; value: DoorStyle }
  | { kind: 'handle'; value: HandleStyle }
  | { kind: 'fn'; value: BayFunction }
  | { kind: 'led'; value: LedRoute }
export type { AddKind }
export const HANDLE_LABEL: Record<HandleStyle, string> = { bar: 'Thanh', knob: 'Núm', edge: 'Âm cạnh', none: 'Không' }
const CATEGORIES = [
  { id: 'item', label: 'Nội thất', icon: <Icon.box />, help: 'Kéo vào khoang để thêm. Thả ở độ cao nào, món đó nằm ở độ cao đó.' },
  { id: 'panel', label: 'Mặt cánh', icon: <Icon.frame />, help: 'Kéo một kiểu mặt cánh thả lên cánh (hoặc lên khoang).' },
  { id: 'style', label: 'Kiểu mở', icon: <Icon.door />, help: 'Kéo kiểu mở thả lên khoang.' },
  { id: 'fn', label: 'Công năng', icon: <Icon.layers />, help: 'Kéo một bố cục mẫu thả lên khoang.' },
  { id: 'led', label: 'LED', icon: <Icon.bulb />, help: 'Kéo đường đi của LED thả lên khoang.' },
] as const
type Cat = (typeof CATEGORIES)[number]['id']
function Tile({ payload, label, hint, dragRef, onApply, children }: { payload: DropPayload; label: string; hint?: string; dragRef: MutableRefObject<DropPayload | null>; onApply: (p: DropPayload) => void; children: ReactNode }) {
  return (
    <button className="cb-dock-tile" draggable title={hint ?? label}
      onDragStart={(e) => { dragRef.current = payload; e.dataTransfer.setData('application/x-cabinet-drop', JSON.stringify(payload)); e.dataTransfer.effectAllowed = 'copy' }}
      onDragEnd={() => { dragRef.current = null }}
      onClick={() => onApply(payload)}>
      {children}<span>{label}</span>
    </button>
  )
}
/** A floating dock at the bottom of the 3D view. Each button opens a tray of things to drag onto the cabinet. */
export function CabinetDock({ dragRef, onApply, left, right, onLeft, onRight }: {
  dragRef: MutableRefObject<DropPayload | null>; onApply: (p: DropPayload) => void
  left: boolean; right: boolean; onLeft: () => void; onRight: () => void
}) {
  useKitsVersion()
  const [open, setOpen] = useState<Cat | null>(null)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(null) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(null) } }
    document.addEventListener('pointerdown', away)
    window.addEventListener('keydown', esc, true)
    return () => { document.removeEventListener('pointerdown', away); window.removeEventListener('keydown', esc, true) }
  }, [open])
  const cat = CATEGORIES.find((c) => c.id === open)
  const tile = (payload: DropPayload, label: string, children: ReactNode, hint?: string) => <Tile key={`${payload.kind}:${payload.value}`} payload={payload} label={label} hint={hint} dragRef={dragRef} onApply={onApply}>{children}</Tile>
  return (
    <div className="cb-dock-wrap" ref={root}>
      {cat && (
        <div className="cb-tray" role="dialog" aria-label={cat.label}>
          <p className="cb-tray-help">{cat.help}</p>
          <div className="cb-tray-scroll">
            {cat.id === 'item' && itemGroups().map((gr) => (
              <div key={gr} className="cb-tray-group"><span>{gr}</span>
                <div className="cb-tray-grid">{allItems().filter((i) => i.group === gr).map((i) => tile({ kind: 'item', value: i.kind }, i.label, <span className="cb-dock-glyph">{i.icon}</span>, i.hint))}</div>
              </div>
            ))}
            {cat.id === 'panel' && <div className="cb-tray-grid">{allPanels().map((p) => tile({ kind: 'panel', value: p }, panelLabel(p), <PanelThumb panel={p} />))}</div>}
            {cat.id === 'style' && <div className="cb-tray-grid">
              {DOOR_STYLES.map((s) => tile({ kind: 'style', value: s }, STYLE_LABEL[s], <StyleThumb style={s} />))}
              {HANDLE_STYLES.map((s) => tile({ kind: 'handle', value: s }, `Tay nắm: ${HANDLE_LABEL[s]}`, <span className="cb-dock-glyph">{s === 'bar' ? '▮' : s === 'knob' ? '●' : s === 'edge' ? '⌐' : '∅'}</span>))}
            </div>}
            {cat.id === 'fn' && (['wardrobe', 'kitchen'] as const).map((gr) => (
              <div key={gr} className="cb-tray-group"><span>{gr === 'wardrobe' ? 'Tủ quần áo' : 'Tủ bếp'}</span>
                <div className="cb-tray-grid">{allFunctions().filter((f) => f.group === gr).map((f) => tile({ kind: 'fn', value: f.id }, f.label, <span className="cb-dock-glyph">{f.id.startsWith('k-') ? '◫' : f.id === 'hanging' || f.id === 'double-hang' ? '┬' : f.id === 'shelves' ? '≡' : f.id === 'shoes' ? '◢' : f.id === 'empty' ? '▢' : '▤'}</span>, f.hint))}</div>
              </div>
            ))}
            {cat.id === 'led' && <div className="cb-tray-grid">{LED_ROUTES.map((r) => tile({ kind: 'led', value: r }, LED_LABEL[r], <LedThumb route={r} />))}</div>}
          </div>
        </div>
      )}
      <div className="cb-dock" role="toolbar" aria-label="Thư viện tủ">
        <button className={'cb-dock-btn' + (left ? ' on' : '')} onClick={onLeft} title="Cấu trúc tủ" aria-pressed={left}><Icon.layers /></button>
        <span className="cb-dock-sep" />
        {CATEGORIES.map((c) => <button key={c.id} className={'cb-dock-btn wide' + (open === c.id ? ' on' : '')} onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id} title={c.help}>{c.icon}<span>{c.label}</span></button>)}
        <span className="cb-dock-sep" />
        <button className={'cb-dock-btn' + (right ? ' on' : '')} onClick={onRight} title="Thuộc tính" aria-pressed={right}><Icon.gear /></button>
      </div>
    </div>
  )
}
