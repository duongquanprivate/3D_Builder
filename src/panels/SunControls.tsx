import { useRef } from 'react'
import { useStore } from '../store'
import { bearingName, clock, daylightFor, solarPosition, sunOf } from '../sky'
import { DEFAULT_LIGHTING, type SunSettings } from '../../shared/schema'
import { Help } from './ui'

const PLACES = [
  { label: 'TP. Hồ Chí Minh', lat: 10.8 },
  { label: 'Đà Nẵng', lat: 16.1 },
  { label: 'Hà Nội', lat: 21.0 },
  { label: 'Singapore', lat: 1.3 },
  { label: 'Sydney', lat: -33.9 },
  { label: 'Paris', lat: 48.9 },
]
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Changes the sun; keeps the day/dusk/night preset in step with the sun's height. */
export function setSun(patch: Partial<SunSettings>, key = 'sun') {
  const st = useStore.getState()
  st.updateScene((s) => {
    const l = s.lighting ?? DEFAULT_LIGHTING
    const sun = { ...sunOf(l), ...patch }
    const { elevation } = solarPosition(sun.latitude, sun.month, sun.time)
    return { ...s, lighting: { ...l, sun, daylight: daylightFor(elevation) } }
  }, `${key}:${Object.keys(patch).join(',')}`)
}

/** Compass: drag to turn the plan relative to true north; shows where the sun comes from. */
function NorthDial({ sun }: { sun: SunSettings }) {
  const ref = useRef<SVGSVGElement>(null)
  const { azimuth, elevation } = solarPosition(sun.latitude, sun.month, sun.time)
  const drag = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    const a = Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180 / Math.PI
    // The arrow shows where north is on the plan: plan-up rotated by -north.
    setSun({ north: Math.round(((-a % 360) + 360) % 360 / 5) * 5 }, 'sun-north')
  }
  const toXY = (deg: number, rad: number) => [50 + Math.sin(deg * Math.PI / 180) * rad, 50 - Math.cos(deg * Math.PI / 180) * rad]
  const [nx, ny] = toXY(-sun.north, 36)
  // Sun on the plan: bearing relative to plan-up, closer to the center when high.
  const sunRad = elevation > 0 ? 38 * (1 - elevation / 90) : 44
  // A bearing B shows at (B - north) clockwise from the plan's up.
  const planSun = toXY(azimuth - sun.north, sunRad)
  return (
    <svg ref={ref} viewBox="0 0 100 100" className="north-dial" onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); drag(e) }} onPointerMove={(e) => { if (e.buttons) drag(e) }} aria-label="Plan orientation" role="slider" aria-valuenow={sun.north}>
      <circle cx="50" cy="50" r="46" className="nd-ring" />
      <rect x="35" y="35" width="30" height="30" rx="2" className="nd-plan" />
      <text x="50" y="53" className="nd-plan-label">plan</text>
      <line x1="50" y1="50" x2={nx} y2={ny} className="nd-north" />
      <text x={toXY(-sun.north, 44)[0]} y={toXY(-sun.north, 44)[1] + 3} className="nd-n">N</text>
      {elevation > -3 && <circle cx={planSun[0]} cy={planSun[1]} r="5" className="nd-sun" />}
    </svg>
  )
}

/** Sun & sky controls: time, date, place, orientation, clouds. `compact` for the render panel. */
export function SunControls({ compact }: { compact?: boolean }) {
  const lighting = useStore((s) => s.scene.lighting)
  const sun = sunOf(lighting)
  const { azimuth, elevation } = solarPosition(sun.latitude, sun.month, sun.time)
  const place = PLACES.find((p) => Math.abs(p.lat - sun.latitude) < 0.05)
  const status = elevation > 0 ? `${Math.round(elevation)}° high from the ${bearingName(azimuth)}` : elevation > -6 ? 'Twilight' : 'Night'
  return (
    <div className={`sun-controls ${compact ? 'compact' : ''}`}>
      <div className="sun-time">
        <div className="sun-time-head">
          <span className="sun-clock">{clock(sun.time)}</span>
          <span className="muted small">{status}</span>
          <Help text="Moves the sun across the sky for the place and month below. The editor shows its direction and shadows; the photoreal render also uses its color and the sky. Rooms facing the sun get direct light through the windows." />
        </div>
        <input className="pp-range sun-range" type="range" min={5} max={20.5} step={0.25} value={Math.min(20.5, Math.max(5, sun.time))} onChange={(e) => setSun({ time: Number(e.target.value) })} aria-label="Time of day" />
        <div className="sun-marks"><span>Sunrise</span><span>Noon</span><span>Sunset</span></div>
      </div>
      {!compact && (
        <div className="sun-grid">
          <NorthDial sun={sun} />
          <div className="sun-fields">
            <label className="pp-row"><span className="pp-label">Place</span>
              <select className="pp-field pp-select" value={place ? String(place.lat) : 'custom'} onChange={(e) => e.target.value !== 'custom' && setSun({ latitude: Number(e.target.value) })} aria-label="Place">
                {PLACES.map((p) => <option key={p.label} value={String(p.lat)}>{p.label}</option>)}
                {!place && <option value="custom">Latitude {sun.latitude}°</option>}
              </select>
            </label>
            <label className="pp-row"><span className="pp-label">Month</span>
              <select className="pp-field pp-select" value={sun.month} onChange={(e) => setSun({ month: Number(e.target.value) })} aria-label="Month">
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </label>
            <label className="pp-row"><span className="pp-label">North</span>
              <span className="pp-pair">
                <input className="pp-field pp-numbox" type="number" step={5} value={sun.north} onChange={(e) => setSun({ north: Number(e.target.value) })} aria-label="Plan up is this many degrees from north" />
                <span className="muted small">° · up = {bearingName(sun.north)}</span>
              </span>
            </label>
          </div>
        </div>
      )}
      {!compact && (
        <>
          <label className="pp-row"><span className="pp-label">Clouds</span>
            <span className="pp-pair"><input className="pp-range" type="range" min={0} max={1} step={0.05} value={sun.clouds} onChange={(e) => setSun({ clouds: Number(e.target.value) })} aria-label="Cloud cover" /><span className="muted small tabular">{Math.round(sun.clouds * 100)}%</span></span>
          </label>
          <label className="pp-row"><span className="pp-label">Strength</span>
            <span className="pp-pair"><input className="pp-range" type="range" min={0.2} max={3} step={0.05} value={sun.strength} onChange={(e) => setSun({ strength: Number(e.target.value) })} aria-label="Daylight strength" /><span className="muted small tabular">×{sun.strength.toFixed(2)}</span></span>
          </label>
        </>
      )}
    </div>
  )
}
