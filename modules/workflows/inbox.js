// @ts-check
// What the inbox shows: issues filtered and searched, grouped by repo, most recently active first.
import { counted } from './status.js'

/** @typedef {import('./github.js').Issue} Issue */
/** @typedef {'all' | 'assigned' | 'created'} InboxFilter */
/**
 * The inbox's issues from one repo.
 * @typedef {{ repo: string, issues: Issue[] }} RepoGroup
 */

/** @type {InboxFilter[]} */
export const FILTERS = ['all', 'assigned', 'created']

/**
 * How many issues each filter would show, before the search box narrows them.
 * @param {Issue[]} issues
 * @returns {Record<InboxFilter, number>}
 */
export function filterCounts(issues) {
  return {
    all: issues.length,
    assigned: issues.filter((issue) => issue.assigned).length,
    created: issues.filter((issue) => issue.created).length
  }
}

/**
 * Repo groups for a filter and search text; `issues` arrive newest first, and stay in that order.
 * @param {Issue[]} issues
 * @param {{ filter: InboxFilter, query: string }} view
 * @returns {RepoGroup[]}
 */
export function groupInbox(issues, { filter, query }) {
  /** @type {Map<string, RepoGroup>} */
  const groups = new Map()
  for (const issue of issues.filter((issue) => passes(issue, filter) && matches(issue, query))) {
    if (!groups.has(issue.repo)) groups.set(issue.repo, { repo: issue.repo, issues: [] })
    const group = /** @type {RepoGroup} */ (groups.get(issue.repo))
    group.issues.push(issue)
  }
  return [...groups.values()]
}

/**
 * @param {Issue} issue
 * @param {InboxFilter} filter
 */
function passes(issue, filter) {
  return filter === 'all' || issue[filter]
}

/**
 * @param {Issue} issue
 * @param {string} query
 */
function matches(issue, query) {
  const text = query.trim().toLowerCase()
  if (!text) return true
  const number = text.replace(/^#/, '')
  return (
    issue.title.toLowerCase().includes(text) ||
    issue.repo.toLowerCase().includes(text) ||
    String(issue.number) === number
  )
}

/**
 * The picked issues (by url) with `issue` ticked, or unticked when it already was.
 * @param {Record<string, Issue>} picked
 * @param {Issue} issue
 * @returns {Record<string, Issue>}
 */
export function togglePick(picked, issue) {
  const { [issue.url]: was, ...rest } = picked
  return was ? rest : { ...rest, [issue.url]: issue }
}

/**
 * The issues after a refresh: GitHub's list as it is now (new ones in, changed ones updated, ones
 * no longer in your list gone, as closed, reassigned or moved), and what that changes for you: the
 * urls new since the last read, and the picked issues that are gone, unpicked (their titles say
 * which).
 * @param {Issue[]} before
 * @param {Issue[]} now
 * @param {Record<string, Issue>} picked
 * @returns {{ issues: Issue[], added: string[], picked: Record<string, Issue>, unpicked: string[] }}
 */
export function mergeIssues(before, now, picked) {
  const known = new Set(before.map((issue) => issue.url))
  const open = new Map(now.map((issue) => [issue.url, issue]))
  // Each url kept is in `open`, so each value is an issue.
  const kept = /** @type {Record<string, Issue>} */ (
    Object.fromEntries(
      Object.entries(picked).flatMap(([url]) => (open.has(url) ? [[url, open.get(url)]] : []))
    )
  )
  return {
    issues: now,
    added: now.filter((issue) => !known.has(issue.url)).map((issue) => issue.url),
    picked: kept,
    unpicked: Object.values(picked)
      .filter((issue) => !open.has(issue.url))
      .map((issue) => issue.title)
  }
}

/**
 * The issue open in the panel as the refreshed list has it, or null when it is no longer there,
 * so its panel closes and Pick cannot bring back an issue that is gone.
 * @param {Issue | null} open
 * @param {Issue[]} issues
 * @returns {Issue | null}
 */
export function refreshedIssue(open, issues) {
  return open && (issues.find((issue) => issue.url === open.url) ?? null)
}

/**
 * What a refresh changed, shown beside the refresh button and said once to screen readers.
 * @param {{ added: string[], unpicked: string[] }} refresh
 */
export function refreshNote({ added, unpicked }) {
  const parts = []
  if (added.length > 0) parts.push(counted(added.length, 'new issue'))
  if (unpicked.length > 0)
    parts.push(
      `${unpicked.length === 1 ? `“${unpicked[0]}” is` : `${unpicked.length} picked issues are`} no longer in your list, so no longer picked`
    )
  return parts.length > 0 ? parts.join('. ') : 'Up to date'
}
