// @ts-check
import { useEffect } from 'react'

/**
 * Shows the native dialog as a modal while `open`, focus starting on `safe`, and closes it after.
 * @param {import('react').RefObject<HTMLDialogElement | null>} dialog
 * @param {import('react').RefObject<HTMLElement | null>} safe
 * @param {boolean} open
 */
export function useModal(dialog, safe, open) {
  useEffect(() => {
    // Effects run once the dialog is mounted, so both refs are set.
    const modal = /** @type {HTMLDialogElement} */ (dialog.current)
    const choice = /** @type {HTMLElement} */ (safe.current)
    if (open && !modal.open) {
      modal.showModal()
      // The modal moves focus to its first button, the action; start on the safe choice instead.
      choice.focus()
    }
    if (!open && modal.open) modal.close()
  }, [dialog, safe, open])
}
