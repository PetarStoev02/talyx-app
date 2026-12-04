// @ts-check
import { PASS_RULES } from './editor.js'
import { HeroMark, botLabel } from './avatar.jsx'
import { counted, pipelineProgress, stepActivity } from './status.js'
import { KIND_LABELS, startKind } from './workflow.js'

/** @typedef {import('./workflow.js').Block} Block */
/** @typedef {import('./workflow.js').Workflow} Workflow */
/** @typedef {import('./status.js').PageStatus} PageStatus */

/** @type {Record<string, string>} */
const PASS_WORDS = {
  'both-yes': 'Both /merge-check answers are YES',
  'ci-green': 'CI is green',
  evidence: 'Browser evidence for every criterion',
  'no-open-comments': 'No open review comments'
}
/** @type {Record<import('./status.js').BlockProgress, string>} */
const STATE_WORDS = {
  done: 'Done',
  current: 'Working on it now',
  next: 'Not reached yet'
}
/** @type {Record<string, string>} */
const KIND_DOES = {
  'start-github': 'The issue the task started from. Talyx gets it in the brief.',
  'start-task': 'The task you typed. Talyx gets it, with its links, in the brief.',
  bot: 'A bot does this step in its own chat, from the instruction below.',
  thread: 'Opens a T3 Code thread in a worktree of the repo, builds, and opens a PR.',
  command: 'Runs a command, such as /merge-check, and reports what it found.',
  evidence: 'Tests each acceptance criterion in the T3 browser and keeps a screenshot.',
  approval: 'The task stops here and waits for you: Ready to merge.',
  notify: 'Tells you with an unread mark and a message.',
  merge: 'Merges the PR, which closes the issue.'
}

/**
 * What the block does; a typed task's Approval stop waits for your OK, not for a merge.
 * @param {Block} block
 * @param {Workflow} workflow
 */
function doesWhat(block, workflow) {
  if (block.kind === 'approval' && startKind(workflow) === 'start-task')
    return 'The task stops here and waits for your OK: you tell the bots how to go on.'
  return KIND_DOES[block.kind]
}

/**
 * One step of the run, opened from the pipeline: what it is for, who does it with what
 * instruction, when it passes and where a NO sends it, and every status line its bots posted.
 * @param {{
 *   workflow: Workflow,
 *   blockId: string,
 *   run: import('./runs.js').Run | null | undefined,
 *   status: PageStatus | undefined
 * }} props
 */
export function StepDetail({ workflow, blockId, run, status }) {
  const block = workflow.blocks.find((candidate) => candidate.id === blockId)
  if (!block) return null
  const state = run ? pipelineProgress(workflow, status)[block.id] : null
  const lines = stepActivity(status?.activity, block)
  return (
    <aside className="wf-detail" aria-label={`Step: ${block.title || KIND_LABELS[block.kind]}`}>
      <div className="wf-detail-scroll">
        <header className="wf-hero">
          <HeroMark block={block} />
          <h3>{block.title || KIND_LABELS[block.kind]}</h3>
          <p className="wf-note">
            {block.botId ? `Bot · ${botLabel(block)}` : KIND_LABELS[block.kind]}
            {state && ` · ${STATE_WORDS[state]}`}
          </p>
        </header>
        <p>{doesWhat(block, workflow)}</p>
        <StepFacts block={block} workflow={workflow} status={status} />
        {run && <StepLines lines={lines} />}
      </div>
    </aside>
  )
}

/**
 * Who does the step, the instruction it gets, when it passes and where a NO goes.
 * @param {{ block: Block, workflow: Workflow, status: PageStatus | undefined }} props
 */
function StepFacts({ block, workflow, status }) {
  const no = workflow.edges.find((edge) => edge.from === block.id && edge.when === 'no')
  const back = no && workflow.blocks.find((candidate) => candidate.id === no.to)
  const rules = PASS_RULES.filter((rule) => block.passWhen.includes(rule))
  return (
    <dl className="wf-step-facts">
      {block.botId && (
        <>
          <dt>Runs as</dt>
          <dd>{botLabel(block)}</dd>
        </>
      )}
      <dt>Instruction</dt>
      <dd>
        {block.instruction ? (
          <p className="wf-step-text">{block.instruction}</p>
        ) : (
          'None: the bot works from the brief.'
        )}
      </dd>
      {rules.length > 0 && (
        <>
          <dt>Passes when</dt>
          <dd>
            <ul>
              {rules.map((rule) => (
                <li key={rule}>{PASS_WORDS[rule]}</li>
              ))}
            </ul>
          </dd>
        </>
      )}
      {back && (
        <>
          <dt>If NO</dt>
          <dd>
            Back to {back.title || KIND_LABELS[back.kind]}, at most {block.maxRounds} rounds
            {status?.state === 'known' && status.round != null && ` (now round ${status.round})`}.
          </dd>
        </>
      )}
    </dl>
  )
}

/**
 * Every status line the bots posted for this step, oldest first, as they wrote it.
 * @param {{ lines: import('./status.js').ActivityLine[] }} props
 */
function StepLines({ lines }) {
  return (
    <section className="wf-detail-section" aria-label="What the bots reported">
      <h4 className="wf-section-head">
        <span>What the bots reported</span>
        <span>{counted(lines.length, 'line')}</span>
      </h4>
      {lines.length === 0 ? (
        <p className="wf-note">No status line for this step yet.</p>
      ) : (
        <ol className="wf-activity">
          {lines.map((entry, index) => (
            <li key={index}>
              <span className="wf-activity-bot">{entry.bot}</span>
              <pre className="wf-status-raw">{entry.line}</pre>
            </li>
          ))}
        </ol>
      )}
      <p className="wf-note">
        The full work is in the bot’s chat in Talyx and in the T3 Code thread.
      </p>
    </section>
  )
}
