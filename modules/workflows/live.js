// @ts-check
// The page's side of a run: sending Talyx the brief and reading where the run is from the bots'
// replies, through the chat Talyx gives module pages (talyxModuleHost.chat; Talyx 1.0.3 has none,
// and the page offers Copy the brief instead).
import { ending, isWatched, runPhase } from './runs.js'
import {
  ENDING_STEPS,
  THREAD,
  closesIssue,
  counted,
  isTask,
  latestStatus,
  runActivity,
  runShots,
  runStatus,
  runSteps,
  parseStatusLine,
  runTag,
  statusLines,
  waitsOnYou
} from './status.js'
import { CHANNELS } from './channels.js'
import { pipeline } from './workflow.js'

/** @typedef {import('./channels.js').Invoke} Invoke */
/** @typedef {import('talyx-module-host').ModuleBot} Bot */
/** @typedef {import('talyx-module-host').ModuleChat} Chat */
/** @typedef {import('./page-state.js').Board} Board */
/** @typedef {import('./page-state.js').BoardRun} BoardRun */
/** @typedef {import('./status.js').PageStatus} PageStatus */
/** @typedef {import('./status.js').RunStatus} RunStatus */
/** @typedef {Extract<PageStatus, { state: 'known' }>} KnownStatus */
/**
 * A known status of a run its bots ended, with the start of the run it was read for.
 * @typedef {KnownStatus & { startedAt: string }} FinishedStatus
 */
/**
 * The fields a status line may give, as merging reads them: a status of any state will do.
 * @typedef {Partial<import('./status.js').StatusLine>} StatusFields
 */

/**
 * A brief that did not arrive: its run's tag, and why.
 * @typedef {{ run: string, message: string }} SendFailure
 */

/**
 * A bot's status routine's newest answer: its text and when that check ended (ms).
 * @typedef {{ text: string, at: number }} RoutineAnswer
 */

/**
 * The PR as main reads it from GitHub (CHANNELS.PULL), and how far reading it got.
 * @typedef {import('./github.js').Pull} Pull
 * @typedef {{ state: 'none' } | { state: 'loading' } | { state: 'failed' }
 *   | { state: 'ready', value: Pull }} PullRead
 */

const REPLIES_READ = 40

/** What a task says before Talyx has its brief, wherever it shows. */
export const NO_BRIEF_YET = 'Talyx does not have the brief yet.'

/** @returns {Chat | null} */
export function hostChat() {
  return window.talyxModuleHost?.chat ?? null
}

// Each brief goes to Talyx once, whoever asks (Start, the page opening, Send) and whatever board
// they hold: the send on its way, by run tag, and the tags Talyx already got, even when recording
// that failed or a board read before it still shows the run unsent.
/** @type {Map<string, Promise<Board>>} */
const briefsSending = new Map()
/** @type {Set<string>} */
const briefsDelivered = new Set()
// The tags of runs you are stopping or removing: a send that has not reached chat.send yet sends
// nothing, as the stop may already have found no brief to stop.
/** @type {Set<string>} */
const briefsWithdrawn = new Set()

/**
 * Sends the run's brief to Talyx and records it; resolves to the new board. The one way a brief is
 * sent: a second call while one is on its way gets that one, a brief Talyx already got is only
 * recorded again, and a run that left the list, got its brief or is being stopped since the
 * caller read its board gets none.
 * @param {Invoke} invoke
 * @param {BoardRun} run
 * @returns {Promise<Board>}
 */
export function sendBrief(invoke, run) {
  const tag = runTag(run)
  const pending = briefsSending.get(tag)
  if (pending) return pending
  const sending = deliverBrief(invoke, run, tag).finally(() => briefsSending.delete(tag))
  briefsSending.set(tag, sending)
  return sending
}

/**
 * @param {Invoke} invoke
 * @param {BoardRun} run
 * @param {string} tag
 * @returns {Promise<Board>}
 */
async function deliverBrief(invoke, run, tag) {
  const chat = hostChat()
  if (!chat)
    throw new Error('This Talyx cannot send messages for modules yet. Copy the brief instead.')
  const bots = chat.bots()
  const talyx = bots.find((bot) => bot.manager)
  if (!talyx)
    throw new Error('Talyx is not among your bots, so there is no one to send the brief to.')
  if (!briefsDelivered.has(tag)) {
    // A run you are stopping or removing gets no brief, and no mark that one may have gone.
    if (briefsWithdrawn.has(tag)) return /** @type {Promise<Board>} */ (invoke(CHANNELS.WORKFLOWS))
    // Before any mark, so a brief that never left is never stopped like a sent one.
    const problem = briefProblem(run, bots)
    if (problem) throw new Error(problem)
    // Read just before sending, as a batch of briefs may reach a run you stopped or removed
    // meanwhile, and marked in the store, so a page opened after Talyx quit knows it may have gone.
    const board = /** @type {Board} */ (await invoke(CHANNELS.MARK_SENDING, runId(run)))
    const now = board.runs.find((candidate) => runTag(candidate) === tag)
    if (!now || runPhase(now) !== 'unsent') return board
    const stretches = stretchesOf(run, bots)
    await chat.send((stretches[0].bot ?? talyx).id, stretchBrief(run, stretches, 0))
    briefsDelivered.add(tag)
  }
  return /** @type {Promise<Board>} */ (invoke(CHANNELS.MARK_SENT, runId(run)))
}

/**
 * Names the run to main by its issue and its start (runs.js RunId).
 * @param {BoardRun} run
 */
function runId(run) {
  return { issue: run.issue, startedAt: run.startedAt }
}

/**
 * Waits for the run's brief if it is on its way, and says whether Talyx has it: a run whose brief
 * arrived must be stopped like a sent one, never only taken off the list.
 * @param {BoardRun} run
 */
async function briefSettled(run) {
  const tag = runTag(run)
  await briefsSending.get(tag)?.catch(() => null)
  return mayHaveBrief(run) || briefsDelivered.has(tag)
}

/**
 * Whether Talyx may have the run's brief, as the store knows: it got it (sentAt), or the page began
 * to send it (sendingAt) and Talyx may have quit before that was recorded. Such a run is stopped,
 * never only taken off the list.
 * @param {BoardRun} run
 */
function mayHaveBrief(run) {
  return Boolean(run.sentAt || run.sendingAt)
}

/**
 * Sends the brief of every running run on the board that Talyx has not got yet, one after another
 * (Talyx's chat holds each behind the turn before it). Resolves to the board read after the last
 * send, whether it arrived or not (the board may have changed meanwhile; the newest board in hand
 * when it cannot be read), and sendFailures ({ run: its tag, message }) for the briefs that did not
 * arrive: those runs offer Send and Copy.
 * On a Talyx that cannot send, nothing is sent.
 * @param {Invoke} invoke
 * @param {Board} board
 * @returns {Promise<{ board: Board, sendFailures: SendFailure[] }>}
 */
