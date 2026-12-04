// @ts-check
// The rules of the architecture guard as pure functions. Each one takes the scanned
// files and the references between them (plus the configuration it needs) and returns
// the offenders, so `architecture.test.js` runs them on the real tree and on small
// synthetic graphs alike. Nothing in this module reads the filesystem.
//
// Paths are package-relative with forward slashes (`src/shared/match.js`). A reference
// (`Ref`) is one specifier of one file: `to` is the tracked file a relative specifier
// names, `null` when it names none, and `undefined` for a bare specifier.

/** @typedef {'edge' | 'node'} Zone */
/** @typedef {'static' | 'dynamic' | 'typeOnly' | 'url'} RefKind */

/**
 * @typedef {object} Ref
 * @property {string} from
 * @property {string} specifier As written.
 * @property {RefKind} kind
 * @property {string | null | undefined} [to]
 */

/**
 * @typedef {object} FileFacts What the parser saw in one file besides its references.
 * @property {string[]} [computedImports] Source text of each `import(<non-literal>)`.
 * @property {string[]} [evaluators] `eval(...)`, `Function(...)` or `new Function(...)`.
 * @property {string[]} [urlPatterns] Computed `new URL()` inputs with a leading literal.
 * @property {string[]} [urlComputed] Computed `new URL()` inputs with no leading literal.
 */

/**
 * @typedef {object} Graph
 * @property {string[]} files Production files, every kind (`.js`, `.astro`, `.d.ts`, ...).
 * @property {Ref[]} refs
 * @property {Record<string, FileFacts>} [facts]
 */

/**
 * @typedef {object} Offender
 * @property {string} rule
 * @property {string} file
 * @property {string} [target]
 * @property {string} [detail]
 */

/**
 * @typedef {object} LayoutConfig
 * @property {readonly string[]} features
 * @property {readonly string[]} nodeFeatures Features wholly in the Node zone.
 * @property {readonly string[]} nodeSegments Folder names below a feature that are Node.
 * @property {readonly string[]} nodeEntries `src/` root files in the Node zone.
 * @property {Readonly<Record<string, string>>} entryOwners Entry file to the dependency unit
 *   it belongs to: a feature for a `src/` root entry, or a unit of its own (the bin entry).
 * @property {Readonly<Record<string, Zone>>} [legacyZones] See `LEGACY.zones`.
 */

/**
 * @typedef {object} Layout
 * @property {(path: string) => Zone | undefined} zoneOf `undefined` outside `src/` and the
 *   legacy table.
 * @property {(path: string) => string | undefined} featureOf `undefined` for a legacy path.
 * @property {(path: string) => string | undefined} legacyKey The `LEGACY.zones` key that
 *   classifies `path`, if any.
 */

/** Kinds that exist at run time. Type references are checked for resolution only. */
export const RUNTIME_KINDS = /** @type {const} */ (['static', 'dynamic', 'url']);

const SOURCE = /\.(?:[cm]?js|astro)$/;
const DECLARATION = /\.d\.[cm]?ts$/;

/** @param {Ref} ref */
const isRuntime = (ref) => /** @type {readonly string[]} */ (RUNTIME_KINDS).includes(ref.kind);

/** @param {string} path A parsed source file (not a declaration). */
export const isSource = (path) => SOURCE.test(path) && !DECLARATION.test(path);

/**
 * @param {LayoutConfig} config
 * @returns {Layout}
 */
export function createLayout(config) {
  const legacy = config.legacyZones ?? {};
  // Longest key first, so an exact file beats the folder that holds it.
  const keys = Object.keys(legacy).sort((a, b) => b.length - a.length);

  /** @param {string} path */
  function legacyKey(path) {
    return keys.find((key) => (key.endsWith('/') ? path.startsWith(key) : path === key));
  }

  /** @param {string} path */
  function zoneOf(path) {
    const key = legacyKey(path);
    if (key !== undefined) return legacy[key];
    if (!path.startsWith('src/')) return undefined;
    const segments = path.slice('src/'.length).split('/');
    if (segments.length === 1) return config.nodeEntries.includes(path) ? 'node' : 'edge';
    if (config.nodeFeatures.includes(segments[0])) return 'node';
    return segments.slice(1, -1).some((segment) => config.nodeSegments.includes(segment))
      ? 'node'
      : 'edge';
  }

  /** @param {string} path */
  function featureOf(path) {
    if (legacyKey(path) !== undefined || !path.startsWith('src/')) return undefined;
    if (Object.hasOwn(config.entryOwners, path)) return config.entryOwners[path];
    const segments = path.slice('src/'.length).split('/');
    if (segments.length === 1) return undefined;
    return config.features.includes(segments[0]) ? segments[0] : undefined;
  }

  return { zoneOf, featureOf, legacyKey };
}

