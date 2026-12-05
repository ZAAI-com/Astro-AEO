import { describe, expect, test } from 'vitest';
import { resolveConfig } from '../../engine/config/config.js';
import { createLocaleSnapshot } from '../../base/shared/locale.js';
import { planCorpusArtifacts } from './corpus-artifacts.js';
import { BUILTIN_CORPUS_TOKENIZER } from './corpus-tokenizer.js';
import { renderLlmsFullTxt, renderLlmsTxt } from './render-llms-txt.js';

const siteMeta = { name: 'Example', description: 'Corpus fixture' };

function page(pathname, language, locale = language, origin = 'https://example.test') {
  const canonicalUrl = `${origin}${pathname}/`;
  return {
    id: pathname,
    pathname,
    url: canonicalUrl,
    canonicalUrl,
    markdownUrl: `${origin}${pathname}.md`,
    mdHref: `${pathname}.md`,
    title: pathname.slice(1).toUpperCase(),
    description: `${language} page`,
    markdown: `# ${language}\n\nAuthored ${language} content.`,
    language,
    locale,
    origin,
    aeoTokens: [],
    directives: {
      index: true,
      includeInLlms: true,
      includeInLlmsFull: true,
      generateMarkdown: true,
    },
    source: { kind: 'rendered', strategy: 'rendered' },
  };
}

