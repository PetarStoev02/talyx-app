// Properties of the Workflows module's pure parts, each one a sentence its comments or the run
// lifecycle model (docs/models/run-lifecycle) already state: the run list under any sequence of
// calls, where a popover opens, and what a workflow's checks say whatever order it is stored in.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { placePopover } from '../workflows/placement.js'
import {
  RunError,
  finishRun,
  isUnseen,
  markSeen,
  markSending,
  markSent,
  markStopping,
  removeRun,
  startRun,
  startTask
} from '../workflows/runs.js'
import { readStore, writeStore } from '../workflows/store.js'
import { BLOCK_KINDS, pipeline, workflowProblems } from '../workflows/workflow.js'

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

// ---- runs.js: the run list under any sequence of calls ----

const SHIP = {
  id: 'ship',
  name: 'Ship',
  version: 1,
  merge: 'bot-when-green',
  blocks: [block('issue', 'start-github'), block('build', 'thread')],
  edges: [next('issue', 'build')]
}
const TASKS = {
  id: 'tasks',
  name: 'Tasks',
  version: 1,
  merge: 'bot-when-green',
  blocks: [block('task', 'start-task'), block('do', 'bot')],
  edges: [next('task', 'do')]
}
const STORE = { workflows: [SHIP, TASKS], repos: [], runs: [], finished: [] }

const issue = (number) => ({
  repo: 'acme/app',
  number,
  title: `Issue ${number}`,
  url: `https://github.com/acme/app/issues/${number}`
})
const keyOf = (id) => `${id.issue} @ ${id.startedAt}`

// A call names a run by an index into every run ever started, so it reaches stale runs too, and a
// finished entry by an index into the Done list.
const aPick = fc.nat({ max: 20 })
const aCall = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({ call: fc.constant('start'), number: fc.integer({ min: 1, max: 3 }) })
  },
  fc.record({ call: fc.constant('startTask') }),
  fc.record({ call: fc.constantFrom('stop', 'remove', 'sending', 'sent'), pick: aPick }),
  fc.record({
    call: fc.constant('finish'),
    pick: aPick,
    ending: fc.record(
      {
        result: fc.option(fc.constantFrom('Shipped.', '')),
        merged: fc.boolean(),
        pr: fc.option(fc.nat())
      },
      { requiredKeys: [] }
    )
  }),
  fc.record({ call: fc.constant('seen'), pick: aPick })
)

const NAMES_A_RUN = new Set(['stop', 'remove', 'finish', 'sending', 'sent'])

/** Plays the calls on a fresh store, checking the model's rules after each, and returns the store. */
function play(calls) {
  let store = STORE
  let now = Date.parse('2026-11-20T09:00:00Z')
  const started = []
  const gone = new Set()
  const stopping = new Set()
  for (const step of calls) {
    // Calls an IPC round trip apart never share a millisecond.
    now += 1000
    const id = started.length > 0 ? started[step.pick % started.length] : null
    const before = store
    const wasGone = NAMES_A_RUN.has(step.call) && id !== null && gone.has(keyOf(id))
    try {
      store = apply(step, store, id, now, { started, gone, stopping })
    } catch (error) {
      if (!(error instanceof RunError)) throw error
    }
    // runOf: a call that names a run by its start never reaches a later run of the same issue.
    if (wasGone) assert.equal(store, before, `a call on ${keyOf(id)}, gone, changed the store`)
    holdsTheRules(store, gone)
  }
  return store
}

function apply(step, store, id, now, seen) {
  switch (step.call) {
    case 'start': {
      const out = startRun(store, {
        issue: issue(step.number),
        workflowId: 'ship',
        folder: '/code/app',
        now
      })
      seen.started.push({ issue: out.run.issue, startedAt: out.run.startedAt })
      return out.store
    }
    case 'startTask': {
      const out = startTask(store, { workflowId: 'tasks', text: 'Do it', links: [], now })
      seen.started.push({ issue: out.run.issue, startedAt: out.run.startedAt })
      return out.store
    }
    case 'stop': {
      if (!id) return store
      const after = markStopping(store, id, now)
      seen.stopping.add(keyOf(id))
      return after
    }
    case 'remove': {
      if (!id) return store
      const after = removeRun(store, id)
      seen.gone.add(keyOf(id))
      return after
    }
    case 'finish': {
      if (!id) return store
      const after = finishRun(store, id, step.ending, now)
      assert.ok(!seen.stopping.has(keyOf(id)), `${keyOf(id)} finished while being stopped`)
      seen.gone.add(keyOf(id))
      return after
    }
    case 'sending':
      return id ? markSending(store, id, now) : store
    case 'sent':
      return id ? markSent(store, id, now) : store
    case 'seen': {
      const entry = store.finished[step.pick % Math.max(1, store.finished.length)]
      if (!entry) return store
      const once = markSeen(store, entry.issue, entry.at, now)
      assert.deepEqual(
        markSeen(once, entry.issue, entry.at, now + 1),
        once,
        'seen twice is seen once'
      )
      assert.ok(
        once.finished.filter(isUnseen).length <= store.finished.filter(isUnseen).length,
        'marking seen never adds an unseen entry'
      )
      return once
    }
  }
  throw new Error(`unknown call ${step.call}`)
}

