import { ISSUES_URL, SECURITY_REPORT_URL } from '../../shared/data/release'
import { CARD, GUTTER, PageHero, stagger, WIDTH } from '../../shared/ui/page'

const CHANNELS = [
  {
    title: 'Bugs and ideas',
    description: 'Open an issue on GitHub. Issues are public, so leave out anything private.',
    cta: 'Open an issue',
    href: ISSUES_URL
  },
  {
    title: 'Security problems',
    description: 'Report it on GitHub, where the report stays private.',
    cta: 'Report a vulnerability',
    href: SECURITY_REPORT_URL
  },
  {
    title: 'Module purchases',
    description: 'Questions about a module you bought go to our support address.',
    cta: 'support@talyx.app',
    href: 'mailto:support@talyx.app'
  }
]

export function ContactPage() {
  return (
    <>
      <PageHero
        title="Contact"
        lead="Talyx is open source, so bugs, ideas and security reports happen on GitHub."
      />

      <section className={`${GUTTER} pb-32 md:pb-48`}>
        <ul className={`${WIDTH} grid gap-4 md:grid-cols-3`}>
          {CHANNELS.map(({ title, description, cta, href }, i) => (
            <li
              key={title}
              data-reveal
              style={stagger(i)}
              className={`${CARD} flex flex-col gap-8 md:p-10`}
            >
              <div>
                <h2 className="text-[22px] leading-tight font-semibold text-[var(--color-text-primary)]">
                  {title}
                </h2>
                <p className="mt-2 leading-relaxed text-[var(--color-text-secondary)]">
                  {description}
                </p>
              </div>
              <a
                href={href}
                // A mail link opens the mail app; a new tab for it would stay empty.
                {...(href.startsWith('http') && { target: '_blank', rel: 'noopener noreferrer' })}
                className="mt-auto inline-flex min-h-11 w-fit items-center rounded-full bg-[var(--color-bg)] px-5 font-semibold text-[var(--color-text-primary)] transition-transform duration-200 hover:-translate-y-0.5"
              >
                {cta}
              </a>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
