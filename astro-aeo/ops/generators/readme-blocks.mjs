// @ts-check
// The generated blocks of the READMEs: the "In numbers" lines of the front page, the
// "Numbers and proof" section of every other user-facing README, and the action workflow
// that the front page and the audit page both show.
//
// A block sits between two HTML comments, `<!-- generated:<id> -->` and
// `<!-- /generated:<id> -->`, which GitHub and npm do not show. `blocksOf(facts)` says which
// blocks each README has and what they hold; `applyBlocks` writes them between the markers.
// To give a new README a block, add its row here, place the two markers in the file and run
// `pnpm run readme:numbers`.
import { posix } from 'node:path';
import { PAGES } from '../../../bundles/docs-site/src/sync/pages.js';

/** @typedef {import('./readme-facts.mjs').Facts} Facts */
/** @typedef {(text: string) => string} Block Renders a block from the README's own text (without its blocks). */

export const RULES_URL = 'https://github.com/ZAAI-com/Astro-AEO/blob/main/docs/rules.md';
const CONFIG_PAGE = 'astro-aeo/src/engine/config/README.md';
const HEADING = '## Numbers and proof';
const BLOCK = /<!-- generated:([a-z0-9-]+) -->[\s\S]*?<!-- \/generated:\1 -->/g;

const NAMES = /** @type {Record<string, string>} */ ({ node: 'Node', cloudflare: 'Cloudflare', netlify: 'Netlify', vercel: 'Vercel', deno: 'Deno' });

/** `1 option`, `3 options`. @param {number} count @param {string} singular @param {string} [plural] */
const count = (count, singular, plural = `${singular}s`) => `${count} ${count === 1 ? singular : plural}`;
/** `a`, `a and b`, `a, b and c`. @param {string[]} items @param {string} [last] */
const list = (items, last = 'and') => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${last} ${items.at(-1)}`);
/** @param {string[]} ids */
const code = (ids) => ids.map((id) => `\`${id}\``);
/** A peer range such as `>=0.32.0` as "0.32.0 or newer". @param {string} range */
const orNewer = (range) => `${range.replace(/^>=/, '')} or newer`;
/** @param {string} from Repository-relative README. @param {string} to Repository-relative target. */
const relative = (from, to) => posix.relative(posix.dirname(from), to);

/** `3,157`. @param {number} value */
const num = (value) => value.toLocaleString('en-US');
/** How many percent smaller `after` is than `before`, rounded down so it never overstates. @param {number} before @param {number} after */
const smaller = (before, after) => Math.floor(100 * (1 - after / before));
/** Where the corpus page explains the built-in token counter. */
const TOKENS_PAGE = 'astro-aeo/src/content/corpus/README.md#how-are-tokens-counted';

/** @param {string} text */
const inNumbers = (text) => `**In numbers:** ${text}`;
/** @param {(string | false | null | undefined)[]} lines */
const section = (lines) => [HEADING, '', ...lines.filter(Boolean).map((line) => `- ${line}`)].join('\n');

/** `Node, Cloudflare and Vercel`. @param {string[]} ids */
const hosts = (ids) => list(ids.map((id) => NAMES[id] ?? id));

/** What every release does with adapters: a local check, not a certification of the hosts. @param {Facts} facts */
const adapterProof = (facts) => `${facts.adapters.length} (${hosts(facts.adapters)}). Every release builds a test site with each one and checks its answers locally, not on the hosts themselves.`;

/** The workflow a project adds to run the action, shown on the front page and on the audit page. @param {Facts} facts */
const actionWorkflow = (facts) =>
  [
    '```yaml',
    'permissions:',
    '  contents: read',
    '  security-events: write   # only needed for the SARIF upload',
    'steps:',
    '  - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
    '  - run: npm ci && npm run build',
    `  - uses: ZAAI-com/Astro-AEO@${facts.version}`,
    '    with:',
    '      fail-on: error          # error, warning or none',
    '```',
  ].join('\n');

