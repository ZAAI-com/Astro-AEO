import { describe, expect, test, vi } from 'vitest';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadCatalogPages, mergeCatalogPages, preloadCatalogModules, resolveCatalogSpecifier } from './catalogs.js';

describe('catalog module preflight', () => {
  test('keeps successful modules and reports import failures once', async () => {
    const warnings = [];
    const diagnostics = [];
    const load = vi.fn(async (specifier) => {
      if (specifier.endsWith('/broken.js')) throw new SyntaxError('SECRET Unexpected token');
      return { default: { listPages: () => [] } };
    });

    const modules = await preloadCatalogModules([{ module: './healthy.js' }, { module: './broken.js' }], '/project', { warn: (message) => warnings.push(message) }, diagnostics, load);

    expect(modules).toEqual([
      expect.objectContaining({
        module: './healthy.js',
        specifier: 'file:///project/healthy.js',
      }),
    ]);
    expect(load).toHaveBeenCalledTimes(2);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('./broken.js');
    expect(warnings[0]).not.toContain('SECRET');
    expect(JSON.stringify(diagnostics)).not.toContain('SECRET');
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: 'catalog-load-failed',
        severity: 'warning',
        sourcePath: './broken.js',
      }),
    ]);
  });

  test('keeps each catalog revalidate window for the runtime loaders', async () => {
    const modules = await preloadCatalogModules([{ module: './cms.js', revalidate: 10 }, { module: './fixed.js' }], '/project', { warn: () => {} }, [], async () => ({ default: { listPages: () => [] } }));
    expect(modules.map(({ module, revalidate }) => ({ module, revalidate }))).toEqual([
      { module: './cms.js', revalidate: 10 },
      { module: './fixed.js', revalidate: undefined },
    ]);
    expect(modules[1]).not.toHaveProperty('revalidate');
  });

  test.each(['.ts', '.tsx', '.mts', '.cts', '.jsx', '.astro'])('skips a project-local %s catalog before native import', async (extension) => {
    const warnings = [];
    const diagnostics = [];
    const load = vi.fn();

    const modules = await preloadCatalogModules([{ module: `./catalog${extension}` }], '/project', { warn: (message) => warnings.push(message) }, diagnostics, load);

    expect(modules).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    expect(warnings).toEqual([expect.stringContaining('must be compiled to .js, .mjs, or .cjs')]);
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: 'catalog-unsupported-module-format',
        severity: 'warning',
        sourcePath: `./catalog${extension}`,
      }),
    ]);
  });

  test('trims a padded local module before loading it', async () => {
    const diagnostics = [];
    const load = vi.fn(async () => ({ default: { listPages: () => [] } }));

    const modules = await preloadCatalogModules([{ module: '  ./catalog.js  ' }], '/project', { warn() {} }, diagnostics, load);

    expect(load).toHaveBeenCalledWith('file:///project/catalog.js');
    expect(modules).toEqual([expect.objectContaining({ module: '  ./catalog.js  ', specifier: 'file:///project/catalog.js' })]);
    expect(diagnostics).toEqual([]);
  });

  test('classifies a padded local TypeScript module by its extension', async () => {
    const diagnostics = [];
    const load = vi.fn();

    const modules = await preloadCatalogModules([{ module: '  ./x.ts  ' }], '/project', { warn() {} }, diagnostics, load);

    expect(modules).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    expect(diagnostics).toEqual([expect.objectContaining({ code: 'catalog-unsupported-module-format', sourcePath: '  ./x.ts  ' })]);
  });

  // File URLs that no local path stands for (a host with a space, an encoded slash, a remote host
  // on POSIX) take the extension from the URL text itself, trimmed like every other module.
  test.each(['  file://exa mple/catalog.ts  ', '  file:///project/a%2Fcatalog.ts  ', '  file://server/share/catalog.ts  '])('classifies the padded file URL %j by its extension', async (module) => {
    const warnings = [];
    const diagnostics = [];
    const load = vi.fn();

    const modules = await preloadCatalogModules([{ module }], '/project', { warn: (message) => warnings.push(message) }, diagnostics, load);

    expect(modules).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    expect(warnings).toEqual([expect.stringContaining('uses .ts, but')]);
    expect(diagnostics).toEqual([expect.objectContaining({ code: 'catalog-unsupported-module-format', sourcePath: module })]);
  });

  test('lets Node resolve a bare package subpath regardless of its spelling', async () => {
    const load = vi.fn(async () => ({ default: { listPages: () => [] } }));

    const modules = await preloadCatalogModules([{ module: '@example/catalog.ts' }], '/project', { warn() {} }, [], load);

    expect(modules).toHaveLength(1);
    expect(load).toHaveBeenCalledWith('@example/catalog.ts');
  });

  test('classifies absolute filesystem paths as local modules', async () => {
    const absolute = resolve('/project', 'catalog.ts');
    const load = vi.fn();
    const diagnostics = [];
    const modules = await preloadCatalogModules([{ module: absolute }], '/unused', { warn() {} }, diagnostics, load);

    expect(resolveCatalogSpecifier(absolute, '/unused')).toBe(pathToFileURL(absolute).href);
    expect(modules).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    expect(diagnostics).toEqual([expect.objectContaining({ code: 'catalog-unsupported-module-format' })]);
  });

  test.each(['file:///project/catalog%2Ets', 'FILE:///project/catalog.ts'])('decodes and case-normalizes the local URL %s before classifying it', async (module) => {
    const load = vi.fn();
    const diagnostics = [];
    const modules = await preloadCatalogModules([{ module }], '/unused', { warn() {} }, diagnostics, load);

    expect(modules).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: 'catalog-unsupported-module-format',
        sourcePath: module,
      }),
    ]);
  });

  test.each(['./catalog.ts?raw', './catalog.ts#source'])('rejects a project-local TypeScript catalog with a URL suffix: %s', async (module) => {
    const load = vi.fn();
    const diagnostics = [];
    const modules = await preloadCatalogModules([{ module }], '/project', { warn() {} }, diagnostics, load);

    expect(modules).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: 'catalog-unsupported-module-format',
        sourcePath: module,
      }),
    ]);
    expect(resolveCatalogSpecifier(module, '/project')).toBe(`file:///project/catalog.ts${module.slice('./catalog.ts'.length)}`);
  });
});

