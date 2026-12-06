// @ts-check
// The sitemap alias name rule, shared by the build's alias writer, the request-time
// owned-path check and the configuration warning. Edge-safe: no `node:` imports.

/**
 * A bare filename at the output root: non-empty, not "."/"..", no path separator.
 * @param {string} name
 * @returns {boolean}
 */
export function isPlainFilename(name) {
  return typeof name === 'string' && name.length > 0 && name !== '.' && name !== '..' && !/[\\/]/.test(name);
}
