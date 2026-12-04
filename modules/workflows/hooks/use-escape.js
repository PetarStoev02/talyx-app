// @ts-check
import { useEffect } from 'react'
import { useLatest } from './use-latest.js'

/**
 * While `active`, Escape anywhere in the window calls `onEscape`. The listener follows `active`
 * only, so an inline `onEscape` does not re-attach it on every render.
 * @param {boolean} active
 * @param {() => void} onEscape
 */
export function useEscape(active, onEscape) {
  const latest = useLatest(onEscape)
  useEffect(() => {
    if (!active) return
    const press = (/** @type {KeyboardEvent} */ event) => {
      if (event.key === 'Escape') latest.current()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [active, latest])
}
