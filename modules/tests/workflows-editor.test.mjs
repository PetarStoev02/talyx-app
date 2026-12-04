import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  BLOCK_STEP,
  WorkflowError,
  addBlock,
  appendBlock,
  blankWorkflow,
  branchOnNo,
  connect,
  deleteWorkflow,
  draftOf,
  historyOf,
  insertBetween,
  recordDraft,
  redoDraft,
  removeBlock,
  saveWorkflow,
  tidyUp,
  undoDraft,
  updateBlock
} from '../workflows/editor.js'
import { activate } from '../workflows/main.js'
import { briefFor, startRun } from '../workflows/runs.js'
import { readStore } from '../workflows/store.js'
import { BLOCK_KINDS, pipeline, stepCount, workflowProblems } from '../workflows/workflow.js'

const AT = { x: 40, y: 40 }

/** Builds Ship a feature on an empty canvas the way the editor does: add, connect, branch. */
function shipOnCanvas() {
  let draft = { ...blankWorkflow(), name: 'Ship a feature' }
  const ids = {}
  for (const kind of ['start-github', 'thread', 'command', 'approval', 'merge']) {
    const added = addBlock(draft, kind, AT)
    draft = added.draft
    ids[kind] = added.id
  }
  draft = connect(draft, ids['start-github'], ids.thread)
  draft = connect(draft, ids.thread, ids.command)
  draft = connect(draft, ids.command, ids.approval)
  draft = connect(draft, ids.approval, ids.merge)
  draft = branchOnNo(draft, ids.command, ids.thread, 3)
  return { draft, ids }
}

const emptyStore = () => ({ workflows: [], repos: [], runs: [] })

/** The draft with its second block's id changed to `id` everywhere it appears. */
function renameBlock(draft, id) {
  const old = draft.blocks[1].id
  const swap = (value) => (value === old ? id : value)
  return {
    ...draft,
    blocks: draft.blocks.map((block) => ({ ...block, id: swap(block.id) })),
    edges: draft.edges.map((edge) => ({ ...edge, from: swap(edge.from), to: swap(edge.to) }))
  }
}
const issue = {
  repo: 'acme/api',
  number: 7,
  title: 'Issue 7',
  url: 'https://github.com/acme/api/issues/7'
}

describe('building a workflow on the canvas', () => {
  it('given an empty canvas, has something to fix, so Save stays disabled', () => {
    assert.ok(workflowProblems(blankWorkflow()).length > 0)
  })

  for (const kind of BLOCK_KINDS)
    it(`adds a “${kind}” block where it was dropped`, () => {
      const { draft, id } = addBlock(blankWorkflow(), kind, { x: 120.4, y: 80.6 })
      const block = draft.blocks.find((candidate) => candidate.id === id)
      assert.equal(block.kind, kind)
      assert.deepEqual(block.position, { x: 120, y: 81 })
    })

  it('gives two blocks of the same kind different ids', () => {
    const first = addBlock(blankWorkflow(), 'thread', AT)
    const second = addBlock(first.draft, 'thread', AT)
    assert.notEqual(first.id, second.id)
  })

  it('refuses a block kind that does not exist', () => {
    assert.throws(() => addBlock(blankWorkflow(), 'loop', AT), WorkflowError)
  })

  it('given blocks added, connected and branched on NO with a round limit, every path ends', () => {
    const { draft, ids } = shipOnCanvas()
    assert.deepEqual(workflowProblems(draft), [])
    assert.deepEqual(
      pipeline(draft).map((block) => block.kind),
      ['start-github', 'thread', 'command', 'approval', 'merge']
    )
    assert.equal(draft.blocks.find((block) => block.id === ids.command).maxRounds, 3)
  })

  it('reconnecting a block replaces its next line instead of adding a second', () => {
    const { draft, ids } = shipOnCanvas()
    const changed = connect(draft, ids.thread, ids.approval)
    assert.deepEqual(
      changed.edges.filter((edge) => edge.from === ids.thread && edge.when === 'next'),
      [{ from: ids.thread, to: ids.approval, when: 'next' }]
    )
  })

  it('taking the NO branch away clears its round limit', () => {
    const { draft, ids } = shipOnCanvas()
    const changed = branchOnNo(draft, ids.command, null)
    assert.equal(changed.edges.filter((edge) => edge.when === 'no').length, 0)
    assert.equal(changed.blocks.find((block) => block.id === ids.command).maxRounds, null)
  })

  it('removing a block takes its lines with it, and the gap must be closed before Save', () => {
    const { draft, ids } = shipOnCanvas()
    const changed = removeBlock(draft, ids.approval)
    assert.equal(changed.blocks.length, 4)
    assert.ok(changed.edges.every((edge) => edge.from !== ids.approval && edge.to !== ids.approval))
    assert.ok(workflowProblems(changed).length > 0)
  })

  it('given a workflow with no name, says so', () => {
    const { draft } = shipOnCanvas()
    assert.ok(workflowProblems({ ...draft, name: ' ' }).includes('Give the workflow a name.'))
  })
})

