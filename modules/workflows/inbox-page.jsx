// @ts-check
import { useMemo, useState } from 'react'
import { Failure } from './failure.jsx'
import { Icon } from './icons.jsx'
import { groupInbox } from './inbox.js'
import { useAvatars } from './hooks/use-avatars.js'
import { useLoadIssues } from './hooks/use-load-issues.js'
import { InboxControls, InboxEmpty, repoInitial } from './inbox-controls.jsx'
import { IssueView } from './issue-view.jsx'
import { Reveal } from './motion.jsx'
import { InboxSkeleton } from './loading.jsx'
import {
  clearPicked,
  closeIssue,
  closeTask,
  hostCreates,
  noteStarted,
  openInboxRun,
  openIssue,
  openRun,
  openSection,
  refreshIssues,
  reloadIssues,
  setBoard,
  setComposing,
  togglePanelHidden,
  togglePicked,
  usePageState
} from './page-state.js'
import { PillHead, SplitPage } from './panel.jsx'
import { RunCard } from './run-card.jsx'
import { RunDetail } from './run-detail.jsx'
import { StartIssues, StartedNote } from './start-form.jsx'
import { waitsOnYou } from './status.js'
import { NewTasks } from './task-runs.jsx'

/** @typedef {import('./channels.js').Invoke} Invoke */
/** @typedef {import('./page-state.js').Board} Board */
/** @typedef {import('./page-state.js').BoardRun} BoardRun */
/** @typedef {import('./github.js').Issue} Issue */
/** @typedef {import('./panel.jsx').Panel} Panel */

/**
 * The Inbox, where every task starts: one column with the tasks that need you from every
 * workflow, then your GitHub issues by repo, to tick and start together. What you open (the
 * picked issues, New task, an issue, a task) shows in the panel on the right.
 * @param {{ board: Board, invoke: Invoke }} props
 */
export function InboxPage({ board, invoke }) {
  const { statuses, panelHidden } = usePageState()
  useLoadIssues(invoke)
  const waiting = board.runs.filter((run) => waitsOnYou(statuses[run.issue]))
  const kept = useInboxPanel(board, invoke)
  const panel = panelHidden ? null : kept
  // The pill hides what the panel shows and brings it back; with nothing to show it has no chevron.
  const toggle = kept ? { open: Boolean(panel), onToggle: togglePanelHidden } : undefined
  return (
    <SplitPage head={<InboxHead toggle={toggle} />} panel={panel}>
      <div className="wf-inbox-body">
        <section className="wf-inbox-main" aria-label="Inbox">
          <div className="wf-column">
            <IssueList
              board={board}
              invoke={invoke}
              above={<NeedsYou runs={waiting} board={board} />}
            />
          </div>
        </section>
      </div>
    </SplitPage>
  )
}

/**
 * The Inbox's header. On a Talyx whose sidebar + cannot make a task, it offers New task.
 * @param {{ toggle: { open: boolean, onToggle: () => void } | undefined }} props
 */
function InboxHead({ toggle }) {
  return (
    <PillHead mark={<Icon name="inbox" />} name="Inbox" toggle={toggle}>
      {!hostCreates() && (
        <button
          type="button"
          className="wf-button wf-button-quiet"
          onClick={() => setComposing(true)}
        >
          New task
        </button>
      )}
    </PillHead>
  )
}

/**
 * The tasks waiting on you, from every workflow; one opens in the panel to answer.
 * @param {{ runs: BoardRun[], board: Board }} props
 */
function NeedsYou({ runs, board }) {
  const { run: chosen, statuses } = usePageState()
  if (runs.length === 0) return null
  const names = new Map(board.workflows.map((workflow) => [workflow.id, workflow.name]))
  return (
    <div className="wf-run-cards">
      <h3 className="wf-heading">
        <span>Needs you</span>
        <span className="wf-count">{runs.length}</span>
      </h3>
      {runs.map((run) => (
        <RunCard
          key={run.issue}
          run={run}
          status={statuses[run.issue]}
          letter={run.letter}
          workflowName={names.get(run.workflowId) ?? run.workflow.name}
          selected={run.issue === chosen}
          onOpen={() => openInboxRun(run.issue)}
        />
      ))}
    </div>
  )
}

/**
 * What the panel holds, and how it closes: New task, a task that needs you, an issue, the picked
 * issues to start, or what the last Start started; null when nothing is open.
 * @param {Board} board
 * @param {Invoke} invoke
 * @returns {Panel | null}
 */
