// @ts-check
// The sitemap alias name rule, shared by the build's alias writer, the request-time
// owned-path check and the configuration warning. Edge-safe: no `node:` imports.
import { inspectRootPathname } from '../../base/shared/match.js';

/**
 * A bare filename at the output root that is requested under its own name: non-empty,
 * not "."/"..", no path separator, and none of `?`, `#`, `%` or a control character, which
 * a URL pathname would read as a query, a fragment or an escape (or cannot hold).
 * @param {string} name
 * @returns {boolean}
 */
export function isPlainFilename(name) {
  return typeof name === 'string' && name.length > 0 && name !== '.' && name !== '..' && !/[\\/?#%\u0000-\u001f\u007f]/.test(name);
}

/**
 * Whether a pathname names the alias file `name`, in either spelling a caller holds: the
 * decoded one (`/site map.xml`) or the percent-encoded one a URL carries (`/site%20map.xml`).
 * A plain filename holds no `%`, so it is its own decoded form, and the pathname is compared
 * once decoded, as the corpus paths are. A name the writer refuses matches nothing.
 * @param {unknown} pathname
 * @param {string} name
 * @returns {boolean}
 */
export function isSitemapAliasPathname(pathname, name) {
  if (!isPlainFilename(name) || typeof pathname !== 'string') return false;
  const target = `/${name}`;
  return pathname === target || inspectRootPathname(pathname)?.decoded === target;
}
