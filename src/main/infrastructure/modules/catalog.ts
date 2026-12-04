import { z } from 'zod/v4'
import { ModuleIdSchema } from './signing'
import { FEED_SIGNATURE_SUFFIX } from '../updater/feedSignature'

/**
 * Modules ship as files of the latest GitHub release, beside the app's own: `modules.json` lists
 * them, `module-<id>.json` is a bundle and `module-<id>.json.sig` its signature, added by the
 * owner with `npm run sign-release`. The list is only a hint; the signature decides.
 */
const CATALOG_FILE = 'modules.json'

const FETCH_TIMEOUT_MS = 30_000
/** Far above any real module; stops a broken or hostile download from filling memory. */
export const MAX_BUNDLE_BYTES = 20_971_520 // 20 MiB
// Lengths far above any real entry, so a hostile list cannot fill memory or the screen.
const NAME_MAX = 100
const VERSION_MAX = 50
const SIGNATURE_MAX = 200
const CATALOG_MAX_BYTES = 1_048_576 // 1 MiB

const CatalogEntrySchema = z.object({
  id: ModuleIdSchema,
  name: z.string().min(1).max(NAME_MAX),
  version: z.string().max(VERSION_MAX),
  apiVersion: z.number().int().positive()
})

const CatalogSchema = z.object({ modules: z.array(CatalogEntrySchema) })

export type CatalogEntry = z.infer<typeof CatalogEntrySchema>

export interface SignedBundle {
  bytes: Buffer
  signature: string
}

export class CatalogError extends Error {
  override name = 'CatalogError'
}

/** The modules the release at `releaseUrl` offers. */
export async function fetchCatalog(
  fetchFn: typeof fetch,
  releaseUrl: string
): Promise<CatalogEntry[]> {
  const bytes = await readCapped(
    await fetchOk(fetchFn, new URL(CATALOG_FILE, releaseUrl).href),
    CATALOG_MAX_BYTES
  )
  let body: unknown
  try {
    body = JSON.parse(bytes.toString('utf8'))
  } catch {
    throw new CatalogError('The module list is damaged.')
  }
  const parsed = CatalogSchema.safeParse(body)
  if (!parsed.success) throw new CatalogError('The module list is damaged.')
  return parsed.data.modules
}

/** A module's bundle and its signature, unchecked: the host checks them. */
export async function fetchBundle(
  fetchFn: typeof fetch,
  releaseUrl: string,
  id: string
): Promise<SignedBundle> {
  const url = new URL(`module-${id}.json`, releaseUrl).href
  const bytes = await readCapped(await fetchOk(fetchFn, url), MAX_BUNDLE_BYTES)
  const signature = await readCapped(
    await fetchOk(fetchFn, `${url}${FEED_SIGNATURE_SUFFIX}`),
    SIGNATURE_MAX
  )
  return { bytes, signature: signature.toString('utf8') }
}

/** The body, stopped as soon as it passes the cap: a missing or false length is not trusted. */
async function readCapped(response: Response, cap: number): Promise<Buffer> {
  if (Number(response.headers.get('content-length') ?? 0) > cap) throw tooLarge()
  const chunks: Uint8Array[] = []
  let total = 0
  // Leaving the loop early (the throw) cancels the stream.
  for await (const chunk of response.body ?? []) {
    total += chunk.length
    if (total > cap) throw tooLarge()
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function tooLarge(): CatalogError {
  return new CatalogError('The module download is larger than any module can be.')
}

async function fetchOk(fetchFn: typeof fetch, url: string): Promise<Response> {
  let response: Response
  try {
    // GitHub answers a release download with a redirect to its file host.
    response = await fetchFn(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  } catch (error) {
    throw new CatalogError(
      `Talyx could not reach the module download (${error instanceof Error ? error.message : String(error)}).`
    )
  }
  if (!response.ok)
    throw new CatalogError(
      `The module download answered ${response.status} ${response.statusText}.`
    )
  return response
}
