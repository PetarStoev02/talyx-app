// @ts-check
import { useState } from 'react'
import { WorkflowMark } from './avatar.jsx'
import { useChanged } from './hooks/use-changed.js'
import { Icon } from './icons.jsx'
import { openFinished, openRun, openSection, usePageState } from './page-state.js'
import { isUnseen } from './runs.js'
import { ago, sectionOpen } from './sections.js'
import { counted, finishedStatus, pipelineProgress, runChip } from './status.js'
import { stepCount } from './workflow.js'
import { builderLabel, useBuilderState } from './builder-state.js'

/** @typedef {import('./workflow.js').Workflow} Workflow */
/** @typedef {import('./sections.js').TaskSections & { active: number }} Sections */
/** @typedef {import('./sections.js').SectionItem} TaskItem */
/** @typedef {ReturnType<typeof useFolds>} Folds */
/** @typedef {(typeof SECTIONS)[number]} SectionInfo */

// The folder row's mark, as a bot's 24px row avatar in Talyx's roster.
const FOLDER_MARK = 24
// Tasks a section shows at first, and how many more each Load more adds.
const PAGE = 25
const STORAGE_KEY = 'workflows.sidebar-folds'

// The sub-sections under a workflow, in order; Done starts folded.
/** @type {{ id: 'needsYou' | 'working' | 'done', label: string, open: boolean }[]} */
const SECTIONS = [
  { id: 'needsYou', label: 'Needs you', open: true },
  { id: 'working', label: 'Working', open: true },
  { id: 'done', label: 'Done', open: false }
]

/**
 * A workflow in the sidebar, as a folder in Talyx's roster with a bot row's size: a chevron that
 * folds it, its mark, its name over a line saying what it is doing, how many tasks are active
 * (needing you or working), and under a guide line its tasks by section. A workflow with no tasks
 * at all has no chevron (its room kept) and nothing under it.
 * @param {{
 *   workflow: Workflow,
 *   sections: Sections,
 *   current: boolean,
 *   chosen: string | null,
 *   folds: Folds,
 *   invoke: import('./channels.js').Invoke
 * }} props
 */
