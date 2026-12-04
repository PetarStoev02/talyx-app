// @ts-check
import { useEffect, useState } from 'react'
import { CHANNELS } from '../channels.js'

/**
 * Owner pictures, asked for once the issues are in; until then each repo shows its initial.
 * @param {import('../github.js').Issue[]} issues
 * @param {import('../channels.js').Invoke} invoke
 */
export function useAvatars(issues, invoke) {
  const [avatars, setAvatars] = useState(/** @type {Record<string, string>} */ ({}))
  useEffect(() => {
    const owners = [...new Set(issues.map((issue) => issue.repo.split('/')[0]))]
    // Pictures are a nicety: if they fail, the initials stay.
    invoke(CHANNELS.AVATARS, owners).then(
      (found) => setAvatars(/** @type {Record<string, string>} */ (found)),
      () => {}
    )
  }, [issues, invoke])
  return avatars
}
