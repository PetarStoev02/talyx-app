import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { WorkflowError, blankWorkflow, saveWorkflow } from '../workflows/editor.js'
import { hueStep, isLook, newWorkflowLook, savedLook, workflowLooks } from '../workflows/looks.js'
import { WORKFLOW_SHAPES, shapeFaces } from '../workflows/workflow-shapes.js'
import { readStore, writeStore } from '../workflows/store.js'

// As many hues as Talyx gives the bots.
const HUES = 12

const block = (id, kind) => ({
  id,
  kind,
  title: id,
  botId: null,
  instruction: '',
  maxRounds: null,
  passWhen: [],
  position: { x: 0, y: 0 }
})
const RESEARCH = {
  ...blankWorkflow(),
  name: 'Research',
  blocks: [block('task', 'start-task'), block('dig', 'bot')],
  edges: [{ from: 'task', to: 'dig', when: 'next' }]
}

describe("each workflow's look, among the others", () => {
  it('gives a workflow without one a look that stays when an earlier one goes or moves', () => {
    const before = workflowLooks([{ id: 'ship' }, { id: 'bugfix' }, { id: 'docs' }], HUES)
    const after = workflowLooks([{ id: 'docs' }, { id: 'bugfix' }], HUES)
    assert.deepEqual(after.get('docs'), before.get('docs'))
    assert.deepEqual(after.get('bugfix'), before.get('bugfix'))
    for (const look of before.values()) {
      assert.ok(WORKFLOW_SHAPES.includes(look.shape))
      assert.ok(Number.isInteger(look.hue) && look.hue >= 0 && look.hue < HUES)
    }
  })

  it('keeps a saved look as it is', () => {
    const looks = workflowLooks(
      [{ id: 'mine', look: { shape: 'loop', hue: 0 } }, { id: 'ship' }],
      HUES
    )
    assert.deepEqual(looks.get('mine'), { shape: 'loop', hue: 0 })
  })

  it('reads a look saved with a bot block shape as stairs, keeping its color', () => {
    assert.deepEqual(savedLook({ shape: 'cube', hue: 7 }, HUES), { shape: 'stairs', hue: 7 })
  })

  it('treats a color past the last one as no look', () => {
    assert.equal(savedLook({ shape: 'stairs', hue: 12 }, HUES), null)
  })

  it('starts a new workflow in a shape and color no workflow has yet', () => {
    const workflows = [{ id: 'a', look: { shape: 'stack', hue: 0 } }, { id: 'b' }]
    const taken = [...workflowLooks(workflows, HUES).values()]
    const look = newWorkflowLook(workflows, HUES)
    assert.ok(taken.every((other) => other.shape !== look.shape && other.hue !== look.hue))
  })

  it('hands new workflows far-apart colors, a step of 5 of 12 hues', () => {
    const first = newWorkflowLook([], HUES)
    const second = newWorkflowLook([{ id: 'a', look: first }], HUES)
    assert.deepEqual([first.hue, second.hue], [0, 5])
  })

  it('reuses colors only once all are taken', () => {
    const many = Array.from({ length: HUES }, (_, n) => ({ id: `w${n}` }))
    assert.ok(newWorkflowLook(many, HUES).hue < HUES)
  })
})

describe('how far apart new colors are', () => {
  for (const count of [5, 7, 8, 10, 12, 16])
    it(`visits all ${count} hues before one repeats`, () => {
      const step = hueStep(count)
      const seen = new Set(Array.from({ length: count }, (_, n) => (n * step) % count))
      assert.equal(seen.size, count)
    })

  it('steps by one when there is a single hue', () => {
    assert.equal(hueStep(1), 1)
  })
})

describe('drawing a workflow shape', () => {
  for (const shape of WORKFLOW_SHAPES)
    it(`draws ${shape} as several boxes, each with a top, a left and a right face`, () => {
      const { faces, viewBox } = shapeFaces(shape)
      assert.ok(faces.length >= 6 && faces.length % 3 === 0)
      assert.equal(viewBox.split(' ').length, 4)
    })
})

describe('saving a workflow with its look', () => {
  const empty = () => ({ workflows: [], repos: [], runs: [], finished: [] })

  it('keeps the look you picked', () => {
    const { workflow } = saveWorkflow(empty(), { ...RESEARCH, look: { shape: 'chain', hue: 7 } })
    assert.deepEqual(workflow.look, { shape: 'chain', hue: 7 })
  })

  it('keeps a new workflow’s look from when it was created', () => {
    const { workflow } = saveWorkflow(empty(), {
      ...RESEARCH,
      ...blankWorkflow({ shape: 'stairs', hue: 3 }),
      name: 'R',
      blocks: RESEARCH.blocks,
      edges: RESEARCH.edges
    })
    assert.deepEqual(workflow.look, { shape: 'stairs', hue: 3 })
  })

  for (const [why, look] of [
    ['not an object', 'stairs'],
    ['a hue below zero', { shape: 'stairs', hue: -1 }],
    ['a shape with odd characters', { shape: '<b>', hue: 1 }]
  ])
    it(`refuses a look that is ${why}`, () => {
      assert.throws(() => saveWorkflow(empty(), { ...RESEARCH, look }), WorkflowError)
      assert.equal(isLook(look), false)
    })

  it('reads a store from before looks, and one saved with them', () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'wf-looks-'))
    const old = { ...saveWorkflow(empty(), RESEARCH).workflow }
    delete old.look
    const saved = saveWorkflow(empty(), {
      ...RESEARCH,
      name: 'Docs',
      look: { shape: 'loop', hue: 0 }
    })
    writeStore(dataDir, { ...empty(), workflows: [old, saved.workflow] })
    assert.deepEqual(
      readStore(dataDir).workflows.map((workflow) => workflow.look),
      [undefined, { shape: 'loop', hue: 0 }]
    )
  })
})
