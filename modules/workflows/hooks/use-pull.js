// @ts-check
import { useEffect, useState } from 'react'
import { CHANNELS } from '../channels.js'

/**
 * A read from main, tagged with the read it answers.
 * @template T
 * @typedef {import('../page-state.js').Loadable<T> & { key: string }} TaggedRead
 */
/** @typedef {import('../github.js').Pull} Pull */

const PULL_REFRESH_MS = 30_000

/**
 * The run's PR from GitHub, read now and again every 30s; none until the bots name one.
 * @param {import('../channels.js').Invoke} invoke
 * @param {string} repo
 * @param {number | undefined} number
 */
export function usePull(invoke, repo, number) {
  // Try again reads it again.
  const [attempt, setAttempt] = useState(0)
  // Each answer carries the read it answers, so another PR or a retry shows loading until its
  // own answer comes.
  const key = `${repo}#${number} ${attempt}`
  const [pull, setPull] = useState(/** @type {TaggedRead<Pull> | null} */ (null))
  useEffect(() => {
    if (!number) return
    let live = true
    /** @param {(failed: TaggedRead<Pull> & { state: 'failed' }) => void} onFailure */
    const read = (onFailure) =>
      invoke(CHANNELS.PULL, { repo, number }).then(
        (value) => live && setPull({ key, state: 'ready', value: /** @type {Pull} */ (value) }),
        (error) => live && onFailure({ key, state: 'failed', message: error.message })
      )
    // One refresh that fails keeps the PR already read: the click reads GitHub again anyway.
    /** @param {TaggedRead<Pull>} failed */
    const keepLastRead = (failed) =>
      setPull((last) => (last?.key === key && last.state === 'ready' ? last : failed))
    read(setPull)
    // A run waits at Ready while GitHub moves on: checks finish or fail, commits arrive.
    const timer = setInterval(() => read(keepLastRead), PULL_REFRESH_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [invoke, repo, number, key])
  /** @type {{ state: 'none' } | { state: 'loading' } | TaggedRead<Pull>} */
  const shown = !number ? { state: 'none' } : pull?.key === key ? pull : { state: 'loading' }
  return { ...shown, retry: () => setAttempt(attempt + 1) }
}
