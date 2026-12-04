import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { pipeline, workflowProblems } from '../workflows/workflow.js'

const block = (id, kind, extra = {}) => ({
  id,
  kind,
  title: id,
  botId: null,
  instruction: '',
  maxRounds: null,
  passWhen: [],
  position: { x: 0, y: 0 },
  ...extra
})
const next = (from, to) => ({ from, to, when: 'next' })

/** Ship a feature, as in the design: start, plan, build, check (NO back to build), approve, merge. */
function shipAFeature(changes = {}) {
  return {
    id: 'ship',
    name: 'Ship a feature',
    icon: 'flow',
    version: 1,
    merge: 'you-decide',
    blocks: [
      block('issue', 'start-github'),
      block('plan', 'bot'),
      block('build', 'thread'),
      block('check', 'command', { maxRounds: 3 }),
      block('approve', 'approval'),
      block('merge', 'merge')
    ],
    edges: [
      next('issue', 'plan'),
      next('plan', 'build'),
      next('build', 'check'),
      { from: 'check', to: 'build', when: 'no' },
      next('check', 'approve'),
      next('approve', 'merge')
    ],
    ...changes
  }
}

describe('checking a workflow before it can run', () => {
  it('given a workflow where every path ends, finds nothing to fix', () => {
    assert.deepEqual(workflowProblems(shipAFeature()), [])
  })

  for (const [why, change, problem] of [
    [
      'no start',
      (w) => ({ blocks: w.blocks.filter((b) => b.id !== 'issue') }),
      'A workflow needs exactly one block to start from: a GitHub issue or a task you type.'
    ],
    [
      'two starts',
      (w) => ({ blocks: [...w.blocks, block('second', 'start-github')] }),
      'A workflow needs exactly one block to start from: a GitHub issue or a task you type.'
    ],
    [
      'a block left unconnected',
      (w) => ({ blocks: [...w.blocks, block('notify', 'notify')] }),
      '“notify” is not connected.'
    ],
    [
      'a loop of next steps',
      (w) => ({
        edges: [...w.edges.filter((e) => e.from !== 'approve'), next('approve', 'plan')],
        blocks: w.blocks.filter((b) => b.id !== 'merge')
      }),
      'The steps after “approve” go round in a loop.'
    ],
    [
      'a block going on to two blocks',
      (w) => ({ edges: [...w.edges, next('plan', 'check')] }),
      '“plan” goes on to two blocks.'
    ],
    [
      'a NO branch without a round limit',
      (w) => ({ blocks: w.blocks.map((b) => (b.id === 'check' ? { ...b, maxRounds: null } : b)) }),
      '“check” sends a NO back without a round limit.'
    ],
    [
      'a NO branch going forward',
      (w) => ({ edges: w.edges.map((e) => (e.when === 'no' ? { ...e, to: 'approve' } : e)) }),
      '“check” must send a NO back to an earlier block.'
    ],
    [
      'Merge PR straight after a check',
      (w) => ({
        blocks: w.blocks.filter((b) => b.id !== 'approve'),
        edges: [
          ...w.edges.filter((e) => e.from !== 'approve' && e.to !== 'approve'),
          next('check', 'merge')
        ]
      }),
      '“merge” must come right after an Approval stop.'
    ],
    [
      'a line to a block that is gone',
      (w) => ({ edges: [...w.edges, next('merge', 'nowhere')] }),
      'A line points at a block that is gone.'
    ]
  ])
    it(`given ${why}, says what to fix`, () => {
      const workflow = shipAFeature()
      assert.ok(workflowProblems({ ...workflow, ...change(workflow) }).includes(problem), problem)
    })

  it('given the bot merges when green, allows Merge PR straight after a check', () => {
    const workflow = shipAFeature({ merge: 'bot-when-green' })
    const changed = {
      ...workflow,
      blocks: workflow.blocks.filter((b) => b.id !== 'approve'),
      edges: [
        ...workflow.edges.filter((e) => e.from !== 'approve' && e.to !== 'approve'),
        next('check', 'merge')
      ]
    }
    assert.deepEqual(workflowProblems(changed), [])
  })
})

describe('the pipeline a run follows', () => {
  it('lists the blocks in the order a run meets them', () => {
    assert.deepEqual(
      pipeline(shipAFeature()).map((b) => b.id),
      ['issue', 'plan', 'build', 'check', 'approve', 'merge']
    )
  })

  it('given a line to a deleted block, stops there instead of breaking the view', () => {
    const broken = { blocks: [block('issue', 'start-github')], edges: [next('issue', 'gone')] }
    assert.deepEqual(
      pipeline(broken).map((b) => b.id),
      ['issue']
    )
    assert.ok(
      workflowProblems({ ...broken, merge: 'you-decide' }).includes(
        'A line points at a block that is gone.'
      )
    )
  })

  it('given no start, has no pipeline', () => {
    assert.deepEqual(pipeline({ blocks: [block('plan', 'bot')], edges: [] }), [])
  })
})
