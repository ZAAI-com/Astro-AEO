// @ts-check
import { SCHEMA_TYPES } from './schema-vocabulary.js';

/**
 * `schema.property-outside-domain`: a property on a schema.org node whose types do not define
 * it, own or inherited. The table is generated from `schema-dts` (`schema-vocabulary.js`), so it
 * is the vocabulary the typed builders accept.
 */

/** How many defining types a finding names. */
const NAMED_TYPES = 5;
/** Nodes deeper than this are not checked, as in the Google checker: hostile nesting must not exhaust the stack. */
const MAX_DEPTH = 128;

/** @type {Map<string, { parents: string[]; own: Set<string> }> | undefined} */
let table;
/** @type {Map<string, string[]> | undefined} */
let declaredBy;
/** @type {Map<string, Set<string>>} */
const closures = new Map();

function load() {
  if (table) return table;
  table = new Map();
  declaredBy = new Map();
  for (const [type, text] of Object.entries(SCHEMA_TYPES)) {
    const [parents, own] = text.split('|');
    const properties = own ? own.split(' ') : [];
    table.set(type, { parents: parents ? parents.split(' ') : [], own: new Set(properties) });
    for (const property of properties) {
      const list = declaredBy.get(property);
      if (list) list.push(type);
      else declaredBy.set(property, [type]);
    }
  }
  // Object.entries keeps the table's sorted order, so every list is sorted already.
  return table;
}

/** Whether `type` is a schema.org type the table knows. @param {string} type */
export function isKnownType(type) {
  return load().has(type);
}

/** `type` and every ancestor. @param {string} type @returns {Set<string>} */
function lineage(type) {
  const cached = closures.get(type);
  if (cached) return cached;
  const types = load();
  const result = new Set([type]);
  for (const parent of types.get(type)?.parents ?? []) for (const ancestor of lineage(parent)) result.add(ancestor);
  closures.set(type, result);
  return result;
}

/** Whether any of `types` defines `property`, itself or through a parent. @param {readonly string[]} types @param {string} property */
export function definesProperty(types, property) {
  const table = load();
  return types.some((type) => [...lineage(type)].some((ancestor) => table.get(ancestor)?.own.has(property)));
}

/** The types that declare `property` themselves, sorted. @param {string} property */
export function typesDeclaring(property) {
  load();
  return declaredBy?.get(property) ?? [];
}

/**
 * The part of a JSON-LD active context the rule reads: whether plain keys expand against the
 * schema.org vocabulary, and the terms the contexts in force define, which keep their own meaning.
 * A nested context links to the one it extends instead of copying its terms.
 * @typedef {{ schema: boolean; terms: ReadonlySet<string>; outer?: ActiveContext }} ActiveContext
 */

/** No context: plain keys are not schema.org terms. @type {ActiveContext} */
const NO_CONTEXT = Object.freeze({ schema: false, terms: new Set() });

/** `https://schema.org` or `http://schema.org`, with or without a trailing slash. @param {unknown} value */
const isSchemaOrg = (value) => typeof value === 'string' && /^https?:\/\/schema\.org\/?$/.test(value);

/** Whether a context in force defines `key` as a term. @param {ActiveContext} context @param {string} key */
function definesTerm(context, key) {
  for (let scope = /** @type {ActiveContext | undefined} */ (context); scope; scope = scope.outer) if (scope.terms.has(key)) return true;
  return false;
}

/**
 * Apply a local `@context` to the active one, as JSON-LD context processing does for what this
 * rule reads: an array applies its entries in order, `null` resets to no context, the schema.org
 * IRI makes schema.org the vocabulary, and an object adds its terms and may set or clear
 * `@vocab`. Any other remote context, or an `@import`, can define terms the rule cannot see, so
 * the result is undefined and nothing it covers is checked, until a `null` resets it.
 *
 * @param {ActiveContext | undefined} active
 * @param {unknown} local
 * @returns {ActiveContext | undefined}
 */