/**
 * Sorted, printable offender lines, so a failing assertion reads as a list.
 *
 * @param {Offender[]} offenders
 */
export function format(offenders) {
  return offenders
    .map(
      ({ rule, file, target, detail }) =>
        `${rule} ${file}${target === undefined ? '' : ` -> ${target}`}${detail === undefined ? '' : ` (${detail})`}`,
    )
    .sort();
}

/**
 * @param {Graph} graph
 * @param {Layout} layout
 */
function edgeSafeSources(graph, layout) {
  return new Set(graph.files.filter((file) => isSource(file) && layout.zoneOf(file) === 'edge'));
}

/**
 * @param {string} specifier
 * @param {ReadonlySet<string>} builtins Bare Node builtin names (`fs`, `path`, ...).
 */
export function isNodeBuiltin(specifier, builtins) {
  return (
    specifier.startsWith('node:') ||
    builtins.has(specifier) ||
    builtins.has(specifier.split('/')[0])
  );
}

/**
 * R1: no `node:` or bare builtin reference in an edge-safe file. Type references count
 * too, as they did in the regex this replaces.
 *
 * @param {Graph} graph
 * @param {Layout} layout
 * @param {ReadonlySet<string>} builtins
 * @returns {Offender[]}
 */
export function r1NoNodeInEdge(graph, layout, builtins) {
  const edge = edgeSafeSources(graph, layout);
  return graph.refs
    .filter(
      (ref) =>
        edge.has(ref.from) &&
        ref.to === undefined &&
        ref.kind !== 'url' &&
        isNodeBuiltin(ref.specifier, builtins),
    )
    .map((ref) => ({ rule: 'R1', file: ref.from, target: ref.specifier, detail: ref.kind }));
}

/**
 * R2: an edge-safe file reaches only edge-safe files at run time.
 *
 * @param {Graph} graph
 * @param {Layout} layout
 * @returns {Offender[]}
 */
export function r2EdgeImportsEdge(graph, layout) {
  const edge = edgeSafeSources(graph, layout);
  return graph.refs
    .filter(
      (ref) =>
        edge.has(ref.from) &&
        isRuntime(ref) &&
        typeof ref.to === 'string' &&
        layout.zoneOf(ref.to) !== 'edge',
    )
    .map((ref) => ({
      rule: 'R2',
      file: ref.from,
      target: /** @type {string} */ (ref.to),
      detail: `${ref.kind}, ${layout.zoneOf(/** @type {string} */ (ref.to)) ?? 'unzoned'}`,
    }));
}

/**
 * R3: bare runtime imports in the edge-safe zone come from the allowlist; `yaml` is
 * imported by exactly one production file, dynamically.
 *
 * @param {Graph} graph
 * @param {Layout} layout
 * @param {{ allow: readonly RegExp[], perFile: Readonly<Record<string, readonly string[]>>, builtins: ReadonlySet<string> }} options
 *   `perFile` is keyed by current paths.
 * @returns {Offender[]}
 */
