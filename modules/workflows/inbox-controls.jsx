// @ts-check
import { useMemo, useRef } from 'react'
import { EmptyState } from './empty.jsx'
import { Failure } from './failure.jsx'
import { Icon } from './icons.jsx'
import { FILTERS, filterCounts } from './inbox.js'
import { Reveal } from './motion.jsx'
import { SOURCES } from './sources.js'

/** @typedef {import('./github.js').Issue} Issue */

/** @type {Record<string, string>} */
const FILTER_LABELS = { all: 'All', assigned: 'Assigned', created: 'Created' }

/**
 * The search box, the All / Assigned / Created filters with how many each would show, and where
 * the issues come from, to read again.
 * @param {{
 *   issues: Issue[],
 *   query: string,
 *   onQuery: (query: string) => void,
 *   filter: import('./inbox.js').InboxFilter,
 *   onFilter: (filter: import('./inbox.js').InboxFilter) => void,
 *   refresh: import('./page-state.js').Refresh | null,
 *   onRefresh: () => void
 * }} props
 */
export function InboxControls({ issues, query, onQuery, filter, onFilter, refresh, onRefresh }) {
  const counts = useMemo(() => filterCounts(issues), [issues])
  const refreshing = refresh?.state === 'refreshing'
  return (
    <>
      <SearchField query={query} onQuery={onQuery} />
      <div className="wf-filters" role="group" aria-label="Filter issues">
        {FILTERS.map((name) => (
          <button
            key={name}
            type="button"
            className="wf-filter"
            aria-pressed={filter === name}
            onClick={() => onFilter(name)}
          >
            {FILTER_LABELS[name]} <span className="wf-count">{counts[name]}</span>
          </button>
        ))}
        {/* What the last refresh changed, beside the button; said once, politely. */}
        <span className="wf-refresh-note" role="status">
          {refresh?.state === 'done' ? refresh.note : ''}
        </span>
        <button
          type="button"
          className="wf-refresh"
          aria-label={`Read your ${SOURCES.github.name} issues again`}
          aria-busy={refreshing || undefined}
          disabled={refreshing}
          onClick={onRefresh}
        >
          <span className="wf-refresh-word">{SOURCES.github.name}</span>
          <Icon name="refresh" />
          <span className="wf-refreshing">Refreshing…</span>
        </button>
      </div>
      <Reveal value={refresh?.state === 'failed' && refresh}>
        {(/** @type {{ message: string }} */ failed) => (
          <Failure
            title={`Talyx could not read your ${SOURCES.github.name} issues.`}
            notes={[failed.message]}
            onRetry={onRefresh}
          />
        )}
      </Reveal>
    </>
  )
}

/**
 * The repo's first letter or digit (`.github` gives G).
 * @param {string} repo owner/name
 */
export function repoInitial(repo) {
  return (repo.split('/')[1].match(/[a-z0-9]/i)?.[0] ?? '?').toUpperCase()
}

/**
 * The search box, with Talyx's own clear button in place of the browser's blue one.
 * @param {{ query: string, onQuery: (query: string) => void }} props
 */
function SearchField({ query, onQuery }) {
  const input = useRef(/** @type {HTMLInputElement | null} */ (null))
  return (
    <div className="wf-search-field">
      <input
        ref={input}
        className="wf-search"
        type="search"
        placeholder="Search issues"
        aria-label="Search issues"
        value={query}
        onChange={(event) => onQuery(event.target.value)}
      />
      {query && (
        <button
          type="button"
          className="wf-search-clear"
          aria-label="Clear search"
          onClick={() => {
            onQuery('')
            input.current?.focus()
          }}
        >
          <Icon name="x" />
        </button>
      )}
    </div>
  )
}

/**
 * Why the inbox shows nothing, and the way back to issues: refresh, clear the search, show all.
 * @param {{
 *   issues: Issue[],
 *   filter: import('./inbox.js').InboxFilter,
 *   query: string,
 *   onShowAll: () => void,
 *   onClearSearch: () => void,
 *   onRefresh: () => void
 * }} props
 */
export function InboxEmpty({ issues, filter, query, onShowAll, onClearSearch, onRefresh }) {
  if (issues.length === 0)
    return (
      <EmptyState
        icon="inbox"
        title="No open issues"
        action={{ label: 'Refresh', onClick: onRefresh }}
      >
        Issues assigned to you or opened by you on GitHub show up here.
      </EmptyState>
    )
  if (query)
    return (
      <EmptyState
        icon="search"
        title={`No issues match “${query}”`}
        action={{ label: 'Clear search', onClick: onClearSearch }}
      >
        Search looks at titles, repos and issue numbers.
      </EmptyState>
    )
  return (
    <EmptyState
      icon="filter"
      title={
        filter === 'assigned' ? 'No issues are assigned to you' : 'No open issues created by you'
      }
      action={{ label: 'Show all issues', onClick: onShowAll }}
    />
  )
}
