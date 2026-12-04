// @ts-check
// T3 Tots's status line, the only thing the app reads to know where a run is:
//   [run acme/api#57@mhq2x1c0] step=checking round=2 pr=66 head=3f9c2ab verdict=NO/NO
//   [run acme/api#12@mhq2x1c0] step=needs-you reason="merge-check used 3 rounds"
// A line that does not follow the format is "unclear": the app never guesses a step.

import { KIND_LABELS, pipeline } from './workflow.js'

/**
 * @typedef {import('./workflow.js').WorkflowDraft} Workflow
 * @typedef {import('./workflow.js').Block} Block
 * What status.js reads of a run (runs.js makes them): typed tasks have `source: 'task'`.
 * @typedef {{ issue: string, source?: string, workflow: Workflow, startedAt: string,
 *   sentAt?: string | null }} StatusRun
 * @typedef {{ okToMerge: boolean, coversIssue: boolean }} Verdict
 * One status line that follows the format, with the fields it gave.
 * @typedef {{ run: string, step: string, unclear: false, round?: number, pr?: number,
 *   head?: string, verdict?: Verdict, reason?: string, result?: string, shots?: string[],
 *   by?: string }} StatusLine
 * `by` is the id of the bot that posted it, once runStatus has picked it from several chats.
 * A line for a run that breaks the format: the app never guesses its step.
 * @typedef {{ run: string, unclear: true }} UnclearLine
 * @typedef {StatusLine | UnclearLine} ParsedLine
 * One line of a run's activity (runActivity): the bot's name, the line as posted, and its reading.
 * @typedef {{ bot: string, line: string, status: ParsedLine }} ActivityLine
 * Where a run is, from its bots' lines (runStatus); `run` is the run's issue ref.
 * @typedef {{ run: string, state: 'waiting' } | { run: string, state: 'unclear' }
 *   | (StatusLine & { state: 'known' })} RunStatus
 * A run's status as the page holds it: live.js adds the activity and the start of the run it was
 * read for (an issue can run again), page-state.js when you answered.
 * @typedef {RunStatus & { activity?: ActivityLine[], answered?: number, startedAt?: string,
 *   thread?: string }} PageStatus
 * What the chip and the pipeline read of a status: a run's, or a finished task's (finishedStatus).
 * @typedef {{ round?: number, pr?: number, answered?: number } & (
 *   | { state: 'waiting', step?: undefined }
 *   | { state: 'unclear', step?: undefined }
 *   | { state: 'known', step: string })} StepStatus
 * @typedef {'ok' | 'problem' | 'idle' | 'info'} ChipTone
 * @typedef {{ label: string, tone: ChipTone }} Chip
 * @typedef {'done' | 'current' | 'next'} BlockProgress
 */

export const FIXED_STEPS = ['ready', 'needs-you', 'merged', 'done', 'stopped']
// The last word on a run: these outrank any step of its pipeline.
const FINAL_STEPS = ['needs-you', 'ready', 'stopped', 'merged', 'done']
// The steps that end a run: it leaves the list.
export const ENDING_STEPS = ['merged', 'done', 'stopped']
// Names a run's T3 Code thread among the bots' chats: `<bot id>#thread`.
export const THREAD = '#thread'

const LINE = /^\[run (\S+)\] (.+)$/
export const TEMPLATE_STEP = 'step=<step>'
const FIELD = /(\w+)=("([^"]*)"|\S+)/g
const FIELD_RULES = {
  step: /^[a-z0-9][a-z0-9-]*$/,
  round: /^\d+$/,
  pr: /^\d+$/,
  head: /^[0-9a-f]{7,40}$/,
  verdict: /^(YES|NO)\/(YES|NO)$/,
  reason: /^.*$/,
  result: /^.*$/,
  shots: /^.*$/
}

/**
 * The fields of one status line, or null when the line is not one, or breaks the format.
 * @param {string} line
 * @param {string[]} steps
 * @returns {ParsedLine | null}
 */
