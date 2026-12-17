// @ts-check
// The numbers the READMEs show, read from the code and the committed files that own them.
// Nothing here is typed by hand: a README number that changes is a change in one of these
// sources, and `readme-blocks.test.js` fails until `pnpm run readme:numbers` has run.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { RESULTS_FILE, readResults } from '../../benchmarks/examples-markdown.mjs';
import { AUDIT_CEILINGS, RELEASE_THRESHOLDS } from '../../benchmarks/thresholds.mjs';
import { cliCommands } from '../../release/compatibility-report.mjs';
import { AUDIT_FORMATS } from '../../src/commands/audit/cli/formats/audit-formats.js';
import { AUDIT_CATEGORIES, listRules } from '../../src/commands/audit/rules.js';
import { EDITABLE, PROVIDER_NAMES } from '../../src/commands/doctor/fix/fix.js';
import { ANALYTICS_CRAWLER_REGISTRY, CRAWLER_REGISTRY } from '../../src/discovery/crawler-registry.js';
import { LEGACY_MOVES } from '../../src/engine/config/config-removed.js';
import { CONFIG_SHAPE, resolveConfig } from '../../src/engine/config/config.js';
import { GOOGLE_PROFILES } from '../../src/graph/schema/schema-google.js';
import { PLUGIN_STAGES } from '../../src/request/plugins/stages.js';
import { PACKAGE_ROOT, REPO_ROOT } from '../lib/paths.mjs';

/** The adapters Astro-AEO's request-time tests build a fixture for, in the order the docs name them. */
const ADAPTER_ORDER = ['node', 'cloudflare', 'netlify', 'vercel', 'deno'];

/**
 * @typedef {object} ExampleFacts
 * @property {string} name Folder name under `examples/`.
 * @property {'aeo' | 'starlightAeo' | 'emdashAeo'} integration The call in its `astro.config.mjs`.
 * @property {string | null} adapter The Astro adapter package it depends on, or null for a static site.
 * @property {string[]} components The JSON-LD components its source uses, sorted.
 */

/** @param {string} path Repository-relative. */
const read = (path) => readFileSync(join(REPO_ROOT, path), 'utf8');

/** @param {string[]} patterns Repository-relative pathspecs. @returns {string[]} Tracked files that exist. */
function tracked(...patterns) {
  return execFileSync('git', ['ls-files', '-z', '--', ...patterns], { cwd: REPO_ROOT, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file && existsSync(join(REPO_ROOT, file)));
}

/** Every option path of `CONFIG_SHAPE` whose value is not itself a section, such as `corpus.index.sections`. */
function optionPaths() {
  /** @type {string[]} */
  const paths = [];
  /** @param {Record<string, unknown>} shape @param {string} prefix */
  const walk = (shape, prefix) => {
    for (const [key, value] of Object.entries(shape)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0) walk(/** @type {Record<string, unknown>} */ (value), path);
      else paths.push(path);
    }
  };
  walk(/** @type {Record<string, unknown>} */ (CONFIG_SHAPE), '');
  return paths;
}

