// @ts-check
import { useEffect, useLayoutEffect, useRef } from 'react'
import {
  builderNow,
  isBusy,
  noteEdited,
  openBuilder,
  say,
  setBuilder,
  useBuilderState
} from '../builder-state.js'
import { draftChanges, editedBlocks } from '../builder.js'
import { draftOf } from '../editor.js'
import { StoppedError, askAboutTasks, build, runLive, stop, test } from './builder-session.js'

/** @typedef {import('../workflow.js').WorkflowDraft} WorkflowDraft */
/** @typedef {import('../builder-panel.jsx').LiveTask} LiveTask */
/** @typedef {import('./builder-session.js').Session} Session */

/**
 * Build with Talyx for the editor's draft: opens the builder for this workflow, and gives the
 * editor what it starts (a request, a test, a live run) and Stop. Leaving the editor stops what
 * runs.
 * @param {{
 *   invoke: import('../channels.js').Invoke,
 *   draft: WorkflowDraft,
 *   setDraft: (next: WorkflowDraft) => void,
 *   builderKey: string
 * }} input
 */
export function useBuilder({ invoke, draft, setDraft, builderKey }) {
  const builder = useBuilderState()
  const talyx = useSession(builderKey)
  // The draft as of the last render, and how many renders there were: a draft the session set
  // stands until the editor rendered it, after which the editor's own (with the user's edits) does.
  const rendered = useRef({ draft, renders: 0 })
  useLayoutEffect(() => {
    rendered.current = { draft, renders: rendered.current.renders + 1 }
  })
  /** @param {(session: Session) => Promise<void>} work */
  const begin = (work) =>
    talyx.begin((signal) => {
      /** @type {{ draft: WorkflowDraft, at: number } | null} */
      let set = null
      return work({
        invoke,
        signal,
        draft: () =>
          set && rendered.current.renders <= set.at ? set.draft : rendered.current.draft,
        /** @param {WorkflowDraft} changed */
        setDraft: (changed) => {
          set = { draft: changed, at: rendered.current.renders }
          setDraft(changed)
        }
      })
    })
  // The editor opened with "Open in editor and test": it takes up Talyx's change, marked and one
  // Undo step, and tests it.
  const open = builder.key === builderKey && builder.testNext
  useEffect(() => {
    if (!open) return
    // Started a tick later, so a remount (React's dev check) cancels it before it begins.
    const later = setTimeout(() => {
      const { pending } = builderNow()
      setBuilder({ testNext: false, pending: null })
      if (!pending) return
      const before = rendered.current.draft
      noteEdited(before.blocks, editedBlocks(draftChanges(before, pending)))
      begin((session) => {
        session.setDraft(pending)
        setBuilder({ attempts: 0 })
        return test(session)
      })
    })
    return () => clearTimeout(later)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the editor opens on it
  }, [open])
  return {
    busy: talyx.busy,
    /** @param {string} request */
    send: (request) => begin((session) => build(session, request)),
    test: () =>
      begin((session) => {
        // Test again is a new request: three more test runs at most.
        setBuilder({ attempts: 0 })
        return test(session)
      }),
    stop: talyx.stop,
    /** @param {LiveTask} task */
    live: (task) => runLive(invoke, rendered.current.draft, task)
  }
}

/**
 * Ask Talyx on a workflow's Tasks screen: a question about the saved workflow and its running
 * tasks, or a change, which waits for Open in editor and test. Leaving the screen stops it.
 * @param {import('../channels.js').Invoke} invoke
 * @param {import('../editor-settings.jsx').SavedWorkflow} workflow
 */
export function useAsk(invoke, workflow) {
  const talyx = useSession(workflow.id)
  return {
    busy: talyx.busy,
    /**
     * @param {string} request
     * @param {{ ref: string, title: string, line: string | null }[]} tasks
     */
    ask: (request, tasks) =>
      talyx.begin((signal) =>
        askAboutTasks(
          { invoke, signal, draft: () => draftOf(workflow), setDraft: () => {} },
          { request, tasks }
        )
      ),
    stop: talyx.stop
  }
}

/**
 * What both share: the builder opened for `builderKey`, one piece of work at a time (a new one
 * aborts the last), Stop, and leaving stops what runs, so no workflow stays Testing and no
 * half-drawn plan waits.
 * @param {string} builderKey
 */
function useSession(builderKey) {
  const builder = useBuilderState()
  const controller = useRef(/** @type {AbortController | null} */ (null))
  useEffect(() => openBuilder(builderKey), [builderKey])
  useEffect(() => () => stop(controller.current), [])
  return {
    busy: builder.key === builderKey && isBusy(builder),
    /** @param {(signal: AbortSignal) => Promise<void>} work */
    begin: (work) => {
      controller.current?.abort()
      const next = new AbortController()
      controller.current = next
      work(next.signal).catch((failure) => {
        if (failure instanceof StoppedError || next.signal.aborted) return
        setBuilder({ status: 'failed', preview: null })
        say({ kind: 'note', tone: 'bad', text: failure.message, aside: '' })
      })
    },
    stop: () => stop(controller.current)
  }
}
