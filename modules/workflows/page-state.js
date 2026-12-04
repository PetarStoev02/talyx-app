// @ts-check
// What the page and the sidebar share: which section is open and the workflows board. Talyx imports
// renderer.js once per version, so both read this one module-level state.
import { useSyncExternalStore } from 'react'
import { mergeIssues, refreshNote, refreshedIssue, togglePick } from './inbox.js'
import { isViewing } from './sections.js'
import { seenTracker } from './seen.js'
import { CHANNELS } from './channels.js'

/** @typedef {import('./channels.js').Invoke} Invoke */
/** @typedef {import('./status.js').PageStatus} PageStatus */
/** @typedef {import('./runs.js').FinishedRun} FinishedRun */
/** @typedef {import('./live.js').SendFailure} SendFailure */
/** @typedef {import('./github.js').Issue} Issue */

/**
 * A run as the board lists it: as stored, with the brief Talyx gets.
 * @typedef {import('./runs.js').Run & { brief: string }} BoardRun
 */

/**
 * What main answers for the board (and after each change to it): the store, each workflow with
 * what keeps it from running, each repo link with its folder as shown.
 * @typedef {object} Board
 * @property {boolean} canPickFolder False on a Talyx without the folder chooser.
 * @property {(import('./workflow.js').Workflow & { problems: string[] })[]} workflows
 * @property {(import('./store.js').RepoLink & { label: string })[]} repos
 * @property {BoardRun[]} runs
 * @property {FinishedRun[]} finished
 */

/**
 * A read from main: on its way, in hand, or why it failed.
 * @template T
 * @typedef {{ state: 'loading' } | { state: 'ready', value: T } | { state: 'failed', message: string }} Loadable
 */

/**
 * The last GitHub refresh: on its way, done (the urls it added and what to say about it), or why
 * it failed.
 * @typedef {{ state: 'refreshing' }
 *   | { state: 'done', added: string[], note: string }
 *   | { state: 'failed', message: string }} Refresh
 */

/**
 * @typedef {object} Checks
 * @property {boolean} readFailed
 * @property {number | null} readAt
 * @property {boolean} finishFailed
 * @property {string | null} finishReason
 * @property {boolean} routinesFailed
 */

/**
 * A run you answered, by the activity it had then: how many lines and the newest one.
 * @typedef {{ at: number, count: number, last: string | null }} AnsweredMark
 */

/**
 * What the Inbox's last Start started.
 * @typedef {{ count: number, workflowIds: string[] }} Started
 */

/**
 * The one state the page and the sidebar share; each field's meaning is beside its initial value.
 * @typedef {object} PageState
 * @property {string} section EDITOR_SECTION, INBOX_SECTION or a workflow's id.
 * @property {string | null} editing
 * @property {Issue | null} issue
 * @property {Record<string, Issue>} picked
 * @property {Started | null} started
 * @property {boolean} composing
 * @property {boolean} panelHidden
 * @property {boolean} details
 * @property {Loadable<Board>} board
 * @property {Loadable<Issue[]>} issues
 * @property {Refresh | null} refresh
 * @property {Record<string, PageStatus>} statuses
 * @property {string | null} run
 * @property {string | null} step
 * @property {boolean} dirty
 * @property {PagePatch | 'host' | null} leave The patch a confirmed leave applies, or 'host'.
 * @property {boolean} taskDraft
 * @property {number} taskFormKey
 * @property {Checks} checks
 * @property {number} checkAsked
 * @property {Record<string, Date>} mergeAsked
 * @property {Record<string, AnsweredMark>} answered
 * @property {Record<string, string>} sendFailures
 */

/** @typedef {Partial<PageState>} PagePatch */

