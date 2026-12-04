// @ts-check
import { useLayoutEffect, useState } from 'react'
import { observeResize } from './observe-resize.js'

// The page's width (rem) at and under which the editor is narrow; as style.css `.wf-pane-editor`.
const NARROW_REM = 58

/**
 * Whether the page is narrow: the editor then keeps the canvas and opens the rest over it.
 * @param {import('react').RefObject<HTMLElement | null>} ref
 */
export function useNarrow(ref) {
  const [narrow, setNarrow] = useState(false)
  useLayoutEffect(() => {
    const page = ref.current?.closest('.wf-root')
    if (!page) return
    return observeResize(page, () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
      setNarrow(page.clientWidth <= NARROW_REM * rem)
    })
  }, [ref])
  return narrow
}
