import type { KeyObject } from 'node:crypto'
import { join } from 'node:path'
import { compileFunction } from 'node:vm'
import {
  MODULE_API_VERSION,
  MODULE_SCHEME,
  type AvailableModule,
  type ModuleStatus,
  type ModulesState
} from '@contract/modules'
import type { ModuleContext, ModuleHandler, ModuleLog, ModuleMain } from '@contract/moduleHost'
import { ModuleActionSchema } from '@contract/channels'
import { fetchBundle, fetchCatalog } from './catalog'
import {
  installedIds,
  readInstalled,
  remove,
  stage,
  swapIn,
  type InstalledFiles
} from './moduleFiles'
import { ModuleIdSchema, readBundle, type ModuleBundle } from './signing'

const CONTENT_TYPES: Record<string, string> = {
  'renderer.js': 'text/javascript',
  'style.css': 'text/css'
}
/** A module's activate or deactivate past this counts as failed, so one module never stalls the rest. */
const LIFECYCLE_TIMEOUT_MS = 10_000
const SECOND_MS = 1000
/** In userData: one folder per installed module. */
const MODULES_FOLDER = 'modules'

export class ModuleError extends Error {
  override name = 'ModuleError'
}

class ModuleTimeoutError extends ModuleError {
  override name = 'ModuleTimeoutError'
}

export interface ModuleHostDeps {
  /** userData: modules live in modules/<id>/, their data in module-data/<id>/. */
  root: string
  /** The key every module bundle must be signed with. */
  key: KeyObject
  fetch: typeof fetch
  /** Where the release's module files are: modules.json, module-<id>.json and its .sig. */
  releaseUrl: string
  engineHttp: (request: unknown) => Promise<unknown>
  /** Opens the folder chooser with this title; resolves to the folder, or null if cancelled. */
  pickFolder: (title: string) => Promise<string | null>
  log: ModuleLog
  publish: (state: ModulesState) => void
}

interface Loaded {
  name: string
  version: string
  status: ModuleStatus
  problem: string | null
  bundle: ModuleBundle | null
  handlers: Map<string, ModuleHandler>
  deactivate: (() => unknown) | null
  /** Its start timed out: whatever it still does reaches nothing (no actions, no engine). */
  retired: boolean
}

export type ModuleHost = ReturnType<typeof createModuleHost>

