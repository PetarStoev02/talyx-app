import { Pencil } from 'lucide-react'
import { BlockAvatar } from '@renderer/shared/ui/BlockAvatar'
import { BotAvatar } from '../../../shared/ui/RosterChatFragment'
import { GUTTER, STEP, WorldStrip } from '../../../shared/ui/page'
import type { SceneName } from '../../../shared/lib/voxelWorld'

// Each card's mock-up shows what the live demo holds (tests/fixtures/roster), in the app's words.

/** The writer's look in the demo's roster. */
const WRITER_LOOK = { shape: 'tower', color: 2, faces: false }

/** The delegation claim, then four cards: approvals, routines, memories and rooms. */
export function ManyBotsSection() {
  return (
    <section className={`${GUTTER} pt-32 md:pt-48`}>
      <div className="mx-auto max-w-[1160px]">
        <div data-reveal className="grid gap-6 md:grid-cols-2 md:items-end">
          <h2
            className="leading-none font-semibold tracking-[-0.035em] text-[var(--color-text-primary)]"
            style={STEP.heading}
          >
            Let Talyx delegate.
          </h2>
          <p
            className="max-w-[44ch] text-[var(--color-text-secondary)] md:justify-self-end"
            style={STEP.body}
          >
            Ask Talyx, the manager bot, and it passes the work to the bot that fits. Talyx collects
            the replies and sums them up for you.
          </p>
        </div>

        <div className="mt-12 grid gap-4 md:grid-cols-2">
          <Card
            tint={TINT.charge}
            scene={SCENE.charge}
            title="You stay in charge"
            text="A bot asks before it runs a command. Allow it once, for the rest of the chat or always, or say no."
          >
            <Approval />
          </Card>
          <Card
            tint={TINT.routines}
            scene={SCENE.routines}
            title="Routines"
            text="Give a bot a job on a schedule, such as a Monday cash report. The engine runs it even with Talyx closed."
          >
            <Routines />
          </Card>
          <Card
            tint={TINT.memories}
            scene={SCENE.memories}
            title="Memories"
            text="The bot saves what it learns as you work together, and reads its memories at the start of every conversation."
          >
            <Memories />
          </Card>
          <Card
            tint={TINT.rooms}
            scene={SCENE.rooms}
            title="Group rooms"
            text="Put several bots in one room and they answer in one conversation. You see who is answering and approve what they ask for."
          >
            <Room />
          </Card>
        </div>
      </div>
    </section>
  )
}

/** Each card's hue (an oklch angle), so the four read apart; styles.css turns it into colours. */
const TINT = { charge: 250, routines: 295, memories: 75, rooms: 160 }
/** The world each card's mock-up floats on. */
const SCENE: Record<keyof typeof TINT, SceneName> = {
  charge: 'highlands',
  routines: 'lakes',
  memories: 'forest',
  rooms: 'meadow'
}

function Card({
  tint,
  scene,
  title,
  text,
  children
}: {
  tint: number
  scene: SceneName
  title: string
  text: string
  children: React.ReactNode
}) {
  return (
    <article
      data-reveal
      className="flex flex-col gap-8 rounded-[28px] bg-[var(--color-bg-secondary)] p-6 sm:p-8"
      style={{ '--tint': tint } as React.CSSProperties}
    >
      <div>
        <h3 className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-[var(--color-text-primary)]">
          {title}
        </h3>
        <p className="mt-2 max-w-[48ch] text-[var(--color-text-secondary)]">{text}</p>
      </div>
      <WorldStrip scene={scene} className="mt-auto p-3 sm:p-6">
        <div className="rounded-2xl bg-[var(--color-bg)] p-4 text-[14px] text-[var(--color-text-primary)] shadow-xl sm:p-5">
          {children}
        </div>
      </WorldStrip>
    </article>
  )
}

function Pill({ children, strong = false }: { children: React.ReactNode; strong?: boolean }) {
  return (
    <span
      className={`rounded-full px-3 py-1.5 text-[13px] font-medium ${
        strong ? 'tint-accent' : 'bg-[var(--color-bg-secondary)]'
      }`}
    >
      {children}
    </span>
  )
}

