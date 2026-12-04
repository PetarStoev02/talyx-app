// @ts-check
// Where inbox items come from. Each source names itself for the inbox, says which start block its
// items run from, and reads its items through its own login (gh for GitHub). Notion and Linear
// are follow-ups: each is one more entry here, with its own reader.
import { listIssues } from './github.js'

/**
 * The CLIs each source reads through, signed in as the user.
 * @typedef {{ gh: import('./github.js').RunGh }} Logins
 */

/**
 * An inbox item, marked with the source it came from (a key of SOURCES).
 * @typedef {import('./github.js').Issue & { source: string }} InboxItem
 */

/**
 * @typedef {object} Source
 * @property {string} name How the inbox names it.
 * @property {string} start The start block its items run from.
 * @property {(logins: Logins) => Promise<import('./github.js').Issue[]>} read
 */

/** @type {Record<string, Source>} */
export const SOURCES = {
  github: {
    name: 'GitHub',
    start: 'start-github',
    read: (logins) => listIssues(logins.gh)
  }
}

/**
 * Every source's items, each marked with the source it came from.
 * @param {Logins} logins
 * @returns {Promise<InboxItem[]>}
 */
export async function readInbox(logins) {
  const lists = await Promise.all(
    Object.entries(SOURCES).map(async ([source, { read }]) =>
      (await read(logins)).map((item) => ({ ...item, source }))
    )
  )
  return lists.flat()
}
