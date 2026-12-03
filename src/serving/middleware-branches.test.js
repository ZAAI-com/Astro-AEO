import { afterEach, describe, expect, test, vi } from 'vitest';

// Pins the request branches of the middleware that no other unit test reaches,
// so the module split behind the public entry cannot change them unnoticed.

const loopback = vi.hoisted(() => ({
  /** @type {null | ((target: string) => Promise<unknown>)} */
  handler: null,
}));

vi.mock('./runtime-config.js', async () => {
  const { resolveConfig } = await import('../config/config.js');
  return {
    RUNTIME: {
      command: 'preview',
      config: resolveConfig({}),
      site: { siteUrl: 'https://example.test', base: '', trailingSlash: 'ignore' },
      staticPaths: ['/page'],
      projectPaths: [],
      projectPatterns: [],
      standaloneSources: {},
    },
    RUNTIME_CATALOG_LOADERS: [],
    RUNTIME_DYNAMIC_ROUTE_SOURCE: null,
    RUNTIME_DEV_LOOPBACK_SOURCE: {
      load: async () => ({
        LOOPBACK: { origin: 'http://127.0.0.1:4321', nonce: 'test-nonce' },
        fetchHtml: (target) => loopback.handler?.(target) ?? null,
      }),
    },
    RUNTIME_MARKDOWN_RENDERER_LOADERS: [],
    RUNTIME_PLUGIN_LOADERS: [
      {
        name: 'feed',
        module: './feed-runtime.js',
        stages: ['artifact:generate'],
        claims: [{ id: 'feed', pathname: '/feed.txt' }],
        load: async () => ({
          name: 'feed',
          apiVersion: 1,
          setup(api) {
            api.claimArtifact({ id: 'feed', pathname: '/feed.txt' });
            api.on('artifact:generate', ({ value }) => ({
              action: 'replace',
              value: {
                claim: value.claim,
                representation: { body: 'plugin:feed\n', contentType: 'text/plain; charset=utf-8' },
              },
            }));
          },
        }),
      },
    ],
    RUNTIME_CORPUS_TOKENIZER_LOADER: undefined,
  };
});

// A passthrough, so a test can make one semantic enrichment step reject.
vi.mock('./serve.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    pageFromHtml: vi.fn(actual.pageFromHtml),
    enrichRuntimePageGraph: vi.fn(actual.enrichRuntimePageGraph),
  };
});

const { onRequest, isInternalAeoRequest } = await import('../middleware.js');
const { RUNTIME } = await import('./runtime-config.js');
const { resolveConfig } = await import('../config/config.js');
const serve = await import('./serve.js');
const { COLLECT_FLAG } = await import('../page/page-marker.js');
const FETCH_STATE = Symbol.for('astro.fetchState');
const defaults = {
  command: RUNTIME.command,
  config: RUNTIME.config,
  staticPaths: RUNTIME.staticPaths,
};

afterEach(() => {
  Object.assign(RUNTIME, defaults);
  loopback.handler = null;
  vi.mocked(serve.pageFromHtml).mockClear();
  vi.mocked(serve.enrichRuntimePageGraph).mockClear();
});

const html = (head = '', body = '<main><h1>Page</h1><p>Public content.</p></main>') =>
  `<!doctype html><html><head><title>Page</title>${head}</head><body>${body}</body></html>`;
const headMarker = (value) =>
  `<script type="application/vnd.astro-aeo-head+json" data-astro-aeo-head>${JSON.stringify(value)}</script>`;
const htmlResponse = (body, init = {}) =>
  new Response(body, {
    ...init,
    headers: { 'content-type': 'text/html; charset=utf-8', ...init.headers },
  });

function contextFor(pathname, init = {}) {
  const url = new URL(pathname, 'https://example.test');
  return {
    request: new Request(url, init),
    url,
    locals: /** @type {Record<string, unknown>} */ ({}),
    isPrerendered: false,
    rewrite: vi.fn(),
  };
}

