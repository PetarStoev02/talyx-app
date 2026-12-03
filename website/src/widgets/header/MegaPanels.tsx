import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { features, INSTALLER_LINKS, resources } from '../../shared/data/navigation'
import { MIN_MACOS } from '../../shared/data/offer'
import { APP_VERSION, REPO_URL } from '../../shared/data/release'
import { NavAnchor } from '../../shared/ui/NavAnchor'
import { backdropAt, Vignette, type VignetteName } from '../../shared/ui/Vignette'

// The header's menus: a card per page, each with the diorama its page uses, as the site's cards do.

const CARD =
  'group flex h-full flex-col gap-3 rounded-2xl p-2 transition-colors duration-150 hover:bg-[var(--color-bg-secondary)] focus-visible:bg-[var(--color-bg-secondary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-text-primary)]'

function CardBody({
  scene,
  index,
  title,
  description
}: {
  scene: VignetteName
  index: number
  title: string
  description: string
}) {
  return (
    <>
      <Vignette name={scene} backdrop={backdropAt(index)} className="h-24" />
      <span className="px-1 pb-1">
        <span className="block text-[15px] font-semibold text-[var(--color-text-primary)] underline-offset-4 group-hover:underline">
          {title}
        </span>
        <span className="mt-0.5 block text-[13px] leading-snug text-[var(--color-text-secondary)]">
          {description}
        </span>
      </span>
    </>
  )
}

export function ProductPanel() {
  return (
    <ul className="grid grid-cols-4 gap-2">
      {features.map((feature, i) => (
        <li key={feature.slug}>
          <Link to="/features/$slug" params={{ slug: feature.slug }} className={CARD}>
            <CardBody
              scene={feature.scene}
              index={i}
              title={feature.title}
              description={feature.shortDescription}
            />
          </Link>
        </li>
      ))}
      <li>
        <a
          href={REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-full flex-col justify-end gap-2 rounded-2xl bg-[var(--color-bg-secondary)] p-5 transition-colors hover:bg-[var(--color-border)]"
        >
          <span className="text-[22px] leading-tight font-semibold tracking-tight text-[var(--color-text-primary)]">
            Free, and open source.
          </span>
          <span className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--color-text-secondary)]">
            Read the source on GitHub <ArrowRight className="size-3.5" />
          </span>
        </a>
      </li>
    </ul>
  )
}

export function ResourcesPanel() {
  return (
    <div className="grid grid-cols-4 gap-2">
      <ul className="col-span-3 grid grid-cols-3 gap-2">
        {resources.map((resource, i) => (
          <li key={resource.to}>
            <Link to={resource.to} className={CARD}>
              <CardBody
                scene={resource.scene}
                index={i}
                title={resource.title}
                description={resource.shortDescription}
              />
            </Link>
          </li>
        ))}
      </ul>
      <div className="flex flex-col rounded-2xl bg-[var(--color-text-primary)] p-5 text-[var(--color-bg)]">
        <p className="text-[22px] leading-tight font-semibold tracking-tight">Download Talyx.</p>
        <p className="mt-1 text-[13px] opacity-75">
          Version {APP_VERSION}, for {MIN_MACOS} or newer and Linux x64. Windows comes later.
        </p>
        <ul className="mt-auto grid grid-cols-2 gap-1.5 pt-4">
          {INSTALLER_LINKS.map((link) => (
            <li key={link.label}>
              <NavAnchor
                link={link}
                className="flex min-h-9 items-center rounded-xl bg-[var(--color-bg)] px-3 py-1.5 text-[13px] leading-tight font-semibold text-[var(--color-text-primary)] transition-transform duration-200 hover:-translate-y-0.5 focus-visible:-translate-y-0.5 active:translate-y-0"
              />
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
