import { test, expect, describe, beforeAll, afterAll } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyTabPanels } from '../../test/contracts/tab-panels.js';

// The on-demand half of the contract. Everything here is untestable against a
// static build or `astro dev`, because Astro does not expose request headers to a
// prerendered route: content negotiation only exists on an adapter.
const REPO = fileURLToPath(new URL('../..', import.meta.url));
const FIXTURE = join(REPO, 'test/fixtures/sites/ssr-node');
const PORT = 4462;
// The adapter binds `localhost`, which can resolve to ::1 while the server listens
// on IPv4. HOST pins it, and the tests use the same literal.
const BASE = `http://127.0.0.1:${PORT}`;
const SITE_HOST = 'ssr.example.com';

const astroPkg = JSON.parse(readFileSync(join(REPO, 'node_modules/astro/package.json'), 'utf8'));
const astroBin = join(REPO, 'node_modules/astro', typeof astroPkg.bin === 'string' ? astroPkg.bin : astroPkg.bin.astro);

let server;

async function waitForReady() {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`${BASE}/`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw new Error('SSR server did not become ready');
}

/** @param {string} path @param {Record<string, string>} headers @param {string} [method] */
function rawRequest(path, headers, method = 'GET') {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      { hostname: '127.0.0.1', port: PORT, path, headers, method },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => (body += chunk));
        response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
      },
    );
    request.on('error', reject);
    request.end();
  });
}

/** Origin-scoped corpus artifacts require the configured public Host in production. */
function siteRequest(path, headers = {}, method = 'GET') {
  return rawRequest(path, { host: SITE_HOST, ...headers }, method);
}

beforeAll(async () => {
  execFileSync('node', [astroBin, 'build', '--root', FIXTURE], { cwd: REPO, stdio: 'ignore' });
  expect(existsSync(join(FIXTURE, 'dist/client/llms.txt'))).toBe(false);
  expect(existsSync(join(FIXTURE, 'dist/client/llms-full.txt'))).toBe(false);
  const env = {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(PORT),
    ASTRO_AEO_RUNTIME_CATALOG_FAILURE: '1',
  };
  for (const key of Object.keys(env)) {
    if (/^(VITEST|__VITEST|TINYPOOL)/.test(key)) delete env[key];
  }
  delete env.NODE_OPTIONS;
  server = spawn('node', [join(FIXTURE, 'dist/server/entry.mjs')], { cwd: REPO, env, stdio: 'ignore' });
  await waitForReady();
});

afterAll(() => {
  if (server) server.kill('SIGKILL');
});

