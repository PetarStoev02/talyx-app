// @ts-check
// Build with Talyx's state, shared by the editor and the sidebar (which shows Building, Testing or
// Tested under the workflow): the conversation, the test runs and the blocks Talyx edited. Like
// page-state.js, one module-level state changed only through its setters. It lives only while the
// page is open: a test run is never stored, so it never shows as a task.
import { useSyncExternalStore } from 'react'
import { counted } from './status.js'

/** @typedef {import('./builder.js').Change} Change */
/** @typedef {import('./builder.js').Sample} Sample */
/** @typedef {import('./test-run.js').TestRun} TestRun */
/** @typedef {import('./workflow.js').WorkflowDraft} WorkflowDraft */
/** @typedef {import('./workflow.js').Block} Block */

/**
 * One entry in the builder's conversation, before it has its id.
 * @typedef {{ kind: 'you', text: string }
 *   | { kind: 'talyx', text: string, streaming: boolean }
 *   | { kind: 'note', tone: 'progress' | 'good' | 'bad', text: string, aside: string }
 *   | { kind: 'run', n: number }
 *   | { kind: 'diff', changes: Change[], n: number }
 *   | { kind: 'results', n: number }
 *   | { kind: 'live', answered: boolean }
 *   | { kind: 'retry' }
 *   | { kind: 'pending', opened: boolean }} NewMessage
 */
/** @typedef {NewMessage & { id: number }} BuilderMessage */

/** @typedef {'report' | 'diff'} ResultKind */

/**
 * @typedef {object} BuilderState
 * @property {string | null} key The workflow it works on: its id, or NEW_KEY.
 * @property {'idle' | 'building' | 'testing' | 'fixing' | 'tested' | 'failed' | 'stopped'} status
 * @property {BuilderMessage[]} messages
 * @property {WorkflowDraft | null} preview What Talyx's answer drew so far, while it streams.
 * @property {number | null} planned How many blocks Talyx's plan says it will add.
 * @property {TestRun[]} runs This request's test runs, the first first.
 * @property {number} attempts Test runs started for this request.
 * @property {Record<string, string>} edited Blocks Talyx edited: each as it was before (JSON).
 * @property {Sample | null} sample
 * @property {{ kind: ResultKind, n: number } | null} result The side panel's result, if open.
 * @property {WorkflowDraft | null} pending A change Talyx made from the Tasks screen, for the
 *   editor to take up and test.
 * @property {boolean} testNext The editor tests its draft as soon as it opens.
 */

export const NEW_KEY = '#new'

export const CHANGED_SINCE_TEST = 'Changed since the test. Test again first.'

const BUSY = ['building', 'testing', 'fixing']

/** @type {BuilderState} */
const BLANK = {
  key: null,
  status: 'idle',
  messages: [],
  preview: null,
  planned: null,
  runs: [],
  attempts: 0,
  edited: {},
  sample: null,
  result: null,
  pending: null,
  testNext: false
}

let state = BLANK
let nextId = 1
/** @type {Set<() => void>} */
const listeners = new Set()

/** @param {Partial<BuilderState>} patch */
export function setBuilder(patch) {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
}

/** @returns {BuilderState} */
export function builderNow() {
  return state
}

/** @param {() => void} listener */
function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** @returns {BuilderState} */
export function useBuilderState() {
  return useSyncExternalStore(subscribe, () => state)
}

/**
 * A fresh builder for the workflow the editor opened, unless it already holds that one's.
 * @param {string} key
 */
export function openBuilder(key) {
  if (state.key !== key) setBuilder({ ...BLANK, key })
}

/**
 * Adds an entry to the conversation; its id, to change it later.
 * @param {NewMessage} message
 */
export function say(message) {
  const id = nextId++
  setBuilder({
    messages: [...state.messages, /** @type {BuilderMessage} */ ({ ...message, id })]
  })
  return id
}

/**
 * @param {number} id
 * @param {Partial<BuilderMessage>} patch
 */
export function changeMessage(id, patch) {
  setBuilder({
    messages: state.messages.map((message) =>
      message.id === id ? /** @type {BuilderMessage} */ ({ ...message, ...patch }) : message
    )
  })
}

