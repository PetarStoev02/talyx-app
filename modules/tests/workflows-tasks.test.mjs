import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { activate } from '../workflows/main.js'
import {
  RunError,
  briefFor,
  finishRun,
  isUnseen,
  markSeen,
  markSent,
  startRun,
  startTask
} from '../workflows/runs.js'
import { answerBots, finishedRuns, stretchBrief, stretchesOf } from '../workflows/live.js'
import { syncStatusRoutine } from '../workflows/routine.js'
import {
  parseStatusLine,
  pipelineProgress,
  runChip,
  runStatus,
  runSteps,
  runTag
} from '../workflows/status.js'
import { readStore, writeStore } from '../workflows/store.js'
import { workflowProblems } from '../workflows/workflow.js'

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
const next = (from, to) => ({ from, to, when: 'next' })
const RESEARCH = {
  id: 'research',
  name: 'Research',
  icon: 'globe',
  version: 1,
  merge: 'you-decide',
  blocks: [block('task', 'start-task'), block('dig', 'bot', 'Writer')],
  edges: [next('task', 'dig')]
}
const BUGFIX = {
  id: 'bugfix',
  name: 'Quick bug fix',
  icon: 'bug',
  version: 1,
  merge: 'you-decide',
  blocks: [block('issue', 'start-github'), block('fix', 'thread', 'T3 Tots')],
  edges: [next('issue', 'fix')]
}
const store = () => ({ workflows: [RESEARCH, BUGFIX], repos: [], runs: [], finished: [] })
// A finished task as kept before seen marks: no seenAt at all.
const finishedEntry = (issue) => ({
  issue,
  title: 'Compare hosting',
  workflowId: 'research',
  result: 'Provider B.',
  url: null,
  pr: null,
  at: new Date(0).toISOString()
})
const TASK = {
  workflowId: 'research',
  text: 'Compare three hosting providers for the website.\nPrices and limits.',
  links: ['https://example.com/a'],
  now: 36
}

describe('a workflow that starts from a task you type', () => {
  it('can be saved: it needs no GitHub issue, PR or merge', () => {
    assert.deepEqual(workflowProblems(RESEARCH), [])
  })

  it('still needs exactly one block to start from', () => {
    const two = {
      ...RESEARCH,
      blocks: [...RESEARCH.blocks, block('issue', 'start-github')],
      edges: [...RESEARCH.edges, next('dig', 'issue')]
    }
    assert.match(workflowProblems(two).join(' '), /exactly one block to start from/)
  })

  it('cannot merge a PR, since a typed task has none', () => {
    const merging = {
      ...RESEARCH,
      merge: 'bot-when-green',
      blocks: [...RESEARCH.blocks, block('merge', 'merge')],
      edges: [...RESEARCH.edges, next('dig', 'merge')]
    }
    assert.match(workflowProblems(merging).join(' '), /no PR to merge/)
  })
})

