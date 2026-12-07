import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { buildSchema, serializeSchema } from './schema-definition.mjs';
import { assertExactPathname } from '../../src/base/output/artifact-path.js';
import { PACKAGE_ROOT } from '../../testing/paths.js';

const published = JSON.parse(serializeSchema());

describe('published configuration schema', () => {
  test('the committed artifact is fresh', () => {
    const committed = readFileSync(join(PACKAGE_ROOT, 'schema/astro-aeo.schema.json'), 'utf8');
    expect(committed).toBe(serializeSchema());
  });

  test('analytics adapters accept only values resolveAdapter accepts', () => {
    const adapter = (value) => conforms({ analytics: { adapter: value } });
    expect(adapter({ type: 'webhook', url: 'https://hooks.example.test:8443/v1?team=a' })).toBe(true);
    expect(adapter({ type: 'opentelemetry', endpoint: 'https://[::1]:4318/v1/metrics' })).toBe(true);
    // Leading zeros in a port, as `new URL` accepts them.
    for (const url of ['https://hooks.example.test:00080/v1', 'https://hooks.example.test:065535']) expect(adapter({ type: 'webhook', url }), url).toBe(true);
    for (const url of ['https://hooks.example.test:99999', 'https://hooks.example.test:0065536', 'https://user:secret@hooks.example.test', 'https://hooks.example.test/#x', 'http://hooks.example.test']) {
      expect(adapter({ type: 'webhook', url }), url).toBe(false);
    }
    expect(adapter({ type: 'jsonl', path: '.astro/aeo-analytics/events-v1.jsonl' })).toBe(true);
    for (const path of ['', '/var/log/events.jsonl', '../events.jsonl', '..', 'C:\\logs\\events.jsonl', 'a\nb']) {
      expect(adapter({ type: 'jsonl', path }), JSON.stringify(path)).toBe(false);
    }
    expect(adapter({ type: 'module', module: './sink.mjs' })).toBe(true);
    expect(adapter({ type: 'module', module: 'file:///srv/sink.mjs' })).toBe(true);
    for (const module of ['https://cdn.example.test/sink.mjs', '   ', 'node:fs']) {
      expect(adapter({ type: 'module', module }), module).toBe(false);
    }
  });

  test('catalog entries require a non-empty module specifier', () => {
    const sourceItems = buildSchema().properties.pages.properties.catalogs.items;
    const publishedItems = published.properties.pages.properties.catalogs.items;
    expect(sourceItems.required).toEqual(['module']);
    expect(publishedItems.required).toEqual(['module']);
    expect(conforms({ pages: { catalogs: [{ module: './catalog.js' }] } })).toBe(true);
    expect(conforms({ pages: { catalogs: [{}] } })).toBe(false);
    expect(conforms({ pages: { catalogs: [{ module: '' }] } })).toBe(false);
  });

  test('section matches accept a { locale, path } object like resolveConfig does', () => {
    const match = (value) => conforms({ corpus: { index: { sections: [{ title: 'S', match: value }] } } });
    for (const valid of ['/', ['/blog/**'], { locale: 'en' }, { locale: ['fr', 'de'] }, { path: '/blog/**' }, { locale: 'fr', path: ['/blog/**', '/news/**'] }]) {
      expect(match(valid), JSON.stringify(valid)).toBe(true);
    }
    for (const invalid of [{}, { lang: 'en' }, { locale: 'en', pathname: '/x' }, { locale: '' }, { locale: [] }, { locale: [''] }, { path: 1 }, { path: [] }]) {
      expect(match(invalid), JSON.stringify(invalid)).toBe(false);
    }
  });

  test('publishes development dynamic-route discovery modes', () => {
    const source = buildSchema().properties.pages.properties.devDynamicDiscovery;
    const publishedOption = published.properties.pages.properties.devDynamicDiscovery;
    expect(source.default).toBe('startup');
    expect(source.anyOf).toEqual([{ type: 'string', enum: ['startup', 'hot'] }, { const: false }]);
    expect(publishedOption.anyOf).toEqual(source.anyOf);
    for (const mode of ['startup', 'hot', false]) {
      expect(conforms({ pages: { devDynamicDiscovery: mode } })).toBe(true);
    }
    for (const mode of ['reload', true, null]) {
      expect(conforms({ pages: { devDynamicDiscovery: mode } })).toBe(false);
    }
  });

  test.each([
    ['/x', true],
    ['/docs/llms.txt', true],
    ['/sale-100%25.txt', true],
    ['/caf%C3%A9.json', true],
    ['/%20space', true],
    ['/%F0%9F%90%83.json', true],
    ['/', false],
    ['relative.json', false],
    ['//x', false],
    ['/a//b', false],
    ['/.', false],
    ['/..', false],
    ['/a/.', false],
    ['/a/..', false],
    ['/a/./b', false],
    ['/a/../b', false],
    ['/a/', false],
    ['/a?query', false],
    ['/a#fragment', false],
    ['/a*', false],
    ['/a{x}', false],
    ['/a[x]', false],
    ['/a\\b', false],
    ['/café.json', false],
    ['/caf%c3%a9.json', false],
    ['/%61.txt', false],
    ['/literal%2520escape.txt', false],
    ['/foo%2Fbar', false],
    ['/foo%5Cbar', false],
    ['/foo%zz', false],
    ['/%FF', false],
  ])('keeps exact-path runtime and schema validation aligned for %s', (pathname, accepted) => {
    let runtimeAccepted = true;
    try {
      assertExactPathname(pathname);
    } catch {
      runtimeAccepted = false;
    }
    expect(runtimeAccepted).toBe(accepted);
    for (const value of [{ artifacts: { replace: [pathname] } }, { schema: { corpus: { graphPath: pathname } } }, { schema: { corpus: { mapPath: pathname } } }]) {
      expect(conforms(value), JSON.stringify(value)).toBe(accepted);
    }
  });

  test('reuses one exact-path schema for replacement and corpus outputs', () => {
    const schema = buildSchema();
    const replace = schema.properties.artifacts.properties.replace.items;
    const corpus = schema.properties.schema.properties.corpus.properties;
    expect(replace.pattern).toBe(corpus.graphPath.pattern);
    expect(replace.pattern).toBe(corpus.mapPath.pattern);
  });

  test('rejects every 1.0 alias removed in 2.0', () => {
    for (const removed of [
      { include: ['**'] },
      { exclude: [] },
      { respectNoindex: true },
      { stripTitleSuffix: false },
      { dotmd: { enabled: false } },
      { dotmd: { dotmdMetadata: true } },
      { llmsTxt: { defaultSection: false } },
      { llmsFullTxt: { mode: 'index' } },
      { urlMap: { enabled: true } },
      { robotsTxt: { allow: ['GPTBot'] } },
      { sitemap: { enabled: false } },
      { sitemapAlias: { outputFilename: 'sitemap.xml' } },
      { domainProfile: { contact: 'team@example.com' } },
    ]) {
      expect(conforms(removed), JSON.stringify(removed)).toBe(false);
    }
    expect(JSON.stringify(buildSchema())).not.toContain('"deprecated"');
  });

  test('publishes the 1.3 corpus, locale, cache, crawler, and IndexNow contracts', () => {
    expect(
      conforms({
        corpus: {
          small: { enabled: true, maxTokens: 20_000 },
          chunks: { enabled: true, maxTokensPerFile: 100_000, by: 'section' },
          manifest: { enabled: true },
          tokenizer: { module: './tokenizer.js', options: { encoding: 'example' } },
          compression: { gzip: true },
        },
        i18n: { indexes: 'both', unresolvedLanguage: 'exclude' },
        cache: { enabled: false },
        discovery: {
          robots: {
            policy: 'retrieval-only',
            contentSignals: { search: true, aiInput: true, aiTrain: false },
          },
          indexNow: {
            enabled: true,
            submit: 'changed',
            state: 'private',
            key: { source: 'env', name: 'INDEXNOW_KEY' },
            keyLocation: '/indexnow.txt',
            origins: [{ origin: 'https://example.com', key: { source: 'file', path: '/run/secrets/key' } }],
          },
        },
      }),
    ).toBe(true);

    for (const invalid of [
      { corpus: { small: { maxTokens: 0 } } },
      { corpus: { chunks: { maxTokensPerFile: 1.5 } } },
      { corpus: { chunks: { by: 'page' } } },
      { corpus: { tokenizer: {} } },
      { i18n: { indexes: 'everywhere' } },
      { i18n: { unresolvedLanguage: 'guess' } },
      { discovery: { robots: { policy: 'unknown' } } },
      { discovery: { robots: { policy: 'open', universalAllow: true } } },
      { discovery: { robots: { contentSignals: { search: true, aiInput: false } } } },
      { discovery: { indexNow: { key: { source: 'literal', value: 'secret' } } } },
      { discovery: { indexNow: { key: { source: 'env', name: 'NOT VALID' } } } },
      { discovery: { indexNow: { key: { source: 'file', path: '   ' } } } },
      { discovery: { indexNow: { key: { source: 'file', path: 'key\0file' } } } },
      { discovery: { indexNow: { origins: [{ origin: 'https://example.com', key: { source: 'file', path: '\0' } }] } } },
      { discovery: { indexNow: { keyLocation: '/key.txt?secret=yes' } } },
    ]) {
      expect(conforms(invalid), JSON.stringify(invalid)).toBe(false);
    }
  });
});

