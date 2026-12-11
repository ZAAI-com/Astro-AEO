import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('./runtime-config.js', async () => {
  const { resolveConfig } = await import('../../engine/config/config.js');
  return {
    RUNTIME: {
      command: 'preview',
      config: resolveConfig({ corpus: { rag: { enabled: true, publish: true }, manifest: { enabled: true } } }),
      site: { siteUrl: 'https://example.test', base: '', trailingSlash: 'ignore' },
      staticPaths: ['/', '/guide'],
      standaloneSources: {},
    },
    RUNTIME_CATALOG_LOADERS: [],
    RUNTIME_DYNAMIC_ROUTE_SOURCE: null,
    RUNTIME_MARKDOWN_RENDERER_LOADERS: [],
    // A runtime `rag:record` plugin that drops every record while the test sets the flag.
    RUNTIME_PLUGIN_LOADERS: [
      {
        name: 'drop-rag',
        module: 'drop-rag',
        stages: ['rag:record'],
        hookManifest: [{ stage: 'rag:record', ordinal: 0 }],
        claims: [],
        load: async () => ({
          name: 'drop-rag',
          apiVersion: 1,
          setup(api) {
            api.on('rag:record', () => (globalThis.__aeoDropRag ? { action: 'drop' } : undefined));
          },
        }),
      },
    ],
    RUNTIME_CORPUS_TOKENIZER_LOADER: undefined,
  };
});

const { onRequest } = await import('../../entries/middleware.js');
const { GET: fallbackRoute } = await import('./fallback.js');
const FETCH_STATE = Symbol.for('astro.fetchState');

/** Pathnames (without a trailing slash) rendered as indexable pages; every other page is noindex. */
const indexable = new Set();
afterEach(() => {
  indexable.clear();
  delete globalThis.__aeoDropRag;
});

const html = (pathname) => `<!doctype html><html lang="en"><head><title>${pathname}</title>${indexable.has(pathname.replace(/(.)\/$/, '$1')) ? '' : '<meta name="robots" content="noindex">'}</head><body><main><h1>${pathname}</h1><p>Public text.</p></main></body></html>`;

/**
 * Request a corpus path the way an adapter does. The project's `next()` ends at the
 * integration's injected corpus route (`fallback.js`), which answers a bodyless 404.
 * @param {string} pathname @param {string} [method]
 */
async function request(pathname, method = 'GET') {
  const url = new URL(pathname, 'https://example.test');
  class FakeState {
    constructor(stateRequest) {
      this.pipeline = { manifest: {} };
      this.request = stateRequest;
      this.locals = {};
    }
    async rewrite(target) {
      const innerUrl = new URL(target.url);
      return onRequest({ request: target, url: innerUrl, locals: this.locals, isPrerendered: false, rewrite: this.rewrite.bind(this), [FETCH_STATE]: this }, async () => new Response(html(innerUrl.pathname), { headers: { 'content-type': 'text/html' } }));
    }
  }
  const outer = new FakeState(new Request(url, { method }));
  const next = vi.fn(async () => fallbackRoute());
  const response = await onRequest({ request: outer.request, url, locals: outer.locals, isPrerendered: false, rewrite: outer.rewrite.bind(outer), [FETCH_STATE]: outer }, next);
  return { response, next };
}

describe('request-time RAG file without records', () => {
  test.each(['GET', 'HEAD'])('%s answers 404 like any corpus path the plan does not hold', async (method) => {
    const { response, next } = await request('/llms/rag.jsonl', method);
    expect(next).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toBe('');
  });

  test('the same live inventory still serves llms.txt, and a page with records restores the RAG file', async () => {
    const index = await request('/llms.txt');
    expect(index.response.status).toBe(200);
    expect(index.next).not.toHaveBeenCalled();

    indexable.add('/guide');
    const { response, next } = await request('/llms/rag.jsonl');
    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/x-ndjson; charset=utf-8');
    const records = (await response.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(records.map((record) => record.metadata.pathname)).toEqual(['/guide', '/guide']);
  });

  test('a file whose every record a rag:record hook drops answers 404 too', async () => {
    indexable.add('/guide');
    globalThis.__aeoDropRag = true;
    const dropped = await request('/llms/rag.jsonl');
    expect(dropped.next).toHaveBeenCalledTimes(1);
    expect(dropped.response.status).toBe(404);
    expect(await dropped.response.text()).toBe('');
    expect((await request('/llms.txt')).response.status).toBe(200);

    delete globalThis.__aeoDropRag;
    const kept = await request('/llms/rag.jsonl');
    expect(kept.next).not.toHaveBeenCalled();
    expect(kept.response.status).toBe(200);
  });
});

describe('request-time manifest without an eligible page', () => {
  test.each(['GET', 'HEAD'])('%s answers 404 like an unpublished RAG file', async (method) => {
    const { response, next } = await request('/llms/manifest.json', method);
    expect(next).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toBe('');
  });

  test('an eligible page restores the manifest', async () => {
    indexable.add('/guide');
    const { response, next } = await request('/llms/manifest.json');
    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    const manifest = JSON.parse(await response.text());
    expect(manifest.pages.map((page) => page.id)).toEqual(['/guide']);
  });
});
