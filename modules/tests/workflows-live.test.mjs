import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  checkStatuses,
  endRun,
  endRunLabel,
  endRunStops,
  finishRuns,
  finishedRuns,
  handOnRuns,
  readStatuses,
  removeTask,
  sendBrief,
  sendUnsent,
  startTasks,
  stopRun,
  stretchBrief,
  stretchesOf,
  handBackProblem
} from '../workflows/live.js'
import { activate, isImageHeader } from '../workflows/main.js'
import { RunError, markSent, removeRun, runPhase, startRun } from '../workflows/runs.js'
import { runStatus } from '../workflows/status.js'
import { readStore, writeStore } from '../workflows/store.js'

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
  blocks: [
    block('issue', 'start-github'),
    block('build', 'thread', { botId: 't3-tots' }),
    block('check', 'command', { botId: 't3-tots', maxRounds: 3 }),
    block('approve', 'approval'),
    block('merge', 'merge')
  ],
  edges: [
    next('issue', 'build'),
    next('build', 'check'),
    { from: 'check', to: 'build', when: 'no' },
    next('check', 'approve'),
    next('approve', 'merge')
  ]
}
const issue = (number) => ({
  repo: 'acme/api',
  number,
  title: `Issue ${number}`,
  url: `https://github.com/acme/api/issues/${number}`
})
const start = (store, number) =>
  startRun(store, { issue: issue(number), workflowId: 'ship', folder: '/code/api', now: 0 }).store
const empty = () => ({ workflows: [SHIP], repos: [], runs: [] })
// Statuses as checkStatuses reads them: each with the start of the run it was read for.
const readFor = (runs, statuses) =>
  Object.fromEntries(
    Object.entries(statuses).map(([issue, status]) => [
      issue,
      { ...status, startedAt: runs.find((run) => run.issue === issue)?.startedAt }
    ])
  )
// Each message sent, by its first line: a brief's own text, before the bots it hands steps to.
const firstLines = (sent) => sent.map(([bot, text]) => [bot, text.split('\n')[0]])
// The board as main answers it: each run with its brief.
const briefed = (store) => ({
  ...store,
  runs: store.runs.map((run) => ({ ...run, brief: `brief ${run.issue}` }))
})

describe('recording that Talyx got the brief', () => {
  it('stamps the running run', () => {
    const store = markSent(
      start(empty(), 7),
      { issue: 'acme/api#7', startedAt: new Date(0).toISOString() },
      Date.parse('2026-11-09T10:00:00Z')
    )
    assert.equal(store.runs[0].sentAt, '2026-11-09T10:00:00.000Z')
  })

  it('stamps a run beside another in the same workflow', () => {
    const store = markSent(
      start(start(empty(), 7), 8),
      { issue: 'acme/api#8', startedAt: new Date(0).toISOString() },
      0
    )
    assert.deepEqual(
      store.runs.map((run) => [run.issue, run.sentAt]),
      [
        ['acme/api#7', null],
        ['acme/api#8', new Date(0).toISOString()]
      ]
    )
  })

  it('refuses a run that is not on the list', () => {
    assert.throws(
      () => markSent(empty(), { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }, 0),
      RunError
    )
  })
})

describe("a run's status from the bots' replies", () => {
  const run = start(empty(), 7).runs[0]

  it('is waiting until a bot posts a line for the run', () => {
    assert.equal(runStatus(run, { default: ['On it.'], 't3-tots': [] }).state, 'waiting')
  })

  it('is unclear when the only line for the run is broken', () => {
    assert.equal(runStatus(run, { default: ['[run acme/api#7@0] step=flying'] }).state, 'unclear')
  })

  it('reads the step, round, PR and verdicts', () => {
    const status = runStatus(run, {
      default: ['[run acme/api#7@0] step=check round=2 pr=66 verdict=NO/YES']
    })
    assert.deepEqual(
      {
        state: status.state,
        step: status.step,
        round: status.round,
        pr: status.pr,
        verdict: status.verdict
      },
      {
        state: 'known',
        step: 'check',
        round: 2,
        pr: 66,
        verdict: { okToMerge: false, coversIssue: true }
      }
    )
  })

  it('takes the bot doing the work over Talyx, whose line may be older news, and names that bot', () => {
    const status = runStatus(
      run,
      {
        default: ['[run acme/api#7@0] step=check round=1'],
        't3-tots': ['[run acme/api#7@0] step=build round=2']
      },
      'default'
    )
    assert.equal(status.step, 'build')
    assert.equal(status.by, 't3-tots')
  })

  it('reads Talyx, and names it as the poster, when no bot doing the work has posted', () => {
    const status = runStatus(
      run,
      { default: ['[run acme/api#7@0] step=build'], 't3-tots': [] },
      'default'
    )
    assert.equal(status.step, 'build')
    // So an answer to this run goes to Talyx, the bot that is actually doing it.
    assert.equal(status.by, 'default')
  })

  it('needs you when any bot doing the work says so, even if another is further on', () => {
    const status = runStatus(
      run,
      {
        't3-tots': ['[run acme/api#7@0] step=ready pr=66'],
        reviewer: ['[run acme/api#7@0] step=needs-you reason="review failed"']
      },
      'default'
    )
    assert.deepEqual([status.step, status.reason], ['needs-you', 'review failed'])
  })

  const two = (tots, reviewer) =>
    runStatus(
      run,
      { 't3-tots': [`[run acme/api#7@0] ${tots}`], reviewer: [`[run acme/api#7@0] ${reviewer}`] },
      'default'
    )

  it('in the same round, takes the further step', () => {
    assert.equal(two('step=build round=1', 'step=ready round=1 pr=66').step, 'ready')
  })

  it('takes the higher round, as a NO loops back to an earlier step', () => {
    const status = two('step=build round=2', 'step=ready round=1')
    assert.deepEqual([status.step, status.round], ['build', 2])
  })

  it('is unclear when two bots disagree with no rounds to order them', () => {
    assert.equal(two('step=build', 'step=ready pr=66').state, 'unclear')
  })

  it('agrees with itself when both bots report the same step', () => {
    assert.equal(two('step=check round=1', 'step=check round=2').round, 2)
  })

  it('lets merged or stopped win over a needs-you left in another chat', () => {
    assert.equal(two('step=merged', 'step=needs-you reason="x"').step, 'merged')
    assert.equal(two('step=needs-you reason="x"', 'step=stopped').step, 'stopped')
  })

  it('reads a reason that happens to hold =<', () => {
    const status = two('step=ready round=1', 'step=needs-you reason="config x=<y is invalid"')
    assert.deepEqual([status.step, status.reason], ['needs-you', 'config x=<y is invalid'])
  })

  it('is unclear about a line whose fields are placeholders, unless it is the template', () => {
    assert.equal(
      runStatus(run, { 't3-tots': ['[run acme/api#7@0] step=check round=<bad>'] }).state,
      'unclear'
    )
  })

  it('ignores lines an earlier run of the same issue left in the chat', () => {
    const status = runStatus(run, { 't3-tots': ['[run acme/api#7@kx1] step=stopped'] }, 'default')
    assert.equal(status.state, 'waiting')
  })

  it("does not read the brief's own template, quoted back, as a report", () => {
    const quoted =
      '[run acme/api#7@0] step=<step> round=<n> pr=<n> head=<sha> verdict=<YES|NO>/<YES|NO>'
    assert.equal(runStatus(run, { default: [quoted] }, 'default').state, 'waiting')
  })

  it('ignores lines about other runs', () => {
    assert.equal(runStatus(run, { default: ['[run acme/api#8@0] step=merged'] }).state, 'waiting')
  })
})

