// @ts-check
import { useEffect, useState } from 'react'
import { observeResize } from './observe-resize.js'

/**
 * Whether the element's text is cut short (wider than its box): measured now, on each resize, and
 * again when `text` changes.
 * @param {import('react').RefObject<HTMLElement | null>} ref
 * @param {string} text
 */
export function useCutShort(ref, text) {
  const [cut, setCut] = useState(false)
  useEffect(() => {
    // Effects run once the element is mounted, so the ref is set.
    const element = /** @type {HTMLElement} */ (ref.current)
    return observeResize(element, () => setCut(element.scrollWidth > element.clientWidth))
  }, [ref, text])
  return cut
}
