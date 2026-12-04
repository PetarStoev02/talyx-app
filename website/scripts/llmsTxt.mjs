const LEGAL_PREFIX = '/legal/'
const FEATURE_PREFIX = '/features/'

/**
 * The site's llms.txt (https://llmstxt.org): what Talyx is, the facts an agent most often needs,
 * and where the pages are. Pages keep the order they are given in; an agent may skip `## Optional`.
 *
 * @param {{
 *   baseUrl: string
 *   summary: string
 *   facts: string[]
 *   pages: { route: string, title: string, description: string, canonical: string }[]
 *   links: { label: string, href: string }[]
 * }} input
 * @returns {string}
 */
export function buildLlmsTxt({ baseUrl, summary, facts, pages, links }) {
  const pageLine = ({ route, title, description, canonical }) =>
    `- [${pageName(route, title)}](${canonical === '/' ? baseUrl : `${baseUrl}${canonical}`}): ${description}`
  const linkLine = ({ label, href }) => `- [${label}](${href})`
  const under = (prefix) => (page) => page.route.startsWith(prefix)
  const other = (page) => !under(FEATURE_PREFIX)(page) && !under(LEGAL_PREFIX)(page)

  return [
    '# Talyx',
    '',
    `> ${summary}`,
    '',
    ...facts.map((fact) => `- ${fact}`),
    '',
    '## Pages',
    ...pages.filter(other).map(pageLine),
    '',
    '## Features',
    ...pages.filter(under(FEATURE_PREFIX)).map(pageLine),
    '',
    '## Download and source',
    ...links.map(linkLine),
    '',
    '## Optional',
    ...pages.filter(under(LEGAL_PREFIX)).map(pageLine),
    ''
  ].join('\n')
}

/** A page's short name: the part of its title before ": Talyx", or "Home" for the home page. */
function pageName(route, title) {
  return route === '/' ? 'Home' : title.split(':')[0]
}
