// @ts-check
// Validators for i18n, cache, robots.txt and IndexNow options.
import { isIP } from 'node:net';
import { isPlainObject } from '../../base/shared/object-path.js';
import { AeoConfigError } from '../../base/shared/errors.js';
import { assertExactPathname } from '../../base/output/artifact-path.js';
import { isPublicIp } from '../../base/shared/node/public-ip.js';
import { assertOnlyKeys, assertOptionObject, resolveBoolean, validateStringArray } from './primitives.js';

/**
 * @param {import('../../entries/index.js').I18nOptions | undefined} input
 * @returns {Required<import('../../entries/index.js').I18nOptions>}
 */
export function validateI18nOptions(input = {}) {
  assertOptionObject(input, 'i18n');
  const indexes = input.indexes ?? 'auto';
  const unresolvedLanguage = input.unresolvedLanguage ?? 'default';
  if (!['auto', 'global', 'locale', 'both'].includes(indexes)) {
    throw new AeoConfigError('astro-aeo: i18n.indexes must be "auto", "global", "locale", or "both".');
  }
  if (!['default', 'error', 'exclude'].includes(unresolvedLanguage)) {
    throw new AeoConfigError('astro-aeo: i18n.unresolvedLanguage must be "default", "error", or "exclude".');
  }
  return /** @type {Required<import('../../entries/index.js').I18nOptions>} */ ({ indexes, unresolvedLanguage });
}

/**
 * @param {import('../../entries/index.js').CacheOptions | undefined} input
 * @returns {Required<import('../../entries/index.js').CacheOptions>}
 */
export function validateCacheOptions(input = {}) {
  assertOptionObject(input, 'cache');
  return { enabled: resolveBoolean(input.enabled, 'cache.enabled', true) };
}

/**
 * @param {import('../../entries/index.js').DiscoveryRobotsOptions | undefined} input
 * @returns {Required<Omit<import('../../entries/index.js').DiscoveryRobotsOptions, 'includeSitemap' | 'sitemapPath' | 'contentSignals'>> & { includeSitemap?: boolean; sitemapPath?: string; contentSignals?: import('../../entries/index.js').ContentSignalsOptions }}
 */
export function validateRobotsOptions(input = {}) {
  assertOptionObject(input, 'discovery.robots');
  const policy = input.policy ?? 'custom';
  if (!['custom', 'open', 'search-open-training-closed', 'retrieval-only', 'closed'].includes(policy)) {
    throw new AeoConfigError('astro-aeo: discovery.robots.policy must be "custom", "open", "search-open-training-closed", "retrieval-only", or "closed".');
  }
  if (policy !== 'custom' && input.universalAllow !== undefined) {
    throw new AeoConfigError('astro-aeo: discovery.robots.universalAllow cannot be configured with a crawler policy preset.');
  }
  const allow = validateStringArray(input.allow, 'discovery.robots.allow');
  const disallow = validateStringArray(input.disallow, 'discovery.robots.disallow');
  if (policy !== 'custom') {
    for (const token of [...allow, ...disallow]) {
      if (!/^[^\s\u0000-\u001f\u007f]+$/u.test(token)) {
        throw new AeoConfigError('astro-aeo: crawler policy allow and disallow overrides must be non-empty user-agent tokens without whitespace or control characters.');
      }
    }
    const allowed = new Set(allow.map((token) => token.toLowerCase()));
    const overlap = disallow.find((token) => allowed.has(token.toLowerCase()));
    if (overlap !== undefined) {
      throw new AeoConfigError(`astro-aeo: discovery.robots.allow and discovery.robots.disallow overlap at "${overlap}".`);
    }
  }
  let contentSignals;
  if (input.contentSignals !== undefined) {
    if (!isPlainObject(input.contentSignals)) {
      throw new AeoConfigError('astro-aeo: discovery.robots.contentSignals must be an object.');
    }
    for (const key of /** @type {const} */ (['search', 'aiInput', 'aiTrain'])) {
      if (typeof input.contentSignals[key] !== 'boolean') {
        throw new AeoConfigError(`astro-aeo: discovery.robots.contentSignals.${key} must be explicitly set to a boolean.`);
      }
    }
    contentSignals = /** @type {import('../../entries/index.js').ContentSignalsOptions} */ ({
      search: input.contentSignals.search,
      aiInput: input.contentSignals.aiInput,
      aiTrain: input.contentSignals.aiTrain,
    });
  }
  if (input.includeSitemap !== undefined && typeof input.includeSitemap !== 'boolean') {
    throw new AeoConfigError('astro-aeo: discovery.robots.includeSitemap must be a boolean when supplied.');
  }
  if (input.sitemapPath !== undefined && typeof input.sitemapPath !== 'string') {
    throw new AeoConfigError('astro-aeo: discovery.robots.sitemapPath must be a string.');
  }
  return /** @type {any} */ ({
    enabled: resolveBoolean(input.enabled, 'discovery.robots.enabled', false),
    policy,
    universalAllow: resolveBoolean(input.universalAllow, 'discovery.robots.universalAllow', true),
    allow,
    disallow,
    includeSitemap: input.includeSitemap,
    sitemapPath: input.sitemapPath,
    includeLlmsTxt: resolveBoolean(input.includeLlmsTxt, 'discovery.robots.includeLlmsTxt', true),
    extraLines: validateStringArray(input.extraLines, 'discovery.robots.extraLines'),
    ...(contentSignals === undefined ? {} : { contentSignals }),
  });
}

