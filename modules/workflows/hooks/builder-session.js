// @ts-check
// Build with Talyx's loop: send Talyx the request, draw its plan as it streams, check its draft,
// test the draft on sample data step by step, and on a failed step ask Talyx for a fix, at most
// MAX_TEST_RUNS test runs per request. It waits on replies, so it lives in the kernel (hooks/).
import {
  DRAFT_FENCE,
  builtDraft,
  buildBrief,
  runsBrief,
  draftChanges,
  editedBlocks,
  fixBrief,
  laidOut,
  readPlan
} from '../builder.js'
import {
  CHANGED_SINCE_TEST,
  builderNow,
  changeMessage,
  fixedText,
  isBusy,
  isTested,
  noteEdited,
  say,
  setBuilder,
  setRun
} from '../builder-state.js'
import { WorkflowError, blankWorkflow } from '../editor.js'
import { botNamed, hostChat, startTasks } from '../live.js'
import {
  MAX_TEST_RUNS,
  commandOf,
  fallbackSample,
  judgeReply,
  newTestRun,
  nextStep,
  stepAction,
  testBrief,
  took,
  withStep
} from '../test-run.js'
import { CHANNELS } from '../channels.js'
import { noteSendFailures } from '../page-state.js'
import { counted } from '../status.js'
import { KIND_LABELS, stepCount } from '../workflow.js'

/** @typedef {import('../workflow.js').WorkflowDraft} WorkflowDraft */
/** @typedef {import('../workflow.js').Block} Block */
/** @typedef {import('../test-run.js').TestRun} TestRun */
/** @typedef {import('../test-run.js').TestStep} TestStep */
/** @typedef {import('talyx-module-host').ModuleBot} Bot */
/** @typedef {import('talyx-module-host').ModuleChat} Chat */
/** @typedef {import('talyx-module-host').ModuleReply} Reply */

/**
 * What a session works with: main, the editor's draft as it is now and the way to change it (one
 * Undo step), and the signal Stop aborts.
 * @typedef {object} Session
 * @property {import('../channels.js').Invoke} invoke
 * @property {() => WorkflowDraft} draft
 * @property {(next: WorkflowDraft) => void} setDraft
 * @property {AbortSignal} signal
 */

export class StoppedError extends Error {
  name = 'StoppedError'
}

// A build or fix answer always carries a draft: one without is not the answer to this ask.
const hasDraft = (/** @type {string} */ text) => text.includes('```' + DRAFT_FENCE)
// What a reply stopped before it finished fails with.
const STOPPED_REPLY = 'it was stopped before it finished'
// A bot step longer than this is taken as stuck.
const REPLY_TIMEOUT_MS = 15 * 60_000
// A reply that does not answer the message is taken as its answer only after this long with no
// other: the bot may have been answering an earlier message first.
const OTHER_REPLY_MS = 3 * 60_000
// Without watch (older Talyx), how often the replies are read while waiting.
const POLL_MS = 3000
// How many of a bot's newest replies are read to tell a new one from the last.
const REPLIES_SEEN = 20
// How much of a step's reply the next bot gets, as a real run's result=: plenty for a plan.
const BEFORE_MAX = 4000
// A safety bound on steps in one test run: NO lines go back at most maxRounds times each.
const MAX_STEPS = 60

/**
 * Builds or changes the workflow from the request, then tests it.
 * @param {Session} session
 * @param {string} request
 */
export async function build(session, request) {
  const chat = connectedChat()
  say({ kind: 'you', text: request })
  setBuilder({ status: 'building', attempts: 0, result: null })
  const bots = chat.bots()
  const brief = buildBrief({ request, draft: session.draft(), bots })
  const built = await askForDraft(session, brief, hasDraft)
  if (!built) return setBuilder({ status: 'idle', preview: null })
  session.setDraft(built.draft)
  setBuilder({ preview: null, sample: built.sample })
  say({
    kind: 'note',
    tone: 'good',
    text: `Built: ${counted(stepCount(built.draft) + 1, 'block')}, every path ends. I will test it on a sample ${sampleWord(built.draft)} first, so nothing changes.`,
    aside: ''
  })
  await test(session)
}

