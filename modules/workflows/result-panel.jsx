// @ts-check
import { DiffCard } from './builder-panel.jsx'
import { editsOf, useBuilderState } from './builder-state.js'
import { StateMark } from './logs-panel.jsx'
import { took } from './test-run.js'

/**
 * A result of Build with Talyx, opened from its chip, in the editor's side column: a test run's
 * report (each step, its state and time, and what it answered) or the edits Talyx made for that
 * run, as a diff. `onClose` closes it.
 * @param {{ onClose: () => void }} props
 */
export function ResultPanel({ onClose }) {
  const { result, runs, messages } = useBuilderState()
  if (!result) return null
  const run = runs.find((one) => one.n === result.n)
  const edits = editsOf(messages, result.n)
  return (
    <aside
      className="wf-inspector wf-result"
      aria-label={result.kind === 'report' ? 'Test report' : 'Talyx’s edits'}
    >
      <header className="wf-result-head">
        <h3>{result.kind === 'report' ? `Test report · run ${result.n}` : 'Talyx’s edits'}</h3>
        <button
          type="button"
          className="wf-button wf-button-quiet wf-result-close"
          onClick={onClose}
        >
          Close
        </button>
      </header>
      <div className="wf-result-body">
        {result.kind === 'diff' ? (
          <DiffCard changes={edits} />
        ) : (
          run && (
            <>
              <p className="wf-note">
                Sample data: {run.sample.title}. Took {took(run.startedAt, run.endedAt)}. Nothing
                was pushed, opened, commented on, merged or sent.
              </p>
              <ol className="wf-report">
                {run.steps.map((step) => (
                  <li key={step.blockId}>
                    <p className="wf-report-step">
                      <StateMark state={step.state} />
                      <strong>{step.title}</strong>
                      <span className="wf-note">
                        {step.note}
                        {step.state !== 'simulated' && step.endedAt
                          ? ` · ${took(step.startedAt, step.endedAt)}`
                          : ''}
                      </span>
                    </p>
                    {step.output && <pre className="wf-log-text">{step.output}</pre>}
                  </li>
                ))}
              </ol>
            </>
          )
        )}
      </div>
    </aside>
  )
}
