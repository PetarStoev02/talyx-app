import { app, BrowserWindow, dialog, protocol } from 'electron'
import log from 'electron-log'
import { MODULE_SCHEME, type AvailableModule, type ModulesState } from '@contract/modules'
import { createModuleHost } from '../modules/moduleHost'
import { ModuleIdSchema } from '../modules/signing'
import { UPDATE_FEED_KEY } from '../updater/feedSignature'
import { LATEST_RELEASE_DOWNLOAD } from '../updater/releaseCheck'
import { is } from '../../lib/electronUtils'
import { engineHttp } from './engine.ipc'
import { EngineHttpRequestSchema, ModuleActionSchema, type EventChannels } from '@contract/channels'
import { handle, sendEvent } from './handle'
import { validateInput } from './validation'
import { HTTP_STATUS } from '../httpStatus'

/** The modules for every window; index.ts starts it and serves its files. */
export const modules = createModuleHost({
  root: app.getPath('userData'),
  // The owner signs modules with the same key as the update feeds: both are code every Talyx runs.
  key: UPDATE_FEED_KEY,
  fetch,
  // A dev run can install from a folder served on localhost; the signature check stays the same.
  releaseUrl: (is.dev && process.env['TALYX_MODULES_URL']) || LATEST_RELEASE_DOWNLOAD,
  // Module code is signed, but its requests take the same checks as the page's.
  engineHttp: (request) => engineHttp(validateInput(EngineHttpRequestSchema, request)),
  pickFolder: async (title) => {
    const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    // macOS's open panel ignores `title` and shows `message`, so both carry it.
    const options = { title, message: title, properties: ['openDirectory' as const] }
    const picked = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    return picked.canceled ? null : (picked.filePaths[0] ?? null)
  },
  log,
  publish: (state) => broadcast('modules:state', state)
})

export function registerModulesIpc(): void {
  handle('modules:state', (): ModulesState => modules.state())
  handle('modules:available', (): Promise<AvailableModule[]> => modules.available())
  handle(
    'modules:install',
    (_event, rawId: unknown): Promise<ModulesState> =>
      modules.install(validateInput(ModuleIdSchema, rawId))
  )
  handle(
    'modules:uninstall',
    (_event, rawId: unknown): Promise<ModulesState> =>
      modules.uninstall(validateInput(ModuleIdSchema, rawId))
  )
  handle(
    'modules:invoke',
    (_event, rawId: unknown, rawAction: unknown, input: unknown): Promise<unknown> =>
      modules.invoke(
        validateInput(ModuleIdSchema, rawId),
        validateInput(ModuleActionSchema, rawAction),
        input
      )
  )
}

/**
 * Serves a running module's page files (talyx-module://<id>/renderer.js) from the verified bundle
 * in memory, never from disk, so what the page runs is what passed the signature check.
 */
export function serveModuleFiles(): void {
  protocol.handle(MODULE_SCHEME, (request) => {
    const url = new URL(request.url)
    const file = modules.file(url.hostname, url.pathname.slice(1))
    if (!file) return new Response(null, { status: HTTP_STATUS.notFound })
    // The page imports it as a module script from another origin (app:// or the dev server).
    // Never cached: the files come from memory anyway, and a cached stylesheet would outlive a
    // reinstall of the same version.
    return new Response(file.body, {
      headers: {
        'Content-Type': file.type,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store'
      }
    })
  })
}

function broadcast(channel: 'modules:state', ...args: EventChannels['modules:state']): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.webContents.isDestroyed()) sendEvent(win.webContents, channel, ...args)
  }
}
