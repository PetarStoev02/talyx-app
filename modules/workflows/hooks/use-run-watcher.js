// @ts-check
import { useEffect, useRef } from 'react'
import {
  checkStatuses,
  finishRuns,
  finishedRuns,
  handOnRuns,
  hostChat,
  syncRoutines
} from '../live.js'
import {
  clearSendFailure,
  noteChecks,
  noteSendFailures,
  reloadBoard,
  setBoard,
  setStatuses,
  usePageState
} from '../page-state.js'
import { useBriefsOnOpen } from './use-briefs-on-open.js'

// The thread and the chats are read on this computer, so often is cheap: a step the thread posts
// shows within seconds. GitHub is asked less often (live.js).
const WATCH_MS = 5_000

/** @typedef {import('../status.js').PageStatus} PageStatus */

/**
 * While Background is mounted (or, in older Talyx, the page is open): reads every sent run's
 * status from the bots' replies and its T3 Code thread, now and every 5s, hands each run whose bot finished its steps
 * to the next bot, and takes every merged, done or stopped run off the list.
 * @param {import('../channels.js').Invoke} invoke
 * @param {import('../page-state.js').Board | null} board
 */
export function useRunWatcher(invoke, board) {
  // Kept across board changes, so a new board does not briefly resume a routine waiting on you.
  const lastStatuses = useRef(/** @type {Record<string, PageStatus>} */ ({}))
  useBriefsOnOpen(invoke, board)
  // Try again after a failed check runs one now.
  const checkNow = useRef(/** @type {(() => Promise<void>) | null} */ (null))
  const { checkAsked } = usePageState()
  useEffect(() => {
    if (checkAsked > 0) checkNow.current?.()
  }, [checkAsked])
  useEffect(() => {
    if (!board || !hostChat()) return
    let live = true
    let checking = false
    const check = async () => {
      if (checking) return
      checking = true
      try {
        await checkOnce()
      } finally {
        checking = false
      }
    }
    const syncAll = (/** @type {Record<string, PageStatus>} */ statuses) =>
      syncRoutines(invoke, board.runs, statuses).then(
        (synced) => live && noteChecks({ routinesFailed: !synced }),
        () => live && noteChecks({ routinesFailed: true })
      )
    const checkOnce = async () => {
      // A failed read keeps the last statuses on screen, and says since when; the next one tries
      // again. First, and not awaited: the routines follow the board even when reading the chats
      // fails or hangs, and an engine that hangs never holds up the statuses. Last check's
      // statuses say which runs wait on you.
      syncAll(lastStatuses.current)
      const read = await checkStatuses(board.runs, invoke, lastStatuses.current).catch(() => null)
      if (!live) return
      noteChecks(
        read && !read.failed ? { readFailed: false, readAt: Date.now() } : { readFailed: true }
      )
      if (!read) return
      const { statuses } = read
      lastStatuses.current = statuses
      setStatuses(statuses)
      // Again with this check's statuses (skipped when nothing changed), so a run that just
      // started waiting on you pauses its routine now, not a check later.
      syncAll(statuses)
      const handed = await handOnRuns(invoke, board, read.handOffs)
      if (!live) return
      noteSendFailures(handed.sendFailures)
      for (const tag of handed.handed) clearSendFailure(tag)
      // The board with the stretches handed: the next check reads it, so none is handed twice.
      if (handed.board) setBoard(handed.board)
      const finished = finishedRuns(statuses, board.runs)
      if (finished.length === 0) return noteChecks({ finishFailed: false, finishReason: null })
      // Taking one off can fail (the file is busy, or you removed it first): it stays for the next
      // check, and when none left, the board on screen stays, as it is newer than this check's.
      const { board: after, failed, reason } = await finishRuns(invoke, finished)
      if (live) noteChecks({ finishFailed: failed, finishReason: reason })
      if (!after) return
      // The board changed meanwhile (a Start, a Remove), so neither is the newest: read it again.
      if (live) setBoard(after)
      else await reloadBoard(invoke)
    }
    checkNow.current = check
    check()
    const timer = setInterval(check, WATCH_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [invoke, board])
}