export async function sendUnsent(invoke, board) {
  const unsent = board.runs.filter((run) => run.state === 'running' && runPhase(run) === 'unsent')
  /** @type {SendFailure[]} */
  const sendFailures = []
  if (!hostChat()) return { board, sendFailures }
  let latest = board
  for (const run of unsent) {
    try {
      latest = await sendBrief(invoke, run)
    } catch (failure) {
      sendFailures.push({ run: runTag(run), message: /** @type {Error} */ (failure).message })
    }
  }
  // A board that cannot be read again keeps the newest one in hand: it holds the new runs and
  // the briefs recorded as sent.
  const read = /** @type {Promise<Board>} */ (invoke(CHANNELS.WORKFLOWS))
  return { board: await read.catch(() => latest), sendFailures }
}

/**
 * Starts each item ({ action: CHANNELS.START or CHANNELS.START_TASK, input, key }) one after
 * another, then sends the new runs their briefs. An item that fails is reported by its key and the others still start.
 * Resolves to the newest board (null when none started), the keys started, and why the others
 * failed ({ key: message }).
 * @param {Invoke} invoke
 * @param {{ action: typeof CHANNELS.START | typeof CHANNELS.START_TASK, input: unknown, key: string }[]} items
 */
export async function startTasks(invoke, items) {
  /** @type {Board | null} */
  let board = null
  /** @type {string[]} */
  const started = []
  /** @type {Record<string, string>} */
  const failures = {}
  for (const { action, input, key } of items) {
    try {
      board = /** @type {Board} */ (await invoke(action, input))
      started.push(key)
    } catch (failure) {
      failures[key] = /** @type {Error} */ (failure).message
    }
  }
  if (!board) return { board, started, failures, sendFailures: [] }
  return { ...(await sendUnsent(invoke, board)), started, failures }
}

/**
 * Each sent run's status, from Talyx's replies, those of the bots its steps name, and the newest
 * answer of the status routine on the bot watching it (watcherOf; read through `invoke`, none
 * without it).
 * @param {BoardRun[]} runs
 * @param {Invoke | null} [invoke]
 */
export async function readStatuses(runs, invoke = null) {
  return (await checkStatuses(runs, invoke)).statuses
}

/**
 * readStatuses, each bot read on its own: a run whose bots could not all be read keeps its status
 * in `previous` (or has none), so the others still update. `failed` says whether any read failed.
 * @param {BoardRun[]} runs
 * @param {Invoke | null} [invoke]
 * `handOffs` are the runs whose next stretch of steps is due (handOffOf), read from the bots' own
 * chats, never from a status check, which runs without them and may guess.
 * @param {Record<string, PageStatus>} [previous]
 * @returns {Promise<{ statuses: Record<string, PageStatus>, failed: boolean, handOffs: HandOff[] }>}
 */
export async function checkStatuses(runs, invoke = null, previous = {}) {
  const chat = hostChat()
  if (!chat) return { statuses: {}, failed: false, handOffs: [] }
  const bots = chat.bots()
  const managerId = bots.find((bot) => bot.manager)?.id
  const sent = runs.filter((run) => run.state === 'running' && run.sentAt)
  /** @type {Map<string, Bot[]>} */
  const botsByRun = new Map(sent.map((run) => [run.issue, botsOf(run, bots)]))
  // Each bot once, however many runs it carries.
  const replies = await repliesOf(
    chat,
    new Set([...botsByRun.values()].flat().map((bot) => bot.id))
  )
  // Every sent run has its bots in botsByRun.
  const botsFor = (/** @type {BoardRun} */ run) => /** @type {Bot[]} */ (botsByRun.get(run.issue))
  const replied = sent.filter((run) => botsFor(run).every((bot) => bot.id in replies))
  // Only this run's last status: one an earlier run of the issue left speaks for that run alone.
  const before = (/** @type {BoardRun} */ run) => statusOfRun(run, previous[run.issue])
  // The bot whose routine reports on the run: the one that posted its last line, as synced.
  const watcher = (/** @type {BoardRun} */ run) => watcherOf(run, bots, before(run))
  // The status checks and the threads are read side by side: a check that fails or hangs never
  // holds back what the thread and GitHub say.
  const [{ answers: checks, failed: unchecked }, threads] = invoke
    ? await Promise.all([
        routineAnswers(invoke, replied.filter(isWatched).map(watcher)),
        threadReads(invoke, replied.filter(followsThread))
      ])
    : [NO_ANSWERS, /** @type {Record<string, ThreadRead>} */ ({})]
  // A run whose status check could not be read keeps its last status, if it has one, unless its
  // thread speaks; with neither, the chats are all there is.
  const checkFailed = replied.filter((run) => {
    const runner = watcher(run)
    return runner !== null && unchecked.has(runner.id)
  })
  const read = replied.filter(
    (run) =>
      !(checkFailed.includes(run) && before(run) && (threads[run.issue]?.lines.length ?? 0) === 0)
  )
  const unread = sent.filter((run) => !read.includes(run) && before(run))
  /** @type {Record<string, string>} */
  const names = Object.fromEntries(bots.map((bot) => [bot.id, bot.name]))
  /** @type {HandOff[]} */
  const handOffs = []
  const statuses = Object.fromEntries([
    ...unread.map((run) => [run.issue, before(run)]),
    ...read.map((run) => {
      /** @type {Record<string, string[]>} */
      const chats = Object.fromEntries(botsFor(run).map((bot) => [bot.id, replies[bot.id]]))
      const runner = watcher(run)
      // The runner's lines for the run, kept even once they scroll out of the replies read.
      if (runner) chats[runner.id] = noteChat(runner.id, run, chats[runner.id])
      const stretches = stretchesOf(run, bots)
      // The thread speaks beside the bot whose steps it runs, as one more bot doing the work.
      const thread = threadOf(run, stretches, threads)
      const handOff = isWatched(run) ? handOffOf(run, { ...chats, ...thread }, stretches) : null
      if (handOff) handOffs.push(handOff)
      const check = runner ? checks[runner.id] : null
      const mine = withoutEarlyEndings(
        run,
        {
          ...(runner && check ? withCheck(run, chats, runner.id, check) : chats),
          // Once the thread's bot has handed the run on, its thread is history, not the source.
          ...(threadHandedOn(run, stretches, thread) ? {} : thread)
        },
        stretches
      )
      // Activity lists all: the bot's own lines, the check's and the thread's, named as such.
      const shown = {
        ...chats,
        ...(runner && check ? { [`${runner.id}${CHECK}`]: [check.text] } : {}),
        ...thread
      }
      if (runner && check) names[`${runner.id}${CHECK}`] = `${runner.name} (status check)`
      for (const key of Object.keys(thread)) names[key] = THREAD_NAME
      const activity = runActivity(run, shown, names)
      const status = withLastKnown(runStatus(run, mine, managerId), activity, threads[run.issue])
      return [
        run.issue,
        {
          ...status,
          // An answer goes to the bot that started the thread: a thread takes no chat messages.
          ...('by' in status && status.by ? { by: botIdOf(status.by) } : {}),
          ...(threads[run.issue]?.link ? { thread: threads[run.issue].link } : {}),
          activity,
          startedAt: run.startedAt
        }
      ]
    })
  ])
  return {
    statuses: invoke ? await withMergedPulls(invoke, sent, statuses, threads) : statuses,
    failed: replied.length < sent.length || checkFailed.length > 0,
    handOffs
  }
}

