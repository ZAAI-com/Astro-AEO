// @ts-check
// Data for the architecture guard (`architecture.test.js`). Rules live in
// `architecture.rules.js`; this file only says what the layout is.
//
// Paths are package-relative with forward slashes. Every path named here is a path of the
// feature layout. While `src/` moves from layers to features, `LEGACY` (at the bottom) says
// how the old layout maps onto it:
//
// - `LEGACY.zones` classifies paths that are still in an old place. A key ending in `/` is
//   a folder prefix, any other key is one exact file; the longest matching key wins, so an
//   exact file overrides its folder. A path matched here is outside the feature layout:
//   the zone rules (R1 to R5, R12, R14) apply to it with the zone given here, the feature
//   rules (R6, R7, R11) skip it. Each entry gives the zone its files have in the feature
//   layout, so a move never changes a file's zone.
// - `LEGACY.renamed` maps the old path of a module this file pins (by its new path) to that
//   new path, so a pin finds the module before and after its move.
//
// Both tables clean themselves: an entry whose old path no longer exists fails the guard,
// so each move commit deletes the entries it empties. When both tables are empty (or the
// `LEGACY` export is deleted), the guard switches to final mode and also enforces the
// unused-allowance check of R6, R9, R10 and the pins on `ENTRY_OWNERS`.

/** @typedef {import('./architecture.rules.js').Zone} Zone */

/** The 23 feature folders of `src/`. */
export const FEATURES = [
  'shared', 'cli', 'schema', 'extract', 'output', 'cache', 'renderers', 'page', 'semantic',
  'discovery', 'edge', 'markdown', 'plugins', 'config', 'corpus', 'serving', 'audit',
  'reports', 'analytics', 'doctor', 'integration', 'starlight', 'emdash',
];

// Zone rule: a file under `src/` is in the Node zone when its feature is one of
// `NODE_FEATURES`, or a folder below its feature is one of `NODE_SEGMENTS`, or it is one
// of `NODE_ENTRIES`. Everything else under `src/` is edge-safe: it is bundled into consumer
// SSR and edge output and must never reach `node:`.
export const NODE_FEATURES = ['audit', 'cache', 'cli', 'config', 'doctor', 'integration', 'reports'];
export const NODE_SEGMENTS = ['build', 'cli', 'node'];
export const NODE_ENTRIES = ['src/index.js', 'src/emdash.js', 'src/starlight.js'];

/**
 * Entry files and the dependency unit each belongs to. A `src/` root entry belongs to the
 * feature that owns its subpath. The bin entry is a unit of its own (`bin`), apart from
 * the shared CLI helpers in its folder: the helpers import nothing, the entry dispatches
 * to every command, and `audit` uses the helpers, so one `cli` unit would be a cycle.
 * `src/components.js` re-exports `AeoPage` (page), `AeoHead` (semantic) and the JSON-LD
 * components (schema). It is a unit of its own too (`components`): owned by any one of
 * the three it would either close a cycle or let that whole feature import the others.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const ENTRY_OWNERS = {
  'src/index.js': 'integration',
  'src/page.js': 'page',
  'src/content.js': 'page',
  'src/extract.js': 'extract',
  'src/schema.js': 'schema',
  'src/components.js': 'components',
  'src/middleware.js': 'serving',
  'src/mdx.js': 'renderers',
  'src/defuddle.js': 'renderers',
  'src/analytics.js': 'analytics',
  'src/edge.js': 'edge',
  'src/starlight.js': 'starlight',
  'src/emdash.js': 'emdash',
  'src/cli/astro-aeo.js': 'bin',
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
  integration: [
    'analytics', 'audit', 'cache', 'config', 'corpus', 'discovery', 'edge', 'markdown', 'output',
    'page', 'plugins', 'renderers', 'semantic', 'serving', 'shared',
  ],
  starlight: ['config', 'integration', 'page', 'schema', 'shared'],
  emdash: ['config', 'integration', 'page'],
};

/**
 * R7: the only run-time edges from `schema` to another feature, so the schema code can
 * become a package of its own with one helper copied.
 *
 * @type {ReadonlyArray<readonly [string, string]>}
 */
export const SCHEMA_EDGES = [['src/schema.js', 'src/shared/html/canonical.js']];