describe('catalog pathname validation', () => {
  test('rejects traversal before a descriptor reaches the build collector', async () => {
    const warnings = [];
    const diagnostics = [];
    const listPages = vi.fn(() => [
      { pathname: '/safe', markdown: '# Safe' },
      { pathname: '/../outside', markdown: '# Secret' },
      { pathname: '/%252e%252e/outside', markdown: '# Secret' },
      { pathname: '/safe\\..\\outside', markdown: '# Secret' },
    ]);
    const { pages, inventoryComplete } = await loadCatalogPages(
      [{ module: './catalog.js' }],
      async () => ({ default: { listPages } }),
      { warn: (message) => warnings.push(message) },
      {
        command: 'build',
        siteUrl: 'https://example.test',
        base: '',
        trailingSlash: 'ignore',
      },
      diagnostics,
    );

    expect(pages).toEqual([{ pathname: '/safe', markdown: '# Safe' }]);
    expect(warnings).toHaveLength(3);
    expect(diagnostics).toHaveLength(3);
    expect(diagnostics.every((finding) => finding.code === 'catalog-invalid-pathname')).toBe(true);
    // A dropped page is still live on the site, so IndexNow must not read its absence
    // from this build as a removal.
    expect(inventoryComplete).toBe(false);
  });

  test('reports incomplete inventory when a catalog page carries an invalid origin', async () => {
    const diagnostics = [];
    const listPages = vi.fn(() => [
      { pathname: '/safe', markdown: '# Safe' },
      { pathname: '/moved', origin: 'example.test', markdown: '# Moved' },
    ]);
    const { pages, inventoryComplete } = await loadCatalogPages([{ module: './catalog.js' }], async () => ({ default: { listPages } }), { warn() {} }, { command: 'build', siteUrl: 'https://example.test', base: '', trailingSlash: 'ignore' }, diagnostics);

    expect(pages).toEqual([{ pathname: '/safe', markdown: '# Safe' }]);
    expect(diagnostics.map(({ code }) => code)).toEqual(['catalog-invalid-origin']);
    expect(inventoryComplete).toBe(false);
  });

  test('keeps inventory complete when every catalog page is accepted', async () => {
    const diagnostics = [];
    const listPages = vi.fn(() => [{ pathname: '/safe', markdown: '# Safe' }]);
    const { inventoryComplete } = await loadCatalogPages([{ module: './catalog.js' }], async () => ({ default: { listPages } }), { warn() {} }, { command: 'build', siteUrl: 'https://example.test', base: '', trailingSlash: 'ignore' }, diagnostics);

    expect(diagnostics).toEqual([]);
    expect(inventoryComplete).toBe(true);
  });

  test('preserves the complete serializable page descriptor shape', async () => {
    const descriptor = {
      pathname: '/rich',
      origin: 'https://fr.example.test',
      locale: 'fr',
      alternates: [{ language: 'en', url: 'https://example.test/rich/' }],
      routePattern: '/rich/[slug]',
      rendering: 'on-demand',
      title: 'Rich page',
      description: 'Complete catalog metadata.',
      image: '/images/rich.png',
      language: 'de',
      markdown: '# Rich',
      dates: { published: '2026-01-02', modified: '2026-02-03T04:05:06Z' },
      authors: [{ name: 'Ada' }],
      entities: [{ '@type': 'Thing', name: 'Catalog entity' }],
      directives: {
        index: false,
        includeInLlms: true,
        includeInLlmsFull: false,
        generateMarkdown: true,
        ignored: 'not-a-directive',
      },
      lastModified: '2026-03-04',
      sourcePath: 'cms:rich',
      source: { kind: 'cms', path: 'cms:rich', body: '# Rich', hash: 'sha256:rich' },
      extraction: {
        strategy: 'catalog',
        selectedNodes: 0,
        removedNodes: 0,
        inputCharacters: 6,
        outputCharacters: 6,
      },
    };

    const { pages } = await loadCatalogPages(
      [{ module: './catalog.js' }],
      async () => ({ default: { listPages: () => [descriptor] } }),
      { warn() {} },
      {
        command: 'build',
        siteUrl: 'https://example.test',
        base: '',
        trailingSlash: 'ignore',
      },
    );

    expect(pages).toEqual([
      {
        ...descriptor,
        dates: {
          published: '2026-01-02T00:00:00.000Z',
          modified: '2026-02-03T04:05:06.000Z',
        },
        directives: {
          index: false,
          includeInLlms: true,
          includeInLlmsFull: false,
          generateMarkdown: true,
        },
        lastModified: '2026-03-04T00:00:00.000Z',
      },
    ]);
  });

  test('dedupes cross-origin catalog pages by origin and pathname', async () => {
    const { pages } = await loadCatalogPages(
      [{ module: './catalog.js' }],
      async () => ({
        default: {
          listPages: () => [
            { pathname: '/shared', origin: 'https://a.example', markdown: '# A' },
            { pathname: '/shared', origin: 'https://b.example', markdown: '# B' },
            { pathname: '/shared', origin: 'https://a.example', markdown: '# Duplicate A' },
          ],
        },
      }),
      { warn() {} },
      {
        command: 'build',
        siteUrl: 'https://example.test',
        base: '',
        trailingSlash: 'ignore',
      },
    );

    expect(pages).toEqual([
      { pathname: '/shared', origin: 'https://a.example', markdown: '# A' },
      { pathname: '/shared', origin: 'https://b.example', markdown: '# B' },
    ]);
  });

  test('diagnoses and removes invalid nested catalog dates', async () => {
    const diagnostics = [];
    const { pages } = await loadCatalogPages(
      [{ module: './catalog.js' }],
      async () => ({
        default: {
          listPages: () => [
            {
              pathname: '/dated',
              dates: { published: 'not-a-date', modified: 'also-invalid' },
            },
          ],
        },
      }),
      { warn() {} },
      {
        command: 'build',
        siteUrl: 'https://example.test',
        base: '',
        trailingSlash: 'ignore',
      },
      diagnostics,
    );

    expect(pages).toEqual([{ pathname: '/dated', dates: {} }]);
    expect(diagnostics).toEqual([expect.objectContaining({ code: 'catalog-invalid-date', pathname: '/dated' }), expect.objectContaining({ code: 'catalog-invalid-date', pathname: '/dated' })]);
  });
});

