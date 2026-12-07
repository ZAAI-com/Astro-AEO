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