/**
 * Installs, loads and runs modules. Nothing runs that the key did not sign: the signature is
 * checked on install and again on every load, so a file changed or dropped into userData by
 * anything else is refused.
 */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function createModuleHost(deps: ModuleHostDeps) {
  const loaded = new Map<string, Loaded>()
  /** Talyx is quitting: nothing starts any more, and a start already under way is undone. */
  let stopped = false
  // Every change to what is installed runs here, one after another, so two installs or an
  // install and an uninstall never interleave.
  let queue: Promise<unknown> = Promise.resolve()

  function state(): ModulesState {
    const modules = [...loaded]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, { name, version, status, problem, bundle }]) => ({
        id,
        name,
        version,
        status,
        problem,
        styled: !!bundle?.files['style.css']
      }))
    return { modules }
  }

  /** After startup, with the window already open: every installed module. */
  function start(): Promise<ModulesState> {
    return serial(async () => {
      for (const id of await installedModuleIds()) await load(id)
      return changed()
    })
  }

  async function available(): Promise<AvailableModule[]> {
    const catalog = await fetchCatalog(deps.fetch, deps.releaseUrl)
    return catalog.map(({ id, name, version, apiVersion }) => ({
      id,
      name,
      version,
      compatible: apiVersion === MODULE_API_VERSION
    }))
  }

  /** Install or update: download, check the signature, swap the folder in whole, load. */
  function install(id: string): Promise<ModulesState> {
    return serial(async () => {
      const { files, bundle } = await download(id)
      const dir = moduleDir(id)
      await stage(dir, files)
      await unload(id)
      try {
        await swapIn(dir)
        deps.log.info(`[Modules] Installed ${id} ${bundle.version}`)
      } finally {
        // The new version, or the old one back after a failed swap.
        await load(id)
        deps.publish(state())
      }
      return state()
    })
  }

  /**
   * On quit: give every module its deactivate, best effort. Not queued behind an install, which
   * could outlast the quit; that install's module is stopped as soon as its start finishes.
   */
  function stopAll(): Promise<void> {
    stopped = true
    return unloadAll()
  }

  /** Removes the module's code; its data folder stays, so a reinstall picks up where it was. */
  function uninstall(id: string): Promise<ModulesState> {
    return serial(async () => {
      await unload(id)
      await remove(moduleDir(id))
      deps.log.info(`[Modules] Uninstalled ${id}`)
      return changed()
    })
  }

  async function invoke(id: string, name: string, input: unknown): Promise<unknown> {
    const handler = running(id)?.handlers.get(name)
    if (!handler) throw new ModuleError(`The module has no "${name}" action.`)
    return handler(input)
  }

  /** A running module's file for the page, or null (unknown module, file or not running). */
  function file(id: string, name: string): { body: string; type: string } | null {
    const files = running(id)?.bundle?.files
    if (!files || !Object.hasOwn(CONTENT_TYPES, name) || !Object.hasOwn(files, name)) return null
    const body = files[name as keyof ModuleBundle['files']]
    return body === undefined ? null : { body, type: CONTENT_TYPES[name]! }
  }

  function serial<T>(change: () => Promise<T>): Promise<T> {
    const run = queue.then(change)
    queue = run.catch(() => undefined)
    return run
  }

  function running(id: string): Loaded | null {
    const module = loaded.get(id)
    return module?.status === 'running' ? module : null
  }

  async function download(id: string): Promise<{ files: InstalledFiles; bundle: ModuleBundle }> {
    const { bytes, signature } = await fetchBundle(deps.fetch, deps.releaseUrl, id)
    const bundle = readBundle(bytes, signature, deps.key)
    if (bundle.id !== id) throw new ModuleError('The download is a different module.')
    if (bundle.apiVersion !== MODULE_API_VERSION)
      throw new ModuleError('This module needs a different version of Talyx.')
    // The signature proves who built a bundle, not that it is current: an old signed one served
    // again must not replace a newer install.
    const installed = await installedVersion(id)
    if (installed && isOlderVersion(bundle.version, installed))
      throw new ModuleError('The download is older than the installed version.')
    return { files: { bytes, signature }, bundle }
  }

  /**
   * The installed version, also of a copy that did not load (its signature or start failed), so
   * such a copy cannot be replaced by an older one either. Read without the signature check: the
   * number only ever refuses a download, and Uninstall clears it.
   */
  async function installedVersion(id: string): Promise<string | null> {
    const running = loaded.get(id)?.bundle?.version
    if (running) return running
    try {
      const files = await readInstalled(moduleDir(id))
      const version: unknown = files && JSON.parse(files.bytes.toString('utf8')).version
      return typeof version === 'string' ? version : null
    } catch {
      // Unreadable or not JSON: nothing installed that a version could be read from.
      return null
    }
  }

  /** A modules folder that cannot be listed loads nothing; the app still starts. */
  async function installedModuleIds(): Promise<string[]> {
    try {
      const ids = await installedIds(join(deps.root, MODULES_FOLDER))
      return ids.filter((id) => ModuleIdSchema.safeParse(id).success)
    } catch (error) {
      deps.log.error('[Modules] The installed modules could not be listed:', error)
      return []
    }
  }

  async function load(id: string): Promise<void> {
    if (stopped) return
    let files: InstalledFiles | null
    try {
      files = await readInstalled(moduleDir(id))
    } catch (error) {
      loaded.set(id, { ...blankModule(id), problem: errorMessage(error) })
      deps.log.error(`[Modules] ${id} could not be read:`, error)
      return
    }
    if (!files) return
    loaded.set(id, await startModule(id, files))
    if (stopped) await unload(id)
  }

  async function startModule(id: string, files: InstalledFiles): Promise<Loaded> {
    const module = blankModule(id)
    try {
      const bundle = readBundle(files.bytes, files.signature, deps.key)
      if (bundle.id !== id) throw new ModuleError('The installed files are a different module.')
      Object.assign(module, { bundle, name: bundle.name, version: bundle.version })
      if (bundle.apiVersion !== MODULE_API_VERSION)
        return {
          ...module,
          status: 'incompatible',
          problem: 'This version needs a different version of Talyx.'
        }
      const main = runMain(id, bundle)
      module.deactivate = main.deactivate ?? null
      const started = Promise.resolve().then(() => main.activate?.(contextFor(id, module)))
      await withinTimeout(started, 'start').catch((error: unknown) => {
        if (error instanceof ModuleTimeoutError) retireWhenSettled(id, module, started)
        throw error
      })
      module.status = 'running'
      deps.log.info(`[Modules] Started ${id} ${bundle.version}`)
    } catch (error) {
      module.problem = errorMessage(error)
      deps.log.error(`[Modules] ${id} did not start:`, error)
    }
    return module
  }

  /**
   * A start that timed out may still finish later and start things. It is cut off from the engine
   * at once (its actions are already unreachable: it never counts as running), and its deactivate
   * runs once that start settles, whatever happened to the module since, even after a reinstall.
   */
  function retireWhenSettled(id: string, module: Loaded, started: Promise<unknown>): void {
    const stop = module.deactivate
    module.retired = true
    module.deactivate = null
    void started
      .catch(() => undefined)
      .then(() => stop?.())
      .catch((error: unknown) => deps.log.warn(`[Modules] ${id} did not stop cleanly:`, error))
  }

  async function unload(id: string): Promise<void> {
    const module = loaded.get(id)
    loaded.delete(id)
    try {
      await withinTimeout(
        Promise.resolve().then(() => module?.deactivate?.()),
        'stop'
      )
    } catch (error) {
      // Its handlers are gone either way; a failed cleanup must not block an update.
      deps.log.warn(`[Modules] ${id} did not stop cleanly:`, error)
    }
  }

  async function unloadAll(): Promise<void> {
    for (const id of [...loaded.keys()]) await unload(id)
  }

  function contextFor(id: string, module: Loaded): ModuleContext {
    return {
      dataDir: join(deps.root, 'module-data', id),
      handle: (name, handler) => {
        if (!ModuleActionSchema.safeParse(name).success)
          throw new ModuleError(`"${name}" is not a valid action name.`)
        module.handlers.set(name, handler)
      },
      engine: {
        http: (request) =>
          module.retired
            ? Promise.reject(new ModuleError('The module was stopped.'))
            : deps.engineHttp(request)
      },
      pickFolder: (options) =>
        module.retired
          ? Promise.reject(new ModuleError('The module was stopped.'))
          : deps.pickFolder(folderTitle(options?.title)),
      log: deps.log
    }
  }

  function moduleDir(id: string): string {
    return join(deps.root, MODULES_FOLDER, id)
  }

  function changed(): ModulesState {
    const next = state()
    deps.publish(next)
    return next
  }

  return {
    state,
    start,
    available,
    install,
    uninstall,
    invoke,
    file,
    stopAll
  }
}