/** The lines a feature page can show. Each is true by how it is computed. @param {Facts} facts @param {string} page */
function lines(facts, page) {
  return {
    /** @param {string[]} paths Sections of the configuration, such as `corpus`. */
    options: (...paths) => `**Options:** ${list(paths.map((path) => `${facts.options.under(path)} under \`${path}\``))}, none required. They are listed in the [configuration reference](${relative(page, CONFIG_PAGE)}).`,
    /** @param {string[]} prefixes */
    rulesWithPrefix: (...prefixes) => {
      const found = facts.rules.withPrefix(...prefixes);
      return `**Rules:** ${count(found, 'rule ID starts', 'rule IDs start')} with ${list(code(prefixes), 'or')}: what the build and the audit report about this feature. ${found === 1 ? 'It is' : 'Each is'} in the [rule reference](${RULES_URL}).`;
    },
    /** @param {string} category */
    rulesInCategory: (category) => `**Rules:** ${count(facts.rules.inCategory(category), 'rule')} in the [${category} category](${RULES_URL}#category-${category}) of the rule reference.`,
    /** @param {string} text */
    follows: (text) => `**Follows:** ${text}`,
    /** A ceiling of `benchmarks/thresholds.mjs`, which the full release gate enforces. @param {string} text */
    gate: (text) => `**Performance:** ${text}`,
    tests: () => '**Tests:** beside this code, listed under [Tests](#tests).',
  };
}

/** @param {Facts} facts @returns {Record<string, Block>} */
function frontPage(facts) {
  const kinds = { static: 0, server: 0, emdash: 0 };
  for (const example of facts.examples) kinds[example.integration === 'emdashAeo' ? 'emdash' : example.adapter ? 'server' : 'static']++;
  const astro = Number.parseInt(facts.peers.astro.replace(/^>=/, ''), 10);
  const sites = Object.values(facts.measured.examples);
  const when = `measured on ${facts.measured.measured} with ${facts.measured.version}`;
  /** The lowest and highest saving over the measured sites, such as `72 to 98 percent`. @param {'Bytes' | 'Tokens'} unit */
  const saving = (unit) => {
    const shares = sites.map((site) => smaller(site[`html${unit}`], site[`markdown${unit}`]));
    return `${Math.min(...shares)} to ${Math.max(...shares)} percent`;
  };
  return {
    'numbers-build': () =>
      inNumbers(
        `${count(sites.length, 'static example site')}, ${count(
          sites.reduce((sum, site) => sum + site.pages, 0),
          'page',
        )} with a Markdown copy, ${count(sites.filter((site) => site.files.includes('llms.txt')).length, '`llms.txt` file')} and ${count(
          sites.reduce((sum, site) => sum + site.auditErrors, 0),
          'audit error',
        )} (${when}).`,
      ),
    'numbers-why': () =>
      inNumbers(`a site's Markdown copies have ${saving('Bytes')} fewer bytes than its HTML pages, and ${saving('Tokens')} fewer tokens by Astro-AEO's [approximate count](${TOKENS_PAGE}), over the ${count(sites.length, 'static example site')} (${when}). Your own pages will differ.`),
    'numbers-quick-start': () => inNumbers(`1 integration to add and ${count(facts.options.total, 'option')}, none required. Astro ${astro} or newer, Node ${facts.node} or newer, ${count(facts.dependencies.length, 'runtime dependency', 'runtime dependencies')}.`),
    'numbers-features': () => inNumbers(`${count(facts.components.length, 'JSON-LD component')}, ${count(facts.rules.total, 'audit rule')}, ${count(facts.commands.top.length, 'command')} and ${count(facts.options.total, 'option')}.`),
    'numbers-works-with': () =>
      inNumbers(
        `${count(facts.adapters.length, 'adapter')} (${hosts(facts.adapters)}): every release builds a test site with each one and checks its answers locally, not on the hosts themselves. ${count(facts.edgeHosts.length, 'static host')} with an edge handler (${hosts(facts.edgeHosts)}). Starlight ${orNewer(facts.peers['@astrojs/starlight'])} and EmDash ${orNewer(facts.peers.emdash)}.`,
      ),
    'numbers-examples': () => inNumbers(`${count(facts.examples.length, 'example project')}: ${kinds.static} static, ${kinds.server} server-rendered and ${kinds.emdash} on EmDash. Every release builds and audits each one.`),
    action: () => actionWorkflow(facts),
    'numbers-github-action': () => inNumbers(`${count(facts.action.inputs.length, 'input')}, ${facts.action.required.length === 0 ? 'none required' : `${facts.action.required.length} required`}, and ${count(facts.action.outputs.length, 'output')}.`),
    'numbers-documentation': () => inNumbers(`${count(facts.featurePages.length, 'feature page')}, ${count(facts.guides.length, 'guide')}, ${count(facts.examples.length, 'example recipe')} and a rule reference that lists all ${facts.rules.total} rules.`),
    'numbers-faq': () =>
      inNumbers(
        `${count(facts.crawlers.robots, 'crawler name')} from ${count(facts.crawlers.operators, 'operator')} in the robots policy, ${facts.crawlers.training} of them used for AI training, each taken from its operator's own documentation. ${count(facts.dependencies.length, 'runtime dependency', 'runtime dependencies')}, ${facts.license} license.`,
      ),
    // This block closes the section, after the frozen "Migrating to 2.0" table it counts.
    'numbers-upgrading': () => inNumbers(`${count(facts.removedKeys, 'configuration key')} from 1.0 have a new place in 2.0, each listed above.`),
  };
}

