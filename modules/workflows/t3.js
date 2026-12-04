// @ts-check
// A run's T3 Code thread, read with the t3 CLI: the thread does the work and posts its status
// lines as it goes, so reading them needs no model and shows a step as soon as the thread posts it.

/** @typedef {(args: string[]) => Promise<string>} RunT3 */
/**
 * @typedef {{ threadId: string, link?: string, createdAt?: string, status?: string,
 *   pullRequests?: { number?: unknown }[] }} T3Thread
 */
/** @typedef {{ role?: string, text?: string }} T3Message */

// Enough to reach the first message of a long thread: the one that names the run.
const MESSAGES_READ = '500'
// Threads started since the run, newest first; a run starts one, so a few are plenty.
const THREADS_READ = 10
// A status line inside a reply, up to a backtick (a line quoted as code) or the line's end.
const LINE = /\[run [^\]\s]+\][^`\n]*/g

/**
 * The thread a bot started for the run: among the threads of the run's folder started since the
 * run, the one whose first message names the run's tag. Null before the bot starts it. `others`
 * holds the threads already found to be another run's; each one this call rules out joins it.
 * @param {RunT3} runT3
 * @param {{ folder: string, tag: string, since: number, others?: Set<string> }} run
 * @returns {Promise<string | null>}
 */
export async function findThread(runT3, { folder, tag, since, others = new Set() }) {
  /** @type {T3Thread[]} */
  const threads = JSON.parse(await runT3(['thread', 'list', '--project', folder, '--json']))
  const recent = threads
    .filter((thread) => Date.parse(thread.createdAt ?? '') >= since && !others.has(thread.threadId))
    .sort((a, b) => Date.parse(b.createdAt ?? '') - Date.parse(a.createdAt ?? ''))
    .slice(0, THREADS_READ)
  for (const thread of recent) {
    const [first] = (await show(runT3, thread.threadId)).messages
    if (first?.role === 'user' && (first.text ?? '').includes(tag)) return thread.threadId
    // A thread with no first message yet may still turn out to be this run's.
    if (first) others.add(thread.threadId)
  }
  return null
}

/**
 * The run's status lines in the thread's replies, oldest first, the thread's link, the PRs T3 Code
 * saw it open, and whether it is still at work. The thread's own brief is never read as a report:
 * only its replies are.
 * @param {RunT3} runT3
 * @param {string} threadId
 * @param {string} tag
 * @returns {Promise<{ lines: string[], link: string | null, pulls: number[], working: boolean }>}
 */
export async function threadLines(runT3, threadId, tag) {
  const { thread, messages } = await show(runT3, threadId)
  const lines = messages
    .filter((message) => message.role === 'assistant')
    .flatMap((message) => (message.text ?? '').match(LINE) ?? [])
    .map((line) => line.trim())
    .filter((line) => line.startsWith(`[run ${tag}]`))
  const pulls = (thread?.pullRequests ?? [])
    .map((pull) => pull.number)
    .filter((number) => Number.isInteger(number))
  return {
    lines,
    link: thread?.link ?? null,
    pulls: /** @type {number[]} */ (pulls),
    working: thread?.status !== undefined && !DONE.includes(thread.status)
  }
}

// A thread in one of these has stopped; a message would start it again.
const DONE = ['completed', 'failed', 'cancelled', 'interrupted']

/**
 * Sends the thread a message; a busy thread gets it as its next turn, nothing is interrupted.
 * @param {RunT3} runT3
 * @param {string} threadId
 * @param {string} text
 */
export async function tellThread(runT3, threadId, text) {
  await runT3(['thread', 'send', threadId, text])
}

/**
 * @param {RunT3} runT3
 * @param {string} threadId
 * @returns {Promise<{ thread: T3Thread | null, messages: T3Message[] }>}
 */
async function show(runT3, threadId) {
  const read = JSON.parse(
    await runT3(['thread', 'show', threadId, '--messages', MESSAGES_READ, '--json'])
  )
  return {
    thread: read?.thread ?? null,
    messages: Array.isArray(read?.messages) ? read.messages : []
  }
}

/**
 * Where t3 usually lives: on PATH, or where T3 Code installs it. An app opened from the Dock gets
 * a short PATH, so the bare name alone often misses it.
 * @param {string} home
 */
export function t3Candidates(home) {
  return ['t3', `${home}/.t3/bin/t3`]
}