/** An outer request backed by a disposable FetchState, as Astro 6.3 and newer provide. */
function disposableContext(pathname, render) {
  const url = new URL(pathname, 'https://example.test');
  const request = new Request(url);
  const rendered = [];
  class FakeState {
    constructor(pipeline, stateRequest, options = {}) {
      this.pipeline = pipeline;
      this.request = stateRequest;
      this.renderOptions = options;
      this.locals = options.locals ?? {};
      this.cookies = { request: stateRequest };
    }
    async rewrite(target) {
      const innerUrl = new URL(target.url);
      rendered.push(innerUrl.pathname);
      return onRequest(
        {
          request: target,
          url: innerUrl,
          locals: this.locals,
          isPrerendered: false,
          rewrite: this.rewrite.bind(this),
          [FETCH_STATE]: this,
        },
        async () => htmlResponse(html()),
      );
    }
  }
  const outer = new FakeState({ manifest: {} }, request, { locals: {} });
  return {
    context: {
      request,
      url,
      locals: outer.locals,
      isPrerendered: false,
      rewrite: outer.rewrite.bind(outer),
      [FETCH_STATE]: outer,
    },
    rendered,
  };
}

describe('prerendered build collection', () => {
  test('sets the collection flag only during next() and buffers the whole body', async () => {
    RUNTIME.command = 'build';
    const context = contextFor('/page');
    context.isPrerendered = true;
    const source = html(headMarker({ title: 'Kept during collection' }));
    let drained = false;
    let flagDuringNext;
    const next = vi.fn(async (...args) => {
      expect(args).toEqual([]);
      flagDuringNext = context.locals[COLLECT_FLAG];
      const bytes = new TextEncoder().encode(source);
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(bytes.slice(0, 10));
            controller.enqueue(bytes.slice(10));
          },
          pull(controller) {
            drained = true;
            controller.close();
          },
        }),
        {
          status: 203,
          statusText: 'Collected',
          headers: { 'content-type': 'text/html', 'x-application': 'kept', etag: '"original"' },
        },
      );
    });

    const response = await onRequest(context, next);

    expect(next).toHaveBeenCalledOnce();
    expect(flagDuringNext).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(context.locals, COLLECT_FLAG)).toBe(false);
    expect(drained).toBe(true);
    expect(response.status).toBe(203);
    expect(response.statusText).toBe('Collected');
    expect(response.headers.get('x-application')).toBe('kept');
    expect(response.headers.get('etag')).toBe('"original"');
    expect(await response.text()).toBe(source);
    expect(context.rewrite).not.toHaveBeenCalled();
  });

  test('restores a previous collection flag value and drops a HEAD body', async () => {
    RUNTIME.command = 'build';
    const context = contextFor('/page', { method: 'HEAD' });
    context.isPrerendered = true;
    context.locals[COLLECT_FLAG] = 'previous';
    let flagDuringNext;
    const response = await onRequest(context, async () => {
      flagDuringNext = context.locals[COLLECT_FLAG];
      return htmlResponse(html(), { headers: { 'x-application': 'kept' } });
    });

    expect(flagDuringNext).toBe(true);
    expect(context.locals[COLLECT_FLAG]).toBe('previous');
    expect(response.status).toBe(200);
    expect(response.headers.get('x-application')).toBe('kept');
    expect(response.body).toBeNull();
  });

  test('does not take the collection branch outside a build', async () => {
    const context = contextFor('/page');
    context.isPrerendered = true;
    let flagDuringNext;
    await onRequest(context, async () => {
      flagDuringNext = context.locals[COLLECT_FLAG];
      return htmlResponse(html());
    });
    expect(flagDuringNext).toBeUndefined();
  });
});

describe('runtime plugin artifact page handles', () => {
  test('answer 503 and no-store when the live corpus exceeds its limit', async () => {
    RUNTIME.config = resolveConfig({ corpus: { runtime: { maxPages: 1 } } });
    RUNTIME.staticPaths = ['/one', '/two'];
    const context = contextFor('/feed.txt');
    const next = vi.fn();

    const response = await onRequest(context, next);

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await response.text()).toBe(
      'astro-aeo: request-time corpus contains 2 pages, exceeding corpus.runtime.maxPages (1).\n',
    );
    expect(next).not.toHaveBeenCalled();
    expect(context.rewrite).not.toHaveBeenCalled();
  });

  test('serve the plugin artifact within the limit', async () => {
    const response = await onRequest(contextFor('/feed.txt'), vi.fn());
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('plugin:feed\n');
  });
});

