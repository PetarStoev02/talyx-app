import { register } from 'node:module'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { blankWorkflow, updateBlock } from '../workflows/editor.js'

// builder-state.js reads its store through React, which Talyx provides at run time: a stand-in,
// as tests/workflows-page.test.mjs has it.
const REACT = 'export const useSyncExternalStore = (subscribe, snapshot) => snapshot()'
const HOOKS = `export async function resolve(specifier, context, next) {
  if (specifier !== 'react') return next(specifier, context)
  return { url: ${JSON.stringify(`data:text/javascript,${encodeURIComponent(REACT)}`)}, shortCircuit: true }
}`
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`)
const {
  NEW_KEY,
  announcement,
  builderLabel,
  builderNow,
  editedNow,
  editsOf,
  isTested,
  noteEdited,
  openBuilder,
  savedBuilder,
  say,
  setBuilder,
  setRun
} = await import('../workflows/builder-state.js')
const { askAboutTasks, build, pollReply, runLive, stop, test } =
  await import('../workflows/hooks/builder-session.js')
const { builtDraft } = await import('../workflows/builder.js')
const { newTestRun } = await import('../workflows/test-run.js')
const { usePageState } = await import('../workflows/page-state.js')
const { CHANNELS } = await import('../workflows/channels.js')

const block = {
  id: 'review',
  kind: 'bot',
  title: 'Review',
  botId: 'Developer',
  instruction: 'Review it.',
  maxRounds: 2,
  passWhen: [],
  position: { x: 0, y: 0 }
}
const draft = { ...blankWorkflow(), blocks: [block] }

describe('the builder in the sidebar', () => {
  /** @type {[string, string | null][]} */
  const labels = [
    ['building', 'Building'],
    ['fixing', 'Testing'],
    ['testing', 'Testing'],
    ['tested', 'Tested'],
    ['idle', null],
    ['failed', null],
    ['stopped', null]
  ]
  for (const [status, label] of labels)
    it(`should say ${label} under the workflow while it is ${status}`, () => {
      openBuilder('fix')
      setBuilder({ status: /** @type {any} */ (status) })
      assert.equal(builderLabel(builderNow(), 'fix'), label)
    })

  it('should say nothing under another workflow', () => {
    openBuilder('fix')
    setBuilder({ status: 'testing' })
    assert.equal(builderLabel(builderNow(), 'other'), null)
  })

  it('should move a new workflow’s builder to the saved workflow, Tested and all', () => {
    openBuilder(NEW_KEY)
    setBuilder({ status: 'tested' })
    savedBuilder(NEW_KEY, 'plan-check')
    assert.equal(builderLabel(builderNow(), 'plan-check'), 'Tested')
  })
})

describe('blocks Talyx edited', () => {
  it('should mark a block Talyx changed until it is back to what it was', () => {
    openBuilder('fix')
    noteEdited(draft.blocks, ['review'])
    const fixed = updateBlock(draft, 'review', { instruction: 'Review it. End with VERDICT.' })
    assert.deepEqual([...editedNow(builderNow(), fixed)], ['review'])
    assert.deepEqual([...editedNow(builderNow(), draft)], [])
  })

  it('should keep the first version when Talyx edits a block twice, so Undo of both clears it', () => {
    openBuilder('fix')
    noteEdited(draft.blocks, ['review'])
    const once = updateBlock(draft, 'review', { instruction: 'Once.' })
    noteEdited(once.blocks, ['review'])
    assert.deepEqual([...editedNow(builderNow(), draft)], [])
  })

  it('should clear every mark on save', () => {
    openBuilder('fix')
    noteEdited(draft.blocks, ['review'])
    savedBuilder('fix', 'fix')
    const fixed = updateBlock(draft, 'review', { instruction: 'Changed.' })
    assert.deepEqual([...editedNow(builderNow(), fixed)], [])
  })
})

describe('a test run and its end', () => {
  const { draft: checked } = builtDraft(
    {
      name: 'Plan check',
      blocks: [
        { id: 'task', kind: 'start-task', title: 'Task' },
        { id: 'check', kind: 'command', title: 'Run check', instruction: 'echo ok' }
      ],
      edges: [{ from: 'task', to: 'check', when: 'next' }]
    },
    { base: blankWorkflow(), bots: [] }
  )
  const sample = { title: 'A task', body: '', labels: [] }
  let opened = 0
  // A builder of its own for each test: openBuilder keeps the state of the same key.
  const fresh = () => openBuilder(`run-${(opened += 1)}`)
  /** @param {number} exitCode */
  const session = (exitCode) => ({
    invoke: /** @type {any} */ (async () => ({ exitCode, output: '', where: 'empty' })),
    draft: () => checked,
    setDraft: () => {},
    signal: new AbortController().signal
  })
  const fix = { blockId: 'check', block: 'Run check', field: 'Instruction', before: '', after: 'x' }

  it('should stop a builder left testing when its editor closes, its run and plan with it', () => {
    fresh()
    setBuilder({ status: 'testing', preview: checked })
    setRun(newTestRun({ draft: checked, sample, n: 1, now: 1 }))
    stop(null)
    const builder = builderNow()
    assert.equal(builder.status, 'stopped')
    assert.equal(builder.preview, null)
    assert.equal(builder.runs.at(-1)?.state, 'stopped')
    assert.equal(builderLabel(builder, builder.key), null)
  })

  it('should abort the session it stops', () => {
    fresh()
    setBuilder({ status: 'building' })
    const controller = new AbortController()
    stop(controller)
    assert.ok(controller.signal.aborted)
    assert.equal(builderNow().status, 'stopped')
  })

  it('should leave a tested builder as it is when its editor closes', () => {
    fresh()
    setBuilder({ status: 'tested' })
    stop(null)
    assert.equal(builderNow().status, 'tested')
    assert.deepEqual(builderNow().messages, [])
  })

  it('should offer Test again after the last test run failed', async () => {
    fresh()
    setBuilder({ attempts: 2 })
    await test(session(1))
    assert.equal(builderNow().status, 'failed')
    assert.equal(builderNow().messages.at(-1)?.kind, 'retry')
  })

  it('should say what a fix changed once it passed on a later attempt, and announce the pass', async () => {
    fresh()
    setBuilder({ attempts: 1 })
    say({ kind: 'diff', changes: [fix], n: 1 })
    await test(session(0))
    const builder = builderNow()
    assert.equal(builder.status, 'tested')
    const note = builder.messages.find((message) => message.kind === 'note')
    assert.deepEqual(note && [note.text, note.aside], [
      'Fixed Run check’s instruction',
      'attempt 2 of 3'
    ])
    assert.equal(announcement(builder), 'Test passed on test run 1.')
  })

  it('should run live only the draft the test passed on', async () => {
    fresh()
    await test(session(0))
    assert.ok(isTested(builderNow(), checked))
    const changed = { ...checked, name: 'Plan check 2' }
    assert.ok(!isTested(builderNow(), changed))
    assert.ok(isTested(builderNow(), { ...checked, id: 'plan-check' }), 'saved since its test')
    let saved = 0
    const invoke = /** @type {any} */ (async () => (saved += 1))
    await assert.rejects(runLive(invoke, changed, { text: 'x' }), /Changed since the test/)
    assert.equal(saved, 0)
  })

  describe('a live test whose task does not start', () => {
    const board = (/** @type {object[]} */ runs) => ({ runs, workflows: [], repos: [] })
    const unsent = { issue: 'task#1', startedAt: new Date(0).toISOString(), state: 'running' }
    /** @param {{ start: () => unknown }} answers */
    const mainSide = ({ start }) => {
      /** @type {unknown[]} */
      const saves = []
      /** @type {any} */
      const invoke = async (/** @type {string} */ action, /** @type {any} */ input) => {
        if (action === CHANNELS.SAVE_WORKFLOW) {
          saves.push(input)
          return { board: board([]), saved: input.id ?? 'plan-check' }
        }
        if (action === CHANNELS.START_TASK) return start()
        return board([unsent])
      }
      return { invoke, saves }
    }

    it('should keep the save and say why, so a retry starts on the saved workflow', async () => {
      fresh()
      await test(session(0))
      const { invoke, saves } = mainSide({
        start: () => {
          throw new Error('Talyx is busy')
        }
      })
      const result = await runLive(invoke, checked, { text: 'x' })
      assert.deepEqual([result.saved, result.failure], ['plan-check', 'Talyx is busy'])
      const retried = await runLive(invoke, { ...checked, id: result.saved }, { text: 'x' })
      assert.equal(retried.saved, 'plan-check')
      assert.deepEqual(
        saves.map((one) => /** @type {any} */ (one).id),
        [null, 'plan-check']
      )
    })

    it('should mark a brief that did not reach Talyx, as Start does', async () => {
      fresh()
      await test(session(0))
      globalThis.window = /** @type {any} */ ({
        talyxModuleHost: { chat: { bots: () => [], send: async () => {}, replies: async () => [] } }
      })
      try {
        const { invoke } = mainSide({ start: () => board([unsent]) })
        const result = await runLive(invoke, checked, { text: 'x' })
        assert.equal(result.failure, null)
        assert.match(usePageState().sendFailures['task#1@0'] ?? '', /Talyx is not among your bots/)
      } finally {
        delete (/** @type {any} */ (globalThis).window)
      }
    })
  })

  it('should not count a failed test as tested', async () => {
    fresh()
    setBuilder({ attempts: 2 })
    await test(session(1))
    assert.ok(!isTested(builderNow(), checked))
  })

  it('should give each test run only the edits it tested', () => {
    fresh()
    say({ kind: 'diff', changes: [fix], n: 2 })
    const later = { ...fix, field: 'Title' }
    say({ kind: 'diff', changes: [later], n: 3 })
    assert.deepEqual(editsOf(builderNow().messages, 3), [later])
    assert.deepEqual(editsOf(builderNow().messages, 1), [])
  })
})

describe('waiting on a reply in a Talyx that cannot watch one', () => {
  it('should take a reply that says what the last one said as the answer', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const replies = ['Done.']
    const chat = /** @type {any} */ ({
      replies: async () => [...replies],
      send: async () => {
        replies.push('Done.')
      }
    })
    /** @type {unknown} */
    let answer = null
    pollReply(chat, 'developer', 'Again', new AbortController().signal).then(
      (reply) => (answer = reply)
    )
    for (let polls = 0; polls < 5 && !answer; polls += 1) {
      await new Promise((resolve) => setImmediate(resolve))
      t.mock.timers.tick(3000)
    }
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(answer, { text: 'Done.', streaming: false, error: null, stopped: false })
  })
})

describe('asking Talyx in a Talyx that watches replies', () => {
  const talyx = { id: 'default', name: 'Talyx', manager: true, look: null }
  const draftJson = {
    name: 'Plan check',
    blocks: [
      { id: 'task', kind: 'start-task', title: 'Task' },
      { id: 'check', kind: 'command', title: 'Run check', instruction: 'echo ok' }
    ],
    edges: [{ from: 'task', to: 'check', when: 'next' }]
  }
  const drafted = `- **Check**: run it\n\`\`\`workflow-draft\n${JSON.stringify(draftJson)}\n\`\`\``
  /** @param {Partial<import('talyx-module-host').ModuleReply>[]} replies */
  const host = (replies) => {
    let unwatched = 0
    globalThis.window = /** @type {any} */ ({
      talyxModuleHost: {
        chat: {
          bots: () => [talyx],
          send: async () => {},
          replies: async () => [],
          watch: (/** @type {string} */ _bot, /** @type {(reply: unknown) => void} */ onUpdate) => {
            for (const reply of replies)
              onUpdate({ text: '', streaming: false, error: null, stopped: false, ...reply })
            return () => (unwatched += 1)
          }
        }
      }
    })
    return { unwatched: () => unwatched }
  }
  /** @type {unknown[]} */
  let set = []
  const session = () => ({
    invoke: /** @type {any} */ (async () => ({ exitCode: 0, output: '', where: 'empty' })),
    draft: () => blankWorkflow(),
    setDraft: (/** @type {unknown} */ next) => set.push(next),
    signal: new AbortController().signal
  })
  const ask = { request: 'How is it going?', tasks: [] }

  it('should wait past a build reply with no draft for the one that has it', async () => {
    openBuilder('ask-1')
    set = []
    const { unwatched } = host([{ text: 'The answer to something else.' }, { text: drafted }])
    try {
      await build(session(), 'Run a check on each task')
      assert.equal(/** @type {any} */ (set[0])?.name, 'Plan check')
      assert.equal(unwatched(), 1, 'the watch ends with the wait')
    } finally {
      delete (/** @type {any} */ (globalThis).window)
    }
  })

  it('should take an answer in words to a question from the Tasks screen at once', async () => {
    openBuilder('ask-2')
    host([{ text: 'Two tasks are on Review.' }])
    try {
      await askAboutTasks(session(), ask)
      assert.equal(builderNow().status, 'idle')
      assert.equal(builderNow().messages.at(-1)?.text, 'Two tasks are on Review.')
    } finally {
      delete (/** @type {any} */ (globalThis).window)
    }
  })

  /** @type {[string, Partial<import('talyx-module-host').ModuleReply>, RegExp][]} */
  const failures = [
    ['stopped', { text: 'Half', stopped: true }, /it was stopped before it finished/],
    ['ended with no words', { error: 'The bot ended its turn without a reply.' }, /without a reply/]
  ]
  for (const [what, reply, reason] of failures)
    it(`should fail at once on a reply ${what}, not wait for the timeout`, async () => {
      openBuilder(`ask-${what}`)
      host([reply])
      try {
        await assert.rejects(askAboutTasks(session(), ask), reason)
      } finally {
        delete (/** @type {any} */ (globalThis).window)
      }
    })
})
