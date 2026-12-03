import { sha256Digest } from '../../shared/hash.js';
import { afterEach, test, expect, describe } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  absoluteUrl,
  collectPages,
  mdHrefFor,
  resolveHtmlPath,
  stripLeadingFrontmatter,
} from './collect.js';
import { resolveConfig } from '../../config/config.js';
import mdxRenderer from '../../mdx.js';
import { _clearGitCache } from './git-mtime.js';
import { openProcessingCache } from '../../cache/processing-cache.js';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('absoluteUrl', () => {
  test('applies base and trailing slash', () => {
    expect(absoluteUrl('https://x.com', '', '/about', 'always')).toBe('https://x.com/about/');
    expect(absoluteUrl('https://x.com', '', '/about', 'never')).toBe('https://x.com/about');
    expect(absoluteUrl('https://x.com', '/docs', '/about', 'always')).toBe(
      'https://x.com/docs/about/',
    );
    // a trailing slash on base is normalized away
    expect(absoluteUrl('https://x.com', '/docs/', '/about', 'ignore')).toBe(
      'https://x.com/docs/about/',
    );
  });

  test('root path keeps a single slash', () => {
    expect(absoluteUrl('https://x.com', '/docs', '/', 'always')).toBe('https://x.com/docs/');
    expect(absoluteUrl('https://x.com', '', '/', 'never')).toBe('https://x.com/');
  });
});

describe('mdHrefFor', () => {
  test('base-prefixed root-relative md href', () => {
    expect(mdHrefFor('/', '')).toBe('/index.md');
    expect(mdHrefFor('/about', '')).toBe('/about.md');
    expect(mdHrefFor('/about', '/docs')).toBe('/docs/about.md');
    expect(mdHrefFor('/blog/post', '/docs/')).toBe('/docs/blog/post.md');
  });
});

describe('leading-slash pathnames stay inside distRoot', () => {
  // Regression guard for two review claims that path.join(distRoot, "/x")
  // escapes distRoot on POSIX. It does not: only path.resolve resets on an
  // absolute segment; path.join collapses the leading "/" to a separator.
  const distRoot = join('/tmp', 'aeo-dist');

  test('resolveHtmlPath resolves under distRoot for both build formats', () => {
    expect(resolveHtmlPath(distRoot, '/', 'directory')).toBe(join(distRoot, 'index.html'));
    expect(resolveHtmlPath(distRoot, '/about', 'directory')).toBe(
      join(distRoot, 'about', 'index.html'),
    );
    expect(resolveHtmlPath(distRoot, '/about', 'file')).toBe(join(distRoot, 'about.html'));
    expect(resolveHtmlPath(distRoot, '/blog/post', 'directory')).toBe(
      join(distRoot, 'blog', 'post', 'index.html'),
    );
    expect(resolveHtmlPath(distRoot, '/about', 'directory').startsWith(distRoot)).toBe(true);
  });

  test('normalizes Astro page names and keeps status pages flat', () => {
    expect(resolveHtmlPath(distRoot, 'about/', 'file')).toBe(join(distRoot, 'about.html'));
    expect(resolveHtmlPath(distRoot, '/about/', 'directory')).toBe(
      join(distRoot, 'about', 'index.html'),
    );
    expect(resolveHtmlPath(distRoot, '404/', 'directory')).toBe(join(distRoot, '404.html'));
    expect(resolveHtmlPath(distRoot, '/500/', 'directory')).toBe(join(distRoot, '500.html'));
  });

  test('the .md companion join keeps the file under distRoot', () => {
    // Mirrors collect.js: join(distRoot, `${pathname}.md`) with pathname "/about".
    const mdPath = join(distRoot, '/about.md');
    expect(mdPath).toBe(join(distRoot, 'about.md'));
    expect(mdPath.startsWith(distRoot)).toBe(true);
    expect(isAbsolute(mdPath)).toBe(true);
  });
});

