// @ts-check
import { useRef, useState } from 'react'
import {
  BLOCK_H,
  BLOCK_STEP,
  BLOCK_W,
  DEFAULT_ROUNDS,
  GRID,
  branchOnNo,
  connect,
  redoDraft,
  tidyUp,
  undoDraft,
  updateBlock
} from './editor.js'
import { DRAG_TYPE, paletteItem } from './editor-palette.jsx'
import { LineSlots, Lines, NO_BEND } from './editor-lines.jsx'
import { Node, blockName, nudge } from './editor-node.jsx'
import { IconButton } from './tip.jsx'
import { Validity } from './validity.jsx'
import { stepCount } from './workflow.js'
import { phaseFrames } from './builder.js'
import { useEscape } from './hooks/use-escape.js'
import { useFollowRun } from './hooks/use-follow-run.js'
import { useLatest } from './hooks/use-latest.js'

/** @typedef {import('./workflow.js').Block} Block */
/** @typedef {import('./workflow.js').Point} Point */
/** @typedef {import('./workflow.js').WorkflowDraft} WorkflowDraft */
/** @typedef {import('./editor.js').DraftHistory} DraftHistory */
/** @typedef {import('./editor-palette.jsx').PaletteEntry} PaletteEntry */
/**
 * Every change to the draft; a tag joins a drag or typing into one step for Undo.
 * @typedef {(next: WorkflowDraft, tag?: string | null) => void} SetDraft
 */
/**
 * A line being drawn from a block's port: `when` is `next` or `no`.
 * @typedef {{ from: string, when: string }} Linking
 */
/**
 * The line a palette block is added on, after its + was pressed.
 * @typedef {{ from: string, to: string }} Inserting
 */
/**
 * Adds a palette block: on `line`, at `position`, or below the pipeline.
 * @typedef {(item: PaletteEntry, position?: Point | null, line?: Inserting | null) => void} AddBlock
 */
/**
 * The toggle over a narrow canvas, whose drawer it opens, named for the drawer's tab.
 * @typedef {{ open: boolean, label: string, controls: string, onToggle: () => void }} BlocksToggle
 */
/**
 * What Build with Talyx shows on the canvas: the test run's steps on their blocks, the blocks it
 * edited or just added, the pill over the top, the status chip, and Follow the run.
 * @typedef {object} BuilderView
 * @property {import('./test-run.js').TestRun | null} run
 * @property {Set<string>} edited
 * @property {Set<string>} fresh Blocks that just arrived, to pop in.
 * @property {boolean} building A block is still on its way: a placeholder shows where.
 * @property {React.ReactNode} pill
 * @property {React.ReactNode} status Instead of Ready to run, while there is something to say.
 * @property {{ on: boolean, onToggle: () => void } | null} follow
 */

// Zoom steps on the canvas; 1 is the blocks' own size.
const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5]
// A press on one of these is not a press on the empty canvas, which unselects the block.
const CANVAS_CONTROLS = '.wf-node, .wf-link-hint, .wf-slot, .wf-canvas-bar, .wf-canvas-zoom'

/**
 * Blocks where they were put, joined by their lines; a block's ports start a new line.
 * @param {{
 *   problems: string[],
 *   draft: WorkflowDraft,
 *   selected: string | null,
 *   linking: Linking | null,
 *   inserting: Inserting | null,
 *   history: DraftHistory,
 *   blocks: BlocksToggle | false,
 *   onSelect: (id: string | null) => void,
 *   onLink: (linking: Linking | null) => void,
 *   onInsert: (inserting: Inserting | null) => void,
 *   onDraft: SetDraft,
 *   onHistory: (step: (history: DraftHistory) => DraftHistory) => void,
 *   onDrop: AddBlock,
 *   builder?: BuilderView | null
 * }} props
 */
