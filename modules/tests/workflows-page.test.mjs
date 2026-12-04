import { register } from 'node:module'
import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { checklistParts } from '../workflows/checklist.js'
import { criteriaNote, evidenceNote } from '../workflows/github.js'
import { placePopover } from '../workflows/placement.js'
import { counted } from '../workflows/status.js'

// page-state.js reads its store through React, which Talyx provides at run time: a stand-in.
const REACT = 'export const useSyncExternalStore = (subscribe, snapshot) => snapshot()'
const HOOKS = `export async function resolve(specifier, context, next) {
  if (specifier !== 'react') return next(specifier, context)
  return { url: ${JSON.stringify(`data:text/javascript,${encodeURIComponent(REACT)}`)}, shortCircuit: true }
}`
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`)
const page = await import('../workflows/page-state.js')

const VIEW = { width: 1280, height: 800 }
const box = (left, top, width = 200, height = 36) => ({
  left,
  top,
  bottom: top + height,
  width
})

describe('a menu or tooltip placed in the window', () => {
  it('opens under its button, at the button’s left edge', () => {
    const at = placePopover(box(300, 100), { width: 240, height: 200 }, VIEW)
    assert.deepEqual(at, { up: false, left: 300, top: 140, bottom: null, maxHeight: 320 })
  })

  it('moves in from the right edge rather than running past it', () => {
    assert.equal(placePopover(box(1200, 100), { width: 240, height: 100 }, VIEW).left, 1032)
  })

  it('never starts left of the window’s edge', () => {
    assert.equal(placePopover(box(-20, 100), { width: 240, height: 100 }, VIEW).left, 8)
  })

  it('opens above its button when there is more room there and too little below', () => {
    const at = placePopover(box(300, 700), { width: 240, height: 200 }, VIEW)
    assert.equal(at.up, true)
    assert.equal(at.top, null)
    assert.equal(at.bottom, 104)
    assert.equal(at.maxHeight, 320)
  })

  it('cuts its list to the room it has, so its last row is never off screen', () => {
    const at = placePopover(
      box(300, 600),
      { width: 240, height: 400 },
      { width: 1280, height: 700 }
    )
    assert.equal(at.up, true)
    assert.equal(at.maxHeight, 320)
    // Less room above than below: it stays under, its list as tall as the room there.
    const low = placePopover(
      box(300, 100),
      { width: 240, height: 400 },
      { width: 1280, height: 420 }
    )
    assert.equal(low.up, false)
    assert.equal(low.maxHeight, 420 - 136 - 4 - 8)
  })
})

describe('what a task says about its acceptance criteria and PR evidence', () => {
  it('says it is reading, while it reads', () => {
    assert.deepEqual(criteriaNote({ state: 'loading' }), {
      tone: 'reading',
      text: 'Reading acceptance criteria…'
    })
    assert.deepEqual(evidenceNote({ state: 'loading' }), {
      tone: 'reading',
      text: 'Reading PR evidence…'
    })
  })

  it('says a failed read failed, never that there is nothing', () => {
    assert.deepEqual(criteriaNote({ state: 'failed', message: 'gh: timeout' }), {
      tone: 'failed',
      text: 'Talyx could not read the acceptance criteria.'
    })
    assert.deepEqual(evidenceNote({ state: 'failed', message: 'gh: timeout' }), {
      tone: 'failed',
      text: 'Talyx could not read the PR evidence.'
    })
  })

  it('says the issue has none only when the read worked and found none', () => {
    assert.equal(
      criteriaNote({ state: 'ready', value: [] }).text,
      'This issue has no acceptance criteria.'
    )
    assert.equal(criteriaNote({ state: 'ready', value: [{ text: 'a', done: false }] }), null)
  })

  it('shows the evidence once read, and nothing before the bots report a PR', () => {
    assert.equal(evidenceNote({ state: 'ready', value: { body: '' } }), null)
    assert.equal(evidenceNote({ state: 'none' }), null)
  })
})

describe('a checklist item from an issue', () => {
  const BOX = 'box'
  const box = { type: BOX }
  const p = (...children) => ({ type: 'p', props: { children } })

  it('labels its box with its words in a tight list', () => {
    assert.deepEqual(checklistParts([box, ' one'], BOX), { box, label: [' one'], below: [] })
  })

  it('labels its box with its first paragraph in a loose list, the rest below', () => {
    const more = p('more')
    assert.deepEqual(checklistParts([box, ' ', p('two'), more], BOX), {
      box,
      label: [['two']],
      below: [more]
    })
  })

  it('leaves an ordinary list item alone', () => {
    assert.equal(checklistParts(['plain'], BOX), null)
  })
})

describe('counts in words', () => {
  for (const [count, words] of [
    [0, '0 steps'],
    [1, '1 step'],
    [2, '2 steps'],
    [21, '21 steps']
  ])
    it(`says ${words}`, () => assert.equal(counted(count, 'step'), words))

  it('takes an irregular plural', () => {
    assert.equal(counted(1, 'needs you', 'need you'), '1 needs you')
    assert.equal(counted(3, 'needs you', 'need you'), '3 need you')
  })
})

describe('reading the board again after it failed', () => {
  it('reads the file again when the page opens again, so a restored backup loads', async () => {
    let reads = 0
    const failing = async () => {
      reads += 1
      throw new Error('workflows.json is damaged (not JSON), so Workflows left it untouched.')
    }
    await page.loadBoard(failing)
    await page.loadBoard(failing)
    assert.equal(reads, 2)
    assert.equal(page.usePageState().board.state, 'failed')
    const value = { workflows: [], repos: [], runs: [], finished: [] }
    await page.loadBoard(async () => value)
    assert.deepEqual(page.usePageState().board, { state: 'ready', value })
    let again = 0
    await page.loadBoard(async () => ((again += 1), value))
    assert.equal(again, 0, 'a board that loaded is kept')
  })
})

describe('leaving Workflows for Talyx’s Agents or Settings with unsaved work', () => {
  let guard
  beforeEach(() => {
    guard = null
    globalThis.window = { talyxModuleHost: { setLeaveGuard: (next) => (guard = next) } }
    // Where focus goes back after a panel closes; nothing is focused here.
    globalThis.document = { activeElement: null }
  })
  afterEach(() => {
    page.dropLeaveGuard()
    delete globalThis.window
    delete globalThis.document
  })

  it('asks nothing while there is nothing to lose', () => {
    page.openEditor(null)
    assert.equal(guard, null)
  })

  it('asks while the editor has unsaved changes, and stops asking once they are saved', () => {
    page.openEditor(null)
    page.setEditorDirty(true)
    assert.equal(typeof guard, 'function')
    page.setEditorDirty(false)
    assert.equal(guard, null)
  })

  it('stays on the page when you keep editing', async () => {
    page.openEditor(null)
    page.setEditorDirty(true)
    const answer = guard()
    page.cancelLeave()
    assert.equal(await answer, false)
    assert.equal(typeof guard, 'function', 'the changes are still unsaved')
  })

  it('leaves when you discard the changes, and asks no more', async () => {
    page.openEditor(null)
    page.setEditorDirty(true)
    const answer = guard()
    page.confirmLeave()
    assert.equal(await answer, true)
    assert.equal(guard, null)
  })

  it('asks for a new task with text or links in it, wherever the page is', async () => {
    page.openSection(null)
    page.setTaskDraft(true)
    const answer = guard()
    page.confirmLeave()
    assert.equal(await answer, true)
    assert.equal(guard, null)
  })

  it('asks before a sidebar workflow replaces a typed new task, and goes once you discard it', () => {
    page.newTask()
    page.setTaskDraft(true)
    page.openSection('ship')
    assert.equal(page.usePageState().section, 'inbox')
    assert.notEqual(page.usePageState().leave, null)
    page.confirmLeave()
    assert.equal(page.usePageState().section, 'ship')
    assert.equal(page.usePageState().taskDraft, false)
  })

  it('asks before closing a typed new task, and keeps it when you keep editing', () => {
    page.newTask()
    page.setTaskDraft(true)
    page.setComposing(false)
    assert.equal(page.usePageState().composing, true)
    page.cancelLeave()
    assert.equal(page.usePageState().composing, true)
    assert.equal(page.usePageState().leave, null)
  })

  it('closes an empty new task at once', () => {
    page.newTask()
    page.setComposing(false)
    assert.equal(page.usePageState().composing, false)
  })

  for (const [what, act, check] of [
    ['opening an issue', () => page.openIssue({ url: 'u1' }), (state) => state.issue?.url === 'u1'],
    [
      'picking an issue',
      () => page.togglePicked({ url: 'u2', repo: 'acme/api', number: 2 }),
      (state) => Boolean(state.picked.u2)
    ],
    [
      'opening a task that needs you',
      () => page.openInboxRun('acme/api#7'),
      (state) => state.run === 'acme/api#7'
    ]
  ]) {
    it(`asks before ${what} replaces a typed new task: Keep editing keeps both, Discard applies it`, () => {
      page.newTask()
      page.setTaskDraft(true)
      const before = page.usePageState()
      act()
      let state = page.usePageState()
      assert.equal(state.composing, true)
      assert.equal(check(state), false)
      page.cancelLeave()
      state = page.usePageState()
      assert.equal(state.composing, true)
      assert.equal(state.picked, before.picked)
      act()
      page.confirmLeave()
      state = page.usePageState()
      assert.equal(state.composing, false)
      assert.equal(check(state), true)
      page.clearPicked()
      page.openSection(null)
    })
  }

  it('never replaces a question already open, so Talyx’s own still gets its answer', async () => {
    page.openEditor(null)
    page.setEditorDirty(true)
    const answer = guard()
    page.openSection('ship')
    page.setComposing(false)
    assert.equal(page.usePageState().section, 'editor')
    page.cancelLeave()
    assert.equal(await answer, false)
  })

  it('shows the New task form again after its panel was hidden', () => {
    page.newTask()
    page.hidePanel()
    page.newTask()
    assert.equal(page.usePageState().composing, true)
    assert.equal(page.usePageState().panelHidden, false)
  })

  it('opens New task from an editor reached through the form, when the editor is clean', () => {
    page.newTask()
    page.openEditor(null)
    assert.equal(page.usePageState().composing, false)
    page.newTask()
    assert.equal(page.usePageState().section, 'inbox')
    assert.equal(page.usePageState().composing, true)
  })

  it('asks before New task leaves an editor with unsaved changes, reached through the form', () => {
    page.newTask()
    page.openEditor(null)
    page.setEditorDirty(true)
    page.newTask()
    assert.equal(page.usePageState().section, 'editor')
    assert.notEqual(page.usePageState().leave, null)
    page.confirmLeave()
    assert.equal(page.usePageState().section, 'inbox')
    assert.equal(page.usePageState().composing, true)
  })

  it('asks before hiding a typed new task: Keep editing keeps it open, Discard hides it', () => {
    page.newTask()
    page.setTaskDraft(true)
    page.togglePanelHidden()
    assert.equal(page.usePageState().panelHidden, false)
    page.cancelLeave()
    page.hidePanel()
    assert.equal(page.usePageState().panelHidden, false)
    page.confirmLeave()
    assert.equal(page.usePageState().panelHidden, true)
    assert.equal(page.usePageState().taskDraft, false)
    page.openSection(null)
  })

  // A control that takes focus back, standing in for the page's buttons.
  const control = (name) => ({ name, isConnected: true, focus: () => (focused = name) })
  let focused = null
  const settle = () => new Promise((resolve) => setTimeout(resolve))

  for (const [what, act, close] of [
    ['an issue', () => page.openIssue({ url: 'u9' }), () => page.closeIssue()],
    ['a task that needs you', () => page.openInboxRun('acme/api#9'), () => page.closeTask()],
    [
      'a picked issue',
      () => page.togglePicked({ url: 'u8', repo: 'acme/api', number: 8 }),
      () => page.clearPicked()
    ]
  ]) {
    it(`gives focus back to the row that opened ${what} once a typed task is discarded for it`, async () => {
      focused = null
      page.newTask()
      page.setTaskDraft(true)
      document.activeElement = control('row')
      act()
      document.activeElement = control('discard button')
      page.confirmLeave()
      close()
      await settle()
      assert.equal(focused, 'row')
      page.openSection(null)
    })
  }

  it('keeps the earlier opener when you keep editing instead', async () => {
    focused = null
    page.newTask()
    page.setTaskDraft(true)
    document.activeElement = control('row')
    page.openIssue({ url: 'u7' })
    page.cancelLeave()
    page.setTaskDraft(false)
    page.setComposing(false)
    await settle()
    assert.equal(focused, null)
  })

  it('gives the New task form a new identity once its draft is discarded, never on Keep editing', () => {
    page.newTask()
    page.setTaskDraft(true)
    const before = page.usePageState().taskFormKey
    page.hidePanel()
    page.cancelLeave()
    assert.equal(page.usePageState().taskFormKey, before)
    page.hidePanel()
    page.confirmLeave()
    assert.equal(page.usePageState().taskFormKey, before + 1)
    page.openSection(null)
  })

  it('gives focus back to New task’s opener once its draft is discarded on close, not on Keep editing', async () => {
    focused = null
    document.activeElement = control('new task button')
    page.setComposing(true)
    page.setTaskDraft(true)
    page.setComposing(false)
    page.cancelLeave()
    await settle()
    assert.equal(focused, null)
    page.setComposing(false)
    page.confirmLeave()
    await settle()
    assert.equal(focused, 'new task button')
  })

  it('works on a Talyx that cannot ask, leaving as before', () => {
    globalThis.window = { talyxModuleHost: {} }
    page.openEditor(null)
    assert.doesNotThrow(() => page.setEditorDirty(true))
  })
})

describe('answering a run that needs you', () => {
  const needsYou = (lines) => ({
    run: 'acme/api#7',
    state: 'known',
    step: 'needs-you',
    activity: lines.map((line) => ({ bot: 'T3 Tots', line, status: {} }))
  })
  const asked = needsYou(['[run acme/api#7@7] step=needs-you reason="stuck"'])

  it('stops waiting on you once answered, while the bots have posted nothing newer', () => {
    page.setStatuses({ 'acme/api#7': asked })
    page.noteAnswered(asked, 5)
    page.setStatuses({ 'acme/api#7': asked })
    assert.equal(page.usePageState().statuses['acme/api#7'].answered, 5)
  })

  it('waits on you again when the bots post a newer line, even the same one', () => {
    page.setStatuses({ 'acme/api#7': asked })
    page.noteAnswered(asked, 5)
    const again = needsYou([asked.activity[0].line, asked.activity[0].line])
    page.setStatuses({ 'acme/api#7': again })
    assert.equal(page.usePageState().statuses['acme/api#7'].answered, undefined)
    page.setStatuses({ 'acme/api#7': again })
    assert.equal(page.usePageState().statuses['acme/api#7'].answered, undefined)
  })
})

describe('pressing a finished task in the sidebar', () => {
  const finished = {
    issue: 'task#1',
    title: 'Write the notes',
    workflowId: 'notes',
    result: 'done',
    at: '2026-11-18T09:00:00.000Z',
    seenAt: null
  }
  const saved = []
  const invoke = async (channel, input) => (saved.push([channel, input.issue]), { workflows: [] })
  beforeEach(() => {
    saved.length = 0
    globalThis.window = { talyxModuleHost: {} }
    globalThis.document = { activeElement: null }
    page.openSection(null)
  })
  afterEach(() => {
    delete globalThis.window
    delete globalThis.document
  })

  it('given it finished while its panel was open, the first press looks at it instead of closing it', () => {
    page.openRun(finished.workflowId, finished.issue)
    page.openFinished(invoke, finished)
    assert.equal(page.usePageState().run, finished.issue)
    assert.deepEqual(saved, [], 'not seen until you leave it')
    page.openFinished(invoke, finished)
    assert.equal(page.usePageState().run, null)
    assert.deepEqual(saved, [['mark-seen', finished.issue]])
  })

  it('given you looked at it before, a press on its open panel closes it', () => {
    const looked = { ...finished, seenAt: '2026-11-18T09:05:00.000Z' }
    page.openRun(looked.workflowId, looked.issue)
    page.openFinished(invoke, looked)
    assert.equal(page.usePageState().run, null)
  })
})
