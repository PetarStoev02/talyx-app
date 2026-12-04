// @ts-check
// Build with Talyx: the brief the builder sends Talyx, and reading Talyx's answer back. Talyx
// answers with a plan in phases (each named in bold) and one fenced `workflow-draft` JSON block;
// the page draws the phases and blocks as the answer streams, and checks the JSON before it
// touches the canvas.
import {
  BLOCK_H,
  BLOCK_STEP,
  BLOCK_W,
  GRID,
  MARGIN,
  PASS_RULES,
  WorkflowError,
  checkedDraft,
  tidyUp
} from './editor.js'
import { BLOCK_KINDS, KIND_LABELS, MERGE_MODES, workflowProblems } from './workflow.js'
import { botNamed, handBackProblem } from './live.js'

/** @typedef {import('./workflow.js').Block} Block */
/** @typedef {import('./workflow.js').WorkflowDraft} WorkflowDraft */
/** @typedef {import('talyx-module-host').ModuleBot} Bot */

/**
 * The sample a test runs on: a sample issue (title, body, labels) or a sample typed task.
 * @typedef {{ title: string, body: string, labels: string[] }} Sample
 */

/**
 * Talyx's answer as read so far: the phases its plan names, the blocks of its JSON that arrived
 * whole, and, once the JSON block closed, the whole of it (or why it does not parse).
 * @typedef {object} PlanRead
 * @property {string[]} phases
 * @property {Block[]} blocks
 * @property {unknown} json The parsed JSON once its block closed; undefined before.
 * @property {string | null} error Why the closed JSON block does not parse.
 * @property {string} prose The answer without its JSON block, to show in the conversation.
 */

/**
 * One change Talyx made to a block, to show as a diff: a field's text before and after, or a
 * block added or taken away.
 * @typedef {{ blockId: string, block: string, field: string, before: string, after: string }} Change
 */

// The builder's message opens with this line, so Talyx's chat shows it as a card (talyx-app's
// workflowLines.ts reads the same grammar).
export const BUILD_MARK = '[Workflows build]'
export const DRAFT_FENCE = 'workflow-draft'
const FENCE_OPEN = '```' + DRAFT_FENCE
const FENCE_CLOSE = '\n```'
// A phase is a list item that opens with a bold name: "- **Intake**: ...".
const PHASE_ITEM = /^\s*(?:[-*]|\d+\.)\s+\*\*([^*\n]{1,40}?)\*\*/gm
const SUMMARY_MAX = 600

/**
 * What Talyx gets to build or change a workflow: the request, the current draft as JSON, the
 * roster and the blocks there are, and how to answer.
 * @param {{ request: string, draft: WorkflowDraft, bots: Bot[] }} input
 */
export function buildBrief({ request, draft, bots }) {
  return [
    BUILD_MARK,
    ...(draft.name.trim() ? [`Workflow: ${draft.name.trim()}.`] : []),
    `Request: ${oneLine(request)}`,
    '',
    request.includes('\n') ? `The request in full:\n${request.trim()}\n` : '',
    'You are building a Workflows workflow for me. Do not run anything and do not message any bot.',
    ...RULES,
    '',
    'The bots in my roster (use only these, by name):',
    ...bots.map((bot) => `- ${bot.name}${bot.manager ? ' (Talyx, the manager)' : ''}`),
    '',
    'The current draft (change it, keeping the ids of the blocks you keep):',
    '```json',
    JSON.stringify(forTalyx(draft), null, 2),
    '```'
  ].join('\n')
}

/**
 * What Talyx gets from a workflow's Tasks screen: the question or change, the workflow, and each
 * task running in it with its newest status line. A change comes back as a draft, as from the
 * editor; a question gets an answer in words.
 * @param {{ request: string, draft: WorkflowDraft, bots: Bot[],
 *   tasks: { ref: string, title: string, line: string | null }[] }} input
 */
