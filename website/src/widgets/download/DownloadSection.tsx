import { ArrowRight } from 'lucide-react'
import { ASSETS, DOWNLOADS } from '../../shared/data/release'
import { GUTTER, STEP } from '../../shared/ui/page'
import { LiveWorld } from './LiveWorld'

type Asset = keyof typeof ASSETS

/** Every link here is a real file; the click listener reads which one from `data-asset`. */
function downloadProps(asset: Asset) {
  return { href: DOWNLOADS[asset], 'data-cta': 'download', 'data-asset': ASSETS[asset] }
}

/** The close: a live world of bots to play with, and the file for your computer. */
export function DownloadSection() {
  return (
    <section id="download" className={`relative isolate min-h-[100svh] ${GUTTER} pt-24 pb-24`}>
      <LiveWorld />
      <div
        data-reveal
        className="pointer-events-auto mx-auto w-fit max-w-full rounded-[28px] bg-[var(--color-bg)] px-8 py-10 text-center shadow-2xl sm:px-14"
      >
        <h2
          className="leading-[0.95] font-semibold tracking-[-0.045em] text-[var(--color-text-primary)]"
          style={STEP.heading}
        >
          Meet your first bot.
        </h2>
        <p
          className="mx-auto mt-4 max-w-[40ch] text-[var(--color-text-secondary)]"
          style={STEP.body}
        >
          Free on your own computer. No account and no card.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <a
            {...downloadProps('appleSilicon')}
            className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[var(--color-btn-primary-bg)] px-6 text-[17px] font-semibold text-[var(--color-btn-primary-text)] transition-transform duration-200 hover:-translate-y-0.5"
          >
            Download for Apple Silicon
            <ArrowRight className="size-4" />
          </a>
          <a
            {...downloadProps('appImage')}
            className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[var(--color-bg-secondary)] px-6 text-[17px] font-semibold text-[var(--color-text-primary)] transition-transform duration-200 hover:-translate-y-0.5"
          >
            Linux AppImage
          </a>
        </div>
      </div>
    </section>
  )
}