export function WorkflowGroup({ workflow, sections, current, chosen, folds, invoke }) {
  const building = builderLabel(useBuilderState(), workflow.id)
  const any = SECTIONS.some((section) => sections[section.id].length > 0)
  const open = any && folds.isOpen(workflow.id, true)
  const tasksId = `wf-tasks-${workflow.id}`
  return (
    <div className="wf-workflow-group">
      <div className="wf-folder-head" data-current={(current && !chosen) || undefined}>
        {any ? (
          <button
            type="button"
            className="wf-folder-fold"
            aria-expanded={open}
            aria-controls={tasksId}
            aria-label={`${open ? 'Hide' : 'Show'} the tasks of ${workflow.name}`}
            onClick={() => folds.toggle(workflow.id, true)}
          >
            <Icon name={open ? 'chevron-down' : 'chevron-right'} />
          </button>
        ) : (
          <span className="wf-folder-fold" aria-hidden="true" />
        )}
        <button
          type="button"
          className="wf-folder-name"
          aria-current={current && !chosen ? 'page' : undefined}
          title={workflow.name}
          onClick={() => openSection(workflow.id)}
        >
          <span className="wf-row-mark">
            <WorkflowMark workflow={workflow} size={FOLDER_MARK} />
          </span>
          <span className="wf-row-text">
            <span className="wf-row-name">{workflow.name}</span>
            <span className="wf-row-line">{building ?? folderLine(workflow, sections)}</span>
          </span>
          {sections.active > 0 && <span className="wf-count">{sections.active}</span>}
        </button>
      </div>
      {open && (
        <div id={tasksId} className="wf-task-sections">
          {SECTIONS.filter((section) => sections[section.id].length > 0).map((section) => (
            <TaskSection
              key={section.id}
              id={`${workflow.id}:${section.id}`}
              section={section}
              items={sections[section.id]}
              workflow={workflow}
              chosen={current ? chosen : null}
              folds={folds}
              invoke={invoke}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * What a workflow is doing, in a few words: how many work and need you; with none, its size.
 * @param {Workflow} workflow
 * @param {Sections} sections
 */
function folderLine(workflow, sections) {
  const parts = []
  if (sections.working.length > 0) parts.push(`${sections.working.length} working`)
  if (sections.needsYou.length > 0)
    parts.push(
      sections.needsYou.length === 1 ? '1 needs you' : `${sections.needsYou.length} need you`
    )
  if (parts.length > 0) return parts.join(' · ')
  return counted(stepCount(workflow), 'step')
}

/**
 * One sub-section under a workflow: a small foldable header with its count, then its first 25
 * tasks, and Load more for 25 more at a time.
 * @param {{
 *   id: string,
 *   section: SectionInfo,
 *   items: TaskItem[],
 *   workflow: Workflow,
 *   chosen: string | null,
 *   folds: Folds,
 *   invoke: import('./channels.js').Invoke
 * }} props
 */
function TaskSection({ id, section, items, workflow, chosen, folds, invoke }) {
  const { statuses } = usePageState()
  // Done opens by itself while it holds a finished task you have not looked at, or the one you
  // are looking at: opening it marks it seen, and its row must not vanish under you.
  const fresh = items.some(
    (item) => item.entry && (isUnseen(item.entry) || chosen === item.entry.issue)
  )
  const open = sectionOpen({ saved: folds.saved(id), open: section.open, fresh })
  const [shown, setShown] = useState(PAGE)
  return (
    <section className="wf-task-section" data-section={section.id}>
      {/* While it holds something new, it stays open: folding it would hide what waits. */}
      <button
        type="button"
        className="wf-section-head"
        aria-expanded={open}
        disabled={fresh}
        onClick={() => folds.toggle(id, section.open)}
      >
        <Icon name={open ? 'chevron-down' : 'chevron-right'} />
        <span className="wf-row-name">{section.label}</span>
        <span className="wf-count">{items.length}</span>
      </button>
      {open && (
        <ul className="wf-task-rows" aria-label={`${section.label}, ${workflow.name}`}>
          {items.slice(0, shown).map((item) => (
            <li key={item.run ? item.run.issue : `${item.entry.issue}-${item.entry.at}`}>
              {item.run ? (
                <TaskRow
                  title={item.run.title}
                  workflow={item.run.workflow}
                  status={statuses[item.run.issue]}
                  chip={runChip(item.run, statuses[item.run.issue])}
                  when={item.run.startedAt}
                  current={chosen === item.run.issue}
                  onOpen={() => openRun(item.run.workflowId, item.run.issue)}
                />
              ) : (
                <TaskRow
                  title={item.entry.title}
                  workflow={workflow}
                  status={finishedStatus(item.entry)}
                  chip={finishedChip(item.entry)}
                  when={item.entry.at}
                  current={chosen === item.entry.issue}
                  onOpen={() => openFinished(invoke, item.entry)}
                />
              )}
            </li>
          ))}
          {items.length > shown && (
            <li>
              <button
                type="button"
                className="wf-more wf-load-more"
                onClick={() => setShown(shown + PAGE)}
              >
                Load more
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}

/**
 * A finished task in words: merged or done, and whether it still waits for you to look.
 * @param {import('./runs.js').FinishedRun} entry
 * @returns {import('./status.js').Chip}
 */
function finishedChip(entry) {
  const word = entry.result === null ? 'Merged' : 'Done'
  return { label: isUnseen(entry) ? `${word} · new` : word, tone: 'ok' }
}

/**
 * A task: its title and how long ago it started (or finished), then its steps as a thin bar (done,
 * current, sent back after a NO) and where it is, in its tone.
 * @param {{
 *   title: string,
 *   workflow: Workflow,
 *   status: import('./status.js').StepStatus | undefined,
 *   chip: import('./status.js').Chip,
 *   when: string,
 *   current: boolean,
 *   onOpen: () => void
 * }} props
 */
function TaskRow({ title, workflow, status, chip, when, current, onOpen }) {
  const progress = Object.values(pipelineProgress(workflow, status))
  const back = (status?.round ?? 0) > 1
  // Motion only for a change after the status is in: opening the page is not one.
  const known = status !== undefined
  const relabeled = useChanged(chip.label, known)
  const moved = useChanged(progress.join(), known)
  return (
    <button
      type="button"
      className="wf-list-item wf-task-row"
      aria-current={current ? 'page' : undefined}
      title={title}
      onClick={onOpen}
    >
      <span className="wf-task-line">
        <span className="wf-row-name">{title}</span>
        {when && <span className="wf-task-when">{ago(when)}</span>}
      </span>
      <span className="wf-task-line">
        <span className="wf-step-bar" aria-hidden="true" data-moved={moved || undefined}>
          {progress.map((state, index) => (
            <span
              key={index}
              data-state={state}
              data-tone={chip.tone}
              data-back={(state === 'current' && back) || undefined}
              data-working={(state === 'current' && chip.tone === 'info' && !back) || undefined}
            />
          ))}
        </span>
        {/* Keyed by its words, so a new state fades in instead of jumping. */}
        <span
          key={chip.label}
          className={relabeled ? 'wf-task-label wf-swap' : 'wf-task-label'}
          data-tone={chip.tone}
        >
          {chip.label}
        </span>
      </span>
    </button>
  )
}

/**
 * Which folds are open (a workflow, or a section under it, by key), remembered in this browser;
 * a key never folded keeps its default. Storage can be missing or refuse (private windows), so a
 * fold then lasts only this session.
 */
export function useFolds() {
  const [saved, setSaved] = useState(readFolds)
  /**
   * @param {string} key
   * @param {boolean} fallback
   */
  const isOpen = (key, fallback) => saved[key] ?? fallback
  /** @param {string} key @returns {boolean | undefined} */
  const savedFold = (key) => saved[key]
  /**
   * @param {string} key
   * @param {boolean} fallback
   */
  const toggle = (key, fallback) => {
    const next = { ...saved, [key]: !isOpen(key, fallback) }
    setSaved(next)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Not remembered across sessions; the fold still holds now.
    }
  }
  return { isOpen, saved: savedFold, toggle }
}

/** @returns {Record<string, boolean>} */
function readFolds() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}
  } catch {
    return {}
  }
}
