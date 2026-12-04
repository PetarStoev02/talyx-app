// @ts-check
import { useEffect } from 'react'

/**
 * The inspector lying over the canvas: focus moves to its close, unless already in it.
 * @param {boolean} over
 * @param {import('react').RefObject<HTMLElement | null>} inspectorRef
 * @param {string | null | undefined} shown What it shows (a block, a result): focus moves again when that changes.
 */
export function useOverInspector(over, inspectorRef, shown) {
  useEffect(() => {
    const panel = inspectorRef.current
    if (!over || !panel || panel.contains(document.activeElement)) return
    const close = /** @type {HTMLElement | null} */ (
      panel.querySelector('.wf-panel-close, .wf-result-close')
    )
    close?.focus()
  }, [over, inspectorRef, shown])
}
