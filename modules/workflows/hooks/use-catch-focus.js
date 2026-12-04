// @ts-check
import { useEffect } from 'react'

/**
 * On mount, `ref`'s element takes focus when focus has fallen to the page.
 * @param {import('react').RefObject<HTMLElement | null>} ref
 */
export function useCatchFocus(ref) {
  useEffect(() => {
    if (document.activeElement === document.body) ref.current?.focus()
  }, [ref])
}
