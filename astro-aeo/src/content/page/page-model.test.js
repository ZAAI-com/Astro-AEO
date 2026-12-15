import { test, expect, describe, vi } from 'vitest';
import { absoluteUrl, basePrefix, buildPage, mdHrefFor, mdPathnameFor, pagePathForMdPath, urlPath } from './page-model.js';
import { resolveConfig } from '../../engine/config/config.js';
import { defineAeoPage } from '../../entries/page.js';
import { serializeJsonLd } from '../../graph/schema/serialize-jsonld.js';
import mdxRenderer from '../../entries/mdx.js';
import { sha256Digest } from '../../base/shared/hash.js';

const site = { siteUrl: 'https://x.com', base: '', trailingSlash: 'always' };
const page = (body, head = '') => `<!doctype html><html><head><title>T</title>${head}</head><body><main>${body}</main></body></html>`;

test('an inferred converted source keeps its original body hash without publishing raw MDX', async () => {
  const body = 'import Private from "private";\n<Private />';
  const marker = { markdown: '# Converted\n', sourceBody: body, sourceKind: 'mdx' };
  const html = page(`<script type="application/vnd.astro-aeo+json" data-astro-aeo-marker="inferred">${serializeJsonLd(marker)}</script>`);
  const result = await buildPage({ pathname: '/source', html, config: resolveConfig({}), site });
  expect(result.page.source).toMatchObject({ body, hash: await sha256Digest(body) });
  expect(result.page.markdown).toBe('# Converted\n');
  expect(result.page.representations.html).not.toContain('Private');
});

test('held source bodies have content-derived hashes, not catalog claims', async () => {
  const body = '# Exact source';
  const result = await buildPage({ pathname: '/source', html: page('<p>Rendered</p>'), config: resolveConfig({}), site, authored: { markdown: body, kind: 'markdown', hash: 'untrusted' } });
  expect(result.page.source).toMatchObject({ body, hash: await sha256Digest(body) });
});

test('MDX source is retained privately and hashed without publishing it', async () => {
  const body = 'import Secret from "private";\n<Secret />';
  const renderer = {
    name: 'probe',
    module: './probe.js',
    inline: false,
    render: async (input) => {
      expect(input.source.hash).toBe(await sha256Digest(body));
      return { status: 'decline' };
    },
  };
  const result = await buildPage({ pathname: '/source', html: page('<p>Rendered</p>'), config: resolveConfig({}), site, authored: { body, kind: 'mdx', hash: 'untrusted' }, renderers: [renderer] });
  expect(result.page.source).toMatchObject({ body, hash: await sha256Digest(body) });
  expect(result.page.markdown).toBe('Rendered');
});

describe('URL helpers', () => {
  test('urlPath honours trailingSlash, and root is always "/"', () => {
    expect(urlPath('/', 'always')).toBe('/');
    expect(urlPath('/', 'never')).toBe('/');
    expect(urlPath('/a', 'always')).toBe('/a/');
    expect(urlPath('/a', 'ignore')).toBe('/a/');
    expect(urlPath('/a', 'never')).toBe('/a');
  });

  test('basePrefix treats "" and "/" alike and trims a trailing slash', () => {
    expect(basePrefix('')).toBe('');
    expect(basePrefix('/')).toBe('');
    expect(basePrefix('/docs')).toBe('/docs');
    expect(basePrefix('/docs/')).toBe('/docs');
  });

  test('absoluteUrl composes origin, base and path', () => {
    expect(absoluteUrl('https://x.com', '/docs', '/a', 'always')).toBe('https://x.com/docs/a/');
    expect(absoluteUrl('https://x.com', '', '/', 'never')).toBe('https://x.com/');
  });

  test('mdPathnameFor and pagePathForMdPath are inverses', () => {
    for (const pathname of ['/', '/a', '/blog/post']) {
      expect(pagePathForMdPath(mdPathnameFor(pathname))).toBe(pathname);
    }
  });

  test('pagePathForMdPath rejects anything that is not a companion', () => {
    expect(pagePathForMdPath('/about')).toBeNull();
    expect(pagePathForMdPath('/about.html')).toBeNull();
    expect(pagePathForMdPath('/readme.markdown')).toBeNull();
  });

  test('mdHrefFor is base-prefixed', () => {
    expect(mdHrefFor('/a', '/docs')).toBe('/docs/a.md');
    expect(mdHrefFor('/', '')).toBe('/index.md');
  });
});

