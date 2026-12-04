// @ts-check
import { useId, useRef, useState } from 'react'
import {
  BLOCK_STEP,
  MARGIN,
  addBlock,
  appendBlock,
  blankWorkflow,
  draftOf,
  historyOf,
  insertBetween,
  recordDraft,
  removeBlock,
  updateBlock
} from './editor.js'
import { LeaveDialog } from './confirm-dialog.jsx'
import { WorkflowShape, useWorkflowLook } from './avatar.jsx'
import { Canvas } from './editor-canvas.jsx'
import { BlockInspector } from './editor-inspector.jsx'
import { Palette } from './editor-palette.jsx'
import { WorkflowSettings } from './editor-settings.jsx'
import { lookHues, newWorkflowLook } from './looks.js'
import { ResizeHandle, useColumnWidths, widthVars } from './resize.jsx'
import { PillHead, TabList, keepTabInside, tabPanel } from './panel.jsx'
import { ModeSwitch } from './workflow-page.jsx'
import { openSection, returnFocus, setBoard, setEditorDirty, usePageState } from './page-state.js'
import { BuilderPanel } from './builder-panel.jsx'
import { LogsPanel } from './logs-panel.jsx'
import { ResultPanel } from './result-panel.jsx'
import {
  CHANGED_SINCE_TEST,
  NEW_KEY,
  buildProgress,
  builderNow,
  editedNow,
  isTested,
  savedBuilder,
  setBuilder,
  useBuilderState
} from './builder-state.js'
import { stepOfRun, took } from './test-run.js'
import { counted } from './status.js'
import { useBuilder } from './hooks/use-builder.js'
import { useTicking } from './hooks/use-ticking.js'
import { Icon, TalyxMark } from './icons.jsx'
import { workflowProblems } from './workflow.js'
import { handBackProblem, hostChat } from './live.js'
import { CHANNELS } from './channels.js'
import { useUnsaved } from './hooks/use-unsaved.js'
import { useNarrow } from './hooks/use-narrow.js'
import { sideLabel, useEditorSide } from './hooks/use-editor-side.js'
import { useUndoKeys } from './hooks/use-undo-keys.js'

/** @typedef {import('./channels.js').Invoke} Invoke */
/** @typedef {import('./page-state.js').Board} Board */
/** @typedef {import('./workflow.js').WorkflowDraft} WorkflowDraft */
/** @typedef {import('./editor.js').DraftHistory} DraftHistory */
/** @typedef {import('./editor-canvas.jsx').Linking} Linking */
/** @typedef {import('./editor-canvas.jsx').Inserting} Inserting */
/** @typedef {import('./editor-canvas.jsx').AddBlock} AddBlock */
/** @typedef {import('./editor-settings.jsx').SavedWorkflow} SavedWorkflow */
/** @typedef {{ board: Board, saved: string }} SaveAnswer */
/**
 * Saving the draft: whether a save is on its way, and why the last one failed.
 * @typedef {{ save: (draft: WorkflowDraft) => void, saving: boolean, error: string | null }} Saving
 */

// Side column limits, in px, so the canvas always keeps room to work in.
const PALETTE_MIN = 192
const PALETTE_MAX = 400
const INSPECTOR_MIN = 256
const INSPECTOR_MAX = 560

/**
 * The editor: a palette of blocks, the canvas where they are dropped, moved and joined, and the
 * inspector for the chosen block (or the workflow's settings). Edits stay a draft until Save, which
 * is disabled until every path ends; a run keeps the version it started with.
 * @param {{
 *   workflow: SavedWorkflow | null,
 *   invoke: Invoke,
 *   onSaved: (answer: SaveAnswer) => void,
 *   onCancel: () => void
 * }} props
 */