// The page checks every few seconds; GitHub needs asking far less often, and gh runs a process.
const PULL_EVERY_MS = 30_000
// When each run's PR was last asked about, by run tag; in memory, so a reload asks again at once.
/** @type {Map<string, number>} */
const pullAskedAt = new Map()

/**
 * A run GitHub shows merged: known, at merged, with its PR, whatever its bots last said.
 * @param {PageStatus} status
 * @param {number | undefined} pr
 * @returns {PageStatus}
 */
function mergedStatus(status, pr) {
  return {
    ...status,
    state: 'known',
    step: 'merged',
    unclear: false,
    ...(pr === undefined ? {} : { pr })
  }
}

const THREAD_NAME = 'T3 Code thread'

/**
 * The bot a chat key names: a status check's or a thread's key carries its bot's id first.
 * @param {string} key
 */
function botIdOf(key) {
  return key.split('#')[0]
}

/**
 * Whether the run's work happens in a T3 Code thread main can find: a run from an issue, in a
 * folder, still watched. A typed task has no folder to find a thread in.
 * @param {BoardRun} run
 */
function followsThread(run) {
  return !isTask(run) && isWatched(run)
}

/**
 * Each run's lines from its T3 Code thread, by issue. A thread main cannot read (no t3, no thread
 * yet) gives none, and the bots' chats speak alone, as before threads were read.
 * @param {Invoke} invoke
 * @param {BoardRun[]} runs
 * @returns {Promise<Record<string, ThreadRead>>}
 */
async function threadReads(invoke, runs) {
  const reads = await Promise.all(
    runs.map((run) =>
      /** @type {Promise<{ lines?: unknown, pulls?: unknown, link?: unknown }>} */ (
        invoke(CHANNELS.THREAD, runId(run))
      ).then(
        ({ lines, pulls, link }) => [
          run.issue,
          {
            lines: Array.isArray(lines) ? lines.map(String) : [],
            pulls: Array.isArray(pulls) ? pulls.filter(Number.isInteger) : [],
            link: typeof link === 'string' && T3_LINK.test(link) ? link : null
          }
        ],
        () => [run.issue, NO_THREAD]
      )
    )
  )
  return Object.fromEntries(reads)
}

/** @typedef {{ lines: string[], pulls: number[], link: string | null }} ThreadRead */
/** @type {ThreadRead} */
const NO_THREAD = { lines: [], pulls: [], link: null }
// The panel links to it, so only a T3 Code web address passes, never another scheme.
const T3_LINK = /^https:\/\/app\.t3\.codes\//

/**
 * The run's thread lines as one more chat, keyed beside the bot whose steps hold the T3 Code
 * thread step (else the last bot), so they stay that bot's once the run moves on; none when the
 * thread has posted nothing for it.
 * @param {BoardRun} run
 * @param {Stretch[]} stretches
 * @param {Record<string, ThreadRead>} threads
 * @returns {Record<string, string[]>}
 */
function threadOf(run, stretches, threads) {
  const lines = threads[run.issue]?.lines ?? []
  if (lines.length === 0) return {}
  const threadSteps = new Set(
    run.workflow.blocks.filter((block) => block.kind === 'thread').map((block) => block.id)
  )
  const owner =
    stretches.find((stretch) => stretch.steps.some((step) => threadSteps.has(step))) ??
    stretches.at(-1)
  return { [`${owner?.bot?.id ?? 'run'}${THREAD}`]: lines }
}

/**
 * Whether two commit hashes, short or full, name the same commit.
 * @param {string} a
 * @param {string} b
 */
function sameCommit(a, b) {
  return a.startsWith(b) || b.startsWith(a)
}

/**
 * Whether the bot whose steps the thread ran has handed the run on to a later bot.
 * @param {BoardRun} run
 * @param {Stretch[]} stretches
 * @param {Record<string, string[]>} thread the thread's lines keyed by its bot (threadOf)
 */
function threadHandedOn(run, stretches, thread) {
  const [key] = Object.keys(thread)
  if (!key || run.handedOn === undefined) return false
  const owner = stretches.findIndex((stretch) => stretch.bot?.id === botIdOf(key))
  return owner !== -1 && owner < run.handedOn
}

/**
 * The status with what an older line said when the newest leaves it out: the PR (or the one T3
 * Code saw the thread open), and the last verdict with its head and round, so Ready to merge and
 * the Done page keep them.
 * @param {RunStatus} status
 * @param {import('./status.js').ActivityLine[]} activity
 * @param {ThreadRead | undefined} thread
 * @returns {RunStatus}
 */
function withLastKnown(status, activity, thread) {
  if (status.state !== 'known') return status
  const said = activity.map((entry) => entry.status).filter((line) => !line.unclear)
  const pr = status.pr ?? said.findLast((line) => line.pr !== undefined)?.pr ?? thread?.pulls.at(-1)
  // A verdict carries over only to the round and commit it judged, never to a later one nobody
  // has judged; among those, the last one given (each source's lines are oldest first; the
  // chats' order against each other is unknown).
  const verdicts = said.filter((line) => line.verdict !== undefined)
  const round = status.round ?? Math.max(0, ...verdicts.map((line) => line.round ?? 0))
  const judged = status.verdict
    ? null
    : (verdicts.findLast(
        (line) =>
          (line.round ?? 0) === round &&
          (!status.head || (line.head !== undefined && sameCommit(status.head, line.head)))
      ) ?? null)
  return {
    ...status,
    ...(pr !== undefined ? { pr } : {}),
    ...(judged?.verdict ? { verdict: judged.verdict } : {}),
    ...(judged?.head && !status.head ? { head: judged.head } : {}),
    ...(judged?.round !== undefined && status.round === undefined ? { round: judged.round } : {})
  }
}

/**
 * The statuses with every run whose PR GitHub shows merged, and closing its issue, at merged,
 * whatever step its bots last named: you may merge on GitHub while the run waits at Ready, and no
 * bot is watching it then. A PR that cannot be read leaves the run where it is.
 * The PR is the one the bots' lines name, else the one T3 Code saw the run's thread open.
 * @param {Invoke} invoke
 * @param {BoardRun[]} runs
 * @param {Record<string, PageStatus>} statuses
 * @param {Record<string, ThreadRead>} threads
 */
async function withMergedPulls(invoke, runs, statuses, threads) {
  const prOf = (/** @type {BoardRun} */ run) => {
    const status = statuses[run.issue]
    return (status?.state === 'known' ? status.pr : undefined) ?? threads[run.issue]?.pulls.at(-1)
  }
  const now = Date.now()
  const open = runs.filter((run) => {
    const status = statuses[run.issue]
    return (
      !isTask(run) &&
      prOf(run) !== undefined &&
      !(status?.state === 'known' && ENDING_STEPS.includes(status.step)) &&
      now - (pullAskedAt.get(runTag(run)) ?? -Infinity) >= PULL_EVERY_MS
    )
  })
  for (const run of open) pullAskedAt.set(runTag(run), now)
  const merged = await Promise.all(
    open.map((run) => {
      const repo = run.issue.split('#')[0]
      return /** @type {Promise<Pull>} */ (invoke(CHANNELS.PULL, { repo, number: prOf(run) })).then(
        (pull) => (pull.state === 'MERGED' && closesIssue(pull, run.issue) ? run.issue : null),
        () => null
      )
    })
  )
  return Object.fromEntries(
    Object.entries(statuses).map(([issue, status]) => [
      issue,
      merged.includes(issue)
        ? mergedStatus(
            status,
            prOf(/** @type {BoardRun} */ (runs.find((run) => run.issue === issue)))
          )
        : status
    ])
  )
}

