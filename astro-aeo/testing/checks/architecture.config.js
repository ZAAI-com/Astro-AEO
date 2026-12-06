// @ts-check
// Data for the architecture guard (`architecture.test.js`). Rules live in
// `architecture.rules.js`; this file only says what the layout is.
//
// Paths are package-relative with forward slashes. `src/` holds one folder per area
// (`AREAS`), each holding the folders of its features, the entries folder (`ENTRIES`) with
// the files `package.json` exports that sit in no feature folder, and at its root only
// `SRC_ROOT_OPTIONAL`. Every rule applies to the whole tree, including the unused-allowance
// check of R6, R9, R10 and the pins on `ENTRY_OWNERS`. The guard skips those four while this
// file has a `LEGACY` export, and fails if one comes back.

/** @typedef {import('./architecture.rules.js').Zone} Zone */

/**
 * The areas of `src/`, each with the features it groups. A feature sits in
 * `src/<area>/<feature>/`, except a feature that is its own area (listed alone under its own
 * name), which sits in `src/<feature>/`. A folder directly under `src/` is an area or the
 * entries folder; an area folder holds only the folders of its features (R10).
 *
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const AREAS = {
  base: ['shared', 'output', 'cache'],
  graph: ['schema', 'semantic'],
  content: ['page', 'extract', 'renderers', 'markdown', 'corpus'],
  discovery: ['discovery'],
  request: ['serving', 'edge', 'analytics', 'plugins'],
  commands: ['cli', 'audit', 'doctor', 'reports'],
  engine: ['integration', 'config'],
  platforms: ['starlight', 'emdash'],
};

/** The 23 features, in the order of `AREAS`. */
export const FEATURES = Object.values(AREAS).flat();

// Zone rule: a file under `src/` is in the Node zone when its feature is one of
// `NODE_FEATURES`, or a folder below its feature is one of `NODE_SEGMENTS`, or it is one
// of `NODE_ENTRIES`. Everything else under `src/` is edge-safe: it is bundled into consumer
// SSR and edge output and must never reach `node:`.
export const NODE_FEATURES = ['audit', 'cache', 'cli', 'config', 'doctor', 'integration', 'reports'];
export const NODE_SEGMENTS = ['build', 'cli', 'node'];
export const NODE_ENTRIES = ['src/entries/index.js', 'src/entries/emdash.js', 'src/entries/starlight.js'];

/** R9, R10: the one folder of `src/` that is not an area. It holds the export targets that sit in no feature folder. */
export const ENTRIES = 'src/entries/';

/**
 * Entry files and the dependency unit each belongs to. An entry in `src/entries/` belongs
 * to the feature that owns its subpath. The bin entry is a unit of its own (`bin`), apart
 * from the shared CLI helpers in its folder: the helpers import nothing, the entry
 * dispatches to every command, and `audit` uses the helpers, so one `cli` unit would be a
 * cycle. `src/entries/components.js` re-exports `AeoPage` (page), `AeoHead` (semantic)
 * and the JSON-LD components (schema). It is a unit of its own too (`components`): owned
 * by any one of the three it would either close a cycle or let that whole feature import
 * the others.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const ENTRY_OWNERS = {
  'src/entries/index.js': 'integration',
  'src/entries/page.js': 'page',
  'src/entries/content.js': 'page',
  'src/entries/extract.js': 'extract',
  'src/entries/schema.js': 'schema',
  'src/entries/components.js': 'components',
  'src/entries/middleware.js': 'serving',
  'src/entries/mdx.js': 'renderers',
  'src/entries/defuddle.js': 'renderers',
  'src/entries/analytics.js': 'analytics',
  'src/entries/edge.js': 'edge',
  'src/entries/starlight.js': 'starlight',
  'src/entries/emdash.js': 'emdash',
  'src/commands/cli/astro-aeo.js': 'bin',
};

/**
 * R6: the features each unit may import at run time (type references are exempt). Listed
 * in a topological order: a unit names only units above it. Exactly sufficient for the
 * graph of the feature layout, which was computed by projecting the 2.0.1 import graph
 * through the move map.
 *
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const ALLOW = {
  shared: [],
  cli: [],
  cache: ['shared'],
  extract: ['shared'],
  output: ['shared'],
  schema: ['shared'],
  renderers: ['extract', 'shared'],
  page: ['cache', 'extract', 'renderers', 'schema', 'shared'],
  semantic: ['schema', 'shared'],
  components: ['page', 'schema', 'semantic'],
  markdown: ['page', 'shared'],
  corpus: ['cache', 'markdown', 'page', 'shared'],
  discovery: ['cache', 'output', 'shared'],
  edge: ['output', 'shared'],
  plugins: ['output', 'page', 'schema', 'shared'],
  serving: ['corpus', 'discovery', 'extract', 'markdown', 'output', 'page', 'plugins', 'renderers', 'semantic', 'shared'],
  analytics: ['corpus', 'discovery', 'page', 'serving', 'shared'],
  audit: ['cache', 'cli', 'corpus', 'discovery', 'markdown', 'output', 'page', 'schema', 'shared'],
  reports: ['cache', 'cli', 'corpus', 'output', 'page', 'shared'],
  doctor: ['audit', 'cache', 'edge', 'output', 'shared'],
  bin: ['audit', 'discovery', 'doctor', 'reports', 'shared'],
  config: ['discovery', 'extract', 'output', 'page', 'shared'],
  integration: ['analytics', 'audit', 'cache', 'config', 'corpus', 'discovery', 'edge', 'markdown', 'output', 'page', 'plugins', 'renderers', 'semantic', 'serving', 'shared'],
  starlight: ['config', 'integration', 'page', 'schema', 'shared'],
  emdash: ['config', 'integration', 'page'],
};

/**
 * R15: the areas each area may import at run time (type references are exempt). Listed in
 * a topological order: an area names only areas above it. Exactly sufficient for the real
 * graph: the table is the feature table `ALLOW` projected through `AREAS`. Entry files count
 * as the area of their owner feature; the units of their own (`components`, `bin`) are not
 * sources here, and an import of one counts by its file's location (`bin` is in `commands`).
 *
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const AREA_ALLOW = {
  base: [],
  graph: ['base'],
  content: ['base', 'graph'],
  discovery: ['base'],
  request: ['base', 'content', 'discovery', 'graph'],
  commands: ['base', 'content', 'discovery', 'graph', 'request'],
  engine: ['base', 'commands', 'content', 'discovery', 'graph', 'request'],
  platforms: ['base', 'content', 'engine', 'graph'],
};

/**
 * R7: the only run-time edges from `schema` to another feature, so the schema code can
 * become a package of its own with one helper copied.
 *
 * @type {ReadonlyArray<readonly [string, string]>}
 */
