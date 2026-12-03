import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('./runtime-config.js', async () => {
  const { resolveConfig } = await import('../config/config.js');
  return {
    RUNTIME: {
      command: 'preview',
      config: resolveConfig({ markdown: { alternateLink: 'never' } }),
      site: {
        siteUrl: 'https://example.test',
        stableSiteUrl: 'https://example.test',
        base: '',
        trailingSlash: 'ignore',
      },
      staticPaths: ['/page'],
      projectPaths: ['/page'],
      projectPatterns: [],
      standaloneSources: {},
    },
    RUNTIME_CATALOG_LOADERS: [],
    RUNTIME_DYNAMIC_ROUTE_SOURCE: null,
    RUNTIME_MARKDOWN_RENDERER_LOADERS: [],
    RUNTIME_PLUGIN_LOADERS: [],
    RUNTIME_CORPUS_TOKENIZER_LOADER: undefined,
  };
});

const { onRequest } = await import('../middleware.js');
const { RUNTIME } = await import('./runtime-config.js');
const { resolveConfig } = await import('../config/config.js');
const { etagFor } = await import('../shared/http/respond.js');

const html = (head = '', body = '<main><h1>Page</h1></main>') =>
  `<!doctype html><html><head><title>Page</title>${head}</head><body>${body}</body></html>`;

const headMarker = (value) =>
  `<script type="application/vnd.astro-aeo-head+json" data-astro-aeo-head>${JSON.stringify(value)}</script>`;

const contextFor = (pathname = '/page', init = {}) => {
  const url = new URL(pathname, 'https://request-host.invalid');
  const request = new Request(url, init);
  return {
    request,
    url,
    locals: {},
    isPrerendered: false,
    rewrite: vi.fn(),
  };
};

const guardRequestHeaders = (context) => {
  Object.defineProperty(context.request, 'headers', {
    configurable: true,
    get() {
      throw new Error('prerendered request headers were accessed');
    },
  });
};

beforeEach(() => {
  RUNTIME.config = resolveConfig({ markdown: { alternateLink: 'never' } });
});

test.each([undefined, 'private, max-age=17'])(
  'direct Markdown applies policy %s without negotiation',
  async (cacheControl) => {
    RUNTIME.config = resolveConfig({
      markdown: { alternateLink: 'never', negotiation: 'off', cacheControl },
    });
    const context = contextFor('/page.md');
    context.rewrite.mockImplementation(
      async () =>
        new Response(html(), {
          headers: {
            'content-type': 'text/html',
            'cache-control': 'public, max-age=5',
            vary: 'Cookie',
            'set-cookie': 'session=retained',
          },
        }),
    );
    const response = await onRequest(context, async () => {
      throw new Error('must not fall through');
    });
    expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe(cacheControl ?? 'public, max-age=5');
    expect(response.headers.get('vary')).toBe('Cookie');
    expect(response.headers.get('set-cookie')).toBe('session=retained');
  },
);

test('direct Markdown for an error page keeps the project cache policy', async () => {
  RUNTIME.config = resolveConfig({
    markdown: {
      alternateLink: 'never',
      negotiation: 'off',
      cacheControl: 'public, max-age=31536000',
    },
  });
  const context = contextFor('/missing.md');
  context.rewrite.mockImplementation(
    async () =>
      new Response(html('', '<main><h1>Not found</h1></main>'), {
        status: 404,
        headers: { 'content-type': 'text/html', 'cache-control': 'no-store' },
      }),
  );
  const response = await onRequest(context, async () => {
    throw new Error('must not fall through');
  });
  expect(response.status).toBe(404);
  expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
  expect(response.headers.get('cache-control')).toBe('no-store');
});