export function r3BareImports(graph, layout, options) {
  const edge = edgeSafeSources(graph, layout);
  /** @type {Offender[]} */
  const offenders = [];
  for (const ref of graph.refs) {
    if (
      !edge.has(ref.from) ||
      ref.to !== undefined ||
      (ref.kind !== 'static' && ref.kind !== 'dynamic')
    )
      continue;
    if (isNodeBuiltin(ref.specifier, options.builtins)) continue; // R1 reports it.
    if (options.allow.some((pattern) => pattern.test(ref.specifier))) continue;
    if ((options.perFile[ref.from] ?? []).includes(ref.specifier)) continue;
    offenders.push({ rule: 'R3', file: ref.from, target: ref.specifier, detail: ref.kind });
  }
  const yaml = graph.refs.filter(
    (ref) =>
      ref.to === undefined &&
      ref.specifier === 'yaml' &&
      (ref.kind === 'static' || ref.kind === 'dynamic'),
  );
  const yamlFiles = [...new Set(yaml.map((ref) => ref.from))];
  for (const ref of yaml) {
    if (ref.kind !== 'dynamic')
      offenders.push({
        rule: 'R3',
        file: ref.from,
        target: 'yaml',
        detail: 'yaml must be a dynamic import',
      });
  }
  if (yamlFiles.length !== 1) {
    offenders.push({
      rule: 'R3',
      file: yamlFiles.join(', ') || '(none)',
      target: 'yaml',
      detail: `imported by ${yamlFiles.length} files, expected exactly 1`,
    });
  }
  return offenders;
}

/**
 * The files `entry` reaches at run time, entry included, in visit order.
 *
 * @param {Graph} graph
 * @param {string} entry
 * @returns {string[]}
 */