const EDITOR = 'editor'
const INBOX = 'inbox'
/** @type {PageState} */
let state = {
  // The Inbox, a workflow (its id), or the editor.
  section: INBOX,
  // The workflow open in the editor (null for a new one), while section is the editor.
  editing: null,
  // The issue opened from the Inbox, to read it.
  issue: null,
  // The Inbox's ticked issues, by url, to start together.
  picked: {},
  // What the Inbox's last Start started: { count, workflowIds }, until the next pick.
  started: null,
  // The Inbox's right pane holds the New task form.
  composing: false,
  // The page's header pill hid its panel; what it showed is kept, so the pill brings it back.
  panelHidden: false,
  // A workflow's details panel, opened from its header pill with no task or step open.
  details: false,
  board: { state: 'loading' },
  issues: { state: 'loading' },
  // The last GitHub ↻: refreshing, done ({ added: new urls, note }), or failed ({ message }).
  refresh: null,
  // Each sent run's status, by issue ref, from the last read of the bots' replies.
  statuses: {},
  // The run open on a workflow's Tasks screen or in the Inbox, by issue ref (a done task's too);
  // null opens a workflow's first run.
  run: null,
  // The pipeline block opened on a workflow's Tasks screen, by id: the right panel then shows
  // that step.
  step: null,
  // The editor has unsaved changes, so leaving it asks first; leave is where to, while it asks
  // (HOST_LEAVE when Talyx asks, for its own Agents, Settings or another module).
  dirty: false,
  leave: null,
  // The New task form holds text or links, so leaving the page for Talyx's own asks first too.
  taskDraft: false,
  // The New task form's identity: a discarded draft never comes back in a form still fading out.
  taskFormKey: 0,
  // The last status check: whether reading the bots' replies, taking finished tasks off or the
  // bots' status routines failed, and when every reply was last read (ms).
  checks: {
    readFailed: false,
    readAt: null,
    finishFailed: false,
    finishReason: null,
    routinesFailed: false
  },
  // Try again after a failed check asks the watcher for one now, by counting up.
  checkAsked: 0,
  // When "Let … merge" asked the bot, by run tag, so reopening the run never asks twice.
  mergeAsked: {},
  // Runs you answered at Needs you or Ready, by issue: the activity as it stood then, so the run
  // waits on the bot, not on you, until a newer status line arrives. In memory only.
  answered: {},
  // Why briefs sent for you did not arrive, by run tag, each shown by that run's Send button.
  sendFailures: {}
}
/** @type {Set<() => void>} */
const listeners = new Set()
/** @type {Promise<void> | null} */
let loading = null
/** @type {Promise<void> | null} */
let issuesLoading = null

/** @param {PagePatch} patch */
function set(patch) {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
  seen?.update(state)
  syncLeaveGuard()
}

/** @param {() => void} listener */
function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** @returns {PageState} */
export function usePageState() {
  return useSyncExternalStore(subscribe, () => state)
}

export const EDITOR_SECTION = EDITOR
export const INBOX_SECTION = INBOX

/** Whether Talyx's sidebar + makes tasks and workflows (createItems); an older Talyx does not. */
export function hostCreates() {
  return globalThis.window?.talyxModuleHost?.createItems === true
}

/** The header pill: hides the page's panel, keeping what it shows, or shows it again. */
export function togglePanelHidden() {
  if (state.panelHidden) return set({ panelHidden: false })
  hidePanel()
}

/**
 * Hides the page's panel, keeping what it shows, as a press beside it does. A hidden New task
 * loses what was typed in it, so with text in it, this asks first.
 */
export function hidePanel() {
  if (askToDiscardTask({ panelHidden: true })) return
  set({ panelHidden: true })
}

/** A workflow's details panel, from its header pill when no task or step was open. */
export function openDetails() {
  set({ details: true, panelHidden: false })
}

export function closeDetails() {
  set({ details: false })
}

/**
 * Opens the editor on a saved workflow's id, or on an empty canvas for null.
 * @param {string | null} workflowId
 */
export function openEditor(workflowId) {
  navigate({
    section: EDITOR,
    editing: workflowId,
    issue: null,
    composing: false,
    panelHidden: false
  })
}

/**
 * Opens a workflow by id, or the Inbox for null.
 * @param {string | null} section
 */
export function openSection(section) {
  navigate({
    section: section ?? INBOX,
    issue: null,
    run: null,
    step: null,
    composing: false,
    panelHidden: false,
    details: false
  })
}

