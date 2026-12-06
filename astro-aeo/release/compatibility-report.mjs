#!/usr/bin/env node
// Compares the published surface of the working tree with a released tag and writes
// the release's compatibility report. Every removal must be listed in
// EXPECTED_REMOVALS; any other removal or change fails, so a major release cannot
// drop a public name by accident. Not shipped: `release/` is outside the package.
//
//   node release/compatibility-report.mjs [--base 2.0.1] [--check | --print-changes] [--run-parity] [--sizes]
//
// --check          compare and exit non-zero on an unexpected difference; write nothing
// --print-changes  print every removal and change from the base in the shape of
//                  EXPECTED_REMOVALS and EXPECTED_CHANGES, ready to review and paste; write nothing
// --run-parity     run the byte-parity e2e tests and record their result
// --sizes          pack the working tree and read the base release's size from npm
//
// Every surface is keyed by what a consumer sees (export subpath, bin name, exported
// type name, command, rule ID, schema path), never by the file that implements it, and
// each tree is read through its own `package.json`. Moving a file therefore shows up
// only as a retargeted `exports` or `bin` entry.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, relative, sep } from 'node:path';
import { isEntryPoint } from '../ops/lib/entry.mjs';
import { PACKAGE_ROOT, REPO_ROOT } from '../ops/lib/paths.mjs';
import { EVIDENCE_DIR } from './release-evidence.mjs';

/** The default base: the latest release tag. */
export const DEFAULT_BASE = '2.0.1';

/** The bin whose help text lists the CLI commands. */
const CLI_BIN = 'astro-aeo';

/**
 * Where each single-file surface may live, newest layout first. A tree reads the
 * first candidate it has, so a future move adds one path here and the old tags
 * keep reading theirs.
 */
const AUDIT_RULES_CANDIDATES = ['src/commands/audit/rules.js', 'src/audit/rules.js'];
const SCHEMA_CANDIDATES = ['schema/astro-aeo.schema.json'];

/** Folders walked when a tree's `package.json` has no `files` list. */
const FALLBACK_ROOTS = ['src', 'components', 'bin', 'cli', 'schema'];

/**
 * The removals this release makes on purpose. Keys are surface names; values are
 * exact entries or `prefix*` patterns; a declaration is `<subpath>#<Name>`, such as
 * `./page#CatalogPage`. Empty for 2.0.x: a patch release removes nothing. The 2.0.0
 * list is in git history and in its compatibility report (spelled by file there).
 * `--print-changes` prints the current lists.
 * @type {Record<string, string[]>}
 */
export const EXPECTED_REMOVALS = {};

/**
 * Values this release changes on purpose, as `name: from -> to`. This release moves
 * files (the entry files now sit in `src/entries/`, the features in area folders such as
 * `src/request/`), so each retargeted `exports` and `bin` entry is listed here. The table goes back to empty when the default base moves
 * to the release that ships the move.
 * @type {Record<string, string[]>}
 */
export const EXPECTED_CHANGES = {
  bin: ['astro-aeo: ./bin/astro-aeo.js -> ./src/commands/cli/astro-aeo.js'],
  exports: [
    '. [default]: ./src/index.js -> ./src/entries/index.js',
    '. [types]: ./src/index.d.ts -> ./src/entries/index.d.ts',
    './analytics [default]: ./src/analytics.js -> ./src/entries/analytics.js',
    './analytics [types]: ./src/analytics.d.ts -> ./src/entries/analytics.d.ts',
    './components [default]: ./components/index.js -> ./src/entries/components.js',
    './components [types]: ./components/index.d.ts -> ./src/entries/components.d.ts',
    './content [default]: ./src/content.js -> ./src/entries/content.js',
    './content [types]: ./src/content.d.ts -> ./src/entries/content.d.ts',
    './defuddle [default]: ./src/adapters/defuddle.js -> ./src/entries/defuddle.js',
    './defuddle [types]: ./src/adapters.d.ts -> ./src/entries/adapters.d.ts',
    './edge [default]: ./src/edge.js -> ./src/entries/edge.js',
    './edge [types]: ./src/edge.d.ts -> ./src/entries/edge.d.ts',
    './edge/cloudflare [default]: ./src/edge/cloudflare.js -> ./src/request/edge/cloudflare.js',
    './edge/cloudflare [types]: ./src/edge/cloudflare.d.ts -> ./src/request/edge/cloudflare.d.ts',
    './edge/netlify [default]: ./src/edge/netlify.js -> ./src/request/edge/netlify.js',
    './edge/netlify [types]: ./src/edge/netlify.d.ts -> ./src/request/edge/netlify.d.ts',
    './edge/vercel [default]: ./src/edge/vercel.js -> ./src/request/edge/vercel.js',
    './edge/vercel [types]: ./src/edge/vercel.d.ts -> ./src/request/edge/vercel.d.ts',
    './emdash [default]: ./src/emdash.js -> ./src/entries/emdash.js',
    './emdash [types]: ./src/emdash.d.ts -> ./src/entries/emdash.d.ts',
    './emdash/catalog [default]: ./src/emdash/catalog.js -> ./src/platforms/emdash/catalog.js',
    './extract [default]: ./src/extract.js -> ./src/entries/extract.js',
    './extract [types]: ./src/extract.d.ts -> ./src/entries/extract.d.ts',
    './mdx [default]: ./src/adapters/mdx.js -> ./src/entries/mdx.js',
    './mdx [types]: ./src/adapters.d.ts -> ./src/entries/adapters.d.ts',
    './middleware [default]: ./src/runtime/middleware.js -> ./src/entries/middleware.js',
    './middleware [types]: ./src/runtime/middleware.d.ts -> ./src/entries/middleware.d.ts',
    './page [default]: ./src/page.js -> ./src/entries/page.js',
    './page [types]: ./src/page.d.ts -> ./src/entries/page.d.ts',
    './schema [default]: ./src/schema.js -> ./src/entries/schema.js',
    './schema [types]: ./src/schema.d.ts -> ./src/entries/schema.d.ts',
    './starlight [default]: ./src/starlight.js -> ./src/entries/starlight.js',
    './starlight [types]: ./src/starlight.d.ts -> ./src/entries/starlight.d.ts',
    './starlight/route-data [default]: ./src/starlight/route-data.js -> ./src/platforms/starlight/route-data.js',
  ],
};

