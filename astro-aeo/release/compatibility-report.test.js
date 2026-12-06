import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  EXPECTED_CHANGES,
  EXPECTED_REMOVALS,
  MEMBER_LEVEL_NOTES,
  artifactOwnerNames,
  auditRuleIds,
  cliCommands,
  collectSurfaces,
  compareSurfaces,
  DEFAULT_BASE,
  declarationNames,
  declarationSurface,
  exportSurface,
  formatExpected,
  packagePrefixIn,
  packageView,
  parityFromVitestJson,
  publishedRoots,
  readFirst,
  renderMarkdown,
  resolveParityTests,
  schemaPaths,
} from './compatibility-report.mjs';
import { PACKAGE_ROOT } from '../ops/lib/paths.mjs';
import { listRules } from '../src/commands/audit/rules.js';

/**
 * The allowlists 2.0.0 shipped with, kept to prove the comparison on a real major
 * release. Declarations are re-spelled from `src/index.d.ts#Name` to the subpath keys.
 */
const REMOVALS_2_0_0 = {
  declarations: ['.#DotmdOptions', '.#LlmsTxtOptions', '.#LlmsFullTxtOptions', '.#UrlMapOptions', '.#RobotsTxtOptions', '.#SitemapOptions', '.#SitemapAliasOptions', '.#DomainProfileOptions', '.#LegacyAeoConfig', '.#ResolvedAeoConfig', './page#CatalogPage'],
  schema: ['include', 'exclude', 'respectNoindex', 'stripTitleSuffix', 'dotmd', 'dotmd.*', 'llmsTxt', 'llmsTxt.*', 'llmsFullTxt', 'llmsFullTxt.*', 'urlMap', 'urlMap.*', 'sitemap', 'sitemap.*', 'sitemapAlias', 'sitemapAlias.*', 'robotsTxt', 'robotsTxt.*', 'domainProfile', 'domainProfile.*'],
};
const CHANGES_2_0_0 = {
  peerDependencies: ['astro: >=5.0.0 -> >=6.0.0'],
  engines: ['node: >=20.19.5 -> >=22.22.1'],
};

/** @param {Record<string, string>} files */
function tree(files) {
  return { read: (/** @type {string} */ path) => files[path] ?? null, files: Object.keys(files) };
}

const BASE = tree({
  'package.json': JSON.stringify({
    name: 'astro-aeo',
    exports: {
      '.': { types: './src/index.d.ts', default: './src/index.js' },
      './page': { types: './src/page.d.ts', default: './src/page.js' },
    },
    bin: { 'astro-aeo': './bin/astro-aeo.js' },
    dependencies: { turndown: '1' },
    peerDependencies: { astro: '>=5.0.0' },
    engines: { node: '>=20.19.5' },
  }),
  'src/index.d.ts': 'export interface Kept {}\nexport interface Dropped {}\nexport default function aeo(): void;\n',
  'src/page.d.ts': 'export type CatalogPage = PageDescriptor;\nexport { a as b, type C } from "./x";\n',
  'schema/astro-aeo.schema.json': JSON.stringify({
    properties: { pages: { properties: { exclude: {} } }, dotmd: { properties: { enabled: {} } } },
  }),
  'bin/astro-aeo.js': 'const HELP = `x\n\nUsage:\n  astro-aeo validate [distDir]  V\n  astro-aeo report traffic|changes [input]\n  astro-aeo indexnow prepare [d]  P\n  astro-aeo --help  H\n\nOptions`;',
  'src/audit/rules.js': "...rules('metadata', 'error', ['build'], [\n  'aeo-head-invalid', 'aeo-head-multiple',\n]),",
  'src/build/artifacts.js': "/** @type {ArtifactOwner[]} */\nconst OWNER_ORDER = [\n  'llmsTxt',\n];\n",
});