/**
 * @typedef {{ run: BoardRun, index: number, bot: Bot, text: string }} HandOff The next stretch
 *   of a run (`index`, as stretchesOf numbers them) and what its bot gets.
 */

/**
 * The run's next stretch, due once the bot of the stretch handed last posted, anywhere in its chat,
 * the line of that stretch's last step with a result: the step passed (a NO, or a line without a
 * result, does not hand on). What it made, and its PR, go to the next bot. Null when none is due.
 * @param {BoardRun} run
 * @param {Record<string, string[]>} chats each bot's own replies, by id
 * @param {Stretch[]} stretches
 * @returns {HandOff | null}
 */
function handOffOf(run, chats, stretches) {
  // A run sent before the page handed steps on has no handedOn, and runs as it began.
  if (run.handedOn === undefined) return null
  const index = run.handedOn
  const holder = stretches[index]?.bot
  const next = stretches[index + 1]?.bot
  if (!holder || !next) return null
  const tag = runTag(run)
  const steps = runSteps(run)
  const lastStep = stretches[index].steps.at(-1)
  // The result is what the next bot starts from, so a line without one hands nothing on.
  // The bot's own chat, and its thread, which may post the passed line itself.
  const passed = [...(chats[holder.id] ?? []), ...(chats[`${holder.id}${THREAD}`] ?? [])]
    .flatMap(statusLines)
    .map((line) => parseStatusLine(line, steps))
    .find(
      (status) =>
        status !== null &&
        !status.unclear &&
        status.run === tag &&
        status.step === lastStep &&
        status.result !== undefined
    )
  if (!passed || passed.unclear) return null
  const before = [
    passed.result,
    passed.pr && `PR #${passed.pr}`,
    passed.head && `head ${passed.head}`
  ]
    .filter(Boolean)
    .join('; ')
  return { run, index: index + 1, bot: next, text: stretchBrief(run, stretches, index + 1, before) }
}

// The lines that say a run is ready, merged or done: only its last bot may post them.
const EARLY_ENDINGS = ['ready', 'merged', 'done']

/**
 * The chats without a ready, merged or done line for the run from any bot but the one holding its
 * last stretch, and from that one too until the run was handed to it: a bot whose steps are done
 * cannot end the run, or show it Ready, while bots after it still have steps.
 * @param {BoardRun} run
 * @param {Record<string, string[]>} chats
 * @param {Stretch[]} stretches
 */
function withoutEarlyEndings(run, chats, stretches) {
  const lastIndex = stretches.length - 1
  if (lastIndex <= 0 || run.handedOn === undefined) return chats
  const ender = run.handedOn === lastIndex ? stretches[lastIndex].bot?.id : undefined
  const tag = runTag(run)
  const steps = runSteps(run)
  // A bot with an Approval stop among its steps waits there at ready, which ends nothing.
  const approvals = new Set(
    run.workflow.blocks.filter((block) => block.kind === 'approval').map((block) => block.id)
  )
  const stops = new Set(
    stretches
      .filter((stretch) => stretch.steps.some((step) => approvals.has(step)))
      .map((stretch) => stretch.bot?.id)
  )
  /** @param {string} bot @param {string} line */
  const early = (bot, line) => {
    const status = parseStatusLine(line, steps)
    if (status?.run !== tag || status.unclear || !EARLY_ENDINGS.includes(status.step)) return false
    return !(status.step === 'ready' && stops.has(bot))
  }
  return Object.fromEntries(
    Object.entries(chats).map(([bot, replies]) => [
      bot,
      botIdOf(bot) === ender
        ? replies
        : replies.map((text) =>
            statusLines(text)
              .filter((line) => !early(botIdOf(bot), line))
              .join('\n')
          )
    ])
  )
}

// Names a routine's answer in the activity, beside the bot's own chat.
const CHECK = '#check'
// For each bot and run: the bot's replies about the run as last read, and when they last changed.
// Chat replies carry no time, so a new one (the same line posted again too) counts as just seen.
// In memory only: after a reload every chat counts as just seen, until the next check ends.
/** @type {Map<string, { about: string[], joined: string, at: number }>} */
const chatSeen = new Map()

/**
 * Records the bot's replies about the run and gives them back; when they have scrolled out of the
 * replies read, the ones last seen, so an older check never takes their place.
 * @param {string} botId
 * @param {BoardRun} run
 * @param {string[]} [replies]
 */
function noteChat(botId, run, replies = []) {
  const key = `${botId}\n${runTag(run)}`
  const about = replies.filter((reply) => reply.includes(`[run ${runTag(run)}]`))
  const seen = chatSeen.get(key)
  if (about.length === 0) return seen ? [...replies, ...seen.about] : replies
  const joined = about.join('\n\u0000')
  if (seen?.joined !== joined) chatSeen.set(key, { about, joined, at: Date.now() })
  return replies
}

/**
 * The bot doing the run reports once: its newest chat line, or the routine's answer when that
 * check ended after the bot's chat last changed (or the chat has no line for the run), except over
 * a needs-you the bot asked in its chat, and never with a broken line. Talyx stays Talyx.
 * @param {BoardRun} run
 * @param {Record<string, string[]>} chats
 * @param {string} botId
 * @param {RoutineAnswer} check
 */
function withCheck(run, chats, botId, check) {
  const tag = runTag(run)
  const steps = runSteps(run)
  const found = latestStatus([check.text], tag, steps)
  if (!found || found.unclear) return chats
  const said = latestStatus(chats[botId] ?? [], tag, steps)
  // A broken line names no step.
  const saidStep = said && !said.unclear ? said.step : undefined
  // A question the bot asked in its chat stands: the check runs without the chat and cannot know.
  if (saidStep === 'needs-you') return chats
  // Ready waits on you, so its thread goes quiet: a check never turns that into needs-you.
  if (saidStep === 'ready' && found.step === 'needs-you') return chats
  const seen = chatSeen.get(`${botId}\n${tag}`)
  if (said && seen && check.at <= seen.at) return chats
  return { ...chats, [botId]: [check.text] }
}

// A status check's answer that could not be read, as against one not given yet.
const UNREAD = Symbol('unread')

/** @typedef {{ answers: Record<string, RoutineAnswer>, failed: Set<string> }} RoutineReads */
/** @type {RoutineReads} */
const NO_ANSWERS = { answers: {}, failed: new Set() }

/**
 * The newest status-check answer of each bot watching a run (`answers`, by bot id; none when it
 * has none yet), and the bots whose answer could not be read (`failed`). Read for every watched
 * run, also one waiting on you, whose routine is paused: its last answer may be what said so.
 * @param {Invoke} invoke
 * @param {(Bot | null)[]} watchers
 * @returns {Promise<RoutineReads>}
 */
