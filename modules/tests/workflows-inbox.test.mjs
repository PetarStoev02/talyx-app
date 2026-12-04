import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  GH_MISSING,
  GH_SIGNED_OUT,
  GitHubError,
  ghFailure,
  listIssues,
  ownerAvatars,
  runFirstFound
} from '../workflows/github.js'
import {
  filterCounts,
  groupInbox,
  mergeIssues,
  refreshNote,
  refreshedIssue,
  togglePick
} from '../workflows/inbox.js'
import { SOURCES, readInbox } from '../workflows/sources.js'

/** One issue as the GraphQL search prints it. */
function ghIssue(repo, number, updatedAt, { labels = [], milestone = null } = {}) {
  return {
    number,
    title: `Issue ${number}`,
    repository: { nameWithOwner: repo },
    updatedAt,
    url: `https://github.com/${repo}/issues/${number}`,
    labels: { nodes: labels.map((name) => ({ name })) },
    milestone: milestone && { title: milestone }
  }
}

/** A search query's page of results, as `gh api graphql` prints it. */
function page(nodes, endCursor = null) {
  return JSON.stringify({
    data: { search: { pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes } }
  })
}

/** A gh that answers the assignee and author searches from fixtures, and records its calls. */
function fakeGh({ assigned = [], created = [] }) {
  const calls = []
  const runGh = async (args) => {
    calls.push(args)
    return page(args.some((arg) => arg.includes('assignee:@me')) ? assigned : created)
  }
  return { runGh, calls }
}

describe('listing the inbox issues', () => {
  it('given no open issues, lists none', async () => {
    assert.deepEqual(await listIssues(fakeGh({}).runGh), [])
  })

  it('searches open issues assigned to and created by the user, across every repo', async () => {
    const { runGh, calls } = fakeGh({})
    await listIssues(runGh)
    for (const who of ['assignee:@me', 'author:@me']) {
      const call = calls.find((args) => args.some((arg) => arg.includes(who)))
      assert.ok(call, who)
      assert.deepEqual(call.slice(0, 2), ['api', 'graphql'])
      const query = call.find((arg) => arg.startsWith('q='))
      assert.match(query, /is:issue is:open/)
      assert.doesNotMatch(query, /repo:/, 'not limited to one repo')
    }
  })

  it('given issues with a milestone and labels, lists them; given none, lists none', async () => {
    const [tagged, bare] = await listIssues(
      fakeGh({
        assigned: [
          ghIssue('acme/api', 2, '2026-11-02T10:00:00Z', {
            labels: ['bug', 'ui'],
            milestone: 'v1.0.7'
          }),
          ghIssue('acme/api', 1, '2026-11-01T10:00:00Z')
        ]
      }).runGh
    )
    assert.deepEqual([tagged.labels, tagged.milestone], [['bug', 'ui'], 'v1.0.7'])
    assert.deepEqual([bare.labels, bare.milestone], [[], null])
  })

  it('given more than one page of issues, reads the next page until the limit', async () => {
    const issue = (n) =>
      ghIssue('acme/api', n, `2026-11-01T10:${String(n % 60).padStart(2, '0')}:00Z`)
    const pages = [
      page(
        Array.from({ length: 100 }, (_, n) => issue(n + 1)),
        'p2'
      ),
      page(
        Array.from({ length: 100 }, (_, n) => issue(n + 101)),
        'p3'
      ),
      page([issue(999)])
    ]
    const assignedCalls = []
    const runGh = async (args) => {
      if (args.some((arg) => arg.includes('author:@me'))) return page([])
      assignedCalls.push(args)
      return pages[assignedCalls.length - 1]
    }
    const issues = await listIssues(runGh)
    assert.equal(issues.length, 200)
    assert.deepEqual(
      assignedCalls.map((args) => args.find((arg) => arg.startsWith('after='))),
      [undefined, 'after=p2']
    )
  })

  it('lists an issue that is both assigned and created once, marked as both, newest first', async () => {
    const both = ghIssue('acme/api', 7, '2026-11-08T10:00:00Z')
    const issues = await listIssues(
      fakeGh({
        assigned: [both, ghIssue('acme/web', 3, '2026-11-01T10:00:00Z')],
        created: [both, ghIssue('acme/api', 9, '2026-11-09T10:00:00Z')]
      }).runGh
    )
    assert.deepEqual(
      issues.map(({ repo, number, assigned, created }) => [repo, number, assigned, created]),
      [
        ['acme/api', 9, false, true],
        ['acme/api', 7, true, true],
        ['acme/web', 3, true, false]
      ]
    )
    assert.equal(issues[1].url, 'https://github.com/acme/api/issues/7')
  })
})

