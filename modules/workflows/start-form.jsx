// @ts-check
import { useId, useRef, useState } from 'react'
import { EmptyState } from './empty.jsx'
import { useCheckouts } from './hooks/use-checkouts.js'
import { startTasks } from './live.js'
import { WorkflowMark } from './avatar.jsx'
import { Listbox } from './listbox.jsx'
import {
  clearPicked,
  noteSendFailures,
  noteStarted,
  openEditor,
  setBoard,
  unpick
} from './page-state.js'
import { counted, startLabel } from './status.js'
import { startKind } from './workflow.js'
import { CHANNELS } from './channels.js'

/** @typedef {import('./channels.js').Invoke} Invoke */
/** @typedef {import('./page-state.js').Board} Board */
/** @typedef {Board['workflows'][number]} BoardWorkflow */
/** @typedef {Board['repos'][number]} BoardRepo */
/** @typedef {import('./github.js').Issue} Issue */
/** @typedef {(workflowId: string) => void} OnShowWorkflow */
/** @typedef {(element: HTMLElement | null) => void} ControlRef */
/** @typedef {import('./hooks/use-checkouts.js').FolderOption} FolderOption */
/** @typedef {import('./hooks/use-checkouts.js').Checkouts} Checkouts */

/**
 * No workflow to start on: none at all, or none that can run yet.
 * @param {{ workflows: BoardWorkflow[], onShowWorkflow: OnShowWorkflow }} props
 */
function StartUnavailable({ workflows, onShowWorkflow }) {
  return (
    <section className="wf-start">
      <h3>Start a task</h3>
      {workflows.length === 0 ? (
        <EmptyState
          title="No workflow starts from an issue"
          action={{ label: 'New workflow', onClick: () => openEditor(null) }}
        >
          A workflow that starts from a GitHub issue carries it from plan to merged PR. Once you
          have one, you can start tasks from issues on it.
        </EmptyState>
      ) : (
        <EmptyState
          title="No workflow can run yet"
          action={{ label: 'See what to fix', onClick: () => onShowWorkflow(workflows[0].id) }}
        >
          Every workflow has something to fix before it can take an issue.
        </EmptyState>
      )}
    </section>
  )
}

/**
 * Starts tasks (startTasks: one after another, then their briefs to Talyx) and shows the new
 * board; a brief that did not arrive is told by its task's Send button. Resolves to what started
 * and why the others did not.
 * @param {Invoke} invoke
 */
export function useStartTasks(invoke) {
  const [starting, setStarting] = useState(false)
  /** @param {Parameters<typeof startTasks>[1]} items */
  const start = async (items) => {
    setStarting(true)
    try {
      const result = await startTasks(invoke, items)
      if (result.board) setBoard(result.board)
      noteSendFailures(result.sendFailures)
      return result
    } finally {
      setStarting(false)
    }
  }
  return { start, starting }
}

// The picker's option that starts each issue on the workflow its repo is linked to.
const LINKED = 'linked'

/**
 * The Inbox's ticked issues, started together: each becomes its own task, on the workflow you pick
 * (or each repo's linked one), in its repo's folder. A repo with no folder yet asks for it first.
 * @param {{ issues: Issue[], board: Board, invoke: Invoke, onShowWorkflow: OnShowWorkflow }} props
 */
export function StartIssues({ issues, board, invoke, onShowWorkflow }) {
  const workflows = board.workflows.filter((workflow) => startKind(workflow) === 'start-github')
  if (!workflows.some(canTakeIssues))
    return <StartUnavailable workflows={workflows} onShowWorkflow={onShowWorkflow} />
  return <StartIssuesForm issues={issues} board={board} invoke={invoke} />
}

