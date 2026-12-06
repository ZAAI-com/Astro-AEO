// @ts-check
// Diagnostic helpers shared across features. Edge-safe: no `node:` imports.
import { canonicalJson } from './hash.js';

/**
 * Drop repeated diagnostics, keeping the first of each. Two are the same when version,
 * code, severity, message, pathname and sourcePath match, a missing pathname or
 * sourcePath counting as null. With `details: true`, `details` must match as well, in
 * any key order. A `details` value that is not JSON (a cycle, for one) never matches.
 *
 * @param {import('../../entries/index.js').Diagnostic[]} diagnostics
 * @param {{ details?: boolean }} [options]
 */
export function uniqueDiagnostics(diagnostics, options = {}) {
  const seen = new Set();
  return diagnostics.filter((diagnostic) => {
    const details = options.details ? detailsKey(diagnostic.details ?? null) : '';
    if (details === undefined) return true;
    const key = JSON.stringify([diagnostic.version, diagnostic.code, diagnostic.severity, diagnostic.message, diagnostic.pathname ?? null, diagnostic.sourcePath ?? null, ...(options.details ? [details] : [])]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The `details` part of the key: canonical JSON, so key order does not matter. A value
 * canonical JSON rejects (a function, `undefined`, a class instance) keeps the plain
 * `JSON.stringify` text the key used before; one that cannot be serialized at all (a
 * cycle, a BigInt) gives `undefined`.
 * @param {unknown} details
 * @returns {string | undefined}
 */
function detailsKey(details) {
  try {
    return canonicalJson(details);
  } catch {
    try {
      return JSON.stringify(details) ?? 'undefined';
    } catch {
      return undefined;
    }
  }
}
