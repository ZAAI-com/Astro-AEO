// @ts-check
// Graph validation and serialization: URL and reference normalization, singleton roles,
// document identity and findings.
import {
  GRAPH_VERSION,
  LINE_SEPARATOR_RE,
  PARAGRAPH_SEPARATOR_RE,
  SCHEMA_CONTEXT,
  SINGLETON_ROLES,
  URL_OR_TEXT_PROPERTIES,
  URL_PROPERTIES,
} from './constants.js';
import { assertSafeUrl, childPointer, isPlainObject, mapJson, sortJson } from './json.js';
import { SchemaGraphError, createId } from './entity.js';
import { createGraph, mergeEntries, normalizeTypes } from './merge.js';

/** @typedef {import('./entity.js').ConflictPolicy} ConflictPolicy */
/** @typedef {import('./entity.js').Entry} Entry */
/** @typedef {import('./entity.js').Conflict} Conflict */
/** @typedef {import('./entity.js').GraphFinding} GraphFinding */
/** @typedef {import('./entity.js').RuntimeGraph} RuntimeGraph */

/**
 * Validate a graph without throwing for malformed graph input.
 * @param {unknown} input
 * @param {{
 *   conflictPolicy?: ConflictPolicy,
 *   documentCanonical?: string | URL,
 *   siteUrl?: string | URL,
 *   knownEntityIds?: readonly string[],
 *   strictReferences?: boolean,
 * }} [options]
 * @returns {{valid: boolean, graph: RuntimeGraph, findings: GraphFinding[], conflicts: Conflict[]}}
 */
export function validateGraph(input, options = {}) {
  /** @type {RuntimeGraph} */
  let graph;
  try {
    graph = createGraph(input, { conflictPolicy: options.conflictPolicy });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Schema graph is structurally invalid';
    const empty = emptyGraph();
    const findings = [finding('schema.invalid-graph', 'error', message)];
    return { valid: false, graph: empty, findings, conflicts: empty.conflicts };
  }

  /** @type {GraphFinding[]} */
  const findings = [];
  const documentCanonical = normalizeOptionalAbsoluteUrl(
    options.documentCanonical,
    'Document canonical',
    findings,
  );
  const siteUrl = normalizeOptionalAbsoluteUrl(options.siteUrl, 'Site URL', findings);
  const knownIds = normalizeKnownIds(options.knownEntityIds, documentCanonical, findings);
  const normalizedEntries = graph.entries.map((entry) => ({
    ...entry,
    entity: normalizeEntityUrls(
      normalizeEntityIds(entry.entity, documentCanonical, findings),
      documentCanonical,
      findings,
    ),
  }));
  graph = mergeEntries(normalizedEntries, options.conflictPolicy ?? 'error', graph.conflicts);

  for (const conflict of graph.conflicts) {
    if (conflict.resolution === 'unresolved') {
      findings.push(
        finding(
          'schema.scalar-conflict',
          'error',
          'Conflicting scalar graph values must be reconciled by their producer',
          {
            entityId: conflict.entityId,
            pointer: conflict.pointer,
          },
        ),
      );
    } else {
      findings.push(
        finding(
          'schema.scalar-conflict-resolved',
          'warning',
          `Conflicting scalar graph values used the ${conflict.resolution} value`,
          { entityId: conflict.entityId, pointer: conflict.pointer },
        ),
      );
    }
  }

  validateSingletonRoles(graph.entries, findings);
  validateReferences(
    graph.entries,
    documentCanonical,
    siteUrl,
    knownIds,
    options.strictReferences !== false,
    findings,
  );

  return {
    valid: !findings.some((item) => item.severity === 'error'),
    graph,
    findings,
    conflicts: graph.conflicts,
  };
}

/**
 * Serialize one validated graph for safe inline JSON-LD use.
 * @param {unknown} input
 * @param {{
 *   conflictPolicy?: ConflictPolicy,
 *   documentCanonical?: string | URL,
 *   siteUrl?: string | URL,
 *   knownEntityIds?: readonly string[],
 *   strictReferences?: boolean,
 * }} [options]
 * @returns {string}
 */
export function serializeGraph(input, options = {}) {
  const result = validateGraph(input, options);
  if (!result.valid) throw new SchemaGraphError(result);
  const value = {
    '@context': SCHEMA_CONTEXT,
    '@graph': result.graph.entries.map((entry) => sortJson(entry.entity)),
  };
  return JSON.stringify(value)
    .replace(/&/g, '\\u0026')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(LINE_SEPARATOR_RE, '\\u2028')
    .replace(PARAGRAPH_SEPARATOR_RE, '\\u2029');
}

