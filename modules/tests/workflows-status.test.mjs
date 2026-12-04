import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  FIXED_STEPS,
  latestStatus,
  parseStatusLine,
  pipelineProgress,
  runActivity,
  runChip,
  runShots,
  isShotPath,
  stepActivity,
  currentBlock,
  finishedStatus,
  freeLetter,
  shortWhen,
  startLabel,
  waitsOnYou
} from '../workflows/status.js'

const STEPS = ['plan', 'build', 'checking']
// What a run may report: its blocks and the fixed steps.
const ALL = [...STEPS, ...FIXED_STEPS]

describe('reading a status line', () => {
  it('reads every field of a full line', () => {
    assert.deepEqual(
      parseStatusLine('[run #57] step=checking round=2 pr=66 head=3f9c2ab verdict=NO/YES', ALL),
      {
        run: '#57',
        step: 'checking',
        unclear: false,
        round: 2,
        pr: 66,
        head: '3f9c2ab',
        verdict: { okToMerge: false, coversIssue: true }
      }
    )
  })

  for (const step of [...STEPS, ...FIXED_STEPS.filter((s) => s !== 'needs-you')])
    it(`reads step=${step}`, () => {
      assert.equal(parseStatusLine(`[run acme/api#12] step=${step}`, ALL).step, step)
    })

  it('reads step=needs-you with its quoted reason', () => {
    assert.deepEqual(
      parseStatusLine('[run #9] step=needs-you reason="merge-check used 3 rounds"', ALL),
      {
        run: '#9',
        step: 'needs-you',
        unclear: false,
        reason: 'merge-check used 3 rounds'
      }
    )
  })

  it('ignores a line that is not a status line', () => {
    assert.equal(parseStatusLine('Opened a T3 Code thread for #57.', ALL), null)
  })

  for (const [why, line] of [
    ['no step', '[run #57] round=2'],
    ['a step the workflow does not have', '[run #57] step=deploying'],
    ['an unknown field', '[run #57] step=plan colour=red'],
    ['a field twice', '[run #57] step=plan step=build'],
    ['a round that is not a number', '[run #57] step=plan round=two'],
    ['a malformed verdict', '[run #57] step=checking verdict=YES'],
    ['a head that is not a commit', '[run #57] step=checking head=main'],
    ['a reason on a step other than needs-you', '[run #57] step=plan reason="x"'],
    ['loose words after the fields', '[run #57] step=plan almost done']
  ])
    it(`given ${why}, marks the run's status unclear instead of guessing`, () => {
      assert.deepEqual(parseStatusLine(line, ALL), { run: '#57', unclear: true })
    })
})

describe("a run's status in T3 Tots's chat", () => {
  const chat = [
    '[run #57] step=plan',
    'Working on it.\n[run #57] step=build pr=66\n[run #12] step=plan',
    '[run #12] step=build'
  ]

  it('takes the newest line for the run', () => {
    assert.equal(latestStatus(chat, '#57', STEPS).step, 'build')
    assert.equal(latestStatus(chat, '#12', STEPS).step, 'build')
  })

  it('given no line for the run, finds none', () => {
    assert.equal(latestStatus(chat, '#99', STEPS), null)
  })

  it('given the newest line for the run is broken, is unclear even though an older one was fine', () => {
    assert.equal(latestStatus([...chat, '[run #57] step=bogus'], '#57', STEPS).unclear, true)
  })
})

