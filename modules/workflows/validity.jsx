// @ts-check
import { useRef } from 'react'
import { useCutShort } from './hooks/use-cut-short.js'
import { counted } from './status.js'
import { useTip } from './tip.jsx'

/**
 * Ready, or every problem spelled out: none of them hides in a tooltip.
 * @param {{ problems: string[], steps: number }} props
 */
export function Validity({ problems, steps }) {
  if (problems.length === 0) return <Ready steps={steps} />
  return (
    <div className="wf-status wf-status-problems">
      <p>
        <span className="wf-dot wf-dot-problem" aria-hidden="true" />
        {problems.length === 1
          ? 'One thing to fix before it can run'
          : `${problems.length} things to fix before it can run`}
      </p>
      <ul>
        {problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Ready to run, on one line beside the zoom. Cut short on a narrow canvas, it takes a tab stop and
 * shows all of it in a tip on hover and keyboard focus; whole, it is plain text.
 * @param {{ steps: number }} props
 */
function Ready({ steps }) {
  const text = `Ready to run · ${counted(steps, 'step')} after the start, every path ends`
  const { id, trigger, tip } = useTip(text)
  const pill = useRef(/** @type {HTMLParagraphElement | null} */ (null))
  const cut = useCutShort(pill, text)
  return (
    <>
      <p
        ref={pill}
        className="wf-status"
        tabIndex={cut ? 0 : undefined}
        aria-describedby={cut ? id : undefined}
        {...(cut ? trigger : {})}
      >
        <span className="wf-dot wf-dot-ok" aria-hidden="true" />
        {text}
      </p>
      {cut && tip}
    </>
  )
}
