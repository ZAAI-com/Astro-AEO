// @ts-check
// Entities of the schema graph API: ids, entities, references, relations and the builders.
import { assertIdText, assertReservedKeywords, assertSafeUrl, cloneJson, isPlainObject, requireSafeKey, requireString } from './json.js';

/** @typedef {'error' | 'first' | 'last'} ConflictPolicy */
/**
 * @typedef {{
 *   source: string,
 *   pointer?: string,
 *   pathname?: string,
 *   sourcePath?: string,
 *   plugin?: string,
 * }} Provenance
 */
/**
 * @typedef {{
 *   entity: Record<string, any>,
 *   roles: string[],
 *   provenance: Provenance[],
 * }} Entry
 */
/**
 * @typedef {{
 *   entityId?: string,
 *   role?: string,
 *   pointer: string,
 *   policy: ConflictPolicy,
 *   resolution: 'unresolved' | 'first' | 'last',
 *   first: Provenance[],
 *   incoming: Provenance[],
 * }} Conflict
 */
/**
 * @typedef {{
 *   version: 1,
 *   code: string,
 *   severity: 'info' | 'warning' | 'error',
 *   message: string,
 *   entityId?: string,
 *   pointer?: string,
 *   pathname?: string,
 * }} GraphFinding
 */
/** @typedef {{version: 1, entries: Entry[], conflicts: Conflict[]}} RuntimeGraph */

export class SchemaGraphError extends Error {
  /**
   * @param {{valid: boolean, graph: RuntimeGraph, findings: GraphFinding[], conflicts: Conflict[]}} result
   */
  constructor(result) {
    super('Schema graph validation failed');
    this.name = 'SchemaGraphError';
    this.result = result;
  }
}

/**
 * Create a stable, absolute JSON-LD identifier.
 *
 * A relative value is accepted only when an explicit base is provided. The
 * current request URL is deliberately never consulted.
 *
 * @param {string | URL} value
 * @param {string | URL} [base]
 * @returns {string}
 */
export function createId(value, base) {
  const raw = value instanceof URL ? value.href : requireString(value, 'ID');
  const rawBase = base instanceof URL ? base.href : base;
  let parsed;
  try {
    parsed = rawBase === undefined ? new URL(raw) : new URL(raw, requireString(rawBase, 'ID base'));
  } catch {
    throw new TypeError('Schema ID must be absolute or have an explicit absolute base');
  }
  assertSafeUrl(parsed, 'Schema ID');
  return parsed.href;
}

/**
 * Clone and structurally validate one schema-dts entity.
 * @template {Record<string, any>} T
 * @param {T} entity
 * @returns {T}
 */
export function createEntity(entity) {
  if (!isPlainObject(entity)) throw new TypeError('Schema entity must be a plain object');
  if (Object.hasOwn(entity, '@context')) {
    throw new TypeError('Schema entity must not contain @context; createGraph owns the context');
  }
  const cloned = /** @type {T} */ (cloneJson(entity, '', new Set()));
  assertReservedKeywords(cloned, '', true);
  return cloned;
}

/**
 * Return an ID-only JSON-LD reference.
 * @param {string | Record<string, any>} target
 * @returns {{'@id': string}}
 */
export function ref(target) {
  const id = typeof target === 'string' ? target : target?.['@id'];
  assertIdText(id, '/@id');
  return { '@id': id };
}

/**
 * Immutably connect one entity to another by ID reference.
 * @template {Record<string, any>} T
 * @param {T} source
 * @param {string} property
 * @param {string | Record<string, any>} target
 * @param {{mode?: 'append' | 'replace'}} [options]
 * @returns {T}
 */