describe('clicking a block in the palette', () => {
  const named = (draft) => ({ ...draft, name: 'Fix it' })

  it('given only a start, joins the new block after it, so the workflow is ready', () => {
    const start = appendBlock(named(blankWorkflow()), 'start-github', AT)
    const { draft, id } = appendBlock(start.draft, 'thread', AT)
    assert.deepEqual(
      pipeline(draft).map((block) => block.id),
      [start.id, id]
    )
    assert.deepEqual(workflowProblems(draft), [])
  })

  it('given a pipeline, joins the new block after its last block', () => {
    const { draft, ids } = shipOnCanvas()
    const withoutMerge = removeBlock(draft, ids.merge)
    const added = appendBlock(withoutMerge, 'notify', AT)
    assert.equal(pipeline(added.draft).at(-1).id, added.id)
  })

  for (const [why, build] of [
    ['the canvas is empty', () => blankWorkflow()],
    ['the pipeline ends in Merge PR, which has no next', () => shipOnCanvas().draft]
  ])
    it(`given ${why}, leaves the new block loose`, () => {
      const before = build()
      const { draft } = appendBlock(before, 'notify', AT)
      assert.deepEqual(draft.edges, before.edges)
    })

  it('given a second start block, leaves it loose', () => {
    const start = appendBlock(blankWorkflow(), 'start-github', AT)
    const { draft } = appendBlock(start.draft, 'start-task', AT)
    assert.deepEqual(draft.edges, [])
  })

  it('given the last block already points at a block that is gone, keeps that line', () => {
    const start = addBlock(blankWorkflow(), 'start-github', AT)
    const dangling = {
      ...start.draft,
      edges: [{ from: start.id, to: 'thread-9', when: 'next' }]
    }
    const { draft } = appendBlock(dangling, 'thread', AT)
    assert.deepEqual(draft.edges, dangling.edges)
  })
})

describe('counting a workflow’s steps', () => {
  it('counts every block but the start, as the editor, sidebar and details say', () => {
    const { draft } = shipOnCanvas()
    assert.equal(stepCount(draft), draft.blocks.length - 1)
    assert.equal(stepCount(blankWorkflow()), 0)
  })
})

describe('adding a block on a line', () => {
  it('puts it between the two blocks, so the run meets it in between', () => {
    const { draft, ids } = shipOnCanvas()
    const { draft: changed, id } = insertBetween(draft, ids.thread, ids.command, 'evidence')
    assert.deepEqual(
      pipeline(changed).map((block) => block.kind),
      ['start-github', 'thread', 'evidence', 'command', 'approval', 'merge']
    )
    assert.deepEqual(workflowProblems(changed), [])
    assert.equal(changed.blocks.find((block) => block.id === id).kind, 'evidence')
  })

  it('takes the place of the block after it, and moves that block and those below it down', () => {
    const { ids, draft } = shipOnCanvas()
    const laid = tidyUp(draft)
    const at = (d, id) => d.blocks.find((block) => block.id === id).position
    const { draft: changed, id } = insertBetween(laid, ids.thread, ids.command, 'evidence')
    assert.deepEqual(at(changed, id), at(laid, ids.command))
    assert.equal(at(changed, ids.command).y, at(laid, ids.command).y + BLOCK_STEP)
    assert.equal(at(changed, ids.merge).y, at(laid, ids.merge).y + BLOCK_STEP)
    assert.deepEqual(at(changed, ids.thread), at(laid, ids.thread))
  })

  it('refuses a line that is not there', () => {
    const { draft, ids } = shipOnCanvas()
    assert.throws(() => insertBetween(draft, ids.thread, ids.merge, 'notify'), WorkflowError)
  })
})

