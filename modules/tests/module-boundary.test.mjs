import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { ESLint } from 'eslint'
import {
  MAIN_NO_REACT,
  RENDERER_NO_MAIN,
  RENDERER_NO_NODE,
  boundaryBlocks,
  moduleDirs,
  moduleGraph,
  ROOT,
  CONFIG_FILE as CONFIG
} from '../eslint.config.mjs'

// The main/renderer boundary inside a module (#32, rule 3). The lint blocks see static imports;
// this walk also sees dynamic import() and require(), over the same graph the release build uses.

const REACT_PACKAGE = /(^|\/)react(-dom)?(\/|$)/

/** Each import of every file reachable from `entry` in module `dir`: `{ file, spec, path, external }`. */
function importsReachableFrom(dir, entry) {
  return Object.entries(moduleGraph(dir, entry)).flatMap(([file, { imports }]) =>
    imports.map(({ path, original, external = false }) => ({
      file,
      spec: original ?? path,
      path,
      external
    }))
  )
}

function violation(rule, { file, spec }) {
  return `${file} imports ${spec}: ${rule}`
}

/** Every import in module `dir` that crosses the boundary, as readable lines. */
function boundaryViolations(dir) {
  const renderer = importsReachableFrom(dir, 'renderer.jsx')
  const main = importsReachableFrom(dir, 'main.js')
  return [
    ...renderer
      .filter((i) => i.external && isBuiltin(i.path))
      .map((i) => violation(RENDERER_NO_NODE, i)),
    ...renderer
      .filter((i) => !i.external && i.path === 'main.js')
      .map((i) => violation(RENDERER_NO_MAIN, i)),
    ...main
      .filter((i) => (i.external ? REACT_PACKAGE.test(i.path) : i.path.endsWith('.jsx')))
      .map((i) => violation(MAIN_NO_REACT, i))
  ].sort()
}

/** A module folder holding `files` (path to text), removed when test `t` ends. */
function moduleWith(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'talyx-boundary-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  return dir
}

describe('main/renderer boundary', () => {
  for (const dir of moduleDirs()) {
    it(`holds in ${dir}`, () => {
      assert.ok(existsSync(join(dir, 'renderer.jsx')), 'every module has a renderer.jsx')
      assert.deepEqual(buildFailures(boundaryBlocks(dir)), [])
      assert.deepEqual(boundaryViolations(dir), [])
    })
  }

  it('catches Node reached from the renderer through a shared file', (t) => {
    const dir = moduleWith(t, {
      'renderer.jsx': "import { useState } from 'react'\nimport { read } from './shared.js'\n",
      'main.js': "import { read } from './shared.js'\n",
      'shared.js': "import {\n  readFileSync\n} from 'node:fs'\nexport const read = readFileSync\n"
    })
    assert.deepEqual(boundaryViolations(dir), [`shared.js imports node:fs: ${RENDERER_NO_NODE}`])
  })

  it('catches main.js, a dynamic import and a require of Node reached from the renderer', (t) => {
    const dir = moduleWith(t, {
      'renderer.jsx': "import './shared'\n// import('node:os')\n",
      'main.js': 'export const activate = () => {}\n',
      'shared.js':
        "import './main.js'\nexport const load = () => import(`node:fs`)\nexport const os = () => require('os')\n"
    })
    assert.deepEqual(boundaryViolations(dir), [
      `shared.js imports ./main.js: ${RENDERER_NO_MAIN}`,
      `shared.js imports node:fs: ${RENDERER_NO_NODE}`,
      `shared.js imports os: ${RENDERER_NO_NODE}`
    ])
  })

  it('catches React reached from main.js through a shared file', (t) => {
    const dir = moduleWith(t, {
      'renderer.jsx': "import { Row } from './shared.js'\n",
      'main.js': "import { Row } from './shared.js'\nimport './react/helpers.js'\n",
      'shared.js': "export { Row } from './row.jsx'\n",
      'row.jsx': "import { useState } from 'react'\nexport const Row = useState\n",
      'react/helpers.js': ''
    })
    assert.deepEqual(boundaryViolations(dir), [
      `row.jsx imports react: ${MAIN_NO_REACT}`,
      `shared.js imports ./row.jsx: ${MAIN_NO_REACT}`
    ])
  })
})

/** The message of each block that fails lint because its entry does not build. */
function buildFailures(blocks) {
  return blocks
    .filter((block) => block.rules['local/module-builds'])
    .map((block) => block.rules['local/module-builds'][1])
}

/** The files of each import-rule block, relative to `dir`. */
function sideFiles(dir, blocks) {
  return blocks
    .filter((block) => block.rules['no-restricted-imports'])
    .map((block) => block.files.map((file) => file.slice(dir.length + 1)))
}

