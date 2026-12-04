// @ts-check
import { useEffect } from 'react'

/**
 * Hands Talyx how many tasks wait on you, for the mark on the Workflows button in its dock.
 * @param {(count: number) => void} setNeedsYou
 * @param {number} waiting
 */
export function useReportWaiting(setNeedsYou, waiting) {
  useEffect(() => setNeedsYou(waiting), [setNeedsYou, waiting])
}
