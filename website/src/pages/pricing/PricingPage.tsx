import { Link } from '@tanstack/react-router'
import { CARD, GUTTER, PageHero, STEP, stagger, WIDTH } from '../../shared/ui/page'
import { Vignette, type VignetteName } from '../../shared/ui/Vignette'

const PLANS: Array<{
  name: string
  vignette: VignetteName
  backdrop: string
  price: string
  term: string
  detail: string
}> = [
  {
    name: 'Talyx',
    vignette: 'desk',
    backdrop: '#ece6ff',
    price: 'Free',
    term: 'for good',
    detail:
      'The agents app: bots, chat, rooms, routines and the manager. Open source under AGPL-3.0.'
  },
  {
    name: 'Workflows',
    vignette: 'factory',
    backdrop: '#fff1d6',
    price: '$47',
    term: 'one-time',
    detail: 'The Workflows module. Every later update is included.'
  },
  {
    name: 'Talyx Pro',
    vignette: 'city',
    backdrop: '#dcefff',
    price: '$92',
    term: 'one-time',
    detail: 'Every Talyx module, including the ones still to come. Every later update is included.'
  }
]

export function PricingPage() {
  return (
    <>
      <PageHero
        title="Pricing"
        lead="Talyx is free. Modules add new kinds of work on top, and you pay for them once."
      />

      <section className={`${GUTTER} pb-32 md:pb-48`}>
        <div className={WIDTH}>
          <ul className="grid gap-4 md:grid-cols-3">
            {PLANS.map(({ name, vignette, backdrop, price, term, detail }, i) => (
              <li
                key={name}
                data-reveal
                style={stagger(i)}
                className={`${CARD} flex flex-col gap-6 p-3 sm:p-3`}
              >
                <Vignette name={vignette} backdrop={backdrop} className="h-44" />
                <div className="flex flex-col gap-6 px-4 pb-5">
                  <h2 className="text-[22px] leading-tight font-semibold text-[var(--color-text-primary)]">
                    {name}
                  </h2>
                  <p
                    className="leading-none font-semibold tracking-[-0.035em] text-[var(--color-text-primary)]"
                    style={STEP.heading}
                  >
                    {price}{' '}
                    <span className="text-[17px] font-medium tracking-normal text-[var(--color-text-secondary)]">
                      {term}
                    </span>
                  </p>
                  <p className="leading-relaxed text-[var(--color-text-secondary)]">{detail}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-8 max-w-[65ch] text-[var(--color-text-secondary)]" style={STEP.small}>
            Prices in US dollars. The checkout shows any tax and the total before you pay. 30-day
            refunds: see the{' '}
            <Link to="/legal/$slug" params={{ slug: 'refund' }} className="underline">
              refund policy
            </Link>
            .
          </p>
        </div>
      </section>
    </>
  )
}
