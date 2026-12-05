// @ts-check
// Architecture guard. Parts of `src/` are bundled into consumers' SSR and edge output,
// where a `node:` import does not fail here but at the consumer's build. This test reads
// every production file with a real parser, classifies it into the edge-safe or the Node
// zone (`architecture.config.js`), and runs the rules in `architecture.rules.js` on the
// resulting graph. The second half runs every rule on small synthetic graphs, so a rule
// that silently stopped matching would fail there.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { join, posix } from 'node:path';
import ts from 'typescript-floor';
import { describe, expect, test } from 'vitest';
import { sourceSpecifiers } from '../../ops/scripts/lib/import-closure.mjs';
import { PACKAGE_ROOT } from '../setup/paths.js';
import * as config from './architecture.config.js';
import * as rules from './architecture.rules.js';

/** @typedef {import('./architecture.rules.js').Ref} Ref */
/** @typedef {import('./architecture.rules.js').FileFacts} FileFacts */
/** @typedef {import('./architecture.rules.js').Graph} Graph */

/** @type {{ zones: Readonly<Record<string, rules.Zone>>, renamed: Readonly<Record<string, string>> }} */
const LEGACY = /** @type {{ LEGACY?: typeof LEGACY }} */ (config).LEGACY ?? { zones: {}, renamed: {} };
/**
 * Final mode: the configuration has no `LEGACY` export, so the layout-wide rules apply.
 * Empty tables are not enough, because files can still wait at the `src/` root or in a
 * stray folder after every old folder is gone.
 *
 * @param {object} module
 */
const isFinalMode = (module) => !('LEGACY' in module);
const FINAL = isFinalMode(config);

const BUILTINS = new Set(builtinModules);
const TEST_FILE = /\.test\.[cm]?[jt]s$/;
const DECLARATION = /\.d\.[cm]?ts$/;
const KINDS = /** @type {const} */ (['static', 'dynamic', 'typeOnly', 'url']);

// ---------------------------------------------------------------------------------------
// Collector

/**
 * Frontmatter of an `.astro` file, as `import-closure.mjs` reads it.
 *
 * @param {string} text
 */
function astroFrontmatter(text) {
  const match = /^\s*---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  return match ? match[1] : '';
}

/**
 * Specifiers (through the shared parser) plus what R12 and R14 need: computed URLs,
 * computed `import()` and code evaluation.
 *
 * @param {string} fileName
 * @param {string} text
 * @returns {{ specifiers: import('../../ops/scripts/lib/import-closure.mjs').FileSpecifiers, facts: FileFacts }}
 */
