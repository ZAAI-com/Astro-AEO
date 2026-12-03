import { describe, expect, test } from 'vitest';
import {
  createCorpusManifest,
  normalizeCorpusManifest,
  serializeCorpusManifest,
} from './corpus-manifest.js';
import { sha256Digest } from '../shared/hash.js';

describe('CorpusManifestV1', () => {
  test('hashes source bytes, normalizes Markdown LF, and sorts all records', async () => {
    const manifest = await createCorpusManifest({
      origin: 'https://example.com',
      base: '/docs',
      tokenizer: { name: 'astro-aeo-approx', version: '1', approximate: true },
      locales: [
        {
          origin: 'https://example.com',
          locale: 'fr',
          language: 'fr',
          canonicalArtifact: '/docs/fr/llms.txt',
        },
        {
          origin: 'https://example.com',
          locale: 'en',
          language: 'en',
          canonicalArtifact: '/docs/en/llms.txt',
        },
      ],
      pages: [
        {
          origin: 'https://example.com',
          id: '/z',
          canonicalUrl: 'https://example.com/z',
          markdownUrl: '/z.md',
          locale: 'en',
          language: 'en',
          section: 'Pages',
          tokenCount: 1,
          sourceStrategy: 'rendered',
          chunks: ['/b', '/a'],
          markdown: 'a\r\nb',
        },
      ],
      artifacts: [
        {
          origin: 'https://example.com',
          pathname: '/z.txt',
          kind: 'index',
          locale: 'en',
          section: null,
          part: null,
          tokenCount: 1,
          encoding: 'identity',
          sourcePathname: null,
          contents: 'bytes',
        },
      ],
    });
    expect(manifest.locales.map((entry) => entry.locale)).toEqual(['en', 'fr']);
    expect(manifest.pages[0].chunks).toEqual(['/a', '/b']);
    expect(manifest.pages[0].hash).toBe(await sha256Digest('a\nb'));
    expect(manifest.artifacts[0].hash).toBe(await sha256Digest('bytes'));
    expect(serializeCorpusManifest(manifest)).toMatch(/^\{\n {2}"version": 1,/);
    expect(serializeCorpusManifest(manifest).endsWith('\n')).toBe(true);
    expect(serializeCorpusManifest(manifest)).not.toContain('"markdown":');
    expect(serializeCorpusManifest(manifest)).not.toContain('"contents":');
  });

  test('sorts chunk references by numeric part rather than lexicographically', () => {
    const manifest = normalizeCorpusManifest({
      version: 1,
      origin: 'https://example.com',
      base: '/',
      tokenizer: { name: 'astro-aeo-approx', version: '1', approximate: true },
      locales: [],
      pages: [
        {
          origin: 'https://example.com',
          id: '/z',
          canonicalUrl: 'https://example.com/z',
          markdownUrl: null,
          locale: null,
          language: null,
          section: 'Pages',
          tokenCount: null,
          hash: null,
          sourceStrategy: 'rendered',
          chunks: ['/llms/pages-10000.txt', '/llms/pages-9999.txt', '/llms/pages-0002.txt'],
        },
      ],
      artifacts: [],
    });
    expect(manifest.pages[0].chunks).toEqual([
      '/llms/pages-0002.txt',
      '/llms/pages-9999.txt',
      '/llms/pages-10000.txt',
    ]);
  });
});