describe('when gh cannot list the issues', () => {
  for (const [why, error, message] of [
    [
      'gh is not installed',
      Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' }),
      GH_MISSING
    ],
    [
      'gh is logged out',
      Object.assign(new Error('Command failed'), {
        code: 4,
        stderr: 'To get started with GitHub CLI, please run:  gh auth login\n'
      }),
      GH_SIGNED_OUT
    ],
    [
      'gh fails for another reason',
      Object.assign(new Error('Command failed'), { code: 1, stderr: 'HTTP 502: Bad Gateway\n' }),
      'GitHub answered: HTTP 502: Bad Gateway'
    ]
  ])
    it(`given ${why}, says what to do instead of showing an empty inbox`, async () => {
      const failing = async () => {
        throw ghFailure(error)
      }
      await assert.rejects(listIssues(failing), (thrown) => {
        assert.ok(thrown instanceof GitHubError)
        assert.equal(thrown.message, message)
        return true
      })
    })
})

describe('finding gh', () => {
  const notFound = () => Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })

  it('given gh only in a folder missing from PATH, still runs it', async () => {
    const tried = []
    const exec = async (command) => {
      tried.push(command)
      if (command !== '/opt/homebrew/bin/gh') throw notFound()
      return '[]'
    }
    assert.equal(
      await runFirstFound(['gh', '/opt/homebrew/bin/gh', '/usr/local/bin/gh'], exec, []),
      '[]'
    )
    assert.deepEqual(tried, ['gh', '/opt/homebrew/bin/gh'])
  })

  it('given gh nowhere, says it is not installed', async () => {
    await assert.rejects(
      runFirstFound(
        ['gh', '/opt/homebrew/bin/gh'],
        async () => {
          throw notFound()
        },
        []
      ),
      { message: GH_MISSING }
    )
  })

  it('given gh found but failing, reports that failure without trying further', async () => {
    const tried = []
    const exec = async (command) => {
      tried.push(command)
      throw Object.assign(new Error('Command failed'), { code: 4, stderr: 'run gh auth login' })
    }
    await assert.rejects(runFirstFound(['gh', '/usr/local/bin/gh'], exec, []), {
      message: GH_SIGNED_OUT
    })
    assert.deepEqual(tried, ['gh'])
  })
})

describe('the inbox', () => {
  const issues = [
    {
      repo: 'acme/api',
      number: 9,
      title: 'Search is slow',
      updatedAt: '3',
      assigned: false,
      created: true
    },
    {
      repo: 'acme/web',
      number: 3,
      title: 'Export a report',
      updatedAt: '2',
      assigned: true,
      created: true
    },
    {
      repo: 'acme/api',
      number: 7,
      title: 'Fix login',
      updatedAt: '1',
      assigned: true,
      created: false
    }
  ]
  const view = (filter, query = '') =>
    groupInbox(issues, { filter, query }).map((group) => [
      group.repo,
      group.issues.map((issue) => issue.number)
    ])

  it('groups issues by repo, the most recently active repo first', () => {
    assert.deepEqual(view('all'), [
      ['acme/api', [9, 7]],
      ['acme/web', [3]]
    ])
  })

  for (const [filter, expected] of [
    [
      'all',
      [
        ['acme/api', [9, 7]],
        ['acme/web', [3]]
      ]
    ],
    [
      'assigned',
      [
        ['acme/web', [3]],
        ['acme/api', [7]]
      ]
    ],
    [
      'created',
      [
        ['acme/api', [9]],
        ['acme/web', [3]]
      ]
    ]
  ])
    it(`given the ${filter} filter, shows only those issues`, () => {
      assert.deepEqual(view(filter), expected)
    })

  it('counts each filter, an issue both assigned and created counting in both', () => {
    assert.deepEqual(filterCounts(issues), { all: 3, assigned: 2, created: 2 })
  })

  for (const [query, expected] of [
    ['login', [['acme/api', [7]]]],
    ['ACME/WEB', [['acme/web', [3]]]],
    ['#9', [['acme/api', [9]]]],
    ['nothing like this', []]
  ])
    it(`given the search "${query}", shows only the matching issues`, () => {
      assert.deepEqual(view('all', query), expected)
    })
})