/**
 * Member-level declaration changes this release makes on purpose. The surface diff
 * sees exported names only, so these are listed by hand. Empty for 2.0.x.
 * @type {string[]}
 */
export const MEMBER_LEVEL_NOTES = [];

/**
 * @typedef {(path: string) => string | null} ReadText
 * @typedef {{ list: string[]; values: Record<string, string> }} Surface
 * @typedef {Record<string, Surface>} Surfaces
 */

/**
 * @param {ReadText} read
 * @param {string[]} files  Package-relative paths of the tree being described. Only
 *   the folders its `package.json` publishes are read (see `publishedRoots`).
 * @returns {Surfaces}
 */
export function collectSurfaces(read, files) {
  const pkg = JSON.parse(read('package.json') ?? '{}');
  const roots = publishedRoots(pkg, (dir) => files.some((file) => file.startsWith(`${dir}/`)));
  const published = files.filter((file) => roots.some((root) => file.startsWith(`${root}/`)));
  const bins = typeof pkg.bin === 'string' ? { [pkg.name]: pkg.bin } : (pkg.bin ?? {});
  const cliPath = packagePath(bins[CLI_BIN] ?? bins[pkg.name] ?? '');
  const schemaText = readFirst(read, SCHEMA_CANDIDATES);
  return {
    exports: exportSurface(pkg.exports ?? {}),
    bin: valueSurface(bins),
    dependencies: listSurface(Object.keys(pkg.dependencies ?? {})),
    peerDependencies: valueSurface(pkg.peerDependencies ?? {}),
    engines: valueSurface(pkg.engines ?? {}),
    declarations: listSurface(declarationSurface(read, pkg)),
    schema: listSurface(schemaText ? schemaPaths(JSON.parse(schemaText)) : []),
    cli: listSurface(cliCommands((cliPath && read(cliPath)) ?? '')),
    auditRules: listSurface(auditRuleIds(readFirst(read, AUDIT_RULES_CANDIDATES) ?? '')),
    artifactOwners: listSurface(published.filter((file) => file.startsWith('src/') && file.endsWith('.js') && !file.endsWith('.test.js')).flatMap((file) => artifactOwnerNames(read(file) ?? ''))),
  };
}

/**
 * The artifact owners a source file declares in the output writer's `OWNER_ORDER`
 * table, the list its collision arbitration walks. Reading the table instead of
 * `owner: '<name>'` call sites keeps a dead module from counting, and lets a live
 * owner whose call site names it some other way (a lookup table, a variable) count.
 * Every published source file is searched, so moving the table is not a removal.
 * @param {string} text @returns {string[]}
 */
export function artifactOwnerNames(text) {
  const owners = [];
  for (const table of text.matchAll(/\bOWNER_ORDER\s*=\s*\[([^\]]*)\]/g)) {
    for (const match of table[1].matchAll(/'([A-Za-z][\w:-]*)'/g)) owners.push(match[1]);
  }
  return owners;
}

/**
 * The text of the first candidate path the tree has, or null.
 * @param {ReadText} read @param {string[]} candidates
 */
export function readFirst(read, candidates) {
  for (const candidate of candidates) {
    const text = read(candidate);
    if (text !== null) return text;
  }
  return null;
}

/**
 * The folders a tree publishes: the static leading folders of its `package.json`
 * `files` entries that exist, or `FALLBACK_ROOTS` that exist when it lists none.
 * Both trees go through this, so an old layout (`src`, `components`, `bin`, `cli`)
 * and a new one (`src` only) each walk exactly what they ship, and a folder that
 * is gone is skipped instead of failing the walk.
 * @param {{ files?: unknown }} pkg @param {(dir: string) => boolean} isDirectory
 * @returns {string[]}
 */