export function WorkflowEditor({ workflow, invoke, onSaved, onCancel }) {
  const { board } = usePageState()
  const [history, setHistory] = useState(() =>
    historyOf(workflow ? draftOf(workflow) : blankWorkflow(startLook(board)))
  )
  // The id a live test saved a new workflow as, when its task did not start: the draft carries it,
  // so a retry or Save saves that workflow again, never a second one.
  const [savedAs, setSavedAs] = useState(/** @type {string | null} */ (null))
  const draft =
    savedAs && history.present.id === null ? { ...history.present, id: savedAs } : history.present
  const shownLook = useWorkflowLook(draft)
  // Each focus starts a new typing session, so typing in a field again is a new step for Undo.
  const focusSession = useRef(0)
  // Every change goes through here, so Undo can take it back; a tag joins a drag or typing into one.
  /** @type {import('./editor-canvas.jsx').SetDraft} */
  const setDraft = (next, tag = null) => {
    const grouped = tag && `${tag}#${focusSession.current}`
    setHistory((current) => recordDraft(current, next, grouped))
  }
  const [selected, setSelected] = useState(/** @type {string | null} */ (null))
  const [linkingState, setLinking] = useState(/** @type {Linking | null} */ (null))
  // The line a block from the palette is added on, after its + was pressed.
  const [insertingState, setInserting] = useState(/** @type {Inserting | null} */ (null))
  // Both only while their block or line is still there: an Undo or a delete can take it away.
  const linking = draft.blocks.some((candidate) => candidate.id === linkingState?.from)
    ? linkingState
    : null
  const inserting = draft.edges.some(
    (edge) =>
      edge.when === 'next' && edge.from === insertingState?.from && edge.to === insertingState?.to
  )
    ? insertingState
    : null
  // Forgotten once gone, so a block given the same id later (or brought back by Undo) never
  // restarts a link or an insert you did not ask for. Set during render, as React does for state
  // that follows other state, so no stale frame shows.
  if (linkingState && !linking) setLinking(null)
  if (insertingState && !inserting) setInserting(null)
  useUndoKeys(setHistory)
  const builderKey = workflow?.id ?? NEW_KEY
  const save = useSave(invoke, (answer) => {
    savedBuilder(builderKey, answer.saved)
    onSaved(answer)
  })
  // A new workflow opens on Build with Talyx, a saved one on Blocks, unless it opens to test a
  // change Talyx made from its Tasks screen.
  const [tab, setTab] = useState(() =>
    workflow && !(builderNow().key === workflow.id && builderNow().testNext) ? 'blocks' : 'build'
  )
  /** @type {{ key: 'blocks' | 'build', label: React.ReactNode }[]} */
  const tabs = [
    { key: 'blocks', label: 'Blocks' },
    {
      key: 'build',
      label: (
        <>
          <TalyxMark /> Build with Talyx
        </>
      )
    }
  ]
  const builderState = useBuilderState()
  const mine = builderState.key === builderKey
  const talyx = useBuilder({ invoke, draft, setDraft: (next) => setDraft(next), builderKey })
  const [follow, setFollow] = useState(true)
  const run = mine ? (builderState.runs.at(-1) ?? null) : null
  const shown = mine && builderState.preview ? builderState.preview : draft
  const edited = mine ? editedNow(builderState, draft) : new Set()
  const now = useTicking(run?.state === 'running')
  const columns = useColumnWidths()
  const editorRef = useRef(/** @type {HTMLElement | null} */ (null))
  const editorId = useId()
  const paletteRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const inspectorRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  // Narrow, the blocks are a drawer over the canvas and the inspector lies over it, when open.
  const narrow = useNarrow(editorRef)
  // A new workflow opens on the builder, so narrow its drawer opens on it.
  const [blocksOpen, setBlocksOpen] = useState(!workflow)
  const shape = workflowProblems(draft)
  // Only once the shape is sound: a broken line would read as a hand-back too.
  const handBack = shape.length === 0 ? handBackProblem(draft, hostChat()?.bots() ?? []) : null
  const problems = handBack ? [handBack] : shape
  const [original, setOriginal] = useState(() => JSON.stringify(draft))
  const changed = JSON.stringify(draft) !== original
  useUnsaved(changed, setEditorDirty)
  const block = draft.blocks.find((candidate) => candidate.id === selected) ?? null
  const result = mine ? builderState.result : null
  const {
    settingsOpen,
    setSettingsOpen,
    showSettings,
    side,
    over,
    footInSide,
    closeInspector,
    closeSettings,
    closeResult,
    closeOver
  } = useEditorSide({ result, block, narrow, tab, setSelected, editorRef, inspectorRef })
  // A block chosen takes the side column from a result or the workflow's settings.
  /** @param {string | null} id */
  const select = (id) => {
    setSelected(id)
    if (id === null) return
    setSettingsOpen(false)
    if (mine) setBuilder({ result: null })
  }
  /**
   * Adds a palette block: on `line` (pressed or dropped on), where it was dropped, or clicked:
   * below, joined after the last block of the pipeline.
   * @type {AddBlock}
   */
  const add = (item, position, line = inserting) => {
    const added = line
      ? insertBetween(draft, line.from, line.to, item.kind)
      : position
        ? addBlock(draft, item.kind, position)
        : appendBlock(draft, item.kind, freeSpot(draft))
    setInserting(null)
    // A bot from the roster arrives already named and set to run as that bot.
    const named = item.botId
      ? updateBlock(added.draft, added.id, { title: item.title, botId: item.botId })
      : added.draft
    setDraft(named)
    select(added.id)
    setBlocksOpen(false)
  }
  /** @param {string} id */
  const remove = (id) => {
    setDraft(removeBlock(draft, id))
    setSelected(null)
  }
  /** @type {import('./editor-canvas.jsx').BuilderView} */
  const builderView = {
    run,
    edited,
    fresh: new Set(
      mine && builderState.preview ? builderState.preview.blocks.map((one) => one.id) : []
    ),
    building: mine && builderState.status === 'building' && builderState.preview !== null,
    pill: run && <RunPill run={run} retrying={builderState.status === 'fixing'} />,
    status: builderStatus({ builder: builderState, mine, run, edited, now }),
    follow: run ? { on: follow, onToggle: () => setFollow(!follow) } : null
  }
  /** @param {import('./builder-panel.jsx').LiveTask} task */
  const live = async (task) => {
    const { saved, board: after, failure } = await talyx.live(task)
    setBoard(after)
    if (failure) {
      // Saved, though the task did not start: the card says why, and the draft is the saved one.
      setSavedAs(saved)
      setOriginal(JSON.stringify({ ...draft, id: saved }))
      throw new Error(failure)
    }
    savedBuilder(builderKey, saved)
    setEditorDirty(false)
    openSection(saved)
  }
  const foot = (
    <EditorFoot
      version={workflow && draft.version + 1}
      changed={changed}
      save={save}
      canSave={problems.length === 0}
      onSave={() => save.save({ ...draft, look: draft.look ?? shownLook })}
      onCancel={onCancel}
      onSettings={
        showSettings
          ? null
          : () => {
              setSelected(null)
              setSettingsOpen(true)
            }
      }
    />
  )
  return (
    <section
      ref={editorRef}
      className="wf-editor"
      data-narrow={narrow || undefined}
      aria-label={workflow ? `Edit ${workflow.name}` : 'New workflow'}
      onFocus={() => (focusSession.current += 1)}
    >
      <LeaveDialog title={`Discard changes to “${draft.name.trim() || 'this workflow'}”?`}>
        Your edits since the last save will be lost. Tasks in progress are not affected.
      </LeaveDialog>
      {/* Under the inspector lying over it, the rest is out of reach, as under a dialog. */}
      <div className="wf-editor-main" inert={over || undefined}>
        <PillHead
          mark={<WorkflowShape look={shownLook} size={18} />}
          name={draft.name.trim() || (workflow ? workflow.name : 'New workflow')}
          badge={!workflow || changed ? 'Draft' : null}
        >
          {workflow && <ModeSwitch mode="edit" onTasks={onCancel} onEdit={() => {}} />}
        </PillHead>
        <div
          className="wf-editor-body"
          style={widthVars(columns.widths, { palette: '--wf-palette-w' })}
        >
          <div
            className="wf-col"
            ref={paletteRef}
            id={`${editorId}-blocks`}
            data-open={blocksOpen || undefined}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || event.defaultPrevented || !blocksOpen) return
              event.preventDefault()
              setBlocksOpen(false)
              returnFocus(editorRef.current?.querySelector('.wf-blocks-toggle'))
            }}
          >
            <TabList
              id={`${editorId}-left`}
              label="Left column"
              className="wf-col-tabs"
              tabs={tabs}
              selected={tab}
              onSelect={(next) => {
                setTab(next)
                setSettingsOpen(false)
              }}
            />
            <div className="wf-tab-panel" {...tabPanel(`${editorId}-left`, tabs, tab)}>
              {tab === 'blocks' ? (
                <Palette onAdd={add} />
              ) : (
                <BuilderPanel
                  draft={draft}
                  busy={talyx.busy}
                  onSend={talyx.send}
                  onStop={talyx.stop}
                  onTest={talyx.test}
                  onLive={live}
                  liveNote={
                    !isTested(builderState, draft) ? CHANGED_SINCE_TEST : (problems[0] ?? null)
                  }
                />
              )}
            </div>
          </div>
          <ResizeHandle
            label="Resize the blocks column"
            side="left"
            columnRef={paletteRef}
            min={PALETTE_MIN}
            max={PALETTE_MAX}
            onWidth={(px) => columns.setWidth('palette', px)}
            onReset={() => columns.reset('palette')}
          />
          <div className="wf-stage">
            <Canvas
              problems={problems}
              draft={shown}
              builder={builderView}
              selected={selected}
              linking={linking}
              inserting={inserting}
              history={history}
              onSelect={select}
              onLink={setLinking}
              onInsert={setInserting}
              onDraft={setDraft}
              onHistory={setHistory}
              onDrop={add}
              blocks={
                narrow && {
                  open: blocksOpen,
                  label: tab === 'build' ? 'Build with Talyx' : 'Blocks',
                  controls: `${editorId}-blocks`,
                  onToggle: () => setBlocksOpen(!blocksOpen)
                }
              }
            />
            <LogsPanel runs={mine ? builderState.runs : []} />
          </div>
        </div>
        {!footInSide && foot}
      </div>
      {over && <div className="wf-editor-scrim" aria-hidden="true" onClick={closeOver} />}
      {side && (
        <ResizeHandle
          label="Resize the inspector"
          side="right"
          columnRef={inspectorRef}
          min={INSPECTOR_MIN}
          max={INSPECTOR_MAX}
          onWidth={(px) => columns.setWidth('inspector', px)}
          onReset={() => columns.reset('inspector')}
        />
      )}
      <div
        className="wf-col wf-editor-panel"
        ref={inspectorRef}
        data-open={side || undefined}
        role={over ? 'dialog' : undefined}
        aria-modal={over || undefined}
        aria-label={over ? sideLabel(result, block) : undefined}
        style={widthVars(columns.widths, { inspector: '--wf-inspector-w' })}
        onKeyDown={(event) => {
          if (!over && !settingsOpen) return
          if (over && event.key === 'Tab')
            return keepTabInside(event, /** @type {HTMLDivElement} */ (inspectorRef.current))
          // A menu open in it takes its own Escape first (Listbox prevents the default).
          if (event.key !== 'Escape' || event.defaultPrevented) return
          event.preventDefault()
          closeOver()
        }}
      >
        {result ? (
          <ResultPanel onClose={closeResult} />
        ) : block ? (
          <BlockInspector
            key={block.id}
            draft={draft}
            block={block}
            onDraft={setDraft}
            onRemove={() => remove(block.id)}
            onClose={() => closeInspector(block.id)}
            foot={footInSide && foot}
          />
        ) : (
          <WorkflowSettings
            draft={draft}
            look={shownLook}
            onDraft={setDraft}
            saved={workflow}
            invoke={invoke}
            onClose={settingsOpen ? closeSettings : onCancel}
            closeLabel={settingsOpen ? 'Close workflow settings' : null}
            foot={footInSide && foot}
          />
        )}
      </div>
    </section>
  )
}

