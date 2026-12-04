import { defineConfig } from 'eslint/config'
import js from '@eslint/js'
import eslintConfigPrettier from '@electron-toolkit/eslint-config-prettier'
import eslintPluginReact from 'eslint-plugin-react'
import eslintPluginReactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import { buildSync } from 'esbuild'
import { existsSync, readdirSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { join, resolve } from 'node:path'

// Ported from the app's eslint.config.mjs, minus its TypeScript rules.
const NO_EM_DASH_MESSAGE = 'Em dashes are banned. Rewrite the sentence.'
// Built from parts so this file does not contain the characters it bans.
const BANNED_SPELLINGS = [String.fromCharCode(0x2014), '\\' + 'u2014', '&m' + 'dash;']

const localPlugin = {
  rules: {
    'no-em-dash': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        return {
          Program() {
            const text = context.sourceCode.text
            for (const spelling of BANNED_SPELLINGS) {
              for (
                let at = text.indexOf(spelling);
                at !== -1;
                at = text.indexOf(spelling, at + 1)
              ) {
                const start = context.sourceCode.getLocFromIndex(at)
                const end = context.sourceCode.getLocFromIndex(at + spelling.length)
                context.report({ loc: { start, end }, message: NO_EM_DASH_MESSAGE })
              }
            }
          }
        }
      }
    },
    // Reports its one option on the file it is set for; see buildFailureBlock.
    'module-builds': {
      meta: { type: 'problem', schema: [{ type: 'string' }] },
      create(context) {
        return {
          Program(node) {
            context.report({ node, message: context.options[0] })
          }
        }
      }
    }
  }
}

// The main/renderer boundary inside a module (#32, rule 3). A file's side comes from the module's
// import graph, not its name: github.js is shared because main.js and run-detail.jsx both import
// it. The globs on *.jsx and main.js cover a file before anything imports it.
export const RENDERER_NO_NODE =
  'The renderer runs in the page, without Node. Do the work in main.js behind ctx.handle and call it through invoke(action, input).'
export const RENDERER_NO_MAIN =
  'Renderer files never import the main side. Call it through invoke(action, input), or move the pure code it needs into a shared file that imports neither React nor node:*.'
export const CHANNEL_LITERAL =
  'Name the channel from CHANNELS (./channels.js), not a string, so tests/channels.test.mjs can match each invoke to its ctx.handle.'
export const MAIN_NO_REACT =
  'main.js runs in the main process, without React. Return data from a ctx.handle handler and draw it in a .jsx file.'

// The module kernel (#32, rules 1 and 2): effects and timers live in named hooks under hooks/,
// in page-state.js, or on the main side; every other file in a module composes those hooks.
export const EFFECT_OUTSIDE_KERNEL =
  'Effects live in a named hook under modules/<id>/hooks/. Name what this one does (useSomething), put it there, and import it.'
export const TIMER_OUTSIDE_KERNEL =
  'Timers live in a named hook under modules/<id>/hooks/. Name what this one waits for (useSomething), put it there, and import it.'
const EFFECT_NAME = '/^use(Layout|Insertion)?Effect$/'
const TIMER_NAME = '/^(setTimeout|setInterval|requestAnimationFrame|requestIdleCallback)$/'
// Any use of the name, not only a call: React.useEffect, window['setTimeout'], an aliased import
// (`useEffect as run`, its imported name) and `const later = setTimeout` all count, as do object
// keys and `typeof setTimeout`, on purpose. Each use reports once: a plain import's local name and
// a shorthand property's value are skipped, and a re-export reports on its specifier.
const KERNEL_RULES = [
  [EFFECT_NAME, EFFECT_OUTSIDE_KERNEL],
  [TIMER_NAME, TIMER_OUTSIDE_KERNEL]
].flatMap(([name, message]) =>
  [
    `Identifier[name=${name}]:not(ImportSpecifier > .local):not(Property[shorthand=true] > .value):not(ExportSpecifier > *)`,
    `ExportSpecifier[local.name=${name}]`,
    `MemberExpression[computed=true][property.value=${name}]`
  ].map((selector) => ({ selector, message }))
)
const KERNEL_FILES = ['modules/*/hooks/**', 'modules/*/page-state.js', 'modules/*/main.js']

const MODULES = 'modules'
const TOOLING = ['modules/tests/**', 'modules/*.mjs']
// The repo root: patterns here are relative to it, as `eslint -c modules/eslint.config.mjs` runs
// from there (`npm run lint`), and paths resolve from this file so any cwd finds them.
export const ROOT = resolve(import.meta.dirname, '..')
/** For tests that lint text: the app's own config sits at ROOT, so name this one. */
export const CONFIG_FILE = import.meta.filename
// Bare names only; the node: spellings fall to the `node:*` pattern.
const BARE_NODE_BUILTINS = builtinModules.filter((name) => !name.startsWith('node:'))
const RENDERER_IMPORTS = {
  paths: BARE_NODE_BUILTINS.map((name) => ({ name, message: RENDERER_NO_NODE })),
  patterns: [
    { group: ['node:*'], message: RENDERER_NO_NODE },
    // The module's own main.js, with or without its extension; a lib/main.js stays allowed.
    { regex: '^(\\./|(\\.\\./)+)main(\\.js)?$', message: RENDERER_NO_MAIN }
  ]
}
const MAIN_IMPORTS = {
  paths: ['react', 'react-dom'].map((name) => ({ name, message: MAIN_NO_REACT })),
  patterns: [{ group: ['react/*', 'react-dom/*', '*.jsx'], message: MAIN_NO_REACT }]
}
// One block per side: a later block replaces a rule's options instead of adding to them.
const SHARED_IMPORTS = {
  paths: [...RENDERER_IMPORTS.paths, ...MAIN_IMPORTS.paths],
  patterns: [...RENDERER_IMPORTS.patterns, ...MAIN_IMPORTS.patterns]
}