function holdsTheRules(store, gone) {
  const refs = store.runs.map((run) => run.issue)
  assert.equal(new Set(refs).size, refs.length, 'a ref runs once at a time')
  for (const workflowId of ['ship', 'tasks']) {
    const letters = store.runs.filter((run) => run.workflowId === workflowId).map((r) => r.letter)
    assert.equal(new Set(letters).size, letters.length, `letters in ${workflowId} are unique`)
  }
  for (const run of store.runs)
    assert.ok(!gone.has(keyOf(run)), `${keyOf(run)} came back to the list after it left`)
}

describe('the run list under any sequence of calls', () => {
  it('fails only with a RunError and keeps the lifecycle rules after every call', () => {
    fc.assert(
      fc.property(fc.array(aCall, { maxLength: 40 }), (calls) => void play(calls)),
      {
        numRuns: 300
      }
    )
  })

  it('leaves a store that store.js writes and reads back as it was', () => {
    fc.assert(
      fc.property(fc.array(aCall, { maxLength: 40 }), (calls) => {
        const store = play(calls)
        const dataDir = mkdtempSync(join(tmpdir(), 'workflows-props-'))
        writeStore(dataDir, store)
        assert.deepEqual(readStore(dataDir), store)
      }),
      { numRuns: 50 }
    )
  })

  // Random sequences rarely restart an issue whose new run is still unsent and then send for the
  // old one, so this case is spelled out.
  it('never marks a later, unsent run of the issue as sending for an earlier run', () => {
    play([
      { call: 'start', number: 1 },
      { call: 'remove', pick: 0 },
      { call: 'start', number: 1 },
      { call: 'sending', pick: 0 }
    ])
  })
})

// ---- placement.js: where a popover opens ----

const EDGE = 8
const GAP = 4
const aSize = fc.integer({ min: 0, max: 2000 })

const aPlacement = fc
  .record({
    view: fc.record({
      width: fc.integer({ min: 0, max: 3000 }),
      height: fc.integer({ min: 0, max: 3000 })
    }),
    popover: fc.record({ width: aSize, height: aSize }),
    top: fc.integer({ min: 0, max: 3000 }),
    height: fc.integer({ min: 0, max: 200 }),
    left: fc.integer({ min: -100, max: 3000 })
  })
  .filter(({ view, top, height }) => top + height <= view.height)
  .map(({ view, popover, top, height, left }) => ({
    view,
    popover,
    trigger: { top, bottom: top + height, left }
  }))

describe('where a popover opens beside its trigger', () => {
  it('never covers its trigger, and its list never runs past the window edge', () => {
    fc.assert(
      fc.property(aPlacement, ({ trigger, popover, view }) => {
        const place = placePopover(trigger, popover, view)
        if (place.up) {
          // `bottom` counts up from the window's bottom edge.
          assert.ok(view.height - place.bottom < trigger.top, 'ends above the trigger')
          assert.ok(view.height - place.bottom - place.maxHeight >= EDGE || place.maxHeight === 0)
        } else {
          assert.ok(place.top > trigger.bottom, 'starts below the trigger')
          assert.ok(place.top + place.maxHeight <= view.height - EDGE || place.maxHeight === 0)
        }
        assert.ok(place.maxHeight >= 0)
      })
    )
  })

  it('opens over the trigger only when too little room is below and more is above', () => {
    fc.assert(
      fc.property(aPlacement, ({ trigger, popover, view }) => {
        const below = view.height - trigger.bottom - GAP
        const above = trigger.top - GAP
        const { up } = placePopover(trigger, popover, view)
        assert.equal(up, popover.height > below - EDGE && above > below)
      })
    )
  })

  it('keeps a popover that fits the window inside it, left and right', () => {
    fc.assert(
      fc.property(aPlacement, ({ trigger, popover, view }) => {
        fc.pre(popover.width <= view.width - 2 * EDGE)
        const { left } = placePopover(trigger, popover, view)
        assert.ok(left >= EDGE && left + popover.width <= view.width - EDGE)
      })
    )
  })
})

// ---- workflow.js: the checks, whatever order the workflow is stored in ----

/** A list in an order fast-check picks. */
const shuffled = (list) =>
  fc.shuffledSubarray(list, { minLength: list.length, maxLength: list.length })

