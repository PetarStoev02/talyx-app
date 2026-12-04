// @ts-check
// The status routine: a job in the engine's cron on the bot watching runs, every 5 minutes, that
// checks each of its runs and answers with one status line per run. Its output goes to no chat
// (a chat would get it as a message to the bot, not as the bot's reply); the page reads the newest
// run's answer here instead. A routine run starts without the bot's chat, so its instruction names
// the runs and the step each was last read at. It is paused when the bot has no runs left, so it
// never spends anything while idle.
// ponytail: a routine outlives the page and the module; it watches the runs it was last given until
// the page syncs again. Removing the module leaves it for you to pause in the bot's routines.
import { isTask, runSteps, runTag, statusTemplate } from './status.js'
import { SHOTS_LINE } from './runs.js'

/** @typedef {import('talyx-module-host').ModuleContext['engine']} Engine */
/** @typedef {import('./runs.js').Run} Run */
/** @typedef {import('./runs.js').TaskRun} TaskRun */

/**
 * A job in the engine's cron, as its jobs list answers; the module reads only these fields.
 * @typedef {object} CronJob
 * @property {string} id
 * @property {string} name
 * @property {string} [prompt]
 * @property {{ minutes?: number }} [schedule]
 * @property {string} [deliver]
 * @property {boolean} [enabled]
 * @property {string} [state]
 */

/**
 * A run the routine watches, with the step and round of its last status line when the page has
 * one: the check starts from there instead of guessing from the thread alone.
 * @typedef {Run & { last?: LastLine }} WatchedRun
 * @typedef {{ step: string, round: number }} LastLine
 */

/**
 * One time a job ran, newest first; times in seconds.
 * @typedef {{ id?: string, end_reason?: string, ended_at?: number | null, started_at?: number | null }} CronRun
 */

/** @typedef {{ role?: string, content?: unknown, tool_calls?: unknown[] }} SessionMessage */

/**
 * The newest check's answer: its text, with the status lines, and when it ended, in ms.
 * @typedef {{ text: string, at: number }} RoutineAnswer
 */

export const ROUTINE_NAME = 'Workflows status'
const SCHEDULE = 'every 5m'
const EVERY_MINUTES = 5
// The engine's delivery token for "keep the output in the engine".
const LOCAL = 'local'
const JOBS = '/api/cron/jobs'
const RUNS_READ = 5
const MESSAGES_READ = 20

/**
 * Makes the bot's routine watch exactly `runs`: created, updated, resumed or paused as needed,
 * with its schedule and delivery put back if they were changed. Extra routines of the same name
 * (two pages that synced at once before main ran syncs one at a time) are paused.
 * @param {Engine} engine
 * @param {string} profile
 * @param {WatchedRun[]} runs
 */
export async function syncStatusRoutine(engine, profile, runs) {
  const [job, ...extras] = await routines(engine, profile)
  for (const extra of extras.filter(isActive)) await jobAction(engine, profile, extra, '/pause')
  if (runs.length === 0) {
    if (job && isActive(job)) await jobAction(engine, profile, job, '/pause')
    return
  }
  const prompt = routinePrompt(runs)
  if (!job) {
    await engine.http({
      path: jobsPath(profile),
      method: 'POST',
      profile,
      body: { name: ROUTINE_NAME, schedule: SCHEDULE, prompt, deliver: LOCAL }
    })
    return
  }
  const updates = {
    ...(job.prompt === prompt ? {} : { prompt }),
    ...(job.schedule?.minutes === EVERY_MINUTES ? {} : { schedule: SCHEDULE }),
    ...(job.deliver === LOCAL ? {} : { deliver: LOCAL })
  }
  if (Object.keys(updates).length > 0)
    await engine.http({
      path: jobsPath(profile, `/${encodeURIComponent(job.id)}`),
      method: 'PUT',
      profile,
      body: { updates }
    })
  if (!isActive(job)) await jobAction(engine, profile, job, '/resume')
}

// How the engine ends a check that ran to its final answer.
const RUN_COMPLETE = 'cron_complete'

/**
 * The newest completed check's answer: its text (with the status lines) and when the check ended,
 * in ms; null before the first. A check still going, cut off or ending on a tool call has none.
 * @param {Engine} engine
 * @param {string} profile
 * @returns {Promise<RoutineAnswer | null>}
 */
