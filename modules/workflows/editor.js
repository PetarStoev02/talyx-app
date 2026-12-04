// @ts-check
// Editing a workflow: a draft the page changes block by block, then saves as a new version. Runs
// keep the workflow they started with (runs.js copies it), so a save never changes a run.
import {
  BLOCK_KINDS,
  ICONS,
  KIND_LABELS,
  MERGE_MODES,
  isStart,
  pipeline,
  workflowProblems
} from './workflow.js'
import { isLook } from './looks.js'

/** @typedef {import('./workflow.js').Block} Block */
/** @typedef {import('./workflow.js').Point} Point */
/** @typedef {import('./workflow.js').Workflow} Workflow */
/** @typedef {import('./workflow.js').WorkflowDraft} WorkflowDraft */
/** @typedef {import('./workflow.js').WorkflowLook} WorkflowLook */
/** @typedef {import('./store.js').Store} Store */

/**
 * A draft after a block was added, and the new block's id.
 * @typedef {{ draft: WorkflowDraft, id: string }} AddedBlock
 */

/**
 * The editor's draft with the drafts Undo and Redo go back and forth through; `tag` names the
 * change in progress (one drag, typing in one field), so its steps undo as one.
 * @typedef {object} DraftHistory
 * @property {WorkflowDraft[]} past
 * @property {WorkflowDraft} present
 * @property {WorkflowDraft[]} future
 * @property {string | null} tag
 */

/**
 * A draft from the page, before it is checked.
 * @typedef {{ [field: string]: unknown } | null | undefined} UncheckedDraft
 */

/**
 * A block or line from the page, before it is checked.
 * @typedef {{ [field: string]: unknown, position?: { x?: unknown, y?: unknown } } | null | undefined} UncheckedItem
 */

export class WorkflowError extends Error {
  name = 'WorkflowError'
}

export const PASS_RULES = ['both-yes', 'ci-green', 'evidence', 'no-open-comments']
export const DEFAULT_ROUNDS = 3
// Block ids name steps in status lines (step=<id>), so they follow that line's format.
const BLOCK_ID = /^[a-z0-9][a-z0-9-]{0,40}$/
const MAX_TEXT = 2000
export const MAX_ROUNDS = 20
const MAX_PHASE = 40

// The canvas, in px: a block's size, the grid it snaps to, and the step between two blocks in a column.
export const BLOCK_W = 208
export const BLOCK_H = 76
export const GRID = 8
export const BLOCK_STEP = 112
export const MARGIN = GRID * 5
// Room for a NO curve and its label between the pipeline and the column of loose blocks.
const LOOSE_GAP = GRID * 24
// How many changes Undo goes back.
const HISTORY_LIMIT = 100

/**
 * A new workflow: an empty canvas, no templates.
 * @param {WorkflowLook | null} [look]
 * @returns {WorkflowDraft}
 */
export function blankWorkflow(look = null) {
  return {
    id: null,
    name: '',
    icon: 'flow',
    look,
    version: 0,
    merge: 'you-decide',
    blocks: [],
    edges: []
  }
}

/**
 * The workflow without what the board adds for drawing (its problems).
 * @param {WorkflowDraft & { problems?: string[] }} workflow
 * @returns {WorkflowDraft}
 */
export function draftOf(workflow) {
  const { problems: _problems, ...draft } = workflow
  return structuredClone(draft)
}

/**
 * Adds a block of that kind where it was dropped; resolves to the draft and the new block's id.
 * @param {WorkflowDraft} draft
 * @param {string} kind
 * @param {Point} position
 * @returns {AddedBlock}
 */
export function addBlock(draft, kind, position) {
  if (!BLOCK_KINDS.includes(kind)) throw new WorkflowError(`There is no “${kind}” block.`)
  const id = freeId(draft, kind)
  /** @type {Block} */
  const block = {
    id,
    kind,
    title: KIND_LABELS[kind],
    botId: null,
    instruction: '',
    maxRounds: null,
    passWhen: [],
    position: { x: Math.round(position.x), y: Math.round(position.y) }
  }
  return { draft: { ...draft, blocks: [...draft.blocks, block] }, id }
}

/**
 * Adds a block at `position` and joins it after the last block a run meets, so a clicked block is
 * part of the workflow at once. Left loose when that block cannot go on (Merge PR ends a run, or it
 * already points somewhere) or the new block is a start.
 * @param {WorkflowDraft} draft
 * @param {string} kind
 * @param {Point} position
 * @returns {AddedBlock}
 */
export function appendBlock(draft, kind, position) {
  const last = pipeline(draft).at(-1)
  const added = addBlock(draft, kind, position)
  const joins =
    last &&
    last.kind !== 'merge' &&
    !isStart({ kind }) &&
    !draft.edges.some((edge) => edge.from === last.id && edge.when === 'next')
  return joins ? { draft: connect(added.draft, last.id, added.id), id: added.id } : added
}

/**
 * Takes the block off the canvas with every line into or out of it.
 * @param {WorkflowDraft} draft
 * @param {string} id
 * @returns {WorkflowDraft}
 */
export function removeBlock(draft, id) {
  return {
    ...draft,
    blocks: draft.blocks.filter((block) => block.id !== id),
    edges: draft.edges.filter((edge) => edge.from !== id && edge.to !== id)
  }
}

/**
 * Where the run goes after `from`; `to` null takes the line away. A block has one next.
 * @param {WorkflowDraft} draft
 * @param {string} from
 * @param {string | null} to
 * @returns {WorkflowDraft}
 */
export function connect(draft, from, to) {
  const edges = draft.edges.filter((edge) => !(edge.from === from && edge.when === 'next'))
  return { ...draft, edges: to ? [...edges, { from, to, when: 'next' }] : edges }
}

/**
 * Where a NO from `from` sends the run, at most `maxRounds` times; `to` null takes it away.
 * @param {WorkflowDraft} draft
 * @param {string} from
 * @param {string | null} to
 * @param {number} [maxRounds]
 * @returns {WorkflowDraft}
 */
export function branchOnNo(draft, from, to, maxRounds = DEFAULT_ROUNDS) {
  const edges = draft.edges.filter((edge) => !(edge.from === from && edge.when === 'no'))
  return {
    ...updateBlock(draft, from, { maxRounds: to ? maxRounds : null }),
    edges: to ? [...edges, { from, to, when: 'no' }] : edges
  }
}

/**
 * Adds a block on the line from `from` to `to`, so a run meets it in between. It takes the place of
 * `to`, which moves down a step with every block below it.
 * @param {WorkflowDraft} draft
 * @param {string} from
 * @param {string} to
 * @param {string} kind
 * @returns {AddedBlock}
 */
export function insertBetween(draft, from, to, kind) {
  const line = draft.edges.find(
    (edge) => edge.from === from && edge.to === to && edge.when === 'next'
  )
  const after = draft.blocks.find((block) => block.id === to)
  if (!line || !after) throw new WorkflowError('That line is no longer there.')
  const below = (/** @type {Block} */ block) => block.position.y >= after.position.y
  const moved = {
    ...draft,
    blocks: draft.blocks.map((block) =>
      below(block)
        ? { ...block, position: { ...block.position, y: block.position.y + BLOCK_STEP } }
        : block
    )
  }
  const added = addBlock(moved, kind, after.position)
  return { draft: connect(connect(added.draft, from, added.id), added.id, to), id: added.id }
}

/**
 * Lines the blocks up in the order a run meets them, one step apart; blocks not on the pipeline yet
 * go in a column beside it, in the order they were on the canvas.
 * @param {WorkflowDraft} draft
 * @returns {WorkflowDraft}
 */
export function tidyUp(draft) {
  const order = pipeline(draft).map((block) => block.id)
  const loose = draft.blocks
    .filter((block) => !order.includes(block.id))
    .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
    .map((block) => block.id)
  /**
   * @param {number} column
   * @param {number} row
   * @returns {Point}
   */
  const at = (column, row) => ({
    x: MARGIN + column * (BLOCK_W + LOOSE_GAP),
    y: MARGIN + row * BLOCK_STEP
  })
  /** @type {Map<string, Point>} */
  const position = new Map([
    ...order.map((id, row) => /** @type {[string, Point]} */ ([id, at(0, row)])),
    ...loose.map(
      (id, row) => /** @type {[string, Point]} */ ([id, at(order.length > 0 ? 1 : 0, row)])
    )
  ])
  return {
    ...draft,
    // Every block is on the pipeline or loose, so each has a position.
    blocks: draft.blocks.map((block) => ({
      ...block,
      position: /** @type {Point} */ (position.get(block.id))
    }))
  }
}

/**
 * The editor's draft with what Undo and Redo go back and forth through.
 * @param {WorkflowDraft} draft
 * @returns {DraftHistory}
 */
export function historyOf(draft) {
  return { past: [], present: draft, future: [], tag: null }
}

/**
 * Makes `draft` the present. Changes with the same tag in a row (one drag, typing in one field)
 * are one step to undo; a change that changes nothing (Tidy up on a tidy canvas, a drag smaller
 * than a grid step) is no step at all, and keeps Redo. A step that ends where it began (a block
 * dragged back, text typed and deleted) is dropped.
 * @param {DraftHistory} history
 * @param {WorkflowDraft} draft
 * @param {string | null} [tag]
 * @returns {DraftHistory}
 */
export function recordDraft(history, draft, tag = null) {
  if (sameDraft(draft, history.present)) return history
  if (tag !== null && tag === history.tag) {
    // A tag is set only by a step that went onto `past`.
    const before = /** @type {WorkflowDraft} */ (history.past.at(-1))
    return sameDraft(draft, before)
      ? { past: history.past.slice(0, -1), present: before, future: [], tag: null }
      : { ...history, present: draft, future: [] }
  }
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: draft,
    future: [],
    tag
  }
}

/**
 * @param {WorkflowDraft} a
 * @param {WorkflowDraft} b
 */
function sameDraft(a, b) {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

/**
 * @param {DraftHistory} history
 * @returns {DraftHistory}
 */
export function undoDraft(history) {
  if (history.past.length === 0) return history
  return {
    past: history.past.slice(0, -1),
    present: /** @type {WorkflowDraft} */ (history.past.at(-1)),
    future: [history.present, ...history.future],
    tag: null
  }
}

/**
 * @param {DraftHistory} history
 * @returns {DraftHistory}
 */
export function redoDraft(history) {
  if (history.future.length === 0) return history
  return {
    past: [...history.past, history.present],
    present: history.future[0],
    future: history.future.slice(1),
    tag: null
  }
}

/**
 * Changes a block's own fields: title, bot, instruction, pass conditions, position.
 * @param {WorkflowDraft} draft
 * @param {string} id
 * @param {Partial<Block>} patch
 * @returns {WorkflowDraft}
 */
export function updateBlock(draft, id, patch) {
  return {
    ...draft,
    blocks: draft.blocks.map((block) => (block.id === id ? { ...block, ...patch } : block))
  }
}

/**
 * Saves the draft as the workflow's next version (a new workflow gets an id and version 1); a draft
 * the same as the saved workflow stays that version. Refuses a draft that cannot run: Save is for
 * workflows where every path ends.
 * @param {Store} store
 * @param {unknown} input The draft from the page.
 * @returns {{ store: Store, workflow: Workflow }}
 */
export function saveWorkflow(store, input) {
  const draft = checkedDraft(input)
  const problems = workflowProblems(draft)
  if (problems.length > 0) throw new WorkflowError(`It cannot be saved yet: ${problems[0]}`)
  const old = store.workflows.find((workflow) => workflow.id === draft.id)
  if (draft.id !== null && !old) throw new WorkflowError('That workflow no longer exists.')
  /** @type {Workflow} */
  const workflow = {
    ...draft,
    id: old?.id ?? freeWorkflowId(store, draft.name),
    version: (old?.version ?? 0) + 1
  }
  if (old && JSON.stringify({ ...workflow, version: old.version }) === JSON.stringify(old))
    return { store, workflow: old }
  const workflows = old
    ? store.workflows.map((candidate) => (candidate === old ? workflow : candidate))
    : [...store.workflows, workflow]
  return { store: { ...store, workflows }, workflow }
}

/**
 * Deletes a workflow and the repo links that started in it. Refused while a run still uses it, so
 * no run loses the steps it follows.
 * @param {Store} store
 * @param {string} id
 * @returns {Store}
 */
export function deleteWorkflow(store, id) {
  const workflow = store.workflows.find((candidate) => candidate.id === id)
  if (!workflow) throw new WorkflowError('That workflow no longer exists.')
  const runs = store.runs.filter((run) => run.workflowId === id).length
  if (runs > 0)
    throw new WorkflowError(
      `“${workflow.name}” still has ${runs === 1 ? 'a task' : `${runs} tasks`}. Remove ${runs === 1 ? 'it' : 'them'} first.`
    )
  return {
    ...store,
    workflows: store.workflows.filter((candidate) => candidate !== workflow),
    repos: store.repos.filter((link) => link.workflowId !== id)
  }
}

/**
 * @param {WorkflowDraft} draft
 * @param {string} kind
 */
function freeId(draft, kind) {
  const taken = new Set(draft.blocks.map((block) => block.id))
  let n = 1
  while (taken.has(`${kind}-${n}`)) n += 1
  return `${kind}-${n}`
}

/**
 * @param {Store} store
 * @param {string} name
 */
function freeWorkflowId(store, name) {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'workflow'
  const taken = new Set(store.workflows.map((workflow) => workflow.id))
  let id = base
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`
  return id
}

/**
 * The page's draft (or one Talyx built), checked field by field: main never stores what it did not
 * check, and the builder never draws it.
 * @param {unknown} value
 * @returns {WorkflowDraft}
 */
export function checkedDraft(value) {
  const input = /** @type {UncheckedDraft} */ (value)
  const valid =
    input &&
    (input.id === null || typeof input.id === 'string') &&
    text(input.name, 100) &&
    /** @type {unknown[]} */ (ICONS).includes(input.icon) &&
    (input.look === undefined || input.look === null || isLook(input.look)) &&
    /** @type {unknown[]} */ (MERGE_MODES).includes(input.merge) &&
    Array.isArray(input.blocks) &&
    input.blocks.every(validBlock) &&
    Array.isArray(input.edges) &&
    input.edges.every(validEdge)
  // Read as a draft only once `valid` holds.
  const draft = /** @type {WorkflowDraft} */ (value)
  if (!valid || !unique(draft.blocks.map((block) => block.id)) || !unique(noSources(draft)))
    throw new WorkflowError('That workflow is not one Workflows can save.')
  return {
    id: draft.id,
    name: draft.name.trim(),
    icon: draft.icon,
    look: draft.look ? { shape: draft.look.shape, hue: draft.look.hue } : null,
    version: 0,
    merge: draft.merge,
    blocks: draft.blocks.map(
      ({ id, kind, title, botId, instruction, maxRounds, passWhen, position, phase }) => ({
        id,
        kind,
        title: title.trim(),
        botId: botId?.trim() || null,
        instruction: instruction.trim(),
        maxRounds,
        passWhen: [...new Set(passWhen)],
        position: { x: position.x, y: position.y },
        ...(phase?.trim() ? { phase: phase.trim() } : {})
      })
    ),
    edges: draft.edges.map(({ from, to, when }) => ({ from, to, when }))
  }
}

/**
 * @param {unknown} value
 * @returns {value is Block}
 */
function validBlock(value) {
  const block = /** @type {UncheckedItem} */ (value)
  return (
    // RegExp.test reads a missing id as "undefined", which BLOCK_ID would pass.
    typeof block?.id === 'string' &&
    BLOCK_ID.test(block.id) &&
    /** @type {unknown[]} */ (BLOCK_KINDS).includes(block.kind) &&
    text(block.title, 100) &&
    (block.botId === null || text(block.botId, 100)) &&
    text(block.instruction, MAX_TEXT) &&
    (block.maxRounds === null ||
      (typeof block.maxRounds === 'number' &&
        Number.isInteger(block.maxRounds) &&
        block.maxRounds >= 1 &&
        block.maxRounds <= MAX_ROUNDS)) &&
    Array.isArray(block.passWhen) &&
    block.passWhen.every((rule) => PASS_RULES.includes(rule)) &&
    Number.isFinite(block.position?.x) &&
    Number.isFinite(block.position?.y) &&
    (block.phase === undefined || text(block.phase, MAX_PHASE))
  )
}

/**
 * @param {unknown} value
 * @returns {value is import('./workflow.js').Edge}
 */
function validEdge(value) {
  const edge = /** @type {UncheckedItem} */ (value)
  return (
    typeof edge?.from === 'string' &&
    BLOCK_ID.test(edge.from) &&
    typeof edge.to === 'string' &&
    BLOCK_ID.test(edge.to) &&
    (edge.when === 'next' || edge.when === 'no')
  )
}

/** @param {unknown[]} values */
function unique(values) {
  return new Set(values).size === values.length
}

/**
 * A block sends a NO to one place only.
 * @param {WorkflowDraft} draft
 */
function noSources(draft) {
  return draft.edges.filter((edge) => edge.when === 'no').map((edge) => edge.from)
}

/**
 * @param {unknown} value
 * @param {number} max
 * @returns {value is string}
 */
function text(value, max) {
  return typeof value === 'string' && value.length <= max
}