/** @param {{ issues: Issue[], board: Board, invoke: Invoke }} props */
function StartIssuesForm({ issues, board, invoke }) {
  const [chosen, setChosen] = useState(/** @type {string | null} */ (null))
  const [folders, setFolders] = useState(/** @type {Record<string, string>} */ ({}))
  // The linked repos whose remembered folder you are changing (a checkout that moved, say).
  const [changing, setChanging] = useState(/** @type {string[]} */ ([]))
  const [failures, setFailures] = useState(/** @type {Record<string, string>} */ ({}))
  // The repo whose folder is missing, found on Start; its field says so and takes focus.
  const [missing, setMissing] = useState(/** @type {string | null} */ (null))
  const folderFields = useRef(/** @type {Record<string, HTMLElement | null>} */ ({}))
  const { start, starting } = useStartTasks(invoke)
  const repos = [...new Set(issues.map((issue) => issue.repo))]
  const links = new Map(board.repos.map((link) => [link.repo, link]))
  const picker = workflowPicker(board.workflows, repos, links)
  const workflowId = chosen !== null && picker.allows(chosen) ? chosen : picker.initial
  /** @param {string} repo */
  const folderOf = (repo) => folders[repo] ?? links.get(repo)?.folder ?? ''
  const unlinked = repos.filter((repo) => !links.get(repo)?.folder)
  // LINKED is offered only when every repo has a linked workflow.
  /** @param {Issue} issue */
  const workflowOf = (issue) =>
    workflowId === LINKED ? /** @type {BoardRepo} */ (links.get(issue.repo)).workflowId : workflowId
  /** @param {React.FormEvent<HTMLFormElement>} event */
  const submit = async (event) => {
    event.preventDefault()
    const without = repos.find((repo) => !folderOf(repo))
    setMissing(without ?? null)
    if (without) return folderFields.current[without]?.focus()
    const items = issues.map((issue) => ({
      action: CHANNELS.START,
      input: { issue, workflowId: workflowOf(issue), folder: folderOf(issue.repo) },
      key: issue.url
    }))
    const result = await start(items)
    setFailures(result.failures)
    const started = issues.filter((issue) => result.started.includes(issue.url))
    if (started.length > 0)
      noteStarted({
        count: started.length,
        workflowIds: [...new Set(started.map(workflowOf))]
      })
    unpick(result.started)
  }
  const count = issues.length
  const botMerges = issues.some(
    (issue) =>
      board.workflows.find((workflow) => workflow.id === workflowOf(issue))?.merge ===
      'bot-when-green'
  )
  return (
    <form className="wf-start-tasks" onSubmit={submit} noValidate aria-busy={starting}>
      <div className="wf-detail-scroll">
        <header className="wf-panel-head">
          <h3>{startLabel(count)}</h3>
          <p className="wf-note">
            {counted(count, 'issue')} · {counted(repos.length, 'repo')}. Each runs on its own.
          </p>
          {botMerges && (
            <p className="wf-note" role="note">
              The bot merges with no review from you. It reads the whole issue and its comments, and
              anyone who can write there can try to steer it: use this only where you trust everyone
              who can.
            </p>
          )}
        </header>
        <ul className="wf-picked">
          {issues.map((issue) => (
            <li key={issue.url}>
              <span className="wf-number">
                {issue.repo.split('/')[1]}#{issue.number}
              </span>
              <span>{issue.title}</span>
              {failures[issue.url] && (
                <p className="wf-error" role="alert">
                  {failures[issue.url]}
                </p>
              )}
            </li>
          ))}
        </ul>
        <WorkflowPicker picker={picker} value={workflowId} onChoose={setChosen} />
        {repos.map((repo) =>
          unlinked.includes(repo) || changing.includes(repo) ? (
            <FolderField
              key={repo}
              repo={repo}
              folder={folderOf(repo)}
              canPick={board.canPickFolder}
              invoke={invoke}
              onFolder={(folder) => setFolders((current) => ({ ...current, [repo]: folder }))}
              error={missing === repo && !folderOf(repo) ? `Choose where ${repo} is.` : null}
              controlRef={(element) => (folderFields.current[repo] = element)}
            />
          ) : (
            <p key={repo} className="wf-repo-folder">
              <span>
                {repo.split('/')[1]} ·{' '}
                {folders[repo] ?? /** @type {BoardRepo} */ (links.get(repo)).label}
              </span>
              <button
                type="button"
                className="wf-link"
                onClick={() => setChanging((current) => [...current, repo])}
              >
                Change folder
              </button>
            </p>
          )
        )}
      </div>
      <footer className="wf-detail-foot wf-start-bar">
        <button type="submit" className="wf-button wf-button-primary" disabled={starting}>
          {starting ? 'Starting…' : startLabel(count)}
        </button>
        <button type="button" className="wf-button wf-button-quiet" onClick={clearPicked}>
          Cancel
        </button>
      </footer>
    </form>
  )
}

