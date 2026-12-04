// @ts-check
import { useRef, useState } from 'react'
import { ConfirmDialog } from './confirm-dialog.jsx'
import { useCatchFocus } from './hooks/use-catch-focus.js'
import { useTimeout } from './hooks/use-timeout.js'
import {
  NO_BRIEF_YET,
  endRun,
  endRunLabel,
  endRunStops,
  hostChat,
  removeTask,
  sendBrief,
  shownBrief
} from './live.js'
import { clearSendFailure, openRun, usePageState } from './page-state.js'
import { runTag } from './status.js'
import { KIND_LABELS, pipeline } from './workflow.js'

/** @typedef {import('./channels.js').Invoke} Invoke */
/** @typedef {import('./page-state.js').Board} Board */
/** @typedef {import('./page-state.js').BoardRun} BoardRun */
/** @typedef {(board: Board) => void} OnBoard */
/** @typedef {ReturnType<typeof useEndRun>} Remover */

const COPIED_MS = 2500

/**
 * A run's state, and what to do with it: copy its brief, see the steps, or remove it.
 * @param {{ run: BoardRun, board: Board, invoke: Invoke, onBoard: OnBoard,
 *   onShowWorkflow: (workflowId: string) => void }} props
 */
export function RunPanel({ run, board, invoke, onBoard, onShowWorkflow }) {
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null))
  const remover = useEndRun(invoke, run, onBoard)
  // Start replaces the form this run panel stands in for, so keyboard focus would be lost.
  useCatchFocus(heading)
  const name =
    board.workflows.find((workflow) => workflow.id === run.workflowId)?.name ?? run.workflow.name
  return (
    <section className="wf-start" aria-label="Task">
      <h3 ref={heading} tabIndex={-1}>
        <RunState name={name} />
      </h3>
      <RunningRun
        run={run}
        invoke={invoke}
        onBoard={onBoard}
        remover={remover}
        onShowWorkflow={onShowWorkflow}
      />
      <EndRunError remover={remover} />
    </section>
  )
}

/**
 * @param {{ run: BoardRun, invoke: Invoke, onBoard: OnBoard, remover: Remover,
 *   onShowWorkflow: (workflowId: string) => void }} props
 */
function RunningRun({ run, invoke, onBoard, remover, onShowWorkflow }) {
  const steps = (
    <button type="button" className="wf-button" onClick={() => onShowWorkflow(run.workflowId)}>
      See the steps
    </button>
  )
  if (run.sentAt) return <SentRun run={run} remover={remover} steps={steps} />
  const brief = shownBrief(run)
  return (
    <>
      <p className="wf-note">
        {hostChat() ? NO_BRIEF_YET : 'Paste this brief into Talyx’s chat to start the task.'}
      </p>
      <div className="wf-start-row">
        {hostChat() && <SendButton run={run} invoke={invoke} onBoard={onBoard} />}
        <CopyBrief brief={brief} primary={!hostChat()} />
        {steps}
        <RemoveButton remover={remover} />
      </div>
      <pre className="wf-brief">{brief}</pre>
    </>
  )
}

/**
 * Talyx has the brief: where the run is now, and the brief itself one click away.
 * @param {{ run: BoardRun, remover: Remover, steps: React.ReactNode }} props
 */
function SentRun({ run, remover, steps }) {
  const brief = shownBrief(run)
  return (
    <>
      <RunStatus run={run} />
      <p className="wf-note">
        The brief went out at {TIME.format(new Date(/** @type {string} */ (run.sentAt)))}.
      </p>
      <HandOffFailure run={run} />
      <div className="wf-start-row">
        {steps}
        <RemoveButton remover={remover} />
      </div>
      <details className="wf-brief-details">
        <summary>The brief</summary>
        <CopyBrief brief={brief} primary={false} />
        <pre className="wf-brief">{brief}</pre>
      </details>
    </>
  )
}

/**
 * Why the run's next bot did not get its steps, once its send failed; the watcher sends them again
 * at its next check, and this goes once they arrive.
 * @param {{ run: BoardRun }} props
 */
export function HandOffFailure({ run }) {
  const failure = usePageState().sendFailures[runTag(run)]
  if (!failure) return null
  return (
    <p className="wf-error" role="alert">
      The next bot did not get its steps: {failure} Workflows tries again at the next check.
    </p>
  )
}

