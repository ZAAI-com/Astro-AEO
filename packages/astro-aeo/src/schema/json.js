// @ts-check
// JSON helpers of the schema graph API: cloning, guards, sorting, equality, pointers and the
// URL and reserved-keyword assertions.
import { isLoopbackHostname } from '../shared/html/canonical.js';
import { DANGEROUS_SCHEMES, FORBIDDEN_KEYS } from './constants.js';

/**
 * @param {unknown} value
 * @param {string} pointer
 * @param {(value: unknown, pointer: string, key?: string) => unknown} transform
 * @param {string} [key]
 * @returns {unknown}
 */
export function mapJson(value, pointer, transform, key) {
  const transformed = transform(value, pointer, key);
  if (Array.isArray(transformed)) {
    return transformed.map((item, index) => mapJson(item, `${pointer}/${index}`, transform));
  }
  if (!isPlainObject(transformed)) return transformed;
  /** @type {Record<string, unknown>} */
  const result = {};
  for (const [childKey, child] of Object.entries(transformed)) {
    const nextPointer = childPointer(pointer, childKey);
    result[childKey] = mapJson(child, nextPointer, transform, childKey);
  }
  return result;
}

/**
 * Validate package-owned JSON-LD keywords at every nested object. Nested
 * objects may be ID-only references, but every present keyword must retain
 * the same safe shape as a root entity.
 *
 * @param {unknown} value
 * @param {string} pointer
 * @param {boolean} root
 */
export function assertReservedKeywords(value, pointer, root = false) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertReservedKeywords(item, `${pointer}/${index}`));
    return;
  }
  if (!isPlainObject(value)) return;
  if (Object.hasOwn(value, '@context')) {
    throw new TypeError(
      `Schema entity at ${pointer || '/'} must not contain @context; createGraph owns the context`,
    );
  }
  if (root || Object.hasOwn(value, '@type')) {
    const type = value['@type'];
    const types = Array.isArray(type) ? type : [type];
    if (
      types.length === 0 ||
      types.some((item) => typeof item !== 'string' || item.trim() === '')
    ) {
      throw new TypeError(`Schema entity at ${pointer || '/'} requires a non-empty @type`);
    }
  }
  if (Object.hasOwn(value, '@id')) assertIdText(value['@id'], childPointer(pointer, '@id'));
  for (const [key, item] of Object.entries(value)) {
    assertReservedKeywords(item, childPointer(pointer, key));
  }
}

/** @param {unknown} value @param {string} pointer */
export function assertIdText(value, pointer) {
  if (typeof value !== 'string' || value.trim() === '' || hasControl(value)) {
    throw new TypeError(`Schema ID at ${pointer} must be a non-empty string`);
  }
  const scheme = schemeOf(value);
  if (scheme !== undefined && DANGEROUS_SCHEMES.has(scheme)) {
    throw new TypeError(`Schema ID at ${pointer} uses an unsafe scheme`);
  }
}

/** @param {URL} url @param {string} label */
export function assertSafeUrl(url, label) {
  if (DANGEROUS_SCHEMES.has(url.protocol.toLowerCase())) {
    throw new TypeError(`${label} uses an unsafe scheme`);
  }
  if (url.username !== '' || url.password !== '') {
    throw new TypeError(`${label} must not contain credentials`);
  }
  if ((url.protocol === 'http:' || url.protocol === 'https:') && isLoopbackHostname(url.hostname)) {
    throw new TypeError(`${label} must not use a loopback host`);
  }
  if (hasControl(url.href)) throw new TypeError(`${label} contains control characters`);
}

/**
 * @param {unknown} value
 * @param {string} pointer
 * @param {Set<object>} ancestors
 * @returns {any}
 */
