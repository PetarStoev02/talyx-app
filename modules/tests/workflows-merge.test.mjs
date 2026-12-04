import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  GitHubError,
  acceptanceCriteria,
  evidenceShots,
  pullCriteria,
  viewPull
} from '../workflows/github.js'
import { askBotToMerge, mergeBlocker } from '../workflows/live.js'
import { markSent, startRun } from '../workflows/runs.js'
import { runStatus } from '../workflows/status.js'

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
    block('build', 'thread', { botId: 'T3 Tots' }),
    block('approve', 'approval'),
    block('merge', 'merge')
  ],
  edges: [next('issue', 'build'), next('build', 'approve'), next('approve', 'merge')]
}
const sentRun = () => {
  const { store } = startRun(
    { workflows: [SHIP], repos: [], runs: [] },
    {
      issue: {
        repo: 'acme/api',
        number: 7,
        title: 'Issue 7',
        url: 'https://github.com/acme/api/issues/7'
      },
      workflowId: 'ship',
      folder: '/code/api',
      now: 0
    }
  )
  return markSent(store, { issue: 'acme/api#7', startedAt: new Date(0).toISOString() }, 0).runs[0]
}
const READY = '[run acme/api#7@0] step=ready round=2 pr=66 head=3f9c2ab verdict=YES/YES'

describe('a run at Ready to merge', () => {
  it('reads Ready to merge with both verdicts, the PR and its head from the status line', () => {
    const status = runStatus(sentRun(), { 't3-tots': [READY] }, 'default')
    assert.deepEqual(
      { step: status.step, pr: status.pr, head: status.head, verdict: status.verdict },
      { step: 'ready', pr: 66, head: '3f9c2ab', verdict: { okToMerge: true, coversIssue: true } }
    )
  })

  it('reads the PR’s evidence, head and checks with gh', async () => {
    const calls = []
    const runGh = async (args) => (
      calls.push(args),
      JSON.stringify({
        number: 66,
        title: 'feat: x',
        body: '| Criterion | Evidence |',
        url: 'https://github.com/acme/api/pull/66',
        state: 'OPEN',
        headRefOid: '3f9c2ab',
        author: { login: 'petar' },
        isCrossRepository: false,
        closingIssuesReferences: [
          { number: 7, repository: { name: 'api', owner: { login: 'acme' } } }
        ],
        statusCheckRollup: [
          { status: 'COMPLETED', conclusion: 'SUCCESS' },
          { status: 'COMPLETED', conclusion: 'FAILURE' },
          { status: 'IN_PROGRESS', conclusion: '' },
          { state: 'SUCCESS' }
        ]
      })
    )
    const pull = await viewPull(runGh, { repo: 'acme/api', number: 66 })
    assert.deepEqual(calls[0].slice(0, 5), ['pr', 'view', '66', '--repo', 'acme/api'])
    assert.deepEqual(pull.checks, { passed: 2, failed: 1, pending: 1 })
    assert.equal(pull.body, '| Criterion | Evidence |')
    assert.deepEqual(
      { author: pull.author, fork: pull.fork, closes: pull.closes },
      { author: 'petar', fork: false, closes: ['acme/api#7'] }
    )
  })

  for (const input of [{ repo: 'acme/api; rm', number: 1 }, { repo: 'acme/api', number: 0 }, null])
    it(`refuses the PR ${JSON.stringify(input)} without running gh`, async () => {
      await assert.rejects(
        viewPull(async () => assert.fail('gh ran'), input),
        GitHubError
      )
    })
})

describe('the issue’s acceptance criteria', () => {
  it('reads the task list under the Acceptance criteria heading, ticked or not', () => {
    const body = [
      'Some intro',
      '- [ ] not a criterion',
      '**Acceptance criteria**',
      '- [ ] The inbox lists issues',
      '- [x] gh missing shows a message',
      '',
      '**Open questions**',
      '- [ ] not this either'
    ].join('\n')
    assert.deepEqual(acceptanceCriteria(body), [
      { text: 'The inbox lists issues', done: false },
      { text: 'gh missing shows a message', done: true }
    ])
  })

  it('given a sentence that mentions the criteria before the heading, still reads the heading', () => {
    const body =
      'See the acceptance criteria below.\n\n## Acceptance criteria\n- [ ] one\n- [x] two'
    assert.deepEqual(
      acceptanceCriteria(body).map((criterion) => criterion.text),
      ['one', 'two']
    )
  })

  it('given no such heading, reads every task in the issue', () => {
    assert.deepEqual(acceptanceCriteria('## Done when\n* [ ] It works'), [
      { text: 'It works', done: false }
    ])
  })

  for (const body of ['', null, 'No tasks at all'])
    it(`given ${JSON.stringify(body)}, finds none`, () => {
      assert.deepEqual(acceptanceCriteria(body), [])
    })
})

