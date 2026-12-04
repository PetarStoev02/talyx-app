// @ts-check
import { StepMark, botLabel } from './avatar.jsx'
import { useCardLayout } from './hooks/use-card-layout.js'
import { useChanged } from './hooks/use-changed.js'
import { Icon } from './icons.jsx'
import { openSection, openStep } from './page-state.js'
import { counted, isTask, pipelineProgress, waitsForOk } from './status.js'
import { KIND_LABELS, pipeline } from './workflow.js'

/** @typedef {import('./workflow.js').Workflow} Workflow */
/** @typedef {import('./workflow.js').Block} Block */
/** @typedef {import('./workflow.js').Edge} Edge */
/** @typedef {import('./runs.js').Run} Run */
/** @typedef {import('./status.js').BlockProgress} BlockProgress */
/**
 * What the canvas reads of a status: a run's (with its verdicts), or a finished task's.
 * @typedef {import('./status.js').StepStatus & { verdict?: import('./status.js').Verdict }} CanvasStatus
 */
/**
 * A task's letter on the step it is on: the selected one stands out, one that needs you warns.
 * @typedef {{ letter: string, selected: boolean, needsYou: boolean }} Marker
 */
/** @typedef {import('./hooks/use-card-layout.js').CardBox} CardBox */

/** @type {Record<string, string>} */
const KIND_TAGS = {
  'start-github': 'start',
  'start-task': 'start',
  bot: 'bot',
  thread: 'step',
  command: 'command',
  evidence: 'step',
  approval: 'approval',
  notify: 'step',
  merge: 'step'
}

/**
 * The run's pipeline top to bottom: done blocks ticked, the current one ringed, the next ones
 * dashed, and a NO branch as an amber curve back to the block it returns to. With no run, the
 * workflow's blocks, all next. `markers` holds, by block id, the letters of the tasks on it.
 * @param {{
 *   workflow: Workflow,
 *   run: Run | null,
 *   status: CanvasStatus | undefined,
 *   openBlock: string | null,
 *   markers?: Record<string, Marker[]>,
 *   idle?: boolean
 * }} props
 */
export function RunCanvas({ workflow, run, status, openBlock, markers = {}, idle = false }) {
  const blocks = pipeline(workflow)
  const progress = pipelineProgress(workflow, status)
  const noBranches = workflow.edges.filter((edge) => edge.when === 'no')
  const { rootRef, cardRef, boxes } = useCardLayout(blocks)
  return (
    <section className="wf-run-canvas" aria-label={`${workflow.name} pipeline`}>
      <div className="wf-legend-row">
        {/* With no tasks, no step is done or next: nothing for the legend to tell apart. */}
        {idle ? (
          <p className="wf-note">
            No tasks yet. Start one from the{' '}
            <button type="button" className="wf-link" onClick={() => openSection(null)}>
              Inbox
            </button>
            .
          </p>
        ) : (
          <Legend />
        )}
      </div>
      <div className="wf-flow" ref={rootRef}>
        <ol className="wf-flow-list">
          {blocks.map((block) => (
            <FlowCard
              key={`${run?.issue ?? ''}:${block.id}`}
              block={block}
              state={progress[block.id]}
              idle={idle}
              status={status}
              run={run}
              noBranch={noBranchText(noBranches, block, workflow.blocks, status)}
              open={openBlock === block.id}
              marks={markers[block.id] ?? []}
              cardRef={cardRef(block.id)}
            />
          ))}
        </ol>
        <NoCurves edges={noBranches} boxes={boxes} blocks={workflow.blocks} status={status} />
      </div>
    </section>
  )
}

function Legend() {
  return (
    <p className="wf-legend" aria-hidden="true">
      <span>
        <span className="wf-dot wf-dot-ok" /> done
      </span>
      <span>
        <span className="wf-dot wf-dot-problem" /> sent back
      </span>
      <span>
        <span className="wf-dot wf-dot-idle" /> next
      </span>
    </p>
  )
}

