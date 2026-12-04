// @ts-check
// The inbox's source: open GitHub issues assigned to or created by the user, read with their own
// `gh` login so Talyx stores no token.

/**
 * Runs the GitHub CLI with these arguments, without a shell, and resolves to its stdout.
 * @typedef {(args: string[]) => Promise<string>} RunGh
 */

/**
 * An open issue in the inbox: assigned to the user, created by them, or both.
 * @typedef {object} Issue
 * @property {string} repo owner/name
 * @property {number} number
 * @property {string} title
 * @property {string} updatedAt
 * @property {string} url
 * @property {string[]} labels
 * @property {string | null} milestone
 * @property {boolean} assigned
 * @property {boolean} created
 */

/**
 * One line of a task list: its text, and whether it is ticked.
 * @typedef {{ text: string, done: boolean }} Criterion
 */

/**
 * One issue as the panel reads it.
 * @typedef {object} IssueDetail
 * @property {string} repo
 * @property {number} number
 * @property {string} title
 * @property {string} body
 * @property {string} url
 * @property {string | null} author
 * @property {string[]} labels
 * @property {string} state
 * @property {string} createdAt
 * @property {number} comments How many there are.
 * @property {Criterion[]} criteria
 */

/** @typedef {{ passed: number, failed: number, pending: number }} CheckCounts */

/**
 * A run's PR as Ready to merge reads it.
 * @typedef {object} Pull
 * @property {number} number
 * @property {string} title
 * @property {string} body
 * @property {string} url
 * @property {string} state
 * @property {string} head The head commit's sha.
 * @property {CheckCounts} checks
 * @property {string | null} author
 * @property {boolean} fork
 * @property {string[]} closes The issues it closes when merged, as owner/repo#number.
 */

/**
 * A screenshot linked from a PR's body.
 * @typedef {{ alt: string, url: string }} Shot
 */

/**
 * What the task panel shows in place of a list it has not got.
 * @typedef {{ tone: 'reading' | 'failed' | 'empty', text: string }} PanelNote
 */

/**
 * What gh's GraphQL search answers, as SEARCH asks for it; a node the token cannot read is null.
 * @typedef {object} GhSearchIssue
 * @property {number} number
 * @property {string} title
 * @property {string} url
 * @property {string} updatedAt
 * @property {{ nameWithOwner: string }} repository
 * @property {{ nodes: { name: string }[] }} labels
 * @property {{ title: string } | null} milestone
 */
/**
 * @typedef {{ pageInfo: { hasNextPage: boolean, endCursor: string }, nodes: (GhSearchIssue | null)[] }} GhSearch
 */

/**
 * A failed run of gh, as execFile rejects: ENOENT when the command is not there.
 * @typedef {{ code?: unknown, stderr?: unknown, message?: string } | null | undefined} GhFailure
 */

// One GraphQL search per list: `gh search issues` cannot return milestones, and asking per issue
// would cost a call for every row. GitHub pages a search at most 100 at a time.
const SEARCH = `query($q: String!, $after: String) {
  search(query: $q, type: ISSUE, first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on Issue {
        number title url updatedAt
        repository { nameWithOwner }
        labels(first: 20) { nodes { name } }
        milestone { title }
      }
    }
  }
}`
// ponytail: an issue's first 20 labels only; page labels too if anyone needs more.
const LIMIT = 200
const SIGN_IN_HINT = 'gh auth login'

export class GitHubError extends Error {
  name = 'GitHubError'
}

export const GH_MISSING =
  'The GitHub CLI (gh) is not installed. Install it from https://cli.github.com, then try again.'
export const GH_SIGNED_OUT = 'Sign in to GitHub with `gh auth login` in a terminal, then try again.'

/**
 * Every open issue assigned to or created by the user, once each, newest first. `runGh` runs gh
 * with the given arguments and resolves to its stdout.
 * @param {RunGh} runGh
 * @returns {Promise<Issue[]>}
 */