describe('the stretches a run is cut into, one bot each', () => {
  const BOTS = [
    { id: 'default', name: 'Talyx', manager: true },
    { id: 'wf-a', name: 'Bot A', manager: false },
    { id: 'wf-b', name: 'Bot B', manager: false }
  ]
  /** A run of the steps `[id, kind, botId]` in order, from a typed task. */
  const runOf = (steps, edges = []) => {
    const blocks = [
      block('task', 'start-task'),
      ...steps.map(([id, kind, botId]) => block(id, kind, { botId }))
    ]
    const ids = blocks.map((b) => b.id)
    return {
      issue: 'task#1',
      source: 'task',
      startedAt: new Date(0).toISOString(),
      brief: 'THE BRIEF',
      workflow: {
        ...SHIP,
        blocks,
        edges: [...ids.slice(1).map((id, i) => next(ids[i], id)), ...edges]
      }
    }
  }
  const cut = (run) =>
    stretchesOf(run, BOTS).map(({ bot, steps }) => `${bot?.id}: ${steps.join(' ')}`)

  it('gives a bot its step and the steps after it that name no bot, up to the next bot', () => {
    const run = runOf([
      ['bot-1', 'thread', 'Bot A'],
      ['approval-1', 'approval', null],
      ['bot-2', 'thread', 'Bot B'],
      ['notify-1', 'notify', null]
    ])
    assert.deepEqual(cut(run), ['wf-a: task bot-1 approval-1', 'wf-b: bot-2 notify-1'])
  })

  it('keeps steps before the first bot with Talyx when Talyx has more than the start', () => {
    const run = runOf([
      ['review-0', 'thread', 'Talyx'],
      ['bot-1', 'thread', 'Bot A'],
      ['review-1', 'thread', 'Talyx']
    ])
    assert.deepEqual(cut(run), ['default: task review-0', 'wf-a: bot-1 review-1'])
  })

  it('given no step names a bot but Talyx, is one stretch, Talyx’s', () => {
    assert.deepEqual(cut(runOf([['review-1', 'thread', 'Talyx']])), ['default: task review-1'])
    assert.deepEqual(
      stretchesOf(runOf([['bot-1', 'thread', 'Bot A']]), []).map(({ bot }) => bot),
      [null]
    )
  })

  it('tells each bot its steps, the last one how to end the run, the others how to hand it on', () => {
    const run = runOf([
      ['bot-1', 'thread', 'Bot A'],
      ['bot-2', 'thread', 'Bot B']
    ])
    const stretches = stretchesOf(run, BOTS)
    const first = stretchBrief(run, stretches, 0)
    const last = stretchBrief(run, stretches, 1, 'a sentence')
    assert.ok(first.startsWith('THE BRIEF\n'))
    assert.match(first, /^Your steps: task, bot-1\.$/m)
    // A bot that posts one line and ends its turn leaves the run stuck: no one hands it on.
    assert.match(
      first,
      /^Do them all now, in this one turn: post each step’s line as you finish it, and end your turn only after your last step’s line\.$/m
    )
    assert.match(first, /Once your last step \(bot-1\) has passed, add result="…" to its line/)
    assert.doesNotMatch(first, /step=done/)
    assert.match(last, /^Your steps: bot-2\.$/m)
    assert.match(last, /post step=done result="…"/)
    assert.match(last, /^Before you: a sentence$/m)
  })

  const handBacks = [
    [
      'a bot with steps on both sides of another’s',
      [
        ['bot-1', 'thread', 'Bot A'],
        ['bot-2', 'thread', 'Bot B'],
        ['bot-3', 'thread', 'Bot A']
      ],
      [],
      /Bot A has steps on both sides of another bot’s, which Workflows cannot hand back yet\. The brief was not sent\./
    ],
    [
      'a NO going back to another bot’s step',
      [
        ['bot-1', 'thread', 'Bot A'],
        ['check-1', 'command', 'Bot B']
      ],
      [{ from: 'check-1', to: 'bot-1', when: 'no' }],
      /A NO in this workflow goes back to another bot’s step/
    ]
  ]
  const refusals = [
    ...handBacks,
    [
      'a step naming a bot that is not yours',
      [['bot-1', 'thread', 'Gone bot']],
      [],
      /Gone bot is not among your bots/
    ]
  ]
  for (const [why, steps, edges, message] of refusals)
    it(`given ${why}, sends no brief and marks nothing`, async () => {
      const sent = []
      const calls = []
      globalThis.window = {
        talyxModuleHost: { chat: { bots: () => BOTS, send: async (...m) => void sent.push(m) } }
      }
      try {
        const run = { ...runOf(steps, edges), issue: `task#${why.length}`, sentAt: null }
        await assert.rejects(
          sendBrief(async (name) => void calls.push(name), run),
          message
        )
        assert.deepEqual(sent, [])
        assert.deepEqual(calls, [])
      } finally {
        delete globalThis.window
      }
    })

  for (const [why, steps, edges, message] of handBacks)
    it(`given ${why}, the editor shows it before the workflow is started`, () => {
      // The same sentence the refused brief gives.
      const problem = handBackProblem(runOf(steps, edges).workflow, BOTS)
      assert.match(`${problem} The brief was not sent.`, message)
    })

  it('given a NO inside one bot’s steps, the editor shows nothing', () => {
    const inside = runOf(
      [
        ['bot-1', 'thread', 'Bot A'],
        ['check-1', 'command', null]
      ],
      [{ from: 'check-1', to: 'bot-1', when: 'no' }]
    )
    assert.equal(handBackProblem(inside.workflow, BOTS), null)
  })

  it('given no bots to tell apart, the editor shows nothing', () => {
    const [[, bothSides]] = handBacks
    assert.equal(handBackProblem(runOf(bothSides).workflow, []), null)
  })

  it('given a NO inside one bot’s steps, sends the brief', async () => {
    const sent = []
    globalThis.window = {
      talyxModuleHost: { chat: { bots: () => BOTS, send: async (...m) => void sent.push(m) } }
    }
    try {
      const run = {
        ...runOf(
          [
            ['bot-1', 'thread', 'Bot A'],
            ['check-1', 'command', null]
          ],
          [{ from: 'check-1', to: 'bot-1', when: 'no' }]
        ),
        issue: 'task#inside',
        sentAt: null
      }
      const board = { runs: [run] }
      await sendBrief(async () => board, run)
      assert.deepEqual(
        sent.map(([to]) => to),
        ['wf-a']
      )
    } finally {
      delete globalThis.window
    }
  })
})

