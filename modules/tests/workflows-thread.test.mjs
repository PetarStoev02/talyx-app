import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findThread, threadLines } from '../workflows/t3.js'
import { activate } from '../workflows/main.js'
import { startRun } from '../workflows/runs.js'
import { writeStore } from '../workflows/store.js'
import { CHANNELS } from '../workflows/channels.js'

const TAG = 'acme/api#7@0'
const START = Date.parse('2026-11-24T13:02:00Z')
const thread = (id, createdAt, extra = {}) => ({
  threadId: id,
  link: `https://app.t3.codes/threads/env/${id}`,
  createdAt,
  status: 'running',
  pullRequests: [],
  ...extra
})
const message = (role, text) => ({ role, runId: 'r', text })

/**
 * A fake t3 CLI: `threads` as `t3 thread list` prints them, and each thread's messages as
 * `t3 thread show` prints them. Records every call.
 */
const fakeT3 = (threads, messages) => {
  const calls = []
  const run = async (args) => {
    calls.push(args)
    if (args[1] === 'list') return JSON.stringify(threads)
    if (args[1] === 'send') return 'sent'
    const id = args[2]
    return JSON.stringify({
      thread: threads.find((t) => t.threadId === id),
      messages: messages[id]
    })
  }
  const sent = () => calls.filter((args) => args[1] === 'send')
  return { run, calls, sent }
}

const RUN_THREAD = {
  mine: [
    message('user', `Workflows ${TAG}. Build the feature.`),
    message('assistant', `Plan done.\n[run ${TAG}] step=build round=1`),
    message('assistant', `\`[run ${TAG}] step=check round=1 pr=76 head=e8ef832 verdict=YES/YES\``),
    message('assistant', `[run acme/api#8@0] step=merged`)
  ],
  other: [message('user', 'Workflows acme/api#8@0. Another run.')]
}

describe("finding a run's T3 Code thread", () => {
  it('finds the thread whose first message names the run, among the folder’s threads', async () => {
    const t3 = fakeT3(
      [thread('other', '2026-11-24T13:03:00Z'), thread('mine', '2026-11-24T13:04:00Z')],
      RUN_THREAD
    )
    assert.equal(await findThread(t3.run, { folder: '/code/api', tag: TAG, since: START }), 'mine')
    assert.deepEqual(t3.calls[0], ['thread', 'list', '--project', '/code/api', '--json'])
  })

  it('skips threads started before the run, without reading them', async () => {
    const t3 = fakeT3([thread('mine', '2026-11-24T12:00:00Z')], RUN_THREAD)
    assert.equal(await findThread(t3.run, { folder: '/code/api', tag: TAG, since: START }), null)
    assert.equal(t3.calls.length, 1)
  })

  it('finds none before the bot starts a thread', async () => {
    const t3 = fakeT3([], {})
    assert.equal(await findThread(t3.run, { folder: '/code/api', tag: TAG, since: START }), null)
  })

  it('does not take a thread that only mentions the run in a reply', async () => {
    const t3 = fakeT3([thread('other', '2026-11-24T13:03:00Z')], {
      other: [message('user', 'Something else'), message('assistant', `[run ${TAG}] step=build`)]
    })
    assert.equal(await findThread(t3.run, { folder: '/code/api', tag: TAG, since: START }), null)
  })
})

describe("a T3 Code thread's status lines", () => {
  it('reads the run’s lines from the thread’s replies, oldest first, also inside backticks', async () => {
    const t3 = fakeT3([thread('mine', '2026-11-24T13:04:00Z')], RUN_THREAD)
    const read = await threadLines(t3.run, 'mine', TAG)
    assert.deepEqual(read.lines, [
      `[run ${TAG}] step=build round=1`,
      `[run ${TAG}] step=check round=1 pr=76 head=e8ef832 verdict=YES/YES`
    ])
    assert.equal(read.link, 'https://app.t3.codes/threads/env/mine')
  })

  it('never reads the brief the thread was given as a report', async () => {
    const t3 = fakeT3([thread('mine', '2026-11-24T13:04:00Z')], {
      mine: [message('user', `Workflows ${TAG}. Post [run ${TAG}] step=merged when done.`)]
    })
    assert.deepEqual((await threadLines(t3.run, 'mine', TAG)).lines, [])
  })
})

