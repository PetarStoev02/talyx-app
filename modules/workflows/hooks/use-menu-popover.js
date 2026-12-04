// @ts-check
import { useLayoutEffect, useState } from 'react'

/**
 * Shows the menu in the top layer while `mounted`, so no scroller or panel clips it; returns its
 * size, measured while `open`, to place it in the window. The list is inside the menu.
 * @param {import('react').RefObject<HTMLElement | null>} menu
 * @param {import('react').RefObject<HTMLElement | null>} list
 * @param {boolean} mounted
 * @param {boolean} open
 */
export function useMenuPopover(menu, list, mounted, open) {
  const [size, setSize] = useState(/** @type {{ width: number, height: number } | null} */ (null))
  useLayoutEffect(() => {
    if (!mounted || !menu.current) return
    if (!menu.current.matches?.(':popover-open')) menu.current.showPopover?.()
    // The list is inside the menu, so it is mounted with it.
    const listed = /** @type {HTMLElement} */ (list.current)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the size exists once shown, read before paint
    if (open) setSize({ width: menu.current.offsetWidth, height: listed.scrollHeight })
  }, [menu, list, mounted, open])
  return size
}
