import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { builtDraft } from '../workflows/builder.js'
import { blankWorkflow } from '../workflows/editor.js'
import {
  TEST_MARK,
  commandOf,
  fallbackSample,
  judgeReply,
  newTestRun,
  nextStep,
  stepAction,
  testBrief,
  took,
  withStep
} from '../workflows/test-run.js'

const look = { shape: 'cube', hue: 1, faces: true }
const bots = [
  { id: 'default', name: 'Talyx', manager: true, look },
  { id: 'developer', name: 'Developer', manager: false, look }
]
const sample = {
  title: 'Login fails on Safari',
  body: 'Clicking Log in does nothing.',
  labels: ['bug']
}

const { draft } = builtDraft(
  {
    name: 'Fix and ship',
    merge: 'you-decide',
    blocks: [
      { id: 'issue', kind: 'start-github', title: 'GitHub issue' },
      { id: 'fix', kind: 'bot', title: 'Developer', botId: 'Developer' },
      { id: 'review', kind: 'bot', title: 'Review', botId: 'Developer', maxRounds: 2 },
      { id: 'tests', kind: 'command', title: 'Run tests', instruction: 'npm test' },
      { id: 'check', kind: 'command', title: 'Merge check', instruction: '/merge-check' },
      { id: 'approve', kind: 'approval', title: 'Approval stop' },
      { id: 'merge', kind: 'merge', title: 'Merge PR' }
    ],
    edges: [
      { from: 'issue', to: 'fix', when: 'next' },
      { from: 'fix', to: 'review', when: 'next' },
      { from: 'review', to: 'tests', when: 'next' },
      { from: 'review', to: 'fix', when: 'no' },
      { from: 'tests', to: 'check', when: 'next' },
      { from: 'check', to: 'approve', when: 'next' },
      { from: 'approve', to: 'merge', when: 'next' }
    ]
  },
  { base: blankWorkflow(), bots }
)
const block = (/** @type {string} */ id) =>
  /** @type {import('../workflows/workflow.js').Block} */ (
    draft.blocks.find((one) => one.id === id)
  )
const run = newTestRun({ draft, sample, n: 1, now: 1_700_000_000_000 })

