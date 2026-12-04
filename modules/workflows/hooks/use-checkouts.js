// @ts-check
import { useEffect, useEffectEvent, useState } from 'react'
import { CHANNELS } from '../channels.js'

/**
 * A folder to start a repo's tasks in: its path and how it is shown (main's folderOption).
 * @typedef {{ path: string, label: string }} FolderOption
 */
/**
 * The checkouts main found for a repo (CHANNELS.CHECKOUTS): on their way, found, or why not.
 * @typedef {{ state: 'loading' } | { state: 'ready', options: FolderOption[] }
 *   | { state: 'failed', message: string }} Checkouts
 */

/**
 * The checkouts main finds for `repo`, read again when it changes; the first one found goes to
 * `onFirst`.
 * @param {import('../channels.js').Invoke} invoke
 * @param {string} repo
 * @param {(first: FolderOption | undefined) => void} onFirst
 */
export function useCheckouts(invoke, repo, onFirst) {
  const [found, setFound] = useState(/** @type {Checkouts} */ ({ state: 'loading' }))
  // An effect event: a new onFirst each render must not read the checkouts again.
  const chooseFirst = useEffectEvent(
    /** @param {FolderOption | undefined} option */ (option) => onFirst(option)
  )
  useEffect(() => {
    // Another repo chosen while one is read: the old answer never lands.
    let live = true
    invoke(CHANNELS.CHECKOUTS, { repo }).then(
      (value) => {
        if (!live) return
        const options = /** @type {FolderOption[]} */ (value)
        setFound({ state: 'ready', options })
        chooseFirst(options[0])
      },
      (error) => live && setFound({ state: 'failed', message: error.message })
    )
    return () => {
      live = false
    }
  }, [invoke, repo])
  return found
}
