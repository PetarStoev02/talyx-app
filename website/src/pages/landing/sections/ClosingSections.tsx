import { ArrowRight, Check } from 'lucide-react'
import { REPO_URL } from '../../../shared/data/release'
import { CTA_LABEL, MIN_MACOS } from '../../../shared/data/offer'
import { CARD, GUTTER, STEP, WIDTH } from '../../../shared/ui/page'
import { Vignette, type VignetteName } from '../../../shared/ui/Vignette'
import { GitHubIcon } from '../../../shared/ui/icons'
import { PROVIDER_LOGOS } from '../../../shared/ui/providerLogos'

const HEADING = 'leading-none font-semibold tracking-[-0.035em] text-[var(--color-text-primary)]'

/** The landing page after the feature cards, in the order a visitor's doubts come up. */
export function ClosingSections() {
  return (
    <>
      <WhereChatsGo />
      <OwnModels />
      <Free />
      <FirstBot />
    </>
  )
}

const PLACES: Array<{
  title: string
  tag: string
  vignette: VignetteName
  backdrop: string
  text: string
}> = [
  {
    title: 'On your computer',
    tag: 'This computer',
    vignette: 'desk',
    backdrop: '#ece6ff',
    text: 'The engine runs here, and your keys and sign-ins live here. Talyx hands them over and keeps no copy.'
  },
  {
    title: 'At your model provider',
    tag: 'Your provider',
    vignette: 'city',
    backdrop: '#dcefff',
    text: 'Each bot sends its chats to the provider it uses, under that provider’s terms. A bot’s tools, like web search, can reach other services too.'
  },
  {
    title: 'Nowhere else',
    tag: '0 Talyx servers',
    vignette: 'emptyLot',
    backdrop: '#e3f5dc',
    text: 'There is no Talyx server or account behind the free app, and the app collects no telemetry.'
  }
]

function WhereChatsGo() {
  return (
    <section id="privacy" className={`${GUTTER} pt-32 md:pt-48`}>
      <div className={WIDTH}>
        <h2 data-reveal className={HEADING} style={STEP.heading}>
          Where your chats go.
        </h2>
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {PLACES.map(({ title, tag, vignette, backdrop, text }) => (
            <article key={title} data-reveal className={`${CARD} flex flex-col gap-6 p-3 sm:p-3`}>
              <Vignette name={vignette} backdrop={backdrop} className="flex h-48 items-end p-4">
                <span className="rounded-full bg-[var(--color-bg)] px-3 py-1 font-mono text-[12px] text-[var(--color-text-secondary)] shadow-md">
                  {tag}
                </span>
              </Vignette>
              <div className="px-3 pb-4">
                <h3 className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-[var(--color-text-primary)]">
                  {title}
                </h3>
                <p className="mt-2 text-[var(--color-text-secondary)]">{text}</p>
              </div>
            </article>
          ))}
        </div>
        <a
          href={REPO_URL}
          className="mt-6 inline-flex items-center gap-2 font-medium text-[var(--color-text-primary)] underline underline-offset-4 transition-opacity hover:opacity-70"
        >
          Every line can be checked in the source
          <ArrowRight className="size-4" />
        </a>
      </div>
    </section>
  )
}

function OwnModels() {
  return (
    <section className={`${GUTTER} pt-32 md:pt-48`}>
      <div className={`${WIDTH} grid gap-12 md:grid-cols-2 md:items-center`}>
        <div data-reveal>
          <h2 className={HEADING} style={STEP.heading}>
            The models are your own.
          </h2>
          <p className="mt-6 max-w-[44ch] text-[var(--color-text-secondary)]" style={STEP.body}>
            Add an API key, sign in with an account you already have, or point Talyx at a custom
            endpoint. You add a provider once, and every bot can use it.
          </p>
        </div>
        <ul data-reveal className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {PROVIDER_LOGOS.map(({ name, svg }) => (
            <li
              key={name}
              className="flex aspect-square flex-col items-center justify-center gap-3 rounded-2xl bg-[var(--color-bg-secondary)] text-[14px] text-[var(--color-text-primary)]"
            >
              <span className="inline-block size-8" dangerouslySetInnerHTML={{ __html: svg }} />
              {name}
            </li>
          ))}
          <li className="flex aspect-square items-center justify-center rounded-2xl bg-[var(--color-bg-secondary)] px-3 text-center font-mono text-[13px] text-[var(--color-text-secondary)]">
            or your own API key
          </li>
        </ul>
      </div>
    </section>
  )
}

