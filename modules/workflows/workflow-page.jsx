// @ts-check
import { WorkflowMark } from './avatar.jsx'
import { useMarkSeen } from './hooks/use-mark-seen.js'
import {
  closeDetails,
  closeStep,
  closeTask,
  openDetails,
  openDone,
  openEditor,
  togglePanelHidden,
  usePageState
} from './page-state.js'
import { PillHead, SplitPage } from './panel.jsx'
import { RunCanvas } from './run-canvas.jsx'
import { MergedEvidence, RunDetail } from './run-detail.jsx'
import { useCopy } from './run-panel.jsx'
import { StepDetail } from './step-detail.jsx'
import { counted, currentBlock, finishedStatus, shortWhen } from './status.js'
import { startKind, stepCount } from './workflow.js'
import { useId } from 'react'
import { useFolds } from './sidebar-rows.jsx'
import { BuilderPanel } from './builder-panel.jsx'
import { draftOf } from './editor.js'
import { TalyxMark } from './icons.jsx'
import { useAsk } from './hooks/use-builder.js'

const ASK_TALYX = 'ask-talyx'

/** @typedef {import('./channels.js').Invoke} Invoke */
/** @typedef {import('./page-state.js').Board} Board */
/** @typedef {import('./page-state.js').BoardRun} BoardRun */
/** @typedef {import('./status.js').PageStatus} PageStatus */
/** @typedef {import('./runs.js').FinishedRun} FinishedRun */
/** @typedef {import('./panel.jsx').Panel} Panel */
/** @typedef {import('./run-canvas.jsx').Marker} Marker */

const TIME = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/**
 * A workflow's page: what the workflow does, its steps top to bottom, with the letter of each
 * active task on the step it is on. Its tasks live in the sidebar; one selected shows its state
 * on the steps and its panel on the right. With none, the pill opens the workflow's details,
 * which list the finished tasks. Tasks start from the Inbox, never here.
 * @param {{ workflow: Board['workflows'][number], board: Board, invoke: Invoke }} props
 */
export function WorkflowPage({ workflow, board, invoke }) {
  const { run: chosen, step, statuses, details, panelHidden } = usePageState()
  const runs = board.runs.filter((run) => run.workflowId === workflow.id)
  const done = (board.finished ?? []).filter((entry) => entry.workflowId === workflow.id)
  const run = runs.find((candidate) => candidate.issue === chosen) ?? null
  const result = run ? null : (done.find((entry) => entry.issue === chosen) ?? null)
  const kept =
    taskPanel({ run, result, step, workflow, statuses, board, invoke }) ??
    (details ? detailsPanel(workflow, done, invoke) : null)
  const panel = panelHidden ? null : kept
  useMarkSeen(invoke, result, panelHidden)
  // Ask Talyx stays as you last left it, on every workflow, like the sidebar's folds.
  const folds = useFolds()
  const chatOpen = folds.isOpen(ASK_TALYX, true)
  const chatId = useId()
  const talyx = useAsk(invoke, workflow)
  /** @param {string} request */
  const ask = (request) =>
    talyx.ask(
      request,
      runs.map((one) => ({
        ref: one.issue,
        title: one.title,
        line: statuses[one.issue]?.activity?.at(-1)?.line ?? null
      }))
    )
  // The pill hides the open panel and brings it back; with none, it opens the workflow's details.
  const toggle = {
    open: Boolean(panel),
    onToggle: kept ? togglePanelHidden : openDetails
  }
  return (
    <SplitPage
      head={
        <PillHead mark={<WorkflowMark workflow={workflow} />} name={workflow.name} toggle={toggle}>
          {/* While a task is open the header is about it; Edit stays in the details panel. */}
          <button
            type="button"
            className="wf-button wf-button-quiet"
            aria-expanded={chatOpen}
            aria-controls={chatOpen ? chatId : undefined}
            onClick={() => folds.toggle(ASK_TALYX, true)}
          >
            <TalyxMark /> Ask Talyx
          </button>
          {!run && !result && (
            <ModeSwitch mode="tasks" onTasks={() => {}} onEdit={() => openEditor(workflow.id)} />
          )}
        </PillHead>
      }
      panel={panel}
    >
      <div className="wf-runs-split">
        {chatOpen && (
          <section id={chatId} className="wf-col wf-runs-chat" aria-label="Ask Talyx">
            <BuilderPanel
              draft={draftOf(workflow)}
              busy={talyx.busy}
              onSend={ask}
              onStop={talyx.stop}
              onTest={null}
              onLive={null}
              liveNote={null}
            />
          </section>
        )}
        <div className="wf-runs-body">
          <RunCanvas
            idle={runs.length === 0 && !result}
            workflow={run?.workflow ?? workflow}
            run={run}
            status={result ? finishedStatus(result) : run ? statuses[run.issue] : undefined}
            openBlock={step}
            markers={markersOf(runs, statuses, run)}
          />
        </div>
      </div>
    </SplitPage>
  )
}