/**
 * What the Inbox's last Start started, with the way to each workflow it went to.
 * @param {{ started: import('./page-state.js').Started, board: Board,
 *   onShowWorkflow: OnShowWorkflow }} props
 */
export function StartedNote({ started, board, onShowWorkflow }) {
  const names = new Map(board.workflows.map((workflow) => [workflow.id, workflow.name]))
  return (
    <aside className="wf-detail wf-detail-empty wf-arrive" aria-label="Started">
      <div className="wf-empty-state" role="status">
        <p className="wf-empty-title">Started {counted(started.count, 'task')}</p>
        <p className="wf-note">
          See {started.count === 1 ? 'it' : 'them'} in{' '}
          {started.workflowIds.map((id, index) => (
            <span key={id}>
              {index > 0 && ', '}
              <button type="button" className="wf-link" onClick={() => onShowWorkflow(id)}>
                {names.get(id) ?? id}
              </button>
            </span>
          ))}
          , or pick more issues.
        </p>
      </div>
    </aside>
  )
}

/**
 * A workflow that can take a GitHub issue now.
 * @param {BoardWorkflow} workflow
 */
function canTakeIssues(workflow) {
  return startKind(workflow) === 'start-github' && workflow.problems.length === 0
}

/**
 * Why a workflow cannot take the picked issues, or null when it can.
 * @param {BoardWorkflow} workflow
 */
function issueBlocker(workflow) {
  if (startKind(workflow) !== 'start-github') return 'Starts from a task you type'
  return workflow.problems.length > 0 ? 'Cannot run yet' : null
}

/**
 * The picker's choices for issues from `repos`: each repo's linked workflow when they differ
 * (LINKED), else the one they share, else the first that can take issues.
 * @param {BoardWorkflow[]} workflows
 * @param {string[]} repos
 * @param {Map<string, BoardRepo>} links
 */
function workflowPicker(workflows, repos, links) {
  const usable = new Set(workflows.filter(canTakeIssues).map((workflow) => workflow.id))
  const linked = repos
    .map((repo) => links.get(repo)?.workflowId)
    .filter((id) => id !== undefined && usable.has(id))
  const shared = [...new Set(linked)]
  const eachLinked = linked.length === repos.length && shared.length > 1
  return {
    eachLinked,
    options: workflows.map((workflow) => ({ workflow, blocker: issueBlocker(workflow) })),
    initial: eachLinked ? LINKED : (shared[0] ?? [...usable][0] ?? ''),
    /** @param {string} id */
    allows: (id) => (id === LINKED ? eachLinked : usable.has(id))
  }
}

/**
 * Every workflow as an option, with its block; one that cannot take the issues says why.
 * @param {{ picker: ReturnType<typeof workflowPicker>, value: string,
 *   onChoose: (workflowId: string) => void }} props
 */
function WorkflowPicker({ picker, value, onChoose }) {
  /** @type {import('./listbox.jsx').ListboxOption[]} */
  const options = [
    ...(picker.eachLinked ? [{ value: LINKED, label: 'Linked workflow for each repo' }] : []),
    ...picker.options.map(({ workflow, blocker }) => ({
      value: workflow.id,
      label: workflow.name,
      mark: <WorkflowMark workflow={workflow} />,
      disabled: blocker !== null,
      reason: blocker
    }))
  ]
  return (
    <label className="wf-field wf-picker">
      <span>Workflow</span>
      <Listbox label="Workflow" value={value} options={options} onChange={onChoose} />
    </label>
  )
}

