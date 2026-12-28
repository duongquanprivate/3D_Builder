/**
 * Keeps the filled part of every <input type="range"> in sync.
 * The CSS reads --from and --to (percent). Sliders that cross zero (min < 0 < max) fill from zero.
 * Covers user input, and values React sets in code (the value setter is wrapped).
 */
function sync(el: HTMLInputElement) {
  if (el.type !== 'range') return
  const min = Number(el.min || 0)
  const max = Number(el.max || 100)
  const span = max - min || 1
  const pct = (v: number) => Math.min(100, Math.max(0, ((v - min) / span) * 100))
  const now = pct(Number(el.value))
  const from = min < 0 && max > 0 ? pct(0) : 0
  el.style.setProperty('--from', `${Math.min(from, now)}%`)
  el.style.setProperty('--to', `${Math.max(from, now)}%`)
}

export function startSliders() {
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  if (desc?.set && desc.get) {
    const { get, set } = desc
    Object.defineProperty(HTMLInputElement.prototype, 'value', {
      ...desc,
      get() { return get.call(this) },
      set(v: string) { set.call(this, v); sync(this) },
    })
  }
  const all = (root: ParentNode) => root.querySelectorAll<HTMLInputElement>('input[type=range]').forEach(sync)
  document.addEventListener('input', (e) => { if (e.target instanceof HTMLInputElement) sync(e.target) }, true)
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes' && m.target instanceof HTMLInputElement) sync(m.target)
      m.addedNodes.forEach((n) => { if (n instanceof HTMLInputElement) sync(n); else if (n instanceof Element) all(n) })
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['min', 'max', 'value'] })
  all(document)
}
