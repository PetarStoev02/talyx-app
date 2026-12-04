import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  BUILD_MARK,
  buildBrief,
  builtDraft,
  draftChanges,
  editedBlocks,
  fixBrief,
  laidOut,
  runsBrief,
  phaseFrames,
  readPlan
} from '../workflows/builder.js'
import { WorkflowError, blankWorkflow } from '../workflows/editor.js'
import { workflowProblems } from '../workflows/workflow.js'

const look = { shape: 'cube', hue: 1, faces: true }
const bots = [
  { id: 'default', name: 'Talyx', manager: true, look },
  { id: 'developer', name: 'Developer', manager: false, look },
  { id: 'code-reviewer', name: 'Code Reviewer', manager: false, look }
]

/** The workflow of the issue's mockups, as Talyx writes it. */
function fixAndShip() {
  return {
    name: 'Fix and ship',
    merge: 'you-decide',
    sample: { title: 'Login button does nothing on Safari', body: 'Steps…', labels: ['bug'] },
    blocks: [
      { id: 'issue', kind: 'start-github', title: 'GitHub issue', phase: 'Intake' },
      { id: 'fix', kind: 'bot', title: 'Developer', botId: 'Developer', phase: 'Build' },
      {
        id: 'review',
        kind: 'bot',
        title: 'Code Reviewer',
        botId: 'Developer',
        phase: 'Check',
        instruction: 'Review the PR against the issue.',
        maxRounds: 3
      },
      { id: 'tests', kind: 'command', title: 'Run tests', phase: 'Check', instruction: 'npm test' },
      { id: 'approve', kind: 'approval', title: 'Approval stop', phase: 'Ship' },
      { id: 'merge', kind: 'merge', title: 'Merge PR', phase: 'Ship' }
    ],
    edges: [
      { from: 'issue', to: 'fix', when: 'next' },
      { from: 'fix', to: 'review', when: 'next' },
      { from: 'review', to: 'tests', when: 'next' },
      { from: 'review', to: 'fix', when: 'no' },
      { from: 'tests', to: 'approve', when: 'next' },
      { from: 'approve', to: 'merge', when: 'next' }
    ]
  }
}

const answer = (json = fixAndShip()) =>
  [
    'Here is the plan: 6 blocks in 4 phases.',
    '- **Intake**: a GitHub issue with the bug label starts a task.',
    '- **Build**: Developer fixes it.',
    '- **Check**: Code Reviewer answers YES or NO, then tests run.',
    '- **Ship**: an approval stop waits for you, then Merge PR.',
    '',
    '```workflow-draft',
    JSON.stringify(json, null, 2),
    '```'
  ].join('\n')

const base = { ...blankWorkflow(), look: { shape: 'cube', hue: 2 } }

