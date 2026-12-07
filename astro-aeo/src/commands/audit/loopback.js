// @ts-check
import { isLoopbackHostname } from '../../base/shared/html/canonical.js';
import { assertSafeUrl } from '../../graph/schema/json.js';
import { createFinding } from './finding.js';

/** @typedef {import('../../entries/index.js').Finding} Finding */

/**
 * `--allow-loopback`: a development build whose `site` is a loopback origin
 * (`http://localhost:4322`) fails the schema graph validator for every URL on
 * that origin. With the flag, the page scan replaces each schema finding whose
 * only cause is that origin with one info note. A loopback URL on another
 * origin, and a value that is unsafe for any other reason, keep their errors.
 * The build's diagnostics manifest carries no URL, so its findings are never
 * replaced.
 */

/** The schema graph codes a loopback site origin can cause, in report order. */
export const LOOPBACK_CODES = Object.freeze(['schema.invalid-validation-url', 'schema.unsafe-url', 'schema.invalid-id', 'schema.invalid-reference', 'schema.relative-url-base-missing']);

export const LOOPBACK_RULE = 'audit-loopback-site-allowed';

// A public stand-in for the loopback host: a value passes with it only if the host was its sole defect.
const PLACEHOLDER_HOST = 'example.com';

/**
 * The site's own origin when it is an `http:` or `https:` loopback origin.
 * @param {string | undefined} siteUrl
 * @returns {string | undefined}
 */
export function loopbackSiteOrigin(siteUrl) {
  if (!siteUrl) return undefined;
  try {
    const url = new URL(siteUrl);
    return /^https?:$/.test(url.protocol) && isLoopbackHostname(url.hostname) ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether the validator's finding at `pointer` is caused only by the loopback
 * origin: the offending value is re-checked the way the validator checked it,
 * with that origin (in the value and in the document canonical it resolves
 * against) swapped for a public host. A value the pointer cannot reach is never
 * replaced.
 *
 * @param {{ code: string; message: string; pointer?: string }} finding
 * @param {Record<string, unknown>} entity the entity as validated, without `@context`
 * @param {string | undefined} canonical the document canonical given to the validator
 * @param {string} origin the site's loopback origin
 */
export function causedOnlyByLoopback(finding, entity, canonical, origin) {
  if (!LOOPBACK_CODES.includes(finding.code)) return false;
  if (finding.code === 'schema.invalid-validation-url') {
    return finding.message.startsWith('Document canonical ') && canonical !== undefined && passesWithout(canonical, undefined, false, origin);
  }
  if (finding.pointer === undefined) return false;
  const pointer = finding.code === 'schema.invalid-reference' ? finding.pointer.replace(/^\/entries\/0\/entity(?=\/|$)/, '') : finding.pointer;
  const value = valueAt(entity, pointer);
  if (typeof value !== 'string') return false;
  // The validator resolved against the canonical only when the canonical itself passed.
  /** @type {URL | undefined} */
  let base;
  let baseSwapped = false;
  if (canonical !== undefined) {
    try {
      const parsed = new URL(canonical);
      base = swapped(parsed, origin);
      assertSafeUrl(base, 'Document canonical');
      baseSwapped = base !== parsed;
    } catch {
      base = undefined;
    }
  }
  return passesWithout(value, base, baseSwapped, origin);
}

/**
 * @param {string} value @param {URL | undefined} base @param {boolean} baseSwapped @param {string} origin
 */
function passesWithout(value, base, baseSwapped, origin) {
  let parsed;
  try {
    parsed = base === undefined ? new URL(value) : new URL(value, base);
  } catch {
    return false;
  }
  // Nothing to swap: the loopback origin is not what this value fails on.
  if (parsed.origin !== origin && !baseSwapped) return false;
  try {
    assertSafeUrl(swapped(parsed, origin), 'Schema URL');
    return true;
  } catch {
    return false;
  }
}

/** The same URL with the loopback origin's host replaced; credentials, path and fragment stay. @param {URL} url @param {string} origin */
function swapped(url, origin) {
  if (url.origin !== origin) return url;
  const copy = new URL(url.href);
  copy.hostname = PLACEHOLDER_HOST;
  copy.port = '';
  return copy;
}

/** @param {unknown} root @param {string} pointer */
function valueAt(root, pointer) {
  if (pointer === '') return root;
  if (!pointer.startsWith('/')) return undefined;
  let value = root;
  for (const raw of pointer.slice(1).split('/')) {
    const key = raw.replaceAll('~1', '/').replaceAll('~0', '~');
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
    value = /** @type {Record<string, unknown>} */ (value)[key];
  }
  return value;
}

/**
 * Marks a page-scan finding caused only by the loopback origin. A symbol key never
 * reaches JSON; `collapseLoopback` removes every marked finding before a report exists.
 */
export const LOOPBACK_ONLY = Symbol('astro-aeo.loopbackOnly');

/**
 * Replace the marked findings with one note, or leave the list as it is when none is marked.
 * Run after any deduplication, so the note counts exactly the findings it stands for.
 * @param {Finding[]} findings @param {string} origin
 * @returns {Finding[]}
 */
export function collapseLoopback(findings, origin) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  const kept = findings.filter((finding) => {
    if (!(/** @type {any} */ (finding)[LOOPBACK_ONLY])) return true;
    counts.set(finding.ruleId, (counts.get(finding.ruleId) ?? 0) + 1);
    return false;
  });
  if (counts.size === 0) return findings;
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  const parts = LOOPBACK_CODES.filter((code) => counts.has(code)).map((code) => `${counts.get(code)} ${code}`);
  kept.push(
    createFinding({
      ruleId: LOOPBACK_RULE,
      severity: 'info',
      message: `The site ${origin} is a loopback development build: --allow-loopback replaced ${total} page-scan finding(s) caused only by that origin (${parts.join(', ')}). Build diagnostics are not replaced.`,
      url: origin,
    }),
  );
  return kept;
}
