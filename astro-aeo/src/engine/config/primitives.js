// @ts-check
// Generic configuration validators and resolvers shared by the section validators.
import { win32 } from 'node:path';
import { isPlainObject } from '../../base/shared/object-path.js';
import { AeoConfigError } from '../../base/shared/errors.js';
import { cloneJsonValue } from '../../base/shared/json-value.js';
import { FILE_URL, URL_SCHEME } from '../../base/shared/node/module-specifier.js';

/** @param {unknown} value @param {string} label @param {boolean} fallback */
export function resolveBoolean(value, label, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') throw new AeoConfigError(`astro-aeo: ${label} must be a boolean.`);
  return value;
}

/** @param {unknown} value @param {string} label @param {number} fallback */
export function resolvePositiveSafeInteger(value, label, fallback) {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || /** @type {number} */ (value) <= 0) {
    throw new AeoConfigError(`astro-aeo: ${label} must be a positive safe integer.`);
  }
  return /** @type {number} */ (value);
}

/** @param {unknown} value @param {string} label */
export function validateStringArray(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new AeoConfigError(`astro-aeo: ${label} must be an array of strings.`);
  }
  return [...value];
}

/** @param {unknown} value @param {string} label */
export function assertOptionObject(value, label) {
  if (!isPlainObject(value)) throw new AeoConfigError(`astro-aeo: ${label} must be an object.`);
}

/** @param {Record<string, unknown>} value @param {string[]} keys @param {string} label */
export function assertOnlyKeys(value, keys, label) {
  const allowed = new Set(keys);
  const unexpected = Object.keys(value).find((key) => !allowed.has(key));
  if (unexpected !== undefined) {
    throw new AeoConfigError(`astro-aeo: ${label}.${unexpected} is not supported.`);
  }
}

/** @param {unknown} value */
export function isModuleReference(value) {
  return value instanceof URL || (typeof value === 'string' && value.trim().length > 0);
}

/**
 * Whether a module option string names a remote module: it starts with a URL scheme other
 * than `file:` (any letter case) and is not a Windows drive or UNC path such as `C:\x.js`.
 * Surrounding whitespace is ignored, as the module resolvers trim it.
 *
 * @param {string} value
 */
export function isRemoteModuleString(value) {
  const v = value.trim();
  return URL_SCHEME.test(v) && !FILE_URL.test(v) && !win32.isAbsolute(v);
}

/** @param {unknown} value @param {string} label */
export function cloneConfigJson(value, label) {
  try {
    return cloneJsonValue(value, label);
  } catch (error) {
    throw new AeoConfigError(`astro-aeo: ${error instanceof Error ? error.message : String(error)}`);
  }
}
