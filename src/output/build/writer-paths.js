// @ts-check
// Stateless path, URL and filesystem helpers for the artifact writer.
import { lstatSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';
import { inspectRootPathname, normalizePath } from '../../shared/match.js';
import { exactPathnameIdentity } from '../artifact-path.js';
import { resolveRecordedOutputPath } from './ownership.js';

/**
 * Normalize an untrusted browser-visible artifact pathname. The returned key is
 * decoded for matching; pathname is its stable URL spelling for manifests.
 * @param {unknown} value
 * @returns {{ key: string; pathname: string } | null}
 */
export function normalizeArtifactPathname(value) {
  try {
    const identity = exactPathnameIdentity(value, 'artifact pathname');
    if (
      identity.key === '/' ||
      identity.key
        .split('/')
        .slice(1)
        .some((part) => !part)
    )
      return null;
    return identity;
  } catch {
    return null;
  }
}

/**
 * Astro route keys are already-decoded application paths, while configurable
 * exact artifact pathnames are validated in their canonical URL spelling. Core
 * callers use `route`, so encode that trusted route form before exact validation.
 * Already-encoded safe routes round-trip without being double encoded.
 * @param {string} pathname
 */
function canonicalInternalPathname(pathname) {
  const normalized = normalizePath(pathname);
  const inspected = inspectRootPathname(normalized);
  try {
    return encodeURI(inspected ? normalizePath(inspected.decoded) : normalized);
  } catch {
    return normalized;
  }
}

/** @param {string} base @returns {string} */
export function canonicalBase(base) {
  if (!base || base === '/') return '';
  const pathname = canonicalInternalPathname(base);
  return inspectRootPathname(pathname) ? normalizePath(pathname) : '';
}

/** @param {string} base @returns {string} */
function normalizedBase(base) {
  const pathname = canonicalBase(base);
  const inspected = pathname ? inspectRootPathname(pathname) : null;
  return inspected ? normalizePath(inspected.decoded) : '';
}

/** @param {string} pathname @param {string} base */
export function withBase(pathname, base) {
  const normalized = canonicalInternalPathname(pathname);
  const prefix = canonicalBase(base);
  if (!prefix) return normalized;
  return normalized === '/' ? prefix : `${prefix}${normalized}`;
}

/** @param {string} pathname */
export function internalPathKey(pathname) {
  const inspected = inspectRootPathname(canonicalInternalPathname(pathname));
  return inspected ? normalizePath(inspected.decoded) : normalizePath(pathname);
}

/**
 * Convert one browser-visible pathname into its app-relative pathname. Astro's
 * configured base belongs in URLs, route ownership, and manifests, but its
 * client output and public directory are already mounted at that base and must
 * not contain a second physical base directory.
 * @param {string} pathname
 * @param {string} base
 * @returns {string | null}
 */
export function withoutBase(pathname, base) {
  const normalized = normalizePath(pathname);
  const prefix = normalizedBase(base);
  if (!prefix) return normalized;
  if (normalized === prefix) return '/';
  return normalized.startsWith(`${prefix}/`) ? normalized.slice(prefix.length) : null;
}

/** @param {string} root @param {string} servedKey @param {string} base */
export function physicalArtifactPath(root, servedKey, base) {
  const appPath = withoutBase(servedKey, base);
  return appPath ? resolveRecordedOutputPath(root, appPath.replace(/^\/+/, '')) : null;
}

/**
 * @param {string} root
 * @param {string} path
 * @returns {string}
 */
export function displayPath(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith(`..${sep}`) ? `/${rel.split(sep).join('/')}` : path;
}

/**
 * @param {string} root
 * @param {string} path
 */
export function pathWithin(root, path) {
  const rel = relative(root, path);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`));
}

/** @param {string} path */
export function pathEntryExists(path) {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (/** @type {any} */ (error)?.code === 'ENOENT') return false;
    throw error;
  }
}

/** @param {string} path */
export function pathEntryIsDirectory(path) {
  try {
    return lstatSync(path).isDirectory();
  } catch (error) {
    if (/** @type {any} */ (error)?.code === 'ENOENT') return false;
    throw error;
  }
}

/** @param {string} path */
export function pathEntryIsRegularFile(path) {
  try {
    const stat = lstatSync(path);
    return stat.isFile() && !stat.isSymbolicLink();
  } catch (error) {
    if (/** @type {any} */ (error)?.code === 'ENOENT') return false;
    throw error;
  }
}

/**
 * @param {unknown} err
 * @returns {boolean}
 */
export function isAlreadyExistsError(err) {
  return Boolean(err) && /** @type {any} */ (err).code === 'EEXIST';
}

/** @param {unknown} err */
export function isMissingError(err) {
  return Boolean(err) && /** @type {any} */ (err).code === 'ENOENT';
}

/**
 * RegExp instances from Astro are shared with other integration state. Reset
 * stateful patterns before and after testing so `g` or `y` flags cannot make
 * collision detection depend on call order.
 * @param {RegExp} pattern
 * @param {string} route
 * @returns {boolean}
 */
export function patternMatches(pattern, route) {
  for (const candidate of route === '/' ? [route] : [route, `${route}/`]) {
    pattern.lastIndex = 0;
    if (pattern.test(candidate)) {
      pattern.lastIndex = 0;
      return true;
    }
  }
  pattern.lastIndex = 0;
  return false;
}
