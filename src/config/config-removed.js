// @ts-check
// The 1.0 configuration spelling, removed in 2.0. The table stays so a 1.0 config
// fails with the exact canonical replacement instead of being silently ignored.
import { AeoConfigError } from '../shared/errors.js';
import { getPath, isPlainObject, setPath } from '../shared/object-path.js';

/**
 * @typedef {object} LegacyMove
 * @property {string} from            Dotted path in the 1.0 config.
 * @property {string} to              Dotted path in the canonical config.
 * @property {string} section         Canonical section the key belongs to.
 * @property {string} group           1.0 block name, or '' for the top-level scalars.
 * @property {(v: any) => any} [map]  Value conversion when the shape changed, not just the name.
 * @property {string} [supersededBy]  A 1.0 alias that wins over this one when both are set.
 */

/** @type {LegacyMove[]} */
export const LEGACY_MOVES = [
  { from: 'include', to: 'pages.include', section: 'pages', group: '' },
  { from: 'exclude', to: 'pages.exclude', section: 'pages', group: '' },
  { from: 'respectNoindex', to: 'pages.respectNoindex', section: 'pages', group: '' },
  { from: 'stripTitleSuffix', to: 'pages.stripTitleSuffix', section: 'pages', group: '' },

  { from: 'dotmd.enabled', to: 'markdown.enabled', section: 'markdown', group: 'dotmd' },
  { from: 'dotmd.linkTag', to: 'markdown.alternateLink', section: 'markdown', group: 'dotmd' },
  {
    from: 'dotmd.includeLastModified',
    to: 'markdown.includeLastModified',
    section: 'markdown',
    group: 'dotmd',
  },
  { from: 'dotmd.frontmatter', to: 'markdown.frontmatter', section: 'markdown', group: 'dotmd' },
  {
    from: 'dotmd.dotmdMetadata',
    to: 'markdown.frontmatter',
    section: 'markdown',
    group: 'dotmd',
    supersededBy: 'dotmd.frontmatter',
  },

  { from: 'llmsTxt.enabled', to: 'corpus.index.enabled', section: 'corpus', group: 'llmsTxt' },
  { from: 'llmsTxt.sections', to: 'corpus.index.sections', section: 'corpus', group: 'llmsTxt' },
  {
    from: 'llmsTxt.defaultSection',
    to: 'corpus.index.defaultSection',
    section: 'corpus',
    group: 'llmsTxt',
  },
  {
    from: 'llmsTxt.includeDescriptions',
    to: 'corpus.index.includeDescriptions',
    section: 'corpus',
    group: 'llmsTxt',
  },
  {
    from: 'llmsTxt.showLastmod',
    to: 'corpus.index.showLastModified',
    section: 'corpus',
    group: 'llmsTxt',
  },
  {
    from: 'llmsTxt.includeNoDotmd',
    to: 'corpus.index.includeHtmlOnly',
    section: 'corpus',
    group: 'llmsTxt',
  },

  {
    from: 'llmsFullTxt.enabled',
    to: 'corpus.full.enabled',
    section: 'corpus',
    group: 'llmsFullTxt',
  },
  { from: 'llmsFullTxt.mode', to: 'corpus.full.mode', section: 'corpus', group: 'llmsFullTxt' },

  { from: 'urlMap.enabled', to: 'corpus.urlMap.enabled', section: 'corpus', group: 'urlMap' },
  {
    from: 'urlMap.outputFilepath',
    to: 'corpus.urlMap.outputFilepath',
    section: 'corpus',
    group: 'urlMap',
  },

  {
    from: 'sitemap.enabled',
    to: 'discovery.sitemap.mode',
    section: 'discovery',
    group: 'sitemap',
    map: (v) => (v ? 'auto' : 'external'),
  },
  {
    from: 'sitemap.options',
    to: 'discovery.sitemap.options',
    section: 'discovery',
    group: 'sitemap',
  },

  {
    from: 'sitemapAlias.enabled',
    to: 'discovery.sitemap.alias.enabled',
    section: 'discovery',
    group: 'sitemapAlias',
  },
  {
    from: 'sitemapAlias.sourceFilename',
    to: 'discovery.sitemap.alias.sourceFilename',
    section: 'discovery',
    group: 'sitemapAlias',
  },
  {
    from: 'sitemapAlias.outputFilename',
    to: 'discovery.sitemap.alias.outputFilename',
    section: 'discovery',
    group: 'sitemapAlias',
  },

  {
    from: 'robotsTxt.enabled',
    to: 'discovery.robots.enabled',
    section: 'discovery',
    group: 'robotsTxt',
  },
  {
    from: 'robotsTxt.universalAllow',
    to: 'discovery.robots.universalAllow',
    section: 'discovery',
    group: 'robotsTxt',
  },
  {
    from: 'robotsTxt.allow',
    to: 'discovery.robots.allow',
    section: 'discovery',
    group: 'robotsTxt',
  },
  {
    from: 'robotsTxt.disallow',
    to: 'discovery.robots.disallow',
    section: 'discovery',
    group: 'robotsTxt',
  },
  {
    from: 'robotsTxt.includeSitemap',
    to: 'discovery.robots.includeSitemap',
    section: 'discovery',
    group: 'robotsTxt',
  },
  {
    from: 'robotsTxt.sitemapPath',
    to: 'discovery.robots.sitemapPath',
    section: 'discovery',
    group: 'robotsTxt',
  },
  {
    from: 'robotsTxt.includeLlmsTxt',
    to: 'discovery.robots.includeLlmsTxt',
    section: 'discovery',
    group: 'robotsTxt',
  },
  {
    from: 'robotsTxt.extraLines',
    to: 'discovery.robots.extraLines',
    section: 'discovery',
    group: 'robotsTxt',
  },

  {
    from: 'domainProfile.enabled',
    to: 'site.profile.enabled',
    section: 'site.profile',
    group: 'domainProfile',
  },
  {
    from: 'domainProfile.name',
    to: 'site.profile.name',
    section: 'site.profile',
    group: 'domainProfile',
  },
  {
    from: 'domainProfile.description',
    to: 'site.profile.description',
    section: 'site.profile',
    group: 'domainProfile',
  },
  {
    from: 'domainProfile.website',
    to: 'site.profile.website',
    section: 'site.profile',
    group: 'domainProfile',
  },
  {
    from: 'domainProfile.email',
    to: 'site.profile.email',
    section: 'site.profile',
    group: 'domainProfile',
  },
  {
    from: 'domainProfile.contact',
    to: 'site.profile.email',
    section: 'site.profile',
    group: 'domainProfile',
    supersededBy: 'domainProfile.email',
  },
  {
    from: 'domainProfile.logo',
    to: 'site.profile.logo',
    section: 'site.profile',
    group: 'domainProfile',
  },
  {
    from: 'domainProfile.sameAs',
    to: 'site.profile.sameAs',
    section: 'site.profile',
    group: 'domainProfile',
  },
  {
    from: 'domainProfile.entityType',
    to: 'site.profile.entityType',
    section: 'site.profile',
    group: 'domainProfile',
  },
];