describe('buildPage', () => {
  const config = resolveConfig();

  test('retained inactive panels do not expose collection markers', async () => {
    const marker = '<script type="application/vnd.astro-aeo+json" data-astro-aeo-marker>' + '{"sourcePath":"private-panel-source.md","title":"Panel title"}</script>';
    const result = await buildPage({
      pathname: '/tabs/',
      html: page('<section role="tabpanel" hidden><h1>Inactive panel</h1>' + marker + '<p>Panel instructions.</p></section>'),
      config,
      site,
    });
    expect(result.page.markdown).toBe('# Inactive panel\n\nPanel instructions.');
    expect(result.page.representations.html).toContain('Panel instructions.');
    expect(result.page.representations.html).not.toMatch(/astro-aeo-marker|private-panel-source/);
    expect(result.page.markdown).not.toMatch(/astro-aeo-marker|private-panel-source/);
  });

  test('carries a valid version from the authored input and omits the field otherwise', async () => {
    const build = (/** @type {any} */ authored) => buildPage({ pathname: '/docs/', html: page('<h1>Docs</h1><p>Body.</p>'), config, site, authored });
    const versioned = await build({ version: 'v2' });
    expect('page' in versioned && versioned.page.version).toBe('v2');
    const grouped = await build({ versionGroup: 'logical-doc', alternates: [{ kind: 'version', version: 'v1', url: 'https://example.com/v1/doc/' }] });
    expect(grouped.page.versionGroup).toBe('logical-doc');
    expect(grouped.page.alternates[0].kind).toBe('version');
    expect((await build({ versionGroup: '\u0000invalid' })).page.versionGroup).toBeUndefined();
    for (const authored of [undefined, {}, { version: '../v2' }, { version: 2 }]) {
      const result = await build(authored);
      expect('page' in result && 'version' in result.page).toBe(false);
    }
  });

  test('produces a normalized record from rendered HTML', async () => {
    const result = await buildPage({
      pathname: '/about/',
      html: page('<h1>About</h1><p>Body.</p>', '<meta name="description" content="Desc."><meta name="aeo" content="no-dotmd, no-llms">'),
      config,
      site,
    });
    expect('page' in result).toBe(true);
    const { page: p } = result;
    expect(p.pathname).toBe('/about');
    expect(p.url).toBe('https://x.com/about/');
    expect(p.mdHref).toBe('/about.md');
    expect(p.title).toBe('T');
    expect(p.description).toBe('Desc.');
    expect(p.markdown).toBe('# About\n\nBody.');
    expect(p.rendering).toBe('on-demand');
    expect(p.aeoTokens).toEqual(['no-dotmd', 'no-llms']);
    expect(p).toMatchObject({
      id: '/about',
      canonicalUrl: 'https://x.com/about/',
      markdownUrl: 'https://x.com/about.md',
      metadata: { title: 'T', description: 'Desc.', canonicalSource: 'inferred' },
      representations: { markdown: '# About\n\nBody.', plainText: 'About Body.' },
      authors: [],
      entities: [],
      directives: {
        index: true,
        includeInLlms: false,
        includeInLlmsFull: true,
        generateMarkdown: false,
      },
    });
    expect(p.source).toMatchObject({ kind: 'rendered', strategy: 'rendered' });
    expect(p.diagnostics).toEqual([]);
    expect(p.extraction?.strategy).toBe('main');
    expect(() => JSON.stringify(p)).not.toThrow();
  });

  test('omits non-content element text from the plain-text representation', async () => {
    const result = await buildPage({
      pathname: '/plain-text',
      html: page('<h1>Visible</h1>' + '<script>SECRET_SCRIPT</script>' + '<style>SECRET_STYLE</style>' + '<noscript>SECRET_NOSCRIPT</noscript>' + '<template>SECRET_TEMPLATE</template>' + '<iframe>SECRET_FRAME</iframe>' + '<p>Body.</p>'),
      config,
      site,
    });

    expect(result.page.representations.plainText).toBe('Visible Body.');
  });

  test('every skip is reported with a reason rather than silently dropped', async () => {
    const excluded = await buildPage({
      pathname: '/private/x',
      html: page('<p>x</p>'),
      config: resolveConfig({ pages: { exclude: ['/private/**'] } }),
      site,
    });
    expect(excluded).toEqual({ skip: 'excluded' });

    const redirect = await buildPage({
      pathname: '/old',
      html: page('<p>x</p>', '<meta http-equiv="refresh" content="0;url=/new/">'),
      config,
      site,
    });
    expect(redirect).toEqual({ skip: 'redirect' });

    const noindex = await buildPage({
      pathname: '/x',
      html: page('<p>x</p>', '<meta name="robots" content="noindex">'),
      config,
      site,
    });
    expect(noindex).toEqual({ skip: 'noindex' });

    const token = await buildPage({
      pathname: '/x',
      html: page('<p>x</p>', '<meta name="aeo" content="skip">'),
      config,
      site,
    });
    expect(token).toEqual({ skip: 'skip-token' });
  });

  test('respectNoindex: false keeps a noindex page', async () => {
    const result = await buildPage({
      pathname: '/x',
      html: page('<p>x</p>', '<meta name="robots" content="noindex">'),
      config: resolveConfig({ pages: { respectNoindex: false } }),
      site,
    });
    expect('page' in result).toBe(true);
  });

  test('relative links resolve against the page URL the record itself carries', async () => {
    const result = await buildPage({
      pathname: '/blog/post',
      html: page('<a href="../other/">Other</a>'),
      config,
      site,
    });
    expect(result.page.markdown).toContain('(https://x.com/blog/other/)');
  });

  test('article:modified_time becomes lastModified, and is otherwise undefined', async () => {
    const dated = await buildPage({
      pathname: '/x',
      html: page('<p>x</p>', '<meta property="article:modified_time" content="2026-02-15">'),
      config,
      site,
    });
    expect(dated.page.lastModified).toBe('2026-02-15T00:00:00.000Z');

    const undated = await buildPage({ pathname: '/x', html: page('<p>x</p>'), config, site });
    expect(undated.page.lastModified).toBeUndefined();
  });

  test('uses authored Markdown without initializing Turndown', async () => {
    let loads = 0;
    const marker = '<script type="application/vnd.astro-aeo+json" data-astro-aeo-marker>' + '{"markdown":"# Authored\\n\\nExact source.","sourcePath":"src/content/authored.md"}' + '</script>';
    const result = await buildPage({
      pathname: '/authored',
      html: page(`${marker}<h1>Rendered</h1>`),
      config,
      site,
      getTurndown: async () => {
        loads++;
        throw new Error('Turndown must not load');
      },
    });

    expect(result.page.markdown).toBe('# Authored\n\nExact source.');
    expect(result.page.source).toMatchObject({
      kind: 'markdown',
      strategy: 'marker',
      path: 'src/content/authored.md',
    });
    expect(result.page.extraction).toBeUndefined();
    expect(loads).toBe(0);
  });

  test('never publishes the raw body of an MDX entry passed to defineAeoPage', async () => {
    const entry = {
      id: 'guide',
      filePath: 'src/content/docs/guide.mdx',
      body: "import Callout from '../../components/Callout.astro';\n\n# Guide\n\n<Callout>Read this first.</Callout>\n",
      data: { title: 'Guide' },
    };
    const marker = '<script type="application/vnd.astro-aeo+json" data-astro-aeo-marker>' + `${serializeJsonLd(defineAeoPage({ source: entry }))}</script>`;
    const html = page(`${marker}<h1>Guide</h1><p>Read this first.</p>`);

    const extracted = await buildPage({ pathname: '/guide', html, config, site });
    expect(extracted.page.markdown).not.toContain('import ');
    expect(extracted.page.markdown).not.toContain('<Callout');
    expect(extracted.page.markdown).toContain('Read this first.');
    expect(extracted.page.source).toMatchObject({ kind: 'mdx', strategy: 'rendered', path: entry.filePath });

    const rendered = await buildPage({
      pathname: '/guide',
      html,
      config,
      site,
      renderers: [
        {
          name: 'astro-aeo/mdx',
          options: { components: { Callout: { action: 'unwrap' } } },
          render: mdxRenderer.render,
        },
      ],
    });
    expect(rendered.page.markdown).toContain('# Guide');
    expect(rendered.page.markdown).toContain('Read this first.');
    expect(rendered.page.markdown).not.toContain('import ');
    expect(rendered.page.markdown).not.toContain('<Callout');
    expect(rendered.page.extraction).toMatchObject({ strategy: 'renderer:astro-aeo/mdx' });
    expect(rendered.page.source).toMatchObject({ kind: 'mdx', strategy: 'marker', path: entry.filePath });
  });

  test('preserves explicitly empty authored Markdown without initializing Turndown', async () => {
    let loads = 0;
    const result = await buildPage({
      pathname: '/empty-source',
      html: page('<h1>Rendered fallback</h1>'),
      config,
      site,
      authored: { markdown: '' },
      getTurndown: async () => {
        loads++;
        throw new Error('Turndown must stay lazy');
      },
    });
    expect(result.page.markdown).toBe('');
    expect(result.page.source).toMatchObject({ kind: 'custom', strategy: 'markdown-route' });
    expect(result.page.extraction).toBeUndefined();
    expect(loads).toBe(0);
  });

  test('an explicitly empty marker owns provenance over a catalog source', async () => {
    const marker = '<script type="application/vnd.astro-aeo+json" data-astro-aeo-marker>' + '{"markdown":"","sourcePath":"marker-empty.md"}' + '</script>';
    const extraction = {
      strategy: 'cms',
      selectedNodes: 1,
      removedNodes: 0,
      inputCharacters: 10,
      outputCharacters: 8,
    };
    const result = await buildPage({
      pathname: '/empty-marker',
      html: page(`${marker}<h1>Rendered fallback</h1>`),
      config,
      site,
      authored: {
        markdown: '# Catalog',
        path: 'catalog.md',
        strategy: 'catalog',
        extraction,
      },
    });

    expect(result.page.markdown).toBe('');
    expect(result.page.source).toMatchObject({ kind: 'markdown', strategy: 'marker', path: 'marker-empty.md' });
    expect(result.page.extraction).toBeUndefined();
  });

  test('preserves authored whitespace, catalog diagnostics, and marker source paths', async () => {
    const extraction = {
      strategy: 'cms',
      selectedNodes: 1,
      removedNodes: 2,
      inputCharacters: 20,
      outputCharacters: 12,
      fallbackReason: undefined,
    };
    const marker = '<script type="application/vnd.astro-aeo+json" data-astro-aeo-marker>' + '{"sourcePath":"cms:marker-only"}' + '</script>';
    const result = await buildPage({
      pathname: '/catalog',
      html: page(`${marker}<h1>Rendered</h1>`),
      config,
      site,
      authored: { markdown: '\n# Exact source\n', extraction, strategy: 'catalog' },
    });
    expect(result.page.markdown).toBe('\n# Exact source\n');
    expect(result.page.extraction).toEqual(extraction);
    expect(result.page.source).toMatchObject({ kind: 'cms', strategy: 'catalog', path: 'cms:marker-only' });
  });

  test('an explicit page marker wins over catalog or standalone source', async () => {
    const marker = '<script type="application/vnd.astro-aeo+json" data-astro-aeo-marker>' + '{"markdown":"# Marker","title":"Marker title","sourcePath":"marker.md"}' + '</script>';
    const result = await buildPage({
      pathname: '/authored',
      html: page(`${marker}<h1>Rendered</h1>`),
      config,
      site,
      authored: {
        markdown: '# Catalog',
        title: 'Catalog title',
        path: 'catalog.md',
        strategy: 'catalog',
      },
    });
    expect(result.page).toMatchObject({
      markdown: '# Marker',
      title: 'Marker title',
      source: { strategy: 'marker', path: 'marker.md' },
    });
  });

  test('runs renderers only after exact authored Markdown and before DOM extraction', async () => {
    const exactRenderer = { name: 'must-not-run', render: vi.fn() };
    const exact = await buildPage({
      pathname: '/exact',
      html: page('<h1>Rendered</h1>'),
      config,
      site,
      authored: { markdown: '# Exact' },
      renderers: [exactRenderer],
    });
    expect(exact.page.markdown).toBe('# Exact');
    expect(exactRenderer.render).not.toHaveBeenCalled();

    const fallbackLoader = vi.fn(async () => {
      throw new Error('DOM extraction must stay lazy');
    });
    const rendered = await buildPage({
      pathname: '/mdx',
      html: page('<h1>Rendered fallback</h1>'),
      config,
      site,
      authored: {
        body: '# Authored MDX',
        kind: 'mdx',
        path: 'src/pages/mdx.mdx',
        hash: 'sha256:authored-mdx',
      },
      routePattern: '/[slug]',
      renderers: [
        {
          name: 'source-aware',
          async render(input) {
            expect(input.source).toMatchObject({
              kind: 'mdx',
              path: 'src/pages/mdx.mdx',
              body: '# Authored MDX',
              hash: await sha256Digest('# Authored MDX'),
            });
            expect(input.canonicalUrl).toBe('https://x.com/mdx/');
            expect(input.routePattern).toBe('/[slug]');
            return { status: 'rendered', markdown: '' };
          },
        },
      ],
      getTurndown: fallbackLoader,
    });
    expect(rendered.page.markdown).toBe('');
    expect(rendered.page.extraction).toMatchObject({ strategy: 'renderer:source-aware' });
    expect(rendered.page.source.hash).toBe(await sha256Digest('# Authored MDX'));
    expect(fallbackLoader).not.toHaveBeenCalled();
  });

  test('frames the rendered output of a page whose plugin marker fell back like a converted page', async () => {
    const inferred = (/** @type {Record<string, unknown>} */ facts) => `<script type="application/vnd.astro-aeo+json" data-astro-aeo-marker="inferred">${serializeJsonLd({ title: 'Connect a charger', sourceKind: 'mdx', sourceFallback: 'dynamic-mdx', ...facts })}</script>`;
    const fallbackFooter = ['', '---', '', '- Previous: [Overview](/overview/)'];
    const framed = await buildPage({ pathname: '/charger', html: page(`${inferred({ fallbackFooter })}<p>Body.</p><h2>Steps</h2><p>Plug it in.</p>`), config, site });
    expect(framed.page.markdown).toBe('# Connect a charger\n\nBody.\n\n## Steps\n\nPlug it in.\n\n---\n\n- Previous: [Overview](/overview/)\n');
    expect(framed.page.diagnostics).toEqual([expect.objectContaining({ code: 'authored-source-fallback' })]);
    // Output that has its own top-level heading keeps it, once; a heading inside a fence does not count.
    const own = await buildPage({ pathname: '/reference', html: page(`${inferred({})}<h1>API reference</h1><p>Body.</p>`), config, site });
    expect(own.page.markdown).toBe('# API reference\n\nBody.\n');
    const fenced = await buildPage({ pathname: '/fenced', html: page(`${inferred({})}<pre><code># not a heading</code></pre>`), config, site });
    expect(fenced.page.markdown).toBe('# Connect a charger\n\n```\n# not a heading\n```\n');
    // Footer lines that are not strings are ignored; a renderer's output is framed too.
    const renderer = { name: 'mdx-like', render: () => ({ status: 'rendered', markdown: 'Rendered by a renderer.' }) };
    const rendered = await buildPage({ pathname: '/renderer', html: page(`${inferred({ fallbackFooter: [1, 2], sourceBody: 'Value: {x}' })}<p>HTML.</p>`), config, site, renderers: [renderer] });
    expect(rendered.page.markdown).toBe('# Connect a charger\n\nRendered by a renderer.\n');
    // A page without the fallback is not framed.
    const plain = await buildPage({ pathname: '/plain', html: page(`${inferred({ sourceFallback: undefined })}<p>Body.</p>`), config, site });
    expect(plain.page.markdown).toBe('Body.');
  });

  test('continues to rendered HTML after renderer diagnostics or fallback requests', async () => {
    const result = await buildPage({
      pathname: '/fallback',
      html: page('<h1>Rendered fallback</h1><p>Body.</p>'),
      config,
      site,
      renderers: [
        {
          name: 'unsupported',
          render: () => ({
            status: 'fallback-to-html',
            diagnostics: [{ code: 'unsupported-source', message: 'Use the HTML.' }],
          }),
        },
      ],
    });
    expect(result.page.markdown).toBe('# Rendered fallback\n\nBody.');
    expect(result.page.diagnostics).toEqual([expect.objectContaining({ code: 'unsupported-source', pathname: '/fallback' })]);
    expect(result.page.extraction?.strategy).toBe('main');
  });
});