describe('handing a run to its next bot', () => {
  const BOTS = [
    { id: 'default', name: 'Talyx', manager: true },
    { id: 'wf-a', name: 'Bot A', manager: false },
    { id: 'wf-b', name: 'Bot B', manager: false }
  ]
  const blocks = [
    block('task', 'start-task'),
    block('bot-1', 'thread', { botId: 'Bot A' }),
    block('approval-1', 'approval'),
    block('bot-2', 'thread', { botId: 'Bot B' }),
    block('notify-1', 'notify')
  ]
  const ids = blocks.map((b) => b.id)
  const RUN = {
    issue: 'task#1',
    source: 'task',
    state: 'running',
    title: 'T',
    startedAt: new Date(0).toISOString(),
    sentAt: new Date(0).toISOString(),
    handedOn: 0,
    brief: 'THE BRIEF',
    workflow: { ...SHIP, blocks, edges: ids.slice(1).map((id, i) => next(ids[i], id)) }
  }
  const line = (rest) => `[run task#1@0] ${rest}`
  let replies, sent, calls
  beforeEach(() => {
    replies = { default: [], 'wf-a': [], 'wf-b': [] }
    sent = []
    calls = []
    globalThis.window = {
      talyxModuleHost: {
        chat: {
          bots: () => BOTS,
          replies: async (bot) => replies[bot] ?? [],
          send: async (bot, text) => void sent.push([bot, text])
        }
      }
    }
  })
  afterEach(() => delete globalThis.window)

  it('given A’s last step passed with a result, hands B its steps and what A made', async () => {
    replies['wf-a'] = [
      line('step=bot-1 round=1'),
      line('step=approval-1 round=1 result="a sentence"')
    ]
    const [handOff] = (await checkStatuses([RUN])).handOffs
    assert.equal(handOff.index, 1)
    assert.equal(handOff.bot.id, 'wf-b')
    assert.match(handOff.text, /^Your steps: bot-2, notify-1\.$/m)
    assert.match(handOff.text, /^Before you: a sentence$/m)
  })

  it('given A posted more after its passed last step, still hands B its steps', async () => {
    replies['wf-a'] = [line('step=approval-1 round=1 result="x"'), line('step=ready round=1')]
    assert.equal((await checkStatuses([RUN])).handOffs.length, 1)
  })

  it('given A’s last step is a check a NO can leave, hands on only from its line with a result', async () => {
    const checked = {
      ...RUN,
      issue: 'task#3',
      workflow: {
        ...RUN.workflow,
        blocks: RUN.workflow.blocks.map((b) =>
          b.id === 'approval-1' ? { ...b, kind: 'command', maxRounds: 3 } : b
        ),
        edges: [...RUN.workflow.edges, { from: 'approval-1', to: 'bot-1', when: 'no' }]
      }
    }
    replies['wf-a'] = ['[run task#3@0] step=approval-1 round=1']
    assert.deepEqual((await checkStatuses([checked])).handOffs, [])
    replies['wf-a'] = ['[run task#3@0] step=approval-1 round=2 result="passed"']
    assert.equal((await checkStatuses([checked])).handOffs.length, 1)
  })

  it('given a run sent before stretches, hands nothing on and lets any bot end it', async () => {
    replies['wf-a'] = [
      line('step=approval-1 round=1 result="x"'),
      line('step=done round=1 result="y"')
    ]
    const { statuses, handOffs } = await checkStatuses([{ ...RUN, handedOn: undefined }])
    assert.deepEqual(handOffs, [])
    assert.equal(statuses['task#1'].step, 'done')
  })

  const notYet = [
    ['A’s last step has no result', { 'wf-a': [line('step=approval-1 round=1')] }],
    ['A is still on an earlier step', { 'wf-a': [line('step=bot-1 round=1 result="x"')] }],
    ['the line is from another bot', { 'wf-b': [line('step=approval-1 round=1 result="x"')] }],
    ['the line is a NO', { 'wf-a': [line('step=approval-1 round=1 verdict=NO/NO result="x"')] }]
  ]
  for (const [why, chats] of notYet)
    it(`given ${why}, hands nothing on`, async () => {
      Object.assign(replies, chats)
      assert.deepEqual((await checkStatuses([RUN])).handOffs, [])
    })

  it('given B was handed its steps already, hands nothing on again', async () => {
    replies['wf-a'] = [line('step=approval-1 round=1 result="x"')]
    assert.deepEqual((await checkStatuses([{ ...RUN, handedOn: 1 }])).handOffs, [])
  })

  it('given a status check says A’s last step passed, hands nothing on: only A’s own chat counts', async () => {
    // Its own task: the page keeps each bot's lines it saw for a run across checks.
    const run = { ...RUN, issue: 'task#2' }
    const invoke = async (name, input) =>
      input?.profile === 'wf-a'
        ? { answer: { text: '[run task#2@0] step=approval-1 round=1 result="x"', at: Date.now() } }
        : {}
    assert.deepEqual((await checkStatuses([run], invoke)).handOffs, [])
  })

  it('given A reaches the Approval stop among its steps, shows the run waiting on you', async () => {
    replies['wf-a'] = [line('step=bot-1 round=1'), line('step=ready round=1')]
    const { statuses } = await checkStatuses([RUN])
    assert.equal(statuses['task#1'].step, 'ready')
    assert.deepEqual(finishedRuns(statuses, [RUN]), [])
  })

  it('given A has no Approval stop among its steps, its ready line does not count', async () => {
    const noStop = {
      ...RUN,
      issue: 'task#6',
      workflow: {
        ...RUN.workflow,
        blocks: RUN.workflow.blocks.map((b) =>
          b.id === 'approval-1' ? { ...b, kind: 'command' } : b
        )
      }
    }
    replies['wf-a'] = ['[run task#6@0] step=bot-1 round=1', '[run task#6@0] step=ready round=1']
    const { statuses } = await checkStatuses([noStop])
    assert.equal(statuses['task#6'].step, 'bot-1')
  })

  it('never lets A end the run while B still has steps', async () => {
    replies['wf-a'] = [line('step=bot-1 round=1'), line('step=done round=1 result="early"')]
    const { statuses } = await checkStatuses([RUN])
    assert.equal(statuses['task#1'].step, 'bot-1')
    assert.deepEqual(finishedRuns(statuses, [RUN]), [])
  })

  it('lets B end the run once it holds the last steps', async () => {
    replies['wf-a'] = [line('step=approval-1 round=1 result="x"')]
    replies['wf-b'] = [line('step=bot-2 round=1'), line('step=done round=1 result="ok"')]
    const { statuses } = await checkStatuses([{ ...RUN, handedOn: 1 }])
    assert.equal(statuses['task#1'].step, 'done')
  })

  /** Main as it stores the board: claims as markHanded does. */
  const mainWith = (runs, { refuse = false } = {}) => {
    const board = { runs }
    return async (name, input) => {
      calls.push([name, input])
      if (name === 'mark-handed') {
        if (refuse) throw new Error('had those steps handed on already')
        board.runs = board.runs.map((run) =>
          run.issue === input.issue ? { ...run, handedOn: input.index } : run
        )
      }
      return board
    }
  }
  const due = () => ({ run: RUN, index: 1, bot: BOTS[2], text: 'B’s brief' })

  it('claims the hand-off, then sends it, once', async () => {
    const invoke = mainWith([RUN])
    const result = await handOnRuns(invoke, { runs: [RUN] }, [due()])
    assert.deepEqual(sent, [['wf-b', 'B’s brief']])
    assert.equal(result.board.runs[0].handedOn, 1)
    assert.deepEqual(result.handed, ['task#1@0'])
    assert.deepEqual(
      calls.map(([name]) => name),
      ['mark-handed']
    )
  })

  it('given another page claimed it first, sends nothing', async () => {
    await handOnRuns(mainWith([RUN], { refuse: true }), { runs: [RUN] }, [due()])
    assert.deepEqual(sent, [])
  })

  it('given the send failed, says so and sends it again next check without a second claim', async () => {
    const invoke = mainWith([RUN])
    window.talyxModuleHost.chat.send = async () => {
      throw new Error('engine down')
    }
    const failed = await handOnRuns(invoke, { runs: [RUN] }, [due()])
    assert.deepEqual(failed.sendFailures, [{ run: 'task#1@0', message: 'engine down' }])
    assert.deepEqual(failed.handed, [])
    window.talyxModuleHost.chat.send = async (bot, text) => void sent.push([bot, text])
    const retried = await handOnRuns(invoke, { runs: [RUN] }, [])
    assert.deepEqual(sent, [['wf-b', 'B’s brief']])
    // The page clears the failure it showed for this run.
    assert.deepEqual(retried.handed, ['task#1@0'])
    assert.equal(calls.filter(([name]) => name === 'mark-handed').length, 1)
  })

  it('given the run was stopped after a failed send, never sends it again', async () => {
    const invoke = mainWith([RUN])
    window.talyxModuleHost.chat.send = async () => {
      throw new Error('engine down')
    }
    await handOnRuns(invoke, { runs: [RUN] }, [due()])
    window.talyxModuleHost.chat.send = async (bot, text) => void sent.push([bot, text])
    const stopping = async (name) =>
      name === 'mark-stopping'
        ? { runs: [{ ...RUN, handedOn: 1, stopRequestedAt: 'now' }] }
        : { runs: [] }
    await stopRun(stopping, RUN)
    await handOnRuns(invoke, { runs: [RUN] }, [])
    assert.ok(sent.every(([, text]) => /^Stop working/.test(text)))
  })

  it('given a stop while the claim is on its way, sends B no steps', async () => {
    let claimed
    const claiming = async (name, input) => {
      calls.push([name, input])
      if (name === 'mark-handed') await new Promise((resolve) => (claimed = resolve))
      if (name === 'mark-stopping')
        return { runs: [{ ...RUN, handedOn: 1, stopRequestedAt: 'now' }] }
      return { runs: [{ ...RUN, handedOn: 1 }] }
    }
    const handing = handOnRuns(claiming, { runs: [RUN] }, [due()])
    const stopping = stopRun(claiming, RUN)
    await new Promise((resolve) => setTimeout(resolve))
    claimed()
    await Promise.all([handing, stopping])
    assert.ok(!sent.some(([, text]) => text === 'B’s brief'))
    assert.deepEqual(
      sent.map(([to]) => to),
      ['wf-a', 'wf-b', 'default']
    )
  })

  it('given B was handed its steps after the page last read the board, Stop still tells B', async () => {
    const stopping = async (name) =>
      name === 'mark-stopping'
        ? { runs: [{ ...RUN, handedOn: 1, stopRequestedAt: 'now' }] }
        : { runs: [] }
    await stopRun(stopping, RUN)
    assert.deepEqual(
      sent.map(([to]) => to),
      ['wf-a', 'wf-b', 'default']
    )
  })
})