/**
 * The pill over the canvas during and after a test run.
 * @param {{ run: import('./test-run.js').TestRun, retrying: boolean }} props
 */
function RunPill({ run, retrying }) {
  const failed = run.steps.find((step) => step.state === 'failed')
  const text =
    run.state === 'running'
      ? 'Running test · sample data'
      : run.state === 'passed'
        ? `Test passed · ${took(run.startedAt, run.endedAt)} · sample data`
        : run.state === 'stopped'
          ? `Test run ${run.n} stopped · sample data`
          : `Test run ${run.n} failed at ${failed?.title ?? 'a step'}${retrying ? ' · retrying' : ''}`
  return (
    <p className="wf-run-pill" data-state={run.state} role="status">
      {run.state === 'running' && <span className="wf-spinner" aria-hidden="true" />}
      {run.state === 'passed' && <Icon name="check" />}
      {text}
    </p>
  )
}

/**
 * The chip under the canvas while Build with Talyx has something to say: building, a test run's
 * step, or blocks Talyx edited and nobody saved yet. Null leaves Ready to run (or the problems).
 * @param {{
 *   builder: import('./builder-state.js').BuilderState,
 *   mine: boolean,
 *   run: import('./test-run.js').TestRun | null,
 *   edited: Set<string>,
 *   now: number
 * }} input
 */
