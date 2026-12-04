// @ts-check
import { useId, useRef, useState } from 'react'
import { EmptyState } from './empty.jsx'
import { LeaveDialog } from './confirm-dialog.jsx'
import { openEditor, openSection, setComposing, setTaskDraft, usePageState } from './page-state.js'
import { useUnsaved } from './hooks/use-unsaved.js'
import { WorkflowMark } from './avatar.jsx'
import { Listbox } from './listbox.jsx'
import { useStartTasks } from './start-form.jsx'
import { counted, startLabel } from './status.js'
import { startKind } from './workflow.js'
import { CHANNELS } from './channels.js'

/** @typedef {import('./channels.js').Invoke} Invoke */
/** @typedef {import('./page-state.js').Board['workflows'][number]} BoardWorkflow */

/**
 * New task, in the Inbox: tasks you type (one box each), the links they share, and the workflow
 * that starts from a typed task to run them through. Each box becomes its own task.
 * @param {{ board: import('./page-state.js').Board, invoke: Invoke }} props
 */
export function NewTasks({ board, invoke }) {
  const { taskFormKey } = usePageState()
  const workflows = board.workflows.filter((workflow) => startKind(workflow) === 'start-task')
  if (workflows.length === 0)
    return (
      <aside className="wf-detail wf-detail-empty">
        <EmptyState
          title="No workflow starts from a task you type"
          action={{ label: 'New workflow', onClick: () => openEditor(null) }}
        >
          Make one whose first block is “Task you type”, and start typed tasks on it here.
        </EmptyState>
      </aside>
    )
  const blocked = workflows.every((workflow) => workflow.problems.length > 0)
  if (blocked) return <TaskWorkflowsBlocked workflow={workflows[0]} />
  return (
    <aside className="wf-detail" aria-label="New task">
      <NewTasksForm key={taskFormKey} workflows={workflows} invoke={invoke} />
    </aside>
  )
}

/**
 * Every typed-task workflow has something to fix: what, and the way to fix it.
 * @param {{ workflow: BoardWorkflow }} props
 */
function TaskWorkflowsBlocked({ workflow }) {
  return (
    <aside className="wf-detail wf-detail-empty">
      <EmptyState
        title="No workflow for typed tasks can run yet"
        action={{ label: 'Edit workflow', onClick: () => openEditor(workflow.id) }}
      >
        “{workflow.name}” cannot run yet: {workflow.problems[0]}
      </EmptyState>
    </aside>
  )
}

const NO_TASK_TYPED = 'Type a task to start.'