export async function listIssues(runGh) {
  const [assigned, created] = await Promise.all([
    search(runGh, 'assignee:@me'),
    search(runGh, 'author:@me')
  ])
  /** @type {Map<string, Issue>} */
  const byUrl = new Map()
  for (const issue of assigned) byUrl.set(issue.url, { ...issue, assigned: true, created: false })
  for (const issue of created) {
    const known = byUrl.get(issue.url)
    byUrl.set(
      issue.url,
      known ? { ...known, created: true } : { ...issue, assigned: false, created: true }
    )
  }
  return [...byUrl.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/**
 * Up to LIMIT open issues for `who` (a search qualifier), newest first.
 * @param {RunGh} runGh
 * @param {string} who
 * @returns {Promise<Omit<Issue, 'assigned' | 'created'>[]>}
 */
async function search(runGh, who) {
  /** @type {GhSearchIssue[]} */
  const found = []
  /** @type {string | null} */
  let after = null
  do {
    const args = [
      'api',
      'graphql',
      '-f',
      `query=${SEARCH}`,
      '-f',
      `q=is:issue is:open ${who} sort:updated-desc`
    ]
    if (after) args.push('-f', `after=${after}`)
    /** @type {GhSearch} */
    const search = JSON.parse(await runGh(args)).data.search
    // A result the token cannot read (an org's SSO, say) comes back null; leave it out.
    found.push(...search.nodes.filter((node) => node !== null))
    after = search.pageInfo.hasNextPage ? search.pageInfo.endCursor : null
  } while (after && found.length < LIMIT)
  return found.slice(0, LIMIT).map((issue) => ({
    repo: issue.repository.nameWithOwner,
    number: issue.number,
    title: issue.title,
    updatedAt: issue.updatedAt,
    url: issue.url,
    labels: issue.labels.nodes.map((label) => label.name),
    milestone: issue.milestone?.title ?? null
  }))
}

/**
 * Where gh usually lives. An app opened from the Dock or a launcher gets a short PATH without
 * Homebrew's or snap's folders, so the bare name alone often misses an installed gh.
 */
export const GH_CANDIDATES = [
  'gh',
  '/opt/homebrew/bin/gh',
  '/usr/local/bin/gh',
  '/home/linuxbrew/.linuxbrew/bin/gh',
  '/snap/bin/gh'
]

/**
 * Runs the first candidate that exists; any failure other than "not found" is gh's own.
 * @param {string[]} candidates
 * @param {(command: string, args: string[]) => Promise<string>} exec
 * @param {string[]} args
 * @returns {Promise<string>}
 */
export async function runFirstFound(candidates, exec, args) {
  for (const command of candidates) {
    try {
      return await exec(command, args)
    } catch (error) {
      if (/** @type {GhFailure} */ (error)?.code !== 'ENOENT') throw ghFailure(error)
    }
  }
  throw ghFailure({ code: 'ENOENT' })
}

/**
 * The error the page shows for a failed gh run: a fix the user can act on, not gh's raw output.
 * @param {unknown} thrown
 */
export function ghFailure(thrown) {
  const error = /** @type {GhFailure} */ (thrown)
  if (error?.code === 'ENOENT') return new GitHubError(GH_MISSING)
  if (String(error?.stderr ?? '').includes(SIGN_IN_HINT)) return new GitHubError(GH_SIGNED_OUT)
  const detail = String(error?.stderr ?? '').trim() || error?.message || String(error)
  return new GitHubError(`GitHub answered: ${detail}`)
}

const OWNER = /^[A-Za-z0-9-]{1,39}$/
const AVATAR_PX = 64
const AVATAR_MAX_BYTES = 256 * 1024
const AVATAR_TIMEOUT_MS = 10_000

/**
 * Each owner's GitHub picture as a data: URL, since Talyx's page loads no remote images. An owner
 * whose picture cannot be fetched is left out, and the page shows the repo's initial instead.
 * @param {unknown} owners
 * @param {typeof fetch} fetchFn
 * @returns {Promise<Record<string, string>>}
 */
export async function ownerAvatars(owners, fetchFn) {
  const valid = /** @type {string[]} */ (
    [...new Set(Array.isArray(owners) ? /** @type {unknown[]} */ (owners) : [])].filter(
      (owner) => typeof owner === 'string' && OWNER.test(owner)
    )
  )
  const pictures = await Promise.all(valid.map((owner) => fetchAvatar(owner, fetchFn)))
  return Object.fromEntries(
    valid.flatMap((owner, index) => (pictures[index] ? [[owner, pictures[index]]] : []))
  )
}

/**
 * @param {string} owner
 * @param {typeof fetch} fetchFn
 * @returns {Promise<string | null>}
 */
async function fetchAvatar(owner, fetchFn) {
  try {
    const response = await fetchFn(`https://github.com/${owner}.png?size=${AVATAR_PX}`, {
      signal: AbortSignal.timeout(AVATAR_TIMEOUT_MS)
    })
    const type = response.headers.get('content-type') ?? ''
    if (!response.ok || !/^image\/(png|jpeg|gif|webp)$/.test(type)) return null
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length > AVATAR_MAX_BYTES) return null
    return `data:${type};base64,${bytes.toString('base64')}`
  } catch {
    // No network or a slow GitHub only costs the picture; the initial stands in for it.
    return null
  }
}

export const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/
const ISSUE_FIELDS = 'number,title,body,url,author,labels,state,createdAt,comments'

/**
 * One issue to read inside Talyx: its text, labels and how many comments it has.
 * @param {RunGh} runGh
 * @param {unknown} input `{ repo, number }` from the page.
 * @returns {Promise<IssueDetail>}
 */
export async function viewIssue(runGh, input) {
  const { repo, number } = /** @type {{ repo?: unknown, number?: unknown }} */ (input ?? {})
  if (
    typeof repo !== 'string' ||
    !REPO.test(repo) ||
    typeof number !== 'number' ||
    !Number.isInteger(number) ||
    number < 1
  )
    throw new GitHubError('That is not a GitHub issue.')
  /**
   * @type {{ number: number, title: string, body: string | null, url: string,
   *   author: { login: string } | null, labels: { name: string }[], state: string,
   *   createdAt: string, comments: unknown[] }}
   */
  const issue = JSON.parse(
    await runGh(['issue', 'view', String(number), '--repo', repo, '--json', ISSUE_FIELDS])
  )
  return {
    repo,
    number: issue.number,
    title: issue.title,
    body: issue.body ?? '',
    url: issue.url,
    author: issue.author?.login ?? null,
    labels: issue.labels.map((label) => label.name),
    state: issue.state,
    createdAt: issue.createdAt,
    comments: issue.comments.length,
    criteria: acceptanceCriteria(issue.body)
  }
}

const PULL_FIELDS =
  'number,title,body,url,state,headRefOid,statusCheckRollup,author,isCrossRepository,closingIssuesReferences'
const PASSED = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED'])
const FAILED = new Set([
  'FAILURE',
  'ERROR',
  'CANCELLED',
  'TIMED_OUT',
  'ACTION_REQUIRED',
  'STARTUP_FAILURE'
])

/**
 * A run's PR at Ready to merge: its evidence (the body), its head and how its checks went.
 * @param {RunGh} runGh
 * @param {unknown} input `{ repo, number }` from the page.
 * @returns {Promise<Pull>}
 */
export async function viewPull(runGh, input) {
  const { repo, number } = /** @type {{ repo?: unknown, number?: unknown }} */ (input ?? {})
  if (
    typeof repo !== 'string' ||
    !REPO.test(repo) ||
    typeof number !== 'number' ||
    !Number.isInteger(number) ||
    number < 1
  )
    throw new GitHubError('That is not a GitHub pull request.')
  /**
   * @type {{ number: number, title: string, body: string | null, url: string, state: string,
   *   headRefOid: string, statusCheckRollup: GhCheck[] | null, author: { login: string } | null,
   *   isCrossRepository: boolean, closingIssuesReferences: GhClosingIssue[] | null }}
   */
  const pull = JSON.parse(
    await runGh(['pr', 'view', String(number), '--repo', repo, '--json', PULL_FIELDS])
  )
  return {
    number: pull.number,
    title: pull.title,
    body: pull.body ?? '',
    url: pull.url,
    state: pull.state,
    head: pull.headRefOid,
    checks: checkCounts(pull.statusCheckRollup ?? []),
    author: pull.author?.login ?? null,
    // From a fork: not a branch the bots pushed to this repo.
    fork: pull.isCrossRepository === true,
    closes: (pull.closingIssuesReferences ?? []).map(closedIssue)
  }
}

/**
 * An issue a PR closes, as gh lists it.
 * @typedef {{ number: number, repository: { name: string, owner: { login: string } } }} GhClosingIssue
 */
/**
 * A check run (status, conclusion) or a commit status (state).
 * @typedef {{ conclusion?: string, state?: string }} GhCheck
 */

/**
 * An issue the PR closes when merged, as a run names it: owner/repo#number.
 * @param {GhClosingIssue} issue
 */
function closedIssue(issue) {
  return `${issue.repository.owner.login}/${issue.repository.name}#${issue.number}`
}

/**
 * gh lists check runs (status, conclusion) and commit statuses (state) together.
 * @param {GhCheck[]} rollup
 * @returns {CheckCounts}
 */
function checkCounts(rollup) {
  const counts = { passed: 0, failed: 0, pending: 0 }
  for (const check of rollup) {
    const result = check.conclusion || check.state || ''
    if (PASSED.has(result)) counts.passed += 1
    else if (FAILED.has(result)) counts.failed += 1
    else counts.pending += 1
  }
  return counts
}

const TASK = /^\s*[-*] \[( |x|X)\] (.+)$/
// A Markdown heading or a bold line naming the section, not a sentence that mentions it.
const HEADING = /^(#{1,6} |\*\*)\s*acceptance criteria/i

/**
 * The issue's acceptance criteria: the task list under an "Acceptance criteria" heading or bold
 * line, or every task in the issue when it has no such heading.
 * @param {string | null | undefined} body
 * @returns {Criterion[]}
 */
export function acceptanceCriteria(body) {
  const lines = String(body ?? '').split('\n')
  const heading = lines.findIndex((line) => HEADING.test(line.trim()))
  return tasksIn(heading === -1 ? lines : sectionAfter(lines, heading))
}

/**
 * The criteria the bots tick in the PR's body, under its "Acceptance criteria" heading, as they
 * gather evidence for each; null when the PR has no such list (the issue's then stand).
 * @param {string | null | undefined} body
 * @returns {Criterion[] | null}
 */
export function pullCriteria(body) {
  const lines = String(body ?? '').split('\n')
  const heading = lines.findIndex((line) => HEADING.test(line.trim()))
  if (heading === -1) return null
  const tasks = tasksIn(sectionAfter(lines, heading))
  return tasks.length > 0 ? tasks : null
}

/**
 * @param {string[]} lines
 * @returns {Criterion[]}
 */
function tasksIn(lines) {
  return lines
    .map((line) => TASK.exec(line))
    .filter((task) => task !== null)
    .map((task) => ({ text: task[2].trim(), done: task[1] !== ' ' }))
}

const MARKDOWN_IMAGE = /!\[([^\]]*)\]\((https:\/\/[^\s)]+)(?:\s+"[^"]*")?\)/g
const HTML_IMAGE = /<img\b[^>]*>/gi

/**
 * What the task panel shows instead of the issue's acceptance criteria: reading them, a failed read
 * (to try again), or a read that found none; null when there are criteria to list. `read` is
 * { state: 'loading' | 'failed' | 'ready', value }.
 * @param {{ state: 'loading' } | { state: 'failed' } | { state: 'ready', value: Criterion[] }} read
 * @returns {PanelNote | null}
 */
export function criteriaNote(read) {
  if (read.state === 'loading') return { tone: 'reading', text: 'Reading acceptance criteria…' }
  if (read.state === 'failed')
    return { tone: 'failed', text: 'Talyx could not read the acceptance criteria.' }
  if (read.value.length === 0)
    return { tone: 'empty', text: 'This issue has no acceptance criteria.' }
  return null
}

/**
 * What the task panel shows instead of the PR's browser evidence: reading it or a failed read;
 * null with no PR yet ('none') or once read.
 * @param {{ state: string }} pull
 * @returns {PanelNote | null}
 */
export function evidenceNote(pull) {
  if (pull.state === 'loading') return { tone: 'reading', text: 'Reading PR evidence…' }
  if (pull.state === 'failed')
    return { tone: 'failed', text: 'Talyx could not read the PR evidence.' }
  return null
}

/**
 * The screenshots in a PR's body, in order: Markdown images and the <img> tags GitHub writes for
 * uploads. Only https links; the page shows each as a link, as it loads no remote images.
 * @param {string | null | undefined} body
 * @returns {Shot[]}
 */
export function evidenceShots(body) {
  const text = String(body ?? '')
  const shots = [
    ...[...text.matchAll(MARKDOWN_IMAGE)].map((match) => ({
      at: match.index,
      alt: match[1].trim(),
      url: match[2]
    })),
    ...[...text.matchAll(HTML_IMAGE)].flatMap((match) => {
      const url = /\bsrc="(https:\/\/[^"]+)"/i.exec(match[0])?.[1]
      const alt = /\balt="([^"]*)"/i.exec(match[0])?.[1] ?? ''
      return url ? [{ at: match.index, alt: alt.trim(), url }] : []
    })
  ]
  return shots.sort((a, b) => a.at - b.at).map(({ alt, url }) => ({ alt, url }))
}

/**
 * The lines after a heading, up to the next heading or bold paragraph.
 * @param {string[]} lines
 * @param {number} heading
 */
function sectionAfter(lines, heading) {
  const rest = lines.slice(heading + 1)
  const end = rest.findIndex((line) => /^(#{1,6} |\*\*[^*]+\*\*)/.test(line.trim()))
  return end === -1 ? rest : rest.slice(0, end)
}
