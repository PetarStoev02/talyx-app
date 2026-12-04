// @ts-check
import { useEffect, useState } from 'react'
import { observeResize } from './observe-resize.js'

/**
 * On a narrow window the panel lies over the page, so it acts as a modal: the page behind is
 * inert (no tab stops, no clicks), and focus moves into the panel. Beside the page it is not.
 * True while it lies over the page.
 * @param {import('../panel.jsx').Panel | null} panel
 * @param {import('react').RefObject<HTMLDivElement | null>} panelRef
 * @param {import('react').RefObject<HTMLDivElement | null>} mainRef
 */
export function useOverlay(panel, panelRef, mainRef) {
  const open = Boolean(panel)
  const [over, setOver] = useState(false)
  useEffect(() => {
    const main = mainRef.current
    if (!open || !main) return
    const stop = observeResize(/** @type {HTMLElement} */ (main.parentElement), () => {
      // The panel is mounted while it is open.
      const element = /** @type {HTMLDivElement} */ (panelRef.current)
      const lies = getComputedStyle(element).position === 'absolute'
      main.inert = lies
      setOver(lies)
      // On its close, as Talyx's details panel: the content's first control may be an action.
      if (lies && !element.contains(document.activeElement))
        /** @type {HTMLElement | null} */ (element.querySelector('.wf-panel-close'))?.focus()
    })
    return () => {
      stop()
      main.inert = false
      setOver(false)
    }
  }, [open, panel?.label, panelRef, mainRef])
  return over
}