/**
 * @param {import('../../entries/index.js').DiscoveryIndexNowOptions | undefined} input
 * @param {{ warn: (message: string) => void } | undefined} logger
 * @returns {import('../../entries/index.js').ResolvedIndexNowOptions}
 */
export function validateIndexNowOptions(input = {}, logger) {
  assertOptionObject(input, 'discovery.indexNow');
  const state = input.state ?? 'public';
  // Stateless mode has no earlier state to diff against, so it submits all current URLs.
  let submit = input.submit ?? (state === 'stateless' ? 'all' : 'changed');
  if (!['changed', 'all'].includes(submit)) {
    throw new AeoConfigError('astro-aeo: discovery.indexNow.submit must be "changed" or "all".');
  }
  if (!['public', 'private', 'stateless'].includes(state)) {
    throw new AeoConfigError('astro-aeo: discovery.indexNow.state must be "public", "private", or "stateless".');
  }
  if (state === 'stateless' && input.submit === 'changed') {
    submit = 'all';
    logger?.warn('astro-aeo: discovery.indexNow.state "stateless" submits all current URLs; submit "changed" was resolved to "all".');
  }
  const key = validateIndexNowKey(input.key, 'discovery.indexNow.key', true);
  const keyLocation = validateKeyLocation(input.keyLocation, 'discovery.indexNow.keyLocation');
  /** @type {import('../../entries/index.js').IndexNowOriginOptions[]} */
  let origins = [];
  if (input.origins !== undefined) {
    if (!Array.isArray(input.origins)) {
      throw new AeoConfigError('astro-aeo: discovery.indexNow.origins must be an array.');
    }
    const seen = new Set();
    origins = input.origins.map((entry, index) => {
      const label = `discovery.indexNow.origins[${index}]`;
      if (!isPlainObject(entry)) {
        throw new AeoConfigError(`astro-aeo: ${label} must be an origin descriptor.`);
      }
      assertOnlyKeys(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (entry)), ['origin', 'key', 'keyLocation'], label);
      const origin = validateIndexNowOrigin(entry.origin, `${label}.origin`);
      if (seen.has(origin)) {
        throw new AeoConfigError(`astro-aeo: discovery.indexNow.origins contains duplicate origin "${origin}".`);
      }
      seen.add(origin);
      const originKey = entry.key === undefined ? undefined : validateIndexNowKey(entry.key, `${label}.key`, false);
      const originKeyLocation = validateKeyLocation(entry.keyLocation, `${label}.keyLocation`);
      return {
        origin,
        ...(originKey === undefined ? {} : { key: originKey }),
        ...(originKeyLocation === undefined ? {} : { keyLocation: originKeyLocation }),
      };
    });
  }
  return /** @type {import('../../entries/index.js').ResolvedIndexNowOptions} */ ({
    enabled: resolveBoolean(input.enabled, 'discovery.indexNow.enabled', false),
    submit,
    state,
    strict: resolveBoolean(input.strict, 'discovery.indexNow.strict', false),
    key,
    keyLocation,
    origins,
  });
}