describe('tidying up the canvas', () => {
  it('lines the blocks up in the order a run meets them, one step apart', () => {
    const { draft, ids } = shipOnCanvas()
    const tidy = tidyUp(draft)
    const ys = pipeline(tidy).map((block) => block.position.y)
    assert.deepEqual(
      ys.map((y) => y - ys[0]),
      [0, 1, 2, 3, 4].map((n) => n * BLOCK_STEP)
    )
    assert.equal(new Set(pipeline(tidy).map((block) => block.position.x)).size, 1)
    assert.deepEqual(tidy.edges, draft.edges)
    assert.equal(tidy.blocks.find((block) => block.id === ids.merge).kind, 'merge')
  })

  it('puts blocks not yet connected in a column of their own, beside the pipeline', () => {
    const { draft } = shipOnCanvas()
    const loose = addBlock(draft, 'notify', { x: 0, y: 0 })
    const tidy = tidyUp(loose.draft)
    const notify = tidy.blocks.find((block) => block.id === loose.id)
    const start = pipeline(tidy)[0]
    assert.ok(notify.position.x > start.position.x)
    assert.equal(notify.position.y, start.position.y)
  })

  it('given an empty canvas, changes nothing', () => {
    assert.deepEqual(tidyUp(blankWorkflow()), blankWorkflow())
  })
})

describe('undo and redo on the canvas', () => {
  const steps = () => {
    const { draft } = shipOnCanvas()
    let history = historyOf(blankWorkflow())
    history = recordDraft(history, { ...blankWorkflow(), name: 'One' })
    history = recordDraft(history, draft)
    return { history, draft }
  }

  it('given no change yet, has nothing to undo or redo', () => {
    const history = historyOf(blankWorkflow())
    assert.equal(undoDraft(history), history)
    assert.equal(redoDraft(history), history)
  })

  it('undoes each change in turn, and redoes them', () => {
    const { history, draft } = steps()
    const once = undoDraft(history)
    assert.equal(once.present.name, 'One')
    const twice = undoDraft(once)
    assert.deepEqual(twice.present, blankWorkflow())
    assert.equal(redoDraft(redoDraft(twice)).present, draft)
  })

  it('given a new change after an undo, drops what could be redone', () => {
    const { history } = steps()
    const changed = recordDraft(undoDraft(history), { ...blankWorkflow(), name: 'Two' })
    assert.equal(redoDraft(changed), changed)
  })

  it('takes changes with the same tag, such as one drag or typing in one field, as one', () => {
    let history = historyOf(blankWorkflow())
    for (const name of ['S', 'Sh', 'Shi', 'Ship'])
      history = recordDraft(history, { ...blankWorkflow(), name }, 'name')
    assert.equal(history.present.name, 'Ship')
    assert.deepEqual(undoDraft(history).present, blankWorkflow())
  })

  it('given a step that ends where it began, such as text typed then deleted, drops it', () => {
    let history = recordDraft(historyOf(blankWorkflow()), { ...blankWorkflow(), name: 'A' })
    history = recordDraft(history, { ...blankWorkflow(), name: 'AB' }, 'name')
    history = recordDraft(history, { ...blankWorkflow(), name: 'A' }, 'name')
    assert.equal(history.present.name, 'A')
    assert.deepEqual(undoDraft(history).present, blankWorkflow())
  })

  it('given an undo between them, does not join two changes with the same tag', () => {
    let history = recordDraft(historyOf(blankWorkflow()), { ...blankWorkflow(), name: 'A' }, 'name')
    history = undoDraft(history)
    history = recordDraft(history, { ...blankWorkflow(), name: 'B' }, 'name')
    assert.deepEqual(undoDraft(history).present, blankWorkflow())
  })

  it('ignores a change that changes nothing, and keeps what could be redone', () => {
    const history = historyOf(blankWorkflow())
    assert.equal(recordDraft(history, history.present), history)
    const { draft } = shipOnCanvas()
    const tidy = tidyUp(draft)
    const undone = undoDraft(recordDraft(historyOf(tidy), { ...tidy, name: 'Renamed' }))
    const again = recordDraft(undone, tidyUp(undone.present))
    assert.equal(again, undone)
    assert.equal(redoDraft(again).present.name, 'Renamed')
  })
})

