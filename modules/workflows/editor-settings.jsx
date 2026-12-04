// @ts-check
import { useState } from 'react'
import { ConfirmDialog } from './confirm-dialog.jsx'
import { WorkflowShape, useWorkflowLook } from './avatar.jsx'
import { InspectorPanel, TextField } from './editor-inspector.jsx'
import { lookHues } from './looks.js'
import { openSection, setBoard, setEditorDirty } from './page-state.js'
import { SHAPE_LABELS, WORKFLOW_SHAPES } from './workflow-shapes.js'
import { startKind } from './workflow.js'
import { CHANNELS } from './channels.js'

/** @typedef {import('./channels.js').Invoke} Invoke */
/** @typedef {import('./page-state.js').Board} Board */
/** @typedef {import('./workflow.js').WorkflowDraft} WorkflowDraft */
/** @typedef {import('./workflow.js').WorkflowLook} WorkflowLook */
/** @typedef {import('./editor-canvas.jsx').SetDraft} SetDraft */
/** @typedef {Board['workflows'][number]} SavedWorkflow */

const HERO_SIZE = 64
const LOOK_SIZE = 28

/** @type {Record<string, string>} */
const MERGE_LABELS = {
  'you-decide': 'I decide who merges each PR',
  'bot-when-green': 'The bot merges when green'
}

/**
 * With no block chosen: the workflow's name, icon and who merges.
 * @param {{
 *   draft: WorkflowDraft,
 *   look: WorkflowLook,
 *   onDraft: SetDraft,
 *   saved: SavedWorkflow | null,
 *   invoke: Invoke,
 *   onClose: () => void,
 *   closeLabel: string | null,
 *   foot: React.ReactNode
 * }} props
 */
export function WorkflowSettings({
  draft,
  look,
  onDraft,
  saved,
  invoke,
  onClose,
  closeLabel,
  foot
}) {
  return (
    <InspectorPanel
      label="Workflow settings"
      hero={<WorkflowShape look={look} size={HERO_SIZE} />}
      title={draft.name.trim() || (saved ? saved.name : 'New workflow')}
      note="Workflow settings"
      // As the Tasks segment: out of Edit, asking first when there are unsaved changes.
      closeLabel={closeLabel ?? (saved ? 'Close, back to Tasks' : 'Close the editor')}
      onClose={onClose}
      foot={foot}
    >
      <TextField
        label="Name"
        value={draft.name}
        onChange={(name) => onDraft({ ...draft, name }, 'name')}
      />
      <LookPicker draft={draft} onDraft={onDraft} />
      {/* A typed task has no PR, so nothing to merge. */}
      {startKind(draft) !== 'start-task' && (
        <fieldset className="wf-field wf-checks">
          <legend>Who merges</legend>
          {Object.entries(MERGE_LABELS).map(([merge, label]) => (
            <label key={merge}>
              <input
                type="radio"
                name="wf-merge"
                checked={draft.merge === merge}
                onChange={() => onDraft({ ...draft, merge })}
              />
              {label}
            </label>
          ))}
        </fieldset>
      )}
      {saved && <DeleteWorkflow workflow={saved} invoke={invoke} />}
    </InspectorPanel>
  )
}

/**
 * The workflow's look, picked as a bot's is in Talyx: a shape, then a color. Until you pick, it
 * shows the one it has among the others.
 * @param {{ draft: WorkflowDraft, onDraft: SetDraft }} props
 */
function LookPicker({ draft, onDraft }) {
  const look = useWorkflowLook(draft)
  /** @param {Partial<WorkflowLook>} patch */
  const pick = (patch) => onDraft({ ...draft, look: { ...look, ...patch } }, 'look')
  return (
    <>
      <fieldset className="wf-field wf-looks wf-looks-shapes">
        <legend>Shape</legend>
        {WORKFLOW_SHAPES.map((shape) => (
          <label key={shape} title={SHAPE_LABELS[shape]}>
            <input
              type="radio"
              name="wf-shape"
              checked={look.shape === shape}
              onChange={() => pick({ shape })}
            />
            <WorkflowShape look={{ shape, hue: look.hue }} size={LOOK_SIZE} />
            <span className="wf-sr">{SHAPE_LABELS[shape]}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="wf-field wf-looks">
        <legend>Color</legend>
        {lookHues().map((_, hue) => (
          <label key={hue}>
            <input
              type="radio"
              name="wf-hue"
              checked={look.hue === hue}
              onChange={() => pick({ hue })}
            />
            <WorkflowShape look={{ shape: look.shape, hue }} size={LOOK_SIZE} />
            <span className="wf-sr">Color {hue + 1}</span>
          </label>
        ))}
      </fieldset>
    </>
  )
}

/**
 * Delete workflow, after a confirm; refused, with the reason, while a run still uses it.
 * @param {{ workflow: SavedWorkflow, invoke: Invoke }} props
 */
function DeleteWorkflow({ workflow, invoke }) {
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState(/** @type {string | null} */ (null))
  const remove = () => {
    setAsking(false)
    invoke(CHANNELS.DELETE_WORKFLOW, { id: workflow.id }).then(
      (after) => {
        setEditorDirty(false)
        setBoard(/** @type {Board} */ (after))
        openSection(null)
      },
      (failure) => setError(failure.message)
    )
  }
  return (
    <>
      <button
        type="button"
        className="wf-button wf-button-danger wf-delete-workflow"
        onClick={() => setAsking(true)}
      >
        Delete workflow
      </button>
      {error && (
        <p className="wf-error" role="alert">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={asking}
        title={`Delete “${workflow.name}”?`}
        confirmLabel="Delete workflow"
        cancelLabel="Keep it"
        onConfirm={remove}
        onCancel={() => setAsking(false)}
      >
        Its steps and the repos that start in it are removed. Finished tasks are not affected.
      </ConfirmDialog>
    </>
  )
}