/** @param {{ workflows: BoardWorkflow[], invoke: Invoke }} props */
function NewTasksForm({ workflows, invoke }) {
  const id = useId()
  const { boxes, setText, addBox, removeBox, keepOnly } = useTaskBoxes()
  const [links, setLinks] = useState('')
  const [chosen, setChosen] = useState(/** @type {string | null} */ (null))
  const [failures, setFailures] = useState(/** @type {Record<string, string>} */ ({}))
  const [started, setStarted] = useState(
    /** @type {{ count: number, workflowId: string } | null} */ (null)
  )
  const { start, starting } = useStartTasks(invoke)
  const ready = workflows.filter((workflow) => workflow.problems.length === 0)
  // NewTasks shows this form only while some workflow can run, so one is always chosen.
  const workflowId = /** @type {string} */ (
    ready.some((workflow) => workflow.id === chosen) ? chosen : ready[0]?.id
  )
  const typed = boxes.filter((box) => box.text.trim())
  // Text or links typed and not started: leaving Workflows for Talyx's own asks first.
  const drafted = typed.length > 0 || links.trim() !== ''
  useUnsaved(drafted, setTaskDraft)
  const fields = useRef(/** @type {Record<string, HTMLTextAreaElement | null>} */ ({}))
  /**
   * Typing in the empty box clears its "type a task" failure. A failure from main stays until
   * the next Start, since editing the text does not answer it.
   * @param {string} key
   * @param {string} text
   */
  const edit = (key, text) => {
    setText(key, text)
    setFailures((current) => {
      if (current[key] !== NO_TASK_TYPED) return current
      const { [key]: _cleared, ...rest } = current
      return rest
    })
  }
  /** @param {React.FormEvent<HTMLFormElement>} event */
  const submit = async (event) => {
    event.preventDefault()
    if (typed.length === 0) {
      setFailures({ [boxes[0].key]: NO_TASK_TYPED })
      return fields.current[boxes[0].key]?.focus()
    }
    const items = typed.map((box) => ({
      action: CHANNELS.START_TASK,
      input: { workflowId, text: box.text, links: links.split('\n') },
      key: box.key
    }))
    const result = await start(items)
    setFailures(result.failures)
    setStarted(result.started.length > 0 ? { count: result.started.length, workflowId } : null)
    keepOnly(Object.keys(result.failures))
    if (Object.keys(result.failures).length === 0) setLinks('')
  }
  return (
    <form className="wf-start-tasks" onSubmit={submit} aria-labelledby={`${id}-title`}>
      <LeaveDialog title="Discard this new task?">
        What you typed will be lost. Tasks already started are not affected.
      </LeaveDialog>
      <div className="wf-detail-scroll">
        <header className="wf-panel-head">
          <h3 id={`${id}-title`}>New task</h3>
          <p className="wf-note">What should the bots do? Each box becomes its own task.</p>
        </header>
        {boxes.map((box, index) => (
          <div key={box.key} className="wf-task-box">
            <label className="wf-field">
              <span className="wf-sr">Task {index + 1}</span>
              <textarea
                ref={(element) => {
                  fields.current[box.key] = element
                }}
                rows={3}
                aria-invalid={failures[box.key] ? 'true' : undefined}
                aria-describedby={failures[box.key] ? `${id}-error-${box.key}` : undefined}
                value={box.text}
                onChange={(event) => edit(box.key, event.target.value)}
                placeholder="For example: compare three hosting providers for the website."
              />
            </label>
            {boxes.length > 1 && (
              <button type="button" className="wf-link" onClick={() => removeBox(box.key)}>
                Remove<span className="wf-sr"> task {index + 1}</span>
              </button>
            )}
            {failures[box.key] && (
              <p id={`${id}-error-${box.key}`} className="wf-error" role="alert">
                {failures[box.key]}
              </p>
            )}
          </div>
        ))}
        <button type="button" className="wf-more wf-another" onClick={addBox}>
          + Another task
        </button>
        <label className="wf-field">
          <span>Links (optional, one per line)</span>
          <textarea
            rows={2}
            value={links}
            onChange={(event) => setLinks(event.target.value)}
            placeholder="https://"
          />
        </label>
        <TaskWorkflowPicker workflows={workflows} value={workflowId} onChoose={setChosen} />
        {started && (
          <p className="wf-note" role="status">
            Started {counted(started.count, 'task')}.{' '}
            <button
              type="button"
              className="wf-link"
              onClick={() => openSection(started.workflowId)}
            >
              See them
            </button>
          </p>
        )}
      </div>
      <footer className="wf-detail-foot wf-start-bar">
        <button type="submit" className="wf-button wf-button-primary" disabled={starting}>
          {starting ? 'Starting…' : startLabel(typed.length)}
        </button>
        <button
          type="button"
          className="wf-button wf-button-quiet"
          onClick={() => setComposing(false)}
        >
          Cancel
        </button>
      </footer>
    </form>
  )
}

/** One box per task, each with a key that stays put while boxes come and go. */
function useTaskBoxes() {
  const next = useRef(1)
  const fresh = () => ({ key: String(next.current++), text: '' })
  const [boxes, setBoxes] = useState([{ key: '0', text: '' }])
  return {
    boxes,
    setText: (/** @type {string} */ key, /** @type {string} */ text) =>
      setBoxes((current) => current.map((box) => (box.key === key ? { ...box, text } : box))),
    addBox: () => setBoxes((current) => [...current, fresh()]),
    removeBox: (/** @type {string} */ key) =>
      setBoxes((current) => current.filter((box) => box.key !== key)),
    // After a Start: the boxes whose task failed stay, to fix; with none left, one empty box.
    keepOnly: (/** @type {string[]} */ keys) =>
      setBoxes((current) => {
        const kept = current.filter((box) => keys.includes(box.key))
        return kept.length > 0 ? kept : [fresh()]
      })
  }
}

/**
 * The workflows that start from a typed task; one that cannot run yet says so.
 * @param {{ workflows: BoardWorkflow[], value: string, onChoose: (id: string) => void }} props
 */
function TaskWorkflowPicker({ workflows, value, onChoose }) {
  const options = workflows.map((workflow) => ({
    value: workflow.id,
    label: workflow.name,
    mark: <WorkflowMark workflow={workflow} />,
    disabled: workflow.problems.length > 0,
    reason: workflow.problems.length > 0 ? 'Cannot run yet' : null
  }))
  return (
    <label className="wf-field wf-picker">
      <span>Workflow</span>
      <Listbox label="Workflow" value={value} options={options} onChange={onChoose} />
    </label>
  )
}
