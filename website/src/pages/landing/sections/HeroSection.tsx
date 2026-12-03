import { ArrowRight } from 'lucide-react'
import { REPO_URL } from '../../../shared/data/release'
import { CTA_LABEL, MIN_MACOS } from '../../../shared/data/offer'
import { GUTTER, STEP, stagger, Wallpaper } from '../../../shared/ui/page'
import { AppDemo } from '../../../features/app-demo/AppEmbed'

export function HeroSection() {
  return (
    <>
      <section className={`${GUTTER} pt-16 pb-12 md:pt-24 md:pb-16`}>
        <div className="grid gap-10 md:gap-14 lg:grid-cols-12 lg:items-end lg:gap-8">
          <h1
            className="lines leading-[0.98] font-semibold tracking-[-0.045em] text-[var(--color-text-primary)] lg:col-span-8"
            style={STEP.display}
          >
            <span className="line">
              <span data-line style={stagger(0)}>
                Your bots,
              </span>
            </span>
            <span className="line">
              <span data-line style={stagger(1)}>
                in one place.
              </span>
            </span>
          </h1>

          <div className="grid gap-8 md:grid-cols-12 lg:col-span-4 lg:grid-cols-1 lg:pb-[0.4em]">
            <p
              className="max-w-[44ch] leading-snug text-[var(--color-text-primary)] md:col-span-6 lg:col-span-1"
              style={STEP.lead}
            >
              Talyx is a free desktop app for your AI bots, on macOS and Linux. One roster, one
              chat, and a manager bot that hands out the work and briefs you.
            </p>
            <div className="flex flex-col items-start gap-4 md:col-span-6 md:items-end lg:col-span-1 lg:items-start">
              <a
                href="/#download"
                className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[var(--color-btn-primary-bg)] px-7 text-[17px] font-semibold text-[var(--color-btn-primary-text)] transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0"
              >
                {CTA_LABEL}
                <ArrowRight className="size-4" />
              </a>
              <p className="text-[14px] text-[var(--color-text-secondary)]">
                AGPL-3.0 licence. {MIN_MACOS} or newer, or Linux x64.{' '}
                <a
                  href={REPO_URL}
                  className="text-[var(--color-text-primary)] underline underline-offset-4"
                >
                  Source on GitHub
                </a>
              </p>
            </div>
          </div>
        </div>
      </section>
      <div data-reveal style={stagger(2)} className={GUTTER}>
        <div className="relative isolate mx-auto max-w-[1340px] overflow-hidden rounded-[28px] px-3 pt-3 pb-6 sm:px-8 sm:pt-10 sm:pb-8">
          <Wallpaper objectPosition="20% 30%" loading="eager" />
          <div className="overflow-hidden rounded-xl bg-[var(--color-bg)] shadow-2xl">
            <WindowBar />
            {/* A set height on wider screens even before hydration, so the swap from the still to
                the live demo shifts nothing. */}
            <div className="sm:h-[min(760px,calc(100svh-12rem))] sm:overflow-hidden">
              <AppDemo
                view="chat"
                preview="/previews/chat.jpg"
                title="Talyx: the roster and a chat"
                className="h-full"
              />
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

/** A macOS title bar, so the demo reads as the desktop app it is. */
function WindowBar() {
  return (
    <div className="relative flex h-9 items-center border-b border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-3.5">
      <div className="flex gap-2" aria-hidden>
        <span className="size-3 rounded-full bg-[#ff5f57]" />
        <span className="size-3 rounded-full bg-[#febc2e]" />
        <span className="size-3 rounded-full bg-[#28c840]" />
      </div>
      <span className="absolute inset-x-0 text-center text-[13px] font-medium text-[var(--color-text-primary)]">
        Talyx
      </span>
      <span className="ml-auto hidden font-mono text-[12px] text-[var(--color-text-secondary)] sm:block">
        A live demo. Click around.
      </span>
    </div>
  )
}
