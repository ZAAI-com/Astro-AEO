#!/usr/bin/env node
import { serializeReportSchemas } from './report-schemas.mjs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildSchema, serializeSchema } from './schema-definition.mjs';
import { serializeRagRecordSchema, serializeRagIndexSchema } from './rag-schema.mjs';
import { serializeAnalyticsEventSchema } from './analytics-schema.mjs';
import { serializeAuditReportSchema } from './audit-report-schema.mjs';
import { PACKAGE_ROOT } from '../lib/paths.mjs';
import { resolveConfig } from '../../../src/config/config.js';

const destination = resolve(PACKAGE_ROOT, 'schema/astro-aeo.schema.json');
const committed = await readFile(destination, 'utf8').catch(() => '');
const expected = serializeSchema();

const auditDestination = resolve(PACKAGE_ROOT, 'schema/audit-report-v1.schema.json');
if ((await readFile(auditDestination, 'utf8').catch(() => '')) !== serializeAuditReportSchema()) {
  console.error(
    'schema/audit-report-v1.schema.json is stale. Run: node kit/scripts/schema/generate-schema.mjs',
  );
  process.exitCode = 1;
}

if (
  (await readFile(resolve(PACKAGE_ROOT, 'schema/analytics-event-v1.schema.json'), 'utf8').catch(
    () => '',
  )) !== serializeAnalyticsEventSchema()
) {
  console.error(
    'schema/analytics-event-v1.schema.json is stale. Run: node kit/scripts/schema/generate-schema.mjs',
  );
  process.exitCode = 1;
}

if (committed !== expected) {
  console.error(
    'schema/astro-aeo.schema.json is stale. Run: node kit/scripts/schema/generate-schema.mjs',
  );
  process.exitCode = 1;
} else {
  const sourceSchema = buildSchema();
  const publishedSchema = JSON.parse(committed);
  const resolved = resolveConfig();
  const errors = [];
  assertResolvedSurface(resolved, publishedSchema, '', errors);
  assertDefaults(resolved, sourceSchema, '', errors);
  if (errors.length > 0) {
    for (const error of errors) console.error(`configuration schema: ${error}`);
    process.exitCode = 1;
  } else {
    console.log('Configuration schema is current and covers the resolved configuration surface.');
  }
}

function assertResolvedSurface(value, schema, path, errors) {
  if (!isPlainObject(value) || !isPlainObject(schema?.properties)) return;
  for (const [key, child] of Object.entries(value)) {
    const dotted = path ? `${path}.${key}` : key;
    // Resolved-only policy derived from discovery.robots.includeSitemap.
    if (dotted === 'discovery.robots.sitemapPolicy') continue;
    const childSchema = schema.properties[key];
    if (!childSchema) {
      errors.push(`resolved option ${dotted} is missing`);
      continue;
    }
    assertResolvedSurface(child, childSchema, dotted, errors);
  }
}

function assertDefaults(resolved, schema, path, errors) {
  if (!isPlainObject(schema)) return;
  if (Object.prototype.hasOwnProperty.call(schema, 'default') && path) {
    const actual = getPath(resolved, path);
    if (JSON.stringify(actual) !== JSON.stringify(schema.default)) {
      errors.push(
        `${path} default is ${JSON.stringify(schema.default)} in the schema but resolves to ${JSON.stringify(actual)}`,
      );
    }
  }
  if (!isPlainObject(schema.properties)) return;
  for (const [key, childSchema] of Object.entries(schema.properties)) {
    const dotted = path ? `${path}.${key}` : key;
    assertDefaults(resolved, childSchema, dotted, errors);
  }
}

function getPath(value, path) {
  return path.split('.').reduce((current, key) => current?.[key], value);
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

for (const [file, serialize] of [
  ['rag-record-v1.schema.json', serializeRagRecordSchema],
  ['rag-index-v1.schema.json', serializeRagIndexSchema],
]) {
  if (
    (await readFile(resolve(PACKAGE_ROOT, 'schema', file), 'utf8').catch(() => '')) !== serialize()
  ) {
    console.error(`schema/${file} is stale. Run: node kit/scripts/schema/generate-schema.mjs`);
    process.exitCode = 1;
  }
}

for (const [name, body] of Object.entries(serializeReportSchemas())) {
  if (
    (await readFile(resolve(PACKAGE_ROOT, 'schema', name + '.schema.json'), 'utf8').catch(
      () => '',
    )) !== body
  ) {
    console.error(
      'schema/' + name + '.schema.json is stale. Run: node kit/scripts/schema/generate-schema.mjs',
    );
    process.exitCode = 1;
  }
}
