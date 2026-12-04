// @ts-check
import { useEffect, useEffectEvent } from 'react'

/**
 * Closes the open popover on a press outside `insides`, a scroll anywhere but in `insides[1]`, or
 * a resize: it is drawn where it was. `insides[1]` is the list, which scrolls its own options.
 * @param {boolean} open
 * @param {React.RefObject<HTMLElement | null>[]} insides the button, then the list
 * @param {() => void} onDismiss
 */
export function useDismiss(open, insides, onDismiss) {
  // Effect events read this render's insides and onDismiss, so the listeners stay put while open.
  const outside = useEffectEvent((/** @type {Event} */ event) => {
    const target = /** @type {Node | null} */ (event.target)
    if (!insides.some((inside) => inside.current?.contains(target))) onDismiss()
  })
  const outsideList = useEffectEvent((/** @type {Event} */ event) => {
    if (!insides[1].current?.contains(/** @type {Node | null} */ (event.target))) onDismiss()
  })
  const dismiss = useEffectEvent(() => onDismiss())
  useEffect(() => {
    if (!open) return
    const press = (/** @type {Event} */ event) => outside(event)
    const away = (/** @type {Event} */ event) => outsideList(event)
    const resize = () => dismiss()
    window.addEventListener('pointerdown', press)
    window.addEventListener('scroll', away, true)
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('pointerdown', press)
      window.removeEventListener('scroll', away, true)
      window.removeEventListener('resize', resize)
    }
  }, [open])
}