describe('on-demand .md companions', () => {
  test('Node Markdown and full corpus preserve complete inactive tab content', async () => {
    const markdown = await fetch(`${BASE}/tab-panels.md`);
    const full = await siteRequest('/llms-full.txt');
    expect(markdown.status).toBe(200);
    expect(full.status).toBe(200);
    verifyTabPanels(await markdown.text(), full.body);
  });

  test('a page rendered per request has a .md companion', async () => {
    const r = await fetch(`${BASE}/about.md`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/markdown');
    const body = await r.text();
    expect(body).toMatch(/^---\n/);
    // The configured suffix is stripped at request time, not just at build time.
    expect(body).toContain('title: "About"');
    expect(body).not.toContain('SSR Site');
    expect(body).toContain('# About');
  });

  test('relative links are absolute, and chrome is gone', async () => {
    const body = await (await fetch(`${BASE}/about.md`)).text();
    expect(body).toContain('(https://ssr.example.com/contact/)');
    expect(body).not.toContain('Chrome.');
  });

  test('query parameters survive the internal rewrite', async () => {
    const body = await (await fetch(`${BASE}/about.md?mode=full`)).text();
    expect(body).toContain('Query: ?mode=full');
  });

  test('direct source cookie mutations survive the internal rewrite', async () => {
    const response = await fetch(`${BASE}/about.md?set-source-cookie=1`);
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('direct-source-cookie=preserved');
  });

  test('same-origin redirects keep status and target the Markdown companion', async () => {
    const response = await fetch(`${BASE}/old.md`, { redirect: 'manual' });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/about.md?from=old');
  });

  test('external redirect targets stay unchanged', async () => {
    const response = await fetch(`${BASE}/old-external.md`, { redirect: 'manual' });
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://other.example/landing?from=old');
  });

  test('non-HTML endpoints pass through unchanged', async () => {
    const response = await fetch(`${BASE}/api.md`);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({ kind: 'api' });
  });

  test('an explicit Markdown request converts an HTML error without changing status', async () => {
    const response = await fetch(`${BASE}/broken.md`);
    expect(response.status).toBe(500);
    expect(response.headers.get('content-type')).toContain('text/markdown');
    expect(await response.text()).toContain('# Broken');
    const conditional = await fetch(`${BASE}/broken.md`, {
      headers: { 'if-none-match': response.headers.get('etag') },
    });
    expect(conditional.status).toBe(500);
  });

  test('an on-demand standalone Markdown route preserves its original source', async () => {
    expect(existsSync(join(FIXTURE, 'dist/client/source-page.md'))).toBe(false);
    const body = await (await fetch(`${BASE}/source-page.md`)).text();
    expect(body).toContain('[reference link][about]');
    expect(body).toContain('[about]: /about/');
    expect(body).not.toContain('prerender: false');
  });

  test('an excluded page is a 404 and its content does not appear', async () => {
    const r = await fetch(`${BASE}/private/secret.md`);
    expect(r.status).toBe(404);
    expect(await r.text()).not.toContain('SENSITIVE-MARKER');
  });

  test('a no-dotmd page is refused', async () => {
    expect((await fetch(`${BASE}/no-md.md`)).status).toBe(404);
  });
});

describe("the project's own middleware still guards a .md request", () => {
  test('an unauthorized .md gets the status the project chose, not a generic 404', async () => {
    // The .md rewrites into /gated, so the project's auth runs. Flattening its 403
    // to 404 would contradict the decision it just made.
    const r = await fetch(`${BASE}/gated.md`);
    expect(r.status).toBe(403);
    expect(await r.text()).not.toContain('GATED-CONTENT');
  });

  test('an authorized .md is served', async () => {
    const r = await fetch(`${BASE}/gated.md`, { headers: { 'x-token': 'letmein' } });
    expect(r.status).toBe(200);
    expect(await r.text()).toContain('GATED-CONTENT');
  });
});

describe('the source marker', () => {
  test('authored Markdown is used instead of extracting from the HTML', async () => {
    const body = await (await fetch(`${BASE}/sourced.md`)).text();
    expect(body).toContain('This came from `defineAeoPage`, not from the HTML.');
    expect(body).toContain('- exact');
    expect(body).not.toContain('RENDERED-APPROXIMATION');
  });

  test('the marker never reaches a browser', async () => {
    // It is an internal channel carrying the page's own source. Emitting it on an
    // ordinary render would ship that to every visitor.
    const html = await (await fetch(`${BASE}/sourced/`)).text();
    expect(html).not.toContain('astro-aeo-marker');
    expect(html).toContain('RENDERED-APPROXIMATION');
  });

  test('nor a negotiated response', async () => {
    const body = await (await fetch(`${BASE}/sourced/`, { headers: { accept: 'text/markdown' } })).text();
    expect(body).not.toContain('astro-aeo-marker');
    expect(body).toContain('This came from `defineAeoPage`, not from the HTML.');
    expect(body).not.toContain('RENDERED-APPROXIMATION');
  });

  test('marker metadata overrides what the HTML says', async () => {
    const body = await (await fetch(`${BASE}/sourced.md`)).text();
    expect(body).toContain('lastModified: 2026-03-01');
  });
});

describe('content negotiation', () => {
  test('an explicit Accept for markdown is honoured at the page URL', async () => {
    const r = await fetch(`${BASE}/about/`, { headers: { accept: 'text/markdown' } });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/markdown');
    expect(r.headers.get('vary')).toBe('Origin, Accept');
    expect(r.headers.get('cache-control')).toBe('private, max-age=30');
    expect(r.headers.get('link')).toBe('<https://ssr.example.com/about/>; rel="canonical"');
    expect(r.headers.get('content-language')).toBe('en');
    expect(r.headers.get('x-app-trace')).toBe('preserved');
    expect(r.headers.get('set-cookie')).toContain('representation=test');
    expect(await r.text()).toContain('# About');
  });

  test('negotiated conversion preserves a successful non-200 status and headers', async () => {
    const response = await fetch(`${BASE}/created`, { headers: { accept: 'text/markdown' } });
    expect(response.status).toBe(201);
    expect(response.headers.get('x-created')).toBe('preserved');
    expect(response.headers.get('content-type')).toContain('text/markdown');
    expect(await response.text()).toContain('# Created');
  });

  test('negotiation leaves HTML error responses unchanged', async () => {
    const response = await fetch(`${BASE}/broken`, { headers: { accept: 'text/markdown' } });
    expect(response.status).toBe(500);
    expect(response.headers.get('content-type')).toContain('text/html');
  });

  test('an authored marker is stripped before a negotiated HTML error is returned', async () => {
    const response = await fetch(`${BASE}/sourced-error?fail=1`, { headers: { accept: 'text/markdown' } });
    const body = await response.text();
    expect(response.status).toBe(500);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(body).toContain('Rendered error body.');
    expect(body).not.toContain('astro-aeo-marker');
    expect(body).not.toContain('Private error source');
  });

  test('an authored marker is ignored when an explicit Markdown request returns an error', async () => {
    const response = await fetch(`${BASE}/sourced-error.md?fail=1`);
    const body = await response.text();
    expect(response.status).toBe(500);
    expect(body).toContain('# Sourced Error');
    expect(body).toContain('Rendered error body.');
    expect(body).not.toContain('Private error source');
  });

  test('a browser Accept header gets HTML', async () => {
    const r = await fetch(`${BASE}/about/`, {
      headers: { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
    });
    expect(r.headers.get('content-type')).toContain('text/html');
  });

  test('a wildcard is not consent, so curl and crawlers get HTML', async () => {
    const r = await fetch(`${BASE}/about/`, { headers: { accept: '*/*' } });
    expect(r.headers.get('content-type')).toContain('text/html');
  });

  test('a tie resolves to HTML', async () => {
    const r = await fetch(`${BASE}/about/`, { headers: { accept: 'text/markdown, text/html' } });
    expect(r.headers.get('content-type')).toContain('text/html');
  });

  test('no Accept header at all gets HTML', async () => {
    const r = await fetch(`${BASE}/about/`);
    expect(r.headers.get('content-type')).toContain('text/html');
    expect(r.headers.get('vary')).toContain('Accept');
    expect(await r.text()).toContain(
      '<link rel="alternate" type="text/markdown" href="/about.md">',
    );
  });

  test('a caller cannot spoof the internal self-fetch guard', async () => {
    const response = await fetch(`${BASE}/about/`, {
      headers: { accept: 'text/markdown', 'x-astro-aeo-internal': '1' },
    });
    expect(response.headers.get('content-type')).toContain('text/markdown');
  });
});

describe('response contract', () => {
  test('ETag satisfies a conditional request', async () => {
    const first = await fetch(`${BASE}/about.md`);
    const etag = first.headers.get('etag');
    expect(etag).toBeTruthy();
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
    const second = await fetch(`${BASE}/about.md`, { headers: { 'if-none-match': etag } });
    expect(second.status).toBe(304);
  });

  test('HEAD matches GET headers with no body', async () => {
    const head = await fetch(`${BASE}/about.md`, { method: 'HEAD' });
    const get = await fetch(`${BASE}/about.md`);
    expect(head.headers.get('etag')).toBe(get.headers.get('etag'));
    expect(await head.text()).toBe('');
  });

  test('robots.txt is served with the configured policy', async () => {
    const body = await (await fetch(`${BASE}/robots.txt`)).text();
    expect(body).toContain('User-agent: Googlebot');
  });

  test('runtime catalogs contribute exact source and cannot recurse through owned artifacts', async () => {
    const response = await siteRequest('/llms-full.txt');
    expect(response.status, response.body).toBe(200);
    const body = response.body;
    expect(body).toContain('# Catalog Dynamic');
    expect(body).toContain('Exact catalog source.');
    expect(body).toContain('# Catalog Secondary');
    expect(body).toContain('Second exact catalog source.');
    expect(body).toContain('# About');
    expect(body).toContain('Healthy source page body.');
    expect(body).not.toContain('Private error source');
    expect(body).not.toContain('RENDERED-DYNAMIC-APPROXIMATION');
    expect(body).not.toContain('Recursive artifact');
    expect(body).not.toContain('Runtime failure leaked');
  });

  test('production collection fails closed through HEAD and conditionals, then recovers', async () => {
    const paths = ['/llms.txt', '/llms-full.txt'];
    const etags = new Map();
    for (const path of paths) {
      const healthy = await siteRequest(path);
      expect(healthy.status).toBe(200);
      expect(healthy.headers.etag).toBeTruthy();
      etags.set(path, healthy.headers.etag);
    }
    const armed = await fetch(`${BASE}/__aeo-runtime-probe?fail-corpus=1`);
    expect((await armed.json()).failCorpusPage).toBe(true);
    try {
      for (const path of paths) {
        for (const method of ['GET', 'HEAD']) {
          let failureEtag;
          for (const condition of [undefined, '*', etags.get(path)]) {
            const headers = condition === undefined ? {} : { 'if-none-match': condition };
            const failed = await siteRequest(path, headers, method);
            expect(failed.status, `${method} ${path}`).toBe(503);
            expect(failed.headers['cache-control']).toBe('no-store');
            failureEtag = failed.headers.etag;
            expect(failureEtag).not.toBe('"private-source-etag"');
            expect(failed.headers['set-cookie']).toBeUndefined();
            expect(failed.headers['x-private-failure']).toBeUndefined();
            expect(failed.body).not.toContain('PRIVATE-CORPUS-FAILURE');
            expect(failed.body).not.toContain('# About');
            expect(failed.body).not.toContain('Catalog Dynamic');
            if (method === 'HEAD') expect(failed.body).toBe('');
          }
          expect(failureEtag).toBeTypeOf('string');
          const repeatedFailure = await siteRequest(path, { 'if-none-match': failureEtag }, method);
          expect(repeatedFailure.status).toBe(503);
          expect(repeatedFailure.headers['cache-control']).toBe('no-store');
          if (method === 'HEAD') expect(repeatedFailure.body).toBe('');
        }
      }
      const direct = await fetch(`${BASE}/tab-panels.md`);
      expect(direct.status).toBe(200);
      expect(await direct.text()).toContain('Hidden panel instructions.');
    } finally {
      await fetch(`${BASE}/__aeo-runtime-probe?reset=1`);
    }
    const recovered = await siteRequest('/llms-full.txt');
    expect(recovered.status).toBe(200);
    expect(recovered.body).toContain('Hidden panel instructions.');
    expect(recovered.body).toContain('Healthy source page body.');
    const conditional = await siteRequest('/llms-full.txt', {
      'if-none-match': recovered.headers.etag,
    });
    expect(conditional.status).toBe(304);
  });

  test('corpus rendering stays in process, serial, and isolated from caller credentials', async () => {
    await fetch(`${BASE}/__aeo-runtime-probe?reset=1`);
    let trapHits = 0;
    const trap = createServer((_request, response) => {
      trapHits++;
      response.writeHead(500, { 'content-type': 'text/plain' });
      response.end('OUTBOUND-REQUEST-TRAP');
    });
    await new Promise((resolve) => trap.listen(0, '127.0.0.1', resolve));

    try {
      const address = trap.address();
      expect(address && typeof address === 'object').toBe(true);
      const forgedHost = `127.0.0.1:${address.port}`;
      // Production must not treat a forged loopback Host as the configured site.
      const rejected = await rawRequest('/llms-full.txt', {
        host: forgedHost,
        authorization: 'Bearer caller-secret',
      });
      expect(rejected.status).toBe(404);

      const corpus = await siteRequest('/llms-full.txt', {
        accept: 'text/markdown',
        'accept-encoding': 'gzip',
        authorization: 'Bearer caller-secret',
        cookie: 'session=caller-secret',
        range: 'bytes=0-20',
        'x-token': 'letmein',
      });
      expect(corpus.status).toBe(200);
      expect(corpus.body).toContain('# Catalog Secondary');
      expect(corpus.body).not.toContain('caller-secret');
      expect(corpus.headers['x-astro-aeo-internal']).toBeUndefined();
      expect(corpus.headers['x-astro-aeo-internal-purpose']).toBeUndefined();
      expect(corpus.headers['set-cookie']).toBeUndefined();
      expect(trapHits).toBe(0);

      const probe = await (await fetch(`${BASE}/__aeo-runtime-probe`)).json();
      expect(probe.activeCorpusRequests).toBe(0);
      expect(probe.peakCorpusRequests).toBe(1);
      expect(probe.corpusRequests.length).toBeGreaterThan(2);
      for (const request of probe.corpusRequests) {
        expect(request.hasAuthorization, request.pathname).toBe(false);
        expect(request.hasCookie, request.pathname).toBe(false);
        expect(request.hasXToken, request.pathname).toBe(false);
        expect(request.accept, request.pathname).toBe('text/html, application/xhtml+xml');
        expect(request.acceptEncoding, request.pathname).toBe('identity');
        expect(request.range, request.pathname).toBeNull();
        expect(request.hasInternalToken, request.pathname).toBe(false);
        expect(request.hasLeakedLocal, request.pathname).toBe(false);
        expect(request.hasLeakedCookie, request.pathname).toBe(false);
      }
    } finally {
      await new Promise((resolve, reject) =>
        trap.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  test('recognizes mixed-case HTML and strips stale byte metadata after conversion', async () => {
    const mixed = await fetch(`${BASE}/about.md?transport=mixed-content-type`);
    expect(mixed.status).toBe(200);
    expect(mixed.headers.get('content-type')).toContain('text/markdown');
    expect(await mixed.text()).toContain('# Transport');

    const metadata = await fetch(`${BASE}/about.md?transport=metadata`);
    expect(metadata.status).toBe(200);
    expect(metadata.headers.get('etag')).toMatch(/^"[0-9a-f]{64}"$/);
    expect(metadata.headers.get('etag')).not.toBe('"stale-source"');
    for (const name of [
      'accept-ranges',
      'content-digest',
      'content-md5',
      'content-range',
      'digest',
      'repr-digest',
    ]) {
      expect(metadata.headers.get(name), name).toBeNull();
    }
  });

  test('passes ordinary partial and encoded HTML through without Markdown conversion', async () => {
    const partial = await fetch(`${BASE}/about/?transport=partial`, {
      headers: { accept: 'text/markdown', range: 'bytes=0-9' },
    });
    expect(partial.status).toBe(206);
    expect(partial.headers.get('content-type')).toContain('text/html');
    expect(partial.headers.get('content-range')).toBe('bytes 0-9/100');
    expect(partial.headers.get('etag')).toBe('"partial-source"');

    const encoded = await fetch(`${BASE}/about/?transport=compressed`, {
      headers: { accept: 'text/markdown' },
    });
    expect(encoded.status).toBe(200);
    expect(encoded.headers.get('content-type')).toContain('text/html');
    expect(encoded.headers.get('content-encoding')).toBe('gzip');
    expect(encoded.headers.get('etag')).toBe('"compressed-source"');
    expect(await encoded.text()).toContain('<h1>Encoded</h1>');
  });

  test('sanitizes Range for direct Markdown and never emits a partial Markdown response', async () => {
    const generated = await fetch(`${BASE}/about.md?transport=partial`, {
      headers: { range: 'bytes=0-9' },
    });
    expect(generated.status).toBe(200);
    expect(generated.headers.get('content-type')).toContain('text/markdown');
    expect(generated.headers.get('content-range')).toBeNull();
    expect(generated.headers.get('accept-ranges')).toBeNull();
    expect(await generated.text()).toContain('# Transport');

    const forcedPartial = await fetch(`${BASE}/about.md?transport=forced-partial`);
    expect(forcedPartial.status).toBe(404);
    expect(forcedPartial.headers.get('content-type') ?? '').not.toContain('text/markdown');
  });

  test('preserves legal redirect bodies and matching metadata for GET but not HEAD', async () => {
    const get = await fetch(`${BASE}/about.md?transport=redirect-body`, { redirect: 'manual' });
    const head = await fetch(`${BASE}/about.md?transport=redirect-body`, {
      method: 'HEAD',
      redirect: 'manual',
    });
    expect(get.status).toBe(302);
    expect(get.headers.get('location')).toBe('/about.md?from=body');
    expect(get.headers.get('content-digest')).toBe('sha-256=:redirect-body:');
    expect(get.headers.get('content-length')).toBe('40');
    expect(await get.text()).toBe('Moved with an application response body.');
    expect(head.status).toBe(get.status);
    expect(head.headers.get('location')).toBe(get.headers.get('location'));
    expect(head.headers.get('content-digest')).toBe(get.headers.get('content-digest'));
    expect(head.headers.get('content-length')).toBe(get.headers.get('content-length'));
    expect(await head.text()).toBe('');
  });

  test('direct and negotiated catalog requests use exact authored source', async () => {
    const direct = await fetch(`${BASE}/catalog-dynamic.md`);
    const negotiated = await fetch(`${BASE}/catalog-dynamic/`, {
      headers: { accept: 'text/markdown' },
    });

    for (const response of [direct, negotiated]) {
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/markdown');
      const body = await response.text();
      expect(body).toContain('# Catalog Dynamic');
      expect(body).toContain('Exact catalog source.');
      expect(body).not.toContain('RENDERED-DYNAMIC-APPROXIMATION');
    }
  });

  test('a POST is never intercepted', async () => {
    expect((await fetch(`${BASE}/about.md`, { method: 'POST' })).status).not.toBe(200);
  });
});

test('a transient eligible corpus page failure returns 503, not a partial success', async () => {
  await fetch(`${BASE}/__aeo-runtime-probe?fail-corpus=1`);
  try {
    const response = await siteRequest('/llms-full.txt');
    expect(response.status).toBe(503);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).not.toContain('SECRET_TRANSIENT_SOURCE');
    expect(response.body).not.toContain('Catalog Secondary');
  } finally { await fetch(`${BASE}/__aeo-runtime-probe?fail-corpus=0`); }
  expect((await siteRequest('/llms-full.txt')).status).toBe(200);
});