/** @param {TestRun} run */
export function setRun(run) {
  const others = state.runs.filter((one) => one.n !== run.n)
  setBuilder({ runs: [...others, run].sort((a, b) => a.n - b.n) })
}

/**
 * Remembers the blocks Talyx is about to edit as they are, so each shows "Edited by Talyx" until
 * it is saved or back to what it was (Undo).
 * @param {Block[]} before
 * @param {string[]} ids
 */
export function noteEdited(before, ids) {
  const edited = { ...state.edited }
  for (const id of ids) {
    const block = before.find((one) => one.id === id)
    if (!(id in edited)) edited[id] = block ? JSON.stringify(block) : ''
  }
  setBuilder({ edited })
}

/**
 * The blocks of the draft Talyx edited that are still not as they were.
 * @param {BuilderState} builder
 * @param {WorkflowDraft} draft
 * @returns {Set<string>}
 */
export function editedNow(builder, draft) {
  return new Set(
    draft.blocks
      .filter((block) => block.id in builder.edited)
      .filter((block) => JSON.stringify(block) !== builder.edited[block.id])
      .map((block) => block.id)
  )
}

/**
 * After a save: no block is "Edited by Talyx" any more, and a new workflow's builder now belongs
 * to the saved workflow, so its sidebar row says Tested and its editor keeps the conversation.
 * @param {string} key The builder's key before the save.
 * @param {string} savedId
 */
export function savedBuilder(key, savedId) {
  if (state.key === key) setBuilder({ key: savedId, edited: {} })
}

/**
 * What the sidebar says under the workflow the builder works on, or null. A fix is part of the
 * test, so it says Testing.
 * @param {BuilderState} builder
 * @param {string | null} key
 */
export function builderLabel(builder, key) {
  if (key === null || builder.key !== key) return null
  if (builder.status === 'building') return 'Building'
  if (builder.status === 'testing' || builder.status === 'fixing') return 'Testing'
  if (builder.status === 'tested') return 'Tested'
  return null
}

/** @param {BuilderState} builder */
export function isBusy(builder) {
  return BUSY.includes(builder.status)
}

/**
 * Talyx's edits that test run `n` tested.
 * @param {BuilderMessage[]} messages
 * @param {number} n
 * @returns {Change[]}
 */
export function editsOf(messages, n) {
  return messages.flatMap((message) =>
    message.kind === 'diff' && message.n === n ? message.changes : []
  )
}

/**
 * While Talyx's plan streams onto the canvas: the blocks drawn so far, and how many it planned.
 * @param {BuilderState} builder
 * @returns {{ made: number, planned: number | null } | null}
 */
export function buildProgress(builder) {
  if (builder.status !== 'building' || !builder.preview) return null
  return { made: builder.preview.blocks.length, planned: builder.planned }
}

/**
 * Whether the draft is the one the last test run passed on: a live run runs only a tested draft. A
 * new workflow tested before a save gave it its id is still that draft.
 * @param {BuilderState} builder
 * @param {WorkflowDraft} draft
 */
export function isTested(builder, draft) {
  const last = builder.runs.at(-1)
  if (last?.state !== 'passed') return false
  return [draft, { ...draft, id: null }].some((one) => last.tested === JSON.stringify(one))
}

/**
 * After a fix passed on a later attempt, what Talyx fixed: "Fixed Code Reviewer’s instruction".
 * @param {BuilderState} builder
 * @param {number} n The run that passed.
 * @returns {string | null}
 */
export function fixedText(builder, n) {
  const edits = editsOf(builder.messages, n)
  if (builder.attempts < 2 || edits.length === 0) return null
  const [first] = edits
  return edits.length === 1 && first
    ? `Fixed ${first.block}’s ${first.field.toLowerCase()}`
    : `Fixed ${counted(edits.length, 'change')}`
}

/**
 * What a screen reader hears from the conversation: only finished events (the plan built, a step
 * that failed, a test passed, a stop or a problem), never the streamed words or the ticking time.
 * @param {BuilderState} builder
 */
export function announcement(builder) {
  for (const message of [...builder.messages].reverse()) {
    if (message.kind === 'note' && message.tone !== 'progress')
      return [message.text, message.aside].filter(Boolean).join('. ')
    if (message.kind === 'results') return `Test passed on test run ${message.n}.`
  }
  return ''
}