describe('catalog overlay merging', () => {
  test('overlays an encoded catalog spelling onto its decoded concrete route', () => {
    const merged = mergeCatalogPages([{ pathname: '/café' }], [{ pathname: '/caf%C3%A9', title: 'Authored title', markdown: '# Authored' }]);

    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ title: 'Authored title', markdown: '# Authored' });
  });
});

// Pins how a catalog module becomes an importable specifier, so sharing the specifier
// kernel with the other build resolvers stays neutral. POSIX paths, like the tests above.
// Catalogs trim like the other resolvers, but neither convert Windows paths nor reject remote schemes.
describe('catalog specifier resolution', () => {
  test.each([
    ['./catalog.js?x=1#h', 'file:///project/catalog.js?x=1#h'],
    ['/abs/catalog.js#h', 'file:///abs/catalog.js#h'],
    ['C:\\p q\\catalog.js?raw', 'C:\\p q\\catalog.js?raw'],
    ['\\\\server\\share\\catalog.js', '\\\\server\\share\\catalog.js'],
    ['file:///p/catalog.js?q', 'file:///p/catalog.js?q'],
    ['FILE:///p/catalog.js', 'file:///p/catalog.js'],
    ['file://exa mple/', 'file://exa mple/'],
    ['file:', 'file:///'],
    ['pkg/catalog', 'pkg/catalog'],
    ['https://example.test/catalog.js', 'https://example.test/catalog.js'],
    ['data:text/javascript,1', 'data:text/javascript,1'],
    ['  ./catalog.js  ', 'file:///project/catalog.js'],
    ['', ''],
  ])('resolves %j to %j', (module, expected) => {
    expect(resolveCatalogSpecifier(module, '/project')).toBe(expected);
  });
});
