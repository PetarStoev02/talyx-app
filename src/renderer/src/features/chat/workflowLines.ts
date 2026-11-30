// What the Workflows module writes into chats, read back so the chat can leave it to the Workflows
// page: its briefs, test briefs, builder requests and stops, and the bots' status lines. The
// grammar lives here only.
//
// A brief opens with the marker line, then names the task and its workflow:
//   [Workflows brief]
//   Start a Workflows task for acme/api#7: Fix the login
//   Workflow: Ship a feature. …
//   Steps, in order:
//   1. [build] Build it (T3 Code thread, bot: t3-tots)
// A stop asks the bot to drop the task (older versions worded it the second way):
//   Stop working on the Workflows task acme/api#7. If you started a thread …
//   Stop the Workflows task acme/api#7 now. Stop its thread …
// A status line is one line of fields after the task's ref:
//   [run acme/api#7@mhq2x1c0] step=build round=2 pr=66
//   [run task#mwat3hrn@mwat3hrn] step=done result="Provider B, for its price."
// A test brief is a brief on sample data: the test header and its rules, then the brief as above,
// for a test ref, whose status lines read the same:
//   [Workflows test]
//   This is a test on sample data. Do not push, …
//   [Workflows brief]
//   Start a Workflows task for test#0: "Login fails on Safari"
//   [run test#0@k3p9x2] step=build round=1
// The workflow builder asks Talyx to build or change a workflow:
//   [Workflows build]
//   Workflow: Fix bugs.
//   Request: when an issue gets the bug label, Developer fixes it …

import { BRIEF_MARK, BUILD_MARK, TEST_MARK } from '@shared/lib/workflowMarks'
import type { MessageItem } from './types'

export { BRIEF_MARK, BUILD_MARK, TEST_MARK }

const TASK_LINE = /^Start a Workflows task for (\S+): (.*)$/
const WORKFLOW_LINE = /^Workflow: (.+?)\.(?: |$)/
const STOP_LINE = /^Stop (?:working on )?the Workflows task (\S+?)(?: now)?\.(?:\s|$)/
const STEP_LINE = /^\d+\. \[([^\]\s]+)\] (.+?) \(/
const TEST_REF = /^test#\d+$/
// The line is a status line only when nothing but fields follows the ref (quoted values may hold
// spaces); a code span around the whole line, as some bots write it, is allowed.
const STATUS_LINE = /^`?\[run ([^\]\s]+)\] ((?:\s*\w+=(?:"[^"]*"|[^\s"`]+))+)\s*`?$/
const FIELD = /(\w+)=(?:"([^"]*)"|([^\s"`]+))/g
const FENCE = /^\s*(```|~~~)/
// The brief's own template, quoted back by a bot, is not a report.
const TEMPLATE = 'step=<step>'

export interface WorkflowBrief {
  /** The task's ref without its run tag, as status lines start with it: `acme/api#7`. */
  ref: string
  title: string
  workflow: string | null
  /** Step titles by step id, to name the step a status line reports. */
  steps: Record<string, string>
}

export interface WorkflowStatus {
  /** The ref with its run tag, as written: `acme/api#7@mhq2x1c0`. */
  run: string
  /** The ref without the tag, as the brief names the task. */
  ref: string
  fields: Record<string, string> & { step: string }
  /** The line as the bot wrote it, to show and copy as it is. */
  line: string
}

export type ReplyPart = { kind: 'text'; text: string } | { kind: 'status'; status: WorkflowStatus }

/** The brief a message is, or null when it does not open with the marker and the task line. */
export function parseBrief(text: string): WorkflowBrief | null {
  const lines = text.split('\n').map((line) => line.trim())
  if (lines[0] !== BRIEF_MARK) return null
  const [, ref, title] = TASK_LINE.exec(lines[1] ?? '') ?? []
  if (ref === undefined || title === undefined) return null
  const workflow = lines.map((line) => WORKFLOW_LINE.exec(line)).find(Boolean)
  const steps: Record<string, string> = {}
  for (const line of lines) {
    const [, id, stepTitle] = STEP_LINE.exec(line) ?? []
    if (id !== undefined && stepTitle !== undefined) steps[id] = stepTitle
  }
  return { ref, title: briefTitle(title), workflow: workflow?.[1] ?? null, steps }
}

/** Whether a task's ref names a test run on sample data (`test#0`), not a real task. */
export function isTestRef(ref: string): boolean {
  return TEST_REF.test(ref)
}

/** The ref of the task a Workflows stop message names, or null when the text is not one. */
export function parseStop(text: string): string | null {
  return STOP_LINE.exec(text.trim())?.[1] ?? null
}

/**
 * The title as written: Workflows sends an issue's title JSON-quoted, since other people wrote
 * it, and a typed task's as it is.
 */
function briefTitle(written: string): string {
  if (!written.startsWith('"')) return written
  try {
    const title: unknown = JSON.parse(written)
    return typeof title === 'string' ? title : written
  } catch {
    // Not JSON after all: a typed task that starts with a quote.
    return written
  }
}

