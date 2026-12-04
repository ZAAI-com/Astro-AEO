import { afterAll, describe, expect, test } from 'vitest';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { ASTRO_BIN, PACKAGE_ROOT } from '../../test/setup/paths.js';

// A generated artifact is a middleware claim, not a route, so Astro's router treats
// every artifact path as unmatched and falls back to `/404`. When a project declares
// `redirects: { '/404/': '/error/' }` that fallback is a redirect route, and Astro
// answers redirect routes in its routing layer before middleware dispatch, so
// pre-middleware is never invoked at all. Concrete fallback routes, the ones an
// adapter build already receives, give those paths a real match. The build stays
// adapter-gated, which the parity test below protects: a `prerender: false` route
// without an adapter would fail `astro build` outright.
const TEMP_PARENT = join(PACKAGE_ROOT, '.astro');
mkdirSync(TEMP_PARENT, { recursive: true });
const astroPkg = JSON.parse(
  readFileSync(join(PACKAGE_ROOT, 'node_modules', 'astro', 'package.json'), 'utf8'),
);
// Astro 6 and older derive a dynamic route's trailing-slash pattern from the project
// configuration alone, so under `trailingSlash: 'always'` the injected `.md` catch-all
// only matches `/about.md/`. Astro 7 relaxes that for any endpoint route whose pattern
// carries a file extension, which is what makes `/about.md` reachable there.
const dynamicRoutesIgnoreTrailingSlash = Number.parseInt(astroPkg.version, 10) >= 7;
// The dev server colourises its output whenever CI is set.
const ANSI = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g');
/** @type {string[]} */
const roots = [];
const servers = new Set();

// The two shapes a project can route an artifact path with: an endpoint module and
// an ordinary page. Both spellings have to be recognized before any route exists.
const ENDPOINT_PAGE = `
export const prerender = true;
export function GET() {
  return new Response('project owned', { headers: { 'content-type': 'text/plain' } });
}
`;
const ASTRO_PAGE = `
<html><head><title>Owned</title></head><body><h1>project owned</h1></body></html>
`;

/** @param {string} root @param {string} pathname @param {string} contents */
function write(root, pathname, contents) {
  const target = join(root, pathname);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, contents);
}

/** @param {{ redirects?: boolean; adapter?: boolean; trailingSlash?: 'always'; small?: boolean; versioned?: boolean }} [options] */
function createFixture(options = {}) {
  const root = mkdtempSync(join(TEMP_PARENT, 'dev-fallback-routes-'));
  roots.push(root);
  write(root, 'package.json', '{"type":"module"}\n');
  // No adapter, and deliberately no `src/pages/404.astro`: the redirect must be the
  // route Astro resolves for an unmatched path.
  const slash = options.trailingSlash === 'always' ? '/' : '';
  write(
    root,
    'astro.config.mjs',
    `
import { defineConfig } from 'astro/config';
${options.adapter ? "import node from '@astrojs/node';" : ''}
import aeo from 'astro-aeo';

export default defineConfig({
  site: 'https://redirects.example.test',
  ${options.trailingSlash ? `trailingSlash: '${options.trailingSlash}',` : ''}
  ${options.adapter ? "adapter: node({ mode: 'standalone' })," : ''}
  ${options.redirects === false ? '' : `redirects: { '/404${slash}': '/error/' },`}
  integrations: [aeo({
    site: { profile: { enabled: true }${options.versioned ? ", defaultLocale: 'en'" : ''} },
    corpus: { manifest: { enabled: true }${options.small ? ', small: { enabled: true }' : ''}${options.versioned ? ", versions: { current: 'v2', order: ['v1'] }, chunks: { enabled: true }" : ''} },
    discovery: { robots: { enabled: true }, sitemap: { mode: 'disabled' } },
  })],
});
`,
  );
  write(
    root,
    'src/pages/index.astro',
    `
<html><head><title>Home</title></head><body><h1>Home</h1></body></html>
`,
  );
  write(
    root,
    'src/pages/about.astro',
    `
<html><head><title>About</title></head><body>
  <h1>About</h1>
  <p>Redirect fixture about body.</p>
</body></html>
`,
  );
  write(
    root,
    'src/pages/error.astro',
    `
<html><head><title>Error</title></head><body><h1>Error</h1></body></html>
`,
  );
  if (options.versioned)
    write(
      root,
      'src/pages/v1/about.astro',
      `
---
import { AeoPage } from 'astro-aeo/components';
---
<html lang="en"><head><title>Legacy about</title></head><body>
  <AeoPage markdown="# Legacy about" version="v1" />
  <h1>Legacy about</h1>
</body></html>
`,
    );
  return root;
}

async function freePort() {
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const address = socket.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  socket.close();
  await once(socket, 'close');
  return port;
}