export function publishedRoots(pkg, isDirectory) {
  const entries = Array.isArray(pkg.files) ? pkg.files.filter((entry) => typeof entry === 'string') : null;
  const candidates = entries
    ? entries
        .filter((entry) => !entry.startsWith('!'))
        .map((entry) => {
          const segments = posix.normalize(entry).replace(/^\.\//, '').replace(/\/+$/, '').split('/');
          const stop = segments.findIndex((segment) => /[*?[\]{}]/.test(segment));
          return segments.slice(0, stop < 0 ? segments.length : stop).join('/');
        })
        .filter((entry) => entry && entry !== '.' && !entry.startsWith('..'))
    : FALLBACK_ROOTS;
  return [...new Set(candidates)].filter((dir) => isDirectory(dir)).sort();
}

/**
 * A `package.json` target such as `./src/index.d.ts` as a package-relative path,
 * or null when it leaves the package or is not a string.
 * @param {unknown} target
 */
function packagePath(target) {
  if (typeof target !== 'string' || !target) return null;
  const path = posix.normalize(target).replace(/^\.\//, '');
  return path.startsWith('../') || path.startsWith('/') ? null : path;
}

const DECLARATION_FILE = /\.d\.[cm]?ts$/;

/**
 * `<subpath>#<Name>` for every name each export's `types` targets declare. A
 * subpath's names are those of its `types` files (any condition nesting) with
 * relative re-exports flattened, so the file that holds a declaration is not part
 * of the surface. Wildcard subpaths have no single file and are skipped.
 * @param {ReadText} read @param {any} pkg @returns {string[]}
 */
export function declarationSurface(read, pkg) {
  /** @type {Record<string, unknown>} */
  const field = pkg.exports === undefined ? ((pkg.types ?? pkg.typings) ? { '.': { types: pkg.types ?? pkg.typings } } : {}) : exportsBySubpath(pkg.exports);
  const keys = [];
  for (const [subpath, target] of Object.entries(field)) {
    if (subpath.includes('*')) continue;
    const names = new Set();
    for (const file of typesTargets(target, false)) {
      for (const name of exportedNames(read, file, new Set(), false)) names.add(name);
    }
    for (const name of names) keys.push(`${subpath}#${name}`);
  }
  return keys;
}

/**
 * The `exports` field as `{ subpath: target }`, applying the root shorthands.
 * @param {unknown} exportsField @returns {Record<string, unknown>}
 */
function exportsBySubpath(exportsField) {
  const keys = exportsField && typeof exportsField === 'object' ? Object.keys(exportsField) : [];
  return typeof exportsField === 'string' || Array.isArray(exportsField) || (keys.length > 0 && !keys.some((key) => key.startsWith('.'))) ? { '.': exportsField } : /** @type {Record<string, unknown>} */ (exportsField ?? {});
}

/**
 * Package paths of the declaration files an export target resolves to: every leaf
 * under a `types` condition, and any leaf that is itself a declaration file.
 * @param {unknown} target @param {boolean} underTypes @returns {string[]}
 */
function typesTargets(target, underTypes) {
  if (Array.isArray(target)) return target.flatMap((item) => typesTargets(item, underTypes));
  if (target && typeof target === 'object') {
    return Object.entries(target).flatMap(([condition, next]) => typesTargets(next, underTypes || condition === 'types'));
  }
  const path = packagePath(target);
  return path && (underTypes || DECLARATION_FILE.test(path)) ? [path] : [];
}

/**
 * Names a declaration file exports, with `export * from './x.js'` replaced by the
 * names `x.d.ts` exports in the same tree (`default` excepted, as TypeScript does).
 * A star re-export of a package, or of a file the tree lacks, stays one opaque
 * `* from <specifier>` entry.
 * @param {ReadText} read @param {string} file @param {Set<string>} seen @param {boolean} star
 * @returns {string[]}
 */
function exportedNames(read, file, seen, star) {
  if (seen.has(file)) return [];
  seen.add(file);
  const text = read(file);
  if (text === null) return [];
  return declarationNames(text).flatMap((name) => {
    if (!name.startsWith('* from ')) return star && name === 'default' ? [] : [name];
    const specifier = name.slice('* from '.length);
    const resolved = specifier.startsWith('.') ? resolveDeclaration(read, file, specifier) : null;
    return resolved ? exportedNames(read, resolved, seen, true) : [name];
  });
}

/**
 * The declaration file a relative specifier names inside the same tree, or null.
 * @param {ReadText} read @param {string} from @param {string} specifier
 */
function resolveDeclaration(read, from, specifier) {
  const target = posix.normalize(posix.join(posix.dirname(from), specifier));
  if (target.startsWith('../')) return null;
  const candidates = DECLARATION_FILE.test(target) ? [target] : /\.[cm]?js$/.test(target) ? [target.replace(/\.([cm]?)js$/, '.d.$1ts')] : [`${target}.d.ts`, `${target}/index.d.ts`];
  return candidates.find((candidate) => read(candidate) !== null) ?? null;
}

/** @param {string[]} values @returns {Surface} */
function listSurface(values) {
  return { list: [...new Set(values)].sort(), values: {} };
}

/**
 * Each subpath, plus one `<subpath> [<condition>]` entry per condition with its
 * target as the value, so a dropped or retargeted condition is a removal or a
 * change. Nested conditions join with dots; a string export is `[default]`.
 * @param {unknown} exportsField @returns {Surface}
 */
export function exportSurface(exportsField) {
  /** @type {Record<string, string>} */
  const values = {};
  /** @type {string[]} */
  const list = [];
  /** @param {string} subpath @param {unknown} target @param {string[]} conditions @param {string[]} order */
  const flatten = (subpath, target, conditions, order) => {
    if (target && typeof target === 'object' && !Array.isArray(target)) {
      for (const [condition, next] of Object.entries(target)) flatten(subpath, next, [...conditions, condition], order);
      return;
    }
    // A condition name with a dot or other punctuation is quoted, so `a.b` cannot
    // collide with `a` nested over `b`.
    const label = `[${conditions.length ? conditions.map((condition) => (/^[\w-]+$/u.test(condition) ? condition : JSON.stringify(condition))).join('.') : 'default'}]`;
    const entry = `${subpath} ${label}`;
    list.push(entry);
    order.push(label);
    values[entry] = Array.isArray(target) ? JSON.stringify(target) : String(target);
  };
  // A string, array or condition-only `exports` describes the package root.
  for (const [subpath, target] of Object.entries(exportsBySubpath(exportsField))) {
    list.push(subpath);
    /** @type {string[]} */
    const order = [];
    flatten(subpath, target, [], order);
    // Node picks the first matching condition in declaration order, so the order
    // is part of the surface. compareSurfaces compares it by relative order.
    list.push(`${subpath} ${ORDER_SUFFIX}`);
    values[`${subpath} ${ORDER_SUFFIX}`] = order.join(' > ');
  }
  return { list: [...new Set(list)].sort(), values };
}

const ORDER_SUFFIX = '(order)';

/**
 * Two condition orders agree when the conditions present in both keep their
 * relative order; an added or removed condition is reported by its own entry.
 * @param {string} entry @param {string | undefined} before @param {string | undefined} after
 */
function sameConditionOrder(entry, before, after) {
  if (!entry.endsWith(` ${ORDER_SUFFIX}`) || before === undefined || after === undefined) return false;
  const a = before.split(' > ');
  const b = after.split(' > ');
  const common = (/** @type {string[]} */ list, /** @type {string[]} */ other) => list.filter((item) => other.includes(item)).join(' > ');
  return common(a, b) === common(b, a);
}

/** @param {Record<string, unknown>} record @returns {Surface} */
function valueSurface(record) {
  return {
    list: Object.keys(record).sort(),
    values: Object.fromEntries(Object.entries(record).map(([key, value]) => [key, String(value)])),
  };
}

/**
 * Names one declaration file exports at the top level. `export * from 'x'` is
 * returned as `* from x` for the caller to flatten. Only unindented `export`
 * statements count, so indented members of a `declare module` or `namespace`
 * block do not.
 * @param {string} text @returns {string[]}
 */
export function declarationNames(text) {
  const names = [];
  for (const match of text.matchAll(/^export\s+(?:declare\s+)?(?:abstract\s+)?(?:interface|type|function|const|let|var|class|enum|namespace)\s+([A-Za-z_$][\w$]*)/gm)) names.push(match[1]);
  if (/^export\s+default\b/m.test(text)) names.push('default');
  for (const match of text.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}/gm)) {
    for (const part of match[1].split(',')) {
      const name = part
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)
        .pop()
        ?.trim();
      if (name) names.push(name);
    }
  }
  for (const match of text.matchAll(/^export\s+(?:type\s+)?\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\b/gm)) names.push(match[1]);
  for (const match of text.matchAll(/^export\s+(?:type\s+)?\*\s+from\s+['"]([^'"]+)['"]/gm)) names.push(`* from ${match[1]}`);
  return names;
}