export function Canvas(props) {
  const { problems, draft, selected, linking, inserting, history, blocks } = props
  const { onSelect, onLink, onInsert, onDraft, onHistory, onDrop, builder = null } = props
  const sizer = useRef(/** @type {HTMLDivElement | null} */ (null))
  const canvasRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const run = builder?.run ?? null
  const active = run?.state === 'running' ? run.current : null
  useFollowRun(Boolean(builder?.follow?.on), active, canvasRef)
  const [zoom, setZoom] = useState(1)
  const drag = useBlockDrag(draft, onDraft, zoom)
  useEscape(Boolean(linking || inserting), () => {
    onLink(null)
    onInsert(null)
  })
  const size = canvasSize(draft)
  /** @param {React.DragEvent} event */
  const drop = (event) => {
    const item = paletteItem(event.dataTransfer.getData(DRAG_TYPE))
    if (!item) return
    event.preventDefault()
    // The drawing's own box: scrolled, zoomed and below whatever sits over the canvas.
    const box = /** @type {HTMLDivElement} */ (sizer.current).getBoundingClientRect()
    // Where it was dropped, even while a line's + is pressed.
    onDrop(
      item,
      {
        x: snap((event.clientX - box.left) / zoom - BLOCK_W / 2),
        y: snap((event.clientY - box.top) / zoom - BLOCK_H / 2)
      },
      null
    )
  }
  /** @param {string} id */
  const choose = (id) => {
    if (!linking) return onSelect(id)
    if (id !== linking.from)
      onDraft(
        linking.when === 'next'
          ? connect(draft, linking.from, id)
          : branchOnNo(draft, linking.from, id, DEFAULT_ROUNDS)
      )
    onLink(null)
    onSelect(linking.from)
  }
  return (
    <div
      ref={canvasRef}
      className="wf-canvas"
      data-linking={linking ? 'true' : undefined}
      onDragOver={(event) => event.preventDefault()}
      onDrop={drop}
      onPointerDown={(event) =>
        !linking &&
        !(/** @type {Element} */ (event.target).closest(CANVAS_CONTROLS)) &&
        onSelect(null)
      }
    >
      <div className="wf-canvas-overlay">
        <div className="wf-canvas-bar">
          {blocks && (
            <button
              type="button"
              className="wf-button wf-blocks-toggle"
              aria-expanded={blocks.open}
              aria-controls={blocks.controls}
              onClick={blocks.onToggle}
            >
              {blocks.label}
            </button>
          )}
          {linking && <LinkHint draft={draft} linking={linking} onCancel={() => onLink(null)} />}
          {inserting && (
            <InsertHint draft={draft} inserting={inserting} onCancel={() => onInsert(null)} />
          )}
          {builder?.pill}
          <CanvasTools
            history={history}
            canTidy={draft.blocks.length > 0}
            onHistory={onHistory}
            onTidy={() => onDraft(tidyUp(draft))}
          />
        </div>
      </div>
      {draft.blocks.length === 0 && !builder?.building && (
        <p className="wf-canvas-empty">
          Add a GitHub issue or Task you type block to start, or describe the workflow in Build with
          Talyx.
        </p>
      )}
      <div
        ref={sizer}
        className="wf-canvas-sizer"
        style={{ width: size.width * zoom, height: size.height * zoom }}
      >
        <div
          className="wf-canvas-inner"
          style={{ width: size.width, height: size.height, transform: `scale(${zoom})` }}
        >
          {phaseFrames(draft).map((frame) => (
            <div
              key={frame.phase}
              className="wf-phase"
              style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }}
            >
              <span className="wf-phase-label">{frame.phase}</span>
            </div>
          ))}
          <Lines draft={draft} width={size.width} height={size.height} active={active} />
          {!linking && (
            <LineSlots
              draft={draft}
              inserting={inserting}
              onInsert={onInsert}
              onDrop={(line, item) => onDrop(item, null, line)}
            />
          )}
          {draft.blocks.map((block) => (
            <Node
              key={block.id}
              block={block}
              selected={selected === block.id}
              linking={linking}
              onChoose={() => choose(block.id)}
              onLink={(when) => onLink({ from: block.id, when })}
              onPointerDown={(event) => !linking && drag(event, block)}
              onNudge={(dx, dy) => onDraft(nudge(draft, block, dx, dy), `nudge:${block.id}`)}
              step={run?.steps.find((step) => step.blockId === block.id) ?? null}
              edited={builder?.edited.has(block.id) ?? false}
              fresh={builder?.fresh.has(block.id) ?? false}
            />
          ))}
          {builder?.building && <Placeholder draft={draft} />}
        </div>
      </div>
      <div className="wf-canvas-foot">
        <div className="wf-canvas-status">
          {builder?.status || <Validity problems={problems} steps={stepCount(draft)} />}
        </div>
        <ZoomTools
          zoom={zoom}
          onZoom={setZoom}
          follow={builder?.follow ?? null}
          onTidy={draft.blocks.length > 0 ? () => onDraft(tidyUp(draft)) : null}
        />
      </div>
    </div>
  )
}

/**
 * Undo, Redo and Tidy up, over the canvas's top right corner.
 * @param {{
 *   history: DraftHistory,
 *   canTidy: boolean,
 *   onHistory: (step: (history: DraftHistory) => DraftHistory) => void,
 *   onTidy: () => void
 * }} props
 */
function CanvasTools({ history, canTidy, onHistory, onTidy }) {
  return (
    <div className="wf-canvas-tools" role="toolbar" aria-label="Canvas">
      <IconButton
        icon="undo"
        label="Undo"
        shortcut="⌘Z"
        disabled={history.past.length === 0}
        onClick={() => onHistory(undoDraft)}
      />
      <IconButton
        icon="redo"
        label="Redo"
        shortcut="⇧⌘Z"
        disabled={history.future.length === 0}
        onClick={() => onHistory(redoDraft)}
      />
      <button
        type="button"
        className="wf-button wf-button-quiet"
        disabled={!canTidy}
        title="Line the blocks up in the order a task meets them"
        onClick={onTidy}
      >
        Tidy up
      </button>
    </div>
  )
}