describe('collectPages serializable dates', () => {
  test('preserves catalog dates and serializes the git/filesystem fallback', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-collect-'));
    roots.push(root);
    const distRoot = join(root, 'dist');
    const sourceRoot = join(root, 'src');
    mkdirSync(join(distRoot, 'catalog'), { recursive: true });
    mkdirSync(join(distRoot, 'git'), { recursive: true });
    mkdirSync(sourceRoot, { recursive: true });
    const html =
      '<!doctype html><html><head><title>T</title></head><body><main>Body.</main></body></html>';
    writeFileSync(join(distRoot, 'catalog', 'index.html'), html);
    writeFileSync(join(distRoot, 'git', 'index.html'), html);
    const sourcePath = join(sourceRoot, 'git.astro');
    writeFileSync(sourcePath, '---\n---\n<p>Body.</p>\n');
    const fallbackDate = new Date('2026-01-02T03:04:05.000Z');
    utimesSync(sourcePath, fallbackDate, fallbackDate);

    const pages = await collectPages(
      [
        { pathname: '/catalog', lastModified: '2026-02-15T12:30:00Z' },
        { pathname: '/git', dates: { published: '2025-12-01T00:00:00Z' } },
      ],
      resolveConfig(),
      {
        distDir: pathToFileURL(`${distRoot}/`),
        siteUrl: 'https://x.com',
        base: '',
        trailingSlash: 'always',
        buildFormat: 'directory',
        projectRoot: root,
        routeEntrypoints: new Map([['/git', 'src/git.astro']]),
        logger: { warn() {} },
      },
    );

    expect(pages.find((page) => page.pathname === '/catalog')?.lastModified).toBe(
      '2026-02-15T12:30:00.000Z',
    );
    expect(pages.find((page) => page.pathname === '/git')?.lastModified).toBe(
      '2026-01-02T03:04:05.000Z',
    );
    expect(pages.find((page) => page.pathname === '/git')?.dates).toEqual({
      published: '2025-12-01T00:00:00.000Z',
      modified: '2026-01-02T03:04:05.000Z',
    });
    expect(() => JSON.stringify(pages)).not.toThrow();
  });
});

