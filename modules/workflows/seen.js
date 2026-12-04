// @ts-check
// When a finished task counts as seen: once you leave it, not when you open it.
import { isViewing } from './sections.js'
import { CHANNELS } from './channels.js'

/** @typedef {import('./runs.js').FinishedRun} FinishedRun */

/**
 * @param {Pick<FinishedRun, 'issue' | 'at'>} a
 * @param {Pick<FinishedRun, 'issue' | 'at'>} b
 */
const same = (a, b) => a.issue === b.issue && a.at === b.at

/**
 * Tracks the finished task you are looking at that you had not seen, and the ones you left whose
 * seen mark is not saved yet. `invoke` saves a mark (mark-seen) and resolves to the new board,
 * which `onSaved` gets. A save that fails keeps the task to save again on the next change.
 * @param {import('./channels.js').Invoke} invoke
 * @param {(board: unknown) => void} onSaved
 */
export function seenTracker(invoke, onSaved) {
  /** @type {FinishedRun | null} */
  let viewing = null
  /** @type {FinishedRun[]} */
  let left = []
  let saving = false
  /** @returns {Promise<void> | undefined} */
  const save = () => {
    if (saving || left.length === 0) return
    const entry = left[0]
    saving = true
    return invoke(CHANNELS.MARK_SEEN, { issue: entry.issue, at: entry.at }).then(
      (board) => {
        saving = false
        left = left.filter((other) => !same(other, entry))
        onSaved(board)
        return save()
      },
      () => {
        // Kept in `left`: the next change of page tries again.
        saving = false
      }
    )
  }
  const leave = () => {
    if (viewing && !left.some((other) => same(other, /** @type {FinishedRun} */ (viewing))))
      left = [...left, viewing]
    viewing = null
    return save()
  }
  return {
    /**
     * Whether `entry` is the unseen task being looked at now.
     * @param {FinishedRun} entry
     */
    isViewing: (entry) => Boolean(viewing && same(viewing, entry)),
    /**
     * Starts looking at a finished task; one already seen needs nothing.
     * @param {FinishedRun} entry
     */
    view(entry) {
      if (entry.seenAt !== null || (viewing && same(viewing, entry))) return
      if (viewing) leave()
      viewing = entry
    },
    /**
     * After the page changes: a task you left is saved as seen (or saved again, after a failure).
     * @param {import('./page-state.js').PageState} state
     */
    update(state) {
      if (viewing && !isViewing(viewing, state)) return leave()
      return save()
    },
    /** The page goes away: whatever you were looking at counts as seen. */
    leave
  }
}
