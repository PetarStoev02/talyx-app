import { Suspense } from 'react'
import { prerender } from 'react-dom/static'
import { RouterProvider } from '@tanstack/react-router'
import { createMemoryHistory } from '@tanstack/react-router'
import { createAppRouter } from './app/router'
import { CTA_LABEL, MIN_MACOS } from './shared/data/offer'
import { SOURCE_LINK } from './shared/data/navigation'
import { APP_VERSION, LATEST_RELEASE_URL } from './shared/data/release'
import { seoData, type PageMeta } from './shared/data/seo'

export { ROUTES } from './shared/data/routes'

/** What llms.txt links to besides the pages, under the names the site gives them. */
export const LLMS_LINKS = [SOURCE_LINK, { label: CTA_LABEL, href: LATEST_RELEASE_URL }]

/** What an agent asked about Talyx most often needs, under the summary in llms.txt. */
export const LLMS_FACTS = [
  `Current version: ${APP_VERSION}.`,
  `Runs on ${MIN_MACOS} or newer (Apple Silicon and Intel) and on Linux x64 (AppImage and deb). Windows comes later.`,
  'Free and open source under AGPL-3.0-only. No account, no server, no telemetry in the app.',
  'Bots run on the engine, a separate agent backend that first-run setup installs on your computer.',
  'Talyx runs no model of its own: each bot uses a provider you add with an API key, an account sign-in or a custom endpoint.'
]

/**
 * `prerender` resolves every Suspense boundary before it hands back HTML, so
 * the lazily loaded page chunks are in the static output while the
 * browser still downloads only the chunk it needs.
 */
export async function render(url: string): Promise<{ html: string; meta: PageMeta }> {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [url] }))
  await router.load()
  // In the browser the router renders its matches inside a Suspense boundary, on the server
  // without one. This boundary puts the same markers in the HTML, so hydration lines up.
  const { prelude } = await prerender(
    <Suspense fallback={null}>
      <RouterProvider router={router} />
    </Suspense>
  )
  const html = await new Response(prelude).text()
  const meta = seoData[url] ?? seoData['/']
  return { html, meta }
}
