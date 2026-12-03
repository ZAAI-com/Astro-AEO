// @ts-check
// Graph creation and merging: entry normalization, deduplication, provenance and types.
import {
  GRAPH_ROLES,
  GRAPH_VERSION,
  PROVENANCE_SOURCES,
  SCHEMA_CONTEXT,
  SINGLETON_ROLES,
} from './constants.js';
import {
  childPointer,
  cloneJson,
  deepEqual,
  isPlainObject,
  orderedUnique,
  requireString,
  sortJson,
} from './json.js';
import { createEntity } from './entity.js';

/** @typedef {import('./entity.js').ConflictPolicy} ConflictPolicy */
/** @typedef {import('./entity.js').Provenance} Provenance */
/** @typedef {import('./entity.js').Entry} Entry */
/** @typedef {import('./entity.js').Conflict} Conflict */
/** @typedef {import('./entity.js').RuntimeGraph} RuntimeGraph */

/**
 * Normalize and merge graph input.
 * @param {unknown} input
 * @param {{conflictPolicy?: ConflictPolicy}} [options]
 * @returns {RuntimeGraph}
 */
export function createGraph(input, options = {}) {
  const policy = normalizeConflictPolicy(options.conflictPolicy);
  const collected = collectGraphInput(input);
  return mergeEntries(collected.entries, policy, collected.conflicts);
}

/**
 * Merge several graphs in their supplied order.
 * @param {readonly unknown[]} inputs
 * @param {{conflictPolicy?: ConflictPolicy}} [options]
 * @returns {RuntimeGraph}
 */
export function mergeGraph(inputs, options = {}) {
  if (!Array.isArray(inputs)) throw new TypeError('mergeGraph expects an array of graph inputs');
  /** @type {Entry[]} */
  const entries = [];
  /** @type {Conflict[]} */
  const conflicts = [];
  for (const input of inputs) {
    const collected = collectGraphInput(input);
    entries.push(...collected.entries);
    conflicts.push(...collected.conflicts);
  }
  return mergeEntries(entries, normalizeConflictPolicy(options.conflictPolicy), conflicts);
}

/**
 * Deduplicate a graph while retaining semantic array and entry order.
 * @param {unknown} input
 * @param {{conflictPolicy?: ConflictPolicy}} [options]
 * @returns {RuntimeGraph}
 */
export function deduplicateGraph(input, options = {}) {
  return createGraph(input, options);
}

/**
 * @param {unknown} input
 * @returns {{entries: Entry[], conflicts: Conflict[]}}
 */
function collectGraphInput(input) {
  if (isRuntimeGraph(input)) {
    return {
      entries: input.entries.map(normalizeEntry),
      conflicts: input.conflicts.map(normalizeConflict),
    };
  }
  if (isPlainObject(input) && Object.hasOwn(input, '@context') && Object.hasOwn(input, '@graph')) {
    if (input['@context'] !== SCHEMA_CONTEXT && input['@context'] !== `${SCHEMA_CONTEXT}/`) {
      throw new TypeError('Schema graph context must be https://schema.org');
    }
    if (!Array.isArray(input['@graph']))
      throw new TypeError('Schema graph @graph must be an array');
    return { entries: input['@graph'].map((entity) => normalizeEntry(entity)), conflicts: [] };
  }
  if (Array.isArray(input)) {
    return { entries: input.map((entry) => normalizeEntry(entry)), conflicts: [] };
  }
  return { entries: [normalizeEntry(input)], conflicts: [] };
}

/** @param {unknown} input @returns {Entry} */
function normalizeEntry(input) {
  if (isPlainObject(input) && !Object.hasOwn(input, '@type') && Object.hasOwn(input, 'entity')) {
    const entity = createEntity(input.entity);
    return {
      entity,
      roles: normalizeRoles(input.roles),
      provenance: normalizeProvenance(input.provenance),
    };
  }
  return {
    entity: createEntity(/** @type {Record<string, any>} */ (input)),
    roles: [],
    provenance: [{ source: 'api' }],
  };
}

/** @param {unknown} roles @returns {string[]} */
function normalizeRoles(roles) {
  if (roles === undefined) return [];
  const values = Array.isArray(roles) ? roles : [roles];
  /** @type {string[]} */
  const result = [];
  for (const role of values) {
    if (typeof role !== 'string' || !GRAPH_ROLES.has(role)) {
      throw new TypeError('Unknown schema graph role');
    }
    if (!result.includes(role)) result.push(role);
  }
  return result;
}

