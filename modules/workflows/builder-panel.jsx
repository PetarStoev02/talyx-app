// @ts-check
import { useState } from 'react'
import { Markdown } from 'markdown-to-jsx/react'
import { MARKDOWN } from './markdown.jsx'
import { Icon, TalyxMark } from './icons.jsx'
import { Listbox } from './listbox.jsx'
import {
  announcement,
  buildProgress,
  changeMessage,
  editsOf,
  setBuilder,
  useBuilderState
} from './builder-state.js'
import { stepOfRun, took } from './test-run.js'
import { counted } from './status.js'
import { openEditor, usePageState } from './page-state.js'
import { useTicking } from './hooks/use-ticking.js'

/** @typedef {import('./builder-state.js').BuilderMessage} BuilderMessage */
/** @typedef {import('./builder.js').Change} Change */
/** @typedef {import('./test-run.js').TestRun} TestRun */
/** @typedef {import('./workflow.js').WorkflowDraft} WorkflowDraft */
/** @typedef {import('./github.js').Issue} Issue */

/**
 * The task a live test runs: an open issue from the Inbox, in a repo with a known checkout, or a
 * task typed here.
 * @typedef {{ issue: Issue, folder: string } | { text: string }} LiveTask
 */

/**
 * Build with Talyx: the conversation with Talyx about this workflow and the composer. Talyx's
 * plan, the test runs, its fixes and the offer of a live test show here as they happen.
 * @param {{
 *   draft: WorkflowDraft,
 *   busy: boolean,
 *   onSend: (request: string) => void,
 *   onStop: () => void,
 *   onTest: (() => void) | null,
 *   onLive: ((task: LiveTask) => Promise<void>) | null,
 *   liveNote: string | null
 * }} props
 * On a workflow's Tasks screen there is no draft to test or run: `onTest` and `onLive` are null,
 * and a change Talyx makes waits for Open in editor and test. `liveNote` says why Run live test
 * is off (the draft changed since its test, or a problem), or is null.
 */
export function BuilderPanel({ draft, busy, onSend, onStop, onTest, onLive, liveNote }) {
  const builder = useBuilderState()
  const [request, setRequest] = useState('')
  const send = () => {
    if (!request.trim() || busy) return
    onSend(request.trim())
    setRequest('')
  }
  const progress = onLive ? buildProgress(builder) : null
  // Only the newest offer to test again or run live keeps its controls; older ones are spent.
  const offer = builder.messages.findLast((one) => one.kind === 'live' || one.kind === 'retry')
  const ask = !onLive
    ? 'Ask Talyx about this workflow or its tasks'
    : draft.blocks.length > 0
      ? 'Ask Talyx to change this workflow'
      : 'Describe the workflow'
  return (
    <div className="wf-builder">
      <ol className="wf-builder-log" aria-label="Conversation with Talyx">
        {builder.messages.length === 0 && (
          <li className="wf-builder-hint">
            <Hint saved={draft.id !== null} tasks={!onLive} />
          </li>
        )}
        {builder.messages.map((message) => (
          <li key={message.id} className="wf-builder-item" data-kind={message.kind}>
            <MessageView
              message={message}
              spent={message !== offer}
              draft={draft}
              busy={busy}
              onStop={onStop}
              onTest={onTest}
              onLive={onLive}
              liveNote={liveNote}
            />
          </li>
        ))}
        {progress && (
          <li className="wf-builder-item">
            <p className="wf-note">
              <span className="wf-spinner" aria-hidden="true" /> Adding blocks to the canvas ·{' '}
              {progress.planned
                ? `${progress.made} of ${progress.planned}`
                : counted(progress.made, 'block')}
            </p>
          </li>
        )}
      </ol>
      <p className="wf-sr" role="status">
        {announcement(builder)}
      </p>
      <form
        className="wf-composer"
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        <label className="wf-sr" htmlFor="wf-builder-request">
          {ask}
        </label>
        <textarea
          id="wf-builder-request"
          rows={2}
          value={request}
          placeholder={ask}
          onChange={(event) => setRequest(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
            event.preventDefault()
            send()
          }}
        />
        <div className="wf-composer-row">
          {busy ? (
            <button type="button" className="wf-button" onClick={onStop}>
              <Icon name="stop" /> Stop
            </button>
          ) : (
            <button
              type="submit"
              className="wf-button wf-button-primary wf-send"
              aria-label="Send to Talyx"
              disabled={!request.trim()}
            >
              <Icon name="arrow-up" />
            </button>
          )}
        </div>
      </form>
    </div>
  )
}