describe('collectPages processing cache', () => {
  /** A fake cache keyed by pathname only, so a hit does not depend on dates. */
  function fakeCache(initial = new Map()) {
    const store = initial;
    const puts = [];
    return {
      store,
      puts,
      key: (stage, inputs) => `${stage}:${/** @type {any} */ (inputs).pathname}`,
      get: (key) => store.get(key),
      put: (key, value) => {
        if (key.startsWith('normalization-v4:')) puts.push({ key, value });
        store.set(key, JSON.parse(JSON.stringify(value)));
      },
    };
  }

  function fixture() {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-collect-cache-'));
    roots.push(root);
    const distRoot = join(root, 'dist');
    mkdirSync(join(distRoot, 'git'), { recursive: true });
    mkdirSync(join(distRoot, 'catalog'), { recursive: true });
    mkdirSync(join(root, 'src'), { recursive: true });
    const html =
      '<!doctype html><html><head><title>T</title></head><body><main>Body.</main></body></html>';
    writeFileSync(join(distRoot, 'git', 'index.html'), html);
    writeFileSync(join(distRoot, 'catalog', 'index.html'), html);
    mkdirSync(join(distRoot, 'hidden'), { recursive: true });
    writeFileSync(
      join(distRoot, 'hidden', 'index.html'),
      '<!doctype html><html><head><title>H</title><meta name="robots" content="noindex"></head><body><main>Hidden.</main></body></html>',
    );
    const sourcePath = join(root, 'src', 'git.astro');
    writeFileSync(sourcePath, '---\n---\n<p>Body.</p>\n');
    /** @param {ReturnType<typeof fakeCache>} cache @param {string} catalogDate */
    const collect = (cache, catalogDate) =>
      collectPages(
        [
          { pathname: '/git' },
          { pathname: '/catalog', lastModified: catalogDate },
          { pathname: '/hidden' },
        ],
        resolveConfig(),
        {
          distDir: pathToFileURL(`${distRoot}/`),
          siteUrl: 'https://x.com',
          base: '',
          trailingSlash: 'always',
          buildFormat: 'directory',
          projectRoot: root,
          routeEntrypoints: new Map([['/git', 'src/git.astro']]),
          logger: { warn() {} },
          cache,
        },
      );
    /** @param {string} iso */
    const touch = (iso) => utimesSync(sourcePath, new Date(iso), new Date(iso));
    return { collect, touch };
  }

  test('re-derives the git lastModified on a cache hit', async () => {
    const { collect, touch } = fixture();
    const cache = fakeCache();
    touch('2026-01-02T03:04:05.000Z');
    const cold = await collect(cache, '2026-02-15T12:30:00Z');
    expect(cold.find((page) => page.pathname === '/git')?.lastModified).toBe(
      '2026-01-02T03:04:05.000Z',
    );
    expect(cache.puts).toHaveLength(3);
    // The payload holds only the extraction result, never the merged git date,
    // which is not a key input. (A descriptor date is authored source, so it
    // is a key input and may stay in the payload.)
    const payload = cache.store.get('normalization-v4:/git');
    expect(payload.page).not.toHaveProperty('lastModified');
    expect(payload.page.dates?.modified).toBeUndefined();
    expect(payload.page).not.toHaveProperty('htmlPath');
    expect(payload.page).not.toHaveProperty('mdPath');
    expect(payload.page.representations).not.toHaveProperty('html');

    // Each real build is a new process; clear the per-process date memo.
    _clearGitCache();
    touch('2026-03-04T05:06:07.000Z');
    const warm = await collect(cache, '2026-02-15T12:30:00Z');
    expect(cache.puts).toHaveLength(3);
    const git = warm.find((page) => page.pathname === '/git');
    expect(git?.lastModified).toBe('2026-03-04T05:06:07.000Z');
    expect(git?.dates?.modified).toBe('2026-03-04T05:06:07.000Z');
    expect(git?.representations.markdown).toBe(
      cold.find((page) => page.pathname === '/git')?.representations.markdown,
    );
    expect(git?.representations.html).toContain('Body.');
  });

  test('overwrites an invalid cached value instead of rebuilding it forever', async () => {
    const { collect, touch } = fixture();
    touch('2026-01-02T03:04:05.000Z');
    const cache = fakeCache(
      new Map([
        ['normalization-v4:/git', { page: { id: 42 } }],
        ['normalization-v4:/catalog', { skip: 'not-a-reason' }],
        ['normalization-v4:/hidden', { page: { id: '/hidden' } }],
      ]),
    );
    const pages = await collect(cache, '2026-02-15T12:30:00Z');
    expect(pages.map((page) => page.pathname)).toEqual(['/git', '/catalog']);
    expect(cache.puts.map((item) => item.key)).toEqual([
      'normalization-v4:/git',
      'normalization-v4:/catalog',
      'normalization-v4:/hidden',
    ]);
    expect(cache.store.get('normalization-v4:/git').page.id).toBe(pages[0].id);
    expect(cache.store.get('normalization-v4:/hidden')).toEqual({ skip: 'noindex' });

    await collect(cache, '2026-02-15T12:30:00Z');
    expect(cache.puts).toHaveLength(3);
  });

  test('extracts again when only a RegExp title suffix changes', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-collect-regexp-'));
    roots.push(root);
    const distRoot = join(root, 'dist');
    mkdirSync(join(distRoot, 'post'), { recursive: true });
    writeFileSync(
      join(distRoot, 'post', 'index.html'),
      '<!doctype html><html><head><title>Post | Acme - Docs</title></head><body><main>Body.</main></body></html>',
    );
    // The real key, over an in-memory store: a disabled cache never touches disk.
    const { key } = openProcessingCache(root, { enabled: false });
    const store = new Map();
    const cache = {
      key,
      get: (cacheKey) => store.get(cacheKey),
      put: (cacheKey, value) => store.set(cacheKey, JSON.parse(JSON.stringify(value))),
    };
    const collect = (stripTitleSuffix) =>
      collectPages([{ pathname: '/post' }], resolveConfig({ pages: { stripTitleSuffix } }), {
        distDir: pathToFileURL(`${distRoot}/`),
        siteUrl: 'https://x.com',
        base: '',
        trailingSlash: 'always',
        buildFormat: 'directory',
        projectRoot: root,
        routeEntrypoints: new Map(),
        logger: { warn() {} },
        cache,
      });

    expect((await collect(/\s*-\s*Docs$/))[0].title).toBe('Post | Acme');
    expect((await collect(/\s*\|\s*Acme - Docs$/))[0].title).toBe('Post');
    expect([...store.keys()].filter((key) => key.startsWith('normalization-v4:')).length).toBe(2);
  });
});

