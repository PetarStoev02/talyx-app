import { describe, expect, it } from 'vitest'
import { BRIEF_MARK, BUILD_MARK, TEST_MARK, isTestRef } from '@shared/lib/workflowMarks'
import {
  briefsByRef,
  isWorkflowMessage,
  isWorkflowReport,
  parseBrief,
  parseStatusLine,
  workflowItems,
  parseStop,
  splitReply,
  summarizeStatus
} from '../../../src/renderer/src/features/chat/workflowLines'
import type { MessageItem } from '../../../src/renderer/src/features/chat/types'

const brief = (lines: string[] = []): string =>
  [
    BRIEF_MARK,
    'Start a Workflows task for acme/api#7: Fix the login',
    'Issue: https://github.com/acme/api/issues/7',
    'Workflow: Ship a feature. You merge the PR.',
    '',
    'Steps, in order:',
    '1. [issue] Issue picked (GitHub issue)',
    '2. [build] Build it (T3 Code thread, bot: t3-tots)',
    '   Open a PR.',
    '',
    'After every check, post exactly one status line for this run in your chat:',
    '[run acme/api#7@mhq2x1c0] step=<step> round=<n>',
    ...lines
  ].join('\n')

const testBrief = (): string =>
  [
    TEST_MARK,
    'This is a test run on sample data, so nothing real may change.',
    brief().replace('acme/api#7', 'test#0')
  ].join('\n')

