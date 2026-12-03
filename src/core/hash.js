// @ts-check
// Ordering, canonical JSON and SHA-256 helpers shared across features. Edge-safe:
// Web Crypto only, no `node:` imports.

const encoder = new TextEncoder();

/** Compare strings by UTF-16 code units without locale-sensitive behavior. */
export function compareCodeUnits(/** @type {string} */ left, /** @type {string} */ right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Produce compact canonical JSON with recursively sorted object keys.
 * Array order is left untouched. Integer-like object keys follow
 * `JSON.stringify` ordering (spec-deterministic across runtimes), which keeps
 * IndexNow digests stable; do not replace this with a pure lexicographic sort.
 * @param {unknown} value
 */
export function canonicalJson(value) {
  return JSON.stringify(canonicalValue(value, '$', new Set()));
}

/**
 * Hash exact bytes with portable Web Crypto.
 * @param {string | Uint8Array} value
 */
export async function sha256Hex(value) {
  const bytes = typeof value === 'string' ? encoder.encode(value) : value;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Web Crypto SHA-256 is unavailable in this runtime.');
  const digestInput = Uint8Array.from(bytes);
  const digest = new Uint8Array(await subtle.digest('SHA-256', digestInput.buffer));
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** @param {string | Uint8Array} value */
export async function sha256Digest(value) {
  return `sha256:${await sha256Hex(value)}`;
}

/** @param {unknown} value @param {string} path */
/** @param {unknown} value @param {string} path @param {Set<object>} seen @returns {any} */
function canonicalValue(value, path, seen) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return value;
    throw new TypeError(`${path} contains a non-finite number.`);
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new TypeError(`${path} contains a cycle.`);
    seen.add(value);
    try {
      return value.map((entry, index) => canonicalValue(entry, `${path}[${index}]`, seen));
    } finally {
      seen.delete(value);
    }
  }
  if (value === null || typeof value !== 'object') {
    throw new TypeError(`${path} is not a JSON value.`);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(`${path} is not a plain JSON object.`);
  }
  if (seen.has(value)) throw new TypeError(`${path} contains a cycle.`);
  seen.add(value);
  try {
    const output = Object.create(null);
    for (const key of Object.keys(value).sort(compareCodeUnits)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !('value' in descriptor)) throw new TypeError(`${path}.${key} is an accessor.`);
      output[key] = canonicalValue(descriptor.value, `${path}.${key}`, seen);
    }
    return output;
  } finally {
    seen.delete(value);
  }
}