describe('surface collection', () => {
  test('reads every published surface from a tree', () => {
    const surfaces = collectSurfaces(BASE.read, BASE.files);
    expect(surfaces.exports.list).toEqual(['.', '. (order)', '. [default]', '. [types]', './page', './page (order)', './page [default]', './page [types]']);
    expect(surfaces.exports.values).toEqual({
      '. (order)': '[types] > [default]',
      '. [default]': './src/index.js',
      '. [types]': './src/index.d.ts',
      './page (order)': '[types] > [default]',
      './page [default]': './src/page.js',
      './page [types]': './src/page.d.ts',
    });
    expect(surfaces.bin.values).toEqual({ 'astro-aeo': './bin/astro-aeo.js' });
    expect(surfaces.engines.values).toEqual({ node: '>=20.19.5' });
    expect(surfaces.declarations.list).toEqual(['.#Dropped', '.#Kept', '.#default', './page#C', './page#CatalogPage', './page#b']);
    expect(surfaces.schema.list).toEqual(['dotmd', 'dotmd.enabled', 'pages', 'pages.exclude']);
    expect(surfaces.cli.list).toEqual(['indexnow prepare', 'report changes', 'report traffic', 'validate']);
    expect(surfaces.auditRules.list).toEqual(['aeo-head-invalid', 'aeo-head-multiple']);
    expect(surfaces.artifactOwners.list).toEqual(['llmsTxt']);
  });

  test('parses the declaration, schema, CLI and rule shapes it relies on', () => {
    expect(declarationNames('export declare const x: 1;\nexport * from "./y";')).toEqual(['x', '* from ./y']);
    expect(declarationNames('export * as ns from "./y";\ndeclare module "z" {\n  export const inner: 1;\n}')).toEqual(['ns']);
    expect(schemaPaths({ properties: { a: { properties: { b: {} } } } })).toEqual(['a', 'a.b']);
    expect(cliCommands('Usage:\n  astro-aeo report traffic|changes|inspect|graph|rag [input]\n\n')).toEqual(['report traffic', 'report changes', 'report inspect', 'report graph', 'report rag']);
    expect(cliCommands('Usage:\n  astro-aeo a|b c|d e [x]\n\n')).toEqual(['a c e', 'a d e', 'b c e', 'b d e']);
    expect(auditRuleIds("rules('a', 'warning', [], ['x'])")).toEqual(['x']);
  });

  test('reads rule IDs from calls Biome wraps with a trailing comma', () => {
    const wrapped = "  ...rules(\n    'build',\n    'error',\n    ['build'],\n    [\n      'first-id',\n      'second-id',\n    ],\n  ),\n  ...rules('corpus', 'warning', ['offline'], ['third-id']),\n";
    expect(auditRuleIds(wrapped)).toEqual(['first-id', 'second-id', 'third-id']);
  });

  test('reads exactly the rule IDs the shipped registry lists, in its order', () => {
    const ids = auditRuleIds(readFileSync(join(PACKAGE_ROOT, 'src/commands/audit/rules.js'), 'utf8'));
    expect(ids).toEqual(listRules().map((rule) => rule.ruleId));
  });

  test('flattens nested export conditions and root shorthands', () => {
    expect(
      exportSurface({
        './x': { node: { import: './x.mjs', require: './x.cjs' }, default: './x.js' },
      }).values,
    ).toEqual({
      './x [node.import]': './x.mjs',
      './x [node.require]': './x.cjs',
      './x [default]': './x.js',
      './x (order)': '[node.import] > [node.require] > [default]',
    });
    expect(exportSurface('./index.js').list).toEqual(['.', '. (order)', '. [default]']);
    expect(exportSurface({ import: './i.js', types: './i.d.ts' }).list).toEqual(['.', '. (order)', '. [import]', '. [types]']);
    expect(exportSurface({}).list).toEqual([]);
  });

  test('keeps a dotted condition name apart from nested conditions', () => {
    expect(exportSurface({ './x': { 'a.b': './1.js' } }).list).toEqual(['./x', './x (order)', './x ["a.b"]']);
    expect(exportSurface({ './x': { a: { b: './1.js' } } }).list).toEqual(['./x', './x (order)', './x [a.b]']);
  });

  test('records every member of a fallback array, conditions included', () => {
    expect(exportSurface({ './x': [{ node: './n.js' }, './d.js'] }).values).toEqual({
      './x (order)': '[default]',
      './x [default]': '[{"node":"./n.js"},"./d.js"]',
    });
  });

  test('a string bin names the package', () => {
    const surfaces = collectSurfaces(tree({ 'package.json': JSON.stringify({ name: 'x', bin: './cli.js' }) }).read, []);
    expect(surfaces.bin.values).toEqual({ x: './cli.js' });
  });
});