export function runsBrief({ request, draft, bots, tasks }) {
  return [
    BUILD_MARK,
    `Workflow: ${draft.name.trim()}.`,
    `Request: ${oneLine(request)}`,
    '',
    request.includes('\n') ? `The request in full:\n${request.trim()}\n` : '',
    'I am looking at this workflow while its tasks run. Do not run anything and do not message any',
    'bot. If my request asks to add, change, remove or rename anything in the workflow, it is a',
    'change: answer with the plan and the whole changed draft as described below (tasks already',
    'running keep the version they started with). Otherwise it is a question: answer it about the',
    'workflow or its tasks in a few sentences, with no draft.',
    ...RULES,
    '',
    tasks.length > 0 ? 'Tasks running now:' : 'No task is running now.',
    ...tasks.map(
      (task) => `- ${task.ref} ${JSON.stringify(task.title)}: ${task.line ?? 'no status yet'}`
    ),
    '',
    'The bots in my roster (use only these, by name):',
    ...bots.map((bot) => `- ${bot.name}${bot.manager ? ' (Talyx, the manager)' : ''}`),
    '',
    'The workflow as saved:',
    '```json',
    JSON.stringify(forTalyx(draft), null, 2),
    '```'
  ].join('\n')
}

/**
 * What Talyx gets when a test step failed: what the step got and gave, why it failed, and the
 * draft to change.
 * @param {{ draft: WorkflowDraft, bots: Bot[], block: Block, input: string, output: string,
 *   reason: string, attempt: number }} failure
 */
export function fixBrief({ draft, bots, block, input, output, reason, attempt }) {
  return [
    BUILD_MARK,
    `Workflow: ${draft.name.trim() || 'New workflow'}.`,
    `Request: fix “${block.title || KIND_LABELS[block.kind]}”, which failed test run ${attempt}: ${oneLine(reason)}`,
    '',
    'A test run of this workflow on sample data failed at one step. Find the root cause in the',
    'workflow (an instruction, a check, a NO line, a command) and fix the draft. Never change a',
    "bot's own settings, models, skills or routines: only the workflow's blocks and lines.",
    'Answer with two short paragraphs, "**Why:** ..." and "**Fix:** ...", then the whole changed',
    `draft in one fenced ${DRAFT_FENCE} block, as before.`,
    ...RULES,
    '',
    `The step that failed: [${block.id}] ${block.title}`,
    `Why it failed: ${reason}`,
    '',
    'What the step was given:',
    quote(input),
    '',
    'What it answered:',
    quote(output || '(nothing)'),
    '',
    'The bots in my roster (use only these, by name):',
    ...bots.map((bot) => `- ${bot.name}`),
    '',
    'The current draft:',
    '```json',
    JSON.stringify(forTalyx(draft), null, 2),
    '```'
  ].join('\n')
}

// The rules every build or fix answer follows: the shapes Workflows can check.
const RULES = [
  '',
  'Answer with a short plan first: one line, then one list item per phase, each opening with the',
  'phase name in bold ("- **Intake**: ..."). Then one fenced block, ```' +
    DRAFT_FENCE +
    ', holding',
  'the whole workflow as JSON, and nothing after it:',
  '{ "name": "...", "merge": "you-decide" | "bot-when-green",',
  '  "sample": { "title": "...", "body": "...", "labels": ["..."] },',
  '  "blocks": [ { "id": "kebab-case", "kind": "...", "title": "...", "phase": "Intake",',
  '    "botId": "<a bot name from the roster>" | null, "instruction": "...",',
  '    "maxRounds": null, "passWhen": [] } ],',
  '  "edges": [ { "from": "<id>", "to": "<id>", "when": "next" | "no" } ] }',
  `Block kinds: ${BLOCK_KINDS.map((kind) => `${kind} (${KIND_LABELS[kind]})`).join(', ')}.`,
  'Exactly one start block (start-github or start-task) comes first. Every block but Merge PR has',
  'one "next" line to the block after it; the last block has none. A check that can say NO gets a',
  '"no" line back to an earlier block, and its block a maxRounds from 1 to 20; its instruction',
  'ends with "End with one line: VERDICT: YES or VERDICT: NO." Merge PR comes right',
  'after an Approval stop. A command block holds the shell command as its instruction.',
  'Workflows hands a task only forward from bot to bot: a "no" line goes back only to a step of',
  "the same bot (or a step naming no bot, which runs as the bot before it), and a bot's steps",
  "come in one stretch, never on both sides of another bot's.",
  `passWhen holds only: ${PASS_RULES.join(', ')}.`,
  'Use only bots in the roster below; if the request needs a bot that is not there, say so in the',
  'plan, use the closest bot or Talyx, and never invent one. "sample" is the issue (or typed',
  'task) a test runs on: make it concrete and small, a specific change in a made-up project with',
  'what is wrong or wanted and its acceptance criteria in the body, so every step can do real',
  'work on it and never has to ask what is meant.'
]