/** @param {Record<string, string>} extra */
function childEnv(extra = {}) {
  const env = { ...process.env, ASTRO_DEV_BACKGROUND: '1', ...extra };
  delete env.NODE_ENV;
  delete env.NODE_OPTIONS;
  for (const key of Object.keys(env)) {
    if (key.startsWith('VITEST') || key.startsWith('__VITEST') || key.startsWith('TINYPOOL')) {
      delete env[key];
    }
  }
  return env;
}

/**
 * Astro does not use Vite's `strictPort`, so `--port` is a request rather than a
 * guarantee: a port freed by `freePort()` can be claimed by another process before
 * the child binds it, and the child then quietly moves to the next free one. Read
 * the port the server actually bound from its startup banner, falling back to the
 * requested one until the banner appears.
 *
 * @param {string} output @param {number} fallback @returns {string}
 */
function resolveBase(output, fallback) {
  const match = /Local\s+http:\/\/127\.0\.0\.1:(\d+)/.exec(output);
  return `http://127.0.0.1:${match ? match[1] : fallback}`;
}

/** @param {string} root */
async function startServer(root) {
  const port = await freePort();
  let output = '';
  const child = spawn(
    'node',
    [ASTRO_BIN, 'dev', '--root', root, '--host', '127.0.0.1', '--port', String(port)],
    { cwd: PACKAGE_ROOT, env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'] },
  );
  servers.add(child);
  child.stdout.on('data', (chunk) => {
    output += String(chunk).replace(ANSI, '');
  });
  child.stderr.on('data', (chunk) => {
    output += String(chunk).replace(ANSI, '');
  });
  let base = `http://127.0.0.1:${port}`;
  await waitFor(
    async () => {
      base = resolveBase(output, port);
      try {
        return (await fetch(`${base}/`)).ok;
      } catch {
        return false;
      }
    },
    'dev server readiness',
    () => output,
  );
  return { child, base, output: () => output };
}

/** @param {{ child: import('node:child_process').ChildProcess }} running */
async function stopServer(running) {
  const { child } = running;
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  await Promise.race([once(child, 'exit'), new Promise((resolve) => setTimeout(resolve, 3000))]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await once(child, 'exit');
  }
  servers.delete(child);
}

/** @param {() => Promise<boolean>} predicate @param {string} label @param {() => string} [details] */
async function waitFor(predicate, label, details) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`timed out waiting for ${label}${details ? `\n${details()}` : ''}`);
}