/** The "Numbers and proof" lines of each shipped feature page, by its folder under `astro-aeo/src/`. @param {Facts} facts */
function featurePages(facts) {
  const ms = facts.ceilings;
  /** @type {Record<string, (line: ReturnType<typeof lines>) => (string | false)[]>} */
  const pages = {
    'base/cache': (line) => [line.options('cache'), line.rulesWithPrefix('processing-cache-'), line.tests()],
    'commands/audit': (line) => [
      `**Rules:** ${count(facts.rules.total, 'rule')} in ${count(facts.rules.categories.length, 'category', 'categories')}: ${facts.rules.withSeverity('error')} errors, ${facts.rules.withSeverity('warning')} warnings and ${facts.rules.withSeverity('info')} notes. Each is in the [rule reference](${RULES_URL}).`,
      `**Where a rule is raised:** ${facts.rules.raisedBy('build')} by the build, ${facts.rules.raisedBy('offline')} by the audit of a build folder and ${facts.rules.raisedBy('live')} by the audit of a deployed site. A rule can be raised in more than one place.`,
      `**Report formats:** ${facts.auditFormats.length} (${list(code(facts.auditFormats))}), all from one audit.`,
      `**GitHub Action:** ${count(facts.action.inputs.length, 'input')} and ${count(facts.action.outputs.length, 'output')}.`,
      line.gate(`a release fails if auditing a generated site of 10,000 pages takes more than ${ms.audit.secondsPer10k} seconds or more than ${ms.audit.heapBytes / 1024 / 1024} MiB of memory.`),
      line.tests(),
    ],
    'commands/cli': (line) => [`**Commands:** ${facts.commands.top.length} (${list(code(facts.commands.top))}), ${facts.commands.all.length} with their subcommands.`, line.tests()],
    'commands/doctor': (line) => [`**Hosts \`fix\` edits a file for:** ${facts.fix.editable.length} (${list(code(facts.fix.editable))}).`, `**Hosts it prints a snippet for:** ${facts.fix.snippets.length} (${list(code(facts.fix.snippets))}).`, line.tests()],
    'commands/reports': (line) => {
      const kinds = facts.commands.of('report');
      const schemas = facts.schemaFiles.filter((file) => file.endsWith('-report.schema.json') && !file.startsWith('audit-'));
      return [`**Reports:** ${kinds.length} (${list(code(kinds))}).`, `**JSON Schemas:** ${count(schemas.length, 'report schema')} exported from the package${schemas.length === kinds.length ? ', one per report' : ''}.`, line.tests()];
    },
    'content/corpus': (line) => [
      `**Options:** ${facts.options.under('corpus') - facts.options.under('corpus.rag')} under \`corpus\` (those of RAG records aside), none required. They are listed in the [configuration reference](${relative('astro-aeo/src/content/corpus/README.md', CONFIG_PAGE)}).`,
      line.rulesInCategory('corpus'),
      line.follows('the [llms.txt proposal](https://llmstxt.org/), a community proposal and not an IETF or W3C standard.'),
      line.gate(`a release fails if planning the chunks of a generated 360-page corpus takes more than ${ms.corpusChunkPlanningMs / 1000} seconds.`),
      line.tests(),
    ],
    'content/corpus/rag': (line) => [line.options('corpus.rag'), line.rulesWithPrefix('rag-'), `**JSON Schemas:** ${list(code(facts.schemaFiles.filter((file) => file.startsWith('rag-') && !file.includes('report'))))}, exported from the package.`, line.tests()],
    'content/extract': (line) => [line.options('markdown.extraction'), line.gate(`a release fails if converting a 100 KB page to Markdown takes more than ${ms.convert100KbP95Ms} ms, or ${ms.convertRich100KbP95Ms} ms for a page dense with figures and code (95th percentile).`), line.tests()],
    'content/markdown': (line) => [line.options('markdown'), line.rulesInCategory('markdown'), line.tests()],
    'content/page': (line) => [line.options('pages'), line.rulesWithPrefix('page-', 'catalog-'), line.tests()],
    'content/renderers': (line) => [
      line.rulesWithPrefix('markdown-renderer-', 'mdx-', 'defuddle-'),
      `**Optional packages:** \`@mdx-js/mdx\` ${facts.peers['@mdx-js/mdx']} for \`astro-aeo/mdx\` and \`defuddle\` ${facts.peers.defuddle} for \`astro-aeo/defuddle\`. Both are optional peers: install one only when you use its adapter.`,
      line.tests(),
    ],
    discovery: (line) => [
      line.options('discovery.robots', 'site.profile'),
      line.rulesWithPrefix('robots-', 'dp-'),
      `**Crawlers:** the robots policy knows ${count(facts.crawlers.robots, 'crawler name')} from ${count(facts.crawlers.operators, 'operator')}, ${facts.crawlers.training} of them used for AI training, each taken from its operator's own documentation.`,
      line.follows('[RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html) for `robots.txt`: crawler exclusion syntax, not authentication or proof of who a crawler is. The domain profile is an Astro-AEO contract, not a standard.'),
      line.tests(),
    ],
    'discovery/indexnow': (line) => [line.options('discovery.indexNow'), line.rulesWithPrefix('indexnow-'), line.follows('the [IndexNow protocol](https://www.indexnow.org/).'), line.tests()],
    'discovery/sitemap': (line) => [line.options('discovery.sitemap'), line.rulesWithPrefix('sitemap-'), line.follows('the [Sitemap protocol](https://www.sitemaps.org/protocol.html): a discovery format, not an indexing guarantee.'), line.tests()],
    'engine/config': (line) => [
      `**Options:** ${facts.options.total} in ${count(facts.options.sections.length, 'section')} (${list(code(facts.options.sections))}), none required.`,
      `**Removed in 2.0:** ${count(facts.removedKeys, 'key')} from 1.0. A build that still sets one stops with an error that names the new place.`,
      '**JSON Schema:** `astro-aeo/schema.json` describes the same options for editors and validators.',
      line.tests(),
    ],
    'engine/integration': (line) => [`**Needs:** Astro ${orNewer(facts.peers.astro)} and Node ${facts.node} or newer.`, `**Runtime dependencies:** ${facts.dependencies.length} (${list(code(facts.dependencies))}).`, `**Options:** ${facts.options.total}, none required.`, line.tests()],
    'graph/schema': (line) => [
      `**Components:** ${facts.components.length} JSON-LD components.`,
      line.options('schema'),
      line.rulesInCategory('structured-data'),
      `**Google profiles:** ${facts.googleProfiles.length} types checked against Google's documented fields (${list(code(facts.googleProfiles))}).`,
      line.follows("[JSON-LD 1.1](https://www.w3.org/TR/json-ld11/) and the [Schema.org](https://schema.org/docs/schemas.html) vocabulary. Google's feature policies are additional requirements."),
      line.tests(),
    ],
    'graph/semantic': (line) => [line.options('metadata'), line.rulesInCategory('metadata'), line.tests()],
    'platforms/emdash': (line) => [
      `**Needs:** EmDash ${orNewer(facts.peers.emdash)}.`,
      `**Examples:** ${count(facts.examples.filter((example) => example.integration === 'emdashAeo').length, 'EmDash example project')} in the repository. Every release builds, audits and serves each one.`,
      line.tests(),
    ],
    'platforms/starlight': (line) => {
      const starlight = facts.examples.filter((example) => example.integration === 'starlightAeo').length;
      return [`**Needs:** Starlight ${orNewer(facts.peers['@astrojs/starlight'])}.`, line.rulesWithPrefix('starlight-'), `**Examples:** ${count(starlight, 'Starlight example project')} in the repository. Every release builds and audits ${starlight === 1 ? 'it' : 'each one'}.`, line.tests()];
    },
    'request/analytics': (line) => [line.options('analytics'), `**Crawlers:** ${count(facts.crawlers.analytics, 'crawler and AI agent')} recognized by name.`, '**JSON Schema:** `astro-aeo/analytics-event.schema.json`, exported from the package.', line.tests()],
    'request/edge': (line) => [`**Hosts:** ${facts.edgeHosts.length} (${hosts(facts.edgeHosts)}), each with its own handler.`, line.tests()],
    'request/plugins': (line) => [`**Stages:** ${facts.pluginStages.length} (${list(code(facts.pluginStages))}).`, line.rulesWithPrefix('plugin-'), line.tests()],
    'request/serving': (line) => [
      `**Adapters:** ${adapterProof(facts)}`,
      line.gate(`a release fails if a request for a Markdown copy takes more than ${ms.requestP95OverheadMs} ms longer than the same page as HTML (95th percentile).`),
      line.follows('standard HTTP semantics for negotiation, `HEAD` and validators ([RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html)).'),
      line.tests(),
    ],
  };
  /** @type {Record<string, Record<string, Block>>} */
  const blocks = {};
  for (const [folder, render] of Object.entries(pages)) {
    const page = `astro-aeo/src/${folder}/README.md`;
    blocks[page] = { numbers: () => section(render(lines(facts, page))) };
  }
  blocks['astro-aeo/src/commands/audit/README.md'].action = () => actionWorkflow(facts);
  return blocks;
}

