// @ts-check
// `npm run build:modules -- <outDir>`: bundle every module in modules/ (a folder with a
// module.json) into <outDir>/module-<id>.json, and list them in <outDir>/modules.json. The
// Release workflow ships both on the GitHub release; the owner signs the bundles there.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'

const MODULES_DIR = import.meta.dirname
const MODULE_ID = /^[a-z][a-z0-9-]{0,39}$/
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
// The app's bounds on a bundle's manifest (src/main/infrastructure/modules/signing.ts).
const VERSION_MAX = 50
const NAME_MAX = 100

/**
 * A module as Talyx installs it: what module.json says, and the files built from its folder.
 * @typedef {object} Bundle
 * @property {string} id
 * @property {string} name
 * @property {string} version
 * @property {number} apiVersion
 * @property {{ 'renderer.js': string, 'main.js'?: string, 'style.css'?: string }} files
 */

/**
 * Writes every module's bundle and the catalog into outDir; returns the catalog.
 * @param {{ modulesDir: string, outDir: string }} options
 */
export async function buildModules({ modulesDir, outDir }) {
  mkdirSync(outDir, { recursive: true })
  const ids = readdirSync(modulesDir, { withFileTypes: true })
    .filter((entry) => existsSync(join(modulesDir, entry.name, 'module.json')))
    .map((entry) => entry.name)
    .sort()
  const modules = []
  for (const id of ids) {
    const bundle = await buildModule(join(modulesDir, id), id)
    const file = `module-${id}.json`
    writeFileSync(join(outDir, file), JSON.stringify(bundle))
    const { name, version, apiVersion } = bundle
    modules.push({ id, name, version, apiVersion, file })
  }
  const catalog = { modules }
  writeFileSync(join(outDir, 'modules.json'), `${JSON.stringify(catalog, null, 2)}\n`)
  return catalog
}

/**
 * A module folder: module.json, renderer.jsx, and optionally main.js and style.css.
 * @param {string} dir
 * @param {string} id
 * @returns {Promise<Bundle>}
 */
export async function buildModule(dir, id) {
  const { name, version, apiVersion } = JSON.parse(readFileSync(join(dir, 'module.json'), 'utf8'))
  if (!MODULE_ID.test(id)) throw new Error(`modules/${id}: the folder name is not a module id.`)
  if (!VERSION.test(version) || version.length > VERSION_MAX)
    throw new Error(`modules/${id}: "${version}" is not x.y.z.`)
  if (typeof name !== 'string' || name.length < 1 || name.length > NAME_MAX)
    throw new Error(`modules/${id}: name must be 1-${NAME_MAX} characters.`)
  if (!Number.isInteger(apiVersion) || apiVersion < 1)
    throw new Error(`modules/${id}: apiVersion must be a positive integer.`)
  /** @type {Bundle['files']} */
  const files = { 'renderer.js': await bundleRenderer(join(dir, 'renderer.jsx')) }
  if (existsSync(join(dir, 'main.js'))) files['main.js'] = await bundleMain(join(dir, 'main.js'))
  if (existsSync(join(dir, 'style.css')))
    files['style.css'] = readFileSync(join(dir, 'style.css'), 'utf8')
  return { id, name, version, apiVersion, files }
}

/**
 * An ES module for the page. React comes from Talyx (window.talyxModuleHost), never bundled.
 * @param {string} entry
 */
async function bundleRenderer(entry) {
  return bundleText(entry, {
    format: 'esm',
    platform: 'browser',
    jsx: 'automatic',
    plugins: [talyxHostReact]
  })
}

/**
 * A CommonJS body for the main process; Node built-ins stay require() calls.
 * @param {string} entry
 */
async function bundleMain(entry) {
  return bundleText(entry, { format: 'cjs', platform: 'node' })
}

/**
 * @param {string} entry
 * @param {Omit<import('esbuild').BuildOptions, 'write'>} options
 */
async function bundleText(entry, options) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    target: 'es2022',
    logLevel: 'error',
    ...options
  })
  return /** @type {import('esbuild').OutputFile} */ (result.outputFiles[0]).text
}

/** @type {Record<string, string>} */
const HOST_EXPORTS = { react: 'React', 'react/jsx-runtime': 'jsxRuntime' }

/** @type {import('esbuild').Plugin} */
const talyxHostReact = {
  name: 'talyx-host-react',
  setup(builder) {
    builder.onResolve({ filter: /^react(\/jsx-runtime)?$/ }, ({ path }) => ({
      path,
      namespace: 'talyx-host'
    }))
    builder.onLoad({ filter: /.*/, namespace: 'talyx-host' }, ({ path }) => ({
      contents: `module.exports = window.talyxModuleHost.${HOST_EXPORTS[path]}`,
      loader: 'js'
    }))
  }
}

if (import.meta.main) {
  const outDir = process.argv[2]
  if (!outDir)
    throw new Error('Name the folder to write the bundles to: npm run build:modules -- <dir>')
  const { modules } = await buildModules({ modulesDir: MODULES_DIR, outDir: resolve(outDir) })
  for (const { file, version } of modules) console.log(`wrote ${file} (${version})`)
}