const IDS = ['a', 'b', 'c', 'd', 'e', 'f']
// Kinds weighted so a start and an approval before merge come up often enough to be ready.
const aKind = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom('start-github', 'start-task') },
  { weight: 5, arbitrary: fc.constantFrom(...BLOCK_KINDS) }
)
const aBlocks = fc
  .integer({ min: 1, max: IDS.length })
  .chain((count) =>
    fc.tuple(
      ...IDS.slice(0, count).map((id) =>
        fc
          .record({ kind: aKind, maxRounds: fc.option(fc.integer({ min: 0, max: 3 })) })
          .map((extra) => block(id, extra.kind, { maxRounds: extra.maxRounds }))
      )
    )
  )
const anEdge = (ids) =>
  fc.record({
    from: fc.constantFrom(...ids, 'gone'),
    to: fc.constantFrom(...ids, 'gone'),
    when: fc.constantFrom('next', 'next', 'no')
  })
// A start, then steps that need no approval, joined in a chain: ready unless a NO line breaks it.
const aChain = fc
  .tuple(
    fc.constantFrom('start-github', 'start-task'),
    fc.array(fc.constantFrom('bot', 'thread', 'command', 'evidence', 'approval', 'notify'), {
      maxLength: IDS.length - 1
    })
  )
  .map(([start, steps]) => [start, ...steps].map((kind, index) => block(IDS[index], kind)))
  .chain((blocks) =>
    fc.record({
      blocks: shuffled(blocks),
      edges: fc.constant(blocks.slice(1).map((to, index) => next(blocks[index].id, to.id))),
      extra: fc.array(anEdge(blocks.map((b) => b.id)), { maxLength: 1 })
    })
  )
  .map(({ blocks, edges, extra }) => ({
    id: 'w',
    name: 'Ship',
    version: 1,
    merge: 'you-decide',
    blocks,
    edges: [...edges, ...extra]
  }))
// Any graph, and one that follows the blocks in a shuffled chain, so ready workflows come up too.
const anyWorkflow = aBlocks.chain((blocks) => {
  const ids = blocks.map((b) => b.id)
  const chain = fc
    .shuffledSubarray(ids, { minLength: ids.length, maxLength: ids.length })
    .map((order) => order.slice(1).map((to, index) => next(order[index], to)))
  return fc
    .record({
      edges: fc.oneof(fc.array(anEdge(ids), { maxLength: 10 }), chain),
      extra: fc.array(anEdge(ids), { maxLength: 2 }),
      name: fc.constantFrom('Ship', ' ', ''),
      merge: fc.constantFrom('you-decide', 'bot-when-green')
    })
    .map(({ edges, extra, name, merge }) => ({
      id: 'w',
      name,
      version: 1,
      merge,
      blocks,
      edges: [...edges, ...extra]
    }))
})
const aWorkflow = fc.oneof(anyWorkflow, aChain)

const oneNextEach = (workflow) => {
  const froms = workflow.edges.filter((edge) => edge.when === 'next').map((edge) => edge.from)
  return new Set(froms).size === froms.length
}

describe('a workflow, whatever order its blocks and lines are stored in', () => {
  it('has the same problems whatever order its blocks come in', () => {
    fc.assert(
      fc.property(
        aWorkflow.chain((workflow) => fc.tuple(fc.constant(workflow), shuffled(workflow.blocks))),
        ([workflow, blocks]) =>
          assert.deepEqual(
            workflowProblems({ ...workflow, blocks }).toSorted(),
            workflowProblems(workflow).toSorted()
          )
      )
    )
  })

  it('is ready or not whatever order its lines come in, with the same problems when each block has one next', () => {
    fc.assert(
      fc.property(
        aWorkflow.chain((workflow) => fc.tuple(fc.constant(workflow), shuffled(workflow.edges))),
        ([workflow, edges]) => {
          const before = workflowProblems(workflow)
          const after = workflowProblems({ ...workflow, edges })
          assert.equal(after.length === 0, before.length === 0)
          if (oneNextEach(workflow)) assert.deepEqual(after.toSorted(), before.toSorted())
        }
      )
    )
  })

  it('walks any graph to an end, meeting each block at most once', () => {
    fc.assert(
      fc.property(aWorkflow, (workflow) => {
        const ids = pipeline(workflow).map((b) => b.id)
        assert.equal(new Set(ids).size, ids.length)
      })
    )
  })

  it('meets every block on its pipeline once it is ready', () => {
    fc.assert(
      fc.property(aWorkflow, (workflow) => {
        fc.pre(workflowProblems(workflow).length === 0)
        assert.equal(pipeline(workflow).length, workflow.blocks.length)
      })
    )
  })
})