export function cloneJson(value, pointer, ancestors) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError(`Non-finite number at ${pointer || '/'}`);
    return value;
  }
  if (Array.isArray(value)) {
    if (ancestors.has(value)) throw new TypeError(`Cyclic schema value at ${pointer || '/'}`);
    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw new TypeError(`Symbol schema key at ${pointer || '/'}`);
    }
    const extraKeys = Object.getOwnPropertyNames(value).filter(
      (key) => key !== 'length' && !/^(0|[1-9]\d*)$/.test(key),
    );
    if (extraKeys.length > 0) throw new TypeError(`Non-JSON schema array key at ${pointer || '/'}`);
    ancestors.add(value);
    const result = [];
    for (let index = 0; index < value.length; index++) {
      if (!Object.hasOwn(value, index))
        throw new TypeError(`Sparse schema array at ${pointer || '/'}`);
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (descriptor?.get !== undefined || descriptor?.set !== undefined) {
        throw new TypeError(`Schema accessor is not allowed at ${pointer}/${index}`);
      }
      result.push(cloneJson(descriptor?.value, `${pointer}/${index}`, ancestors));
    }
    ancestors.delete(value);
    return result;
  }
  if (!isPlainObject(value)) throw new TypeError(`Non-JSON schema value at ${pointer || '/'}`);
  if (ancestors.has(value)) throw new TypeError(`Cyclic schema value at ${pointer || '/'}`);
  if (Object.getOwnPropertySymbols(value).length > 0) {
    throw new TypeError(`Symbol schema key at ${pointer || '/'}`);
  }
  if (
    Object.getOwnPropertyNames(value).some(
      (key) => Object.getOwnPropertyDescriptor(value, key)?.enumerable !== true,
    )
  ) {
    throw new TypeError(`Non-enumerable schema value at ${pointer || '/'}`);
  }
  ancestors.add(value);
  /** @type {Record<string, any>} */
  const result = {};
  for (const key of Object.keys(value)) {
    requireSafeKey(key, `Schema key at ${pointer || '/'}`);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor?.get !== undefined || descriptor?.set !== undefined) {
      throw new TypeError(`Schema accessor is not allowed at ${childPointer(pointer, key)}`);
    }
    if (descriptor?.enumerable !== true) {
      throw new TypeError(`Non-enumerable schema value at ${childPointer(pointer, key)}`);
    }
    result[key] = cloneJson(descriptor?.value, childPointer(pointer, key), ancestors);
  }
  ancestors.delete(value);
  return result;
}

/** @param {unknown} value @returns {value is Record<string, any>} */
export function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** @param {string} key @param {string} label */
export function requireSafeKey(key, label) {
  if (typeof key !== 'string' || key === '' || FORBIDDEN_KEYS.has(key) || hasControl(key)) {
    throw new TypeError(`${label} is invalid`);
  }
}

/** @param {unknown} value @param {string} label @returns {string} */
export function requireString(value, label) {
  if (typeof value !== 'string' || value.trim() === '' || hasControl(value)) {
    throw new TypeError(`${label} must be a non-empty string`);
  }
  return value;
}

/** @param {string} value @returns {boolean} */
function hasControl(value) {
  return /[\u0000-\u001f\u007f]/.test(value);
}

/** @param {string} value @returns {string | undefined} */
function schemeOf(value) {
  const match = /^([a-z][a-z\d+.-]*):/i.exec(value.trim());
  return match?.[1] === undefined ? undefined : `${match[1].toLowerCase()}:`;
}

/** @param {unknown} value @returns {unknown} */
export function sortJson(value) {
  if (Array.isArray(value)) return value.map(sortJson);
  if (!isPlainObject(value)) return value;
  const keys = Object.keys(value).sort((left, right) => {
    const leftRank = left === '@id' ? 0 : left === '@type' ? 1 : 2;
    const rightRank = right === '@id' ? 0 : right === '@type' ? 1 : 2;
    if (leftRank !== rightRank) return leftRank - rightRank;
    return left < right ? -1 : left > right ? 1 : 0;
  });
  /** @type {Record<string, unknown>} */
  const result = {};
  for (const key of keys) result[key] = sortJson(value[key]);
  return result;
}

/** @param {unknown} first @param {unknown} second @returns {boolean} */
export function deepEqual(first, second) {
  if (Object.is(first, second)) return true;
  if (Array.isArray(first) && Array.isArray(second)) {
    return (
      first.length === second.length &&
      first.every((value, index) => deepEqual(value, second[index]))
    );
  }
  if (isPlainObject(first) && isPlainObject(second)) {
    const left = Object.keys(first);
    const right = Object.keys(second);
    return (
      left.length === right.length &&
      left.every((key) => Object.hasOwn(second, key) && deepEqual(first[key], second[key]))
    );
  }
  return false;
}

/** @param {string[]} values @returns {string[]} */
export function orderedUnique(values) {
  return [...new Set(values)];
}

/** @param {string} pointer @param {string} key @returns {string} */
export function childPointer(pointer, key) {
  const escaped = key.replace(/~/g, '~0').replace(/\//g, '~1');
  return `${pointer}/${escaped}`;
}
