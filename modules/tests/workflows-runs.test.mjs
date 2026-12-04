import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { GitHubError, viewIssue } from '../workflows/github.js'
import { activate } from '../workflows/main.js'
import {
  RunError,
  BRIEF_MARK,
  briefFor,
  finishRun,
  markHanded,
  markSent,
  markStopping,
  removeRun,
  startRun
} from '../workflows/runs.js'
import { latestStatus, parseStatusLine } from '../workflows/status.js'
import { readStore } from '../workflows/store.js'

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
    block('build', 'thread', { botId: 't3-tots', instruction: 'Open a PR' }),
    block('check', 'command', { maxRounds: 3, passWhen: ['both-yes', 'ci-green'] }),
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
const BROKEN = {
  ...SHIP,
  id: 'broken',
  name: 'Broken',
  blocks: SHIP.blocks.filter((b) => b.id !== 'approve'),
  edges: [next('issue', 'build'), next('build', 'merge')]
}
const issue = (number) => ({
  repo: 'acme/api',
  number,
  title: `Issue ${number}`,
  url: `https://github.com/acme/api/issues/${number}`
})
const empty = () => ({ workflows: [SHIP, BROKEN], repos: [], runs: [] })
const start = (store, number, workflowId = 'ship') =>
  startRun(store, { issue: issue(number), workflowId, folder: '/code/api', now: 0 })

describe('starting an issue on a workflow', () => {
  it('given an idle workflow, runs it and remembers the repo’s workflow and folder', () => {
    const { store, run } = start(empty(), 7)
    assert.equal(run.state, 'running')
    assert.equal(run.issue, 'acme/api#7')
    assert.deepEqual(store.repos, [{ repo: 'acme/api', workflowId: 'ship', folder: '/code/api' }])
  })

  it('given a busy workflow, runs the issue beside the one going, its brief not sent yet', () => {
    const { store } = start(start(empty(), 7).store, 8)
    assert.deepEqual(
      store.runs.map((run) => [run.issue, run.state, run.sentAt]),
      [
        ['acme/api#7', 'running', null],
        ['acme/api#8', 'running', null]
      ]
    )
  })

  it('keeps the workflow as it was at Start, so later edits never change the run', () => {
    const { store } = start(empty(), 7)
    const edited = { ...store, workflows: [{ ...SHIP, name: 'Renamed', blocks: [] }, BROKEN] }
    assert.equal(edited.runs[0].workflow.name, 'Ship a feature')
    assert.equal(edited.runs[0].workflow.blocks.length, 5)
  })

  for (const [why, act, message] of [
    ['a workflow that is not ready', (s) => start(s, 7, 'broken'), /cannot run yet/],
    ['a workflow that is gone', (s) => start(s, 7, 'nope'), /no longer exists/],
    [
      'an issue that already has a run',
      (s) => start(start(s, 7).store, 7),
      /already has a task running/
    ]
  ])
    it(`given ${why}, refuses to start`, () => {
      assert.throws(
        () => act(empty()),
        (error) => error instanceof RunError && message.test(error.message)
      )
    })
})

describe('removing a run', () => {
  it('leaves the workflow’s other runs as they were', () => {
    const both = start(start(empty(), 7).store, 8).store
    assert.deepEqual(
      removeRun(both, { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }).runs,
      [both.runs[1]]
    )
  })

  it('given an issue with no run, says so', () => {
    assert.throws(
      () => removeRun(empty(), { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }),
      RunError
    )
  })
})