/** @param {Facts} facts */
function examples(facts) {
  /** @type {Record<string, Record<string, Block>>} */
  const blocks = {};
  for (const example of facts.examples) {
    const page = `examples/${example.name}/README.md`;
    const emdash = example.integration === 'emdashAeo';
    // A static example has a measured build; one that renders on demand writes no page files.
    const site = facts.measured.examples[example.name];
    if (!emdash && !example.adapter && !site) throw new Error(`readme-blocks: examples/${example.name} has no measured build; run pnpm run measure:examples`);
    blocks[page] = {
      numbers: () =>
        section([
          `**Kind:** ${emdash ? `an EmDash site on \`${example.adapter}\`, rendered on demand` : example.adapter ? `rendered on demand with \`${example.adapter}\`` : 'a static site, with no adapter'}.`,
          `**Integration:** \`${example.integration}()\`.`,
          example.components.length > 0 && `**JSON-LD components:** ${example.components.length} (${list(code(example.components))}).`,
          site &&
            `**Measured:** ${count(site.pages, 'page')} with a Markdown copy, ${num(site.htmlBytes)} bytes and ${num(site.htmlTokens)} tokens as HTML, ${num(site.markdownBytes)} bytes and ${num(site.markdownTokens)} tokens as Markdown: ${smaller(site.htmlBytes, site.markdownBytes)} percent fewer bytes and ${smaller(site.htmlTokens, site.markdownTokens)} percent fewer tokens ([approximate count](${relative(page, TOKENS_PAGE)})). Taken on ${facts.measured.measured} with ${facts.measured.version}.`,
          emdash
            ? '**Checked:** every release builds it, audits it and serves it from a seeded database (`examples/emdash.test.js`).'
            : site
              ? `**Checked:** every release builds it, audits it (${count(site.auditErrors, 'error')}, ${count(site.auditWarnings, 'warning')}) and compares the build with the figures above (\`examples/examples.test.js\`).`
              : '**Checked:** every release builds it (`examples/examples.test.js`). Its pages render on demand, so the build has no page files to audit.',
        ]),
    };
  }
  return blocks;
}

