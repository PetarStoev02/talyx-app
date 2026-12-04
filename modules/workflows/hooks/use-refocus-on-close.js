// @ts-check
import { useEffect, useRef } from 'react'

/**
 * When `open` turns false and focus has fallen to the page, `ref`'s element takes it. Only on
 * closing: a page that opens with nothing open keeps focus where it is.
 * @param {boolean | undefined} open
 * @param {import('react').RefObject<HTMLElement | null>} ref
 */
export function useRefocusOnClose(open, ref) {
  const shown = useRef(open)
  useEffect(() => {
    const closed = shown.current && open === false
    shown.current = open
    if (!closed) return
    // After returnFocus, which puts focus back on what opened the panel when it can.
    const timer = setTimeout(() => {
      if (!document.activeElement || document.activeElement === document.body) ref.current?.focus()
    })
    return () => clearTimeout(timer)
  }, [open, ref])
}