/** @param {unknown} provenance @returns {Provenance[]} */
function normalizeProvenance(provenance) {
  if (provenance === undefined) return [{ source: 'api' }];
  const values = Array.isArray(provenance) ? provenance : [provenance];
  if (values.length === 0) return [{ source: 'api' }];
  return values.map((item) => {
    if (
      !isPlainObject(item) ||
      typeof item.source !== 'string' ||
      !PROVENANCE_SOURCES.has(item.source)
    ) {
      throw new TypeError('Unknown schema graph provenance source');
    }
    /** @type {Provenance & Record<string, string>} */
    const normalized = { source: item.source };
    if (item.pointer !== undefined) {
      if (
        typeof item.pointer !== 'string' ||
        (item.pointer !== '' && !item.pointer.startsWith('/'))
      ) {
        throw new TypeError('Graph provenance pointer must be an RFC 6901 pointer');
      }
      normalized.pointer = item.pointer;
    }
    for (const key of ['pathname', 'sourcePath', 'plugin']) {
      if (item[key] === undefined) continue;
      normalized[key] = requireString(item[key], `Graph provenance ${key}`);
    }
    return normalized;
  });
}

/** @param {unknown} value @returns {Conflict} */
function normalizeConflict(value) {
  if (!isPlainObject(value)) throw new TypeError('Graph conflict must be a plain object');
  const policy = normalizeConflictPolicy(value.policy);
  const resolution = value.resolution;
  if (resolution !== 'unresolved' && resolution !== 'first' && resolution !== 'last') {
    throw new TypeError('Graph conflict resolution is invalid');
  }
  const conflict = /** @type {Conflict} */ ({
    pointer: requireString(value.pointer, 'Graph conflict pointer'),
    policy,
    resolution,
    first: normalizeProvenance(value.first),
    incoming: normalizeProvenance(value.incoming),
  });
  if (value.entityId !== undefined)
    conflict.entityId = requireString(value.entityId, 'Graph conflict ID');
  if (value.role !== undefined) {
    const [role] = normalizeRoles(value.role);
    conflict.role = role;
  }
  return conflict;
}

/**
 * @param {Entry[]} inputs
 * @param {ConflictPolicy} policy
 * @param {Conflict[]} initialConflicts
 * @returns {RuntimeGraph}
 */
export function mergeEntries(inputs, policy, initialConflicts = []) {
  /** @type {Entry[]} */
  const entries = [];
  /** @type {Conflict[]} */
  const conflicts = initialConflicts.map(normalizeConflict);
  /** @type {Map<string, number>} */
  const ids = new Map();

  for (const rawEntry of inputs) {
    const incoming = normalizeEntry(rawEntry);
    incoming.entity = deduplicateValue(
      incoming.entity,
      '',
      policy,
      conflicts,
      incoming.provenance,
      entityId(incoming.entity),
    );
    const id = entityId(incoming.entity);
    let index = id === undefined ? -1 : (ids.get(id) ?? -1);
    let adoptedRole;

    if (index < 0) {
      const singleton = singletonMatch(entries, incoming);
      index = singleton.index;
      adoptedRole = singleton.role;
    }
    if (index < 0 && id === undefined) {
      index = entries.findIndex((entry) => deepEqual(entry.entity, incoming.entity));
    }

    if (index < 0) {
      entries.push(incoming);
      if (id !== undefined) ids.set(id, entries.length - 1);
      continue;
    }

    const existing = entries[index];
    const existingId = entityId(existing.entity);
    const incomingId = entityId(incoming.entity);
    const existingInferred = isInferenceOnly(existing.provenance);
    const incomingInferred = isInferenceOnly(incoming.provenance);
    let chosenId = existingId;
    if (existingInferred && !incomingInferred && incomingId !== undefined) chosenId = incomingId;
    if (!existingInferred && incomingInferred && existingId !== undefined) chosenId = existingId;
    if (chosenId === undefined) chosenId = incomingId;

    const firstEntity =
      chosenId === existingId ? existing.entity : { ...existing.entity, '@id': chosenId };
    const nextEntity =
      chosenId === incomingId ? incoming.entity : { ...incoming.entity, '@id': chosenId };
    const mergedEntity = mergeValues(
      firstEntity,
      nextEntity,
      '',
      policy,
      conflicts,
      existing.provenance,
      incoming.provenance,
      chosenId,
      adoptedRole,
    );
    entries[index] = {
      entity: mergedEntity,
      roles: orderedUnique([...existing.roles, ...incoming.roles]),
      provenance: uniqueProvenance([...existing.provenance, ...incoming.provenance]),
    };
    if (existingId !== undefined && existingId !== chosenId) ids.delete(existingId);
    if (incomingId !== undefined && incomingId !== chosenId) ids.delete(incomingId);
    if (chosenId !== undefined) ids.set(chosenId, index);
  }

  return { version: GRAPH_VERSION, entries, conflicts };
}