/**
 * @typedef {object} LiftResult
 * @property {Record<string, any>} lifted                 1.0 values rewritten onto canonical paths.
 * @property {Map<string, LegacyMove[]>} movesBySection   Which moves fired, grouped by canonical section.
 */

/**
 * @param {Record<string, any>} userConfig
 * @returns {LiftResult}
 */
export function liftLegacy(userConfig) {
  /** @type {Record<string, any>} */
  const lifted = {};
  /** @type {Map<string, LegacyMove[]>} */
  const movesBySection = new Map();

  for (const move of LEGACY_MOVES) {
    const value = getPath(userConfig, move.from);
    if (value === undefined) continue;
    if (move.supersededBy && getPath(userConfig, move.supersededBy) !== undefined) continue;

    setPath(lifted, move.to, move.map ? move.map(value) : value);
    const list = movesBySection.get(move.section) ?? [];
    list.push(move);
    movesBySection.set(move.section, list);
  }

  return { lifted, movesBySection };
}

/** 1.0 top-level names. Each one is removed, whatever it contains. */
export const REMOVED_TOP_LEVEL = [...new Set(LEGACY_MOVES.map((move) => move.from.split('.')[0]))];

/** Where each removed 1.0 block now lives, for a block with no recognized key inside. */
const BLOCK_DESTINATIONS = new Map(
  LEGACY_MOVES.filter((move) => move.group).map((move) => [
    move.group,
    move.group === 'sitemap' ? 'discovery.sitemap' : move.to.split('.').slice(0, -1).join('.'),
  ]),
);

export const MIGRATION_GUIDE =
  'See "Migrating to 2.0" in the astro-aeo README: https://github.com/ZAAI-com/Astro-AEO#migrating-to-20';

/** Read result for a key whose getter throws: the key is present, its value unknown. */
const UNREADABLE = Symbol('unreadable');