describe('comparison', () => {
  const current = tree({
    ...Object.fromEntries(BASE.files.map((file) => [file, BASE.read(file)])),
    'package.json': JSON.stringify({
      name: 'astro-aeo',
      exports: {
        '.': { types: './src/index.d.ts', default: './src/index.js' },
        './page': { types: './src/page.d.ts', default: './src/page.js' },
        './new': './src/new.js',
      },
      bin: { 'astro-aeo': './bin/astro-aeo.js' },
      dependencies: { turndown: '1' },
      peerDependencies: { astro: '>=6.0.0' },
      engines: { node: '>=22.22.1' },
    }),
    'src/index.d.ts': 'export interface Kept {}\nexport default function aeo(): void;\n',
    'src/page.d.ts': 'export { a as b, type C } from "./x";\n',
    'schema/astro-aeo.schema.json': JSON.stringify({
      properties: { pages: { properties: { exclude: {} } } },
    }),
  });
  const diff = (/** @type {any} */ expected) => compareSurfaces(collectSurfaces(BASE.read, BASE.files), collectSurfaces(current.read, current.files), expected);

  test('lists removals, additions and changes', () => {
    const result = diff({});
    expect(result.declarations.removed).toEqual(['.#Dropped', './page#CatalogPage']);
    expect(result.exports.added).toEqual(['./new', './new (order)', './new [default]']);
    expect(result.peerDependencies.changed).toEqual(['astro: >=5.0.0 -> >=6.0.0']);
    expect(result.schema.removed).toEqual(['dotmd', 'dotmd.enabled']);
  });

  test('fails every removal or change that is not expected', () => {
    const result = diff({});
    expect(result.declarations.unexpected).toEqual(['removed .#Dropped', 'removed ./page#CatalogPage']);
    expect(result.engines.unexpected).toEqual(['changed node: >=20.19.5 -> >=22.22.1']);
    expect(result.exports.unexpected).toEqual([]);
  });

  test('accepts exact and prefix allowlist entries', () => {
    const result = diff({
      removals: { declarations: ['.#Dropped', './page#CatalogPage'], schema: ['dotmd', 'dotmd.*'] },
      changes: {
        peerDependencies: ['astro: >=5.0.0 -> >=6.0.0'],
        engines: ['node: >=20.19.5 -> >=22.22.1'],
      },
    });
    expect(Object.values(result).flatMap((entry) => entry.unexpected)).toEqual([]);
  });

  test('the 2.0.0 allowlists accept its removals and floor changes, and nothing else', () => {
    const result = diff({ removals: REMOVALS_2_0_0, changes: CHANGES_2_0_0 });
    expect(result.declarations.unexpected).toEqual(['removed .#Dropped']);
    expect(result.schema.unexpected).toEqual([]);
    expect(result.peerDependencies.unexpected).toEqual([]);
    expect(result.engines.unexpected).toEqual([]);
  });

  test('the defaults expect no removal and only retargeted entry files', () => {
    expect(DEFAULT_BASE).toBe('2.0.1');
    expect(EXPECTED_REMOVALS).toEqual({});
    expect(MEMBER_LEVEL_NOTES).toEqual([]);
    // Files move, nothing else changes: each expected change is an `exports` condition
    // or a `bin` entry of the current package.json, spelled with its current target,
    // and that target exists.
    const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));
    /** @type {Record<string, Record<string, string>>} */
    const targets = {
      exports: exportSurface(pkg.exports).values,
      bin: typeof pkg.bin === 'string' ? { [pkg.name]: pkg.bin } : (pkg.bin ?? {}),
    };
    for (const [surface, entries] of Object.entries(EXPECTED_CHANGES)) {
      expect(['exports', 'bin']).toContain(surface);
      for (const entry of entries) {
        const match = /^(.+): (\S+) -> (\S+)$/u.exec(entry);
        expect(match, entry).not.toBeNull();
        const [, name, , to] = /** @type {RegExpExecArray} */ (match);
        if (surface === 'exports') expect(name, entry).toMatch(/^\.\S* \[[^\]]+\]$/u);
        expect(targets[surface][name], entry).toBe(to);
        expect(existsSync(join(PACKAGE_ROOT, to)), entry).toBe(true);
      }
    }
    // Every target in src/entries/ or in a feature folder inside an area (src/<area>/<feature>/)
    // moved there after the base, so each is listed.
    const entryConditions = Object.keys(targets.exports).filter((name) => /^\.\/src\/(?:entries\/|[^/]+\/[^/]+\/)/u.test(targets.exports[name]));
    expect(entryConditions.length).toBeGreaterThan(20);
    expect(EXPECTED_CHANGES.exports.map((entry) => entry.split(': ')[0]).sort()).toEqual(entryConditions.sort());
    const result = compareSurfaces(collectSurfaces(BASE.read, BASE.files), collectSurfaces(current.read, current.files));
    expect(result.declarations.unexpected).toEqual(['removed .#Dropped', 'removed ./page#CatalogPage']);
    expect(result.schema.unexpected).toEqual(['removed dotmd', 'removed dotmd.enabled']);
    expect(result.peerDependencies.unexpected).toEqual(['changed astro: >=5.0.0 -> >=6.0.0']);
    expect(result.engines.unexpected).toEqual(['changed node: >=20.19.5 -> >=22.22.1']);
  });

  /** @param {(pkg: any) => void} edit @param {Record<string, string>} [files] */
  const edited = (edit, files = {}) => {
    const pkg = JSON.parse(/** @type {string} */ (BASE.read('package.json')));
    edit(pkg);
    const next = tree({
      ...Object.fromEntries(BASE.files.map((file) => [file, BASE.read(file)])),
      ...files,
      'package.json': JSON.stringify(pkg),
    });
    return compareSurfaces(collectSurfaces(BASE.read, BASE.files), collectSurfaces(next.read, next.files), {});
  };

  test('a dropped export condition is an unexpected removal', () => {
    const result = edited((pkg) => {
      pkg.exports['./page'] = { default: './src/page.js' };
    });
    expect(result.exports.unexpected).toEqual(['removed ./page [types]']);
  });

  test('a retargeted export condition is an unexpected change', () => {
    const result = edited((pkg) => {
      pkg.exports['./page'].default = './src/page-v2.js';
    });
    expect(result.exports.unexpected).toEqual(['changed ./page [default]: ./src/page.js -> ./src/page-v2.js']);
  });

  test('reordering export conditions is an unexpected change', () => {
    const result = edited((pkg) => {
      pkg.exports['./page'] = { default: './src/page.js', types: './src/page.d.ts' };
    });
    expect(result.exports.unexpected).toEqual(['changed ./page (order): [types] > [default] -> [default] > [types]']);
  });

  test('retargeting a fallback array member is an unexpected change', () => {
    const before = { './x': [{ node: './n.js' }, './d.js'] };
    const after = { './x': [{ node: './other.js' }, './d.js'] };
    const result = compareSurfaces({ exports: exportSurface(before) }, { exports: exportSurface(after) }, {});
    expect(result.exports.unexpected).toEqual(['changed ./x [default]: [{"node":"./n.js"},"./d.js"] -> [{"node":"./other.js"},"./d.js"]']);
  });

  test('a new export condition is only an addition', () => {
    const result = edited((pkg) => {
      pkg.exports['./page'] = {
        types: './src/page.d.ts',
        import: './src/page.js',
        default: './src/page.js',
      };
    });
    expect(result.exports.added).toEqual(['./page [import]']);
    expect(result.exports.unexpected).toEqual([]);
  });

  test('a retargeted bin is an unexpected change', () => {
    const result = edited((pkg) => {
      pkg.bin['astro-aeo'] = './bin/other.js';
    });
    expect(result.bin.unexpected).toEqual(['changed astro-aeo: ./bin/astro-aeo.js -> ./bin/other.js']);
  });

  test('a dropped report mode is an unexpected removal', () => {
    const result = edited(() => {}, {
      'bin/astro-aeo.js': /** @type {string} */ (BASE.read('bin/astro-aeo.js')).replace('traffic|changes', 'traffic'),
    });
    expect(result.cli.unexpected).toEqual(['removed report changes']);
  });

  test('renders not-run sections as not run', () => {
    const markdown = renderMarkdown({
      version: '2.0.1',
      base: '2.0.0',
      head: 'abc1234',
      surfaces: {
        exports: {
          before: 2,
          after: 3,
          removed: [],
          added: ['./new'],
          changed: [],
          unexpected: [],
        },
      },
      parity: null,
      gates: null,
      sizes: null,
      toolchain: { node: '24' },
    });
    expect(markdown).toContain('| exports | 2 | 3 | 0 | 1 | 0 | 0 |');
    expect(markdown).toContain('None are expected in this release.');
    expect(markdown).toContain('Not run. Pass `--run-parity`');
    expect(markdown).toContain('Not run. `release:check`');
    expect(markdown).toContain('Not measured.');
  });

  test('renders member-level notes and a parity failure reason', () => {
    const markdown = renderMarkdown({
      version: '3.0.0',
      base: '2.0.1',
      head: 'abc1234',
      surfaces: {},
      memberLevelNotes: ['`AeoHeadProps.author` (use `authors`)'],
      parity: [{ test: 'a.test.js', status: 'failed', astro: '7', reason: 'no report' }],
      gates: null,
      sizes: null,
      toolchain: {},
    });
    expect(markdown).toContain('This release makes these on purpose:\n\n- `AeoHeadProps.author` (use `authors`)');
    expect(markdown).toContain('| `a.test.js` | failed (no report) | 7 |');
  });

  test('escapes a pipe in a parity reason so the table keeps its columns', () => {
    const markdown = renderMarkdown({
      version: '2.0.1',
      base: '2.0.0',
      head: 'abc1234',
      surfaces: {},
      parity: [{ test: 'a.test.js', status: 'failed', astro: '7', reason: 'a | b' }],
      gates: null,
      sizes: null,
      toolchain: {},
    });
    expect(markdown).toContain('| `a.test.js` | failed (a \\| b) | 7 |');
  });
});