/**
 * From a workflow's Tasks screen: asks Talyx about the workflow and its running tasks. An answer
 * in words ends there; a change comes back as a draft, shown as a diff, for the editor to take up
 * and test (Open in editor and test). Nothing changes the saved workflow or the running tasks.
 * @param {Session} session
 * @param {{ request: string, tasks: { ref: string, title: string, line: string | null }[] }} ask
 */
export async function askAboutTasks(session, { request, tasks }) {
  const chat = connectedChat()
  say({ kind: 'you', text: request })
  setBuilder({ status: 'building', result: null, pending: null })
  const saved = session.draft()
  const brief = runsBrief({ request, draft: saved, bots: chat.bots(), tasks })
  // A question gets an answer in words, so any reply answers it.
  const built = await askForDraft(session, brief, () => true)
  setBuilder({ status: 'idle', preview: null })
  if (!built) return
  const changes = draftChanges(saved, built.draft)
  if (changes.length === 0) return
  setBuilder({ pending: built.draft, sample: built.sample })
  say({ kind: 'diff', changes, n: nextRun() })
  say({ kind: 'pending', opened: false })
}

/**
 * Sends Talyx `brief` and reads its answer as it streams: the plan in the conversation, the phases
 * and blocks drawn on the canvas. A draft that does not check goes back to Talyx once with what is
 * wrong. Resolves to the checked draft, or null when Talyx answered without one.
 * @param {Session} session
 * @param {string} brief
 * @param {(text: string) => boolean} ours Whether an ended reply answers this brief.
 * @returns {Promise<{ draft: WorkflowDraft, sample: import('../builder.js').Sample | null, prose: string } | null>}
 */
async function askForDraft(session, brief, ours) {
  const chat = connectedChat()
  const talyx = manager(chat)
  let problem = ''
  for (let tries = 0; tries < 2; tries += 1) {
    const message = say({ kind: 'talyx', text: '', streaming: true })
    const base = session.draft()
    const reply = await ask(
      chat,
      talyx.id,
      tries === 0 ? brief : retryBrief(brief, problem),
      session,
      (text) => {
        const plan = readPlan(text)
        changeMessage(message, { text: plan.prose })
        const planned = Number(/(\d+) blocks?\b/.exec(plan.prose)?.[1] ?? 0) || null
        if (plan.blocks.length > 0)
          setBuilder({
            planned,
            preview: laidOut({ ...blankWorkflow(), ...base, blocks: plan.blocks, edges: [] })
          })
      },
      ours
    )
    const plan = readPlan(reply.text)
    changeMessage(message, { text: plan.prose || reply.error || '', streaming: false })
    if (reply.error) throw new Error(`Talyx could not answer: ${reply.error}`)
    if (plan.json === undefined && !plan.error) return null
    try {
      if (plan.error) throw new WorkflowError(plan.error)
      return { ...builtDraft(plan.json, { base, bots: chat.bots() }), prose: plan.prose }
    } catch (failure) {
      if (!(failure instanceof WorkflowError)) throw failure
      problem = failure.message
      say({
        kind: 'note',
        tone: 'bad',
        text: `The draft has a problem: ${failure.message}`,
        aside: ''
      })
    }
  }
  setBuilder({ preview: null })
  say({
    kind: 'note',
    tone: 'bad',
    text: 'Talyx’s draft still has a problem, so the canvas is unchanged. Say what to change, or build it with Blocks.',
    aside: ''
  })
  return null
}

/**
 * @param {string} brief
 * @param {string} problem
 */
function retryBrief(brief, problem) {
  return `${brief}\n\nYour last draft could not be used: ${problem}\nSend the whole draft again, fixed, in one ${'```'}workflow-draft block.`
}

/**
 * Runs a test of the draft on sample data; a failed step goes to Talyx for a fix and a new test,
 * up to MAX_TEST_RUNS runs, then it stops and asks.
 * @param {Session} session
 */
