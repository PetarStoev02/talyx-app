// @ts-check
import { useEffect, useRef } from 'react'

/**
 * One timeout at a time: `start` replaces the pending one, and `cancel` drops it, as unmounting
 * does.
 */
export function usePendingTimeout() {
  const timer = useRef(/** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined))
  useEffect(() => () => clearTimeout(timer.current), [])
  return {
    /**
     * @param {() => void} run
     * @param {number} ms
     */
    start: (run, ms) => {
      clearTimeout(timer.current)
      timer.current = setTimeout(run, ms)
    },
    cancel: () => clearTimeout(timer.current)
  }
}