describe('byte parity', () => {
  const report = (/** @type {any[]} */ testResults) => JSON.stringify({ testResults });
  /** The old-layout paths, passed explicitly so these tests do not depend on where the files are today. */
  const OLD = ['src/golden-output.e2e.test.js', 'src/config-compat.e2e.test.js'];

  test('records each parity test from its own Vitest result', () => {
    const result = parityFromVitestJson(
      report([
        { name: '/repo/src/golden-output.e2e.test.js', status: 'passed' },
        { name: '/repo/src/config-compat.e2e.test.js', status: 'failed' },
      ]),
      'unused',
      '7.4.13',
      true,
      OLD,
    );
    expect(result).toEqual([
      { test: 'src/golden-output.e2e.test.js', status: 'passed', astro: '7.4.13' },
      { test: 'src/config-compat.e2e.test.js', status: 'failed', astro: '7.4.13' },
    ]);
  });

  test('a non-zero Vitest exit fails a parity test its report marked passed', () => {
    const passed = report([
      { name: '/repo/src/golden-output.e2e.test.js', status: 'passed' },
      { name: '/repo/src/config-compat.e2e.test.js', status: 'passed' },
    ]);
    expect(parityFromVitestJson(passed, 'unused', '7', false, OLD)).toEqual([
      {
        test: 'src/golden-output.e2e.test.js',
        status: 'failed',
        astro: '7',
        reason: 'Vitest exited non-zero',
      },
      {
        test: 'src/config-compat.e2e.test.js',
        status: 'failed',
        astro: '7',
        reason: 'Vitest exited non-zero',
      },
    ]);
  });

  test('a file whose byte comparison was skipped is partial, not passed', () => {
    const result = parityFromVitestJson(
      report([
        {
          name: '/repo/src/golden-output.e2e.test.js',
          status: 'passed',
          assertionResults: [{ status: 'passed' }, { status: 'skipped' }],
        },
        {
          name: '/repo/src/config-compat.e2e.test.js',
          status: 'passed',
          assertionResults: [{ status: 'passed' }],
        },
      ]),
      'unused',
      '6',
      true,
      OLD,
    );
    expect(result).toEqual([
      {
        test: 'src/golden-output.e2e.test.js',
        status: 'partial',
        astro: '6',
        reason: '1 of 2 tests did not run',
      },
      { test: 'src/config-compat.e2e.test.js', status: 'passed', astro: '6' },
    ]);
  });

  test('a test missing from the report did not run', () => {
    const result = parityFromVitestJson(report([{ name: '/repo/src/golden-output.e2e.test.js', status: 'passed' }]), 'unused', '7', true, OLD);
    expect(result.map((entry) => entry.status)).toEqual(['passed', 'not run']);
  });

  test('resolves each parity test to its current location, an older one, or neither', () => {
    const at = (/** @type {string[]} */ paths) => resolveParityTests((path) => paths.includes(path));
    expect(at(['src/engine/integration/golden-output.e2e.test.js', 'src/engine/integration/config-compat.e2e.test.js'])).toEqual([
      { name: 'golden-output.e2e.test.js', path: 'src/engine/integration/golden-output.e2e.test.js' },
      { name: 'config-compat.e2e.test.js', path: 'src/engine/integration/config-compat.e2e.test.js' },
    ]);
    // The current place wins when an older one exists too.
    expect(at(['src/engine/integration/golden-output.e2e.test.js', 'test/e2e/golden-output.e2e.test.js'])[0]).toEqual({ name: 'golden-output.e2e.test.js', path: 'src/engine/integration/golden-output.e2e.test.js' });
    expect(at(['src/golden-output.e2e.test.js', 'src/config-compat.e2e.test.js'])).toEqual([
      { name: 'golden-output.e2e.test.js', path: 'src/golden-output.e2e.test.js' },
      { name: 'config-compat.e2e.test.js', path: 'src/config-compat.e2e.test.js' },
    ]);
    expect(at(['test/e2e/golden-output.e2e.test.js', 'test/e2e/config-compat.e2e.test.js'])).toEqual([
      { name: 'golden-output.e2e.test.js', path: 'test/e2e/golden-output.e2e.test.js' },
      { name: 'config-compat.e2e.test.js', path: 'test/e2e/config-compat.e2e.test.js' },
    ]);
    expect(at(['test/e2e/golden-output.e2e.test.js'])).toEqual([
      { name: 'golden-output.e2e.test.js', path: 'test/e2e/golden-output.e2e.test.js' },
      { name: 'config-compat.e2e.test.js', path: null },
    ]);
  });

  test('matches Vitest results at the current location', () => {
    const tests = ['src/engine/integration/golden-output.e2e.test.js', 'src/engine/integration/config-compat.e2e.test.js'];
    const result = parityFromVitestJson(
      report([
        { name: '/repo/src/engine/integration/golden-output.e2e.test.js', status: 'passed' },
        { name: '/repo/src/engine/integration/config-compat.e2e.test.js', status: 'passed' },
      ]),
      'unused',
      '7',
      true,
      tests,
    );
    expect(result).toEqual(tests.map((test) => ({ test, status: 'passed', astro: '7' })));
  });

  test('without a usable report both fail with the reason', () => {
    for (const text of [null, 'not json', '{}']) {
      expect(parityFromVitestJson(text, 'Vitest crashed', '7', true, OLD)).toEqual([
        {
          test: 'src/golden-output.e2e.test.js',
          status: 'failed',
          astro: '7',
          reason: 'Vitest crashed',
        },
        {
          test: 'src/config-compat.e2e.test.js',
          status: 'failed',
          astro: '7',
          reason: 'Vitest crashed',
        },
      ]);
    }
  });
});

