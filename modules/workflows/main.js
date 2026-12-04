// @ts-check
import { execFile, spawn } from 'node:child_process'
import { closeSync, openSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { GH_CANDIDATES, REPO, ownerAvatars, runFirstFound, viewIssue, viewPull } from './github.js'
import { displayPath, findCheckouts, isCheckoutOf } from './checkouts.js'
import {
  APPROVAL_LINE,
  RunError,
  SHOTS_LINE,
  briefFor,
  finishRun,
  isWatched,
  markSeen,
  markSending,
  markHanded,
  markSent,
  markStopping,
  removeRun,
  runOf,
  startRun,
  startTask
} from './runs.js'
import { readInbox } from './sources.js'
import { closesIssue, isShotPath, runSteps, runTag, statusTemplate } from './status.js'
import { findThread, t3Candidates, tellThread, threadLines } from './t3.js'
import { latestRoutineAnswer, syncStatusRoutine } from './routine.js'
import { readStore, writeStore } from './store.js'
import { deleteWorkflow, saveWorkflow } from './editor.js'
import { runInThrowawayCopy } from './sandbox.js'
import { workflowProblems } from './workflow.js'
import { CHANNELS } from './channels.js'

/** @typedef {import('./channels.js').ModuleContext} ModuleContext */
/** @typedef {import('./github.js').RunGh} RunGh */
/** @typedef {import('./runs.js').Run} Run */
/** @typedef {import('./store.js').Store} Store */
/** @typedef {import('./t3.js').RunT3} RunT3 */

/**
 * A handler's input as the page sent it, before each field is checked where it is read.
 * @typedef {{ [field: string]: unknown } | null | undefined} InputFields
 */

const GH_TIMEOUT_MS = 30_000
const GH_MAX_OUTPUT_BYTES = 16 * 1024 * 1024

/**
 * `gh` is how GitHub is read and `t3` how a run's T3 Code thread is; a test gives its own.
 * @param {ModuleContext} ctx
 * @param {RunGh} [gh]
 * @param {RunT3} [t3]
 */
export function activate(
  ctx,
  gh = (args) => runFirstFound(GH_CANDIDATES, execGh, args),
  t3 = (args) => runT3(t3Candidates(homedir()), args)
) {
  handleInbox(ctx, gh)
  handleFolders(ctx)
  handleRuns(ctx, gh)
  handleThreads(ctx, t3)
  handleEditor(ctx)
}

// A Done page shows a handful; the store keeps every finished run, so each stays small.
const SHOTS_KEPT = 20
const HEAD = /^[0-9a-f]{7,40}$/

/**
 * The evidence a finished run keeps, as the page read it from the bots: only screenshot paths a
 * status line may name, a verdict of two booleans, a whole round and a commit hash.
 * @param {InputFields} input
 * @returns {Pick<import('./runs.js').RunEnding, 'verdict' | 'round' | 'head' | 'shots'>}
 */
function evidenceInput(input) {
  const verdict = fields(input?.verdict)
  const shots = Array.isArray(input?.shots)
    ? input.shots.filter(isShotPath).slice(0, SHOTS_KEPT)
    : []
  return {
    ...(typeof verdict?.okToMerge === 'boolean' && typeof verdict.coversIssue === 'boolean'
      ? { verdict: { okToMerge: verdict.okToMerge, coversIssue: verdict.coversIssue } }
      : {}),
    ...(Number.isInteger(input?.round) && /** @type {number} */ (input?.round) > 0
      ? { round: /** @type {number} */ (input?.round) }
      : {}),
    ...(typeof input?.head === 'string' && HEAD.test(input.head) ? { head: input.head } : {}),
    ...(shots.length > 0 ? { shots } : {})
  }
}

/**
 * A run's T3 Code thread: its status lines, read straight from the thread. The thread is found
 * once (the bot starts it after the brief) and then only read.
 * @param {ModuleContext} ctx
 * @param {RunT3} t3
 */
function handleThreads(ctx, t3) {
  /** @type {Map<string, string>} */
  const found = new Map()
  // Threads already read and found to be another run's, by run tag: each is read once.
  /** @type {Map<string, Set<string>>} */
  const passed = new Map()
  ctx.handle(CHANNELS.THREAD, async (input) => {
    const run = runOf(readStore(ctx.dataDir), runIdInput(input))
    const tag = runTag(run)
    const known = found.get(tag)
    const others = passed.get(tag) ?? new Set()
    passed.set(tag, others)
    const threadId =
      known ??
      (run.folder
        ? await findThread(t3, {
            folder: run.folder,
            tag,
            since: Date.parse(run.startedAt),
            others
          })
        : null)
    if (!threadId) return { lines: [], link: null, pulls: [] }
    found.set(tag, threadId)
    const { lines, link, pulls, working } = await threadLines(t3, threadId, tag)
    // The bot that started the thread passes the rules on in its own words, which may drop them;
    // the thread hears them word for word once, when found still at work and posting no line.
    if (!known && working && lines.length === 0) {
      await tellThread(t3, threadId, threadRules(run))
      ctx.log.info(`[Workflows] Told the T3 Code thread of ${run.issue} how to report`)
    }
    return { lines, link, pulls }
  })
}

/**
 * What a run's T3 Code thread is told, so Workflows can follow it: the status line, the steps and
 * the shots rule, as the brief gives them.
 * @param {import('./runs.js').Run} run
 */
function threadRules(run) {
  return [
    `Workflows follows this thread for ${runTag(run)}. As you finish each step, end that reply with its status line, alone on its own line.`,
    statusTemplate(run),
    `<step> is one of ${runSteps(run).join(', ')}. Always include round=<n> (1 on the first pass); leave out other fields you don't know yet. With step=needs-you, add reason="…".`,
    APPROVAL_LINE,
    SHOTS_LINE
  ].join('\n')
}

/**
 * The inbox: issues, one issue, and the owners' pictures (fetched once each).
 * @param {ModuleContext} ctx
 * @param {RunGh} gh
 */
function handleInbox(ctx, gh) {
  /** @type {Map<string, string>} */
  const avatars = new Map()
  ctx.handle(CHANNELS.ISSUES, () => readInbox({ gh }))
  ctx.handle(CHANNELS.ISSUE, (input) => viewIssue(gh, input))
  ctx.handle(CHANNELS.PULL, (input) => viewPull(gh, input))
  ctx.handle(CHANNELS.AVATARS, async (input) => {
    const owners = Array.isArray(input) ? input : []
    const missing = owners.filter((owner) => !avatars.has(owner))
    Object.entries(await ownerAvatars(missing, fetch)).forEach(([owner, url]) =>
      avatars.set(owner, url)
    )
    return Object.fromEntries(
      owners.flatMap((owner) => (avatars.has(owner) ? [[owner, avatars.get(owner)]] : []))
    )
  })
}

/**
 * Where a repo is on this computer: the remembered and found checkouts, or the chooser.
 * @param {ModuleContext} ctx
 */
function handleFolders(ctx) {
  ctx.handle(CHANNELS.CHECKOUTS, (input) => {
    const repo = repoInput(fields(input)?.repo)
    const remembered = readStore(ctx.dataDir).repos.find((link) => link.repo === repo)?.folder
    const found = findCheckouts(repo, homedir())
    const paths =
      remembered && isCheckoutOf(remembered, repo)
        ? [remembered, ...found.filter((path) => path !== remembered)]
        : found
    return paths.map(folderOption)
  })
  ctx.handle(CHANNELS.PICK_FOLDER, async (input) => {
    const repo = repoInput(fields(input)?.repo)
    if (typeof ctx.pickFolder !== 'function')
      throw new RunError('This Talyx cannot open a folder chooser yet. Type the folder instead.')
    const picked = await ctx.pickFolder({ title: `Where is ${repo} on this computer?` })
    if (picked === null) return { cancelled: true }
    checkoutFolder(picked, repo)
    return { cancelled: false, folder: folderOption(picked) }
  })
}

/**
 * The board, and the changes to it: start and remove a run.
 * @param {ModuleContext} ctx
 * @param {RunGh} gh
 */
function handleRuns(ctx, gh) {
  ctx.handle(CHANNELS.WORKFLOWS, () => board(readStore(ctx.dataDir), ctx))
  ctx.handle(CHANNELS.OPEN_SHOT, (input) => openFile(shotFile(fields(input)?.path)))
  ctx.handle(CHANNELS.SHOT_IMAGE, (input) => shotImage(shotFile(fields(input)?.path)))
  ctx.handle(CHANNELS.START, (value) => {
    const input = fields(value)
    const { store, run } = startRun(readStore(ctx.dataDir), {
      issue: issueInput(input?.issue),
      workflowId: String(input?.workflowId ?? ''),
      folder: checkoutFolder(input?.folder, fields(input?.issue)?.repo),
      now: Date.now()
    })
    writeStore(ctx.dataDir, store)
    ctx.log.info(`[Workflows] Started ${run.issue}`)
    return board(store, ctx)
  })
  ctx.handle(CHANNELS.START_TASK, (input) => {
    const { store, run } = startTask(readStore(ctx.dataDir), {
      workflowId: String(fields(input)?.workflowId ?? ''),
      ...taskInput(input),
      now: Date.now()
    })
    writeStore(ctx.dataDir, store)
    ctx.log.info(`[Workflows] Started ${run.issue}`)
    return board(store, ctx)
  })
  ctx.handle(CHANNELS.MARK_SENDING, (input) => {
    const before = readStore(ctx.dataDir)
    const store = markSending(before, runIdInput(input), Date.now())
    // A run that is gone, sent or being stopped gets no mark, and the file is not written.
    if (store !== before) writeStore(ctx.dataDir, store)
    return board(store, ctx)
  })
  ctx.handle(CHANNELS.MARK_SENT, (input) => {
    const store = markSent(readStore(ctx.dataDir), runIdInput(input), Date.now())
    writeStore(ctx.dataDir, store)
    return board(store, ctx)
  })
  ctx.handle(CHANNELS.MARK_HANDED, (input) => {
    const index = fields(input)?.index
    const claim = { ...runIdInput(input), index: typeof index === 'number' ? index : NaN }
    const store = markHanded(readStore(ctx.dataDir), claim)
    writeStore(ctx.dataDir, store)
    return board(store, ctx)
  })
  ctx.handle(CHANNELS.MARK_STOPPING, (input) => {
    const store = markStopping(readStore(ctx.dataDir), runIdInput(input), Date.now())
    writeStore(ctx.dataDir, store)
    return board(store, ctx)
  })
  ctx.handle(CHANNELS.FINISH_RUN, async (value) => {
    const input = fields(value)
    const id = runIdInput(value)
    const merged = input?.merged === true
    const pr = Number.isInteger(input?.pr) ? /** @type {number} */ (input?.pr) : null
    if (merged) await requireMerged(gh, id.issue, pr)
    const store = finishRun(readStore(ctx.dataDir), id, {
      result: resultInput(input?.result),
      merged,
      pr,
      ...evidenceInput(input)
    })
    writeStore(ctx.dataDir, store)
    return board(store, ctx)
  })
  // One sync at a time, so two pages (or two quick board changes) never both create a routine.
  let syncing = Promise.resolve()
  /** @type {Set<string>} */
  const logged = new Set()
  ctx.handle(CHANNELS.SYNC_ROUTINES, async (input) => {
    const routines = routinesInput(fields(input)?.routines)
    const last = fields(input)?.last
    const sync = syncing.then(() => syncRoutines(ctx, { routines, last }, logged))
    syncing = sync.catch(() => {})
    return sync
  })
  // A check ends at most every 5 minutes, so an answer read in the last minute is reused.
  /** @type {Map<string, { answer: import('./routine.js').RoutineAnswer | null, readAt: number }>} */
  const answers = new Map()
  // One read per bot at a time: a hung engine is asked once, not on every check.
  /** @type {Map<string, Promise<import('./routine.js').RoutineAnswer | null>>} */
  const reading = new Map()
  ctx.handle(CHANNELS.ROUTINE_ANSWER, async (input) => {
    const profile = profileInput(fields(input)?.profile)
    const cached = answers.get(profile)
    if (cached && Date.now() - cached.readAt < ANSWER_FRESH_MS) return { answer: cached.answer }
    const read =
      reading.get(profile) ??
      latestRoutineAnswer(ctx.engine, profile).then(
        (answer) => (answers.set(profile, { answer, readAt: Date.now() }), answer)
      )
    reading.set(profile, read)
    read.then(
      () => reading.delete(profile),
      () => reading.delete(profile)
    )
    // The routine is only a fallback: while the engine is slow, the page goes on with the thread
    // and GitHub and the last answer, and this read lands for a later check.
    const answer = await Promise.race([read, waitFor(ROUTINE_WAIT_MS, cached?.answer ?? null)])
    return { answer }
  })
  ctx.handle(CHANNELS.MARK_SEEN, (value) => {
    const input = fields(value)
    const store = markSeen(
      readStore(ctx.dataDir),
      String(input?.issue ?? ''),
      String(input?.at ?? ''),
      Date.now()
    )
    writeStore(ctx.dataDir, store)
    return board(store, ctx)
  })
  ctx.handle(CHANNELS.REMOVE_RUN, (input) => {
    const store = removeRun(readStore(ctx.dataDir), runIdInput(input))
    writeStore(ctx.dataDir, store)
    return board(store, ctx)
  })
}

/**
 * Save from the editor: the workflow's next version; runs keep the version they started with.
 * @param {ModuleContext} ctx
 */
function handleEditor(ctx) {
  ctx.handle(CHANNELS.SAVE_WORKFLOW, (input) => {
    const { store, workflow } = saveWorkflow(readStore(ctx.dataDir), input)
    writeStore(ctx.dataDir, store)
    ctx.log.info(`[Workflows] Saved ${workflow.id} v${workflow.version}`)
    return { board: board(store, ctx), saved: workflow.id }
  })
  ctx.handle(CHANNELS.DELETE_WORKFLOW, (value) => {
    const input = fields(value)
    const store = deleteWorkflow(readStore(ctx.dataDir), String(input?.id ?? ''))
    writeStore(ctx.dataDir, store)
    ctx.log.info(`[Workflows] Deleted ${input?.id}`)
    return board(store, ctx)
  })
  // A test run's Run a command step: in a throwaway copy of the workflow's repo, if it has one.
  ctx.handle(CHANNELS.TEST_COMMAND, (value) => {
    const input = fields(value)
    const command = typeof input?.command === 'string' ? input.command.trim() : ''
    if (!command || command.length > COMMAND_MAX || command.includes('\n'))
      throw new Error('A test runs one command line of up to 500 characters.')
    const link = readStore(ctx.dataDir).repos.find((repo) => repo.workflowId === input?.workflowId)
    ctx.log.info(`[Workflows] Test command in a throwaway copy${link ? ` of ${link.repo}` : ''}`)
    const run = typeof input?.run === 'string' ? input.run : ''
    const controller = new AbortController()
    // With no run id it cannot be cancelled, only timed out, and shares no entry with another.
    if (run) commands.set(run, controller)
    return runInThrowawayCopy({
      command,
      folder: link?.folder ?? null,
      signal: controller.signal
    }).finally(() => commands.delete(run))
  })
  // Stop on a test run: the command it waits on stops, with every process it started.
  ctx.handle(CHANNELS.CANCEL_TEST_COMMAND, (value) => {
    commands.get(String(fields(value)?.run ?? ''))?.abort()
    return null
  })
}

// Each test command running, by the run id the page gave it, so Stop can stop it.
/** @type {Map<string, AbortController>} */
const commands = new Map()

const COMMAND_MAX = 500

export function deactivate() {}

/**
 * Everything the page draws: workflows with what stops them, repo links, and runs with their brief.
 * @param {Store} store
 * @param {ModuleContext} ctx
 */
function board(store, ctx) {
  return {
    // Talyx before the folder chooser has no ctx.pickFolder: the page offers a typed path then.
    canPickFolder: typeof ctx.pickFolder === 'function',
    workflows: store.workflows.map((workflow) => ({
      ...workflow,
      problems: workflowProblems(workflow)
    })),
    repos: store.repos.map((link) => ({ ...link, label: displayPath(link.folder, homedir()) })),
    runs: store.runs.map((run) => ({ ...run, brief: briefFor(run) })),
    finished: store.finished
  }
}

const TEXT_MAX = 4000
const LINKS_MAX = 10
const RESULT_MAX = 2000

/**
 * The page's input as fields to check one by one. Only a type: `?.` on any value the page can
 * send reads undefined for a field it lacks.
 * @param {unknown} input
 */
function fields(input) {
  return /** @type {InputFields} */ (input)
}

/**
 * The run a page's call is about: its issue and when it started, so a call that arrives late never
 * reaches a later run of the same issue.
 * @param {unknown} value
 * @returns {import('./runs.js').RunId}
 */
function runIdInput(value) {
  const input = fields(value)
  return { issue: String(input?.issue ?? ''), startedAt: String(input?.startedAt ?? '') }
}

/**
 * A typed task from the page: its text, and web links (blank lines dropped).
 * @param {unknown} value
 */
function taskInput(value) {
  const input = fields(value)
  const text = typeof input?.text === 'string' ? input.text.trim() : ''
  if (!text) throw new RunError('What should the bots do? Type the task first.')
  if (text.length > TEXT_MAX) throw new RunError(`Keep the task under ${TEXT_MAX} characters.`)
  const links = (Array.isArray(input?.links) ? input.links : [])
    .map((link) => (typeof link === 'string' ? link.trim() : ''))
    .filter(Boolean)
  if (links.length > LINKS_MAX) throw new RunError(`Add at most ${LINKS_MAX} links.`)
  for (const link of links)
    if (!/^https?:\/\/\S+$/.test(link))
      throw new RunError(`${link.slice(0, 80)} is not a web address (http or https).`)
  return { text, links }
}

/**
 * The result a done run reported, or null for one that ended any other way.
 * @param {unknown} result
 */
function resultInput(result) {
  return typeof result === 'string' ? result.slice(0, RESULT_MAX) : null
}

/** @param {unknown} value */
function issueInput(value) {
  const issue = fields(value)
  if (
    !(
      typeof issue?.repo === 'string' &&
      REPO.test(issue.repo) &&
      typeof issue.number === 'number' &&
      Number.isInteger(issue.number) &&
      typeof issue.title === 'string' &&
      typeof issue.url === 'string' &&
      issue.url.startsWith(`https://github.com/${issue.repo}/issues/`)
    )
  )
    throw new RunError('That is not a GitHub issue.')
  return { repo: issue.repo, number: issue.number, title: issue.title, url: issue.url }
}

/**
 * Syncs each bot's routine with the runs the page gives it, but only runs main itself sees as
 * watched (running, briefed, not being stopped), each with the last line the page read for it.
 * Each failure is logged once, not every 30 s.
 * @param {ModuleContext} ctx
 * @param {{ routines: Record<string, string[]>, last: unknown }} sync
 * @param {Set<string>} logged
 */
async function syncRoutines(ctx, { routines, last }, logged) {
  const runs = readStore(ctx.dataDir)
    .runs.filter(isWatched)
    .map((run) => withLastLine(run, last))
  const results = await Promise.allSettled(
    Object.entries(routines).map(([profile, issues]) =>
      syncStatusRoutine(
        ctx.engine,
        profile,
        runs.filter((run) => issues.includes(run.issue))
      )
    )
  )
  const failed = results.filter((result) => result.status === 'rejected')
  for (const failure of failed) {
    const message = `[Workflows] Status routine: ${failure.reason?.message ?? failure.reason}`
    if (logged.has(message)) continue
    logged.add(message)
    ctx.log.warn?.(message)
  }
  if (failed.length > 0) throw new RunError('The bots’ status routines could not be updated.')
  // Recovered: a failure that comes back later is worth a line in the log again.
  logged.clear()
}

/**
 * The run with the last line the page read for it ({ [issue]: { step, round } }), kept only when
 * the step is one of the run's and the round a count: a routine nobody watches gets no free text.
 * @param {Run} run
 * @param {unknown} last
 * @returns {import('./routine.js').WatchedRun}
 */
function withLastLine(run, last) {
  const line =
    last && typeof last === 'object'
      ? /** @type {Record<string, unknown>} */ (last)[run.issue]
      : undefined
  if (!line || typeof line !== 'object') return run
  const { step, round } = /** @type {Record<string, unknown>} */ (line)
  const valid =
    typeof step === 'string' &&
    runSteps(run).includes(step) &&
    Number.isInteger(round) &&
    /** @type {number} */ (round) >= 0
  return valid ? { ...run, last: { step, round: /** @type {number} */ (round) } } : run
}

const PROFILE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const ANSWER_FRESH_MS = 60_000
const ROUTINE_WAIT_MS = 3000

/**
 * Resolves to `value` after `ms`.
 * @template T
 * @param {number} ms
 * @param {T} value
 * @returns {Promise<T>}
 */
function waitFor(ms, value) {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms))
}

