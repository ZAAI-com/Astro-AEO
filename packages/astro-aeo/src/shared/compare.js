// @ts-check
// String ordering shared across features. Edge-safe: no `node:` imports.

/** Compare strings by UTF-16 code units without locale-sensitive behavior. */
export function compareCodeUnits(/** @type {string} */ left, /** @type {string} */ right) {
  return left < right ? -1 : left > right ? 1 : 0;
}
