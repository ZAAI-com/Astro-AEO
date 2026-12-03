// @ts-check
// Request-scoped state the middleware modules share. Each value here must exist
// exactly once per module graph: the in-process rewrite registry and the
// development loopback paths are read by `isInternalAeoRequest`, which the
// generated analytics middleware imports through the public entry.
import { COLLECT_FLAG } from '../page/page-marker.js';
import { inspectRootPathname } from '../shared/match.js';
import { RUNTIME } from './runtime-config.js';

// Paths currently being re-requested over the development loopback. Astro blanks
// request headers for prerendered routes, so the loopback request cannot carry a
// marker of its own and the path is the only signal available. The window is one
// serial fetch wide, and a concurrent visitor to the same path would at worst see
// the page's own marker comment.
/** @type {Set<string>} */
export const LOOPBACK_COLLECT_PATHS = new Set();
export const INTERNAL_REQUEST_HEADER = 'x-astro-aeo-internal';
export const INTERNAL_PURPOSE_HEADER = 'x-astro-aeo-internal-purpose';
export const CORPUS_PURPOSE = 'corpus';
/** @type {WeakMap<object, { collect: boolean; corpus: boolean }>} */
export const INTERNAL_REWRITES = new WeakMap();
export const ASTRO_FETCH_STATE = Symbol.for('astro.fetchState');
export const ASTRO_6_LEGACY_PIPELINE = Symbol.for('astro.pipeline');

/**
 * Scope the component source marker to a single in-process render. The trusted
 * reentry state lives in a WeakMap keyed by Astro's shared locals object, never
 * in an application-visible request header.
 * @template T
 * @param {import('astro').APIContext} context
 * @param {boolean} collect
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
export async function withCollectionFlag(context, collect, run) {
  const locals = /** @type {Record<string, unknown>} */ (context.locals);
  const hadValue = Object.prototype.hasOwnProperty.call(locals, COLLECT_FLAG);
  const previous = locals[COLLECT_FLAG];
  if (collect) locals[COLLECT_FLAG] = true;
  else delete locals[COLLECT_FLAG];
  try {
    return await run();
  } finally {
    if (hadValue) locals[COLLECT_FLAG] = previous;
    else delete locals[COLLECT_FLAG];
  }
}

/**
 * @param {string} pathname
 * @returns {string}
 */
export function withTrailingSlash(pathname) {
  if (pathname === '/') return '/';
  if (RUNTIME.site.trailingSlash === 'never' || pathname.endsWith('/')) return pathname;
  return `${pathname}/`;
}

/** @param {string | null | undefined} existing @param {string} value @returns {string} */
export function mergeCommaHeader(existing, value) {
  const values = (existing ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (values.includes('*')) return '*';
  if (!values.some((part) => part.toLowerCase() === value.toLowerCase())) values.push(value);
  return values.join(', ');
}

/** @param {Headers} headers @returns {Headers} */
export function stripInternalHeaders(headers) {
  headers.delete(INTERNAL_REQUEST_HEADER);
  headers.delete(INTERNAL_PURPOSE_HEADER);
  return headers;
}

/**
 * @param {string} pathname
 * @returns {string | null} null when the path is not decodable.
 */
export function decodePathname(pathname) {
  return inspectRootPathname(pathname, { allowEncodedReserved: true })?.decoded ?? null;
}

/** @param {string} pathname */
export function encodePathname(pathname) {
  return encodeURI(pathname).replace(/\?/g, '%3F').replace(/#/g, '%23');
}
