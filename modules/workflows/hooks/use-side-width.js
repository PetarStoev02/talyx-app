// @ts-check
import { useEffect, useRef } from 'react'
import { observeResize } from './observe-resize.js'

/**
 * Keeps the header's two sides as wide as its actions (--wf-head-side), so the pill stays in the
 * middle of its half and shortens with an ellipsis before it moves.
 * @param {boolean} hasSide
 */
export function useSideWidth(hasSide) {
  const headRef = useRef(/** @type {HTMLElement | null} */ (null))
  const sideRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  useEffect(() => {
    // Actions come and go (a task opening hides Tasks | Edit): the sides follow them.
    if (!sideRef.current) {
      headRef.current?.style.removeProperty('--wf-head-side')
      return
    }
    // Checked above; this effect runs again when the actions come or go.
    const side = () => /** @type {HTMLDivElement} */ (sideRef.current)
    return observeResize(side(), () =>
      headRef.current?.style.setProperty('--wf-head-side', `${side().offsetWidth}px`)
    )
  }, [hasSide])
  return { headRef, sideRef }
}
