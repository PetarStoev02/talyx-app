import { VIEW_HEIGHT, VIEW_WIDTH, type SceneName } from '../lib/voxelWorld'

/**
 * A voxel world seen from above (public/worlds/<scene>.svg, drawn by scripts/drawWorld.ts),
 * filling its `relative isolate` parent behind everything else in it. Each place on the site
 * picks its own scene, and the dark theme shows it at night.
 */
export function World({ scene, className = '' }: { scene: SceneName; className?: string }) {
  // Both stay in the page and the theme hides one; a hidden lazy image is never fetched.
  return (
    <>
      {(['day', 'night'] as const).map((time) => (
        <img
          key={time}
          src={`/worlds/${scene}${time === 'night' ? '-night' : ''}.svg`}
          alt=""
          width={VIEW_WIDTH}
          height={VIEW_HEIGHT}
          loading="lazy"
          className={`world-${time} absolute inset-0 -z-10 size-full object-cover ${className}`}
        />
      ))}
    </>
  )
}