export function parseStatusLine(line, steps) {
  const match = LINE.exec(line.trim())
  // The brief's own template (step=<step> …), quoted back, is not a report.
  if (!match || match[2].startsWith(TEMPLATE_STEP)) return null
  /** @type {Record<string, string>} */
  const fields = { run: match[1] }
  let broken = false
  /** @type {(match: string, key: string, raw: string, quoted?: string) => string} */
  const readField = (_, key, raw, quoted) => {
    if (!(key in FIELD_RULES) || key in fields) broken = true
    fields[key] = quoted ?? raw
    return ''
  }
  const rest = match[2].replace(FIELD, readField)
  if (broken || rest.trim() || !isValid(fields, steps)) return { run: fields.run, unclear: true }
  return toStatus(fields)
}

/**
 * The newest status line for a run in a chat, oldest message first (unclear when that line is
 * broken), or null when the chat has none for the run.
 * @param {string[]} messages
 * @param {string} run
 * @param {string[]} steps
 * @returns {ParsedLine | null}
 */
export function latestStatus(messages, run, steps) {
  for (const text of [...messages].reverse()) {
    const lines = statusLines(text)
      .map((line) => parseStatusLine(line, steps))
      .filter((status) => status !== null)
    const mine = lines.filter((status) => status.run === run)
    if (mine.length > 0) return mine.at(-1) ?? null
  }
  return null
}

/**
 * The status line a bot posts for a run, with what it fills in as placeholders: a typed task has
 * no PR, head or verdicts.
 * @param {StatusRun} run
 */
export function statusTemplate(run) {
  const code = isTask(run) ? '' : ' pr=<n> head=<sha> verdict=<YES|NO>/<YES|NO>'
  return `[run ${runTag(run)}] ${TEMPLATE_STEP} round=<n>${code}`
}

/**
 * A run started from a task you typed, not from an item in a source.
 * @param {{ source?: string }} run
 */
export function isTask(run) {
  return run.source === 'task'
}

/**
 * Every step a run's status line may name: its blocks, then the fixed ones that apply. A typed task
 * ends done and is never merged; a run from an issue is merged and never done.
 * @param {StatusRun} run
 */
export function runSteps(run) {
  const never = isTask(run) ? 'merged' : 'done'
  return [
    ...pipeline(run.workflow).map((block) => block.id),
    ...FIXED_STEPS.filter((step) => step !== never)
  ]
}

/**
 * The run's name in status lines: its issue and when it started, so lines left in a chat by an
 * earlier run of the same issue (stopped, say) never speak for this one.
 * @param {{ issue: string, startedAt: string }} run
 */
export function runTag(run) {
  return `${run.issue}@${Date.parse(run.startedAt).toString(36)}`
}

/**
 * The lines of a message that may be status lines: one per line, and a line a bot ran on into the
 * next ("…round=1[run …] step=done") read as two.
 * @param {string} text
 */
