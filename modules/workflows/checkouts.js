// @ts-check
// Where a repo is cloned on this computer, found by its git remotes, so nobody types a path.
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'

/** The usual homes for code; each is searched two levels deep (repo, or owner/repo). */
export const CODE_FOLDERS = [
  'Code',
  'code',
  'Projects',
  'projects',
  'Developer',
  'dev',
  'src',
  'repos',
  'workspace',
  'GitHub',
  'Documents/GitHub'
]
// Dot folders are searched too: a repo can be named .github. Its own .git is not a checkout.
const SKIP = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build'])
// ponytail: a fixed cap on folders looked at, so a huge ~/Code never stalls Start; raise if missed.
const MAX_FOLDERS = 3000

/**
 * Every checkout of `repo` under the usual code folders, nearest first.
 * @param {string} repo
 * @param {string} home
 * @returns {string[]}
 */
export function findCheckouts(repo, home) {
  /** @type {string[]} */
  const found = []
  /** @type {Set<string>} */
  const seen = new Set()
  let budget = MAX_FOLDERS
  /**
   * @param {string} dir
   * @param {number} depth
   * @returns {void}
   */
  const visit = (dir, depth) => {
    if (budget-- <= 0 || seen.has(dir)) return
    seen.add(dir)
    if (isCheckoutOf(dir, repo)) return void found.push(dir)
    if (depth === 0) return
    for (const child of subfolders(dir)) visit(child, depth - 1)
  }
  // ~/Code and ~/code are one folder on a case-insensitive disk: search each real folder once.
  const roots = new Set(
    CODE_FOLDERS.map((folder) => realFolder(join(home, folder))).filter((root) => root !== null)
  )
  for (const root of roots) for (const child of subfolders(root)) visit(child, 1)
  return found
}

/**
 * Whether `dir` is a git checkout (or worktree) with a remote pointing at `repo`.
 * @param {string} dir
 * @param {string} repo
 */
export function isCheckoutOf(dir, repo) {
  return remoteUrls(dir).some((url) => repoOfUrl(url) === repo.toLowerCase())
}

/**
 * `owner/name` from a GitHub remote URL (https or ssh), lowercase; null for anything else.
 * @param {string} url
 */
export function repoOfUrl(url) {
  const match = /(?:^|[@/])github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(url.trim())
  return match ? `${match[1]}/${match[2]}`.toLowerCase() : null
}

/**
 * A path as people read it: the home folder as ~.
 * @param {string} path
 * @param {string} home
 */
export function displayPath(path, home) {
  return path === home || path.startsWith(home + sep) ? `~${path.slice(home.length)}` : path
}

/**
 * The URL of each [remote "…"] section; a submodule's URL is not this repo's remote.
 * @param {string} dir
 */
function remoteUrls(dir) {
  const config = gitConfigOf(dir)
  if (!config) return []
  const urls = []
  let inRemote = false
  for (const line of config.split('\n')) {
    const section = /^\s*\[([^\]]+)\]/.exec(line)
    if (section) inRemote = /^remote\s+"/.test(section[1])
    const url = /^\s*url\s*=\s*(.+)$/.exec(line)
    if (inRemote && url) urls.push(url[1])
  }
  return urls
}

/**
 * The repo's git config: in .git/, or for a worktree, in the main checkout's git folder.
 * @param {string} dir
 */
function gitConfigOf(dir) {
  const dotGit = join(dir, '.git')
  try {
    if (statSync(dotGit).isDirectory()) return readFileSync(join(dotGit, 'config'), 'utf8')
    // A .git file without a gitdir line throws here, and reads as not a checkout below.
    const gitLine = /** @type {RegExpExecArray} */ (
      /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, 'utf8'))
    )
    const gitDir = resolve(dir, gitLine[1].trim())
    const common = resolve(gitDir, readFileSync(join(gitDir, 'commondir'), 'utf8').trim())
    return readFileSync(join(common, 'config'), 'utf8')
  } catch {
    // Not a git checkout, or one this cannot read: either way, not the repo's checkout.
    return null
  }
}

/** @param {string} path */
function realFolder(path) {
  try {
    return realpathSync.native(path)
  } catch {
    // A code folder that does not exist on this computer.
    return null
  }
}

/** @param {string} dir */
function subfolders(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !SKIP.has(entry.name))
      .map((entry) => join(dir, entry.name))
  } catch {
    // A code folder that does not exist on this computer has nothing to offer.
    return []
  }
}
