// @ts-check
// Looks: a workflow's shape and hue (workflow-shapes.js draws it), and the bots' block avatars,
// which Talyx 1.0.5 and later hands to module pages; an older Talyx has none.
import { FALLBACK_HUES, WORKFLOW_SHAPES } from './workflow-shapes.js'

/** @typedef {import('./workflow.js').WorkflowLook} WorkflowLook */

/**
 * The host's avatars ({ BlockAvatar, shapes, hueCount, hues }), or null on a Talyx without them.
 * @returns {import('talyx-module-host').ModuleAvatars | null}
 */
export function hostAvatars() {
  return globalThis.window?.talyxModuleHost?.avatars ?? null
}

/**
 * The hues workflows are drawn in: the bots' own, from Talyx, else the same list kept here.
 * @returns {readonly number[]}
 */
export function lookHues() {
  return hostAvatars()?.hues ?? FALLBACK_HUES
}

// A workflow from before looks whose saved shape is gone reads as stairs.
const DEFAULT_SHAPE = 'stairs'

/**
 * Every workflow's look, by id: a saved look as it is (a shape from before workflows had their own
 * reads as stairs, keeping its hue); one without gets a look from its id, so it keeps its look
 * when others are deleted or moved. New workflows save a look no other has (newWorkflowLook).
 * @param {{ id: string | null, look?: WorkflowLook | null }[]} workflows
 * @param {number} hueCount
 * @returns {Map<string | null, WorkflowLook>}
 */
export function workflowLooks(workflows, hueCount) {
  return new Map(
    workflows.map((workflow) => [
      workflow.id,
      savedLook(workflow.look, hueCount) ?? idLook(workflow.id, hueCount)
    ])
  )
}

/**
 * The look a new workflow starts with, saved with it: one no workflow has yet.
 * @param {{ id: string | null, look?: WorkflowLook | null }[]} workflows
 * @param {number} hueCount
 */
export function newWorkflowLook(workflows, hueCount) {
  return freeLook([...workflowLooks(workflows, hueCount).values()], hueCount)
}

/**
 * A look that depends on the id alone (a string hash into the shapes, then the hues).
 * @param {string | null} id
 * @param {number} hueCount
 * @returns {WorkflowLook}
 */
function idLook(id, hueCount) {
  let hash = 0
  // A string's iteration yields whole characters, so each has a code point.
  for (const char of String(id))
    hash = (hash * 31 + /** @type {number} */ (char.codePointAt(0))) >>> 0
  return {
    shape: WORKFLOW_SHAPES[hash % WORKFLOW_SHAPES.length],
    hue: Math.floor(hash / WORKFLOW_SHAPES.length) % hueCount
  }
}

/**
 * @param {WorkflowLook[]} taken
 * @param {number} hueCount
 * @returns {WorkflowLook}
 */
function freeLook(taken, hueCount) {
  /** @param {string} shape */
  const shapeUses = (shape) => taken.filter((look) => look.shape === shape).length
  const shape = WORKFLOW_SHAPES.reduce((best, s) => (shapeUses(s) < shapeUses(best) ? s : best))
  const used = new Set(taken.map((look) => look.hue))
  const step = hueStep(hueCount)
  for (let n = 0; n < hueCount; n += 1) {
    const hue = (n * step) % hueCount
    if (!used.has(hue)) return { shape, hue }
  }
  return { shape, hue: (taken.length * step) % hueCount }
}

/**
 * How far apart successive new workflows' hues are: about 5/12 of the wheel, so neighbors differ,
 * and coprime with the count, so the steps visit every hue before one repeats.
 * @param {number} hueCount
 */
export function hueStep(hueCount) {
  for (let step = Math.max(1, Math.round((hueCount * 5) / 12)); step < hueCount; step += 1)
    if (gcd(step, hueCount) === 1) return step
  return 1
}

/**
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b)
}

/**
 * A saved look as it is drawn now, or null when there is none to keep (or its hue is gone).
 * @param {WorkflowLook | null | undefined} look
 * @param {number} hueCount
 * @returns {WorkflowLook | null}
 */
export function savedLook(look, hueCount) {
  if (!look || !Number.isInteger(look.hue) || look.hue < 0 || look.hue >= hueCount) return null
  return { shape: WORKFLOW_SHAPES.includes(look.shape) ? look.shape : DEFAULT_SHAPE, hue: look.hue }
}

// The look is stored as text and a number the page reads against its own lists; main only keeps
// it within these bounds.
const SHAPE = /^[a-z][a-z-]{0,23}$/
const HUE_MAX = 99

/**
 * Whether a stored look has the shape main keeps: a short shape name and a small hue.
 * @param {unknown} value
 * @returns {value is WorkflowLook}
 */
export function isLook(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    'shape' in value &&
    typeof value.shape === 'string' &&
    SHAPE.test(value.shape) &&
    'hue' in value &&
    typeof value.hue === 'number' &&
    Number.isInteger(value.hue) &&
    value.hue >= 0 &&
    value.hue <= HUE_MAX
  )
}