export function connect(source, property, target, options = {}) {
  const entity = createEntity(source);
  requireSafeKey(property, 'Schema relation');
  if (property === '@id' || property === '@type' || property === '@context') {
    throw new TypeError(`Schema relation cannot replace ${property}`);
  }
  const mode = options.mode ?? 'append';
  if (mode !== 'append' && mode !== 'replace') {
    throw new TypeError('Schema relation mode must be "append" or "replace"');
  }
  const reference = ref(target);
  if (mode === 'replace' || !Object.hasOwn(entity, property)) {
    /** @type {Record<string, any>} */ (entity)[property] = reference;
    return entity;
  }

  const previous = entity[property];
  const values = Array.isArray(previous) ? previous : [previous];
  if (!values.some((value) => isSameReference(value, reference))) {
    /** @type {Record<string, any>} */ (entity)[property] = [...values, reference];
  }
  return entity;
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createWebSite(input) {
  return buildEntity('WebSite', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createWebPage(input) {
  return buildEntity('WebPage', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createPerson(input) {
  return buildEntity('Person', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createOrganization(input) {
  return buildEntity('Organization', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createArticle(input) {
  return buildEntity('Article', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createBlogPosting(input) {
  return buildEntity('BlogPosting', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createTechArticle(input) {
  return buildEntity('TechArticle', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createBreadcrumbList(input) {
  return buildEntity('BreadcrumbList', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createImageObject(input) {
  return buildEntity('ImageObject', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createVideoObject(input) {
  return buildEntity('VideoObject', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createProduct(input) {
  return buildEntity('Product', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createSoftwareApplication(input) {
  return buildEntity('SoftwareApplication', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createService(input) {
  return buildEntity('Service', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createOffer(input) {
  return buildEntity('Offer', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createFAQPage(input) {
  return buildEntity('FAQPage', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createHowTo(input) {
  return buildEntity('HowTo', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createEvent(input) {
  return buildEntity('Event', input);
}

/** @param {unknown} input @returns {ReturnType<typeof createEntity>} */
export function createLocalBusiness(input) {
  return buildEntity('LocalBusiness', input);
}

/**
 * Build an entity of any Schema.org type. The named builders are this function with a fixed type.
 * A list of two or more different names writes `@type` as that list, in the caller's order.
 * @param {unknown} type
 * @param {unknown} input
 * @returns {ReturnType<typeof createEntity>}
 */
export function createThing(type, input) {
  if (Array.isArray(type)) return buildEntity(typeList(type), input);
  if (typeof type !== 'string' || type.trim() === '') {
    throw new TypeError('createThing type must be one non-empty Schema.org type name');
  }
  if (padded(type)) throw new TypeError(`createThing type ${JSON.stringify(type)} starts or ends with whitespace`);
  return buildEntity(type, input);
}

/**
 * Copy and check a list of type names: two or more, each a non-empty string without surrounding
 * whitespace, none twice.
 * @param {unknown[]} list
 * @returns {string[]}
 */
function typeList(list) {
  const types = Array.from(list);
  if (types.length < 2) {
    throw new TypeError('createThing type list must name two or more Schema.org types; pass one type as a string');
  }
  const seen = new Set();
  for (const name of types) {
    if (typeof name !== 'string' || name.trim() === '') {
      throw new TypeError('createThing type list must hold only non-empty Schema.org type names');
    }
    if (padded(name)) throw new TypeError(`createThing type list name ${JSON.stringify(name)} starts or ends with whitespace`);
    if (seen.has(name)) throw new TypeError(`createThing type list names ${JSON.stringify(name)} more than once`);
    seen.add(name);
  }
  return /** @type {string[]} */ (types);
}

/**
 * The `@type` of a component's one entity: its own type alone, or, when `additionalTypes` names
 * further types, a new list of its own type and then those names in the caller's order. Not part of
 * the public API; the JSON-LD components use it for their `additionalTypes` prop.
 * @param {string} type
 * @param {unknown} additionalTypes
 * @returns {string | string[]}
 */
export function componentTypes(type, additionalTypes) {
  if (additionalTypes === undefined || additionalTypes === null) return type;
  if (!Array.isArray(additionalTypes)) throw new TypeError('additionalTypes must be a list of Schema.org type names');
  if (additionalTypes.length === 0) return type;
  const types = [type];
  for (const name of additionalTypes) {
    if (typeof name !== 'string' || name.trim() === '') {
      throw new TypeError('additionalTypes must hold only non-empty Schema.org type names');
    }
    if (padded(name)) throw new TypeError(`additionalTypes name ${JSON.stringify(name)} starts or ends with whitespace`);
    if (name === type) throw new TypeError(`additionalTypes repeats the component's own type ${JSON.stringify(name)}`);
    if (types.includes(name)) throw new TypeError(`additionalTypes names ${JSON.stringify(name)} more than once`);
    types.push(name);
  }
  return types;
}

/**
 * A type name with whitespace around it, such as `' Brand '`, is no Schema.org type, and writing
 * it trimmed would hide the caller's mistake, so the builders refuse it.
 * @param {string} name
 */
function padded(name) {
  return name !== name.trim();
}

/**
 * @param {string | string[]} type
 * @param {unknown} input
 * @returns {Record<string, any>}
 */
function buildEntity(type, input) {
  const label = Array.isArray(type) ? type.join(', ') : type;
  if (!isPlainObject(input)) throw new TypeError(`${label} builder input must be a plain object`);
  if (Object.hasOwn(input, '@type')) throw new TypeError(`${label} builder owns @type`);
  if (Object.hasOwn(input, '@context')) throw new TypeError(`${label} builder input must not contain @context`);
  return createEntity({ '@type': type, ...input });
}

/** @param {unknown} value @param {{'@id': string}} reference */
function isSameReference(value, reference) {
  return isPlainObject(value) && value['@id'] === reference['@id'];
}
