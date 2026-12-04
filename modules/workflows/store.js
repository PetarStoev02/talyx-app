// @ts-check
// Workflows, repo links and runs, kept as one JSON file in the module's own data folder.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isLook } from './looks.js'
import { freeLetter } from './status.js'

/** @typedef {import('./workflow.js').Workflow} Workflow */
/** @typedef {import('./runs.js').Run} Run */
/** @typedef {import('./runs.js').FinishedRun} FinishedRun */

/**
 * Where a repo is cloned on this computer and the workflow it last started in, so the next Start
 * offers both.
 * @typedef {{ repo: string, workflowId: string, folder: string }} RepoLink
 */

/**
 * Everything Workflows keeps: workflows.json as readStore returns it.
 * @typedef {object} Store
 * @property {Workflow[]} workflows
 * @property {RepoLink[]} repos
 * @property {Run[]} runs
 * @property {FinishedRun[]} finished
 */

/**
 * A field's check: false or a path where the value is wrong, true or null where it is right.
 * @typedef {(value: unknown, at: string) => boolean | string | null} Check
 */
/** @typedef {Record<string, Check>} Shape */

const FILE = 'workflows.json'
/** @type {Store} */
const EMPTY = { workflows: [], repos: [], runs: [], finished: [] }

export class StoreError extends Error {
  name = 'StoreError'
}

/**
 * @param {string} dataDir
 * @returns {Store}
 */
export function readStore(dataDir) {
  let text
  try {
    text = readFileSync(join(dataDir, FILE), 'utf8')
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT')
      return structuredClone(EMPTY)
    throw error
  }
  // Never overwrite a file we cannot read: it may hold the user's only copy of their workflows.
  const damaged = (/** @type {string} */ where) =>
    new StoreError(`${join(dataDir, FILE)} is damaged (${where}), so Workflows left it untouched.`)
  /** @type {unknown} */
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw damaged('not JSON')
  }
  if (!isObject(parsed)) throw damaged('not an object')
  const store = /** @type {Store} */ ({ ...structuredClone(EMPTY), ...parsed })
  const problem = objectProblem(store, STORE, '')
  if (problem) throw damaged(problem)
  return { ...store, runs: withLetters(store.runs.map(unqueued)) }
}

/**
 * Before tasks ran side by side, a Start on a busy workflow queued the run. Such a run now runs
 * like any other, and its brief was never sent (a queued run got it only when its turn came).
 * @param {Run} run
 * @returns {Run}
 */
function unqueued(run) {
  return run.state === 'queued' ? { ...run, state: 'running', sentAt: null } : run
}

/**
 * Runs from before letters get the lowest letter free in their workflow, in the order they came.
 * @param {Run[]} runs
 * @returns {Run[]}
 */
function withLetters(runs) {
  const lettered = runs.filter((run) => run.letter)
  for (const run of runs.filter((candidate) => !candidate.letter))
    lettered.push({ ...run, letter: freeLetter(lettered, run.workflowId) })
  const byIssue = new Map(lettered.map((run) => [run.issue, run]))
  return runs.map((run) => /** @type {Run} */ (byIssue.get(run.issue)))
}

const STRING = (/** @type {unknown} */ value) => typeof value === 'string'
const STRING_OR_NULL = (/** @type {unknown} */ value) => value === null || typeof value === 'string'
const NUMBER = (/** @type {unknown} */ value) => typeof value === 'number'
const NUMBER_OR_NULL = (/** @type {unknown} */ value) => value === null || typeof value === 'number'
/** @type {(value: unknown) => value is string[]} */
const STRINGS = (value) => Array.isArray(value) && value.every(STRING)
const POINT = (/** @type {unknown} */ value) =>
  isObject(value) && NUMBER(value.x) && NUMBER(value.y)

/** @type {Shape} */
const EDGE = { from: STRING, to: STRING, when: STRING }
/** @type {Shape} */
const BLOCK = {
  id: STRING,
  kind: STRING,
  botId: STRING_OR_NULL,
  instruction: STRING,
  maxRounds: NUMBER_OR_NULL,
  passWhen: STRINGS,
  position: POINT
}
/** @type {Shape} */
const WORKFLOW = {
  id: STRING,
  name: STRING,
  version: NUMBER,
  merge: STRING,
  blocks: (value, at) => listProblem(value, BLOCK, at),
  edges: (value, at) => listProblem(value, EDGE, at),
  // Workflows from before looks have none; the page picks one from the id.
  look: (value) => value === undefined || value === null || isLook(value)
}
/** @type {Shape} */
const REPO_LINK = { repo: STRING, workflowId: STRING, folder: STRING }
/** @param {(value: unknown) => boolean} check */
const OPTIONAL = (check) => (/** @type {unknown} */ value) => value === undefined || check(value)
const NULL = (/** @type {unknown} */ value) => value === null
const WEB_LINKS = (/** @type {unknown} */ value) =>
  STRINGS(value) && value.every((link) => /^https?:\/\/\S+$/.test(link))
