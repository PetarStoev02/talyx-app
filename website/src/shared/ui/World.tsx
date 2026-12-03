import { HORIZON, WORLD_HEIGHT, WORLD_WIDTH } from '../lib/voxelWorld'

// The site's backdrop: the voxel island (public/world.svg, drawn by scripts/drawWorld.ts) under a
// sky that follows the theme, day in light and night in dark. Children are SVG in the world's own
// coordinates, laid over the island with the same crop, so they can stand on its tiles.

const VIEW_BOX = `0 0 ${WORLD_WIDTH} ${WORLD_HEIGHT}`
/** Both layers crop the same way, so a child's world point lands on the island's pixel. */
const CROP = 'xMidYMid slice'

let seed = 7
const random = (): number => (seed = (seed * 9301 + 49297) % 233280) / 233280
const STARS = Array.from({ length: 60 }, () => ({
  x: Math.round(random() * WORLD_WIDTH),
  y: Math.round(random() * (HORIZON - 30)),
  r: random() > 0.85 ? 4 : 2
}))

/** Fills its `relative isolate` parent behind everything else in it. */
export function World({
  night = false,
  className = '',
  children
}: {
  /** Night whatever the theme, for the closing scene. */
  night?: boolean
  className?: string
  children?: React.ReactNode
}) {
  return (
    <div
      data-night={night || undefined}
      className={`world absolute inset-0 -z-10 overflow-hidden bg-[var(--world-sky)] ${className}`}
    >
      <svg
        aria-hidden="true"
        viewBox={VIEW_BOX}
        preserveAspectRatio={CROP}
        className="absolute inset-0 size-full"
      >
        <g fill="#ffffff" style={{ opacity: 'var(--world-stars)' }}>
          {STARS.map(({ x, y, r }) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r={r} />
          ))}
        </g>
      </svg>
      <img
        src="/world.svg"
        alt=""
        width={WORLD_WIDTH}
        height={WORLD_HEIGHT}
        loading="lazy"
        className="absolute inset-0 size-full object-cover"
      />
      {children && (
        <svg
          viewBox={VIEW_BOX}
          preserveAspectRatio={CROP}
          className="pointer-events-none absolute inset-0 size-full"
        >
          {children}
        </svg>
      )}
    </div>
  )
}
