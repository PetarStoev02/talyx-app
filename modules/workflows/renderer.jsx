// @ts-check
import { useState } from 'react'
import { WorkflowEditor } from './editor-view.jsx'
import { EmptyState } from './empty.jsx'
import { Icon as WorkflowIcon } from './icons.jsx'
import { Failure, boardFailure } from './failure.jsx'
import { InboxPage } from './inbox-page.jsx'
import { BoardSkeleton, Loading, SidebarSkeleton } from './loading.jsx'
import {
  EDITOR_SECTION,
  checkAgain,
  hostCreates,
  INBOX_SECTION,
  newTask,
  openEditor,
  openSection,
  reloadBoard,
  setBoard,
  usePageState
} from './page-state.js'
import { waitsOnYou } from './status.js'
import { sectionsByWorkflow } from './sections.js'
import { WorkflowGroup, useFolds } from './sidebar-rows.jsx'
import { WorkflowPage } from './workflow-page.jsx'
import { useLeavePage } from './hooks/use-leave-page.js'
import { useLoadBoard } from './hooks/use-load-board.js'
import { useLoadIssues } from './hooks/use-load-issues.js'
import { useReportWaiting } from './hooks/use-report-waiting.js'
import { useRunWatcher } from './hooks/use-run-watcher.js'

/** @typedef {import('./channels.js').Invoke} Invoke */
/** @typedef {import('./page-state.js').Board} Board */
/** @typedef {import('./sections.js').TaskSections & { active: number }} Sections */

/**
 * The Workflows page. Talyx's sidebar holds the Inbox and the workflows (Sidebar below): tasks
 * start in the Inbox, and each workflow opens on its Tasks screen, or on its editor.
 * @param {import('./channels.js').PageProps} props
 */
export default function Workflows(props) {
  const invoke = useHostInvoke(props.invoke)
  const { section, board, editing } = usePageState()
  useLoadBoard(invoke)
  useLeavePage()
  // Talyx that mounts Background watches there, also while this page is closed.
  useRunWatcher(invoke, board.state === 'ready' && !hostWatches() ? board.value : null)
  if (board.state === 'failed')
    return (
      <div className="wf-root wf-padded">
        <Failure {...boardFailure(board.message)} onRetry={() => reloadBoard(invoke)} />
      </div>
    )
  if (board.state === 'loading') return <BoardSkeleton />
  const workflow = board.value.workflows.find((candidate) => candidate.id === section) ?? null
  const editingKnown = editing === null || board.value.workflows.some((w) => w.id === editing)
  return (
    <div className="wf-root">
      <div className="wf-page">
        {/* Talyx before module sidebars draws none: the page carries its own navigation then. */}
        {!hostDrawsSidebar() && (
          <div className="wf-own-sidebar">
            <Sidebar invoke={invoke} />
          </div>
        )}
        {section === EDITOR_SECTION && editingKnown ? (
          <EditorSection invoke={invoke} board={board.value} editing={editing} />
        ) : workflow ? (
          <WorkflowPage key={workflow.id} workflow={workflow} board={board.value} invoke={invoke} />
        ) : board.value.workflows.length === 0 ? (
          <NoWorkflows />
        ) : (
          <InboxPage board={board.value} invoke={invoke} />
        )}
      </div>
    </div>
  )
}

function NoWorkflows() {
  return (
    <div className="wf-pane-detail">
      <EmptyState
        title="No workflows yet"
        icon="flow"
        action={{ label: 'New workflow', onClick: () => openEditor(null) }}
      >
        A workflow is a set of steps your bots follow for a GitHub issue or a task you type.
      </EmptyState>
    </div>
  )
}

/**
 * The editor on a saved workflow, or on an empty canvas; Save shows the saved workflow.
 * @param {{ invoke: Invoke, board: Board, editing: string | null }} props
 */
function EditorSection({ invoke, board, editing }) {
  const workflow = board.workflows.find((candidate) => candidate.id === editing) ?? null
  /** @param {{ board: Board, saved: string }} answer */
  const saved = ({ board: after, saved: id }) => {
    setBoard(after)
    openSection(id)
  }
  return (
    <div className="wf-pane-detail wf-pane-editor">
      <WorkflowEditor
        key={editing ?? 'new'}
        workflow={workflow}
        invoke={invoke}
        onSaved={saved}
        onCancel={() => openSection(workflow?.id ?? null)}
      />
    </div>
  )
}

/**
 * Mounted by Talyx while the module runs, whatever page is open: watches the runs, and marks the
 * Workflows button in Talyx's dock while any task waits on you.
 * @param {import('./channels.js').PageProps & Omit<import('talyx-module-host').ModuleBackgroundProps, 'invoke'>} props
 */
export function Background({ invoke, setNeedsYou }) {
  const { board, statuses } = usePageState()
  useLoadBoard(invoke)
  const runs = board.state === 'ready' ? board.value.runs : null
  useRunWatcher(invoke, board.state === 'ready' ? board.value : null)
  const waiting = runs ? runs.filter((run) => waitsOnYou(statuses[run.issue])).length : 0
  useReportWaiting(setNeedsYou, waiting)
  return null
}

/**
 * Talyx hands the page and the sidebar a new `invoke` on each render, every one bound to this module
 * and alike, so the first one stands for all: effects that list it then run once, not every render.
 * @param {Invoke} invoke
 */
function useHostInvoke(invoke) {
  const [first] = useState(() => invoke)
  return first
}