/**
 * Deduplicate arrays already present inside one entity.
 * @param {any} value
 * @param {string} pointer
 * @param {ConflictPolicy} policy
 * @param {Conflict[]} conflicts
 * @param {Provenance[]} provenance
 * @param {string | undefined} id
 * @returns {any}
 */
function deduplicateValue(value, pointer, policy, conflicts, provenance, id) {
  if (Array.isArray(value)) {
    /** @type {any[]} */
    const result = [];
    for (const rawItem of value) {
      const item = deduplicateValue(
        rawItem,
        `${pointer}/${result.length}`,
        policy,
        conflicts,
        provenance,
        id,
      );
      const itemId =
        isPlainObject(item) && typeof item['@id'] === 'string' ? item['@id'] : undefined;
      const index = result.findIndex((current) => {
        if (itemId !== undefined && isPlainObject(current)) return current['@id'] === itemId;
        return deepEqual(current, item);
      });
      if (index < 0) {
        result.push(item);
      } else if (itemId !== undefined && isPlainObject(result[index])) {
        result[index] = mergeValues(
          result[index],
          item,
          `${pointer}/${index}`,
          policy,
          conflicts,
          provenance,
          provenance,
          id,
          undefined,
        );
      }
    }
    return result;
  }
  if (!isPlainObject(value)) return value;
  /** @type {Record<string, any>} */
  const result = {};
  for (const [key, child] of Object.entries(value)) {
    result[key] = deduplicateValue(
      child,
      childPointer(pointer, key),
      policy,
      conflicts,
      provenance,
      id,
    );
  }
  return result;
}

/**
 * @param {any} first
 * @param {any} incoming
 * @param {string} pointer
 * @param {ConflictPolicy} policy
 * @param {Conflict[]} conflicts
 * @param {Provenance[]} firstProvenance
 * @param {Provenance[]} incomingProvenance
 * @param {string | undefined} id
 * @param {string | undefined} role
 * @returns {any}
 */
function mergeValues(
  first,
  incoming,
  pointer,
  policy,
  conflicts,
  firstProvenance,
  incomingProvenance,
  id,
  role,
) {
  if (deepEqual(first, incoming)) return cloneJson(first, pointer, new Set());
  if (pointer === '/@type' || pointer.endsWith('/@type')) return mergeTypes(first, incoming);

  if (isPlainObject(first) && isPlainObject(incoming)) {
    /** @type {Record<string, any>} */
    const result = {};
    for (const key of Object.keys(first))
      result[key] = cloneJson(first[key], childPointer(pointer, key), new Set());
    for (const key of Object.keys(incoming)) {
      const nextPointer = childPointer(pointer, key);
      result[key] = Object.hasOwn(result, key)
        ? mergeValues(
            result[key],
            incoming[key],
            nextPointer,
            policy,
            conflicts,
            firstProvenance,
            incomingProvenance,
            id,
            role,
          )
        : cloneJson(incoming[key], nextPointer, new Set());
    }
    return result;
  }

  if (Array.isArray(first) && Array.isArray(incoming)) {
    return mergeArrays(
      first,
      incoming,
      pointer,
      policy,
      conflicts,
      firstProvenance,
      incomingProvenance,
      id,
      role,
    );
  }

  const firstIsInference = isInferenceOnly(provenanceAt(firstProvenance, pointer));
  const incomingIsInference = isInferenceOnly(provenanceAt(incomingProvenance, pointer));
  if (firstIsInference !== incomingIsInference) {
    return firstIsInference
      ? cloneJson(incoming, pointer, new Set())
      : cloneJson(first, pointer, new Set());
  }

  conflicts.push({
    ...(id === undefined ? {} : { entityId: id }),
    ...(role === undefined ? {} : { role }),
    pointer: pointer || '',
    policy,
    resolution: policy === 'error' ? 'unresolved' : policy,
    first: firstProvenance.map(cloneProvenance),
    incoming: incomingProvenance.map(cloneProvenance),
  });
  return cloneJson(policy === 'last' ? incoming : first, pointer, new Set());
}

