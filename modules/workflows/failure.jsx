// @ts-check
/**
 * Something that failed, said one way everywhere, as Talyx's chat says it: what failed in the
 * error color with Try again inline, then what to do or the detail, muted.
 * @param {{ title: React.ReactNode, notes?: (string | null | undefined)[], onRetry?: () => void }} props
 */
export function Failure({ title, notes = [], onRetry }) {
  return (
    <div className="wf-failure" role="alert">
      <p className="wf-error">
        {title}
        {onRetry && (
          <>
            {' '}
            <button type="button" className="wf-link" onClick={onRetry}>
              Try again
            </button>
          </>
        )}
      </p>
      {notes.filter(Boolean).map((note) => (
        <p key={note} className="wf-note wf-failure-note">
          {note}
        </p>
      ))}
    </div>
  )
}

// store.js never overwrites a damaged workflows.json, and says so with the file's path.
const DAMAGED = /workflows\.json is damaged/

/**
 * Why the board could not be read: a damaged file says how to recover, never to delete it.
 * @param {string} message
 */
export function boardFailure(message) {
  if (DAMAGED.test(message))
    return {
      title: 'Talyx could not read your saved workflows.',
      notes: [
        'The file was left untouched. Restore workflows.json from a backup, then try again.',
        message
      ]
    }
  return { title: 'Talyx could not load your workflows.', notes: [message] }
}