/** Today's layout: `bin/`, `cli/` and `components/` beside `src/`. */
const OLD_LAYOUT = {
  'package.json': JSON.stringify({
    name: 'astro-aeo',
    files: ['src', 'components', 'bin', 'cli', 'schema', 'README.md', '!**/*.test.js'],
    exports: {
      '.': { types: './src/index.d.ts', default: './src/index.js' },
      './components': { types: './components/index.d.ts', default: './components/index.js' },
      './mdx': { types: './src/adapters.d.ts', default: './src/adapters/mdx.js' },
      './defuddle': { types: './src/adapters.d.ts', default: './src/adapters/defuddle.js' },
      './middleware': {
        types: './src/runtime/middleware.d.ts',
        default: './src/runtime/middleware.js',
      },
    },
    bin: { 'astro-aeo': './bin/astro-aeo.js' },
  }),
  'src/index.d.ts': 'export interface AstroAeoConfig {}\nexport interface PageDescriptor {}\nexport default function aeo(): void;\n',
  'src/adapters.d.ts': 'declare const renderer: unknown;\nexport type MarkdownRenderer = unknown;\nexport default renderer;\n',
  'components/index.d.ts': 'export interface AeoPageProps {}\nexport declare const AeoPage: unknown;\n',
  'src/runtime/middleware.d.ts': 'export declare const onRequest: unknown;\n',
  'bin/astro-aeo.js': BASE.read('bin/astro-aeo.js') ?? '',
  'cli/validate.js': 'export {};\n',
  'schema/astro-aeo.schema.json': BASE.read('schema/astro-aeo.schema.json') ?? '',
  'src/audit/rules.js': BASE.read('src/audit/rules.js') ?? '',
  'src/build/artifacts.js': BASE.read('src/build/artifacts.js') ?? '',
};