/**
 * Whether a press on what the panel shows now should close it: the same item again, while the
 * panel is showing (hidden by the pill, the same item brings it back).
 * @param {boolean} same
 */
function pressedAgain(same) {
  return same && !state.panelHidden
}

/**
 * Opens one step of the pipeline in the right panel; the same step again closes it.
 * @param {string} blockId
 */
export function openStep(blockId) {
  noteOpener()
  set({
    step: pressedAgain(state.step === blockId) ? null : blockId,
    issue: null,
    panelHidden: false,
    details: false
  })
}

export function closeStep() {
  set({ step: null })
  returnFocus()
}

/**
 * Opens a workflow's Tasks screen on one of its runs; the open one again closes its panel.
 * @param {string} workflowId
 * @param {string} issue The run's issue ref.
 */
export function openRun(workflowId, issue) {
  if (pressedAgain(state.section === workflowId && state.run === issue && !state.step))
    return set({ run: null })
  if (state.section === workflowId) noteOpener()
  navigate({
    section: workflowId,
    issue: null,
    run: issue,
    step: null,
    panelHidden: false,
    details: false
  })
}

/**
 * A finished task, from the workflow's details panel: closing it shows the details again.
 * @param {Invoke} invoke
 * @param {FinishedRun} entry
 */
export function openDone(invoke, entry) {
  noteOpener()
  set({ run: entry.issue, step: null, panelHidden: false })
  if (isViewing(entry, state)) noteSeen(invoke, entry)
}

/**
 * A finished task from the sidebar: its workflow's page, with it open in the panel.
 * @param {Invoke} invoke
 * @param {FinishedRun} entry
 */
export function openFinished(invoke, entry) {
  // Shown already but never looked at (it finished while open): this press looks, not closes.
  if (isViewing(entry, state) && entry.seenAt === null && !seen?.isViewing(entry))
    return noteSeen(invoke, entry)
  openRun(entry.workflowId, entry.issue)
  // Pressed again, it closed instead: nothing is being looked at.
  if (isViewing(entry, state)) noteSeen(invoke, entry)
}

// The finished tasks you look at and leave (seen.js); made with the page's invoke.
/** @type {ReturnType<typeof seenTracker> | null} */
let seen = null

/**
 * @param {Invoke} invoke
 * @param {FinishedRun} entry
 */
function noteSeen(invoke, entry) {
  seen ??= seenTracker(invoke, (board) => setBoard(/** @type {Board} */ (board)))
  seen.view(entry)
}

/**
 * A task that finished while its panel was open, shown there now: looking at it from here on, so
 * leaving it marks it seen.
 * @param {Invoke} invoke
 * @param {FinishedRun} entry
 */
export function viewFinished(invoke, entry) {
  if (isViewing(entry, state)) noteSeen(invoke, entry)
}

/** Leaving the page: the finished task open in it counts as seen. */
export function leaveFinished() {
  seen?.leave()
}

/**
 * Opens a run that needs you in the Inbox's right pane; the open one again closes it.
 * @param {string} issue The run's issue ref.
 */
export function openInboxRun(issue) {
  if (pressedAgain(state.run === issue)) return set({ run: null })
  const patch = { run: issue, issue: null, composing: false, panelHidden: false }
  const focus = openerNow()
  if (askToDiscardTask(patch, focus)) return
  focus()
  set(patch)
}

/** Closes the task panel (and a step open in it); focus goes back to the card that opened it. */
export function closeTask() {
  set({ run: null, step: null })
  returnFocus()
}

/** The Inbox with the New task form open, from anywhere (Talyx's sidebar +). */
export function newTask() {
  // From Talyx's sidebar: no control on this page to give focus back to.
  opener = null
  navigate({
    section: INBOX,
    issue: null,
    run: null,
    step: null,
    composing: true,
    panelHidden: false
  })
}

/**
 * The Inbox's right pane: the New task form, or (false) back to what was there.
 * @param {boolean} composing
 */
export function setComposing(composing) {
  if (composing) noteOpener()
  const patch = { composing, issue: null, run: null, panelHidden: false }
  // Closing a New task with text in it asks first, as leaving the page does.
  if (!composing && askToDiscardTask(patch, () => returnFocus())) return
  set(patch)
  if (!composing) returnFocus()
}