export function applyContext(active, local) {
  let context = active;
  /** @type {Set<string> | undefined} the terms this local context defines */
  let terms;
  for (const entry of Array.isArray(local) ? local : [local]) {
    if (entry === null) {
      context = NO_CONTEXT;
      terms = undefined;
      continue;
    }
    if (context === undefined) continue;
    if (isSchemaOrg(entry)) {
      context = { ...context, schema: true };
      continue;
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.hasOwn(entry, '@import')) {
      context = undefined;
      continue;
    }
    const definition = /** @type {Record<string, unknown>} */ (entry);
    if (!terms) context = { schema: context.schema, terms: (terms = new Set()), outer: context };
    for (const key of Object.keys(definition)) if (!key.startsWith('@')) terms.add(key);
    if (Object.hasOwn(definition, '@vocab')) context = { ...context, schema: isSchemaOrg(definition['@vocab']) };
  }
  return context;
}

/**
 * Every property outside its node's types, in one parsed JSON-LD script. A node is checked when
 * the context in force makes schema.org the vocabulary and every one of its types is in the table.
 *
 * @param {unknown} script the parsed script body
 * @returns {{ property: string; types: string[]; pointer: string; definedBy: string[] }[]}
 */
export function propertiesOutsideDomain(script) {
  /** @type {{ property: string; types: string[]; pointer: string; definedBy: string[] }[]} */
  const out = [];
  visit(script, '', NO_CONTEXT, undefined, [], 0);
  return out;

  /**
   * @param {unknown} value @param {string} pointer
   * @param {ActiveContext | undefined} active the context in force, undefined when it is unknown
   * @param {string | undefined} under the property this value is the object of
   * @param {readonly string[]} holder the types of the checked node `under` belongs to, or none
   * @param {number} depth
   */
  function visit(value, pointer, active, under, holder, depth) {
    if (depth > MAX_DEPTH) return;
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${pointer}/${index}`, active, under, holder, depth + 1));
      return;
    }
    if (!value || typeof value !== 'object') return;
    const node = /** @type {Record<string, unknown>} */ (value);
    // A nested `@context` adds to the one in force rather than replacing it.
    const context = Object.hasOwn(node, '@context') ? applyContext(active, node['@context']) : active;
    const types = typeof node['@type'] === 'string' ? [node['@type']] : Array.isArray(node['@type']) && node['@type'].every((type) => typeof type === 'string') ? /** @type {string[]} */ (node['@type']) : [];
    const checked = context !== undefined && context.schema && types.length > 0 && types.every(isKnownType);
    const role = checked && types.some((type) => lineage(type).has('Role'));
    const action = checked && types.some((type) => lineage(type).has('Action'));
    for (const [key, child] of Object.entries(node)) {
      const childPointer = `${pointer}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;
      if (checked && !key.startsWith('@') && !key.includes(':') && !definesTerm(context, key) && !allowed(key, types, role, action, under, holder)) {
        out.push({ property: key, types, pointer: childPointer, definedBy: typesDeclaring(key).slice(0, NAMED_TYPES) });
      }
      // `@graph` and other keywords pass their subject on; a property becomes the next subject,
      // and only a checked node lends its types to the Action constraints below it.
      if (key.startsWith('@')) visit(child, childPointer, context, under, holder, depth + 1);
      else visit(child, childPointer, context, key, checked ? types : [], depth + 1);
    }
  }
}

/**
 * @param {string} key @param {readonly string[]} types @param {boolean} role @param {boolean} action
 * @param {string | undefined} under @param {readonly string[]} holder
 */
function allowed(key, types, role, action, under, holder) {
  if (definesProperty(types, key)) return true;
  // A Role node repeats the property it qualifies (`"member": { "@type": "OrganizationRole", "member": ... }`).
  if (role && key === under) return true;
  // Action constraints: `query-input`, `object-output` (schema-dts `WithActionConstraints`). The
  // property may also be the holder's: Google's math solver puts `mathExpression-input` on a
  // `SolveMathAction` under a `MathSolver`, which defines `mathExpression`.
  const constraint = /^(.+)-(?:input|output)$/.exec(key);
  return action && constraint !== null && (definesProperty(types, constraint[1]) || definesProperty(holder, constraint[1]));
}
