import { VIEW_HEIGHT, VIEW_WIDTH, type SceneName } from '../lib/voxelWorld'

/**
 * A voxel world seen from above (public/worlds/<scene>.svg, drawn by scripts/drawWorld.ts),
 * filling its `relative isolate` parent behind everything else in it. Each place on the site
 * picks its own scene.
 */
export function World({ scene, className = '' }: { scene: SceneName; className?: string }) {
  return (
    <img
      src={`/worlds/${scene}.svg`}
      alt=""
      width={VIEW_WIDTH}
      height={VIEW_HEIGHT}
      loading="lazy"
      className={`world absolute inset-0 -z-10 size-full object-cover ${className}`}
    />
  )
}