/** @param {any} schema @param {string} [prefix] @returns {string[]} */
export function schemaPaths(schema, prefix = '') {
  if (!schema || typeof schema !== 'object' || !schema.properties) return [];
  return Object.entries(schema.properties).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return [path, ...schemaPaths(child, path)];
  });
}

/**
 * Commands from the help text's usage lines. `a|b` alternatives expand into one
 * command each, so dropping a mode is a removal; parsing stops at the first word
 * that is neither a plain word nor alternatives.
 * @param {string} text @returns {string[]}
 */
export function cliCommands(text) {
  const usage = text.slice(text.indexOf('Usage:'), text.indexOf('\n\n', text.indexOf('Usage:')));
  const commands = [];
  for (const line of usage.split('\n')) {
    const words = line.trim().split(/\s+/);
    if (words[0] !== 'astro-aeo') continue;
    /** @type {string[][]} */
    let prefixes = [[]];
    for (const word of words.slice(1)) {
      if (/^[a-z][a-z-]*$/.test(word)) {
        prefixes = prefixes.map((prefix) => [...prefix, word]);
      } else if (/^[a-z][a-z-]*(\|[a-z][a-z-]*)+$/.test(word)) {
        prefixes = prefixes.flatMap((prefix) => word.split('|').map((choice) => [...prefix, choice]));
      } else {
        break;
      }
    }
    for (const prefix of prefixes) if (prefix.length) commands.push(prefix.join(' '));
  }
  return commands;
}

