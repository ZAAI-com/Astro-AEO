import { describe, expect, test } from 'vitest';
import {
  EXPECTED_CHANGES,
  EXPECTED_REMOVALS,
  MEMBER_LEVEL_NOTES,
  auditRuleIds,
  cliCommands,
  collectSurfaces,
  compareSurfaces,
  declarationNames,
  exportSurface,
  parityFromVitestJson,
  renderMarkdown,
  schemaPaths,
} from './compatibility-report.mjs';

/** The allowlists 2.0.0 shipped with, kept to prove the comparison on a real major release. */
const REMOVALS_2_0_0 = {
  declarations: [
    'src/index.d.ts#DotmdOptions', 'src/index.d.ts#LlmsTxtOptions', 'src/index.d.ts#LlmsFullTxtOptions',
    'src/index.d.ts#UrlMapOptions', 'src/index.d.ts#RobotsTxtOptions', 'src/index.d.ts#SitemapOptions',
    'src/index.d.ts#SitemapAliasOptions', 'src/index.d.ts#DomainProfileOptions', 'src/index.d.ts#LegacyAeoConfig',
    'src/index.d.ts#ResolvedAeoConfig', 'src/page.d.ts#CatalogPage',
  ],
  schema: [
    'include', 'exclude', 'respectNoindex', 'stripTitleSuffix',
    'dotmd', 'dotmd.*', 'llmsTxt', 'llmsTxt.*', 'llmsFullTxt', 'llmsFullTxt.*', 'urlMap', 'urlMap.*',
    'sitemap', 'sitemap.*', 'sitemapAlias', 'sitemapAlias.*', 'robotsTxt', 'robotsTxt.*',
    'domainProfile', 'domainProfile.*',
  ],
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
    exports: { '.': './src/index.js', './page': { types: './src/page.d.ts', default: './src/page.js' } },
    bin: { 'astro-aeo': './bin/astro-aeo.js' },
    dependencies: { turndown: '1' },
    peerDependencies: { astro: '>=5.0.0' },
    engines: { node: '>=20.19.5' },
  }),
  'src/index.d.ts': 'export interface Kept {}\nexport interface Dropped {}\nexport default function aeo(): void;\n',
  'src/page.d.ts': 'export type CatalogPage = PageDescriptor;\nexport { a as b, type C } from "./x";\n',
  'schema/astro-aeo.schema.json': JSON.stringify({ properties: { pages: { properties: { exclude: {} } }, dotmd: { properties: { enabled: {} } } } }),
  'bin/astro-aeo.js': 'const HELP = `x\n\nUsage:\n  astro-aeo validate [distDir]  V\n  astro-aeo report traffic|changes [input]\n  astro-aeo indexnow prepare [d]  P\n  astro-aeo --help  H\n\nOptions`;',
  'src/audit/rules.js': "...rules('metadata', 'error', ['build'], [\n  'aeo-head-invalid', 'aeo-head-multiple',\n]),",
  'src/build/write.js': "writer.write({ owner: 'llmsTxt' });",
});

