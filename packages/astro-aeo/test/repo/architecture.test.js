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
import { sourceSpecifiers } from '../../kit/scripts/lib/import-closure.mjs';
import { PACKAGE_ROOT } from '../setup/paths.js';
import * as config from './architecture.config.js';
import * as rules from './architecture.rules.js';

/** @typedef {import('./architecture.rules.js').Ref} Ref */
/** @typedef {import('./architecture.rules.js').FileFacts} FileFacts */
/** @typedef {import('./architecture.rules.js').Graph} Graph */

/** @type {{ zones: Readonly<Record<string, rules.Zone>>, renamed: Readonly<Record<string, string>> }} */
const LEGACY = /** @type {{ LEGACY?: typeof LEGACY }} */ (config).LEGACY ?? {
  zones: {},
  renamed: {},
};
/**
 * Final mode: the configuration has no `LEGACY` export, so the layout-wide rules apply.
 * Empty tables are not enough, because files can still wait at the `src/` root after
 * every old folder is gone.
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
 * @returns {{ specifiers: import('../../kit/scripts/lib/import-closure.mjs').FileSpecifiers, facts: FileFacts }}
 */
function scanText(fileName, text) {
  const specifiers = sourceSpecifiers(fileName, text);
  const astro = fileName.endsWith('.astro');
  const source = ts.createSourceFile(
    astro ? `${fileName}.ts` : fileName,
    astro ? astroFrontmatter(text) : text,
    ts.ScriptTarget.Latest,
    true,
    astro || /\.[cm]?ts$/.test(fileName) ? ts.ScriptKind.TS : ts.ScriptKind.JS,
  );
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
        if (!first || !(ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)))
          computedImports.push(short(node));
      } else if (
        ts.isIdentifier(node.expression) &&
        (node.expression.text === 'eval' || node.expression.text === 'Function')
      ) {
        evaluators.push(short(node));
      }
    } else if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'Function'
    ) {
      evaluators.push(short(node));
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return {
    specifiers,
    facts: {
      computedImports,
      evaluators,
      urlPatterns: specifiers.urlPattern,
      urlComputed: specifiers.urlComputed,
    },
  };
}

/**
 * Files in the work tree that Git tracks or would track (untracked, not ignored), so a
 * new file is checked before it is staged. Never read from the working directory.
 */
function listFiles() {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: PACKAGE_ROOT,
    encoding: 'utf8',
  })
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
  const relative =
    kind === 'url'
      ? !/^[a-z][a-z\d+.-]*:/i.test(specifier) && !specifier.startsWith('/')
      : specifier.startsWith('./') || specifier.startsWith('../');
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
  const files = all
    .filter((file) => roots.some((root) => file.startsWith(root)) && !TEST_FILE.test(file))
    .sort();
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
        refs.push({
          from: file,
          specifier,
          kind: declaration ? 'typeOnly' : kind,
          to: resolveRef(file, specifier, kind, tracked),
        });
      }
    }
  }
  /** @type {Graph} */
  const graph = { files, refs, facts };
  return { tracked, graph, texts };
}