describe('where each block of a run stands', () => {
  const blk = (id, kind) => ({
    id,
    kind,
    title: id,
    botId: null,
    instruction: '',
    maxRounds: null,
    passWhen: [],
    position: { x: 0, y: 0 }
  })
  const nxt = (from, to) => ({ from, to, when: 'next' })
  const workflow = {
    blocks: [
      blk('issue', 'start-github'),
      blk('build', 'thread'),
      blk('approve', 'approval'),
      blk('merge', 'merge')
    ],
    edges: [nxt('issue', 'build'), nxt('build', 'approve'), nxt('approve', 'merge')]
  }
  const known = (step) => ({ state: 'known', step })

  for (const [why, status, expected] of [
    ['a step of the pipeline', known('build'), ['done', 'current', 'next', 'next']],
    ['ready, on the Approval stop', known('ready'), ['done', 'done', 'current', 'next']],
    ['merged', known('merged'), ['done', 'done', 'done', 'done']],
    ['needs-you, which names no block', known('needs-you'), ['next', 'next', 'next', 'next']],
    ['waiting for a first line', { state: 'waiting' }, ['next', 'next', 'next', 'next']],
    ['unclear', { state: 'unclear' }, ['next', 'next', 'next', 'next']],
    ['no status yet', undefined, ['next', 'next', 'next', 'next']]
  ])
    it(`given ${why}, marks the blocks ${expected.join(', ')}`, () => {
      assert.deepEqual(Object.values(pipelineProgress(workflow, status)), expected)
    })

  it('lists every status line of the run, by bot name, broken ones as unclear, others ignored', () => {
    const run = { issue: 'acme/api#7', startedAt: new Date(0).toISOString(), workflow }
    const activity = runActivity(
      run,
      {
        't3-agent': [
          'hello\n[run acme/api#7@0] step=build round=1',
          '[run acme/api#7@0] step=nowhere',
          '[run acme/api#8@0] step=build'
        ],
        default: ['[run acme/api#7@0] step=ready pr=66 verdict=YES/YES']
      },
      { 't3-agent': 'T3 Tots', default: 'Talyx' }
    )
    assert.deepEqual(
      activity.map((entry) => [entry.bot, entry.status.unclear, entry.status.step ?? null]),
      [
        ['T3 Tots', false, 'build'],
        ['T3 Tots', true, null],
        ['Talyx', false, 'ready']
      ]
    )
    assert.equal(activity[2].line, '[run acme/api#7@0] step=ready pr=66 verdict=YES/YES')
  })

  it('lists a line a bot posted again, unchanged, once, even with other lines between', () => {
    const run = { issue: 'acme/api#7', startedAt: new Date(0).toISOString(), workflow }
    const same = '[run acme/api#7@0] step=build round=1 pr=66'
    const activity = runActivity(
      run,
      { 't3-agent': [same, same, `${same}\n${same}`, '[run acme/api#7@0] step=ready pr=66', same] },
      { 't3-agent': 'T3 Tots' }
    )
    assert.deepEqual(
      activity.map((entry) => entry.status.step),
      ['build', 'ready']
    )
  })
})

describe('a run in a few words', () => {
  const workflow = {
    blocks: [
      {
        id: 'issue',
        kind: 'start-github',
        title: '',
        botId: null,
        instruction: '',
        maxRounds: null,
        passWhen: [],
        position: { x: 0, y: 0 }
      },
      {
        id: 'check',
        kind: 'command',
        title: '/merge-check',
        botId: null,
        instruction: '',
        maxRounds: 3,
        passWhen: [],
        position: { x: 0, y: 0 }
      }
    ],
    edges: [{ from: 'issue', to: 'check', when: 'next' }]
  }
  const sent = { state: 'running', sentAt: 'x', workflow }
  const known = (fields) => ({ state: 'known', ...fields })

  for (const [why, run, status, chip] of [
    ['brief not sent', { ...sent, sentAt: null }, undefined, ['Brief not sent', 'idle']],
    ['not read yet', sent, undefined, ['Reading status…', 'idle']],
    ['waiting', sent, { state: 'waiting' }, ['Waiting for the first bot', 'idle']],
    ['unclear', sent, { state: 'unclear' }, ['Status unclear', 'problem']],
    ['on a block, round 1', sent, known({ step: 'check', round: 1 }), ['/merge-check', 'info']],
    [
      'on a block, round 2',
      sent,
      known({ step: 'check', round: 2 }),
      ['/merge-check · round 2', 'info']
    ],
    ['on an untitled block', sent, known({ step: 'issue' }), ['GitHub issue', 'info']],
    ['ready with a PR', sent, known({ step: 'ready', pr: 66 }), ['Ready to merge', 'ok']],
    // An Approval stop before any PR waits for your OK; there is nothing to merge yet.
    ['ready before a PR', sent, known({ step: 'ready' }), ['Waiting for your OK', 'ok']],
    ['needs-you', sent, known({ step: 'needs-you' }), ['Needs you', 'problem']],
    [
      'needs-you, answered',
      sent,
      known({ step: 'needs-you', answered: 1 }),
      ['Answered, waiting for the bot', 'info']
    ]
  ])
    it(`given ${why}, reads “${chip[0]}”`, () => {
      const { label, tone } = runChip(run, status)
      assert.deepEqual([label, tone], chip)
    })

  for (const [why, status, waits] of [
    ['ready to merge', known({ step: 'ready' }), true],
    ['needs you', known({ step: 'needs-you' }), true],
    ['needs you, and you answered', known({ step: 'needs-you', answered: 1 }), false],
    ['ready, and you answered', known({ step: 'ready', answered: 1 }), false],
    ['on a block', known({ step: 'check' }), false],
    ['waiting for a line', { state: 'waiting' }, false],
    ['not read yet', undefined, false]
  ])
    it(`given ${why}, ${waits ? 'waits' : 'does not wait'} on you`, () => {
      assert.equal(waitsOnYou(status), waits)
    })

  it('names the block a run is on, and none before its first line', () => {
    assert.equal(currentBlock(workflow, known({ step: 'check' })), 'check')
    assert.equal(currentBlock(workflow, { state: 'waiting' }), null)
  })
})

