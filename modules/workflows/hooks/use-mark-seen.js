// @ts-check
import { useEffect, useEffectEvent } from 'react'
import { viewFinished } from '../page-state.js'

/**
 * A task that finished while open is looked at from then on, so leaving it marks it seen. Checked
 * when the open result changes and when its panel is hidden or shown.
 * @param {import('../channels.js').Invoke} invoke
 * @param {import('../runs.js').FinishedRun | null} result
 * @param {boolean} panelHidden
 */
export function useMarkSeen(invoke, result, panelHidden) {
  const markSeen = useEffectEvent(() => {
    if (result) viewFinished(invoke, result)
  })
  useEffect(() => markSeen(), [result?.issue, result?.at, panelHidden])
}