/**
 * What the empty conversation says: how to describe a new workflow, how to change a saved one,
 * or what to ask on the Tasks screen.
 * @param {{ saved: boolean, tasks: boolean }} props
 */
function Hint({ saved, tasks }) {
  if (tasks) return <p>Ask about this workflow or its tasks, or ask for a change.</p>
  if (saved)
    return (
      <p>
        Say what to change. Talyx edits the blocks and tests them on sample data before anything is
        saved.
      </p>
    )
  return (
    <>
      <p>
        Describe the workflow in your words: what starts it, which bots do what, what is checked and
        when it waits for you.
      </p>
      <p className="wf-note">
        Talyx builds the blocks, tests them on sample data, fixes what fails, and only then offers a
        live run.
      </p>
    </>
  )
}

/**
 * @param {{
 *   message: BuilderMessage,
 *   spent: boolean,
 *   draft: WorkflowDraft,
 *   busy: boolean,
 *   onStop: () => void,
 *   onTest: (() => void) | null,
 *   onLive: ((task: LiveTask) => Promise<void>) | null,
 *   liveNote: string | null
 * }} props
 */
function MessageView({ message, spent, draft, busy, onStop, onTest, onLive, liveNote }) {
  if (message.kind === 'you') return <p className="wf-bubble">{message.text}</p>
  if (message.kind === 'talyx')
    return (
      <div className="wf-talyx">
        <p className="wf-talyx-name">
          <TalyxMark /> Talyx
        </p>
        {message.text ? (
          <Markdown options={MARKDOWN}>{message.text}</Markdown>
        ) : (
          <p className="wf-note">
            <span className="wf-spinner" aria-hidden="true" /> Thinking…
          </p>
        )}
      </div>
    )
  if (message.kind === 'note')
    return (
      <p className="wf-builder-note" data-tone={message.tone}>
        {message.tone === 'bad' && <Icon name="x" />}
        {message.tone === 'good' && <Icon name="check" />}
        <span>{message.text}</span>
        {message.aside && <span className="wf-note">{message.aside}</span>}
      </p>
    )
  if (message.kind === 'run') return <RunCard n={message.n} onStop={onStop} />
  if (message.kind === 'diff') return <DiffCard changes={message.changes} />
  if (message.kind === 'results') return <ResultChips n={message.n} />
  if (message.kind === 'pending')
    return message.opened ? null : <PendingCard id={message.id} draft={draft} />
  if (!onLive || !onTest || spent) return null
  if (message.kind === 'retry')
    return (
      <div className="wf-start-row">
        <button type="button" className="wf-button" disabled={busy} onClick={onTest}>
          Test again
        </button>
      </div>
    )
  return (
    <LiveCard
      draft={draft}
      answered={message.answered}
      busy={busy}
      onTest={onTest}
      onLive={onLive}
      liveNote={liveNote}
      id={message.id}
    />
  )
}

/**
 * A change Talyx made from the Tasks screen: the editor takes it up, marked and undoable, and
 * tests it on sample data. Running tasks keep the version they started with.
 * @param {{ id: number, draft: WorkflowDraft }} props
 */
function PendingCard({ id, draft }) {
  return (
    <div className="wf-live-card">
      <p className="wf-note">
        Nothing changed yet. The editor takes this change up and tests it on sample data first;
        tasks running now keep the version they started with.
      </p>
      <div className="wf-start-row">
        <button
          type="button"
          className="wf-button wf-button-primary"
          onClick={() => {
            changeMessage(id, { opened: true })
            setBuilder({ testNext: true })
            openEditor(draft.id)
          }}
        >
          Open in editor and test
        </button>
        <button
          type="button"
          className="wf-button wf-button-quiet"
          onClick={() => {
            changeMessage(id, { opened: true })
            setBuilder({ pending: null })
          }}
        >
          Not now
        </button>
      </div>
    </div>
  )
}