/** @type {Record<string, string>} */
const STATE_WORDS = { done: 'Done', current: 'Current step', next: 'Next', ready: 'Current step' }

/**
 * @param {{
 *   block: Block,
 *   state: BlockProgress,
 *   status: CanvasStatus | undefined,
 *   run: Run | null,
 *   noBranch: string | null,
 *   open: boolean,
 *   marks: Marker[],
 *   cardRef: (element: HTMLButtonElement | null) => void,
 *   idle: boolean
 * }} props
 */
function FlowCard({ block, state, status, run, noBranch, open, marks, cardRef, idle }) {
  const ready = state === 'current' && status?.step === 'ready'
  // On its step again after a NO: the warning tone, as the legend's "sent back".
  const back = state === 'current' && (status?.round ?? 0) > 1
  // A bot is at work on it: not waiting on you, not sent back.
  const working = state === 'current' && !ready && !back && status?.step !== 'needs-you'
  // Motion only for what changes after the run's status is in (useChanged): a step reached, done,
  // or arrived at again in a new round.
  const known = status !== undefined
  const moved = useChanged(state, known)
  const arrival = `${state}:${status?.step}:${status?.round}`
  const arrived = useChanged(arrival, known) && state === 'current'
  const title = ready ? readyTitle(run, status) : block.title || KIND_LABELS[block.kind]
  const sub = subtitle(block, ready, run, status)
  return (
    <li
      className="wf-flow-item"
      data-state={state}
      data-ready={ready || undefined}
      data-back={back || undefined}
      data-working={working || undefined}
      data-moved={moved || undefined}
    >
      <span className="wf-flow-mark" aria-hidden="true">
        {state === 'done' && <Icon name="check" />}
      </span>
      {!idle && <span className="wf-sr">{STATE_WORDS[ready ? 'ready' : state]}: </span>}
      <button
        type="button"
        className="wf-flow-card"
        ref={cardRef}
        aria-pressed={open}
        aria-description="Shows what this step does and what the bots reported"
        onClick={() => openStep(block.id)}
      >
        {/* Keyed by the step and round, so each arrival on this step rings once. */}
        {arrived && <span className="wf-flow-glow" key={arrival} aria-hidden="true" />}
        <span className="wf-flow-icon">
          <StepMark block={block} />
        </span>
        <span className="wf-flow-text">
          <span className="wf-block-title">{title}</span>
          {/* A step named only by its kind says it once. */}
          {sub !== title && <span className="wf-block-text">{sub}</span>}
        </span>
        {marks.length > 0 && <Marks marks={marks} />}
        <span className="wf-flow-tag">{KIND_TAGS[block.kind]}</span>
        {block.passWhen.includes('both-yes') && <Verdicts status={status} state={state} />}
        {noBranch && <span className="wf-sr">{noBranch}</span>}
      </button>
    </li>
  )
}

/**
 * The letters of the tasks on this step; the selected one stands out, one that needs you warns.
 * @param {{ marks: Marker[] }} props
 */
function Marks({ marks }) {
  return (
    <span className="wf-flow-marks">
      <span className="wf-sr">
        {marks.length === 1 ? 'Task' : 'Tasks'} here: {marks.map((mark) => mark.letter).join(', ')}
      </span>
      {marks.map((mark) => (
        <span
          key={mark.letter}
          className="wf-mark"
          aria-hidden="true"
          data-selected={mark.selected || undefined}
          data-needs-you={mark.needsYou || undefined}
        >
          {mark.letter}
        </span>
      ))}
    </span>
  )
}

/**
 * An Approval stop with nothing to merge yet (a typed task, or before the PR) waits for your OK;
 * one with a PR is Ready to merge.
 * @param {Run | null} run
 * @param {CanvasStatus | undefined} status
 */
function readyTitle(run, status) {
  return run && waitsForOk(run, status) ? 'Waiting for your OK' : 'Ready to merge'
}