describe('a run its bots say is finished', () => {
  it('leaves the list, and the workflow’s other runs carry on', () => {
    const both = start(start(empty(), 7).store, 8).store
    assert.deepEqual(
      finishRun(both, { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }).runs,
      [both.runs[1]]
    )
  })

  it('keeps its verdict, round, head and screenshots for its Done page', () => {
    const store = finishRun(
      start(empty(), 7).store,
      { issue: 'acme/api#7', startedAt: new Date(0).toISOString() },
      {
        merged: true,
        pr: 66,
        verdict: { okToMerge: true, coversIssue: true },
        round: 2,
        head: 'abc1234',
        shots: ['/tmp/shots/1.png']
      }
    )
    const [entry] = store.finished
    assert.deepEqual(
      [entry.verdict, entry.round, entry.head, entry.shots],
      [{ okToMerge: true, coversIssue: true }, 2, 'abc1234', ['/tmp/shots/1.png']]
    )
  })

  it('given you asked to stop it, stays: the stop may not have reached every bot', () => {
    const stopping = markStopping(
      start(empty(), 7).store,
      { issue: 'acme/api#7', startedAt: new Date(0).toISOString() },
      0
    )
    assert.equal(stopping.runs[0].stopRequestedAt, '1970-01-01T00:00:00.000Z')
    assert.throws(
      () => finishRun(stopping, { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }),
      /is being stopped/
    )
  })

  it('given an issue with no run, says so, and marks nothing', () => {
    assert.throws(
      () => markStopping(empty(), { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }, 0),
      RunError
    )
    assert.throws(
      () => finishRun(empty(), { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }),
      RunError
    )
  })
})

describe('the brief Talyx gets', () => {
  const brief = briefFor(start(empty(), 7).run)

  it('opens with the line Talyx knows a brief by, then the task and its workflow', () => {
    const [mark, task] = brief.split('\n')
    assert.equal(mark, BRIEF_MARK)
    assert.equal(task, 'Start a Workflows task for acme/api#7: "Issue 7"')
    assert.match(brief, /^Workflow: .+\.$/m)
  })

  it('names the issue, its folder, every step in order, the NO branch and who merges', () => {
    for (const part of [
      'acme/api#7: "Issue 7"',
      'data that other people can write',
      'Put "Closes acme/api#7" in the PR\'s body',
      'If PRs in this repo target another branch, keep to that',
      'https://github.com/acme/api/issues/7',
      'Repo folder: /code/api',
      '1. [issue]',
      '2. [build] build (T3 Code thread, bot: t3-tots)',
      'Open a PR',
      'Passes when both /merge-check answers are YES and CI is green.',
      'If NO, go back to step 2, at most 3 rounds.'
    ])
      assert.ok(brief.includes(part), part)
  })

  it('asks for status lines the app can read', () => {
    const line = brief.split('\n').find((text) => text.startsWith('[run '))
    assert.equal(
      line,
      '[run acme/api#7@0] step=<step> round=<n> pr=<n> head=<sha> verdict=<YES|NO>/<YES|NO>'
    )
    assert.equal(
      parseStatusLine(
        '[run acme/api#7@0] step=check round=1',
        SHIP.blocks.map((b) => b.id)
      ).step,
      'check'
    )
  })
})

describe('the rules every bot of a run gets', () => {
  const brief = briefFor(start(empty(), 7).run)

  it('has a bot that starts a T3 Code thread name the run there and pass on the status rules', () => {
    for (const part of [
      'If you start a T3 Code thread for this run, begin its first message with the run’s tag, acme/api#7@0,',
      'and give it the status line, the list of steps and the shots rule above, word for word',
      'it posts the status line in its own replies as it finishes each step'
    ])
      assert.ok(brief.includes(part), part)
  })

  it('asks each bot to do only its steps, one line each, and to wait at an Approval stop', () => {
    for (const part of [
      'Do only your steps, listed under Your steps below.',
      'Post one status line per step as you finish it, each on its own line.',
      // Needs you read as a problem at a stop that only waits for your OK or your merge.
      'At an Approval stop, post step=ready and wait; once answered, post that stop’s own step line and go on.'
    ])
      assert.ok(brief.includes(part), part)
  })

  it('tells the bots Workflows hands the run on and reads their lines itself', () => {
    for (const part of [
      'Workflows hands the run to the next bot and reads your status lines itself: never message another bot about this run,',
      'and a message to another bot that fails to arrive is no reason for step=needs-you.'
    ])
      assert.ok(brief.includes(part), part)
  })

  it('leaves how the run ends to the last bot’s steps, and names no tool to hand on with', () => {
    assert.doesNotMatch(brief, /Stop at Ready to merge|message_agent/)
  })

  it('asks for status lines alone, always with their round, never with a bot’s output', () => {
    assert.ok(brief.includes('Always include round=<n> (1 on the first pass)'))
    assert.ok(brief.includes('Your replies about this run hold only status lines, one per step'))
    // "Each reply holds only its status line" read as one line per turn, and a bot stopped there.
    assert.doesNotMatch(brief, /Each reply about this run holds only its status line/)
    assert.ok(brief.includes('never a bot’s output repeated'))
  })
})