/**
 * The rule IDs of every `rules(category, severity, applicability, ids)` call. The ID list may end
 * with a trailing comma, as Biome writes a call that spans lines; without the optional comma the
 * match would run on into the next call and read its category and severity as IDs.
 * @param {string} text @returns {string[]}
 */
export function auditRuleIds(text) {
  const ids = [];
  for (const match of text.matchAll(/rules\(\s*'[^']+'\s*,\s*'[^']+'\s*,\s*\[[^\]]*\]\s*,\s*\[([\s\S]*?)\]\s*,?\s*\)/g)) {
    for (const id of match[1].matchAll(/'([^']+)'/g)) ids.push(id[1]);
  }
  return ids;
}

/**
 * @param {Surfaces} base @param {Surfaces} current
 * @param {{ removals?: Record<string, string[]>; changes?: Record<string, string[]> }} [expected]
 */
export function compareSurfaces(base, current, expected = { removals: EXPECTED_REMOVALS, changes: EXPECTED_CHANGES }) {
  const surfaces = [...new Set([...Object.keys(base), ...Object.keys(current)])].sort();
  /** @type {Record<string, { removed: string[]; added: string[]; changed: string[]; unexpected: string[] }>} */
  const result = {};
  for (const name of surfaces) {
    const before = base[name] ?? { list: [], values: {} };
    const after = current[name] ?? { list: [], values: {} };
    const afterSet = new Set(after.list);
    const beforeSet = new Set(before.list);
    const removed = before.list.filter((entry) => !afterSet.has(entry));
    const added = after.list.filter((entry) => !beforeSet.has(entry));
    const changed = before.list.filter((entry) => afterSet.has(entry) && before.values[entry] !== after.values[entry] && !sameConditionOrder(entry, before.values[entry], after.values[entry])).map((entry) => `${entry}: ${before.values[entry]} -> ${after.values[entry]}`);
    const allowedRemovals = expected.removals?.[name] ?? [];
    const allowedChanges = new Set(expected.changes?.[name] ?? []);
    const unexpected = [...removed.filter((entry) => !allowedRemovals.some((pattern) => matches(pattern, entry))).map((entry) => `removed ${entry}`), ...changed.filter((entry) => !allowedChanges.has(entry)).map((entry) => `changed ${entry}`)];
    result[name] = { removed, added, changed, unexpected };
  }
  return result;
}

/**
 * Every removal and change in a diff as the source of `EXPECTED_REMOVALS` and
 * `EXPECTED_CHANGES`, so a release can review the list and paste it. Pass a diff
 * made without allowlists to get the complete list.
 * @param {ReturnType<typeof compareSurfaces>} diff @param {string} base
 * @returns {string}
 */
export function formatExpected(diff, base) {
  const quote = (/** @type {string} */ value) => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
  /** @param {string} name @param {'removed' | 'changed'} kind */
  const block = (name, kind) => {
    const surfaces = Object.entries(diff).filter(([, entry]) => entry[kind].length);
    if (!surfaces.length) return `export const ${name} = {};`;
    return [`export const ${name} = {`, ...surfaces.flatMap(([surface, entry]) => [`  ${/^[A-Za-z_$][\w$]*$/.test(surface) ? surface : quote(surface)}: [`, ...entry[kind].map((line) => `    ${quote(line)},`), '  ],']), '};'].join('\n');
  };
  return [`// Removals and changes from ${base}.`, block('EXPECTED_REMOVALS', 'removed'), '', block('EXPECTED_CHANGES', 'changed'), ''].join('\n');
}

/** @param {string} pattern @param {string} entry */
function matches(pattern, entry) {
  return pattern.endsWith('*') ? entry.startsWith(pattern.slice(0, -1)) : pattern === entry;
}

/**
 * The package's folder inside a tree, as a path prefix: the working tree's folder when the
 * tree has the package there, otherwise the tree's root. Releases up to 2.0.1 kept the
 * package at the repository root; later ones keep it in astro-aeo/, where the root
 * `package.json` is the private workspace manifest. A candidate counts only when its
 * `package.json` names the package.
 *
 * @param {string[]} files Repository-relative paths in the tree.
 * @param {ReadText} readRepo Reads a repository-relative path from the tree.
 * @param {string} name The package name.
 * @param {string} folder The package's folder in the working tree, repository-relative
 *   (`''` when the package is the repository).
 * @returns {string} `''` for the root, otherwise the folder with a trailing `/`.
 */
export function packagePrefixIn(files, readRepo, name, folder) {
  const listed = new Set(files);
  for (const prefix of folder ? [`${folder}/`, ''] : ['']) {
    if (!listed.has(`${prefix}package.json`)) continue;
    try {
      if (JSON.parse(readRepo(`${prefix}package.json`) ?? '{}').name === name) return prefix;
    } catch {}
  }
  throw new Error(`no package.json for ${name} at ${folder ? `${folder}/ or ` : ''}the root`);
}

/**
 * A tree's files and reader, relative to the package's folder in that tree.
 *
 * @param {string[]} files Repository-relative paths in the tree.
 * @param {ReadText} readRepo Reads a repository-relative path from the tree.
 * @param {string} prefix From `packagePrefixIn`.
 * @returns {{ read: ReadText; files: string[] }}
 */