async function routineAnswers(invoke, watchers) {
  const profiles = [...new Set(watchers.flatMap((bot) => (bot ? [bot.id] : [])))]
  const answers = await Promise.all(
    profiles.map((profile) =>
      /** @type {Promise<{ answer: RoutineAnswer | null }>} */ (
        invoke(CHANNELS.ROUTINE_ANSWER, { profile })
      ).then(
        ({ answer }) => /** @type {const} */ ([profile, answer]),
        () => /** @type {const} */ ([profile, UNREAD])
      )
    )
  )
  const given = /** @type {(readonly [string, RoutineAnswer])[]} */ (
    answers.filter(([, answer]) => answer && answer !== UNREAD)
  )
  return {
    answers: Object.fromEntries(given),
    failed: new Set(answers.filter(([, answer]) => answer === UNREAD).map(([profile]) => profile))
  }
}

/**
 * Talyx, and every bot a step of the run names, by id or by the name you know it by.
 * @param {BoardRun} run
 * @param {Bot[]} bots
 */
function botsOf(run, bots) {
  const named = run.workflow.blocks.map((block) => block.botId).filter(Boolean)
  return bots.filter((bot) => bot.manager || named.some((name) => matches(bot, name)))
}

/**
 * The bot a step names, by profile id or by the name you know it by; null when none matches.
 * @param {Bot[]} bots
 * @param {string | undefined} name
 */
export function botNamed(bots, name) {
  return bots.find((bot) => matches(bot, name)) ?? null
}

/**
 * The names the run's steps give their bots, as written, each once.
 * @param {BoardRun} run
 */
function stepBotNames(run) {
  return [...new Set(run.workflow.blocks.flatMap((block) => (block.botId ? [block.botId] : [])))]
}

/**
 * @typedef {{ bot: Bot | null, steps: string[] }} Stretch The steps one bot is handed in a row
 *   (`bot` null: Talyx, on a Talyx that lists no bots).
 */

/**
 * The run's steps cut into stretches, each one bot's: a step naming a bot other than Talyx starts
 * a stretch, and a step naming no bot, or Talyx, joins the stretch before it. The steps before the
 * first such step are Talyx's, unless they are only the start, which then joins the first bot's
 * stretch: Talyx would have nothing to do. A workflow naming no other bot is one stretch, Talyx's.
 * @param {{ workflow: import('./workflow.js').WorkflowDraft }} run
 * @param {Bot[]} bots
 * @returns {Stretch[]}
 */
export function stretchesOf(run, bots) {
  const manager = bots.find((bot) => bot.manager) ?? null
  /** @type {Stretch[]} */
  const stretches = []
  for (const block of pipeline(run.workflow)) {
    const named = block.botId ? botNamed(bots, block.botId) : null
    const worker = named && !named.manager ? named : null
    const last = stretches.at(-1)
    if (worker && last?.bot !== worker) stretches.push({ bot: worker, steps: [block.id] })
    else if (last) last.steps.push(block.id)
    else stretches.push({ bot: manager, steps: [block.id] })
  }
  const [first, second] = stretches
  if (second && first.bot === manager && first.steps.length === 1) {
    second.steps.unshift(...first.steps)
    stretches.shift()
  }
  return stretches
}

/**
 * Why the run's brief cannot be sent, or null: a step names a bot that is not yours, or the run
 * would have to be handed back (handBackProblem).
 * @param {BoardRun} run
 * @param {Bot[]} bots
 */
function briefProblem(run, bots) {
  const missing = stepBotNames(run).filter((name) => !botNamed(bots, name))
  if (missing.length > 0)
    return `${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} not among your bots, so the brief was not sent. Add the bot, or change the step to a bot of yours.`
  const back = handBackProblem(run.workflow, bots)
  return back ? `${back} The brief was not sent.` : null
}

/**
 * Why a run of the workflow would have to be handed back to a bot, or null: one bot has steps on
 * both sides of another's, or a NO goes back into another bot's steps. Workflows hands a run on
 * only forward. The editor shows it too, so it is not found first at Start.
 * @param {import('./workflow.js').WorkflowDraft} workflow
 * @param {Bot[]} bots
 */
export function handBackProblem(workflow, bots) {
  const stretches = stretchesOf({ workflow }, bots)
  const back = stretches.find(
    (stretch, index) => stretches.findIndex((other) => other.bot === stretch.bot) !== index
  )
  if (back)
    return `${back.bot?.name} has steps on both sides of another bot’s, which Workflows cannot hand back yet.`
  const holder = (/** @type {string} */ id) =>
    stretches.findIndex((stretch) => stretch.steps.includes(id))
  const crossing = workflow.edges.some(
    (edge) => edge.when === 'no' && holder(edge.from) !== holder(edge.to)
  )
  return crossing
    ? 'A NO in this workflow goes back to another bot’s step, which Workflows cannot hand back yet.'
    : null
}

// A bot that posts one line and ends its turn leaves the run where it is: the page hands a run
// on only from the last step's line, and nothing asks the bot to go on.
const DO_THEM_ALL =
  'Do them all now, in this one turn: post each step’s line as you finish it, and end your turn only after your last step’s line.'

/**
 * What the bot of one stretch gets: the brief, its steps, and either how to end the run (the last
 * stretch) or how to hand it on: a result on its last step's line once that step passed, which
 * the page passes to the next bot (handOffsOf). `before` is what the bot before it made.
 * @param {BoardRun} run
 * @param {Stretch[]} stretches
 * @param {number} index
 * @param {string} [before]
 */
export function stretchBrief(run, stretches, index, before) {
  const { steps } = stretches[index]
  const last = index === stretches.length - 1
  return [
    run.brief,
    '',
    `Your steps: ${steps.join(', ')}.`,
    DO_THEM_ALL,
    last
      ? ending(run)
      : `Once your last step (${steps.at(-1)}) has passed, add result="…" to its line: what you made, for the next bot. Then post nothing more for this run.`,
    ...(before ? [`Before you: ${before}`] : [])
  ].join('\n')
}

/**
 * The brief shown on the page and copied: what the first bot gets, with the bots as they are now.
 * @param {BoardRun} run
 */
export function shownBrief(run) {
  return stretchBrief(run, stretchesOf(run, hostChat()?.bots() ?? []), 0)
}

/**
 * A step names a bot by its profile id or by the name you know it by: "T3 Tots" or t3-tots.
 * @param {Bot} bot
 * @param {string | null | undefined} name
 */
function matches(bot, name) {
  const wanted = kebab(name ?? '')
  return wanted !== '' && (kebab(bot.id) === wanted || kebab(bot.name) === wanted)
}

/** @param {string} text */
function kebab(text) {
  return text.trim().toLowerCase().replace(/\s+/g, '-')
}

/**
 * Each bot's replies, by id; a bot whose read failed is left out.
 * @param {Chat} chat
 * @param {Set<string>} botIds
 * @returns {Promise<Record<string, string[]>>}
 */
