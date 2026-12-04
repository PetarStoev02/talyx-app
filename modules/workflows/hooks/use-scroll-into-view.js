// @ts-check
import { useEffect } from 'react'

/**
 * While `open`, the element with `id` scrolls into sight, and again each time `id` changes.
 * @param {boolean} open
 * @param {string} id
 */
export function useScrollIntoView(open, id) {
  useEffect(() => {
    if (open) document.getElementById(id)?.scrollIntoView({ block: 'nearest' })
  }, [open, id])
}