/** @param {Entry[]} entries @param {GraphFinding[]} findings */
function validateSingletonRoles(entries, findings) {
  for (const role of SINGLETON_ROLES) {
    const claimants = entries.filter((entry) => entry.roles.includes(role));
    if (claimants.length < 2) continue;
    findings.push(
      finding(
        'schema.duplicate-role',
        'error',
        `Multiple graph entities claim the singleton ${role} role`,
      ),
    );
  }
}

/**
 * Normalize recognized Schema URL values while retaining the rest of the
 * vocabulary object byte-for-byte equivalent.
 *
 * @param {Record<string, any>} entity
 * @param {string | undefined} base
 * @param {GraphFinding[]} findings
 * @returns {Record<string, any>}
 */
function normalizeEntityUrls(entity, base, findings) {
  return /** @type {Record<string, any>} */ (normalizeNestedUrls(entity, '', base, findings));
}

/**
 * @param {unknown} value
 * @param {string} pointer
 * @param {string | undefined} base
 * @param {GraphFinding[]} findings
 * @returns {unknown}
 */
function normalizeNestedUrls(value, pointer, base, findings) {
  if (Array.isArray(value)) {
    return value.map((item, index) =>
      normalizeNestedUrls(item, `${pointer}/${index}`, base, findings),
    );
  }
  if (!isPlainObject(value)) return value;
  const typedUrl = normalizeTypes(value['@type']).includes('URL');
  /** @type {Record<string, unknown>} */
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    const nextPointer = childPointer(pointer, key);
    if (typedUrl && key === '@value') {
      result[key] = normalizeUrlValue(item, nextPointer, base, findings, false);
    } else if (URL_PROPERTIES.has(key)) {
      result[key] = normalizeUrlValue(item, nextPointer, base, findings, false);
    } else if (URL_OR_TEXT_PROPERTIES.has(key)) {
      result[key] = normalizeUrlValue(item, nextPointer, base, findings, true);
    } else {
      result[key] = normalizeNestedUrls(item, nextPointer, base, findings);
    }
  }
  return result;
}

/**
 * @param {unknown} value
 * @param {string} pointer
 * @param {string | undefined} base
 * @param {GraphFinding[]} findings
 * @param {boolean} urlLikeOnly
 * @returns {unknown}
 */
function normalizeUrlValue(value, pointer, base, findings, urlLikeOnly) {
  if (Array.isArray(value)) {
    return value.map((item, index) =>
      normalizeUrlValue(item, `${pointer}/${index}`, base, findings, urlLikeOnly),
    );
  }
  if (typeof value !== 'string') return normalizeNestedUrls(value, pointer, base, findings);
  if (urlLikeOnly && !looksLikeUrl(value)) return value;
  try {
    const parsed = base === undefined ? new URL(value) : new URL(value, base);
    assertSafeUrl(parsed, 'Schema URL');
    return parsed.href;
  } catch {
    const missingBase = base === undefined && isSafeRelativeUrl(value);
    findings.push(
      finding(
        missingBase ? 'schema.relative-url-base-missing' : 'schema.unsafe-url',
        'error',
        missingBase
          ? 'Relative Schema URL requires documentCanonical'
          : 'Schema URL is invalid or unsafe',
        { pointer },
      ),
    );
    return value;
  }
}

/** @param {string} value */
function isSafeRelativeUrl(value) {
  try {
    new URL(value);
    return false;
  } catch {
    try {
      const parsed = new URL(value, 'https://astro-aeo.invalid/');
      assertSafeUrl(parsed, 'Schema URL');
      return true;
    } catch {
      return false;
    }
  }
}