/** The folder of each module under modules/. */
export function moduleDirs() {
  return readdirSync(join(ROOT, MODULES), { withFileTypes: true })
    .filter((entry) => existsSync(join(ROOT, MODULES, entry.name, 'module.json')))
    .map((entry) => join(MODULES, entry.name))
}

/**
 * esbuild's metafile inputs for everything reachable from `entry` in module `dir`, keyed by path
 * relative to `dir`, resolved by the release bundler. Platform `node`, so a Node built-in shows up
 * as an external import instead of a build error.
 */
export function moduleGraph(dir, entry) {
  if (!existsSync(resolve(ROOT, dir, entry))) return {}
  const { metafile } = buildSync({
    entryPoints: [entry],
    absWorkingDir: resolve(ROOT, dir),
    bundle: true,
    write: false,
    metafile: true,
    platform: 'node',
    packages: 'external',
    format: 'esm',
    logLevel: 'silent'
  })
  return metafile.inputs
}

const CHANNEL_RULES = [
  "[callee.name='invoke']",
  "[callee.object.name='ctx'][callee.property.name='handle']"
].map((callee) => ({
  selector: `CallExpression${callee}[arguments.0.type=/^(Literal|TemplateLiteral)$/]`,
  message: CHANNEL_LITERAL
}))

function kernelBlock(files) {
  return { files, rules: { 'no-restricted-syntax': ['error', ...CHANNEL_RULES] } }
}

function restrictImports(files, options) {
  return { files, rules: { 'no-restricted-imports': ['error', options] } }
}

/**
 * A block that fails lint on `entry` when its graph does not build (a parse error, an import that
 * does not resolve), so the boundary is never skipped in silence and the config still loads.
 */
function buildFailureBlock(dir, entry, error) {
  if (!Array.isArray(error.errors)) throw error
  const where = ({ location }) => (location ? `${location.file}:${location.line}: ` : '')
  const reasons = error.errors.map((e) => `${where(e)}${e.text}`).join('; ')
  const message = `${dir}/${entry} does not build, so the boundary rules cannot follow its imports (${reasons}). Fix that, and the import rules apply again.`
  return {
    files: [`${dir}/${entry}`],
    rules: { 'local/module-builds': ['error', message] }
  }
}

/** Blocks for the files each module's renderer.jsx and main.js reach, by the side that reaches them. */
export function boundaryBlocks(dir) {
  const failures = []
  // An entry that does not build reaches nothing here, so the other side's files keep their rules.
  const reachFrom = (entry) => {
    try {
      return Object.keys(moduleGraph(dir, entry))
    } catch (error) {
      failures.push(buildFailureBlock(dir, entry, error))
      return []
    }
  }
  const renderer = reachFrom('renderer.jsx')
  const main = reachFrom('main.js')
  const inDir = (files) => files.map((file) => `${dir}/${file}`)
  const shared = renderer.filter((file) => main.includes(file))
  const sides = [
    [renderer.filter((file) => !shared.includes(file)), RENDERER_IMPORTS],
    [main.filter((file) => !shared.includes(file)), MAIN_IMPORTS],
    [shared, SHARED_IMPORTS]
  ]
    .filter(([files]) => files.length > 0)
    .map(([files, options]) => restrictImports(inDir(files), options))
  // The main side is kernel: it has no React, and its timers are process work.
  const mainOnly = main.filter((file) => !shared.includes(file))
  const kernel = mainOnly.length > 0 ? [kernelBlock(inDir(mainOnly))] : []
  return [...failures, ...sides, ...kernel]
}

export default defineConfig(
  { ignores: ['**/node_modules'] },
  js.configs.recommended,
  eslintPluginReact.configs.flat.recommended,
  eslintPluginReact.configs.flat['jsx-runtime'],
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    // Talyx's React; modules get it from the host, so it is not installed here.
    settings: { react: { version: '19.2' } }
  },
  {
    files: ['**/*.{js,jsx,mjs}'],
    plugins: { 'react-hooks': eslintPluginReactHooks },
    rules: eslintPluginReactHooks.configs.recommended.rules
  },
  {
    plugins: { local: localPlugin },
    rules: {
      'local/no-em-dash': 'error',
      // Dropping a key by destructuring names it, and the name goes unused on purpose.
      'no-unused-vars': ['error', { ignoreRestSiblings: true }],
      // Props get their contract from @ts-check (#31, M1), not runtime propTypes; the app, in
      // TypeScript, never runs this rule either.
      'react/prop-types': 'off',
      'no-warning-comments': [
        'error',
        { terms: ['todo', 'fixme', 'hack', 'for now', 'temporary'], location: 'anywhere' }
      ]
    }
  },
  {
    files: ['modules/**'],
    // The tests and tooling beside the modules are not module code.
    ignores: [...TOOLING],
    rules: {
      'no-restricted-syntax': ['error', ...CHANNEL_RULES, ...KERNEL_RULES]
    }
  },
  // A later block replaces the rule's options, so the kernel keeps only the channel rule.
  kernelBlock(KERNEL_FILES),
  restrictImports(['modules/*/**/*.jsx'], RENDERER_IMPORTS),
  restrictImports(['modules/*/main.js'], MAIN_IMPORTS),
  ...moduleDirs().flatMap(boundaryBlocks),
  eslintConfigPrettier
)