/** A heading count of the page itself, outside fenced code. @param {string} text @param {string} marks `##` or `###`. @param {string[]} [except] */
function headings(text, marks, except = []) {
  let fenced = false;
  let found = 0;
  for (const line of text.split('\n')) {
    if (/^\s{0,3}(```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced && line.startsWith(`${marks} `) && !except.includes(line.slice(marks.length + 1).trim())) found++;
  }
  return found;
}

/** @param {Facts} facts */
function guides(facts) {
  const adapters = `**Adapters:** ${adapterProof(facts)}`;
  /** @type {Record<string, Block>} */
  const pages = {
    'first-build.md': () => section([`**Needs:** Astro ${orNewer(facts.peers.astro)} and Node ${facts.node} or newer.`, `**Options:** ${facts.options.total}, none required.`, `**Runtime dependencies:** ${facts.dependencies.length}.`]),
    'check-it-works.md': () =>
      section([
        `**Rules:** ${count(facts.rules.total, 'rule')} in ${count(facts.rules.categories.length, 'category', 'categories')}: ${facts.rules.withSeverity('error')} errors, ${facts.rules.withSeverity('warning')} warnings and ${facts.rules.withSeverity('info')} notes. Each is in the [rule reference](../rules.md).`,
        `**Where a rule is raised:** ${facts.rules.raisedBy('offline')} by the audit of a build folder and ${facts.rules.raisedBy('live')} by the audit of a deployed site. A rule can be raised in both.`,
        `**Report formats:** ${facts.auditFormats.length} (${list(code(facts.auditFormats))}).`,
      ]),
    'deploy.md': () =>
      section([
        adapters,
        `**Static edge hosts:** ${facts.edgeHosts.length} (${hosts(facts.edgeHosts)}).`,
        `**Hosts \`fix\` edits a file for:** ${facts.fix.editable.length} (${list(code(facts.fix.editable))}). It prints a snippet for ${facts.fix.snippets.length} more (${list(code(facts.fix.snippets))}).`,
      ]),
    'troubleshooting.md': (text) => section([`**On this page:** ${count(headings(text, '###'), 'symptom')}.`, `**Rules:** ${facts.rules.total}, each listed in the [rule reference](../rules.md) under the ID that a finding shows in brackets.`]),
    'glossary.md': (text) => section([`**On this page:** ${count(headings(text, '##', ['Numbers and proof', 'Next']), 'term')}.`]),
  };
  /** @type {Record<string, Record<string, Block>>} */
  const blocks = {};
  for (const guide of facts.guides) {
    if (!pages[guide]) throw new Error(`readme-blocks: docs/guides/${guide} has no "Numbers and proof" row`);
    blocks[`docs/guides/${guide}`] = { numbers: pages[guide] };
  }
  return blocks;
}