export function statusLines(text) {
  return text.split('\n').flatMap((line) => line.split(/(?=\[run )/))
}

/**
 * @param {Record<string, string>} fields
 * @param {string[]} steps
 */
function isValid(fields, steps) {
  // `steps` is every step this run may report (runSteps).
  if (!fields.step || !steps.includes(fields.step)) return false
  if ('reason' in fields && fields.step !== 'needs-you') return false
  // A result says what a passed step made: on done, or on the step a bot hands the run on from.
  if ('result' in fields && (!takesResult(fields.step) || /NO/.test(fields.verdict ?? '')))
    return false
  return Object.entries(FIELD_RULES).every(
    ([key, rule]) => !(key in fields) || rule.test(fields[key])
  )
}

/** @param {string} step */
function takesResult(step) {
  return step === 'done' || !FIXED_STEPS.includes(step)
}

/**
 * @param {Record<string, string>} fields
 * @returns {StatusLine}
 */
function toStatus({ run, step, round, pr, head, verdict, reason, result, shots }) {
  /** @type {StatusLine} */
  const status = { run, step, unclear: false }
  if (round) status.round = Number(round)
  if (pr) status.pr = Number(pr)
  if (head) status.head = head
  if (verdict) {
    const [okToMerge, coversIssue] = verdict.split('/')
    status.verdict = { okToMerge: okToMerge === 'YES', coversIssue: coversIssue === 'YES' }
  }
  if (reason !== undefined) status.reason = reason
  if (result !== undefined) status.result = result
  if (shots !== undefined) status.shots = shotPaths(shots)
  return status
}

// The screenshots a status line may name: absolute paths to images on this computer.
const SHOT_PATH = /^\/.+\.(png|jpe?g|gif|webp)$/i

/** @param {string} field */
function shotPaths(field) {
  return field
    .split(',')
    .map((path) => path.trim())
    .filter(isShotPath)
}

/**
 * Whether `path` is one a status line may name as a screenshot.
 * @param {unknown} path
 * @returns {path is string}
 */
export function isShotPath(path) {
  return typeof path === 'string' && SHOT_PATH.test(path) && !path.split('/').includes('..')
}

/**
 * The screenshots the run's bots took, from every status line in its activity, oldest first, each
 * once: a later line that names none keeps the earlier ones.
 * @param {ActivityLine[] | undefined} activity
 */
export function runShots(activity) {
  const paths = (activity ?? []).flatMap(({ status }) =>
    status.unclear ? [] : (status.shots ?? [])
  )
  return [...new Set(paths)]
}

/**
 * Where a run is, from the replies of the bots that carry it (each oldest first): waiting until a
 * bot posts a line for it, unclear when its newest lines are all broken. The chats' order against
 * each other is not known, so the bots doing the steps outrank Talyx, whose lines may be relays of
 * older news; see current() for how their lines settle against each other.
 * @param {StatusRun} run
 * @param {Record<string, string[]>} repliesByBot
 * @param {string | undefined} managerId
 * @returns {RunStatus}
 */
export function runStatus(run, repliesByBot, managerId) {
  const steps = runSteps(run)
  const tag = runTag(run)
  // The thread is the direct source: when its newest line breaks the format, an older chat step
  // would show stale progress as current, so the run is unclear unless a question or an ending
  // stands elsewhere.
  const threadUnclear = Object.entries(repliesByBot).some(
    ([bot, replies]) => bot.endsWith(THREAD) && latestStatus(replies, tag, steps)?.unclear === true
  )
  /** @param {[string, string[]][]} entries */
  const reports = (entries) =>
    entries.flatMap(([bot, replies]) => {
      const line = latestStatus(replies, tag, steps)
      return line ? [line.unclear ? line : { ...line, by: bot }] : []
    })
  const all = Object.entries(repliesByBot)
  const workers = reports(all.filter(([bot]) => bot !== managerId))
  const lines = workers.length > 0 ? workers : reports(all)
  if (lines.length === 0) return { run: run.issue, state: 'waiting' }
  const clear = lines.filter((status) => !status.unclear)
  if (clear.length === 0) return { run: run.issue, state: 'unclear' }
  const standing = clear.some(
    (status) => status.step === 'needs-you' || ENDING_STEPS.includes(status.step)
  )
  if (threadUnclear && !standing) return { run: run.issue, state: 'unclear' }
  const status = current(clear, steps)
  return status
    ? { ...status, run: run.issue, state: 'known' }
    : { run: run.issue, state: 'unclear' }
}

/**
 * Of several bots' newest lines: merged, done or stopped ends the run, so it wins; then needs-you, which
 * halts it. Otherwise lines agree, or the higher round is newer (a NO loops back to an earlier step
 * in the next round), or, in the same round, the further step. Lines that disagree without rounds to
 * order them leave the run unclear: the app never guesses.
 * @param {StatusLine[]} statuses
 * @param {string[]} steps
 * @returns {StatusLine | null}
 */
function current(statuses, steps) {
  const ending = statuses.find((status) => ENDING_STEPS.includes(status.step))
  const halted = statuses.find((status) => status.step === 'needs-you')
  if (ending) return ending
  if (halted) return halted
  if (statuses.every((status) => status.step === statuses[0].step)) return latestRound(statuses)
  if (statuses.some((status) => status.round === undefined)) return null
  /** @param {StatusLine} status */
  const rank = (status) =>
    FINAL_STEPS.includes(status.step)
      ? steps.length + FINAL_STEPS.indexOf(status.step)
      : steps.indexOf(status.step)
  // Every status has a round here (checked above); `?? 0` only tells tsc so.
  /** @param {StatusLine} a @param {StatusLine} b */
  const later = (a, b) =>
    (a.round ?? 0) > (b.round ?? 0) || (a.round === b.round && rank(a) > rank(b))
  return statuses.reduce((best, status) => (later(status, best) ? status : best))
}

/** @type {Record<string, Chip | undefined>} */
const FINAL_CHIPS = {
  ready: { label: 'Ready to merge', tone: 'ok' },
  'needs-you': { label: 'Needs you', tone: 'problem' },
  merged: { label: 'Merged', tone: 'ok' },
  done: { label: 'Done', tone: 'ok' },
  stopped: { label: 'Stopped', tone: 'idle' }
}

/**
 * A run's state in a few words and a tone, for its card, its panel and its workflow's row.
 * @param {{ sentAt?: string | null, source?: string, workflow: Workflow }} run
 * @param {StepStatus | null | undefined} status
 * @returns {Chip}
 */
export function runChip(run, status) {
  if (!run.sentAt) return { label: 'Brief not sent', tone: 'idle' }
  if (!status) return { label: 'Reading status…', tone: 'idle' }
  if (status.state === 'waiting') return { label: 'Waiting for the first bot', tone: 'idle' }
  if (status.state === 'unclear') return { label: 'Status unclear', tone: 'problem' }
  if (status.answered && WAITING_STEPS.includes(status.step))
    return { label: 'Answered, waiting for the bot', tone: 'info' }
  if (waitsForOk(run, status)) return { label: 'Waiting for your OK', tone: 'ok' }
  const final = FINAL_CHIPS[status.step]
  if (final) return final
  const block = pipeline(run.workflow).find((candidate) => candidate.id === status.step)
  const name = block?.title || (block && KIND_LABELS[block.kind]) || status.step
  return {
    label: (status.round ?? 0) > 1 ? `${name} · round ${status.round}` : name,
    tone: 'info'
  }
}

/**
 * Whether a run at ready waits for your OK rather than a merge: a typed task has no PR, and an
 * Approval stop before the PR has nothing to merge yet. The chip, the panel and the canvas all
 * read it here.
 * @param {{ source?: string }} run
 * @param {{ step?: string, pr?: number } | null | undefined} status
 */
export function waitsForOk(run, status) {
  return status?.step === 'ready' && (isTask(run) || status.pr === undefined)
}

// The steps where a run waits on you: Ready to merge (or a task's OK), and Needs you.
const WAITING_STEPS = ['ready', 'needs-you']

/**
 * Whether the run waits on you, so it shows under Needs you and marks the dock; not once you
 * answered it, until its bots post again. Its routine pauses on the raw step (statusRoutines).
 * @param {StepStatus | null | undefined} status
 */
export function waitsOnYou(status) {
  return status?.state === 'known' && WAITING_STEPS.includes(status.step) && !status.answered
}

/**
 * The lowest letter (A, B, C… then A2, B2…) no run of the workflow holds, so the pipeline can mark
 * where each one is, and a run keeps its letter while others come and go.
 * @param {{ workflowId: string, letter: string }[]} runs
 * @param {string} workflowId
 */
export function freeLetter(runs, workflowId) {
  const taken = new Set(
    runs.filter((run) => run.workflowId === workflowId).map((run) => run.letter)
  )
  let index = 0
  while (taken.has(letter(index))) index += 1
  return letter(index)
}

const ALPHABET = 26

/** @param {number} index */
function letter(index) {
  const round = Math.floor(index / ALPHABET)
  return String.fromCharCode(65 + (index % ALPHABET)) + (round > 0 ? round + 1 : '')
}

/**
 * The block the run is on now, by id; null when its status names none (see pipelineProgress).
 * @param {Workflow} workflow
 * @param {StepStatus | null | undefined} status
 */
export function currentBlock(workflow, status) {
  const progress = pipelineProgress(workflow, status)
  return Object.keys(progress).find((id) => progress[id] === 'current') ?? null
}

/**
 * Where each block of the run's pipeline stands, from its status: done, current or next. Ready
 * puts the run on its Approval stop (the "Ready to merge" block); merged finishes every block.
 * A status that names no block (waiting, unclear, needs-you, stopped) marks none current: the app
 * never guesses a step.
 * @param {Workflow} workflow
 * @param {StepStatus | null | undefined} status
 * @returns {Record<string, BlockProgress>}
 */
export function pipelineProgress(workflow, status) {
  const blocks = pipeline(workflow)
  const at = currentIndex(blocks, status)
  return Object.fromEntries(blocks.map((block, index) => [block.id, stateAt(index, at)]))
}

/**
 * @param {number} index
 * @param {number | null} at
 * @returns {BlockProgress}
 */
function stateAt(index, at) {
  if (at === null) return 'next'
  if (index < at) return 'done'
  return index === at ? 'current' : 'next'
}

/**
 * @param {Block[]} blocks
 * @param {StepStatus | null | undefined} status
 */
function currentIndex(blocks, status) {
  if (status?.state !== 'known') return null
  if (status.step === 'merged' || status.step === 'done') return blocks.length
  if (status.step === 'ready') {
    const approval = blocks.findIndex((block) => block.kind === 'approval')
    return approval === -1 ? blocks.length : approval
  }
  const index = blocks.findIndex((block) => block.id === status.step)
  return index === -1 ? null : index
}

/**
 * The run's activity: every status line its bots posted for it, oldest first within each bot's
 * chat (the chats' order against each other is not known), broken lines included as unclear.
 * @param {StatusRun} run
 * @param {Record<string, string[] | undefined>} repliesByBot
 * @param {Record<string, string>} names
 * @returns {ActivityLine[]}
 */
export function runActivity(run, repliesByBot, names) {
  const steps = runSteps(run)
  const tag = runTag(run)
  return Object.entries(repliesByBot).flatMap(([bot, replies]) =>
    (replies ?? [])
      .flatMap((text) => statusLines(text).map((line) => line.trim()))
      // A bot that posts a line again says nothing new: one entry for each line it posted.
      .filter((line, index, lines) => lines.indexOf(line) === index)
      .map((line) => ({ line, status: parseStatusLine(line, steps) }))
      .filter(({ status }) => status?.run === tag)
      .map(({ line, status }) => ({
        bot: names[bot] ?? bot,
        line,
        // The filter above kept only lines that parsed for this run.
        status: /** @type {ParsedLine} */ (status)
      }))
  )
}

// The fixed steps a block stands for: the Approval stop is Ready to merge, Merge PR is merged.
/** @type {Record<string, string | undefined>} */
const BLOCK_STEPS = { approval: 'ready', merge: 'merged' }

/**
 * The status lines that report this block: its own id, or the fixed step it stands for.
 * @param {ActivityLine[] | undefined} activity
 * @param {Block} block
 */
export function stepActivity(activity, block) {
  return (activity ?? []).filter(
    ({ status }) =>
      !status.unclear && (status.step === block.id || status.step === BLOCK_STEPS[block.kind])
  )
}

/** @param {StatusLine[]} statuses */
function latestRound(statuses) {
  return statuses.reduce((best, status) =>
    (status.round ?? 0) > (best.round ?? 0) ? status : best
  )
}

const CLOCK = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })
const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

