/** Appearance setting: follow the system or force light or dark. Stored in localStorage, applied as data-theme on <html>. */
export type ThemeMode = 'system' | 'light' | 'dark'
export const THEME_MODES: ThemeMode[] = ['system', 'light', 'dark']
const KEY = 'builder3d.theme'
const media = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()
export function getThemeMode(): ThemeMode {
  try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'system' } catch { return 'system' }
}
export function resolveTheme(mode: ThemeMode = getThemeMode()): 'light' | 'dark' {
  return mode === 'system' ? (media.matches ? 'dark' : 'light') : mode
}
export function applyTheme() {
  document.documentElement.dataset.theme = resolveTheme()
  listeners.forEach((l) => l())
}
export function setThemeMode(mode: ThemeMode) {
  try { if (mode === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, mode) } catch { /* private mode: applies for this session only */ }
  document.documentElement.dataset.theme = resolveTheme(mode)
  listeners.forEach((l) => l())
}
/** Apply on start and follow system changes while the mode is "system". */
export function startTheme() {
  applyTheme()
  media.addEventListener('change', () => { if (getThemeMode() === 'system') applyTheme() })
}
export function subscribeTheme(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } }
