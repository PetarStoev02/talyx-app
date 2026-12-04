// @ts-check
// A workflow: blocks joined by edges. `next` edges carry a run forward; a `no` edge sends it back
// to an earlier block when a check says NO, at most `maxRounds` times.

/** @typedef {{ x: number, y: number }} Point */

/**
 * One step of a workflow, as stored.
 * @typedef {object} Block
 * @property {string} id
 * @property {string} kind One of BLOCK_KINDS.
 * @property {string} title
 * @property {string | null} botId
 * @property {string} instruction
 * @property {number | null} maxRounds
 * @property {string[]} passWhen
 * @property {Point} position
 * @property {string} [phase] The phase the builder put it in (Intake, Build, ...), drawn as a group.
 */

/**
 * A line between two blocks: `when` is `next` or `no`.
 * @typedef {{ from: string, to: string, when: string }} Edge
 */

/**
 * A workflow's avatar: a shape name and an index into the host's hues.
 * @typedef {{ shape: string, hue: number }} WorkflowLook
 */

/**
 * A saved workflow. Workflows from before looks or icons have none.
 * @typedef {object} Workflow
 * @property {string} id
 * @property {string} name
 * @property {string} [icon] One of ICONS.
 * @property {WorkflowLook | null} [look]
 * @property {number} version
 * @property {string} merge One of MERGE_MODES.
 * @property {Block[]} blocks
 * @property {Edge[]} edges
 */

/**
 * A workflow in the editor: a new one has no id until it is saved. A saved Workflow is one too,
 * so every function here takes either.
 * @typedef {Omit<Workflow, 'id'> & { id: string | null }} WorkflowDraft
 */

export const BLOCK_KINDS = [
  'start-github',
  'start-task',
  'bot',
  'thread',
  'command',
  'evidence',
  'approval',
  'notify',
  'merge'
]
/** @type {Record<string, string>} */
export const KIND_LABELS = {
  'start-github': 'GitHub issue',
  'start-task': 'Task you type',
  bot: 'Bot',
  thread: 'T3 Code thread',
  command: 'Run a command',
  evidence: 'Browser evidence',
  approval: 'Approval stop',
  notify: 'Notify me',
  merge: 'Merge PR'
}
export const ICONS = ['flow', 'bug', 'globe', 'tag', 'term']
// Where a run can start: an item from a source, or a task you type.
export const START_KINDS = ['start-github', 'start-task']

/** @param {Pick<Block, 'kind'>} block */
export function isStart(block) {
  return START_KINDS.includes(block.kind)
}

/**
 * How many steps a workflow has: every block but the start, which only says where a run begins.
 * @param {WorkflowDraft} workflow
 */
export function stepCount(workflow) {
  return workflow.blocks.filter((block) => !isStart(block)).length
}

/**
 * The kind of the workflow's start block: what its runs start from; null without one.
 * @param {WorkflowDraft} workflow
 * @returns {string | null}
 */
export function startKind(workflow) {
  return workflow.blocks.find(isStart)?.kind ?? null
}
export const MERGE_MODES = ['you-decide', 'bot-when-green']

/**
 * What stops the workflow from running, as sentences for the editor; none means it is ready.
 * Rules: a name; one start; every block reachable from it; `next` never loops; a NO goes back to an earlier
 * block with a round limit; Merge PR only after an Approval stop, unless the bot merges when green.
 * @param {WorkflowDraft} workflow
 * @returns {string[]}
 */
export function workflowProblems(workflow) {
  const blocks = new Map(workflow.blocks.map((block) => [block.id, block]))
  /** @type {Map<string, string>} */
  const next = new Map()
  const problems = workflow.name?.trim() ? [] : ['Give the workflow a name.']
  for (const edge of workflow.edges) {
    if (!blocks.has(edge.from) || !blocks.has(edge.to))
      problems.push(`A line points at a block that is gone.`)
    else if (edge.when === 'next') {
      if (next.has(edge.from)) problems.push(`${name(blocks, edge.from)} goes on to two blocks.`)
      next.set(edge.from, edge.to)
    }
  }
  const starts = workflow.blocks.filter(isStart)
  if (starts.length !== 1)
    return [
      ...problems,
      'A workflow needs exactly one block to start from: a GitHub issue or a task you type.'
    ]
  const path = walk(starts[0].id, next)
  if (path.looped) problems.push(`The steps after ${name(blocks, path.looped)} go round in a loop.`)
  for (const block of workflow.blocks)
    if (!path.order.includes(block.id)) problems.push(`${name(blocks, block.id)} is not connected.`)
  problems.push(...noBranchProblems(workflow, blocks, path.order))
  if (starts[0].kind === 'start-task')
    for (const merge of workflow.blocks.filter((block) => block.kind === 'merge'))
      problems.push(`${name(blocks, merge.id)}: a task you type has no PR to merge.`)
  if (workflow.merge !== 'bot-when-green')
    problems.push(...mergeProblems(workflow, blocks, path.order))
  return problems
}

/**
 * The blocks in the order a run meets them, following `next` from the start.
 * @param {WorkflowDraft} workflow
 * @returns {Block[]}
 */
export function pipeline(workflow) {
  const start = workflow.blocks.find(isStart)
  if (!start) return []
  const next = new Map(
    workflow.edges.filter((edge) => edge.when === 'next').map((edge) => [edge.from, edge.to])
  )
  const byId = new Map(workflow.blocks.map((block) => [block.id, block]))
  // A line to a deleted block ends the pipeline there; workflowProblems names the broken line.
  return walk(start.id, next)
    .order.map((id) => byId.get(id))
    .filter((block) => block !== undefined)
}

/**
 * @param {string} startId
 * @param {Map<string, string>} next
 * @returns {{ order: string[], looped: string | null | undefined }}
 */
function walk(startId, next) {
  /** @type {string[]} */
  const order = []
  for (let /** @type {string | undefined} */ id = startId; id !== undefined; id = next.get(id)) {
    if (order.includes(id)) return { order, looped: order.at(-1) }
    order.push(id)
  }
  return { order, looped: null }
}

/**
 * @param {WorkflowDraft} workflow
 * @param {Map<string, Block>} blocks
 * @param {string[]} order
 */
function noBranchProblems(workflow, blocks, order) {
  return workflow.edges
    .filter((edge) => edge.when === 'no' && blocks.has(edge.from) && blocks.has(edge.to))
    .flatMap((edge) => {
      const from = /** @type {Block} */ (blocks.get(edge.from))
      if (!(from.maxRounds !== null && from.maxRounds >= 1))
        return [`${name(blocks, edge.from)} sends a NO back without a round limit.`]
      if (!(order.indexOf(edge.to) < order.indexOf(edge.from)))
        return [`${name(blocks, edge.from)} must send a NO back to an earlier block.`]
      return []
    })
}

/**
 * @param {WorkflowDraft} workflow
 * @param {Map<string, Block>} blocks
 * @param {string[]} order
 */
function mergeProblems(workflow, blocks, order) {
  return workflow.blocks
    .filter((block) => block.kind === 'merge')
    .filter((block) => blocks.get(order[order.indexOf(block.id) - 1])?.kind !== 'approval')
    .map((block) => `${name(blocks, block.id)} must come right after an Approval stop.`)
}

/**
 * @param {Map<string, Block>} blocks
 * @param {string} id
 */
function name(blocks, id) {
  const block = blocks.get(id)
  return block?.title ? `“${block.title}”` : `Block ${id}`
}