/**
 * The draft as Talyx gets it: no positions or looks, which the page lays out itself.
 * @param {WorkflowDraft} draft
 */
function forTalyx(draft) {
  return {
    name: draft.name,
    merge: draft.merge,
    blocks: draft.blocks.map(({ position: _position, ...block }) => block),
    edges: draft.edges
  }
}

/**
 * Reads Talyx's answer, whole or while it streams.
 * @param {string} text
 * @returns {PlanRead}
 */
export function readPlan(text) {
  const open = text.indexOf(FENCE_OPEN)
  const before = open === -1 ? text : text.slice(0, open)
  const phases = [...new Set([...before.matchAll(PHASE_ITEM)].map((match) => match[1].trim()))]
  if (open === -1) return { phases, blocks: [], json: undefined, error: null, prose: text.trim() }
  const body = text.slice(open + FENCE_OPEN.length)
  const close = body.indexOf(FENCE_CLOSE)
  const prose = before.trim()
  if (close === -1)
    return { phases, blocks: wholeBlocks(body), json: undefined, error: null, prose }
  try {
    const json = JSON.parse(body.slice(0, close))
    return { phases, blocks: wholeBlocks(body), json, error: null, prose }
  } catch (error) {
    return {
      phases,
      blocks: wholeBlocks(body),
      json: undefined,
      error: `The ${DRAFT_FENCE} block is not valid JSON: ${/** @type {Error} */ (error).message}`,
      prose
    }
  }
}

/**
 * The block objects that arrived whole in a JSON block still streaming, to draw before it ends.
 * @param {string} json
 * @returns {Block[]}
 */
function wholeBlocks(json) {
  const start = json.indexOf('"blocks"')
  const list = start === -1 ? -1 : json.indexOf('[', start)
  if (list === -1) return []
  /** @type {Block[]} */
  const blocks = []
  let depth = 0
  let from = -1
  let quoted = false
  for (let at = list + 1; at < json.length; at += 1) {
    const char = json[at]
    if (quoted) {
      if (char === '\\') at += 1
      else if (char === '"') quoted = false
    } else if (char === '"') quoted = true
    else if (char === '{') {
      if (depth === 0) from = at
      depth += 1
    } else if (char === '}') {
      depth -= 1
      if (depth === 0) blocks.push(...parsedBlock(json.slice(from, at + 1)))
    } else if (char === ']' && depth === 0) break
  }
  return blocks
}

/**
 * @param {string} text
 * @returns {Block[]}
 */
function parsedBlock(text) {
  try {
    const block = filledBlock(JSON.parse(text))
    return block ? [block] : []
  } catch {
    // A block cut off in the middle waits for the rest of the answer.
    return []
  }
}

/**
 * A block from Talyx's JSON with the fields it may leave out filled in, or null when it is not a
 * block at all.
 * @param {unknown} value
 * @returns {Block | null}
 */
function filledBlock(value) {
  const raw = /** @type {Record<string, unknown> | null} */ (
    value && typeof value === 'object' ? value : null
  )
  if (!raw || typeof raw.id !== 'string' || typeof raw.kind !== 'string') return null
  const kind = raw.kind
  return {
    id: raw.id,
    kind,
    title: typeof raw.title === 'string' ? raw.title : (KIND_LABELS[kind] ?? kind),
    botId: typeof raw.botId === 'string' && raw.botId.trim() ? raw.botId : null,
    instruction: typeof raw.instruction === 'string' ? raw.instruction : '',
    maxRounds: typeof raw.maxRounds === 'number' ? raw.maxRounds : null,
    passWhen: Array.isArray(raw.passWhen) ? /** @type {string[]} */ (raw.passWhen) : [],
    position: { x: 0, y: 0 },
    ...(typeof raw.phase === 'string' && raw.phase.trim() ? { phase: raw.phase.trim() } : {})
  }
}

