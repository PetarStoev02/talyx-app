// @ts-check
import { useEffect } from 'react'

/**
 * Focus moves to `ref`'s element each time `open` turns true.
 * @param {boolean} open
 * @param {import('react').RefObject<HTMLElement | null>} ref
 */
export function useFocusOnOpen(open, ref) {
  useEffect(() => {
    if (open) ref.current?.focus()
  }, [open, ref])
}
