// @ts-check
import { useEffect } from 'react'
import { redoDraft, undoDraft } from '../editor.js'

/**
 * Cmd/Ctrl+Z undoes, Shift+Cmd/Ctrl+Z and Ctrl+Y redo; a text field keeps its own undo.
 * @param {import('react').Dispatch<import('react').SetStateAction<import('../editor.js').DraftHistory>>} setHistory
 */
export function useUndoKeys(setHistory) {
  useEffect(() => {
    const press = (/** @type {KeyboardEvent} */ event) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.defaultPrevented) return
      // Text fields keep their own undo; an open dialog (Discard, Delete) keeps the draft as it is.
      if (event.target instanceof Element && event.target.closest('input, textarea, select')) return
      if (document.querySelector('dialog[open]')) return
      const key = event.key.toLowerCase()
      const redo = (key === 'z' && event.shiftKey) || (key === 'y' && event.ctrlKey)
      if (key !== 'z' && !redo) return
      event.preventDefault()
      setHistory((current) => (redo ? redoDraft(current) : undoDraft(current)))
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [setHistory])
}
