import { describe, expect, test } from 'vitest';
import { assertDefaults, assertResolvedSurface } from './schema-coverage.mjs';

/** A small configuration schema with the node kinds the real one uses. */
function fakeSchema() {
  return {
    type: 'object',
    properties: {
      adapter: {
        default: { type: 'console' },
        oneOf: [
          { type: 'object', properties: { type: { const: 'console' } } },
          { type: 'object', properties: { type: { const: 'jsonl' }, path: { type: 'string', default: 'events.jsonl' } } },
        ],
      },
      sections: {
        type: 'array',
        items: { type: 'object', properties: { title: { type: 'string' }, match: { type: 'string', default: '/' } } },
      },
      origins: {
        type: 'object',
        additionalProperties: { type: 'object', properties: { name: { type: 'string' } } },
      },
      options: { type: 'object', additionalProperties: true },
    },
  };
}

/** @param {Record<string, any>} resolved @param {any} schema */
function surface(resolved, schema) {
  /** @type {string[]} */
  const errors = [];
  assertResolvedSurface(resolved, schema, '', errors);
  return errors;
}

/** @param {Record<string, any>} resolved @param {any} schema */
function defaults(resolved, schema) {
  /** @type {string[]} */
  const errors = [];
  assertDefaults(resolved, schema, '', errors);
  return errors;
}

const resolved = {
  adapter: { type: 'jsonl', path: 'events.jsonl' },
  sections: [{ title: 'Home', match: '/' }],
  origins: { 'https://example.com': { name: 'Example' } },
  options: { anything: { goes: true } },
};

describe('schema coverage', () => {
  test('passes when the schema declares every resolved field, nested ones included', () => {
    expect(surface(resolved, fakeSchema())).toEqual([]);
  });

  test('reports a field missing from the oneOf branch the value selects', () => {
    const schema = fakeSchema();
    delete schema.properties.adapter.oneOf[1].properties.path;
    expect(surface(resolved, schema)).toEqual(['resolved option adapter.path is missing']);
  });

  test('reports a field missing from array items, for each element', () => {
    const schema = fakeSchema();
    delete schema.properties.sections.items.properties.match;
    expect(surface({ ...resolved, sections: [...resolved.sections, { title: 'Docs', match: '/docs' }] }, schema)).toEqual(['resolved option sections[0].match is missing', 'resolved option sections[1].match is missing']);
  });

  test('reports a field missing from an object-valued additionalProperties', () => {
    expect(surface({ ...resolved, origins: { 'https://example.com': { name: 'Example', logo: 'x' } } }, fakeSchema())).toEqual(['resolved option origins.https://example.com.logo is missing']);
  });

  test('accepts extra keys beside properties only when additionalProperties is true', () => {
    const schema = fakeSchema();
    schema.properties.sections.items.additionalProperties = true;
    const sections = [{ title: 'Home', match: '/', setup: 'x' }];
    expect(surface({ ...resolved, sections }, schema)).toEqual([]);
    delete schema.properties.sections.items.additionalProperties;
    expect(surface({ ...resolved, sections }, schema)).toEqual(['resolved option sections[0].setup is missing']);
  });

  test('reports a value that selects no oneOf branch, and still skips free-form objects', () => {
    expect(surface({ ...resolved, adapter: { type: 'webhook' } }, fakeSchema())).toEqual(['resolved option adapter matches no oneOf branch by its const properties']);
    expect(surface({ ...resolved, options: {}, origins: {} }, fakeSchema())).toEqual([]);
  });

  test('compares defaults inside the selected oneOf branch and inside items', () => {
    expect(defaults({ ...resolved, adapter: { type: 'console' } }, fakeSchema())).toEqual([]);
    expect(defaults(resolved, fakeSchema())).toEqual(['adapter default is {"type":"console"} in the schema but resolves to {"type":"jsonl","path":"events.jsonl"}']);

    const schema = fakeSchema();
    schema.properties.adapter.oneOf[1].properties.path.default = 'other.jsonl';
    schema.properties.sections.items.properties.match.default = '/home';
    expect(defaults({ ...resolved, adapter: { type: 'jsonl', path: 'events.jsonl' } }, schema)).toEqual([
      'adapter default is {"type":"console"} in the schema but resolves to {"type":"jsonl","path":"events.jsonl"}',
      'adapter.path default is "other.jsonl" in the schema but resolves to "events.jsonl"',
      'sections[0].match default is "/home" in the schema but resolves to "/"',
    ]);
  });
});