/**
 * When something happened, short enough for a card: the time today, else the day ("10 Nov").
 * @param {string} iso
 */
export function shortWhen(iso, now = new Date()) {
  const at = new Date(iso)
  return at.toDateString() === now.toDateString() ? CLOCK.format(at) : DAY.format(at)
}

/**
 * A finished task went through every step: merged for an issue, done for a typed task.
 * @param {{ result: string | null }} entry
 * @returns {StepStatus}
 */
export function finishedStatus(entry) {
  return { state: 'known', step: entry.result === null ? 'merged' : 'done' }
}

const PLURALS = new Intl.PluralRules('en')

/**
 * Whether GitHub ties the PR to the issue: the issue is one the PR closes when merged.
 * @param {{ closes: string[] }} pull
 * @param {string} issue
 */
export function closesIssue(pull, issue) {
  return pull.closes.some((closed) => closed.toLowerCase() === issue.toLowerCase())
}

/**
 * A count and its noun, plural when English needs it: 1 step, 2 steps, 0 steps.
 * @param {number} count
 * @param {string} one
 */
export function counted(count, one, other = `${one}s`) {
  return `${count} ${PLURALS.select(count) === 'one' ? one : other}`
}

/**
 * The Start button: "Start task" for none or one (Start then says what is missing), else N.
 * @param {number} count
 */
export function startLabel(count) {
  return count <= 1 ? 'Start task' : `Start ${count} tasks`
}

/**
 * The block a run is on now, or null when its status names none.
 * @param {Workflow} workflow
 * @param {StepStatus | null | undefined} status
 */
export function currentStep(workflow, status) {
  const id = currentBlock(workflow, status)
  return pipeline(workflow).find((block) => block.id === id) ?? null
}