describe('authored source resolution', () => {
  test('an explicitly empty catalog source is preserved without built HTML', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-empty-catalog-source-'));
    roots.push(root);
    const distRoot = join(root, 'dist');
    const warnings = [];

    const pages = await collectPages(
      [{ pathname: '/empty', title: 'Empty', markdown: '' }],
      resolveConfig(),
      {
        distDir: pathToFileURL(`${distRoot}/`),
        siteUrl: 'https://x.com',
        base: '',
        trailingSlash: 'always',
        buildFormat: 'directory',
        projectRoot: root,
        routeEntrypoints: new Map(),
        logger: { warn: (message) => warnings.push(message) },
      },
    );

    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({
      pathname: '/empty',
      title: 'Empty',
      markdown: '',
      source: { strategy: 'catalog' },
    });
    expect(warnings).toEqual([]);
  });

  test('standalone Markdown is preserved and leading frontmatter is removed', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-markdown-source-'));
    roots.push(root);
    const distRoot = join(root, 'dist');
    mkdirSync(join(distRoot, 'guide'), { recursive: true });
    mkdirSync(join(root, 'src', 'pages'), { recursive: true });
    writeFileSync(
      join(distRoot, 'guide', 'index.html'),
      '<html><head><title>Guide</title></head><body><main><h1>Rendered approximation</h1></main></body></html>',
    );
    writeFileSync(
      join(root, 'src', 'pages', 'guide.md'),
      '---\ntitle: Guide\n---\n# Exact Guide\n\n- authored\n',
    );

    const pages = await collectPages([{ pathname: '/guide' }], resolveConfig(), {
      distDir: pathToFileURL(`${distRoot}/`),
      siteUrl: 'https://x.com',
      base: '',
      trailingSlash: 'always',
      buildFormat: 'directory',
      projectRoot: root,
      routeEntrypoints: new Map([['/guide', 'src/pages/guide.md']]),
      logger: { warn() {} },
    });

    expect(pages[0].markdown).toBe('# Exact Guide\n\n- authored\n');
    expect(pages[0].source).toMatchObject({
      kind: 'markdown',
      strategy: 'markdown-route',
      path: 'src/pages/guide.md',
    });
    expect(pages[0].extraction).toBeUndefined();
  });

  test('standalone MDX is transported as raw source for an explicitly registered renderer', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-mdx-source-'));
    roots.push(root);
    const distRoot = join(root, 'dist');
    mkdirSync(join(distRoot, 'guide'), { recursive: true });
    mkdirSync(join(root, 'src', 'pages'), { recursive: true });
    writeFileSync(
      join(distRoot, 'guide', 'index.html'),
      '<html><head><title>Guide</title></head><body><main><h1>Rendered approximation</h1></main></body></html>',
    );
    writeFileSync(
      join(root, 'src', 'pages', 'guide.mdx'),
      '---\ntitle: Guide\n---\nimport Callout from "../Callout.astro"\n\n# Exact MDX\n\n<Callout>**Mapped**</Callout>\n',
    );

    const pages = await collectPages([{ pathname: '/guide' }], resolveConfig(), {
      distDir: pathToFileURL(`${distRoot}/`),
      siteUrl: 'https://x.com',
      base: '',
      trailingSlash: 'always',
      buildFormat: 'directory',
      projectRoot: root,
      routeEntrypoints: new Map([['/guide', 'src/pages/guide.mdx']]),
      renderers: [
        {
          name: mdxRenderer.name,
          module: 'astro-aeo/mdx',
          options: { components: { Callout: { action: 'unwrap' } } },
          render: mdxRenderer.render,
        },
      ],
      logger: { warn() {} },
    });

    expect(pages[0].markdown).toBe('\n\n# Exact MDX\n\n**Mapped**\n');
    expect(pages[0].source).toMatchObject({
      kind: 'mdx',
      strategy: 'markdown-route',
      path: 'src/pages/guide.mdx',
    });
    expect(pages[0].extraction).toMatchObject({ strategy: 'renderer:astro-aeo/mdx' });
  });

  test('catalog metadata enriches a standalone route without replacing its source', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-catalog-markdown-route-'));
    roots.push(root);
    const distRoot = join(root, 'dist');
    mkdirSync(join(distRoot, 'guide'), { recursive: true });
    mkdirSync(join(root, 'src', 'pages'), { recursive: true });
    writeFileSync(
      join(distRoot, 'guide', 'index.html'),
      '<html><head><title>Rendered</title></head><body><main>Rendered approximation</main></body></html>',
    );
    writeFileSync(
      join(root, 'src', 'pages', 'guide.md'),
      '---\ntitle: Source title\n---\n# Exact source\n\nPreserved.\n',
    );

    const [page] = await collectPages(
      [
        {
          pathname: '/guide',
          title: 'Catalog title',
          source: { kind: 'cms', path: 'catalog:guide' },
        },
      ],
      resolveConfig(),
      {
        distDir: pathToFileURL(`${distRoot}/`),
        siteUrl: 'https://x.com',
        base: '',
        trailingSlash: 'always',
        buildFormat: 'directory',
        projectRoot: root,
        routeEntrypoints: new Map([['/guide', 'src/pages/guide.md']]),
        logger: { warn() {} },
      },
    );

    expect(page.title).toBe('Catalog title');
    expect(page.markdown).toBe('# Exact source\n\nPreserved.\n');
    expect(page.source).toMatchObject({
      kind: 'markdown',
      strategy: 'markdown-route',
      path: 'catalog:guide',
    });
    expect(page.extraction).toBeUndefined();
  });

  test('computes held source hashes instead of trusting catalog claims', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-source-hash-'));
    roots.push(root);
    const distRoot = join(root, 'dist');
    let rendererSource;

    const [page] = await collectPages(
      [
        {
          pathname: '/hashed',
          title: 'Hashed source',
          source: {
            kind: 'custom',
            path: 'cms:hashed',
            body: 'source body',
            hash: 'sha256:untrusted',
          },
        },
      ],
      resolveConfig(),
      {
        distDir: pathToFileURL(`${distRoot}/`),
        siteUrl: 'https://x.com',
        base: '',
        trailingSlash: 'always',
        buildFormat: 'directory',
        projectRoot: root,
        routeEntrypoints: new Map(),
        renderers: [
          {
            name: 'capture-source',
            render(input) {
              rendererSource = input.source;
              return { status: 'rendered', markdown: '# Hashed output' };
            },
          },
        ],
        logger: { warn() {} },
      },
    );

    expect(rendererSource).toEqual({
      kind: 'custom',
      path: 'cms:hashed',
      body: 'source body',
      hash: await sha256Digest('source body'),
    });
    expect(Object.isFrozen(rendererSource)).toBe(true);
    expect(page.source).toMatchObject({
      kind: 'custom',
      strategy: 'catalog',
      path: 'cms:hashed',
      hash: await sha256Digest('source body'),
    });
  });

  test('catalog source and metadata enrich a rendered route', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-catalog-source-'));
    roots.push(root);
    const distRoot = join(root, 'dist');
    mkdirSync(join(distRoot, 'dynamic'), { recursive: true });
    writeFileSync(
      join(distRoot, 'dynamic', 'index.html'),
      '<html><head><title>Rendered</title></head><body><main>Approximation</main></body></html>',
    );
    const [page] = await collectPages(
      [
        {
          pathname: '/dynamic',
          title: 'Catalog title',
          markdown: '# Catalog source',
          sourcePath: 'cms:42',
          lastModified: '2026-08-05',
        },
      ],
      resolveConfig(),
      {
        distDir: pathToFileURL(`${distRoot}/`),
        siteUrl: 'https://x.com',
        base: '',
        trailingSlash: 'always',
        buildFormat: 'directory',
        projectRoot: root,
        routeEntrypoints: new Map(),
        logger: { warn() {} },
      },
    );
    expect(page).toMatchObject({
      title: 'Catalog title',
      markdown: '# Catalog source',
      lastModified: '2026-08-05T00:00:00.000Z',
      source: { strategy: 'catalog', path: 'cms:42' },
    });
  });

  test('frontmatter stripping does not remove an ordinary horizontal rule', () => {
    expect(stripLeadingFrontmatter('---\nnot frontmatter without a close')).toBe(
      '---\nnot frontmatter without a close',
    );
  });
});