/**
 * What the panel holds: a step opened on the pipeline, the selected task, or a done one.
 * @param {{
 *   run: BoardRun | null,
 *   result: FinishedRun | null,
 *   step: string | null,
 *   workflow: Board['workflows'][number],
 *   statuses: Record<string, PageStatus>,
 *   board: Board,
 *   invoke: Invoke
 * }} panel
 * @returns {Panel | null}
 */
function taskPanel({ run, result, step, workflow, statuses, board, invoke }) {
  if (step)
    return {
      label: 'Step',
      close: closeStep,
      content: (
        <StepDetail
          workflow={run?.workflow ?? workflow}
          blockId={step}
          run={run}
          status={run ? statuses[run.issue] : undefined}
        />
      )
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
  if (result)
    return {
      label: 'Task',
      close: closeTask,
      content: <DoneDetail entry={result} invoke={invoke} />
    }
  return null
}

/**
 * The workflow's details: its look, how many steps it has, who merges, and the way to edit it.
 * @param {Board['workflows'][number]} workflow
 * @param {FinishedRun[]} done
 * @param {Invoke} invoke
 * @returns {Panel}
 */
function detailsPanel(workflow, done, invoke) {
  return {
    label: 'Details',
    close: closeDetails,
    content: <WorkflowDetails workflow={workflow} done={done} invoke={invoke} />
  }
}

/** @type {Record<string, string>} */
const MERGE_WORDS = {
  'you-decide': 'You decide who merges each PR',
  'bot-when-green': 'The bot merges when green'
}

/** @param {{ workflow: Board['workflows'][number], done: FinishedRun[], invoke: Invoke }} props */
function WorkflowDetails({ workflow, done, invoke }) {
  return (
    <aside className="wf-detail" aria-label="Workflow details">
      <div className="wf-detail-scroll">
        <header className="wf-hero">
          <WorkflowMark workflow={workflow} size={DETAILS_MARK} />
          <h3>{workflow.name}</h3>
          <p className="wf-note">
            {counted(stepCount(workflow), 'step')}
            {startKind(workflow) !== 'start-task' && ` · ${MERGE_WORDS[workflow.merge]}`}
          </p>
        </header>
        {done.length > 0 && (
          <section className="wf-detail-section wf-run-cards" aria-label="Done">
            <h4 className="wf-heading">
              <span>Done</span>
              <span className="wf-count">{done.length}</span>
            </h4>
            {done.map((entry) => (
              <DoneCard
                key={`${entry.issue}-${entry.at}`}
                entry={entry}
                onOpen={() => openDone(invoke, entry)}
              />
            ))}
          </section>
        )}
      </div>
      <footer className="wf-detail-foot">
        <div className="wf-start-row">
          <button
            type="button"
            className="wf-button wf-button-primary"
            onClick={() => openEditor(workflow.id)}
          >
            Edit workflow
          </button>
        </div>
      </footer>
    </aside>
  )
}

const DETAILS_MARK = 64

/**
 * Where each running task is on the pipeline, by block id: its letter, whether it is the selected
 * one, and whether it needs you. A task that needs you sits on the last block it reported.
 * @param {BoardRun[]} runs
 * @param {Record<string, PageStatus>} statuses
 * @param {BoardRun | null} selected
 */
function markersOf(runs, statuses, selected) {
  /** @type {Record<string, Marker[]>} */
  const markers = {}
  for (const run of runs) {
    const status = statuses[run.issue]
    const block = currentBlock(run.workflow, status) ?? lastReportedBlock(run, status)
    if (!block) continue
    markers[block] ??= []
    markers[block].push({
      letter: run.letter,
      selected: run === selected,
      needsYou: status?.state === 'known' && status.step === 'needs-you'
    })
  }
  return markers
}

/**
 * @param {BoardRun} run
 * @param {PageStatus | undefined} status
 */
function lastReportedBlock(run, status) {
  const ids = new Set(run.workflow.blocks.map((block) => block.id))
  const steps = (status?.activity ?? []).flatMap((entry) =>
    entry.status.unclear ? [] : [entry.status.step]
  )
  return steps.findLast((step) => ids.has(step))
}

/**
 * A finished task: a merged issue's PR, or what came of a typed task, as the bots said.
 * @param {{ entry: FinishedRun, invoke: Invoke }} props
 */
function DoneDetail({ entry, invoke }) {
  if (entry.result === null) return <MergedDetail entry={entry} invoke={invoke} />
  return <ResultDetail entry={entry} />
}

/** @param {{ entry: FinishedRun, invoke: Invoke }} props */
function MergedDetail({ entry, invoke }) {
  const [repo, number] = entry.issue.split('#')
  const link = entry.pr ? `https://github.com/${repo}/pull/${entry.pr}` : entry.url
  return (
    <aside className="wf-detail" aria-label="Merged task">
      <div className="wf-detail-scroll">
        <header className="wf-detail-head">
          <p className="wf-issue-ref">
            {repo.split('/')[1]}#{number}
            {entry.pr && ` → PR #${entry.pr}`} · merged {TIME.format(new Date(entry.at))}
          </p>
          <h3>{entry.title}</h3>
          <div className="wf-detail-chips">
            <span className="wf-chip wf-chip-ok">Merged</span>
          </div>
        </header>
        <MergedEvidence entry={entry} invoke={invoke} />
      </div>
      {link && (
        <footer className="wf-detail-foot">
          <div className="wf-start-row">
            <a className="wf-button" href={link} target="_blank" rel="noreferrer">
              {entry.pr ? 'Open PR' : 'Open issue'}
            </a>
          </div>
        </footer>
      )}
    </aside>
  )
}

/** @param {{ entry: FinishedRun }} props */
function ResultDetail({ entry }) {
  // DoneDetail sends here only an entry with a result; a merged one (null) goes to MergedDetail.
  const copy = useCopy(/** @type {string} */ (entry.result))
  return (
    <aside className="wf-detail" aria-label="Done task">
      <div className="wf-detail-scroll">
        <header className="wf-detail-head">
          <p className="wf-issue-ref">Finished {TIME.format(new Date(entry.at))}</p>
          <h3>{entry.title}</h3>
        </header>
        <section className="wf-detail-section" aria-label="Result">
          <h4 className="wf-section-head">
            <span>Result</span>
          </h4>
          <p className="wf-task-text wf-result">{entry.result}</p>
        </section>
      </div>
      <footer className="wf-detail-foot">
        <div className="wf-start-row">
          <button type="button" className="wf-button" onClick={copy.copy}>
            {copy.copied ? 'Copied' : 'Copy result'}
          </button>
          <span className="wf-sr" role="status">
            {copy.copied ? 'Result copied' : ''}
          </span>
          {copy.failed && (
            <p className="wf-error" role="alert">
              Talyx could not copy the result. Select the text and copy it.
            </p>
          )}
        </div>
      </footer>
    </aside>
  )
}

/**
 * Tasks | Edit, on both screens of a saved workflow.
 * @param {{ mode: 'tasks' | 'edit', onTasks: () => void, onEdit: () => void }} props
 */
export function ModeSwitch({ mode, onTasks, onEdit }) {
  return (
    <div className="wf-mode" role="group" aria-label="Screen">
      <button type="button" aria-pressed={mode === 'tasks'} onClick={onTasks}>
        Tasks
      </button>
      <button type="button" aria-pressed={mode === 'edit'} onClick={onEdit}>
        Edit
      </button>
    </div>
  )
}

/**
 * A finished task in the details panel; it opens in the panel, and its close comes back here.
 * @param {{ entry: FinishedRun, onOpen: () => void }} props
 */
function DoneCard({ entry, onOpen }) {
  return (
    <button type="button" className="wf-run-card" onClick={onOpen}>
      <span className="wf-title">{entry.title}</span>
      <span className="wf-run-card-meta">
        <span className="wf-chip wf-chip-ok">{entry.result === null ? 'Merged' : 'Done'}</span>
        <span className="wf-when">{shortWhen(entry.at)}</span>
      </span>
    </button>
  )
}