export function packageView(files, readRepo, prefix) {
  return {
    files: files.filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length)),
    read: (path) => readRepo(`${prefix}${path}`),
  };
}

/** @param {string} ref @returns {{ read: ReadText; files: string[] }} */
function gitTree(ref) {
  const files = git(['ls-tree', '-r', '--name-only', ref]).split('\n').filter(Boolean);
  /** @type {ReadText} */
  const readRepo = (path) => {
    const result = spawnSync('git', ['show', `${ref}:${path}`], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    return result.status === 0 ? result.stdout : null;
  };
  const name = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')).name;
  const folder = relative(REPO_ROOT, PACKAGE_ROOT).split(sep).join('/');
  return packageView(files, readRepo, packagePrefixIn(files, readRepo, name, folder));
}

/**
 * The working tree's published folders, chosen by `publishedRoots` exactly as for
 * a git tree, so both sides walk what their own `package.json` ships.
 * @returns {{ read: ReadText; files: string[] }}
 */
function workingTree() {
  /** @param {string} dir @returns {string[]} */
  const walk = (dir) =>
    readdirSync(dir).flatMap((entry) => {
      const full = join(dir, entry);
      return statSync(full).isDirectory() ? walk(full) : [relative(PACKAGE_ROOT, full).split(sep).join('/')];
    });
  /** @type {ReadText} */
  const read = (path) => {
    try {
      return readFileSync(join(PACKAGE_ROOT, path), 'utf8');
    } catch {
      return null;
    }
  };
  const pkg = JSON.parse(read('package.json') ?? '{}');
  const isDirectory = (/** @type {string} */ dir) => {
    try {
      return statSync(join(PACKAGE_ROOT, dir)).isDirectory();
    } catch {
      return false;
    }
  };
  return {
    files: publishedRoots(pkg, isDirectory).flatMap((dir) => walk(join(PACKAGE_ROOT, dir))),
    read,
  };
}

/** @param {string[]} args */
function git(args) {
  const result = spawnSync('git', args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

/** @param {string} command @param {string[]} args */
function capture(command, args) {
  const result = spawnSync(command, args, {
    cwd: PACKAGE_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return { ok: result.status === 0, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/** The two byte-parity test files, by name. */
export const PARITY_TEST_NAMES = ['golden-output.e2e.test.js', 'config-compat.e2e.test.js'];

/** Where a parity test may live: today's place first, then where older releases kept it. @param {string} name */
export function parityTestCandidates(name) {
  return [`src/engine/integration/${name}`, `src/${name}`, `test/e2e/${name}`];
}

/**
 * Each parity test's package-relative path: its first existing candidate, or null.
 * @param {(path: string) => boolean} [exists]
 * @returns {{ name: string; path: string | null }[]}
 */
export function resolveParityTests(exists = (path) => existsSync(join(PACKAGE_ROOT, path))) {
  return PARITY_TEST_NAMES.map((name) => ({
    name,
    path: parityTestCandidates(name).find((path) => exists(path)) ?? null,
  }));
}

const DEFAULT_SUITE_STEP = 'Unit, CLI, and static build tests';

function installedAstro() {
  return JSON.parse(readFileSync(join(PACKAGE_ROOT, 'node_modules/astro/package.json'), 'utf8')).version;
}

/**
 * Runs both parity tests in one Vitest call and records each file's own result. A
 * test found in neither location is recorded as not run, which fails the report.
 */
function runParity() {
  const resolved = resolveParityTests();
  const found = resolved.flatMap((entry) => (entry.path ? [entry.path] : []));
  const missing = resolved
    .filter((entry) => !entry.path)
    .map((entry) => ({
      test: entry.name,
      status: /** @type {const} */ ('not run'),
      astro: installedAstro(),
      reason: `not found at ${parityTestCandidates(entry.name).join(' or ')}`,
    }));
  // Vitest given no file would run the whole project, so skip it instead.
  if (!found.length) return missing;
  const directory = mkdtempSync(join(tmpdir(), 'aeo-parity-'));
  const output = join(directory, 'vitest.json');
  try {
    const run = capture(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--config', 'testing/vitest.config.js', '--project', 'unit', ...found, '--reporter=json', `--outputFile=${output}`]);
    let text = null;
    try {
      text = readFileSync(output, 'utf8');
    } catch {}
    const reason = `Vitest wrote no JSON report (exit ${run.ok ? 0 : 'non-zero'}): ${(run.stderr.trim().split('\n').pop() ?? '').slice(0, 200)}`;
    return [...parityFromVitestJson(text, reason, installedAstro(), run.ok, found), ...missing];
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * @param {string | null} text  Vitest's JSON report, or null when it wrote none.
 * @param {string} reason       Why both tests failed when the report is unusable.
 * @param {string} astro
 * @param {boolean} [exitOk]    Whether the Vitest process exited 0.
 * @param {string[]} [tests]    Package-relative paths of the tests that were run.
 * @returns {{ test: string; status: 'passed' | 'partial' | 'failed' | 'not run'; astro: string; reason?: string }[]}
 */
export function parityFromVitestJson(text, reason, astro, exitOk = true, tests = parityTestPaths()) {
  /** @type {{ name?: unknown; status?: unknown; assertionResults?: { status?: unknown }[] }[] | null} */
  let results = null;
  try {
    const parsed = text === null ? null : JSON.parse(text);
    if (Array.isArray(parsed?.testResults)) results = parsed.testResults;
  } catch {}
  if (!results) return tests.map((test) => ({ test, status: 'failed', astro, reason }));
  const found = results;
  return tests.map((test) => {
    const result = found.find((entry) => typeof entry?.name === 'string' && entry.name.split(sep).join('/').endsWith(`/${test}`));
    if (result?.status === 'failed') return { test, status: 'failed', astro };
    if (result?.status !== 'passed') return { test, status: 'not run', astro };
    // Vitest can exit non-zero after every test passed, for example on an unhandled rejection.
    if (!exitOk) return { test, status: 'failed', astro, reason: 'Vitest exited non-zero' };
    // A file passes when nothing fails, even if a byte comparison was skipped for
    // another Astro major, so a file with tests that did not run is only partial.
    const assertions = Array.isArray(result.assertionResults) ? result.assertionResults : [];
    const skipped = assertions.filter((assertion) => assertion?.status !== 'passed').length;
    return skipped
      ? {
          test,
          status: 'partial',
          astro,
          reason: `${skipped} of ${assertions.length} tests did not run`,
        }
      : { test, status: 'passed', astro };
  });
}

/** The default suite includes both parity tests, so a passed release:check step covers them.
 * @param {{ name: string; status: string }[] | null} gates */
function parityFromGates(gates) {
  const step = gates?.find((entry) => entry.name === DEFAULT_SUITE_STEP);
  if (!step) return null;
  return parityTestPaths().map((test) => ({
    test,
    status: `${step.status} (release:check default suite)`,
    astro: installedAstro(),
  }));
}

/** Each parity test's resolved path, or its bare name when no location has it. */
function parityTestPaths() {
  return resolveParityTests().map((entry) => entry.path ?? entry.name);
}

/** @param {string} base */
function measureSizes(base) {
  const current = capture('npm', ['pack', '--dry-run', '--json']);
  const released = capture('npm', ['view', `astro-aeo@${base}`, 'dist', '--json']);
  /** @param {string} text */
  const parse = (text) => {
    try {
      return JSON.parse(text.slice(Math.min(...['[', '{'].map((c) => text.indexOf(c)).filter((i) => i >= 0))));
    } catch {
      return null;
    }
  };
  const packed = current.ok ? parse(current.stdout)?.[0] : null;
  const dist = released.ok ? parse(released.stdout) : null;
  return {
    current: packed ? { packed: packed.size, unpacked: packed.unpackedSize, files: packed.entryCount } : null,
    base: dist?.unpackedSize ? { unpacked: dist.unpackedSize, files: dist.fileCount } : null,
  };
}

/** @param {string | undefined} raw */
function releaseSteps(raw) {
  if (!raw) return null;
  try {
    return /** @type {{ name: string; status: string }[]} */ (JSON.parse(raw));
  } catch {
    return null;
  }
}

function toolchain() {
  const version = (/** @type {string} */ pkg) => {
    try {
      return JSON.parse(readFileSync(join(PACKAGE_ROOT, 'node_modules', pkg, 'package.json'), 'utf8')).version;
    } catch {
      return 'not installed';
    }
  };
  return {
    node: process.versions.node,
    pnpm: capture('pnpm', ['--version']).stdout.trim() || 'unknown',
    astro: version('astro'),
    typescript: version('typescript'),
    vitest: version('vitest'),
  };
}

/** @param {any} report @returns {string} */
export function renderMarkdown(report) {
  const lines = [
    `# ${report.version} compatibility report`,
    '',
    `Generated by \`node release/compatibility-report.mjs\`. Compares the working tree at`,
    `\`${report.head}\` with the published \`${report.base}\` tag. Do not edit by hand.`,
    '',
    '## Surface diff',
    '',
    '| Surface | Before | After | Removed | Added | Changed | Unexpected |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const [name, diff] of Object.entries(report.surfaces)) {
    lines.push(`| ${name} | ${diff.before} | ${diff.after} | ${diff.removed.length} | ${diff.added.length} | ${diff.changed.length} | ${diff.unexpected.length} |`);
  }
  lines.push('');
  for (const [name, diff] of Object.entries(report.surfaces)) {
    if (!diff.removed.length && !diff.added.length && !diff.changed.length) continue;
    lines.push(`### ${name}`, '');
    for (const [label, entries] of [
      ['Removed', diff.removed],
      ['Added', diff.added],
      ['Changed', diff.changed],
      ['Unexpected', diff.unexpected],
    ]) {
      if (!entries.length) continue;
      lines.push(`${label}:`, '', ...entries.map((/** @type {string} */ entry) => `- \`${entry}\``), '');
    }
  }
  const notes = /** @type {string[]} */ (report.memberLevelNotes ?? []);
  lines.push(
    notes.length ? 'Member-level declaration changes are not detected by this diff. This release makes these on purpose:' : 'Member-level declaration changes are not detected by this diff. None are expected in this release.',
    '',
    ...(notes.length ? [...notes.map((note) => `- ${note}`), ''] : []),
    '## Byte parity',
    '',
  );
  if (report.parity) {
    lines.push('| Test | Status | Astro |', '| --- | --- | --- |');
    for (const entry of report.parity) {
      const reason = entry.reason ? ` (${String(entry.reason).replaceAll('|', '\\|')})` : '';
      lines.push(`| \`${entry.test}\` | ${entry.status}${reason} | ${entry.astro} |`);
    }
  } else {
    lines.push('Not run. Pass `--run-parity` to run the golden-1.0 and 1.6 byte-parity tests.');
  }
  lines.push('', '## Release gates', '');
  if (report.gates) {
    lines.push('| Step | Status |', '| --- | --- |');
    for (const step of report.gates) lines.push(`| ${step.name} | ${step.status} |`);
    lines.push('', 'Steps after this report in the same run are not listed; a failure there stops the run.');
  } else {
    lines.push('Not run. `release:check` passes its step results to this report when it runs it.');
  }
  lines.push('', '## Package size', '');
  if (report.sizes) {
    const { current, base } = report.sizes;
    lines.push('| Release | Packed bytes | Unpacked bytes | Files |', '| --- | --- | --- | --- |');
    lines.push(`| \`${report.base}\` (npm) | ${base ? 'not reported by npm' : 'not measured'} | ${base?.unpacked ?? 'not measured'} | ${base?.files ?? 'not measured'} |`);
    lines.push(`| \`${report.version}\` (working tree) | ${current?.packed ?? 'not measured'} | ${current?.unpacked ?? 'not measured'} | ${current?.files ?? 'not measured'} |`);
  } else {
    lines.push('Not measured. Pass `--sizes`.');
  }
  lines.push('', '## Toolchain', '', ...Object.entries(report.toolchain).map(([name, value]) => `- ${name}: ${value}`), '');
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const baseIndex = args.indexOf('--base');
  const base = baseIndex >= 0 ? args[baseIndex + 1] : DEFAULT_BASE;
  if (!base || base.startsWith('--')) throw new Error('--base requires a tag.');
  const check = args.includes('--check');
  const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));

  const before = gitTree(base);
  const after = workingTree();
  const baseSurfaces = collectSurfaces(before.read, before.files);
  const currentSurfaces = collectSurfaces(after.read, after.files);
  if (args.includes('--print-changes')) {
    process.stdout.write(formatExpected(compareSurfaces(baseSurfaces, currentSurfaces, {}), base));
    return;
  }
  const diff = compareSurfaces(baseSurfaces, currentSurfaces);
  const unexpected = Object.entries(diff).flatMap(([name, entry]) => entry.unexpected.map((line) => `${name}: ${line}`));

  if (check) {
    if (unexpected.length) {
      console.error(`Compatibility report: unexpected differences from ${base}:`);
      for (const line of unexpected) console.error(`  ${line}`);
      process.exitCode = 1;
    } else {
      const removed = Object.values(diff).reduce((sum, entry) => sum + entry.removed.length, 0);
      console.log(`Compatibility report: ${removed} removal(s) from ${base}, all expected.`);
    }
    return;
  }

  const report = {
    version: pkg.version,
    base,
    head: git(['rev-parse', '--short', 'HEAD']).trim() + (git(['status', '--porcelain']).trim() ? ' (with uncommitted changes)' : ''),
    surfaces: Object.fromEntries(
      Object.entries(diff).map(([name, entry]) => [
        name,
        {
          before: baseSurfaces[name]?.list.length ?? 0,
          after: currentSurfaces[name]?.list.length ?? 0,
          ...entry,
        },
      ]),
    ),
    memberLevelNotes: MEMBER_LEVEL_NOTES,
    parity: args.includes('--run-parity') ? runParity() : parityFromGates(releaseSteps(process.env.ASTRO_AEO_RELEASE_STEPS)),
    gates: releaseSteps(process.env.ASTRO_AEO_RELEASE_STEPS),
    sizes: args.includes('--sizes') ? measureSizes(base) : null,
    toolchain: toolchain(),
  };
  const stem = join(EVIDENCE_DIR, `${pkg.version}-compatibility-report`);
  writeFileSync(`${stem}.json`, `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(`${stem}.md`, renderMarkdown(report));
  console.log(`Wrote ${relative(REPO_ROOT, stem)}.md and .json.`);
  if (unexpected.length) {
    console.error(`Unexpected differences from ${base}:`);
    for (const line of unexpected) console.error(`  ${line}`);
    process.exitCode = 1;
  }
  const failedParity = (report.parity ?? []).filter((entry) => entry.status === 'failed' || entry.status === 'not run');
  if (failedParity.length) {
    console.error(`Byte-parity tests failed or did not run: ${failedParity.map((entry) => `${entry.test} (${entry.status})`).join(', ')}`);
    process.exitCode = 1;
  }
}

if (isEntryPoint(import.meta.url)) await main();
