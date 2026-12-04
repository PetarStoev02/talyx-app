// @ts-check
import { useEffect, useRef } from 'react'
import { hostChat, sendUnsent } from '../live.js'
import { noteSendFailures, setBoard } from '../page-state.js'

/**
 * Once the board is read: the briefs still unsent (a run queued before tasks ran side by side, or a
 * send cut off when Talyx quit) go to Talyx. Once only, so a failing send is not retried every
 * check; those runs offer Send and Copy.
 * @param {import('../channels.js').Invoke} invoke
 * @param {import('../page-state.js').Board | null} board
 */
export function useBriefsOnOpen(invoke, board) {
  const done = useRef(false)
  useEffect(() => {
    if (!board || done.current || !hostChat()) return
    done.current = true
    sendUnsent(invoke, board).then(({ board: after, sendFailures }) => {
      if (after && after !== board) setBoard(after)
      noteSendFailures(sendFailures)
    })
  }, [invoke, board])
}
