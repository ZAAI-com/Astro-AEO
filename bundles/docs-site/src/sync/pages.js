// @ts-check
// The pages of the docs site, as data: which README of this repository becomes which page.
// Nothing here is written by hand twice. A page's text is the README it names, so a fact
// is corrected in that README, beside the code it describes, and the site follows.

/**
 * @typedef {object} Page
 * @property {string} source Repository path of the Markdown file the page is made from.
 * @property {string} route Route of the page, without slashes at its ends. `''` is the home page.
 * @property {string} label Label in the sidebar.
 * @property {string} group Sidebar group, also the page's section in `llms.txt`. `''` keeps the page out of both.
 * @property {string} [title] Page title. By default the first heading of the source.
 * @property {string} [description] Page description. By default the first paragraph of the source.
 * @property {string} [from] Heading line the page starts at, for a page made from one part of a source.
 * @property {string} [until] Heading line the page stops before.
 * @property {boolean} [splash] The home page: no sidebar, a hero, and no HTML header of the README.
 */

/** The repository the sources live in: links that leave the site point here. */
export const REPOSITORY = 'https://github.com/ZAAI-com/Astro-AEO';

/** The branch those links name. */
export const BRANCH = 'main';

/** The heading a feature README's maintainer notes start at. The site stops before it. */
export const MAINTAINER_HEADING = '## Working on this code';

/** READMEs under `astro-aeo/src/` that are maintainer notes only, so they are no page. */
export const MAINTAINER_READMES = ['astro-aeo/src/README.md', 'astro-aeo/src/base/output/README.md', 'astro-aeo/src/base/shared/README.md'];

/**
 * @param {string} group
 * @param {string} prefix First part of the route of every page in the group.
 * @param {Array<[source: string, slug: string, label: string]>} rows
 * @returns {Page[]}
 */
function group(group, prefix, rows) {
  return rows.map(([source, slug, label]) => ({ source, route: slug ? `${prefix}/${slug}` : prefix, label, group }));
}

/** @param {string} feature Folder of a feature below `astro-aeo/src/`. */
const feature = (feature) => `astro-aeo/src/${feature}/README.md`;

const EXAMPLES = /** @type {Array<[name: string, label: string]>} */ ([
  ['marketing', 'Marketing site'],
  ['blog', 'Blog'],
  ['starlight', 'Starlight docs'],
  ['saas', 'SaaS site'],
  ['commerce', 'Store'],
  ['local-business', 'Local business'],
  ['i18n', 'Several languages'],
  ['ssr', 'Server-rendered'],
  ['emdash', 'EmDash: mixed site'],
  ['emdash-starter', 'EmDash: starter'],
  ['emdash-blog', 'EmDash: blog'],
  ['emdash-marketing', 'EmDash: marketing'],
  ['emdash-portfolio', 'EmDash: portfolio'],
  ['emdash-cloudflare', 'EmDash: Cloudflare'],
]);

/** @type {Page[]} */
export const PAGES = [
  { source: 'README.md', route: '', label: 'Home', group: '', title: 'Astro-AEO', until: '## Upgrading', splash: true },
  ...group('Start', 'start', [
    [feature('engine/integration'), 'getting-started', 'Getting started'],
    [feature('engine/config'), 'configuration', 'Configuration'],
    ['astro-aeo/docs/SETUP_PROMPT.md', 'setup-prompt', 'AI setup prompt'],
  ]),
  ...group('Guides', 'guides', [
    ['docs/guides/first-build.md', 'first-build', 'Your first build'],
    ['docs/guides/check-it-works.md', 'check-it-works', 'Check that it works'],
    ['docs/guides/deploy.md', 'deploy', 'Deploy on your host'],
    ['docs/guides/troubleshooting.md', 'troubleshooting', 'Troubleshooting'],
    ['docs/guides/glossary.md', 'glossary', 'Words these docs use'],
  ]),
  ...group('Publish for AI', 'publish', [
    [feature('content/markdown'), 'markdown-copies', 'Markdown copies'],
    [feature('content/corpus'), 'llms-txt', 'llms.txt'],
    [feature('content/page'), 'pages', 'Pages'],
    [feature('content/extract'), 'extraction', 'Extraction'],
    [feature('content/renderers'), 'renderers', 'Renderers'],
    [feature('content/corpus/rag'), 'rag-records', 'RAG records'],
    [feature('request/serving'), 'serving', 'Serving Markdown'],
    [feature('request/edge'), 'static-edge', 'Static edge'],
  ]),
  ...group('Describe your site', 'describe', [
    [feature('graph/semantic'), 'aeo-head', 'AeoHead'],
    [feature('graph/schema'), 'schema', 'Schema.org graph'],
  ]),
  ...group('Get found', 'discovery', [
    [feature('discovery'), 'robots-and-profile', 'robots.txt and domain profile'],
    [feature('discovery/sitemap'), 'sitemap', 'Sitemap'],
    [feature('discovery/indexnow'), 'indexnow', 'IndexNow'],
  ]),
  ...group('Check your work', 'check', [
    [feature('commands/audit'), 'audit', 'Audit'],
    [feature('commands/doctor'), 'doctor', 'Doctor and fix'],
    [feature('commands/cli'), 'command-line', 'Command line'],
    [feature('commands/reports'), 'reports', 'Reports'],
  ]),
  // The rule reference is generated, and opens with a note for maintainers: describe it here.
  { source: 'docs/rules.md', route: 'check/audit-rules', label: 'Audit rules', group: 'Check your work', description: 'Every rule of astro-aeo audit by category, with its ID, its usual severity and where it is raised.' },
  ...group('Platforms', 'platforms', [
    [feature('platforms/starlight'), 'starlight', 'Starlight'],
    [feature('platforms/emdash'), 'emdash', 'EmDash CMS'],
  ]),
  ...group('Extend', 'extend', [
    [feature('request/plugins'), 'plugins', 'Plugins'],
    [feature('request/analytics'), 'analytics', 'Analytics'],
    [feature('base/cache'), 'cache', 'Cache'],
  ]),
  ...group('Examples', 'examples', [['examples/README.md', '', 'All examples'], ...EXAMPLES.map(([name, label]) => /** @type {[string, string, string]} */ ([`examples/${name}/README.md`, name, label]))]),
  ...group('Reference', 'reference', [
    ['astro-aeo/docs/STANDARDS_AND_COMPATIBILITY.md', 'standards', 'Standards and compatibility'],
    ['astro-aeo/docs/migrating.md', 'upgrade-notes', 'Upgrade notes'],
  ]),
  // The 2.0 key table lives in the root README, because the error a 2.0 build prints links there.
  { source: 'README.md', route: 'reference/migrating-to-2', label: 'Migrating to 2.0', group: 'Reference', title: 'Migrating to 2.0', from: '## Upgrading', until: '## Contributing' },
];
