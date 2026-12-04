// @ts-check
// A test run on sample data: the builder sends each step of the draft to its bot with the test
// header, one step at a time, and reads each reply. Nothing here is stored or listed as a task:
// a test run lives only on the page, so it never shows in the Inbox or counts toward needs you.
import { BRIEF_MARK, stepLines } from './runs.js'
import { FIXED_STEPS, parseStatusLine } from './status.js'
import { KIND_LABELS, isStart, pipeline } from './workflow.js'

/** @typedef {import('./workflow.js').Block} Block */
/** @typedef {import('./workflow.js').WorkflowDraft} WorkflowDraft */
/** @typedef {import('./builder.js').Sample} Sample */

/**
 * One check a step's reply was held to: what it looks for, and what it found.
 * @typedef {{ check: string, expected: string, found: string, passed: boolean | null }} Check
 */

/**
 * @typedef {'waiting' | 'running' | 'passed' | 'failed' | 'simulated'} StepState
 */

/**
 * One block's step in a test run, as the canvas and the logs show it.
 * @typedef {object} TestStep
 * @property {string} blockId
 * @property {string} title
 * @property {StepState} state
 * @property {number} round
 * @property {number | null} startedAt ms
 * @property {number | null} endedAt ms
 * @property {string} input What the step was given: the brief, or the command.
 * @property {string} output The reply without its status line, or the command's output.
 * @property {string[]} lines The raw `[run ...]` lines of the reply.
 * @property {Record<string, string>} fields The status line's fields, or the command's results.
 * @property {Check[]} checks
 * @property {string | null} reason Why it failed.
 * @property {string} note What the block shows under its name: the result, or why it failed.
 */

/**
 * A test run: its number in this request, its tag in status lines, the sample, and its steps in
 * the order a run meets them.
 * @typedef {object} TestRun
 * @property {number} n 1 for the first test run of a request.
 * @property {string} ref `test#0`
 * @property {string} tag `test#0@k3p9x2`
 * @property {Sample} sample
 * @property {'running' | 'passed' | 'failed' | 'stopped'} state
 * @property {number} startedAt
 * @property {number | null} endedAt
 * @property {TestStep[]} steps
 * @property {string | null} current The block being run.
 * @property {string} tested The draft it tests, as JSON: a live run runs only that draft.
 */

/**
 * What a test step does: the start passes at once on the sample, a bot step goes to its bot, a
 * shell command runs in a throwaway copy, and what would write somewhere real is simulated.
 * @typedef {'start' | 'bot' | 'command' | 'simulated'} StepAction
 */

export const TEST_MARK = '[Workflows test]'
// At most this many test runs per request; then Talyx stops and asks.
export const MAX_TEST_RUNS = 3
const SIMULATED_KINDS = ['approval', 'merge', 'notify']
// A bot's slash command (/merge-check) needs a PR, which a test never opens.
const SLASH = /^\//
const VERDICT = /\bVERDICT:\s*(YES|NO)\b/gi
const OUTPUT_MAX = 4000

export const TEST_HEADER = [
  TEST_MARK,
  'This is a test run on sample data, so nothing real may change. The sample below is made up: it',
  'has no repo, code or app. Do not push, and do not open, comment on or merge any PR or issue.',
  'Where your step would start a T3 Code thread, message a bot or a person, or work in a repo or',
  'app, do not: write what you would send or do instead, and count the step as done. Use',
  'step=needs-you only when the step itself cannot be understood. Your approvals work as usual.',
  'Do the step yourself, here in your reply (there is no Workflows tool to call), then post your',
  'status line.'
].join('\n')

/**
 * The sample a test runs on when Talyx gave none: made up from the workflow's start.
 * @param {WorkflowDraft} draft
 * @returns {Sample}
 */
export function fallbackSample(draft) {
  const start = draft.blocks.find(isStart)
  const name = draft.name.trim() || 'this workflow'
  return {
    title:
      start?.kind === 'start-task' ? `A sample task for ${name}` : `A sample issue for ${name}`,
    body: start?.instruction || `Made up to test ${name}. Nothing here is real.`,
    labels: []
  }
}

/**
 * A new test run of the draft, every step waiting.
 * @param {{ draft: WorkflowDraft, sample: Sample, n: number, now: number }} start
 * @returns {TestRun}
 */
