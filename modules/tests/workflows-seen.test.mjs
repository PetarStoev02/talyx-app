import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { seenTracker } from '../workflows/seen.js'

const entry = (issue, seenAt = null) => ({ issue, workflowId: 'ship', at: 'x', seenAt })
const open = (issue) => ({ section: 'ship', run: issue, panelHidden: false })
const closed = { section: 'ship', run: null, panelHidden: false }

/** A tracker whose saves are recorded; `fail` makes the next saves refuse. */
function tracker() {
  const saved = []
  const boards = []
  const io = { fail: false }
  const invoke = async (action, input) => {
    if (io.fail) throw new Error('disk full')
    saved.push([action, input.issue])
    return { saved: input.issue }
  }
  return { seen: seenTracker(invoke, (board) => boards.push(board)), saved, boards, io }
}

describe('when a finished task counts as seen', () => {
  it('saves nothing while you look at it, and marks it seen once you close it', async () => {
    const { seen, saved, boards } = tracker()
    seen.view(entry('t#1'))
    await seen.update(open('t#1'))
    assert.deepEqual(saved, [])
    await seen.update(closed)
    assert.deepEqual(saved, [['mark-seen', 't#1']])
    assert.deepEqual(boards, [{ saved: 't#1' }])
  })

  it('marks the one you leave when you open another', async () => {
    const { seen, saved } = tracker()
    seen.view(entry('t#1'))
    await seen.update(open('t#2'))
    assert.deepEqual(saved, [['mark-seen', 't#1']])
  })

  it('needs nothing for a task already seen', async () => {
    const { seen, saved } = tracker()
    seen.view(entry('t#1', 'y'))
    await seen.update(closed)
    assert.deepEqual(saved, [])
  })

  it('marks what was open when the page goes away', async () => {
    const { seen, saved } = tracker()
    seen.view(entry('t#1'))
    await seen.leave()
    assert.deepEqual(saved, [['mark-seen', 't#1']])
  })

  it('keeps a mark that failed to save, and saves it on the next change', async () => {
    const { seen, saved, io } = tracker()
    seen.view(entry('t#1'))
    io.fail = true
    await seen.update(closed)
    assert.deepEqual(saved, [])
    io.fail = false
    await seen.update(closed)
    assert.deepEqual(saved, [['mark-seen', 't#1']])
    await seen.update(closed)
    assert.equal(saved.length, 1)
  })

  it('knows which task it is looking at', () => {
    const { seen } = tracker()
    seen.view(entry('t#1'))
    assert.equal(seen.isViewing(entry('t#1')), true)
    assert.equal(seen.isViewing(entry('t#2')), false)
  })
})