describe('the criteria the bots tick in the PR', () => {
  it('reads the ticked task list under the PR’s Acceptance criteria heading', () => {
    const body = [
      'Closes acme/api#7',
      '- [ ] a task that is not a criterion',
      '## Acceptance criteria',
      '- [x] The inbox lists issues',
      '- [ ] gh missing shows a message',
      '## How it was tested'
    ].join('\n')
    assert.deepEqual(pullCriteria(body), [
      { text: 'The inbox lists issues', done: true },
      { text: 'gh missing shows a message', done: false }
    ])
  })

  for (const body of ['', null, 'Closes acme/api#7\n- [x] a task', '## Acceptance criteria\nnone'])
    it(`given ${JSON.stringify(body)}, has none, so the issue’s stand`, () => {
      assert.equal(pullCriteria(body), null)
    })
})

describe('when the bot may be asked to merge', () => {
  const run = { issue: 'acme/api#7' }
  const open = (extra = {}) => ({
    state: 'ready',
    value: {
      number: 66,
      state: 'OPEN',
      head: '3f9c2abdeadbeef',
      checks: { passed: 3, failed: 0, pending: 0 },
      fork: false,
      closes: ['acme/api#7'],
      ...extra
    }
  })
  const checked = { step: 'ready', pr: 66, head: '3f9c2ab' }

  it('given an open PR for the issue, on the head the bots checked, with green checks, may', () => {
    assert.equal(mergeBlocker(open(), checked, run), null)
  })

  it('given a repo with no checks at all, may', () => {
    assert.equal(
      mergeBlocker(open({ checks: { passed: 0, failed: 0, pending: 0 } }), checked, run),
      null
    )
  })

  it('given GitHub writes the repo in another case, still knows the issue', () => {
    assert.equal(mergeBlocker(open({ closes: ['Acme/API#7'] }), checked, run), null)
  })

  for (const [why, pull, reason, status = checked] of [
    ['the PR is still being read', { state: 'loading' }, /Reading the PR/],
    ['GitHub could not be read', { state: 'failed', message: 'x' }, /could not be read/],
    ['the PR is already merged', open({ state: 'MERGED' }), /PR #66 is merged/],
    ['the PR is closed', open({ state: 'CLOSED' }), /PR #66 is closed/],
    ['the PR comes from a fork', open({ fork: true }), /comes from a fork/],
    ['the PR closes another issue', open({ closes: ['acme/api#8'] }), /does not close acme\/api#7/],
    ['the PR closes no issue', open({ closes: [] }), /does not close acme\/api#7/],
    [
      'the PR has new commits',
      open({ head: '9999999aaaa' }),
      /new commits since the bots checked 3f9c2ab/
    ],
    ['the bots named no commit', open(), /did not say which commit/, { step: 'ready', pr: 66 }],
    [
      'a check failed',
      open({ checks: { passed: 2, failed: 1, pending: 0 } }),
      /1 check failed on GitHub/
    ],
    [
      'checks are still running',
      open({ checks: { passed: 1, failed: 0, pending: 2 } }),
      /2 checks still running on GitHub/
    ]
  ])
    it(`given ${why}, may not, and says why`, () => {
      assert.match(mergeBlocker(pull, status, run), reason)
    })
})

describe('Let T3 Tots merge', () => {
  let sent

  beforeEach(() => {
    sent = []
    globalThis.window = {
      talyxModuleHost: {
        chat: {
          bots: () => [
            { id: 'default', name: 'Talyx', manager: true },
            { id: 't3-agent', name: 'T3 Tots', manager: false }
          ],
          send: async (bot, text) => void sent.push([bot, text])
        }
      }
    }
  })
  afterEach(() => delete globalThis.window)

  const ready = { step: 'ready', pr: 66, head: '3f9c2ab' }
  const HEAD = '3f9c2ab' + '0'.repeat(33)

  it('asks the bot doing the run to merge the PR, close the issue and report merged', async () => {
    const bot = await askBotToMerge(sentRun(), ready, HEAD)
    assert.equal(bot.name, 'T3 Tots')
    assert.equal(sent.length, 1)
    const [to, text] = sent[0]
    assert.equal(to, 't3-agent')
    assert.match(text, /Merge PR #66 in acme\/api/)
    assert.match(text, /issue #7 is closed/)
    assert.match(text, /--match-head-commit 3f9c2ab0{33}$/m)
    assert.match(text, /\[run acme\/api#7@0\] step=merged pr=66/)
  })

  it('prefers the bot named on the Merge PR block', async () => {
    window.talyxModuleHost.chat.bots = () => [
      { id: 'default', name: 'Talyx', manager: true },
      { id: 't3-agent', name: 'T3 Tots', manager: false },
      { id: 'merger', name: 'Merger', manager: false }
    ]
    const run = sentRun()
    run.workflow = {
      ...run.workflow,
      blocks: run.workflow.blocks.map((b) => (b.kind === 'merge' ? { ...b, botId: 'merger' } : b))
    }
    await askBotToMerge(run, ready, HEAD)
    assert.equal(sent[0][0], 'merger')
  })

  it('given two bots and an unnamed Merge PR block, asks the bot of the last steps, whose merged ends the run', async () => {
    window.talyxModuleHost.chat.bots = () => [
      { id: 'default', name: 'Talyx', manager: true },
      { id: 't3-agent', name: 'T3 Tots', manager: false },
      { id: 'reviewer', name: 'Reviewer', manager: false }
    ]
    const run = sentRun()
    const blocks = [
      ...run.workflow.blocks.slice(0, 2),
      block('review', 'thread', { botId: 'Reviewer' }),
      ...run.workflow.blocks.slice(2)
    ]
    const ids = blocks.map((b) => b.id)
    run.workflow = { ...run.workflow, blocks, edges: ids.slice(1).map((id, i) => next(ids[i], id)) }
    await askBotToMerge(run, ready, HEAD)
    assert.equal(sent[0][0], 'reviewer')
  })

  for (const [why, status] of [
    ['still checking', { step: 'build', pr: 66 }],
    ['ready without a PR', { step: 'ready' }],
    ['with no status yet', undefined]
  ])
    it(`refuses a run ${why}, sending nothing`, async () => {
      await assert.rejects(askBotToMerge(sentRun(), status, HEAD), /not ready to merge/)
      assert.deepEqual(sent, [])
    })

  it('refuses without the full head SHA GitHub reports, sending nothing', async () => {
    await assert.rejects(askBotToMerge(sentRun(), ready, '3f9c2ab'), /not ready to merge/)
    assert.deepEqual(sent, [])
  })

  it('given none of the workflow’s bots, says no one can merge', async () => {
    window.talyxModuleHost.chat.bots = () => [{ id: 'default', name: 'Talyx', manager: true }]
    await assert.rejects(askBotToMerge(sentRun(), ready, HEAD), /no one can merge/)
  })

  it('given a Talyx that cannot send for modules, says to merge on GitHub', async () => {
    delete window.talyxModuleHost.chat
    await assert.rejects(askBotToMerge(sentRun(), ready, HEAD), /Merge on GitHub/)
  })
})

describe('the browser evidence in a PR', () => {
  it('lists Markdown images and GitHub’s <img> uploads in order, https only', () => {
    const body = [
      '![before restart](https://example.com/a.png)',
      '<img width="400" alt="after restart" src="https://github.com/user-attachments/assets/b">',
      '![local](file:///etc/passwd)',
      '![no alt](https://example.com/c.png "title")'
    ].join('\n')
    assert.deepEqual(evidenceShots(body), [
      { alt: 'before restart', url: 'https://example.com/a.png' },
      { alt: 'after restart', url: 'https://github.com/user-attachments/assets/b' },
      { alt: 'no alt', url: 'https://example.com/c.png' }
    ])
  })

  for (const body of ['', null, 'No pictures here'])
    it(`given ${JSON.stringify(body)}, finds none`, () => {
      assert.deepEqual(evidenceShots(body), [])
    })
})
