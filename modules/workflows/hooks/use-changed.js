// @ts-check
import { useState } from 'react'

const UNSEEN = Symbol('unseen')

/**
 * Whether `value` differs from the first value seen while `active` (once a run's status is in):
 * what was already there when a view opened is not a change, so it does not animate.
 * @param {unknown} value
 * @param {boolean} active
 */
export function useChanged(value, active) {
  const [first, setFirst] = useState(/** @type {unknown} */ (active ? value : UNSEEN))
  const [moved, setMoved] = useState(false)
  // React's adjust-state-while-rendering: the first active value is kept from this render on, and
  // once it has changed, every later value counts as a change, a return to the first included.
  if (active && first === UNSEEN) setFirst(value)
  const changed = active && first !== UNSEEN && value !== first
  if (changed && !moved) setMoved(true)
  return moved || changed
}
