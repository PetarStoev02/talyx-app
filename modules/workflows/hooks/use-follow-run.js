// @ts-check
import { useEffect } from 'react'

/**
 * Follow the run: while on, the canvas brings the block at work into view each time the run moves
 * to another; at once, not gliding, when the user asked for less motion.
 * @param {boolean} on
 * @param {string | null} active The block at work.
 * @param {React.RefObject<HTMLElement | null>} canvas
 */
export function useFollowRun(on, active, canvas) {
  useEffect(() => {
    if (!on || !active) return
    const node = canvas.current?.querySelector(`.wf-node[data-block="${CSS.escape(active)}"]`)
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    node?.scrollIntoView({ block: 'center', inline: 'center', behavior: still ? 'auto' : 'smooth' })
  }, [on, active, canvas])
}
