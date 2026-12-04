import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { activate } from '../workflows/main.js'
import { CHANNELS } from '../workflows/channels.js'
import { writeStore, readStore } from '../workflows/store.js'
import { runInThrowawayCopy } from '../workflows/sandbox.js'

/** A git checkout with one commit and a node_modules folder, as a user's repo would be. */
function checkout() {
  const folder = mkdtempSync(join(tmpdir(), 'wf-sandbox-repo-'))
  const git = (/** @type {string[]} */ ...args) =>
    execFileSync('git', ['-C', folder, ...args], { stdio: 'ignore' })
  git('init', '-q')
  writeFileSync(join(folder, 'README.md'), 'hello\n')
  git('add', '.')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'first')
  mkdirSync(join(folder, 'node_modules'))
  writeFileSync(join(folder, 'node_modules', 'dep.js'), '')
  return folder
}

const worktrees = (/** @type {string} */ folder) =>
  execFileSync('git', ['-C', folder, 'worktree', 'list'], { encoding: 'utf8' }).trim().split('\n')

/** The checkout's refs and config as git reads them, to compare before and after. */
const gitState = (/** @type {string} */ folder) =>
  ['show-ref', 'config --local --list'].map((args) =>
    execFileSync('git', ['-C', folder, ...args.split(' ')], { encoding: 'utf8' })
  )

/** Whether the process is gone, giving it up to a second to be reaped. */
async function gone(/** @type {number} */ pid) {
  for (let tries = 0; tries < 20; tries += 1) {
    try {
      process.kill(pid, 0)
    } catch {
      return true
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return false
}

/** A command that starts a long-lived child and writes its pid to a file outside the copy. */
function spawnsChild() {
  const pidFile = join(mkdtempSync(join(tmpdir(), 'wf-sandbox-pid-')), 'pid')
  return {
    command: `sleep 30 & echo $! > ${pidFile}; wait`,
    pid: () => Number(readFileSync(pidFile, 'utf8'))
  }
}

describe('a test command in a throwaway copy', () => {
  it('should run in a copy of the repo with its dependencies, leaving the checkout as it was', async () => {
    const folder = checkout()
    const result = await runInThrowawayCopy({
      command: 'cat README.md && ls node_modules && touch made-by-test && pwd',
      folder
    })
    assert.equal(result.exitCode, 0)
    assert.equal(result.where, 'copy')
    assert.match(result.output, /hello\ndep\.js\n/)
    assert.doesNotMatch(result.output, new RegExp(folder))
    assert.equal(existsSync(join(folder, 'made-by-test')), false)
    assert.equal(worktrees(folder).length, 1)
  })

  it('should leave the checkout’s dependencies whole when the command wipes the copy’s', async () => {
    const folder = checkout()
    const result = await runInThrowawayCopy({
      command: 'rm -rf node_modules/* && ls node_modules | wc -l',
      folder
    })
    assert.equal(result.exitCode, 0)
    assert.match(result.output.trim(), /^0$/)
    assert.deepEqual(readdirSync(join(folder, 'node_modules')), ['dep.js'])
  })

  it('should leave the checkout’s refs, config and remote alone, as the copy has no remote', async () => {
    const folder = checkout()
    const remote = mkdtempSync(join(tmpdir(), 'wf-remote-'))
    execFileSync('git', ['init', '-q', '--bare', remote])
    execFileSync('git', ['-C', folder, 'remote', 'add', 'origin', remote])
    const branch = execFileSync('git', ['-C', folder, 'branch', '--show-current'], {
      encoding: 'utf8'
    }).trim()
    const before = gitState(folder)
    const result = await runInThrowawayCopy({
      command: [
        'echo "remotes: $(git remote | wc -l | tr -d " ")"',
        'git tag v9',
        'git config user.name changed',
        `git branch -D ${branch}`,
        'git push origin HEAD:refs/heads/pushed 2>/dev/null || echo no-push'
      ].join('; '),
      folder
    })
    assert.match(result.output, /remotes: 0\n/)
    assert.match(result.output, /no-push/)
    assert.deepEqual(gitState(folder), before)
    assert.equal(
      execFileSync('git', ['-C', remote, 'for-each-ref'], { encoding: 'utf8' }).trim(),
      ''
    )
  })

  it('should give a failing command its exit code and output', async () => {
    const result = await runInThrowawayCopy({ command: 'echo broken >&2; exit 3', folder: null })
    assert.equal(result.exitCode, 3)
    assert.equal(result.where, 'empty')
    assert.match(result.output, /broken/)
  })

  it('should stop a command that runs too long', async () => {
    const result = await runInThrowawayCopy({ command: 'sleep 5', folder: null, timeoutMs: 100 })
    assert.equal(result.exitCode, null)
  })

  it('should stop everything a command started when it runs too long', async () => {
    const child = spawnsChild()
    const result = await runInThrowawayCopy({
      command: child.command,
      folder: null,
      timeoutMs: 300
    })
    assert.equal(result.exitCode, null)
    assert.ok(await gone(child.pid()))
  })

  it('should stop everything a command started on Stop', async () => {
    const child = spawnsChild()
    const controller = new AbortController()
    const running = runInThrowawayCopy({
      command: child.command,
      folder: null,
      signal: controller.signal
    })
    setTimeout(() => controller.abort(), 300)
    assert.equal((await running).exitCode, null)
    assert.ok(await gone(child.pid()))
  })

  it('should leave no temporary folder behind', async () => {
    const before = readdirSync(tmpdir()).filter((name) => name.startsWith('workflows-test-')).length
    await runInThrowawayCopy({ command: 'true', folder: null })
    const after = readdirSync(tmpdir()).filter((name) => name.startsWith('workflows-test-')).length
    assert.equal(after, before)
  })
})

describe('the page asking main to run a test command', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'wf-sandbox-data-'))
  /** @type {Record<string, (input: unknown) => unknown>} */
  const handlers = {}
  activate(
    /** @type {any} */ ({
      dataDir,
      handle: (name, fn) => (handlers[name] = fn),
      log: { info() {} }
    })
  )
  const ask = (/** @type {unknown} */ input) => handlers[CHANNELS.TEST_COMMAND](input)

  it("should run it in a copy of the workflow's own repo", async () => {
    const folder = checkout()
    writeStore(dataDir, {
      ...readStore(dataDir),
      repos: [{ repo: 'acme/web', workflowId: 'fix', folder }]
    })
    const result = /** @type {any} */ (await ask({ command: 'cat README.md', workflowId: 'fix' }))
    assert.equal(result.where, 'copy')
    assert.match(result.output, /hello/)
  })

  it('should stop the command when the page cancels its run', async () => {
    const child = spawnsChild()
    const running = ask({ command: child.command, workflowId: null, run: 'stop-me' })
    setTimeout(() => handlers[CHANNELS.CANCEL_TEST_COMMAND]({ run: 'stop-me' }), 300)
    assert.equal(/** @type {any} */ (await running).exitCode, null)
    assert.ok(await gone(child.pid()))
  })

  it('should run it in an empty folder for a workflow with no repo yet', async () => {
    const result = /** @type {any} */ (await ask({ command: 'ls | wc -l', workflowId: null }))
    assert.equal(result.where, 'empty')
    assert.match(result.output.trim(), /^0$/)
  })

  for (const command of ['', 'a\nb', 'x'.repeat(501), 7])
    it(`should refuse ${JSON.stringify(command).slice(0, 20)}`, () => {
      assert.throws(() => ask({ command, workflowId: null }), /one command line/)
    })
})
