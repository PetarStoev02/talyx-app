// @ts-check
import { useId, useState } from 'react'
import { Icon } from './icons.jsx'
import { STEP_WORDS } from './editor-node.jsx'
import { TabList, tabPanel } from './panel.jsx'
import { took } from './test-run.js'

/** @typedef {import('./test-run.js').TestRun} TestRun */
/** @typedef {import('./test-run.js').TestStep} TestStep */
/** @typedef {'Input' | 'Output' | 'Status lines'} StepTab */

const MIN_HEIGHT = 120
const DEFAULT_HEIGHT = 300
const KEY_STEP = 24
const TABS = /** @type {const} */ (['Input', 'Output', 'Status lines']).map((name) => ({
  key: name,
  label: name
}))

/**
 * Under the canvas: one tab per test run, the run's steps as a tree with a state and a time each,
 * and the chosen step's input, output and status lines. One line ("No runs yet") until the first
 * run; drag its top edge, or focus it and press the arrow keys, to resize it.
 * @param {{ runs: TestRun[] }} props
 */
export function LogsPanel({ runs }) {
  const [chosenRun, setChosenRun] = useState(/** @type {number | null} */ (null))
  const [chosenStep, setChosenStep] = useState(/** @type {string | null} */ (null))
  const [tab, setTab] = useState(/** @type {StepTab} */ ('Output'))
  const id = useId()
  const [height, setHeight] = useState(DEFAULT_HEIGHT)
  const [open, setOpen] = useState(true)
  if (runs.length === 0)
    return (
      <section className="wf-logs" data-empty aria-label="Logs">
        <h3 className="wf-logs-title">Logs</h3>
        <p className="wf-note">
          No runs yet. Talyx tests the workflow on sample data once it is built.
        </p>
      </section>
    )
  // The newest run unless one was chosen; the step at work, or the chosen one, or the first.
  const run = runs.find((one) => one.n === chosenRun) ?? /** @type {TestRun} */ (runs.at(-1))
  const runTabs = [...runs].reverse().map((one) => ({ key: one.n, label: `Test run ${one.n}` }))
  const step =
    run.steps.find((one) => one.blockId === chosenStep) ??
    run.steps.find((one) => one.blockId === run.current) ??
    run.steps.findLast((one) => one.state !== 'waiting') ??
    run.steps[0]
  return (
    <section className="wf-logs" aria-label="Logs" style={{ height: open ? height : undefined }}>
      {open && <Grip height={height} onHeight={setHeight} />}
      <header className="wf-logs-head">
        <h3 className="wf-logs-title">Logs</h3>
        <TabList
          id={`${id}-runs`}
          label="Test runs"
          className="wf-logs-tabs"
          tabs={runTabs}
          selected={run.n}
          onSelect={setChosenRun}
        />
        <span className="wf-badge wf-badge-sample">Sample data</span>
        <button
          type="button"
          className="wf-button wf-button-quiet wf-logs-fold"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Hide logs' : 'Show logs'}
        </button>
      </header>
      {open && step && (
        <div className="wf-logs-body" {...tabPanel(`${id}-runs`, runTabs, run.n)}>
          <ul className="wf-step-tree" aria-label={`Test run ${run.n} steps`}>
            {run.steps.map((one) => (
              <li key={one.blockId}>
                <button
                  type="button"
                  className="wf-step-row"
                  aria-pressed={one.blockId === step.blockId}
                  onClick={() => setChosenStep(one.blockId)}
                >
                  <StateMark state={one.state} />
                  <span className="wf-step-name">{one.title}</span>
                  <span className="wf-step-time">
                    {one.state === 'simulated' ? 'simulated' : took(one.startedAt, one.endedAt)}
                  </span>
                </button>
                {subSteps(one).length > 0 && (
                  <ul>
                    {subSteps(one).map((sub) => (
                      <li key={sub.label} className="wf-step-row wf-step-sub">
                        <StateMark state={sub.state} />
                        <span className="wf-step-name">{sub.label}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <div className="wf-step-view">
            <div className="wf-step-view-head">
              <TabList
                id={`${id}-step`}
                label="Step"
                className="wf-logs-tabs"
                tabs={TABS}
                selected={tab}
                onSelect={setTab}
              />
              <span className="wf-note">
                {step.title} · round {step.round}
              </span>
            </div>
            <div className="wf-step-view-body" {...tabPanel(`${id}-step`, TABS, tab)}>
              <StepView step={step} tab={tab} />
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

/**
 * The chosen step: the brief it got, what it answered (its fields, its checks, its reply), or
 * the raw status lines.
 * @param {{ step: TestStep, tab: StepTab }} props
 */
function StepView({ step, tab }) {
  if (tab === 'Input')
    return step.input ? (
      <pre className="wf-log-text">{step.input}</pre>
    ) : (
      <p className="wf-note">Nothing yet.</p>
    )
  if (tab === 'Status lines')
    return step.lines.length > 0 ? (
      <pre className="wf-log-text">{step.lines.join('\n')}</pre>
    ) : (
      <p className="wf-note">No status lines.</p>
    )
  const fields = Object.entries(step.fields)
  return (
    <>
      {step.reason && (
        <p className="wf-error" role="status">
          {step.reason}
        </p>
      )}
      {fields.length > 0 && (
        <table className="wf-log-table">
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">Value</th>
            </tr>
          </thead>
          <tbody>
            {fields.map(([field, value]) => (
              <tr key={field}>
                <th scope="row">{field}</th>
                <td>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {step.checks.length > 0 && (
        <table className="wf-log-table">
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col">Expected</th>
              <th scope="col">Found</th>
            </tr>
          </thead>
          <tbody>
            {step.checks.map((check) => (
              <tr key={check.check} data-passed={String(check.passed)}>
                <th scope="row">{check.check}</th>
                <td>
                  <code>{check.expected}</code>
                </td>
                <td className="wf-check-found">{check.found}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {step.output ? (
        <div className="wf-log-reply">
          <p className="wf-note">Reply</p>
          <pre className="wf-log-text">{step.output}</pre>
        </div>
      ) : (
        fields.length === 0 && <p className="wf-note">Nothing yet.</p>
      )}
    </>
  )
}

/**
 * A step's sub-steps in the tree: the checks its reply was held to.
 * @param {TestStep} step
 * @returns {{ label: string, state: TestStep['state'] }[]}
 */
function subSteps(step) {
  return step.checks
    .filter((check) => check.passed !== null)
    .map((check) => ({
      label: `Check: ${check.check}`,
      state: check.passed ? 'passed' : 'failed'
    }))
}

/** @param {{ state: TestStep['state'] }} props */
export function StateMark({ state }) {
  return (
    <span className="wf-state-mark" data-state={state}>
      {state === 'passed' && <Icon name="check" />}
      {state === 'failed' && <Icon name="x" />}
      <span className="wf-sr">{STEP_WORDS[state]}</span>
    </span>
  )
}

/**
 * The panel's top edge: drag it, or focus it and press Up and Down (Home and End for the least
 * and the most), to make the logs taller or shorter.
 * @param {{ height: number, onHeight: (height: number) => void }} props
 */
function Grip({ height, onHeight }) {
  const max = () => Math.round(window.innerHeight * 0.7)
  const clamp = (/** @type {number} */ px) => Math.min(max(), Math.max(MIN_HEIGHT, px))
  /** @param {React.PointerEvent<HTMLDivElement>} event */
  const start = (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    const from = { y: event.clientY, height }
    const move = (/** @type {PointerEvent} */ moved) =>
      onHeight(clamp(from.height + from.y - moved.clientY))
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
  }
  return (
    <div
      className="wf-logs-grip"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize the logs"
      aria-valuemin={MIN_HEIGHT}
      aria-valuemax={max()}
      aria-valuenow={height}
      aria-valuetext={`${height} pixels tall`}
      tabIndex={0}
      title="Drag to resize"
      onPointerDown={start}
      onKeyDown={(event) => {
        const to = {
          ArrowUp: height + KEY_STEP,
          ArrowDown: height - KEY_STEP,
          Home: MIN_HEIGHT,
          End: max()
        }[event.key]
        if (to === undefined) return
        event.preventDefault()
        onHeight(clamp(to))
      }}
    />
  )
}