/**
 * Throws when the configuration still uses a key removed in 2.0. The message names
 * every removed path with its canonical path and prints the replacement block.
 * Keys set to `undefined` are ignored. Building the message never throws anything
 * but the `AeoConfigError`, whatever values the configuration holds.
 *
 * @param {Record<string, any>} userConfig
 * @returns {void}
 */
export function assertNoRemovedKeys(userConfig) {
  if (!isPlainObject(userConfig)) return;
  /** @param {string} path @returns {any} */
  const read = (path) => {
    try {
      return getPath(userConfig, path);
    } catch {
      return UNREADABLE;
    }
  };
  /** @type {string[]} */
  const lines = [];
  for (const name of REMOVED_TOP_LEVEL) {
    const block = read(name);
    if (block === undefined) continue;
    // An unreadable block still names its own top-level move (`exclude` ->
    // `pages.exclude`); a grouped block has none and falls back to its destination.
    const moves =
      block === UNREADABLE
        ? LEGACY_MOVES.filter((move) => move.from === name)
        : LEGACY_MOVES.filter(
            (move) =>
              (move.from === name || move.from.startsWith(`${name}.`)) &&
              read(move.from) !== undefined,
          );
    if (moves.length === 0) {
      lines.push(`  ${name} -> ${BLOCK_DESTINATIONS.get(name) ?? name}`);
      continue;
    }
    for (const move of moves) {
      lines.push(`  ${move.from} -> ${move.to}${mappedNote(move, read(move.from))}`);
    }
  }
  if (lines.length === 0) return;

  /** @type {string[]} */
  let replacement;
  try {
    const rendered = renderReplacement(userConfig);
    replacement = rendered ? ['Replace them with:', '', rendered] : [];
  } catch {
    replacement = ['The replacement block could not be printed for these values.'];
  }
  throw new AeoConfigError(
    [
      'astro-aeo: these 1.0 configuration keys were removed in 2.0:',
      ...lines,
      ...replacement,
      MIGRATION_GUIDE,
    ].join('\n'),
  );
}

/**
 * @param {LegacyMove} move
 * @param {any} value
 * @returns {string}  ` (old becomes new)`, or '' when there is nothing to explain.
 */
function mappedNote(move, value) {
  if (!move.map || value === UNREADABLE) return '';
  try {
    return ` (${describeMapped(move, value)})`;
  } catch {
    return '';
  }
}

/**
 * @param {LegacyMove} move
 * @param {any} value
 * @returns {string}
 */
function describeMapped(move, value) {
  const mapped = /** @type {(v: any) => any} */ (move.map)(value);
  const state = renderState();
  // One line, so an object value cannot break the `from -> to` list. Strings are
  // JSON-escaped, so every newline here is layout.
  /** @param {any} entry */
  const inline = (entry) => renderMigrationValue(entry, 0, state).replace(/\n\s*/g, ' ');
  return `${inline(value)} becomes ${inline(mapped)}`;
}

/**
 * @param {Record<string, any>} userConfig
 * @returns {string | null}  null when there is nothing to migrate.
 */
export function printMigration(userConfig) {
  const replacement = renderReplacement(userConfig);
  return replacement
    ? `astro-aeo: canonical replacement for your 1.0 keys:\n\n${replacement}`
    : null;
}

/**
 * @typedef {object} RenderState
 * @property {boolean} hasFunction   A function was printed as a placeholder.
 * @property {boolean} hasCircular   A value that contains itself was printed as a placeholder.
 * @property {WeakSet<object>} seen  Containers on the current rendering path.
 */

/** @returns {RenderState} */
function renderState() {
  return { hasFunction: false, hasCircular: false, seen: new WeakSet() };
}

/**
 * @param {Record<string, any>} userConfig
 * @returns {string | null}
 */
function renderReplacement(userConfig) {
  const { lifted, movesBySection } = liftLegacy(userConfig);
  if (movesBySection.size === 0) return null;

  const state = renderState();
  const body = renderBlock(lifted, 1, state);
  return [
    body,
    '',
    state.hasFunction ? 'Functions are printed as placeholders, copy those by hand.' : null,
    state.hasCircular ? 'Circular values are printed as placeholders, copy those by hand.' : null,
    ...mergeNotes(userConfig, lifted, movesBySection),
  ]
    .filter((line) => line !== null)
    .join('\n');
}

/**
 * The printed block holds only migrated keys. Pasted next to a canonical section the
 * config already has, one of the two keys would silently replace the other, so name
 * every such section, and every key set in both spellings, instead of choosing.
 *
 * @param {Record<string, any>} userConfig
 * @param {Record<string, any>} lifted
 * @param {Map<string, LegacyMove[]>} movesBySection
 * @returns {string[]}
 */
