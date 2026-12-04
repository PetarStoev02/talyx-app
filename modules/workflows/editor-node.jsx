// @ts-check
import { BLOCK_H, BLOCK_W, GRID, updateBlock } from './editor.js'
import { StepMark, botLabel } from './avatar.jsx'
import { useTip } from './tip.jsx'
import { KIND_LABELS, isStart } from './workflow.js'
import { Icon } from './icons.jsx'
import { took } from './test-run.js'

/** @typedef {import('./workflow.js').Block} Block */
/** @typedef {import('./workflow.js').WorkflowDraft} WorkflowDraft */
/** @typedef {import('./editor-canvas.jsx').Linking} Linking */
/** @typedef {import('./test-run.js').TestStep} TestStep */

/** What a block's mark says of its step in a test run, for a screen reader. */
/** @type {Record<string, string>} */
export const STEP_WORDS = {
  waiting: 'Waiting',
  running: 'Running',
  passed: 'Passed',
  failed: 'Failed',
  simulated: 'Simulated in test'
}

/**
 * A block's line during a test: what it is doing, what it came to and how long it took.
 * @param {TestStep} step
 */
function stepLine(step) {
  if (step.state === 'running') return step.round > 1 ? `Working · round ${step.round}` : 'Working…'
  const time = took(step.startedAt, step.endedAt)
  return [step.note, step.state === 'simulated' ? '' : time].filter(Boolean).join(' · ')
}

/** @param {Block} block */
function nodeSubline(block) {
  return [block.botId && botLabel(block), KIND_LABELS[block.kind]].filter(Boolean).join(' · ')
}

/**
 * A block's name: its title, else its kind's label.
 * @param {Block | null | undefined} block
 */
export function blockName(block) {
  return block?.title || (block && KIND_LABELS[block.kind]) || 'block'
}

/** @type {Record<string, [number, number]>} */
export const NUDGE = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1]
}

/**
 * Arrow keys move the focused block one grid step, Shift five: the keyboard's drag.
 * @param {WorkflowDraft} draft
 * @param {Block} block
 * @param {number} dx
 * @param {number} dy
 */
export function nudge(draft, block, dx, dy) {
  const position = {
    x: Math.max(0, block.position.x + dx * GRID),
    y: Math.max(0, block.position.y + dy * GRID)
  }
  return updateBlock(draft, block.id, { position })
}

/**
 * @param {{
 *   block: Block,
 *   selected: boolean,
 *   linking: Linking | null,
 *   onChoose: () => void,
 *   onLink: (when: string) => void,
 *   onPointerDown: (event: React.PointerEvent) => void,
 *   onNudge: (dx: number, dy: number) => void,
 *   step?: TestStep | null,
 *   edited?: boolean,
 *   fresh?: boolean
 * }} props
 */
export function Node(props) {
  const { block, selected, linking, onChoose, onLink, onPointerDown, onNudge } = props
  const { step = null, edited = false, fresh = false } = props
  const { x, y } = block.position
  const subline = step && step.state !== 'waiting' ? stepLine(step) : nodeSubline(block)
  const noTip = useTip('If a check here says NO, send the run back to an earlier block')
  return (
    <div
      className="wf-node"
      data-selected={selected ? 'true' : undefined}
      data-kind={block.kind}
      data-block={block.id}
      data-step={step?.state}
      data-fresh={fresh || undefined}
      style={{ left: x, top: y, width: BLOCK_W, height: BLOCK_H }}
      onPointerDown={onPointerDown}
    >
      <button
        type="button"
        className="wf-node-main"
        aria-pressed={selected}
        aria-description="Arrow keys move the block"
        onClick={onChoose}
        onKeyDown={(event) => {
          const step = NUDGE[event.key]
          if (!step) return
          event.preventDefault()
          const times = event.shiftKey ? 5 : 1
          onNudge(step[0] * times, step[1] * times)
        }}
      >
        <span className="wf-flow-icon">
          <StepMark block={block} />
        </span>
        <span className="wf-flow-text">
          <span className="wf-block-title">{blockName(block)}</span>
          {/* A block named only by its kind says it once. */}
          {subline !== blockName(block) && <span className="wf-block-text">{subline}</span>}
        </span>
        {step && (
          <span className="wf-step-mark" data-state={step.state}>
            {step.state === 'passed' && <Icon name="check" />}
            {step.state === 'failed' && <Icon name="x" />}
            <span className="wf-sr">{STEP_WORDS[step.state]}</span>
          </span>
        )}
      </button>
      {edited && <span className="wf-edited-tag">Edited by Talyx</span>}
      {!linking && block.kind !== 'merge' && (
        <button
          type="button"
          className="wf-port wf-port-next"
          aria-label={`Connect “${blockName(block)}” to the block after it`}
          title="Connect to the next block"
          onClick={() => onLink('next')}
        >
          +
        </button>
      )}
      {!linking && !isStart(block) && (
        <button
          type="button"
          className="wf-port wf-port-no"
          aria-label={`Send a NO from “${blockName(block)}” back to an earlier block`}
          aria-describedby={noTip.id}
          {...noTip.trigger}
          onClick={() => onLink('no')}
        >
          If NO
        </button>
      )}
      {!linking && !isStart(block) && noTip.tip}
    </div>
  )
}
