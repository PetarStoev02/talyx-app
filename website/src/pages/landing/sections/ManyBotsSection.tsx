import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { PokeBot } from '../../../shared/ui/RosterChatFragment'
import { GUTTER, STEP } from '../../../shared/ui/page'
import { Vignette, type VignetteName } from '../../../shared/ui/Vignette'

// Each card's mock-up shows what the live demo holds (tests/fixtures/roster), in the app's words.

/** The delegation claim, then four cards: approvals, routines, memories and rooms. */
export function ManyBotsSection() {
  return (
    <section className={`${GUTTER} pt-32 md:pt-48`}>
      <div className="mx-auto max-w-[1160px] xl:max-w-[1360px]">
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

        <div className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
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
/** The scene each card's mock-up stands in front of, and its backdrop. */
const SCENE: Record<keyof typeof TINT, { name: VignetteName; backdrop: string }> = {
  charge: { name: 'gate', backdrop: '#dcefff' },
  routines: { name: 'clockTower', backdrop: '#ece6ff' },
  memories: { name: 'shelf', backdrop: '#fff1d6' },
  rooms: { name: 'meeting', backdrop: '#e3f5dc' }
}

function Card({
  tint,
  scene,
  title,
  text,
  children
}: {
  tint: number
  scene: { name: VignetteName; backdrop: string }
  title: string
  text: string
  children: React.ReactNode
}) {
  return (
    <article
      data-reveal
      className="flex flex-col gap-6 rounded-[28px] bg-[var(--color-bg-secondary)] p-5 sm:p-6"
      style={{ '--tint': tint } as React.CSSProperties}
    >
      <div>
        <h3 className="text-[20px] leading-tight font-semibold tracking-[-0.02em] text-[var(--color-text-primary)]">
          {title}
        </h3>
        <p className="mt-2 max-w-[48ch] text-[var(--color-text-secondary)]">{text}</p>
      </div>
      <div className="mt-auto">
        <Vignette name={scene.name} backdrop={scene.backdrop} className="h-40" />
        <div className="relative mx-3 -mt-12 rounded-2xl bg-[var(--color-bg)] p-4 text-[13px] text-[var(--color-text-primary)] shadow-xl">
          {children}
        </div>
      </div>
    </article>
  )
}

const PILL = 'rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors'

/** What each answer to the approval card does, in the app's words. */
const ANSWERS = [
  { label: 'Deny', result: 'Denied. Developer stops and tells you why it wanted it.' },
  { label: 'Allow once', result: 'Running npm run test… 48 tests pass.' },
  { label: 'Allow in this chat', result: 'Allowed for the rest of this chat.' },
  { label: 'Always allow', result: 'Always allowed. Developer won’t ask about this again.' }
]

function Approval() {
  const [picked, setPicked] = useState<number | null>(null)
  const answer = picked === null ? null : ANSWERS[picked]
  return (
    <>
      <div className="flex items-center gap-3">
        <PokeBot name="developer" size={26} label="Developer" />
        <span className="font-semibold">Developer wants to run this</span>
      </div>
      <pre className="mt-4 overflow-x-auto rounded-lg bg-[var(--color-bg-secondary)] px-3 py-2.5 font-mono text-[13px]">
        npm run test
      </pre>
      <div className="mt-4 flex flex-wrap gap-2">
        {ANSWERS.map(({ label }, n) => (
          <button
            key={label}
            type="button"
            onClick={() => setPicked(n)}
            aria-pressed={picked === n}
            className={`${PILL} ${
              picked === n
                ? 'tint-accent'
                : 'bg-[var(--color-bg-secondary)] hover:bg-[var(--color-border)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <p
        aria-live="polite"
        className="mt-3 min-h-[1.5em] text-[12px] text-[var(--color-text-secondary)]"
      >
        {answer ? answer.result : 'Pick an answer.'}
      </p>
    </>
  )
}

const ROUTINES = [
  { name: 'Monday cash position', when: 'Mondays 08:00', on: true },
  { name: 'Invoice chase', when: 'Daily 17:00', on: false }
]

function Routines() {
  const [on, setOn] = useState(ROUTINES.map((r) => r.on))
  return (
    <>
      <p className="tint-accent ml-auto w-fit max-w-[36ch] rounded-2xl px-4 py-2.5">
        Post the cash position across our accounts and flag anything below the floor.
      </p>
      <ul className="mt-4 space-y-2">
        {ROUTINES.map(({ name, when }, n) => (
          <li
            key={name}
            className="flex items-center gap-3 rounded-xl bg-[var(--color-bg-secondary)] px-3.5 py-3"
          >
            <PokeBot name="analyst" size={26} label="Analyst" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{name}</p>
              <p className="font-mono text-[12px] text-[var(--color-text-secondary)]">
                {on[n] ? when : 'Paused'}
              </p>
            </div>
            <Toggle
              on={on[n] ?? false}
              label={name}
              onToggle={() => setOn((all) => all.map((value, m) => (m === n ? !value : value)))}
            />
          </li>
        ))}
      </ul>
    </>
  )
}

function Toggle({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onToggle}
      className={`flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors ${
        on ? 'tint-accent justify-end' : 'justify-start bg-[var(--color-border)]'
      }`}
    >
      <span className="size-5 rounded-full bg-[var(--color-bg)] shadow-sm" />
    </button>
  )
}

const MEMORIES = [
  { text: 'The weekly report goes out on Monday at 09:00.', aboutYou: false },
  { text: 'Revenue is reported in euros, rounded to thousands.', aboutYou: false },
  { text: 'The user is the head of finance and reads on their phone.', aboutYou: true }
]

function Memories() {
  const [texts, setTexts] = useState(MEMORIES.map((m) => m.text))
  const [editing, setEditing] = useState<number | null>(null)
  return (
    <>
      <div className="flex items-center gap-3">
        <PokeBot name="analyst" size={26} label="Analyst" />
        <span className="font-semibold">Analyst’s memories</span>
        <span className="font-mono text-[12px] text-[var(--color-text-secondary)]">3 shown</span>
      </div>
      <ul className="mt-3 divide-y divide-[var(--color-border)]">
        {MEMORIES.map(({ aboutYou }, n) => (
          <li key={n} className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              {editing === n ? (
                <input
                  autoFocus
                  aria-label="Edit memory"
                  defaultValue={texts[n]}
                  onBlur={() => setEditing(null)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setEditing(null)
                    if (event.key !== 'Enter') return
                    const value = event.currentTarget.value.trim()
                    if (value) setTexts((all) => all.map((t, m) => (m === n ? value : t)))
                    setEditing(null)
                  }}
                  className="w-full rounded-md bg-[var(--color-bg-secondary)] px-2 py-1 outline-none"
                />
              ) : (
                <p>{texts[n]}</p>
              )}
              {aboutYou && (
                <span className="tint-soft mt-1.5 inline-block rounded-full px-2 py-0.5 text-[12px]">
                  About you
                </span>
              )}
            </div>
            <button
              type="button"
              aria-label="Edit memory"
              onClick={() => setEditing(n)}
              className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-secondary)]"
            >
              <Pencil className="size-3.5" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

interface Line {
  name: string
  title: string
  text: string
}

const ROOM: Line[] = [
  {
    name: 'analyst',
    title: 'Analyst',
    text: 'More sign-ups from small teams, but less cash up front.'
  },
  {
    name: 'default',
    title: 'Talyx',
    text: 'Offer monthly billing and keep the yearly discount.'
  }
]

/** What the room answers next, in turn, when you write to it. */
const REPLIES: Line[] = [
  { name: 'analyst', title: 'Analyst', text: 'I can model both plans by Friday.' },
  { name: 'default', title: 'Talyx', text: 'Analyst will send both plans; I’ll brief you.' }
]
const REPLY_MS = 700
/** The room keeps its last few messages so the card does not grow. */
const KEEP = 3

function Room() {
  const [lines, setLines] = useState<Array<Line | string>>(ROOM)
  const [draft, setDraft] = useState('')
  const [turn, setTurn] = useState(0)

  function send(event: React.FormEvent): void {
    event.preventDefault()
    const text = draft.trim()
    if (!text) return
    setDraft('')
    setLines((all) => [...all, text].slice(-KEEP))
    const reply = REPLIES[turn % REPLIES.length]!
    setTurn((n) => n + 1)
    window.setTimeout(() => setLines((all) => [...all, reply].slice(-KEEP)), REPLY_MS)
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <span className="font-semibold">Team discussion</span>
        <span className="font-mono text-[12px] text-[var(--color-text-secondary)]">
          2 bots and you
        </span>
      </div>
      <p className="tint-accent mt-4 ml-auto w-fit rounded-2xl px-3.5 py-2">
        Should we offer monthly billing?
      </p>
      <ul className="mt-3 space-y-3">
        {lines.map((line, n) =>
          typeof line === 'string' ? (
            <li key={n} className="tint-accent ml-auto w-fit rounded-2xl px-3.5 py-2">
              {line}
            </li>
          ) : (
            <li key={n} className="flex gap-3">
              <span className="shrink-0 pt-0.5">
                <PokeBot name={line.name} size={26} label={line.title} />
              </span>
              <div>
                <p className="font-semibold">{line.title}</p>
                <p className="text-[var(--color-text-secondary)]">{line.text}</p>
              </div>
            </li>
          )
        )}
      </ul>
      <form onSubmit={send} className="mt-3 flex gap-2">
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Message the room"
          aria-label="Message the room"
          className="min-w-0 flex-1 rounded-xl bg-[var(--color-bg-secondary)] px-3 py-2 outline-none"
        />
        <button
          type="submit"
          className="tint-accent shrink-0 cursor-pointer rounded-xl px-3 font-medium"
        >
          Send
        </button>
      </form>
    </>
  )
}
