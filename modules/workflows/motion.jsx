// @ts-check
import { useRef, useState } from 'react'
import { useTimeout } from './hooks/use-timeout.js'

// The longest closing transition: Talyx's --duration-move. As Talyx's useStayMounted.
const CLOSE_MS = 200

/**
 * True while `open`, and for CLOSE_MS after it turns false, so a closing part can animate out.
 * @param {boolean} open
 */
export function useStayMounted(open) {
  const [gone, setGone] = useState(!open)
  // Opening again cancels a close in progress (adjusted while rendering, not in an effect).
  if (open && gone) setGone(false)
  useTimeout(!open, CLOSE_MS, () => setGone(true))
  return open || !gone
}

/**
 * What was last there, so a closing part keeps showing it; a ref, as values here are new each render.
 * @template T
 * @param {T | null | undefined | false} value
 * @returns {T | null}
 */
export function useLastValue(value) {
  const last = useRef(value || null)
  /* eslint-disable react-hooks/refs -- state here would loop, as the value is new each render */
  if (value) last.current = value
  return value || last.current
  /* eslint-enable react-hooks/refs */
}

/**
 * Opens and closes by height (style.css `.wf-reveal`), as Talyx's Reveal: shown while `value` is
 * set, with `children` given the value; while closing it keeps the last one. A part that starts
 * open takes `className="wf-reveal-no-appear"`, so the page does not grow in on load.
 * @template T
 * @param {{ value: T | null | undefined | false, className?: string,
 *   children: (value: T) => React.ReactNode }} props
 */
export function Reveal({ value, className, children }) {
  const open = Boolean(value)
  const mounted = useStayMounted(open)
  const shown = useLastValue(value)
  if (!mounted || !shown) return null
  return (
    <div data-open={open} inert={!open} className={`wf-reveal ${className ?? ''}`}>
      {children(shown)}
    </div>
  )
}
