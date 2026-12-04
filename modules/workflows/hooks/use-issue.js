// @ts-check
import { useEffect, useState } from 'react'
import { CHANNELS } from '../channels.js'

/**
 * @typedef {{ key: string, state: 'ready', value: import('../github.js').IssueDetail }
 *   | { key: string, state: 'failed', message: string }} IssueRead
 */

/**
 * One issue's text and details, read from GitHub once per issue and on each retry.
 * @param {import('../channels.js').Invoke} invoke
 * @param {import('../github.js').Issue} issue
 */
export function useIssue(invoke, issue) {
  const [attempt, setAttempt] = useState(0)
  // Each answer carries the read it answers, so another issue or a retry shows loading until
  // its own answer comes.
  const key = `${issue.url} ${attempt}`
  const [detail, setDetail] = useState(/** @type {IssueRead | null} */ (null))
  useEffect(() => {
    invoke(CHANNELS.ISSUE, { repo: issue.repo, number: issue.number }).then(
      (value) =>
        setDetail({
          key,
          state: 'ready',
          value: /** @type {import('../github.js').IssueDetail} */ (value)
        }),
      (/** @type {Error} */ error) => setDetail({ key, state: 'failed', message: error.message })
    )
  }, [invoke, issue.repo, issue.number, key])
  /** @type {IssueRead | { state: 'loading' }} */
  const shown = detail?.key === key ? detail : { state: 'loading' }
  return { ...shown, retry: () => setAttempt(attempt + 1) }
}
