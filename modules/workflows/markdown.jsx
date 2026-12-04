// @ts-check
import { Children } from 'react'
import { checklistParts } from './checklist.js'

/**
 * GitHub's Markdown as React elements, never as raw HTML, so an issue cannot inject markup into
 * Talyx. Links open in the browser. Talyx's page loads no remote images, so each image becomes a
 * link to it.
 */
export const MARKDOWN = {
  disableParsingRawHTML: true,
  overrides: {
    a: { component: ExternalLink },
    img: { component: ImageLink },
    // Only a checklist makes an input (raw HTML is off): shown, never ticked from here.
    input: { component: TaskBox },
    li: { component: ListItem }
  }
}

/** @param {{ checked?: boolean }} props */
function TaskBox({ checked }) {
  return <input type="checkbox" checked={checked} disabled readOnly />
}

/**
 * A checklist item labels its box with its text, so the box is named; other items as they are.
 * @param {React.ComponentProps<'li'>} props
 */
function ListItem({ children, ...props }) {
  const parts = checklistParts(Children.toArray(children), TaskBox)
  if (!parts) return <li {...props}>{children}</li>
  return (
    <li {...props} className="wf-task-item">
      <label>
        {parts.box}
        {parts.label}
      </label>
      {parts.below}
    </li>
  )
}

/** @param {{ href?: string, children?: React.ReactNode }} props */
function ExternalLink({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  )
}

/** @param {{ src?: string, alt?: string }} props */
function ImageLink({ src, alt }) {
  return (
    <a href={src} target="_blank" rel="noreferrer">
      {alt ? `Image: ${alt}` : 'Image'}
    </a>
  )
}
