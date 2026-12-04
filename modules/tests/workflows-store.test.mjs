import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { activate } from '../workflows/main.js'
import { StoreError, readStore, writeStore } from '../workflows/store.js'

const withFile = (text) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'wf-store-'))
  writeFileSync(join(dataDir, 'workflows.json'), text)
  return dataDir
}

const WORKFLOW = {
  id: 'ship',
  name: 'Ship',
  icon: 'flow',
  version: 1,
  merge: 'you-decide',
  blocks: [
    {
      id: 'issue',
      kind: 'start-github',
      botId: null,
      instruction: '',
      maxRounds: null,
      passWhen: [],
      position: { x: 0, y: 0 }
    }
  ],
  edges: []
}
const RUN = {
  issue: 'a/b#1',
  title: 'One',
  url: 'https://github.com/a/b/issues/1',
  workflowId: 'ship',
  workflow: WORKFLOW,
  folder: '/code/b',
  state: 'running',
  startedAt: '2026-11-10T00:00:00.000Z',
  sentAt: null
}
const withBlock = (change) => ({ ...WORKFLOW, blocks: [{ ...WORKFLOW.blocks[0], ...change }] })

describe('reading the store', () => {
  it('given no file yet, starts empty', () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'wf-store-'))
    assert.deepEqual(readStore(dataDir), { workflows: [], repos: [], runs: [], finished: [] })
  })

  it('reads a typed task run, and a store from before typed tasks with no finished list', () => {
    const dataDir = withFile(
      JSON.stringify({
        workflows: [WORKFLOW],
        repos: [],
        runs: [{ ...RUN, source: 'task', text: 'Research', links: [], url: null, folder: null }]
      })
    )
    const store = readStore(dataDir)
    assert.equal(store.runs[0].source, 'task')
    assert.deepEqual(store.finished, [])
  })

  it('reads finished tasks seen, not yet seen, and from before seen marks', () => {
    const done = { issue: 'task#1', title: 'T', workflowId: 'ship', result: 'R', at: 'x' }
    const dataDir = withFile(
      JSON.stringify({
        workflows: [WORKFLOW],
        repos: [],
        runs: [],
        finished: [{ ...done, seenAt: 'y' }, { ...done, seenAt: null }, done]
      })
    )
    assert.deepEqual(
      readStore(dataDir).finished.map((entry) => entry.seenAt),
      ['y', null, undefined]
    )
  })

  it('refuses a finished task whose seen mark is not a time', () => {
    const done = { issue: 'task#1', title: 'T', workflowId: 'ship', result: 'R', at: 'x' }
    const dataDir = withFile(
      JSON.stringify({ workflows: [], repos: [], runs: [], finished: [{ ...done, seenAt: 7 }] })
    )
    assert.throws(() => readStore(dataDir), StoreError)
  })

  for (const handedOn of [-1, 1.5, '1'])
    it(`refuses a run handed on to stretch ${JSON.stringify(handedOn)}`, () => {
      const dataDir = withFile(
        JSON.stringify({ workflows: [WORKFLOW], repos: [], runs: [{ ...RUN, handedOn }] })
      )
      assert.throws(() => readStore(dataDir), StoreError)
    })

  it('reads a run handed on to its second stretch', () => {
    const dataDir = withFile(
      JSON.stringify({ workflows: [WORKFLOW], repos: [], runs: [{ ...RUN, handedOn: 1 }] })
    )
    assert.equal(readStore(dataDir).runs[0].handedOn, 1)
  })

  it('reads a store with one workflow', () => {
    const dataDir = withFile(JSON.stringify({ workflows: [WORKFLOW], repos: [], runs: [RUN] }))
    assert.equal(readStore(dataDir).workflows[0].id, 'ship')
    assert.equal(readStore(dataDir).runs[0].issue, 'a/b#1')
  })

  const json = (store) => JSON.stringify(store)
  const damaged = [
    ['not JSON', '{', 'not JSON'],
    ['null', 'null', 'not an object'],
    ['an array', '[]', 'not an object'],
    ['workflows not a list', '{"workflows":null}', 'workflows'],
    [
      'a workflow with no blocks',
      json({ workflows: [{ ...WORKFLOW, blocks: undefined }] }),
      'workflows[0].blocks'
    ],
    [
      'a block with no id',
      json({ workflows: [{ ...WORKFLOW, blocks: [{}] }] }),
      'workflows[0].blocks[0].id'
    ],
    [
      'a block whose pass rules are not a list',
      json({ workflows: [withBlock({ passWhen: 'bad' })] }),
      'workflows[0].blocks[0].passWhen'
    ],
    [
      'a block with no position',
      json({ workflows: [withBlock({ position: null })] }),
      'workflows[0].blocks[0].position'
    ],
    [
      'an edge with no ends',
      json({ workflows: [{ ...WORKFLOW, edges: [{}] }] }),
      'workflows[0].edges[0].from'
    ],
    [
      'a repo link with no folder',
      json({ repos: [{ repo: 'a/b', workflowId: 'x' }] }),
      'repos[0].folder'
    ],
    [
      'a run with no workflow',
      json({ runs: [{ ...RUN, workflow: undefined }] }),
      'runs[0].workflow'
    ],
    [
      'a run whose workflow has a bad block',
      json({ runs: [{ ...RUN, workflow: withBlock({ passWhen: 'bad' }) }] }),
      'runs[0].workflow.blocks[0].passWhen'
    ],
    [
      'a run with no start time',
      json({ runs: [{ ...RUN, startedAt: undefined }] }),
      'runs[0].startedAt'
    ],
    [
      'a run whose stop time is not text',
      json({ runs: [{ ...RUN, stopRequestedAt: 5 }] }),
      'runs[0].stopRequestedAt'
    ],
    ['a run on an issue with no link', json({ runs: [{ ...RUN, url: null }] }), 'runs[0].url'],
    [
      'a typed task without its links',
      json({
        runs: [
          {
            ...{ ...RUN, source: 'task', text: 'Research', links: [], url: null, folder: null },
            links: undefined
          }
        ]
      }),
      'runs[0].links'
    ],
    [
      'a typed task with a link that is not a web address',
      json({
        runs: [
          {
            ...{ ...RUN, source: 'task', text: 'Research', links: [], url: null, folder: null },
            links: ['javascript:alert(1)']
          }
        ]
      }),
      'runs[0].links'
    ],
    [
      'a typed task with a repo folder',
      json({
        runs: [
          {
            ...{ ...RUN, source: 'task', text: 'Research', links: [], url: null, folder: null },
            folder: '/code'
          }
        ]
      }),
      'runs[0].folder'
    ],
    ['runs not a list', '{"runs":{}}', 'runs']
  ]
  damaged.forEach(([name, text, where]) =>
    it(`refuses ${name}, says where, and leaves the file as it was`, () => {
      const dataDir = withFile(text)
      assert.throws(
        () => readStore(dataDir),
        (error) => error instanceof StoreError && error.message.includes(`(${where})`)
      )
      assert.equal(readFileSync(join(dataDir, 'workflows.json'), 'utf8'), text)
    })
  )

  it('never writes over a damaged store, whoever writes', () => {
    const dataDir = withFile('{"workflows":null}')
    assert.throws(() => writeStore(dataDir, { workflows: [], repos: [], runs: [] }), StoreError)
    assert.equal(readFileSync(join(dataDir, 'workflows.json'), 'utf8'), '{"workflows":null}')
  })

  it('never saves over a damaged store', () => {
    const dataDir = withFile('{"workflows":null}')
    const handlers = {}
    activate({ dataDir, handle: (name, fn) => (handlers[name] = fn), log: { info() {} } })
    assert.throws(() => handlers['save-workflow']({}), StoreError)
    assert.equal(readFileSync(join(dataDir, 'workflows.json'), 'utf8'), '{"workflows":null}')
  })
})
