// @ts-check
// Safety helpers both plugin dispatchers share: the build one and the request-time one.
// Edge-safe: no `node:` imports.
import { immutableJsonValue } from '../../base/shared/json-value.js';

/**
 * Trusted normalized pipeline records can contain own optional properties set
 * to undefined. Crossing the public lifecycle omits those properties exactly as
 * serialization would, then applies the strict clone/freeze rules used for
 * plugin replacements.
 * @param {unknown} value
 * @param {string} label
 */
export function immutablePipelineInput(value, label) {
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError(`${label} must be serializable.`);
  }
  if (serialized === undefined) throw new TypeError(`${label} must be serializable.`);
  return immutableJsonValue(JSON.parse(serialized), label);
}

/**
 * Validate plugin-reported diagnostics and rebuild each one from trusted context.
 * `null` means the list is malformed, or reading it threw (a getter or a Proxy trap).
 * An empty or missing pathname is left out.
 *
 * @param {unknown} input
 * @param {string} plugin
 * @param {string} stage
 * @param {string | undefined} pathname
 * @returns {import('../../entries/index.js').Diagnostic[] | null}
 */
export function sanitizeDiagnostics(input, plugin, stage, pathname) {
  if (input === undefined) return [];
  const diagnostics = [];
  try {
    if (!Array.isArray(input)) return null;
    for (const diagnostic of input) {
      if (!diagnostic || typeof diagnostic !== 'object') return null;
      // Each field is read once, so a getter cannot pass validation and then return another value.
      const { code, message, severity } = /** @type {any} */ (diagnostic);
      if (typeof code !== 'string' || !code.trim() || typeof message !== 'string' || !message.trim() || (severity !== undefined && !['info', 'warning', 'error'].includes(severity))) {
        return null;
      }
      diagnostics.push({
        version: /** @type {const} */ (1),
        code: safeToken(code) || 'plugin-diagnostic',
        severity: severity ?? 'warning',
        // A plugin-authored message is an arbitrary payload and can echo source
        // bodies, entity values, markers, or credentials. Preserve the useful
        // machine code and trusted lifecycle context, but never persist that
        // free-form value in Astro-AEO diagnostics.
        message: safeDiagnosticMessage(plugin, stage, code),
        ...(pathname ? { pathname } : {}),
        details: { plugin, stage },
      });
    }
  } catch {
    return null;
  }
  return diagnostics;
}

/** @param {unknown} value */
function safeToken(value) {
  return typeof value === 'string'
    ? value
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .slice(0, 80)
    : '';
}

/** @param {string} plugin @param {string} stage @param {unknown} code */
function safeDiagnosticMessage(plugin, stage, code) {
  const safePlugin = safeContext(plugin, 'plugin');
  const safeStage = safeContext(stage, 'lifecycle stage');
  const safeCode = safeToken(code) || 'plugin-diagnostic';
  return `Plugin "${safePlugin}" reported ${safeCode} during ${safeStage}.`;
}

/** @param {unknown} value @param {string} fallback */
function safeContext(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const normalized = value.replace(/[^A-Za-z0-9._:@/-]/g, '-').slice(0, 100);
  return normalized || fallback;
}