export async function test(session) {
  const draft = session.draft()
  const builder = builderNow()
  const n = nextRun()
  const attempt = builder.attempts + 1
  const sample = builder.sample ?? fallbackSample(draft)
  let run = newTestRun({ draft, sample, n, now: Date.now() })
  setBuilder({ status: 'testing', attempts: attempt, sample })
  setRun(run)
  say({ kind: 'run', n })
  run = await runSteps(session, draft, run)
  setRun(run)
  if (run.state === 'passed') return passed(run, draft)
  if (run.state === 'stopped') return
  const failed = run.steps.find((step) => step.state === 'failed')
  if (!failed) return
  say({
    kind: 'note',
    tone: 'bad',
    text: `${failed.title} failed`,
    aside: `Test run ${n} · ${took(failed.startedAt, failed.endedAt)}`
  })
  if (attempt >= MAX_TEST_RUNS) return giveUp()
  await fix(session, run, failed)
}

/**
 * Each step in the order a run meets it, NO lines going back while rounds are left.
 * @param {Session} session
 * @param {WorkflowDraft} draft
 * @param {TestRun} start
 * @returns {Promise<TestRun>}
 */
async function runSteps(session, draft, start) {
  let run = start
  let before = ''
  /** @type {{ to: string | null, round: number }} */
  let at = { to: run.steps[0]?.blockId ?? null, round: 1 }
  for (let count = 0; at.to && count < MAX_STEPS; count += 1) {
    const block = /** @type {Block} */ (draft.blocks.find((one) => one.id === at.to))
    run = { ...withStep(run, block.id, stepStarting(at.round)), current: block.id }
    setRun(run)
    let step
    try {
      step = await runStep(session, { draft, block, run, round: at.round, before })
    } catch (failure) {
      if (!(failure instanceof StoppedError)) throw failure
      run = withStep(run, block.id, { state: 'waiting', startedAt: null })
      return { ...run, state: 'stopped', current: null, endedAt: Date.now() }
    }
    run = withStep(run, block.id, { ...step.patch, endedAt: Date.now() })
    setRun(run)
    if (step.patch.state === 'failed') return { ...run, state: 'failed', endedAt: Date.now() }
    // The next bot works from what this one made, as a real task's next bot gets a result.
    before = step.patch.output ? step.patch.output.slice(0, BEFORE_MAX) : before
    const next = nextStep({ draft, block, verdict: step.verdict, round: at.round })
    if ('outOfRounds' in next) {
      const reason = `Still NO after ${counted(at.round, 'round')}`
      run = withStep(run, block.id, { state: 'failed', reason, note: reason })
      return { ...run, state: 'failed', endedAt: Date.now() }
    }
    at = next
  }
  return { ...run, state: 'passed', current: null, endedAt: Date.now() }
}

/** @param {number} round @returns {Partial<TestStep>} */
function stepStarting(round) {
  return { state: 'running', round, startedAt: Date.now(), endedAt: null, reason: null }
}

/**
 * One step of a test: what it did, and the answer of a step that can say NO.
 * @param {Session} session
 * @param {{ draft: WorkflowDraft, block: Block, run: TestRun, round: number, before: string }} step
 * @returns {Promise<{ patch: Partial<TestStep>, verdict: 'YES' | 'NO' | null }>}
 */
async function runStep(session, step) {
  const { block, run } = step
  const action = stepAction(block)
  if (action === 'start')
    return {
      patch: {
        state: 'passed',
        input: `${run.sample.title}\n\n${run.sample.body}`,
        output: run.sample.title,
        fields: { sample: run.ref, labels: run.sample.labels.join(', ') || 'none' },
        note: `Sample #${run.n - 1}`
      },
      verdict: null
    }
  if (action === 'simulated')
    return {
      patch: {
        state: 'simulated',
        input: block.instruction,
        output: `${KIND_LABELS[block.kind]} is simulated in a test: it runs only on a live task.`,
        note: 'Simulated in test'
      },
      verdict: null
    }
  if (action === 'command') return runCommand(session, block)
  return runBot(session, step)
}