/** R3: bare imports allowed anywhere in the edge-safe zone. */
export const BARE_ALLOW = [/^turndown$/, /^linkedom\/worker$/, /^astro:/, /^astro-aeo:/, /^virtual:astro-aeo\//];

/**
 * R3: bare imports allowed in one edge-safe file: each optional renderer entry loads its
 * own peer.
 *
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const BARE_ALLOW_PER_FILE = {
  'src/mdx.js': ['@mdx-js/mdx'],
  'src/defuddle.js': ['defuddle'],
};

/** R4: the static edge provider entries and the handler their closures must share. */
export const EDGE_PROVIDERS = ['src/edge/cloudflare.js', 'src/edge/netlify.js', 'src/edge/vercel.js'];
export const EDGE_HANDLER = 'src/edge/runtime/handler.js';
/** R4: a provider closure has fewer files than this (an edge bundle pays for each on every cold start). */
export const EDGE_CLOSURE_LIMIT = 12;
/** R4: the features a provider closure may reach. */
export const EDGE_CLOSURE_FEATURES = ['edge', 'output', 'shared'];
/** R4: modules no provider closure may reach in either layout: development-only code and any middleware. */
export const EDGE_BANNED = /(?:^|\/)(?:dev-loopback|rewrite-diagnostics)\.js$|middleware\.js$/;

/** R5: the development loopback (no static importer) and rewrite diagnostics (pinned importers). */
export const DEV_LOOPBACK = 'src/serving/dev-loopback.js';
export const REWRITE_DIAGNOSTICS = 'src/serving/rewrite-diagnostics.js';
export const REWRITE_DIAGNOSTICS_IMPORTERS = ['src/middleware.js'];

/** Floors: the middleware entry's closure must reach this module. */
export const MIDDLEWARE = 'src/middleware.js';
export const MIDDLEWARE_REACHES = 'src/extract/extractor.js';

/**
 * R12: the analytics plugin emits a middleware module that imports shipped modules by
 * absolute path. Its targets, with the zone each must have.
 *
 * @type {{ emitter: string, targets: Readonly<Record<string, Zone>> }}
 */
export const GENERATED = {
  emitter: 'src/analytics/build/analytics-plugin.js',
  targets: {
    'src/middleware.js': 'edge',
    'src/serving/runtime-config.js': 'edge',
    'src/analytics/analytics-middleware.js': 'edge',
    'src/analytics/delivery.js': 'edge',
    'src/analytics/node/jsonl-sink.js': 'node',
  },
};

/**
 * Floors, so a collector that finds nothing cannot pass. The real tree has about 220
 * files, 550 run-time edges, a 59-file middleware closure and 111 edge-safe files.
 */
export const FLOORS = { files: 180, runtimeEdges: 500, middlewareClosure: 30, edgeSafe: 100 };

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
};

/** R10: folder names of the old layout, which must not exist anywhere under `src/`. */
export const LEGACY_FOLDERS = ['core', 'lib', 'hooks', 'generators', 'sources', 'virtual', 'server', 'adapters'];

/** R9: files the `src/` root may hold besides export targets. */
export const SRC_ROOT_OPTIONAL = ['src/README.md', 'src/tsconfig.json'];

/**
 * Temporary: the old layout. See the top of this file. Delete entries as the move commits
 * empty them; delete the whole export to switch the guard to final mode.
 *
 * @type {{ zones: Readonly<Record<string, Zone>>, renamed: Readonly<Record<string, string>> }}
 */
export const LEGACY = {
  zones: {
    // Edge-safe in the old boundary test.
    'src/core/': 'edge',
    'src/runtime/': 'edge',
    'src/lib/errors.js': 'edge',
    'src/lib/serialize-jsonld.js': 'edge',
    // Edge-safe in the feature layout and already clean, so checked from now on.
    'src/lib/object-path.js': 'edge', // to shared/
    'src/lib/entity-id.js': 'edge', // to schema/
    'src/adapters/': 'edge', // to src/mdx.js and src/defuddle.js
    'cli/accept-contract.js': 'edge', // to shared/http/
    'components/': 'edge', // to schema/components/, page/, semantic/ and src/components.js
    // Node zone in both layouts.
    'src/build/': 'node',
    'src/lib/': 'node',
    'src/generators/': 'node',
    'src/hooks/': 'node',
    'src/sources/': 'node',
    'src/virtual/': 'node',
    'src/server/': 'node',
    'src/plugins/dispatcher.js': 'node', // to plugins/build/; src/plugins/ itself is a feature
    'src/plugins/runtime-modules.js': 'node', // to plugins/build/
    'src/config.js': 'node', // to config/
    'cli/': 'node',
    'bin/': 'node',
  },
  renamed: {
    'src/adapters/mdx.js': 'src/mdx.js',
    'src/adapters/defuddle.js': 'src/defuddle.js',
    'src/core/canonical.js': 'src/shared/html/canonical.js',
    'src/core/extract/index.js': 'src/extract/extractor.js',
    'src/runtime/edge/handler.js': 'src/edge/runtime/handler.js',
    'src/runtime/dev-loopback.js': 'src/serving/dev-loopback.js',
    'src/runtime/rewrite-diagnostics.js': 'src/serving/rewrite-diagnostics.js',
    'src/runtime/middleware.js': 'src/middleware.js',
    'src/runtime/config.js': 'src/serving/runtime-config.js',
    'src/runtime/analytics/middleware.js': 'src/analytics/analytics-middleware.js',
    'src/runtime/analytics/delivery.js': 'src/analytics/delivery.js',
    'src/build/analytics.js': 'src/analytics/build/analytics-plugin.js',
    'src/server/analytics-node.js': 'src/analytics/node/jsonl-sink.js',
  },
};
