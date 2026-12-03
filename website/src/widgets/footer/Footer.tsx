import { Link } from '@tanstack/react-router'
import { ISSUES_URL, REPO_URL, SECURITY_REPORT_URL } from '../../shared/data/release'
import {
  DOWNLOAD_GROUP,
  PRODUCT_GROUP,
  RESOURCES_GROUP,
  type NavGroup
} from '../../shared/data/navigation'
import { NavAnchor } from '../../shared/ui/NavAnchor'
import { GitHubIcon, TalyxLogo } from '../../shared/ui/icons'
import { ThemeSwitcher } from '../../features/theme/ThemeSwitcher'
import { useTheme } from '../../features/theme/useTheme'

const COLUMNS: NavGroup[] = [
  PRODUCT_GROUP,
  {
    ...RESOURCES_GROUP,
    links: [
      ...RESOURCES_GROUP.links,
      { label: 'Issues on GitHub', href: ISSUES_URL },
      { label: 'Report a security issue', href: SECURITY_REPORT_URL }
    ]
  },
  DOWNLOAD_GROUP
]

const LINK_CLASS =
  'text-[14px] text-[var(--color-text-primary)] transition-opacity hover:opacity-60'

const LEGAL_CLASS = 'hover:text-[var(--color-text-primary)]'

/** A card with the mark, the site map and the name in a voxel world, then the small print. */
export function Footer() {
  const { theme, setTheme } = useTheme()

  return (
    <footer className="mt-auto bg-[var(--color-bg)] px-5 pt-6 pb-6 sm:px-8">
      <div className="mx-auto max-w-[1340px] overflow-hidden rounded-[28px] bg-[var(--color-bg-secondary)]">
        <div className="grid gap-12 p-8 md:grid-cols-12 md:p-12">
          <div className="md:col-span-4">
            <a href="/" className="inline-flex items-center gap-2 text-[var(--color-text-primary)]">
              <TalyxLogo className="size-6" />
              <span className="text-[16px] font-semibold">Talyx</span>
            </a>
            <p className="mt-4 max-w-[30ch] text-[15px] text-[var(--color-text-secondary)]">
              Your bots, in one place. A free desktop app for macOS and Linux.
            </p>
            <a
              href={REPO_URL}
              className="mt-6 inline-flex min-h-9 items-center gap-2 rounded-xl bg-[var(--color-bg)] px-3.5 text-[14px] font-medium text-[var(--color-text-primary)] transition-transform duration-200 hover:-translate-y-0.5"
            >
              <GitHubIcon className="size-4" />
              Source on GitHub
            </a>
          </div>

          <nav
            aria-label="Site map"
            className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 md:col-span-8"
          >
            {COLUMNS.map(({ title, links }) => (
              <div key={title}>
                <h2 className="font-mono text-[12px] tracking-wide text-[var(--color-text-secondary)] lowercase">
                  {title}
                </h2>
                <ul className="mt-4 space-y-2.5">
                  {links.map((link) => (
                    <li key={link.label}>
                      <NavAnchor link={link} className={LINK_CLASS} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        {/* The name filled with a voxel world, as the landing page's "Free." is: the site's sign-off. */}
        <p
          aria-hidden="true"
          className="night-text -mb-[0.2em] bg-[url(/worlds/meadow.svg)] bg-cover bg-clip-text bg-center px-6 text-center text-[clamp(96px,22vw,320px)] leading-none font-black tracking-[-0.06em] text-transparent select-none"
        >
          Talyx
        </p>
      </div>

      <div className="mx-auto mt-4 flex max-w-[1340px] flex-col gap-4 px-2 text-[13px] text-[var(--color-text-secondary)] sm:flex-row sm:items-center sm:justify-between">
        <p>&copy; {__BUILD_YEAR__} Talyx · AGPL-3.0 licensed · Set in Geist</p>
        <div className="flex flex-wrap items-center gap-5">
          <Link to="/legal/$slug" params={{ slug: 'privacy' }} className={LEGAL_CLASS}>
            Privacy
          </Link>
          <Link to="/legal/$slug" params={{ slug: 'terms' }} className={LEGAL_CLASS}>
            Terms
          </Link>
          <Link to="/legal/$slug" params={{ slug: 'refund' }} className={LEGAL_CLASS}>
            Refunds
          </Link>
          <Link to="/pricing" className={LEGAL_CLASS}>
            Pricing
          </Link>
          <a href="/OFL-Geist.txt" className={LEGAL_CLASS}>
            Font licence
          </a>
          <ThemeSwitcher theme={theme} setTheme={setTheme} />
        </div>
      </div>
    </footer>
  )
}