describe("a run's status from its T3 Code thread and its PR", () => {
  const BOTS = [
    { id: 'default', name: 'Talyx', manager: true },
    { id: 't3-agent', name: 'T3 Tots', manager: false },
    { id: 'reviewer', name: 'Reviewer', manager: false }
  ]
  // Each test its own issue: the page keeps each bot's lines it saw for a run across checks.
  let number = 100
  let RUN
  const line = (rest) => `[run acme/api#${number}@0] ${rest}`
  let replies, threads, threadPulls, pulls, asked
  beforeEach(() => {
    replies = { default: [], 't3-agent': [] }
    threads = []
    threadPulls = []
    pulls = {}
    asked = []
    number += 1
    RUN = {
      ...start(empty(), number).runs[0],
      sentAt: new Date(0).toISOString(),
      workflow: {
        ...SHIP,
        blocks: SHIP.blocks.map((b) => (b.botId ? { ...b, botId: 'T3 Tots' } : b))
      }
    }
    globalThis.window = {
      talyxModuleHost: {
        chat: { bots: () => BOTS, replies: async (bot) => replies[bot] ?? [], send: async () => {} }
      }
    }
  })
  afterEach(() => delete globalThis.window)
  // Main as the watcher asks it: the thread's lines, the PR, and no status check yet.
  const invoke = async (name, input) => {
    asked.push(name)
    if (name === 'thread')
      return { lines: threads, link: 'https://app.t3.codes/threads/x', pulls: threadPulls }
    if (name === 'pull') {
      if (!pulls[input.number]) throw new Error('GitHub answered: no such PR')
      return pulls[input.number]
    }
    return { answer: null }
  }
  const statusOf = async () => (await checkStatuses([RUN], invoke)).statuses[RUN.issue]

  it('given the thread is further on than the bot’s chat, shows the thread’s step', async () => {
    replies['t3-agent'] = [line('step=build round=1')]
    threads = [line('step=build round=1'), line('step=check round=1 pr=76 verdict=YES/YES')]
    const status = await statusOf()
    assert.deepEqual([status.step, status.pr], ['check', 76])
    // An answer still goes to the bot, not to the thread.
    assert.equal(status.by, 't3-agent')
  })

  it('carries the thread’s link, so the panel can open it in T3 Code', async () => {
    threads = [line('step=build round=1')]
    assert.equal((await statusOf()).thread, 'https://app.t3.codes/threads/x')
  })

  it('lists the thread’s lines in the activity as the T3 Code thread', async () => {
    threads = [line('step=build round=1')]
    const status = await statusOf()
    assert.ok(status.activity.some((entry) => entry.bot === 'T3 Code thread'))
  })

  it('given the thread’s newest line names a step the workflow does not have, is unclear', async () => {
    // The thread is the direct source; an older chat step would show stale progress as current.
    replies['t3-agent'] = [line('step=build round=1')]
    threads = [line('step=ready-to-merge round=1 pr=76')]
    assert.equal((await statusOf()).state, 'unclear')
  })

  it('given a question in the bot’s chat, an unclear thread line does not hide it', async () => {
    replies['t3-agent'] = [line('step=needs-you round=1 reason="which repo?"')]
    threads = [line('step=ready-to-merge round=1')]
    assert.equal((await statusOf()).step, 'needs-you')
  })

  it('given the status check cannot be read, still follows the thread and GitHub', async () => {
    replies['t3-agent'] = [line('step=build round=1')]
    threads = [line('step=check round=1 pr=76')]
    const failingCheck = async (name, input) => {
      if (name === 'routine-answer') throw new Error('engine timed out')
      return invoke(name, input)
    }
    const previous = {
      [RUN.issue]: { state: 'known', step: 'build', run: RUN.issue, startedAt: RUN.startedAt }
    }
    const read = await checkStatuses([RUN], failingCheck, previous)
    assert.equal(read.statuses[RUN.issue].step, 'check')
  })

  it('given the status check cannot be read, still ends a run whose PR GitHub shows merged', async () => {
    threads = [line('step=ready round=1 pr=76')]
    pulls[76] = { state: 'MERGED', closes: [`acme/api#${number}`] }
    const failingCheck = async (name, input) => {
      if (name === 'routine-answer') throw new Error('engine timed out')
      return invoke(name, input)
    }
    const previous = {
      [RUN.issue]: {
        state: 'known',
        step: 'ready',
        pr: 76,
        run: RUN.issue,
        startedAt: RUN.startedAt
      }
    }
    const read = await checkStatuses([RUN], failingCheck, previous)
    assert.equal(read.statuses[RUN.issue].step, 'merged')
  })

  // T3 Tots builds in its thread, then the Reviewer reviews and ends the run.
  const handedRun = (handedOn) => ({
    ...RUN,
    handedOn,
    workflow: {
      ...SHIP,
      blocks: [
        block('issue', 'start-github'),
        block('build', 'thread', { botId: 'T3 Tots' }),
        block('review', 'command', { botId: 'Reviewer' }),
        block('approve', 'approval'),
        block('merge', 'merge')
      ],
      edges: [
        next('issue', 'build'),
        next('build', 'review'),
        next('review', 'approve'),
        next('approve', 'merge')
      ]
    }
  })

  it('hands the run on from a passed step the thread reported', async () => {
    threads = [line('step=build round=1 pr=76 result="PR #76 opened"')]
    const { handOffs } = await checkStatuses([handedRun(0)], invoke)
    assert.equal(handOffs[0]?.bot.id, 'reviewer')
    assert.match(handOffs[0].text, /^Before you: PR #76 opened; PR #76$/m)
  })

  it('keeps the thread’s lines with the bot that started it once the run moves on', async () => {
    // The thread ran T3 Tots's steps; its early ready line must not end the Reviewer's stretch.
    threads = [line('step=build round=1 result="x"'), line('step=ready round=1 pr=76')]
    replies.reviewer = [line('step=review round=1')]
    const { statuses } = await checkStatuses([handedRun(1)], invoke)
    assert.equal(statuses[RUN.issue].step, 'review')
  })

  it('never carries a verdict to a newer round or another head', async () => {
    replies['t3-agent'] = [line('step=check round=1 pr=76 head=abc1234 verdict=YES/YES')]
    threads = [line('step=ready round=2 pr=76 head=def5678')]
    const status = await statusOf()
    assert.deepEqual([status.round, status.head, status.verdict], [2, 'def5678', undefined])
  })

  it('carries the later of two verdicts a bot gave in the same round', async () => {
    replies['t3-agent'] = [
      line('step=check round=1 head=abc1234 verdict=YES/YES'),
      line('step=check round=1 head=abc1234 verdict=NO/YES')
    ]
    threads = [line('step=ready round=1 pr=76 head=abc1234')]
    assert.deepEqual((await statusOf()).verdict, { okToMerge: false, coversIssue: true })
  })

  it('never carries a verdict that names no commit to a line that names one', async () => {
    replies['t3-agent'] = [line('step=check round=1 verdict=YES/YES')]
    threads = [line('step=ready round=1 pr=76 head=def5678')]
    assert.equal((await statusOf()).verdict, undefined)
  })

  it('carries the verdict of the newest round, not the last line listed', async () => {
    replies['t3-agent'] = [line('step=check round=2 head=bbb1234 verdict=YES/YES')]
    threads = [line('step=check round=1 head=aaa1234 verdict=NO/YES'), line('step=ready round=2')]
    const status = await statusOf()
    assert.deepEqual(
      [status.head, status.verdict],
      ['bbb1234', { okToMerge: true, coversIssue: true }]
    )
  })

  it('once the thread’s bot has handed the run on, a broken thread line leaves the run clear', async () => {
    threads = [line('step=build round=1 result="x"'), line('all done, over to review')]
    replies.reviewer = [line('step=review round=1')]
    const { statuses } = await checkStatuses([handedRun(1)], invoke)
    assert.equal(statuses[RUN.issue].step, 'review')
  })

  it('keeps the last verdict, head and PR when the newest line leaves them out', async () => {
    replies['t3-agent'] = [line('step=check round=1 pr=76 head=abc1234 verdict=YES/YES')]
    threads = [line('step=ready round=1')]
    threadPulls = [76]
    const status = await statusOf()
    assert.deepEqual(
      [status.step, status.pr, status.head, status.verdict],
      ['ready', 76, 'abc1234', { okToMerge: true, coversIssue: true }]
    )
  })

  it('given a needs-you in the bot’s chat, a thread further on does not hide it', async () => {
    replies['t3-agent'] = [line('step=needs-you round=1 reason="which repo?"')]
    threads = [line('step=check round=1 pr=76')]
    assert.equal((await statusOf()).step, 'needs-you')
  })

  it('given the PR is merged on GitHub and closes the issue, the run is merged, also from Ready', async () => {
    threads = [line('step=ready round=1 pr=76 verdict=YES/YES')]
    pulls[76] = { state: 'MERGED', closes: [`acme/api#${number}`] }
    const { statuses } = await checkStatuses([RUN], invoke)
    assert.equal(statuses[RUN.issue].step, 'merged')
    assert.deepEqual(
      finishedRuns(statuses, [RUN]).map((s) => s.step),
      ['merged']
    )
  })

  it('given the thread opened a PR that GitHub shows merged, the run is merged with no line naming it', async () => {
    replies['t3-agent'] = [line('step=build round=1')]
    threadPulls = [79]
    pulls[79] = { state: 'MERGED', closes: [`acme/api#${number}`] }
    assert.equal((await statusOf()).step, 'merged')
  })

  const notMerged = [
    ['still open', () => ({ state: 'OPEN', closes: [`acme/api#${number}`] })],
    ['merged without closing the issue', () => ({ state: 'MERGED', closes: ['acme/api#9'] })]
  ]
  for (const [why, pull] of notMerged)
    it(`given the PR is ${why}, keeps the run where it is`, async () => {
      threads = [line('step=ready round=1 pr=76')]
      pulls[76] = pull()
      assert.equal((await statusOf()).step, 'ready')
    })

  it('given GitHub cannot be read, keeps the run where it is', async () => {
    threads = [line('step=ready round=1 pr=76')]
    assert.equal((await statusOf()).step, 'ready')
  })

  it('asks GitHub about a run’s PR at most every 30 seconds, however often it checks', async () => {
    threads = [line('step=ready round=1 pr=76')]
    pulls[76] = { state: 'OPEN', closes: [] }
    await statusOf()
    await statusOf()
    assert.equal(asked.filter((name) => name === 'pull').length, 1)
  })

  it('given no PR yet, asks GitHub nothing', async () => {
    threads = [line('step=build round=1')]
    await statusOf()
    assert.ok(!asked.includes('pull'))
  })

  it('given the thread cannot be read, reads the chats as before', async () => {
    replies['t3-agent'] = [line('step=build round=1')]
    const failing = async (name) => {
      if (name === 'thread') throw new Error('t3 is not running')
      return { answer: null }
    }
    const { statuses } = await checkStatuses([RUN], failing)
    assert.equal(statuses[RUN.issue].step, 'build')
  })
})

describe("a run's status once Talyx hands steps on", () => {
  const steps = [
    block('task', 'start-task'),
    block('bot-1', 'thread'),
    block('approval-1', 'approval'),
    block('bot-2', 'thread'),
    block('notify-1', 'notify')
  ]
  const run = {
    issue: 'task#1',
    source: 'task',
    startedAt: new Date(0).toISOString(),
    workflow: {
      ...SHIP,
      blocks: steps,
      edges: steps.slice(1).map((step, index) => next(steps[index].id, step.id))
    }
  }
  const line = (rest) => `[run task#1@0] ${rest}`

  it('given the first bot was answered and the next bot posts, reads the next bot', () => {
    const status = runStatus(
      run,
      {
        default: [line('step=task round=1')],
        'wf-a': [line('step=needs-you round=1 reason="approve?"'), line('step=approval-1 round=1')],
        'wf-b': [line('step=bot-2 round=1')]
      },
      'default'
    )
    assert.equal(status.step, 'bot-2')
    assert.equal(status.by, 'wf-b')
  })

  it('given the last bot ends the run, the run is done', () => {
    const status = runStatus(
      run,
      {
        'wf-a': [line('step=approval-1 round=1')],
        'wf-b': [line('step=done round=1 result="ok"')]
      },
      'default'
    )
    assert.equal(status.step, 'done')
  })
})

describe('the page talking to Talyx', () => {
  let sent, replies, calls

  beforeEach(() => {
    sent = []
    replies = { default: [], 't3-tots': [] }
    calls = []
    globalThis.window = {
      talyxModuleHost: {
        chat: {
          bots: () => [
            { id: 'default', name: 'Talyx', manager: true },
            { id: 't3-tots', name: 'T3 Tots', manager: false },
            { id: 'other', name: 'Other', manager: false }
          ],
          send: async (bot, text) => void sent.push([bot, text]),
          replies: async (bot) => replies[bot] ?? []
        }
      }
    }
  })
  afterEach(() => delete globalThis.window)

  const invoke = (board) => async (action, input) => {
    calls.push([action, input])
    return board(action, input)
  }

  it('sends the brief to the bot of the first steps, then records it', async () => {
    const board = start(empty(), 7)
    const run = { ...board.runs[0], brief: 'Start a Workflows task for acme/api#7' }
    await sendBrief(
      invoke(() => board),
      run
    )
    assert.deepEqual(
      sent.map(([to]) => to),
      ['t3-tots']
    )
    assert.ok(sent[0][1].startsWith('Start a Workflows task for acme/api#7\n'))
    assert.match(sent[0][1], /^Your steps: issue, build, check, approve, merge\.$/m)
    assert.deepEqual(calls, [
      ['mark-sending', { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }],
      ['mark-sent', { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }]
    ])
  })

  it('given a Talyx that cannot send for modules, says so', async () => {
    delete globalThis.window.talyxModuleHost.chat
    await assert.rejects(
      sendBrief(
        invoke(() => null),
        { issue: 'x', brief: 'b' }
      ),
      /cannot send messages for modules/
    )
  })

  it("reads each sent run's status from Talyx and the bots its steps name, not from other bots", async () => {
    const asked = []
    window.talyxModuleHost.chat.replies = async (bot) => (
      asked.push(bot),
      bot === 't3-tots' ? ['[run acme/api#7@0] step=build'] : []
    )
    const run = {
      ...markSent(
        start(empty(), 7),
        { issue: 'acme/api#7', startedAt: new Date(0).toISOString() },
        0
      ).runs[0]
    }
    const statuses = await readStatuses([run])
    assert.equal(statuses['acme/api#7'].step, 'build')
    assert.deepEqual(asked.sort(), ['default', 't3-tots'])
  })

  it('reads each bot once, however many runs it carries', async () => {
    const asked = []
    window.talyxModuleHost.chat.replies = async (bot) => (asked.push(bot), [])
    const SHIP2 = { ...SHIP, id: 'ship2' }
    let store = { ...empty(), workflows: [SHIP, SHIP2] }
    store = startRun(store, { issue: issue(7), workflowId: 'ship', folder: '/a', now: 0 }).store
    store = startRun(store, { issue: issue(8), workflowId: 'ship2', folder: '/a', now: 0 }).store
    store = markSent(
      markSent(store, { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }, 0),
      { issue: 'acme/api#8', startedAt: new Date(0).toISOString() },
      0
    )
    await readStatuses(store.runs)
    assert.deepEqual(asked.sort(), ['default', 't3-tots'])
  })

  it('given one bot cannot be read, still updates the runs that do not need it and keeps the last status of the one that does', async () => {
    const SOLO = {
      ...SHIP,
      id: 'solo',
      blocks: SHIP.blocks.map((block) => ({ ...block, botId: null }))
    }
    let store = { ...empty(), workflows: [SHIP, SOLO] }
    store = startRun(store, { issue: issue(7), workflowId: 'ship', folder: '/a', now: 0 }).store
    store = startRun(store, { issue: issue(8), workflowId: 'solo', folder: '/a', now: 0 }).store
    store = markSent(
      markSent(store, { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }, 0),
      { issue: 'acme/api#8', startedAt: new Date(0).toISOString() },
      0
    )
    window.talyxModuleHost.chat.replies = async (bot) => {
      if (bot === 't3-tots') throw new Error('engine busy')
      return ['[run acme/api#8@0] step=build']
    }
    const before = {
      'acme/api#7': {
        state: 'known',
        step: 'build',
        run: 'acme/api#7',
        startedAt: new Date(0).toISOString()
      }
    }
    const { statuses, failed } = await checkStatuses(store.runs, null, before)
    assert.equal(failed, true)
    assert.equal(statuses['acme/api#7'], before['acme/api#7'])
    assert.equal(statuses['acme/api#8'].step, 'build')
  })

  it('given a read fails, keeps no status an earlier run of the issue left, so nothing finishes on it', async () => {
    const started = startRun(empty(), { issue: issue(7), workflowId: 'ship', folder: '/a', now: 5 })
    const store = markSent(started.store, started.run, 5)
    window.talyxModuleHost.chat.replies = async () => {
      throw new Error('engine busy')
    }
    const earlier = { state: 'known', step: 'merged', run: 'acme/api#7', pr: 66 }
    const before = { 'acme/api#7': { ...earlier, startedAt: new Date(0).toISOString() } }
    const { statuses } = await checkStatuses(store.runs, null, before)
    assert.equal(statuses['acme/api#7'], undefined)
    assert.deepEqual(finishedRuns(statuses, store.runs), [])
  })

  it('given every bot reads, says nothing failed', async () => {
    window.talyxModuleHost.chat.replies = async () => []
    const store = markSent(
      start(empty(), 7),
      { issue: 'acme/api#7', startedAt: new Date(0).toISOString() },
      0
    )
    assert.equal((await checkStatuses(store.runs)).failed, false)
  })

  it('does not read a run whose brief was never sent', async () => {
    assert.deepEqual(await readStatuses(start(empty(), 7).runs), {})
  })

  it('removing a task sends no brief, not even one still unsent', async () => {
    const before = start(start(start(empty(), 11), 12), 13)
    const after = removeRun(before, { issue: 'acme/api#11', startedAt: new Date(0).toISOString() })
    const result = await removeTask(
      invoke(() => after),
      before.runs[0]
    )
    assert.deepEqual(sent, [])
    assert.equal(result, after)
  })

  it('given a brief fails to send, says which and why, and leaves it unsent', async () => {
    const board = briefed(start(empty(), 21))
    window.talyxModuleHost.chat.send = async () => {
      throw new Error('engine down')
    }
    const result = await sendUnsent(
      invoke(() => board),
      board
    )
    assert.deepEqual(result, {
      board,
      sendFailures: [{ run: 'acme/api#21@0', message: 'engine down' }]
    })
    assert.ok(!calls.some(([action]) => action === 'mark-sent'))
  })

  it('given the board changed during the sends and one failed, answers with the newest board', async () => {
    const board = briefed(start(start(empty(), 23), 24))
    const newest = { ...board, note: 'changed meanwhile' }
    window.talyxModuleHost.chat.send = async (bot, text) => {
      if (text.startsWith('brief acme/api#24')) throw new Error('engine down')
      sent.push([bot, text])
    }
    const result = await sendUnsent(
      invoke((action) => (action === 'workflows' ? newest : board)),
      board
    )
    assert.equal(result.board, newest)
    assert.deepEqual(result.sendFailures, [{ run: 'acme/api#24@0', message: 'engine down' }])
  })

  it('given the board cannot be read after the sends, keeps the failures and the board it was given', async () => {
    const board = briefed(start(empty(), 27))
    let reads = 0
    window.talyxModuleHost.chat.send = async () => {
      throw new Error('engine down')
    }
    const result = await sendUnsent(
      invoke((action) => {
        if (action === 'workflows' && ++reads > 1) throw new Error('store busy')
        return board
      }),
      board
    )
    assert.deepEqual(result, {
      board,
      sendFailures: [{ run: 'acme/api#27@0', message: 'engine down' }]
    })
  })

  it('given a task is stopped while an earlier brief in the batch is on its way, sends it none', async () => {
    let board = briefed(start(start(empty(), 25), 26))
    let deliver
    window.talyxModuleHost.chat.send = (bot, text) =>
      text.startsWith('brief acme/api#25')
        ? new Promise((resolve) => (deliver = () => resolve(sent.push(['brief A', bot]))))
        : Promise.resolve(sent.push([text.startsWith('brief') ? 'brief B' : 'stop', bot]))
    // The main side as it stores the board: removing a run takes it off.
    const mainSide = invoke((action, input) => {
      if (action === 'remove-run')
        board = { ...board, runs: board.runs.filter((run) => run.issue !== input.issue) }
      return board
    })
    const batch = sendUnsent(mainSide, board)
    await new Promise((resolve) => setTimeout(resolve))
    await stopRun(mainSide, board.runs[1])
    deliver()
    await batch
    assert.deepEqual(
      sent.map(([what]) => what),
      ['brief A']
    )
  })

  it('given two sends overlap on one board, sends each brief once', async () => {
    const board = briefed(start(start(empty(), 31), 32))
    const mark = invoke(() => board)
    await Promise.all([sendUnsent(mark, board), sendUnsent(mark, board)])
    assert.deepEqual(firstLines(sent), [
      ['t3-tots', 'brief acme/api#31'],
      ['t3-tots', 'brief acme/api#32']
    ])
  })

  it('given the brief already reached Talyx, a later send only records it', async () => {
    const board = briefed(start(empty(), 41))
    window.talyxModuleHost.chat.send = async (bot, text) => {
      sent.push([bot, text])
    }
    let marks = 0
    const failOnce = invoke((action) => {
      if (action === 'mark-sending') return board
      marks += 1
      if (marks === 1) throw new Error('file busy')
      return board
    })
    await assert.rejects(sendBrief(failOnce, board.runs[0]), /file busy/)
    await sendBrief(failOnce, board.runs[0])
    assert.equal(sent.length, 1)
    assert.equal(marks, 2)
  })

  for (const [why, end, expected] of [
    ['stopped', stopRun, ['brief', 'stop t3-tots', 'stop default']],
    ['removed', removeTask, ['brief']]
  ])
    it(`given a task is ${why} while its brief is on its way, waits for it first`, async () => {
      const board = briefed(start(empty(), why === 'stopped' ? 51 : 52))
      let deliver
      window.talyxModuleHost.chat.send = (bot, text) =>
        text.startsWith('brief')
          ? new Promise((resolve) => (deliver = () => resolve(sent.push(['brief', bot]))))
          : Promise.resolve(sent.push([`stop ${bot}`, text]))
      const board2 = invoke(() => board)
      const sending = sendBrief(board2, board.runs[0])
      // On its way: Talyx's chat has the brief and has not answered yet.
      while (!deliver) await Promise.resolve()
      const ending = end(board2, board.runs[0])
      await Promise.resolve()
      assert.ok(!calls.some(([action]) => action === 'remove-run'))
      deliver()
      await Promise.all([sending, ending])
      assert.deepEqual(
        sent.map(([what]) => what),
        expected
      )
      const actions = calls.map(([action]) => action)
      assert.ok(actions.indexOf('mark-sent') < actions.indexOf('remove-run'))
    })

  it('given the page’s list is older than your stop, the watcher still cannot remove the run', async () => {
    const asked = []
    const refuse = async (action, input) => {
      asked.push(action)
      throw new Error(`${input.issue} is being stopped`)
    }
    const finished = [{ state: 'known', step: 'stopped', run: 'acme/api#7' }]
    assert.deepEqual(await finishRuns(refuse, finished), {
      board: null,
      failed: true,
      reason: 'acme/api#7 is being stopped'
    })
    assert.deepEqual(asked, ['finish-run'])
    assert.deepEqual(sent, [])
  })

  it('hands main the finished run’s verdict, round, head and screenshots', async () => {
    const asked = []
    const keep = async (action, input) => (asked.push(input), null)
    const finished = [
      {
        state: 'known',
        step: 'merged',
        run: 'acme/api#7',
        startedAt: 'x',
        pr: 66,
        round: 1,
        head: 'abc1234',
        verdict: { okToMerge: true, coversIssue: true },
        activity: [{ bot: 'T3', line: 'l', status: { unclear: false, shots: ['/tmp/1.png'] } }]
      }
    ]
    await finishRuns(keep, finished)
    assert.deepEqual(
      [asked[0].verdict, asked[0].round, asked[0].head, asked[0].shots],
      [{ okToMerge: true, coversIssue: true }, 1, 'abc1234', ['/tmp/1.png']]
    )
  })

  it('knows a run is finished when its bots say merged or stopped', () => {
    const statuses = {
      a: { state: 'known', step: 'merged', run: 'a', startedAt: new Date(0).toISOString() },
      b: { state: 'known', step: 'ready', run: 'b' }
    }
    assert.deepEqual(
      finishedRuns(statuses, []).map((status) => status.run),
      ['a']
    )
  })

  it('given you asked to stop a run, leaves it on the list whatever its bots say', () => {
    const statuses = { a: { state: 'known', step: 'stopped', run: 'a' } }
    const runs = [{ issue: 'a', stopRequestedAt: '2026-11-10T00:00:00.000Z' }]
    assert.deepEqual(finishedRuns(statuses, runs), [])
  })
})

describe('tasks side by side in one workflow', () => {
  let sent

  beforeEach(() => {
    sent = []
    globalThis.window = {
      talyxModuleHost: {
        chat: {
          bots: () => [
            { id: 'default', name: 'Talyx', manager: true },
            { id: 't3-tots', name: 'T3 Tots', manager: false }
          ],
          send: async (bot, text) => void sent.push([bot, text])
        }
      }
    }
  })
  afterEach(() => delete globalThis.window)

  /** The main side as Talyx runs it, over a store in a temp folder, and a checkout of acme/api. */
  const mainSide = (store = empty(), pull = { state: 'MERGED' }) => {
    const dataDir = mkdtempSync(join(tmpdir(), 'wf-side-'))
    writeStore(dataDir, store)
    const folder = mkdtempSync(join(tmpdir(), 'wf-api-'))
    mkdirSync(join(folder, '.git'))
    writeFileSync(
      join(folder, '.git', 'config'),
      '[remote "origin"]\n\turl = https://github.com/acme/api.git\n'
    )
    const handlers = {}
    // GitHub as gh answers `pr view`: every PR as `pull` says. Unless it says otherwise, a PR
    // closes whichever acme/api issue is asked about (every issue number these tests use).
    const closesAny = Array.from({ length: 99 }, (_, index) => ({
      number: index + 1,
      repository: { name: 'api', owner: { login: 'acme' } }
    }))
    const gh = async (args) => {
      await pull.answered
      if (pull.offline) throw new Error('gh: could not reach github.com')
      return JSON.stringify({
        number: Number(args[2]),
        title: 'feat: x',
        body: '',
        url: `https://github.com/acme/api/pull/${args[2]}`,
        state: pull.state,
        headRefOid: 'abc',
        author: { login: 'petar' },
        isCrossRepository: false,
        statusCheckRollup: [],
        closingIssuesReferences: pull.closes ?? closesAny
      })
    }
    activate({ dataDir, handle: (name, fn) => (handlers[name] = fn), log: { info() {} } }, gh)
    const invoke = async (name, input) => handlers[name](input)
    return { dataDir, folder, invoke }
  }
  const startItem = (number, folder) => ({
    action: 'start',
    input: { issue: issue(number), workflowId: 'ship', folder },
    key: issue(number).url
  })

  it('starts two tasks in one workflow, both running and both briefed', async () => {
    const { dataDir, folder, invoke } = mainSide()
    const result = await startTasks(invoke, [startItem(7, folder), startItem(8, folder)])
    assert.deepEqual(result.failures, {})
    assert.deepEqual(
      readStore(dataDir).runs.map((run) => [run.issue, run.state, Boolean(run.sentAt)]),
      [
        ['acme/api#7', 'running', true],
        ['acme/api#8', 'running', true]
      ]
    )
    assert.deepEqual(
      sent.map(([to, text]) => [to, text.split('\n')[1]]),
      [
        ['t3-tots', 'Start a Workflows task for acme/api#7: "Issue 7"'],
        ['t3-tots', 'Start a Workflows task for acme/api#8: "Issue 8"']
      ]
    )
  })

  it('given one of several issues fails to start, starts and briefs the others', async () => {
    const { dataDir, folder, invoke } = mainSide()
    const result = await startTasks(invoke, [
      startItem(17, folder),
      startItem(18, '/no/such/folder'),
      startItem(19, folder)
    ])
    assert.deepEqual(result.started, [issue(17).url, issue(19).url])
    assert.match(result.failures[issue(18).url], /Choose the folder where acme\/api is cloned/)
    assert.deepEqual(
      readStore(dataDir).runs.map((run) => [run.issue, Boolean(run.sentAt)]),
      [
        ['acme/api#17', true],
        ['acme/api#19', true]
      ]
    )
    assert.equal(sent.length, 2)
  })

  it('answers with the board as it is after the briefs, not as it was at Start', async () => {
    const { folder, invoke } = mainSide()
    const later = { runs: [], note: 'the newest board' }
    const reading = async (name, input) => (name === 'workflows' ? later : invoke(name, input))
    const result = await startTasks(reading, [startItem(20, folder)])
    assert.equal(result.board, later)
  })

  it('given the board cannot be read after the briefs, still answers with the new task on it', async () => {
    const { folder, invoke } = mainSide()
    const unreadable = async (name, input) => {
      if (name === 'workflows') throw new Error('store busy')
      return invoke(name, input)
    }
    const result = await startTasks(unreadable, [startItem(21, folder)])
    assert.deepEqual(
      result.board.runs.map((run) => run.issue),
      ['acme/api#21']
    )
  })

  it('given only the last board read fails, answers with the brief recorded as sent', async () => {
    const { folder, invoke } = mainSide()
    let reads = 0
    const lastReadFails = async (name, input) => {
      if (name === 'workflows' && ++reads > 1) throw new Error('store busy')
      return invoke(name, input)
    }
    const result = await startTasks(lastReadFails, [startItem(22, folder)])
    assert.equal(sent.length, 1)
    assert.deepEqual(result.sendFailures, [])
    assert.ok(result.board.runs.find((run) => run.issue === 'acme/api#22').sentAt)
  })

  it('given you remove a task as its brief starts to send, sends it none, so no bot works unseen', async () => {
    const { dataDir, folder, invoke } = mainSide()
    const [run] = (await invoke('start', startItem(61, folder).input)).runs
    await Promise.all([stopRun(invoke, run), sendBrief(invoke, run)])
    assert.deepEqual(sent, [])
    assert.deepEqual(readStore(dataDir).runs, [])
  })

  it('given Talyx quits after the brief reached it but before that was recorded, Stop still tells the bots', async () => {
    window.talyxModuleHost.chat.bots = () => [
      { id: 'default', name: 'Talyx', manager: true },
      { id: 't3-tots', name: 'T3 Tots', manager: false }
    ]
    const { dataDir, folder, invoke } = mainSide()
    const [run] = (await invoke('start', startItem(63, folder).input)).runs
    const quitting = async (name, input) => {
      if (name === 'mark-sent') throw new Error('Talyx quit')
      return invoke(name, input)
    }
    await assert.rejects(sendBrief(quitting, run), /Talyx quit/)
    // Talyx opens again: a new page, which never saw the brief go.
    const reopened = await import('../workflows/live.js?reopened')
    const [after] = (await invoke('workflows')).runs
    await reopened.stopRun(invoke, after)
    assert.deepEqual(
      sent.map(([to, text]) => [to, text.split('\n')[0].split(' ').slice(0, 2).join(' ')]),
      [
        ['t3-tots', '[Workflows brief]'],
        ['t3-tots', 'Stop working'],
        ['default', 'Stop working']
      ]
    )
    assert.deepEqual(readStore(dataDir).runs, [])
  })

  it('given the engine is down, a run whose brief was being sent can still be removed anyway', async () => {
    window.talyxModuleHost.chat.bots = () => [
      { id: 'default', name: 'Talyx', manager: true },
      { id: 't3-tots', name: 'T3 Tots', manager: false }
    ]
    window.talyxModuleHost.chat.send = async () => {
      throw new Error('Talyx is not connected to its engine yet.')
    }
    const { dataDir, folder, invoke } = mainSide()
    const [run] = (await invoke('start', startItem(67, folder).input)).runs
    await assert.rejects(sendBrief(invoke, run), /not connected to its engine/)
    const [marked] = (await invoke('workflows')).runs
    await assert.rejects(endRun(invoke, marked, undefined), /not connected to its engine/)
    const [halfStopped] = (await invoke('workflows')).runs
    assert.equal(halfStopped.sentAt, null)
    assert.equal(runPhase(halfStopped), 'stopping')
    // What the page reads to offer Stop task and Remove anyway (useEndRun).
    assert.equal(endRunStops(halfStopped, undefined), true)
    assert.equal(endRunLabel(halfStopped, undefined), 'Stop task')
    await removeTask(invoke, halfStopped)
    assert.deepEqual(readStore(dataDir).runs, [])
  })

  it('given a run left the list, marks no brief on its way and writes nothing', async () => {
    const { dataDir, folder, invoke } = mainSide()
    const [run] = (await invoke('start', startItem(69, folder).input)).runs
    await invoke('remove-run', run)
    // writeStore replaces the file (a temp file renamed over it), so a write gives it a new inode.
    const file = () => statSync(join(dataDir, 'workflows.json')).ino
    const before = file()
    await invoke('mark-sending', run)
    assert.equal(file(), before)
  })

  it('given you stop a task before its brief starts to send, leaves no mark that it went', async () => {
    const { dataDir, folder, invoke } = mainSide()
    const [run] = (await invoke('start', startItem(71, folder).input)).runs
    const calls = []
    const watched = async (name, input) => (calls.push(name), invoke(name, input))
    await Promise.all([stopRun(watched, run), sendBrief(watched, run)])
    assert.ok(!calls.includes('mark-sending'))
    assert.deepEqual(readStore(dataDir).runs, [])
  })

  it('given the same issue twice, starts it once: an issue has one task at a time', async () => {
    const { folder, invoke } = mainSide()
    const twice = [startItem(27, folder), { ...startItem(27, folder), key: 'again' }]
    const result = await startTasks(invoke, twice)
    assert.match(result.failures.again, /already has a task running/)
  })

  it('finishes every finished task in one check, and the others carry on', async () => {
    const { dataDir, folder, invoke } = mainSide()
    await startTasks(invoke, [startItem(37, folder), startItem(38, folder), startItem(39, folder)])
    const runs = readStore(dataDir).runs
    const finished = finishedRuns(
      readFor(runs, {
        'acme/api#37': { state: 'known', step: 'merged', run: 'acme/api#37', pr: 66 },
        'acme/api#38': { state: 'known', step: 'build', run: 'acme/api#38' },
        'acme/api#39': { state: 'known', step: 'stopped', run: 'acme/api#39' }
      }),
      runs
    )
    const { board, failed } = await finishRuns(invoke, finished)
    assert.equal(failed, false)
    assert.deepEqual(
      board.runs.map((run) => run.issue),
      ['acme/api#38']
    )
    // A merged issue stays on the Done list with its PR; a stopped one does not.
    assert.deepEqual(
      board.finished.map((entry) => [entry.issue, entry.result, entry.pr, entry.url]),
      [['acme/api#37', null, 66, issue(37).url]]
    )
  })

  const restart = async (invoke, folder, number) => {
    // A new start time, so the new run has its own tag.
    await new Promise((resolve) => setTimeout(resolve, 2))
    return invoke('start', startItem(number, folder).input)
  }

  it('given the issue is started again while its finish waits on GitHub, the new run carries on', async () => {
    let answer
    const answered = new Promise((resolve) => (answer = resolve))
    const { dataDir, folder, invoke } = mainSide(empty(), { state: 'MERGED', answered })
    await startTasks(invoke, [startItem(57, folder)])
    const runs = readStore(dataDir).runs
    const merged = { 'acme/api#57': { state: 'known', step: 'merged', run: 'acme/api#57', pr: 66 } }
    const finishing = finishRuns(invoke, finishedRuns(readFor(runs, merged), runs))
    await invoke('remove-run', runs[0])
    await restart(invoke, folder, 57)
    const [again] = readStore(dataDir).runs
    answer()
    assert.match((await finishing).reason, /started again/)
    assert.deepEqual(readStore(dataDir).runs, [again])
    assert.deepEqual(readStore(dataDir).finished, [])
  })

  it('given a call about an earlier run of the issue arrives late, leaves the new run as it is', async () => {
    const { dataDir, folder, invoke } = mainSide()
    const [first] = (await invoke('start', startItem(65, folder).input)).runs
    await invoke('remove-run', first)
    await restart(invoke, folder, 65)
    for (const late of ['mark-sent', 'mark-stopping', 'remove-run'])
      await assert.rejects(invoke(late, first), /started again/)
    const [second] = readStore(dataDir).runs
    assert.notEqual(second.startedAt, first.startedAt)
    assert.equal(second.sentAt, null)
    assert.equal(second.stopRequestedAt, undefined)
  })

  const anotherIssue = [{ number: 48, repository: { name: 'api', owner: { login: 'acme' } } }]
  for (const [why, status, pull, reason] of [
    [
      'GitHub shows its PR still open',
      { step: 'merged', pr: 66 },
      { state: 'OPEN' },
      /PR #66 is not merged on GitHub/
    ],
    ['the bots name no PR', { step: 'merged' }, { state: 'MERGED' }, /no PR to check/],
    [
      'the merged PR they name closes another issue',
      { step: 'merged', pr: 66 },
      { state: 'MERGED', closes: anotherIssue },
      /PR #66 does not close acme\/api#47/
    ],
    [
      'the merged PR they name closes no issue',
      { step: 'merged', pr: 66 },
      { state: 'MERGED', closes: [] },
      /PR #66 does not close acme\/api#47/
    ],
    ['GitHub cannot be read', { step: 'merged', pr: 66 }, { offline: true }, /github\.com/]
  ])
    it(`given a task reported merged but ${why}, keeps it running and says why`, async () => {
      const { dataDir, folder, invoke } = mainSide(empty(), pull)
      await startTasks(invoke, [startItem(47, folder)])
      const reported = { 'acme/api#47': { state: 'known', run: 'acme/api#47', ...status } }
      const { failed, reason: told } = await finishRuns(
        invoke,
        finishedRuns(readFor(readStore(dataDir).runs, reported), readStore(dataDir).runs)
      )
      assert.equal(failed, true)
      assert.match(told, reason)
      assert.deepEqual(
        readStore(dataDir).runs.map((run) => run.issue),
        ['acme/api#47']
      )
      assert.deepEqual(readStore(dataDir).finished ?? [], [])
    })

  it('keeps each task’s letter while others finish, and gives a freed one to the next', async () => {
    const { dataDir, folder, invoke } = mainSide()
    await startTasks(invoke, [startItem(47, folder), startItem(48, folder), startItem(49, folder)])
    const letters = () => readStore(dataDir).runs.map((run) => [run.issue, run.letter])
    assert.deepEqual(letters(), [
      ['acme/api#47', 'A'],
      ['acme/api#48', 'B'],
      ['acme/api#49', 'C']
    ])
    const merged = { state: 'known', step: 'merged', run: 'acme/api#47', pr: 66 }
    await finishRuns(invoke, [{ ...merged, startedAt: readStore(dataDir).runs[0].startedAt }])
    assert.deepEqual(letters(), [
      ['acme/api#48', 'B'],
      ['acme/api#49', 'C']
    ])
    await startTasks(invoke, [startItem(50, folder)])
    assert.deepEqual(letters().at(-1), ['acme/api#50', 'A'])
  })

  it('given an old store with runs from before letters, gives each the lowest free one', () => {
    const old = start(start(start(empty(), 7), 8), 9)
    const unlettered = {
      ...old,
      runs: old.runs.map(({ letter, ...run }) =>
        run.issue === 'acme/api#8' ? { ...run, letter: 'A' } : run
      )
    }
    const { dataDir } = mainSide(unlettered)
    assert.deepEqual(
      readStore(dataDir).runs.map((run) => run.letter),
      ['B', 'A', 'C']
    )
  })

  it('given an old store with a queued run, reads it as running, then sends its brief', async () => {
    const old = start(empty(), 61)
    const queued = {
      ...old,
      runs: [{ ...old.runs[0], issue: 'acme/api#62', state: 'queued' }, old.runs[0]]
    }
    queued.runs[1] = { ...queued.runs[1], sentAt: new Date(0).toISOString() }
    const { dataDir, invoke } = mainSide(queued)
    assert.deepEqual(
      readStore(dataDir).runs.map((run) => [run.issue, run.state, run.sentAt]),
      [
        ['acme/api#62', 'running', null],
        ['acme/api#61', 'running', new Date(0).toISOString()]
      ]
    )
    // As the page does once when it opens.
    await sendUnsent(invoke, await invoke('workflows'))
    assert.equal(sent.length, 1)
    assert.ok(readStore(dataDir).runs[0].sentAt)
  })
})

describe('opening a screenshot a bot named', () => {
  const handlers = {}
  const folder = mkdtempSync(join(tmpdir(), 'wf-shot-'))
  activate({ dataDir: folder, handle: (name, fn) => (handlers[name] = fn), log: { info() {} } })
  const script = join(folder, 'payload.command')
  writeFileSync(script, '#!/bin/sh\necho hi\n')
  symlinkSync(script, join(folder, 'linked.png'))
  writeFileSync(join(folder, 'fake.png'), '#!/bin/sh\necho hi\n')

  for (const path of ['/bin/sh', '/tmp/no-such-shot-7f3a.png', '../a.png', null])
    it(`refuses ${JSON.stringify(path)}, which is not an image on this computer`, () => {
      assert.throws(() => handlers['open-shot']({ path }), /not on this computer/)
    })

  it('refuses a .png link to a script, by the real file’s name', () => {
    assert.throws(() => handlers['open-shot']({ path: join(folder, 'linked.png') }), /not on this/)
  })

  it('refuses a .png whose bytes are not an image', () => {
    assert.throws(
      () => handlers['open-shot']({ path: join(folder, 'fake.png') }),
      /not a screenshot/
    )
  })

  it('gives the page a real screenshot as an image it can show, and nothing else', () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
    writeFileSync(join(folder, 'real.png'), png)
    assert.equal(
      handlers['shot-image']({ path: join(folder, 'real.png') }),
      `data:image/png;base64,${png.toString('base64')}`
    )
    assert.throws(
      () => handlers['shot-image']({ path: join(folder, 'fake.png') }),
      /not a screenshot/
    )
    assert.throws(() => handlers['shot-image']({ path: '/bin/sh' }), /not on this computer/)
    // The bytes say what it is, whatever its name says.
    writeFileSync(join(folder, 'named.jpg'), png)
    assert.match(handlers['shot-image']({ path: join(folder, 'named.jpg') }), /^data:image\/png;/)
  })
})

describe('telling an image by its first bytes', () => {
  const bytes = (...values) =>
    Buffer.from(values.flatMap((v) => (typeof v === 'string' ? [...Buffer.from(v)] : [v])))
  for (const [kind, header, image] of [
    ['PNG', bytes(0x89, 'PNG', 0x0d, 0x0a), true],
    ['JPEG', bytes(0xff, 0xd8, 0xff, 0xe0), true],
    ['GIF', bytes('GIF89a'), true],
    ['WebP', bytes('RIFF', 0, 0, 0, 0, 'WEBP'), true],
    ['a shell script', bytes('#!/bin/sh'), false],
    ['an empty file', bytes(), false],
    ['a Mach-O binary', bytes(0xcf, 0xfa, 0xed, 0xfe), false]
  ])
    it(`given ${kind}, ${image ? 'is' : 'is not'} an image`, () => {
      assert.equal(isImageHeader(header), image)
    })
})
