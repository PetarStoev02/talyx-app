// @ts-check
import { useEffect, useState } from 'react'

const TICK_MS = 1000

/**
 * The time now, again every second while `on`, for a clock that counts up during a test run.
 * @param {boolean} on
 */
export function useTicking(on) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const timer = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(timer)
  }, [on])
  return now
}