function useInboxPanel(board, invoke) {
  const { composing, run: chosen, issue, picked, started, statuses } = usePageState()
  const run = board.runs.find((candidate) => candidate.issue === chosen)
  const issues = Object.values(picked)
  if (composing)
    return {
      label: 'New task',
      close: () => setComposing(false),
      content: <NewTasks board={board} invoke={invoke} />
    }
  if (run)
    return {
      label: 'Task',
      close: closeTask,
      content: (
        <RunDetail
          key={run.issue}
          run={run}
          status={statuses[run.issue]}
          board={board}
          invoke={invoke}
        />
      )
    }
  if (issue)
    return {
      label: 'Issue',
      close: closeIssue,
      content: (
        <IssueView
          key={issue.url}
          issue={issue}
          board={board}
          invoke={invoke}
          onBoard={setBoard}
          onShowWorkflow={openSection}
        />
      )
    }
  if (issues.length > 0)
    return {
      label: 'Start tasks',
      close: clearPicked,
      content: (
        <aside className="wf-detail" aria-label="Start tasks">
          <StartIssues issues={issues} board={board} invoke={invoke} onShowWorkflow={openSection} />
        </aside>
      )
    }
  if (started)
    return {
      label: 'Started tasks',
      close: () => noteStarted(null),
      content: <StartedNote started={started} board={board} onShowWorkflow={openSection} />
    }
  return null
}

/**
 * The issues from GitHub: loading, failed, or the list. `above` (the tasks that need you) scrolls
 * with them, under the search and filters.
 * @param {{ board: Board, invoke: Invoke, above: React.ReactNode }} props
 */
function IssueList({ board, invoke, above }) {
  const { issues } = usePageState()
  if (issues.state === 'loading')
    return (
      <InboxScroll>
        {above}
        <InboxSkeleton />
      </InboxScroll>
    )
  if (issues.state === 'failed')
    return (
      <InboxScroll>
        {above}
        <Failure
          title="Talyx could not read your GitHub issues."
          notes={[issues.message]}
          onRetry={() => reloadIssues(invoke)}
        />
      </InboxScroll>
    )
  return <IssueGroups issues={issues.value} board={board} invoke={invoke} above={above} />
}

/**
 * The part of the Inbox's column that scrolls, fading at an edge with more beyond it.
 * @param {{ className?: string, children: React.ReactNode }} props
 */
function InboxScroll({ className = '', children }) {
  return <div className={`wf-inbox-scroll wf-scroll-fade ${className}`}>{children}</div>
}

/**
 * The issues read, by repo, under the pinned search and filters.
 * @param {{ issues: Issue[], board: Board, invoke: Invoke, above: React.ReactNode }} props
 */
function IssueGroups({ issues, board, invoke, above }) {
  const { refresh } = usePageState()
  const [filter, setFilter] = useState(/** @type {import('./inbox.js').InboxFilter} */ ('all'))
  const [query, setQuery] = useState('')
  const avatars = useAvatars(issues, invoke)
  const read = () => refreshIssues(invoke)
  const groups = useMemo(() => groupInbox(issues, { filter, query }), [issues, filter, query])
  return (
    <>
      {/* Pinned over the list: search, filters and refresh never scroll away. */}
      <div className="wf-inbox-controls wf-arrive">
        <InboxControls
          issues={issues}
          query={query}
          onQuery={setQuery}
          filter={filter}
          onFilter={setFilter}
          refresh={refresh}
          onRefresh={read}
        />
      </div>
      <InboxScroll className="wf-arrive">
        {above}
        {groups.length > 0 && (
          <h3 className="wf-heading">
            <span>Issues</span>
            <span className="wf-count">
              {groups.reduce((sum, group) => sum + group.issues.length, 0)}
            </span>
          </h3>
        )}
        {groups.length === 0 && (
          <InboxEmpty
            issues={issues}
            filter={filter}
            query={query.trim()}
            onShowAll={() => setFilter('all')}
            onClearSearch={() => setQuery('')}
            onRefresh={read}
          />
        )}
        <RepoGroups groups={groups} avatars={avatars} board={board} />
      </InboxScroll>
    </>
  )
}

/**
 * The issues by repo; the workflow and folder each starts in show in the Start panel.
 * @param {{
 *   groups: import('./inbox.js').RepoGroup[],
 *   avatars: Record<string, string>,
 *   board: Board
 * }} props
 */
