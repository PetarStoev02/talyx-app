// @ts-check
// Never run or bundled: tsc fails on this file when a module's exports or main side stop matching
// Talyx's module-host contract, or when a channel name outside CHANNELS type-checks.
import * as workflowsPage from '../../workflows/renderer.jsx'
import * as workflowsMain from '../../workflows/main.js'
import { CHANNELS } from '../../workflows/channels.js'

/** @type {import('talyx-module-host').ModuleExports[]} */
export const PAGES = [workflowsPage]

/** @type {import('talyx-module-host').ModuleMain[]} */
export const MAINS = [workflowsMain]

/**
 * @param {import('../../workflows/channels.js').Invoke} invoke
 * @param {import('../../workflows/channels.js').ModuleContext} ctx
 */
export function misspelledChannels(invoke, ctx) {
  invoke(CHANNELS.ISSUES)
  // @ts-expect-error: a key CHANNELS does not have
  invoke(CHANNELS.ISUES)
  // @ts-expect-error: a name that is not a channel
  invoke('isues')
  // @ts-expect-error: a handler for a name that is not a channel
  ctx.handle('isues', () => null)
}