/**
 * @param {import('../../entries/index.js').IndexNowKeySource | undefined} input
 * @param {string} label
 * @param {boolean} useDefault
 * @returns {import('../../entries/index.js').IndexNowKeySource | undefined}
 */
function validateIndexNowKey(input, label, useDefault) {
  if (input === undefined) {
    return useDefault ? { source: 'env', name: 'ASTRO_AEO_INDEXNOW_KEY' } : undefined;
  }
  if (!isPlainObject(input) || !['env', 'file'].includes(input.source)) {
    throw new AeoConfigError(`astro-aeo: ${label}.source must be "env" or "file".`);
  }
  assertOnlyKeys(input, input.source === 'env' ? ['source', 'name'] : ['source', 'path'], label);
  if (input.source === 'env') {
    if ('path' in input && input.path !== undefined) {
      throw new AeoConfigError(`astro-aeo: ${label}.path is valid only when source is "file".`);
    }
    const name = input.name ?? 'ASTRO_AEO_INDEXNOW_KEY';
    if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      throw new AeoConfigError(`astro-aeo: ${label}.name must be a valid environment variable name.`);
    }
    return { source: 'env', name };
  }
  if ('name' in input && input.name !== undefined) {
    throw new AeoConfigError(`astro-aeo: ${label}.name is valid only when source is "env".`);
  }
  if (typeof input.path !== 'string' || input.path.trim() === '' || input.path.includes('\0')) {
    throw new AeoConfigError(`astro-aeo: ${label}.path must be a non-empty local file path.`);
  }
  return { source: 'file', path: input.path };
}

/** @param {unknown} value @param {string} label */
function validateKeyLocation(value, label) {
  if (value === undefined) return undefined;
  try {
    return assertExactPathname(value, label);
  } catch (error) {
    throw new AeoConfigError(`astro-aeo: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** @param {unknown} value @param {string} label */
function validateIndexNowOrigin(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AeoConfigError(`astro-aeo: ${label} must be a public HTTPS origin.`);
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new AeoConfigError(`astro-aeo: ${label} must be a public HTTPS origin.`);
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash || (parsed.port && parsed.port !== '443')) {
    throw new AeoConfigError(`astro-aeo: ${label} must contain only an HTTPS host on port 443.`);
  }
  // IndexNow only serves public origins. Localhost names and any literal
  // loopback, link-local, or private address are rejected up front; DNS names
  // are re-checked against their resolved addresses by the submit transport.
  const bracketed = parsed.hostname.startsWith('[') && parsed.hostname.endsWith(']') ? parsed.hostname.slice(1, -1) : parsed.hostname;
  // A single trailing dot is the fully qualified spelling of the same name, so
  // `localhost.` must be rejected exactly like `localhost`.
  const host = bracketed.endsWith('.') ? bracketed.slice(0, -1) : bracketed;
  const isLocalName = host === 'localhost' || host.endsWith('.localhost');
  if (isLocalName || (isIP(host) !== 0 && !isPublicIp(host))) {
    throw new AeoConfigError(`astro-aeo: ${label} must be a public HTTPS origin.`);
  }
  return parsed.origin;
}