function mergeNotes(userConfig, lifted, movesBySection) {
  /** @type {string[]} */
  const notes = [];
  for (const section of Object.keys(lifted)) {
    if (userConfig[section] === undefined) continue;
    notes.push(
      `Your config already has a "${section}" block: merge these keys into it. ` +
        `A second "${section}" key would replace the first.`,
    );
  }
  const checked = new Set();
  for (const moves of movesBySection.values()) {
    for (const move of moves) {
      if (checked.has(move.to)) continue;
      checked.add(move.to);
      if (getPath(userConfig, move.to) !== undefined) {
        notes.push(`${move.to} is set in both spellings; keep one value.`);
      }
    }
  }
  return notes;
}

/**
 * @param {Record<string, any>} value
 * @param {number} depth
 * @param {RenderState} state
 * @returns {string}
 */
function renderBlock(value, depth, state) {
  const pad = '  '.repeat(depth);
  return Object.keys(value)
    .map((key) => {
      const next = value[key];
      return `${pad}${renderPropertyKey(key)}: ${renderMigrationValue(next, depth, state)},`;
    })
    .join('\n');
}

/** @param {string} key @returns {string} */
function renderPropertyKey(key) {
  if (key === '__proto__') return `[${JSON.stringify(key)}]`;
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
}

/**
 * @param {any} value
 * @param {number} depth
 * @param {RenderState} state
 * @returns {string}
 */
function renderMigrationValue(value, depth, state) {
  if (typeof value === 'function') {
    state.hasFunction = true;
    return 'undefined /* TODO */';
  }
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return 'Number.NaN';
    if (value === Infinity) return 'Infinity';
    if (value === -Infinity) return '-Infinity';
    if (Object.is(value, -0)) return '-0';
    return String(value);
  }
  if (typeof value === 'bigint') return `${value}n`;
  if (value instanceof RegExp) {
    return `new RegExp(${JSON.stringify(value.source)}, ${JSON.stringify(value.flags)})`;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? 'new Date(Number.NaN)'
      : `new Date(${JSON.stringify(value.toISOString())})`;
  }
  if (
    value instanceof Set ||
    value instanceof Map ||
    Array.isArray(value) ||
    isPlainObject(value)
  ) {
    // Only containers on the current path count, so a value shared by two keys
    // still prints twice; one that contains itself would recurse forever.
    if (state.seen.has(value)) {
      state.hasCircular = true;
      return 'undefined /* circular */';
    }
    state.seen.add(value);
    try {
      return renderContainer(value, depth, state);
    } finally {
      state.seen.delete(value);
    }
  }
  return stringifyOther(value, state);
}

/** Stands in for a cycle inside `JSON.stringify`; no configuration string holds it. */
const CIRCULAR = '\u0000astro-aeo-circular\u0000';

/**
 * Class instances and other non-plain values print as JSON (so `toJSON` still
 * applies). A cycle inside one prints the circular placeholder instead of throwing.
 * @param {any} value
 * @param {RenderState} state
 * @returns {string}
 */
function stringifyOther(value, state) {
  /** @type {object[]} */
  const path = [];
  const json = JSON.stringify(value, function (_key, next) {
    if (typeof next !== 'object' || next === null) return next;
    // `this` is the object holding `next`; drop entries that are no longer above it.
    while (path.length > 0 && path[path.length - 1] !== this) path.pop();
    if (path.includes(next)) {
      state.hasCircular = true;
      return CIRCULAR;
    }
    path.push(next);
    return next;
  });
  if (json === undefined) return 'undefined';
  return json.replaceAll(JSON.stringify(CIRCULAR), 'undefined /* circular */');
}

/**
 * @param {Set<any> | Map<any, any> | any[] | Record<string, any>} value
 * @param {number} depth
 * @param {RenderState} state
 * @returns {string}
 */
function renderContainer(value, depth, state) {
  if (value instanceof Set) return `new Set(${renderMigrationValue([...value], depth, state)})`;
  if (value instanceof Map) return `new Map(${renderMigrationValue([...value], depth, state)})`;
  if (Array.isArray(value)) {
    return `[${value.map((entry) => renderMigrationValue(entry, depth, state)).join(', ')}]`;
  }
  if (Object.keys(value).length === 0) return '{}';
  const pad = '  '.repeat(depth);
  return `{\n${renderBlock(value, depth + 1, state)}\n${pad}}`;
}