describe('catalog origin passthrough', () => {
  test('carries a descriptor origin onto the collected page', async () => {
    const root = mkdtempSync(join(tmpdir(), 'astro-aeo-origin-'));
    roots.push(root);
    const distRoot = join(root, 'dist');
    mkdirSync(join(distRoot, 'fr', 'guide'), { recursive: true });
    mkdirSync(join(distRoot, 'guide'), { recursive: true });
    const html =
      '<!doctype html><html><head><title>T</title></head><body><main>Body.</main></body></html>';
    writeFileSync(join(distRoot, 'fr', 'guide', 'index.html'), html);
    writeFileSync(join(distRoot, 'guide', 'index.html'), html);

    const pages = await collectPages(
      [{ pathname: '/fr/guide', origin: 'https://fr.example.test' }, { pathname: '/guide' }],
      resolveConfig(),
      {
        distDir: pathToFileURL(`${distRoot}/`),
        siteUrl: 'https://example.test',
        base: '',
        trailingSlash: 'always',
        buildFormat: 'directory',
        projectRoot: root,
        routeEntrypoints: new Map(),
        logger: { warn() {} },
      },
    );

    expect(pages.find((page) => page.pathname === '/fr/guide')?.origin).toBe(
      'https://fr.example.test',
    );
    // A page without a declared origin stays untouched, so resolvePageLocale
    // still applies the locale or site origin later.
    expect(pages.find((page) => page.pathname === '/guide')).not.toHaveProperty('origin');
  });
});