/**
 * The next layout with the same public surface: everything inside `src/`, the root
 * declarations split into files joined by `export *`, and the components'
 * declarations under a default-exporting file that `export *` must not leak.
 */
const NEW_LAYOUT = {
  'package.json': JSON.stringify({
    name: 'astro-aeo',
    files: ['src', 'schema', 'README.md', '!**/*.test.js'],
    exports: {
      '.': { types: './src/index.d.ts', default: './src/index.js' },
      './components': { types: './src/components.d.ts', default: './src/components/index.js' },
      './mdx': { types: './src/adapters.d.ts', default: './src/adapters/mdx.js' },
      './defuddle': { types: './src/adapters.d.ts', default: './src/adapters/defuddle.js' },
      './middleware': { types: './src/middleware.d.ts', default: './src/runtime/middleware.js' },
    },
    bin: { 'astro-aeo': './src/cli/astro-aeo.js' },
  }),
  'src/index.d.ts': 'export * from "./config/types.js";\nexport * from "./page/types";\nexport default function aeo(): void;\n',
  'src/config/types.d.ts': 'export interface AstroAeoConfig {}\n',
  'src/page/types/index.d.ts': 'export interface PageDescriptor {}\n',
  'src/adapters.d.ts': OLD_LAYOUT['src/adapters.d.ts'],
  'src/components.d.ts': 'export * from "./components/props.d.ts";\nexport declare const AeoPage: unknown;\n',
  'src/components/props.d.ts': 'export interface AeoPageProps {}\nexport default {};\n',
  'src/middleware.d.ts': OLD_LAYOUT['src/runtime/middleware.d.ts'],
  'src/cli/astro-aeo.js': OLD_LAYOUT['bin/astro-aeo.js'],
  'src/cli/validate.js': OLD_LAYOUT['cli/validate.js'],
  'schema/astro-aeo.schema.json': OLD_LAYOUT['schema/astro-aeo.schema.json'],
  'src/audit/rules.js': OLD_LAYOUT['src/audit/rules.js'],
  'src/features/build/artifacts.js': OLD_LAYOUT['src/build/artifacts.js'],
};