describe('a test run on sample data', () => {
  it('should start with every step of the pipeline waiting, under a test ref', () => {
    assert.equal(run.ref, 'test#0')
    assert.match(run.tag, /^test#0@[0-9a-z]+$/)
    assert.deepEqual(
      run.steps.map((step) => [step.blockId, step.state]),
      draft.blocks.map((one) => [one.id, 'waiting'])
    )
  })

  it('should number later runs of the request with their own ref', () => {
    assert.equal(newTestRun({ draft, sample, n: 3, now: 1 }).ref, 'test#2')
  })

  /** @type {[string, string][]} */
  const actions = [
    ['issue', 'start'],
    ['fix', 'bot'],
    ['tests', 'command'],
    ['check', 'simulated'],
    ['approve', 'simulated'],
    ['merge', 'simulated']
  ]
  for (const [id, action] of actions)
    it(`should ${action === 'simulated' ? 'simulate' : 'run'} ${id} as ${action}`, () => {
      assert.equal(stepAction(block(id)), action)
    })

  it('should run only a shell command, never a bot’s slash command', () => {
    assert.equal(commandOf(block('tests')), 'npm test')
    assert.equal(commandOf(block('check')), null)
  })

  it('should make up a sample from the start when Talyx gave none', () => {
    assert.match(fallbackSample(draft).title, /A sample issue for Fix and ship/)
  })
})

describe('the brief a bot gets in a test', () => {
  const brief = testBrief({ draft, block: block('review'), run, round: 2, before: 'fixed it' })

  it('should open with the test header and its rules, then the brief for the sample', () => {
    const lines = brief.split('\n')
    assert.equal(lines[0], TEST_MARK)
    assert.match(brief, /Do not push, and do not open, comment on or merge any PR or issue/)
    assert.match(brief, /has no repo, code or app/)
    assert.match(brief, /write what you would send or do instead, and count the step as done/)
    assert.match(
      brief,
      /\[Workflows brief\]\nStart a Workflows task for test#0: "Login fails on Safari"/
    )
    assert.match(brief, /Issue \(sample, not real\):/)
  })

  it('should give the bot only its step, its round and the status line to post', () => {
    assert.match(brief, /Your step: review, round 2\./)
    assert.match(brief, /What the step before yours made:\nfixed it/)
    assert.ok(brief.includes(`[run ${run.tag}] step=review round=2`))
  })
})

describe("judging a bot's reply in a test", () => {
  const judge = (/** @type {string} */ id, /** @type {string} */ text, error = null) =>
    judgeReply({ draft, block: block(id), run, reply: { text, error } })

  it('should pass a step whose status line names it, keeping the line out of the output', () => {
    const result = judge('fix', `Fixed the handler.\n[run ${run.tag}] step=fix round=1`)
    assert.equal(result.state, 'passed')
    assert.equal(result.output, 'Fixed the handler.')
    assert.deepEqual(result.lines, [`[run ${run.tag}] step=fix round=1`])
    assert.equal(result.fields.round, '1')
  })

  it('should read a status line wrapped in a code span', () => {
    assert.equal(judge('fix', `\`[run ${run.tag}] step=fix round=1\``).state, 'passed')
  })

  /** @type {[string, string, string, string | null, RegExp][]} */
  const failures = [
    [
      'a failed reply',
      'fix',
      'partial',
      'The model is down',
      /The reply failed: The model is down/
    ],
    ['no status line', 'fix', 'Done, I think.', null, /No status line/],
    [
      'a status line of an earlier test run',
      'fix',
      '[run test#0@zzzz] step=fix round=1',
      null,
      /No status line/
    ],
    [
      'needs-you',
      'fix',
      `[run ${run.tag}] step=needs-you reason="No repo to work in"`,
      null,
      /No repo to work in/
    ],
    [
      'a check with no verdict',
      'review',
      `Looks right. Rename submitNow.\n[run ${run.tag}] step=review round=1`,
      null,
      /No verdict found/
    ]
  ]
  for (const [name, id, text, error, reason] of failures)
    it(`should fail a step on ${name}`, () => {
      const result = judge(id, text, error)
      assert.equal(result.state, 'failed')
      assert.match(String(result.reason), reason)
    })

  it('should show what a check found next to what it looks for', () => {
    const { checks } = judge('review', `Looks right.\n[run ${run.tag}] step=review round=1`)
    assert.deepEqual(checks[1], {
      check: 'Review answers YES',
      expected: 'VERDICT: YES or VERDICT: NO',
      found: 'No verdict line',
      passed: false
    })
  })

  it('should read the last verdict a check gives', () => {
    const result = judge(
      'review',
      `VERDICT: NO\nOn second look,\nverdict: yes\n[run ${run.tag}] step=review round=1`
    )
    assert.equal(result.state, 'passed')
    assert.equal(result.verdict, 'YES')
  })
})

describe('where a test run goes next', () => {
  it('should go on along the next line', () => {
    assert.deepEqual(nextStep({ draft, block: block('fix'), verdict: null, round: 1 }), {
      to: 'review',
      round: 1
    })
  })

  it('should go back on a NO while rounds are left, one round on', () => {
    assert.deepEqual(nextStep({ draft, block: block('review'), verdict: 'NO', round: 1 }), {
      to: 'fix',
      round: 2
    })
  })

  it('should stop a NO with no rounds left', () => {
    assert.deepEqual(nextStep({ draft, block: block('review'), verdict: 'NO', round: 2 }), {
      outOfRounds: true
    })
  })

  it('should end after the last block', () => {
    assert.deepEqual(nextStep({ draft, block: block('merge'), verdict: null, round: 1 }), {
      to: null,
      round: 1
    })
  })

  it('should change one step and leave the others', () => {
    const changed = withStep(run, 'fix', { state: 'running' })
    assert.equal(changed.steps[1].state, 'running')
    assert.equal(changed.steps[2].state, 'waiting')
    assert.equal(run.steps[1].state, 'waiting')
  })
})

describe('how long a step took', () => {
  /** @type {[number, string][]} */
  const times = [
    [412, '412ms'],
    [48_100, '48.1s'],
    [87_000, '1m 27s'],
    [62_000, '1m 02s']
  ]
  for (const [ms, shown] of times)
    it(`should show ${ms}ms as ${shown}`, () => assert.equal(took(0, ms), shown))

  it('should show nothing for a step not finished', () => assert.equal(took(5, null), ''))
})