export function newTestRun({ draft, sample, n, now }) {
  const ref = `test#${n - 1}`
  return {
    n,
    ref,
    tag: `${ref}@${now.toString(36)}`,
    sample,
    state: 'running',
    startedAt: now,
    endedAt: null,
    current: null,
    tested: JSON.stringify(draft),
    steps: pipeline(draft).map((block) => ({
      blockId: block.id,
      title: block.title || KIND_LABELS[block.kind],
      state: 'waiting',
      round: 1,
      startedAt: null,
      endedAt: null,
      input: '',
      output: '',
      lines: [],
      fields: {},
      checks: [],
      reason: null,
      note: ''
    }))
  }
}

/**
 * @param {Block} block
 * @returns {StepAction}
 */
export function stepAction(block) {
  if (isStart(block)) return 'start'
  if (SIMULATED_KINDS.includes(block.kind)) return 'simulated'
  if (block.kind === 'command') return commandOf(block) ? 'command' : 'simulated'
  return 'bot'
}

/**
 * The shell command a Run a command block runs: its instruction's first line, unless that is a
 * bot's slash command or empty.
 * @param {Block} block
 * @returns {string | null}
 */
export function commandOf(block) {
  const line = block.instruction.trim().split('\n')[0]?.trim() ?? ''
  return line && !SLASH.test(line) ? line : null
}

/**
 * What a bot step gets in a test: the test header, then the brief as a real task has it, for the
 * sample, with this step as the bot's only one.
 * @param {{ draft: WorkflowDraft, block: Block, run: TestRun, round: number, before: string }} step
 */
export function testBrief({ draft, block, run, round, before }) {
  const task = pipeline(draft).find(isStart)?.kind === 'start-task'
  const verdict = draft.edges.some((edge) => edge.from === block.id && edge.when === 'no')
  return [
    TEST_HEADER,
    BRIEF_MARK,
    `Start a Workflows task for ${run.ref}: ${JSON.stringify(run.sample.title)}`,
    task ? 'Task (sample, not real):' : 'Issue (sample, not real):',
    run.sample.body,
    ...(run.sample.labels.length > 0 ? [`Labels: ${run.sample.labels.join(', ')}`] : []),
    `Workflow: ${draft.name.trim() || 'New workflow'}.`,
    '',
    'Steps, in order:',
    ...stepLines(draft),
    '',
    `Your step: ${block.id}, round ${round}. Do only this step now, in this one turn.`,
    ...(before ? ['What the step before yours made:', before] : []),
    'When it is done, post exactly one status line for it, on its own line:',
    `[run ${run.tag}] step=${block.id} round=${round}`,
    'If you cannot do it, post the line with step=needs-you reason="..." instead.',
    ...(verdict
      ? ['This step can answer NO; the workflow reads its answer as written in the instruction.']
      : [])
  ].join('\n')
}

/**
 * What a bot's reply to a test step comes to: passed, or failed and why, with the checks it was
 * held to and what to show of it. A NO from a step that can send one back is a pass with
 * `verdict` NO: the run goes back.
 * @param {{ draft: WorkflowDraft, block: Block, run: TestRun, reply: { text: string, error: string | null } }} input
 * @returns {{ state: 'passed' | 'failed', reason: string | null, verdict: 'YES' | 'NO' | null,
 *   fields: Record<string, string>, checks: Check[], lines: string[], output: string, note: string }}
 */