describe('unreadable built HTML', () => {
  // The page is still live, so its absence from this build is not a deletion. Without a
  // structured diagnostic the skip is invisible to the diagnostics manifest and to the
  // IndexNow inventory check, which is how it produced false removals.
  test('warns and diagnoses instead of vanishing silently', async () => {
    const root = mkdtempSync(join(tmpdir(), 'aeo-unreadable-'));
    roots.push(root);
    const distRoot = join(root, 'dist');
    mkdirSync(join(distRoot, 'present'), { recursive: true });
    writeFileSync(
      join(distRoot, 'present', 'index.html'),
      '<!doctype html><html><head><title>T</title></head><body><main>Body.</main></body></html>',
    );

    const warnings = [];
    /** @type {any[]} */
    const diagnostics = [];
    const pages = await collectPages(
      [{ pathname: '/present' }, { pathname: '/missing' }],
      resolveConfig(),
      {
        distDir: pathToFileURL(`${distRoot}/`),
        siteUrl: 'https://x.com',
        base: '',
        trailingSlash: 'never',
        buildFormat: 'directory',
        projectRoot: root,
        routeEntrypoints: new Map(),
        logger: { warn: (message) => warnings.push(message) },
        diagnostics,
      },
    );

    expect(pages.map((page) => page.pathname)).toEqual(['/present']);
    expect(warnings.some((message) => message.includes('could not read built HTML'))).toBe(true);
    expect(diagnostics).toEqual([
      {
        version: 1,
        code: 'page-html-unreadable',
        severity: 'warning',
        message: 'The built HTML for /missing could not be read, so the page was skipped.',
        pathname: '/missing',
      },
    ]);
  });
});
