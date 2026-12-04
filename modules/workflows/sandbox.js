// @ts-check
// A test run's Run a command step: the command runs in a throwaway copy of the workflow's repo (a
// git clone with no remote, in a folder under the system tmpdir), never in the user’s checkout,
// and the copy is removed after. A workflow with no repo yet runs it in an empty folder there.
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * What a command did: its exit code (null when it was stopped or timed out), the end of what it
 * printed, how long it took, and where it ran.
 * @typedef {{ exitCode: number | null, output: string, ms: number, where: 'copy' | 'empty' }} CommandResult
 */

const OUTPUT_KEPT = 8000
const MAX_BUFFER = 16 * 1024 * 1024
export const COMMAND_TIMEOUT_MS = 10 * 60_000

/**
 * Runs `command` in a throwaway copy of `folder` (a git checkout), or in an empty folder. Aborting
 * `signal` stops it, with every process it started.
 * @param {{ command: string, folder: string | null, timeoutMs?: number, signal?: AbortSignal }} input
 * @returns {Promise<CommandResult>}
 */
export async function runInThrowawayCopy({
  command,
  folder,
  timeoutMs = COMMAND_TIMEOUT_MS,
  signal = new AbortController().signal
}) {
  const root = mkdtempSync(join(tmpdir(), 'workflows-test-'))
  const copy = join(root, 'repo')
  try {
    if (folder) await copyCheckout(folder, copy)
    else mkdirSync(copy)
    const started = Date.now()
    const { exitCode, output } = await shell(command, copy, { timeoutMs, signal })
    return { exitCode, output, ms: Date.now() - started, where: folder ? 'copy' : 'empty' }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/**
 * A clone of the checkout's HEAD at `copy`, with no remote, so nothing run there reaches the
 * checkout's refs, config or remote. Its objects are read from the checkout's (git's alternates),
 * which a clone never writes. Its dependencies are a copy of the checkout's: a fresh clone has
 * none, and installing them would take minutes.
 * @param {string} folder
 * @param {string} copy
 */
async function copyCheckout(folder, copy) {
  /** @param {string[]} args */
  const git = async (args) => {
    const done = await run('git', args, folder)
    if (done.exitCode !== 0)
      throw new Error(`Could not make a throwaway copy of ${folder}: ${done.output.trim()}`)
    return done.output.trim()
  }
  const head = await git(['-C', folder, 'rev-parse', 'HEAD'])
  await git(['clone', '--quiet', '--shared', '--no-checkout', folder, copy])
  await git(['-C', copy, 'checkout', '--quiet', '--detach', head])
  await git(['-C', copy, 'remote', 'remove', 'origin'])
  const deps = join(folder, 'node_modules')
  if (existsSync(deps)) await copyFolder(deps, join(copy, 'node_modules'))
}

/**
 * Copies `from` to `to` as a copy-on-write clone where the disk can (APFS, Btrfs, XFS), else byte
 * by byte.
 * ponytail: off a copy-on-write disk the plain copy takes time and room in step with node_modules;
 * a repo with other untracked deps installs them itself.
 * @param {string} from
 * @param {string} to
 */
async function copyFolder(from, to) {
  const clone = process.platform === 'darwin' ? ['-cR'] : ['-R', '--reflink=auto']
  // A byte-by-byte copy of a big node_modules can take minutes: as long as a command may.
  if ((await run('cp', [...clone, from, to], from, COMMAND_TIMEOUT_MS)).exitCode === 0) return
  rmSync(to, { recursive: true, force: true })
  const plain = await run('cp', ['-R', from, to], from, COMMAND_TIMEOUT_MS)
  if (plain.exitCode !== 0) throw new Error(`Could not copy ${from}: ${plain.output.trim()}`)
}

/**
 * Runs the command in a shell of its own process group, so a timeout or `signal` stops the shell
 * and everything it started; what it left running when it ended is stopped too.
 * @param {string} command
 * @param {string} cwd
 * @param {{ timeoutMs: number, signal: AbortSignal }} limits
 * @returns {Promise<{ exitCode: number | null, output: string }>}
 */
function shell(command, cwd, { timeoutMs, signal }) {
  return new Promise((resolve) => {
    const child = spawn('/bin/sh', ['-c', command], {
      cwd,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let output = ''
    let stopped = false
    /** @param {Buffer} chunk */
    const keep = (chunk) => (output = `${output}${chunk}`.slice(-OUTPUT_KEPT))
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    const killGroup = () => {
      try {
        process.kill(-(/** @type {number} */ (child.pid)), 'SIGKILL')
      } catch {
        // The group is gone already.
      }
    }
    const stop = () => {
      stopped = true
      killGroup()
    }
    const timer = setTimeout(stop, timeoutMs)
    signal.addEventListener('abort', stop)
    if (signal.aborted) stop()
    /** @type {number | null} */
    let code = null
    child.on('exit', (exitCode) => {
      code = exitCode
      // A child still holding the output open would keep it from closing.
      killGroup()
    })
    /** @param {number | null} exitCode */
    const end = (exitCode) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      resolve({ exitCode, output })
    }
    child.on('error', (error) => {
      keep(Buffer.from(error.message))
      end(null)
    })
    child.on('close', () => end(stopped ? null : code))
  })
}

/**
 * @param {string} file
 * @param {string[]} args
 * @param {string} cwd
 * @param {number} [timeoutMs]
 * @returns {Promise<{ exitCode: number | null, output: string }>}
 */
function run(file, args, cwd, timeoutMs = 60_000) {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { cwd, timeout: timeoutMs, maxBuffer: MAX_BUFFER },
      (error, stdout, stderr) => {
        const output = `${stdout}${stderr}`.slice(-OUTPUT_KEPT)
        if (!error) return resolve({ exitCode: 0, output })
        const code = /** @type {{ code?: unknown }} */ (error).code
        resolve({
          exitCode: typeof code === 'number' ? code : null,
          output: output || error.message
        })
      }
    )
  })
}
