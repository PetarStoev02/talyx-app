import type { SceneName } from '../lib/voxelWorld'
import { World } from './World'
/**
 * The building blocks every inner page is set in, so they share the landing
 * page's margins, five type steps and full-ink text.
 */

/** Outer margins used by every section. */
export const GUTTER = 'px-5 sm:px-8'
/** The content column every section lines up on. */
export const WIDTH = 'mx-auto max-w-[1160px]'
/** A grey rounded card, the page's one container. */
export const CARD = 'rounded-[28px] bg-[var(--color-bg-secondary)] p-6 sm:p-8'

/** The type steps as inline styles; spread one when the style needs more keys. */
export const STEP = {
  display: { fontSize: 'var(--step-display)' },
  heading: { fontSize: 'var(--step-heading)' },
  lead: { fontSize: 'var(--step-lead)' },
  body: { fontSize: 'var(--step-body)' },
  small: { fontSize: 'var(--step-small)' }
} as const

/** Delays a `[data-reveal]` element's entrance by `i` beats, so siblings arrive in order. */
export function stagger(i: number): React.CSSProperties {
  return { '--i': i } as React.CSSProperties
}

/** The page's title and one sentence saying what it is, then its picture below at full width. */
export function PageHero({
  title,
  lead,
  children
}: {
  title: string
  lead: string
  children?: React.ReactNode
}) {
  return (
    <section className={`${GUTTER} pt-20 pb-16 md:pt-28 md:pb-24`}>
      <div className={`${WIDTH} grid gap-8 md:grid-cols-12 md:items-end`}>
        <h1
          data-reveal
          className="leading-[0.98] font-semibold text-balance tracking-[-0.045em] text-[var(--color-text-primary)] md:col-span-7"
          style={STEP.display}
        >
          {title}
        </h1>
        <p
          data-reveal
          className="max-w-[44ch] leading-snug text-[var(--color-text-secondary)] md:col-span-5 md:pb-2"
          style={{ ...STEP.lead, ...stagger(1) }}
        >
          {lead}
        </p>
      </div>
      {children ? (
        <div data-reveal className={`${WIDTH} mt-12 md:mt-16`} style={stagger(2)}>
          {children}
        </div>
      ) : null}
    </section>
  )
}

/** A section heading at the page's second size. `className` is for layout only. */
export function SectionHeading({
  children,
  id,
  className = ''
}: {
  children: React.ReactNode
  id?: string
  className?: string
}) {
  return (
    <h2
      id={id}
      data-reveal
      className={`leading-none font-semibold tracking-[-0.035em] text-[var(--color-text-primary)] ${className}`}
      style={STEP.heading}
    >
      {children}
    </h2>
  )
}

/** Running text: full ink, body size, a readable measure. */
export function Body({
  children,
  className = ''
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <p
      className={`max-w-[60ch] leading-relaxed text-[var(--color-text-primary)] ${className}`}
      style={STEP.body}
    >
      {children}
    </p>
  )
}

/** A short subheading inside a section, at the lead size. */
export function ItemTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="leading-tight font-semibold text-[var(--color-text-primary)]" style={STEP.lead}>
      {children}
    </h3>
  )
}

/** A window onto a voxel world inside a card, for colour; children sit on top of it. */
export function WorldStrip({
  scene,
  className = '',
  children
}: {
  scene: SceneName
  className?: string
  children?: React.ReactNode
}) {
  return (
    <div className={`relative isolate overflow-hidden rounded-2xl ${className}`}>
      <World scene={scene} />
      {children}
    </div>
  )
}

/** The app in a Mac window on the world backdrop, as the landing page's demo shows it. */
export function AppWindow({
  scene,
  caption,
  children
}: {
  /** The world behind the window; each place on the site picks its own. */
  scene: SceneName
  /** Mono text at the bar's right end, hidden on phones. */
  caption?: string
  children: React.ReactNode
}) {
  return (
    <div className="relative isolate overflow-hidden rounded-[28px] px-3 pt-3 pb-6 sm:px-8 sm:pt-10 sm:pb-8">
      <World scene={scene} />
      <div className="overflow-hidden rounded-xl bg-[var(--color-bg)] shadow-2xl">
        <WindowBar caption={caption} />
        {children}
      </div>
    </div>
  )
}

/** A macOS title bar, so a picture of the app reads as the desktop app it is. */
function WindowBar({ caption }: { caption?: string | undefined }) {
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
      {caption ? (
        <span className="ml-auto hidden font-mono text-[12px] text-[var(--color-text-secondary)] sm:block">
          {caption}
        </span>
      ) : null}
    </div>
  )
}

/** A screenshot of the real app in its window on the world backdrop. */
export function AppScreenshot({ src, alt, scene }: { src: string; alt: string; scene: SceneName }) {
  return (
    <AppWindow scene={scene}>
      <img src={src} alt={alt} width={1100} height={720} loading="lazy" className="block w-full" />
    </AppWindow>
  )
}