const { tracked, graph, texts } = collect();
const layout = rules.createLayout({
  features: config.FEATURES,
  nodeFeatures: config.NODE_FEATURES,
  nodeSegments: config.NODE_SEGMENTS,
  nodeEntries: config.NODE_ENTRIES,
  entryOwners: config.ENTRY_OWNERS,
  legacyZones: LEGACY.zones,
});
/** @param {string} path A pinned feature-layout path; its old path until it moves. */
const pin = (path) => rules.currentPath(path, tracked, LEGACY.renamed);
const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));
const binEntry = Object.values(typeof pkg.bin === 'string' ? { bin: pkg.bin } : pkg.bin)[0].replace(
  /^\.\//,
  '',
);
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
  const directory = posix
    .normalize(posix.join(posix.dirname(from), pattern.slice(0, cut) || './'))
    .replace(/\/$/, '');
  const prefix = directory === '.' ? '' : `${directory}/`;
  const name = new RegExp(
    `^${pattern
      .slice(cut)
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace('*', '.*')}$`,
  );
  return [...tracked].filter(
    (file) => file.startsWith(prefix) && name.test(file.slice(prefix.length)),
  ).length;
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
    const sample = [
      '---',
      "import x from '../x.js';",
      "import type { T } from 'node:http';",
      '---',
      "<script>import('./client.js')</script>",
    ].join('\n');
    const { specifiers } = scanText('src/page/A.astro', sample);
    expect(specifiers.static).toEqual(['../x.js']);
    expect(specifiers.typeOnly).toEqual(['node:http']);
    expect(specifiers.dynamic).toEqual([]);
  });

  test('the scan covers a real tree, so an empty pass means a broken collector', () => {
    const runtimeEdges = graph.refs.filter(
      (ref) => ref.kind !== 'typeOnly' && typeof ref.to === 'string',
    );
    const edgeSafe = graph.files.filter(
      (file) => rules.isSource(file) && layout.zoneOf(file) === 'edge',
    );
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
    const byParser = [
      ...new Set(
        graph.refs.filter((ref) => ref.specifier.startsWith('node:')).map((ref) => ref.from),
      ),
    ].sort();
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

  test('ALLOW is listed in a topological order', () => {
    const keys = Object.keys(config.ALLOW);
    const late = keys.flatMap((unit, index) =>
      config.ALLOW[unit]
        .filter((dependency) => keys.indexOf(dependency) > index)
        .map((dependency) => `${unit} -> ${dependency}`),
    );
    expect(late).toEqual([]);
  });

  test('final mode is on: a LEGACY export, even with empty tables, would skip the final rules', () => {
    expect(isFinalMode({ LEGACY: { zones: {}, renamed: {} }, FEATURES: [] })).toBe(false);
    expect(isFinalMode({ FEATURES: [] })).toBe(true);
    expect(FINAL).toBe(true);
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
    const perFile = Object.fromEntries(
      Object.entries(config.BARE_ALLOW_PER_FILE).map(([path, names]) => [pin(path), names]),
    );
    expect(
      rules.format(
        rules.r3BareImports(graph, layout, {
          allow: config.BARE_ALLOW,
          perFile,
          builtins: BUILTINS,
        }),
      ),
    ).toEqual([]);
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
    for (const provider of options.providers)
      expect(rules.runtimeClosure(graph, provider).length).toBeGreaterThan(3);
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
    expect(
      rules.format(
        rules.r6FeatureDag(graph, layout, {
          allow: config.ALLOW,
          units: UNITS,
          requireUsed: FINAL,
        }),
      ),
    ).toEqual([]);
    expect(rules.topologicalOrder(config.ALLOW).cycle).toBeUndefined();
  });

  test('R7: schema leaves its feature only through the pinned edges', () => {
    const pinned = config.SCHEMA_EDGES.map(
      ([from, to]) => /** @type {const} */ ([pin(from), pin(to)]),
    );
    expect(rules.format(rules.r7SchemaLeaf(graph, layout, { feature: 'schema', pinned }))).toEqual(
      [],
    );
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
    const targets = Object.fromEntries(
      Object.entries(config.GENERATED.targets).map(([path, zone]) => [pin(path), zone]),
    );
    const options = { emitter: pin(config.GENERATED.emitter), targets, patternMatches };
    expect(rules.format(rules.r12UrlTargets(graph, layout, options))).toEqual([]);
  });

  test('R13: export, bin and files targets exist; the bin is executable and prints usage', () => {
    const tree = {
      tracked,
      executable: (/** @type {string} */ path) =>
        (statSync(join(PACKAGE_ROOT, path)).mode & 0o111) !== 0,
      read: (/** @type {string} */ path) => readFileSync(join(PACKAGE_ROOT, path), 'utf8'),
    };
    expect(rules.format(rules.r13PackageTargets(pkg, tree))).toEqual([]);
  });

  const exportFiles = rules
    .exportTargets(pkg.exports)
    .filter(({ condition }) => condition === 'default' || condition === 'types')
    .map(({ target }) => target);

  test.skipIf(!FINAL)('R9 (final): the src/ root holds only export targets', () => {
    const exportTargets = [...new Set(exportFiles.filter((target) => /^src\/[^/]+$/.test(target)))];
    expect(
      rules.format(
        rules.r9SrcRoot(
          { files: [...tracked], refs: [] },
          { exportTargets, optional: config.SRC_ROOT_OPTIONAL },
        ),
      ),
    ).toEqual([]);
  });

  test.skipIf(!FINAL)('R10 (final): every other file sits in a feature folder', () => {
    const nestedEntries = rules
      .exportTargets(pkg.exports)
      .map(({ target }) => target)
      .filter((target) => /^src\/.+\/.+\.js$/.test(target));
    const options = {
      features: config.FEATURES,
      zoneFolders: config.ZONE_FOLDERS,
      subAreas: config.SUB_AREAS,
      legacyFolders: config.LEGACY_FOLDERS,
      nestedEntries,
    };
    expect(rules.format(rules.r10NoLooseFiles({ files: [...tracked], refs: [] }, options))).toEqual(
      [],
    );
  });
});