function blankModule(id: string): Loaded {
  return {
    name: id,
    version: '',
    status: 'failed',
    problem: null,
    bundle: null,
    handlers: new Map(),
    deactivate: null,
    retired: false
  }
}

/** A module's own start or stop, given up on after LIFECYCLE_TIMEOUT_MS. */
async function withinTimeout(work: Promise<unknown>, verb: 'start' | 'stop'): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const seconds = LIFECYCLE_TIMEOUT_MS / SECOND_MS
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new ModuleTimeoutError(`The module did not ${verb} within ${seconds} seconds.`)),
      LIFECYCLE_TIMEOUT_MS
    )
  })
  try {
    await Promise.race([work, timeout])
  } finally {
    clearTimeout(timer)
  }
}

const DEFAULT_FOLDER_TITLE = 'Choose a folder'
const MAX_FOLDER_TITLE = 200

/** A module names the chooser; anything that is not a short string gets the plain title. */
function folderTitle(title: unknown): string {
  return typeof title === 'string' && title.trim() && title.length <= MAX_FOLDER_TITLE
    ? title.trim()
    : DEFAULT_FOLDER_TITLE
}

/** Compares x.y.z; a pre-release suffix is ignored, so 1.0.0-beta counts as 1.0.0. */
function isOlderVersion(candidate: string, installed: string): boolean {
  const parts = (version: string): number[] => version.split('-')[0]!.split('.').map(Number)
  const [a, b] = [parts(candidate), parts(installed)]
  const differs = a.findIndex((part, index) => part !== b[index])
  return differs !== -1 && a[differs]! < b[differs]!
}

/**
 * Runs a module's main.js as a CommonJS body. It may require Node's built-ins only: anything else
 * it needs is bundled into it, and Talyx's own modules (and electron) reach it only through the
 * context.
 */
function runMain(id: string, bundle: ModuleBundle): ModuleMain {
  const code = bundle.files['main.js']
  if (code === undefined) return {}
  const module = { exports: {} as ModuleMain }
  const requireBuiltin = (name: string): unknown => {
    const builtin = process.getBuiltinModule(name)
    if (!builtin)
      throw new ModuleError(`A module can only require Node's built-ins, not "${name}".`)
    return builtin
  }
  const body = compileFunction(code, ['module', 'exports', 'require'], {
    filename: `${MODULE_SCHEME}://${id}/main.js`
  })
  body(module, module.exports, requireBuiltin)
  return module.exports
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
