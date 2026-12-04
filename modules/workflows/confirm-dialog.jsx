// @ts-check
import { useId, useRef } from 'react'
import { useModal } from './hooks/use-modal.js'
import { cancelLeave, confirmLeave, usePageState } from './page-state.js'

/**
 * A native modal that asks once before something cannot be undone; Escape keeps things as they are.
 * @param {{ open: boolean, title: React.ReactNode, confirmLabel: string, cancelLabel: string,
 *   onConfirm: () => void, onCancel: () => void, children?: React.ReactNode }} props
 */
export function ConfirmDialog({
  open,
  title,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  children
}) {
  const dialog = useRef(/** @type {HTMLDialogElement | null} */ (null))
  const keep = useRef(/** @type {HTMLButtonElement | null} */ (null))
  const titleId = useId()
  useModal(dialog, keep, open)
  return (
    <dialog
      ref={dialog}
      className="wf-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
      // Its Escape is its own (native cancel): a panel around it must not close on it too.
      onKeyDown={(event) => event.key === 'Escape' && event.stopPropagation()}
    >
      <h3 id={titleId}>{title}</h3>
      <p className="wf-note">{children}</p>
      {/* The action first, as in Talyx's dialogs. */}
      <div className="wf-start-row">
        <button type="button" className="wf-button wf-button-destructive" onClick={onConfirm}>
          {confirmLabel}
        </button>
        <button type="button" className="wf-button wf-button-quiet" ref={keep} onClick={onCancel}>
          {cancelLabel}
        </button>
      </div>
    </dialog>
  )
}

/**
 * Asks before unsaved work is thrown away by leaving it, from this page or from Talyx's own
 * navigation (Agents, Settings): the editor's changes or a typed task. One at a time is on screen.
 * @param {{ title: React.ReactNode, children?: React.ReactNode }} props
 */
export function LeaveDialog({ title, children }) {
  const { leave } = usePageState()
  return (
    <ConfirmDialog
      open={leave !== null}
      title={title}
      confirmLabel="Discard changes"
      cancelLabel="Keep editing"
      onConfirm={confirmLeave}
      onCancel={cancelLeave}
    >
      {children}
    </ConfirmDialog>
  )
}
