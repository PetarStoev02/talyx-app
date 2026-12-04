import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  ago,
  isViewing,
  sectionOpen,
  sectionsByWorkflow,
  taskSections
} from '../workflows/sections.js'

const run = (issue, workflowId = 'ship') => ({ issue, workflowId, title: issue })
const known = (step) => ({ state: 'known', step })
const entry = (issue, seenAt, workflowId = 'ship') => ({
  issue,
  workflowId,
  title: issue,
  at: 'x',
  seenAt
})
const refs = (items) => items.map((item) => (item.run ?? item.entry).issue)

describe('the sidebar’s task sections', () => {
  it('given nothing, has three empty sections', () => {
    assert.deepEqual(taskSections([], [], {}), { needsYou: [], working: [], done: [] })
  })

  it('puts a question, an approval and Ready to merge under Needs you, the rest under Working', () => {
    const runs = [run('a#1'), run('a#2'), run('a#3'), run('a#4')]
    const statuses = { 'a#1': known('build'), 'a#2': known('needs-you'), 'a#3': known('ready') }
    const sections = taskSections(runs, [], statuses)
    assert.deepEqual(refs(sections.needsYou), ['a#2', 'a#3'])
    assert.deepEqual(refs(sections.working), ['a#1', 'a#4'])
  })

  it('puts a finished task you have not looked at first under Done, never under Needs you', () => {
    // A merged task is good news: under Needs you it read as a problem waiting on you.
    const sections = taskSections([run('a#2')], [entry('t#1', null)], { 'a#2': known('needs-you') })
    assert.deepEqual(refs(sections.needsYou), ['a#2'])
    assert.deepEqual(refs(sections.done), ['t#1'])
  })

  it('puts the finished tasks you have not looked at before the ones you have, each in order', () => {
    const finished = [entry('t#3', 'y'), entry('t#2', null), { ...entry('t#1'), seenAt: undefined }]
    const sections = taskSections([], finished, {})
    assert.deepEqual(refs(sections.done), ['t#2', 't#3', 't#1'])
    assert.deepEqual(refs(sections.needsYou), [])
  })
})

describe('the sections under each workflow', () => {
  const workflows = [{ id: 'ship' }, { id: 'bug' }, { id: 'docs' }]

  it('keeps each workflow’s tasks under it, and counts its active ones', () => {
    const runs = [run('a#1'), run('a#2'), run('b#1', 'bug')]
    const finished = [entry('t#1', null, 'bug'), entry('t#2', 'y'), entry('t#3', 'y', 'bug')]
    const sections = sectionsByWorkflow(workflows, runs, finished, { 'a#2': known('ready') })
    const ship = sections.get('ship')
    assert.deepEqual(
      [refs(ship.needsYou), refs(ship.working), refs(ship.done), ship.active],
      [['a#2'], ['a#1'], ['t#2'], 2]
    )
    const bug = sections.get('bug')
    assert.deepEqual(
      [refs(bug.needsYou), refs(bug.working), refs(bug.done), bug.active],
      [[], ['b#1'], ['t#1', 't#3'], 1]
    )
  })

  it('gives a workflow with no tasks empty sections and nothing active', () => {
    assert.deepEqual(sectionsByWorkflow(workflows, [], [], {}).get('docs'), {
      needsYou: [],
      working: [],
      done: [],
      active: 0
    })
  })
})

describe('looking at a finished task', () => {
  const done = entry('t#1', null)
  const page = { section: 'ship', run: 't#1', panelHidden: false }

  it('is still looking while its panel is open on its workflow’s page', () => {
    assert.equal(isViewing(done, page), true)
  })

  for (const [why, change] of [
    ['its panel closes', { run: null }],
    ['another task opens', { run: 'a#2' }],
    ['another page opens', { section: 'inbox' }],
    ['the pill hides its panel', { panelHidden: true }]
  ])
    it(`has left it once ${why}`, () => {
      assert.equal(isViewing(done, { ...page, ...change }), false)
    })
})

describe('how long ago, in short', () => {
  const now = Date.parse('2026-11-10T12:00:00Z')
  for (const [when, said] of [
    ['2026-11-10T11:59:30Z', 'now'],
    ['2026-11-10T11:47:00Z', '13m'],
    ['2026-11-10T07:00:00Z', '5h'],
    ['2026-11-07T12:00:00Z', '3d'],
    ['2026-10-27T12:00:00Z', '2w']
  ])
    it(`says ${said} for ${when}`, () => {
      assert.equal(ago(when, now), said)
    })
})

describe('whether a section under a workflow is open', () => {
  const cases = [
    ['folded by default, nothing new', { saved: undefined, open: false, fresh: false }, false],
    ['open by default', { saved: undefined, open: true, fresh: false }, true],
    ['you opened it', { saved: true, open: false, fresh: false }, true],
    ['you folded it', { saved: false, open: true, fresh: false }, false],
    // Something new to look at opens it, even if you folded it before.
    ['you folded it, then a task finished', { saved: false, open: false, fresh: true }, true]
  ]
  for (const [why, input, expected] of cases)
    it(`given ${why}, is ${expected ? 'open' : 'folded'}`, () => {
      assert.equal(sectionOpen(input), expected)
    })
})