function builderStatus({ builder, mine, run, edited, now }) {
  if (!mine) return null
  /** @param {string} text */
  const chip = (text) => (
    <p className="wf-status">
      <span className="wf-dot wf-dot-info" aria-hidden="true" />
      {text}
    </p>
  )
  const progress = buildProgress(builder)
  if (progress)
    return chip(
      progress.planned
        ? `Building · ${progress.made} of ${counted(progress.planned, 'block')}`
        : `Building · ${counted(progress.made, 'block')}`
    )
  if (run?.state === 'running') {
    const { at, of } = stepOfRun(run)
    return chip(`Test run ${run.n} · step ${at} of ${of} · ${took(run.startedAt, now)}`)
  }
  if (edited.size > 0) return chip(`Talyx edited ${counted(edited.size, 'block')} · not saved yet`)
  return null
}

/**
 * A new workflow's look, picked at creation so it never changes as you type its name.
 * @param {import('./page-state.js').PageState['board']} board
 */
function startLook(board) {
  const workflows = board.state === 'ready' ? board.value.workflows : []
  return newWorkflowLook(workflows, lookHues().length)
}

/**
 * @param {Invoke} invoke
 * @param {(answer: SaveAnswer) => void} onSaved
 * @returns {Saving}
 */
function useSave(invoke, onSaved) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(/** @type {string | null} */ (null))
  /** @param {WorkflowDraft} draft */
  const save = (draft) => {
    setSaving(true)
    setError(null)
    invoke(CHANNELS.SAVE_WORKFLOW, draft)
      .then(
        (result) => {
          // Saved: leaving now must not ask about changes that are no longer unsaved.
          setEditorDirty(false)
          onSaved(/** @type {SaveAnswer} */ (result))
        },
        (failure) => setError(failure.message)
      )
      .finally(() => setSaving(false))
  }
  return { save, saving, error }
}