/** @param {string} value */
function looksLikeUrl(value) {
  const text = value.trim();
  if (text === '' || /\s/.test(text)) return false;
  return /^(?:[a-z][a-z\d+.-]*:|\/\/|\/|\.\/|\.\.\/|#|\?)/i.test(text);
}

/**
 * @param {Entry[]} entries
 * @param {string | undefined} documentCanonical
 * @param {string | undefined} siteUrl
 * @param {Set<string> | undefined} knownIds
 * @param {boolean} strict
 * @param {GraphFinding[]} findings
 */
function validateReferences(entries, documentCanonical, siteUrl, knownIds, strict, findings) {
  const definitions = new Set();
  /** @type {{id: string, pointer: string}[]} */
  const references = [];
  for (const [entryIndex, entry] of entries.entries()) {
    collectReferences(entry.entity, `/entries/${entryIndex}/entity`, true, definitions, references);
  }
  const documentKey =
    documentCanonical === undefined ? undefined : documentIdentity(documentCanonical);
  const site = siteUrl === undefined ? undefined : new URL(siteUrl);
  for (const reference of references) {
    if (definitions.has(reference.id)) continue;
    let parsed;
    try {
      parsed =
        documentCanonical === undefined
          ? new URL(reference.id)
          : new URL(reference.id, documentCanonical);
      assertSafeUrl(parsed, 'Schema reference');
    } catch {
      findings.push(
        finding('schema.invalid-reference', 'error', 'Schema reference is invalid or unsafe', {
          pointer: reference.pointer,
        }),
      );
      continue;
    }
    const normalized = parsed.href;
    if (definitions.has(normalized)) continue;
    const sameDocument = documentKey !== undefined && documentIdentity(normalized) === documentKey;
    const sameSite = site !== undefined && isWithinSite(parsed, site);
    if (!sameDocument && (!sameSite || knownIds === undefined)) continue;
    if (sameSite && knownIds?.has(normalized)) continue;
    findings.push(
      finding(
        'schema.unresolved-reference',
        strict ? 'error' : 'warning',
        sameDocument
          ? 'Same-document schema reference does not resolve'
          : 'Known same-site schema reference does not resolve',
        { entityId: normalized, pointer: reference.pointer },
      ),
    );
  }
}

/**
 * @param {unknown} value
 * @param {string} pointer
 * @param {boolean} topLevel
 * @param {Set<string>} definitions
 * @param {{id: string, pointer: string}[]} references
 */
function collectReferences(value, pointer, topLevel, definitions, references) {
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      collectReferences(item, `${pointer}/${index}`, false, definitions, references),
    );
    return;
  }
  if (!isPlainObject(value)) return;
  const id = typeof value['@id'] === 'string' ? value['@id'] : undefined;
  const definition =
    topLevel || Object.hasOwn(value, '@type') || Object.keys(value).some((key) => key !== '@id');
  if (id !== undefined) {
    if (definition) definitions.add(id);
    else references.push({ id, pointer: childPointer(pointer, '@id') });
  }
  for (const [key, item] of Object.entries(value)) {
    if (key === '@id') continue;
    collectReferences(item, childPointer(pointer, key), false, definitions, references);
  }
}

/**
 * @param {Record<string, any>} entity
 * @param {string | undefined} base
 * @param {GraphFinding[]} findings
 * @returns {Record<string, any>}
 */
function normalizeEntityIds(entity, base, findings) {
  return /** @type {Record<string, any>} */ (
    mapJson(entity, '', (value, pointer, key) => {
      if (key !== '@id' || typeof value !== 'string') return value;
      try {
        return createId(value, base);
      } catch {
        findings.push(
          finding('schema.invalid-id', 'error', 'Schema ID is invalid or unsafe', { pointer }),
        );
        return value;
      }
    })
  );
}

/**
 * @param {readonly string[] | undefined} ids
 * @param {string | undefined} base
 * @param {GraphFinding[]} findings
 * @returns {Set<string> | undefined}
 */
function normalizeKnownIds(ids, base, findings) {
  if (ids === undefined) return undefined;
  if (!Array.isArray(ids)) {
    findings.push(
      finding('schema.invalid-known-ids', 'error', 'Known entity IDs must be an array'),
    );
    return new Set();
  }
  const result = new Set();
  for (const id of ids) {
    try {
      result.add(createId(id, base));
    } catch {
      findings.push(
        finding('schema.invalid-known-id', 'error', 'Known entity ID is invalid or unsafe'),
      );
    }
  }
  return result;
}

/**
 * @param {string | URL | undefined} value
 * @param {string} label
 * @param {GraphFinding[]} findings
 * @returns {string | undefined}
 */
function normalizeOptionalAbsoluteUrl(value, label, findings) {
  if (value === undefined) return undefined;
  try {
    return createId(value);
  } catch {
    findings.push(
      finding('schema.invalid-validation-url', 'error', `${label} is invalid or unsafe`),
    );
    return undefined;
  }
}

/** @returns {RuntimeGraph} */
function emptyGraph() {
  return { version: GRAPH_VERSION, entries: [], conflicts: [] };
}

/** @param {string} value @returns {string} */
function documentIdentity(value) {
  const url = new URL(value);
  url.hash = '';
  return url.href;
}

/** @param {URL} candidate @param {URL} site */
function isWithinSite(candidate, site) {
  if (candidate.origin !== site.origin) return false;
  const base = site.pathname.endsWith('/') ? site.pathname : `${site.pathname}/`;
  return candidate.pathname === site.pathname || candidate.pathname.startsWith(base);
}

/**
 * @param {string} code
 * @param {'info' | 'warning' | 'error'} severity
 * @param {string} message
 * @param {{entityId?: string, pointer?: string, pathname?: string}} [location]
 * @returns {GraphFinding}
 */
function finding(code, severity, message, location = {}) {
  return { version: GRAPH_VERSION, code, severity, message, ...location };
}