/**
 * Where the repo is on this computer, in one row: the checkouts Talyx found by their git remote
 * (and any folder chosen before), or another from the system's chooser. A Talyx without the
 * chooser and with no checkout found gets a typed path.
 * @param {{ repo: string, folder: string, canPick: boolean, invoke: Invoke,
 *   onFolder: (folder: string) => void, error: string | null, controlRef: ControlRef }} props
 */
function FolderField({ repo, folder, canPick, invoke, onFolder, error, controlRef }) {
  const id = useId()
  const found = useCheckouts(invoke, repo, (first) => !folder && first && onFolder(first.path))
  const picker = usePickFolder(invoke, repo, onFolder)
  if (!canPick && found.state === 'ready' && found.options.length === 0)
    return (
      <TypedFolder
        repo={repo}
        folder={folder}
        onFolder={onFolder}
        error={error}
        controlRef={controlRef}
      />
    )
  const options = folderOptions(found, picker.picked, folder)
  const listed = options.length > 0 || found.state === 'loading'
  return (
    <div className="wf-field wf-folder">
      <label htmlFor={listed ? id : undefined}>Where is {repo}?</label>
      <div className="wf-folder-row">
        {listed ? (
          <Listbox
            buttonId={id}
            buttonRef={controlRef}
            label={`Where is ${repo}?`}
            value={folder}
            disabled={found.state === 'loading'}
            placeholder={found.state === 'loading' ? 'Looking in your code folders…' : 'Choose…'}
            describedBy={error ? `${id}-error` : undefined}
            options={options.map((option) => ({ value: option.path, label: option.label }))}
            onChange={onFolder}
          />
        ) : (
          <span id={id} className="wf-note">
            Not found in ~/Code or your other code folders.
          </span>
        )}
        {canPick && (
          <button
            type="button"
            className="wf-button"
            ref={listed ? undefined : controlRef}
            onClick={picker.pick}
          >
            Choose folder…
          </button>
        )}
      </div>
      {found.state === 'failed' && <p className="wf-note">{found.message}</p>}
      {(error ?? picker.error) && (
        <p id={`${id}-error`} className="wf-error" role="alert">
          {error ?? picker.error}
        </p>
      )}
    </div>
  )
}

/**
 * The checkouts found, the folders chosen here, and the folder now set even if neither lists it.
 * @param {Checkouts} found
 * @param {FolderOption[]} picked
 * @param {string} folder
 */
function folderOptions(found, picked, folder) {
  const known = found.state === 'ready' ? found.options : []
  const options = [...known, ...picked.filter((p) => !known.some((k) => k.path === p.path))]
  if (folder && !options.some((option) => option.path === folder))
    options.push({ path: folder, label: folder })
  return options
}

/**
 * @param {Invoke} invoke
 * @param {string} repo
 * @param {(folder: string) => void} onFolder
 */
function usePickFolder(invoke, repo, onFolder) {
  const [picked, setPicked] = useState(/** @type {FolderOption[]} */ ([]))
  const [error, setError] = useState(/** @type {string | null} */ (null))
  const pick = () => {
    setError(null)
    invoke(CHANNELS.PICK_FOLDER, { repo }).then(
      (value) => {
        const result =
          /** @type {{ cancelled: true } | { cancelled: false, folder: FolderOption }} */ (value)
        if (result.cancelled) return
        setPicked((current) => [
          ...current.filter((option) => option.path !== result.folder.path),
          result.folder
        ])
        onFolder(result.folder.path)
      },
      (failure) => setError(failure.message)
    )
  }
  return { picked, pick, error }
}

/**
 * @param {{ repo: string, folder: string, onFolder: (folder: string) => void,
 *   error: string | null, controlRef: ControlRef }} props
 */
function TypedFolder({ repo, folder, onFolder, error, controlRef }) {
  const id = useId()
  return (
    <label className="wf-field">
      <span>Where is {repo}?</span>
      <input
        ref={controlRef}
        type="text"
        value={folder}
        placeholder="~/Code/my-repo"
        spellCheck={false}
        autoComplete="off"
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? id : undefined}
        onChange={(event) => onFolder(event.target.value)}
      />
      {error && (
        <span id={id} className="wf-error" role="alert">
          {error}
        </span>
      )}
    </label>
  )
}