/** @param {{ run: BoardRun, invoke: Invoke, onBoard: OnBoard }} props */
export function SendButton({ run, invoke, onBoard }) {
  const { sendFailures } = usePageState()
  const [sending, setSending] = useState(false)
  const [ownError, setError] = useState(/** @type {string | null} */ (null))
  // A send that Start tried first and failed: the form that tried it is gone, so it is told here.
  const error = ownError ?? sendFailures[runTag(run)] ?? null
  const send = () => {
    setSending(true)
    setError(null)
    clearSendFailure(runTag(run))
    sendBrief(invoke, run)
      .then(onBoard, (failure) => setError(failure.message))
      .finally(() => setSending(false))
  }
  return (
    <>
      <button
        type="button"
        className="wf-button wf-button-primary"
        onClick={send}
        disabled={sending}
      >
        {sending ? 'Sending…' : 'Send to Talyx'}
      </button>
      {error && (
        <p className="wf-error" role="alert">
          Talyx did not get the brief: {error}
        </p>
      )}
    </>
  )
}

/** @param {{ brief: string, primary: boolean }} props */
export function CopyBrief({ brief, primary }) {
  const copy = useCopy(brief)
  return (
    <>
      <button
        type="button"
        className={primary ? 'wf-button wf-button-primary' : 'wf-button'}
        onClick={copy.copy}
      >
        {copy.copied ? 'Copied' : 'Copy the brief'}
      </button>
      <span className="wf-sr" role="status">
        {copy.copied ? 'Brief copied' : ''}
      </span>
      {copy.failed && (
        <p className="wf-error" role="alert">
          Talyx could not copy the brief. Select the text and copy it.
        </p>
      )}
    </>
  )
}

const TIME = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })
/** @type {Record<string, string>} */
const FINAL_LABELS = {
  ready: 'Ready to merge',
  'needs-you': 'Needs you',
  merged: 'Merged',
  stopped: 'Stopped'
}

/**
 * The run as its bots last reported it; never a guess.
 * @param {{ run: BoardRun }} props
 */
function RunStatus({ run }) {
  const status = usePageState().statuses[run.issue]
  if (!status) return <p className="wf-note">Reading the task’s status…</p>
  if (status.state === 'waiting')
    return (
      <p className="wf-status-line">Waiting for the bots’ first status line for {run.issue}.</p>
    )
  if (status.state === 'unclear')
    return (
      <p className="wf-status-line">
        Status unclear: the newest line about {run.issue} does not follow the format. Open Talyx’s
        chat to see where it is.
      </p>
    )
  if (status.step === 'ready')
    return (
      <div className="wf-status-line">
        <p className="wf-status-step">
          <span className="wf-dot wf-dot-ok" aria-hidden="true" />
          Ready to merge
        </p>
        <button
          type="button"
          className="wf-button"
          onClick={() => openRun(run.workflowId, run.issue)}
        >
          Review it and choose who merges
        </button>
      </div>
    )
  return <KnownStatus run={run} status={status} />
}

/** @param {{ run: BoardRun, status: import('./live.js').KnownStatus }} props */
function KnownStatus({ run, status }) {
  const block = pipeline(run.workflow).find((candidate) => candidate.id === status.step)
  const step =
    FINAL_LABELS[status.step] ?? (block && (block.title || KIND_LABELS[block.kind])) ?? status.step
  const [repo] = run.issue.split('#')
  return (
    <div className="wf-status-line" aria-live="polite">
      <p className="wf-status-step">
        <span
          className={`wf-dot ${status.step === 'needs-you' ? 'wf-dot-problem' : 'wf-dot-info'}`}
          aria-hidden="true"
        />
        {step}
        {status.round != null && ` · round ${status.round}`}
      </p>
      {status.reason && <p className="wf-note">{status.reason}</p>}
      {(status.pr || status.verdict) && (
        <p className="wf-note">
          {status.pr && (
            <a
              href={`https://github.com/${repo}/pull/${status.pr}`}
              target="_blank"
              rel="noreferrer"
            >
              PR #{status.pr}
            </a>
          )}
          {status.verdict &&
            ` · OK to merge: ${status.verdict.okToMerge ? 'YES' : 'NO'} · Covers the issue: ${status.verdict.coversIssue ? 'YES' : 'NO'}`}
        </p>
      )}
    </div>
  )
}