describe('a module that does not build', () => {
  it('fails lint on renderer.jsx and keeps the main side checked', (t) => {
    const dir = moduleWith(t, {
      'renderer.jsx': "import './missing.js'\n",
      'main.js': "import './helper.js'\n",
      'helper.js': ''
    })
    const blocks = boundaryBlocks(dir)
    const [message, ...more] = buildFailures(blocks)
    assert.deepEqual(more, [])
    assert.match(message, /\/renderer\.jsx does not build/)
    assert.match(message, /renderer\.jsx:1: Could not resolve "\.\/missing\.js"/)
    assert.match(message, /Fix that, and the import rules apply again\.$/)
    assert.deepEqual(blocks[0].files, [`${dir}/renderer.jsx`])
    assert.deepEqual(sideFiles(dir, blocks), [['helper.js', 'main.js']])
  })

  it('fails lint on main.js and keeps the renderer side checked', (t) => {
    const dir = moduleWith(t, {
      'renderer.jsx': "import './view.js'\n",
      'view.js': '',
      'main.js': 'export const activate = (\n'
    })
    const blocks = boundaryBlocks(dir)
    assert.deepEqual(blocks[0].files, [`${dir}/main.js`])
    const [message, ...more] = buildFailures(blocks)
    assert.deepEqual(more, [])
    assert.match(message, /\/main\.js does not build/)
    assert.deepEqual(sideFiles(dir, blocks), [['view.js', 'renderer.jsx']])
  })

  it('reports both entries at once when neither builds', (t) => {
    const dir = moduleWith(t, {
      'renderer.jsx': "import './missing.js'\n",
      'main.js': "import './gone.js'\n"
    })
    const blocks = boundaryBlocks(dir)
    assert.deepEqual(
      blocks.map((block) => block.files),
      [[`${dir}/renderer.jsx`], [`${dir}/main.js`]]
    )
    assert.equal(buildFailures(blocks).length, 2)
    assert.deepEqual(sideFiles(dir, blocks), [])
  })
})

describe('the boundary lint rules', () => {
  const eslint = new ESLint({ cwd: ROOT, overrideConfigFile: CONFIG })
  const messagesFor = async (filePath, code) => {
    const [result] = await eslint.lintText(code, { filePath })
    return result.messages.filter((m) => m.ruleId === 'no-restricted-imports').map((m) => m.message)
  }

  // The workflows files stand for their side as the import graph places them: page-state.js is
  // renderer only, store.js main only, github.js shared.
  for (const [label, filePath, code, message] of [
    ['a .jsx importing node:*', 'modules/any/view.jsx', "import 'node:fs'\n", RENDERER_NO_NODE],
    ['a .jsx importing a bare built-in', 'modules/any/view.jsx', "import 'fs'\n", RENDERER_NO_NODE],
    ['a .jsx importing main.js', 'modules/any/view.jsx', "import './main.js'\n", RENDERER_NO_MAIN],
    ['a .jsx importing main', 'modules/any/hooks/use.jsx', "import '../main'\n", RENDERER_NO_MAIN],
    ['main.js importing React', 'modules/any/main.js', "import 'react'\n", MAIN_NO_REACT],
    ['main.js importing a .jsx', 'modules/any/main.js', "import './row.jsx'\n", MAIN_NO_REACT],
    [
      'a renderer .js importing Node',
      'modules/workflows/page-state.js',
      "import 'node:fs'\n",
      RENDERER_NO_NODE
    ],
    ['a main .js importing React', 'modules/workflows/store.js', "import 'react'\n", MAIN_NO_REACT],
    [
      'a shared .js importing Node',
      'modules/workflows/github.js',
      "import 'os'\n",
      RENDERER_NO_NODE
    ],
    [
      'a shared .js importing React',
      'modules/workflows/github.js',
      "import 'react'\n",
      MAIN_NO_REACT
    ]
  ]) {
    it(`reports ${label} and names the move`, async () => {
      const messages = await messagesFor(filePath, code)
      assert.equal(messages.length, 1, messages.join('\n'))
      assert.ok(messages[0].endsWith(message), messages[0])
    })
  }

  for (const [label, filePath, code] of [
    ['a .jsx importing a lib/main.js', 'modules/any/view.jsx', "import './lib/main.js'\n"],
    ['a main .js importing Node', 'modules/workflows/store.js', "import 'node:fs'\n"],
    ['a renderer .js importing React', 'modules/workflows/page-state.js', "import 'react'\n"]
  ]) {
    it(`allows ${label}`, async () => {
      assert.deepEqual(await messagesFor(filePath, code), [])
    })
  }
})