/** One status line's fields, or null when the line is not one (or is the brief's template). */
export function parseStatusLine(line: string): WorkflowStatus | null {
  const [, run, written] = STATUS_LINE.exec(line.trim()) ?? []
  if (run === undefined || written === undefined || written.trim().startsWith(TEMPLATE)) return null
  const fields: Record<string, string> = {}
  for (const [, key, quoted, plain] of written.matchAll(FIELD)) {
    const value = quoted ?? plain
    if (key !== undefined && value !== undefined) fields[key] = value
  }
  const { step } = fields
  if (!step) return null
  const [ref = run] = run.split('@')
  return { run, ref, fields: { ...fields, step }, line: line.trim() }
}

/**
 * A reply cut into its status lines and the text around them, in order; text without any status
 * line comes back as one text part, unchanged.
 */
export function splitReply(text: string): ReplyPart[] {
  const parts: ReplyPart[] = []
  let pending: string[] = []
  const flush = (): void => {
    const joined = pending.join('\n')
    if (joined.trim()) parts.push({ kind: 'text', text: joined })
    pending = []
  }
  // A line in a fenced code block stays code: cutting there would break the block.
  let fenced = false
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) fenced = !fenced
    const status = fenced ? null : parseStatusLine(line)
    if (!status) {
      pending.push(line)
      continue
    }
    flush()
    parts.push({ kind: 'status', status })
  }
  flush()
  return parts.length > 0 ? parts : [{ kind: 'text', text }]
}

// The steps that wait on you: a question (needs-you) and an approval (ready to merge). The chat
// keeps a reply holding one; every other Workflows line is the Workflows page's to show.
const WAITING_STEPS: readonly string[] = ['needs-you', 'ready']

/**
 * Whether a reply only reports on Workflows tasks: it has status lines, and none waits on you.
 * A reply without a status line is the bot's own, and stays.
 */
export function isWorkflowReport(text: string): boolean {
  const statuses = splitReply(text).flatMap((part) => (part.kind === 'status' ? [part.status] : []))
  return (
    statuses.length > 0 &&
    statuses.every((status) => isTestRef(status.ref) || !WAITING_STEPS.includes(status.fields.step))
  )
}

/**
 * Whether a message is one Workflows sent: a brief, a test brief, a builder request or a stop.
 * Also read from a cut-off preview, so the openings alone count.
 */
export function isWorkflowMessage(text: string): boolean {
  const start = text.trimStart()
  return (
    [BRIEF_MARK, TEST_MARK, BUILD_MARK].some((mark) => start.startsWith(mark)) ||
    parseStop(text) !== null
  )
}

/**
 * The items of a chat the chat leaves out, as the Workflows page shows them: each turn a Workflows
 * message opened, with every reply in it, and any reply or delivery that only reports on tasks.
 * A reply that waits on you, failed, or was stopped still shows, so its question, error or stop
 * mark is never lost.
 */
export function workflowItems(items: MessageItem[]): Set<MessageItem> {
  const quiet = new Set<MessageItem>()
  let workflowTurn = false
  for (const item of items) {
    if (item.kind === 'user' || item.kind === 'delivery') {
      workflowTurn = isWorkflowMessage(item.text)
      if (workflowTurn || (item.kind === 'delivery' && isWorkflowReport(item.text))) quiet.add(item)
    } else if (item.kind === 'bot' && quietReply(item, workflowTurn)) quiet.add(item)
  }
  return quiet
}

function quietReply(item: Extract<MessageItem, { kind: 'bot' }>, workflowTurn: boolean): boolean {
  if (item.error !== null || item.stopped || waitsOnYou(item.text)) return false
  return workflowTurn || (!item.streaming && isWorkflowReport(item.text))
}

function waitsOnYou(text: string): boolean {
  return splitReply(text).some(
    (part) =>
      part.kind === 'status' &&
      !isTestRef(part.status.ref) &&
      WAITING_STEPS.includes(part.status.fields.step)
  )
}

/** Every brief in a chat by its task's ref, so a status line can name its task and step. */
export function briefsByRef(texts: string[]): Record<string, WorkflowBrief> {
  const briefs: Record<string, WorkflowBrief> = {}
  for (const text of texts) {
    const brief = parseBrief(text)
    if (brief) briefs[brief.ref] = brief
  }
  return briefs
}

// The steps every task has besides its workflow's own: Talyx names these itself.
export const FIXED_STEPS = ['ready', 'needs-you', 'merged', 'done', 'stopped'] as const
export type FixedStep = (typeof FIXED_STEPS)[number]

export interface StatusSummary {
  /** The task's title from its brief in this chat, else its ref. */
  task: string
  /** A step of the workflow by its title (or id, without a brief), or one of the fixed steps. */
  step: { fixed: FixedStep } | { name: string }
  round: number | null
  /** What a done task came to, or why it needs you. */
  detail: string | null
}

/** What a status line says, in the words the chat shows, with the brief of its task if known. */
export function summarizeStatus(
  status: WorkflowStatus,
  brief: WorkflowBrief | undefined
): StatusSummary {
  const { step, round, result, reason } = status.fields
  const fixed = FIXED_STEPS.find((name) => name === step)
  return {
    task: brief?.title || status.ref,
    step: fixed ? { fixed } : { name: brief?.steps[step] ?? step },
    round: round && Number(round) > 1 ? Number(round) : null,
    detail: result ?? reason ?? null
  }
}