/**
 * Talyx's JSON as a draft the editor can hold, laid out by phase, or a WorkflowError saying what
 * is wrong with it, in words Talyx can act on. The draft keeps what Talyx does not set: its id,
 * version, icon and look.
 * @param {unknown} json
 * @param {{ base: WorkflowDraft, bots: Bot[] }} context
 * @returns {{ draft: WorkflowDraft, sample: Sample | null }}
 */
export function builtDraft(json, { base, bots }) {
  const raw = /** @type {Record<string, unknown> | null} */ (
    json && typeof json === 'object' ? json : null
  )
  if (!raw || !Array.isArray(raw.blocks) || !Array.isArray(raw.edges))
    throw new WorkflowError('The JSON needs "blocks" and "edges" lists.')
  const blocks = raw.blocks.map(filledBlock)
  if (blocks.some((block) => block === null))
    throw new WorkflowError('Every block needs a string "id" and "kind".')
  const unknownKind = blocks.find((block) => !BLOCK_KINDS.includes(block?.kind ?? ''))
  if (unknownKind)
    throw new WorkflowError(
      `“${unknownKind.kind}” is not a block kind. Use one of ${BLOCK_KINDS.join(', ')}.`
    )
  const draft = checkedDraft({
    ...base,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : base.name,
    merge: MERGE_MODES.includes(/** @type {string} */ (raw.merge)) ? raw.merge : base.merge,
    blocks,
    edges: raw.edges
  })
  const missing = draft.blocks
    .map((block) => block.botId)
    .filter((name) => name !== null && !botNamed(bots, name))
  if (missing.length > 0)
    throw new WorkflowError(
      `${[...new Set(missing)].join(', ')} ${missing.length > 1 ? 'are' : 'is'} not in the roster. Use a bot from the roster, or Talyx.`
    )
  const problems = workflowProblems(draft)
  const back = problems.length === 0 ? handBackProblem(draft, bots) : null
  if (problems.length > 0 || back) throw new WorkflowError([...problems, back].join(' '))
  const kept = { ...draft, id: base.id, version: base.version, icon: base.icon, look: base.look }
  return { draft: laidOut(kept), sample: sampleOf(raw.sample) }
}

/**
 * @param {unknown} value
 * @returns {Sample | null}
 */
function sampleOf(value) {
  const raw = /** @type {Record<string, unknown> | null} */ (
    value && typeof value === 'object' ? value : null
  )
  if (!raw || typeof raw.title !== 'string' || !raw.title.trim()) return null
  return {
    title: raw.title.trim().slice(0, 120),
    body: typeof raw.body === 'string' ? raw.body.trim().slice(0, 2000) : '',
    labels: Array.isArray(raw.labels)
      ? raw.labels.filter((label) => typeof label === 'string').slice(0, 10)
      : []
  }
}

// Between two phase columns, room for the group's frame and a line.
const PHASE_GAP = GRID * 12
// Room above a column for the group's label.
const PHASE_HEAD = GRID * 5
// Room above the columns for NO lines that go back across them.
const NO_ROOM = GRID * 10

/**
 * Each phase a column left to right, in the order the phases first come, its blocks one under
 * another; a draft whose blocks name no phase is tidied up as the editor does.
 * @param {WorkflowDraft} draft
 * @returns {WorkflowDraft}
 */
export function laidOut(draft) {
  const phases = phasesOf(draft.blocks)
  if (phases.length === 0) return tidyUp(draft)
  /** @type {Map<string, number>} */
  const rows = new Map()
  return {
    ...draft,
    blocks: draft.blocks.map((block) => {
      const phase = block.phase ?? phases.at(-1) ?? ''
      const row = rows.get(phase) ?? 0
      rows.set(phase, row + 1)
      return {
        ...block,
        position: {
          x: MARGIN + phases.indexOf(phase) * (BLOCK_W + PHASE_GAP),
          y: MARGIN + NO_ROOM + PHASE_HEAD + row * BLOCK_STEP
        }
      }
    })
  }
}

