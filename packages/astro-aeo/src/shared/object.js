// @ts-check
// Object guards shared across features. Edge-safe: no `node:` imports.

/**
 * A plain object: not null, not an array, and made by an object literal or with a null
 * prototype. Class instances, maps and dates are not plain.
 *
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
export function isPlainObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Any object that is not null and not an array, whatever its prototype.
 *
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