function RepoGroups({ groups, avatars, board }) {
  const runByUrl = new Map(board.runs.map((run) => [run.url, run]))
  return groups.map((group) => (
    <RepoGroup
      key={group.repo}
      group={group}
      avatar={avatars[group.repo.split('/')[0]]}
      runByUrl={runByUrl}
    />
  ))
}

const ISSUES_SHOWN = 3

/**
 * @param {{
 *   group: import('./inbox.js').RepoGroup,
 *   avatar: string | undefined,
 *   runByUrl: Map<string | null, BoardRun>
 * }} props
 */
function RepoGroup({ group, avatar, runByUrl }) {
  const { issue: open, picked, refresh } = usePageState()
  // null until the head is pressed: open, without growing in as the page loads.
  const [toggled, setExpanded] = useState(/** @type {boolean | null} */ (null))
  const expanded = toggled ?? true
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? group.issues : group.issues.slice(0, ISSUES_SHOWN)
  return (
    <div className="wf-repo">
      <button
        type="button"
        className="wf-repo-head"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <svg className="wf-chevron" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m9 6 6 6-6 6" />
        </svg>
        {avatar ? (
          <img className="wf-avatar" src={avatar} alt="" />
        ) : (
          <span className="wf-avatar" aria-hidden="true">
            {repoInitial(group.repo)}
          </span>
        )}
        <span className="wf-repo-name">{group.repo.split('/')[1]}</span>
        <span className="wf-count">{group.issues.length}</span>
      </button>
      <Reveal value={expanded} className={toggled === null ? 'wf-reveal-no-appear' : ''}>
        {() => (
          <>
            <ul className="wf-issues">
              {shown.map((issue, index) => (
                <InboxIssue
                  key={issue.url}
                  issue={issue}
                  run={runByUrl.get(issue.url)}
                  current={open?.url === issue.url}
                  picked={Boolean(picked[issue.url])}
                  fresh={refresh?.state === 'done' && refresh.added.includes(issue.url)}
                  more={index >= ISSUES_SHOWN}
                />
              ))}
              {shown.length < group.issues.length && (
                <li>
                  <button type="button" className="wf-more" onClick={() => setShowAll(true)}>
                    {group.issues.length - shown.length} more
                  </button>
                </li>
              )}
            </ul>
          </>
        )}
      </Reveal>
    </div>
  )
}

/**
 * One issue: its box ticks it to start with the others; its title opens it here, or the task it
 * already has (an issue runs once at a time, so its box is off then).
 * @param {{
 *   issue: Issue,
 *   run: BoardRun | undefined,
 *   current: boolean,
 *   picked: boolean,
 *   fresh: boolean,
 *   more: boolean
 * }} props
 */
function InboxIssue({ issue, run, current, picked, fresh, more }) {
  return (
    // A row "more" brought in opens by height (style.css), so the list grows rather than jumps.
    <li className="wf-inbox-issue" data-fresh={fresh || undefined} data-more={more || undefined}>
      <label className="wf-pick">
        <input
          type="checkbox"
          checked={picked}
          disabled={Boolean(run)}
          onChange={() => togglePicked(issue)}
        />
        <span className="wf-sr">
          {run
            ? `${issue.repo}#${issue.number} already has a task running`
            : `Pick ${issue.repo}#${issue.number}: ${issue.title}`}
        </span>
      </label>
      <button
        type="button"
        className="wf-issue"
        title={issue.title}
        aria-current={current || undefined}
        onClick={() => (run ? openRun(run.workflowId, run.issue) : openIssue(issue))}
      >
        <span className="wf-number">#{issue.number}</span>
        <span className="wf-issue-main">
          <span className="wf-title">{issue.title}</span>
          <IssueTags issue={issue} />
        </span>
        {/* Only what sets a row apart: most issues are ones you opened. */}
        {(run || issue.assigned) && (
          <span className="wf-relation">{run ? 'running' : 'assigned'}</span>
        )}
      </button>
    </li>
  )
}

/**
 * The issue's milestone and labels under its title, as GitHub has them; nothing when it has none.
 * @param {{ issue: Issue }} props
 */
function IssueTags({ issue }) {
  const labels = issue.labels ?? []
  if (!issue.milestone && labels.length === 0) return null
  return (
    <span className="wf-labels wf-issue-tags">
      {issue.milestone && (
        <span className="wf-milestone">
          <Icon name="milestone" />
          <span className="wf-sr">Milestone </span>
          {issue.milestone}
        </span>
      )}
      {labels.length > 0 && <span className="wf-sr">Labels </span>}
      {labels.map((label) => (
        <span key={label}>{label}</span>
      ))}
    </span>
  )
}
