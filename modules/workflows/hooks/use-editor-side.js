// @ts-check
import { useState } from 'react'
import { setBuilder } from '../builder-state.js'
import { returnFocus } from '../page-state.js'
import { useOverInspector } from './use-over-inspector.js'

/** @typedef {import('../builder-state.js').BuilderState['result']} Result */

/**
 * The editor's side column: what it holds (a test result, the chosen block, or Workflow settings),
 * whether it lies over the canvas, and closing each with focus back where it was.
 * @param {{
 *   result: Result,
 *   block: import('../workflow.js').Block | null,
 *   narrow: boolean,
 *   tab: string,
 *   setSelected: (id: string | null) => void,
 *   editorRef: import('react').RefObject<HTMLElement | null>,
 *   inspectorRef: import('react').RefObject<HTMLDivElement | null>
 * }} input
 */
export function useEditorSide({
  result,
  block,
  narrow,
  tab,
  setSelected,
  editorRef,
  inspectorRef
}) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Back on the block's card, where you chose it: focus is not dropped on the page.
  /** @param {string} id */
  const closeInspector = (id) => {
    setSelected(null)
    returnFocus(document.querySelector(`.wf-node[data-block="${CSS.escape(id)}"] .wf-node-main`))
  }
  const closeSettings = () => {
    setSettingsOpen(false)
    returnFocus(() => editorRef.current?.querySelector('.wf-editor-settings'))
  }
  // Back on the chip that opened it.
  const closeResult = () => {
    if (!result) return
    setBuilder({ result: null })
    returnFocus(document.querySelector(`.wf-chip[data-result="${result.kind}-${result.n}"]`))
  }
  // On Build with Talyx the canvas keeps the room, as #91's mockups: the side column opens for a
  // block, a result or Workflow settings from the foot. On Blocks, wide, it holds the settings.
  const showSettings = settingsOpen || (!narrow && tab === 'blocks')
  const side = result !== null || block !== null || showSettings
  const over = narrow && side
  const closeOver = () =>
    result ? closeResult() : block ? closeInspector(block.id) : closeSettings()
  // Opened from the foot, settings take its button away: focus goes into the column, wide too.
  useOverInspector(
    over || settingsOpen,
    inspectorRef,
    result ? `${result.kind}-${result.n}` : block?.id
  )
  return {
    settingsOpen,
    setSettingsOpen,
    showSettings,
    side,
    over,
    /** Whether Save and Discard sit at the foot of the side column rather than under the canvas. */
    footInSide: !narrow && !result && (block !== null || showSettings),
    closeInspector,
    closeSettings,
    closeResult,
    closeOver
  }
}

/**
 * The side column's name while it lies over the canvas as a dialog.
 * @param {Result} result
 * @param {import('../workflow.js').Block | null} block
 */
export function sideLabel(result, block) {
  if (result) return result.kind === 'report' ? 'Test report' : 'Talyx’s edits'
  return block ? 'Block' : 'Workflow settings'
}
