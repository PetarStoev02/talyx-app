import { useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import type { BlockShape, BlockState } from '@contract/moduleHost'
import { BlockAvatar } from '@renderer/shared/ui/BlockAvatar'
import { useTurnToCursor } from '@renderer/shared/hooks/useTurnToCursor'
import { ASSETS, DOWNLOADS } from '../../shared/data/release'
import { GUTTER, STEP } from '../../shared/ui/page'
import { World } from '../../shared/ui/World'
import { stepsFrom, tileTop } from '../../shared/lib/voxelWorld'

type Asset = keyof typeof ASSETS

/** Every link here is a real file; the click listener reads which one from `data-asset`. */
function downloadProps(asset: Asset) {
  return { href: DOWNLOADS[asset], 'data-cta': 'download', 'data-asset': ASSETS[asset] }
}

interface Resident {
  shape: BlockShape | 'talyx'
  hue: number
  /** In world units (the island is 2400 wide). */
  size: number
  /** The island tile it starts on. */
  tile: [number, number]
}

// A roster on the island, Talyx on the hill in the middle. Hues index the app's block hues.
const RESIDENTS: Resident[] = [
  { shape: 'talyx', hue: 0, size: 150, tile: [16, 16] },
  { shape: 'cube', hue: 7, size: 96, tile: [8, 14] },
  { shape: 'tall', hue: 1, size: 104, tile: [12, 8] },
  { shape: 'slab', hue: 4, size: 90, tile: [10, 20] },
  { shape: 'stair', hue: 9, size: 96, tile: [14, 24] },
  { shape: 'twin', hue: 11, size: 92, tile: [20, 12] },
  { shape: 'tower', hue: 2, size: 104, tile: [24, 8] },
  { shape: 'cube', hue: 5, size: 90, tile: [24, 18] },
  { shape: 'tall', hue: 8, size: 92, tile: [28, 14] },
  { shape: 'slab', hue: 0, size: 86, tile: [30, 8] },
  { shape: 'twin', hue: 6, size: 84, tile: [12, 26] }
]

/** What a bot does on each click: it starts working, then asks for you, then rests. */
const NEXT_STATE: Record<BlockState, BlockState> = {
  idle: 'working',
  working: 'waiting',
  waiting: 'idle',
  offline: 'idle'
}

const HOP: Keyframe[] = [
  { transform: 'translateY(0)' },
  { transform: 'translateY(-28%)' },
  { transform: 'translateY(0)' }
]
const HOP_MS = 420
/** How long a step to the next tile takes; the hop plays over it. */
const WALK_MS = 420

/** The close: a field of bots that watch the cursor, then the file for your computer. */
export function DownloadSection() {
  return (
    <section
      id="download"
      className="relative isolate flex min-h-[100svh] flex-col overflow-hidden text-white"
    >
      <World night>
        {RESIDENTS.map((resident) => (
          <FieldBot key={resident.tile.join()} {...resident} />
        ))}
      </World>

      <div className={`${GUTTER} pt-28 text-center md:pt-36`}>
        <h2
          data-reveal
          className="leading-[0.95] font-semibold tracking-[-0.045em] [text-shadow:0_2px_16px_rgba(0,0,0,0.45)]"
          style={STEP.display}
        >
          Meet your first bot.
        </h2>
        <p
          data-reveal
          className="mx-auto mt-5 max-w-[40ch] [text-shadow:0_1px_10px_rgba(0,0,0,0.6)]"
          style={STEP.lead}
        >
          Free on your own computer. No account and no card.
        </p>
        <div data-reveal className="mt-9 flex flex-wrap justify-center gap-3">
          <a
            {...downloadProps('appleSilicon')}
            className="inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-6 text-[17px] font-semibold text-black transition-transform duration-200 hover:-translate-y-0.5"
          >
            Download for Apple Silicon
            <ArrowRight className="size-4" />
          </a>
          <a
            {...downloadProps('appImage')}
            className="inline-flex min-h-12 items-center gap-2 rounded-full bg-white/15 px-6 text-[17px] font-semibold backdrop-blur transition-transform duration-200 hover:-translate-y-0.5"
          >
            Linux AppImage
          </a>
        </div>
      </div>
    </section>
  )
}

/**
 * A bot standing on its tile. It turns toward the cursor; a click wakes it through its states and
 * walks it one tile, onto land it can climb.
 */
function FieldBot({ shape, hue, size, tile }: Resident) {
  const [anchor, yaw] = useTurnToCursor(true)
  const [state, setState] = useState<BlockState>('idle')
  const [[i, j], setTile] = useState(tile)
  const body = useRef<HTMLSpanElement>(null)
  const [x, y] = tileTop(i, j)

  function poke() {
    setState((current) => NEXT_STATE[current])
    const steps = stepsFrom(i, j)
    const next = steps[Math.floor(Math.random() * steps.length)]
    if (next) setTile(next)
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      body.current?.animate(HOP, { duration: HOP_MS, easing: 'ease-out' })
  }

  return (
    <g
      style={{
        transform: `translate(${x - size / 2}px, ${y - size * 0.86}px)`,
        transition: `transform ${WALK_MS}ms ease-out`
      }}
    >
      <foreignObject width={size} height={size} className="overflow-visible">
        <span
          ref={anchor}
          onClick={poke}
          className="pointer-events-auto block cursor-pointer"
          aria-hidden
        >
          <span className="bob block" style={{ animationDelay: `${(i * 137 + j * 71) % 2000}ms` }}>
            <span ref={body} className="block drop-shadow-[0_10px_14px_rgba(0,0,0,0.35)]">
              <BlockAvatar shape={shape} hue={hue} size={size} state={state} yaw={yaw} animated />
            </span>
          </span>
        </span>
      </foreignObject>
    </g>
  )
}
