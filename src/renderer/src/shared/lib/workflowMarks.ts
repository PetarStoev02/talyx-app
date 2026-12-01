// How a message the Workflows module sent, or a bot's status line for one of its tasks, opens,
// which steps wait on you, and which refs are test runs. Shared, as `delivery.ts` is, because the
// roster (features/bots) reads a chat's preview too; the rest of the grammar, built on these, is
// features/chat/workflowLines.ts.

export const BRIEF_MARK = '[Workflows brief]'
export const TEST_MARK = '[Workflows test]'
export const BUILD_MARK = '[Workflows build]'
// A stop's two wordings, and a status line (in a code span or not).
const OPENINGS = [
  BRIEF_MARK,
  TEST_MARK,
  BUILD_MARK,
  'Stop working on the Workflows task ',
  'Stop the Workflows task ',
  '[run ',
  '`[run '
]
// The steps that wait on you: a question (needs-you) and an approval (ready to merge). The chat
// keeps a line holding one, unless it is a test run's: those are the Workflows page's alone.
export const WAITING_STEPS: readonly string[] = ['needs-you', 'ready']
// A test run on sample data: `test#0`, tagged `test#0@k3p9x2` in its status lines.
const TEST = 'test#\\d+'
const TEST_REF = new RegExp(`^${TEST}$`)
// A real task's status line that waits on you.
const WAITS_ON_YOU = new RegExp(
  `\\[run (?!${TEST}@)[^\\]\\s]+\\][^\\n]*\\bstep=(?:${WAITING_STEPS.join('|')})\\b`
)

/** Whether a task's ref names a test run on sample data (`test#0`), not a real task. */
export function isTestRef(ref: string): boolean {
  return TEST_REF.test(ref)
}

/**
 * Whether a chat preview, which the engine may have cut short, is Workflows traffic: the Workflows
 * page shows it, so the roster shows the bot's description instead and no unread mark.
 */
export function isWorkflowPreview(text: string): boolean {
  const start = text.trimStart()
  return OPENINGS.some((opening) => start.startsWith(opening)) && !WAITS_ON_YOU.test(start)
}
