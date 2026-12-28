import { useEffect, useRef, type ReactNode } from 'react'
/** The floating toolbar that follows the selection in the 3D view: a dark pill with small controls and drop-down trays. */
export function Pill({ x, y, below, children }: { x: number; y: number; below: boolean; children: ReactNode }) {
  return (
    <div className={'cb-pill-pos' + (below ? ' below' : '')} style={{ left: `clamp(190px, ${x}px, calc(100% - 190px))`, top: y }}>
      <div className="cb-pill" role="toolbar" aria-label="Công cụ cho phần đang chọn" onPointerDown={(e) => e.stopPropagation()}>{children}</div>
    </div>
  )
}
export function PBtn({ children, title, on, onClick, danger, disabled }: { children: ReactNode; title: string; on?: boolean; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return <button className={'cb-pbtn' + (on ? ' on' : '') + (danger ? ' danger' : '')} title={title} aria-label={title} aria-pressed={on} disabled={disabled} onClick={onClick}>{children}</button>
}
export const PSep = () => <span className="cb-psep" />
/** A button that opens a tray of choices above (or below) the pill. */
export function PMenu({ id, open, setOpen, label, title, children, width }: { id: string; open: string | null; setOpen: (id: string | null) => void; label: ReactNode; title: string; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const isOpen = open === id
  useEffect(() => {
    if (!isOpen) return
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(null) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [isOpen, setOpen])
  return (
    <div className="cb-pmenu" ref={ref}>
      <button className={'cb-pbtn text' + (isOpen ? ' on' : '')} title={title} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)}>{label}<span className="cb-caret" aria-hidden>▾</span></button>
      {isOpen && <div className="cb-pop" style={width ? { width } : undefined} role="menu">{children}</div>}
    </div>
  )
}