export async function latestRoutineAnswer(engine, profile) {
  const [job] = await routines(engine, profile)
  if (!job) return null
  const { runs } = /** @type {{ runs?: CronRun[] }} */ (
    await engine.http({
      path: jobsPath(profile, `/${encodeURIComponent(job.id)}/runs`, { limit: String(RUNS_READ) }),
      profile
    })
  )
  // Newest first; output-doc rows (ids with ':') have no session to read.
  const run = (runs ?? []).find(
    (row) => row.end_reason === RUN_COMPLETE && row.id && !row.id.includes(':')
  )
  if (!run) return null
  const { messages } = /** @type {{ messages?: SessionMessage[] }} */ (
    await engine.http({
      // The row found above has an id.
      path: `/api/sessions/${encodeURIComponent(/** @type {string} */ (run.id))}/messages?${new URLSearchParams(
        {
          profile,
          order: 'latest',
          limit: String(MESSAGES_READ),
          inline_images: 'false'
        }
      )}`,
      profile
    })
  )
  // The final answer is the session's last message: a plain reply, not a tool call.
  const last = (messages ?? []).at(-1)
  const final =
    last?.role === 'assistant' &&
    typeof last.content === 'string' &&
    last.content.trim() !== '' &&
    !((last.tool_calls?.length ?? 0) > 0)
  if (!final) return null
  // `final` holds only for a string content.
  return {
    text: /** @type {string} */ (last.content),
    at: (run.ended_at ?? run.started_at ?? 0) * 1000
  }
}

/**
 * The bot's routines with our name, in the engine's order, so syncs keep the same first one.
 * @param {Engine} engine
 * @param {string} profile
 * @returns {Promise<CronJob[]>}
 */
async function routines(engine, profile) {
  const jobs = await engine.http({ path: jobsPath(profile), profile })
  // Anything but a list would read as "no routine" and create one on every sync.
  if (!Array.isArray(jobs)) throw new Error('The engine answered the routines list unexpectedly.')
  return /** @type {CronJob[]} */ (jobs).filter((job) => job.name === ROUTINE_NAME)
}

/** @param {CronJob} job */
function isActive(job) {
  return job.enabled !== false && job.state !== 'paused'
}

/**
 * @param {Engine} engine
 * @param {string} profile
 * @param {CronJob} job
 * @param {string} action
 */
function jobAction(engine, profile, job, action) {
  return engine.http({
    path: jobsPath(profile, `/${encodeURIComponent(job.id)}${action}`),
    method: 'POST',
    profile
  })
}

/**
 * @param {string} profile
 * @param {string} [suffix]
 * @param {Record<string, string>} [query]
 */
function jobsPath(profile, suffix = '', query = {}) {
  return `${JOBS}${suffix}?${new URLSearchParams({ profile, ...query })}`
}

/**
 * What the routine does each time: one status line per run it names, and nothing else.
 * @param {WatchedRun[]} runs
 */
function routinePrompt(runs) {
  const each = runs.map((run) =>
    [
      // No issue title: it is text anyone can write, and this check runs with nobody watching.
      `- [run ${runTag(run)}] ${isTask(run) ? `${run.issue}: ${run.title}` : run.issue}`,
      ...(isTask(run)
        ? [`  Task: ${/** @type {TaskRun} */ (run).text.split('\n')[0]}`]
        : [`  Issue: ${run.url}`, `  Repo folder: ${run.folder}`]),
      `  Status line: ${statusTemplate(run)}`,
      `  Steps: ${runSteps(run).join(', ')}`,
      ...(run.last ? [`  Last line read: step=${run.last.step} round=${run.last.round}`] : [])
    ].join('\n')
  )
  return [
    'Workflows status check. For each run below, look at where it is now: its T3 Code thread, its PR and its last /merge-check, or for a task, the work done on it so far.',
    'Answer with exactly one status line per run, in the form given for it, each on its own line, and nothing else.',
    // The last line may be this routine's own earlier answer, so it is a place to start, not a
    // floor.
    'A run with a last line read: start there, and check whether it still holds before you answer.',
    'Leave out what you don\'t know yet. If a run\'s thread has been silent for 30 minutes while it still has work to do, use step=needs-you with reason="…". A run whose PR passed its last /merge-check (verdict=YES/YES on the PR\'s head) is step=ready however long its thread is quiet: it waits for a merge, not for help. A task that is finished: step=done result="…".',
    SHOTS_LINE,
    '',
    'Runs:',
    ...each
  ].join('\n')
}