describe('logical corpus artifact planner', () => {
  test('discloses sanitized preflight and count fallback identically for build and runtime plans', async () => {
    const config = resolveConfig({ corpus: { manifest: { enabled: true }, tokenizer: { module: './private-tokenizer.js', options: { secret: 'never publish' } } } });
    const input = { config, pages: [page('/guide', 'en')], siteMeta, origin: 'https://example.test', base: '' };
    const build = await planCorpusArtifacts(input);
    const runtime = await planCorpusArtifacts({ ...input, requestTime: true, tokenizer: BUILTIN_CORPUS_TOKENIZER, tokenizerFallback: 'preflight', tokenizerProbed: true });
    expect(build.manifest.tokenizerFallback).toEqual({ reason: 'preflight' });
    expect(runtime.manifest.tokenizerFallback).toEqual(build.manifest.tokenizerFallback);
    expect(runtime.manifest).toEqual(build.manifest);
    expect(runtime.artifacts).toEqual(build.artifacts);
    const failed = await planCorpusArtifacts({
      ...input,
      tokenizerProbed: true,
      tokenizer: {
        apiVersion: 1,
        name: 'custom',
        version: '1',
        approximate: false,
        count() {
          throw new Error('private diagnostic');
        },
      },
    });
    expect(failed.manifest.tokenizerFallback).toEqual({ reason: 'count' });
    expect(failed.manifest.tokenizer).toEqual(build.manifest.tokenizer);
    expect(failed.manifestText).toBe(build.manifestText.replace('"preflight"', '"count"'));
    expect(failed.manifestText).not.toMatch(/private|secret|never publish/);
    const fallbackMessages = (plan) => plan.diagnostics.filter((diagnostic) => diagnostic.code === 'corpus-tokenizer-fallback').map((diagnostic) => diagnostic.message);
    const preflightText = 'The configured tokenizer failed preflight; the corpus was planned with astro-aeo-approx@1.';
    expect(fallbackMessages(build)).toEqual([preflightText]);
    expect(fallbackMessages(runtime)).toEqual([preflightText]);
    expect(fallbackMessages(failed)).toEqual(['The configured tokenizer failed; the complete corpus plan was restarted with astro-aeo-approx@1.']);
    const normal = await planCorpusArtifacts({ ...input, config: resolveConfig({ corpus: { manifest: { enabled: true } } }) });
    expect(normal.manifest).not.toHaveProperty('tokenizerFallback');
  });

  test('counts companion tokens only when the manifest records them', async () => {
    const { renderMarkdownDocument } = await import('../markdown/markdown-doc.js');
    const { normalizePublishedText } = await import('./corpus-tokenizer.js');
    /** @param {boolean} enabled */
    const plan = (enabled) => {
      const config = resolveConfig({ corpus: { manifest: { enabled }, tokenizer: { module: './companion-tokenizer.js' } } });
      const guide = page('/guide', 'en');
      const companion = normalizePublishedText(renderMarkdownDocument(guide, config));
      const tokenizer = {
        apiVersion: 1,
        name: 'companion-only-failure',
        version: '1',
        approximate: false,
        /** @param {string} text */
        count(text) {
          if (text === companion) throw new Error('companion count failed');
          return text.length;
        },
      };
      return planCorpusArtifacts({ config, pages: [guide], siteMeta, origin: 'https://example.test', base: '', tokenizer, tokenizerProbed: true });
    };
    const fallbacks = (result) => result.diagnostics.filter((diagnostic) => diagnostic.code === 'corpus-tokenizer-fallback');
    const off = await plan(false);
    expect(fallbacks(off)).toEqual([]);
    expect(off.tokenizer?.name).toBe('companion-only-failure');
    const on = await plan(true);
    expect(fallbacks(on)).toHaveLength(1);
    expect(on.manifest.tokenizerFallback).toEqual({ reason: 'count' });
    expect(on.tokenizer?.name).toBe('astro-aeo-approx');
  });

  test.each([
    ['unversioned', {}],
    ['versioned', { versions: { current: 'v2' } }],
  ])('skips %s RAG with one diagnostic when no site origin exists', async (_name, corpus) => {
    const config = resolveConfig({ corpus: { ...corpus, rag: { enabled: true, publish: true } } });
    const { canonicalUrl: _canonical, markdownUrl: _markdown, origin: _origin, ...rest } = page('/guide', 'en');
    const plan = await planCorpusArtifacts({ config, pages: [{ ...rest, url: '/guide/' }], siteMeta, origin: '', base: '' });
    expect(plan.diagnostics.filter((diagnostic) => diagnostic.code === 'corpus-rag-origin-missing')).toEqual([expect.objectContaining({ severity: 'error' })]);
    expect(plan.ragRecords).toBeUndefined();
    expect(plan.artifacts.some((artifact) => artifact.kind === 'rag')).toBe(false);
    expect(plan.artifacts.map((artifact) => artifact.pathname)).toContain('/llms.txt');
  });

  test('preserves the legacy root bytes for one implicit locale', async () => {
    const config = resolveConfig();
    const pages = [{ ...page('/guide', undefined, null), language: undefined, locale: null }];
    const plan = await planCorpusArtifacts({
      pages,
      config,
      siteMeta,
      origin: 'https://example.test',
      base: '',
    });

    expect(plan.artifacts.find(({ pathname }) => pathname === '/llms.txt')?.contents).toBe(renderLlmsTxt(pages, config, siteMeta));
    expect(plan.artifacts.find(({ pathname }) => pathname === '/llms-full.txt')?.contents).toBe(renderLlmsFullTxt(pages, config, siteMeta));
  });

  test('rejects an unresolved locale group beside concrete locales in auto mode', async () => {
    const config = resolveConfig({ i18n: { indexes: 'auto' } });
    const plan = await planCorpusArtifacts({
      pages: [page('/guide', undefined, null), page('/en/guide', 'en', 'en')],
      config,
      siteMeta,
      origin: 'https://example.test',
      base: '',
    });

    expect(plan.artifacts).toEqual([]);
    expect(plan.manifest).toBeUndefined();
    expect(plan.diagnostics).toEqual([expect.objectContaining({ code: 'corpus-locale-required', severity: 'error' })]);
  });

  test('rejects an unresolved group when another origin supplies the second locale', async () => {
    const config = resolveConfig({ i18n: { indexes: 'auto' } });
    const plan = await planCorpusArtifacts({
      // This host contributes one unresolved group, so a host-local check sees a
      // single locale and permits the legacy root layout. Topology selection uses
      // the complete set, takes the locale-family path, and would publish /null/.
      pages: [page('/guide', undefined, null), page('/guide', 'en', 'en', 'https://other.test')],
      config,
      siteMeta,
      origin: 'https://example.test',
      base: '',
    });

    expect(plan.artifacts.map(({ pathname }) => pathname)).not.toContain('/null/llms.txt');
    expect(plan.artifacts).toEqual([]);
    expect(plan.diagnostics).toEqual([expect.objectContaining({ code: 'corpus-locale-required', severity: 'error' })]);
  });

  test('plans locale families, chunks, small corpora, and a host-local manifest', async () => {
    const config = resolveConfig({
      corpus: {
        small: { enabled: true, maxTokens: 1_000 },
        chunks: { enabled: true, maxTokensPerFile: 1_000 },
        manifest: { enabled: true },
      },
      i18n: { indexes: 'auto' },
    });
    const i18n = createLocaleSnapshot(
      {
        locales: ['en', { path: 'fr', codes: ['fr-FR', 'fr'] }],
        defaultLocale: 'en',
        routing: { prefixDefaultLocale: true },
      },
      'https://example.test',
    );
    const plan = await planCorpusArtifacts({
      pages: [page('/en/guide', 'en', 'en'), page('/fr/guide', 'fr-FR', 'fr')],
      config,
      siteMeta,
      origin: 'https://example.test',
      base: '/docs',
      i18n,
    });
    const paths = plan.artifacts.map(({ pathname }) => pathname);

    expect(paths).toContain('/llms.txt');
    expect(paths).toContain('/en/llms.txt');
    expect(paths).toContain('/fr/llms-full.txt');
    expect(paths).toContain('/en/llms-small.txt');
    expect(paths.some((pathname) => pathname.startsWith('/fr/llms/pages-'))).toBe(true);
    expect(plan.artifacts.find(({ pathname }) => pathname === '/llms.txt')?.contents).toContain('## Languages');
    expect(plan.manifest).toMatchObject({
      version: 1,
      origin: 'https://example.test',
      base: '/docs',
      tokenizer: { name: 'astro-aeo-approx', version: '1', approximate: true },
    });
    expect(plan.manifest.locales.map(({ locale }) => locale)).toEqual(['en', 'fr']);
    expect(plan.manifest.artifacts.every(({ encoding }) => encoding === 'identity')).toBe(true);
    expect(plan.manifestText.endsWith('\n')).toBe(true);
  });

  // src/content/page/build/collect.js only sets `origin` on a page when a catalog descriptor carries
  // one, so ordinary rendered pages have none. The chunk map keyed on the site origin and
  // the page records keyed on the page, so the two never met and every page advertised an
  // empty chunk list while chunk artifacts existed.
  test('links chunk artifacts to pages that carry no origin of their own', async () => {
    const config = resolveConfig({
      corpus: {
        chunks: { enabled: true, maxTokensPerFile: 1_000 },
        manifest: { enabled: true },
      },
    });
    const { origin: _origin, ...originless } = page('/guide', 'en');
    const plan = await planCorpusArtifacts({
      pages: [originless],
      config,
      siteMeta,
      origin: 'https://example.test',
      base: '',
    });

    expect(plan.artifacts.some(({ kind }) => kind === 'chunk')).toBe(true);
    expect(plan.manifest.pages).toHaveLength(1);
    expect(plan.manifest.pages[0].chunks.length).toBeGreaterThan(0);
  });

  test('records a page version in the manifest and leaves unversioned bytes untouched', async () => {
    const config = resolveConfig({ corpus: { manifest: { enabled: true } } });
    const plan = (/** @type {any[]} */ pages) => planCorpusArtifacts({ pages, config, siteMeta, origin: 'https://example.test', base: '' });

    const plain = await plan([page('/guide', 'en')]);
    expect(plain.manifestText).not.toContain('"version":"');
    expect(plain.manifest.pages[0]).not.toHaveProperty('version');

    const versioned = await plan([{ ...page('/guide', 'en'), version: 'v2' }]);
    expect(versioned.manifest.pages[0].version).toBe('v2');
    // A version is metadata: it changes no corpus artifact.
    expect(versioned.artifacts).toEqual(plain.artifacts);
  });

  // Chunks are planned per locale group, so the chunk map is scoped by locale as
  // well as origin. Two pages sharing a pathname across locales (domain-routed
  // i18n, or catalog pages while the site origin is empty) must each be credited
  // with only their own locale's chunk artifacts.
  test('keeps chunk links locale-scoped when two locales share a pathname', async () => {
    const config = resolveConfig({
      corpus: {
        chunks: { enabled: true, maxTokensPerFile: 1_000 },
        manifest: { enabled: true },
      },
    });
    const plan = await planCorpusArtifacts({
      pages: [page('/guide', 'en', 'en'), page('/guide', 'fr', 'fr')],
      config,
      siteMeta,
      origin: 'https://example.test',
      base: '',
    });

    const englishChunks = plan.artifacts.filter(({ kind, locale }) => kind === 'chunk' && locale === 'en').map(({ pathname }) => pathname);
    const frenchChunks = plan.artifacts.filter(({ kind, locale }) => kind === 'chunk' && locale === 'fr').map(({ pathname }) => pathname);
    const english = plan.manifest.pages.find((entry) => entry.locale === 'en');
    const french = plan.manifest.pages.find((entry) => entry.locale === 'fr');

    expect(englishChunks.length).toBeGreaterThan(0);
    expect(frenchChunks.length).toBeGreaterThan(0);
    expect(english.chunks).toEqual(englishChunks);
    expect(french.chunks).toEqual(frenchChunks);
    expect(english.chunks).not.toEqual(french.chunks);
  });

  test('reports a truncated small-corpus page as info and an omitted first block as a warning', async () => {
    const config = resolveConfig({ corpus: { small: { enabled: true, maxTokens: 300 } } });
    const sentence = 'One more detail about the product, in plain words.';
    const guide = page('/guide', 'en');
    guide.markdown = ['# Guide', ...Array.from({ length: 40 }, () => sentence)].join('\n\n');
    const huge = page('/huge', 'en');
    huge.markdown = 'word '.repeat(400).trim();
    const plan = await planCorpusArtifacts({
      pages: [guide, huge],
      config,
      siteMeta,
      origin: 'https://example.test',
      base: '',
      i18n: createLocaleSnapshot({ locales: ['en'], defaultLocale: 'en' }, 'https://example.test'),
    });

    // Cutting a page's later blocks is how a budgeted corpus works; losing its first block is not.
    expect(plan.diagnostics.map(({ code, severity, pathname }) => ({ code, severity, pathname }))).toEqual(
      expect.arrayContaining([
        { code: 'small-corpus-truncated', severity: 'info', pathname: '/guide' },
        { code: 'small-corpus-first-block-omitted', severity: 'warning', pathname: '/huge' },
      ]),
    );
  });

  test('emits byte-copy aliases only in both mode', async () => {
    const config = resolveConfig({
      corpus: { small: { enabled: true, maxTokens: 1_000 } },
      i18n: { indexes: 'both' },
    });
    const plan = await planCorpusArtifacts({
      pages: [page('/en/guide', 'en', 'en')],
      config,
      siteMeta,
      origin: 'https://example.test',
      base: '',
      i18n: createLocaleSnapshot({ locales: ['en'], defaultLocale: 'en' }, 'https://example.test'),
    });

    for (const [alias, source] of [
      ['/llms-en.txt', '/en/llms.txt'],
      ['/llms-full-en.txt', '/en/llms-full.txt'],
      ['/llms-small-en.txt', '/en/llms-small.txt'],
    ]) {
      const aliasArtifact = plan.artifacts.find(({ pathname }) => pathname === alias);
      const sourceArtifact = plan.artifacts.find(({ pathname }) => pathname === source);
      expect(aliasArtifact).toMatchObject({ kind: 'alias', sourcePathname: source });
      expect(aliasArtifact.contents).toBe(sourceArtifact.contents);
    }
  });

  test('carries the dev-preview note into every non-chunk artifact', async () => {
    const note = '<!-- dev preview -->';
    const config = resolveConfig({
      corpus: {
        small: { enabled: true, maxTokens: 1_000 },
        chunks: { enabled: true, maxTokensPerFile: 1_000 },
        manifest: { enabled: true },
      },
      i18n: { indexes: 'both' },
    });
    const plan = await planCorpusArtifacts({
      pages: [page('/en/guide', 'en', 'en'), page('/fr/guide', 'fr-FR', 'fr')],
      config,
      siteMeta,
      origin: 'https://example.test',
      base: '',
      note,
      i18n: createLocaleSnapshot(
        {
          locales: ['en', 'fr'],
          defaultLocale: 'en',
          routing: { prefixDefaultLocale: true },
        },
        'https://example.test',
      ),
    });

    expect(plan.artifacts.length).toBeGreaterThan(0);
    for (const artifact of plan.artifacts) {
      if (artifact.kind === 'chunk') {
        expect(artifact.contents).not.toContain(note);
      } else {
        expect(artifact.contents).toContain(note);
      }
      expect(artifact.contents.split('\n')[0].startsWith('# ')).toBe(true);
    }
    for (const alias of plan.artifacts.filter(({ kind }) => kind === 'alias')) {
      const source = plan.artifacts.find(({ pathname }) => pathname === alias.sourcePathname);
      expect(alias.contents).toBe(source.contents);
    }
  });

  test('keeps domain plans host-local while linking every active language', async () => {
    const config = resolveConfig({ corpus: { manifest: { enabled: true } } });
    const i18n = createLocaleSnapshot(
      {
        locales: ['en', 'fr'],
        defaultLocale: 'en',
        domains: { fr: 'https://fr.example.test' },
      },
      'https://example.test',
    );
    const english = page('/en/guide', 'en', 'en');
    const french = {
      ...page('/fr/guide', 'fr', 'fr'),
      origin: 'https://fr.example.test',
      url: 'https://fr.example.test/fr/guide/',
      canonicalUrl: 'https://fr.example.test/fr/guide/',
      markdownUrl: 'https://fr.example.test/fr/guide.md',
    };
    const plan = await planCorpusArtifacts({
      pages: [english, french],
      config,
      siteMeta,
      origin: 'https://fr.example.test',
      base: '',
      i18n,
    });

    expect(plan.artifacts.map(({ pathname }) => pathname)).toEqual(['/fr/llms.txt', '/fr/llms-full.txt', '/llms.txt']);
    expect(plan.artifacts.find(({ pathname }) => pathname === '/llms.txt')?.contents).toContain('https://example.test/en/llms.txt');
    expect(plan.manifest.pages).toHaveLength(1);
    expect(plan.manifest.pages[0].origin).toBe('https://fr.example.test');
  });

  test('selects the shared global artifact for a single-locale domain host', async () => {
    const config = resolveConfig({
      corpus: { manifest: { enabled: true } },
      i18n: { indexes: 'global' },
    });
    const i18n = createLocaleSnapshot(
      {
        locales: ['en', 'fr'],
        defaultLocale: 'en',
        domains: { fr: 'https://fr.example.test' },
      },
      'https://example.test',
    );
    const english = page('/en/guide', 'en', 'en');
    const french = {
      ...page('/fr/guide', 'fr', 'fr'),
      origin: 'https://fr.example.test',
      url: 'https://fr.example.test/fr/guide/',
      canonicalUrl: 'https://fr.example.test/fr/guide/',
      markdownUrl: 'https://fr.example.test/fr/guide.md',
    };
    const plan = await planCorpusArtifacts({
      pages: [english, french],
      config,
      siteMeta,
      origin: 'https://fr.example.test',
      base: '',
      i18n,
    });

    expect(plan.diagnostics).toEqual([]);
    expect(plan.manifest.locales).toEqual([expect.objectContaining({ locale: 'fr', canonicalArtifact: '/llms.txt' })]);
  });

  test('keeps per-locale token counts when two locales share a page id', async () => {
    const { renderMarkdownDocument } = await import('../markdown/markdown-doc.js');
    const { countApproximateTokens } = await import('./corpus-tokenizer.js');
    const config = resolveConfig({ corpus: { manifest: { enabled: true } } });
    const english = page('/guide', 'en', 'en');
    const french = {
      ...page('/guide', 'fr', 'fr'),
      markdown: `# fr\n\n${'Contenu français nettement plus long. '.repeat(12)}`,
    };
    const plan = await planCorpusArtifacts({
      pages: [english, french],
      config,
      siteMeta,
      origin: 'https://example.test',
      base: '',
    });

    const counts = Object.fromEntries(plan.manifest.pages.map((entry) => [entry.locale, entry.tokenCount]));
    expect(counts.en).toBe(countApproximateTokens(renderMarkdownDocument(english, config)));
    expect(counts.fr).toBe(countApproximateTokens(renderMarkdownDocument(french, config)));
    expect(counts.en).not.toBe(counts.fr);
  });

  test('hashes published companion Markdown and nulls companion-less pages', async () => {
    const { renderMarkdownDocument } = await import('../markdown/markdown-doc.js');
    const { sha256Digest } = await import('../../base/shared/hash.js');
    const { normalizePublishedText, countApproximateTokens } = await import('./corpus-tokenizer.js');
    const config = resolveConfig({
      corpus: { manifest: { enabled: true }, index: { includeHtmlOnly: true } },
      markdown: { includeLastModified: true },
    });
    const withCompanion = {
      ...page('/about', 'en', 'en'),
      lastModified: '2024-01-15T00:00:00.000Z',
    };
    const withoutCompanion = {
      ...page('/secret', 'en', 'en'),
      directives: {
        index: true,
        includeInLlms: true,
        includeInLlmsFull: true,
        generateMarkdown: false,
      },
    };
    const plan = await planCorpusArtifacts({
      pages: [withCompanion, withoutCompanion],
      config,
      siteMeta,
      origin: 'https://example.test',
      base: '',
    });
    const about = plan.manifest.pages.find((entry) => entry.id === '/about');
    const secret = plan.manifest.pages.find((entry) => entry.id === '/secret');
    const published = renderMarkdownDocument(withCompanion, config);
    expect(about.hash).toBe(await sha256Digest(normalizePublishedText(published)));
    expect(about.tokenCount).toBe(countApproximateTokens(published));
    expect(secret).toMatchObject({
      markdownUrl: null,
      tokenCount: null,
      hash: null,
    });
  });

  test('lists on-demand companions only in a request-time plan', async () => {
    const config = resolveConfig({ corpus: { manifest: { enabled: true } } });
    const live = { ...page('/live', 'en', 'en'), rendering: 'on-demand' };
    const plan = (requestTime) =>
      planCorpusArtifacts({
        pages: [live],
        config,
        siteMeta,
        origin: 'https://example.test',
        base: '',
        ...(requestTime ? { requestTime } : {}),
      });
    const record = async (requestTime) => (await plan(requestTime)).manifest.pages[0];

    // The build writes no `.md` for an on-demand page, so its manifest keeps null.
    expect(await record(false)).toMatchObject({ markdownUrl: null, tokenCount: null, hash: null });
    // The middleware serves that page's companion, so a request-time plan lists it.
    const served = await record(true);
    expect(served.markdownUrl).toBe('https://example.test/live.md');
    expect(served.tokenCount).toEqual(expect.any(Number));
    expect(served.hash).toMatch(/^sha256:/);
    expect((await plan(true)).artifacts).toEqual((await plan(false)).artifacts);
  });
});