/**
 * Ticks an Inbox issue, or unticks it; the right pane then shows what Start would start.
 * @param {Issue} issue
 */
export function togglePicked(issue) {
  const picked = togglePick(state.picked, issue)
  const patch = {
    picked,
    started: null,
    issue: null,
    run: null,
    composing: false,
    panelHidden: false
  }
  const first = Object.keys(state.picked).length === 0
  const remember = openerNow()
  const focus = () => {
    // The first pick opens the Start panel: its close and Cancel bring focus back here.
    if (first) remember()
    // The last untick closes the panel with focus on that box, already; nothing to give back later.
    if (Object.keys(picked).length === 0) opener = null
  }
  if (askToDiscardTask(patch, focus)) return
  focus()
  set(patch)
}

/**
 * Records what a Start started, for the Inbox's right pane to say so; null closes that.
 * @param {Started | null} started
 */
export function noteStarted(started) {
  set({ started, panelHidden: false })
  if (!started) returnFocus()
}

/** Unticks every picked issue, as the Start panel's Cancel does. */
export function clearPicked() {
  set({ picked: {} })
  returnFocus()
}

/**
 * Unticks the issues that started, by url.
 * @param {string[]} urls
 */
export function unpick(urls) {
  const picked = Object.fromEntries(
    Object.entries(state.picked).filter(([url]) => !urls.includes(url))
  )
  set({ picked })
}

/**
 * Leaving unsaved changes (the editor's, a typed task) waits for confirmLeave or cancelLeave.
 * @param {PagePatch} patch
 */
function navigate(patch) {
  // A question already open is answered first, never replaced (it may be Talyx's own).
  if (state.leave !== null) return
  // Opening the editor already on screen, or New task again, changes nothing to discard.
  if (state.section === EDITOR && patch.section === EDITOR && patch.editing === state.editing)
    return
  if (state.section === INBOX && state.composing && !state.panelHidden && patch.composing) return
  if (holdsUnsavedWork(state)) set({ leave: patch })
  else set({ ...patch, dirty: false, leave: null })
}

/**
 * A typed New task asks before `patch` replaces it (Discard changes applies the patch, Keep
 * editing keeps the form and what was picked); true when it asks, or a question is open already.
 * @param {PagePatch} patch
 * @param {(() => void) | null} [focus]
 */
function askToDiscardTask(patch, focus = null) {
  if (state.leave !== null) return true
  if (!(state.composing && state.taskDraft)) return false
  afterDiscard = focus
  set({ leave: patch })
  return true
}

// What a confirmed discard does once its patch is applied: the opener the action noted when it
// was pressed (not the dialog's button, focused by then). Kept only while the question is open.
/** @type {(() => void) | null} */
let afterDiscard = null

/** @param {boolean} dirty */
export function setEditorDirty(dirty) {
  if (state.dirty !== dirty) set({ dirty })
}

/** Discards the editor's changes (or the typed task) and goes where the user was heading. */
export function confirmLeave() {
  if (state.leave === HOST_LEAVE) return answerLeave(true, { dirty: false, taskDraft: false })
  const focus = afterDiscard
  afterDiscard = null
  focus?.()
  const taskFormKey = state.taskFormKey + (state.taskDraft ? 1 : 0)
  set({ ...state.leave, dirty: false, taskDraft: false, taskFormKey, leave: null })
}

export function cancelLeave() {
  afterDiscard = null
  if (state.leave === HOST_LEAVE) return answerLeave(false, {})
  set({ leave: null })
}

/** @param {boolean} taskDraft */
export function setTaskDraft(taskDraft) {
  if (state.taskDraft !== taskDraft) set({ taskDraft })
}

/**
 * Whether leaving the page now loses work: unsaved changes in the editor, or a typed task.
 * @param {PageState} page
 */
export function holdsUnsavedWork(page) {
  return (page.section === EDITOR && page.dirty) || page.taskDraft
}