describe('main reading the thread of a run on the list', () => {
  const setUp = (t3) => {
    const dataDir = mkdtempSync(join(tmpdir(), 'wf-thread-'))
    const workflow = {
      id: 'ship',
      name: 'Ship',
      icon: 'flow',
      version: 1,
      merge: 'you-decide',
      blocks: [
        {
          id: 'issue',
          kind: 'start-github',
          title: 'issue',
          botId: null,
          instruction: '',
          maxRounds: null,
          passWhen: [],
          position: { x: 0, y: 0 }
        }
      ],
      edges: []
    }
    const { store, run } = startRun(
      { workflows: [workflow], repos: [], runs: [] },
      {
        issue: {
          repo: 'acme/api',
          number: 7,
          title: 'Issue 7',
          url: 'https://github.com/acme/api/issues/7'
        },
        workflowId: 'ship',
        folder: '/code/api',
        now: START
      }
    )
    writeStore(dataDir, store)
    const handlers = {}
    activate(
      { dataDir, handle: (name, fn) => (handlers[name] = fn), log: { info() {} } },
      async () => '[]',
      t3.run
    )
    return { read: () => handlers[CHANNELS.THREAD](run), run }
  }

  it('finds the thread once, then only reads it', async () => {
    const tag = `acme/api#7@${START.toString(36)}`
    const t3 = fakeT3([thread('mine', '2026-11-24T13:04:00Z')], {
      mine: [message('user', `Workflows ${tag}.`), message('assistant', `[run ${tag}] step=build`)]
    })
    const { read } = setUp(t3)
    assert.deepEqual((await read()).lines, [`[run ${tag}] step=build`])
    await read()
    assert.equal(t3.calls.filter((args) => args[1] === 'list').length, 1)
  })

  const tagOf = () => `acme/api#7@${START.toString(36)}`

  it('tells a thread that posts no lines how to report, word for word, once', async () => {
    const tag = tagOf()
    const t3 = fakeT3([thread('mine', '2026-11-24T13:04:00Z')], {
      mine: [message('user', `${tag}\nBuild it.`), message('assistant', 'Test first (red).')]
    })
    const { read } = setUp(t3)
    await read()
    await read()
    assert.equal(t3.sent().length, 1)
    const [, , id, text] = t3.sent()[0]
    assert.equal(id, 'mine')
    for (const part of [
      `[run ${tag}] step=<step> round=<n> pr=<n> head=<sha> verdict=<YES|NO>/<YES|NO>`,
      '<step> is one of issue, ready, needs-you, merged, stopped.',
      'As you finish each step, end that reply with its status line, alone on its own line.',
      'At an Approval stop, post step=ready and wait; once answered, post that stop’s own step line and go on.',
      'shots="<absolute paths to the PNG files, comma-separated>"'
    ])
      assert.ok(text.includes(part), part)
  })

  it('tells a thread that already posts lines nothing', async () => {
    const tag = tagOf()
    const t3 = fakeT3([thread('mine', '2026-11-24T13:04:00Z')], {
      mine: [message('user', `${tag}`), message('assistant', `[run ${tag}] step=issue round=1`)]
    })
    await setUp(t3).read()
    assert.equal(t3.sent().length, 0)
  })

  it('never wakes a thread that has finished', async () => {
    const tag = tagOf()
    const t3 = fakeT3([thread('mine', '2026-11-24T13:04:00Z', { status: 'completed' })], {
      mine: [message('user', `${tag}`), message('assistant', 'Done.')]
    })
    await setUp(t3).read()
    assert.equal(t3.sent().length, 0)
  })

  it('names the PR the thread opened, even when it posts no line', async () => {
    const tag = tagOf()
    const t3 = fakeT3(
      [
        thread('mine', '2026-11-24T13:04:00Z', {
          status: 'completed',
          pullRequests: [{ number: 79, state: 'open' }]
        })
      ],
      { mine: [message('user', `${tag}`)] }
    )
    assert.deepEqual((await setUp(t3).read()).pulls, [79])
  })

  it('reads each other thread in the folder once while looking for the run’s', async () => {
    const t3 = fakeT3([thread('other', '2026-11-24T13:03:00Z')], {
      other: [message('user', 'Another run.')]
    })
    const { read } = setUp(t3)
    await read()
    await read()
    assert.equal(t3.calls.filter((args) => args[1] === 'show' && args[2] === 'other').length, 1)
  })

  it('answers no lines before the bot starts a thread, and looks again next time', async () => {
    const t3 = fakeT3([], {})
    const { read } = setUp(t3)
    assert.deepEqual(await read(), { lines: [], link: null, pulls: [] })
    await read()
    assert.equal(t3.calls.filter((args) => args[1] === 'list').length, 2)
  })
})