// What every run has; then a run from an issue (no `source`) or a typed task adds its own fields.
/** @type {Shape} */
const RUN = {
  issue: STRING,
  title: STRING,
  workflowId: STRING,
  workflow: (value, at) => objectProblem(value, WORKFLOW, at),
  state: STRING,
  startedAt: STRING,
  sentAt: STRING_OR_NULL,
  // Only on a run whose brief the page began to send; runs from before it have none.
  sendingAt: OPTIONAL(STRING),
  // Only on a run you asked to stop; runs from before Stop have none.
  stopRequestedAt: OPTIONAL(STRING),
  // Runs from before letters have none; reading the store gives them one.
  letter: OPTIONAL(STRING),
  // Set when the brief is sent, then by each hand-off (runs.js markHanded); older runs have none.
  handedOn: OPTIONAL((value) => Number.isInteger(value) && /** @type {number} */ (value) >= 0)
}
/** @type {Shape} */
const ISSUE_RUN = { source: (value) => value === undefined, url: STRING, folder: STRING }
/** @type {Shape} */
const TASK_RUN = { source: STRING, text: STRING, links: WEB_LINKS, url: NULL, folder: NULL }

/**
 * @param {unknown} run
 * @param {string} at
 */
function runProblem(run, at) {
  return (
    objectProblem(run, RUN, at) ??
    // Read only once RUN found an object here.
    objectProblem(
      run,
      /** @type {{ source?: unknown }} */ (run).source === 'task' ? TASK_RUN : ISSUE_RUN,
      at
    )
  )
}

// A done task's result, or a merged issue (result null) with its PR; entries from before merged
// issues were kept have no url or pr.
/** @type {Shape} */
const FINISHED = {
  issue: STRING,
  title: STRING,
  workflowId: STRING,
  result: STRING_OR_NULL,
  url: OPTIONAL(STRING_OR_NULL),
  pr: OPTIONAL(NUMBER_OR_NULL),
  at: STRING,
  // When you left it after looking (seen.js); null until then, and none on entries from before
  // it was kept.
  seenAt: OPTIONAL(STRING_OR_NULL)
}
/** @type {Shape} */
const STORE = {
  workflows: (value, at) => listProblem(value, WORKFLOW, at),
  repos: (value, at) => listProblem(value, REPO_LINK, at),
  runs: (value, at) => listProblem(value, runProblem, at),
  finished: (value, at) => listProblem(value, FINISHED, at)
}

/**
 * Where `value` first differs from `shape`, the shape the module reads without checking, as a path
 * such as `runs[2].workflow.blocks[0].passWhen`; null when it matches. A field check returns a
 * boolean, or for nested values a path or null.
 * @param {unknown} value
 * @param {Shape} shape
 * @param {string} at
 * @returns {string | null}
 */
function objectProblem(value, shape, at) {
  if (!isObject(value)) return at
  for (const [key, check] of Object.entries(shape)) {
    const path = at ? `${at}.${key}` : key
    const result = check(value[key], path)
    if (result === false) return path
    if (typeof result === 'string') return result
  }
  return null
}

/**
 * @param {unknown} value
 * @param {Shape | ((item: unknown, at: string) => string | null)} shape
 * @param {string} at
 * @returns {string | null}
 */
function listProblem(value, shape, at) {
  if (!Array.isArray(value)) return at
  for (const [index, item] of value.entries()) {
    const path = `${at}[${index}]`
    const problem =
      typeof shape === 'function' ? shape(item, path) : objectProblem(item, shape, path)
    if (problem) return problem
  }
  return null
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Written to a temp file first, so a crash never leaves half a file. Reads the file first and
 * refuses when it is damaged, so no caller can write over the user's only copy.
 * @param {string} dataDir
 * @param {Store} store
 */
export function writeStore(dataDir, store) {
  readStore(dataDir)
  mkdirSync(dataDir, { recursive: true })
  const path = join(dataDir, FILE)
  writeFileSync(`${path}.tmp`, `${JSON.stringify(store, null, 2)}\n`)
  renameSync(`${path}.tmp`, path)
}