/**
 * Ends the task; a stop, which the bots act on and cannot be taken back, is confirmed first.
 * @param {{ remover: Remover }} props
 */
export function RemoveButton({ remover }) {
  const [asking, setAsking] = useState(false)
  const confirm = () => {
    setAsking(false)
    remover.end()
  }
  return (
    <>
      <button
        type="button"
        className="wf-button"
        onClick={remover.stops ? () => setAsking(true) : remover.end}
        disabled={remover.busy !== null}
      >
        {remover.busy ?? remover.label}
      </button>
      {remover.stops && (
        <ConfirmDialog
          open={asking}
          title={`Stop “${remover.title}”?`}
          confirmLabel="Stop task"
          cancelLabel="Keep it running"
          onConfirm={confirm}
          onCancel={() => setAsking(false)}
        >
          Talyx and the bot doing it get a message to stop its work and push nothing more, and the
          task leaves the list. The PR and branch stay as they are.
        </ConfirmDialog>
      )}
    </>
  )
}

/**
 * Why the run could not be ended; when the bots could not be told to stop, Remove anyway, which
 * asks first: the bots were not told, so one may still be working with nobody watching.
 * @param {{ remover: Remover }} props
 */
export function EndRunError({ remover }) {
  const [asking, setAsking] = useState(false)
  if (!remover.error && !remover.halfStopped) return null
  const confirm = () => {
    setAsking(false)
    remover.removeAnyway()
  }
  return (
    <div role="alert">
      <p className="wf-error">
        {remover.error ??
          'A stop did not reach every bot, so the task stays. Stop it again, or remove it anyway.'}
      </p>
      {remover.canRemoveAnyway && (
        <>
          <button
            type="button"
            className="wf-button"
            onClick={() => setAsking(true)}
            disabled={remover.busy !== null}
          >
            Remove anyway
          </button>
          <ConfirmDialog
            open={asking}
            title={`Remove “${remover.title}” without stopping it?`}
            confirmLabel="Remove anyway"
            cancelLabel="Keep it"
            onConfirm={confirm}
            onCancel={() => setAsking(false)}
          >
            A bot may still be working on it. Workflows stops tracking it, and nothing it pushes
            from now on shows up here.
          </ConfirmDialog>
        </>
      )}
    </div>
  )
}

/**
 * Ends the run as endRun decides (stop it, or only take it off the list). Remove anyway takes it off
 * the list without telling the bots.
 * @param {Invoke} invoke
 * @param {BoardRun} run
 * @param {OnBoard} onBoard
 */
export function useEndRun(invoke, run, onBoard) {
  const status = usePageState().statuses[run.issue]
  // The busy label, while ending: what the click in progress does.
  const [busy, setBusy] = useState(/** @type {string | null} */ (null))
  const [error, setError] = useState(/** @type {string | null} */ (null))
  /**
   * @param {string} busyLabel
   * @param {() => Promise<Board>} ending
   */
  const settle = (busyLabel, ending) => {
    setBusy(busyLabel)
    setError(null)
    ending()
      .then(
        (after) => onBoard(after),
        (failure) => {
          if (failure.board) onBoard(failure.board)
          setError(failure.message)
        }
      )
      .finally(() => setBusy(null))
  }
  const stops = endRunStops(run, status)
  // A stop that did not reach every bot, from this visit or an earlier one.
  const halfStopped = Boolean(run.stopRequestedAt)
  return {
    label: endRunLabel(run, status),
    busy,
    error,
    // sendingAt already makes a run whose brief may be out stop, so Remove anyway shows for it.
    // halfStopped adds a stopping run from before sendingAt existed, with neither field set.
    canRemoveAnyway: stops || halfStopped,
    stops,
    title: run.title,
    halfStopped,
    end: () => settle(stops ? 'Stopping…' : 'Removing…', () => endRun(invoke, run, status)),
    removeAnyway: () => settle('Removing…', () => removeTask(invoke, run))
  }
}

/**
 * Copy, with Copied for a moment after.
 * @param {string} text
 */
export function useCopy(text) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  useTimeout(copied, COPIED_MS, () => setCopied(false))
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      () => setFailed(true)
    )
  return { copy, copied, failed }
}

/** @param {{ name: string }} props */
function RunState({ name }) {
  return (
    <span className="wf-run-state">
      <span className="wf-dot wf-dot-info" aria-hidden="true" />
      Running in {name}
    </span>
  )
}
