import type { BlockShape } from '@contract/moduleHost'
import { BlockAvatar } from '@renderer/shared/ui/BlockAvatar'

// The site's backdrop: hills, a lake and a shore seen side on, in flat colours, with the app's
// own block bots on the shore. Colours come from styles.css (`.world`): day in the light theme,
// night in the dark one, and a fixed sunset for the closing scene.

const WIDTH = 2400
const HEIGHT = 1350
const HORIZON = 800
const WATER_TOP = 930
const SHORE_TOP = 1090

export type WorldTime = 'auto' | 'sunset'

interface Shore {
  x: number
  shape: BlockShape | 'talyx'
  hue: number
  size: number
}

// Hues index the app's block hues (blockGeometry.ts), as a bot's look does.
const SHORE_BOTS: Shore[] = [
  { x: 180, shape: 'cube', hue: 8, size: 120 },
  { x: 470, shape: 'tall', hue: 0, size: 140 },
  { x: 760, shape: 'slab', hue: 5, size: 110 },
  { x: 1140, shape: 'talyx', hue: 0, size: 170 },
  { x: 1560, shape: 'tower', hue: 1, size: 150 },
  { x: 1840, shape: 'twin', hue: 10, size: 120 },
  { x: 2150, shape: 'stair', hue: 7, size: 120 }
]

/** A smooth outline through evenly spaced heights, closed down to `bottom`. */
function ridge(height: (x: number) => number, bottom: number): string {
  const step = 120
  const points: Array<[number, number]> = []
  for (let x = -step; x <= WIDTH + step; x += step) points.push([x, height(x)])
  let path = `M${points[0]![0]},${bottom} L${points[0]![0]},${points[0]![1]}`
  for (let i = 1; i < points.length; i += 1) {
    const [px, py] = points[i - 1]!
    const [x, y] = points[i]!
    path += ` Q${px},${py} ${(px + x) / 2},${(py + y) / 2}`
  }
  const last = points[points.length - 1]!
  return `${path} L${last[0]},${last[1]} L${last[0]},${bottom} Z`
}

const FAR_HILLS = ridge(
  (x) => HORIZON - 150 + Math.sin(x / 260) * 90 + Math.sin(x / 120 + 1) * 35,
  WATER_TOP
)
const NEAR_HILLS = ridge((x) => HORIZON + 10 + Math.sin(x / 190 + 2) * 60, WATER_TOP)
const SHORE = ridge((x) => SHORE_TOP + Math.sin(x / 300) * 18 + Math.sin(x / 90) * 6, HEIGHT)
const SHORE_EDGE = ridge((x) => SHORE_TOP + 60 + Math.sin(x / 300) * 18, HEIGHT)

let seed = 7
const random = (): number => (seed = (seed * 9301 + 49297) % 233280) / 233280
const STARS = Array.from({ length: 80 }, () => ({
  x: Math.round(random() * WIDTH),
  y: Math.round(random() * (HORIZON - 260)),
  r: random() > 0.85 ? 4 : 2
}))
const RIPPLES = Array.from({ length: 28 }, () => ({
  x: Math.round(random() * WIDTH),
  y: Math.round(WATER_TOP + 30 + random() * (SHORE_TOP - WATER_TOP - 60)),
  w: Math.round(40 + random() * 90)
}))
const CLOUDS = [
  { x: 260, y: 230, s: 1.2 },
  { x: 900, y: 140, s: 0.8 },
  { x: 1380, y: 330, s: 1 }
]

/** Fills its `relative isolate` parent behind everything else in it. */
export function World({ time = 'auto', className = '' }: { time?: WorldTime; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="xMidYMax slice"
      data-time={time}
      className={`world absolute inset-0 -z-10 size-full ${className}`}
    >
      <rect width={WIDTH} height={HEIGHT} fill="var(--world-sky)" />
      <g fill="var(--world-star)" opacity="var(--world-stars)">
        {STARS.map(({ x, y, r }) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={r} />
        ))}
      </g>
      <Light />
      <g fill="var(--world-cloud)">
        {CLOUDS.map(({ x, y, s }) => (
          <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
            <rect x={-150} y={0} width={300} height={56} rx={28} />
            <circle cx={-40} cy={4} r={52} />
            <circle cx={50} cy={10} r={40} />
          </g>
        ))}
      </g>
      <path d={FAR_HILLS} fill="var(--world-far)" />
      <path d={NEAR_HILLS} fill="var(--world-near)" />
      <rect y={WATER_TOP} width={WIDTH} height={HEIGHT - WATER_TOP} fill="var(--world-water)" />
      <g fill="var(--world-ripple)">
        {RIPPLES.map(({ x, y, w }) => (
          <rect key={`${x}-${y}`} x={x} y={y} width={w} height={6} rx={3} />
        ))}
      </g>
      <path d={SHORE} fill="var(--world-grass)" />
      <path d={SHORE_EDGE} fill="var(--world-ground)" />
      <g className="world-bots">
        {SHORE_BOTS.map(({ x, shape, hue, size }) => (
          <g key={x} transform={`translate(${x - size / 2} ${SHORE_TOP + 18 - size * 0.9})`}>
            <BlockAvatar shape={shape} hue={hue} size={size} />
          </g>
        ))}
      </g>
    </svg>
  )
}

/** The sun with two flat halos, or at night a moon with a bite taken out in the sky's colour. */
function Light() {
  return (
    <g transform="translate(1960 250)">
      <circle r={190} fill="var(--world-light)" opacity="0.12" />
      <circle r={140} fill="var(--world-light)" opacity="0.18" />
      <circle r={95} fill="var(--world-light)" />
      <circle cx={55} cy={-35} r={85} fill="var(--world-sky)" opacity="var(--world-moon)" />
    </g>
  )
}