/**
 * A test run as it goes: the step at work, a progress bar and Stop; its end once it ended.
 * @param {{ n: number, onStop: () => void }} props
 */
function RunCard({ n, onStop }) {
  const { runs } = useBuilderState()
  const run = runs.find((one) => one.n === n)
  const now = useTicking(run?.state === 'running')
  if (!run) return null
  const { at, of } = stepOfRun(run)
  const done = run.steps.filter((step) => step.state !== 'waiting' && step.state !== 'running')
  const current = run.steps.find((step) => step.blockId === run.current)
  return (
    <div className="wf-run-card-mini" data-state={run.state}>
      <div className="wf-run-card-head">
        <Icon name="flask" />
        <strong>Test run {run.n}</strong>
        <span className="wf-badge wf-badge-sample">Sample data</span>
        {run.state === 'running' && (
          <button type="button" className="wf-button wf-button-quiet" onClick={onStop}>
            <Icon name="stop" /> Stop
          </button>
        )}
      </div>
      <p className="wf-note">
        {run.state === 'running' && current
          ? `${current.title} is working · step ${at} of ${of} · ${took(run.startedAt, now)}`
          : `${runEnd(run)} · ${took(run.startedAt, run.endedAt)}`}
      </p>
      <progress
        className="wf-progress"
        max={run.steps.length}
        value={done.length}
        aria-label={`Test run ${run.n} progress`}
      />
    </div>
  )
}

/** @param {TestRun} run */
function runEnd(run) {
  if (run.state === 'passed') return 'Passed'
  if (run.state === 'stopped') return 'Stopped'
  const failed = run.steps.find((step) => step.state === 'failed')
  return failed ? `Failed at ${failed.title}` : 'Failed'
}

/**
 * Talyx's change to the draft, block by block: the lines it took out and the ones it added.
 * @param {{ changes: Change[] }} props
 */
export function DiffCard({ changes }) {
  return (
    <div className="wf-diff-list">
      {changes.map((change) => (
        <figure key={`${change.blockId}-${change.field}`} className="wf-diff">
          <figcaption>
            {change.block} · {change.field}
          </figcaption>
          <pre>
            {diffLines(change).map((line, index) => (
              <span key={index} className="wf-diff-line" data-change={line.change}>
                {line.change === 'add' ? '+ ' : line.change === 'remove' ? '- ' : '  '}
                {line.text}
                {'\n'}
              </span>
            ))}
          </pre>
        </figure>
      ))}
    </div>
  )
}

/**
 * The lines of a change: kept, taken out or added, as a diff shows them.
 * @param {Change} change
 * @returns {{ change: 'keep' | 'add' | 'remove', text: string }[]}
 */
export function diffLines(change) {
  const before = change.before ? change.before.split('\n') : []
  const after = change.after ? change.after.split('\n') : []
  return [
    ...before.map((text) => ({
      change: after.includes(text)
        ? /** @type {const} */ ('keep')
        : /** @type {const} */ ('remove'),
      text
    })),
    ...after
      .filter((text) => !before.includes(text))
      .map((text) => ({ change: /** @type {const} */ ('add'), text }))
  ]
}

/**
 * The results of a test run, each opening the side panel: its report, and Talyx's edits.
 * @param {{ n: number }} props
 */
function ResultChips({ n }) {
  const edits = editsOf(useBuilderState().messages, n)
  return (
    <div className="wf-chips">
      <button
        type="button"
        className="wf-chip"
        data-result={`report-${n}`}
        onClick={() => setBuilder({ result: { kind: 'report', n } })}
      >
        <Icon name="report" /> Test report
      </button>
      {edits.length > 0 && (
        <button
          type="button"
          className="wf-chip"
          data-result={`diff-${n}`}
          onClick={() => setBuilder({ result: { kind: 'diff', n } })}
        >
          <Icon name="pencil" /> Talyx’s edits · {counted(edits.length, 'change')}
        </button>
      )}
    </div>
  )
}

