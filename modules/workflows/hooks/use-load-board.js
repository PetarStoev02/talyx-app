// @ts-check
import { useEffect } from 'react'
import { loadBoard } from '../page-state.js'

/** Reads the board once per `invoke`; the page, the sidebar and Background share the one read. */
/** @param {import('../channels.js').Invoke} invoke */
export function useLoadBoard(invoke) {
  useEffect(() => void loadBoard(invoke), [invoke])
}