/** @param {unknown} profile */
function profileInput(profile) {
  if (typeof profile !== 'string' || !PROFILE.test(profile))
    throw new RunError('That is not one of your bots.')
  return profile
}

/**
 * { profile: [issue refs] }, from the page; profiles as the engine names them.
 * @param {unknown} routines
 * @returns {Record<string, string[]>}
 */
function routinesInput(routines) {
  const valid =
    routines &&
    typeof routines === 'object' &&
    Object.entries(routines).every(
      ([profile, issues]) =>
        PROFILE.test(profile) &&
        Array.isArray(issues) &&
        issues.every((issue) => typeof issue === 'string')
    )
  if (!valid) throw new RunError('Those are not bots’ routines.')
  return /** @type {Record<string, string[]>} */ (routines)
}

/** @param {unknown} repo */
function repoInput(repo) {
  if (typeof repo !== 'string' || !REPO.test(repo)) throw new RunError('That is not a GitHub repo.')
  return repo
}

/** @param {string} path */
function folderOption(path) {
  return { path, label: displayPath(path, homedir()) }
}

/**
 * The repo's checkout on this computer: an existing folder, `~` allowed, cloned from that repo.
 * @param {unknown} input
 * @param {unknown} repo
 */
function checkoutFolder(input, repo) {
  const text = typeof input === 'string' ? input.trim() : ''
  const path = text === '~' || text.startsWith('~/') ? join(homedir(), text.slice(1)) : text
  let isFolder = false
  try {
    isFolder = isAbsolute(path) && statSync(path).isDirectory()
  } catch {
    // A missing path reads as "not a folder", which the error below explains.
  }
  if (!isFolder) throw new RunError(`Choose the folder where ${repo} is cloned on this computer.`)
  if (!isCheckoutOf(path, String(repo)))
    throw new RunError(
      `${displayPath(path, homedir())} is not a checkout of ${repo}. Choose the folder you cloned it into.`
    )
  return path
}

