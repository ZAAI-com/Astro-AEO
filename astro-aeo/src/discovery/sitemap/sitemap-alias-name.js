// @ts-check
// The sitemap alias name rule, shared by the build's alias writer, the request-time
// owned-path check and the configuration warning. Edge-safe: no `node:` imports.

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