export const SCHEMA_EDGES = [['src/graph/schema/json.js', 'src/base/shared/html/canonical.js']];

/** R3: bare imports allowed anywhere in the edge-safe zone. */
export const BARE_ALLOW = [/^turndown$/, /^linkedom\/worker$/, /^astro:/, /^astro-aeo:/, /^virtual:astro-aeo\//];

/**
 * R3: bare imports allowed in one edge-safe file: each optional renderer entry loads its
 * own peer.
 *
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const BARE_ALLOW_PER_FILE = {
  'src/entries/mdx.js': ['@mdx-js/mdx'],
  'src/entries/defuddle.js': ['defuddle'],
};

/** R4: the static edge provider entries and the handler their closures must share. */
export const EDGE_PROVIDERS = ['src/request/edge/cloudflare.js', 'src/request/edge/netlify.js', 'src/request/edge/vercel.js'];
export const EDGE_HANDLER = 'src/request/edge/runtime/handler.js';
/** R4: a provider closure has fewer files than this (an edge bundle pays for each on every cold start). */
export const EDGE_CLOSURE_LIMIT = 12;
/** R4: the features a provider closure may reach. */
export const EDGE_CLOSURE_FEATURES = ['edge', 'output', 'shared'];
/** R4: modules no provider closure may reach in either layout: development-only code and any middleware. */
export const EDGE_BANNED = /(?:^|\/)(?:dev-loopback|rewrite-diagnostics)\.js$|middleware\.js$/;

/** R5: the development loopback (no static importer) and rewrite diagnostics (pinned importers). */
export const DEV_LOOPBACK = 'src/request/serving/dev-loopback.js';
export const REWRITE_DIAGNOSTICS = 'src/request/serving/rewrite-diagnostics.js';
export const REWRITE_DIAGNOSTICS_IMPORTERS = ['src/request/serving/artifact-handlers.js', 'src/request/serving/html-fetcher.js', 'src/request/serving/page-handlers.js', 'src/request/serving/request-facts.js'];

/** Floors: the middleware entry's closure must reach this module. */
export const MIDDLEWARE = 'src/entries/middleware.js';
export const MIDDLEWARE_REACHES = 'src/content/extract/extractor.js';

/**
 * R12: the analytics plugin emits a middleware module that imports shipped modules by
 * absolute path. Its targets, with the zone each must have.
 *
 * @type {{ emitter: string, targets: Readonly<Record<string, Zone>> }}
 */
export const GENERATED = {
  emitter: 'src/request/analytics/build/analytics-plugin.js',
  targets: {
    'src/entries/middleware.js': 'edge',
    'src/request/serving/runtime-config.js': 'edge',
    'src/request/analytics/analytics-middleware.js': 'edge',
    'src/request/analytics/delivery.js': 'edge',
    'src/request/analytics/node/jsonl-sink.js': 'node',
  },
};

/**
 * Floors, so a collector that finds nothing cannot pass. After the function and file
 * splits the real tree has 291 files, 817 run-time edges, a 101-file middleware closure
 * and 153 edge-safe files. Raise a floor when the tree grows; lower one only when code
 * was removed on purpose.
 */
export const FLOORS = { files: 280, runtimeEdges: 780, middlewareClosure: 95, edgeSafe: 145 };

/** R10: subfolder names any feature may use. */
export const ZONE_FOLDERS = ['build', 'runtime', 'cli', 'node', 'components'];

/**
 * R10: further subfolder names, per feature.
 *
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const SUB_AREAS = {
  shared: ['html', 'http'],
  audit: ['formats'],
  corpus: ['rag', 'versions'],
  discovery: ['indexnow', 'sitemap'],
  doctor: ['fix'],
  integration: ['build-stages', 'hooks'],
  serving: ['serve'],
};

/** R10: top-level folders of the old layout, which must not come back as `src/<name>/`. */
export const LEGACY_FOLDERS = ['core', 'lib', 'hooks', 'generators', 'sources', 'virtual', 'server', 'adapters'];

/** R9: the only files the `src/` root may hold. */
export const SRC_ROOT_OPTIONAL = ['src/README.md', 'src/tsconfig.json'];
