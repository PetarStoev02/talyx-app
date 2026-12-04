// @ts-check
import { useEffect } from 'react'
import { loadIssues } from '../page-state.js'

/** Reads the Inbox's issues once per `invoke`; the sidebar's count and the Inbox share the read. */
/** @param {import('../channels.js').Invoke} invoke */
export function useLoadIssues(invoke) {
  useEffect(() => void loadIssues(invoke), [invoke])
}