async function repliesOf(chat, botIds) {
  const ids = [...botIds]
  const reads = await Promise.allSettled(ids.map((id) => chat.replies(id, REPLIES_READ)))
  return Object.fromEntries(
    reads.flatMap((read, index) => (read.status === 'fulfilled' ? [[ids[index], read.value]] : []))
  )
}

/**
 * Takes a run off the list without telling its bots, once a brief on its way has settled (so it
 * never arrives for a run already gone). Resolves to the new board.
 * @param {Invoke} invoke
 * @param {BoardRun} run
 */
export async function removeTask(invoke, run) {
  await briefSettled(run)
  const board = /** @type {Board} */ (await invoke(CHANNELS.REMOVE_RUN, runId(run)))
  briefsDelivered.delete(runTag(run))
  return board
}

/**
 * Takes off every run its bots say is finished (finishedRuns), one after another, keeping a merged
 * issue or a done task's result with the finished ones. The main side refuses a run you asked to
 * stop, so a page holding an older list cannot take it off; such a run, or one whose removal
 * failed, stays for the next check while the others still leave. Resolves to the newest board (null
 * when none left), whether any failed to leave, and why the first of them did (null when none).
 * @param {Invoke} invoke
 * @param {FinishedStatus[]} finished
 */
export async function finishRuns(invoke, finished) {
  /** @type {Board | null} */
  let board = null
  let failed = false
  /** @type {string | null} */
  let reason = null
  for (const status of finished) {
    const ending = {
      issue: status.run,
      startedAt: status.startedAt,
      result: status.step === 'done' ? (status.result ?? '') : null,
      merged: status.step === 'merged',
      pr: status.pr ?? null,
      // What its Done page keeps showing once the run leaves the list.
      verdict: status.verdict,
      round: status.round,
      head: status.head,
      shots: runShots(status.activity)
    }
    board = /** @type {Board | null} */ (
      await invoke(CHANNELS.FINISH_RUN, ending).catch((error) => {
        failed = true
        reason ??= error?.message ?? null
        return board
      })
    )
  }
  return { board, failed, reason }
}

/**
 * "Let T3 Tots merge": asks the bot that would end the run (mergingBot) to merge its PR at `head`,
 * the full SHA GitHub reports and the page showed, so nothing pushed after that is merged. The PR's
 * `Closes #n` closes the issue; the bot then reports merged.
 * @param {BoardRun} run
 * @param {StatusFields | null | undefined} status
 * @param {string | null | undefined} head
 */
export async function askBotToMerge(run, status, head) {
  const chat = hostChat()
  if (!chat) throw new Error('This Talyx cannot send messages for modules yet. Merge on GitHub.')
  if (status?.step !== 'ready' || !status.pr || !head || !FULL_SHA.test(head))
    throw new Error(`${run.issue} is not ready to merge yet.`)
  const bot = mergingBot(run, chat.bots())
  if (!bot) throw new Error('No bot of this workflow is among your bots, so no one can merge.')
  await chat.send(bot.id, mergeMessage(run, status, head))
  return bot
}

const FULL_SHA = /^[0-9a-f]{40}$/

/**
 * @param {BoardRun} run
 * @param {StatusFields} status
 * @param {string} head
 */
function mergeMessage(run, status, head) {
  const [repo, number] = run.issue.split('#')
  return [
    `Merge PR #${status.pr} in ${repo} for ${run.issue} now, at head ${head} only:`,
    `gh pr merge ${status.pr} --repo ${repo} --match-head-commit ${head}`,
    `Merge it only if both /merge-check answers are still YES and CI is green, and make sure issue #${number} is closed.`,
    `Then post: [run ${runTag(run)}] step=merged pr=${status.pr}`
  ].join('\n')
}

/**
 * Why the bot must not be asked to merge yet, as a sentence; null when it may. What the bots say
 * (the PR's number, the head they checked) is only a claim: GitHub must show that PR open, made in
 * this repo for this run's issue, on that head and with no check failed or still running, so
 * nobody merges another PR, or commits no check saw.
 * @param {PullRead} pull
 * @param {StatusFields} status
 * @param {BoardRun} run
 */
export function mergeBlocker(pull, status, run) {
  if (pull.state === 'none') return 'The bots reported no PR for this task.'
  if (pull.state === 'loading') return 'Reading the PR…'
  if (pull.state === 'failed') return 'GitHub could not be read, so the PR’s state is unknown.'
  const { number, state, head, checks, fork } = pull.value
  if (state !== 'OPEN') return `PR #${number} is ${state.toLowerCase()}.`
  if (fork)
    return `PR #${number} comes from a fork, so the bots did not make it. Review it on GitHub.`
  if (!closesIssue(pull.value, run.issue))
    return `PR #${number} does not close ${run.issue}: its body has no "Closes ${run.issue}", or it is not against the default branch. Review it on GitHub.`
  if (!status.head) return 'The bots did not say which commit they checked. Check it again.'
  if (!head.startsWith(status.head))
    return `The PR has new commits since the bots checked ${status.head}. Check it again before merging.`
  if (checks.failed > 0) return `${counted(checks.failed, 'check')} failed on GitHub.`
  if (checks.pending > 0) return `${counted(checks.pending, 'check')} still running on GitHub.`
  return null
}

/**
 * The bot "Let … merge" would ask, to name it on the button; null when none can be asked.
 * @param {BoardRun} run
 */
export function botToMerge(run) {
  const chat = hostChat()
  return chat ? mergingBot(run, chat.bots()) : null
}

/**
 * The bot asked to merge: the Merge PR block's, else the bot of the run's last stretch (the one
 * whose merged ends the run), else the bot doing it.
 * @param {BoardRun} run
 * @param {Bot[]} bots
 * @returns {Bot | null}
 */
function mergingBot(run, bots) {
  const named = run.workflow.blocks.find((block) => block.kind === 'merge')?.botId
  const last = stretchesOf(run, bots).at(-1)?.bot
  return (
    (named ? botNamed(bots, named) : null) ??
    (last && !last.manager ? last : null) ??
    workingBot(run, bots)
  )
}

/**
 * The bot doing the run: the Merge PR block's, else the first a step names.
 * @param {BoardRun} run
 * @param {Bot[]} bots
 * @returns {Bot | null}
 */
function workingBot(run, bots) {
  const workers = botsOf(run, bots).filter((bot) => !bot.manager)
  const mergeBot = run.workflow.blocks.find((block) => block.kind === 'merge')?.botId
  return workers.find((bot) => matches(bot, mergeBot)) ?? workers[0] ?? null
}

/**
 * Who does the run: its working bot, or Talyx when no step names another bot; null when the bot a
 * step names is not among yours.
 * @param {BoardRun} run
 * @param {Bot[]} bots
 * @returns {Bot | null}
 */
function runningBot(run, bots) {
  const manager = bots.find((bot) => bot.manager)
  return workingBot(run, bots) ?? (namesWorker(run, manager) ? null : (manager ?? null))
}