/**
 * @param {Session} session
 * @param {Block} block
 * @returns {Promise<{ patch: Partial<TestStep>, verdict: null }>}
 */
async function runCommand(session, block) {
  const command = /** @type {string} */ (commandOf(block))
  if (session.signal.aborted) throw new StoppedError('Stopped.')
  // Stop stops the command in main too, with whatever it started.
  const run = crypto.randomUUID()
  // A page torn down while it leaves cannot cancel; main's timeout still ends the command.
  const cancel = () => session.invoke(CHANNELS.CANCEL_TEST_COMMAND, { run }).catch(() => null)
  session.signal.addEventListener('abort', cancel)
  const result = /** @type {import('../sandbox.js').CommandResult} */ (
    await session
      .invoke(CHANNELS.TEST_COMMAND, { command, workflowId: session.draft().id, run })
      .finally(() => session.signal.removeEventListener('abort', cancel))
  )
  if (session.signal.aborted) throw new StoppedError('Stopped.')
  const passed = result.exitCode === 0
  const reason =
    result.exitCode === null
      ? 'It ran too long and was stopped'
      : `It exited with code ${result.exitCode}`
  return {
    patch: {
      state: passed ? 'passed' : 'failed',
      input: command,
      output: result.output.trim(),
      fields: {
        command,
        'exit code': String(result.exitCode ?? 'stopped'),
        where:
          result.where === 'copy'
            ? 'A throwaway copy of the repo'
            : 'An empty folder (this workflow has no repo yet)'
      },
      reason: passed ? null : reason,
      note: passed ? 'Exit 0' : reason
    },
    verdict: null
  }
}

/**
 * @param {Session} session
 * @param {{ draft: WorkflowDraft, block: Block, run: TestRun, round: number, before: string }} step
 * @returns {Promise<{ patch: Partial<TestStep>, verdict: 'YES' | 'NO' | null }>}
 */
async function runBot(session, step) {
  const chat = connectedChat()
  const { draft, block, run } = step
  const bot = block.botId ? botNamed(chat.bots(), block.botId) : manager(chat)
  if (!bot) {
    const reason = `${block.botId} is not in your roster`
    return { patch: { state: 'failed', reason, note: reason }, verdict: null }
  }
  const input = testBrief(step)
  setRun(withStep(builderNow().runs.find((one) => one.n === run.n) ?? run, block.id, { input }))
  // A bot that still had an earlier message queued answers that first: wait for the reply to this
  // step's own tag.
  const reply = await ask(
    chat,
    bot.id,
    input,
    session,
    () => {},
    (text) => text.includes(run.tag)
  )
  const judged = judgeReply({ draft, block, run, reply })
  return {
    patch: {
      state: judged.state,
      input,
      output: judged.output,
      lines: judged.lines,
      fields: judged.fields,
      checks: judged.checks,
      reason: judged.reason,
      note: judged.note
    },
    verdict: judged.verdict
  }
}

/**
 * Asks Talyx for a fix of the failed step, shows it as a diff, applies it with the blocks marked
 * "Edited by Talyx", and tests again.
 * @param {Session} session
 * @param {TestRun} run
 * @param {TestStep} failed
 */
async function fix(session, run, failed) {
  setBuilder({ status: 'fixing' })
  const before = session.draft()
  const block = /** @type {Block} */ (before.blocks.find((one) => one.id === failed.blockId))
  const brief = fixBrief({
    draft: before,
    bots: connectedChat().bots(),
    block,
    input: failed.input,
    output: [failed.output, ...failed.lines].join('\n'),
    reason: failed.reason ?? 'It failed',
    attempt: run.n
  })
  const built = await askForDraft(session, brief, hasDraft)
  if (!built) return giveUp()
  const changes = draftChanges(before, built.draft)
  if (changes.length === 0) return giveUp()
  noteEdited(before.blocks, editedBlocks(changes))
  session.setDraft(built.draft)
  setBuilder({ preview: null })
  say({ kind: 'diff', changes, n: nextRun() })
  say({ kind: 'note', tone: 'progress', text: 'Testing again.', aside: '' })
  await test(session)
}