describe('an owned corpus path that plans no artifact', () => {
  test('falls through to the project route with head markers redacted', async () => {
    RUNTIME.config = resolveConfig({ corpus: { chunks: { enabled: true } } });
    const harness = disposableContext('/llms/pages-9999.txt');
    const marker = headMarker({ title: 'Must not leak' });
    const next = vi.fn(async () =>
      htmlResponse(html(marker, '<main>Project 404</main>'), {
        status: 404,
        headers: { 'x-application': 'kept' },
      }),
    );

    const response = await onRequest(harness.context, next);

    expect(harness.rendered).toEqual(['/page/']);
    expect(next).toHaveBeenCalledOnce();
    expect(response.status).toBe(404);
    expect(response.headers.get('x-application')).toBe('kept');
    expect(response.headers.get('etag')).toMatch(/^"[a-f0-9]{64}"$/);
    expect(await response.text()).toBe(html('', '<main>Project 404</main>'));
  });

  test('forwards a project response without markers untouched', async () => {
    RUNTIME.config = resolveConfig({ corpus: { chunks: { enabled: true } } });
    const harness = disposableContext('/llms/pages-9999.txt');
    const project = new Response('PROJECT FALLTHROUGH', { status: 404 });

    const response = await onRequest(harness.context, async () => project);

    expect(response).toBe(project);
  });
});

describe('semantic enrichment during negotiation', () => {
  const marker = headMarker({
    title: 'Must not leak',
    graph: { '@type': 'Thing', name: 'Hidden' },
  });

  async function render() {
    const response = await onRequest(contextFor('/page'), async () =>
      htmlResponse(html(marker), {
        status: 201,
        headers: { 'x-application': 'kept' },
      }),
    );
    return { response, body: await response.text() };
  }

  test('a successful enrichment injects the graph', async () => {
    const { body } = await render();
    expect(body).toContain('data-astro-aeo-graph');
    expect(body).not.toContain('data-astro-aeo-head');
  });

  test.each([
    [
      'page construction',
      () => vi.mocked(serve.pageFromHtml).mockRejectedValueOnce(new Error('private')),
    ],
    [
      'graph enrichment',
      () => vi.mocked(serve.enrichRuntimePageGraph).mockRejectedValueOnce(new Error('private')),
    ],
  ])('a rejected %s still answers, with markers redacted', async (_label, fail) => {
    vi.mocked(serve.pageFromHtml).mockResolvedValueOnce(null);
    const unenriched = await render();
    fail();

    const { response, body } = await render();

    expect(serve.pageFromHtml).toHaveBeenCalledTimes(2);
    expect(response.status).toBe(201);
    expect(response.headers.get('x-application')).toBe('kept');
    expect(response.headers.get('etag')).toBe(unenriched.response.headers.get('etag'));
    expect(body).toBe(unenriched.body);
    expect(body).not.toContain('data-astro-aeo-head');
    expect(body).not.toContain('data-astro-aeo-graph');
    expect(body).toContain('type="text/markdown"');
  });
});

describe('module-level request state', () => {
  test('an in-process rewrite is internal to the exported predicate only while it runs', async () => {
    const context = contextFor('/page.md');
    const seen = [];
    context.rewrite.mockImplementation(async () => {
      seen.push(isInternalAeoRequest(context));
      return htmlResponse(html());
    });

    expect(isInternalAeoRequest(context)).toBe(false);
    const response = await onRequest(context, vi.fn());

    expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(seen).toEqual([true, true]);
    expect(isInternalAeoRequest(context)).toBe(false);
  });

  test('a development loopback path is internal to the exported predicate only while it runs', async () => {
    RUNTIME.command = 'dev';
    const context = contextFor('/page.md');
    context.isPrerendered = true;
    const loopbackContext = { locals: {}, url: new URL('/page/', 'http://127.0.0.1:4321') };
    let calls = 0;
    context.rewrite.mockImplementation(async () => {
      calls += 1;
      if (calls === 1) return htmlResponse(html());
      throw new Error('in-process rewrite failed');
    });
    const seen = [];
    loopback.handler = async (target) => {
      seen.push([target, isInternalAeoRequest(loopbackContext)]);
      const response = htmlResponse(html());
      return { response, html: await response.clone().text() };
    };

    expect(isInternalAeoRequest(loopbackContext)).toBe(false);
    const response = await onRequest(context, vi.fn());

    expect(response.status).toBe(200);
    expect(await response.text()).toContain('# Page');
    expect(seen).toEqual([['/page/', true]]);
    expect(isInternalAeoRequest(loopbackContext)).toBe(false);
  });
});
