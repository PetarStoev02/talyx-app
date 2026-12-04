// @ts-check
import { useLayoutEffect, useState } from 'react'

/**
 * Shows the tip in the top layer while `box` is set, so no scroller clips it, and hides it after;
 * returns its size once shown, to keep it in the window.
 * @param {import('react').RefObject<HTMLElement | null>} tip
 * @param {DOMRect | null} box
 */
export function useTipPopover(tip, box) {
  const [size, setSize] = useState(/** @type {{ width: number, height: number } | null} */ (null))
  useLayoutEffect(() => {
    const element = tip.current
    if (!element?.showPopover) return
    const shown = element.matches(':popover-open')
    if (box && !shown) element.showPopover()
    if (!box && shown) element.hidePopover()
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the size exists once shown, read before paint
    if (box) setSize({ width: element.offsetWidth, height: element.offsetHeight })
  }, [tip, box])
  return size
}
