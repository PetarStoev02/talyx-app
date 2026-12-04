// @ts-check
import { useState } from 'react'

const STEP_PX = 16
const STORAGE_KEY = 'workflows.columns'

/**
 * Column widths the user dragged, remembered in this browser. Storage can be missing or refuse
 * (private windows), so the defaults from the CSS stand in for anything not saved.
 */
/** @typedef {Record<string, number>} ColumnWidths */

export function useColumnWidths() {
  const [widths, setWidths] = useState(readWidths)
  // The page panels and the editor share the stored widths, so each write starts from what is saved.
  /** @param {(widths: ColumnWidths) => ColumnWidths} change */
  const store = (change) => {
    const next = change({ ...widths, ...readWidths() })
    setWidths(next)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Not remembered across sessions; the column still keeps its width now.
    }
  }
  /**
   * @param {string} column
   * @param {number} px
   */
  const setWidth = (column, px) => store((all) => ({ ...all, [column]: Math.round(px) }))
  /** @param {string} column */
  const reset = (column) => store(({ [column]: _dropped, ...rest }) => rest)
  return { widths, setWidth, reset }
}

/** @returns {ColumnWidths} */
function readWidths() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return saved && typeof saved === 'object' ? saved : {}
  } catch {
    return {}
  }
}

/**
 * The CSS variables a layout reads its column widths from, for the widths that were set.
 * @param {ColumnWidths} widths
 * @param {Record<string, string>} names column to CSS variable
 * @returns {React.CSSProperties}
 */
export function widthVars(widths, names) {
  return Object.fromEntries(
    Object.entries(names)
      .filter(([column]) => Number.isFinite(widths[column]))
      .map(([column, variable]) => [variable, `${widths[column]}px`])
  )
}

/**
 * The line between two columns: drag it, or focus it and press the arrow keys, to resize the
 * column on its `side`; a double click puts it back. Moving right widens a column on the left.
 * @param {{
 *   label: string,
 *   side: 'left' | 'right',
 *   columnRef: React.RefObject<HTMLElement | null>,
 *   min: number,
 *   max: number | (() => number),
 *   onWidth: (px: number) => void,
 *   onReset: () => void
 * }} props
 */
export function ResizeHandle({ label, side, columnRef, min, max, onWidth, onReset }) {
  const [dragging, setDragging] = useState(false)
  const width = () => columnRef.current?.getBoundingClientRect().width ?? min
  // `max` can be a function, for a limit that follows the page's width.
  const limit = () => (typeof max === 'function' ? max() : max)
  const clamp = (/** @type {number} */ px) => Math.min(limit(), Math.max(min, px))
  const sign = side === 'left' ? 1 : -1
  /** @param {React.PointerEvent<HTMLDivElement>} event */
  const start = (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    const from = { x: event.clientX, width: width() }
    setDragging(true)
    const move = (/** @type {PointerEvent} */ moved) =>
      onWidth(clamp(from.width + sign * (moved.clientX - from.x)))
    const end = () => {
      setDragging(false)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  /** @param {React.KeyboardEvent<HTMLDivElement>} event */
  const key = (event) => {
    /** @type {Record<string, number>} */
    const steps = { ArrowLeft: -STEP_PX, ArrowRight: STEP_PX }
    const step = steps[event.key]
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      onWidth(event.key === 'Home' ? min : limit())
    } else if (step) {
      event.preventDefault()
      onWidth(clamp(width() + sign * step * (event.shiftKey ? 4 : 1)))
    }
  }
  return (
    <div
      className="wf-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={Math.round(limit())}
      // eslint-disable-next-line react-hooks/refs -- the width lives in the DOM, so it is read at render
      aria-valuenow={Math.round(width())}
      tabIndex={0}
      data-dragging={dragging || undefined}
      onPointerDown={start}
      onKeyDown={key}
      onDoubleClick={onReset}
    />
  )
}