describe('layout moves', () => {
  /** @param {Record<string, string>} before @param {Record<string, string>} after */
  const compare = (before, after) => {
    const a = tree(before);
    const b = tree(after);
    return compareSurfaces(collectSurfaces(a.read, a.files), collectSurfaces(b.read, b.files), {});
  };
  /** @param {Record<string, string>} files @param {(pkg: any) => void} edit */
  const withPackage = (files, edit) => {
    const pkg = JSON.parse(files['package.json']);
    edit(pkg);
    return { ...files, 'package.json': JSON.stringify(pkg) };
  };

  test('both layouts describe the same declarations, commands, rules, schema and owners', () => {
    const before = tree(OLD_LAYOUT);
    const after = tree(NEW_LAYOUT);
    const a = collectSurfaces(before.read, before.files);
    const b = collectSurfaces(after.read, after.files);
    expect(a.declarations.list).toEqual(['.#AstroAeoConfig', '.#PageDescriptor', '.#default', './components#AeoPage', './components#AeoPageProps', './defuddle#MarkdownRenderer', './defuddle#default', './mdx#MarkdownRenderer', './mdx#default', './middleware#onRequest']);
    for (const name of ['declarations', 'cli', 'auditRules', 'schema', 'artifactOwners']) {
      expect(b[name].list, name).toEqual(a[name].list);
      expect(a[name].list.length, name).toBeGreaterThan(0);
    }
  });

  test('moving every file reports only the retargeted exports and bin, as changes', () => {
    const result = compare(OLD_LAYOUT, NEW_LAYOUT);
    expect(Object.values(result).flatMap((entry) => [...entry.removed, ...entry.added])).toEqual([]);
    expect(
      Object.fromEntries(
        Object.entries(result)
          .filter(([, entry]) => entry.unexpected.length)
          .map(([name, entry]) => [name, entry.unexpected]),
      ),
    ).toEqual({
      bin: ['changed astro-aeo: ./bin/astro-aeo.js -> ./src/cli/astro-aeo.js'],
      exports: ['changed ./components [default]: ./components/index.js -> ./src/components/index.js', 'changed ./components [types]: ./components/index.d.ts -> ./src/components.d.ts', 'changed ./middleware [types]: ./src/runtime/middleware.d.ts -> ./src/middleware.d.ts'],
    });
  });

  test('a removed export subpath is a removal of the subpath and of its declarations', () => {
    const result = compare(
      OLD_LAYOUT,
      withPackage(NEW_LAYOUT, (pkg) => {
        delete pkg.exports['./components'];
      }),
    );
    expect(result.exports.unexpected.filter((line) => line.startsWith('removed'))).toEqual(['removed ./components', 'removed ./components (order)', 'removed ./components [default]', 'removed ./components [types]']);
    expect(result.declarations.unexpected).toEqual(['removed ./components#AeoPage', 'removed ./components#AeoPageProps']);
  });

  test('a name removed from a re-exported file is reported under its subpath', () => {
    const result = compare(OLD_LAYOUT, { ...NEW_LAYOUT, 'src/config/types.d.ts': 'export {};\n' });
    expect(result.declarations.unexpected).toEqual(['removed .#AstroAeoConfig']);
  });

  test('a name moved between re-exported files of one subpath is not reported', () => {
    const moved = {
      ...NEW_LAYOUT,
      'src/components.d.ts': 'export * from "./components/props.d.ts";\nexport * from "./components/more.js";\nexport declare const AeoPage: unknown;\n',
      'src/components/props.d.ts': 'export default {};\n',
      'src/components/more.d.ts': 'export interface AeoPageProps {}\n',
    };
    const result = compare(NEW_LAYOUT, moved);
    expect(result.declarations).toEqual({ removed: [], added: [], changed: [], unexpected: [] });
  });

  test('re-exports of packages, missing files and cycles stay bounded and visible', () => {
    const files = {
      'src/index.d.ts': 'export * from "astro";\nexport * from "./gone.js";\nexport * from "./a.js";\nexport * as ns from "./a.js";\n',
      'src/a.d.ts': 'export * from "./b.js";\nexport interface A {}\n',
      'src/b.d.ts': 'export * from "./a.js";\nexport interface B {}\n',
    };
    const read = (/** @type {string} */ path) => files[/** @type {keyof typeof files} */ (path)] ?? null;
    expect(
      declarationSurface(read, {
        exports: { '.': { types: './src/index.d.ts' }, './x/*': { types: './src/*.d.ts' } },
      }).sort(),
    ).toEqual(['.#* from ./gone.js', '.#* from astro', '.#A', '.#B', '.#ns']);
  });

  test('walks only the folders a tree publishes, skipping missing ones', () => {
    const present = new Set(['src', 'schema', 'dist']);
    const isDirectory = (/** @type {string} */ dir) => present.has(dir);
    expect(publishedRoots({ files: ['src', 'bin', 'cli', './schema/', 'README.md', '!**/*.test.js', 'dist/**/*.js'] }, isDirectory)).toEqual(['dist', 'schema', 'src']);
    expect(publishedRoots({}, isDirectory)).toEqual(['schema', 'src']);
  });

  test('an unpublished folder contributes no artifact owner', () => {
    const files = withPackage(OLD_LAYOUT, (pkg) => {
      pkg.files = ['components', 'bin', 'cli', 'schema'];
    });
    const t = tree(files);
    expect(collectSurfaces(t.read, t.files).artifactOwners.list).toEqual([]);
  });

  test('reads a single-file surface from its first existing candidate', () => {
    const read = (/** @type {string} */ path) => ({ 'b.js': 'B', 'c.js': 'C' })[path] ?? null;
    expect(readFirst(read, ['a.js', 'b.js', 'c.js'])).toBe('B');
    expect(readFirst(read, ['a.js'])).toBeNull();
  });
});

describe('artifact owners', () => {
  const OWNERS = ['dotmd', 'llmsTxt', 'llmsFullTxt', 'robotsTxt', 'domainProfile', 'urlMap', 'sitemapAlias', 'edgeManifest'];
  /** The writer's table, laid out as `src/build/artifacts.js` declares it. */
  const TABLE = `/** @type {ArtifactOwner[]} */\nconst OWNER_ORDER = [\n${OWNERS.map((owner) => `  '${owner}',`).join('\n')}\n];\n`;
  /** A tree like 2.0.1: the table, live call sites in two shapes, and the dead llms generator. */
  const LIVE = {
    'package.json': JSON.stringify({ name: 'astro-aeo', files: ['src'] }),
    'src/build/artifacts.js': `${TABLE}for (const owner of OWNER_ORDER) {}\n`,
    'src/build/corpus.js': "return ({ index: 'llmsTxt', full: 'llmsFullTxt', small: 'llmsSmallTxt' })[kind];\n",
    'src/generators/robots-txt.js': "writer.write({ owner: 'robotsTxt' });\n",
    'src/generators/llms-txt.js': "return { owner: 'llmsTxt' };\nreturn { owner: 'llmsFullTxt' };\n",
  };
  /** @param {Record<string, string>} files */
  const owners = (files) => {
    const t = tree(files);
    return collectSurfaces(t.read, t.files).artifactOwners.list;
  };

  test('reads the owner table, not owner call sites', () => {
    expect(artifactOwnerNames(TABLE)).toEqual(OWNERS);
    expect(artifactOwnerNames("writer.write({ owner: 'robotsTxt' });")).toEqual([]);
    expect(owners(LIVE)).toEqual([...OWNERS].sort());
  });

  test('deleting a dead module that names owners removes no owner', () => {
    const { 'src/generators/llms-txt.js': _dead, ...withoutDead } = LIVE;
    expect(owners(withoutDead)).toEqual(owners(LIVE));
  });

  test('moving the owner table to another file removes no owner', () => {
    const { 'src/build/artifacts.js': table, ...rest } = LIVE;
    expect(owners({ ...rest, 'src/features/output/artifacts.js': table })).toEqual(owners(LIVE));
  });

  test('an owner dropped from the table is an unexpected removal', () => {
    const fewer = {
      ...LIVE,
      'src/build/artifacts.js': LIVE['src/build/artifacts.js'].replace("  'llmsFullTxt',\n", ''),
    };
    const a = tree(LIVE);
    const b = tree(fewer);
    expect(compareSurfaces(collectSurfaces(a.read, a.files), collectSurfaces(b.read, b.files), {}).artifactOwners.unexpected).toEqual(['removed llmsFullTxt']);
  });
});

