import { ISSUES_URL } from '../../shared/data/release'
import {
  AppScreenshot,
  CARD,
  GUTTER,
  ItemTitle,
  PageHero,
  SectionHeading,
  STEP,
  stagger,
  WIDTH
} from '../../shared/ui/page'
import { backdropAt, Vignette, type VignetteName } from '../../shared/ui/Vignette'
import { DownloadSection } from '../../widgets/download/DownloadSection'

interface RoadmapItem {
  title: string
  description: string
  scene: VignetteName
}

/** What 1.0 ships, from docs/release-notes/1.0.0.md. */
const shipped: RoadmapItem[] = [
  {
    title: 'Roster',
    scene: 'row',
    description:
      'Every bot in one list, with pins, folders, unread marks and what each bot is doing. Each bot wears its own block avatar.'
  },
  {
    title: 'Talyx, the manager',
    scene: 'handoff',
    description: 'A manager bot that hands work to the other bots and briefs you.'
  },
  {
    title: 'One chat per bot',
    scene: 'desk',
    description:
      'Approvals and questions arrive as cards. Add images, dictate a message, and pick the model and how hard it reasons.'
  },
  {
    title: 'Bot details',
    scene: 'lectern',
    description:
      'Title, description, model, routines, look and SOUL in one panel. Create a bot from the roster.'
  },
  {
    title: 'Group rooms',
    scene: 'meeting',
    description: 'Several bots answer in one conversation, hosted by the engine.'
  },
  {
    title: 'Settings',
    scene: 'panel',
    description:
      'Model providers (API keys, account sign-ins and custom endpoints), the engine, launch at login and the theme.'
  },
  {
    title: 'First-run setup',
    scene: 'engine',
    description:
      'Installs the engine for your user only, with no admin password, then helps you add a provider and a first bot.'
  },
  {
    title: 'Updates in the background',
    scene: 'download',
    description:
      'On macOS and in the AppImage, Talyx downloads a new release in the background, checks it and installs it when you click Restart to update or quit. A deb install updates from the release page.'
  }
]

/** Not in 1.0, from the release notes. No dates: these are the gaps, not promises. */
const next: RoadmapItem[] = [
  // The platform rule in websiteClaims.test.ts allows this title only with this exact description.
  {
    title: 'Windows',
    description: 'It comes once the engine runs there.',
    scene: 'desk'
  },
  {
    title: 'Remote engines',
    scene: 'antenna',
    description:
      'Talyx attaches only to an engine on the same computer, so it cannot reach bots on another one yet.'
  },
  {
    title: 'The model’s reasoning',
    scene: 'shelf',
    description: 'The transcript shows each answer, but not the reasoning behind it yet.'
  },
  {
    title: 'Voice mode',
    scene: 'ask',
    description: 'You can dictate a message today. Spoken conversations come later.'
  },
  {
    title: 'Other languages',
    scene: 'signpost',
    description: 'The app is in English only for now.'
  }
]

const SHIPPED_SCREENS = [
  { src: '/previews/chat.jpg', alt: 'Talyx: the roster and a chat with Talyx' },
  { src: '/previews/details.jpg', alt: 'A bot’s details panel in Talyx' },
  { src: '/previews/room.jpg', alt: 'A group room in Talyx' }
]

/** A status: its heading and lead, then its items as cards. */
function StatusSection({
  title,
  lead,
  items,
  children
}: {
  title: string
  lead: string
  items: RoadmapItem[]
  children?: React.ReactNode
}) {
  return (
    <section className={`${GUTTER} py-16 md:py-24`}>
      <div className={WIDTH}>
        <div className="grid gap-6 md:grid-cols-2 md:items-end">
          <SectionHeading>{title}</SectionHeading>
          <p
            data-reveal
            className="max-w-[44ch] text-[var(--color-text-secondary)] md:justify-self-end"
            style={STEP.body}
          >
            {lead}
          </p>
        </div>
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item, i) => (
            <li
              key={item.title}
              data-reveal
              style={stagger(i % 3)}
              className={`${CARD} flex flex-col gap-6 p-4 sm:p-4`}
            >
              <Vignette name={item.scene} backdrop={backdropAt(i)} className="h-40" />
              <div className="px-2 pb-3">
                <ItemTitle>{item.title}</ItemTitle>
                <p className="mt-2 leading-relaxed text-[var(--color-text-secondary)]">
                  {item.description}
                </p>
              </div>
            </li>
          ))}
        </ul>
        {children}
      </div>
    </section>
  )
}

export function RoadmapPage() {
  return (
    <>
      <PageHero title="Roadmap" lead="What Talyx 1.0 does today, and what comes next.">
        <AppScreenshot
          src="/previews/chat.jpg"
          alt="Talyx: the roster and a chat with Talyx"
          scene="dunes"
        />
      </PageHero>

      <StatusSection
        title="In 1.0"
        lead="Everything here is in the app you can download today."
        items={shipped}
      >
        <ul className="mt-4 grid gap-4 md:grid-cols-3">
          {SHIPPED_SCREENS.map(({ src, alt }, i) => (
            <li key={src} data-reveal style={stagger(i)} className={`${CARD} p-3 sm:p-3`}>
              <img
                src={src}
                alt={alt}
                width={1100}
                height={720}
                loading="lazy"
                className="w-full rounded-2xl"
              />
            </li>
          ))}
        </ul>
      </StatusSection>
      <StatusSection title="Next" lead="Not in 1.0 yet, and no dates set." items={next} />

      <section className={`${GUTTER} pt-8 pb-24 md:pb-32`}>
        <div
          data-reveal
          className={`${WIDTH} ${CARD} grid gap-8 md:grid-cols-2 md:items-center md:p-14`}
        >
          <SectionHeading>Ask for it</SectionHeading>
          <p
            className="max-w-[40ch] leading-snug text-[var(--color-text-primary)]"
            style={STEP.lead}
          >
            Missing something you need?{' '}
            <a
              href={ISSUES_URL}
              className="font-semibold underline underline-offset-4 transition-opacity hover:opacity-70"
            >
              Ask for it in a GitHub issue
            </a>
            . Issues are public, and requests there help decide what comes next.
          </p>
        </div>
      </section>

      <DownloadSection />
    </>
  )
}
