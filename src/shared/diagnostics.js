// @ts-check
// Diagnostic helpers shared across features. Edge-safe: no `node:` imports.

/**
 * Drop repeated diagnostics, keeping the first of each. Two are the same when version,
 * code, severity, message, pathname and sourcePath match, a missing pathname or
 * sourcePath counting as null. With `details: true`, `details` must match as well.
 *
 * @param {import('../index.js').Diagnostic[]} diagnostics
 * @param {{ details?: boolean }} [options]
 */
export function uniqueDiagnostics(diagnostics, options = {}) {
  const seen = new Set();
  return diagnostics.filter((diagnostic) => {
    const key = JSON.stringify([
      diagnostic.version,
      diagnostic.code,
      diagnostic.severity,
      diagnostic.message,
      diagnostic.pathname ?? null,
      diagnostic.sourcePath ?? null,
      ...(options.details ? [diagnostic.details ?? null] : []),
    ]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