const HOST_LEAVE = 'host'
// Whether Talyx holds this page's leave guard now, and the answer it waits for while it asks.
let guarded = false
/** @type {((leaving: boolean) => void) | null} */
let leaveAnswer = null

/**
 * While the page holds unsaved work, Talyx asks it before its own navigation (Agents, Settings,
 * another module) leaves: the Discard changes dialog answers. An older Talyx cannot ask.
 */
function syncLeaveGuard() {
  const hold = holdsUnsavedWork(state)
  if (hold === guarded) return
  guarded = hold
  globalThis.window?.talyxModuleHost?.setLeaveGuard?.(hold ? askToLeave : null)
}

/** @returns {Promise<boolean>} */
function askToLeave() {
  // Asked again while asking (a second press in Talyx): the first answer is stay.
  leaveAnswer?.(false)
  return new Promise((resolve) => {
    leaveAnswer = resolve
    set({ leave: HOST_LEAVE })
  })
}

/**
 * @param {boolean} leaving
 * @param {PagePatch} patch
 */
function answerLeave(leaving, patch) {
  const answer = leaveAnswer
  leaveAnswer = null
  set({ ...patch, leave: null })
  answer?.(leaving)
}

/** The page is gone: nothing left for Talyx to ask about. */
export function dropLeaveGuard() {
  afterDiscard = null
  leaveAnswer?.(true)
  leaveAnswer = null
  set({ dirty: false, taskDraft: false, leave: null })
}

/**
 * Opens an issue from the Inbox in its right pane; the open one again closes it.
 * @param {Issue} issue
 */
export function openIssue(issue) {
  if (pressedAgain(state.issue?.url === issue.url)) return set({ issue: null })
  const patch = { issue, run: null, step: null, composing: false, panelHidden: false }
  const focus = openerNow()
  if (askToDiscardTask(patch, focus)) return
  focus()
  set(patch)
}

export function closeIssue() {
  set({ issue: null })
  returnFocus()
}

// The control that opened the issue or step panel, so closing the panel puts focus back on it
// rather than on the page.
/** @type {Element | null} */
let opener = null

function noteOpener() {
  opener = document.activeElement
}

/** Notes the control pressed now, to make it the opener later (or at once): see afterDiscard. */
function openerNow() {
  const element = document.activeElement
  return () => (opener = element)
}

/**
 * Focuses the control that opened the panel, or `target` when the caller knows better. A
 * function target is found after React draws, for a control the open panel had taken away.
 * @param {Element | null | undefined | (() => Element | null | undefined)} [target]
 */
export function returnFocus(target = opener) {
  opener = null
  // After React draws the closed panel; a control gone meanwhile leaves focus where it is.
  // The opener was the focused element, so it can take focus again.
  setTimeout(() => {
    const element = typeof target === 'function' ? target() : target
    if (element?.isConnected) /** @type {HTMLElement} */ (element).focus()
  })
}

/**
 * Reads the board once, for both the sidebar and the page.
 * @param {Invoke} invoke
 */
export function loadBoard(invoke) {
  loading ??= reloadBoard(invoke)
  return loading
}

/**
 * Reads the board again, as Try again does after a failure.
 * @param {Invoke} invoke
 */
export function reloadBoard(invoke) {
  set({ board: { state: 'loading' } })
  loading = invoke(CHANNELS.WORKFLOWS).then(
    (value) => set({ board: { state: 'ready', value: /** @type {Board} */ (value) } }),
    (error) => {
      // Not kept: opening the page again reads the file again (a backup put back meanwhile).
      loading = null
      set({ board: { state: 'failed', message: error.message } })
    }
  )
  return loading
}

/**
 * After a change (a Start, a removed run) main answers with the new board.
 * @param {Board} value
 */
export function setBoard(value) {
  set({ board: { state: 'ready', value } })
}

/**
 * The inbox's issues, read once per session and kept while you move between sections.
 * @param {Invoke} invoke
 */
export function loadIssues(invoke) {
  issuesLoading ??= reloadIssues(invoke)
  return issuesLoading
}

