// @ts-check
import { useEffect, useState } from 'react'
import { CHANNELS } from '../channels.js'

/**
 * @template T
 * @typedef {import('./use-pull.js').TaggedRead<T>} TaggedRead
 */
/** @typedef {import('../github.js').Criterion} Criterion */

/**
 * The issue's acceptance criteria, read from GitHub once per issue and on each retry.
 * @param {import('../channels.js').Invoke} invoke
 * @param {string} repo
 * @param {number} number
 */
export function useCriteria(invoke, repo, number) {
  const [attempt, setAttempt] = useState(0)
  // Tagged with its read, as in usePull.
  const key = `${repo}#${number} ${attempt}`
  const [criteria, setCriteria] = useState(/** @type {TaggedRead<Criterion[]> | null} */ (null))
  useEffect(() => {
    let live = true
    invoke(CHANNELS.ISSUE, { repo, number }).then(
      (issue) =>
        live &&
        setCriteria({
          key,
          state: 'ready',
          value: /** @type {import('../github.js').IssueDetail} */ (issue).criteria
        }),
      (error) => live && setCriteria({ key, state: 'failed', message: error.message })
    )
    return () => {
      live = false
    }
  }, [invoke, repo, number, key])
  /** @type {{ state: 'loading' } | TaggedRead<Criterion[]>} */
  const shown = criteria?.key === key ? criteria : { state: 'loading' }
  return { ...shown, retry: () => setAttempt(attempt + 1) }
}
