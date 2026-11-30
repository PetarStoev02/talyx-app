// How a message the Workflows module sent, or a bot's status line for one of its tasks, opens.
// Shared, as `delivery.ts` is, because the roster (features/bots) reads a chat's preview too; the
// rest of the grammar is features/chat/workflowLines.ts.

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
// A status line that waits on you: the chat keeps showing it.
const WAITS_ON_YOU = /\bstep=(?:needs-you|ready)\b/

/**
 * Whether a chat preview, which the engine may have cut short, is Workflows traffic: the Workflows
 * page shows it, so the roster shows the bot's description instead and no unread mark.
 */
export function isWorkflowPreview(text: string): boolean {
  const start = text.trimStart()
  return OPENINGS.some((opening) => start.startsWith(opening)) && !WAITS_ON_YOU.test(start)
}
