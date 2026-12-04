// @ts-check
import { Markdown } from 'markdown-to-jsx/react'
import { MARKDOWN } from './markdown.jsx'
import { Failure } from './failure.jsx'
import { useIssue } from './hooks/use-issue.js'
import { IssueSkeleton } from './loading.jsx'
import { togglePicked, usePageState } from './page-state.js'
import { RunPanel } from './run-panel.jsx'
import { issueRef } from './runs.js'
import { counted } from './status.js'

/** @typedef {import('./github.js').Issue} Issue */
/** @typedef {import('./channels.js').Invoke} Invoke */

const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

/**
 * One issue, read inside Talyx, as the panel's whole content: its name on top, the task it has and
 * its text scrolling under it, and Pick (to start it with the others) and GitHub at the foot.
 * @param {{
 *   issue: Issue,
 *   board: import('./page-state.js').Board,
 *   invoke: Invoke,
 *   onBoard: (board: import('./page-state.js').Board) => void,
 *   onShowWorkflow: (workflowId: string) => void
 * }} props
 */
export function IssueView({ issue, board, invoke, onBoard, onShowWorkflow }) {
  const detail = useIssue(invoke, issue)
  const run = board.runs.find((candidate) => candidate.issue === issueRef(issue))
  return (
    <aside className="wf-detail" aria-label="Issue">
      <div className="wf-detail-scroll">
        <article className="wf-issue-view" aria-labelledby="wf-issue-title">
          <header className="wf-issue-head">
            <p className="wf-issue-ref">
              {issue.repo}
              <span className="wf-number">#{issue.number}</span>
            </p>
            <h2 id="wf-issue-title">{issue.title}</h2>
          </header>
          {run && (
            <RunPanel
              run={run}
              board={board}
              invoke={invoke}
              onBoard={onBoard}
              onShowWorkflow={onShowWorkflow}
            />
          )}
          <IssueBody detail={detail} />
        </article>
      </div>
      <footer className="wf-detail-foot">
        <div className="wf-start-row">
          {!run && <PickIssue issue={issue} />}
          <a className="wf-button" href={issue.url} target="_blank" rel="noreferrer">
            Open on GitHub
          </a>
        </div>
      </footer>
    </aside>
  )
}

/**
 * Picks the issue exactly as its box in the list does: the Start panel then takes this one's place
 * and lists it with the others picked. Picked already, the button unpicks it.
 * @param {{ issue: Issue }} props
 */
function PickIssue({ issue }) {
  const picked = Boolean(usePageState().picked[issue.url])
  return (
    <button
      type="button"
      className={picked ? 'wf-button' : 'wf-button wf-button-primary'}
      onClick={() => togglePicked(issue)}
    >
      {picked ? 'Unpick' : 'Pick this issue'}
    </button>
  )
}

/** @param {{ detail: ReturnType<typeof useIssue> }} props */
function IssueBody({ detail }) {
  if (detail.state === 'loading') return <IssueSkeleton />
  if (detail.state === 'failed')
    return (
      <Failure
        title="Talyx could not read this issue."
        notes={[detail.message]}
        onRetry={detail.retry}
      />
    )
  const { author, createdAt, labels, comments, body } = detail.value
  return (
    <section className="wf-issue-body wf-arrive" aria-label="Issue description">
      <p className="wf-issue-meta">
        {author ? `Opened by ${author} on ` : 'Opened on '}
        {DATE.format(new Date(createdAt))}
        {comments > 0 && ` · ${counted(comments, 'comment')} on GitHub`}
      </p>
      {labels.length > 0 && (
        <ul className="wf-labels" aria-label="Labels">
          {labels.map((label) => (
            <li key={label}>{label}</li>
          ))}
        </ul>
      )}
      {body.trim() ? (
        <div className="wf-issue-text">
          <Markdown options={MARKDOWN}>{body}</Markdown>
        </div>
      ) : (
        <p className="wf-note">No description on GitHub.</p>
      )}
    </section>
  )
}