describe('surface collection', () => {
  test('reads every published surface from a tree', () => {
    const surfaces = collectSurfaces(BASE.read, BASE.files);
    expect(surfaces.exports.list).toEqual([
      '.', '. (order)', '. [default]', './page', './page (order)', './page [default]', './page [types]',
    ]);
    expect(surfaces.exports.values).toEqual({
      '. (order)': '[default]',
      '. [default]': './src/index.js',
      './page (order)': '[types] > [default]',
      './page [default]': './src/page.js',
      './page [types]': './src/page.d.ts',
    });
    expect(surfaces.bin.values).toEqual({ 'astro-aeo': './bin/astro-aeo.js' });
    expect(surfaces.engines.values).toEqual({ node: '>=20.19.5' });
    expect(surfaces.declarations.list).toEqual([
      'src/index.d.ts#Dropped', 'src/index.d.ts#Kept', 'src/index.d.ts#default',
      'src/page.d.ts#C', 'src/page.d.ts#CatalogPage', 'src/page.d.ts#b',
    ]);
    expect(surfaces.schema.list).toEqual(['dotmd', 'dotmd.enabled', 'pages', 'pages.exclude']);
    expect(surfaces.cli.list).toEqual(['indexnow prepare', 'report changes', 'report traffic', 'validate']);
    expect(surfaces.auditRules.list).toEqual(['aeo-head-invalid', 'aeo-head-multiple']);
    expect(surfaces.artifactOwners.list).toEqual(['llmsTxt']);
  });

  test('parses the declaration, schema, CLI and rule shapes it relies on', () => {
    expect(declarationNames('export declare const x: 1;\nexport * from "./y";')).toEqual(['x', '* from ./y']);
    expect(schemaPaths({ properties: { a: { properties: { b: {} } } } })).toEqual(['a', 'a.b']);
    expect(cliCommands('Usage:\n  astro-aeo report traffic|changes|inspect|graph|rag [input]\n\n')).toEqual([
      'report traffic', 'report changes', 'report inspect', 'report graph', 'report rag',
    ]);
    expect(cliCommands('Usage:\n  astro-aeo a|b c|d e [x]\n\n')).toEqual(['a c e', 'a d e', 'b c e', 'b d e']);
    expect(auditRuleIds("rules('a', 'warning', [], ['x'])")).toEqual(['x']);
  });

  test('flattens nested export conditions and root shorthands', () => {
    expect(exportSurface({ './x': { node: { import: './x.mjs', require: './x.cjs' }, default: './x.js' } }).values).toEqual({
      './x [node.import]': './x.mjs', './x [node.require]': './x.cjs', './x [default]': './x.js',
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
        '.': './src/index.js',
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
    'schema/astro-aeo.schema.json': JSON.stringify({ properties: { pages: { properties: { exclude: {} } } } }),
  });
  const diff = (/** @type {any} */ expected) => compareSurfaces(
    collectSurfaces(BASE.read, BASE.files),
    collectSurfaces(current.read, current.files),
    expected,
  );

  test('lists removals, additions and changes', () => {
    const result = diff({});
    expect(result.declarations.removed).toEqual(['src/index.d.ts#Dropped', 'src/page.d.ts#CatalogPage']);
    expect(result.exports.added).toEqual(['./new', './new (order)', './new [default]']);
    expect(result.peerDependencies.changed).toEqual(['astro: >=5.0.0 -> >=6.0.0']);
    expect(result.schema.removed).toEqual(['dotmd', 'dotmd.enabled']);
  });

  test('fails every removal or change that is not expected', () => {
    const result = diff({});
    expect(result.declarations.unexpected).toEqual(['removed src/index.d.ts#Dropped', 'removed src/page.d.ts#CatalogPage']);
    expect(result.engines.unexpected).toEqual(['changed node: >=20.19.5 -> >=22.22.1']);
    expect(result.exports.unexpected).toEqual([]);
  });

  test('accepts exact and prefix allowlist entries', () => {
    const result = diff({
      removals: { declarations: ['src/index.d.ts#Dropped', 'src/page.d.ts#CatalogPage'], schema: ['dotmd', 'dotmd.*'] },
      changes: { peerDependencies: ['astro: >=5.0.0 -> >=6.0.0'], engines: ['node: >=20.19.5 -> >=22.22.1'] },
    });
    expect(Object.values(result).flatMap((entry) => entry.unexpected)).toEqual([]);
  });

  test('the 2.0.0 allowlists accept its removals and floor changes, and nothing else', () => {
    const result = diff({ removals: REMOVALS_2_0_0, changes: CHANGES_2_0_0 });
    expect(result.declarations.unexpected).toEqual(['removed src/index.d.ts#Dropped']);
    expect(result.schema.unexpected).toEqual([]);
    expect(result.peerDependencies.unexpected).toEqual([]);
    expect(result.engines.unexpected).toEqual([]);
  });

  test('the 2.0.x defaults expect no removal, change or member-level note', () => {
    expect(EXPECTED_REMOVALS).toEqual({});
    expect(EXPECTED_CHANGES).toEqual({});
    expect(MEMBER_LEVEL_NOTES).toEqual([]);
    const result = compareSurfaces(
      collectSurfaces(BASE.read, BASE.files),
      collectSurfaces(current.read, current.files),
    );
    expect(result.declarations.unexpected).toEqual(['removed src/index.d.ts#Dropped', 'removed src/page.d.ts#CatalogPage']);
    expect(result.schema.unexpected).toEqual(['removed dotmd', 'removed dotmd.enabled']);
    expect(result.peerDependencies.unexpected).toEqual(['changed astro: >=5.0.0 -> >=6.0.0']);
    expect(result.engines.unexpected).toEqual(['changed node: >=20.19.5 -> >=22.22.1']);
  });

  /** @param {(pkg: any) => void} edit @param {Record<string, string>} [files] */
  const edited = (edit, files = {}) => {
    const pkg = JSON.parse(/** @type {string} */ (BASE.read('package.json')));
    edit(pkg);
    const next = tree({ ...Object.fromEntries(BASE.files.map((file) => [file, BASE.read(file)])), ...files, 'package.json': JSON.stringify(pkg) });
    return compareSurfaces(collectSurfaces(BASE.read, BASE.files), collectSurfaces(next.read, next.files), {});
  };

  test('a dropped export condition is an unexpected removal', () => {
    const result = edited((pkg) => { pkg.exports['./page'] = { default: './src/page.js' }; });
    expect(result.exports.unexpected).toEqual(['removed ./page [types]']);
  });

  test('a retargeted export condition is an unexpected change', () => {
    const result = edited((pkg) => { pkg.exports['./page'].default = './src/page-v2.js'; });
    expect(result.exports.unexpected).toEqual(['changed ./page [default]: ./src/page.js -> ./src/page-v2.js']);
  });

  test('reordering export conditions is an unexpected change', () => {
    const result = edited((pkg) => { pkg.exports['./page'] = { default: './src/page.js', types: './src/page.d.ts' }; });
    expect(result.exports.unexpected).toEqual(['changed ./page (order): [types] > [default] -> [default] > [types]']);
  });

  test('retargeting a fallback array member is an unexpected change', () => {
    const before = { './x': [{ node: './n.js' }, './d.js'] };
    const after = { './x': [{ node: './other.js' }, './d.js'] };
    const result = compareSurfaces({ exports: exportSurface(before) }, { exports: exportSurface(after) }, {});
    expect(result.exports.unexpected).toEqual([
      'changed ./x [default]: [{"node":"./n.js"},"./d.js"] -> [{"node":"./other.js"},"./d.js"]',
    ]);
  });

  test('a new export condition is only an addition', () => {
    const result = edited((pkg) => { pkg.exports['./page'] = { types: './src/page.d.ts', import: './src/page.js', default: './src/page.js' }; });
    expect(result.exports.added).toEqual(['./page [import]']);
    expect(result.exports.unexpected).toEqual([]);
  });

  test('a retargeted bin is an unexpected change', () => {
    const result = edited((pkg) => { pkg.bin['astro-aeo'] = './bin/other.js'; });
    expect(result.bin.unexpected).toEqual(['changed astro-aeo: ./bin/astro-aeo.js -> ./bin/other.js']);
  });

  test('a dropped report mode is an unexpected removal', () => {
    const result = edited(() => {}, {
      'bin/astro-aeo.js': (/** @type {string} */ (BASE.read('bin/astro-aeo.js'))).replace('traffic|changes', 'traffic'),
    });
    expect(result.cli.unexpected).toEqual(['removed report changes']);
  });

  test('renders not-run sections as not run', () => {
    const markdown = renderMarkdown({
      version: '2.0.1', base: '2.0.0', head: 'abc1234',
      surfaces: { exports: { before: 2, after: 3, removed: [], added: ['./new'], changed: [], unexpected: [] } },
      parity: null, gates: null, sizes: null, toolchain: { node: '24' },
    });
    expect(markdown).toContain('| exports | 2 | 3 | 0 | 1 | 0 | 0 |');
    expect(markdown).toContain('None are expected in this release.');
    expect(markdown).toContain('Not run. Pass `--run-parity`');
    expect(markdown).toContain('Not run. `release:check`');
    expect(markdown).toContain('Not measured.');
  });

  test('renders member-level notes and a parity failure reason', () => {
    const markdown = renderMarkdown({
      version: '3.0.0', base: '2.0.1', head: 'abc1234', surfaces: {},
      memberLevelNotes: ['`AeoHeadProps.author` (use `authors`)'],
      parity: [{ test: 'a.test.js', status: 'failed', astro: '7', reason: 'no report' }],
      gates: null, sizes: null, toolchain: {},
    });
    expect(markdown).toContain('This release makes these on purpose:\n\n- `AeoHeadProps.author` (use `authors`)');
    expect(markdown).toContain('| `a.test.js` | failed (no report) | 7 |');
  });

  test('escapes a pipe in a parity reason so the table keeps its columns', () => {
    const markdown = renderMarkdown({
      version: '2.0.1', base: '2.0.0', head: 'abc1234', surfaces: {},
      parity: [{ test: 'a.test.js', status: 'failed', astro: '7', reason: 'a | b' }],
      gates: null, sizes: null, toolchain: {},
    });
    expect(markdown).toContain('| `a.test.js` | failed (a \\| b) | 7 |');
  });
});

describe('byte parity', () => {
  const report = (/** @type {any[]} */ testResults) => JSON.stringify({ testResults });

  test('records each parity test from its own Vitest result', () => {
    const result = parityFromVitestJson(report([
      { name: '/repo/src/golden-output.e2e.test.js', status: 'passed' },
      { name: '/repo/src/config-compat.e2e.test.js', status: 'failed' },
    ]), 'unused', '7.4.13');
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
    expect(parityFromVitestJson(passed, 'unused', '7', false)).toEqual([
      { test: 'src/golden-output.e2e.test.js', status: 'failed', astro: '7', reason: 'Vitest exited non-zero' },
      { test: 'src/config-compat.e2e.test.js', status: 'failed', astro: '7', reason: 'Vitest exited non-zero' },
    ]);
  });

  test('a file whose byte comparison was skipped is partial, not passed', () => {
    const result = parityFromVitestJson(report([
      { name: '/repo/src/golden-output.e2e.test.js', status: 'passed',
        assertionResults: [{ status: 'passed' }, { status: 'skipped' }] },
      { name: '/repo/src/config-compat.e2e.test.js', status: 'passed', assertionResults: [{ status: 'passed' }] },
    ]), 'unused', '6');
    expect(result).toEqual([
      { test: 'src/golden-output.e2e.test.js', status: 'partial', astro: '6', reason: '1 of 2 tests did not run' },
      { test: 'src/config-compat.e2e.test.js', status: 'passed', astro: '6' },
    ]);
  });

  test('a test missing from the report did not run', () => {
    const result = parityFromVitestJson(report([{ name: '/repo/src/golden-output.e2e.test.js', status: 'passed' }]), 'unused', '7');
    expect(result.map((entry) => entry.status)).toEqual(['passed', 'not run']);
  });

  test('without a usable report both fail with the reason', () => {
    for (const text of [null, 'not json', '{}']) {
      expect(parityFromVitestJson(text, 'Vitest crashed', '7')).toEqual([
        { test: 'src/golden-output.e2e.test.js', status: 'failed', astro: '7', reason: 'Vitest crashed' },
        { test: 'src/config-compat.e2e.test.js', status: 'failed', astro: '7', reason: 'Vitest crashed' },
      ]);
    }
  });
});