describe('the letter a new task gets in its workflow', () => {
  const lettered = (...letters) =>
    letters.map((letter, n) => ({ issue: `a#${n}`, workflowId: 'w', letter }))

  it('gives A to the first task', () => {
    assert.equal(freeLetter([], 'w'), 'A')
  })

  it('gives the next letter after the ones taken', () => {
    assert.equal(freeLetter(lettered('A', 'B'), 'w'), 'C')
  })

  it('gives back the lowest letter a finished task freed', () => {
    assert.equal(freeLetter(lettered('A', 'C'), 'w'), 'B')
  })

  it('counts only the tasks of the same workflow', () => {
    assert.equal(freeLetter(lettered('A'), 'other'), 'A')
  })

  it('goes on with A2 after Z', () => {
    const all = lettered(...Array.from({ length: 26 }, (_, n) => String.fromCharCode(65 + n)))
    assert.equal(freeLetter(all, 'w'), 'A2')
  })
})

describe('what happened in one step', () => {
  const line = (step, extra = {}) => ({
    bot: 'T3 Tots',
    line: '…',
    status: { step, unclear: false, ...extra }
  })
  const activity = [
    line('check', { round: 1 }),
    line('build'),
    line('check', { round: 2 }),
    { bot: 'T3 Tots', line: 'broken', status: { unclear: true } },
    line('ready'),
    line('merged')
  ]
  const block = (id, kind) => ({ id, kind })

  for (const [why, target, expected] of [
    [
      'a step lists only its own lines, oldest first',
      block('check', 'command'),
      ['check', 'check']
    ],
    ['the Approval stop lists the Ready to merge lines', block('approve', 'approval'), ['ready']],
    ['Merge PR lists the merged lines', block('merge', 'merge'), ['merged']],
    ['a step no bot has reported yet lists none', block('plan', 'bot'), []]
  ])
    it(why, () => {
      assert.deepEqual(
        stepActivity(activity, target).map((entry) => entry.status.step),
        expected
      )
    })

  it('given no activity yet, lists none', () => {
    assert.deepEqual(stepActivity(undefined, block('check', 'command')), [])
  })
})

describe('a finished task on the pipeline', () => {
  const block = (id, kind) => ({
    id,
    kind,
    title: '',
    botId: null,
    instruction: '',
    maxRounds: null,
    passWhen: [],
    position: { x: 0, y: 0 }
  })
  const workflow = {
    blocks: [block('issue', 'start-github'), block('build', 'thread'), block('merge', 'merge')],
    edges: [
      { from: 'issue', to: 'build', when: 'next' },
      { from: 'build', to: 'merge', when: 'next' }
    ]
  }

  for (const [why, entry] of [
    ['a merged issue', { result: null }],
    ['a typed task with its result', { result: 'Provider B.' }]
  ])
    it(`given ${why}, shows every step done`, () => {
      const progress = Object.values(pipelineProgress(workflow, finishedStatus(entry)))
      assert.deepEqual(progress, ['done', 'done', 'done'])
    })
})

describe('when a finished task ended, on its card', () => {
  const now = new Date(2026, 10, 10, 18, 0)

  it('gives the time for today', () => {
    const today = new Date(2026, 10, 10, 14, 46)
    assert.equal(
      shortWhen(today.toISOString(), now),
      new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(today)
    )
  })

  it('gives the day for an earlier one', () => {
    const before = new Date(2026, 10, 9, 23, 59)
    assert.equal(
      shortWhen(before.toISOString(), now),
      new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(before)
    )
  })
})

describe('the Start button', () => {
  for (const [count, label] of [
    [0, 'Start task'],
    [1, 'Start task'],
    [3, 'Start 3 tasks']
  ])
    it(`for ${count} reads “${label}”`, () => {
      assert.equal(startLabel(count), label)
    })
})

describe('the screenshots the bots name', () => {
  const steps = ['check', ...FIXED_STEPS]

  it('reads absolute image paths from shots="…", leaving out anything else', () => {
    const status = parseStatusLine(
      '[run acme/api#7@0] step=check shots="/tmp/a.png, /tmp/b.JPG,notes.txt,relative.png"',
      steps
    )
    assert.deepEqual(status.shots, ['/tmp/a.png', '/tmp/b.JPG'])
  })

  it('keeps every shot from the run’s activity, each once, when a later line names none', () => {
    const line = (shots) => ({ status: { unclear: false, step: 'check', shots } })
    const activity = [
      line(['/tmp/a.png']),
      line(undefined),
      line(['/tmp/a.png', '/tmp/b.png']),
      { status: { unclear: true } }
    ]
    assert.deepEqual(runShots(activity), ['/tmp/a.png', '/tmp/b.png'])
  })

  it('has none without activity', () => {
    assert.deepEqual(runShots(undefined), [])
  })

  for (const [path, ok] of [
    ['/tmp/a.png', true],
    ['/tmp/a.webp', true],
    ['/tmp/../etc/a.png', false],
    ['/tmp/a.app', false],
    ['a.png', false],
    [null, false]
  ])
    it(`given ${JSON.stringify(path)}, ${ok ? 'may' : 'may not'} open it`, () => {
      assert.equal(isShotPath(path), ok)
    })
})