describe('--print-changes', () => {
  test('prints removals and changes as the allowlist source, which then accepts them', () => {
    const base = {
      exports: exportSurface({ './a': './a.js', './b': './b.js' }),
      schema: { list: ["it's", 'kept'], values: {} },
    };
    const current = {
      exports: exportSurface({ './a': './src/a.js' }),
      schema: { list: ['kept'], values: {} },
    };
    const text = formatExpected(compareSurfaces(base, current, {}), '2.0.1');
    expect(text).toBe(
      [
        '// Removals and changes from 2.0.1.',
        'export const EXPECTED_REMOVALS = {',
        '  exports: [',
        "    './b',",
        "    './b (order)',",
        "    './b [default]',",
        '  ],',
        '  schema: [',
        "    'it\\'s',",
        '  ],',
        '};',
        '',
        'export const EXPECTED_CHANGES = {',
        '  exports: [',
        "    './a [default]: ./a.js -> ./src/a.js',",
        '  ],',
        '};',
        '',
      ].join('\n'),
    );
    const parsed = new Function(`const out = {};\n${text.replaceAll('export const ', 'out.')}\nreturn out;`)();
    const accepted = compareSurfaces(base, current, {
      removals: parsed.EXPECTED_REMOVALS,
      changes: parsed.EXPECTED_CHANGES,
    });
    expect(Object.values(accepted).flatMap((entry) => entry.unexpected)).toEqual([]);
  });

  test('prints empty lists when nothing was removed or changed', () => {
    const surfaces = { exports: exportSurface({ './a': './a.js' }) };
    expect(formatExpected(compareSurfaces(surfaces, surfaces, {}), '2.0.1')).toBe('// Removals and changes from 2.0.1.\nexport const EXPECTED_REMOVALS = {};\n\nexport const EXPECTED_CHANGES = {};\n');
  });
});

describe('package folder in a release tree', () => {
  /** @param {Record<string, string>} tree Repository-relative path to contents. */
  const reader = (tree) => (/** @type {string} */ path) => tree[path] ?? null;
  const manifest = JSON.stringify({ name: 'astro-aeo', version: '2.0.1' });
  // Releases up to 2.0.1: the package is the repository.
  const rootLayout = {
    'package.json': manifest,
    'src/index.js': 'root layout',
    'docs/rules.md': '',
  };
  // Later releases: a private workspace root, the package in astro-aeo/.
  const workspaceLayout = {
    'package.json': JSON.stringify({ name: 'astro-aeo-workspace', private: true }),
    'astro-aeo/package.json': manifest,
    'astro-aeo/src/index.js': 'workspace layout',
    'examples/blog/package.json': JSON.stringify({ name: 'astro-aeo-example-blog' }),
    'docs/rules.md': '',
  };

  // At the root, the package's view is the whole tree; publishedRoots narrows it later.
  test.each([
    ['the root layout', rootLayout, '', ['docs/rules.md', 'package.json', 'src/index.js']],
    ['the workspace layout', workspaceLayout, 'astro-aeo/', ['package.json', 'src/index.js']],
  ])('finds the package in %s', (_label, tree, prefix, expected) => {
    const files = Object.keys(tree);
    expect(packagePrefixIn(files, reader(tree), 'astro-aeo', 'astro-aeo')).toBe(prefix);
    const view = packageView(files, reader(tree), prefix);
    expect(view.files.sort()).toEqual(expected);
    expect(JSON.parse(view.read('package.json') ?? '{}').name).toBe('astro-aeo');
    expect(view.read('src/index.js')).toBe(tree[`${prefix}src/index.js`]);
  });

  test('a root manifest of another name is not the package', () => {
    const tree = { 'package.json': JSON.stringify({ name: 'astro-aeo-workspace' }) };
    expect(() => packagePrefixIn(Object.keys(tree), reader(tree), 'astro-aeo', 'astro-aeo')).toThrow('no package.json for astro-aeo at astro-aeo/ or the root');
  });
});