/**
 * The phases the blocks name, in the order they first come.
 * @param {Pick<Block, 'phase'>[]} blocks
 * @returns {string[]}
 */
export function phasesOf(blocks) {
  return [...new Set(blocks.flatMap((block) => (block.phase ? [block.phase] : [])))]
}

/**
 * Each phase's frame on the canvas: around its blocks, with room for its label above them.
 * @param {WorkflowDraft} draft
 * @returns {{ phase: string, x: number, y: number, width: number, height: number }[]}
 */
export function phaseFrames(draft) {
  const pad = GRID * 2
  return phasesOf(draft.blocks).map((phase) => {
    const blocks = draft.blocks.filter((block) => block.phase === phase)
    const left = Math.min(...blocks.map((block) => block.position.x))
    const top = Math.min(...blocks.map((block) => block.position.y))
    const right = Math.max(...blocks.map((block) => block.position.x)) + BLOCK_W
    const bottom = Math.max(...blocks.map((block) => block.position.y)) + BLOCK_H
    return {
      phase,
      x: left - pad,
      y: top - PHASE_HEAD,
      width: right - left + pad * 2,
      height: bottom - top + PHASE_HEAD + pad
    }
  })
}

/**
 * What Talyx changed, block by block and field by field, to show as a diff.
 * @param {WorkflowDraft} before
 * @param {WorkflowDraft} after
 * @returns {Change[]}
 */
export function draftChanges(before, after) {
  const old = new Map(before.blocks.map((block) => [block.id, block]))
  const now = new Map(after.blocks.map((block) => [block.id, block]))
  /** @type {Change[]} */
  const changes = []
  for (const block of after.blocks) {
    const was = old.get(block.id)
    if (!was) {
      changes.push(change(block, 'Block', '', `Added: ${block.title || KIND_LABELS[block.kind]}`))
      continue
    }
    for (const [field, label] of FIELDS) {
      const from = fieldText(was, field, before)
      const to = fieldText(block, field, after)
      if (from !== to) changes.push(change(block, label, from, to))
    }
  }
  for (const block of before.blocks)
    if (!now.has(block.id))
      changes.push(change(block, 'Block', `Removed: ${block.title || KIND_LABELS[block.kind]}`, ''))
  return changes
}

/** @type {[string, string][]} */
const FIELDS = [
  ['title', 'Title'],
  ['botId', 'Runs as'],
  ['instruction', 'Instruction'],
  ['passWhen', 'Passes when'],
  ['next', 'Then'],
  ['no', 'If NO, go back to'],
  ['maxRounds', 'Rounds']
]

/**
 * @param {Block} block
 * @param {string} field
 * @param {WorkflowDraft} draft
 */
function fieldText(block, field, draft) {
  if (field === 'next' || field === 'no')
    return draft.edges.find((edge) => edge.from === block.id && edge.when === field)?.to ?? ''
  const value = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (block))[field]
  if (Array.isArray(value)) return value.join(', ')
  return value === null || value === undefined ? '' : String(value)
}

/**
 * @param {Block} block
 * @param {string} field
 * @param {string} before
 * @param {string} after
 * @returns {Change}
 */
function change(block, field, before, after) {
  return { blockId: block.id, block: block.title || KIND_LABELS[block.kind], field, before, after }
}

/**
 * The ids of the blocks a change touched, to mark "Edited by Talyx".
 * @param {Change[]} changes
 */
export function editedBlocks(changes) {
  return [...new Set(changes.filter((one) => one.after !== '').map((one) => one.blockId))]
}

/** @param {string} text */
function oneLine(text) {
  return text.trim().replace(/\s+/g, ' ').slice(0, SUMMARY_MAX)
}

/** @param {string} text */
function quote(text) {
  return text
    .trim()
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')
}
