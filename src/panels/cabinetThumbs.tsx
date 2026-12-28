import type { ReactNode } from 'react'
import { DOOR_PANELS, type DoorPanel, type DoorStyle, type LedRoute } from '../../shared/schema'
import { getKits } from '../extensions/kits'
/** Small drawings for the pickers in Cabinet Mode. They use fixed material colors so a door face looks the same in both themes. */
const WOOD = '#b98d62', WOOD_DARK = '#8a6644', GLASS = '#cfe6f3', FRAME = '#9aa3ad'
function Frame({ children, w = 30, h = 40 }: { children: ReactNode; w?: number; h?: number }) {
  return <svg className="cb-thumb" viewBox={`0 0 ${w} ${h}`} aria-hidden>{children}</svg>
}
const lines = (n: number, from: number, to: number, f: (p: number, i: number) => ReactNode) => Array.from({ length: n }, (_, i) => f(from + ((i + 0.5) * (to - from)) / n, i))
export function PanelThumb({ panel }: { panel: DoorPanel }) {
  switch (panel) {
    case 'glass': return <Frame><rect x="2" y="2" width="26" height="36" rx="1.5" fill={GLASS} stroke="#8fb4c9" /><path d="M6 34 L22 6" stroke="#fff" strokeWidth="2" opacity=".6" /></Frame>
    case 'ribbed': return <Frame><rect x="2" y="2" width="26" height="36" rx="1.5" fill={GLASS} stroke="#8fb4c9" />{lines(13, 3, 27, (x, i) => <rect key={i} x={x - 0.7} y="3" width="1.4" height="34" fill={i % 2 ? '#fff' : '#9fc6da'} opacity=".7" />)}</Frame>
    case 'mirror': return <Frame><rect x="2" y="2" width="26" height="36" rx="1.5" fill="#dfe6ea" stroke="#a9b4bb" /><path d="M5 30 L20 5 M11 35 L25 12" stroke="#fff" strokeWidth="2.4" opacity=".8" /></Frame>
    case 'slat-v': return <Frame><rect x="2" y="2" width="26" height="36" rx="1.5" fill="#3b3f46" />{lines(6, 3, 27, (x, i) => <rect key={i} x={x - 1.6} y="2" width="3.2" height="36" fill={WOOD} />)}</Frame>
    case 'slat-h': return <Frame><rect x="2" y="2" width="26" height="36" rx="1.5" fill="#3b3f46" />{lines(8, 3, 37, (y, i) => <rect key={i} x="2" y={y - 1.7} width="26" height="3.4" fill={WOOD} />)}</Frame>
    case 'cnc-v': return <Frame><rect x="2" y="2" width="26" height="36" rx="1.5" fill={WOOD} />{lines(9, 5, 25, (x, i) => <rect key={i} x={x - 0.4} y="5" width="0.8" height="30" fill={WOOD_DARK} />)}</Frame>
    case 'cnc-h': return <Frame><rect x="2" y="2" width="26" height="36" rx="1.5" fill={WOOD} />{lines(12, 5, 35, (y, i) => <rect key={i} x="5" y={y - 0.4} width="20" height="0.8" fill={WOOD_DARK} />)}</Frame>
    case 'shaker': return <Frame><rect x="2" y="2" width="26" height="36" rx="1.5" fill={WOOD} /><rect x="7" y="7" width="16" height="26" fill="none" stroke={WOOD_DARK} strokeWidth="1.2" /><rect x="8" y="8" width="14" height="24" fill="#a67c55" /></Frame>
    case 'frame-glass': return <Frame><rect x="2" y="2" width="26" height="36" rx="1.5" fill={FRAME} /><rect x="5" y="5" width="20" height="30" fill={GLASS} /><path d="M8 30 L20 9" stroke="#fff" strokeWidth="1.6" opacity=".6" /></Frame>
    default: {
      const sw = getKits().panels.get(panel)?.swatch
      if (!sw) return <Frame><rect x="2" y="2" width="26" height="36" rx="1.5" fill={WOOD} stroke={WOOD_DARK} /></Frame>
      const line = sw.stripe ?? '#00000044'
      return <Frame><rect x="2" y="2" width="26" height="36" rx="1.5" fill={sw.color} />
        {sw.stripes === 'vertical' && lines(8, 4, 26, (x, i) => <rect key={i} x={x - 0.5} y="3" width="1" height="34" fill={line} />)}
        {sw.stripes === 'horizontal' && lines(10, 4, 36, (y, i) => <rect key={i} x="3" y={y - 0.5} width="24" height="1" fill={line} />)}
        {sw.stripes === 'grid' && <>{lines(3, 4, 26, (x, i) => <rect key={`v${i}`} x={x - 0.5} y="3" width="1" height="34" fill={line} />)}{lines(5, 4, 36, (y, i) => <rect key={`h${i}`} x="3" y={y - 0.5} width="24" height="1" fill={line} />)}</>}
      </Frame>
    }
  }
}
const PANEL_LABELS: Record<string, string> = { solid: 'Ván đặc', glass: 'Kính trong', ribbed: 'Kính ép vân', mirror: 'Gương', 'slat-v': 'Lam dọc', 'slat-h': 'Lam ngang', 'cnc-v': 'CNC lam dọc', 'cnc-h': 'CNC lam ngang', shaker: 'Khung shaker', 'frame-glass': 'Khung nhôm kính' }
/** Name of a door face, from the app or from an extension. */
export const panelLabel = (p: DoorPanel): string => PANEL_LABELS[p] ?? getKits().panels.get(p)?.label ?? 'Mặt cánh của tiện ích đã gỡ'
/** Every door face on offer: built-in first, then the extensions'. */
export const allPanels = (): DoorPanel[] => [...DOOR_PANELS, ...(getKits().panels.keys() as Iterable<DoorPanel>)]
export function StyleThumb({ style }: { style: DoorStyle }) {
  const door = (x: number, w: number, extra?: ReactNode) => <g><rect x={x} y="4" width={w} height="32" rx="1" fill="var(--panel3)" stroke="currentColor" strokeWidth="1.2" />{extra}</g>
  switch (style) {
    case 'left': return <Frame>{door(5, 20, <><path d="M5 36 Q25 36 25 16" fill="none" stroke="currentColor" strokeDasharray="2 2" opacity=".6" /><circle cx="5" cy="12" r="1.3" fill="currentColor" /><circle cx="5" cy="28" r="1.3" fill="currentColor" /></>)}</Frame>
    case 'right': return <Frame>{door(5, 20, <><path d="M25 36 Q5 36 5 16" fill="none" stroke="currentColor" strokeDasharray="2 2" opacity=".6" /><circle cx="25" cy="12" r="1.3" fill="currentColor" /><circle cx="25" cy="28" r="1.3" fill="currentColor" /></>)}</Frame>
    case 'double': return <Frame>{door(3, 11, <circle cx="3" cy="20" r="1.3" fill="currentColor" />)}{door(16, 11, <circle cx="27" cy="20" r="1.3" fill="currentColor" />)}</Frame>
    case 'sliding': return <Frame>{door(3, 14)}{door(13, 14, <path d="M17 20 h6 m-2 -2 l2 2 -2 2" fill="none" stroke="currentColor" />)}</Frame>
    default: return <Frame><rect x="5" y="4" width="20" height="32" rx="1" fill="none" stroke="currentColor" strokeDasharray="3 3" opacity=".6" /></Frame>
  }
}
export const STYLE_LABEL: Record<DoorStyle, string> = { none: 'Không cánh', left: 'Mở trái', right: 'Mở phải', double: 'Hai cánh', sliding: 'Cánh lùa' }
/** A bay seen from the front with the LED run drawn on it. */
export function LedThumb({ route }: { route: LedRoute }) {
  const glow = '#ffb84d'
  const top = <rect x="4" y="5" width="22" height="2" fill={glow} />
  const left = <rect x="4" y="5" width="2" height="30" fill={glow} />
  const right = <rect x="24" y="5" width="2" height="30" fill={glow} />
  return <Frame><rect x="3" y="3" width="24" height="34" fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".7" />
    {route === 'top' && top}
    {route === 'loop' && <>{top}{left}{right}</>}
    {(route === 'sides' || route === 'side-left') && left}
    {(route === 'sides' || route === 'side-right') && right}
    {route === 'back' && <rect x="14" y="6" width="2" height="28" fill={glow} />}
    {route === 'shelf' && <><rect x="4" y="15" width="22" height="1.6" fill="currentColor" opacity=".5" /><rect x="4" y="17" width="22" height="2" fill={glow} /><rect x="4" y="27" width="22" height="1.6" fill="currentColor" opacity=".5" /><rect x="4" y="29" width="22" height="2" fill={glow} /></>}
  </Frame>
}
export const LED_LABEL: Record<LedRoute, string> = { top: 'Dưới nóc', shelf: 'Dưới đợt', sides: 'Hai bên vách', 'side-left': 'Vách trái', 'side-right': 'Vách phải', back: 'Dọc hậu', loop: 'Viền khoang' }
