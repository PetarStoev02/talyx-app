// @ts-check
import { useId, useRef, useState } from 'react'
import { usePendingTimeout } from './hooks/use-pending-timeout.js'
import { useTipPopover } from './hooks/use-tip-popover.js'
import { Icon } from './icons.jsx'
import { placePopover } from './placement.js'

// As Talyx's IconButton tooltip: a pointer rests this long first; keyboard focus shows it at once.
const TIP_DELAY_MS = 300

/**
 * A tooltip, as Talyx's: dark, rounded, under its control, on hover and on keyboard focus, gone on
 * a press, Escape or leaving. Spread `trigger` on the control and render `tip` beside it; `id`
 * names the tip, for the control's aria-describedby. The tip stays in the page while hidden, so a
 * description pointing at it always reads.
 * @param {React.ReactNode} content
 */
export function useTip(content) {
  const id = useId()
  const tip = useRef(/** @type {HTMLSpanElement | null} */ (null))
  const timer = usePendingTimeout()
  // The control's box while the tip shows, in the window's coordinates.
  const [box, setBox] = useState(/** @type {DOMRect | null} */ (null))
  const size = useTipPopover(tip, box)
  /**
   * @param {Element} element
   * @param {number} delay
   */
  const show = (element, delay) => timer.start(() => setBox(element.getBoundingClientRect()), delay)
  const hide = () => {
    timer.cancel()
    setBox(null)
  }
  const at =
    box &&
    placePopover(box, size ?? { width: 0, height: 0 }, {
      width: window.innerWidth,
      height: window.innerHeight
    })
  return {
    id,
    trigger: {
      onPointerEnter: (/** @type {React.PointerEvent<Element>} */ event) =>
        show(event.currentTarget, TIP_DELAY_MS),
      onPointerLeave: hide,
      onPointerDown: hide,
      onFocus: (/** @type {React.FocusEvent<Element>} */ event) =>
        event.currentTarget.matches(':focus-visible') && show(event.currentTarget, 0),
      onBlur: hide,
      onKeyDown: (/** @type {React.KeyboardEvent} */ event) => event.key === 'Escape' && hide()
    },
    tip: (
      <span
        ref={tip}
        id={id}
        role="tooltip"
        popover="manual"
        className="wf-tip"
        style={
          at ? { top: at.top ?? 'auto', bottom: at.bottom ?? 'auto', left: at.left } : undefined
        }
      >
        {content}
      </span>
    )
  }
}

/**
 * A round icon button named by its tooltip (and, for screen readers, its label), as Talyx's.
 * @param {React.ComponentProps<'button'> & { icon: string, label: string, shortcut?: string }} props
 */
export function IconButton({ icon, label, shortcut, disabled = false, onClick, ...props }) {
  const { trigger, tip } = useTip(
    <>
      {label}
      {shortcut && <kbd>{shortcut}</kbd>}
    </>
  )
  return (
    <>
      {/* Unavailable, it stays focusable (aria-disabled), so focus is not lost on Undo's last step
          and its tip still closes when the pointer leaves. */}
      <button
        type="button"
        className="wf-icon-button"
        aria-label={label}
        aria-disabled={disabled || undefined}
        onClick={disabled ? undefined : onClick}
        {...props}
        {...trigger}
      >
        <Icon name={icon} />
      </button>
      {tip}
    </>
  )
}