/**
 * A bot's "merged" is only a claim: the run leaves as merged once GitHub shows a merged PR that
 * closes its issue.
 * @param {RunGh} gh
 * @param {string} issue
 * @param {number | null} pr
 */
async function requireMerged(gh, issue, pr) {
  if (pr === null)
    throw new RunError(
      `${issue} was reported merged with no PR to check. If it is merged, remove the task.`
    )
  const pull = await viewPull(gh, { repo: issue.split('#')[0], number: pr })
  if (pull.state !== 'MERGED') throw new RunError(`PR #${pr} is not merged on GitHub.`)
  // Any merged PR of the repo would do otherwise, and the bots choose the number.
  if (!closesIssue(pull, issue))
    throw new RunError(`PR #${pr} does not close ${issue}. If the work is merged, remove the task.`)
}

/**
 * The screenshot a bot named in its status line, as the real file behind any link, and only when
 * that file is an image by its name and by its first bytes: the path comes from a bot's chat, and
 * opening anything else could run it.
 * @param {unknown} path
 */
function shotFile(path) {
  const gone = new Error('That screenshot is not on this computer any more.')
  if (!isShotPath(path)) throw gone
  let real
  try {
    real = realpathSync(path)
  } catch {
    throw gone
  }
  if (!isShotPath(real) || !statSync(real).isFile()) throw gone
  if (!isImageHeader(firstBytes(real, IMAGE_HEADER_BYTES)))
    throw new Error('That file is not a screenshot, so Workflows does not open it.')
  return real
}

