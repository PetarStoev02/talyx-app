// @ts-check
/**
 * The names main.js registers with ctx.handle and the renderer passes to invoke. Imports nothing,
 * so both sides can import it; tests/channels.test.mjs checks each name has a handler and a caller.
 */
export const CHANNELS = Object.freeze({
  ISSUES: 'issues',
  ISSUE: 'issue',
  PULL: 'pull',
  AVATARS: 'avatars',
  CHECKOUTS: 'checkouts',
  PICK_FOLDER: 'pick-folder',
  WORKFLOWS: 'workflows',
  OPEN_SHOT: 'open-shot',
  SHOT_IMAGE: 'shot-image',
  START: 'start',
  START_TASK: 'start-task',
  MARK_SENDING: 'mark-sending',
  MARK_SENT: 'mark-sent',
  MARK_STOPPING: 'mark-stopping',
  MARK_HANDED: 'mark-handed',
  FINISH_RUN: 'finish-run',
  SYNC_ROUTINES: 'sync-routines',
  ROUTINE_ANSWER: 'routine-answer',
  THREAD: 'thread',
  MARK_SEEN: 'mark-seen',
  REMOVE_RUN: 'remove-run',
  SAVE_WORKFLOW: 'save-workflow',
  DELETE_WORKFLOW: 'delete-workflow',
  TEST_COMMAND: 'test-command',
  CANCEL_TEST_COMMAND: 'cancel-test-command'
})

/** @typedef {(typeof CHANNELS)[keyof typeof CHANNELS]} Channel */

/**
 * The host's contract with the action name narrowed to this module's channels, so a name outside
 * CHANNELS fails tsc. Talyx passes the wider contract types, which these accept.
 * @typedef {(action: Channel, input?: unknown) => Promise<unknown>} Invoke
 * @typedef {{ invoke: Invoke }} PageProps
 * @typedef {Omit<import('talyx-module-host').ModuleContext, 'handle'> & {
 *   handle: (name: Channel, handler: import('talyx-module-host').ModuleHandler) => void
 * }} ModuleContext
 */