/**
 * @param {TestRun} run
 * @param {WorkflowDraft} draft
 */
function passed(run, draft) {
  setBuilder({ status: 'tested' })
  const fixed = fixedText(builderNow(), run.n)
  if (fixed)
    say({
      kind: 'note',
      tone: 'good',
      text: fixed,
      aside: `attempt ${builderNow().attempts} of ${MAX_TEST_RUNS}`
    })
  const simulated = run.steps.filter((step) => step.state === 'simulated').map((step) => step.title)
  say({
    kind: 'talyx',
    streaming: false,
    text: [
      `**Test passed.** Every block finished on test run ${run.n} in ${took(run.startedAt, run.endedAt)}.`,
      '',
      `It used a sample ${sampleWord(draft)} only: nothing was pushed, no PR was opened and nothing was merged.${simulated.length > 0 ? ` ${simulated.join(' and ')} ${simulated.length > 1 ? 'were' : 'was'} simulated.` : ''}`
    ].join('\n')
  })
  say({ kind: 'results', n: run.n })
  say({ kind: 'live', answered: false })
}

function giveUp() {
  setBuilder({ status: 'failed' })
  const { runs: all, attempts } = builderNow()
  const runs = all.slice(-attempts)
  const tried = runs
    .map((run) => {
      const failed = run.steps.find((step) => step.state === 'failed')
      return `- Test run ${run.n}: ${failed ? `${failed.title}: ${failed.reason}` : run.state}`
    })
    .join('\n')
  say({
    kind: 'talyx',
    streaming: false,
    text: `I stopped after ${counted(runs.length, 'test run')}, so this does not loop on.\n\n${tried}\n\nWhat should I change? You can also edit the blocks yourself and test again.`
  })
  say({ kind: 'retry' })
}

/** The number the next test run of this request gets. */
function nextRun() {
  return builderNow().runs.length + 1
}

/**
 * Stops what the session is doing: the step it waits on, and the loop after it. A builder left
 * busy with no session (its editor closed mid-run) stops too, so it never stays Testing.
 * @param {AbortController | null} controller
 */
export function stop(controller) {
  controller?.abort()
  const builder = builderNow()
  if (!isBusy(builder)) return
  const running = builder.runs.find((run) => run.state === 'running')
  if (running) setRun({ ...running, state: 'stopped', current: null, endedAt: Date.now() })
  setBuilder({ status: 'stopped', preview: null })
  say({ kind: 'note', tone: 'bad', text: 'Stopped.', aside: '' })
}

/**
 * Sends `text` to the bot and resolves to its reply once it ended: followed as it streams where
 * Talyx can watch a reply, else read every few seconds.
 * @param {Chat} chat
 * @param {string} botId
 * @param {string} text
 * @param {Session} session
 * @param {(text: string) => void} onPartial
 * @param {(text: string) => boolean} [ours] Whether an ended reply answers this message; one that
 *   does not is taken only if no other ends within OTHER_REPLY_MS.
 * @returns {Promise<Reply>}
 */
function ask(chat, botId, text, session, onPartial, ours = () => true) {
  if (session.signal.aborted) return Promise.reject(new StoppedError('Stopped.'))
  return new Promise((resolve, reject) => {
    /** @type {() => void} */
    let unwatch = () => {}
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let other
    let done = false
    const timer = setTimeout(
      () => finish(null, new Error('No answer in 15 minutes.')),
      REPLY_TIMEOUT_MS
    )
    const onAbort = () => finish(null, new StoppedError('Stopped.'))
    /**
     * @param {Reply | null} reply
     * @param {Error | null} [error]
     */
    const finish = (reply, error = null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      clearTimeout(other)
      unwatch()
      session.signal.removeEventListener('abort', onAbort)
      if (reply) resolve(reply)
      else reject(error)
    }
    session.signal.addEventListener('abort', onAbort)
    if (chat.watch) {
      const watch = chat.watch
      // Watched once the message is in the chat, so the reply followed is the one to it.
      chat.send(botId, text).then(
        () => {
          if (done) return
          unwatch = watch(botId, (reply) => {
            onPartial(reply.text)
            if (reply.streaming) return clearTimeout(other)
            if (reply.stopped) return finish({ ...reply, error: reply.error ?? STOPPED_REPLY })
            if (reply.error || ours(reply.text)) return finish(reply)
            clearTimeout(other)
            other = setTimeout(() => finish(reply), OTHER_REPLY_MS)
          })
          // A reply that had already ended finished the wait inside watch, before unwatch was set.
          if (done) unwatch()
        },
        (error) => finish(null, error)
      )
      return
    }
    pollReply(chat, botId, text, session.signal).then(finish, (error) => finish(null, error))
  })
}

