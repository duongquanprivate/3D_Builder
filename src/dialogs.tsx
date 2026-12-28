/**
 * App dialogs that replace window.alert, confirm and prompt. Call them with await from anywhere (components, menus, store code):
 *   if (await confirmDialog({ title: 'Delete project?', message: '…', confirmLabel: 'Delete', danger: true })) …
 * <DialogHost /> (mounted once in App) draws them. They queue, so two calls never overlap.
 */
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
export interface DialogChoice { id: string; label: string; primary?: boolean; danger?: boolean }
interface Base { title: string; message?: string }
export interface ConfirmOptions extends Base { confirmLabel?: string; cancelLabel?: string; danger?: boolean }
export interface AlertOptions extends Base { okLabel?: string; tone?: 'error' | 'info' }
export interface PromptOptions extends Base { label?: string; defaultValue?: string; placeholder?: string; confirmLabel?: string; maxLength?: number }
export interface ChoiceOptions extends Base { choices: DialogChoice[]; cancelLabel?: string }
type Request =
  | { id: number; kind: 'confirm'; opts: ConfirmOptions; done: (v: boolean) => void }
  | { id: number; kind: 'alert'; opts: AlertOptions; done: () => void }
  | { id: number; kind: 'prompt'; opts: PromptOptions; done: (v: string | null) => void }
  | { id: number; kind: 'choice'; opts: ChoiceOptions; done: (v: string | null) => void }
const useDialogs = create<{ queue: Request[] }>(() => ({ queue: [] }))
let seq = 0
const push = (r: Omit<Request, 'id'>) => useDialogs.setState((s) => ({ queue: [...s.queue, { ...r, id: ++seq } as Request] }))
const shift = () => useDialogs.setState((s) => ({ queue: s.queue.slice(1) }))
export const confirmDialog = (opts: ConfirmOptions) => new Promise<boolean>((done) => push({ kind: 'confirm', opts, done }))
export const alertDialog = (opts: AlertOptions | string) => new Promise<void>((done) => push({ kind: 'alert', opts: typeof opts === 'string' ? { title: 'Something went wrong', message: opts, tone: 'error' } : opts, done }))
export const promptDialog = (opts: PromptOptions) => new Promise<string | null>((done) => push({ kind: 'prompt', opts, done }))
export const choiceDialog = (opts: ChoiceOptions) => new Promise<string | null>((done) => push({ kind: 'choice', opts, done }))
/** Shows an error from a caught exception. */
export const showError = (e: unknown, title = 'Something went wrong') => alertDialog({ title, message: e instanceof Error ? e.message : String(e), tone: 'error' })
export function DialogHost() {
  const req = useDialogs((s) => s.queue[0])
  if (!req) return null
  return <DialogView key={req.id} req={req} />
}
function DialogView({ req }: { req: Request }) {
  const [text, setText] = useState(req.kind === 'prompt' ? req.opts.defaultValue ?? '' : '')
  const box = useRef<HTMLDivElement>(null)
  const cancelValue = req.kind === 'confirm' ? false : req.kind === 'alert' ? undefined : null
  const close = (value: unknown) => { (req.done as (v: unknown) => void)(value); shift() }
  useEffect(() => {
    // Capture phase: Escape closes only this dialog, not the popup behind it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); close(cancelValue) }
      if (e.key === 'Tab') {
        const f = box.current?.querySelectorAll<HTMLElement>('button, input')
        if (!f?.length) return
        const first = f[0], last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    window.addEventListener('keydown', onKey, true)
    const prev = document.activeElement as HTMLElement | null
    return () => { window.removeEventListener('keydown', onKey, true); prev?.focus?.() }
  }, [])
  const o = req.opts
  const danger = req.kind === 'confirm' && !!req.opts.danger
  const tone = req.kind === 'alert' ? req.opts.tone ?? 'error' : danger ? 'error' : 'info'
  const submit = () => (req.kind === 'prompt' ? text.trim() && close(text.trim()) : req.kind === 'confirm' ? close(true) : req.kind === 'alert' ? close(undefined) : undefined)
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && req.kind !== 'alert' && close(cancelValue)}>
      <div ref={box} className={`dialog ${tone}`} role={req.kind === 'alert' ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby="dlg-title" aria-describedby={o.message ? 'dlg-msg' : undefined}>
        <div className="dialog-body">
          <span className="dialog-icon" aria-hidden>{tone === 'error' ? '!' : req.kind === 'prompt' ? '✎' : '?'}</span>
          <div className="dialog-text">
            <h3 id="dlg-title">{o.title}</h3>
            {o.message && <p id="dlg-msg">{o.message}</p>}
            {req.kind === 'prompt' && (
              <form onSubmit={(e) => { e.preventDefault(); submit() }}>
                {req.opts.label && <label className="field-label" htmlFor="dlg-input">{req.opts.label}</label>}
                <input id="dlg-input" autoFocus onFocus={(e) => e.target.select()} value={text} onChange={(e) => setText(e.target.value)} placeholder={req.opts.placeholder} maxLength={req.opts.maxLength ?? 80} />
              </form>
            )}
          </div>
        </div>
        <div className="dialog-actions">
          {req.kind === 'alert' ? (
            <button className="primary" autoFocus onClick={() => close(undefined)}>{req.opts.okLabel ?? 'OK'}</button>
          ) : req.kind === 'choice' ? (
            <>
              <button onClick={() => close(null)}>{req.opts.cancelLabel ?? 'Cancel'}</button>
              {req.opts.choices.map((c, i) => <button key={c.id} autoFocus={i === 0} className={c.danger ? 'danger-solid' : c.primary ? 'primary' : ''} onClick={() => close(c.id)}>{c.label}</button>)}
            </>
          ) : (
            <>
              <button autoFocus={req.kind === 'confirm' && !!danger} onClick={() => close(cancelValue)}>{req.kind === 'confirm' ? req.opts.cancelLabel ?? 'Cancel' : 'Cancel'}</button>
              <button className={danger ? 'danger-solid' : 'primary'} autoFocus={req.kind === 'confirm' && !danger} disabled={req.kind === 'prompt' && !text.trim()} onClick={submit}>{req.opts.confirmLabel ?? (req.kind === 'prompt' ? 'Save' : 'Confirm')}</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
/** True while a dialog is on screen (the editor shortcuts stand down). */
export const dialogOpen = () => useDialogs.getState().queue.length > 0
