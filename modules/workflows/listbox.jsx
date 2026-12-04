// @ts-check
import { useId, useRef, useState } from 'react'
import { useDismiss } from './hooks/use-dismiss.js'
import { useFocusOnOpen } from './hooks/use-focus-on-open.js'
import { useMenuPopover } from './hooks/use-menu-popover.js'
import { useScrollIntoView } from './hooks/use-scroll-into-view.js'
import { Icon } from './icons.jsx'
import { useLastValue, useStayMounted } from './motion.jsx'
import { placePopover } from './placement.js'

/**
 * @typedef {{
 *   value: string,
 *   label: string,
 *   mark?: React.ReactNode,
 *   disabled?: boolean,
 *   reason?: string | null
 * }} ListboxOption
 */

/**
 * A choice among options, drawn as Talyx's menus are (a rounded popover, a mark and a label per
 * row, a check on the current one, a disabled row muted with its reason), not the system's menu.
 * It is a listbox: the button opens it, the arrow keys move, Enter or Space picks, Escape and a
 * click outside close it, and focus goes back to the button.
 * @param {{
 *   label: string,
 *   value: string | null | undefined,
 *   options: ListboxOption[],
 *   onChange: (value: string) => void,
 *   placeholder?: string,
 *   describedBy?: string,
 *   buttonRef?: (element: HTMLButtonElement | null) => void,
 *   buttonId?: string,
 *   disabled?: boolean
 * }} props
 */
export function Listbox({
  label,
  value,
  options,
  onChange,
  placeholder,
  describedBy,
  buttonRef,
  buttonId,
  disabled = false
}) {
  const id = useId()
  const button = useRef(/** @type {HTMLButtonElement | null} */ (null))
  const list = useRef(/** @type {HTMLUListElement | null} */ (null))
  const menu = useRef(/** @type {HTMLDivElement | null} */ (null))
  // The button's box while open, in the window's coordinates.
  const [trigger, setTrigger] = useState(/** @type {DOMRect | null} */ (null))
  const [active, setActive] = useState(0)
  const chosen = options.find((option) => option.value === value)
  const open = trigger !== null
  // A closing menu stays where it was until it has faded (style.css `.wf-listbox-menu`).
  const mounted = useStayMounted(open)
  const placed = useLastValue(trigger)
  const size = useMenuPopover(menu, list, mounted, open)
  const at =
    placed &&
    placePopover(placed, size ?? { width: placed.width, height: 0 }, {
      width: window.innerWidth,
      height: window.innerHeight
    })
  const show = () => {
    // Only the button opens it, so the button is mounted.
    setTrigger(/** @type {HTMLButtonElement} */ (button.current).getBoundingClientRect())
    setActive(chosen ? options.indexOf(chosen) : 0)
  }
  const close = () => {
    setTrigger(null)
    button.current?.focus()
  }
  /** @param {ListboxOption} option */
  const choose = (option) => {
    if (option.disabled) return
    onChange(option.value)
    close()
  }
  // Every way out puts focus back on the button, as Escape does.
  useDismiss(open, [button, list], close)
  useFocusOnOpen(open, list)
  // The menu scrolls, so the row the keys are on stays in sight.
  useScrollIntoView(open, `${id}-${active}`)
  /** @param {number} step */
  const move = (step) => setActive((at) => nextEnabled(options, at, step))
  /** @param {React.KeyboardEvent<HTMLUListElement>} event */
  const listKey = (event) => {
    /** @type {Record<string, () => void>} */
    const keys = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      Home: () => setActive(nextEnabled(options, -1, 1)),
      End: () => setActive(nextEnabled(options, options.length, -1)),
      Enter: () => choose(options[active]),
      ' ': () => choose(options[active]),
      Escape: close
    }
    if (event.key === 'Tab') return close()
    if (!keys[event.key]) return
    event.preventDefault()
    keys[event.key]()
  }
  /** @param {React.KeyboardEvent<HTMLButtonElement>} event */
  const buttonKey = (event) => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return
    event.preventDefault()
    show()
  }
  return (
    <span className="wf-listbox">
      <button
        type="button"
        ref={(element) => {
          button.current = element
          if (buttonRef) buttonRef(element)
        }}
        id={buttonId}
        className="wf-listbox-button"
        disabled={disabled}
        aria-labelledby={`${id}-name ${id}-value`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-describedby={describedBy}
        onClick={() => (open ? close() : show())}
        onKeyDown={buttonKey}
      >
        {/* Its name is the field's, then the choice, wherever the field's label is. */}
        <span id={`${id}-name`} hidden>
          {label}
        </span>
        {chosen?.mark}
        <span id={`${id}-value`} className="wf-listbox-value">
          {chosen?.label ?? placeholder}
        </span>
        <Icon name="chevron-down" />
      </button>
      {mounted && at && (
        // The popover draws the surface and shadow; the list in it scrolls, faded at its edges.
        <div
          ref={menu}
          popover="manual"
          className="wf-listbox-menu"
          data-open={open}
          data-up={at.up || undefined}
          inert={!open}
          style={{
            top: at.top ?? 'auto',
            bottom: at.bottom ?? 'auto',
            left: at.left,
            minWidth: placed.width
          }}
        >
          <ul
            id={`${id}-list`}
            ref={list}
            style={{ maxHeight: at.maxHeight }}
            role="listbox"
            aria-label={label}
            tabIndex={-1}
            aria-activedescendant={`${id}-${active}`}
            onKeyDown={listKey}
          >
            {options.map((option, index) => (
              <li
                key={option.value}
                id={`${id}-${index}`}
                role="option"
                aria-selected={option === chosen}
                aria-disabled={option.disabled || undefined}
                data-active={index === active || undefined}
                onPointerMove={() => !option.disabled && setActive(index)}
                onClick={(event) => {
                  // Inside a <label>, a click would also press the button and open the menu again.
                  event.preventDefault()
                  choose(option)
                }}
              >
                <span className="wf-listbox-mark">{option.mark}</span>
                <span className="wf-listbox-text">
                  <span>{option.label}</span>
                  {option.reason && <span className="wf-listbox-reason">{option.reason}</span>}
                </span>
                <span className="wf-listbox-check">
                  {option === chosen && <Icon name="check" />}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </span>
  )
}

/**
 * The next option that can be picked from `at`, by `step`; stays put at either end.
 * @param {ListboxOption[]} options
 * @param {number} at
 * @param {number} step
 */
function nextEnabled(options, at, step) {
  for (let index = at + step; index >= 0 && index < options.length; index += step)
    if (!options[index].disabled) return index
  return Math.min(Math.max(at, 0), options.length - 1)
}
