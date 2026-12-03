import { Link } from '@tanstack/react-router'
import { useDocumentTitle } from '../../shared/hooks/useDocumentTitle'
import { featureBySlug, features, type FeatureNav } from '../../shared/data/navigation'
import {
  AppScreenshot,
  CARD,
  GUTTER,
  ItemTitle,
  PageHero,
  SectionHeading,
  stagger,
  WIDTH
} from '../../shared/ui/page'
import { DownloadSection } from '../../widgets/download/DownloadSection'
import type { SceneName } from '../../shared/lib/voxelWorld'
import { backdropAt, Vignette, type VignetteName } from '../../shared/ui/Vignette'

export interface FeaturePoint {
  title: string
  description: string
  /** The diorama over the card, showing what it says. */
  scene: VignetteName
}

interface FeaturePageLayoutProps {
  slug: string
  title: string
  lead: string
  steps: FeaturePoint[]
  benefits: FeaturePoint[]
  stepsHeading?: string
  benefitsHeading?: string
  /** Shown beside the lead instead of the feature's screenshot. */
  figure?: React.ReactNode
}

const RELATED_COUNT = 3

/** Each feature page's world behind its screenshot, so no two neighbours look alike. */
const FEATURE_SCENES: SceneName[] = ['lakes', 'highlands', 'meadow', 'forest', 'dunes']

/** Every feature page: the hero and its screenshot, the steps, the benefits, related features, the download close. */
export function FeaturePageLayout({
  slug,
  title,
  lead,
  steps,
  benefits,
  stepsHeading = 'How it works',
  benefitsHeading = 'Why it helps',
  figure
}: FeaturePageLayoutProps) {
  useDocumentTitle(title)

  const { preview } = featureBySlug(slug)
  const at = features.findIndex((f) => f.slug === slug)
  // The features after this one, wrapping, so each page points somewhere different.
  const related = Array.from(
    { length: RELATED_COUNT },
    (_, n) => features[(at + n + 1) % features.length]
  )

  return (
    <>
      <PageHero title={title} lead={lead}>
        {figure ??
          (preview ? (
            <AppScreenshot
              src={preview}
              alt={`Talyx: ${title}`}
              scene={FEATURE_SCENES[at % FEATURE_SCENES.length] ?? 'meadow'}
            />
          ) : null)}
      </PageHero>
      <HowItWorks heading={stepsHeading} steps={steps} />
      <Benefits heading={benefitsHeading} benefits={benefits} />
      <MoreFeatures related={related} />
      <DownloadSection />
    </>
  )
}

function HowItWorks({ heading, steps }: { heading: string; steps: FeaturePoint[] }) {
  return (
    <section className={`${GUTTER} py-20 md:py-28`}>
      <div className={WIDTH}>
        <SectionHeading>{heading}</SectionHeading>
        <ol className="tint-cycle mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {steps.map((step, i) => (
            <li
              key={step.title}
              data-reveal
              style={stagger(i)}
              className={`${CARD} flex flex-col gap-6 p-4 sm:p-4`}
            >
              <Vignette name={step.scene} backdrop={backdropAt(i)} className="h-40 p-3">
                <span className="tint-accent grid size-9 place-items-center rounded-xl font-mono text-[13px] font-semibold">
                  0{i + 1}
                </span>
              </Vignette>
              <div className="px-2 pb-3">
                <ItemTitle>{step.title}</ItemTitle>
                <p className="mt-2 leading-relaxed text-[var(--color-text-secondary)]">
                  {step.description}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

function Benefits({ heading, benefits }: { heading: string; benefits: FeaturePoint[] }) {
  return (
    <section className={`${GUTTER} py-20 md:py-28`}>
      <div className={WIDTH}>
        <SectionHeading>{heading}</SectionHeading>
        <ul className="mt-12 grid gap-4 md:grid-cols-2">
          {benefits.map((benefit, i) => (
            <li
              key={benefit.title}
              data-reveal
              style={stagger(i % 2)}
              className={`${CARD} grid gap-6 p-4 sm:grid-cols-[240px_1fr] sm:items-center sm:p-4`}
            >
              <Vignette name={benefit.scene} backdrop={backdropAt(i + 1)} className="h-44" />
              <div className="px-2 pb-3 sm:py-3">
                <ItemTitle>{benefit.title}</ItemTitle>
                <p className="mt-2 leading-relaxed text-[var(--color-text-secondary)]">
                  {benefit.description}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function MoreFeatures({ related }: { related: FeatureNav[] }) {
  return (
    <section className={`${GUTTER} py-20 md:py-28`}>
      <div className={WIDTH}>
        <SectionHeading>More of Talyx</SectionHeading>
        <ul className="mt-12 grid gap-4 md:grid-cols-3">
          {related.map((f) => (
            <li key={f.slug} data-reveal>
              <Link
                to="/features/$slug"
                params={{ slug: f.slug }}
                className={`${CARD} group flex h-full flex-col gap-6 transition-colors hover:bg-[var(--color-border)]`}
              >
                {f.preview ? (
                  <img
                    src={f.preview}
                    alt=""
                    width={1100}
                    height={720}
                    loading="lazy"
                    className="w-full rounded-xl"
                  />
                ) : null}
                <div>
                  <span className="block text-[20px] leading-tight font-semibold text-[var(--color-text-primary)] underline-offset-4 group-hover:underline">
                    {f.title}
                  </span>
                  <span className="mt-2 block text-[var(--color-text-secondary)]">
                    {f.shortDescription}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
