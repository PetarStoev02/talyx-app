// @ts-check
import { Icon } from './icons.jsx'

/**
 * A place with nothing in it yet: what it is, and the one thing to do about it, if any. With an
 * icon it is centered, like Talyx's own empty pages.
 * @param {{ title: React.ReactNode, children?: React.ReactNode,
 *   action?: { label: string, onClick: () => void }, icon?: string, className?: string }} props
 */
export function EmptyState({ title, children, action, icon, className }) {
  return (
    <div className={`wf-empty-state ${icon ? 'wf-empty-centered' : ''} ${className ?? ''}`}>
      {icon && (
        <span className="wf-empty-icon">
          <Icon name={icon} />
        </span>
      )}
      <p className="wf-empty-title">{title}</p>
      {children && <p className="wf-note">{children}</p>}
      {action && (
        <button type="button" className="wf-button" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  )
}