/**
 * @param {any[]} first
 * @param {any[]} incoming
 * @param {string} pointer
 * @param {ConflictPolicy} policy
 * @param {Conflict[]} conflicts
 * @param {Provenance[]} firstProvenance
 * @param {Provenance[]} incomingProvenance
 * @param {string | undefined} id
 * @param {string | undefined} role
 * @returns {any[]}
 */
function mergeArrays(
  first,
  incoming,
  pointer,
  policy,
  conflicts,
  firstProvenance,
  incomingProvenance,
  id,
  role,
) {
  const result = first.map((value, index) => cloneJson(value, `${pointer}/${index}`, new Set()));
  for (const value of incoming) {
    const valueId =
      isPlainObject(value) && typeof value['@id'] === 'string' ? value['@id'] : undefined;
    const index = result.findIndex((current) => {
      if (valueId !== undefined && isPlainObject(current)) return current['@id'] === valueId;
      return deepEqual(current, value);
    });
    if (index < 0) {
      result.push(cloneJson(value, `${pointer}/${result.length}`, new Set()));
      continue;
    }
    if (valueId !== undefined && isPlainObject(result[index]) && isPlainObject(value)) {
      result[index] = mergeValues(
        result[index],
        value,
        `${pointer}/${index}`,
        policy,
        conflicts,
        firstProvenance,
        incomingProvenance,
        id,
        role,
      );
    }
  }
  return result;
}

/** @param {Entry[]} entries @param {Entry} incoming @returns {{index: number, role?: string}} */
function singletonMatch(entries, incoming) {
  const incomingInference = isInferenceOnly(incoming.provenance);
  for (const role of incoming.roles) {
    if (!SINGLETON_ROLES.has(role)) continue;
    const index = entries.findIndex(
      (entry) => entry.roles.includes(role) && compatibleTypes(entry.entity, incoming.entity),
    );
    if (index < 0) continue;
    const existingInference = isInferenceOnly(entries[index].provenance);
    if (existingInference || incomingInference) return { index, role };
  }
  return { index: -1 };
}

/** @param {Record<string, any>} first @param {Record<string, any>} second */
function compatibleTypes(first, second) {
  const left = normalizeTypes(first['@type']);
  const right = normalizeTypes(second['@type']);
  return left.some((type) => right.includes(type));
}

/** @param {unknown} first @param {unknown} second @returns {string | string[]} */
function mergeTypes(first, second) {
  const types = orderedUnique([...normalizeTypes(first), ...normalizeTypes(second)]);
  return types.length === 1 ? types[0] : types;
}

/** @param {unknown} value @returns {string[]} */
export function normalizeTypes(value) {
  const values = Array.isArray(value) ? value : [value];
  return values.filter((item) => typeof item === 'string');
}

/** @param {Record<string, any>} entity @returns {string | undefined} */
function entityId(entity) {
  return typeof entity['@id'] === 'string' ? entity['@id'] : undefined;
}

/** @param {Provenance[]} provenance @param {string} pointer @returns {Provenance[]} */
function provenanceAt(provenance, pointer) {
  const selected = provenance.filter((item) => {
    if (item.pointer === undefined || item.pointer === '') return true;
    return pointer === item.pointer || pointer.startsWith(`${item.pointer}/`);
  });
  return selected.length === 0 ? provenance : selected;
}

/** @param {Provenance[]} provenance */
function isInferenceOnly(provenance) {
  return provenance.length > 0 && provenance.every((item) => item.source === 'inference');
}

/** @param {Provenance[]} values @returns {Provenance[]} */
function uniqueProvenance(values) {
  /** @type {Provenance[]} */
  const result = [];
  const seen = new Set();
  for (const value of values) {
    const key = JSON.stringify(sortJson(value));
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cloneProvenance(value));
  }
  return result;
}

/** @param {Provenance} value @returns {Provenance} */
function cloneProvenance(value) {
  return { ...value };
}

/** @param {unknown} value @returns {value is RuntimeGraph} */
function isRuntimeGraph(value) {
  return (
    isPlainObject(value) &&
    !Object.hasOwn(value, '@type') &&
    value.version === GRAPH_VERSION &&
    Array.isArray(value.entries) &&
    Array.isArray(value.conflicts)
  );
}

/** @param {ConflictPolicy | undefined} policy @returns {ConflictPolicy} */
function normalizeConflictPolicy(policy) {
  const value = policy ?? 'error';
  if (value !== 'error' && value !== 'first' && value !== 'last') {
    throw new TypeError('Graph conflict policy must be "error", "first", or "last"');
  }
  return value;
}