/** @param {string} root */
async function build(root) {
  let output = '';
  const child = spawn('node', [ASTRO_BIN, 'build', '--root', root], {
    cwd: PACKAGE_ROOT,
    env: childEnv(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => {
    output += String(chunk).replace(ANSI, '');
  });
  child.stderr.on('data', (chunk) => {
    output += String(chunk).replace(ANSI, '');
  });
  const [code] = await once(child, 'exit');
  if (code !== 0) throw new Error(`astro build failed\n${output}`);
  return output;
}

// `redirect: 'manual'` so the project's 301 surfaces as a status instead of the
// /error/ body, which would otherwise read as an ordinary 200.
/** @param {string} url @param {RequestInit} [init] */
function request(url, init = {}) {
  return fetch(url, { redirect: 'manual', ...init });
}

afterAll(async () => {
  for (const child of servers) await stopServer({ child });
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe('development artifacts survive a redirect-owned 404', { concurrent: false }, () => {
  test('archive fallback routes serve only their version and share manifest chunk paths', async () => {
    const running = await startServer(createFixture({ versioned: true }));
    const archive = await request(`${running.base}/v1/llms-full.txt`);
    expect(archive.status).toBe(200);
    const legacyText = await archive.text();
    expect(legacyText).toContain('Legacy about');
    expect(legacyText).not.toContain('Redirect fixture about body.');
    const current = await request(`${running.base}/llms-full.txt`);
    expect(current.status).toBe(200);
    const currentText = await current.text();
    expect(currentText).toContain('Redirect fixture about body.');
    expect(currentText).not.toContain('Legacy about');
    const scopedResponse = await request(`${running.base}/v1/llms/manifest.json`);
    expect(scopedResponse.status).toBe(200);
    const scoped = await scopedResponse.json();
    expect(scoped.pages).toHaveLength(1);
    expect(scoped.pages[0].version).toBe('v1');
    const chunk = scoped.artifacts.find((artifact) => artifact.kind === 'chunk');
    expect(chunk.pathname).toMatch(/^\/v1\/llms\//);
    const chunkResponse = await request(`${running.base}${chunk.pathname}`);
    expect(chunkResponse.status).toBe(200);
    expect(await chunkResponse.text()).toContain('Legacy about');
    const aggregate = await (await request(`${running.base}/llms/manifest.json`)).json();
    expect(aggregate.pages).toContainEqual(expect.objectContaining({ version: 'v1' }));
    expect(aggregate.pages).toContainEqual(expect.objectContaining({ version: 'v2' }));
    expect(running.output()).not.toContain('cannot be defined more than once');
    await stopServer(running);
  });

  test('artifacts answer with their content instead of the 404 redirect', async () => {
    const root = createFixture();
    const running = await startServer(root);

    // Negative control, first: the fixture's redirect must really be live, or every
    // assertion below would pass for the wrong reason.
    const unknown = await request(`${running.base}/nope/`);
    expect(unknown.status).toBe(301);
    expect(unknown.headers.get('location')).toContain('/error/');

    const llms = await request(`${running.base}/llms.txt`);
    expect(llms.status).toBe(200);
    expect(llms.headers.get('content-type')).toContain('text/plain');
    expect(await llms.text()).toContain('/about.md');

    const full = await request(`${running.base}/llms-full.txt`);
    expect(full.status).toBe(200);
    expect(await full.text()).toContain('Redirect fixture about body.');

    const manifest = await request(`${running.base}/llms/manifest.json`);
    expect(manifest.status).toBe(200);
    const manifestBody = JSON.parse(await manifest.text());
    expect(manifestBody).toMatchObject({ version: expect.anything() });
    // Development collects every page on demand, and the middleware serves its companion.
    const about = manifestBody.pages.find((entry) => entry.id === '/about');
    expect(about.markdownUrl).toMatch(/\/about\.md$/);
    expect(about.tokenCount).toEqual(expect.any(Number));

    const robots = await request(`${running.base}/robots.txt`);
    expect(robots.status).toBe(200);
    expect(await robots.text()).toContain('User-agent:');

    const profile = await request(`${running.base}/.well-known/domain-profile.json`);
    expect(profile.status).toBe(200);
    expect(JSON.parse(await profile.text())).toBeTypeOf('object');

    const companion = await request(`${running.base}/about.md`);
    expect(companion.status).toBe(200);
    expect(companion.headers.get('content-type')).toContain('text/markdown');
    expect(await companion.text()).toContain('Redirect fixture about body.');

    // An unclaimed `.md` path reaches the injected catch-all rather than the
    // development 404 page, so it is a bodyless 404 and still never the redirect.
    const missing = await request(`${running.base}/nope.md`);
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe('');

    // The companion of a prerendered page cannot be produced by an in-process
    // rewrite from the on-demand catch-all, because Astro forbids that, so it is
    // answered through the development loopback. Nothing about that detour is a
    // failure the developer has to act on, so it must stay out of the terminal.
    expect(running.output()).not.toContain('could not be rendered');
    expect(running.output()).not.toContain('marked as prerendered');

    await stopServer(running);
  });

  // `trailingSlash: 'always'` is the one configuration where the injected routes cannot
  // cover everything on every supported Astro. The exact artifact paths are unaffected
  // on all of them, because Astro exempts a static endpoint path with a file extension.
  test('trailingSlash always keeps the exact artifact paths on every Astro', async () => {
    const root = createFixture({ trailingSlash: 'always' });
    const running = await startServer(root);

    const unknown = await request(`${running.base}/nope/`);
    expect(unknown.status).toBe(301);

    const llms = await request(`${running.base}/llms.txt`);
    expect(llms.status).toBe(200);
    expect(await llms.text()).toContain('/about.md');

    const robots = await request(`${running.base}/robots.txt`);
    expect(robots.status).toBe(200);

    const profile = await request(`${running.base}/.well-known/domain-profile.json`);
    expect(profile.status).toBe(200);

    // The companion rides the dynamic catch-all, so it is reachable only where Astro
    // matches that route without a trailing slash. Asserting the older behaviour too
    // keeps this honest: it is Astro's routing, not a claim Astro-AEO declined.
    const companion = await request(`${running.base}/about.md`);
    if (dynamicRoutesIgnoreTrailingSlash) {
      expect(companion.status).toBe(200);
      expect(companion.headers.get('content-type')).toContain('text/markdown');
      expect(await companion.text()).toContain('Redirect fixture about body.');
    } else {
      expect(companion.status).toBe(301);
      expect(companion.headers.get('location')).toContain('/error/');
    }

    await stopServer(running);
  });

  // `corpus.small` is enabled here, so `/llms-small.txt` is injected and the project's
  // own route at that path competes with it. Astro has no `removeRoute` and resolves
  // no routes while `injectRoute` is available, so the route is never injected in the
  // first place: the project's page file is the one thing injection can ask about
  // before any route is resolved. Both spellings Astro accepts are covered, because
  // standing down for a file that is not actually a route would drop the artifact.
  test.each([
    ['an endpoint at the path', 'src/pages/llms-small.txt.js', ENDPOINT_PAGE],
    ['an endpoint index under the path', 'src/pages/llms-small.txt/index.js', ENDPOINT_PAGE],
    ['a page at the path', 'src/pages/llms-small.txt.astro', ASTRO_PAGE],
  ])(
    'the injected routes do not claim ownership away from Astro-AEO, %s',
    async (_label, pageFile, pageSource) => {
      // `corpus.small` defaults to disabled, and an artifact that is off is never
      // injected. The fixture has to enable it, or the request below would bypass the
      // fallback routes entirely and pass no matter how they registered.
      const root = createFixture({ small: true });
      // A project route at an artifact's served path must still win, which it cannot do
      // if the fallback routes registered as project claims: in that case the runtime
      // would decline the artifact and this body would never be reachable either.
      write(root, pageFile, pageSource);
      const running = await startServer(root);
      const unowned = await startServer(createFixture({ small: true }));

      const owned = await request(`${running.base}/llms-small.txt`);
      expect(owned.status).toBe(200);
      expect(await owned.text()).toContain('project owned');

      // Negative control: the same server, the same artifact, no project route. This
      // is what the assertion above is distinguishing itself from, and it is what
      // fails if `corpus.small` ever stops being injected here.
      const unclaimed = await request(`${unowned.base}/llms-small.txt`);
      expect(unclaimed.status).toBe(200);
      expect(await unclaimed.text()).not.toContain('project owned');

      // Positive control on the same server: Astro-AEO still owns what it claimed.
      const llms = await request(`${running.base}/llms.txt`);
      expect(llms.status).toBe(200);
      expect(await llms.text()).toContain('/about.md');

      // Standing down also means Astro never sees two routes for one static path.
      expect(running.output()).not.toContain('cannot be defined more than once');

      await stopServer(unowned);
      await stopServer(running);
    },
  );

  // The injected catch-all has to render on demand to be dispatched at all, which puts
  // the whole development server in server mode and sends every internal rewrite to a
  // prerendered page through the loopback. That is a fair price for a project that
  // would otherwise get a redirect, and it must not be charged to anyone else.
  test('a project whose 404 is not a redirect keeps its in-process renders', async () => {
    const root = createFixture({ redirects: false });
    const running = await startServer(root);

    const before = running.output().length;
    const full = await request(`${running.base}/llms-full.txt`);
    expect(full.status).toBe(200);
    expect(await full.text()).toContain('Redirect fixture about body.');
    const companion = await request(`${running.base}/about.md`);
    expect(companion.status).toBe(200);
    expect(await companion.text()).toContain('Redirect fixture about body.');
    // A loopback re-request is an ordinary HTTP request and the dev server logs it.
    // An in-process rewrite is invisible, so an empty page log is the assertion.
    expect(running.output().slice(before)).not.toMatch(/\[200\]\s+\/about\//);
    expect(running.output()).not.toContain('could not be rendered');

    await stopServer(running);
  });

  // An adapter has always injected these routes, in development as well, so an
  // adapter development server has always served companions from an on-demand route.
  // Astro forbids that rewrite when the page is prerendered, which used to make the
  // companion 404 with the forbidden-rewrite text as its body.
  test('an adapter development server serves companions of prerendered pages', async () => {
    const root = createFixture({ adapter: true, redirects: false });
    const running = await startServer(root);

    const companion = await request(`${running.base}/about.md`);
    expect(companion.status).toBe(200);
    expect(companion.headers.get('content-type')).toContain('text/markdown');
    const body = await companion.text();
    expect(body).toContain('Redirect fixture about body.');
    expect(body).not.toContain('marked as prerendered');

    const llms = await request(`${running.base}/llms.txt`);
    expect(llms.status).toBe(200);
    expect(await llms.text()).toContain('/about.md');
    expect(running.output()).not.toContain('could not be rendered');

    await stopServer(running);
  });

  test('the build is unchanged and still needs no adapter', async () => {
    const root = createFixture();
    // Injection stays adapter-gated for `astro build`: a `prerender: false` route
    // promotes the build to server output, which without an adapter fails outright.
    // This build succeeding is that assertion.
    await build(root);
    const dist = join(root, 'dist');
    expect(readFileSync(join(dist, 'llms.txt'), 'utf8')).toContain('/about.md');
    expect(readFileSync(join(dist, 'about.md'), 'utf8')).toContain('Redirect fixture about body.');
    expect(readFileSync(join(dist, 'robots.txt'), 'utf8')).toContain('User-agent:');
    expect(existsSync(join(dist, '_worker.js'))).toBe(false);
    expect(existsSync(join(dist, 'server'))).toBe(false);
  });
});