function scanText(fileName, text) {
  const specifiers = sourceSpecifiers(fileName, text);
  const astro = fileName.endsWith('.astro');
  const source = ts.createSourceFile(astro ? `${fileName}.ts` : fileName, astro ? astroFrontmatter(text) : text, ts.ScriptTarget.Latest, true, astro || /\.[cm]?ts$/.test(fileName) ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  /** @type {string[]} */
  const computedImports = [];
  /** @type {string[]} */
  const evaluators = [];
  /** @param {ts.Node} node */
  const short = (node) => node.getText(source).replace(/\s+/g, ' ').slice(0, 80);
  /** @param {ts.Node} node */
  function visit(node) {
    if (ts.isCallExpression(node)) {
      const [first] = node.arguments;
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        if (!first || !(ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) computedImports.push(short(node));
      } else if (ts.isIdentifier(node.expression) && (node.expression.text === 'eval' || node.expression.text === 'Function')) {
        evaluators.push(short(node));
      }
    } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Function') {
      evaluators.push(short(node));
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return {
    specifiers,
    facts: { computedImports, evaluators, urlPatterns: specifiers.urlPattern, urlComputed: specifiers.urlComputed },
  };
}

/**
 * Files in the work tree that Git tracks or would track (untracked, not ignored), so a
 * new file is checked before it is staged. Never read from the working directory.
 */
function listFiles() {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: PACKAGE_ROOT, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file !== '' && existsSync(join(PACKAGE_ROOT, file)));
}

/**
 * Folders scanned for production code: `src/`, plus each top-level folder a `LEGACY` zone
 * names (none in the final layout).
 */
function scanRoots() {
  const outside = Object.keys(LEGACY.zones)
    .filter((key) => !key.startsWith('src/'))
    .map((key) => `${key.split('/')[0]}/`);
  return [...new Set(['src/', ...outside])];
}

/**
 * @param {string} from
 * @param {string} specifier
 * @param {(typeof KINDS)[number]} kind
 * @param {ReadonlySet<string>} tracked
 * @returns {string | null | undefined}
 */
function resolveRef(from, specifier, kind, tracked) {
  const relative = kind === 'url' ? !/^[a-z][a-z\d+.-]*:/i.test(specifier) && !specifier.startsWith('/') : specifier.startsWith('./') || specifier.startsWith('../');
  if (!relative) return undefined;
  let target = posix.normalize(posix.join(posix.dirname(from), specifier.replace(/[?#].*$/, '')));
  // A declaration resolves `./x.js` to `./x.d.ts` when that exists, like TypeScript.
  if (DECLARATION.test(from)) {
    const typed = target.replace(/\.([cm]?)js$/, '.d.$1ts');
    if (tracked.has(typed)) target = typed;
  }
  return tracked.has(target) ? target : null;
}

function collect() {
  const all = listFiles();
  const tracked = new Set(all);
  const roots = scanRoots();
  const files = all.filter((file) => roots.some((root) => file.startsWith(root)) && !TEST_FILE.test(file)).sort();
  /** @type {Ref[]} */
  const refs = [];
  /** @type {Record<string, FileFacts>} */
  const facts = {};
  /** @type {Map<string, string>} */
  const texts = new Map();
  for (const file of files) {
    const declaration = DECLARATION.test(file);
    if (!declaration && !rules.isSource(file)) continue;
    const text = readFileSync(join(PACKAGE_ROOT, file), 'utf8');
    texts.set(file, text);
    const scanned = scanText(file, text);
    facts[file] = scanned.facts;
    for (const kind of KINDS) {
      for (const specifier of scanned.specifiers[kind]) {
        // Everything a declaration names is a type reference.
        refs.push({ from: file, specifier, kind: declaration ? 'typeOnly' : kind, to: resolveRef(file, specifier, kind, tracked) });
      }
    }
  }
  /** @type {Graph} */
  const graph = { files, refs, facts };
  return { tracked, graph, texts };
}

const { tracked, graph, texts } = collect();
const layout = rules.createLayout({
  areas: config.AREAS,
  nodeFeatures: config.NODE_FEATURES,
  nodeSegments: config.NODE_SEGMENTS,
  nodeEntries: config.NODE_ENTRIES,
  entryOwners: config.ENTRY_OWNERS,
  legacyZones: LEGACY.zones,
});
/** @param {string} path A pinned feature-layout path; its old path until it moves. */
const pin = (path) => rules.currentPath(path, tracked, LEGACY.renamed);
const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));
const binEntry = Object.values(typeof pkg.bin === 'string' ? { bin: pkg.bin } : pkg.bin)[0].replace(/^\.\//, '');
const UNITS = [...new Set([...config.FEATURES, ...Object.values(config.ENTRY_OWNERS)])];

/** Every feature-layout path the configuration pins. */
const PINNED = new Set([
  ...Object.keys(config.BARE_ALLOW_PER_FILE),
  ...config.EDGE_PROVIDERS,
  config.EDGE_HANDLER,
  config.DEV_LOOPBACK,
  config.REWRITE_DIAGNOSTICS,
  ...config.REWRITE_DIAGNOSTICS_IMPORTERS,
  config.MIDDLEWARE,
  config.MIDDLEWARE_REACHES,
  config.GENERATED.emitter,
  ...Object.keys(config.GENERATED.targets),
  ...config.SCHEMA_EDGES.flat(),
]);

/**
 * How many tracked files a computed `new URL()` pattern can read.
 *
 * @param {string} from
 * @param {string} pattern
 */
function patternMatches(from, pattern) {
  const cut = pattern.lastIndexOf('/', pattern.indexOf('*')) + 1;
  const directory = posix.normalize(posix.join(posix.dirname(from), pattern.slice(0, cut) || './')).replace(/\/$/, '');
  const prefix = directory === '.' ? '' : `${directory}/`;
  const name = new RegExp(
    `^${pattern
      .slice(cut)
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace('*', '.*')}$`,
  );
  return [...tracked].filter((file) => file.startsWith(prefix) && name.test(file.slice(prefix.length))).length;
}

// ---------------------------------------------------------------------------------------
// The real tree

describe('architecture guard: collector', () => {
  test('the parser splits a synthetic module by kind and skips every decoy', () => {
    const META = 'import.meta' + '.url';
    const sample = [
      "import a from './static.js';",
      "export { b } from '../reexport.js';",
      "import './side-effect.js';",
      "import { readFile } from 'node:fs';",
      "const lazy = await import('./dynamic.js');",
      'const computed = await import(name);',
      `const file = new URL('../data.json', ${META});`,
      `const many = new URL('../schema/' + name + '.json', ${META});`,
      `const unknown = new URL(name, ${META});`,
      "/** @type {import('./jsdoc.js').T} */",
      'let typed;',
      "// import c from './line-comment.js';",
      "/* import('./block-comment.js') */",
      "const text = `import d from './template.js'`;",
      'const code = \'import e from "./string.js"\';',
      "const run = new Function('return 1');",
      "eval('1');",
    ].join('\n');
    const { specifiers, facts } = scanText('src/page/sample.js', sample);
    expect(specifiers).toEqual({
      static: ['./static.js', '../reexport.js', './side-effect.js', 'node:fs'],
      dynamic: ['./dynamic.js'],
      typeOnly: ['./jsdoc.js'],
      url: ['../data.json'],
      urlPattern: ['../schema/*.json'],
      urlComputed: ['name'],
    });
    expect(facts.computedImports).toEqual(['import(name)']);
    expect(facts.evaluators).toEqual(["new Function('return 1')", "eval('1')"]);
  });

  test('an .astro file is read up to the end of its frontmatter', () => {
    const sample = ['---', "import x from '../x.js';", "import type { T } from 'node:http';", '---', "<script>import('./client.js')</script>"].join('\n');
    const { specifiers } = scanText('src/page/A.astro', sample);
    expect(specifiers.static).toEqual(['../x.js']);
    expect(specifiers.typeOnly).toEqual(['node:http']);
    expect(specifiers.dynamic).toEqual([]);
  });

  test('the scan covers a real tree, so an empty pass means a broken collector', () => {
    const runtimeEdges = graph.refs.filter((ref) => ref.kind !== 'typeOnly' && typeof ref.to === 'string');
    const edgeSafe = graph.files.filter((file) => rules.isSource(file) && layout.zoneOf(file) === 'edge');
    const middleware = rules.runtimeClosure(graph, pin(config.MIDDLEWARE));
    expect(graph.files.length).toBeGreaterThanOrEqual(config.FLOORS.files);
    expect(runtimeEdges.length).toBeGreaterThanOrEqual(config.FLOORS.runtimeEdges);
    expect(edgeSafe.length).toBeGreaterThanOrEqual(config.FLOORS.edgeSafe);
    expect(middleware.length).toBeGreaterThan(config.FLOORS.middlewareClosure);
    expect(middleware).toContain(pin(config.MIDDLEWARE_REACHES));
  });

  test('every relative specifier in production code names a tracked file', () => {
    expect(rules.format(rules.unresolvedRuntimeRefs(graph))).toEqual([]);
  });

  test('the parser and a plain regex agree on which files reference node:', () => {
    const regex = /(?:from|import)\s*\(?\s*['"]node:/;
    const byRegex = [...texts]
      .filter(([, text]) => regex.test(text))
      .map(([file]) => file)
      .sort();
    const byParser = [...new Set(graph.refs.filter((ref) => ref.specifier.startsWith('node:')).map((ref) => ref.from))].sort();
    expect(byRegex.length).toBeGreaterThan(20);
    expect(byParser).toEqual(byRegex);
  });

  test('every code target of package.json lies inside the scan', () => {
    const targets = [...rules.exportTargets(pkg.exports).map(({ target }) => target), binEntry];
    const code = targets.filter((target) => rules.isSource(target) || DECLARATION.test(target));
    expect(code.length).toBeGreaterThan(20);
    expect(code.filter((target) => !graph.files.includes(target))).toEqual([]);
  });
});

describe('architecture guard: configuration', () => {
  test('the legacy table names only live paths (each move commit deletes what it empties)', () => {
    expect(rules.format(rules.legacyTableIsLive(LEGACY, tracked, PINNED))).toEqual([]);
  });

  test('every pinned path names a tracked file, through its old path until it moves', () => {
    expect([...PINNED].filter((path) => !tracked.has(pin(path))).sort()).toEqual([]);
  });

  test('AREAS lists every feature once, in one place, under no reserved name', () => {
    const reserved = [config.ENTRIES.split('/')[1], ...config.LEGACY_FOLDERS];
    expect(config.FEATURES.length).toBe(23);
    expect(rules.format(rules.areaProblems(config.AREAS, reserved))).toEqual([]);
  });

  test('ALLOW is listed in a topological order', () => {
    const keys = Object.keys(config.ALLOW);
    const late = keys.flatMap((unit, index) => config.ALLOW[unit].filter((dependency) => keys.indexOf(dependency) > index).map((dependency) => `${unit} -> ${dependency}`));
    expect(late).toEqual([]);
  });

  test('AREA_ALLOW is listed in a topological order', () => {
    const keys = Object.keys(config.AREA_ALLOW);
    const late = keys.flatMap((area) => config.AREA_ALLOW[area].filter((dependency) => keys.indexOf(dependency) > keys.indexOf(area)).map((dependency) => `${area} -> ${dependency}`));
    expect(late).toEqual([]);
    expect([...keys].sort()).toEqual(Object.keys(config.AREAS).sort());
  });

  test('final mode is on: a LEGACY export, even with empty tables, would skip the final rules', () => {
    expect(isFinalMode({ LEGACY: { zones: {}, renamed: {} }, FEATURES: [] })).toBe(false);
    expect(isFinalMode({ FEATURES: [] })).toBe(true);
    expect(FINAL).toBe(true);
  });

  test.skipIf(!FINAL)('final: every feature folder AREAS derives holds a tracked file', () => {
    const empty = [...rules.featureFolders(config.AREAS).values()].filter((folder) => ![...tracked].some((file) => file.startsWith(`src/${folder}/`)));
    expect(empty).toEqual([]);
  });

  test.skipIf(!FINAL)('final: every entry owner names a tracked file', () => {
    expect(Object.keys(config.ENTRY_OWNERS).filter((path) => !tracked.has(path))).toEqual([]);
  });
});

describe('architecture guard: zones', () => {
  test('R1: no edge-safe file references node: or a Node builtin', () => {
    expect(rules.format(rules.r1NoNodeInEdge(graph, layout, BUILTINS))).toEqual([]);
  });

  test('R2: an edge-safe file reaches only edge-safe files', () => {
    expect(rules.format(rules.r2EdgeImportsEdge(graph, layout))).toEqual([]);
  });

  test('R3: bare imports in the edge-safe zone come from the allowlist; yaml once, dynamically', () => {
    const perFile = Object.fromEntries(Object.entries(config.BARE_ALLOW_PER_FILE).map(([path, names]) => [pin(path), names]));
    expect(rules.format(rules.r3BareImports(graph, layout, { allow: config.BARE_ALLOW, perFile, builtins: BUILTINS }))).toEqual([]);
  });

  test('R14: the edge-safe zone neither evaluates code nor imports a computed specifier', () => {
    expect(rules.format(rules.r14NoEvaluation(graph, layout))).toEqual([]);
  });
});

describe('architecture guard: bundles', () => {
  test('R4: each edge provider stays small, shares the handler, and reaches no Node or development code', () => {
    const options = {
      providers: config.EDGE_PROVIDERS.map(pin),
      handler: pin(config.EDGE_HANDLER),
      maxFiles: config.EDGE_CLOSURE_LIMIT,
      banned: config.EDGE_BANNED,
      bannedFiles: [config.DEV_LOOPBACK, config.REWRITE_DIAGNOSTICS, config.MIDDLEWARE].map(pin),
      features: config.EDGE_CLOSURE_FEATURES,
    };
    expect(rules.format(rules.r4EdgeProviders(graph, layout, options))).toEqual([]);
    for (const provider of options.providers) expect(rules.runtimeClosure(graph, provider).length).toBeGreaterThan(3);
  });

  test('R5: the development loopback has no static importer; rewrite diagnostics only the middleware', () => {
    const options = {
      devLoopback: pin(config.DEV_LOOPBACK),
      rewriteDiagnostics: pin(config.REWRITE_DIAGNOSTICS),
      rewriteImporters: config.REWRITE_DIAGNOSTICS_IMPORTERS.map(pin),
    };
    expect(rules.format(rules.r5DevOnlyModules(graph, options))).toEqual([]);
  });
});

describe('architecture guard: features', () => {
  test(`R6: feature edges follow ALLOW, which is acyclic${FINAL ? ' and fully used' : ' (feature-layout files only)'}`, () => {
    expect(rules.format(rules.r6FeatureDag(graph, layout, { allow: config.ALLOW, units: UNITS, requireUsed: FINAL }))).toEqual([]);
    expect(rules.topologicalOrder(config.ALLOW).cycle).toBeUndefined();
  });

  test('R15: area edges follow AREA_ALLOW, which is acyclic' + (FINAL ? ' and fully used' : ''), () => {
    expect(rules.format(rules.r15AreaDag(graph, layout, { allow: config.AREA_ALLOW, areas: Object.keys(config.AREAS), requireUsed: FINAL }))).toEqual([]);
    expect(rules.topologicalOrder(config.AREA_ALLOW).cycle).toBeUndefined();
  });

  test('R7: schema leaves its feature only through the pinned edges', () => {
    const pinned = config.SCHEMA_EDGES.map(([from, to]) => /** @type {const} */ ([pin(from), pin(to)]));
    expect(rules.format(rules.r7SchemaLeaf(graph, layout, { feature: 'schema', pinned }))).toEqual([]);
  });

  test('R8: every relative type reference names a tracked file', () => {
    expect(graph.refs.filter((ref) => ref.kind === 'typeOnly').length).toBeGreaterThan(200);
    expect(rules.format(rules.r8TypeRefsResolve(graph))).toEqual([]);
  });

  test('R11: a feature cli/ folder is imported only by the bin entry', () => {
    expect(rules.format(rules.r11CliFolders(graph, layout, { bin: binEntry }))).toEqual([]);
  });
});

describe('architecture guard: generated code and package', () => {
  test('R12: module-relative URLs resolve and the generated-code targets are the pinned ones', () => {
    const targets = Object.fromEntries(Object.entries(config.GENERATED.targets).map(([path, zone]) => [pin(path), zone]));
    const options = { emitter: pin(config.GENERATED.emitter), targets, patternMatches };
    expect(rules.format(rules.r12UrlTargets(graph, layout, options))).toEqual([]);
  });

  test('R13: export, bin and files targets exist; the bin is executable and prints usage', () => {
    const tree = {
      tracked,
      executable: (/** @type {string} */ path) => (statSync(join(PACKAGE_ROOT, path)).mode & 0o111) !== 0,
      read: (/** @type {string} */ path) => readFileSync(join(PACKAGE_ROOT, path), 'utf8'),
    };
    expect(rules.format(rules.r13PackageTargets(pkg, tree))).toEqual([]);
  });

  const exportFiles = rules
    .exportTargets(pkg.exports)
    .filter(({ condition }) => condition === 'default' || condition === 'types')
    .map(({ target }) => target);

  test.skipIf(!FINAL)('R9 (final): the src/ root holds only README.md and tsconfig.json, src/entries/ only the export targets outside the features', () => {
    const exportTargets = rules.targetsOutsideFeatures(exportFiles, layout);
    expect(exportTargets.length).toBeGreaterThan(20);
    expect(rules.format(rules.r9SrcRoot({ files: [...tracked], refs: [] }, { exportTargets, optional: config.SRC_ROOT_OPTIONAL, entries: config.ENTRIES }))).toEqual([]);
  });

  test.skipIf(!FINAL)('R10 (final): every other file sits in a feature folder', () => {
    const nestedEntries = rules
      .exportTargets(pkg.exports)
      .map(({ target }) => target)
      .filter((target) => /^src\/.+\/.+\.js$/.test(target) && !target.startsWith(config.ENTRIES));
    const options = { areas: config.AREAS, zoneFolders: config.ZONE_FOLDERS, subAreas: config.SUB_AREAS, legacyFolders: config.LEGACY_FOLDERS, nestedEntries, entries: config.ENTRIES };
    expect(rules.format(rules.r10NoLooseFiles({ files: [...tracked], refs: [] }, options))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------
// Every rule on synthetic graphs

/** @param {string[]} features Each one its own area, as in the layout before areas. */
const ownAreas = (features) => Object.fromEntries(features.map((feature) => [feature, [feature]]));

const SYNTHETIC = rules.createLayout({
  areas: ownAreas(['shared', 'page', 'serving', 'audit', 'edge', 'schema', 'cli', 'output']),
  nodeFeatures: ['audit', 'cli'],
  nodeSegments: ['build', 'cli', 'node'],
  nodeEntries: ['src/entries/index.js'],
  entryOwners: { 'src/entries/index.js': 'audit', 'src/entries/page.js': 'page', 'src/cli/bin.js': 'bin' },
  legacyZones: { 'src/core/': 'edge', 'src/lib/': 'node', 'src/lib/errors.js': 'edge', 'src/page/old.js': 'node', 'bin/': 'node' },
});

/** Features grouped into areas at depth two, beside `discovery`, which is its own area. */
const NESTED_AREAS = { base: ['shared', 'output'], content: ['page'], discovery: ['discovery'], request: ['serving', 'edge'], commands: ['cli', 'audit'] };
/**
 * `cli` is edge-safe here on purpose: a file of the feature `cli` takes its zone from the
 * feature, never from its folder name, which is also a zone folder name. `NESTED_NODE_CLI`
 * is the real case, with `cli` a Node feature.
 *
 * @param {string[]} nodeFeatures
 */
const nestedLayout = (nodeFeatures) =>
  rules.createLayout({
    areas: NESTED_AREAS,
    nodeFeatures,
    nodeSegments: ['build', 'cli', 'node'],
    nodeEntries: ['src/entries/index.js'],
    entryOwners: { 'src/entries/index.js': 'audit', 'src/entries/page.js': 'page', 'src/entries/components.js': 'components', 'src/commands/cli/bin.js': 'bin' },
  });
const NESTED = nestedLayout(['audit']);
const NESTED_NODE_CLI = nestedLayout(['audit', 'cli']);

/**
 * @param {string} from
 * @param {string} to
 * @param {Ref['kind']} [kind]
 * @returns {Ref}
 */
const edge = (from, to, kind = 'static') => ({ from, specifier: to, kind, to });
/**
 * @param {string} from
 * @param {string} specifier
 * @param {Ref['kind']} [kind]
 * @returns {Ref}
 */
const bare = (from, specifier, kind = 'static') => ({ from, specifier, kind, to: undefined });
/**
 * @param {Ref[]} refs
 * @param {string[]} [extra]
 * @returns {Graph}
 */
function graphOf(refs, extra = []) {
  return { files: [...new Set([...refs.flatMap((ref) => [ref.from, ...(typeof ref.to === 'string' ? [ref.to] : [])]), ...extra])], refs };
}

describe('architecture rules: layout', () => {
  test('zones follow the legacy table first (exact file over folder), then the feature rule', () => {
    const zones = Object.fromEntries(
      [
        'src/core/a.js',
        'src/lib/fs.js',
        'src/lib/errors.js',
        'src/page/old.js',
        'src/page/new.js',
        'src/page/build/collect.js',
        'src/shared/node/version.js',
        'src/edge/runtime/handler.js',
        'src/audit/rules.js',
        'src/entries/index.js',
        'src/entries/page.js',
        'src/entries/other.js',
        'src/unknown/x.js',
        'bin/run.js',
        'ops/x.js',
      ].map((path) => [path, SYNTHETIC.zoneOf(path)]),
    );
    expect(zones).toEqual({
      'src/core/a.js': 'edge',
      'src/lib/fs.js': 'node',
      'src/lib/errors.js': 'edge',
      'src/page/old.js': 'node',
      'src/page/new.js': 'edge',
      'src/page/build/collect.js': 'node',
      'src/shared/node/version.js': 'node',
      'src/edge/runtime/handler.js': 'edge',
      'src/audit/rules.js': 'node',
      'src/entries/index.js': 'node',
      'src/entries/page.js': 'edge',
      'src/entries/other.js': 'edge',
      'src/unknown/x.js': 'edge',
      'bin/run.js': 'node',
      'ops/x.js': undefined,
    });
  });

  test('features come from the folder or the entry owner, never from a legacy path', () => {
    expect(['src/page/new.js', 'src/page/old.js', 'src/entries/page.js', 'src/cli/bin.js', 'src/cli/io.js', 'src/core/a.js', 'src/entries/extra.js', 'src/unknown/x.js'].map((path) => SYNTHETIC.featureOf(path))).toEqual(['page', undefined, 'page', 'bin', 'cli', undefined, undefined, undefined]);
  });

  test('areas: a feature folder is src/<area>/<feature>/, or src/<feature>/ for a feature that is its own area', () => {
    expect(Object.fromEntries(rules.featureFolders(NESTED_AREAS))).toEqual({ shared: 'base/shared', output: 'base/output', page: 'content/page', discovery: 'discovery', serving: 'request/serving', edge: 'request/edge', cli: 'commands/cli', audit: 'commands/audit' });
    const paths = ['src/content/page/build/a.js', 'src/discovery/sitemap/x.js', 'src/commands/cli/io.js', 'src/commands/audit/cli/a.js', 'src/content/README.md', 'src/content/stray/x.js', 'src/page/x.js', 'src/entries/index.js', 'src/README.md', 'ops/x.js'];
    expect(paths.map((path) => NESTED.placeOf(path))).toEqual([
      { feature: 'page', folder: 'src/content/page/', below: ['build'] },
      { feature: 'discovery', folder: 'src/discovery/', below: ['sitemap'] },
      { feature: 'cli', folder: 'src/commands/cli/', below: [] },
      { feature: 'audit', folder: 'src/commands/audit/', below: ['cli'] },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  test('zones at depth two come from the feature and the folders below it, never from the area or the feature name', () => {
    const paths = [
      'src/content/page/a.js',
      'src/content/page/build/c.js',
      'src/base/shared/node/v.js',
      'src/request/edge/runtime/handler.js',
      'src/commands/audit/rules.js',
      'src/commands/cli/io.js',
      'src/commands/cli/node/x.js',
      'src/discovery/sitemap/build/s.js',
      'src/discovery/robots.js',
      'src/entries/index.js',
      'src/content/x.js',
    ];
    expect(paths.map((path) => NESTED.zoneOf(path))).toEqual(['edge', 'node', 'node', 'edge', 'node', 'edge', 'node', 'node', 'edge', 'node', 'edge']);
    expect(['src/commands/cli/io.js', 'src/commands/cli/bin.js'].map((path) => NESTED_NODE_CLI.zoneOf(path))).toEqual(['node', 'node']);
  });

  test('features at depth two come from the feature folder or the entry owner, never from an area', () => {
    const paths = ['src/content/page/a.js', 'src/commands/cli/bin.js', 'src/commands/cli/io.js', 'src/commands/audit/cli/audit.js', 'src/discovery/robots.js', 'src/content/x.js', 'src/content/stray/x.js', 'src/page/x.js'];
    expect(paths.map((path) => NESTED.featureOf(path))).toEqual(['page', 'bin', 'cli', 'audit', 'discovery', undefined, undefined, undefined]);
  });

  test('areas: a file belongs to the area of its folder or, for an entry, of its owner feature; a unit of its own is in none', () => {
    const paths = ['src/content/page/p.js', 'src/base/shared/node/v.js', 'src/discovery/robots.js', 'src/entries/index.js', 'src/entries/page.js', 'src/commands/cli/bin.js', 'src/entries/components.js', 'src/entries/other.js', 'src/content/x.js', 'src/page/x.js', 'bin/run.js'];
    expect(paths.map((path) => NESTED.areaOf(path))).toEqual(['content', 'base', 'discovery', 'commands', 'content', 'commands', undefined, undefined, undefined, undefined, undefined]);
    expect(paths.filter((path) => NESTED.isOwnUnit(path))).toEqual(['src/commands/cli/bin.js', 'src/entries/components.js']);
    expect(['src/core/a.js', 'src/page/old.js', 'src/entries/page.js'].map((path) => SYNTHETIC.areaOf(path))).toEqual([undefined, undefined, 'page']);
  });

  test('the areas table passes when well formed and names reserved, empty and ambiguous entries', () => {
    expect(rules.areaProblems(NESTED_AREAS, ['entries', 'core'])).toEqual([]);
    expect(rules.areaProblems(ownAreas(['page', 'cli']), ['entries'])).toEqual([]);
    const bad = { entries: ['x'], empty: [], base: ['shared', 'page'], page: ['page'], commands: ['shared'] };
    expect(rules.format(rules.areaProblems(bad, ['entries']))).toEqual([
      'AREAS base -> page (a feature named like an area must be that area alone)',
      'AREAS commands -> shared (already listed in base)',
      'AREAS empty (holds no feature)',
      'AREAS entries (reserved folder name)',
      'AREAS page -> page (already listed in base)',
    ]);
  });

  test('currentPath finds the old path of a pinned module until it moves', () => {
    const renamed = { 'src/runtime/x.js': 'src/serving/x.js' };
    expect(rules.currentPath('src/serving/x.js', new Set(['src/runtime/x.js']), renamed)).toBe('src/runtime/x.js');
    expect(rules.currentPath('src/serving/x.js', new Set(['src/serving/x.js']), renamed)).toBe('src/serving/x.js');
    expect(rules.currentPath('src/serving/y.js', new Set(), renamed)).toBe('src/serving/y.js');
  });
});

describe('architecture rules: zones', () => {
  const builtins = new Set(['fs', 'path']);

  test('R1 passes when only the Node zone uses Node', () => {
    const g = graphOf([bare('src/page/build/b.js', 'node:fs'), bare('src/page/a.js', 'astro:content')]);
    expect(rules.r1NoNodeInEdge(g, SYNTHETIC, builtins)).toEqual([]);
  });

  test('R1 names each node: or builtin reference in an edge-safe file, type references included', () => {
    const g = graphOf([bare('src/page/a.js', 'node:fs'), bare('src/page/a.js', 'fs/promises', 'dynamic'), bare('src/core/c.js', 'node:http', 'typeOnly'), bare('src/page/build/b.js', 'path'), bare('src/page/A.astro', 'node:path')]);
    expect(rules.format(rules.r1NoNodeInEdge(g, SYNTHETIC, builtins))).toEqual(['R1 src/core/c.js -> node:http (typeOnly)', 'R1 src/page/A.astro -> node:path (static)', 'R1 src/page/a.js -> fs/promises (dynamic)', 'R1 src/page/a.js -> node:fs (static)']);
  });

  test('R2 passes for edge-to-edge and type-only references', () => {
    const g = graphOf([edge('src/page/a.js', 'src/shared/b.js'), edge('src/page/a.js', 'src/page/build/c.js', 'typeOnly'), edge('src/page/build/c.js', 'src/lib/fs.js')]);
    expect(rules.r2EdgeImportsEdge(g, SYNTHETIC)).toEqual([]);
  });

  test('R2 names every run-time reference from the edge-safe zone into Node or unzoned files', () => {
    const g = graphOf([edge('src/page/a.js', 'src/page/build/c.js'), edge('src/core/x.js', 'src/lib/fs.js', 'dynamic'), edge('src/page/a.js', 'src/audit/r.js', 'url'), edge('src/lib/errors.js', 'package.json')]);
    expect(rules.format(rules.r2EdgeImportsEdge(g, SYNTHETIC))).toEqual(['R2 src/core/x.js -> src/lib/fs.js (dynamic, node)', 'R2 src/lib/errors.js -> package.json (static, unzoned)', 'R2 src/page/a.js -> src/audit/r.js (url, node)', 'R2 src/page/a.js -> src/page/build/c.js (static, node)']);
  });

  const r3 = { allow: [/^astro:/, /^turndown$/], perFile: { 'src/page/mdx.js': ['@mdx-js/mdx'] }, builtins };

  test('R3 passes for allowlisted, per-file and Node-zone imports with one dynamic yaml', () => {
    const g = graphOf([bare('src/page/a.js', 'astro:content'), bare('src/page/mdx.js', '@mdx-js/mdx', 'dynamic'), bare('src/audit/a.js', 'lodash'), bare('src/cli/fix.js', 'yaml', 'dynamic'), bare('src/page/a.js', 'astro', 'typeOnly')]);
    expect(rules.r3BareImports(g, SYNTHETIC, r3)).toEqual([]);
  });

  test('R3 names unlisted bare imports, a per-file allowance used elsewhere, and a static yaml', () => {
    const g = graphOf([bare('src/page/a.js', '@mdx-js/mdx'), bare('src/page/a.js', 'lodash', 'dynamic'), bare('src/page/a.js', 'node:fs'), bare('src/cli/fix.js', 'yaml', 'dynamic'), bare('src/cli/other.js', 'yaml')]);
    expect(rules.format(rules.r3BareImports(g, SYNTHETIC, r3))).toEqual([
      'R3 src/cli/fix.js, src/cli/other.js -> yaml (imported by 2 files, expected exactly 1)',
      'R3 src/cli/other.js -> yaml (yaml must be a dynamic import)',
      'R3 src/page/a.js -> @mdx-js/mdx (static)',
      'R3 src/page/a.js -> lodash (dynamic)',
    ]);
  });

  test('R14 passes when only the Node zone evaluates code', () => {
    const g = { ...graphOf([], ['src/page/build/b.js', 'src/page/a.js']), facts: { 'src/page/build/b.js': { evaluators: ["new Function('x')"] }, 'src/page/a.js': {} } };
    expect(rules.r14NoEvaluation(g, SYNTHETIC)).toEqual([]);
  });

  test('R14 names evaluation and computed imports in the edge-safe zone', () => {
    const g = { ...graphOf([], ['src/page/a.js', 'src/core/c.js']), facts: { 'src/page/a.js': { evaluators: ["eval('1')"] }, 'src/core/c.js': { computedImports: ['import(name)'] } } };
    expect(rules.format(rules.r14NoEvaluation(g, SYNTHETIC))).toEqual(['R14 src/core/c.js -> import(name) (computed import())', "R14 src/page/a.js -> eval('1') (evaluates code)"]);
  });
});

describe('architecture rules: bundles', () => {
  const r4 = {
    providers: ['src/edge/p.js'],
    handler: 'src/edge/runtime/handler.js',
    maxFiles: 5,
    banned: /(?:^|\/)dev-loopback\.js$|middleware\.js$/,
    bannedFiles: ['src/serving/diag.js'],
    features: ['edge', 'output', 'shared'],
  };

  test('R4 passes for a small closure inside the allowed features', () => {
    const g = graphOf([edge('src/edge/p.js', 'src/edge/runtime/handler.js'), edge('src/edge/runtime/handler.js', 'src/shared/m.js'), edge('src/edge/p.js', 'src/core/legacy.js')]);
    expect(rules.r4EdgeProviders(g, SYNTHETIC, r4)).toEqual([]);
  });

  test('R4 names a missing handler, Node, banned and foreign files, and an oversized closure', () => {
    const g = graphOf([edge('src/edge/p.js', 'src/edge/build/manifest.js'), edge('src/edge/p.js', 'src/serving/dev-loopback.js', 'dynamic'), edge('src/edge/p.js', 'src/page/x.js', 'url'), edge('src/edge/p.js', 'src/serving/diag.js'), edge('src/edge/p.js', 'src/core/middleware.js')]);
    expect(rules.format(rules.r4EdgeProviders(g, SYNTHETIC, r4))).toEqual([
      'R4 src/edge/p.js (closure has 6 files, limit is fewer than 5)',
      'R4 src/edge/p.js -> src/core/middleware.js (banned module)',
      'R4 src/edge/p.js -> src/edge/build/manifest.js (not edge-safe)',
      'R4 src/edge/p.js -> src/edge/runtime/handler.js (closure misses the edge handler)',
      'R4 src/edge/p.js -> src/page/x.js (feature page)',
      'R4 src/edge/p.js -> src/serving/dev-loopback.js (banned module)',
      'R4 src/edge/p.js -> src/serving/diag.js (banned module)',
    ]);
  });

  const r5 = { devLoopback: 'src/serving/loop.js', rewriteDiagnostics: 'src/serving/diag.js', rewriteImporters: ['src/entries/middleware.js'] };

  test('R5 passes for a URL-only loopback and the pinned diagnostics importer', () => {
    const g = graphOf([edge('src/serving/build/plugin.js', 'src/serving/loop.js', 'url'), edge('src/entries/middleware.js', 'src/serving/diag.js'), edge('src/serving/serve.js', 'src/serving/diag.js', 'typeOnly')]);
    expect(rules.r5DevOnlyModules(g, r5)).toEqual([]);
  });

  test('R5 names a static loopback import, a new diagnostics importer and a lost pinned one', () => {
    const g = graphOf([edge('src/serving/serve.js', 'src/serving/loop.js'), edge('src/serving/serve.js', 'src/serving/diag.js', 'dynamic')]);
    expect(rules.format(rules.r5DevOnlyModules(g, r5))).toEqual([
      'R5 src/entries/middleware.js -> src/serving/diag.js (pinned importer no longer imports it)',
      'R5 src/serving/serve.js -> src/serving/diag.js (unexpected importer)',
      'R5 src/serving/serve.js -> src/serving/loop.js (static import of the development loopback)',
    ]);
  });
});

describe('architecture rules: features', () => {
  const units = ['shared', 'page', 'serving', 'audit', 'edge', 'schema', 'cli', 'output', 'bin'];
  const allow = { shared: [], cli: [], output: ['shared'], schema: ['shared'], page: ['schema', 'shared'], edge: ['output', 'shared'], serving: ['page', 'shared'], audit: ['cli', 'page'], bin: ['audit'] };

  test('topologicalOrder orders an acyclic table and names a cycle', () => {
    expect(rules.topologicalOrder({ b: ['a'], a: [], c: ['a', 'b'] })).toEqual({ order: ['a', 'b', 'c'] });
    expect(rules.topologicalOrder({ a: ['b'], b: ['c'], c: ['a'] })).toEqual({ cycle: ['a', 'b', 'c', 'a'] });
  });

  test('R6 passes for allowed edges and skips legacy files and type references', () => {
    const g = graphOf([edge('src/serving/s.js', 'src/page/p.js'), edge('src/entries/page.js', 'src/schema/x.js'), edge('src/cli/bin.js', 'src/audit/a.js'), edge('src/page/old.js', 'src/audit/a.js'), edge('src/shared/h.js', 'src/audit/a.js', 'typeOnly'), edge('src/core/c.js', 'src/serving/s.js')]);
    expect(rules.r6FeatureDag(g, SYNTHETIC, { allow, units, requireUsed: false })).toEqual([]);
  });

  test('R6 names a forbidden edge, an ownerless file, a bad table entry and a cycle', () => {
    const g = graphOf([edge('src/page/p.js', 'src/serving/s.js', 'dynamic'), edge('src/entries/extra.js', 'src/page/p.js')]);
    const table = { ...allow, schema: ['shared', 'nope'], shared: ['schema'] };
    expect(rules.format(rules.r6FeatureDag(g, SYNTHETIC, { allow: table, units, requireUsed: false }))).toEqual([
      'R6 ALLOW (cycle schema -> shared -> schema)',
      'R6 ALLOW.schema -> nope (not a feature)',
      'R6 src/entries/extra.js (belongs to no feature)',
      'R6 src/page/p.js -> src/serving/s.js (page may not import serving)',
    ]);
  });

  test('R6 in final mode names every unused allowance and every unit without an entry', () => {
    const g = graphOf([edge('src/serving/s.js', 'src/page/p.js')]);
    expect(rules.format(rules.r6FeatureDag(g, SYNTHETIC, { allow: { page: [], serving: ['page', 'shared'], shared: [] }, units: ['page', 'serving', 'shared', 'edge'], requireUsed: true }))).toEqual(['R6 ALLOW -> edge (unit has no entry)', 'R6 ALLOW.serving -> shared (unused allowance)']);
  });

  const r7 = { feature: 'schema', pinned: /** @type {Array<[string, string]>} */ ([['src/schema/a.js', 'src/shared/h.js']]) };

  test('R7 passes when schema leaves only through the pinned edge', () => {
    const g = graphOf([edge('src/schema/a.js', 'src/shared/h.js'), edge('src/schema/a.js', 'src/schema/b.js'), edge('src/schema/a.js', 'src/core/legacy.js')]);
    expect(rules.r7SchemaLeaf(g, SYNTHETIC, r7)).toEqual([]);
  });

  test('R7 names an unpinned edge and a pinned edge that disappeared', () => {
    const g = graphOf([edge('src/schema/a.js', 'src/page/p.js'), edge('src/schema/a.js', 'src/shared/h.js', 'typeOnly')]);
    expect(rules.format(rules.r7SchemaLeaf(g, SYNTHETIC, r7))).toEqual(['R7 src/schema/a.js -> src/page/p.js (unpinned edge out of the leaf)', 'R7 src/schema/a.js -> src/shared/h.js (pinned edge no longer exists)']);
  });

  test('R8 passes for resolved and bare type references, and names an unresolved one', () => {
    const ok = graphOf([edge('src/page/a.js', 'src/entries/index.js', 'typeOnly'), bare('src/page/a.js', 'astro', 'typeOnly')]);
    expect(rules.r8TypeRefsResolve(ok)).toEqual([]);
    const broken = graphOf([{ from: 'src/page/a.js', specifier: '../gone.js', kind: 'typeOnly', to: null }]);
    expect(rules.format(rules.r8TypeRefsResolve(broken))).toEqual(['R8 src/page/a.js -> ../gone.js (names no tracked file)']);
  });

  test('the resolution check names every unresolved run-time specifier', () => {
    const g = graphOf([{ from: 'src/page/a.js', specifier: './gone.js', kind: 'dynamic', to: null }, edge('src/page/a.js', 'src/page/b.js')]);
    expect(rules.format(rules.unresolvedRuntimeRefs(g))).toEqual(['resolve src/page/a.js -> ./gone.js (dynamic)']);
  });

  test('R11 passes for the bin entry, the folder itself and legacy importers', () => {
    const g = graphOf([edge('src/cli/bin.js', 'src/audit/cli/audit.js'), edge('src/audit/cli/audit.js', 'src/audit/cli/formats/a.js'), edge('bin/run.js', 'src/audit/cli/audit.js'), edge('src/audit/x.js', 'src/cli/io.js')]);
    expect(rules.r11CliFolders(g, SYNTHETIC, { bin: 'src/cli/bin.js' })).toEqual([]);
  });

  test('R11 at depth two passes for the bin entry, the folder itself, and importers of the feature cli', () => {
    const g = graphOf([edge('src/commands/cli/bin.js', 'src/commands/audit/cli/audit.js'), edge('src/commands/audit/cli/audit.js', 'src/commands/audit/cli/formats/a.js'), edge('src/commands/audit/x.js', 'src/commands/cli/io.js'), edge('src/content/page/a.js', 'src/commands/cli/io.js')]);
    expect(rules.r11CliFolders(g, NESTED, { bin: 'src/commands/cli/bin.js' })).toEqual([]);
  });

  test('R11 at depth two names other importers of a cli/ folder, the feature cli included', () => {
    const g = graphOf([edge('src/commands/audit/report.js', 'src/commands/audit/cli/audit.js'), edge('src/commands/cli/io.js', 'src/commands/audit/cli/audit.js'), edge('src/commands/cli/io.js', 'src/request/serving/cli/x.js', 'dynamic')]);
    expect(rules.format(rules.r11CliFolders(g, NESTED, { bin: 'src/commands/cli/bin.js' }))).toEqual([
      'R11 src/commands/audit/report.js -> src/commands/audit/cli/audit.js (only the bin entry imports src/commands/audit/cli/)',
      'R11 src/commands/cli/io.js -> src/commands/audit/cli/audit.js (only the bin entry imports src/commands/audit/cli/)',
      'R11 src/commands/cli/io.js -> src/request/serving/cli/x.js (only the bin entry imports src/request/serving/cli/)',
    ]);
  });

  test('R11 names any other importer of a feature cli/ folder', () => {
    const g = graphOf([edge('src/audit/report.js', 'src/audit/cli/audit.js'), edge('src/page/cli/x.js', 'src/audit/cli/formats/a.js', 'dynamic')]);
    expect(rules.format(rules.r11CliFolders(g, SYNTHETIC, { bin: 'src/cli/bin.js' }))).toEqual(['R11 src/audit/report.js -> src/audit/cli/audit.js (only the bin entry imports src/audit/cli/)', 'R11 src/page/cli/x.js -> src/audit/cli/formats/a.js (only the bin entry imports src/audit/cli/)']);
  });
});

describe('architecture rules: areas', () => {
  const areas = ['base', 'content', 'discovery', 'request', 'commands'];
  const allow = { base: [], content: ['base'], discovery: ['base'], request: ['base', 'content'], commands: ['base', 'content', 'discovery', 'request'] };

  test('R15 passes for allowed area edges, edges inside one area, and type references', () => {
    const g = graphOf([
      edge('src/request/serving/s.js', 'src/content/page/p.js'),
      edge('src/commands/audit/a.js', 'src/request/serving/s.js', 'dynamic'),
      edge('src/entries/index.js', 'src/request/edge/e.js'),
      edge('src/entries/page.js', 'src/base/shared/h.js'),
      edge('src/request/serving/s.js', 'src/request/edge/e.js'),
      edge('src/base/shared/h.js', 'src/commands/audit/a.js', 'typeOnly'),
      edge('src/discovery/robots.js', 'src/content/page/p.js', 'typeOnly'),
      edge('src/core/c.js', 'src/commands/audit/a.js'),
      edge('src/commands/audit/a.js', 'src/core/c.js'),
    ]);
    expect(rules.r15AreaDag(g, NESTED, { allow, areas, requireUsed: false })).toEqual([]);
  });

  test('R15 does not count a unit of its own as a source, and counts one that is imported by its location', () => {
    const g = graphOf([edge('src/commands/cli/bin.js', 'src/discovery/robots.js'), edge('src/entries/components.js', 'src/request/serving/s.js'), edge('src/commands/audit/a.js', 'src/commands/cli/bin.js'), edge('src/entries/components.js', 'src/commands/cli/bin.js')]);
    expect(rules.r15AreaDag(g, NESTED, { allow: { ...allow, commands: ['base'], content: [], request: [] }, areas, requireUsed: false })).toEqual([]);
    const imported = graphOf([edge('src/content/page/p.js', 'src/commands/cli/bin.js')]);
    expect(rules.format(rules.r15AreaDag(imported, NESTED, { allow, areas, requireUsed: false }))).toEqual(['R15 src/content/page/p.js -> src/commands/cli/bin.js (content may not import commands)']);
  });

  test('R15 names a forbidden area edge of every run-time kind, an entry counted as its owner, and an entry as the target', () => {
    const g = graphOf([edge('src/content/page/p.js', 'src/request/serving/s.js', 'dynamic'), edge('src/base/shared/h.js', 'src/discovery/robots.js', 'url'), edge('src/entries/page.js', 'src/commands/audit/a.js'), edge('src/discovery/robots.js', 'src/entries/page.js')]);
    expect(rules.format(rules.r15AreaDag(g, NESTED, { allow, areas, requireUsed: false }))).toEqual([
      'R15 src/base/shared/h.js -> src/discovery/robots.js (base may not import discovery)',
      'R15 src/content/page/p.js -> src/request/serving/s.js (content may not import request)',
      'R15 src/discovery/robots.js -> src/entries/page.js (discovery may not import content)',
      'R15 src/entries/page.js -> src/commands/audit/a.js (content may not import commands)',
    ]);
  });

  test('R15 names a cycle, a name that is no area, and an area that needs itself', () => {
    const table = { ...allow, base: ['discovery'], discovery: ['base', 'nope', 'discovery'] };
    expect(rules.format(rules.r15AreaDag(graphOf([]), NESTED, { allow: table, areas, requireUsed: false }))).toEqual(['R15 AREA_ALLOW (cycle base -> discovery -> base)', 'R15 AREA_ALLOW.discovery -> discovery (an area never needs itself)', 'R15 AREA_ALLOW.discovery -> nope (not an area)']);
  });

  test('R15 in final mode names every unused allowance and every area without an entry', () => {
    const g = graphOf([edge('src/request/serving/s.js', 'src/content/page/p.js')]);
    expect(rules.format(rules.r15AreaDag(g, NESTED, { allow: { base: [], content: [], request: ['content', 'base'] }, areas: ['base', 'content', 'request', 'commands'], requireUsed: true }))).toEqual([
      'R15 AREA_ALLOW -> commands (area has no entry)',
      'R15 AREA_ALLOW.request -> base (unused allowance)',
    ]);
  });
});

describe('architecture rules: generated code and package', () => {
  const r12 = {
    emitter: 'src/serving/build/plugin.js',
    targets: /** @type {Record<string, rules.Zone>} */ ({ 'src/entries/middleware.js': 'edge', 'src/serving/node/sink.js': 'node' }),
    patternMatches: (/** @type {string} */ _from, /** @type {string} */ pattern) => (pattern.includes('schema') ? 2 : 0),
  };

  test('R12 passes for resolved URLs, a matching pattern and the pinned targets', () => {
    const g = { ...graphOf([edge('src/serving/build/plugin.js', 'src/entries/middleware.js', 'url'), edge('src/serving/build/plugin.js', 'src/serving/node/sink.js', 'url')]), facts: { 'src/audit/c.js': { urlPatterns: ['../schema/*.json'] } } };
    expect(rules.r12UrlTargets(g, SYNTHETIC, r12)).toEqual([]);
  });

  test('R12 names unresolved and computed URLs, an empty pattern, and drifted generated targets', () => {
    const g = {
      ...graphOf([edge('src/serving/build/plugin.js', 'src/entries/middleware.js', 'url'), edge('src/serving/build/plugin.js', 'src/serving/extra.js', 'url'), { from: 'src/entries/index.js', specifier: './gone.js', kind: 'url', to: null }]),
      facts: { 'src/audit/c.js': { urlPatterns: ['../data/*.json'], urlComputed: ['name'] } },
    };
    const targets = { ...r12.targets, 'src/entries/middleware.js': /** @type {rules.Zone} */ ('node') };
    expect(rules.format(rules.r12UrlTargets(g, SYNTHETIC, { ...r12, targets }))).toEqual([
      'R12 src/audit/c.js -> ../data/*.json (URL pattern matches no tracked file)',
      'R12 src/audit/c.js -> name (URL cannot be resolved statically)',
      'R12 src/entries/index.js -> ./gone.js (URL names no tracked file)',
      'R12 src/serving/build/plugin.js -> src/entries/middleware.js (zone edge, expected node)',
      'R12 src/serving/build/plugin.js -> src/serving/extra.js (unpinned generated-code target)',
      'R12 src/serving/build/plugin.js -> src/serving/node/sink.js (pinned generated-code target not emitted)',
    ]);
  });

  const files = new Set(['src/entries/index.js', 'src/entries/index.d.ts', 'src/cli/run.js', 'schema/a.json', 'README.md']);
  const tree = { tracked: files, executable: (/** @type {string} */ path) => path === 'src/cli/run.js', read: () => 'Usage: astro-aeo <command>' };

  test('R13 passes for existing targets and an executable bin with usage', () => {
    const pkgOk = { exports: { '.': { types: './src/entries/index.d.ts', default: './src/entries/index.js' }, './schema.json': './schema/a.json' }, bin: { 'astro-aeo': './src/cli/run.js' }, files: ['src', 'schema', 'README.md', '!**/*.test.js'] };
    expect(rules.r13PackageTargets(pkgOk, tree)).toEqual([]);
  });

  test('R13 names a missing export, a broken bin and a files entry that names nothing', () => {
    const pkgBad = { exports: { '.': { types: './src/entries/index.d.ts', default: './src/entries/gone.js' } }, bin: { 'astro-aeo': './src/entries/index.js' }, files: ['src', 'cli', '!cli/x.js'] };
    expect(rules.format(rules.r13PackageTargets(pkgBad, { ...tree, read: () => '' }))).toEqual([
      'R13 package.json -> cli (files entry names nothing tracked)',
      'R13 package.json -> src/entries/gone.js (exports["."].default is not a tracked file)',
      'R13 package.json -> src/entries/index.js (bin astro-aeo has no Usage: block)',
      'R13 package.json -> src/entries/index.js (bin astro-aeo is not executable)',
    ]);
  });

  const r9 = { exportTargets: ['src/entries/index.js', 'src/entries/index.d.ts', 'src/entries/page.js'], optional: ['src/README.md', 'src/tsconfig.json'], entries: 'src/entries/' };

  test('R9 passes for optional files at the src/ root and the export targets in src/entries/', () => {
    expect(rules.r9SrcRoot(graphOf([], ['src/entries/index.js', 'src/entries/index.d.ts', 'src/entries/page.js', 'src/README.md', 'src/tsconfig.json', 'src/page/x.js', 'src/page/x.test.js']), r9)).toEqual([]);
  });

  test('R9 names files at the src/ root, strays, tests and subfolders in src/entries/, and misplaced or missing targets', () => {
    const g = graphOf([], ['src/entries/index.js', 'src/entries/index.d.ts', 'src/index.js', 'src/x.test.js', 'src/entries/stray.js', 'src/entries/index.test.js', 'src/entries/sub/x.js', 'src/README.md']);
    expect(rules.format(rules.r9SrcRoot(g, { ...r9, exportTargets: [...r9.exportTargets, 'src/loose.js'] }))).toEqual([
      'R9 src/entries/index.test.js (test in src/entries/)',
      'R9 src/entries/page.js (export target missing from src/entries/)',
      'R9 src/entries/stray.js (not an export target)',
      'R9 src/entries/sub/x.js (subfolder in src/entries/)',
      'R9 src/index.js (not allowed at the src/ root; entry files go in src/entries/)',
      'R9 src/loose.js (export target outside src/entries/ and every feature)',
      'R9 src/x.test.js (test at the src/ root)',
    ]);
  });

  test('R9 takes as entry targets the export targets outside every feature folder, at either depth', () => {
    expect(rules.targetsOutsideFeatures(['src/entries/a.js', 'src/edge/p.js', 'src/unknown/x.js', 'schema/a.json'], SYNTHETIC)).toEqual(['src/entries/a.js', 'src/unknown/x.js']);
    const targets = ['src/entries/index.js', 'src/entries/index.d.ts', 'src/entries/index.js', 'src/request/edge/p.js', 'src/request/edge/p.d.ts', 'src/edge/old.js', 'src/content/x.js', 'schema/a.json'];
    const outside = rules.targetsOutsideFeatures(targets, NESTED);
    expect(outside).toEqual(['src/entries/index.js', 'src/entries/index.d.ts', 'src/edge/old.js', 'src/content/x.js']);
    const g = graphOf([], ['src/entries/index.js', 'src/entries/index.d.ts', 'src/request/edge/p.js', 'src/request/edge/p.d.ts', 'src/edge/old.js', 'src/content/x.js']);
    expect(rules.format(rules.r9SrcRoot(g, { ...r9, exportTargets: outside }))).toEqual(['R9 src/content/x.js (export target outside src/entries/ and every feature)', 'R9 src/edge/old.js (export target outside src/entries/ and every feature)']);
  });

  const r10 = { areas: ownAreas(['page', 'discovery', 'edge']), zoneFolders: ['build', 'runtime', 'cli', 'node', 'components'], subAreas: { discovery: ['sitemap'] }, legacyFolders: ['core', 'lib'], nestedEntries: ['src/edge/p.js'], entries: 'src/entries/' };

  test('R10 passes for feature files, zone folders, sub-areas, a declaration beside a nested entry, and leaves src/entries/ to R9', () => {
    const g = graphOf([], ['src/README.md', 'src/entries/index.js', 'src/entries/index.d.ts', 'src/page/x.js', 'src/page/x.test.js', 'src/page/build/y.js', 'src/page/A.astro', 'src/page/README.md', 'src/discovery/sitemap/build/z.js', 'src/edge/p.js', 'src/edge/p.d.ts']);
    expect(rules.r10NoLooseFiles(g, r10)).toEqual([]);
  });

  test('R10 names old folders, loose folders, undeclared subfolders, odd kinds and stray declarations', () => {
    const g = graphOf([], ['src/core/x.js', 'src/page/lib/y.js', 'src/misc/z.js', 'src/page/misc/w.js', 'src/page/notes.txt', 'src/page/q.d.ts', 'src/page/entries/e.js']);
    expect(rules.format(rules.r10NoLooseFiles(g, r10))).toEqual([
      'R10 src/core/x.js (core is neither an area nor a feature)',
      'R10 src/core/x.js (old folder name core)',
      'R10 src/misc/z.js (misc is neither an area nor a feature)',
      'R10 src/page/entries/e.js (subfolder entries is neither a zone nor a declared sub-area of page)',
      'R10 src/page/lib/y.js (subfolder lib is neither a zone nor a declared sub-area of page)',
      'R10 src/page/misc/w.js (subfolder misc is neither a zone nor a declared sub-area of page)',
      'R10 src/page/notes.txt (file kind not allowed in a feature)',
      'R10 src/page/q.d.ts (declaration beside no nested entry)',
    ]);
  });

  test('R10 forbids an old folder name only at the top of src/; below a feature, sub-areas decide', () => {
    const options = { ...r10, areas: { ...r10.areas, integration: ['integration'] }, subAreas: { ...r10.subAreas, integration: ['hooks'] }, legacyFolders: [...r10.legacyFolders, 'hooks'] };
    const g = graphOf([], ['src/hooks/x.js', 'src/integration/hooks/x.js', 'src/page/hooks/x.js']);
    expect(rules.format(rules.r10NoLooseFiles(g, options))).toEqual(['R10 src/hooks/x.js (hooks is neither an area nor a feature)', 'R10 src/hooks/x.js (old folder name hooks)', 'R10 src/page/hooks/x.js (subfolder hooks is neither a zone nor a declared sub-area of page)']);
  });

  const r10Nested = { ...r10, areas: NESTED_AREAS, subAreas: { discovery: ['sitemap'], serving: ['serve'] }, legacyFolders: ['core', 'hooks'], nestedEntries: ['src/request/edge/p.js'] };

  test('R10 at depth two passes for feature files in areas, zone folders, sub-areas and a nested entry', () => {
    const g = graphOf(
      [],
      [
        'src/README.md',
        'src/entries/index.js',
        'src/content/page/x.js',
        'src/content/page/x.test.js',
        'src/content/page/build/y.js',
        'src/content/page/A.astro',
        'src/content/page/README.md',
        'src/request/serving/serve/z.js',
        'src/request/edge/p.js',
        'src/request/edge/p.d.ts',
        'src/commands/cli/io.js',
        'src/commands/audit/cli/a.js',
        'src/discovery/sitemap/build/s.js',
      ],
    );
    expect(rules.r10NoLooseFiles(g, r10Nested)).toEqual([]);
  });

  test('R10 at depth two names loose files in an area, folders it does not hold, misplaced features and old names', () => {
    const g = graphOf([], ['src/content/README.md', 'src/content/notes.js', 'src/content/stray/x.js', 'src/content/discovery/x.js', 'src/page/x.js', 'src/misc/z.js', 'src/hooks/x.js', 'src/content/page/serve/w.js', 'src/request/serving/q.d.ts']);
    expect(rules.format(rules.r10NoLooseFiles(g, r10Nested))).toEqual([
      'R10 src/content/README.md (loose file in area content)',
      'R10 src/content/discovery/x.js (discovery is not a feature of area content)',
      'R10 src/content/notes.js (loose file in area content)',
      'R10 src/content/page/serve/w.js (subfolder serve is neither a zone nor a declared sub-area of page)',
      'R10 src/content/stray/x.js (stray is not a feature of area content)',
      'R10 src/hooks/x.js (hooks is neither an area nor a feature)',
      'R10 src/hooks/x.js (old folder name hooks)',
      'R10 src/misc/z.js (misc is neither an area nor a feature)',
      'R10 src/page/x.js (feature page belongs in src/content/page/)',
      'R10 src/request/serving/q.d.ts (declaration beside no nested entry)',
    ]);
  });
});

describe('architecture rules: legacy table', () => {
  const tracked = new Set(['src/core/a.js', 'src/runtime/x.js', 'src/serving/y.js']);
  const pinned = new Set(['src/serving/x.js', 'src/serving/y.js']);

  test('a live table passes', () => {
    const legacy = { zones: { 'src/core/': /** @type {const} */ ('edge'), 'src/runtime/x.js': /** @type {const} */ ('edge') }, renamed: { 'src/runtime/x.js': 'src/serving/x.js' } };
    expect(rules.legacyTableIsLive(legacy, tracked, pinned)).toEqual([]);
  });

  test('emptied entries, landed renames and unpinned renames are named', () => {
    const legacy = {
      zones: { 'src/lib/': /** @type {const} */ ('node'), 'src/config.js': /** @type {const} */ ('node') },
      renamed: { 'src/runtime/gone.js': 'src/serving/x.js', 'src/core/a.js': 'src/serving/y.js', 'src/runtime/x.js': 'src/other/x.js' },
    };
    expect(rules.format(rules.legacyTableIsLive(legacy, tracked, pinned))).toEqual([
      'LEGACY src/config.js (zone entry matches no tracked file: delete it)',
      'LEGACY src/core/a.js -> src/serving/y.js (new path already exists: delete the rename)',
      'LEGACY src/lib/ (zone entry matches no tracked file: delete it)',
      'LEGACY src/runtime/gone.js -> src/serving/x.js (old path is gone: delete the rename)',
      'LEGACY src/runtime/x.js -> src/other/x.js (rename target is not pinned anywhere in the configuration)',
    ]);
  });
});
