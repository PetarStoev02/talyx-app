import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ESLint } from 'eslint'
import {
  EFFECT_OUTSIDE_KERNEL,
  TIMER_OUTSIDE_KERNEL,
  ROOT,
  CONFIG_FILE as CONFIG
} from '../eslint.config.mjs'

// The module kernel (#32, rules 1 and 2): effects and timers outside hooks/, page-state.js and the
// main side fail lint, in every module, with no allowlist.
describe('the kernel lint rules', () => {
  const eslint = new ESLint({ cwd: ROOT, overrideConfigFile: CONFIG })
  const messagesFor = async (filePath, code) => {
    const [result] = await eslint.lintText(code, { filePath })
    return result.messages.filter((m) => m.ruleId === 'no-restricted-syntax').map((m) => m.message)
  }
  const EFFECT = "import { useEffect } from 'react'\nexport const use = () => useEffect(() => {})\n"
  const TIMER = 'export const later = (run) => setTimeout(run)\n'

  // Any module, not only Workflows: store.js is main only and github.js shared, by the import graph.
  for (const [label, filePath, code, expected] of [
    ['an effect in a view', 'modules/any/view.jsx', EFFECT, [EFFECT_OUTSIDE_KERNEL]],
    [
      'a layout effect on React',
      'modules/any/view.jsx',
      "import React from 'react'\nReact.useLayoutEffect(() => {})\n",
      [EFFECT_OUTSIDE_KERNEL]
    ],
    ['a timer in a view', 'modules/any/view.jsx', TIMER, [TIMER_OUTSIDE_KERNEL]],
    [
      'a frame on window',
      'modules/any/view.js',
      'window.requestAnimationFrame(() => {})\n',
      [TIMER_OUTSIDE_KERNEL]
    ],
    [
      'an idle callback',
      'modules/any/view.js',
      'requestIdleCallback(() => {})\n',
      [TIMER_OUTSIDE_KERNEL]
    ],
    [
      'an aliased effect import',
      'modules/any/view.jsx',
      "import { useEffect as run } from 'react'\nrun(() => {})\n",
      [EFFECT_OUTSIDE_KERNEL]
    ],
    [
      'a destructured effect',
      'modules/any/view.jsx',
      "import React from 'react'\nconst { useInsertionEffect: run } = React\n",
      [EFFECT_OUTSIDE_KERNEL]
    ],
    [
      'a shorthand destructure once',
      'modules/any/view.jsx',
      "import React from 'react'\nconst { useEffect } = React\n",
      [EFFECT_OUTSIDE_KERNEL]
    ],
    [
      'a re-export once',
      'modules/any/view.js',
      "export { useLayoutEffect } from 'react'\n",
      [EFFECT_OUTSIDE_KERNEL]
    ],
    [
      'a timer by bracket',
      'modules/any/view.js',
      "window['setInterval'](() => {})\n",
      [TIMER_OUTSIDE_KERNEL]
    ],
    [
      'an aliased timer',
      'modules/any/view.js',
      'const later = setTimeout\nlater(() => {})\n',
      [TIMER_OUTSIDE_KERNEL]
    ],
    ['a timer in a shared file', 'modules/workflows/github.js', TIMER, [TIMER_OUTSIDE_KERNEL]],
    ['an effect in hooks/', 'modules/any/hooks/use-thing.js', EFFECT, []],
    ['a timer in a nested hook', 'modules/any/hooks/deep/use-thing.js', TIMER, []],
    ['a timer in page-state.js', 'modules/any/page-state.js', TIMER, []],
    ['a timer in main.js', 'modules/any/main.js', TIMER, []],
    ['a timer on the main side', 'modules/workflows/store.js', TIMER, []]
  ]) {
    it(`${expected.length ? 'reports' : 'allows'} ${label}`, async () => {
      assert.deepEqual(await messagesFor(filePath, code), expected)
    })
  }

  it('still names channels from CHANNELS inside the kernel', async () => {
    assert.equal((await messagesFor('modules/any/hooks/use-thing.js', "invoke('x')\n")).length, 1)
  })
})
