// @ts-check
// The sidebar's task sections under each workflow: what waits on you, what runs, what is done.
import { isUnseen } from './runs.js'
import { waitsOnYou } from './status.js'

/**
 * @typedef {import('./runs.js').Run} Run
 * @typedef {import('./runs.js').FinishedRun} FinishedRun
 * @typedef {import('./status.js').StepStatus} StepStatus
 * A task in a section: a running one, or a finished one.
 * @typedef {{ run: Run, entry?: undefined } | { entry: FinishedRun, run?: undefined }} SectionItem
 * @typedef {{ needsYou: SectionItem[], working: SectionItem[], done: SectionItem[] }} TaskSections
 */

/**
 * Each workflow's tasks by section (taskSections), by workflow id, with `active`: how many still
 * run (Needs you and Working), the count its folder row shows.
 * @param {{ id: string }[]} workflows
 * @param {Run[]} runs
 * @param {FinishedRun[]} finished
 * @param {Record<string, StepStatus | undefined>} statuses
 * @returns {Map<string, TaskSections & { active: number }>}
 */
export function sectionsByWorkflow(workflows, runs, finished, statuses) {
  return new Map(
    workflows.map((workflow) => {
      /** @param {{ workflowId: string }} item */
      const mine = (item) => item.workflowId === workflow.id
      const sections = taskSections(runs.filter(mine), finished.filter(mine), statuses)
      return [
        workflow.id,
        { ...sections, active: sections.needsYou.length + sections.working.length }
      ]
    })
  )
}

/**
 * One workflow's tasks by section: Needs you (a question, an approval or Ready to merge), Working
 * (the other running ones) and Done (finished ones you have not looked at first, then the rest,
 * each newest first, as kept). A finished task is good news, so it never sits under Needs you.
 * Each item is a running task ({ run }) or a finished one ({ entry }).
 * @param {Run[]} runs
 * @param {FinishedRun[]} finished
 * @param {Record<string, StepStatus | undefined>} statuses
 * @returns {TaskSections}
 */
export function taskSections(runs, finished, statuses) {
  const waiting = runs.filter((run) => waitsOnYou(statuses[run.issue]))
  return {
    needsYou: waiting.map((run) => ({ run })),
    working: runs.filter((run) => !waiting.includes(run)).map((run) => ({ run })),
    done: [...finished.filter(isUnseen), ...finished.filter((entry) => !isUnseen(entry))].map(
      (entry) => ({ entry })
    )
  }
}

/**
 * Whether the page still shows a finished task: its workflow's page, with it open in a panel that
 * is not hidden. Leaving it (closing, switching, hiding) is when it counts as seen.
 * @param {{ workflowId: string, issue: string }} entry
 * @param {Pick<import('./page-state.js').PageState, 'section' | 'run' | 'panelHidden'>} state
 */
export function isViewing(entry, state) {
  return state.section === entry.workflowId && state.run === entry.issue && !state.panelHidden
}

const MINUTE = 60_000
/** @type {[string, number][]} */
const UNITS = [
  ['w', 7 * 24 * 60 * MINUTE],
  ['d', 24 * 60 * MINUTE],
  ['h', 60 * MINUTE],
  ['m', MINUTE]
]

/**
 * How long ago, in one short unit: "now", "13m", "5h", "3d", "2w".
 * @param {string} iso
 */
export function ago(iso, now = Date.now()) {
  const elapsed = now - Date.parse(iso)
  const unit = UNITS.find(([, size]) => elapsed >= size)
  return unit ? `${Math.floor(elapsed / unit[1])}${unit[0]}` : 'now'
}

/**
 * Whether a section under a workflow shows open: as you last folded it, else its default; and
 * open whenever it holds something new to look at, even if you folded it before.
 * @param {{ saved: boolean | undefined, open: boolean, fresh: boolean }} fold
 */
export function sectionOpen({ saved, open, fresh }) {
  return fresh || (saved ?? open)
}