/** @param {Facts} facts */
function otherPages(facts) {
  const kinds = { static: 0, server: 0, emdash: 0 };
  for (const example of facts.examples) kinds[example.integration === 'emdashAeo' ? 'emdash' : example.adapter ? 'server' : 'static']++;
  const groups = new Set(PAGES.map((page) => page.group).filter(Boolean));
  return /** @type {Record<string, Record<string, Block>>} */ ({
    'examples/README.md': {
      numbers: () => section([`**Examples:** ${facts.examples.length}: ${kinds.static} static, ${kinds.server} server-rendered and ${kinds.emdash} on EmDash.`, '**Checked:** every release builds and audits each one (`examples/examples.test.js` and `examples/emdash.test.js`).']),
    },
    'bundles/create-astro-aeo/README.md': {
      numbers: () => section([`**Templates:** ${facts.examples.length}, one per example project.`, `**Runtime dependencies:** ${facts.starter.dependencies}.`, `**Needs:** Node ${facts.starter.node} or newer.`]),
    },
    'bundles/docs-site/README.md': {
      numbers: () =>
        section([
          `**Pages:** ${PAGES.length} in ${count(groups.size, 'group')}, each written from a Markdown file of the repository and none by hand.`,
          `**Sources:** ${count(facts.featurePages.length, 'feature page')}, ${count(facts.examples.length, 'example')} and ${count(facts.guides.length, 'guide')}.`,
        ]),
    },
    'astro-aeo/docs/migrating.md': {
      numbers: () => section([`**Removed in 2.0:** ${count(facts.removedKeys, 'configuration key')} from 1.0, each with its new place in the [table of the front page](../../README.md#migrating-to-20).`]),
    },
    'astro-aeo/docs/STANDARDS_AND_COMPATIBILITY.md': {
      numbers: () =>
        section([
          `**Needs:** Astro ${orNewer(facts.peers.astro)} and Node ${facts.node} or newer.`,
          `**Adapters:** ${adapterProof(facts)}`,
          `**Optional peers:** Starlight ${orNewer(facts.peers['@astrojs/starlight'])} and EmDash ${orNewer(facts.peers.emdash)}.`,
          `**Runtime dependencies:** ${facts.dependencies.length} (${list(code(facts.dependencies))}).`,
        ]),
    },
  });
}