// ---------------------------------------------------------------------------------------
// Every rule on synthetic graphs

const SYNTHETIC = rules.createLayout({
  features: ['shared', 'page', 'serving', 'audit', 'edge', 'schema', 'cli', 'output'],
  nodeFeatures: ['audit', 'cli'],
  nodeSegments: ['build', 'cli', 'node'],
  nodeEntries: ['src/index.js'],
  entryOwners: { 'src/index.js': 'audit', 'src/page.js': 'page', 'src/cli/bin.js': 'bin' },
  legacyZones: {
    'src/core/': 'edge',
    'src/lib/': 'node',
    'src/lib/errors.js': 'edge',
    'src/page/old.js': 'node',
    'bin/': 'node',
  },
});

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
  return {
    files: [
      ...new Set([
        ...refs.flatMap((ref) => [ref.from, ...(typeof ref.to === 'string' ? [ref.to] : [])]),
        ...extra,
      ]),
    ],
    refs,
  };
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
        'src/index.js',
        'src/page.js',
        'src/unknown/x.js',
        'bin/run.js',
        'kit/x.js',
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
      'src/index.js': 'node',
      'src/page.js': 'edge',
      'src/unknown/x.js': 'edge',
      'bin/run.js': 'node',
      'kit/x.js': undefined,
    });
  });

  test('features come from the folder or the entry owner, never from a legacy path', () => {
    expect(
      [
        'src/page/new.js',
        'src/page/old.js',
        'src/page.js',
        'src/cli/bin.js',
        'src/cli/io.js',
        'src/core/a.js',
        'src/extra.js',
        'src/unknown/x.js',
      ].map((path) => SYNTHETIC.featureOf(path)),
    ).toEqual(['page', undefined, 'page', 'bin', 'cli', undefined, undefined, undefined]);
  });

  test('currentPath finds the old path of a pinned module until it moves', () => {
    const renamed = { 'src/runtime/x.js': 'src/serving/x.js' };
    expect(rules.currentPath('src/serving/x.js', new Set(['src/runtime/x.js']), renamed)).toBe(
      'src/runtime/x.js',
    );
    expect(rules.currentPath('src/serving/x.js', new Set(['src/serving/x.js']), renamed)).toBe(
      'src/serving/x.js',
    );
    expect(rules.currentPath('src/serving/y.js', new Set(), renamed)).toBe('src/serving/y.js');
  });
});