describe('runtime semantic head enrichment', () => {
  test('injects the default managed graph while preserving status and non-byte headers', async () => {
    const source = html();
    const context = contextFor();
    const response = await onRequest(
      context,
      async () =>
        new Response(source, {
          status: 201,
          headers: {
            'content-type': 'text/html',
            'content-length': '1',
            'content-digest': 'sha-256=:stale:',
            etag: '"stale"',
            'x-application': 'preserved',
          },
        }),
    );
    const body = await response.text();

    expect(response.status).toBe(201);
    expect(response.headers.get('x-application')).toBe('preserved');
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.has('content-length')).toBe(false);
    expect(response.headers.has('content-digest')).toBe(false);
    expect(response.headers.get('etag')).toMatch(/^"[a-f0-9]{64}"$/);
    expect(response.headers.get('etag')).not.toBe('"stale"');
    expect(body.match(/data-astro-aeo-graph/g)).toHaveLength(1);
    expect(body).toContain('https://example.test/page/#webpage');
    expect(body).not.toContain('request-host.invalid');
  });

  test('honors an explicit AeoHead when global injection and Markdown are disabled', async () => {
    RUNTIME.config = resolveConfig({
      markdown: { enabled: false, alternateLink: 'never' },
      schema: { autoInject: false },
    });
    const marker = headMarker({
      title: 'Explicit title',
      canonical: 'https://example.test/explicit',
      infer: false,
      graph: {
        '@id': 'https://example.test/explicit#thing',
        '@type': 'Thing',
        name: 'Explicit entity',
      },
    });
    const context = contextFor();
    const response = await onRequest(
      context,
      async () =>
        new Response(html(marker), {
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
    );
    const body = await response.text();

    expect(body).not.toContain('data-astro-aeo-head');
    expect(body).toContain('<title>Explicit title</title>');
    expect(body).toContain('data-astro-aeo-graph');
    expect(body).toContain('Explicit entity');
    expect(body).not.toContain('WebSite');
  });

  test('no-dotmd disables the companion but not graph injection', async () => {
    const context = contextFor();
    const response = await onRequest(
      context,
      async () =>
        new Response(html('<meta name="aeo" content="no-dotmd">'), {
          headers: { 'content-type': 'text/html' },
        }),
    );
    const body = await response.text();
    expect(body).toContain('data-astro-aeo-graph');
    expect(body).not.toContain('type="text/markdown"');
  });

  test('redacts head markers from ineligible and error HTML without injecting a graph', async () => {
    const marker = headMarker({
      canonical: 'https://example.test/error',
      graph: { '@type': 'Thing' },
    });
    const context = contextFor();
    const response = await onRequest(
      context,
      async () =>
        new Response(html(`<meta name="robots" content="noindex">${marker}`), {
          status: 404,
          headers: { 'content-type': 'text/html', 'x-application': 'preserved' },
        }),
    );
    const body = await response.text();
    expect(response.status).toBe(404);
    expect(response.headers.get('x-application')).toBe('preserved');
    expect(response.headers.get('etag')).toMatch(/^"[a-f0-9]{64}"$/);
    expect(body).not.toContain('data-astro-aeo-head');
    expect(body).not.toContain('data-astro-aeo-graph');
  });

  test('redacts prerendered head markers without inspecting conditional headers', async () => {
    RUNTIME.config = resolveConfig({
      markdown: { enabled: false, alternateLink: 'never' },
      pages: { include: ['/other'] },
      schema: { autoInject: false },
    });
    const marker = headMarker({ title: 'Must not leak' });
    const source = html(marker);
    const redacted = html();
    const context = contextFor('/page', {
      headers: { 'if-none-match': await etagFor(redacted) },
    });
    context.isPrerendered = true;
    guardRequestHeaders(context);

    const response = await onRequest(
      context,
      async () =>
        new Response(source, {
          headers: { 'content-type': 'text/html', etag: '"stale"' },
        }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).toBe(await etagFor(redacted));
    expect(await response.text()).toBe(redacted);
  });

  test('rehashes transformed bodies for conditional GET and bodyless HEAD', async () => {
    const render = () =>
      new Response(html(), {
        headers: { 'content-type': 'text/html', 'x-application': 'preserved' },
      });
    const firstContext = contextFor();
    const first = await onRequest(firstContext, async () => render());
    const etag = first.headers.get('etag');
    expect(etag).toBeTruthy();

    const conditionalContext = contextFor('/page', { headers: { 'if-none-match': etag } });
    const conditional = await onRequest(conditionalContext, async () => render());
    expect(conditional.status).toBe(304);
    expect(conditional.headers.get('etag')).toBe(etag);
    expect(await conditional.text()).toBe('');

    const headContext = contextFor('/page', { method: 'HEAD' });
    headContext.rewrite.mockResolvedValue(render());
    const head = await onRequest(
      headContext,
      async () =>
        new Response(null, {
          headers: { 'content-type': 'text/html', 'x-application': 'preserved' },
        }),
    );
    expect(head.status).toBe(200);
    expect(head.headers.get('x-application')).toBe('preserved');
    expect(head.headers.get('etag')).toBe(etag);
    expect(await head.text()).toBe('');
  });

  test('rewrites prerendered HEAD without cloning request headers', async () => {
    const render = () =>
      new Response(html(), {
        headers: { 'content-type': 'text/html', 'x-application': 'preserved' },
      });
    const context = contextFor('/page', {
      method: 'HEAD',
      headers: { authorization: 'Bearer private', 'if-none-match': '"stale"' },
    });
    context.isPrerendered = true;
    let rewrittenRequest;
    context.rewrite.mockImplementation(async (target) => {
      rewrittenRequest = target;
      return render();
    });
    guardRequestHeaders(context);

    const response = await onRequest(
      context,
      async () =>
        new Response(null, {
          headers: { 'content-type': 'text/html', 'x-application': 'preserved' },
        }),
    );

    expect(response.status).toBe(200);
    expect(rewrittenRequest.headers.get('accept')).toBe('text/html, application/xhtml+xml');
    expect(rewrittenRequest.headers.get('authorization')).toBeNull();
    expect(rewrittenRequest.headers.get('if-none-match')).toBeNull();
    expect(response.headers.get('x-application')).toBe('preserved');
    expect(response.headers.get('etag')).toMatch(/^"[a-f0-9]{64}"$/);
    expect(await response.text()).toBe('');
  });

  test('a prerendered Markdown companion lookup never reads the blanked request headers', async () => {
    const context = contextFor('/page.md');
    context.isPrerendered = true;
    context.rewrite.mockImplementation(
      async () =>
        new Response(html(), {
          headers: { 'content-type': 'text/html' },
        }),
    );
    guardRequestHeaders(context);

    const response = await onRequest(
      context,
      vi.fn(async () => new Response('project fallback')),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/markdown');
    expect(await response.text()).toContain('# Page');
    expect(context.rewrite).toHaveBeenCalled();
  });

  test('redacts transport markers from non-GET HTML without changing application status', async () => {
    const marker = headMarker({ title: 'Must not leak' });
    const source = html(marker);
    const redacted = html();
    const context = contextFor('/page', {
      method: 'POST',
      headers: { 'if-none-match': await etagFor(redacted) },
    });
    const response = await onRequest(
      context,
      async () =>
        new Response(source, {
          status: 201,
          headers: { 'content-type': 'text/html', 'x-application': 'preserved' },
        }),
    );
    expect(response.status).toBe(201);
    expect(response.headers.get('x-application')).toBe('preserved');
    expect(await response.text()).toBe(redacted);
  });
});
