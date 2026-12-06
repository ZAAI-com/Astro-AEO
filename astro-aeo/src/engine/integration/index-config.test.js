import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { writePrivateFile } from '../../discovery/indexnow/cli/indexnow-io.js';
import { INDEXNOW_PREPARE_PROVIDER, indexNowPaths } from '../../discovery/indexnow/build/indexnow.js';
import { serializeIndexNowPrepareInput, sha256 } from '../../discovery/indexnow/build/indexnow-state.js';
import aeo from '../../entries/index.js';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('runtime configuration projection', () => {
  test('does not warn for build-only sitemap callbacks', async () => {
    const warnings = [];
    const integration = aeo({
      discovery: {
        sitemap: {
          mode: 'disabled',
          options: { filter: () => true, serialize: (item) => item },
        },
      },
    });

    await integration.hooks['astro:config:setup']({
      config: { integrations: [] },
      command: 'build',
      addMiddleware: vi.fn(),
      updateConfig: vi.fn(),
      logger: { warn: (message) => warnings.push(message) },
    });

    expect(warnings.join('\n')).not.toContain('discovery.sitemap.options');
  });

  test('still warns for callbacks used by the request-time pipeline', async () => {
    const warnings = [];
    const integration = aeo({
      corpus: {
        index: {
          sections: [{ title: 'Predicate', match: () => true }],
        },
      },
      discovery: { sitemap: { mode: 'disabled' } },
    });

    await integration.hooks['astro:config:setup']({
      config: { integrations: [] },
      command: 'build',
      addMiddleware: vi.fn(),
      updateConfig: vi.fn(),
      logger: { warn: (message) => warnings.push(message) },
    });

    expect(warnings.join('\n')).toContain('corpus.index.sections[0].match');
  });

  test('exposes a non-enumerable config-mode IndexNow provider without secret resolution', () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-config-indexnow-'));
    roots.push(root);
    const integration = aeo({
      discovery: {
        indexNow: {
          enabled: true,
          state: 'private',
          submit: 'all',
          key: { source: 'env', name: 'INDEXNOW_CONFIG_KEY' },
        },
      },
    });
    writePrivateFile(
      indexNowPaths(root).prepareInput,
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: '/old-project',
        mode: 'public',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        origins: [{ origin: 'https://example.com', targetDigest: sha256('built') }],
        current: [{ url: 'https://example.com/', fingerprint: sha256('page') }],
      }),
    );

    const provider = integration[INDEXNOW_PREPARE_PROVIDER];
    expect(Object.getOwnPropertyDescriptor(integration, INDEXNOW_PREPARE_PROVIDER)?.enumerable).toBe(false);
    expect(provider({ root, astroConfig: { base: '/docs' } })).toMatchObject({
      projectRoot: root,
      mode: 'private',
      submit: 'all',
      base: '/docs',
      statePathname: '/docs/.well-known/astro-aeo-indexnow-v1.json',
      key: { source: 'env', name: 'INDEXNOW_CONFIG_KEY' },
      origins: [{ origin: 'https://example.com', targetDigest: sha256('built') }],
    });
  });

  test('config-mode IndexNow input recomputes the eligible origins from the loaded config', () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-config-indexnow-'));
    roots.push(root);
    const integration = aeo({
      discovery: { indexNow: { enabled: true, state: 'private', key: { source: 'env', name: 'INDEXNOW_CONFIG_KEY' } } },
    });
    writePrivateFile(
      indexNowPaths(root).prepareInput,
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'private',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        origins: [{ origin: 'https://example.com' }],
        // The retired domain was notifiable when the build ran and carries no override.
        eligibleOrigins: ['https://example.com', 'https://example.de', 'https://example.fr'],
        current: [{ url: 'https://example.com/', fingerprint: sha256('page') }],
      }),
    );

    const provider = integration[INDEXNOW_PREPARE_PROVIDER];
    const astroConfig = {
      site: 'https://example.com',
      i18n: { locales: ['en', 'de'], defaultLocale: 'en', domains: { de: 'https://example.de' } },
    };
    expect(provider({ root, astroConfig }).eligibleOrigins).toEqual(['https://example.com', 'https://example.de']);
    // Without a usable site the cached set is the only answer available.
    expect(provider({ root, astroConfig: {} }).eligibleOrigins).toEqual(['https://example.com', 'https://example.de', 'https://example.fr']);
  });

  /** @param {string} root @param {string[]} origins */
  function cacheInput(root, origins) {
    writePrivateFile(
      indexNowPaths(root).prepareInput,
      serializeIndexNowPrepareInput({
        version: 1,
        projectRoot: root,
        mode: 'private',
        submit: 'changed',
        strict: false,
        base: '',
        statePathname: '/.well-known/astro-aeo-indexnow-v1.json',
        key: { source: 'env' },
        origins: origins.map((origin) => ({ origin })),
        eligibleOrigins: origins,
        current: [{ url: 'https://example.com/', fingerprint: sha256('page') }],
      }),
    );
  }

  test('config-mode IndexNow input drops a cached origin whose override the config retired', () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-config-indexnow-'));
    roots.push(root);
    cacheInput(root, ['https://example.com', 'https://retired.example']);
    const integration = aeo({
      discovery: { indexNow: { enabled: true, state: 'private', key: { source: 'env', name: 'INDEXNOW_CONFIG_KEY' }, origins: [{ origin: 'https://other.example' }] } },
    });
    const input = integration[INDEXNOW_PREPARE_PROVIDER]({ root, astroConfig: { site: 'https://example.com' } });
    expect(input.eligibleOrigins).toEqual(['https://example.com', 'https://other.example']);
    expect(input.origins).toEqual([{ origin: 'https://example.com' }, { origin: 'https://other.example' }]);
    // Without a usable site nothing is recomputed, so nothing is filtered either.
    expect(integration[INDEXNOW_PREPARE_PROVIDER]({ root, astroConfig: {} }).origins.map((item) => item.origin)).toEqual(['https://example.com', 'https://retired.example', 'https://other.example']);
  });

  test('config-mode IndexNow input keeps only the primary origin in public mode, as the build does', () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-config-indexnow-'));
    roots.push(root);
    cacheInput(root, ['https://example.com', 'https://secondary.example']);
    const integration = aeo({
      discovery: { indexNow: { enabled: true, state: 'public', key: { source: 'env', name: 'INDEXNOW_CONFIG_KEY' }, origins: [{ origin: 'https://secondary.example' }] } },
    });
    const input = integration[INDEXNOW_PREPARE_PROVIDER]({ root, astroConfig: { site: 'https://example.com' } });
    expect(input.eligibleOrigins).toEqual(['https://example.com']);
    expect(input.origins).toEqual([{ origin: 'https://example.com' }]);
  });
});
