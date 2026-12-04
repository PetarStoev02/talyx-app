// @ts-check
import { useState } from 'react'
import { BLOCK_H, BLOCK_W } from './editor.js'
import { DRAG_TYPE, paletteItem } from './editor-palette.jsx'
import { blockName } from './editor-node.jsx'
import { counted } from './status.js'

/** @typedef {import('./workflow.js').Block} Block */
/** @typedef {import('./workflow.js').WorkflowDraft} WorkflowDraft */
/** @typedef {import('./editor-canvas.jsx').Inserting} Inserting */
/** @typedef {import('./editor-palette.jsx').PaletteEntry} PaletteEntry */

// How far a NO curve bends out to the right of its blocks, in px.
export const NO_BEND = 64

/**
 * The lines: next straight down (or across, to a block in the next column), a NO as an amber
 * curve out to the right with its round limit. During a test run a dot travels along the line
 * into the block at work (`active`).
 * @param {{ draft: WorkflowDraft, width: number, height: number, active?: string | null }} props
 */
export function Lines({ draft, width, height, active = null }) {
  const at = new Map(draft.blocks.map((block) => [block.id, block]))
  const lines = draft.edges.filter((edge) => at.has(edge.from) && at.has(edge.to))
  return (
    <svg className="wf-lines" width={width} height={height} aria-hidden="true">
      <defs>
        <marker
          id="wf-arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0 0 10 5 0 10z" />
        </marker>
      </defs>
      {lines.map((edge) => {
        const from = /** @type {Block} */ (at.get(edge.from))
        const to = /** @type {Block} */ (at.get(edge.to))
        return edge.when === 'next' ? (
          <g key={`${edge.from}-next`}>
            <path className="wf-line" d={nextPath(from, to)} markerEnd="url(#wf-arrow)" />
            {edge.to === active && (
              <circle className="wf-line-dot" r="4">
                <animateMotion dur="1.4s" repeatCount="indefinite" path={nextPath(from, to)} />
              </circle>
            )}
          </g>
        ) : (
          <g key={`${edge.from}-no`}>
            <path className="wf-line wf-line-no" d={noPath(from, to)} markerEnd="url(#wf-arrow)" />
            <text className="wf-line-label" {...noLabelAt(from, to)}>
              {from.maxRounds ? `NO · ${counted(from.maxRounds, 'round')}` : 'NO · no round limit'}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

/**
 * @param {Block} from
 * @param {Block} to
 */
function nextPath(from, to) {
  if (to.position.x >= from.position.x + BLOCK_W) {
    // Across to the next phase's column: side to side.
    const sx = from.position.x + BLOCK_W
    const sy = from.position.y + BLOCK_H / 2
    const ex = to.position.x
    const ey = to.position.y + BLOCK_H / 2
    const reach = Math.max(24, (ex - sx) / 2)
    return `M${sx} ${sy} C${sx + reach} ${sy} ${ex - reach} ${ey} ${ex} ${ey}`
  }
  const x1 = from.position.x + BLOCK_W / 2
  const y1 = from.position.y + BLOCK_H
  const x2 = to.position.x + BLOCK_W / 2
  const y2 = to.position.y
  const bend = Math.max(24, Math.abs(y2 - y1) / 2)
  return `M${x1} ${y1} C${x1} ${y1 + bend} ${x2} ${y2 - bend} ${x2} ${y2}`
}

/**
 * @param {Block} from
 * @param {Block} to
 */
function noPath(from, to) {
  if (from.position.x >= to.position.x + BLOCK_W) {
    // Back to an earlier phase's column: a curve over the top, from block to block.
    const sx = from.position.x + BLOCK_W / 2
    const ex = to.position.x + BLOCK_W / 2
    const sy = from.position.y
    const ey = to.position.y
    const top = Math.min(sy, ey) - NO_BEND
    return `M${sx} ${sy} C${sx} ${top} ${ex} ${top} ${ex} ${ey}`
  }
  const x1 = from.position.x + BLOCK_W
  const y1 = from.position.y + BLOCK_H / 2
  const x2 = to.position.x + BLOCK_W
  const y2 = to.position.y + BLOCK_H / 2
  const out = Math.max(x1, x2) + NO_BEND
  return `M${x1} ${y1} C${out} ${y1} ${out} ${y2} ${x2} ${y2}`
}

/**
 * A + in the middle of each line: press it and then a block in the palette, or drop a block on it,
 * to add that block between the two.
 * @param {{
 *   draft: WorkflowDraft,
 *   inserting: Inserting | null,
 *   onInsert: (inserting: Inserting | null) => void,
 *   onDrop: (line: Inserting, item: PaletteEntry) => void
 * }} props
 */
export function LineSlots({ draft, inserting, onInsert, onDrop }) {
  const at = new Map(draft.blocks.map((block) => [block.id, block]))
  const lines = draft.edges.filter(
    (edge) => edge.when === 'next' && at.has(edge.from) && at.has(edge.to)
  )
  const [over, setOver] = useState(/** @type {string | null} */ (null))
  return lines.map((line) => {
    const from = /** @type {Block} */ (at.get(line.from))
    const to = /** @type {Block} */ (at.get(line.to))
    const key = `${line.from}-${line.to}`
    const active = inserting?.from === line.from && inserting?.to === line.to
    return (
      <button
        key={key}
        type="button"
        className="wf-slot"
        data-active={active || over === key ? 'true' : undefined}
        style={slotAt(from, to)}
        aria-label={`Add a block between “${blockName(from)}” and “${blockName(to)}”`}
        aria-pressed={active}
        title="Add a block here"
        onClick={() => onInsert(active ? null : { from: line.from, to: line.to })}
        onDragOver={(event) => {
          event.preventDefault()
          setOver(key)
        }}
        onDragLeave={() => setOver(null)}
        onDrop={(event) => {
          const item = paletteItem(event.dataTransfer.getData(DRAG_TYPE))
          setOver(null)
          if (!item) return
          event.preventDefault()
          event.stopPropagation()
          onDrop(line, item)
        }}
      >
        {over === key ? 'Drop to add' : '+'}
      </button>
    )
  })
}

/**
 * The middle of the line from `from` to `to`, where its + sits.
 * @param {Block} from
 * @param {Block} to
 */
function slotAt(from, to) {
  if (to.position.x >= from.position.x + BLOCK_W)
    return {
      left: (from.position.x + BLOCK_W + to.position.x) / 2,
      top: (from.position.y + to.position.y + BLOCK_H) / 2
    }
  return {
    left: (from.position.x + to.position.x + BLOCK_W) / 2,
    top: (from.position.y + BLOCK_H + to.position.y) / 2
  }
}

/**
 * Where a NO line's label goes: over its curve when it goes back across columns, else beside it.
 * @param {Block} from
 * @param {Block} to
 */
function noLabelAt(from, to) {
  if (from.position.x >= to.position.x + BLOCK_W)
    return {
      x: (from.position.x + to.position.x + BLOCK_W) / 2,
      y: Math.min(from.position.y, to.position.y) - NO_BEND * 0.75 - 4,
      textAnchor: /** @type {const} */ ('middle')
    }
  return {
    x: Math.max(from.position.x, to.position.x) + BLOCK_W + NO_BEND * 0.75 + 8,
    y: (from.position.y + to.position.y + BLOCK_H) / 2
  }
}
