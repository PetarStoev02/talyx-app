import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  answerBots,
  endRun,
  endRunLabel,
  endRunStops,
  finishedRuns,
  stopRun
} from '../workflows/live.js'
import { markSent, markStopping, startRun } from '../workflows/runs.js'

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
const SHIP = {
  id: 'ship',
  name: 'Ship a feature',
  icon: 'flow',
  version: 1,
  merge: 'you-decide',
  blocks: [block('issue', 'start-github'), block('build', 'thread', { botId: 'T3 Tots' })],
  edges: [next('issue', 'build')]
}
const issue = (number) => ({
  repo: 'acme/api',
  number,
  title: `Issue ${number}`,
  url: `https://github.com/acme/api/issues/${number}`
})
const boardWithTwo = () => {
  const first = startRun(
    { workflows: [SHIP], repos: [], runs: [] },
    { issue: issue(7), workflowId: 'ship', folder: '/code/api', now: 0 }
  ).store
  const both = startRun(first, {
    issue: issue(8),
    workflowId: 'ship',
    folder: '/code/api',
    now: 1
  }).store
  return markSent(both, { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }, 0)
}

const WRITER = { id: 'writer', name: 'Writer', manager: false }
/** The run with a review step after the build, done by Writer. */
const withReview = (run) => ({
  ...run,
  workflow: {
    ...run.workflow,
    blocks: [...run.workflow.blocks, block('review', 'thread', { botId: 'Writer' })],
    edges: [...run.workflow.edges, next('build', 'review')]
  }
})
/** The status of acme/api#7's run started at 0, its newest line posted by `by`. */
const postedBy = (by) => ({
  run: 'acme/api#7',
  state: 'known',
  step: 'build',
  unclear: false,
  by,
  startedAt: new Date(0).toISOString()
})

const removed = (calls) => calls.find(([name]) => name === 'remove-run')

const BOTS = [
  { id: 'default', name: 'Talyx', manager: true },
  { id: 't3-agent', name: 'T3 Tots', manager: false }
]
/** Talyx's module chat, recording each message in `sent`; `send` can be swapped to fail. */
const fakeChat = (sent, bots = BOTS) => {
  const chat = { bots: () => bots, send: async (bot, text) => void sent.push([bot, text]) }
  globalThis.window = { talyxModuleHost: { chat } }
  return chat
}