/**
 * Below the lowest block, so a clicked block never lands on another.
 * @param {WorkflowDraft} draft
 */
function freeSpot(draft) {
  if (draft.blocks.length === 0) return { x: MARGIN, y: MARGIN }
  const lowest = draft.blocks.reduce((low, block) =>
    block.position.y > low.position.y ? block : low
  )
  return { x: lowest.position.x, y: lowest.position.y + BLOCK_STEP }
}

/**
 * Save and Discard (Close with nothing to discard), the unsaved mark, why a save failed, and what
 * a save of a saved workflow makes. `version` is the version a save makes, or null for a new one.
 * @param {{
 *   version: number | null,
 *   changed: boolean,
 *   save: Saving,
 *   canSave: boolean,
 *   onSave: () => void,
 *   onCancel: () => void,
 *   onSettings: (() => void) | null
 * }} props
 */
function EditorFoot({ version, changed, save, canSave, onSave, onCancel, onSettings }) {
  return (
    <footer className="wf-detail-foot wf-editor-foot">
      {save.error && (
        <p className="wf-error" role="alert">
          {save.error}
        </p>
      )}
      <div className="wf-start-row">
        <button
          type="button"
          className="wf-button wf-button-primary"
          disabled={!canSave || save.saving}
          onClick={onSave}
        >
          {save.saving ? 'Saving…' : 'Save workflow'}
        </button>
        <button type="button" className="wf-button wf-button-quiet" onClick={onCancel}>
          {changed ? 'Discard' : 'Close'}
        </button>
        {onSettings && (
          <button
            type="button"
            className="wf-button wf-button-quiet wf-editor-settings"
            onClick={onSettings}
          >
            Workflow settings
          </button>
        )}
        {changed && (
          <span className="wf-page-sub wf-unsaved">
            <span className="wf-dot wf-dot-problem" aria-hidden="true" /> Unsaved
          </span>
        )}
      </div>
      {version && (
        <p className="wf-note">
          Saving makes version {version}. Tasks in progress keep the version they started with.
        </p>
      )}
    </footer>
  )
}