describe('workflow lines in a chat', () => {
  describe('the messages Workflows sends', () => {
    it.each([
      ['a brief', brief(), true],
      ['a test brief', testBrief(), true],
      ['a builder request', `${BUILD_MARK}\nRequest: make review 2 rounds`, true],
      ['a stop', 'Stop the Workflows task acme/api#7 now. Stop its thread.', true],
      ['your own words', 'Can you fix the login?', false],
      ['a status line you pasted', '[run acme/api#7@m1] step=build', false]
    ])('should read %s as one: %s', (_why, text, sent) => {
      expect(isWorkflowMessage(text)).toBe(sent)
    })

    it.each([
      ['test#0', true],
      ['test#12', true],
      ['acme/api#7', false],
      ['task#mwat3hrn', false],
      ['test#', false]
    ])('should read %s as a test ref: %s', (ref, test) => {
      expect(isTestRef(ref)).toBe(test)
    })
  })

  describe('a brief', () => {
    it('should read the task, its workflow and its steps', () => {
      expect(parseBrief(brief())).toEqual({
        ref: 'acme/api#7',
        title: 'Fix the login',
        workflow: 'Ship a feature',
        steps: { issue: 'Issue picked', build: 'Build it' }
      })
    })

    it.each([
      ['"Fix the \\"login\\" page"', 'Fix the "login" page'],
      ['"Say hi" to the user', '"Say hi" to the user'],
      ['Fix the login', 'Fix the login']
    ])('should read the title %s as %s', (written, title) => {
      const quoted = brief().replace('Fix the login', written)
      expect(parseBrief(quoted)?.title).toBe(title)
    })

    it('should not take a message without the marker line, even with the task line', () => {
      expect(parseBrief(brief().replace(`${BRIEF_MARK}\n`, ''))).toBeNull()
      expect(parseBrief('Start a Workflows task for acme/api#7: Fix it')).toBeNull()
    })

    it('should not take the marker without the task line after it', () => {
      expect(parseBrief(`${BRIEF_MARK}\nHello`)).toBeNull()
    })

    it('should index every brief in a chat by its task', () => {
      expect(Object.keys(briefsByRef(['hi', brief()]))).toEqual(['acme/api#7'])
    })
  })

  describe('a stop', () => {
    it.each([
      [
        'Stop working on the Workflows task acme/api#7. If you started a thread, stop that too.',
        'acme/api#7'
      ],
      ['Stop the Workflows task task#mwq4v9ew now. Stop its thread.', 'task#mwq4v9ew'],
      ['Stop working on the Workflows task acme/api#7.', 'acme/api#7']
    ])('should read the task of %s', (text, ref) => {
      expect(parseStop(text)).toBe(ref)
    })

    it('should not take a message that only mentions stopping a task', () => {
      expect(parseStop('Please stop the Workflows task acme/api#7.')).toBeNull()
      expect(parseStop('Stop the build')).toBeNull()
    })
  })

  describe('a status line', () => {
    it('should read plain and quoted fields', () => {
      expect(
        parseStatusLine(
          '[run task#mwat3hrn@mwat3hrn] step=done result="Provider B, for its price."'
        )
      ).toEqual({
        run: 'task#mwat3hrn@mwat3hrn',
        ref: 'task#mwat3hrn',
        fields: { step: 'done', result: 'Provider B, for its price.' },
        line: '[run task#mwat3hrn@mwat3hrn] step=done result="Provider B, for its price."'
      })
      expect(
        parseStatusLine('[run acme/api#7@mhq2x1c0] step=build round=2 pr=66 verdict=NO/YES')?.fields
      ).toEqual({ step: 'build', round: '2', pr: '66', verdict: 'NO/YES' })
    })

    it('should read a line in a code span', () => {
      expect(parseStatusLine('`[run acme/api#7@x] step=ready`')?.fields.step).toBe('ready')
    })

    it('should not take the brief’s template, prose after the fields, or a line without a step', () => {
      expect(parseStatusLine('[run acme/api#7@x] step=<step> round=<n>')).toBeNull()
      expect(parseStatusLine('[run acme/api#7@x] step=build and then more')).toBeNull()
      expect(parseStatusLine('[run acme/api#7@x] round=2')).toBeNull()
      expect(parseStatusLine('The run [run acme/api#7@x] step=build')).toBeNull()
    })
  })

  describe('a reply', () => {
    it('should cut out its status lines and keep the text around them', () => {
      expect(splitReply('Checked.\n[run a/b#1@x] step=build\nMore soon.')).toEqual([
        { kind: 'text', text: 'Checked.' },
        {
          kind: 'status',
          status: {
            run: 'a/b#1@x',
            ref: 'a/b#1',
            fields: { step: 'build' },
            line: '[run a/b#1@x] step=build'
          }
        },
        { kind: 'text', text: 'More soon.' }
      ])
    })

    it('should leave a reply without status lines whole', () => {
      expect(splitReply('Just text\n\nmore')).toEqual([{ kind: 'text', text: 'Just text\n\nmore' }])
    })

    it('should leave a status line in a fenced code block as code', () => {
      const text = '```\n[run a/b#1@x] step=build\n```'
      expect(splitReply(text)).toEqual([{ kind: 'text', text }])
    })
  })

  describe('a status line in words', () => {
    const status = (line: string): NonNullable<ReturnType<typeof parseStatusLine>> => {
      const parsed = parseStatusLine(line)
      if (!parsed) throw new Error(`not a status line: ${line}`)
      return parsed
    }
    const known = parseBrief(brief()) ?? undefined

    it('should name the task by its title and the step by its name, with the round', () => {
      expect(summarizeStatus(status('[run acme/api#7@x] step=build round=2'), known)).toEqual({
        task: 'Fix the login',
        step: { name: 'Build it' },
        round: 2,
        detail: null
      })
    })

    it('should fall back to the ref and the step id without a brief, and drop round 1', () => {
      expect(summarizeStatus(status('[run acme/api#9@x] step=build round=1'), undefined)).toEqual({
        task: 'acme/api#9',
        step: { name: 'build' },
        round: null,
        detail: null
      })
    })

    for (const [line, fixed, detail] of [
      ['[run a/b#1@x] step=done result="Shipped"', 'done', 'Shipped'],
      ['[run a/b#1@x] step=needs-you reason="3 rounds"', 'needs-you', '3 rounds'],
      ['[run a/b#1@x] step=ready', 'ready', null],
      ['[run a/b#1@x] step=merged', 'merged', null],
      ['[run a/b#1@x] step=stopped', 'stopped', null]
    ] as const)
      it(`should name the ${fixed} step itself`, () => {
        const summary = summarizeStatus(status(line), undefined)
        expect(summary.step).toEqual({ fixed })
        expect(summary.detail).toBe(detail)
      })
  })
})