/**
 * After a test passed: run it once for real on a task you pick, or not yet. Running saves the
 * workflow as a new version first; nothing real happens before the click. Not yet folds it to one
 * row that still offers both.
 * @param {{
 *   id: number,
 *   draft: WorkflowDraft,
 *   answered: boolean,
 *   busy: boolean,
 *   onTest: () => void,
 *   onLive: (task: LiveTask) => Promise<void>,
 *   liveNote: string | null
 * }} props
 */
function LiveCard({ id, draft, answered, busy, onTest, onLive, liveNote }) {
  const { board, issues } = usePageState()
  const fromIssue = !draft.blocks.some((block) => block.kind === 'start-task')
  const folders = new Map(
    (board.state === 'ready' ? board.value.repos : []).map((link) => [link.repo, link.folder])
  )
  const open = (issues.state === 'ready' ? issues.value : []).filter((issue) =>
    folders.has(issue.repo)
  )
  const [picked, setPicked] = useState(/** @type {string | null} */ (null))
  const [text, setText] = useState('')
  const [error, setError] = useState(/** @type {string | null} */ (null))
  const [starting, setStarting] = useState(false)
  if (answered)
    return (
      <div className="wf-start-row">
        <button
          type="button"
          className="wf-button"
          onClick={() => changeMessage(id, { answered: false })}
        >
          Run live test
        </button>
        <button
          type="button"
          className="wf-button wf-button-quiet"
          disabled={busy}
          onClick={onTest}
        >
          Test again
        </button>
      </div>
    )
  const issue = open.find((one) => one.url === picked) ?? null
  const ready = fromIssue ? issue !== null : text.trim() !== ''
  const run = () => {
    setStarting(true)
    setError(null)
    const task = fromIssue
      ? {
          issue: /** @type {Issue} */ (issue),
          folder: /** @type {string} */ (folders.get(issue?.repo ?? ''))
        }
      : { text: text.trim() }
    onLive(task).then(
      () => markAnswered(id),
      (failure) => {
        setError(failure.message)
        setStarting(false)
      }
    )
  }
  return (
    <div className="wf-live-card">
      <h4>Run a live test on a real {fromIssue ? 'issue' : 'task'}?</h4>
      <p className="wf-note">
        Talyx saves the workflow{draft.id ? ` as version ${draft.version + 1}` : ''}, then runs it
        once for real. It still stops for your approval before merging. Tasks in progress keep the
        version they started with.
      </p>
      {fromIssue ? (
        open.length > 0 ? (
          <Listbox
            label="Issue"
            value={picked}
            placeholder="Pick an open issue"
            options={open.map((one) => ({
              value: one.url,
              label: `${one.repo}#${one.number} · ${one.title}`
            }))}
            onChange={setPicked}
          />
        ) : (
          <p className="wf-note">
            No open issue from a repo with a known checkout. Start one from the Inbox once the
            workflow is saved.
          </p>
        )
      ) : (
        <label className="wf-field">
          <span>Task</span>
          <textarea rows={2} value={text} onChange={(event) => setText(event.target.value)} />
        </label>
      )}
      {error && (
        <p className="wf-error" role="alert">
          {error}
        </p>
      )}
      {liveNote && <p className="wf-note">{liveNote}</p>}
      <div className="wf-start-row">
        <button
          type="button"
          className="wf-button wf-button-primary"
          disabled={!ready || starting || busy || liveNote !== null}
          onClick={run}
        >
          {starting ? 'Starting…' : 'Run live test'}
        </button>
        <button
          type="button"
          className="wf-button wf-button-quiet"
          onClick={() => markAnswered(id)}
        >
          Not yet
        </button>
        <button
          type="button"
          className="wf-button wf-button-quiet"
          disabled={busy}
          onClick={onTest}
        >
          Test again
        </button>
      </div>
    </div>
  )
}

/** @param {number} id */
function markAnswered(id) {
  changeMessage(id, { answered: true })
}