describe('the builder brief', () => {
  it('should open with the marker, then the request, the roster and the draft as JSON', () => {
    const brief = buildBrief({
      request: 'When an issue gets the bug label,\nDeveloper fixes it',
      draft: { ...base, name: 'Fix and ship' },
      bots
    })
    const lines = brief.split('\n')
    assert.equal(lines[0], BUILD_MARK)
    assert.equal(lines[1], 'Workflow: Fix and ship.')
    assert.equal(lines[2], 'Request: When an issue gets the bug label, Developer fixes it')
    assert.match(brief, /- Code Reviewer\n/)
    assert.match(brief, /```workflow-draft/)
    assert.match(brief, /"blocks": \[\]/)
  })

  it('should leave the workflow line out for a new workflow with no name yet', () => {
    const lines = buildBrief({ request: 'x', draft: base, bots }).split('\n')
    assert.equal(lines[1], 'Request: x')
  })

  it('should give a fix the failed step, why, its input and output, and the draft', () => {
    const { draft } = builtDraft(fixAndShip(), { base, bots })
    const block = draft.blocks[2]
    const brief = fixBrief({
      draft,
      bots,
      block,
      input: 'brief',
      output: 'Looks fine.',
      reason: 'No verdict found',
      attempt: 1
    })
    assert.equal(brief.split('\n')[0], BUILD_MARK)
    assert.match(brief, /Request: fix “Code Reviewer”, which failed test run 1: No verdict found/)
    assert.match(brief, /> Looks fine\./)
    assert.match(brief, /Never change a\nbot's own settings/)
  })
})

describe('asking Talyx from the Tasks screen', () => {
  const { draft } = builtDraft(fixAndShip(), { base, bots })
  const ask = (/** @type {{ ref: string, title: string, line: string | null }[]} */ tasks) =>
    runsBrief({ request: 'Why is acme/web#128 stuck?', draft, bots, tasks })

  it('should give Talyx the question, each running task with its newest line, and the workflow', () => {
    const brief = ask([
      {
        ref: 'acme/web#128',
        title: 'Login fails',
        line: '[run acme/web#128@k1] step=review round=2'
      },
      { ref: 'acme/web#130', title: 'Typo', line: null }
    ])
    assert.equal(brief.split('\n')[0], BUILD_MARK)
    assert.match(brief, /Request: Why is acme\/web#128 stuck\?/)
    assert.match(
      brief,
      /- acme\/web#128 "Login fails": \[run acme\/web#128@k1\] step=review round=2/
    )
    assert.match(brief, /- acme\/web#130 "Typo": no status yet/)
    assert.match(brief, /it is a\nchange: answer with the plan and the whole changed draft/)
    assert.match(brief, /"name": "Fix and ship"/)
  })

  it('should say so when no task is running', () => {
    assert.match(ask([]), /No task is running now\./)
  })
})

describe("reading Talyx's answer", () => {
  it('should read the phases, the blocks and the whole JSON once the answer ends', () => {
    const plan = readPlan(answer())
    assert.deepEqual(plan.phases, ['Intake', 'Build', 'Check', 'Ship'])
    assert.equal(plan.blocks.length, 6)
    assert.deepEqual(/** @type {any} */ (plan.json).name, 'Fix and ship')
    assert.equal(plan.error, null)
    assert.doesNotMatch(plan.prose, /workflow-draft/)
  })

  it('should give the phases and the blocks that arrived whole while the answer streams', () => {
    const text = answer()
    const cut = text.indexOf('"id": "review"')
    const plan = readPlan(text.slice(0, cut))
    assert.deepEqual(plan.phases, ['Intake', 'Build', 'Check', 'Ship'])
    assert.deepEqual(
      plan.blocks.map((block) => block.id),
      ['issue', 'fix']
    )
    assert.equal(plan.json, undefined)
  })

  it('should give only the phases named so far before the JSON starts', () => {
    const text = answer()
    const plan = readPlan(text.slice(0, text.indexOf('- **Check**')))
    assert.deepEqual(plan.phases, ['Intake', 'Build'])
    assert.deepEqual(plan.blocks, [])
  })

  it('should keep a brace inside a quoted instruction from ending a block', () => {
    const json = fixAndShip()
    json.blocks[1] = { ...json.blocks[1], instruction: 'Use { and } freely, and "quotes"' }
    const text = answer(json)
    const plan = readPlan(text.slice(0, text.indexOf('"id": "review"')))
    assert.equal(plan.blocks[1].instruction, 'Use { and } freely, and "quotes"')
  })

  it('should say why a closed JSON block does not parse', () => {
    const plan = readPlan('- **Intake**: x\n```workflow-draft\n{ "blocks": [ }\n```')
    assert.match(String(plan.error), /not valid JSON/)
    assert.equal(plan.json, undefined)
  })

  it('should read a plain answer with no JSON block as prose only', () => {
    const plan = readPlan('There is no Designer bot. Shall I use Developer?')
    assert.deepEqual(plan, {
      phases: [],
      blocks: [],
      json: undefined,
      error: null,
      prose: 'There is no Designer bot. Shall I use Developer?'
    })
  })
})

describe("checking Talyx's draft", () => {
  it('should make a workflow that can run, with its sample, keeping the look', () => {
    const { draft, sample } = builtDraft(fixAndShip(), { base, bots })
    assert.deepEqual(workflowProblems(draft), [])
    assert.deepEqual(draft.look, base.look)
    assert.equal(draft.id, null)
    assert.equal(sample?.title, 'Login button does nothing on Safari')
    assert.deepEqual(sample?.labels, ['bug'])
  })

  it('should lay each phase out as a column, its blocks one under another', () => {
    const { draft } = builtDraft(fixAndShip(), { base, bots })
    const at = Object.fromEntries(draft.blocks.map((block) => [block.id, block.position]))
    assert.ok(at.issue.x < at.fix.x && at.fix.x < at.review.x && at.review.x < at.approve.x)
    assert.equal(at.review.x, at.tests.x)
    assert.ok(at.tests.y > at.review.y)
    const frames = phaseFrames(draft)
    assert.deepEqual(
      frames.map((frame) => frame.phase),
      ['Intake', 'Build', 'Check', 'Ship']
    )
    const check = /** @type {(typeof frames)[number]} */ (frames[2])
    assert.ok(check.x < at.review.x && check.y < at.review.y)
  })

  it('should tidy up a draft whose blocks name no phase', () => {
    const json = fixAndShip()
    json.blocks = json.blocks.map(({ phase: _phase, ...block }) => block)
    const { draft } = builtDraft(json, { base, bots })
    assert.ok(draft.blocks.every((block) => block.position.x === draft.blocks[0].position.x))
  })

  it('should give no sample when Talyx gave none', () => {
    const { sample } = builtDraft({ ...fixAndShip(), sample: undefined }, { base, bots })
    assert.equal(sample, null)
  })

  /** @type {[string, (json: ReturnType<typeof fixAndShip>) => unknown, RegExp][]} */
  const broken = [
    ['no blocks list', (json) => ({ ...json, blocks: undefined }), /needs "blocks" and "edges"/],
    [
      'a kind that does not exist',
      (json) => ({ ...json, blocks: [...json.blocks, { id: 'x', kind: 'deploy' }] }),
      /“deploy” is not a block kind/
    ],
    [
      'a bot that is not in the roster',
      (json) => ({
        ...json,
        blocks: json.blocks.map((block) =>
          block.id === 'fix' ? { ...block, botId: 'Designer' } : block
        )
      }),
      /Designer is not in the roster/
    ],
    [
      'a NO without a round limit',
      (json) => ({
        ...json,
        blocks: json.blocks.map((block) =>
          block.id === 'review' ? { ...block, maxRounds: null } : block
        )
      }),
      /without a round limit/
    ],
    [
      'a block nobody reaches',
      (json) => ({ ...json, blocks: [...json.blocks, { id: 'loose', kind: 'notify' }] }),
      /is not connected/
    ],
    [
      'two blocks with one id',
      (json) => ({ ...json, blocks: [...json.blocks, json.blocks[1]] }),
      /not one Workflows can save/
    ]
  ]
  for (const [name, change, message] of broken)
    it(`should refuse ${name}, saying why`, () => {
      assert.throws(
        () => builtDraft(change(fixAndShip()), { base, bots }),
        (error) => error instanceof WorkflowError && message.test(error.message)
      )
    })
})

describe('what Talyx changed', () => {
  const { draft: before } = builtDraft(fixAndShip(), { base, bots })

  it('should name each changed field of each block, and the blocks it touched', () => {
    const after = {
      ...before,
      blocks: before.blocks.map((block) =>
        block.id === 'review'
          ? { ...block, instruction: `${block.instruction}\nEnd with VERDICT: YES or NO.` }
          : block
      )
    }
    const changes = draftChanges(before, after)
    assert.deepEqual(changes, [
      {
        blockId: 'review',
        block: 'Code Reviewer',
        field: 'Instruction',
        before: 'Review the PR against the issue.',
        after: 'Review the PR against the issue.\nEnd with VERDICT: YES or NO.'
      }
    ])
    assert.deepEqual(editedBlocks(changes), ['review'])
  })

  it('should name a block added and one taken away, and a line moved', () => {
    const json = fixAndShip()
    json.blocks = json.blocks.filter((block) => block.id !== 'tests')
    json.blocks.splice(3, 0, { id: 'lint', kind: 'command', title: 'Lint', phase: 'Check' })
    json.edges = json.edges.map((edge) =>
      edge.from === 'review' && edge.when === 'next'
        ? { ...edge, to: 'lint' }
        : edge.from === 'tests'
          ? { ...edge, from: 'lint' }
          : edge
    )
    const { draft: after } = builtDraft(json, { base, bots })
    const changes = draftChanges(before, after)
    assert.deepEqual(
      changes.map((one) => [one.blockId, one.field, one.before, one.after]),
      [
        ['review', 'Then', 'tests', 'lint'],
        ['lint', 'Block', '', 'Added: Lint'],
        ['tests', 'Block', 'Removed: Run tests', '']
      ]
    )
    assert.deepEqual(editedBlocks(changes), ['review', 'lint'])
  })

  it('should find nothing in a draft laid out again', () => {
    assert.deepEqual(draftChanges(before, laidOut(before)), [])
  })
})