/**
 * GitHub ↻: reads the issues again behind the list on screen, then merges (new ones in, ones
 * no longer in your list out, your picks kept where they still exist), so nothing blanks or jumps. `refresh` says
 * what changed, or why it failed.
 * @param {Invoke} invoke
 * @returns {Promise<void>}
 */
export function refreshIssues(invoke) {
  if (state.issues.state !== 'ready') return reloadIssues(invoke)
  set({ refresh: { state: 'refreshing' } })
  return invoke(CHANNELS.ISSUES).then(
    (read) => {
      // Still ready: only a failed first read offers Try again, the one other way to read them.
      const before = /** @type {{ value: Issue[] }} */ (state.issues).value
      const merged = mergeIssues(before, /** @type {Issue[]} */ (read), state.picked)
      set({
        issues: { state: 'ready', value: merged.issues },
        issue: refreshedIssue(state.issue, merged.issues),
        picked: merged.picked,
        refresh: { state: 'done', added: merged.added, note: refreshNote(merged) }
      })
    },
    (error) => set({ refresh: { state: 'failed', message: error.message } })
  )
}

/**
 * Reads the issues again from nothing, as Try again after a failed first read does.
 * @param {Invoke} invoke
 */
export function reloadIssues(invoke) {
  set({ issues: { state: 'loading' } })
  issuesLoading = invoke(CHANNELS.ISSUES).then(
    (value) => set({ issues: { state: 'ready', value: /** @type {Issue[]} */ (value) } }),
    (error) => set({ issues: { state: 'failed', message: error.message } })
  )
  return issuesLoading
}

/**
 * Records briefs that did not arrive ({ run: its tag, message }).
 * @param {SendFailure[]} failures
 */
export function noteSendFailures(failures) {
  if (failures.length === 0) return
  const added = Object.fromEntries(failures.map(({ run, message }) => [run, message]))
  set({ sendFailures: { ...state.sendFailures, ...added } })
}

/** @param {string} tag */
export function clearSendFailure(tag) {
  const { [tag]: _cleared, ...rest } = state.sendFailures
  set({ sendFailures: rest })
}

/**
 * @param {string} tag
 * @param {Date} at
 */
export function noteMergeAsked(tag, at) {
  set({ mergeAsked: { ...state.mergeAsked, [tag]: at } })
}

/** @param {Record<string, PageStatus>} statuses */
export function setStatuses(statuses) {
  const answered = Object.fromEntries(
    Object.entries(state.answered).filter(([issue, mark]) => sameActivity(statuses[issue], mark))
  )
  const marked = Object.fromEntries(
    Object.entries(statuses).map(([issue, status]) => [
      issue,
      answered[issue] ? { ...status, answered: answered[issue].at } : status
    ])
  )
  set({ statuses: marked, answered })
}

/**
 * Records that you answered the run's bots, so it stops waiting on you until they post again.
 * @param {PageStatus} status
 * @param {number} at
 */
export function noteAnswered(status, at) {
  const mark = { at, ...activityMark(status) }
  const answered = { ...state.answered, [status.run]: mark }
  set({
    answered,
    statuses: { ...state.statuses, [status.run]: { ...status, answered: at } }
  })
}

/**
 * @param {PageStatus | undefined} status
 * @returns {{ count: number, last: string | null }}
 */
function activityMark(status) {
  const activity = status?.activity ?? []
  return { count: activity.length, last: activity.at(-1)?.line ?? null }
}

/**
 * @param {PageStatus | undefined} status
 * @param {AnsweredMark} mark
 */
function sameActivity(status, mark) {
  const now = activityMark(status)
  return now.count === mark.count && now.last === mark.last
}

/**
 * Records how the last status check went; unchanged, nothing redraws or is announced again.
 * @param {Partial<Checks>} patch
 */
export function noteChecks(patch) {
  const checks = { ...state.checks, ...patch }
  const keys = /** @type {(keyof Checks)[]} */ (Object.keys(checks))
  if (keys.every((key) => checks[key] === state.checks[key])) return
  set({ checks })
}

/** Try again after a failed check: the watcher checks now. */
export function checkAgain() {
  set({ checkAsked: state.checkAsked + 1 })
}