const FREE_POINTS = [
  'No account and no card',
  'No telemetry in the app',
  'Open source under AGPL-3.0'
]

function Free() {
  return (
    <section className={`${GUTTER} pt-32 md:pt-48`}>
      <div data-reveal className={`${WIDTH} ${CARD} grid gap-10 md:grid-cols-2 md:p-14`}>
        <div>
          <p className="text-[var(--color-text-secondary)]" style={STEP.body}>
            Talyx is
          </p>
          {/* The word filled with a voxel world, so the price reads as the brightest thing here. */}
          <p
            className="night-text bg-[url(/worlds/meadow.svg)] bg-cover bg-clip-text bg-center leading-none font-black tracking-[-0.045em] text-transparent"
            style={STEP.display}
          >
            Free.
          </p>
          <p className="mt-6 max-w-[40ch] text-[var(--color-text-secondary)]" style={STEP.body}>
            Your model provider bills you for what your bots use, if it charges.
          </p>
        </div>
        <div className="flex flex-col justify-between gap-8">
          <ul className="space-y-4" style={STEP.lead}>
            {FREE_POINTS.map((point) => (
              <li key={point} className="flex items-center gap-3 text-[var(--color-text-primary)]">
                <Check className="size-5 shrink-0" />
                {point}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-3">
            <a
              href="/#download"
              className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-[var(--color-btn-primary-bg)] px-7 text-[17px] font-semibold text-[var(--color-btn-primary-text)] transition-transform duration-200 hover:-translate-y-0.5"
            >
              {CTA_LABEL}
              <ArrowRight className="size-4" />
            </a>
            <a
              href={REPO_URL}
              className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-[var(--color-bg)] px-7 text-[17px] font-semibold text-[var(--color-text-primary)] transition-transform duration-200 hover:-translate-y-0.5"
            >
              <GitHubIcon className="size-4" />
              Source on GitHub
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}

const STEPS: Array<{ title: string; vignette: VignetteName; backdrop: string; text: string }> = [
  {
    title: 'Download it and open it',
    vignette: 'download',
    backdrop: '#dcefff',
    text: `A Mac with ${MIN_MACOS} or newer, or Linux x64. Mac builds are signed and notarized, so they open with a double click.`
  },
  {
    title: 'Let setup install the engine',
    vignette: 'engine',
    backdrop: '#ece6ff',
    text: 'It installs for your user only, with no admin password.'
  },
  {
    title: 'Add a model',
    vignette: 'key',
    backdrop: '#fff1d6',
    text: 'An API key, a sign-in with an account you already have, or a custom endpoint.'
  },
  {
    title: 'Make your first bot',
    vignette: 'firstBot',
    backdrop: '#e3f5dc',
    text: 'Click + in the roster, name it, say what it does and pick its look. Then talk to it.'
  }
]

function FirstBot() {
  return (
    <section className={`${GUTTER} py-32 md:py-48`}>
      <div className={WIDTH}>
        <h2 data-reveal className={`${HEADING} max-w-[16ch]`} style={STEP.heading}>
          From download to your first bot.
        </h2>
        <ol className="tint-cycle mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(({ title, text, vignette, backdrop }, i) => (
            <li key={title} data-reveal className={`${CARD} flex flex-col gap-6 p-3 sm:p-3`}>
              <Vignette name={vignette} backdrop={backdrop} className="h-36 p-3">
                <span className="tint-accent grid size-9 place-items-center rounded-xl font-mono text-[13px] font-semibold shadow-md">
                  0{i + 1}
                </span>
              </Vignette>
              <div className="px-3 pb-4">
                <h3 className="text-[19px] leading-tight font-semibold text-[var(--color-text-primary)]">
                  {title}
                </h3>
                <p className="mt-2 text-[var(--color-text-secondary)]">{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