/** True where Talyx mounts Background; older Talyx has none, so the page watches while open. */
function hostWatches() {
  return window.talyxModuleHost?.background === true
}

function hostDrawsSidebar() {
  return window.talyxModuleHost?.sidebar === true
}

/**
 * In Talyx's sidebar while the page is open: the Inbox (and how many tasks need you), then every
 * workflow (and how many tasks it runs).
 * @param {import('./channels.js').PageProps} props
 */
export function Sidebar(props) {
  const invoke = useHostInvoke(props.invoke)
  const { section, board, editing, statuses, issues, run: chosen } = usePageState()
  const folds = useFolds()
  useLoadBoard(invoke)
  // For the Inbox row's count; read once, shared with the Inbox page.
  useLoadIssues(invoke)
  const workflows = board.state === 'ready' ? board.value.workflows : []
  const runs = board.state === 'ready' ? board.value.runs : []
  const waiting = runs.filter((run) => waitsOnYou(statuses[run.issue])).length
  const finished = board.state === 'ready' ? (board.value.finished ?? []) : []
  const sections = sectionsByWorkflow(workflows, runs, finished, statuses)
  const inbox = section === INBOX_SECTION || !workflows.some((w) => w.id === section)
  return (
    <nav className="wf-sidebar" aria-label="Workflows">
      {board.state === 'ready' && (
        <SidebarItem
          current={inbox && section !== EDITOR_SECTION}
          onOpen={() => openSection(null)}
          icon={<WorkflowIcon name="inbox" />}
          label="Inbox"
          meta={<InboxMeta waiting={waiting} issues={issues} />}
        />
      )}
      <h2 className="wf-heading wf-sidebar-heading">Workflows</h2>
      {board.state === 'loading' && (
        <Loading label="Loading workflows…">
          <SidebarSkeleton count={3} />
        </Loading>
      )}
      {/* The page says what failed and offers Try again; here, only what failed. */}
      {board.state === 'failed' && <p className="wf-error">{boardFailure(board.message).title}</p>}
      {board.state === 'ready' && <CheckNotes />}
      {workflows.map((workflow) => (
        <WorkflowGroup
          key={workflow.id}
          workflow={workflow}
          // sectionsByWorkflow has an entry for every workflow it was given.
          sections={/** @type {Sections} */ (sections.get(workflow.id))}
          invoke={invoke}
          current={
            section === workflow.id || (section === EDITOR_SECTION && editing === workflow.id)
          }
          chosen={section === workflow.id ? chosen : null}
          folds={folds}
        />
      ))}
      {/* Talyx's sidebar + makes workflows; a Talyx without it gets this row instead. */}
      {board.state === 'ready' && !hostCreates() && (
        <SidebarItem
          current={section === EDITOR_SECTION && editing === null}
          onOpen={() => openEditor(null)}
          icon={
            <span className="wf-plus" aria-hidden="true">
              +
            </span>
          }
          label="New workflow"
        />
      )}
    </nav>
  )
}

/**
 * The Inbox row's right side: how many tasks need you when any do, else how many issues it lists
 * (All's count), as Talyx's folder counts; nothing while the issues load.
 * @param {{ waiting: number, issues: import('./page-state.js').PageState['issues'] }} props
 */
function InboxMeta({ waiting, issues }) {
  if (waiting > 0)
    return (
      <span className="wf-badge">
        {waiting} {waiting === 1 ? 'needs' : 'need'} you
      </span>
    )
  if (issues.state !== 'ready') return null
  return <span className="wf-count">{issues.value.length}</span>
}

/**
 * @param {{
 *   current: boolean,
 *   onOpen: () => void,
 *   icon: React.ReactNode,
 *   label: string,
 *   meta?: React.ReactNode
 * }} props
 */
function SidebarItem({ current, onOpen, icon, label, meta }) {
  return (
    <button
      type="button"
      className="wf-list-item"
      aria-current={current ? 'page' : undefined}
      onClick={onOpen}
    >
      {icon}
      <span className="wf-title">{label}</span>
      {meta}
    </button>
  )
}

/** What the sidebar's + makes while Workflows is open: a task (typed, in the Inbox), a workflow. */
export const createLabel = 'Add a task or a workflow'

/** @returns {import('talyx-module-host').ModuleCreateItem[]} */
export function createItems() {
  return [
    { id: 'task', label: 'New task', icon: 'task', run: newTask },
    { id: 'workflow', label: 'New workflow', icon: 'workflow', run: () => openEditor(null) }
  ]
}

/** On the Workflows button in Talyx's sidebar switch. */
export function Icon() {
  return <WorkflowIcon name="flow" />
}

const CHECKED = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })

/**
 * What the last status check could not do, once, under the workflows: statuses stay as last read.
 * Unchanged from check to check, so a screen reader hears it once, not on every check.
 */
function CheckNotes() {
  const { checks } = usePageState()
  return (
    <>
      {checks.readFailed && (
        <Failure
          title={
            checks.readAt
              ? `Status could not be updated. Last checked ${CHECKED.format(new Date(checks.readAt))}.`
              : 'Status could not be updated.'
          }
          onRetry={checkAgain}
        />
      )}
      {checks.finishFailed && (
        <Failure
          title="Talyx could not move the task to Done."
          notes={[checks.finishReason]}
          onRetry={checkAgain}
        />
      )}
      {checks.routinesFailed && (
        <p className="wf-note wf-check-note">
          Talyx could not update the bots’ status checks. It tries again on the next check.
        </p>
      )}
    </>
  )
}
