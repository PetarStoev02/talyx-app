// @ts-check
// Where a popover (a menu, a tooltip) opens beside its trigger, in the window's coordinates: it is
// drawn in the top layer, so no scroller or container clips it.

// Kept clear of the window's edges, in px.
const EDGE = 8
// Between the trigger and the popover, in px.
const GAP = 4
// A menu's list scrolls past this height, in px.
const LIST_MAX = 320

/**
 * Under the trigger, or over it when there is more room above and too little below; its left edge
 * at the trigger's, moved in to stay inside the window. `trigger` is a DOMRect-like box, `popover`
 * its measured { width, height }, `view` the window's { width, height }. The list's height is cut
 * to the room it has.
 * @param {{ top: number, bottom: number, left: number }} trigger
 * @param {{ width: number, height: number }} popover
 * @param {{ width: number, height: number }} view
 */
export function placePopover(trigger, popover, view) {
  const below = view.height - trigger.bottom - GAP
  const above = trigger.top - GAP
  const up = popover.height > below - EDGE && above > below
  const room = (up ? above : below) - EDGE
  const left = Math.max(EDGE, Math.min(trigger.left, view.width - popover.width - EDGE))
  return {
    up,
    left,
    top: up ? null : trigger.bottom + GAP,
    bottom: up ? view.height - trigger.top + GAP : null,
    maxHeight: Math.max(0, Math.min(LIST_MAX, room))
  }
}
