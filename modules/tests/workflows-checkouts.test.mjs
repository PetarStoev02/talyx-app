import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { displayPath, findCheckouts, isCheckoutOf, repoOfUrl } from '../workflows/checkouts.js'

/** A home folder with checkouts in it, each a .git/config with its remotes. */
function home(checkouts) {
  // Real path: macOS's tmp folder is a link (/var to /private/var), and checkouts come back real.
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'wf-home-')))
  for (const [path, remotes] of Object.entries(checkouts)) {
    mkdirSync(join(dir, path, '.git'), { recursive: true })
    const config = Object.entries(remotes)
      .map(([name, url]) => `[remote "${name}"]\n\turl = ${url}\n`)
      .join('')
    writeFileSync(join(dir, path, '.git', 'config'), config)
  }
  return dir
}

describe('finding where a repo is cloned', () => {
  it('finds a checkout in ~/Code by its origin remote', () => {
    const dir = home({
      'Code/api': { origin: 'git@github.com:acme/api.git' },
      'Code/web': { origin: 'https://github.com/acme/web' }
    })
    assert.deepEqual(findCheckouts('acme/api', dir), [join(dir, 'Code/api')])
  })

  it('finds a checkout one level deeper, as owner/repo, and in other code folders', () => {
    const dir = home({
      'Projects/acme/api': { origin: 'https://github.com/acme/api.git' },
      'Developer/api-copy': { origin: 'https://github.com/ACME/API' }
    })
    assert.deepEqual(
      findCheckouts('acme/api', dir).sort(),
      [join(dir, 'Developer/api-copy'), join(dir, 'Projects/acme/api')].sort()
    )
  })

  it('finds a repo whose name starts with a dot, as owner/.github', () => {
    const dir = home({
      'Code/acme/.github': { origin: 'git@github.com:acme/.github.git' },
      'Code/.github': { origin: 'https://github.com/acme/.github' }
    })
    assert.deepEqual(
      findCheckouts('acme/.github', dir).sort(),
      [join(dir, 'Code/.github'), join(dir, 'Code/acme/.github')].sort()
    )
  })

  it('finds a fork whose upstream is the repo', () => {
    const dir = home({
      'Code/api': { origin: 'git@github.com:ada/api.git', upstream: 'git@github.com:acme/api.git' }
    })
    assert.deepEqual(findCheckouts('acme/api', dir), [join(dir, 'Code/api')])
  })

  it('finds a git worktree, whose remotes live in the main checkout', () => {
    const dir = home({ 'Code/api': { origin: 'git@github.com:acme/api.git' } })
    mkdirSync(join(dir, 'Code/api/.git/worktrees/feature'), { recursive: true })
    writeFileSync(join(dir, 'Code/api/.git/worktrees/feature/commondir'), '../..\n')
    mkdirSync(join(dir, 'Code/api-feature'))
    writeFileSync(
      join(dir, 'Code/api-feature/.git'),
      `gitdir: ${join(dir, 'Code/api/.git/worktrees/feature')}\n`
    )
    assert.ok(isCheckoutOf(join(dir, 'Code/api-feature'), 'acme/api'))
  })

  it('does not take a repo that only has acme/api as a submodule', () => {
    const dir = home({ 'Code/site': { origin: 'https://github.com/acme/site.git' } })
    writeFileSync(
      join(dir, 'Code/site/.git/config'),
      '[remote "origin"]\n\turl = https://github.com/acme/site.git\n[submodule "api"]\n\turl = https://github.com/acme/api.git\n'
    )
    assert.deepEqual(findCheckouts('acme/api', dir), [])
  })

  it('given no checkout and no code folders, finds nothing', () => {
    assert.deepEqual(findCheckouts('acme/api', home({})), [])
  })

  it('does not take a folder without git, or a checkout of another repo', () => {
    const dir = home({ 'Code/web': { origin: 'https://github.com/acme/web.git' } })
    mkdirSync(join(dir, 'Code/notes'))
    assert.equal(isCheckoutOf(join(dir, 'Code/web'), 'acme/api'), false)
    assert.equal(isCheckoutOf(join(dir, 'Code/notes'), 'acme/api'), false)
  })
})

describe('reading a remote URL', () => {
  for (const [url, repo] of [
    ['git@github.com:acme/api.git', 'acme/api'],
    ['https://github.com/acme/api', 'acme/api'],
    ['https://github.com/Acme/Api.git/', 'acme/api'],
    ['ssh://git@github.com/acme/api.git', 'acme/api'],
    ['https://gitlab.com/acme/api.git', null],
    ['https://notgithub.com/acme/api.git', null]
  ])
    it(`reads ${url} as ${repo}`, () => {
      assert.equal(repoOfUrl(url), repo)
    })

  it('shows the home folder as ~', () => {
    assert.equal(displayPath('/Users/ada/Code/api', '/Users/ada'), '~/Code/api')
    assert.equal(displayPath('/opt/api', '/Users/ada'), '/opt/api')
  })
})