describe('starting a typed task', () => {
  it('records a run with the text and links, no repo, folder or issue link', () => {
    const { run } = startTask(store(), TASK)
    assert.equal(run.source, 'task')
    assert.equal(run.issue, 'task#10')
    assert.equal(run.title, 'Compare three hosting providers for the website.')
    assert.equal(run.text, TASK.text)
    assert.deepEqual(run.links, TASK.links)
    assert.equal(run.url, null)
    assert.equal(run.folder, null)
    assert.equal(run.state, 'running')
  })

  it('runs beside a task already going in the same workflow', () => {
    const first = startTask(store(), TASK).store
    const { store: both } = startTask(first, { ...TASK, now: 72 })
    assert.deepEqual(
      both.runs.map((run) => [run.issue, run.state]),
      [
        ['task#10', 'running'],
        ['task#20', 'running']
      ]
    )
  })

  it('gives two tasks started in the same millisecond different refs', () => {
    const first = startTask(store(), TASK).store
    const research2 = { ...RESEARCH, id: 'research-2' }
    const both = { ...first, workflows: [...first.workflows, research2] }
    const { run } = startTask(both, { ...TASK, workflowId: 'research-2' })
    assert.equal(run.issue, 'task#10-2')
  })

  it('refuses a workflow that starts from a GitHub issue, and an issue on a task workflow', () => {
    assert.throws(() => startTask(store(), { ...TASK, workflowId: 'bugfix' }), RunError)
    const issue = {
      repo: 'acme/api',
      number: 7,
      title: 'Bug',
      url: 'https://github.com/acme/api/issues/7'
    }
    assert.throws(
      () => startRun(store(), { issue, workflowId: 'research', folder: '/code/api', now: 0 }),
      /starts from a task you type/
    )
  })

  it('gives its bots a brief with the task and links, and the last one asks for done with a result', () => {
    const { run } = startTask(store(), TASK)
    const brief = stretchBrief({ ...run, brief: briefFor(run) }, stretchesOf(run, []), 0)
    assert.match(brief, /Task:\nCompare three hosting providers/)
    assert.match(brief, /Links:\n- https:\/\/example\.com\/a/)
    assert.match(brief, /step=done result="/)
    assert.match(brief, /^After every step, post exactly one status line/m)
    assert.doesNotMatch(brief, /Repo folder|Issue:|pr=<n>|head=|verdict=|merge/i)
  })
})

describe('a code workflow, unchanged by typed tasks', () => {
  it('keeps its issue, folder, code fields and Ready to merge, and asks for no done', () => {
    const issue = {
      repo: 'acme/api',
      number: 7,
      title: 'Bug',
      url: 'https://github.com/acme/api/issues/7'
    }
    const { run } = startRun(store(), { issue, workflowId: 'bugfix', folder: '/code/api', now: 0 })
    const brief = stretchBrief({ ...run, brief: briefFor(run) }, stretchesOf(run, []), 0)
    assert.match(brief, /Repo folder: \/code\/api/)
    assert.match(brief, /pr=<n> head=<sha>/)
    assert.match(brief, /Stop at Ready to merge/)
    assert.match(brief, /^After every check, post exactly one status line/m)
    assert.doesNotMatch(brief, /result="/)
  })
})

describe('a run that reports done', () => {
  const sent = () =>
    markSent(
      startTask(store(), TASK).store,
      { issue: 'task#10', startedAt: new Date(36).toISOString() },
      0
    ).runs[0]
  const DONE = '[run task#10@10] step=done result="Provider B: cheapest with the limits we need."'

  it('reads the result from the status line', () => {
    const status = parseStatusLine(DONE, runSteps(sent()))
    assert.equal(status.step, 'done')
    assert.equal(status.result, 'Provider B: cheapest with the limits we need.')
  })

  it('never takes merged from a task, nor done from a run on an issue', () => {
    const task = sent()
    const merged = runStatus(task, { writer: ['[run task#10@10] step=merged pr=1'] }, 'default')
    assert.equal(merged.state, 'unclear')
    const issue = {
      repo: 'acme/api',
      number: 7,
      title: 'Bug',
      url: 'https://github.com/acme/api/issues/7'
    }
    const code = markSent(
      startRun(store(), { issue, workflowId: 'bugfix', folder: '/code/api', now: 0 }).store,
      { issue: 'acme/api#7', startedAt: new Date(0).toISOString() },
      0
    ).runs[0]
    const done = runStatus(code, { t3: ['[run acme/api#7@0] step=done result="x"'] }, 'default')
    assert.equal(done.state, 'unclear')
    assert.deepEqual(finishedRuns({ [code.issue]: done }, [code]), [])
  })

  it('takes a result with done, or with a step that passed, never with a NO or a waiting step', () => {
    const steps = ['dig', 'needs-you', 'ready', 'done']
    assert.equal(parseStatusLine('[run task#10@10] step=dig result="x"', steps).result, 'x')
    assert.equal(parseStatusLine('[run task#10@10] step=done result="x"', steps).result, 'x')
    for (const line of [
      '[run task#10@10] step=dig verdict=NO/YES result="x"',
      '[run task#10@10] step=needs-you reason="r" result="x"',
      '[run task#10@10] step=ready result="x"'
    ])
      assert.equal(parseStatusLine(line, steps).unclear, true, line)
  })

  it('ends the run: it outranks other lines, shows Done, and every block is done', () => {
    const run = sent()
    const status = runStatus(
      run,
      { writer: ['[run task#10@10] step=dig round=2', DONE] },
      'default'
    )
    assert.equal(status.step, 'done')
    assert.deepEqual(runChip(run, status), { label: 'Done', tone: 'ok' })
    assert.deepEqual(Object.values(pipelineProgress(run.workflow, status)), ['done', 'done'])
    assert.deepEqual(
      finishedRuns({ [run.issue]: { ...status, startedAt: run.startedAt } }, [run]).map(
        (finished) => finished.run
      ),
      ['task#10']
    )
  })

  it('leaves the list with its result kept, newest first, and the other task carries on', () => {
    let state = startTask(store(), TASK).store
    state = startTask(state, { ...TASK, text: 'Second', now: 72 }).store
    const after = finishRun(
      state,
      { issue: 'task#10', startedAt: new Date(36).toISOString() },
      { result: 'Provider B.' },
      1000
    )
    assert.deepEqual(
      after.runs.map((run) => [run.issue, run.state]),
      [['task#20', 'running']]
    )
    assert.deepEqual(after.finished[0], {
      issue: 'task#10',
      title: 'Compare three hosting providers for the website.',
      workflowId: 'research',
      result: 'Provider B.',
      url: null,
      pr: null,
      at: new Date(1000).toISOString(),
      seenAt: null
    })
  })

  it('waits for you to look at it, then is seen and stays on the Done list', () => {
    const state = startTask(store(), TASK).store
    const after = finishRun(
      state,
      { issue: 'task#10', startedAt: new Date(36).toISOString() },
      { result: 'Provider B.' },
      1000
    )
    const entry = after.finished[0]
    assert.equal(isUnseen(entry), true)
    const seen = markSeen(after, entry.issue, entry.at, 2000)
    assert.equal(seen.finished[0].seenAt, new Date(2000).toISOString())
    assert.equal(isUnseen(seen.finished[0]), false)
    assert.equal(seen.finished.length, 1)
  })

  it('marks only the finish you opened, and keeps the first time you looked', () => {
    const at = (ms) => new Date(ms).toISOString()
    const twice = {
      ...store(),
      finished: [
        { ...finishedEntry('task#10'), at: at(2000), seenAt: null },
        { ...finishedEntry('task#10'), at: at(1000), seenAt: null }
      ]
    }
    const once = markSeen(twice, 'task#10', at(2000), 3000)
    assert.deepEqual(
      once.finished.map((entry) => entry.seenAt),
      [at(3000), null]
    )
    assert.equal(markSeen(once, 'task#10', at(2000), 4000).finished[0].seenAt, at(3000))
  })

  it('counts a result kept from before seen marks as seen', () => {
    assert.equal(isUnseen(finishedEntry('task#10')), false)
  })

  it('keeps the 200 newest results only', () => {
    const many = {
      ...store(),
      finished: Array.from({ length: 200 }, (_, n) => ({
        issue: `task#old${n}`,
        title: 'old',
        workflowId: 'research',
        result: 'r',
        at: new Date(0).toISOString()
      }))
    }
    const state = startTask(many, TASK).store
    const after = finishRun(
      state,
      { issue: 'task#10', startedAt: new Date(36).toISOString() },
      { result: 'new' },
      1000
    )
    assert.equal(after.finished.length, 200)
    assert.equal(after.finished[0].issue, 'task#10')
  })
})

describe('the status routine for a typed task', () => {
  it('names the task, not an issue or folder', async () => {
    const calls = []
    const engine = {
      http: async (request) => {
        calls.push(request)
        return request.method ? { id: 'job-1' } : []
      }
    }
    const run = markSent(
      startTask(store(), TASK).store,
      { issue: 'task#10', startedAt: new Date(36).toISOString() },
      0
    ).runs[0]
    await syncStatusRoutine(engine, 'writer', [run])
    const { prompt } = calls.find((call) => call.method === 'POST').body
    assert.match(prompt, new RegExp(`\\[run ${runTag(run)}\\]`))
    assert.match(prompt, /Task: Compare three hosting providers/)
    assert.doesNotMatch(prompt, /Repo folder|Issue:/)
  })
})

describe('Start a typed task from the page', () => {
  const handlers = () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'wf-task-'))
    writeStore(dataDir, store())
    const found = {}
    activate({ dataDir, handle: (name, fn) => (found[name] = fn), log: { info() {} } })
    return { found, dataDir }
  }

  it('stores the run and answers with the board', () => {
    const { found, dataDir } = handlers()
    const board = found['start-task']({
      workflowId: 'research',
      text: '  Write release notes  ',
      links: ['https://example.com/x', '  ']
    })
    assert.equal(board.runs[0].title, 'Write release notes')
    assert.deepEqual(readStore(dataDir).runs[0].links, ['https://example.com/x'])
  })

  const refused = [
    ['no text', { workflowId: 'research', text: '   ' }, /What should the bots do/],
    [
      'a link that is not a web address',
      { workflowId: 'research', text: 'x', links: ['file:///etc'] },
      /web address/
    ],
    [
      'too many links',
      { workflowId: 'research', text: 'x', links: Array(11).fill('https://a.b') },
      /at most 10/
    ]
  ]
  refused.forEach(([why, input, message]) =>
    it(`refuses ${why}`, () => {
      assert.throws(() => handlers().found['start-task'](input), message)
    })
  )

  it('records the result when the watcher finishes a done run, and shows it on the board', async () => {
    const { found } = handlers()
    found['start-task']({ workflowId: 'research', text: 'Write release notes' })
    const [{ issue, startedAt }] = found['workflows']().runs
    const board = await found['finish-run']({
      issue,
      startedAt,
      result: 'Notes in the PR description.'
    })
    assert.equal(board.finished[0].result, 'Notes in the PR description.')
  })

  it('keeps only screenshot paths and a well-formed verdict from what the page sends', async () => {
    const { found } = handlers()
    found['start-task']({ workflowId: 'research', text: 'Write release notes' })
    const [{ issue, startedAt }] = found['workflows']().runs
    const board = await found['finish-run']({
      issue,
      startedAt,
      result: 'Done.',
      shots: ['/tmp/a.png', '../etc/passwd', 'relative.png', 7],
      verdict: { okToMerge: 'yes', coversIssue: true },
      round: 0
    })
    assert.deepEqual(board.finished[0].shots, ['/tmp/a.png'])
    assert.equal(board.finished[0].verdict, undefined)
    assert.equal(board.finished[0].round, undefined)
  })
})

describe('answering a task only Talyx does', () => {
  it('sends the answer to Talyx', async () => {
    const sent = []
    globalThis.window = {
      talyxModuleHost: {
        chat: {
          bots: () => [{ id: 'default', name: 'Talyx', manager: true }],
          send: async (bot, text) => void sent.push([bot, text])
        }
      }
    }
    const solo = {
      ...RESEARCH,
      id: 'solo',
      blocks: [block('task', 'start-task'), block('dig', 'bot', null)]
    }
    const state = { ...store(), workflows: [solo] }
    const run = markSent(
      startTask(state, { ...TASK, workflowId: 'solo' }).store,
      { issue: 'task#10', startedAt: new Date(36).toISOString() },
      0
    ).runs[0]
    const bot = await answerBots(run, 'Looks good, go on.')
    assert.equal(bot.id, 'default')
    assert.equal(sent[0][0], 'default')
    delete globalThis.window
  })
})