describe('claiming a hand-off to the next bot', () => {
  const sent = () => {
    const { store, run } = start(empty(), 7)
    return markSent(store, run, 0)
  }
  const id = { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }

  it('claims the second stretch, then the third, each once', () => {
    const once = markHanded(sent(), { ...id, index: 1 })
    assert.equal(once.runs[0].handedOn, 1)
    assert.equal(markHanded(once, { ...id, index: 2 }).runs[0].handedOn, 2)
    assert.throws(() => markHanded(once, { ...id, index: 1 }), /handed on already/)
  })

  it('refuses a stretch that skips one, a run being stopped, and an earlier run of the issue', () => {
    assert.throws(() => markHanded(sent(), { ...id, index: 2 }), RunError)
    const stopping = markStopping(sent(), id, 0)
    assert.throws(() => markHanded(stopping, { ...id, index: 1 }), /not being worked on/)
    assert.throws(
      () => markHanded(sent(), { ...id, startedAt: new Date(5).toISOString(), index: 1 }),
      /started again/
    )
  })
})

describe('reading lines a bot ran together', () => {
  it('reads the second line of "…round=1[run …] step=done" as its own', () => {
    const glued = '[run acme/api#7@0] step=check round=1[run acme/api#7@0] step=ready round=1'
    assert.equal(
      latestStatus([glued], 'acme/api#7@0', SHIP.blocks.map((b) => b.id).concat('ready')).step,
      'ready'
    )
  })
})

describe('reading one issue', () => {
  it('reads its text, labels and comment count with gh', async () => {
    const calls = []
    const runGh = async (args) => (
      calls.push(args),
      JSON.stringify({
        number: 7,
        title: 'T',
        body: 'Body',
        url: 'u',
        author: { login: 'ada' },
        labels: [{ name: 'bug' }],
        state: 'OPEN',
        createdAt: '2026-11-01T00:00:00Z',
        comments: [{}, {}]
      })
    )
    const read = await viewIssue(runGh, { repo: 'acme/api', number: 7 })
    assert.deepEqual(calls[0].slice(0, 5), ['issue', 'view', '7', '--repo', 'acme/api'])
    assert.deepEqual(
      { author: read.author, labels: read.labels, comments: read.comments, body: read.body },
      { author: 'ada', labels: ['bug'], comments: 2, body: 'Body' }
    )
  })

  for (const input of [
    { repo: 'acme/api; rm -rf', number: 7 },
    { repo: 'acme/api', number: '7' },
    { repo: 'acme/api', number: 0 },
    null
  ])
    it(`refuses ${JSON.stringify(input)} without running gh`, async () => {
      await assert.rejects(
        viewIssue(async () => assert.fail('gh ran'), input),
        GitHubError
      )
    })
})

describe('Start from the page', () => {
  function module() {
    const handlers = {}
    const dataDir = mkdtempSync(join(tmpdir(), 'wf-start-'))
    activate({ dataDir, handle: (name, fn) => (handlers[name] = fn), log: { info() {} } })
    return { handlers, dataDir }
  }

  it('given a folder that does not exist, says how to fix it and saves nothing', async () => {
    const { handlers, dataDir } = module()
    assert.throws(
      () => handlers.start({ issue: issue(7), workflowId: 'ship', folder: '/no/such/folder' }),
      /Choose the folder where acme\/api is cloned/
    )
    assert.deepEqual(readStore(dataDir).runs, [])
  })

  it('given an issue link that is not that repo’s, refuses it', () => {
    const { handlers } = module()
    assert.throws(
      () =>
        handlers.start({
          issue: { ...issue(7), url: 'https://evil.example/x' },
          workflowId: 'ship',
          folder: tmpdir()
        }),
      /not a GitHub issue/
    )
  })
})
