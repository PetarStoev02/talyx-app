import { BlockAvatar } from '@renderer/shared/ui/BlockAvatar'
import { BotAvatar } from '../../../shared/ui/RosterChatFragment'
import { GUTTER, STEP } from '../../../shared/ui/page'
import { PROVIDER_LOGOS } from '../../../shared/ui/providerLogos'
import { World } from '../../../shared/ui/World'

/** Bots from the live demo's roster (tests/fixtures/roster), with their looks and descriptions. */
const BOTS = [
  { name: 'researcher', title: 'Researcher', description: 'Finds sources and sums them up.' },
  { name: 'planner', title: 'Planner', description: 'Turns goals into dated plans.' },
  { name: 'developer', title: 'Developer', description: 'Writes and fixes code in your repos.' },
  {
    name: 'reviewer',
    title: 'Reviewer',
    description: 'Checks drafts and code before they ship.'
  },
  {
    name: 'analyst',
    title: 'Analyst',
    description: 'Reads the numbers and says what moved.'
  },
  {
    name: 'support',
    title: 'Support',
    description: 'Answers customer questions from the help docs.'
  }
]

/** The providers strip, the promise in one sentence, then a roster of jobs on the wallpaper. */
export function BotsSection() {
  return (
    <section className={GUTTER}>
      <div className="mx-auto max-w-[1160px]">
        <WorksWith />
        <p
          data-reveal
          className="mt-28 leading-[1.08] font-semibold tracking-[-0.035em] text-[var(--color-text-primary)] md:mt-40"
          style={STEP.heading}
        >
          One roster <InlineBots names={['researcher', 'planner', 'developer']} />, one chat, and a
          manager bot <InlineAvatar name="default" /> that hands out the work and briefs you.
        </p>
      </div>

      <div
        data-reveal
        className="relative isolate mx-auto mt-28 max-w-[1160px] overflow-hidden rounded-[28px] p-4 sm:p-12 md:mt-40 md:p-20"
      >
        <World scene="forest" />
        <div className="rounded-2xl bg-[var(--color-bg)] p-6 shadow-2xl sm:p-12">
          <h2
            className="leading-none font-semibold tracking-[-0.035em] text-[var(--color-text-primary)]"
            style={STEP.heading}
          >
            Each bot, its own way.
          </h2>
          <p className="mt-4 text-[var(--color-text-secondary)]" style={STEP.body}>
            Click + in the roster, name it, say what it does and pick its look.
          </p>
          <ul className="mt-10 grid gap-x-12 gap-y-8 md:grid-cols-2">
            {BOTS.map(({ name, title, description }) => (
              <li key={name} className="flex gap-4">
                <span className="shrink-0 pt-0.5">
                  <BotAvatar name={name} size={28} />
                </span>
                <div>
                  <p className="font-semibold text-[var(--color-text-primary)]">{title}</p>
                  <p className="mt-1 text-[var(--color-text-secondary)]">{description}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

/** Providers the engine offers in Settings, each with its mark. */
function WorksWith() {
  return (
    <div className="flex flex-col gap-4 border-y border-[var(--color-border)] py-6 text-[15px] lg:flex-row lg:items-center lg:justify-between">
      <p className="text-[var(--color-text-primary)]">Works with</p>
      <ul className="flex flex-wrap items-center gap-x-7 gap-y-3 text-[var(--color-text-primary)]">
        {PROVIDER_LOGOS.map(({ name, svg }) => (
          <li key={name} className="flex items-center gap-2">
            <span className="inline-block size-[18px]" dangerouslySetInnerHTML={{ __html: svg }} />
            {name}
          </li>
        ))}
        <li className="text-[var(--color-text-secondary)]">or your own API key</li>
      </ul>
    </div>
  )
}

function InlineBots({ names }: { names: string[] }) {
  return (
    <span className="inline-flex gap-1 align-[-0.08em]">
      {names.map((name) => (
        <InlineAvatar key={name} name={name} />
      ))}
    </span>
  )
}

/** An avatar sized to sit in a line of heading text. */
function InlineAvatar({ name }: { name: string }) {
  return (
    <span className="inline-block size-[0.8em] align-[-0.08em] [&>*]:size-full">
      {name === 'default' ? (
        <BlockAvatar shape="talyx" hue={0} size={48} face={false} />
      ) : (
        <BotAvatar name={name} size={48} />
      )}
    </span>
  )
}