/**
 * Every README with generated blocks, and each block's renderer.
 *
 * @param {Facts} facts
 * @returns {Record<string, Record<string, Block>>} By repository-relative path, then block id.
 */
export function blocksOf(facts) {
  return { 'README.md': frontPage(facts), ...featurePages(facts), ...examples(facts), ...guides(facts), ...otherPages(facts) };
}

/** The ids of the blocks a README text holds, in order. @param {string} text */
export function blockIds(text) {
  return [...text.matchAll(BLOCK)].map((match) => match[1]);
}

/**
 * Writes each block between its markers. A block the README lacks, a marker pair with no
 * block and a repeated id all throw: a README and this table must name the same blocks.
 *
 * @param {string} text The README.
 * @param {Record<string, Block>} blocks
 * @param {string} [name] The README's path, for error messages.
 * @returns {string}
 */
export function applyBlocks(text, blocks, name = 'README') {
  const ids = blockIds(text);
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (repeated) throw new Error(`${name}: the block "${repeated}" appears twice`);
  const unknown = ids.find((id) => !Object.hasOwn(blocks, id));
  if (unknown) throw new Error(`${name}: no generated block is named "${unknown}"`);
  const missing = Object.keys(blocks).find((id) => !ids.includes(id));
  if (missing) throw new Error(`${name}: add the markers <!-- generated:${missing} --> and <!-- /generated:${missing} --> where the block belongs`);
  // A block may count things in the README itself, so it reads the text without any block.
  const bare = text.replace(BLOCK, '');
  return text.replace(BLOCK, (_, id) => `<!-- generated:${id} -->\n\n${blocks[id](bare)}\n\n<!-- /generated:${id} -->`);
}
