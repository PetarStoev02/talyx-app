import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ESLint, Linter } from 'eslint'
import {
  CHANNEL_LITERAL,
  moduleDirs,
  moduleGraph,
  ROOT,
  CONFIG_FILE as CONFIG
} from '../eslint.config.mjs'

// #31 (M2): each module's CHANNELS table is the only list of the names its main side handles and
// its renderer invokes. A name with no handler fails in the app at runtime; one nobody invokes is
// dead code on the main side.

async function load(dir, file) {
  return import(pathToFileURL(join(ROOT, dir, file)).href)
}

/** The names main.js registers, driven through activate with a fake ctx and gh. */
async function handled(dir) {
  const { activate } = await load(dir, 'main.js')
  const dataDir = mkdtempSync(join(tmpdir(), 'channels-'))
  const names = []
  try {
    const log = { info() {}, warn() {}, error() {} }
    activate({ dataDir, log, handle: (name) => names.push(name) }, async () => '')
  } finally {
    rmSync(dataDir, { recursive: true, force: true })
  }
  return names
}

/** Each CHANNELS key the renderer side names, read from the syntax tree so comments and strings never count. */
function invokedKeys(dir) {
  const keys = new Set()
  const collect = {
    create: () => ({
      'MemberExpression[object.name="CHANNELS"][computed=false]': (node) =>
        keys.add(node.property.name)
    })
  }
  const config = {
    files: ['**/*.{js,jsx,mjs}'],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { channels: { rules: { collect } } },
    rules: { 'channels/collect': 'error' }
  }
  const linter = new Linter()
  for (const file of Object.keys(moduleGraph(dir, 'renderer.jsx'))) {
    const [fatal] = linter
      .verify(readFileSync(join(ROOT, dir, file), 'utf8'), config, file)
      .filter((message) => message.fatal)
    assert.equal(fatal, undefined, `${file} does not parse`)
  }
  return keys
}

for (const dir of moduleDirs()) {
  describe(`${dir} channels`, async () => {
    const { CHANNELS } = await load(dir, 'channels.js')

    it('is a frozen table of distinct names', () => {
      assert.ok(Object.isFrozen(CHANNELS))
      const names = Object.values(CHANNELS)
      assert.equal(new Set(names).size, names.length)
    })

    it('has exactly one handler for each name in the table', async () => {
      const names = await handled(dir)
      assert.deepEqual([...names].sort(), Object.values(CHANNELS).sort())
    })

    it('invokes every name, and only names in the table', () => {
      const keys = invokedKeys(dir)
      assert.deepEqual(
        [...keys].filter((key) => !Object.hasOwn(CHANNELS, key)),
        [],
        'unknown keys'
      )
      assert.deepEqual(
        Object.keys(CHANNELS).filter((key) => !keys.has(key)),
        [],
        'never invoked'
      )
    })
  })
}

describe('the channel lint', () => {
  it('rejects a string channel name in invoke and ctx.handle', async () => {
    const source = "invoke('issues')\nctx.handle(`issues`, () => 1)\ninvoke(CHANNELS.ISSUES)\n"
    const [result] = await new ESLint({ cwd: ROOT, overrideConfigFile: CONFIG }).lintText(source, {
      filePath: join(ROOT, 'modules/workflows/channel-lint-probe.js')
    })
    const hits = result.messages.filter((message) => message.ruleId === 'no-restricted-syntax')
    assert.deepEqual(
      hits.map(({ line, message }) => [line, message]),
      [
        [1, CHANNEL_LITERAL],
        [2, CHANNEL_LITERAL]
      ]
    )
  })
})