/**
 * Older Talyx: sends, then reads the newest replies every few seconds until a new one stops
 * changing. A new reply is told by the replies read changing, never by its text alone, so one that
 * says what the last one said still ends the wait.
 * ponytail: a reply that pauses longer than POLL_MS mid-stream is read as ended, and REPLIES_SEEN
 * replies all alike hide a new one; Talyx with chat.watch has neither gap.
 * @param {Chat} chat
 * @param {string} botId
 * @param {string} text
 * @param {AbortSignal} signal
 * @returns {Promise<Reply>}
 */
export async function pollReply(chat, botId, text, signal) {
  const read = async () => JSON.stringify(await chat.replies(botId, REPLIES_SEEN))
  const before = await read()
  await chat.send(botId, text)
  let last = before
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
    if (signal.aborted) throw new StoppedError('Stopped.')
    const now = await read()
    const newest = /** @type {string[]} */ (JSON.parse(now)).at(-1)
    if (newest !== undefined && now !== before && now === last)
      return { text: newest, streaming: false, error: null, stopped: false }
    last = now
  }
}

/** @returns {Chat} */
function connectedChat() {
  const chat = hostChat()
  if (!chat) throw new Error('This Talyx cannot send bots messages. Update Talyx to build with it.')
  return chat
}

/** @param {Chat} chat */
function manager(chat) {
  const talyx = chat.bots().find((bot) => bot.manager)
  if (!talyx) throw new Error('Talyx is not in the roster yet.')
  return talyx
}

/** @param {WorkflowDraft} draft */
function sampleWord(draft) {
  return draft.blocks.some((block) => block.kind === 'start-task') ? 'task' : 'issue'
}

/**
 * Run live test: saves the draft as the workflow's next version, then starts one real task through
 * the normal Workflows path (its brief to Talyx). Resolves to the saved workflow's id, the board
 * after, and why the task did not start (null when it did): the save stands either way, so a retry
 * starts on the saved workflow. A brief that did not arrive is told by its task's Send button.
 * @param {import('../channels.js').Invoke} invoke
 * @param {WorkflowDraft} draft
 * @param {{ issue: unknown, folder: string } | { text: string }} task
 * @returns {Promise<{ saved: string, board: import('../page-state.js').Board, failure: string | null }>}
 */
export async function runLive(invoke, draft, task) {
  if (!isTested(builderNow(), draft)) throw new Error(CHANGED_SINCE_TEST)
  const saved = /** @type {{ board: import('../page-state.js').Board, saved: string }} */ (
    await invoke(CHANNELS.SAVE_WORKFLOW, draft)
  )
  const item =
    'text' in task
      ? {
          action: CHANNELS.START_TASK,
          input: { workflowId: saved.saved, text: task.text, links: [] },
          key: 'live'
        }
      : { action: CHANNELS.START, input: { ...task, workflowId: saved.saved }, key: 'live' }
  const started = await startTasks(invoke, [
    /** @type {{ action: typeof CHANNELS.START | typeof CHANNELS.START_TASK, input: unknown, key: string }} */ (
      item
    )
  ])
  noteSendFailures(started.sendFailures)
  return {
    saved: saved.saved,
    board: started.board ?? saved.board,
    failure: started.failures.live ?? null
  }
}
