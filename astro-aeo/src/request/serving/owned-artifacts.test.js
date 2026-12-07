import { describe, expect, test } from 'vitest';
import { resolveConfig } from '../../engine/config/config.js';
import { isOwnedArtifactPath } from './owned-artifacts.js';

describe('isOwnedArtifactPath', () => {
  test('recognizes enabled fixed and configurable public artifacts', () => {
    const config = resolveConfig({
      site: { profile: { enabled: true } },
      discovery: {
        robots: { enabled: true },
        sitemap: { alias: { outputFilename: 'site-map.xml' } },
        indexNow: { enabled: true },
      },
    });
    for (const path of ['/llms.txt', '/llms-full.txt', '/robots.txt', '/.well-known/astro-aeo-indexnow-v1.json', '/.well-known/domain-profile.json', '/site-map.xml']) {
      expect(isOwnedArtifactPath(path, config), path).toBe(true);
    }
  });

  test('claims a sitemap alias name in the spelling a request carries', () => {
    for (const [outputFilename, encoded] of [
      ['site map.xml', '/site%20map.xml'],
      ['plan-du-site-é.xml', '/plan-du-site-%C3%A9.xml'],
      ['sitemap.xml', '/sitemap.xml'],
    ]) {
      const config = resolveConfig({ discovery: { sitemap: { alias: { outputFilename } } } });
      expect(new URL(`/${outputFilename}`, 'https://example.com').pathname).toBe(encoded);
      expect(isOwnedArtifactPath(encoded, config), encoded).toBe(true);
      expect(isOwnedArtifactPath(`/${outputFilename}`, config), outputFilename).toBe(true);
    }
    // Lowercase escapes decode to the same name; a doubly encoded one names another file.
    const config = resolveConfig({ discovery: { sitemap: { alias: { outputFilename: 'plan-du-site-é.xml' } } } });
    expect(isOwnedArtifactPath('/plan-du-site-%c3%a9.xml', config)).toBe(true);
    expect(isOwnedArtifactPath('/plan-du-site-%25C3%25A9.xml', config)).toBe(false);
    expect(isOwnedArtifactPath('/sitemap.xml', config)).toBe(false);
  });

  test('does not claim a sitemap alias name that the alias writer refuses', () => {
    for (const outputFilename of ['index/sitemap.xml', '/sitemap.xml', 'index\\sitemap.xml', 'sitemap?.xml', 'site#map.xml', 'site%20map.xml']) {
      const config = resolveConfig({ discovery: { sitemap: { alias: { outputFilename } } } });
      expect(isOwnedArtifactPath(`/${outputFilename.replace(/^\/+/, '')}`, config), outputFilename).toBe(false);
      expect(isOwnedArtifactPath('/sitemap.xml', config), outputFilename).toBe(false);
    }
  });

  test('does not claim disabled artifacts', () => {
    const config = resolveConfig({
      corpus: { index: { enabled: false }, full: { enabled: false } },
      discovery: { sitemap: { mode: 'disabled' } },
    });
    expect(isOwnedArtifactPath('/llms.txt', config)).toBe(false);
    expect(isOwnedArtifactPath('/sitemap.xml', config)).toBe(false);
    expect(isOwnedArtifactPath('/.well-known/astro-aeo-indexnow-v1.json', config)).toBe(false);
  });

  test('claims chunk paths according to topology', () => {
    const locale = resolveConfig({
      corpus: { chunks: { enabled: true } },
      i18n: { indexes: 'locale' },
    });
    expect(isOwnedArtifactPath('/llms/guides-0001.txt', locale)).toBe(false);
    expect(isOwnedArtifactPath('/en/llms/guides-0001.txt', locale)).toBe(true);

    const global = resolveConfig({
      corpus: { chunks: { enabled: true } },
      i18n: { indexes: 'global' },
    });
    expect(isOwnedArtifactPath('/llms/guides-0001.txt', global)).toBe(true);
    expect(isOwnedArtifactPath('/en/llms/guides-0001.txt', global)).toBe(true);

    const both = resolveConfig({
      corpus: { chunks: { enabled: true } },
      i18n: { indexes: 'both' },
    });
    expect(isOwnedArtifactPath('/llms/guides-0001.txt', both)).toBe(false);
    expect(isOwnedArtifactPath('/en/llms/guides-0001.txt', both)).toBe(true);
  });

  test('recognizes encoded schema paths in public and request spellings', () => {
    const config = resolveConfig({
      schema: { corpus: { enabled: true, graphPath: '/schema/graph%20map.jsonld' } },
    });

    expect(isOwnedArtifactPath('/schema/graph%20map.jsonld', config)).toBe(true);
    expect(isOwnedArtifactPath('/schema/graph map.jsonld', config)).toBe(true);
  });
});
