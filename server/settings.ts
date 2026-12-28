import fs from 'node:fs'

/** Settings the UI may read and change. Secrets are never sent back to the browser in full. */
export const SETTINGS = {
  OPENAI_API_KEY: { secret: true, def: '' },
  OPENAI_MODEL: { secret: false, def: 'gpt-6.2-sol' },
  OPENAI_IMAGE_MODEL: { secret: false, def: 'gpt-image-2.5-sunburst' },
  TRIPO_PROFILE: { secret: false, def: 'hd31' },
} as const

/**
 * Tripo Studio generation presets. Credits are Tripo's documented reference estimates
 * (base + 2K texture + PBR), not a guaranteed charge.
 */
export const TRIPO_PROFILES = {
  hd31: { label: 'HD v3.1 · 30k faces · PBR (about 30 credits)', family: 'hd', model_version: 'v3.1-20260211', face_limit: 30000, pbr: true },
  hd35: { label: 'HD v3.5 · 50k faces · PBR (about 45 credits)', family: 'hd', model_version: 'v3.5-20261108', face_limit: 50000, pbr: true },
  hd25: { label: 'HD v2.5 · 30k faces (about 25 credits; exportable on the Basic plan)', family: 'hd', model_version: 'v2.5-20250123', face_limit: 30000, pbr: false },
  p1: { label: 'Smart Mesh P1 · 5k faces, clean low-poly (about 45 credits)', family: 'smart_mesh', model_version: 'Nexus-v1.0-20260214', face_limit: 5000, pbr: false },
} as const
export type TripoProfile = keyof typeof TRIPO_PROFILES
export type SettingKey = keyof typeof SETTINGS

export const getSetting = (k: SettingKey) => process.env[k] || SETTINGS[k].def

const mask = (v: string) => (v ? `••••${v.slice(-4)}` : '')

export function publicSettings() {
  const out: Record<string, { set: boolean; preview?: string; value?: string }> = {}
  for (const k of Object.keys(SETTINGS) as SettingKey[]) {
    const v = process.env[k] || ''
    out[k] = SETTINGS[k].secret ? { set: !!v, preview: mask(v) } : { set: !!v, value: getSetting(k) }
  }
  return { ...out, tripoProfiles: Object.fromEntries(Object.entries(TRIPO_PROFILES).map(([id, p]) => [id, p.label])) }
}

// Values are written unquoted to .env, so allow only characters that are safe there.
const SECRET_RE = /^[\x21-\x7e]{1,500}$/
const MODEL_RE = /^[\w.:\-]{1,100}$/

/** Returns an error message, or null if the value is acceptable. */
export function validate(k: SettingKey, v: string): string | null {
  if (k === 'TRIPO_PROFILE') return v in TRIPO_PROFILES ? null : 'Unknown Tripo profile'
  if (SETTINGS[k].secret) return SECRET_RE.test(v) && !/["'#\\]/.test(v) ? null : `${k} contains invalid characters`
  return MODEL_RE.test(v) ? null : `${k} must be a model name like gpt-6.2-sol`
}

/**
 * Updates process.env and the .env file. `null` removes a key.
 * Other lines in .env (comments, PORT, unknown keys) are kept as they are.
 */
export function writeSettings(envPath: string, patch: Partial<Record<SettingKey, string | null>>) {
  const lines = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8').split(/\r?\n/) : []
  for (const [k, v] of Object.entries(patch) as [SettingKey, string | null][]) {
    const idx = lines.findIndex((l) => new RegExp(`^\\s*${k}\\s*=`).test(l))
    if (v === null) {
      if (idx >= 0) lines.splice(idx, 1)
      delete process.env[k]
    } else {
      const line = `${k}=${v}`
      if (idx >= 0) lines[idx] = line
      else lines.push(line)
      process.env[k] = v
    }
  }
  const text = lines.join('\n').replace(/\n*$/, '\n')
  fs.writeFileSync(envPath, text, { mode: 0o600 })
  fs.chmodSync(envPath, 0o600)
}

export async function testOpenAI(key: string, models: string[]) {
  const results: string[] = []
  for (const m of models) {
    const r = await fetch(`https://api.openai.com/v1/models/${encodeURIComponent(m)}`, {
      headers: { Authorization: `Bearer ${key}` },
    })
    if (r.status === 401) return { ok: false, message: 'Invalid OpenAI API key.' }
    if (r.status === 404) return { ok: false, message: `Model "${m}" is not available for this key.` }
    if (!r.ok) {
      const b: any = await r.json().catch(() => ({}))
      return { ok: false, message: `OpenAI: ${b?.error?.message || `HTTP ${r.status}`}` }
    }
    results.push(m)
  }
  return { ok: true, message: `Connected. Models available: ${results.join(', ')}.` }
}