function Approval() {
  return (
    <>
      <div className="flex items-center gap-3">
        <BotAvatar name="developer" size={22} />
        <span className="font-semibold">Developer wants to run this</span>
      </div>
      <pre className="mt-4 overflow-x-auto rounded-lg bg-[var(--color-bg-secondary)] px-3 py-2.5 font-mono text-[13px]">
        npm run test
      </pre>
      <div className="mt-4 flex flex-wrap gap-2">
        <Pill>Deny</Pill>
        <Pill strong>Allow once</Pill>
        <Pill>Allow in this chat</Pill>
        <Pill>Always allow</Pill>
      </div>
    </>
  )
}

const ROUTINES = [
  { name: 'Monday cash position', when: 'Mondays 08:00', on: true },
  { name: 'Invoice chase', when: 'Daily 17:00', on: false }
]

function Routines() {
  return (
    <>
      <p className="ml-auto w-fit max-w-[36ch] tint-accent rounded-2xl px-4 py-2.5">
        Post the cash position across our accounts and flag anything below the floor.
      </p>
      <ul className="mt-4 space-y-2">
        {ROUTINES.map(({ name, when, on }) => (
          <li
            key={name}
            className="flex items-center gap-3 rounded-xl bg-[var(--color-bg-secondary)] px-3.5 py-3"
          >
            <BotAvatar name="analyst" size={22} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{name}</p>
              <p className="font-mono text-[12px] text-[var(--color-text-secondary)]">{when}</p>
            </div>
            <Toggle on={on} />
          </li>
        ))}
      </ul>
    </>
  )
}

function Toggle({ on }: { on: boolean }) {
  return (
    <span
      aria-label={on ? 'On' : 'Paused'}
      className={`flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 ${
        on ? 'tint-accent justify-end' : 'bg-[var(--color-border)]'
      }`}
    >
      <span className="size-5 rounded-full bg-[var(--color-bg)]" />
    </span>
  )
}

const MEMORIES = [
  { text: 'The weekly report goes out on Monday at 09:00.', aboutYou: false },
  { text: 'Revenue is reported in euros, rounded to thousands.', aboutYou: false },
  { text: 'The user is the head of finance and reads on their phone.', aboutYou: true }
]

function Memories() {
  return (
    <>
      <div className="flex items-center gap-3">
        <BotAvatar name="analyst" size={22} />
        <span className="font-semibold">Analyst’s memories</span>
        <span className="font-mono text-[12px] text-[var(--color-text-secondary)]">3 shown</span>
      </div>
      <ul className="mt-3 divide-y divide-[var(--color-border)]">
        {MEMORIES.map(({ text, aboutYou }) => (
          <li key={text} className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p>{text}</p>
              {aboutYou && (
                <span className="mt-1.5 tint-soft inline-block rounded-full px-2 py-0.5 text-[12px]">
                  About you
                </span>
              )}
            </div>
            <Pencil className="size-3.5 shrink-0 text-[var(--color-text-secondary)]" aria-hidden />
          </li>
        ))}
      </ul>
    </>
  )
}

const ROOM = [
  {
    name: 'analyst',
    title: 'Analyst',
    text: 'More sign-ups from small teams, but we lose the cash a yearly plan pays up front.'
  },
  {
    name: 'writer',
    title: 'Writer',
    text: 'Customers asked for it in nine support threads since spring. I can draft the announcement.'
  },
  {
    name: 'default',
    title: 'Talyx',
    text: 'Summary: offer monthly billing and keep the 15% discount on yearly.'
  }
]

function Room() {
  return (
    <>
      <div className="flex items-center gap-2">
        <span className="font-semibold">Team discussion</span>
        <span className="font-mono text-[12px] text-[var(--color-text-secondary)]">
          3 bots and you
        </span>
      </div>
      <p className="mt-4 tint-accent ml-auto w-fit rounded-2xl px-3.5 py-2">
        Should we offer monthly billing?
      </p>
      <ul className="mt-3 space-y-3">
        {ROOM.map(({ name, title, text }) => (
          <li key={name} className="flex gap-3">
            <span className="shrink-0 pt-0.5">
              {name === 'default' ? (
                <BlockAvatar shape="talyx" hue={0} size={22} face={false} />
              ) : (
                <BotAvatar
                  name={name}
                  size={22}
                  {...(name === 'writer' ? { meta: WRITER_LOOK } : {})}
                />
              )}
            </span>
            <div>
              <p className="font-semibold">{title}</p>
              <p className="text-[var(--color-text-secondary)]">{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
