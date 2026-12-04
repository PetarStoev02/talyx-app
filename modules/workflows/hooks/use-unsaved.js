// @ts-check
import { useEffect } from 'react'

/**
 * Tells Talyx, through `report`, whether this view holds something not yet saved, and that it
 * holds nothing once closed, so leaving asks first only while there is something to lose.
 * @param {boolean} unsaved
 * @param {(unsaved: boolean) => void} report page-state's setter for this view's flag
 */
export function useUnsaved(unsaved, report) {
  useEffect(() => report(unsaved), [unsaved, report])
  useEffect(() => () => report(false), [report])
}