function conforms(value) {
  return matches(value, published);
}

function matches(value, schema) {
  if (schema.$ref) return matches(value, resolveReference(schema.$ref));
  if (schema.anyOf && !schema.anyOf.some((candidate) => matches(value, candidate))) return false;
  if (schema.oneOf && schema.oneOf.filter((candidate) => matches(value, candidate)).length !== 1) return false;
  if (schema.allOf && !schema.allOf.every((candidate) => matches(value, candidate))) return false;
  if (schema.not && matches(value, schema.not)) return false;
  if (schema.if && matches(value, schema.if) && schema.then && !matches(value, schema.then)) return false;
  if ('const' in schema && value !== schema.const) return false;
  if (schema.enum && !schema.enum.includes(value)) return false;

  if (schema.type === 'boolean' && typeof value !== 'boolean') return false;
  if (schema.type === 'string') {
    if (typeof value !== 'string') return false;
    if (schema.minLength !== undefined && value.length < schema.minLength) return false;
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(value)) return false;
  }
  if (schema.type === 'integer') {
    if (!Number.isInteger(value)) return false;
    if (schema.minimum !== undefined && value < schema.minimum) return false;
    if (schema.maximum !== undefined && value > schema.maximum) return false;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) return false;
    if (schema.minItems !== undefined && value.length < schema.minItems) return false;
    if (schema.items && value.some((item) => !matches(item, schema.items))) return false;
  }
  if (schema.type === 'object' || (isObject(value) && (schema.required || schema.properties))) {
    if (!isObject(value)) return false;
    if (schema.required?.some((key) => !(key in value))) return false;
    if (schema.minProperties !== undefined && Object.keys(value).length < schema.minProperties) return false;
    for (const [key, child] of Object.entries(value)) {
      if (schema.properties?.[key]) {
        if (!matches(child, schema.properties[key])) return false;
      } else if (schema.additionalProperties === false) {
        return false;
      }
    }
  }
  return true;
}

function resolveReference(reference) {
  if (!reference.startsWith('#/')) throw new Error(`Unsupported schema reference: ${reference}`);
  return reference
    .slice(2)
    .split('/')
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'))
    .reduce((value, key) => value[key], published);
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
