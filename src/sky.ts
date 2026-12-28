/**
 * Sun and sky: the sun's position from place, date and time, and an HDR sky (equirectangular)
 * whose brightness matches the editor's light units. The path tracer gets the sky with the sun
 * disk in it (soft, physically placed shadows); the editor gets the sky without the disk plus a
 * directional light in the sun's direction.
 */
import * as THREE from 'three'
import { DEFAULT_SUN, type LightingSettings, type SunSettings } from '../shared/schema'

const D2R = Math.PI / 180

/** Sun bearing (degrees clockwise from true north) and elevation above the horizon (degrees). */
export function solarPosition(latitude: number, month: number, hour: number) {
  const day = Math.round((month - 0.5) * 30.42)
  const decl = 23.44 * Math.sin(((360 / 365) * (284 + day)) * D2R)
  const H = (hour - 12) * 15 * D2R
  const phi = latitude * D2R, d = decl * D2R
  const sinEl = Math.sin(phi) * Math.sin(d) + Math.cos(phi) * Math.cos(d) * Math.cos(H)
  const el = Math.asin(Math.max(-1, Math.min(1, sinEl)))
  const az = (Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(d) * Math.cos(phi)) / D2R + 180 + 360) % 360
  return { azimuth: az, elevation: el / D2R }
}

/** The sun settings in effect (defaults filled in, time from the day/dusk/night preset if never set). */
export function sunOf(l?: LightingSettings): SunSettings {
  const preset = l?.daylight === 'dusk' ? 17.6 : l?.daylight === 'night' ? 20.5 : DEFAULT_SUN.time
  return { ...DEFAULT_SUN, time: preset, ...(l?.sun ?? {}) }
}

/** Unit vector toward the sun in scene space (plan "up" = -z; `north` turns true north clockwise from it). */
export function sunDirection(s: SunSettings) {
  const { azimuth, elevation } = solarPosition(s.latitude, s.month, s.time)
  const a = (s.north + azimuth) * D2R, e = elevation * D2R
  return { dir: new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)), azimuth, elevation }
}

/** Which daylight preset a sun elevation reads as (keeps the older day/dusk/night logic coherent). */
export const daylightFor = (elevation: number): LightingSettings['daylight'] => (elevation > 12 ? 'day' : elevation > -5 ? 'dusk' : 'night')

/** Colors and strengths of sun and sky for a sun elevation and cloud cover (editor light units). */
export function skyModel(s: SunSettings) {
  const { elevation } = solarPosition(s.latitude, s.month, s.time)
  const e = elevation
  const day = THREE.MathUtils.smoothstep(e, -6, 8) // 0 at night, 1 in daylight
  const low = 1 - THREE.MathUtils.smoothstep(e, 2, 30) // warm, low sun
  const c = s.clouds
  // Sun: whiter high up, orange near the horizon; dimmer through haze and clouds.
  const sunColor = new THREE.Color().setRGB(1, 0.96 - 0.38 * low, 0.9 - 0.62 * low)
  const sunE = 2.6 * THREE.MathUtils.smoothstep(e, -1, 10) * Math.pow(Math.max(0, Math.sin(Math.max(e, 0.5) * D2R)), 0.25) * Math.pow(1 - c, 1.6) * s.strength
  // Sky: blue zenith, pale horizon; clouds turn it grey and flatten the gradient.
  const zenith = new THREE.Color().setRGB(0.2, 0.38, 0.85).lerp(new THREE.Color(0.75, 0.78, 0.82), c).multiplyScalar(0.9 * day + 0.012)
  const horizon = new THREE.Color().setRGB(0.95, 0.92, 0.88).lerp(new THREE.Color(1.1, 0.62, 0.38), low * (1 - c) * day).lerp(new THREE.Color(0.9, 0.9, 0.92), c).multiplyScalar(1.05 * day + 0.02)
  const ground = new THREE.Color().setRGB(0.32, 0.3, 0.27).multiplyScalar(0.55 * day + 0.01)
  const night = new THREE.Color(0.012, 0.016, 0.03)
  if (day < 1) { zenith.lerp(night, 1 - day); horizon.lerp(night.clone().multiplyScalar(1.6), 1 - day) }
  const skyScale = s.strength * (0.75 + 0.35 * c)
  return { elevation: e, day, sunColor, sunE, zenith: zenith.multiplyScalar(skyScale), horizon: horizon.multiplyScalar(skyScale), ground: ground.multiplyScalar(skyScale) }
}

/**
 * HDR sky as an equirectangular float texture. With `withSun`, the sun disk is in it with the
 * right total power, so the path tracer's environment sampling casts sun shadows by itself.
 */
export function makeSkyTexture(s: SunSettings, withSun: boolean, W = 1024, H = 512) {
  const m = skyModel(s)
  const { dir: sun } = sunDirection(s)
  const data = new Float32Array(W * H * 4)
  // Sun disk a bit larger than real (0.27°) so it spans several texels; same total power.
  const R = Math.max(0.6, 540 / W) * D2R
  const omega = Math.PI * R * R
  const L = m.sunE / omega
  const cosR = Math.cos(R)
  const halo = m.sunColor.clone().multiplyScalar(m.day * (1 - s.clouds * 0.7))
  const d = new THREE.Vector3()
  const c = new THREE.Color()
  for (let y = 0; y < H; y++) {
    const lat = ((y + 0.5) / H - 0.5) * Math.PI
    const cl = Math.cos(lat), sl = Math.sin(lat)
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W - 0.5) * 2 * Math.PI
      d.set(cl * Math.cos(lon), sl, cl * Math.sin(lon))
      const up = d.y
      if (up >= 0) {
        // Brighter toward the horizon (more air), flattened by clouds.
        const t = Math.pow(1 - up, 3 - 1.8 * s.clouds)
        c.copy(m.zenith).lerp(m.horizon, t)
      } else {
        c.copy(m.ground).lerp(m.horizon, Math.pow(1 + up, 18) * 0.6)
      }
      const cosG = d.dot(sun)
      if (cosG > 0) {
        // Glow around the sun (forward scattering), stronger near the horizon and with haze.
        const g = Math.pow(cosG, 10) * 0.35 + Math.pow(cosG, 120) * 1.4
        c.r += halo.r * g; c.g += halo.g * g; c.b += halo.b * g
      }
      if (withSun && cosG > cosR && m.sunE > 0) { c.r += m.sunColor.r * L; c.g += m.sunColor.g * L; c.b += m.sunColor.b * L }
      const i = (y * W + x) * 4
      data[i] = c.r; data[i + 1] = c.g; data[i + 2] = c.b; data[i + 3] = 1
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.colorSpace = THREE.LinearSRGBColorSpace
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

/** "10:30", for labels. */
export const clock = (h: number) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`.replace(/:60$/, ':59')
export const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
export const bearingName = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]