export function judgeReply({ draft, block, run, reply }) {
  const raw = reply.text.split('\n')
  // Some bots wrap the line in a code span.
  const bare = (/** @type {string} */ line) => line.trim().replace(/^`+|`+$/g, '')
  const lines = raw.map(bare).filter((line) => line.startsWith(`[run ${run.ref}@`))
  const output = raw
    .filter((line) => !lines.includes(bare(line)))
    .join('\n')
    .trim()
    .slice(0, OUTPUT_MAX)
  const steps = [...pipeline(draft).map((one) => one.id), ...FIXED_STEPS]
  const status = lines
    .map((line) => parseStatusLine(line, steps))
    .findLast((line) => line?.run === run.tag && !line.unclear)
  const fields = status ? statusFields(status) : {}
  const canSayNo = draft.edges.some((edge) => edge.from === block.id && edge.when === 'no')
  const verdict = canSayNo ? lastVerdict(reply.text) : null
  /** @type {Check[]} */
  const checks = [
    {
      check: 'Status line',
      expected: `[run ${run.tag}] step=${block.id}`,
      found: status ? `step=${fields.step}` : 'No status line',
      passed: Boolean(status && fields.step === block.id)
    },
    ...(canSayNo
      ? [
          {
            check: `${block.title || KIND_LABELS[block.kind]} answers YES`,
            expected: 'VERDICT: YES or VERDICT: NO',
            found: verdict ? `VERDICT: ${verdict}` : 'No verdict line',
            passed: verdict !== null
          }
        ]
      : []),
    ...block.passWhen.map((rule) => ({
      check: `Passes when: ${rule}`,
      expected: 'Checked on the live run',
      found: 'Needs a real PR',
      passed: null
    }))
  ]
  const failure = failureOf({ reply, status, fields, block, checks })
  return {
    state: failure ? 'failed' : 'passed',
    reason: failure,
    verdict,
    fields,
    checks,
    lines,
    output,
    note: failure ?? (verdict ? verdict : 'Done')
  }
}

/**
 * @param {{ reply: { error: string | null }, status: unknown, fields: Record<string, string>,
 *   block: Block, checks: Check[] }} input
 */
function failureOf({ reply, status, fields, block, checks }) {
  if (reply.error) return `The reply failed: ${reply.error}`
  if (!status) return 'No status line, so Workflows could not tell the step finished'
  if (fields.step === 'needs-you') return fields.reason || 'The bot said it needs you'
  if (fields.step !== block.id) return `The status line names step ${fields.step}, not ${block.id}`
  if (checks.some((check) => check.passed === false)) return 'No verdict found'
  return null
}

/**
 * @param {import('./status.js').StatusLine | import('./status.js').ParsedLine} status
 * @returns {Record<string, string>}
 */
function statusFields(status) {
  return Object.fromEntries(
    Object.entries(status)
      .filter(([key, value]) => key !== 'unclear' && key !== 'run' && value !== undefined)
      .map(([key, value]) => [
        key,
        typeof value === 'object' ? JSON.stringify(value) : String(value)
      ])
  )
}

/** @param {string} text */
function lastVerdict(text) {
  const found = [...text.matchAll(VERDICT)].at(-1)?.[1]
  return found ? /** @type {'YES' | 'NO'} */ (found.toUpperCase()) : null
}

/**
 * Where the run goes after a step: back on a NO while rounds are left, else on; null when the
 * run ends there. A NO with no rounds left fails the step.
 * @param {{ draft: WorkflowDraft, block: Block, verdict: 'YES' | 'NO' | null, round: number }} step
 * @returns {{ to: string | null, round: number } | { outOfRounds: true }}
 */
export function nextStep({ draft, block, verdict, round }) {
  const no = draft.edges.find((edge) => edge.from === block.id && edge.when === 'no')
  if (verdict === 'NO' && no) {
    if (round >= (block.maxRounds ?? 1)) return { outOfRounds: true }
    return { to: no.to, round: round + 1 }
  }
  const next = draft.edges.find((edge) => edge.from === block.id && edge.when === 'next')
  return { to: next?.to ?? null, round }
}

/**
 * The run with one step changed.
 * @param {TestRun} run
 * @param {string} blockId
 * @param {Partial<TestStep>} patch
 * @returns {TestRun}
 */
export function withStep(run, blockId, patch) {
  return {
    ...run,
    steps: run.steps.map((step) => (step.blockId === blockId ? { ...step, ...patch } : step))
  }
}

/**
 * How long something took, as the logs show it: 412ms, 48.1s, 1m 27s.
 * @param {number | null} from
 * @param {number | null} to
 */
export function took(from, to) {
  if (from === null || to === null) return ''
  const ms = Math.max(0, to - from)
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  const seconds = Math.round(ms / 1000)
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`
}

/**
 * Which step of how many the run is at, for the run card: "step 3 of 6".
 * @param {TestRun} run
 */
export function stepOfRun(run) {
  const at = run.steps.findIndex((step) => step.blockId === run.current)
  return { at: at + 1, of: run.steps.length }
}
