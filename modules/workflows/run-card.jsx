// @ts-check
import { BotMark, stepBot } from './avatar.jsx'
import { currentStep, isTask, pipelineProgress, runChip } from './status.js'

/**
 * A running task as a card: its letter (where it sits on the pipeline), title, steps as a bar, where
 * it is now, and its issue, or the workflow it runs in (in the Inbox, which holds every workflow's).
 * @param {{ run: import('./runs.js').Run, status: import('./status.js').PageStatus | undefined,
 *   letter?: string, workflowName?: string, selected?: boolean, onOpen: () => void }} props
 */
export function RunCard({ run, status, letter, workflowName, selected, onOpen }) {
  const chip = runChip(run, status)
  const progress = Object.values(pipelineProgress(run.workflow, status))
  return (
    <button
      type="button"
      className="wf-run-card"
      aria-current={selected || undefined}
      onClick={onOpen}
    >
      <span className="wf-run-card-title">
        {letter && (
          <span className="wf-mark" data-selected={selected || undefined}>
            <span className="wf-sr">Task </span>
            {letter}
          </span>
        )}
        <span className="wf-title">{run.title}</span>
      </span>
      <span className="wf-step-bar" aria-hidden="true">
        {progress.map((state, index) => (
          <span key={index} data-state={state} data-tone={chip.tone} />
        ))}
      </span>
      <span className="wf-run-card-meta">
        <span className="wf-run-card-status">
          <BotMark bot={stepBot(currentStep(run.workflow, status))} size={16} />
          <span className={`wf-chip wf-chip-${chip.tone}`}>{chip.label}</span>
        </span>
        {workflowName && <span className="wf-chip wf-chip-outline">{workflowName}</span>}
        {!isTask(run) && <span className="wf-number">{shortRef(run.issue)}</span>}
      </span>
    </button>
  )
}

/** @param {string} issue */
function shortRef(issue) {
  const [repo, number] = issue.split('#')
  return `${repo.split('/')[1]}#${number}`
}