/** @param {string} name @param {string[]} componentNames @returns {ExampleFacts} */
function exampleFacts(name, componentNames) {
  const manifest = JSON.parse(read(`examples/${name}/package.json`));
  const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
  const config = read(`examples/${name}/astro.config.mjs`);
  const integration = /\bemdashAeo\(/.test(config) ? 'emdashAeo' : /\bstarlightAeo\(/.test(config) ? 'starlightAeo' : 'aeo';
  const adapter = ADAPTER_ORDER.map((id) => `@astrojs/${id}`).find((id) => id in dependencies) ?? null;
  const source = tracked(`examples/${name}/src`)
    .filter((file) => /\.(astro|mdx?|[jt]sx?)$/.test(file))
    .map(read)
    .join('\n');
  return { name, integration, adapter, components: componentNames.filter((component) => new RegExp(`\\b${component}\\b`).test(source)).sort() };
}

/**
 * Reads every fact once. The checkout must be a git repository: the lists of examples and
 * shipped READMEs are the tracked ones, as in the repository checks.
 */
export function readFacts() {
  const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));
  const rules = listRules();
  const options = optionPaths();
  // Throws if an option without a default were required, so "none required" stays a checked claim.
  resolveConfig({});
  const components = [...read('astro-aeo/src/entries/components.js').matchAll(/default as (\w+JsonLd)\b/g)].map((match) => match[1]);
  const commands = cliCommands(read('astro-aeo/src/commands/cli/astro-aeo.js'));
  const action = parse(read('action.yml'));
  const fixtures = readdirSync(join(PACKAGE_ROOT, 'fixtures/adapters'));
  const exampleNames = [...new Set(tracked('examples/*/package.json').map((file) => file.split('/')[1]))].sort();
  /** `files` negations that name a README: the maintainer notes npm does not ship. */
  const unshipped = new Set(pkg.files.filter((/** @type {string} */ entry) => entry.startsWith('!') && entry.endsWith('README.md')).map((/** @type {string} */ entry) => `astro-aeo/${entry.slice(1)}`));
  const exportPaths = Object.keys(pkg.exports);
  const starter = JSON.parse(read('bundles/create-astro-aeo/package.json'));
  // The builds of the static examples, measured by `pnpm run measure:examples`. The examples
  // test compares every fresh build with this file, so a figure taken from it stays true.
  const measured = readResults();
  if (!measured) throw new Error(`readme-facts: ${RESULTS_FILE} is missing; run pnpm run measure:examples`);
  return {
    version: /** @type {string} */ (pkg.version),
    license: /** @type {string} */ (pkg.license),
    node: /** @type {string} */ (pkg.engines.node).replace(/^>=/, ''),
    peers: /** @type {Record<string, string>} */ (pkg.peerDependencies),
    dependencies: Object.keys(pkg.dependencies).sort(),
    exportPaths,
    edgeHosts: exportPaths.filter((path) => path.startsWith('./edge/')).map((path) => path.slice('./edge/'.length)),
    schemaFiles: exportPaths.filter((path) => path.endsWith('.schema.json')).map((path) => path.slice(2)),
    rules: {
      total: rules.length,
      categories: [...AUDIT_CATEGORIES],
      /** @param {string} category */
      inCategory: (category) => rules.filter((rule) => rule.category === category).length,
      /** @param {string} severity */
      withSeverity: (severity) => rules.filter((rule) => rule.severity === severity).length,
      /** @param {string} mode */
      raisedBy: (mode) => rules.filter((rule) => rule.applicability.includes(/** @type {any} */ (mode))).length,
      /** @param {string[]} prefixes */
      withPrefix: (...prefixes) => rules.filter((rule) => prefixes.some((prefix) => rule.ruleId.startsWith(prefix))).length,
    },
    options: {
      total: options.length,
      sections: Object.keys(CONFIG_SHAPE),
      /** The options at or below a path. @param {string} path */
      under: (path) => options.filter((option) => option === path || option.startsWith(`${path}.`)).length,
    },
    removedKeys: LEGACY_MOVES.length,
    components,
    commands: {
      top: [...new Set(commands.map((command) => command.split(' ')[0]))],
      all: commands,
      /** The subcommands of a command, such as the kinds of `report`. @param {string} command */
      of: (command) => commands.filter((entry) => entry.startsWith(`${command} `)).map((entry) => entry.slice(command.length + 1)),
    },
    auditFormats: Object.keys(AUDIT_FORMATS),
    action: {
      inputs: Object.keys(action.inputs ?? {}),
      required: Object.entries(action.inputs ?? {})
        .filter(([, input]) => input?.required === true)
        .map(([name]) => name),
      outputs: Object.keys(action.outputs ?? {}),
    },
    fix: { editable: [...EDITABLE], snippets: PROVIDER_NAMES.filter((name) => !EDITABLE.includes(/** @type {any} */ (name))) },
    pluginStages: [...PLUGIN_STAGES],
    crawlers: {
      robots: CRAWLER_REGISTRY.length,
      operators: new Set(CRAWLER_REGISTRY.map((entry) => entry.operator)).size,
      training: CRAWLER_REGISTRY.filter((entry) => entry.purposes.includes('training')).length,
      analytics: ANALYTICS_CRAWLER_REGISTRY.length,
    },
    googleProfiles: Object.keys(GOOGLE_PROFILES),
    adapters: ADAPTER_ORDER.filter((id) => fixtures.includes(id)),
    ceilings: { ...RELEASE_THRESHOLDS, audit: AUDIT_CEILINGS },
    examples: exampleNames.map((name) => exampleFacts(name, components)),
    measured,
    starter: { dependencies: Object.keys(starter.dependencies ?? {}).length, node: /** @type {string} */ (starter.engines.node).replace(/^>=/, '') },
    featurePages: tracked('astro-aeo/src/**/README.md').filter((file) => !unshipped.has(file)),
    guides: existsSync(join(REPO_ROOT, 'docs/guides'))
      ? readdirSync(join(REPO_ROOT, 'docs/guides'))
          .filter((file) => file.endsWith('.md'))
          .sort()
      : [],
  };
}

/** @typedef {ReturnType<typeof readFacts>} Facts */