describe('which replies the chat leaves to the Workflows page', () => {
  it.each([
    ['a step of the workflow', '[run acme/api#7@m1] step=build round=1', true],
    [
      'a step with the bot’s notes around it',
      'Started the thread.\n[run acme/api#7@m1] step=build round=1\nRan gh pr view.',
      true
    ],
    ['merged', 'Merged it.\n[run acme/api#7@m1] step=merged pr=66', true],
    ['done', '[run task#m1@m1] step=done result="B"', true],
    ['stopped', '[run acme/api#7@m1] step=stopped', true],
    ['a test run waiting on nobody', '[run test#0@k3] step=needs-you reason="no repo"', true],
    ['ready to merge, waiting on you', '[run acme/api#7@m1] step=ready pr=66', false],
    ['a question for you', '[run acme/api#7@m1] step=needs-you reason="which branch?"', false],
    [
      'one task moving and one waiting on you',
      '[run acme/api#7@m1] step=build\n[run acme/api#8@m2] step=ready',
      false
    ],
    ['a reply without a status line', 'Here is the plan.', false],
    ['the brief’s template quoted back', '[run acme/api#7@m1] step=<step> round=<n>', false]
  ])('given %s, should hide it: %s', (_why, text, hidden) => {
    expect(isWorkflowReport(text)).toBe(hidden)
  })
})

describe('which chat items stay out of the chat', () => {
  const PROGRESS = '[run acme/api#7@m1] step=build round=1'
  const from = { name: 'T3 Tots', profile: 't3-agent' }
  const said = (id: string, text: string): MessageItem => ({ kind: 'user', id, text, images: [] })
  const replied = (
    id: string,
    text: string,
    patch: { error?: string | null; stopped?: boolean; streaming?: boolean } = {}
  ): MessageItem => ({
    kind: 'bot',
    id,
    text,
    streaming: false,
    error: null,
    stopped: false,
    sender: null,
    ...patch
  })
  const quietIds = (items: MessageItem[]): string[] =>
    items.filter((item) => workflowItems(items).has(item)).map((item) => item.id)

  it('should leave out a turn Workflows started, with every reply in it, even mid-stream', () => {
    const items = [
      said('u1', brief()),
      replied('b1', 'Let me look at the repo.'),
      replied('b2', 'Working on it', { streaming: true })
    ]
    expect(quietIds(items)).toEqual(['u1', 'b1', 'b2'])
  })

  it('should keep the turn you start after it', () => {
    const items = [
      said('u1', testBrief()),
      replied('b1', 'Done'),
      said('u2', 'Hi'),
      replied('b2', 'Hello')
    ]
    expect(quietIds(items)).toEqual(['u1', 'b1'])
  })

  it.each([
    ['a question for you', '[run acme/api#7@m1] step=needs-you reason="which branch?"', {}],
    ['a failed reply', 'partial', { error: 'The provider refused' }],
    ['a reply you stopped', 'partial', { stopped: true }]
  ])('should keep %s, even in a Workflows turn', (_why, text, patch) => {
    expect(quietIds([said('u1', brief()), replied('b1', text, patch)])).toEqual(['u1'])
  })

  it('should leave out a finished status reply in your own turn, not one still streaming', () => {
    expect(quietIds([said('u1', 'How is it going?'), replied('b1', PROGRESS)])).toEqual(['b1'])
    expect(quietIds([replied('b1', PROGRESS, { streaming: true })])).toEqual([])
  })

  it("should leave out another bot's delivery that only reports progress", () => {
    const items: MessageItem[] = [
      { kind: 'delivery', id: 'd1', text: PROGRESS, from },
      { kind: 'delivery', id: 'd2', text: 'Done, PR #81', from }
    ]
    expect(quietIds(items)).toEqual(['d1'])
  })

  it('should keep what you wrote, even a status line', () => {
    expect(quietIds([said('u1', PROGRESS)])).toEqual([])
  })
})
