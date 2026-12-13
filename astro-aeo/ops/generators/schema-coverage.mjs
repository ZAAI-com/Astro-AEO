// @ts-check
// The coverage half of `check-schema.mjs`: walks a resolved configuration against a
// configuration schema, through nested objects, the `oneOf` branch the value selects, array
// `items` and an object-valued `additionalProperties`. Free-form objects (no `properties` and
// no object `additionalProperties`) have nothing to compare and are skipped. A key outside
// `properties` is missing unless `additionalProperties` is an object or `true`.

/**
 * Reports every resolved option the schema does not declare.
 * @param {unknown} value The resolved value at `path`.
 * @param {any} schema The schema node for `path`.
 * @param {string} path Dotted path, `''` at the root.
 * @param {string[]} errors Receives one message per problem.
 */
export function assertResolvedSurface(value, schema, path, errors) {
  if (!isPlainObject(schema)) return;
  if (Array.isArray(value)) {
    if (isPlainObject(schema.items)) value.forEach((item, index) => assertResolvedSurface(item, schema.items, `${path}[${index}]`, errors));
    return;
  }
  if (!isPlainObject(value)) return;
  if (Array.isArray(schema.oneOf)) {
    const branches = matchingBranches(value, schema.oneOf);
    if (branches.length === 1) assertResolvedSurface(value, branches[0], path, errors);
    else errors.push(`resolved option ${path} matches ${branches.length === 0 ? 'no' : 'more than one'} oneOf branch by its const properties`);
    return;
  }
  const properties = isPlainObject(schema.properties) ? schema.properties : null;
  const additional = isPlainObject(schema.additionalProperties) ? schema.additionalProperties : null;
  if (!properties && !additional) return;
  for (const [key, child] of Object.entries(value)) {
    const dotted = path ? `${path}.${key}` : key;
    // Resolved-only policy derived from discovery.robots.includeSitemap.
    if (dotted === 'discovery.robots.sitemapPolicy') continue;
    const childSchema = properties && Object.hasOwn(properties, key) ? properties[key] : additional;
    if (!childSchema) {
      // `additionalProperties: true` declares the extra keys free-form; an absent one stays strict.
      if (schema.additionalProperties !== true) errors.push(`resolved option ${dotted} is missing`);
      continue;
    }
    assertResolvedSurface(child, childSchema, dotted, errors);
  }
}

/**
 * Reports every schema `default` that differs from the resolved value at its path, including
 * defaults inside the `oneOf` branch the resolved value selects, inside `items` (against each
 * resolved element) and inside an object-valued `additionalProperties` (against each extra key).
 * @param {unknown} value The resolved value at `path`.
 * @param {any} schema The schema node for `path`.
 * @param {string} path Dotted path, `''` at the root.
 * @param {string[]} errors Receives one message per problem.
 */
export function assertDefaults(value, schema, path, errors) {
  if (!isPlainObject(schema)) return;
  if (Object.hasOwn(schema, 'default') && path) {
    if (JSON.stringify(value) !== JSON.stringify(schema.default)) {
      errors.push(`${path} default is ${JSON.stringify(schema.default)} in the schema but resolves to ${JSON.stringify(value)}`);
    }
  }
  if (Array.isArray(value)) {
    if (isPlainObject(schema.items)) value.forEach((item, index) => assertDefaults(item, schema.items, `${path}[${index}]`, errors));
    return;
  }
  if (Array.isArray(schema.oneOf) && isPlainObject(value)) {
    // assertResolvedSurface reports a value that selects no single branch.
    const branches = matchingBranches(value, schema.oneOf);
    if (branches.length === 1) assertDefaults(value, branches[0], path, errors);
  }
  const properties = isPlainObject(schema.properties) ? schema.properties : {};
  for (const [key, childSchema] of Object.entries(properties)) {
    const dotted = path ? `${path}.${key}` : key;
    assertDefaults(isPlainObject(value) ? value[key] : undefined, childSchema, dotted, errors);
  }
  if (isPlainObject(schema.additionalProperties) && isPlainObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (!Object.hasOwn(properties, key)) assertDefaults(child, schema.additionalProperties, path ? `${path}.${key}` : key, errors);
    }
  }
}

/**
 * The object branches of a `oneOf` whose `const` properties all equal the value's. A branch
 * without any `const` property cannot be told apart, so it never matches on its own.
 * @param {Record<string, unknown>} value
 * @param {unknown[]} branches
 * @returns {any[]}
 */
function matchingBranches(value, branches) {
  return branches.filter((branch) => {
    if (!isPlainObject(branch) || !isPlainObject(branch.properties)) return false;
    const constants = Object.entries(branch.properties).filter(([, child]) => isPlainObject(child) && Object.hasOwn(child, 'const'));
    return constants.length > 0 && constants.every(([key, child]) => JSON.stringify(value[key]) === JSON.stringify(child.const));
  });
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
