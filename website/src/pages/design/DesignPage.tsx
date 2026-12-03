import { ArrowRight } from 'lucide-react'
import { useDocumentTitle } from '../../shared/hooks/useDocumentTitle'
import { useNoIndex } from '../../shared/hooks/useNoIndex'
import { APP_VERSION } from '../../shared/data/release'
import { CTA_LABEL, MIN_MACOS } from '../../shared/data/offer'
import {
  AppScreenshot,
  Body,
  GUTTER,
  ItemTitle,
  PageHero,
  SectionHeading,
  STEP
} from '../../shared/ui/page'
import { RosterChatFragment } from '../../shared/ui/RosterChatFragment'
import { World } from '../../shared/ui/World'

const TYPE_STEPS = [
  {
    token: '--step-display',
    use: 'Page titles and the closing headline',
    sample: 'Your bots, in one place.'
  },
  {
    token: '--step-heading',
    use: 'Section headings and ledger figures',
    sample: 'Where your chats go.'
  },
  {
    token: '--step-lead',
    use: 'The sentence under a title, item titles',
    sample: 'Ask Talyx and it hands the work to the right bot, then briefs you.'
  },
  {
    token: '--step-body',
    use: 'Running text, always in full ink',
    sample:
      'Each bot sends its conversation, with any images you add, to the model provider it uses.'
  },
  {
    token: '--step-small',
    use: 'Meta lines and notes only',
    sample: `v${APP_VERSION} · ${MIN_MACOS} or newer · Linux x64`
  }
]

const COLOURS = [
  { token: '--color-bg', use: 'Ground' },
  { token: '--color-bg-secondary', use: 'One tone step: bands, panels, open rows' },
  { token: '--color-text-primary', use: 'Ink, and the inverted close' },
  { token: '--color-text-secondary', use: 'Notes and meta only' },
  { token: '--color-btn-primary-bg', use: 'The one action' }
]

const RULES = [
  'Headlines fit two lines at every width.',
  'No icon cards, eyebrows, hairlines, gradients, glass or resting shadows.',
  'Surfaces separate by a tone step, never a line.',
  'Running text is 16px or more, in full ink.',
  'One button shape: the full pill.',
  'Pictures are the real app on the wallpaper: a screenshot or a live fragment.'
]

/** The site's design system on one unlisted page. Not linked anywhere and not indexed. */
export function DesignPage() {
  useDocumentTitle('Design')
  useNoIndex()

  return (
    <>
      <PageHero
        title="Design"
        lead="The parts the Talyx site is built from: five type steps, one ground, one ink, one action and the real app as the picture."
      >
        <ul className="space-y-3 text-[var(--color-text-primary)]" style={STEP.body}>
          {RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </PageHero>

      <section className={`${GUTTER} py-32 md:py-40`}>
        <SectionHeading>Type</SectionHeading>
        <dl className="mt-16 space-y-14">
          {TYPE_STEPS.map(({ token, use, sample }) => (
            <div
              key={token}
              data-reveal
              className="flex flex-col-reverse gap-4 md:grid md:grid-cols-12"
            >
              <dt className="md:col-span-3" style={STEP.small}>
                <code className="text-[var(--color-text-primary)]">{token}</code>
                <span className="mt-1 block text-[var(--color-text-secondary)]">{use}</span>
              </dt>
              <dd
                className="leading-[1.02] font-semibold tracking-[-0.035em] text-[var(--color-text-primary)] md:col-span-9"
                style={{ fontSize: `var(${token})` }}
              >
                {sample}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={`${GUTTER} bg-[var(--color-bg-secondary)] py-32 md:py-40`}>
        <SectionHeading>Colour</SectionHeading>
        <ul className="mt-16 grid gap-8 sm:grid-cols-2 lg:grid-cols-5">
          {COLOURS.map(({ token, use }) => (
            <li key={token} data-reveal>
              <div className="aspect-[4/3] rounded-2xl" style={{ background: `var(${token})` }} />
              <code className="mt-4 block text-[15px] text-[var(--color-text-primary)]">
                {token}
              </code>
              <p className="mt-1 text-[15px] text-[var(--color-text-secondary)]">{use}</p>
            </li>
          ))}
        </ul>
        <Body className="mt-12">
          Switch the theme in the footer to see the dark values. The ground and ink swap; nothing
          else changes.
        </Body>
      </section>

      <section className={`${GUTTER} grid gap-12 py-32 md:grid-cols-12 md:py-40`}>
        <div className="md:col-span-5">
          <SectionHeading>Actions</SectionHeading>
          <Body className="mt-8">
            One filled pill per screen. A second action is an underlined link, never a second
            button.
          </Body>
        </div>
        <div data-reveal className="flex flex-wrap items-center gap-6 md:col-span-7">
          <a
            href="#"
            className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[var(--color-btn-primary-bg)] px-7 text-[17px] font-semibold text-[var(--color-btn-primary-text)] transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0"
          >
            {CTA_LABEL}
            <ArrowRight className="size-4" />
          </a>
          <a
            href="#"
            className="text-[17px] font-medium text-[var(--color-text-primary)] underline underline-offset-4 transition-opacity hover:opacity-70"
          >
            Source on GitHub
          </a>
          <div className="w-full rounded-2xl bg-[var(--color-text-primary)] p-8">
            <a
              href="#"
              className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[var(--color-bg)] px-7 text-[17px] font-semibold text-[var(--color-text-primary)]"
            >
              On the inverted close
              <ArrowRight className="size-4" />
            </a>
          </div>
        </div>
      </section>

      <section
        className={`${GUTTER} grid gap-12 bg-[var(--color-bg-secondary)] py-32 md:grid-cols-12 md:py-40`}
      >
        <div className="md:col-span-5">
          <SectionHeading>Pictures</SectionHeading>
          <div className="mt-8 space-y-6">
            <ItemTitle>The live fragment</ItemTitle>
            <Body>
              <code>RosterChatFragment</code>: the roster and a chat, set in HTML with the app’s own
              parts. It carries <code>data-ui</code>, so its borders and small labels are the app’s.
            </Body>
            <ItemTitle>App screenshots</ItemTitle>
            <Body>
              Taken from the demo, on made-up bots, into <code>public/previews/</code>, and always
              shown on the wallpaper.
            </Body>
          </div>
        </div>
        <div data-reveal className="space-y-8 md:col-span-7">
          <div className="relative isolate overflow-hidden rounded-2xl px-3 py-6 sm:p-8">
            <World scene="meadow" />
            <RosterChatFragment />
          </div>
          <AppScreenshot
            src="/previews/chat.jpg"
            alt="Talyx: the roster and a chat with Talyx"
            scene="meadow"
          />
        </div>
      </section>
    </>
  )
}
