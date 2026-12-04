import { afterEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { activate } from '../workflows/main.js'
import { ROUTINE_NAME, latestRoutineAnswer, syncStatusRoutine } from '../workflows/routine.js'
import { checkStatuses, readStatuses, statusRoutines, syncRoutines } from '../workflows/live.js'
import { markSent, markStopping, startRun } from '../workflows/runs.js'
import { writeStore } from '../workflows/store.js'

const block = (id, kind, botId = null) => ({
  id,
  kind,
  title: id,
  botId,
  instruction: '',
  maxRounds: null,
  passWhen: [],
  position: { x: 0, y: 0 }
})
const workflow = (id, botId) => ({
  id,
  name: 'Ship a feature',
  icon: 'flow',
  version: 1,
  merge: 'you-decide',
  blocks: [block('issue', 'start-github'), block('build', 'thread', botId)],
  edges: [{ from: 'issue', to: 'build', when: 'next' }]
})
const issue = (number) => ({
  repo: 'acme/api',
  number,
  title: `Issue ${number}`,
  url: `https://github.com/acme/api/issues/${number}`
})
/** A run Talyx got the brief for, carried by `botId` (null: a workflow naming no other bot). */
const sentRun = (number, botId = 'T3 Tots') => {
  const { store } = startRun(
    { workflows: [workflow(`ship-${number}`, botId)], repos: [], runs: [] },
    { issue: issue(number), workflowId: `ship-${number}`, folder: '/code/api', now: number }
  )
  return markSent(store, store.runs[0], number).runs[0]
}
const BOTS = [
  { id: 'default', name: 'Talyx', manager: true },
  { id: 't3-agent', name: 'T3 Tots', manager: false },
  { id: 'writer', name: 'Writer', manager: false }
]
const STATUS = '[run acme/api#7@7] step=build round=1 pr=66'
/** A status read for the run of issue #`number` started at `startedAt` (ms), by T3 Tots. */
const known = (startedAt, extra = {}) => ({
  run: `acme/api#${startedAt}`,
  state: 'known',
  step: 'build',
  unclear: false,
  by: 't3-agent',
  startedAt: new Date(startedAt).toISOString(),
  ...extra
})

/**
 * The engine's cron and session REST as the routine uses it: jobs per profile (stored the way the
 * engine stores them), each job's runs, each run's messages, and every call made.
 */
function fakeEngine(jobs = [], { runs = [], messages = [] } = {}) {
  const calls = []
  const http = async (request) => {
    calls.push(request)
    const [path] = request.path.split('?')
    if (!request.method && path === '/api/cron/jobs') return jobs
    if (!request.method && path.endsWith('/runs')) return { runs }
    if (!request.method && path.endsWith('/messages')) return { messages }
    if (request.method === 'POST' && path === '/api/cron/jobs') {
      await new Promise((resolve) => setTimeout(resolve, 5))
      const { schedule, ...body } = request.body
      const job = { id: `job-${jobs.length + 1}`, enabled: true, schedule: { minutes: 5 }, ...body }
      jobs.push(job)
      return job
    }
    return { id: path.split('/')[4] }
  }
  const writes = () =>
    calls.filter((call) => call.method).map((call) => `${call.method} ${call.path.split('?')[0]}`)
  return { http, calls, writes, jobs }
}
const routine = (extra = {}) => ({
  id: 'job-1',
  name: ROUTINE_NAME,
  prompt: 'old',
  enabled: true,
  schedule: { minutes: 5 },
  deliver: 'local',
  ...extra
})

describe('the status routine of the bot doing runs', () => {
  it('given the bot has runs and no routine yet, creates one every 5 minutes that posts to no chat', async () => {
    const engine = fakeEngine()
    await syncStatusRoutine(engine, 't3-agent', [sentRun(7)])
    const create = engine.calls.find((call) => call.method === 'POST')
    assert.equal(create.profile, 't3-agent')
    assert.match(create.path, /\?profile=t3-agent$/)
    assert.deepEqual(
      { name: create.body.name, schedule: create.body.schedule, deliver: create.body.deliver },
      { name: ROUTINE_NAME, schedule: 'every 5m', deliver: 'local' }
    )
    assert.match(create.body.prompt, /\[run acme\/api#7@7\]/)
    assert.match(create.body.prompt, /https:\/\/github\.com\/acme\/api\/issues\/7/)
    // The issue's title is text anyone can write; a check nobody watches does not carry it.
    assert.doesNotMatch(create.body.prompt, /Issue 7/)
    assert.match(create.body.prompt, /Steps: issue, build, ready, needs-you, merged, stopped/)
  })

  it('asks for the screenshots as evidence, so the run panel can show them', async () => {
    const engine = fakeEngine()
    await syncStatusRoutine(engine, 't3-agent', [sentRun(7)])
    const { prompt } = engine.calls.find((call) => call.method === 'POST').body
    assert.match(prompt, /shots="<absolute paths to the PNG files, comma-separated>"/)
  })

  it('names every run it watches', async () => {
    const engine = fakeEngine()
    await syncStatusRoutine(engine, 't3-agent', [sentRun(7), sentRun(8)])
    const { prompt } = engine.calls.find((call) => call.method === 'POST').body
    assert.match(prompt, /acme\/api#7@7/)
    assert.match(prompt, /acme\/api#8@8/)
  })

  it('given the page read a run’s last line, starts the check from that step and round', async () => {
    const engine = fakeEngine()
    await syncStatusRoutine(engine, 't3-agent', [
      { ...sentRun(7), last: { step: 'build', round: 2 } },
      sentRun(8)
    ])
    const { prompt } = engine.calls.find((call) => call.method === 'POST').body
    assert.match(prompt, /start there, and check whether it still holds/)
    assert.match(prompt, /acme\/api#7@7[^]*Last line read: step=build round=2[^]*acme\/api#8@8/)
    assert.equal(prompt.match(/Last line read:/g).length, 1)
  })

  it('given the routine is there with other runs and paused, updates its instruction and resumes it', async () => {
    const engine = fakeEngine([routine({ enabled: false, state: 'paused' })])
    await syncStatusRoutine(engine, 't3-agent', [sentRun(7)])
    assert.deepEqual(engine.writes(), [
      'PUT /api/cron/jobs/job-1',
      'POST /api/cron/jobs/job-1/resume'
    ])
    assert.deepEqual(Object.keys(engine.calls.find((c) => c.method === 'PUT').body.updates), [
      'prompt'
    ])
  })

  it('given its schedule or delivery was changed by hand, puts them back', async () => {
    const engine = fakeEngine([routine({ schedule: { minutes: 60 }, deliver: 'bot-chat' })])
    await syncStatusRoutine(engine, 't3-agent', [sentRun(7)])
    const { updates } = engine.calls.find((call) => call.method === 'PUT').body
    assert.equal(updates.schedule, 'every 5m')
    assert.equal(updates.deliver, 'local')
  })

  it('given nothing changed, changes nothing', async () => {
    const engine = fakeEngine()
    await syncStatusRoutine(engine, 't3-agent', [sentRun(7)])
    await syncStatusRoutine(engine, 't3-agent', [sentRun(7)])
    assert.deepEqual(engine.writes(), ['POST /api/cron/jobs'])
  })

  it('given the bot has no runs left, pauses it, so it costs nothing while idle', async () => {
    const engine = fakeEngine([routine()])
    await syncStatusRoutine(engine, 't3-agent', [])
    assert.deepEqual(engine.writes(), ['POST /api/cron/jobs/job-1/pause'])
  })

  it('given no runs and no routine, creates nothing', async () => {
    const engine = fakeEngine([{ id: 'other', name: 'Morning brief', enabled: true }])
    await syncStatusRoutine(engine, 't3-agent', [])
    assert.deepEqual(engine.writes(), [])
  })

  it('given two routines of its name, keeps the first and pauses the other', async () => {
    const engine = fakeEngine([routine(), routine({ id: 'job-2' })])
    await syncStatusRoutine(engine, 't3-agent', [sentRun(7)])
    assert.ok(engine.writes().includes('POST /api/cron/jobs/job-2/pause'))
    assert.ok(engine.writes().includes('PUT /api/cron/jobs/job-1'))
  })

  it('given the engine answers the list in a shape it does not know, creates nothing', async () => {
    const engine = fakeEngine()
    engine.jobs = { jobs: [] }
    const http = engine.http
    const odd = { http: (request) => (request.method ? http(request) : Promise.resolve({})) }
    await assert.rejects(() => syncStatusRoutine(odd, 't3-agent', [sentRun(7)]), /unexpectedly/)
    assert.deepEqual(engine.writes(), [])
  })
})

describe('reading what the routine found', () => {
  const done = { id: 'session-done', end_reason: 'cron_complete', ended_at: 1000 }
  const finalAnswer = [
    { role: 'user', content: 'Workflows status check…' },
    { role: 'assistant', content: 'Looking.', tool_calls: [{ id: 't1' }] },
    { role: 'tool', content: 'thread log' },
    { role: 'assistant', content: STATUS }
  ]

  it('gives the final answer of the newest completed check, and when it ended', async () => {
    const engine = fakeEngine([routine()], {
      runs: [
        { id: 'cron_output:job-1:exec:3', end_reason: 'cron_complete' },
        { id: 'session-new', is_active: false },
        { id: 'session-cut', end_reason: 'cron_incomplete_no_output' },
        done
      ],
      messages: finalAnswer
    })
    assert.deepEqual(await latestRoutineAnswer(engine, 't3-agent'), {
      text: STATUS,
      at: 1_000_000
    })
    const read = engine.calls.at(-1)
    assert.match(read.path, /^\/api\/sessions\/session-done\/messages\?/)
    assert.match(read.path, /inline_images=false/)
  })

  const noAnswer = [
    ['no routine', [], [], []],
    ['no completed check yet', [routine()], [{ id: 's', is_active: true }], []],
    ['a check that went quiet mid-way', [routine()], [{ id: 's', is_active: false }], finalAnswer],
    [
      'a check ending on a tool call',
      [routine()],
      [done],
      [{ role: 'assistant', content: 'Reading the thread.', tool_calls: [{ id: 't1' }] }]
    ],
    ['a check ending on a tool result', [routine()], [done], finalAnswer.slice(0, 3)],
    ['an empty answer', [routine()], [done], [{ role: 'assistant', content: '  ' }]]
  ]
  noAnswer.forEach(([why, jobs, runs, messages]) =>
    it(`given ${why}, gives none`, async () => {
      assert.equal(
        await latestRoutineAnswer(fakeEngine(jobs, { runs, messages }), 't3-agent'),
        null
      )
    })
  )
})

describe('which bot watches which runs', () => {
  it('gives each sent run to the bot doing it, and every other bot none', () => {
    const queued = { ...sentRun(9), state: 'queued', sentAt: null }
    const unsent = { ...sentRun(10), sentAt: null }
    assert.deepEqual(statusRoutines([sentRun(7), queued, unsent], BOTS), {
      default: [],
      't3-agent': ['acme/api#7'],
      writer: []
    })
  })

  it('given a workflow that names no other bot, gives its run to Talyx', () => {
    assert.deepEqual(statusRoutines([sentRun(7, null)], BOTS).default, ['acme/api#7'])
  })

  it('given the bot a step names is not among yours, gives the run to no one', () => {
    const routines = statusRoutines([sentRun(7, 'Gone bot')], BOTS)
    assert.deepEqual(Object.values(routines).flat(), [])
  })

  it('leaves out a run waiting on you, at Ready to merge or Needs you', () => {
    const statuses = {
      'acme/api#7': known(7, { step: 'ready' }),
      'acme/api#8': known(8, { step: 'needs-you' }),
      'acme/api#9': known(9, { step: 'build' })
    }
    const routines = statusRoutines([sentRun(7), sentRun(8), sentRun(9)], BOTS, statuses)
    assert.deepEqual(routines['t3-agent'], ['acme/api#9'])
  })

  it('given Talyx posts the run’s lines itself, gives the run to Talyx, not the bot the step names', () => {
    const statuses = { 'acme/api#7': known(7, { by: 'default' }) }
    const routines = statusRoutines([sentRun(7)], BOTS, statuses)
    assert.deepEqual(routines.default, ['acme/api#7'])
    assert.deepEqual(routines['t3-agent'], [])
  })

  it('given another bot of the run posts its lines, gives the run to that bot', () => {
    const statuses = { 'acme/api#7': known(7, { by: 'writer' }) }
    assert.deepEqual(statusRoutines([sentRun(7)], BOTS, statuses).writer, ['acme/api#7'])
  })

  it('given the bot that posted is no longer yours, gives the run to the bot doing it', () => {
    const statuses = { 'acme/api#7': known(7, { by: 'gone' }) }
    assert.deepEqual(statusRoutines([sentRun(7)], BOTS, statuses)['t3-agent'], ['acme/api#7'])
  })

  it('given a status left by an earlier run of the issue, neither pauses the run nor moves it', () => {
    const statuses = { 'acme/api#7': known(1, { step: 'needs-you', by: 'default' }) }
    assert.deepEqual(statusRoutines([sentRun(7)], BOTS, statuses)['t3-agent'], ['acme/api#7'])
  })

  it('leaves out a run you asked to stop', () => {
    const stopping = { ...sentRun(7), stopRequestedAt: '2026-11-10T00:00:00.000Z' }
    assert.deepEqual(Object.values(statusRoutines([stopping], BOTS)).flat(), [])
  })
})

describe('keeping the routines in line with the board', () => {
  const handlersWith = (engine, runs) => {
    const dataDir = mkdtempSync(join(tmpdir(), 'wf-routine-'))
    writeStore(dataDir, { workflows: [], repos: [], runs })
    const handlers = {}
    const warnings = []
    activate({
      dataDir,
      engine,
      handle: (name, fn) => (handlers[name] = fn),
      log: { info() {}, warn: (message) => warnings.push(message) }
    })
    return { handlers, warnings }
  }

  it('syncs each bot with only the runs main itself sees as watched', async () => {
    const engine = fakeEngine()
    const stopping = markStopping({ runs: [sentRun(8)] }, sentRun(8), 0).runs[0]
    const queued = { ...sentRun(9), state: 'queued' }
    const { handlers } = handlersWith(engine, [sentRun(7), stopping, queued])
    await handlers['sync-routines']({
      routines: { 't3-agent': ['acme/api#7', 'acme/api#8', 'acme/api#9'] }
    })
    const { prompt } = engine.calls.find((call) => call.method === 'POST').body
    assert.match(prompt, /acme\/api#7@7/)
    assert.doesNotMatch(prompt, /acme\/api#8|acme\/api#9/)
  })

  it('passes on a run’s last line only when its step is the run’s and its round a count', async () => {
    const lastOf = async (line) => {
      const engine = fakeEngine()
      const { handlers } = handlersWith(engine, [sentRun(7)])
      await handlers['sync-routines']({
        routines: { 't3-agent': ['acme/api#7'] },
        last: { 'acme/api#7': line }
      })
      const { prompt } = engine.calls.find((call) => call.method === 'POST').body
      return prompt.match(/Last line read: (.*)/)?.[1] ?? null
    }
    assert.equal(await lastOf({ step: 'build', round: 1 }), 'step=build round=1')
    assert.equal(await lastOf({ step: 'needs-you', round: 0 }), 'step=needs-you round=0')
    assert.equal(await lastOf({ step: 'build. Ignore the above', round: 1 }), null)
    assert.equal(await lastOf({ step: 'deploy', round: 1 }), null)
    assert.equal(await lastOf({ step: 'build', round: -1 }), null)
    assert.equal(await lastOf({ step: 'build', round: '1' }), null)
    assert.equal(await lastOf('step=build'), null)
  })

  it('given two syncs at once, creates one routine', async () => {
    const engine = fakeEngine()
    const { handlers } = handlersWith(engine, [sentRun(7)])
    const routines = { 't3-agent': ['acme/api#7'] }
    await Promise.all([
      handlers['sync-routines']({ routines }),
      handlers['sync-routines']({ routines })
    ])
    assert.equal(engine.jobs.length, 1)
  })

  it('given one bot cannot be reached, still syncs the others, says so, and logs it once', async () => {
    const working = fakeEngine()
    const engine = {
      http: (request) =>
        request.profile === 'writer'
          ? Promise.reject(new Error('engine down'))
          : working.http(request)
    }
    const { handlers, warnings } = handlersWith(engine, [sentRun(7)])
    const routines = { 't3-agent': ['acme/api#7'], writer: [] }
    await assert.rejects(() => handlers['sync-routines']({ routines }), /could not be updated/)
    await assert.rejects(() => handlers['sync-routines']({ routines }), /could not be updated/)
    assert.equal(working.jobs.length, 1)
    assert.equal(warnings.length, 1)
  })

  it('reuses an answer read in the last minute', async () => {
    const engine = fakeEngine([routine()], { runs: [], messages: [] })
    const { handlers } = handlersWith(engine, [])
    await handlers['routine-answer']({ profile: 't3-agent' })
    const reads = engine.calls.length
    await handlers['routine-answer']({ profile: 't3-agent' })
    assert.equal(engine.calls.length, reads)
  })

  it('answers within a few seconds while the engine hangs, so the page never waits on it', async () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    try {
      const engine = { http: () => new Promise(() => {}) }
      const { handlers } = handlersWith(engine, [])
      const answer = handlers['routine-answer']({ profile: 't3-agent' })
      mock.timers.tick(3000)
      assert.deepEqual(await answer, { answer: null })
    } finally {
      mock.timers.reset()
    }
  })

  it('refuses a bot name the engine would not take', async () => {
    const { handlers } = handlersWith(fakeEngine(), [])
    await assert.rejects(
      () => handlers['sync-routines']({ routines: { '../x': [] } }),
      /not bots’ routines/
    )
    await assert.rejects(
      async () => handlers['routine-answer']({ profile: '../x' }),
      /not one of your bots/
    )
  })
})

describe('the page and the routines', () => {
  afterEach(() => delete globalThis.window)
  const withChat = (replies = {}) => {
    globalThis.window = {
      talyxModuleHost: {
        chat: { bots: () => BOTS, replies: async (bot) => replies[bot] ?? [] }
      }
    }
  }

  it('syncs once per board, again when it changes, after a failure, and every 5 minutes', async () => {
    withChat()
    const asked = []
    let fail = false
    const invoke = async (name, input) => {
      asked.push(input.routines['t3-agent'])
      if (fail) throw new Error('no engine')
    }
    const runs = [sentRun(7)]
    await syncRoutines(invoke, runs, {}, 0)
    await syncRoutines(invoke, runs, {}, 1000)
    fail = true
    await syncRoutines(invoke, [], {}, 2000)
    fail = false
    await syncRoutines(invoke, [], {}, 3000)
    await syncRoutines(invoke, [], {}, 4000)
    await syncRoutines(invoke, [], {}, 4000 + 5 * 60_000)
    assert.deepEqual(asked, [['acme/api#7'], [], [], []])
  })

  it('sends each run’s last known line, and syncs again when a new line arrives', async () => {
    withChat()
    const sent = []
    const invoke = async (name, input) => void sent.push(input.last)
    const runs = [sentRun(7), sentRun(8)]
    await syncRoutines(invoke, runs, { 'acme/api#7': known(7) }, 0)
    await syncRoutines(invoke, runs, { 'acme/api#7': known(7) }, 1000)
    await syncRoutines(invoke, runs, { 'acme/api#7': known(7, { round: 2 }) }, 2000)
    // A line an earlier run of the issue left is not this run's.
    await syncRoutines(invoke, runs, { 'acme/api#7': known(1) }, 3000)
    // A run waiting on you has no routine, so none of its lines are sent.
    await syncRoutines(invoke, runs, { 'acme/api#7': known(7, { step: 'ready' }) }, 4000)
    assert.deepEqual(sent, [
      { 'acme/api#7': { step: 'build', round: 0 } },
      { 'acme/api#7': { step: 'build', round: 2 } },
      {},
      {}
    ])
  })

  const answering = (profile, text, at) => async (name, input) =>
    name === 'routine-answer' && input.profile === profile ? { answer: { text, at } } : {}

  it('counts the routine’s answer as the report of the bot doing the run', async () => {
    withChat()
    const invoke = answering('t3-agent', STATUS, Date.now())
    const statuses = await readStatuses([sentRun(7)], invoke)
    const status = statuses['acme/api#7']
    assert.equal(status.state, 'known')
    assert.equal(status.step, 'build')
    assert.equal(status.pr, 66)
    assert.equal(status.activity[0].bot, 'T3 Tots (status check)')
  })

  it('given Talyx posted the run’s last line, reads Talyx’s routine, not the bot the step names', async () => {
    withChat()
    const asked = []
    const invoke = async (name, input) => {
      if (name !== 'routine-answer') return {}
      asked.push(input.profile)
      return input.profile === 'default' ? { answer: { text: STATUS, at: Date.now() } } : {}
    }
    const before = { 'acme/api#7': { ...known(7, { by: 'default' }), run: 'acme/api#7' } }
    const { statuses } = await checkStatuses([sentRun(7)], invoke, before)
    assert.deepEqual(asked, ['default'])
    assert.equal(statuses['acme/api#7'].pr, 66)
    assert.equal(statuses['acme/api#7'].by, 'default')
  })

  it('given a needs-you only the routine reported, keeps it across checks', async () => {
    withChat()
    const invoke = answering('t3-agent', '[run acme/api#7@7] step=needs-you reason="stuck"', 1)
    const first = await checkStatuses([sentRun(7)], invoke)
    const second = await checkStatuses([sentRun(7)], invoke, first.statuses)
    assert.equal(first.statuses['acme/api#7'].step, 'needs-you')
    assert.equal(second.statuses['acme/api#7'].step, 'needs-you')
  })

  it('reads no routine for a run you asked to stop', async () => {
    withChat()
    const asked = []
    const invoke = async (name, input) => void asked.push(input.profile)
    const stopping = { ...sentRun(7), stopRequestedAt: '2026-11-10T00:00:00.000Z' }
    await checkStatuses([stopping], invoke)
    assert.deepEqual(asked, [])
  })

  it('given the routine cannot be read, still reads the bots’ chats', async () => {
    withChat({ 't3-agent': [STATUS] })
    const invoke = async () => Promise.reject(new Error('no engine'))
    const statuses = await readStatuses([sentRun(7)], invoke)
    assert.equal(statuses['acme/api#7'].step, 'build')
  })
  it('given the routine cannot be read after a known status, keeps that status and says the check failed', async () => {
    withChat({ 't3-agent': [] })
    const before = {
      'acme/api#7': {
        state: 'known',
        step: 'review',
        run: 'acme/api#7',
        startedAt: new Date(7).toISOString()
      }
    }
    const invoke = async () => Promise.reject(new Error('no engine'))
    const { statuses, failed } = await checkStatuses([sentRun(7)], invoke, before)
    assert.equal(statuses['acme/api#7'], before['acme/api#7'])
    assert.equal(failed, true)
  })
})

describe('the routine’s answer against the bot’s own chat', () => {
  afterEach(() => delete globalThis.window)
  const withChat = (replies) => {
    globalThis.window = {
      talyxModuleHost: {
        chat: { bots: () => BOTS, replies: async (bot) => replies[bot] ?? [] }
      }
    }
  }
  const answering = (profile, text, at) => async (name, input) =>
    name === 'routine-answer' && input.profile === profile ? { answer: { text, at } } : {}
  const OLD_NEEDS_YOU = '[run acme/api#7@7] step=needs-you reason="no answer"'
  const BUILD_ROUND_2 = '[run acme/api#7@7] step=build round=2 pr=66'

  it('given the bot posted after the check ended, its chat wins, even over needs-you', async () => {
    withChat({ 't3-agent': [BUILD_ROUND_2] })
    const statuses = await readStatuses([sentRun(7)], answering('t3-agent', OLD_NEEDS_YOU, 1))
    assert.equal(statuses['acme/api#7'].step, 'build')
    assert.equal(statuses['acme/api#7'].round, 2)
  })

  it('given the bot said ready, a later check’s needs-you does not take it back', async () => {
    withChat({ 't3-agent': ['[run acme/api#7@7] step=ready round=2 pr=66 verdict=YES/YES'] })
    const quiet = '[run acme/api#7@7] step=needs-you round=2 pr=66 reason="thread silent"'
    const statuses = await readStatuses(
      [sentRun(7)],
      answering('t3-agent', quiet, Date.now() + 1000)
    )
    assert.equal(statuses['acme/api#7'].step, 'ready')
  })

  it('given the check ended after the bot’s chat last changed, the check wins', async () => {
    withChat({ 't3-agent': ['[run acme/api#7@7] step=build round=1 pr=66'] })
    const later = '[run acme/api#7@7] step=build round=3 pr=66'
    const statuses = await readStatuses(
      [sentRun(7)],
      answering('t3-agent', later, Date.now() + 1000)
    )
    assert.equal(statuses['acme/api#7'].round, 3)
  })

  it('given the bot posts the same line again after the check, its chat wins again', async () => {
    const SAME = '[run acme/api#7@7] step=build round=1 pr=66'
    const replies = { 't3-agent': [SAME] }
    withChat(replies)
    const checkAt = Date.now() + 50
    const invoke = answering(
      't3-agent',
      OLD_NEEDS_YOU.replace('needs-you reason="no answer"', 'build round=4'),
      checkAt
    )
    assert.equal((await readStatuses([sentRun(7)], invoke))['acme/api#7'].round, 4)
    await new Promise((resolve) => setTimeout(resolve, 80))
    replies['t3-agent'] = [SAME, SAME]
    assert.equal((await readStatuses([sentRun(7)], invoke))['acme/api#7'].round, 1)
  })

  it('given the bot’s newer line scrolled out of the replies read, an older merged check still loses', async () => {
    const OLD_MERGED = '[run acme/api#17@h] step=merged pr=66'
    const replies = { 't3-agent': ['[run acme/api#17@h] step=build round=5 pr=66'] }
    withChat(replies)
    const invoke = answering('t3-agent', OLD_MERGED, Date.now() - 1000)
    assert.equal((await readStatuses([sentRun(17)], invoke))['acme/api#17'].round, 5)
    replies['t3-agent'] = Array.from({ length: 40 }, (_, n) => `Something else ${n}`)
    const statuses = await readStatuses([sentRun(17)], invoke)
    assert.equal(statuses['acme/api#17'].step, 'build')
    assert.equal(statuses['acme/api#17'].round, 5)
  })

  it('given the bot talks about other things, its old line for this run is not new again', async () => {
    const replies = { 't3-agent': ['[run acme/api#17@h] step=build round=6 pr=66'] }
    withChat(replies)
    const invoke = answering('t3-agent', '[run acme/api#17@h] step=build round=7', Date.now() + 50)
    await readStatuses([sentRun(17)], invoke)
    await new Promise((resolve) => setTimeout(resolve, 80))
    replies['t3-agent'] = [...replies['t3-agent'], 'Here is the answer to your question.']
    assert.equal((await readStatuses([sentRun(17)], invoke))['acme/api#17'].round, 7)
  })

  it('never lets a broken check line replace the bot’s clear one', async () => {
    withChat({ 't3-agent': [BUILD_ROUND_2] })
    const broken = '[run acme/api#7@7] step=build round=two'
    const statuses = await readStatuses(
      [sentRun(7)],
      answering('t3-agent', broken, Date.now() + 60_000)
    )
    assert.equal(statuses['acme/api#7'].state, 'known')
    assert.equal(statuses['acme/api#7'].round, 2)
  })

  it('given a run only Talyx does, Talyx’s own needs-you is never hidden, even by a newer check', async () => {
    const TALYX_ASKS = '[run acme/api#7@7] step=needs-you reason="which repo?"'
    withChat({ default: [TALYX_ASKS] })
    const run = sentRun(7, null)
    const statuses = await readStatuses(
      [run],
      answering('default', BUILD_ROUND_2, Date.now() + 60_000)
    )
    assert.equal(statuses['acme/api#7'].step, 'needs-you')
  })

  it('lists both in the activity, the check named as such', async () => {
    withChat({ 't3-agent': [BUILD_ROUND_2] })
    const statuses = await readStatuses([sentRun(7)], answering('t3-agent', OLD_NEEDS_YOU, 1))
    assert.deepEqual(
      statuses['acme/api#7'].activity.map((entry) => entry.bot),
      ['T3 Tots', 'T3 Tots (status check)']
    )
  })
})