const IMAGE_HEADER_BYTES = 12
// A preview on the page, not an archive: a screenshot past this opens in its own app instead.
const SHOT_IMAGE_MAX_BYTES = 8 * 1024 * 1024

/**
 * A screenshot as the page can show it (its page loads no files, only data URLs), once shotFile
 * has checked it is an image on this computer.
 * @param {string} real
 */
function shotImage(real) {
  if (statSync(real).size > SHOT_IMAGE_MAX_BYTES)
    throw new Error('That screenshot is too large to preview; open it instead.')
  return `data:${imageType(firstBytes(real, IMAGE_HEADER_BYTES))};base64,${readFileSync(real).toString('base64')}`
}

/**
 * The image type its first bytes name, as isImageHeader reads them.
 * @param {Uint8Array} bytes
 */
function imageType(bytes) {
  if (bytes[0] === 0x89) return 'image/png'
  if (bytes[0] === 0xff) return 'image/jpeg'
  return String.fromCharCode(...bytes.subarray(0, 4)) === 'GIF8' ? 'image/gif' : 'image/webp'
}

/**
 * PNG, JPEG, GIF or WebP, by the bytes each format starts with.
 * @param {Uint8Array} bytes
 */
export function isImageHeader(bytes) {
  const ascii = (/** @type {number} */ from, /** @type {number} */ to) =>
    String.fromCharCode(...bytes.subarray(from, to))
  return (
    (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') ||
    (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
    ascii(0, 4) === 'GIF8' ||
    (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP')
  )
}

/**
 * @param {string} path
 * @param {number} count
 */
function firstBytes(path, count) {
  const fd = openSync(path, 'r')
  try {
    const bytes = Buffer.alloc(count)
    return bytes.subarray(0, readSync(fd, bytes, 0, count, 0))
  } finally {
    closeSync(fd)
  }
}

/**
 * Opens a file in its default app (`open` on macOS, `xdg-open` on Linux), without waiting for it:
 * some desktops keep xdg-open running until the viewer closes.
 * @param {string} path
 * @returns {Promise<null>}
 */
function openFile(path) {
  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open'
  return new Promise((resolve, reject) => {
    const child = spawn(opener, [path], { detached: true, stdio: 'ignore' })
    child.once('error', () => reject(new Error(`Talyx could not open the screenshot (${opener}).`)))
    child.once('spawn', () => {
      child.unref()
      resolve(null)
    })
  })
}

/**
 * Runs the first t3 that exists, the way gh is run.
 * @param {string[]} candidates
 * @param {string[]} args
 * @returns {Promise<string>}
 */
async function runT3(candidates, args) {
  for (const command of candidates) {
    try {
      return await execGh(command, args)
    } catch (error) {
      if (/** @type {{ code?: unknown }} */ (error)?.code !== 'ENOENT') throw error
    }
  }
  throw new Error('T3 Code is not installed, so Workflows cannot read the run’s thread.')
}

/**
 * gh (or t3) without a shell, so nothing in an argument is ever interpreted.
 * @param {string} command
 * @param {string[]} args
 * @returns {Promise<string>}
 */
function execGh(command, args) {
  return new Promise((resolve, reject) => {
    const options = { timeout: GH_TIMEOUT_MS, maxBuffer: GH_MAX_OUTPUT_BYTES }
    execFile(command, args, options, (error, stdout, stderr) =>
      error ? reject(Object.assign(error, { stderr })) : resolve(stdout)
    )
  })
}