describe('repo pictures', () => {
  const png = (bytes = 4) =>
    new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } })

  it('gives each owner their GitHub picture as a data URL, once per owner', async () => {
    const asked = []
    const fetchFn = async (url) => (asked.push(url), png())
    const pictures = await ownerAvatars(['acme', 'acme', 'PetarStoev02'], fetchFn)
    assert.deepEqual(Object.keys(pictures), ['acme', 'PetarStoev02'])
    assert.match(pictures.acme, /^data:image\/png;base64,/)
    assert.deepEqual(asked, [
      'https://github.com/acme.png?size=64',
      'https://github.com/PetarStoev02.png?size=64'
    ])
  })

  for (const [why, fetchFn] of [
    ['GitHub answers 404', async () => new Response('', { status: 404 })],
    [
      'the answer is not an image',
      async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })
    ],
    ['the picture is far too large', async () => png(300 * 1024)],
    [
      'there is no network',
      async () => {
        throw new TypeError('fetch failed')
      }
    ]
  ])
    it(`given ${why}, leaves that owner out so the page shows the initial`, async () => {
      assert.deepEqual(await ownerAvatars(['acme'], fetchFn), {})
    })

  it('never fetches for a name that is not a GitHub owner', async () => {
    const asked = []
    await ownerAvatars(
      ['../etc', 'a b', 'x'.repeat(40), null],
      async (url) => (asked.push(url), png())
    )
    assert.deepEqual(asked, [])
  })
})

describe('where inbox items come from', () => {
  it('reads every source through its own login and marks each item with its source', async () => {
    const issue = ghIssue('acme/api', 7, '2026-11-08T10:00:00Z')
    const items = await readInbox({ gh: fakeGh({ assigned: [issue] }).runGh })
    assert.deepEqual(
      items.map((item) => [item.source, item.repo, item.number]),
      [['github', 'acme/api', 7]]
    )
  })

  it('names each source and the start block its items run from', () => {
    assert.deepEqual(
      Object.values(SOURCES).map(({ name, start }) => [name, start]),
      [['GitHub', 'start-github']]
    )
  })
})

describe('picking issues to start together', () => {
  const issue = (number) => ({
    url: `https://github.com/a/b/issues/${number}`,
    title: `#${number}`
  })

  it('ticks an issue, and unticks it the second time', () => {
    const once = togglePick({}, issue(1))
    assert.deepEqual(Object.keys(once), [issue(1).url])
    assert.deepEqual(togglePick(once, issue(1)), {})
  })

  it('keeps the others ticked', () => {
    const both = togglePick(togglePick({}, issue(1)), issue(2))
    assert.deepEqual(Object.keys(togglePick(both, issue(1))), [issue(2).url])
  })
})

describe('refreshing the issues behind the list', () => {
  const issue = (number, extra = {}) => ({
    url: `https://github.com/a/b/issues/${number}`,
    title: `Issue ${number}`,
    assigned: false,
    created: true,
    ...extra
  })

  it('adds new issues, updates changed ones and drops ones no longer in the list', () => {
    const merged = mergeIssues(
      [issue(1), issue(2), issue(3)],
      [issue(4), issue(1, { title: 'Renamed', assigned: true }), issue(3)],
      {}
    )
    assert.deepEqual(
      merged.issues.map((one) => [one.url.split('/').at(-1), one.title, one.assigned]),
      [
        ['4', 'Issue 4', false],
        ['1', 'Renamed', true],
        ['3', 'Issue 3', false]
      ]
    )
    assert.deepEqual(merged.added, [issue(4).url])
  })

  it('keeps your picks, updated, and unpicks one no longer in the list, saying so', () => {
    const picked = { [issue(1).url]: issue(1), [issue(2).url]: issue(2) }
    const merged = mergeIssues([issue(1), issue(2)], [issue(1, { title: 'New title' })], picked)
    assert.deepEqual(merged.picked, { [issue(1).url]: issue(1, { title: 'New title' }) })
    assert.deepEqual(merged.unpicked, ['Issue 2'])
    assert.equal(refreshNote(merged), '“Issue 2” is no longer in your list, so no longer picked')
  })

  it('updates the open issue to the refreshed one', () => {
    const now = [issue(1, { title: 'Renamed' })]
    assert.deepEqual(refreshedIssue(issue(1), now), issue(1, { title: 'Renamed' }))
  })

  it('closes the open issue when it is no longer in the list', () => {
    assert.equal(refreshedIssue(issue(2), [issue(1)]), null)
  })

  it('leaves nothing open when nothing was', () => {
    assert.equal(refreshedIssue(null, [issue(1)]), null)
  })

  for (const [why, before, now, note] of [
    ['nothing changed', [issue(1)], [issue(1)], 'Up to date'],
    ['one new issue', [issue(1)], [issue(2), issue(1)], '1 new issue'],
    ['two new issues', [], [issue(1), issue(2)], '2 new issues']
  ])
    it(`given ${why}, says “${note}”`, () => {
      assert.equal(refreshNote(mergeIssues(before, now, {})), note)
    })
})
