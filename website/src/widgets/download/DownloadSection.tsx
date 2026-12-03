import { useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import type { BlockShape, BlockState } from '@contract/moduleHost'
import { BlockAvatar } from '@renderer/shared/ui/BlockAvatar'
import { useTurnToCursor } from '@renderer/shared/hooks/useTurnToCursor'
import { ASSETS, DOWNLOADS } from '../../shared/data/release'
import { GUTTER, STEP } from '../../shared/ui/page'
import { World } from '../../shared/ui/World'

type Asset = keyof typeof ASSETS

/** Every link here is a real file; the click listener reads which one from `data-asset`. */
function downloadProps(asset: Asset) {
  return { href: DOWNLOADS[asset], 'data-cta': 'download', 'data-asset': ASSETS[asset] }
}

interface Resident {
  shape: BlockShape | 'talyx'
  hue: number
  size: number
  /** Where it stands in the field, in percent of the field's width and height. */
  x: number
  y: number
}

// A roster scattered over the field, Talyx in the middle. Hues index the app's block hues.
const RESIDENTS: Resident[] = [
  { shape: 'talyx', hue: 0, size: 112, x: 50, y: 70 },
  { shape: 'cube', hue: 7, size: 64, x: 8, y: 84 },
  { shape: 'tall', hue: 1, size: 72, x: 19, y: 78 },
  { shape: 'slab', hue: 4, size: 56, x: 30, y: 88 },
  { shape: 'stair', hue: 9, size: 64, x: 38, y: 76 },
  { shape: 'twin', hue: 11, size: 60, x: 62, y: 86 },
  { shape: 'tower', hue: 2, size: 72, x: 70, y: 74 },
  { shape: 'cube', hue: 5, size: 56, x: 80, y: 86 },
  { shape: 'tall', hue: 8, size: 60, x: 90, y: 78 },
  { shape: 'slab', hue: 0, size: 52, x: 96, y: 90 },
  { shape: 'twin', hue: 6, size: 48, x: 3, y: 92 }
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

/** The close: a field of bots that watch the cursor, then the file for your computer. */
export function DownloadSection() {
  return (
    <section
      id="download"
      className="relative isolate flex min-h-[100svh] flex-col overflow-hidden text-white"
    >
      <World time="sunset" className="[&_.world-bots]:hidden" />
      <div className="absolute inset-0 -z-10 bg-black/20" />

      <div className={`${GUTTER} pt-28 text-center md:pt-36`}>
        <h2
          data-reveal
          className="leading-[0.95] font-semibold tracking-[-0.045em]"
          style={STEP.display}
        >
          Meet your first bot.
        </h2>
        <p data-reveal className="mx-auto mt-5 max-w-[40ch] opacity-85" style={STEP.lead}>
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

      <div aria-hidden className="relative mt-10 min-h-[340px] flex-1">
        {RESIDENTS.map((resident) => (
          <FieldBot key={`${resident.x}-${resident.y}`} {...resident} />
        ))}
      </div>
    </section>
  )
}

function FieldBot({ shape, hue, size, x, y }: Resident) {
  const [anchor, yaw] = useTurnToCursor(true)
  const [state, setState] = useState<BlockState>('idle')
  const body = useRef<HTMLSpanElement>(null)

  function poke() {
    setState((current) => NEXT_STATE[current])
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      body.current?.animate(HOP, { duration: HOP_MS, easing: 'ease-out' })
  }

  return (
    <span
      ref={anchor}
      onClick={poke}
      className="absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer max-sm:scale-[0.55]"
      style={{ left: `${x}%`, top: `${y}%` }}
    >
      <span className="bob block" style={{ animationDelay: `${(x * 37) % 2000}ms` }}>
        <span ref={body} className="block drop-shadow-[0_12px_18px_rgba(0,0,0,0.35)]">
          <BlockAvatar shape={shape} hue={hue} size={size} state={state} yaw={yaw} animated />
        </span>
      </span>
    </span>
  )
}
