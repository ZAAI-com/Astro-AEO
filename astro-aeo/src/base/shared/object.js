// @ts-check
// Object guards shared across features. Edge-safe: no `node:` imports.

/**
 * A plain object: not null, not an array, and made by an object literal or with a null
 * prototype. Class instances, maps and dates are not plain. A value whose inspection throws
 * (a revoked Proxy, a Proxy with a throwing trap) is not plain either, so callers report
 * their own error instead of a raw TypeError.
 *
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
export function isPlainObject(value) {
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

/**
 * Any object that is not null and not an array, whatever its prototype. A revoked Proxy, whose
 * `Array.isArray` check throws, is not a record, so callers report their own error instead of a
 * raw TypeError. A Proxy with throwing traps passes; reading its properties still throws.
 *
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
export function isRecord(value) {
  try {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}