/**
 * The bot watching the run: the one that posted its last line, which may not be the bot its steps
 * name (Talyx can do a step itself, or hand it to another bot); before any line, or while the line
 * is unclear or from a bot no longer yours, the bot doing it (runningBot).
 * ponytail: before the first line the fallback may be a bot not handed anything yet.
 * @param {BoardRun} run
 * @param {Bot[]} bots
 * @param {PageStatus | null | undefined} status this run's status (statusOfRun)
 * @returns {Bot | null}
 */
function watcherOf(run, bots, status) {
  const by = status?.state === 'known' ? status.by : undefined
  return bots.find((bot) => bot.id === by) ?? runningBot(run, bots)
}

/**
 * The status when it was read for this run, never one an earlier run of the same issue left.
 * @param {BoardRun} run
 * @param {PageStatus | null | undefined} status
 */
function statusOfRun(run, status) {
  return status?.startedAt === run.startedAt ? status : undefined
}

/**
 * Whether a step names a bot other than Talyx.
 * @param {BoardRun} run
 * @param {Bot | undefined} manager
 */
function namesWorker(run, manager) {
  return run.workflow.blocks.some(
    (block) => block.botId && !(manager && matches(manager, block.botId))
  )
}

/**
 * Ends a run the way its state calls for. At Ready the bots are done (and may be merging at your
 * request), so it is only taken off the list; otherwise it is stopped.
 * @param {Invoke} invoke
 * @param {BoardRun} run
 * @param {PageStatus | null | undefined} status
 */
export function endRun(invoke, run, status) {
  return isReady(run, status) ? removeTask(invoke, run) : stopRun(invoke, run, status)
}

/**
 * Whether endRun tells bots to stop: a sent run that is still working.
 * @param {BoardRun} run
 * @param {PageStatus | null | undefined} status
 */
export function endRunStops(run, status) {
  return mayHaveBrief(run) && !isReady(run, status)
}

/**
 * The button that ends a run, named for what endRun does with it.
 * @param {BoardRun} run
 * @param {PageStatus | null | undefined} status
 */
export function endRunLabel(run, status) {
  if (isReady(run, status)) return 'I merged it: remove task'
  return mayHaveBrief(run) ? 'Stop task' : 'Remove task'
}

/**
 * Ready to merge: the bots are done. A typed task's Approval stop is only waiting for your OK.
 * @param {BoardRun} run
 * @param {PageStatus | null | undefined} status
 */
function isReady(run, status) {
  if (isTask(run)) return false
  return status?.state === 'known' && status.step === 'ready'
}

/**
 * Stops a run: once Talyx has its brief, tells the bot that posted its last line, the bot doing it
 * and Talyx, each once, to stop the work and report stopped, so removing the run never leaves bots
 * building unseen. Then removes it. When one cannot be told, the run stays and the error says why
 * (the page then offers Remove anyway). The run is marked stopping before any message, so a stop
 * that reaches only some bots (whose `stopped` would otherwise end the run) keeps it on the list
 * until you try again or remove it.
 * @param {Invoke} invoke
 * @param {BoardRun} run
 * @param {PageStatus | null} [status] the run's status, naming who posted its last line
 */
export async function stopRun(invoke, run, status = null) {
  const tag = runTag(run)
  briefsWithdrawn.add(tag)
  try {
    return await stopAndRemove(invoke, run, status)
  } finally {
    briefsWithdrawn.delete(tag)
  }
}

/**
 * stopRun's work, while no brief of the run can start to send.
 * @param {Invoke} invoke
 * @param {BoardRun} run
 * @param {PageStatus | null} status
 */
async function stopAndRemove(invoke, run, status) {
  // A brief still on its way may arrive: then the bots have the run, and must be told to stop.
  if (await briefSettled(run)) {
    const chat = hostChat()
    if (!chat)
      throw new Error(
        'This Talyx cannot send messages for modules, so the bots were not told to stop.'
      )
    const bots = chat.bots()
    const manager = bots.find((bot) => bot.manager)
    const worker = workingBot(run, bots)
    // A workflow whose steps name no bot is Talyx's alone to stop.
    if (!manager || (namesWorker(run, manager) && !worker))
      throw new Error(
        'The bots doing this task are not among your bots, so they were not told to stop.'
      )
    // A stretch on its way to its bot may arrive: wait, then read who has one from main's board.
    const tag = runTag(run)
    await handOffsSending.get(tag)?.catch(() => null)
    for (const key of handOffsUnsent.keys())
      if (key.startsWith(`${tag}#`)) handOffsUnsent.delete(key)
    const marked = /** @type {Board} */ (await invoke(CHANNELS.MARK_STOPPING, runId(run)))
    const now = marked?.runs?.find((candidate) => runTag(candidate) === tag) ?? run
    const handed = stretchesOf(now, bots)
      .slice(0, (now.handedOn ?? 0) + 1)
      .map((stretch) => stretch.bot)
    const poster = watcherOf(run, bots, statusOfRun(run, status))
    // Talyx last: its stopped is the one that ends a run it does alone.
    const workers = [
      ...new Set([...handed, poster, worker].flatMap((bot) => (bot && !bot.manager ? [bot] : [])))
    ]
    try {
      for (const bot of workers) await chat.send(bot.id, stopMessage(run))
      await chat.send(manager.id, stopMessage(run))
    } catch (failure) {
      // The page shows the marked run: half-stopped, with Stop again and Remove anyway.
      throw Object.assign(/** @type {Error} */ (failure), { board: marked })
    }
  }
  return removeTask(invoke, run)
}

// Hand-offs claimed in the store whose send failed, by run tag and stretch: sent again, without a
// new claim, at the next check. In memory only: a Talyx that quits between a claim and its send
// loses that hand-off (the run waits at the last step; Stop and start again), where a brief is
// sent again instead, as a stretch sent twice would have its bot do the work twice.
/** @type {Map<string, HandOff>} */
const handOffsUnsent = new Map()
// The hand-off on its way for each run tag, so a stop waits for it and then tells its bot.
/** @type {Map<string, Promise<Board | null>>} */
const handOffsSending = new Map()

/**
 * Hands each due stretch (checkStatuses' handOffs), and each whose send failed before, to its bot:
 * claimed in the store first (MARK_HANDED), so it goes out once whichever page asks, and only for a
 * run still on the board, worked on and not being stopped. Resolves to the newest board main gave
 * (null when none), sendFailures for the stretches that did not arrive (they go again next check),
 * and the tags of the runs whose stretch arrived.
 * @param {Invoke} invoke
 * @param {Board} board
 * @param {HandOff[]} due
 * @returns {Promise<{ board: Board | null, sendFailures: SendFailure[], handed: string[] }>}
 */
export async function handOnRuns(invoke, board, due) {
  /** @type {Board | null} */
  let latest = null
  /** @type {SendFailure[]} */
  const sendFailures = []
  const chat = hostChat()
  if (!chat) return { board: latest, sendFailures, handed: [] }
  const all = new Map([
    ...handOffsUnsent,
    ...due.map((handOff) => /** @type {const} */ ([handOffKey(handOff), handOff]))
  ])
  /** @type {string[]} */
  const handed = []
  for (const [key, handOff] of all) {
    const tag = runTag(handOff.run)
    const now = board.runs.find((run) => runTag(run) === tag)
    if (!now) handOffsUnsent.delete(key)
    if (!now || !isWatched(now) || briefsWithdrawn.has(tag)) continue
    const sending = handOn(invoke, chat, handOff, key)
    handOffsSending.set(tag, sending)
    try {
      latest = (await sending) ?? latest
      if (!handOffsUnsent.has(key)) handed.push(tag)
    } catch (failure) {
      sendFailures.push({ run: tag, message: /** @type {Error} */ (failure).message })
    } finally {
      handOffsSending.delete(tag)
    }
  }
  return { board: latest, sendFailures, handed }
}