describe('architecture rules: zones', () => {
  const builtins = new Set(['fs', 'path']);

  test('R1 passes when only the Node zone uses Node', () => {
    const g = graphOf([
      bare('src/page/build/b.js', 'node:fs'),
      bare('src/page/a.js', 'astro:content'),
    ]);
    expect(rules.r1NoNodeInEdge(g, SYNTHETIC, builtins)).toEqual([]);
  });

  test('R1 names each node: or builtin reference in an edge-safe file, type references included', () => {
    const g = graphOf([
      bare('src/page/a.js', 'node:fs'),
      bare('src/page/a.js', 'fs/promises', 'dynamic'),
      bare('src/core/c.js', 'node:http', 'typeOnly'),
      bare('src/page/build/b.js', 'path'),
      bare('src/page/A.astro', 'node:path'),
    ]);
    expect(rules.format(rules.r1NoNodeInEdge(g, SYNTHETIC, builtins))).toEqual([
      'R1 src/core/c.js -> node:http (typeOnly)',
      'R1 src/page/A.astro -> node:path (static)',
      'R1 src/page/a.js -> fs/promises (dynamic)',
      'R1 src/page/a.js -> node:fs (static)',
    ]);
  });

  test('R2 passes for edge-to-edge and type-only references', () => {
    const g = graphOf([
      edge('src/page/a.js', 'src/shared/b.js'),
      edge('src/page/a.js', 'src/page/build/c.js', 'typeOnly'),
      edge('src/page/build/c.js', 'src/lib/fs.js'),
    ]);
    expect(rules.r2EdgeImportsEdge(g, SYNTHETIC)).toEqual([]);
  });

  test('R2 names every run-time reference from the edge-safe zone into Node or unzoned files', () => {
    const g = graphOf([
      edge('src/page/a.js', 'src/page/build/c.js'),
      edge('src/core/x.js', 'src/lib/fs.js', 'dynamic'),
      edge('src/page/a.js', 'src/audit/r.js', 'url'),
      edge('src/lib/errors.js', 'package.json'),
    ]);
    expect(rules.format(rules.r2EdgeImportsEdge(g, SYNTHETIC))).toEqual([
      'R2 src/core/x.js -> src/lib/fs.js (dynamic, node)',
      'R2 src/lib/errors.js -> package.json (static, unzoned)',
      'R2 src/page/a.js -> src/audit/r.js (url, node)',
      'R2 src/page/a.js -> src/page/build/c.js (static, node)',
    ]);
  });

  const r3 = {
    allow: [/^astro:/, /^turndown$/],
    perFile: { 'src/page/mdx.js': ['@mdx-js/mdx'] },
    builtins,
  };

  test('R3 passes for allowlisted, per-file and Node-zone imports with one dynamic yaml', () => {
    const g = graphOf([
      bare('src/page/a.js', 'astro:content'),
      bare('src/page/mdx.js', '@mdx-js/mdx', 'dynamic'),
      bare('src/audit/a.js', 'lodash'),
      bare('src/cli/fix.js', 'yaml', 'dynamic'),
      bare('src/page/a.js', 'astro', 'typeOnly'),
    ]);
    expect(rules.r3BareImports(g, SYNTHETIC, r3)).toEqual([]);
  });

  test('R3 names unlisted bare imports, a per-file allowance used elsewhere, and a static yaml', () => {
    const g = graphOf([
      bare('src/page/a.js', '@mdx-js/mdx'),
      bare('src/page/a.js', 'lodash', 'dynamic'),
      bare('src/page/a.js', 'node:fs'),
      bare('src/cli/fix.js', 'yaml', 'dynamic'),
      bare('src/cli/other.js', 'yaml'),
    ]);
    expect(rules.format(rules.r3BareImports(g, SYNTHETIC, r3))).toEqual([
      'R3 src/cli/fix.js, src/cli/other.js -> yaml (imported by 2 files, expected exactly 1)',
      'R3 src/cli/other.js -> yaml (yaml must be a dynamic import)',
      'R3 src/page/a.js -> @mdx-js/mdx (static)',
      'R3 src/page/a.js -> lodash (dynamic)',
    ]);
  });

  test('R14 passes when only the Node zone evaluates code', () => {
    const g = {
      ...graphOf([], ['src/page/build/b.js', 'src/page/a.js']),
      facts: { 'src/page/build/b.js': { evaluators: ["new Function('x')"] }, 'src/page/a.js': {} },
    };
    expect(rules.r14NoEvaluation(g, SYNTHETIC)).toEqual([]);
  });

  test('R14 names evaluation and computed imports in the edge-safe zone', () => {
    const g = {
      ...graphOf([], ['src/page/a.js', 'src/core/c.js']),
      facts: {
        'src/page/a.js': { evaluators: ["eval('1')"] },
        'src/core/c.js': { computedImports: ['import(name)'] },
      },
    };
    expect(rules.format(rules.r14NoEvaluation(g, SYNTHETIC))).toEqual([
      'R14 src/core/c.js -> import(name) (computed import())',
      "R14 src/page/a.js -> eval('1') (evaluates code)",
    ]);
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
    const g = graphOf([
      edge('src/edge/p.js', 'src/edge/runtime/handler.js'),
      edge('src/edge/runtime/handler.js', 'src/shared/m.js'),
      edge('src/edge/p.js', 'src/core/legacy.js'),
    ]);
    expect(rules.r4EdgeProviders(g, SYNTHETIC, r4)).toEqual([]);
  });

  test('R4 names a missing handler, Node, banned and foreign files, and an oversized closure', () => {
    const g = graphOf([
      edge('src/edge/p.js', 'src/edge/build/manifest.js'),
      edge('src/edge/p.js', 'src/serving/dev-loopback.js', 'dynamic'),
      edge('src/edge/p.js', 'src/page/x.js', 'url'),
      edge('src/edge/p.js', 'src/serving/diag.js'),
      edge('src/edge/p.js', 'src/core/middleware.js'),
    ]);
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

  const r5 = {
    devLoopback: 'src/serving/loop.js',
    rewriteDiagnostics: 'src/serving/diag.js',
    rewriteImporters: ['src/middleware.js'],
  };

  test('R5 passes for a URL-only loopback and the pinned diagnostics importer', () => {
    const g = graphOf([
      edge('src/serving/build/plugin.js', 'src/serving/loop.js', 'url'),
      edge('src/middleware.js', 'src/serving/diag.js'),
      edge('src/serving/serve.js', 'src/serving/diag.js', 'typeOnly'),
    ]);
    expect(rules.r5DevOnlyModules(g, r5)).toEqual([]);
  });

  test('R5 names a static loopback import, a new diagnostics importer and a lost pinned one', () => {
    const g = graphOf([
      edge('src/serving/serve.js', 'src/serving/loop.js'),
      edge('src/serving/serve.js', 'src/serving/diag.js', 'dynamic'),
    ]);
    expect(rules.format(rules.r5DevOnlyModules(g, r5))).toEqual([
      'R5 src/middleware.js -> src/serving/diag.js (pinned importer no longer imports it)',
      'R5 src/serving/serve.js -> src/serving/diag.js (unexpected importer)',
      'R5 src/serving/serve.js -> src/serving/loop.js (static import of the development loopback)',
    ]);
  });
});

describe('architecture rules: features', () => {
  const units = ['shared', 'page', 'serving', 'audit', 'edge', 'schema', 'cli', 'output', 'bin'];
  const allow = {
    shared: [],
    cli: [],
    output: ['shared'],
    schema: ['shared'],
    page: ['schema', 'shared'],
    edge: ['output', 'shared'],
    serving: ['page', 'shared'],
    audit: ['cli', 'page'],
    bin: ['audit'],
  };

  test('topologicalOrder orders an acyclic table and names a cycle', () => {
    expect(rules.topologicalOrder({ b: ['a'], a: [], c: ['a', 'b'] })).toEqual({
      order: ['a', 'b', 'c'],
    });
    expect(rules.topologicalOrder({ a: ['b'], b: ['c'], c: ['a'] })).toEqual({
      cycle: ['a', 'b', 'c', 'a'],
    });
  });

  test('R6 passes for allowed edges and skips legacy files and type references', () => {
    const g = graphOf([
      edge('src/serving/s.js', 'src/page/p.js'),
      edge('src/page.js', 'src/schema/x.js'),
      edge('src/cli/bin.js', 'src/audit/a.js'),
      edge('src/page/old.js', 'src/audit/a.js'),
      edge('src/shared/h.js', 'src/audit/a.js', 'typeOnly'),
      edge('src/core/c.js', 'src/serving/s.js'),
    ]);
    expect(rules.r6FeatureDag(g, SYNTHETIC, { allow, units, requireUsed: false })).toEqual([]);
  });

  test('R6 names a forbidden edge, an ownerless file, a bad table entry and a cycle', () => {
    const g = graphOf([
      edge('src/page/p.js', 'src/serving/s.js', 'dynamic'),
      edge('src/extra.js', 'src/page/p.js'),
    ]);
    const table = { ...allow, schema: ['shared', 'nope'], shared: ['schema'] };
    expect(
      rules.format(rules.r6FeatureDag(g, SYNTHETIC, { allow: table, units, requireUsed: false })),
    ).toEqual([
      'R6 ALLOW (cycle schema -> shared -> schema)',
      'R6 ALLOW.schema -> nope (not a feature)',
      'R6 src/extra.js (belongs to no feature)',
      'R6 src/page/p.js -> src/serving/s.js (page may not import serving)',
    ]);
  });

  test('R6 in final mode names every unused allowance and every unit without an entry', () => {
    const g = graphOf([edge('src/serving/s.js', 'src/page/p.js')]);
    expect(
      rules.format(
        rules.r6FeatureDag(g, SYNTHETIC, {
          allow: { page: [], serving: ['page', 'shared'], shared: [] },
          units: ['page', 'serving', 'shared', 'edge'],
          requireUsed: true,
        }),
      ),
    ).toEqual([
      'R6 ALLOW -> edge (unit has no entry)',
      'R6 ALLOW.serving -> shared (unused allowance)',
    ]);
  });

  const r7 = {
    feature: 'schema',
    pinned: /** @type {Array<[string, string]>} */ ([['src/schema/a.js', 'src/shared/h.js']]),
  };

  test('R7 passes when schema leaves only through the pinned edge', () => {
    const g = graphOf([
      edge('src/schema/a.js', 'src/shared/h.js'),
      edge('src/schema/a.js', 'src/schema/b.js'),
      edge('src/schema/a.js', 'src/core/legacy.js'),
    ]);
    expect(rules.r7SchemaLeaf(g, SYNTHETIC, r7)).toEqual([]);
  });

  test('R7 names an unpinned edge and a pinned edge that disappeared', () => {
    const g = graphOf([
      edge('src/schema/a.js', 'src/page/p.js'),
      edge('src/schema/a.js', 'src/shared/h.js', 'typeOnly'),
    ]);
    expect(rules.format(rules.r7SchemaLeaf(g, SYNTHETIC, r7))).toEqual([
      'R7 src/schema/a.js -> src/page/p.js (unpinned edge out of the leaf)',
      'R7 src/schema/a.js -> src/shared/h.js (pinned edge no longer exists)',
    ]);
  });

  test('R8 passes for resolved and bare type references, and names an unresolved one', () => {
    const ok = graphOf([
      edge('src/page/a.js', 'src/index.js', 'typeOnly'),
      bare('src/page/a.js', 'astro', 'typeOnly'),
    ]);
    expect(rules.r8TypeRefsResolve(ok)).toEqual([]);
    const broken = graphOf([
      { from: 'src/page/a.js', specifier: '../gone.js', kind: 'typeOnly', to: null },
    ]);
    expect(rules.format(rules.r8TypeRefsResolve(broken))).toEqual([
      'R8 src/page/a.js -> ../gone.js (names no tracked file)',
    ]);
  });

  test('the resolution check names every unresolved run-time specifier', () => {
    const g = graphOf([
      { from: 'src/page/a.js', specifier: './gone.js', kind: 'dynamic', to: null },
      edge('src/page/a.js', 'src/page/b.js'),
    ]);
    expect(rules.format(rules.unresolvedRuntimeRefs(g))).toEqual([
      'resolve src/page/a.js -> ./gone.js (dynamic)',
    ]);
  });

  test('R11 passes for the bin entry, the folder itself and legacy importers', () => {
    const g = graphOf([
      edge('src/cli/bin.js', 'src/audit/cli/audit.js'),
      edge('src/audit/cli/audit.js', 'src/audit/cli/formats/a.js'),
      edge('bin/run.js', 'src/audit/cli/audit.js'),
      edge('src/audit/x.js', 'src/cli/io.js'),
    ]);
    expect(rules.r11CliFolders(g, SYNTHETIC, { bin: 'src/cli/bin.js' })).toEqual([]);
  });

  test('R11 names any other importer of a feature cli/ folder', () => {
    const g = graphOf([
      edge('src/audit/report.js', 'src/audit/cli/audit.js'),
      edge('src/page/cli/x.js', 'src/audit/cli/formats/a.js', 'dynamic'),
    ]);
    expect(rules.format(rules.r11CliFolders(g, SYNTHETIC, { bin: 'src/cli/bin.js' }))).toEqual([
      'R11 src/audit/report.js -> src/audit/cli/audit.js (only the bin entry imports src/audit/cli/)',
      'R11 src/page/cli/x.js -> src/audit/cli/formats/a.js (only the bin entry imports src/audit/cli/)',
    ]);
  });
});

describe('architecture rules: generated code and package', () => {
  const r12 = {
    emitter: 'src/serving/build/plugin.js',
    targets: /** @type {Record<string, rules.Zone>} */ ({
      'src/middleware.js': 'edge',
      'src/serving/node/sink.js': 'node',
    }),
    patternMatches: (/** @type {string} */ _from, /** @type {string} */ pattern) =>
      pattern.includes('schema') ? 2 : 0,
  };

  test('R12 passes for resolved URLs, a matching pattern and the pinned targets', () => {
    const g = {
      ...graphOf([
        edge('src/serving/build/plugin.js', 'src/middleware.js', 'url'),
        edge('src/serving/build/plugin.js', 'src/serving/node/sink.js', 'url'),
      ]),
      facts: { 'src/audit/c.js': { urlPatterns: ['../schema/*.json'] } },
    };
    expect(rules.r12UrlTargets(g, SYNTHETIC, r12)).toEqual([]);
  });

  test('R12 names unresolved and computed URLs, an empty pattern, and drifted generated targets', () => {
    const g = {
      ...graphOf([
        edge('src/serving/build/plugin.js', 'src/middleware.js', 'url'),
        edge('src/serving/build/plugin.js', 'src/serving/extra.js', 'url'),
        { from: 'src/index.js', specifier: './gone.js', kind: 'url', to: null },
      ]),
      facts: { 'src/audit/c.js': { urlPatterns: ['../data/*.json'], urlComputed: ['name'] } },
    };
    const targets = { ...r12.targets, 'src/middleware.js': /** @type {rules.Zone} */ ('node') };
    expect(rules.format(rules.r12UrlTargets(g, SYNTHETIC, { ...r12, targets }))).toEqual([
      'R12 src/audit/c.js -> ../data/*.json (URL pattern matches no tracked file)',
      'R12 src/audit/c.js -> name (URL cannot be resolved statically)',
      'R12 src/index.js -> ./gone.js (URL names no tracked file)',
      'R12 src/serving/build/plugin.js -> src/middleware.js (zone edge, expected node)',
      'R12 src/serving/build/plugin.js -> src/serving/extra.js (unpinned generated-code target)',
      'R12 src/serving/build/plugin.js -> src/serving/node/sink.js (pinned generated-code target not emitted)',
    ]);
  });

  const files = new Set([
    'src/index.js',
    'src/index.d.ts',
    'src/cli/run.js',
    'schema/a.json',
    'README.md',
  ]);
  const tree = {
    tracked: files,
    executable: (/** @type {string} */ path) => path === 'src/cli/run.js',
    read: () => 'Usage: astro-aeo <command>',
  };

  test('R13 passes for existing targets and an executable bin with usage', () => {
    const pkgOk = {
      exports: {
        '.': { types: './src/index.d.ts', default: './src/index.js' },
        './schema.json': './schema/a.json',
      },
      bin: { 'astro-aeo': './src/cli/run.js' },
      files: ['src', 'schema', 'README.md', '!**/*.test.js'],
    };
    expect(rules.r13PackageTargets(pkgOk, tree)).toEqual([]);
  });

  test('R13 names a missing export, a broken bin and a files entry that names nothing', () => {
    const pkgBad = {
      exports: { '.': { types: './src/index.d.ts', default: './src/gone.js' } },
      bin: { 'astro-aeo': './src/index.js' },
      files: ['src', 'cli', '!cli/x.js'],
    };
    expect(rules.format(rules.r13PackageTargets(pkgBad, { ...tree, read: () => '' }))).toEqual([
      'R13 package.json -> cli (files entry names nothing tracked)',
      'R13 package.json -> src/gone.js (exports["."].default is not a tracked file)',
      'R13 package.json -> src/index.js (bin astro-aeo has no Usage: block)',
      'R13 package.json -> src/index.js (bin astro-aeo is not executable)',
    ]);
  });

  test('R9 passes for export targets plus optional files, and names strays, root tests and missing targets', () => {
    const exportTargets = ['src/index.js', 'src/index.d.ts', 'src/page.js'];
    const optional = ['src/README.md', 'src/tsconfig.json'];
    expect(
      rules.r9SrcRoot(
        graphOf(
          [],
          ['src/index.js', 'src/index.d.ts', 'src/page.js', 'src/README.md', 'src/page/x.js'],
        ),
        { exportTargets, optional },
      ),
    ).toEqual([]);
    expect(
      rules.format(
        rules.r9SrcRoot(
          graphOf([], ['src/index.js', 'src/index.d.ts', 'src/stray.js', 'src/x.test.js']),
          { exportTargets, optional },
        ),
      ),
    ).toEqual([
      'R9 src/page.js (export target missing from the src/ root)',
      'R9 src/stray.js (not an export target)',
      'R9 src/x.test.js (test at the src/ root)',
    ]);
  });

  const r10 = {
    features: ['page', 'discovery', 'edge'],
    zoneFolders: ['build', 'runtime', 'cli', 'node', 'components'],
    subAreas: { discovery: ['sitemap'] },
    legacyFolders: ['core', 'lib'],
    nestedEntries: ['src/edge/p.js'],
  };

  test('R10 passes for feature files, zone folders, sub-areas and a declaration beside a nested entry', () => {
    const g = graphOf(
      [],
      [
        'src/index.js',
        'src/page/x.js',
        'src/page/x.test.js',
        'src/page/build/y.js',
        'src/page/A.astro',
        'src/page/README.md',
        'src/discovery/sitemap/build/z.js',
        'src/edge/p.js',
        'src/edge/p.d.ts',
      ],
    );
    expect(rules.r10NoLooseFiles(g, r10)).toEqual([]);
  });

  test('R10 names old folders, loose folders, undeclared subfolders, odd kinds and stray declarations', () => {
    const g = graphOf(
      [],
      [
        'src/core/x.js',
        'src/page/lib/y.js',
        'src/misc/z.js',
        'src/page/misc/w.js',
        'src/page/notes.txt',
        'src/page/q.d.ts',
      ],
    );
    expect(rules.format(rules.r10NoLooseFiles(g, r10))).toEqual([
      'R10 src/core/x.js (core is not a feature)',
      'R10 src/core/x.js (old folder name core)',
      'R10 src/misc/z.js (misc is not a feature)',
      'R10 src/page/lib/y.js (subfolder lib is neither a zone nor a declared sub-area of page)',
      'R10 src/page/misc/w.js (subfolder misc is neither a zone nor a declared sub-area of page)',
      'R10 src/page/notes.txt (file kind not allowed in a feature)',
      'R10 src/page/q.d.ts (declaration beside no nested entry)',
    ]);
  });

  test('R10 forbids an old folder name only at the top of src/; below a feature, sub-areas decide', () => {
    const options = {
      ...r10,
      features: [...r10.features, 'integration'],
      subAreas: { ...r10.subAreas, integration: ['hooks'] },
      legacyFolders: [...r10.legacyFolders, 'hooks'],
    };
    const g = graphOf([], ['src/hooks/x.js', 'src/integration/hooks/x.js', 'src/page/hooks/x.js']);
    expect(rules.format(rules.r10NoLooseFiles(g, options))).toEqual([
      'R10 src/hooks/x.js (hooks is not a feature)',
      'R10 src/hooks/x.js (old folder name hooks)',
      'R10 src/page/hooks/x.js (subfolder hooks is neither a zone nor a declared sub-area of page)',
    ]);
  });
});

describe('architecture rules: legacy table', () => {
  const tracked = new Set(['src/core/a.js', 'src/runtime/x.js', 'src/serving/y.js']);
  const pinned = new Set(['src/serving/x.js', 'src/serving/y.js']);

  test('a live table passes', () => {
    const legacy = {
      zones: {
        'src/core/': /** @type {const} */ ('edge'),
        'src/runtime/x.js': /** @type {const} */ ('edge'),
      },
      renamed: { 'src/runtime/x.js': 'src/serving/x.js' },
    };
    expect(rules.legacyTableIsLive(legacy, tracked, pinned)).toEqual([]);
  });

  test('emptied entries, landed renames and unpinned renames are named', () => {
    const legacy = {
      zones: {
        'src/lib/': /** @type {const} */ ('node'),
        'src/config.js': /** @type {const} */ ('node'),
      },
      renamed: {
        'src/runtime/gone.js': 'src/serving/x.js',
        'src/core/a.js': 'src/serving/y.js',
        'src/runtime/x.js': 'src/other/x.js',
      },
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