/**
 * @param {Block} block
 * @param {boolean} ready
 * @param {Run | null} run
 * @param {CanvasStatus | undefined} status
 */
function subtitle(block, ready, run, status) {
  if (ready)
    return run && waitsForOk(run, status)
      ? 'Tell the bots how to go on'
      : 'Green light sent · you choose'
  if (block.kind === 'merge' && run && !isTask(run)) return `Closes #${run.issue.split('#')[1]}`
  const text = block.instruction.split('\n')[0]
  return (
    [block.botId && botLabel(block), text].filter(Boolean).join(' · ') || KIND_LABELS[block.kind]
  )
}

/**
 * A check that asks for both YES: the verdicts the bots last reported, and the round.
 * @param {{ status: CanvasStatus | undefined, state: BlockProgress }} props
 */
function Verdicts({ status, state }) {
  if (state === 'next' || !status?.verdict) return null
  const { okToMerge, coversIssue } = status.verdict
  return (
    <span className="wf-flow-verdicts">
      <span data-yes={okToMerge}>OK to merge {okToMerge ? 'YES' : 'NO'}</span>
      <span data-yes={coversIssue}>Covers the issue {coversIssue ? 'YES' : 'NO'}</span>
      {status.round != null && <span className="wf-flow-round">Round {status.round}</span>}
    </span>
  )
}

const BEND = 48

/**
 * Each NO branch: an amber dashed curve from the check back to its block, with its rounds.
 * @param {{
 *   edges: Edge[],
 *   boxes: Map<string, CardBox>,
 *   blocks: Block[],
 *   status: CanvasStatus | undefined
 * }} props
 */
function NoCurves({ edges, boxes, blocks, status }) {
  const lines = edges.filter((edge) => boxes.has(edge.from) && boxes.has(edge.to))
  if (lines.length === 0) return null
  const rounds = new Map(blocks.map((block) => [block.id, block.maxRounds]))
  return (
    <svg className="wf-no-curves" aria-hidden="true">
      {lines.map((edge) => {
        // Both ends were measured: `lines` keeps only edges whose cards are in `boxes`.
        const from = /** @type {CardBox} */ (boxes.get(edge.from))
        const to = /** @type {CardBox} */ (boxes.get(edge.to))
        const x = Math.max(from.right, to.right)
        const out = x + BEND
        return (
          <g key={edge.from}>
            <path
              d={`M${from.right} ${from.mid} C${out} ${from.mid} ${out} ${to.mid} ${to.right} ${to.mid}`}
            />
            <text x={x + BEND * 0.75 + 6} y={(from.mid + to.mid) / 2}>
              {noLabel(status, rounds.get(edge.from))}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

/**
 * What the amber curve says, for screen readers: where a NO goes back to, and the rounds.
 * @param {Edge[]} edges
 * @param {Block} block
 * @param {Block[]} blocks
 * @param {CanvasStatus | undefined} status
 */
function noBranchText(edges, block, blocks, status) {
  const edge = edges.find((candidate) => candidate.from === block.id)
  if (!edge) return null
  const to = blocks.find((candidate) => candidate.id === edge.to)
  const rounds =
    (status?.round ?? 0) > 1
      ? noLabel(status, block.maxRounds)
      : block.maxRounds
        ? `up to ${counted(block.maxRounds, 'round')}`
        : 'no round limit'
  return `If NO, back to ${to?.title || (to && KIND_LABELS[to.kind]) || 'an earlier block'}: ${rounds}.`
}

/**
 * Round 2 means one NO came back: "R1 · fix". Before any, the limit.
 * @param {CanvasStatus | undefined} status
 * @param {number | null | undefined} maxRounds
 */
function noLabel(status, maxRounds) {
  const round = status?.round ?? 0
  if (round > 1) return `R${round - 1} · fix`
  return maxRounds ? `if NO · ${counted(maxRounds, 'round')}` : 'if NO · no round limit'
}