describe('stopping a run', () => {
  let sent
  let calls
  let chat

  beforeEach(() => {
    sent = []
    calls = []
    chat = fakeChat(sent)
  })
  afterEach(() => delete globalThis.window)

  const invoke = (board) => async (name, input) => {
    calls.push([name, input])
    if (name === 'remove-run')
      return {
        ...board,
        runs: board.runs
          .filter((run) => run.issue !== input.issue)
          .map((run) => ({ ...run, state: 'running', brief: 'next brief' }))
      }
    if (name === 'mark-sent' || name === 'mark-stopping') return board
    throw new Error(name)
  }

  it('tells Talyx and the bot doing the run to stop and report stopped, then removes it', async () => {
    const board = boardWithTwo()
    await stopRun(invoke(board), board.runs[0])
    const stops = sent.filter(([, text]) => /^Stop working on the Workflows task/.test(text))
    assert.deepEqual(
      stops.map(([to]) => to),
      ['t3-agent', 'default']
    )
    assert.match(stops[0][1], /Merge nothing/)
    assert.match(stops[0][1], /\[run acme\/api#7@0\] step=stopped/)
    assert.deepEqual(calls.slice(0, 2), [
      ['mark-stopping', { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }],
      ['remove-run', { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }]
    ])
  })

  it('sends no brief of the workflow’s other task, still unsent: only Start and Send do', async () => {
    const board = boardWithTwo()
    await stopRun(invoke(board), board.runs[0])
    assert.ok(sent.every(([, text]) => /^Stop working on the Workflows task/.test(text)))
  })

  it('given the brief was never sent, removes the run without messaging anyone', async () => {
    const board = boardWithTwo()
    await stopRun(invoke(board), board.runs[1])
    assert.deepEqual(sent, [])
    assert.deepEqual(calls[0], [
      'remove-run',
      { issue: 'acme/api#8', startedAt: new Date(1).toISOString() }
    ])
  })

  const cannotTell = [
    ['Talyx has no module chat', () => (globalThis.window = {}), /cannot send messages/],
    [
      'the bot doing it is not a bot of yours',
      () => fakeChat(sent, [BOTS[0]]),
      /not among your bots/
    ],
    [
      'a message fails to send',
      () => (chat.send = async () => Promise.reject(new Error('Engine unreachable'))),
      /Engine unreachable/
    ]
  ]
  cannotTell.forEach(([why, arrange, message]) =>
    it(`given ${why}, keeps the run and says the bots were not told`, async () => {
      const board = boardWithTwo()
      arrange()
      await assert.rejects(() => stopRun(invoke(board), board.runs[0]), message)
      assert.equal(removed(calls), undefined)
    })
  )
})

describe('stopping a run when only some bots can be told', () => {
  let sent
  let calls

  beforeEach(() => {
    sent = []
    calls = []
  })
  afterEach(() => delete globalThis.window)

  // The main side as it stores the board: marking a run stopping, or removing it.
  const invoke = (board) => async (name, input) => {
    calls.push([name, input])
    if (name === 'mark-stopping') return markStopping(board, input, 0)
    return { ...board, runs: board.runs.filter((run) => run.issue !== input.issue) }
  }

  it('given only the bot doing it was told, keeps the run even after that bot reports stopped', async () => {
    const chat = fakeChat(sent)
    chat.send = async (bot, text) => {
      if (bot === 'default') throw new Error('Engine unreachable')
      sent.push([bot, text])
    }
    const board = boardWithTwo()
    const failure = await stopRun(invoke(board), board.runs[0]).catch((error) => error)
    assert.match(failure.message, /Engine unreachable/)
    assert.deepEqual(
      sent.map(([to]) => to),
      ['t3-agent']
    )
    assert.equal(removed(calls), undefined)
    // The page takes the marked board from the failure, so its watcher keeps the run.
    const reports = { 'acme/api#7': { state: 'known', step: 'stopped', run: 'acme/api#7' } }
    assert.deepEqual(finishedRuns(reports, failure.board.runs), [])
  })

  it('given the bot doing it cannot be told, never tells Talyx, whose stopped would end the run', async () => {
    const chat = fakeChat(sent)
    chat.send = async (bot, text) => {
      if (bot === 't3-agent') throw new Error('Engine unreachable')
      sent.push([bot, text])
    }
    const board = boardWithTwo()
    await assert.rejects(() => stopRun(invoke(board), board.runs[0]), /Engine unreachable/)
    assert.deepEqual(sent, [])
    assert.equal(removed(calls), undefined)
  })

  it('given no step names a bot, tells Talyx alone and removes the run', async () => {
    fakeChat(sent, [BOTS[0]])
    const board = boardWithTwo()
    const unnamed = {
      ...board.runs[0],
      workflow: {
        ...SHIP,
        blocks: SHIP.blocks.map((block) => ({ ...block, botId: null }))
      }
    }
    await stopRun(invoke(board), unnamed)
    assert.deepEqual(
      sent.filter(([, text]) => /^Stop/.test(text)).map(([to]) => to),
      ['default']
    )
    assert.deepEqual(removed(calls), [
      'remove-run',
      { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }
    ])
  })
})

describe('ending a run from its panel', () => {
  let sent
  let calls

  beforeEach(() => {
    sent = []
    calls = []
    fakeChat(sent)
  })
  afterEach(() => delete globalThis.window)

  const invoke = (board) => async (name, input) => {
    calls.push([name, input])
    return { ...board, runs: board.runs.filter((run) => run.issue !== input.issue) }
  }
  const ready = { state: 'known', step: 'ready', pr: 66 }
  const checking = { state: 'known', step: 'build' }

  it('given the run is at Ready, only removes it: the bots may be merging', async () => {
    const board = boardWithTwo()
    await endRun(invoke(board), board.runs[0], ready)
    assert.equal(sent.filter(([, text]) => /^Stop/.test(text)).length, 0)
    assert.deepEqual(calls[0], [
      'remove-run',
      { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }
    ])
  })

  it('given the run is still working, stops it', async () => {
    const board = boardWithTwo()
    await endRun(invoke(board), board.runs[0], checking)
    assert.equal(sent.filter(([, text]) => /^Stop/.test(text)).length, 2)
  })

  const stopsTo = () => sent.filter(([, text]) => /^Stop/.test(text)).map(([to]) => to)

  it('given another bot of the run posted its last line, tells that bot too, each bot once', async () => {
    fakeChat(sent, [...BOTS, WRITER])
    const board = boardWithTwo()
    await endRun(invoke(board), withReview(board.runs[0]), postedBy('writer'))
    assert.deepEqual(stopsTo(), ['t3-agent', 'writer', 'default'])
  })

  it('given Talyx posted the run’s last line, tells Talyx once', async () => {
    const board = boardWithTwo()
    await endRun(invoke(board), board.runs[0], postedBy('default'))
    assert.deepEqual(stopsTo(), ['t3-agent', 'default'])
  })

  it('given a status left by an earlier run of the issue, ignores who posted it', async () => {
    fakeChat(sent, [...BOTS, WRITER])
    const board = boardWithTwo()
    const earlier = { ...postedBy('writer'), startedAt: new Date(5).toISOString() }
    await endRun(invoke(board), withReview(board.runs[0]), earlier)
    assert.deepEqual(stopsTo(), ['t3-agent', 'default'])
  })

  const labels = [
    ['a run at Ready', 0, ready, 'I merged it: remove task'],
    ['a sent run still working', 0, checking, 'Stop task'],
    ['a sent run with no status yet', 0, undefined, 'Stop task'],
    ['a run whose brief was never sent', 1, checking, 'Remove task']
  ]
  labels.forEach(([name, index, status, label]) =>
    it(`names the button for ${name} “${label}”`, () => {
      assert.equal(endRunLabel(boardWithTwo().runs[index], status), label)
    })
  )

  it('tells the bots to stop only for a sent run still working', () => {
    const [sentRun, unsent] = boardWithTwo().runs
    assert.equal(endRunStops(sentRun, checking), true)
    assert.equal(endRunStops(sentRun, undefined), true)
    assert.equal(endRunStops(sentRun, ready), false)
    assert.equal(endRunStops(unsent, checking), false)
  })
})

describe('answering a run that needs you', () => {
  let sent

  beforeEach(() => {
    sent = []
    fakeChat(sent)
  })
  afterEach(() => delete globalThis.window)

  it('sends the answer to the bot doing the run, asking it to carry on and keep reporting', async () => {
    const run = boardWithTwo().runs[0]
    const bot = await answerBots(run, '  Give it two more rounds.  ')
    assert.equal(bot.name, 'T3 Tots')
    const [to, text] = sent[0]
    assert.equal(to, 't3-agent')
    assert.match(text, /^About the Workflows task acme\/api#7: Give it two more rounds\.$/m)
    assert.match(text, /\[run acme\/api#7@0\]/)
  })

  it('given Talyx did the steps itself and asked, sends the answer to Talyx, not the bot the step names', async () => {
    const run = boardWithTwo().runs[0]
    const asked = { ...postedBy('default'), step: 'needs-you' }
    const bot = await answerBots(run, 'Approved.', asked)
    assert.equal(bot.name, 'Talyx')
    assert.equal(sent[0][0], 'default')
  })

  it('given a needs-you left by an earlier run of the issue, sends the answer to the bot doing the run', async () => {
    const run = boardWithTwo().runs[0]
    const earlier = {
      ...postedBy('default'),
      step: 'needs-you',
      startedAt: new Date(5).toISOString()
    }
    await answerBots(run, 'Approved.', earlier)
    assert.equal(sent[0][0], 't3-agent')
  })

  it('refuses an empty answer', async () => {
    await assert.rejects(() => answerBots(boardWithTwo().runs[0], '   '), /Type what/)
    assert.deepEqual(sent, [])
  })
})