/** @param {HandOff} handOff */
function handOffKey(handOff) {
  return `${runTag(handOff.run)}#${handOff.index}`
}

/**
 * One hand-off: the claim (unless an earlier one stands), then the send. A refused claim (another
 * page handed it, or the run moved on) sends nothing and gives the board as main has it now.
 * @param {Invoke} invoke
 * @param {Chat} chat
 * @param {HandOff} handOff
 * @param {string} key
 * @returns {Promise<Board | null>}
 */
async function handOn(invoke, chat, handOff, key) {
  /** @type {Board | null} */
  let board = null
  if (!handOffsUnsent.has(key)) {
    try {
      const claim = { ...runId(handOff.run), index: handOff.index }
      board = /** @type {Board} */ (await invoke(CHANNELS.MARK_HANDED, claim))
    } catch {
      return /** @type {Promise<Board>} */ (invoke(CHANNELS.WORKFLOWS))
    }
    handOffsUnsent.set(key, handOff)
  }
  // A stop that began meanwhile wins: it tells this bot to stop, so it gets no steps.
  if (briefsWithdrawn.has(runTag(handOff.run))) return board
  await chat.send(handOff.bot.id, handOff.text)
  handOffsUnsent.delete(key)
  return board
}

/** @param {BoardRun} run */
function stopMessage(run) {
  return [
    `Stop working on the Workflows task ${run.issue}. If you started a thread or a check for it, stop that too.`,
    'Push nothing more. Merge nothing. Leave the PR and the branch as they are.',
    `Then reply with exactly this line, as plain text (no tool needed): [run ${runTag(run)}] step=stopped`
  ].join('\n')
}

/**
 * Answers a run that needs you: your words go to the bot that asked (watcherOf), which carries on.
 * A manager can do a step itself instead of handing it on, so the bot a step names may know nothing
 * of the run; the bot doing it is only the fallback for a status that does not say who posted it.
 * @param {BoardRun} run
 * @param {string} text
 * @param {PageStatus | null} [status]
 */
export async function answerBots(run, text, status = null) {
  const answer = text.trim()
  if (!answer) throw new Error('Type what the bot should do next.')
  const chat = hostChat()
  if (!chat) throw new Error('This Talyx cannot send messages for modules yet. Answer in its chat.')
  const bots = chat.bots()
  const bot = watcherOf(run, bots, statusOfRun(run, status))
  if (!bot) throw new Error('No bot of this workflow is among your bots, so no one can be asked.')
  await chat.send(
    bot.id,
    [
      `About the Workflows task ${run.issue}: ${answer}`,
      `Carry on from where it stopped, and keep posting [run ${runTag(run)}] status lines.`
    ].join('\n')
  )
  return bot
}

/**
 * Which runs each bot's status routine watches: every sent, running run goes to the bot that posts
 * its lines (watcherOf), except one you asked to stop or one waiting on you; every other bot of
 * yours watches none, so its routine pauses.
 * @param {BoardRun[]} runs
 * @param {Bot[]} bots
 * @param {Record<string, PageStatus>} [statuses]
 */
export function statusRoutines(runs, bots, statuses = {}) {
  /** @type {Record<string, string[]>} */
  const routines = Object.fromEntries(bots.map((bot) => [bot.id, []]))
  // A run waiting on you (Ready to merge, Needs you) has nothing to check until you act.
  const watched = runs.filter(
    (run) => isWatched(run) && !waitsOnYou(statusOfRun(run, statuses[run.issue]))
  )
  for (const run of watched) {
    const bot = watcherOf(run, bots, statusOfRun(run, statuses[run.issue]))
    if (bot) routines[bot.id].push(run.issue)
  }
  return routines
}

// Even with nothing changed on the board, sync again this often, so a routine deleted, paused or
// edited in the engine is put back.
const RESYNC_MS = 5 * 60_000
// What the routines were last set to and when, so an unchanged board asks the engine little.
/** @type {{ key: string | null, at: number }} */
let synced = { key: null, at: 0 }

/**
 * Brings the bots' status routines in line with the board. Best effort: when it fails (no engine,
 * as in npm run dev), the next check tries again, and the bots still post after every check.
 * Resolves to false when the engine refused, else true (also when nothing needed syncing).
 * @param {Invoke} invoke
 * @param {BoardRun[]} runs
 * @param {Record<string, PageStatus>} [statuses]
 * @param {number} [now]
 * @returns {Promise<boolean>}
 */
export async function syncRoutines(invoke, runs, statuses = {}, now = Date.now()) {
  const chat = hostChat()
  if (!chat) return true
  const routines = statusRoutines(runs, chat.bots(), statuses)
  const last = lastLines(
    runs.filter((run) => Object.values(routines).flat().includes(run.issue)),
    statuses
  )
  // The run tags, not only the issues, so a restarted issue gets its new tag watched.
  const key = JSON.stringify([routines, runs.filter(isWatched).map(runTag), last])
  if (key === synced.key && now - synced.at < RESYNC_MS) return true
  synced = { key, at: now }
  return invoke(CHANNELS.SYNC_ROUTINES, { routines, last }).then(
    () => true,
    () => {
      synced = { key: null, at: 0 }
      return false
    }
  )
}

/**
 * The step and round of each run's last known line, by issue, for its routine to start from; a
 * run with no known line yet has none.
 * @param {BoardRun[]} runs
 * @param {Record<string, PageStatus>} statuses
 */
function lastLines(runs, statuses) {
  return Object.fromEntries(
    runs.flatMap((run) => {
      const status = statusOfRun(run, statuses[run.issue])
      return status?.state === 'known'
        ? [[run.issue, { step: status.step, round: status.round ?? 0 }]]
        : []
    })
  )
}

/**
 * Every run whose bots say it is merged, done or stopped, which then leaves the list (finishRuns);
 * never one you asked to stop, which leaves only when the stop got through to every bot, or by
 * Remove anyway. Each status names the start of the run it was read for, and main finishes only
 * that run, never a later run of the same issue.
 * @param {Record<string, PageStatus>} statuses
 * @param {BoardRun[]} runs
 * @returns {FinishedStatus[]}
 */
export function finishedRuns(statuses, runs) {
  const stopping = new Set(
    runs.filter((run) => runPhase(run) === 'stopping').map((run) => run.issue)
  )
  return Object.values(statuses).filter(
    /** @returns {status is FinishedStatus} */
    (status) =>
      status.state === 'known' &&
      ENDING_STEPS.includes(status.step) &&
      !stopping.has(status.run) &&
      typeof status.startedAt === 'string'
  )
}