describe('saving a workflow', () => {
  it('given a new workflow, gives it an id from its name and version 1', () => {
    const { workflow, store } = saveWorkflow(emptyStore(), shipOnCanvas().draft)
    assert.equal(workflow.id, 'ship-a-feature')
    assert.equal(workflow.version, 1)
    assert.deepEqual(store.workflows, [workflow])
  })

  it('given a name already taken, picks a free id', () => {
    const once = saveWorkflow(emptyStore(), shipOnCanvas().draft).store
    assert.equal(saveWorkflow(once, shipOnCanvas().draft).workflow.id, 'ship-a-feature-2')
  })

  it('given an edit of a saved workflow, saves it as the next version', () => {
    const first = saveWorkflow(emptyStore(), shipOnCanvas().draft)
    const draft = { ...draftOf(first.workflow), name: 'Ship it' }
    const second = saveWorkflow(first.store, draft)
    assert.equal(second.workflow.version, 2)
    assert.deepEqual(
      second.store.workflows.map((workflow) => workflow.name),
      ['Ship it']
    )
  })

  it('given the saved workflow unchanged, keeps its version, so a retried live test makes none', () => {
    const first = saveWorkflow(emptyStore(), shipOnCanvas().draft)
    const again = saveWorkflow(first.store, draftOf(first.workflow))
    assert.equal(again.workflow.version, 1)
    assert.equal(again.store, first.store)
  })

  it('refuses a workflow that cannot run yet, as Save is disabled until every path ends', () => {
    const { draft, ids } = shipOnCanvas()
    assert.throws(
      () => saveWorkflow(emptyStore(), removeBlock(draft, ids.approval)),
      /cannot be saved yet/
    )
  })

  for (const [why, change] of [
    [
      'a block id that cannot be a status-line step',
      (d) => updateBlock(d, d.blocks[0].id, { id: 'Bad Id' })
    ],
    // The id pattern read 5 as "5" and passed it; readStore then refused the saved store.
    ['a block id that is a number, on the block and its lines', (d) => renameBlock(d, 5)],
    ['an unknown icon', (d) => ({ ...d, icon: 'rocket' })],
    ['an unknown merge mode', (d) => ({ ...d, merge: 'always' })],
    ['a round limit over 20', (d) => updateBlock(d, d.blocks[2].id, { maxRounds: 99 })],
    ['two blocks with one id', (d) => ({ ...d, blocks: [...d.blocks, { ...d.blocks[1] }] })],
    [
      'a block sending a NO to two places',
      (d) => ({
        ...d,
        edges: [...d.edges, { from: d.blocks[2].id, to: d.blocks[0].id, when: 'no' }]
      })
    ],
    ['an unknown pass condition', (d) => updateBlock(d, d.blocks[2].id, { passWhen: ['vibes'] })]
  ])
    it(`refuses ${why}`, () => {
      assert.throws(() => saveWorkflow(emptyStore(), change(shipOnCanvas().draft)), WorkflowError)
    })

  it('refuses to save over a workflow that was deleted', () => {
    assert.throws(
      () => saveWorkflow(emptyStore(), { ...shipOnCanvas().draft, id: 'gone' }),
      /no longer exists/
    )
  })
})

describe('editing a workflow while a run is in progress', () => {
  it('leaves the running run, and its brief, on the version it started with', () => {
    const saved = saveWorkflow(emptyStore(), shipOnCanvas().draft)
    const started = startRun(saved.store, {
      issue,
      workflowId: saved.workflow.id,
      folder: '/code/api',
      now: 0
    })
    const briefBefore = briefFor(started.run)
    const { draft, ids } = shipOnCanvas()
    const edited = saveWorkflow(started.store, {
      ...updateBlock(draft, ids.thread, { instruction: 'Something new' }),
      id: saved.workflow.id
    }).store
    const run = edited.runs[0]
    assert.equal(run.workflow.version, 1)
    assert.equal(edited.workflows[0].version, 2)
    assert.equal(briefFor(run), briefBefore)
  })
})

describe('Save from the page', () => {
  it('stores the workflow in the module’s data folder and answers with the new board', () => {
    const handlers = {}
    const dataDir = mkdtempSync(join(tmpdir(), 'wf-save-'))
    activate({ dataDir, handle: (name, fn) => (handlers[name] = fn), log: { info() {} } })
    const { board, saved } = handlers['save-workflow'](shipOnCanvas().draft)
    assert.equal(saved, 'ship-a-feature')
    assert.deepEqual(board.workflows[0].problems, [])
    assert.equal(readStore(dataDir).workflows[0].version, 1)
  })
})

describe('deleting a workflow', () => {
  const saved = () => saveWorkflow(emptyStore(), shipOnCanvas().draft)

  it('takes it off the list with the repo links that started in it', () => {
    const { store, workflow } = saved()
    const linked = {
      ...store,
      repos: [{ repo: 'acme/api', workflowId: workflow.id, folder: '/x' }]
    }
    const after = deleteWorkflow(linked, workflow.id)
    assert.deepEqual(after.workflows, [])
    assert.deepEqual(after.repos, [])
  })

  it('refuses while a run still uses it', () => {
    const { store, workflow } = saved()
    const started = startRun(store, { issue, workflowId: workflow.id, folder: '/code/api', now: 0 })
    assert.throws(
      () => deleteWorkflow(started.store, workflow.id),
      /still has a task\. Remove it first/
    )
  })

  it('says so when the workflow is already gone', () => {
    assert.throws(() => deleteWorkflow(emptyStore(), 'gone'), /no longer exists/)
  })
})