export function runtimeClosure(graph, entry) {
  /** @type {Map<string, string[]>} */
  const out = new Map();
  for (const ref of graph.refs) {
    if (!isRuntime(ref) || typeof ref.to !== 'string') continue;
    out.set(ref.from, [...(out.get(ref.from) ?? []), ref.to]);
  }
  const seen = new Set([entry]);
  const queue = [entry];
  for (let index = 0; index < queue.length; index += 1) {
    for (const next of out.get(queue[index]) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return queue;
}

/**
 * R4: an edge provider's closure holds the shared handler, stays small, holds no Node-zone
 * or banned file, and (for files in the feature layout) stays within the allowed features.
 *
 * @param {Graph} graph
 * @param {Layout} layout
 * @param {{ providers: readonly string[], handler: string, maxFiles: number, banned: RegExp, bannedFiles: readonly string[], features: readonly string[] }} options
 *   Paths are current paths. A closure must have fewer than `maxFiles` files.
 * @returns {Offender[]}
 */
export function r4EdgeProviders(graph, layout, options) {
  /** @type {Offender[]} */
  const offenders = [];
  const tracked = new Set(graph.files);
  for (const provider of options.providers) {
    if (!tracked.has(provider)) {
      offenders.push({
        rule: 'R4',
        file: provider,
        detail: 'provider entry is not a tracked file',
      });
      continue;
    }
    const closure = runtimeClosure(graph, provider);
    if (!closure.includes(options.handler))
      offenders.push({
        rule: 'R4',
        file: provider,
        target: options.handler,
        detail: 'closure misses the edge handler',
      });
    if (closure.length >= options.maxFiles)
      offenders.push({
        rule: 'R4',
        file: provider,
        detail: `closure has ${closure.length} files, limit is fewer than ${options.maxFiles}`,
      });
    for (const file of closure) {
      const feature = layout.featureOf(file);
      if (layout.zoneOf(file) !== 'edge')
        offenders.push({ rule: 'R4', file: provider, target: file, detail: 'not edge-safe' });
      else if (options.banned.test(file) || options.bannedFiles.includes(file))
        offenders.push({ rule: 'R4', file: provider, target: file, detail: 'banned module' });
      else if (feature !== undefined && !options.features.includes(feature))
        offenders.push({ rule: 'R4', file: provider, target: file, detail: `feature ${feature}` });
    }
  }
  return offenders;
}

/**
 * R5: the development loopback has no static importer; rewrite diagnostics has exactly
 * the pinned runtime importers.
 *
 * @param {Graph} graph
 * @param {{ devLoopback: string, rewriteDiagnostics: string, rewriteImporters: readonly string[] }} options
 *   Current paths.
 * @returns {Offender[]}
 */
export function r5DevOnlyModules(graph, options) {
  /** @type {Offender[]} */
  const offenders = [];
  const tracked = new Set(graph.files);
  for (const file of [options.devLoopback, options.rewriteDiagnostics]) {
    if (!tracked.has(file))
      offenders.push({ rule: 'R5', file, detail: 'pinned module is not a tracked file' });
  }
  for (const ref of graph.refs) {
    if (ref.to === options.devLoopback && ref.kind === 'static') {
      offenders.push({
        rule: 'R5',
        file: ref.from,
        target: ref.to,
        detail: 'static import of the development loopback',
      });
    }
  }
  const importers = new Set(
    graph.refs
      .filter((ref) => ref.to === options.rewriteDiagnostics && isRuntime(ref))
      .map((ref) => ref.from),
  );
  for (const file of importers) {
    if (!options.rewriteImporters.includes(file))
      offenders.push({
        rule: 'R5',
        file,
        target: options.rewriteDiagnostics,
        detail: 'unexpected importer',
      });
  }
  for (const file of options.rewriteImporters) {
    if (!importers.has(file))
      offenders.push({
        rule: 'R5',
        file,
        target: options.rewriteDiagnostics,
        detail: 'pinned importer no longer imports it',
      });
  }
  return offenders;
}

/**
 * Feature-level runtime edges between two files that are both in the feature layout.
 *
 * @param {Graph} graph
 * @param {Layout} layout
 * @returns {Array<{ ref: Ref, from: string, to: string }>}
 */
export function featureEdges(graph, layout) {
  /** @type {Array<{ ref: Ref, from: string, to: string }>} */
  const edges = [];
  for (const ref of graph.refs) {
    if (!isRuntime(ref) || typeof ref.to !== 'string') continue;
    const from = layout.featureOf(ref.from);
    const to = layout.featureOf(ref.to);
    if (from === undefined || to === undefined || from === to) continue;
    edges.push({ ref, from, to });
  }
  return edges;
}

/**
 * A topological order of `allow` (a feature comes after everything it may import), or the
 * first cycle found.
 *
 * @param {Readonly<Record<string, readonly string[]>>} allow
 * @returns {{ order: string[], cycle?: undefined } | { order?: undefined, cycle: string[] }}
 */
export function topologicalOrder(allow) {
  /** @type {string[]} */
  const order = [];
  /** @type {Map<string, 'open' | 'done'>} */
  const state = new Map();
  /** @type {string[]} */
  const stack = [];
  /**
   * @param {string} feature
   * @returns {string[] | undefined}
   */
  function visit(feature) {
    const seen = state.get(feature);
    if (seen === 'done') return undefined;
    if (seen === 'open') return [...stack.slice(stack.indexOf(feature)), feature];
    state.set(feature, 'open');
    stack.push(feature);
    for (const next of [...(allow[feature] ?? [])].sort()) {
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(feature, 'done');
    order.push(feature);
    return undefined;
  }
  for (const feature of Object.keys(allow).sort()) {
    const cycle = visit(feature);
    if (cycle) return { cycle };
  }
  return { order };
}

/**
 * R6: every runtime edge between two features is allowed, the allow table names only
 * features and is acyclic, and (with `requireUsed`) every allowed pair is used. Every
 * feature-layout source file must belong to a feature.
 *
 * @param {Graph} graph
 * @param {Layout} layout
 * @param {{ allow: Readonly<Record<string, readonly string[]>>, units: readonly string[], requireUsed: boolean }} options
 *   `units`: the features plus the units of their own that entries declare.
 * @returns {Offender[]}
 */
export function r6FeatureDag(graph, layout, options) {
  /** @type {Offender[]} */
  const offenders = [];
  for (const unit of options.units) {
    if (!Object.hasOwn(options.allow, unit))
      offenders.push({ rule: 'R6', file: 'ALLOW', target: unit, detail: 'unit has no entry' });
  }
  for (const [feature, targets] of Object.entries(options.allow)) {
    for (const name of [feature, ...targets]) {
      if (!options.units.includes(name))
        offenders.push({
          rule: 'R6',
          file: `ALLOW.${feature}`,
          target: name,
          detail: 'not a feature',
        });
    }
    if (targets.includes(feature))
      offenders.push({
        rule: 'R6',
        file: `ALLOW.${feature}`,
        target: feature,
        detail: 'a feature never needs itself',
      });
  }
  const sorted = topologicalOrder(options.allow);
  if (sorted.cycle)
    offenders.push({ rule: 'R6', file: 'ALLOW', detail: `cycle ${sorted.cycle.join(' -> ')}` });
  for (const file of graph.files) {
    if (
      isSource(file) &&
      layout.zoneOf(file) !== undefined &&
      layout.legacyKey(file) === undefined &&
      layout.featureOf(file) === undefined
    ) {
      offenders.push({ rule: 'R6', file, detail: 'belongs to no feature' });
    }
  }
  /** @type {Set<string>} */
  const used = new Set();
  for (const { ref, from, to } of featureEdges(graph, layout)) {
    used.add(`${from}>${to}`);
    if (!(options.allow[from] ?? []).includes(to)) {
      offenders.push({
        rule: 'R6',
        file: /** @type {string} */ (ref.from),
        target: /** @type {string} */ (ref.to),
        detail: `${from} may not import ${to}`,
      });
    }
  }
  if (options.requireUsed) {
    for (const [from, targets] of Object.entries(options.allow)) {
      for (const to of targets) {
        if (!used.has(`${from}>${to}`))
          offenders.push({
            rule: 'R6',
            file: `ALLOW.${from}`,
            target: to,
            detail: 'unused allowance',
          });
      }
    }
  }
  return offenders;
}

/**
 * R7: the runtime edges leaving the `schema` feature (its folder and the root entries it
 * owns) for another feature are exactly the pinned file pairs. Pairs are current paths; a
 * pinned pair must exist as an edge.
 *
 * @param {Graph} graph
 * @param {Layout} layout
 * @param {{ feature: string, pinned: ReadonlyArray<readonly [string, string]> }} options
 * @returns {Offender[]}
 */
export function r7SchemaLeaf(graph, layout, options) {
  /** @type {Offender[]} */
  const offenders = [];
  const pinned = new Set(options.pinned.map(([from, to]) => `${from}>${to}`));
  for (const { ref, from } of featureEdges(graph, layout)) {
    if (from !== options.feature) continue;
    if (!pinned.has(`${ref.from}>${ref.to}`))
      offenders.push({
        rule: 'R7',
        file: ref.from,
        target: /** @type {string} */ (ref.to),
        detail: 'unpinned edge out of the leaf',
      });
  }
  const existing = new Set(
    graph.refs.filter((ref) => isRuntime(ref)).map((ref) => `${ref.from}>${ref.to}`),
  );
  for (const [from, to] of options.pinned) {
    if (!existing.has(`${from}>${to}`))
      offenders.push({
        rule: 'R7',
        file: from,
        target: to,
        detail: 'pinned edge no longer exists',
      });
  }
  return offenders;
}

/**
 * R8: a relative type reference names a tracked file. (Type references are exempt from
 * R6 because `featureEdges` follows run-time kinds only.)
 *
 * @param {Graph} graph
 * @returns {Offender[]}
 */
export function r8TypeRefsResolve(graph) {
  return graph.refs
    .filter((ref) => ref.kind === 'typeOnly' && ref.to === null)
    .map((ref) => ({
      rule: 'R8',
      file: ref.from,
      target: ref.specifier,
      detail: 'names no tracked file',
    }));
}

/**
 * Honesty check: every relative run-time specifier names a tracked file.
 *
 * @param {Graph} graph
 * @returns {Offender[]}
 */
export function unresolvedRuntimeRefs(graph) {
  return graph.refs
    .filter((ref) => isRuntime(ref) && ref.to === null)
    .map((ref) => ({ rule: 'resolve', file: ref.from, target: ref.specifier, detail: ref.kind }));
}

/**
 * R9 (final mode): the `src/` root holds exactly the export targets that live there, plus
 * an optional `README.md` and `tsconfig.json`; no tests.
 *
 * @param {Graph} graph
 * @param {{ exportTargets: readonly string[], optional: readonly string[] }} options
 *   `exportTargets` are every `default` and `types` target directly in `src/`.
 * @returns {Offender[]}
 */
export function r9SrcRoot(graph, options) {
  /** @type {Offender[]} */
  const offenders = [];
  const root = graph.files.filter(
    (file) => file.startsWith('src/') && !file.slice(4).includes('/'),
  );
  for (const file of root) {
    if (/\.test\.[cm]?[jt]s$/.test(file))
      offenders.push({ rule: 'R9', file, detail: 'test at the src/ root' });
    else if (!options.exportTargets.includes(file) && !options.optional.includes(file))
      offenders.push({ rule: 'R9', file, detail: 'not an export target' });
  }
  for (const file of options.exportTargets) {
    if (!root.includes(file))
      offenders.push({ rule: 'R9', file, detail: 'export target missing from the src/ root' });
  }
  return offenders;
}

/**
 * R10 (final mode): every file below `src/<folder>/` sits in a feature, has an allowed
 * kind, and every subfolder is a zone name or a declared sub-area. Old folder names may
 * not come back as top-level folders of `src/`; below a feature, the sub-area rule
 * decides.
 *
 * @param {Graph} graph
 * @param {{ features: readonly string[], zoneFolders: readonly string[], subAreas: Readonly<Record<string, readonly string[]>>, legacyFolders: readonly string[], nestedEntries: readonly string[] }} options
 *   `nestedEntries`: export targets below a feature (a `.d.ts` may sit beside them).
 * @returns {Offender[]}
 */
export function r10NoLooseFiles(graph, options) {
  /** @type {Offender[]} */
  const offenders = [];
  for (const file of graph.files) {
    if (!file.startsWith('src/')) continue;
    const segments = file.slice(4).split('/');
    if (segments.length === 1) continue; // R9
    const [feature, ...rest] = segments;
    const name = /** @type {string} */ (rest.pop());
    if (options.legacyFolders.includes(feature))
      offenders.push({ rule: 'R10', file, detail: `old folder name ${feature}` });
    if (!options.features.includes(feature)) {
      offenders.push({ rule: 'R10', file, detail: `${feature} is not a feature` });
      continue;
    }
    for (const folder of rest) {
      if (
        !options.zoneFolders.includes(folder) &&
        !(options.subAreas[feature] ?? []).includes(folder)
      ) {
        offenders.push({
          rule: 'R10',
          file,
          detail: `subfolder ${folder} is neither a zone nor a declared sub-area of ${feature}`,
        });
      }
    }
    if (DECLARATION.test(name)) {
      const entry = file.replace(/\.d\.([cm]?)ts$/, '.$1js');
      if (!options.nestedEntries.includes(entry))
        offenders.push({ rule: 'R10', file, detail: 'declaration beside no nested entry' });
    } else if (!/\.js$/.test(name) && !/\.astro$/.test(name) && name !== 'README.md') {
      offenders.push({ rule: 'R10', file, detail: 'file kind not allowed in a feature' });
    }
  }
  return offenders;
}

/**
 * R11: a feature's `cli/` folder is imported (at run time) only by the bin entry and by
 * files inside that same folder. Importers outside the feature layout are skipped.
 *
 * @param {Graph} graph
 * @param {Layout} layout
 * @param {{ bin: string }} options
 * @returns {Offender[]}
 */
export function r11CliFolders(graph, layout, options) {
  /** @param {string} path */
  function cliFolder(path) {
    const segments = path.split('/');
    // src/<feature>/.../cli/<file>: a `cli` folder below a feature, not the cli feature.
    const index = segments.indexOf('cli', 2);
    if (segments[0] !== 'src' || index < 0 || index === segments.length - 1) return undefined;
    return segments.slice(0, index + 1).join('/') + '/';
  }
  /** @type {Offender[]} */
  const offenders = [];
  for (const ref of graph.refs) {
    if (!isRuntime(ref) || typeof ref.to !== 'string' || layout.featureOf(ref.to) === undefined)
      continue;
    const folder = cliFolder(ref.to);
    if (folder === undefined || ref.from === options.bin || ref.from.startsWith(folder)) continue;
    if (layout.featureOf(ref.from) === undefined) continue;
    offenders.push({
      rule: 'R11',
      file: ref.from,
      target: ref.to,
      detail: `only the bin entry imports ${folder}`,
    });
  }
  return offenders;
}

/**
 * R12: every module-relative URL resolves, computed URLs name an existing folder with a
 * matching file, and the generated-code targets equal the pinned list with their zones.
 *
 * @param {Graph} graph
 * @param {Layout} layout
 * @param {{ emitter: string, targets: Readonly<Record<string, Zone>>, patternMatches: (from: string, pattern: string) => number }} options
 *   Current paths. `patternMatches` counts tracked files a URL pattern can read.
 * @returns {Offender[]}
 */
export function r12UrlTargets(graph, layout, options) {
  /** @type {Offender[]} */
  const offenders = [];
  for (const ref of graph.refs) {
    if (ref.kind === 'url' && ref.to === null)
      offenders.push({
        rule: 'R12',
        file: ref.from,
        target: ref.specifier,
        detail: 'URL names no tracked file',
      });
  }
  for (const [file, facts] of Object.entries(graph.facts ?? {})) {
    for (const pattern of facts.urlPatterns ?? []) {
      if (options.patternMatches(file, pattern) === 0)
        offenders.push({
          rule: 'R12',
          file,
          target: pattern,
          detail: 'URL pattern matches no tracked file',
        });
    }
    for (const expression of facts.urlComputed ?? []) {
      offenders.push({
        rule: 'R12',
        file,
        target: expression,
        detail: 'URL cannot be resolved statically',
      });
    }
  }
  const actual = new Set(
    graph.refs
      .filter(
        (ref) => ref.from === options.emitter && ref.kind === 'url' && typeof ref.to === 'string',
      )
      .map((ref) => /** @type {string} */ (ref.to)),
  );
  for (const target of actual) {
    if (!(target in options.targets))
      offenders.push({
        rule: 'R12',
        file: options.emitter,
        target,
        detail: 'unpinned generated-code target',
      });
  }
  for (const [target, zone] of Object.entries(options.targets)) {
    if (!actual.has(target))
      offenders.push({
        rule: 'R12',
        file: options.emitter,
        target,
        detail: 'pinned generated-code target not emitted',
      });
    else if (layout.zoneOf(target) !== zone)
      offenders.push({
        rule: 'R12',
        file: options.emitter,
        target,
        detail: `zone ${layout.zoneOf(target)}, expected ${zone}`,
      });
  }
  return offenders;
}

/**
 * Every string target of an `exports` map, with the condition path that leads to it.
 *
 * @param {unknown} exportsField
 * @returns {Array<{ subpath: string, condition: string, target: string }>}
 */
export function exportTargets(exportsField) {
  /** @type {Array<{ subpath: string, condition: string, target: string }>} */
  const found = [];
  /**
   * @param {unknown} value
   * @param {string} subpath
   * @param {string} condition
   */
  function walk(value, subpath, condition) {
    if (typeof value === 'string')
      found.push({ subpath, condition, target: value.replace(/^\.\//, '') });
    else if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) {
        if (key.startsWith('.')) walk(inner, key, 'default');
        else walk(inner, subpath, key);
      }
    }
  }
  walk(exportsField, '.', 'default');
  return found;
}

/**
 * R13: every export target exists, the bin target exists, is executable and prints a
 * usage block, and every non-negated `files` entry names a tracked file or folder.
 *
 * @param {{ exports?: unknown, bin?: string | Record<string, string>, files?: string[] }} pkg
 * @param {{ tracked: ReadonlySet<string>, executable: (path: string) => boolean, read: (path: string) => string }} tree
 * @returns {Offender[]}
 */
export function r13PackageTargets(pkg, tree) {
  /** @type {Offender[]} */
  const offenders = [];
  /** @param {string} path */
  const exists = (path) =>
    tree.tracked.has(path) ||
    [...tree.tracked].some((file) => file.startsWith(`${path.replace(/\/$/, '')}/`));
  for (const { subpath, condition, target } of exportTargets(pkg.exports)) {
    if (!tree.tracked.has(target))
      offenders.push({
        rule: 'R13',
        file: 'package.json',
        target,
        detail: `exports["${subpath}"].${condition} is not a tracked file`,
      });
  }
  const bins = typeof pkg.bin === 'string' ? { bin: pkg.bin } : (pkg.bin ?? {});
  if (Object.keys(bins).length === 0)
    offenders.push({ rule: 'R13', file: 'package.json', detail: 'no bin entry' });
  for (const [name, raw] of Object.entries(bins)) {
    const target = raw.replace(/^\.\//, '');
    if (!tree.tracked.has(target))
      offenders.push({
        rule: 'R13',
        file: 'package.json',
        target,
        detail: `bin ${name} is not a tracked file`,
      });
    else {
      if (!tree.executable(target))
        offenders.push({
          rule: 'R13',
          file: 'package.json',
          target,
          detail: `bin ${name} is not executable`,
        });
      if (!tree.read(target).includes('Usage:'))
        offenders.push({
          rule: 'R13',
          file: 'package.json',
          target,
          detail: `bin ${name} has no Usage: block`,
        });
    }
  }
  for (const entry of pkg.files ?? []) {
    if (entry.startsWith('!')) continue;
    if (!exists(entry.replace(/^\.\//, '')))
      offenders.push({
        rule: 'R13',
        file: 'package.json',
        target: entry,
        detail: 'files entry names nothing tracked',
      });
  }
  return offenders;
}

/**
 * R14: no `eval`, `Function` constructor or computed `import()` in the edge-safe zone.
 *
 * @param {Graph} graph
 * @param {Layout} layout
 * @returns {Offender[]}
 */
export function r14NoEvaluation(graph, layout) {
  const edge = edgeSafeSources(graph, layout);
  /** @type {Offender[]} */
  const offenders = [];
  for (const [file, facts] of Object.entries(graph.facts ?? {})) {
    if (!edge.has(file)) continue;
    for (const text of facts.evaluators ?? [])
      offenders.push({ rule: 'R14', file, target: text, detail: 'evaluates code' });
    for (const text of facts.computedImports ?? [])
      offenders.push({ rule: 'R14', file, target: text, detail: 'computed import()' });
  }
  return offenders;
}

/**
 * Self-cleaning legacy table: every zone key matches a tracked file; every rename names a
 * tracked old file whose new path is not tracked yet and is pinned by the configuration.
 *
 * @param {{ zones: Readonly<Record<string, Zone>>, renamed: Readonly<Record<string, string>> }} legacy
 * @param {ReadonlySet<string>} tracked
 * @param {ReadonlySet<string>} pinned New-layout paths the configuration names.
 * @returns {Offender[]}
 */
export function legacyTableIsLive(legacy, tracked, pinned) {
  /** @type {Offender[]} */
  const offenders = [];
  const files = [...tracked];
  for (const key of Object.keys(legacy.zones)) {
    const live = key.endsWith('/') ? files.some((file) => file.startsWith(key)) : tracked.has(key);
    if (!live)
      offenders.push({
        rule: 'LEGACY',
        file: key,
        detail: 'zone entry matches no tracked file: delete it',
      });
  }
  for (const [from, to] of Object.entries(legacy.renamed)) {
    if (!tracked.has(from))
      offenders.push({
        rule: 'LEGACY',
        file: from,
        target: to,
        detail: 'old path is gone: delete the rename',
      });
    if (tracked.has(to))
      offenders.push({
        rule: 'LEGACY',
        file: from,
        target: to,
        detail: 'new path already exists: delete the rename',
      });
    if (!pinned.has(to))
      offenders.push({
        rule: 'LEGACY',
        file: from,
        target: to,
        detail: 'rename target is not pinned anywhere in the configuration',
      });
  }
  return offenders;
}

/**
 * The current path of a pinned new-layout path: itself once it exists, else the old path
 * that `renamed` maps to it.
 *
 * @param {string} path
 * @param {ReadonlySet<string>} tracked
 * @param {Readonly<Record<string, string>>} renamed
 */
export function currentPath(path, tracked, renamed) {
  if (tracked.has(path)) return path;
  const old = Object.entries(renamed).find(([, to]) => to === path)?.[0];
  return old !== undefined && tracked.has(old) ? old : path;
}
