// @ts-check
import { useEffect } from 'react'
import { useLatest } from './use-latest.js'

/**
 * While `active`, calls `onTimeout` once `ms` have passed; turning inactive or unmounting first
 * cancels it. The timer follows `active` and `ms` only, so an inline `onTimeout` does not restart it.
 * @param {boolean} active
 * @param {number} ms
 * @param {() => void} onTimeout
 */
export function useTimeout(active, ms, onTimeout) {
  const latest = useLatest(onTimeout)
  useEffect(() => {
    if (!active) return
    const timer = setTimeout(() => latest.current(), ms)
    return () => clearTimeout(timer)
  }, [active, ms, latest])
}