/**
 * Where the next block Talyx adds will go, under the last one, while its answer streams.
 * @param {{ draft: WorkflowDraft }} props
 */
function Placeholder({ draft }) {
  const last = draft.blocks.at(-1)
  const x = last ? last.position.x : GRID * 5
  const y = last ? last.position.y + BLOCK_STEP : GRID * 10
  return (
    <div
      className="wf-node-ghost"
      aria-hidden="true"
      style={{ left: x, top: y, width: BLOCK_W, height: BLOCK_H }}
    />
  )
}

/**
 * Zoom out, the zoom (a press resets it to 100%) and zoom in, then Follow the run and Tidy up,
 * under the canvas.
 * @param {{
 *   zoom: number,
 *   onZoom: (zoom: number) => void,
 *   follow: { on: boolean, onToggle: () => void } | null,
 *   onTidy: (() => void) | null
 * }} props
 */
function ZoomTools({ zoom, onZoom, follow, onTidy }) {
  /** @param {number} by */
  const step = (by) => onZoom(ZOOMS[ZOOMS.indexOf(zoom) + by] ?? zoom)
  return (
    <div className="wf-canvas-zoom" role="toolbar" aria-label="Zoom">
      <IconButton
        icon="minus"
        label="Zoom out"
        disabled={zoom === ZOOMS[0]}
        onClick={() => step(-1)}
      />
      <button
        type="button"
        className="wf-button wf-button-quiet"
        aria-label={`Zoom ${Math.round(zoom * 100)}%, reset to 100%`}
        onClick={() => onZoom(1)}
      >
        {Math.round(zoom * 100)}%
      </button>
      <IconButton
        icon="plus"
        label="Zoom in"
        disabled={zoom === ZOOMS.at(-1)}
        onClick={() => step(1)}
      />
      {follow && (
        <>
          <span className="wf-tools-gap" aria-hidden="true" />
          <IconButton
            icon="locate"
            label="Follow the run"
            aria-pressed={follow.on}
            onClick={follow.onToggle}
          />
          <IconButton icon="flow" label="Tidy up" disabled={!onTidy} onClick={() => onTidy?.()} />
        </>
      )}
    </div>
  )
}

/** @param {{ draft: WorkflowDraft, inserting: Inserting, onCancel: () => void }} props */
function InsertHint({ draft, inserting, onCancel }) {
  /** @param {string} id */
  const name = (id) => blockName(draft.blocks.find((block) => block.id === id))
  return (
    <div className="wf-link-hint" role="status">
      {`Choose a block in the palette to add between “${name(inserting.from)}” and “${name(inserting.to)}”.`}
      <button type="button" className="wf-button" onClick={onCancel}>
        Cancel
      </button>
    </div>
  )
}

/** @param {{ draft: WorkflowDraft, linking: Linking, onCancel: () => void }} props */
function LinkHint({ draft, linking, onCancel }) {
  const from = draft.blocks.find((block) => block.id === linking.from)
  return (
    <div className="wf-link-hint" role="status">
      {linking.when === 'next'
        ? `Choose the block that comes after “${blockName(from)}”.`
        : `Choose the earlier block a NO from “${blockName(from)}” goes back to.`}
      <button type="button" className="wf-button" onClick={onCancel}>
        Cancel
      </button>
    </div>
  )
}

/**
 * Moves a block with the pointer, on the canvas grid; a press without a move is a click.
 * @param {WorkflowDraft} draft
 * @param {SetDraft} onDraft
 * @param {number} zoom
 */
function useBlockDrag(draft, onDraft, zoom) {
  const latest = useLatest(draft)
  /**
   * @param {React.PointerEvent} event
   * @param {Block} block
   */
  return (event, block) => {
    if (event.button !== 0 || /** @type {Element} */ (event.target).closest('.wf-port')) return
    const start = { x: event.clientX, y: event.clientY }
    // One drag is one step for Undo.
    const tag = `move:${block.id}:${event.timeStamp}`
    // On the window, not captured by the block, so a press without a move still clicks its button.
    /** @param {PointerEvent} moved */
    const move = (moved) => {
      const position = {
        x: Math.max(0, snap(block.position.x + (moved.clientX - start.x) / zoom)),
        y: Math.max(0, snap(block.position.y + (moved.clientY - start.y) / zoom))
      }
      onDraft(updateBlock(latest.current, block.id, { position }), tag)
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
}

/** @param {WorkflowDraft} draft */
function canvasSize(draft) {
  const right = Math.max(0, ...draft.blocks.map((block) => block.position.x))
  const bottom = Math.max(0, ...draft.blocks.map((block) => block.position.y))
  return { width: right + BLOCK_W + NO_BEND * 3, height: bottom + BLOCK_H + BLOCK_STEP }
}

/** @param {number} value */
function snap(value) {
  return Math.round(value / GRID) * GRID
}
